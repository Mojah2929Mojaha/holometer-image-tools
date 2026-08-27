import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

function element() {
  const listeners = {};
  return {
    listeners,
    classList: { add() {}, remove() {}, toggle() {} },
    addEventListener(type, listener) { listeners[type] = listener; },
    setAttribute() {},
    click() {},
    disabled: false,
    hidden: false,
    textContent: "",
    value: "1"
  };
}

async function checkLatestSelectionWins(path) {
  const script = await readFile(new URL(`../${path}`, import.meta.url), "utf8");
  const elements = new Map();
  const input = element();
  input.files = [];
  elements.set("imageInput", input);
  const canvas = element();
  const context = {
    clearRect() {},
    drawImage() {},
    getImageData() { return { data: new Uint8ClampedArray(4) }; },
    putImageData() {}
  };
  canvas.getContext = () => context;
  canvas.toBlob = () => {};
  elements.set("resultCanvas", canvas);
  const originalPreview = element();
  originalPreview.src = "";
  elements.set("originalPreview", originalPreview);
  [
    "selectButton", "changeButton", "canvasWrap", "status", "result", "saveButton",
    "loopCount", "colorCountControl", "targetColorCount", "sizeResult", "beforeResult",
    "afterResult", "reducedResult", "changedResult", "loopControl"
  ].forEach((id) => elements.set(id, element()));

  const images = [];
  class FakeImage {
    constructor() {
      this.naturalWidth = 1;
      this.naturalHeight = 1;
      images.push(this);
    }
    set src(value) { this.currentSrc = value; }
  }

  let urlCounter = 0;
  const revoked = [];
  const urlApi = {
    createObjectURL(file) { return `blob:${file.name}:${++urlCounter}`; },
    revokeObjectURL(url) { revoked.push(url); }
  };
  const workspace = element();
  const previewCard = element();
  const document = {
    getElementById(id) { return elements.get(id); },
    querySelector(selector) { return selector === ".workspace" ? workspace : previewCard; },
    querySelectorAll() { return []; },
    createElement() { return element(); }
  };
  const windowObject = {
    HolometerColorCleaner: {
      clean() {
        return { before: 1, after: 1, merged: 0, opaquePixels: 1, changedPixels: 0, paletteSignature: "one" };
      }
    },
    addEventListener() {}
  };
  vm.runInNewContext(script, {
    console,
    document,
    Image: FakeImage,
    requestAnimationFrame(callback) { callback(); },
    setTimeout,
    Uint8ClampedArray,
    URL: urlApi,
    window: windowObject
  }, { filename: path });

  input.files = [{ name: "A.png", type: "image/png", size: 1 }];
  input.listeners.change();
  input.files = [{ name: "B.png", type: "image/png", size: 1 }];
  input.listeners.change();
  assert.equal(images.length, 2, `${path}: creates one decoder per selection`);

  await images[1].onload();
  const latestPreview = originalPreview.src;
  assert.match(latestPreview, /^blob:B\.png:/u, `${path}: shows the latest selected file`);
  await images[0].onload();
  assert.equal(originalPreview.src, latestPreview, `${path}: a late earlier load cannot overwrite the latest preview`);
  assert.ok(revoked.includes("blob:A.png:1"), `${path}: releases the stale decoder URL`);
  assert.ok(!revoked.includes("blob:B.png:2"), `${path}: keeps the latest working URL alive`);
  assert.ok(!revoked.includes(latestPreview), `${path}: keeps the latest original-preview URL alive`);
}

await checkLatestSelectionWins("color-cleaner/app.js");
await checkLatestSelectionWins("color-cleaner/en/app.js");
console.log("color cleaner load race guards: ok");
