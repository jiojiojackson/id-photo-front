"use client";

import { ChangeEvent, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import AppShell from "@/components/AppShell";
import Icon from "@/components/Icon";
import { ID_PHOTO_MM_PRESETS, parseMmDimension } from "@/lib/dimensions";

const MAX_IMAGE_DIMENSION = 2000;
const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
const IMAGE_EXT_RE = /\.(jpe?g|png|webp|heic|heif|bmp|gif|avif)$/i;

type SizeDraft = { width: string; height: string };

function formatBytes(bytes: number) {
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

function isSupportedImageFile(selected: File): boolean {
  return selected.type.startsWith("image/") || IMAGE_EXT_RE.test(selected.name);
}

async function decodeImageSource(
  file: File,
): Promise<{ source: CanvasImageSource; width: number; height: number; release: () => void }> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        release: () => bitmap.close(),
      };
    } catch {
      // Fall back to HTMLImageElement for iOS Safari formats where createImageBitmap fails.
    }
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.decoding = "async";
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("无法读取所选照片，请换一张 JPG 或 PNG 图片重试"));
      el.src = objectUrl;
    });
    return {
      source: img,
      width: img.naturalWidth,
      height: img.naturalHeight,
      release: () => URL.revokeObjectURL(objectUrl),
    };
  } catch (error) {
    URL.revokeObjectURL(objectUrl);
    throw error;
  }
}

async function compressImage(file: File): Promise<File> {
  const decoded = await decodeImageSource(file);
  let width = decoded.width;
  let height = decoded.height;
  if (width > MAX_IMAGE_DIMENSION || height > MAX_IMAGE_DIMENSION) {
    const scale = Math.min(MAX_IMAGE_DIMENSION / width, MAX_IMAGE_DIMENSION / height);
    width = Math.max(1, Math.round(width * scale));
    height = Math.max(1, Math.round(height * scale));
  }
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    decoded.release();
    throw new Error("浏览器不支持图片处理");
  }
  // Fill opaque white so transparent PNG uploads never render with black backgrounds in JPEG.
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(decoded.source, 0, 0, width, height);
  decoded.release();

  let quality = 0.92;
  let blob: Blob | null = null;
  for (let i = 0; i < 6; i += 1) {
    blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    if (!blob || blob.size <= MAX_UPLOAD_BYTES) break;
    quality -= 0.08;
  }
  canvas.width = 0;
  canvas.height = 0;
  if (!blob || blob.size > MAX_UPLOAD_BYTES) throw new Error("照片压缩后仍然超过 2 MB");
  return new File([blob], "id-photo-upload.jpg", { type: "image/jpeg", lastModified: Date.now() });
}

export default function CreatePage() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const [sizes, setSizes] = useState<SizeDraft[]>([
    { width: "25", height: "35" },
    { width: "30", height: "40" },
    { width: "35", height: "45" },
  ]);
  const [submitting, setSubmitting] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  function handleFile(selected: File) {
    if (!isSupportedImageFile(selected)) {
      setError("请选择 JPG、PNG、HEIC 或其他常见图片格式");
      return;
    }
    if (preview) URL.revokeObjectURL(preview);
    setFile(selected);
    setPreview(URL.createObjectURL(selected));
    setError("");
  }

  function onFileChange(e: ChangeEvent<HTMLInputElement>) {
    const selected = e.target.files?.[0];
    if (selected) handleFile(selected);
  }

  function onDrop(e: React.DragEvent<HTMLButtonElement>) {
    e.preventDefault();
    setDragActive(false);
    const selected = e.dataTransfer.files?.[0];
    if (selected) handleFile(selected);
  }

  function setSize(index: number, key: keyof SizeDraft, value: string) {
    setSizes((current) => current.map((s, i) => (i === index ? { ...s, [key]: value } : s)));
  }

  function applyPreset(index: number, width: number, height: number) {
    setSizes((current) => current.map((s, i) => (i === index ? { width: String(width), height: String(height) } : s)));
  }

  function togglePresetChip(width: number, height: number) {
    const wStr = String(width);
    const hStr = String(height);
    setSizes((current) => {
      const existingIndex = current.findIndex((s) => s.width === wStr && s.height === hStr);
      if (existingIndex >= 0) {
        if (current.length <= 1) return current;
        return current.filter((_, i) => i !== existingIndex);
      }
      if (current.length >= 10) return current;
      return [...current, { width: wStr, height: hStr }];
    });
  }

  async function submitJobs() {
    if (!file) {
      setError("请先选择照片");
      return;
    }
    const parsed = sizes.map((s) => ({ width: parseMmDimension(s.width), height: parseMmDimension(s.height) }));
    if (parsed.some((s) => s.width === null || s.height === null)) {
      setError("尺寸必须是 10～300 mm 的整数。输入框可以删除后重新输入，提交前必须填写有效数字。");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      const compressed = await compressImage(file);
      const form = new FormData();
      form.append("image", compressed);
      form.append("sizes", JSON.stringify(parsed));
      form.append("unit", "mm");
      form.append("dpi", "300");
      const response = await fetch("/api/jobs/submit", { method: "POST", body: form });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.error || `提交失败 (${response.status})`);
      router.push("/jobs");
    } catch (err) {
      setError(err instanceof Error ? err.message : "提交任务失败");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AppShell>
      <div className="page-heading">
        <div>
          <div className="eyebrow">PORTRAIT STUDIO</div>
          <h1>一张好照片，<br className="mobile-break" />从这里开始。</h1>
          <p>上传人像，选择毫米尺寸。按比例提取最高像素输出。</p>
        </div>
        <span className="quality-badge"><Icon name="sparkles" /> 高清输出</span>
      </div>
      <section className="create-layout">
        <div className="panel upload-panel">
          <div className="section-title">
            <span className="step-number">1</span>
            <div>
              <h2>选择照片</h2>
              <p>正面人像，光线均匀效果更好</p>
            </div>
          </div>
          <button
            type="button"
            aria-label={preview ? "更换照片" : "上传照片"}
            className={`upload-zone ${dragActive ? "drag-active" : ""} ${preview ? "has-preview" : ""}`}
            onClick={() => fileInputRef.current?.click()}
            onDragOver={(e) => { e.preventDefault(); setDragActive(true); }}
            onDragLeave={() => setDragActive(false)}
            onDrop={onDrop}
          >
            {preview ? (
              <>
                <img src={preview} alt="已选择的人像照片" />
                <span className="upload-change"><Icon name="refresh" size={16} />更换照片</span>
              </>
            ) : (
              <>
                <div className="portrait-illustration" aria-hidden="true">
                  <div className="portrait-card">
                    <svg viewBox="0 0 120 150" fill="none">
                      <rect width="120" height="150" rx="8" fill="#eaf2fb" />
                      <circle cx="60" cy="52" r="22" fill="#b5cbe4" />
                      <path d="M20 135v-18a40 40 0 0 1 80 0v18" fill="#b5cbe4" />
                      <path d="M34 12h52" stroke="white" strokeWidth="3" strokeLinecap="round" />
                    </svg>
                  </div>
                  <span className="illustration-plus"><Icon name="plus" size={22} /></span>
                </div>
                <strong>点击拍照或从相册选择</strong>
                <small className="upload-hint-desktop">支持直接拖拽照片到此区域</small>
                <span className="upload-formats">支持 iPhone 实况/HEIC、JPG、PNG</span>
              </>
            )}
          </button>
          <input ref={fileInputRef} type="file" accept="image/*" hidden onChange={onFileChange} />
          {file ? (
            <div className="file-meta">
              <Icon name="check" size={16} />
              <span>{file.name}</span>
              <small>{formatBytes(file.size)}</small>
            </div>
          ) : (
            <p className="photo-tip"><Icon name="photo" size={17} /> 建议正面平视镜头，露出完整头部和肩部。</p>
          )}
        </div>

        <div className="panel size-panel">
          <div className="section-title">
            <span className="step-number">2</span>
            <div>
              <h2>设置尺寸比例</h2>
              <p>点选常用规格，或自定义毫米尺寸</p>
            </div>
          </div>

          <div className="preset-chip-strip" role="group" aria-label="快捷常用证件照尺寸">
            {ID_PHOTO_MM_PRESETS.map((preset) => {
              const selectedChip = sizes.some((s) => s.width === String(preset.width) && s.height === String(preset.height));
              const shortTitle = preset.name.split(" · ")[0];
              return (
                <button
                  key={preset.name}
                  type="button"
                  className={selectedChip ? "preset-chip active" : "preset-chip"}
                  aria-pressed={selectedChip}
                  onClick={() => togglePresetChip(preset.width, preset.height)}
                >
                  <span>{shortTitle}</span>
                  <small>{preset.width}×{preset.height}</small>
                </button>
              );
            })}
          </div>

          <div className="size-list">
            {sizes.map((size, index) => (
              <div className="size-card" key={index}>
                <div className="size-card-head">
                  <strong>尺寸 {String(index + 1).padStart(2, "0")}</strong>
                  <div>
                    <select
                      aria-label={`尺寸 ${index + 1} 预设`}
                      value={
                        ID_PHOTO_MM_PRESETS.some((p) => String(p.width) === size.width && String(p.height) === size.height)
                          ? `${size.width}x${size.height}`
                          : "custom"
                      }
                      onChange={(e) => {
                        const p = ID_PHOTO_MM_PRESETS.find((item) => `${item.width}x${item.height}` === e.target.value);
                        if (p) applyPreset(index, p.width, p.height);
                      }}
                    >
                      <option value="custom">自定义</option>
                      {ID_PHOTO_MM_PRESETS.map((p) => (
                        <option key={p.name} value={`${p.width}x${p.height}`}>{p.name}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="icon-button remove-size"
                      aria-label={`移除尺寸 ${index + 1}`}
                      disabled={sizes.length === 1}
                      onClick={() => setSizes((current) => current.filter((_, i) => i !== index))}
                    >
                      <Icon name="close" size={16} />
                    </button>
                  </div>
                </div>
                <div className="dimension-inputs">
                  <label>
                    宽度 <span>mm</span>
                    <input
                      aria-label={`尺寸 ${index + 1} 宽度`}
                      type="number"
                      min="10"
                      max="300"
                      inputMode="numeric"
                      value={size.width}
                      onChange={(e) => setSize(index, "width", e.target.value)}
                      placeholder="宽度"
                    />
                  </label>
                  <span>×</span>
                  <label>
                    高度 <span>mm</span>
                    <input
                      aria-label={`尺寸 ${index + 1} 高度`}
                      type="number"
                      min="10"
                      max="300"
                      inputMode="numeric"
                      value={size.height}
                      onChange={(e) => setSize(index, "height", e.target.value)}
                      placeholder="高度"
                    />
                  </label>
                </div>
              </div>
            ))}
          </div>

          <button
            type="button"
            className="add-size"
            disabled={sizes.length >= 10}
            onClick={() => setSizes((current) => [...current, { width: "25", height: "35" }])}
          >
            <Icon name="plus" size={17} />
            {sizes.length >= 10 ? "已添加 10 个尺寸" : "添加一个尺寸"}
          </button>
          <p className="field-note">输入 10–300 mm 的整数。实际按所选尺寸比例提取最高像素生成高清照片。</p>
        </div>
      </section>

      {error && <div className="error" role="alert">{error}</div>}

      <div className="action-bar">
        <div>
          <strong>{file ? `将生成 ${sizes.length} 张证件照` : "选择照片，即可开始"}</strong>
          <span>生成后可自由换底色，或一键排便利店打印版</span>
        </div>
        <button className="primary-action" onClick={submitJobs} disabled={!file || submitting}>
          {submitting ? <><span className="button-spinner" />正在提交…</> : <>创建照片 <Icon name="arrow-right" size={18} /></>}
        </button>
      </div>
    </AppShell>
  );
}
