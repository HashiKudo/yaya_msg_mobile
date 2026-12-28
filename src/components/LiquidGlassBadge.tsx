import React, { useEffect, useRef } from 'react';
import {
  Animated,
  Easing as RnEasing,
  Platform,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { LiquidGlassView } from 'react-native-liquid-glassmorphism';
import MaterialCommunityIcons from 'react-native-vector-icons/MaterialCommunityIcons';
import { useInsideGlassBackdrop } from './GlassBackdropContext';
import { fontFamily, usePalette } from '../theme';

export type LiquidGlassBadgeSize = 'xs' | 'sm' | 'md' | 'lg';
export type LiquidGlassBadgeTone =
  | 'dark'
  | 'tint'
  | 'clear'
  | 'muted'
  | 'success'
  | 'warning'
  | 'danger'
  | 'info';

export interface LiquidGlassBadgeProps {
  label: string;
  icon?: string;
  live?: boolean;
  dotColor?: string;
  size?: LiquidGlassBadgeSize;
  tone?: LiquidGlassBadgeTone;
  /**
   * When true, renders a lightweight translucent pill without a native iOS UIGlassEffect
   * backdrop pass. Defaults to `false` so badges render consistently as true Liquid Glass on iOS.
   */
  lightweight?: boolean;
  /**
   * Controls whether the live indicator dot runs its breathing opacity loop (default true).
   */
  animated?: boolean;
  style?: StyleProp<ViewStyle>;
}

const SIZE_SPECS: Record<
  LiquidGlassBadgeSize,
  {
    height: number;
    padH: number;
    fontSize: number;
    iconSize: number;
    dotSize: number;
    haloSize: number;
    gap: number;
  }
> = {
  xs: {
    height: 22,
    padH: 8,
    fontSize: 10.5,
    iconSize: 11,
    dotSize: 6,
    haloSize: 11,
    gap: 4,
  },
  sm: {
    height: 25,
    padH: 9,
    fontSize: 11.5,
    iconSize: 12.5,
    dotSize: 6.5,
    haloSize: 12,
    gap: 5,
  },
  md: {
    height: 28,
    padH: 11,
    fontSize: 13,
    iconSize: 14,
    dotSize: 7.5,
    haloSize: 14,
    gap: 6,
  },
  lg: {
    height: 34,
    padH: 14,
    fontSize: 15.5,
    iconSize: 16,
    dotSize: 9,
    haloSize: 16,
    gap: 7,
  },
};

function PulsingDot({
  dotSize,
  haloSize,
  color,
}: {
  dotSize: number;
  haloSize: number;
  color: string;
}) {
  const pulse = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 0.25,
          duration: 850,
          easing: RnEasing.inOut(RnEasing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 1,
          duration: 850,
          easing: RnEasing.inOut(RnEasing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  return (
    <Animated.View
      style={[
        styles.dotHalo,
        {
          width: haloSize,
          height: haloSize,
          borderRadius: haloSize / 2,
          backgroundColor: `${color}4D`,
          opacity: pulse,
        },
      ]}
    >
      <View
        style={{
          width: dotSize,
          height: dotSize,
          borderRadius: dotSize / 2,
          backgroundColor: color,
        }}
      />
    </Animated.View>
  );
}

/**
 * Consistent Liquid Glass pill badge with an optional breathing indicator dot or icon.
 * - `dark`: dark-tinted refractive glass with high-contrast white ink + text shadow for photo/video overlays.
 * - `clear`: neutral crystal Liquid Glass for light/dark card corners.
 * - `success` / `warning` / `danger` / `info` / `tint`: semantic tinted Liquid Glass badges.
 */
export const LiquidGlassBadge = React.memo(function LiquidGlassBadge({
  label,
  icon,
  live = false,
  dotColor,
  size = 'md',
  tone = 'dark',
  lightweight = false,
  animated = true,
  style,
}: LiquidGlassBadgeProps) {
  const palette = usePalette();
  const insideGlass = useInsideGlassBackdrop();
  const spec = SIZE_SPECS[size];
  const radius = spec.height / 2;
  const isDarkTheme = palette.name === 'dark';

  const useNativeIosGlass = Platform.OS === 'ios' && !lightweight && !insideGlass;
  const resolvedDotColor =
    dotColor ??
    (tone === 'success'
      ? palette.success
      : tone === 'warning'
        ? palette.warning
        : tone === 'danger'
          ? palette.danger
          : tone === 'info'
            ? '#1890FF'
            : tone === 'tint'
              ? palette.tint
              : tone === 'muted'
                ? palette.labelTertiary
                : '#FF3B5C');

  const glassTint =
    tone === 'dark'
      ? 'rgba(14,16,24,0.58)'
      : tone === 'tint'
        ? isDarkTheme
          ? 'rgba(255,111,145,0.34)'
          : 'rgba(255,111,145,0.22)'
        : tone === 'success'
          ? isDarkTheme
            ? 'rgba(52,199,89,0.28)'
            : 'rgba(52,199,89,0.20)'
          : tone === 'warning'
            ? isDarkTheme
              ? 'rgba(255,159,10,0.28)'
              : 'rgba(255,159,10,0.20)'
            : tone === 'danger'
              ? isDarkTheme
                ? 'rgba(255,59,48,0.28)'
                : 'rgba(255,59,48,0.20)'
              : tone === 'info'
                ? isDarkTheme
                  ? 'rgba(24,144,255,0.28)'
                  : 'rgba(24,144,255,0.18)'
                : tone === 'muted'
                  ? isDarkTheme
                    ? 'rgba(142,142,147,0.24)'
                    : 'rgba(120,124,138,0.14)'
                  : undefined;

  const androidBg =
    tone === 'dark'
      ? 'rgba(14,16,24,0.74)'
      : tone === 'tint'
        ? isDarkTheme
          ? 'rgba(255,143,168,0.22)'
          : 'rgba(255,111,145,0.16)'
        : tone === 'success'
          ? isDarkTheme
            ? 'rgba(52,199,89,0.22)'
            : 'rgba(52,199,89,0.16)'
          : tone === 'warning'
            ? isDarkTheme
              ? 'rgba(255,159,10,0.22)'
              : 'rgba(255,159,10,0.16)'
            : tone === 'danger'
              ? isDarkTheme
                ? 'rgba(255,59,48,0.22)'
                : 'rgba(255,59,48,0.14)'
              : tone === 'info'
                ? isDarkTheme
                  ? 'rgba(24,144,255,0.22)'
                  : 'rgba(24,144,255,0.14)'
                : tone === 'muted'
                  ? isDarkTheme
                    ? 'rgba(142,142,147,0.22)'
                    : 'rgba(120,124,138,0.13)'
                  : isDarkTheme
                    ? 'rgba(28,30,38,0.82)'
                    : 'rgba(255,255,255,0.88)';

  const fallbackBorderColor =
    tone === 'dark'
      ? 'rgba(255,255,255,0.24)'
      : tone === 'tint'
        ? isDarkTheme
          ? 'rgba(255,143,168,0.38)'
          : 'rgba(255,111,145,0.30)'
        : tone === 'success'
          ? isDarkTheme
            ? 'rgba(52,199,89,0.38)'
            : 'rgba(52,199,89,0.30)'
          : tone === 'warning'
            ? isDarkTheme
              ? 'rgba(255,159,10,0.38)'
              : 'rgba(255,159,10,0.30)'
            : tone === 'danger'
              ? isDarkTheme
                ? 'rgba(255,59,48,0.38)'
                : 'rgba(255,59,48,0.28)'
              : tone === 'info'
                ? isDarkTheme
                  ? 'rgba(24,144,255,0.38)'
                  : 'rgba(24,144,255,0.28)'
                : tone === 'muted'
                  ? isDarkTheme
                    ? 'rgba(255,255,255,0.16)'
                    : 'rgba(15,23,42,0.10)'
                  : isDarkTheme
                    ? 'rgba(255,255,255,0.18)'
                    : 'rgba(15,23,42,0.08)';

  const textColor =
    tone === 'dark'
      ? '#FFFFFF'
      : tone === 'clear'
        ? palette.label
        : tone === 'muted'
          ? palette.labelSecondary
          : tone === 'success'
            ? isDarkTheme
              ? '#6EE792'
              : '#15803D'
            : tone === 'warning'
              ? isDarkTheme
                ? '#FFD07A'
                : '#B45309'
              : tone === 'danger'
                ? isDarkTheme
                  ? '#FF8A80'
                  : '#C81E1E'
                : tone === 'info'
                  ? isDarkTheme
                    ? '#7CC4FF'
                    : '#096DD9'
                  : isDarkTheme
                    ? '#FFB3C6'
                    : '#C81E56';

  const innerContent = (
    <View
      style={[
        styles.staticInner,
        {
          height: spec.height,
          paddingHorizontal: spec.padH,
          borderRadius: radius,
          gap: spec.gap,
        },
      ]}
    >
      {live ? (
        animated && !lightweight ? (
          <PulsingDot dotSize={spec.dotSize} haloSize={spec.haloSize} color={resolvedDotColor} />
        ) : (
          <View
            style={[
              styles.dotHalo,
              {
                width: spec.haloSize,
                height: spec.haloSize,
                borderRadius: spec.haloSize / 2,
                backgroundColor: `${resolvedDotColor}4D`,
              },
            ]}
          >
            <View
              style={{
                width: spec.dotSize,
                height: spec.dotSize,
                borderRadius: spec.dotSize / 2,
                backgroundColor: resolvedDotColor,
              }}
            />
          </View>
        )
      ) : icon ? (
        <MaterialCommunityIcons name={icon} size={spec.iconSize} color={textColor} />
      ) : null}
      <Text
        numberOfLines={1}
        style={[
          styles.label,
          tone === 'dark' ? styles.labelShadow : null,
          {
            fontSize: spec.fontSize,
            color: textColor,
          },
        ]}
      >
        {label}
      </Text>
    </View>
  );

  if (useNativeIosGlass) {
    return (
      <View
        style={[
          styles.iosShadowWrap,
          {
            height: spec.height,
            borderRadius: radius,
          },
          style,
        ]}
      >
        <LiquidGlassView
          variant="regular"
          interactive={false}
          borderRadius={radius}
          tintColor={glassTint}
          style={[styles.iosOuter, { height: spec.height }]}
        >
          {innerContent}
        </LiquidGlassView>
      </View>
    );
  }

  return (
    <View
      style={[
        styles.androidOuter,
        {
          height: spec.height,
          borderRadius: radius,
          backgroundColor: androidBg,
          borderColor: fallbackBorderColor,
        },
        style,
      ]}
    >
      {innerContent}
    </View>
  );
});

const styles = StyleSheet.create({
  iosShadowWrap: {
    alignSelf: 'flex-start',
    borderCurve: 'continuous',
    overflow: 'visible',
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.12,
        shadowRadius: 6,
      },
      default: null,
    }),
  },
  iosOuter: {
    backgroundColor: 'transparent',
    overflow: 'visible',
    alignSelf: 'flex-start',
  },
  androidOuter: {
    overflow: 'hidden',
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    alignSelf: 'flex-start',
  },
  staticInner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderCurve: 'continuous',
  },
  dotHalo: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    fontFamily: fontFamily.system,
    fontWeight: '800',
    letterSpacing: 0.2,
    includeFontPadding: false,
  },
  labelShadow: {
    textShadowColor: 'rgba(0,0,0,0.58)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
});

export default LiquidGlassBadge;
