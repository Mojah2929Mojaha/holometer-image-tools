(() => {
  'use strict';

  const $ = (selector) => document.querySelector(selector);
  const elements = {
    sourceInput: $('#sourceInput'), folderInput: $('#folderInput'), photosInput: $('#photosInput'),
    sourceDrop: $('#sourceDrop'), photoDrop: $('#photoDrop'), photosButton: $('#photosButton'),
    changeSourceButton: $('#changeSourceButton'), resetButton: $('#resetButton'),
    resultCanvas: $('#resultCanvas'), previewPanel: $('#previewPanel'), previewStage: $('#previewStage'), stageLoading: $('#stageLoading'),
    stageLoadingTitle: $('#stageLoadingTitle'), stageProgress: $('#stageProgress'), stageProgressText: $('#stageProgressText'),
    readyState: $('#readyState'), photoPickerTitle: $('#photoPickerTitle'), photoPickerText: $('#photoPickerText'),
    generateButton: $('#generateButton'), cancelButton: $('#cancelButton'), saveButton: $('#saveButton'),
    exportFormat: $('#exportFormat'), statusMessage: $('#statusMessage'), resultMeta: $('#resultMeta'),
    outputMeta: $('#outputMeta'), tileMeta: $('#tileMeta'), photoMeta: $('#photoMeta'), timeMeta: $('#timeMeta'),
    maxDimension: $('#maxDimension'), tileSize: $('#tileSize'), whiteHandling: $('#whiteHandling'),
    avoidDuplicates: $('#avoidDuplicates'), maximumUses: $('#maximumUses'), colorCorrection: $('#colorCorrection'),
    colorCorrectionOutput: $('#colorCorrectionOutput'), sourceOverlay: $('#sourceOverlay'),
    sourceOverlayOutput: $('#sourceOverlayOutput'), placementSeed: $('#placementSeed'), shuffleButton: $('#shuffleButton')
  };

  const state = {
    sourceFile: null,
    sourceBitmap: null,
    mosaicBitmap: null,
    photos: [],
    worker: null,
    working: false,
    resultReady: false,
    generationId: 0
  };

  const SUPPORTED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/bmp', 'image/avif']);
  const MAX_PHOTOS = 1000;
  const THUMBNAIL_SIZE = 160;

  elements.sourceDrop.addEventListener('click', () => elements.sourceInput.click());
  elements.changeSourceButton.addEventListener('click', () => elements.sourceInput.click());
  elements.photoDrop.addEventListener('click', () => elements.folderInput.click());
  elements.photosButton.addEventListener('click', () => elements.photosInput.click());
  elements.sourceInput.addEventListener('change', () => loadSource(elements.sourceInput.files?.[0]));
  elements.folderInput.addEventListener('change', () => loadPhotos(elements.folderInput.files));
  elements.photosInput.addEventListener('change', () => loadPhotos(elements.photosInput.files));
  elements.generateButton.addEventListener('click', generateMosaic);
  elements.cancelButton.addEventListener('click', cancelWork);
  elements.saveButton.addEventListener('click', saveResult);
  elements.resetButton.addEventListener('click', resetAll);
  elements.shuffleButton.addEventListener('click', () => {
    elements.placementSeed.value = String(Math.floor(Math.random() * 4294967294) + 1);
    invalidateResult('配置パターンを変更しました。再生成してください。');
  });

  for (const input of document.querySelectorAll('input[name="mode"], #maxDimension, #tileSize, #whiteHandling, #avoidDuplicates, #maximumUses, #colorCorrection')) {
    input.addEventListener('input', () => {
      syncOutputs();
      invalidateResult();
    });
  }
  elements.sourceOverlay.addEventListener('input', () => {
    syncOutputs();
    if (!state.resultReady || !state.mosaicBitmap || state.working) return;
    applySourceOverlay();
    setStatus(`元画像を${elements.sourceOverlay.value}%で合成しています。画像を保存できます。`);
  });
  elements.placementSeed.addEventListener('input', () => invalidateResult());

  enableDrop(elements.sourceDrop, (files) => loadSource(files[0]));
  enableDrop(elements.photoDrop, (files) => loadPhotos(files));
  syncOutputs();

  function enableDrop(target, callback) {
    for (const eventName of ['dragenter', 'dragover']) {
      target.addEventListener(eventName, (event) => {
        event.preventDefault();
        target.classList.add('is-dragging');
      });
    }
    for (const eventName of ['dragleave', 'drop']) {
      target.addEventListener(eventName, (event) => {
        event.preventDefault();
        target.classList.remove('is-dragging');
      });
    }
    target.addEventListener('drop', (event) => callback(Array.from(event.dataTransfer?.files || [])));
  }

  async function loadSource(file) {
    if (!file) return;
    if (!isImageFile(file)) return showError('対応している画像ファイルを選んでください。');
    cancelWork();
    setLoading(true, '元画像を読み込み中', 15);
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      state.sourceBitmap?.close?.();
      state.sourceBitmap = bitmap;
      state.sourceFile = file;
      closeMosaicBitmap();
      drawSourcePreview();
      setStatus(`${file.name}（${bitmap.width.toLocaleString()} × ${bitmap.height.toLocaleString()} px）を読み込みました。`);
      state.resultReady = false;
      updateReadyState();
    } catch (error) {
      showError(`元画像を読み込めませんでした。${errorMessage(error)}`);
    } finally {
      setLoading(false);
    }
  }

  async function loadPhotos(fileList) {
    const files = Array.from(fileList || []).filter(isImageFile).slice(0, MAX_PHOTOS);
    if (files.length < 2) return showError('タイル写真を2枚以上選んでください。');
    cancelWork();
    closePhotos();
    state.photos = [];
    state.working = true;
    updateReadyState();
    setLoading(true, 'タイル写真を解析中', 0);
    elements.cancelButton.hidden = false;
    const generationId = ++state.generationId;
    try {
      for (let index = 0; index < files.length; index += 1) {
        if (generationId !== state.generationId) throw new DOMException('Cancelled', 'AbortError');
        const photo = await analyzePhoto(files[index]);
        if (photo) state.photos.push(photo);
        const percent = Math.round(((index + 1) / files.length) * 100);
        updateProgress(percent, `タイル写真を解析中（${index + 1} / ${files.length}）`);
        if (index % 4 === 0) await nextFrame();
      }
      if (state.photos.length < 2) throw new Error('読み込める写真が2枚未満でした。');
      elements.photoPickerTitle.textContent = `${state.photos.length.toLocaleString()}枚の写真を準備しました`;
      elements.photoPickerText.textContent = files.length > state.photos.length ? `${files.length - state.photos.length}枚は読み込めませんでした` : 'クリックすると別のフォルダを選べます';
      setStatus(`${state.photos.length.toLocaleString()}枚を解析しました。生成できます。`);
      invalidateResult();
    } catch (error) {
      if (error?.name !== 'AbortError') showError(`写真の解析に失敗しました。${errorMessage(error)}`);
    } finally {
      state.working = false;
      elements.cancelButton.hidden = true;
      setLoading(false);
      updateReadyState();
    }
  }

  async function analyzePhoto(file, edgeInset = 0) {
    let source;
    try {
      source = await createImageBitmap(file, { imageOrientation: 'from-image' });
      const canvas = document.createElement('canvas');
      canvas.width = THUMBNAIL_SIZE;
      canvas.height = THUMBNAIL_SIZE;
      const context = canvas.getContext('2d', { willReadFrequently: true, alpha: false });
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = 'high';
      drawCropped(context, source, 0, 0, THUMBNAIL_SIZE, THUMBNAIL_SIZE, edgeInset);
      const imageData = context.getImageData(0, 0, THUMBNAIL_SIZE, THUMBNAIL_SIZE);
      const descriptor = describePixels(imageData.data, THUMBNAIL_SIZE, THUMBNAIL_SIZE);
      const bitmap = await createImageBitmap(canvas);
      return { fileName: file.name, bitmap, ...descriptor };
    } catch (_) {
      return null;
    } finally {
      source?.close?.();
    }
  }

  function describePixels(data, width, height) {
    const sums = [0, 0, 0, 0];
    const luminance = [0, 0, 0, 0];
    const quadrantCounts = [0, 0, 0, 0];
    const sampleStep = Math.max(1, Math.floor(Math.min(width, height) / 40));
    const grayscale = [];
    for (let y = 0; y < height; y += sampleStep) {
      for (let x = 0; x < width; x += sampleStep) {
        const offset = (y * width + x) * 4;
        const alpha = data[offset + 3] / 255;
        if (alpha < .05) continue;
        const r = data[offset];
        const g = data[offset + 1];
        const b = data[offset + 2];
        sums[0] += r; sums[1] += g; sums[2] += b; sums[3] += 1;
        const quadrant = (y >= height / 2 ? 2 : 0) + (x >= width / 2 ? 1 : 0);
        luminance[quadrant] += relativeLuminance(r, g, b);
        quadrantCounts[quadrant] += 1;
      }
    }
    const rgb = sums[3] ? [sums[0] / sums[3], sums[1] / sums[3], sums[2] / sums[3]] : [0, 0, 0];
    const rawPattern = luminance.map((value, index) => value / Math.max(1, quadrantCounts[index]));
    const patternMean = rawPattern.reduce((sum, value) => sum + value, 0) / 4;
    const pattern = rawPattern.map((value) => value - patternMean);

    const grid = 8;
    for (let gy = 0; gy < grid; gy += 1) {
      for (let gx = 0; gx < grid; gx += 1) {
        const x = Math.min(width - 1, Math.floor((gx + .5) * width / grid));
        const y = Math.min(height - 1, Math.floor((gy + .5) * height / grid));
        const offset = (y * width + x) * 4;
        grayscale.push(relativeLuminance(data[offset], data[offset + 1], data[offset + 2]));
      }
    }
    const grayMean = grayscale.reduce((sum, value) => sum + value, 0) / grayscale.length;
    let hash = 2166136261;
    for (let index = 0; index < grayscale.length; index += 1) {
      hash ^= grayscale[index] >= grayMean ? (index + 1) : 0;
      hash = Math.imul(hash, 16777619);
    }
    return { rgb, lab: rgbToLab(rgb), pattern, hash: hash >>> 0 };
  }

  async function generateMosaic() {
    if (!state.sourceBitmap || state.photos.length < 2 || state.working) return;
    state.working = true;
    state.resultReady = false;
    closeMosaicBitmap();
    updateReadyState();
    elements.cancelButton.hidden = false;
    elements.saveButton.disabled = true;
    const generationId = ++state.generationId;
    const started = performance.now();
    try {
      const settings = collectSettings();
      const output = fittedDimensions(state.sourceBitmap.width, state.sourceBitmap.height, settings.maxDimension, true);
      settings.outputWidth = output.width;
      settings.outputHeight = output.height;
      settings.columns = Math.max(1, Math.ceil(output.width / settings.tileSize));
      settings.rows = Math.max(1, Math.ceil(output.height / settings.tileSize));
      settings.tileWidth = output.width / settings.columns;
      settings.tileHeight = output.height / settings.rows;

      setLoading(true, '元画像の色と明暗を解析中', 4);
      const targets = sampleSourceTargets(state.sourceBitmap, settings.columns, settings.rows);
      if (generationId !== state.generationId) throw new DOMException('Cancelled', 'AbortError');

      updateProgress(8, 'タイル写真を選択中');
      const workerResult = await assignInWorker(targets, settings, generationId);
      if (generationId !== state.generationId) throw new DOMException('Cancelled', 'AbortError');

      updateProgress(74, 'モザイクを描画中');
      await renderMosaic(workerResult.assignments, targets, settings, generationId);
      if (generationId !== state.generationId) throw new DOMException('Cancelled', 'AbortError');

      const elapsed = (performance.now() - started) / 1000;
      state.resultReady = true;
      elements.resultMeta.hidden = false;
      elements.outputMeta.textContent = `${output.width.toLocaleString()} × ${output.height.toLocaleString()} px`;
      elements.tileMeta.textContent = `${settings.columns} × ${settings.rows}（${targets.length.toLocaleString()}枚）`;
      elements.photoMeta.textContent = `${workerResult.uniquePhotos.toLocaleString()} / ${state.photos.length.toLocaleString()}枚`;
      elements.timeMeta.textContent = `${elapsed.toFixed(1)}秒`;
      setStatus('フォトモザイクが完成しました。画像を保存できます。');
    } catch (error) {
      if (error?.name !== 'AbortError') showError(errorMessage(error));
    } finally {
      state.worker?.terminate();
      state.worker = null;
      state.working = false;
      elements.cancelButton.hidden = true;
      setLoading(false);
      updateReadyState();
    }
  }

  function assignInWorker(targets, settings, generationId) {
    return new Promise((resolve, reject) => {
      const worker = new Worker('./mosaic-worker.js?v=20260825-1');
      state.worker = worker;
      worker.onmessage = (event) => {
        if (generationId !== state.generationId) return reject(new DOMException('Cancelled', 'AbortError'));
        const message = event.data || {};
        if (message.type === 'progress') {
          const fraction = message.total ? message.current / message.total : 0;
          updateProgress(8 + Math.round(fraction * 62), `タイル写真を選択中（${message.current.toLocaleString()} / ${message.total.toLocaleString()}）`);
        } else if (message.type === 'done') {
          resolve({ assignments: new Int32Array(message.assignments), uniquePhotos: message.uniquePhotos });
        } else if (message.type === 'error') {
          reject(new Error(message.message));
        }
      };
      worker.onerror = () => reject(new Error('写真配置エンジンを開始できませんでした。'));
      worker.postMessage({
        type: 'assign', targets,
        photos: state.photos.map(({ rgb, lab, pattern, hash }) => ({ rgb, lab, pattern, hash })),
        settings
      });
    });
  }

  async function renderMosaic(assignments, targets, settings, generationId) {
    const canvas = elements.resultCanvas;
    canvas.width = settings.outputWidth;
    canvas.height = settings.outputHeight;
    const context = canvas.getContext('2d', { alpha: false });
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    const total = assignments.length;
    const batchSize = 120;

    for (let start = 0; start < total; start += batchSize) {
      if (generationId !== state.generationId) throw new DOMException('Cancelled', 'AbortError');
      const end = Math.min(total, start + batchSize);
      for (let index = start; index < end; index += 1) {
        const column = index % settings.columns;
        const row = Math.floor(index / settings.columns);
        const x0 = Math.round(column * settings.tileWidth);
        const y0 = Math.round(row * settings.tileHeight);
        const x1 = Math.round((column + 1) * settings.tileWidth);
        const y1 = Math.round((row + 1) * settings.tileHeight);
        const width = x1 - x0;
        const height = y1 - y0;
        const photoIndex = assignments[index];
        if (photoIndex === -2) {
          context.fillStyle = '#ffffff';
          context.fillRect(x0, y0, width, height);
          continue;
        }
        const photo = state.photos[photoIndex];
        context.globalAlpha = 1;
        context.globalCompositeOperation = 'source-over';
        context.drawImage(photo.bitmap, x0, y0, width, height);
        if (settings.colorCorrection > 0) {
          const rgb = targets[index].rgb.map(Math.round);
          const correctionStrength = adaptiveColorStrength(settings.colorCorrection, photo.lab, targets[index].lab);
          context.globalCompositeOperation = 'color';
          context.globalAlpha = correctionStrength * .78;
          context.fillStyle = `rgb(${rgb[0]} ${rgb[1]} ${rgb[2]})`;
          context.fillRect(x0, y0, width, height);
          context.globalCompositeOperation = 'source-over';
          context.globalAlpha = correctionStrength * .12;
          context.fillRect(x0, y0, width, height);
        }
      }
      const fraction = end / total;
      updateProgress(74 + Math.round(fraction * 22), `モザイクを描画中（${end.toLocaleString()} / ${total.toLocaleString()}）`);
      await nextFrame();
    }

    context.globalAlpha = 1;
    context.globalCompositeOperation = 'source-over';
    state.mosaicBitmap = await createImageBitmap(canvas);
    if (generationId !== state.generationId) {
      closeMosaicBitmap();
      throw new DOMException('Cancelled', 'AbortError');
    }
    applySourceOverlay(settings.sourceOverlay);
    elements.previewPanel.classList.add('has-image');
    elements.previewStage.classList.add('has-image');
    updateProgress(100, '完成');
  }

  function applySourceOverlay(opacity = Number(elements.sourceOverlay.value) / 100) {
    if (!state.mosaicBitmap) return;
    const canvas = elements.resultCanvas;
    const context = canvas.getContext('2d', { alpha: false });
    context.globalAlpha = 1;
    context.globalCompositeOperation = 'source-over';
    context.drawImage(state.mosaicBitmap, 0, 0, canvas.width, canvas.height);
    const safeOpacity = clamp(opacity, 0, 1);
    if (safeOpacity > 0 && state.sourceBitmap) {
      context.globalAlpha = safeOpacity;
      context.drawImage(state.sourceBitmap, 0, 0, canvas.width, canvas.height);
    }
    context.globalAlpha = 1;
  }

  function sampleSourceTargets(bitmap, columns, rows) {
    const width = columns * 2;
    const height = rows * 2;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { willReadFrequently: true, alpha: false });
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, width, height);
    const pixels = context.getImageData(0, 0, width, height).data;
    const targets = [];
    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        const colors = [];
        for (let dy = 0; dy < 2; dy += 1) {
          for (let dx = 0; dx < 2; dx += 1) {
            const offset = (((row * 2 + dy) * width) + column * 2 + dx) * 4;
            colors.push([pixels[offset], pixels[offset + 1], pixels[offset + 2]]);
          }
        }
        const rgb = [0, 1, 2].map((channel) => colors.reduce((sum, color) => sum + color[channel], 0) / 4);
        const rawPattern = colors.map((color) => relativeLuminance(...color));
        const mean = rawPattern.reduce((sum, value) => sum + value, 0) / 4;
        const pattern = rawPattern.map((value) => value - mean);
        const max = Math.max(...rgb);
        const min = Math.min(...rgb);
        const luma = relativeLuminance(...rgb);
        targets.push({ rgb, lab: rgbToLab(rgb), pattern, white: luma > 238 && max - min < 22 });
      }
    }
    return targets;
  }

  function collectSettings() {
    return {
      mode: document.querySelector('input[name="mode"]:checked')?.value || 'balanced',
      maxDimension: clamp(Number(elements.maxDimension.value), 400, 3000),
      tileSize: clamp(Number(elements.tileSize.value), 12, 160),
      whiteHandling: elements.whiteHandling.value,
      avoidDuplicates: elements.avoidDuplicates.checked,
      maximumUses: clamp(Math.floor(Number(elements.maximumUses.value) || 0), 0, 9999),
      colorCorrection: clamp(Number(elements.colorCorrection.value) / 100, 0, 1),
      sourceOverlay: clamp(Number(elements.sourceOverlay.value) / 100, 0, 1),
      seed: clamp(Math.floor(Number(elements.placementSeed.value) || 1), 1, 4294967295)
    };
  }

  function drawSourcePreview() {
    const canvas = elements.resultCanvas;
    const output = fittedDimensions(state.sourceBitmap.width, state.sourceBitmap.height, 1200);
    canvas.width = output.width;
    canvas.height = output.height;
    elements.previewStage.style.setProperty('--pm-preview-aspect', `${output.width} / ${output.height}`);
    const context = canvas.getContext('2d', { alpha: false });
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(state.sourceBitmap, 0, 0, canvas.width, canvas.height);
    elements.previewPanel.classList.add('has-image');
    elements.previewStage.classList.add('has-image');
  }

  function fittedDimensions(width, height, maximum, allowUpscale = false) {
    const requestedScale = maximum / Math.max(width, height);
    const scale = allowUpscale ? requestedScale : Math.min(1, requestedScale);
    return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
  }

  function drawCropped(context, image, x, y, width, height, edgeInset = 0) {
    const sourceRatio = image.width / image.height;
    const targetRatio = width / height;
    let sx = 0, sy = 0, sw = image.width, sh = image.height;
    if (sourceRatio > targetRatio) {
      sw = image.height * targetRatio;
      sx = (image.width - sw) / 2;
    } else {
      sh = image.width / targetRatio;
      sy = (image.height - sh) / 2;
    }
    const safeInset = Math.min(Math.max(0, edgeInset), sw / 4, sh / 4);
    sx += safeInset;
    sy += safeInset;
    sw -= safeInset * 2;
    sh -= safeInset * 2;
    context.drawImage(image, sx, sy, sw, sh, x, y, width, height);
  }

  function rgbToLab(rgb) {
    const linear = rgb.map((value) => {
      const normalized = value / 255;
      return normalized <= .04045 ? normalized / 12.92 : ((normalized + .055) / 1.055) ** 2.4;
    });
    const x = (linear[0] * .4124564 + linear[1] * .3575761 + linear[2] * .1804375) / .95047;
    const y = (linear[0] * .2126729 + linear[1] * .7151522 + linear[2] * .072175) / 1;
    const z = (linear[0] * .0193339 + linear[1] * .119192 + linear[2] * .9503041) / 1.08883;
    const f = (value) => value > .008856 ? Math.cbrt(value) : 7.787 * value + 16 / 116;
    const fx = f(x), fy = f(y), fz = f(z);
    return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
  }

  function adaptiveColorStrength(baseStrength, photoLab, targetLab) {
    const dl = photoLab[0] - targetLab[0];
    const da = photoLab[1] - targetLab[1];
    const db = photoLab[2] - targetLab[2];
    const distance = Math.sqrt(dl * dl + da * da + db * db);
    const coverageBoost = clamp((distance - 18) / 180, 0, .18);
    return clamp(baseStrength + coverageBoost, 0, 1);
  }

  function relativeLuminance(r, g, b) { return r * .2126 + g * .7152 + b * .0722; }
  function clamp(value, minimum, maximum) { return Math.min(maximum, Math.max(minimum, value)); }
  function nextFrame() { return new Promise((resolve) => requestAnimationFrame(resolve)); }
  function errorMessage(error) { return error instanceof Error ? error.message : String(error || '不明なエラー'); }
  function isImageFile(file) { return Boolean(file && (SUPPORTED_TYPES.has(file.type) || /\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(file.name))); }

  function setLoading(visible, title = '準備中', percent = 0) {
    elements.stageLoading.hidden = !visible;
    if (visible) updateProgress(percent, title);
  }

  function updateProgress(percent, title) {
    const safePercent = clamp(Math.round(percent), 0, 100);
    elements.stageLoadingTitle.textContent = title;
    elements.stageProgress.value = safePercent;
    elements.stageProgressText.textContent = `${safePercent}%`;
  }

  function setStatus(message) {
    elements.statusMessage.textContent = message;
    elements.statusMessage.classList.remove('is-error');
  }

  function showError(message) {
    elements.statusMessage.textContent = message;
    elements.statusMessage.classList.add('is-error');
  }

  function syncOutputs() {
    elements.colorCorrectionOutput.textContent = `${elements.colorCorrection.value}%`;
    elements.sourceOverlayOutput.textContent = `${elements.sourceOverlay.value}%`;
  }

  function updateReadyState() {
    const ready = Boolean(state.sourceBitmap && state.photos.length >= 2 && !state.working);
    elements.generateButton.disabled = !ready;
    elements.saveButton.disabled = !state.resultReady || state.working;
    elements.resetButton.disabled = !state.sourceBitmap && !state.photos.length;
    elements.readyState.textContent = state.working ? '処理中' : ready ? '生成できます' : state.sourceBitmap ? '写真待ち' : state.photos.length ? '元画像待ち' : '素材待ち';
  }

  function invalidateResult(message) {
    closeMosaicBitmap();
    if (state.resultReady) {
      state.resultReady = false;
      elements.saveButton.disabled = true;
      if (message) setStatus(message);
    }
    updateReadyState();
  }

  function cancelWork() {
    if (!state.working && !state.worker) return;
    state.generationId += 1;
    state.worker?.postMessage({ type: 'cancel' });
    state.worker?.terminate();
    state.worker = null;
    state.working = false;
    setLoading(false);
    elements.cancelButton.hidden = true;
    setStatus('処理を中止しました。');
    updateReadyState();
  }

  function closePhotos() {
    for (const photo of state.photos) photo.bitmap?.close?.();
  }

  function closeMosaicBitmap() {
    state.mosaicBitmap?.close?.();
    state.mosaicBitmap = null;
  }

  function resetAll() {
    cancelWork();
    state.sourceBitmap?.close?.();
    state.sourceBitmap = null;
    state.sourceFile = null;
    closeMosaicBitmap();
    closePhotos();
    state.photos = [];
    state.resultReady = false;
    elements.sourceInput.value = '';
    elements.folderInput.value = '';
    elements.photosInput.value = '';
    elements.resultCanvas.width = 1;
    elements.resultCanvas.height = 1;
    elements.previewPanel.classList.remove('has-image');
    elements.previewStage.classList.remove('has-image');
    elements.previewStage.style.removeProperty('--pm-preview-aspect');
    elements.resultMeta.hidden = true;
    elements.photoPickerTitle.textContent = '写真フォルダを選ぶ';
    elements.photoPickerText.textContent = 'サブフォルダ内の画像も読み込みます';
    setStatus('元画像とタイル写真を選んでください。');
    updateReadyState();
  }

  function saveResult() {
    if (!state.resultReady) return;
    const format = elements.exportFormat.value === 'jpeg' ? 'jpeg' : 'png';
    const mime = format === 'jpeg' ? 'image/jpeg' : 'image/png';
    elements.resultCanvas.toBlob((blob) => {
      if (!blob) return showError('画像を書き出せませんでした。');
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `photo-mosaic.${format === 'jpeg' ? 'jpg' : 'png'}`;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setStatus(`${format.toUpperCase()}画像を保存しました。`);
    }, mime, format === 'jpeg' ? .94 : undefined);
  }
})();
