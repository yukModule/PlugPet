<script setup lang="ts">
import { computed, ref, onMounted, onUnmounted } from "vue";
import { GripVertical, RotateCcw } from "lucide-vue-next";
import { outputModes, inputTrigger, portLabel, type State } from "./pluginProfile";
type Point = { x: number; y: number };
const props = defineProps<{ busy:boolean; state:State }>();
const board = ref<HTMLElement>(),
  width = ref(840),
  source = ref(""),
  outputMode = ref(""),
  tip = ref(""),
  moving = ref(""),
  cursor = ref<Point>();
const positions = ref<Record<string, Point>>({});
const key = "plugpet.graph.v1";
const observer = new ResizeObserver(
  ([entry]) => (width.value = Math.max(650, entry.contentRect.width)),
);
onMounted(() => {
  observer.observe(board.value!);
  try {
    const saved = JSON.parse(localStorage.getItem(key) || "{}");
    for (const [id, p] of Object.entries<Point>(saved))
      if (Number.isFinite(p.x) && Number.isFinite(p.y)) positions.value[id] = p;
    if (!positions.value["M:type"] && positions.value["M:activity"])
      positions.value["M:type"] = positions.value["M:activity"];
  } catch {}
});
onUnmounted(() => observer.disconnect());
function remember() {
  try {
    localStorage.setItem(key, JSON.stringify(positions.value));
  } catch {}
}
const W = 244;
const nodes = computed(() =>
  [true, false].flatMap((left) => {
    let top = 18;
    return (left ? props.state.monitors : props.state.executors).map(
      (plugin) => {
        const name = plugin.name,
          id = (left ? "M:" : "R:") + name;
        const modes = left ? outputModes(props.state,plugin) : [];
        const trigger = left ? undefined : inputTrigger(plugin);
        const height = left ? 96 + 28 * modes.length : (trigger ? 108 : 80);
        const pos = positions.value[id];
        const x = Math.min(
          width.value - W - 12,
          Math.max(12, pos?.x ?? (left ? 24 : width.value - W - 24)),
        );
        const y = Math.max(12, Math.min(10000, pos?.y ?? top));
        top = Math.max(top + height + 16, y + height + 16);
        return { id, left, plugin, modes, trigger, x, y, height };
      },
    );
  }),
);
type Card = (typeof nodes.value)[number];
const height = computed(() =>
  Math.max(260, ...nodes.value.map((n) => n.y + n.height + 18)),
);
function output(n: Card, mode:string) {
  return { x: n.x + W, y: n.y + 100 + 28 * n.modes.indexOf(mode) };
}
function curve(a: Point, b: Point) {
  const d = Math.max(56, Math.abs(b.x - a.x) * 0.46);
  return (
    "M" +
    a.x +
    " " +
    a.y +
    " C" +
    (a.x + d) +
    " " +
    a.y +
    " " +
    (b.x - d) +
    " " +
    b.y +
    " " +
    b.x +
    " " +
    b.y
  );
}
const wires = computed(() =>
  props.state.links.map((l, i) => {
    const m = nodes.value.find((n) => n.left && n.plugin.name === l.monitor),
      r = nodes.value.find((n) => !n.left && n.plugin.name === l.exec);
    const title = "编辑进入与退出动作 · " + l.monitor + " → " + l.exec + " · " + l.mode;
    if (!m || !r?.trigger) return { title, i };
    const trigger=r.trigger;
    if (!m.modes.includes(l.mode) || !trigger.accepts(l.mode)) {
      const alternatives=m.modes.filter(mode=>trigger.accepts(mode) && !props.state.links.some(other=>
        other.monitor===l.monitor && other.exec===l.exec && other.mode===mode));
      return { title, i, issue:(m.plugin.title || l.monitor)+" → "+(r.plugin.title || l.exec)+
        " · 模式不匹配 "+l.mode, alternatives:alternatives.map(mode=>({
          id:mode, label:portLabel(props.state,m.plugin,mode)
        })) };
    }
    const a = output(m,l.mode),
      b = { x: r.x, y: r.y + 56 };
    return {
      title,
      i,
      path: curve(a, b),
      inactive: !m.plugin.enabled || !r.plugin.enabled,
    };
  }),
);
function repair(index:number, mode:string) {
  const link=props.state.links[index];
  const targets=new Set(props.state.links.filter(l=>l.mode===mode).map(l=>l.exec));
  if (targets.add(link.exec).size>8) {
    tip.value="每种模式最多 8 个响应";
    return;
  }
  cancel();
  link.mode=mode;
}
const preview = computed(() => {
  const n = nodes.value.find((n) => n.left && n.plugin.name === source.value);
  return n && cursor.value ? curve(output(n, outputMode.value), cursor.value) : "";
});
function cancel() {
  source.value = "";
  outputMode.value = "";
  cursor.value = undefined;
  moving.value = "";
  tip.value = "";
}
function select(name: string, mode:string) {
  const same=source.value===name && outputMode.value===mode;
  cancel();
  if (!same) { source.value=name; outputMode.value=mode; }
}
const emit = defineEmits<{ edit: [index: number] }>();
function edit(i: number) {
  emit("edit", i);
  cancel();
}
function connect(exec: string) {
  const links = props.state.links,
    monitor = source.value, mode = outputMode.value;
  const trigger = nodes.value.find(n=>!n.left && n.plugin.name===exec)?.trigger;
  const matches = links.filter(l=>l.exec===exec);
  cancel();
  if (!trigger) return;
  if (!monitor) {
    if (matches.length === 1) edit(links.indexOf(matches[0]));
    else
      tip.value = matches.length
        ? "点击具体连线编辑"
        : "请先选择 M 的模式输出";
    return;
  }
  if (!trigger.accepts(mode)) {
    tip.value = "该插件不支持 " + mode + " · " + trigger.title;
    return;
  }
  if (matches.some(l=>l.monitor===monitor && l.mode===mode)) {
    tip.value = "该连线已存在";
    return;
  }
  if (links.length >= 32) {
    tip.value = "最多 32 条连线";
    return;
  }
  if (
    new Set([...links.filter((l) => l.mode === mode).map((l) => l.exec), exec])
      .size > 8
  ) {
    tip.value = "每种模式最多 8 个响应";
    return;
  }
  links.push({ monitor, mode, exec });
}
let start: Point, origin: Point;
function begin(e: PointerEvent, n: Card, mode = "") {
  if (props.busy || e.button !== 0 || !e.isPrimary) return;
  cancel();
  start = { x: e.clientX, y: e.clientY };
  origin = { x: n.x, y: n.y };
  if (mode) { source.value = n.plugin.name; outputMode.value=mode; }
  else moving.value = n.id;
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
}
function move(e: PointerEvent) {
  if (
    !e.isPrimary ||
    !(e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)
  )
    return;
  const dx = e.clientX - start.x,
    dy = e.clientY - start.y;
  if (moving.value)
    positions.value[moving.value] = {
      x: Math.max(12, Math.min(width.value - W - 12, origin.x + dx)),
      y: Math.min(10000, Math.max(12, origin.y + dy)),
    };
  else if (source.value && Math.hypot(dx, dy) > 3) {
    const rect = board.value!.getBoundingClientRect();
    cursor.value = { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }
}
function end(e: PointerEvent) {
  if (moving.value) {
    remember();
    moving.value = "";
    return;
  }
  if (!cursor.value) return;
  const target = document
    .elementFromPoint(e.clientX, e.clientY)
    ?.closest<HTMLElement>("[data-exec]");
  if (target && !props.busy)
    connect(target.dataset.exec!);
  else cancel();
}
</script>
<template>
  <div class="strip">
    <strong>响应连线 · {{ state.links.length }} / 32</strong>
    <button
      @click="
        positions = {};
        remember();
        cancel();
      "
    >
      <RotateCcw />重置布局
    </button>
  </div>
  <div class="strip issue" v-for="w in wires.filter(w=>!w.path)" :key="w.i">
    <span>{{ w.issue || w.title+"（端口缺失）" }}</span>
    <button v-for="port in w.alternatives" :key="port.id" :title="port.id"
      @click="repair(w.i,port.id)">改用{{ port.label }}</button>
    <button @click="edit(w.i)">编辑连线</button>
  </div>
  <div class="viewport" :inert="busy" @keydown.esc.stop="cancel">
    <div
      class="board"
      ref="board"
      :style="{ height: height + 'px' }"
      @click.self="cancel"
    >
      <svg class="wires" width="100%" height="100%">
        <template v-for="w in wires" :key="w.i">
          <g
            v-if="w.path"
            :class="{ inactive: w.inactive }"
            @click="edit(w.i)"
            tabindex="0"
            role="button"
            :aria-label="w.title"
            @keydown.enter.prevent="edit(w.i)" @keydown.space.prevent="edit(w.i)"
          >
            <title>{{ w.title }}</title>
            <path :d="w.path" stroke="transparent" stroke-width="15" />
            <path :d="w.path" stroke="currentColor" stroke-width="2.5" />
          </g>
        </template>
        <path
          v-if="preview"
          :d="preview"
          stroke="currentColor"
          stroke-dasharray="6 4"
        />
      </svg>
      <article
        v-for="n in nodes"
        :key="n.id"
        :class="{
          active: moving === n.id,
          selected: n.left && source === n.plugin.name,
        }"
        :style="{
          left: n.x + 'px',
          top: n.y + 'px',
          width: W + 'px',
          height: n.height + 'px',
        }"
      >
        <div
          class="head"
          @pointerdown="begin($event, n)"
          @pointermove="move"
          @pointerup="end"
          @pointercancel="cancel"
        >
          <GripVertical /><b :class="{ orange: !n.left }">{{
            n.left ? "M" : "R"
          }}</b
          ><strong :title="[n.plugin.name,n.plugin.version,n.plugin.description].filter(Boolean).join(' · ')"
            ><span v-if="n.plugin.missing || n.plugin.discovered" class="badge" :class="{missing:n.plugin.missing}">{{ n.plugin.missing ? "缺失" : "新" }}</span>{{ n.plugin.title || n.plugin.name }} <small v-if="n.plugin.title && n.plugin.title!==n.plugin.name">{{ n.plugin.name }}</small></strong
          >
          <input
            type="checkbox"
            :aria-label="'启用 ' + n.plugin.name"
            title="启用插件"
            v-model="n.plugin.enabled"
            @pointerdown.stop
          />
        </div>
        <template v-if="n.left">
          <label v-if="n.plugin.cooldown_ms != null" class="delay"
            >冷却时间<input
              type="number"
              min="0"
              max="3600000"
              v-model.number="n.plugin.cooldown_ms"
            />ms</label
          >
          <button
            v-for="(mode,index) in n.modes" :key="mode"
            :style="{top:(86+28*index)+'px'}"
            :title="n.plugin.ports?.find(p=>p.id===mode)?.description || mode"
            class="output"
            :class="{
              lit:
                (source === n.plugin.name && outputMode===mode) ||
                state.links.some((l) => l.monitor === n.plugin.name && l.mode===mode),
            }"
            @pointerdown="begin($event, n, mode)"
            @pointermove="move"
            @pointerup="end"
            @pointercancel="cancel"
            @click="!$event.detail && select(n.plugin.name, mode)"
          >
            <span>{{ mode }}</span>{{ portLabel(state,n.plugin,mode) }}<i />
          </button>
        </template>
        <template v-else>
          <button
            v-if="n.trigger"
            class="port"
            :title="n.trigger.title"
            :class="{lit: state.links.some(l=>l.exec===n.plugin.name)}"
            :data-exec="n.plugin.name"
            @click="connect(n.plugin.name)"
          >
            <i />{{ n.trigger.label }}
          </button>
          <label class="always"
            ><input
              type="checkbox"
              v-model="state.always"
              :value="n.plugin.name"
              :disabled="
                state.always.length >= 8 &&
                !state.always.includes(n.plugin.name)
              "
            />常驻 <span>always</span></label
          >
        </template>
      </article>
    </div>
  </div>
  <div class="hint" role="status">
    {{
      tip ||
      (source
        ? source + " · " + outputMode + " → 选择右侧触发口，点击空白取消"
        : "多个 M 输出可接到同一个 R 触发口 · 拖动或依次点击两端连线 · 点击连线编辑或断开")
    }}
  </div>
</template>
<style scoped>
.strip,
.head,
.delay,
.always,
.strip label {
  display: flex;
  align-items: center;
  gap: 8px;
}
.strip {
  margin: 6px 0;
  font-size: 13px;
}
.issue { flex-wrap: wrap; }
.issue span { color: #b65c15; white-space: normal; }
.dark .issue span { color: #ffb16d; }
.strip strong {
  margin-right: auto;
}
.viewport {
  max-height: max(260px, calc(100dvh - 405px));
  overflow: auto;
  border: 1px solid var(--line);
  border-radius: 6px;
  background:
    radial-gradient(
        circle,
        color-mix(in srgb, currentColor 12%, transparent) 1px,
        transparent 1px
      )
      0 0/16px 16px,
    #f3f7f9;
  --wire: #007da7;
  font-size: 13px;
}
.dark .viewport {
  background-color: #101010;
  --wire: #55c8f6;
}
.board {
  position: relative;
  min-width: 650px;
}
.wires {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  fill: none;
  color: var(--wire);
  pointer-events: none;
}
g {
  pointer-events: stroke;
  cursor: pointer;
}
g.inactive {
  opacity: 0.48;
}
g:hover,
g:focus {
  color: var(--accent);
}
article {
  overflow: visible;
  border: 0;
  position: absolute;
  background: white;
  box-shadow:
    0 3px 12px #0d283110,
    0 0 0 1px var(--line);
  border-radius: 12px;
}
.dark article {
  background: #252525;
}
article.active,
article.selected {
  z-index: 2;
  outline: 2px solid var(--wire);
}
.head {
  height: 42px;
  padding: 0 11px;
  cursor: grab;
  border-bottom: 1px solid var(--line);
  touch-action: none;
  user-select: none;
}
.head strong,
span {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.head strong {
  flex: 1;
}
.head .badge {
  color: var(--wire);
  font-size: 11px;
  margin-right: 5px;
  opacity: 1;
}
.head .missing { color: #ce6326; }
.head svg,
span {
  opacity: 0.7;
}
b {
  background: #187fa7;
  color: white;
  padding: 3px 6px;
  border-radius: 6px;
}
.orange {
  background: #b66521;
}
input[type="checkbox"] {
  width: 15px;
  height: 15px;
  accent-color: var(--accent);
  cursor: pointer;
  margin: 0;
}
label {
  margin: 0;
}
.port i {
  margin-left: -14px;
}
.output i {
  margin-right: -14px;
}
.delay {
  height: 44px;
  padding: 0 14px;
}
.delay input {
  width: 92px;
  padding: 5px 8px;
  border: 1px solid var(--line);
  border-radius: 6px;
  margin-left: auto;
}
.port,
.output,
.always {
  width: 100%;
  height: 28px;
  justify-content: flex-start;
  padding: 0 7px;
  gap: 9px;
}
.output {
  position: absolute;
  justify-content: flex-end;
  touch-action: none;
}
i {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  border: 2px solid var(--wire);
  flex: none;
}
.lit,
.port:hover,
.output:hover {
  color: var(--wire);
}
.lit i,
.port:hover i,
.output:hover i {
  background: var(--wire);
}
.hint {
  font-size: 12px;
  margin: 9px 0;
  opacity: 0.85;
}
</style>
