import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import { DeviceEventEmitter, Platform, StyleSheet } from 'react-native';
import Video, { ViewType } from 'react-native-video';
import { PlayerSource } from '../types';
import { usePlayerStore } from '../store/playerStore';
import { logInfo } from '../../utils/runtimeLog';
import { useSettingsStore } from '../../store';
import { registerIosPipController } from '../../utils/pip';
import { acquireQChatKeepAlive } from '../../services/pocketNim/qchat';

function formatNativeVideoError(event: any): string {
  const err = event?.error || event;
  if (!err || typeof err === 'string') return String(err || 'playback error').slice(0, 240);
  const code = err?.errorCode
    ? `[${String(err.errorCode)}] `
    : typeof err?.code === 'number'
      ? `[${String(err.code)}] `
      : '';
  const summary = String(err?.errorString || err?.localizedDescription || '').trim();
  const stack = String(err?.errorStackTrace || '');
  const causedMatches = stack.match(/Caused by:\s*[^\r\n]+/g);
  const deepestCause = causedMatches?.length
    ? causedMatches[causedMatches.length - 1].replace(/^Caused by:\s*/, '').trim()
    : '';
  const root =
    deepestCause ||
    String(
      err?.cause?.message ||
        err?.errorException ||
        err?.message ||
        err?.errorType ||
        err?.type ||
        '',
    ).trim();
  const combined =
    summary && root && !root.includes(summary) ? `${summary} (${root})` : root || summary;
  if (combined) return `${code}${combined}`.slice(0, 260);
  return `${code}${JSON.stringify(err)}`.slice(0, 260);
}

export interface NativeKernelHandle {
  seek: (t: number) => void;
  resume: () => void;
  enterPictureInPicture?: () => void;
  exitPictureInPicture?: () => void;
}

interface Props {
  source: PlayerSource;
  paused: boolean;
  rate: number;

  volume?: number;

  resumeAt?: number;
  tabletopMode?: boolean;
  onLoad: (duration: number, naturalSize?: { width: number; height: number }) => void;
  onProgress: (t: number) => void;
  onEnd: () => void;
  onError: (detail: string) => void;

  onFirstFrame?: () => void;

  onBufferChange?: (buffering: boolean) => void;

  onPlaybackPause?: () => void;
}

const NativeKernel = forwardRef<NativeKernelHandle, Props>(function NativeKernel(
  {
    source,
    paused,
    rate,
    volume = 1,
    resumeAt,
    tabletopMode = false,
    onLoad,
    onProgress,
    onEnd,
    onError,
    onFirstFrame,
    onBufferChange,
    onPlaybackPause,
  },
  ref,
) {
  const videoRef = useRef<any>(null);
  const pipAuto = useSettingsStore((s) => !!s.settings.pip_auto);
  const tabletopFill = usePlayerStore((s) => s.tabletopFill);
  const videoFillMode = usePlayerStore((s) => s.videoFillMode);
  const [inPip, setInPip] = useState(false);
  const [focusDisabled, setFocusDisabled] = useState(false);

  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const focusDisabledRef = useRef(focusDisabled);
  focusDisabledRef.current = focusDisabled;
  const loadedRef = useRef(false);
  const endedRef = useRef(false);
  const nativePlayingRef = useRef(false);
  const bufferingRef = useRef(false);
  const seekingRef = useRef(false);
  const startedPlayingRef = useRef(false);
  const prevPausedRef = useRef(paused);
  const retriedResumeRef = useRef(false);
  const resumeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const focusResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const focusResetCountRef = useRef(0);

  const clearStallCheck = useCallback(() => {
    if (resumeTimerRef.current) {
      clearTimeout(resumeTimerRef.current);
      resumeTimerRef.current = null;
    }
  }, []);

  const clearFocusReset = useCallback(() => {
    if (focusResetTimerRef.current) {
      clearTimeout(focusResetTimerRef.current);
      focusResetTimerRef.current = null;
    }
  }, []);

  const scheduleFocusReset = useCallback(() => {
    if (focusResetTimerRef.current) return;
    if (focusResetCountRef.current >= 3) return;
    focusResetTimerRef.current = setTimeout(() => {
      focusResetTimerRef.current = null;
      if (pausedRef.current || !nativePlayingRef.current || !focusDisabledRef.current) return;
      focusResetCountRef.current += 1;
      setFocusDisabled(false);
    }, 2500);
  }, []);

  const scheduleStallCheck = useCallback(() => {
    clearStallCheck();
    if (
      pausedRef.current ||
      !loadedRef.current ||
      bufferingRef.current ||
      seekingRef.current ||
      nativePlayingRef.current
    ) {
      return;
    }
    resumeTimerRef.current = setTimeout(() => {
      resumeTimerRef.current = null;
      if (
        pausedRef.current ||
        !loadedRef.current ||
        bufferingRef.current ||
        seekingRef.current ||
        nativePlayingRef.current
      ) {
        return;
      }
      if (!focusDisabledRef.current) {
        try {
          logInfo(
            '[vod] NativeKernel stalled paused while !paused -> retry disableFocus',
            'player.native',
          );
        } catch {}
        setFocusDisabled(true);
        requestAnimationFrame(() => {
          try {
            if (!pausedRef.current) videoRef.current?.resume?.();
          } catch {}
        });
      } else if (!retriedResumeRef.current) {
        retriedResumeRef.current = true;
        try {
          logInfo('[vod] NativeKernel native resume retry', 'player.native');
          videoRef.current?.resume?.();
        } catch {}
      }
    }, 450);
  }, [clearStallCheck]);

  useEffect(() => {
    loadedRef.current = false;
    endedRef.current = false;
    nativePlayingRef.current = false;
    bufferingRef.current = false;
    seekingRef.current = false;
    startedPlayingRef.current = false;
    retriedResumeRef.current = false;
    focusResetCountRef.current = 0;
    setFocusDisabled(false);
    clearStallCheck();
    clearFocusReset();
  }, [source.url, clearStallCheck, clearFocusReset]);

  useEffect(() => clearStallCheck, [clearStallCheck]);
  useEffect(() => clearFocusReset, [clearFocusReset]);

  useEffect(() => {
    const wasPaused = prevPausedRef.current;
    prevPausedRef.current = paused;
    if (!paused && wasPaused) {
      retriedResumeRef.current = false;
      try {
        if (endedRef.current) {
          // On iOS AVPlayer, calling play() at end-of-stream is a no-op; seek(0) rewinds
          // and RCTVideo's seek completion automatically resumes because _paused is false.
          endedRef.current = false;
          videoRef.current?.seek?.(0);
        } else {
          videoRef.current?.resume?.();
        }
      } catch {}
      scheduleStallCheck();
    } else if (paused) {
      clearStallCheck();
      clearFocusReset();
    }
  }, [paused, clearStallCheck, clearFocusReset, scheduleStallCheck]);

  useEffect(() => {
    const sub = DeviceEventEmitter.addListener('PipEnteredChanged', (entered: boolean) =>
      setInPip(!!entered),
    );
    return () => sub.remove();
  }, []);
  useEffect(() => {
    if (Platform.OS !== 'ios' || !inPip) return undefined;
    return acquireQChatKeepAlive('pip');
  }, [inPip]);
  useEffect(() => {
    if (Platform.OS !== 'ios') return () => {};
    return registerIosPipController({
      enter: () => {
        try {
          (videoRef.current as any)?.enterPictureInPicture?.();
        } catch {}
      },
      exit: () => {
        try {
          (videoRef.current as any)?.exitPictureInPicture?.();
        } catch {}
      },
    });
  }, []);
  const isLocalFile = /^file:\/\//i.test(String(source.url || ''));
  const videoSource = useMemo(
    () => ({
      uri: source.url,
      ...(source.headers ? { headers: source.headers } : {}),
      ...(Platform.OS === 'ios' && /\.m3u8(\?|$)/i.test(source.url) ? { type: 'm3u8' } : {}),
    }),
    [source.url, source.headers],
  );
  const bufferConfig = useMemo(
    () => ({
      minBufferMs: 15000,
      maxBufferMs: 60000,
      bufferForPlaybackMs: isLocalFile ? 1500 : 3000,
      bufferForPlaybackAfterRebufferMs: isLocalFile ? 3000 : 6000,
      backBufferDurationMs: 15000,
    }),
    [isLocalFile],
  );
  const isQuarterRotated = usePlayerStore((s) => ((s.rotateDeg % 180) + 180) % 180 !== 0);
  useImperativeHandle(ref, () => ({
    seek: (t: number) => {
      endedRef.current = false;
      try {
        videoRef.current?.seek?.(t);
      } catch {}
    },
    resume: () => videoRef.current?.resume?.(),
    enterPictureInPicture: () => {
      try {
        (videoRef.current as any)?.enterPictureInPicture?.();
      } catch {}
    },
    exitPictureInPicture: () => {
      try {
        (videoRef.current as any)?.exitPictureInPicture?.();
      } catch {}
    },
  }));
  return (
    <Video
      ref={videoRef}
      key={source.url}
      source={videoSource}
      bufferConfig={bufferConfig}
      style={
        Platform.OS === 'ios' && !inPip
          ? styles.iosVideoOverscan
          : StyleSheet.absoluteFill
      }
      {...(Platform.OS === 'android' ? { viewType: ViewType.TEXTURE } : null)}
      {...(Platform.OS === 'ios' && !source.audioOnly
        ? {
            enterPictureInPictureOnLeave: pipAuto,
            onPictureInPictureStatusChanged: (e: { isActive?: boolean }) => {
              const active = !!e?.isActive;
              setInPip(active);
              DeviceEventEmitter.emit('PipEnteredChanged', active);
              if (active) {
                try {
                  // Reset react-native-video's sticky boolean state so every subsequent PiP restore
                  // pushes a fresh false -> true transition through React & Fabric prop diffing.
                  videoRef.current?.restoreUserInterfaceForPictureInPictureStopCompleted?.(false);
                } catch {}
              } else if (!pausedRef.current) {
                scheduleStallCheck();
              }
            },
            onRestoreUserInterfaceForPictureInPictureStop: () => {
              try {
                videoRef.current?.restoreUserInterfaceForPictureInPictureStopCompleted?.(true);
              } catch {}
            },
          }
        : null)}
      resizeMode={
        inPip || isQuarterRotated
          ? 'contain'
          : tabletopMode
            ? tabletopFill
              ? 'cover'
              : 'contain'
            : videoFillMode
      }
      paused={paused}
      disableFocus={focusDisabled}
      rate={rate}
      volume={volume}
      progressUpdateInterval={rate > 1 ? Math.max(100, Math.round(250 / rate)) : 250}
      automaticallyWaitsToMinimizeStalling={source.kind !== 'live'}
      preferredForwardBufferDuration={source.kind === 'live' ? 1.5 : 4}
      ignoreSilentSwitch="ignore"
      playInBackground
      playWhenInactive
      allowsExternalPlayback={Platform.OS === 'ios'}
      onLoad={(e) => {
        const dur = Number(e?.duration) || 0;
        try {
          logInfo(`[vod] NativeKernel onLoad dur=${Math.round(dur)}`, 'player.native');
        } catch {}
        loadedRef.current = true;
        endedRef.current = false;
        const ns = e?.naturalSize;
        onLoad(
          dur,
          ns && Number(ns.width) > 0 && Number(ns.height) > 0
            ? { width: Number(ns.width), height: Number(ns.height) }
            : undefined,
        );
        if (resumeAt && resumeAt > 1 && (dur <= 0 || resumeAt < dur - 2)) {
          try {
            videoRef.current?.seek?.(resumeAt);
          } catch {}
        }
        scheduleStallCheck();
      }}
      onProgress={(e) => {
        const cur = Number(e?.currentTime) || 0;
        if (cur > 0 && !pausedRef.current) {
          startedPlayingRef.current = true;
          endedRef.current = false;
        }
        onProgress(cur);
      }}
      onEnd={() => {
        endedRef.current = true;
        onEnd();
      }}
      onPlaybackStateChanged={(e) => {
        nativePlayingRef.current = !!e?.isPlaying;
        seekingRef.current = !!e?.isSeeking;
        if (e?.isPlaying) {
          startedPlayingRef.current = true;
          retriedResumeRef.current = false;
          clearStallCheck();
          if (focusDisabledRef.current) scheduleFocusReset();
        } else {
          clearFocusReset();
          scheduleStallCheck();
        }
      }}
      onAudioFocusChanged={(e) => {
        const hasFocus = !!e?.hasAudioFocus;
        try {
          logInfo(`[vod] NativeKernel audioFocus=${String(hasFocus)}`, 'player.native');
        } catch {}
        if (hasFocus) {
          clearFocusReset();
          if (focusDisabledRef.current) setFocusDisabled(false);
        }
        if (
          !hasFocus &&
          startedPlayingRef.current &&
          !pausedRef.current &&
          !focusDisabledRef.current
        ) {
          onPlaybackPause?.();
        } else if (hasFocus && !pausedRef.current) {
          scheduleStallCheck();
        }
      }}
      onReadyForDisplay={() => {
        try {
          logInfo('[vod] first frame onReadyForDisplay', 'player.native');
        } catch {}
        onFirstFrame?.();
      }}
      onBuffer={(e) => {
        bufferingRef.current = !!e?.isBuffering;
        onBufferChange?.(!!e?.isBuffering);
        if (!e?.isBuffering) scheduleStallCheck();
      }}
      onError={(event: any) => {
        const formatted = formatNativeVideoError(event);
        try {
          const raw = event?.error || event;
          const stack = String(raw?.errorStackTrace || '').slice(0, 900);
          logInfo(`[vod] onError ${formatted} stack=${stack}`, 'player.native');
        } catch {}
        onError(formatted);
      }}
    />
  );
});

const styles = StyleSheet.create({
  iosVideoOverscan: {
    position: 'absolute',
    top: -1.5,
    right: -1.5,
    bottom: -1.5,
    left: -1.5,
  },
});

const NativeKernelMemo = React.memo(NativeKernel);
export { NativeKernelMemo as NativeKernel };
export default NativeKernelMemo;
