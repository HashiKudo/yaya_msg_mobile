import React from 'react';
import { Platform, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import MaterialCommunityIcons from 'react-native-vector-icons/MaterialCommunityIcons';
import { fontFamily, usePalette } from '../theme';
import { ScalePressable } from './Motion';

export function SectionTitle({
  title,
  icon,
  actionLabel,
  actionIcon = 'chevron-right',
  onAction,
  compact = false,
  style,
}: {
  title: string;
  icon?: string;
  actionLabel?: string;
  actionIcon?: string;
  onAction?: () => void;
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const palette = usePalette();
  return (
    <View style={[styles.head, compact && styles.headCompact, style]}>
      <View style={styles.left}>
        {icon ? (
          <View
            style={[
              styles.iconChip,
              compact && styles.iconChipCompact,
              { backgroundColor: palette.tintSoft },
            ]}
          >
            <MaterialCommunityIcons
              name={icon}
              size={compact ? 14 : Platform.OS === 'ios' ? 16 : 11}
              color={palette.tint}
            />
          </View>
        ) : (
          <View style={[styles.dot, { backgroundColor: palette.tint }]} />
        )}
        <Text
          accessibilityRole="header"
          style={[styles.title, compact && styles.titleCompact, { color: palette.label }]}
        >
          {title}
        </Text>
      </View>
      {actionLabel && onAction ? (
        <ScalePressable
          onPress={onAction}
          pressedScale={0.94}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          accessibilityRole="button"
          accessibilityLabel={actionLabel}
        >
          <View style={styles.left}>
            <Text style={[styles.action, compact && styles.actionCompact, { color: palette.tint }]}>
              {actionLabel}
            </Text>
            <MaterialCommunityIcons
              name={actionIcon}
              color={palette.tint}
              size={compact ? 16 : Platform.OS === 'ios' ? 18 : 16}
            />
          </View>
        </ScalePressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Platform.OS === 'ios' ? 12 : 8,
  },
  headCompact: {
    marginBottom: 8,
  },
  left: { flexDirection: 'row', alignItems: 'center' },
  iconChip: {
    width: Platform.OS === 'ios' ? 28 : 20,
    height: Platform.OS === 'ios' ? 28 : 20,
    borderRadius: Platform.OS === 'ios' ? 9 : 7,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: Platform.OS === 'ios' ? 9 : 7,
  },
  iconChipCompact: {
    width: 24,
    height: 24,
    borderRadius: 8,
    marginRight: 7,
  },
  dot: { width: 3, height: 16, borderRadius: 1.5, borderCurve: 'continuous', marginRight: 8 },
  title: {
    fontSize: Platform.OS === 'ios' ? 19 : 14,
    fontFamily: fontFamily.system,
    fontWeight: Platform.OS === 'ios' ? '800' : '700',
    letterSpacing: Platform.OS === 'android' ? 0 : Platform.OS === 'ios' ? -0.25 : 0.2,
    includeFontPadding: false,
  },
  titleCompact: {
    fontSize: 16,
    letterSpacing: -0.2,
  },
  action: {
    fontSize: Platform.OS === 'ios' ? 14.5 : 13,
    fontFamily: fontFamily.system,
    fontWeight: '600',
    marginRight: 2,
    includeFontPadding: false,
  },
  actionCompact: {
    fontSize: 13,
  },
});
