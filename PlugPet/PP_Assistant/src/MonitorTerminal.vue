<script setup lang="ts">
import { computed, ref, watch, onUnmounted } from "vue";
import { ChartColumn, Terminal } from "lucide-vue-next";
import { bridge } from "./bridge";
defineProps<{pluginNames:Map<string,string>}>();

type Snapshot = {running:false} | {running:true; log:string; scores:{name:string;value:number}[]};
const emit = defineEmits<{running:[boolean]}>();
const visible = ref(!document.hidden);
const paused = ref(false);
const filter = ref("");
const lines = ref<string[]>([]);
const scores = ref<{name:string;value:number}[]>([]);
const message = ref("正在读取 Monitor…");
const copied = ref("");
const matches = computed(()=>{
  const query = filter.value.trim().toLowerCase();
  return lines.value.filter(line=>line.toLowerCase().includes(query));
});
async function copy() {
  try {
    await navigator.clipboard.writeText(matches.value.join("\n"));
    copied.value="已复制";
  } catch { copied.value="复制失败，请手动选择日志"; }
}
function visibility() { visible.value = !document.hidden; }
document.addEventListener("visibilitychange",visibility);
onUnmounted(()=>document.removeEventListener("visibilitychange",visibility));

watch(()=>visible.value && !paused.value, (active,_,cleanup)=>{
  if (!active) return;
  let cancelled=false, timer:number;
  cleanup(()=>{cancelled=true; window.clearTimeout(timer);});
  async function poll() {
    try {
      const data = await bridge<Snapshot>("monitorTerminal");
      if (cancelled) return;
      emit("running",data.running);
      message.value=data.running ? "" : "Monitor 未运行，请先启动 Monitor。";
      scores.value=data.running ? data.scores : [];
      lines.value=data.running ? data.log.split(/\r?\n/).filter(Boolean).slice(-150).reverse() : [];
    } catch(e) {
      if (cancelled) return;
      message.value=String(e);
      scores.value=[];
      lines.value=[];
    }
    timer=window.setTimeout(poll,1000);
  }
  void poll();
},{immediate:true});
</script>
<template>
  <div class="terminal">
    <aside class="logCard">
      <h2><ChartColumn />评估率</h2>
      <small>{{ paused ? "已暂停显示" : "最近一轮 · 各识别插件最高概率" }}</small>
      <p v-if="!scores.length">{{ message || "等待识别插件完成评估…" }}</p>
      <div v-for="item in scores" :key="item.name" class="score">
        <div><span :title="item.name">{{ pluginNames.get(item.name) ?? item.name }}</span><strong>{{ item.value }}%</strong></div>
        <div class="track" role="meter" :aria-label="item.name" :aria-valuenow="item.value" aria-valuemin="0" aria-valuemax="100">
          <div :style="{width:item.value+'%'}"></div>
        </div>
      </div>
    </aside>
    <div class="logCard">
      <h2><Terminal />Monitor 日志<span class="grow"></span><small>{{ paused ? "已暂停显示" : "最新在前" }} · {{ matches.length }} 行</small></h2>
      <div class="logTools">
        <input type="search" v-model="filter" placeholder="筛选日志" aria-label="筛选 Monitor 日志" @input="copied=''" />
        <button :aria-pressed="paused" @click="paused=!paused">{{ paused ? "恢复显示" : "暂停显示" }}</button>
        <button :disabled="!matches.length" @click="copy">复制结果</button>
        <small role="status">{{ copied }}</small>
      </div>
      <pre class="logView" tabindex="0" aria-label="Monitor 日志内容"><span v-if="!matches.length">{{ message || (filter ? "没有匹配的日志" : "等待 Monitor 输出…") }}</span><span v-for="(line,i) in matches" :key="i" :class="{outgoing:line.includes('[analysis]')}">{{ line }}</span></pre>
    </div>
  </div>
</template>
<style scoped>
.terminal {display:grid;grid-template-columns:minmax(210px,26%) minmax(0,1fr);gap:16px}
.terminal .logCard {height:clamp(320px,52vh,720px);overflow:auto;background:var(--surface);border:1px solid var(--line)}
.terminal h2,.score>div:first-child {display:flex;align-items:center;gap:8px;justify-content:space-between}
.terminal h2 {justify-content:flex-start;margin:0 0 16px;font-size:16px}
small,p {color:var(--quiet);overflow-wrap:anywhere}
.score {margin-top:22px;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.track {margin-top:8px;height:12px;border-radius:4px;background:var(--wash);overflow:hidden}
.track div {height:100%;background:var(--accent);transition:width .25s}
.logView {white-space:pre-wrap;overflow-wrap:anywhere;padding:12px}
@media(max-width:850px){.terminal {grid-template-columns:minmax(0,1fr)}.terminal aside.logCard {height:auto;max-height:260px}}
</style>
