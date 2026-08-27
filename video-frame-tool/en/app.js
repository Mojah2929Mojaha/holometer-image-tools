(() => {
  "use strict";

  const CORE_BASES = [
    "https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/esm",
    "https://unpkg.com/@ffmpeg/core@0.12.10/dist/esm"
  ];
  const ENGINE_ASSETS = [
    {
      key: "classWorkerURL",
      urls: ["https://esm.sh/@ffmpeg/ffmpeg@0.12.15/es2022/dist/esm/worker.bundle.mjs"],
      mime: "text/javascript",
      expectedBytes: 3000
    },
    {
      key: "coreURL",
      urls: CORE_BASES.map(base => `${base}/ffmpeg-core.js`),
      mime: "text/javascript",
      expectedBytes: 115000
    },
    {
      key: "wasmURL",
      urls: CORE_BASES.map(base => `${base}/ffmpeg-core.wasm`),
      mime: "application/wasm",
      expectedBytes: 32232419
    }
  ];
  const MAX_BYTES = 500 * 1024 * 1024;
  const MAX_IMAGES = 1000;

  const elements = {
    videoTab: document.querySelector("#videoTab"),
    imagesTab: document.querySelector("#imagesTab"),
    videoPanel: document.querySelector("#videoPanel"),
    imagesPanel: document.querySelector("#imagesPanel"),
    videoDrop: document.querySelector("#videoDrop"),
    videoInput: document.querySelector("#videoInput"),
    videoSelection: document.querySelector("#videoSelection"),
    videoName: document.querySelector("#videoName"),
    videoMeta: document.querySelector("#videoMeta"),
    videoChange: document.querySelector("#videoChange"),
    extractButton: document.querySelector("#extractButton"),
    imagesDrop: document.querySelector("#imagesDrop"),
    imagesInput: document.querySelector("#imagesInput"),
    imagesSelection: document.querySelector("#imagesSelection"),
    imagesName: document.querySelector("#imagesName"),
    imagesMeta: document.querySelector("#imagesMeta"),
    imagesChange: document.querySelector("#imagesChange"),
    fpsSelect: document.querySelector("#fpsSelect"),
    movieButton: document.querySelector("#movieButton"),
    gifButton: document.querySelector("#gifButton"),
    progressCard: document.querySelector("#progressCard"),
    progressBar: document.querySelector("#progressBar"),
    statusTitle: document.querySelector("#statusTitle"),
    statusDetail: document.querySelector("#statusDetail"),
    cancelButton: document.querySelector("#cancelButton"),
    notice: document.querySelector("#notice")
  };

  let selectedVideo = null;
  let selectedImages = [];
  let selectedImageSetName = "holometer_movie";
  let ffmpeg = null;
  let running = false;
  let cancelled = false;
  let startedAt = 0;
  let statusDetail = "";
  let statusTicker = 0;

  function formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    const units = ["KB", "MB", "GB"];
    let value = bytes / 1024;
    let unit = units[0];
    for (let index = 1; value >= 1024 && index < units.length; index += 1) {
      value /= 1024;
      unit = units[index];
    }
    return `${value.toFixed(value >= 10 ? 1 : 2)} ${unit}`;
  }

  function naturalSort(a, b) {
    return a.name.localeCompare(b.name, "en", { numeric: true, sensitivity: "base" });
  }

  function basename(name) {
    return name.replace(/\.[^.]+$/, "").replace(/[^\w\-.\u3000-\u30ff\u3400-\u9fff]+/g, "_") || "holometer_frames";
  }

  function setNotice(message, isError = false) {
    elements.notice.textContent = message;
    elements.notice.classList.toggle("is-error", isError);
  }

  function switchMode(mode) {
    const videoMode = mode === "video";
    elements.videoTab.setAttribute("aria-selected", String(videoMode));
    elements.imagesTab.setAttribute("aria-selected", String(!videoMode));
    elements.videoPanel.hidden = !videoMode;
    elements.imagesPanel.hidden = videoMode;
  }

  function selectVideo(file) {
    if (!file) return;
    if (!(file.type === "video/mp4" || file.name.toLowerCase().endsWith(".mp4"))) {
      setNotice("Choose an MP4 file.", true);
      return;
    }
    if (file.size > MAX_BYTES) {
      setNotice("Choose an MP4 no larger than 500MB.", true);
      return;
    }
    selectedVideo = file;
    elements.videoName.textContent = file.name;
    elements.videoMeta.textContent = formatBytes(file.size);
    elements.videoDrop.hidden = true;
    elements.videoSelection.hidden = false;
    elements.extractButton.disabled = false;
    setNotice("MP4 selected. Extracted PNG frames will be saved in a ZIP.");
    inspectVideo(file);
  }

  function formatDuration(seconds) {
    const total = Math.max(0, Math.round(seconds));
    const minutes = Math.floor(total / 60);
    const remains = total % 60;
    return minutes ? `${minutes}m ${String(remains).padStart(2, "0")}s` : `${remains}s`;
  }

  function inspectVideo(file) {
    const video = document.createElement("video");
    const url = URL.createObjectURL(file);
    video.preload = "metadata";
    video.onloadedmetadata = () => {
      const duration = Number.isFinite(video.duration) ? video.duration : 0;
      elements.videoMeta.textContent = `${formatBytes(file.size)} · ${formatDuration(duration)} · ${video.videoWidth}×${video.videoHeight}px`;
      if (duration >= 30) {
        setNotice(`Every frame in this ${formatDuration(duration)} video will be converted to PNG. This may take several minutes.`);
      }
      URL.revokeObjectURL(url);
    };
    video.onerror = () => URL.revokeObjectURL(url);
    video.src = url;
  }

  function isZipFile(file) {
    return Boolean(file && (/\.zip$/i.test(file.name) || /(^|\/)zip$/i.test(file.type)));
  }

  function imageTypeFromName(name) {
    const extension = name.split(".").pop()?.toLowerCase();
    return ({ png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" })[extension] || "";
  }

  async function imagesFromZip(file) {
    if (!window.JSZip) throw new Error("ZIP support could not be loaded. Reload the page.");
    if (file.size > MAX_BYTES) throw new Error("ZIP files must be 500MB or smaller.");
    setNotice("Checking images in the ZIP.");
    const archive = await window.JSZip.loadAsync(file);
    const entries = Object.values(archive.files)
      .filter(entry => !entry.dir && !entry.name.startsWith("__MACOSX/") && imageTypeFromName(entry.name))
      .sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true, sensitivity: "base" }));
    if (!entries.length) throw new Error("No PNG, JPG or WebP images were found in the ZIP.");
    if (entries.length > MAX_IMAGES) throw new Error(`Keep the ZIP to ${MAX_IMAGES.toLocaleString()} images or fewer.`);
    const images = [];
    let totalBytes = 0;
    for (const entry of entries) {
      const bytes = await entry.async("uint8array");
      totalBytes += bytes.byteLength;
      if (totalBytes > MAX_BYTES) throw new Error("Extracted images must total 500MB or less.");
      images.push(new File([bytes], entry.name, { type: imageTypeFromName(entry.name) }));
    }
    return images;
  }

  async function selectImages(files) {
    const incoming = Array.from(files || []);
    const zipFiles = incoming.filter(isZipFile);
    let list = [];
    try {
      if (zipFiles.length) {
        if (incoming.length !== 1) throw new Error("Choose only one ZIP and do not combine it with separate images.");
        list = await imagesFromZip(zipFiles[0]);
        selectedImageSetName = basename(zipFiles[0].name);
      } else {
        list = incoming.filter(file => /^image\/(png|jpeg|webp)$/.test(file.type)).sort(naturalSort);
        selectedImageSetName = list[0] ? `${basename(list[0].name)}_movie` : "holometer_movie";
      }
    } catch (error) {
      console.error(error);
      setNotice(error?.message || "Could not read the ZIP.", true);
      return;
    }
    if (!list.length) {
      setNotice("Choose PNG, JPG or WebP images, or a ZIP containing images.", true);
      return;
    }
    if (list.length > MAX_IMAGES) {
      setNotice(`Choose ${MAX_IMAGES.toLocaleString()} images or fewer.`, true);
      return;
    }
    const totalBytes = list.reduce((sum, file) => sum + file.size, 0);
    if (totalBytes > MAX_BYTES) {
      setNotice("The images must total 500MB or less.", true);
      return;
    }
    selectedImages = list;
    elements.imagesName.textContent = `${list.length.toLocaleString()} images`;
    elements.imagesMeta.textContent = `${list[0].name} first, sorted by filename · ${formatBytes(totalBytes)} total`;
    elements.imagesDrop.hidden = true;
    elements.imagesSelection.hidden = false;
    elements.movieButton.disabled = false;
    elements.gifButton.disabled = false;
    setNotice("Images selected. They will be ordered by filename and number.");
  }

  function setupDrop(button, input, onFiles, multiple = false) {
    button.addEventListener("click", () => input.click());
    input.addEventListener("change", () => onFiles(multiple ? input.files : input.files?.[0]));
    ["dragenter", "dragover"].forEach(type => button.addEventListener(type, event => {
      event.preventDefault();
      button.classList.add("is-dragging");
    }));
    ["dragleave", "drop"].forEach(type => button.addEventListener(type, event => {
      event.preventDefault();
      button.classList.remove("is-dragging");
    }));
    button.addEventListener("drop", event => onFiles(multiple ? event.dataTransfer.files : event.dataTransfer.files?.[0]));
  }

  function renderStatusDetail() {
    const elapsed = startedAt ? ` · ${Math.max(1, Math.floor((Date.now() - startedAt) / 1000))}s elapsed` : "";
    elements.statusDetail.textContent = `${statusDetail}${elapsed}`;
  }

  async function fetchEngineAsset(asset, onProgress) {
    let lastError = null;
    for (let urlIndex = 0; urlIndex < asset.urls.length; urlIndex += 1) {
      const url = asset.urls[urlIndex];
      const controller = new AbortController();
      let inactivityTimer = 0;
      const resetInactivityTimer = () => {
        clearTimeout(inactivityTimer);
        inactivityTimer = setTimeout(() => controller.abort(), 20000);
      };
      try {
        resetInactivityTimer();
        const response = await fetch(url, { cache: "force-cache", signal: controller.signal });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const total = Number(response.headers.get("content-length")) || asset.expectedBytes;
        if (!response.body?.getReader) {
          const buffer = await response.arrayBuffer();
          onProgress(buffer.byteLength, buffer.byteLength);
          return URL.createObjectURL(new Blob([buffer], { type: asset.mime }));
        }
        const reader = response.body.getReader();
        const chunks = [];
        let received = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          resetInactivityTimer();
          chunks.push(value);
          received += value.byteLength;
          onProgress(received, total);
        }
        clearTimeout(inactivityTimer);
        return URL.createObjectURL(new Blob(chunks, { type: asset.mime }));
      } catch (error) {
        clearTimeout(inactivityTimer);
        lastError = error;
        onProgress(0, asset.expectedBytes);
        if (urlIndex + 1 < asset.urls.length) {
          updateProgress("Switching download source", "The download stalled, so the conversion engine is being fetched from another source.", null);
        }
      }
    }
    throw new Error(lastError?.name === "AbortError"
      ? "The conversion engine download stalled. Check your connection and try again."
      : "Could not download the conversion engine. Check your connection.");
  }

  async function ensureFFmpeg() {
    if (ffmpeg?.loaded) return ffmpeg;
    if (!window.FFmpegWASM?.FFmpeg) throw new Error("Could not load the conversion library. Check your connection.");
    updateProgress("Initial setup", "Starting the conversion engine download.", 0);
    const instance = new window.FFmpegWASM.FFmpeg();
    instance.on("progress", ({ progress }) => {
      if (Number.isFinite(progress)) elements.progressBar.value = Math.max(0, Math.min(1, progress));
    });
    instance.on("log", ({ message }) => {
      if (message) console.debug("[ffmpeg]", message);
    });
    const assetProgress = new Map(ENGINE_ASSETS.map(asset => [asset.key, { received: 0, total: asset.expectedBytes }]));
    const reportDownloadProgress = () => {
      const values = [...assetProgress.values()];
      const received = values.reduce((sum, item) => sum + item.received, 0);
      const total = values.reduce((sum, item) => sum + item.total, 0);
      const ratio = total ? Math.min(.96, received / total) : 0;
      updateProgress(
        "Downloading conversion engine",
        `${formatBytes(received)} / ${formatBytes(total)}（${Math.round(ratio * 100)}%）`,
        ratio
      );
    };
    const loadedAssets = await Promise.all(ENGINE_ASSETS.map(async asset => {
      const url = await fetchEngineAsset(asset, (received, total) => {
        assetProgress.set(asset.key, { received, total });
        reportDownloadProgress();
      });
      return [asset.key, url];
    }));
    const { classWorkerURL, coreURL, wasmURL } = Object.fromEntries(loadedAssets);
    updateProgress("Starting conversion engine", "Download complete. Preparing the engine in your browser.", null);
    await instance.load({ classWorkerURL, coreURL, wasmURL });
    ffmpeg = instance;
    return ffmpeg;
  }

  function updateProgress(title, detail, value = 0) {
    elements.progressCard.hidden = false;
    elements.statusTitle.textContent = title;
    statusDetail = detail;
    renderStatusDetail();
    if (value === null) elements.progressBar.removeAttribute("value");
    else elements.progressBar.value = value;
  }

  function setBusy(value) {
    running = value;
    if (value) {
      startedAt = Date.now();
      clearInterval(statusTicker);
      statusTicker = setInterval(renderStatusDetail, 1000);
    } else {
      clearInterval(statusTicker);
      statusTicker = 0;
      startedAt = 0;
    }
    elements.extractButton.disabled = value || !selectedVideo;
    elements.movieButton.disabled = value || !selectedImages.length;
    elements.gifButton.disabled = value || !selectedImages.length;
    elements.videoTab.disabled = value;
    elements.imagesTab.disabled = value;
    elements.videoChange.disabled = value;
    elements.imagesChange.disabled = value;
    elements.fpsSelect.disabled = value;
    if (!value) elements.progressCard.hidden = true;
  }

  async function removeFiles(names) {
    if (!ffmpeg) return;
    await Promise.all(names.map(name => ffmpeg.deleteFile(name).catch(() => {})));
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  async function extractFrames() {
    if (!selectedVideo || running) return;
    cancelled = false;
    setBusy(true);
    const inputName = `input_${Date.now()}.mp4`;
    let generated = [];
    try {
      const engine = await ensureFFmpeg();
      if (cancelled) return;
      updateProgress("Loading video", selectedVideo.name, 0.04);
      await engine.writeFile(inputName, new Uint8Array(await selectedVideo.arrayBuffer()));
      updateProgress("Converting to PNG", "Processing time depends on video length and resolution.", 0.06);
      const code = await engine.exec(["-i", inputName, "-vsync", "0", "-compression_level", "1", "-start_number", "1", "frame_%08d.png"]);
      if (code !== 0) throw new Error("PNG conversion failed.");
      const entries = await engine.listDir("/");
      generated = entries.map(entry => entry.name).filter(name => /^frame_\d{8}\.png$/.test(name)).sort();
      if (!generated.length) throw new Error("No frames could be extracted from the video.");
      updateProgress("Creating ZIP", `Packaging ${generated.length.toLocaleString()} PNG files.`, 0);
      const zip = new window.JSZip();
      for (let index = 0; index < generated.length; index += 1) {
        if (cancelled) return;
        const data = await engine.readFile(generated[index]);
        zip.file(generated[index], data, { binary: true });
        elements.progressBar.value = (index + 1) / generated.length;
      }
      const zipBlob = await zip.generateAsync({ type: "blob", compression: "STORE", streamFiles: true }, metadata => {
        statusDetail = `${generated.length.toLocaleString()} PNGs · ZIP ${Math.round(metadata.percent)}%`;
        renderStatusDetail();
      });
      downloadBlob(zipBlob, `${basename(selectedVideo.name)}_png_frames.zip`);
      setNotice(`Saved ${generated.length.toLocaleString()} PNG files in a ZIP.`);
    } catch (error) {
      if (!cancelled) {
        console.error(error);
        setNotice(error?.message || "Conversion failed. Try again with a shorter video.", true);
      }
    } finally {
      await removeFiles([inputName, ...generated]);
      setBusy(false);
    }
  }

  function canvasToPng(canvas) {
    return new Promise((resolve, reject) => canvas.toBlob(blob => {
      if (!blob) reject(new Error("Could not prepare the image."));
      else blob.arrayBuffer().then(buffer => resolve(new Uint8Array(buffer)), reject);
    }, "image/png"));
  }

  async function createMovie(format = "mp4") {
    if (!selectedImages.length || running) return;
    const gifMode = format === "gif";
    cancelled = false;
    setBusy(true);
    const inputNames = [];
    const outputName = `holometer_${Date.now()}.${gifMode ? "gif" : "mp4"}`;
    try {
      const engine = await ensureFFmpeg();
      if (cancelled) return;
      const firstBitmap = await createImageBitmap(selectedImages[0]);
      const width = firstBitmap.width % 2 === 0 ? firstBitmap.width : firstBitmap.width + 1;
      const height = firstBitmap.height % 2 === 0 ? firstBitmap.height : firstBitmap.height + 1;
      firstBitmap.close();
      if (width * height > 24000000) throw new Error("The image is too large. Try an image up to 24 megapixels.");
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d", { alpha: false });
      const background = document.querySelector('input[name="background"]:checked').value;
      for (let index = 0; index < selectedImages.length; index += 1) {
        if (cancelled) return;
        updateProgress("Preparing images", `${index + 1} / ${selectedImages.length} images`, (index + 1) / selectedImages.length);
        const bitmap = await createImageBitmap(selectedImages[index]);
        context.fillStyle = background;
        context.fillRect(0, 0, width, height);
        const scale = Math.min(width / bitmap.width, height / bitmap.height);
        const drawWidth = bitmap.width * scale;
        const drawHeight = bitmap.height * scale;
        context.drawImage(bitmap, (width - drawWidth) / 2, (height - drawHeight) / 2, drawWidth, drawHeight);
        bitmap.close();
        const name = `image_${String(index + 1).padStart(8, "0")}.png`;
        inputNames.push(name);
        await engine.writeFile(name, await canvasToPng(canvas));
      }
      updateProgress(gifMode ? "Creating animated GIF" : "Creating MP4", `${width}×${height}px · ${elements.fpsSelect.value}fps`, 0);
      const command = gifMode
        ? [
            "-framerate", elements.fpsSelect.value,
            "-start_number", "1",
            "-i", "image_%08d.png",
            "-filter_complex", "[0:v]split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=sierra2_4a",
            "-loop", "0",
            "-y", outputName
          ]
        : [
            "-framerate", elements.fpsSelect.value,
            "-start_number", "1",
            "-i", "image_%08d.png",
            "-c:v", "libx264",
            "-preset", "ultrafast",
            "-crf", "20",
            "-pix_fmt", "yuv420p",
            "-movflags", "+faststart",
            "-y", outputName
          ];
      const code = await engine.exec(command);
      if (code !== 0) throw new Error(`${gifMode ? "Animated GIF" : "MP4"} creation failed.`);
      const data = await engine.readFile(outputName);
      const mime = gifMode ? "image/gif" : "video/mp4";
      const extension = gifMode ? "gif" : "mp4";
      downloadBlob(new Blob([data.buffer], { type: mime }), `${selectedImageSetName}.${extension}`);
      setNotice(`Saved ${gifMode ? "an animated GIF" : "an MP4"} from ${selectedImages.length.toLocaleString()} images.`);
    } catch (error) {
      if (!cancelled) {
        console.error(error);
        setNotice(error?.message || "Animation creation failed. Try again with fewer images.", true);
      }
    } finally {
      await removeFiles([...inputNames, outputName]);
      setBusy(false);
    }
  }

  function cancel() {
    if (!running) return;
    cancelled = true;
    if (ffmpeg) ffmpeg.terminate();
    ffmpeg = null;
    setNotice("Conversion canceled.");
    setBusy(false);
  }

  elements.videoTab.addEventListener("click", () => switchMode("video"));
  elements.imagesTab.addEventListener("click", () => switchMode("images"));
  setupDrop(elements.videoDrop, elements.videoInput, selectVideo);
  setupDrop(elements.imagesDrop, elements.imagesInput, selectImages, true);
  elements.videoChange.addEventListener("click", () => elements.videoInput.click());
  elements.imagesChange.addEventListener("click", () => elements.imagesInput.click());
  elements.extractButton.addEventListener("click", extractFrames);
  elements.movieButton.addEventListener("click", () => createMovie("mp4"));
  elements.gifButton.addEventListener("click", () => createMovie("gif"));
  elements.cancelButton.addEventListener("click", cancel);
})();
