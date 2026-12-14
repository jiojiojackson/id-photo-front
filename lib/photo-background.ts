export const PHOTO_COLORS: ReadonlyArray<readonly [string, string]> = [
  ["纯白", "#ffffff"],
  ["浅灰", "#e5e7eb"],
  ["深灰", "#6b7280"],
  ["证件蓝", "#438edb"],
  ["浅蓝", "#9dd7f5"],
  ["深蓝", "#2563eb"],
  ["米白", "#f7f1e3"],
  ["淡粉", "#f5c6cb"],
];

const TOLERANCE = 48;
const TOLERANCE_SQ = TOLERANCE * TOLERANCE;

type RgbColor = { r: number; g: number; b: number };
type PreparedBackground = {
  hasTransparentBackground: boolean;
  background: RgbColor;
  mask: Uint8Array | null;
};

const preparedCache = new WeakMap<ImageData, PreparedBackground>();

function createImageData(data: Uint8ClampedArray<ArrayBuffer>, width: number, height: number): ImageData {
  if (typeof ImageData !== "undefined") {
    return new ImageData(data, width, height);
  }
  return { data, width, height, colorSpace: "srgb" } as ImageData;
}

export function normalizeHexColor(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/^#/, "");
  if (!/^[0-9a-fA-F]{6}$/.test(cleaned)) return null;
  return `#${cleaned.toLowerCase()}`;
}

export function hexToRgb(hex: string): RgbColor {
  const value = hex.replace("#", "");
  return {
    r: parseInt(value.slice(0, 2), 16),
    g: parseInt(value.slice(2, 4), 16),
    b: parseInt(value.slice(4, 6), 16),
  };
}

function colorDistanceSq(data: Uint8ClampedArray, offset: number, color: RgbColor): number {
  const dr = data[offset] - color.r;
  const dg = data[offset + 1] - color.g;
  const db = data[offset + 2] - color.b;
  return dr * dr + dg * dg + db * db;
}

function estimateBackground(data: Uint8ClampedArray, width: number, height: number): RgbColor {
  const samples: RgbColor[] = [];
  const stepX = Math.max(1, Math.floor(width / 40));
  const stepY = Math.max(1, Math.floor(height / 40));
  const add = (x: number, y: number) => {
    const offset = (y * width + x) * 4;
    if (data[offset + 3] > 245) {
      samples.push({ r: data[offset], g: data[offset + 1], b: data[offset + 2] });
    }
  };
  for (let x = 0; x < width; x += stepX) {
    add(x, 0);
    add(x, height - 1);
  }
  for (let y = 0; y < height; y += stepY) {
    add(0, y);
    add(width - 1, y);
  }
  if (!samples.length) return { r: 255, g: 255, b: 255 };
  const median = (channel: "r" | "g" | "b") =>
    samples.map((sample) => sample[channel]).sort((a, b) => a - b)[Math.floor(samples.length / 2)];
  return { r: median("r"), g: median("g"), b: median("b") };
}

function buildBackgroundMask(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  background: RgbColor,
): Uint8Array {
  const total = width * height;
  const mask = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;
  const enqueue = (index: number) => {
    if (mask[index] || colorDistanceSq(data, index * 4, background) > TOLERANCE_SQ) return;
    mask[index] = 1;
    queue[tail++] = index;
  };
  for (let x = 0; x < width; x++) {
    enqueue(x);
    enqueue((height - 1) * width + x);
  }
  for (let y = 1; y < height - 1; y++) {
    enqueue(y * width);
    enqueue(y * width + width - 1);
  }
  while (head < tail) {
    const index = queue[head++];
    const x = index % width;
    if (x > 0) enqueue(index - 1);
    if (x + 1 < width) enqueue(index + 1);
    if (index >= width) enqueue(index - width);
    if (index + width < total) enqueue(index + width);
  }
  return mask;
}

function getPreparedBackground(original: ImageData): PreparedBackground {
  const cached = preparedCache.get(original);
  if (cached) return cached;

  const data = original.data;
  const pixelCount = original.width * original.height;
  const transparentThreshold = pixelCount * 0.01;
  let transparentPixels = 0;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 250) {
      transparentPixels++;
      if (transparentPixels > transparentThreshold) break;
    }
  }
  const hasTransparentBackground = transparentPixels > transparentThreshold;
  const background = hasTransparentBackground
    ? { r: 255, g: 255, b: 255 }
    : estimateBackground(data, original.width, original.height);
  const mask = hasTransparentBackground
    ? null
    : buildBackgroundMask(data, original.width, original.height, background);

  const prepared: PreparedBackground = { hasTransparentBackground, background, mask };
  preparedCache.set(original, prepared);
  return prepared;
}

export function applyBackgroundColor(original: ImageData, nextColor: string): ImageData {
  const copy = new Uint8ClampedArray(original.data);
  const pixels = createImageData(copy, original.width, original.height);
  const data = pixels.data;
  const target = hexToRgb(nextColor);
  const { hasTransparentBackground, background, mask } = getPreparedBackground(original);

  if (hasTransparentBackground) {
    for (let i = 0; i < data.length; i += 4) {
      const alpha = data[i + 3] / 255;
      const invAlpha = 1 - alpha;
      data[i] = Math.round(data[i] * alpha + target.r * invAlpha);
      data[i + 1] = Math.round(data[i + 1] * alpha + target.g * invAlpha);
      data[i + 2] = Math.round(data[i + 2] * alpha + target.b * invAlpha);
      data[i + 3] = 255;
    }
    return pixels;
  }

  if (mask) {
    const bgR = background.r;
    const bgG = background.g;
    const bgB = background.b;
    const invTolSq = 1 / TOLERANCE_SQ;
    for (let px = 0, i = 0; px < mask.length; px++, i += 4) {
      if (!mask[px]) continue;
      const dr = data[i] - bgR;
      const dg = data[i + 1] - bgG;
      const db = data[i + 2] - bgB;
      const distSq = dr * dr + dg * dg + db * db;
      const originalWeight = distSq >= TOLERANCE_SQ ? 1 : distSq * invTolSq;
      const targetWeight = 1 - originalWeight;
      data[i] = Math.round(target.r * targetWeight + data[i] * originalWeight);
      data[i + 1] = Math.round(target.g * targetWeight + data[i + 1] * originalWeight);
      data[i + 2] = Math.round(target.b * targetWeight + data[i + 2] * originalWeight);
    }
  }

  return pixels;
}
