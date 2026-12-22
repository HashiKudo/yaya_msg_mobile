import React, { useRef, useState, type ReactNode } from 'react';
import {
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  View,
  type ReturnKeyTypeOptions,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { LiquidGlassContainer, LiquidGlassView } from 'react-native-liquid-glassmorphism';
import MaterialCommunityIcons from 'react-native-vector-icons/MaterialCommunityIcons';
import { useInsideGlassBackdrop } from './GlassBackdropContext';
import { GlassSurface } from './GlassSurface';
import { ScalePressable } from './Motion';
import { fontFamily, usePalette } from '../theme';
import { useI18n } from '../i18n';

export function SearchBar({
  value,
  onChangeText,
  placeholder,
  right,
  style,
  autoFocus,
  autoCorrect = false,
  returnKeyType = 'search',
  onSubmitEditing,
  onClear,
  onClose,
  insideGlass = false,
}: {
  value: string;
  onChangeText: (text: string) => void;
  placeholder: string;
  right?: ReactNode;
  style?: StyleProp<ViewStyle>;
  autoFocus?: boolean;
  autoCorrect?: boolean;
  returnKeyType?: ReturnKeyTypeOptions;
  onSubmitEditing?: () => void;
  onClear?: () => void;
  onClose?: () => void;
  insideGlass?: boolean;
}) {
  const palette = usePalette();
  const isDark = palette.name === 'dark';
  const { t } = useI18n();
  const insideGlassCtx = useInsideGlassBackdrop();
  const suppressGlass = insideGlass || insideGlassCtx;
  const inputRef = useRef<TextInput>(null);
  const [focused, setFocused] = useState(Boolean(autoFocus));

  const placeholderCol =
    Platform.OS === 'ios'
      ? isDark
        ? 'rgba(255,255,255,0.56)'
        : 'rgba(15,23,42,0.50)'
      : palette.labelTertiary;

  const handleClose = () => {
    if (value) onChangeText('');
    inputRef.current?.blur();
    Keyboard.dismiss();
    setFocused(false);
    onClear?.();
    onClose?.();
  };

  const handleClearTextOnly = () => {
    onChangeText('');
    onClear?.();
  };

  if (Platform.OS === 'ios') {
    const flatBg = isDark ? 'rgba(255,255,255,0.10)' : 'rgba(15,23,42,0.065)';
    const activeFlatBg = isDark ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.09)';
    const useGlass = focused && !suppressGlass;

    // Principle 3: Search bar uses Liquid Glass ONLY when active/focused, paired with a
    // trailing circular Liquid Glass close (X) button right behind it (and stays flat
    // when nested inside a Liquid Glass modal/sheet per Principle 2).
    // Keep the TextInput mounted at a stable tree position so focus never drops on activation.
    const pillHost = (
      <View
        style={[
          styles.iosPillHost,
          styles.iosFlexPill,
          useGlass
            ? styles.iosGlassHost
            : [styles.iosFlatHost, { backgroundColor: focused ? activeFlatBg : flatBg }],
        ]}
      >
        {useGlass ? (
          <LiquidGlassView
            pointerEvents="none"
            variant="regular"
            interactive={false}
            borderRadius={22}
            style={StyleSheet.absoluteFill}
          />
        ) : null}
        <View style={styles.iosInputRow}>
          <MaterialCommunityIcons
            name="magnify"
            size={18}
            color={focused ? palette.tint : placeholderCol}
          />
          <TextInput
            ref={inputRef}
            value={value}
            onChangeText={onChangeText}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            placeholder={placeholder}
            placeholderTextColor={placeholderCol}
            style={[styles.input, { color: palette.label }]}
            autoFocus={autoFocus}
            autoCorrect={autoCorrect}
            returnKeyType={returnKeyType}
            onSubmitEditing={onSubmitEditing}
            accessibilityRole="search"
            accessibilityLabel={placeholder}
          />
          {value ? (
            <ScalePressable
              onPress={handleClearTextOnly}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              pressedScale={0.9}
              activeOpacity={0.6}
              accessibilityRole="button"
              accessibilityLabel={t('清除')}
            >
              <MaterialCommunityIcons
                name="close-circle"
                size={18}
                color={palette.labelTertiary}
              />
            </ScalePressable>
          ) : null}
          {right ?? null}
        </View>
      </View>
    );

    const closeBtn = focused ? (
      useGlass ? (
        <Pressable
          onPress={handleClose}
          hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
          accessibilityRole="button"
          accessibilityLabel={t('关闭')}
        >
          <LiquidGlassView
            variant="regular"
            interactive
            borderRadius={22}
            style={styles.iosGlassCloseBtn}
          >
            <MaterialCommunityIcons name="close" size={19} color={palette.label} />
          </LiquidGlassView>
        </Pressable>
      ) : (
        <Pressable
          onPress={handleClose}
          hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
          accessibilityRole="button"
          accessibilityLabel={t('关闭')}
          style={[styles.iosFlatCloseBtn, { backgroundColor: activeFlatBg }]}
        >
          <MaterialCommunityIcons name="close" size={19} color={palette.label} />
        </Pressable>
      )
    ) : null;

    if (suppressGlass) {
      return (
        <View style={[styles.iosActiveRow, style]}>
          {pillHost}
          {closeBtn}
        </View>
      );
    }

    return (
      <LiquidGlassContainer spacing={8} style={[styles.iosActiveRow, style]}>
        {pillHost}
        {closeBtn}
      </LiquidGlassContainer>
    );
  }

  return (
    <GlassSurface
      radius={22}
      role="chip"
      interactive={false}
      frostedOnly
      style={[
        styles.bar,
        {
          borderColor: focused ? palette.tintBorder : palette.hairline,
        },
        style,
      ]}
    >
      <MaterialCommunityIcons
        name="magnify"
        size={19}
        color={focused ? palette.tint : placeholderCol}
      />
      <TextInput
        ref={inputRef}
        value={value}
        onChangeText={onChangeText}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        placeholder={placeholder}
        placeholderTextColor={placeholderCol}
        style={[styles.input, { color: palette.label }]}
        autoFocus={autoFocus}
        autoCorrect={autoCorrect}
        returnKeyType={returnKeyType}
        onSubmitEditing={onSubmitEditing}
        accessibilityRole="search"
        accessibilityLabel={placeholder}
      />
      {value ? (
        <ScalePressable
          onPress={handleClose}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          pressedScale={0.9}
          activeOpacity={0.6}
          accessibilityRole="button"
          accessibilityLabel={t('清除')}
        >
          <MaterialCommunityIcons name="close-circle" size={18} color={palette.labelTertiary} />
        </ScalePressable>
      ) : null}
      {right ?? null}
    </GlassSurface>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 44,
    paddingHorizontal: 14,
    borderCurve: 'continuous',
  },
  iosActiveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    overflow: 'visible',
  },
  iosFlexPill: {
    flex: 1,
    minWidth: 0,
  },
  iosPillHost: {
    position: 'relative',
    justifyContent: 'center',
  },
  iosFlatHost: {
    minHeight: 42,
    borderRadius: 21,
    borderCurve: 'continuous',
  },
  iosGlassHost: {
    minHeight: 44,
    overflow: 'visible',
  },
  iosInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    minHeight: 42,
  },
  iosGlassCloseBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  iosFlatCloseBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
  },
  input: {
    flex: 1,
    fontSize: 15,
    fontFamily: fontFamily.system,
    padding: 0,
    minHeight: 42,
    textAlignVertical: 'center',
    includeFontPadding: false,
  },
});
