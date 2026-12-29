import test from "node:test";
import assert from "node:assert/strict";
import { crc, ConfigDeviceError, matchesReply, ConfigTimeout, readPlugins, writePlugins } from "../src/workspace.ts";
import { profile, decodeProfile } from "../src/pluginProfile.ts";

const state = {monitors:[{name:"type",enabled:true,cooldown_ms:1000}],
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
