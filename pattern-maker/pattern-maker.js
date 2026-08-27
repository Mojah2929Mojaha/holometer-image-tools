(function () {
  "use strict";

  const engine = window.PatternEngine;
  if (!engine) return;

  const storageKey = "image-tools-pattern-maker-v1";
  const form = document.getElementById("patternForm");
  const canvas = document.getElementById("patternCanvas");
  const stage = document.getElementById("patternStage");
  const patternOptions = document.getElementById("patternOptions");
  const patternCategoryTabs = document.getElementById("patternCategoryTabs");
  const patternMeta = document.getElementById("patternMeta");
  const statusMessage = document.getElementById("statusMessage");
  const colorInputs = [0, 1, 2, 3].map(function (index) { return document.getElementById("color" + index); });
  const colorHexInputs = [0, 1, 2, 3].map(function (index) { return document.getElementById("colorHex" + index); });
  const dotControls = {
    sizes: [0, 1, 2].map(function (index) { return document.getElementById("dotSize" + index); }),
    offsets: [0, 1, 2].map(function (index) { return document.getElementById("dotOffset" + index); }),
    sizeOutputs: [0, 1, 2].map(function (index) { return document.getElementById("dotSizeOutput" + index); }),
    offsetOutputs: [0, 1, 2].map(function (index) { return document.getElementById("dotOffsetOutput" + index); }),
    rows: [0, 1, 2].map(function (index) { return document.querySelector('[data-dot-index="' + index + '"]'); }),
    swatches: [0, 1, 2].map(function (index) { return document.getElementById("dotSwatch" + index); })
  };
  const controls = {
    colorCount: document.getElementById("colorCountSelect"),
    transparent: document.getElementById("transparentToggle"),
    stagger: document.getElementById("staggerToggle"),
    scale: document.getElementById("scaleRange"),
    thickness: document.getElementById("thicknessRange"),
    density: document.getElementById("densityRange"),
    irregularity: document.getElementById("irregularityRange"),
    angle: document.getElementById("angleRange"),
    seed: document.getElementById("seedInput"),
    preset: document.getElementById("sizePresetSelect"),
    tileScale: document.getElementById("tileScaleSelect"),
    width: document.getElementById("widthInput"),
    height: document.getElementById("heightInput")
  };
  const outputs = {
    scale: document.getElementById("scaleOutput"),
    thickness: document.getElementById("thicknessOutput"),
    density: document.getElementById("densityOutput"),
    irregularity: document.getElementById("irregularityOutput"),
    angle: document.getElementById("angleOutput")
  };
  const contextualFields = {
    thickness: controls.thickness.closest("label"),
    density: document.getElementById("densityField"),
    irregularity: document.getElementById("irregularityField"),
    angle: document.getElementById("angleField"),
    dots: document.getElementById("dotColorControls"),
    stagger: document.getElementById("staggerField")
  };
  const contextualLabels = {
    thickness: document.getElementById("thicknessLabelText")
  };
  const PATTERN_UI = Object.freeze({
    "stripe-horizontal": { scale: 64, thickness: 29, thicknessLabel: "線の太さ" },
    "stripe-vertical": { scale: 64, thickness: 29, thicknessLabel: "線の太さ" },
    "stripe-diagonal": { scale: 64, thickness: 26, angle: 45, thicknessLabel: "線の太さ" },
    "diagonal-grid": { scale: 40, thickness: 4, angle: 45, thicknessLabel: "線の太さ" },
    grid: { scale: 40, thickness: 4, thicknessLabel: "線の太さ" },
    herringbone: { scale: 72, thickness: 16, thicknessLabel: "板のすき間" },
    dots: { scale: 64, dotSizes: [34, 24, 16], stagger: true },
    "dots-square": { scale: 64, dotSizes: [32, 22, 14], stagger: true },
    checker: { scale: 64 },
    gingham: { scale: 64, thickness: 16, thicknessLabel: "帯の太さ" },
    tartan: { scale: 96, thickness: 24, thicknessLabel: "帯の太さ" },
    houndstooth: { scale: 72 },
    triangles: { scale: 64 },
    chevron: { scale: 64, thickness: 18, thicknessLabel: "線の太さ" },
    waves: { scale: 64, thickness: 13, thicknessLabel: "線の太さ" },
    scales: { scale: 72, thickness: 12, thicknessLabel: "線の太さ" },
    argyle: { scale: 110, thickness: 12, thicknessLabel: "補助線の太さ" },
    star: { scale: 64, dotSizes: [38, 26, 18], stagger: true },
    heart: { scale: 64, dotSizes: [42, 28, 18], stagger: true },
    plus: { scale: 64, dotSizes: [34, 24, 16], stagger: true },
    seigaiha: { scale: 110, thickness: 8, thicknessLabel: "線の太さ" },
    kikko: { scale: 100, thickness: 8, thicknessLabel: "線の太さ" },
    shippo: { scale: 88, thickness: 8, thicknessLabel: "線の太さ" },
    yagasuri: { scale: 96 },
    camouflage: { scale: 32, density: 56, irregularity: 54 },
    confetti: { scale: 130, thickness: 35, density: 40, irregularity: 48, thicknessLabel: "紙片の長さ" }
  });
  let selectedType = engine.DEFAULTS.type;
  let activeCategory = "classic";
  let renderFrame = 0;
  let latestTile = null;

  function setActiveCategory(category) {
    activeCategory = engine.CATEGORIES.some(function (item) { return item.id === category; }) ? category : "classic";
    patternCategoryTabs.querySelectorAll("button").forEach(function (button) {
      button.setAttribute("aria-pressed", button.dataset.category === activeCategory ? "true" : "false");
    });
    patternOptions.querySelectorAll(".pm-pattern-choice").forEach(function (button) {
      const type = engine.TYPES.find(function (item) { return item.id === button.dataset.type; });
      button.hidden = activeCategory !== "all" && (!type || type.category !== activeCategory);
    });
  }

  function applyPatternDefaults(type) {
    const preset = PATTERN_UI[type];
    if (!preset) return;
    if (preset.scale != null) controls.scale.value = String(preset.scale);
    if (preset.thickness != null) controls.thickness.value = String(preset.thickness);
    if (preset.density != null) controls.density.value = String(preset.density);
    if (preset.irregularity != null) controls.irregularity.value = String(preset.irregularity);
    if (preset.angle != null) controls.angle.value = String(preset.angle);
    if (preset.stagger != null) controls.stagger.checked = preset.stagger;
    if (preset.dotSizes) {
      dotControls.sizes.forEach(function (input, index) {
        input.value = String(preset.dotSizes[index] || preset.dotSizes[0]);
      });
    }
  }

  function createPatternCategories() {
    const fragment = document.createDocumentFragment();
    engine.CATEGORIES.forEach(function (category) {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.category = category.id;
      button.textContent = category.label;
      button.setAttribute("aria-pressed", category.id === activeCategory ? "true" : "false");
      button.addEventListener("click", function () { setActiveCategory(category.id); });
      fragment.appendChild(button);
    });
    patternCategoryTabs.appendChild(fragment);
  }

  function createPatternChoices() {
    const fragment = document.createDocumentFragment();
    engine.TYPES.forEach(function (type) {
      const button = document.createElement("button");
      const thumbnail = document.createElement("canvas");
      const label = document.createElement("span");
      button.type = "button";
      button.className = "pm-pattern-choice";
      button.dataset.type = type.id;
      button.setAttribute("aria-pressed", type.id === selectedType ? "true" : "false");
      button.title = type.label;
      thumbnail.width = 160;
      thumbnail.height = 76;
      thumbnail.setAttribute("aria-hidden", "true");
      label.textContent = type.label;
      button.append(thumbnail, label);
      button.addEventListener("click", function () {
        const typeChanged = selectedType !== type.id;
        selectedType = type.id;
        if (typeChanged) applyPatternDefaults(type.id);
        patternOptions.querySelectorAll("button").forEach(function (choice) {
          choice.setAttribute("aria-pressed", choice === button ? "true" : "false");
        });
        updateContextControls();
        scheduleRender();
      });
      fragment.appendChild(button);
    });
    patternOptions.appendChild(fragment);
    renderChoiceThumbnails();
    setActiveCategory(activeCategory);
  }

  function renderChoiceThumbnails() {
    patternOptions.querySelectorAll(".pm-pattern-choice").forEach(function (button, index) {
      const thumbnail = button.querySelector("canvas");
      const settings = {
        type: button.dataset.type,
        colors: ["#F5F0E6", "#10243F", "#E85D3F", "#F2C14E"],
        colorCount: 4,
        scale: button.dataset.type === "camouflage" ? 28 : 24,
        thickness: 9,
        dotSizes: [12, 8, 16],
        dotOffsets: [0, 6, -6],
        density: 58,
        irregularity: 54,
        angle: 45,
        seed: "choice-" + index,
        width: 160,
        height: 76
      };
      engine.render(thumbnail, settings, { width: 160, height: 76 });
    });
  }

  function readSettings() {
    return engine.normalizeSettings({
      type: selectedType,
      colors: colorInputs.map(function (input) { return input.value; }),
      colorCount: controls.colorCount.value,
      transparent: controls.transparent.checked,
      stagger: controls.stagger.checked,
      scale: controls.scale.value,
      thickness: controls.thickness.value,
      dotSizes: dotControls.sizes.map(function (input) { return input.value; }),
      dotOffsets: dotControls.offsets.map(function (input) { return input.value; }),
      density: controls.density.value,
      irregularity: controls.irregularity.value,
      angle: controls.angle.value,
      seed: controls.seed.value,
      width: controls.width.value,
      height: controls.height.value
    });
  }

  function previewDimensions(settings) {
    const ratio = settings.width / settings.height;
    let width = ratio >= 1 ? 900 : Math.round(700 * ratio);
    let height = ratio >= 1 ? Math.round(900 / ratio) : 700;
    if (width < 260) {
      width = 260;
      height = Math.round(width / ratio);
    }
    if (height > 760) {
      height = 760;
      width = Math.round(height * ratio);
    }
    return { width: width, height: height };
  }

  function updateOutputs(settings) {
    outputs.scale.textContent = settings.scale + "px";
    outputs.thickness.textContent = settings.thickness + "px";
    outputs.density.textContent = settings.density;
    outputs.irregularity.textContent = settings.irregularity;
    outputs.angle.textContent = engine.angleRatio(settings.angle).angle + "°";
    settings.dotSizes.forEach(function (size, index) {
      dotControls.sizeOutputs[index].textContent = size + "px";
      dotControls.offsetOutputs[index].textContent = (settings.dotOffsets[index] > 0 ? "+" : "") + settings.dotOffsets[index] + "px";
      dotControls.rows[index].hidden = index >= settings.colorCount - 1;
      dotControls.swatches[index].style.backgroundColor = settings.colors[index + 1];
    });
    colorInputs.forEach(function (input, index) {
      if (document.activeElement !== colorHexInputs[index]) colorHexInputs[index].value = settings.colors[index];
      input.closest(".pm-color-card").toggleAttribute("data-inactive", index >= settings.colorCount);
    });
    stage.classList.toggle("is-transparent", settings.transparent);
  }

  function updateContextControls() {
    const type = engine.TYPES.find(function (item) { return item.id === selectedType; });
    const id = type ? type.id : engine.DEFAULTS.type;
    const organic = type && type.group === "organic";
    const motifs = type && type.group === "motif";
    const needsThickness = [
      "stripe-horizontal", "stripe-vertical", "stripe-diagonal", "diagonal-grid", "herringbone",
      "gingham", "tartan", "grid", "chevron", "waves", "scales", "argyle",
      "seigaiha", "kikko", "shippo", "confetti"
    ].includes(id);
    contextualLabels.thickness.textContent = (PATTERN_UI[id] && PATTERN_UI[id].thicknessLabel) || "線・点の太さ";
    contextualFields.thickness.hidden = !needsThickness;
    contextualFields.density.hidden = !organic;
    contextualFields.irregularity.hidden = !organic;
    contextualFields.angle.hidden = id !== "stripe-diagonal" && id !== "diagonal-grid";
    contextualFields.dots.hidden = !motifs;
    contextualFields.stagger.hidden = !motifs;
  }

  function renderPreview() {
    renderFrame = 0;
    try {
      const settings = readSettings();
      const dimensions = previewDimensions(settings);
      const result = engine.render(canvas, settings, dimensions);
      latestTile = result.tile;
      const type = engine.TYPES.find(function (item) { return item.id === settings.type; });
      patternMeta.textContent = (type ? type.label : "パターン") + " / " + settings.width + " × " + settings.height + " / タイル " + result.tile.width + " × " + result.tile.height;
      updateOutputs(settings);
      saveSettings(settings);
      setStatus("");
    } catch (error) {
      setStatus(error && error.message ? error.message : "パターンを生成できませんでした。", true);
    }
  }

  function scheduleRender() {
    if (renderFrame) cancelAnimationFrame(renderFrame);
    renderFrame = requestAnimationFrame(renderPreview);
  }

  function saveSettings(settings) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(settings));
    } catch (error) {
      // Storage can be unavailable in private browsing; the tool still works.
    }
  }

  function loadSettings() {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || "null");
      return saved ? engine.normalizeSettings(saved) : engine.normalizeSettings(engine.DEFAULTS);
    } catch (error) {
      return engine.normalizeSettings(engine.DEFAULTS);
    }
  }

  function applySettings(settings) {
    const normalized = engine.normalizeSettings(settings);
    selectedType = normalized.type;
    colorInputs.forEach(function (input, index) {
      input.value = normalized.colors[index].toLowerCase();
      colorHexInputs[index].value = normalized.colors[index];
    });
    controls.colorCount.value = String(normalized.colorCount);
    controls.transparent.checked = normalized.transparent;
    controls.stagger.checked = normalized.stagger;
    controls.scale.value = String(normalized.scale);
    controls.thickness.value = String(normalized.thickness);
    dotControls.sizes.forEach(function (input, index) { input.value = String(normalized.dotSizes[index]); });
    dotControls.offsets.forEach(function (input, index) { input.value = String(normalized.dotOffsets[index]); });
    controls.density.value = String(normalized.density);
    controls.irregularity.value = String(normalized.irregularity);
    controls.angle.value = String(Math.max(30, Math.abs(normalized.angle)));
    controls.seed.value = normalized.seed;
    controls.width.value = String(normalized.width);
    controls.height.value = String(normalized.height);
    controls.preset.value = matchingPreset(normalized.width, normalized.height);
    patternOptions.querySelectorAll("button").forEach(function (button) {
      button.setAttribute("aria-pressed", button.dataset.type === selectedType ? "true" : "false");
    });
    const selectedDefinition = engine.TYPES.find(function (item) { return item.id === selectedType; });
    setActiveCategory(selectedDefinition ? selectedDefinition.category : "classic");
    updateContextControls();
    updateOutputs(normalized);
  }

  function matchingPreset(width, height) {
    const value = width + "x" + height;
    return Array.from(controls.preset.options).some(function (option) { return option.value === value; }) ? value : "custom";
  }

  function setStatus(message, isError) {
    statusMessage.textContent = message;
    statusMessage.classList.toggle("is-error", Boolean(isError));
  }

  function setPalette(value) {
    const colors = String(value).split(",");
    colorInputs.forEach(function (input, index) {
      if (colors[index]) input.value = colors[index].toLowerCase();
    });
    scheduleRender();
  }

  function randomSeed() {
    controls.seed.value = Date.now().toString(36) + "-" + Math.floor(Math.random() * 10000).toString(36);
    scheduleRender();
  }

  function setPresetSize(value) {
    if (value === "custom") return;
    const parts = value.split("x");
    controls.width.value = parts[0];
    controls.height.value = parts[1];
    scheduleRender();
  }

  function markCustomSize() {
    controls.preset.value = matchingPreset(Number(controls.width.value), Number(controls.height.value));
    scheduleRender();
  }

  function canvasToBlob(target) {
    return new Promise(function (resolve, reject) {
      target.toBlob(function (blob) {
        if (blob) resolve(blob);
        else reject(new Error("PNGを作成できませんでした。"));
      }, "image/png");
    });
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function fileDate() {
    return new Date().toISOString().slice(0, 10);
  }

  async function downloadFinishedImage() {
    const button = document.getElementById("downloadButton");
    const originalText = button.textContent;
    button.disabled = true;
    button.textContent = "PNGを作成中…";
    setStatus("");
    try {
      const settings = readSettings();
      const output = document.createElement("canvas");
      await new Promise(function (resolve) { requestAnimationFrame(resolve); });
      engine.render(output, settings);
      const blob = await canvasToBlob(output);
      downloadBlob(blob, "pattern-" + settings.type + "-" + fileDate() + ".png");
      setStatus("指定サイズPNGを保存しました。");
      output.width = 1;
      output.height = 1;
    } catch (error) {
      setStatus(error && error.message ? error.message : "PNGを保存できませんでした。", true);
    } finally {
      button.disabled = false;
      button.textContent = originalText;
    }
  }

  async function downloadTile() {
    try {
      const settings = readSettings();
      const factor = Number.parseInt(controls.tileScale.value, 10) || 1;
      const sourceTile = engine.createTile(settings);
      const tile = engine.scaleTile(sourceTile, factor);
      const blob = await canvasToBlob(tile);
      downloadBlob(blob, "pattern-tile-" + settings.type + "-" + factor + "x-" + fileDate() + ".png");
      setStatus("ループ用タイルPNG（" + factor + "倍）を保存しました。");
      sourceTile.width = 1;
      sourceTile.height = 1;
      tile.width = 1;
      tile.height = 1;
    } catch (error) {
      setStatus(error && error.message ? error.message : "タイルPNGを保存できませんでした。", true);
    }
  }

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const copied = document.execCommand("copy");
    textarea.remove();
    return copied ? Promise.resolve() : Promise.reject(new Error("コピーできませんでした。"));
  }

  async function copyCss() {
    try {
      const settings = readSettings();
      const tile = latestTile || engine.createTile(settings);
      const lines = [];
      if (!settings.transparent) lines.push("background-color: " + settings.colors[0] + ";");
      lines.push("background-image: url(\"" + tile.toDataURL("image/png") + "\");");
      lines.push("background-repeat: repeat;");
      lines.push("background-size: " + tile.width + "px " + tile.height + "px;");
      await copyText(lines.join("\n"));
      setStatus("背景CSSをコピーしました。");
    } catch (error) {
      setStatus(error && error.message ? error.message : "CSSをコピーできませんでした。", true);
    }
  }

  function reset() {
    applyPatternDefaults(selectedType);
    updateContextControls();
    scheduleRender();
    setStatus("この柄の形を初期設定に戻しました。");
  }

  form.addEventListener("submit", function (event) { event.preventDefault(); });
  form.addEventListener("input", function (event) {
    const colorIndex = colorInputs.indexOf(event.target);
    if (colorIndex !== -1) {
      colorHexInputs[colorIndex].value = event.target.value.toUpperCase();
      scheduleRender();
      return;
    }
    const hexIndex = colorHexInputs.indexOf(event.target);
    if (hexIndex !== -1) {
      const value = event.target.value.trim();
      if (/^#[0-9a-f]{6}$/i.test(value)) {
        colorInputs[hexIndex].value = value.toLowerCase();
        scheduleRender();
      }
      return;
    }
    if (event.target === controls.width || event.target === controls.height) {
      markCustomSize();
      return;
    }
    scheduleRender();
  });
  form.addEventListener("change", function (event) {
    const hexIndex = colorHexInputs.indexOf(event.target);
    if (hexIndex !== -1 && !/^#[0-9a-f]{6}$/i.test(event.target.value.trim())) {
      event.target.value = colorInputs[hexIndex].value.toUpperCase();
      return;
    }
    if (event.target === controls.preset) setPresetSize(controls.preset.value);
    else scheduleRender();
  });
  document.querySelectorAll("[data-palette]").forEach(function (button) {
    button.addEventListener("click", function () { setPalette(button.dataset.palette); });
  });
  document.getElementById("randomSeedButton").addEventListener("click", randomSeed);
  document.getElementById("resetButton").addEventListener("click", reset);
  document.getElementById("downloadButton").addEventListener("click", downloadFinishedImage);
  document.getElementById("downloadTileButton").addEventListener("click", downloadTile);
  document.getElementById("copyCssButton").addEventListener("click", copyCss);

  createPatternCategories();
  createPatternChoices();
  applySettings(loadSettings());
  renderPreview();
})();
