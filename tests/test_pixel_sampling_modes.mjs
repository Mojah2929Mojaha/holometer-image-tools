import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../pixel-maker/pixel-maker.js", import.meta.url), "utf8");

const structuredGridGuards = source.match(
  /const shrinkingSource = (?:!directRequestedSampling && )?!usesStructuredGrid\(\) && !snapped/g
) || [];
const smoothingRules = source.match(
  /const smoothSampling = activeStyle === "photo" \|\| shrinkingSource/g
) || [];
const directSamplingRules = source.match(
  /if \(directRequestedSampling\) drawRequestedCellSample\(/g
) || [];
const smallIconAlphaRules = source.match(
  /normalizeSmallIconAlpha\((?:smallContext|batchSmallContext), width, height\);/g
) || [];

assert.equal(
  structuredGridGuards.length,
  2,
  "AI補正・手打ち風を縮小補間から外す条件を、単体変換と一括変換の両方に残してください。"
);
assert.equal(
  smoothingRules.length,
  2,
  "縮小補間の条件を単体変換と一括変換で揃えてください。"
);
assert.equal(directSamplingRules.length, 2, "指定ドット数の色抽出を単体変換と一括変換で揃えてください。");
assert.equal(smallIconAlphaRules.length, 2, "16px・32pxの輪郭処理を単体変換と一括変換で揃えてください。");
assert.match(
  source,
  /SMALL_ICON_DOT_SIZES\.has\(outputDots\) \|\| \(usesStructuredGrid\(\) && outputDots === 64\)/,
  "AI補正・手打ち風の64px出力では、生成画像の半透明アルファも二値化してください。"
);
assert.doesNotMatch(source, /syncBatchPanelPlacement/, "ZIP枠をプレビュー内へ移動すると操作UIが重なります。");

console.log("pixel sampling mode guards: ok");
