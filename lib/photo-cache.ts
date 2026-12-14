const MAX_CACHED_PHOTOS = 4;

const photoCache = new Map<string, ImageData>();

export function getCachedPhoto(jobId: string): ImageData | null {
  const hit = photoCache.get(jobId);
  if (!hit) return null;
  // Refresh LRU recency order.
  photoCache.delete(jobId);
  photoCache.set(jobId, hit);
  return hit;
}

export function setCachedPhoto(jobId: string, pixels: ImageData): void {
  if (photoCache.has(jobId)) {
    photoCache.delete(jobId);
  } else if (photoCache.size >= MAX_CACHED_PHOTOS) {
    const oldestKey = photoCache.keys().next().value;
    if (oldestKey !== undefined) photoCache.delete(oldestKey);
  }
  photoCache.set(jobId, pixels);
}

export function clearCachedPhotos(): void {
  photoCache.clear();
}
