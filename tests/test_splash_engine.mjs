import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
delete globalThis.SplashEngine;
const engine = require("../splash-maker/splash-engine.js");

assert.equal(globalThis.SplashEngine, undefined, "CommonJS import must not create a browser global");

for (const preset of Object.keys(engine.PRESETS)) {
  const options = { preset, seed: 424242, size: "wide", colors: ["#0146EA", "#FF67AD"] };
  const first = engine.renderSvg(options);
  const second = engine.renderSvg(options);
  assert.equal(first.svg, second.svg, `${preset} output must be deterministic for a fixed seed`);
  assert.equal(first.width, 1200);
  assert.equal(first.height, 675);
  assert.match(first.svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.doesNotMatch(first.svg, /aria-labelledby=|\sid="splash-/, "generated SVG must not create duplicate fixed IDs");
  assert.doesNotMatch(first.svg, /Holometer/, "engine output stays independent from site branding");
}

const hostile = engine.renderSvg({
  preset: "ink",
  seed: 7,
  colors: ['"><script>alert(1)</script>', "#fff"],
  background: '"><image href="https://example.invalid/x">'
});
assert.doesNotMatch(hostile.svg, /<script|<image|example\.invalid/i, "invalid color strings must not enter SVG markup");

console.log("splash engine checks: ok");
