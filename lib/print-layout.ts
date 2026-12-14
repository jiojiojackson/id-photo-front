export const MIN_SHEET_MM = 20;
export const MAX_SHEET_MM = 500;
export const DEFAULT_SHEET_WIDTH_MM = 89;
export const DEFAULT_SHEET_HEIGHT_MM = 127;
export const DEFAULT_PRINT_DPI = 600;
export const MAX_CANVAS_SIDE_PX = 4200;

export type PrintSheetPreset = {
  id: string;
  name: string;
  widthMm: number;
  heightMm: number;
};

export const PRINT_SHEET_PRESETS: PrintSheetPreset[] = [
  { id: "89x127", name: "L 判 (便利店默认) · 89 × 127 mm", widthMm: 89, heightMm: 127 },
  { id: "127x178", name: "2L 判 (7 寸) · 127 × 178 mm", widthMm: 127, heightMm: 178 },
  { id: "102x152", name: "6 寸 (4R) · 102 × 152 mm", widthMm: 102, heightMm: 152 },
  { id: "210x297", name: "A4 · 210 × 297 mm", widthMm: 210, heightMm: 297 },
];

export type PrintOrientationMode = "auto" | "upright" | "rotated";

export type CutGuide = {
  posMm: number;
  side: "before" | "after" | "shared";
};

export type PhotoPlacement = {
  index: number;
  row: number;
  col: number;
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
  rotated: boolean;
  touchesTop: boolean;
  touchesBottom: boolean;
  touchesLeft: boolean;
  touchesRight: boolean;
};

export type PrintLayoutResult = {
  sheetWidthMm: number;
  sheetHeightMm: number;
  photoWidthMm: number;
  photoHeightMm: number;
  itemWidthMm: number;
  itemHeightMm: number;
  rotated: boolean;
  cols: number;
  rows: number;
  totalCount: number;
  countUpright: number;
  countRotated: number;
  colsUpright: number;
  rowsUpright: number;
  colsRotated: number;
  rowsRotated: number;
  gapXMm: number;
  gapYMm: number;
  dpi: number;
  canvasWidthPx: number;
  canvasHeightPx: number;
  placements: PhotoPlacement[];
  verticalCuts: CutGuide[];
  horizontalCuts: CutGuide[];
};

export function parseSheetMm(value: unknown): number | null {
  if (typeof value === "boolean" || value === null || value === undefined) return null;
  if (typeof value === "string" && value.trim() === "") return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < MIN_SHEET_MM || n > MAX_SHEET_MM) return null;
  if (Math.abs(n * 10 - Math.round(n * 10)) > 1e-6) return null;
  return Math.round(n * 10) / 10;
}

export function choosePrintDpi(sheetWidthMm: number, sheetHeightMm: number): number {
  const maxMm = Math.max(sheetWidthMm, sheetHeightMm);
  if (!Number.isFinite(maxMm) || maxMm <= 0) return DEFAULT_PRINT_DPI;
  if ((maxMm * DEFAULT_PRINT_DPI) / 25.4 <= MAX_CANVAS_SIDE_PX) {
    return DEFAULT_PRINT_DPI;
  }
  return Math.max(150, Math.floor((MAX_CANVAS_SIDE_PX * 25.4) / maxMm));
}

function buildCutGuides(positions: number[], itemSizeMm: number, sheetSizeMm: number): CutGuide[] {
  const eps = 1e-4;
  const mergeThreshold = 0.05;
  const raw: CutGuide[] = [];

  for (const start of positions) {
    const end = start + itemSizeMm;
    if (start > eps && start < sheetSizeMm - eps) {
      raw.push({ posMm: start, side: "before" });
    }
    if (end > eps && end < sheetSizeMm - eps) {
      raw.push({ posMm: end, side: "after" });
    }
  }

  raw.sort((a, b) => a.posMm - b.posMm);

  const merged: CutGuide[] = [];
  for (const guide of raw) {
    const prev = merged[merged.length - 1];
    if (prev && Math.abs(guide.posMm - prev.posMm) <= mergeThreshold) {
      prev.posMm = (prev.posMm + guide.posMm) / 2;
      prev.side = "shared";
    } else {
      merged.push({ ...guide });
    }
  }

  return merged;
}

export function calculatePrintLayout(options: {
  sheetWidthMm: number;
  sheetHeightMm: number;
  photoWidthMm: number;
  photoHeightMm: number;
  mode?: PrintOrientationMode;
}): PrintLayoutResult {
  const { sheetWidthMm, sheetHeightMm, photoWidthMm, photoHeightMm, mode = "auto" } = options;

  const colsUpright = photoWidthMm > 0 ? Math.max(0, Math.floor((sheetWidthMm + 1e-9) / photoWidthMm)) : 0;
  const rowsUpright = photoHeightMm > 0 ? Math.max(0, Math.floor((sheetHeightMm + 1e-9) / photoHeightMm)) : 0;
  const countUpright = colsUpright * rowsUpright;

  const colsRotated = photoHeightMm > 0 ? Math.max(0, Math.floor((sheetWidthMm + 1e-9) / photoHeightMm)) : 0;
  const rowsRotated = photoWidthMm > 0 ? Math.max(0, Math.floor((sheetHeightMm + 1e-9) / photoWidthMm)) : 0;
  const countRotated = colsRotated * rowsRotated;

  let rotated = false;
  if (mode === "rotated") {
    rotated = true;
  } else if (mode === "upright") {
    rotated = false;
  } else {
    rotated = countRotated > countUpright;
  }

  const cols = rotated ? colsRotated : colsUpright;
  const rows = rotated ? rowsRotated : rowsUpright;
  const itemWidthMm = rotated ? photoHeightMm : photoWidthMm;
  const itemHeightMm = rotated ? photoWidthMm : photoHeightMm;
  const totalCount = cols * rows;

  const dpi = choosePrintDpi(sheetWidthMm, sheetHeightMm);
  const canvasWidthPx = Math.max(1, Math.round((sheetWidthMm * dpi) / 25.4));
  const canvasHeightPx = Math.max(1, Math.round((sheetHeightMm * dpi) / 25.4));

  if (totalCount <= 0) {
    return {
      sheetWidthMm,
      sheetHeightMm,
      photoWidthMm,
      photoHeightMm,
      itemWidthMm,
      itemHeightMm,
      rotated,
      cols,
      rows,
      totalCount: 0,
      countUpright,
      countRotated,
      colsUpright,
      rowsUpright,
      colsRotated,
      rowsRotated,
      gapXMm: 0,
      gapYMm: 0,
      dpi,
      canvasWidthPx,
      canvasHeightPx,
      placements: [],
      verticalCuts: [],
      horizontalCuts: [],
    };
  }

  const gapXMm = cols > 1 ? Math.max(0, (sheetWidthMm - cols * itemWidthMm) / (cols - 1)) : 0;
  const gapYMm = rows > 1 ? Math.max(0, (sheetHeightMm - rows * itemHeightMm) / (rows - 1)) : 0;

  // Flush photos to all 4 outer sheet edges so outer borders need no trimming.
  const colPositions: number[] = [];
  for (let c = 0; c < cols; c++) {
    if (c === 0) {
      colPositions.push(0);
    } else if (c === cols - 1) {
      colPositions.push(Math.max(0, sheetWidthMm - itemWidthMm));
    } else {
      colPositions.push(c * (itemWidthMm + gapXMm));
    }
  }

  const rowPositions: number[] = [];
  for (let r = 0; r < rows; r++) {
    if (r === 0) {
      rowPositions.push(0);
    } else if (r === rows - 1) {
      rowPositions.push(Math.max(0, sheetHeightMm - itemHeightMm));
    } else {
      rowPositions.push(r * (itemHeightMm + gapYMm));
    }
  }

  const placements: PhotoPlacement[] = [];
  let index = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const xMm = colPositions[c];
      const yMm = rowPositions[r];
      placements.push({
        index: index++,
        row: r,
        col: c,
        xMm,
        yMm,
        widthMm: itemWidthMm,
        heightMm: itemHeightMm,
        rotated,
        touchesLeft: c === 0,
        touchesRight: cols > 1 ? c === cols - 1 : Math.abs(sheetWidthMm - itemWidthMm) < 1e-4,
        touchesTop: r === 0,
        touchesBottom: rows > 1 ? r === rows - 1 : Math.abs(sheetHeightMm - itemHeightMm) < 1e-4,
      });
    }
  }

  const verticalCuts = buildCutGuides(colPositions, itemWidthMm, sheetWidthMm);
  const horizontalCuts = buildCutGuides(rowPositions, itemHeightMm, sheetHeightMm);

  return {
    sheetWidthMm,
    sheetHeightMm,
    photoWidthMm,
    photoHeightMm,
    itemWidthMm,
    itemHeightMm,
    rotated,
    cols,
    rows,
    totalCount,
    countUpright,
    countRotated,
    colsUpright,
    rowsUpright,
    colsRotated,
    rowsRotated,
    gapXMm,
    gapYMm,
    dpi,
    canvasWidthPx,
    canvasHeightPx,
    placements,
    verticalCuts,
    horizontalCuts,
  };
}

const PNG_SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

let crcTableCache: Uint32Array | null = null;
function getCrcTable(): Uint32Array {
  if (crcTableCache) return crcTableCache;
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  crcTableCache = table;
  return table;
}

function crc32(bytes: Uint8Array): number {
  const table = getCrcTable();
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = table[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function createPhysChunk(dpi: number): Uint8Array {
  const ppu = Math.max(1, Math.round(dpi / 0.0254));
  const chunk = new Uint8Array(21);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, 9, false);
  // "pHYs"
  chunk[4] = 0x70;
  chunk[5] = 0x48;
  chunk[6] = 0x59;
  chunk[7] = 0x73;
  view.setUint32(8, ppu, false);
  view.setUint32(12, ppu, false);
  chunk[16] = 1; // meters
  const crc = crc32(chunk.subarray(4, 17));
  view.setUint32(17, crc, false);
  return chunk;
}

/**
 * Insert or replace the PNG pHYs chunk so photo kiosks and printers read the
 * exact physical millimeter dimensions of the print sheet.
 */
export function embedPngDpi(pngBytes: Uint8Array, dpi: number): Uint8Array {
  if (pngBytes.length < 33) return pngBytes;
  for (let i = 0; i < PNG_SIGNATURE.length; i++) {
    if (pngBytes[i] !== PNG_SIGNATURE[i]) return pngBytes;
  }

  const physChunk = createPhysChunk(dpi);
  const parts: Uint8Array[] = [pngBytes.subarray(0, 8)];
  const view = new DataView(pngBytes.buffer, pngBytes.byteOffset, pngBytes.byteLength);
  let offset = 8;
  let inserted = false;

  while (offset + 12 <= pngBytes.length) {
    const length = view.getUint32(offset, false);
    const chunkEnd = offset + 12 + length;
    if (chunkEnd > pngBytes.length) return pngBytes;

    const type = String.fromCharCode(
      pngBytes[offset + 4],
      pngBytes[offset + 5],
      pngBytes[offset + 6],
      pngBytes[offset + 7],
    );

    if (type !== "pHYs") {
      parts.push(pngBytes.subarray(offset, chunkEnd));
      if (type === "IHDR" && !inserted) {
        parts.push(physChunk);
        inserted = true;
      }
    }

    offset = chunkEnd;
  }

  const totalLength = parts.reduce((sum, part) => sum + part.length, 0);
  const output = new Uint8Array(totalLength);
  let cursor = 0;
  for (const part of parts) {
    output.set(part, cursor);
    cursor += part.length;
  }
  return output;
}
