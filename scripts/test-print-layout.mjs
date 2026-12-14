import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";
import { test, after } from "node:test";

const compile = (code) =>
  ts.transpileModule(code, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;

const dimensionsSource = fs.readFileSync(new URL("../lib/dimensions.ts", import.meta.url), "utf8");
const dimensions = await import(
  `data:text/javascript;base64,${Buffer.from(compile(dimensionsSource)).toString("base64")}`
);

const printLayoutSource = fs.readFileSync(new URL("../lib/print-layout.ts", import.meta.url), "utf8");
const printLayout = await import(
  `data:text/javascript;base64,${Buffer.from(compile(printLayoutSource)).toString("base64")}`
);

const photoBackgroundSource = fs.readFileSync(new URL("../lib/photo-background.ts", import.meta.url), "utf8");
const photoBackground = await import(
  `data:text/javascript;base64,${Buffer.from(compile(photoBackgroundSource)).toString("base64")}`
);

after(() => {
  delete globalThis.__submitDeps;
  delete globalThis.__nextDeps;
});

test("parseMmDimension validates 10-300 integer millimeters", () => {
  assert.equal(dimensions.parseMmDimension("25"), 25);
  assert.equal(dimensions.parseMmDimension(300), 300);
  assert.equal(dimensions.parseMmDimension("10"), 10);
  assert.equal(dimensions.parseMmDimension(""), null);
  assert.equal(dimensions.parseMmDimension("9"), null);
  assert.equal(dimensions.parseMmDimension("301"), null);
  assert.equal(dimensions.parseMmDimension("25.5"), null);
  assert.equal(dimensions.parseMmDimension(false), null);
});

test("toWorkerPixels preserves exact aspect ratio and stays within [100, 3000] px", () => {
  assert.deepEqual(dimensions.toWorkerPixels(25, 35, "mm", 300), { width: 600, height: 840 });
  assert.deepEqual(dimensions.toWorkerPixels(30, 40, "mm", 300), { width: 600, height: 800 });
  const passport = dimensions.toWorkerPixels(35, 45, "mm", 300);
  assert.deepEqual(passport, { width: 602, height: 774 });
  assert.equal(passport.width * 45, passport.height * 35);

  const extreme = dimensions.toWorkerPixels(10, 300, "mm", 300);
  assert.deepEqual(extreme, { width: 100, height: 3000 });

  assert.deepEqual(dimensions.toWorkerPixels(295, 413, "px", 300), { width: 295, height: 413 });
});

test("jobToMm returns mm directly and converts legacy px jobs accurately", () => {
  assert.deepEqual(dimensions.jobToMm(25, 35, "mm", 300), {
    widthMm: 25,
    heightMm: 35,
    convertedFromPx: false,
  });
  assert.deepEqual(dimensions.jobToMm(295, 413, "px", 300), {
    widthMm: 25,
    heightMm: 35,
    convertedFromPx: true,
  });
});

test("default 89x127mm layout picks maximum count automatically", () => {
  const oneInch = printLayout.calculatePrintLayout({
    sheetWidthMm: 89,
    sheetHeightMm: 127,
    photoWidthMm: 25,
    photoHeightMm: 35,
  });
  assert.equal(oneInch.countUpright, 9);
  assert.equal(oneInch.countRotated, 10);
  assert.equal(oneInch.rotated, true);
  assert.equal(oneInch.cols, 2);
  assert.equal(oneInch.rows, 5);
  assert.equal(oneInch.totalCount, 10);

  const resume = printLayout.calculatePrintLayout({
    sheetWidthMm: 89,
    sheetHeightMm: 127,
    photoWidthMm: 30,
    photoHeightMm: 40,
  });
  assert.equal(resume.countUpright, 6);
  assert.equal(resume.countRotated, 8);
  assert.equal(resume.rotated, true);
  assert.equal(resume.totalCount, 8);

  const passport = printLayout.calculatePrintLayout({
    sheetWidthMm: 89,
    sheetHeightMm: 127,
    photoWidthMm: 35,
    photoHeightMm: 45,
  });
  assert.equal(passport.countUpright, 4);
  assert.equal(passport.countRotated, 3);
  assert.equal(passport.rotated, false);
  assert.equal(passport.totalCount, 4);
});

test("photos flush tightly against all four sheet edges with internal-only cut lines", () => {
  const layout = printLayout.calculatePrintLayout({
    sheetWidthMm: 89,
    sheetHeightMm: 127,
    photoWidthMm: 25,
    photoHeightMm: 35,
    mode: "upright",
  });
  assert.equal(layout.cols, 3);
  assert.equal(layout.rows, 3);

  const minX = Math.min(...layout.placements.map((p) => p.xMm));
  const maxX = Math.max(...layout.placements.map((p) => p.xMm + p.widthMm));
  const minY = Math.min(...layout.placements.map((p) => p.yMm));
  const maxY = Math.max(...layout.placements.map((p) => p.yMm + p.heightMm));

  assert.equal(minX, 0);
  assert.equal(maxX, 89);
  assert.equal(minY, 0);
  assert.equal(maxY, 127);

  // Outer edges (0, 89, 0, 127) must NOT have cut lines.
  assert.ok(layout.verticalCuts.every((c) => c.posMm > 0 && c.posMm < 89));
  assert.ok(layout.horizontalCuts.every((c) => c.posMm > 0 && c.posMm < 127));
  // 3 cols with gap => 4 vertical cut edges: col0 right, col1 left, col1 right, col2 left.
  assert.equal(layout.verticalCuts.length, 4);
  assert.equal(layout.horizontalCuts.length, 4);

  // Single-column layout (51x51mm on 89x127mm) flushes left, top, and bottom.
  const visa = printLayout.calculatePrintLayout({
    sheetWidthMm: 89,
    sheetHeightMm: 127,
    photoWidthMm: 51,
    photoHeightMm: 51,
  });
  assert.equal(visa.cols, 1);
  assert.equal(visa.rows, 2);
  assert.equal(visa.placements[0].xMm, 0);
  assert.equal(visa.placements[0].yMm, 0);
  assert.equal(visa.placements[1].yMm + 51, 127);
  assert.deepEqual(visa.verticalCuts, [{ posMm: 51, side: "after" }]);

  // Zero-gap touching photos merge into a single shared cut line.
  const zeroGap = printLayout.calculatePrintLayout({
    sheetWidthMm: 60,
    sheetHeightMm: 80,
    photoWidthMm: 30,
    photoHeightMm: 40,
  });
  assert.deepEqual(zeroGap.verticalCuts, [{ posMm: 30, side: "shared" }]);
  assert.deepEqual(zeroGap.horizontalCuts, [{ posMm: 40, side: "shared" }]);
});

test("embedPngDpi writes valid pHYs chunk immediately after IHDR", () => {
  // Minimal synthetic PNG: 8-byte sig + 25-byte IHDR + 12-byte IEND
  const minimalPng = new Uint8Array(8 + 25 + 12);
  minimalPng.set([137, 80, 78, 71, 13, 10, 26, 10], 0);
  const view = new DataView(minimalPng.buffer);
  view.setUint32(8, 13, false);
  minimalPng.set([0x49, 0x48, 0x44, 0x52], 12); // IHDR
  view.setUint32(33, 0, false);
  minimalPng.set([0x49, 0x45, 0x4e, 0x44], 37); // IEND

  const withDpi = printLayout.embedPngDpi(minimalPng, 600);
  assert.equal(withDpi.length, minimalPng.length + 21);
  const chunkType = String.fromCharCode(withDpi[37], withDpi[38], withDpi[39], withDpi[40]);
  assert.equal(chunkType, "pHYs");
  const outView = new DataView(withDpi.buffer, withDpi.byteOffset, withDpi.byteLength);
  assert.equal(outView.getUint32(41, false), Math.round(600 / 0.0254));
  assert.equal(outView.getUint32(45, false), Math.round(600 / 0.0254));
  assert.equal(withDpi[49], 1);

  // Re-embedding replaces existing pHYs instead of duplicating it.
  const replaced = printLayout.embedPngDpi(withDpi, 300);
  assert.equal(replaced.length, withDpi.length);
  const repView = new DataView(replaced.buffer, replaced.byteOffset, replaced.byteLength);
  assert.equal(repView.getUint32(41, false), Math.round(300 / 0.0254));
});

test("submit stores mm unit and worker/next dispatches exact-ratio px for Modal", async () => {
  const inserts = [];
  const submitRaw = fs
    .readFileSync(new URL("../app/api/jobs/submit/route.ts", import.meta.url), "utf8")
    .replace(/^import .*;\n/gm, "");
  const submitCode = compile(
    `const { NextResponse, sql, inputKey, outputKey, putObject, enqueueJob, parseMmDimension, parsePxDimension } = globalThis.__submitDeps;\n${submitRaw}`,
  );
  const tx = async (strings, ...values) => {
    const query = strings.join("?").trim();
    if (query.startsWith("INSERT INTO photo_jobs")) inserts.push(values);
    return [];
  };
  const sql = async () => [{ count: 1 }];
  sql.begin = async (cb) => cb(tx);
  globalThis.__submitDeps = {
    NextResponse: { json: (body, options = {}) => new Response(JSON.stringify(body), { status: options.status || 200 }) },
    sql,
    inputKey: (id) => `input/${id}.jpg`,
    outputKey: (id) => `output/${id}.png`,
    putObject: async () => {},
    enqueueJob: async () => {},
    parseMmDimension: dimensions.parseMmDimension,
    parsePxDimension: dimensions.parsePxDimension,
  };
  const submitModule = await import(
    `data:text/javascript;base64,${Buffer.from(submitCode).toString("base64")}`
  );

  const form = new FormData();
  form.append("image", new File([new Uint8Array([1, 2, 3])], "portrait.jpg", { type: "image/jpeg" }));
  form.append("sizes", JSON.stringify([{ width: 25, height: 35 }]));
  form.append("unit", "mm");
  form.append("dpi", "300");

  const submitRes = await submitModule.POST({ formData: async () => form });
  assert.equal(submitRes.status, 200);
  assert.equal(inserts.length, 1);
  assert.equal(inserts[0][2], 25);
  assert.equal(inserts[0][3], 35);
  assert.equal(inserts[0][4], "mm");

  const nextRaw = fs
    .readFileSync(new URL("../app/api/worker/next/route.ts", import.meta.url), "utf8")
    .replace(/^import .*;\n/gm, "");
  const nextCode = compile(
    `const { NextResponse, receive, PHOTO_QUEUE_CONSUMER, PHOTO_QUEUE_NAME, sql, createPresignedUrl, authenticateWorker, toWorkerPixels } = globalThis.__nextDeps;\n${nextRaw}`,
  );
  const nextSql = async () => [];
  nextSql.begin = async (cb) =>
    cb(async () => [
      {
        id: "job-mm-1",
        request_id: "req-1",
        width: 25,
        height: 35,
        unit: "mm",
        dpi: 300,
        background: "#ffffff",
        input_key: "input/req-1.jpg",
        output_key: "output/job-mm-1.png",
        attempt_count: 1,
        lease_expires_at: "2030-01-01T00:00:00Z",
      },
    ]);
  globalThis.__nextDeps = {
    NextResponse: { json: (body, options = {}) => new Response(JSON.stringify(body), { status: options.status || 200 }) },
    receive: async () => ({ ok: true }),
    PHOTO_QUEUE_CONSUMER: "c",
    PHOTO_QUEUE_NAME: "q",
    sql: nextSql,
    createPresignedUrl: async (_m, key) => `https://r2.example/${key}`,
    authenticateWorker: async () => ({ id: "run-1" }),
    toWorkerPixels: dimensions.toWorkerPixels,
  };
  const nextModule = await import(
    `data:text/javascript;base64,${Buffer.from(nextCode).toString("base64")}`
  );
  const nextRes = await nextModule.POST(new Request("https://front.example/api/worker/next", { method: "POST" }));
  assert.equal(nextRes.status, 200);
  const nextBody = await nextRes.json();
  assert.equal(nextBody.job.width, 600);
  assert.equal(nextBody.job.height, 840);
  assert.equal(nextBody.job.unit, "px");
});

test("applyBackgroundColor replaces opaque border background, preserves foreground, and caches mask safely", () => {
  const width = 5;
  const height = 5;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const isCenter = x >= 1 && x <= 3 && y >= 1 && y <= 3;
      if (isCenter) {
        data[i] = 30;
        data[i + 1] = 40;
        data[i + 2] = 50;
        data[i + 3] = 255;
      } else {
        data[i] = 255;
        data[i + 1] = 255;
        data[i + 2] = 255;
        data[i + 3] = 255;
      }
    }
  }
  const original = { data, width, height };

  const blue = photoBackground.applyBackgroundColor(original, "#438edb");
  // Border pixel (0,0) replaced with #438edb (67, 142, 219)
  assert.deepEqual([...blue.data.slice(0, 4)], [67, 142, 219, 255]);
  // Center foreground pixel (2,2) untouched
  const centerIdx = (2 * width + 2) * 4;
  assert.deepEqual([...blue.data.slice(centerIdx, centerIdx + 4)], [30, 40, 50, 255]);
  // Original data never mutated
  assert.deepEqual([...original.data.slice(0, 4)], [255, 255, 255, 255]);

  // Second call on same ImageData hits WeakMap mask cache and produces exact new RGB
  const red = photoBackground.applyBackgroundColor(original, "#dc2626");
  assert.deepEqual([...red.data.slice(0, 4)], [220, 38, 38, 255]);
  assert.deepEqual([...red.data.slice(centerIdx, centerIdx + 4)], [30, 40, 50, 255]);
});

test("applyBackgroundColor alpha-blends transparent backgrounds accurately", () => {
  const original = {
    width: 2,
    height: 1,
    data: new Uint8ClampedArray([
      0, 0, 0, 0,       // fully transparent -> pure target color
      100, 100, 100, 255, // fully opaque foreground -> unchanged
    ]),
  };
  const out = photoBackground.applyBackgroundColor(original, "#2563eb");
  assert.deepEqual([...out.data.slice(0, 4)], [37, 99, 235, 255]);
  assert.deepEqual([...out.data.slice(4, 8)], [100, 100, 100, 255]);
});
