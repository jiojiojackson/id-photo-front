"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import AppShell from "@/components/AppShell";
import Icon from "@/components/Icon";
import ImagePreviewModal from "@/components/ImagePreviewModal";
import Pagination, { emptyPagination, type PaginationData } from "@/components/Pagination";
import { formatJobUnit, jobToMm } from "@/lib/dimensions";
import { canSharePngFiles, downloadPngBlob, sharePngBlob } from "@/lib/ios-save";
import { PHOTO_COLORS, applyBackgroundColor, normalizeHexColor } from "@/lib/photo-background";
import { getCachedPhoto, setCachedPhoto } from "@/lib/photo-cache";
import {
  DEFAULT_SHEET_HEIGHT_MM,
  DEFAULT_SHEET_WIDTH_MM,
  PRINT_SHEET_PRESETS,
  type PrintLayoutResult,
  type PrintOrientationMode,
  calculatePrintLayout,
  embedPngDpi,
  parseSheetMm,
} from "@/lib/print-layout";

const MAX_PREVIEW_SIDE_PX = 1400;

type Job = {
  id: string;
  width: number;
  height: number;
  unit?: string | null;
  dpi?: number | null;
  status: string;
  created_at: string;
  resultUrl: string | null;
  error?: string | null;
};

function drawCover(
  ctx: CanvasRenderingContext2D,
  source: HTMLCanvasElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
) {
  const sw = source.width;
  const sh = source.height;
  if (!sw || !sh || !dw || !dh) return;
  const sourceRatio = sw / sh;
  const targetRatio = dw / dh;
  let sx = 0;
  let sy = 0;
  let cropW = sw;
  let cropH = sh;
  if (sourceRatio > targetRatio) {
    cropW = sh * targetRatio;
    sx = (sw - cropW) / 2;
  } else if (sourceRatio < targetRatio) {
    cropH = sw / targetRatio;
    sy = (sh - cropH) / 2;
  }
  ctx.drawImage(source, sx, sy, cropW, cropH, dx, dy, dw, dh);
}

function renderPrintSheet(
  canvas: HTMLCanvasElement,
  photoSource: HTMLCanvasElement | null,
  layout: PrintLayoutResult,
  showCutLines: boolean,
  maxSidePx?: number,
) {
  const maxFullSide = Math.max(layout.canvasWidthPx, layout.canvasHeightPx);
  const scale = maxSidePx && maxFullSide > maxSidePx ? maxSidePx / maxFullSide : 1;
  canvas.width = Math.max(1, Math.round(layout.canvasWidthPx * scale));
  canvas.height = Math.max(1, Math.round(layout.canvasHeightPx * scale));

  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  if (!photoSource || layout.totalCount === 0) return;

  const mmToPx = (layout.dpi * scale) / 25.4;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = scale < 1 ? "medium" : "high";

  for (const placement of layout.placements) {
    const slotW = Math.max(1, Math.round(placement.widthMm * mmToPx));
    const slotH = Math.max(1, Math.round(placement.heightMm * mmToPx));
    const x = placement.touchesLeft
      ? 0
      : placement.touchesRight
        ? Math.max(0, canvas.width - slotW)
        : Math.round(placement.xMm * mmToPx);
    const y = placement.touchesTop
      ? 0
      : placement.touchesBottom
        ? Math.max(0, canvas.height - slotH)
        : Math.round(placement.yMm * mmToPx);

    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, slotW, slotH);
    ctx.clip();
    if (placement.rotated) {
      ctx.translate(x + slotW / 2, y + slotH / 2);
      ctx.rotate(-Math.PI / 2);
      drawCover(ctx, photoSource, -slotH / 2, -slotW / 2, slotH, slotW);
    } else {
      drawCover(ctx, photoSource, x, y, slotW, slotH);
    }
    ctx.restore();
  }

  if (showCutLines) {
    const lineWidth = Math.max(1.5, Math.round(0.18 * mmToPx));
    const dashLen = Math.max(6, Math.round(2.2 * mmToPx));
    const gapLen = Math.max(4, Math.round(1.5 * mmToPx));
    const tickLen = Math.max(10, Math.round(3.5 * mmToPx));

    const drawVerticalGuide = (xPos: number) => {
      ctx.save();
      ctx.beginPath();
      ctx.setLineDash([]);
      ctx.strokeStyle = "rgba(255, 255, 255, 0.88)";
      ctx.lineWidth = lineWidth + 2;
      ctx.moveTo(xPos, 0);
      ctx.lineTo(xPos, canvas.height);
      ctx.stroke();

      ctx.beginPath();
      ctx.setLineDash([dashLen, gapLen]);
      ctx.strokeStyle = "rgba(55, 65, 81, 0.82)";
      ctx.lineWidth = lineWidth;
      ctx.moveTo(xPos, 0);
      ctx.lineTo(xPos, canvas.height);
      ctx.stroke();

      ctx.beginPath();
      ctx.setLineDash([]);
      ctx.strokeStyle = "rgba(31, 41, 55, 0.92)";
      ctx.lineWidth = lineWidth + 0.5;
      ctx.moveTo(xPos, 0);
      ctx.lineTo(xPos, Math.min(tickLen, canvas.height));
      ctx.moveTo(xPos, Math.max(0, canvas.height - tickLen));
      ctx.lineTo(xPos, canvas.height);
      ctx.stroke();
      ctx.restore();
    };

    const drawHorizontalGuide = (yPos: number) => {
      ctx.save();
      ctx.beginPath();
      ctx.setLineDash([]);
      ctx.strokeStyle = "rgba(255, 255, 255, 0.88)";
      ctx.lineWidth = lineWidth + 2;
      ctx.moveTo(0, yPos);
      ctx.lineTo(canvas.width, yPos);
      ctx.stroke();

      ctx.beginPath();
      ctx.setLineDash([dashLen, gapLen]);
      ctx.strokeStyle = "rgba(55, 65, 81, 0.82)";
      ctx.lineWidth = lineWidth;
      ctx.moveTo(0, yPos);
      ctx.lineTo(canvas.width, yPos);
      ctx.stroke();

      ctx.beginPath();
      ctx.setLineDash([]);
      ctx.strokeStyle = "rgba(31, 41, 55, 0.92)";
      ctx.lineWidth = lineWidth + 0.5;
      ctx.moveTo(0, yPos);
      ctx.lineTo(Math.min(tickLen, canvas.width), yPos);
      ctx.moveTo(Math.max(0, canvas.width - tickLen), yPos);
      ctx.lineTo(canvas.width, yPos);
      ctx.stroke();
      ctx.restore();
    };

    for (const guide of layout.verticalCuts) {
      const basePx = Math.round(guide.posMm * mmToPx);
      const xPos =
        guide.side === "after"
          ? Math.min(canvas.width - 1, basePx + lineWidth * 0.5)
          : guide.side === "before"
            ? Math.max(1, basePx - lineWidth * 0.5)
            : basePx + 0.5;
      drawVerticalGuide(xPos);
    }

    for (const guide of layout.horizontalCuts) {
      const basePx = Math.round(guide.posMm * mmToPx);
      const yPos =
        guide.side === "after"
          ? Math.min(canvas.height - 1, basePx + lineWidth * 0.5)
          : guide.side === "before"
            ? Math.max(1, basePx - lineWidth * 0.5)
            : basePx + 0.5;
      drawHorizontalGuide(yPos);
    }
  }
}

export default function PrintPage() {
  const sheetCanvasRef = useRef<HTMLCanvasElement>(null);
  const preparedPhotoRef = useRef<HTMLCanvasElement | null>(null);
  const originalPixelsRef = useRef<ImageData | null>(null);
  const loadVersionRef = useRef(0);
  const initialFocus = useRef(true);
  const initialBgRef = useRef<string | null>(null);

  const [jobs, setJobs] = useState<Job[]>([]);
  const [selected, setSelected] = useState<Job | null>(null);
  const [loading, setLoading] = useState(true);
  const [photoLoading, setPhotoLoading] = useState(false);
  const [photoVersion, setPhotoVersion] = useState(0);
  const [sourceResolution, setSourceResolution] = useState("");
  const [error, setError] = useState("");
  const [saveNotice, setSaveNotice] = useState("");
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState<PaginationData>(emptyPagination(6));
  const [refreshKey, setRefreshKey] = useState(0);

  const [color, setColor] = useState("#ffffff");
  const [colorEdited, setColorEdited] = useState(false);

  const [sheetWidthDraft, setSheetWidthDraft] = useState(String(DEFAULT_SHEET_WIDTH_MM));
  const [sheetHeightDraft, setSheetHeightDraft] = useState(String(DEFAULT_SHEET_HEIGHT_MM));
  const [mode, setMode] = useState<PrintOrientationMode>("auto");
  const [showCutLines, setShowCutLines] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [shareSupported, setShareSupported] = useState(false);
  const [modalPreviewUrl, setModalPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    setShareSupported(canSharePngFiles());
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const params = initialFocus.current ? new URLSearchParams(window.location.search) : null;
    const initialId = params?.get("job") || "";
    if (params) {
      const initialBg = normalizeHexColor(params.get("bg"));
      if (initialBg) {
        initialBgRef.current = initialBg;
      }
    }

    async function load() {
      setLoading(true);
      setError("");
      try {
        const response = await fetch(
          `/api/jobs/status?status=completed&lite=1&pageSize=6&page=${page}${initialId ? "&jobId=" + encodeURIComponent(initialId) : ""}`,
          { cache: "no-store", signal: controller.signal },
        );
        const data = await response.json().catch(() => null);
        if (controller.signal.aborted) return;
        if (!response.ok) throw new Error(data?.error || `读取照片失败 (${response.status})`);
        const completed = (data.jobs || []).filter((job: Job) => job.status === "completed" && job.resultUrl);
        setJobs(completed);
        setPagination(data.pagination);
        initialFocus.current = false;
        setPage(data.pagination.page);
        setSelected(
          (current) =>
            completed.find((job: Job) => job.id === initialId) ||
            completed.find((job: Job) => job.id === current?.id) ||
            completed[0] ||
            null,
        );
      } catch (err) {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "读取照片失败");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    void load();
    return () => {
      controller.abort();
    };
  }, [page, refreshKey]);

  useEffect(
    () => () => {
      if (modalPreviewUrl) URL.revokeObjectURL(modalPreviewUrl);
    },
    [modalPreviewUrl],
  );

  useEffect(() => {
    if (!selected) return;
    const loadVersion = ++loadVersionRef.current;
    const carriedBg = initialBgRef.current;
    initialBgRef.current = null;

    setSourceResolution("");
    setSaveNotice("");
    originalPixelsRef.current = null;
    preparedPhotoRef.current = null;

    if (carriedBg) {
      setColor(carriedBg);
      setColorEdited(true);
    } else {
      setColor("#ffffff");
      setColorEdited(false);
    }

    const hydrateFromImageData = (original: ImageData) => {
      const offscreen = document.createElement("canvas");
      offscreen.width = original.width;
      offscreen.height = original.height;
      const ctx = offscreen.getContext("2d");
      if (ctx) {
        ctx.putImageData(carriedBg ? applyBackgroundColor(original, carriedBg) : original, 0, 0);
        preparedPhotoRef.current = offscreen;
      }
      originalPixelsRef.current = original;
      setSourceResolution(`${original.width} × ${original.height}`);
      setPhotoVersion((v) => v + 1);
      setPhotoLoading(false);
    };

    const cached = getCachedPhoto(selected.id);
    if (cached) {
      hydrateFromImageData(cached);
      return;
    }

    setPhotoLoading(true);
    const image = new Image();
    image.decoding = "async";
    image.onload = () => {
      if (loadVersion !== loadVersionRef.current) return;
      const offscreen = document.createElement("canvas");
      offscreen.width = image.naturalWidth;
      offscreen.height = image.naturalHeight;
      const ctx = offscreen.getContext("2d");
      if (ctx) {
        ctx.drawImage(image, 0, 0);
        const original = ctx.getImageData(0, 0, offscreen.width, offscreen.height);
        setCachedPhoto(selected.id, original);
        originalPixelsRef.current = original;
        if (carriedBg) {
          ctx.putImageData(applyBackgroundColor(original, carriedBg), 0, 0);
        }
        preparedPhotoRef.current = offscreen;
      }
      setSourceResolution(`${image.naturalWidth} × ${image.naturalHeight}`);
      setPhotoVersion((v) => v + 1);
      setPhotoLoading(false);
    };
    image.onerror = () => {
      if (loadVersion === loadVersionRef.current) {
        setPhotoLoading(false);
        setError("高清照片加载失败，请重试");
      }
    };
    image.src = `/api/jobs/image?jobId=${encodeURIComponent(selected.id)}`;

    return () => {
      loadVersionRef.current++;
      image.onload = null;
      image.onerror = null;
    };
  }, [selected?.id]);

  const photoMm = useMemo(() => {
    if (!selected) return null;
    return jobToMm(selected.width, selected.height, selected.unit, selected.dpi || 300);
  }, [selected]);

  const parsedSheetW = parseSheetMm(sheetWidthDraft);
  const parsedSheetH = parseSheetMm(sheetHeightDraft);
  const sheetSizeValid = parsedSheetW !== null && parsedSheetH !== null;

  const layout = useMemo(() => {
    if (!photoMm || parsedSheetW === null || parsedSheetH === null) return null;
    return calculatePrintLayout({
      sheetWidthMm: parsedSheetW,
      sheetHeightMm: parsedSheetH,
      photoWidthMm: photoMm.widthMm,
      photoHeightMm: photoMm.heightMm,
      mode,
    });
  }, [photoMm, parsedSheetW, parsedSheetH, mode]);

  useEffect(() => {
    const canvas = sheetCanvasRef.current;
    if (!canvas || !layout) return;
    renderPrintSheet(canvas, preparedPhotoRef.current, layout, showCutLines, MAX_PREVIEW_SIDE_PX);
  }, [layout, showCutLines, photoVersion]);

  function selectPhoto(job: Job) {
    if (job.id === selected?.id) return;
    if (!getCachedPhoto(job.id)) setPhotoLoading(true);
    setSelected(job);
  }

  function applyColor(nextColor: string) {
    if (!originalPixelsRef.current || !preparedPhotoRef.current) return;
    setColor(nextColor);
    setColorEdited(true);
    setSaveNotice("");
    const ctx = preparedPhotoRef.current.getContext("2d");
    if (!ctx) return;
    const updated = applyBackgroundColor(originalPixelsRef.current, nextColor);
    ctx.putImageData(updated, 0, 0);
    setPhotoVersion((v) => v + 1);
  }

  function swapSheetOrientation() {
    setSheetWidthDraft(sheetHeightDraft);
    setSheetHeightDraft(sheetWidthDraft);
  }

  function getPrintFilename() {
    if (!layout || !photoMm) return "id-photo-print.png";
    return `id-photo-print-${layout.sheetWidthMm}x${layout.sheetHeightMm}mm-${photoMm.widthMm}x${photoMm.heightMm}mm-${layout.totalCount}p.png`;
  }

  async function buildFullPrintBlob(): Promise<Blob> {
    if (!layout || !preparedPhotoRef.current || layout.totalCount === 0) {
      throw new Error("无法导出打印版图片");
    }
    const offscreen = document.createElement("canvas");
    try {
      renderPrintSheet(offscreen, preparedPhotoRef.current, layout, showCutLines);
      const rawBlob = await new Promise<Blob | null>((resolve) => offscreen.toBlob(resolve, "image/png"));
      if (!rawBlob) throw new Error("无法导出打印版图片");
      const rawBytes = new Uint8Array(await rawBlob.arrayBuffer());
      const withDpi = embedPngDpi(rawBytes, layout.dpi);
      const outputBuffer = withDpi.buffer.slice(
        withDpi.byteOffset,
        withDpi.byteOffset + withDpi.byteLength,
      ) as ArrayBuffer;
      return new Blob([outputBuffer], { type: "image/png" });
    } finally {
      offscreen.width = 0;
      offscreen.height = 0;
    }
  }

  async function openZoomModal() {
    if (!canDownload) return;
    setDownloading(true);
    try {
      const blob = await buildFullPrintBlob();
      const url = URL.createObjectURL(blob);
      setModalPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return url;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "生成大图预览失败");
    } finally {
      setDownloading(false);
    }
  }

  const closeZoomModal = useCallback(() => {
    setModalPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
  }, []);

  async function handleSaveOrSharePrint() {
    if (!canDownload) return;
    setDownloading(true);
    setSaveNotice("");
    try {
      const finalBlob = await buildFullPrintBlob();
      const filename = getPrintFilename();
      if (shareSupported) {
        const result = await sharePngBlob(finalBlob, filename);
        if (result === "shared") {
          setSaveNotice("已调起系统分享 / 存储面板，已包含物理毫米 DPI 元数据。");
          return;
        }
        if (result === "cancelled") return;
        const url = URL.createObjectURL(finalBlob);
        setModalPreviewUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return url;
        });
        return;
      }
      downloadPngBlob(finalBlob, filename);
    } catch (err) {
      setError(err instanceof Error ? err.message : "导出打印版照片失败");
    } finally {
      setDownloading(false);
    }
  }

  async function handleDirectDownloadPrint() {
    if (!canDownload) return;
    setDownloading(true);
    try {
      const finalBlob = await buildFullPrintBlob();
      downloadPngBlob(finalBlob, getPrintFilename());
    } catch (err) {
      setError(err instanceof Error ? err.message : "导出打印版照片失败");
    } finally {
      setDownloading(false);
    }
  }

  const activePresetId =
    PRINT_SHEET_PRESETS.find((p) => String(p.widthMm) === sheetWidthDraft && String(p.heightMm) === sheetHeightDraft)?.id ||
    "custom";
  const maxAutoCount = layout ? Math.max(layout.countUpright, layout.countRotated) : 0;
  const fullEdgeFlush = Boolean(layout && layout.cols >= 2 && layout.rows >= 2);
  const canDownload = Boolean(!photoLoading && sourceResolution && sheetSizeValid && layout && layout.totalCount > 0 && !downloading);

  return (
    <AppShell>
      <div className="page-heading">
        <div>
          <div className="eyebrow">CONVENIENCE STORE PRINT</div>
          <h1>便利店打印排版。</h1>
          <p>自动按最多张数贴边排版，附带剪刀裁剪线，便利店直出即剪。</p>
        </div>
        {selected ? (
          <Link className="secondary-action" href={`/results?job=${encodeURIComponent(selected.id)}`}>
            <Icon name="chevron-left" size={18} />
            返回照片预览
          </Link>
        ) : (
          <Link className="secondary-action" href="/results">
            <Icon name="photo" size={18} />
            照片库
          </Link>
        )}
      </div>

      {error && (
        <div className="error" role="alert">
          {error}
          <button className="text-action" onClick={() => setRefreshKey((key) => key + 1)}>
            重试
          </button>
        </div>
      )}

      {loading && !selected ? (
        <div className="panel empty-state">
          <div className="spinner" />
          <p>正在加载高清证件照…</p>
        </div>
      ) : !selected || !photoMm ? (
        <div className="panel empty-state">
          <div className="empty-icon">
            <Icon name="printer" size={30} />
          </div>
          <h3>还没有可排版的证件照</h3>
          <p>请先制作并完成至少一张证件照，再来制作便利店打印版。</p>
          <Link className="secondary-action" href="/create">
            <Icon name="plus" size={17} />
            去制作证件照
          </Link>
        </div>
      ) : (
        <section className="results-layout">
          <aside className="panel result-selector" aria-busy={loading}>
            <div className="library-heading">
              <div>
                <h2>选择证件照</h2>
                <p className="muted">{pagination.total} 张可用照片</p>
              </div>
              <button
                className="icon-button"
                aria-label="刷新照片库"
                onClick={() => setRefreshKey((key) => key + 1)}
                disabled={loading}
              >
                <Icon name="refresh" size={17} />
              </button>
            </div>

            <div className="mobile-photo-strip" role="listbox" aria-label="选择打印证件照">
              {jobs.map((job, index) => {
                const active = selected.id === job.id;
                const num = String((pagination.page - 1) * pagination.pageSize + index + 1).padStart(2, "0");
                return (
                  <button
                    key={job.id}
                    type="button"
                    role="option"
                    aria-selected={active}
                    className={active ? "mobile-photo-pill active" : "mobile-photo-pill"}
                    onClick={() => selectPhoto(job)}
                    disabled={loading}
                  >
                    <small>#{num}</small>
                    <strong>
                      {job.width}×{job.height} {formatJobUnit(job.unit)}
                    </strong>
                  </button>
                );
              })}
            </div>

            <div className="result-list">
              {jobs.map((job, index) => (
                <button
                  key={job.id}
                  className={selected.id === job.id ? "result-item active" : "result-item"}
                  aria-pressed={selected.id === job.id}
                  onClick={() => selectPhoto(job)}
                  disabled={loading}
                >
                  <span className="result-photo-icon">
                    <Icon name="photo" size={22} />
                  </span>
                  <span>
                    <strong>
                      {job.width} × {job.height} {formatJobUnit(job.unit)}
                    </strong>
                    <small>
                      照片 {String((pagination.page - 1) * pagination.pageSize + index + 1).padStart(2, "0")} · 高清
                    </small>
                  </span>
                  {selected.id === job.id && <Icon name="check" size={17} />}
                </button>
              ))}
            </div>
            <Pagination data={pagination} onChange={setPage} disabled={loading} compact />
          </aside>

          <div className="panel result-editor print-editor">
            <div className="editor-head">
              <div>
                <h2>打印版预览</h2>
                <p>
                  单张 {photoMm.widthMm} × {photoMm.heightMm} mm
                  {photoMm.convertedFromPx ? "（由历史像素尺寸换算）" : ""} ·{" "}
                  {layout && layout.totalCount > 0
                    ? `共排版 ${layout.totalCount} 张（${layout.cols} 列 × ${layout.rows} 行）`
                    : "请调整相纸尺寸"}
                </p>
              </div>
              <span className="success-pill">
                <Icon name="scissors" size={14} />
                {fullEdgeFlush ? "四边贴边免裁" : "贴边排版"}
              </span>
            </div>

            <div className="print-workspace">
              <div className="photo-workspace">
                <div className={`canvas-stage print-sheet-stage ${photoLoading ? "loading" : "ready"}`}>
                  {photoLoading && (
                    <div className="preview-loading">
                      <div className="spinner" />
                      <span>正在生成高清排版预览…</span>
                    </div>
                  )}
                  {!photoLoading && (!sheetSizeValid || !layout || layout.totalCount === 0) ? (
                    <div className="print-stage-empty">
                      <Icon name="printer" size={28} />
                      <strong>
                        {!sheetSizeValid
                          ? "请输入有效的整张照片尺寸 (20–500 mm)"
                          : `整张尺寸小于单张证件照 (${photoMm.widthMm} × ${photoMm.heightMm} mm)`}
                      </strong>
                      <span>请增大相纸尺寸后查看排版效果。</span>
                    </div>
                  ) : (
                    <>
                      <canvas ref={sheetCanvasRef} aria-label="便利店打印版预览" />
                      {canDownload && (
                        <button
                          type="button"
                          className="stage-zoom-btn"
                          onClick={openZoomModal}
                          aria-label="放大预览或长按保存打印版"
                        >
                          <Icon name="expand" size={14} />
                          <span>放大 / 长按存图</span>
                        </button>
                      )}
                    </>
                  )}
                </div>

                <div className="print-specs">
                  <div>
                    <span>单张尺寸</span>
                    <strong>
                      {photoMm.widthMm} × {photoMm.heightMm} mm
                    </strong>
                  </div>
                  <div>
                    <span>相纸尺寸</span>
                    <strong>
                      {sheetSizeValid ? `${parsedSheetW} × ${parsedSheetH} mm` : "待输入"}
                    </strong>
                  </div>
                  <div>
                    <span>排版数量</span>
                    <strong>
                      {layout && layout.totalCount > 0 ? `${layout.totalCount} 张` : "0 张"}
                    </strong>
                  </div>
                  <div>
                    <span>输出画质</span>
                    <strong>
                      {layout ? `${layout.canvasWidthPx} × ${layout.canvasHeightPx} px` : "—"}
                    </strong>
                  </div>
                </div>
                <p className="resolution-note">
                  {layout && layout.totalCount > 0
                    ? `${layout.dpi} DPI 实体尺寸元数据 · ${fullEdgeFlush ? "上下左右四边均贴紧相纸边缘，只需沿虚线剪开内侧" : "照片贴紧相纸边角，减少外侧裁剪次数"}`
                    : sourceResolution
                      ? `源高清图 ${sourceResolution} px`
                      : "正在加载高清原图"}
                </p>
              </div>

              <div className="print-controls">
                <div className="print-control-group">
                  <div className="print-group-head">
                    <strong>整张照片尺寸 (mm)</strong>
                    <button
                      type="button"
                      className="text-action swap-button"
                      onClick={swapSheetOrientation}
                      title="交换相纸宽高"
                    >
                      <Icon name="swap" size={14} />
                      横竖互换
                    </button>
                  </div>

                  <div className="sheet-preset-pills" role="group" aria-label="常用相纸尺寸">
                    {PRINT_SHEET_PRESETS.map((preset) => {
                      const active = activePresetId === preset.id;
                      const label = preset.name.split(" · ")[0].replace(" (便利店默认)", "");
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          className={active ? "preset-chip active" : "preset-chip"}
                          aria-pressed={active}
                          onClick={() => {
                            setSheetWidthDraft(String(preset.widthMm));
                            setSheetHeightDraft(String(preset.heightMm));
                          }}
                        >
                          <span>{label}</span>
                          <small>{preset.widthMm}×{preset.heightMm}</small>
                        </button>
                      );
                    })}
                  </div>

                  <div className="dimension-inputs print-dimension-inputs">
                    <label>
                      宽度 <span>mm</span>
                      <input
                        aria-label="整张照片宽度 (mm)"
                        type="number"
                        step="0.1"
                        min="20"
                        max="500"
                        inputMode="decimal"
                        value={sheetWidthDraft}
                        onChange={(e) => setSheetWidthDraft(e.target.value)}
                        placeholder="89"
                      />
                    </label>
                    <span>×</span>
                    <label>
                      高度 <span>mm</span>
                      <input
                        aria-label="整张照片高度 (mm)"
                        type="number"
                        step="0.1"
                        min="20"
                        max="500"
                        inputMode="decimal"
                        value={sheetHeightDraft}
                        onChange={(e) => setSheetHeightDraft(e.target.value)}
                        placeholder="127"
                      />
                    </label>
                  </div>
                  {!sheetSizeValid && (
                    <p className="inline-warn">请输入 20～500 mm 的有效数字（最多 1 位小数）。</p>
                  )}
                </div>

                <div className="print-control-group">
                  <div className="print-group-head">
                    <strong>排列方式</strong>
                    <span className="muted">默认最多排列</span>
                  </div>
                  <div className="segmented-tabs" role="group" aria-label="排版方向">
                    <button
                      type="button"
                      className={mode === "auto" ? "active" : ""}
                      aria-pressed={mode === "auto"}
                      onClick={() => setMode("auto")}
                    >
                      自动最多
                      <small>{maxAutoCount} 张</small>
                    </button>
                    <button
                      type="button"
                      className={mode === "upright" ? "active" : ""}
                      aria-pressed={mode === "upright"}
                      onClick={() => setMode("upright")}
                    >
                      正向
                      <small>{layout?.countUpright ?? 0} 张</small>
                    </button>
                    <button
                      type="button"
                      className={mode === "rotated" ? "active" : ""}
                      aria-pressed={mode === "rotated"}
                      onClick={() => setMode("rotated")}
                    >
                      旋转 90°
                      <small>{layout?.countRotated ?? 0} 张</small>
                    </button>
                  </div>
                </div>

                <div className="print-control-group">
                  <label className="cutline-toggle">
                    <span>
                      <strong>裁剪辅助线</strong>
                      <small>仅绘制内侧虚线与边角对位线，方便剪刀直裁</small>
                    </span>
                    <input
                      type="checkbox"
                      checked={showCutLines}
                      onChange={(e) => setShowCutLines(e.target.checked)}
                    />
                  </label>
                </div>

                <div className="print-control-group">
                  <div className="print-group-head">
                    <strong>底色微调</strong>
                    <span className="muted">{colorEdited ? color.toUpperCase() : "沿用预览"}</span>
                  </div>
                  <div className="color-grid print-color-grid">
                    {PHOTO_COLORS.map(([name, value]) => (
                      <button
                        key={value}
                        type="button"
                        title={name}
                        aria-label={name}
                        aria-pressed={colorEdited && color === value}
                        className={colorEdited && color === value ? "color-swatch active" : "color-swatch"}
                        onClick={() => applyColor(value)}
                        disabled={photoLoading || !sourceResolution}
                      >
                        <i style={{ background: value }}>
                          {colorEdited && color === value && <Icon name="check" size={14} />}
                        </i>
                        <span>{name}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {saveNotice && <p className="edit-note">{saveNotice}</p>}

                <button
                  type="button"
                  className="primary-action download-action"
                  onClick={handleSaveOrSharePrint}
                  disabled={!canDownload}
                >
                  {downloading ? (
                    <>
                      <span className="button-spinner" />
                      正在生成 600 DPI 打印版…
                    </>
                  ) : shareSupported ? (
                    <>
                      <Icon name="share" size={18} />
                      保存打印版到相册 / 分享
                    </>
                  ) : (
                    <>
                      <Icon name="download" size={18} />
                      下载打印版照片
                    </>
                  )}
                </button>
                {shareSupported && (
                  <button
                    type="button"
                    className="text-action secondary-download-link"
                    onClick={handleDirectDownloadPrint}
                    disabled={!canDownload}
                  >
                    <Icon name="download" size={15} />
                    直接下载 PNG 文件
                  </button>
                )}
                <p className="download-note">
                  便利店打印提示：选择 L 判 (89×127mm)，勾选“原尺寸 / 不自动放大裁切”以保持精准尺寸。
                </p>
              </div>
            </div>
          </div>
        </section>
      )}

      {modalPreviewUrl && layout && photoMm && (
        <ImagePreviewModal
          url={modalPreviewUrl}
          title={`便利店打印版 · ${layout.sheetWidthMm}×${layout.sheetHeightMm} mm (${layout.totalCount} 张)`}
          subtitle={`${layout.canvasWidthPx} × ${layout.canvasHeightPx} px · ${layout.dpi} DPI · 长按图片存入相册`}
          onDownload={handleDirectDownloadPrint}
          onClose={closeZoomModal}
        />
      )}
    </AppShell>
  );
}
