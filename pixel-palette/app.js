(function () {
  "use strict";

  const engine = window.HolometerPixelPaletteEngine;
  if (!engine) return;

  const $ = (selector, root) => (root || document).querySelector(selector);
  const $$ = (selector, root) => [...(root || document).querySelectorAll(selector)];
  const elements = {
    imageInput: $("#imageInput"),
    fileButton: $("#fileButton"),
    emptyButton: $("#emptyButton"),
    demoButton: $("#demoButton"),
    resetButton: $("#resetButton"),
    settingsFieldset: $("#settingsFieldset"),
    colorCountInput: $("#colorCountInput"),
    orderInput: $("#orderInput"),
    rebuildButton: $("#rebuildButton"),
    previewImageInput: $("#previewImageInput"),
    stage: $("#stage"),
    canvasStack: $("#canvasStack"),
    sourceCanvas: $("#sourceCanvas"),
    resultCanvas: $("#resultCanvas"),
    compareControl: $("#compareControl"),
    compareInput: $("#compareInput"),
    splitLine: $(".palette-split-line"),
    status: $("#status"),
    stats: $("#stats"),
    imageStat: $("#imageStat"),
    sourceColorStat: $("#sourceColorStat"),
    paletteStat: $("#paletteStat"),
    changedStat: $("#changedStat"),
    paletteSection: $("#paletteSection"),
    activeColorCount: $("#activeColorCount"),
    swatches: $("#swatches"),
    exportSection: $("#exportSection"),
    copyFormatInput: $("#copyFormatInput"),
    copyButton: $("#copyButton"),
    imageExportButton: $("#imageExportButton"),
    gplButton: $("#gplButton"),
    aseButton: $("#aseButton"),
    palettePngButton: $("#palettePngButton")
  };

  const state = {
    sources: [],
    results: [],
    palette: [],
    sourceStats: null,
    mapping: null,
    selectedImage: 0,
    processing: false,
    remapTimer: 0
  };

  const limits = { files: 20, bytes: 100 * 1024 * 1024, pixels: 12_000_000, filePixels: 8_000_000 };

  function setStatus(message, error) {
    elements.status.textContent = message;
    elements.status.classList.toggle("is-error", Boolean(error));
  }

  function safeBaseName(name) {
    const value = String(name || "pixel-palette").replace(/\.[^.]+$/, "");
    return value.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-").replace(/\s+/g, "-").slice(0, 80) || "pixel-palette";
  }

  function dateStamp() {
    const date = new Date();
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  }

  function imageDataToCanvas(image, canvas) {
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext("2d", { alpha: true });
    const output = context.createImageData(image.width, image.height);
    output.data.set(image.data);
    context.putImageData(output, 0, 0);
  }

  function canvasToBlob(canvas) {
    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("PNGを作成できませんでした。")), "image/png");
    });
  }

  function imageToBlob(image) {
    const canvas = document.createElement("canvas");
    imageDataToCanvas(image, canvas);
    return canvasToBlob(canvas);
  }

  function downloadBlob(blob, name) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = name;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function selectedStrength() {
    return $("input[name=strength]:checked")?.value || "standard";
  }

  function bucketBits() {
    return { careful: 6, standard: 5, strong: 4 }[selectedStrength()] || 5;
  }

  function activePaletteEntries() {
    return state.palette.map((entry, index) => ({ entry, index })).filter(({ entry }) => entry.enabled);
  }

  function orderedActiveColors() {
    const active = activePaletteEntries();
    const colors = active.map(({ entry }) => entry.rgb);
    const usage = active.map(({ entry }) => entry.usage || 0);
    return engine.paletteOrder(colors, usage, elements.orderInput.value).map((index) => colors[index]);
  }

  function setBusy(busy) {
    state.processing = busy;
    elements.settingsFieldset.disabled = busy || !state.sources.length;
    [elements.fileButton, elements.demoButton, elements.rebuildButton, elements.copyButton, elements.imageExportButton, elements.gplButton, elements.aseButton, elements.palettePngButton]
      .forEach((button) => { button.disabled = busy; });
  }

  function updateCompare() {
    const value = Number(elements.compareInput.value);
    elements.resultCanvas.style.clipPath = `inset(0 ${100 - value}% 0 0)`;
    elements.splitLine.style.left = `${value}%`;
  }

  function renderPreview() {
    const source = state.sources[state.selectedImage];
    const result = state.results[state.selectedImage];
    if (!source || !result) return;
    imageDataToCanvas(source, elements.sourceCanvas);
    imageDataToCanvas(result, elements.resultCanvas);
    elements.canvasStack.style.aspectRatio = `${source.width} / ${source.height}`;
    elements.emptyButton.hidden = true;
    elements.canvasStack.hidden = false;
    elements.compareControl.hidden = false;
    updateCompare();
  }

  function renderStats() {
    if (!state.sourceStats || !state.mapping) return;
    const active = activePaletteEntries().length;
    const changedRatio = state.mapping.mappedPixels ? state.mapping.changedPixels / state.mapping.mappedPixels * 100 : 0;
    elements.imageStat.textContent = `${state.sources.length}枚`;
    elements.sourceColorStat.textContent = state.sourceStats.capped ? "100万色以上" : `${state.sourceStats.count.toLocaleString("ja-JP")}色`;
    elements.paletteStat.textContent = `${active}色`;
    elements.changedStat.textContent = `${changedRatio.toFixed(changedRatio < 1 ? 1 : 0)}%`;
    elements.activeColorCount.textContent = `${active}色`;
    elements.stats.hidden = false;
    elements.imageExportButton.textContent = state.results.length > 1 ? "整理後PNG ZIPを保存" : "整理後PNGを保存";
  }

  function renderSwatches() {
    elements.swatches.replaceChildren();
    const colors = state.palette.map((entry) => entry.rgb);
    const usage = state.palette.map((entry) => entry.usage || 0);
    const totalUsage = Math.max(1, usage.reduce((sum, value) => sum + value, 0));
    const order = engine.paletteOrder(colors, usage, elements.orderInput.value);
    order.forEach((index) => {
      const entry = state.palette[index];
      const article = document.createElement("article");
      article.className = `palette-swatch${entry.enabled ? "" : " is-disabled"}`;
      article.dataset.index = String(index);

      const color = document.createElement("input");
      color.type = "color";
      color.value = engine.toHex(entry.rgb);
      color.setAttribute("aria-label", `${index + 1}色目を変更`);

      const details = document.createElement("div");
      const code = document.createElement("code");
      code.textContent = engine.toHex(entry.rgb).toUpperCase();
      const amount = document.createElement("small");
      amount.textContent = entry.enabled ? `使用率 ${(entry.usage / totalUsage * 100).toFixed(1)}%` : "除外中";
      const label = document.createElement("label");
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.checked = entry.enabled;
      checkbox.setAttribute("aria-label", `${code.textContent}を使う`);
      label.append(checkbox, document.createTextNode("使う"));
      details.append(code, amount, label);
      article.append(color, details);
      elements.swatches.append(article);
    });
  }

  function renderPreviewOptions() {
    elements.previewImageInput.replaceChildren();
    state.sources.forEach((image, index) => {
      const option = document.createElement("option");
      option.value = String(index);
      option.textContent = `${index + 1}. ${image.name}`;
      elements.previewImageInput.append(option);
    });
    elements.previewImageInput.value = String(state.selectedImage);
    elements.previewImageInput.hidden = state.sources.length < 2;
  }

  function applyMapping() {
    const active = activePaletteEntries();
    if (active.length < 2) {
      setStatus("使用する色を2色以上残してください。", true);
      return;
    }
    const mapping = engine.mapImages(state.sources, active.map(({ entry }) => entry.rgb));
    state.palette.forEach((entry) => { entry.usage = 0; });
    mapping.usage.forEach((usage, index) => { active[index].entry.usage = usage; });
    state.mapping = mapping;
    state.results = mapping.images;
    renderPreview();
    renderSwatches();
    renderStats();
    elements.paletteSection.hidden = false;
    elements.exportSection.hidden = false;
    setStatus(`${state.sources.length}枚を共通${active.length}色へ整理しました。色は手動で変更・除外できます。`);
  }

  function scheduleMapping() {
    window.clearTimeout(state.remapTimer);
    setStatus("変更した色を画像へ反映しています…");
    state.remapTimer = window.setTimeout(() => {
      try {
        applyMapping();
      } catch (error) {
        console.error(error);
        setStatus("色の再割り当てに失敗しました。", true);
      }
    }, 90);
  }

  async function rebuildPalette() {
    if (!state.sources.length || state.processing) return;
    setBusy(true);
    setStatus("画像全体から代表色を探しています…");
    await new Promise((resolve) => window.setTimeout(resolve, 20));
    try {
      const extracted = engine.extractPalette(state.sources, {
        colorCount: Number(elements.colorCountInput.value),
        bucketBits: bucketBits(),
        maximumSamples: 500000
      });
      state.palette = extracted.colors.map((rgb) => ({ rgb: rgb.slice(), enabled: true, usage: 0 }));
      applyMapping();
    } catch (error) {
      console.error(error);
      setStatus("パレットを作成できませんでした。画像枚数かサイズを減らしてください。", true);
    } finally {
      setBusy(false);
    }
  }

  async function decodeImage(file) {
    let source = null;
    let close = () => {};
    if (window.createImageBitmap) {
      source = await window.createImageBitmap(file);
      close = () => source.close();
    } else {
      const url = URL.createObjectURL(file);
      source = await new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error("IMAGE DECODE FAILED"));
        image.src = url;
      });
      close = () => URL.revokeObjectURL(url);
    }
    try {
      const width = source.naturalWidth || source.width;
      const height = source.naturalHeight || source.height;
      if (!width || !height || width * height > limits.filePixels) throw new Error("IMAGE SIZE LIMIT");
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      context.drawImage(source, 0, 0);
      const image = context.getImageData(0, 0, width, height);
      return engine.imageResult(new Uint8ClampedArray(image.data), width, height, { name: file.name });
    } finally {
      close();
    }
  }

  async function loadFiles(fileList) {
    const files = [...(fileList || [])].filter((file) => /^image\/(png|jpeg|webp)$/.test(file.type));
    if (!files.length) {
      setStatus("PNG・JPG・WebP画像を選んでください。", true);
      return;
    }
    if (files.length > limits.files) {
      setStatus(`画像は${limits.files}枚まで選べます。`, true);
      return;
    }
    if (files.reduce((sum, file) => sum + file.size, 0) > limits.bytes) {
      setStatus("画像の合計容量は100MB以下にしてください。", true);
      return;
    }
    setBusy(true);
    setStatus(`${files.length}枚を読み込んでいます…`);
    try {
      const sources = [];
      let totalPixels = 0;
      for (let index = 0; index < files.length; index += 1) {
        const image = await decodeImage(files[index]);
        totalPixels += image.width * image.height;
        if (totalPixels > limits.pixels) throw new Error("TOTAL SIZE LIMIT");
        sources.push(image);
        setStatus(`${index + 1} / ${files.length}枚を読み込みました…`);
        await new Promise((resolve) => window.requestAnimationFrame(resolve));
      }
      state.sources = sources;
      state.selectedImage = 0;
      state.sourceStats = engine.countSourceColors(sources, 1_000_000);
      elements.resetButton.disabled = false;
      renderPreviewOptions();
      // Decoding is complete; allow rebuildPalette() to acquire the busy state.
      setBusy(false);
      await rebuildPalette();
    } catch (error) {
      console.error(error);
      const message = error.message === "TOTAL SIZE LIMIT" || error.message === "IMAGE SIZE LIMIT"
        ? "画像が大きすぎます。1枚800万画素・合計1200万画素以内にしてください。"
        : "画像を読み込めませんでした。";
      setStatus(message, true);
    } finally {
      setBusy(false);
      elements.imageInput.value = "";
    }
  }

  function demoImage(name, offset) {
    const width = 320;
    const height = 192;
    const data = new Uint8ClampedArray(width * height * 4);
    let seed = 0x45d9f3b + offset * 997;
    const random = () => {
      seed = Math.imul(seed ^ (seed >>> 16), 0x45d9f3b);
      seed = Math.imul(seed ^ (seed >>> 16), 0x45d9f3b);
      return ((seed ^ (seed >>> 16)) >>> 0) / 4294967296;
    };
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        let base = y < 112 ? [23, 47, 86] : [37, 67, 55];
        if (x > 36 + offset * 9 && x < 152 + offset * 9 && y > 38 && y < 158) base = [207, 121, 63];
        if (x > 59 + offset * 9 && x < 129 + offset * 9 && y > 63 && y < 103) base = [235, 192, 132];
        if ((x - 245) ** 2 + (y - 55) ** 2 < 28 ** 2) base = [235, 199, 92];
        const noise = Math.round((random() - .5) * (y < 112 ? 9 : 7));
        const index = (y * width + x) * 4;
        data[index] = Math.max(0, Math.min(255, base[0] + noise));
        data[index + 1] = Math.max(0, Math.min(255, base[1] + noise));
        data[index + 2] = Math.max(0, Math.min(255, base[2] + noise));
        data[index + 3] = 255;
      }
    }
    return engine.imageResult(data, width, height, { name });
  }

  async function loadDemo() {
    state.sources = [demoImage("ai-character-a.png", 0), demoImage("ai-character-b.png", 1)];
    state.selectedImage = 0;
    state.sourceStats = engine.countSourceColors(state.sources, 1_000_000);
    elements.resetButton.disabled = false;
    renderPreviewOptions();
    await rebuildPalette();
  }

  function resetAll() {
    window.clearTimeout(state.remapTimer);
    Object.assign(state, { sources: [], results: [], palette: [], sourceStats: null, mapping: null, selectedImage: 0, processing: false });
    elements.colorCountInput.value = "16";
    elements.orderInput.value = "usage";
    const standard = $("input[name=strength][value=standard]");
    if (standard) standard.checked = true;
    elements.compareInput.value = "50";
    elements.previewImageInput.replaceChildren();
    elements.previewImageInput.hidden = true;
    elements.emptyButton.hidden = false;
    elements.canvasStack.hidden = true;
    elements.compareControl.hidden = true;
    elements.stats.hidden = true;
    elements.paletteSection.hidden = true;
    elements.exportSection.hidden = true;
    elements.swatches.replaceChildren();
    elements.resetButton.disabled = true;
    elements.settingsFieldset.disabled = true;
    setStatus("画像処理はブラウザ内だけで行います。");
  }

  async function copyPalette() {
    const text = engine.paletteText(orderedActiveColors(), elements.copyFormatInput.value);
    try {
      await navigator.clipboard.writeText(text);
      setStatus(`${elements.copyFormatInput.selectedOptions[0].textContent}形式の色コードをコピーしました。`);
    } catch (error) {
      console.error(error);
      setStatus("色コードをコピーできませんでした。", true);
    }
  }

  function downloadText(text, type, name) {
    downloadBlob(new Blob([text], { type }), name);
  }

  function exportGpl() {
    const base = safeBaseName(state.sources[0]?.name);
    downloadText(engine.paletteGpl(orderedActiveColors(), `${base} Holometer`), "text/plain;charset=utf-8", `${base}-palette.gpl`);
    setStatus("Asepriteなどで使えるGPLパレットを保存しました。");
  }

  function exportAse() {
    const base = safeBaseName(state.sources[0]?.name);
    downloadBlob(new Blob([engine.paletteAse(orderedActiveColors())], { type: "application/octet-stream" }), `${base}-palette.ase`);
    setStatus("Adobe Swatch Exchange形式のASEパレットを保存しました。");
  }

  async function exportPalettePng() {
    const colors = orderedActiveColors();
    const columns = Math.min(8, colors.length);
    const rows = Math.ceil(colors.length / columns);
    const cell = 48;
    const canvas = document.createElement("canvas");
    canvas.width = columns * cell;
    canvas.height = rows * cell;
    const context = canvas.getContext("2d");
    colors.forEach((color, index) => {
      context.fillStyle = engine.toHex(color);
      context.fillRect((index % columns) * cell, Math.floor(index / columns) * cell, cell, cell);
    });
    downloadBlob(await canvasToBlob(canvas), `${safeBaseName(state.sources[0]?.name)}-palette.png`);
    setStatus(`${colors.length}色のパレットPNGを保存しました。`);
  }

  async function exportImages() {
    if (!state.results.length) return;
    try {
      setBusy(true);
      if (state.results.length === 1) {
        downloadBlob(await imageToBlob(state.results[0]), `${safeBaseName(state.sources[0].name)}-palette-${dateStamp()}.png`);
        setStatus("整理後のPNGを保存しました。");
        return;
      }
      if (!window.fflate?.zip) throw new Error("ZIP ENGINE NOT READY");
      const files = {};
      const used = new Set();
      for (let index = 0; index < state.results.length; index += 1) {
        let base = safeBaseName(state.sources[index].name);
        let name = `${base}-palette.png`;
        let serial = 2;
        while (used.has(name.toLowerCase())) name = `${base}-palette-${serial++}.png`;
        used.add(name.toLowerCase());
        files[name] = new Uint8Array(await (await imageToBlob(state.results[index])).arrayBuffer());
      }
      const bytes = await new Promise((resolve, reject) => {
        window.fflate.zip(files, { level: 6 }, (error, data) => error ? reject(error) : resolve(data));
      });
      downloadBlob(new Blob([bytes], { type: "application/zip" }), `holometer-pixel-palette-${dateStamp()}.zip`);
      setStatus(`${state.results.length}枚の整理後PNGをZIPで保存しました。`);
    } catch (error) {
      console.error(error);
      setStatus("整理後画像を保存できませんでした。", true);
    } finally {
      setBusy(false);
    }
  }

  elements.fileButton.addEventListener("click", () => elements.imageInput.click());
  elements.emptyButton.addEventListener("click", () => elements.imageInput.click());
  elements.demoButton.addEventListener("click", loadDemo);
  elements.resetButton.addEventListener("click", resetAll);
  elements.imageInput.addEventListener("change", () => loadFiles(elements.imageInput.files));
  elements.rebuildButton.addEventListener("click", rebuildPalette);
  elements.compareInput.addEventListener("input", updateCompare);
  elements.previewImageInput.addEventListener("change", () => {
    state.selectedImage = Number(elements.previewImageInput.value) || 0;
    renderPreview();
  });
  elements.orderInput.addEventListener("change", renderSwatches);
  elements.copyButton.addEventListener("click", copyPalette);
  elements.gplButton.addEventListener("click", exportGpl);
  elements.aseButton.addEventListener("click", exportAse);
  elements.palettePngButton.addEventListener("click", exportPalettePng);
  elements.imageExportButton.addEventListener("click", exportImages);

  elements.swatches.addEventListener("input", (event) => {
    const article = event.target.closest(".palette-swatch");
    if (!article || event.target.type !== "color") return;
    const index = Number(article.dataset.index);
    const value = event.target.value;
    state.palette[index].rgb = [Number.parseInt(value.slice(1, 3), 16), Number.parseInt(value.slice(3, 5), 16), Number.parseInt(value.slice(5, 7), 16)];
    scheduleMapping();
  });
  elements.swatches.addEventListener("change", (event) => {
    const article = event.target.closest(".palette-swatch");
    if (!article || event.target.type !== "checkbox") return;
    const index = Number(article.dataset.index);
    if (!event.target.checked && activePaletteEntries().length <= 2) {
      event.target.checked = true;
      setStatus("使用する色を2色以上残してください。", true);
      return;
    }
    state.palette[index].enabled = event.target.checked;
    scheduleMapping();
  });

  ["dragenter", "dragover"].forEach((eventName) => elements.stage.addEventListener(eventName, (event) => {
    event.preventDefault();
    elements.stage.classList.add("is-dragging");
  }));
  ["dragleave", "drop"].forEach((eventName) => elements.stage.addEventListener(eventName, (event) => {
    event.preventDefault();
    elements.stage.classList.remove("is-dragging");
  }));
  elements.stage.addEventListener("drop", (event) => loadFiles(event.dataTransfer?.files));

  resetAll();
})();
