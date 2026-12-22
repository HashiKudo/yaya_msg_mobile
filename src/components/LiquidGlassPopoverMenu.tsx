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
  TouchableOpacity,
  View,
} from 'react-native';
import Reanimated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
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

const OPEN_SPRING = { damping: 22, stiffness: 380, mass: 0.72 } as const;
const CLOSE_DURATION_MS = 135;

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

  const [mounted, setMounted] = useState(visible);
  const [measuredH, setMeasuredH] = useState(0);
  const closingRef = useRef(false);

  // Start at 0.02 on iOS so UIGlassEffect performs its initial backdrop pass on frame 0.
  const initialOpacity = Platform.OS === 'ios' ? 0.02 : 0;
  const progressSV = useSharedValue(visible ? 1 : 0);
  const opacitySV = useSharedValue(visible ? 1 : initialOpacity);

  useEffect(() => {
    if (visible) {
      closingRef.current = false;
      setMounted(true);
      if (reduceMotion) {
        progressSV.value = 1;
        opacitySV.value = 1;
      } else {
        progressSV.value = 0;
        opacitySV.value = initialOpacity;
        progressSV.value = withSpring(1, OPEN_SPRING);
        opacitySV.value = withTiming(1, { duration: 120, easing: Easing.out(Easing.cubic) });
      }
    } else if (mounted) {
      if (reduceMotion) {
        progressSV.value = 0;
        opacitySV.value = 0;
        setMounted(false);
      } else {
        progressSV.value = withTiming(0, {
          duration: CLOSE_DURATION_MS,
          easing: Easing.in(Easing.cubic),
        });
        opacitySV.value = withTiming(
          0,
          { duration: CLOSE_DURATION_MS, easing: Easing.in(Easing.cubic) },
          (finished) => {
            if (finished) runOnJS(setMounted)(false);
          },
        );
      }
    }
  }, [initialOpacity, mounted, opacitySV, progressSV, reduceMotion, visible]);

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
    progressSV.value = withTiming(0, {
      duration: CLOSE_DURATION_MS,
      easing: Easing.in(Easing.cubic),
    });
    opacitySV.value = withTiming(
      0,
      { duration: CLOSE_DURATION_MS, easing: Easing.in(Easing.cubic) },
      (finished) => {
        if (finished) runOnJS(finishClose)();
      },
    );
  }, [finishClose, opacitySV, progressSV, reduceMotion]);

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
    measuredH > 0 ? measuredH : estItemCount * 48 + (title || subtitle || header ? 44 : 12),
  );

  let menuLeft = (screenW - clampedWidth) / 2;
  let menuTop = Math.max(safeTop, (screenH - estHeight) / 2);
  let originXRatio = 0; // -1 left, 0 center, +1 right
  let originYRatio = -0.35; // -1 top, 0 center, +1 bottom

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
    const openAbove =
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
    originXRatio = Math.max(-0.85, Math.min(0.85, normX));
  }

  const halfW = clampedWidth / 2;
  const halfH = estHeight / 2;

  const popoverAnimStyle = useAnimatedStyle(() => {
    const p = progressSV.value;
    const scale = 0.28 + 0.72 * p;
    const tx = originXRatio * halfW * (1 - scale);
    const ty = originYRatio * halfH * (1 - scale);
    return {
      opacity: opacitySV.value,
      transform: [{ translateX: tx }, { translateY: ty }, { scale }],
    };
  }, [halfW, halfH, originXRatio, originYRatio]);

  if (!mounted) return null;

  const isIos = Platform.OS === 'ios';
  const inkColor = isIos ? (PlatformColor('label') as unknown as string) : palette.label;
  const secondaryInk = isIos
    ? (PlatformColor('secondaryLabel') as unknown as string)
    : palette.labelSecondary;
  const dividerColor = isDark ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.10)';
  const selectedRowBg = isDark ? 'rgba(255,255,255,0.10)' : 'rgba(15,23,42,0.06)';

  const menuBody = (
    <GlassBackdropProvider>
      {header ? (
        <View style={[styles.headerWrap, { borderBottomColor: dividerColor }]}>{header}</View>
      ) : title || subtitle ? (
        <View style={[styles.headerWrap, { borderBottomColor: dividerColor }]}>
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
        </View>
      ) : null}

      <ScrollView
        bounces={false}
        showsVerticalScrollIndicator={false}
        style={{ maxHeight: effectiveMaxH - (title || subtitle || header ? 44 : 0) }}
        contentContainerStyle={styles.listContent}
      >
        {items.map((item, idx) => {
          const itemColor = item.danger
            ? palette.danger
            : item.selected || item.tint
              ? palette.tint
              : inkColor;
          return (
            <TouchableOpacity
              key={item.key}
              disabled={item.disabled || item.loading}
              activeOpacity={0.62}
              onPress={() => {
                if (closingRef.current) return;
                item.onPress();
              }}
              accessibilityRole="menuitem"
              accessibilityLabel={item.label}
              accessibilityState={{ selected: !!item.selected, disabled: !!item.disabled }}
              style={[
                styles.row,
                idx > 0 && {
                  borderTopWidth: StyleSheet.hairlineWidth,
                  borderTopColor: dividerColor,
                },
                item.selected && { backgroundColor: selectedRowBg },
                item.disabled && styles.rowDisabled,
              ]}
            >
              {item.icon ? (
                <View style={styles.leadingIcon}>
                  {item.loading ? (
                    <ActivityIndicator size="small" color={itemColor} />
                  ) : (
                    <MaterialCommunityIcons name={item.icon as any} size={19} color={itemColor} />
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
                <MaterialCommunityIcons name="check" size={18} color={palette.tint} />
              ) : null}
            </TouchableOpacity>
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
              borderRadius={24}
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
    borderRadius: 24,
    borderCurve: 'continuous',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.2,
    shadowRadius: 26,
    elevation: 14,
  },
  iosGlassSurface: {
    width: '100%',
    overflow: 'visible',
  },
  androidSurface: {
    width: '100%',
    borderRadius: 24,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  headerWrap: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerTitle: {
    fontSize: 12.5,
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
    paddingVertical: 4,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 46,
    paddingHorizontal: 16,
    paddingVertical: 11,
  },
  leadingIcon: {
    width: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  labelCol: {
    flex: 1,
    minWidth: 0,
  },
  rowLabel: {
    fontSize: 15.5,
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
  rowDisabled: {
    opacity: 0.42,
  },
});

export default LiquidGlassPopoverMenu;
