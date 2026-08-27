import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const engine = require(path.join(root, "sprite-sheet-fixer/engine.js"));

function image(width, height, color = [0, 0, 0, 0]) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let offset = 0; offset < data.length; offset += 4) data.set(color, offset);
  return engine.imageResult(data, width, height);
}

function fill(target, x, y, width, height, color) {
  for (let py = y; py < y + height; py += 1) {
    for (let px = x; px < x + width; px += 1) {
      target.data.set(color, (py * target.width + px) * 4);
    }
  }
}

function alphaAt(target, x, y) {
  return target.data[(y * target.width + x) * 4 + 3];
}

function makeGridFixture() {
  const fixture = image(256, 128, [235, 240, 245, 255]);
  for (let index = 0; index < 8; index += 1) {
    const column = index % 4;
    const row = Math.floor(index / 4);
    const x = column * 64 + 20 + (index % 3) * 2;
    const y = row * 64 + 9 + (index % 2) * 2;
    fill(fixture, x, y, 24, 43, [22 + index, 75, 184, 255]);
    fill(fixture, x + 5, y + 4, 14, 12, [242, 187, 143, 255]);
  }
  return fixture;
}

const fixture = makeGridFixture();
const suggestion = engine.suggestGrid(fixture, { maximumAxis: 12, tolerance: 26 });
assert.equal(suggestion.columns, 4, "4列の規則的なシートを検出する");
assert.equal(suggestion.rows, 2, "2行の規則的なシートを検出する");

const split = engine.splitFrames(fixture, suggestion);
assert.equal(split.frames.length, 8, "8コマへ分割する");
assert.equal(split.grid.frameWidth, 64);
assert.equal(split.grid.frameHeight, 64);

const enclosed = image(7, 7, [255, 255, 255, 255]);
fill(enclosed, 1, 1, 5, 5, [190, 32, 48, 255]);
fill(enclosed, 3, 3, 1, 1, [255, 255, 255, 255]);
const cleaned = engine.removeConnectedBackground(enclosed, { tolerance: 8 });
assert.equal(alphaAt(cleaned, 0, 0), 0, "外周からつながった背景だけを透明にする");
assert.equal(alphaAt(cleaned, 3, 3), 255, "被写体に囲まれた同系色は残す");

const shortFrame = image(16, 16);
const tallFrame = image(16, 16);
fill(shortFrame, 4, 3, 8, 8, [18, 81, 198, 255]);
fill(tallFrame, 3, 1, 10, 13, [20, 84, 204, 255]);
const normalized = engine.normalizeFrames([shortFrame, tallFrame], {
  backgroundMode: "keep",
  sizing: "trim8",
  alignment: "feet",
  padding: 2,
  paletteCount: 16
});
assert.equal(normalized.targetWidth % 8, 0, "任意の8px単位サイズへ丸める");
assert.equal(normalized.targetHeight % 8, 0, "任意の8px単位サイズへ丸める");
const analysis = engine.analyzeFrames(normalized.frames);
assert.equal(analysis.baselineDelta, 0, "足元の基準位置を揃える");
assert.ok(analysis.colors <= 16, "全コマを指定した共通パレットへ整理する");

const sheet = engine.composeSheet(normalized.frames, 2);
assert.equal(sheet.width, normalized.targetWidth * 2);
assert.equal(sheet.height, normalized.targetHeight);
assert.equal(sheet.columns, 2);
assert.equal(sheet.rows, 1);

const html = fs.readFileSync(path.join(root, "sprite-sheet-fixer/index.html"), "utf8");
const app = fs.readFileSync(path.join(root, "sprite-sheet-fixer/app.js"), "utf8");
const css = fs.readFileSync(path.join(root, "sprite-sheet-fixer/styles.css"), "utf8");
[
  "columnsInput",
  "rowsInput",
  "backgroundInput",
  "paletteInput",
  "frameList",
  "animationCanvas",
  "sheetButton",
  "zipButton",
  "gifButton",
  "mp4Button",
  "movieBackgroundInput",
  "exportProgress"
].forEach((id) => assert.match(html, new RegExp(`id=["']${id}["']`), `${id} を画面に備える`));
assert.match(html, /ブラウザ内だけで行います/, "ローカル処理を明示する");
assert.match(html, /8の倍数.*必須ではありません/s, "8の倍数を必須条件にしない");
assert.match(html, /video-encoder\.js/, "既存の共通動画エンコーダーを再利用する");
assert.match(app, /HolometerVideoEncoder\?\.createGif/, "GIF書き出しを備える");
assert.match(app, /HolometerVideoEncoder\?\.createMp4/, "MP4書き出しを備える");
assert.doesNotMatch(app, /\b(fetch|XMLHttpRequest|sendBeacon)\s*\(/, "画像を外部送信しない");
assert.match(css, /image-rendering:\s*pixelated/, "プレビューをニアレスト表示する");
assert.match(css, /@media\s*\(max-width:\s*760px\)/, "スマホ表示を定義する");

console.log("sprite sheet fixer tests: ok");
