import test from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import {
  mkdtempSync,
  copyFileSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  rmSync,
} from "node:fs";
import { inputTrigger } from "../src/pluginProfile.ts";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { createServer } from "node:net";

test(
  "Windows release: local bridge, backup, stale revision and origin checks",
  { skip: process.platform !== "win32", timeout: 20000 },
  async () => {
    const server = createServer().listen(0, "127.0.0.1");
    await once(server, "listening");
    const port = String(server.address().port);
    await new Promise((r) => server.close(r));
    const root = mkdtempSync(join(tmpdir(), "plugpet-host-"));
    mkdirSync(join(root, "PP_Monitor/M_patch/type"), { recursive: true });
    mkdirSync(join(root, "PP_Firmware"));
    for (const file of [
      "manifest.json", "PP_Firmware/firmware.bin",
      "PlugPet.exe",
      "Start_WebUI.bat",
      "PlugPetBus.dll",
      "PP_Assistant.html",
      "PP_Monitor/config.json",
      "PP_Monitor/M_patch/type/type_config.json",
    ])
      copyFileSync(
        new URL("../../../release/" + file, import.meta.url),
        join(root, file),
      );
    const builtins = {
      music:"M_patch/music/m_music", type:"M_patch/type/m_type", watching:"M_patch/watching/m_watching",
      response:"R_patch/response/response", coin_rain:"R_patch/coin_rain/coin_rain",
      typewriter:"R_patch/typewriter/typewriter",
      letter_rain:"R_patch/letter_rain/letter_rain"
    };
    for (const dll of Object.values(builtins)) {
      const path="PP_Monitor/"+dll+".dll";
      mkdirSync(join(root,path,".."),{recursive:true});
      copyFileSync(new URL("../../../release/"+path,import.meta.url),join(root,path));
    }
    const cfg = join(root, "PP_Monitor", "config.json");
    // The working copy may still be using the five-plugin setup.
    const fixture=JSON.parse(readFileSync(cfg,"utf8"));
    if(!fixture.executors.some(p=>p.name==="typewriter")) {
      fixture.executors.push({name:"typewriter",dll:builtins.typewriter+".dll",enabled:false,config:{}});
      writeFileSync(cfg,JSON.stringify(fixture));
    }
    const before = readFileSync(cfg, "utf8");
    const proc = spawn(join(root, "PlugPet.exe"), ["--web"], {
      windowsHide: true,
      cwd: root,
      env: {
        ...process.env,
        WEBUI_NO_BROWSER: "1",
        WEBUI_HOST: "127.0.0.1",
        WEBUI_PORT: port,
      },
    });
    const origin = "http://127.0.0.1:" + port;
    const post = (body, site = origin, path = "/bridge") =>
      fetch(origin + path, {
        method: "POST",
        headers: {
          Origin: site,
          "Content-Type": "application/json",
          "X-PlugPet": "1",
        },
        body: JSON.stringify(body),
      });
    try {
      proc.stderr.on("data", (data) => console.error(data.toString()));
      await Promise.race([
        once(proc.stdout, "data"),
        once(proc, "exit").then(() => {
          throw Error("host exited");
        }),
      ]);
      assert.equal((await fetch(origin + "/")).status, 200);
      assert.equal(
        (await fetch(origin + "/PP_Monitor/config.json")).status,
        404,
      );
      assert.equal(
        (await post({ op: "monitor" }, "https://example.com")).status,
        403,
      );
      assert.equal((await post({op:"deviceVersion",version:"261220"})).status,200);
      assert.equal((await post({op:"deviceVersion",version:"invalid"})).status,400);
      assert.equal((await post({op:"deviceVersion",version:""})).status,200);
      assert.deepEqual(await (await post({op:"monitorTerminal"})).json(),{running:false});
      assert.equal((await post({op:"monitorTerminal"},"https://example.com")).status,403);
      const bundle = (site = origin) => post({}, site, "/bundled-firmware");
      assert.equal((await bundle("https://example.com")).status,403);
      const bin = await bundle();
      assert.equal(bin.status,200);
      assert.deepEqual(Buffer.from(await bin.arrayBuffer()),readFileSync(join(root,"PP_Firmware/firmware.bin")));
      assert.equal(JSON.parse(readFileSync(join(root,"manifest.json"),"utf8")).hostApi,9);
      mkdirSync(join(root,"sdcard/anim/a"),{recursive:true});
      writeFileSync(join(root,"sdcard/config.txt"),"# test");
      writeFileSync(join(root,"sdcard/anim/a/1.espimg"),"123456789");
      const scan = await (await post({op:"sdcardScan"})).json();
      assert.deepEqual(scan.files,[
        {path:"anim/a/1.espimg",size:9},
        {path:"config.txt",size:6},
      ]);
      const checksums = await (await post({op:"sdcardCrc",paths:["anim/a/1.espimg","config.txt"]})).json();
      assert.deepEqual(checksums.files.map(row=>[row.path,row.crc.length]),[["anim/a/1.espimg",8],["config.txt",8]]);
      assert.equal(checksums.files[0].crc,"cbf43926");
      assert.equal((await post({op:"sdcardCrc",paths:["../manifest.json"]})).status,400);
      assert.equal((await post({op:"sdcardCrc",paths:["anim/missing.espimg"]})).status,400);
      writeFileSync(join(root,"manifest.json"),'{"firmwareSha256":"bad"}');
      assert.equal((await bundle()).status,400);
      const cast = {op: "backgroundCast", action: "status"};
      assert.equal((await post({...cast, action:"start", source:"unknown"})).status,400);
      assert.equal((await post(cast, "https://example.com")).status, 403);
      assert.equal((await (await post(cast)).json()).running, false);
      assert.equal((await post({...cast, action:"start", ip:"invalid"})).status, 400);
      const pageState = await (await post({op:"webUpdate",action:"status"})).json();
      assert.equal(pageState.staged, "");
      assert.equal(pageState.canApply, true);
      assert.equal((await post({op:"webUpdate",action:"apply",version:"999999"})).status,400);
      assert.equal((await post({op:"webUpdate",action:"prepare",tag:"not-a-release"})).status,400);
      assert.equal((await post({ op: "ports" })).status, 200);
      assert.equal(
        (await post({ op: "parameters", name: "../config" })).status,
        400,
      );
      const params = await (
        await post({ op: "parameters", name: "type" })
      ).json();
      assert.deepEqual(Object.keys(params.values).sort(),["typing_min_keys","typing_prob","typing_window_ms"]);
      for(const name of Object.keys(builtins)) {
        const p=await (await post({op:"parameters",name})).json();
        assert.equal(p.template,true,JSON.stringify(p));
        assert.ok(Object.keys(p.values).length>0);
        if(name==="music") {
          assert.deepEqual(p.values,{music_exe:"MusicBee.exe",music_prob:70});
          assert.equal((await post({...p,op:"update",values:{music_prob:101}})).status,400);
        }
        if(name==="typewriter") {
          assert.ok(!("anim" in p.values));
          assert.equal(p.values.background_opacity,220);
          const saved=await post({...p,op:"update",values:{font:24,border_color:"#123ABC",background_opacity:0}});
          assert.equal(saved.status,200);
          const read=await (await post({op:"parameters",name})).json();
          assert.deepEqual(read.values,{...p.values,font:24,border_color:"#123ABC",background_opacity:0});
        }
        if(name==="response") {
          assert.equal((await post({...p,op:"update",values:{enter:""}})).status,400);
          p.values.enter="sa:3";
          assert.equal((await post({...p,op:"update"})).status,200);
          const read=await (await post({op:"parameters",name})).json();
          assert.equal(read.values.enter,"sa:3");
          assert.match(read.source,/response_config.json/);
        }
      }
      const originalConfig=JSON.parse(before);
      originalConfig.monitors.find(m=>m.name==="watching").config={prob_browser:71, flag:true};
      writeFileSync(cfg,JSON.stringify(originalConfig));
      const inline=await (await post({op:"parameters",name:"watching"})).json();
      assert.equal(inline.values.flag,true);
      assert.equal(inline.values.prob_browser,71);
      assert.equal(inline.values.prob_player,95);
      writeFileSync(cfg,before);
      assert.equal((await post({...inline,op:"update"})).status,400);
      params.values.typing_prob = 73;
      const change = { ...params, op: "update" };
      assert.equal((await post(change)).status, 200);
      assert.equal((await post(change)).status, 400);
      assert.equal(
        JSON.parse(
          readFileSync(
            join(root, "PP_Monitor/M_patch/type/type_config.json"),
            "utf8",
          ),
        ).typing_prob,
        73,
      );
      assert.equal(
        (await post({ op: "io", lease: "invalid", line: "" })).status,
        400,
      );
      const state = await (await post({ op: "monitor" })).json();
      assert.equal(state.running, false);
      state.showTray = !state.showTray;
      state.monitors[0].enabled = !state.monitors[0].enabled;
      state.executors[0].dll = "untrusted";
      const steps=[{type:"serial",cmd:"sa:3"},{type:"delay",ms:50},
        {type:"wait_serial",match:"bk:esp",timeout_ms:2000},{type:"log",text:"完成"}];
      for(const bad of [Array(17).fill(steps[0]),[{type:"delay",ms:-1}],[{type:"serial",cmd:"a\nb"}]])
        assert.equal((await post({...state,op:"save",behaviors:{type:bad}})).status,400);
      assert.equal((await post({...state,op:"save",exitBehaviors:{type:[{type:"serial",cmd:""}]}})).status,400);
      state.monitors[0].persist=!state.monitors[0].persist;
      state.exitBehaviors.type=steps.slice().reverse();
      state.behaviors.type=steps;
      const edit = { ...state, op: "save" };
      const saved = await post(edit);
      assert.equal(saved.status, 200, await saved.text());
      assert.equal(readFileSync(cfg + ".webui.bak", "utf8"), before);
      const next = JSON.parse(readFileSync(cfg, "utf8"));
      assert.equal(next.monitors[0].persist,state.monitors[0].persist);
      assert.deepEqual(next.exitBehaviors.type,state.exitBehaviors.type);
      assert.deepEqual(next.behaviors.type,steps);
      assert.equal(next.hidden_start, !state.showTray);
      assert.equal(next.monitors[0].enabled, state.monitors[0].enabled);
      assert.deepEqual(next.executors, JSON.parse(before).executors);
      assert.deepEqual(next.behaviors, {...JSON.parse(before).behaviors,type:steps});
      assert.equal((await post(edit)).status, 400);
      const latest = await (await post({ op: "monitor" })).json();
      assert.equal(
        (
          await post({
            ...latest,
            op: "save",
            links: [{ monitor: "unknown", exec: "bad", mode: "bad" }],
          })
        ).status,
        400,
      );
      assert.equal(
        (await post({ ...latest, op: "save", links: [] })).status,
        200,
      );
      assert.deepEqual(JSON.parse(readFileSync(cfg, "utf8")).links, []);
      const disconnected=await (await post({op:"monitor"})).json();
      assert.deepEqual(disconnected.exitBehaviors.type,state.exitBehaviors.type);
      disconnected.exitBehaviors.type=[];
      const cleared=await (await post({...disconnected,op:"save"})).json();
      assert.equal(cleared.exitBehaviors.type,undefined);
      assert.deepEqual(cleared.behaviors.type,steps);
      // Drop DLLs under arbitrary paths while the same WebUI process is serving.
      const original=readFileSync(cfg,"utf8");
      const patch=fileURLToPath(new URL("../../PP_Patch/",import.meta.url));
      const install=(kind,stem)=>{
        const dir=join(root,"PP_Monitor",kind+"_patch","extensions","inside");
        mkdirSync(dir,{recursive:true});
        const dll=join(dir,"unknown.dll");
        const build=spawnSync("gcc",["-shared","-O2","-static","-I"+join(patch,"include"),
          join(patch,"devkit",stem+".c"),join(patch,"devkit","plugin.def"),"-o",dll],
          {windowsHide:true,encoding:"utf8"});
        assert.equal(build.status,0,build.stderr);
        return dir;
      };
      const mdir=install("M","m_fullscreen_demo");
      const rdir=install("R","r_ram_demo");
      writeFileSync(join(mdir,"unrelated.dll"),"unrelated");
      writeFileSync(join(mdir,"fullscreen_demo_config.json"),'{"custom":17}');
      const found=await (await post({op:"monitor"})).json();
      const m=found.monitors.find(p=>p.name==="fullscreen_demo");
      const r=found.executors.find(p=>p.name==="ram_demo");
      assert.equal(m.title,"全屏监控示例");
      assert.equal(r.title,"内存查询示例");
      assert.equal(m.ports[0].label,"全屏示例");
      assert.equal(r.ports[0].id,"demo_fullscreen");
      assert(found.modes.includes("demo_fullscreen"));
      // Serial-only R plugins accept every M output, including new modes.
      for (const name of ["coin_rain","response"]) {
        const target=found.executors.find(p=>p.name===name);
        assert.deepEqual(target.ports.map(p=>p.id),["*"]);
        const trigger=inputTrigger(target);
        assert.equal(trigger.label,"通用触发");
        assert(found.modes.every(mode=>trigger.accepts(mode)));
      }
      for (const name of ["typewriter","letter_rain"]) {
        const trigger=inputTrigger(found.executors.find(p=>p.name===name));
        assert.equal(trigger.label,"特殊触发");
        assert(trigger.accepts("typing") && !trigger.accepts("music"));
      }
      assert(m.discovered && r.discovered && !m.enabled && !r.enabled);
      assert(found.warnings.some(w=>w.includes("unrelated.dll")));
      assert.equal(readFileSync(cfg,"utf8"),original);
      assert.equal((await post({...cleared,op:"save"})).status,400);
      const custom=await (await post({op:"parameters",name:m.name})).json();
      assert.deepEqual(custom.values,{custom:17});
      assert.equal((await post({...custom,op:"update",values:{custom:19}})).status,200);
      m.enabled=r.enabled=true;
      m.dll="untrusted.dll";
      found.links=[{monitor:m.name,mode:"typing",exec:r.name}];
      assert.equal((await post({...found,op:"save"})).status,400);
      found.links[0].mode="demo_fullscreen";
      found.links.push(
        {monitor:"music",mode:"music",exec:"coin_rain"},
        {monitor:"watching",mode:"watching",exec:"coin_rain"},
      );
      assert.equal((await post({...found,op:"save"})).status,200);
      const installed=JSON.parse(readFileSync(cfg,"utf8"));
      assert.deepEqual(installed.bindings.demo_fullscreen,["ram_demo"]);
      assert.deepEqual(installed.bindings.music,["coin_rain"]);
      assert.deepEqual(installed.bindings.watching,["coin_rain"]);
      assert.deepEqual(installed.links,found.links);
      assert.equal(installed.monitors.find(p=>p.name===m.name).dll,join("M_patch","extensions","inside","unknown.dll"));
      rmSync(join(rdir,"unknown.dll"));
      const missing=await (await post({op:"monitor"})).json();
      assert(missing.executors.find(p=>p.name===r.name).missing);
      assert.deepEqual(missing.links,found.links);
      const duplicate = spawnSync(join(root, "PlugPet.exe"), ["--web"], {
        windowsHide: true, timeout: 4000, encoding: "utf8",
        env: { ...process.env, WEBUI_NO_BROWSER: "1", WEBUI_PORT: port },
      });
      assert.equal(duplicate.status, 0);
      assert.match(duplicate.stdout, /already running/);
      const stopped = once(proc, "exit");
      const stop = spawnSync("cmd.exe", ["/d", "/c", "Start_WebUI.bat", "--stop"], {
        cwd: root,
        windowsHide: true, timeout: 4000,
      });
      assert.equal(stop.status, 0);
      assert.equal((await stopped)[0], 0);
      await assert.rejects(fetch(origin, { signal: AbortSignal.timeout(1500) }));
    } finally {
      if (proc.exitCode === null) {
        const exit = once(proc, "exit");
        proc.kill();
        await exit;
      }
      rmSync(root, { recursive: true, force: true, maxRetries: 3 });
    }
  },
);
