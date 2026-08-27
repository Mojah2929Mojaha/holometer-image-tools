(function (root, factory) {
  "use strict";

  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.HolometerSpriteSheetEngine = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const DEFAULT_ALPHA_THRESHOLD = 16;
  const MAX_GRID_AXIS = 16;

  function clamp(value, minimum, maximum) {
    return Math.min(maximum, Math.max(minimum, value));
  }

  function roundUp(value, multiple) {
    const unit = Math.max(1, Math.round(multiple));
    return Math.max(unit, Math.ceil(value / unit) * unit);
  }

  function assertImage(image) {
    if (!image || !Number.isInteger(image.width) || !Number.isInteger(image.height)) {
      throw new TypeError("Image width and height must be integers.");
    }
    if (image.width < 1 || image.height < 1 || !image.data || image.data.length !== image.width * image.height * 4) {
      throw new RangeError("Image data length does not match its dimensions.");
    }
  }

  function imageResult(data, width, height, metadata) {
    return {
      data: data instanceof Uint8ClampedArray ? data : new Uint8ClampedArray(data),
      width,
      height,
      ...(metadata || {})
    };
  }

  function cloneImage(image) {
    assertImage(image);
    return imageResult(new Uint8ClampedArray(image.data), image.width, image.height);
  }

  function colorKey(red, green, blue) {
    return (red << 16) | (green << 8) | blue;
  }

  function keyColor(key) {
    return [(key >> 16) & 255, (key >> 8) & 255, key & 255];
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
      0.0259040371 * lr + 0.7827718328 * mr - 0.808675766 * sr
    ];
  }

  function labDistance(left, right) {
    return Math.hypot((left[0] - right[0]) * 1.12, left[1] - right[1], left[2] - right[2]);
  }

  function weightedRgbDistanceSquared(red, green, blue, background) {
    const dr = red - background[0];
    const dg = green - background[1];
    const db = blue - background[2];
    return dr * dr * 0.299 + dg * dg * 0.587 + db * db * 0.114;
  }

  function estimateBorderColor(image) {
    assertImage(image);
    const samples = [];
    const strideX = Math.max(1, Math.floor(image.width / 192));
    const strideY = Math.max(1, Math.floor(image.height / 192));

    function collect(x, y) {
      const offset = (y * image.width + x) * 4;
      samples.push([
        image.data[offset],
        image.data[offset + 1],
        image.data[offset + 2],
        image.data[offset + 3]
      ]);
    }

    for (let x = 0; x < image.width; x += strideX) {
      collect(x, 0);
      if (image.height > 1) collect(x, image.height - 1);
    }
    for (let y = strideY; y < image.height - 1; y += strideY) {
      collect(0, y);
      if (image.width > 1) collect(image.width - 1, y);
    }

    const transparentCount = samples.reduce((total, color) => total + (color[3] < DEFAULT_ALPHA_THRESHOLD ? 1 : 0), 0);
    if (transparentCount >= samples.length * 0.45) {
      return { color: [0, 0, 0], alpha: 0, transparent: true, confidence: transparentCount / samples.length };
    }

    const buckets = new Map();
    for (const color of samples) {
      if (color[3] < DEFAULT_ALPHA_THRESHOLD) continue;
      const bucketKey = ((color[0] >> 3) << 10) | ((color[1] >> 3) << 5) | (color[2] >> 3);
      const bucket = buckets.get(bucketKey) || { count: 0, sums: [0, 0, 0] };
      bucket.count += 1;
      bucket.sums[0] += color[0];
      bucket.sums[1] += color[1];
      bucket.sums[2] += color[2];
      buckets.set(bucketKey, bucket);
    }
    const selected = [...buckets.values()].sort((left, right) => right.count - left.count)[0];
    if (!selected) return { color: [255, 255, 255], alpha: 255, transparent: false, confidence: 0 };
    return {
      color: selected.sums.map((sum) => Math.round(sum / selected.count)),
      alpha: 255,
      transparent: false,
      confidence: selected.count / Math.max(1, samples.length - transparentCount)
    };
  }

  function isForegroundPixel(data, offset, background, tolerance, alphaThreshold) {
    const alpha = data[offset + 3];
    if (alpha < alphaThreshold) return false;
    if (background.transparent) return true;
    return weightedRgbDistanceSquared(data[offset], data[offset + 1], data[offset + 2], background.color) > tolerance * tolerance;
  }

  function sampleForeground(image, options) {
    assertImage(image);
    const maximumEdge = clamp(Math.round(options && options.maximumEdge || 384), 96, 768);
    const alphaThreshold = clamp(Math.round(options && options.alphaThreshold || DEFAULT_ALPHA_THRESHOLD), 1, 254);
    const tolerance = clamp(Number(options && options.tolerance || 26), 1, 160);
    const background = estimateBorderColor(image);
    const scale = Math.min(1, maximumEdge / Math.max(image.width, image.height));
    const width = Math.max(1, Math.round(image.width * scale));
    const height = Math.max(1, Math.round(image.height * scale));
    const mask = new Uint8Array(width * height);
    const columns = new Float64Array(width);
    const rows = new Float64Array(height);
    let foreground = 0;

    for (let y = 0; y < height; y += 1) {
      const sourceY = clamp(Math.floor((y + 0.5) / scale), 0, image.height - 1);
      for (let x = 0; x < width; x += 1) {
        const sourceX = clamp(Math.floor((x + 0.5) / scale), 0, image.width - 1);
        const sourceOffset = (sourceY * image.width + sourceX) * 4;
        if (!isForegroundPixel(image.data, sourceOffset, background, tolerance, alphaThreshold)) continue;
        mask[y * width + x] = 1;
        columns[x] += 1;
        rows[y] += 1;
        foreground += 1;
      }
    }

    for (let x = 0; x < width; x += 1) columns[x] /= height;
    for (let y = 0; y < height; y += 1) rows[y] /= width;
    return { mask, width, height, columns, rows, background, foregroundRatio: foreground / (width * height) };
  }

  function standardDeviation(values, average) {
    if (!values.length) return 0;
    const variance = values.reduce((total, value) => total + (value - average) ** 2, 0) / values.length;
    return Math.sqrt(variance);
  }

  function axisCandidates(projection, originalLength, maximumCount) {
    const sampleLength = projection.length;
    const mean = projection.reduce((total, value) => total + value, 0) / Math.max(1, sampleLength);
    const candidates = [];
    const limit = Math.min(maximumCount, Math.floor(originalLength / 8));

    for (let count = 1; count <= Math.max(1, limit); count += 1) {
      const logicalCell = originalLength / count;
      const exactCell = Number.isInteger(logicalCell);
      const nearestEight = Math.round(logicalCell / 8) * 8;
      const multipleScore = 1 - clamp(Math.abs(logicalCell - nearestEight) / 4, 0, 1);
      if (count === 1) {
        candidates.push({ count, score: 0.17 + multipleScore * 0.08, separation: 0, balance: 1, logicalCell });
        continue;
      }

      const boundaryScores = [];
      const radius = Math.max(1, Math.round(sampleLength / count * 0.055));
      for (let boundary = 1; boundary < count; boundary += 1) {
        const center = Math.round(boundary * sampleLength / count);
        let quietest = 1;
        for (let offset = -radius; offset <= radius; offset += 1) {
          const index = clamp(center + offset, 0, sampleLength - 1);
          quietest = Math.min(quietest, projection[index]);
        }
        boundaryScores.push(clamp((mean - quietest) / Math.max(0.025, mean), 0, 1));
      }

      const segmentMeans = [];
      for (let segment = 0; segment < count; segment += 1) {
        const start = Math.floor(segment * sampleLength / count);
        const end = Math.max(start + 1, Math.floor((segment + 1) * sampleLength / count));
        let total = 0;
        for (let index = start; index < end; index += 1) total += projection[index];
        segmentMeans.push(total / (end - start));
      }
      const segmentAverage = segmentMeans.reduce((total, value) => total + value, 0) / segmentMeans.length;
      const balance = 1 - clamp(standardDeviation(segmentMeans, segmentAverage) / Math.max(0.025, segmentAverage), 0, 1);
      const separation = boundaryScores.reduce((total, value) => total + value, 0) / boundaryScores.length;
      const score = separation * 0.5
        + balance * 0.25
        + multipleScore * 0.14
        + (exactCell ? 0.08 : 0)
        + Math.log2(count) * 0.025;
      candidates.push({ count, score, separation, balance, logicalCell });
    }
    return candidates.sort((left, right) => right.score - left.score);
  }

  function suggestGrid(image, options) {
    assertImage(image);
    const sampled = sampleForeground(image, options);
    const maximum = clamp(Math.round(options && options.maximumAxis || 12), 2, MAX_GRID_AXIS);
    const horizontal = axisCandidates(sampled.columns, image.width, maximum).slice(0, 7);
    const vertical = axisCandidates(sampled.rows, image.height, maximum).slice(0, 7);
    const combinations = [];

    for (const x of horizontal) {
      for (const y of vertical) {
        const frameCount = x.count * y.count;
        if (frameCount > 96) continue;
        const aspect = (image.width / x.count) / (image.height / y.count);
        const shapeScore = Math.exp(-Math.abs(Math.log(Math.max(0.05, aspect))));
        const multiFrameScore = frameCount > 1 ? Math.min(1, Math.log2(frameCount) / 3) : 0;
        const score = x.score + y.score + shapeScore * 0.22 + multiFrameScore * 0.05;
        combinations.push({ columns: x.count, rows: y.count, score, aspect, x, y });
      }
    }

    combinations.sort((left, right) => right.score - left.score);
    let selected = combinations[0] || { columns: 1, rows: 1, score: 0 };
    if (selected.columns === 1 && selected.rows === 1 && image.width >= image.height * 1.7) {
      const inferredColumns = clamp(Math.round(image.width / image.height), 2, maximum);
      selected = combinations.find((item) => item.columns === inferredColumns && item.rows === 1) || selected;
    }
    const runnerUp = combinations.find((item) => item.columns !== selected.columns || item.rows !== selected.rows);
    const margin = runnerUp ? selected.score - runnerUp.score : selected.score;
    const confidence = margin >= 0.22 ? "high" : margin >= 0.08 ? "medium" : "low";
    const suggestions = combinations.slice(0, 5).map((item) => ({
      columns: item.columns,
      rows: item.rows,
      score: Number(item.score.toFixed(4))
    }));

    return {
      columns: selected.columns,
      rows: selected.rows,
      offsetX: 0,
      offsetY: 0,
      gapX: 0,
      gapY: 0,
      confidence,
      background: sampled.background,
      foregroundRatio: sampled.foregroundRatio,
      suggestions
    };
  }

  function normalizeGrid(grid, imageWidth, imageHeight) {
    const columns = clamp(Math.round(Number(grid && grid.columns) || 1), 1, MAX_GRID_AXIS);
    const rows = clamp(Math.round(Number(grid && grid.rows) || 1), 1, MAX_GRID_AXIS);
    const offsetX = clamp(Math.round(Number(grid && grid.offsetX) || 0), 0, Math.max(0, Math.floor(imageWidth / 2) - 1));
    const offsetY = clamp(Math.round(Number(grid && grid.offsetY) || 0), 0, Math.max(0, Math.floor(imageHeight / 2) - 1));
    const maximumGapX = Math.max(0, Math.floor((imageWidth - offsetX * 2 - columns) / Math.max(1, columns - 1)));
    const maximumGapY = Math.max(0, Math.floor((imageHeight - offsetY * 2 - rows) / Math.max(1, rows - 1)));
    const gapX = columns > 1 ? clamp(Math.round(Number(grid && grid.gapX) || 0), 0, maximumGapX) : 0;
    const gapY = rows > 1 ? clamp(Math.round(Number(grid && grid.gapY) || 0), 0, maximumGapY) : 0;
    const availableWidth = imageWidth - offsetX * 2 - gapX * (columns - 1);
    const availableHeight = imageHeight - offsetY * 2 - gapY * (rows - 1);
    const frameWidth = Math.max(1, Math.floor(availableWidth / columns));
    const frameHeight = Math.max(1, Math.floor(availableHeight / rows));
    const cells = [];

    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        cells.push({
          index: row * columns + column,
          row,
          column,
          x: offsetX + column * (frameWidth + gapX),
          y: offsetY + row * (frameHeight + gapY),
          width: frameWidth,
          height: frameHeight
        });
      }
    }
    return {
      columns,
      rows,
      offsetX,
      offsetY,
      gapX,
      gapY,
      frameWidth,
      frameHeight,
      remainderX: Math.max(0, availableWidth - frameWidth * columns),
      remainderY: Math.max(0, availableHeight - frameHeight * rows),
      cells
    };
  }

  function cropImage(image, x, y, width, height) {
    assertImage(image);
    const output = new Uint8ClampedArray(width * height * 4);
    for (let targetY = 0; targetY < height; targetY += 1) {
      const sourceY = y + targetY;
      if (sourceY < 0 || sourceY >= image.height) continue;
      for (let targetX = 0; targetX < width; targetX += 1) {
        const sourceX = x + targetX;
        if (sourceX < 0 || sourceX >= image.width) continue;
        const sourceOffset = (sourceY * image.width + sourceX) * 4;
        const targetOffset = (targetY * width + targetX) * 4;
        output.set(image.data.subarray(sourceOffset, sourceOffset + 4), targetOffset);
      }
    }
    return imageResult(output, width, height);
  }

  function splitFrames(image, grid) {
    assertImage(image);
    const normalized = normalizeGrid(grid, image.width, image.height);
    const frames = normalized.cells.map((cell) => imageResult(
      cropImage(image, cell.x, cell.y, cell.width, cell.height).data,
      cell.width,
      cell.height,
      { sourceIndex: cell.index, cell }
    ));
    return { frames, grid: normalized };
  }

  function removeConnectedBackground(image, options) {
    assertImage(image);
    const output = cloneImage(image);
    const alphaThreshold = clamp(Math.round(options && options.alphaThreshold || DEFAULT_ALPHA_THRESHOLD), 1, 254);
    const tolerance = clamp(Number(options && options.tolerance || 26), 1, 160);
    const background = options && options.background || estimateBorderColor(output);
    const pixelCount = output.width * output.height;
    const candidates = new Uint8Array(pixelCount);
    const visited = new Uint8Array(pixelCount);
    const queue = new Int32Array(pixelCount);
    let queueStart = 0;
    let queueEnd = 0;

    for (let index = 0; index < pixelCount; index += 1) {
      const offset = index * 4;
      candidates[index] = output.data[offset + 3] < alphaThreshold
        || (!background.transparent && weightedRgbDistanceSquared(
          output.data[offset], output.data[offset + 1], output.data[offset + 2], background.color
        ) <= tolerance * tolerance) ? 1 : 0;
    }

    function enqueue(index) {
      if (index < 0 || index >= pixelCount || visited[index] || !candidates[index]) return;
      visited[index] = 1;
      queue[queueEnd++] = index;
    }

    for (let x = 0; x < output.width; x += 1) {
      enqueue(x);
      if (output.height > 1) enqueue((output.height - 1) * output.width + x);
    }
    for (let y = 1; y < output.height - 1; y += 1) {
      enqueue(y * output.width);
      if (output.width > 1) enqueue(y * output.width + output.width - 1);
    }

    let removedPixels = 0;
    while (queueStart < queueEnd) {
      const index = queue[queueStart++];
      const x = index % output.width;
      const y = Math.floor(index / output.width);
      const offset = index * 4;
      if (output.data[offset + 3] !== 0) removedPixels += 1;
      output.data[offset] = 0;
      output.data[offset + 1] = 0;
      output.data[offset + 2] = 0;
      output.data[offset + 3] = 0;
      if (x > 0) enqueue(index - 1);
      if (x + 1 < output.width) enqueue(index + 1);
      if (y > 0) enqueue(index - output.width);
      if (y + 1 < output.height) enqueue(index + output.width);
    }

    return imageResult(output.data, output.width, output.height, { removedPixels, background });
  }

  function subjectBounds(image, alphaThreshold) {
    assertImage(image);
    const threshold = clamp(Math.round(alphaThreshold || DEFAULT_ALPHA_THRESHOLD), 1, 254);
    let left = image.width;
    let top = image.height;
    let right = -1;
    let bottom = -1;
    let opaquePixels = 0;

    for (let y = 0; y < image.height; y += 1) {
      for (let x = 0; x < image.width; x += 1) {
        const alpha = image.data[(y * image.width + x) * 4 + 3];
        if (alpha < threshold) continue;
        left = Math.min(left, x);
        top = Math.min(top, y);
        right = Math.max(right, x);
        bottom = Math.max(bottom, y);
        opaquePixels += 1;
      }
    }
    if (right < left || bottom < top) return { empty: true, x: 0, y: 0, width: 0, height: 0, right: -1, bottom: -1, opaquePixels: 0 };
    return {
      empty: false,
      x: left,
      y: top,
      width: right - left + 1,
      height: bottom - top + 1,
      right,
      bottom,
      opaquePixels
    };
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
    return { entries, weight, ranges, score: Math.max(...ranges) * Math.sqrt(Math.max(1, weight)) };
  }

  function medianCutPalette(entries, requestedColors) {
    if (!entries.length) return [];
    const target = clamp(Math.round(requestedColors), 1, 256);
    const boxes = [makeColorBox(entries.map((entry) => ({ ...entry, rgb: entry.rgb.slice() })))];
    while (boxes.length < target) {
      boxes.sort((left, right) => right.score - left.score);
      const index = boxes.findIndex((box) => box.entries.length > 1 && Math.max(...box.ranges) > 0);
      if (index < 0) break;
      const box = boxes.splice(index, 1)[0];
      const channel = box.ranges.indexOf(Math.max(...box.ranges));
      box.entries.sort((left, right) => left.rgb[channel] - right.rgb[channel]);
      let accumulated = 0;
      let split = 1;
      for (; split < box.entries.length; split += 1) {
        accumulated += box.entries[split - 1].count;
        if (accumulated >= box.weight / 2) break;
      }
      split = clamp(split, 1, box.entries.length - 1);
      boxes.push(makeColorBox(box.entries.slice(0, split)), makeColorBox(box.entries.slice(split)));
    }
    return boxes.map((box) => {
      const sums = [0, 0, 0];
      for (const entry of box.entries) {
        for (let channel = 0; channel < 3; channel += 1) sums[channel] += entry.rgb[channel] * entry.count;
      }
      return sums.map((sum) => Math.round(sum / box.weight));
    });
  }

  function paletteFromFrames(frames, requestedColors) {
    const counts = new Map();
    const totalPixels = frames.reduce((total, frame) => total + frame.width * frame.height, 0);
    const stride = Math.max(1, Math.ceil(totalPixels / 350000));
    let seen = 0;
    for (const frame of frames) {
      for (let offset = 0; offset < frame.data.length; offset += 4) {
        if (frame.data[offset + 3] < DEFAULT_ALPHA_THRESHOLD) continue;
        if (seen++ % stride) continue;
        const key = colorKey(frame.data[offset], frame.data[offset + 1], frame.data[offset + 2]);
        counts.set(key, (counts.get(key) || 0) + 1);
      }
    }
    const entries = [...counts].map(([key, count]) => ({ key, count, rgb: keyColor(key) }));
    return medianCutPalette(entries, requestedColors);
  }

  function quantizeFrames(frames, requestedColors) {
    const palette = paletteFromFrames(frames, requestedColors);
    if (!palette.length) return { frames: frames.map(cloneImage), palette: [], changedPixels: 0 };
    const paletteLabs = palette.map(rgbToOklab);
    const cache = new Map();
    let changedPixels = 0;

    function replacement(red, green, blue) {
      const key = colorKey(red, green, blue);
      if (cache.has(key)) return cache.get(key);
      const lab = rgbToOklab([red, green, blue]);
      let selected = 0;
      let distance = Infinity;
      for (let index = 0; index < paletteLabs.length; index += 1) {
        const delta = labDistance(lab, paletteLabs[index]);
        if (delta < distance) {
          selected = index;
          distance = delta;
        }
      }
      cache.set(key, palette[selected]);
      return palette[selected];
    }

    const output = frames.map((frame) => {
      const next = cloneImage(frame);
      for (let offset = 0; offset < next.data.length; offset += 4) {
        if (next.data[offset + 3] < DEFAULT_ALPHA_THRESHOLD) continue;
        const color = replacement(next.data[offset], next.data[offset + 1], next.data[offset + 2]);
        if (next.data[offset] !== color[0] || next.data[offset + 1] !== color[1] || next.data[offset + 2] !== color[2]) changedPixels += 1;
        next.data[offset] = color[0];
        next.data[offset + 1] = color[1];
        next.data[offset + 2] = color[2];
      }
      return next;
    });
    return { frames: output, palette, changedPixels };
  }

  function placeFrame(frame, bounds, targetWidth, targetHeight, alignment, padding) {
    const output = new Uint8ClampedArray(targetWidth * targetHeight * 4);
    if (bounds.empty) return imageResult(output, targetWidth, targetHeight, { sourceIndex: frame.sourceIndex, bounds, shiftX: 0, shiftY: 0 });
    let shiftX = Math.floor((targetWidth - bounds.width) / 2) - bounds.x;
    let shiftY = 0;
    if (alignment === "head") shiftY = padding - bounds.y;
    else if (alignment === "center") shiftY = Math.floor((targetHeight - bounds.height) / 2) - bounds.y;
    else if (alignment === "none") {
      shiftX = 0;
      shiftY = 0;
    } else shiftY = targetHeight - padding - bounds.height - bounds.y;

    for (let y = 0; y < frame.height; y += 1) {
      const targetY = y + shiftY;
      if (targetY < 0 || targetY >= targetHeight) continue;
      for (let x = 0; x < frame.width; x += 1) {
        const targetX = x + shiftX;
        if (targetX < 0 || targetX >= targetWidth) continue;
        const sourceOffset = (y * frame.width + x) * 4;
        if (!frame.data[sourceOffset + 3]) continue;
        const targetOffset = (targetY * targetWidth + targetX) * 4;
        output.set(frame.data.subarray(sourceOffset, sourceOffset + 4), targetOffset);
      }
    }
    return imageResult(output, targetWidth, targetHeight, { sourceIndex: frame.sourceIndex, bounds, shiftX, shiftY });
  }

  function normalizeFrames(frames, options) {
    if (!Array.isArray(frames) || !frames.length) throw new RangeError("At least one frame is required.");
    frames.forEach(assertImage);
    const alphaThreshold = clamp(Math.round(options && options.alphaThreshold || DEFAULT_ALPHA_THRESHOLD), 1, 254);
    const backgroundMode = options && options.backgroundMode === "keep" ? "keep" : "auto";
    const tolerance = clamp(Number(options && options.tolerance || 26), 1, 160);
    const padding = clamp(Math.round(Number(options && options.padding) || 0), 0, 64);
    const sizing = options && options.sizing === "trim8" ? "trim8" : "cell";
    const alignment = ["feet", "head", "center", "none"].includes(options && options.alignment) ? options.alignment : "feet";
    const cleaned = frames.map((frame) => {
      const source = backgroundMode === "auto" ? removeConnectedBackground(frame, { tolerance, alphaThreshold }) : cloneImage(frame);
      source.sourceIndex = frame.sourceIndex;
      source.removedPixels = source.removedPixels || 0;
      return source;
    });
    const bounds = cleaned.map((frame) => subjectBounds(frame, alphaThreshold));
    let targetWidth = Math.max(...cleaned.map((frame) => frame.width));
    let targetHeight = Math.max(...cleaned.map((frame) => frame.height));
    if (sizing === "trim8") {
      targetWidth = roundUp(Math.max(1, ...bounds.map((box) => box.width)) + padding * 2, 8);
      targetHeight = roundUp(Math.max(1, ...bounds.map((box) => box.height)) + padding * 2, 8);
    }
    const placed = cleaned.map((frame, index) => placeFrame(frame, bounds[index], targetWidth, targetHeight, alignment, padding));
    const requestedPalette = Number(options && options.paletteCount);
    const quantized = Number.isInteger(requestedPalette) && requestedPalette >= 2
      ? quantizeFrames(placed, requestedPalette)
      : { frames: placed, palette: [], changedPixels: 0 };
    const removedPixels = cleaned.reduce((total, frame) => total + (frame.removedPixels || 0), 0);
    return {
      frames: quantized.frames,
      targetWidth,
      targetHeight,
      palette: quantized.palette,
      changedPixels: quantized.changedPixels,
      removedPixels,
      alignment,
      sizing,
      bounds,
      shifts: placed.map((frame) => ({ x: frame.shiftX, y: frame.shiftY }))
    };
  }

  function countUniqueColors(frames) {
    const colors = new Set();
    for (const frame of frames) {
      assertImage(frame);
      for (let offset = 0; offset < frame.data.length; offset += 4) {
        if (frame.data[offset + 3] < DEFAULT_ALPHA_THRESHOLD) continue;
        colors.add(colorKey(frame.data[offset], frame.data[offset + 1], frame.data[offset + 2]));
      }
    }
    return colors.size;
  }

  function countIsolatedPixels(frame) {
    let isolated = 0;
    for (let y = 0; y < frame.height; y += 1) {
      for (let x = 0; x < frame.width; x += 1) {
        const offset = (y * frame.width + x) * 4;
        if (frame.data[offset + 3] < DEFAULT_ALPHA_THRESHOLD) continue;
        let neighbors = 0;
        for (let dy = -1; dy <= 1; dy += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            if (!dx && !dy) continue;
            const nextX = x + dx;
            const nextY = y + dy;
            if (nextX < 0 || nextX >= frame.width || nextY < 0 || nextY >= frame.height) continue;
            if (frame.data[(nextY * frame.width + nextX) * 4 + 3] >= DEFAULT_ALPHA_THRESHOLD) neighbors += 1;
          }
        }
        if (neighbors <= 1) isolated += 1;
      }
    }
    return isolated;
  }

  function analyzeFrames(frames) {
    if (!Array.isArray(frames) || !frames.length) return {
      frameCount: 0,
      colors: 0,
      semiTransparentPixels: 0,
      isolatedPixels: 0,
      baselineDelta: 0
    };
    const bounds = frames.map((frame) => subjectBounds(frame));
    let semiTransparentPixels = 0;
    let isolatedPixels = 0;
    for (const frame of frames) {
      isolatedPixels += countIsolatedPixels(frame);
      for (let offset = 3; offset < frame.data.length; offset += 4) {
        const alpha = frame.data[offset];
        if (alpha > 0 && alpha < 255) semiTransparentPixels += 1;
      }
    }
    const baselines = bounds.filter((box) => !box.empty).map((box) => box.bottom);
    return {
      frameCount: frames.length,
      width: frames[0].width,
      height: frames[0].height,
      colors: countUniqueColors(frames),
      semiTransparentPixels,
      isolatedPixels,
      baselineDelta: baselines.length ? Math.max(...baselines) - Math.min(...baselines) : 0,
      bounds
    };
  }

  function composeSheet(frames, requestedColumns) {
    if (!Array.isArray(frames) || !frames.length) throw new RangeError("At least one frame is required.");
    frames.forEach(assertImage);
    const columns = clamp(Math.round(Number(requestedColumns) || Math.ceil(Math.sqrt(frames.length))), 1, frames.length);
    const rows = Math.ceil(frames.length / columns);
    const frameWidth = Math.max(...frames.map((frame) => frame.width));
    const frameHeight = Math.max(...frames.map((frame) => frame.height));
    const width = frameWidth * columns;
    const height = frameHeight * rows;
    const output = new Uint8ClampedArray(width * height * 4);
    frames.forEach((frame, index) => {
      const column = index % columns;
      const row = Math.floor(index / columns);
      const originX = column * frameWidth + Math.floor((frameWidth - frame.width) / 2);
      const originY = row * frameHeight + Math.floor((frameHeight - frame.height) / 2);
      for (let y = 0; y < frame.height; y += 1) {
        const sourceOffset = y * frame.width * 4;
        const targetOffset = ((originY + y) * width + originX) * 4;
        output.set(frame.data.subarray(sourceOffset, sourceOffset + frame.width * 4), targetOffset);
      }
    });
    return imageResult(output, width, height, { columns, rows, frameWidth, frameHeight });
  }

  return Object.freeze({
    DEFAULT_ALPHA_THRESHOLD,
    MAX_GRID_AXIS,
    analyzeFrames,
    cloneImage,
    composeSheet,
    countUniqueColors,
    estimateBorderColor,
    imageResult,
    normalizeFrames,
    normalizeGrid,
    quantizeFrames,
    removeConnectedBackground,
    roundUp,
    splitFrames,
    subjectBounds,
    suggestGrid
  });
});
