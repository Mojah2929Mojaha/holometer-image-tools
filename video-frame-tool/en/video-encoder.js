(() => {
  "use strict";

  if (window.HolometerVideoEncoder) return;

  const CORE_BASES = [
    "https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/esm",
    "https://unpkg.com/@ffmpeg/core@0.12.10/dist/esm"
  ];
  const ASSETS = [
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

  let engine = null;
  let loading = null;
  let activeStatus = null;
  let activeDetail = "Converting to video…";

  function formatBytes(bytes) {
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`;
    return `${(bytes / 1024 / 1024).toFixed(1)}MB`;
  }

  async function fetchAsset(asset, onProgress) {
    let lastError = null;
    for (let index = 0; index < asset.urls.length; index += 1) {
      const controller = new AbortController();
      let timer = 0;
      const resetTimer = () => {
        clearTimeout(timer);
        timer = setTimeout(() => controller.abort(), 20000);
      };
      try {
        resetTimer();
        const response = await fetch(asset.urls[index], { cache: "force-cache", signal: controller.signal });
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
          resetTimer();
          chunks.push(value);
          received += value.byteLength;
          onProgress(received, total);
        }
        clearTimeout(timer);
        return URL.createObjectURL(new Blob(chunks, { type: asset.mime }));
      } catch (error) {
        clearTimeout(timer);
        lastError = error;
        onProgress(0, asset.expectedBytes);
        if (index + 1 < asset.urls.length) {
          onProgress(0, asset.expectedBytes, true);
        }
      }
    }
    throw new Error(lastError?.name === "AbortError" ? "ENGINE DOWNLOAD TIMEOUT" : "ENGINE DOWNLOAD FAILED");
  }

  async function loadEngine(onStatus) {
    if (engine?.loaded) return engine;
    if (loading) return loading;
    if (!window.FFmpegWASM?.FFmpeg) throw new Error("FFMPEG LIBRARY NOT READY");

    loading = (async () => {
      const progress = new Map(ASSETS.map(asset => [asset.key, { received: 0, total: asset.expectedBytes }]));
      const report = () => {
        const values = [...progress.values()];
        const received = values.reduce((sum, value) => sum + value.received, 0);
        const total = values.reduce((sum, value) => sum + value.total, 0);
        const ratio = total ? Math.min(.96, received / total) : 0;
        onStatus?.({ stage: "engine", progress: ratio, detail: `Video engine ${formatBytes(received)} / ${formatBytes(total)} (${Math.round(ratio * 100)}%)` });
      };
      const urls = await Promise.all(ASSETS.map(async asset => {
        const url = await fetchAsset(asset, (received, total, retrying = false) => {
          progress.set(asset.key, { received, total });
          if (retrying) onStatus?.({ stage: "engine", progress: null, detail: "Switching download source…" });
          else report();
        });
        return [asset.key, url];
      }));
      onStatus?.({ stage: "engine", progress: null, detail: "Starting video engine…" });
      const instance = new window.FFmpegWASM.FFmpeg();
      instance.on("progress", ({ progress: value }) => {
        if (activeStatus && Number.isFinite(value)) activeStatus({ stage: "encode", progress: Math.max(0, Math.min(1, value)), detail: activeDetail });
      });
      await instance.load(Object.fromEntries(urls));
      engine = instance;
      return instance;
    })();

    try {
      return await loading;
    } catch (error) {
      loading = null;
      engine = null;
      throw error;
    }
  }

  async function removeFiles(instance, names) {
    await Promise.all(names.map(name => instance.deleteFile(name).catch(() => {})));
  }

  async function createMp4({ frames, fps = 12, onStatus }) {
    if (!Array.isArray(frames) || !frames.length) throw new Error("NO VIDEO FRAMES");
    const instance = await loadEngine(onStatus);
    const job = `hm_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const inputNames = [];
    const outputName = `${job}.mp4`;
    try {
      for (let index = 0; index < frames.length; index += 1) {
        const name = `${job}_${String(index + 1).padStart(8, "0")}.png`;
        inputNames.push(name);
        onStatus?.({ stage: "write", progress: (index + 1) / frames.length, detail: `${index + 1} / ${frames.length} frames prepared…` });
        await instance.writeFile(name, frames[index]);
      }
      activeStatus = onStatus || null;
      activeDetail = "Encoding MP4…";
      onStatus?.({ stage: "encode", progress: 0, detail: "Encoding MP4…" });
      const code = await instance.exec([
        "-framerate", String(fps),
        "-start_number", "1",
        "-i", `${job}_%08d.png`,
        "-c:v", "libx264",
        "-preset", "ultrafast",
        "-crf", "20",
        "-pix_fmt", "yuv420p",
        "-movflags", "+faststart",
        "-y", outputName
      ]);
      if (code !== 0) throw new Error("VIDEO ENCODE FAILED");
      const data = await instance.readFile(outputName);
      return new Blob([data.buffer], { type: "video/mp4" });
    } finally {
      activeStatus = null;
      await removeFiles(instance, [...inputNames, outputName]);
    }
  }

  async function createGif({ frames, fps = 12, onStatus }) {
    if (!Array.isArray(frames) || !frames.length) throw new Error("NO VIDEO FRAMES");
    const instance = await loadEngine(onStatus);
    const job = `hm_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const inputNames = [];
    const outputName = `${job}.gif`;
    try {
      for (let index = 0; index < frames.length; index += 1) {
        const name = `${job}_${String(index + 1).padStart(8, "0")}.png`;
        inputNames.push(name);
        onStatus?.({ stage: "write", progress: (index + 1) / frames.length, detail: `${index + 1} / ${frames.length} frames prepared…` });
        await instance.writeFile(name, frames[index]);
      }
      activeStatus = onStatus || null;
      activeDetail = "Encoding animated GIF…";
      onStatus?.({ stage: "encode", progress: 0, detail: activeDetail });
      const code = await instance.exec([
        "-framerate", String(fps),
        "-start_number", "1",
        "-i", `${job}_%08d.png`,
        "-filter_complex", "[0:v]split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=sierra2_4a",
        "-loop", "0",
        "-y", outputName
      ]);
      if (code !== 0) throw new Error("GIF ENCODE FAILED");
      const data = await instance.readFile(outputName);
      return new Blob([data.buffer], { type: "image/gif" });
    } finally {
      activeStatus = null;
      await removeFiles(instance, [...inputNames, outputName]);
    }
  }

  window.HolometerVideoEncoder = { createMp4, createGif };
})();
