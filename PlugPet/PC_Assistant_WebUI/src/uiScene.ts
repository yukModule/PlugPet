import type { SignalId } from "./signals";

/**
 * Browser model of the descriptive UI format parsed by ui_section_set() in
 * ESP_drive/main/main.c. It is deliberately independent of the DOM: the editor
 * can use it for previews and node tests without guessing from an image.
 */
export type UiNode = {
  kind: "rect" | "label" | "image" | "bar" | "arc" | "line" | "button";
  x: number;
  y: number;
  w: number;
  h: number;
  radius: number;
  borderWidth: number;
  pad: number;
  opa: number;
  bg: string;
  bgOpa: number;
  border: string;
  color: string;
  ind: string;
  font: number;
  align: "left" | "center" | "right";
  valign: "top" | "center" | "bottom";
  long: "wrap" | "dot" | "scroll" | "circular" | "clip";
  text: string;
  signal?: SignalId;
  rotate: number;
  mirror: "" | "x" | "y" | "xy";
  src: string;
  zoom: number;
  min: number;
  max: number;
  value: number;
  lineWidth: number;
  startAngle: number;
  endAngle: number;
  points: { x: number; y: number }[];
  rounded: boolean;
  hidden: boolean;
};

export type UiScene = {
  bg: string;
  bgOpa: number;
  radius: number;
  border: string;
  borderWidth: number;
  nodes: UiNode[];
  /** True when the document contains live values; preview values are illustrative. */
  dynamic: boolean;
};

const sections: Record<string, UiNode["kind"] | "ui"> = {
  ui: "ui",
  rect: "rect",
  obj: "rect",
  label: "label",
  text: "label",
  image: "image",
  img: "image",
  bar: "bar",
  arc: "arc",
  line: "line",
  button: "button",
  btn: "button",
};
const signalNames: Record<string, SignalId> = {
  clock: "clock",
  time: "clock",
  cpu: "cpu",
  ram: "ram",
  psram: "psram",
  flash: "flash",
  wifi: "wifi",
};

function blank(kind: UiNode["kind"]): UiNode {
  return {
    kind,
    x: 0,
    y: 0,
    w: 0,
    h: 0,
    radius: 0,
    borderWidth: 0,
    pad: -1,
    opa: 255,
    bg: "",
    bgOpa: 255,
    border: "",
    color: "",
    ind: "",
    font: 14,
    align: "left",
    valign: "top",
    long: "wrap",
    text: "",
    rotate: 0,
    mirror: "",
    src: "",
    zoom: 256,
    min: 0,
    max: 100,
    value: 0,
    lineWidth: -1,
    startAngle: 135,
    endAngle: 45,
    points: [],
    rounded: true,
    hidden: false,
  };
}

function integer(value: string): number | undefined {
  const text = value.trim();
  if (/^[+-]?\d+$/.test(text)) return Number(text);
  if (/^[+-]?0x[0-9a-f]+$/i.test(text)) return Number.parseInt(text, 16);
  return undefined;
}

function opacity(value: string): number {
  if (/^(transp|transparent)$/i.test(value.trim())) return 0;
  const n = integer(value);
  return n === undefined ? 255 : Math.max(0, Math.min(255, n));
}

function color(value: string): string | undefined {
  const match = value.trim().replace(/^#/, "").match(/^[0-9a-f]{1,6}$/i);
  return match ? "#" + match[0].padStart(6, "0").toUpperCase() : undefined;
}

function points(value: string) {
  const found: { x: number; y: number }[] = [];
  for (const part of value.split(";")) {
    const xy = part.trim().split(/[\s,]+/).filter(Boolean);
    if (xy.length < 2) continue;
    const x = integer(xy[0]);
    const y = integer(xy[1]);
    if (x !== undefined && y !== undefined) found.push({ x, y });
  }
  return found;
}

/** Parse the same optional fields and defaults as ui_section_init/set(). */
export function parseUiDescription(source: string): UiScene {
  const scene: UiScene = {
    bg: "",
    bgOpa: 255,
    radius: 0,
    border: "",
    borderWidth: 0,
    nodes: [],
    dynamic: false,
  };
  let node: UiNode | undefined;
  let ui = false;
  const commit = () => {
    if (node) {
      if (ui) {
        scene.bg = node.bg;
        scene.bgOpa = node.bgOpa;
        scene.radius = node.radius;
        scene.border = node.border;
        scene.borderWidth = node.borderWidth;
      } else {
        if (node.signal) scene.dynamic = true;
        scene.nodes.push(node);
      }
    }
    node = undefined;
    ui = false;
  };
  for (const raw of source.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#") || line.startsWith(";")) continue;
    const head = line.match(/^\[([^\]]+)\]$/);
    if (head) {
      commit();
      const kind = sections[head[1].trim().toLowerCase()];
      if (kind === "ui") {
        node = blank("rect");
        ui = true;
      } else node = kind ? blank(kind) : undefined;
      continue;
    }
    if (!node) continue;
    const field = line.match(/^(\w+)\s*=\s*(.*)$/);
    if (!field) continue;
    const key = field[1].toLowerCase();
    const value = field[2].trim();
    const number = integer(value);
    const hex = color(value);
    if (key === "x" && number !== undefined) node.x = number;
    else if (key === "y" && number !== undefined) node.y = number;
    else if (key === "w" && number !== undefined) node.w = number;
    else if (key === "h" && number !== undefined) node.h = number;
    else if (key === "radius" && number !== undefined) node.radius = number;
    else if (key === "border_w" && number !== undefined) node.borderWidth = number;
    else if (key === "pad" && number !== undefined) node.pad = number;
    else if (key === "opa") node.opa = opacity(value);
    else if (key === "bg_opa") node.bgOpa = opacity(value);
    else if (key === "bg" && hex) node.bg = hex;
    else if (key === "border" && hex) node.border = hex;
    else if (key === "color" && hex) node.color = hex;
    else if (key === "ind" && hex) node.ind = hex;
    else if (key === "font" && number !== undefined) node.font = number;
    else if (key === "zoom" && number !== undefined && number > 0)
      node.zoom = Math.trunc((number * 256) / 100);
    else if (key === "min" && number !== undefined) node.min = number;
    else if (key === "max" && number !== undefined) node.max = number;
    else if (key === "value" && number !== undefined) node.value = number;
    else if (key === "width" && number !== undefined) node.lineWidth = number;
    else if (key === "start_angle" || key === "bg_start_angle") {
      if (number !== undefined) node.startAngle = number;
    } else if (key === "end_angle" || key === "bg_end_angle") {
      if (number !== undefined) node.endAngle = number;
    } else if (key === "rounded") node.rounded = (number ?? 1) !== 0;
    else if (key === "hidden") node.hidden = (number ?? 0) !== 0;
    else if (key === "align")
      node.align = value.toLowerCase() === "center" ? "center" : value.toLowerCase() === "right" ? "right" : "left";
    else if (key === "valign")
      node.valign = value.toLowerCase() === "center" ? "center" : value.toLowerCase() === "bottom" ? "bottom" : "top";
    else if (key === "long") {
      const mode = value.toLowerCase();
      node.long = mode === "dot" || mode === "scroll" || mode === "circular" || mode === "clip" ? mode : "wrap";
    } else if (key === "text") node.text = value;
    else if (key === "rotate") {
      if (number !== undefined && number >= 0 && number <= 359) node.rotate = number;
    } else if (key === "mirror") {
      const mirror = value.toLowerCase();
      if (mirror === "x" || mirror === "y") node.mirror = mirror;
      else if (mirror === "xy" || mirror === "yx") node.mirror = "xy";
      else if (mirror === "" || mirror === "none") node.mirror = "";
    } else if (key === "src") node.src = value.replaceAll("\\", "/").replace(/^\/+/, "");
    else if (key === "points") node.points = points(value);
    else if (key === "signal") {
      const signal = signalNames[value.toLowerCase()];
      if (signal) node.signal = signal;
    } else if (key === "rtc") {
      if ((number ?? 0) !== 0) node.signal = "clock";
    }
  }
  commit();
  return scene;
}

/**
 * Find the assets needed for a faithful browser preview. Paths use the same
 * case-insensitive relative convention as SD card lookups.
 */
export function sceneAssetPaths(source: string) {
  return [...new Set(parseUiDescription(source).nodes.flatMap((node) => (node.kind === "image" && node.src ? [node.src.toLowerCase()] : [])))];
}
