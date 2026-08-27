import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const engine = require("../pattern-maker/pattern-engine.js");
const html = readFileSync(new URL("../pattern-maker/index.html", import.meta.url), "utf8");
const appScript = readFileSync(new URL("../pattern-maker/pattern-maker.js", import.meta.url), "utf8");

assert.match(html, /id="patternCategoryTabs"/u, "柄カテゴリ切替を表示する");
assert.match(html, /id="tileScaleSelect"/u, "タイルPNGの保存倍率を選べる");
assert.match(html, /37種類/u, "公開文言の柄数を37種類へ合わせる");
assert.match(html, /2色（背景＋色1）/u, "2色が背景色と色1を指すことを明示する");
assert.match(html, /id="colorHex0"/u, "背景色をHEXで直接入力できる");
assert.match(html, /id="thicknessLabelText"/u, "柄ごとに太さの意味を表示できる");
assert.match(appScript, /engine\.scaleTile\(sourceTile, factor\)/u, "タイルPNGを整数倍で保存する");
assert.match(appScript, /PATTERN_UI/u, "柄ごとの初期値と操作名を定義する");
assert.match(appScript, /applyPatternDefaults\(type\.id\)/u, "柄を選ぶと専用初期値を適用する");
assert.doesNotMatch(html, /指定サイズSVG|PNG・SVG|PNGやSVG/u, "非ベクターSVGの案内を表示しない");
assert.doesNotMatch(appScript, /downloadSvg|createSvgDocument|image\/svg\+xml/u, "非ベクターSVGの保存処理を持たない");
assert.equal(engine.createSvgDocument, undefined, "非ベクターSVG生成APIを公開しない");

assert.equal(engine.TYPES.length, 37, "37種類の柄を公開する");
assert.equal(new Set(engine.TYPES.map((item) => item.id)).size, 37, "柄IDは重複しない");
assert.deepEqual(engine.CATEGORIES.map((item) => item.id), ["classic", "shape", "japanese", "pixel", "random", "all"]);
assert.ok(engine.TYPES.every((item) => engine.CATEGORIES.some((category) => category.id === item.category)), "全柄をカテゴリへ所属させる");
assert.ok(engine.TYPES.some((item) => item.id === "dots-square"), "四角ドットを独立した柄として公開する");
assert.ok(engine.TYPES.some((item) => item.id === "seigaiha"), "和柄を公開する");
assert.ok(engine.TYPES.some((item) => item.id === "houndstooth"), "千鳥格子を公開する");
assert.deepEqual(
  engine.TYPES.filter((item) => item.category === "pixel").map((item) => item.id),
  [
    "pixel-blocks", "pixel-brick", "pixel-maze", "pixel-spark", "pixel-dither",
    "pixel-camouflage", "pixel-scales", "pixel-argyle", "pixel-triangles", "pixel-zigzag", "pixel-wave"
  ],
  "ドット絵向けの柄を11種類公開する"
);
assert.ok(!engine.TYPES.some((item) => item.id === "asanoha"), "形が不正確な麻の葉は公開しない");
assert.ok(!engine.TYPES.some((item) => item.id === "terrazzo" || item.id === "leopard"), "削除方針の豹柄とテラゾーは戻さない");
assert.deepEqual(
  engine.TYPES.filter((item) => item.group === "check").map((item) => item.id),
  ["checker", "gingham", "tartan", "houndstooth", "argyle"],
  "チェック系は5種類にする"
);

const normalized = engine.normalizeSettings({
  type: "unknown",
  colors: ["#abc", "invalid"],
  colorCount: 99,
  stagger: true,
  scale: 2,
  thickness: 999,
  dotSizes: [0, 40, 999],
  dotOffsets: [-999, 24, 999],
  density: 0,
  irregularity: 200,
  width: 99999,
  height: 1
});
assert.equal(normalized.type, engine.DEFAULTS.type);
assert.deepEqual(normalized.colors.slice(0, 2), ["#AABBCC", engine.DEFAULTS.colors[1]]);
assert.equal(normalized.colorCount, 4);
assert.equal(normalized.stagger, true);
assert.equal(normalized.scale, 16);
assert.equal(normalized.thickness, 160);
assert.deepEqual(normalized.dotSizes, [2, 40, 96]);
assert.deepEqual(normalized.dotOffsets, [-160, 24, 160]);
assert.equal(normalized.density, 10);
assert.equal(normalized.irregularity, 100);
assert.equal(normalized.width, 4096);
assert.equal(normalized.height, 64);

function recordingCanvasFactory() {
  const context = {
    fillStyle: "",
    globalAlpha: 1,
    calls: [],
    clearRect() {},
    save() {},
    restore() {},
    fillRect(x, y, width, height) {
      this.calls.push({ color: this.fillStyle, x, y, width, height });
    }
  };
  return {
    width: 0,
    height: 0,
    context,
    getContext() { return context; }
  };
}

function completeCanvasFactory() {
  const context = {
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    imageSmoothingEnabled: true,
    lastImageData: null,
    clearRect() {},
    fillRect() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    arc() {},
    bezierCurveTo() {},
    fill() {},
    stroke() {},
    save() {},
    restore() {},
    translate() {},
    rotate() {},
    setLineDash() {},
    drawImage() {},
    createImageData(width, height) { return { data: new Uint8ClampedArray(width * height * 4) }; },
    putImageData(image) { this.lastImageData = image; }
  };
  return {
    width: 0,
    height: 0,
    context,
    getContext() { return context; }
  };
}

function pathRecordingCanvasFactory() {
  const context = {
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    lineJoin: "",
    lineCap: "",
    paths: [],
    currentPath: [],
    currentPathClosed: false,
    clearRect() {},
    fillRect() {},
    beginPath() {
      this.currentPath = [];
      this.currentPathClosed = false;
    },
    moveTo(x, y) { this.currentPath.push({ command: "move", x, y }); },
    lineTo(x, y) { this.currentPath.push({ command: "line", x, y }); },
    arc(x, y, radius, startAngle, endAngle) {
      this.currentPath.push({ command: "arc", x, y, radius, startAngle, endAngle });
    },
    closePath() { this.currentPathClosed = true; },
    fill() {
      this.paths.push({
        kind: "fill",
        color: this.fillStyle,
        closed: this.currentPathClosed,
        commands: this.currentPath.slice()
      });
    },
    stroke() {
      this.paths.push({
        kind: "stroke",
        color: this.strokeStyle,
        lineWidth: this.lineWidth,
        closed: this.currentPathClosed,
        commands: this.currentPath.slice()
      });
    }
  };
  return {
    width: 0,
    height: 0,
    context,
    getContext() { return context; }
  };
}

const checker = engine.createTile({
  type: "checker",
  scale: 16,
  colorCount: 4,
  colors: ["#111111", "#222222", "#333333", "#444444"]
}, recordingCanvasFactory);
assert.equal(checker.width, 64, "4色市松は4マス周期で閉じる");
assert.equal(checker.height, 64, "4色市松は縦方向も4マス周期で閉じる");
assert.deepEqual(
  Array.from(new Set(checker.context.calls.map((call) => call.color))).sort(),
  ["#111111", "#222222", "#333333", "#444444"],
  "市松チェックは選択した4色をすべて使う"
);

[2, 3, 4].forEach((colorCount) => {
  engine.TYPES.forEach((type) => {
    const tile = engine.createTile({
      type: type.id,
      scale: 16,
      thickness: 6,
      density: 22,
      irregularity: 30,
      colorCount,
      colors: ["#111111", "#2266AA", "#EE8844", "#F4D35E"]
    }, completeCanvasFactory);
    assert.ok(tile.width > 0 && tile.height > 0, `${type.label}を${colorCount}色で生成する`);
  });
});

const twoColorSettings = {
  scale: 52,
  thickness: 160,
  colorCount: 2,
  colors: ["#F5F0E6", "#10243F", "#E85D3F", "#F2C14E"]
};

const horizontalTwoColor = engine.createTile({ ...twoColorSettings, type: "stripe-horizontal" }, recordingCanvasFactory);
const horizontalAccent = horizontalTwoColor.context.calls.find((call) => call.color === twoColorSettings.colors[1]);
assert.equal(horizontalAccent.height, 49, "2色ボーダーの最大太さは参考仕様と同じ96%にする");

["stripe-horizontal", "stripe-vertical", "gingham", "tartan"].forEach((type) => {
  const tile = engine.createTile({ ...twoColorSettings, type }, recordingCanvasFactory);
  const backgroundCall = tile.context.calls.some((call) => (
    call.color === twoColorSettings.colors[0]
      && call.x === 0
      && call.y === 0
      && call.width === tile.width
      && call.height === tile.height
  ));
  const solidAccentCall = tile.context.calls.some((call) => (
    call.color === twoColorSettings.colors[1]
      && call.x === 0
      && call.y === 0
      && call.width >= tile.width
      && call.height >= tile.height
  ));
  assert.ok(backgroundCall, `${type}の2色設定は背景色を描く`);
  assert.equal(solidAccentCall, false, `${type}の2色設定は色1で全面を塗り潰さない`);
});

const diagonalTwoColor = engine.createTile({
  ...twoColorSettings,
  type: "stripe-diagonal",
  angle: 45
}, completeCanvasFactory);
const diagonalPixelColors = new Set();
for (let index = 0; index < diagonalTwoColor.context.lastImageData.data.length; index += 4) {
  const data = diagonalTwoColor.context.lastImageData.data;
  diagonalPixelColors.add(`${data[index]},${data[index + 1]},${data[index + 2]},${data[index + 3]}`);
}
assert.deepEqual(
  Array.from(diagonalPixelColors).sort(),
  ["16,36,63,255", "245,240,230,255"].sort(),
  "斜めボーダーの2色設定は太さ最大でも背景と色1を残す"
);

["chevron", "waves"].forEach((type) => {
  const tile = engine.createTile({ ...twoColorSettings, type }, pathRecordingCanvasFactory);
  assert.ok(
    tile.context.paths.filter((path) => path.kind === "stroke").every((path) => path.lineWidth < twoColorSettings.scale),
    `${type}の2色設定は太さ最大でも背景を残す`
  );
});
const twoColorChevron = engine.createTile({ ...twoColorSettings, type: "chevron" }, pathRecordingCanvasFactory);
const twoColorWave = engine.createTile({ ...twoColorSettings, type: "waves" }, pathRecordingCanvasFactory);
assert.equal(twoColorChevron.context.paths.find((path) => path.kind === "stroke").lineWidth, 20, "ジグザグは柄サイズの40%以内にする");
assert.equal(twoColorWave.context.paths.find((path) => path.kind === "stroke").lineWidth, 18, "ウェーブは柄サイズの35%以内にする");

const scaledSource = { width: 17, height: 19 };
const scaledTile = engine.scaleTile(scaledSource, 4, completeCanvasFactory);
assert.equal(scaledTile.width, 68, "4倍保存は横幅を整数倍にする");
assert.equal(scaledTile.height, 76, "4倍保存は縦幅を整数倍にする");
assert.equal(scaledTile.context.imageSmoothingEnabled, false, "整数倍保存は補間を切る");

const grid = engine.createTile({
  type: "grid",
  scale: 52,
  thickness: 20,
  colorCount: 4,
  colors: ["#111111", "#222222", "#333333", "#444444"]
}, recordingCanvasFactory);
assert.equal(grid.width, 156, "4色グリッドは3本の線色周期で閉じる");
assert.equal(grid.height, 156, "4色グリッドは縦方向も線色周期で閉じる");
assert.deepEqual(
  Array.from(new Set(grid.context.calls.map((call) => call.color))).sort(),
  ["#111111", "#222222", "#333333", "#444444"],
  "グリッドは選択した4色をすべて使う"
);

const fourColorSettings = {
  scale: 52,
  thickness: 20,
  colorCount: 4,
  colors: ["#F5F0E6", "#10243F", "#E85D3F", "#F2C14E"]
};

const herringbone = engine.createTile({ ...fourColorSettings, type: "herringbone" }, pathRecordingCanvasFactory);
assert.equal(herringbone.width, 312, "ヘリンボーンは3色の板配置周期で閉じる");
assert.equal(herringbone.height, 156, "ヘリンボーンは縦方向も3色周期で閉じる");
assert.ok(
  herringbone.context.paths.filter((path) => path.kind === "fill").every((path) => path.closed && path.commands.length === 4),
  "ヘリンボーンは2:1の四角い板を組んで描く"
);

const scallop = engine.createTile({ ...fourColorSettings, type: "scales" }, pathRecordingCanvasFactory);
assert.equal(scallop.width, 104, "うろこは横2枚で周期を閉じる");
assert.equal(scallop.height, 156, "うろこは段違いと3色の両方で周期を閉じる");

const argyle = engine.createTile({ ...fourColorSettings, type: "argyle" }, completeCanvasFactory);
assert.equal(argyle.width, 156, "アーガイルは3色の菱形周期で閉じる");
assert.equal(argyle.height, 156, "アーガイルは縦方向も3色周期で閉じる");

const seigaiha = engine.createTile({ ...fourColorSettings, type: "seigaiha" }, pathRecordingCanvasFactory);
assert.equal(seigaiha.width, 104, "青海波は半円2個分の幅で周期を閉じる");
assert.equal(seigaiha.height, 156, "青海波は段違いと3色の両方で周期を閉じる");
const seigaihaArcs = seigaiha.context.paths.filter((path) => path.kind === "stroke");
for (let index = 0; index < seigaihaArcs.length; index += 3) {
  assert.equal(new Set(seigaihaArcs.slice(index, index + 3).map((path) => path.color)).size, 1, "青海波の同じ波は単一色で描く");
}

const kikko = engine.createTile({
  type: "kikko",
  scale: 52,
  thickness: 20,
  colorCount: 4,
  colors: ["#F5F0E6", "#10243F", "#E85D3F", "#F2C14E"]
}, pathRecordingCanvasFactory);
assert.equal(kikko.width, 78, "亀甲は六角形2列分の幅で周期を閉じる");
assert.equal(kikko.height, 46, "亀甲は六角形1段分の高さで周期を閉じる");
assert.equal(kikko.context.paths.length, 1, "亀甲の共有辺を一度のストロークで描く");
assert.equal(kikko.context.paths[0].color, "#10243F", "亀甲の共有辺は単一色でつなぐ");
assert.ok(
  kikko.context.paths[0].commands.every((command) => Number.isInteger(command.x) && Number.isInteger(command.y)),
  "亀甲は継ぎ目がずれない整数座標で描く"
);

const shippo = engine.createTile({ ...fourColorSettings, type: "shippo" }, pathRecordingCanvasFactory);
assert.equal(shippo.width, 52, "七宝は同径円1個分で周期を閉じる");
assert.equal(shippo.height, 52, "七宝は正方周期で閉じる");
assert.equal(shippo.context.paths.length, 5, "七宝は四隅と中央の同径円を重ねる");
assert.deepEqual(Array.from(new Set(shippo.context.paths.map((path) => path.color))), ["#10243F"], "七宝の円弧は単一色でつなぐ");

const yagasuri = engine.createTile({ ...fourColorSettings, type: "yagasuri", colorCount: 3 }, pathRecordingCanvasFactory);
assert.equal(yagasuri.width, 36, "矢絣は2列の矢羽根色周期で閉じる");
assert.equal(yagasuri.height, 104, "矢絣は縦方向も2色周期で閉じる");
assert.ok(
  yagasuri.context.paths.filter((path) => path.kind === "fill").every((path) => path.closed && path.commands.length === 6),
  "矢絣は上下が尖った六角形の矢羽根で描く"
);

const pixelExpectedSizes = new Map([
  ["pixel-brick", [156, 156]],
  ["pixel-maze", [416, 416]],
  ["pixel-dither", [52, 52]],
  ["pixel-scales", [312, 546]],
  ["pixel-triangles", [208, 208]],
  ["pixel-zigzag", [312, 104]],
  ["pixel-wave", [208, 208]]
]);
pixelExpectedSizes.forEach(([width, height], type) => {
  const tile = engine.createTile({ ...fourColorSettings, type }, recordingCanvasFactory);
  assert.equal(tile.width, width, `${type}は4色設定でも横周期を閉じる`);
  assert.equal(tile.height, height, `${type}は4色設定でも縦周期を閉じる`);
});

["pixel-dither", "pixel-triangles"].forEach((type) => {
  const tile = engine.createTile({ ...fourColorSettings, type }, recordingCanvasFactory);
  assert.deepEqual(
    Array.from(new Set(tile.context.calls.map((call) => call.color))).sort(),
    fourColorSettings.colors.slice().sort(),
    `${type}は選択した4色をすべて使う`
  );
});

const first = engine.createRandom("same-seed");
const second = engine.createRandom("same-seed");
const third = engine.createRandom("other-seed");
const firstValues = Array.from({ length: 8 }, () => first());
assert.deepEqual(firstValues, Array.from({ length: 8 }, () => second()), "同じ再現番号は同じ乱数列になる");
assert.notDeepEqual(firstValues, Array.from({ length: 8 }, () => third()), "異なる再現番号は異なる乱数列になる");

assert.deepEqual(engine.angleRatio(30), { p: 1, q: 2, angle: 30 });
assert.deepEqual(engine.angleRatio(45), { p: 1, q: 1, angle: 45 });
assert.deepEqual(engine.angleRatio(60), { p: 2, q: 1, angle: 60 });
assert.deepEqual(engine.angleRatio(-45), { p: -1, q: 1, angle: -45 });

assert.equal(engine.leastCommonMultiple(2, 3), 6, "形と3色の周期を同時に閉じる");
assert.equal(engine.leastCommonMultiple(2, 4), 4, "形と4色の周期を同時に閉じる");
const periodicTerms = engine.createPeriodicTerms("camo-test", 56, 72, 0);
assert.ok(periodicTerms.length >= 9, "迷彩は複数の周期波を重ねる");
assert.ok(periodicTerms.every((term) => Number.isInteger(term.frequencyX) && Number.isInteger(term.frequencyY)), "迷彩の周波数はタイル内で閉じる整数にする");
const periodicSample = engine.samplePeriodicTerms(0.137, 0.419, periodicTerms);
assert.ok(Math.abs(periodicSample - engine.samplePeriodicTerms(1.137, 0.419, periodicTerms)) < 1e-10, "迷彩は左右で周期一致する");
assert.ok(Math.abs(periodicSample - engine.samplePeriodicTerms(0.137, 1.419, periodicTerms)) < 1e-10, "迷彩は上下で周期一致する");

const center = engine.wrapPositions(50, 50, 100, 100, 20);
assert.deepEqual(center, [[50, 50]], "中央の図形は複製しない");
const corner = engine.wrapPositions(5, 5, 100, 100, 20);
assert.equal(corner.length, 4, "角をまたぐ図形は対角を含め4箇所に複製する");
assert.ok(corner.some(([x, y]) => x === 105 && y === 105));

console.log("pattern-maker tests passed");
