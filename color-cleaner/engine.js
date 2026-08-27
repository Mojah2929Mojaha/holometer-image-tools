(function () {
  "use strict";

  function rgbToOklab(rgb) {
    const linear = rgb.map((value) => {
      const channel = value / 255;
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    const l = 0.4122214708 * linear[0] + 0.5363325363 * linear[1] + 0.0514459929 * linear[2];
    const m = 0.2119034982 * linear[0] + 0.6806995451 * linear[1] + 0.1073969566 * linear[2];
    const s = 0.0883024619 * linear[0] + 0.2817188376 * linear[1] + 0.6299787005 * linear[2];
    const lr = Math.cbrt(Math.max(0, l));
    const mr = Math.cbrt(Math.max(0, m));
    const sr = Math.cbrt(Math.max(0, s));
    return [
      0.2104542553 * lr + 0.793617785 * mr - 0.0040720468 * sr,
      1.9779984951 * lr - 2.428592205 * mr + 0.4505937099 * sr,
      0.0259040371 * lr + 0.7827717662 * mr - 0.808675766 * sr
    ];
  }

  function distance(left, right) {
    return Math.hypot((left[0] - right[0]) * 1.2, left[1] - right[1], left[2] - right[2]);
  }

  function threshold(mode) {
    if (mode === "gentle") return 0.022;
    return mode === "strong" ? 0.066 : 0.036;
  }

  function hueDifference(left, right) {
    if (Math.min(Math.hypot(left[1], left[2]), Math.hypot(right[1], right[2])) < 0.025) return 0;
    const value = Math.abs(Math.atan2(left[2], left[1]) - Math.atan2(right[2], right[1]));
    return Math.min(value, Math.PI * 2 - value) * 180 / Math.PI;
  }

  function quantizePalette(entries, requestedColors) {
    const makeBox = (colors) => {
      const mins = [Infinity, Infinity, Infinity];
      const maxs = [-Infinity, -Infinity, -Infinity];
      let weight = 0;
      const centroid = [0, 0, 0];
      for (const color of colors) {
        weight += color.count;
        for (let channel = 0; channel < 3; channel += 1) centroid[channel] += color.lab[channel] * color.count;
        for (let channel = 0; channel < 3; channel += 1) {
          mins[channel] = Math.min(mins[channel], color.lab[channel]);
          maxs[channel] = Math.max(maxs[channel], color.lab[channel]);
        }
      }
      for (let channel = 0; channel < 3; channel += 1) centroid[channel] /= weight;
      let error = 0;
      for (const color of colors) error += distance(color.lab, centroid) ** 2 * color.count;
      const ranges = maxs.map((value, channel) => value - mins[channel]);
      return { colors, weight, ranges, error, score: error };
    };

    const boxes = [makeBox(entries)];
    const totalWeight = boxes[0].weight;
    const exactTarget = requestedColors !== null
      && requestedColors !== undefined
      && Number.isFinite(Number(requestedColors))
      ? Math.max(2, Math.min(512, Math.round(Number(requestedColors))))
      : null;
    const minimumColors = exactTarget || 6;
    const maximumColors = exactTarget || 512;
    const acceptableError = 0.007;
    while (boxes.length < maximumColors) {
      const rmsError = Math.sqrt(boxes.reduce((sum, box) => sum + box.error, 0) / totalWeight);
      if (exactTarget === null && boxes.length >= minimumColors && rmsError <= acceptableError) break;
      boxes.sort((left, right) => right.score - left.score);
      const boxIndex = boxes.findIndex((box) => box.colors.length > 1 && box.score > 0);
      if (boxIndex < 0) break;
      const box = boxes.splice(boxIndex, 1)[0];
      const channel = box.ranges.indexOf(Math.max(...box.ranges));
      box.colors.sort((left, right) => left.lab[channel] - right.lab[channel]);
      const midpoint = box.weight / 2;
      let running = 0;
      let splitIndex = 1;
      for (; splitIndex < box.colors.length; splitIndex += 1) {
        running += box.colors[splitIndex - 1].count;
        if (running >= midpoint) break;
      }
      splitIndex = Math.max(1, Math.min(box.colors.length - 1, splitIndex));
      boxes.push(makeBox(box.colors.slice(0, splitIndex)), makeBox(box.colors.slice(splitIndex)));
    }

    const remap = new Map();
    const representatives = new Set();
    for (const box of boxes) {
      const sums = [0, 0, 0];
      for (const color of box.colors) {
        for (let channel = 0; channel < 3; channel += 1) sums[channel] += color.rgb[channel] * color.count;
      }
      const rgb = sums.map((value) => Math.round(value / box.weight));
      representatives.add((rgb[0] << 16) | (rgb[1] << 8) | rgb[2]);
      for (const color of box.colors) remap.set(color.key, rgb);
    }
    return { remap, after: representatives.size, signature: [...representatives].sort((a, b) => a - b).join(",") };
  }

  function flattenColorRegions(data, width, height, entries, keyAt, opaquePixels) {
    const totalPixels = width * height;
    const visited = new Uint8Array(totalPixels);
    const queue = new Int32Array(totalPixels);
    const labs = new Map(entries.map((entry) => [entry.key, entry.lab]));
    const regionLimit = 0.028;
    const varianceLimit = 0.016;
    const minimumArea = Math.max(12, Math.round(opaquePixels * 0.000002));
    let changedPixels = 0;
    let regions = 0;

    for (let seed = 0; seed < totalPixels; seed += 1) {
      if (visited[seed]) continue;
      const seedOffset = seed * 4;
      visited[seed] = 1;
      if (data[seedOffset + 3] < 8) continue;
      const seedKey = keyAt(seedOffset);
      const seedLab = labs.get(seedKey);
      let head = 0;
      let tail = 1;
      queue[0] = seed;

      while (head < tail) {
        const index = queue[head++];
        const x = index % width;
        for (let direction = 0; direction < 4; direction += 1) {
          const neighbor = direction === 0 ? index - width
            : (direction === 1 ? index + width : (direction === 2 ? index - 1 : index + 1));
          if (neighbor < 0 || neighbor >= totalPixels || visited[neighbor]) continue;
          if ((direction === 2 && x === 0) || (direction === 3 && x === width - 1)) continue;
          const neighborOffset = neighbor * 4;
          if (data[neighborOffset + 3] < 8) { visited[neighbor] = 1; continue; }
          const neighborLab = labs.get(keyAt(neighborOffset));
          if (distance(seedLab, neighborLab) > regionLimit) continue;
          visited[neighbor] = 1;
          queue[tail++] = neighbor;
        }
      }

      if (tail < minimumArea) continue;
      const frequencies = new Map();
      for (let cursor = 0; cursor < tail; cursor += 1) {
        const key = keyAt(queue[cursor] * 4);
        frequencies.set(key, (frequencies.get(key) || 0) + 1);
      }
      let dominantKey = seedKey;
      let dominantCount = 0;
      for (const [key, count] of frequencies) if (count > dominantCount) { dominantKey = key; dominantCount = count; }
      const dominantLab = labs.get(dominantKey);
      let secondaryKey = null;
      let secondaryCount = 0;
      for (const [key, count] of frequencies) {
        if (key !== dominantKey && count > secondaryCount) { secondaryKey = key; secondaryCount = count; }
      }
      if (secondaryKey !== null
        && secondaryCount / tail >= 0.12
        && distance(dominantLab, labs.get(secondaryKey)) > 0.018) continue;
      let squaredError = 0;
      for (const [key, count] of frequencies) squaredError += distance(labs.get(key), dominantLab) ** 2 * count;
      if (Math.sqrt(squaredError / tail) > varianceLimit) continue;

      let sumX = 0;
      let sumY = 0;
      let sumL = 0;
      let sumXX = 0;
      let sumYY = 0;
      let sumLL = 0;
      let sumXL = 0;
      let sumYL = 0;
      for (let cursor = 0; cursor < tail; cursor += 1) {
        const index = queue[cursor];
        const x = index % width;
        const y = Math.floor(index / width);
        const lightness = labs.get(keyAt(index * 4))[0];
        sumX += x; sumY += y; sumL += lightness;
        sumXX += x * x; sumYY += y * y; sumLL += lightness * lightness;
        sumXL += x * lightness; sumYL += y * lightness;
      }
      const varianceX = sumXX - sumX * sumX / tail;
      const varianceY = sumYY - sumY * sumY / tail;
      const varianceL = sumLL - sumL * sumL / tail;
      const correlation = (covariance, axisVariance) => axisVariance > 0 && varianceL > 0
        ? Math.abs(covariance) / Math.sqrt(axisVariance * varianceL)
        : 0;
      const correlationX = correlation(sumXL - sumX * sumL / tail, varianceX);
      const correlationY = correlation(sumYL - sumY * sumL / tail, varianceY);
      if (varianceL / tail > 0.000009 && Math.max(correlationX, correlationY) > 0.58) continue;

      let regionChanged = false;
      const replacement = [(dominantKey >> 16) & 255, (dominantKey >> 8) & 255, dominantKey & 255];
      for (let cursor = 0; cursor < tail; cursor += 1) {
        const offset = queue[cursor] * 4;
        if (keyAt(offset) === dominantKey) continue;
        data.set(replacement, offset);
        changedPixels += 1;
        regionChanged = true;
      }
      if (regionChanged) regions += 1;
    }

    const colors = new Set();
    for (let offset = 0; offset < data.length; offset += 4) if (data[offset + 3] >= 8) colors.add(keyAt(offset));
    return { after: colors.size, changedPixels, regions };
  }

  function clean(data, width, height, mode, options) {
    const limit = threshold(mode);
    const counts = new Map();
    const contacts = mode === "adaptive" || mode === "target" || mode === "flatfill" ? null : new Map();
    let opaquePixels = 0;
    const keyAt = (offset) => (data[offset] << 16) | (data[offset + 1] << 8) | data[offset + 2];
    const addContact = (from, to) => {
      if (!contacts) return;
      if (from === to) return;
      let map = contacts.get(from);
      if (!map) { map = new Map(); contacts.set(from, map); }
      map.set(to, (map.get(to) || 0) + 1);
    };

    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const offset = (y * width + x) * 4;
        if (data[offset + 3] < 8) continue;
        opaquePixels += 1;
        const key = keyAt(offset);
        counts.set(key, (counts.get(key) || 0) + 1);
        if (x + 1 < width && data[offset + 7] >= 8) {
          const right = keyAt(offset + 4); addContact(key, right); addContact(right, key);
        }
        const downOffset = offset + width * 4;
        if (y + 1 < height && data[downOffset + 3] >= 8) {
          const down = keyAt(downOffset); addContact(key, down); addContact(down, key);
        }
      }
    }

    const before = counts.size;
    if (!before) return { before: 0, after: 0, merged: 0, changedPixels: 0, opaquePixels: 0 };
    const entries = [...counts].map(([key, count]) => ({
      key, count, rgb: [(key >> 16) & 255, (key >> 8) & 255, key & 255]
    })).sort((a, b) => b.count - a.count);
    for (const entry of entries) entry.lab = rgbToOklab(entry.rgb);

    if (mode === "flatfill") {
      const flat = flattenColorRegions(data, width, height, entries, keyAt, opaquePixels);
      return {
        before,
        after: flat.after,
        merged: before - flat.after,
        changedPixels: flat.changedPixels,
        opaquePixels,
        regions: flat.regions
      };
    }

    if (mode === "adaptive" || mode === "target") {
      const requestedColors = mode === "target"
        ? Math.max(2, Math.min(512, Math.round(Number(options && options.colors) || 32)))
        : null;
      const palette = quantizePalette(entries, requestedColors);
      let changedPixels = 0;
      for (let offset = 0; offset < data.length; offset += 4) {
        if (data[offset + 3] < 8) continue;
        const originalKey = keyAt(offset);
        const replacement = palette.remap.get(originalKey);
        const replacementKey = (replacement[0] << 16) | (replacement[1] << 8) | replacement[2];
        if (replacementKey !== originalKey) { data.set(replacement, offset); changedPixels += 1; }
      }
      return {
        before,
        after: palette.after,
        merged: before - palette.after,
        changedPixels,
        opaquePixels,
        paletteSignature: palette.signature,
        requestedColors
      };
    }

    const bins = new Map();
    const remap = new Map();
    const hueLimit = mode === "gentle" ? 16 : mode === "strong" ? 34 : 24;
    for (const entry of entries) {
      const cell = entry.lab.map((value) => Math.floor(value / limit));
      let nearest = null;
      let nearestDistance = Infinity;
      for (let dl = -1; dl <= 1; dl += 1) for (let da = -1; da <= 1; da += 1) for (let db = -1; db <= 1; db += 1) {
        for (const target of bins.get(`${cell[0] + dl}:${cell[1] + da}:${cell[2] + db}`) || []) {
          const delta = distance(entry.lab, target.lab);
          const touches = (contacts.get(entry.key)?.get(target.key) || 0) > 0;
          const indistinguishable = delta <= limit * 0.42;
          if ((touches || indistinguishable) && hueDifference(entry.lab, target.lab) <= hueLimit && delta < nearestDistance) {
            nearest = target; nearestDistance = delta;
          }
        }
      }
      if (nearest && nearestDistance <= limit) remap.set(entry.key, nearest.rgb);
      else {
        const key = cell.join(":");
        const bucket = bins.get(key) || []; bucket.push(entry); bins.set(key, bucket);
      }
    }

    let changedPixels = 0;
    if (remap.size) for (let offset = 0; offset < data.length; offset += 4) {
      if (data[offset + 3] < 8) continue;
      const replacement = remap.get(keyAt(offset));
      if (replacement) { data.set(replacement, offset); changedPixels += 1; }
    }
    return { before, after: before - remap.size, merged: remap.size, changedPixels, opaquePixels };
  }

  window.HolometerColorCleaner = Object.freeze({ clean });
})();
