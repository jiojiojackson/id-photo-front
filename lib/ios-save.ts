let cachedCanShareFiles: boolean | null = null;

export function canSharePngFiles(): boolean {
  if (cachedCanShareFiles !== null) return cachedCanShareFiles;
  if (typeof navigator === "undefined" || typeof File === "undefined") return false;
  if (typeof navigator.share !== "function" || typeof navigator.canShare !== "function") {
    cachedCanShareFiles = false;
    return false;
  }
  try {
    const probe = new File([new Uint8Array([137, 80, 78, 71])], "photo.png", { type: "image/png" });
    cachedCanShareFiles = navigator.canShare({ files: [probe] });
  } catch {
    cachedCanShareFiles = false;
  }
  return cachedCanShareFiles;
}

export function isIosSafariBrowser(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") return false;
  const nav = navigator as Navigator & { standalone?: boolean };
  const isStandalone = Boolean(nav.standalone) || window.matchMedia?.("(display-mode: standalone)").matches;
  if (isStandalone) return false;

  const ua = navigator.userAgent || "";
  const isIosDevice =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (!isIosDevice) return false;

  const isSafari = /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|MicroMessenger|QQ\//i.test(ua);
  return isSafari;
}

export async function sharePngBlob(blob: Blob, filename: string): Promise<"shared" | "cancelled" | "fallback"> {
  if (!canSharePngFiles()) return "fallback";
  try {
    const file = new File([blob], filename, { type: "image/png", lastModified: Date.now() });
    await navigator.share({ files: [file], title: filename });
    return "shared";
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      return "cancelled";
    }
    return "fallback";
  }
}

export function downloadPngBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
