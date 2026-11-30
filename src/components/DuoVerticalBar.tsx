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
import { LiquidGlassView } from 'react-native-liquid-glassmorphism';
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
  toolbarEntries: Array<{ id: string; node: React.ReactNode }>;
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
  // Align top of vertical bar with FloatingTabHeader when there is no top-right camera/status bar (outer landscape).
  const barTop = Math.max(verticalBar.y, topBarInsets.top + 8);
  const barHeight = Math.max(120, verticalBar.height - (barTop - verticalBar.y));
  const innerSize = barWidth - BAR_PAD * 2;
  // Reserve space for the bottom native/RN tab capsule (and its system bottom inset on Duo outer
  // landscape) so the top back circle + toolbar capsule NEVER collide with the 4-tab bar.
  const tabCapsuleReserve =
    !hiddenTabs && items.length > 0
      ? duo.isCompact && duo.isLandscape
        ? 258
        : items.length * 52 + 20
      : 0;
  const availForTopGroup = Math.max(110, barHeight - tabCapsuleReserve - 10);
  const availForToolbar = availForTopGroup - (backAction ? 44 : 0);
  // Only compress toolbar buttons when backAction + toolbar share a tight rail (e.g., outer portrait).
  // On outer landscape, the Back button moves inline next to the header title so the 3-button capsule
  // keeps its full original size & spacing without colliding with the bottom 4-tab bar.
  const ultraTightTopRail = hasToolbar && availForToolbar < 128;
  const compactTopRail = !ultraTightTopRail && hasToolbar && availForToolbar < 148;
  const backButtonSize = ultraTightTopRail
    ? Math.min(barWidth, 38)
    : compactTopRail
      ? Math.min(barWidth, 44)
      : barWidth;
  const actionMetrics = useMemo(
    () => ({
      size: ultraTightTopRail
        ? Math.min(innerSize, 32)
        : compactTopRail
          ? Math.min(innerSize, 38)
          : Math.min(innerSize, 42),
      iconSize: ultraTightTopRail ? 22 : compactTopRail ? 23 : 24,
    }),
    [ultraTightTopRail, compactTopRail, innerSize],
  );
  // Adapt tab cell height if vertical space is tight (e.g., short landscape outer screen).
  const availForTabs = Math.max(
    140,
    barHeight -
      (hasToolbar ? (ultraTightTopRail ? 116 : compactTopRail ? 148 : 164) : 0) -
      (backAction ? backButtonSize + (ultraTightTopRail ? 6 : 8) : 0) -
      (hasModeAction ? barWidth + 10 : 0) -
      BAR_PAD * 2,
  );
  const cellSize = Math.min(
    innerSize,
    Math.max(36, Math.floor(availForTabs / Math.max(1, items.length))),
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

  // Smoothly cross-fade toolbar icons when switching screens without using Reanimated
  // entering/exiting LayoutAnimations (which interfere with iOS 26 UIGlassEffect mounting).
  const toolbarFadeSV = useSharedValue(1);
  const activeToolbarId = activeToolbar?.id ?? '';
  const prevToolbarIdRef = useRef(activeToolbarId);
  useEffect(() => {
    if (prevToolbarIdRef.current && activeToolbarId && prevToolbarIdRef.current !== activeToolbarId) {
      toolbarFadeSV.value = 0.25;
      toolbarFadeSV.value = withTiming(1, {
        duration: 150,
        easing: Easing.out(Easing.cubic),
      });
    } else {
      toolbarFadeSV.value = 1;
    }
    prevToolbarIdRef.current = activeToolbarId;
  }, [activeToolbarId, toolbarFadeSV]);

  const toolbarFadeStyle = useAnimatedStyle(() => ({
    opacity: toolbarFadeSV.value,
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
          compactTopRail && styles.toolbarStackCompact,
          ultraTightTopRail && styles.toolbarStackTight,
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
      {/* Top group: Standalone Back circle + optional standalone Mode capsule + toolbar capsule.
          Never mount LiquidGlassView inside an initial opacity:0 wrapper (Reanimated FadeIn) because
          iOS 26 UIGlassEffect skips its initial backdrop pass when mounted at alpha=0. */}
      <View
        pointerEvents="box-none"
        style={[
          styles.topGroup,
          compactTopRail && styles.topGroupCompact,
          ultraTightTopRail && styles.topGroupTight,
        ]}
      >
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
                    size={ultraTightTopRail ? 21 : compactTopRail ? 23 : 24}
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
                style={[styles.liquidCapsule, { width: barWidth, overflow: 'visible' }]}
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
          useNativeLiquidGlass ? (
            <View style={[styles.capsuleShadow, { borderRadius: capsuleRadius }]}>
              <LiquidGlassView
                variant="regular"
                interactive
                borderRadius={capsuleRadius}
                style={[
                  styles.liquidCapsule,
                  ultraTightTopRail && styles.liquidCapsuleTight,
                  { width: barWidth, overflow: 'visible' },
                ]}
              >
                {toolbarContent}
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
      </View>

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
  topGroupCompact: {
    gap: 10,
  },
  topGroupTight: {
    gap: 5,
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
  liquidCapsuleTight: {
    paddingVertical: 2,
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
    gap: 6,
  },
  toolbarStackCompact: {
    gap: 2,
  },
  toolbarStackTight: {
    gap: 0,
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
