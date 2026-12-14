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

export function normalizeHexColor(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/^#/, "");
  if (!/^[0-9a-fA-F]{6}$/.test(cleaned)) return null;
  return `#${cleaned.toLowerCase()}`;
}

export function hexToRgb(hex: string) {
  const value = hex.replace("#", "");
  return {
    r: parseInt(value.slice(0, 2), 16),
    g: parseInt(value.slice(2, 4), 16),
    b: parseInt(value.slice(4, 6), 16),
  };
}

function colorDistance(data: Uint8ClampedArray, offset: number, color: { r: number; g: number; b: number }) {
  const dr = data[offset] - color.r;
  const dg = data[offset + 1] - color.g;
  const db = data[offset + 2] - color.b;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

function estimateBackground(data: Uint8ClampedArray, width: number, height: number) {
  const samples: Array<{ r: number; g: number; b: number }> = [];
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
  background: { r: number; g: number; b: number },
) {
  const mask = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  let head = 0;
  let tail = 0;
  const tolerance = 48;
  const enqueue = (index: number) => {
    if (mask[index] || colorDistance(data, index * 4, background) > tolerance) return;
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
    if (index + width < mask.length) enqueue(index + width);
  }
  return mask;
}

export function applyBackgroundColor(original: ImageData, nextColor: string): ImageData {
  const pixels = new ImageData(new Uint8ClampedArray(original.data), original.width, original.height);
  const data = pixels.data;
  const target = hexToRgb(nextColor);
  let transparentPixels = 0;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 250) transparentPixels++;
  }
  const hasTransparentBackground = transparentPixels > original.width * original.height * 0.01;
  const background = estimateBackground(data, original.width, original.height);
  const mask = hasTransparentBackground ? null : buildBackgroundMask(data, original.width, original.height, background);

  for (let i = 0; i < data.length; i += 4) {
    if (hasTransparentBackground) {
      const alpha = data[i + 3] / 255;
      data[i] = Math.round(data[i] * alpha + target.r * (1 - alpha));
      data[i + 1] = Math.round(data[i + 1] * alpha + target.g * (1 - alpha));
      data[i + 2] = Math.round(data[i + 2] * alpha + target.b * (1 - alpha));
      data[i + 3] = 255;
    } else if (mask?.[i / 4]) {
      const distance = colorDistance(data, i, background);
      const originalWeight = Math.pow(Math.min(distance / 48, 1), 2);
      data[i] = Math.round(target.r * (1 - originalWeight) + data[i] * originalWeight);
      data[i + 1] = Math.round(target.g * (1 - originalWeight) + data[i + 1] * originalWeight);
      data[i + 2] = Math.round(target.b * (1 - originalWeight) + data[i + 2] * originalWeight);
    }
  }

  return pixels;
}
