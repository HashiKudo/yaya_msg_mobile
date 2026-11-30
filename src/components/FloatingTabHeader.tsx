import React, {
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Platform, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { LiquidGlassContainer } from 'react-native-liquid-glassmorphism';
import { useIsFocused } from '@react-navigation/native';
import MaterialCommunityIcons from 'react-native-vector-icons/MaterialCommunityIcons';
import Reanimated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { computeDuoStageInsets, useDuoLayout } from '../hooks/useDuoLayout';
import { fontFamily, usePalette } from '../theme';
import {
  removeTopDockEntry,
  removeVerticalToolbarEntry,
  setTopDockEntry,
  setVerticalToolbarEntry,
  useBottomDockVisible,
  VerticalBarActionContext,
} from './DockPortal';
import { GlassSurface } from './GlassSurface';
import { ScalePressable } from './Motion';
import { NetworkImage } from './NetworkImage';
import { AVATAR_THUMB_WIDTH } from '../utils/imageThumb';

export const FLOATING_BAR_HEIGHT = 44;

export function getFloatingHeaderOffset(insetTop: number): number {
  return insetTop + 64;
}

export function useFloatingHeaderOffset(): number {
  const { topBarInsets } = useDuoLayout();
  return getFloatingHeaderOffset(topBarInsets.top);
}

interface FloatingTabHeaderProps {
  left?: React.ReactNode;

  onLeftPress?: () => void;
  leftAccessibilityLabel?: string;

  leftIsland?: React.ReactNode;

  right?: React.ReactNode;
  frostedOnly?: boolean;
  hidden?: boolean;
  style?: StyleProp<ViewStyle>;
}

export const FloatingTabHeader = React.memo(function FloatingTabHeader({
  left,
  onLeftPress,
  leftAccessibilityLabel,
  leftIsland,
  right,
  frostedOnly = false,
  hidden = false,
  style,
}: FloatingTabHeaderProps) {
  const palette = usePalette();
  const duo = useDuoLayout();
  const dockVisible = useBottomDockVisible();
  const stageInsets = computeDuoStageInsets(duo, dockVisible);
  const { topBarInsets, railPlacement } = duo;
  const isVerticalBar = railPlacement !== 'bottom';
  const isFocused = useIsFocused();
  const topPadLeft = Math.max(
    stageInsets.left > 0 ? stageInsets.left + 12 : 12,
    topBarInsets.left > 0 ? topBarInsets.left + 8 : 12,
  );
  const topPadRight = Math.max(
    stageInsets.right > 0 ? stageInsets.right + 12 : 12,
    topBarInsets.right > 0 ? topBarInsets.right + 8 : 12,
  );
  const portalId = useId();
  const useFrosted = frostedOnly || !isFocused || hidden;
  const isDark = palette.name === 'dark';

  const scrimColors = useMemo<[string, string, string]>(
    () =>
      isDark
        ? ['rgba(12,12,16,0.92)', 'rgba(12,12,16,0.55)', 'rgba(12,12,16,0)']
        : ['rgba(242,243,248,0.92)', 'rgba(242,243,248,0.55)', 'rgba(242,243,248,0)'],
    [isDark],
  );

  const visible = isFocused && !hidden;
  const dockOpacity = useSharedValue(visible ? 1 : 0);

  useEffect(() => {
    dockOpacity.value = withTiming(visible ? 1 : 0, {
      duration: 175,
      easing: Easing.out(Easing.cubic),
    });
  }, [visible, dockOpacity]);

  const overlayAnimStyle = useAnimatedStyle(() => ({
    opacity: dockOpacity.value,
  }));

  const headerInner = (
    <>
      <LinearGradient
        pointerEvents="none"
        colors={scrimColors}
        locations={[0, 0.58, 1]}
        style={[styles.scrim, { height: topBarInsets.top + 18 }]}
      />
      {(() => {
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
            {leftIsland ? (
              <View style={styles.islandShadow}>{leftIsland}</View>
            ) : left ? (
              onLeftPress ? (
                Platform.OS === 'ios' ? (
                  <Pressable
                    onPress={onLeftPress}
                    hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                    accessibilityRole="button"
                    accessibilityLabel={leftAccessibilityLabel}
                    style={[styles.leftPressWrap, styles.islandShadow]}
                  >
                    <GlassSurface
                      role="bar"
                      radius={FLOATING_BAR_HEIGHT / 2}
                      frostedOnly={useFrosted}
                      style={styles.leftGlass}
                    >
                      {left}
                    </GlassSurface>
                  </Pressable>
                ) : (
                  <ScalePressable
                    onPress={onLeftPress}
                    pressedScale={0.94}
                    hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                    accessibilityRole="button"
                    accessibilityLabel={leftAccessibilityLabel}
                    style={[styles.leftPressWrap, styles.islandShadow]}
                  >
                    <GlassSurface
                      role="bar"
                      radius={FLOATING_BAR_HEIGHT / 2}
                      frostedOnly={useFrosted}
                      style={styles.leftGlass}
                    >
                      {left}
                    </GlassSurface>
                  </ScalePressable>
                )
              ) : Platform.OS === 'ios' ? (
                <View style={styles.plainTitleWrap}>{left}</View>
              ) : (
                <GlassSurface
                  role="bar"
                  radius={FLOATING_BAR_HEIGHT / 2}
                  frostedOnly={useFrosted}
                  style={[styles.leftGlass, styles.islandShadow]}
                >
                  {left}
                </GlassSurface>
              )
            ) : (
              <View />
            )}

            {right && !isVerticalBar ? (
              <GlassSurface
                role="bar"
                radius={FLOATING_BAR_HEIGHT / 2}
                frostedOnly={useFrosted}
                style={[styles.rightGlass, styles.islandShadow]}
              >
                {right}
              </GlassSurface>
            ) : null}
          </View>
        );
        return Platform.OS === 'ios' ? (
          <LiquidGlassContainer spacing={12}>{rowNode}</LiquidGlassContainer>
        ) : (
          rowNode
        );
      })()}
    </>
  );

  // On iOS, mount inside a plain View (no Reanimated opacity transition) so native
  // LiquidGlassView UIGlassEffect never loses its backdrop on tab/orientation switches.
  const headerNode = useMemo(
    () =>
      Platform.OS === 'ios' ? (
        visible ? (
          <View
            pointerEvents="box-none"
            style={[styles.overlay, { height: topBarInsets.top + 68 }, style]}
          >
            {headerInner}
          </View>
        ) : null
      ) : isFocused ? (
        <Reanimated.View
          pointerEvents={visible ? 'box-none' : 'none'}
          accessibilityElementsHidden={!visible}
          importantForAccessibility={visible ? 'yes' : 'no-hide-descendants'}
          style={[styles.overlay, { height: topBarInsets.top + 68 }, overlayAnimStyle, style]}
        >
          {headerInner}
        </Reanimated.View>
      ) : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      isFocused,
      visible,
      isVerticalBar,
      topBarInsets.top,
      topPadLeft,
      topPadRight,
      overlayAnimStyle,
      style,
      scrimColors,
      leftIsland,
      left,
      onLeftPress,
      leftAccessibilityLabel,
      useFrosted,
      right,
    ],
  );

  const wasMountedRef = useRef(false);
  useLayoutEffect(() => {
    const shouldMountTop = (Platform.OS === 'ios' ? visible : isFocused) && !!headerNode;
    if (shouldMountTop && headerNode) {
      wasMountedRef.current = true;
      setTopDockEntry(portalId, headerNode);
    } else if (wasMountedRef.current) {
      wasMountedRef.current = false;
      removeTopDockEntry(portalId);
    }
  }, [isFocused, visible, portalId, headerNode]);

  const wasVerticalMountedRef = useRef(false);
  useLayoutEffect(() => {
    if (isVerticalBar && visible && right) {
      wasVerticalMountedRef.current = true;
      setVerticalToolbarEntry(portalId, right);
    } else if (wasVerticalMountedRef.current) {
      wasVerticalMountedRef.current = false;
      removeVerticalToolbarEntry(portalId);
    }
  }, [isVerticalBar, visible, right, portalId]);

  useLayoutEffect(
    () => () => {
      removeTopDockEntry(portalId);
      removeVerticalToolbarEntry(portalId);
    },
    [portalId],
  );

  return null;
});

interface FloatingHeaderActionProps {
  icon: string;
  onPress: () => void;
  accessibilityLabel: string;
  active?: boolean;

  badge?: number | boolean;
  iconColor?: string;

  avatarUri?: string;
}

export const FloatingHeaderAction = React.memo(function FloatingHeaderAction({
  icon,
  onPress,
  accessibilityLabel,
  active = false,
  badge,
  iconColor,
  avatarUri,
}: FloatingHeaderActionProps) {
  const palette = usePalette();
  const verticalBarAction = useContext(VerticalBarActionContext);
  const [avatarFailed, setAvatarFailed] = useState(false);
  useEffect(() => {
    setAvatarFailed(false);
  }, [avatarUri]);
  const showNumber = typeof badge === 'number' && badge > 0;
  const showDot = badge === true;
  const showAvatar = !!avatarUri && !avatarFailed;
  const inVerticalBar = verticalBarAction !== null;
  const btnSize = verticalBarAction?.size ?? 36;
  const avatarSize = Math.max(26, btnSize - 6);

  if (Platform.OS === 'ios') {
    const circleRadius = (inVerticalBar ? btnSize : 36) / 2;
    // Crisp native active highlight inside parent LiquidGlassView (no nested tinted glass bloom/smear).
    const activeBg =
      palette.name === 'dark' ? 'rgba(255,111,145,0.22)' : 'rgba(255,111,145,0.14)';
    const innerIcon = (
      <>
        {showAvatar ? (
          <NetworkImage
            source={{ uri: avatarUri }}
            style={[
              styles.actionAvatar,
              inVerticalBar
                ? {
                    width: avatarSize,
                    height: avatarSize,
                    borderRadius: avatarSize / 2,
                  }
                : null,
              { borderColor: palette.tint },
            ]}
            thumbnail={AVATAR_THUMB_WIDTH}
            fallback={false}
            onError={() => setAvatarFailed(true)}
          />
        ) : (
          <MaterialCommunityIcons
            name={icon}
            size={inVerticalBar ? (verticalBarAction?.iconSize ?? 24) : 19}
            color={active ? palette.tint : (iconColor ?? palette.label)}
          />
        )}
        {showNumber ? (
          <View style={[styles.badgePill, { backgroundColor: palette.danger }]}>
            <Text style={styles.badgeText}>{badge > 99 ? '99+' : String(badge)}</Text>
          </View>
        ) : showDot ? (
          <View
            style={[
              styles.badgeDot,
              { backgroundColor: palette.tint, borderColor: palette.surfaceElevated },
            ]}
          />
        ) : null}
      </>
    );
    return (
      <Pressable
        onPress={onPress}
        hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityState={{ selected: active }}
        style={[
          styles.actionBtn,
          inVerticalBar
            ? {
                width: btnSize,
                height: btnSize,
                borderRadius: circleRadius,
              }
            : null,
          active ? { backgroundColor: activeBg } : null,
        ]}
      >
        {innerIcon}
      </Pressable>
    );
  }

  return (
    <ScalePressable
      onPress={onPress}
      pressedScale={0.9}
      hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected: active }}
      style={[
        styles.actionBtn,
        inVerticalBar
          ? {
              width: btnSize,
              height: btnSize,
              borderRadius: btnSize / 2,
            }
          : null,
        {
          backgroundColor: active
            ? palette.tint
            : inVerticalBar
              ? 'transparent'
              : palette.name === 'light'
                ? 'rgba(255,255,255,0.72)'
                : 'rgba(255,255,255,0.12)',
        },
      ]}
    >
      {showAvatar ? (
        <NetworkImage
          source={{ uri: avatarUri }}
          style={[
            styles.actionAvatar,
            inVerticalBar
              ? {
                  width: avatarSize,
                  height: avatarSize,
                  borderRadius: avatarSize / 2,
                }
              : null,
            { borderColor: active ? palette.onTint : palette.tint },
          ]}
          thumbnail={AVATAR_THUMB_WIDTH}
          fallback={false}
          onError={() => setAvatarFailed(true)}
        />
      ) : (
        <MaterialCommunityIcons
          name={icon}
          size={inVerticalBar ? 21 : 19}
          color={active ? palette.onTint : (iconColor ?? palette.label)}
        />
      )}
      {showNumber ? (
        <View style={[styles.badgePill, { backgroundColor: palette.danger }]}>
          <Text style={styles.badgeText}>{badge > 99 ? '99+' : String(badge)}</Text>
        </View>
      ) : showDot ? (
        <View
          style={[
            styles.badgeDot,
            { backgroundColor: palette.tint, borderColor: palette.surfaceElevated },
          ]}
        />
      ) : null}
    </ScalePressable>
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
  scrim: {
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
    flexShrink: 0,
  },
  actionBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1.5,
  },
  badgeDot: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 8,
    height: 8,
    borderRadius: 4,
    borderWidth: 1.5,
  },
  badgePill: {
    position: 'absolute',
    top: -1,
    right: -2,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    paddingHorizontal: 3.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 9,
    fontFamily: fontFamily.system,
    fontWeight: '800',
    includeFontPadding: false,
  },
});
