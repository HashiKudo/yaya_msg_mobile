import React, { useEffect } from 'react';
import { Platform, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { LiquidGlassContainer } from 'react-native-liquid-glassmorphism';
import Reanimated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { computeDuoStageInsets, useDuoLayout } from '../hooks/useDuoLayout';
import { useBottomDockVisible } from './DockPortal';
import { GlassSurface } from './GlassSurface';
import { ScalePressable } from './Motion';

export const FLOATING_BAR_HEIGHT = 44;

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
  const isVerticalBar = railPlacement !== 'bottom';
  const topPadLeft = Math.max(
    stageInsets.left > 0 ? stageInsets.left + 12 : 12,
    topBarInsets.left > 0 ? topBarInsets.left + 8 : 12,
  );
  const topPadRight = Math.max(
    stageInsets.right > 0 ? stageInsets.right + 12 : 12,
    topBarInsets.right > 0 ? topBarInsets.right + 8 : 12,
  );
  const hidden = Boolean(entry.hidden);
  const useFrosted = Boolean(entry.frostedOnly || hidden);
  const visible = !hidden;
  const dockOpacity = useSharedValue(visible ? 1 : 0);

  useEffect(() => {
    dockOpacity.value = withTiming(visible ? 1 : 0, {
      duration: 130,
      easing: Easing.out(Easing.cubic),
    });
  }, [visible, dockOpacity]);

  const overlayAnimStyle = useAnimatedStyle(() => ({
    opacity: dockOpacity.value,
  }));

  const leftGlassStyle = [
    styles.leftGlass,
    entry.leftFlush ? styles.leftGlassFlush : null,
    entry.leftStyle,
  ];

  const leftNode = entry.leftIsland ? (
    <View style={styles.islandShadow}>{entry.leftIsland}</View>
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
            frostedOnly={useFrosted}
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
          style={[styles.leftPressWrap, styles.islandShadow]}
        >
          <GlassSurface
            role="bar"
            radius={FLOATING_BAR_HEIGHT / 2}
            frostedOnly={useFrosted}
            style={leftGlassStyle}
          >
            {entry.left}
          </GlassSurface>
        </ScalePressable>
      )
    ) : Platform.OS === 'ios' && !entry.leftFlush && !entry.leftStyle ? (
      <View style={styles.plainTitleWrap}>{entry.left}</View>
    ) : (
      <GlassSurface
        role="bar"
        radius={FLOATING_BAR_HEIGHT / 2}
        frostedOnly={useFrosted}
        style={[leftGlassStyle, styles.islandShadow]}
      >
        {entry.left}
      </GlassSurface>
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
      {entry.right && !isVerticalBar ? (
        <GlassSurface
          role="bar"
          radius={FLOATING_BAR_HEIGHT / 2}
          frostedOnly={useFrosted}
          style={[styles.rightGlass, styles.islandShadow]}
        >
          {entry.right}
        </GlassSurface>
      ) : null}
    </View>
  );

  if (Platform.OS === 'ios') {
    if (!visible) return null;
    return (
      <View
        pointerEvents="box-none"
        style={[styles.overlay, { height: topBarInsets.top + 68 }, entry.style]}
      >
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
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.08,
        shadowRadius: 12,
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
});
