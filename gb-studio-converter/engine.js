(function (root, factory) {
  "use strict";

  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.HolometerGBStudioEngine = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const TILE_SIZE = 8;
  const BACKGROUND_PALETTE = Object.freeze([
    Object.freeze([7, 24, 33]),
    Object.freeze([48, 104, 80]),
    Object.freeze([134, 192, 108]),
    Object.freeze([224, 248, 207])
  ]);
  const SPRITE_PALETTE = Object.freeze([
    Object.freeze([7, 24, 33]),
    Object.freeze([134, 192, 108]),
    Object.freeze([224, 248, 207])
  ]);
  const TRANSPARENT_COLOR = Object.freeze([101, 255, 0]);

  function clamp(value, minimum, maximum) {
    return Math.min(maximum, Math.max(minimum, value));
  }

  function copyColor(color) {
    return [color[0], color[1], color[2]];
  }

  function colorKey(color) {
    return (color[0] << 16) | (color[1] << 8) | color[2];
  }

  function keyColor(key) {
    return [(key >> 16) & 255, (key >> 8) & 255, key & 255];
  }

  function rgbToHex(color) {
    return `#${color.map((channel) => clamp(Math.round(channel), 0, 255).toString(16).padStart(2, "0")).join("")}`;
  }

  function srgbToLinear(value) {
    const channel = value / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  }

  function rgbToOklab(color) {
    const red = srgbToLinear(color[0]);
    const green = srgbToLinear(color[1]);
    const blue = srgbToLinear(color[2]);
    const l = 0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue;
    const m = 0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue;
    const s = 0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue;
    const lr = Math.cbrt(Math.max(0, l));
    const mr = Math.cbrt(Math.max(0, m));
    const sr = Math.cbrt(Math.max(0, s));
    return [
      0.2104542553 * lr + 0.793617785 * mr - 0.0040720468 * sr,
      1.9779984951 * lr - 2.428592205 * mr + 0.4505937099 * sr,
      0.0259040371 * lr + 0.7827717662 * mr - 0.808675766 * sr
    ];
  }

  function colorDistance(left, right) {
    const leftLab = rgbToOklab(left);
    const rightLab = rgbToOklab(right);
    return Math.hypot(
      (leftLab[0] - rightLab[0]) * 1.12,
      leftLab[1] - rightLab[1],
      leftLab[2] - rightLab[2]
    );
  }

  function relativeLuminance(color) {
    return 0.2126 * srgbToLinear(color[0]) + 0.7152 * srgbToLinear(color[1]) + 0.0722 * srgbToLinear(color[2]);
  }

  function nearestPaletteIndex(color, palette) {
    let bestIndex = 0;
    let bestDistance = Infinity;
    for (let index = 0; index < palette.length; index += 1) {
      const delta = colorDistance(color, palette[index]);
      if (delta < bestDistance) {
        bestDistance = delta;
        bestIndex = index;
      }
    }
    return bestIndex;
  }

  function assertImage(image) {
    if (!image || !Number.isInteger(image.width) || !Number.isInteger(image.height)) {
      throw new TypeError("Image width and height must be integers.");
    }
    if (image.width < 1 || image.height < 1 || !image.data || image.data.length !== image.width * image.height * 4) {
      throw new RangeError("Image data length does not match its dimensions.");
    }
  }

  function imageResult(data, width, height) {
    return { data: data instanceof Uint8ClampedArray ? data : new Uint8ClampedArray(data), width, height };
  }

  function resizeRgba(image, targetWidth, targetHeight, options) {
    assertImage(image);
    const width = Math.max(1, Math.round(targetWidth));
    const height = Math.max(1, Math.round(targetHeight));
    const fit = options && options.fit === "contain" ? "contain" : "cover";
    const preserveAlpha = Boolean(options && options.preserveAlpha);
    const background = options && options.background ? options.background : BACKGROUND_PALETTE[3];
    const output = new Uint8ClampedArray(width * height * 4);
    const scale = fit === "contain"
      ? Math.min(width / image.width, height / image.height)
      : Math.max(width / image.width, height / image.height);
    const drawnWidth = image.width * scale;
    const drawnHeight = image.height * scale;
    const offsetX = (width - drawnWidth) / 2;
    const offsetY = (height - drawnHeight) / 2;

    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const targetOffset = (y * width + x) * 4;
        const sourceX = Math.floor((x - offsetX) / scale);
        const sourceY = Math.floor((y - offsetY) / scale);
        if (sourceX < 0 || sourceX >= image.width || sourceY < 0 || sourceY >= image.height) {
          if (preserveAlpha) {
            output[targetOffset + 3] = 0;
            continue;
          }
          output[targetOffset] = background[0];
          output[targetOffset + 1] = background[1];
          output[targetOffset + 2] = background[2];
          output[targetOffset + 3] = 255;
          continue;
        }
        const sourceOffset = (sourceY * image.width + sourceX) * 4;
        if (preserveAlpha) {
          output.set(image.data.subarray(sourceOffset, sourceOffset + 4), targetOffset);
          continue;
        }
        const alpha = image.data[sourceOffset + 3] / 255;
        output[targetOffset] = Math.round(image.data[sourceOffset] * alpha + background[0] * (1 - alpha));
        output[targetOffset + 1] = Math.round(image.data[sourceOffset + 1] * alpha + background[1] * (1 - alpha));
        output[targetOffset + 2] = Math.round(image.data[sourceOffset + 2] * alpha + background[2] * (1 - alpha));
        output[targetOffset + 3] = 255;
      }
    }
    return imageResult(output, width, height);
  }

  function histogramEntries(data, alphaThreshold) {
    const counts = new Map();
    for (let offset = 0; offset < data.length; offset += 4) {
      if (data[offset + 3] < alphaThreshold) continue;
      const key = (data[offset] << 16) | (data[offset + 1] << 8) | data[offset + 2];
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    return [...counts].map(([key, count]) => ({ key, count, rgb: keyColor(key) }));
  }

  function makeColorBox(entries) {
    const minimum = [255, 255, 255];
    const maximum = [0, 0, 0];
    let weight = 0;
    for (const entry of entries) {
      weight += entry.count;
      for (let channel = 0; channel < 3; channel += 1) {
        minimum[channel] = Math.min(minimum[channel], entry.rgb[channel]);
        maximum[channel] = Math.max(maximum[channel], entry.rgb[channel]);
      }
    }
    const ranges = maximum.map((value, channel) => value - minimum[channel]);
    return { entries, weight, ranges, score: Math.max(...ranges) * Math.sqrt(weight) };
  }

  function medianCutPalette(entries, requestedColors) {
    if (!entries.length) return [copyColor(BACKGROUND_PALETTE[3])];
    const target = Math.max(1, Math.round(requestedColors));
    const boxes = [makeColorBox(entries.map((entry) => ({ ...entry, rgb: copyColor(entry.rgb) })))];
    while (boxes.length < target) {
      boxes.sort((left, right) => right.score - left.score);
      const boxIndex = boxes.findIndex((box) => box.entries.length > 1 && Math.max(...box.ranges) > 0);
      if (boxIndex < 0) break;
      const box = boxes.splice(boxIndex, 1)[0];
      const channel = box.ranges.indexOf(Math.max(...box.ranges));
      box.entries.sort((left, right) => left.rgb[channel] - right.rgb[channel]);
      let accumulated = 0;
      let splitIndex = 1;
      for (; splitIndex < box.entries.length; splitIndex += 1) {
        accumulated += box.entries[splitIndex - 1].count;
        if (accumulated >= box.weight / 2) break;
      }
      splitIndex = clamp(splitIndex, 1, box.entries.length - 1);
      boxes.push(makeColorBox(box.entries.slice(0, splitIndex)), makeColorBox(box.entries.slice(splitIndex)));
    }
    return boxes.map((box) => {
      const sums = [0, 0, 0];
      for (const entry of box.entries) {
        for (let channel = 0; channel < 3; channel += 1) sums[channel] += entry.rgb[channel] * entry.count;
      }
      return sums.map((sum) => Math.round(sum / box.weight));
    }).sort((left, right) => relativeLuminance(left) - relativeLuminance(right));
  }

  function lumaClusters(data, clusterCount, alphaThreshold) {
    const histogram = new Uint32Array(256);
    let total = 0;
    for (let offset = 0; offset < data.length; offset += 4) {
      if (data[offset + 3] < alphaThreshold) continue;
      const luma = clamp(Math.round((0.2126 * data[offset] + 0.7152 * data[offset + 1] + 0.0722 * data[offset + 2])), 0, 255);
      histogram[luma] += 1;
      total += 1;
    }
    if (!total) return Array.from({ length: clusterCount }, (_, index) => index * 255 / Math.max(1, clusterCount - 1));
    const centroids = Array.from({ length: clusterCount }, (_, index) => {
      const target = total * (index + 0.5) / clusterCount;
      let running = 0;
      for (let value = 0; value < 256; value += 1) {
        running += histogram[value];
        if (running >= target) return value;
      }
      return 255;
    });
    for (let pass = 0; pass < 8; pass += 1) {
      const weights = new Float64Array(clusterCount);
      const sums = new Float64Array(clusterCount);
      for (let value = 0; value < 256; value += 1) {
        if (!histogram[value]) continue;
        let nearest = 0;
        let nearestDistance = Infinity;
        for (let index = 0; index < centroids.length; index += 1) {
          const delta = Math.abs(value - centroids[index]);
          if (delta < nearestDistance) { nearest = index; nearestDistance = delta; }
        }
        weights[nearest] += histogram[value];
        sums[nearest] += value * histogram[value];
      }
      for (let index = 0; index < centroids.length; index += 1) if (weights[index]) centroids[index] = sums[index] / weights[index];
      centroids.sort((left, right) => left - right);
    }
    return centroids;
  }

  function mapToFixedShades(image, palette, options) {
    assertImage(image);
    const alphaThreshold = options && Number.isFinite(options.alphaThreshold) ? options.alphaThreshold : 16;
    const transparent = Boolean(options && options.transparent);
    const clusters = lumaClusters(image.data, palette.length, alphaThreshold);
    const output = new Uint8ClampedArray(image.data.length);
    for (let offset = 0; offset < image.data.length; offset += 4) {
      if (transparent && image.data[offset + 3] < alphaThreshold) {
        output[offset] = TRANSPARENT_COLOR[0];
        output[offset + 1] = TRANSPARENT_COLOR[1];
        output[offset + 2] = TRANSPARENT_COLOR[2];
        output[offset + 3] = 255;
        continue;
      }
      const luma = 0.2126 * image.data[offset] + 0.7152 * image.data[offset + 1] + 0.0722 * image.data[offset + 2];
      let nearest = 0;
      let nearestDistance = Infinity;
      for (let index = 0; index < clusters.length; index += 1) {
        const delta = Math.abs(luma - clusters[index]);
        if (delta < nearestDistance) { nearest = index; nearestDistance = delta; }
      }
      const color = palette[nearest];
      output[offset] = color[0];
      output[offset + 1] = color[1];
      output[offset + 2] = color[2];
      output[offset + 3] = 255;
    }
    return imageResult(output, image.width, image.height);
  }

  function tilePixels(image, tileX, tileY) {
    const output = new Uint8ClampedArray(TILE_SIZE * TILE_SIZE * 4);
    for (let y = 0; y < TILE_SIZE; y += 1) {
      for (let x = 0; x < TILE_SIZE; x += 1) {
        const sourceOffset = ((tileY * TILE_SIZE + y) * image.width + tileX * TILE_SIZE + x) * 4;
        const targetOffset = (y * TILE_SIZE + x) * 4;
        output[targetOffset] = image.data[sourceOffset];
        output[targetOffset + 1] = image.data[sourceOffset + 1];
        output[targetOffset + 2] = image.data[sourceOffset + 2];
        output[targetOffset + 3] = 255;
      }
    }
    return output;
  }

  function paletteSignature(palette) {
    return palette.map(colorKey).sort((left, right) => left - right).join(",");
  }

  function paletteDistance(left, right) {
    const directional = (source, target) => source.reduce((sum, color) => {
      let nearest = Infinity;
      for (const candidate of target) nearest = Math.min(nearest, colorDistance(color, candidate));
      return sum + nearest;
    }, 0) / source.length;
    return (directional(left, right) + directional(right, left)) / 2;
  }

  function tilePaletteCandidate(data) {
    const entries = histogramEntries(data, 1);
    const palette = medianCutPalette(entries, 4);
    return { palette, entries, weight: data.length / 4 };
  }

  function consolidateTilePalettes(candidates, maximumPalettes) {
    const grouped = new Map();
    for (const candidate of candidates) {
      const signature = paletteSignature(candidate.palette);
      const existing = grouped.get(signature);
      if (existing) {
        existing.frequency += 1;
        for (const entry of candidate.entries) existing.entries.push(entry);
      } else {
        grouped.set(signature, { ...candidate, frequency: 1, entries: candidate.entries.slice() });
      }
    }
    const groups = [...grouped.values()].sort((left, right) => right.frequency - left.frequency);
    if (groups.length <= maximumPalettes) return groups.map((group) => group.palette);

    const centers = [groups[0].palette];
    while (centers.length < maximumPalettes) {
      let selected = null;
      let selectedScore = -1;
      for (const group of groups) {
        const distance = Math.min(...centers.map((center) => paletteDistance(group.palette, center)));
        const score = distance * (1 + Math.log2(group.frequency + 1));
        if (score > selectedScore) { selected = group; selectedScore = score; }
      }
      centers.push(selected.palette.map(copyColor));
    }

    for (let pass = 0; pass < 5; pass += 1) {
      const assignments = Array.from({ length: centers.length }, () => []);
      for (const group of groups) {
        let nearest = 0;
        let nearestDistance = Infinity;
        for (let index = 0; index < centers.length; index += 1) {
          const delta = paletteDistance(group.palette, centers[index]);
          if (delta < nearestDistance) { nearest = index; nearestDistance = delta; }
        }
        assignments[nearest].push(group);
      }
      for (let index = 0; index < assignments.length; index += 1) {
        if (!assignments[index].length) continue;
        const counts = new Map();
        for (const group of assignments[index]) {
          for (const entry of group.entries) {
            counts.set(entry.key, (counts.get(entry.key) || 0) + entry.count * group.frequency);
          }
        }
        const entries = [...counts].map(([key, count]) => ({ key, count, rgb: keyColor(key) }));
        centers[index] = medianCutPalette(entries, 4);
      }
    }
    return centers;
  }

  function convertAutomaticBackground(image) {
    assertImage(image);
    if (image.width % TILE_SIZE || image.height % TILE_SIZE) throw new RangeError("Automatic color backgrounds require dimensions divisible by 8.");
    const columns = image.width / TILE_SIZE;
    const rows = image.height / TILE_SIZE;
    const tiles = [];
    const candidates = [];
    for (let tileY = 0; tileY < rows; tileY += 1) {
      for (let tileX = 0; tileX < columns; tileX += 1) {
        const pixels = tilePixels(image, tileX, tileY);
        tiles.push({ x: tileX, y: tileY, pixels });
        candidates.push(tilePaletteCandidate(pixels));
      }
    }
    const palettes = consolidateTilePalettes(candidates, 8);
    const output = new Uint8ClampedArray(image.data.length);
    const usedPalettes = new Map();
    for (let tileIndex = 0; tileIndex < tiles.length; tileIndex += 1) {
      const tile = tiles[tileIndex];
      const candidate = candidates[tileIndex];
      let paletteIndex = 0;
      let nearestDistance = Infinity;
      for (let index = 0; index < palettes.length; index += 1) {
        const delta = paletteDistance(candidate.palette, palettes[index]);
        if (delta < nearestDistance) { paletteIndex = index; nearestDistance = delta; }
      }
      const palette = palettes[paletteIndex];
      usedPalettes.set(paletteSignature(palette), palette);
      for (let y = 0; y < TILE_SIZE; y += 1) {
        for (let x = 0; x < TILE_SIZE; x += 1) {
          const sourceOffset = (y * TILE_SIZE + x) * 4;
          const targetOffset = ((tile.y * TILE_SIZE + y) * image.width + tile.x * TILE_SIZE + x) * 4;
          const color = [tile.pixels[sourceOffset], tile.pixels[sourceOffset + 1], tile.pixels[sourceOffset + 2]];
          const replacement = palette[nearestPaletteIndex(color, palette)];
          output[targetOffset] = replacement[0];
          output[targetOffset + 1] = replacement[1];
          output[targetOffset + 2] = replacement[2];
          output[targetOffset + 3] = 255;
        }
      }
    }
    return { ...imageResult(output, image.width, image.height), palettes: [...usedPalettes.values()].map((palette) => palette.map(copyColor)) };
  }

  function localPattern(data, width, startX, startY) {
    const colors = new Map();
    for (let y = 0; y < TILE_SIZE; y += 1) {
      for (let x = 0; x < TILE_SIZE; x += 1) {
        const offset = ((startY + y) * width + startX + x) * 4;
        const key = (data[offset] << 16) | (data[offset + 1] << 8) | data[offset + 2];
        if (!colors.has(key)) colors.set(key, keyColor(key));
      }
    }
    const sorted = [...colors].sort((left, right) => {
      const lumaDelta = relativeLuminance(left[1]) - relativeLuminance(right[1]);
      return Math.abs(lumaDelta) > 0.000001 ? lumaDelta : left[0] - right[0];
    });
    const indexByColor = new Map(sorted.map(([key], index) => [key, index]));
    const rows = [];
    for (let y = 0; y < TILE_SIZE; y += 1) {
      const row = [];
      for (let x = 0; x < TILE_SIZE; x += 1) {
        const offset = ((startY + y) * width + startX + x) * 4;
        const key = (data[offset] << 16) | (data[offset + 1] << 8) | data[offset + 2];
        row.push(indexByColor.get(key).toString(16));
      }
      rows.push(row);
    }
    const key = rows.flat().join("");
    const horizontal = rows.flatMap((row) => [...row].reverse()).join("");
    const vertical = [...rows].reverse().flat().join("");
    const both = [...rows].reverse().flatMap((row) => [...row].reverse()).join("");
    return { key, horizontal, vertical, both, colors: sorted.length, palette: sorted.map((entry) => entry[1]) };
  }

  function analyzeTiles(image) {
    assertImage(image);
    const columns = Math.floor(image.width / TILE_SIZE);
    const rows = Math.floor(image.height / TILE_SIZE);
    const direct = new Set();
    const horizontalFlipAware = new Set();
    const allFlipAware = new Set();
    const palettes = new Set();
    let maximumColorsPerTile = 0;
    for (let tileY = 0; tileY < rows; tileY += 1) {
      for (let tileX = 0; tileX < columns; tileX += 1) {
        const pattern = localPattern(image.data, image.width, tileX * TILE_SIZE, tileY * TILE_SIZE);
        direct.add(pattern.key);
        horizontalFlipAware.add(pattern.key < pattern.horizontal ? pattern.key : pattern.horizontal);
        allFlipAware.add([pattern.key, pattern.horizontal, pattern.vertical, pattern.both].sort()[0]);
        palettes.add(paletteSignature(pattern.palette));
        maximumColorsPerTile = Math.max(maximumColorsPerTile, pattern.colors);
      }
    }
    const total = columns * rows;
    return {
      columns,
      rows,
      total,
      unique: direct.size,
      uniqueWithHorizontalFlip: horizontalFlipAware.size,
      uniqueWithAllFlips: allFlipAware.size,
      duplicateSavings: Math.max(0, total - direct.size),
      horizontalFlipSavings: Math.max(0, direct.size - horizontalFlipAware.size),
      allFlipSavings: Math.max(0, direct.size - allFlipAware.size),
      paletteCount: palettes.size,
      maximumColorsPerTile
    };
  }

  function countColors(image) {
    assertImage(image);
    return histogramEntries(image.data, 1).length;
  }

  function validateBackground(image, options) {
    assertImage(image);
    const memoryMode = options && options.memoryMode === "color" ? "color" : "mono";
    const paletteMode = options && options.paletteMode === "automatic" ? "automatic" : "manual";
    const tileLimit = memoryMode === "color" ? 384 : 192;
    const tiles = analyzeTiles(image);
    const automaticTileFlip = memoryMode === "color" && Boolean(options && options.automaticTileFlip === true);
    const effectiveTileCount = automaticTileFlip ? tiles.uniqueWithAllFlips : tiles.unique;
    const tileCountMode = automaticTileFlip ? "all-flips" : "direct";
    const exactColors = new Set(histogramEntries(image.data, 1).map((entry) => entry.key));
    const fixedColors = new Set(BACKGROUND_PALETTE.map(colorKey));
    const manualColorsValid = [...exactColors].every((key) => fixedColors.has(key));
    const scenePaletteCount = Array.isArray(image.palettes) && image.palettes.length ? image.palettes.length : tiles.paletteCount;
    const checks = [
      { key: "multiple", label: "8px単位", ok: image.width % 8 === 0 && image.height % 8 === 0, value: `${image.width} × ${image.height}px` },
      { key: "minimum", label: "最低サイズ", ok: image.width >= 160 && image.height >= 144, value: "160 × 144px以上" },
      { key: "maximum", label: "最大サイズ", ok: image.width <= 2040 && image.height <= 2040 && image.width * image.height <= 1048320, value: `${image.width * image.height.toLocaleString()}px²` },
      { key: "tiles", label: automaticTileFlip ? "ユニークタイル（H/V反転込み）" : "ユニークタイル", ok: effectiveTileCount <= tileLimit, value: `${effectiveTileCount} / ${tileLimit}枚` }
    ];
    if (paletteMode === "automatic") {
      checks.push(
        { key: "tile-colors", label: "タイル内の色", ok: tiles.maximumColorsPerTile <= 4, value: `最大${tiles.maximumColorsPerTile}色 / 4色` },
        { key: "scene-palettes", label: "シーンのパレット", ok: scenePaletteCount <= 8, value: `${scenePaletteCount} / 8個` }
      );
    } else {
      checks.push({ key: "manual-palette", label: "手動パレット", ok: manualColorsValid && exactColors.size <= 4, value: `${exactColors.size} / 4色` });
    }
    return { ok: checks.every((check) => check.ok), tileLimit, tiles, effectiveTileCount, tileCountMode, automaticTileFlip, colors: exactColors.size, checks };
  }

  function convertBackground(image, options) {
    assertImage(image);
    const settings = options || {};
    const paletteMode = settings.paletteMode === "automatic" ? "automatic" : "manual";
    const converted = paletteMode === "automatic"
      ? convertAutomaticBackground(image)
      : { ...mapToFixedShades(image, BACKGROUND_PALETTE, { transparent: false }), palettes: [BACKGROUND_PALETTE.map(copyColor)] };
    const validation = validateBackground(converted, {
      paletteMode,
      memoryMode: settings.memoryMode,
      automaticTileFlip: settings.automaticTileFlip
    });
    return { ...converted, paletteMode, validation };
  }

  function cornerBackgroundColor(image) {
    const samples = [];
    const points = [
      [0, 0], [image.width - 1, 0], [0, image.height - 1], [image.width - 1, image.height - 1]
    ];
    for (const [x, y] of points) {
      const offset = (y * image.width + x) * 4;
      if (image.data[offset + 3] < 16) continue;
      samples.push([image.data[offset], image.data[offset + 1], image.data[offset + 2]]);
    }
    if (samples.length < 2) return null;
    let best = samples[0];
    let bestNeighbors = 0;
    for (const sample of samples) {
      const neighbors = samples.filter((candidate) => colorDistance(sample, candidate) <= 0.055).length;
      if (neighbors > bestNeighbors) { best = sample; bestNeighbors = neighbors; }
    }
    return bestNeighbors >= 2 ? best : null;
  }

  function removeBorderBackground(image, tolerance) {
    assertImage(image);
    const background = cornerBackgroundColor(image);
    if (!background) return imageResult(new Uint8ClampedArray(image.data), image.width, image.height);
    const limit = Number.isFinite(tolerance) ? tolerance : 0.055;
    const output = new Uint8ClampedArray(image.data);
    const visited = new Uint8Array(image.width * image.height);
    const queue = new Int32Array(image.width * image.height);
    let head = 0;
    let tail = 0;
    const enqueue = (index) => {
      if (visited[index]) return;
      const offset = index * 4;
      const color = [output[offset], output[offset + 1], output[offset + 2]];
      if (output[offset + 3] < 16 || colorDistance(color, background) <= limit) {
        visited[index] = 1;
        queue[tail++] = index;
      }
    };
    for (let x = 0; x < image.width; x += 1) {
      enqueue(x);
      enqueue((image.height - 1) * image.width + x);
    }
    for (let y = 0; y < image.height; y += 1) {
      enqueue(y * image.width);
      enqueue(y * image.width + image.width - 1);
    }
    while (head < tail) {
      const index = queue[head++];
      const x = index % image.width;
      const y = Math.floor(index / image.width);
      const offset = index * 4;
      output[offset + 3] = 0;
      if (x > 0) enqueue(index - 1);
      if (x + 1 < image.width) enqueue(index + 1);
      if (y > 0) enqueue(index - image.width);
      if (y + 1 < image.height) enqueue(index + image.width);
    }
    return imageResult(output, image.width, image.height);
  }

  function cropFrame(image, startX, startY, sourceWidth, sourceHeight) {
    const cropped = new Uint8ClampedArray(sourceWidth * sourceHeight * 4);
    for (let y = 0; y < sourceHeight; y += 1) {
      for (let x = 0; x < sourceWidth; x += 1) {
        const sourceOffset = ((startY + y) * image.width + startX + x) * 4;
        const targetOffset = (y * sourceWidth + x) * 4;
        cropped.set(image.data.subarray(sourceOffset, sourceOffset + 4), targetOffset);
      }
    }
    return imageResult(cropped, sourceWidth, sourceHeight);
  }

  function prepareFrames(sources, frameCount) {
    if (!Array.isArray(sources) || !sources.length) throw new TypeError("At least one source image is required.");
    sources.forEach(assertImage);
    const count = clamp(Math.round(frameCount), 1, 25);
    const frames = [];
    let repeated = false;
    let splitStrip = false;
    if (sources.length === 1 && count > 1 && sources[0].width / count >= sources[0].height * 0.72) {
      const source = sources[0];
      for (let index = 0; index < count; index += 1) {
        const startX = Math.round(index * source.width / count);
        const endX = Math.round((index + 1) * source.width / count);
        frames.push(cropFrame(source, startX, 0, Math.max(1, endX - startX), source.height));
      }
      splitStrip = true;
    } else {
      for (let index = 0; index < count; index += 1) {
        const source = sources[Math.min(index, sources.length - 1)];
        frames.push(source);
        if (index >= sources.length) repeated = true;
      }
    }
    return { frames, repeated, splitStrip };
  }

  function composeSpriteSheet(sources, options) {
    const settings = options || {};
    const frameCount = clamp(Math.round(settings.frameCount || sources.length || 1), 1, 25);
    const prepared = prepareFrames(sources, frameCount);
    const sourceSheet = new Uint8ClampedArray(frameCount * 16 * 16 * 4);
    for (let index = 0; index < frameCount; index += 1) {
      let frame = prepared.frames[index];
      if (settings.removeBackground !== false) frame = removeBorderBackground(frame, settings.backgroundTolerance);
      const resized = resizeRgba(frame, 16, 16, { fit: "contain", preserveAlpha: true });
      for (let y = 0; y < 16; y += 1) {
        for (let x = 0; x < 16; x += 1) {
          const sourceOffset = (y * 16 + x) * 4;
          const targetOffset = (y * frameCount * 16 + index * 16 + x) * 4;
          sourceSheet.set(resized.data.subarray(sourceOffset, sourceOffset + 4), targetOffset);
        }
      }
    }
    const sourceImage = imageResult(sourceSheet, frameCount * 16, 16);
    const converted = mapToFixedShades(sourceImage, SPRITE_PALETTE, { transparent: true, alphaThreshold: 16 });
    const colors = new Set(histogramEntries(converted.data, 1).map((entry) => entry.key));
    const allowed = new Set([...SPRITE_PALETTE, TRANSPARENT_COLOR].map(colorKey));
    const validation = {
      ok: converted.height === 16 && frameCount >= 1 && frameCount <= 25 && [...colors].every((key) => allowed.has(key)),
      colors: colors.size,
      checks: [
        { key: "frame-size", label: "16pxフレーム", ok: converted.height === 16 && converted.width === frameCount * 16, value: `${converted.width} × ${converted.height}px` },
        { key: "frame-count", label: "フレーム数", ok: frameCount >= 1 && frameCount <= 25, value: `${frameCount} / 25` },
        { key: "sprite-palette", label: "指定3色＋透明色", ok: [...colors].every((key) => allowed.has(key)), value: `${colors.size}色` }
      ]
    };
    return {
      ...converted,
      source: sourceImage,
      frameCount,
      repeated: prepared.repeated,
      splitStrip: prepared.splitStrip,
      palettes: [[...SPRITE_PALETTE.map(copyColor), copyColor(TRANSPARENT_COLOR)]],
      validation
    };
  }

  function composeActor(sources, options) {
    const animated = Boolean(options && options.animated);
    const frameCount = animated ? 6 : 3;
    const result = composeSpriteSheet(sources, { ...options, frameCount });
    result.actorType = animated ? "animated" : "static";
    result.validation.checks.unshift({
      key: "actor-layout",
      label: animated ? "6フレームActor" : "3方向Actor",
      ok: result.width === (animated ? 96 : 48) && result.height === 16,
      value: `${result.width} × ${result.height}px`
    });
    result.validation.ok = result.validation.checks.every((check) => check.ok);
    return result;
  }

  function uniqueColors(image) {
    assertImage(image);
    return histogramEntries(image.data, 1).sort((left, right) => right.count - left.count).map((entry) => entry.rgb);
  }

  function paletteGpl(colors, name) {
    const unique = [];
    const seen = new Set();
    for (const color of colors) {
      const key = colorKey(color);
      if (seen.has(key)) continue;
      seen.add(key);
      unique.push(color);
    }
    const lines = ["GIMP Palette", `Name: ${name || "Holometer GB Studio"}`, "Columns: 4", "# GB Studio ready palette"];
    for (const color of unique) lines.push(`${String(color[0]).padStart(3)} ${String(color[1]).padStart(3)} ${String(color[2]).padStart(3)}\t${rgbToHex(color)}`);
    return `${lines.join("\n")}\n`;
  }

  return Object.freeze({
    TILE_SIZE,
    BACKGROUND_PALETTE,
    SPRITE_PALETTE,
    TRANSPARENT_COLOR,
    rgbToHex,
    colorDistance,
    countColors,
    resizeRgba,
    mapToFixedShades,
    convertBackground,
    analyzeTiles,
    validateBackground,
    removeBorderBackground,
    composeSpriteSheet,
    composeActor,
    uniqueColors,
    paletteGpl
  });
});
