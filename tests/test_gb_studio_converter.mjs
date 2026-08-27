import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const engine = require('../gb-studio-converter/engine.js');
const html = readFileSync(new URL('../gb-studio-converter/index.html', import.meta.url), 'utf8');
const app = readFileSync(new URL('../gb-studio-converter/app.js', import.meta.url), 'utf8');

function image(width, height, pixel) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const color = pixel(x, y);
      const offset = (y * width + x) * 4;
      data.set([color[0], color[1], color[2], color[3] ?? 255], offset);
    }
  }
  return { data, width, height };
}

const fixedSource = image(160, 144, (x, y) => {
  const value = ((Math.floor(x / 8) + Math.floor(y / 8)) % 2) ? 220 : 25;
  return [value, value, value, 255];
});
const fixed = engine.convertBackground(fixedSource, { paletteMode: 'manual', memoryMode: 'mono' });
const fixedAllowed = new Set(engine.BACKGROUND_PALETTE.map(engine.rgbToHex));
assert.ok(engine.uniqueColors(fixed).every((color) => fixedAllowed.has(engine.rgbToHex(color))), 'manual background uses only the official four colors');
assert.equal(fixed.validation.ok, true, 'repeating manual background passes validation');
assert.ok(fixed.validation.tiles.uniqueWithHorizontalFlip <= 192, 'manual tile count stays within the mono limit');

const colorSource = image(160, 144, (x, y) => [
  (x * 17 + y * 7) % 256,
  (x * 3 + y * 19) % 256,
  (x * 11 + y * 5) % 256,
  255
]);
const automatic = engine.convertBackground(colorSource, { paletteMode: 'automatic', memoryMode: 'color' });
assert.ok(automatic.palettes.length <= 8, 'automatic background consolidates the scene to eight palettes');
assert.ok(automatic.validation.tiles.maximumColorsPerTile <= 4, 'every automatic background tile uses at most four colors');
assert.equal(automatic.validation.checks.find((check) => check.key === 'scene-palettes').ok, true, 'automatic palette check passes');

const flipImage = image(16, 8, (x, y) => {
  const localX = x < 8 ? x : 15 - x;
  return localX <= y / 2 ? [7, 24, 33, 255] : [224, 248, 207, 255];
});
const flipStats = engine.analyzeTiles(flipImage);
assert.equal(flipStats.unique, 2, 'direct tile count keeps a mirrored pair separate');
assert.equal(flipStats.uniqueWithHorizontalFlip, 1, 'horizontal-flip analysis reuses a mirrored tile');
assert.equal(flipStats.horizontalFlipSavings, 1, 'horizontal flip saving is reported');
assert.equal(flipStats.uniqueWithAllFlips, 1, 'all-flip analysis also reuses a horizontal pair');

const verticalFlipImage = image(8, 16, (x, y) => {
  const localY = y < 8 ? y : 15 - y;
  return x <= localY / 2 ? [7, 24, 33, 255] : [224, 248, 207, 255];
});
const verticalFlipStats = engine.analyzeTiles(verticalFlipImage);
assert.equal(verticalFlipStats.unique, 2, 'direct tile count keeps a vertically mirrored pair separate');
assert.equal(verticalFlipStats.uniqueWithHorizontalFlip, 2, 'horizontal-only analysis cannot reuse a vertical pair');
assert.equal(verticalFlipStats.uniqueWithAllFlips, 1, 'all-flip analysis reuses a vertical pair');

function encodedTile(id) {
  const tile = Array.from({ length: 64 }, () => [224, 248, 207, 255]);
  tile[8] = [7, 24, 33, 255];
  for (let bit = 0; bit < 7; bit += 1) {
    if (id & (1 << bit)) tile[bit] = [7, 24, 33, 255];
  }
  return tile;
}

function flipTile(tile, horizontal, vertical) {
  return Array.from({ length: 64 }, (_, index) => {
    const x = index % 8;
    const y = Math.floor(index / 8);
    const sourceX = horizontal ? 7 - x : x;
    const sourceY = vertical ? 7 - y : y;
    return tile[sourceY * 8 + sourceX];
  });
}

function tileSheet(width, height, tiles) {
  const columns = width / 8;
  return image(width, height, (x, y) => {
    const tileIndex = Math.floor(y / 8) * columns + Math.floor(x / 8);
    const tile = tiles[tileIndex] || tiles[0];
    return tile[(y % 8) * 8 + (x % 8)];
  });
}

const mirroredPairs = [];
for (let id = 0; id < 97; id += 1) {
  const tile = encodedTile(id);
  mirroredPairs.push(tile, flipTile(tile, true, false));
}
const monoFlipTrap = engine.validateBackground(tileSheet(160, 144, mirroredPairs), {
  paletteMode: 'manual',
  memoryMode: 'mono'
});
assert.equal(monoFlipTrap.tiles.unique, 194, 'fixture has 194 direct tiles');
assert.equal(monoFlipTrap.tileCountMode, 'direct', 'mono mode never assumes automatic tile flipping');
assert.equal(monoFlipTrap.checks.find((check) => check.key === 'tiles').ok, false, 'mono rejects 194 direct tiles even when they form mirrored pairs');

const allFlipTiles = [];
for (let id = 0; id < 100; id += 1) {
  const tile = encodedTile(id);
  allFlipTiles.push(tile, flipTile(tile, true, false), flipTile(tile, false, true), flipTile(tile, true, true));
}
const colorFlipSource = tileSheet(160, 160, allFlipTiles);
const colorDirect = engine.validateBackground(colorFlipSource, { paletteMode: 'manual', memoryMode: 'color' });
const colorOptimized = engine.validateBackground(colorFlipSource, {
  paletteMode: 'manual',
  memoryMode: 'color',
  automaticTileFlip: true
});
assert.equal(colorDirect.effectiveTileCount, 400, 'Color Only defaults to direct counting when automatic flipping is disabled');
assert.equal(colorDirect.checks.find((check) => check.key === 'tiles').ok, false, '400 direct tiles exceed the Color Only limit');
assert.equal(colorOptimized.effectiveTileCount, 100, 'H/V/HV variants collapse only when automatic flipping is enabled');
assert.equal(colorOptimized.tileCountMode, 'all-flips');
assert.equal(colorOptimized.checks.find((check) => check.key === 'tiles').ok, true, 'automatic H/V flipping brings the fixture under the limit');

const transparentSprite = image(16, 16, (x, y) => {
  if (x < 3 || x > 12 || y < 3 || y > 12) return [255, 255, 255, 0];
  return x < 8 ? [20, 35, 45, 255] : [230, 210, 170, 255];
});
const sprite = engine.composeSpriteSheet([transparentSprite], { frameCount: 1, removeBackground: false });
const spriteAllowed = new Set([...engine.SPRITE_PALETTE, engine.TRANSPARENT_COLOR].map(engine.rgbToHex));
assert.deepEqual([sprite.width, sprite.height], [16, 16], 'simple sprite is 16x16');
assert.equal(sprite.validation.ok, true, 'simple sprite passes validation');
assert.ok(engine.uniqueColors(sprite).every((color) => spriteAllowed.has(engine.rgbToHex(color))), 'sprite uses three official shades and the transparency marker only');
assert.ok(engine.uniqueColors(sprite).some((color) => engine.rgbToHex(color) === '#65ff00'), 'transparent pixels become #65ff00');

const actor = engine.composeActor([transparentSprite], { animated: false, removeBackground: false });
const animatedActor = engine.composeActor([transparentSprite], { animated: true, removeBackground: false });
assert.deepEqual([actor.width, actor.height, actor.frameCount], [48, 16, 3], 'static actor is arranged as three directions');
assert.deepEqual([animatedActor.width, animatedActor.height, animatedActor.frameCount], [96, 16, 6], 'animated actor is arranged as six frames');
assert.equal(actor.validation.ok, true, 'static actor passes validation');
assert.equal(animatedActor.validation.ok, true, 'animated actor passes validation');

const invalidSize = engine.validateBackground(image(161, 144, () => [7, 24, 33, 255]), { paletteMode: 'manual', memoryMode: 'mono' });
assert.equal(invalidSize.checks.find((check) => check.key === 'multiple').ok, false, 'non-8px width is rejected');

for (const requiredText of ['Holometer Pixel Bridge', 'backgrounds/', 'sprites/', '#65ff00', 'GB Studio規格診断']) {
  assert.ok(html.includes(requiredText), `page includes ${requiredText}`);
}
for (const mode of ['background', 'sprite', 'actor']) assert.ok(html.includes(`data-mode="${mode}"`), `page exposes ${mode} mode`);
assert.ok(html.includes('ブラウザ内で完結'), 'page states that image processing is local');
assert.ok(!/fetch\(|XMLHttpRequest|sendBeacon/.test(app), 'app does not upload selected images');

console.log('GB Studio converter checks passed');
