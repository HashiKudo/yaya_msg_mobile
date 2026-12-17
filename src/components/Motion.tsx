import React, { useEffect, useRef } from 'react';
import {
  Animated,
  Easing,
  Platform,
  Pressable,
  PressableProps,
  StyleProp,
  TouchableOpacityProps,
  ViewProps,
  ViewStyle,
} from 'react-native';
import Reanimated, {
  Easing as REasing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { LiquidGlassView } from 'react-native-liquid-glassmorphism';
import { useAccessibilityPrefs } from '../hooks/useAccessibilityPrefs';

export const EASE_OUT = Easing.out(Easing.cubic);

export const EASE_IN_OUT = Easing.bezier(0.77, 0, 0.175, 1);

const AnimatedPressable = Reanimated.createAnimatedComponent(Pressable);

interface FadeInViewProps extends Pick<ViewProps, 'pointerEvents'> {
  children: React.ReactNode;
  delay?: number;
  duration?: number;
  distance?: number;
  style?: StyleProp<ViewStyle>;
}

export function FadeInView({
  children,
  delay = 0,
  duration = 160,
  distance = 5,
  style,
  pointerEvents,
}: FadeInViewProps) {
  const { reduceMotion } = useAccessibilityPrefs();
  const progress = useSharedValue(reduceMotion ? 1 : delay > 0 ? 0 : 0.45);

  useEffect(() => {
    if (reduceMotion) {
      progress.value = 1;
      return;
    }
    progress.value = delay > 0 ? 0 : 0.45;
    progress.value = withDelay(
      delay,
      withTiming(1, { duration, easing: REasing.bezier(0.23, 1, 0.32, 1) }),
    );

    const guard = setTimeout(
      () => {
        progress.value = 1;
      },
      delay + duration + 160,
    );
    return () => clearTimeout(guard);
  }, [delay, duration, progress, reduceMotion]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ translateY: reduceMotion ? 0 : distance * (1 - progress.value) }],
  }));

  return (
    <Reanimated.View pointerEvents={pointerEvents} style={[style, animatedStyle]}>
      {children}
    </Reanimated.View>
  );
}

interface ScalePressableProps extends Omit<TouchableOpacityProps, 'style'> {
  pressedScale?: number;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}

function hasInteractiveLiquidGlassChild(children: React.ReactNode, depth = 0): boolean {
  if (depth > 2 || children == null) return false;
  let found = false;
  React.Children.forEach(children, (child) => {
    if (found || !React.isValidElement(child)) return;
    if (child.type === LiquidGlassView) {
      if ((child.props as { interactive?: boolean })?.interactive) {
        found = true;
      }
      return;
    }
    if (child.type === React.Fragment) {
      const nested = (child.props as { children?: React.ReactNode })?.children;
      if (hasInteractiveLiquidGlassChild(nested, depth + 1)) {
        found = true;
      }
    }
  });
  return found;
}

function AnimatedScalePressable({
  pressedScale = Platform.OS === 'ios' ? 0.97 : 0.97,
  activeOpacity = Platform.OS === 'ios' ? 1 : 0.9,
  onPressIn,
  onPressOut,
  style,
  children,
  disabled,
  ...props
}: ScalePressableProps) {
  const { reduceMotion } = useAccessibilityPrefs();
  const pressProgress = useSharedValue(0);
  const subtleScale = reduceMotion ? 1 : Math.max(0.975, 1 - (1 - pressedScale) * 0.25);
  const subtleOpacity = reduceMotion ? 0.84 : Math.max(0.92, 1 - (1 - activeOpacity) * 0.35);

  // On iOS 26/27, never animate ancestor opacity < 1 during press — offscreen group opacity
  // breaks live UIGlassEffect(interactive: true) optical refraction & specular bloom.
  const animatedStyle = useAnimatedStyle(() => {
    if (Platform.OS === 'ios') {
      const scale = reduceMotion ? 1 : 1 - (1 - pressedScale) * pressProgress.value;
      return { transform: [{ scale }] };
    }
    return {
      opacity: 1 - (1 - subtleOpacity) * pressProgress.value,
      transform: [{ scale: 1 - (1 - subtleScale) * pressProgress.value }],
    };
  });

  return (
    <AnimatedPressable
      {...(props as PressableProps)}
      disabled={disabled}
      onPressIn={(event) => {
        if (!disabled) {
          pressProgress.value = reduceMotion
            ? 1
            : Platform.OS === 'ios'
              ? withSpring(1, { damping: 16, stiffness: 460, mass: 0.55 })
              : withTiming(1, { duration: 55 });
        }
        onPressIn?.(event);
      }}
      onPressOut={(event) => {
        pressProgress.value = reduceMotion
          ? 0
          : Platform.OS === 'ios'
            ? withSpring(0, { damping: 11, stiffness: 360, mass: 0.6 })
            : withSpring(0, { damping: 28, stiffness: 380, mass: 0.7 });
        onPressOut?.(event);
      }}
      style={[style, animatedStyle]}
    >
      {children}
    </AnimatedPressable>
  );
}

export function ScalePressable(props: ScalePressableProps) {
  // On iOS 26/27, UIGlassEffect(interactive: true) already owns native liquid press feedback
  // in UIKit. Nesting it inside a Reanimated scale spring fights the native touch transform,
  // breaks backdrop sampling (flashing dark gray), and pumps ShadowTree::tryCommit frames
  // right as button taps trigger navigation.
  if (Platform.OS === 'ios' && hasInteractiveLiquidGlassChild(props.children)) {
    const {
      pressedScale: _pressedScale,
      activeOpacity: _activeOpacity,
      style,
      children,
      disabled,
      ...rest
    } = props;
    return (
      <Pressable {...(rest as PressableProps)} disabled={disabled} style={style}>
        {children}
      </Pressable>
    );
  }
  return <AnimatedScalePressable {...props} />;
}

export function MotionIcon({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const { reduceMotion } = useAccessibilityPrefs();
  const value = useRef(new Animated.Value(reduceMotion ? 1 : 0)).current;

  useEffect(() => {
    if (reduceMotion) {
      value.setValue(1);
      return;
    }
    value.setValue(0);
    Animated.spring(value, {
      toValue: 1,
      tension: 260,
      friction: 26,
      useNativeDriver: true,
    }).start();
  }, [value, reduceMotion]);

  return (
    <Animated.View
      style={[
        style,
        {
          opacity: value,
          transform: [
            {
              scale: value.interpolate({ inputRange: [0, 1], outputRange: [0.95, 1] }),
            },
          ],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}
