(function () {
  "use strict";

  const engine = window.SplashEngine;
  if (!engine) return;

  const STORAGE_KEY = "image_tools_splash_maker_v1";
  const elements = {
    form: document.getElementById("splashForm"),
    preview: document.getElementById("splashPreview"),
    stage: document.getElementById("splashStage"),
    meta: document.getElementById("shapeMeta"),
    status: document.getElementById("statusMessage"),
    presetButtons: Array.from(document.querySelectorAll("[data-preset]")),
    size: document.getElementById("sizeSelect"),
    colorCount: document.getElementById("colorCountSelect"),
    mainColor: document.getElementById("mainColor"),
    backColor: document.getElementById("backColor"),
    accentColor: document.getElementById("accentColor"),
    backColorField: document.getElementById("backColorField"),
    accentColorField: document.getElementById("accentColorField"),
    backgroundColor: document.getElementById("backgroundColor"),
    body: document.getElementById("bodyRange"),
    spikes: document.getElementById("spikesRange"),
    roughness: document.getElementById("roughnessRange"),
    droplets: document.getElementById("dropletsRange"),
    reach: document.getElementById("reachRange"),
    bodyOutput: document.getElementById("bodyOutput"),
    spikesOutput: document.getElementById("spikesOutput"),
    roughnessOutput: document.getElementById("roughnessOutput"),
    dropletsOutput: document.getElementById("dropletsOutput"),
    reachOutput: document.getElementById("reachOutput"),
    seed: document.getElementById("seedInput"),
    newShape: document.getElementById("newShapeButton"),
    download: document.getElementById("downloadButton"),
    copy: document.getElementById("copyButton"),
    reset: document.getElementById("resetButton"),
  };

  let frameId = 0;
  let currentResult = null;
  let activePreset = engine.DEFAULTS.preset;
  let state = loadState();

  function loadState() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
      if (!saved || typeof saved !== "object") return { ...engine.DEFAULTS };
      activePreset = engine.PRESETS[saved.activePreset] ? saved.activePreset : "";
      return engine.normalizeOptions(saved);
    } catch (_error) {
      return { ...engine.DEFAULTS };
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...state, activePreset }));
    } catch (_error) {
      // 保存できない環境でも、生成機能はそのまま使える。
    }
  }

  function randomSeed() {
    if (window.crypto && typeof window.crypto.getRandomValues === "function") {
      const values = new Uint32Array(1);
      window.crypto.getRandomValues(values);
      return (values[0] % 2147483645) + 1;
    }
    return ((state.seed * 48271) % 2147483646) + 1;
  }

  function setStatus(message, isError) {
    elements.status.textContent = message || "";
    elements.status.classList.toggle("is-error", Boolean(isError));
  }

  function track() {}

  function syncRangeOutputs() {
    elements.bodyOutput.value = String(state.body);
    elements.spikesOutput.value = String(state.spikes);
    elements.roughnessOutput.value = String(state.roughness);
    elements.dropletsOutput.value = String(state.droplets);
    elements.reachOutput.value = String(state.reach);
  }

  function syncColorLabels() {
    [elements.mainColor, elements.backColor, elements.accentColor].forEach((input) => {
      const label = input.closest("label");
      const small = label ? label.querySelector("small") : null;
      if (small) small.textContent = input.value.toUpperCase();
    });
  }

  function syncPresetButtons() {
    elements.presetButtons.forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.preset === activePreset));
    });
  }

  function syncColorFields() {
    elements.backColorField.hidden = state.colorCount < 2;
    elements.accentColorField.hidden = state.colorCount < 3;
  }

  function syncBackgroundControls() {
    const selected = elements.form.querySelector('input[name="background"]:checked');
    const value = selected ? selected.value : "transparent";
    state.background = value;
    elements.backgroundColor.disabled = value !== "custom";
    elements.stage.classList.toggle("is-transparent", value === "transparent");
  }

  function applyStateToUi() {
    elements.size.value = state.size;
    elements.colorCount.value = String(state.colorCount);
    elements.mainColor.value = state.colors[0].toLowerCase();
    elements.backColor.value = state.colors[1].toLowerCase();
    elements.accentColor.value = state.colors[2].toLowerCase();
    elements.backgroundColor.value = state.backgroundColor.toLowerCase();
    elements.body.value = String(state.body);
    elements.spikes.value = String(state.spikes);
    elements.roughness.value = String(state.roughness);
    elements.droplets.value = String(state.droplets);
    elements.reach.value = String(state.reach);
    elements.seed.value = String(state.seed);
    const backgroundRadio = elements.form.querySelector(`input[name="background"][value="${state.background}"]`);
    if (backgroundRadio) backgroundRadio.checked = true;
    syncRangeOutputs();
    syncColorLabels();
    syncPresetButtons();
    syncColorFields();
    syncBackgroundControls();
  }

  function scheduleRender(message) {
    if (frameId) cancelAnimationFrame(frameId);
    frameId = requestAnimationFrame(() => {
      frameId = 0;
      render(message);
    });
  }

  function render(message) {
    state = engine.normalizeOptions(state);
    currentResult = engine.renderSvg(state);
    elements.preview.innerHTML = currentResult.svg;
    const sizeLabel = engine.SIZE_PRESETS[state.size].label;
    elements.meta.value = `${currentResult.modeLabel} / ${sizeLabel} / ${state.colorCount}色 / No.${state.seed}`;
    elements.preview.setAttribute("aria-label", `作成中の${currentResult.modeLabel}。${sizeLabel}、${state.colorCount}色、形の番号${state.seed}`);
    syncColorFields();
    syncBackgroundControls();
    syncColorLabels();
    syncRangeOutputs();
    saveState();
    if (message) setStatus(message);
  }

  function setPreset(name) {
    const preset = engine.PRESETS[name];
    if (!preset) return;
    activePreset = name;
    state = { ...state, ...preset, preset: name };
    elements.body.value = String(state.body);
    elements.spikes.value = String(state.spikes);
    elements.roughness.value = String(state.roughness);
    elements.droplets.value = String(state.droplets);
    elements.reach.value = String(state.reach);
    syncPresetButtons();
    scheduleRender(`${preset.label}に変えました。`);
  }

  function readColors() {
    state.colors = [elements.mainColor.value, elements.backColor.value, elements.accentColor.value];
    syncColorLabels();
  }

  function downloadBlob(blob, fileName) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function svgFileText() {
    if (!currentResult) render();
    return `<?xml version="1.0" encoding="UTF-8"?>\n${currentResult.svg}\n`;
  }

  function copyTextFallback(text) {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const copied = document.execCommand("copy");
    area.remove();
    return copied;
  }

  elements.presetButtons.forEach((button) => {
    button.addEventListener("click", () => setPreset(button.dataset.preset));
  });

  elements.form.addEventListener("submit", (event) => event.preventDefault());

  elements.size.addEventListener("change", () => {
    state.size = elements.size.value;
    scheduleRender("画像サイズを変えました。");
  });

  elements.colorCount.addEventListener("change", () => {
    state.colorCount = Number(elements.colorCount.value);
    syncColorFields();
    scheduleRender("色の数を変えました。");
  });

  [elements.mainColor, elements.backColor, elements.accentColor].forEach((input) => {
    input.addEventListener("input", () => {
      readColors();
      scheduleRender();
    });
  });

  elements.form.querySelectorAll('input[name="background"]').forEach((input) => {
    input.addEventListener("change", () => {
      syncBackgroundControls();
      scheduleRender("背景を変えました。");
    });
  });

  elements.backgroundColor.addEventListener("input", () => {
    state.backgroundColor = elements.backgroundColor.value;
    scheduleRender();
  });

  const rangeBindings = [
    [elements.body, "body"],
    [elements.spikes, "spikes"],
    [elements.roughness, "roughness"],
    [elements.droplets, "droplets"],
    [elements.reach, "reach"],
  ];

  rangeBindings.forEach(([input, key]) => {
    input.addEventListener("input", () => {
      activePreset = "";
      state[key] = Number(input.value);
      syncPresetButtons();
      syncRangeOutputs();
      scheduleRender();
    });
  });

  elements.seed.addEventListener("change", () => {
    const value = Number(elements.seed.value);
    state.seed = Number.isFinite(value) ? value : engine.DEFAULTS.seed;
    scheduleRender("同じ設定なら、この番号で同じ形を再現できます。");
  });

  elements.newShape.addEventListener("click", () => {
    state.seed = randomSeed();
    elements.seed.value = String(state.seed);
    scheduleRender("別の形を作りました。");
    track("splash_regenerate", { preset: activePreset || "custom" });
  });

  elements.download.addEventListener("click", () => {
    try {
      const text = svgFileText();
      const fileName = `splash-${currentResult.mode}-${state.size}-${state.seed}.svg`;
      downloadBlob(new Blob([text], { type: "image/svg+xml;charset=utf-8" }), fileName);
      setStatus("SVGの保存を開始しました。");
      track("splash_svg_download", { size: state.size, colors: state.colorCount, preset: activePreset || "custom" });
    } catch (_error) {
      setStatus("SVGを保存できませんでした。もう一度お試しください。", true);
    }
  });

  elements.copy.addEventListener("click", async () => {
    const text = svgFileText();
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
      } else if (!copyTextFallback(text)) {
        throw new Error("COPY FAILED");
      }
      setStatus("SVGをコピーしました。");
      track("splash_svg_copy", { size: state.size, colors: state.colorCount });
    } catch (_error) {
      setStatus("コピーできませんでした。SVGで保存してください。", true);
    }
  });

  elements.reset.addEventListener("click", () => {
    activePreset = engine.DEFAULTS.preset;
    state = engine.normalizeOptions(engine.DEFAULTS);
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch (_error) {
      // localStorageが使えなくても初期化は続ける。
    }
    applyStateToUi();
    render("初期設定に戻しました。");
    track("splash_reset");
  });

  applyStateToUi();
  render();
})();
