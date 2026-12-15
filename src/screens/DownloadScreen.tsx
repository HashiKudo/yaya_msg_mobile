import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Image,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { useFocusedBackHandler } from '../hooks/useFocusedBackHandler';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import * as ScreenOrientation from 'expo-screen-orientation';
import * as Sharing from 'expo-sharing';
import { LiquidGlassView } from 'react-native-liquid-glassmorphism';
import MaterialCommunityIcons from 'react-native-vector-icons/MaterialCommunityIcons';
import { showDialog } from '../components/AppDialog';
import DanmakuListSheet, { type DanmakuListEntry } from '../components/DanmakuListSheet';
import ZoomImageModal from '../components/ZoomImageModal';
import DanmakuSettingsSheet from '../components/DanmakuSettingsSheet';
import { GlassSegmentedScroll } from '../components/GlassSegmented';
import { GlassSurface } from '../components/GlassSurface';
import { HeaderAction } from '../components/HeaderAction';
import { ScalePressable } from '../components/Motion';
import { NetworkImage } from '../components/NetworkImage';
import { PerfFlatList } from '../components/PerfFlatList';
import ScreenHeader from '../components/ScreenHeader';
import { EmptyState } from '../components/StateViews';
import { UserProfileSheet, type UserProfileTarget } from '../components/UserProfileSheet';
import { VoiceMessageBar } from '../components/VoiceMessageBar';
import { useDockInset } from '../hooks/useDockInset';
import { computeDuoStageInsets, useDuoLayout } from '../hooks/useDuoLayout';
import { useBottomDockVisible } from '../components/DockPortal';
import { useSafeAreaInsets } from '../hooks/useSafeAreaInsets';
import { useI18n } from '../i18n';
import { setLiveImmersiveMode } from '../native/LivePlayer';
import { isMediaTrimAvailable, trimMp4Clip, type MediaTrimResult } from '../native/MediaTrim';
import { generateVideoThumbnail, getCachedVideoThumbnail } from '../native/VideoSnapshot';
import { formatClockMs, parseClockToMs, validateTrimWindow } from '../utils/mediaTrim';
import PlayerScreen from '../player';
import { usePlayerStore } from '../player/store/playerStore';
import {
  attachDanmakuToDownload,
  clearFinishedDownloads,
  deleteDownloadItem,
  DownloadItem,
  enqueueDownload,
  exportExistingDownload,
  loadDownloadItems,
  openDownloadItem,
  pauseDownloadItem,
  peekDownloadItems,
  resolveDownloadItemUri,
  resumeDownloadItem,
  saveDownloadItemToGallery,
  subscribeDownloads,
} from '../services/downloads';
import { fetchReplayDanmakuItems, loadLocalReplayDanmaku } from '../services/replayDanmaku';
import { mutateFollowedIdShared } from '../services/pocketSharedData';
import { useSettingsStore, useUiStore } from '../store';
import { fontFamily, radii, usePalette } from '../theme';
import type { DanmakuItem } from '../utils/danmaku';
import {
  downloadCategoryOfItem,
  pickDefaultDownloadCategory,
  type DownloadCategoryKey,
} from '../utils/downloadCategories';
import { formatDuration, formatTimestamp } from '../utils/format';
import { formatReplayDateTag, stripMediaExtension } from '../utils/hlsParse';
import { thumbUrl } from '../utils/imageThumb';
import {
  getResumePosition,
  saveResumePosition,
  clearResumePosition,
} from '../utils/resumePosition';

type CategoryKey = DownloadCategoryKey;

function formatBytes(value?: number) {
  if (value === undefined || value === null) return '--';
  const bytes = Number(value) || 0;
  if (bytes <= 0) return '0 B';
  if (bytes > 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024 / 1024).toFixed(1)} GB`;
  if (bytes > 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  if (bytes > 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

function DownloadVideoThumb({
  task,
  style,
  fallbackIcon,
  fallbackBg,
  iconColor,
}: {
  task: DownloadItem;
  style: any;
  fallbackIcon: string;
  fallbackBg: string;
  iconColor: string;
}) {
  const sourceUri = task.localUri || task.publicUri || task.url || '';
  const canExtract =
    !task.cover &&
    (task.type === 'replay' || task.type === 'video') &&
    task.status === 'done' &&
    Boolean(sourceUri);
  const [thumbUri, setThumbUri] = useState<string>(() =>
    canExtract ? getCachedVideoThumbnail(sourceUri) : '',
  );
  const [thumbFailed, setThumbFailed] = useState(false);

  useEffect(() => {
    setThumbFailed(false);
    if (!canExtract) {
      setThumbUri('');
      return;
    }
    const cached = getCachedVideoThumbnail(sourceUri);
    if (cached) {
      setThumbUri(cached);
      return;
    }
    let alive = true;
    void generateVideoThumbnail(sourceUri).then((uri) => {
      if (alive && uri) setThumbUri(uri);
    });
    return () => {
      alive = false;
    };
  }, [canExtract, sourceUri]);

  if (task.cover) {
    return (
      <NetworkImage
        source={{ uri: thumbUrl(task.cover, 360) }}
        style={style}
        resizeMode="cover"
      />
    );
  }
  if (thumbUri && !thumbFailed) {
    return (
      <Image
        source={{ uri: thumbUri }}
        style={style}
        resizeMode="cover"
        onError={() => setThumbFailed(true)}
      />
    );
  }
  return (
    <View style={[styles.replayCoverFallback, { backgroundColor: fallbackBg }]}>
      <MaterialCommunityIcons name={fallbackIcon} size={24} color={iconColor} />
    </View>
  );
}

function DownloadGlassActionBtn({
  icon,
  color,
  accessibilityLabel,
  disabled,
  androidBg,
  onPress,
}: {
  icon: string;
  color: string;
  accessibilityLabel?: string;
  disabled?: boolean;
  androidBg?: string;
  onPress: () => void;
}) {
  if (Platform.OS === 'ios') {
    return (
      <ScalePressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        disabled={disabled}
        onPress={onPress}
        pressedScale={0.92}
        hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
      >
        <LiquidGlassView
          variant="regular"
          interactive={!disabled}
          borderRadius={21}
          style={styles.iosActionGlass}
        >
          <MaterialCommunityIcons name={icon} size={20} color={color} />
        </LiquidGlassView>
      </ScalePressable>
    );
  }
  return (
    <ScalePressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      disabled={disabled}
      onPress={onPress}
      style={[styles.actionBtn, androidBg ? { backgroundColor: androidBg } : null]}
      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
    >
      <MaterialCommunityIcons name={icon} size={19} color={color} />
    </ScalePressable>
  );
}

function sortDownloadItems(list: DownloadItem[]): DownloadItem[] {
  const order: Record<string, number> = {
    downloading: 0,
    queued: 1,
    paused: 2,
    failed: 3,
    done: 4,
  };
  return [...list].sort(
    (a, b) => (order[a.status] ?? 9) - (order[b.status] ?? 9) || b.createdAt - a.createdAt,
  );
}

function typeIcon(type: DownloadItem['type']): string {
  if (type === 'image') return 'image';
  if (type === 'video') return 'video';
  if (type === 'audio' || type === 'voice') return 'microphone';
  if (type === 'replay') return 'play-box-multiple';
  return 'file';
}

function DownloadLocalImage({
  localUri,
  remoteUrl,
  style,
  resizeMode,
}: {
  localUri?: string;
  remoteUrl?: string;
  style: any;
  resizeMode: 'cover' | 'contain';
}) {
  const [localFailed, setLocalFailed] = useState(false);
  useEffect(() => {
    setLocalFailed(false);
  }, [localUri, remoteUrl]);
  const useLocal = Boolean(localUri && !localFailed);
  if (useLocal && localUri) {
    return (
      <Image
        source={{ uri: localUri }}
        style={style}
        resizeMode={resizeMode}
        onError={() => setLocalFailed(true)}
      />
    );
  }
  if (remoteUrl) {
    return <NetworkImage source={{ uri: remoteUrl }} style={style} resizeMode={resizeMode} />;
  }
  return null;
}

export default function DownloadScreen() {
  const navigation = useNavigation<any>();
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const duo = useDuoLayout();
  const dockVisible = useBottomDockVisible();
  const duoStageInsets = computeDuoStageInsets(duo, dockVisible);
  const { t } = useI18n();
  const { width: winW } = useWindowDimensions();
  const availGridW = Math.max(240, winW - duoStageInsets.left - duoStageInsets.right);
  const imageTileSize = Math.max(80, Math.floor((availGridW - 20 - 16) / 3));
  const token = useSettingsStore((s) => s.settings.p48Token);
  const showToast = useUiStore((s) => s.showToast);

  const [items, setItems] = useState<DownloadItem[]>(() => {
    const cached = peekDownloadItems();
    return cached ? sortDownloadItems(cached) : [];
  });
  const [loadedOnce, setLoadedOnce] = useState(() => peekDownloadItems() !== null);
  const [category, setCategory] = useState<CategoryKey>(() => {
    const cached = peekDownloadItems();
    return cached?.length ? pickDefaultDownloadCategory(cached) : 'replay';
  });
  const userPickedCategoryRef = useRef(false);
  const [imgPreview, setImgPreview] = useState<DownloadItem | null>(null);
  const [savingGallery, setSavingGallery] = useState(false);

  const [playingTask, setPlayingTask] = useState<{
    item: DownloadItem;
    uri: string;
    danmaku: DanmakuItem[];
    resumeAt: number;
  } | null>(null);
  const [showDanmakuList, setShowDanmakuList] = useState(false);
  const [showDanmakuSettings, setShowDanmakuSettings] = useState(false);
  const [danmakuProfile, setDanmakuProfile] = useState<UserProfileTarget | null>(null);
  const playingTaskRef = useRef(playingTask);
  playingTaskRef.current = playingTask;

  const [trimTask, setTrimTask] = useState<DownloadItem | null>(null);
  const [trimStartText, setTrimStartText] = useState('00:00');
  const [trimEndText, setTrimEndText] = useState('01:00');
  const [trimBusy, setTrimBusy] = useState(false);
  const [trimResult, setTrimResult] = useState<MediaTrimResult | null>(null);

  const openTrimModal = useCallback((task: DownloadItem) => {
    const durSec = Number(task.durationSec || 0);
    const defaultEndMs = durSec > 1 ? Math.min(60_000, Math.round(durSec * 1000)) : 60_000;
    setTrimTask(task);
    setTrimStartText('00:00');
    setTrimEndText(formatClockMs(defaultEndMs));
    setTrimBusy(false);
    setTrimResult(null);
  }, []);

  const shiftTrimInput = useCallback(
    (which: 'start' | 'end', deltaMs: number) => {
      const getter = which === 'start' ? trimStartText : trimEndText;
      const setter = which === 'start' ? setTrimStartText : setTrimEndText;
      const cur = parseClockToMs(getter) ?? 0;
      const next = Math.max(0, cur + deltaMs);
      setter(formatClockMs(next));
    },
    [trimEndText, trimStartText],
  );

  const runTrimExport = useCallback(async () => {
    if (!trimTask || trimBusy) return;
    const srcUri = trimTask.localUri || trimTask.publicUri;
    if (!srcUri) {
      showToast(t('未找到本地视频文件'));
      return;
    }
    const durMs =
      Number(trimTask.durationSec || 0) > 0
        ? Math.round(Number(trimTask.durationSec || 0) * 1000)
        : undefined;
    const v = validateTrimWindow(parseClockToMs(trimStartText), parseClockToMs(trimEndText), durMs);
    if (!v.ok) {
      showToast(t(v.reason));
      return;
    }
    setTrimBusy(true);
    try {
      const res = await trimMp4Clip(srcUri, v.startMs, v.endMs, trimTask.name);
      setTrimResult(res);
      showToast(res.publicUri ? t('切片已导出至系统下载目录') : t('切片导出成功'));
    } catch (e: any) {
      showToast(t('切片失败：{msg}', { msg: String(e?.message || e || '') }));
    } finally {
      setTrimBusy(false);
    }
  }, [trimTask, trimBusy, trimStartText, trimEndText, showToast, t]);

  const listBottomInset = useDockInset(24, false, 'DownloadScreen');
  const danmakuClock = usePlayerStore((s) => (showDanmakuList && playingTask ? s.position : 0));

  const applyItems = useCallback((list: DownloadItem[]) => {
    const sorted = sortDownloadItems(list);
    setItems(sorted);
    setLoadedOnce(true);
    if (!userPickedCategoryRef.current && sorted.length > 0) {
      setCategory(pickDefaultDownloadCategory(sorted));
    }
  }, []);

  // 下载服务在进度阶段约每 300ms 推送一次；这里再按 300ms 节流全量排序 + setState，
  // 避免大列表在 220ms 级进度事件下反复重排卡顿。done/failed 由服务端立即推送。
  const applyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingItemsRef = useRef<DownloadItem[] | null>(null);
  const lastApplyAtRef = useRef(0);
  const scheduleApplyItems = useCallback(
    (list: DownloadItem[]) => {
      pendingItemsRef.current = list;
      const now = Date.now();
      const elapsed = now - lastApplyAtRef.current;
      if (elapsed >= 300 && !applyTimerRef.current) {
        lastApplyAtRef.current = now;
        const latest = pendingItemsRef.current;
        pendingItemsRef.current = null;
        if (latest) applyItems(latest);
        return;
      }
      if (applyTimerRef.current) return;
      applyTimerRef.current = setTimeout(
        () => {
          applyTimerRef.current = null;
          lastApplyAtRef.current = Date.now();
          const latest = pendingItemsRef.current;
          pendingItemsRef.current = null;
          if (latest) applyItems(latest);
        },
        Math.max(0, 300 - elapsed),
      );
    },
    [applyItems],
  );

  useEffect(() => {
    return () => {
      if (applyTimerRef.current) clearTimeout(applyTimerRef.current);
      applyTimerRef.current = null;
    };
  }, []);

  const refresh = useCallback(async () => {
    const list = await loadDownloadItems();
    applyItems(list);
  }, [applyItems]);

  useFocusEffect(
    useCallback(() => {
      void refresh();
      const unsub = subscribeDownloads((list) => {
        scheduleApplyItems(list);
      });
      return unsub;
    }, [refresh, scheduleApplyItems]),
  );

  const lastRefreshRef = useRef(0);
  const throttledRefresh = useCallback(() => {
    const now = Date.now();
    if (now - lastRefreshRef.current < 400) return;
    lastRefreshRef.current = now;
    // 进度回调直接用内存快照，避免每 400ms 读一次 AsyncStorage 再全量排序。
    const cached = peekDownloadItems();
    if (cached) applyItems(cached);
    else void refresh();
  }, [applyItems, refresh]);

  // Persist playback resume position periodically & on exit
  useEffect(() => {
    if (!playingTask) return;
    const resumeId = playingTask.item.liveId || playingTask.item.id;
    const id = setInterval(() => {
      const pos = usePlayerStore.getState().position;
      if (pos >= 2) void saveResumePosition(resumeId, pos);
    }, 5000);
    return () => {
      clearInterval(id);
      const pos = usePlayerStore.getState().position;
      if (pos >= 2) void saveResumePosition(resumeId, pos, true);
    };
  }, [playingTask]);

  useEffect(() => {
    return () => {
      setLiveImmersiveMode(false);
      ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {});
    };
  }, []);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (!playingTaskRef.current) return;
      if (state === 'active') {
        const wantLandscape = usePlayerStore.getState().fullscreen;
        ScreenOrientation.lockAsync(
          wantLandscape
            ? ScreenOrientation.OrientationLock.LANDSCAPE
            : ScreenOrientation.OrientationLock.PORTRAIT_UP,
        ).catch(() => {});
      }
    });
    return () => sub.remove();
  }, []);

  const closePlayer = useCallback(() => {
    const cur = playingTaskRef.current;
    if (cur) {
      const key = cur.item.liveId || cur.item.id;
      const pos = usePlayerStore.getState().position;
      const dur = usePlayerStore.getState().duration;
      if (pos >= 2 && (dur <= 0 || pos < dur - 8)) {
        void saveResumePosition(key, pos, true);
      } else if (dur > 0 && pos >= dur - 8) {
        void clearResumePosition(key);
      }
    }
    if (usePlayerStore.getState().fullscreen) {
      usePlayerStore.getState().setFullscreen(false);
    }
    setShowDanmakuList(false);
    setShowDanmakuSettings(false);
    setDanmakuProfile(null);
    setLiveImmersiveMode(false);
    ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {});
    setPlayingTask(null);
  }, []);

  useFocusedBackHandler(() => {
    if (!playingTaskRef.current) return false;
    if (usePlayerStore.getState().fullscreen) {
      usePlayerStore.getState().setFullscreen(false);
      return true;
    }
    closePlayer();
    return true;
  });

  const openInAppPlayer = useCallback(
    async (task: DownloadItem) => {
      const playableUri = await resolveDownloadItemUri(task);
      if (!playableUri) {
        showToast(t('本地文件不存在，请重新下载'));
        return;
      }
      const savedResume = await getResumePosition(task.liveId || task.id).catch(() => 0);
      const resumeAt =
        task.durationSec && task.durationSec > 10 && savedResume >= task.durationSec - 8
          ? 0
          : savedResume;
      let initialDanmaku: DanmakuItem[] = [];
      if (task.type === 'replay' && task.danmakuLocalUri) {
        initialDanmaku = await loadLocalReplayDanmaku(task.danmakuLocalUri);
      }
      setShowDanmakuList(false);
      setShowDanmakuSettings(false);
      setDanmakuProfile(null);
      setPlayingTask({
        item: task,
        uri: playableUri,
        danmaku: initialDanmaku,
        resumeAt,
      });

      if (task.type === 'replay' && !initialDanmaku.length && (task.liveId || task.danmakuUrl)) {
        void fetchReplayDanmakuItems({
          liveId: task.liveId,
          lrcUrl: task.danmakuUrl,
        })
          .then(async (fetched) => {
            if (!fetched.length) return;
            setPlayingTask((prev) =>
              prev && prev.item.id === task.id ? { ...prev, danmaku: fetched } : prev,
            );
            const savedUri = await attachDanmakuToDownload(task.id, fetched);
            if (savedUri) void refresh();
          })
          .catch(() => {});
      }
    },
    [refresh, showToast, t],
  );

  const handleOpenExternal = useCallback(
    async (item: DownloadItem) => {
      try {
        await openDownloadItem(item);
      } catch (e: any) {
        showToast(t('打开失败：{msg}', { msg: e?.message || e }));
      }
    },
    [showToast, t],
  );

  const handleExport = useCallback(
    async (item: DownloadItem) => {
      try {
        await exportExistingDownload(item);
        showToast(t('已保存到系统下载目录'));
        await refresh();
      } catch (error: any) {
        showToast(t('保存失败：{msg}', { msg: error?.message || error }));
      }
    },
    [refresh, showToast, t],
  );

  const handleSaveImageToGallery = useCallback(
    async (item: DownloadItem) => {
      if (savingGallery) return;
      setSavingGallery(true);
      try {
        const updated = await saveDownloadItemToGallery(item);
        setImgPreview((prev) => (prev && prev.id === updated.id ? updated : prev));
        showToast(t('已保存到系统相册'));
        if (
          updated.galleryUri !== item.galleryUri ||
          updated.galleryAssetId !== item.galleryAssetId
        ) {
          await refresh();
        }
      } catch (e: any) {
        const msg = String(e?.message || e || '');
        showToast(msg === '需要相册权限' ? t('需要相册权限') : t('保存失败：{msg}', { msg }));
      } finally {
        setSavingGallery(false);
      }
    },
    [refresh, savingGallery, showToast, t],
  );

  const handleShareImage = useCallback(
    async (item: DownloadItem) => {
      const uri = item.localUri || item.publicUri;
      if (!uri) {
        showToast(t('本地文件不存在，请重新下载'));
        return;
      }
      try {
        if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(uri);
        } else {
          await handleOpenExternal(item);
        }
      } catch {
        showToast(t('分享失败'));
      }
    },
    [handleOpenExternal, showToast, t],
  );

  const retryTask = useCallback(
    async (task: DownloadItem) => {
      try {
        const isResuming = task.status === 'paused' || task.status === 'failed';
        showToast(
          isResuming
            ? t('已继续后台下载，可在「下载管理」查看进度')
            : t('已开始后台下载，可在「下载管理」查看进度'),
        );
        const isReplay = task.type === 'replay';
        const resolveDanmaku =
          isReplay && (task.liveId || task.danmakuUrl)
            ? () => fetchReplayDanmakuItems({ liveId: task.liveId, lrcUrl: task.danmakuUrl })
            : undefined;
        const result = isResuming
          ? await resumeDownloadItem(task.id, {
              resolveDanmaku,
              onProgress: throttledRefresh,
            })
          : await enqueueDownload({
              url: task.url,
              type: task.type,
              name: task.name,
              replayMeta: isReplay
                ? {
                    liveId: task.liveId,
                    title: stripMediaExtension(task.name),
                    nickname: task.nickname,
                    avatar: task.avatar,
                    cover: task.cover,
                    startTime: task.startTime,
                    durationSec: task.durationSec,
                    danmakuUrl: task.danmakuUrl,
                    hostUserId: task.hostUserId,
                  }
                : undefined,
              resolveDanmaku,
              onProgress: throttledRefresh,
            });
        // enqueueDownload/resumeDownloadItem 若因暂停或仍排队而返回非 done 终态，不能提示“下载完成”。
        if (result?.status !== 'done') return;
        showToast(t('下载完成'));
      } catch (error: any) {
        showToast(t('重试失败：{msg}', { msg: error?.message || error }));
      } finally {
        void refresh();
      }
    },
    [refresh, showToast, t, throttledRefresh],
  );

  const pauseTask = useCallback(
    async (task: DownloadItem) => {
      try {
        await pauseDownloadItem(task.id);
      } catch {}
      void refresh();
    },
    [refresh],
  );

  const remove = useCallback(
    (task: DownloadItem, afterDelete?: () => void) => {
      const active = task.status === 'downloading' || task.status === 'queued';
      showDialog(
        active ? t('取消下载') : t('删除下载'),
        active ? t('确定取消当前下载任务并清理临时文件？') : t('将删除该下载项及本地文件，确定？'),
        [
          { text: t('取消'), style: 'cancel' },
          {
            text: active ? t('停止下载') : t('删除'),
            style: 'destructive',
            onPress: async () => {
              try {
                await deleteDownloadItem(task.id);
              } catch {}
              afterDelete?.();
              void refresh();
            },
          },
        ],
      );
    },
    [refresh, t],
  );

  const clearDone = useCallback(() => {
    showDialog(t('清理完成'), t('将删除所有已完成和失败的下载项及本地文件，确定？'), [
      { text: t('取消'), style: 'cancel' },
      {
        text: t('清理'),
        style: 'destructive',
        onPress: async () => {
          try {
            await clearFinishedDownloads();
          } catch {}
          void refresh();
        },
      },
    ]);
  }, [refresh, t]);

  const counts = useMemo(() => {
    const map: Record<CategoryKey, number> = { replay: 0, onmic: 0, video: 0, image: 0, other: 0 };
    for (const item of items) {
      map[downloadCategoryOfItem(item)] += 1;
    }
    return map;
  }, [items]);

  const activeCategory: CategoryKey = category;

  const segmentOptions = useMemo(() => {
    const hasDownloading = (key: CategoryKey) =>
      items.some(
        (i) =>
          downloadCategoryOfItem(i) === key &&
          (i.status === 'downloading' || i.status === 'queued'),
      );
    return [
      {
        key: 'replay' as const,
        label: counts.replay ? `${t('录播')} (${counts.replay})` : t('录播'),
        dot: hasDownloading('replay'),
      },
      {
        key: 'onmic' as const,
        label: counts.onmic ? `${t('上麦录制')} (${counts.onmic})` : t('上麦录制'),
        dot: hasDownloading('onmic'),
      },
      {
        key: 'video' as const,
        label: counts.video ? `${t('普通视频')} (${counts.video})` : t('普通视频'),
        dot: hasDownloading('video'),
      },
      {
        key: 'image' as const,
        label: counts.image ? `${t('图片')} (${counts.image})` : t('图片'),
        dot: hasDownloading('image'),
      },
      {
        key: 'other' as const,
        label: counts.other ? `${t('语音/文件')} (${counts.other})` : t('语音/文件'),
        dot: hasDownloading('other'),
      },
    ];
  }, [counts.image, counts.onmic, counts.other, counts.replay, counts.video, items, t]);

  const filteredItems = useMemo(
    () => items.filter((item) => downloadCategoryOfItem(item) === activeCategory),
    [activeCategory, items],
  );

  const otherActiveDownload = useMemo(() => {
    return (
      items.find(
        (i) =>
          downloadCategoryOfItem(i) !== activeCategory &&
          (i.status === 'downloading' || i.status === 'queued'),
      ) || null
    );
  }, [activeCategory, items]);

  const totalCategoryBytes = useMemo(
    () =>
      filteredItems.reduce((sum, i) => {
        const b = Number(i.totalBytes || i.downloadedBytes || 0);
        return sum + (Number.isFinite(b) && b > 0 ? b : 0);
      }, 0),
    [filteredItems],
  );

  const doneOrFailedTotal = items.filter(
    (item) => item.status === 'done' || item.status === 'failed',
  ).length;

  const doneImageItems = useMemo(
    () =>
      items.filter(
        (item) =>
          downloadCategoryOfItem(item) === 'image' &&
          item.status === 'done' &&
          Boolean(item.localUri || item.url),
      ),
    [items],
  );
  const doneImageUriMap = useMemo(() => {
    const map = new Map<string, DownloadItem>();
    const uris: string[] = [];
    for (const item of doneImageItems) {
      const uri = item.localUri || item.url;
      if (!uri) continue;
      uris.push(uri);
      map.set(uri, item);
    }
    return { uris, map };
  }, [doneImageItems]);
  const previewUrl = imgPreview ? imgPreview.localUri || imgPreview.url || '' : '';
  const previewInitialIndex = useMemo(() => {
    if (!imgPreview || !previewUrl) return 0;
    const idx = doneImageUriMap.uris.indexOf(previewUrl);
    return idx >= 0 ? idx : 0;
  }, [doneImageUriMap.uris, imgPreview, previewUrl]);

  const danmakuListEntries = useMemo<DanmakuListEntry[]>(() => {
    if (!playingTask || playingTask.item.type !== 'replay') return [];
    return playingTask.danmaku.map((d, index) => ({
      id: `dl-dm-${index}-${d.time}`,
      time: d.time,
      nick: d.nick || '',
      text: d.text,
      userId: d.userId,
      avatar: d.avatar,
    }));
  }, [playingTask]);

  const handleSelectCategory = useCallback((next: CategoryKey) => {
    userPickedCategoryRef.current = true;
    setCategory(next);
  }, []);

  const emptyConfig = useMemo(() => {
    if (activeCategory === 'replay') {
      return {
        icon: 'play-box-multiple-outline',
        title: t('暂无已下载的录播'),
        hint: t('可在「直播/回放」长按录播卡片，或播放页点击下载图标保存'),
      };
    }
    if (activeCategory === 'onmic') {
      return {
        icon: 'microphone-outline',
        title: t('暂无上麦录制'),
        hint: t('在上麦房间开启音频录制并保存后，会显示在这里'),
      };
    }
    if (activeCategory === 'video') {
      return {
        icon: 'video-outline',
        title: t('暂无已下载的视频'),
        hint: t('保存房间或动态中的视频后会显示在这里'),
      };
    }
    if (activeCategory === 'image') {
      return {
        icon: 'image-multiple-outline',
        title: t('暂无已下载的图片'),
        hint: t('保存成员图集或消息图片后会显示在这里'),
      };
    }
    return {
      icon: 'folder-outline',
      title: t('暂无语音或文件'),
      hint: t('保存的语音消息或文件会显示在这里'),
    };
  }, [activeCategory, t]);

  if (playingTask) {
    const isReplay = playingTask.item.type === 'replay';
    return (
      <View style={styles.playerPage}>
        <PlayerScreen
          source={{
            kind: 'vod',
            url: playingTask.uri,
            liveId: playingTask.item.liveId,
            coverPortrait: true,
          }}
          meta={{
            title: stripMediaExtension(playingTask.item.name),
            cover: playingTask.item.cover,
          }}
          pocket={
            isReplay
              ? {
                  name: playingTask.item.nickname || stripMediaExtension(playingTask.item.name),
                  avatar: playingTask.item.avatar,
                  liveId: playingTask.item.liveId,
                  replayComments: playingTask.danmaku,
                  onHostPress:
                    playingTask.item.hostUserId || playingTask.item.nickname
                      ? () =>
                          setDanmakuProfile({
                            nick: playingTask.item.nickname,
                            avatar: playingTask.item.avatar,
                            userId: playingTask.item.hostUserId,
                          })
                      : undefined,
                  onCommentPress: (entry) =>
                    setDanmakuProfile({
                      nick: entry.nick,
                      avatar: entry.avatar,
                      userId: entry.userId ? String(entry.userId) : undefined,
                      missingIdMessage: t('录播弹幕未提供用户 ID，无法加载完整资料'),
                    }),
                }
              : undefined
          }
          danmaku={isReplay ? { type: 'lrc', lrcUrl: '' } : { type: 'none' }}
          features={{
            rate: true,
            danmaku: isReplay,
            kernelSwitch: true,
            resume: true,
          }}
          resumeAt={playingTask.resumeAt}
          extraActions={[
            ...(isReplay
              ? [
                  {
                    key: 'danmaku',
                    icon: 'cog',
                    label: t('弹幕设置'),
                    onPress: () => setShowDanmakuSettings(true),
                  },
                  {
                    key: 'danmakuList',
                    icon: 'format-list-bulleted',
                    label: t('弹幕列表'),
                    active: showDanmakuList,
                    onPress: () => setShowDanmakuList((v) => !v),
                  },
                ]
              : []),
            ...(/^https?:\/\//i.test(String(playingTask.item.url || ''))
              ? [
                  {
                    key: 'redownload',
                    icon: 'refresh',
                    label: t('重新下载'),
                    onPress: () => {
                      const targetTask = playingTask.item;
                      closePlayer();
                      void clearResumePosition(targetTask.liveId || targetTask.id);
                      void retryTask(targetTask);
                    },
                  },
                ]
              : []),
            {
              key: 'externalOpen',
              icon: 'open-in-new',
              label: t('外部播放'),
              onPress: () => void handleOpenExternal(playingTask.item),
            },
          ]}
          onClose={closePlayer}
          persistent
        >
          {isReplay ? (
            <DanmakuListSheet
              visible={showDanmakuList}
              onClose={() => setShowDanmakuList(false)}
              entries={danmakuListEntries}
              currentTime={danmakuClock}
              onSeek={(sec) => usePlayerStore.getState().setSeekTarget(sec)}
              live={false}
              loading={false}
              onOpenProfile={(entry) =>
                setDanmakuProfile({
                  nick: entry.nick,
                  avatar: entry.avatar,
                  userId: entry.userId != null ? String(entry.userId) : undefined,
                })
              }
            />
          ) : null}
        </PlayerScreen>

        <UserProfileSheet
          visible={!!danmakuProfile}
          target={danmakuProfile}
          appearance="dark"
          onClose={() => setDanmakuProfile(null)}
          onOpenChat={({ id, name }) => {
            setDanmakuProfile(null);
            navigation.navigate('PrivateMessagesScreen', { targetUserId: id, targetName: name });
          }}
          onOpenMemberPage={({ memberId, name, avatar, member }) => {
            if (usePlayerStore.getState().fullscreen) {
              usePlayerStore.getState().setFullscreen(false);
            }
            setDanmakuProfile(null);
            navigation.navigate('ProfileScreen', {
              memberId,
              memberName: name,
              memberAvatar: avatar,
              member,
              nonce: Date.now(),
            });
          }}
          onFollowChanged={(id, following) => {
            mutateFollowedIdShared(token, id, following);
          }}
        />
        <DanmakuSettingsSheet
          staticFeed
          visible={showDanmakuSettings}
          onClose={() => setShowDanmakuSettings(false)}
        />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <ScreenHeader
        title={t('下载管理')}
        style={{
          paddingLeft: duoStageInsets.left + 12,
          paddingRight: duoStageInsets.right + 12,
        }}
        right={
          <HeaderAction label={t('清理')} onPress={clearDone} disabled={doneOrFailedTotal === 0} />
        }
      />

      <View style={{ flex: 1 }}>
        <View style={styles.topTabsWrap}>
          <GlassSegmentedScroll
            options={segmentOptions}
            value={activeCategory}
            onChange={handleSelectCategory}
            labelFontSize={13}
            cellPaddingHorizontal={11}
            contentContainerStyle={{
              paddingLeft: 14 + duoStageInsets.left,
              paddingRight: 14 + duoStageInsets.right,
            }}
          />

          {otherActiveDownload ? (
            <ScalePressable
              onPress={() => handleSelectCategory(downloadCategoryOfItem(otherActiveDownload))}
              pressedScale={0.98}
              style={[
                styles.crossNotice,
                {
                  marginLeft: 14 + duoStageInsets.left,
                  marginRight: 14 + duoStageInsets.right,
                  backgroundColor: palette.tintSoft,
                  borderColor: palette.innerStroke,
                },
              ]}
            >
              <ActivityIndicator size="small" color={palette.tint} />
              <Text style={[styles.crossNoticeText, { color: palette.label }]} numberOfLines={1}>
                {t('{name} 正在下载 ({pct}%) · 点击查看', {
                  name: stripMediaExtension(otherActiveDownload.name),
                  pct: Math.round((otherActiveDownload.progress || 0) * 100),
                })}
              </Text>
              <MaterialCommunityIcons name="chevron-right" size={16} color={palette.tint} />
            </ScalePressable>
          ) : null}

          {filteredItems.length > 0 ? (
            <View
              style={[
                styles.summaryRow,
                {
                  paddingLeft: 18 + duoStageInsets.left,
                  paddingRight: 18 + duoStageInsets.right,
                },
              ]}
            >
              <Text style={[styles.summaryText, { color: palette.labelSecondary }]}>
                {t('{count} 项', { count: filteredItems.length })}
                {totalCategoryBytes > 0 ? ` · ${formatBytes(totalCategoryBytes)}` : ''}
              </Text>
              {activeCategory === 'replay' ? (
                <Text style={[styles.summaryHint, { color: palette.labelTertiary }]}>
                  {t('点击使用内置播放器（含弹幕）')}
                </Text>
              ) : activeCategory === 'image' ? (
                <Text style={[styles.summaryHint, { color: palette.labelTertiary }]}>
                  {t('长按图片可快速删除')}
                </Text>
              ) : null}
            </View>
          ) : null}
        </View>

        <PerfFlatList
          key={activeCategory === 'image' ? 'dl-grid-image' : 'dl-list-media'}
          data={filteredItems}
          numColumns={activeCategory === 'image' ? 3 : 1}
          columnWrapperStyle={activeCategory === 'image' ? styles.imageGridRow : undefined}
          keyExtractor={(item) => item.id}
          contentContainerStyle={[
            activeCategory === 'image' ? styles.imageGridList : styles.list,
            {
              paddingLeft: (activeCategory === 'image' ? 10 : 12) + duoStageInsets.left,
              paddingRight: (activeCategory === 'image' ? 10 : 12) + duoStageInsets.right,
              paddingBottom: listBottomInset,
            },
          ]}
          initialNumToRender={12}
          maxToRenderPerBatch={12}
          windowSize={7}
          ListEmptyComponent={
            loadedOnce ? (
              <EmptyState
                icon={emptyConfig.icon}
                title={emptyConfig.title}
                hint={emptyConfig.hint}
              />
            ) : null
          }
          renderItem={({ item: task }) => {
            const progress = Math.round((task.progress || 0) * 100);

            if (activeCategory === 'image') {
              const hasAnyUri = Boolean(task.localUri || task.url);
              return (
                <View style={{ width: imageTileSize }}>
                  <ScalePressable
                    style={[
                      styles.imageTile,
                      {
                        backgroundColor: palette.fill2,
                        borderColor: palette.hairline,
                      },
                    ]}
                    pressedScale={0.97}
                    onPress={() => {
                      if (task.status === 'done') setImgPreview(task);
                      else if (task.status === 'failed' || task.status === 'paused')
                        void retryTask(task);
                    }}
                    onLongPress={() => remove(task)}
                  >
                    {hasAnyUri ? (
                      <DownloadLocalImage
                        localUri={task.localUri}
                        remoteUrl={task.url}
                        style={styles.imageTileImg}
                        resizeMode="cover"
                      />
                    ) : (
                      <View style={styles.imagePlaceholder}>
                        <MaterialCommunityIcons
                          name="image-outline"
                          size={28}
                          color={palette.labelTertiary}
                        />
                      </View>
                    )}

                    {task.status === 'downloading' || task.status === 'queued' ? (
                      <View style={styles.imageStateOverlay}>
                        <ActivityIndicator size="small" color="#FFFFFF" />
                        <Text style={styles.imageStateText}>{progress}%</Text>
                      </View>
                    ) : task.status === 'paused' ? (
                      <View style={styles.imageStateOverlay}>
                        <MaterialCommunityIcons
                          name="play-circle-outline"
                          size={22}
                          color="#FFFFFF"
                        />
                        <Text style={styles.imageStateText}>{t('继续')}</Text>
                      </View>
                    ) : task.status === 'failed' ? (
                      <View style={styles.imageStateOverlay}>
                        <MaterialCommunityIcons name="refresh" size={22} color="#FF6B6B" />
                        <Text style={styles.imageStateText}>{t('重试')}</Text>
                      </View>
                    ) : null}
                  </ScalePressable>
                </View>
              );
            }

            if (activeCategory === 'replay') {
              const dateTag =
                formatReplayDateTag(task.startTime) || formatTimestamp(task.createdAt).slice(0, 10);
              const metaLine = [
                task.nickname,
                dateTag,
                task.durationSec ? formatDuration(task.durationSec) : '',
              ]
                .filter(Boolean)
                .join(' · ');
              const cleanName = stripMediaExtension(task.name);
              const subtitleDiffers =
                task.nickname && cleanName.startsWith(task.nickname)
                  ? cleanName.slice(task.nickname.length).replace(/^[_\-\s]+/, '')
                  : cleanName;

              return (
                <GlassSurface
                  radius={22}
                  role="card"
                  frostedOnly
                  style={[
                    styles.replayCard,
                    {
                      backgroundColor: 'transparent',
                      borderColor: palette.innerStroke,
                    },
                  ]}
                >
                  <ScalePressable
                    style={styles.replayMainTap}
                    pressedScale={0.985}
                    disabled={task.status !== 'done'}
                    onPress={() => void openInAppPlayer(task)}
                  >
                    <View style={[styles.replayCoverWrap, { backgroundColor: palette.fill3 }]}>
                      <DownloadVideoThumb
                        task={task}
                        style={styles.replayCoverImg}
                        fallbackIcon="play-box-multiple"
                        fallbackBg={palette.tintSoft}
                        iconColor={palette.tint}
                      />
                      {task.status === 'done' ? (
                        <View style={styles.replayPlayBadge}>
                          <MaterialCommunityIcons name="play" size={18} color="#FFFFFF" />
                        </View>
                      ) : null}
                      {task.durationSec && task.durationSec > 0 ? (
                        <View style={styles.replayDurPill}>
                          <Text style={styles.replayDurText}>
                            {formatDuration(task.durationSec)}
                          </Text>
                        </View>
                      ) : null}
                    </View>

                    <View style={styles.replayBody}>
                      <Text
                        style={[styles.replayTitle, { color: palette.label }]}
                        numberOfLines={2}
                      >
                        {subtitleDiffers || cleanName}
                      </Text>
                      {metaLine ? (
                        <Text
                          style={[styles.replayMeta, { color: palette.labelSecondary }]}
                          numberOfLines={1}
                        >
                          {metaLine}
                        </Text>
                      ) : null}

                      {task.status === 'done' ? (
                        <View style={styles.replayPills}>
                          {task.danmakuCount && task.danmakuCount > 0 ? (
                            <View
                              style={[styles.replayPill, { backgroundColor: palette.tintSoft }]}
                            >
                              <MaterialCommunityIcons
                                name="comment-text-multiple-outline"
                                size={11}
                                color={palette.tint}
                              />
                              <Text style={[styles.replayPillText, { color: palette.tint }]}>
                                {t('{count} 弹幕', { count: task.danmakuCount })}
                              </Text>
                            </View>
                          ) : null}
                          <View style={[styles.replayPill, { backgroundColor: palette.fill2 }]}>
                            <Text
                              style={[styles.replayPillText, { color: palette.labelSecondary }]}
                            >
                              {formatBytes(task.totalBytes || task.downloadedBytes)}
                            </Text>
                          </View>
                          <View style={[styles.replayPill, { backgroundColor: palette.fill2 }]}>
                            <Text
                              style={[styles.replayPillText, { color: palette.labelSecondary }]}
                            >
                              {task.publicUri ? t('已存系统下载') : t('本地已缓存')}
                            </Text>
                          </View>
                        </View>
                      ) : (
                        <>
                          <View style={[styles.progressTrack, { backgroundColor: palette.fill3 }]}>
                            <View
                              style={[
                                styles.progressFill,
                                {
                                  backgroundColor:
                                    task.status === 'failed'
                                      ? palette.danger
                                      : task.status === 'paused'
                                        ? palette.labelTertiary
                                        : palette.tint,
                                  width: `${progress}%`,
                                },
                              ]}
                            />
                          </View>
                          <View style={styles.taskMetaRow}>
                            <Text
                              style={[
                                styles.taskStatus,
                                {
                                  color:
                                    task.status === 'failed'
                                      ? palette.danger
                                      : palette.labelSecondary,
                                },
                              ]}
                              numberOfLines={1}
                            >
                              {task.status === 'failed'
                                ? t('失败：{msg}', { msg: task.error || '' })
                                : task.status === 'paused'
                                  ? task.downloadedBytes && task.downloadedBytes > 0
                                    ? t('已暂停 · {downloaded} / {total}', {
                                        downloaded: formatBytes(task.downloadedBytes),
                                        total: formatBytes(task.totalBytes),
                                      })
                                    : t('已暂停 · 点击继续')
                                  : task.status === 'queued'
                                    ? t('排队中')
                                    : t('下载中 {downloaded} / {total}', {
                                        downloaded: formatBytes(task.downloadedBytes),
                                        total: formatBytes(task.totalBytes),
                                      })}
                            </Text>
                            <Text style={[styles.taskPercent, { color: palette.labelTertiary }]}>
                              {progress}%
                            </Text>
                          </View>
                        </>
                      )}
                    </View>
                  </ScalePressable>

                  <View style={styles.replayActions}>
                    {task.status === 'done' && (task.localUri || task.publicUri || task.url) ? (
                      <DownloadGlassActionBtn
                        accessibilityLabel={t('存到相册')}
                        disabled={savingGallery}
                        onPress={() => void handleSaveImageToGallery(task)}
                        icon="content-save-outline"
                        color={palette.tint}
                        androidBg={palette.tintSoft}
                      />
                    ) : null}
                    {task.status === 'done' &&
                    Platform.OS === 'android' &&
                    isMediaTrimAvailable &&
                    (task.localUri || task.publicUri) ? (
                      <DownloadGlassActionBtn
                        accessibilityLabel={t('无损切片导出')}
                        onPress={() => openTrimModal(task)}
                        icon="content-cut"
                        color={palette.tint}
                        androidBg={palette.tintSoft}
                      />
                    ) : null}
                    {task.status === 'done' && Platform.OS === 'android' && !task.publicUri ? (
                      <DownloadGlassActionBtn
                        accessibilityLabel={t('保存到系统下载目录')}
                        onPress={() => void handleExport(task)}
                        icon="folder-download-outline"
                        color={palette.tint}
                        androidBg={palette.tintSoft}
                      />
                    ) : null}
                    {task.status === 'downloading' || task.status === 'queued' ? (
                      <DownloadGlassActionBtn
                        accessibilityLabel={t('暂停下载')}
                        onPress={() => void pauseTask(task)}
                        icon="pause"
                        color={palette.tint}
                        androidBg={palette.tintSoft}
                      />
                    ) : null}
                    {task.status === 'paused' || task.status === 'failed' ? (
                      <DownloadGlassActionBtn
                        accessibilityLabel={task.status === 'paused' ? t('继续下载') : t('重试')}
                        onPress={() => void retryTask(task)}
                        icon={task.status === 'paused' ? 'play' : 'refresh'}
                        color={palette.tint}
                        androidBg={palette.tintSoft}
                      />
                    ) : null}
                    <DownloadGlassActionBtn
                      accessibilityLabel={t('删除')}
                      onPress={() => remove(task)}
                      icon={
                        task.status === 'done' ||
                        task.status === 'failed' ||
                        task.status === 'paused'
                          ? 'delete-outline'
                          : 'close'
                      }
                      color={palette.danger}
                    />
                  </View>
                </GlassSurface>
              );
            }

            const isVideo = task.type === 'video';
            const isAudio = task.type === 'audio' || task.type === 'voice';
            if (isAudio && task.status === 'done') {
              const audioPlayableUri = task.localUri || task.publicUri || task.url;
              const audioMeta = [
                task.streamMode === 'small'
                  ? t('小房间')
                  : task.streamMode === 'big'
                    ? t('大房间')
                    : '',
                task.durationSec ? formatDuration(task.durationSec) : '',
                formatBytes(task.totalBytes || task.downloadedBytes),
                task.publicUri ? t('已存系统下载') : t('仅保存在应用内'),
              ]
                .filter(Boolean)
                .join(' · ');
              const canExportPublic =
                Platform.OS === 'android' && Number(Platform.Version) >= 29 && !task.publicUri;
              return (
                <GlassSurface
                  radius={22}
                  role="card"
                  frostedOnly
                  style={[
                    styles.audioCard,
                    {
                      backgroundColor: 'transparent',
                      borderColor: palette.innerStroke,
                    },
                  ]}
                >
                  <View style={styles.audioTopRow}>
                    {task.avatar ? (
                      <NetworkImage
                        source={{ uri: thumbUrl(task.avatar, 128) }}
                        style={styles.audioAvatar}
                        resizeMode="cover"
                      />
                    ) : (
                      <View
                        style={[
                          styles.taskThumb,
                          styles.taskThumbIcon,
                          { backgroundColor: palette.tintSoft },
                        ]}
                      >
                        <MaterialCommunityIcons
                          name={typeIcon(task.type)}
                          size={22}
                          color={palette.tint}
                        />
                      </View>
                    )}
                    <View style={styles.taskBody}>
                      <Text style={[styles.taskName, { color: palette.label }]} numberOfLines={1}>
                        {stripMediaExtension(task.name)}
                      </Text>
                      <Text
                        style={[styles.taskDoneSub, { color: palette.labelSecondary }]}
                        numberOfLines={1}
                      >
                        {audioMeta}
                      </Text>
                    </View>
                    <View style={styles.taskActions}>
                      {canExportPublic ? (
                        <DownloadGlassActionBtn
                          accessibilityLabel={t('保存到系统下载目录')}
                          onPress={() => void handleExport(task)}
                          icon="folder-download-outline"
                          color={palette.tint}
                          androidBg={palette.tintSoft}
                        />
                      ) : (
                        <DownloadGlassActionBtn
                          accessibilityLabel={t('分享保存')}
                          onPress={() => void handleShareImage(task)}
                          icon="share-variant-outline"
                          color={palette.tint}
                          androidBg={palette.tintSoft}
                        />
                      )}
                      <DownloadGlassActionBtn
                        accessibilityLabel={t('删除')}
                        onPress={() => remove(task)}
                        icon="delete-outline"
                        color={palette.danger}
                      />
                    </View>
                  </View>
                  {audioPlayableUri ? (
                    <View style={styles.audioBarWrap}>
                      <VoiceMessageBar
                        fullWidth
                        url={audioPlayableUri}
                        duration={task.durationSec || 0}
                        onFallbackPlay={() => void handleOpenExternal(task)}
                      />
                    </View>
                  ) : null}
                </GlassSurface>
              );
            }
            return (
              <GlassSurface
                radius={22}
                role="card"
                frostedOnly
                style={[
                  styles.task,
                  {
                    backgroundColor: 'transparent',
                    borderColor: palette.innerStroke,
                  },
                ]}
              >
                <ScalePressable
                  style={styles.taskMainTap}
                  pressedScale={0.985}
                  disabled={task.status !== 'done'}
                  onPress={() => {
                    if (isVideo) void openInAppPlayer(task);
                    else void handleOpenExternal(task);
                  }}
                >
                  {isVideo ? (
                    <View style={[styles.videoThumbWrap, { backgroundColor: palette.fill3 }]}>
                      <DownloadVideoThumb
                        task={task}
                        style={styles.videoThumbImg}
                        fallbackIcon={typeIcon(task.type)}
                        fallbackBg={palette.tintSoft}
                        iconColor={palette.tint}
                      />
                      {task.status === 'done' ? (
                        <View style={styles.videoThumbPlayBadge}>
                          <MaterialCommunityIcons name="play" size={16} color="#FFFFFF" />
                        </View>
                      ) : null}
                    </View>
                  ) : (
                    <View
                      style={[
                        styles.taskThumb,
                        styles.taskThumbIcon,
                        { backgroundColor: palette.tintSoft },
                      ]}
                    >
                      <MaterialCommunityIcons
                        name={typeIcon(task.type)}
                        size={22}
                        color={palette.tint}
                      />
                    </View>
                  )}
                  <View style={styles.taskBody}>
                    <Text style={[styles.taskName, { color: palette.label }]} numberOfLines={1}>
                      {stripMediaExtension(task.name)}
                    </Text>
                    {task.status === 'done' ? (
                      <Text
                        style={[styles.taskDoneSub, { color: palette.labelSecondary }]}
                        numberOfLines={1}
                      >
                        {formatBytes(task.totalBytes || task.downloadedBytes)} ·{' '}
                        {task.publicUri ? t('已存系统下载') : t('仅保存在应用内')}
                      </Text>
                    ) : (
                      <>
                        <View style={[styles.progressTrack, { backgroundColor: palette.fill3 }]}>
                          <View
                            style={[
                              styles.progressFill,
                              {
                                backgroundColor:
                                  task.status === 'failed'
                                    ? palette.danger
                                    : task.status === 'paused'
                                      ? palette.labelTertiary
                                      : palette.tint,
                                width: `${progress}%`,
                              },
                            ]}
                          />
                        </View>
                        <View style={styles.taskMetaRow}>
                          <Text
                            style={[
                              styles.taskStatus,
                              {
                                color:
                                  task.status === 'failed'
                                    ? palette.danger
                                    : palette.labelSecondary,
                              },
                            ]}
                            numberOfLines={1}
                          >
                            {task.status === 'failed'
                              ? t('失败：{msg}', { msg: task.error || '' })
                              : task.status === 'paused'
                                ? task.downloadedBytes && task.downloadedBytes > 0
                                  ? t('已暂停 · {downloaded} / {total}', {
                                      downloaded: formatBytes(task.downloadedBytes),
                                      total: formatBytes(task.totalBytes),
                                    })
                                  : t('已暂停 · 点击继续')
                                : task.status === 'queued'
                                  ? t('排队中')
                                  : t('下载中 {downloaded} / {total}', {
                                      downloaded: formatBytes(task.downloadedBytes),
                                      total: formatBytes(task.totalBytes),
                                    })}
                          </Text>
                          <Text style={[styles.taskPercent, { color: palette.labelTertiary }]}>
                            {progress}%
                          </Text>
                        </View>
                      </>
                    )}
                  </View>
                </ScalePressable>

                <View style={styles.taskActions}>
                  {task.status === 'done' &&
                  isVideo &&
                  (task.localUri || task.publicUri || task.url) ? (
                    <DownloadGlassActionBtn
                      accessibilityLabel={t('存到相册')}
                      disabled={savingGallery}
                      onPress={() => void handleSaveImageToGallery(task)}
                      icon="content-save-outline"
                      color={palette.tint}
                      androidBg={palette.tintSoft}
                    />
                  ) : null}
                  {task.status === 'done' &&
                  Platform.OS === 'android' &&
                  isMediaTrimAvailable &&
                  isVideo &&
                  (task.localUri || task.publicUri) ? (
                    <DownloadGlassActionBtn
                      accessibilityLabel={t('无损切片导出')}
                      onPress={() => openTrimModal(task)}
                      icon="content-cut"
                      color={palette.tint}
                      androidBg={palette.tintSoft}
                    />
                  ) : null}
                  {task.status === 'done' && Platform.OS === 'android' && !task.publicUri ? (
                    <DownloadGlassActionBtn
                      accessibilityLabel={t('保存到系统下载目录')}
                      onPress={() => void handleExport(task)}
                      icon="folder-download-outline"
                      color={palette.tint}
                      androidBg={palette.tintSoft}
                    />
                  ) : null}
                  {task.status === 'downloading' || task.status === 'queued' ? (
                    <DownloadGlassActionBtn
                      accessibilityLabel={t('暂停下载')}
                      onPress={() => void pauseTask(task)}
                      icon="pause"
                      color={palette.tint}
                      androidBg={palette.tintSoft}
                    />
                  ) : null}
                  {task.status === 'paused' || task.status === 'failed' ? (
                    <DownloadGlassActionBtn
                      accessibilityLabel={task.status === 'paused' ? t('继续下载') : t('重试')}
                      onPress={() => void retryTask(task)}
                      icon={task.status === 'paused' ? 'play' : 'refresh'}
                      color={palette.tint}
                      androidBg={palette.tintSoft}
                    />
                  ) : null}
                  <DownloadGlassActionBtn
                    accessibilityLabel={t('删除')}
                    onPress={() => remove(task)}
                    icon={
                      task.status === 'done' ||
                      task.status === 'failed' ||
                      task.status === 'paused'
                        ? 'delete-outline'
                        : 'close'
                    }
                    color={palette.danger}
                  />
                </View>
              </GlassSurface>
            );
          }}
        />
      </View>

      {imgPreview && previewUrl ? (
        <ZoomImageModal
          url={previewUrl}
          images={doneImageUriMap.uris.length > 1 ? doneImageUriMap.uris : undefined}
          initialIndex={previewInitialIndex}
          onClose={() => setImgPreview(null)}
          downloadLabel={t('存到相册')}
          downloadIcon="content-save-outline"
          onDownload={(activeUri) => {
            const target = doneImageUriMap.map.get(activeUri) || imgPreview;
            return handleSaveImageToGallery(target);
          }}
          onShare={(activeUri) => {
            const target = doneImageUriMap.map.get(activeUri) || imgPreview;
            void handleShareImage(target);
          }}
          onDelete={(activeUri) => {
            const target = doneImageUriMap.map.get(activeUri) || imgPreview;
            setImgPreview(null);
            setTimeout(() => remove(target), 260);
          }}
        />
      ) : null}

      {trimTask ? (
        <Modal
          visible
          transparent
          presentationStyle="overFullScreen"
          animationType="slide"
          onRequestClose={() => {
            if (!trimBusy) setTrimTask(null);
          }}
        >
        <View style={styles.trimShade}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => {
              if (!trimBusy) setTrimTask(null);
            }}
          />
          <View
            style={[
              styles.trimSheet,
              { backgroundColor: palette.surface, paddingBottom: Math.max(insets.bottom, 18) },
            ]}
          >
            <View style={styles.trimHeader}>
              <Text style={[styles.trimTitle, { color: palette.label }]}>{t('无损切片导出')}</Text>
              <TouchableOpacity
                onPress={() => {
                  if (!trimBusy) setTrimTask(null);
                }}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <MaterialCommunityIcons name="close" size={20} color={palette.labelSecondary} />
              </TouchableOpacity>
            </View>
            {trimTask ? (
              <Text style={[styles.trimSub, { color: palette.labelSecondary }]} numberOfLines={2}>
                {stripMediaExtension(trimTask.name)}
              </Text>
            ) : null}
            <View style={styles.trimFieldRow}>
              <Text style={[styles.trimFieldLabel, { color: palette.labelSecondary }]}>
                {t('开始时间')}
              </Text>
              <View style={styles.trimInputGroup}>
                <ScalePressable
                  onPress={() => shiftTrimInput('start', -10_000)}
                  style={[styles.trimStepBtn, { backgroundColor: palette.fill2 }]}
                >
                  <Text style={[styles.trimStepText, { color: palette.label }]}>-10s</Text>
                </ScalePressable>
                <TextInput
                  style={[
                    styles.trimInput,
                    { color: palette.label, backgroundColor: palette.fill2 },
                  ]}
                  value={trimStartText}
                  onChangeText={setTrimStartText}
                  placeholder="00:00"
                  placeholderTextColor={palette.labelTertiary}
                />
                <ScalePressable
                  onPress={() => shiftTrimInput('start', 10_000)}
                  style={[styles.trimStepBtn, { backgroundColor: palette.fill2 }]}
                >
                  <Text style={[styles.trimStepText, { color: palette.label }]}>+10s</Text>
                </ScalePressable>
              </View>
            </View>
            <View style={styles.trimFieldRow}>
              <Text style={[styles.trimFieldLabel, { color: palette.labelSecondary }]}>
                {t('结束时间')}
              </Text>
              <View style={styles.trimInputGroup}>
                <ScalePressable
                  onPress={() => shiftTrimInput('end', -10_000)}
                  style={[styles.trimStepBtn, { backgroundColor: palette.fill2 }]}
                >
                  <Text style={[styles.trimStepText, { color: palette.label }]}>-10s</Text>
                </ScalePressable>
                <TextInput
                  style={[
                    styles.trimInput,
                    { color: palette.label, backgroundColor: palette.fill2 },
                  ]}
                  value={trimEndText}
                  onChangeText={setTrimEndText}
                  placeholder="01:00"
                  placeholderTextColor={palette.labelTertiary}
                />
                <ScalePressable
                  onPress={() => shiftTrimInput('end', 10_000)}
                  style={[styles.trimStepBtn, { backgroundColor: palette.fill2 }]}
                >
                  <Text style={[styles.trimStepText, { color: palette.label }]}>+10s</Text>
                </ScalePressable>
              </View>
            </View>
            <Text style={[styles.trimHint, { color: palette.labelTertiary }]}>
              {t('直接重封装原流音视频轨，不重编码；实际起点会自动对齐最近关键帧')}
            </Text>
            {trimResult ? (
              <View style={[styles.trimResultBox, { backgroundColor: palette.tintSoft }]}>
                <Text style={[styles.trimResultText, { color: palette.tint }]} numberOfLines={2}>
                  {trimResult.fileName} · {formatBytes(trimResult.sizeBytes)}
                </Text>
                <TouchableOpacity
                  style={[styles.trimShareBtn, { backgroundColor: palette.tint }]}
                  onPress={() => {
                    void Sharing.shareAsync(trimResult.cacheUri, { mimeType: 'video/mp4' }).catch(
                      () => {},
                    );
                  }}
                >
                  <Text style={styles.trimShareText}>{t('分享切片')}</Text>
                </TouchableOpacity>
              </View>
            ) : null}
            <TouchableOpacity
              style={[
                styles.trimExportBtn,
                { backgroundColor: palette.tint, opacity: trimBusy ? 0.65 : 1 },
              ]}
              disabled={trimBusy}
              onPress={() => void runTrimExport()}
            >
              {trimBusy ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.trimExportText}>{t('开始无损导出')}</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: 'transparent' },
  playerPage: { flex: 1, backgroundColor: '#000000' },
  topTabsWrap: { paddingTop: 4, paddingBottom: 6, gap: 8 },
  crossNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 14,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
  },
  crossNoticeText: { flex: 1, fontSize: 12, fontFamily: fontFamily.system, fontWeight: '600' },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  summaryText: { fontSize: 12, fontFamily: fontFamily.system, fontWeight: '600' },
  summaryHint: { fontSize: 11, fontFamily: fontFamily.system },

  list: { paddingHorizontal: 12, paddingTop: 4 },
  imageGridList: { paddingHorizontal: 10, paddingTop: 4 },
  imageGridRow: { gap: 8, marginBottom: 8 },
  imageTile: {
    width: '100%',
    aspectRatio: 1,
    borderRadius: 16,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  imageTileImg: { width: '100%', height: '100%' },
  imagePlaceholder: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  imageStateOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.52)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  imageStateText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontFamily: fontFamily.system,
    fontWeight: '700',
  },

  replayCard: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
    padding: 10,
    borderRadius: radii.lg,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
  },
  replayMainTap: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  replayCoverWrap: {
    width: 76,
    height: 92,
    borderRadius: 14,
    borderCurve: 'continuous',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  replayCoverImg: { width: '100%', height: '100%' },
  replayCoverFallback: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  replayPlayBadge: {
    position: 'absolute',
    width: 32,
    height: 32,
    borderRadius: 16,
    borderCurve: 'continuous',
    backgroundColor: 'rgba(0,0,0,0.54)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  replayDurPill: {
    position: 'absolute',
    right: 4,
    bottom: 4,
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 6,
    borderCurve: 'continuous',
    backgroundColor: 'rgba(0,0,0,0.68)',
  },
  replayDurText: {
    color: '#FFFFFF',
    fontSize: 9.5,
    fontFamily: fontFamily.system,
    fontWeight: '700',
  },
  replayBody: { flex: 1, minWidth: 0 },
  replayTitle: {
    fontSize: 14.5,
    lineHeight: 20,
    fontFamily: fontFamily.system,
    fontWeight: '700',
  },
  replayMeta: { fontSize: 12, fontFamily: fontFamily.system, marginTop: 3 },
  replayPills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 7 },
  replayPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: radii.pill,
    borderCurve: 'continuous',
  },
  replayPillText: { fontSize: 10.5, fontFamily: fontFamily.system, fontWeight: '600' },
  replayActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    marginLeft: 10,
  },

  task: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
    padding: 12,
    borderRadius: radii.lg,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
  },
  audioCard: {
    marginBottom: 8,
    padding: 12,
    borderRadius: radii.lg,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  audioTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  audioAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderCurve: 'continuous',
    marginRight: 12,
  },
  audioBarWrap: {
    width: '100%',
  },
  taskMainTap: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center' },
  taskThumb: {
    width: 48,
    height: 48,
    borderRadius: 12,
    borderCurve: 'continuous',
    marginRight: 12,
  },
  videoThumbWrap: {
    width: 60,
    height: 60,
    borderRadius: 14,
    borderCurve: 'continuous',
    overflow: 'hidden',
    marginRight: 12,
    position: 'relative',
  },
  videoThumbImg: { width: '100%', height: '100%' },
  videoThumbPlayBadge: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    marginTop: -13,
    marginLeft: -13,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: 'rgba(0,0,0,0.48)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  taskThumbIcon: { alignItems: 'center', justifyContent: 'center' },
  taskBody: { flex: 1, minWidth: 0 },
  taskName: { fontSize: 14, fontFamily: fontFamily.system, fontWeight: '600' },
  taskDoneSub: { fontSize: 12, fontFamily: fontFamily.system, marginTop: 4 },
  progressTrack: {
    height: 4,
    marginTop: 8,
    borderRadius: 2,
    borderCurve: 'continuous',
    overflow: 'hidden',
    backgroundColor: 'transparent',
  },
  progressFill: { height: 4, borderRadius: 2, borderCurve: 'continuous' },
  taskMetaRow: { flexDirection: 'row', alignItems: 'center', marginTop: 6 },
  taskStatus: { fontSize: 11, fontFamily: fontFamily.system, flex: 1 },
  taskPercent: { fontSize: 11, fontWeight: '800' },
  taskActions: { flexDirection: 'row', alignItems: 'center', gap: 10, marginLeft: 10 },
  iosActionGlass: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  actionBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
  },

  trimShade: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.52)',
    justifyContent: 'flex-end',
  },
  trimSheet: {
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderCurve: 'continuous',
    paddingHorizontal: 16,
    paddingTop: 14,
  },
  trimHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  trimTitle: {
    fontSize: 16,
    fontFamily: fontFamily.system,
    fontWeight: '700',
  },
  trimSub: {
    fontSize: 13,
    fontFamily: fontFamily.system,
    marginBottom: 14,
  },
  trimFieldRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
    gap: 10,
  },
  trimFieldLabel: {
    fontSize: 13,
    fontFamily: fontFamily.system,
    fontWeight: '600',
    minWidth: 64,
  },
  trimInputGroup: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  trimStepBtn: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
    borderCurve: 'continuous',
  },
  trimStepText: {
    fontSize: 12,
    fontFamily: fontFamily.system,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  trimInput: {
    flex: 1,
    height: 38,
    borderRadius: 10,
    borderCurve: 'continuous',
    paddingHorizontal: 10,
    textAlign: 'center',
    fontSize: 14,
    fontFamily: fontFamily.system,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  trimHint: {
    fontSize: 11.5,
    fontFamily: fontFamily.system,
    lineHeight: 16,
    marginBottom: 12,
  },
  trimResultBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderCurve: 'continuous',
    marginBottom: 12,
  },
  trimResultText: {
    flex: 1,
    fontSize: 12,
    fontFamily: fontFamily.system,
    fontWeight: '600',
  },
  trimShareBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
    borderCurve: 'continuous',
  },
  trimShareText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontFamily: fontFamily.system,
    fontWeight: '700',
  },
  trimExportBtn: {
    height: 44,
    borderRadius: 14,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  trimExportText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontFamily: fontFamily.system,
    fontWeight: '700',
  },
});
