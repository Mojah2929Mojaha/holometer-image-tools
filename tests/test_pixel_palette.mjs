import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const engine = require(path.join(root, "pixel-palette/engine.js"));

function image(width, height) {
  return engine.imageResult(new Uint8ClampedArray(width * height * 4), width, height);
}

function setPixel(target, index, color) {
  target.data.set(color, index * 4);
}

const source = image(16, 16);
const families = [
  [29, 66, 128],
  [31, 68, 130],
  [225, 171, 105],
  [229, 174, 108],
  [45, 48, 52],
  [49, 51, 55]
];
for (let index = 0; index < 256; index += 1) {
  const color = families[index % families.length];
  setPixel(source, index, [...color, 255]);
}

const stats = engine.countSourceColors([source]);
assert.equal(stats.count, 6, "元画像の6色を数える");
const sourceSnapshot = new Uint8ClampedArray(source.data);

const extracted = engine.extractPalette([source], { colorCount: 4, bucketBits: 5, maximumSamples: 500000 });
assert.equal(extracted.colors.length, 4, "指定した4色を抽出する");

const mapped = engine.mapImages([source], extracted.colors);
assert.equal(mapped.images.length, 1);
assert.deepEqual(source.data, sourceSnapshot, "パレット整理後も元画像バッファを変更しない");
assert.equal(mapped.usage.reduce((sum, count) => sum + count, 0), 256, "全不透明画素をパレットへ割り当てる");
assert.ok(engine.countSourceColors(mapped.images).count <= 4, "整理後画像を4色以内にする");

const css = engine.paletteText(extracted.colors, "css");
assert.match(css, /--pixel-color-1:/);
const gpl = engine.paletteGpl(extracted.colors, "Test");
assert.match(gpl, /^GIMP Palette\nName: Test/m);
const ase = engine.paletteAse(extracted.colors);
assert.equal(Buffer.from(ase.subarray(0, 4)).toString("ascii"), "ASEF", "Adobe Swatch Exchangeヘッダーを持つ");
assert.equal(new DataView(ase.buffer, ase.byteOffset, ase.byteLength).getUint32(8, false), 4, "ASEに4色分のブロックを書く");

const order = engine.paletteOrder(extracted.colors, mapped.usage, "usage");
assert.equal(order.length, 4);
assert.equal(new Set(order).size, 4, "パレット順が重複しない");

for (const file of ["index.html", "styles.css", "app.js"]) {
  const target = path.join(root, "pixel-palette", file);
  assert.ok(fs.existsSync(target), `${file}が存在する`);
  assert.ok(fs.statSync(target).size > 0, `${file}が空ではない`);
}

const html = fs.readFileSync(path.join(root, "pixel-palette/index.html"), "utf8");
const app = fs.readFileSync(path.join(root, "pixel-palette/app.js"), "utf8");
const styles = fs.readFileSync(path.join(root, "pixel-palette/styles.css"), "utf8");

for (const id of [
  "imageInput",
  "demoButton",
  "compareInput",
  "colorCountInput",
  "swatches",
  "imageExportButton",
  "gplButton",
  "aseButton",
  "palettePngButton"
]) {
  assert.match(html, new RegExp(`id=["']${id}["']`), `${id}を画面に持つ`);
}
assert.match(html, /\bmultiple\b/, "複数画像を選択できる");
assert.match(html, /4色[\s\S]*8色[\s\S]*16色[\s\S]*32色/, "4・8・16・32色を選択できる");
assert.match(app, /setBusy\(false\);\s*await rebuildPalette\(\);/, "画像読込後にパレットを生成する");
assert.doesNotMatch(app, /\bfetch\s*\(/, "画像データを外部送信しない");
assert.match(app, /window\.fflate\.zip/, "複数結果をZIPへまとめる");
assert.match(styles, /@media \(max-width: 760px\)/, "スマートフォン用レイアウトを持つ");
assert.match(styles, /\.palette-preview\s*\{\s*position: sticky;/, "スマートフォンでプレビューを追従表示する");

console.log("pixel palette engine tests: ok");
