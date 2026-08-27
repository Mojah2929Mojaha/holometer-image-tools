(function () {
  "use strict";

  const engine = window.HolometerSpriteSheetEngine;
  if (!engine) return;

  const $ = (selector, root) => (root || document).querySelector(selector);
  const $$ = (selector, root) => [...(root || document).querySelectorAll(selector)];
  const elements = {
    imageInput: $("#imageInput"),
    fileButton: $("#fileButton"),
    emptyButton: $("#emptyButton"),
    changeButton: $("#changeButton"),
    demoButtons: [$("#demoButton"), $("#sampleButton")],
    resetButton: $("#resetButton"),
    detectButton: $("#detectButton"),
    stage: $("#stage"),
    sourceCanvas: $("#sourceCanvas"),
    resultCanvas: $("#resultCanvas"),
    animationCanvas: $("#animationCanvas"),
    sourceMeta: $("#sourceMeta"),
    status: $("#status"),
    stats: $("#stats"),
    frameStat: $("#frameStat"),
    sizeStat: $("#sizeStat"),
    colorStat: $("#colorStat"),
    baselineStat: $("#baselineStat"),
    removedStat: $("#removedStat"),
    warningStat: $("#warningStat"),
    columnsInput: $("#columnsInput"),
    rowsInput: $("#rowsInput"),
    offsetXInput: $("#offsetXInput"),
    offsetYInput: $("#offsetYInput"),
    gapXInput: $("#gapXInput"),
    gapYInput: $("#gapYInput"),
    gridStatus: $("#gridStatus"),
    correctionSettings: $("#correctionSettings"),
    previewSettings: $("#previewSettings"),
    backgroundInput: $("#backgroundInput"),
    toleranceInput: $("#toleranceInput"),
    toleranceOutput: $("#toleranceOutput"),
    sizingInput: $("#sizingInput"),
    paddingInput: $("#paddingInput"),
    paletteInput: $("#paletteInput"),
    fpsInput: $("#fpsInput"),
    exportColumnsInput: $("#exportColumnsInput"),
    framesSection: $("#framesSection"),
    frameList: $("#frameList"),
    frameCount: $("#frameCount"),
    exportSection: $("#exportSection"),
    exportSummary: $("#exportSummary"),
    movieBackgroundInput: $("#movieBackgroundInput"),
    sheetButton: $("#sheetButton"),
    zipButton: $("#zipButton"),
    gifButton: $("#gifButton"),
    mp4Button: $("#mp4Button"),
    exportProgress: $("#exportProgress"),
    exportProgressLabel: $("#exportProgressLabel")
  };

  const state = {
    source: null,
    sourceName: "",
    suggestion: null,
    grid: null,
    frames: [],
    frameOrder: [],
    activeFrames: [],
    sheet: null,
    analysis: null,
    report: null,
    view: "result",
    animationIndex: 0,
    animationTimer: 0,
    processTimer: 0,
    processing: false,
    exporting: false
  };

  const limits = {
    bytes: 20 * 1024 * 1024,
    pixels: 24_000_000,
    videoEdge: 2048,
    videoTotalPixels: 200_000_000
  };

  function clampInteger(value, minimum, maximum, fallback) {
    const numeric = Math.round(Number(value));
    return Number.isFinite(numeric) ? Math.min(maximum, Math.max(minimum, numeric)) : fallback;
  }

  function setStatus(message, tone) {
    elements.status.textContent = message;
    elements.status.classList.toggle("is-error", tone === "error");
    elements.status.classList.toggle("is-warning", tone === "warning");
  }

  function imageDataToCanvas(image, canvas) {
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext("2d", { alpha: true });
    context.imageSmoothingEnabled = false;
    const output = context.createImageData(image.width, image.height);
    output.data.set(image.data);
    context.putImageData(output, 0, 0);
    return context;
  }

  function canvasToBlob(canvas) {
    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("PNGを作成できませんでした。")), "image/png");
    });
  }

  function downloadBlob(blob, name) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = name;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function setExportBusy(busy) {
    state.exporting = busy;
    const disabled = busy || !state.activeFrames.length;
    [elements.sheetButton, elements.zipButton, elements.gifButton, elements.mp4Button]
      .forEach((button) => { button.disabled = disabled; });
  }

  function setExportProgress(detail, progress) {
    elements.exportProgress.hidden = false;
    elements.exportProgressLabel.hidden = false;
    elements.exportProgressLabel.textContent = detail || "書き出しています…";
    if (progress === null || !Number.isFinite(progress)) {
      elements.exportProgress.removeAttribute("value");
    } else {
      elements.exportProgress.value = Math.max(0, Math.min(1, progress));
    }
  }

  function clearExportProgress() {
    elements.exportProgress.hidden = true;
    elements.exportProgress.value = 0;
    elements.exportProgressLabel.hidden = true;
    elements.exportProgressLabel.textContent = "";
  }

  function safeBaseName(name) {
    const base = String(name || "sprite-sheet").replace(/\.[^.]+$/, "");
    return base.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-").replace(/\s+/g, "-").slice(0, 80) || "sprite-sheet";
  }

  function todayStamp() {
    const date = new Date();
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  }

  function readGrid() {
    return {
      columns: clampInteger(elements.columnsInput.value, 1, 16, 1),
      rows: clampInteger(elements.rowsInput.value, 1, 16, 1),
      offsetX: clampInteger(elements.offsetXInput.value, 0, 999, 0),
      offsetY: clampInteger(elements.offsetYInput.value, 0, 999, 0),
      gapX: clampInteger(elements.gapXInput.value, 0, 999, 0),
      gapY: clampInteger(elements.gapYInput.value, 0, 999, 0)
    };
  }

  function writeGrid(grid) {
    elements.columnsInput.value = grid.columns;
    elements.rowsInput.value = grid.rows;
    elements.offsetXInput.value = grid.offsetX || 0;
    elements.offsetYInput.value = grid.offsetY || 0;
    elements.gapXInput.value = grid.gapX || 0;
    elements.gapYInput.value = grid.gapY || 0;
  }

  function selectedAlignment() {
    return $("input[name=alignment]:checked")?.value || "feet";
  }

  function selectedPalette() {
    const value = elements.paletteInput.value;
    return value === "keep" ? null : clampInteger(value, 2, 256, 32);
  }

  function selectedExportColumns(frameCount) {
    if (elements.exportColumnsInput.value !== "auto") {
      return Math.min(frameCount, clampInteger(elements.exportColumnsInput.value, 1, 16, 1));
    }
    if (state.grid && state.grid.columns <= frameCount) return state.grid.columns;
    return Math.ceil(Math.sqrt(frameCount));
  }

  function renderSource() {
    if (!state.source || !state.grid) return;
    const context = imageDataToCanvas(state.source, elements.sourceCanvas);
    const scale = Math.max(state.source.width, state.source.height) / 620;
    context.save();
    context.lineWidth = Math.max(1, Math.round(scale * 2));
    context.strokeStyle = "#0146ea";
    context.font = `900 ${Math.max(10, Math.round(scale * 14))}px ui-monospace, monospace`;
    context.textBaseline = "top";
    state.grid.cells.forEach((cell) => {
      context.strokeRect(cell.x + 0.5, cell.y + 0.5, Math.max(0, cell.width - 1), Math.max(0, cell.height - 1));
      const label = String(cell.index + 1).padStart(2, "0");
      const width = context.measureText(label).width + Math.max(7, scale * 8);
      const height = Math.max(16, scale * 19);
      context.fillStyle = "rgba(1, 70, 234, .92)";
      context.fillRect(cell.x + 2, cell.y + 2, width, height);
      context.fillStyle = "#fff";
      context.fillText(label, cell.x + Math.max(5, scale * 4), cell.y + Math.max(4, scale * 3));
    });
    context.restore();
  }

  function activeFrameEntries() {
    return state.frameOrder
      .filter((item) => item.included)
      .map((item) => ({ frame: state.frames[item.sourceIndex], sourceIndex: item.sourceIndex }))
      .filter((item) => item.frame);
  }

  function composeCurrentSheet() {
    const entries = activeFrameEntries();
    state.activeFrames = entries.map((entry) => entry.frame);
    if (!state.activeFrames.length) return;
    state.sheet = engine.composeSheet(state.activeFrames, selectedExportColumns(state.activeFrames.length));
    imageDataToCanvas(state.sheet, elements.resultCanvas);
    renderAnimationFrame(true);
    updateExportSummary();
  }

  function renderAnimationFrame(force) {
    if (!state.activeFrames.length) return;
    if (force) state.animationIndex = Math.min(state.animationIndex, state.activeFrames.length - 1);
    const frame = state.activeFrames[state.animationIndex % state.activeFrames.length];
    imageDataToCanvas(frame, elements.animationCanvas);
  }

  function stopAnimation() {
    if (state.animationTimer) window.clearInterval(state.animationTimer);
    state.animationTimer = 0;
  }

  function startAnimation() {
    stopAnimation();
    if (state.view !== "animation" || state.activeFrames.length < 2) return;
    const delay = Math.round(1000 / clampInteger(elements.fpsInput.value, 1, 30, 6));
    state.animationTimer = window.setInterval(() => {
      state.animationIndex = (state.animationIndex + 1) % state.activeFrames.length;
      renderAnimationFrame(false);
    }, delay);
  }

  function setView(view) {
    state.view = ["source", "result", "animation"].includes(view) ? view : "result";
    const map = {
      source: elements.sourceCanvas,
      result: elements.resultCanvas,
      animation: elements.animationCanvas
    };
    Object.entries(map).forEach(([name, canvas]) => {
      canvas.hidden = !state.source || name !== state.view;
    });
    elements.emptyButton.hidden = Boolean(state.source);
    $$("[data-view]").forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.view === state.view)));
    if (state.view === "animation") startAnimation();
    else stopAnimation();
  }

  function gridConfidenceText(suggestion) {
    if (!suggestion) return "列数と行数を手動で指定してください。";
    if (suggestion.confidence === "sample") return "サンプルは4列 × 2行です。青い分割線を確認できます。";
    const label = suggestion.confidence === "high" ? "確度高め" : suggestion.confidence === "medium" ? "要確認" : "確度低め";
    return `自動提案 ${suggestion.columns}列 × ${suggestion.rows}行（${label}）。青い分割線がずれる場合は手動で直してください。`;
  }

  function updateStats() {
    if (!state.analysis || !state.report) return;
    const emptyFrames = state.analysis.bounds.filter((bounds) => bounds.empty).length;
    let warningItems = emptyFrames;
    if (state.analysis.semiTransparentPixels > 0) warningItems += 1;
    if (state.analysis.isolatedPixels > Math.max(8, state.analysis.frameCount * 2)) warningItems += 1;
    elements.frameStat.textContent = `${state.activeFrames.length} / ${state.frames.length}`;
    elements.sizeStat.textContent = `${state.analysis.width} × ${state.analysis.height}px`;
    elements.colorStat.textContent = `${state.analysis.colors}色`;
    elements.baselineStat.textContent = `${state.analysis.baselineDelta}px`;
    elements.removedStat.textContent = state.report.removedPixels.toLocaleString("ja-JP");
    elements.warningStat.textContent = warningItems ? `${warningItems}項目` : "なし";
    elements.stats.hidden = false;
  }

  function updateExportSummary() {
    if (!state.sheet || !state.activeFrames.length) return;
    elements.exportSummary.textContent = `${state.activeFrames.length}コマ / 1コマ ${state.sheet.frameWidth} × ${state.sheet.frameHeight}px / シート ${state.sheet.width} × ${state.sheet.height}px`;
  }

  function renderFrameList() {
    elements.frameList.replaceChildren();
    state.frameOrder.forEach((item, position) => {
      const frame = state.frames[item.sourceIndex];
      const article = document.createElement("article");
      article.className = `sprite-frame-card${item.included ? "" : " is-excluded"}`;
      article.dataset.position = String(position);

      const figure = document.createElement("figure");
      const canvas = document.createElement("canvas");
      canvas.setAttribute("aria-label", `元の${item.sourceIndex + 1}コマ目`);
      imageDataToCanvas(frame, canvas);
      figure.append(canvas);

      const header = document.createElement("header");
      const order = document.createElement("b");
      order.textContent = `#${String(position + 1).padStart(2, "0")}`;
      const source = document.createElement("span");
      source.textContent = `元 ${item.sourceIndex + 1}`;
      header.append(order, source);

      const controls = document.createElement("div");
      controls.className = "sprite-frame-controls";
      const left = document.createElement("button");
      left.type = "button";
      left.dataset.action = "left";
      left.setAttribute("aria-label", `${position + 1}番目のコマを左へ`);
      left.textContent = "←";
      left.disabled = position === 0;
      const toggle = document.createElement("button");
      toggle.type = "button";
      toggle.dataset.action = "toggle";
      toggle.setAttribute("aria-label", item.included ? `${position + 1}番目のコマを外す` : `${position + 1}番目のコマを使う`);
      toggle.textContent = item.included ? "使う" : "外す";
      const right = document.createElement("button");
      right.type = "button";
      right.dataset.action = "right";
      right.setAttribute("aria-label", `${position + 1}番目のコマを右へ`);
      right.textContent = "→";
      right.disabled = position === state.frameOrder.length - 1;
      controls.append(left, toggle, right);

      article.append(figure, header, controls);
      elements.frameList.append(article);
    });
    const included = state.frameOrder.filter((item) => item.included).length;
    elements.frameCount.textContent = `${included} / ${state.frameOrder.length}コマ`;
  }

  function processNow() {
    if (!state.source || state.processing) return;
    state.processing = true;
    try {
      const split = engine.splitFrames(state.source, readGrid());
      state.grid = split.grid;
      writeGrid(state.grid);
      const frameCountChanged = state.frameOrder.length !== split.frames.length;
      if (frameCountChanged) {
        state.frameOrder = split.frames.map((_, index) => ({ sourceIndex: index, included: true }));
      }
      state.report = engine.normalizeFrames(split.frames, {
        backgroundMode: elements.backgroundInput.checked ? "auto" : "keep",
        tolerance: Number(elements.toleranceInput.value),
        sizing: elements.sizingInput.value,
        padding: Number(elements.paddingInput.value),
        alignment: selectedAlignment(),
        paletteCount: selectedPalette()
      });
      state.frames = state.report.frames;
      state.analysis = engine.analyzeFrames(state.frames);
      renderSource();
      renderFrameList();
      composeCurrentSheet();
      updateStats();
      elements.framesSection.hidden = false;
      elements.exportSection.hidden = false;
      setExportBusy(false);
      setView(state.view);
      setStatus(`${state.frames.length}コマを分割し、${state.report.alignment === "feet" ? "足元" : state.report.alignment === "head" ? "頭頂" : state.report.alignment === "center" ? "中央" : "元位置"}を基準に揃えました。`);
    } catch (error) {
      console.error(error);
      setStatus(error instanceof Error ? error.message : "補正処理に失敗しました。", "error");
    } finally {
      state.processing = false;
    }
  }

  function scheduleProcess() {
    if (!state.source) return;
    window.clearTimeout(state.processTimer);
    setStatus("設定を反映しています…");
    state.processTimer = window.setTimeout(processNow, 110);
  }

  function enableWorkspace(enabled) {
    elements.changeButton.disabled = !enabled;
    elements.resetButton.disabled = !enabled;
    elements.detectButton.disabled = !enabled;
    elements.correctionSettings.disabled = !enabled;
    elements.previewSettings.disabled = !enabled;
  }

  async function decodeFile(file) {
    if (!file || !file.type.match(/^image\/(png|jpeg|webp)$/)) throw new Error("PNG・JPG・WebP画像を選んでください。");
    if (file.size > limits.bytes) throw new Error("画像は20MB以下にしてください。");
    let bitmap;
    try {
      bitmap = await createImageBitmap(file);
    } catch (_error) {
      const url = URL.createObjectURL(file);
      try {
        bitmap = await new Promise((resolve, reject) => {
          const image = new Image();
          image.onload = () => resolve(image);
          image.onerror = () => reject(new Error("画像を読み込めませんでした。"));
          image.src = url;
        });
      } finally {
        URL.revokeObjectURL(url);
      }
    }
    const width = bitmap.width || bitmap.naturalWidth;
    const height = bitmap.height || bitmap.naturalHeight;
    if (!width || !height || width * height > limits.pixels) {
      if (bitmap.close) bitmap.close();
      throw new Error("画像は2400万画素以下にしてください。");
    }
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    context.imageSmoothingEnabled = false;
    context.drawImage(bitmap, 0, 0);
    if (bitmap.close) bitmap.close();
    const data = context.getImageData(0, 0, width, height);
    return engine.imageResult(new Uint8ClampedArray(data.data), width, height);
  }

  function makeDemoImage() {
    const width = 256;
    const height = 128;
    const cell = 64;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    context.imageSmoothingEnabled = false;
    context.fillStyle = "#e9eef3";
    context.fillRect(0, 0, width, height);
    const shifts = [[-3, 1], [0, -2], [3, 2], [1, 0], [-2, -1], [2, 3], [0, 1], [3, -2]];
    const legs = [[-1, 1], [0, 0], [1, -1], [0, 0], [1, -1], [0, 0], [-1, 1], [0, 0]];
    for (let index = 0; index < 8; index += 1) {
      const column = index % 4;
      const row = Math.floor(index / 4);
      const originX = column * cell + 32 + shifts[index][0];
      const originY = row * cell + 8 + shifts[index][1];
      const coat = index % 3 === 0 ? "#1456c5" : index % 3 === 1 ? "#155dd1" : "#0f50bd";
      context.fillStyle = "#15263a";
      context.fillRect(originX - 11, originY + 4, 22, 4);
      context.fillRect(originX - 14, originY + 8, 28, 16);
      context.fillStyle = "#f2bd91";
      context.fillRect(originX - 10, originY + 10, 20, 13);
      context.fillStyle = "#24344a";
      context.fillRect(originX - 6, originY + 15, 3, 3);
      context.fillRect(originX + 3, originY + 15, 3, 3);
      context.fillStyle = coat;
      context.fillRect(originX - 12, originY + 24, 24, 19);
      context.fillRect(originX - 16, originY + 27 + legs[index][0], 4, 13);
      context.fillRect(originX + 12, originY + 27 + legs[index][1], 4, 13);
      context.fillStyle = "#f2bd91";
      context.fillRect(originX - 16, originY + 39 + legs[index][0], 4, 4);
      context.fillRect(originX + 12, originY + 39 + legs[index][1], 4, 4);
      context.fillStyle = "#26354a";
      context.fillRect(originX - 9, originY + 43, 7, 10 + (index % 2));
      context.fillRect(originX + 2, originY + 43, 7, 9 + ((index + 1) % 2));
      context.fillStyle = "#ffbf29";
      context.fillRect(originX - 2, originY + 28, 4, 4);
    }
    const data = context.getImageData(0, 0, width, height);
    return engine.imageResult(new Uint8ClampedArray(data.data), width, height);
  }

  function applySource(source, name, forcedSuggestion) {
    state.source = source;
    state.sourceName = name;
    state.suggestion = forcedSuggestion || engine.suggestGrid(source, { maximumAxis: 12, tolerance: 26 });
    state.frameOrder = [];
    state.animationIndex = 0;
    writeGrid(state.suggestion);
    elements.sourceMeta.textContent = `${source.width} × ${source.height}px / ${name}`;
    elements.gridStatus.textContent = gridConfidenceText(state.suggestion);
    enableWorkspace(true);
    setView("result");
    processNow();
  }

  async function loadFile(file) {
    try {
      setStatus("画像を読み込んでいます…");
      const image = await decodeFile(file);
      applySource(image, file.name);
    } catch (error) {
      console.error(error);
      setStatus(error instanceof Error ? error.message : "画像を読み込めませんでした。", "error");
    } finally {
      elements.imageInput.value = "";
    }
  }

  function loadDemo() {
    applySource(makeDemoImage(), "8-frame-demo.png", {
      columns: 4,
      rows: 2,
      offsetX: 0,
      offsetY: 0,
      gapX: 0,
      gapY: 0,
      confidence: "sample"
    });
  }

  function resetAll() {
    stopAnimation();
    window.clearTimeout(state.processTimer);
    Object.assign(state, {
      source: null,
      sourceName: "",
      suggestion: null,
      grid: null,
      frames: [],
      frameOrder: [],
      activeFrames: [],
      sheet: null,
      analysis: null,
      report: null,
      view: "result",
      animationIndex: 0,
      processing: false,
      exporting: false
    });
    writeGrid({ columns: 4, rows: 2, offsetX: 0, offsetY: 0, gapX: 0, gapY: 0 });
    elements.backgroundInput.checked = true;
    elements.toleranceInput.value = "26";
    elements.toleranceOutput.textContent = "26";
    elements.sizingInput.value = "trim8";
    elements.paddingInput.value = "2";
    elements.paletteInput.value = "32";
    elements.fpsInput.value = "6";
    elements.exportColumnsInput.value = "auto";
    elements.movieBackgroundInput.value = "#101820";
    const feet = $("input[name=alignment][value=feet]");
    if (feet) feet.checked = true;
    [elements.sourceCanvas, elements.resultCanvas, elements.animationCanvas].forEach((canvas) => {
      canvas.hidden = true;
      canvas.width = 1;
      canvas.height = 1;
    });
    elements.emptyButton.hidden = false;
    elements.stats.hidden = true;
    elements.framesSection.hidden = true;
    elements.exportSection.hidden = true;
    elements.sourceMeta.textContent = "画像を選んでください";
    elements.gridStatus.textContent = "画像を選ぶと列数と行数を提案します。";
    elements.frameList.replaceChildren();
    clearExportProgress();
    setExportBusy(false);
    enableWorkspace(false);
    setStatus("画像処理はブラウザ内だけで行います。");
    $$("[data-view]").forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.view === "result")));
  }

  function redetectGrid() {
    if (!state.source) return;
    state.suggestion = engine.suggestGrid(state.source, { maximumAxis: 12, tolerance: Number(elements.toleranceInput.value) });
    writeGrid(state.suggestion);
    elements.gridStatus.textContent = gridConfidenceText(state.suggestion);
    state.frameOrder = [];
    processNow();
  }

  function videoFrameSize(frameCount) {
    const frame = state.activeFrames[0];
    const edgeScale = limits.videoEdge / Math.max(frame.width, frame.height);
    const totalScale = Math.sqrt(limits.videoTotalPixels / Math.max(1, frame.width * frame.height * frameCount));
    const scale = Math.min(1, edgeScale, totalScale);
    const contentWidth = Math.max(1, Math.floor(frame.width * scale));
    const contentHeight = Math.max(1, Math.floor(frame.height * scale));
    return {
      width: Math.max(2, contentWidth + (contentWidth % 2)),
      height: Math.max(2, contentHeight + (contentHeight % 2)),
      contentWidth,
      contentHeight,
      resized: scale < 1
    };
  }

  async function makeVideoFrames() {
    const size = videoFrameSize(state.activeFrames.length);
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext("2d", { alpha: false });
    const sourceCanvas = document.createElement("canvas");
    const frames = [];
    for (let index = 0; index < state.activeFrames.length; index += 1) {
      imageDataToCanvas(state.activeFrames[index], sourceCanvas);
      context.fillStyle = elements.movieBackgroundInput.value || "#101820";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.imageSmoothingEnabled = false;
      context.drawImage(
        sourceCanvas,
        Math.floor((canvas.width - size.contentWidth) / 2),
        Math.floor((canvas.height - size.contentHeight) / 2),
        size.contentWidth,
        size.contentHeight
      );
      const blob = await canvasToBlob(canvas);
      frames.push(new Uint8Array(await blob.arrayBuffer()));
      setExportProgress(`${index + 1} / ${state.activeFrames.length}コマを準備中…`, ((index + 1) / state.activeFrames.length) * .12);
      await new Promise((resolve) => window.requestAnimationFrame(resolve));
    }
    return { frames, size };
  }

  async function exportSheet() {
    if (!state.sheet || state.exporting) return;
    try {
      setExportBusy(true);
      const blob = await canvasToBlob(elements.resultCanvas);
      downloadBlob(blob, `${safeBaseName(state.sourceName)}-fixed-${todayStamp()}.png`);
      setStatus("補正後のスプライトシートPNGを保存しました。");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "保存に失敗しました。", "error");
    } finally {
      setExportBusy(false);
    }
  }

  async function exportZip() {
    if (!state.activeFrames.length || state.exporting) return;
    if (!window.fflate?.zip || !window.fflate?.strToU8) {
      setStatus("ZIPライブラリを読み込めませんでした。", "error");
      return;
    }
    try {
      setExportBusy(true);
      setStatus("コマ別PNGをまとめています…");
      const files = {};
      for (let index = 0; index < state.activeFrames.length; index += 1) {
        const canvas = document.createElement("canvas");
        imageDataToCanvas(state.activeFrames[index], canvas);
        const blob = await canvasToBlob(canvas);
        files[`frames/frame-${String(index + 1).padStart(3, "0")}.png`] = new Uint8Array(await blob.arrayBuffer());
      }
      const settings = {
        application: "Holometer Sprite Sheet Repair",
        source: state.sourceName,
        frameCount: state.activeFrames.length,
        frameWidth: state.sheet.frameWidth,
        frameHeight: state.sheet.frameHeight,
        columns: state.sheet.columns,
        alignment: state.report.alignment,
        sizing: state.report.sizing,
        paletteColors: state.analysis.colors,
        order: state.frameOrder.filter((item) => item.included).map((item) => item.sourceIndex + 1),
        note: "8の倍数は目安です。用途に応じて元のマス目を維持できます。"
      };
      files["holometer-sprite-settings.json"] = window.fflate.strToU8(`${JSON.stringify(settings, null, 2)}\n`);
      const bytes = await new Promise((resolve, reject) => {
        window.fflate.zip(files, { level: 6 }, (error, data) => error ? reject(error) : resolve(data));
      });
      downloadBlob(new Blob([bytes], { type: "application/zip" }), `${safeBaseName(state.sourceName)}-frames-${todayStamp()}.zip`);
      setStatus(`${state.activeFrames.length}コマのPNG ZIPを保存しました。`);
    } catch (error) {
      console.error(error);
      setStatus(error instanceof Error ? error.message : "ZIP保存に失敗しました。", "error");
    } finally {
      setExportBusy(false);
    }
  }

  async function exportAnimation(format) {
    if (!state.activeFrames.length || state.exporting) return;
    const gifMode = format === "gif";
    const encoder = gifMode ? window.HolometerVideoEncoder?.createGif : window.HolometerVideoEncoder?.createMp4;
    if (!encoder) {
      setStatus("動画機能を読み込めませんでした。ページを再読み込みしてください。", "error");
      return;
    }
    try {
      setExportBusy(true);
      setStatus(`${gifMode ? "GIFアニメ" : "MP4動画"}を書き出しています…`);
      const prepared = await makeVideoFrames();
      const startedAt = Date.now();
      const blob = await encoder({
        frames: prepared.frames,
        fps: clampInteger(elements.fpsInput.value, 1, 30, 6),
        onStatus: ({ progress, detail }) => {
          const elapsed = Math.max(1, Math.floor((Date.now() - startedAt) / 1000));
          setExportProgress(`${detail}・${elapsed}秒経過`, progress === null ? null : .12 + progress * .88);
        }
      });
      const extension = gifMode ? "gif" : "mp4";
      const label = gifMode ? "GIFアニメ" : "MP4動画";
      downloadBlob(blob, `${safeBaseName(state.sourceName)}-fixed-${todayStamp()}.${extension}`);
      const resizedNote = prepared.size.resized
        ? ` 動画用に${prepared.size.contentWidth} × ${prepared.size.contentHeight}pxへ縮小しました。`
        : "";
      setStatus(`${state.activeFrames.length}コマの${label}を保存しました。${resizedNote}`);
    } catch (error) {
      console.error("[SPRITE VIDEO]", error);
      const messages = {
        "ENGINE DOWNLOAD TIMEOUT": "動画エンジンの通信が止まりました。通信状態を確認して再度お試しください。",
        "ENGINE DOWNLOAD FAILED": "動画エンジンを取得できませんでした。通信状態を確認してください。",
        "VIDEO ENCODE FAILED": "MP4への変換に失敗しました。コマ数か画像サイズを減らしてください。",
        "GIF ENCODE FAILED": "GIFアニメへの変換に失敗しました。コマ数か画像サイズを減らしてください。"
      };
      setStatus(messages[error.message] || `${gifMode ? "GIFアニメ" : "MP4動画"}を書き出せませんでした。`, "error");
    } finally {
      clearExportProgress();
      setExportBusy(false);
    }
  }

  elements.fileButton.addEventListener("click", () => elements.imageInput.click());
  elements.emptyButton.addEventListener("click", () => elements.imageInput.click());
  elements.changeButton.addEventListener("click", () => elements.imageInput.click());
  elements.demoButtons.forEach((button) => button.addEventListener("click", loadDemo));
  elements.resetButton.addEventListener("click", resetAll);
  elements.detectButton.addEventListener("click", redetectGrid);
  elements.imageInput.addEventListener("change", () => loadFile(elements.imageInput.files?.[0]));
  elements.sheetButton.addEventListener("click", exportSheet);
  elements.zipButton.addEventListener("click", exportZip);
  elements.gifButton.addEventListener("click", () => exportAnimation("gif"));
  elements.mp4Button.addEventListener("click", () => exportAnimation("mp4"));

  [elements.columnsInput, elements.rowsInput, elements.offsetXInput, elements.offsetYInput, elements.gapXInput, elements.gapYInput]
    .forEach((input) => input.addEventListener("input", () => {
      elements.gridStatus.textContent = "手動設定を使用中です。分割線表示で境界を確認してください。";
      scheduleProcess();
    }));
  [elements.backgroundInput, elements.sizingInput, elements.paddingInput, elements.paletteInput, elements.exportColumnsInput]
    .forEach((input) => input.addEventListener("change", scheduleProcess));
  elements.toleranceInput.addEventListener("input", () => {
    elements.toleranceOutput.textContent = elements.toleranceInput.value;
    scheduleProcess();
  });
  $$('input[name="alignment"]').forEach((input) => input.addEventListener("change", scheduleProcess));
  elements.fpsInput.addEventListener("change", startAnimation);
  $$("[data-view]").forEach((button) => button.addEventListener("click", () => setView(button.dataset.view)));

  elements.frameList.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-action]");
    const card = event.target.closest(".sprite-frame-card");
    if (!button || !card) return;
    const position = Number(card.dataset.position);
    if (!Number.isInteger(position) || !state.frameOrder[position]) return;
    if (button.dataset.action === "left" && position > 0) {
      [state.frameOrder[position - 1], state.frameOrder[position]] = [state.frameOrder[position], state.frameOrder[position - 1]];
    } else if (button.dataset.action === "right" && position < state.frameOrder.length - 1) {
      [state.frameOrder[position + 1], state.frameOrder[position]] = [state.frameOrder[position], state.frameOrder[position + 1]];
    } else if (button.dataset.action === "toggle") {
      const includedCount = state.frameOrder.filter((item) => item.included).length;
      if (state.frameOrder[position].included && includedCount === 1) {
        setStatus("保存するコマを1つ以上残してください。", "warning");
        return;
      }
      state.frameOrder[position].included = !state.frameOrder[position].included;
    }
    renderFrameList();
    composeCurrentSheet();
    updateStats();
    setView(state.view);
  });

  ["dragenter", "dragover"].forEach((name) => elements.stage.addEventListener(name, (event) => {
    event.preventDefault();
    elements.stage.classList.add("is-dragging");
  }));
  ["dragleave", "drop"].forEach((name) => elements.stage.addEventListener(name, (event) => {
    event.preventDefault();
    elements.stage.classList.remove("is-dragging");
  }));
  elements.stage.addEventListener("drop", (event) => loadFile(event.dataTransfer?.files?.[0]));

  resetAll();
})();
