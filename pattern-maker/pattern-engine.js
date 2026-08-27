(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.PatternEngine = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const CATEGORIES = Object.freeze([
    { id: "classic", label: "定番" },
    { id: "shape", label: "図形" },
    { id: "japanese", label: "和柄" },
    { id: "pixel", label: "ドット絵" },
    { id: "random", label: "ランダム" },
    { id: "all", label: "すべて" }
  ]);

  const TYPES = Object.freeze([
    { id: "stripe-horizontal", label: "横ボーダー", group: "line", category: "classic" },
    { id: "stripe-vertical", label: "縦ボーダー", group: "line", category: "classic" },
    { id: "stripe-diagonal", label: "斜めボーダー", group: "line", category: "classic" },
    { id: "diagonal-grid", label: "斜め格子", group: "line", category: "classic" },
    { id: "grid", label: "グリッド", group: "line", category: "classic" },
    { id: "herringbone", label: "ヘリンボーン", group: "line", category: "classic" },
    { id: "dots", label: "ドット", group: "motif", category: "classic" },
    { id: "dots-square", label: "四角ドット", group: "motif", category: "classic" },
    { id: "checker", label: "市松チェック", group: "check", category: "classic" },
    { id: "gingham", label: "ギンガム", group: "check", category: "classic" },
    { id: "tartan", label: "タータン", group: "check", category: "classic" },
    { id: "houndstooth", label: "千鳥格子", group: "check", category: "classic" },
    { id: "triangles", label: "三角形", group: "geometry", category: "shape" },
    { id: "chevron", label: "ジグザグ", group: "geometry", category: "shape" },
    { id: "waves", label: "ウェーブ", group: "geometry", category: "shape" },
    { id: "scales", label: "うろこ", group: "geometry", category: "shape" },
    { id: "argyle", label: "アーガイル", group: "check", category: "shape" },
    { id: "star", label: "星", group: "motif", category: "shape" },
    { id: "heart", label: "ハート", group: "motif", category: "shape" },
    { id: "plus", label: "プラス", group: "motif", category: "shape" },
    { id: "seigaiha", label: "青海波", group: "japanese", category: "japanese" },
    { id: "kikko", label: "亀甲", group: "japanese", category: "japanese" },
    { id: "shippo", label: "七宝", group: "japanese", category: "japanese" },
    { id: "yagasuri", label: "矢絣", group: "japanese", category: "japanese" },
    { id: "pixel-blocks", label: "ランダムブロック", group: "pixel", category: "pixel" },
    { id: "pixel-brick", label: "8bitレンガ", group: "pixel", category: "pixel" },
    { id: "pixel-maze", label: "ピクセル迷路", group: "pixel", category: "pixel" },
    { id: "pixel-spark", label: "ピクセル星", group: "pixel", category: "pixel" },
    { id: "pixel-dither", label: "ディザパターン", group: "pixel", category: "pixel" },
    { id: "pixel-camouflage", label: "ドット迷彩", group: "pixel", category: "pixel" },
    { id: "pixel-scales", label: "ドットうろこ", group: "pixel", category: "pixel" },
    { id: "pixel-argyle", label: "ドットアーガイル", group: "pixel", category: "pixel" },
    { id: "pixel-triangles", label: "ドット三角形", group: "pixel", category: "pixel" },
    { id: "pixel-zigzag", label: "ドットジグザグ", group: "pixel", category: "pixel" },
    { id: "pixel-wave", label: "ドットウェーブ", group: "pixel", category: "pixel" },
    { id: "camouflage", label: "迷彩", group: "organic", category: "random" },
    { id: "confetti", label: "紙ふぶき", group: "organic", category: "random" }
  ]);

  const TYPE_IDS = new Set(TYPES.map(function (item) { return item.id; }));
  const DEFAULTS = Object.freeze({
    type: "stripe-diagonal",
    colors: ["#f5f0e6", "#10243f", "#e85d3f", "#f2c14e"],
    colorCount: 3,
    transparent: false,
    stagger: false,
    scale: 52,
    thickness: 20,
    dotSizes: Object.freeze([20, 14, 10]),
    dotOffsets: Object.freeze([0, 14, -14]),
    density: 56,
    irregularity: 48,
    angle: 45,
    seed: "pattern",
    width: 1024,
    height: 1024
  });

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function positiveModulo(value, divisor) {
    return ((value % divisor) + divisor) % divisor;
  }

  function greatestCommonDivisor(left, right) {
    let a = Math.abs(Math.round(left));
    let b = Math.abs(Math.round(right));
    while (b) {
      const remainder = a % b;
      a = b;
      b = remainder;
    }
    return a || 1;
  }

  function leastCommonMultiple(left, right) {
    const a = Math.max(1, Math.abs(Math.round(left)));
    const b = Math.max(1, Math.abs(Math.round(right)));
    return a / greatestCommonDivisor(a, b) * b;
  }

  function safeInteger(value, fallback, min, max) {
    const parsed = Number.parseInt(value, 10);
    return clamp(Number.isFinite(parsed) ? parsed : fallback, min, max);
  }

  function normalizeHex(value, fallback) {
    const normalized = String(value || "").trim();
    if (/^#[0-9a-f]{6}$/i.test(normalized)) return normalized.toUpperCase();
    if (/^#[0-9a-f]{3}$/i.test(normalized)) {
      return ("#" + normalized.slice(1).split("").map(function (char) { return char + char; }).join("")).toUpperCase();
    }
    return fallback;
  }

  function normalizeIntegerList(values, fallbacks, min, max) {
    const supplied = Array.isArray(values) ? values : [];
    return fallbacks.map(function (fallback, index) {
      return safeInteger(supplied[index], fallback, min, max);
    });
  }

  function normalizeSettings(input) {
    const source = input || {};
    const suppliedColors = Array.isArray(source.colors) ? source.colors : DEFAULTS.colors;
    const colors = DEFAULTS.colors.map(function (fallback, index) {
      return normalizeHex(suppliedColors[index], fallback);
    });

    return {
      type: TYPE_IDS.has(source.type) ? source.type : DEFAULTS.type,
      colors: colors,
      colorCount: safeInteger(source.colorCount, DEFAULTS.colorCount, 2, 4),
      transparent: Boolean(source.transparent),
      stagger: Boolean(source.stagger),
      scale: safeInteger(source.scale, DEFAULTS.scale, 16, 160),
      thickness: safeInteger(source.thickness, DEFAULTS.thickness, 2, 160),
      dotSizes: normalizeIntegerList(source.dotSizes, DEFAULTS.dotSizes, 2, 96),
      dotOffsets: normalizeIntegerList(source.dotOffsets, DEFAULTS.dotOffsets, -160, 160),
      density: safeInteger(source.density, DEFAULTS.density, 10, 100),
      irregularity: safeInteger(source.irregularity, DEFAULTS.irregularity, 0, 100),
      angle: safeInteger(source.angle, DEFAULTS.angle, -60, 60),
      seed: String(source.seed || DEFAULTS.seed).slice(0, 80),
      width: safeInteger(source.width, DEFAULTS.width, 64, 4096),
      height: safeInteger(source.height, DEFAULTS.height, 64, 4096)
    };
  }

  function hashString(value) {
    let hash = 2166136261;
    const text = String(value);
    for (let index = 0; index < text.length; index += 1) {
      hash ^= text.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
  }

  function createRandom(seed) {
    let value = hashString(seed) || 1;
    return function () {
      value += 0x6D2B79F5;
      let next = value;
      next = Math.imul(next ^ (next >>> 15), next | 1);
      next ^= next + Math.imul(next ^ (next >>> 7), next | 61);
      return ((next ^ (next >>> 14)) >>> 0) / 4294967296;
    };
  }

  function activeColors(settings) {
    return settings.colors.slice(0, settings.colorCount);
  }

  function accentThickness(settings, colors, minimum, maximum, twoColorRatio) {
    const cappedMaximum = colors.length === 2
      ? Math.max(minimum, Math.floor(maximum * twoColorRatio))
      : maximum;
    return clamp(settings.thickness, minimum, cappedMaximum);
  }

  function paintBackground(context, canvas, settings) {
    context.clearRect(0, 0, canvas.width, canvas.height);
    if (!settings.transparent) {
      context.fillStyle = settings.colors[0];
      context.fillRect(0, 0, canvas.width, canvas.height);
    }
  }

  function makeCanvas(width, height, canvasFactory) {
    const canvas = canvasFactory ? canvasFactory() : document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width));
    canvas.height = Math.max(1, Math.round(height));
    return canvas;
  }

  function wrapPositions(x, y, width, height, margin) {
    const xOffsets = [0];
    const yOffsets = [0];
    if (x < margin) xOffsets.push(width);
    if (x > width - margin) xOffsets.push(-width);
    if (y < margin) yOffsets.push(height);
    if (y > height - margin) yOffsets.push(-height);
    const positions = [];
    xOffsets.forEach(function (offsetX) {
      yOffsets.forEach(function (offsetY) {
        positions.push([x + offsetX, y + offsetY]);
      });
    });
    return positions;
  }

  function drawWrapped(context, x, y, width, height, margin, draw) {
    wrapPositions(x, y, width, height, margin).forEach(function (position) {
      draw(context, position[0], position[1]);
    });
  }

  function angleRatio(angle) {
    const sign = angle < 0 ? -1 : 1;
    const absolute = Math.abs(angle);
    if (absolute < 38) return { p: sign, q: 2, angle: sign * 30 };
    if (absolute < 53) return { p: sign, q: 1, angle: sign * 45 };
    return { p: sign * 2, q: 1, angle: sign * 60 };
  }

  function stripeTile(settings, canvasFactory, direction) {
    const colors = activeColors(settings);
    const accents = colors.slice(1);
    const scale = settings.scale;
    const band = accentThickness(settings, colors, 1, scale, 0.96);
    let width = scale;
    let height = scale * accents.length;

    if (direction === "vertical") {
      width = scale * accents.length;
      height = scale;
    }

    const canvas = makeCanvas(width, height, canvasFactory);
    const context = canvas.getContext("2d");
    paintBackground(context, canvas, settings);
    accents.forEach(function (color, index) {
      context.fillStyle = color;
      if (direction === "vertical") {
        context.fillRect(index * scale, 0, band, height);
      } else {
        context.fillRect(0, index * scale, width, band);
      }
    });
    return canvas;
  }

  function diagonalStripeTile(settings, canvasFactory) {
    const colors = activeColors(settings);
    const accents = colors.slice(1);
    const ratio = angleRatio(settings.angle || 45);
    const scale = settings.scale;
    const band = accentThickness(settings, colors, 1, scale, 0.96);
    const period = scale * accents.length * ratio.q;
    const side = clamp(period, 32, 960);
    const canvas = makeCanvas(side, side, canvasFactory);
    const context = canvas.getContext("2d");
    const image = context.createImageData(side, side);
    const parsed = colors.map(hexToRgb);
    const alphaBase = settings.transparent ? 0 : 255;

    for (let y = 0; y < side; y += 1) {
      for (let x = 0; x < side; x += 1) {
        const raw = ratio.q * x + ratio.p * y;
        const normalized = ((raw % period) + period) % period;
        const phase = normalized / ratio.q;
        const accentIndex = Math.floor(phase / scale) % accents.length;
        const local = phase % scale;
        const colorIndex = local < band ? accentIndex + 1 : 0;
        const rgb = parsed[colorIndex];
        const offset = (y * side + x) * 4;
        image.data[offset] = rgb.r;
        image.data[offset + 1] = rgb.g;
        image.data[offset + 2] = rgb.b;
        image.data[offset + 3] = colorIndex === 0 ? alphaBase : 255;
      }
    }
    context.putImageData(image, 0, 0);
    return canvas;
  }

  function diagonalGridTile(settings, canvasFactory) {
    const colors = activeColors(settings);
    const ratio = angleRatio(settings.angle || 45);
    const scale = settings.scale;
    const line = clamp(settings.thickness, 1, Math.round(scale * 0.48));
    const period = scale * ratio.q;
    const side = clamp(scale * ratio.q, 32, 640);
    const canvas = makeCanvas(side, side, canvasFactory);
    const context = canvas.getContext("2d");
    const image = context.createImageData(side, side);
    const parsed = colors.map(hexToRgb);
    const alphaBase = settings.transparent ? 0 : 255;

    for (let y = 0; y < side; y += 1) {
      for (let x = 0; x < side; x += 1) {
        const first = positiveModulo(ratio.q * x + ratio.p * y, period) / ratio.q < line;
        const second = positiveModulo(ratio.q * x - ratio.p * y, period) / ratio.q < line;
        let colorIndex = 0;
        if (first && second) colorIndex = Math.min(3, colors.length - 1);
        else if (second) colorIndex = Math.min(2, colors.length - 1);
        else if (first) colorIndex = 1;
        const rgb = parsed[colorIndex];
        const offset = (y * side + x) * 4;
        image.data[offset] = rgb.r;
        image.data[offset + 1] = rgb.g;
        image.data[offset + 2] = rgb.b;
        image.data[offset + 3] = colorIndex === 0 ? alphaBase : 255;
      }
    }
    context.putImageData(image, 0, 0);
    return canvas;
  }

  function herringboneTile(settings, canvasFactory) {
    const colors = activeColors(settings);
    const accents = colors.slice(1);
    const unit = Math.max(16, Math.round(settings.scale / 2) * 2);
    const colorPeriod = Math.max(1, accents.length);
    const blockWidth = unit * 2;
    const width = blockWidth * colorPeriod;
    const height = unit * colorPeriod;
    const insetRatio = clamp(settings.thickness * 0.14 / unit, 0.015, 0.1);
    const canvas = makeCanvas(width, height, canvasFactory);
    const context = canvas.getContext("2d");
    paintBackground(context, canvas, settings);

    function inset(points) {
      const center = points.reduce(function (total, point) {
        return [total[0] + point[0] / points.length, total[1] + point[1] / points.length];
      }, [0, 0]);
      return points.map(function (point) {
        return [
          point[0] + (center[0] - point[0]) * insetRatio,
          point[1] + (center[1] - point[1]) * insetRatio
        ];
      });
    }

    // A herringbone unit is made from two 2:1 planks meeting end-to-side.
    for (let row = -1; row <= colorPeriod; row += 1) {
      for (let column = -1; column <= colorPeriod; column += 1) {
        const x = column * blockWidth;
        const y = row * unit;
        const colorIndex = positiveModulo(row + column, colorPeriod);
        drawPolygon(context, inset([
          [x - unit / 2, y - unit / 2],
          [x, y - unit],
          [x + unit, y],
          [x + unit / 2, y + unit / 2]
        ]), accents[colorIndex] || colors[1]);
        drawPolygon(context, inset([
          [x + unit / 2, y + unit / 2],
          [x + blockWidth - unit / 2, y - unit / 2],
          [x + blockWidth, y],
          [x + unit, y + unit]
        ]), accents[(colorIndex + 1) % colorPeriod] || colors[1]);
      }
    }
    return canvas;
  }

  function drawMotif(context, x, y, diameter, shape, color) {
    const half = diameter / 2;
    context.save();
    context.translate(x, y);
    context.fillStyle = color;

    if (shape === "circle") {
      context.beginPath();
      context.arc(0, 0, half, 0, Math.PI * 2);
      context.fill();
    } else if (shape === "square") {
      context.fillRect(Math.round(-half), Math.round(-half), diameter, diameter);
    } else if (shape === "star") {
      context.beginPath();
      for (let point = 0; point < 10; point += 1) {
        const radius = point % 2 === 0 ? half : half * 0.43;
        const angle = -Math.PI / 2 + point * Math.PI / 5;
        const px = Math.cos(angle) * radius;
        const py = Math.sin(angle) * radius;
        if (point === 0) context.moveTo(px, py);
        else context.lineTo(px, py);
      }
      context.closePath();
      context.fill();
    } else if (shape === "heart") {
      context.beginPath();
      context.moveTo(0, half * 0.9);
      context.bezierCurveTo(-half * 1.15, half * 0.18, -half * 0.92, -half * 0.78, 0, -half * 0.28);
      context.bezierCurveTo(half * 0.92, -half * 0.78, half * 1.15, half * 0.18, 0, half * 0.9);
      context.closePath();
      context.fill();
    } else {
      const arm = Math.max(1, Math.round(diameter * 0.3));
      context.fillRect(Math.round(-arm / 2), Math.round(-half), arm, diameter);
      context.fillRect(Math.round(-half), Math.round(-arm / 2), diameter, arm);
    }
    context.restore();
  }

  function motifTile(settings, canvasFactory, shape) {
    const colors = activeColors(settings);
    const accents = colors.slice(1);
    const sizes = settings.dotSizes.slice(0, accents.length);
    const largest = Math.max.apply(null, sizes);
    const cell = Math.max(settings.scale, largest + 4);
    const rowCount = settings.stagger ? 2 : 1;
    const canvas = makeCanvas(cell * accents.length, cell * rowCount, canvasFactory);
    const context = canvas.getContext("2d");
    paintBackground(context, canvas, settings);

    accents.forEach(function (color, index) {
      const diameter = sizes[index];
      const half = diameter / 2;
      const x = cell * (index + 0.5);
      const y = positiveModulo(cell * 0.5 + settings.dotOffsets[index], cell);
      const positions = [[x, y]];
      if (settings.stagger) positions.push([x + cell / 2, y + cell]);
      positions.forEach(function (position) {
        drawWrapped(context, position[0], position[1], canvas.width, canvas.height, half + 1, function (drawContext, drawX, drawY) {
          drawMotif(drawContext, drawX, drawY, diameter, shape, color);
        });
      });
    });
    return canvas;
  }

  function checkerTile(settings, canvasFactory) {
    const colors = activeColors(settings);
    const size = settings.scale;
    const period = colors.length;
    const canvas = makeCanvas(size * period, size * period, canvasFactory);
    const context = canvas.getContext("2d");
    paintBackground(context, canvas, settings);
    for (let y = 0; y < period; y += 1) {
      for (let x = 0; x < period; x += 1) {
        const index = positiveModulo(x + y, period);
        if (settings.transparent && index === 0) continue;
        context.fillStyle = colors[index];
        context.fillRect(x * size, y * size, size, size);
      }
    }
    return canvas;
  }

  const HOUNDSTOOTH_CELLS = Object.freeze([
    "11110011",
    "11111001",
    "11111100",
    "11110110",
    "11000000",
    "01100000",
    "00110000",
    "10010000"
  ]);

  function houndstoothTile(settings, canvasFactory) {
    const colors = activeColors(settings);
    const accents = colors.slice(1);
    const unit = Math.max(2, Math.round(settings.scale / 8));
    const side = unit * HOUNDSTOOTH_CELLS.length;
    const canvas = makeCanvas(side, side, canvasFactory);
    const context = canvas.getContext("2d");
    paintBackground(context, canvas, settings);

    HOUNDSTOOTH_CELLS.forEach(function (row, y) {
      Array.from(row).forEach(function (cell, x) {
        if (cell !== "1") return;
        context.fillStyle = accents[positiveModulo(Math.floor(x / 4) + Math.floor(y / 4), accents.length)] || colors[1];
        context.fillRect(x * unit, y * unit, unit, unit);
      });
    });
    return canvas;
  }

  function fillBand(context, direction, center, width, length, color, alpha) {
    context.save();
    context.globalAlpha = alpha;
    context.fillStyle = color;
    if (direction === "vertical") {
      context.fillRect(Math.round(center - width / 2), 0, Math.round(width), length);
    } else {
      context.fillRect(0, Math.round(center - width / 2), length, Math.round(width));
    }
    context.restore();
  }

  function ginghamTile(settings, canvasFactory) {
    const colors = activeColors(settings);
    const size = settings.scale;
    const side = size * 2;
    const band = clamp(settings.thickness * 2, 4, Math.round(size * 0.9));
    const center = size / 2;
    const canvas = makeCanvas(side, side, canvasFactory);
    const context = canvas.getContext("2d");
    const saturated = colors.length > 2 && !settings.transparent && settings.thickness >= size;
    const verticalColor = saturated ? (colors[2] || colors[1]) : colors[1];
    const horizontalColor = saturated ? (colors[3] || colors[2] || colors[1]) : (colors[2] || colors[1]);
    paintBackground(context, canvas, settings);
    if (saturated) {
      context.fillStyle = colors[1];
      context.fillRect(0, 0, side, side);
    }

    fillBand(context, "vertical", center, band, side, verticalColor, 0.62);
    fillBand(context, "horizontal", center, band, side, horizontalColor, 0.62);
    if (!saturated && colors[3]) {
      context.globalAlpha = 0.78;
      context.fillStyle = colors[3];
      context.fillRect(
        Math.round(center - band / 2),
        Math.round(center - band / 2),
        Math.round(band),
        Math.round(band)
      );
      context.globalAlpha = 1;
    }
    return canvas;
  }

  function tartanTile(settings, canvasFactory) {
    const colors = activeColors(settings);
    const size = settings.scale;
    const side = size * 4;
    const primaryWidth = clamp(settings.thickness * 2.25, 4, Math.round(size * 1.2));
    const secondaryWidth = clamp(settings.thickness * 0.48, 1, Math.round(size * 0.2));
    const fineWidth = Math.max(1, Math.round(secondaryWidth * 0.55));
    const canvas = makeCanvas(side, side, canvasFactory);
    const context = canvas.getContext("2d");
    const saturated = colors.length > 2 && !settings.transparent && settings.thickness >= size;
    const primaryColor = saturated ? (colors[2] || colors[1]) : colors[1];
    const secondaryColor = saturated ? (colors[3] || colors[2] || colors[1]) : (colors[2] || colors[1]);
    const fineColor = saturated ? colors[1] : (colors[3] || secondaryColor);
    paintBackground(context, canvas, settings);
    if (saturated) {
      context.fillStyle = colors[1];
      context.fillRect(0, 0, side, side);
    }

    [0.75, 2.75].forEach(function (position) {
      fillBand(context, "vertical", size * position, primaryWidth, side, primaryColor, 0.58);
      fillBand(context, "horizontal", size * position, primaryWidth, side, primaryColor, 0.58);
    });
    [0.15, 2.15].forEach(function (position) {
      fillBand(context, "vertical", size * position, secondaryWidth, side, secondaryColor, 0.82);
      fillBand(context, "horizontal", size * position, secondaryWidth, side, secondaryColor, 0.82);
    });
    [1.55, 1.78, 3.55, 3.78].forEach(function (position) {
      fillBand(context, "vertical", size * position, fineWidth, side, fineColor, 0.94);
      fillBand(context, "horizontal", size * position, fineWidth, side, fineColor, 0.94);
    });
    return canvas;
  }

  function gridTile(settings, canvasFactory) {
    const colors = activeColors(settings);
    const accents = colors.slice(1);
    const size = settings.scale;
    const line = clamp(settings.thickness, 1, Math.round(size * 0.48));
    const period = Math.max(1, accents.length);
    const side = size * period;
    const canvas = makeCanvas(side, side, canvasFactory);
    const context = canvas.getContext("2d");
    paintBackground(context, canvas, settings);
    accents.forEach(function (color, index) {
      const offset = index * size;
      context.fillStyle = color;
      context.fillRect(offset, 0, line, side);
      context.fillRect(0, offset, side, line);
    });
    return canvas;
  }

  function triangleTile(settings, canvasFactory) {
    const colors = activeColors(settings);
    const size = settings.scale;
    const height = Math.max(8, Math.round(size * 0.866));
    const columnPeriod = leastCommonMultiple(2, colors.length);
    const rowColorPeriod = colors.length / greatestCommonDivisor(colors.length, 2);
    const rowPeriod = leastCommonMultiple(2, rowColorPeriod);
    const canvas = makeCanvas(columnPeriod * size / 2, rowPeriod * height, canvasFactory);
    const context = canvas.getContext("2d");
    paintBackground(context, canvas, settings);

    function triangle(x, y, up, color) {
      context.beginPath();
      if (up) {
        context.moveTo(x, y + height);
        context.lineTo(x + size / 2, y);
        context.lineTo(x + size, y + height);
      } else {
        context.moveTo(x, y);
        context.lineTo(x + size / 2, y + height);
        context.lineTo(x + size, y);
      }
      context.closePath();
      context.fillStyle = color;
      context.fill();
    }

    for (let row = -1; row <= rowPeriod; row += 1) {
      for (let column = -2; column <= columnPeriod + 1; column += 1) {
        const x = column * size / 2;
        const y = row * height;
        const up = positiveModulo(column + row, 2) === 0;
        const colorIndex = positiveModulo(column + row * 2, colors.length);
        if (!(settings.transparent && colorIndex === 0)) triangle(x, y, up, colors[colorIndex]);
      }
    }
    return canvas;
  }

  function chevronTile(settings, canvasFactory) {
    const colors = activeColors(settings);
    const accents = colors.slice(1);
    const size = settings.scale;
    const rowPeriod = Math.max(1, accents.length);
    const canvas = makeCanvas(size * 2, size * rowPeriod, canvasFactory);
    const context = canvas.getContext("2d");
    paintBackground(context, canvas, settings);
    context.lineJoin = "miter";
    context.lineCap = "square";
    context.lineWidth = accentThickness(settings, colors, 2, size, 0.4);

    for (let row = -1; row <= rowPeriod; row += 1) {
      const y = row * size;
      context.beginPath();
      context.moveTo(-size * 2, y);
      for (let column = -2; column <= 4; column += 1) {
        const x = column * size;
        context.lineTo(x, y + (column % 2 === 0 ? size : 0));
      }
      context.strokeStyle = accents[positiveModulo(row, rowPeriod)] || colors[1];
      context.stroke();
    }
    return canvas;
  }

  function waveTile(settings, canvasFactory) {
    const colors = activeColors(settings);
    const accents = colors.slice(1);
    const size = settings.scale;
    const width = size * 2;
    const rowPeriod = Math.max(1, accents.length);
    const height = size * rowPeriod;
    const canvas = makeCanvas(width, height, canvasFactory);
    const context = canvas.getContext("2d");
    paintBackground(context, canvas, settings);
    context.lineWidth = accentThickness(settings, colors, 2, size, 0.35);
    context.lineCap = "round";

    for (let row = -1; row <= rowPeriod; row += 1) {
      const centerY = row * size + size / 2;
      context.beginPath();
      for (let x = -width; x <= width * 2; x += 2) {
        const y = centerY + Math.sin((x / width) * Math.PI * 2) * size * 0.22;
        if (x === -width) context.moveTo(x, y);
        else context.lineTo(x, y);
      }
      context.strokeStyle = accents[positiveModulo(row, rowPeriod)] || colors[1];
      context.stroke();
    }
    return canvas;
  }

  function drawPolygon(context, points, color) {
    if (!points.length) return;
    context.beginPath();
    context.moveTo(points[0][0], points[0][1]);
    points.slice(1).forEach(function (point) { context.lineTo(point[0], point[1]); });
    context.closePath();
    context.fillStyle = color;
    context.fill();
  }

  function scallopTile(settings, canvasFactory) {
    const colors = activeColors(settings);
    const accents = colors.slice(1);
    const size = settings.scale;
    const radius = size / 2;
    const width = size * 2;
    const rowPeriod = leastCommonMultiple(2, Math.max(1, accents.length));
    const height = size / 2 * rowPeriod;
    const canvas = makeCanvas(width, height, canvasFactory);
    const context = canvas.getContext("2d");
    paintBackground(context, canvas, settings);
    context.lineWidth = clamp(settings.thickness, 2, Math.round(size * 0.3));
    context.lineCap = "round";

    for (let row = -1; row <= rowPeriod + 1; row += 1) {
      const baseline = row * size / 2 + size / 2;
      const offset = positiveModulo(row, 2) ? size / 2 : 0;
      for (let x = -size; x <= width + size; x += size) {
        context.beginPath();
        context.arc(x + offset, baseline, radius, Math.PI, Math.PI * 2);
        context.strokeStyle = accents[positiveModulo(row, accents.length)] || colors[1];
        context.stroke();
      }
    }
    return canvas;
  }

  function argyleTile(settings, canvasFactory) {
    const colors = activeColors(settings);
    const accents = colors.slice(1);
    const size = settings.scale;
    const period = Math.max(1, accents.length);
    const side = size * period;
    const canvas = makeCanvas(side, side, canvasFactory);
    const context = canvas.getContext("2d");
    paintBackground(context, canvas, settings);

    for (let row = -1; row <= period; row += 1) {
      for (let column = -1; column <= period; column += 1) {
        const centerX = column * size;
        const centerY = row * size;
        const color = accents[positiveModulo(column + row, accents.length)] || colors[1];
        drawPolygon(context, [
          [centerX, centerY - size * 0.48],
          [centerX + size * 0.48, centerY],
          [centerX, centerY + size * 0.48],
          [centerX - size * 0.48, centerY]
        ], color);
      }
    }

    context.lineWidth = clamp(settings.thickness * 0.28, 1, Math.round(size * 0.1));
    context.strokeStyle = colors[3] || colors[2] || colors[1];
    context.setLineDash([Math.max(2, size * 0.1), Math.max(2, size * 0.08)]);
    for (let offset = -side; offset <= side; offset += size) {
      context.beginPath();
      context.moveTo(offset, 0);
      context.lineTo(offset + side, side);
      context.stroke();
      context.beginPath();
      context.moveTo(offset + side, 0);
      context.lineTo(offset, side);
      context.stroke();
    }
    context.setLineDash([]);
    return canvas;
  }

  function seigaihaTile(settings, canvasFactory) {
    const colors = activeColors(settings);
    const accents = colors.slice(1);
    const size = settings.scale;
    const width = size * 2;
    const rowPeriod = leastCommonMultiple(2, Math.max(1, accents.length));
    const height = size / 2 * rowPeriod;
    const canvas = makeCanvas(width, height, canvasFactory);
    const context = canvas.getContext("2d");
    paintBackground(context, canvas, settings);
    context.lineWidth = clamp(settings.thickness * 0.4, 1, Math.round(size * 0.12));

    for (let row = -1; row <= rowPeriod + 1; row += 1) {
      const baseline = row * size / 2 + size / 2;
      const offset = positiveModulo(row, 2) ? size / 2 : 0;
      for (let x = -size; x <= width + size; x += size) {
        [0.5, 0.34, 0.18].forEach(function (ratio) {
          context.beginPath();
          context.arc(x + offset, baseline, size * ratio, Math.PI, Math.PI * 2);
          context.strokeStyle = accents[positiveModulo(row, accents.length)] || colors[1];
          context.stroke();
        });
      }
    }
    return canvas;
  }

  function kikkoTile(settings, canvasFactory) {
    const colors = activeColors(settings);
    const side = Math.max(8, Math.round(settings.scale / 4) * 2);
    const hexHeight = Math.max(14, Math.round(Math.sqrt(3) * side / 2) * 2);
    const columnWidth = side * 3 / 2;
    const width = side * 3;
    const height = hexHeight;
    const canvas = makeCanvas(width, height, canvasFactory);
    const context = canvas.getContext("2d");
    paintBackground(context, canvas, settings);
    const requestedWidth = clamp(settings.thickness * 0.32, 1, Math.max(2, Math.round(side * 0.48)));
    context.lineWidth = requestedWidth > 1 ? Math.max(2, Math.round(requestedWidth / 2) * 2) : 1;
    context.lineJoin = "miter";
    context.lineCap = "round";
    context.strokeStyle = colors[1] || colors[0];

    // Flat-top hex spacing follows the standard 3/2-side hex-grid geometry.
    const edges = new Map();
    for (let column = -2; column <= 3; column += 1) {
      const centerX = column * columnWidth;
      const offsetY = positiveModulo(column, 2) ? hexHeight / 2 : 0;
      for (let row = -2; row <= 2; row += 1) {
        const centerY = row * hexHeight + offsetY;
        const points = [
          [centerX + side, centerY],
          [centerX + side / 2, centerY + hexHeight / 2],
          [centerX - side / 2, centerY + hexHeight / 2],
          [centerX - side, centerY],
          [centerX - side / 2, centerY - hexHeight / 2],
          [centerX + side / 2, centerY - hexHeight / 2]
        ];
        points.forEach(function (start, index) {
          const end = points[(index + 1) % points.length];
          const first = start[0] < end[0] || (start[0] === end[0] && start[1] <= end[1]) ? start : end;
          const second = first === start ? end : start;
          const key = first.join(",") + ":" + second.join(",");
          edges.set(key, [first, second]);
        });
      }
    }

    const margin = context.lineWidth;
    context.beginPath();
    edges.forEach(function (edge) {
      const start = edge[0];
      const end = edge[1];
      if (Math.max(start[0], end[0]) < -margin || Math.min(start[0], end[0]) > width + margin) return;
      if (Math.max(start[1], end[1]) < -margin || Math.min(start[1], end[1]) > height + margin) return;
      context.moveTo(start[0], start[1]);
      context.lineTo(end[0], end[1]);
    });
    context.stroke();
    return canvas;
  }

  function shippoTile(settings, canvasFactory) {
    const colors = activeColors(settings);
    const size = settings.scale;
    const canvas = makeCanvas(size, size, canvasFactory);
    const context = canvas.getContext("2d");
    paintBackground(context, canvas, settings);
    context.lineWidth = clamp(settings.thickness * 0.36, 1, Math.round(size * 0.12));
    const centers = [[0, 0], [size, 0], [0, size], [size, size], [size / 2, size / 2]];
    context.strokeStyle = colors[1] || colors[0];
    centers.forEach(function (center) {
      context.beginPath();
      context.arc(center[0], center[1], size / 2, 0, Math.PI * 2);
      context.stroke();
    });
    return canvas;
  }

  function yagasuriTile(settings, canvasFactory) {
    const colors = activeColors(settings);
    const accents = colors.slice(1);
    const featherHeight = Math.max(24, Math.round(settings.scale / 2) * 2);
    const featherWidth = Math.max(10, Math.round(featherHeight / 6) * 2);
    const colorPeriod = Math.max(1, accents.length);
    const width = featherWidth * colorPeriod;
    const height = featherHeight * colorPeriod;
    const canvas = makeCanvas(width, height, canvasFactory);
    const context = canvas.getContext("2d");
    paintBackground(context, canvas, settings);

    const gap = clamp(Math.round(settings.thickness * 0.08), 1, Math.max(1, Math.round(featherWidth * 0.12)));
    const shoulder = Math.max(gap + 2, Math.round(featherWidth * 0.48));
    for (let row = -1; row <= colorPeriod; row += 1) {
      for (let column = 0; column < colorPeriod; column += 1) {
        const x = column * featherWidth;
        const y = row * featherHeight;
        drawPolygon(context, [
          [x + featherWidth / 2, y + gap],
          [x + featherWidth - gap, y + shoulder],
          [x + featherWidth - gap, y + featherHeight - shoulder],
          [x + featherWidth / 2, y + featherHeight - gap],
          [x + gap, y + featherHeight - shoulder],
          [x + gap, y + shoulder]
        ], accents[positiveModulo(row + column, colorPeriod)] || colors[1]);
      }
    }
    return canvas;
  }

  function confettiTile(settings, canvasFactory) {
    const colors = activeColors(settings);
    const accents = colors.slice(1);
    const side = clamp(settings.scale * 4, 128, 640);
    const canvas = makeCanvas(side, side, canvasFactory);
    const context = canvas.getContext("2d");
    const random = createRandom(settings.seed + ":confetti");
    const roughness = settings.irregularity / 100;
    const count = Math.round(8 + settings.density * 0.34);
    const baseLength = clamp(settings.thickness * 1.2, 4, settings.scale * 0.85);
    paintBackground(context, canvas, settings);

    for (let index = 0; index < count; index += 1) {
      const x = random() * side;
      const y = random() * side;
      const length = baseLength * (0.72 + random() * (0.2 + roughness * 0.48));
      const width = Math.max(2, length * (0.16 + random() * 0.16));
      const angle = random() * Math.PI * 2;
      const color = accents[index % accents.length] || colors[1];
      drawWrapped(context, x, y, side, side, length, function (drawContext, drawX, drawY) {
        drawContext.save();
        drawContext.translate(drawX, drawY);
        drawContext.rotate(angle);
        drawContext.fillStyle = color;
        drawContext.fillRect(-length / 2, -width / 2, length, width);
        drawContext.restore();
      });
    }
    return canvas;
  }

  function pixelCellSize(settings) {
    return clamp(Math.round(settings.scale / 4), 3, 32);
  }

  function pixelBlocksTile(settings, canvasFactory) {
    const colors = activeColors(settings);
    const cell = pixelCellSize(settings);
    const cells = 12;
    const canvas = makeCanvas(cell * cells, cell * cells, canvasFactory);
    const context = canvas.getContext("2d");
    const random = createRandom(settings.seed + ":pixel-blocks");
    paintBackground(context, canvas, settings);

    for (let y = 0; y < cells; y += 2) {
      for (let x = 0; x < cells; x += 2) {
        const color = colors[Math.floor(random() * colors.length)];
        context.fillStyle = color;
        context.fillRect(x * cell, y * cell, cell * 2, cell * 2);
        if (random() > 0.58) {
          context.fillStyle = colors[Math.floor(random() * colors.length)];
          context.fillRect((x + (random() > 0.5 ? 1 : 0)) * cell, (y + (random() > 0.5 ? 1 : 0)) * cell, cell, cell);
        }
      }
    }
    return canvas;
  }

  function pixelBrickTile(settings, canvasFactory) {
    const colors = activeColors(settings);
    const accents = colors.slice(1);
    const cell = pixelCellSize(settings);
    const brickWidth = cell * 4;
    const brickHeight = cell * 2;
    const brickColumns = Math.max(1, accents.length);
    const brickRows = leastCommonMultiple(2, brickColumns);
    const columns = brickColumns * 4;
    const rows = brickRows * 2;
    const gap = Math.max(1, Math.round(cell * 0.22));
    const canvas = makeCanvas(columns * cell, rows * cell, canvasFactory);
    const context = canvas.getContext("2d");
    paintBackground(context, canvas, settings);

    for (let row = 0; row < brickRows; row += 1) {
      const offset = row % 2 ? -brickWidth / 2 : 0;
      for (let brick = -1; brick <= brickColumns; brick += 1) {
        context.fillStyle = accents[positiveModulo(brick + row, accents.length)] || colors[1];
        context.fillRect(
          offset + brick * brickWidth + gap,
          row * brickHeight + gap,
          brickWidth - gap * 2,
          brickHeight - gap * 2
        );
      }
    }
    return canvas;
  }

  function pixelMazeTile(settings, canvasFactory) {
    const colors = activeColors(settings);
    const cell = pixelCellSize(settings);
    const motifCells = 8;
    const motifs = 4;
    const cells = motifCells * motifs;
    const canvas = makeCanvas(cells * cell, cells * cell, canvasFactory);
    const context = canvas.getContext("2d");
    const random = createRandom(settings.seed + ":pixel-maze");
    paintBackground(context, canvas, settings);

    context.fillStyle = colors[1] || colors[0];
    for (let tileY = 0; tileY < motifs; tileY += 1) {
      for (let tileX = 0; tileX < motifs; tileX += 1) {
        const reverse = random() > 0.5;
        for (let y = 0; y < motifCells; y += 1) {
          for (let x = 0; x < motifCells; x += 1) {
            const px = (x + 0.5) / motifCells;
            const py = (y + 0.5) / motifCells;
            const firstX = reverse ? 1 : 0;
            const secondX = reverse ? 0 : 1;
            const first = Math.hypot(px - firstX, py) - 0.5;
            const second = Math.hypot(px - secondX, py - 1) - 0.5;
            if (Math.min(Math.abs(first), Math.abs(second)) > 0.105) continue;
            context.fillRect(
              (tileX * motifCells + x) * cell,
              (tileY * motifCells + y) * cell,
              cell,
              cell
            );
          }
        }
      }
    }
    return canvas;
  }

  function drawPixelMatrix(context, matrix, cell, originX, originY, color) {
    context.fillStyle = color;
    matrix.forEach(function (row, y) {
      row.forEach(function (value, x) {
        if (value) context.fillRect(originX + x * cell, originY + y * cell, cell, cell);
      });
    });
  }

  function pixelSparkTile(settings, canvasFactory) {
    const colors = activeColors(settings);
    const accents = colors.slice(1);
    const cell = pixelCellSize(settings);
    const canvas = makeCanvas(cell * 14, cell * 14, canvasFactory);
    const context = canvas.getContext("2d");
    const star = [
      [0, 0, 0, 1, 0, 0, 0],
      [0, 1, 0, 1, 0, 1, 0],
      [0, 0, 1, 1, 1, 0, 0],
      [1, 1, 1, 1, 1, 1, 1],
      [0, 0, 1, 1, 1, 0, 0],
      [0, 1, 0, 1, 0, 1, 0],
      [0, 0, 0, 1, 0, 0, 0]
    ];
    const spark = [
      [0, 1, 0],
      [1, 1, 1],
      [0, 1, 0]
    ];
    paintBackground(context, canvas, settings);
    drawPixelMatrix(context, star, cell, cell * 3, cell * 3, accents[0] || colors[1]);
    drawPixelMatrix(context, spark, cell, 0, 0, accents[1] || accents[0] || colors[1]);
    drawPixelMatrix(context, spark, cell, cell * 11, cell * 11, accents[2] || accents[0] || colors[1]);
    return canvas;
  }

  function pixelDitherTile(settings, canvasFactory) {
    const colors = activeColors(settings);
    const cell = pixelCellSize(settings);
    const matrix = [
      [0, 8, 2, 10],
      [12, 4, 14, 6],
      [3, 11, 1, 9],
      [15, 7, 13, 5]
    ];
    const canvas = makeCanvas(cell * 4, cell * 4, canvasFactory);
    const context = canvas.getContext("2d");
    paintBackground(context, canvas, settings);

    for (let y = 0; y < 4; y += 1) {
      for (let x = 0; x < 4; x += 1) {
        const colorIndex = Math.min(colors.length - 1, Math.floor(matrix[y][x] * colors.length / 16));
        if (settings.transparent && colorIndex === 0) continue;
        context.fillStyle = colors[colorIndex];
        context.fillRect(x * cell, y * cell, cell, cell);
      }
    }
    return canvas;
  }

  function pixelCamouflageTile(settings, canvasFactory) {
    const colors = activeColors(settings);
    const cell = pixelCellSize(settings);
    const cells = 24;
    const canvas = makeCanvas(cell * cells, cell * cells, canvasFactory);
    const context = canvas.getContext("2d");
    const values = new Uint8Array(cells * cells);
    const coverages = camouflageCoverages(colors.length, settings.density);
    paintBackground(context, canvas, settings);

    colors.slice(1).forEach(function (_color, layerIndex) {
      const terms = createPeriodicTerms(settings.seed + ":pixel-camouflage:" + layerIndex, settings.density, settings.irregularity, layerIndex);
      const field = buildPeriodicField(cells, cells, terms);
      const threshold = fieldThreshold(field, coverages[layerIndex] || 0.2);
      field.forEach(function (value, index) {
        if (value >= threshold) values[index] = layerIndex + 1;
      });
    });

    for (let y = 0; y < cells; y += 1) {
      for (let x = 0; x < cells; x += 1) {
        context.fillStyle = colors[values[y * cells + x]];
        context.fillRect(x * cell, y * cell, cell, cell);
      }
    }
    return canvas;
  }

  function pixelScalesTile(settings, canvasFactory) {
    const colors = activeColors(settings);
    const accents = colors.slice(1);
    const cell = pixelCellSize(settings);
    const rowPeriod = leastCommonMultiple(2, Math.max(1, accents.length));
    const columns = 24;
    const rowStep = 7;
    const rows = rowPeriod * rowStep;
    const arcY = [6, 3, 2, 1, 1, 0, 0, 0, 1, 1, 2, 3, 6];
    const canvas = makeCanvas(cell * columns, cell * rows, canvasFactory);
    const context = canvas.getContext("2d");
    paintBackground(context, canvas, settings);

    for (let row = -1; row <= rowPeriod; row += 1) {
      const offsetX = positiveModulo(row, 2) ? 6 : 0;
      context.fillStyle = accents[positiveModulo(row, accents.length)] || colors[1];
      for (let startX = -12 + offsetX; startX < columns + 12; startX += 12) {
        arcY.forEach(function (offsetY, x) {
          const pixelX = positiveModulo(startX + x, columns);
          const pixelY = positiveModulo(row * rowStep + offsetY, rows);
          context.fillRect(pixelX * cell, pixelY * cell, cell, cell);
        });
      }
    }
    return canvas;
  }

  function pixelArgyleTile(settings, canvasFactory) {
    const colors = activeColors(settings);
    const cell = pixelCellSize(settings);
    const cells = 16;
    const canvas = makeCanvas(cell * cells, cell * cells, canvasFactory);
    const context = canvas.getContext("2d");
    paintBackground(context, canvas, settings);

    for (let y = 0; y < cells; y += 1) {
      for (let x = 0; x < cells; x += 1) {
        const distance = Math.abs(x - 7.5) + Math.abs(y - 7.5);
        if (distance <= 6) {
          context.fillStyle = colors[1];
          context.fillRect(x * cell, y * cell, cell, cell);
        }
        if (Math.abs(distance - 7) < 0.6 && colors.length > 2) {
          context.fillStyle = colors[2];
          context.fillRect(x * cell, y * cell, cell, cell);
        }
        if ((x + y === 7 || x + y === 23 || x - y === 8 || y - x === 8) && colors.length > 3) {
          context.fillStyle = colors[3];
          context.fillRect(x * cell, y * cell, cell, cell);
        }
      }
    }
    return canvas;
  }

  function pixelTrianglesTile(settings, canvasFactory) {
    const colors = activeColors(settings);
    const cell = pixelCellSize(settings);
    const motifCells = 4;
    const motifPeriod = leastCommonMultiple(2, colors.length);
    const cells = motifCells * motifPeriod;
    const canvas = makeCanvas(cell * cells, cell * cells, canvasFactory);
    const context = canvas.getContext("2d");
    paintBackground(context, canvas, settings);

    for (let y = 0; y < cells; y += 1) {
      for (let x = 0; x < cells; x += 1) {
        const motifX = Math.floor(x / motifCells);
        const motifY = Math.floor(y / motifCells);
        const localX = x % motifCells;
        const localY = y % motifCells;
        const reverse = positiveModulo(motifX + motifY, 2) === 1;
        const firstHalf = reverse ? localX + localY < motifCells : localX <= localY;
        const baseColor = positiveModulo(motifX + motifY * 2, colors.length);
        const colorIndex = firstHalf ? baseColor : positiveModulo(baseColor + 1, colors.length);
        context.fillStyle = colors[colorIndex];
        context.fillRect(x * cell, y * cell, cell, cell);
      }
    }
    return canvas;
  }

  function pixelZigzagTile(settings, canvasFactory) {
    const colors = activeColors(settings);
    const accents = colors.slice(1);
    const cell = pixelCellSize(settings);
    const columns = 8 * Math.max(1, accents.length);
    const rows = 8;
    const canvas = makeCanvas(cell * columns, cell * rows, canvasFactory);
    const context = canvas.getContext("2d");
    paintBackground(context, canvas, settings);

    for (let x = 0; x < columns; x += 1) {
      const phase = x % 8;
      const y = phase <= 4 ? phase : 8 - phase;
      context.fillStyle = accents[Math.floor(x / 8)] || colors[1];
      context.fillRect(x * cell, y * cell, cell, cell * 2);
    }
    return canvas;
  }

  function pixelWaveTile(settings, canvasFactory) {
    const colors = activeColors(settings);
    const accents = colors.slice(1);
    const cell = pixelCellSize(settings);
    const columns = 16;
    const rows = Math.max(8, accents.length * 4 + 4);
    const canvas = makeCanvas(cell * columns, cell * rows, canvasFactory);
    const context = canvas.getContext("2d");
    paintBackground(context, canvas, settings);

    for (let band = 0; band < accents.length; band += 1) {
      for (let x = 0; x < columns; x += 1) {
        const y = Math.round(2 + Math.sin(x / columns * Math.PI * 2) * 2) + band * 4;
        context.fillStyle = accents[band];
        context.fillRect(x * cell, y * cell, cell, cell * 2);
      }
    }
    return canvas;
  }

  function createPeriodicTerms(seed, density, irregularity, layerIndex) {
    const random = createRandom(seed);
    const roughness = clamp(irregularity, 0, 100) / 100;
    const termCount = Math.round(8 + clamp(density, 10, 100) * 0.1);
    const terms = [];

    for (let index = 0; index < termCount; index += 1) {
      const band = index < 4 ? 0 : index < 9 ? 1 : 2;
      const maximum = band === 0 ? 2 + layerIndex : band === 1 ? 4 + layerIndex : 7 + Math.round(roughness * 3) + layerIndex;
      let frequencyX = 1 + Math.floor(random() * maximum);
      let frequencyY = 1 + Math.floor(random() * maximum);
      if (random() < 0.22) frequencyX = 0;
      if (random() < 0.22) frequencyY = 0;
      if (frequencyX === 0 && frequencyY === 0) frequencyX = 1;
      if (random() < 0.5) frequencyX *= -1;
      if (random() < 0.5) frequencyY *= -1;

      const bandWeight = band === 0 ? 1 : band === 1 ? 0.34 + roughness * 0.18 : 0.08 + roughness * 0.22;
      terms.push({
        frequencyX: frequencyX,
        frequencyY: frequencyY,
        phase: random() * Math.PI * 2,
        weight: bandWeight * (0.72 + random() * 0.56)
      });
    }
    return terms;
  }

  function samplePeriodicTerms(u, v, terms) {
    let value = 0;
    let totalWeight = 0;
    terms.forEach(function (term) {
      value += Math.cos(Math.PI * 2 * (term.frequencyX * u + term.frequencyY * v) + term.phase) * term.weight;
      totalWeight += term.weight;
    });
    return totalWeight ? value / totalWeight : 0;
  }

  function buildPeriodicField(width, height, terms) {
    const field = new Float32Array(width * height);
    let totalWeight = 0;

    terms.forEach(function (term) {
      const step = Math.PI * 2 * term.frequencyX / width;
      const stepCosine = Math.cos(step);
      const stepSine = Math.sin(step);
      totalWeight += term.weight;

      for (let y = 0; y < height; y += 1) {
        const rowAngle = Math.PI * 2 * term.frequencyY * y / height + term.phase;
        let cosine = Math.cos(rowAngle);
        let sine = Math.sin(rowAngle);
        let offset = y * width;

        for (let x = 0; x < width; x += 1) {
          field[offset + x] += cosine * term.weight;
          const nextCosine = cosine * stepCosine - sine * stepSine;
          sine = sine * stepCosine + cosine * stepSine;
          cosine = nextCosine;
        }
      }
    });

    if (totalWeight) {
      for (let index = 0; index < field.length; index += 1) field[index] /= totalWeight;
    }
    return field;
  }

  function fieldThreshold(field, coverage) {
    const bins = new Uint32Array(512);
    field.forEach(function (value) {
      const bin = clamp(Math.floor((value + 1) * 0.5 * bins.length), 0, bins.length - 1);
      bins[bin] += 1;
    });

    const target = Math.round(field.length * (1 - coverage));
    let cumulative = 0;
    for (let index = 0; index < bins.length; index += 1) {
      cumulative += bins[index];
      if (cumulative >= target) return index / bins.length * 2 - 1;
    }
    return 1;
  }

  function camouflageCoverages(colorCount, density) {
    const shift = (clamp(density, 10, 100) - 55) * 0.0012;
    if (colorCount === 2) return [clamp(0.52 + shift, 0.4, 0.64)];
    if (colorCount === 3) return [clamp(0.48 + shift, 0.38, 0.58), clamp(0.27 + shift * 0.45, 0.2, 0.35)];
    return [
      clamp(0.48 + shift, 0.38, 0.58),
      clamp(0.3 + shift * 0.45, 0.22, 0.38),
      clamp(0.17 + shift * 0.25, 0.12, 0.24)
    ];
  }

  function camouflageTile(settings, canvasFactory) {
    const colors = activeColors(settings);
    const tileSize = clamp(settings.scale * 8, 256, 720);
    const canvas = makeCanvas(tileSize, tileSize, canvasFactory);
    const context = canvas.getContext("2d");
    const image = context.createImageData(tileSize, tileSize);
    const parsed = colors.map(hexToRgb);
    const coverages = camouflageCoverages(colors.length, settings.density);

    for (let pixel = 0; pixel < tileSize * tileSize; pixel += 1) {
      const offset = pixel * 4;
      image.data[offset] = parsed[0].r;
      image.data[offset + 1] = parsed[0].g;
      image.data[offset + 2] = parsed[0].b;
      image.data[offset + 3] = settings.transparent ? 0 : 255;
    }

    colors.slice(1).forEach(function (color, layerIndex) {
      const terms = createPeriodicTerms(settings.seed + ":camouflage:" + layerIndex, settings.density, settings.irregularity, layerIndex);
      const field = buildPeriodicField(tileSize, tileSize, terms);
      const threshold = fieldThreshold(field, coverages[layerIndex] || 0.2);
      const rgb = parsed[layerIndex + 1];

      for (let pixel = 0; pixel < field.length; pixel += 1) {
        if (field[pixel] < threshold) continue;
        const offset = pixel * 4;
        image.data[offset] = rgb.r;
        image.data[offset + 1] = rgb.g;
        image.data[offset + 2] = rgb.b;
        image.data[offset + 3] = 255;
      }
    });

    context.putImageData(image, 0, 0);
    return canvas;
  }

  function createTile(input, canvasFactory) {
    const settings = normalizeSettings(input);
    switch (settings.type) {
      case "stripe-horizontal": return stripeTile(settings, canvasFactory, "horizontal");
      case "stripe-vertical": return stripeTile(settings, canvasFactory, "vertical");
      case "stripe-diagonal": return diagonalStripeTile(settings, canvasFactory);
      case "diagonal-grid": return diagonalGridTile(settings, canvasFactory);
      case "herringbone": return herringboneTile(settings, canvasFactory);
      case "dots": return motifTile(settings, canvasFactory, "circle");
      case "dots-square": return motifTile(settings, canvasFactory, "square");
      case "star": return motifTile(settings, canvasFactory, "star");
      case "heart": return motifTile(settings, canvasFactory, "heart");
      case "plus": return motifTile(settings, canvasFactory, "plus");
      case "checker": return checkerTile(settings, canvasFactory);
      case "gingham": return ginghamTile(settings, canvasFactory);
      case "tartan": return tartanTile(settings, canvasFactory);
      case "houndstooth": return houndstoothTile(settings, canvasFactory);
      case "grid": return gridTile(settings, canvasFactory);
      case "triangles": return triangleTile(settings, canvasFactory);
      case "chevron": return chevronTile(settings, canvasFactory);
      case "waves": return waveTile(settings, canvasFactory);
      case "scales": return scallopTile(settings, canvasFactory);
      case "argyle": return argyleTile(settings, canvasFactory);
      case "seigaiha": return seigaihaTile(settings, canvasFactory);
      case "kikko": return kikkoTile(settings, canvasFactory);
      case "shippo": return shippoTile(settings, canvasFactory);
      case "yagasuri": return yagasuriTile(settings, canvasFactory);
      case "pixel-blocks": return pixelBlocksTile(settings, canvasFactory);
      case "pixel-brick": return pixelBrickTile(settings, canvasFactory);
      case "pixel-maze": return pixelMazeTile(settings, canvasFactory);
      case "pixel-spark": return pixelSparkTile(settings, canvasFactory);
      case "pixel-dither": return pixelDitherTile(settings, canvasFactory);
      case "pixel-camouflage": return pixelCamouflageTile(settings, canvasFactory);
      case "pixel-scales": return pixelScalesTile(settings, canvasFactory);
      case "pixel-argyle": return pixelArgyleTile(settings, canvasFactory);
      case "pixel-triangles": return pixelTrianglesTile(settings, canvasFactory);
      case "pixel-zigzag": return pixelZigzagTile(settings, canvasFactory);
      case "pixel-wave": return pixelWaveTile(settings, canvasFactory);
      case "camouflage": return camouflageTile(settings, canvasFactory);
      case "confetti": return confettiTile(settings, canvasFactory);
      default: return diagonalStripeTile(settings, canvasFactory);
    }
  }

  function scaleTile(source, multiplier, canvasFactory) {
    if (!source || !source.width || !source.height) throw new Error("タイル画像がありません。");
    const requested = safeInteger(multiplier, 1, 1, 4);
    const factor = requested >= 4 ? 4 : requested >= 2 ? 2 : 1;
    const canvas = makeCanvas(source.width * factor, source.height * factor, canvasFactory);
    const context = canvas.getContext("2d");
    context.imageSmoothingEnabled = false;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(source, 0, 0, canvas.width, canvas.height);
    return canvas;
  }

  function render(canvas, input, dimensions) {
    const settings = normalizeSettings(input);
    const width = dimensions && dimensions.width ? dimensions.width : settings.width;
    const height = dimensions && dimensions.height ? dimensions.height : settings.height;
    canvas.width = Math.max(1, Math.round(width));
    canvas.height = Math.max(1, Math.round(height));
    const context = canvas.getContext("2d");
    context.imageSmoothingEnabled = false;
    context.clearRect(0, 0, canvas.width, canvas.height);
    const tile = createTile(settings);
    const pattern = context.createPattern(tile, "repeat");
    if (!pattern) throw new Error("パターンを生成できませんでした。");
    context.fillStyle = pattern;
    context.fillRect(0, 0, canvas.width, canvas.height);
    return { tile: tile, settings: settings };
  }

  function hexToRgb(hex) {
    const normalized = normalizeHex(hex, "#000000").slice(1);
    return {
      r: Number.parseInt(normalized.slice(0, 2), 16),
      g: Number.parseInt(normalized.slice(2, 4), 16),
      b: Number.parseInt(normalized.slice(4, 6), 16)
    };
  }

  return Object.freeze({
    CATEGORIES: CATEGORIES,
    TYPES: TYPES,
    DEFAULTS: DEFAULTS,
    normalizeSettings: normalizeSettings,
    hashString: hashString,
    createRandom: createRandom,
    createPeriodicTerms: createPeriodicTerms,
    samplePeriodicTerms: samplePeriodicTerms,
    leastCommonMultiple: leastCommonMultiple,
    wrapPositions: wrapPositions,
    angleRatio: angleRatio,
    createTile: createTile,
    scaleTile: scaleTile,
    render: render
  });
});
