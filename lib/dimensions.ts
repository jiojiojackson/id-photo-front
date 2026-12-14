export const MIN_MM = 10;
export const MAX_MM = 300;
export const MIN_PX = 100;
export const MAX_PX = 3000;

export type IdPhotoMmPreset = {
  name: string;
  width: number;
  height: number;
};

export const ID_PHOTO_MM_PRESETS: IdPhotoMmPreset[] = [
  { name: "一寸 · 25 × 35 mm", width: 25, height: 35 },
  { name: "履歴書 · 30 × 40 mm", width: 30, height: 40 },
  { name: "小二寸 / 护照 · 35 × 45 mm", width: 35, height: 45 },
  { name: "二寸 · 35 × 49 mm", width: 35, height: 49 },
  { name: "大一寸 · 33 × 48 mm", width: 33, height: 48 },
  { name: "签证 · 51 × 51 mm", width: 51, height: 51 },
];

function parseBoundedInteger(value: unknown, min: number, max: number): number | null {
  if (typeof value === "boolean" || value === null || value === undefined) return null;
  if (typeof value === "string" && value.trim() === "") return null;
  const n = Number(value);
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
}

export function parseMmDimension(value: unknown): number | null {
  return parseBoundedInteger(value, MIN_MM, MAX_MM);
}

export function parsePxDimension(value: unknown): number | null {
  return parseBoundedInteger(value, MIN_PX, MAX_PX);
}

export function formatJobUnit(unit?: string | null): "mm" | "px" {
  return unit === "mm" ? "mm" : "px";
}

function gcd(a: number, b: number): number {
  let x = Math.abs(Math.round(a));
  let y = Math.abs(Math.round(b));
  while (y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
}

function clampInt(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(value)));
}

/**
 * Convert stored job dimensions into pixel dimensions accepted by id-photo-back
 * (integers in [100, 3000]). For `mm` jobs, preserve the exact aspect ratio and
 * target a short side >= 600 px so `photo_adjuster.py` keeps the highest native
 * cropped pixel resolution without distorting the ratio or bloating upscaling.
 */
export function toWorkerPixels(
  width: number,
  height: number,
  unit?: string | null,
  dpi = 300,
): { width: number; height: number } {
  if (unit !== "mm") {
    return {
      width: clampInt(width, MIN_PX, MAX_PX),
      height: clampInt(height, MIN_PX, MAX_PX),
    };
  }

  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const divisor = gcd(w, h);
  const rw = w / divisor;
  const rh = h / divisor;
  const rMin = Math.min(rw, rh);
  const rMax = Math.max(rw, rh);
  const safeDpi = Number.isFinite(dpi) && dpi > 0 ? dpi : 300;
  const dpiShort = Math.round((Math.min(w, h) * safeDpi) / 25.4);
  const targetMin = Math.min(MAX_PX, Math.max(600, dpiShort));
  const k = Math.ceil(targetMin / rMin);

  if (rMax * k <= MAX_PX) {
    return { width: rw * k, height: rh * k };
  }

  const scale = MAX_PX / Math.max(w, h);
  return {
    width: clampInt(w * scale, MIN_PX, MAX_PX),
    height: clampInt(h * scale, MIN_PX, MAX_PX),
  };
}

/**
 * Resolve a job's physical millimeter size for convenience store printing.
 * New jobs store mm directly; legacy px jobs convert using their stored DPI.
 */
export function jobToMm(
  width: number,
  height: number,
  unit?: string | null,
  dpi = 300,
): { widthMm: number; heightMm: number; convertedFromPx: boolean } {
  if (unit === "mm") {
    return {
      widthMm: Math.max(MIN_MM, width),
      heightMm: Math.max(MIN_MM, height),
      convertedFromPx: false,
    };
  }

  const safeDpi = Number.isFinite(dpi) && dpi > 0 ? dpi : 300;
  return {
    widthMm: Math.max(MIN_MM, Math.round((width / safeDpi) * 25.4)),
    heightMm: Math.max(MIN_MM, Math.round((height / safeDpi) * 25.4)),
    convertedFromPx: true,
  };
}
