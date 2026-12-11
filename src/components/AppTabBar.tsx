import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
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
import { usePalette, motion } from '../theme';
import { typography } from '../theme/typography';
import { useSystemInsets } from '../hooks/useSafeAreaInsets';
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
const BAR_PAD = 4;
const INNER_RADIUS = (BAR_HEIGHT - BAR_PAD * 2) / 2;
const PILL_TIMING = { duration: 170, easing: Easing.out(Easing.cubic) } as const;
const LENS_SPRING = { damping: 24, stiffness: 460, mass: 0.7 } as const;

const TabCell = React.memo(function TabCell({
  item,
  active,
  hovered,
  width,
}: {
  item: TabBarItem;
  active: boolean;
  hovered: boolean;
  width: number;
}) {
  const palette = usePalette();
  const popSV = useSharedValue(1);

  useEffect(() => {
    popSV.value = withTiming(hovered ? 1.07 : 1, {
      duration: 110,
      easing: Easing.out(Easing.cubic),
    });
  }, [hovered, popSV]);

  const iconAnimStyle = useAnimatedStyle(() => ({
    transform: [{ scale: popSV.value }],
  }));

  return (
    <View
      accessible
      accessibilityRole="tab"
      accessibilityLabel={item.label}
      accessibilityState={{ selected: active }}
      style={[styles.cell, { width }]}
    >
      <Reanimated.View style={[styles.cellIcon, iconAnimStyle]}>
        {item.icon({ color: active ? palette.tint : palette.labelSecondary, size: 23 })}
        {item.badgeDot ? (
          <View
            style={[
              styles.badgeDot,
              { borderColor: palette.name === 'dark' ? '#1E1E24' : '#FFFFFF' },
            ]}
          />
        ) : null}
      </Reanimated.View>
      <Text
        numberOfLines={1}
        style={[
          typography.caption2,
          {
            color: active ? palette.tint : palette.labelSecondary,
            fontWeight: active ? '600' : Platform.OS === 'android' ? '500' : '600',
            includeFontPadding: false,
            marginTop: 3,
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
  const padLeft = Math.max(16, bottomBarInsets.left + 12);
  const padRight = Math.max(16, bottomBarInsets.right + 12);
  const padBottom = Platform.OS === 'ios' ? Math.max(12, bottomBarInsets.bottom) : 16;

  const activeIndex = Math.max(
    0,
    items.findIndex((it) => it.key === activeKey),
  );

  const availableW = Math.min(Math.max(160, winW - padLeft - padRight), 520 - 32) - BAR_PAD * 2;
  const cellW = Math.max(1, Math.floor(availableW / Math.max(1, items.length)));

  const posSV = useSharedValue(activeIndex * cellW);
  const dragScaleSV = useSharedValue(1);
  const dragStretchSV = useSharedValue(1);
  const liftSV = useSharedValue(0);
  const draggingSV = useSharedValue(false);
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
    if (widthChanged) {
      lastSpringIdxRef.current = activeIndex;
      posSV.value = activeIndex * cellW;
    } else if (!draggingSV.value && idxChanged) {
      lastSpringIdxRef.current = activeIndex;
      posSV.value = withTiming(activeIndex * cellW, PILL_TIMING);
    }
  }, [activeIndex, cellW, items.length, cellWSV, countSV, draggingSV, idxSV, posSV, targetIdxSV]);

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
      lastSpringIdxRef.current = nextIdx;
      pendingTargetRef.current = { idx: nextIdx, ts: Date.now() };
      if (target.key === activeKeyRef.current) return;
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
          posSV.value = withTiming(activeIndexRef.current * cellWRef.current, PILL_TIMING);
        }
      }, 1800);
    },
    [draggingSV, posSV, targetIdxSV],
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
          posSV.value = withTiming(h * cw, PILL_TIMING);
          runOnJS(fireHaptic)();
          runOnJS(commitIndex)(h);
        }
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
        draggingSV.value = true;
        liftSV.value = withTiming(1, { duration: 80 });
        dragScaleSV.value = withSpring(1.1, LENS_SPRING);
        dragStretchSV.value = withSpring(1.1, LENS_SPRING);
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
        const speedFactor = Math.min(1, Math.abs(e.velocityX) / 1000);
        dragStretchSV.value = 1.1 + speedFactor * 0.1;
        dragScaleSV.value = 1.1 - speedFactor * 0.04;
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
        draggingSV.value = false;
        liftSV.value = withTiming(0, { duration: 120 });
        dragScaleSV.value = withTiming(1, PILL_TIMING);
        dragStretchSV.value = withTiming(1, PILL_TIMING);
        lastHoverSV.value = -1;
        if (cw <= 0 || n <= 0) {
          runOnJS(finishDrag)(idxSV.value, false);
          return;
        }
        const curIdx = idxSV.value;
        if (!success) {
          posSV.value = withTiming(curIdx * cw, PILL_TIMING);
          runOnJS(finishDrag)(curIdx, false);
          return;
        }
        const limit = (n - 1) * cw;
        const raw = e.x - BAR_PAD - cw / 2;
        const clamped = Math.min(limit, Math.max(0, raw));
        const h = Math.min(n - 1, Math.max(0, Math.round(clamped / cw)));
        targetIdxSV.value = h;
        posSV.value = withTiming(h * cw, PILL_TIMING);
        runOnJS(finishDrag)(h, h !== curIdx);
      })
      .onFinalize(() => {
        'worklet';
        if (draggingSV.value) {
          draggingSV.value = false;
          liftSV.value = withTiming(0, { duration: 120 });
          dragScaleSV.value = withTiming(1, PILL_TIMING);
          dragStretchSV.value = withTiming(1, PILL_TIMING);
          lastHoverSV.value = -1;
          posSV.value = withTiming(idxSV.value * cellWSV.value, PILL_TIMING);
          runOnJS(setHoverIndex)(null);
        }
      });

    return Gesture.Race(tap, pan);
  }, [
    cellWSV,
    commitIndex,
    countSV,
    dragScaleSV,
    dragStretchSV,
    draggingSV,
    finishDrag,
    fireHaptic,
    idxSV,
    lastHoverSV,
    liftSV,
    posSV,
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

  const barVisibility = useSharedValue(hidden ? 0 : 1);

  useEffect(() => {
    barVisibility.value = withTiming(hidden ? 0 : 1, {
      duration: 150,
      easing: Easing.out(Easing.cubic),
    });
  }, [hidden, barVisibility]);

  const barAnimStyle = useAnimatedStyle(() => ({
    opacity: barVisibility.value,
    transform: [{ translateY: (1 - barVisibility.value) * 14 }],
  }));

  const litIndex = hoverIndex ?? activeIndex;
  const { navMode, ...insets } = useSystemInsets();
  const outerBottomPadding =
    Platform.OS === 'ios'
      ? padBottom
      : getTabBarBottomPadding(insets, navMode, Platform.OS);
  const useNativeLiquidGlass = Platform.OS === 'ios';
  const totalBarW = items.length * cellW + BAR_PAD * 2;

  const barInner = (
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
              backgroundColor: useNativeLiquidGlass
                ? hoverIndex !== null
                  ? isDark
                    ? 'rgba(255,255,255,0.22)'
                    : 'rgba(255,255,255,0.42)'
                  : isDark
                    ? 'rgba(255,255,255,0.16)'
                    : 'rgba(255,255,255,0.56)'
                : hoverIndex !== null
                  ? isDark
                    ? 'rgba(255,255,255,0.13)'
                    : 'rgba(255,255,255,0.68)'
                  : isDark
                    ? 'rgba(255,255,255,0.16)'
                    : 'rgba(255,255,255,0.78)',
              borderWidth: useNativeLiquidGlass ? 1 : StyleSheet.hairlineWidth,
              borderColor: useNativeLiquidGlass
                ? isDark
                  ? 'rgba(255,255,255,0.28)'
                  : 'rgba(255,255,255,0.82)'
                : isDark
                  ? 'rgba(255,255,255,0.18)'
                  : 'rgba(255,255,255,0.88)',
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
          <View style={[styles.liquidBarHost, { width: totalBarW }]}>
            <LiquidGlassView
              variant="regular"
              interactive
              borderRadius={BAR_HEIGHT / 2}
              style={StyleSheet.absoluteFill}
            />
            {barInner}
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
      <GestureDetector gesture={composedGesture}>
        <GlassSurface role="bar" radius={BAR_HEIGHT / 2} frostedOnly={hidden} style={styles.bar}>
          {barInner}
        </GlassSurface>
      </GestureDetector>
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
  bar: {
    flexDirection: 'row',
    borderRadius: BAR_HEIGHT / 2,
    borderCurve: 'continuous',
    paddingVertical: BAR_PAD,
    paddingHorizontal: BAR_PAD,
    height: BAR_HEIGHT,
    minHeight: BAR_HEIGHT,
    overflow: 'hidden',
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.1,
        shadowRadius: 16,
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
  cell: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 4,
    paddingHorizontal: 4,
    borderRadius: INNER_RADIUS,
    borderCurve: 'continuous',
  },
  cellIcon: { alignItems: 'center', justifyContent: 'center' },
  badgeDot: {
    position: 'absolute',
    top: -2,
    right: -5,
    width: 9,
    height: 9,
    borderRadius: 4.5,
    borderCurve: 'continuous',
    backgroundColor: '#FF3B30',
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
