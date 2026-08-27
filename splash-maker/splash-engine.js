(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else if (root) root.SplashEngine = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const SIZE_PRESETS = Object.freeze({
    wide: { width: 1200, height: 675, label: "横長 16:9" },
    square: { width: 1000, height: 1000, label: "正方形" },
    portrait: { width: 1000, height: 1250, label: "縦長 4:5" },
    story: { width: 900, height: 1600, label: "ストーリー 9:16" },
  });

  const PRESETS = Object.freeze({
    ink: { label: "インク爆発", style: "ink", body: 65, spikes: 18, roughness: 76, droplets: 40, reach: 78 },
    energy: { label: "勢いのある飛沫", style: "burst", body: 54, spikes: 22, roughness: 84, droplets: 46, reach: 90 },
    bubble: { label: "バブル", style: "bubble", body: 72, spikes: 8, roughness: 30, droplets: 38, reach: 58 },
    circles: { label: "丸スタンプ", style: "circles", body: 68, spikes: 6, roughness: 24, droplets: 48, reach: 62 },
    spray: { label: "スプレー", style: "spray", body: 46, spikes: 12, roughness: 64, droplets: 60, reach: 92 },
    soft: { label: "インクだまり", style: "pool", body: 82, spikes: 7, roughness: 42, droplets: 18, reach: 42 },
    balanced: { label: "バランス", style: "ink", body: 64, spikes: 16, roughness: 68, droplets: 34, reach: 74 },
  });

  const DEFAULTS = Object.freeze({
    seed: 284731,
    size: "wide",
    preset: "ink",
    colors: ["#62F23D", "#F52A8A", "#FFD43B"],
    colorCount: 2,
    background: "transparent",
    backgroundColor: "#FFFFFF",
    body: PRESETS.ink.body,
    spikes: PRESETS.ink.spikes,
    roughness: PRESETS.ink.roughness,
    droplets: PRESETS.ink.droplets,
    reach: PRESETS.ink.reach,
  });

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, Number(value) || 0));
  }

  function cleanHex(value, fallback) {
    const text = String(value || "").trim();
    if (/^#[0-9a-f]{6}$/i.test(text)) return text.toUpperCase();
    if (/^#[0-9a-f]{3}$/i.test(text)) {
      return `#${text[1]}${text[1]}${text[2]}${text[2]}${text[3]}${text[3]}`.toUpperCase();
    }
    return fallback;
  }

  function normalizeOptions(input) {
    const source = input && typeof input === "object" ? input : {};
    const size = SIZE_PRESETS[source.size] ? source.size : DEFAULTS.size;
    const preset = PRESETS[source.preset] ? source.preset : DEFAULTS.preset;
    const presetValues = PRESETS[preset];
    const incomingColors = Array.isArray(source.colors) ? source.colors : DEFAULTS.colors;
    const colors = DEFAULTS.colors.map((fallback, index) => cleanHex(incomingColors[index], fallback));
    const background = ["transparent", "white", "custom"].includes(source.background)
      ? source.background
      : DEFAULTS.background;

    return {
      seed: Math.round(clamp(source.seed ?? DEFAULTS.seed, 1, 2147483646)),
      size,
      preset,
      colors,
      colorCount: Math.round(clamp(source.colorCount ?? DEFAULTS.colorCount, 1, 3)),
      background,
      backgroundColor: cleanHex(source.backgroundColor, DEFAULTS.backgroundColor),
      body: clamp(source.body ?? presetValues.body, 35, 88),
      spikes: Math.round(clamp(source.spikes ?? presetValues.spikes, 4, 30)),
      roughness: clamp(source.roughness ?? presetValues.roughness, 0, 100),
      droplets: Math.round(clamp(source.droplets ?? presetValues.droplets, 0, 60)),
      reach: clamp(source.reach ?? presetValues.reach, 10, 100),
    };
  }

  function dimensionsFor(size) {
    return SIZE_PRESETS[size] || SIZE_PRESETS[DEFAULTS.size];
  }

  function hashSeed(text) {
    let hash = 2166136261;
    const value = String(text);
    for (let index = 0; index < value.length; index += 1) {
      hash ^= value.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
  }

  function seededRandom(seed) {
    let value = hashSeed(seed);
    return function random() {
      value += 0x6d2b79f5;
      let result = value;
      result = Math.imul(result ^ (result >>> 15), result | 1);
      result ^= result + Math.imul(result ^ (result >>> 7), result | 61);
      return ((result ^ (result >>> 14)) >>> 0) / 4294967296;
    };
  }

  function circularDistance(first, second) {
    const full = Math.PI * 2;
    const difference = Math.abs(first - second) % full;
    return Math.min(difference, full - difference);
  }

  function createContour(options, random) {
    const pointCount = 112;
    const phases = Array.from({ length: 5 }, () => random() * Math.PI * 2);
    const spikes = [];
    const contourSpikeCount = Math.max(6, Math.round(options.spikes * 0.36));
    for (let index = 0; index < contourSpikeCount; index += 1) {
      spikes.push({
        angle: random() * Math.PI * 2,
        amplitude: 0.06 + (0.07 + random() * 0.16) * (options.reach / 100),
        width: 0.14 + random() * (0.3 - options.roughness * 0.0002),
      });
    }

    const dents = Array.from({ length: Math.max(5, Math.round(contourSpikeCount * 0.68)) }, () => ({
      angle: random() * Math.PI * 2,
      amplitude: 0.03 + random() * 0.075 * (options.roughness / 100),
      width: 0.14 + random() * 0.2,
    }));

    const points = [];
    for (let index = 0; index < pointCount; index += 1) {
      const angle = (index / pointCount) * Math.PI * 2;
      const noise =
        Math.sin(angle * 2 + phases[0]) * 0.45 +
        Math.sin(angle * 3 + phases[1]) * 0.27 +
        Math.sin(angle * 5 + phases[2]) * 0.16 +
        Math.sin(angle * 7 + phases[3]) * 0.08 +
        Math.sin(angle * 11 + phases[4]) * 0.04;
      let radius = 0.98 + noise * (0.1 + options.roughness * 0.00175);

      spikes.forEach((spike) => {
        const distance = circularDistance(angle, spike.angle);
        radius += spike.amplitude * Math.exp(-Math.pow(distance / spike.width, 4));
      });
      dents.forEach((dent) => {
        const distance = circularDistance(angle, dent.angle);
        radius -= dent.amplitude * Math.exp(-Math.pow(distance / dent.width, 2));
      });

      points.push({
        angle,
        radius: clamp(radius, 0.64, 1.92),
      });
    }
    return points;
  }

  function bodyMetrics(contour, dimensions, options) {
    const { width, height } = dimensions;
    const bodyRatio = (options.body - 35) / (88 - 35);
    const minimum = Math.min(width, height);
    // A convincing splash starts with a low, wide pool.  Keeping the body
    // flatter also leaves room for long vertical tendrils without turning the
    // whole mark into a radial star.
    const targetWidth = Math.min(
      width * (0.55 + bodyRatio * 0.14),
      minimum * (1.04 + bodyRatio * 0.3),
    );
    const targetHeight = Math.min(
      height * (0.36 + bodyRatio * 0.12),
      targetWidth * (0.54 + bodyRatio * 0.06),
    );
    const maximumX = Math.max(...contour.map((entry) => Math.abs(Math.cos(entry.angle) * entry.radius)), 1);
    const maximumY = Math.max(...contour.map((entry) => Math.abs(Math.sin(entry.angle) * entry.radius)), 1);
    const largestLayer = options.colorCount > 1 ? 1.025 : 1;
    return {
      centerX: width * 0.5,
      centerY: height * 0.51,
      radiusX: targetWidth / (maximumX * 2 * largestLayer),
      radiusY: targetHeight / (maximumY * 2 * largestLayer),
    };
  }

  function pointList(contour, dimensions, layer, metrics) {
    const { width, height } = dimensions;
    const radiusX = metrics.radiusX;
    const radiusY = metrics.radiusY;
    const centerX = width * (0.5 + layer.offsetX);
    const centerY = height * (0.51 + layer.offsetY);

    return contour.map((entry, index) => {
      const wobble =
        1 +
        Math.sin(entry.angle * 4 + layer.phase) * layer.deform +
        Math.sin(entry.angle * 9 + layer.phase2) * layer.deform * 0.44;
      const radius = entry.radius * layer.scale * wobble;
      const x = centerX + Math.cos(entry.angle) * radiusX * radius;
      const y = centerY + Math.sin(entry.angle) * radiusY * radius;
      return {
        x,
        y,
        index,
      };
    });
  }

  function fixed(number) {
    return Number(number.toFixed(2));
  }

  function closedCurve(points, tension) {
    if (!Array.isArray(points) || points.length < 3) return "";
    const strength = clamp(tension, 0, 1);
    const count = points.length;
    const commands = [`M ${fixed(points[0].x)} ${fixed(points[0].y)}`];
    for (let index = 0; index < count; index += 1) {
      const previous = points[(index - 1 + count) % count];
      const current = points[index];
      const next = points[(index + 1) % count];
      const after = points[(index + 2) % count];
      const control1 = {
        x: current.x + ((next.x - previous.x) / 6) * strength,
        y: current.y + ((next.y - previous.y) / 6) * strength,
      };
      const control2 = {
        x: next.x - ((after.x - current.x) / 6) * strength,
        y: next.y - ((after.y - current.y) / 6) * strength,
      };
      commands.push(
        `C ${fixed(control1.x)} ${fixed(control1.y)} ${fixed(control2.x)} ${fixed(control2.y)} ${fixed(next.x)} ${fixed(next.y)}`,
      );
    }
    commands.push("Z");
    return commands.join(" ");
  }

  function colorForDrop(options, random) {
    if (options.colorCount === 1) return options.colors[0];
    const chance = random();
    if (options.colorCount === 2) return chance < 0.58 ? options.colors[0] : options.colors[1];
    if (chance < 0.5) return options.colors[0];
    if (chance < 0.82) return options.colors[1];
    return options.colors[2];
  }

  function teardropPath(x, y, angle, length, width) {
    const directionX = Math.cos(angle);
    const directionY = Math.sin(angle);
    const normalX = -directionY;
    const normalY = directionX;
    const point = (along, across) => ({
      x: x + directionX * along + normalX * across,
      y: y + directionY * along + normalY * across,
    });
    const tip = point(length, 0);
    const left = point(-length * 0.12, width);
    const back = point(-length * 0.72, 0);
    const right = point(-length * 0.12, -width);
    const leftControl = point(length * 0.38, width * 0.58);
    const leftBackControl = point(-length * 0.58, width * 0.8);
    const rightBackControl = point(-length * 0.58, -width * 0.8);
    const rightControl = point(length * 0.38, -width * 0.58);
    return [
      `M ${fixed(tip.x)} ${fixed(tip.y)}`,
      `C ${fixed(leftControl.x)} ${fixed(leftControl.y)} ${fixed(left.x)} ${fixed(left.y)} ${fixed(back.x)} ${fixed(back.y)}`,
      `C ${fixed(rightBackControl.x)} ${fixed(rightBackControl.y)} ${fixed(right.x)} ${fixed(right.y)} ${fixed(tip.x)} ${fixed(tip.y)}`,
      "Z",
    ].join(" ");
  }

  function radialBodyDistance(radiusX, radiusY, angle) {
    const directionX = Math.cos(angle);
    const directionY = Math.sin(angle);
    return 1 / Math.sqrt(
      Math.pow(directionX / radiusX, 2) +
      Math.pow(directionY / radiusY, 2),
    );
  }

  function createDroplets(options, dimensions, random, radiusX, radiusY, rays) {
    const { width, height } = dimensions;
    const minimum = Math.min(width, height);
    const centerX = width * 0.5;
    const centerY = height * 0.51;
    const elements = [];

    for (let index = 0; index < options.droplets; index += 1) {
      const followsRay = rays.length > 0 && random() < 0.62;
      const sourceAngle = followsRay ? rays[Math.floor(random() * rays.length)].angle : random() * Math.PI * 2;
      const angleSpread = followsRay ? 0.1 + random() * 0.42 : 0;
      const angle = sourceAngle + (random() - 0.5) * angleSpread;
      const distanceRoll = random();
      const reachScale = 0.72 + options.reach * 0.005;
      const extraDistance = minimum * reachScale * (
        distanceRoll < 0.55
          ? 0.03 + random() * 0.09
          : distanceRoll < 0.85
            ? 0.12 + random() * 0.12
            : 0.24 + random() * 0.14
      );
      const bodyDistance = radialBodyDistance(radiusX, radiusY, angle);
      let x = centerX + Math.cos(angle) * (bodyDistance + extraDistance);
      let y = centerY + Math.sin(angle) * (bodyDistance + extraDistance);
      const sizeRoll = random();
      const longFraction = sizeRoll < 0.55
        ? 0.004 + random() * 0.01
        : sizeRoll < 0.83
          ? 0.014 + random() * 0.014
          : sizeRoll < 0.95
            ? 0.028 + random() * 0.022
            : 0.05 + random() * 0.04;
      const aspect = sizeRoll < 0.55
        ? 1 + random() * 0.6
        : sizeRoll < 0.83
          ? 1.1 + random() * 1.1
          : sizeRoll < 0.95
            ? 1.5 + random() * 1.7
            : 2.2 + random() * 2.3;
      const radiusLong = minimum * longFraction * 0.5;
      const radiusShort = radiusLong / aspect;
      const elongated = aspect > 1.6;
      const safeInset = Math.max(12, minimum * 0.035);
      x = clamp(x, safeInset + radiusLong, width - safeInset - radiusLong);
      y = clamp(y, safeInset + radiusLong, height - safeInset - radiusLong);
      const rotation = fixed((angle * 180) / Math.PI + (random() - 0.5) * 24);
      const color = colorForDrop(options, random);
      if (elongated && random() < 0.64) {
        elements.push(`<path data-drop="${index + 1}" d="${teardropPath(x, y, angle, radiusLong, radiusShort)}" fill="${color}"/>`);
      } else {
        elements.push(
          `<ellipse data-drop="${index + 1}" cx="${fixed(x)}" cy="${fixed(y)}" rx="${fixed(radiusLong)}" ry="${fixed(radiusShort)}" fill="${color}" transform="rotate(${rotation} ${fixed(x)} ${fixed(y)})"/>`,
        );
      }
    }
    return elements;
  }

  function createSatelliteSplashes(options, dimensions, random, radiusX, radiusY, rays) {
    const { width, height } = dimensions;
    const minimum = Math.min(width, height);
    const centerX = width * 0.5;
    const centerY = height * 0.51;
    const safeInset = Math.max(12, minimum * 0.035);
    const count = Math.round(clamp(5 + options.spikes * 0.16 + options.droplets * 0.04, 7, 11));
    const elements = [];
    for (let index = 0; index < count; index += 1) {
      const followsRay = rays.length > 0 && random() < 0.76;
      const sourceAngle = followsRay ? rays[Math.floor(random() * rays.length)].angle : random() * Math.PI * 2;
      const angle = sourceAngle + (random() - 0.5) * (followsRay ? 0.46 : 0.8);
      const bodyDistance = radialBodyDistance(radiusX, radiusY, angle);
      const outward = minimum * (0.08 + random() * 0.2) * (0.76 + options.reach * 0.0042);
      const length = minimum * (0.032 + random() * 0.058);
      const halfWidth = length / (2.4 + random() * 3.1);
      let x = centerX + Math.cos(angle) * (bodyDistance + outward);
      let y = centerY + Math.sin(angle) * (bodyDistance + outward);
      x = clamp(x, safeInset + length, width - safeInset - length);
      y = clamp(y, safeInset + length, height - safeInset - length);
      const color = colorForDrop(options, random);
      if (random() < 0.78) {
        elements.push(
          `<path data-satellite="${index + 1}" d="${teardropPath(x, y, angle, length, halfWidth)}" fill="${color}"/>`,
        );
      } else {
        const rotation = fixed((angle * 180) / Math.PI + (random() - 0.5) * 18);
        elements.push(
          `<ellipse data-satellite="${index + 1}" cx="${fixed(x)}" cy="${fixed(y)}" rx="${fixed(length)}" ry="${fixed(halfWidth)}" fill="${color}" transform="rotate(${rotation} ${fixed(x)} ${fixed(y)})"/>`,
        );
      }
    }
    return elements;
  }

  function createRaySkeletons(options, dimensions, random, metrics) {
    const { width, height } = dimensions;
    const minimum = Math.min(width, height);
    const centerX = metrics.centerX;
    const centerY = metrics.centerY;
    const count = Math.round(clamp(6 + options.spikes * 0.1 + options.reach * 0.02, 8, 11));
    const heroCount = Math.round(clamp(2 + options.reach * 0.025, 3, 5));
    const clusterCount = options.reach >= 65 || random() < 0.52 ? 4 : 3;
    const baseAngle = random() * Math.PI * 2;
    const clusterCenters = Array.from({ length: clusterCount }, (_, index) =>
      baseAngle + (index / clusterCount) * Math.PI * 2 + (random() - 0.5) * 0.32,
    );
    const rays = [];
    for (let index = 0; index < count; index += 1) {
      const clustered = random() < 0.7;
      const cluster = clusterCenters[index % clusterCenters.length];
      const clusteredNoise = (random() + random() + random() - 1.5) * (0.35 + random() * 0.28);
      const angle = clustered ? cluster + clusteredNoise : random() * Math.PI * 2;
      const directionX = Math.cos(angle);
      const directionY = Math.sin(angle);
      const bodyDistance = radialBodyDistance(metrics.radiusX, metrics.radiusY, angle);
      const startDistance = bodyDistance * (0.82 + random() * 0.12);
      const isHero = index < heroCount;
      const lengthFactor = isHero
        ? 1.55 + random() * (0.18 + options.reach * 0.0035)
        : 1.22 + random() * (0.18 + options.reach * 0.0018);
      const extraLength = minimum * (isHero
        ? 0.16 + options.reach * 0.002
        : 0.045 + options.reach * 0.00055) * (0.82 + random() * 0.36);
      const desiredEnd = Math.max(bodyDistance * lengthFactor, startDistance + extraLength);
      const margin = Math.max(12, minimum * 0.045);
      const horizontalLimit = directionX > 0
        ? (width - margin - centerX) / Math.max(directionX, 0.0001)
        : (centerX - margin) / Math.max(-directionX, 0.0001);
      const verticalLimit = directionY > 0
        ? (height - margin - centerY) / Math.max(directionY, 0.0001)
        : (centerY - margin) / Math.max(-directionY, 0.0001);
      const endDistance = Math.min(desiredEnd, horizontalLimit, verticalLimit);
      if (endDistance <= startDistance + minimum * 0.055) continue;
      rays.push({
        angle,
        startDistance,
        endDistance,
        width: minimum * (isHero ? 0.03 + random() * 0.016 : 0.017 + random() * 0.015),
        bend: (random() - 0.5) * 2 * (endDistance - startDistance) * (0.08 + random() * 0.14),
        rounded: random() < 0.96,
        membership: options.colorCount < 2 || isHero ? "shared" : random() < 0.7 ? "shared" : random() < 0.58 ? "back" : "front",
        frontLengthScale: 0.82 + random() * 0.14,
        frontWidthScale: 0.72 + random() * 0.16,
      });
    }
    return rays;
  }

  function rayPath(ray, metrics, widthScale, lengthScale, offsetAcross) {
    const directionX = Math.cos(ray.angle);
    const directionY = Math.sin(ray.angle);
    const normalX = -directionY;
    const normalY = directionX;
    const centerX = metrics.centerX + normalX * offsetAcross;
    const centerY = metrics.centerY + normalY * offsetAcross;
    const startDistance = ray.startDistance;
    const endDistance = startDistance + (ray.endDistance - startDistance) * lengthScale;
    const middleDistance = startDistance + (endDistance - startDistance) * 0.58;
    const width = ray.width * widthScale;
    const point = (distance, across) => ({
      x: centerX + directionX * distance + normalX * across,
      y: centerY + directionY * distance + normalY * across,
    });
    const baseLeft = point(startDistance, width);
    const baseRight = point(startDistance, -width);
    const middleLeft = point(middleDistance, width * 0.48 + ray.bend);
    const middleRight = point(middleDistance, -width * 0.48 + ray.bend);
    const tip = point(endDistance, ray.bend * 0.32);
    const inner = point(startDistance - width * 0.55, 0);
    if (ray.rounded) {
      // Liquid tongues should narrow as they travel.  The previous almost
      // constant-width cap looked like a rounded bar rather than thrown ink.
      const tipWidth = width * 0.24;
      const tipLeft = point(endDistance - tipWidth * 0.4, tipWidth + ray.bend * 0.32);
      const tipRight = point(endDistance - tipWidth * 0.4, -tipWidth + ray.bend * 0.32);
      const tipUpperControl = point(endDistance + tipWidth * 0.12, tipWidth * 0.48 + ray.bend * 0.32);
      const tipLowerControl = point(endDistance + tipWidth * 0.12, -tipWidth * 0.48 + ray.bend * 0.32);
      const shoulderLeft = point(startDistance + (middleDistance - startDistance) * 0.34, width * 0.98);
      const shoulderRight = point(startDistance + (middleDistance - startDistance) * 0.34, -width * 0.98);
      return [
        `M ${fixed(baseLeft.x)} ${fixed(baseLeft.y)}`,
        `C ${fixed(shoulderLeft.x)} ${fixed(shoulderLeft.y)} ${fixed(middleLeft.x)} ${fixed(middleLeft.y)} ${fixed(tipLeft.x)} ${fixed(tipLeft.y)}`,
        `C ${fixed(tipUpperControl.x)} ${fixed(tipUpperControl.y)} ${fixed(tip.x)} ${fixed(tip.y)} ${fixed(tip.x)} ${fixed(tip.y)}`,
        `C ${fixed(tip.x)} ${fixed(tip.y)} ${fixed(tipLowerControl.x)} ${fixed(tipLowerControl.y)} ${fixed(tipRight.x)} ${fixed(tipRight.y)}`,
        `C ${fixed(middleRight.x)} ${fixed(middleRight.y)} ${fixed(shoulderRight.x)} ${fixed(shoulderRight.y)} ${fixed(baseRight.x)} ${fixed(baseRight.y)}`,
        `Q ${fixed(inner.x)} ${fixed(inner.y)} ${fixed(baseLeft.x)} ${fixed(baseLeft.y)}`,
        "Z",
      ].join(" ");
    }
    return [
      `M ${fixed(baseLeft.x)} ${fixed(baseLeft.y)}`,
      `C ${fixed(middleLeft.x)} ${fixed(middleLeft.y)} ${fixed(tip.x)} ${fixed(tip.y)} ${fixed(tip.x)} ${fixed(tip.y)}`,
      `C ${fixed(tip.x)} ${fixed(tip.y)} ${fixed(middleRight.x)} ${fixed(middleRight.y)} ${fixed(baseRight.x)} ${fixed(baseRight.y)}`,
      `Q ${fixed(inner.x)} ${fixed(inner.y)} ${fixed(baseLeft.x)} ${fixed(baseLeft.y)}`,
      "Z",
    ].join(" ");
  }

  function rayMarkup(rays, layers, metrics) {
    return layers.map((layer, layerIndex) => {
      const isBack = layerIndex === 0 && layers.length > 1;
      const offsetAcross = isBack ? -2 : 2;
      const paths = rays.filter((ray) => {
        if (layers.length === 1) return true;
        return isBack ? ray.membership !== "front" : ray.membership !== "back";
      }).map((ray, index) => {
        const layerSpecific = ray.membership !== "shared";
        const widthScale = layers.length === 1 || layerSpecific ? 1 : isBack ? 1 : ray.frontWidthScale;
        const lengthScale = layers.length === 1 || layerSpecific ? 1 : isBack ? 1 : ray.frontLengthScale;
        return `<path data-ray="${index + 1}" d="${rayPath(ray, metrics, widthScale, lengthScale, offsetAcross)}" fill="${layer.color}"/>`;
      }).join("\n      ");
      return `<g data-ray-layer="${layerIndex + 1}">\n      ${paths}\n    </g>`;
    });
  }

  function createAccentPatches(options, dimensions, random, radiusX, radiusY) {
    if (options.colorCount < 3) return [];
    const { width, height } = dimensions;
    const centerX = width * 0.5;
    const centerY = height * 0.51;
    const elements = [];
    const count = 2 + Math.round(random() * 2);
    for (let index = 0; index < count; index += 1) {
      const angle = random() * Math.PI * 2;
      const distance = 0.35 + random() * 0.48;
      const x = centerX + Math.cos(angle) * radiusX * distance;
      const y = centerY + Math.sin(angle) * radiusY * distance;
      const long = Math.min(width, height) * (0.035 + random() * 0.045);
      const short = long * (0.28 + random() * 0.22);
      const rotation = fixed((angle * 180) / Math.PI + random() * 30);
      elements.push(
        `<ellipse cx="${fixed(x)}" cy="${fixed(y)}" rx="${fixed(long)}" ry="${fixed(short)}" fill="${options.colors[2]}" transform="rotate(${rotation} ${fixed(x)} ${fixed(y)})"/>`,
      );
    }
    return elements;
  }

  function createUnderlayerPatches(options, dimensions, random, radiusX, radiusY) {
    if (options.colorCount < 2) return [];
    const { width, height } = dimensions;
    const minimum = Math.min(width, height);
    const centerX = width * 0.5;
    const centerY = height * 0.51;
    const elements = [];
    const count = Math.round(clamp(4 + options.roughness * 0.055 + options.spikes * 0.12, 5, 13));
    for (let index = 0; index < count; index += 1) {
      const angle = random() * Math.PI * 2;
      const distance = 0.68 + random() * 0.25;
      const x = centerX + Math.cos(angle) * radiusX * distance;
      const y = centerY + Math.sin(angle) * radiusY * distance;
      const long = minimum * (0.018 + random() * 0.052);
      const short = long * (0.2 + random() * 0.34);
      if (random() < 0.58) {
        elements.push(
          `<path data-under-patch="${index + 1}" d="${teardropPath(x, y, angle, long, short)}" fill="${options.colors[1]}"/>`,
        );
      } else {
        const rotation = fixed((angle * 180) / Math.PI + (random() - 0.5) * 46);
        elements.push(
          `<ellipse data-under-patch="${index + 1}" cx="${fixed(x)}" cy="${fixed(y)}" rx="${fixed(long)}" ry="${fixed(short)}" fill="${options.colors[1]}" transform="rotate(${rotation} ${fixed(x)} ${fixed(y)})"/>`,
        );
      }
    }
    return elements;
  }

  function presetStyle(options) {
    return (PRESETS[options.preset] || PRESETS[DEFAULTS.preset]).style;
  }

  function presetLabel(options) {
    return (PRESETS[options.preset] || PRESETS[DEFAULTS.preset]).label;
  }

  function createEdgeLobes(options, dimensions, random, metrics, layer, layerIndex) {
    const style = presetStyle(options);
    if (style === "bubble" || style === "circles") return [];
    const minimum = Math.min(dimensions.width, dimensions.height);
    const count = style === "ink"
      ? Math.round(clamp(13 + options.roughness * 0.08, 15, 23))
      : style === "pool"
        ? 18
        : Math.round(clamp(7 + options.roughness * 0.045, 8, 14));
    const elements = [];
    for (let index = 0; index < count; index += 1) {
      const angle = random() * Math.PI * 2;
      const bodyDistance = radialBodyDistance(metrics.radiusX, metrics.radiusY, angle);
      const distance = bodyDistance * (0.76 + random() * 0.22) * layer.scale;
      const baseSize = style === "pool" ? 0.044 : style === "ink" ? 0.024 : 0.018;
      const long = minimum * (baseSize + random() * (style === "pool" ? 0.06 : style === "ink" ? 0.045 : 0.034));
      const short = long * (style === "pool" ? 0.62 + random() * 0.42 : 0.4 + random() * 0.36);
      const x = metrics.centerX + dimensions.width * layer.offsetX + Math.cos(angle) * distance;
      const y = metrics.centerY + dimensions.height * layer.offsetY + Math.sin(angle) * distance;
      const rotation = fixed((angle * 180) / Math.PI + (random() - 0.5) * 54);
      elements.push(
        `<ellipse data-lobe="${layerIndex + 1}-${index + 1}" cx="${fixed(x)}" cy="${fixed(y)}" rx="${fixed(long)}" ry="${fixed(short)}" fill="${layer.color}" transform="rotate(${rotation} ${fixed(x)} ${fixed(y)})"/>`,
      );
    }
    return elements;
  }

  function bubbleColor(options, index, random) {
    if (options.colorCount === 1) return options.colors[0];
    if (options.colorCount === 2) return index % 3 === 0 ? options.colors[1] : options.colors[0];
    const roll = (index + Math.floor(random() * 3)) % 3;
    return options.colors[roll];
  }

  function createBubbleArtwork(options, dimensions, random) {
    const { width, height } = dimensions;
    const minimum = Math.min(width, height);
    const centerX = width * 0.5;
    const centerY = height * 0.51;
    const spreadX = Math.min(width * 0.34, minimum * 0.56);
    const spreadY = Math.min(height * 0.34, minimum * 0.4);
    const filledCount = Math.round(clamp(12 + options.body * 0.13 + options.droplets * 0.12, 18, 30));
    const ringCount = Math.round(clamp(7 + options.droplets * 0.18, 10, 18));
    const filled = [];
    const rings = [];
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));
    const baseAngle = random() * Math.PI * 2;

    for (let index = 0; index < filledCount; index += 1) {
      const hero = index < 6;
      const angle = baseAngle + index * goldenAngle + (random() - 0.5) * 0.28;
      const distance = hero ? 0.08 + index * 0.045 : 0.3 + Math.sqrt(random()) * (0.18 + options.reach * 0.0045);
      const radius = minimum * (hero ? 0.075 + random() * 0.075 : 0.018 + random() * 0.055);
      const x = clamp(centerX + Math.cos(angle) * spreadX * distance, radius, width - radius);
      const y = clamp(centerY + Math.sin(angle) * spreadY * distance, radius, height - radius);
      filled.push({ x, y, radius, color: bubbleColor(options, index, random) });
    }
    filled.sort((first, second) => second.radius - first.radius);

    for (let index = 0; index < ringCount; index += 1) {
      const angle = baseAngle + (index + filledCount) * goldenAngle + (random() - 0.5) * 0.34;
      const distance = 0.48 + random() * (0.28 + options.reach * 0.005);
      const radius = minimum * (0.014 + random() * 0.045);
      const x = clamp(centerX + Math.cos(angle) * spreadX * distance, radius, width - radius);
      const y = clamp(centerY + Math.sin(angle) * spreadY * distance, radius, height - radius);
      const stroke = Math.max(3, radius * (0.16 + random() * 0.12));
      rings.push(
        `<circle data-bubble-ring="${index + 1}" cx="${fixed(x)}" cy="${fixed(y)}" r="${fixed(radius)}" fill="none" stroke="${bubbleColor(options, index + filledCount, random)}" stroke-width="${fixed(stroke)}"/>`,
      );
    }

    return [
      `<g data-part="bubble-fill">`,
      ...filled.map((bubble, index) => `<circle data-bubble="${index + 1}" cx="${fixed(bubble.x)}" cy="${fixed(bubble.y)}" r="${fixed(bubble.radius)}" fill="${bubble.color}"/>`),
      `</g>`,
      `<g data-part="bubble-rings">`,
      ...rings,
      `</g>`,
    ].join("\n  ");
  }

  function createCircleArtwork(options, dimensions, random) {
    const { width, height } = dimensions;
    const minimum = Math.min(width, height);
    const centerX = width * 0.5;
    const centerY = height * 0.51;
    const spreadX = Math.min(width * 0.36, minimum * 0.62);
    const spreadY = Math.min(height * 0.37, minimum * 0.48);
    const count = Math.round(clamp(22 + options.droplets * 0.42, 30, 52));
    const circles = [];
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));
    const baseAngle = random() * Math.PI * 2;
    for (let index = 0; index < count; index += 1) {
      const hero = index < 8;
      const angle = baseAngle + index * goldenAngle + (random() - 0.5) * 0.24;
      const distance = hero ? 0.06 + index * 0.042 : 0.34 + Math.pow(random(), 0.72) * (0.2 + options.reach * 0.0045);
      const radius = minimum * (hero ? 0.055 + random() * 0.09 : 0.008 + random() * 0.045);
      circles.push({
        x: clamp(centerX + Math.cos(angle) * spreadX * distance, radius, width - radius),
        y: clamp(centerY + Math.sin(angle) * spreadY * distance, radius, height - radius),
        radius,
        color: bubbleColor(options, index, random),
      });
    }
    circles.sort((first, second) => second.radius - first.radius);
    return [
      `<g data-part="circle-stamp">`,
      ...circles.map((circle, index) => `<circle data-circle="${index + 1}" cx="${fixed(circle.x)}" cy="${fixed(circle.y)}" r="${fixed(circle.radius)}" fill="${circle.color}"/>`),
      `</g>`,
    ].join("\n  ");
  }

  function layerDefinitions(options, random) {
    if (options.colorCount === 1) {
      return [{ color: options.colors[0], scale: 1, offsetX: 0, offsetY: 0, deform: 0, phase: 0, phase2: 0 }];
    }
    const layers = [
      { color: options.colors[1], scale: 1.025, offsetX: -0.008, offsetY: 0.006, deform: 0.05, phase: random() * Math.PI * 2, phase2: random() * Math.PI * 2 },
      { color: options.colors[0], scale: 0.965, offsetX: 0.01, offsetY: -0.005, deform: 0.072, phase: random() * Math.PI * 2, phase2: random() * Math.PI * 2 },
    ];
    return layers;
  }

  function renderSvg(input) {
    const options = normalizeOptions(input);
    const dimensions = dimensionsFor(options.size);
    const style = presetStyle(options);
    const modeLabel = presetLabel(options);
    let background = "";
    if (options.background !== "transparent") {
      const fill = options.background === "white" ? "#FFFFFF" : options.backgroundColor;
      background = `  <rect width="${dimensions.width}" height="${dimensions.height}" fill="${fill}"/>\n`;
    }

    let artwork = "";
    if (style === "bubble") {
      artwork = createBubbleArtwork(options, dimensions, seededRandom(`${options.seed}:bubble-artwork`));
    } else if (style === "circles") {
      artwork = createCircleArtwork(options, dimensions, seededRandom(`${options.seed}:circle-artwork`));
    } else {
      const contour = createContour(options, seededRandom(`${options.seed}:contour`));
      const metrics = bodyMetrics(contour, dimensions, options);
      const radiusX = metrics.radiusX;
      const radiusY = metrics.radiusY;
      const layers = layerDefinitions(options, seededRandom(`${options.seed}:layers`));
      const rays = style === "pool"
        ? []
        : createRaySkeletons(options, dimensions, seededRandom(`${options.seed}:rays`), metrics);
      const rayLayers = rayMarkup(rays, layers, metrics);
      const bodyTension = style === "ink" ? 0.68 : style === "pool" ? 0.9 : 0.76;
      const bodyMarkup = layers
        .map((layer, index) => {
          const points = pointList(contour, dimensions, layer, metrics);
          const lobes = createEdgeLobes(
            options,
            dimensions,
            seededRandom(`${options.seed}:lobes:${index}`),
            metrics,
            layer,
            index,
          ).join("\n      ");
          return `${rayLayers[index]}\n      ${lobes}\n      <path data-layer="${index + 1}" d="${closedCurve(points, bodyTension)}" fill="${layer.color}"/>`;
        })
        .join("\n      ");
      const droplets = createDroplets(
        options,
        dimensions,
        seededRandom(`${options.seed}:droplets`),
        radiusX,
        radiusY,
        rays,
      ).join("\n      ");
      const satellites = createSatelliteSplashes(
        options,
        dimensions,
        seededRandom(`${options.seed}:satellites`),
        radiusX,
        radiusY,
        rays,
      ).join("\n      ");
      const underPatches = createUnderlayerPatches(
        options,
        dimensions,
        seededRandom(`${options.seed}:under-patches`),
        radiusX,
        radiusY,
      ).join("\n      ");
      const accents = createAccentPatches(
        options,
        dimensions,
        seededRandom(`${options.seed}:accents`),
        radiusX,
        radiusY,
      ).join("\n      ");
      artwork = [
        `<g data-part="droplets">${droplets ? `\n      ${droplets}\n    ` : ""}</g>`,
        `<g data-part="satellites">${satellites ? `\n      ${satellites}\n    ` : ""}</g>`,
        `<g data-part="body">\n      ${bodyMarkup}\n    </g>`,
        underPatches ? `<g data-part="under-patches">\n      ${underPatches}\n    </g>` : "",
        accents ? `<g data-part="accents">\n      ${accents}\n    </g>` : "",
      ].filter(Boolean).join("\n  ");
    }

    const svg = [
      `<svg xmlns="http://www.w3.org/2000/svg" width="${dimensions.width}" height="${dimensions.height}" viewBox="0 0 ${dimensions.width} ${dimensions.height}" role="img" data-seed="${options.seed}" data-mode="${style}">`,
      `  <title>${modeLabel}のスプラッシュ画像</title>`,
      `  <desc>ブラウザ内のスプラッシュ画像メーカーで生成した${modeLabel}</desc>`,
      background.trimEnd(),
      artwork ? `  ${artwork}` : "",
      `</svg>`,
    ].filter(Boolean).join("\n");

    return { svg, options, width: dimensions.width, height: dimensions.height, mode: style, modeLabel };
  }

  return Object.freeze({
    DEFAULTS,
    PRESETS,
    SIZE_PRESETS,
    normalizeOptions,
    dimensionsFor,
    renderSvg,
  });
});
