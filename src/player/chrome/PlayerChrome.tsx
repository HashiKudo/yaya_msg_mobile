import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  FlatList,
  GestureResponderEvent,
  Image,
  Keyboard,
  Linking,
  Modal,
  PanResponder,
  Platform,
  PlatformColor,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { LiquidGlassView } from 'react-native-liquid-glassmorphism';
import * as Sharing from 'expo-sharing';
import MaterialCommunityIcons from 'react-native-vector-icons/MaterialCommunityIcons';
import { NetworkImage } from '../../components/NetworkImage';
import { AVATAR_THUMB_WIDTH } from '../../utils/imageThumb';
import { usePlayerStore } from '../store/playerStore';
import { isRtmpUrl } from '../resolve/streamResolver';
import { PlayerFeatures, PocketComment, PocketPlayerInfo } from '../types';
import { useI18n } from '../../i18n';
import { Palettes, usePalette, fontFamily } from '../../theme';
import { formatPlayTime } from './FullscreenManager';
import { useSafeAreaInsets } from '../../hooks/useSafeAreaInsets';
import { computeDuoStageInsets, useDuoLayout } from '../../hooks/useDuoLayout';
import {
  removeVerticalBackEntry,
  removeVerticalToolbarEntry,
  setVerticalBackEntry,
  setVerticalToolbarEntry,
  useBottomDockVisible,
} from '../../components/DockPortal';
import { FloatingHeaderAction } from '../../components/FloatingTabHeader';
import { IosLiquidSheet } from '../../components/IosLiquidSheet';
import { LiquidGlassCloseButton } from '../../components/LiquidGlassCloseButton';
import { useKeyboardHeight } from '../../hooks/useKeyboardHeight';
import {
  DownloadItem,
  enqueueDownload,
  findDownloadByUrl,
  peekDownloadByUrl,
  resolvePlayableUri,
  subscribeDownloads,
} from '../../services/downloads';
import { pickDownloadableReplayUrls } from '../../utils/hlsParse';
import { fetchReplayDanmakuItems } from '../../services/replayDanmaku';
import { showDialog } from '../../components/AppDialog';
import { useSettingsStore, useUiStore } from '../../store';
import { clampVodPlaybackRate, saveSettings } from '../../services/settings';
import { errorMessage, pickText, unwrapList } from '../../utils/data';
import { logWarn } from '../../utils/runtimeLog';
import pocketApi from '../../api/pocket48';
import { clearGiftEffectQueue } from '../../services/giftEffect';
import { DanmakuFeedHeight, useDanmakuSettings } from '../../store/danmakuSettings';
import { replayDanmakuCount } from '../../utils/danmaku';
import { getLiveUserAvatar, normalizeLiveAvatar } from '../../services/liveAvatarCache';
import {
  captureVideoFrame,
  isVideoSnapshotAvailable,
  type SnapshotResult,
} from '../../native/VideoSnapshot';
import { IosAirPlayButton, isIosAirPlayAvailable } from '../../native/IosAirPlayButton';
import { ReplayClipStudio } from '../../components/ReplayClipStudio';
import { supportsClips } from '../../services/replayClip';
import { enterPipMode } from '../../utils/pip';
import {
  buildDanmakuHeatmap,
  findDanmakuPeaks,
  searchReplayDanmaku,
} from '../../utils/danmakuHeatmap';

interface Props {
  pocket?: PocketPlayerInfo;
  features?: PlayerFeatures;
  extraActions?: Array<{
    key: string;
    icon: string;
    label: string;
    active?: boolean;
    onPress: () => void;
  }>;
  onClose?: () => void;

  inline?: boolean;

  dualPane?: boolean;

  paneExpanded?: boolean;

  onTogglePaneFullscreen?: () => void;

  onRetry?: () => void;

  barrageInput?: React.ReactNode;

  bottomMetaSlot?: React.ReactNode;

  /**
   * When true (iPhone Duo half-folded Tabletop Pose), keeps video + core playback chrome
   * cleanly in the upper half above the hinge crease and moves live comments + barrage input
   * into the dedicated lower-half TabletopDeck.
   */
  tabletopMode?: boolean;

  getCaptureViewTag?: () => number;

  onTrimAbLoop?: (startSec: number, endSec: number) => void;
  initialClipOpen?: boolean;

  dockedVideoBottom?: number;

  topControlsSlot?: React.ReactNode;
}

const RATES = [0.5, 0.75, 1, 1.25, 1.5, 2, 3, 5];
const MAX_PLAYBACK_RATE = 5;

function clampPlaybackRate(rate: unknown): number {
  const n = Number(rate);
  if (!Number.isFinite(n) || n <= 0) return 1;
  return Math.min(MAX_PLAYBACK_RATE, Math.max(0.5, n));
}

const TINT = Palettes.dark.tint;
const ON_TINT = Palettes.dark.onTint;

function RankAvatar({
  uri,
  overlap,
  compact = false,
}: {
  uri: string;
  overlap: boolean;
  compact?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [uri]);
  const style = [
    styles.pocketRankAvatar,
    compact && styles.pocketRankAvatarCompact,
    overlap && { marginLeft: compact ? -10 : -9 },
  ];
  return failed || !uri ? (
    <View style={[style, styles.pocketRankAvatarFallback]}>
      <MaterialCommunityIcons
        name="account"
        size={compact ? 15 : 18}
        color="rgba(255,255,255,0.85)"
      />
    </View>
  ) : (
    <NetworkImage
      source={{ uri }}
      resizeMode="cover"
      thumbnail={AVATAR_THUMB_WIDTH}
      fallback={false}
      onError={() => setFailed(true)}
      style={style}
    />
  );
}

const CommentAvatar = React.memo(function CommentAvatar({
  uri,
  userId,
}: {
  uri?: string;
  userId?: string | number;
}) {
  const normalized = normalizeLiveAvatar(uri);
  const [failed, setFailed] = useState(false);
  const [resolved, setResolved] = useState('');
  const fallbackAttempted = useRef(false);
  useEffect(() => {
    fallbackAttempted.current = false;
    setFailed(false);
    setResolved('');
  }, [normalized, userId]);
  useEffect(() => {
    let active = true;
    const id = String(userId || '');
    if ((!normalized || failed) && !fallbackAttempted.current && /^\d+$/.test(id) && id !== '0') {
      fallbackAttempted.current = true;
      void getLiveUserAvatar(id, true).then((url) => {
        if (active && url && url !== normalized) {
          setResolved(url);
          setFailed(false);
        }
      });
    }
    return () => {
      active = false;
    };
  }, [normalized, userId, failed]);
  const url = resolved || normalized;
  return url && !failed ? (
    <NetworkImage
      source={{ uri: url }}
      thumbnail={AVATAR_THUMB_WIDTH}
      fallback={false}
      onError={() => setFailed(true)}
      style={styles.pocketCommentAvatar}
    />
  ) : (
    <View style={styles.pocketCommentAvatarFallback}>
      <MaterialCommunityIcons name="account" size={13} color="rgba(255,255,255,0.85)" />
    </View>
  );
});

const pocketCommentKeyExtractor = (item: PocketComment) => item.id;

function arePocketCommentArraysEquivalent(a: PocketComment[], b: PocketComment[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  if (a.length === 0) return true;
  const last = a.length - 1;
  const mid = a.length >> 1;
  return (
    a[0]?.id === b[0]?.id &&
    a[mid]?.id === b[mid]?.id &&
    a[last]?.id === b[last]?.id &&
    a[0]?.text === b[0]?.text &&
    a[last]?.text === b[last]?.text &&
    a[0]?.avatar === b[0]?.avatar &&
    a[last]?.avatar === b[last]?.avatar
  );
}

const PocketCommentRow = React.memo(function PocketCommentRow({
  item,
  fontSize,
  canPress,
  onPress,
}: {
  item: PocketComment;
  fontSize: number;
  canPress: boolean;
  onPress?: (comment: PocketComment) => void;
}) {
  const commentFontSize = Math.max(10, Math.min(15, fontSize - 3));
  const handlePress = useCallback(() => {
    onPress?.(item);
  }, [onPress, item]);
  const isHighlight = item.kind === 'member' || item.kind === 'superman';
  const rowInner = (
    <>
      <CommentAvatar uri={item.avatar} userId={item.userId} />
      {Number(item.level) > 0 && item.kind !== 'gift' && item.kind !== 'enter' ? (
        <View style={styles.pocketCommentLevel}>
          <Text allowFontScaling={false} style={styles.pocketCommentLevelText}>
            Lv.{Math.floor(Number(item.level))}
          </Text>
        </View>
      ) : null}
      <Text
        allowFontScaling={false}
        numberOfLines={2}
        ellipsizeMode="tail"
        style={[
          styles.pocketCommentText,
          Platform.OS === 'ios' ? styles.pocketCommentTextIos : null,
          {
            fontSize: commentFontSize,
            lineHeight: Math.round(commentFontSize * 1.35),
          },
        ]}
      >
        {item.nick && item.kind !== 'gift' && item.kind !== 'enter' ? `${item.nick}：` : ''}
        {item.text}
      </Text>
    </>
  );
  return (
    <TouchableOpacity
      disabled={!canPress || (!item.userId && !item.nick)}
      onPress={handlePress}
      activeOpacity={0.8}
      style={[
        styles.pocketComment,
        Platform.OS === 'ios' && styles.pocketCommentIos,
        isHighlight && styles.pocketCommentHighlight,
      ]}
    >
      {rowInner}
    </TouchableOpacity>
  );
});

const POCKET_FEED_HEIGHTS: Record<DanmakuFeedHeight, number> = {
  compact: 115,
  normal: 160,
  tall: 235,
};

type PocketCommentFeedProps = {
  comments: PocketComment[];
  hasCommentPress?: boolean;
  onCommentPress?: (comment: PocketComment) => void;
  hideEnter: boolean;
  hideGift?: boolean;
  feedHeight?: DanmakuFeedHeight;
  heightOverride?: number;
  fontSize: number;
  opacity: number;
  bottom: number;
  inlineDeck?: boolean;
  leftInset?: number;
  rightInset?: number;
};

export const PocketCommentFeed = React.memo(
  function PocketCommentFeed({
    comments,
    hasCommentPress,
    onCommentPress,
    hideEnter,
    hideGift = false,
    feedHeight = 'normal',
    heightOverride,
    fontSize,
    opacity,
    bottom,
    inlineDeck = false,
    leftInset = 12,
    rightInset = 12,
  }: PocketCommentFeedProps) {
    const canPress = hasCommentPress ?? Boolean(onCommentPress);
    const visibleNewestFirst = useMemo(() => {
      const out: PocketComment[] = [];
      for (let i = comments.length - 1; i >= 0; i -= 1) {
        const item = comments[i];
        if (hideEnter && item.kind === 'enter') continue;
        if (hideGift && item.kind === 'gift') continue;
        out.push(item);
      }
      return out;
    }, [comments, hideEnter, hideGift]);

    const listRef = useRef<FlatList<PocketComment>>(null);
    const atBottomRef = useRef(true);
    const [atBottom, setAtBottom] = useState(true);
    const [userScrolledUp, setUserScrolledUp] = useState(false);
    const draggingRef = useRef(false);

    useEffect(() => {
      if (!visibleNewestFirst.length) {
        atBottomRef.current = true;
        setAtBottom(true);
        setUserScrolledUp(false);
      }
    }, [visibleNewestFirst.length]);

    const updateScrollStickiness = useCallback((e: any) => {
      const offsetY = Number(e?.nativeEvent?.contentOffset?.y) || 0;
      if (offsetY <= 24) {
        if (!atBottomRef.current) {
          atBottomRef.current = true;
          setAtBottom(true);
        }
        setUserScrolledUp(false);
      } else if (draggingRef.current && offsetY > 40) {
        if (atBottomRef.current) {
          atBottomRef.current = false;
          setAtBottom(false);
        }
        setUserScrolledUp(true);
      }
    }, []);

    const handleScrollBegin = useCallback(() => {
      draggingRef.current = true;
    }, []);

    const handleScrollEnd = useCallback((e: any) => {
      draggingRef.current = false;
      const offsetY = Number(e?.nativeEvent?.contentOffset?.y) || 0;
      if (offsetY <= 24) {
        atBottomRef.current = true;
        setAtBottom(true);
        setUserScrolledUp(false);
      } else {
        atBottomRef.current = false;
        setAtBottom(false);
        setUserScrolledUp(true);
      }
    }, []);

    const renderItem = useCallback(
      ({ item }: { item: PocketComment }) => (
        <PocketCommentRow
          item={item}
          fontSize={fontSize}
          canPress={canPress}
          onPress={onCommentPress}
        />
      ),
      [fontSize, canPress, onCommentPress],
    );

    const handleScrollToBottom = useCallback(() => {
      draggingRef.current = false;
      atBottomRef.current = true;
      setAtBottom(true);
      setUserScrolledUp(false);
      listRef.current?.scrollToOffset({ offset: 0, animated: true });
    }, []);

    return (
      <View
        style={
          inlineDeck
            ? Platform.OS === 'ios'
              ? styles.pocketCommentsDeck
              : [styles.pocketCommentsDeck, { opacity }]
            : Platform.OS === 'ios'
              ? [styles.pocketComments, { bottom, left: leftInset, right: rightInset }]
              : [styles.pocketComments, { opacity, bottom, left: leftInset, right: rightInset }]
        }
        pointerEvents="box-none"
      >
        <FlatList
          ref={listRef}
          data={visibleNewestFirst}
          inverted
          keyExtractor={pocketCommentKeyExtractor}
          renderItem={renderItem}
          style={
            inlineDeck
              ? styles.pocketHistoryListDeck
              : [
                  styles.pocketHistoryList,
                  { height: heightOverride ?? (POCKET_FEED_HEIGHTS[feedHeight] ?? 160) },
                ]
          }
          contentContainerStyle={styles.pocketHistoryContent}
          removeClippedSubviews={false}
          initialNumToRender={16}
          maxToRenderPerBatch={16}
          windowSize={5}
          scrollEventThrottle={100}
          onScroll={updateScrollStickiness}
          onScrollBeginDrag={handleScrollBegin}
          onScrollEndDrag={handleScrollEnd}
          onMomentumScrollEnd={handleScrollEnd}
        />
        {!atBottom && userScrolledUp ? (
          <TouchableOpacity
            style={Platform.OS === 'ios' ? styles.pocketScrollBottomIos : styles.pocketScrollBottom}
            onPress={handleScrollToBottom}
            activeOpacity={Platform.OS === 'ios' ? 1 : (0.85)}
            accessibilityLabel="回到底部"
          >
            {Platform.OS === 'ios' ? (
              <LiquidGlassView
                variant="regular"
                interactive
                borderRadius={17}
                style={[styles.pocketScrollBottomInner, styles.pocketGlassHost]}
              >
                <MaterialCommunityIcons
                  name="chevron-down"
                  size={20}
                  color={PlatformColor('label') as unknown as string}
                />
              </LiquidGlassView>
            ) : (
              <MaterialCommunityIcons name="chevron-down" size={20} color="#FFFFFF" />
            )}
          </TouchableOpacity>
        ) : null}
      </View>
    );
  },
  (prev, next) =>
    prev.hideEnter === next.hideEnter &&
    prev.hideGift === next.hideGift &&
    prev.feedHeight === next.feedHeight &&
    prev.heightOverride === next.heightOverride &&
    prev.fontSize === next.fontSize &&
    prev.opacity === next.opacity &&
    prev.bottom === next.bottom &&
    prev.inlineDeck === next.inlineDeck &&
    prev.leftInset === next.leftInset &&
    prev.rightInset === next.rightInset &&
    prev.hasCommentPress === next.hasCommentPress &&
    prev.onCommentPress === next.onCommentPress &&
    arePocketCommentArraysEquivalent(prev.comments, next.comments),
);

export function PlayerChrome({
  pocket,
  features = {},
  extraActions = [],
  onClose,
  inline = false,
  dualPane = false,
  paneExpanded = false,
  onTogglePaneFullscreen,
  onRetry,
  barrageInput,
  bottomMetaSlot,
  tabletopMode = false,
  getCaptureViewTag,
  onTrimAbLoop,
  initialClipOpen = false,
  dockedVideoBottom,
  topControlsSlot,
}: Props) {
  const { t } = useI18n();
  const palette = usePalette();
  const meta = usePlayerStore((s) => s.meta);
  const state = usePlayerStore((s) => s.state);
  const position = usePlayerStore((s) => s.position);
  const duration = usePlayerStore((s) => s.duration);
  const error = usePlayerStore((s) => s.error);
  const errorMeta = usePlayerStore((s) => s.errorMeta);
  const controlsVisible = usePlayerStore((s) => s.controlsVisible);
  const cleanScreen = usePlayerStore((s) => s.cleanScreen);
  const fullscreen = usePlayerStore((s) => s.fullscreen);
  const videoFillMode = usePlayerStore((s) => s.videoFillMode);
  const detectedLandscape = usePlayerStore((s) => s.detectedLandscape);
  const source = usePlayerStore((s) => s.source);
  const openToken = usePlayerStore((s) => s.openToken);
  const useWebKernel = usePlayerStore((s) => s.useWebKernel);
  const danmakuOn = usePlayerStore((s) => s.danmakuOn);
  const danmakuEnabled = useDanmakuSettings((s) => s.enabled);
  const danmakuOpacity = useDanmakuSettings((s) => s.opacity);
  const danmakuFontSize = useDanmakuSettings((s) => s.fontSize);
  const danmakuHideGift = useDanmakuSettings((s) => s.hideGift);
  const danmakuFeedHeight = useDanmakuSettings((s) => s.feedHeight);
  const hideEnter = usePlayerStore((s) => s.hideEnter);
  const showPkScores = usePlayerStore((s) => s.showPkScores);
  const duo = useDuoLayout();
  const duoTopBar = duo.topBarInsets;
  const dockVisible = useBottomDockVisible();
  const duoStageInsets = computeDuoStageInsets(duo, dockVisible);
  const portalId = useId();
  const tabletopMoreNonce = usePlayerStore((s) => s.tabletopMoreNonce);
  const hideEffects = usePlayerStore((s) => s.hideEffects);
  const rate = usePlayerStore((s) => s.rate);
  const rotateDeg = usePlayerStore((s) => s.rotateDeg);
  const mirrorMode = usePlayerStore((s) => s.mirrorMode);
  const abLoopStart = usePlayerStore((s) => s.abLoopStart);
  const abLoopEnd = usePlayerStore((s) => s.abLoopEnd);
  const [speedBoostRate, setSpeedBoostRate] = useState<number | null>(null);
  const speedBoostPrevRateRef = useRef<number | null>(null);
  const longPressHandledRef = useRef(false);
  const [clipOpen, setClipOpen] = useState(initialClipOpen);
  const [clipPreset, setClipPreset] = useState<[number, number] | null>(null);
  useEffect(() => {
    if (initialClipOpen) setClipOpen(true);
  }, [initialClipOpen, source?.url]);
  const [moreVisible, setMoreVisible] = useState(false);
  const [rateSheetVisible, setRateSheetVisible] = useState(false);
  const [danmakuSearchVisible, setDanmakuSearchVisible] = useState(false);
  const [danmakuQuery, setDanmakuQuery] = useState('');
  const [snapshotPreview, setSnapshotPreview] = useState<SnapshotResult | null>(null);
  const snapshotBusyRef = useRef(false);
  const snapshotTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shutterAnim = useRef(new Animated.Value(0)).current;
  const [rankAvatars, setRankAvatars] = useState<string[]>([]);
  const [rankRefreshNonce, setRankRefreshNonce] = useState(0);
  const prevRankLiveIdRef = useRef<string | undefined>(undefined);
  const [dockWidth, setDockWidth] = useState(0);
  const pocketRef = useRef(pocket);
  pocketRef.current = pocket;
  useEffect(() => {
    let active = true;
    const liveId = pocketRef.current?.liveId;
    if (prevRankLiveIdRef.current !== liveId) {
      prevRankLiveIdRef.current = liveId;
      setRankAvatars([]);
    }
    if (liveId && pocketRef.current?.onRankPress) {
      pocketApi
        .getLiveRank(liveId)
        .then((res: any) => {
          const rows = unwrapList(res, [
            'content.rankList',
            'content.userRankList',
            'content.userRankingList',
            'content.contributionList',
            'content.list',
            'content.data',
            'content.data.list',
            'content.data.rankList',
            'data.rankList',
            'data.userRankList',
            'data.userRankingList',
            'data.contributionList',
            'data.list',
            'rankList',
            'userRankList',
            'userRankingList',
            'contributionList',
            'list',
          ]);
          const avatars = rows.slice(0, 3).map((row: any) => {
            const avatar = pickText(row, [
              'avatar',
              'userAvatar',
              'headImg',
              'picPath',
              'userInfo.avatar',
              'userInfo.userAvatar',
              'user.avatar',
              'user.userAvatar',
              'memberInfo.avatar',
            ]);
            return normalizeLiveAvatar(avatar);
          });
          if (active && avatars.length > 0) setRankAvatars(avatars);
          rows.slice(0, 3).forEach((row: any, index: number) => {
            const userId = pickText(row, [
              'userId',
              'uid',
              'id',
              'userInfo.userId',
              'user.userId',
              'memberInfo.userId',
            ]);
            if (!userId || !active) return;
            void getLiveUserAvatar(userId).then((url) => {
              if (active && url)
                setRankAvatars((prev) => prev.map((value, i) => (i === index ? url : value)));
            });
          });
        })
        .catch(() => {});
    }
    return () => {
      active = false;
    };
  }, [pocket?.liveId, rankRefreshNonce]);
  const { width: screenW, height: screenH } = useWindowDimensions();

  const dockScale = Math.max(0.82, Math.min(1, screenH / 820));

  const insets = useSafeAreaInsets();

  const kbHeight = useKeyboardHeight(true);
  const kbLift = kbHeight > 0 ? kbHeight + 6 : 0;

  const prevTabletopMoreNonceRef = useRef(tabletopMoreNonce);
  useEffect(() => {
    const prev = prevTabletopMoreNonceRef.current;
    prevTabletopMoreNonceRef.current = tabletopMoreNonce;
    if (tabletopMode && tabletopMoreNonce > prev) {
      setMoreVisible(true);
    }
  }, [tabletopMode, tabletopMoreNonce]);

  const tapRef = useRef<{ t: number; side: 'l' | 'r' } | null>(null);
  const [seekFlash, setSeekFlash] = useState<number | null>(null);
  const [pocketTopW, setPocketTopW] = useState(0);
  const seekFlashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const controlsOpacity = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    Animated.timing(controlsOpacity, {
      toValue: controlsVisible ? 1 : 0,
      duration: 220,
      useNativeDriver: true,
    }).start();
  }, [controlsVisible, controlsOpacity]);

  const progTrackRef = useRef<View>(null);
  const progW = useRef(0);
  const progX = useRef(0);
  const dragRatioRef = useRef<number | null>(null);

  const [dragRatio, setDragRatio] = useState<number | null>(null);

  const progCtl = useRef<{ down: (x: number) => void; move: (x: number) => void; up: () => void }>({
    down: () => {},
    move: () => {},
    up: () => {},
  });
  const progPan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (e: GestureResponderEvent) => {
        try {
          progCtl.current.down(e.nativeEvent.pageX);
        } catch (err) {
          logWarn(`[PlayerChrome] prog grant err ${String(err)}`, 'player.chrome');
        }
      },
      onPanResponderMove: (e: GestureResponderEvent) => {
        try {
          progCtl.current.move(e.nativeEvent.pageX);
        } catch (err) {
          logWarn(`[PlayerChrome] prog move err ${String(err)}`, 'player.chrome');
        }
      },
      onPanResponderRelease: () => {
        try {
          progCtl.current.up();
        } catch (err) {
          logWarn(`[PlayerChrome] prog up err ${String(err)}`, 'player.chrome');
        }
      },
      onPanResponderTerminate: () => {
        try {
          progCtl.current.up();
        } catch (err) {
          logWarn(`[PlayerChrome] prog terminate err ${String(err)}`, 'player.chrome');
        }
      },
    }),
  ).current;

  // Keep player controls persistently visible unless the user explicitly hides them via
  // the eye button (clean screen); never auto-hide controls on a timer.
  const showControls = useCallback(() => {
    const s = usePlayerStore.getState();
    if (!s.controlsVisible) s.toggleControls(true);
  }, []);

  useEffect(() => {
    if (kbHeight > 0) {
      usePlayerStore.getState().toggleControls(true);
    }
  }, [kbHeight]);

  useEffect(() => {
    showControls();
    return () => {
      if (seekFlashTimer.current) clearTimeout(seekFlashTimer.current);
      if (progRaf.current) cancelAnimationFrame(progRaf.current);
      if (speedBoostPrevRateRef.current != null) {
        usePlayerStore.getState().setRate(speedBoostPrevRateRef.current);
        speedBoostPrevRateRef.current = null;
        setSpeedBoostRate(null);
      }
      longPressHandledRef.current = false;
    };
  }, [showControls, source?.url]);

  const onVideoTap = useCallback(
    (side: 'l' | 'r') => {
      const stNow = usePlayerStore.getState();
      // If controls were hidden or in clean screen, wake them immediately on first tap.
      if (!stNow.controlsVisible || stNow.cleanScreen) {
        tapRef.current = null;
        if (stNow.cleanScreen) stNow.setCleanScreen(false);
        showControls();
        return;
      }
      const now = Date.now();
      const prev = tapRef.current;
      if (prev && now - prev.t < 320 && prev.side === side) {
        tapRef.current = null;
        const s = usePlayerStore.getState();
        if (
          s.source?.kind !== 'live' &&
          s.duration > 0 &&
          (s.state === 'playing' || s.state === 'paused')
        ) {
          const delta = side === 'r' ? 10 : -10;
          const base = s.position;
          const target = Math.max(0, Math.min(s.duration - 0.3, base + delta));

          s.setPosition(target);
          s.setSeekTarget(target);
          setSeekFlash(delta);
          if (seekFlashTimer.current) clearTimeout(seekFlashTimer.current);
          seekFlashTimer.current = setTimeout(() => setSeekFlash(null), 900);
        }
        return;
      }
      tapRef.current = { t: now, side };
    },
    [showControls],
  );

  const showToast = useUiStore((s) => s.showToast);
  const downloadUrl = useMemo(() => {
    if (!source || source.kind === 'live' || source.kind === 'audio') return '';
    if (isRtmpUrl(String(source.url || ''))) return '';
    return pickDownloadableReplayUrls([source.url, ...(source.urls || [])])[0] || '';
  }, [source]);
  const downloadAvailable = !!downloadUrl;
  // 320dp 窄屏控制行放不下全部按钮：隐藏内联下载按钮（更多面板里仍有下载入口），
  // 并压缩其余 ctrlBtn，避免挤压/遮挡 pocket 行。
  const narrowChrome = screenW < 360;
  const showInlineDownload = downloadAvailable && !narrowChrome;
  const compactCtrlBtn = narrowChrome ? styles.ctrlBtnCompact : null;
  const [dlRecord, setDlRecord] = useState<DownloadItem | null>(() =>
    downloadUrl ? peekDownloadByUrl(downloadUrl) : null,
  );

  useEffect(() => {
    if (!downloadUrl) {
      setDlRecord(null);
      return;
    }
    let alive = true;
    setDlRecord(peekDownloadByUrl(downloadUrl));
    void findDownloadByUrl(downloadUrl)
      .then((found) => {
        if (alive) setDlRecord(found);
      })
      .catch(() => {});
    const unsub = subscribeDownloads((list) => {
      if (!alive) return;
      setDlRecord(list.find((entry) => entry.url === downloadUrl) || null);
    });
    return () => {
      alive = false;
      unsub();
    };
  }, [downloadUrl]);

  const startDownloadTask = useCallback(
    (targetUrl: string) => {
      const s = usePlayerStore.getState();
      const name = String(s.meta?.downloadName || s.meta?.title || '视频');
      const liveId = pocket?.liveId || s.source?.liveId;
      const isReplayDownload = Boolean(pocket || liveId);
      const preloadedDanmaku =
        isReplayDownload && pocket?.replayComments && pocket.replayComments.length > 0
          ? pocket.replayComments
          : undefined;
      showToast(t('已开始后台下载，可在「下载管理」查看进度'));
      enqueueDownload({
        url: targetUrl,
        type: isReplayDownload ? 'replay' : 'video',
        name,
        replayMeta: isReplayDownload
          ? {
              liveId,
              title: s.meta?.title,
              nickname: pocket?.name,
              avatar: pocket?.avatar,
              cover: s.meta?.cover,
              startTime: pocket?.startTime,
              durationSec: pocket?.durationSec,
              danmakuUrl: pocket?.danmakuUrl,
              hostUserId: pocket?.hostUserId,
            }
          : s.meta?.cover || s.meta?.title
            ? {
                title: s.meta?.title,
                cover: s.meta?.cover,
              }
            : undefined,
        danmakuItems: preloadedDanmaku,
        resolveDanmaku:
          isReplayDownload && !preloadedDanmaku && (liveId || pocket?.danmakuUrl)
            ? () =>
                fetchReplayDanmakuItems({
                  liveId,
                  lrcUrl: pocket?.danmakuUrl,
                })
            : undefined,
      })
        .then((result) => {
          if (result?.status === 'done') {
            showToast(
              isReplayDownload
                ? t('录播下载完成：{name}', { name: String(s.meta?.title || name) })
                : t('下载完成'),
            );
          }
        })
        .catch((e: any) => {
          showToast(t('下载失败：{msg}', { msg: errorMessage(e) }));
        });
    },
    [pocket, showToast, t],
  );

  const runDownload = useCallback(async () => {
    const s = usePlayerStore.getState();
    const u =
      downloadUrl ||
      (s.source
        ? pickDownloadableReplayUrls([s.source.url, ...(s.source.urls || [])])[0] || ''
        : '');
    if (!u) {
      showToast(t('该流暂不支持直接下载'));
      return;
    }
    const existing = await findDownloadByUrl(u).catch(() => dlRecord);
    if (existing?.status === 'downloading' || existing?.status === 'queued') {
      const pct = Math.round((existing.progress || 0) * 100);
      showToast(t('正在后台下载录播（{pct}%），可在下载管理查看', { pct }));
      showControls();
      return;
    }
    if (existing?.status === 'done') {
      const playable = await resolvePlayableUri(u).catch(() => null);
      if (playable) {
        showDialog(t('录播已下载'), t('该录播已保存在本地与系统下载目录，是否重新下载？'), [
          { text: t('取消'), style: 'cancel' },
          { text: t('重新下载'), onPress: () => startDownloadTask(u) },
        ]);
        showControls();
        return;
      }
    }
    startDownloadTask(u);
    showControls();
  }, [dlRecord, downloadUrl, showControls, showToast, startDownloadTask, t]);

  const dlActive = dlRecord?.status === 'downloading' || dlRecord?.status === 'queued';
  const dlDone = dlRecord?.status === 'done';
  const dlPercent = dlActive ? Math.round((dlRecord?.progress || 0) * 100) : 0;

  const _uHint = String((source && source.url) || '').toLowerCase();
  const isLiveSource = Boolean(
    source &&
      (source.kind === 'live' ||
        (source.kind !== 'vod' && (isRtmpUrl(_uHint) || _uHint.includes('.flv')))),
  );

  const moreActions = useMemo(() => {
    const actions = pocket
      ? extraActions.filter(
          (action) => action.key !== 'gift' && !(action.key === 'rank' && pocket.onRankPress),
        )
      : isLiveSource
        ? extraActions.filter((action) => action.key !== 'gift')
        : extraActions;
    if (!downloadAvailable) return actions;
    return [
      {
        key: 'download',
        icon: dlDone ? 'check-circle-outline' : dlActive ? 'progress-download' : 'download',
        label: dlActive ? `${dlPercent}%` : dlDone ? t('已下载') : t('下载'),
        active: dlActive || dlDone,
        onPress: runDownload,
      } as any,
      ...actions,
    ];
  }, [
    dlActive,
    dlDone,
    dlPercent,
    downloadAvailable,
    extraActions,
    isLiveSource,
    runDownload,
    t,
    pocket,
  ]);

  const progRaf = useRef(0);
  const pendingRatio = useRef(0);
  const replayItems = pocket?.replayComments;
  // Freeze the history feed during a drag/double-tap seek and coalesce the post-seek settle,
  // while keeping normal playback updates immediate and resetting immediately on source change.
  const replaySourceKey = source?.liveId || source?.url || '';
  const [replayFeedPosition, setReplayFeedPosition] = useState(position);
  const replayWasFrozenRef = useRef(false);
  const replaySourceKeyRef = useRef(replaySourceKey);
  const replayItemsRef = useRef(replayItems);
  const replayFeedFrozen = seekFlash != null || dragRatio != null;
  useEffect(() => {
    const sourceChanged =
      replaySourceKeyRef.current !== replaySourceKey || replayItemsRef.current !== replayItems;
    if (sourceChanged) {
      replaySourceKeyRef.current = replaySourceKey;
      replayItemsRef.current = replayItems;
      replayWasFrozenRef.current = false;
      setReplayFeedPosition(position);
      return;
    }
    if (replayFeedFrozen) {
      replayWasFrozenRef.current = true;
      return;
    }
    if (replayWasFrozenRef.current) {
      const timer = setTimeout(() => {
        replayWasFrozenRef.current = false;
        setReplayFeedPosition(position);
      }, 120);
      return () => clearTimeout(timer);
    }
    setReplayFeedPosition(position);
  }, [position, replayFeedFrozen, replaySourceKey, replayItems]);
  const replayCount = replayItems ? replayDanmakuCount(replayItems, replayFeedPosition) : 0;

  const replayComments = useMemo(() => {
    if (!replayItems) return undefined;
    const start = Math.max(0, replayCount - 200);
    return replayItems.slice(start, replayCount).map((item, index) => ({
      // Use the absolute source index in the key. The old key used the index inside the
      // sliding 200-comment window, so every new comment re-keyed all 200 rows and made
      // the replay danmaku feed visibly flash/twitch (especially while seeking).
      id: `${start + index}-${item.time}-${item.userId || item.nick || ''}`,
      text: item.text,
      nick: item.nick,
      userId: item.userId,
      avatar: item.avatar,
      level: item.level,
    }));
  }, [replayItems, replayCount]);

  useEffect(() => {
    setDanmakuSearchVisible(false);
    setDanmakuQuery('');
  }, [replaySourceKey]);

  const heatmap = useMemo(
    () => buildDanmakuHeatmap(replayItems, duration, 48),
    [replayItems, duration],
  );
  const heatmapPeaks = useMemo(() => findDanmakuPeaks(heatmap, 5, 0.45), [heatmap]);
  const peakBucketSet = useMemo(
    () => new Set(heatmapPeaks.map((p) => p.bucketIndex)),
    [heatmapPeaks],
  );
  const heatmapStrip = useMemo(() => {
    if (heatmap.maxCount <= 0) return null;
    return (
      <View pointerEvents="none" style={styles.heatmapStrip}>
        {heatmap.buckets.map((count, idx) => {
          const ratio = count / heatmap.maxCount;
          const h = count > 0 ? Math.max(2, Math.round(ratio * 13)) : 0;
          const isPeak = peakBucketSet.has(idx);
          return (
            <View key={idx} style={styles.heatmapCol}>
              {h > 0 ? (
                <View
                  style={[
                    styles.heatmapBar,
                    {
                      height: h,
                      backgroundColor: isPeak ? TINT : 'rgba(255,255,255,0.42)',
                    },
                  ]}
                />
              ) : null}
            </View>
          );
        })}
      </View>
    );
  }, [heatmap, peakBucketSet]);
  const danmakuSearchResults = useMemo(
    () => searchReplayDanmaku(replayItems, danmakuQuery, 80),
    [replayItems, danmakuQuery],
  );

  const onCommentPressRef = useRef(pocket?.onCommentPress);
  onCommentPressRef.current = pocket?.onCommentPress;
  const handlePocketCommentPress = useCallback((comment: PocketComment) => {
    onCommentPressRef.current?.(comment);
  }, []);

  useEffect(() => {
    return () => {
      if (snapshotTimerRef.current) clearTimeout(snapshotTimerRef.current);
    };
  }, []);

  const playing = state === 'playing';
  const _u = String((source && source.url) || '').toLowerCase();
  const isLive =
    !!source &&
    (source.kind === 'live' || (source.kind !== 'vod' && (isRtmpUrl(_u) || _u.includes('.flv'))));

  const togglePlay = useCallback(() => {
    const s = usePlayerStore.getState();
    if (s.state === 'playing') {
      s.setState('paused');
    } else if (s.state === 'paused' || s.state === 'error') {
      const isVod = s.source?.kind !== 'live';
      const nearEnd = s.duration > 0 && s.position >= s.duration - 0.35;
      if (isVod && (s.ended || nearEnd)) {
        s.setEnded(false);
        s.setPosition(0);
        s.setSeekTarget(0);
      }
      s.setState('playing');
    }
    showControls();
  }, [showControls]);

  const handleClose = useCallback(() => {
    Keyboard.dismiss();
    if (inline && fullscreen) usePlayerStore.getState().setFullscreen(false);
    else {
      if (fullscreen) usePlayerStore.getState().setFullscreen(false);
      if (onClose) onClose();
      else usePlayerStore.getState().close();
    }
  }, [inline, fullscreen, onClose]);

  const useVerticalPlayerBar =
    Platform.OS === 'ios' &&
    !!source &&
    duo.railPlacement !== 'bottom' &&
    !inline &&
    !tabletopMode &&
    !cleanScreen;
  const isDualRightPane = Boolean(dualPane && !paneExpanded);
  const relocateVodActionsToRail = Boolean(
    useVerticalPlayerBar && !isLive && !pocket,
  );
  const canCleanSnapshot = Boolean(
    source && isVideoSnapshotAvailable && source.kind !== 'audio' && !source.audioOnly && !useWebKernel,
  );
  const canSystemPip = Boolean(
    source &&
      (Platform.OS === 'android' || (Platform.OS === 'ios' && !useWebKernel)) &&
      source.kind !== 'audio' &&
      !source.audioOnly,
  );
  const canClip = Boolean(source && source.kind === 'vod' && !source.audioOnly && supportsClips);
  const trimLoop =
    onTrimAbLoop ??
    (canClip
      ? (startSec: number, endSec: number) => {
          setClipPreset([startSec, endSec]);
          setClipOpen(true);
        }
      : undefined);
  const runCleanSnapshot = useCallback(() => {
    if (!canCleanSnapshot || snapshotBusyRef.current) return;
    snapshotBusyRef.current = true;
    const tag = getCaptureViewTag ? getCaptureViewTag() : 0;
    const hint = meta?.downloadName || meta?.title || pocket?.name || 'yaya_shot';
    shutterAnim.setValue(0.85);
    Animated.timing(shutterAnim, {
      toValue: 0,
      duration: 220,
      useNativeDriver: true,
    }).start();
    void captureVideoFrame(tag, hint)
      .then((res) => {
        setSnapshotPreview(res);
        if (snapshotTimerRef.current) clearTimeout(snapshotTimerRef.current);
        snapshotTimerRef.current = setTimeout(() => {
          setSnapshotPreview(null);
        }, 4200);
        showToast(t('已保存纯净截图到相册'));
      })
      .catch((err) => {
        showToast(t('截图失败：{msg}', { msg: errorMessage(err) }));
      })
      .finally(() => {
        snapshotBusyRef.current = false;
      });
  }, [canCleanSnapshot, getCaptureViewTag, meta?.downloadName, meta?.title, pocket?.name, shutterAnim, showToast, t]);

  const isFullscreenActive = inline
    ? fullscreen
    : dualPane && onTogglePaneFullscreen
      ? Boolean(paneExpanded)
      : Platform.OS === 'ios'
        ? videoFillMode === 'cover'
        : fullscreen || videoFillMode === 'cover';

  const handleFullscreenPress = useCallback(() => {
    if (inline) {
      const st = usePlayerStore.getState();
      st.setFullscreen(!st.fullscreen);
      showControls();
      return;
    }
    if (dualPane && onTogglePaneFullscreen) {
      onTogglePaneFullscreen();
      showControls();
      return;
    }
    const st = usePlayerStore.getState();
    const aspect = st.detectedAspect;
    const isPortraitStream =
      !st.detectedLandscape && (!aspect || (aspect.w > 0 && aspect.h > aspect.w));
    if (Platform.OS === 'ios' || isPortraitStream) {
      // On iOS (already unlocked orientation) and portrait videos, the fullscreen button
      // toggles between original aspect ratio ('contain') and full-bleed fill ('cover').
      st.toggleVideoFillMode();
      showControls();
      return;
    }
    const nextFs = !st.fullscreen;
    if (nextFs && pocket && isPortraitStream && st.rotateDeg === 0) {
      st.setRotateDeg(90);
    } else if (!nextFs && pocket && isPortraitStream && (st.rotateDeg === 90 || st.rotateDeg === 270)) {
      st.setRotateDeg(0);
    }
    st.setFullscreen(nextFs);
    showControls();
  }, [inline, dualPane, onTogglePaneFullscreen, pocket, showControls]);

  const giftAction = extraActions.find((action) => action.key === 'gift');
  // Keep the gift button positioned to the left of the live barrage input in all postures;
  // on outer portrait and dual-pane right live playback, extend the dock into the empty space
  // beneath the right vertical status bar so the input row aligns cleanly with screen edges.
  const extendLiveBottomIntoRail = Boolean(
    Platform.OS === 'ios' &&
      useVerticalPlayerBar &&
      isLive &&
      duo.railPlacement === 'right' &&
      ((duo.isCompact && !duo.isLandscape) || isDualRightPane),
  );
  const hasReplayDanmaku = Boolean(replayItems && replayItems.length > 0);
  const closeLabel = t('关闭');
  const moreLabel = t('更多');
  const cleanLabel = t('清屏播放');
  const danmakuSearchLabel = t('搜弹幕空降');
  const snapshotLabel = t('纯净截图');
  const downloadReplayLabel = t('下载录播');
  const fullscreenBtnLabel =
    dualPane && onTogglePaneFullscreen
      ? paneExpanded
        ? t('退出全屏')
        : t('全屏')
      : !inline && Platform.OS === 'ios'
        ? videoFillMode === 'cover'
          ? t('保持原比例')
          : t('铺满')
        : isFullscreenActive
          ? t('退出全屏')
          : t('全屏');
  // iOS 26/27 Liquid Glass automatically adapts UIColor.label between dark & light ink based on
  // real-time video luminance behind the glass — matching the system status bar.
  const adaptiveFg = (
    Platform.OS === 'ios' ? PlatformColor('label') : '#FFFFFF'
  ) as unknown as string;
  const adaptiveTrackFg = (
    Platform.OS === 'ios' ? PlatformColor('tertiaryLabel') : 'rgba(255,255,255,0.28)'
  ) as unknown as string;

  useLayoutEffect(() => {
    if (!useVerticalPlayerBar) {
      removeVerticalBackEntry(portalId);
      removeVerticalToolbarEntry(portalId);
      return;
    }
    setVerticalBackEntry(portalId, {
      icon: 'close',
      iconColor: adaptiveFg,
      onPress: handleClose,
      accessibilityLabel: closeLabel,
    });
    setVerticalToolbarEntry(
      portalId,
      <>
        {!isLive && hasReplayDanmaku ? (
          <FloatingHeaderAction
            icon="magnify"
            iconColor={adaptiveFg}
            accessibilityLabel={danmakuSearchLabel}
            onPress={() => {
              Keyboard.dismiss();
              setDanmakuSearchVisible(true);
            }}
          />
        ) : null}
        {relocateVodActionsToRail ? (
          <FloatingHeaderAction
            icon={isFullscreenActive ? 'fullscreen-exit' : 'fullscreen'}
            iconColor={adaptiveFg}
            accessibilityLabel={fullscreenBtnLabel}
            onPress={() => {
              Keyboard.dismiss();
              handleFullscreenPress();
            }}
          />
        ) : null}
        {relocateVodActionsToRail && canCleanSnapshot ? (
          <FloatingHeaderAction
            icon="camera-outline"
            iconColor={adaptiveFg}
            accessibilityLabel={snapshotLabel}
            onPress={() => {
              Keyboard.dismiss();
              runCleanSnapshot();
            }}
          />
        ) : null}
        {relocateVodActionsToRail && showInlineDownload ? (
          <FloatingHeaderAction
            icon={dlDone ? 'check-circle-outline' : 'download'}
            iconColor={dlDone ? '#34C759' : dlActive ? TINT : adaptiveFg}
            accessibilityLabel={downloadReplayLabel}
            onPress={() => {
              Keyboard.dismiss();
              void runDownload();
            }}
          />
        ) : null}
        {Platform.OS === 'ios' && isIosAirPlayAvailable ? (
          <View style={styles.railAirPlaySlot}>
            <IosAirPlayButton
              prioritizesVideoDevices
              tintColorHex="label"
              activeTintColorHex="#FF5E99"
              style={styles.railAirPlayBtn}
            />
          </View>
        ) : null}
        <FloatingHeaderAction
          icon="dots-horizontal"
          iconColor={adaptiveFg}
          accessibilityLabel={moreLabel}
          onPress={() => {
            Keyboard.dismiss();
            setMoreVisible(true);
          }}
        />
        {!source.audioOnly ? (
          <FloatingHeaderAction
            icon="eye-off-outline"
            iconColor={adaptiveFg}
            accessibilityLabel={cleanLabel}
            onPress={() => {
              Keyboard.dismiss();
              clearGiftEffectQueue();
              usePlayerStore.getState().setCleanScreen(true);
            }}
          />
        ) : null}
      </>,
    );
    return () => {
      removeVerticalBackEntry(portalId);
      removeVerticalToolbarEntry(portalId);
    };
  }, [
    useVerticalPlayerBar,
    portalId,
    handleClose,
    closeLabel,
    adaptiveFg,
    isLive,
    hasReplayDanmaku,
    danmakuSearchLabel,
    relocateVodActionsToRail,
    isFullscreenActive,
    fullscreenBtnLabel,
    handleFullscreenPress,
    canCleanSnapshot,
    snapshotLabel,
    runCleanSnapshot,
    showInlineDownload,
    dlDone,
    dlActive,
    downloadReplayLabel,
    runDownload,
    moreLabel,
    source?.audioOnly,
    cleanLabel,
  ]);

  if (!source) return null;

  const cardMode = inline && !fullscreen;
  const progRatio = duration > 0 ? Math.max(0, Math.min(1, position / duration)) : 0;

  const shownRatio = dragRatio != null ? dragRatio : progRatio;
  const shownPos = dragRatio != null && duration > 0 ? dragRatio * duration : position;
  let pocketComments = pocket?.comments || [];
  if (replayComments) pocketComments = replayComments;

  const handleToggleAbLoop = () => {
    const st = usePlayerStore.getState();
    if (abLoopStart == null) {
      st.setAbLoopStart(shownPos);
      showToast(t('已设 A 点 {time}', { time: formatPlayTime(shownPos) }));
      return;
    }
    if (abLoopEnd == null) {
      const a = Math.min(abLoopStart, shownPos);
      const b = Math.max(abLoopStart, shownPos);
      if (b - a < 0.5) {
        showToast(t('B 点需与 A 点间隔至少 0.5 秒'));
        return;
      }
      st.setAbLoopStart(a);
      st.setAbLoopEnd(b);
      st.setSeekTarget(a);
      showToast(t('A-B 循环：{a} ~ {b}', { a: formatPlayTime(a), b: formatPlayTime(b) }));
      return;
    }
    st.clearAbLoop();
    showToast(t('已取消 A-B 循环'));
  };

  const pickRate = (r: number) => {
    const nextRate = clampPlaybackRate(r);
    const st = usePlayerStore.getState();
    st.setRate(nextRate);
    if (st.source?.kind === 'vod') {
      const persisted = clampVodPlaybackRate(nextRate);
      useSettingsStore.getState().setSettings({ yaya_vod_playback_rate: persisted });
      void saveSettings({ yaya_vod_playback_rate: persisted }).catch(() => {});
    }
    setRateSheetVisible(false);
    showControls();
  };

  const toggleDanmaku = () => {
    if (pocket && !danmakuEnabled) {
      useDanmakuSettings.getState().set({ enabled: true });
      if (!danmakuOn) usePlayerStore.getState().toggleDanmaku();
    } else {
      usePlayerStore.getState().toggleDanmaku();
    }
    showControls();
  };

  const seekTo = (t: number) => {
    if (isLive) return;
    const s = usePlayerStore.getState();
    s.setPosition(t);

    s.setSeekTarget(t);
    showControls();
  };

  const ratioFromX = (pageX: number): number | null => {
    if (!progW.current || progW.current < 2) return null;
    return Math.max(0, Math.min(1, (pageX - progX.current) / progW.current));
  };
  const onProgDown = (pageX: number) => {
    const st = usePlayerStore.getState();
    if (st.source?.kind === 'live' || st.duration <= 0) return;
    if (st.state !== 'playing' && st.state !== 'paused') return;
    const r = ratioFromX(pageX);
    if (r == null) return;
    if (progRaf.current) {
      cancelAnimationFrame(progRaf.current);
      progRaf.current = 0;
    }
    dragRatioRef.current = r;
    setDragRatio(r);
  };

  const onProgMove = (pageX: number) => {
    if (dragRatioRef.current == null) return;
    const r = ratioFromX(pageX);
    if (r == null) return;
    pendingRatio.current = r;
    if (progRaf.current) return;
    progRaf.current = requestAnimationFrame(() => {
      progRaf.current = 0;
      const nr = pendingRatio.current;
      const base = dragRatioRef.current;
      if (base != null && Math.abs(nr - base) < 0.004) return;
      dragRatioRef.current = nr;
      setDragRatio(nr);
    });
  };
  const onProgUp = () => {
    if (progRaf.current) {
      cancelAnimationFrame(progRaf.current);
      progRaf.current = 0;
    }
    const r = dragRatioRef.current;
    dragRatioRef.current = null;
    setDragRatio(null);
    if (r != null) {
      const st = usePlayerStore.getState();
      if (st.duration > 0 && (st.state === 'playing' || st.state === 'paused'))
        seekTo(r * st.duration);
    }
  };

  progCtl.current = { down: onProgDown, move: onProgMove, up: onProgUp };

  const safePadLeft = Math.max(12, duoStageInsets.left + 8);
  const safePadRight = Math.max(12, duoStageInsets.right + 8);
  const isCompactTop = duo.isCompact && !duo.isLandscape;
  const isIconOnlyAnnounce = isCompactTop || (pocketTopW > 0 && pocketTopW < 520);
  const isUnfoldedPortrait = Platform.OS === 'ios' && duo.isUnfolded && !duo.isLandscape;
  // On inner screen portrait, align top pills horizontally with the system status indicator
  // and keep bottom dock edges balanced even if topBar.top drops below an expanded Dynamic Island.
  const unfoldedPortraitTopEdge = Math.max(24, duoTopBar.top + 8);
  const unfoldedPortraitSidePad = 24;
  // Compute exact outer margin of the Duo vertical status bar buttons (matches DuoVerticalBar.tsx)
  // so bottom player controls extending into the vertical rail strip align pixel-for-pixel
  // with the trailing/leading edge of the vertical status bar pills.
  const rawVerticalBarW = duo.verticalBar.width || 52;
  const verticalBarW = Math.max(44, Math.round(rawVerticalBarW));
  const verticalBarLeftX = duo.verticalBar.x + (rawVerticalBarW - verticalBarW) / 2;
  const verticalBarTrailingMargin =
    Platform.OS === 'ios' && duo.railPlacement === 'right' && duo.verticalBar.width > 0
      ? Math.max(12, Math.round(duo.width - (verticalBarLeftX + verticalBarW)))
      : safePadLeft;
  const verticalBarLeadingMargin =
    Platform.OS === 'ios' && duo.railPlacement === 'left' && duo.verticalBar.width > 0
      ? Math.max(12, Math.round(verticalBarLeftX))
      : safePadLeft;
  const extendDockRightIntoRail =
    Platform.OS === 'ios' &&
    duo.railPlacement === 'right' &&
    !inline &&
    (!isLive || extendLiveBottomIntoRail);
  const extendDockLeftIntoRail =
    Platform.OS === 'ios' && duo.railPlacement === 'left' && !isLive && !inline && !isDualRightPane;
  const effectiveDockPadLeft = isDualRightPane
    ? 12
    : isUnfoldedPortrait
      ? unfoldedPortraitSidePad
      : extendDockLeftIntoRail
        ? verticalBarLeadingMargin
        : safePadLeft;
  const effectiveDockPadRight = isUnfoldedPortrait
    ? Math.max(safePadRight, unfoldedPortraitSidePad)
    : extendDockRightIntoRail
      ? verticalBarTrailingMargin
      : safePadRight;
  // On iOS (especially Duo outer screen), align the live bottom input bar edge margin with
  // the surrounding top/side controls instead of floating high above an empty home-indicator band.
  const iosBottomBasePad = isUnfoldedPortrait
    ? unfoldedPortraitSidePad
    : duo.isCompact
      ? Math.max(12, Math.min(safePadLeft, 14))
      : Math.max(insets.bottom > 0 ? Math.min(insets.bottom, 20) : 14, Math.round(12 * dockScale));
  const isIosTwoRowPocketReplay = Boolean(
    Platform.OS === 'ios' && pocket && !isLive && !useVerticalPlayerBar,
  );
  const dockBottomPad =
    Platform.OS === 'ios'
      ? kbLift > 0
        ? 10 + kbLift
        : iosBottomBasePad
      : Math.max(insets.bottom, Math.round(10 * dockScale)) +
        Math.round(4 * dockScale) +
        kbLift;

  if (cleanScreen) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('退出清屏')}
        pointerEvents="auto"
        style={[StyleSheet.absoluteFill, styles.cleanScreenCatcher]}
        onPress={() => {
          usePlayerStore.getState().setCleanScreen(false);
          showControls();
        }}
      />
    );
  }

  return (
    <>
      {!tabletopMode && pocket && (!inline || fullscreen) && (Platform.OS !== 'ios' || controlsVisible) ? (
        (() => {
          const TopHost = Platform.OS === 'ios' ? View : Animated.View;
          const resolvedRankAvatars = (
            pocket.rankAvatars?.length ? pocket.rankAvatars : rankAvatars
          )
            .filter(Boolean)
            .slice(0, 3);
          const hasAudienceOrRank = Boolean(pocket.audience || pocket.onRankPress);
          return (
        <TopHost
          onLayout={(e) => {
            const w = e.nativeEvent.layout.width;
            if (w > 0) setPocketTopW((prev) => (Math.abs(prev - w) < 2 ? prev : w));
          }}
          style={[
            styles.pocketTop,
            isCompactTop && styles.pocketTopCompact,
            {
              ...(Platform.OS !== 'ios' ? { opacity: controlsOpacity } : null),
              top: isUnfoldedPortrait
                ? unfoldedPortraitTopEdge
                : isDualRightPane
                  ? duoTopBar.top + 8
                  : duoTopBar.top + 4,
              left: isDualRightPane
                ? 12
                : isUnfoldedPortrait
                  ? Math.max(unfoldedPortraitSidePad, duoTopBar.left + 8)
                  : Math.max(isCompactTop ? 10 : safePadLeft, duoTopBar.left + (isCompactTop ? 4 : 8)),
              right: Math.max(safePadRight, duoTopBar.right + (isCompactTop ? 4 : 8)),
            },
          ]}
          pointerEvents={controlsVisible ? 'box-none' : 'none'}
        >
          <TouchableOpacity
            activeOpacity={Platform.OS === 'ios' ? 1 : (pocket.onHostPress ? 0.85 : 1)}
            disabled={!pocket.onHostPress}
            onPress={pocket.onHostPress}
            accessibilityRole={pocket.onHostPress ? 'button' : undefined}
            accessibilityLabel={pocket.onHostPress ? pocket.name || meta.title : undefined}
            style={[styles.pocketIdentityWrap, isCompactTop && styles.pocketIdentityWrapCompact]}
          >
            {Platform.OS === 'ios' ? (
              <LiquidGlassView
                variant="regular"
                interactive
                borderRadius={22}
                style={[
                  styles.pocketIdentity,
                  isCompactTop && styles.pocketIdentityCompact,
                  styles.pocketGlassHost,
                ]}
              >
                {pocket.avatar ? (
                  <NetworkImage
                    source={{ uri: pocket.avatar }}
                    thumbnail={AVATAR_THUMB_WIDTH}
                    fallbackIcon="account"
                    style={[styles.pocketAvatar, isCompactTop && styles.pocketAvatarCompact]}
                  />
                ) : (
                  <View
                    style={[
                      styles.pocketAvatarFallback,
                      isCompactTop && styles.pocketAvatarCompact,
                    ]}
                  >
                    <MaterialCommunityIcons name="account" size={20} color={adaptiveFg} />
                  </View>
                )}
                <Text
                  allowFontScaling={false}
                  adjustsFontSizeToFit
                  minimumFontScale={0.88}
                  ellipsizeMode="tail"
                  style={[
                    styles.pocketName,
                    isCompactTop && styles.pocketNameCompact,
                    { color: adaptiveFg },
                  ]}
                  numberOfLines={1}
                >
                  {pocket.name || meta.title}
                </Text>
                {pocket.onHostPress ? (
                  <MaterialCommunityIcons
                    name="chevron-right"
                    size={16}
                    color={adaptiveFg}
                    style={{ marginLeft: 1, marginRight: -2, opacity: 0.78 }}
                  />
                ) : null}
              </LiquidGlassView>
            ) : (
              <View style={styles.pocketIdentity}>
                {pocket.avatar ? (
                  <NetworkImage
                    source={{ uri: pocket.avatar }}
                    thumbnail={AVATAR_THUMB_WIDTH}
                    fallbackIcon="account"
                    style={styles.pocketAvatar}
                  />
                ) : (
                  <View style={styles.pocketAvatarFallback}>
                    <MaterialCommunityIcons name="account" size={20} color="#fff" />
                  </View>
                )}
                <Text
                  allowFontScaling={false}
                  adjustsFontSizeToFit
                  minimumFontScale={0.85}
                  ellipsizeMode="tail"
                  style={styles.pocketName}
                  numberOfLines={1}
                >
                  {pocket.name || meta.title}
                </Text>
                {pocket.onHostPress ? (
                  <MaterialCommunityIcons
                    name="chevron-right"
                    size={16}
                    color="rgba(255,255,255,0.88)"
                    style={{ marginLeft: 1, marginRight: -2 }}
                  />
                ) : null}
              </View>
            )}
          </TouchableOpacity>
          {pocket.announcement && pocket.onAnnouncementPress ? (
            <TouchableOpacity
              activeOpacity={Platform.OS === 'ios' ? 1 : (0.85)}
              onPress={pocket.onAnnouncementPress}
              accessibilityRole="button"
              accessibilityLabel={t('公告')}
              style={styles.pocketAnnounceWrap}
            >
              {Platform.OS === 'ios' ? (
                <LiquidGlassView
                  variant="regular"
                  interactive
                  borderRadius={22}
                  style={[
                    isIconOnlyAnnounce ? styles.pocketAnnounceCircle : styles.pocketAnnouncePill,
                    !isIconOnlyAnnounce && isCompactTop && styles.pocketAnnouncePillCompact,
                    styles.pocketGlassHost,
                  ]}
                >
                  <MaterialCommunityIcons
                    name="bullhorn"
                    size={isIconOnlyAnnounce ? 18 : isCompactTop ? 15 : 16}
                    color={adaptiveFg}
                  />
                  {!isIconOnlyAnnounce ? (
                    <Text
                      allowFontScaling={false}
                      style={[
                        styles.pocketAnnounceText,
                        isCompactTop && styles.pocketAnnounceTextCompact,
                        { color: adaptiveFg },
                      ]}
                    >
                      {t('公告')}
                    </Text>
                  ) : null}
                </LiquidGlassView>
              ) : (
                <View style={styles.pocketAnnouncePill}>
                  <MaterialCommunityIcons name="bullhorn" size={16} color="#fff" />
                  <Text allowFontScaling={false} style={styles.pocketAnnounceText}>
                    {t('公告')}
                  </Text>
                </View>
              )}
            </TouchableOpacity>
          ) : null}
          <View style={{ flex: 1, minWidth: 0 }} />
          {hasAudienceOrRank ? (
            <TouchableOpacity
              accessibilityRole={pocket.onRankPress ? 'button' : undefined}
              accessibilityLabel={t('贡献榜')}
              activeOpacity={Platform.OS === 'ios' ? 1 : (pocket.onRankPress ? 0.85 : 1)}
              disabled={!pocket.onRankPress}
              onPress={() => {
                if (!pocket.onRankPress) return;
                setRankRefreshNonce((n) => n + 1);
                pocket.onRankPress();
              }}
              style={styles.pocketRankWrap}
            >
              {Platform.OS === 'ios' ? (
                <LiquidGlassView
                  variant="regular"
                  interactive
                  borderRadius={22}
                  style={[
                    styles.pocketAudienceRankPill,
                    isCompactTop && styles.pocketAudienceRankPillCompact,
                    resolvedRankAvatars.length === 0 && pocket.audience
                      ? { paddingRight: isCompactTop ? 10 : 12 }
                      : null,
                    !pocket.audience && resolvedRankAvatars.length > 0
                      ? { paddingLeft: isCompactTop ? 5 : 6 }
                      : null,
                    styles.pocketGlassHost,
                  ]}
                >
                  {pocket.audience ? (
                    <View style={styles.pocketAudienceInner}>
                      <MaterialCommunityIcons
                        name="account-group-outline"
                        size={isCompactTop ? 15 : 16}
                        color={adaptiveFg}
                      />
                      <Text
                        allowFontScaling={false}
                        numberOfLines={1}
                        style={[
                          styles.pocketAudienceText,
                          isCompactTop && styles.pocketAudienceTextCompact,
                          { color: adaptiveFg },
                        ]}
                      >
                        {pocket.audience}
                      </Text>
                    </View>
                  ) : null}
                  {resolvedRankAvatars.length > 0 ? (
                    <View
                      style={[
                        styles.pocketRankAvatarsRow,
                        pocket.audience
                          ? { marginLeft: isCompactTop ? 4 : 6 }
                          : null,
                      ]}
                    >
                      {resolvedRankAvatars.map((avatar, index) => (
                        <RankAvatar
                          key={`${avatar}-${index}`}
                          uri={normalizeLiveAvatar(avatar)}
                          overlap={index > 0}
                          compact={isCompactTop}
                        />
                      ))}
                    </View>
                  ) : !pocket.audience ? (
                    <View style={styles.pocketRankFallback}>
                      <MaterialCommunityIcons name="trophy-outline" size={20} color={adaptiveFg} />
                    </View>
                  ) : null}
                </LiquidGlassView>
              ) : (
                <View
                  style={[
                    styles.pocketAudienceRankPill,
                    isCompactTop && styles.pocketAudienceRankPillCompact,
                  ]}
                >
                  {pocket.audience ? (
                    <View style={styles.pocketAudienceInner}>
                      <MaterialCommunityIcons
                        name="account-group-outline"
                        size={16}
                        color="#fff"
                      />
                      <Text
                        allowFontScaling={false}
                        numberOfLines={1}
                        style={styles.pocketAudienceText}
                      >
                        {pocket.audience}
                      </Text>
                    </View>
                  ) : null}
                  {resolvedRankAvatars.length > 0 ? (
                    <View
                      style={[
                        styles.pocketRankAvatarsRow,
                        pocket.audience ? { marginLeft: 6 } : null,
                      ]}
                    >
                      {resolvedRankAvatars.map((avatar, index) => (
                        <RankAvatar
                          key={`${avatar}-${index}`}
                          uri={normalizeLiveAvatar(avatar)}
                          overlap={index > 0}
                        />
                      ))}
                    </View>
                  ) : !pocket.audience ? (
                    <View style={styles.pocketRankFallback}>
                      <MaterialCommunityIcons name="trophy-outline" size={20} color="#fff" />
                    </View>
                  ) : null}
                </View>
              )}
            </TouchableOpacity>
          ) : null}
          {!useVerticalPlayerBar ? (
            <TouchableOpacity
              accessibilityLabel={t('关闭')}
              activeOpacity={Platform.OS === 'ios' ? 1 : (0.85)}
              onPress={handleClose}
            >
              {Platform.OS === 'ios' ? (
                <LiquidGlassView
                  variant="regular"
                  interactive
                  borderRadius={22}
                  style={[styles.pocketCircle, styles.pocketClose, styles.pocketGlassHost]}
                >
                  <MaterialCommunityIcons name="close" size={22} color={adaptiveFg} />
                </LiquidGlassView>
              ) : (
                <View style={[styles.pocketCircle, styles.pocketClose]}>
                  <MaterialCommunityIcons name="close" size={22} color="#fff" />
                </View>
              )}
            </TouchableOpacity>
          ) : null}
        </TopHost>
          );
        })()
      ) : !tabletopMode && (!inline || fullscreen) && (Platform.OS !== 'ios' || controlsVisible) ? (
        (() => {
          const TopHost = Platform.OS === 'ios' ? View : Animated.View;
          return (
        <TopHost
          onLayout={(e) => {
            const w = e.nativeEvent.layout.width;
            if (w > 0) setPocketTopW((prev) => (Math.abs(prev - w) < 2 ? prev : w));
          }}
          style={[
            styles.topWrap,
            {
              ...(Platform.OS !== 'ios' ? { opacity: controlsOpacity } : null),
              paddingTop: duoTopBar.top + 6,
              paddingLeft: isDualRightPane
                ? 12
                : isUnfoldedPortrait
                  ? Math.max(unfoldedPortraitSidePad, duoTopBar.left + 8)
                  : Math.max(safePadLeft, duoTopBar.left + 8),
              paddingRight: Math.max(safePadRight, duoTopBar.right + 8),
            },
          ]}
          pointerEvents={controlsVisible ? 'auto' : 'none'}
        >
          <LinearGradient
            colors={['rgba(0,0,0,0.45)', 'rgba(0,0,0,0)']}
            style={StyleSheet.absoluteFill}
          />
          {!useVerticalPlayerBar ? (
            <TouchableOpacity
              style={Platform.OS === 'ios' ? styles.topBtnIos : styles.topBtn}
              onPress={handleClose}
              activeOpacity={Platform.OS === 'ios' ? 1 : (0.85)}
              accessibilityLabel={t('返回')}
            >
              {Platform.OS === 'ios' ? (
                <LiquidGlassView
                  variant="regular"
                  interactive
                  borderRadius={22}
                  style={[styles.pocketCircle, styles.pocketGlassHost]}
                >
                  <MaterialCommunityIcons name="chevron-left" size={26} color={adaptiveFg} />
                </LiquidGlassView>
              ) : (
                <MaterialCommunityIcons name="chevron-down" size={24} color="#fff" />
              )}
            </TouchableOpacity>
          ) : null}
          {Platform.OS === 'ios' ? (
            <LiquidGlassView
              variant="regular"
              interactive
              borderRadius={22}
              style={[styles.titleGlassPill, styles.pocketGlassHost]}
            >
              <Text
                style={[styles.titleTextIos, { color: adaptiveFg }]}
                numberOfLines={1}
                ellipsizeMode="tail"
              >
                {meta.title}
              </Text>
            </LiquidGlassView>
          ) : (
            <View style={styles.titleWrap}>
              <Text style={styles.titleText} numberOfLines={1}>
                {meta.title}
              </Text>
            </View>
          )}
          <View style={{ flex: 1 }} />
          {!useVerticalPlayerBar && !source.audioOnly ? (
            <TouchableOpacity
              style={Platform.OS === 'ios' ? styles.topBtnIos : styles.topBtn}
              onPress={() => {
                Keyboard.dismiss();
                clearGiftEffectQueue();
                usePlayerStore.getState().setCleanScreen(true);
              }}
              activeOpacity={Platform.OS === 'ios' ? 1 : (0.85)}
              accessibilityLabel={cleanLabel}
            >
              {Platform.OS === 'ios' ? (
                <LiquidGlassView
                  variant="regular"
                  interactive
                  borderRadius={22}
                  style={[styles.pocketCircle, styles.pocketGlassHost]}
                >
                  <MaterialCommunityIcons name="eye-off-outline" size={21} color={adaptiveFg} />
                </LiquidGlassView>
              ) : (
                <MaterialCommunityIcons name="eye-off-outline" size={21} color="#fff" />
              )}
            </TouchableOpacity>
          ) : null}
          {!useVerticalPlayerBar ? (
            <TouchableOpacity
              style={Platform.OS === 'ios' ? styles.topBtnIos : styles.topBtn}
              onPress={() => setMoreVisible(true)}
              activeOpacity={Platform.OS === 'ios' ? 1 : (0.85)}
            >
              {Platform.OS === 'ios' ? (
                <LiquidGlassView
                  variant="regular"
                  interactive
                  borderRadius={22}
                  style={[styles.pocketCircle, styles.pocketGlassHost]}
                >
                  <MaterialCommunityIcons name="dots-horizontal" size={22} color={adaptiveFg} />
                </LiquidGlassView>
              ) : (
                <MaterialCommunityIcons name="dots-horizontal" size={22} color="#fff" />
              )}
            </TouchableOpacity>
          ) : null}
        </TopHost>
          );
        })()
      ) : null}

      {error
        ? (() => {
            const canSwitchKernel =
              (errorMeta ? errorMeta.allowWebFallback : true) &&
              features.kernelSwitch &&
              (!isRtmpUrl(source.url) || useWebKernel);
            const terminal = !!errorMeta?.terminal;
            const errorBody = (
              <>
                <View
                  style={[
                    styles.errorIconBadge,
                    {
                      backgroundColor: terminal
                        ? Palettes.dark.warningSoft
                        : Palettes.dark.dangerSoft,
                    },
                  ]}
                >
                  <MaterialCommunityIcons
                    name={terminal ? 'cloud-off-outline' : 'alert-circle-outline'}
                    size={24}
                    color={terminal ? Palettes.dark.warning : Palettes.dark.danger}
                  />
                </View>
                <Text style={styles.errorTitle} numberOfLines={2}>
                  {errorMeta?.title || t('视频播放失败')}
                </Text>
                <Text style={styles.errorText} numberOfLines={4}>
                  {errorMeta?.detail || error}
                </Text>
                <View style={styles.errorActionRow}>
                  <TouchableOpacity
                    style={styles.errorBtn}
                    activeOpacity={0.85}
                    accessibilityRole="button"
                    accessibilityLabel={t('重试')}
                    onPress={() => {
                      if (onRetry) onRetry();
                      else usePlayerStore.getState().requestKernelRebuild();
                      showControls();
                    }}
                  >
                    <Text style={styles.errorBtnText}>{t('重试')}</Text>
                  </TouchableOpacity>
                  {canSwitchKernel ? (
                    <TouchableOpacity
                      style={styles.errorAltBtn}
                      activeOpacity={0.82}
                      accessibilityRole="button"
                      accessibilityLabel={useWebKernel ? t('切回原生播放器') : t('切换网页播放器')}
                      onPress={() => {
                        const store = usePlayerStore.getState();
                        store.clearError();
                        store.setUseWebKernel(!useWebKernel);
                        showControls();
                      }}
                    >
                      <Text style={styles.errorAltBtnText}>
                        {useWebKernel ? t('切回原生播放器') : t('切换网页播放器')}
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              </>
            );
            if (Platform.OS === 'ios') {
              return (
                <View style={styles.errorWrapIosHost} pointerEvents="box-none" accessibilityRole="alert">
                  <LiquidGlassView
                    variant="regular"
                    interactive={false}
                    borderRadius={26}
                    tintColor="rgba(22,24,32,0.62)"
                    style={styles.errorWrapIosGlass}
                  >
                    <View style={styles.errorWrapIosInner}>{errorBody}</View>
                  </LiquidGlassView>
                </View>
              );
            }
            return (
              <View style={styles.errorWrap} pointerEvents="box-none" accessibilityRole="alert">
                {errorBody}
              </View>
            );
          })()
        : null}

      {state === 'loading' && !error ? <LoadingHint /> : null}

      {!tabletopMode && !error && !isLive && state !== 'playing' && state !== 'loading' ? (
        <Pressable
          style={styles.centerPlayWrap}
          onPress={() => {
            if (cardMode && source.kind !== 'audio' && !source.audioOnly) {
              usePlayerStore.getState().setFullscreen(true);
            } else {
              togglePlay();
            }
          }}
        >
          {Platform.OS === 'ios' ? (
            <LiquidGlassView
              variant="regular"
              interactive
              borderRadius={source.kind === 'audio' || source.audioOnly ? 20 : 34}
              style={[
                styles.centerPlayGlass,
                source.kind === 'audio' || source.audioOnly ? styles.centerPlayGlassSm : null,
              ]}
            >
              <MaterialCommunityIcons
                name="play"
                size={source.kind === 'audio' || source.audioOnly ? 20 : 30}
                color={adaptiveFg}
                style={{ marginLeft: 3 }}
              />
            </LiquidGlassView>
          ) : (
            <View
              style={[
                styles.centerPlayBtn,
                source.kind === 'audio' || source.audioOnly ? styles.centerPlayBtnSm : null,
              ]}
            >
              <MaterialCommunityIcons
                name="play"
                size={26}
                color="#16181c"
                style={{ marginLeft: 4 }}
              />
            </View>
          )}
        </Pressable>
      ) : null}

      {speedBoostRate != null ? (
        <View style={styles.speedBoostWrap} pointerEvents="none">
          <View style={styles.speedBoostPill}>
            <MaterialCommunityIcons name="fast-forward" size={16} color={TINT} />
            <Text style={styles.speedBoostText}>
              {t('{rate}x 快进中', { rate: speedBoostRate })}
            </Text>
          </View>
        </View>
      ) : null}

      {seekFlash != null ? (
        <View style={styles.seekFlashWrap} pointerEvents="none">
          {Platform.OS === 'ios' ? (
            <LiquidGlassView
              variant="regular"
              borderRadius={20}
              tintColor="rgba(16,17,22,0.42)"
              style={styles.seekFlashGlass}
            >
              <MaterialCommunityIcons
                name={seekFlash > 0 ? 'fast-forward' : 'rewind'}
                size={20}
                color="#fff"
              />
              <Text style={styles.seekFlashText}>
                {seekFlash > 0 ? `+${seekFlash}s` : `${seekFlash}s`}
              </Text>
            </LiquidGlassView>
          ) : (
            <>
              <MaterialCommunityIcons
                name={seekFlash > 0 ? 'fast-forward' : 'rewind'}
                size={22}
                color="#fff"
              />
              <Text style={styles.seekFlashText}>
                {seekFlash > 0 ? `+${seekFlash}s` : `${seekFlash}s`}
              </Text>
            </>
          )}
        </View>
      ) : null}

      <Pressable
        pointerEvents="auto"
        style={[StyleSheet.absoluteFill, styles.tapCatcher]}
        delayLongPress={360}
        onPressIn={() => {
          longPressHandledRef.current = false;
        }}
        onLongPress={() => {
          if (tabletopMode || isLive || cardMode || features?.rate === false) return;
          const st = usePlayerStore.getState();
          if (st.state !== 'playing') return;
          const prevRate = st.rate || 1;
          const nextBoost = prevRate >= 3 ? 5 : prevRate >= 2 ? 3 : 2;
          speedBoostPrevRateRef.current = prevRate;
          longPressHandledRef.current = true;
          st.setRate(nextBoost);
          setSpeedBoostRate(nextBoost);
        }}
        onPressOut={() => {
          if (speedBoostPrevRateRef.current != null) {
            usePlayerStore.getState().setRate(speedBoostPrevRateRef.current);
            speedBoostPrevRateRef.current = null;
            setSpeedBoostRate(null);
          }
        }}
        onPress={(e) => {
          if (longPressHandledRef.current) {
            longPressHandledRef.current = false;
            return;
          }
          const stNow = usePlayerStore.getState();
          // Always wake controls/exit clean screen first; never let a stale Keyboard.isVisible()
          // latch swallow wake-up taps and trap the user without controls.
          if (!stNow.controlsVisible || stNow.cleanScreen) {
            if (stNow.cleanScreen) stNow.setCleanScreen(false);
            showControls();
            if (kbHeight > 0) Keyboard.dismiss();
            return;
          }
          if (kbHeight > 0) {
            Keyboard.dismiss();
            return;
          }
          if (tabletopMode) return;
          if (inline && !fullscreen) {
            if (source.kind === 'audio' || source.audioOnly) {
              togglePlay();
              return;
            }

            usePlayerStore.getState().setFullscreen(true);
            return;
          }
          if (inline) {
            showControls();
            return;
          }
          const x = e.nativeEvent.locationX ?? 0;
          onVideoTap(x < screenW / 2 ? 'l' : 'r');
        }}
      />
      {topControlsSlot && !cardMode && !clipOpen ? (
        <Animated.View
          style={[StyleSheet.absoluteFill, { opacity: controlsOpacity, zIndex: 14 }]}
          pointerEvents={controlsVisible ? 'box-none' : 'none'}
        >
          {topControlsSlot}
        </Animated.View>
      ) : null}
      {dockedVideoBottom != null &&
      !tabletopMode &&
      !fullscreen &&
      !cardMode &&
      !relocateVodActionsToRail &&
      (Platform.OS !== 'ios' || controlsVisible) ? (
        (() => {
          const FsHost = Platform.OS === 'ios' ? View : Animated.View;
          return (
            <FsHost
              style={[
                styles.dockedFsWrap,
                {
                  ...(Platform.OS !== 'ios' ? { opacity: controlsOpacity } : null),
                  top: Math.max(
                    (Platform.OS === 'ios' ? duoTopBar.top : insets.top) + 60,
                    dockedVideoBottom - 36,
                  ),
                  right: effectiveDockPadRight,
                },
              ]}
              pointerEvents={controlsVisible ? 'box-none' : 'none'}
            >
              <TouchableOpacity
                onPress={handleFullscreenPress}
                activeOpacity={Platform.OS === 'ios' ? 1 : (0.8)}
                accessibilityLabel={t('全屏')}
              >
                {Platform.OS === 'ios' ? (
                  <LiquidGlassView
                    variant="regular"
                    interactive
                    borderRadius={16}
                    style={[styles.dockedFsBtnIos, styles.pocketGlassHost]}
                  >
                    <MaterialCommunityIcons name="fullscreen" size={16} color={adaptiveFg} />
                    <Text
                      allowFontScaling={false}
                      style={[styles.dockedFsText, { color: adaptiveFg }]}
                    >
                      {t('全屏')}
                    </Text>
                  </LiquidGlassView>
                ) : (
                  <View style={styles.dockedFsBtn}>
                    <MaterialCommunityIcons name="fullscreen" size={16} color="#fff" />
                    <Text allowFontScaling={false} style={styles.dockedFsText}>
                      {t('全屏')}
                    </Text>
                  </View>
                )}
              </TouchableOpacity>
            </FsHost>
          );
        })()
      ) : null}
      {!tabletopMode &&
      !clipOpen &&
      pocket &&
      danmakuOn &&
      danmakuEnabled &&
      !cardMode &&
      pocketComments.length
        ? (() => {
            const pocketCommentBottom =
              (Platform.OS === 'ios'
                ? kbLift > 0
                  ? 10 + kbLift
                  : iosBottomBasePad
                : Math.max(insets.bottom, 10) + kbLift) +
              (controlsVisible
                ? isLive
                  ? 58
                  : isIosTwoRowPocketReplay
                    ? 112
                    : Platform.OS === 'ios' && useVerticalPlayerBar
                      ? 58
                      : 94
                : 14);
            const dockedCommentHeight =
              dockedVideoBottom != null
                ? Math.max(110, Math.round(screenH - dockedVideoBottom - pocketCommentBottom - 16))
                : undefined;
            return (
              <PocketCommentFeed
                key={source.liveId || source.url}
                comments={pocketComments}
                hasCommentPress={Boolean(pocket.onCommentPress)}
                onCommentPress={handlePocketCommentPress}
                hideEnter={hideEnter}
                hideGift={danmakuHideGift}
                feedHeight={danmakuFeedHeight}
                heightOverride={dockedCommentHeight}
                fontSize={danmakuFontSize}
                opacity={danmakuOpacity}
                bottom={pocketCommentBottom}
                leftInset={Math.max(effectiveDockPadLeft, safePadLeft)}
                rightInset={Math.max(effectiveDockPadRight, safePadRight)}
              />
            );
          })()
        : null}
      {!cardMode && !tabletopMode && !clipOpen && (Platform.OS !== 'ios' || controlsVisible) ? (
        (() => {
          const DockHost = Platform.OS === 'ios' ? View : Animated.View;
          const ShadeHost = Platform.OS === 'ios' ? View : Animated.View;
          const dockAvailWidth = Math.max(
            0,
            (dockWidth || screenW) - effectiveDockPadLeft - effectiveDockPadRight,
          );
          const canInlineBottomMeta = Boolean(
            bottomMetaSlot &&
              !isLive &&
              isIosTwoRowPocketReplay &&
              !useVerticalPlayerBar &&
              dockAvailWidth >= 460,
          );
          const pocketActionRowNode =
            pocket && !(useVerticalPlayerBar && !isLive) ? (
              <View
                style={[
                  styles.pocketBottomRow,
                  isIosTwoRowPocketReplay && styles.pocketActionsAboveProgress,
                ]}
              >
                {!tabletopMode && isLive && giftAction ? (
                  <TouchableOpacity
                    onPress={() => {
                      Keyboard.dismiss();
                      giftAction.onPress();
                    }}
                    activeOpacity={Platform.OS === 'ios' ? 1 : (0.85)}
                    accessibilityLabel={t('礼物')}
                  >
                    {Platform.OS === 'ios' ? (
                      <LiquidGlassView
                        variant="regular"
                        interactive
                        borderRadius={22}
                        style={[styles.pocketCircle, styles.pocketGlassHost]}
                      >
                        <MaterialCommunityIcons name="gift-outline" size={23} color={adaptiveFg} />
                      </LiquidGlassView>
                    ) : (
                      <View style={styles.pocketCircle}>
                        <MaterialCommunityIcons name="gift-outline" size={24} color="#fff" />
                      </View>
                    )}
                  </TouchableOpacity>
                ) : null}
                {!tabletopMode && isLive && barrageInput ? (
                  <View style={styles.pocketInputWrap}>{barrageInput}</View>
                ) : !useVerticalPlayerBar && (Platform.OS !== 'ios' || isLive) ? (
                  <>
                    <TouchableOpacity
                      onPress={togglePlay}
                      activeOpacity={Platform.OS === 'ios' ? 1 : (0.85)}
                      accessibilityLabel={playing ? t('暂停') : t('播放')}
                    >
                      {Platform.OS === 'ios' ? (
                        <LiquidGlassView
                          variant="regular"
                          interactive
                          borderRadius={22}
                          style={[styles.pocketCircle, styles.pocketGlassHost]}
                        >
                          <MaterialCommunityIcons
                            name={playing ? 'pause' : 'play'}
                            size={23}
                            color={adaptiveFg}
                          />
                        </LiquidGlassView>
                      ) : (
                        <View style={styles.pocketCircle}>
                          <MaterialCommunityIcons
                            name={playing ? 'pause' : 'play'}
                            size={23}
                            color="#fff"
                          />
                        </View>
                      )}
                    </TouchableOpacity>
                    <View style={{ flex: 1 }} />
                  </>
                ) : canInlineBottomMeta ? (
                  <View style={styles.pocketMetaInlineSlot} pointerEvents="box-none">
                    {bottomMetaSlot}
                  </View>
                ) : (
                  <View style={{ flex: 1 }} />
                )}
                {!useVerticalPlayerBar && !isLive && downloadAvailable ? (
                  <TouchableOpacity
                    onPress={() => void runDownload()}
                    activeOpacity={Platform.OS === 'ios' ? 1 : (0.85)}
                    accessibilityLabel={t('下载录播')}
                  >
                    {Platform.OS === 'ios' ? (
                      <LiquidGlassView
                        variant="regular"
                        interactive
                        borderRadius={22}
                        style={[styles.pocketCircle, styles.pocketGlassHost]}
                      >
                        <MaterialCommunityIcons
                          name={dlDone ? 'check-circle-outline' : 'download'}
                          size={22}
                          color={dlDone ? '#34C759' : dlActive ? TINT : adaptiveFg}
                        />
                      </LiquidGlassView>
                    ) : (
                      <View style={styles.pocketCircle}>
                        <MaterialCommunityIcons
                          name={dlDone ? 'check-circle-outline' : 'download'}
                          size={22}
                          color={dlDone ? '#34C759' : dlActive ? TINT : '#fff'}
                        />
                      </View>
                    )}
                    {dlActive ? (
                      <View style={styles.dlPctBadge}>
                        <Text style={styles.dlPctText}>{dlPercent}%</Text>
                      </View>
                    ) : null}
                  </TouchableOpacity>
                ) : null}
                {!useVerticalPlayerBar && canCleanSnapshot ? (
                  <TouchableOpacity
                    onPress={runCleanSnapshot}
                    activeOpacity={Platform.OS === 'ios' ? 1 : (0.85)}
                    accessibilityLabel={t('纯净截图')}
                  >
                    {Platform.OS === 'ios' ? (
                      <LiquidGlassView
                        variant="regular"
                        interactive
                        borderRadius={22}
                        style={[styles.pocketCircle, styles.pocketGlassHost]}
                      >
                        <MaterialCommunityIcons name="camera-outline" size={22} color={adaptiveFg} />
                      </LiquidGlassView>
                    ) : (
                      <View style={styles.pocketCircle}>
                        <MaterialCommunityIcons name="camera-outline" size={22} color="#fff" />
                      </View>
                    )}
                  </TouchableOpacity>
                ) : null}
                {!useVerticalPlayerBar && !isLive && replayItems && replayItems.length > 0 ? (
                  <TouchableOpacity
                    onPress={() => setDanmakuSearchVisible(true)}
                    activeOpacity={Platform.OS === 'ios' ? 1 : (0.85)}
                    accessibilityLabel={t('搜弹幕空降')}
                  >
                    {Platform.OS === 'ios' ? (
                      <LiquidGlassView
                        variant="regular"
                        interactive
                        borderRadius={22}
                        style={[styles.pocketCircle, styles.pocketGlassHost]}
                      >
                        <MaterialCommunityIcons name="magnify" size={22} color={adaptiveFg} />
                      </LiquidGlassView>
                    ) : (
                      <View style={styles.pocketCircle}>
                        <MaterialCommunityIcons name="magnify" size={22} color="#fff" />
                      </View>
                    )}
                  </TouchableOpacity>
                ) : null}
                {!useVerticalPlayerBar &&
                !isLive &&
                (!inline || fullscreen) &&
                (detectedLandscape || fullscreen || isFullscreenActive) ? (
                  <TouchableOpacity
                    onPress={handleFullscreenPress}
                    activeOpacity={Platform.OS === 'ios' ? 1 : (0.85)}
                    accessibilityLabel={fullscreenBtnLabel}
                  >
                    {Platform.OS === 'ios' ? (
                      <LiquidGlassView
                        variant="regular"
                        interactive
                        borderRadius={22}
                        style={[styles.pocketCircle, styles.pocketGlassHost]}
                      >
                        <MaterialCommunityIcons
                          name={isFullscreenActive ? 'fullscreen-exit' : 'fullscreen'}
                          size={22}
                          color={isFullscreenActive ? TINT : adaptiveFg}
                        />
                      </LiquidGlassView>
                    ) : (
                      <View style={styles.pocketCircle}>
                        <MaterialCommunityIcons
                          name={isFullscreenActive ? 'fullscreen-exit' : 'fullscreen'}
                          size={22}
                          color={isFullscreenActive ? TINT : '#fff'}
                        />
                      </View>
                    )}
                  </TouchableOpacity>
                ) : null}
                {!useVerticalPlayerBar && !source.audioOnly ? (
                  <TouchableOpacity
                    onPress={() => {
                      Keyboard.dismiss();
                      clearGiftEffectQueue();
                      usePlayerStore.getState().setCleanScreen(true);
                    }}
                    activeOpacity={Platform.OS === 'ios' ? 1 : (0.85)}
                    accessibilityLabel={t('清屏播放')}
                  >
                    {Platform.OS === 'ios' ? (
                      <LiquidGlassView
                        variant="regular"
                        interactive
                        borderRadius={22}
                        style={[styles.pocketCircle, styles.pocketGlassHost]}
                      >
                        <MaterialCommunityIcons name="eye-off-outline" size={22} color={adaptiveFg} />
                      </LiquidGlassView>
                    ) : (
                      <View style={styles.pocketCircle}>
                        <MaterialCommunityIcons name="eye-off-outline" size={23} color="#fff" />
                      </View>
                    )}
                  </TouchableOpacity>
                ) : null}
                {!useVerticalPlayerBar && Platform.OS === 'ios' && isIosAirPlayAvailable ? (
                  <LiquidGlassView
                    variant="regular"
                    interactive
                    borderRadius={22}
                    style={[styles.pocketCircle, styles.pocketGlassHost]}
                  >
                    <IosAirPlayButton
                      prioritizesVideoDevices
                      tintColorHex="label"
                      activeTintColorHex="#FF5E99"
                      style={{ width: 28, height: 28 }}
                    />
                  </LiquidGlassView>
                ) : null}
                {!useVerticalPlayerBar ? (
                  <TouchableOpacity
                    onPress={() => setMoreVisible(true)}
                    activeOpacity={Platform.OS === 'ios' ? 1 : (0.85)}
                    accessibilityLabel={t('更多')}
                  >
                    {Platform.OS === 'ios' ? (
                      <LiquidGlassView
                        variant="regular"
                        interactive
                        borderRadius={22}
                        style={[styles.pocketCircle, styles.pocketGlassHost]}
                      >
                        <MaterialCommunityIcons name="dots-vertical" size={23} color={adaptiveFg} />
                      </LiquidGlassView>
                    ) : (
                      <View style={styles.pocketCircle}>
                        <MaterialCommunityIcons name="dots-vertical" size={24} color="#fff" />
                      </View>
                    )}
                  </TouchableOpacity>
                ) : null}
              </View>
            ) : null;
          return (
        <View style={StyleSheet.absoluteFill} pointerEvents={controlsVisible ? 'box-none' : 'none'}>
          <ShadeHost
            pointerEvents="none"
            style={Platform.OS !== 'ios' ? { opacity: controlsOpacity } : undefined}
          >
            <LinearGradient
              colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.48)']}
              style={styles.bottomShade}
            />
          </ShadeHost>
          <DockHost
            onLayout={(e) => {
              const w = e.nativeEvent.layout.width;
              if (w > 0 && Math.abs(w - dockWidth) > 1) setDockWidth(w);
            }}
            style={[
              styles.dockWrap,
              {
                ...(Platform.OS !== 'ios' ? { opacity: controlsOpacity } : null),
                paddingLeft: effectiveDockPadLeft,
                paddingRight: effectiveDockPadRight,
                paddingBottom: dockBottomPad,
              },
            ]}
            pointerEvents="box-none"
          >
            {!isLive ? (
              <>
                {bottomMetaSlot && !canInlineBottomMeta ? (
                  <View style={styles.pocketMetaAboveRow} pointerEvents="box-none">
                    {bottomMetaSlot}
                  </View>
                ) : null}
                {abLoopStart != null ? (
                  <View style={styles.abPillRow} pointerEvents="box-none">
                    <TouchableOpacity
                      style={styles.abPill}
                      onPress={handleToggleAbLoop}
                      activeOpacity={0.8}
                    >
                      <MaterialCommunityIcons name="repeat" size={12} color={TINT} />
                      <Text style={styles.abPillText}>
                        {abLoopEnd == null
                          ? `A ${formatPlayTime(abLoopStart)} · ${t('点按设 B 点')}`
                          : `A-B ${formatPlayTime(abLoopStart)} ~ ${formatPlayTime(abLoopEnd)}`}
                      </Text>
                    </TouchableOpacity>
                    {abLoopEnd != null && trimLoop ? (
                      <TouchableOpacity
                        style={styles.abTrimBtn}
                        onPress={() => trimLoop(abLoopStart, abLoopEnd)}
                        activeOpacity={0.8}
                      >
                        <MaterialCommunityIcons name="content-cut" size={12} color={ON_TINT} />
                        <Text style={styles.abTrimText}>{t('裁剪片段')}</Text>
                      </TouchableOpacity>
                    ) : null}
                    <TouchableOpacity
                      style={styles.abPillClose}
                      onPress={() => {
                        usePlayerStore.getState().clearAbLoop();
                        showToast(t('已取消 A-B 循环'));
                      }}
                      hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                    >
                      <MaterialCommunityIcons name="close" size={12} color="#fff" />
                    </TouchableOpacity>
                  </View>
                ) : null}
                {isIosTwoRowPocketReplay ? pocketActionRowNode : null}
                {Platform.OS === 'ios' ? (
                  (() => {
                    const isSingleRowVod = !pocket;
                    const pipAction = isSingleRowVod
                      ? extraActions.find((a) => a.key === 'pip')
                      : undefined;
                    const showRateInline = Boolean(
                      isSingleRowVod && features.rate && !isLive && !useWebKernel,
                    );
                    const showDanmakuBtn = Boolean(
                      isSingleRowVod && features.danmaku && !useWebKernel,
                    );
                    const showDownloadBtn = Boolean(
                      isSingleRowVod && !isLive && showInlineDownload && !relocateVodActionsToRail,
                    );
                    const showSnapshotBtn = Boolean(
                      isSingleRowVod && canCleanSnapshot && !relocateVodActionsToRail,
                    );
                    const showDanmakuSearchBtn = Boolean(
                      isSingleRowVod && !isLive && replayItems && replayItems.length > 0,
                    );
                    const showFullscreenBtn = Boolean(
                      isSingleRowVod && (!inline || fullscreen) && !relocateVodActionsToRail,
                    );
                    return (
                      <View
                        style={[
                          styles.iosReplayBarRow,
                          (isSingleRowVod || isIosTwoRowPocketReplay || useVerticalPlayerBar) &&
                            styles.iosVodSingleBarRow,
                        ]}
                      >
                        <TouchableOpacity
                          onPress={togglePlay}
                          activeOpacity={Platform.OS === 'ios' ? 1 : (0.85)}
                          accessibilityLabel={playing ? t('暂停') : t('播放')}
                        >
                          <LiquidGlassView
                            variant="regular"
                            interactive
                            borderRadius={22}
                            style={[styles.pocketCircle, styles.pocketGlassHost]}
                          >
                            <MaterialCommunityIcons
                              name={playing ? 'pause' : 'play'}
                              size={23}
                              color={adaptiveFg}
                              style={!playing ? { marginLeft: 2 } : undefined}
                            />
                          </LiquidGlassView>
                        </TouchableOpacity>
                        <LiquidGlassView
                          variant="regular"
                          interactive
                          borderRadius={22}
                          style={[
                            styles.progressRow,
                            styles.iosProgressGlass,
                            styles.iosProgressGlassFlex,
                          ]}
                        >
                          <Text style={[styles.iosTimeText, { color: adaptiveFg }]}>
                            {formatPlayTime(shownPos)}
                          </Text>
                          <View
                            ref={progTrackRef}
                            style={styles.progressTouch}
                            onLayout={(e) => {
                              progW.current = e.nativeEvent.layout.width;
                              progTrackRef.current?.measureInWindow?.((x) => {
                                progX.current = x;
                              });
                            }}
                            {...progPan.panHandlers}
                          >
                            {duration > 0 && heatmap.maxCount > 0 ? (
                              <View pointerEvents="none" style={styles.heatmapStrip}>
                                {heatmap.buckets.map((count, idx) => {
                                  const ratio = count / heatmap.maxCount;
                                  const h = count > 0 ? Math.max(2, Math.round(ratio * 13)) : 0;
                                  const isPeak = peakBucketSet.has(idx);
                                  return (
                                    <View key={idx} style={styles.heatmapCol}>
                                      {h > 0 ? (
                                        <View
                                          style={[
                                            styles.heatmapBar,
                                            {
                                              height: h,
                                              backgroundColor: isPeak ? TINT : adaptiveTrackFg,
                                            },
                                          ]}
                                        />
                                      ) : null}
                                    </View>
                                  );
                                })}
                              </View>
                            ) : null}
                            <View
                              style={[
                                styles.progressTrackBg,
                                styles.iosProgressTrack,
                                { backgroundColor: adaptiveTrackFg },
                              ]}
                            >
                              <View
                                style={[
                                  styles.progressFill,
                                  styles.iosProgressFill,
                                  { width: `${shownRatio * 100}%`, backgroundColor: adaptiveFg },
                                ]}
                              />
                              {duration > 0 && abLoopStart != null && abLoopEnd != null ? (
                                <View
                                  pointerEvents="none"
                                  style={[
                                    styles.abRangeBar,
                                    {
                                      left: `${Math.max(0, Math.min(100, (abLoopStart / duration) * 100))}%`,
                                      width: `${Math.max(
                                        0.5,
                                        Math.min(
                                          100,
                                          ((abLoopEnd - abLoopStart) / duration) * 100,
                                        ),
                                      )}%`,
                                    },
                                  ]}
                                />
                              ) : null}
                            </View>
                            {duration > 0 && abLoopStart != null ? (
                              <View
                                pointerEvents="none"
                                style={[
                                  styles.abMarker,
                                  {
                                    left: `${Math.max(0, Math.min(100, (abLoopStart / duration) * 100))}%`,
                                  },
                                ]}
                              />
                            ) : null}
                            {duration > 0 && abLoopEnd != null ? (
                              <View
                                pointerEvents="none"
                                style={[
                                  styles.abMarker,
                                  {
                                    left: `${Math.max(0, Math.min(100, (abLoopEnd / duration) * 100))}%`,
                                  },
                                ]}
                              />
                            ) : null}
                            <View
                              style={[
                                styles.progressThumb,
                                styles.iosProgressThumb,
                                { left: `${shownRatio * 100}%`, backgroundColor: adaptiveFg },
                              ]}
                            />
                          </View>
                          <Text style={[styles.iosTimeText, { color: adaptiveFg }]}>
                            {formatPlayTime(duration)}
                          </Text>
                          {showRateInline ? (
                            <>
                              <View
                                style={[
                                  styles.iosRateInlineDivider,
                                  { backgroundColor: adaptiveTrackFg },
                                ]}
                              />
                              <TouchableOpacity
                                style={styles.iosRateInlineBtn}
                                onPress={() => setRateSheetVisible(true)}
                                activeOpacity={0.75}
                                accessibilityLabel={t('播放速度')}
                              >
                                <Text
                                  style={[
                                    styles.iosRateInlineText,
                                    { color: rate !== 1 ? TINT : adaptiveFg },
                                  ]}
                                >
                                  {rate}x
                                </Text>
                              </TouchableOpacity>
                            </>
                          ) : null}
                        </LiquidGlassView>
                        {showDanmakuBtn ? (
                          <TouchableOpacity
                            onPress={toggleDanmaku}
                            activeOpacity={Platform.OS === 'ios' ? 1 : (0.85)}
                            accessibilityLabel={t('弹幕')}
                          >
                            <LiquidGlassView
                              variant="regular"
                              interactive
                              borderRadius={22}
                              style={[styles.pocketCircle, styles.pocketGlassHost]}
                            >
                              <MaterialCommunityIcons
                                name={
                                  danmakuOn
                                    ? 'comment-text-multiple'
                                    : 'comment-text-multiple-outline'
                                }
                                size={20}
                                color={danmakuOn ? TINT : adaptiveFg}
                              />
                            </LiquidGlassView>
                          </TouchableOpacity>
                        ) : null}
                        {pipAction ? (
                          <TouchableOpacity
                            onPress={() => {
                              pipAction.onPress();
                              showControls();
                            }}
                            activeOpacity={Platform.OS === 'ios' ? 1 : (0.85)}
                          >
                            <LiquidGlassView
                              variant="regular"
                              interactive
                              borderRadius={22}
                              style={[styles.pocketCircle, styles.pocketGlassHost]}
                            >
                              <MaterialCommunityIcons
                                name="picture-in-picture-bottom-right-outline"
                                size={20}
                                color={adaptiveFg}
                              />
                            </LiquidGlassView>
                          </TouchableOpacity>
                        ) : null}
                        {showDownloadBtn ? (
                          <TouchableOpacity
                            onPress={() => void runDownload()}
                            activeOpacity={Platform.OS === 'ios' ? 1 : (0.85)}
                            accessibilityLabel={t('下载录播')}
                          >
                            <LiquidGlassView
                              variant="regular"
                              interactive
                              borderRadius={22}
                              style={[styles.pocketCircle, styles.pocketGlassHost]}
                            >
                              <MaterialCommunityIcons
                                name={dlDone ? 'check-circle-outline' : 'download'}
                                size={20}
                                color={dlDone ? '#34C759' : dlActive ? TINT : adaptiveFg}
                              />
                              {dlActive ? (
                                <View style={[styles.dlPctBadge, { top: 2, right: 0 }]}>
                                  <Text style={styles.dlPctText}>{dlPercent}%</Text>
                                </View>
                              ) : null}
                            </LiquidGlassView>
                          </TouchableOpacity>
                        ) : null}
                        {showSnapshotBtn ? (
                          <TouchableOpacity
                            onPress={runCleanSnapshot}
                            activeOpacity={Platform.OS === 'ios' ? 1 : (0.85)}
                            accessibilityLabel={t('纯净截图')}
                          >
                            <LiquidGlassView
                              variant="regular"
                              interactive
                              borderRadius={22}
                              style={[styles.pocketCircle, styles.pocketGlassHost]}
                            >
                              <MaterialCommunityIcons
                                name="camera-outline"
                                size={20}
                                color={adaptiveFg}
                              />
                            </LiquidGlassView>
                          </TouchableOpacity>
                        ) : null}
                        {showDanmakuSearchBtn ? (
                          <TouchableOpacity
                            onPress={() => setDanmakuSearchVisible(true)}
                            activeOpacity={Platform.OS === 'ios' ? 1 : (0.85)}
                            accessibilityLabel={t('搜弹幕空降')}
                          >
                            <LiquidGlassView
                              variant="regular"
                              interactive
                              borderRadius={22}
                              style={[styles.pocketCircle, styles.pocketGlassHost]}
                            >
                              <MaterialCommunityIcons name="magnify" size={20} color={adaptiveFg} />
                            </LiquidGlassView>
                          </TouchableOpacity>
                        ) : null}
                        {!useVerticalPlayerBar && Platform.OS === 'ios' && isIosAirPlayAvailable ? (
                          <LiquidGlassView
                            variant="regular"
                            interactive
                            borderRadius={22}
                            style={[styles.pocketCircle, styles.pocketGlassHost]}
                          >
                            <IosAirPlayButton
                              prioritizesVideoDevices
                              tintColorHex="label"
                              activeTintColorHex="#FF5E99"
                              style={{ width: 28, height: 28 }}
                            />
                          </LiquidGlassView>
                        ) : null}
                        {showFullscreenBtn ? (
                          <TouchableOpacity
                            onPress={handleFullscreenPress}
                            activeOpacity={Platform.OS === 'ios' ? 1 : (0.85)}
                            accessibilityLabel={fullscreenBtnLabel}
                          >
                            <LiquidGlassView
                              variant="regular"
                              interactive
                              borderRadius={22}
                              style={[styles.pocketCircle, styles.pocketGlassHost]}
                            >
                              <MaterialCommunityIcons
                                name={isFullscreenActive ? 'fullscreen-exit' : 'fullscreen'}
                                size={21}
                                color={adaptiveFg}
                              />
                            </LiquidGlassView>
                          </TouchableOpacity>
                        ) : null}
                      </View>
                    );
                  })()
                ) : (
                  <View style={styles.progressRow}>
                    <Text style={styles.timeText}>{formatPlayTime(shownPos)}</Text>
                    <View
                      ref={progTrackRef}
                      style={styles.progressTouch}
                      onLayout={(e) => {
                        progW.current = e.nativeEvent.layout.width;
                        progTrackRef.current?.measureInWindow?.((x) => {
                          progX.current = x;
                        });
                      }}
                      {...progPan.panHandlers}
                    >
                      {duration > 0 ? heatmapStrip : null}
                      <View style={styles.progressTrackBg}>
                        <View style={[styles.progressFill, { width: `${shownRatio * 100}%` }]} />
                        {duration > 0 && abLoopStart != null && abLoopEnd != null ? (
                          <View
                            pointerEvents="none"
                            style={[
                              styles.abRangeBar,
                              {
                                left: `${Math.max(0, Math.min(100, (abLoopStart / duration) * 100))}%`,
                                width: `${Math.max(
                                  0.5,
                                  Math.min(100, ((abLoopEnd - abLoopStart) / duration) * 100),
                                )}%`,
                              },
                            ]}
                          />
                        ) : null}
                      </View>
                      {duration > 0 && abLoopStart != null ? (
                        <View
                          pointerEvents="none"
                          style={[
                            styles.abMarker,
                            {
                              left: `${Math.max(0, Math.min(100, (abLoopStart / duration) * 100))}%`,
                            },
                          ]}
                        />
                      ) : null}
                      {duration > 0 && abLoopEnd != null ? (
                        <View
                          pointerEvents="none"
                          style={[
                            styles.abMarker,
                            {
                              left: `${Math.max(0, Math.min(100, (abLoopEnd / duration) * 100))}%`,
                            },
                          ]}
                        />
                      ) : null}
                      <View style={[styles.progressThumb, { left: `${shownRatio * 100}%` }]} />
                    </View>
                    <Text style={styles.timeText}>{formatPlayTime(duration)}</Text>
                  </View>
                )}
              </>
            ) : null}

            {!tabletopMode && !pocket && barrageInput ? (
              <View style={[styles.dockBarrageRow, { marginBottom: Math.round(8 * dockScale) }]}>
                {barrageInput}
              </View>
            ) : null}

            {pocket ? (
              isIosTwoRowPocketReplay ? null : pocketActionRowNode
            ) : Platform.OS === 'ios' && !isLive ? null : (
              <View style={styles.ctrlRow}>
                {Platform.OS !== 'ios' || isLive ? (
                  <TouchableOpacity onPress={togglePlay} activeOpacity={Platform.OS === 'ios' ? 1 : (0.85)}>
                    {Platform.OS === 'ios' ? (
                      <LiquidGlassView
                        variant="regular"
                        interactive
                        borderRadius={22}
                        style={[styles.pocketCircle, styles.pocketGlassHost]}
                      >
                        <MaterialCommunityIcons
                          name={playing ? 'pause' : 'play'}
                          size={24}
                          color={adaptiveFg}
                          style={!playing ? { marginLeft: 3 } : undefined}
                        />
                      </LiquidGlassView>
                    ) : (
                      <View style={styles.playBtn}>
                        <MaterialCommunityIcons
                          name={playing ? 'pause' : 'play'}
                          size={24}
                          color="#16181c"
                          style={!playing ? { marginLeft: 3 } : undefined}
                        />
                      </View>
                    )}
                  </TouchableOpacity>
                ) : null}
                <Text style={styles.ctrlHintText} numberOfLines={1}>
                  {source.audioOnly ? t('纯音频') : ''}
                </Text>
                <View style={{ flex: 1 }} />
                {(() => {
                  const openLiveGiftAction = isLive
                    ? extraActions.find((a) => a.key === 'gift')
                    : undefined;
                  const pipAction = extraActions.find((a) => a.key === 'pip');
                  const showRate = Boolean(features.rate && !isLive && !useWebKernel);
                  const showDanmaku = Boolean(features.danmaku && !useWebKernel);
                  const showGift = Boolean(openLiveGiftAction);
                  const showPip = Boolean(pipAction);
                  const showDownload = Boolean(!isLive && showInlineDownload);
                  const showSnapshot = Boolean(canCleanSnapshot);
                  const showDanmakuSearch = Boolean(!isLive && replayItems && replayItems.length > 0);
                  const showFullscreen = !inline || fullscreen;
                  if (
                    !showRate &&
                    !showDanmaku &&
                    !showGift &&
                    !showPip &&
                    !showDownload &&
                    !showSnapshot &&
                    !showDanmakuSearch &&
                    !showFullscreen
                  )
                    return null;
                  const rightCtrlItems = (
                    <>
                      {showRate ? (
                        <TouchableOpacity
                          style={[styles.ctrlBtn, compactCtrlBtn]}
                          onPress={() => setRateSheetVisible(true)}
                          activeOpacity={0.75}
                        >
                          <Text
                            style={[
                              styles.rateText,
                              Platform.OS === 'ios' ? { color: adaptiveFg, textShadowRadius: 0 } : null,
                              rate !== 1 && { color: TINT },
                            ]}
                          >
                            {rate}x
                          </Text>
                        </TouchableOpacity>
                      ) : null}
                      {showDanmaku ? (
                        <TouchableOpacity
                          style={[styles.ctrlBtn, compactCtrlBtn]}
                          onPress={toggleDanmaku}
                          activeOpacity={0.75}
                        >
                          <MaterialCommunityIcons
                            name={
                              danmakuOn ? 'comment-text-multiple' : 'comment-text-multiple-outline'
                            }
                            size={20}
                            color={
                              danmakuOn
                                ? TINT
                                : Platform.OS === 'ios'
                                  ? adaptiveFg
                                  : 'rgba(255,255,255,0.92)'
                            }
                          />
                        </TouchableOpacity>
                      ) : null}
                      {openLiveGiftAction ? (
                        <TouchableOpacity
                          style={[styles.ctrlBtn, compactCtrlBtn]}
                          onPress={() => {
                            Keyboard.dismiss();
                            openLiveGiftAction.onPress();
                            showControls();
                          }}
                          activeOpacity={0.75}
                          accessibilityLabel={openLiveGiftAction.label}
                        >
                          <MaterialCommunityIcons name="gift-outline" size={20} color={TINT} />
                        </TouchableOpacity>
                      ) : null}
                      {pipAction ? (
                        <TouchableOpacity
                          style={[styles.ctrlBtn, compactCtrlBtn]}
                          onPress={() => {
                            pipAction.onPress();
                            showControls();
                          }}
                          activeOpacity={0.75}
                        >
                          <MaterialCommunityIcons
                            name="picture-in-picture-bottom-right-outline"
                            size={20}
                            color={Platform.OS === 'ios' ? adaptiveFg : 'rgba(255,255,255,0.92)'}
                          />
                        </TouchableOpacity>
                      ) : null}
                      {showDownload ? (
                        <TouchableOpacity
                          style={[styles.ctrlBtn, compactCtrlBtn]}
                          onPress={() => void runDownload()}
                          activeOpacity={0.75}
                          accessibilityLabel={t('下载录播')}
                        >
                          <MaterialCommunityIcons
                            name={dlDone ? 'check-circle-outline' : 'download'}
                            size={20}
                            color={
                              dlDone
                                ? '#34C759'
                                : dlActive
                                  ? TINT
                                  : Platform.OS === 'ios'
                                    ? adaptiveFg
                                    : 'rgba(255,255,255,0.92)'
                            }
                          />
                          {dlActive ? (
                            <View
                              style={[
                                styles.dlPctBadge,
                                Platform.OS === 'ios' ? { top: 2, right: 0 } : null,
                              ]}
                            >
                              <Text style={styles.dlPctText}>{dlPercent}%</Text>
                            </View>
                          ) : null}
                        </TouchableOpacity>
                      ) : null}
                      {showSnapshot ? (
                        <TouchableOpacity
                          style={[styles.ctrlBtn, compactCtrlBtn]}
                          onPress={runCleanSnapshot}
                          activeOpacity={0.75}
                          accessibilityLabel={t('纯净截图')}
                        >
                          <MaterialCommunityIcons
                            name="camera-outline"
                            size={20}
                            color={Platform.OS === 'ios' ? adaptiveFg : 'rgba(255,255,255,0.92)'}
                          />
                        </TouchableOpacity>
                      ) : null}
                      {showDanmakuSearch ? (
                        <TouchableOpacity
                          style={[styles.ctrlBtn, compactCtrlBtn]}
                          onPress={() => setDanmakuSearchVisible(true)}
                          activeOpacity={0.75}
                          accessibilityLabel={t('搜弹幕空降')}
                        >
                          <MaterialCommunityIcons
                            name="magnify"
                            size={20}
                            color={Platform.OS === 'ios' ? adaptiveFg : 'rgba(255,255,255,0.92)'}
                          />
                        </TouchableOpacity>
                      ) : null}
                      {showFullscreen ? (
                        <TouchableOpacity
                          style={[styles.ctrlBtn, compactCtrlBtn]}
                          onPress={handleFullscreenPress}
                          activeOpacity={Platform.OS === 'ios' ? 1 : (0.75)}
                        >
                          <MaterialCommunityIcons
                            name={isFullscreenActive ? 'fullscreen-exit' : 'fullscreen'}
                            size={21}
                            color={Platform.OS === 'ios' ? adaptiveFg : 'rgba(255,255,255,0.92)'}
                          />
                        </TouchableOpacity>
                      ) : null}
                    </>
                  );
                  return Platform.OS === 'ios' ? (
                    <LiquidGlassView
                      variant="regular"
                      interactive
                      borderRadius={22}
                      style={[styles.iosCtrlIsland, styles.pocketGlassHost]}
                    >
                      {rightCtrlItems}
                    </LiquidGlassView>
                  ) : (
                    rightCtrlItems
                  );
                })()}
              </View>
            )}
          </DockHost>
        </View>
          );
        })()
      ) : null}

      {rateSheetVisible ? (
        Platform.OS === 'ios' ? (
          <IosLiquidSheet visible onClose={() => setRateSheetVisible(false)}>
            <View style={styles.iosSheetHeader}>
              <Text style={[styles.iosSheetTitle, { color: palette.label }]}>
                {t('播放速度')}
              </Text>
              <LiquidGlassCloseButton onPress={() => setRateSheetVisible(false)} />
            </View>
            <View style={styles.iosRateGrid}>
              {RATES.map((r) => {
                const active = rate === r;
                return (
                  <Pressable
                    key={r}
                    style={[
                      styles.iosRateCell,
                      styles.iosRatePill,
                      { backgroundColor: active ? palette.tint : palette.fill2 },
                    ]}
                    onPress={() => pickRate(r)}
                    accessibilityRole="button"
                    accessibilityLabel={`${r}x`}
                  >
                    <Text
                      style={[
                        styles.rateChipText,
                        { color: active ? palette.onTint : palette.label },
                      ]}
                    >
                      {r}x
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </IosLiquidSheet>
        ) : (
          <View style={styles.inlineSheetRoot} pointerEvents="auto">
            <TouchableOpacity
              activeOpacity={1}
              style={styles.rateMask}
              onPress={() => setRateSheetVisible(false)}
            >
              <View style={[styles.rateSheet, { backgroundColor: palette.surface }]}>
                <Text style={[styles.rateSheetTitle, { color: palette.labelSecondary }]}>
                  {t('播放速度')}
                </Text>
                <View style={styles.rateGrid}>
                  {RATES.map((r) => (
                    <TouchableOpacity
                      key={r}
                      style={[
                        styles.rateChip,
                        {
                          backgroundColor: rate === r ? palette.tintSoft : palette.fill2,
                          borderColor: rate === r ? palette.tint : 'transparent',
                        },
                      ]}
                      onPress={() => pickRate(r)}
                      activeOpacity={0.75}
                    >
                      <Text
                        style={[
                          styles.rateChipText,
                          { color: rate === r ? palette.tint : palette.label },
                        ]}
                      >
                        {r}x
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            </TouchableOpacity>
          </View>
        )
      ) : null}

      {moreVisible ? (
        (() => {
          const isDarkMore =
            Platform.OS === 'ios'
              ? palette.name === 'dark'
              : Boolean(pocket) || palette.name === 'dark';
          const moreTextColor = isDarkMore ? '#FFFFFF' : palette.label;
          const moreMutedColor = isDarkMore ? 'rgba(255,255,255,0.58)' : palette.labelSecondary;
          const menuItems: Array<{
            key: string;
            icon: string;
            label: string;
            active?: boolean;
            muted?: boolean;
            onPress: () => void;
          }> = [];
          if (pocket && features.danmaku) {
            menuItems.push({
              key: 'danmaku',
              icon:
                danmakuOn && danmakuEnabled ? 'comment-off-outline' : 'comment-text-outline',
              label: t(danmakuOn && danmakuEnabled ? '屏蔽弹幕' : '显示弹幕'),
              muted: !(danmakuOn && danmakuEnabled),
              onPress: () => {
                toggleDanmaku();
                setMoreVisible(false);
              },
            });
          }
          if (pocket && isLive) {
            menuItems.push({
              key: 'enter',
              icon: 'account-arrow-right-outline',
              label: t(hideEnter ? '显示进场' : '屏蔽进场'),
              muted: hideEnter,
              onPress: () => {
                usePlayerStore.getState().toggleEnter();
                setMoreVisible(false);
              },
            });
            menuItems.push({
              key: 'effects',
              icon: 'creation',
              label: t(hideEffects ? '显示特效' : '屏蔽特效'),
              muted: hideEffects,
              onPress: () => {
                if (!hideEffects) clearGiftEffectQueue();
                usePlayerStore.getState().toggleEffects();
                setMoreVisible(false);
              },
            });
            menuItems.push({
              key: 'pk-scores',
              icon: 'trophy-outline',
              label: t('PK贡献值'),
              active: showPkScores,
              onPress: () => {
                usePlayerStore.getState().togglePkScores();
                setMoreVisible(false);
                if (!showPkScores) showToast(t('已开启，收到连麦或 PK 分数后显示'));
              },
            });
          }
          if (pocket && Platform.OS === 'android') {
            menuItems.push({
              key: 'cast',
              icon: 'cast',
              label: t('投屏'),
              onPress: () => {
                setMoreVisible(false);
                Linking.sendIntent('android.settings.CAST_SETTINGS')
                  .catch(() => Linking.sendIntent('android.settings.WIFI_DISPLAY_SETTINGS'))
                  .catch(() => showToast(t('当前设备无法打开系统投屏')));
              },
            });
          }
          if (pocket && isLive) {
            menuItems.push({
              key: 'play-toggle',
              icon: playing ? 'pause' : 'play',
              label: t(playing ? '暂停' : '播放'),
              onPress: () => {
                setMoreVisible(false);
                togglePlay();
              },
            });
          }
          if (
            pocket &&
            (!inline || fullscreen) &&
            (Boolean(dualPane && onTogglePaneFullscreen) || Platform.OS !== 'ios')
          ) {
            menuItems.push({
              key: 'fullscreen',
              icon: isFullscreenActive ? 'fullscreen-exit' : 'fullscreen',
              label: fullscreenBtnLabel,
              active: isFullscreenActive,
              onPress: () => {
                setMoreVisible(false);
                handleFullscreenPress();
              },
            });
          }
          if (!source.audioOnly && source.kind !== 'audio') {
            menuItems.push({
              key: 'video-fill',
              icon: videoFillMode === 'cover' ? 'fit-to-screen-outline' : 'overscan',
              label: videoFillMode === 'cover' ? t('保持原比例') : t('铺满'),
              active: videoFillMode === 'cover',
              onPress: () => {
                usePlayerStore.getState().toggleVideoFillMode();
                setMoreVisible(false);
                showControls();
              },
            });
          }
          if (pocket && isLive) {
            menuItems.push({
              key: 'clean',
              icon: 'eye-off-outline',
              label: t('清屏播放'),
              onPress: () => {
                setMoreVisible(false);
                clearGiftEffectQueue();
                usePlayerStore.getState().setCleanScreen(true);
              },
            });
          }
          if (pocket && features.rate && !isLive && !useWebKernel) {
            menuItems.push({
              key: 'rate',
              icon: 'speedometer',
              label: `${t('播放速度')} ${rate}x`,
              active: rate !== 1,
              onPress: () => {
                setMoreVisible(false);
                setRateSheetVisible(true);
              },
            });
          }
          menuItems.push({
            key: 'rotate',
            icon: 'sync',
            label: rotateDeg ? t('旋转 {deg}°', { deg: rotateDeg }) : t('旋转'),
            active: rotateDeg !== 0,
            onPress: () => {
              const st = usePlayerStore.getState();
              st.setRotateDeg((st.rotateDeg + 90) % 360);
              setMoreVisible(false);
              showControls();
            },
          });
          menuItems.push({
            key: 'mirror',
            icon: 'flip-horizontal',
            label:
              mirrorMode === 'none'
                ? t('镜像')
                : mirrorMode === 'horizontal'
                  ? t('水平镜像')
                  : t('垂直镜像'),
            active: mirrorMode !== 'none',
            onPress: () => {
              const st = usePlayerStore.getState();
              const next =
                st.mirrorMode === 'none'
                  ? 'horizontal'
                  : st.mirrorMode === 'horizontal'
                    ? 'vertical'
                    : 'none';
              st.setMirrorMode(next);
              setMoreVisible(false);
              showControls();
            },
          });
          if (!isLive && replayItems && replayItems.length > 0) {
            menuItems.push({
              key: 'danmaku-search',
              icon: 'magnify',
              label: t('搜弹幕空降'),
              onPress: () => {
                setMoreVisible(false);
                setDanmakuSearchVisible(true);
              },
            });
          }
          if (!isLive && duration > 0 && !useWebKernel) {
            menuItems.push({
              key: 'ab-loop',
              icon: 'repeat',
              label:
                abLoopStart == null
                  ? t('设 A-B 循环')
                  : abLoopEnd == null
                    ? t('设置 B 点')
                    : t('取消 A-B 循环'),
              active: abLoopStart != null,
              onPress: () => {
                setMoreVisible(false);
                handleToggleAbLoop();
              },
            });
          }
          if (canClip) {
            menuItems.push({
              key: 'replay-clip',
              icon: 'content-cut',
              label: t('裁剪片段'),
              onPress: () => {
                setMoreVisible(false);
                setClipPreset(null);
                setClipOpen(true);
              },
            });
          }
          if (canSystemPip) {
            menuItems.push({
              key: 'system-pip',
              icon: 'picture-in-picture-top-right-outline',
              label: t('系统画中画'),
              onPress: () => {
                setMoreVisible(false);
                const ok = enterPipMode();
                if (!ok) {
                  showToast(t('当前系统或容器不支持跨应用小窗，可使用分屏或应用内小窗'));
                }
              },
            });
          }
          for (const action of moreActions) {
            menuItems.push({
              key: action.key,
              icon: action.icon,
              label: action.label,
              active: action.active,
              onPress: () => {
                setMoreVisible(false);
                action.onPress();
              },
            });
          }
          if (canCleanSnapshot) {
            menuItems.push({
              key: 'clean-snapshot',
              icon: 'camera-outline',
              label: t('纯净截图'),
              onPress: () => {
                setMoreVisible(false);
                setTimeout(runCleanSnapshot, 120);
              },
            });
          }
          if (features.kernelSwitch && (!isRtmpUrl(source.url) || useWebKernel)) {
            menuItems.push({
              key: 'kernel',
              icon: 'monitor',
              label: useWebKernel ? t('切回原生播放器') : t('切换网页播放器'),
              active: useWebKernel,
              onPress: () => {
                const s = usePlayerStore.getState();
                s.setUseWebKernel(!s.useWebKernel);
                s.clearError();
                setMoreVisible(false);
              },
            });
          }

          if (Platform.OS === 'ios') {
            return (
              <IosLiquidSheet visible onClose={() => setMoreVisible(false)}>
                <View style={styles.iosSheetHeader}>
                  <Text style={[styles.iosSheetTitle, { color: moreTextColor }]}>
                    {t('播放器功能')}
                  </Text>
                  <LiquidGlassCloseButton
                    onPress={() => setMoreVisible(false)}
                    iconColor={moreTextColor}
                  />
                </View>
                <View style={styles.iosMoreGrid}>
                  {menuItems.map((item) => {
                    const tintActive = Boolean(item.active);
                    const iconCol = tintActive
                      ? palette.onTint
                      : item.muted
                        ? moreMutedColor
                        : moreTextColor;
                    return (
                      <Pressable
                        key={item.key}
                        style={[
                          styles.iosMoreCell,
                          styles.iosMorePill,
                          { backgroundColor: tintActive ? palette.tint : palette.fill2 },
                        ]}
                        onPress={item.onPress}
                        accessibilityRole="button"
                        accessibilityLabel={item.label}
                      >
                        <MaterialCommunityIcons name={item.icon as any} size={20} color={iconCol} />
                        <Text
                          numberOfLines={1}
                          style={[styles.iosMorePillText, { color: iconCol }]}
                        >
                          {item.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </IosLiquidSheet>
            );
          }

          return (
            <View style={styles.inlineSheetRoot} pointerEvents="auto">
              <View style={styles.modalShade}>
                <Pressable style={StyleSheet.absoluteFill} onPress={() => setMoreVisible(false)} />
                <View
                  style={[
                    styles.morePanel,
                    {
                      backgroundColor: pocket ? '#181923' : palette.surface,
                      paddingLeft: Math.max(14, duoStageInsets.left + 12),
                      paddingRight: Math.max(14, duoStageInsets.right + 12),
                      paddingBottom: Math.max(insets.bottom + 12, 24),
                    },
                  ]}
                >
                  {!pocket && (
                    <View style={styles.moreHeader}>
                      <Text style={[styles.moreTitle, { color: palette.label }]}>
                        {t('播放器功能')}
                      </Text>
                      <TouchableOpacity
                        onPress={() => setMoreVisible(false)}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <MaterialCommunityIcons
                          name="close"
                          size={20}
                          color={palette.labelSecondary}
                        />
                      </TouchableOpacity>
                    </View>
                  )}
                  <ScrollView style={{ maxHeight: screenH * 0.6 }}>
                    <View style={styles.moreGrid}>
                      {menuItems.map((item) => (
                        <TouchableOpacity
                          key={item.key}
                          style={styles.moreItem}
                          onPress={item.onPress}
                        >
                          <MaterialCommunityIcons
                            name={item.icon as any}
                            size={pocket ? 28 : 22}
                            color={
                              item.active
                                ? palette.tint
                                : item.muted
                                  ? '#9294a0'
                                  : pocket
                                    ? '#fff'
                                    : palette.labelSecondary
                            }
                          />
                          <Text
                            style={[
                              styles.moreLabel,
                              pocket ? styles.pocketMoreLabel : { color: palette.labelSecondary },
                              item.active ? { color: palette.tint } : null,
                            ]}
                          >
                            {item.label}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </ScrollView>
                </View>
              </View>
            </View>
          );
        })()
      ) : null}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.shutterFlash,
          {
            opacity: shutterAnim,
          },
        ]}
      />
      {snapshotPreview && !cardMode ? (
        Platform.OS === 'ios' ? (
          <View
            style={[
              styles.snapToastOuter,
              {
                left: Math.max(14, duoStageInsets.left + 8),
                bottom: dockBottomPad + 56,
              },
            ]}
          >
            <LiquidGlassView
              variant="regular"
              interactive
              borderRadius={16}
              style={styles.snapToastGlass}
            >
              <Image
                source={{ uri: snapshotPreview.fileUri }}
                style={styles.snapToastThumb}
                resizeMode="cover"
              />
              <View style={styles.snapToastMeta}>
                <Text style={[styles.snapToastTitle, { color: adaptiveFg }]} numberOfLines={1}>
                  {t('已存纯净截图')}
                </Text>
                <Text
                  style={[styles.snapToastDim, { color: adaptiveFg, opacity: 0.7 }]}
                  numberOfLines={1}
                >
                  {snapshotPreview.width}×{snapshotPreview.height}
                </Text>
              </View>
              <TouchableOpacity
                style={styles.snapShareBtn}
                activeOpacity={0.85}
                onPress={() => {
                  const uri = snapshotPreview.fileUri;
                  setSnapshotPreview(null);
                  void Sharing.shareAsync(uri, { mimeType: 'image/png' }).catch(() => {});
                }}
              >
                <MaterialCommunityIcons name="share-variant-outline" size={14} color={ON_TINT} />
                <Text style={styles.snapShareText}>{t('分享')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setSnapshotPreview(null)}
                hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
              >
                <MaterialCommunityIcons
                  name="close"
                  size={16}
                  color={adaptiveFg}
                  style={{ opacity: 0.76 }}
                />
              </TouchableOpacity>
            </LiquidGlassView>
          </View>
        ) : (
          <View
            style={[
              styles.snapToastCard,
              {
                left: Math.max(14, duoStageInsets.left + 8),
                bottom: Math.max(insets.bottom, Math.round(12 * dockScale)) + 64,
              },
            ]}
          >
            <Image
              source={{ uri: snapshotPreview.fileUri }}
              style={styles.snapToastThumb}
              resizeMode="cover"
            />
            <View style={styles.snapToastMeta}>
              <Text style={styles.snapToastTitle} numberOfLines={1}>
                {t('已存纯净截图')}
              </Text>
              <Text style={styles.snapToastDim} numberOfLines={1}>
                {snapshotPreview.width}×{snapshotPreview.height}
              </Text>
            </View>
            <TouchableOpacity
              style={styles.snapShareBtn}
              activeOpacity={0.85}
              onPress={() => {
                const uri = snapshotPreview.fileUri;
                setSnapshotPreview(null);
                void Sharing.shareAsync(uri, { mimeType: 'image/png' }).catch(() => {});
              }}
            >
              <MaterialCommunityIcons name="share-variant-outline" size={14} color={ON_TINT} />
              <Text style={styles.snapShareText}>{t('分享')}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setSnapshotPreview(null)}
              hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
            >
              <MaterialCommunityIcons name="close" size={16} color="rgba(255,255,255,0.72)" />
            </TouchableOpacity>
          </View>
        )
      ) : null}
      {canClip ? (
        <ReplayClipStudio
          key={`clip:${openToken}`}
          visible={clipOpen}
          onClose={() => {
            setClipOpen(false);
            setClipPreset(null);
          }}
          source={source}
          name={meta?.title || 'clip'}
          presetRange={clipPreset}
        />
      ) : null}
      {danmakuSearchVisible ? (
        Platform.OS === 'ios' ? (
          (() => {
            const dmIsDark = palette.name === 'dark';
            const dmInk = dmIsDark ? '#F5F6FA' : '#141722';
            const dmSubInk = dmIsDark ? 'rgba(245,246,250,0.74)' : 'rgba(20,23,34,0.68)';
            const dmAccent = dmIsDark ? '#FF8FAB' : '#C81E56';
            const dmCardBg = dmIsDark ? 'rgba(32,35,46,0.88)' : 'rgba(255,255,255,0.92)';
            const dmCardBorder = dmIsDark ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.08)';
            const dmPeakBg = dmIsDark ? 'rgba(255,111,145,0.22)' : 'rgba(255,255,255,0.94)';
            const dmPeakBorder = dmIsDark ? 'rgba(255,143,171,0.42)' : 'rgba(200,30,86,0.28)';
            const dmTimePillBg = dmIsDark ? 'rgba(255,111,145,0.20)' : 'rgba(200,30,86,0.11)';
            return (
          <IosLiquidSheet
            visible
            onClose={() => setDanmakuSearchVisible(false)}
            maxHeightRatio={0.74}
            scrollable={false}
            tintColor={dmIsDark ? 'rgba(20,22,30,0.58)' : 'rgba(255,255,255,0.68)'}
          >
            <View style={styles.danmakuSearchIosInner}>
              <View style={[styles.iosSheetHeader, styles.danmakuSearchHeaderIos]}>
                <Text style={[styles.moreTitleIos, { color: dmInk }]}>
                  {t('搜弹幕空降')}
                </Text>
                <LiquidGlassCloseButton onPress={() => setDanmakuSearchVisible(false)} />
              </View>
              {heatmapPeaks.length > 0 ? (
                <View style={styles.peakSectionIos}>
                  <Text style={[styles.peakSectionLabel, { color: dmSubInk }]}>
                    {t('高能段落')}
                  </Text>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    style={styles.peakScrollIos}
                    contentContainerStyle={styles.peakChipRowIos}
                  >
                    {heatmapPeaks.map((peak) => (
                      <TouchableOpacity
                        key={peak.bucketIndex}
                        style={[
                          styles.peakChipIos,
                          styles.peakChipIosTap,
                          {
                            backgroundColor: dmPeakBg,
                            borderWidth: StyleSheet.hairlineWidth,
                            borderColor: dmPeakBorder,
                          },
                        ]}
                        activeOpacity={0.78}
                        onPress={() => {
                          setDanmakuSearchVisible(false);
                          usePlayerStore.getState().setSeekTarget(peak.startSec);
                          showToast(t('已空降至 {time}', { time: formatPlayTime(peak.startSec) }));
                        }}
                      >
                        <Text style={[styles.peakChipText, { color: dmAccent }]}>
                          {formatPlayTime(peak.startSec)} · {t('{count}条', { count: peak.count })}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                </View>
              ) : null}
              <View
                style={[
                  styles.danmakuSearchBoxIos,
                  {
                    backgroundColor: dmCardBg,
                    borderWidth: StyleSheet.hairlineWidth,
                    borderColor: dmCardBorder,
                  },
                ]}
              >
                <MaterialCommunityIcons
                  name="magnify"
                  size={18}
                  color={dmSubInk}
                />
                <TextInput
                  style={[styles.danmakuSearchInput, { color: dmInk }]}
                  placeholder={t('搜索弹幕关键词或昵称…')}
                  placeholderTextColor={dmSubInk}
                  value={danmakuQuery}
                  onChangeText={setDanmakuQuery}
                  returnKeyType="search"
                />
                {danmakuQuery ? (
                  <TouchableOpacity onPress={() => setDanmakuQuery('')}>
                    <MaterialCommunityIcons
                      name="close-circle"
                      size={17}
                      color={dmSubInk}
                    />
                  </TouchableOpacity>
                ) : null}
              </View>
              <FlatList
                data={danmakuSearchResults}
                keyExtractor={(item, idx) => `${idx}-${item.time}-${item.userId || item.nick || ''}`}
                style={[styles.danmakuSearchListWrapIos, { maxHeight: Math.round(screenH * 0.42) }]}
                contentContainerStyle={styles.danmakuSearchListIos}
                keyboardShouldPersistTaps="handled"
                ListEmptyComponent={
                  <Text style={[styles.danmakuEmpty, { color: dmSubInk }]}>
                    {t('未找到匹配弹幕')}
                  </Text>
                }
                renderItem={({ item }) => (
                  <TouchableOpacity
                    style={[
                      styles.danmakuRowIosTap,
                      {
                        backgroundColor: dmCardBg,
                        borderWidth: StyleSheet.hairlineWidth,
                        borderColor: dmCardBorder,
                      },
                    ]}
                    activeOpacity={0.78}
                    onPress={() => {
                      setDanmakuSearchVisible(false);
                      usePlayerStore.getState().setSeekTarget(item.time);
                      showToast(t('已空降至 {time}', { time: formatPlayTime(item.time) }));
                    }}
                  >
                    <View
                      style={[
                        styles.danmakuTimeBadgeIos,
                        { backgroundColor: dmTimePillBg },
                      ]}
                    >
                      <Text style={[styles.danmakuRowTime, { color: dmAccent }]}>
                        {formatPlayTime(item.time)}
                      </Text>
                    </View>
                    <Text
                      style={[styles.danmakuRowText, { color: dmInk }]}
                      numberOfLines={2}
                    >
                      {item.nick ? `${item.nick}: ` : ''}
                      {item.text}
                    </Text>
                  </TouchableOpacity>
                )}
              />
            </View>
          </IosLiquidSheet>
            );
          })()
        ) : (
          <Modal
            visible
            transparent
            animationType="slide"
            statusBarTranslucent
            navigationBarTranslucent
            supportedOrientations={['portrait', 'landscape', 'landscape-left', 'landscape-right']}
            onRequestClose={() => setDanmakuSearchVisible(false)}
          >
            <View style={styles.modalShade}>
              <Pressable
                style={StyleSheet.absoluteFill}
                onPress={() => setDanmakuSearchVisible(false)}
              />
              <View
                style={[
                  styles.danmakuSearchPanel,
                  {
                    backgroundColor: pocket ? '#181923' : palette.surface,
                    paddingLeft: duoStageInsets.left,
                    paddingRight: duoStageInsets.right,
                    paddingBottom: Math.max(insets.bottom, 20),
                  },
                ]}
              >
                <View style={styles.moreHeader}>
                  <Text style={[styles.moreTitle, { color: pocket ? '#fff' : palette.label }]}>
                    {t('搜弹幕空降')}
                  </Text>
                  <TouchableOpacity
                    onPress={() => setDanmakuSearchVisible(false)}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <MaterialCommunityIcons
                      name="close"
                      size={20}
                      color={pocket ? 'rgba(255,255,255,0.72)' : palette.labelSecondary}
                    />
                  </TouchableOpacity>
                </View>
                {heatmapPeaks.length > 0 ? (
                  <View style={styles.peakSection}>
                    <Text
                      style={[
                        styles.peakSectionLabel,
                        { color: pocket ? 'rgba(255,255,255,0.68)' : palette.labelSecondary },
                      ]}
                    >
                      {t('高能段落')}
                    </Text>
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.peakChipRow}
                    >
                      {heatmapPeaks.map((peak) => (
                        <TouchableOpacity
                          key={peak.bucketIndex}
                          style={[
                            styles.peakChip,
                            {
                              backgroundColor: pocket ? 'rgba(255,111,145,0.18)' : palette.tintSoft,
                              borderColor: TINT,
                            },
                          ]}
                          activeOpacity={0.78}
                          onPress={() => {
                            setDanmakuSearchVisible(false);
                            usePlayerStore.getState().setSeekTarget(peak.startSec);
                            showToast(t('已空降至 {time}', { time: formatPlayTime(peak.startSec) }));
                          }}
                        >
                          <Text style={styles.peakChipText}>
                            {formatPlayTime(peak.startSec)} · {t('{count}条', { count: peak.count })}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </ScrollView>
                  </View>
                ) : null}
                <View
                  style={[
                    styles.danmakuSearchBox,
                    { backgroundColor: pocket ? 'rgba(255,255,255,0.08)' : palette.fill2 },
                  ]}
                >
                  <MaterialCommunityIcons
                    name="magnify"
                    size={18}
                    color={pocket ? 'rgba(255,255,255,0.55)' : palette.labelTertiary}
                  />
                  <TextInput
                    style={[styles.danmakuSearchInput, { color: pocket ? '#fff' : palette.label }]}
                    placeholder={t('搜索弹幕关键词或昵称…')}
                    placeholderTextColor={pocket ? 'rgba(255,255,255,0.45)' : palette.labelTertiary}
                    value={danmakuQuery}
                    onChangeText={setDanmakuQuery}
                    returnKeyType="search"
                  />
                  {danmakuQuery ? (
                    <TouchableOpacity onPress={() => setDanmakuQuery('')}>
                      <MaterialCommunityIcons
                        name="close-circle"
                        size={16}
                        color={pocket ? 'rgba(255,255,255,0.55)' : palette.labelTertiary}
                      />
                    </TouchableOpacity>
                  ) : null}
                </View>
                <FlatList
                  data={danmakuSearchResults}
                  keyExtractor={(item, idx) => `${idx}-${item.time}-${item.userId || item.nick || ''}`}
                  style={{ maxHeight: Math.round(screenH * 0.42) }}
                  keyboardShouldPersistTaps="handled"
                  ListEmptyComponent={
                    <Text
                      style={[
                        styles.danmakuEmpty,
                        { color: pocket ? 'rgba(255,255,255,0.5)' : palette.labelTertiary },
                      ]}
                    >
                      {t('未找到匹配弹幕')}
                    </Text>
                  }
                  renderItem={({ item }) => (
                    <TouchableOpacity
                      style={[
                        styles.danmakuRow,
                        { borderBottomColor: pocket ? 'rgba(255,255,255,0.08)' : palette.innerStroke },
                      ]}
                      activeOpacity={0.75}
                      onPress={() => {
                        setDanmakuSearchVisible(false);
                        usePlayerStore.getState().setSeekTarget(item.time);
                        showToast(t('已空降至 {time}', { time: formatPlayTime(item.time) }));
                      }}
                    >
                      <Text style={styles.danmakuRowTime}>{formatPlayTime(item.time)}</Text>
                      <Text
                        style={[styles.danmakuRowText, { color: pocket ? '#fff' : palette.label }]}
                        numberOfLines={2}
                      >
                        {item.nick ? `${item.nick}: ` : ''}
                        {item.text}
                      </Text>
                    </TouchableOpacity>
                  )}
                />
              </View>
            </View>
          </Modal>
        )
      ) : null}
    </>
  );
}

function LoadingHint() {
  const { t } = useI18n();
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 15000);
    return () => clearTimeout(timer);
  }, []);
  return (
    <View style={styles.loadingWrap} pointerEvents="none">
      <ActivityIndicator size="large" color="#fff" />
      <Text style={styles.loadingText}>
        {slow ? t('加载时间较长，若仍未出画面请点「重试」或切换网页播放器') : t('加载中…')}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pocketTop: {
    position: 'absolute',
    left: 10,
    right: 10,
    zIndex: 35,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  pocketTopCompact: {
    gap: 6,
  },
  pocketIdentityWrap: {
    maxWidth: '48%',
    minWidth: 0,
    flexShrink: 1,
  },
  pocketIdentityWrapCompact: {
    maxWidth: '58%',
    minWidth: 108,
  },
  pocketIdentity: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 22,
    borderCurve: 'continuous',
    paddingLeft: 4,
    paddingRight: 12,
    backgroundColor: 'rgba(20,20,24,0.42)',
  },
  pocketIdentityCompact: {
    paddingLeft: 4,
    paddingRight: 10,
  },
  pocketAnnounceWrap: { flexShrink: 0 },
  pocketAnnounceCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pocketAnnouncePill: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 13,
    borderRadius: 22,
    borderCurve: 'continuous',
    backgroundColor: 'rgba(20,20,24,0.42)',
  },
  pocketAnnouncePillCompact: {
    gap: 4,
    paddingHorizontal: 10,
  },
  pocketAnnounceText: {
    color: '#fff',
    fontSize: 13,
    fontFamily: fontFamily.system,
    fontWeight: '700',
  },
  pocketAnnounceTextCompact: {
    fontSize: 12.5,
  },
  pocketAvatar: {
    flexShrink: 0,
    width: 36,
    height: 36,
    borderRadius: 18,
    borderCurve: 'continuous',
    marginRight: 6,
  },
  pocketAvatarCompact: {
    width: 34,
    height: 34,
    borderRadius: 17,
    marginRight: 5,
  },
  pocketAvatarFallback: {
    flexShrink: 0,
    width: 36,
    height: 36,
    borderRadius: 18,
    borderCurve: 'continuous',
    marginRight: 6,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
  pocketName: {
    color: '#fff',
    fontSize: 14,
    fontFamily: fontFamily.system,
    fontWeight: '700',
    flexShrink: 1,
  },
  pocketNameCompact: {
    fontSize: 13,
  },
  pocketAudienceRankPill: {
    flexShrink: 0,
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 11,
    paddingRight: 6,
    borderRadius: 22,
    borderCurve: 'continuous',
    backgroundColor: 'rgba(20,20,24,0.42)',
  },
  pocketAudienceRankPillCompact: {
    paddingLeft: 9,
    paddingRight: 5,
  },
  pocketAudienceInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 0,
  },
  pocketRankAvatarsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 0,
  },
  pocketAudienceText: {
    color: '#fff',
    fontSize: 13,
    fontFamily: fontFamily.system,
    fontWeight: '700',
    flexShrink: 0,
  },
  pocketAudienceTextCompact: {
    fontSize: 12.5,
  },
  pocketRankWrap: { flexShrink: 0 },
  pocketRankAvatar: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderCurve: 'continuous',
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.8)',
  },
  pocketRankAvatarCompact: {
    width: 26,
    height: 26,
    borderRadius: 13,
  },
  pocketRankAvatarFallback: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(20,20,24,0.5)',
  },
  pocketRankFallback: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(20,20,24,0.42)',
  },
  pocketCircle: {
    flexShrink: 0,
    width: 44,
    height: 44,
    borderRadius: 22,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(20,20,24,0.45)',
  },
  pocketClose: { width: 44, height: 44, borderRadius: 22, borderCurve: 'continuous' },
  titleGlassPill: {
    height: 44,
    minWidth: 72,
    maxWidth: '68%',
    paddingHorizontal: 18,
    borderRadius: 22,
    borderCurve: 'continuous',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 1,
  },
  titleTextIos: {
    fontSize: 15,
    fontFamily: fontFamily.system,
    fontWeight: '700',
    letterSpacing: 0.3,
    includeFontPadding: false,
  },
  inlineSheetRoot: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 90,
  },
  dlPctBadge: {
    position: 'absolute',
    top: -3,
    right: -4,
    minWidth: 24,
    paddingHorizontal: 3,
    paddingVertical: 1,
    borderRadius: 8,
    borderCurve: 'continuous',
    backgroundColor: TINT,
    alignItems: 'center',
  },
  dlPctText: {
    color: ON_TINT,
    fontSize: 10,
    fontFamily: fontFamily.system,
    fontWeight: '700',
    includeFontPadding: false,
  },
  pocketBottomRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  pocketInputWrap: { flex: 1, minWidth: 0 },
  pocketComments: {
    position: 'absolute',
    left: 12,
    right: 12,
    zIndex: 25,
    alignItems: 'flex-start',
    gap: 5,
  },
  pocketCommentsDeck: {
    flex: 1,
    width: '100%',
  },
  pocketHistoryList: { height: 160, width: '100%' },
  pocketHistoryListDeck: { flex: 1, width: '100%' },
  pocketScrollBottom: {
    position: 'absolute',
    right: 0,
    bottom: 4,
    width: 34,
    height: 34,
    borderRadius: 17,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(30,30,36,0.78)',
    elevation: 4,
  },
  pocketScrollBottomIos: {
    position: 'absolute',
    right: 0,
    bottom: 4,
  },
  pocketScrollBottomInner: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pocketHistoryContent: {
    gap: 5,
  },
  pocketGlassHost: {
    backgroundColor: 'transparent',
    overflow: 'hidden',
  },
  pocketComment: {
    alignSelf: 'flex-start',
    maxWidth: '100%',
    minHeight: 32,
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 18,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.16)',
    backgroundColor: 'rgba(10,11,16,0.64)',
  },
  pocketCommentIos: {
    backgroundColor: 'rgba(16,18,24,0.56)',
  },
  pocketCommentTextIos: {
    fontWeight: '600',
  },
  pocketCommentHighlight: {
    backgroundColor: 'rgba(103,73,187,0.74)',
    borderColor: 'rgba(255,255,255,0.24)',
  },
  pocketCommentAvatar: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderCurve: 'continuous',
    marginRight: 4,
  },
  pocketCommentAvatarFallback: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderCurve: 'continuous',
    marginRight: 4,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.18)',
  },
  pocketCommentLevel: {
    minHeight: 16,
    paddingHorizontal: 4,
    borderRadius: 8,
    borderCurve: 'continuous',
    marginRight: 4,
    marginTop: 2,
    justifyContent: 'center',
    backgroundColor: 'rgba(205,151,81,0.85)',
  },
  pocketCommentLevelText: {
    color: '#fff',
    fontSize: 9,
    fontFamily: fontFamily.system,
    fontWeight: '700',
    includeFontPadding: false,
  },
  pocketCommentText: {
    color: '#fff',
    fontSize: 14,
    fontFamily: fontFamily.system,
    flexShrink: 1,
    flexWrap: 'wrap',
  },
  pocketMoreLabel: { color: '#fff', fontSize: 12, marginTop: 8 },
  topWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 30,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingBottom: 24,
    paddingHorizontal: 8,
  },
  topBtnIos: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(20,20,24,0.34)',
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 5,
    shadowOffset: { width: 0, height: 1 },
  },
  titleWrap: {
    flex: 1,
    marginHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    minWidth: 0,
  },
  titleText: {
    color: '#fff',
    fontSize: 14,
    fontFamily: fontFamily.system,
    fontWeight: '600',
    flexShrink: 1,
    textShadowColor: 'rgba(0,0,0,0.5)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
  bottomShade: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 200,
  },
  dockWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 31,
    paddingHorizontal: 16,
    paddingBottom: 16,
  },
  dockBarrageRow: { marginBottom: 10 },
  progressRow: { flexDirection: 'row', alignItems: 'center' },
  timeText: {
    color: 'rgba(255,255,255,0.92)',
    fontSize: 11,
    fontFamily: fontFamily.system,
    fontVariant: ['tabular-nums'],
    marginHorizontal: 8,
    minWidth: 34,
    textAlign: 'center',
  },

  progressTouch: {
    flex: 1,
    height: 44,
    justifyContent: 'center',
  },
  progressTrackBg: {
    height: 3,
    borderRadius: 2,
    borderCurve: 'continuous',
    backgroundColor: 'rgba(255,255,255,0.26)',
  },
  progressFill: { height: 3, borderRadius: 2, borderCurve: 'continuous', backgroundColor: '#fff' },
  progressThumb: {
    position: 'absolute',
    top: 16.5,
    width: 11,
    height: 11,
    borderRadius: 6,
    borderCurve: 'continuous',
    marginLeft: -5.5,
    backgroundColor: '#fff',
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
  },
  ctrlRow: { flexDirection: 'row', alignItems: 'center', marginTop: 0 },
  playBtn: {
    width: 46,
    height: 46,
    borderRadius: 23,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.94)',
    shadowColor: '#000',
    shadowOpacity: 0.22,
    shadowRadius: 7,
    shadowOffset: { width: 0, height: 2 },
  },
  ctrlHintText: {
    color: 'rgba(255,255,255,0.6)',
    fontSize: 11,
    fontFamily: fontFamily.system,
    marginLeft: 8,
    flexShrink: 1,
  },
  ctrlBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctrlBtnCompact: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderCurve: 'continuous',
  },
  rateText: {
    color: '#fff',
    fontSize: 12,
    fontFamily: fontFamily.system,
    fontWeight: '700',
    textShadowColor: 'rgba(0,0,0,0.5)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  centerPlayWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    zIndex: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerPlayBtn: {
    width: 68,
    height: 68,
    borderRadius: 34,
    borderCurve: 'continuous',
    backgroundColor: 'rgba(255,255,255,0.92)',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 6,
  },
  centerPlayBtnSm: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderCurve: 'continuous',
    elevation: 0,
  },
  seekFlashWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: '38%',
    zIndex: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  speedBoostWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 56,
    zIndex: 25,
    alignItems: 'center',
    justifyContent: 'center',
  },
  speedBoostPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    borderCurve: 'continuous',
    backgroundColor: 'rgba(18,18,24,0.78)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.22)',
  },
  speedBoostText: {
    color: '#fff',
    fontSize: 12,
    fontFamily: fontFamily.system,
    fontWeight: '700',
  },
  seekFlashText: {
    color: '#fff',
    fontSize: 15,
    fontFamily: fontFamily.system,
    fontWeight: '800',
    textShadowColor: 'rgba(0,0,0,0.5)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
  loadingWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    zIndex: 20,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  loadingText: { color: '#fff', fontSize: 12, fontFamily: fontFamily.system, opacity: 0.85 },
  rateMask: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  rateSheet: {
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    borderCurve: 'continuous',
    paddingBottom: 30,
    paddingTop: 14,
    paddingHorizontal: 16,
  },
  rateSheetTitle: {
    fontSize: 12,
    fontFamily: fontFamily.system,
    textAlign: 'center',
    marginBottom: 10,
  },
  rateGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  rateChip: {
    width: '30%',
    paddingVertical: 10,
    borderRadius: 12,
    borderCurve: 'continuous',
    borderWidth: 1,
    alignItems: 'center',
  },
  rateChipText: { fontSize: 14, fontFamily: fontFamily.system, fontWeight: '700' },
  errorWrap: {
    position: 'absolute',
    left: 24,
    right: 24,
    top: '32%',
    maxWidth: 340,
    alignSelf: 'center',
    zIndex: 40,
    alignItems: 'center',
    backgroundColor: 'rgba(20,21,28,0.88)',
    borderColor: 'rgba(255,255,255,0.14)',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 20,
    borderCurve: 'continuous',
    padding: 18,
  },
  errorWrapIosHost: {
    position: 'absolute',
    left: 24,
    right: 24,
    top: '30%',
    maxWidth: 340,
    alignSelf: 'center',
    zIndex: 40,
    borderRadius: 26,
    borderCurve: 'continuous',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.34,
    shadowRadius: 24,
  },
  errorWrapIosGlass: {
    width: '100%',
    overflow: 'visible',
  },
  errorWrapIosInner: {
    padding: 20,
    alignItems: 'center',
  },
  errorIconBadge: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  errorTitle: {
    color: '#FFFFFF',
    fontSize: 15,
    fontFamily: fontFamily.system,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: 4,
  },
  errorText: {
    color: 'rgba(255,255,255,0.78)',
    fontSize: 12.5,
    fontFamily: fontFamily.system,
    textAlign: 'center',
    lineHeight: 18,
  },
  errorActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 14,
  },
  errorBtn: {
    minHeight: 38,
    paddingHorizontal: 18,
    paddingVertical: 8,
    borderRadius: 19,
    borderCurve: 'continuous',
    backgroundColor: TINT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorBtnText: {
    color: ON_TINT,
    fontSize: 13,
    fontFamily: fontFamily.system,
    fontWeight: '700',
  },
  errorAltBtn: {
    minHeight: 38,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 19,
    borderCurve: 'continuous',
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderColor: 'rgba(255,255,255,0.22)',
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorAltBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontFamily: fontFamily.system,
    fontWeight: '600',
  },
  modalShade: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  morePanel: {
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    borderCurve: 'continuous',
    paddingBottom: 28,
    paddingTop: 14,
  },
  moreHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingBottom: 10,
  },
  moreTitle: { fontSize: 16, fontFamily: fontFamily.system, fontWeight: '700' },
  moreGrid: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 12 },
  moreItem: { width: '25%', alignItems: 'center', paddingVertical: 12 },
  moreLabel: { fontSize: 11, marginTop: 5, textAlign: 'center' },
  centerPlayGlass: {
    width: 68,
    height: 68,
    borderRadius: 34,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  centerPlayGlassSm: { width: 40, height: 40, borderRadius: 20 },
  seekFlashGlass: {
    height: 40,
    paddingHorizontal: 16,
    borderRadius: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    overflow: 'visible',
  },
  iosProgressGlass: {
    height: 44,
    borderRadius: 22,
    paddingHorizontal: 12,
    overflow: 'visible',
  },
  iosTimeText: {
    fontSize: 13,
    fontFamily: fontFamily.system,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    marginHorizontal: 6,
    minWidth: 38,
    textAlign: 'center',
    includeFontPadding: false,
  },
  iosRateInlineDivider: {
    width: StyleSheet.hairlineWidth,
    height: 16,
    marginLeft: 4,
    marginRight: 2,
  },
  iosRateInlineBtn: {
    height: 36,
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iosRateInlineText: {
    fontSize: 13,
    fontFamily: fontFamily.system,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    includeFontPadding: false,
  },
  iosReplayBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 8,
  },
  iosVodSingleBarRow: {
    marginBottom: 0,
  },
  pocketActionsAboveProgress: {
    marginBottom: 8,
  },
  pocketMetaInlineSlot: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
  },
  pocketMetaAboveRow: {
    marginBottom: 8,
  },
  danmakuSearchIosInner: {
    overflow: 'visible',
  },
  danmakuSearchHeaderIos: {
    marginBottom: 12,
  },
  peakSectionIos: {
    marginBottom: 8,
    overflow: 'visible',
  },
  peakScrollIos: {
    marginHorizontal: -20,
    marginVertical: -6,
  },
  peakChipRowIos: {
    gap: 10,
    paddingHorizontal: 20,
    paddingVertical: 10,
  },
  moreTitleIos: {
    fontSize: 21,
    fontFamily: fontFamily.system,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  peakChipIos: {
    height: 34,
    borderRadius: 17,
    borderCurve: 'continuous',
  },
  peakChipIosTap: {
    height: 34,
    paddingHorizontal: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  danmakuSearchBoxIos: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 40,
    borderRadius: 18,
    borderCurve: 'continuous',
    paddingHorizontal: 14,
    marginBottom: 10,
  },
  danmakuSearchListWrapIos: {
    marginHorizontal: -10,
  },
  danmakuSearchListIos: {
    gap: 8,
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
  danmakuRowIosTap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 16,
    borderCurve: 'continuous',
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  danmakuTimeBadgeIos: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 9,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iosProgressGlassFlex: {
    flex: 1,
    minWidth: 0,
  },
  tapCatcher: {
    zIndex: 12,
    backgroundColor: 'rgba(0,0,0,0.001)',
  },
  cleanScreenCatcher: {
    zIndex: 50,
    backgroundColor: 'rgba(0,0,0,0.001)',
  },
  iosProgressTrack: {
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.28)',
  },
  iosProgressFill: { height: 4, borderRadius: 2 },
  iosProgressThumb: {
    top: 15,
    width: 14,
    height: 14,
    borderRadius: 7,
    marginLeft: -7,
  },
  iosCtrlIsland: {
    height: 44,
    borderRadius: 22,
    paddingHorizontal: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  iosSheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  iosSheetTitle: {
    fontSize: 21,
    fontFamily: fontFamily.system,
    fontWeight: '800',
  },
  iosMoreGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  iosMoreCell: {
    width: '48%',
    flexGrow: 1,
  },
  iosMorePill: {
    height: 46,
    borderRadius: 22,
    borderCurve: 'continuous',
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  iosMorePillText: {
    fontSize: 14,
    fontFamily: fontFamily.system,
    fontWeight: '700',
    flexShrink: 1,
  },
  iosRateGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  iosRateCell: {
    width: '30%',
    flexGrow: 1,
  },
  iosRatePill: {
    height: 46,
    borderRadius: 22,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shutterFlash: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#FFFFFF',
    zIndex: 80,
  },
  snapToastOuter: {
    position: 'absolute',
    left: 14,
    zIndex: 60,
    borderRadius: 16,
    borderCurve: 'continuous',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.16,
    shadowRadius: 14,
  },
  snapToastGlass: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 7,
    paddingRight: 10,
    borderRadius: 16,
    borderCurve: 'continuous',
    overflow: 'visible',
  },
  snapToastCard: {
    position: 'absolute',
    left: 14,
    zIndex: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 7,
    paddingRight: 10,
    borderRadius: 14,
    borderCurve: 'continuous',
    backgroundColor: 'rgba(18,18,24,0.88)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  snapToastThumb: {
    width: 44,
    height: 32,
    borderRadius: 6,
    borderCurve: 'continuous',
    backgroundColor: '#000',
  },
  snapToastMeta: {
    maxWidth: 112,
  },
  snapToastTitle: {
    color: '#fff',
    fontSize: 12,
    fontFamily: fontFamily.system,
    fontWeight: '700',
  },
  snapToastDim: {
    color: 'rgba(255,255,255,0.65)',
    fontSize: 10,
    fontFamily: fontFamily.system,
    fontVariant: ['tabular-nums'],
  },
  snapShareBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 10,
    borderCurve: 'continuous',
    backgroundColor: TINT,
  },
  snapShareText: {
    color: ON_TINT,
    fontSize: 11,
    fontFamily: fontFamily.system,
    fontWeight: '700',
  },
  heatmapStrip: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 26,
    height: 14,
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
  heatmapCol: {
    flex: 1,
    height: 14,
    justifyContent: 'flex-end',
    paddingHorizontal: 0.5,
  },
  heatmapBar: {
    width: '100%',
    borderTopLeftRadius: 1,
    borderTopRightRadius: 1,
    borderCurve: 'continuous',
  },
  abRangeBar: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    borderRadius: 2,
    borderCurve: 'continuous',
    backgroundColor: 'rgba(255,111,145,0.65)',
  },
  abMarker: {
    position: 'absolute',
    top: 16,
    width: 2.5,
    height: 12,
    marginLeft: -1.25,
    borderRadius: 1.5,
    borderCurve: 'continuous',
    backgroundColor: TINT,
  },
  abPillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    marginBottom: 4,
    gap: 4,
  },
  abPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderCurve: 'continuous',
    backgroundColor: 'rgba(18,18,24,0.78)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: TINT,
  },
  abPillText: {
    color: '#fff',
    fontSize: 11,
    fontFamily: fontFamily.system,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  abTrimBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderCurve: 'continuous',
    backgroundColor: TINT,
  },
  abTrimText: {
    color: ON_TINT,
    fontSize: 11,
    fontFamily: fontFamily.system,
    fontWeight: '700',
  },
  abPillClose: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(18,18,24,0.78)',
  },
  danmakuSearchPanel: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderCurve: 'continuous',
    paddingTop: 14,
    maxHeight: '82%',
  },
  peakSection: {
    paddingHorizontal: 16,
    marginBottom: 10,
  },
  peakSectionLabel: {
    fontSize: 12,
    fontFamily: fontFamily.system,
    fontWeight: '600',
    marginBottom: 6,
  },
  peakChipRow: {
    gap: 8,
  },
  peakChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
  },
  peakChipText: {
    color: TINT,
    fontSize: 12,
    fontFamily: fontFamily.system,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  danmakuSearchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 16,
    marginBottom: 8,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderCurve: 'continuous',
    height: 40,
    gap: 8,
  },
  danmakuSearchInput: {
    flex: 1,
    fontSize: 14,
    fontFamily: fontFamily.system,
    paddingVertical: 0,
  },
  danmakuEmpty: {
    textAlign: 'center',
    paddingVertical: 28,
    fontSize: 13,
    fontFamily: fontFamily.system,
  },
  danmakuRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  danmakuRowTime: {
    color: TINT,
    fontSize: 12,
    fontFamily: fontFamily.system,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    minWidth: 42,
  },
  danmakuRowText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 19,
    fontFamily: fontFamily.system,
  },
  dockedFsWrap: {
    position: 'absolute',
    zIndex: 12,
  },
  dockedFsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: 'rgba(0,0,0,0.52)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.22)',
  },
  dockedFsBtnIos: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  dockedFsText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '600',
    fontFamily: fontFamily.system,
  },
  railAirPlaySlot: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  railAirPlayBtn: {
    width: 26,
    height: 26,
  },
});

export default PlayerChrome;
