import { NativeEventEmitter, NativeModules, Platform } from 'react-native';

export type NativeVoiceEvent =
  | { type: 'loaded'; url: string; duration: number }
  | { type: 'progress'; url: string; position: number }
  | { type: 'buffering'; url: string; buffering: boolean }
  | { type: 'ended'; url: string }
  | { type: 'error'; url: string; message?: string };

const nativeMod = Platform.OS === 'ios' ? NativeModules.NativeVoicePlayer : null;
const emitter = nativeMod ? new NativeEventEmitter(nativeMod) : null;

export function isNativeVoicePlayerAvailable(): boolean {
  return Platform.OS === 'ios' && Boolean(nativeMod?.play);
}

export function subscribeNativeVoiceEvents(
  listener: (event: NativeVoiceEvent) => void,
): () => void {
  if (!emitter) return () => {};
  const sub = emitter.addListener('NativeVoicePlayer:event', (payload: NativeVoiceEvent) => {
    if (payload && typeof payload.type === 'string') {
      listener(payload);
    }
  });
  return () => sub.remove();
}

export function nativeVoicePlay(
  url: string,
  headers: Record<string, string>,
  seekSeconds: number,
  rate: number,
): void {
  nativeMod?.play?.(url, headers, seekSeconds, rate);
}

export function nativeVoicePause(): void {
  nativeMod?.pause?.();
}

export function nativeVoiceResume(): void {
  nativeMod?.resume?.();
}

export function nativeVoiceSeek(seconds: number): void {
  nativeMod?.seek?.(seconds);
}

export function nativeVoiceSetRate(rate: number): void {
  nativeMod?.setRate?.(rate);
}

export function nativeVoiceStop(): void {
  nativeMod?.stop?.();
}
