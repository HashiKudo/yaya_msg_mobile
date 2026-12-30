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
import { useIsFocused } from '@react-navigation/native';
import MaterialCommunityIcons from 'react-native-vector-icons/MaterialCommunityIcons';
import { useDuoLayout } from '../hooks/useDuoLayout';
import { fontFamily, usePalette } from '../theme';
import {
  removeTopDockEntry,
  removeVerticalToolbarEntry,
  setTopDockEntry,
  setVerticalToolbarEntry,
  VerticalBarActionContext,
} from './DockPortal';
import { FLOATING_BAR_HEIGHT } from './FloatingTopDockBar';
import { ScalePressable } from './Motion';
import { NetworkImage } from './NetworkImage';
import { AVATAR_THUMB_WIDTH } from '../utils/imageThumb';

export { FLOATING_BAR_HEIGHT };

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
  leftStyle?: StyleProp<ViewStyle>;
  leftFlush?: boolean;

  right?: React.ReactNode;
  frostedOnly?: boolean;
  topFade?: boolean;
  hidden?: boolean;
  style?: StyleProp<ViewStyle>;
}

export const FloatingTabHeader = React.memo(function FloatingTabHeader({
  left,
  onLeftPress,
  leftAccessibilityLabel,
  leftIsland,
  leftStyle,
  leftFlush = false,
  right,
  frostedOnly = false,
  topFade = false,
  hidden = false,
  style,
}: FloatingTabHeaderProps) {
  const { railPlacement } = useDuoLayout();
  const isVerticalBar = railPlacement !== 'bottom';
  const isFocused = useIsFocused();
  const visible = isFocused && !hidden;
  const portalId = useId();

  const entry = useMemo(
    () => ({
      id: portalId,
      left,
      onLeftPress,
      leftAccessibilityLabel,
      leftIsland,
      leftStyle,
      leftFlush,
      right,
      frostedOnly,
      topFade,
      hidden,
      style,
    }),
    [
      portalId,
      left,
      onLeftPress,
      leftAccessibilityLabel,
      leftIsland,
      leftStyle,
      leftFlush,
      right,
      frostedOnly,
      topFade,
      hidden,
      style,
    ],
  );

  const wasMountedRef = useRef(false);
  useLayoutEffect(() => {
    if (isFocused) {
      wasMountedRef.current = true;
      setTopDockEntry(portalId, entry);
    } else if (wasMountedRef.current) {
      wasMountedRef.current = false;
      removeTopDockEntry(portalId);
    }
  }, [isFocused, portalId, entry]);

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

  badge?: number | string | boolean;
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
  const badgeText =
    typeof badge === 'string' && badge.length > 0
      ? badge
      : typeof badge === 'number' && badge > 0
        ? badge > 99
          ? '99+'
          : String(badge)
        : '';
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
        {badgeText ? (
          <View style={[styles.badgePill, { backgroundColor: palette.danger }]}>
            <Text
              allowFontScaling={false}
              style={[
                styles.badgeText,
                { color: palette.name === 'dark' ? palette.onTint : '#FFFFFF' },
              ]}
            >
              {badgeText}
            </Text>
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
                ? 'rgba(255,255,255,0.88)'
                : 'rgba(255,255,255,0.12)',
          borderColor: active
            ? palette.tintBorder
            : inVerticalBar
              ? 'transparent'
              : palette.hairline,
          borderWidth: inVerticalBar && !active ? 0 : StyleSheet.hairlineWidth,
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
          size={inVerticalBar ? (verticalBarAction?.iconSize ?? 21) : 20}
          color={active ? palette.onTint : (iconColor ?? palette.label)}
        />
      )}
      {badgeText ? (
        <View style={[styles.badgePill, { backgroundColor: palette.danger }]}>
          <Text
            allowFontScaling={false}
            style={[
              styles.badgeText,
              { color: palette.name === 'dark' ? palette.onTint : '#FFFFFF' },
            ]}
          >
            {badgeText}
          </Text>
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
  actionBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionAvatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderCurve: 'continuous',
    borderWidth: 1.5,
  },
  badgeDot: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 8,
    height: 8,
    borderRadius: 4,
    borderCurve: 'continuous',
    borderWidth: 1.5,
  },
  badgePill: {
    position: 'absolute',
    top: -2,
    right: -3,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    borderCurve: 'continuous',
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    fontSize: 11,
    fontFamily: fontFamily.system,
    fontWeight: '700',
    includeFontPadding: false,
  },
});
