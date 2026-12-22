import React from 'react';
import { Platform, ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { LiquidGlassContainer } from 'react-native-liquid-glassmorphism';
import { useInsideGlassBackdrop } from './GlassBackdropContext';
import { Pill } from './Pill';

export function FilterChips({
  items,
  value,
  onSelect,
  wrap = false,
  glass = true,
  style,
  contentContainerStyle,
}: {
  items: { key: string; label: string }[];
  value: string;
  onSelect: (key: string) => void;
  wrap?: boolean;
  glass?: boolean;
  style?: StyleProp<ViewStyle>;
  contentContainerStyle?: StyleProp<ViewStyle>;
}) {
  const insideGlass = useInsideGlassBackdrop();
  const useGlass = Platform.OS === 'ios' && glass && !insideGlass;

  if (wrap) {
    return (
      <View style={[styles.wrap, style]}>
        {items.map((item) => (
          <Pill
            key={item.key}
            label={item.label}
            selected={item.key === value}
            glass={useGlass}
            onPress={() => onSelect(item.key)}
          />
        ))}
      </View>
    );
  }

  const pills = items.map((item) => (
    <Pill
      key={item.key}
      label={item.label}
      selected={item.key === value}
      glass={useGlass}
      onPress={() => onSelect(item.key)}
    />
  ));

  return (
    <View style={[styles.rowWrap, style]}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={useGlass ? styles.iosScroll : undefined}
        contentContainerStyle={[
          styles.scrollContent,
          useGlass ? styles.iosScrollContent : null,
          contentContainerStyle,
        ]}
      >
        {useGlass ? (
          <LiquidGlassContainer spacing={8} style={styles.glassRow}>
            {pills}
          </LiquidGlassContainer>
        ) : (
          pills
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  rowWrap: { position: 'relative', overflow: 'visible' },
  iosScroll: { marginVertical: -8, overflow: 'visible' },
  iosScrollContent: { paddingVertical: 8 },
  glassRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  scrollContent: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 2, paddingRight: 8 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
