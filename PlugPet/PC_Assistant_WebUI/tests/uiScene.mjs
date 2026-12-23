import test from "node:test";
import assert from "node:assert/strict";
import { parseUiDescription, sceneAssetPaths } from "../src/uiScene.ts";
import * as chroma from "../src/chroma.ts";

test("description UI preview parses layout, widgets, transforms and real image sources", () => {
  const scene = parseUiDescription(`
# 预览用描述型界面
[ui]
bg = 102030
bg_opa=200
radius=12
[rect]
x=10
y=20
w=50
h=30
radius=6
bg=00FF00
rotate=37
mirror=yx
[label]
text=CPU {value}% / {name}
signal=cpu
font=18
color=FFFFFF
align=center
[image]
x=4
y=5
src=\\Anim\\Neco.ESPIMG
w=40
h=60
[bar]
x=30
y=100
w=80
h=12
min=10
max=90
value=55
signal=wifi
[arc]
value=33
start_angle=90
end_angle=270
[line]
x=2
y=3
points=0,0; 12,8; 20,4
width=3
[button]
text=CPU {value}%
signal=cpu
[label]
text=旧时间
rtc=1
`);

  assert.equal(scene.bg, "#102030");
  assert.equal(scene.bgOpa, 200);
  assert.equal(scene.radius, 12);
  assert.equal(scene.dynamic, true);
  assert.equal(scene.nodes.length, 8);
  const [rect, text, image, bar, arc, line, button, legacy] = scene.nodes;
  assert.deepEqual([rect.x, rect.y, rect.w, rect.h, rect.radius, rect.bg], [10, 20, 50, 30, 6, "#00FF00"]);
  assert.equal(rect.rotate, 37);
  assert.equal(rect.mirror, "xy");
  assert.equal(text.text, "CPU {value}% / {name}");
  assert.equal(text.signal, "cpu");
  assert.equal(text.font, 18);
  assert.equal(text.align, "center");
  assert.equal(image.src, "Anim/Neco.ESPIMG");
  assert.equal(bar.bg, "");
  assert.deepEqual([bar.min, bar.max, bar.value, bar.signal], [10, 90, 55, "wifi"]);
  assert.deepEqual([arc.value, arc.startAngle, arc.endAngle], [33, 90, 270]);
  assert.deepEqual(line.points, [{ x: 0, y: 0 }, { x: 12, y: 8 }, { x: 20, y: 4 }]);
  assert.equal(line.lineWidth, 3);
  assert.equal(button.kind, "button");
  assert.equal(button.signal, "cpu");
  assert.equal(legacy.signal, "clock");
  assert.equal(legacy.rotate, 0);
  assert.equal(legacy.mirror, "");
});

test("preview image lookup follows case-insensitive SD card relative paths", () => {
  const source = `
[image]
src=anim/A.espimg
[image]
src=ANIM/a.espimg
[image]
src=/icons/B.ESPIMG
[label]
text=not an image
`;
  assert.deepEqual(sceneAssetPaths(source), ["anim/a.espimg", "icons/b.espimg"]);
  assert.equal(parseUiDescription("").nodes.length, 0);
});

test("cast no longer exports an opaque overlay transport", () => {
  assert.equal("opaqueMask" in chroma, false);
  assert.deepEqual(Object.keys(chroma).sort(), ["borderColor", "keyFrame"]);
});
