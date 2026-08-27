/* Photo placement runs away from the UI thread. No image bytes leave the browser. */

let cancelled = false;

self.onmessage = (event) => {
  const message = event.data || {};
  if (message.type === 'cancel') {
    cancelled = true;
    return;
  }
  if (message.type !== 'assign') return;
  cancelled = false;
  try {
    const result = assignPhotos(message.targets, message.photos, message.settings);
    if (!cancelled) self.postMessage({ type: 'done', assignments: result.assignments, uniquePhotos: result.uniquePhotos });
  } catch (error) {
    self.postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error) });
  }
};

function assignPhotos(targets, photos, settings) {
  if (!photos.length) throw new Error('タイル写真がありません。');
  const count = targets.length;
  const assignments = new Int32Array(count);
  assignments.fill(-1);
  const uses = new Uint32Array(photos.length);
  const familyIds = makeFamilyIds(photos);
  const brightPool = photos.map((photo) => isBrightNeutral(photo.rgb));
  const order = shuffledOrder(count, settings.seed >>> 0);
  if (settings.whiteHandling === 'bright') {
    order.sort((a, b) => Number(targets[b].white) - Number(targets[a].white));
  }
  const assignable = settings.whiteHandling === 'blank' ? targets.filter((target) => !target.white).length : count;
  const requiredUses = Math.ceil(assignable / photos.length);
  if (settings.maximumUses > 0 && settings.maximumUses < requiredUses) {
    throw new Error(`写真1枚につき最低${requiredUses}回の使用が必要です。`);
  }
  const maximumUses = settings.maximumUses > 0 ? settings.maximumUses : Math.max(1, count);
  const columns = settings.columns;
  const rows = settings.rows;
  const progressStep = Math.max(1, Math.floor(count / 100));

  for (let processed = 0; processed < order.length; processed += 1) {
    if (cancelled) return { assignments, uniquePhotos: 0 };
    const tileIndex = order[processed];
    const target = targets[tileIndex];
    if (settings.whiteHandling === 'blank' && target.white) {
      assignments[tileIndex] = -2;
      continue;
    }

    const x = tileIndex % columns;
    const y = Math.floor(tileIndex / columns);
    const nearby = settings.avoidDuplicates ? nearbyUsage(x, y, columns, rows, assignments, familyIds) : null;
    const restrictToBright = settings.whiteHandling === 'bright' && target.white && brightPool.some((value, index) => value && uses[index] < maximumUses);
    let bestIndex = -1;
    let bestScore = Infinity;

    for (let photoIndex = 0; photoIndex < photos.length; photoIndex += 1) {
      if (uses[photoIndex] >= maximumUses || (restrictToBright && !brightPool[photoIndex])) continue;
      const photo = photos[photoIndex];
      let score = labDistanceSquared(target.lab, photo.lab);
      const patternDistance = squaredPatternDistance(target.pattern, photo.pattern);
      const patternWeight = settings.mode === 'color' ? 8 : settings.mode === 'variety' ? 14 : 11;
      score += patternDistance * patternWeight;

      if (settings.mode === 'balanced') score += Math.min(uses[photoIndex] * 1.35, 9);
      if (settings.mode === 'variety' && uses[photoIndex] > 0) score += Math.min(4 + (uses[photoIndex] - 1) * 1.8, 16);
      if (restrictToBright) score += brightPenalty(photo.rgb);

      if (nearby) {
        const exact = nearby.photos.get(photoIndex) || 0;
        const family = nearby.families.get(familyIds[photoIndex]) || 0;
        score += exact * 24 + Math.max(0, family - exact) * 7;
      }

      const tie = tieRank(tileIndex, photoIndex, settings.seed) / 0xffffffff;
      score += tie * 0.0001;
      if (score < bestScore) {
        bestScore = score;
        bestIndex = photoIndex;
      }
    }

    if (bestIndex < 0) throw new Error('最大使用回数の範囲で写真を配置できませんでした。');
    assignments[tileIndex] = bestIndex;
    uses[bestIndex] += 1;
    if (processed % progressStep === 0 || processed === order.length - 1) {
      self.postMessage({ type: 'progress', current: processed + 1, total: order.length });
    }
  }

  const uniquePhotos = uses.reduce((total, value) => total + (value > 0 ? 1 : 0), 0);
  return { assignments, uniquePhotos };
}

function shuffledOrder(count, seed) {
  const values = Array.from({ length: count }, (_, index) => index);
  let state = (seed ^ Math.imul(count, 0x85ebca6b)) >>> 0;
  const next = () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return (value ^ (value >>> 14)) >>> 0;
  };
  for (let upper = count - 1; upper > 0; upper -= 1) {
    const swap = next() % (upper + 1);
    [values[upper], values[swap]] = [values[swap], values[upper]];
  }
  return values;
}

function nearbyUsage(x, y, columns, rows, assignments, familyIds) {
  const photos = new Map();
  const families = new Map();
  for (let dy = -3; dy <= 3; dy += 1) {
    for (let dx = -3; dx <= 3; dx += 1) {
      if (dx === 0 && dy === 0) continue;
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= columns || ny >= rows) continue;
      const photoIndex = assignments[ny * columns + nx];
      if (photoIndex < 0) continue;
      const distance = Math.max(Math.abs(dx), Math.abs(dy));
      const weight = distance === 1 ? 1 : distance === 2 ? 0.45 : 0.2;
      photos.set(photoIndex, (photos.get(photoIndex) || 0) + weight);
      const family = familyIds[photoIndex];
      families.set(family, (families.get(family) || 0) + weight);
    }
  }
  return { photos, families };
}

function makeFamilyIds(photos) {
  const ids = [];
  const keys = new Map();
  for (const photo of photos) {
    const rgb = photo.rgb;
    const key = `${photo.hash}:${Math.round(rgb[0] / 24)}:${Math.round(rgb[1] / 24)}:${Math.round(rgb[2] / 24)}`;
    if (!keys.has(key)) keys.set(key, keys.size);
    ids.push(keys.get(key));
  }
  return ids;
}

function labDistanceSquared(a, b) {
  const dl = a[0] - b[0];
  const da = a[1] - b[1];
  const db = a[2] - b[2];
  return dl * dl + da * da + db * db;
}

function squaredPatternDistance(a, b) {
  let total = 0;
  for (let index = 0; index < 4; index += 1) {
    const difference = a[index] - b[index];
    total += difference * difference;
  }
  return total;
}

function isBrightNeutral(rgb) {
  const max = Math.max(...rgb);
  const min = Math.min(...rgb);
  const luminance = rgb[0] * .2126 + rgb[1] * .7152 + rgb[2] * .0722;
  return luminance > 205 && max - min < 48;
}

function brightPenalty(rgb) {
  const max = Math.max(...rgb);
  const min = Math.min(...rgb);
  const luminance = rgb[0] * .2126 + rgb[1] * .7152 + rgb[2] * .0722;
  return Math.max(0, 230 - luminance) * .22 + (max - min) * .12;
}

function tieRank(tileIndex, photoIndex, seed) {
  let value = (tileIndex ^ Math.imul(photoIndex + 1, 0x9e3779b1) ^ seed) >>> 0;
  value ^= value >>> 16;
  value = Math.imul(value, 0x7feb352d);
  value ^= value >>> 15;
  value = Math.imul(value, 0x846ca68b);
  return (value ^ (value >>> 16)) >>> 0;
}
