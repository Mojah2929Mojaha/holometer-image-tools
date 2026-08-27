(() => {
  "use strict";

  const MAX_FILE_BYTES = 20 * 1024 * 1024;
  const MAX_SOURCE_EDGE = 1920;
  /* 1024pxの絵が16ドットなら1ドット64px。上限36だと自動検出が正しく64を
     出しても36に丸められ、28〜30ドットの細切れになっていた。
     粗いドット絵を取りこぼさない値まで上げる */
  const MAX_PIXEL_SIZE = 72;
  const MAX_EDIT_CELL_SIZE = 64;
  const AUTO_PALETTE_SAMPLE_EDGE = 512;
  const BATCH_MAX_IMAGES = 250;
  const BATCH_MAX_ZIP_BYTES = 150 * 1024 * 1024;
  const BATCH_MAX_EXTRACTED_BYTES = 600 * 1024 * 1024;
  const BATCH_MAX_IMAGE_PIXELS = 64_000_000;
  const MAX_EXPORT_PIXELS = 64_000_000;
  const BATCH_IMAGE_EXTENSIONS = /\.(png|jpe?g|webp|gif|bmp)$/i;
  const SPRITE_MAX_PIXELS = 64_000_000;
  const VIDEO_MAX_TOTAL_PIXELS = 200_000_000;
  const VIDEO_MAX_EDGE = 2048;
  const SMALL_ICON_DOT_SIZES = new Set([16, 32]);
  const SMALL_ICON_ALPHA_THRESHOLD = 112;
  const PRESET_STORAGE_KEY = "holometer.pixelMaker.presets.v1";
  const PRESET_SLOT_COUNT = 3;

  const palettes = {
    game: ["#0f380f", "#306230", "#8bac0f", "#9bbc0f"],
    retro: ["#1d1d1d", "#e60012", "#f7d038", "#ffffff", "#3a7bd5", "#3f9f5e", "#e77a12", "#9b59b6"],
    famicom: [
      "#7c7c7c", "#0000fc", "#0000bc", "#4428bc", "#940084", "#a80020", "#a81000", "#881400",
      "#503000", "#007800", "#006800", "#005800", "#004058", "#000000", "#bcbcbc", "#0078f8",
      "#0058f8", "#6844fc", "#d800cc", "#e40058", "#f83800", "#e45c10", "#ac7c00", "#00b800",
      "#00a800", "#00a844", "#008888", "#f8f8f8", "#3cbcfc", "#6888fc", "#9878f8", "#f878f8",
      "#f85898", "#f87858", "#fca044", "#f8b800", "#b8f818", "#58d854", "#58f898", "#00e8d8",
      "#787878", "#fcfcfc", "#a4e4fc", "#b8b8f8", "#d8b8f8", "#f8b8f8", "#f8a4c0", "#f0d0b0",
      "#fce0a8", "#f8d878", "#d8f878", "#b8f8b8", "#b8f8d8", "#00fcfc", "#f8d8f8"
    ]
  };

  /* 「ゲーム機風」の中で選ぶ機種。実機の色の決まり方が3種類とも違う。
     - GB : 4色固定
     - FC : 55色のマスターパレットから最も近い色を選ぶ
     - SFC: 固定パレットが無く15bit色(各chが32段階)なので、
            適応パレットを16色に絞ってから RGB555 に丸める */
  const gameHardwareSettings = {
    gb: {
      label: "ゲームボーイ",
      colors: 4,
      edge: 100,
      outline: "dark",
      description: "緑の4色だけで、携帯ゲームのように仕上げます。"
    },
    fc: {
      label: "ファミコン",
      colors: 32,
      edge: 40,
      outline: "off",
      description: "ファミコンで表示できる55色の中から、近い色だけを使って塗り直します。"
    },
    sfc: {
      label: "スーパーファミコン",
      colors: 16,
      edge: 20,
      outline: "off",
      description: "スーパーファミコンの色の刻み（15bit）に合わせ、16色までにまとめます。"
    }
  };

  const styleSettings = {
    refine: { pixel: 8, colors: 64, dither: "off", gridSnap: "auto", gridStabilize: true, accentKeep: false, flatFill: "soft", saturation: 0, contrast: 0, edge: 0, outline: "off" },
    craft: { pixel: 8, colors: 16, dither: "off", gridSnap: "auto", gridStabilize: true, accentKeep: true, flatFill: "soft", saturation: 0, contrast: 0, edge: 0, outline: "off" },
    auto: { pixel: 8, colors: 32, dither: "off", gridSnap: "auto", accentKeep: false, flatFill: "soft", saturation: 0, contrast: 0, edge: 0, outline: "off" },
    photo: { pixel: 4, colors: 128, dither: "off", gridSnap: "off", accentKeep: true, flatFill: "off", saturation: 0, contrast: 0, edge: 0, outline: "off" },
    native: { pixel: 4, dither: "off", gridSnap: "off", accentKeep: false, flatFill: "off", saturation: 0, contrast: 0, edge: 0, outline: "off" },
    "two-tone": { pixel: 8, dither: "off", gridSnap: "off", accentKeep: false, flatFill: "off", saturation: 0, contrast: 4, edge: 8, outline: "off", threshold: 58 },
    /* ゲーム機風は「元がドット絵風の画像を実機の色に落とす」用途が主なので、格子検出を既定にする。
       写真やイラストなど周期が見つからない画像では snapSourceGrid が null を返し、
       従来どおりドットの大きさで刻む動作に自動で戻る。 */
    game: { pixel: 8, colors: 4, dither: "off", gridSnap: "auto", accentKeep: false, flatFill: "off", saturation: 0, contrast: 0, edge: 100, outline: "dark" },
    retro: { pixel: 7, dither: "soft", gridSnap: "off", accentKeep: false, flatFill: "off", saturation: 0, contrast: 8, edge: 14, outline: "off" },
    custom: { pixel: 8, dither: "off", gridSnap: "off", accentKeep: false, flatFill: "off", saturation: 0, contrast: 0, edge: 8, outline: "off" },
    reference: { pixel: 8, dither: "off", gridSnap: "off", accentKeep: false, flatFill: "off", saturation: 0, contrast: 0, edge: 0, outline: "off" }
  };

  const DEFAULT_STYLE = "craft";

  const styleDescriptions = {
    refine: "崩れた格子を揃え、近い色のムラをまとめます。",
    craft: "細い線や差し色を残しながら、近い色の浮いた1ドットと色ムラを控えめにまとめます。",
    auto: "元画像のドット間隔を検出してグリッドを組み直し、近い色をまとめます。輪郭を優先する時は「サイズを指定」を使います。",
    photo: "色を多めに残し、写真の雰囲気を保ちます。",
    native: "色数を減らさず、元画像の色を保ったままドット化します。",
    "two-tone": "暗い色と明るい色の2色にまとめます。",
    game: "緑の4色だけで、携帯ゲームのように仕上げます。",
    retro: "明るい8色で、昔のゲーム画面のように仕上げます。",
    custom: "下の8色だけを使って仕上げます。",
    reference: "選んだ参考画像の配色で仕上げます。配色だけを借りるため、画像の内容は混ざりません。"
  };

  const defaultCustomColors = ["#08142e", "#0146ea", "#33b8ff", "#2fbf71", "#ffd166", "#ff6b9c", "#a56bff", "#f7f9ff"];

  const canvas = document.getElementById("pixelCanvas");
  const context = canvas?.getContext("2d", { alpha: true });
  const smallCanvas = document.createElement("canvas");
  const smallContext = smallCanvas.getContext("2d", { willReadFrequently: true });
  const paletteSourceCanvas = document.createElement("canvas");
  const paletteSourceContext = paletteSourceCanvas.getContext("2d", { willReadFrequently: true });
  const autoPaletteCache = new WeakMap();
  const stage = document.getElementById("pixelStage");
  const originalPreview = document.getElementById("originalPreview");
  const previewDivider = document.getElementById("previewDivider");
  const previewCompareRange = document.getElementById("previewCompareRange");
  const input = document.getElementById("imageInput");
  const emptyButton = document.getElementById("emptyButton");
  const changeImageButton = document.getElementById("changeImageButton");
  const resetButton = document.getElementById("resetButton");
  const saveButton = document.getElementById("saveButton");
  const exportScale = document.getElementById("exportScale");
  const statusMessage = document.getElementById("statusMessage");
  const stageMeta = document.getElementById("stageMeta");
  const styleHelp = document.getElementById("styleHelp");
  const pixelSize = document.getElementById("pixelSize");
  const colorCount = document.getElementById("colorCount");
  const pixelSizeOut = document.getElementById("pixelSizeOut");
  const directSamplingSettings = document.getElementById("directSamplingSettings");
  const directSamplingMode = document.getElementById("directSamplingMode");
  const gridSnapStatus = document.getElementById("gridSnapStatus");
  const gridSuggestButton = document.getElementById("gridSuggestButton");
  const cellColorSettings = document.getElementById("cellColorSettings");
  const colorCountOut = document.getElementById("colorCountOut");
  const palettePreview = document.getElementById("palettePreview");
  const paletteStatus = document.getElementById("paletteStatus");
  const paletteCopyButton = document.getElementById("paletteCopyButton");
  const paletteExportButton = document.getElementById("paletteExportButton");
  const palettePngButton = document.getElementById("palettePngButton");
  const referenceStyleButton = document.getElementById("referenceStyleButton");
  const referenceSettings = document.getElementById("referenceSettings");
  const referenceImageInput = document.getElementById("referenceImageInput");
  const referenceImageButton = document.getElementById("referenceImageButton");
  const referenceApplyButton = document.getElementById("referenceApplyButton");
  const referenceResult = document.getElementById("referenceResult");
  const referencePreview = document.getElementById("referencePreview");
  const referenceSummary = document.getElementById("referenceSummary");
  const referencePalettePreview = document.getElementById("referencePalettePreview");
  const referenceSizeToggle = document.getElementById("referenceSizeToggle");
  const referenceStatus = document.getElementById("referenceStatus");
  const presetStatus = document.getElementById("presetStatus");
  const twoToneSettings = document.getElementById("twoToneSettings");
  const customSettings = document.getElementById("customSettings");
  const gameSettings = document.getElementById("gameSettings");
  const outlineSettings = document.getElementById("outlineSettings");
  const inkColor = document.getElementById("inkColor");
  const paperColor = document.getElementById("paperColor");
  const toneThreshold = document.getElementById("toneThreshold");
  const toneThresholdOut = document.getElementById("toneThresholdOut");
  const saturationBoost = document.getElementById("saturationBoost");
  const saturationOut = document.getElementById("saturationOut");
  const contrastBoost = document.getElementById("contrastBoost");
  const edgeBoost = document.getElementById("edgeBoost");
  const contrastOut = document.getElementById("contrastOut");
  const edgeOut = document.getElementById("edgeOut");
  const customInputs = [...document.querySelectorAll(".custom-colors input")];
  const mainActions = document.querySelector(".main-actions");
  const editToggleButton = document.getElementById("editToggleButton");
  const editedNote = document.getElementById("editedNote");
  const returnSettingsButton = document.getElementById("returnSettingsButton");
  const settingsPanel = document.getElementById("settingsPanel");
  const pixelEditorDialog = document.getElementById("pixelEditorDialog");
  const pixelEditorTitle = document.getElementById("pixelEditorTitle");
  const cancelEditButton = document.getElementById("cancelEditButton");
  const editCanvas = document.getElementById("editCanvas");
  const editContext = editCanvas?.getContext("2d", { willReadFrequently: true });
  const editCanvasScroll = document.getElementById("editCanvasScroll");
  const editCanvasFrame = document.getElementById("editCanvasFrame");
  const editCursor = document.getElementById("editCursor");
  const editPalette = document.getElementById("editPalette");
  const editColorInput = document.getElementById("editColorInput");
  const paintEditButton = document.getElementById("paintEditButton");
  const fillEditButton = document.getElementById("fillEditButton");
  const eraseEditButton = document.getElementById("eraseEditButton");
  const panEditButton = document.getElementById("panEditButton");
  const undoEditButton = document.getElementById("undoEditButton");
  const redoEditButton = document.getElementById("redoEditButton");
  const fillEraseEditButton = document.getElementById("fillEraseEditButton");
  const colorEraseEditButton = document.getElementById("colorEraseEditButton");
  const editZoomOutButton = document.getElementById("editZoomOutButton");
  const editZoomValue = document.getElementById("editZoomValue");
  const editFitButton = document.getElementById("editFitButton");
  const editZoomInButton = document.getElementById("editZoomInButton");
  const editorHelp = document.getElementById("editorHelp");
  const editorStatus = document.getElementById("editorStatus");
  const finishEditButton = document.getElementById("finishEditButton");
  const editorDiscard = document.getElementById("editorDiscard");
  const continueEditButton = document.getElementById("continueEditButton");
  const discardEditButton = document.getElementById("discardEditButton");
  const zipInput = document.getElementById("zipInput");
  const zipLoadButton = document.getElementById("zipLoadButton");
  const zipExportButton = document.getElementById("zipExportButton");
  const spriteExportButton = document.getElementById("spriteExportButton");
  const spriteColumns = document.getElementById("spriteColumns");
  const batchMovieButton = document.getElementById("batchMovieButton");
  const batchGifButton = document.getElementById("batchGifButton");
  const batchMovieFps = document.getElementById("batchMovieFps");
  const batchMovieBackground = document.getElementById("batchMovieBackground");
  const batchProgress = document.getElementById("batchProgress");
  const batchStatus = document.getElementById("batchStatus");
  const batchCount = document.getElementById("batchCount");
  const batchCanvas = document.createElement("canvas");
  const batchSmallCanvas = document.createElement("canvas");
  const batchSmallContext = batchSmallCanvas.getContext("2d", { willReadFrequently: true });
  const conversionStats = document.getElementById("conversionStats");
  const logicalSizeStat = document.getElementById("logicalSizeStat");
  const actualColorsStat = document.getElementById("actualColorsStat");
  const tileGridStat = document.getElementById("tileGridStat");
  const uniqueTilesStat = document.getElementById("uniqueTilesStat");
  let sourceImage = null;
  let sourceObjectUrl = "";
  // Keep the before view independent from the image used by the converter.
  // Rendering may replace or release its working URL, but never the upload preview.
  let originalPreviewObjectUrl = "";
  let activeStyle = DEFAULT_STYLE;
  let previewMode = "after";
  let dither = "off";
  let gridSnap = "off";
  let detectedGridSize = 0;
  let appliedGridSize = 0;
  let backgroundCut = "keep";
  let gridSizeAdjusted = false;
  /* 確信度の門で捨てた候補を、消さずに覚えておく。写真を壊さないための門なので
     自動では採用しないが、実測では捨てた候補の方が正しいことがある
     （真値418ドットの画像で、採用値157に対し捨てた候補は426＝誤差+1.9%）。
     ユーザーが1タップで採用できるようにする。 */
  let uncertainGridBlock = 0;
  let gridConfidenceOverride = false;
  let gridFallbackReason = "";
  let cellColorSampling = "palette";
  let accentKeep = false;
  let skinToneKeep = false;
  let flatFill = "off";
  let outline = "off";
  let gameHardware = "gb";
  let outputDots = 0;  // 0 = 未指定（従来どおり格子検出／ドットの大きさで決める）
  let requestedCellSampling = "dominant";
  let toneBackground = "paper";
  let renderFrame = 0;
  let loadRequestId = 0;
  let isLoadingImage = false;
  let currentPaletteHex = [];
  let referenceImage = null;
  let referenceObjectUrl = "";
  let referencePalette = [];
  let referenceGridSize = 0;
  let referenceFileName = "";
  let referenceLoadRequestId = 0;
  let lastRender = { width: 0, height: 0, block: 0, paletteCount: 0, settingsKey: "" };
  let batchEntries = [];
  let batchZipName = "holometer-pixel-batch";
  let batchBusy = false;
  let batchDisabledState = [];
  let previewFitFrame = 0;

  const editor = {
    mode: "convert",
    entryMode: "convert",
    tool: "paint",
    color: "#0146ea",
    undo: [],
    redo: [],
    undoFloorDirty: false,
    stroke: null,
    lastCell: null,
    pointerId: null,
    pan: null,
    touches: new Map(),
    pinch: null,
    dirty: false,
    fit: true,
    cellSize: 8,
    cursorX: 0,
    cursorY: 0
  };

  function track() {}

  function setStatus(message, isError = false) {
    statusMessage.textContent = message;
    statusMessage.classList.toggle("is-error", isError);
  }

  /* 元画像と変換後を別々に contain すると、格子丸めで変換後だけ大きく見える。
     元画像の縦横比から1つの表示枠を計算し、両方へ同じ寸法を与える。 */
  function syncPreviewDisplaySize() {
    window.cancelAnimationFrame(previewFitFrame);
    previewFitFrame = window.requestAnimationFrame(() => {
      previewFitFrame = 0;
      if (!sourceImage || !stage.classList.contains("has-image")) {
        clearPreviewDisplaySize();
        return;
      }
      const stageWidth = stage.clientWidth;
      const stageHeight = stage.clientHeight;
      const sourceWidth = sourceImage.naturalWidth || sourceImage.width;
      const sourceHeight = sourceImage.naturalHeight || sourceImage.height;
      if (!stageWidth || !stageHeight || !sourceWidth || !sourceHeight) return;
      const scale = Math.min(stageWidth / sourceWidth, stageHeight / sourceHeight);
      const width = `${Math.max(1, Math.floor(sourceWidth * scale))}px`;
      const height = `${Math.max(1, Math.floor(sourceHeight * scale))}px`;
      canvas.style.width = width;
      canvas.style.height = height;
      originalPreview.style.width = width;
      originalPreview.style.height = height;
      if (previewDivider) {
        previewDivider.style.width = width;
        previewDivider.style.height = height;
      }
    });
  }

  function clearPreviewDisplaySize() {
    canvas?.style.removeProperty("width");
    canvas?.style.removeProperty("height");
    originalPreview?.style.removeProperty("width");
    originalPreview?.style.removeProperty("height");
    previewDivider?.style.removeProperty("width");
    previewDivider?.style.removeProperty("height");
  }

  const previewAttributeObserver = new MutationObserver(syncPreviewDisplaySize);
  previewAttributeObserver.observe(canvas, { attributes: true, attributeFilter: ["width", "height"] });
  previewAttributeObserver.observe(originalPreview, { attributes: true, attributeFilter: ["src"] });
  previewAttributeObserver.observe(stage, { attributes: true, attributeFilter: ["class"] });
  const previewResizeObserver = typeof ResizeObserver === "function" ? new ResizeObserver(syncPreviewDisplaySize) : null;
  if (previewResizeObserver) previewResizeObserver.observe(stage);
  else window.addEventListener("resize", syncPreviewDisplaySize);
  originalPreview.addEventListener("load", syncPreviewDisplaySize);

  function setPreviewMode(next, announce = true) {
    if (!["after", "before", "split"].includes(next)) return;
    previewMode = next;
    const showOriginal = next === "before";
    const showSplit = next === "split";
    stage.classList.toggle("show-original", showOriginal);
    stage.classList.toggle("compare-curtain", showSplit);
    canvas.setAttribute("aria-hidden", String(showOriginal));
    originalPreview.setAttribute("aria-hidden", String(next === "after"));
    syncPreviewDisplaySize();
    document.querySelectorAll("[data-preview-mode]").forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.previewMode === next));
    });
    if (announce && sourceImage) {
      setStatus(showOriginal ? "元画像を表示しています。" : showSplit ? "元画像と変換後を左右で比較しています。" : "変換後を表示しています。");
      track("pixel_preview_compare", { preview_mode: next });
    }
  }

  function setPreviewSplit(value) {
    const next = Math.max(0, Math.min(100, Number(value) || 0));
    const position = `${next}%`;
    stage.style.setProperty("--preview-split", position);
    previewDivider?.style.setProperty("--preview-split", position);
    if (previewCompareRange && Number(previewCompareRange.value) !== next) previewCompareRange.value = String(next);
  }

  function clamp(value) {
    return Math.max(0, Math.min(255, value));
  }

  function clamp01(value) {
    return Math.max(0, Math.min(1, value));
  }

  function hexToRgb(hex) {
    const value = Number.parseInt(hex.slice(1), 16);
    return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
  }

  function linearChannel(value) {
    const channel = clamp(value) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  }

  function rgbLightness(r, g, b) {
    const red = linearChannel(r);
    const green = linearChannel(g);
    const blue = linearChannel(b);
    const l = 0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue;
    const m = 0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue;
    const s = 0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue;
    return 0.2104542553 * Math.cbrt(l) + 0.793617785 * Math.cbrt(m) - 0.0040720468 * Math.cbrt(s);
  }

  function rgbToOklab(rgb) {
    const red = linearChannel(rgb[0]);
    const green = linearChannel(rgb[1]);
    const blue = linearChannel(rgb[2]);
    const l = 0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue;
    const m = 0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue;
    const s = 0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue;
    const ll = Math.cbrt(l);
    const mm = Math.cbrt(m);
    const ss = Math.cbrt(s);
    return [
      0.2104542553 * ll + 0.793617785 * mm - 0.0040720468 * ss,
      1.9779984951 * ll - 2.428592205 * mm + 0.4505937099 * ss,
      0.0259040371 * ll + 0.7827717662 * mm - 0.808675766 * ss
    ];
  }

  function oklabToRgb(lab) {
    const ll = lab[0] + 0.3963377774 * lab[1] + 0.2158037573 * lab[2];
    const mm = lab[0] - 0.1055613458 * lab[1] - 0.0638541728 * lab[2];
    const ss = lab[0] - 0.0894841775 * lab[1] - 1.291485548 * lab[2];
    const l = ll ** 3;
    const m = mm ** 3;
    const s = ss ** 3;
    const linear = [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s
    ];
    return linear.map((value) => clamp(255 * (value <= 0.0031308
      ? 12.92 * value
      : 1.055 * Math.max(0, value) ** (1 / 2.4) - 0.055)));
  }

  function adjustContrast(rgb, amount) {
    if (amount <= 0) return rgb;
    const lab = rgbToOklab(rgb);
    lab[0] = clamp01(0.5 + (lab[0] - 0.5) * (1 + amount * 1.45));
    return oklabToRgb(lab);
  }

  function adjustSaturation(rgb, amount) {
    if (amount <= 0) return rgb;
    const lab = rgbToOklab(rgb);
    const chroma = Math.hypot(lab[1], lab[2]);
    const position = clamp01((chroma - 0.03) / 0.05);
    const vividness = position * position * (3 - 2 * position);
    const factor = 1 + amount * 1.25 * vividness;
    lab[1] *= factor;
    lab[2] *= factor;
    return oklabToRgb(lab);
  }

  function makeColorBox(entries) {
    let population = 0;
    const mean = [0, 0, 0];
    for (const entry of entries) {
      population += entry.count;
      for (let channel = 0; channel < 3; channel += 1) mean[channel] += entry.lab[channel] * entry.count;
    }
    for (let channel = 0; channel < 3; channel += 1) mean[channel] /= population;
    const variance = [0, 0, 0];
    for (const entry of entries) {
      for (let channel = 0; channel < 3; channel += 1) {
        const distance = entry.lab[channel] - mean[channel];
        variance[channel] += distance * distance * entry.count;
      }
    }
    variance[0] *= 1.2;
    variance[1] *= 1.45;
    variance[2] *= 1.45;
    const channel = variance.indexOf(Math.max(...variance));
    return { entries, population, mean, channel, score: variance.reduce((sum, value) => sum + value, 0) };
  }

  function medianCutPalette(entries, count) {
    if (!entries.length) return [[0, 0, 0]];
    if (entries.length <= count) return entries.map((entry) => entry.rgb);
    const boxes = [makeColorBox([...entries])];
    while (boxes.length < count) {
      let splitIndex = -1;
      let bestScore = -1;
      boxes.forEach((box, index) => {
        if (box.entries.length > 1 && box.score > bestScore) {
          bestScore = box.score;
          splitIndex = index;
        }
      });
      if (splitIndex < 0) break;

      const box = boxes.splice(splitIndex, 1)[0];
      box.entries.sort((left, right) => left.lab[box.channel] - right.lab[box.channel]);
      const middleWeight = box.population / 2;
      let running = 0;
      let splitAt = Math.max(1, box.entries.length - 1);
      for (let index = 0; index < box.entries.length - 1; index += 1) {
        running += box.entries[index].count;
        if (running >= middleWeight) {
          splitAt = index + 1;
          break;
        }
      }
      boxes.push(makeColorBox(box.entries.slice(0, splitAt)), makeColorBox(box.entries.slice(splitAt)));
    }

    return boxes.map((box) => {
      let representative = box.entries[0];
      let bestDistance = Infinity;
      for (const entry of box.entries) {
        const dl = (entry.lab[0] - box.mean[0]) * 1.2;
        const da = entry.lab[1] - box.mean[1];
        const db = entry.lab[2] - box.mean[2];
        const distance = dl * dl + da * da + db * db;
        if (distance < bestDistance) {
          bestDistance = distance;
          representative = entry;
        }
      }
      return representative.rgb;
    });
  }

  function skinToneScore(rgb) {
    const [red, green, blue] = rgb.map((value) => clamp(value) / 255);
    const maximum = Math.max(red, green, blue);
    const minimum = Math.min(red, green, blue);
    const chroma = maximum - minimum;
    if (chroma < .08 || red <= blue * 1.06) return 0;

    let hue = 0;
    if (maximum === red) hue = ((green - blue) / chroma) % 6;
    else if (maximum === green) hue = (blue - red) / chroma + 2;
    else hue = (red - green) / chroma + 4;
    hue = (hue * 60 + 360) % 360;
    const lightness = (maximum + minimum) / 2;
    if (hue < 8 || hue > 55 || lightness < .18 || lightness > .94) return 0;

    const hueFit = 1 - Math.min(1, Math.abs(hue - 30) / 25);
    const lightFit = 1 - Math.min(1, Math.abs(lightness - .62) / .44);
    return hueFit * lightFit * Math.min(1, chroma / .55);
  }

  function preserveSkinTone(entries, palette) {
    if (!skinToneKeep || palette.length < 4) return palette;
    const population = entries.reduce((sum, entry) => sum + entry.count, 0);
    const minimumPixels = Math.max(2, Math.floor(population * .0005));
    const candidate = entries
      .filter((entry) => entry.count >= minimumPixels)
      .map((entry) => ({ entry, score: skinToneScore(entry.rgb) * Math.sqrt(entry.count) }))
      .filter((item) => item.score > 0)
      .sort((left, right) => right.score - left.score)[0]?.entry;
    if (!candidate || palette.some((color) => skinToneScore(color) > .35)) return palette;

    const paletteLabs = palette.map(rgbToOklab);
    const candidateLab = candidate.lab || rgbToOklab(candidate.rgb);
    const nearest = paletteLabs.reduce((best, lab) => Math.min(best, Math.hypot(
      (lab[0] - candidateLab[0]) * 1.2,
      lab[1] - candidateLab[1],
      lab[2] - candidateLab[2]
    )), Infinity);
    if (nearest < .035) return palette;

    const coverage = new Array(palette.length).fill(0);
    for (const entry of entries) {
      let winner = 0;
      let distance = Infinity;
      for (let index = 0; index < paletteLabs.length; index += 1) {
        const lab = paletteLabs[index];
        const nextDistance = Math.hypot((entry.lab[0] - lab[0]) * 1.2, entry.lab[1] - lab[1], entry.lab[2] - lab[2]);
        if (nextDistance < distance) {
          winner = index;
          distance = nextDistance;
        }
      }
      coverage[winner] += entry.count;
    }
    const replaceIndex = coverage
      .map((count, index) => ({ count, index, skin: skinToneScore(palette[index]) }))
      .filter((item) => item.skin < .35)
      .sort((left, right) => left.count - right.count)[0]?.index;
    if (replaceIndex == null) return palette;

    const next = palette.map((color) => [...color]);
    next[replaceIndex] = candidate.rgb;
    return next;
  }

  function adaptivePalette(values, alpha, count, preserveAccents = accentKeep) {
    const histogram = new Map();
    for (let index = 0; index < alpha.length; index += 1) {
      if (alpha[index] < 8) continue;
      const r = clamp(values[index * 3]);
      const g = clamp(values[index * 3 + 1]);
      const b = clamp(values[index * 3 + 2]);
      const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
      const entry = histogram.get(key) || { count: 0, r: 0, g: 0, b: 0 };
      entry.count += 1;
      entry.r += r;
      entry.g += g;
      entry.b += b;
      histogram.set(key, entry);
    }

    const entries = [...histogram.values()].map((entry) => {
      const rgb = [entry.r / entry.count, entry.g / entry.count, entry.b / entry.count];
      return { ...entry, rgb, lab: rgbToOklab(rgb) };
    });
    if (!entries.length) return [[0, 0, 0]];
    if (entries.length <= count) return entries.map((entry) => entry.rgb);
    if (!preserveAccents || count < 4) return preserveSkinTone(entries, medianCutPalette(entries, count));

    const reserve = Math.min(8, Math.max(1, Math.round(count * .125)));
    const selected = medianCutPalette(entries, count);
    const selectedLabs = selected.map(rgbToOklab);
    const population = entries.reduce((sum, entry) => sum + entry.count, 0);
    const minimumPixels = Math.max(2, Math.floor(population * .0002));
    const candidates = entries
      .filter((entry) => entry.count >= minimumPixels)
      .map((entry) => {
        let nearestDistance = Infinity;
        for (const lab of selectedLabs) {
          const dl = (entry.lab[0] - lab[0]) * 1.2;
          const da = entry.lab[1] - lab[1];
          const db = entry.lab[2] - lab[2];
          nearestDistance = Math.min(nearestDistance, Math.sqrt(dl * dl + da * da + db * db));
        }
        const chroma = Math.sqrt(entry.lab[1] * entry.lab[1] + entry.lab[2] * entry.lab[2]);
        const rarity = 1 - Math.min(1, entry.count / Math.max(1, population * .04));
        return { entry, nearestDistance, chroma, score: nearestDistance * (1 + chroma * 4) * (.7 + rarity * .6) };
      })
      .filter((candidate) => candidate.nearestDistance >= .045 && candidate.chroma >= .055)
      .sort((left, right) => right.score - left.score);

    let replacements = 0;
    for (const candidate of candidates) {
      if (replacements >= reserve) break;
      const lab = candidate.entry.lab;
      let pair = null;
      for (let left = 0; left < selectedLabs.length - 1; left += 1) {
        for (let right = left + 1; right < selectedLabs.length; right += 1) {
          const distance = Math.hypot(
            (selectedLabs[left][0] - selectedLabs[right][0]) * 1.2,
            selectedLabs[left][1] - selectedLabs[right][1],
            selectedLabs[left][2] - selectedLabs[right][2]
          );
          if (!pair || distance < pair.distance) pair = { left, right, distance };
        }
      }
      if (!pair || pair.distance > .065) break;
      const coverage = [0, 0];
      for (const entry of entries) {
        const leftDistance = Math.hypot((entry.lab[0] - selectedLabs[pair.left][0]) * 1.2, entry.lab[1] - selectedLabs[pair.left][1], entry.lab[2] - selectedLabs[pair.left][2]);
        const rightDistance = Math.hypot((entry.lab[0] - selectedLabs[pair.right][0]) * 1.2, entry.lab[1] - selectedLabs[pair.right][1], entry.lab[2] - selectedLabs[pair.right][2]);
        if (leftDistance < rightDistance) coverage[0] += entry.count;
        else coverage[1] += entry.count;
      }
      const replaceIndex = coverage[0] <= coverage[1] ? pair.left : pair.right;
      selected[replaceIndex] = candidate.entry.rgb;
      selectedLabs[replaceIndex] = lab;
      replacements += 1;
    }
    return preserveSkinTone(entries, selected);
  }

  /* AI補正用の色は、中央値分割を初期値にしてRGB重心へ収束させる。
     代表となる1色を選ぶだけだと、白背景や白髪が多い画像で肌色まで白側へ寄りやすい。
     5bitヒストグラムを重み付きで更新するため、全画素を何度も走査せず決定的に処理できる。 */
  function centroidPalette(values, alpha, count) {
    const histogram = new Map();
    for (let index = 0; index < alpha.length; index += 1) {
      if (alpha[index] < 8) continue;
      const r = clamp(values[index * 3]);
      const g = clamp(values[index * 3 + 1]);
      const b = clamp(values[index * 3 + 2]);
      const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
      const entry = histogram.get(key) || { count: 0, r: 0, g: 0, b: 0 };
      entry.count += 1;
      entry.r += r;
      entry.g += g;
      entry.b += b;
      histogram.set(key, entry);
    }

    const entries = [...histogram.values()].map((entry) => {
      const rgb = [entry.r / entry.count, entry.g / entry.count, entry.b / entry.count];
      return { ...entry, rgb, lab: rgbToOklab(rgb) };
    });
    if (!entries.length) return [[0, 0, 0]];
    const target = Math.max(1, Math.min(count, entries.length));
    let centroids = medianCutPalette(entries, target).map((color) => [...color]);

    for (let iteration = 0; iteration < 12; iteration += 1) {
      const sums = centroids.map(() => [0, 0, 0, 0]);
      for (const entry of entries) {
        let winner = 0;
        let bestDistance = Infinity;
        for (let index = 0; index < centroids.length; index += 1) {
          const centroid = centroids[index];
          const distance = (entry.rgb[0] - centroid[0]) ** 2
            + (entry.rgb[1] - centroid[1]) ** 2
            + (entry.rgb[2] - centroid[2]) ** 2;
          if (distance < bestDistance) {
            bestDistance = distance;
            winner = index;
          }
        }
        sums[winner][0] += entry.rgb[0] * entry.count;
        sums[winner][1] += entry.rgb[1] * entry.count;
        sums[winner][2] += entry.rgb[2] * entry.count;
        sums[winner][3] += entry.count;
      }

      let maximumMovement = 0;
      const next = centroids.map((centroid, index) => {
        const weight = sums[index][3];
        if (!weight) return centroid;
        const updated = [sums[index][0] / weight, sums[index][1] / weight, sums[index][2] / weight];
        maximumMovement = Math.max(maximumMovement,
          (updated[0] - centroid[0]) ** 2 + (updated[1] - centroid[1]) ** 2 + (updated[2] - centroid[2]) ** 2);
        return updated;
      });
      centroids = next;
      if (maximumMovement < 0.25) break;
    }
    return preserveSkinTone(entries, dedupePaletteColors(centroids.map((color) => color.map((value) => Math.round(value)))));
  }

  function autoPaletteForSource(image, count) {
    if (!image || !paletteSourceContext) return [[0, 0, 0]];
    let imageCache = autoPaletteCache.get(image);
    if (!imageCache) {
      imageCache = new Map();
      autoPaletteCache.set(image, imageCache);
    }
    const saturationValue = Number(saturationBoost.value);
    const contrastValue = Number(contrastBoost.value);
    const cacheKey = `${count}:${saturationValue}:${contrastValue}:${accentKeep ? 1 : 0}:${skinToneKeep ? 1 : 0}`;
    if (imageCache.has(cacheKey)) return imageCache.get(cacheKey);

    const imageWidth = image.naturalWidth || image.width;
    const imageHeight = image.naturalHeight || image.height;
    const scale = Math.min(1, AUTO_PALETTE_SAMPLE_EDGE / Math.max(imageWidth, imageHeight));
    const width = Math.max(1, Math.round(imageWidth * scale));
    const height = Math.max(1, Math.round(imageHeight * scale));
    paletteSourceCanvas.width = width;
    paletteSourceCanvas.height = height;
    paletteSourceContext.clearRect(0, 0, width, height);
    paletteSourceContext.imageSmoothingEnabled = true;
    paletteSourceContext.imageSmoothingQuality = "high";
    paletteSourceContext.drawImage(image, 0, 0, width, height);

    const pixels = paletteSourceContext.getImageData(0, 0, width, height).data;
    const alpha = new Uint8Array(width * height);
    const values = new Float32Array(width * height * 3);
    const saturationAmount = saturationValue / 100;
    const contrastAmount = contrastValue / 100;
    for (let index = 0; index < width * height; index += 1) {
      const offset = index * 4;
      alpha[index] = pixels[offset + 3];
      const original = [pixels[offset], pixels[offset + 1], pixels[offset + 2]];
      const contrasted = contrastAmount > 0 ? adjustContrast(original, contrastAmount) : original;
      const adjusted = saturationAmount > 0 ? adjustSaturation(contrasted, saturationAmount) : contrasted;
      values[index * 3] = adjusted[0];
      values[index * 3 + 1] = adjusted[1];
      values[index * 3 + 2] = adjusted[2];
    }
    const palette = adaptivePalette(values, alpha, count);
    imageCache.set(cacheKey, palette);
    return palette;
  }

  function stableAutoPalette(count) {
    return autoPaletteForSource(sourceImage, count);
  }

  function renderSettingsKey() {
    return JSON.stringify([
      activeStyle,
      pixelSize.value,
      colorCount.value,
      dither,
      flatFill,
      outline,
      toneBackground,
      inkColor.value,
      paperColor.value,
      toneThreshold.value,
      saturationBoost.value,
      contrastBoost.value,
      edgeBoost.value,
      customInputs.map((input) => input.value),
      gridSnap,
      backgroundCut,
      accentKeep,
      skinToneKeep,
      gameHardware,
      outputDots,
      cellColorSampling,
      requestedCellSampling,
      referencePalette.map(rgbToHex)
    ]);
  }

  function restoreSettingsKey(settingsKey) {
    try {
      const [style, pixel, colors, savedDither, savedFlatFill, savedOutline, savedBackground, ink, paper, threshold, saturation, contrast, edge, custom, savedGridSnap, savedBackgroundCut, savedAccentKeep, savedSkinToneKeep, savedGameHardware, savedOutputDots, savedCellColorSampling, savedRequestedCellSampling, savedReferencePalette] = JSON.parse(settingsKey);
      const restoredGameHardware = gameHardwareSettings[savedGameHardware]
        ? savedGameHardware
        : (gameHardwareSettings[savedSkinToneKeep] ? savedSkinToneKeep : null);
      if (restoredGameHardware && gameHardwareSettings[restoredGameHardware]) gameHardware = restoredGameHardware;
      if (Array.isArray(savedReferencePalette)) {
        referencePalette = savedReferencePalette
          .filter((color) => /^#[0-9a-f]{6}$/i.test(color))
          .slice(0, 512)
          .map(hexToRgb);
      }
      activeStyle = style === "reference" && !referencePalette.length ? DEFAULT_STYLE : style;
      pixelSize.value = pixel;
      colorCount.value = colors;
      dither = savedDither;
      flatFill = savedFlatFill;
      gridSnap = savedGridSnap || styleSettings[style]?.gridSnap || "off";
      backgroundCut = savedBackgroundCut === "auto" ? "auto" : "keep";
      outputDots = Number.isFinite(savedOutputDots) ? savedOutputDots : 0;
      cellColorSampling = savedCellColorSampling === "source" ? "source" : "palette";
      requestedCellSampling = ["dominant", "center", "average", "median"].includes(savedRequestedCellSampling)
        ? savedRequestedCellSampling
        : "dominant";
      accentKeep = savedAccentKeep ?? styleSettings[style]?.accentKeep ?? false;
      skinToneKeep = typeof savedSkinToneKeep === "boolean" ? savedSkinToneKeep : false;
      outline = savedOutline;
      toneBackground = savedBackground;
      inkColor.value = ink;
      paperColor.value = paper;
      toneThreshold.value = threshold;
      saturationBoost.value = saturation;
      contrastBoost.value = contrast;
      edgeBoost.value = edge;
      customInputs.forEach((input, index) => { if (custom[index]) input.value = custom[index]; });
      updateControlState();
    } catch (error) {
      console.error("[PIXEL MAKER SETTINGS RESTORE]", error);
    }
  }

  function palettePopulations(values, alpha, palette) {
    const counts = new Array(palette.length).fill(0);
    const labs = palette.map(rgbToOklab);
    const cache = new Map();
    for (let index = 0; index < alpha.length; index += 1) {
      if (alpha[index] < 8) continue;
      const red = clamp(values[index * 3]) >> 3;
      const green = clamp(values[index * 3 + 1]) >> 3;
      const blue = clamp(values[index * 3 + 2]) >> 3;
      const key = (red << 10) | (green << 5) | blue;
      let best = cache.get(key);
      if (best === undefined) {
        const lab = rgbToOklab([red * 8 + 4, green * 8 + 4, blue * 8 + 4]);
        let distance = Infinity;
        best = 0;
        for (let candidate = 0; candidate < labs.length; candidate += 1) {
          const dl = (lab[0] - labs[candidate][0]) * 1.2;
          const da = lab[1] - labs[candidate][1];
          const db = lab[2] - labs[candidate][2];
          const current = dl * dl + da * da + db * db;
          if (current < distance) { distance = current; best = candidate; }
        }
        cache.set(key, best);
      }
      counts[best] += 1;
    }
    return counts;
  }

  function paletteMatcher(palette, protectNeutral = false) {
    const candidates = palette.map((rgb) => ({ rgb, lab: rgbToOklab(rgb) }));
    const cache = new Map();
    return (rgb) => {
      const redBin = clamp(rgb[0]) >> 3;
      const greenBin = clamp(rgb[1]) >> 3;
      const blueBin = clamp(rgb[2]) >> 3;
      const key = (redBin << 10) | (greenBin << 5) | blueBin;
      if (cache.has(key)) return cache.get(key);
      const lab = rgbToOklab([redBin * 8 + 4, greenBin * 8 + 4, blueBin * 8 + 4]);
      let result = candidates[0].rgb;
      let distance = Infinity;
      const sourceChroma = Math.hypot(lab[1], lab[2]);
      for (const candidate of candidates) {
        const dl = (lab[0] - candidate.lab[0]) * 1.2;
        const da = lab[1] - candidate.lab[1];
        const db = lab[2] - candidate.lab[2];
        const candidateChroma = Math.hypot(candidate.lab[1], candidate.lab[2]);
        const chromaGrowth = protectNeutral && sourceChroma < 0.055
          ? Math.max(0, candidateChroma - sourceChroma - 0.006)
          : 0;
        const current = dl * dl + da * da + db * db + chromaGrowth * chromaGrowth * 12;
        if (current < distance) {
          distance = current;
          result = candidate.rgb;
        }
      }
      cache.set(key, result);
      return result;
    };
  }

  /* にじみ色の抑制。

     白い背景と黒いフチの間には、AIのぼかしが作った中間色が残る。これは
     「似た色」ではないので mergeSimilarPaletteColors では消えず、パレットの
     正式な1色として生き残ってしまう（実測: 真値5色の絵で、出力63色のうち
     35色が真値に無い色。上位は rgb(232,232,231) のような薄いグレー）。

     見分け方は色だけでは足りない。ドット絵には意図した中間色（陰影）も
     あるからだ。にじみは「2色の間に挟まれ、かつその2色の境界にしか出ない」。
     そこで、色空間で2色を結ぶ線の上に乗っていることと、画素の大半がその
     2色に隣接していることの両方を条件にする。
     考え方は PixelRefiner（MIT）の「縁の汚染色を差し替え」に近い。 */
  const BLEND_MAX_SHARE = 0.06;      // これより多い色は面として使われている
  const BLEND_MAX_OFFSET = 0.035;    // 2色を結ぶ線からの距離（OkLab）
  const BLEND_MIN_ADJACENCY = 0.85;  // 画素のうち、その2色に隣接している割合
  const BLEND_MIN_POSITION = 0.08;   // 端に寄ったにじみも拾う（実測 #d9d9d9 は白寄り87%）
  const BLEND_MAX_COLORS = 96;       // 走査対象の色数上限（重くしないため）
  /* にじみは必ず「目立つ2色」の間にできる。端点を総当たりすると色数の3乗になり、
     102×100ドットでも600ms近くかかっていた。端点は上位色だけに絞る。 */
  const BLEND_MAX_ENDPOINTS = 12;

  function mergeSnappedCellColors(data, width, height) {
    window.HolometerPaletteEngine.mergeSnappedCellColors(data, width, height, flatFill);
  }

  function suppressBlendColors(data, width, height) {
    const total = width * height;
    /* 色ごとに画像全体を走査すると、ドット数が増えたときに重くなる。
       先に色→画素番号の一覧を作り、判定は自分の画素だけ見る。 */
    const buckets = new Map();
    for (let index = 0; index < total; index += 1) {
      const offset = index * 4;
      if (data[offset + 3] < 8) continue;
      const key = (data[offset] << 16) | (data[offset + 1] << 8) | data[offset + 2];
      let bucket = buckets.get(key);
      if (!bucket) { bucket = []; buckets.set(key, bucket); }
      bucket.push(index);
    }
    if (buckets.size < 3) return;
    let opaque = 0;
    for (const bucket of buckets.values()) opaque += bucket.length;
    const entries = [...buckets.entries()]
      .map(([key, bucket]) => ({
        key,
        bucket,
        count: bucket.length,
        rgb: [(key >> 16) & 255, (key >> 8) & 255, key & 255]
      }))
      .sort((left, right) => right.count - left.count)
      .slice(0, BLEND_MAX_COLORS);
    for (const entry of entries) entry.lab = rgbToOklab(entry.rgb);

    const endpoints = entries.slice(0, BLEND_MAX_ENDPOINTS);
    const remap = new Map();
    for (const candidate of entries) {
      if (candidate.count / opaque > BLEND_MAX_SHARE) continue;
      let best = null;
      for (const first of endpoints) {
        if (first.key === candidate.key || first.count <= candidate.count) continue;
        for (const second of endpoints) {
          if (second.key === candidate.key || second.key === first.key) continue;
          if (second.count <= candidate.count) continue;
          const ax = second.lab[0] - first.lab[0];
          const ay = second.lab[1] - first.lab[1];
          const az = second.lab[2] - first.lab[2];
          const lengthSquared = ax * ax + ay * ay + az * az;
          if (lengthSquared <= 1e-9) continue;
          const bx = candidate.lab[0] - first.lab[0];
          const by = candidate.lab[1] - first.lab[1];
          const bz = candidate.lab[2] - first.lab[2];
          const position = (bx * ax + by * ay + bz * az) / lengthSquared;
          if (position < BLEND_MIN_POSITION || position > 1 - BLEND_MIN_POSITION) continue;
          const dx = bx - ax * position;
          const dy = by - ay * position;
          const dz = bz - az * position;
          const gap = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (gap > BLEND_MAX_OFFSET) continue;
          if (!best || gap < best.gap) best = { gap, first, second, position };
        }
      }
      if (!best) continue;
      /* 空間的な裏取り: にじみなら、その画素は必ず2色の境目にある */
      let touching = 0;
      for (const index of candidate.bucket) {
        const x = index % width;
        const y = (index - x) / width;
        let neighbour = false;
        if (x > 0) neighbour = neighbour || matchesPair(data, index - 1, best);
        if (!neighbour && x < width - 1) neighbour = matchesPair(data, index + 1, best);
        if (!neighbour && y > 0) neighbour = matchesPair(data, index - width, best);
        if (!neighbour && y < height - 1) neighbour = matchesPair(data, index + width, best);
        if (neighbour) touching += 1;
      }
      if (touching / candidate.count < BLEND_MIN_ADJACENCY) continue;
      remap.set(candidate.key, best.position < 0.5 ? best.first.rgb : best.second.rgb);
    }
    if (!remap.size) return;
    for (const [key, replacement] of remap) {
      for (const index of buckets.get(key)) {
        const offset = index * 4;
        data[offset] = replacement[0];
        data[offset + 1] = replacement[1];
        data[offset + 2] = replacement[2];
      }
    }
  }

  function matchesPair(data, index, best) {
    const offset = index * 4;
    if (data[offset + 3] < 8) return false;
    const key = (data[offset] << 16) | (data[offset + 1] << 8) | data[offset + 2];
    return key === best.first.key || key === best.second.key;
  }

  const BG_MATCH_DISTANCE = 0.10;   // 背景と同じとみなす距離（OkLab）
  const BG_FRINGE_DISTANCE = 0.22;  // 縁に残った中間色を掃除する距離

  function removeFlatBackground(context, width, height) {
    if (width < 3 || height < 3) return;
    const image = context.getImageData(0, 0, width, height);
    const data = image.data;
    /* 背景色は四隅の多数決。1隅だけ被写体が寄っていても巻き込まれない */
    const corners = [0, width - 1, (height - 1) * width, height * width - 1];
    const tally = new Map();
    for (const index of corners) {
      const offset = index * 4;
      if (data[offset + 3] < 8) continue;
      const key = `${data[offset]},${data[offset + 1]},${data[offset + 2]}`;
      tally.set(key, (tally.get(key) || 0) + 1);
    }
    if (!tally.size) return;
    const background = [...tally.entries()].sort((left, right) => right[1] - left[1])[0][0]
      .split(",").map(Number);
    const backgroundLab = rgbToOklab(background);
    const distance = (offset) => {
      const lab = rgbToOklab([data[offset], data[offset + 1], data[offset + 2]]);
      const dl = lab[0] - backgroundLab[0];
      const da = lab[1] - backgroundLab[1];
      const db = lab[2] - backgroundLab[2];
      return Math.sqrt(dl * dl + da * da + db * db);
    };

    const visited = new Uint8Array(width * height);
    const queue = [];
    for (let x = 0; x < width; x += 1) {
      queue.push(x, (height - 1) * width + x);
    }
    for (let y = 0; y < height; y += 1) {
      queue.push(y * width, y * width + width - 1);
    }
    let cut = 0;
    while (queue.length) {
      const index = queue.pop();
      if (index < 0 || index >= width * height || visited[index]) continue;
      visited[index] = 1;
      const offset = index * 4;
      if (data[offset + 3] < 8) continue;
      if (distance(offset) > BG_MATCH_DISTANCE) continue;
      data[offset + 3] = 0;
      cut += 1;
      const x = index % width;
      const y = (index - x) / width;
      if (x > 0) queue.push(index - 1);
      if (x < width - 1) queue.push(index + 1);
      if (y > 0) queue.push(index - width);
      if (y < height - 1) queue.push(index + width);
    }
    if (!cut) return;

    /* 縁に残った中間色の掃除。1周だけ行い、削りすぎないようにする */
    const fringe = [];
    for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
      const index = y * width + x;
      const offset = index * 4;
      if (data[offset + 3] < 8) continue;
      let touchesHole = false;
      for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
        if (data[(ny * width + nx) * 4 + 3] < 8) { touchesHole = true; break; }
      }
      if (touchesHole && distance(offset) < BG_FRINGE_DISTANCE) fringe.push(index);
    }
    for (const index of fringe) data[index * 4 + 3] = 0;
    context.putImageData(image, 0, 0);
  }


  function mergeSimilarPaletteColors(palette, weights) {
    return window.HolometerPaletteEngine.mergeSimilarPaletteColors(palette, weights, flatFill);
  }

  function gridAnalysisPixels(data, width, height, structured = usesStructuredGrid()) {
    const alpha = new Uint8Array(width * height);
    const values = new Float32Array(width * height * 3);
    for (let index = 0; index < alpha.length; index += 1) {
      const offset = index * 4;
      alpha[index] = data[offset + 3];
      values[index * 3] = data[offset];
      values[index * 3 + 1] = data[offset + 1];
      values[index * 3 + 2] = data[offset + 2];
    }
    /* 解析用の量子化は「格子を見つける」ためのもので、出力の色数とは別の話。
       連動させると、4色を選んだだけで格子検出の結果まで変わってしまう
       （実測: 2色の絵で 4色指定だと 59×33、8色指定だと 60×34 になった）。
       輪郭を拾うのに必要な下限を確保する。 */
    const requestedColors = Number(colorCount.value);
    const analysisColorCount = structured
      ? Math.min(64, Math.max(16, requestedColors))
      : Math.min(16, Math.max(8, requestedColors));
    const palette = structured
      ? centroidPalette(values, alpha, analysisColorCount)
      : adaptivePalette(values, alpha, analysisColorCount, false);
    const pick = paletteMatcher(palette);
    const output = new Uint8ClampedArray(data.length);
    for (let index = 0; index < alpha.length; index += 1) {
      const offset = index * 4;
      if (alpha[index] < 8) continue;
      const color = pick([data[offset], data[offset + 1], data[offset + 2]]);
      output[offset] = color[0];
      output[offset + 1] = color[1];
      output[offset + 2] = color[2];
      output[offset + 3] = alpha[index];
    }
    return output;
  }

  function gridProfiles(data, width, height) {
    const tones = new Float32Array(width * height);
    for (let index = 0; index < tones.length; index += 1) {
      const offset = index * 4;
      if (data[offset + 3] < 8) continue;
      const r = (data[offset] >> 4) * 17;
      const g = (data[offset + 1] >> 4) * 17;
      const b = (data[offset + 2] >> 4) * 17;
      tones[index] = r * 0.299 + g * 0.587 + b * 0.114;
    }
    const columns = new Float64Array(width);
    const rows = new Float64Array(height);
    for (let y = 0; y < height; y += 1) for (let x = 1; x < width - 1; x += 1) {
      columns[x] += Math.abs(tones[y * width + x + 1] - tones[y * width + x - 1]);
    }
    for (let x = 0; x < width; x += 1) for (let y = 1; y < height - 1; y += 1) {
      rows[y] += Math.abs(tones[(y + 1) * width + x] - tones[(y - 1) * width + x]);
    }
    return { columns, rows };
  }

  function gridLineCandidate(keys, width, height, histogram, dominantKey) {
    if (activeStyle !== "refine" || !dominantKey) return null;
    const dominant = histogram.get(dominantKey)?.rgba;
    if (!dominant) return null;
    const brightness = (rgb) => rgb[0] * .299 + rgb[1] * .587 + rgb[2] * .114;
    const dominantBrightness = brightness(dominant);
    const runs = new Map();
    const addRun = (key, length) => {
      if (key === dominantKey || length < 2) return;
      runs.set(key, Math.max(runs.get(key) || 0, length));
    };

    for (let y = 0; y < height; y += 1) {
      let start = 0;
      for (let x = 1; x <= width; x += 1) {
        if (x === width || keys[y * width + x] !== keys[y * width + start]) {
          addRun(keys[y * width + start], x - start);
          start = x;
        }
      }
    }
    for (let x = 0; x < width; x += 1) {
      let start = 0;
      for (let y = 1; y <= height; y += 1) {
        if (y === height || keys[y * width + x] !== keys[start * width + x]) {
          addRun(keys[start * width + x], y - start);
          start = y;
        }
      }
    }

    return [...runs.entries()]
      .map(([key, run]) => ({ key, run, entry: histogram.get(key) }))
      .filter(({ run, entry }) => entry
        && run >= Math.max(2, Math.ceil(Math.min(width, height) * .7))
        && brightness(entry.rgba) < dominantBrightness - 24)
      .sort((left, right) => right.run - left.run || right.entry.count - left.entry.count)[0]?.entry || null;
  }

  function estimateGridStep(profile) {
    if (profile.length < 8) return null;
    let maximum = 0;
    for (const value of profile) maximum = Math.max(maximum, value);
    if (!maximum) return null;
    const peaks = [];
    const threshold = maximum * 0.2;
    for (let index = 1; index < profile.length - 1; index += 1) {
      if (profile[index] > threshold && profile[index] > profile[index - 1] && profile[index] > profile[index + 1]) peaks.push(index);
    }
    const clean = [];
    for (const peak of peaks) if (!clean.length || peak - clean[clean.length - 1] > 3) clean.push(peak);
    if (clean.length < 4) return null;
    const differences = [];
    for (let index = 1; index < clean.length; index += 1) differences.push(clean[index] - clean[index - 1]);
    differences.sort((left, right) => left - right);
    const step = differences[Math.floor(differences.length / 2)];
    return step >= 2 ? step : null;
  }

  /* estimateGridStep はピーク間隔の中央値を採るため、弱い境界を取りこぼすと
     真のピッチの2倍・3倍を返す（平坦な面が多いアニメ調の画像で起きやすい）。
     間を割った位置にもエッジが残っているなら、そちらが本当のピッチとみなす。 */
  function refineGridStep(profile, step) {
    if (!step || step < 6 || !profile.length) return step;
    let total = 0;
    for (const value of profile) total += value;
    const mean = total / profile.length;
    if (mean <= 0) return step;
    const peakAt = (position) => {
      let peak = 0;
      for (let offset = -1; offset <= 1; offset += 1) {
        const value = profile[position + offset] || 0;
        if (value > peak) peak = value;
      }
      return peak;
    };
    for (const divisor of [3, 2]) {
      const candidate = step / divisor;
      if (candidate < 3) continue;
      let boundary = 0;
      let boundaryCount = 0;
      let inside = 0;
      let insideCount = 0;
      for (let k = 1; k * candidate < profile.length - 1; k += 1) {
        if (k % divisor === 0) continue;  // 既に検出できている境界は数えない
        boundary += peakAt(Math.round(k * candidate));
        boundaryCount += 1;
        const middle = Math.round((k + 0.5) * candidate);
        if (middle < profile.length - 1) {
          inside += peakAt(middle);
          insideCount += 1;
        }
      }
      if (boundaryCount < 3 || !insideCount) continue;
      const boundaryMean = boundary / boundaryCount;
      const insideMean = inside / insideCount;
      /* 実画像はどこにもテクスチャの反応があるため、強さの絶対値では判定できない。
         境界候補が「ドットの内側」よりはっきり強い時だけ本物の境界とみなす。
         こうすると、雑音の多い画像で不要に細かく割ってざらつくのを防げる。 */
      if (boundaryMean > mean && boundaryMean > insideMean * 2) return candidate;
    }
    return step;
  }

  /* にじみのない鮮明な格子では、境界のエッジが同じ値2つの「台地」になり、
     estimateGridStep の「両隣より大きい」判定にどこも当てはまらず null になる。
     台地をひとつの山として数え直すことで、その場合だけ救う。
     既に検出できている画像には触れないので、動いているものは変わらない。 */
  function estimateGridStepPlateau(profile) {
    const length = profile.length;
    if (length < 8) return null;
    let maximum = 0;
    for (const value of profile) if (value > maximum) maximum = value;
    if (!maximum) return null;
    const threshold = maximum * 0.2;
    const centres = [];
    let index = 1;
    while (index < length - 1) {
      const value = profile[index];
      if (value <= threshold || value < profile[index - 1]) { index += 1; continue; }
      let end = index;
      while (end + 1 < length - 1 && profile[end + 1] === value) end += 1;
      if (end > index && profile[end + 1] <= value) centres.push((index + end) / 2);
      index = end + 1;
    }
    const clean = [];
    for (const centre of centres) {
      if (!clean.length || centre - clean[clean.length - 1] > 3) clean.push(centre);
    }
    if (clean.length < 4) return null;
    const differences = [];
    for (let i = 1; i < clean.length; i += 1) differences.push(clean[i] - clean[i - 1]);
    differences.sort((left, right) => left - right);
    const step = differences[Math.floor(differences.length / 2)];
    return step >= 2 ? step : null;
  }

  /* 周期をピークの間隔から求めると、ノイズで山が乱立した時に間隔の中央値が
     潰れる（実測: ノイズ±20で山が31本→228本、32pxの格子を8pxと誤検出）。
     自己相関なら、個々の山ではなく全体の繰り返し方を見るので影響を受けにくい。
     倍音（2倍・3倍のずらし幅）も高くなるため、最大値に近いものの中で
     最小のずらし幅を基本周期として採る。 */
  function estimateGridStepByPeriod(profile) {
    const length = profile.length;
    if (length < 32) return null;
    let sum = 0;
    for (const value of profile) sum += value;
    const mean = sum / length;
    let variance = 0;
    for (const value of profile) { const d = value - mean; variance += d * d; }
    if (variance <= 0) return null;
    const normaliser = variance / length;
    const maximumLag = Math.min(200, Math.floor(length / 4));
    const scores = [];
    for (let lag = 2; lag <= maximumLag; lag += 1) {
      let total = 0;
      for (let index = 0; index + lag < length; index += 1) {
        total += (profile[index] - mean) * (profile[index + lag] - mean);
      }
      scores.push((total / (length - lag)) / normaliser);
    }
    /* 実画像のプロファイルは滑らかなので、ずらし幅が小さいほど相関が高い。
       全体の最大値を採ると必ず lag=2 になってしまうため、
       「山になっている」ラグだけを候補にする。周期はその中の最小値。 */
    let best = 0;
    const peaks = [];
    for (let i = 1; i < scores.length - 1; i += 1) {
      if (scores[i] > scores[i - 1] && scores[i] >= scores[i + 1]) {
        peaks.push({ score: scores[i], lag: i + 2 });
        if (scores[i] > best) best = scores[i];
      }
    }
    if (!peaks.length || best <= 0.15) return null;
    for (const peak of peaks) {
      if (peak.score >= best * 0.85) return peak.lag >= 2 ? peak.lag : null;
    }
    return null;
  }

  function resolveGridStep(xStep, yStep) {
    if (xStep && yStep) {
      const ratio = Math.max(xStep, yStep) / Math.min(xStep, yStep);
      return ratio > 1.8 ? Math.min(xStep, yStep) : (xStep + yStep) / 2;
    }
    return xStep || yStep || null;
  }

  /* 参考画像は内容ではなく「配色」と「規則的な格子」だけを読む。
     元画像と合成しないため、人物や作品の形が変換結果へ混ざることはない。 */
  function analyzeReferenceStyle(image) {
    const imageWidth = image.naturalWidth || image.width;
    const imageHeight = image.naturalHeight || image.height;
    if (!imageWidth || !imageHeight) throw new Error("REFERENCE SIZE INVALID");

    const analysis = document.createElement("canvas");
    const scale = Math.min(1, 1024 / Math.max(imageWidth, imageHeight));
    analysis.width = Math.max(8, Math.round(imageWidth * scale));
    analysis.height = Math.max(8, Math.round(imageHeight * scale));
    const analysisContext = analysis.getContext("2d", { willReadFrequently: true });
    analysisContext.imageSmoothingEnabled = false;
    analysisContext.drawImage(image, 0, 0, analysis.width, analysis.height);
    const source = analysisContext.getImageData(0, 0, analysis.width, analysis.height);

    const alpha = new Uint8Array(analysis.width * analysis.height);
    const values = new Float32Array(analysis.width * analysis.height * 3);
    for (let index = 0; index < alpha.length; index += 1) {
      const offset = index * 4;
      alpha[index] = source.data[offset + 3];
      values[index * 3] = source.data[offset];
      values[index * 3 + 1] = source.data[offset + 1];
      values[index * 3 + 2] = source.data[offset + 2];
    }
    const requestedColors = Math.max(2, Math.min(64, Number(colorCount.value) || 16));
    const palette = dedupePaletteColors(adaptivePalette(values, alpha, requestedColors, false))
      .sort((left, right) => rgbLightness(...left) - rgbLightness(...right));

    const gridPixels = gridAnalysisPixels(source.data, analysis.width, analysis.height, true);
    const profiles = gridProfiles(gridPixels, analysis.width, analysis.height);
    const columnPeriod = estimateGridStepByPeriod(profiles.columns);
    const rowPeriod = estimateGridStepByPeriod(profiles.rows);
    const columnPeak = estimateGridStep(profiles.columns) ?? estimateGridStepPlateau(profiles.columns);
    const rowPeak = estimateGridStep(profiles.rows) ?? estimateGridStepPlateau(profiles.rows);
    const peakRatio = columnPeak && rowPeak
      ? Math.max(columnPeak, rowPeak) / Math.min(columnPeak, rowPeak)
      : Infinity;
    const alignedPeaks = peakRatio <= 1.15;
    const step = resolveGridStep(
      alignedPeaks ? columnPeak ?? columnPeriod : columnPeriod ?? columnPeak,
      alignedPeaks ? rowPeak ?? rowPeriod : rowPeriod ?? rowPeak
    );

    let gridSize = 0;
    if (step && step >= 2 && step <= Math.min(analysis.width, analysis.height) / 2) {
      const periodicity = Math.min(
        gridPeriodicity(profiles.columns, step),
        gridPeriodicity(profiles.rows, step)
      );
      const phaseAlignment = Math.min(
        gridPhaseAlignment(profiles.columns, step),
        gridPhaseAlignment(profiles.rows, step)
      );
      const dividesEvenly = gridStepDividesEvenly(analysis.width, step)
        && gridStepDividesEvenly(analysis.height, step);
      if (periodicity >= GRID_MIN_PERIODICITY
        && (step < 4 || phaseAlignment >= GRID_MIN_PHASE_TO_SNAP || dividesEvenly)) {
        gridSize = Math.max(1, Math.min(MAX_PIXEL_SIZE, Math.round(step / scale * 2) / 2));
      }
    }

    return { palette, gridSize };
  }

  function walkGridCuts(profile, step, limit) {
    const cuts = [0];
    let sum = 0;
    for (const value of profile) sum += value;
    const mean = sum / Math.max(1, profile.length);
    const windowSize = Math.max(2, step * 0.35);
    let current = 0;
    while (current + step < limit) {
      const target = current + step;
      const start = Math.max(Math.floor(current + 1), Math.floor(target - windowSize));
      const end = Math.min(limit - 1, Math.ceil(target + windowSize));
      let bestIndex = Math.round(target);
      let bestValue = -1;
      for (let index = start; index <= end; index += 1) if (profile[index] > bestValue) {
        bestValue = profile[index];
        bestIndex = index;
      }
      const next = bestValue > mean * 0.5 ? bestIndex : Math.round(target);
      if (next <= current || next >= limit) break;
      cuts.push(next);
      current = next;
    }
    if (cuts[cuts.length - 1] !== limit) cuts.push(limit);
    return [...new Set(cuts)].sort((left, right) => left - right);
  }

  /* 検出した格子が破綻している時だけ、等間隔グリッドで引き直す安全網。
     平坦な面が続いてエッジを拾えない領域で walkGridCuts がセル幅を取りこぼし、
     「大きさの違うドット」が残る問題への対策。
     考え方は Pixel Snapper (MIT / Hugo-Dz) を参考にした独自実装。 */
  const GRID_MAX_STEP_RATIO = 1.8;  // 縦横のドット幅の比がこれを超えたら破綻とみなす
  const GRID_SEARCH_WINDOW = 0.35;  // 理想位置から切れ目を探す範囲（セル幅比）
  const GRID_EDGE_STRENGTH = 0.5;   // 窓内のエッジがプロファイル平均のこの倍数未満なら理想位置を使う
  const GRID_MIN_CUTS = 5;
  const GRID_MIN_PERIODICITY = 0.25;  // これ未満は格子ではなく写真等とみなす
  const GRID_MIN_REFINE_PERIODICITY = 0.42;  // AI補正は曖昧な格子を多数決で壊さない
  /* そもそも格子があるかどうかを見る。確信度(periodicity)は繰り返しの強さしか
     測らないので、主線のはっきりしたイラストでも 0.42 前後まで出てしまい、
     本物のドット絵（refineで 0.30〜0.85）と重なって区別できなかった。
     位相の揃い方なら、イラスト 0.049 に対し本物は 0.149〜0.303 で重ならない。
     セルの境目が一定の格子に乗っているかを見るため、格子が無い絵では上がらない。
     小画像保護の GRID_MIN_PHASE_ALIGNMENT とは目的も閾値も別物。 */
  const GRID_MIN_PHASE_TO_SNAP = 0.10;
  /* 位相だけでは、ノイズの多い本物のドット絵（実測 0.073）とイラスト（0.049）が
     近すぎて閾値を置けない。等倍拡大されたドット絵は解析画像の縦横がピッチで
     ちょうど割り切れる（1024÷64=16）が、誤検出の格子は端数が残る（÷44.5=28.8）。
     解析画像は縮小されている場合があるので完全な証明にはならないが、
     位相が低い時の二段目の関門としては十分機能した（下の格子なし判定で併用）。 */
  const GRID_DIVISION_TOLERANCE = 0.15;  // 割り切れ具合の許容（セル数の小数部）
  function gridStepDividesEvenly(length, step) {
    if (!(length > 0) || !(step > 0)) return false;
    const count = length / step;
    if (count < 2) return false;
    return Math.abs(count - Math.round(count)) <= GRID_DIVISION_TOLERANCE;
  }
  const GRID_SMALL_SOURCE_EDGE = 512;  // 小さい完成絵は誤検出時の情報損失が大きいため保護する
  const GRID_MIN_PHASE_ALIGNMENT = 0.62;  // 真の拡大格子はエッジが同じ位相へ集中する
  const GRID_OPAQUE_ALPHA = 128;  // これ未満の画素は縁のにじみとみなし、色を決める投票から外す

  function sanitizeGridCuts(cuts, limit) {
    const clamped = cuts
      .filter((value) => Number.isFinite(value))
      .map((value) => Math.max(0, Math.min(limit, Math.round(value))));
    const unique = [...new Set(clamped)].sort((left, right) => left - right);
    if (unique[0] !== 0) unique.unshift(0);
    if (unique[unique.length - 1] !== limit) unique.push(limit);
    return unique;
  }

  function snapUniformGridCuts(profile, limit, targetStep) {
    if (limit <= 1) return [0, Math.max(1, limit)];
    const requested = targetStep > 0 ? Math.round(limit / targetStep) : 0;
    const cells = Math.max(GRID_MIN_CUTS - 1, Math.min(limit, Math.max(1, requested)));
    const cellWidth = limit / cells;
    const searchWindow = Math.max(1, cellWidth * GRID_SEARCH_WINDOW);
    let sum = 0;
    for (const value of profile) sum += value;
    const mean = sum / Math.max(1, profile.length);
    const cuts = [0];
    for (let index = 1; index < cells; index += 1) {
      const target = cellWidth * index;
      const previous = cuts[cuts.length - 1];
      if (previous + 1 >= limit) break;
      const start = Math.max(previous + 1, Math.floor(target - searchWindow));
      const end = Math.min(limit - 1, Math.ceil(target + searchWindow));
      let bestIndex = start;
      let bestValue = -1;
      for (let position = start; position <= end && position < profile.length; position += 1) {
        if (profile[position] > bestValue) {
          bestValue = profile[position];
          bestIndex = position;
        }
      }
      if (bestValue <= mean * GRID_EDGE_STRENGTH) {
        bestIndex = Math.min(limit - 1, Math.max(previous + 1, Math.round(target)));
      }
      cuts.push(bestIndex);
    }
    return sanitizeGridCuts(cuts, limit);
  }

  function stabilizeGridAxis(profile, cuts, limit, siblingCuts, siblingLimit) {
    const safe = sanitizeGridCuts(cuts, limit);
    const cells = safe.length - 1;
    const siblingCells = siblingCuts.length - 1;
    const siblingUsable = siblingLimit > 0 && siblingCells >= GRID_MIN_CUTS - 1;
    let skewed = false;
    if (siblingUsable && cells > 0) {
      const ratio = (limit / cells) / (siblingLimit / siblingCells);
      skewed = ratio > GRID_MAX_STEP_RATIO || ratio < 1 / GRID_MAX_STEP_RATIO;
    }
    if (safe.length >= GRID_MIN_CUTS && !skewed) return safe;
    const fallbackStep = cells > 0 ? limit / cells : limit;
    const targetStep = siblingUsable ? siblingLimit / siblingCells : fallbackStep;
    return snapUniformGridCuts(profile, limit, targetStep > 0 ? targetStep : 1);
  }

  /* 検出したドット幅が正しくても、歩進が近くの強いエッジへ吸い寄せられて
     セル数が理論値から1〜2ずれることがある（1024px/8px なら本来128セル）。
     ずれが小さいうちは等間隔で引き直した方が、元絵のドットと正確に重なる。 */
  function alignGridCellCount(profile, cuts, limit, step) {
    if (!step || step < 2) return cuts;
    const expected = Math.round(limit / step);
    const cells = cuts.length - 1;
    if (expected < GRID_MIN_CUTS - 1 || cells === expected) return cuts;
    if (Math.abs(cells - expected) > Math.max(1, expected * 0.2)) return cuts;  // 大きくズレる時は触らない
    return snapUniformGridCuts(profile, limit, limit / expected);
  }

  function stabilizeGridAxes(profiles, columns, rows, width, height, step, preserveWalkerCuts = false) {
    const stabilizedColumns = stabilizeGridAxis(profiles.columns, columns, width, rows, height);
    const stabilizedRows = stabilizeGridAxis(profiles.rows, rows, height, columns, width);
    const columnPass = preserveWalkerCuts
      ? stabilizedColumns
      : alignGridCellCount(profiles.columns, stabilizedColumns, width, step);
    const rowPass = preserveWalkerCuts
      ? stabilizedRows
      : alignGridCellCount(profiles.rows, stabilizedRows, height, step);
    const columnStep = width / Math.max(1, columnPass.length - 1);
    const rowStep = height / Math.max(1, rowPass.length - 1);
    const ratio = columnStep > rowStep ? columnStep / rowStep : rowStep / columnStep;
    if (ratio <= GRID_MAX_STEP_RATIO) return { columns: columnPass, rows: rowPass };
    const targetStep = Math.min(columnStep, rowStep);
    return {
      columns: columnStep > targetStep * 1.2
        ? snapUniformGridCuts(profiles.columns, width, targetStep)
        : columnPass,
      rows: rowStep > targetStep * 1.2
        ? snapUniformGridCuts(profiles.rows, height, targetStep)
        : rowPass
    };
  }

  /* 画像の幅・高さがドット間隔の整数倍とは限らないので、端に半端な幅のセルができる。
     そこは元絵の縁だけを拾って別の色になり、縁に1列だけ違う色の筋が出る。
     十分に細ければ隣のセルへ吸収させる（画素は捨てず、多数決で埋もれさせる）。 */
  function mergeEdgeGridCells(cuts) {
    if (cuts.length < 4) return cuts;
    const merged = [...cuts];
    const widths = [];
    for (let index = 1; index < merged.length; index += 1) widths.push(merged[index] - merged[index - 1]);
    const sorted = [...widths].sort((left, right) => left - right);
    const typical = sorted[Math.floor(sorted.length / 2)];  // 端の半端は少数なので中央値は本来の幅になる
    if (!typical) return merged;
    const minimum = typical * 0.6;
    if (merged.length >= 4 && merged[merged.length - 1] - merged[merged.length - 2] < minimum) {
      merged.splice(merged.length - 2, 1);
    }
    if (merged.length >= 4 && merged[1] - merged[0] < minimum) {
      merged.splice(1, 1);
    }
    return merged;
  }

  /* 検出した周期がどれだけ確からしいかを自己相関で測る。
     ドット絵は境界が等間隔に並ぶので、周期ぶんずらすと強く相関する。
     写真は格子が無いため、たまたま周期が見つかっても相関は低い。 */
  function gridPeriodicity(profile, step) {
    const lag = Math.round(step);
    const length = profile.length;
    if (!lag || lag < 2 || length < lag * 4) return 0;
    let sum = 0;
    for (const value of profile) sum += value;
    const mean = sum / length;
    let variance = 0;
    for (const value of profile) { const d = value - mean; variance += d * d; }
    if (variance <= 0) return 0;
    let correlation = 0;
    for (let index = 0; index + lag < length; index += 1) {
      correlation += (profile[index] - mean) * (profile[index + lag] - mean);
    }
    return (correlation / (length - lag)) / (variance / length);
  }

  /* 自己相関だけでは、絵の部品がたまたま同じ間隔で並んだ場合も格子と判定する。
     本物の拡大ドット絵なら、縦横の境界は周期内の同じ1〜2pxへ集中するため、
     エッジ量が最も集まる隣接2位相の割合も確認する。 */
  function gridPhaseAlignment(profile, step) {
    const phases = Math.max(2, Math.round(step));
    if (phases < 4 || !profile.length) return 0;
    const bins = new Float64Array(phases);
    let total = 0;
    for (let index = 0; index < profile.length; index += 1) {
      bins[index % phases] += profile[index];
      total += profile[index];
    }
    if (total <= 0) return 0;
    let strongest = 0;
    for (let phase = 0; phase < phases; phase += 1) {
      strongest = Math.max(strongest, bins[phase] + bins[(phase + 1) % phases]);
    }
    return strongest / total;
  }

  function shouldPreserveSmallStructuredSource(width, height, profiles, detectedStep) {
    if (!usesStructuredGrid() || gridSizeAdjusted || Math.max(width, height) > GRID_SMALL_SOURCE_EDGE) return false;
    return detectedStep < 4 || Math.min(
      gridPhaseAlignment(profiles.columns, detectedStep),
      gridPhaseAlignment(profiles.rows, detectedStep)
    ) < GRID_MIN_PHASE_ALIGNMENT;
  }

  /* 格子の判定は量子化色のまま維持し、選ばれた色ラベルに属する元画素から
     最終色だけを拾い直す。セルごとの平均色をそのまま使うと指定色数を超えるため、
     同じラベルのセルから代表色を1色だけ選び、パレット上限を保つ。 */
  function restoreSourceCellPalette(output, selections) {
    const groups = new Map();
    for (const selection of selections) {
      if (!selection) continue;
      const lab = rgbToOklab(selection.rgb);
      const weight = Math.max(1, selection.weight);
      let group = groups.get(selection.label);
      if (!group) {
        group = { items: [], sums: [0, 0, 0], weight: 0 };
        groups.set(selection.label, group);
      }
      group.items.push({ ...selection, lab });
      group.sums[0] += lab[0] * weight;
      group.sums[1] += lab[1] * weight;
      group.sums[2] += lab[2] * weight;
      group.weight += weight;
    }
    for (const group of groups.values()) {
      const centre = group.sums.map((value) => value / Math.max(1, group.weight));
      let representative = null;
      for (const item of group.items) {
        const dl = (item.lab[0] - centre[0]) * 1.2;
        const da = item.lab[1] - centre[1];
        const db = item.lab[2] - centre[2];
        const distance = dl * dl + da * da + db * db;
        if (!representative || distance < representative.distance - 1e-12
          || (Math.abs(distance - representative.distance) <= 1e-12 && item.weight > representative.item.weight)
          || (Math.abs(distance - representative.distance) <= 1e-12 && item.weight === representative.item.weight && item.index < representative.item.index)) {
          representative = { item, distance };
        }
      }
      if (!representative) continue;
      const color = representative.item.rgb.map((value) => Math.round(clamp(value)));
      for (const item of group.items) {
        const offset = item.index * 4;
        output[offset] = color[0];
        output[offset + 1] = color[1];
        output[offset + 2] = color[2];
      }
    }
  }

  function snapSourceGrid(source, sourceWidth, sourceHeight) {
    const imageWidth = source.naturalWidth || source.width;
    const imageHeight = source.naturalHeight || source.height;
    const analysis = document.createElement("canvas");
    /* 格子の検出精度は解析解像度で決まる。1024pxに縮めると1254pxの画像で
       13.06px の間隔が 13.5px と測れてしまい、出力が93ドット（本来96）になる。
       1600pxまで上げると3枚の実画像すべてで真の間隔と一致した。
       解析コストは増えるが、実測で最大2.5秒程度に収まる。 */
    const analysisScale = Math.min(1, 1600 / Math.max(imageWidth, imageHeight));
    analysis.width = Math.max(8, Math.round(imageWidth * analysisScale));
    analysis.height = Math.max(8, Math.round(imageHeight * analysisScale));
    const analysisContext = analysis.getContext("2d", { willReadFrequently: true });
    analysisContext.imageSmoothingEnabled = false;
    analysisContext.drawImage(source, 0, 0, analysis.width, analysis.height);
    const sourcePixels = analysisContext.getImageData(0, 0, analysis.width, analysis.height);
    const analysisPixels = gridAnalysisPixels(sourcePixels.data, analysis.width, analysis.height);
    const profiles = gridProfiles(analysisPixels, analysis.width, analysis.height);
    const columnPeriodStep = estimateGridStepByPeriod(profiles.columns);
    const rowPeriodStep = estimateGridStepByPeriod(profiles.rows);
    const compareLargePeaks = activeStyle === "refine" && analysisScale < 1;
    const columnPeakStep = compareLargePeaks || columnPeriodStep == null
      ? estimateGridStep(profiles.columns)
      : null;
    const rowPeakStep = compareLargePeaks || rowPeriodStep == null
      ? estimateGridStep(profiles.rows)
      : null;
    const peakRatio = columnPeakStep && rowPeakStep
      ? Math.max(columnPeakStep, rowPeakStep) / Math.min(columnPeakStep, rowPeakStep)
      : Infinity;
    /* 大きな画像を解析用へ縮めると、自己相関が真の周期ではなく2倍・3倍の
       倍周期を選ぶことがある。独立した両軸のピーク中央値が近い場合だけ、
       そちらを基本周期として採用する。小画像や他モードには適用しない。 */
    const useLargeAlignedPeak = compareLargePeaks
      && peakRatio <= 1.15;
    const estimatedColumnStep = useLargeAlignedPeak
      ? columnPeakStep ?? columnPeriodStep ?? estimateGridStepPlateau(profiles.columns)
      : columnPeriodStep ?? columnPeakStep ?? estimateGridStepPlateau(profiles.columns);
    const estimatedRowStep = useLargeAlignedPeak
      ? rowPeakStep ?? rowPeriodStep ?? estimateGridStepPlateau(profiles.rows)
      : rowPeriodStep ?? rowPeakStep ?? estimateGridStepPlateau(profiles.rows);
    /* Pixel Snapper互換の補正では、ピーク間隔の中央値をそのまま使う。
       通常モード向けの細分化を重ねると16px格子を8pxと誤認し、
       論理サイズが縦横とも約2倍になってベタ面が細切れになる。 */
    let detectedStep = resolveGridStep(
      usesStructuredGrid() ? estimatedColumnStep : refineGridStep(profiles.columns, estimatedColumnStep),
      usesStructuredGrid() ? estimatedRowStep : refineGridStep(profiles.rows, estimatedRowStep)
    );
    const maximumStep = Math.min(analysis.width, analysis.height) / 2;
    if (!detectedStep || detectedStep < 2 || detectedStep > maximumStep) {
      if (!usesStructuredGrid()) return null;
      detectedStep = Math.max(2, Math.min(maximumStep, Math.min(analysis.width, analysis.height) / 64));
    }
    /* 写真には本来ドットの格子が無いが、わずかな繰り返しを拾って
       ブロックの大きさが画像ごとにバラついてしまう。両方の軸で周期が
       はっきりしている時だけ格子として扱い、そうでなければ null を返して
       「ドットの大きさで刻む」従来の動作に任せる。
       実測: ドット絵4枚 0.51〜0.82 / 実写写真 0.10。閾値は低めに置き、
       本物の格子を取りこぼす方を避ける。 */
    const periodicity = Math.min(
      gridPeriodicity(profiles.columns, detectedStep),
      gridPeriodicity(profiles.rows, detectedStep)
    );
    /* 両軸のピーク中央値が一致している時は、通常の格子検出と同じ閾値でよい。
       AI補正の厳しい閾値を維持すると、正しい周期でも片軸の相関だけが弱い
       縦長画像を通常変換へ落としてしまう。 */
    const minimumPeriodicity = activeStyle === "refine" && !useLargeAlignedPeak
      ? GRID_MIN_REFINE_PERIODICITY
      : GRID_MIN_PERIODICITY;
    const preserveSmallSource = shouldPreserveSmallStructuredSource(
      analysis.width,
      analysis.height,
      profiles,
      detectedStep
    );
    /* 格子が存在しない絵（イラスト等）を、粗い格子へ潰さない。
       実測: イラストを既定のまま通すと1254pxが41ドットになり、出力サイズを
       指定しても内容は戻らなかった（先に潰してから拡大するため）。 */
    const phaseAlignment = Math.min(
      gridPhaseAlignment(profiles.columns, detectedStep),
      gridPhaseAlignment(profiles.rows, detectedStep)
    );
    /* gridPhaseAlignment は step が 4px 未満だと常に 0 を返すため、細かい格子を
       無条件に落としてしまう（実測: 真値418・ピッチ3.0pxの画像が157になった）。
       位相が意味を持つ範囲でだけ判定する。 */
    const stepDividesSource = gridStepDividesEvenly(analysis.width, detectedStep)
      && gridStepDividesEvenly(analysis.height, detectedStep);
    if (
      detectedStep >= 4
      && phaseAlignment < GRID_MIN_PHASE_TO_SNAP
      && !stepDividesSource
      && !gridConfidenceOverride
    ) {
      uncertainGridBlock = 0;
      if (activeStyle === "refine") gridFallbackReason = "格子が見当たらないため、ドットの大きさで刻む通常の変換をしています。";
      return null;
    }
    if (periodicity < minimumPeriodicity && activeStyle !== "craft" && !gridConfidenceOverride) {
      if (preserveSmallSource) {
        uncertainGridBlock = 0;
        gridFallbackReason = "小さい画像に明確な拡大格子がないため、1pxの細線を保って変換しています。";
        return { preserveNativeDetail: true };
      }
      uncertainGridBlock = Math.max(1, Math.min(MAX_PIXEL_SIZE,
        Math.round(detectedStep / analysisScale * (sourceWidth / imageWidth) * 2) / 2));
      if (activeStyle === "refine") gridFallbackReason = "格子があいまいなため、線を保つ通常のピクセルアート処理で変換しています。";
      return null;
    }
    uncertainGridBlock = 0;
    if (preserveSmallSource) {
      gridFallbackReason = "小さい画像に明確な拡大格子がないため、1pxの細線を保って変換しています。";
      return { preserveNativeDetail: true };
    }
    const outputScale = sourceWidth / imageWidth;
    const detectedBlock = detectedStep / analysisScale * outputScale;
    if (!gridSizeAdjusted) pixelSize.value = String(Math.max(1, Math.min(MAX_PIXEL_SIZE, Math.round(detectedBlock * 2) / 2)));
    const requestedBlock = Number(pixelSize.value);
    const requestedStep = requestedBlock / outputScale * analysisScale;
    const step = Math.max(2, Math.min(requestedStep, Math.min(analysis.width, analysis.height) / 2));
    let columns = walkGridCuts(profiles.columns, step, analysis.width);
    let rows = walkGridCuts(profiles.rows, step, analysis.height);
    if (styleSettings[activeStyle]?.gridStabilize) {
      /* セル数の基準は、実際に切れ目を刻むのと同じ step を使う（検出値の生データではない）。
         縮小した解析用キャンバス上の測定値には誤差が乗るため、
         1254pxの実画像では検出12.2pxより丸めた12.0pxの方が真の周期に近かった。 */
      ({ columns, rows } = stabilizeGridAxes(
        profiles,
        columns,
        rows,
        analysis.width,
        analysis.height,
        step,
        usesStructuredGrid()
      ));
    }
    if (!usesStructuredGrid()) {
      columns = mergeEdgeGridCells(columns);
      rows = mergeEdgeGridCells(rows);
    }
    if (columns.length < 5 || rows.length < 5 || columns.length > 514 || rows.length > 514) return null;
    const snapped = document.createElement("canvas");
    snapped.width = columns.length - 1;
    snapped.height = rows.length - 1;
    const snappedContext = snapped.getContext("2d", { willReadFrequently: true });
    const output = snappedContext.createImageData(snapped.width, snapped.height);
    const usesQuantizedCellVoting = usesStructuredGrid();
    const restoreSourceColors = usesQuantizedCellVoting && cellColorSampling === "source";
    const sourceColorSelections = restoreSourceColors ? new Array(snapped.width * snapped.height) : null;
    for (let row = 0; row < snapped.height; row += 1) for (let column = 0; column < snapped.width; column += 1) {
      const histogram = new Map();
      const cellWidth = columns[column + 1] - columns[column];
      const cellHeight = rows[row + 1] - rows[row];
      const cellKeys = activeStyle === "refine" ? new Array(cellWidth * cellHeight) : null;
      /* セルの縁の画素は、隣のセルの色と混ざっている（AI画像の輪郭は格子線の上に
         乗っていないため）。それを代表色の多数決に入れると、明るい面のセルまで
         輪郭の黒に引きずられて黒が太る。実測で暗部が元画像比+9〜18%あった。
         内側だけで投票し、内側が取れないほど小さいセルでは従来どおり全域を使う。
         考え方は PixelRefiner（MIT）の cell-sampler を参考にした。 */
      const cellInset = Math.min(cellWidth, cellHeight) >= 3
        ? Math.max(1, Math.min(3, Math.round(Math.min(cellWidth, cellHeight) / 8)))
        : 0;
      const coreLeft = columns[column] + cellInset;
      const coreRight = columns[column + 1] - cellInset;
      const coreTop = rows[row] + cellInset;
      const coreBottom = rows[row + 1] - cellInset;
      const hasCore = coreRight > coreLeft && coreBottom > coreTop;
      for (let y = rows[row]; y < rows[row + 1]; y += 1) for (let x = columns[column]; x < columns[column + 1]; x += 1) {
        const insideCore = !hasCore || (x >= coreLeft && x < coreRight && y >= coreTop && y < coreBottom);
        const offset = (y * analysis.width + x) * 4;
        const alpha = analysisPixels[offset + 3];
        /* AI補正では半透明の輪郭を残すと、透明背景上で灰色のぼけに見える。
           格子セルへまとめる段階で透明度だけを二値化し、色の多数決は維持する。 */
        const quantizedColor = activeStyle === "refine"
          ? (alpha < GRID_OPAQUE_ALPHA ? [0, 0, 0, 0] : [
              analysisPixels[offset],
              analysisPixels[offset + 1],
              analysisPixels[offset + 2],
              255
            ])
          : [analysisPixels[offset], analysisPixels[offset + 1], analysisPixels[offset + 2], alpha];
        const key = usesQuantizedCellVoting
          ? quantizedColor.join(",")
          : alpha < GRID_OPAQUE_ALPHA ? -1 : ((analysisPixels[offset] >> 4) << 8) | ((analysisPixels[offset + 1] >> 4) << 4) | (analysisPixels[offset + 2] >> 4);
        if (cellKeys) cellKeys[(y - rows[row]) * cellWidth + (x - columns[column])] = key;
        if (!insideCore) continue;
        const entry = histogram.get(key) || {
          count: 0,
          rgba: [0, 0, 0, 0],
          source: [0, 0, 0],
          sourceWeight: 0
        };
        entry.count += 1;
        if (usesQuantizedCellVoting) {
          entry.rgba = quantizedColor;
          if (restoreSourceColors && quantizedColor[3] > 0) {
            const centreX = (x + 0.5 - columns[column]) / Math.max(1, cellWidth);
            const centreY = (y + 0.5 - rows[row]) / Math.max(1, cellHeight);
            const centreWeight = centreX >= 0.25 && centreX <= 0.75 && centreY >= 0.25 && centreY <= 0.75 ? 4 : 1;
            const weight = centreWeight * sourcePixels.data[offset + 3] / 255;
            entry.source[0] += sourcePixels.data[offset] * weight;
            entry.source[1] += sourcePixels.data[offset + 1] * weight;
            entry.source[2] += sourcePixels.data[offset + 2] * weight;
            entry.sourceWeight += weight;
          }
        }
        else {
          entry.rgba[0] += sourcePixels.data[offset];
          entry.rgba[1] += sourcePixels.data[offset + 1];
          entry.rgba[2] += sourcePixels.data[offset + 2];
          entry.rgba[3] += sourcePixels.data[offset + 3];
        }
        histogram.set(key, entry);
      }
      const winner = [...histogram.entries()].sort((left, right) => {
        const countDifference = right[1].count - left[1].count;
        if (countDifference) return countDifference;
        return usesQuantizedCellVoting
          ? String(left[0]).localeCompare(String(right[0]))
          : left[0] - right[0];
      })[0];
      const target = (row * snapped.width + column) * 4;
      if (!winner || (!usesQuantizedCellVoting && winner[0] === -1)) continue;
      const entry = gridLineCandidate(cellKeys, cellWidth, cellHeight, histogram, winner[0]) || winner[1];
      const useSourceColor = restoreSourceColors && entry.rgba[3] > 0 && entry.sourceWeight > 0;
      const divisor = usesQuantizedCellVoting ? 1 : entry.count;
      const restoredColor = useSourceColor
        ? entry.source.map((value) => value / entry.sourceWeight)
        : entry.rgba;
      output.data[target] = Math.round(restoredColor[0] / divisor);
      output.data[target + 1] = Math.round(restoredColor[1] / divisor);
      output.data[target + 2] = Math.round(restoredColor[2] / divisor);
      output.data[target + 3] = Math.round(entry.rgba[3] / divisor);
      if (useSourceColor) {
        sourceColorSelections[row * snapped.width + column] = {
          index: row * snapped.width + column,
          label: `${entry.rgba[0]},${entry.rgba[1]},${entry.rgba[2]}`,
          rgb: restoredColor,
          weight: entry.count
        };
      }
    }
    if (sourceColorSelections) restoreSourceCellPalette(output.data, sourceColorSelections);
    /* refine/craft の色はここで決まり、後段のパレット処理を通らない。
       白背景と黒フチの中間色を落とすのはこの位置。 */
    if (!usesNativeColors()) suppressBlendColors(output.data, snapped.width, snapped.height);
    snappedContext.putImageData(output, 0, 0);
    gridFallbackReason = "";
    return { canvas: snapped, block: step / analysisScale * outputScale, detectedBlock, sourceWidth, sourceHeight };
  }

  function isTwoTone() {
    return activeStyle === "two-tone";
  }

  function usesNativeColors() {
    return activeStyle === "native";
  }

  function usesStructuredGrid() {
    return activeStyle === "refine" || activeStyle === "craft";
  }

  function quantizeRgb555(color) {
    return color.map((value) => {
      const level = Math.max(0, Math.min(255, Math.round(value))) >> 3;
      return (level << 3) | (level >> 2);
    });
  }

  function dedupePaletteColors(colors) {
    const seen = new Set();
    const unique = [];
    for (const color of colors) {
      const key = `${color[0]},${color[1]},${color[2]}`;
      if (seen.has(key)) continue;
      seen.add(key);
      unique.push(color);
    }
    return unique;
  }

  function applyGameHardwareSettings() {
    const hardware = gameHardwareSettings[gameHardware] || gameHardwareSettings.gb;
    colorCount.value = String(hardware.colors);
    edgeBoost.value = String(hardware.edge);
    outline = hardware.outline;
  }

  function setGameHardware(value) {
    if (!gameHardwareSettings[value] || gameHardware === value) return;
    gameHardware = value;
    applyGameHardwareSettings();
    updateControlState();
    scheduleRender(`${gameHardwareSettings[value].label}の色に切り替えました。`);
    track("pixel_game_hardware", { hardware: value });
  }

  function fixedPalette() {
    if (isTwoTone()) return [hexToRgb(inkColor.value)];
    if (["refine", "craft", "auto", "photo", "native"].includes(activeStyle)) return null;
    if (activeStyle === "reference") return referencePalette.length ? referencePalette : null;
    if (activeStyle === "custom") return customInputs.map((item) => hexToRgb(item.value));
    if (activeStyle === "game") {
      if (gameHardware === "fc") return palettes.famicom.map(hexToRgb);
      if (gameHardware === "sfc") return null;
      return palettes.game.map(hexToRgb);
    }
    return (palettes[activeStyle] || palettes.retro).map(hexToRgb);
  }

  /* 小さい完成絵を1pxのまま減色すると、背景と輪郭の中間色まで独立色になり、
     白背景上へ灰色のフリンジとして残る。外周から連続する単色背景だけを特定し、
     背景の割合が半分を超える混合画素を背景へ戻して輪郭本体は残す。 */
  function cleanOpaqueBackgroundFringe(data, width, height) {
    if (width < 4 || height < 4 || Math.max(width, height) > GRID_SMALL_SOURCE_EDGE) return 0;
    const source = new Uint8ClampedArray(data);
    const bins = new Map();
    let opaqueBorder = 0;
    const collect = (index) => {
      const offset = index * 4;
      if (source[offset + 3] < 248) return;
      opaqueBorder += 1;
      const key = `${source[offset] >> 3},${source[offset + 1] >> 3},${source[offset + 2] >> 3}`;
      const entry = bins.get(key) || { count: 0, sum: [0, 0, 0] };
      entry.count += 1;
      entry.sum[0] += source[offset];
      entry.sum[1] += source[offset + 1];
      entry.sum[2] += source[offset + 2];
      bins.set(key, entry);
    };
    for (let x = 0; x < width; x += 1) {
      collect(x);
      collect((height - 1) * width + x);
    }
    for (let y = 1; y < height - 1; y += 1) {
      collect(y * width);
      collect(y * width + width - 1);
    }
    const borderSamples = width * 2 + Math.max(0, height - 2) * 2;
    const backgroundEntry = [...bins.values()].sort((left, right) => right.count - left.count)[0];
    if (!backgroundEntry || opaqueBorder < borderSamples * 0.6 || backgroundEntry.count < opaqueBorder * 0.6) return 0;
    const background = backgroundEntry.sum.map((value) => value / backgroundEntry.count);
    const colorDistanceSquared = (index) => {
      const offset = index * 4;
      const red = source[offset] - background[0];
      const green = source[offset + 1] - background[1];
      const blue = source[offset + 2] - background[2];
      return red * red + green * green + blue * blue;
    };

    const backgroundMask = new Uint8Array(width * height);
    const queue = new Int32Array(width * height);
    let head = 0;
    let tail = 0;
    const seedLimit = 18 * 18;
    const seed = (index) => {
      if (backgroundMask[index] || source[index * 4 + 3] < 248 || colorDistanceSquared(index) > seedLimit) return;
      backgroundMask[index] = 1;
      queue[tail++] = index;
    };
    for (let x = 0; x < width; x += 1) {
      seed(x);
      seed((height - 1) * width + x);
    }
    for (let y = 1; y < height - 1; y += 1) {
      seed(y * width);
      seed(y * width + width - 1);
    }
    while (head < tail) {
      const index = queue[head++];
      const x = index % width;
      const y = Math.floor(index / width);
      if (x > 0) seed(index - 1);
      if (x + 1 < width) seed(index + 1);
      if (y > 0) seed(index - width);
      if (y + 1 < height) seed(index + width);
    }

    let changed = 0;
    for (let pass = 0; pass < 2; pass += 1) {
      const additions = [];
      for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
          const index = y * width + x;
          const offset = index * 4;
          if (backgroundMask[index] || source[offset + 3] < 248) continue;
          let touchesBackground = false;
          for (let dy = -1; dy <= 1 && !touchesBackground; dy += 1) {
            for (let dx = -1; dx <= 1; dx += 1) {
              const nx = x + dx;
              const ny = y + dy;
              if ((dx || dy) && nx >= 0 && nx < width && ny >= 0 && ny < height && backgroundMask[ny * width + nx]) {
                touchesBackground = true;
                break;
              }
            }
          }
          if (!touchesBackground) continue;

          let foregroundIndex = -1;
          let foregroundDistance = 0;
          for (let dy = -2; dy <= 2; dy += 1) {
            for (let dx = -2; dx <= 2; dx += 1) {
              const nx = x + dx;
              const ny = y + dy;
              if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
              const candidate = ny * width + nx;
              if (backgroundMask[candidate] || source[candidate * 4 + 3] < 128) continue;
              const distance = colorDistanceSquared(candidate);
              if (distance > foregroundDistance) {
                foregroundDistance = distance;
                foregroundIndex = candidate;
              }
            }
          }
          if (foregroundIndex < 0 || foregroundDistance < 24 * 24) continue;

          const foregroundOffset = foregroundIndex * 4;
          const vector = [
            background[0] - source[foregroundOffset],
            background[1] - source[foregroundOffset + 1],
            background[2] - source[foregroundOffset + 2]
          ];
          const mixed = [
            background[0] - source[offset],
            background[1] - source[offset + 1],
            background[2] - source[offset + 2]
          ];
          const denominator = vector[0] ** 2 + vector[1] ** 2 + vector[2] ** 2;
          if (!denominator) continue;
          const coverage = (mixed[0] * vector[0] + mixed[1] * vector[1] + mixed[2] * vector[2]) / denominator;
          const residual = Math.sqrt((
            (source[offset] - (background[0] - coverage * vector[0])) ** 2
            + (source[offset + 1] - (background[1] - coverage * vector[1])) ** 2
            + (source[offset + 2] - (background[2] - coverage * vector[2])) ** 2
          ) / 3);
          if (coverage >= 0.52 || residual >= 24) continue;
          additions.push(index);
        }
      }
      if (!additions.length) break;
      for (const index of additions) {
        const offset = index * 4;
        backgroundMask[index] = 1;
        data[offset] = background[0];
        data[offset + 1] = background[1];
        data[offset + 2] = background[2];
        data[offset + 3] = 255;
      }
      changed += additions.length;
    }
    return changed;
  }

  function processPixels(data, width, height, palette, count) {
    const diffusionStrength = dither === "soft" ? 0.45 : dither === "hard" ? 1 : 0;
    const alpha = new Uint8Array(width * height);
    const values = new Float32Array(width * height * 3);
    const saturationAmount = Number(saturationBoost.value) / 100;
    const contrastAmount = Number(contrastBoost.value) / 100;

    for (let index = 0; index < width * height; index += 1) {
      alpha[index] = data[index * 4 + 3];
      const original = [data[index * 4], data[index * 4 + 1], data[index * 4 + 2]];
      const contrasted = contrastAmount > 0 ? adjustContrast(original, contrastAmount) : original;
      const adjusted = saturationAmount > 0 ? adjustSaturation(contrasted, saturationAmount) : contrasted;
      values[index * 3] = adjusted[0];
      values[index * 3 + 1] = adjusted[1];
      values[index * 3 + 2] = adjusted[2];
    }

    const edgeAmount = Number(edgeBoost.value) / 100;
    if (edgeAmount > 0) {
      const source = values.slice();
      for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
          const index = y * width + x;
          if (alpha[index] < 8) continue;
          const neighbors = [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]
            .filter(([nx, ny]) => nx >= 0 && nx < width && ny >= 0 && ny < height && alpha[ny * width + nx] >= 8);
          if (!neighbors.length) continue;
          for (let channel = 0; channel < 3; channel += 1) {
            const average = neighbors.reduce((sum, [nx, ny]) => sum + source[(ny * width + nx) * 3 + channel], 0) / neighbors.length;
            const current = source[index * 3 + channel];
            values[index * 3 + channel] = clamp(current + (current - average) * edgeAmount * 1.15);
          }
        }
      }
    }

    const basePalette = palette || adaptivePalette(values, alpha, count);
    let chosenPalette = isTwoTone()
      ? basePalette
      : mergeSimilarPaletteColors(basePalette, palettePopulations(values, alpha, basePalette));
    if (activeStyle === "game" && gameHardware === "sfc") {
      chosenPalette = dedupePaletteColors(chosenPalette.map(quantizeRgb555));
    }
    if (isTwoTone()) {
      const tones = new Float32Array(width * height);
      for (let index = 0; index < alpha.length; index += 1) {
        if (alpha[index] >= 8) {
          tones[index] = clamp01(rgbLightness(values[index * 3], values[index * 3 + 1], values[index * 3 + 2])) * 255;
        }
      }

      const ink = chosenPalette[0];
      const paper = hexToRgb(paperColor.value);
      const paperMode = toneBackground === "paper";
      const threshold = Number(toneThreshold.value) * 2.55;
      const inkTone = paperMode ? clamp01(rgbLightness(ink[0], ink[1], ink[2])) * 255 : 0;
      const paperTone = paperMode ? clamp01(rgbLightness(paper[0], paper[1], paper[2])) * 255 : 255;

      const diffuseTone = (x, y, error, amount) => {
        if (x < 0 || x >= width || y < 0 || y >= height) return;
        const position = y * width + x;
        if (alpha[position] >= 8) tones[position] += error * amount * diffusionStrength;
      };

      for (let y = 0; y < height; y += 1) {
        const reverse = y % 2 === 1;
        const start = reverse ? width - 1 : 0;
        const end = reverse ? -1 : width;
        const direction = reverse ? -1 : 1;
        for (let x = start; x !== end; x += direction) {
          const index = y * width + x;
          const offset = index * 4;
          if (alpha[index] < 8) {
            if (paperMode) {
              data[offset] = paper[0];
              data[offset + 1] = paper[1];
              data[offset + 2] = paper[2];
              data[offset + 3] = 255;
            } else {
              data[offset] = 0;
              data[offset + 1] = 0;
              data[offset + 2] = 0;
              data[offset + 3] = 0;
            }
            continue;
          }

          const tone = tones[index];
          const useInk = tone <= threshold;
          const output = useInk ? ink : paper;
          data[offset] = output[0];
          data[offset + 1] = output[1];
          data[offset + 2] = output[2];
          data[offset + 3] = paperMode ? 255 : (useInk ? alpha[index] : 0);

          if (diffusionStrength) {
            const error = tone - (useInk ? inkTone : paperTone);
            diffuseTone(x + direction, y, error, 7 / 16);
            diffuseTone(x - direction, y + 1, error, 3 / 16);
            diffuseTone(x, y + 1, error, 5 / 16);
            diffuseTone(x + direction, y + 1, error, 1 / 16);
          }
        }
      }
      return paperMode ? [ink, paper] : [ink];
    }

    const pick = paletteMatcher(chosenPalette, activeStyle === "auto");
    const diffuse = (x, y, error, amount) => {
      if (x < 0 || x >= width || y < 0 || y >= height) return;
      const position = y * width + x;
      if (alpha[position] < 8) return;
      values[position * 3] += error[0] * amount * diffusionStrength;
      values[position * 3 + 1] += error[1] * amount * diffusionStrength;
      values[position * 3 + 2] += error[2] * amount * diffusionStrength;
    };

    for (let y = 0; y < height; y += 1) {
      const reverse = y % 2 === 1;
      const start = reverse ? width - 1 : 0;
      const end = reverse ? -1 : width;
      const direction = reverse ? -1 : 1;
      for (let x = start; x !== end; x += direction) {
        const index = y * width + x;
        const offset = index * 4;
        if (data[offset + 3] === 0) continue;
        const rgb = [values[index * 3], values[index * 3 + 1], values[index * 3 + 2]];
        const next = pick(rgb);
        const error = [rgb[0] - next[0], rgb[1] - next[1], rgb[2] - next[2]];
        data[offset] = clamp(next[0]);
        data[offset + 1] = clamp(next[1]);
        data[offset + 2] = clamp(next[2]);
        if (diffusionStrength) {
          diffuse(x + direction, y, error, 7 / 16);
          diffuse(x - direction, y + 1, error, 3 / 16);
          diffuse(x, y + 1, error, 5 / 16);
          diffuse(x + direction, y + 1, error, 1 / 16);
        }
      }
    }

    /* ディザは意図的に色を散らすので、その場合は触らない */
    if (!diffusionStrength && flatFill !== "off") suppressBlendColors(data, width, height);

    if (outline !== "off") {
      const edgeMap = new Uint8Array(width * height);
      const lightness = new Float32Array(width * height);
      for (let index = 0; index < width * height; index += 1) {
        lightness[index] = rgbLightness(values[index * 3], values[index * 3 + 1], values[index * 3 + 2]);
      }

      const compare = (first, second) => {
        const firstVisible = alpha[first] >= 8;
        const secondVisible = alpha[second] >= 8;
        if (firstVisible !== secondVisible) {
          edgeMap[firstVisible ? first : second] = 1;
          return;
        }
        if (!firstVisible || Math.abs(lightness[first] - lightness[second]) < 0.16) return;
        edgeMap[lightness[first] <= lightness[second] ? first : second] = 1;
      };

      for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
          const index = y * width + x;
          if (x + 1 < width) compare(index, index + 1);
          if (y + 1 < height) compare(index, index + width);
        }
      }

      const outlineColor = outline === "black"
        ? [0, 0, 0]
        : chosenPalette.reduce((darkest, color) => (
          rgbLightness(color[0], color[1], color[2]) < rgbLightness(darkest[0], darkest[1], darkest[2]) ? color : darkest
        ), chosenPalette[0]);
      for (let index = 0; index < edgeMap.length; index += 1) {
        if (!edgeMap[index]) continue;
        const offset = index * 4;
        data[offset] = outlineColor[0];
        data[offset + 1] = outlineColor[1];
        data[offset + 2] = outlineColor[2];
      }
    }

    return chosenPalette;
  }

  /* 手打ちのドット絵では、同じ色がつながる「色のかたまり」を意識する。
     ここでは線や差し色を壊さないよう、同色の隣接が一つもない点だけを対象にする。
     周囲の75%以上が同じ、かつ色差が小さい時に限って置き換える。 */
  function tidyPixelClusters(data, width, height) {
    if (dither !== "off" || width < 2 || height < 2) return 0;
    const source = new Uint8ClampedArray(data);
    const colorKey = (offset) => source[offset + 3] < 8
      ? "transparent"
      : `${source[offset]},${source[offset + 1]},${source[offset + 2]}`;
    let changed = 0;

    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const offset = (y * width + x) * 4;
        if (source[offset + 3] < 8) continue;
        const currentKey = colorKey(offset);
        const counts = new Map();
        const samples = new Map();
        let neighbors = 0;
        let connected = false;

        for (let dy = -1; dy <= 1; dy += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            if (!dx && !dy) continue;
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
            const neighborOffset = (ny * width + nx) * 4;
            const key = colorKey(neighborOffset);
            neighbors += 1;
            if (key === currentKey) connected = true;
            counts.set(key, (counts.get(key) || 0) + 1);
            if (!samples.has(key)) samples.set(key, neighborOffset);
          }
        }

        if (connected || !neighbors) continue;
        const [dominantKey, dominantCount] = [...counts.entries()]
          .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))[0];
        if (dominantCount < Math.ceil(neighbors * 0.75)) continue;

        if (dominantKey === "transparent") {
          if (source[offset + 3] >= 128) continue;
          data[offset] = 0;
          data[offset + 1] = 0;
          data[offset + 2] = 0;
          data[offset + 3] = 0;
        } else {
          const sample = samples.get(dominantKey);
          const currentLab = rgbToOklab([source[offset], source[offset + 1], source[offset + 2]]);
          const dominantLab = rgbToOklab([source[sample], source[sample + 1], source[sample + 2]]);
          const distance = Math.hypot(
            (currentLab[0] - dominantLab[0]) * 1.2,
            currentLab[1] - dominantLab[1],
            currentLab[2] - dominantLab[2]
          );
          if (distance > 0.075) continue;
          data[offset] = source[sample];
          data[offset + 1] = source[sample + 1];
          data[offset + 2] = source[sample + 2];
          data[offset + 3] = source[offset + 3];
        }
        changed += 1;
      }
    }
    return changed;
  }

  function updatePalettePreview(palette) {
    const safePalette = palette.length ? palette : [[1, 70, 234]];
    currentPaletteHex = safePalette.map(rgbToHex);
    if (paletteCopyButton) paletteCopyButton.disabled = currentPaletteHex.length === 0;
    if (paletteExportButton) paletteExportButton.disabled = currentPaletteHex.length === 0;
    if (palettePngButton) palettePngButton.disabled = currentPaletteHex.length === 0;
    const sorted = [...safePalette].sort((left, right) => rgbToOklab(left)[0] - rgbToOklab(right)[0]);
    const visible = sorted.length <= 16
      ? sorted
      : Array.from({ length: 16 }, (_, index) => sorted[Math.round(index * (sorted.length - 1) / 15)]);
    palettePreview.replaceChildren(...visible.map((rgb) => {
      const swatch = document.createElement("span");
      swatch.style.backgroundColor = `rgb(${rgb.map(Math.round).join(",")})`;
      return swatch;
    }));
    palettePreview.style.gridTemplateColumns = `repeat(${visible.length}, minmax(0, 1fr))`;
  }

  function tileStats(targetContext, width, height, tileSize = 8) {
    const pixels = targetContext.getImageData(0, 0, width, height).data;
    const columns = Math.ceil(width / tileSize);
    const rows = Math.ceil(height / tileSize);
    const unique = new Set();
    for (let tileY = 0; tileY < rows; tileY += 1) {
      for (let tileX = 0; tileX < columns; tileX += 1) {
        let firstHash = 2166136261;
        let secondHash = 2246822519;
        for (let y = 0; y < tileSize; y += 1) {
          for (let x = 0; x < tileSize; x += 1) {
            const sourceX = tileX * tileSize + x;
            const sourceY = tileY * tileSize + y;
            for (let channel = 0; channel < 4; channel += 1) {
              const value = sourceX < width && sourceY < height
                ? pixels[(sourceY * width + sourceX) * 4 + channel]
                : 0;
              firstHash ^= value;
              firstHash = Math.imul(firstHash, 16777619);
              secondHash ^= value + channel * 31;
              secondHash = Math.imul(secondHash, 3266489917);
            }
          }
        }
        unique.add(`${firstHash >>> 0}:${secondHash >>> 0}`);
      }
    }
    return { columns, rows, unique: unique.size };
  }

  function updateConversionStats(width, height, paletteCount, targetContext = smallContext) {
    if (!conversionStats || !width || !height || !targetContext) return;
    const tiles = tileStats(targetContext, width, height);
    logicalSizeStat.textContent = `${width} × ${height}ドット`;
    actualColorsStat.textContent = paletteCount === "native" ? "減色なし" : `${paletteCount}色`;
    tileGridStat.textContent = `${tiles.columns} × ${tiles.rows}枚`;
    uniqueTilesStat.textContent = `${tiles.unique}枚`;
    conversionStats.hidden = false;
  }

  function rgbToHex(rgb) {
    return `#${rgb.map((value) => Math.round(clamp(value)).toString(16).padStart(2, "0")).join("")}`;
  }

  function setInlineStatus(element, message, error = false) {
    if (!element) return;
    element.textContent = message;
    element.classList.toggle("is-error", error);
  }

  function updateReferencePreview() {
    if (referenceStyleButton) referenceStyleButton.disabled = referencePalette.length === 0;
    if (referenceApplyButton) referenceApplyButton.disabled = referencePalette.length === 0;
    if (!referencePalettePreview) return;
    referencePalettePreview.innerHTML = "";
    referencePalettePreview.style.gridTemplateColumns = `repeat(${Math.max(1, referencePalette.length)}, minmax(3px, 1fr))`;
    for (const color of referencePalette) {
      const swatch = document.createElement("span");
      swatch.style.background = rgbToHex(color);
      swatch.setAttribute("aria-hidden", "true");
      referencePalettePreview.appendChild(swatch);
    }
  }

  function refreshReferenceAnalysis(announce = false) {
    if (!referenceImage) return false;
    try {
      const analysis = analyzeReferenceStyle(referenceImage);
      referencePalette = analysis.palette;
      referenceGridSize = analysis.gridSize;
      updateReferencePreview();
      if (referenceResult) referenceResult.hidden = false;
      if (referenceSummary) {
        referenceSummary.textContent = `${referencePalette.length}色を抽出${referenceGridSize > 0 ? `・格子 ${referenceGridSize.toFixed(1)}px` : "・格子は未検出"}`;
      }
      setInlineStatus(referenceStatus,
        referenceGridSize > 0
          ? "配色とドットの大きさを使えます。"
          : "配色だけを使えます。ドットの大きさは現在の設定を維持します。"
      );
      if (activeStyle === "reference") scheduleRender(announce ? "参考画像の配色を更新しました。" : "");
      return true;
    } catch (error) {
      console.error("[PIXEL MAKER REFERENCE ANALYSIS]", error);
      referencePalette = [];
      referenceGridSize = 0;
      updateReferencePreview();
      if (referenceResult) referenceResult.hidden = true;
      setInlineStatus(referenceStatus, "参考画像を解析できませんでした。別のPNG・JPG・WebPをお試しください。", true);
      return false;
    }
  }

  function loadReferenceFile(file) {
    if (!file) return;
    if ((file.type && !file.type.startsWith("image/")) || file.size > MAX_FILE_BYTES) {
      setInlineStatus(referenceStatus,
        file.size > MAX_FILE_BYTES ? "参考画像は20MB以下にしてください。" : "PNG・JPG・WebPなどの画像を選んでください。",
        true
      );
      return;
    }

    const requestId = ++referenceLoadRequestId;
    const candidateUrl = URL.createObjectURL(file);
    const candidate = new Image();
    if (referenceImageButton) referenceImageButton.disabled = true;
    if (referenceApplyButton) referenceApplyButton.disabled = true;
    setInlineStatus(referenceStatus, "参考画像の配色を調べています…");
    candidate.onload = () => {
      if (requestId !== referenceLoadRequestId) {
        URL.revokeObjectURL(candidateUrl);
        return;
      }
      if (referenceObjectUrl) URL.revokeObjectURL(referenceObjectUrl);
      referenceObjectUrl = candidateUrl;
      referenceImage = candidate;
      referenceFileName = file.name || "参考画像";
      if (referencePreview) {
        referencePreview.src = candidateUrl;
        referencePreview.alt = `${referenceFileName}のプレビュー`;
      }
      if (referenceImageButton) referenceImageButton.disabled = false;
      refreshReferenceAnalysis();
      track("pixel_reference_load", { colors: referencePalette.length, grid_detected: referenceGridSize > 0 ? 1 : 0 });
    };
    candidate.onerror = () => {
      URL.revokeObjectURL(candidateUrl);
      if (referenceImageButton) referenceImageButton.disabled = false;
      setInlineStatus(referenceStatus, "参考画像を読み込めませんでした。", true);
    };
    candidate.src = candidateUrl;
  }

  function applyReferenceStyle() {
    if (!referencePalette.length) {
      if (referenceSettings) referenceSettings.open = true;
      setInlineStatus(referenceStatus, "先に参考画像を選んでください。", true);
      referenceImageButton?.focus();
      return;
    }
    const useDetectedSize = Boolean(referenceSizeToggle?.checked && referenceGridSize > 0);
    const previousPixelSize = pixelSize.value;
    const previousOutputDots = outputDots;
    setStyle("reference", false);
    if (useDetectedSize) {
      outputDots = 0;
      pixelSize.value = String(referenceGridSize);
    } else {
      outputDots = previousOutputDots;
      pixelSize.value = previousPixelSize;
    }
    updateControlState();
    scheduleRender(useDetectedSize
      ? "参考画像の配色とドットの大きさを反映しました。"
      : "参考画像の配色を反映しました。"
    );
    setInlineStatus(referenceStatus, useDetectedSize ? "配色とドットの大きさを反映しました。" : "配色を反映しました。");
    track("pixel_reference_apply", { colors: referencePalette.length, grid_applied: useDetectedSize ? 1 : 0 });
  }

  function presetStyleLabel(style) {
    const labels = {
      craft: "手打ちドット風",
      auto: "ピクセルアート",
      refine: "AI補正",
      photo: "写真の色",
      native: "減色なし",
      "two-tone": "2色",
      game: "ゲーム機風",
      retro: "レトロカラー",
      custom: "好きな8色",
      reference: "参考画像の色"
    };
    return labels[style] || "保存した設定";
  }

  function readPresets() {
    try {
      const saved = JSON.parse(localStorage.getItem(PRESET_STORAGE_KEY) || "[]");
      return Array.from({ length: PRESET_SLOT_COUNT }, (_, index) => {
        const preset = saved[index];
        return preset && typeof preset.settingsKey === "string" ? preset : null;
      });
    } catch (error) {
      console.warn("[PIXEL MAKER PRESET READ]", error);
      return Array(PRESET_SLOT_COUNT).fill(null);
    }
  }

  function writePresets(presets) {
    try {
      localStorage.setItem(PRESET_STORAGE_KEY, JSON.stringify(presets));
      return true;
    } catch (error) {
      console.warn("[PIXEL MAKER PRESET WRITE]", error);
      setInlineStatus(presetStatus, "このブラウザでは設定を保存できませんでした。", true);
      return false;
    }
  }

  function updatePresetButtons() {
    const presets = readPresets();
    for (let slot = 1; slot <= PRESET_SLOT_COUNT; slot += 1) {
      const preset = presets[slot - 1];
      const loadButton = document.querySelector(`[data-preset-load="${slot}"]`);
      const clearButton = document.querySelector(`[data-preset-clear="${slot}"]`);
      if (loadButton) {
        loadButton.disabled = !preset;
        loadButton.textContent = preset ? `設定${slot}・${preset.label || "保存済み"}` : `設定${slot}・空き`;
      }
      if (clearButton) clearButton.disabled = !preset;
    }
  }

  function savePreset(slot) {
    const index = Number(slot) - 1;
    if (index < 0 || index >= PRESET_SLOT_COUNT) return;
    const presets = readPresets();
    presets[index] = {
      settingsKey: renderSettingsKey(),
      label: `${presetStyleLabel(activeStyle)} ${Number(pixelSize.value).toFixed(1)}px`,
      savedAt: Date.now()
    };
    if (!writePresets(presets)) return;
    updatePresetButtons();
    setInlineStatus(presetStatus, `設定${index + 1}に保存しました。`);
    track("pixel_preset_save", { slot: index + 1, style_name: activeStyle });
  }

  function loadPreset(slot) {
    const index = Number(slot) - 1;
    const preset = readPresets()[index];
    if (!preset) return;
    restoreSettingsKey(preset.settingsKey);
    updateReferencePreview();
    scheduleRender(`設定${index + 1}を読み込みました。`);
    setInlineStatus(presetStatus, `設定${index + 1}を読み込みました。`);
    track("pixel_preset_load", { slot: index + 1, style_name: activeStyle });
  }

  function clearPreset(slot) {
    const index = Number(slot) - 1;
    if (index < 0 || index >= PRESET_SLOT_COUNT) return;
    const presets = readPresets();
    presets[index] = null;
    if (!writePresets(presets)) return;
    updatePresetButtons();
    setInlineStatus(presetStatus, `設定${index + 1}を消去しました。`);
  }

  /* GIMP形式(.gpl)のパレット。Aseprite・Pixelorama など主要なドット絵エディタが
     そのまま読み込めるので、ここで作った配色を持ち出して続きが描ける。
     ファイル形式に合わせるだけで、各エディタのコードは使っていない。 */
  function paletteGplText(colors) {
    const lines = ["GIMP Palette", "Name: holometer pixel-maker", "Columns: 8", "#"];
    for (const hex of colors) {
      const value = parseInt(hex.replace("#", ""), 16);
      const red = (value >> 16) & 255;
      const green = (value >> 8) & 255;
      const blue = value & 255;
      const pad = (channel) => String(channel).padStart(3, " ");
      lines.push(`${pad(red)} ${pad(green)} ${pad(blue)}\t${hex.replace("#", "").toUpperCase()}`);
    }
    return `${lines.join("\n")}\n`;
  }

  /* 1色1pxの帯PNG。.gpl を読めないソフトでも「画像を開いて色を拾う」で使えるので、
     対応範囲はこちらの方が広い。GIMPやPhotoshopでもそのまま開ける。 */
  function exportPalettePng() {
    if (editor.mode === "editing") return;
    if (!currentPaletteHex.length) {
      setStatus("画像を選ぶとパレットを保存できます。", true);
      return;
    }
    const strip = document.createElement("canvas");
    strip.width = currentPaletteHex.length;
    strip.height = 1;
    const context = strip.getContext("2d");
    currentPaletteHex.forEach((hex, index) => {
      context.fillStyle = hex;
      context.fillRect(index, 0, 1, 1);
    });
    strip.toBlob((blob) => {
      if (!blob) {
        setStatus("パレットの書き出しに失敗しました。", true);
        return;
      }
      downloadBlob(blob, "holometer-pixel-palette.png");
      setStatus(`${currentPaletteHex.length}色のパレットを${currentPaletteHex.length}×1pxのPNGで保存しました。`);
      track("palette_export_png", { colors: currentPaletteHex.length });
    }, "image/png");
  }

  function exportPaletteFile() {
    if (editor.mode === "editing") return;
    if (!currentPaletteHex.length) {
      setStatus("画像を選ぶとパレットを保存できます。", true);
      return;
    }
    const text = paletteGplText(currentPaletteHex);
    downloadBlob(new Blob([text], { type: "text/plain" }), "holometer-pixel-palette.gpl");
    setStatus(`${currentPaletteHex.length}色のパレットを保存しました（.gpl / Aseprite・Pixeloramaで読み込めます）。`);
    track("palette_export", { colors: currentPaletteHex.length });
  }

  async function copyPaletteCodes() {
    if (editor.mode === "editing") return;
    if (renderFrame) {
      window.cancelAnimationFrame(renderFrame);
      renderFrame = 0;
      if (editor.mode === "edited" && renderSettingsKey() !== lastRender.settingsKey) {
        if (!applyEditedSettingsChange()) return;
      } else if (editor.mode === "convert" && !renderCurrentSettings()) return;
    }
    if (!currentPaletteHex.length) {
      setStatus("画像を選ぶと色コードをコピーできます。", true);
      return;
    }
    const colors = currentPaletteHex.map((color) => color.toUpperCase());
    const text = colors.join("\n");
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const area = document.createElement("textarea");
        area.value = text;
        area.setAttribute("readonly", "");
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.appendChild(area);
        area.select();
        const copied = document.execCommand("copy");
        area.remove();
        if (!copied) throw new Error("clipboard unavailable");
      }
      setStatus(`${colors.length}色のカラーコードをコピーしました。`);
      track("pixel_palette_copy", { palette_size: colors.length });
    } catch (error) {
      console.error("[PIXEL MAKER PALETTE COPY]", error);
      setStatus("色コードをコピーできませんでした。", true);
    }
  }

  function paletteFromContext(targetContext, width, height, limit = 12) {
    if (!targetContext || !width || !height) return [[1, 70, 234]];
    const data = targetContext.getImageData(0, 0, width, height).data;
    const counts = new Map();
    for (let offset = 0; offset < data.length; offset += 4) {
      if (data[offset + 3] < 8) continue;
      const key = (data[offset] << 16) | (data[offset + 1] << 8) | data[offset + 2];
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    const colors = [...counts.entries()]
      .sort((left, right) => right[1] - left[1])
      .slice(0, limit)
      .map(([key]) => [(key >> 16) & 255, (key >> 8) & 255, key & 255]);
    return colors.length ? colors : [[1, 70, 234]];
  }

  function nativePaletteFromContext(targetContext, width, height, limit = 64) {
    if (!targetContext || !width || !height) return [[1, 70, 234]];
    const data = targetContext.getImageData(0, 0, width, height).data;
    const stride = Math.max(1, Math.ceil(Math.sqrt((width * height) / 262144)));
    const counts = new Map();
    for (let y = 0; y < height; y += stride) {
      for (let x = 0; x < width; x += stride) {
        const offset = (y * width + x) * 4;
        if (data[offset + 3] < 8) continue;
        const key = (data[offset] << 16) | (data[offset + 1] << 8) | data[offset + 2];
        counts.set(key, (counts.get(key) || 0) + 1);
      }
    }
    const colors = [...counts.entries()]
      .sort((left, right) => right[1] - left[1])
      .slice(0, limit)
      .map(([key]) => [(key >> 16) & 255, (key >> 8) & 255, key & 255]);
    return colors.length ? colors : [[1, 70, 234]];
  }

  function setEditorStatus(message = "") {
    if (editorStatus) editorStatus.textContent = message;
  }

  function syncEditorModeUi() {
    const hasImage = Boolean(sourceImage && canvas.width && smallCanvas.width && editContext);
    if (editToggleButton) editToggleButton.hidden = !hasImage;
    if (editToggleButton) editToggleButton.disabled = isLoadingImage;
    if (mainActions) mainActions.classList.toggle("has-edit", hasImage);

    const locked = editor.mode === "editing";
    if (settingsPanel) {
      settingsPanel.inert = locked;
      settingsPanel.classList.toggle("is-locked", locked);
      settingsPanel.classList.toggle("is-waiting", !sourceImage);
      settingsPanel.setAttribute("aria-disabled", String(locked));
    }
    if (editedNote) editedNote.hidden = editor.mode !== "edited";
  }

  function updateEditorPalette() {
    if (!editContext || !editCanvas.width || !editCanvas.height || !editPalette) return;
    const colors = paletteFromContext(editContext, editCanvas.width, editCanvas.height, 12);
    const available = colors.map(rgbToHex);
    if (!available.includes(editor.color.toLowerCase())) editor.color = available[0];
    if (editColorInput) editColorInput.value = editor.color;

    editPalette.replaceChildren(...colors.map((rgb, index) => {
      const color = rgbToHex(rgb);
      const button = document.createElement("button");
      button.type = "button";
      button.className = "edit-color-button";
      button.dataset.color = color;
      button.style.setProperty("--edit-color", color);
      button.setAttribute("role", "radio");
      button.setAttribute("aria-label", `色${index + 1}、${color.toUpperCase()}`);
      button.setAttribute("aria-checked", String(editor.tool === "paint" && editor.color === color));
      button.addEventListener("click", () => {
        editor.color = color;
        if (editColorInput) editColorInput.value = color;
        setEditorTool("paint");
      });
      return button;
    }));
  }

  function updateEditorCursor(ensureVisible = false) {
    if (!editCursor || !editCanvas.width || !editCanvas.height) return;
    editor.cursorX = Math.max(0, Math.min(editCanvas.width - 1, editor.cursorX));
    editor.cursorY = Math.max(0, Math.min(editCanvas.height - 1, editor.cursorY));
    editCursor.style.left = `${editor.cursorX / editCanvas.width * 100}%`;
    editCursor.style.top = `${editor.cursorY / editCanvas.height * 100}%`;
    editCursor.style.width = `${100 / editCanvas.width}%`;
    editCursor.style.height = `${100 / editCanvas.height}%`;

    if (!ensureVisible || !editCanvasScroll || !editCanvasFrame) return;
    const scaleX = editCanvasFrame.offsetWidth / editCanvas.width;
    const scaleY = editCanvasFrame.offsetHeight / editCanvas.height;
    const left = editCanvasFrame.offsetLeft + editor.cursorX * scaleX;
    const top = editCanvasFrame.offsetTop + editor.cursorY * scaleY;
    const right = left + scaleX;
    const bottom = top + scaleY;
    if (left < editCanvasScroll.scrollLeft) editCanvasScroll.scrollLeft = Math.max(0, left - 12);
    else if (right > editCanvasScroll.scrollLeft + editCanvasScroll.clientWidth) {
      editCanvasScroll.scrollLeft = right - editCanvasScroll.clientWidth + 12;
    }
    if (top < editCanvasScroll.scrollTop) editCanvasScroll.scrollTop = Math.max(0, top - 12);
    else if (bottom > editCanvasScroll.scrollTop + editCanvasScroll.clientHeight) {
      editCanvasScroll.scrollTop = bottom - editCanvasScroll.clientHeight + 12;
    }
  }

  function updateEditorCanvasLabel(scale = 1) {
    if (!editCanvas) return;
    const toolName = editor.tool === "fill" ? "面を塗る" : editor.tool === "erase" ? "消す" : editor.tool === "pan" ? "移動" : "塗る";
    const keyboardHelp = editor.tool === "pan"
      ? "矢印キーで画像を移動できます。"
      : "矢印キーで位置を動かし、Enterかスペースで編集できます。";
    editCanvas.setAttribute(
      "aria-label",
      `ドット編集キャンバス。${editCanvas.width}×${editCanvas.height}ドット。${toolName}モード。表示${Math.round(scale * 100)}%。${keyboardHelp}`
    );
  }

  function editorFitScale() {
    if (!editCanvasScroll || !editCanvas?.width || !editCanvas?.height) return 1;
    return Math.max(0.1, Math.min(
      Math.max(1, editCanvasScroll.clientWidth - 32) / editCanvas.width,
      Math.max(1, editCanvasScroll.clientHeight - 32) / editCanvas.height
    ));
  }

  function currentEditorScale() {
    if (!editCanvasFrame || !editCanvas?.width) return editorFitScale();
    return editCanvasFrame.getBoundingClientRect().width / editCanvas.width || editorFitScale();
  }

  function applyEditorZoom(preserveCenter = true, focusClient = null) {
    if (!editCanvasScroll || !editCanvasFrame || !editCanvas.width || !editCanvas.height) return;
    const oldWidth = editCanvasFrame.getBoundingClientRect().width || editCanvas.width;
    const oldHeight = editCanvasFrame.getBoundingClientRect().height || editCanvas.height;
    const scrollRect = editCanvasScroll.getBoundingClientRect();
    const focusX = focusClient
      ? Math.max(0, Math.min(editCanvasScroll.clientWidth, focusClient.clientX - scrollRect.left))
      : editCanvasScroll.clientWidth / 2;
    const focusY = focusClient
      ? Math.max(0, Math.min(editCanvasScroll.clientHeight, focusClient.clientY - scrollRect.top))
      : editCanvasScroll.clientHeight / 2;
    const centerX = Math.max(0, Math.min(1,
      (editCanvasScroll.scrollLeft + focusX - editCanvasFrame.offsetLeft) / oldWidth
    ));
    const centerY = Math.max(0, Math.min(1,
      (editCanvasScroll.scrollTop + focusY - editCanvasFrame.offsetTop) / oldHeight
    ));

    const scale = editor.fit ? editorFitScale() : editor.cellSize;
    const nextWidth = Math.max(1, editCanvas.width * scale);
    const nextHeight = Math.max(1, editCanvas.height * scale);
    editCanvasFrame.style.width = `${nextWidth}px`;
    editCanvasFrame.style.height = `${nextHeight}px`;
    if (editFitButton) editFitButton.setAttribute("aria-pressed", String(editor.fit));
    if (editZoomOutButton) editZoomOutButton.disabled = editor.fit;
    if (editZoomInButton) editZoomInButton.disabled = scale >= MAX_EDIT_CELL_SIZE;
    if (editZoomValue) editZoomValue.textContent = `${Math.round(scale * 100)}%`;
    updateEditorCanvasLabel(scale);
    updateEditorCursor();

    if (!preserveCenter) {
      editCanvasScroll.scrollLeft = Math.max(0, (nextWidth - editCanvasScroll.clientWidth) / 2);
      editCanvasScroll.scrollTop = Math.max(0, (nextHeight - editCanvasScroll.clientHeight) / 2);
      return;
    }
    window.requestAnimationFrame(() => {
      editCanvasScroll.scrollLeft = Math.max(0,
        editCanvasFrame.offsetLeft + centerX * nextWidth - focusX
      );
      editCanvasScroll.scrollTop = Math.max(0,
        editCanvasFrame.offsetTop + centerY * nextHeight - focusY
      );
    });
  }

  function setEditorZoomScale(value, focusClient = null) {
    const fitScale = editorFitScale();
    const next = Math.max(fitScale, Math.min(MAX_EDIT_CELL_SIZE, value));
    if (next <= fitScale * 1.015) {
      editor.fit = true;
    } else {
      editor.fit = false;
      editor.cellSize = next;
    }
    applyEditorZoom(true, focusClient);
  }

  function stepEditorZoom(direction) {
    if (!editCanvasFrame || !editCanvas.width) return;
    const steps = [2, 4, 6, 8, 12, 16, 24, 32, 48, MAX_EDIT_CELL_SIZE];
    const current = editCanvasFrame.getBoundingClientRect().width / editCanvas.width;
    const fitScale = Math.max(0.1, Math.min(
      Math.max(1, editCanvasScroll.clientWidth - 32) / editCanvas.width,
      Math.max(1, editCanvasScroll.clientHeight - 32) / editCanvas.height
    ));
    if (direction > 0) {
      const next = steps.find((value) => value > current + 0.05);
      if (next == null) return;
      editor.cellSize = next;
      editor.fit = false;
    } else {
      const lower = [...steps].reverse().find((value) => value < current - 0.05);
      if (lower == null || lower <= fitScale) editor.fit = true;
      else {
        editor.cellSize = lower;
        editor.fit = false;
      }
    }
    applyEditorZoom();
  }

  function cancelCurrentEditorStroke() {
    if (!editor.stroke || !editContext || !editCanvas.width || !editCanvas.height) {
      editor.stroke = null;
      editor.lastCell = null;
      return;
    }
    if (editor.stroke.size) {
      const image = editContext.getImageData(0, 0, editCanvas.width, editCanvas.height);
      editor.stroke.forEach((color, index) => {
        const offset = index * 4;
        image.data[offset] = color[0];
        image.data[offset + 1] = color[1];
        image.data[offset + 2] = color[2];
        image.data[offset + 3] = color[3];
      });
      editContext.putImageData(image, 0, 0);
    }
    editor.stroke = null;
    editor.lastCell = null;
  }

  function editorTouchGeometry() {
    const points = [...editor.touches.values()].slice(0, 2);
    if (points.length < 2) return null;
    return {
      distance: Math.max(1, Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y)),
      clientX: (points[0].x + points[1].x) / 2,
      clientY: (points[0].y + points[1].y) / 2
    };
  }

  function beginEditorPinch() {
    const geometry = editorTouchGeometry();
    if (!geometry) return;
    cancelCurrentEditorStroke();
    editor.pointerId = null;
    editor.pan = null;
    editor.pinch = {
      distance: geometry.distance,
      scale: currentEditorScale()
    };
  }

  function handleEditorWheel(event) {
    if (editor.mode !== "editing" || !editCanvas.width) return;
    event.preventDefault();
    const factor = Math.exp(-event.deltaY * 0.0025);
    setEditorZoomScale(currentEditorScale() * factor, event);
  }

  function setEditorTool(tool) {
    if (!['paint', 'fill', 'fillErase', 'colorErase', 'erase', 'pan'].includes(tool)) return;
    editor.tool = tool;
    if (editCanvas) editCanvas.dataset.tool = tool;
    if (editCursor) editCursor.hidden = tool === "pan";
    if (paintEditButton) paintEditButton.setAttribute("aria-pressed", String(tool === "paint"));
    if (fillEditButton) fillEditButton.setAttribute("aria-pressed", String(tool === "fill"));
    if (fillEraseEditButton) fillEraseEditButton.setAttribute("aria-pressed", String(tool === "fillErase"));
    if (colorEraseEditButton) colorEraseEditButton.setAttribute("aria-pressed", String(tool === "colorErase"));
    if (eraseEditButton) eraseEditButton.setAttribute("aria-pressed", String(tool === "erase"));
    if (panEditButton) panEditButton.setAttribute("aria-pressed", String(tool === "pan"));
    if (editorHelp) {
      editorHelp.textContent = tool === "fill"
        ? "タップした場所と同じ色の、つながった面をまとめて塗ります。"
        : tool === "fillErase"
        ? "タップした場所と同じ色の、つながった面をまとめて透明にします。"
        : tool === "colorErase"
        ? "タップした色を、画像全体から透明にします。取り残しの掃除に使えます。"
        : tool === "erase"
        ? "タップまたはなぞったドットを透明にします。"
        : tool === "pan"
          ? "画像をドラッグして移動します。"
          : "タップまたはなぞって塗れます。";
    }
    editPalette?.querySelectorAll("[role='radio']").forEach((button) => {
      button.setAttribute("aria-checked", String((tool === "paint" || tool === "fill") && button.dataset.color === editor.color));
    });
    updateEditorCanvasLabel(editCanvasFrame && editCanvas.width
      ? editCanvasFrame.getBoundingClientRect().width / editCanvas.width
      : 1);
  }

  function pointerToCell(event) {
    if (!editCanvas?.width || !editCanvas.height) return null;
    const rect = editCanvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    if (event.clientX < rect.left || event.clientX >= rect.right || event.clientY < rect.top || event.clientY >= rect.bottom) return null;
    return {
      x: Math.max(0, Math.min(editCanvas.width - 1, Math.floor((event.clientX - rect.left) / rect.width * editCanvas.width))),
      y: Math.max(0, Math.min(editCanvas.height - 1, Math.floor((event.clientY - rect.top) / rect.height * editCanvas.height)))
    };
  }

  function beginEditorStroke() {
    editor.stroke = new Map();
    editor.lastCell = null;
  }

  function paintEditorCell(x, y) {
    if (!editContext || !editor.stroke) return false;
    const current = editContext.getImageData(x, y, 1, 1).data;
    const desired = editor.tool === "erase"
      ? [0, 0, 0, 0]
      : [...hexToRgb(editor.color), 255];
    if (current[0] === desired[0] && current[1] === desired[1]
      && current[2] === desired[2] && current[3] === desired[3]) return false;

    const index = y * editCanvas.width + x;
    if (!editor.stroke.has(index)) editor.stroke.set(index, Array.from(current));
    if (editor.tool === "erase") editContext.clearRect(x, y, 1, 1);
    else {
      editContext.fillStyle = editor.color;
      editContext.fillRect(x, y, 1, 1);
    }
    editor.cursorX = x;
    editor.cursorY = y;
    updateEditorCursor();
    return true;
  }

  function paintEditorLine(from, to) {
    let x = from.x;
    let y = from.y;
    const dx = Math.abs(to.x - from.x);
    const dy = Math.abs(to.y - from.y);
    const sx = from.x < to.x ? 1 : -1;
    const sy = from.y < to.y ? 1 : -1;
    let error = dx - dy;
    while (true) {
      paintEditorCell(x, y);
      if (x === to.x && y === to.y) break;
      const doubled = error * 2;
      if (doubled > -dy) { error -= dy; x += sx; }
      if (doubled < dx) { error += dx; y += sy; }
    }
  }

  function floodFillEditor(cell) {
    if (!cell || !editContext || !editor.stroke) return false;
    const image = editContext.getImageData(0, 0, editCanvas.width, editCanvas.height);
    const data = image.data;
    const start = (cell.y * editCanvas.width + cell.x) * 4;
    const target = [data[start], data[start + 1], data[start + 2], data[start + 3]];
    const fill = editor.tool === "fillErase" ? [0, 0, 0, 0] : [...hexToRgb(editor.color), 255];
    if (target.every((value, index) => value === fill[index])) return false;
    const matches = (offset) => target.every((value, index) => data[offset + index] === value);
    const stack = [cell.x, cell.y];
    while (stack.length) {
      const y = stack.pop();
      const x = stack.pop();
      if (x < 0 || y < 0 || x >= editCanvas.width || y >= editCanvas.height) continue;
      const index = y * editCanvas.width + x;
      const offset = index * 4;
      if (!matches(offset)) continue;
      if (!editor.stroke.has(index)) editor.stroke.set(index, target.slice());
      data[offset] = fill[0]; data[offset + 1] = fill[1]; data[offset + 2] = fill[2]; data[offset + 3] = fill[3];
      stack.push(x - 1, y, x + 1, y, x, y - 1, x, y + 1);
    }
    editContext.putImageData(image, 0, 0);
    /* 被写体が背景を分断していると、片側だけ消えて反対側が残る。地続きだけを
       消すのは仕様どおりだが、黙って終わると「消えなかった」ように見える。
       同じ色が離れた場所に残っているなら、全部消す手段があることを伝える。 */
    if (editor.tool === "fillErase") {
      let remaining = 0;
      for (let index = 0; index < editCanvas.width * editCanvas.height; index += 1) {
        const offset = index * 4;
        if (data[offset + 3] < 8) continue;
        if (data[offset] === target[0] && data[offset + 1] === target[1]
          && data[offset + 2] === target[2] && data[offset + 3] === target[3]) remaining += 1;
      }
      setEditorStatus(remaining
        ? `つながった面を消しました。同じ色が${remaining}ドット離れた場所に残っています。全部消すなら「この色を消す」を使ってください。`
        : "つながった面を消しました。");
    }
    return true;
  }

  /* タップした色を画像全体から消す。にじみの取り残しなど、
     同じ色が離れた場所に散っている時に1つずつ消すのは現実的でない。 */
  function eraseEditorColor(cell) {
    if (!cell || !editContext || !editor.stroke) return false;
    const image = editContext.getImageData(0, 0, editCanvas.width, editCanvas.height);
    const data = image.data;
    const start = (cell.y * editCanvas.width + cell.x) * 4;
    if (data[start + 3] < 8) return false;
    const target = [data[start], data[start + 1], data[start + 2], data[start + 3]];
    let removed = 0;
    for (let index = 0; index < editCanvas.width * editCanvas.height; index += 1) {
      const offset = index * 4;
      if (data[offset] !== target[0] || data[offset + 1] !== target[1]
        || data[offset + 2] !== target[2] || data[offset + 3] !== target[3]) continue;
      if (!editor.stroke.has(index)) editor.stroke.set(index, target.slice());
      data[offset] = 0; data[offset + 1] = 0; data[offset + 2] = 0; data[offset + 3] = 0;
      removed += 1;
    }
    if (!removed) return false;
    editContext.putImageData(image, 0, 0);
    setEditorStatus(`${removed}ドットを消しました。`);
    return true;
  }

  function continueEditorStroke(cell) {
    if (!cell || !editor.stroke) return;
    paintEditorLine(editor.lastCell || cell, cell);
    editor.lastCell = cell;
  }

  function endEditorStroke() {
    if (!editor.stroke) return;
    if (editor.stroke.size) {
      editor.undo.push({
        width: editCanvas.width,
        height: editCanvas.height,
        changes: [...editor.stroke.entries()]
      });
      if (editor.undo.length > 50) {
        editor.undo.shift();
        editor.undoFloorDirty = true;
      }
      editor.dirty = true;
      editor.redo.length = 0;
    }
    editor.stroke = null;
    editor.lastCell = null;
    syncEditorHistoryButtons();
  }

  function syncEditorHistoryButtons() {
    if (undoEditButton) undoEditButton.disabled = editor.undo.length === 0;
    if (redoEditButton) redoEditButton.disabled = editor.redo.length === 0;
  }

  /* 履歴の1手を適用し、適用前の色を返す。これをもう一方の山に積めば
     戻す・やり直すが同じ処理で書ける。 */
  function applyEditorHistory(stroke) {
    const image = editContext.getImageData(0, 0, editCanvas.width, editCanvas.height);
    const data = image.data;
    const inverse = [];
    stroke.changes.forEach(([index, color]) => {
      const offset = index * 4;
      inverse.push([index, [data[offset], data[offset + 1], data[offset + 2], data[offset + 3]]]);
      data[offset] = color[0];
      data[offset + 1] = color[1];
      data[offset + 2] = color[2];
      data[offset + 3] = color[3];
    });
    editContext.putImageData(image, 0, 0);
    return { width: stroke.width, height: stroke.height, changes: inverse };
  }

  function stepEditorHistory(from, to, message) {
    if (!editContext || !from.length) return;
    const stroke = from.pop();
    if (stroke.width !== editCanvas.width || stroke.height !== editCanvas.height) {
      editor.undo.length = 0;
      editor.redo.length = 0;
      editor.dirty = false;
      syncEditorHistoryButtons();
      return;
    }
    to.push(applyEditorHistory(stroke));
    editor.dirty = editor.undoFloorDirty || editor.undo.length > 0;
    syncEditorHistoryButtons();
    setEditorStatus(message);
  }

  function undoEditorStroke() {
    stepEditorHistory(editor.undo, editor.redo, "1つ前の状態に戻しました。");
  }

  function redoEditorStroke() {
    stepEditorHistory(editor.redo, editor.undo, "1つ先の状態に進めました。");
  }

  function redrawOutputFromSmall() {
    if (!context || !smallCanvas.width || !lastRender.block) return;
    canvas.width = smallCanvas.width * lastRender.block;
    canvas.height = smallCanvas.height * lastRender.block;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.imageSmoothingEnabled = false;
    context.drawImage(smallCanvas, 0, 0, canvas.width, canvas.height);
    const palette = paletteFromContext(smallContext, smallCanvas.width, smallCanvas.height, 1024);
    updatePalettePreview(palette);
    updateConversionStats(smallCanvas.width, smallCanvas.height, palette.length);
    paletteStatus.textContent = "手直し後の色を表示しています";
    const saveLogicalGrid = outputDots > 0 || (usesStructuredGrid() && detectedGridSize > 0);
    stageMeta.textContent = saveLogicalGrid
      ? `ドット ${smallCanvas.width} × ${smallCanvas.height} / PNG ${smallCanvas.width} × ${smallCanvas.height}px`
      : `ドット ${smallCanvas.width} × ${smallCanvas.height} / PNG ${canvas.width} × ${canvas.height}px`;
    canvas.setAttribute("aria-label", `手直し後のドット絵プレビュー。${smallCanvas.width}×${smallCanvas.height}ドット`);
  }

  function closePixelEditor(restoreFocus = true) {
    editor.pointerId = null;
    editor.pan = null;
    editor.touches.clear();
    editor.pinch = null;
    editor.stroke = null;
    setEditorDiscardOpen(false);
    if (pixelEditorDialog?.open && typeof pixelEditorDialog.close === "function") pixelEditorDialog.close();
    else pixelEditorDialog?.removeAttribute("open");
    if (restoreFocus) window.setTimeout(() => editToggleButton?.focus(), 0);
  }

  function finalizeEditorInteraction() {
    const pointerId = editor.pointerId;
    if (editor.stroke) endEditorStroke();
    editor.pan = null;
    editor.pointerId = null;
    editor.touches.clear();
    editor.pinch = null;
    if (pointerId != null) {
      try { editCanvas?.releasePointerCapture(pointerId); } catch (_) { /* Pointer capture is optional. */ }
    }
  }

  function setEditorDiscardOpen(open) {
    if (!editorDiscard || !pixelEditorDialog) return;
    editorDiscard.hidden = !open;
    pixelEditorDialog.querySelectorAll(".editor-header, .editor-workspace, .editor-controls").forEach((region) => {
      region.inert = open;
    });
    if (open) continueEditButton?.focus();
  }

  function startPixelEdit() {
    if (isLoadingImage || !sourceImage || !editContext || !smallCanvas.width || !smallCanvas.height) return;
    if (renderFrame) {
      window.cancelAnimationFrame(renderFrame);
      renderFrame = 0;
      if (editor.mode === "edited" && renderSettingsKey() !== lastRender.settingsKey) {
        if (!applyEditedSettingsChange()) return;
      } else if (editor.mode === "convert" && !renderCurrentSettings()) return;
    }
    editor.entryMode = editor.mode;
    editor.mode = "editing";
    editor.tool = "paint";
    editor.undo.length = 0;
    editor.undoFloorDirty = false;
    editor.stroke = null;
    editor.pointerId = null;
    editor.pan = null;
    editor.touches.clear();
    editor.pinch = null;
    editor.dirty = false;
    editor.fit = true;
    editor.cursorX = 0;
    editor.cursorY = 0;
    editCanvas.width = smallCanvas.width;
    editCanvas.height = smallCanvas.height;
    editContext.clearRect(0, 0, editCanvas.width, editCanvas.height);
    editContext.imageSmoothingEnabled = false;
    editContext.drawImage(smallCanvas, 0, 0);
    editor.redo.length = 0;
    if (undoEditButton) undoEditButton.disabled = true;
    if (redoEditButton) redoEditButton.disabled = true;
    setEditorDiscardOpen(false);
    setEditorStatus("");
    updateEditorPalette();
    setEditorTool("paint");
    syncEditorModeUi();

    if (typeof pixelEditorDialog?.showModal === "function") pixelEditorDialog.showModal();
    else pixelEditorDialog?.setAttribute("open", "");
    window.requestAnimationFrame(() => {
      applyEditorZoom(false);
      updateEditorCursor();
      pixelEditorTitle?.focus();
    });
    track("pixel_edit_start");
  }

  function requestClosePixelEditor() {
    finalizeEditorInteraction();
    if (!editor.dirty) {
      editor.mode = editor.entryMode;
      closePixelEditor();
      syncEditorModeUi();
      return;
    }
    setEditorDiscardOpen(true);
  }

  function discardPixelEdit() {
    editor.mode = editor.entryMode;
    editor.dirty = false;
    editor.undo.length = 0;
    editor.undoFloorDirty = false;
    closePixelEditor();
    syncEditorModeUi();
    setStatus("今回の手直しを破棄しました。");
  }

  function finishPixelEdit() {
    if (!editContext || editor.mode !== "editing") return;
    finalizeEditorInteraction();
    const changed = editor.dirty;
    if (changed) {
      smallContext.clearRect(0, 0, smallCanvas.width, smallCanvas.height);
      smallContext.imageSmoothingEnabled = false;
      smallContext.drawImage(editCanvas, 0, 0);
      redrawOutputFromSmall();
    }
    editor.mode = changed || editor.entryMode === "edited" ? "edited" : "convert";
    editor.dirty = false;
    editor.undo.length = 0;
    editor.undoFloorDirty = false;
    closePixelEditor();
    syncEditorModeUi();
    setStatus(changed ? "手直しを反映しました。PNGで保存できます。" : "編集を終えました。");
    if (changed) track("pixel_edit_finish");
  }

  function returnToConversion() {
    if (!sourceImage) return;
    editor.mode = "convert";
    editor.entryMode = "convert";
    editor.undo.length = 0;
    editor.undoFloorDirty = false;
    editor.dirty = false;
    syncEditorModeUi();
    scheduleRender("手直しをリセットしました。設定を変更できます。");
  }

  function resetEditorState(restoreFocus = false) {
    editor.mode = "convert";
    editor.entryMode = "convert";
    editor.tool = "paint";
    editor.undo.length = 0;
    editor.undoFloorDirty = false;
    editor.stroke = null;
    editor.pointerId = null;
    editor.pan = null;
    editor.dirty = false;
    editor.fit = true;
    editor.cursorX = 0;
    editor.cursorY = 0;
    lastRender = { width: 0, height: 0, block: 0, paletteCount: 0, settingsKey: "" };
    if (editCanvas) {
      editCanvas.width = 0;
      editCanvas.height = 0;
    }
    closePixelEditor(restoreFocus);
    syncEditorModeUi();
  }

  function handleEditorPointerDown(event) {
    if (editor.mode !== "editing" || !editCanvas) return;
    if (event.pointerType === "touch") {
      editor.touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
      try { editCanvas.setPointerCapture(event.pointerId); } catch (_) { /* Pointer capture is optional. */ }
      if (editor.touches.size >= 2) {
        beginEditorPinch();
        event.preventDefault();
        return;
      }
    }
    if (editor.pointerId != null) return;
    event.preventDefault();
    if (document.activeElement !== editCanvas) {
      try { editCanvas.focus({ preventScroll: true }); } catch (_) { editCanvas.focus(); }
    }
    editor.pointerId = event.pointerId;
    try { editCanvas.setPointerCapture(event.pointerId); } catch (_) { /* Pointer capture is optional. */ }

    if (editor.tool === "pan") {
      editor.pan = {
        startX: event.clientX,
        startY: event.clientY,
        scrollLeft: editCanvasScroll.scrollLeft,
        scrollTop: editCanvasScroll.scrollTop
      };
      return;
    }

    const cell = pointerToCell(event);
    if (!cell) {
      editor.pointerId = null;
      return;
    }
    beginEditorStroke();
    if (editor.tool === "colorErase") {
      eraseEditorColor(cell);
      endEditorStroke();
      editor.pointerId = null;
      try { editCanvas.releasePointerCapture(event.pointerId); } catch (_) { /* Pointer capture is optional. */ }
      event.preventDefault();
      return;
    }
    if (editor.tool === "fill" || editor.tool === "fillErase") {
      floodFillEditor(cell);
      endEditorStroke();
      editor.pointerId = null;
      try { editCanvas.releasePointerCapture(event.pointerId); } catch (_) { /* Pointer capture is optional. */ }
      return;
    }
    continueEditorStroke(cell);
  }

  function handleEditorPointerMove(event) {
    if (event.pointerType === "touch" && editor.touches.has(event.pointerId)) {
      editor.touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (editor.pinch) {
        const geometry = editorTouchGeometry();
        if (geometry) {
          setEditorZoomScale(editor.pinch.scale * geometry.distance / editor.pinch.distance, geometry);
        }
        event.preventDefault();
        return;
      }
    }
    if (editor.mode !== "editing" || event.pointerId !== editor.pointerId) return;
    event.preventDefault();
    if (editor.pan) {
      editCanvasScroll.scrollLeft = editor.pan.scrollLeft - (event.clientX - editor.pan.startX);
      editCanvasScroll.scrollTop = editor.pan.scrollTop - (event.clientY - editor.pan.startY);
      return;
    }
    continueEditorStroke(pointerToCell(event));
  }

  function handleEditorPointerEnd(event) {
    if (event.pointerType === "touch" && editor.touches.has(event.pointerId)) {
      editor.touches.delete(event.pointerId);
      if (editor.pinch) {
        if (editor.touches.size === 0) editor.pinch = null;
        try { editCanvas.releasePointerCapture(event.pointerId); } catch (_) { /* Pointer capture is optional. */ }
        event.preventDefault();
        return;
      }
    }
    if (event.pointerId !== editor.pointerId) return;
    event.preventDefault();
    if (!editor.pan && editor.stroke) continueEditorStroke(pointerToCell(event));
    endEditorStroke();
    editor.pan = null;
    editor.pointerId = null;
    try { editCanvas.releasePointerCapture(event.pointerId); } catch (_) { /* Pointer capture is optional. */ }
  }

  function handleEditorKeydown(event) {
    if (editor.mode !== "editing") return;
    const moves = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1]
    };
    if (moves[event.key]) {
      event.preventDefault();
      if (editor.tool === "pan") {
        editCanvasScroll.scrollLeft += moves[event.key][0] * 44;
        editCanvasScroll.scrollTop += moves[event.key][1] * 44;
        return;
      }
      editor.cursorX += moves[event.key][0];
      editor.cursorY += moves[event.key][1];
      updateEditorCursor(true);
      return;
    }
    if ((event.key === "Enter" || event.key === " ") && editor.tool !== "pan") {
      event.preventDefault();
      beginEditorStroke();
      if (editor.tool === "colorErase") eraseEditorColor({ x: editor.cursorX, y: editor.cursorY });
      else if (editor.tool === "fill" || editor.tool === "fillErase") floodFillEditor({ x: editor.cursorX, y: editor.cursorY });
      else continueEditorStroke({ x: editor.cursorX, y: editor.cursorY });
      endEditorStroke();
      return;
    }
    if (event.key === "+" || event.key === "=") {
      event.preventDefault();
      stepEditorZoom(1);
    } else if (event.key === "-") {
      event.preventDefault();
      stepEditorZoom(-1);
    } else if (event.key === "0") {
      event.preventDefault();
      editor.fit = true;
      applyEditorZoom();
    }
  }

  function updateControlState() {
    if (referenceStyleButton) referenceStyleButton.disabled = referencePalette.length === 0;
    document.querySelectorAll("[data-style]").forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.style === activeStyle));
    });
    document.querySelectorAll("[data-dither]").forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.dither === dither));
    });
    document.querySelectorAll("[data-flat-fill]").forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.flatFill === flatFill));
    });
    document.querySelectorAll("[data-accent-keep]").forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.accentKeep === (accentKeep ? "on" : "off")));
    });
    document.querySelectorAll("[data-skin-tone]").forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.skinTone === (skinToneKeep ? "on" : "off")));
    });
    document.querySelectorAll("[data-grid-snap]").forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.gridSnap === gridSnap));
    });
    document.querySelectorAll("[data-cell-color]").forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.cellColor === cellColorSampling));
    });
    document.querySelectorAll("[data-bg-remove]").forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.bgRemove === backgroundCut));
    });
    document.querySelectorAll("[data-outline]").forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.outline === outline));
    });
    document.querySelectorAll("[data-background]").forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.background === toneBackground));
    });

    styleHelp.textContent = activeStyle === "game"
      ? (gameHardwareSettings[gameHardware] || gameHardwareSettings.gb).description
      : styleDescriptions[activeStyle];
    pixelSizeOut.textContent = `${Number(pixelSize.value).toFixed(1)} px`;
    if (gridSuggestButton) {
      const suggest = uncertainGridBlock > 0 && gridSnap === "auto";
      gridSuggestButton.hidden = !suggest;
      if (suggest) gridSuggestButton.textContent = `${uncertainGridBlock.toFixed(1)}pxで試す`;
    }
    if (gridSnapStatus) gridSnapStatus.textContent = gridFallbackReason || (gridSnap === "auto"
        ? (detectedGridSize ? `検出 ${detectedGridSize.toFixed(1)}px / 使用 ${appliedGridSize.toFixed(1)}px。スライダーで調整できます。` : "画像を選ぶと元のドット間隔を検出します。検出後もスライダーで調整できます。")
        : "スライダーでドットの大きさを決めます。元の形を保ちやすいモードです。");
    saturationOut.textContent = `${saturationBoost.value}%`;
    contrastOut.textContent = `${contrastBoost.value}%`;
    edgeOut.textContent = `${edgeBoost.value}%`;
    toneThresholdOut.textContent = `${toneThreshold.value}%`;

    const fixed = fixedPalette();
    const nativeColors = usesNativeColors();
    const referenceCanResample = activeStyle === "reference" && Boolean(referenceImage);
    const paletteFixed = Boolean(fixed);
    const colorCountLocked = paletteFixed && !referenceCanResample;
    colorCount.disabled = colorCountLocked || nativeColors;
    document.querySelectorAll("[data-accent-keep]").forEach((button) => {
      button.disabled = paletteFixed || nativeColors || isTwoTone();
    });
    document.querySelectorAll("[data-skin-tone]").forEach((button) => {
      button.disabled = paletteFixed || nativeColors || isTwoTone();
    });
    if (nativeColors) colorCountOut.textContent = "減色なし";
    else if (isTwoTone()) colorCountOut.textContent = toneBackground === "paper" ? "2色" : "1色＋透明";
    else if (fixed) colorCountOut.textContent = `${fixed.length}色`;
    else colorCountOut.textContent = `${colorCount.value}色`;

    twoToneSettings.hidden = !isTwoTone();
    customSettings.hidden = activeStyle !== "custom";
    if (gameSettings) gameSettings.hidden = activeStyle !== "game";
    const cellColorAvailable = usesStructuredGrid()
      && gridSnap === "auto"
      && (!sourceImage || detectedGridSize > 0);
    if (cellColorSettings) cellColorSettings.hidden = !cellColorAvailable;
    const directSamplingAvailable = outputDots > 0 && activeStyle !== "photo";
    if (directSamplingSettings) directSamplingSettings.hidden = !directSamplingAvailable;
    if (directSamplingMode) directSamplingMode.value = requestedCellSampling;
    document.querySelectorAll("[data-output-dots]").forEach((button) => {
      button.setAttribute("aria-pressed", String(Number(button.dataset.outputDots) === outputDots));
      button.disabled = false;
    });
    pixelSize.disabled = outputDots > 0;
    document.querySelectorAll("[data-game-hardware]").forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.gameHardware === gameHardware));
    });
    outlineSettings.hidden = isTwoTone();

    if (!sourceImage) {
      updatePalettePreview(fixed || [[19, 32, 51], [97, 112, 134], [169, 200, 255], [244, 247, 251]]);
      if (nativeColors) paletteStatus.textContent = "画像を選ぶと元の色を表示します";
      else if (fixed) paletteStatus.textContent = `${fixed.length}色の固定配色です`;
      else {
        currentPaletteHex = [];
        if (paletteCopyButton) paletteCopyButton.disabled = true;
        if (paletteExportButton) paletteExportButton.disabled = true;
        if (palettePngButton) palettePngButton.disabled = true;
        paletteStatus.textContent = "画像を選ぶと色が表示されます";
      }
    }
  }

  function setStyle(style, announce = true) {
    const next = styleSettings[style];
    if (!next) return;
    if (style === "reference" && !referencePalette.length) {
      if (referenceSettings) referenceSettings.open = true;
      setInlineStatus(referenceStatus, "先に参考画像を選んでください。", true);
      return;
    }
    activeStyle = style;
    if (style === "refine" || style === "craft") outputDots = 0;
    pixelSize.value = String(next.pixel);
    if (next.colors) colorCount.value = String(next.colors);
    dither = next.dither;
    gridSnap = next.gridSnap || "off";
    detectedGridSize = 0;
    appliedGridSize = 0;
    gridSizeAdjusted = false;
    gridConfidenceOverride = false;
    uncertainGridBlock = 0;
    cellColorSampling = "palette";
    accentKeep = Boolean(next.accentKeep);
    skinToneKeep = false;
    flatFill = next.flatFill;
    outline = next.outline;
    saturationBoost.value = String(next.saturation);
    contrastBoost.value = String(next.contrast);
    edgeBoost.value = String(next.edge);
    if (next.threshold != null) toneThreshold.value = String(next.threshold);
    if (style === "game") applyGameHardwareSettings();
    updateControlState();
    scheduleRender(announce && sourceImage ? "仕上がりを変更しました。" : "");
    if (announce) track("pixel_style_change", { style_name: style });
  }

  function setOutputDots(value) {
    const next = Number(value) || 0;
    if (outputDots === next) return;
    outputDots = next;
    updateControlState();
    scheduleRender(next > 0 ? `長辺${next}ドットで書き出します。` : "ドットの大きさで決める設定に戻しました。");
    if (next > 0) track("pixel_output_size", { dots: next });
  }

  /* 出力サイズの決め方。
     出力ドット数が指定されていれば「長辺が指定ドット数」になるよう、縦横比を保って割り当てる。
     未指定なら従来どおり、格子検出の結果かドットの大きさから求める。 */
  function resolveOutputSize(sourceWidth, sourceHeight, block, snapped) {
    if (outputDots > 0) {
      const longest = Math.max(1, Math.max(sourceWidth, sourceHeight));
      const dots = Math.min(outputDots, longest);
      const ratio = dots / longest;
      return {
        width: Math.max(1, Math.min(dots, Math.round(sourceWidth * ratio))),
        height: Math.max(1, Math.min(dots, Math.round(sourceHeight * ratio))),
        block: Math.max(1, longest / dots)
      };
    }
    if (snapped) return { width: snapped.canvas.width, height: snapped.canvas.height, block };
    return {
      width: Math.max(1, Math.round(sourceWidth / block)),
      height: Math.max(1, Math.round(sourceHeight / block)),
      block
    };
  }

  /* 出力ドット数を明示した場合は、検出した小さい格子を拡大せず、元画像を
     指定サイズのセルへ直接分ける。初期値の最頻色は5bit単位で近い色をまとめ、
     最も多い組の元RGB平均を採用する。中央・平均・中央値もここで切り替え、
     グローバルな減色はこの後の通常処理へ任せる。 */
  function drawRequestedCellSample(source, targetContext, targetWidth, targetHeight, samplingMode = requestedCellSampling) {
    const imageWidth = source.naturalWidth || source.width;
    const imageHeight = source.naturalHeight || source.height;
    if (!imageWidth || !imageHeight || !targetWidth || !targetHeight) return false;

    const sample = document.createElement("canvas");
    const sampleScale = Math.min(1, MAX_SOURCE_EDGE / Math.max(imageWidth, imageHeight));
    sample.width = Math.max(1, Math.round(imageWidth * sampleScale));
    sample.height = Math.max(1, Math.round(imageHeight * sampleScale));
    const sampleContext = sample.getContext("2d", { willReadFrequently: true });
    sampleContext.imageSmoothingEnabled = sampleScale < 1;
    if (sampleScale < 1) sampleContext.imageSmoothingQuality = "high";
    sampleContext.drawImage(source, 0, 0, sample.width, sample.height);

    const sourcePixels = sampleContext.getImageData(0, 0, sample.width, sample.height).data;
    const output = targetContext.createImageData(targetWidth, targetHeight);
    const cellWidth = sample.width / targetWidth;
    const cellHeight = sample.height / targetHeight;
    const medianValues = [[], [], [], []];
    const medianHistograms = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];

    for (let targetY = 0; targetY < targetHeight; targetY += 1) {
      const sourceTop = Math.max(0, Math.floor(targetY * cellHeight));
      const sourceBottom = Math.max(sourceTop + 1, Math.min(sample.height, Math.floor((targetY + 1) * cellHeight)));
      for (let targetX = 0; targetX < targetWidth; targetX += 1) {
        const sourceLeft = Math.max(0, Math.floor(targetX * cellWidth));
        const sourceRight = Math.max(sourceLeft + 1, Math.min(sample.width, Math.floor((targetX + 1) * cellWidth)));
        const target = (targetY * targetWidth + targetX) * 4;

        if (samplingMode === "center") {
          const sourceX = Math.min(sample.width - 1, Math.floor((sourceLeft + sourceRight) / 2));
          const sourceY = Math.min(sample.height - 1, Math.floor((sourceTop + sourceBottom) / 2));
          const offset = (sourceY * sample.width + sourceX) * 4;
          output.data[target] = sourcePixels[offset];
          output.data[target + 1] = sourcePixels[offset + 1];
          output.data[target + 2] = sourcePixels[offset + 2];
          output.data[target + 3] = sourcePixels[offset + 3];
          continue;
        }

        if (samplingMode === "average") {
          const sums = [0, 0, 0, 0];
          let count = 0;
          for (let sourceY = sourceTop; sourceY < sourceBottom; sourceY += 1) {
            for (let sourceX = sourceLeft; sourceX < sourceRight; sourceX += 1) {
              const offset = (sourceY * sample.width + sourceX) * 4;
              sums[0] += sourcePixels[offset];
              sums[1] += sourcePixels[offset + 1];
              sums[2] += sourcePixels[offset + 2];
              sums[3] += sourcePixels[offset + 3];
              count += 1;
            }
          }
          output.data[target] = Math.round(sums[0] / count);
          output.data[target + 1] = Math.round(sums[1] / count);
          output.data[target + 2] = Math.round(sums[2] / count);
          output.data[target + 3] = Math.round(sums[3] / count);
          continue;
        }

        if (samplingMode === "median") {
          const pixelCount = (sourceRight - sourceLeft) * (sourceBottom - sourceTop);
          const useHistogram = pixelCount > 64;
          const channels = useHistogram ? medianHistograms : medianValues;
          channels.forEach((channel) => {
            if (useHistogram) channel.fill(0);
            else channel.length = 0;
          });
          let count = 0;
          for (let sourceY = sourceTop; sourceY < sourceBottom; sourceY += 1) {
            for (let sourceX = sourceLeft; sourceX < sourceRight; sourceX += 1) {
              const offset = (sourceY * sample.width + sourceX) * 4;
              for (let channel = 0; channel < 4; channel += 1) {
                const value = sourcePixels[offset + channel];
                if (useHistogram) channels[channel][value] += 1;
                else channels[channel].push(value);
              }
              count += 1;
            }
          }
          const middle = Math.floor(count / 2);
          channels.forEach((values, channel) => {
            if (!useHistogram) {
              values.sort((left, right) => left - right);
              output.data[target + channel] = values[middle];
            } else {
              let seen = 0;
              for (let value = 0; value < values.length; value += 1) {
                seen += values[value];
                if (seen > middle) {
                  output.data[target + channel] = value;
                  break;
                }
              }
            }
          });
          continue;
        }

        const bins = [];
        /* 512ドット時のセルは数画素なので配列探索の方が軽い。16〜64ドットの
           大きなセルだけMapへ切り替え、色の多い写真でも探索量を増やさない。 */
        const binMap = (sourceRight - sourceLeft) * (sourceBottom - sourceTop) > 64
          ? new Map()
          : null;
        let winner = null;

        for (let sourceY = sourceTop; sourceY < sourceBottom; sourceY += 1) {
          for (let sourceX = sourceLeft; sourceX < sourceRight; sourceX += 1) {
            const offset = (sourceY * sample.width + sourceX) * 4;
            const alpha = sourcePixels[offset + 3];
            const key = alpha < 32
              ? -1
              : ((sourcePixels[offset] >> 3) << 10)
                | ((sourcePixels[offset + 1] >> 3) << 5)
                | (sourcePixels[offset + 2] >> 3);
            let entry = binMap?.get(key) || null;
            if (!entry) {
              for (let index = 0; index < bins.length; index += 1) {
                if (bins[index].key === key) {
                  entry = bins[index];
                  break;
                }
              }
            }
            if (!entry) {
              entry = { key, count: 0, sums: [0, 0, 0, 0] };
              bins.push(entry);
              if (binMap) binMap.set(key, entry);
            }
            entry.count += 1;
            if (key >= 0) {
              entry.sums[0] += sourcePixels[offset];
              entry.sums[1] += sourcePixels[offset + 1];
              entry.sums[2] += sourcePixels[offset + 2];
              entry.sums[3] += alpha;
            }
            /* 同数時はセル内で先に現れた色を維持し、毎回同じ結果にする。 */
            if (!winner || entry.count > winner.count) winner = entry;
          }
        }

        if (!winner || winner.key < 0) continue;
        output.data[target] = Math.round(winner.sums[0] / winner.count);
        output.data[target + 1] = Math.round(winner.sums[1] / winner.count);
        output.data[target + 2] = Math.round(winner.sums[2] / winner.count);
        output.data[target + 3] = Math.round(winner.sums[3] / winner.count);
      }
    }
    targetContext.putImageData(output, 0, 0);
    return true;
  }

  function usesDirectRequestedSampling() {
    return outputDots > 0 && activeStyle !== "photo";
  }

  function rasterBlockSize(block) {
    return Math.max(1, Math.round(Number(block) || 1));
  }

  function usesSmallIconOutput() {
    // AI-generated transparent PNGs often use alpha 253/254 across the subject.
    // Keep structured 64px icons crisp without changing 64px output in other modes.
    return SMALL_ICON_DOT_SIZES.has(outputDots) || (usesStructuredGrid() && outputDots === 64);
  }

  /* 16px・32pxと構造化モードの64pxでは、縮小後の半透明な縁を整理する。
     色変換とは分けて行い、ほかの64pxモードの違いはそのまま残す。 */
  function normalizeSmallIconAlpha(targetContext, width, height) {
    if (!usesSmallIconOutput() || !width || !height) return;
    const image = targetContext.getImageData(0, 0, width, height);
    const data = image.data;
    let hasPartialAlpha = false;
    for (let offset = 0; offset < data.length; offset += 4) {
      const alpha = data[offset + 3];
      if (alpha > 0 && alpha < 255) hasPartialAlpha = true;
      if (alpha < SMALL_ICON_ALPHA_THRESHOLD) {
        data[offset] = 0;
        data[offset + 1] = 0;
        data[offset + 2] = 0;
        data[offset + 3] = 0;
      } else {
        data[offset + 3] = 255;
      }
    }
    if (hasPartialAlpha) targetContext.putImageData(image, 0, 0);
  }

  function animationFrameSize(logicalWidth, logicalHeight, desiredBlock, frameCount) {
    const safeFrames = Math.max(1, frameCount);
    const edgeScale = VIDEO_MAX_EDGE / Math.max(logicalWidth, logicalHeight);
    const totalScale = Math.sqrt(VIDEO_MAX_TOTAL_PIXELS / (logicalWidth * logicalHeight * safeFrames));
    const allowedScale = Math.min(desiredBlock, edgeScale, totalScale);
    const integerBlock = Math.floor(allowedScale);
    const contentWidth = integerBlock >= 1
      ? logicalWidth * integerBlock
      : Math.max(2, Math.floor(logicalWidth * Math.max(.01, allowedScale)));
    const contentHeight = integerBlock >= 1
      ? logicalHeight * integerBlock
      : Math.max(2, Math.floor(logicalHeight * Math.max(.01, allowedScale)));
    return {
      width: contentWidth + (contentWidth % 2),
      height: contentHeight + (contentHeight % 2),
      contentWidth,
      contentHeight,
      resized: contentWidth !== logicalWidth * desiredBlock || contentHeight !== logicalHeight * desiredBlock
    };
  }

  function render() {
    updateControlState();
    if (editor.mode !== "convert") return;
    if (!sourceImage || !context || !smallContext) return;

    const block = Number(pixelSize.value);
    const scale = Math.min(1, MAX_SOURCE_EDGE / Math.max(sourceImage.naturalWidth, sourceImage.naturalHeight));
    const sourceWidth = Math.max(1, Math.round(sourceImage.naturalWidth * scale));
    const sourceHeight = Math.max(1, Math.round(sourceImage.naturalHeight * scale));
    /* 出力サイズを指定した時は、そのサイズで元画像から直接セル色を拾う。
       先に検出格子へ潰してから拡大すると、文字や1ドット線が戻らないため。 */
    gridFallbackReason = "";
    const directRequestedSampling = usesDirectRequestedSampling();
    const gridResult = !directRequestedSampling && gridSnap === "auto" && activeStyle !== "photo"
      ? snapSourceGrid(sourceImage, sourceWidth, sourceHeight) : null;
    const preserveNativeDetail = Boolean(gridResult?.preserveNativeDetail);
    const snapped = preserveNativeDetail ? null : gridResult;
    if (preserveNativeDetail && !gridSizeAdjusted) pixelSize.value = "1";
    const { width, height, block: appliedBlock } = resolveOutputSize(
      sourceWidth,
      sourceHeight,
      preserveNativeDetail ? 1 : block,
      snapped
    );

    smallCanvas.width = width;
    smallCanvas.height = height;
    smallContext.clearRect(0, 0, width, height);
    /* 縮小するのに補間を切ると、1ドットにつき元画像の1画素しか見ない。
       イラストの細い輪郭線がその1点に当たると、周りが明るくてもドット全体が
       最暗色になり、面の境目に黒い柱が立つ。
       実測（1254pxのイラストを157ドットへ）: 元のセル平均が 215,192,167 の
       位置にパレット最暗色 75,27,11 が入り、全体の2.6%が元より40以上暗かった。
       面で平均すればセルの代表色になる。
       格子スナップ後はセル多数決で色を決めており、そちらのほうが細線に強いので
       手を入れない。等倍で描くときは縮小が起きず、この判定は自動的に外れる。 */
    /* AI補正と手打ち風は、格子検出が外れた場合も補間しない。
       高品質補間で縮小してからドットを拡大すると、元がピクセルアートでも
       セル内に中間色が生まれ、輪郭と色面がぼけて見えるため。 */
    const shrinkingSource = !directRequestedSampling && !usesStructuredGrid() && !snapped
      && (sourceImage.naturalWidth > width || sourceImage.naturalHeight > height);
    const smoothSampling = activeStyle === "photo" || shrinkingSource;
    smallContext.imageSmoothingEnabled = smoothSampling;
    if (smoothSampling) smallContext.imageSmoothingQuality = "high";
    if (directRequestedSampling) drawRequestedCellSample(sourceImage, smallContext, width, height);
    else if (snapped) smallContext.drawImage(snapped.canvas, 0, 0, width, height);
    else smallContext.drawImage(sourceImage, 0, 0, width, height);
    normalizeSmallIconAlpha(smallContext, width, height);

    const fixed = fixedPalette();
    let palette;
    if (usesStructuredGrid() && snapped && !directRequestedSampling) {
      const pixels = smallContext.getImageData(0, 0, width, height);
      mergeSnappedCellColors(pixels.data, width, height);
      if (activeStyle === "craft") tidyPixelClusters(pixels.data, width, height);
      smallContext.putImageData(pixels, 0, 0);
      palette = paletteFromContext(smallContext, width, height, 64);
    } else if (usesNativeColors()) {
      palette = [];
    } else {
      const pixels = smallContext.getImageData(0, 0, width, height);
      if (preserveNativeDetail && activeStyle === "craft") cleanOpaqueBackgroundFringe(pixels.data, width, height);
      const requestedPalette = fixed || (preserveNativeDetail ? null : stableAutoPalette(Number(colorCount.value)));
      palette = processPixels(pixels.data, width, height, requestedPalette, Number(colorCount.value));
      if (activeStyle === "craft") tidyPixelClusters(pixels.data, width, height);
      smallContext.putImageData(pixels, 0, 0);
      if (activeStyle === "craft") palette = paletteFromContext(smallContext, width, height, 64);
    }

    if (backgroundCut === "auto") removeFlatBackground(smallContext, width, height);
    if (usesNativeColors()) palette = nativePaletteFromContext(smallContext, width, height, 64);

    const renderedBlock = rasterBlockSize(appliedBlock);
    canvas.width = Math.max(1, width * renderedBlock);
    canvas.height = Math.max(1, height * renderedBlock);
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.imageSmoothingEnabled = false;
    context.drawImage(smallCanvas, 0, 0, canvas.width, canvas.height);

    detectedGridSize = snapped ? snapped.detectedBlock : 0;
    appliedGridSize = renderedBlock;
    updateControlState();
    updatePalettePreview(palette);
    updateConversionStats(width, height, usesNativeColors() ? "native" : palette.length);
    if (usesNativeColors()) paletteStatus.textContent = "減色せず、元画像の色を使っています";
    else if (isTwoTone()) paletteStatus.textContent = toneBackground === "paper" ? "選んだ2色で変換しています" : "1色と透明背景で変換しています";
    else if (fixed) paletteStatus.textContent = `${palette.length}色の固定配色です`;
    else paletteStatus.textContent = `元画像から${palette.length}色を選びました`;

    stage.classList.add("has-image");
    syncPreviewDisplaySize();
    const saveLogicalGrid = usesStructuredGrid() && Boolean(snapped);
    const savedWidth = outputDots > 0 || saveLogicalGrid ? width : canvas.width;
    const savedHeight = outputDots > 0 || saveLogicalGrid ? height : canvas.height;
    stageMeta.textContent = `ドット ${width} × ${height} / PNG ${savedWidth} × ${savedHeight}px`;
    canvas.setAttribute("aria-label", `変換後のドット絵プレビュー。${width}×${height}ドット、${usesNativeColors() ? "減色なし" : `${palette.length}色`}`);
    lastRender = { width, height, block: renderedBlock, paletteCount: usesNativeColors() ? 0 : palette.length, settingsKey: renderSettingsKey() };
    saveButton.disabled = false;
    resetButton.disabled = false;
    stage.setAttribute("aria-busy", "false");
    syncEditorModeUi();
  }

  function renderCurrentSettings(message = "") {
    try {
      render();
      if (message) setStatus(message);
      return true;
    } catch (error) {
      console.error("[PIXEL MAKER RENDER]", error);
      stage.setAttribute("aria-busy", "false");
      setStatus("変換できませんでした。別の画像か、少ない色数でお試しください。", true);
      return false;
    }
  }

  function applyEditedSettingsChange() {
    if (!sourceImage || editor.mode !== "edited") return false;
    if (renderSettingsKey() === lastRender.settingsKey) {
      stage.setAttribute("aria-busy", "false");
      return true;
    }

    let editedBackup;
    try {
      const smallCopy = document.createElement("canvas");
      smallCopy.width = smallCanvas.width;
      smallCopy.height = smallCanvas.height;
      const copyContext = smallCopy.getContext("2d");
      if (!copyContext) throw new Error("Canvas backup is unavailable");
      copyContext.imageSmoothingEnabled = false;
      copyContext.drawImage(smallCanvas, 0, 0);
      editedBackup = {
        smallCopy,
        lastRender: { ...lastRender },
        mode: editor.mode,
        entryMode: editor.entryMode,
        paletteHtml: palettePreview.innerHTML,
        paletteColumns: palettePreview.style.gridTemplateColumns,
        paletteHex: [...currentPaletteHex],
        paletteStatus: paletteStatus.textContent,
        stageMeta: stageMeta.textContent,
        canvasLabel: canvas.getAttribute("aria-label") || "手直し後のドット絵プレビュー"
      };
    } catch (error) {
      console.error("[PIXEL MAKER EDIT BACKUP]", error);
      restoreSettingsKey(lastRender.settingsKey);
      stage.setAttribute("aria-busy", "false");
      setStatus("設定を変更できなかったため、手直し済みの画像を残しています。", true);
      return false;
    }

    editor.mode = "convert";
    editor.entryMode = "convert";
    editor.undo.length = 0;
    editor.undoFloorDirty = false;
    editor.dirty = false;
    syncEditorModeUi();
    try {
      render();
      setStatus("設定を変更したため、手直しをリセットしました。");
      return true;
    } catch (error) {
      console.error("[PIXEL MAKER RENDER]", error);
      smallCanvas.width = editedBackup.smallCopy.width;
      smallCanvas.height = editedBackup.smallCopy.height;
      smallContext.clearRect(0, 0, smallCanvas.width, smallCanvas.height);
      smallContext.imageSmoothingEnabled = false;
      smallContext.drawImage(editedBackup.smallCopy, 0, 0);
      lastRender = editedBackup.lastRender;
      restoreSettingsKey(lastRender.settingsKey);
      canvas.width = lastRender.width * lastRender.block;
      canvas.height = lastRender.height * lastRender.block;
      context.clearRect(0, 0, canvas.width, canvas.height);
      context.imageSmoothingEnabled = false;
      context.drawImage(smallCanvas, 0, 0, canvas.width, canvas.height);
      palettePreview.innerHTML = editedBackup.paletteHtml;
      palettePreview.style.gridTemplateColumns = editedBackup.paletteColumns;
      currentPaletteHex = editedBackup.paletteHex;
      if (paletteCopyButton) paletteCopyButton.disabled = currentPaletteHex.length === 0;
      if (paletteExportButton) paletteExportButton.disabled = currentPaletteHex.length === 0;
      if (palettePngButton) palettePngButton.disabled = currentPaletteHex.length === 0;
      paletteStatus.textContent = editedBackup.paletteStatus;
      stageMeta.textContent = editedBackup.stageMeta;
      canvas.setAttribute("aria-label", editedBackup.canvasLabel);
      editor.mode = editedBackup.mode;
      editor.entryMode = editedBackup.entryMode;
      saveButton.disabled = false;
      resetButton.disabled = false;
      stage.classList.add("has-image");
      syncPreviewDisplaySize();
      stage.setAttribute("aria-busy", "false");
      syncEditorModeUi();
      setStatus("設定は反映されていません。手直し済みの画像を残しました。", true);
      return false;
    }
  }

  function scheduleRender(message = "") {
    updateControlState();
    if (editor.mode === "editing" || !sourceImage) return;
    window.cancelAnimationFrame(renderFrame);
    if (editor.mode === "edited") {
      if (renderSettingsKey() === lastRender.settingsKey) {
        stage.setAttribute("aria-busy", "false");
        renderFrame = 0;
        return;
      }
      stage.setAttribute("aria-busy", "true");
      renderFrame = window.requestAnimationFrame(() => {
        renderFrame = 0;
        applyEditedSettingsChange();
      });
      return;
    }
    stage.setAttribute("aria-busy", "true");
    renderFrame = window.requestAnimationFrame(() => {
      renderFrame = 0;
      renderCurrentSettings(message);
    });
  }

  function openImagePicker() {
    input.value = "";
    input.click();
  }

  function loadFile(file) {
    if (!file) return;
    if (file.type && !file.type.startsWith("image/")) {
      setStatus("この形式は読み込めません。JPG・PNG・WebPなどの画像を選んでください。", true);
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setStatus("画像が20MBを超えています。小さい画像を選んでください。", true);
      return;
    }

    /* 画像が変われば格子の確信度も変わる。前の画像で採用した上書きを
       持ち越すと、次の画像が黙って別の刻み方になる。 */
    gridConfidenceOverride = false;
    uncertainGridBlock = 0;

    isLoadingImage = true;
    syncEditorModeUi();
    setStatus("画像を読み込んでいます…");
    stage.setAttribute("aria-busy", "true");
    const requestId = ++loadRequestId;
    const candidateUrl = URL.createObjectURL(file);
    const candidateImage = new Image();
    candidateImage.onload = () => {
      if (requestId !== loadRequestId) {
        URL.revokeObjectURL(candidateUrl);
        return;
      }
      if (renderFrame) {
        window.cancelAnimationFrame(renderFrame);
        renderFrame = 0;
        if (sourceImage && editor.mode === "convert") {
          try { render(); } catch (error) { console.error("[PIXEL MAKER PREVIOUS RENDER]", error); }
        }
      }

      const previous = {
        sourceImage,
        sourceObjectUrl,
        mode: editor.mode,
        entryMode: editor.entryMode,
        lastRender: { ...lastRender },
        paletteHtml: palettePreview.innerHTML,
        paletteColumns: palettePreview.style.gridTemplateColumns,
        paletteHex: [...currentPaletteHex],
        paletteStatus: paletteStatus.textContent,
        stageMeta: stageMeta.textContent,
        canvasLabel: canvas.getAttribute("aria-label") || "変換後のドット絵プレビュー",
        hasImage: stage.classList.contains("has-image"),
        saveDisabled: saveButton.disabled,
        resetDisabled: resetButton.disabled,
        changeImageText: changeImageButton.textContent,
        originalSrc: originalPreview.getAttribute("src") || "",
        previewMode,
        settingsKey: renderSettingsKey(),
        outputDots
      };
      const previousUsable = Boolean(previous.sourceImage && smallCanvas.width && previous.lastRender.block && canvas.width);
      let previousSmall = null;
      if (previousUsable) {
        try {
          previousSmall = document.createElement("canvas");
          previousSmall.width = smallCanvas.width;
          previousSmall.height = smallCanvas.height;
          const previousSmallContext = previousSmall.getContext("2d");
          previousSmallContext.imageSmoothingEnabled = false;
          previousSmallContext.drawImage(smallCanvas, 0, 0);
        } catch (error) {
          console.error("[PIXEL MAKER LOAD BACKUP]", error);
          URL.revokeObjectURL(candidateUrl);
          isLoadingImage = false;
          stage.setAttribute("aria-busy", "false");
          syncEditorModeUi();
          setStatus("新しい画像を準備できませんでした。前の画像を残しています。", true);
          return;
        }
      }

      resetEditorState(false);
      sourceObjectUrl = candidateUrl;
      sourceImage = candidateImage;
      const originalCandidateUrl = URL.createObjectURL(file);
      originalPreview.src = originalCandidateUrl;
      changeImageButton.textContent = "別の画像・ZIPを選ぶ";
      resetButton.disabled = false;
      try {
        render();
      } catch (error) {
        console.error("[PIXEL MAKER LOAD RENDER]", error);
        URL.revokeObjectURL(candidateUrl);
        URL.revokeObjectURL(originalCandidateUrl);
        sourceObjectUrl = previous.sourceObjectUrl;
        sourceImage = previous.sourceImage;
        editor.mode = previous.mode;
        editor.entryMode = previous.entryMode;
        lastRender = previous.lastRender;
        restoreSettingsKey(previous.settingsKey);
        outputDots = previous.outputDots;
        updateControlState();
        if (previousUsable && previousSmall) {
          smallCanvas.width = previousSmall.width;
          smallCanvas.height = previousSmall.height;
          smallContext.clearRect(0, 0, smallCanvas.width, smallCanvas.height);
          smallContext.imageSmoothingEnabled = false;
          smallContext.drawImage(previousSmall, 0, 0);
          canvas.width = previous.lastRender.width * previous.lastRender.block;
          canvas.height = previous.lastRender.height * previous.lastRender.block;
          context.clearRect(0, 0, canvas.width, canvas.height);
          context.imageSmoothingEnabled = false;
          context.drawImage(smallCanvas, 0, 0, canvas.width, canvas.height);
        } else {
          smallCanvas.width = 0;
          smallCanvas.height = 0;
          canvas.width = 0;
          canvas.height = 0;
        }
        palettePreview.innerHTML = previous.paletteHtml;
        palettePreview.style.gridTemplateColumns = previous.paletteColumns;
        currentPaletteHex = previous.paletteHex;
        if (paletteCopyButton) paletteCopyButton.disabled = currentPaletteHex.length === 0;
        if (paletteExportButton) paletteExportButton.disabled = currentPaletteHex.length === 0;
        if (palettePngButton) palettePngButton.disabled = currentPaletteHex.length === 0;
        paletteStatus.textContent = previous.paletteStatus;
        stageMeta.textContent = previous.stageMeta;
        canvas.setAttribute("aria-label", previous.canvasLabel);
        stage.classList.toggle("has-image", previous.hasImage);
        saveButton.disabled = previous.saveDisabled;
        resetButton.disabled = previous.resetDisabled;
        changeImageButton.textContent = previous.changeImageText;
        if (previous.originalSrc) originalPreview.src = previous.originalSrc;
        else originalPreview.removeAttribute("src");
        setPreviewMode(previous.previewMode, false);
        isLoadingImage = false;
        stage.setAttribute("aria-busy", "false");
        syncEditorModeUi();
        setStatus(previousUsable ? "新しい画像を変換できなかったため、前の画像を残しました。" : "画像を変換できませんでした。別の画像をお試しください。", true);
        return;
      }
      if (originalPreviewObjectUrl) URL.revokeObjectURL(originalPreviewObjectUrl);
      originalPreviewObjectUrl = originalCandidateUrl;
      setPreviewMode("after", false);
      if (previous.sourceObjectUrl) URL.revokeObjectURL(previous.sourceObjectUrl);
      isLoadingImage = false;
      syncEditorModeUi();
      setStatus("変換できました。仕上がりを選んで調整できます。");
      track("pixel_image_loaded", {
        image_type: file.type || "unknown",
        image_size_band: file.size < 1024 * 1024 ? "under_1mb" : file.size < 5 * 1024 * 1024 ? "1_to_5mb" : "over_5mb"
      });
    };
    candidateImage.onerror = () => {
      URL.revokeObjectURL(candidateUrl);
      if (requestId !== loadRequestId) return;
      isLoadingImage = false;
      stage.setAttribute("aria-busy", "false");
      syncEditorModeUi();
      setStatus("画像を読み込めませんでした。別の画像を選んでお試しください。", true);
    };
    candidateImage.src = candidateUrl;
  }

  function resetAll() {
    loadRequestId += 1;
    isLoadingImage = false;
    window.cancelAnimationFrame(renderFrame);
    renderFrame = 0;
    if (sourceObjectUrl) URL.revokeObjectURL(sourceObjectUrl);
    if (originalPreviewObjectUrl) URL.revokeObjectURL(originalPreviewObjectUrl);
    sourceObjectUrl = "";
    originalPreviewObjectUrl = "";
    sourceImage = null;
    originalPreview.removeAttribute("src");
    setPreviewMode("after", false);
    input.value = "";
    canvas.width = 0;
    canvas.height = 0;
    clearPreviewDisplaySize();
    stage.classList.remove("has-image", "is-dragging");
    stage.removeAttribute("aria-busy");
    stageMeta.textContent = "まだ画像が選ばれていません";
    if (conversionStats) conversionStats.hidden = true;
    saveButton.disabled = true;
    resetButton.disabled = true;
    changeImageButton.textContent = "画像・ZIPを選ぶ";
    if (exportScale) exportScale.value = "1";
    skinToneKeep = false;
    inkColor.value = "#0146ea";
    paperColor.value = "#f5f7fb";
    toneBackground = "paper";
    customInputs.forEach((item, index) => { item.value = defaultCustomColors[index]; });
    resetEditorState(false);
    clearBatch();
    gameHardware = "gb";
    outputDots = 0;
    requestedCellSampling = "dominant";
    setStyle(DEFAULT_STYLE, false);
    setStatus("最初の状態に戻しました。");
  }

  function setBatchStatus(message, isError = false) {
    if (!batchStatus) return;
    batchStatus.textContent = message;
    batchStatus.classList.toggle("is-error", isError);
  }

  function clearBatch() {
    batchEntries = [];
    batchZipName = "holometer-pixel-batch";
    if (batchCount) batchCount.textContent = "0枚";
    if (zipExportButton) zipExportButton.disabled = true;
    if (spriteExportButton) spriteExportButton.disabled = true;
    if (batchMovieButton) batchMovieButton.disabled = true;
    if (batchGifButton) batchGifButton.disabled = true;
    if (batchProgress) {
      batchProgress.hidden = true;
      batchProgress.value = 0;
    }
    setBatchStatus("PNG・JPEG・WebP・GIF・BMPを最大250枚まで。GIFは先頭フレームを使います。");
  }

  function setBatchBusy(next) {
    batchBusy = next;
    if (next) {
      batchDisabledState = [...document.querySelectorAll("button, input, select")]
        .map((control) => ({ control, disabled: control.disabled }));
      batchDisabledState.forEach(({ control }) => { control.disabled = true; });
    } else {
      batchDisabledState.forEach(({ control, disabled }) => { control.disabled = disabled; });
      batchDisabledState = [];
      if (zipExportButton) zipExportButton.disabled = batchEntries.length === 0;
      if (spriteExportButton) spriteExportButton.disabled = batchEntries.length === 0;
      if (batchMovieButton) batchMovieButton.disabled = batchEntries.length === 0;
      if (batchGifButton) batchGifButton.disabled = batchEntries.length === 0;
    }
  }

  function cleanZipPath(path) {
    return path.replace(/\\/g, "/").split("/").filter((part) => part && part !== "." && part !== "..").join("/");
  }

  function imageMime(path) {
    const extension = path.split(".").pop().toLowerCase();
    return ({ png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", bmp: "image/bmp" })[extension]
      || "application/octet-stream";
  }

  function unzipBytes(bytes) {
    return new Promise((resolve, reject) => {
      if (!window.fflate?.unzip) {
        reject(new Error("ZIP ENGINE NOT READY"));
        return;
      }
      window.fflate.unzip(bytes, (error, files) => error ? reject(error) : resolve(files));
    });
  }

  function zipBytes(files) {
    return new Promise((resolve, reject) => {
      window.fflate.zip(files, { level: 6 }, (error, data) => error ? reject(error) : resolve(data));
    });
  }

  async function loadBatchZip(file) {
    if (!file || batchBusy) return;
    if (file.size > BATCH_MAX_ZIP_BYTES) {
      setBatchStatus("ZIPは150MB以下にしてください。", true);
      return;
    }

    setBatchBusy(true);
    batchProgress.hidden = false;
    batchProgress.removeAttribute("value");
    setBatchStatus("ZIPを確認しています…");
    try {
      const files = await unzipBytes(new Uint8Array(await file.arrayBuffer()));
      const entries = [];
      let extractedBytes = 0;
      for (const [rawPath, bytes] of Object.entries(files)) {
        const path = cleanZipPath(rawPath);
        if (!path || path.startsWith("__MACOSX/") || !BATCH_IMAGE_EXTENSIONS.test(path)) continue;
        extractedBytes += bytes.byteLength;
        if (extractedBytes > BATCH_MAX_EXTRACTED_BYTES) throw new Error("EXTRACTED SIZE LIMIT");
        entries.push({ path, bytes, type: imageMime(path) });
        if (entries.length > BATCH_MAX_IMAGES) throw new Error("IMAGE COUNT LIMIT");
      }
      if (!entries.length) throw new Error("NO SUPPORTED IMAGES");

      batchEntries = entries;
      batchZipName = (file.name.replace(/\.zip$/i, "") || "holometer-pixel-batch").replace(/[^a-zA-Z0-9._-]+/g, "-");
      batchCount.textContent = `${entries.length}枚`;
      zipExportButton.disabled = false;
      spriteExportButton.disabled = false;
      batchMovieButton.disabled = false;
      batchGifButton.disabled = false;
      batchProgress.max = entries.length;
      batchProgress.value = 0;
      const first = entries[0];
      loadFile(new File([first.bytes], first.path.split("/").pop(), { type: first.type }));
      setBatchStatus(`${entries.length}枚を読み込みました。先頭画像で仕上がりを決めてから、まとめて保存してください。`);
      track("pixel_batch_loaded", { image_count: entries.length });
    } catch (error) {
      clearBatch();
      const messages = {
        "EXTRACTED SIZE LIMIT": "展開後の合計容量が600MBを超えています。ZIPを分けてください。",
        "IMAGE COUNT LIMIT": "画像が250枚を超えています。ZIPを分けてください。",
        "NO SUPPORTED IMAGES": "対応画像が見つかりません。PNG・JPEG・WebP・GIF・BMPを入れてください。",
        "ZIP ENGINE NOT READY": "ZIP機能を読み込めませんでした。ページを再読み込みしてください。"
      };
      setBatchStatus(messages[error.message] || "ZIPを読み込めませんでした。ファイルが壊れていないか確認してください。", true);
    } finally {
      batchProgress.hidden = true;
      zipInput.value = "";
      setBatchBusy(false);
    }
  }

  function decodeImage(blob) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(blob);
      const decoded = new Image();
      decoded.onload = () => resolve({ source: decoded, close: () => URL.revokeObjectURL(url) });
      decoded.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("IMAGE DECODE FAILED"));
      };
      decoded.src = url;
    });
  }

  function currentExportScale() {
    const scale = Number(exportScale?.value);
    return Number.isInteger(scale) && scale >= 1 && scale <= 10 ? scale : 1;
  }

  function exportCanvas(sourceCanvas) {
    const scale = currentExportScale();
    if (scale === 1) return sourceCanvas;

    const width = sourceCanvas.width * scale;
    const height = sourceCanvas.height * scale;
    if (!width || !height || width * height > MAX_EXPORT_PIXELS) throw new Error("EXPORT SIZE LIMIT");

    const enlarged = document.createElement("canvas");
    enlarged.width = width;
    enlarged.height = height;
    const enlargedContext = enlarged.getContext("2d", { alpha: true });
    enlargedContext.imageSmoothingEnabled = false;
    enlargedContext.drawImage(sourceCanvas, 0, 0, width, height);
    return enlarged;
  }

  function rawCanvasPngBytes(sourceCanvas) {
    return new Promise((resolve, reject) => {
      sourceCanvas.toBlob(async (blob) => {
        if (!blob) {
          reject(new Error("PNG ENCODE FAILED"));
          return;
        }
        resolve(new Uint8Array(await blob.arrayBuffer()));
      }, "image/png");
    });
  }

  function canvasPngBytes(sourceCanvas) {
    return rawCanvasPngBytes(exportCanvas(sourceCanvas));
  }

  function uniqueOutputPath(sourcePath, usedPaths) {
    const path = cleanZipPath(sourcePath);
    const slash = path.lastIndexOf("/");
    const directory = slash >= 0 ? path.slice(0, slash + 1) : "";
    const fileName = slash >= 0 ? path.slice(slash + 1) : path;
    const stem = fileName.replace(/\.[^.]+$/, "") || "image";
    let candidate = `${directory}${stem}-pixel.png`;
    let serial = 2;
    while (usedPaths.has(candidate.toLowerCase())) candidate = `${directory}${stem}-pixel-${serial++}.png`;
    usedPaths.add(candidate.toLowerCase());
    return candidate;
  }

  function renderBatchSource(source) {
    const imageWidth = source.naturalWidth || source.width;
    const imageHeight = source.naturalHeight || source.height;
    const block = Number(pixelSize.value);
    const scale = Math.min(1, MAX_SOURCE_EDGE / Math.max(imageWidth, imageHeight));
    const sourceWidth = Math.max(1, Math.round(imageWidth * scale));
    const sourceHeight = Math.max(1, Math.round(imageHeight * scale));
    gridFallbackReason = "";
    const directRequestedSampling = usesDirectRequestedSampling();
    const gridResult = !directRequestedSampling && gridSnap === "auto" && activeStyle !== "photo"
      ? snapSourceGrid(source, sourceWidth, sourceHeight) : null;
    const preserveNativeDetail = Boolean(gridResult?.preserveNativeDetail);
    const snapped = preserveNativeDetail ? null : gridResult;
    const { width, height, block: appliedBlock } = resolveOutputSize(
      sourceWidth,
      sourceHeight,
      preserveNativeDetail ? 1 : block,
      snapped
    );

    batchSmallCanvas.width = width;
    batchSmallCanvas.height = height;
    batchSmallContext.clearRect(0, 0, width, height);
    const shrinkingSource = !directRequestedSampling && !usesStructuredGrid() && !snapped
      && (source.naturalWidth > width || source.naturalHeight > height);
    const smoothSampling = activeStyle === "photo" || shrinkingSource;
    batchSmallContext.imageSmoothingEnabled = smoothSampling;
    if (smoothSampling) batchSmallContext.imageSmoothingQuality = "high";
    if (directRequestedSampling) drawRequestedCellSample(source, batchSmallContext, width, height);
    else if (snapped) batchSmallContext.drawImage(snapped.canvas, 0, 0, width, height);
    else batchSmallContext.drawImage(source, 0, 0, width, height);
    normalizeSmallIconAlpha(batchSmallContext, width, height);

    const saveLogicalGrid = usesStructuredGrid() && Boolean(snapped) && !directRequestedSampling;
    if (saveLogicalGrid && activeStyle === "craft") {
      const pixels = batchSmallContext.getImageData(0, 0, width, height);
      tidyPixelClusters(pixels.data, width, height);
      batchSmallContext.putImageData(pixels, 0, 0);
    } else if (!saveLogicalGrid && !usesNativeColors()) {
      const fixed = fixedPalette();
      const pixels = batchSmallContext.getImageData(0, 0, width, height);
      if (preserveNativeDetail && activeStyle === "craft") cleanOpaqueBackgroundFringe(pixels.data, width, height);
      const requestedPalette = fixed || (preserveNativeDetail ? null : autoPaletteForSource(source, Number(colorCount.value)));
      processPixels(pixels.data, width, height, requestedPalette, Number(colorCount.value));
      if (activeStyle === "craft") tidyPixelClusters(pixels.data, width, height);
      batchSmallContext.putImageData(pixels, 0, 0);
    }

    if (outputDots > 0 || saveLogicalGrid) {
      batchCanvas.width = width;
      batchCanvas.height = height;
    } else {
      const renderedBlock = rasterBlockSize(appliedBlock);
      batchCanvas.width = Math.max(1, width * renderedBlock);
      batchCanvas.height = Math.max(1, height * renderedBlock);
    }
    /* 単体保存と挙動を揃える。ここを飛ばすとZIPだけ背景が残る */
    if (backgroundCut === "auto") removeFlatBackground(batchSmallContext, width, height);
    const targetContext = batchCanvas.getContext("2d", { alpha: true });
    targetContext.clearRect(0, 0, batchCanvas.width, batchCanvas.height);
    targetContext.imageSmoothingEnabled = false;
    targetContext.drawImage(batchSmallCanvas, 0, 0, batchCanvas.width, batchCanvas.height);
  }

  function currentBatchSettings() {
    return {
      style: activeStyle,
      pixelSize: Number(pixelSize.value),
      outputDots,
      colorCount: Number(colorCount.value),
      cellSampling: requestedCellSampling,
      dither,
      gridSnap,
      backgroundCut,
      accentKeep,
      skinToneKeep,
      flatFill,
      outline,
      saturation: Number(saturationBoost.value),
      contrast: Number(contrastBoost.value),
      edgeClean: Number(edgeBoost.value),
      twoTone: {
        ink: inkColor.value,
        paper: paperColor.value,
        threshold: Number(toneThreshold.value),
        background: toneBackground
      },
      customPalette: customInputs.map((control) => control.value),
      exportScale: currentExportScale()
    };
  }

  async function exportBatchZip() {
    if (!batchEntries.length || batchBusy) return;
    setBatchBusy(true);
    batchProgress.hidden = false;
    batchProgress.max = batchEntries.length;
    batchProgress.value = 0;
    setBatchStatus(`0 / ${batchEntries.length} 変換中…`);
    const outputFiles = {};
    const usedPaths = new Set();
    const failures = [];

    try {
      for (let index = 0; index < batchEntries.length; index += 1) {
        const entry = batchEntries[index];
        let decoded = null;
        try {
          decoded = await decodeImage(new Blob([entry.bytes], { type: entry.type }));
          const width = decoded.source.naturalWidth || decoded.source.width;
          const height = decoded.source.naturalHeight || decoded.source.height;
          if (!width || !height || width * height > BATCH_MAX_IMAGE_PIXELS) throw new Error("IMAGE SIZE LIMIT");
          renderBatchSource(decoded.source);
          outputFiles[uniqueOutputPath(entry.path, usedPaths)] = await canvasPngBytes(batchCanvas);
        } catch (error) {
          failures.push({ file: entry.path, reason: error.message || "CONVERT FAILED" });
        } finally {
          decoded?.close();
        }
        batchProgress.value = index + 1;
        setBatchStatus(`${index + 1} / ${batchEntries.length} 変換中…${failures.length ? ` / ${failures.length}件スキップ` : ""}`);
        await new Promise((resolve) => requestAnimationFrame(resolve));
      }

      const settings = {
        tool: "Holometer ドット絵変換ツール",
        generatedAt: new Date().toISOString(),
        inputArchive: `${batchZipName}.zip`,
        processed: Object.keys(outputFiles).length,
        failed: failures,
        settings: currentBatchSettings()
      };
      outputFiles["holometer-pixel-settings.json"] = window.fflate.strToU8(`${JSON.stringify(settings, null, 2)}\n`);
      setBatchStatus("PNGをZIPへまとめています…");
      const zipped = await zipBytes(outputFiles);
      downloadBlob(new Blob([zipped], { type: "application/zip" }), `${batchZipName}-pixel.zip`);
      setBatchStatus(`${Object.keys(outputFiles).length - 1}枚を書き出しました。${failures.length ? `${failures.length}件は設定JSONで確認できます。` : ""}`);
      track("pixel_batch_download", { processed: Object.keys(outputFiles).length - 1, failed: failures.length, export_scale: currentExportScale() });
    } catch (error) {
      console.error("[PIXEL MAKER BATCH]", error);
      setBatchStatus("一括書き出しに失敗しました。ZIPを分けるか、少ない色数でお試しください。", true);
    } finally {
      setBatchBusy(false);
      batchProgress.hidden = true;
    }
  }

  async function exportSpriteSheet() {
    if (!batchEntries.length || batchBusy) return;
    const entries = batchEntries;
    setBatchBusy(true);
    batchProgress.hidden = false;
    batchProgress.max = entries.length;
    batchProgress.value = 0;
    setBatchStatus(`0 / ${entries.length} フレーム変換中…`);
    const frames = [];
    try {
      for (let index = 0; index < entries.length; index += 1) {
        const entry = entries[index];
        const decoded = await decodeImage(new Blob([entry.bytes], { type: entry.type }));
        try {
          renderBatchSource(decoded.source);
          const frame = document.createElement("canvas");
          frame.width = batchCanvas.width; frame.height = batchCanvas.height;
          frame.getContext("2d", { alpha: true }).drawImage(batchCanvas, 0, 0);
          frames.push(frame);
        } finally { decoded.close(); }
        batchProgress.value = index + 1;
        setBatchStatus(`${index + 1} / ${entries.length} フレーム変換中…`);
        await new Promise((resolve) => requestAnimationFrame(resolve));
      }
      const columns = spriteColumns.value === "auto" ? Math.ceil(Math.sqrt(frames.length)) : Math.min(frames.length, Number(spriteColumns.value));
      const rows = Math.ceil(frames.length / columns);
      const cellWidth = Math.max(...frames.map((frame) => frame.width));
      const cellHeight = Math.max(...frames.map((frame) => frame.height));
      const width = cellWidth * columns; const height = cellHeight * rows;
      if (width * height > SPRITE_MAX_PIXELS || width > 16384 || height > 16384) throw new Error("SPRITE SIZE LIMIT");
      const sheet = document.createElement("canvas");
      sheet.width = width; sheet.height = height;
      const sheetContext = sheet.getContext("2d", { alpha: true });
      sheetContext.imageSmoothingEnabled = false;
      frames.forEach((frame, index) => sheetContext.drawImage(frame, (index % columns) * cellWidth, Math.floor(index / columns) * cellHeight));
      const blob = await canvasToBlob(sheet);
      downloadBlob(blob, `${batchZipName}-sprite-${columns}x${rows}${currentExportScale() > 1 ? `-${currentExportScale()}x` : ""}.png`);
      setBatchStatus(`${frames.length}フレームを${columns}列×${rows}行で保存しました。`);
      track("pixel_sprite_download", { frames: frames.length, columns, rows, export_scale: currentExportScale() });
    } catch (error) {
      console.error("[PIXEL MAKER SPRITE]", error);
      setBatchStatus(["SPRITE SIZE LIMIT", "EXPORT SIZE LIMIT"].includes(error.message) ? "シートが大きすぎます。保存サイズかフレーム数を減らしてください。" : "スプライトシートを書き出せませんでした。", true);
    } finally {
      setBatchBusy(false);
      batchProgress.hidden = true;
    }
  }

  async function exportBatchMovie(format = "mp4") {
    if (!batchEntries.length || batchBusy) return;
    const gifMode = format === "gif";
    const encoder = gifMode ? window.HolometerVideoEncoder?.createGif : window.HolometerVideoEncoder?.createMp4;
    if (!encoder) {
      setBatchStatus("動画機能を読み込めませんでした。ページを再読み込みしてください。", true);
      return;
    }
    const entries = [...batchEntries].sort((left, right) => left.path.localeCompare(right.path, "ja", { numeric: true, sensitivity: "base" }));
    const frames = [];
    const movieCanvas = document.createElement("canvas");
    let movieContext = null;
    let movieSize = null;
    setBatchBusy(true);
    batchProgress.hidden = false;
    batchProgress.max = entries.length;
    batchProgress.value = 0;
    setBatchStatus(`0 / ${entries.length} 動画フレームを変換中…`);

    try {
      for (let index = 0; index < entries.length; index += 1) {
        const entry = entries[index];
        const decoded = await decodeImage(new Blob([entry.bytes], { type: entry.type }));
        try {
          renderBatchSource(decoded.source);
          if (!movieContext) {
            const baseBlock = Math.max(1, Math.round(batchCanvas.width / Math.max(1, batchSmallCanvas.width)));
            movieSize = animationFrameSize(batchSmallCanvas.width, batchSmallCanvas.height, baseBlock * currentExportScale(), entries.length);
            movieCanvas.width = movieSize.width;
            movieCanvas.height = movieSize.height;
            movieContext = movieCanvas.getContext("2d", { alpha: false });
          }
          movieContext.fillStyle = batchMovieBackground?.value || "#000000";
          movieContext.fillRect(0, 0, movieCanvas.width, movieCanvas.height);
          movieContext.imageSmoothingEnabled = false;
          const scale = Math.min(movieSize.contentWidth / batchCanvas.width, movieSize.contentHeight / batchCanvas.height);
          const width = Math.max(1, Math.round(batchCanvas.width * scale));
          const height = Math.max(1, Math.round(batchCanvas.height * scale));
          movieContext.drawImage(batchCanvas, Math.floor((movieCanvas.width - width) / 2), Math.floor((movieCanvas.height - height) / 2), width, height);
          frames.push(await rawCanvasPngBytes(movieCanvas));
        } finally {
          decoded.close();
        }
        batchProgress.value = index + 1;
        setBatchStatus(`${index + 1} / ${entries.length} 動画フレームを変換中…`);
        await new Promise(resolve => requestAnimationFrame(resolve));
      }

      const startedAt = Date.now();
      const movie = await encoder({
        frames,
        fps: Number(batchMovieFps?.value) || 12,
        onStatus: ({ progress, detail }) => {
          batchProgress.max = 1;
          if (progress === null) batchProgress.removeAttribute("value");
          else batchProgress.value = progress;
          const elapsed = Math.max(1, Math.floor((Date.now() - startedAt) / 1000));
          setBatchStatus(`${detail}・${elapsed}秒経過`);
        }
      });
      const extension = gifMode ? "gif" : "mp4";
      const label = gifMode ? "GIFアニメ" : "MP4";
      downloadBlob(movie, `${batchZipName}-pixel.${extension}`);
      const resizedNote = movieSize?.resized ? ` 動画用に${movieSize.contentWidth}×${movieSize.contentHeight}pxへ自動調整しました。` : "";
      setBatchStatus(`${frames.length}フレームの${label}を保存しました。${resizedNote}`);
      track(gifMode ? "pixel_batch_gif_download" : "pixel_batch_movie_download", { frames: frames.length, fps: Number(batchMovieFps?.value) || 12, export_scale: currentExportScale() });
    } catch (error) {
      console.error("[PIXEL MAKER VIDEO]", error);
      const messages = {
        "ENGINE DOWNLOAD TIMEOUT": "動画エンジンの通信が止まりました。通信状態を確認して再度お試しください。",
        "ENGINE DOWNLOAD FAILED": "動画エンジンを取得できませんでした。通信状態を確認してください。",
        "VIDEO ENCODE FAILED": "MP4への変換に失敗しました。画像枚数を減らしてお試しください。",
        "GIF ENCODE FAILED": "GIFアニメへの変換に失敗しました。画像枚数を減らしてお試しください。"
      };
      setBatchStatus(messages[error.message] || `${gifMode ? "GIFアニメ" : "MP4"}を書き出せませんでした。画像枚数やサイズを減らしてお試しください。`, true);
    } finally {
      setBatchBusy(false);
      batchProgress.hidden = true;
    }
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

  function canvasToBlob(sourceCanvas = outputCanvas()) {
    /* 画面のcanvasは見やすさのために拡大してあるので、そのまま保存すると
       出力サイズを指定しても元画像と同じ大きさのPNGになる。
       指定がある時はドット等倍の smallCanvas（編集内容も反映済み）を書き出す。 */
    const target = exportCanvas(sourceCanvas);
    return new Promise((resolve, reject) => {
      target.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error("canvas blob unavailable"));
      }, "image/png");
    });
  }

  function outputCanvas() {
    const saveDetectedGrid = usesStructuredGrid() && detectedGridSize > 0;
    return (outputDots > 0 || saveDetectedGrid) && smallCanvas.width ? smallCanvas : canvas;
  }

  async function saveImage() {
    if (editor.mode === "editing") {
      setEditorStatus("先に「編集を終える」を押してください。");
      return;
    }
    if (renderFrame) {
      window.cancelAnimationFrame(renderFrame);
      renderFrame = 0;
      if (editor.mode === "edited" && renderSettingsKey() !== lastRender.settingsKey) {
        if (!applyEditedSettingsChange()) return;
      } else if (editor.mode === "convert" && !renderCurrentSettings()) return;
    }
    if (!sourceImage || !canvas.width || !canvas.height) {
      setStatus("画像を選ぶと保存できます。", true);
      return;
    }

    const stamp = new Date().toISOString().slice(0, 10);
    const scale = currentExportScale();
    const fileName = `holometer-pixel-${stamp}${scale > 1 ? `-${scale}x` : ""}.png`;
    saveButton.disabled = true;
    setStatus("PNGを準備しています…");

    try {
      const isTouch = navigator.maxTouchPoints > 0 || window.matchMedia("(pointer: coarse)").matches;
      if (isTouch && typeof navigator.share === "function" && typeof navigator.canShare === "function" && typeof File === "function") {
        const blob = await canvasToBlob();
        const file = new File([blob], fileName, { type: "image/png", lastModified: Date.now() });
        if (navigator.canShare({ files: [file] })) {
          try {
            await navigator.share({ files: [file], title: "ドット絵変換ツール" });
            setStatus("共有メニューを開きました。保存先を選んでください。");
            track("pixel_image_share");
            return;
          } catch (error) {
            if (error?.name === "AbortError") {
              setStatus("保存をキャンセルしました。");
              return;
            }
          }
        }
        downloadBlob(blob, fileName);
      } else {
        downloadBlob(await canvasToBlob(), fileName);
      }
      setStatus(`${scale > 1 ? `${scale}倍` : "等倍"}PNGの保存を開始しました。`);
      track("pixel_image_download", { export_scale: scale });
    } catch (error) {
      console.error("[PIXEL MAKER SAVE]", error);
      setStatus(error.message === "EXPORT SIZE LIMIT" ? "画像が大きすぎます。保存サイズを下げてもう一度お試しください。" : "保存できませんでした。ブラウザの保存設定を確認して、もう一度お試しください。", true);
    } finally {
      saveButton.disabled = false;
    }
  }

  function setDither(value) {
    if (!["off", "soft", "hard"].includes(value)) return;
    dither = value;
    updateControlState();
    scheduleRender("色のなじませ方を変更しました。");
  }

  function setFlatFill(value) {
    if (!["off", "soft", "strong"].includes(value)) return;
    flatFill = value;
    updateControlState();
    scheduleRender("ベタ塗りの色ムラ調整を変更しました。");
    track("pixel_flat_fill_change", { flat_fill: value });
  }

  function setAccentKeep(value) {
    if (!["off", "on"].includes(value)) return;
    accentKeep = value === "on";
    updateControlState();
    scheduleRender("細部の色の残し方を変更しました。");
    track("pixel_accent_keep_change", { accent_keep: value });
  }

  function setSkinToneKeep(value) {
    if (!["off", "on"].includes(value)) return;
    skinToneKeep = value === "on";
    updateControlState();
    scheduleRender(skinToneKeep ? "肌に近い暖色を優先する設定にしました。" : "色の優先をバランスへ戻しました。");
    track("pixel_skin_tone_priority_change", { skin_tone: value });
  }

  function setGridSnap(value) {
    if (!["off", "auto"].includes(value)) return;
    gridSnap = value;
    detectedGridSize = 0;
    appliedGridSize = 0;
    gridSizeAdjusted = false;
    gridConfidenceOverride = false;
    uncertainGridBlock = 0;
    updateControlState();
    scheduleRender("グリッドの決め方を変更しました。");
    track("pixel_grid_snap_change", { grid_snap: value });
  }

  function setCellColorSampling(value) {
    if (!["palette", "source"].includes(value) || cellColorSampling === value) return;
    cellColorSampling = value;
    updateControlState();
    scheduleRender(value === "source" ? "元画像の色を拾い直しました。" : "形を優先する色に戻しました。");
    track("pixel_cell_color_change", { cell_color: value });
  }

  function setRequestedCellSampling(value) {
    if (!["dominant", "center", "average", "median"].includes(value) || requestedCellSampling === value) return;
    requestedCellSampling = value;
    updateControlState();
    scheduleRender("1ドットの色の拾い方を変更しました。");
    track("pixel_requested_cell_sampling_change", { sampling: value });
  }

  function setOutline(value) {
    if (!["off", "dark", "black"].includes(value)) return;
    outline = value;
    updateControlState();
    scheduleRender("境界線を変更しました。");
  }

  if (!canvas || !context || !smallContext) {
    setStatus("このブラウザでは画像を変換できません。最新のブラウザでお試しください。", true);
    return;
  }

  editToggleButton?.addEventListener("click", startPixelEdit);
  returnSettingsButton?.addEventListener("click", returnToConversion);
  cancelEditButton?.addEventListener("click", requestClosePixelEditor);
  finishEditButton?.addEventListener("click", finishPixelEdit);
  continueEditButton?.addEventListener("click", () => {
    setEditorDiscardOpen(false);
    editCanvas?.focus();
  });
  discardEditButton?.addEventListener("click", discardPixelEdit);
  paintEditButton?.addEventListener("click", () => setEditorTool("paint"));
  fillEditButton?.addEventListener("click", () => setEditorTool("fill"));
  eraseEditButton?.addEventListener("click", () => setEditorTool("erase"));
  panEditButton?.addEventListener("click", () => setEditorTool("pan"));
  undoEditButton?.addEventListener("click", undoEditorStroke);
  redoEditButton?.addEventListener("click", redoEditorStroke);
  fillEraseEditButton?.addEventListener("click", () => setEditorTool("fillErase"));
  colorEraseEditButton?.addEventListener("click", () => setEditorTool("colorErase"));
  editColorInput?.addEventListener("input", () => {
    editor.color = editColorInput.value.toLowerCase();
    setEditorTool("paint");
  });
  editZoomOutButton?.addEventListener("click", () => stepEditorZoom(-1));
  editZoomInButton?.addEventListener("click", () => stepEditorZoom(1));
  editFitButton?.addEventListener("click", () => {
    editor.fit = true;
    applyEditorZoom();
  });
  editCanvas?.addEventListener("pointerdown", handleEditorPointerDown);
  editCanvas?.addEventListener("pointermove", handleEditorPointerMove);
  editCanvas?.addEventListener("pointerup", handleEditorPointerEnd);
  editCanvas?.addEventListener("pointercancel", handleEditorPointerEnd);
  editCanvasScroll?.addEventListener("wheel", handleEditorWheel, { passive: false });
  editCanvas?.addEventListener("keydown", handleEditorKeydown);
  editCanvas?.addEventListener("contextmenu", (event) => {
    if (editor.mode === "editing") event.preventDefault();
  });
  pixelEditorDialog?.addEventListener("cancel", (event) => {
    event.preventDefault();
    if (editorDiscard && !editorDiscard.hidden) {
      setEditorDiscardOpen(false);
      editCanvas?.focus();
    } else requestClosePixelEditor();
  });
  window.addEventListener("resize", () => {
    if (editor.mode === "editing" && editor.fit) applyEditorZoom(false);
  });

  emptyButton.addEventListener("click", openImagePicker);
  changeImageButton.addEventListener("click", openImagePicker);
  resetButton.addEventListener("click", resetAll);
  saveButton.addEventListener("click", saveImage);
  paletteCopyButton?.addEventListener("click", copyPaletteCodes);
  paletteExportButton?.addEventListener("click", exportPaletteFile);
  palettePngButton?.addEventListener("click", exportPalettePng);
  referenceImageButton?.addEventListener("click", () => {
    referenceImageInput.value = "";
    referenceImageInput.click();
  });
  referenceImageInput?.addEventListener("change", () => loadReferenceFile(referenceImageInput.files?.[0]));
  referenceApplyButton?.addEventListener("click", applyReferenceStyle);
  document.querySelectorAll("[data-preset-save]").forEach((button) => {
    button.addEventListener("click", () => savePreset(button.dataset.presetSave));
  });
  document.querySelectorAll("[data-preset-load]").forEach((button) => {
    button.addEventListener("click", () => loadPreset(button.dataset.presetLoad));
  });
  document.querySelectorAll("[data-preset-clear]").forEach((button) => {
    button.addEventListener("click", () => clearPreset(button.dataset.presetClear));
  });
  input.addEventListener("change", () => {
    const file = input.files?.[0];
    if (file && (/\.zip$/i.test(file.name) || /zip/i.test(file.type))) {
      loadBatchZip(file);
    } else {
      clearBatch();
      loadFile(file);
    }
  });
  zipLoadButton?.addEventListener("click", () => {
    zipInput.value = "";
    zipInput.click();
  });
  zipExportButton?.addEventListener("click", exportBatchZip);
  spriteExportButton?.addEventListener("click", exportSpriteSheet);
  batchMovieButton?.addEventListener("click", () => exportBatchMovie("mp4"));
  batchGifButton?.addEventListener("click", () => exportBatchMovie("gif"));
  zipInput?.addEventListener("change", () => loadBatchZip(zipInput.files?.[0]));

  document.querySelectorAll("[data-preview-mode]").forEach((button) => {
    button.addEventListener("click", () => setPreviewMode(button.dataset.previewMode));
  });
  previewCompareRange?.addEventListener("input", () => setPreviewSplit(previewCompareRange.value));
  previewCompareRange?.addEventListener("change", () => {
    track("pixel_preview_split", { split: Number(previewCompareRange.value) });
  });
  setPreviewSplit(previewCompareRange?.value || 50);

  document.querySelectorAll("[data-style]").forEach((button) => {
    button.addEventListener("click", () => {
      if (button.dataset.style === "reference") applyReferenceStyle();
      else setStyle(button.dataset.style);
    });
  });
  document.querySelectorAll("[data-dither]").forEach((button) => {
    button.addEventListener("click", () => setDither(button.dataset.dither));
  });
  document.querySelectorAll("[data-flat-fill]").forEach((button) => {
    button.addEventListener("click", () => setFlatFill(button.dataset.flatFill));
  });
  document.querySelectorAll("[data-accent-keep]").forEach((button) => {
    button.addEventListener("click", () => setAccentKeep(button.dataset.accentKeep));
  });
  document.querySelectorAll("[data-skin-tone]").forEach((button) => {
    button.addEventListener("click", () => setSkinToneKeep(button.dataset.skinTone));
  });
  document.querySelectorAll("[data-grid-snap]").forEach((button) => {
    button.addEventListener("click", () => setGridSnap(button.dataset.gridSnap));
  });
  document.querySelectorAll("[data-cell-color]").forEach((button) => {
    button.addEventListener("click", () => setCellColorSampling(button.dataset.cellColor));
  });
  directSamplingMode?.addEventListener("change", () => setRequestedCellSampling(directSamplingMode.value));
  /* 状態同期の関数(updateControlState)の中に紛れ込んでいた配線をここへ戻した。
     あちらは描画のたびに走るので、置いたままだとリスナーが増え続ける。 */
  document.querySelectorAll("[data-output-dots]").forEach((button) => {
    button.addEventListener("click", () => setOutputDots(button.dataset.outputDots));
  });
  document.querySelectorAll("[data-game-hardware]").forEach((button) => {
    button.addEventListener("click", () => setGameHardware(button.dataset.gameHardware));
  });
  pixelSize.addEventListener("input", () => { if (outputDots > 0) setOutputDots(0); });
  gridSuggestButton?.addEventListener("click", () => {
    /* 門を今回だけ無効にして、格子を揃える処理をそのまま通す。
       スライダーだけ合わせても格子には吸着しないので、結果が別物になる。 */
    gridConfidenceOverride = true;
    gridFallbackReason = "";
    scheduleRender("検出した格子で作り直しました。");
  });
  document.querySelectorAll("[data-bg-remove]").forEach((button) => {
    button.addEventListener("click", () => {
      backgroundCut = button.dataset.bgRemove;
      updateControlState();
      scheduleRender(backgroundCut === "auto" ? "背景を透過しました。" : "背景を残しました。");
    });
  });
  document.querySelectorAll("[data-outline]").forEach((button) => {
    button.addEventListener("click", () => setOutline(button.dataset.outline));
  });
  document.querySelectorAll("[data-background]").forEach((button) => {
    button.addEventListener("click", () => {
      toneBackground = button.dataset.background;
      updateControlState();
      scheduleRender("背景を変更しました。");
    });
  });

  pixelSize.addEventListener("input", () => {
    if (gridSnap === "auto") gridSizeAdjusted = true;
    scheduleRender();
  });
  [toneThreshold, saturationBoost, contrastBoost, edgeBoost].forEach((control) => {
    control.addEventListener("input", () => scheduleRender());
  });
  colorCount.addEventListener("change", () => {
    if (activeStyle === "reference" && referenceImage) {
      refreshReferenceAnalysis(true);
      return;
    }
    scheduleRender("色の数を変更しました。");
  });
  [inkColor, paperColor].forEach((control) => {
    control.addEventListener("input", () => {
      updateControlState();
      scheduleRender();
    });
  });
  customInputs.forEach((control) => {
    control.addEventListener("input", () => {
      updateControlState();
      if (activeStyle === "custom") scheduleRender();
    });
  });

  ["dragenter", "dragover"].forEach((eventName) => {
    stage.addEventListener(eventName, (event) => {
      event.preventDefault();
      stage.classList.add("is-dragging");
    });
  });
  ["dragleave", "drop"].forEach((eventName) => {
    stage.addEventListener(eventName, (event) => {
      event.preventDefault();
      stage.classList.remove("is-dragging");
    });
  });
  stage.addEventListener("drop", (event) => {
    const file = event.dataTransfer?.files?.[0];
    if (file && (/\.zip$/i.test(file.name) || /zip/i.test(file.type))) loadBatchZip(file);
    else {
      clearBatch();
      loadFile(file);
    }
  });
  window.addEventListener("pagehide", () => {
    if (sourceObjectUrl) URL.revokeObjectURL(sourceObjectUrl);
    if (originalPreviewObjectUrl) URL.revokeObjectURL(originalPreviewObjectUrl);
    if (referenceObjectUrl) URL.revokeObjectURL(referenceObjectUrl);
  });

  setStyle(DEFAULT_STYLE, false);
  updatePresetButtons();
  clearBatch();
  syncEditorModeUi();
})();
