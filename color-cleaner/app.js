(function () {
  "use strict";
  const input = document.getElementById("imageInput");
  const selectButton = document.getElementById("selectButton");
  const changeButton = document.getElementById("changeButton");
  const canvasWrap = document.getElementById("canvasWrap");
  const canvas = document.getElementById("resultCanvas");
  const context = canvas.getContext("2d", { willReadFrequently: true });
  const originalPreview = document.getElementById("originalPreview");
  const status = document.getElementById("status");
  const result = document.getElementById("result");
  const saveButton = document.getElementById("saveButton");
  const loopCountInput = document.getElementById("loopCount");
  const colorCountControl = document.getElementById("colorCountControl");
  const targetColorCountInput = document.getElementById("targetColorCount");
  let source = null;
  let level = "soft";
  let loopCount = 1;
  let targetColors = 32;
  let sourceObjectUrl = "";
  let originalPreviewObjectUrl = "";
  let currentName = "image";
  let renderToken = 0;
  let loadRequestId = 0;
  const MAX_FILE_BYTES = 20 * 1024 * 1024;
  const MAX_PIXELS = 24_000_000;
  const FLAT_FILL_MAX_PIXELS = 12_000_000;

  function track() {}

  function chooseFile() {
    input.value = "";
    input.click();
  }

  function setBusy(busy, message) {
    document.querySelector(".workspace").setAttribute("aria-busy", String(busy));
    document.querySelectorAll("[data-level], [data-preview], [data-color-step], [data-color-count]").forEach((button) => { button.disabled = busy; });
    loopCountInput.disabled = busy;
    targetColorCountInput.disabled = busy;
    changeButton.disabled = busy;
    saveButton.disabled = busy || !source;
    if (message) status.textContent = message;
  }

  async function render() {
    if (!source) return;
    const token = ++renderToken;
    const busyMessage = level === "adaptive"
      ? "必要な代表色数を調べています…"
      : (level === "target"
        ? `最大${targetColors}色に整理しています…`
        : (level === "flatfill" ? "平らな色面を探しています…" : "近い色を調べています…"));
    setBusy(true, busyMessage);
    await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
    if (token !== renderToken) return;
    canvas.width = source.naturalWidth;
    canvas.height = source.naturalHeight;
    if (level === "flatfill" && canvas.width * canvas.height > FLAT_FILL_MAX_PIXELS) {
      setBusy(false, "ベタ塗り整理は1200万画素以下の画像で利用できます。");
      return;
    }
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(source, 0, 0);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    let summary = null;
    const passes = level === "adaptive" ? loopCount : 1;
    const originalPixels = passes > 1 ? pixels.data.slice() : null;
    let completedPasses = 0;
    let previousPalette = null;
    for (let pass = 0; pass < passes; pass += 1) {
      if (passes > 1) {
        status.textContent = `自然減色を処理中 ${pass + 1}/${passes}`;
        await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
      }
      const passSummary = window.HolometerColorCleaner.clean(
        pixels.data,
        canvas.width,
        canvas.height,
        level,
        { colors: targetColors }
      );
      completedPasses = pass + 1;
      if (!summary) summary = passSummary;
      summary.after = passSummary.after;
      summary.merged = summary.before - summary.after;
      const paletteState = `${passSummary.after}:${passSummary.paletteSignature || ""}`;
      if (previousPalette === paletteState) break;
      previousPalette = paletteState;
    }
    if (originalPixels) {
      summary.changedPixels = 0;
      for (let offset = 0; offset < pixels.data.length; offset += 4) {
        if (pixels.data[offset + 3] < 8) continue;
        if (pixels.data[offset] !== originalPixels[offset]
          || pixels.data[offset + 1] !== originalPixels[offset + 1]
          || pixels.data[offset + 2] !== originalPixels[offset + 2]) summary.changedPixels += 1;
      }
    }
    context.putImageData(pixels, 0, 0);
    document.getElementById("sizeResult").textContent = `${canvas.width}×${canvas.height}px`;
    document.getElementById("beforeResult").textContent = `${summary.before}色`;
    document.getElementById("afterResult").textContent = `${summary.after}色`;
    document.getElementById("reducedResult").textContent = `${summary.merged}色`;
    const changedRate = summary.opaquePixels ? summary.changedPixels / summary.opaquePixels * 100 : 0;
    document.getElementById("changedResult").textContent = `${changedRate.toFixed(changedRate < 1 ? 2 : 1)}%`;
    result.hidden = false;
    setBusy(false);
    status.textContent = level === "adaptive"
      ? `${completedPasses}回処理し、${summary.after}色へまとめました。${completedPasses < passes ? " 色数が変わらないため自動停止しました。" : ""}`
      : (level === "target"
        ? (summary.before <= targetColors
          ? `元画像は${summary.before}色のため、色数は変わりませんでした。`
          : `${summary.after}色にまとめました（指定 ${targetColors}色）。`)
        : (level === "flatfill"
          ? (summary.changedPixels ? `${summary.regions}面の色ムラを揃えました。` : "ベタ塗りできる色面は見つかりませんでした。")
          : (summary.merged ? `${summary.merged}色を近い代表色へまとめました。` : "統合対象の近似色はありませんでした。")));
  }

  function setTargetColors(value, rerender) {
    targetColors = Math.max(2, Math.min(512, Math.round(Number(value) || 32)));
    targetColorCountInput.value = String(targetColors);
    document.querySelectorAll("[data-color-count]").forEach((button) => {
      button.setAttribute("aria-pressed", String(Number(button.dataset.colorCount) === targetColors));
    });
    if (rerender && level === "target") render().catch(() => setBusy(false, "処理中にエラーが発生しました。"));
  }

  function load(file) {
    const requestId = ++loadRequestId;
    if (!file || !file.type.startsWith("image/")) { status.textContent = "画像ファイルを選んでください。"; return; }
    if (file.size > MAX_FILE_BYTES) { status.textContent = "20MB以下の画像を選んでください。"; return; }
    setBusy(true, "画像を読み込んでいます…");
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = async () => {
      if (requestId !== loadRequestId) { URL.revokeObjectURL(url); return; }
      if (image.naturalWidth * image.naturalHeight > MAX_PIXELS) {
        URL.revokeObjectURL(url);
        setBusy(false, "2400万画素以下の画像を選んでください。画像サイズは変更しません。");
        return;
      }
      const originalUrl = URL.createObjectURL(file);
      if (sourceObjectUrl) URL.revokeObjectURL(sourceObjectUrl);
      if (originalPreviewObjectUrl) URL.revokeObjectURL(originalPreviewObjectUrl);
      sourceObjectUrl = url;
      originalPreviewObjectUrl = originalUrl;
      source = image;
      currentName = file.name.replace(/\.[^.]+$/, "") || "image";
      originalPreview.src = originalUrl;
      selectButton.hidden = true;
      changeButton.hidden = false;
      canvasWrap.hidden = false;
      try {
        await render();
        track("color_cleaner_start", { image_megapixels: Math.round(image.naturalWidth * image.naturalHeight / 100000) / 10 });
      } catch (error) {
        setBusy(false, "処理中にエラーが発生しました。別の画像でお試しください。");
      }
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      if (requestId === loadRequestId) setBusy(false, "画像を読み込めませんでした。");
    };
    image.src = url;
  }

  selectButton.addEventListener("click", chooseFile);
  changeButton.addEventListener("click", chooseFile);
  input.addEventListener("change", () => load(input.files[0]));
  document.querySelectorAll("[data-level]").forEach((button) => button.addEventListener("click", () => {
    level = button.dataset.level;
    track("color_cleaner_mode", { mode: level });
    document.getElementById("loopControl").hidden = level !== "adaptive";
    colorCountControl.hidden = level !== "target";
    document.querySelectorAll("[data-level]").forEach((item) => item.setAttribute("aria-pressed", String(item === button)));
    render().catch(() => setBusy(false, "処理中にエラーが発生しました。"));
  }));
  loopCountInput.addEventListener("change", () => {
    loopCount = Math.max(1, Math.min(100, Math.round(Number(loopCountInput.value) || 1)));
    loopCountInput.value = String(loopCount);
    render().catch(() => setBusy(false, "処理中にエラーが発生しました。"));
  });
  targetColorCountInput.addEventListener("change", () => setTargetColors(targetColorCountInput.value, true));
  document.querySelectorAll("[data-color-step]").forEach((button) => button.addEventListener("click", () => {
    setTargetColors(targetColors + Number(button.dataset.colorStep), true);
  }));
  document.querySelectorAll("[data-color-count]").forEach((button) => button.addEventListener("click", () => {
    setTargetColors(button.dataset.colorCount, true);
  }));
  document.querySelectorAll("[data-preview]").forEach((button) => button.addEventListener("click", () => {
    const before = button.dataset.preview === "before";
    canvasWrap.classList.toggle("show-before", before);
    document.querySelectorAll("[data-preview]").forEach((item) => item.setAttribute("aria-pressed", String(item === button)));
  }));
  saveButton.addEventListener("click", () => canvas.toBlob((blob) => {
    if (!blob) return;
    track("color_cleaner_save", level === "target" ? { mode: level, color_count: targetColors } : { mode: level });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `${currentName}-color-clean.png`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }, "image/png"));

  [selectButton, canvasWrap].forEach((target) => {
    ["dragenter", "dragover"].forEach((eventName) => target.addEventListener(eventName, (event) => {
      event.preventDefault();
      document.querySelector(".preview-card").classList.add("is-dragging");
    }));
    ["dragleave", "drop"].forEach((eventName) => target.addEventListener(eventName, (event) => {
      event.preventDefault();
      document.querySelector(".preview-card").classList.remove("is-dragging");
      if (eventName === "drop") load(event.dataTransfer.files[0]);
    }));
  });

  window.addEventListener("beforeunload", () => {
    if (sourceObjectUrl) URL.revokeObjectURL(sourceObjectUrl);
    if (originalPreviewObjectUrl) URL.revokeObjectURL(originalPreviewObjectUrl);
  });
})();
