import React, { useEffect, useMemo, useRef } from 'react';
import { Platform, StyleSheet } from 'react-native';
import Video from 'react-native-video';
import { USER_AGENT } from '../constants';
import { useVoicePlayerStore } from '../store/voicePlayerStore';
import { trackIdentityKey, useMusicPlayerStore } from '../store/musicPlayerStore';
import { MusicEngine } from '../services/musicPlayer';
import { claimAudioFocus, registerAudioHandler, releaseAudioFocus } from '../services/audioFocus';
import {
  isNativeVoicePlayerAvailable,
  nativeVoicePause,
  nativeVoicePlay,
  nativeVoiceResume,
  nativeVoiceSeek,
  nativeVoiceSetRate,
  nativeVoiceStop,
  subscribeNativeVoiceEvents,
} from '../native/NativeVoicePlayer';

const VOICE_HEADERS = {
  'User-Agent': USER_AGENT,
  Referer: 'https://h5.48.cn/',
  Origin: 'https://h5.48.cn',
} as const;

export function VoiceAudioHost() {
  const url = useVoicePlayerStore((s) => s.url);
  const playing = useVoicePlayerStore((s) => s.playing);
  const ended = useVoicePlayerStore((s) => s.ended);
  const rate = useVoicePlayerStore((s) => s.rate);
  const seekSeq = useVoicePlayerStore((s) => s.seekSeq);
  const seekTarget = useVoicePlayerStore((s) => s.seekTarget);
  const retrySeq = useVoicePlayerStore((s) => s.retrySeq);

  const useNativeIos = isNativeVoicePlayerAvailable();
  const videoRef = useRef<any>(null);
  const handledSeekRef = useRef(0);
  const loadedKeyRef = useRef('');
  const activeNativeKeyRef = useRef('');
  const pausedMusicKeyRef = useRef<string | null>(null);
  const hadPositiveRateRef = useRef(false);
  const lastRateRef = useRef(0);
  const externalPauseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountKey = url ? `${url}#${retrySeq}` : '';

  useEffect(() => {
    hadPositiveRateRef.current = false;
    lastRateRef.current = 0;
    if (externalPauseTimerRef.current) {
      clearTimeout(externalPauseTimerRef.current);
      externalPauseTimerRef.current = null;
    }
  }, [mountKey]);

  useEffect(() => {
    if (!playing && externalPauseTimerRef.current) {
      clearTimeout(externalPauseTimerRef.current);
      externalPauseTimerRef.current = null;
    }
  }, [playing]);

  useEffect(
    () => () => {
      if (externalPauseTimerRef.current) {
        clearTimeout(externalPauseTimerRef.current);
        externalPauseTimerRef.current = null;
      }
    },
    [],
  );

  useEffect(() => {
    return registerAudioHandler('voice', () => {
      pausedMusicKeyRef.current = null;
      if (useNativeIos) nativeVoiceStop();
      useVoicePlayerStore.getState().stop();
    });
  }, [useNativeIos]);

  useEffect(() => {
    if (!useNativeIos) return undefined;
    return subscribeNativeVoiceEvents((ev) => {
      const st = useVoicePlayerStore.getState();
      if (ev.type === 'loaded') {
        loadedKeyRef.current = activeNativeKeyRef.current;
        st.onLoaded(ev.url, Number(ev.duration) || 0);
      } else if (ev.type === 'progress') {
        st.onProgress(ev.url, Number(ev.position) || 0);
      } else if (ev.type === 'buffering') {
        st.onBuffering(ev.url, !!ev.buffering);
      } else if (ev.type === 'ended') {
        st.onEnded(ev.url);
      } else if (ev.type === 'error') {
        pausedMusicKeyRef.current = null;
        st.onError(ev.url, ev.message || 'playback error');
      }
    });
  }, [useNativeIos]);

  useEffect(() => {
    if (!playing || !url) {
      releaseAudioFocus('voice');
      return;
    }
    try {
      const mst = useMusicPlayerStore.getState();
      if (mst.playbackState === 'playing') {
        const cur = mst.queue[mst.currentIndex];
        pausedMusicKeyRef.current = trackIdentityKey(cur) || '__playing__';
      }
    } catch {}
    claimAudioFocus('voice');
  }, [playing, url]);

  useEffect(() => {
    if (!ended) return;
    releaseAudioFocus('voice');
    if (!pausedMusicKeyRef.current) return;
    const savedKey = pausedMusicKeyRef.current;
    pausedMusicKeyRef.current = null;
    try {
      const mst = useMusicPlayerStore.getState();
      const curKey = trackIdentityKey(mst.queue[mst.currentIndex]) || '__playing__';
      if (mst.playbackState === 'paused' && curKey === savedKey) {
        MusicEngine.togglePause();
      }
    } catch {}
  }, [ended]);

  useEffect(() => {
    if (!url && pausedMusicKeyRef.current) {
      pausedMusicKeyRef.current = null;
    }
  }, [url]);

  // Native iOS voice playback lifecycle
  useEffect(() => {
    if (!useNativeIos) return;
    if (!url) {
      activeNativeKeyRef.current = '';
      nativeVoiceStop();
      return;
    }
    if (playing) {
      if (activeNativeKeyRef.current !== mountKey) {
        activeNativeKeyRef.current = mountKey;
        const st = useVoicePlayerStore.getState();
        const initialSeek = st.seekSeq > handledSeekRef.current ? st.seekTarget : st.position;
        handledSeekRef.current = st.seekSeq;
        nativeVoicePlay(
          url,
          /^https?:/i.test(url) ? VOICE_HEADERS : {},
          initialSeek > 0.1 ? initialSeek : 0,
          rate,
        );
      } else {
        nativeVoiceResume();
      }
    } else if (activeNativeKeyRef.current === mountKey) {
      nativeVoicePause();
    }
  }, [useNativeIos, url, mountKey, playing, rate]);

  useEffect(() => {
    if (!useNativeIos || !url) return;
    nativeVoiceSetRate(rate);
  }, [useNativeIos, url, rate]);

  useEffect(() => {
    if (!url || !seekSeq || seekSeq === handledSeekRef.current) return;
    if (useNativeIos) {
      if (activeNativeKeyRef.current !== mountKey) return;
      handledSeekRef.current = seekSeq;
      nativeVoiceSeek(seekTarget);
      return;
    }
    if (loadedKeyRef.current !== mountKey) return;
    handledSeekRef.current = seekSeq;
    try {
      videoRef.current?.seek?.(seekTarget);
    } catch {}
  }, [useNativeIos, url, mountKey, seekSeq, seekTarget]);

  const source = useMemo(
    () =>
      url
        ? /^https?:/i.test(url)
          ? {
              uri: url,
              headers: VOICE_HEADERS,
            }
          : { uri: url }
        : undefined,
    [url],
  );

  if (useNativeIos || !url || !source) return null;

  return (
    <Video
      ref={videoRef}
      key={mountKey}
      source={source}
      style={styles.hidden}
      paused={!playing}
      rate={rate}
      playInBackground
      playWhenInactive
      ignoreSilentSwitch="ignore"
      progressUpdateInterval={120}
      onAudioBecomingNoisy={() => {
        pausedMusicKeyRef.current = null;
        useVoicePlayerStore.getState().stop();
      }}
      onPlaybackRateChange={
        Platform.OS === 'ios'
          ? ({ playbackRate }) => {
              const r = Number(playbackRate) || 0;
              lastRateRef.current = r;
              if (r > 0) {
                hadPositiveRateRef.current = true;
                if (externalPauseTimerRef.current) {
                  clearTimeout(externalPauseTimerRef.current);
                  externalPauseTimerRef.current = null;
                }
                return;
              }
              if (r === 0 && hadPositiveRateRef.current) {
                if (externalPauseTimerRef.current) clearTimeout(externalPauseTimerRef.current);
                externalPauseTimerRef.current = setTimeout(() => {
                  externalPauseTimerRef.current = null;
                  if (lastRateRef.current !== 0) return;
                  const st = useVoicePlayerStore.getState();
                  if (
                    st.url === url &&
                    st.playing &&
                    !st.ended &&
                    !st.buffering &&
                    !st.error &&
                    loadedKeyRef.current === mountKey
                  ) {
                    st.toggle(url);
                  }
                }, 250);
              }
            }
          : undefined
      }
      onLoad={(data: any) => {
        loadedKeyRef.current = mountKey;
        const dur = Number(data?.duration || 0);
        const st = useVoicePlayerStore.getState();
        st.onLoaded(url, dur);
        if (st.url === url && st.seekSeq > handledSeekRef.current) {
          handledSeekRef.current = st.seekSeq;
          if (st.seekTarget > 0.1) {
            try {
              videoRef.current?.seek?.(st.seekTarget);
            } catch {}
          }
        }
      }}
      onProgress={(data: any) => {
        useVoicePlayerStore.getState().onProgress(url, Number(data?.currentTime || 0));
      }}
      onBuffer={(data: any) => {
        useVoicePlayerStore.getState().onBuffering(url, !!data?.isBuffering);
      }}
      onEnd={() => {
        useVoicePlayerStore.getState().onEnded(url);
      }}
      onError={(err: any) => {
        pausedMusicKeyRef.current = null;
        const msg = String(err?.error?.errorString || err?.error?.message || 'playback error');
        useVoicePlayerStore.getState().onError(url, msg);
      }}
    />
  );
}

const styles = StyleSheet.create({
  hidden: {
    position: 'absolute',
    width: 0,
    height: 0,
    opacity: 0,
  },
});
