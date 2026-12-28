import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  PlatformColor,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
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
  type SharedValue,
} from 'react-native-reanimated';
import { LiquidGlassView } from 'react-native-liquid-glassmorphism';
import MaterialCommunityIcons from 'react-native-vector-icons/MaterialCommunityIcons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { computeDuoStageInsets, useDuoLayout } from '../hooks/useDuoLayout';
import { useAccessibilityPrefs } from '../hooks/useAccessibilityPrefs';
import { useBottomDockVisible } from './DockPortal';
import { GlassBackdropProvider } from './GlassBackdropContext';
import { fontFamily, usePalette } from '../theme';

export interface PopoverAnchorRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LiquidGlassPopoverMenuItem {
  key: string;
  label: string;
  subtitle?: string;
  icon?: string;
  selected?: boolean;
  danger?: boolean;
  tint?: boolean;
  disabled?: boolean;
  loading?: boolean;
  onPress: () => void;
}

export interface LiquidGlassPopoverMenuProps {
  visible: boolean;
  onClose: () => void;
  items: LiquidGlassPopoverMenuItem[];
  anchor?: PopoverAnchorRect | null;
  title?: string;
  subtitle?: string;
  header?: React.ReactNode;
  width?: number;
  maxHeight?: number;
  align?: 'left' | 'right' | 'center';
  placement?: 'auto' | 'below' | 'above';
}

const OPEN_SPRING = { damping: 20, stiffness: 340, mass: 0.78 } as const;
const CLOSE_DURATION_MS = 150;

const PopoverMenuItemRow = React.memo(function PopoverMenuItemRow({
  item,
  index,
  openAbove,
  progressSV,
  reduceMotion,
  showSectionDivider,
  dividerColor,
  inkColor,
  secondaryInk,
  selectedBg,
  pressedBg,
  dangerPressedBg,
  tintColor,
  dangerColor,
  onSelect,
}: {
  item: LiquidGlassPopoverMenuItem;
  index: number;
  openAbove: boolean;
  progressSV: SharedValue<number>;
  reduceMotion: boolean;
  showSectionDivider: boolean;
  dividerColor: string;
  inkColor: string;
  secondaryInk: string;
  selectedBg: string;
  pressedBg: string;
  dangerPressedBg: string;
  tintColor: string;
  dangerColor: string;
  onSelect: (item: LiquidGlassPopoverMenuItem) => void;
}) {
  const staggerStart = Math.min(0.32, index * 0.045);
  const staggerEnd = Math.min(0.95, staggerStart + 0.55);
  const dir = openAbove ? 1 : -1;

  const itemAnimStyle = useAnimatedStyle(() => {
    if (reduceMotion) {
      return { opacity: 1, transform: [{ translateY: 0 }] };
    }
    const p = progressSV.value;
    const opacity = interpolate(p, [staggerStart, staggerEnd], [0, 1], Extrapolation.CLAMP);
    const ty = interpolate(p, [staggerStart, staggerEnd], [dir * 6, 0], Extrapolation.CLAMP);
    return {
      opacity,
      transform: [{ translateY: ty }],
    };
  }, [dir, reduceMotion, staggerEnd, staggerStart]);

  const itemColor = item.danger
    ? dangerColor
    : item.tint
      ? tintColor
      : inkColor;

  return (
    <Reanimated.View style={itemAnimStyle}>
      {showSectionDivider ? (
        <View style={[styles.sectionDivider, { backgroundColor: dividerColor }]} />
      ) : null}
      <Pressable
        disabled={item.disabled || item.loading}
        onPress={() => onSelect(item)}
        accessibilityRole="menuitem"
        accessibilityLabel={item.label}
        accessibilityState={{ selected: !!item.selected, disabled: !!item.disabled }}
        style={({ pressed }) => [
          styles.row,
          item.selected && { backgroundColor: selectedBg },
          pressed && {
            backgroundColor: item.danger ? dangerPressedBg : pressedBg,
            transform: [{ scale: 0.985 }],
          },
          item.disabled && styles.rowDisabled,
        ]}
      >
        {item.icon ? (
          <View style={styles.leadingIcon}>
            {item.loading ? (
              <ActivityIndicator size="small" color={itemColor} />
            ) : (
              <MaterialCommunityIcons name={item.icon as any} size={18} color={itemColor} />
            )}
          </View>
        ) : item.loading ? (
          <View style={styles.leadingIcon}>
            <ActivityIndicator size="small" color={itemColor} />
          </View>
        ) : null}

        <View style={styles.labelCol}>
          <Text
            style={[
              styles.rowLabel,
              { color: itemColor },
              item.selected && styles.rowLabelSelected,
            ]}
            numberOfLines={1}
          >
            {item.label}
          </Text>
          {item.subtitle ? (
            <Text style={[styles.rowSubtitle, { color: secondaryInk }]} numberOfLines={1}>
              {item.subtitle}
            </Text>
          ) : null}
        </View>

        {item.selected ? (
          <View style={styles.checkWrap}>
            <MaterialCommunityIcons name="check" size={17} color={inkColor} />
          </View>
        ) : null}
      </Pressable>
    </Reanimated.View>
  );
});

/**
 * Helper to measure a View ref's window rect for anchoring a LiquidGlassPopoverMenu.
 */
export function measureAnchorRect(
  node: View | null,
  cb: (rect: PopoverAnchorRect | null) => void,
) {
  if (!node || typeof node.measureInWindow !== 'function') {
    cb(null);
    return;
  }
  node.measureInWindow((x, y, width, height) => {
    if (
      Number.isFinite(x) &&
      Number.isFinite(y) &&
      Number.isFinite(width) &&
      Number.isFinite(height) &&
      (width > 0 || height > 0)
    ) {
      cb({ x, y, width, height });
    } else {
      cb(null);
    }
  });
}

/**
 * Native iOS 26/27 Liquid Glass floating popover menu matching the system Phone/Messages
 * menu hierarchy and motion:
 * - Zero dark full-screen backdrop mask (transparent tap-catcher above chrome).
 * - Floats anchored directly to its trigger button and springs/morphs out from the trigger corner.
 * - Uses native `LiquidGlassView` for the outer shell and flat rows inside (`GlassBackdropProvider`).
 */
export const LiquidGlassPopoverMenu = React.memo(function LiquidGlassPopoverMenu({
  visible,
  onClose,
  items,
  anchor,
  title,
  subtitle,
  header,
  width = 236,
  maxHeight = 360,
  align = 'right',
  placement = 'auto',
}: LiquidGlassPopoverMenuProps) {
  const palette = usePalette();
  const isDark = palette.name === 'dark';
  const insets = useSafeAreaInsets();
  const duo = useDuoLayout();
  const dockVisible = useBottomDockVisible();
  const stageInsets = computeDuoStageInsets(duo, dockVisible);
  const { reduceMotion } = useAccessibilityPrefs();

  const isIos = Platform.OS === 'ios';
  const [mounted, setMounted] = useState(visible);
  const [measuredH, setMeasuredH] = useState(0);
  const closingRef = useRef(false);

  // On iOS 26/27, NEVER animate opacity < 1 on an ancestor of LiquidGlassView:
  // offscreen group compositing disables live UIGlassEffect backdrop refraction.
  // Instead, morph/swell the glass shell smoothly out of the trigger button's edge
  // while staggering the inner menu items into focus inside the already-refracting glass.
  const progressSV = useSharedValue(visible ? 1 : 0);
  const androidOpacitySV = useSharedValue(visible ? 1 : 0);

  useEffect(() => {
    if (visible) {
      closingRef.current = false;
      setMounted(true);
      if (reduceMotion) {
        progressSV.value = 1;
        androidOpacitySV.value = 1;
      } else {
        progressSV.value = withSpring(1, OPEN_SPRING);
        androidOpacitySV.value = withTiming(1, {
          duration: 120,
          easing: Easing.out(Easing.cubic),
        });
      }
    } else if (mounted) {
      if (reduceMotion) {
        progressSV.value = 0;
        androidOpacitySV.value = 0;
        setMounted(false);
      } else {
        progressSV.value = withTiming(
          0,
          { duration: CLOSE_DURATION_MS, easing: Easing.out(Easing.cubic) },
          (finished) => {
            if (finished) runOnJS(setMounted)(false);
          },
        );
        androidOpacitySV.value = withTiming(0, {
          duration: CLOSE_DURATION_MS,
          easing: Easing.out(Easing.cubic),
        });
      }
    }
  }, [androidOpacitySV, mounted, progressSV, reduceMotion, visible]);

  const finishClose = useCallback(() => {
    setMounted(false);
    closingRef.current = false;
    onClose();
  }, [onClose]);

  const requestDismiss = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    if (reduceMotion) {
      finishClose();
      return;
    }
    progressSV.value = withTiming(
      0,
      { duration: CLOSE_DURATION_MS, easing: Easing.out(Easing.cubic) },
      (finished) => {
        if (finished) runOnJS(finishClose)();
      },
    );
    androidOpacitySV.value = withTiming(0, {
      duration: CLOSE_DURATION_MS,
      easing: Easing.out(Easing.cubic),
    });
  }, [androidOpacitySV, finishClose, progressSV, reduceMotion]);

  const handleSelectItem = useCallback((item: LiquidGlassPopoverMenuItem) => {
    if (closingRef.current) return;
    item.onPress();
  }, []);

  const screenW = Math.max(320, duo.width);
  const screenH = Math.max(480, duo.height);
  const minLeft = Math.max(12, stageInsets.left + 8);
  const maxRight = Math.max(minLeft + 180, screenW - Math.max(12, stageInsets.right + 8));
  const clampedWidth = Math.min(width, maxRight - minLeft);
  const safeTop = Math.max(16, insets.top + 8);
  const safeBottom = Math.max(16, insets.bottom + 12);
  const effectiveMaxH = Math.min(maxHeight, Math.max(180, screenH - safeTop - safeBottom - 16));
  const estItemCount = Math.max(1, items.length);
  const estHeight = Math.min(
    effectiveMaxH,
    measuredH > 0 ? measuredH : estItemCount * 44 + (title || subtitle || header ? 46 : 14),
  );

  let menuLeft = (screenW - clampedWidth) / 2;
  let menuTop = Math.max(safeTop, (screenH - estHeight) / 2);
  let originXRatio = 0; // -1 left, 0 center, +1 right
  let originYRatio = -0.35; // -1 top, 0 center, +1 bottom
  let openAbove = false;

  if (anchor) {
    if (align === 'left') {
      menuLeft = anchor.x;
    } else if (align === 'center') {
      menuLeft = anchor.x + anchor.width / 2 - clampedWidth / 2;
    } else {
      menuLeft = anchor.x + anchor.width - clampedWidth;
    }
    menuLeft = Math.max(minLeft, Math.min(maxRight - clampedWidth, menuLeft));

    const spaceBelow = screenH - safeBottom - (anchor.y + anchor.height + 6);
    const spaceAbove = anchor.y - 6 - safeTop;
    openAbove =
      placement === 'above' ||
      (placement === 'auto' && spaceBelow < estHeight && spaceAbove > spaceBelow);

    if (openAbove) {
      menuTop = Math.max(safeTop, anchor.y - 6 - estHeight);
      originYRatio = 1;
    } else {
      menuTop = Math.min(
        Math.max(safeTop, screenH - safeBottom - estHeight),
        anchor.y + anchor.height + 6,
      );
      originYRatio = -1;
    }

    const anchorCenterX = anchor.x + anchor.width / 2;
    const menuCenterX = menuLeft + clampedWidth / 2;
    const normX = clampedWidth > 0 ? (anchorCenterX - menuCenterX) / (clampedWidth / 2) : 0;
    originXRatio = Math.max(-0.88, Math.min(0.88, normX));
  }

  const halfW = clampedWidth / 2;
  const halfH = estHeight / 2;
  // Swell smoothly from the trigger button's proportions (liquid morph feel)
  // down to 0.02 at p=0 so closing retracts cleanly with zero residual glass speck.
  const morphAnchorScaleX = anchor ? Math.max(0.32, Math.min(0.96, anchor.width / clampedWidth)) : 0.35;
  const morphAnchorScaleY = anchor ? Math.max(0.14, Math.min(0.42, anchor.height / Math.max(44, estHeight))) : 0.22;
  const detachOffset = anchor ? (openAbove ? 8 : -8) : openAbove ? 10 : -10;

  const popoverAnimStyle = useAnimatedStyle(() => {
    const p = progressSV.value;
    const clampedP = Math.max(0, p);
    const scaleX = interpolate(
      clampedP,
      [0, 0.14, 1],
      [0.02, morphAnchorScaleX, 1],
      Extrapolation.EXTEND,
    );
    const scaleY = interpolate(
      clampedP,
      [0, 0.12, 1],
      [0.02, morphAnchorScaleY, 1],
      Extrapolation.EXTEND,
    );
    const safeScaleX = Math.max(0.01, scaleX);
    const safeScaleY = Math.max(0.01, scaleY);
    const tx = originXRatio * halfW * (1 - safeScaleX);
    const ty =
      originYRatio * halfH * (1 - safeScaleY) +
      interpolate(clampedP, [0, 1], [detachOffset, 0], Extrapolation.CLAMP);

    if (isIos) {
      return {
        transform: [{ translateX: tx }, { translateY: ty }, { scaleX: safeScaleX }, { scaleY: safeScaleY }],
      };
    }
    return {
      opacity: androidOpacitySV.value,
      transform: [{ translateX: tx }, { translateY: ty }, { scaleX: safeScaleX }, { scaleY: safeScaleY }],
    };
  }, [
    androidOpacitySV,
    detachOffset,
    halfH,
    halfW,
    isIos,
    morphAnchorScaleX,
    morphAnchorScaleY,
    originXRatio,
    originYRatio,
  ]);

  const headerAnimStyle = useAnimatedStyle(() => {
    if (reduceMotion) return { opacity: 1 };
    return {
      opacity: interpolate(progressSV.value, [0.08, 0.45], [0, 1], Extrapolation.CLAMP),
    };
  }, [reduceMotion]);

  if (!mounted) return null;

  const inkColor = isIos ? (PlatformColor('label') as unknown as string) : palette.label;
  const secondaryInk = isIos
    ? (PlatformColor('secondaryLabel') as unknown as string)
    : palette.labelSecondary;
  const dividerColor = isDark ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.09)';
  const selectedRowBg = isDark ? 'rgba(255,255,255,0.16)' : 'rgba(15,23,42,0.075)';
  const pressedRowBg = isDark ? 'rgba(255,255,255,0.20)' : 'rgba(15,23,42,0.10)';
  const dangerPressedBg = isDark ? 'rgba(255,59,48,0.20)' : 'rgba(255,59,48,0.10)';

  const menuBody = (
    <GlassBackdropProvider>
      {header ? (
        <Reanimated.View style={[styles.headerWrap, { borderBottomColor: dividerColor }, headerAnimStyle]}>
          {header}
        </Reanimated.View>
      ) : title || subtitle ? (
        <Reanimated.View style={[styles.headerWrap, { borderBottomColor: dividerColor }, headerAnimStyle]}>
          {title ? (
            <Text style={[styles.headerTitle, { color: secondaryInk }]} numberOfLines={1}>
              {title}
            </Text>
          ) : null}
          {subtitle ? (
            <Text style={[styles.headerSubtitle, { color: secondaryInk }]} numberOfLines={2}>
              {subtitle}
            </Text>
          ) : null}
        </Reanimated.View>
      ) : null}

      <ScrollView
        bounces={false}
        showsVerticalScrollIndicator={false}
        style={{ maxHeight: effectiveMaxH - (title || subtitle || header ? 46 : 0) }}
        contentContainerStyle={styles.listContent}
      >
        {items.map((item, idx) => {
          const prev = idx > 0 ? items[idx - 1] : null;
          const showSectionDivider = Boolean(idx > 0 && item.danger && !prev?.danger);
          return (
            <PopoverMenuItemRow
              key={item.key}
              item={item}
              index={idx}
              openAbove={openAbove}
              progressSV={progressSV}
              reduceMotion={reduceMotion}
              showSectionDivider={showSectionDivider}
              dividerColor={dividerColor}
              inkColor={inkColor}
              secondaryInk={secondaryInk}
              selectedBg={selectedRowBg}
              pressedBg={pressedRowBg}
              dangerPressedBg={dangerPressedBg}
              tintColor={palette.tint}
              dangerColor={palette.danger}
              onSelect={handleSelectItem}
            />
          );
        })}
      </ScrollView>
    </GlassBackdropProvider>
  );

  return (
    <Modal
      visible
      transparent
      animationType="none"
      presentationStyle="overFullScreen"
      statusBarTranslucent
      navigationBarTranslucent
      supportedOrientations={['portrait', 'landscape', 'landscape-left', 'landscape-right']}
      onRequestClose={requestDismiss}
    >
      <View style={styles.root} pointerEvents="box-none">
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={requestDismiss}
          accessibilityRole="button"
          accessibilityLabel="dismiss"
        />
        <Reanimated.View
          onLayout={(e) => {
            const h = e.nativeEvent.layout.height;
            if (h > 0 && Math.abs(h - measuredH) > 1) setMeasuredH(h);
          }}
          style={[
            styles.popoverShell,
            {
              left: menuLeft,
              top: menuTop,
              width: clampedWidth,
              shadowColor: isDark ? '#000000' : '#1E2436',
            },
            popoverAnimStyle,
          ]}
        >
          {isIos ? (
            <LiquidGlassView
              variant="regular"
              interactive={false}
              borderRadius={22}
              style={styles.iosGlassSurface}
            >
              {menuBody}
            </LiquidGlassView>
          ) : (
            <View
              style={[
                styles.androidSurface,
                {
                  backgroundColor: palette.surfaceElevated,
                  borderColor: palette.hairline,
                },
              ]}
            >
              {menuBody}
            </View>
          )}
        </Reanimated.View>
      </View>
    </Modal>
  );
});

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  popoverShell: {
    position: 'absolute',
    borderRadius: 22,
    borderCurve: 'continuous',
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.22,
    shadowRadius: 28,
    elevation: 14,
  },
  iosGlassSurface: {
    width: '100%',
    overflow: 'visible',
  },
  androidSurface: {
    width: '100%',
    borderRadius: 22,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  headerWrap: {
    paddingHorizontal: 14,
    paddingTop: 11,
    paddingBottom: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerTitle: {
    fontSize: 12,
    fontFamily: fontFamily.system,
    fontWeight: '700',
  },
  headerSubtitle: {
    fontSize: 11.5,
    fontFamily: fontFamily.system,
    fontWeight: '500',
    marginTop: 2,
    lineHeight: 15,
  },
  listContent: {
    padding: 6,
    gap: 2,
  },
  sectionDivider: {
    height: StyleSheet.hairlineWidth,
    marginHorizontal: 10,
    marginVertical: 4,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 42,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 14,
    borderCurve: 'continuous',
  },
  leadingIcon: {
    width: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  labelCol: {
    flex: 1,
    minWidth: 0,
  },
  rowLabel: {
    fontSize: 15,
    fontFamily: fontFamily.system,
    fontWeight: '500',
  },
  rowLabelSelected: {
    fontWeight: '700',
  },
  rowSubtitle: {
    fontSize: 12,
    fontFamily: fontFamily.system,
    fontWeight: '400',
    marginTop: 1,
  },
  checkWrap: {
    width: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowDisabled: {
    opacity: 0.42,
  },
});

export default LiquidGlassPopoverMenu;
