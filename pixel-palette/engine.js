(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.HolometerPixelPaletteEngine = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const alphaThreshold = 16;

  function clamp(value, minimum, maximum) {
    return Math.min(maximum, Math.max(minimum, value));
  }

  function assertImage(image) {
    if (!image || !Number.isInteger(image.width) || !Number.isInteger(image.height) || !image.data) {
      throw new TypeError("Invalid image data.");
    }
    if (image.data.length !== image.width * image.height * 4) throw new RangeError("Invalid pixel buffer length.");
  }

  function imageResult(data, width, height, extra) {
    return Object.assign({ data, width, height }, extra || {});
  }

  function srgbChannel(value) {
    const channel = value / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  }

  function rgbToOklab(rgb) {
    const red = srgbChannel(rgb[0]);
    const green = srgbChannel(rgb[1]);
    const blue = srgbChannel(rgb[2]);
    const l = 0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue;
    const m = 0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue;
    const s = 0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue;
    const lRoot = Math.cbrt(l);
    const mRoot = Math.cbrt(m);
    const sRoot = Math.cbrt(s);
    return [
      0.2104542553 * lRoot + 0.793617785 * mRoot - 0.0040720468 * sRoot,
      1.9779984951 * lRoot - 2.428592205 * mRoot + 0.4505937099 * sRoot,
      0.0259040371 * lRoot + 0.7827717662 * mRoot - 0.808675766 * sRoot
    ];
  }

  function labDistance(left, right) {
    const deltaL = (left[0] - right[0]) * 1.1;
    const deltaA = left[1] - right[1];
    const deltaB = left[2] - right[2];
    return Math.sqrt(deltaL * deltaL + deltaA * deltaA + deltaB * deltaB);
  }

  function colorKey(red, green, blue) {
    return (red << 16) | (green << 8) | blue;
  }

  function keyColor(key) {
    return [(key >>> 16) & 255, (key >>> 8) & 255, key & 255];
  }

  function countSourceColors(images, cap) {
    const colors = new Set();
    const limit = clamp(Math.round(Number(cap) || 1_000_000), 1, 4_000_000);
    let opaquePixels = 0;
    for (const image of images) {
      assertImage(image);
      for (let offset = 0; offset < image.data.length; offset += 4) {
        if (image.data[offset + 3] < alphaThreshold) continue;
        opaquePixels += 1;
        if (colors.size <= limit) colors.add(colorKey(image.data[offset], image.data[offset + 1], image.data[offset + 2]));
      }
    }
    return { count: Math.min(colors.size, limit), capped: colors.size > limit, opaquePixels };
  }

  function collectHistogram(images, options) {
    const bits = clamp(Math.round(Number(options?.bucketBits) || 5), 3, 8);
    const maximumSamples = clamp(Math.round(Number(options?.maximumSamples) || 500_000), 10_000, 2_000_000);
    const totalPixels = images.reduce((sum, image) => {
      assertImage(image);
      return sum + image.width * image.height;
    }, 0);
    const stride = Math.max(1, Math.ceil(totalPixels / maximumSamples));
    const shift = 8 - bits;
    const buckets = new Map();
    let seen = 0;

    for (const image of images) {
      for (let offset = 0; offset < image.data.length; offset += 4) {
        if (image.data[offset + 3] < alphaThreshold) continue;
        if (seen++ % stride) continue;
        const red = image.data[offset];
        const green = image.data[offset + 1];
        const blue = image.data[offset + 2];
        const key = ((red >> shift) << (bits * 2)) | ((green >> shift) << bits) | (blue >> shift);
        const entry = buckets.get(key) || { count: 0, sums: [0, 0, 0] };
        entry.count += stride;
        entry.sums[0] += red * stride;
        entry.sums[1] += green * stride;
        entry.sums[2] += blue * stride;
        buckets.set(key, entry);
      }
    }

    return [...buckets.values()].map((entry) => {
      const rgb = entry.sums.map((sum) => Math.round(sum / entry.count));
      return { count: entry.count, rgb, lab: rgbToOklab(rgb) };
    });
  }

  function makeColorBox(entries) {
    const minimum = [Infinity, Infinity, Infinity];
    const maximum = [-Infinity, -Infinity, -Infinity];
    let weight = 0;
    for (const entry of entries) {
      weight += entry.count;
      const scaled = [entry.lab[0], entry.lab[1] * 2.5, entry.lab[2] * 2.5];
      for (let channel = 0; channel < 3; channel += 1) {
        minimum[channel] = Math.min(minimum[channel], scaled[channel]);
        maximum[channel] = Math.max(maximum[channel], scaled[channel]);
      }
    }
    const ranges = maximum.map((value, channel) => value - minimum[channel]);
    return { entries, weight, ranges, score: Math.max(...ranges) * Math.sqrt(Math.max(1, weight)) };
  }

  function medianCutPalette(entries, requestedColors) {
    if (!entries.length) return [];
    const target = clamp(Math.round(Number(requestedColors) || 16), 2, 64);
    const boxes = [makeColorBox(entries.slice())];
    while (boxes.length < target) {
      boxes.sort((left, right) => right.score - left.score);
      const index = boxes.findIndex((box) => box.entries.length > 1 && Math.max(...box.ranges) > 0);
      if (index < 0) break;
      const box = boxes.splice(index, 1)[0];
      const channel = box.ranges.indexOf(Math.max(...box.ranges));
      box.entries.sort((left, right) => {
        const leftValue = channel === 0 ? left.lab[0] : left.lab[channel] * 2.5;
        const rightValue = channel === 0 ? right.lab[0] : right.lab[channel] * 2.5;
        return leftValue - rightValue;
      });
      let accumulated = 0;
      let split = 1;
      for (; split < box.entries.length; split += 1) {
        accumulated += box.entries[split - 1].count;
        if (accumulated >= box.weight / 2) break;
      }
      split = clamp(split, 1, box.entries.length - 1);
      boxes.push(makeColorBox(box.entries.slice(0, split)), makeColorBox(box.entries.slice(split)));
    }

    const palette = boxes.map((box) => {
      const sums = [0, 0, 0];
      for (const entry of box.entries) {
        for (let channel = 0; channel < 3; channel += 1) sums[channel] += entry.rgb[channel] * entry.count;
      }
      return sums.map((sum) => Math.round(sum / box.weight));
    });
    const unique = [];
    const keys = new Set();
    for (const color of palette) {
      const key = colorKey(color[0], color[1], color[2]);
      if (!keys.has(key)) {
        keys.add(key);
        unique.push(color);
      }
    }
    if (unique.length < target) {
      const frequent = entries.slice().sort((left, right) => right.count - left.count);
      for (const entry of frequent) {
        const key = colorKey(entry.rgb[0], entry.rgb[1], entry.rgb[2]);
        if (!keys.has(key)) {
          keys.add(key);
          unique.push(entry.rgb.slice());
        }
        if (unique.length >= target) break;
      }
    }
    return unique;
  }

  function extractPalette(images, options) {
    const entries = collectHistogram(images, options);
    const colors = medianCutPalette(entries, options?.colorCount);
    return { colors, histogramSize: entries.length };
  }

  function mapImages(images, colors) {
    if (!Array.isArray(colors) || colors.length < 1) throw new RangeError("At least one palette color is required.");
    const palette = colors.map((color) => color.map((value) => clamp(Math.round(value), 0, 255)));
    const labs = palette.map(rgbToOklab);
    const cache = new Map();
    const usage = new Array(palette.length).fill(0);
    let changedPixels = 0;
    let totalDistance = 0;
    let mappedPixels = 0;

    function nearest(red, green, blue) {
      const key = colorKey(red, green, blue);
      if (cache.has(key)) return cache.get(key);
      const lab = rgbToOklab([red, green, blue]);
      let selected = 0;
      let distance = Infinity;
      for (let index = 0; index < labs.length; index += 1) {
        const delta = labDistance(lab, labs[index]);
        if (delta < distance) {
          distance = delta;
          selected = index;
        }
      }
      const result = { selected, distance };
      cache.set(key, result);
      return result;
    }

    const output = images.map((image) => {
      assertImage(image);
      const data = new Uint8ClampedArray(image.data);
      for (let offset = 0; offset < data.length; offset += 4) {
        if (data[offset + 3] < alphaThreshold) continue;
        const result = nearest(data[offset], data[offset + 1], data[offset + 2]);
        const color = palette[result.selected];
        if (data[offset] !== color[0] || data[offset + 1] !== color[1] || data[offset + 2] !== color[2]) changedPixels += 1;
        data[offset] = color[0];
        data[offset + 1] = color[1];
        data[offset + 2] = color[2];
        usage[result.selected] += 1;
        totalDistance += result.distance;
        mappedPixels += 1;
      }
      return imageResult(data, image.width, image.height, { name: image.name || "image" });
    });

    return {
      images: output,
      colors: palette,
      usage,
      changedPixels,
      averageDistance: mappedPixels ? totalDistance / mappedPixels : 0,
      mappedPixels
    };
  }

  function toHex(color) {
    return `#${color.map((value) => clamp(Math.round(value), 0, 255).toString(16).padStart(2, "0")).join("")}`;
  }

  function paletteOrder(colors, usage, mode) {
    return colors.map((color, index) => {
      const lab = rgbToOklab(color);
      const hue = (Math.atan2(lab[2], lab[1]) * 180 / Math.PI + 360) % 360;
      const chroma = Math.sqrt(lab[1] ** 2 + lab[2] ** 2);
      return { color, usage: usage?.[index] || 0, index, lightness: lab[0], hue, chroma };
    }).sort((left, right) => {
      if (mode === "lightness") return left.lightness - right.lightness || right.usage - left.usage;
      if (mode === "hue") return left.hue - right.hue || left.lightness - right.lightness;
      return right.usage - left.usage || left.lightness - right.lightness;
    }).map((item) => item.index);
  }

  function paletteText(colors, format) {
    if (format === "rgb") return colors.map((color) => `rgb(${color.join(", ")})`).join("\n");
    if (format === "css") {
      return `:root {\n${colors.map((color, index) => `  --pixel-color-${index + 1}: ${toHex(color)};`).join("\n")}\n}`;
    }
    return colors.map(toHex).join("\n");
  }

  function paletteGpl(colors, name) {
    const title = String(name || "Holometer Pixel Palette").replace(/[\r\n]+/g, " ");
    return `GIMP Palette\nName: ${title}\nColumns: ${Math.min(8, colors.length)}\n#\n${colors.map((color, index) => `${String(color[0]).padStart(3)} ${String(color[1]).padStart(3)} ${String(color[2]).padStart(3)}\tColor ${String(index + 1).padStart(2, "0")}`).join("\n")}\n`;
  }

  function paletteAse(colors) {
    const blocks = colors.map((color, index) => {
      const name = `Color ${String(index + 1).padStart(2, "0")}`;
      const nameLength = name.length + 1;
      const dataLength = 2 + nameLength * 2 + 4 + 12 + 2;
      const block = new Uint8Array(2 + 4 + dataLength);
      const view = new DataView(block.buffer);
      let offset = 0;
      view.setUint16(offset, 0x0001, false); offset += 2;
      view.setUint32(offset, dataLength, false); offset += 4;
      view.setUint16(offset, nameLength, false); offset += 2;
      for (let character = 0; character < name.length; character += 1) {
        view.setUint16(offset, name.charCodeAt(character), false);
        offset += 2;
      }
      view.setUint16(offset, 0, false); offset += 2;
      [82, 71, 66, 32].forEach((value) => { block[offset++] = value; });
      view.setFloat32(offset, color[0] / 255, false); offset += 4;
      view.setFloat32(offset, color[1] / 255, false); offset += 4;
      view.setFloat32(offset, color[2] / 255, false); offset += 4;
      view.setUint16(offset, 2, false);
      return block;
    });
    const total = 12 + blocks.reduce((sum, block) => sum + block.length, 0);
    const output = new Uint8Array(total);
    const view = new DataView(output.buffer);
    output.set([65, 83, 69, 70], 0);
    view.setUint16(4, 1, false);
    view.setUint16(6, 0, false);
    view.setUint32(8, blocks.length, false);
    let offset = 12;
    blocks.forEach((block) => {
      output.set(block, offset);
      offset += block.length;
    });
    return output;
  }

  return Object.freeze({
    alphaThreshold,
    countSourceColors,
    extractPalette,
    imageResult,
    mapImages,
    paletteAse,
    paletteGpl,
    paletteOrder,
    paletteText,
    rgbToOklab,
    toHex
  });
});
