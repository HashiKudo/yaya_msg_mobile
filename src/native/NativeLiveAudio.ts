import { useEffect, useRef } from 'react';
import { NativeEventEmitter, NativeModules, Platform } from 'react-native';
import { isRtmpUrl } from '../player/resolve/streamResolver';

export type NativeLiveAudioEvent =
  | { type: 'buffering'; sessionId: number; url: string; buffering: boolean }
  | { type: 'playing'; sessionId: number; url: string }
  | { type: 'ended'; sessionId: number; url: string }
  | { type: 'error'; sessionId: number; url: string; message?: string };

const nativeMod = Platform.OS === 'ios' ? NativeModules.NativeLiveAudio : null;
const emitter = nativeMod ? new NativeEventEmitter(nativeMod) : null;

let nextSessionId = 1;

export function isNativeLiveAudioAvailable(): boolean {
  return Platform.OS === 'ios' && Boolean(nativeMod?.play);
}

export function isNativeLiveAudioSupportedUrl(url: string | null | undefined): boolean {
  if (!isNativeLiveAudioAvailable() || !url) return false;
  const lower = url.trim().toLowerCase();
  if (!lower) return false;
  return isRtmpUrl(lower) || lower.includes('.flv');
}

export interface NativeLiveAudioHostProps {
  url: string;
  paused?: boolean;
  muted?: boolean;
  retryNonce?: number;
  onBuffering?: (buffering: boolean) => void;
  onPlaying?: () => void;
  onError?: (message: string) => void;
  onEnded?: () => void;
}

export function NativeLiveAudioHost({
  url,
  paused = false,
  muted = false,
  retryNonce = 0,
  onBuffering,
  onPlaying,
  onError,
  onEnded,
}: NativeLiveAudioHostProps) {
  const sessionIdRef = useRef<number>(0);
  if (sessionIdRef.current === 0) {
    sessionIdRef.current = nextSessionId++;
  }
  const startedRef = useRef(false);
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  const cbRef = useRef({ onBuffering, onPlaying, onError, onEnded });
  cbRef.current = { onBuffering, onPlaying, onError, onEnded };

  useEffect(() => {
    if (!emitter) return undefined;
    const myId = sessionIdRef.current;
    const sub = emitter.addListener('NativeLiveAudio:event', (ev: NativeLiveAudioEvent) => {
      if (!ev || ev.sessionId !== myId) return;
      if (ev.type === 'buffering') {
        cbRef.current.onBuffering?.(Boolean(ev.buffering));
      } else if (ev.type === 'playing') {
        cbRef.current.onPlaying?.();
      } else if (ev.type === 'ended') {
        startedRef.current = false;
        cbRef.current.onEnded?.();
      } else if (ev.type === 'error') {
        startedRef.current = false;
        cbRef.current.onError?.(ev.message || 'live audio error');
      }
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    const myId = sessionIdRef.current;
    const trimmed = (url || '').trim();
    if (!nativeMod || !trimmed) {
      if (startedRef.current) {
        startedRef.current = false;
        nativeMod?.stop?.(myId);
      }
      return undefined;
    }

    if (pausedRef.current) {
      if (startedRef.current) {
        nativeMod.setPaused?.(myId, true);
      }
      return undefined;
    }

    startedRef.current = true;
    nativeMod.play(myId, trimmed, Boolean(mutedRef.current));
    return () => {
      startedRef.current = false;
      nativeMod.stop?.(myId);
    };
  }, [url, retryNonce]);

  useEffect(() => {
    const myId = sessionIdRef.current;
    const trimmed = (url || '').trim();
    if (!nativeMod || !trimmed) return;
    if (!paused) {
      if (!startedRef.current) {
        startedRef.current = true;
        nativeMod.play(myId, trimmed, Boolean(mutedRef.current));
      } else {
        nativeMod.setPaused?.(myId, false);
      }
    } else if (startedRef.current) {
      nativeMod.setPaused?.(myId, true);
    }
  }, [paused, url]);

  useEffect(() => {
    const myId = sessionIdRef.current;
    if (!nativeMod || !startedRef.current) return;
    nativeMod.setMuted?.(myId, Boolean(muted));
  }, [muted]);

  return null;
}
