import React, { useEffect, useRef } from 'react';
import { Platform, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { LiquidGlassContainer, LiquidGlassView } from 'react-native-liquid-glassmorphism';
import Reanimated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { computeDuoStageInsets, useDuoLayout } from '../hooks/useDuoLayout';
import { useBottomDockVisible } from './DockPortal';
import { GlassSurface } from './GlassSurface';
import { ScalePressable } from './Motion';
import { type NativeLiquidMenuTriggerProps } from './NativeLiquidMenu';
import { useAccessibilityPrefs } from '../hooks/useAccessibilityPrefs';
import { usePalette } from '../theme';

export const FLOATING_BAR_HEIGHT = 44;
const RIGHT_MORPH_SPRING = { damping: 22, stiffness: 340, mass: 0.72 } as const;

function isNativeMenuTriggerElement(el: React.ReactElement): boolean {
  const t = el.type as { isNativeLiquidMenuTrigger?: boolean; displayName?: string } | undefined;
  return Boolean(t?.isNativeLiquidMenuTrigger || t?.displayName === 'NativeLiquidMenuTrigger');
}

function flattenRightActionElements(node: React.ReactNode): React.ReactElement[] {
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

export interface TopDockEntry {
  id: string;
  left?: React.ReactNode;
  onLeftPress?: () => void;
  leftAccessibilityLabel?: string;
  leftIsland?: React.ReactNode;
  leftStyle?: StyleProp<ViewStyle>;
  leftFlush?: boolean;
  right?: React.ReactNode;
  frostedOnly?: boolean;
  topFade?: boolean;
  hidden?: boolean;
  style?: StyleProp<ViewStyle>;
}

/**
 * 顶部浮动栏持久化宿主视图：保持左右玻璃胶囊在主标签切换时不销毁重挂，
 * 消除切 Tab 时 Reanimated 0->1 淡入空窗与 Android BlurView 重启导致的白闪。
 */
export const FloatingTopDockBar = React.memo(function FloatingTopDockBar({
  entry,
}: {
  entry: TopDockEntry;
}) {
  const duo = useDuoLayout();
  const dockVisible = useBottomDockVisible();
  const stageInsets = computeDuoStageInsets(duo, dockVisible);
  const { topBarInsets, railPlacement } = duo;
  const palette = usePalette();
  const isDark = palette.name === 'dark';
  const { reduceMotion, reduceTransparency } = useAccessibilityPrefs();
  const isVerticalBar = railPlacement !== 'bottom';
  const isSlabIphone = Platform.OS === 'ios' && !duo.isUnfolded && !isVerticalBar;
  const isCompactVerticalBar = Platform.OS === 'ios' && duo.isCompact && isVerticalBar;
  const baseSidePad = isSlabIphone || isCompactVerticalBar ? 16 : 12;
  const topPadLeft = Math.max(
    stageInsets.left > 0 ? stageInsets.left + (isCompactVerticalBar ? 16 : 12) : baseSidePad,
    topBarInsets.left > 0 ? topBarInsets.left + 8 : baseSidePad,
  );
  const topPadRight = Math.max(
    stageInsets.right > 0 ? stageInsets.right + 12 : baseSidePad,
    topBarInsets.right > 0 ? topBarInsets.right + 8 : baseSidePad,
  );
  const hidden = Boolean(entry.hidden);
  const useFrosted = Boolean(entry.frostedOnly);
  const frostedOnly = useFrosted || (Platform.OS === 'android' && hidden);
  const visible = !hidden;
  const dockOpacity = useSharedValue(visible ? 1 : 0);
  const showHorizontalRight = Boolean(entry.right && !isVerticalBar);
  const flatRightActions = showHorizontalRight ? flattenRightActionElements(entry.right) : [];
  const iosHasMenuAction =
    Platform.OS === 'ios' &&
    !reduceTransparency &&
    flatRightActions.some(isNativeMenuTriggerElement);
  const iosRegularRightActions = iosHasMenuAction
    ? flatRightActions.filter((el) => !isNativeMenuTriggerElement(el))
    : flatRightActions;
  const iosMenuRightActions = iosHasMenuAction
    ? flatRightActions.filter(isNativeMenuTriggerElement)
    : [];
  const rightActionCount = showHorizontalRight
    ? Math.max(1, iosRegularRightActions.length || flatRightActions.length)
    : 0;
  const targetRightW = showHorizontalRight
    ? Math.max(
        FLOATING_BAR_HEIGHT,
        iosRegularRightActions.length * 36 + Math.max(0, iosRegularRightActions.length - 1) * 4 + 8,
      )
    : FLOATING_BAR_HEIGHT;
  const rightFadeSV = useSharedValue(1);
  const rightScaleSV = useSharedValue(1);
  const prevEntryIdRef = useRef(entry.id);
  const prevRightCountRef = useRef(rightActionCount);
  const outerContourColor = reduceTransparency
    ? palette.separator
    : isDark
      ? 'rgba(0,0,0,0.44)'
      : 'rgba(20,24,42,0.10)';
  const innerRimColor = reduceTransparency
    ? palette.separator
    : isDark
      ? 'rgba(255,255,255,0.22)'
      : 'rgba(255,255,255,0.92)';

  useEffect(() => {
    const changed =
      (Boolean(prevEntryIdRef.current) && prevEntryIdRef.current !== entry.id) ||
      (prevRightCountRef.current > 0 &&
        rightActionCount > 0 &&
        prevRightCountRef.current !== rightActionCount);
    if (showHorizontalRight && changed && !reduceMotion) {
      rightFadeSV.value = 0.2;
      rightFadeSV.value = withTiming(1, { duration: 185, easing: Easing.out(Easing.cubic) });
      rightScaleSV.value = 0.88;
      rightScaleSV.value = withSpring(1, RIGHT_MORPH_SPRING);
    } else {
      rightFadeSV.value = 1;
      rightScaleSV.value = 1;
    }
    prevEntryIdRef.current = entry.id;
    prevRightCountRef.current = rightActionCount;
  }, [entry.id, reduceMotion, rightActionCount, showHorizontalRight, rightFadeSV, rightScaleSV]);

  const rightInnerAnimStyle = useAnimatedStyle(() => ({
    opacity: rightFadeSV.value,
    transform: [{ scale: rightScaleSV.value }],
  }));

  useEffect(() => {
    if (reduceMotion) {
      dockOpacity.value = visible ? 1 : 0;
      return;
    }
    dockOpacity.value = withTiming(visible ? 1 : 0, {
      duration: 130,
      easing: Easing.out(Easing.cubic),
    });
  }, [visible, dockOpacity, reduceMotion]);

  const overlayAnimStyle = useAnimatedStyle(() => ({
    opacity: dockOpacity.value,
  }));

  const leftGlassStyle = [
    styles.leftGlass,
    entry.leftFlush ? styles.leftGlassFlush : null,
    Platform.OS !== 'ios' ? { borderColor: innerRimColor } : null,
    entry.leftStyle,
  ];

  const leftNode = entry.leftIsland ? (
    <View
      style={[
        styles.islandShadow,
        Platform.OS !== 'ios' ? { borderColor: outerContourColor } : null,
      ]}
    >
      {entry.leftIsland}
    </View>
  ) : entry.left ? (
    entry.onLeftPress ? (
      Platform.OS === 'ios' ? (
        <Pressable
          onPress={entry.onLeftPress}
          hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
          accessibilityRole="button"
          accessibilityLabel={entry.leftAccessibilityLabel}
          style={[styles.leftPressWrap, styles.islandShadow]}
        >
          <GlassSurface
            role="bar"
            radius={FLOATING_BAR_HEIGHT / 2}
            style={leftGlassStyle}
          >
            {entry.left}
          </GlassSurface>
        </Pressable>
      ) : (
        <ScalePressable
          onPress={entry.onLeftPress}
          pressedScale={0.96}
          hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
          accessibilityRole="button"
          accessibilityLabel={entry.leftAccessibilityLabel}
          style={[styles.leftPressWrap, styles.islandShadow, { borderColor: outerContourColor }]}
        >
          <GlassSurface
            role="dock"
            radius={FLOATING_BAR_HEIGHT / 2}
            frostedOnly={frostedOnly}
            style={leftGlassStyle}
          >
            {entry.left}
          </GlassSurface>
        </ScalePressable>
      )
    ) : Platform.OS === 'ios' && !entry.leftFlush && !entry.leftStyle ? (
      <View style={styles.plainTitleWrap}>{entry.left}</View>
    ) : Platform.OS === 'ios' ? (
      <GlassSurface
        role="bar"
        radius={FLOATING_BAR_HEIGHT / 2}
        style={[leftGlassStyle, styles.islandShadow]}
      >
        {entry.left}
      </GlassSurface>
    ) : (
      <View style={[styles.leftPressWrap, styles.islandShadow, { borderColor: outerContourColor }]}>
        <GlassSurface
          role="dock"
          radius={FLOATING_BAR_HEIGHT / 2}
          frostedOnly={frostedOnly}
          style={leftGlassStyle}
        >
          {entry.left}
        </GlassSurface>
      </View>
    )
  ) : (
    <View />
  );

  const rowNode = (
    <View
      pointerEvents="box-none"
      style={[
        styles.row,
        {
          paddingTop: topBarInsets.top + 8,
          paddingLeft: topPadLeft,
          paddingRight: topPadRight,
        },
      ]}
    >
      {leftNode}
      {showHorizontalRight ? (
        Platform.OS === 'ios' && !reduceTransparency ? (
          iosHasMenuAction ? (
            <View style={styles.iosRightCluster}>
              {iosRegularRightActions.length > 0 ? (
                <View style={[styles.islandShadow, styles.rightMorphShell, { width: targetRightW }]}>
                  <LiquidGlassView
                    variant="regular"
                    interactive
                    borderRadius={FLOATING_BAR_HEIGHT / 2}
                    style={styles.rightMorphGlass}
                  >
                    <View style={styles.rightMorphClip}>
                      <Reanimated.View style={[styles.rightMorphRow, rightInnerAnimStyle]}>
                        {iosRegularRightActions}
                      </Reanimated.View>
                    </View>
                  </LiquidGlassView>
                </View>
              ) : null}
              {iosMenuRightActions.map((menuEl, idx) => {
                const trigger = menuEl as React.ReactElement<NativeLiquidMenuTriggerProps>;
                return React.cloneElement(trigger, {
                  key: trigger.key ?? `top-menu-${idx}`,
                  nativeGlass: true,
                  style: [styles.iosMenuCircleTrigger, trigger.props.style],
                  children: (
                    <View pointerEvents="none" style={styles.iosMenuCircleGlass}>
                      {trigger.props.children}
                    </View>
                  ),
                });
              })}
            </View>
          ) : (
            <View style={[styles.islandShadow, styles.rightMorphShell, { width: targetRightW }]}>
              <LiquidGlassView
                variant="regular"
                interactive
                borderRadius={FLOATING_BAR_HEIGHT / 2}
                style={styles.rightMorphGlass}
              >
                <View style={styles.rightMorphClip}>
                  <Reanimated.View style={[styles.rightMorphRow, rightInnerAnimStyle]}>
                    {entry.right}
                  </Reanimated.View>
                </View>
              </LiquidGlassView>
            </View>
          )
        ) : (
          <View
            style={[
              styles.islandShadow,
              Platform.OS !== 'ios' ? { borderColor: outerContourColor } : null,
            ]}
          >
            <GlassSurface
              role={Platform.OS === 'ios' ? 'bar' : 'dock'}
              radius={FLOATING_BAR_HEIGHT / 2}
              frostedOnly={frostedOnly}
              style={[
                styles.rightGlass,
                Platform.OS !== 'ios' ? { borderColor: innerRimColor } : null,
              ]}
            >
              {entry.right}
            </GlassSurface>
          </View>
        )
      ) : null}
    </View>
  );

  const topFadeNode = entry.topFade ? (
    <LinearGradient
      pointerEvents="none"
      colors={
        isDark
          ? ['rgba(11,11,15,0.92)', 'rgba(11,11,15,0.62)', 'rgba(11,11,15,0)']
          : ['rgba(239,238,245,0.95)', 'rgba(239,238,245,0.70)', 'rgba(239,238,245,0)']
      }
      locations={[0, 0.58, 1]}
      style={[styles.topFadeMask, { height: topBarInsets.top + 74 }]}
    />
  ) : null;

  if (Platform.OS === 'ios') {
    if (!visible) return null;
    return (
      <View
        pointerEvents="box-none"
        style={[styles.overlay, { height: topBarInsets.top + 68 }, entry.style]}
      >
        {topFadeNode}
        <LiquidGlassContainer spacing={12}>{rowNode}</LiquidGlassContainer>
      </View>
    );
  }

  return (
    <Reanimated.View
      pointerEvents={visible ? 'box-none' : 'none'}
      accessibilityElementsHidden={!visible}
      importantForAccessibility={visible ? 'yes' : 'no-hide-descendants'}
      style={[styles.overlay, { height: topBarInsets.top + 68 }, overlayAnimStyle, entry.style]}
    >
      {topFadeNode}
      {rowNode}
    </Reanimated.View>
  );
});

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 20,
  },
  topFadeMask: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    gap: 10,
  },
  islandShadow: {
    borderRadius: FLOATING_BAR_HEIGHT / 2,
    borderCurve: 'continuous',
    borderWidth: Platform.OS === 'ios' ? 0 : StyleSheet.hairlineWidth,
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.09,
        shadowRadius: 14,
      },
      android: null,
      default: null,
    }),
  },
  leftPressWrap: {
    flexShrink: 1,
    maxWidth: '72%',
  },
  leftGlass: {
    height: FLOATING_BAR_HEIGHT,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
  },
  leftGlassFlush: {
    paddingHorizontal: 0,
    overflow: 'hidden',
  },
  plainTitleWrap: {
    minHeight: FLOATING_BAR_HEIGHT,
    paddingHorizontal: 4,
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
  },
  rightGlass: {
    height: FLOATING_BAR_HEIGHT,
    paddingHorizontal: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  rightMorphShell: {
    height: FLOATING_BAR_HEIGHT,
    overflow: 'visible',
  },
  rightMorphGlass: {
    width: '100%',
    height: FLOATING_BAR_HEIGHT,
    overflow: 'visible',
  },
  rightMorphClip: {
    flex: 1,
    borderRadius: FLOATING_BAR_HEIGHT / 2,
    borderCurve: 'continuous',
    paddingHorizontal: 4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  rightMorphRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  iosRightCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  iosMenuCircleTrigger: {
    width: FLOATING_BAR_HEIGHT,
    height: FLOATING_BAR_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iosMenuCircleGlass: {
    width: FLOATING_BAR_HEIGHT,
    height: FLOATING_BAR_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
