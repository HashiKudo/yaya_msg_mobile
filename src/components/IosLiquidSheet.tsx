import React, { createContext, useCallback, useContext, useEffect } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Reanimated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { LiquidGlassView } from 'react-native-liquid-glassmorphism';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  computeDuoStageInsets,
  computeSheetOcclusionTop,
  useDuoLayout,
  useTabletopLayout,
} from '../hooks/useDuoLayout';
import { useBottomDockVisible } from './DockPortal';
import { GlassBackdropProvider } from './GlassBackdropContext';
import { usePalette } from '../theme';

export interface SheetBounds {
  left: number;
  right: number;
}

const SheetBoundsContext = createContext<SheetBounds | null>(null);

export const SheetBoundsProvider = SheetBoundsContext.Provider;

export function useSheetBounds(): SheetBounds | null {
  return useContext(SheetBoundsContext);
}

export interface IosLiquidSheetProps {
  visible: boolean;
  onClose: () => void;
  children: React.ReactNode;
  maxWidth?: number;
  maxHeightRatio?: number;
  contentStyle?: StyleProp<ViewStyle>;
  scrollable?: boolean;
  paneBounds?: SheetBounds | null;
  tintColor?: string;
}

const DISMISS_DISTANCE = 72;
const DISMISS_VELOCITY = 650;

/**
 * Bottom-anchored iOS 26/27 Liquid Glass sheet for all Duo screen postures.
 *
 * Unlike UIKit `formSheet` (which centers on regular-width unfolded Duo inner screens
 * and smears edges when resizing `preferredContentSize` over a `.clear` VC), this sheet:
 * - Always anchors cleanly to the bottom safe area (respecting Duo stage insets).
 * - Renders inside an untinted native `LiquidGlassView` at opacity 1 from frame 0
 *   (zero edge ghosting, instant backdrop refraction).
 * - Supports tap-outside and swipe-down-to-dismiss gestures.
 */
export const IosLiquidSheet = React.memo(function IosLiquidSheet({
  visible,
  onClose,
  children,
  maxWidth,
  maxHeightRatio = 0.78,
  contentStyle,
  scrollable = true,
  paneBounds,
  tintColor,
}: IosLiquidSheetProps) {
  const palette = usePalette();
  const isDark = palette.name === 'dark';
  const insets = useSafeAreaInsets();
  const duo = useDuoLayout();
  const tabletop = useTabletopLayout();
  const dockVisible = useBottomDockVisible();
  const stageInsets = computeDuoStageInsets(duo, dockVisible);
  const contextBounds = useSheetBounds();
  const activeBounds = paneBounds !== undefined ? paneBounds : contextBounds;

  const dragY = useSharedValue(0);

  useEffect(() => {
    if (visible) {
      dragY.value = 0;
    }
  }, [visible, dragY]);

  const dismissFromGesture = useCallback(() => {
    onClose();
  }, [onClose]);

  const panGesture = Gesture.Pan()
    .activeOffsetY([10, 999])
    .failOffsetX([-24, 24])
    .onUpdate((e) => {
      'worklet';
      dragY.value = Math.max(0, e.translationY);
    })
    .onEnd((e) => {
      'worklet';
      if (e.translationY > DISMISS_DISTANCE || e.velocityY > DISMISS_VELOCITY) {
        dragY.value = withTiming(
          360,
          { duration: 150, easing: Easing.out(Easing.cubic) },
          (finished) => {
            if (finished) runOnJS(dismissFromGesture)();
          },
        );
      } else {
        dragY.value = withSpring(0, { damping: 24, stiffness: 360, mass: 0.75 });
      }
    });

  const dragStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: dragY.value }],
  }));

  if (!visible || Platform.OS !== 'ios') return null;

  const effectiveLeft = activeBounds ? activeBounds.left : Math.max(10, stageInsets.left);
  const effectiveRight = activeBounds ? activeBounds.right : Math.max(10, stageInsets.right);
  const availableWidth = Math.max(240, duo.width - effectiveLeft - effectiveRight);
  const bottomPad = Math.max(10, insets.bottom);
  const occlusionTop = computeSheetOcclusionTop(duo, effectiveLeft, effectiveRight);
  const resolvedMaxWidth = Math.min(
    maxWidth ?? (tabletop.isTabletop ? availableWidth : duo.isUnfolded ? 520 : 480),
    availableWidth,
  );
  const overlayTopPad = tabletop.isTabletop
    ? Math.max(24, tabletop.bottomTop + 6, occlusionTop)
    : Math.max(24, insets.top + 12, occlusionTop);
  const availableMaxHeight = Math.max(180, duo.height - overlayTopPad - bottomPad);
  const resolvedMaxHeight = tabletop.isTabletop
    ? Math.min(availableMaxHeight, Math.max(180, tabletop.bottomHeight - bottomPad - 10))
    : Math.min(availableMaxHeight, Math.max(220, Math.round(duo.height * maxHeightRatio)));
  const grabberColor = isDark ? 'rgba(255,255,255,0.34)' : 'rgba(15,23,42,0.22)';

  return (
    <Modal
      visible
      transparent
      animationType="slide"
      presentationStyle="overFullScreen"
      statusBarTranslucent
      navigationBarTranslucent
      supportedOrientations={['portrait', 'landscape', 'landscape-left', 'landscape-right']}
      onRequestClose={onClose}
    >
      <GestureHandlerRootView style={styles.root}>
        <View
          style={[
            styles.overlay,
            {
              paddingLeft: effectiveLeft,
              paddingRight: effectiveRight,
              paddingBottom: bottomPad,
              paddingTop: overlayTopPad,
            },
          ]}
        >
          <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
          <Reanimated.View
            style={[
              styles.sheetShadow,
              {
                maxWidth: resolvedMaxWidth,
                maxHeight: resolvedMaxHeight,
                shadowColor: isDark ? '#000000' : '#1E2436',
              },
              dragStyle,
            ]}
          >
            <LiquidGlassView
              variant="regular"
              interactive={false}
              borderRadius={28}
              tintColor={tintColor}
              style={[
                styles.glassCard,
                {
                  maxHeight: resolvedMaxHeight,
                },
              ]}
            >
              <GlassBackdropProvider>
                <GestureDetector gesture={panGesture}>
                  <View style={styles.grabberZone}>
                    <View style={[styles.grabber, { backgroundColor: grabberColor }]} />
                  </View>
                </GestureDetector>
                {scrollable ? (
                  <ScrollView
                    bounces={false}
                    showsVerticalScrollIndicator={false}
                    keyboardShouldPersistTaps="handled"
                    contentContainerStyle={[styles.scrollContent, contentStyle]}
                  >
                    {children}
                  </ScrollView>
                ) : (
                  <View style={[styles.scrollContent, contentStyle]}>{children}</View>
                )}
              </GlassBackdropProvider>
            </LiquidGlassView>
          </Reanimated.View>
        </View>
      </GestureHandlerRootView>
    </Modal>
  );
});

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  overlay: {
    flex: 1,
    backgroundColor: 'transparent',
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  sheetShadow: {
    width: '100%',
    borderRadius: 28,
    borderCurve: 'continuous',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.16,
    shadowRadius: 24,
  },
  glassCard: {
    width: '100%',
    overflow: 'visible',
  },
  grabberZone: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 10,
    paddingBottom: 6,
  },
  grabber: {
    width: 38,
    height: 4.5,
    borderRadius: 2.5,
    borderCurve: 'continuous',
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 4,
    paddingBottom: 18,
  },
});

export default IosLiquidSheet;
