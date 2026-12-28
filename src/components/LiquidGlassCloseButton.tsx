import React from 'react';
import {
  Platform,
  PlatformColor,
  Pressable,
  StyleSheet,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { LiquidGlassView } from 'react-native-liquid-glassmorphism';
import MaterialCommunityIcons from 'react-native-vector-icons/MaterialCommunityIcons';
import { ScalePressable } from './Motion';
import { usePalette } from '../theme';
import { useI18n } from '../i18n';

export interface LiquidGlassCloseButtonProps {
  onPress: () => void;
  size?: number;
  iconSize?: number;
  iconColor?: string;
  tintColor?: string;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}

/**
 * Circular Liquid Glass close (`×`) button for bottom sheets and modal top-right corners.
 * On iOS 26/27 renders an interactive native `LiquidGlassView` circle with expanding press bloom;
 * on Android renders a matching translucent circular pill button.
 */
export const LiquidGlassCloseButton = React.memo(function LiquidGlassCloseButton({
  onPress,
  size = 34,
  iconSize = 18,
  iconColor,
  tintColor,
  accessibilityLabel,
  style,
}: LiquidGlassCloseButtonProps) {
  const palette = usePalette();
  const { t } = useI18n();
  const isDark = palette.name === 'dark';
  const radius = size / 2;
  const label = accessibilityLabel || t('关闭');

  if (Platform.OS === 'ios') {
    const resolvedIconColor =
      iconColor ?? (PlatformColor('label') as unknown as string);
    return (
      <Pressable
        onPress={onPress}
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        accessibilityRole="button"
        accessibilityLabel={label}
        style={[
          styles.iosWrap,
          {
            width: size,
            height: size,
            borderRadius: radius,
          },
          style,
        ]}
      >
        <LiquidGlassView
          variant="regular"
          interactive
          borderRadius={radius}
          tintColor={tintColor}
          style={[
            styles.iosGlassCircle,
            {
              width: size,
              height: size,
            },
          ]}
        >
          <MaterialCommunityIcons name="close" size={iconSize} color={resolvedIconColor} />
        </LiquidGlassView>
      </Pressable>
    );
  }

  return (
    <ScalePressable
      onPress={onPress}
      pressedScale={0.92}
      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={[
        styles.androidCircle,
        {
          width: size,
          height: size,
          borderRadius: radius,
          backgroundColor: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.08)',
        },
        style,
      ]}
    >
      <MaterialCommunityIcons
        name="close"
        size={iconSize}
        color={iconColor ?? palette.labelSecondary}
      />
    </ScalePressable>
  );
});

const styles = StyleSheet.create({
  iosWrap: {
    flexShrink: 0,
    borderCurve: 'continuous',
    overflow: 'visible',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 6,
  },
  iosGlassCircle: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'transparent',
    overflow: 'visible',
  },
  androidCircle: {
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    borderCurve: 'continuous',
  },
});

export default LiquidGlassCloseButton;
