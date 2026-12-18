import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  AppState,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { LinearGradient } from 'expo-linear-gradient';
import MaterialCommunityIcons from 'react-native-vector-icons/MaterialCommunityIcons';
import { NetworkImage } from '../../components/NetworkImage';
import { Skeleton } from '../../components/Skeleton';
import { GlassSurface } from '../../components/GlassSurface';
import { LiquidGlassBadge } from '../../components/LiquidGlassBadge';
import { SquircleView } from '../../components/SquircleView';
import { Button } from '../../components/Button';
import { FadeInView, ScalePressable } from '../../components/Motion';
import { SectionTitle } from '../../components/SectionTitle';
import { radii, spacing, usePalette } from '../../theme';
import { useI18n } from '../../i18n';
import { useDuoLayout } from '../../hooks/useDuoLayout';
import { styles } from './styles';
import type { LiveCardItem } from './types';

export interface LiveModuleProps {
  lives: LiveCardItem[];
  livesOk: boolean;
  livesError: string;
  bannerCount?: number;
  safeBannerIndex?: number;
  compact?: boolean;
  stageInsets?: { left: number; right: number };
  onRetry: () => void;
  onPressAll: () => void;
  onPressLive: (_item: LiveCardItem) => void;
  onSelectBanner?: (_index: number) => void;
  onBannerDragChange?: (_dragging: boolean) => void;
}

function LiveBanner({
  item,
  isUnfolded,
  active,
  onPress,
}: {
  item: LiveCardItem;
  isUnfolded: boolean;
  active: boolean;
  onPress: () => void;
}) {
  const { t } = useI18n();
  const palette = usePalette();
  const [broken, setBroken] = useState(false);
  const retriedRef = useRef(false);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
    },
    [],
  );

  const handleCoverError = () => {
    if (!retriedRef.current) {
      retriedRef.current = true;
      setBroken(true);
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
      retryTimerRef.current = setTimeout(() => {
        retryTimerRef.current = null;
        setBroken(false);
      }, 3000);
    } else {
      setBroken(true);
    }
  };
  const bannerInner = (
    <SquircleView
      radius={radii.lg}
      style={[
        styles.liveBannerWrap,
        Platform.OS === 'ios'
          ? { backgroundColor: palette.fill3, borderWidth: 0, shadowOpacity: 0 }
          : {
              backgroundColor: palette.fill3,
              borderColor: palette.innerStroke,
              borderWidth: StyleSheet.hairlineWidth,
            },
      ]}
    >
      {!broken && item.cover ? (
        <NetworkImage
          source={{ uri: item.cover }}
          style={styles.liveBannerCover}
          resizeMode="cover"
          fallback={false}
          thumbnail={720}
          onError={handleCoverError}
        />
      ) : (
        <View style={styles.liveBannerFallback}>
          <MaterialCommunityIcons name="video" color={palette.labelTertiary} size={44} />
        </View>
      )}

      <LinearGradient
        pointerEvents="none"
        colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.35)', 'rgba(0,0,0,0.88)']}
        locations={[0, 0.5, 1]}
        style={styles.liveBannerShade}
      />
      <View
        pointerEvents="none"
        style={[
          styles.liveBannerBadge,
          isUnfolded ? styles.liveBannerBadgeUnfolded : null,
        ]}
      >
        <LiquidGlassBadge
          label={t('直播中')}
          live
          animated={active}
          size={isUnfolded ? 'lg' : 'md'}
          tone="dark"
        />
      </View>
      <View style={[styles.liveBannerInfo, isUnfolded ? styles.liveBannerInfoUnfolded : null]}>
        <Text
          style={[styles.liveBannerTitle, isUnfolded ? styles.liveBannerTitleUnfolded : null]}
          numberOfLines={2}
        >
          {item.title}
        </Text>
        <Text
          style={[styles.liveBannerNick, isUnfolded ? styles.liveBannerNickUnfolded : null]}
          numberOfLines={1}
        >
          {item.nickname}
        </Text>
      </View>
    </SquircleView>
  );

  return (
    <ScalePressable
      style={styles.liveBanner}
      onPress={onPress}
      pressedScale={0.98}
      accessibilityRole="button"
      accessibilityLabel={item.nickname ? `${item.nickname} ${item.title}` : item.title}
    >
      {Platform.OS === 'ios' ? (
        <View style={styles.liveBannerShadowHost}>{bannerInner}</View>
      ) : (
        bannerInner
      )}
    </ScalePressable>
  );
}

function AnimatedDots({
  active,
  color,
  idle,
  onPress,
  label,
}: {
  active: boolean;
  color: string;
  idle: string;
  onPress?: () => void;
  label?: string;
}) {
  const sx = useRef(new Animated.Value(active ? 1 : 0.375)).current;
  React.useEffect(() => {
    Animated.timing(sx, {
      toValue: active ? 1 : 0.375,
      duration: 220,
      useNativeDriver: true,
    }).start();
  }, [active, sx]);
  return (
    <ScalePressable
      style={styles.dotSlot}
      onPress={onPress}
      hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
      pressedScale={0.85}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
    >
      <Animated.View
        style={{
          height: 6,
          width: 16,
          borderRadius: 3,
          borderCurve: 'continuous',
          backgroundColor: active ? color : idle,
          transform: [{ scaleX: sx }],
        }}
      />
    </ScalePressable>
  );
}

const BLEED_BANNER_GAP = 16;

export default React.memo(function LiveModule({
  lives,
  livesOk,
  livesError,
  bannerCount: bannerCountProp,
  safeBannerIndex: safeBannerIndexProp,
  compact = false,
  stageInsets,
  onRetry,
  onPressAll,
  onPressLive,
  onSelectBanner,
  onBannerDragChange,
}: LiveModuleProps) {
  const navigation = useNavigation<any>();
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const duo = useDuoLayout();
  const insetLeft = stageInsets?.left ?? 0;
  const insetRight = stageInsets?.right ?? 0;
  const hasStageBleed = insetLeft > 0 || insetRight > 0;
  const effectiveW = Math.max(220, screenWidth - insetLeft - insetRight);
  const isOuterLandscape = duo.isLandscape && !duo.isUnfolded;
  const isInnerLandscape = duo.isLandscape && duo.isUnfolded;
  const rawBannerW = Math.max(200, Math.round(effectiveW - spacing.md * 2));
  // Cap 16:9 carousel card size in both outer landscape (~660x450) and inner landscape (~1080x754).
  const bannerW = isOuterLandscape
    ? Math.min(rawBannerW, Math.max(260, Math.round(screenHeight * 0.72)))
    : isInnerLandscape
      ? Math.min(rawBannerW, Math.max(360, Math.round(screenHeight * 0.56)))
      : rawBannerW;
  const bannerStep =
    hasStageBleed || isOuterLandscape || isInnerLandscape ? bannerW + BLEED_BANNER_GAP : bannerW;
  const bannerSkeletonH = Math.round((bannerW * 9) / 16);
  const { t } = useI18n();
  const palette = usePalette();
  const bannerCount = bannerCountProp ?? Math.min(4, lives.length);
  const controlled =
    typeof safeBannerIndexProp === 'number' && typeof onSelectBanner === 'function';
  const [localBannerIdx, setLocalBannerIdx] = useState(0);
  const safeBannerIndex = controlled
    ? Math.min(safeBannerIndexProp, Math.max(0, bannerCount - 1))
    : bannerCount > 0
      ? Math.min(localBannerIdx, bannerCount - 1)
      : 0;

  const bannerItems = lives.slice(0, bannerCount);
  const pagerRef = useRef<ScrollView | null>(null);
  const draggingRef = useRef(false);
  const prevStepRef = useRef(bannerStep);
  const resumeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const focusedRef = useRef(navigation.isFocused ? navigation.isFocused() : true);
  const prevScrollIdxRef = useRef(safeBannerIndex);

  useEffect(() => {
    if (controlled || bannerCount <= 1) return;
    let timer: ReturnType<typeof setInterval> | null = null;
    const isForeground = () => !AppState.currentState || AppState.currentState === 'active';
    const startLoop = () => {
      if (timer || !focusedRef.current || !isForeground()) return;
      timer = setInterval(() => {
        if (!focusedRef.current || !isForeground() || draggingRef.current) return;
        setLocalBannerIdx((i) => ((i < 0 ? 0 : Math.min(i, bannerCount - 1)) + 1) % bannerCount);
      }, 3200);
    };
    const stopLoop = () => {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
      if (resumeTimerRef.current) {
        clearTimeout(resumeTimerRef.current);
        resumeTimerRef.current = null;
      }
      draggingRef.current = false;
    };
    if (focusedRef.current && isForeground()) startLoop();
    const offFocus = navigation.addListener?.('focus', () => {
      focusedRef.current = true;
      startLoop();
    });
    const offBlur = navigation.addListener?.('blur', () => {
      focusedRef.current = false;
      stopLoop();
    });
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') startLoop();
      else stopLoop();
    });
    return () => {
      offFocus?.();
      offBlur?.();
      sub.remove();
      stopLoop();
    };
  }, [controlled, bannerCount, navigation]);

  useEffect(() => {
    if (bannerCount <= 1) return;
    const widthChanged = Math.abs(prevStepRef.current - bannerStep) > 1;
    const idxChanged = prevScrollIdxRef.current !== safeBannerIndex;
    prevStepRef.current = bannerStep;
    prevScrollIdxRef.current = safeBannerIndex;
    if (!focusedRef.current) return;
    if (!draggingRef.current && (widthChanged || idxChanged)) {
      pagerRef.current?.scrollTo({
        x: safeBannerIndex * bannerStep,
        animated: !widthChanged,
      });
    }
  }, [bannerCount, bannerStep, safeBannerIndex]);

  const selectBanner = useCallback(
    (idx: number) => {
      if (controlled) {
        onSelectBanner(idx);
      } else {
        setLocalBannerIdx(idx);
      }
    },
    [controlled, onSelectBanner],
  );

  const handleSettle = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      draggingRef.current = false;
      if (resumeTimerRef.current) {
        clearTimeout(resumeTimerRef.current);
        resumeTimerRef.current = null;
      }
      onBannerDragChange?.(false);
      if (!focusedRef.current) return;
      if (!controlled) {
        draggingRef.current = true;
        resumeTimerRef.current = setTimeout(() => {
          resumeTimerRef.current = null;
          draggingRef.current = false;
        }, 1500);
      }
      if (bannerCount <= 1 || bannerStep <= 0) return;
      const offsetX = e.nativeEvent?.contentOffset?.x ?? 0;
      const nextIdx = Math.min(bannerCount - 1, Math.max(0, Math.round(offsetX / bannerStep)));
      prevScrollIdxRef.current = nextIdx;
      if (nextIdx !== safeBannerIndex) {
        selectBanner(nextIdx);
      }
    },
    [bannerCount, bannerStep, controlled, onBannerDragChange, safeBannerIndex, selectBanner],
  );

  const safeRowPad = {
    paddingLeft: spacing.md + insetLeft,
    paddingRight: spacing.md + insetRight,
  };

  return (
    <View style={{ marginBottom: 12 }}>
      <View style={safeRowPad}>
        <SectionTitle
          icon="broadcast"
          title={t('成员直播')}
          compact={compact}
          actionLabel={t('全部')}
          onAction={onPressAll}
        />
      </View>

      {!livesOk && !livesError ? (
        <View style={safeRowPad}>
          <Skeleton
            width="100%"
            height={bannerSkeletonH}
            radius={radii.lg}
            style={{ marginTop: 0 }}
          />
        </View>
      ) : livesError && !livesOk ? (
        <View style={safeRowPad}>
          <GlassSurface
            radius={20}
            role="card"
            frostedOnly
            style={[
              styles.liveStateCard,
              { backgroundColor: 'transparent', borderColor: palette.innerStroke },
            ]}
          >
            <MaterialCommunityIcons name="wifi-off" size={20} color={palette.labelTertiary} />
            <Text style={[styles.liveStateText, { color: palette.labelSecondary }]} numberOfLines={2}>
              {t('直播列表加载失败')}
            </Text>
            <Button title={t('重试')} variant="tinted" size="sm" onPress={onRetry} />
          </GlassSurface>
        </View>
      ) : livesOk && lives.length === 0 ? (
        <View style={safeRowPad}>
          <GlassSurface
            radius={20}
            role="card"
            frostedOnly
            style={[
              styles.liveStateCard,
              { backgroundColor: 'transparent', borderColor: palette.innerStroke },
            ]}
          >
            <MaterialCommunityIcons name="video-off" size={20} color={palette.labelTertiary} />
            <Text style={[styles.liveStateText, { color: palette.labelSecondary }]}>
              {t('此时段暂无成员直播')}
            </Text>
          </GlassSurface>
        </View>
      ) : livesOk ? (
        <FadeInView delay={0} duration={320}>
          {bannerItems.length > 0 ? (
            <View style={{ marginBottom: 12 }}>
              <ScrollView
                ref={pagerRef}
                horizontal
                pagingEnabled={!hasStageBleed}
                snapToInterval={hasStageBleed ? bannerStep : undefined}
                snapToAlignment={hasStageBleed ? 'start' : undefined}
                disableIntervalMomentum={hasStageBleed}
                showsHorizontalScrollIndicator={false}
                decelerationRate="fast"
                nestedScrollEnabled
                scrollEnabled={bannerCount > 1}
                scrollEventThrottle={16}
                accessibilityHint={t('左右滑动切换直播')}
                contentContainerStyle={
                  hasStageBleed
                    ? {
                        paddingLeft: spacing.md + insetLeft,
                        paddingRight: spacing.md + insetRight,
                        paddingTop: 12,
                        paddingBottom: 22,
                        gap: BLEED_BANNER_GAP,
                      }
                    : styles.liveBannerPagerContent
                }
                style={[
                  hasStageBleed ? undefined : { marginHorizontal: spacing.md },
                  styles.liveBannerPager,
                ]}
                onScrollBeginDrag={() => {
                  draggingRef.current = true;
                  if (resumeTimerRef.current) {
                    clearTimeout(resumeTimerRef.current);
                    resumeTimerRef.current = null;
                  }
                  onBannerDragChange?.(true);
                }}
                onScrollEndDrag={(e) => {
                  const vx = Math.abs(e.nativeEvent?.velocity?.x ?? 0);
                  if (vx < 0.08) handleSettle(e);
                }}
                onMomentumScrollEnd={handleSettle}
              >
                {bannerItems.map((live, i) => (
                  <View key={live.liveId} style={{ width: bannerW }}>
                    <LiveBanner
                      item={live}
                      isUnfolded={duo.isUnfolded}
                      active={i === safeBannerIndex}
                      onPress={() => onPressLive(live)}
                    />
                  </View>
                ))}
              </ScrollView>
              {bannerCount > 1 ? (
                <View style={[styles.bannerDots, safeRowPad]}>
                  {bannerItems.map((live, i) => (
                    <AnimatedDots
                      key={live.liveId}
                      active={i === safeBannerIndex}
                      color={palette.tint}
                      idle={palette.fill3}
                      onPress={() => selectBanner(i)}
                      label={`${t('成员直播')} ${i + 1}`}
                    />
                  ))}
                </View>
              ) : null}
            </View>
          ) : null}
        </FadeInView>
      ) : null}
    </View>
  );
});
