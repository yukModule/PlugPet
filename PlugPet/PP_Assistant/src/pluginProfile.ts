// Only settings exposed by the plugin editor travel to the card. Never send
// host paths, revisions, transport credentials or opaque plugin settings.
export type Port = {id:string; label:string; description?:string};
export type Plugin = {
  title?:string; description?:string; version?:string; ports?:Port[]|null;
  discovered?:boolean; missing?:boolean;
  name: string; enabled: boolean; persist?:boolean; cooldown_ms?: number | null };
export type Action =
  | { type: "serial"; cmd: string }
  | { type: "delay"; ms: number }
  | { type: "wait_serial"; match: string; timeout_ms: number }
  | { type: "log"; text: string };
export function validAction(a: Action) {
  const time = (n:number) => Number.isInteger(n) && n >= 0 && n <= 600000;
  const text = (v:string, limit=255) => typeof v==="string" && !!v.trim() &&
    !/[\r\n\0]/.test(v) && new TextEncoder().encode(v).length<=limit;
  switch(a?.type) {
    case "serial": return text(a.cmd);
    case "delay": return time(a.ms);
    case "wait_serial": return text(a.match,127) && time(a.timeout_ms);
    case "log": return text(a.text);
    default: return false;
  }
}
export type State = {
  warnings?: string[];
  exitBehaviors?: Record<string,Action[]>;
  behaviors?: Record<string,Action[]>;
  running: boolean;
  showTray?: boolean;
  monitors: Plugin[];
  executors: Plugin[];
  links: { monitor: string; mode: string; exec: string }[];
  always: string[];
  modes: string[];
  revision: string;
};
export type Params = {
  dll?: string;
  source?: string;
  template?: boolean;
  name: string;
  revision: string;
  values: Record<string, number | boolean | string>;
};

const prefix = "PPPLUGIN1\n";
function check(ok: unknown): asserts ok {
  if (!ok) throw Error("插件配置不兼容或无效，请检查两端的插件、参数与连线");
}
export function profile(state: State, params: Params[], keys: string[]) {
  const {monitors, executors, links, always} = state;
  const groups = [...monitors, ...executors];
  const parameters = params.map(({name, values}) => ({
    name, values: Object.fromEntries(Object.entries(values).filter(([key]) => keys.includes(key))),
  })).filter(p => Object.keys(p.values).length);
  return prefix + JSON.stringify({
    exitBehaviors: state.exitBehaviors && Object.fromEntries(monitors.map(({name})=>[name,state.exitBehaviors?.[name] ?? []])),
    behaviors: state.behaviors && Object.fromEntries(monitors.map(({name})=>[name,state.behaviors?.[name] ?? []])),
    plugins: groups.map(p => ({name:p.name,enabled:p.enabled,cooldown_ms:p.cooldown_ms,
      persist:monitors.includes(p)?p.persist:undefined})),
    links: links.map(({monitor,mode,exec})=>({monitor,mode,exec})), always, parameters,
  });
}

export function decodeProfile(text: string, local: State, files: Params[], keys: string[]) {
  check(text.startsWith(prefix));
  const data = JSON.parse(text.slice(prefix.length));
  check(data && Array.isArray(data.plugins) && Array.isArray(data.parameters)
    && Array.isArray(data.links) && Array.isArray(data.always)
    && data.links.length <= 32 && data.always.length <= 8);
  const next = structuredClone(local);
  const plugins = [...next.monitors,...next.executors];
  // Keep typing links and actions from cards saved before the monitor was renamed.
  if (next.monitors.some(m=>m.name==="type") && !plugins.some(p=>p.name==="activity") &&
      data.plugins.some((p:Plugin)=>p.name==="activity")) {
    check(!data.plugins.some((p:Plugin)=>p.name==="type"));
    for (const p of data.plugins) if (p.name==="activity") p.name="type";
    for (const link of data.links) if (link.monitor==="activity") link.monitor="type";
    for (const table of [data.behaviors,data.exitBehaviors]) {
      if (table?.activity===undefined) continue;
      check(table.type===undefined);
      table.type=table.activity;
      delete table.activity;
    }
    for (const p of data.parameters) if (p.name==="activity") {
      p.name="type";
      check(p.values && typeof p.values==="object" && !Array.isArray(p.values));
      for (const key of ["game_prob","watch_prob","browse_prob","game_exe","watch_exe","browse_exe"])
        delete p.values[key];
    }
  }
  // A card can predate any installed plugin. Keep local settings and all
  // wiring involving those plugins, but reject dangling references on the card.
  const extra = new Set(plugins.map(p=>p.name));
  for (const p of data.plugins) check(extra.delete(p.name));
  const involvesExtra = (l: State["links"][number])=>extra.has(l.monitor) || extra.has(l.exec);
  check(!data.links.some(involvesExtra) && !data.always.some((name:string)=>extra.has(name)) &&
    !data.parameters.some((p:Params)=>extra.has(p.name)));
  for (const name of extra)
    check(!Object.hasOwn(data.behaviors ?? {},name) && !Object.hasOwn(data.exitBehaviors ?? {},name));
  data.links.push(...next.links.filter(involvesExtra));
  data.always.push(...next.always.filter(name=>extra.has(name)));
  check(data.links.length<=32 && data.always.length<=8);
  for (const plugin of plugins) {
    if (extra.has(plugin.name)) continue;
    const item = data.plugins.find((p: Plugin)=>p.name === plugin.name);
    check(item && typeof item.enabled === "boolean");
    plugin.enabled = item.enabled;
    if (item.persist !== undefined) {
      check(next.monitors.includes(plugin) && typeof item.persist==="boolean");
      plugin.persist=item.persist;
    }
    if (plugin.cooldown_ms != null) {
      check(Number.isInteger(item.cooldown_ms) && item.cooldown_ms >= 0 && item.cooldown_ms <= 3600000);
      plugin.cooldown_ms = item.cooldown_ms;
    }
  }
  const executors = next.executors.map(e=>e.name);
  next.links = data.links.map(({monitor,mode,exec}: State["links"][number])=>{
    check(next.monitors.some(m=>m.name === monitor) && next.modes.includes(mode) && executors.includes(exec));
    const ports=next.monitors.find(m=>m.name===monitor)?.ports;
    const receiver=next.executors.find(r=>r.name===exec)!;
    const existing=local.links.some(l=>l.monitor===monitor && l.mode===mode && l.exec===exec);
    check(existing || ((!ports || ports.some(p=>p.id===mode)) && inputTrigger(receiver)?.accepts(mode)));
    return {monitor,mode,exec};
  });
  check(data.always.every((name:string)=>executors.includes(name)));
  next.always = data.always;
  for (const key of ["behaviors","exitBehaviors"] as const) {
    const incoming=data[key], target=next[key];
    if (incoming===undefined) continue;
    check(target && incoming && typeof incoming==="object" && !Array.isArray(incoming));
    for (const [name,list] of Object.entries(incoming)) {
      check(next.monitors.some(m=>m.name===name) && Array.isArray(list) && list.length<=16);
      for (const action of list) {
        check(validAction(action) && !/net:(join|pair),/i.test(JSON.stringify(action)));
        const fields = {serial:["cmd"],delay:["ms"],wait_serial:["match","timeout_ms"],log:["text"]}[action.type as Action["type"]];
        check(Object.keys(action).every(k=>k==="type" || fields.includes(k)));
      }
      target[name]=list;
    }
  }
  const changes: Params[] = [];
  const seen = new Set<string>();
  for (const {name,values} of data.parameters) {
    const file = files.find(p=>p.name===name);
    check(file && !seen.has(name) && values && typeof values === "object" && !Array.isArray(values));
    seen.add(name);
    const patch: Params["values"] = {};
    for (const [key,v] of Object.entries(values)) {
      // Legacy typewriter settings no longer control playback. Only restore wire actions.
      if (name === "typewriter" && key === "anim") continue;
      check(keys.includes(key) && typeof file.values[key] === typeof v);
      check(typeof v === "boolean" ||
        (typeof v === "string" && v.length<=1024 && !/[\r\n\0]/.test(v) && !/net:(join|pair),/i.test(v)) ||
        (typeof v === "number" && Number.isInteger(v) && v>=0 && v<=(key.includes("prob")?100:3600000)));
      if (name === "typewriter") {
        if (key.endsWith("_color")) check(typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v));
        if (key === "background_opacity") check(typeof v === "number" && v <= 255);
        if (key === "font") check(typeof v === "number" && [14,16,20,24,28,32].includes(v));
      }
      if (v !== file.values[key]) patch[key] = v;
    }
    if (Object.keys(patch).length) changes.push({...file,values:patch});
  }
  return {next, changes};
}

export function outputModes(state: State, plugin: Plugin) {
  if (plugin.ports) return plugin.ports.map(p=>p.id);
  const linked=state.links.filter(l=>l.monitor===plugin.name).map(l=>l.mode);
  return [...new Set([...state.modes,...linked])];
}

// A response has a single socket. Its declared inputs constrain the modes
// accepted there. The actual mode always comes from the monitor's output.
export function inputTrigger(plugin: Plugin) {
  const ports=plugin.ports;
  if (ports?.length===0) return undefined;
  const generic=!ports || ports.some(p=>p.id==="*");
  return {
    label: generic ? "通用触发" : "特殊触发",
    title: generic ? "可连接多个监控插件的任意输出" :
      "接受的模式 · "+ports.map(p=>p.label ? p.label+" ("+p.id+")" : p.id).join("、"),
    accepts: (mode:string)=>generic || ports.some(p=>p.id===mode),
  };
}

export function portLabel(state: State, plugin: Plugin, id: string) {
  const own=plugin.ports?.find(p=>p.id===id);
  if (own?.label) return own.label;
  for (const m of state.monitors) {
    const port=m.ports?.find(p=>p.id===id);
    if (port?.label) return port.label;
  }
  return id;
}
