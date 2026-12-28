import React, { useEffect, useRef, useState, type ReactNode } from 'react';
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
import Reanimated, {
  Easing,
  Extrapolation,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { LiquidGlassContainer, LiquidGlassView } from 'react-native-liquid-glassmorphism';
import MaterialCommunityIcons from 'react-native-vector-icons/MaterialCommunityIcons';
import { useAccessibilityPrefs } from '../hooks/useAccessibilityPrefs';
import { useInsideGlassBackdrop } from './GlassBackdropContext';
import { GlassSurface } from './GlassSurface';
import { ScalePressable } from './Motion';
import { fontFamily, usePalette } from '../theme';
import { useI18n } from '../i18n';

const CANCEL_BTN_SIZE = Platform.OS === 'ios' ? 44 : 42;
const CANCEL_BTN_GAP = 8;
const CANCEL_SPRING = { damping: 24, stiffness: 330, mass: 0.72 } as const;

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
  forceGlass = false,
  inputRef: externalInputRef,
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
  forceGlass?: boolean;
  inputRef?: React.RefObject<TextInput | null>;
}) {
  const palette = usePalette();
  const isDark = palette.name === 'dark';
  const { t } = useI18n();
  const { reduceMotion } = useAccessibilityPrefs();
  const insideGlassCtx = useInsideGlassBackdrop();
  const suppressGlass = !forceGlass && (insideGlass || insideGlassCtx);
  const fallbackInputRef = useRef<TextInput>(null);
  const inputRef = externalInputRef ?? fallbackInputRef;
  const focusedRef = useRef(Boolean(autoFocus));
  const [focused, setFocused] = useState(Boolean(autoFocus));

  useEffect(() => {
    const ref = inputRef;
    return () => {
      if (focusedRef.current) {
        focusedRef.current = false;
        ref.current?.blur();
        Keyboard.dismiss();
      }
    };
  }, [inputRef]);

  const showCancel = focused || Boolean(value) || Boolean(onClose);
  const [cancelMounted, setCancelMounted] = useState(showCancel);
  const cancelProgress = useSharedValue(reduceMotion && showCancel ? 1 : 0);

  useEffect(() => {
    if (showCancel) {
      setCancelMounted(true);
      if (reduceMotion) {
        cancelProgress.value = 1;
      } else {
        cancelProgress.value = withSpring(1, CANCEL_SPRING);
      }
      return;
    }
    if (reduceMotion) {
      cancelProgress.value = 0;
      setCancelMounted(false);
      return;
    }
    cancelProgress.value = withTiming(
      0,
      { duration: 155, easing: Easing.out(Easing.cubic) },
      (finished) => {
        if (finished) {
          runOnJS(setCancelMounted)(false);
        }
      },
    );
  }, [showCancel, reduceMotion, cancelProgress]);

  const cancelSlotAnimStyle = useAnimatedStyle(() => {
    const p = Math.max(0, Math.min(1, cancelProgress.value));
    return {
      width: p * CANCEL_BTN_SIZE,
      marginLeft: p * CANCEL_BTN_GAP,
    };
  });

  // Never animate `opacity < 1` on an ancestor of iOS LiquidGlassView — offscreen group
  // compositing breaks live UIGlassEffect backdrop refraction and makes the glass circle disappear.
  // Scale all the way down to 0.01 (not 0.55) so closing never leaves a lingering blank white circle.
  const cancelBtnTransformStyle = useAnimatedStyle(() => {
    const p = cancelProgress.value;
    const scale = interpolate(p, [0, 1], [0.01, 1], Extrapolation.CLAMP);
    const translateX = interpolate(p, [0, 1], [-14, 0], Extrapolation.CLAMP);
    return {
      transform: [{ translateX }, { scale }],
    };
  });

  const cancelBtnOpacityStyle = useAnimatedStyle(() => {
    const p = cancelProgress.value;
    const opacity = interpolate(p, [0, 0.12, 0.45, 1], [0, 0.55, 1, 1], Extrapolation.CLAMP);
    return { opacity };
  });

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
    const useGlass = !suppressGlass;

    const inputRow = (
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
          onFocus={() => {
            focusedRef.current = true;
            setFocused(true);
          }}
          onBlur={() => {
            focusedRef.current = false;
            setFocused(false);
          }}
          placeholder={placeholder}
          placeholderTextColor={placeholderCol}
          style={[styles.input, { color: palette.label }]}
          autoFocus={autoFocus}
          autoCorrect={autoCorrect}
          returnKeyType={returnKeyType}
          onSubmitEditing={() => {
            inputRef.current?.blur();
            Keyboard.dismiss();
            onSubmitEditing?.();
          }}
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
    );

    // Keep Liquid Glass in both static and active states (unless nested inside a Liquid Glass sheet),
    // and smoothly spring out a trailing circular Liquid Glass cancel button on activation.
    const pillHost = useGlass ? (
      <View style={[styles.iosFlexPill, styles.iosGlassShadow]}>
        <LiquidGlassView
          variant="regular"
          interactive
          borderRadius={22}
          style={[styles.iosPillHost, styles.iosGlassHost]}
        >
          {inputRow}
        </LiquidGlassView>
      </View>
    ) : (
      <View
        style={[
          styles.iosPillHost,
          styles.iosFlexPill,
          styles.iosFlatHost,
          { backgroundColor: focused ? activeFlatBg : flatBg },
        ]}
      >
        {inputRow}
      </View>
    );

    const cancelSlot = cancelMounted ? (
      <Reanimated.View
        pointerEvents={showCancel ? 'box-none' : 'none'}
        style={[styles.cancelSlot, cancelSlotAnimStyle]}
      >
        <Reanimated.View
          style={[
            styles.cancelBtnWrap,
            cancelBtnTransformStyle,
            !useGlass ? cancelBtnOpacityStyle : null,
          ]}
        >
          {useGlass ? (
            <Pressable
              onPress={handleClose}
              disabled={!showCancel}
              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
              accessibilityRole="button"
              accessibilityLabel={t('取消')}
              style={styles.iosGlassShadow}
            >
              <LiquidGlassView
                variant="regular"
                interactive={showCancel}
                borderRadius={22}
                style={styles.iosGlassCloseBtn}
              >
                <Reanimated.View style={cancelBtnOpacityStyle}>
                  <MaterialCommunityIcons name="close" size={19} color={palette.label} />
                </Reanimated.View>
              </LiquidGlassView>
            </Pressable>
          ) : (
            <Pressable
              onPress={handleClose}
              disabled={!showCancel}
              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
              accessibilityRole="button"
              accessibilityLabel={t('取消')}
              style={[styles.iosFlatCloseBtn, { backgroundColor: activeFlatBg }]}
            >
              <MaterialCommunityIcons name="close" size={19} color={palette.label} />
            </Pressable>
          )}
        </Reanimated.View>
      </Reanimated.View>
    ) : null;

    if (suppressGlass) {
      return (
        <View style={[styles.iosActiveRow, style]}>
          {pillHost}
          {cancelSlot}
        </View>
      );
    }

    return (
      <LiquidGlassContainer spacing={CANCEL_BTN_GAP} style={[styles.iosActiveRow, style]}>
        {pillHost}
        {cancelSlot}
      </LiquidGlassContainer>
    );
  }

  return (
    <View style={[styles.androidRow, style]}>
      <GlassSurface
        radius={22}
        role="chip"
        interactive={false}
        frostedOnly
        style={[
          styles.bar,
          styles.iosFlexPill,
          {
            borderColor: focused ? palette.tintBorder : palette.hairline,
          },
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
          onFocus={() => {
            focusedRef.current = true;
            setFocused(true);
          }}
          onBlur={() => {
            focusedRef.current = false;
            setFocused(false);
          }}
          placeholder={placeholder}
          placeholderTextColor={placeholderCol}
          style={[styles.input, { color: palette.label }]}
          autoFocus={autoFocus}
          autoCorrect={autoCorrect}
          returnKeyType={returnKeyType}
          onSubmitEditing={() => {
            inputRef.current?.blur();
            Keyboard.dismiss();
            onSubmitEditing?.();
          }}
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
            <MaterialCommunityIcons name="close-circle" size={18} color={palette.labelTertiary} />
          </ScalePressable>
        ) : null}
        {right ?? null}
      </GlassSurface>
      {cancelMounted ? (
        <Reanimated.View
          pointerEvents={showCancel ? 'box-none' : 'none'}
          style={[styles.cancelSlot, cancelSlotAnimStyle]}
        >
          <Reanimated.View
            style={[styles.cancelBtnWrap, cancelBtnTransformStyle, cancelBtnOpacityStyle]}
          >
            <ScalePressable
              onPress={handleClose}
              disabled={!showCancel}
              pressedScale={0.92}
              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
              accessibilityRole="button"
              accessibilityLabel={t('取消')}
            >
              <GlassSurface
                radius={21}
                role="chip"
                interactive={false}
                frostedOnly
                style={[styles.androidCloseBtn, { borderColor: palette.hairline }]}
              >
                <MaterialCommunityIcons name="close" size={18} color={palette.label} />
              </GlassSurface>
            </ScalePressable>
          </Reanimated.View>
        </Reanimated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  androidRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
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
    overflow: 'visible',
  },
  iosFlexPill: {
    flex: 1,
    minWidth: 0,
  },
  iosGlassShadow: {
    borderRadius: 22,
    borderCurve: 'continuous',
    overflow: 'visible',
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.08,
        shadowRadius: 12,
      },
      default: null,
    }),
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
    backgroundColor: 'transparent',
    overflow: 'visible',
  },
  iosInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    minHeight: 42,
  },
  cancelSlot: {
    height: CANCEL_BTN_SIZE,
    justifyContent: 'center',
    alignItems: 'flex-end',
    overflow: 'visible',
  },
  cancelBtnWrap: {
    width: CANCEL_BTN_SIZE,
    height: CANCEL_BTN_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  iosGlassCloseBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'transparent',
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
  androidCloseBtn: {
    width: 42,
    height: 42,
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
