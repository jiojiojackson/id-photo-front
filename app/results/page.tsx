"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import AppShell from "@/components/AppShell";
import Icon from "@/components/Icon";
import ImagePreviewModal from "@/components/ImagePreviewModal";
import Pagination, { emptyPagination, type PaginationData } from "@/components/Pagination";
import { formatJobUnit } from "@/lib/dimensions";
import { canSharePngFiles, downloadPngBlob, sharePngBlob } from "@/lib/ios-save";
import { PHOTO_COLORS, applyBackgroundColor } from "@/lib/photo-background";
import { getCachedPhoto, setCachedPhoto } from "@/lib/photo-cache";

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

export default function ResultsPage() {
  const router = useRouter();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const originalPixelsRef = useRef<ImageData | null>(null);
  const loadVersionRef = useRef(0);
  const rafColorRef = useRef<number | null>(null);
  const pendingColorRef = useRef<string | null>(null);

  const [jobs, setJobs] = useState<Job[]>([]);
  const [selected, setSelected] = useState<Job | null>(null);
  const [color, setColor] = useState("#ffffff");
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState("");
  const [saveNotice, setSaveNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const [shareSupported, setShareSupported] = useState(false);
  const [modalPreviewUrl, setModalPreviewUrl] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState<PaginationData>(emptyPagination(6));
  const [refreshKey, setRefreshKey] = useState(0);
  const [resolution, setResolution] = useState("");
  const initialFocus = useRef(true);

  useEffect(() => {
    setShareSupported(canSharePngFiles());
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const initialId = initialFocus.current ? new URLSearchParams(window.location.search).get("job") || "" : "";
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
        if (!response.ok) throw new Error(data?.error || `读取结果失败 (${response.status})`);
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
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "读取结果失败");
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
      if (rafColorRef.current !== null) cancelAnimationFrame(rafColorRef.current);
    },
    [],
  );

  useEffect(
    () => () => {
      if (modalPreviewUrl) URL.revokeObjectURL(modalPreviewUrl);
    },
    [modalPreviewUrl],
  );

  useEffect(() => {
    if (!selected) return;
    const loadVersion = ++loadVersionRef.current;
    setEditing(false);
    setSaveNotice("");
    setColor("#ffffff");
    setResolution("");
    originalPixelsRef.current = null;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const cached = getCachedPhoto(selected.id);
    if (cached) {
      canvas.width = cached.width;
      canvas.height = cached.height;
      const ctx = canvas.getContext("2d");
      if (ctx) ctx.putImageData(cached, 0, 0);
      originalPixelsRef.current = cached;
      setResolution(`${cached.width} × ${cached.height}`);
      setPreviewLoading(false);
      return;
    }

    setPreviewLoading(true);
    canvas.width = 0;
    canvas.height = 0;
    const image = new Image();
    image.decoding = "async";
    image.onload = () => {
      if (loadVersion !== loadVersionRef.current) return;
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      setResolution(`${image.naturalWidth} × ${image.naturalHeight}`);
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.drawImage(image, 0, 0);
        const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
        originalPixelsRef.current = pixels;
        setCachedPhoto(selected.id, pixels);
      }
      setPreviewLoading(false);
    };
    image.onerror = () => {
      if (loadVersion === loadVersionRef.current) {
        setPreviewLoading(false);
        setError("结果图片加载失败，请重试");
      }
    };
    image.src = `/api/jobs/image?jobId=${encodeURIComponent(selected.id)}`;
    return () => {
      loadVersionRef.current++;
      image.onload = null;
      image.onerror = null;
    };
  }, [selected?.id]);

  function selectResult(job: Job) {
    if (job.id === selected?.id) return;
    if (!getCachedPhoto(job.id)) setPreviewLoading(true);
    setSelected(job);
  }

  function applyColorImmediate(nextColor: string) {
    if (!selected || !canvasRef.current || !originalPixelsRef.current) return;
    setColor(nextColor);
    setEditing(true);
    setSaveNotice("");
    const ctx = canvasRef.current.getContext("2d");
    if (!ctx) return;
    const pixels = applyBackgroundColor(originalPixelsRef.current, nextColor);
    ctx.putImageData(pixels, 0, 0);
  }

  function applyColorThrottled(nextColor: string) {
    setColor(nextColor);
    setEditing(true);
    setSaveNotice("");
    pendingColorRef.current = nextColor;
    if (rafColorRef.current !== null) return;
    rafColorRef.current = requestAnimationFrame(() => {
      rafColorRef.current = null;
      const target = pendingColorRef.current;
      if (!target || !canvasRef.current || !originalPixelsRef.current) return;
      const ctx = canvasRef.current.getContext("2d");
      if (!ctx) return;
      ctx.putImageData(applyBackgroundColor(originalPixelsRef.current, target), 0, 0);
    });
  }

  function getFilename() {
    if (!selected) return "id-photo.png";
    const unit = formatJobUnit(selected.unit);
    return `id-photo-${selected.width}x${selected.height}${unit}.png`;
  }

  async function exportCurrentBlob(): Promise<Blob | null> {
    const canvas = canvasRef.current;
    if (!canvas || !selected) return null;
    return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  }

  async function openZoomModal() {
    const blob = await exportCurrentBlob();
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    setModalPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return url;
    });
  }

  const closeZoomModal = useCallback(() => {
    setModalPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
  }, []);

  async function handleSaveOrShare() {
    if (saving || !selected) return;
    setSaving(true);
    setSaveNotice("");
    try {
      const blob = await exportCurrentBlob();
      if (!blob) return;
      const filename = getFilename();
      if (shareSupported) {
        const result = await sharePngBlob(blob, filename);
        if (result === "shared") {
          setSaveNotice("已调起系统分享 / 存储面板。");
          return;
        }
        if (result === "cancelled") return;
        // Fallback to in-app long-press preview modal on iOS standalone if share failed.
        const url = URL.createObjectURL(blob);
        setModalPreviewUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return url;
        });
        return;
      }
      downloadPngBlob(blob, filename);
    } finally {
      setSaving(false);
    }
  }

  async function handleDirectDownload() {
    if (saving || !selected) return;
    setSaving(true);
    try {
      const blob = await exportCurrentBlob();
      if (!blob) return;
      downloadPngBlob(blob, getFilename());
    } finally {
      setSaving(false);
    }
  }

  function goToPrint() {
    if (!selected) return;
    const bgQuery = editing ? `&bg=${encodeURIComponent(color.slice(1))}` : "";
    router.push(`/print?job=${encodeURIComponent(selected.id)}${bgQuery}`);
  }

  return (
    <AppShell>
      <div className="page-heading">
        <div>
          <div className="eyebrow">YOUR PHOTO LIBRARY</div>
          <h1>你的高清照片。</h1>
          <p>实时切换背景颜色，一键存图或制作便利店打印版。</p>
        </div>
        <Link className="secondary-action" href="/create">
          <Icon name="plus" size={18} />
          制作新照片
        </Link>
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
          <p>正在打开照片库…</p>
        </div>
      ) : !selected ? (
        <div className="panel empty-state">
          <div className="empty-icon">
            <Icon name="photo" size={30} />
          </div>
          <h3>你的照片，即将到来</h3>
          <p>任务完成后，高清照片会出现在这里。</p>
          <Link className="secondary-action" href="/jobs">
            查看任务
            <Icon name="arrow-right" size={17} />
          </Link>
        </div>
      ) : (
        <section className="results-layout">
          <aside className="panel result-selector" aria-busy={loading}>
            <div className="library-heading">
              <div>
                <h2>照片库</h2>
                <p className="muted">{pagination.total} 张高清照片</p>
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

            <div className="mobile-photo-strip" role="listbox" aria-label="选择证件照">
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
                    onClick={() => selectResult(job)}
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
                  onClick={() => selectResult(job)}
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

          <div className="panel result-editor">
            <div className="editor-head">
              <div>
                <h2>照片预览</h2>
                <p>
                  证件照尺寸 {selected.width} × {selected.height} {formatJobUnit(selected.unit)} · 按比例提取最高像素
                </p>
              </div>
              <span className="success-pill">
                <Icon name="check" size={14} />
                已完成
              </span>
            </div>

            <div className="editor-workspace">
              <div className="photo-workspace">
                <div className={`canvas-stage ${previewLoading ? "loading" : "ready"}`}>
                  {previewLoading && (
                    <div className="preview-loading">
                      <div className="spinner" />
                      <span>正在打开高清照片…</span>
                    </div>
                  )}
                  <canvas ref={canvasRef} aria-label="证件照预览" />
                  {!previewLoading && resolution && (
                    <button
                      type="button"
                      className="stage-zoom-btn"
                      onClick={openZoomModal}
                      aria-label="放大预览或长按保存照片"
                    >
                      <Icon name="expand" size={14} />
                      <span>放大 / 长按存图</span>
                    </button>
                  )}
                </div>
                <p className="resolution-note">
                  {resolution ? `${resolution} px · 高清原图` : "正在加载原图"}
                </p>
              </div>

              <div className="color-tools">
                <div className="tool-title">
                  <strong>背景颜色</strong>
                  <span>选择喜欢的底色</span>
                </div>
                <div className="color-grid">
                  {PHOTO_COLORS.map(([name, value]) => (
                    <button
                      key={value}
                      type="button"
                      title={name}
                      aria-label={name}
                      aria-pressed={color === value}
                      className={color === value ? "color-swatch active" : "color-swatch"}
                      onClick={() => applyColorImmediate(value)}
                      disabled={previewLoading || !resolution}
                    >
                      <i style={{ background: value }}>{color === value && <Icon name="check" size={16} />}</i>
                      <span>{name}</span>
                    </button>
                  ))}
                </div>
                <label className="custom-color">
                  <span>自定义</span>
                  <code>{color.toUpperCase()}</code>
                  <input
                    aria-label="自定义背景颜色"
                    type="color"
                    value={color}
                    onChange={(e) => applyColorThrottled(e.target.value)}
                    disabled={previewLoading || !resolution}
                  />
                </label>
                <p className="edit-note">
                  {saveNotice || (editing ? "背景已更新，可以保存或制作打印版。" : "选定背景色，即时查看效果。")}
                </p>
                <button
                  type="button"
                  className="primary-action download-action"
                  onClick={handleSaveOrShare}
                  disabled={previewLoading || !resolution || saving}
                >
                  {saving ? (
                    <>
                      <span className="button-spinner" />
                      正在准备高清图…
                    </>
                  ) : shareSupported ? (
                    <>
                      <Icon name="share" size={18} />
                      保存到相册 / 分享
                    </>
                  ) : (
                    <>
                      <Icon name="download" size={18} />
                      下载高清照片
                    </>
                  )}
                </button>
                <button
                  type="button"
                  className="secondary-action print-entry-action"
                  onClick={goToPrint}
                  disabled={previewLoading || !resolution}
                >
                  <Icon name="printer" size={18} />
                  制作打印版照片
                </button>
                {shareSupported && (
                  <button
                    type="button"
                    className="text-action secondary-download-link"
                    onClick={handleDirectDownload}
                    disabled={previewLoading || !resolution || saving}
                  >
                    <Icon name="download" size={15} />
                    直接下载 PNG 文件
                  </button>
                )}
                <p className="download-note">
                  {shareSupported ? "在分享面板点「存储图像」即可存入系统相册" : "PNG 格式 · 保留高清画质"}
                </p>
              </div>
            </div>
          </div>
        </section>
      )}

      {modalPreviewUrl && selected && (
        <ImagePreviewModal
          url={modalPreviewUrl}
          title={`${selected.width} × ${selected.height} ${formatJobUnit(selected.unit)} 高清证件照`}
          subtitle={resolution ? `${resolution} px · 长按图片存入相册` : undefined}
          onDownload={handleDirectDownload}
          onClose={closeZoomModal}
        />
      )}
    </AppShell>
  );
}
