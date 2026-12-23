<script setup lang="ts">
import { ref, computed } from "vue";
import Media from "./Media.vue";
import UiPreview from "./UiPreview.vue";
import { decodeEspimg } from "./media";
import { parseUiDescription, sceneAssetPaths } from "./uiScene";
import {
  buildCommand,
  defaultCommand,
  draftError,
  parseCommand,
  rawCommandError,
  type CommandDraft,
  type CommandKind,
  type ClearTarget,
} from "./commands";
const media = ref(false);
import { watch, watchEffect } from "vue";
import { defaults, thresholds, type sample } from "./touch";
const scale = computed(() =>
  Math.max(30, ...(props.live ?? []).map((c) => c.press * 1.25)),
);
function percent(v: number | null) {
  return Math.min(100, Math.max(0, ((v ?? 0) * 100) / scale.value)) + "%";
}
const tuning = ref(false),
  pairs = ref(defaults()),
  thresholdError = ref("");
function addResource(raw: string, written: boolean) {
  text.value = raw;
  inspection.value = written ? "素材已校验 · 配置待写入" : "新资源需解压到 TF 卡";
  status.value = written ? "已添加素材索引。点击「写入配置」将索引、触摸事件和阈值一起发送到设备。" : "请先解压素材，再写入配置。";
  persist();
}
import {
  MousePointer2,
  Activity,
  Images,
  Folder,
  FileOutput,
  ArrowDownToLine,
  FolderOpen,
  Download,
  Upload,
  Usb,
  Play,
  Trash2,
  ChevronUp,
  ChevronDown,
  Plus,
  Pencil,
} from "lucide-vue-next";
import {
  events,
  parseConfig,
  checkCommand,
  readDevice,
  writeDevice,
} from "./workspace";
const props = defineProps<{
  transferring: boolean;
  wifiIp: string;
  live?: ReturnType<typeof sample>;
  connected: boolean;
  visible: boolean;
  ask: (cmd: string) => Promise<string>;
  send: (cmd: string) => Promise<void>;
  download: (file: Blob, name: string) => void;
}>();
const emit = defineEmits<{
  backup: [];
  connect: [];
  transfer: [boolean];
  use: [string];
}>();
const local = "plugpet.config.v1";
const text = ref(""),
  status = ref("打开本地 config.txt，或连接 ESP32 后读取设备配置。"),
  source = ref("未加载");
let original = "";
const pending = ref(false);
const link = computed(() => props.wifiIp ? "Wi-Fi · " + props.wifiIp : "UART");
const writingMedia = ref(false);
function mediaTransfer(active: boolean) {
  writingMedia.value = active;
  emit("transfer", active);
}
const noReply = ref(false);
watchEffect((cleanup) => {
  noReply.value = false;
  if (!props.visible || !props.connected || !tuning.value || pending.value || props.transferring)
    return;
  let attempts = 0,
    sending = false,
    stopped = false;
  const timer = window.setInterval(async () => {
    if (document.hidden || sending) return;
    const current = props.live?.[0];
    if (current) attempts = 0;
    noReply.value = !current && attempts >= 6;
    const extended = current
      ? current.perChannel
      : attempts < 2 || attempts % 2 === 1;
    if (!current) attempts++;
    if (noReply.value && attempts % 5 !== 0) return;
    sending = true;
    try {
      await props.send(extended ? "cn:touch,channels" : "cn:touch");
    } catch (e) {
      if (!stopped) status.value = String(e);
    } finally {
      sending = false;
    }
  }, 500);
  cleanup(() => {
    stopped = true;
    clearInterval(timer);
  });
});
try {
  const draft = localStorage.getItem(local);
  if (draft) {
    parseConfig(draft);
    text.value = draft;
    source.value = "浏览器草稿";
    status.value = "已恢复上次工作区。写卡前会核对设备原配置。";
    original = localStorage.getItem(local + ".base") || "";
  }
} catch {}
const cfg = computed(() => parseConfig(text.value || "[event]"));
const index = ref(0),
  event = computed(() => events[index.value]),
  actions = computed(() => cfg.value.actions(event.value.key));
const input = ref<HTMLInputElement>(),
  folder = ref<HTMLInputElement>(),
  inspection = ref(""),
  cmd = ref(""),
  edit = ref(-1);
const draft = ref<CommandDraft | null>(null);
const cmdError = computed(() =>
  draft.value ? draftError(draft.value) : rawCommandError(cmd.value),
);
type PreviewPicture = { url: string; w: number; h: number };
type PreviewUi = { text: string; missing: string[]; error: string; dynamic: boolean };
const previewAssets = ref<Record<string, PreviewPicture>>({});
const uiPreviews = ref<Record<string, PreviewUi>>({});
const uiAssets = ref<Record<string, PreviewPicture>>({});
const previewLoading = ref(false);
let previewGeneration = 0;
const previewKey = computed(() =>
  draft.value ? draft.value.kind + ":" + draft.value.index : "",
);
const previewAsset = computed(() => previewAssets.value[previewKey.value]);
const previewUi = computed(() =>
  draft.value?.kind === "ui" ? uiPreviews.value["ui:" + draft.value.index] : undefined,
);
const info = [
  "松开时立即执行",
  "按下时立即执行",
  "松开后等待已启用的动画回报，再执行接续动作",
  "接续阶段需要的回报到齐后执行，可用于恢复待机",
];
function readThresholds() {
  try {
    pairs.value = thresholds(text.value).values;
    thresholdError.value = "";
  } catch (e) {
    thresholdError.value = String(e);
  }
}
watch(text, readThresholds, { immediate: true });
function editThresholds() {
  try {
    text.value = thresholds(text.value).update(pairs.value);
    thresholdError.value = "";
    status.value = "阈值已更新到工作区。点击「写入配置」保存到 TF 卡并重载。";
    persist();
  } catch (e) {
    thresholdError.value = String(e);
  }
}
function persist() {
  try {
    localStorage.setItem(local + ".base", original);
    localStorage.setItem(local, text.value);
  } catch {
    status.value = "无法写入浏览器草稿，请下载配置备份";
  }
}
function reset() {
  edit.value = -1;
  cmd.value = "";
  draft.value = null;
}
function syncDraft() {
  draft.value = parseCommand(cmd.value)?.draft ?? null;
}
function chooseResource(r: { kind: string; id: number }) {
  if (r.kind !== "anim" && r.kind !== "img" && r.kind !== "ui") return;
  cmd.value = buildCommand(defaultCommand(r.kind, r.id));
  draft.value = parseCommand(cmd.value)?.draft ?? null;
}
function chooseClear(target: ClearTarget) {
  draft.value = { ...defaultCommand("clear", 0), clearTarget: target };
  cmd.value = buildCommand(draft.value);
}
function clearName(target: ClearTarget) {
  return target === "ui"
    ? "全部界面"
    : target === "anim"
      ? "动画和叠加快照"
      : target === "img"
        ? "全部图片"
        : "全部画面";
}
function updateNumber(
  key: "index" | "x" | "y" | "loops" | "stopFrame" | "cleanFrame" | "width" | "height",
  nullable: boolean,
  event: Event,
) {
  if (!draft.value) return;
  const raw = (event.target as HTMLInputElement).value;
  const value = raw === "" ? null : Number(raw);
  const fields = draft.value as unknown as Record<string, number | null>;
  fields[key] = nullable ? value : (value ?? (key === "stopFrame" || key === "cleanFrame" ? -1 : 0));
}
watch(
  draft,
  (value) => {
    if (value) cmd.value = buildCommand(value);
  },
  { deep: true },
);
function resourceName(kind: string, id: number) {
  return (
    cfg.value.resources.find((r) => r.kind === kind && r.id === id)?.name ||
    (kind === "ui" ? "界面" : kind === "img" ? "图片" : "动画") + " " + id
  );
}
const previewSize = computed(() => {
  const d = draft.value;
  const a = previewAsset.value;
  if (!d) return { w: 0, h: 0 };
  if (d.kind === "clear") return { w: 176, h: 108 };
  if (d.kind === "ui") return previewUi.value && !previewUi.value.error ? { w: 240, h: 240 } : { w: 200, h: 140 };
  if (d.kind === "img" && d.width > 0 && d.height > 0)
    return { w: d.width, h: d.height };
  return a ? { w: a.w, h: a.h } : { w: 120, h: 80 };
});
const previewPos = computed(() => {
  const d = draft.value,
    s = previewSize.value;
  return {
    x: d?.x ?? Math.round((240 - s.w) / 2),
    y: d?.y ?? Math.round((240 - s.h) / 2),
  };
});
const previewStyle = computed(() => {
  const p = previewPos.value,
    s = previewSize.value;
  return {
    left: (p.x / 240) * 100 + "%",
    top: (p.y / 240) * 100 + "%",
    width: (s.w / 240) * 100 + "%",
    height: (s.h / 240) * 100 + "%",
  };
});
const previewMirror = computed(() => {
  const m = draft.value?.mirror || "";
  if (!m) return "none";
  return `scale(${m.includes("x") ? -1 : 1}, ${m.includes("y") ? -1 : 1})`;
});
let dragStart:
  | { px: number; py: number; x: number; y: number; scale: number }
  | null = null;
function startDrag(e: PointerEvent) {
  if (!draft.value || draft.value.kind === "clear" || (e.pointerType === "mouse" && e.button !== 0)) return;
  const stage = (e.currentTarget as HTMLElement).parentElement;
  if (!stage) return;
  dragStart = {
    px: e.clientX,
    py: e.clientY,
    x: previewPos.value.x,
    y: previewPos.value.y,
    scale: 240 / stage.getBoundingClientRect().width,
  };
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  e.preventDefault();
}
function moveDrag(e: PointerEvent) {
  if (!dragStart || !draft.value) return;
  const clamp = (v: number) => Math.min(239, Math.max(-240, Math.round(v)));
  draft.value.x = clamp(dragStart.x + (e.clientX - dragStart.px) * dragStart.scale);
  draft.value.y = clamp(dragStart.y + (e.clientY - dragStart.py) * dragStart.scale);
}
function endDrag(e: PointerEvent) {
  dragStart = null;
  const el = e.currentTarget as HTMLElement;
  if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
}
function previewPath(r: {
  kind: string;
  name: string;
  dir?: string;
  prefix?: string;
  start?: string;
}) {
  const dir = (r.dir || "").replaceAll("\\", "/").replace(/^\/+|\/+$/g, "");
  if (r.kind === "img")
    return (dir.endsWith(".espimg")
      ? dir
      : dir + "/" + (r.name || dir.split("/").pop() || "") + ".espimg"
    ).toLowerCase();
  if (r.kind === "anim") {
    const prefix = r.prefix || dir.split("/").pop() || "";
    return (dir + "/" + prefix + "_" + (Number(r.start || 0) || 0) + ".espimg").toLowerCase();
  }
  if (r.kind === "ui") return dir.toLowerCase();
  return "";
}
async function readPreviews(raw: string, files: File[]) {
  const generation = ++previewGeneration;
  previewAssets.value = {};
  uiPreviews.value = {};
  uiAssets.value = {};
  previewLoading.value = true;
  const assets: Record<string, PreviewPicture> = {};
  const uiDocs: Record<string, PreviewUi> = {};
  const images: Record<string, PreviewPicture> = {};
  const byPath = new Map(
    files.map((f) => [f.webkitRelativePath.split("/").slice(1).join("/").toLowerCase(), f]),
  );
  const decoded = new Map<string, PreviewPicture | undefined>();
  const decode = async (path: string) => {
    const key = path.replaceAll("\\", "/").replace(/^\/+/, "").toLowerCase();
    if (decoded.has(key)) return decoded.get(key);
    let picture: PreviewPicture | undefined;
    const file = byPath.get(key);
    if (file && file.size <= 2_000_000) {
      try {
        const image = decodeEspimg(new Uint8Array(await file.arrayBuffer()));
        const canvas = document.createElement("canvas");
        canvas.width = image.w;
        canvas.height = image.h;
        canvas.getContext("2d")!.putImageData(new ImageData(image.rgba, image.w, image.h), 0, 0);
        picture = { url: canvas.toDataURL("image/png"), w: image.w, h: image.h };
      } catch {
        /* 单张解码失败不阻止目录加载；舞台对应位置不绘制或回退示意图。 */
      }
    }
    decoded.set(key, picture);
    return picture;
  };
  try {
    for (const r of parseConfig(raw).resources) {
      if (r.kind === "anim" || r.kind === "img") {
        const picture = await decode(previewPath(r));
        if (picture) assets[r.kind + ":" + r.id] = picture;
        continue;
      }
      if (r.kind !== "ui") continue;
      const key = r.kind + ":" + r.id;
      const file = byPath.get(previewPath(r));
      if (!file) {
        uiDocs[key] = { text: "", missing: [], dynamic: false, error: "未找到界面文件，无法显示实际画面" };
        continue;
      }
      if (file.size > 1_000_000) {
        uiDocs[key] = { text: "", missing: [], dynamic: false, error: "界面文件过大，未载入预览" };
        continue;
      }
      try {
        const text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
        const scene = parseUiDescription(text);
        const missing: string[] = [];
        for (const path of sceneAssetPaths(text)) {
          const picture = await decode(path);
          if (picture) images[path] = picture;
          else missing.push(path);
        }
        uiDocs[key] = { text, missing, dynamic: scene.dynamic, error: "" };
      } catch (err) {
        uiDocs[key] = { text: "", missing: [], dynamic: false, error: "界面文件读取失败：" + String(err) };
      }
    }
    if (generation === previewGeneration) {
      previewAssets.value = assets;
      uiPreviews.value = uiDocs;
      uiAssets.value = images;
    }
  } finally {
    if (generation === previewGeneration) previewLoading.value = false;
  }
}
function replace(raw: string, name: string, files?: File[]) {
  parseConfig(raw);
  if (
    text.value &&
    raw !== text.value &&
    !confirm("替换工作区配置？未下载的事件修改会被覆盖。")
  )
    return;
  original = raw;
  inspection.value = files ? inspectFiles(raw, files) : "";
  previewGeneration++;
  previewAssets.value = {};
  uiPreviews.value = {};
  uiAssets.value = {};
  previewLoading.value = false;
  text.value = raw;
  source.value = name;
  index.value = 0;
  reset();
  status.value = "已加载配置。素材仍保存在 TF 卡，不通过串口传图。";
  persist();
}
function inspectFiles(raw: string, files: File[]) {
  const paths = new Set(
    files.map((f) =>
      f.webkitRelativePath.split("/").slice(1).join("/").toLowerCase(),
    ),
  );
  const absent: string[] = [];
  for (const r of parseConfig(raw).resources) {
    const dir = (r.dir || "")
      .replaceAll("\\", "/")
      .replace(/^\/+|\/+$/g, "")
      .toLowerCase();
    if (r.kind === "img") {
      const path = dir.endsWith(".espimg")
        ? dir
        : dir +
          "/" +
          (r.name.toLowerCase() || dir.split("/").pop()) +
          ".espimg";
      if (!paths.has(path)) absent.push("图片 " + r.id);
    } else if (r.kind === "ui") {
      if (!paths.has(dir)) absent.push("界面 " + r.id);
    } else {
      const prefix = r.prefix?.toLowerCase() || dir.split("/").pop();
      const n = Number(r.frames);
      if (!Number.isInteger(n) || n <= 0 || n > 65535) {
        absent.push("动画 " + r.id + " 帧数异常");
        continue;
      }
      let missing = 0;
      for (let i = 0; i < n; i++)
        if (
          !paths.has(
            dir + "/" + prefix + "_" + (Number(r.start || 0) + i) + ".espimg",
          )
        )
          missing++;
      if (missing) absent.push("动画 " + r.id + " 缺 " + missing + " 帧");
    }
  }
  return absent.length
    ? "请核对：" + absent.join("，")
    : "界面、图片和动画帧路径检查通过";
}
async function open(e: Event) {
  const el = e.target as HTMLInputElement,
    files = Array.from(el.files || []),
    file =
      el === folder.value
        ? files.find((f) => /^[^/]+\/config\.txt$/i.test(f.webkitRelativePath))
        : files[0];
  el.value = "";
  if (!file) {
    status.value = "目录根部未找到 config.txt";
    return;
  }
  try {
    if (file.size > 65536) throw Error("文件超过 64 KiB");
    const raw = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
      await file.arrayBuffer(),
    );
    replace(
      raw,
      file.webkitRelativePath || file.name,
      el === folder.value ? files : undefined,
    );
    if (el === folder.value) void readPreviews(raw, files);
  } catch (err) {
    status.value = String(err);
  }
}
function store(list: string[]) {
  try {
    text.value = cfg.value.update(event.value.key, list);
    reset();
    status.value = "事件已更新至工作区，尚未写入配置。";
    persist();
  } catch (err) {
    status.value = String(err);
  }
}
function change(i: number, d: number) {
  const list = actions.value.slice();
  const [s] = list.splice(i, 1);
  if (d) list.splice(i + d, 0, s);
  store(list);
}
function apply() {
  const list = actions.value.slice();
  list[edit.value < 0 ? list.length : edit.value] = cmd.value.trim();
  store(list);
}
function build() {
  if (!draft.value) {
    status.value = "请选择资源，或输入动画、图片、界面的受支持参数指令。";
    return;
  }
  if (cmdError.value) {
    status.value = cmdError.value;
    return;
  }
  cmd.value = buildCommand(draft.value);
  status.value = draft.value.kind === "clear"
    ? "清除指令已更新。它只隐藏画面，不卸载素材缓存或删除动态组件。"
    : "参数已更新。可在预览中拖动资源调整 X/Y，再添加到事件或立即执行。";
}
async function run(line: string) {
  try {
    checkCommand(line);
    await props.send(line.replace(/^(sa|su|ev|pl|ul|ef|cn|clr),/i, "$1:"));
    status.value = "已发送 " + line;
  } catch (err) {
    status.value = String(err);
  }
}
function download(raw: string, name = "config.txt") {
  props.download(new Blob([raw], { type: "text/plain" }), name);
}
async function transfer(write: boolean) {
  if (pending.value || writingMedia.value) return;
  pending.value = true;
  emit("transfer", true);
  try {
    status.value = "正在读取设备配置…";
    const remote = await readDevice(
      props.ask,
      (n) => (status.value = "读取配置 " + n + "%"),
    );
    if (!write) {
      replace(remote, "ESP32");
      return;
    }
    if (remote !== original && remote !== text.value) {
      throw Error(
        "设备配置与工作区来源不一致，已停止写入。可手动备份设备配置，保存草稿后再读取设备。",
      );
    }
    if (remote === text.value) {
      status.value = "配置已一致，无需重复写卡。";
      return;
    }
    if (
      !confirm(
        "将通过 " + link.value + " 写入 config.txt（含触摸阈值、事件和资源索引），不传素材。写入后将重载设备，继续吗？",
      )
    ) {
      status.value = "已取消";
      return;
    }
    await writeDevice(
      text.value,
      props.ask,
      (n) => (status.value = "发送配置 " + n + "%"),
    );
    original = text.value;
    if (inspection.value === "素材已校验 · 配置待写入") inspection.value = "素材与配置已写入";
    status.value = "设备已确认写入并重载。可用设备测试检查事件。";
    persist();
  } catch (err) {
    status.value = String(err);
  } finally {
    pending.value = false;
    emit("transfer", false);
  }
}
</script>
<template>
  <fieldset :disabled="pending || (transferring && !writingMedia)" class="work">
    <div class="rail" :inert="writingMedia">
      <div class="sections">
        <button
          :class="{ chosen: !media && !tuning }"
          @click="
            media = false;
            tuning = false;
          "
        >
          <MousePointer2 />触摸事件
        </button>
        <button
          :class="{ chosen: tuning }"
          @click="
            media = false;
            tuning = true;
          "
        >
          <Activity />触摸阈值
        </button>
        <button
          :class="{ chosen: media }"
          @click="
            media = true;
            tuning = false;
          "
        >
          <Images />素材制作
        </button>
      </div>

      <div class="files">
        <input hidden ref="input" type="file" accept=".txt" @change="open" />
        <input
          hidden
          ref="folder"
          type="file"
          webkitdirectory
          multiple
          @change="open"
        />
        <button @click="folder?.click()"><Folder />打开目录</button>
        <button @click="input?.click()"><FolderOpen />打开配置</button>
        <button :disabled="!text || !!thresholdError" @click="download(text)">
          <Download />保存配置
        </button>
        <button :disabled="!text" @click="emit('use', text)">
          <FileOutput />用于界面导出
        </button>
      </div>
    </div>
    <div class="desk">
      <div class="bar" :inert="writingMedia">
        <div class="device"><i :class="{online:connected}" />{{connected ? link + " 已连接" : "设备未连接"}}</div><span class="grow" />
        <button @click="emit('connect')">
          <Usb />{{ connected ? "断开" : "连接设备" }}
        </button>
        <button :disabled="!connected" @click="emit('backup')" title="读取设备当前配置并下载 device-backup.txt">
          <Download />备份设备配置
        </button>
        <button :disabled="!connected" @click="transfer(false)">
          <ArrowDownToLine />读取配置
        </button>
        <button
          class="primary"
          :disabled="!connected || !text || !!cmd || !!thresholdError"
          @click="transfer(true)"
        >
          <Upload />写入配置
        </button>
      </div>
      <div class="summaryLine">
        <b :title="source">{{ source }}</b><span>
          {{ cfg.resources.filter((r) => r.kind === "anim").length }} 个动画 ·
          {{ cfg.resources.filter((r) => r.kind === "img").length }} 张图片 ·
          {{ cfg.resources.filter((r) => r.kind === "ui").length }}
          个界面 </span
        ><span v-if="inspection">{{ inspection }}</span>
      </div>
      <div class="bodyPane">
        <div v-show="media">
        <Media
          :active="media && visible"
          :base="text"
          :wifi-ip="connected ? wifiIp : ''"
          @transfer="mediaTransfer"
          :download="props.download"
          @add="addResource"
        />
        </div>
        <div v-if="tuning">
          <p>
            按下阈值越低越灵敏。松开值必须低于按下值。默认按下 15%，松开 5%。
          </p>
          <p role="status" v-if="connected && !live && noReply">
            未收到触摸数据，正在自动重试。若 Monitor
            正在运行，请暂停高频插件。也可在串口终端发送
            cn:touch，检查固件是否返回 bk:touch。
          </p>
          <p v-if="live && !live[0].perChannel">
            设备返回全局阈值。若要独立调整三路阈值，请更新固件。
          </p>
          <div class="sensors">
            <div v-for="(label, i) in ['左键', '中键', '右键']" :key="label">
              <div class="reading" :class="{ pressed: live?.[i].pressed }">
                <div class="channel">
                  <strong
                    >{{ label }} · GPIO{{ live?.[i].gpio ?? 4 + i }}</strong
                  ><b>{{
                    live
                      ? live[i].pressed
                        ? "按下"
                        : "松开"
                      : connected
                        ? pending
                          ? "传输中"
                          : noReply
                            ? "无应答"
                            : "采样中"
                        : "离线"
                  }}</b>
                </div>
                <div class="channel">
                  <strong class="delta">{{
                    live
                      ? ((live[i].change ?? 0) > 0 ? "+" : "") + live[i].delta
                      : "—"
                  }}</strong><small>变化率</small>
                </div>
                <div
                  class="meter"
                  :title="
                    '量程 0–' + scale + '%，短线为设备松开值，长线为按下值'
                  "
                >
                  <div
                    :style="{ width: percent(live?.[i].change ?? null) }"
                  ></div>
                  <template v-if="live"
                    ><i :style="{ left: percent(live[i].release) }" /><i
                      :style="{ left: percent(live[i].press) }"
                  /></template>
                </div>
                <div class="stats">
                  <span
                    >原始<strong>{{ live?.[i].raw ?? "—" }}</strong></span
                  ><span
                    >滤波<strong>{{ live?.[i].filtered ?? "—" }}</strong></span
                  ><span
                    >基线<strong>{{ live?.[i].base ?? "—" }}</strong></span
                  >
                </div>
                <small>{{
                  live
                    ? "设备按下 " +
                      live[i].press +
                      "% · 松开 " +
                      live[i].release +
                      "%"
                    : connected
                      ? pending
                        ? "配置传输期间暂停采样"
                        : noReply
                          ? "正在重试…"
                          : "等待设备采样…"
                      : "未连接设备"
                }}</small>
              </div>
              <label v-for="(field, j) in ['按下 %', '松开 %']"
                >{{ field }}
                <input
                  type="number"
                  :aria-label="label + field"
                  min="1"
                  max="100"
                  :disabled="!text"
                  v-model.number="pairs[i * 2 + j]"
                  @input="editThresholds"
                />
              </label>
            </div>
          </div>
          <p v-if="!text">请先读取设备配置或打开 config.txt。</p>
          <div class="tools" v-else>
            <button
              :disabled="!live"
              @click="
                pairs = live!.flatMap((c) => [c.press, c.release]);
                editThresholds();
              "
            >
              填入设备值
            </button>
            <button
              @click="
                pairs = defaults();
                editThresholds();
              "
            >
              恢复默认阈值
            </button>
            <button v-if="thresholdError" @click="readThresholds">
              撤销无效输入
            </button>
            <span v-if="cmd">请先在触摸事件中应用或清空待编辑指令。</span>
          </div>
        </div>
        <p v-if="thresholdError" class="warning">{{ thresholdError }}</p>
        <div class="columns" v-show="!media && !tuning">
          <div class="events">
            <h4>选择事件</h4>
            <button
              v-for="(e, i) in events"
              :class="{ active: i === index }"
              @click="
                index = i;
                reset();
              "
            >
              {{ e.label }}<small>{{ cfg.actions(e.key).length }} / 4</small>
            </button>
          </div>
          <div class="editor">
            <div class="tools">
              <b>{{ event.label }} · ev:{{ event.id }}</b
              ><span class="grow"></span
              ><button :disabled="!connected" @click="run('ev:' + event.id)">
                <Play />设备测试
              </button>
            </div>
            <p>
              {{
                event.id === 12 ? "开机首次加载成功后执行" : info[event.id % 4]
              }}。设备测试执行卡上的配置。
            </p>
            <div
              class="tools action"
              v-for="(s, i) in actions"
              :class="{ active: edit === i }"
            >
              <code class="grow" :title="s">{{ s }}</code>
              <button title="上移" :disabled="!i" @click="change(i, -1)">
                <ChevronUp /></button
              ><button
                title="下移"
                :disabled="i === actions.length - 1"
                @click="change(i, 1)"
              >
                <ChevronDown />
              </button>
              <button
                title="编辑"
                @click="
                  edit = i;
                  cmd = s;
                  syncDraft();
                "
              >
                <Pencil />
              </button>
              <button title="删除" @click="change(i, 0)"><Trash2 /></button>
            </div>
            <div class="empty" v-if="!actions.length">
              {{
                text
                  ? "此事件暂无指令，请在下方添加。"
                  : "读取设备或打开配置后，即可编辑事件。"
              }}
            </div>
            <h4>指令编辑器</h4>
            <div class="resources">
              <button
                v-for="r in cfg.resources"
                :class="{ active: draft?.kind === r.kind && draft?.index === r.id }"
                @click="chooseResource(r)"
              >
                {{ r.kind === "anim" ? "动画" : r.kind === "img" ? "图片" : "界面" }}
                {{ r.id }} · {{ r.name }}
              </button>
            </div>
            <div class="clearBar" aria-label="清除当前画面">
              <span>清除画面</span>
              <button
                v-for="t in (['all', 'ui', 'anim', 'img'] as ClearTarget[])"
                :key="t"
                :class="{ active: draft?.kind === 'clear' && draft.clearTarget === t }"
                @click="chooseClear(t)"
              >
                {{ clearName(t) }}
              </button>
            </div>
            <p class="clearHint">仅隐藏当前显示内容，保留素材缓存和动态组件，可立即重新显示。</p>
            <div v-if="draft" class="commandStudio">
              <div class="stage" aria-label="240×240 屏幕资源位置预览">
                <div class="stageTop"><span>ST7789</span><b>240 × 240</b></div>
                <div class="stageChecker">
                  <div
                    class="stageLayer"
                    :class="draft.kind"
                    :style="previewStyle"
                    tabindex="0"
                    :aria-label="draft.kind === 'clear' ? `${clearName(draft.clearTarget)}预览` : `${resourceName(draft.kind, draft.index)}，拖动以调整位置`"
                    @pointerdown="startDrag"
                    @pointermove="moveDrag"
                    @pointerup="endDrag"
                    @pointercancel="endDrag"
                  >
                    <template v-if="draft.kind === 'clear'">
                      <div class="stagePlaceholder">
                        <span>清除画面</span>
                        <strong>{{ clearName(draft.clearTarget) }}</strong>
                        <small>仅清除显示 · 不卸载资源</small>
                      </div>
                    </template>
                    <UiPreview
                      v-else-if="draft.kind === 'ui' && previewUi && !previewUi.error"
                      :description="previewUi.text"
                      :assets="uiAssets"
                    />
                    <img
                      v-else-if="previewAsset && draft.kind !== 'ui'"
                      :src="previewAsset.url"
                      :alt="resourceName(draft.kind, draft.index)"
                      :style="{ transform: previewMirror }"
                      draggable="false"
                    />
                    <div v-else class="stagePlaceholder" :style="{ transform: previewMirror }">
                      <span>{{ draft.kind === "ui" ? "界面" : draft.kind === "img" ? "图片" : "动画" }}</span>
                      <strong>{{ resourceName(draft.kind, draft.index) }}</strong>
                      <small v-if="draft.kind === 'ui' && previewLoading">正在读取实际界面与图片素材…</small>
                      <small v-else-if="draft.kind === 'ui' && previewUi?.error">{{ previewUi.error }}</small>
                      <small v-else-if="draft.kind === 'ui'">示意图 · 打开素材目录可加载实际画面</small>
                      <small v-else>示意图 · 打开素材目录可预览首帧</small>
                    </div>
                    <i v-if="draft.kind !== 'clear' && draft.overlay" class="ovBadge">叠加</i>
                  </div>
                </div>
              </div>
              <div class="stageSide">
                <template v-if="draft.kind === 'clear'">
                  <strong>清除当前画面</strong>
                  <p class="dragHint">选择要隐藏的范围。清除后屏幕保留系统底色，不会卸载配置中的资源，也不会删除动态组件。</p>
                  <p class="modeHint">动画清除会停止播放并同时隐藏冻结的叠加快照；界面和图片可单独清除或再次显示。</p>
                </template>
                <template v-else>
                <strong>画面与位置</strong>
                <p class="dragHint">拖动预览中的资源，或直接修改数值，X/Y 会实时同步。屏幕坐标原点在左上角。</p>
                <div class="stageReadout">
                  <span>X <b>{{ previewPos.x }}</b></span>
                  <span>Y <b>{{ previewPos.y }}</b></span>
                  <span>尺寸 <b>{{ previewSize.w }} × {{ previewSize.h }}</b></span>
                </div>
                <p v-if="draft.kind === 'ui' && previewUi && !previewUi.error" class="modeHint previewSource">
                  已按实际界面素材绘制<template v-if="previewUi.dynamic">，实时信号与时钟为示意值</template>。
                  <span v-if="previewUi.missing.length">缺少图片：{{ previewUi.missing.join("、") }}</span>
                </p>
                <label class="overlayChoice">
                  <input type="checkbox" v-model="draft.overlay" />
                  <span><strong>叠加显示</strong><small>保留上一画面，把当前内容显示在最前；关闭则替换上一画面。</small></span>
                </label>
                <p v-if="draft.kind === 'anim' && draft.overlay" class="modeHint">动画叠加会把上一帧画面冻结为背景，再在背景上播放当前动画。</p>
                <p v-else-if="draft.overlay" class="modeHint">上一画面保留在下面；透明的图片区域可透出下方内容。</p>
                </template>
              </div>
            </div>
            <div v-if="draft" class="tools params commandFields">
              <label>类型
                <select v-model="draft.kind">
                  <option value="anim">动画</option>
                  <option value="img">图片</option>
                  <option value="ui">界面</option>
                  <option value="clear">清除画面</option>
                </select>
              </label>
              <label v-if="draft.kind === 'clear'">清除范围
                <select v-model="draft.clearTarget">
                  <option value="all">全部画面</option>
                  <option value="ui">全部界面</option>
                  <option value="anim">动画和叠加快照</option>
                  <option value="img">全部图片</option>
                </select>
              </label>
              <template v-else>
                <label>编号<input type="number" min="0" :value="draft.index" @input="updateNumber('index', false, $event)" /></label>
                <label>X<input type="number" min="-240" max="239" placeholder="自动" :value="draft.x ?? ''" @input="updateNumber('x', true, $event)" /></label>
                <label>Y<input type="number" min="-240" max="239" placeholder="自动" :value="draft.y ?? ''" @input="updateNumber('y', true, $event)" /></label>
              </template>
              <label v-if="draft.kind === 'anim' || draft.kind === 'img'">镜像
                <select v-model="draft.mirror">
                  <option value="">原图</option>
                  <option value="x">水平翻转</option>
                  <option value="y">垂直翻转</option>
                  <option value="xy">双向翻转</option>
                </select>
              </label>
              <label v-if="draft.kind === 'anim'">次数<input type="number" min="0" max="65535" :value="draft.loops" @input="updateNumber('loops', false, $event)" /></label>
              <label v-if="draft.kind === 'anim'">停止帧<input type="number" min="-1" :value="draft.stopFrame" @input="updateNumber('stopFrame', false, $event)" /></label>
              <label v-if="draft.kind === 'anim'">清除帧<input type="number" min="-1" :value="draft.cleanFrame" @input="updateNumber('cleanFrame', false, $event)" /></label>
              <label v-if="draft.kind === 'anim'"><input type="checkbox" v-model="draft.reportBack" />完成回报</label>
              <template v-if="draft.kind === 'img'">
                <label>宽<input type="number" min="0" max="240" :value="draft.width" @input="updateNumber('width', false, $event)" /></label>
                <label>高<input type="number" min="0" max="240" :value="draft.height" @input="updateNumber('height', false, $event)" /></label>
              </template>
              <label v-if="draft.kind === 'ui'">层级
                <select v-model.number="draft.level">
                  <option :value="0">动画下层</option>
                  <option :value="1">动画上层</option>
                </select>
              </label>
              <button @click="build">应用参数</button>
            </div>
            <p v-if="draft && draft.kind === 'clear'">清除指令只隐藏画面：<code>clr:all</code> 清除全部，<code>clr:ui</code> / <code>clr:anim</code> / <code>clr:img</code> 分别清除界面、动画和图片；需要移除缓存请用 <code>ul:</code>。</p>
            <p v-else-if="draft && draft.kind === 'anim'">X/Y 留空或 -1 表示居中，次数 0 循环，停止帧/清除帧 -1 关闭。叠加动画的底图不随旧画面变化。</p>
            <p v-else-if="draft && draft.kind === 'img'">扩展的图片指令会加载并显示图片：X/Y 留空沿用配置，宽高 0 保持原始，设置宽高会拉伸缩放。</p>
            <p v-else-if="draft">显式叠加模式下层级自动置顶；关闭叠加则替换整个画面。旧写法 <code>su:0</code> 仍保留原层级行为。</p>
            <p v-else>选择上方动画、图片或界面即可调整位置、缩放、镜像和叠加。也可在下方手动输入其它串口指令。</p>
            <p v-if="cmdError" class="commandError" role="alert">{{ cmdError }}</p>
            <input
              placeholder="例如 sa:0、su:0 或 clr:all"
              v-model="cmd"
              @input="draft = null"
              @change="syncDraft"
              @keydown.enter.prevent="cmd && text && apply()"
            />
            <div class="tools bottom">
              <button @click="reset">清空</button><span class="grow"></span>
              <button :disabled="!cmd || !connected" @click="run(cmd)">
                立即执行
              </button>
              <button class="primary" :disabled="!cmd || !!cmdError || !text" @click="apply">
                <Plus />{{ edit === -1 ? "添加到事件" : "更新指令" }}
              </button>
            </div>
          </div>
        </div>
      </div>
      <div class="feedback" role="status">{{ status }}</div>
    </div>
  </fieldset>
</template>
<style scoped>
.reading {
  --signal: #067da5;
  font-variant-numeric: tabular-nums;
  border-bottom: 1px solid var(--line);
  padding-bottom: 10px;
  margin-bottom: 10px;
}
.dark .reading {
  --signal: #54ccff;
}
.reading.pressed {
  --signal: #138350;
}
.dark .reading.pressed {
  --signal: #59dc99;
}
.channel,
.stats {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.channel b {
  border-radius: 6px;
  padding: 3px 10px;
  font-size: 12px;
  background: var(--line);
}
.pressed b,
.delta {
  color: var(--signal);
}
.delta {
  font-size: 24px;
  margin: 8px 0;
}
.meter {
  height: 7px;
  position: relative;
  border-radius: 5px;
  background: var(--line);
}
.meter div {
  height: 100%;
  background: var(--signal);
  border-radius: inherit;
  transition: width 0.16s;
}
.meter i {
  position: absolute;
  width: 2px;
  background: currentColor;
  bottom: -2px;
  height: 10px;
}
.meter i:last-child {
  height: 14px;
}
.stats {
  margin: 13px 0 9px;
  font-size: 12px;
}
.stats strong {
  display: block;
  font-size: 14px;
  margin-top: 3px;
}
.sensors {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
  margin: 14px 0;
}
.sensors > div {
  padding: 16px;
  border: 1px solid var(--line);
  border-radius: 12px;
}
.sensors input {
  width: 90px;
}
.sensors label {
  justify-content: space-between;
}
.tools,
.columns {
  display: flex;
  align-items: center;
  gap: 5px;
}
.tools {
  flex-wrap: wrap;
}
.columns {
  align-items: stretch;
  gap: 18px;
}

.events {
  width: 155px;
  border-right: 1px solid var(--line);
  padding-right: 12px;
  flex: none;
}
.events button {
  width: 100%;
  justify-content: space-between;
  font-size: 13px;
}
.editor {
  min-width: 0;
  flex: 1;
}
.resources {
  display: flex;
  gap: 5px;
  flex-wrap: wrap;
  max-height: 110px;
  overflow: auto;
}
.resources button,
.action {
  background: #f2f7f9;
  font-size: 12px;
}
.action {
  margin-bottom: 5px;
  padding-left: 10px;
}
.action.active {
  background: #dcf2fa;
}
.params input[type="number"] {
  width: 56px;
  padding: 7px 4px;
}
.params select {
  width: 98px;
}
.params label {
  gap: 4px;
}
.bottom {
  margin-top: 10px;
}
p {
  margin: 6px 0 10px;
}
h4 {
  margin: 16px 0 10px;
}
.work {
  min-width: 0;
}

.studio .work {
  height: 100%;
  display: grid;
  grid-template-columns:minmax(0,1fr);
  grid-template-rows:auto minmax(0,1fr);
  --surface: #fff;
  --bg: #f2f7f9;
  --sub: #536873;
  --soft: color-mix(in srgb, var(--accent) 13%, transparent);
  background: var(--bg);
}
.dark .studio .work {
  --surface: #1c1c1c;
  --bg: #121212;
  --sub: #bcbcbc;
}
.rail,
.bar,
.feedback,
.events,
.editor,
.sensors > div {
  background: var(--surface);
}
.rail,.device,.bar,.summaryLine,.sections,.files{
 display:flex;
 align-items:center;
 gap:6px;
}
.rail{
 justify-content:space-between;
 flex-wrap:wrap;
 padding:12px clamp(14px,2vw,32px);
 border-bottom:1px solid var(--line);
}
.sections{
 background:var(--bg);
 border-radius:10px;
 padding:4px;
}
.rail button{padding:9px 12px;font-size:13px}
.sections .chosen{background:var(--surface);color:var(--accent);box-shadow:0 1px 5px #0002;font-weight:650}
.device{color:var(--sub);font-size:13px}
@media(max-width:1100px){.rail button{padding:8px}.files,.sections{gap:2px}}
.device i {
  height: 8px;
  width: 8px;
  background: #8499a1;
  border-radius: 50%;
}
.device .online {
  background: #16bd89;
}
.desk {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.bar {
  flex-wrap: wrap;
  background: none;
  padding:16px clamp(16px,2vw,32px) 0;
  gap: 6px;
}
.bar strong {
  font-size: 21px;
}

.bodyPane {
  overflow: auto;
  padding: 0 clamp(16px, 2vw, 32px) 24px;
  flex: 1;
  scrollbar-width: thin;
}
.work .summaryLine {
  margin: 0;
  padding: 12px clamp(16px, 2vw, 32px) 18px;
  font-size: 13px;
  max-height: 90px;
  overflow: auto;
  background: none;
  color: var(--sub);
  flex-wrap: wrap;
  gap: 8px 18px;
}
.summaryLine b {
  max-width: 45%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--accent);
}
.summaryLine span {
  overflow-wrap: anywhere;
}
.feedback {
  border-top: 1px solid var(--line);
  padding: 14px 24px;
  color: var(--sub);
  font-size: 13px;
  overflow-wrap: anywhere;
  max-height: 95px;
  overflow: auto;
}
.events,
.editor,
.sensors > div {
  border: 1px solid var(--line);
  border-radius: 14px;
}
.events {
  width: clamp(158px, 15vw, 210px);
  padding: 12px;
}
.events h4 {
  margin: 6px 10px 12px;
}
.events button {
  padding: 8px 10px;
  height: 34px;
}
.events button:nth-of-type(4n + 2) {
  margin-top: 8px;
}
.events button.active {
  background: var(--soft);
  color: var(--accent);
  font-weight: bold;
}
.editor {
  padding: clamp(16px, 2vw, 28px);
}
.editor b {
  font-size: 18px;
}
.editor p,
.bodyPane > div > p {
  color: var(--sub);
  font-size: 13px;
  line-height: 1.65;
}
.empty {
  margin: 20px 0;
  border-radius: 10px;
  border: 1px dashed var(--line);
  color: var(--sub);
  padding: 24px 12px;
  text-align: center;
  background: var(--bg);
  font-size: 13px;
}
.editor h4 {
  margin: 24px 0 12px;
  font-size: 16px;
}
.params {
  gap: 6px 14px;
  margin: 14px 0;
}
.params label {
  margin: 0;
}
.bottom {
  margin-top: 20px;
}
.sensors {
  gap: 16px;
}
.sensors > div {
  padding: clamp(14px, 1.6vw, 26px);
}
.reading {
  padding-bottom: 20px;
  margin-bottom: 20px;
}
.delta {
  font-size: 32px;
  margin: 18px 0;
}
.stats {
  margin: 22px 0;
}
.stats strong {
  font-size: 16px;
}
@media (max-width: 1120px) {
  .work .columns {
    gap: 10px;
  }
  .events {
    padding: 8px;
    width: 142px;
  }
  .events button {
    padding: 6px;
  }
  .sensors {
    gap: 8px;
  }
  .bar {
    padding: 12px;
  }
  .bar button {
    padding: 8px;
  }
  .bodyPane {
    padding-inline: 12px;
  }
  .stats strong {
    font-size: 13px;
  }
}

@media (max-height: 800px) {
  .events button {
    height: 29px;
  }
  .events button:nth-of-type(4n + 2) {
    margin-top: 4px;
  }
  .events h4 {
    margin: 2px 8px 8px;
  }
  .work .summaryLine {
    padding-block: 10px;
  }
  .feedback {
    padding-block: 10px;
  }
  .bodyPane {
    padding-bottom: 12px;
  }
}
@media (max-height: 700px) {
  .events button {
    height: 27px;
  }
}
.resources button {
  max-width: 100%;
  white-space: normal;
  overflow-wrap: anywhere;
}
.resources button:hover,
.params button:hover {
  color: var(--accent);
}
.params button {
  background: var(--soft);
  color: var(--accent);
}
.resources button.active {
  color: var(--accent);
  box-shadow: inset 0 0 0 1px var(--accent);
  background: var(--soft);
}
.clearBar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-top: 12px;
}
.clearBar > span {
  margin-right: 2px;
  color: var(--sub);
  font-size: 12px;
}
.clearBar button {
  padding: 5px 9px;
  border: 1px solid var(--line);
  border-radius: 7px;
  color: var(--sub);
  background: var(--bg);
  font-size: 11px;
  cursor: pointer;
}
.clearBar button:hover { color: var(--accent); border-color: var(--accent); }
.clearBar button.active {
  color: var(--accent);
  border-color: var(--accent);
  background: var(--soft);
  box-shadow: inset 0 0 0 1px var(--accent);
}
.clearHint {
  margin: 6px 0 0 !important;
  color: var(--sub);
  font-size: 11px !important;
  line-height: 1.5;
}
.stageLayer.clear {
  cursor: default;
  box-shadow: none;
  outline-color: var(--sub);
  outline-style: dashed;
  background: repeating-linear-gradient(135deg, var(--soft) 0 7px, transparent 7px 14px);
}
.commandStudio {
  display: grid;
  grid-template-columns: minmax(170px, 224px) minmax(150px, 1fr);
  gap: 16px;
  align-items: start;
  margin: 16px 0 12px;
}
.stage {
  padding: 9px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--bg);
}
.stageTop {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 0 3px 7px;
  color: var(--sub);
  font-size: 10px;
  letter-spacing: .04em;
}
.stageTop b {
  font-size: 10px;
  font-weight: 500;
}
.stageChecker {
  position: relative;
  width: 100%;
  aspect-ratio: 1;
  overflow: hidden;
  border-radius: 4px;
  border: 1px solid color-mix(in srgb, var(--line) 80%, var(--accent));
  background-color: color-mix(in srgb, var(--surface) 86%, var(--bg));
  background-image: linear-gradient(45deg, color-mix(in srgb, var(--line) 32%, transparent) 25%, transparent 25%, transparent 75%, color-mix(in srgb, var(--line) 32%, transparent) 75%), linear-gradient(45deg, color-mix(in srgb, var(--line) 32%, transparent) 25%, transparent 25%, transparent 75%, color-mix(in srgb, var(--line) 32%, transparent) 75%);
  background-size: 16px 16px;
  background-position: 0 0, 8px 8px;
  box-shadow: inset 0 0 0 1px #0002;
}
.stageLayer {
  position: absolute;
  cursor: grab;
  touch-action: none;
  user-select: none;
  outline: 1px solid var(--accent);
  outline-offset: -1px;
  border-radius: 2px;
  overflow: hidden;
  background: color-mix(in srgb, var(--accent) 16%, transparent);
  box-shadow: 0 3px 9px #0003;
}
.stageLayer:active { cursor: grabbing; }
.stageLayer:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.stageLayer img {
  width: 100%;
  height: 100%;
  display: block;
  object-fit: fill;
  pointer-events: none;
}
.stagePlaceholder {
  width: 100%;
  height: 100%;
  box-sizing: border-box;
  padding: 8px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  gap: 4px;
  color: var(--sub);
  font-size: 10px;
  line-height: 1.35;
}
.stagePlaceholder span {
  font-size: 9px;
  padding: 2px 6px;
  border-radius: 4px;
  color: var(--accent);
  background: var(--soft);
}
.stagePlaceholder strong {
  font-size: 12px;
  color: var(--accent);
  overflow-wrap: anywhere;
  max-width: 100%;
}
.stagePlaceholder small { font-size: 9px; opacity: .85; }
.ovBadge {
  position: absolute;
  left: 4px;
  top: 4px;
  padding: 1px 5px;
  border-radius: 4px;
  font-style: normal;
  font-size: 9px;
  color: #fff;
  background: #087da0;
  pointer-events: none;
}
.stageSide { min-width: 0; }
.stageSide > strong { font-size: 14px; }
.dragHint {
  margin: 6px 0 10px !important;
  font-size: 12px !important;
  line-height: 1.6 !important;
}
.stageReadout {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin-bottom: 12px;
}
.stageReadout span {
  padding: 4px 7px;
  border: 1px solid var(--line);
  border-radius: 6px;
  font-size: 11px;
  color: var(--sub);
  font-variant-numeric: tabular-nums;
}
.stageReadout b { color: var(--accent); font-size: 12px; }
.overlayChoice {
  display: flex !important;
  align-items: flex-start;
  gap: 8px;
  margin: 0 0 8px !important;
  padding: 9px 10px;
  border: 1px solid var(--line);
  border-radius: 9px;
  background: var(--bg);
  cursor: pointer;
}
.overlayChoice input { margin-top: 3px; }
.overlayChoice span { display: flex; flex-direction: column; gap: 3px; }
.overlayChoice strong { font-size: 12px; }
.overlayChoice small { font-size: 11px; color: var(--sub); line-height: 1.45; }
.modeHint {
  margin: 0 0 6px !important;
  padding: 7px 9px;
  border-left: 2px solid var(--accent);
  border-radius: 3px;
  background: var(--soft);
  font-size: 11px !important;
}
.previewSource {
  margin-top: 2px !important;
  color: var(--sub);
}
.previewSource span {
  display: block;
  margin-top: 3px;
  color: #b05a00;
  overflow-wrap: anywhere;
}
.dark .previewSource span { color: #ffba7c; }
.commandFields { margin-top: 12px; }
.commandFields select { width: auto; min-width: 70px; }
.params label { font-size: 12px; color: var(--sub); }
.commandError {
  color: #bd3d2f !important;
  background: color-mix(in srgb, #e55 10%, transparent);
  border-radius: 6px;
  padding: 6px 9px;
  font-size: 12px !important;
}
.dark .commandError { color: #ff9b8c !important; }
@media (max-width: 900px) {
  .commandStudio { grid-template-columns: 180px minmax(0, 1fr); gap: 10px; }
}
</style>
