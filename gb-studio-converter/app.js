(function () {
  "use strict";

  const engine = window.HolometerGBStudioEngine;
  if (!engine) return;

  const elements = {
    imageInput: document.getElementById("imageInput"),
    fileButton: document.getElementById("fileButton"),
    emptyButton: document.getElementById("emptyButton"),
    changeButton: document.getElementById("changeButton"),
    resetButton: document.getElementById("resetButton"),
    fileSummary: document.getElementById("fileSummary"),
    modeGrid: document.getElementById("modeGrid"),
    backgroundSettings: document.getElementById("backgroundSettings"),
    spriteSettings: document.getElementById("spriteSettings"),
    actorSettings: document.getElementById("actorSettings"),
    backgroundWidth: document.getElementById("backgroundWidth"),
    backgroundHeight: document.getElementById("backgroundHeight"),
    backgroundFit: document.getElementById("backgroundFit"),
    backgroundColor: document.getElementById("backgroundColor"),
    automaticTileFlip: document.getElementById("automaticTileFlip"),
    spriteFrames: document.getElementById("spriteFrames"),
    spriteRemoveBackground: document.getElementById("spriteRemoveBackground"),
    actorRemoveBackground: document.getElementById("actorRemoveBackground"),
    routeLabel: document.getElementById("routeLabel"),
    routePath: document.getElementById("routePath"),
    previewStage: document.getElementById("previewStage"),
    canvasWrap: document.getElementById("canvasWrap"),
    outputCanvas: document.getElementById("outputCanvas"),
    sourceCanvas: document.getElementById("sourceCanvas"),
    compareRange: document.getElementById("compareRange"),
    compareLine: document.getElementById("compareLine"),
    outputMeta: document.getElementById("outputMeta"),
    downloadButton: document.getElementById("downloadButton"),
    paletteButton: document.getElementById("paletteButton"),
    statusMessage: document.getElementById("statusMessage"),
    resultStats: document.getElementById("resultStats"),
    sizeStat: document.getElementById("sizeStat"),
    colorStat: document.getElementById("colorStat"),
    itemStat: document.getElementById("itemStat"),
    optimizedStat: document.getElementById("optimizedStat"),
    diagnosisPanel: document.getElementById("diagnosisPanel"),
    diagnosisList: document.getElementById("diagnosisList"),
    diagnosisSummary: document.getElementById("diagnosisSummary")
  };
  const outputContext = elements.outputCanvas.getContext("2d", { alpha: true });
  const sourceContext = elements.sourceCanvas.getContext("2d", { alpha: true });
  const previewScratchCanvas = document.createElement("canvas");
  const previewScratchContext = previewScratchCanvas.getContext("2d", { alpha: true });
  const previewButtons = [...document.querySelectorAll("[data-preview]")];
  const modeButtons = [...elements.modeGrid.querySelectorAll("[data-mode]")];
  const statLabels = [...elements.resultStats.querySelectorAll("span")];
  let sources = [];
  let result = null;
  let mode = "background";
  let previewMode = "after";
  let renderTimer = 0;
  let renderSequence = 0;
  const MAX_FILE_BYTES = 20 * 1024 * 1024;
  const MAX_PIXELS_PER_IMAGE = 24_000_000;
  const MAX_TOTAL_PIXELS = 48_000_000;

  function parseHex(value) {
    const normalized = String(value || "").replace(/^#/, "");
    if (!/^[0-9a-f]{6}$/i.test(normalized)) return [224, 248, 207];
    return [0, 2, 4].map((offset) => Number.parseInt(normalized.slice(offset, offset + 2), 16));
  }

  function setStatus(message, error) {
    elements.statusMessage.textContent = message || "";
    elements.statusMessage.classList.toggle("is-error", Boolean(error));
  }

  function putPixels(context, canvas, image) {
    canvas.width = image.width;
    canvas.height = image.height;
    const data = context.createImageData(image.width, image.height);
    data.data.set(image.data);
    context.putImageData(data, 0, 0);
  }

  function loadPreviewScratch(image) {
    putPixels(previewScratchContext, previewScratchCanvas, image);
  }

  function drawContainedSource(context, image, sourceRect, targetRect) {
    loadPreviewScratch(image);
    const sourceWidth = sourceRect.width;
    const sourceHeight = sourceRect.height;
    const scale = Math.min(targetRect.width / sourceWidth, targetRect.height / sourceHeight);
    const width = sourceWidth * scale;
    const height = sourceHeight * scale;
    const x = targetRect.x + (targetRect.width - width) / 2;
    const y = targetRect.y + (targetRect.height - height) / 2;
    context.drawImage(
      previewScratchCanvas,
      sourceRect.x,
      sourceRect.y,
      sourceWidth,
      sourceHeight,
      x,
      y,
      width,
      height
    );
  }

  function originalFrameSources(frameCount) {
    if (sources.length === 1 && frameCount > 1 && sources[0].width / frameCount >= sources[0].height * 0.72) {
      return Array.from({ length: frameCount }, (_, index) => {
        const startX = Math.round(index * sources[0].width / frameCount);
        const endX = Math.round((index + 1) * sources[0].width / frameCount);
        return {
          image: sources[0],
          rect: { x: startX, y: 0, width: Math.max(1, endX - startX), height: sources[0].height }
        };
      });
    }
    return Array.from({ length: frameCount }, (_, index) => {
      const image = sources[Math.min(index, sources.length - 1)];
      return { image, rect: { x: 0, y: 0, width: image.width, height: image.height } };
    });
  }

  function drawOriginalPreview(converted) {
    const canvas = elements.sourceCanvas;
    canvas.width = converted.width;
    canvas.height = converted.height;
    sourceContext.clearRect(0, 0, canvas.width, canvas.height);
    sourceContext.imageSmoothingEnabled = true;
    sourceContext.imageSmoothingQuality = "high";

    if (mode === "background") {
      const image = sources[0];
      loadPreviewScratch(image);
      const fit = elements.backgroundFit.value === "contain" ? "contain" : "cover";
      const scale = fit === "contain"
        ? Math.min(canvas.width / image.width, canvas.height / image.height)
        : Math.max(canvas.width / image.width, canvas.height / image.height);
      const width = image.width * scale;
      const height = image.height * scale;
      sourceContext.drawImage(previewScratchCanvas, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
      return;
    }

    const frames = originalFrameSources(converted.frameCount);
    frames.forEach((frame, index) => {
      drawContainedSource(sourceContext, frame.image, frame.rect, { x: index * 16, y: 0, width: 16, height: 16 });
    });
  }

  function visualScale(width, height) {
    if (height <= 16) return Math.max(1, Math.min(18, Math.floor(620 / width), Math.floor(250 / height)));
    if (width <= 256 && height <= 256) return Math.max(1, Math.min(4, Math.floor(600 / width), Math.floor(520 / height)));
    return 1;
  }

  function updateCompareGeometry() {
    if (!result || previewMode !== "split") return;
    const percent = Number(elements.compareRange.value);
    elements.sourceCanvas.style.clipPath = `inset(0 ${100 - percent}% 0 0)`;
    const canvasRect = elements.outputCanvas.getBoundingClientRect();
    const wrapRect = elements.canvasWrap.getBoundingClientRect();
    if (!canvasRect.width || !wrapRect.width) return;
    const left = canvasRect.left - wrapRect.left;
    const top = canvasRect.top - wrapRect.top;
    const divider = left + canvasRect.width * percent / 100;
    Object.assign(elements.compareLine.style, {
      left: `${divider}px`,
      top: `${top}px`,
      bottom: "auto",
      height: `${canvasRect.height}px`
    });
    Object.assign(elements.compareRange.style, {
      left: `${left}px`,
      top: `${top}px`,
      right: "auto",
      bottom: "auto",
      width: `${canvasRect.width}px`,
      height: `${canvasRect.height}px`
    });
  }

  function showPreview(converted) {
    putPixels(outputContext, elements.outputCanvas, converted);
    drawOriginalPreview(converted);
    const scale = visualScale(converted.width, converted.height);
    const cssWidth = converted.width * scale;
    const cssHeight = converted.height * scale;
    for (const canvas of [elements.outputCanvas, elements.sourceCanvas]) {
      canvas.style.width = `${cssWidth}px`;
      canvas.style.height = `${cssHeight}px`;
    }
    elements.canvasWrap.hidden = false;
    elements.emptyButton.hidden = true;
    elements.canvasWrap.dataset.preview = previewMode;
    requestAnimationFrame(updateCompareGeometry);
  }

  function normalizeEight(value, minimum) {
    return Math.min(2040, Math.max(minimum, Math.round(Number(value || minimum) / 8) * 8));
  }

  function selectedValue(name) {
    return document.querySelector(`input[name="${name}"]:checked`)?.value || "";
  }

  function backgroundResult() {
    const width = normalizeEight(elements.backgroundWidth.value, 160);
    const height = normalizeEight(elements.backgroundHeight.value, 144);
    elements.backgroundWidth.value = String(width);
    elements.backgroundHeight.value = String(height);
    const prepared = engine.resizeRgba(sources[0], width, height, {
      fit: elements.backgroundFit.value,
      background: parseHex(elements.backgroundColor.value)
    });
    const converted = engine.convertBackground(prepared, {
      paletteMode: selectedValue("paletteMode"),
      memoryMode: selectedValue("memoryMode"),
      automaticTileFlip: elements.automaticTileFlip.checked
    });
    converted.source = prepared;
    return converted;
  }

  function spriteResult() {
    const frameCount = Math.min(25, Math.max(1, Math.round(Number(elements.spriteFrames.value) || 1)));
    elements.spriteFrames.value = String(frameCount);
    return engine.composeSpriteSheet(sources, {
      frameCount,
      removeBackground: elements.spriteRemoveBackground.checked
    });
  }

  function actorResult() {
    return engine.composeActor(sources, {
      animated: selectedValue("actorType") === "animated",
      removeBackground: elements.actorRemoveBackground.checked
    });
  }

  function validationRows(validation) {
    return validation.checks.map((check) => {
      const item = document.createElement("li");
      item.classList.toggle("is-ok", check.ok);
      const label = document.createElement("span");
      label.textContent = check.label;
      const value = document.createElement("span");
      value.textContent = check.value;
      item.append(label, value);
      return item;
    });
  }

  function updateResultDetails() {
    const validation = result.validation;
    const colors = engine.countColors(result);
    elements.outputMeta.textContent = `${mode === "background" ? "BACKGROUND" : mode === "sprite" ? "SPRITE" : "ACTOR"} / ${result.width} × ${result.height}px`;
    elements.sizeStat.textContent = `${result.width}×${result.height}px`;
    elements.colorStat.textContent = `${colors}色`;
    if (mode === "background") {
      const tiles = validation.tiles;
      statLabels[2].textContent = "8×8タイル";
      statLabels[3].textContent = validation.tileCountMode === "all-flips" ? "H/V反転込み" : "判定対象";
      elements.itemStat.textContent = `${tiles.unique} / ${tiles.total}枚`;
      elements.optimizedStat.textContent = `${validation.effectiveTileCount} / ${validation.tileLimit}枚`;
    } else {
      statLabels[2].textContent = "フレーム";
      statLabels[3].textContent = "並び";
      elements.itemStat.textContent = `${result.frameCount}枚`;
      elements.optimizedStat.textContent = mode === "actor" ? (result.actorType === "animated" ? "前2・上2・右2" : "前・上・右") : "16px横並び";
    }
    elements.resultStats.hidden = false;
    elements.diagnosisPanel.hidden = false;
    elements.diagnosisList.replaceChildren(...validationRows(validation));
    elements.diagnosisSummary.textContent = validation.ok
      ? "規格内です。Asepriteで手直ししても、使用色とサイズを維持してください。"
      : "規格外の項目があります。赤い項目を調整してから保存してください。";
    elements.diagnosisSummary.classList.toggle("is-ok", validation.ok);
    if (result.repeated) {
      setStatus("不足フレームは最後の画像を複製しています。Asepriteで差分を手直ししてください。", false);
    } else if (result.splitStrip) {
      setStatus("横長画像を指定フレーム数で分割しました。", false);
    } else {
      setStatus(validation.ok ? "変換と規格診断が完了しました。" : "変換しました。規格外の項目を確認してください。", false);
    }
    elements.downloadButton.disabled = false;
    elements.paletteButton.disabled = false;
  }

  function renderNow() {
    window.clearTimeout(renderTimer);
    if (!sources.length) return;
    const sequence = ++renderSequence;
    setStatus("ブラウザ内で変換しています…", false);
    try {
      const converted = mode === "background" ? backgroundResult() : mode === "sprite" ? spriteResult() : actorResult();
      if (sequence !== renderSequence) return;
      result = converted;
      showPreview(result);
      updateResultDetails();
    } catch (error) {
      console.error(error);
      result = null;
      elements.downloadButton.disabled = true;
      elements.paletteButton.disabled = true;
      setStatus(error && error.message ? error.message : "変換できませんでした。", true);
    }
  }

  function scheduleRender(delay) {
    window.clearTimeout(renderTimer);
    renderTimer = window.setTimeout(renderNow, Number.isFinite(delay) ? delay : 60);
  }

  async function decodeWithImage(file) {
    const url = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.decoding = "async";
      image.src = url;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      if (canvas.width * canvas.height > MAX_PIXELS_PER_IMAGE) throw new Error("画像は1枚2400万画素までです。");
      const context = canvas.getContext("2d", { willReadFrequently: true });
      context.drawImage(image, 0, 0);
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
      return { data: new Uint8ClampedArray(pixels.data), width: canvas.width, height: canvas.height, name: file.name };
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async function decodeFile(file) {
    if (typeof createImageBitmap !== "function") return decodeWithImage(file);
    const bitmap = await createImageBitmap(file);
    try {
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      if (canvas.width * canvas.height > MAX_PIXELS_PER_IMAGE) throw new Error("画像は1枚2400万画素までです。");
      const context = canvas.getContext("2d", { willReadFrequently: true });
      context.drawImage(bitmap, 0, 0);
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
      return { data: new Uint8ClampedArray(pixels.data), width: canvas.width, height: canvas.height, name: file.name };
    } finally {
      bitmap.close();
    }
  }

  async function loadFiles(fileList) {
    const files = [...fileList].filter((file) => /^image\/(png|jpeg|webp)$/i.test(file.type)).slice(0, 25);
    if (!files.length) {
      setStatus("PNG・JPG・WebP画像を選んでください。", true);
      return;
    }
    if (files.some((file) => file.size > MAX_FILE_BYTES)) {
      setStatus("画像は1枚20MBまでです。", true);
      return;
    }
    setStatus(`${files.length}枚を読み込んでいます…`, false);
    try {
      const decoded = [];
      let totalPixels = 0;
      for (const file of files) {
        const image = await decodeFile(file);
        totalPixels += image.width * image.height;
        if (totalPixels > MAX_TOTAL_PIXELS) throw new Error("選択した画像の合計は4800万画素までです。");
        decoded.push(image);
      }
      sources = decoded;
      elements.fileSummary.textContent = files.length === 1
        ? `${files[0].name} / ${decoded[0].width} × ${decoded[0].height}px`
        : `${files.length}枚を選択 / 選択順にフレーム化`;
      if (mode === "sprite") elements.spriteFrames.value = String(Math.min(25, files.length));
      elements.resetButton.disabled = false;
      scheduleRender(0);
    } catch (error) {
      console.error(error);
      setStatus(error && error.message ? error.message : "画像を読み込めませんでした。別の画像でお試しください。", true);
    } finally {
      elements.imageInput.value = "";
    }
  }

  function setMode(nextMode) {
    mode = nextMode;
    for (const button of modeButtons) button.setAttribute("aria-pressed", String(button.dataset.mode === mode));
    elements.backgroundSettings.hidden = mode !== "background";
    elements.spriteSettings.hidden = mode !== "sprite";
    elements.actorSettings.hidden = mode !== "actor";
    if (mode === "background") {
      elements.routeLabel.textContent = "背景PNG";
      elements.routePath.textContent = "assets/backgrounds/";
    } else {
      elements.routeLabel.textContent = mode === "actor" ? "Actor PNG" : "スプライトPNG";
      elements.routePath.textContent = "assets/sprites/";
    }
    if (mode === "sprite" && sources.length > 1) elements.spriteFrames.value = String(Math.min(25, sources.length));
    if (sources.length) scheduleRender(0);
  }

  function reset() {
    sources = [];
    result = null;
    renderSequence += 1;
    elements.outputCanvas.width = 1;
    elements.outputCanvas.height = 1;
    elements.sourceCanvas.width = 1;
    elements.sourceCanvas.height = 1;
    elements.canvasWrap.hidden = true;
    elements.emptyButton.hidden = false;
    elements.resultStats.hidden = true;
    elements.diagnosisPanel.hidden = true;
    elements.downloadButton.disabled = true;
    elements.paletteButton.disabled = true;
    elements.resetButton.disabled = true;
    elements.fileSummary.textContent = "背景は1枚、スプライトは最大25枚";
    elements.outputMeta.textContent = "画像を選んでください";
    elements.backgroundWidth.value = "160";
    elements.backgroundHeight.value = "144";
    elements.backgroundFit.value = "cover";
    elements.backgroundColor.value = "#e0f8cf";
    elements.spriteFrames.value = "1";
    elements.spriteRemoveBackground.checked = true;
    elements.actorRemoveBackground.checked = true;
    document.querySelector('input[name="paletteMode"][value="manual"]').checked = true;
    document.querySelector('input[name="memoryMode"][value="mono"]').checked = true;
    elements.automaticTileFlip.checked = false;
    elements.automaticTileFlip.disabled = true;
    document.querySelector('input[name="actorType"][value="static"]').checked = true;
    setMode("background");
    setStatus("", false);
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function pngFilename() {
    if (mode === "background") return `gb-background-${result.width}x${result.height}.png`;
    if (mode === "actor") return `gb-actor-${result.frameCount}frames.png`;
    return `gb-sprite-${result.frameCount}frames.png`;
  }

  function flattenPalettes() {
    const colors = [];
    for (const palette of result.palettes || []) for (const color of palette) colors.push(color);
    return colors;
  }

  elements.fileButton.addEventListener("click", () => elements.imageInput.click());
  elements.emptyButton.addEventListener("click", () => elements.imageInput.click());
  elements.changeButton.addEventListener("click", () => elements.imageInput.click());
  elements.imageInput.addEventListener("change", () => loadFiles(elements.imageInput.files));
  elements.resetButton.addEventListener("click", reset);
  elements.modeGrid.addEventListener("click", (event) => {
    const button = event.target.closest("[data-mode]");
    if (button) setMode(button.dataset.mode);
  });
  elements.compareRange.addEventListener("input", updateCompareGeometry);
  previewButtons.forEach((button) => button.addEventListener("click", () => {
    previewMode = button.dataset.preview;
    previewButtons.forEach((candidate) => candidate.setAttribute("aria-pressed", String(candidate === button)));
    elements.canvasWrap.dataset.preview = previewMode;
    if (previewMode === "split") requestAnimationFrame(updateCompareGeometry);
  }));

  for (const input of document.querySelectorAll(".bridge-settings input, .bridge-settings select")) {
    if (input === elements.imageInput) continue;
    input.addEventListener("change", () => {
      if (input.name === "memoryMode") {
        const colorOnly = selectedValue("memoryMode") === "color";
        elements.automaticTileFlip.disabled = !colorOnly;
        if (!colorOnly) elements.automaticTileFlip.checked = false;
      }
      if (sources.length) scheduleRender(0);
    });
  }

  elements.downloadButton.addEventListener("click", () => {
    if (!result) return;
    elements.outputCanvas.toBlob((blob) => {
      if (!blob) { setStatus("PNGを作成できませんでした。", true); return; }
      downloadBlob(blob, pngFilename());
      setStatus("GB Studio用PNGを保存しました。", false);
    }, "image/png");
  });

  elements.paletteButton.addEventListener("click", () => {
    if (!result) return;
    const text = engine.paletteGpl(flattenPalettes(), mode === "background" ? "Holometer GB Background" : "Holometer GB Sprite");
    downloadBlob(new Blob([text], { type: "text/plain;charset=utf-8" }), `gb-${mode}-palette.gpl`);
    setStatus("Asepriteで読み込めるGPLパレットを保存しました。", false);
  });

  elements.previewStage.addEventListener("dragover", (event) => {
    event.preventDefault();
    elements.previewStage.classList.add("is-dragging");
  });
  elements.previewStage.addEventListener("dragleave", () => elements.previewStage.classList.remove("is-dragging"));
  elements.previewStage.addEventListener("drop", (event) => {
    event.preventDefault();
    elements.previewStage.classList.remove("is-dragging");
    if (event.dataTransfer.files.length) loadFiles(event.dataTransfer.files);
  });
  window.addEventListener("resize", updateCompareGeometry, { passive: true });

  reset();
})();
