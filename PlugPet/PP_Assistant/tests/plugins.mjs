import test from "node:test";
import assert from "node:assert/strict";
import { crc, ConfigDeviceError, matchesReply, ConfigTimeout, readPlugins, writePlugins } from "../src/workspace.ts";
import { profile, decodeProfile, portLabel, outputModes, inputTrigger } from "../src/pluginProfile.ts";

const state = {monitors:[{name:"type",ports:[{id:"typing",label:"打字"}],enabled:true,cooldown_ms:1000}],
  executors:[{name:"response",enabled:true}],always:["response"],modes:["typing"],
  links:[{monitor:"type",mode:"typing",exec:"response"}],revision:"localOnly",running:true};
const files = [{name:"response",values:{enter:"sa:1", delay_ms:20, password:"private"},revision:"localOnly"}];
const keys = ["enter","delay_ms"];
const text = profile(state,files,keys);

test("plugin transfer only includes portable fields and validates changes",()=>{
  assert.doesNotMatch(text,/localOnly|private|password|running/);
  const incoming=text.replace("sa:1","sa:2");
  const {next,changes}=decodeProfile(incoming,state,files,keys);
  assert.deepEqual(next,state);
  assert.deepEqual(changes,[{name:"response",revision:"localOnly",values:{enter:"sa:2"}}]);
  for(const bad of [text.replace("typing","unknown"),text.replace("delay_ms","password"),
    text.replace("sa:1","sa:1\\ncn:esp"),text.replace(":20",":-1"),"{}"])
    assert.throws(()=>decodeProfile(bad,state,files,keys));
});

test("plugin snapshot uses a separate slot, checks base revision and verifies a lost ACK",async()=>{
  let disk=null, buffer, count=0;
  const ask=async line=>{
    const [op,n,sum,base]=line.split(",");
    let reply;
    if(op==="cfg:pluginread"){
      if(!disk)throw new ConfigDeviceError("read","missing");
      reply=["cfg:file",disk.length,crc(disk),n,disk.subarray(+n,+n+96).toString("hex")].join(",");
    }else if(op==="cfg:plugins"){
      if(base!==(disk?crc(disk):"new"))throw Error("changed");
      buffer=Buffer.alloc(0);reply="cfg:ack,0";
    }else if(op==="cfg:data"){
      assert.equal(+n,buffer.length);
      buffer=Buffer.concat([buffer,Buffer.from(sum,"hex")]);reply="cfg:ack,"+buffer.length;
    }else{
      assert.equal(op,"cfg:end");count++;disk=buffer;throw new ConfigTimeout();
    }
    assert(matchesReply(line,reply));return reply;
  };
  const noop=()=>{};
  assert.equal(await readPlugins(ask,noop),null);
  await writePlugins(text,null,ask,noop);
  assert.equal(disk.toString(),text);
  await assert.rejects(writePlugins(text,null,ask,noop),/changed/);
  await writePlugins(text.replace("sa:1","sa:2"),text,ask,noop);
  assert.equal(count,2);
  await assert.rejects(readPlugins(async()=>"cfg:file,1,00000000,0,41",noop),/校验/);
});

test("activation steps survive transfer and legacy profiles keep local actions",()=>{
  const enhanced={...state,monitors:[{...state.monitors[0],persist:true}],exitBehaviors:{type:[{type:"serial",cmd:"sa:0"}]},behaviors:{type:[{type:"serial",cmd:"sa:3"},{type:"delay",ms:100}]}};
  const wire=profile(enhanced,files,keys);
  assert.deepEqual(decodeProfile(wire,enhanced,files,keys).next,enhanced);
  assert.deepEqual(decodeProfile(text,enhanced,files,keys).next,enhanced);
  for(const bad of [wire.replace('"persist":true','"persist":1'),wire.replace("sa:0","net:pair,secret"),wire.replace("sa:3","net:join,key"),wire.replace("sa:3","字".repeat(86)),wire.replace('"ms":100','"ms":-1')])
    assert.throws(()=>decodeProfile(bad,enhanced,files,keys));
});

test("legacy activity profiles retain only typing parameters and wire actions",()=>{
  const local={...state,behaviors:{},exitBehaviors:{}};
  const legacy={...state,monitors:[{...state.monitors[0],name:"activity"}],
    links:[{...state.links[0],monitor:"activity"}],
    behaviors:{activity:[{type:"serial",cmd:"sa:7"}]},
    exitBehaviors:{activity:[{type:"serial",cmd:"sa:0"}]}};
  const old=profile(legacy,[{name:"activity",values:{typing_prob:89,game_prob:99,watch_exe:"vlc.exe"}}],
    ["typing_prob","game_prob","watch_exe"]);
  const file={name:"type",values:{typing_prob:88},revision:"r"};
  const {next,changes}=decodeProfile(old,local,[file],["typing_prob"]);
  assert.deepEqual(next.links,state.links);
  assert.deepEqual(next.behaviors.type,legacy.behaviors.activity);
  assert.deepEqual(next.exitBehaviors.type,legacy.exitBehaviors.activity);
  assert.deepEqual(changes,[{...file,values:{typing_prob:89}}]);
  assert.throws(()=>decodeProfile(old.replace('"mode":"typing"','"mode":"watching"'),
    {...local,modes:["typing","watching"]},[file],["typing_prob"]));
});

test("typewriter colors and opacity round-trip with strict ranges", () => {
  const values = {font:24, text_color:"#112233", background_color:"#abcdef",
    border_color:"#999999", background_opacity:220};
  const local = [{name:"typewriter", values, revision:"local"}];
  const fields = Object.keys(values);
  const snapshot = profile(state,local,fields);
  const restore = value => decodeProfile(value,state,local,fields).changes;
  assert.deepEqual(restore(snapshot.replace("#999999","#FFFFFF").replace("220","0"))[0].values,
    {border_color:"#FFFFFF",background_opacity:0});
  assert.deepEqual(restore(snapshot.replace('"font":24','"font":24,"anim":7')), []);
  for (const [from,to] of [["#abcdef","red"],["#999999","#aaa"],["220","256"],['"font":24','"font":26']])
    assert.throws(()=>restore(snapshot.replace(from,to)));
});

test("music settings round-trip and older profiles preserve local music wiring",()=>{
  const current={...state,monitors:[...state.monitors,{name:"music",ports:[{id:"music",label:"听音乐"}],enabled:true,cooldown_ms:10000,persist:false}],
    modes:["typing","music"], links:[...state.links,{monitor:"music",mode:"music",exec:"response"}],
    behaviors:{music:[{type:"serial",cmd:"sa:2"}]}};
  const player={name:"music",revision:"here",values:{music_exe:"MusicBee.exe",music_prob:70}};
  const all=[...files,player], fields=[...keys,"music_prob","music_exe"];
  assert.deepEqual(decodeProfile(text,current,all,fields).next,current);
  const snapshot=profile(current,all,fields);
  const decode=s=>decodeProfile(s,current,all,fields);
  assert.deepEqual(decode(snapshot.replace('"music_prob":70','"music_prob":72')).changes,
    [{...player,values:{music_prob:72}}]);
  assert.throws(()=>decode(snapshot.replace('"mode":"music"','"mode":"typing"')));
  assert.throws(()=>decode(snapshot.replace('"music_prob":70','"music_prob":110')));
});

test("multiple monitor modes share one trigger and preserve local links on import",()=>{
  const sensor={name:"sensor",enabled:true,ports:[{id:"day",label:"白天"},{id:"night",label:"夜晚"}]};
  const light={name:"light",enabled:true,ports:[{id:"night",label:"点亮"}],persist:false};
  const generic={...state.executors[0],ports:[{id:"*",label:"通用"}]};
  const current={...state,monitors:[...state.monitors,sensor],executors:[generic,light],
    modes:["typing","day","night"],always:["response","light"],
    links:[...state.links,{monitor:"sensor",mode:"day",exec:"light"}]};
  const stale={...current,links:[{monitor:"sensor",mode:"unreported",exec:"light"}]};
  assert.deepEqual(outputModes(stale,sensor),["day","night"]);
  assert.deepEqual(outputModes(current,sensor),["day","night"]);
  const special=inputTrigger(light);
  assert.equal(special.label,"特殊触发");
  assert(special.accepts("night") && !special.accepts("day"));
  const shared=inputTrigger(generic);
  assert.equal(shared.label,"通用触发");
  assert(current.modes.every(shared.accepts));
  assert.equal(inputTrigger({ports:[]}),undefined);
  const wired={...current,links:[...current.links,
    {monitor:"sensor",mode:"day",exec:"response"},{monitor:"sensor",mode:"night",exec:"response"}]};
  const snapshot=profile(wired,files,keys);
  assert.deepEqual(decodeProfile(snapshot,current,files,keys).next.links,wired.links);
  assert.throws(()=>decodeProfile(snapshot.replace('"exec":"response"','"exec":"light"'),current,files,keys));
  assert.equal(portLabel(current,light,"night"),"点亮");
  assert.equal(portLabel(current,generic,"night"),"夜晚");
  assert.deepEqual(decodeProfile(text,current,files,keys).next,current);
  assert.throws(()=>decodeProfile(text.replace('"exec":"response"','"exec":"light"'),current,files,keys));
});
