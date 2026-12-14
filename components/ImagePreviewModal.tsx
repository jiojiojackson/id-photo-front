"use client";

import { useEffect } from "react";
import Icon from "./Icon";

export default function ImagePreviewModal({
  url,
  title,
  subtitle,
  onDownload,
  onClose,
}: {
  url: string;
  title: string;
  subtitle?: string;
  onDownload?: () => void;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [onClose]);

  return (
    <div
      className="preview-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="preview-modal-sheet">
        <div className="preview-modal-head">
          <div>
            <strong>{title}</strong>
            <span>{subtitle || "长按图片可选择「存储到“照片”」"}</span>
          </div>
          <button type="button" className="icon-button preview-modal-close" aria-label="关闭大图预览" onClick={onClose}>
            <Icon name="close" size={20} />
          </button>
        </div>
        <div className="preview-modal-body">
          <img src={url} alt={title} />
        </div>
        <div className="preview-modal-foot">
          <p>iPhone / iPad 长按上方照片即可直接存入系统相册</p>
          {onDownload && (
            <button type="button" className="secondary-action preview-modal-download" onClick={onDownload}>
              <Icon name="download" size={16} />
              下载 PNG 文件
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
