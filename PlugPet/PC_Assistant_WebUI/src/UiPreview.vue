<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from "vue";
import { demoSignal, formatSignal } from "./signals";
import { parseUiDescription, type UiNode } from "./uiScene";

type Picture = { url: string; w: number; h: number };
const props = defineProps<{
  description: string;
  assets: Record<string, Picture>;
}>();
const canvas = ref<HTMLCanvasElement>();
const pictures = new Map<string, HTMLImageElement>();
const pending = new Set<string>();
let alive = true;
let timer = 0;
function displayedText(node: UiNode, now: Date) {
  if (!node.signal) return node.text;
  if (node.signal === "clock") return formatSignal("clock", node.text, -1, now);
  const template = node.text || "{name} {value}%";
  return formatSignal(node.signal, template, demoSignal(node.signal, Math.floor(now.getTime() / 1000)), now);
}

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, radius: number) {
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function paintBox(ctx: CanvasRenderingContext2D, node: UiNode, x: number, y: number, w: number, h: number, radius: number) {
  if (w <= 0 || h <= 0) return;
  const opacity = (node.opa / 255) * (node.bgOpa / 255);
  if (node.bg && opacity > 0) {
    ctx.save();
    ctx.globalAlpha = opacity;
    ctx.fillStyle = node.bg;
    roundedRect(ctx, x, y, w, h, radius);
    ctx.fill();
    ctx.restore();
  }
  if (node.borderWidth > 0 && node.opa > 0) {
    ctx.save();
    ctx.globalAlpha = node.opa / 255;
    ctx.strokeStyle = node.border || node.bg || "#000000";
    ctx.lineWidth = node.borderWidth;
    // LVGL strokes inside the object bounds.
    const inset = node.borderWidth / 2;
    roundedRect(ctx, x + inset, y + inset, w - node.borderWidth, h - node.borderWidth, Math.max(0, radius - inset));
    ctx.stroke();
    ctx.restore();
  }
}

function wrap(text: string, width: number, ctx: CanvasRenderingContext2D) {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    if (!paragraph) {
      lines.push("");
      continue;
    }
    const tokens = paragraph.match(/[\u2e80-\u9fff\uf900-\ufaff]|[^\s\u2e80-\u9fff\uf900-\ufaff]+|\s+/g) || [];
    let current = "";
    for (const token of tokens) {
      if (!current && /^\s+$/.test(token)) continue;
      if (ctx.measureText(current + token).width <= width || !current) {
        current += token;
      } else {
        lines.push(current.trimEnd());
        current = /^\s+$/.test(token) ? "" : token;
      }
      // A long unbroken token or a single wide glyph still needs a home.
      while (ctx.measureText(current).width > width && current.length > 1) {
        let cut = current.length - 1;
        while (cut > 1 && ctx.measureText(current.slice(0, cut)).width > width) cut--;
        lines.push(current.slice(0, cut));
        current = current.slice(cut);
      }
    }
    lines.push(current.trimEnd());
  }
  return lines;
}

function paintText(ctx: CanvasRenderingContext2D, node: UiNode, text: string, x: number, y: number, w: number, h: number, centered: boolean) {
  if (!text || node.opa <= 0) return;
  const size = node.font > 0 ? node.font : 14;
  ctx.save();
  ctx.globalAlpha = node.opa / 255;
  ctx.fillStyle = node.color || "#FFFFFF";
  ctx.font = `${size}px Montserrat, "Segoe UI", "Microsoft YaHei", sans-serif`;
  ctx.textBaseline = "top";
  const lineHeight = Math.round(size * 1.25);
  const maxWidth = centered ? w : w > 0 ? w : 240 - x;
  let lines: string[];
  if (centered) lines = [text];
  else if (node.long === "wrap" && maxWidth > 0) lines = wrap(text, maxWidth, ctx);
  else lines = text.split("\n");
  if (node.long === "dot") {
    lines = lines.map((line) => {
      if (ctx.measureText(line).width <= maxWidth) return line;
      let cut = line.length;
      while (cut > 0 && ctx.measureText(line.slice(0, cut) + "…").width > maxWidth) cut--;
      return line.slice(0, cut) + "…";
    });
  }
  const boxHeight = h > 0 ? h : lines.length * lineHeight;
  ctx.beginPath();
  ctx.rect(x, y, Math.max(0, w > 0 ? w : 240 - x), Math.max(0, boxHeight));
  ctx.clip();
  const totalHeight = lines.length * lineHeight;
  const vertical =
    centered || node.valign === "center"
      ? (boxHeight - totalHeight) / 2
      : node.valign === "bottom"
        ? boxHeight - totalHeight
        : 0;
  const align = centered ? "center" : node.align;
  ctx.textAlign = align;
  const left = align === "center" ? x + maxWidth / 2 : align === "right" ? x + maxWidth : x;
  lines.forEach((line, i) => ctx.fillText(line, left, y + Math.max(0, vertical) + i * lineHeight));
  ctx.restore();
}

function paintImage(ctx: CanvasRenderingContext2D, node: UiNode, redraw: () => void) {
  if (!node.src) return;
  const source = node.src.toLowerCase();
  const asset = props.assets[source];
  if (!asset) return;
  let image = pictures.get(source);
  if (image && image.dataset.url !== asset.url) {
    pictures.delete(source);
    pending.delete(source);
    image = undefined;
  }
  if (!image) {
    if (pending.has(source)) return;
    pending.add(source);
    image = new Image();
    image.dataset.url = asset.url;
    image.onload = () => {
      if (pictures.get(source) !== image) return;
      pending.delete(source);
      if (alive) redraw();
    };
    image.onerror = () => {
      if (pictures.get(source) === image) pending.delete(source);
    };
    image.src = asset.url;
    pictures.set(source, image);
  }
  if (!image.complete || !image.naturalWidth) return;
  const w = node.w > 0 ? node.w : image.naturalWidth;
  const h = node.h > 0 ? node.h : image.naturalHeight;
  const zoom = node.zoom > 0 ? node.zoom / 256 : 1;
  ctx.save();
  ctx.globalAlpha = node.opa / 255;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(image, node.x, node.y, w * zoom, h * zoom);
  ctx.restore();
}

function paintArc(ctx: CanvasRenderingContext2D, node: UiNode) {
  const w = node.w > 0 ? node.w : 100;
  const h = node.h > 0 ? node.h : 100;
  const width = node.lineWidth > 0 ? node.lineWidth : 8;
  const cx = node.x + w / 2;
  const cy = node.y + h / 2;
  const radius = Math.max(0, Math.min(w, h) / 2 - width / 2);
  if (radius <= 0) return;
  const start = (node.startAngle * Math.PI) / 180;
  let sweep = ((node.endAngle - node.startAngle) % 360 + 360) % 360;
  if (sweep === 0) sweep = 360;
  const range = node.max - node.min;
  const fraction = range === 0 ? 0 : Math.max(0, Math.min(1, (node.value - node.min) / range));
  ctx.save();
  ctx.globalAlpha = node.opa / 255;
  ctx.lineWidth = width;
  ctx.lineCap = "round";
  ctx.strokeStyle = node.bg || "#333333";
  ctx.beginPath();
  ctx.arc(cx, cy, radius, start, start + (sweep * Math.PI) / 180);
  ctx.stroke();
  if (fraction > 0) {
    ctx.strokeStyle = node.ind || "#4AA3FF";
    ctx.beginPath();
    ctx.arc(cx, cy, radius, start, start + (sweep * fraction * Math.PI) / 180);
    ctx.stroke();
  }
  ctx.restore();
}

function nodeWidth(node: UiNode, natural = 0) {
  if (node.w > 0) return node.w;
  if (node.kind === "rect") return 100;
  if (node.kind === "bar") return 100;
  if (node.kind === "arc") return 100;
  if (node.kind === "button") return 80;
  if (node.kind === "image") return natural;
  return 0;
}

function nodeHeight(node: UiNode, natural = 0) {
  if (node.h > 0) return node.h;
  if (node.kind === "rect") return 50;
  if (node.kind === "bar") return 10;
  if (node.kind === "arc") return 100;
  if (node.kind === "button") return 36;
  if (node.kind === "image") return natural;
  return 0;
}

function visualSize(ctx: CanvasRenderingContext2D, node: UiNode, now: Date, natural = 0) {
  let w = nodeWidth(node, natural);
  let h = nodeHeight(node, natural);
  if (node.kind === "label") {
    const text = displayedText(node, now);
    ctx.save();
    ctx.font = `${node.font > 0 ? node.font : 14}px Montserrat, "Segoe UI", "Microsoft YaHei", sans-serif`;
    if (w <= 0) w = Math.ceil(ctx.measureText(text).width);
    if (h <= 0) {
      const lines = node.long === "wrap" && w > 0 ? wrap(text, w, ctx) : text.split("\n");
      h = lines.length * Math.round((node.font > 0 ? node.font : 14) * 1.25);
    }
    ctx.restore();
  }
  return { w, h };
}

function paintNode(ctx: CanvasRenderingContext2D, node: UiNode, now: Date) {
  if (node.kind === "rect") {
    paintBox(ctx, node, node.x, node.y, nodeWidth(node), nodeHeight(node), node.radius);
  } else if (node.kind === "button") {
    const w = nodeWidth(node);
    const h = nodeHeight(node);
    paintBox(ctx, node, node.x, node.y, w, h, node.radius);
    paintText(ctx, node, displayedText(node, now), node.x, node.y, w, h, true);
  } else if (node.kind === "label") {
    const text = displayedText(node, now);
    let w = node.w;
    if (w <= 0) {
      ctx.save();
      ctx.font = `${node.font > 0 ? node.font : 14}px Montserrat, "Segoe UI", "Microsoft YaHei", sans-serif`;
      w = Math.ceil(ctx.measureText(text).width);
      ctx.restore();
    }
    paintText(ctx, node, text, node.x, node.y, w, node.h, false);
  } else if (node.kind === "image") {
    paintImage(ctx, node, () => paintCanvas());
  } else if (node.kind === "bar") {
    const w = nodeWidth(node);
    const h = nodeHeight(node);
    const range = node.max - node.min;
    const fraction = range === 0 ? 0 : Math.max(0, Math.min(1, (node.value - node.min) / range));
    ctx.save();
    ctx.globalAlpha = node.opa / 255;
    ctx.fillStyle = node.bg || "#333333";
    roundedRect(ctx, node.x, node.y, w, h, node.radius);
    ctx.fill();
    if (fraction > 0) {
      ctx.fillStyle = node.ind || "#4AA3FF";
      roundedRect(ctx, node.x, node.y, Math.max(h / 2, w * fraction), h, node.radius);
      ctx.fill();
    }
    ctx.restore();
  } else if (node.kind === "arc") {
    paintArc(ctx, node);
  } else if (node.kind === "line" && node.points.length) {
    ctx.save();
    ctx.globalAlpha = node.opa / 255;
    ctx.strokeStyle = node.color || "#FFFFFF";
    ctx.lineWidth = node.lineWidth > 0 ? node.lineWidth : 2;
    ctx.lineJoin = node.rounded ? "round" : "miter";
    ctx.lineCap = node.rounded ? "round" : "butt";
    ctx.beginPath();
    node.points.forEach((point, i) => {
      if (i === 0) ctx.moveTo(node.x + point.x, node.y + point.y);
      else ctx.lineTo(node.x + point.x, node.y + point.y);
    });
    ctx.stroke();
    ctx.restore();
  }
}

function paint(ctx: CanvasRenderingContext2D) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.clearRect(0, 0, 240, 240);
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, 240, 240);
  const scene = parseUiDescription(props.description);
  if (scene.bg && scene.bgOpa > 0) {
    ctx.save();
    ctx.globalAlpha = scene.bgOpa / 255;
    ctx.fillStyle = scene.bg;
    roundedRect(ctx, 0, 0, 240, 240, scene.radius);
    ctx.fill();
    ctx.restore();
    if (scene.borderWidth > 0) {
      ctx.save();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = scene.border || scene.bg || "#000000";
      ctx.lineWidth = scene.borderWidth;
      const inset = Math.min(scene.borderWidth / 2, 1);
      roundedRect(ctx, inset, inset, 240 - inset * 2, 240 - inset * 2, scene.radius);
      ctx.stroke();
      ctx.restore();
    }
  }
  const now = new Date();
  for (const node of scene.nodes) {
    if (node.hidden) continue;
    const { w, h } = visualSize(
      ctx,
      node,
      now,
      node.kind === "image" ? props.assets[node.src.toLowerCase()]?.w ?? 0 : 0,
    );
    const mirrored = node.mirror !== "";
    if (node.rotate === 0 && !mirrored) {
      paintNode(ctx, node, now);
      continue;
    }
    // Match the firmware snapshot: mirror first, then rotate clockwise,
    // both about the centre of the nominal layer box.
    ctx.save();
    ctx.translate(node.x + w / 2, node.y + h / 2);
    ctx.rotate((node.rotate * Math.PI) / 180);
    if (mirrored) ctx.scale(node.mirror.includes("x") ? -1 : 1, node.mirror.includes("y") ? -1 : 1);
    ctx.translate(-(node.x + w / 2), -(node.y + h / 2));
    paintNode(ctx, node, now);
    ctx.restore();
  }
}

function paintCanvas() {
  const context = canvas.value?.getContext("2d");
  if (context) paint(context);
}

onMounted(() => {
  alive = true;
  paintCanvas();
  timer = window.setInterval(paintCanvas, 500);
});
onBeforeUnmount(() => {
  alive = false;
  clearInterval(timer);
});
watch(
  () => [props.description, props.assets],
  () => paintCanvas(),
  { deep: true },
);
</script>

<template>
  <canvas ref="canvas" class="uiPreviewCanvas" width="240" height="240" aria-label="界面实际素材预览" />
</template>

<style scoped>
.uiPreviewCanvas {
  display: block;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
</style>
