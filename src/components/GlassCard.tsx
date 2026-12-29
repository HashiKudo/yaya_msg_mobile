import React from 'react';
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { radiiAlias, usePalette } from '../theme';
import { spacing } from '../theme/spacing';
import {
  GlassSurface,
  IOS_CARD_GLASS_TINT_SELECTED_DARK,
  IOS_CARD_GLASS_TINT_SELECTED_LIGHT,
} from './GlassSurface';

export interface GlassCardProps {
  children?: React.ReactNode;

  strong?: boolean;

  padding?: number;

  radius?: number;
  style?: StyleProp<ViewStyle>;

  tint?: 'pink' | 'plain';
}

export function GlassCard({
  children,
  strong = false,
  padding = spacing.md,
  radius = radiiAlias.card,
  style,
  tint = 'plain',
}: GlassCardProps) {
  const palette = usePalette();
  const isDark = palette.name === 'dark';
  const isPink = tint === 'pink';

  if (Platform.OS === 'ios') {
    return (
      <GlassSurface
        role="card"
        radius={radius}
        frostedOnly
        tintColor={
          isPink
            ? isDark
              ? IOS_CARD_GLASS_TINT_SELECTED_DARK
              : IOS_CARD_GLASS_TINT_SELECTED_LIGHT
            : undefined
        }
        style={[isPink ? { borderColor: palette.tintBorder } : null, style]}
      >
        <View style={{ padding }}>{children}</View>
      </GlassSurface>
    );
  }

  return (
    <View
      style={[
        styles.card,
        {
          borderRadius: radius,
          backgroundColor: isPink
            ? palette.tintSoft
            : strong
              ? palette.surfaceElevated
              : palette.surface,
          borderColor: isPink ? palette.tintBorder : palette.hairline,
        },
        style,
      ]}
    >
      <View style={{ padding }}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
  },
});
