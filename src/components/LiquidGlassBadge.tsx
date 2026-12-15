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
import { fontFamily, usePalette } from '../theme';

export type LiquidGlassBadgeSize = 'xs' | 'sm' | 'md' | 'lg';
export type LiquidGlassBadgeTone = 'dark' | 'tint' | 'clear';

export interface LiquidGlassBadgeProps {
  label: string;
  icon?: string;
  live?: boolean;
  dotColor?: string;
  size?: LiquidGlassBadgeSize;
  tone?: LiquidGlassBadgeTone;
  /**
   * When true, renders a lightweight translucent pill without a native iOS UIGlassEffect
   * backdrop pass or infinite pulsing loop — designed for dense scrolling FlatList cards.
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
 * Static Liquid Glass pill badge with an optional red breathing live indicator dot.
 */
export const LiquidGlassBadge = React.memo(function LiquidGlassBadge({
  label,
  icon,
  live = false,
  dotColor = '#FF3B5C',
  size = 'md',
  tone = 'dark',
  lightweight = false,
  animated = true,
  style,
}: LiquidGlassBadgeProps) {
  const palette = usePalette();
  const spec = SIZE_SPECS[size];
  const radius = spec.height / 2;
  const isDarkTheme = palette.name === 'dark';

  const glassTint =
    tone === 'dark'
      ? 'rgba(16,18,26,0.68)'
      : tone === 'tint'
        ? isDarkTheme
          ? 'rgba(255,92,138,0.44)'
          : 'rgba(255,92,138,0.34)'
        : undefined;

  const androidBg =
    tone === 'dark'
      ? 'rgba(16,18,26,0.72)'
      : tone === 'tint'
        ? palette.tint
        : isDarkTheme
          ? 'rgba(28,30,38,0.82)'
          : 'rgba(255,255,255,0.88)';

  const textColor =
    tone === 'clear'
      ? palette.label
      : tone === 'tint' && Platform.OS === 'ios'
        ? isDarkTheme
          ? '#FFFFFF'
          : '#B51748'
        : '#FFFFFF';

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
          <PulsingDot dotSize={spec.dotSize} haloSize={spec.haloSize} color={dotColor} />
        ) : (
          <View
            style={[
              styles.dotHalo,
              {
                width: spec.haloSize,
                height: spec.haloSize,
                borderRadius: spec.haloSize / 2,
                backgroundColor: `${dotColor}4D`,
              },
            ]}
          >
            <View
              style={{
                width: spec.dotSize,
                height: spec.dotSize,
                borderRadius: spec.dotSize / 2,
                backgroundColor: dotColor,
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

  if (Platform.OS === 'ios' && !lightweight) {
    return (
      <LiquidGlassView
        variant="regular"
        interactive={false}
        borderRadius={radius}
        tintColor={glassTint}
        style={[styles.iosOuter, { height: spec.height, borderRadius: radius }, style]}
      >
        {innerContent}
      </LiquidGlassView>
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
          borderColor:
            tone === 'dark'
              ? 'rgba(255,255,255,0.22)'
              : isDarkTheme
                ? 'rgba(255,255,255,0.18)'
                : 'rgba(15,23,42,0.08)',
        },
        style,
      ]}
    >
      {innerContent}
    </View>
  );
});

const styles = StyleSheet.create({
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
    textShadowColor: 'rgba(0,0,0,0.45)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  },
});

export default LiquidGlassBadge;
