import React from 'react';
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { makeShadows, radiiAlias, usePalette } from '../theme';
import { spacing } from '../theme/spacing';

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
  const shadows = makeShadows(palette.name === 'dark');
  const isPink = tint === 'pink';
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
        strong && Platform.OS === 'ios' ? shadows.xs : null,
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
