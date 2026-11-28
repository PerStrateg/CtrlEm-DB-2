export const filesPolicy = {
  /** CtrlEm gallery and website-image preparation target; Local Upload uses each host’s maxUploadBytes. */
  maxUploadBytes: 4.5 * 1024 * 1024, capacity: 20, thumbnailSize: 256,
  cardSize: 128, gap: 10, overscanRows: 2, chunkBytes: 512 * 1024,
  processTimeoutMs: 5 * 60_000, progressIntervalMs: 100,
  // Single-frame sources skip the codec when they already fit; nothing else runs before the first pass.
  qualitySteps: [90, 80, 65], paletteSteps: [256, 128, 64],
  resizeFactor: 0.8, maxResizeSteps: 12,
  galleryReadMs: 15_000, uploadMs: 120_000,
  /** When false, Local Upload stores GIF originals without ImageMagick reduction. */
  localUploadGifOptimization: false,
  /** When false, Local Upload stores oversized originals without resize/re-encode. */
  localUploadOversizedOptimization: false,
};
export const filesAccept = '.jpg,.jpeg,.png,.gif,.webp,.bmp,.avif,.tif,.tiff';
export const localUploadHostIds = ['litterbox', 'tmper', 'tmpfilelink', 'tmpfiles', 'imglink'] as const;
export type LocalUploadHostId = typeof localUploadHostIds[number];
export const defaultLocalUploadHost: LocalUploadHostId = 'litterbox';
export const localUploadHosts: Record<LocalUploadHostId, { label: string; hint: string; reuseMs: number; recommended?: boolean }> = {
  litterbox: { label: 'Litterbox', hint: 'Expires after 24 hours', reuseMs: 23 * 60 * 60 * 1000, recommended: true },
  tmper: { label: 'tmper', hint: 'Expires after about 1 hour', reuseMs: 50 * 60 * 1000 },
  tmpfilelink: { label: 'tmpfile.link', hint: 'Expires after 7 days', reuseMs: 6 * 24 * 60 * 60 * 1000 },
  tmpfiles: { label: 'tmpfiles.org', hint: 'Expires after 48 hours', reuseMs: 47 * 60 * 60 * 1000 },
  imglink: { label: 'ImgLink', hint: 'Expires after 24 hours', reuseMs: 23 * 60 * 60 * 1000 },
};
export function isLocalUploadHostId(value: string | undefined): value is LocalUploadHostId {
  return value !== undefined && (localUploadHostIds as readonly string[]).includes(value);
}
export function normalizeFilesSnapshot(state: FilesSnapshot): FilesSnapshot {
  if (!isLocalUploadHostId(state.host)) state.host = defaultLocalUploadHost;
  return state;
}
export type FilePart = 'original' | 'preview' | 'prepared';
export interface LocalImage {
  id: string; name: string; path: string; mime: string; size: number; order: number;
  hostedUrl?: string; hostedHost?: LocalUploadHostId; hostedAt?: number; animated?: boolean;
}
export interface FilesSnapshot {
  generation: string; items: LocalImage[]; previews: boolean; interval: number; selected?: string; host: LocalUploadHostId;
}
export function localUploadHostOptionLabel(id: LocalUploadHostId): string {
  const host = localUploadHosts[id];
  return host.recommended ? `${host.label} (recommended)` : host.label;
}
export function canReuseHostedUrl(item: LocalImage, host: LocalUploadHostId, now = Date.now()): boolean {
  if (!item.hostedUrl || item.hostedHost !== host || item.hostedAt === undefined) return false;
  return now - item.hostedAt < localUploadHosts[host].reuseMs;
}
export interface NativeUpload { id: string; originalName: string; mimeType: string; fileSize: number; createdAt: string; url: string }
export interface FilesGallery { uploads: NativeUpload[]; error?: string }
export interface FileProgress {
  id: string;
  stage: 'preparing' | 'uploading';
  phase?: 'decoding' | 'frames' | 'resizing' | 'palette' | 'optimizing' | 'encoding' | 'storing';
  attempt?: number;
  frame?: number;
  frames?: number;
  percent?: number;
}
export interface FilesProgressSnapshot { revision: number; items: FileProgress[] }
export type ImagePreparationProgress = Pick<FileProgress, 'phase' | 'percent' | 'attempt' | 'frame' | 'frames'>;
export const initialFiles = (): FilesSnapshot => ({
  generation: crypto.randomUUID(), items: [], previews: true, interval: 3, host: defaultLocalUploadHost,
});
