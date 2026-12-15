import { NativeModules, Platform } from 'react-native';

export interface SnapshotResult {
  fileUri: string;
  contentUri: string;
  filename: string;
  width: number;
  height: number;
}

type NativeVideoSnapshot = {
  captureVideoFrame(viewTag: number, filenameHint: string): Promise<SnapshotResult>;
  captureViewBitmap(
    viewTag: number,
    filenameHint: string,
    saveToGallery: boolean,
  ): Promise<SnapshotResult>;
  generateVideoThumbnail?(videoUri: string): Promise<string>;
};

const native: NativeVideoSnapshot | undefined =
  Platform.OS === 'android' || Platform.OS === 'ios'
    ? (NativeModules as any).VideoSnapshot
    : undefined;

export const isVideoSnapshotAvailable = !!native;

const videoThumbMemoryCache = new Map<string, string>();
const videoThumbInFlight = new Map<string, Promise<string>>();

export function getCachedVideoThumbnail(videoUri: string): string {
  const key = String(videoUri || '').trim();
  return key ? videoThumbMemoryCache.get(key) || '' : '';
}

export async function generateVideoThumbnail(videoUri: string): Promise<string> {
  const key = String(videoUri || '').trim();
  if (!key || !native?.generateVideoThumbnail) return '';
  const hit = videoThumbMemoryCache.get(key);
  if (hit) return hit;
  const inflight = videoThumbInFlight.get(key);
  if (inflight) return inflight;
  const promise = native
    .generateVideoThumbnail(key)
    .then((res) => {
      const uri = String(res || '').trim();
      if (uri) videoThumbMemoryCache.set(key, uri);
      return uri;
    })
    .catch(() => '')
    .finally(() => {
      videoThumbInFlight.delete(key);
    });
  videoThumbInFlight.set(key, promise);
  return promise;
}

export async function captureVideoFrame(
  viewTag = 0,
  filenameHint = 'yaya_shot',
): Promise<SnapshotResult> {
  if (!native) throw new Error('当前平台不支持原生纯净截图');
  return native.captureVideoFrame(Number(viewTag) || 0, String(filenameHint || 'yaya_shot'));
}

export async function captureViewBitmap(
  viewTag: number,
  filenameHint = 'yaya_card',
  saveToGallery = true,
): Promise<SnapshotResult> {
  if (!native) throw new Error('当前平台不支持原生视图截图');
  if (!viewTag || viewTag <= 0) throw new Error('视图尚未就绪');
  return native.captureViewBitmap(
    Number(viewTag),
    String(filenameHint || 'yaya_card'),
    Boolean(saveToGallery),
  );
}
