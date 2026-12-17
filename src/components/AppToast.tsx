import React, { useEffect, useRef } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import MaterialCommunityIcons from 'react-native-vector-icons/MaterialCommunityIcons';
import { LiquidGlassView } from 'react-native-liquid-glassmorphism';
import { GlassSurface } from './GlassSurface';
import { useAccessibilityPrefs } from '../hooks/useAccessibilityPrefs';
import { useDuoLayout } from '../hooks/useDuoLayout';
import { useSafeAreaInsets } from '../hooks/useSafeAreaInsets';
import { useBottomDockVisible } from './DockPortal';
import { shouldRenderToast, toastDurationMs, useUiStore } from '../store';
import { usePalette } from '../theme';
import { typography } from '../theme/typography';

const EXIT_DURATION_MS = 140;

type ToastTone = 'success' | 'error' | 'info';

function inferToastTone(message: string): ToastTone {
  if (
    /失败|错误|异常|超时|无法|拒绝|不足|未找到|failed|error|timeout|unable|invalid|expired|失敗|エラー|실패|오류/i.test(
      message,
    )
  )
    return 'error';
  if (
    /成功|已更新|已保存|已复制|已完成|下载完成|已加入下载|已是最新|已连接|已发送|已删除|已登录|已退出|success|saved|copied|updated|completed|connected|sent|deleted|成功|保存|コピー|성공|저장/i.test(
      message,
    )
  )
    return 'success';
  return 'info';
}

export default function AppToast({
  passive = false,
  bottomOffset,
}: {
  passive?: boolean;
  bottomOffset?: number;
} = {}) {
  const message = useUiStore((state) => state.toastMessage);
  const explicitTone = useUiStore((state) => state.toastTone);
  const toastId = useUiStore((state) => state.toastId);
  const hideToast = useUiStore((state) => state.hideToast);
  const palette = usePalette();
  const isDark = palette.name === 'dark';
  const { reduceMotion } = useAccessibilityPrefs();
  const insets = useSafeAreaInsets();
  const duo = useDuoLayout();
  const dockVisible = useBottomDockVisible();
  const ty = useSharedValue(10);
  // Keep initial opacity > 0 on iOS so UIGlassEffect performs its first backdrop pass immediately.
  const initialOp = Platform.OS === 'ios' ? 0.02 : 0;
  const op = useSharedValue(initialOp);
  const sc = useSharedValue(0.96);
  const mountedToastIdRef = useRef(passive ? useUiStore.getState().toastId : 0);
  const shouldShow = shouldRenderToast({
    message,
    toastId,
    passive,
    mountedToastId: mountedToastIdRef.current,
  });

  const animStyle = useAnimatedStyle(() => ({
    opacity: op.value,
    transform: [{ translateY: ty.value }, { scale: sc.value }],
  }));

  useEffect(() => {
    if (!shouldShow) {
      ty.value = reduceMotion ? 0 : 10;
      op.value = initialOp;
      sc.value = reduceMotion ? 1 : 0.96;
      return;
    }

    if (reduceMotion) {
      ty.value = 0;
      op.value = 1;
      sc.value = 1;
    } else {
      ty.value = 10;
      op.value = initialOp;
      sc.value = 0.96;
      const enterEase = Easing.out(Easing.cubic);
      ty.value = withTiming(0, { duration: 180, easing: enterEase });
      op.value = withTiming(1, { duration: 180, easing: enterEase });
      sc.value = withTiming(1, { duration: 180, easing: enterEase });
    }

    const duration = toastDurationMs(message);
    let clearTimer: ReturnType<typeof setTimeout> | null = null;
    const exitTimer = setTimeout(() => {
      if (reduceMotion) {
        op.value = 0;
      } else {
        const exitEase = Easing.in(Easing.cubic);
        ty.value = withTiming(8, { duration: EXIT_DURATION_MS, easing: exitEase });
        op.value = withTiming(0, { duration: EXIT_DURATION_MS, easing: exitEase });
        sc.value = withTiming(0.97, { duration: EXIT_DURATION_MS, easing: exitEase });
      }
      if (!passive) {
        clearTimer = setTimeout(
          () => {
            clearTimer = null;
            hideToast(toastId);
          },
          reduceMotion ? 0 : EXIT_DURATION_MS + 30,
        );
      }
    }, duration);
    return () => {
      clearTimeout(exitTimer);
      if (clearTimer) {
        clearTimeout(clearTimer);
        clearTimer = null;
      }
    };
  }, [hideToast, initialOp, message, op, passive, reduceMotion, sc, shouldShow, toastId, ty]);

  if (!shouldShow) return null;

  const tone = explicitTone ?? inferToastTone(message);
  const toneColor =
    tone === 'error' ? palette.danger : tone === 'success' ? palette.success : palette.tint;
  const toneSoft =
    tone === 'error'
      ? palette.dangerSoft
      : tone === 'success'
        ? palette.successSoft
        : palette.tintSoft;
  const iconName =
    tone === 'error' ? 'alert-circle' : tone === 'success' ? 'check-circle' : 'information-outline';

  const content = (
    <>
      <View style={[styles.iconWrap, { backgroundColor: toneSoft }]}>
        <MaterialCommunityIcons name={iconName} size={17} color={toneColor} />
      </View>
      <Text
        numberOfLines={2}
        ellipsizeMode="tail"
        style={[typography.footnote, styles.message, { color: palette.label }]}
      >
        {message}
      </Text>
    </>
  );

  // Float cleanly above the bottom composer bar / dock, horizontally centered across all screens.
  const resolvedBottom =
    bottomOffset ?? Math.max(insets.bottom, 12) + (dockVisible && duo.railPlacement === 'bottom' ? 84 : 74);

  return (
    <Animated.View
      pointerEvents="none"
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      style={[
        styles.outer,
        {
          bottom: resolvedBottom,
          left: 16,
          right: 16,
        },
        animStyle,
      ]}
    >
      {Platform.OS === 'ios' ? (
        <View
          style={[
            styles.iosShadowWrap,
            { shadowColor: isDark ? '#000000' : '#262B3A' },
          ]}
        >
          <LiquidGlassView
            variant="regular"
            interactive={false}
            borderRadius={22}
            style={styles.iosGlassBanner}
          >
            {content}
          </LiquidGlassView>
        </View>
      ) : (
        <GlassSurface
          role="toast"
          radius={22}
          style={[
            styles.banner,
            {
              borderColor: palette.innerStroke,
            },
          ]}
        >
          {content}
        </GlassSurface>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  outer: {
    position: 'absolute',
    left: 16,
    right: 16,
    zIndex: 9999,
    alignItems: 'center',
  },
  iosShadowWrap: {
    alignSelf: 'center',
    borderRadius: 22,
    borderCurve: 'continuous',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.16,
    shadowRadius: 18,
  },
  iosGlassBanner: {
    alignSelf: 'center',
    minWidth: 168,
    maxWidth: 460,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingLeft: 9,
    paddingRight: 16,
    paddingVertical: 7,
    borderRadius: 22,
    borderCurve: 'continuous',
    overflow: 'visible',
  },
  banner: {
    alignSelf: 'center',
    minWidth: 168,
    maxWidth: 460,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingLeft: 9,
    paddingRight: 16,
    paddingVertical: 7,
    borderRadius: 22,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    ...Platform.select({
      android: { elevation: 6 },
      default: null,
    }),
  },
  iconWrap: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
  },
  message: {
    flexShrink: 1,
    minWidth: 0,
    fontWeight: '600',
    lineHeight: 18,
  },
});
