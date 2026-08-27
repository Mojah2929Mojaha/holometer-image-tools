import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

async function source(path) {
  return readFile(new URL(`../${path}`, import.meta.url), "utf8");
}

for (const path of ["pixel-maker/pixel-maker.js", "pixel-maker/en/pixel-maker.js"]) {
  const script = await source(path);
  assert.match(script, /let originalPreviewObjectUrl = "";/u, `${path} keeps a dedicated original-preview URL`);
  assert.match(
    script,
    /const originalCandidateUrl = URL\.createObjectURL\(file\);\s*originalPreview\.src = originalCandidateUrl;/u,
    `${path} creates the original preview directly from the selected file`
  );
  assert.doesNotMatch(script, /originalPreview\.src = candidateUrl;/u, `${path} does not reuse the converter URL for the original preview`);
  assert.match(script, /URL\.revokeObjectURL\(originalCandidateUrl\);/u, `${path} releases a failed preview candidate`);
  assert.ok(
    [...script.matchAll(/URL\.revokeObjectURL\(originalPreviewObjectUrl\)/gu)].length >= 3,
    `${path} releases the previous, reset and page-exit preview URLs`
  );
}

for (const path of ["color-cleaner/app.js", "color-cleaner/en/app.js"]) {
  const script = await source(path);
  assert.match(script, /let sourceObjectUrl = "";/u, `${path} keeps a working source URL`);
  assert.match(script, /let originalPreviewObjectUrl = "";/u, `${path} keeps a separate original-preview URL`);
  assert.match(script, /const originalUrl = URL\.createObjectURL\(file\);/u, `${path} creates the original preview from the selected file`);
  assert.match(script, /originalPreview\.src = originalUrl;/u, `${path} displays the dedicated original URL`);
  assert.doesNotMatch(script, /originalPreview\.src = url;/u, `${path} does not reuse the processing URL`);
  assert.ok(
    [...script.matchAll(/URL\.revokeObjectURL\(originalPreviewObjectUrl\)/gu)].length >= 2,
    `${path} releases replaced and page-exit preview URLs`
  );
}

const gbApp = await source("gb-studio-converter/app.js");
const gbCss = await source("gb-studio-converter/styles.css");
assert.match(gbApp, /const previewScratchCanvas = document\.createElement\("canvas"\);/u, "GB Studio preview has an isolated scratch canvas");
assert.match(gbApp, /function drawOriginalPreview\(converted\)/u, "GB Studio builds a preview from the original inputs");
assert.match(gbApp, /const image = sources\[0\];/u, "GB Studio background comparison starts from the decoded source");
assert.match(gbApp, /const frames = originalFrameSources\(converted\.frameCount\);/u, "GB Studio sprite comparison starts from original frames");
assert.match(gbApp, /showPreview\(result\);/u, "GB Studio no longer passes a converted intermediate as the source preview");
assert.doesNotMatch(gbApp, /putPixels\(sourceContext, elements\.sourceCanvas, source\)/u, "GB Studio does not display the converted intermediate as original");
assert.match(gbCss, /#sourceCanvas[^}]*image-rendering: auto;/u, "GB Studio does not pixelate the original comparison canvas in CSS");
assert.match(gbCss, /\.bridge-empty\[hidden\][^}]*display: none !important;/u, "GB Studio hides the empty state after an image is loaded");

const paletteApp = await source("pixel-palette/app.js");
const paletteCss = await source("pixel-palette/styles.css");
assert.match(paletteApp, /imageDataToCanvas\(source, elements\.sourceCanvas\);/u, "Pixel Palette draws the untouched source buffer into its original view");
assert.match(paletteApp, /imageDataToCanvas\(result, elements\.resultCanvas\);/u, "Pixel Palette keeps the mapped result on a separate canvas");
assert.match(paletteCss, /#sourceCanvas[^}]*image-rendering: auto;/u, "Pixel Palette does not pixelate the original comparison canvas in CSS");

console.log("original preview source guards: ok");
