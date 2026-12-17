import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Reanimated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import MaterialCommunityIcons from 'react-native-vector-icons/MaterialCommunityIcons';
import { LiquidGlassView } from 'react-native-liquid-glassmorphism';
import { GlassSurface } from './GlassSurface';
import { useDuoLayout } from '../hooks/useDuoLayout';
import { triggerDuoSelectionHaptic } from '../native/DuoLayout';
import { useAccessibilityPrefs } from '../hooks/useAccessibilityPrefs';
import { usePalette, motion } from '../theme';
import { typography } from '../theme/typography';
import { useSystemInsets } from '../hooks/useSafeAreaInsets';
import { hapticSelection } from '../utils/haptics';
import { getTabBarBottomPadding, TAB_BAR_HEIGHT } from '../utils/safeAreaLayout';

export interface TabBarItem {
  key: string;
  label: string;
  icon: (props: { color: string; size: number }) => React.ReactNode;
  badgeDot?: boolean;
}

export interface AppTabBarProps {
  items: TabBarItem[];
  activeKey: string;
  onSelect: (key: string) => void;
  hidden?: boolean;
}

const BAR_HEIGHT = TAB_BAR_HEIGHT;
const BAR_PAD = 5;
const OUTER_RADIUS = BAR_HEIGHT / 2;
const INNER_RADIUS = (BAR_HEIGHT - BAR_PAD * 2) / 2;
const PILL_TIMING = { duration: 170, easing: Easing.out(Easing.cubic) } as const;
const LENS_SPRING = { damping: 24, stiffness: 460, mass: 0.7 } as const;

const EDGE_FADE_LOCATIONS = [0, 0.48, 1] as const;
const SHELL_SHEEN_LOCATIONS = [0, 0.28, 0.72, 1] as const;
const LENS_FILL_LOCATIONS = [0, 0.52, 1] as const;

const UNDER_SHADOW_LIGHT = [
  'rgba(20,24,42,0.11)',
  'rgba(20,24,42,0.03)',
  'rgba(20,24,42,0)',
] as const;
const UNDER_SHADOW_DARK = ['rgba(0,0,0,0.34)', 'rgba(0,0,0,0.10)', 'rgba(0,0,0,0)'] as const;
const UNDER_SHADOW_LOCATIONS = [0, 0.45, 1] as const;

const EDGE_FADE_LIGHT = [
  'rgba(236,237,241,0)',
  'rgba(236,237,241,0.22)',
  'rgba(236,237,241,0.52)',
] as const;
const EDGE_FADE_DARK = ['rgba(11,11,15,0)', 'rgba(11,11,15,0.26)', 'rgba(11,11,15,0.58)'] as const;

const SHELL_SHEEN_LIGHT = [
  'rgba(255,255,255,0.70)',
  'rgba(255,255,255,0.06)',
  'rgba(255,255,255,0)',
  'rgba(255,255,255,0.28)',
] as const;
const SHELL_SHEEN_DARK = [
  'rgba(255,255,255,0.20)',
  'rgba(255,255,255,0.03)',
  'rgba(255,255,255,0)',
  'rgba(255,255,255,0.09)',
] as const;

const LENS_FILL_LIGHT = [
  'rgba(255,255,255,0.96)',
  'rgba(255,255,255,0.74)',
  'rgba(255,245,249,0.86)',
] as const;
const LENS_FILL_DARK = [
  'rgba(255,255,255,0.26)',
  'rgba(255,255,255,0.12)',
  'rgba(255,232,240,0.18)',
] as const;

const LENS_SPECULAR_LIGHT = [
  'rgba(255,255,255,0.95)',
  'rgba(255,255,255,0.18)',
  'rgba(255,111,145,0.07)',
] as const;
const LENS_SPECULAR_DARK = [
  'rgba(255,255,255,0.34)',
  'rgba(255,255,255,0.05)',
  'rgba(255,143,168,0.12)',
] as const;

const TabCell = React.memo(function TabCell({
  item,
  active,
  hovered,
  width,
  isDark,
  reduceMotion,
}: {
  item: TabBarItem;
  active: boolean;
  hovered: boolean;
  width: number;
  isDark: boolean;
  reduceMotion: boolean;
}) {
  const palette = usePalette();
  const popSV = useSharedValue(1);

  useEffect(() => {
    if (reduceMotion) {
      popSV.value = 1;
      return;
    }
    popSV.value = withTiming(hovered ? 1.07 : 1, {
      duration: 110,
      easing: Easing.out(Easing.cubic),
    });
  }, [hovered, popSV, reduceMotion]);

  const iconAnimStyle = useAnimatedStyle(() => ({
    transform: [{ scale: popSV.value }],
  }));

  // Apple HIG Liquid Glass: monochrome crisp inactive ink over translucent glass,
  // brand accent reserved strictly for the selected tab & unread badge.
  const inactiveColor = isDark ? 'rgba(242,244,250,0.72)' : 'rgba(22,24,34,0.70)';
  const fgColor = active ? palette.tint : inactiveColor;

  return (
    <View
      accessible
      accessibilityRole="tab"
      accessibilityLabel={item.label}
      accessibilityState={{ selected: active }}
      style={[styles.cell, { width }]}
    >
      <Reanimated.View style={[styles.cellIcon, iconAnimStyle]}>
        {item.icon({ color: fgColor, size: 22.5 })}
        {item.badgeDot ? (
          <View
            style={[
              styles.badgeDot,
              {
                backgroundColor: palette.danger,
                borderColor: isDark ? 'rgba(28,28,36,0.92)' : 'rgba(255,255,255,0.95)',
              },
            ]}
          />
        ) : null}
      </Reanimated.View>
      <Text
        numberOfLines={1}
        style={[
          typography.caption2,
          styles.cellLabel,
          {
            color: fgColor,
            fontWeight: active ? '700' : Platform.OS === 'android' ? '500' : '600',
          },
        ]}
      >
        {item.label}
      </Text>
    </View>
  );
});

export const AppTabBar = React.memo(function AppTabBar({
  items,
  activeKey,
  onSelect,
  hidden = false,
}: AppTabBarProps) {
  const palette = usePalette();
  const isDark = palette.name === 'dark';
  const { width: winW, bottomBarInsets } = useDuoLayout();
  const { reduceMotion, reduceTransparency } = useAccessibilityPrefs();
  const padLeft = Math.max(16, bottomBarInsets.left + 12);
  const padRight = Math.max(16, bottomBarInsets.right + 12);
  const padBottom = Platform.OS === 'ios' ? Math.max(12, bottomBarInsets.bottom) : 16;

  const activeIndex = Math.max(
    0,
    items.findIndex((it) => it.key === activeKey),
  );

  const availableW = Math.min(Math.max(160, winW - padLeft - padRight), 520 - 32) - BAR_PAD * 2;
  const cellW = Math.max(1, Math.floor(availableW / Math.max(1, items.length)));
  const barWidth = cellW * Math.max(1, items.length) + BAR_PAD * 2;

  const posSV = useSharedValue(activeIndex * cellW);
  const dragScaleSV = useSharedValue(1);
  const dragStretchSV = useSharedValue(1);
  const liftSV = useSharedValue(0);
  const dragGlowSV = useSharedValue(0);
  const draggingSV = useSharedValue(false);
  const reduceMotionSV = useSharedValue(reduceMotion);
  const cellWSV = useSharedValue(cellW);
  const countSV = useSharedValue(items.length);
  const idxSV = useSharedValue(activeIndex);
  const targetIdxSV = useSharedValue(activeIndex);
  const lastHoverSV = useSharedValue(-1);

  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const rollbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingTargetRef = useRef<{ idx: number; ts: number } | null>(null);
  const lastSpringIdxRef = useRef(activeIndex);
  const lastCellWRef = useRef(cellW);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const activeKeyRef = useRef(activeKey);
  activeKeyRef.current = activeKey;
  const activeIndexRef = useRef(activeIndex);
  activeIndexRef.current = activeIndex;
  const cellWRef = useRef(cellW);
  cellWRef.current = cellW;
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  useLayoutEffect(() => {
    cellWSV.value = cellW;
    countSV.value = items.length;
    idxSV.value = activeIndex;
    reduceMotionSV.value = reduceMotion;
    const widthChanged = Math.abs(lastCellWRef.current - cellW) > 0.5;
    const pending = pendingTargetRef.current;

    if (pending) {
      if (activeIndex === pending.idx) {
        pendingTargetRef.current = null;
        if (rollbackTimerRef.current) {
          clearTimeout(rollbackTimerRef.current);
          rollbackTimerRef.current = null;
        }
      } else if (Date.now() - pending.ts < 800 && !widthChanged) {
        return;
      }
    }
    if (rollbackTimerRef.current) {
      clearTimeout(rollbackTimerRef.current);
      rollbackTimerRef.current = null;
    }
    const idxChanged = activeIndex !== lastSpringIdxRef.current;
    lastCellWRef.current = cellW;
    targetIdxSV.value = activeIndex;
    if (widthChanged || reduceMotion) {
      lastSpringIdxRef.current = activeIndex;
      posSV.value = activeIndex * cellW;
    } else if (!draggingSV.value && idxChanged) {
      lastSpringIdxRef.current = activeIndex;
      posSV.value = withTiming(activeIndex * cellW, PILL_TIMING);
    }
  }, [
    activeIndex,
    cellW,
    items.length,
    cellWSV,
    countSV,
    draggingSV,
    idxSV,
    posSV,
    reduceMotion,
    reduceMotionSV,
    targetIdxSV,
  ]);

  useEffect(
    () => () => {
      if (rollbackTimerRef.current) clearTimeout(rollbackTimerRef.current);
    },
    [],
  );

  const commitIndex = useCallback(
    (nextIdx: number) => {
      const target = itemsRef.current[nextIdx];
      if (!target) return;
      if (target.key === activeKeyRef.current) {
        if (rollbackTimerRef.current) {
          clearTimeout(rollbackTimerRef.current);
          rollbackTimerRef.current = null;
        }
        pendingTargetRef.current = null;
        lastSpringIdxRef.current = nextIdx;
        hapticSelection();
        onSelectRef.current(target.key);
        return;
      }
      lastSpringIdxRef.current = nextIdx;
      pendingTargetRef.current = { idx: nextIdx, ts: Date.now() };
      hapticSelection();
      if (rollbackTimerRef.current) clearTimeout(rollbackTimerRef.current);
      onSelectRef.current(target.key);

      rollbackTimerRef.current = setTimeout(() => {
        rollbackTimerRef.current = null;
        if (pendingTargetRef.current?.idx === nextIdx) {
          pendingTargetRef.current = null;
        }
        if (!draggingSV.value && activeIndexRef.current !== nextIdx) {
          lastSpringIdxRef.current = activeIndexRef.current;
          targetIdxSV.value = activeIndexRef.current;
          const dest = activeIndexRef.current * cellWRef.current;
          posSV.value = reduceMotionSV.value ? dest : withTiming(dest, PILL_TIMING);
        }
      }, 1800);
    },
    [draggingSV, posSV, reduceMotionSV, targetIdxSV],
  );

  const finishDrag = useCallback(
    (nextIdx: number, shouldCommit: boolean) => {
      setHoverIndex(null);
      if (shouldCommit) commitIndex(nextIdx);
    },
    [commitIndex],
  );

  const fireHaptic = useCallback(() => {
    triggerDuoSelectionHaptic();
  }, []);

  // Tap-first + fluid Liquid Glass horizontal slide:
  // Single taps always win immediately with crisp short glide; dragging >= 6pt activates
  // 1:1 finger tracking with subtle lens lift and Taptic ticks across tabs.
  const composedGesture = useMemo(() => {
    const tap = Gesture.Tap()
      .maxDistance(12)
      .maxDuration(350)
      .onEnd((e, success) => {
        'worklet';
        if (!success) return;
        const cw = cellWSV.value;
        const n = countSV.value;
        if (cw <= 0 || n <= 0) return;
        const h = Math.min(n - 1, Math.max(0, Math.floor((e.x - BAR_PAD) / cw)));
        if (h !== targetIdxSV.value) {
          targetIdxSV.value = h;
          posSV.value = reduceMotionSV.value ? h * cw : withTiming(h * cw, PILL_TIMING);
          runOnJS(fireHaptic)();
        }
        runOnJS(commitIndex)(h);
      });

    const pan = Gesture.Pan()
      .activeOffsetX([-6, 6])
      .failOffsetY([-18, 18])
      .maxPointers(1)
      .onStart((e) => {
        'worklet';
        const cw = cellWSV.value;
        const n = countSV.value;
        if (cw <= 0 || n <= 1) return;
        const limit = (n - 1) * cw;
        const rm = reduceMotionSV.value;
        draggingSV.value = true;
        if (!rm) {
          liftSV.value = withTiming(1, { duration: 80 });
          dragGlowSV.value = withTiming(1, { duration: 130, easing: Easing.out(Easing.quad) });
          dragScaleSV.value = withSpring(1.1, LENS_SPRING);
          dragStretchSV.value = withSpring(1.1, LENS_SPRING);
        }
        const clamped = Math.min(limit, Math.max(0, e.x - BAR_PAD - cw / 2));
        posSV.value = clamped;
        const h = Math.min(n - 1, Math.max(0, Math.round(clamped / cw)));
        lastHoverSV.value = h;
        runOnJS(setHoverIndex)(h);
        if (h !== idxSV.value) {
          runOnJS(fireHaptic)();
        }
      })
      .onUpdate((e) => {
        'worklet';
        const cw = cellWSV.value;
        const n = countSV.value;
        if (cw <= 0 || n <= 1) return;
        const limit = (n - 1) * cw;
        const raw = e.x - BAR_PAD - cw / 2;
        let nx = raw;
        if (raw < 0) nx = raw * 0.2;
        else if (raw > limit) nx = limit + (raw - limit) * 0.2;
        posSV.value = nx;
        if (!reduceMotionSV.value) {
          const speedFactor = Math.min(1, Math.abs(e.velocityX) / 1000);
          dragStretchSV.value = 1.1 + speedFactor * 0.1;
          dragScaleSV.value = 1.1 - speedFactor * 0.04;
        }
        const h = Math.min(n - 1, Math.max(0, Math.round(Math.min(limit, Math.max(0, raw)) / cw)));
        if (h !== lastHoverSV.value) {
          lastHoverSV.value = h;
          runOnJS(setHoverIndex)(h);
          runOnJS(fireHaptic)();
        }
      })
      .onEnd((e, success) => {
        'worklet';
        const cw = cellWSV.value;
        const n = countSV.value;
        const rm = reduceMotionSV.value;
        draggingSV.value = false;
        if (rm) {
          liftSV.value = 0;
          dragGlowSV.value = 0;
          dragScaleSV.value = 1;
          dragStretchSV.value = 1;
        } else {
          liftSV.value = withTiming(0, { duration: 120 });
          dragGlowSV.value = withTiming(0, { duration: 180, easing: Easing.out(Easing.cubic) });
          dragScaleSV.value = withTiming(1, PILL_TIMING);
          dragStretchSV.value = withTiming(1, PILL_TIMING);
        }
        lastHoverSV.value = -1;
        if (cw <= 0 || n <= 0) {
          runOnJS(finishDrag)(idxSV.value, false);
          return;
        }
        const curIdx = idxSV.value;
        if (!success) {
          posSV.value = rm ? curIdx * cw : withTiming(curIdx * cw, PILL_TIMING);
          runOnJS(finishDrag)(curIdx, false);
          return;
        }
        const limit = (n - 1) * cw;
        const raw = e.x - BAR_PAD - cw / 2;
        const clamped = Math.min(limit, Math.max(0, raw));
        const h = Math.min(n - 1, Math.max(0, Math.round(clamped / cw)));
        targetIdxSV.value = h;
        posSV.value = rm ? h * cw : withTiming(h * cw, PILL_TIMING);
        runOnJS(finishDrag)(h, h !== curIdx);
      })
      .onFinalize(() => {
        'worklet';
        if (draggingSV.value) {
          const rm = reduceMotionSV.value;
          draggingSV.value = false;
          if (rm) {
            liftSV.value = 0;
            dragGlowSV.value = 0;
            dragScaleSV.value = 1;
            dragStretchSV.value = 1;
            posSV.value = idxSV.value * cellWSV.value;
          } else {
            liftSV.value = withTiming(0, { duration: 120 });
            dragGlowSV.value = withTiming(0, { duration: 180, easing: Easing.out(Easing.cubic) });
            dragScaleSV.value = withTiming(1, PILL_TIMING);
            dragStretchSV.value = withTiming(1, PILL_TIMING);
            posSV.value = withTiming(idxSV.value * cellWSV.value, PILL_TIMING);
          }
          lastHoverSV.value = -1;
          runOnJS(setHoverIndex)(null);
        }
      });

    return Gesture.Race(tap, pan);
  }, [
    cellWSV,
    commitIndex,
    countSV,
    dragGlowSV,
    dragScaleSV,
    dragStretchSV,
    draggingSV,
    finishDrag,
    fireHaptic,
    idxSV,
    lastHoverSV,
    liftSV,
    posSV,
    reduceMotionSV,
    targetIdxSV,
  ]);

  const indicatorAnimStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: posSV.value },
      { scaleX: dragStretchSV.value },
      { scaleY: dragScaleSV.value },
    ],
    shadowOpacity: 0.05 + liftSV.value * 0.16,
  }));

  const lensInteractiveGlowStyle = useAnimatedStyle(() => ({
    opacity: dragGlowSV.value,
  }));

  const barVisibility = useSharedValue(hidden ? 0 : 1);

  useEffect(() => {
    if (reduceMotion) {
      barVisibility.value = hidden ? 0 : 1;
      return;
    }
    barVisibility.value = withTiming(hidden ? 0 : 1, {
      duration: 150,
      easing: Easing.out(Easing.cubic),
    });
  }, [hidden, barVisibility, reduceMotion]);

  const barAnimStyle = useAnimatedStyle(() => ({
    opacity: barVisibility.value,
    transform: [{ translateY: reduceMotion ? 0 : (1 - barVisibility.value) * 14 }],
  }));

  const litIndex = hoverIndex ?? activeIndex;
  const { navMode, ...insets } = useSystemInsets();
  const outerBottomPadding =
    Platform.OS === 'ios'
      ? padBottom
      : getTabBarBottomPadding(insets, navMode, Platform.OS);
  const edgeFadeHeight = BAR_HEIGHT + outerBottomPadding + 28;
  const useNativeLiquidGlass = Platform.OS === 'ios';

  const iosBarInner = (
    <>
      <Reanimated.View
        pointerEvents="none"
        style={[styles.indicator, { width: cellW }, indicatorAnimStyle]}
      >
        <View
          style={[
            StyleSheet.absoluteFill,
            {
              borderRadius: INNER_RADIUS,
              borderCurve: 'continuous',
              backgroundColor: reduceTransparency
                ? isDark
                  ? 'rgba(255,255,255,0.22)'
                  : 'rgba(255,255,255,0.96)'
                : hoverIndex !== null
                  ? isDark
                    ? 'rgba(255,255,255,0.22)'
                    : 'rgba(255,255,255,0.42)'
                  : isDark
                    ? 'rgba(255,255,255,0.16)'
                    : 'rgba(255,255,255,0.56)',
              borderWidth: 1,
              borderColor: isDark ? 'rgba(255,255,255,0.28)' : 'rgba(255,255,255,0.82)',
            },
          ]}
        />
      </Reanimated.View>
      {items.map((item, i) => (
        <TabCell
          key={item.key}
          item={item}
          active={i === litIndex}
          hovered={hoverIndex === i}
          width={cellW}
          isDark={isDark}
          reduceMotion={reduceMotion}
        />
      ))}
    </>
  );

  if (useNativeLiquidGlass) {
    if (hidden) return null;
    return (
      <View
        pointerEvents="box-none"
        style={[
          styles.outer,
          { paddingLeft: padLeft, paddingRight: padRight, paddingBottom: outerBottomPadding },
        ]}
      >
        <GestureDetector gesture={composedGesture}>
          <View style={[styles.liquidBarHost, { width: barWidth }]}>
            <LiquidGlassView
              variant="regular"
              interactive
              borderRadius={BAR_HEIGHT / 2}
              style={StyleSheet.absoluteFill}
            />
            {iosBarInner}
          </View>
        </GestureDetector>
      </View>
    );
  }

  return (
    <Reanimated.View
      pointerEvents={hidden ? 'none' : 'box-none'}
      accessibilityElementsHidden={hidden}
      importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'}
      style={[
        styles.outer,
        { paddingLeft: padLeft, paddingRight: padRight, paddingBottom: outerBottomPadding },
        barAnimStyle,
      ]}
    >
      {/* Apple Liquid Glass scroll-edge fade: softens scrolling content meeting the floating dock (0 extra blur passes) */}
      {!reduceTransparency ? (
        <LinearGradient
          pointerEvents="none"
          colors={isDark ? EDGE_FADE_DARK : EDGE_FADE_LIGHT}
          locations={EDGE_FADE_LOCATIONS}
          style={[styles.scrollEdgeFade, { height: edgeFadeHeight }]}
        />
      ) : null}

      {/* Floating outer contour shell (Android keeps elevation:0 so translucent BlurView stays 100% pure with no gray bleed) */}
      <View
        style={[
          styles.barShadowWrap,
          {
            borderColor: reduceTransparency
              ? palette.separator
              : isDark
                ? 'rgba(0,0,0,0.50)'
                : 'rgba(20,24,42,0.11)',
            shadowColor: isDark ? '#000000' : 'rgba(28,32,56,0.42)',
          },
        ]}
      >
        {Platform.OS === 'android' && !reduceTransparency ? (
          <LinearGradient
            pointerEvents="none"
            colors={isDark ? UNDER_SHADOW_DARK : UNDER_SHADOW_LIGHT}
            locations={UNDER_SHADOW_LOCATIONS}
            style={styles.androidUnderShadow}
          />
        ) : null}
        <GestureDetector gesture={composedGesture}>
          <GlassSurface
            role="dock"
            radius={OUTER_RADIUS}
            frostedOnly={hidden}
            style={[
              styles.bar,
              {
                width: barWidth,
                borderColor: reduceTransparency
                  ? palette.separator
                  : isDark
                    ? 'rgba(255,255,255,0.22)'
                    : 'rgba(255,255,255,0.92)',
              },
            ]}
          >
            {/* Curved glass specular crown + subtle bottom bounce (zero blur, pure GPU gradient) */}
            {!reduceTransparency ? (
              <LinearGradient
                pointerEvents="none"
                colors={isDark ? SHELL_SHEEN_DARK : SHELL_SHEEN_LIGHT}
                locations={SHELL_SHEEN_LOCATIONS}
                style={styles.shellSheen}
              />
            ) : null}

            {/* Interactive Apple iOS 26 Liquid Glass active lens droplet */}
            <Reanimated.View
              pointerEvents="none"
              style={[
                styles.indicator,
                {
                  width: cellW,
                  borderWidth: reduceTransparency ? 0 : StyleSheet.hairlineWidth,
                  borderColor: isDark ? 'rgba(0,0,0,0.26)' : 'rgba(20,24,42,0.07)',
                },
                indicatorAnimStyle,
              ]}
            >
              {reduceTransparency ? (
                <View
                  style={[
                    styles.lensSolid,
                    {
                      backgroundColor: isDark ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.96)',
                      borderColor: isDark ? 'rgba(255,255,255,0.26)' : 'rgba(20,24,42,0.09)',
                    },
                  ]}
                />
              ) : (
                <View
                  style={[
                    styles.lensWrap,
                    {
                      borderColor: isDark ? 'rgba(255,255,255,0.32)' : 'rgba(255,255,255,0.96)',
                      shadowColor: isDark ? '#000000' : 'rgba(36,24,48,0.24)',
                    },
                  ]}
                >
                  <LinearGradient
                    colors={isDark ? LENS_FILL_DARK : LENS_FILL_LIGHT}
                    locations={LENS_FILL_LOCATIONS}
                    style={StyleSheet.absoluteFill}
                  />
                  {/* Top curved specular reflection + subtle sakura refraction */}
                  <LinearGradient
                    colors={isDark ? LENS_SPECULAR_DARK : LENS_SPECULAR_LIGHT}
                    locations={LENS_FILL_LOCATIONS}
                    style={styles.lensTopSheen}
                  />
                  {/* Interactive drag refraction brighten layer (UI-thread opacity only) */}
                  <Reanimated.View
                    style={[
                      styles.lensInteractiveGlow,
                      {
                        backgroundColor: isDark
                          ? 'rgba(255,255,255,0.12)'
                          : 'rgba(255,255,255,0.36)',
                      },
                      lensInteractiveGlowStyle,
                    ]}
                  />
                </View>
              )}
            </Reanimated.View>

            {items.map((item, i) => (
              <TabCell
                key={item.key}
                item={item}
                active={i === litIndex}
                hovered={hoverIndex === i}
                width={cellW}
                isDark={isDark}
                reduceMotion={reduceMotion}
              />
            ))}
          </GlassSurface>
        </GestureDetector>
      </View>
    </Reanimated.View>
  );
});

const styles = StyleSheet.create({
  outer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    paddingHorizontal: 16,
  },
  scrollEdgeFade: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
  },
  barShadowWrap: {
    borderRadius: OUTER_RADIUS,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    ...Platform.select({
      ios: {
        shadowOffset: { width: 0, height: 10 },
        shadowOpacity: 0.14,
        shadowRadius: 22,
      },
      android: null,
      default: null,
    }),
  },
  liquidBarHost: {
    flexDirection: 'row',
    borderRadius: BAR_HEIGHT / 2,
    borderCurve: 'continuous',
    paddingVertical: BAR_PAD,
    paddingHorizontal: BAR_PAD,
    height: BAR_HEIGHT,
    minHeight: BAR_HEIGHT,
    overflow: 'visible',
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.12,
        shadowRadius: 16,
      },
      default: null,
    }),
  },
  androidUnderShadow: {
    position: 'absolute',
    left: 24,
    right: 24,
    bottom: -10,
    height: 11,
    borderBottomLeftRadius: 12,
    borderBottomRightRadius: 12,
  },
  bar: {
    flexDirection: 'row',
    borderRadius: OUTER_RADIUS,
    borderCurve: 'continuous',
    borderWidth: 1,
    paddingVertical: BAR_PAD,
    paddingHorizontal: BAR_PAD,
    height: BAR_HEIGHT,
    minHeight: BAR_HEIGHT,
    overflow: 'hidden',
  },
  shellSheen: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: OUTER_RADIUS,
    borderCurve: 'continuous',
  },
  indicator: {
    position: 'absolute',
    top: BAR_PAD,
    bottom: BAR_PAD,
    left: BAR_PAD,
    borderRadius: INNER_RADIUS,
    borderCurve: 'continuous',
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 3 },
        shadowOpacity: 0.08,
        shadowRadius: 10,
      },
      default: null,
    }),
  },
  lensSolid: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: INNER_RADIUS,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
  },
  lensWrap: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: INNER_RADIUS,
    borderCurve: 'continuous',
    borderWidth: 1,
    overflow: 'hidden',
    ...Platform.select({
      ios: {
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.12,
        shadowRadius: 6,
      },
      android: null,
      default: null,
    }),
  },
  lensTopSheen: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: INNER_RADIUS,
    borderCurve: 'continuous',
  },
  lensInteractiveGlow: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: INNER_RADIUS,
    borderCurve: 'continuous',
  },
  cell: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 3,
    paddingHorizontal: 4,
    borderRadius: INNER_RADIUS,
    borderCurve: 'continuous',
  },
  cellIcon: { alignItems: 'center', justifyContent: 'center' },
  cellLabel: {
    includeFontPadding: false,
    marginTop: 2.5,
    letterSpacing: 0.1,
  },
  badgeDot: {
    position: 'absolute',
    top: -2,
    right: -5,
    width: 9,
    height: 9,
    borderRadius: 4.5,
    borderCurve: 'continuous',
    borderWidth: 1.5,
  },
});

const MCI_CACHE = new Map<string, (props: { color: string; size: number }) => React.ReactNode>();

export function MCI(name: string) {
  let cached = MCI_CACHE.get(name);
  if (!cached) {
    const IconComp = ({ color, size }: { color: string; size: number }) => (
      <MaterialCommunityIcons name={name} color={color} size={size} />
    );
    MCI_CACHE.set(name, IconComp);
    cached = IconComp;
  }
  return cached;
}

export { motion };
