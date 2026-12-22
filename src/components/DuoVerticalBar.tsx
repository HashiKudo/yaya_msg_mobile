import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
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
import { LiquidGlassContainer, LiquidGlassView } from 'react-native-liquid-glassmorphism';
import { GlassSurface } from './GlassSurface';
import {
  type BottomDockState,
  type VerticalBackAction,
  VerticalBarActionContext,
} from './DockPortal';
import { type TabBarItem } from './AppTabBar';
import { ScalePressable } from './Motion';
import { useDuoLayout } from '../hooks/useDuoLayout';
import { triggerDuoSelectionHaptic } from '../native/DuoLayout';
import { usePalette } from '../theme';

const BAR_PAD = 4;
const PILL_TIMING = { duration: 170, easing: Easing.out(Easing.cubic) } as const;
const LENS_SPRING = { damping: 24, stiffness: 460, mass: 0.7 } as const;
const MORPH_SPRING = { damping: 22, stiffness: 340, mass: 0.72 } as const;

function flattenActionElements(node: React.ReactNode): React.ReactElement[] {
  const out: React.ReactElement[] = [];
  const visit = (cur: React.ReactNode) => {
    if (cur == null || typeof cur === 'boolean') return;
    if (Array.isArray(cur)) {
      for (const child of cur) visit(child);
      return;
    }
    if (React.isValidElement(cur)) {
      if (cur.type === React.Fragment) {
        visit((cur.props as { children?: React.ReactNode }).children);
      } else {
        out.push(cur);
      }
    }
  };
  visit(node);
  return out;
}

function countActionElements(node: React.ReactNode): number {
  return flattenActionElements(node).length;
}

const VerticalTabCell = React.memo(function VerticalTabCell({
  item,
  active,
  hovered,
  size,
}: {
  item: TabBarItem;
  active: boolean;
  hovered: boolean;
  size: number;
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
      style={[styles.tabCell, { width: size, height: size }]}
    >
      <Reanimated.View style={[styles.tabIconWrap, iconAnimStyle]}>
        {item.icon({
          color: active ? palette.tint : palette.labelSecondary,
          size: 23,
        })}
        {item.badgeDot ? (
          <View
            style={[
              styles.badgeDot,
              { borderColor: palette.name === 'dark' ? '#1E1E24' : '#FFFFFF' },
            ]}
          />
        ) : null}
      </Reanimated.View>
    </View>
  );
});

/**
 * Unified Apple iPhone Duo HIG Vertical Bar:
 * Positioned directly in the system's verticalBarEdge strip (outside safeArea,
 * strictly centered on the outer camera & vertical status bar axis):
 *   - Top standalone circle: Back/Close button on secondary screens (Apple HIG)
 *   - Top capsule: active screen's vertical toolbar icon actions
 *   - Flexible vertical gap (per HIG: visually separates top & bottom bar groups)
 *   - Bottom capsule: icon-only Liquid Glass vertical tab bar with fluid sliding lens & haptics
 */
export const DuoVerticalBar = React.memo(function DuoVerticalBar({
  dockState,
  toolbarEntries,
  backAction,
  modeAction,
  hideTabsForNative = false,
}: {
  dockState: BottomDockState | null;
  toolbarEntries: Array<{ id: string; node: React.ReactNode; separate?: boolean }>;
  backAction?: VerticalBackAction | null;
  modeAction?: React.ReactNode | null;
  hideTabsForNative?: boolean;
}) {
  const palette = usePalette();
  const isDark = palette.name === 'dark';
  const duo = useDuoLayout();
  const { verticalBar, railPlacement, topBarInsets } = duo;

  const items = dockState?.items ?? [];
  const activeKey = dockState?.activeKey ?? '';
  const hiddenTabs = !dockState || dockState.hidden || items.length === 0;
  // Always display only the topmost/active screen's toolbar entry so screen/room transitions never stack two toolbars.
  const activeToolbar =
    toolbarEntries.length > 0 ? toolbarEntries[toolbarEntries.length - 1] : null;
  const hasToolbar = Boolean(activeToolbar);
  const hasModeAction = Boolean(modeAction);

  const rawBarWidth = verticalBar.width || 52;
  const barWidth = Math.max(44, Math.round(rawBarWidth));
  const barLeft = verticalBar.x + (rawBarWidth - barWidth) / 2;
  // Align top of vertical bar with FloatingTabHeader when there is no top-right camera/status bar (outer landscape),
  // while strictly honoring verticalBar.y pushed down by an expanded Dynamic Island / Live Activity.
  const barTop = Math.max(verticalBar.y, topBarInsets.top + 8);
  const barHeight = Math.max(96, verticalBar.height - (barTop - verticalBar.y));
  const innerSize = barWidth - BAR_PAD * 2;
  const separatedToolbarItems = useMemo(
    () => (activeToolbar?.separate ? flattenActionElements(activeToolbar.node) : []),
    [activeToolbar],
  );
  const useSeparateToolbarCircles = Boolean(
    activeToolbar?.separate && separatedToolbarItems.length > 0,
  );
  const toolbarCount = hasToolbar
    ? Math.max(
        1,
        useSeparateToolbarCircles
          ? separatedToolbarItems.length
          : countActionElements(activeToolbar?.node),
      )
    : 0;
  const baseBtnSize = Math.min(innerSize, 42);
  // Reserve actual bottom tab capsule height so expanded Dynamic Island only compresses gaps
  // when space is genuinely insufficient — and never overflows past the bottom edge on compact heights.
  const minTabReserve =
    !hiddenTabs && items.length > 0 ? items.length * 32 + BAR_PAD * 2 : 0;
  const idealTabReserve =
    !hiddenTabs && items.length > 0
      ? duo.isCompact && duo.isLandscape
        ? 236
        : items.length * 48 + 16
      : 0;
  const tabCapsuleReserve =
    !hiddenTabs && items.length > 0
      ? Math.min(idealTabReserve, Math.max(minTabReserve, Math.floor(barHeight * 0.56)))
      : 0;
  const availableTopSpace = Math.max(56, barHeight - tabCapsuleReserve - 8);
  const topGroupCount =
    (backAction ? 1 : 0) +
    (hasModeAction ? 1 : 0) +
    (hasToolbar ? (useSeparateToolbarCircles ? separatedToolbarItems.length : 1) : 0);
  const backButtonSize = barWidth;
  const modeButtonHeight = hasModeAction ? barWidth : 0;

  const fullToolbarH = hasToolbar
    ? useSeparateToolbarCircles
      ? separatedToolbarItems.length * barWidth
      : Math.max(barWidth, toolbarCount * baseBtnSize + Math.max(0, toolbarCount - 1) * 4 + BAR_PAD * 2)
    : 0;
  const neededFullH =
    (backAction ? backButtonSize : 0) +
    modeButtonHeight +
    fullToolbarH +
    Math.max(0, topGroupCount - 1) * 14;

  const tightToolbarH = hasToolbar
    ? useSeparateToolbarCircles
      ? separatedToolbarItems.length * barWidth
      : Math.max(barWidth, toolbarCount * baseBtnSize + Math.max(0, toolbarCount - 1) * 2 + 6)
    : 0;
  const neededTightH =
    (backAction ? backButtonSize : 0) +
    modeButtonHeight +
    tightToolbarH +
    Math.max(0, topGroupCount - 1) * 8;

  const needsGapCompression = neededFullH > availableTopSpace;
  const needsExtremeFit = hasToolbar && toolbarCount > 1 && neededTightH > availableTopSpace;
  const topGroupGap = needsExtremeFit ? 6 : needsGapCompression ? 8 : 14;
  const toolbarItemGap = needsExtremeFit ? 1 : needsGapCompression ? 2 : 4;
  const toolbarPadV = needsExtremeFit ? 2 : needsGapCompression ? 3 : BAR_PAD;

  const availForToolbarBody = Math.max(
    barWidth,
    availableTopSpace -
      (backAction ? backButtonSize : 0) -
      modeButtonHeight -
      Math.max(0, topGroupCount - 1) * topGroupGap,
  );
  const resolvedBtnSize =
    needsExtremeFit && !useSeparateToolbarCircles
      ? Math.min(
          baseBtnSize,
          Math.max(
            30,
            Math.floor(
              (availForToolbarBody - toolbarPadV * 2 - Math.max(0, toolbarCount - 1) * toolbarItemGap) /
                toolbarCount,
            ),
          ),
        )
      : baseBtnSize;

  const actionMetrics = useMemo(
    () => ({
      size: resolvedBtnSize,
      iconSize: resolvedBtnSize <= 32 ? 20 : resolvedBtnSize <= 36 ? 22 : 24,
    }),
    [resolvedBtnSize],
  );

  const targetToolbarH = hasToolbar
    ? useSeparateToolbarCircles
      ? separatedToolbarItems.length * barWidth +
        Math.max(0, separatedToolbarItems.length - 1) * topGroupGap
      : Math.max(
          barWidth,
          toolbarCount * actionMetrics.size +
            Math.max(0, toolbarCount - 1) * toolbarItemGap +
            toolbarPadV * 2,
        )
    : 0;

  // Adapt tab cell height cleanly when vertical space shrinks under an expanded Dynamic Island
  // so top & bottom capsules never overlap each other or overflow off-screen.
  const topSectionUsedH =
    targetToolbarH +
    (backAction ? backButtonSize + topGroupGap : 0) +
    (hasModeAction ? barWidth + topGroupGap : 0);
  const availForTabs = Math.max(
    items.length * 30,
    barHeight - topSectionUsedH - BAR_PAD * 2 - 6,
  );
  const cellSize = Math.min(
    innerSize,
    Math.max(30, Math.floor(availForTabs / Math.max(1, items.length))),
  );

  const activeIndex = Math.max(
    0,
    items.findIndex((it) => it.key === activeKey),
  );

  const posSV = useSharedValue(activeIndex * cellSize);
  const scaleXSV = useSharedValue(1);
  const scaleYSV = useSharedValue(1);
  const liftSV = useSharedValue(0);
  const draggingSV = useSharedValue(false);
  const cellStepSV = useSharedValue(cellSize);
  const countSV = useSharedValue(items.length);
  const idxSV = useSharedValue(activeIndex);
  const targetIdxSV = useSharedValue(activeIndex);
  const lastHoverSV = useSharedValue(-1);

  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const activeKeyRef = useRef(activeKey);
  activeKeyRef.current = activeKey;
  const onSelectRef = useRef(dockState?.onSelect);
  onSelectRef.current = dockState?.onSelect;
  const lastIdxRef = useRef(activeIndex);
  const lastCellRef = useRef(cellSize);

  useLayoutEffect(() => {
    cellStepSV.value = cellSize;
    countSV.value = items.length;
    idxSV.value = activeIndex;
    const changed =
      activeIndex !== lastIdxRef.current || Math.abs(lastCellRef.current - cellSize) > 0.5;
    lastIdxRef.current = activeIndex;
    lastCellRef.current = cellSize;
    targetIdxSV.value = activeIndex;
    if (!draggingSV.value && changed) {
      posSV.value = withTiming(activeIndex * cellSize, PILL_TIMING);
    }
  }, [activeIndex, cellSize, items.length, cellStepSV, countSV, draggingSV, idxSV, posSV, targetIdxSV]);

  const fireHaptic = useCallback(() => {
    triggerDuoSelectionHaptic();
  }, []);

  const commitIndex = useCallback((nextIdx: number) => {
    const target = itemsRef.current[nextIdx];
    if (!target || target.key === activeKeyRef.current) return;
    onSelectRef.current?.(target.key);
  }, []);

  const finishDrag = useCallback(
    (nextIdx: number, shouldCommit: boolean) => {
      setHoverIndex(null);
      if (shouldCommit) commitIndex(nextIdx);
    },
    [commitIndex],
  );

  // Tap-first + fluid Liquid Glass vertical slide:
  // Single taps always win immediately with zero lag; dragging >= 6pt activates
  // continuous 1:1 finger tracking with subtle lens magnification and Taptic ticks.
  const tabGesture = useMemo(() => {
    const tap = Gesture.Tap()
      .maxDistance(12)
      .maxDuration(350)
      .onEnd((e, success) => {
        'worklet';
        if (!success) return;
        const step = cellStepSV.value;
        const n = countSV.value;
        if (step <= 0 || n <= 0) return;
        const h = Math.min(n - 1, Math.max(0, Math.floor((e.y - BAR_PAD) / step)));
        if (h !== targetIdxSV.value) {
          targetIdxSV.value = h;
          posSV.value = withTiming(h * step, PILL_TIMING);
          runOnJS(fireHaptic)();
          runOnJS(commitIndex)(h);
        }
      });

    const pan = Gesture.Pan()
      .activeOffsetY([-6, 6])
      .failOffsetX([-18, 18])
      .maxPointers(1)
      .onStart((e) => {
        'worklet';
        const step = cellStepSV.value;
        const n = countSV.value;
        if (step <= 0 || n <= 1) return;
        const limit = (n - 1) * step;
        draggingSV.value = true;
        liftSV.value = withTiming(1, { duration: 80 });
        scaleXSV.value = withSpring(1.12, LENS_SPRING);
        scaleYSV.value = withSpring(1.14, LENS_SPRING);
        const clamped = Math.min(limit, Math.max(0, e.y - BAR_PAD - step / 2));
        posSV.value = clamped;
        const h = Math.min(n - 1, Math.max(0, Math.round(clamped / step)));
        lastHoverSV.value = h;
        runOnJS(setHoverIndex)(h);
        if (h !== idxSV.value) {
          runOnJS(fireHaptic)();
        }
      })
      .onUpdate((e) => {
        'worklet';
        const step = cellStepSV.value;
        const n = countSV.value;
        if (step <= 0 || n <= 1) return;
        const limit = (n - 1) * step;
        const raw = e.y - BAR_PAD - step / 2;
        let nextY = raw;
        if (raw < 0) nextY = raw * 0.2;
        else if (raw > limit) nextY = limit + (raw - limit) * 0.2;
        posSV.value = nextY;

        const speedFactor = Math.min(1, Math.abs(e.velocityY) / 1000);
        scaleYSV.value = 1.14 + speedFactor * 0.1;
        scaleXSV.value = 1.12 - speedFactor * 0.05;

        const h = Math.min(n - 1, Math.max(0, Math.round(Math.min(limit, Math.max(0, raw)) / step)));
        if (h !== lastHoverSV.value) {
          lastHoverSV.value = h;
          runOnJS(setHoverIndex)(h);
          runOnJS(fireHaptic)();
        }
      })
      .onEnd((e, success) => {
        'worklet';
        const step = cellStepSV.value;
        const n = countSV.value;
        draggingSV.value = false;
        liftSV.value = withTiming(0, { duration: 120 });
        scaleXSV.value = withTiming(1, PILL_TIMING);
        scaleYSV.value = withTiming(1, PILL_TIMING);
        lastHoverSV.value = -1;
        if (step <= 0 || n <= 0) {
          runOnJS(finishDrag)(idxSV.value, false);
          return;
        }
        const curIdx = idxSV.value;
        if (!success) {
          posSV.value = withTiming(curIdx * step, PILL_TIMING);
          runOnJS(finishDrag)(curIdx, false);
          return;
        }
        const limit = (n - 1) * step;
        const raw = e.y - BAR_PAD - step / 2;
        const clamped = Math.min(limit, Math.max(0, raw));
        const h = Math.min(n - 1, Math.max(0, Math.round(clamped / step)));
        targetIdxSV.value = h;
        posSV.value = withTiming(h * step, PILL_TIMING);
        runOnJS(finishDrag)(h, h !== curIdx);
      })
      .onFinalize(() => {
        'worklet';
        if (draggingSV.value) {
          draggingSV.value = false;
          liftSV.value = withTiming(0, { duration: 120 });
          scaleXSV.value = withTiming(1, PILL_TIMING);
          scaleYSV.value = withTiming(1, PILL_TIMING);
          lastHoverSV.value = -1;
          posSV.value = withTiming(idxSV.value * cellStepSV.value, PILL_TIMING);
          runOnJS(setHoverIndex)(null);
        }
      });

    return Gesture.Race(tap, pan);
  }, [
    cellStepSV,
    commitIndex,
    countSV,
    draggingSV,
    finishDrag,
    fireHaptic,
    idxSV,
    lastHoverSV,
    liftSV,
    posSV,
    scaleXSV,
    scaleYSV,
    targetIdxSV,
  ]);

  const indicatorAnimStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: posSV.value },
      { scaleX: scaleXSV.value },
      { scaleY: scaleYSV.value },
    ],
    shadowOpacity: 0.06 + liftSV.value * 0.16,
  }));

  const tabVisSV = useSharedValue(hiddenTabs ? 0 : 1);
  useEffect(() => {
    tabVisSV.value = withTiming(hiddenTabs ? 0 : 1, {
      duration: 175,
      easing: Easing.out(Easing.cubic),
    });
  }, [hiddenTabs, tabVisSV]);

  const tabContainerAnim = useAnimatedStyle(() => ({
    opacity: tabVisSV.value,
    transform: [{ scale: 0.92 + tabVisSV.value * 0.08 }],
  }));

  // GPU-composited inner icon transition when switching between screens/tabs with different
  // toolbar action counts; avoid animating layout height on LiquidGlassView inside
  // LiquidGlassContainer so iOS 26/27 UIGlassEffect never reallocates backdrop passes at 120Hz.
  const toolbarFadeSV = useSharedValue(1);
  const toolbarScaleSV = useSharedValue(1);
  const toolbarShiftYSV = useSharedValue(0);
  const activeToolbarId = activeToolbar?.id ?? '';
  const prevToolbarIdRef = useRef(activeToolbarId);
  const prevToolbarCountRef = useRef(toolbarCount);

  useEffect(() => {
    const idChanged =
      Boolean(prevToolbarIdRef.current) &&
      Boolean(activeToolbarId) &&
      prevToolbarIdRef.current !== activeToolbarId;
    const countChanged =
      prevToolbarCountRef.current > 0 &&
      toolbarCount > 0 &&
      prevToolbarCountRef.current !== toolbarCount;
    if (idChanged || countChanged) {
      const growing = toolbarCount >= prevToolbarCountRef.current;
      toolbarFadeSV.value = 0.18;
      toolbarFadeSV.value = withTiming(1, {
        duration: 185,
        easing: Easing.out(Easing.cubic),
      });
      toolbarScaleSV.value = 0.86;
      toolbarScaleSV.value = withSpring(1, MORPH_SPRING);
      toolbarShiftYSV.value = growing ? 6 : -6;
      toolbarShiftYSV.value = withSpring(0, MORPH_SPRING);
    } else {
      toolbarFadeSV.value = 1;
      toolbarScaleSV.value = 1;
      toolbarShiftYSV.value = 0;
    }
    prevToolbarIdRef.current = activeToolbarId;
    prevToolbarCountRef.current = toolbarCount;
  }, [activeToolbarId, toolbarCount, toolbarFadeSV, toolbarScaleSV, toolbarShiftYSV]);

  const toolbarFadeStyle = useAnimatedStyle(() => ({
    opacity: toolbarFadeSV.value,
    transform: [{ translateY: toolbarShiftYSV.value }, { scale: toolbarScaleSV.value }],
  }));

  if (railPlacement === 'bottom' || verticalBar.width <= 0 || verticalBar.height <= 0) {
    return null;
  }

  const litIndex = hoverIndex ?? activeIndex;
  const capsuleRadius = barWidth / 2;
  const useNativeLiquidGlass = Platform.OS === 'ios';

  const toolbarContent = activeToolbar ? (
    <VerticalBarActionContext.Provider value={actionMetrics}>
      <Reanimated.View
        style={[
          styles.toolbarStack,
          { gap: toolbarItemGap },
          toolbarFadeStyle,
        ]}
      >
        {activeToolbar.node}
      </Reanimated.View>
    </VerticalBarActionContext.Provider>
  ) : null;

  const tabTrackHeight = items.length * cellSize + BAR_PAD * 2;
  const tabBarInner = (
    <View style={[styles.tabOverlayHost, { width: barWidth, height: tabTrackHeight }]}>
      <Reanimated.View
        pointerEvents="none"
        style={[
          styles.activePill,
          {
            width: innerSize,
            height: cellSize,
            borderRadius: innerSize / 2,
            backgroundColor: useNativeLiquidGlass
              ? hoverIndex !== null
                ? isDark
                  ? 'rgba(255,255,255,0.22)'
                  : 'rgba(255,255,255,0.42)'
                : isDark
                  ? 'rgba(255,255,255,0.18)'
                  : 'rgba(255,255,255,0.56)'
              : hoverIndex !== null
                ? isDark
                  ? 'rgba(255,255,255,0.11)'
                  : 'rgba(255,255,255,0.62)'
                : isDark
                  ? 'rgba(255,255,255,0.18)'
                  : 'rgba(255,255,255,0.82)',
            borderColor: useNativeLiquidGlass
              ? isDark
                ? 'rgba(255,255,255,0.28)'
                : 'rgba(255,255,255,0.82)'
              : isDark
                ? 'rgba(255,255,255,0.20)'
                : 'rgba(255,255,255,0.9)',
          },
          indicatorAnimStyle,
        ]}
      />
      {items.map((item, i) => (
        <VerticalTabCell
          key={item.key}
          item={item}
          active={i === litIndex}
          hovered={hoverIndex === i}
          size={cellSize}
        />
      ))}
    </View>
  );

  return (
    <View
      pointerEvents="box-none"
      style={[
        styles.column,
        {
          left: barLeft,
          top: barTop,
          width: barWidth,
          height: barHeight,
        },
      ]}
    >
      {/* Top group: Standalone Back circle + optional standalone Mode capsule + morphing toolbar capsule.
          Wrap in LiquidGlassContainer on iOS 26+ so adjacent glass pills fuse organically. */}
      {(() => {
        const topGroupChildren = (
          <>
            {backAction ? (
              useNativeLiquidGlass ? (
                <Pressable
                  onPress={() => {
                    triggerDuoSelectionHaptic();
                    backAction.onPress();
                  }}
                  hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                  accessibilityRole="button"
                  accessibilityLabel={backAction.accessibilityLabel}
                >
                  <View style={[styles.capsuleShadow, { borderRadius: backButtonSize / 2 }]}>
                    <LiquidGlassView
                      variant="regular"
                      interactive
                      borderRadius={backButtonSize / 2}
                      style={[
                        styles.backCircle,
                        { width: backButtonSize, height: backButtonSize, overflow: 'visible' },
                      ]}
                    >
                      <MaterialCommunityIcons
                        name={backAction.icon || 'chevron-left'}
                        size={24}
                        color={backAction.iconColor || palette.label}
                      />
                    </LiquidGlassView>
                  </View>
                </Pressable>
              ) : (
                <ScalePressable
                  onPress={() => {
                    triggerDuoSelectionHaptic();
                    backAction.onPress();
                  }}
                  pressedScale={0.92}
                  hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                  accessibilityRole="button"
                  accessibilityLabel={backAction.accessibilityLabel}
                >
                  <GlassSurface
                    role="bar"
                    radius={capsuleRadius}
                    style={[
                      styles.backCircle,
                      styles.capsuleShadow,
                      { width: barWidth, height: barWidth },
                    ]}
                  >
                    <MaterialCommunityIcons
                      name={backAction.icon || 'chevron-left'}
                      size={24}
                      color={backAction.iconColor || palette.label}
                    />
                  </GlassSurface>
                </ScalePressable>
              )
            ) : null}

            {hasModeAction ? (
              useNativeLiquidGlass ? (
                <View style={[styles.capsuleShadow, { borderRadius: capsuleRadius }]}>
                  <LiquidGlassView
                    variant="regular"
                    interactive
                    borderRadius={capsuleRadius}
                    style={[
                      styles.liquidCapsule,
                      { width: barWidth, minHeight: barWidth, justifyContent: 'center', overflow: 'visible' },
                    ]}
                  >
                    {modeAction}
                  </LiquidGlassView>
                </View>
              ) : (
                <GlassSurface
                  role="bar"
                  radius={capsuleRadius}
                  style={[styles.capsule, styles.capsuleShadow, { width: barWidth }]}
                >
                  {modeAction}
                </GlassSurface>
              )
            ) : null}

            {hasToolbar ? (
              useSeparateToolbarCircles ? (
                <VerticalBarActionContext.Provider value={actionMetrics}>
                  {separatedToolbarItems.map((actionEl, idx) =>
                    useNativeLiquidGlass ? (
                      <View
                        key={actionEl.key ?? `sep-${idx}`}
                        style={[styles.capsuleShadow, { borderRadius: backButtonSize / 2 }]}
                      >
                        <LiquidGlassView
                          variant="regular"
                          interactive
                          borderRadius={backButtonSize / 2}
                          style={[
                            styles.backCircle,
                            { width: backButtonSize, height: backButtonSize, overflow: 'visible' },
                          ]}
                        >
                          {actionEl}
                        </LiquidGlassView>
                      </View>
                    ) : (
                      <GlassSurface
                        key={actionEl.key ?? `sep-${idx}`}
                        role="bar"
                        radius={capsuleRadius}
                        style={[
                          styles.backCircle,
                          styles.capsuleShadow,
                          { width: barWidth, height: barWidth },
                        ]}
                      >
                        {actionEl}
                      </GlassSurface>
                    ),
                  )}
                </VerticalBarActionContext.Provider>
              ) : useNativeLiquidGlass ? (
                <View
                  style={[
                    styles.capsuleShadow,
                    styles.toolbarMorphShell,
                    {
                      width: barWidth,
                      height: targetToolbarH > 0 ? targetToolbarH : barWidth,
                      borderRadius: capsuleRadius,
                    },
                  ]}
                >
                  <LiquidGlassView
                    variant="regular"
                    interactive
                    borderRadius={capsuleRadius}
                    style={{
                      width: barWidth,
                      height: targetToolbarH > 0 ? targetToolbarH : barWidth,
                      overflow: 'visible',
                    }}
                  >
                    <View
                      style={[
                        styles.toolbarMorphClip,
                        {
                          borderRadius: capsuleRadius,
                          paddingVertical: toolbarPadV,
                          paddingHorizontal: BAR_PAD,
                        },
                      ]}
                    >
                      {toolbarContent}
                    </View>
                  </LiquidGlassView>
                </View>
              ) : (
                <GlassSurface
                  role="bar"
                  radius={capsuleRadius}
                  style={[styles.capsule, styles.capsuleShadow, { width: barWidth }]}
                >
                  {toolbarContent}
                </GlassSurface>
              )
            ) : null}
          </>
        );

        if (useNativeLiquidGlass) {
          return (
            <LiquidGlassContainer
              spacing={12}
              pointerEvents="box-none"
              style={[styles.topGroup, { gap: topGroupGap }]}
            >
              {topGroupChildren}
            </LiquidGlassContainer>
          );
        }
        return (
          <View pointerEvents="box-none" style={[styles.topGroup, { gap: topGroupGap }]}>
            {topGroupChildren}
          </View>
        );
      })()}

      {/* Flexible spacer between top toolbar actions & bottom tab bar (Apple HIG) */}
      <View pointerEvents="none" style={styles.spacer} />

      {/* Bottom group: Icon-only vertical Liquid Glass tab bar (omitted when native UITabBarController is active) */}
      {items.length > 0 && !hideTabsForNative ? (
        useNativeLiquidGlass ? (
          hiddenTabs ? null : (
            <GestureDetector gesture={tabGesture}>
              <View
                style={[
                  styles.capsuleShadow,
                  styles.tabOuterOverflow,
                  { width: barWidth, height: tabTrackHeight, borderRadius: capsuleRadius },
                ]}
              >
                <LiquidGlassView
                  variant="regular"
                  interactive
                  borderRadius={capsuleRadius}
                  style={StyleSheet.absoluteFill}
                />
                {tabBarInner}
              </View>
            </GestureDetector>
          )
        ) : (
          <Reanimated.View
            pointerEvents={hiddenTabs ? 'none' : 'auto'}
            accessibilityElementsHidden={hiddenTabs}
            importantForAccessibility={hiddenTabs ? 'no-hide-descendants' : 'auto'}
            style={tabContainerAnim}
          >
            <GestureDetector gesture={tabGesture}>
              <GlassSurface
                role="bar"
                radius={capsuleRadius}
                frostedOnly={hiddenTabs}
                style={[styles.capsule, styles.capsuleShadow, { width: barWidth }]}
              >
                {tabBarInner}
              </GlassSurface>
            </GestureDetector>
          </Reanimated.View>
        )
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  column: {
    position: 'absolute',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 30,
  },
  topGroup: {
    flexDirection: 'column',
    alignItems: 'center',
    gap: 14,
  },
  toolbarMorphShell: {
    overflow: 'visible',
  },
  toolbarMorphClip: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  backCircle: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  spacer: {
    flex: 1,
    minHeight: 8,
  },
  capsule: {
    flexDirection: 'column',
    alignItems: 'center',
    paddingVertical: BAR_PAD,
    paddingHorizontal: BAR_PAD,
    overflow: 'hidden',
  },
  liquidCapsule: {
    flexDirection: 'column',
    alignItems: 'center',
    paddingVertical: BAR_PAD,
    paddingHorizontal: BAR_PAD,
  },
  tabOuterOverflow: {
    overflow: 'visible',
  },
  tabOverlayHost: {
    flexDirection: 'column',
    alignItems: 'center',
    paddingVertical: BAR_PAD,
    paddingHorizontal: BAR_PAD,
    overflow: 'visible',
  },
  capsuleShadow: {
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.12,
        shadowRadius: 14,
      },
      default: null,
    }),
  },
  toolbarStack: {
    flexDirection: 'column',
    alignItems: 'center',
    gap: 4,
  },
  activePill: {
    position: 'absolute',
    top: BAR_PAD,
    left: BAR_PAD,
    borderCurve: 'continuous',
    borderWidth: 1,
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
  tabCell: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabIconWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeDot: {
    position: 'absolute',
    top: -2,
    right: -4,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#FF3B30',
    borderWidth: 1.5,
  },
});
