import React from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  TouchableOpacity,
  View,
  type StyleProp,
  type ViewProps,
  type ViewStyle,
} from 'react-native';
import { BlurView, type BlurTint } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { LiquidGlassView } from 'react-native-liquid-glassmorphism';
import { useAccessibilityPrefs } from '../hooks/useAccessibilityPrefs';
import { usePalette } from '../theme';
import { useBlurTarget, useIsInsideBlurTarget } from './BlurTarget';
import { GlassBackdropProvider, useInsideGlassBackdrop } from './GlassBackdropContext';

export type GlassRole =
  'card' | 'chip' | 'bar' | 'dock' | 'header' | 'selector' | 'toast' | 'modal' | 'hero';

export const IOS_CARD_GLASS_TINT_LIGHT = 'rgba(255,255,255,0.56)';
export const IOS_CARD_GLASS_TINT_DARK = 'rgba(26,28,38,0.44)';
export const IOS_CARD_GLASS_TINT_SELECTED_LIGHT = 'rgba(255,228,236,0.70)';
export const IOS_CARD_GLASS_TINT_SELECTED_DARK = 'rgba(72,30,44,0.56)';

const CARD_OUTER_LAYOUT_KEYS = new Set<string>([
  'margin',
  'marginTop',
  'marginBottom',
  'marginLeft',
  'marginRight',
  'marginHorizontal',
  'marginVertical',
  'marginStart',
  'marginEnd',
  'flex',
  'flexGrow',
  'flexShrink',
  'flexBasis',
  'width',
  'minWidth',
  'maxWidth',
  'height',
  'minHeight',
  'maxHeight',
  'aspectRatio',
  'alignSelf',
  'position',
  'top',
  'bottom',
  'left',
  'right',
  'start',
  'end',
  'zIndex',
  'transform',
]);

const CARD_STRIP_STYLE_KEYS = new Set<string>([
  'backgroundColor',
  'borderWidth',
  'borderColor',
  'borderTopWidth',
  'borderBottomWidth',
  'borderLeftWidth',
  'borderRightWidth',
  'borderStartWidth',
  'borderEndWidth',
  'borderRadius',
  'borderTopLeftRadius',
  'borderTopRightRadius',
  'borderBottomLeftRadius',
  'borderBottomRightRadius',
  'borderCurve',
  'overflow',
  'shadowColor',
  'shadowOffset',
  'shadowOpacity',
  'shadowRadius',
  'elevation',
  'opacity',
]);

function splitIosCardStyle(incoming: ViewStyle | undefined): {
  outerLayout: ViewStyle;
  innerContent: ViewStyle;
  fillOuterHeight: boolean;
} {
  const outerLayout: Record<string, unknown> = {};
  const innerContent: Record<string, unknown> = {};
  if (incoming) {
    for (const [k, v] of Object.entries(incoming)) {
      if (v === undefined || CARD_STRIP_STYLE_KEYS.has(k)) continue;
      if (CARD_OUTER_LAYOUT_KEYS.has(k)) {
        outerLayout[k] = v;
      } else {
        innerContent[k] = v;
      }
    }
  }
  const fillOuterHeight =
    outerLayout.flex !== undefined ||
    outerLayout.flexGrow !== undefined ||
    outerLayout.height !== undefined ||
    outerLayout.aspectRatio !== undefined ||
    (outerLayout.position === 'absolute' &&
      outerLayout.top !== undefined &&
      outerLayout.bottom !== undefined);
  if (outerLayout.minHeight !== undefined) {
    innerContent.minHeight = outerLayout.minHeight;
  }
  if (outerLayout.maxHeight !== undefined) {
    innerContent.maxHeight = outerLayout.maxHeight;
  }
  return {
    outerLayout: outerLayout as ViewStyle,
    innerContent: innerContent as ViewStyle,
    fillOuterHeight,
  };
}

interface Material {
  intensity: number;

  reduction: number;

  blurTint: BlurTint;

  overlay: string;

  frostedOverlay: string;

  opaqueOverlay: string;

  stroke: string;

  highlight: number;
}

const HIGHLIGHT_LOCATIONS = [0, 0.42, 1] as const;

const BLUR_REDUCTION = Platform.OS === 'android' ? 12 : 4;
const CHROME_BLUR_REDUCTION = Platform.OS === 'android' ? 10 : 4;

const CARD_MATERIAL: { light: Material; dark: Material } = {
  light: {
    intensity: 0,
    reduction: BLUR_REDUCTION,
    blurTint: 'light',
    overlay: '#F4F5F9',
    frostedOverlay: '#F4F5F9',
    opaqueOverlay: '#F4F5F9',
    stroke: 'rgba(0,0,0,0.06)',
    highlight: 0.2,
  },
  dark: {
    intensity: 0,
    reduction: BLUR_REDUCTION,
    blurTint: 'dark',
    overlay: '#1C1C1F',
    frostedOverlay: '#1C1C1F',
    opaqueOverlay: '#1C1C1F',
    stroke: 'rgba(255,255,255,0.10)',
    highlight: 0.1,
  },
};

const CHIP_MATERIAL: { light: Material; dark: Material } = {
  light: {
    intensity: 64,
    reduction: BLUR_REDUCTION,
    blurTint: 'light',
    overlay: 'rgba(255,255,255,0.30)',
    frostedOverlay: 'rgba(255,255,255,0.72)',
    opaqueOverlay: 'rgba(244,245,249,0.95)',
    stroke: 'rgba(255,255,255,0.68)',
    highlight: 0.24,
  },
  dark: {
    intensity: 70,
    reduction: BLUR_REDUCTION,
    blurTint: 'dark',
    overlay: 'rgba(20,20,26,0.40)',
    frostedOverlay: 'rgba(28,28,36,0.76)',
    opaqueOverlay: 'rgba(28,28,36,0.95)',
    stroke: 'rgba(255,255,255,0.12)',
    highlight: 0.1,
  },
};

const CHROME_MATERIAL: { light: Material; dark: Material } = {
  light: {
    intensity: 55,
    reduction: CHROME_BLUR_REDUCTION,
    blurTint: 'default',
    overlay: 'rgba(255,255,255,0.32)',
    frostedOverlay: 'rgba(244,245,251,0.88)',
    opaqueOverlay: 'rgba(244,245,251,0.96)',
    stroke: 'rgba(18,22,36,0.08)',
    highlight: 0.45,
  },
  dark: {
    intensity: 55,
    reduction: CHROME_BLUR_REDUCTION,
    blurTint: 'systemUltraThinMaterialDark',
    overlay: 'rgba(18,18,26,0.22)',
    frostedOverlay: 'rgba(28,28,36,0.84)',
    opaqueOverlay: 'rgba(28,28,36,0.95)',
    stroke: 'rgba(255,255,255,0.16)',
    highlight: 0.14,
  },
};

const DOCK_MATERIAL: { light: Material; dark: Material } = {
  light: {
    intensity: 62,
    reduction: CHROME_BLUR_REDUCTION,
    blurTint: 'light',
    overlay: 'rgba(255,255,255,0.46)',
    frostedOverlay: 'rgba(250,251,255,0.82)',
    opaqueOverlay: 'rgba(246,247,251,0.97)',
    stroke: 'rgba(255,255,255,0.90)',
    highlight: 0.58,
  },
  dark: {
    intensity: 64,
    reduction: CHROME_BLUR_REDUCTION,
    blurTint: 'systemUltraThinMaterialDark',
    overlay: 'rgba(26,26,36,0.36)',
    frostedOverlay: 'rgba(34,34,46,0.78)',
    opaqueOverlay: 'rgba(28,28,38,0.96)',
    stroke: 'rgba(255,255,255,0.24)',
    highlight: 0.22,
  },
};

const SELECTOR: { light: Material; dark: Material } = {
  light: {
    ...CHIP_MATERIAL.light,
    overlay: 'rgba(232,232,238,0.55)',
    frostedOverlay: 'rgba(232,232,238,0.78)',
    opaqueOverlay: 'rgba(232,232,238,0.94)',
    intensity: 44,
    stroke: 'rgba(255,255,255,0.45)',
    highlight: 0.1,
  },
  dark: {
    ...CHIP_MATERIAL.dark,
    overlay: 'rgba(255,255,255,0.12)',
    frostedOverlay: 'rgba(42,42,50,0.72)',
    opaqueOverlay: 'rgba(42,42,50,0.94)',
    stroke: 'rgba(255,255,255,0.12)',
    intensity: 52,
  },
};

export interface GlassSurfaceProps extends Omit<ViewProps, 'role'> {
  role?: GlassRole;

  radius?: number;

  asBackground?: boolean;

  frostedOnly?: boolean;

  interactive?: boolean;

  variant?: 'regular' | 'clear';

  intensity?: number;

  tintColor?: string;

  iridescence?: number;

  onPress?: () => void;
  onLongPress?: () => void;
  activeOpacity?: number;

  pressedScale?: number;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
}

export function GlassSurface({
  role = 'card',
  radius = 22,
  asBackground = false,
  frostedOnly = false,
  interactive,
  variant = 'regular',
  intensity,
  tintColor,
  iridescence: _iridescence,
  onPress,
  onLongPress,
  activeOpacity,
  pressedScale: _pressedScale,
  disabled,
  style,
  children,
  ...rest
}: GlassSurfaceProps) {
  const palette = usePalette();
  const isDark = palette.name === 'dark';
  const { reduceTransparency } = useAccessibilityPrefs();
  const blurTarget = useBlurTarget();
  const insideBlurTarget = useIsInsideBlurTarget();
  const insideGlass = useInsideGlassBackdrop();
  const isLiveGlassRole =
    role === 'bar' || role === 'dock' || role === 'header' || role === 'toast' || role === 'modal';
  const isCardRole = role === 'card' || role === 'hero';
  // On iOS 26/27, render top-level cards (role === 'card' | 'hero') with the unified
  // high-readability tinted Liquid Glass style (matching GlobalFeedScreen) while keeping
  // chat bubbles (role === 'chip') flat and never stacking Liquid Glass inside modals/sheets.
  const useIosLiquidGlass =
    Platform.OS === 'ios' &&
    !asBackground &&
    !reduceTransparency &&
    (!insideGlass || role === 'modal') &&
    (isCardRole ||
      role === 'bar' ||
      role === 'dock' ||
      role === 'header' ||
      role === 'modal' ||
      role === 'selector' ||
      role === 'toast');
  const effectiveFrostedOnly =
    frostedOnly ||
    reduceTransparency ||
    !isLiveGlassRole ||
    (Platform.OS === 'android' && insideBlurTarget);
  const m =
    role === 'selector'
      ? isDark
        ? SELECTOR.dark
        : SELECTOR.light
      : role === 'dock'
        ? isDark
          ? DOCK_MATERIAL.dark
          : DOCK_MATERIAL.light
        : isLiveGlassRole
          ? isDark
            ? CHROME_MATERIAL.dark
            : CHROME_MATERIAL.light
          : role === 'card' || role === 'hero'
            ? isDark
              ? CARD_MATERIAL.dark
              : CARD_MATERIAL.light
            : isDark
              ? CHIP_MATERIAL.dark
              : CHIP_MATERIAL.light;

  const r = radius;

  const incoming = style ? (StyleSheet.flatten(style) as ViewStyle | undefined) : undefined;
  const strokeWidth = incoming?.borderWidth ?? 1;
  const strokeColor = (incoming?.borderColor as string) ?? m.stroke;

  const hasExplicitBorder =
    incoming !== undefined &&
    (incoming.borderWidth !== undefined || incoming.borderColor !== undefined);
  const stripAndroidElevation =
    Platform.OS === 'android' &&
    !reduceTransparency &&
    incoming !== undefined &&
    incoming.elevation !== undefined;
  const outerStyle: StyleProp<ViewStyle> =
    hasExplicitBorder || stripAndroidElevation
      ? (() => {
          const { borderWidth: _bw, borderColor: _bc, elevation: _el, ...restStyles } = incoming!;
          return (
            stripAndroidElevation
              ? { ...restStyles, elevation: 0 }
              : incoming!.elevation !== undefined
                ? { ...restStyles, elevation: incoming!.elevation }
                : restStyles
          ) as StyleProp<ViewStyle>;
        })()
      : style;
  const outerBoxStyle: StyleProp<ViewStyle> = asBackground
    ? [
        StyleSheet.absoluteFill,
        { borderRadius: r, borderCurve: 'continuous', overflow: 'hidden' },
        outerStyle,
      ]
    : [{ borderRadius: r, borderCurve: 'continuous', overflow: 'hidden' }, outerStyle];

  if (useIosLiquidGlass) {
    if (isCardRole) {
      const { outerLayout, innerContent, fillOuterHeight } = splitIosCardStyle(incoming);
      const resolvedCardTint =
        tintColor ?? (isDark ? IOS_CARD_GLASS_TINT_DARK : IOS_CARD_GLASS_TINT_LIGHT);
      const rawBorderColor =
        typeof incoming?.borderColor === 'string' ? incoming.borderColor : undefined;
      const isAccentBorder =
        Boolean(rawBorderColor) &&
        rawBorderColor !== 'transparent' &&
        rawBorderColor !== palette.hairline &&
        rawBorderColor !== palette.innerStroke &&
        rawBorderColor !== m.stroke;
      const accentBorderWidth =
        typeof incoming?.borderWidth === 'number' && incoming.borderWidth > 0
          ? incoming.borderWidth
          : 1.25;
      const rawOpacity = typeof incoming?.opacity === 'number' ? incoming.opacity : undefined;
      const hasDimOpacity = rawOpacity !== undefined && rawOpacity < 1;

      const shadowBaseStyle: ViewStyle = {
        borderRadius: r,
        borderCurve: 'continuous',
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.08,
        shadowRadius: 12,
      };
      const glassContentStyle: ViewStyle = hasDimOpacity
        ? {
            ...(fillOuterHeight ? { flex: 1 } : null),
            backgroundColor: 'transparent',
            overflow: 'visible',
          }
        : {
            ...innerContent,
            ...(fillOuterHeight ? { flex: 1 } : null),
            backgroundColor: 'transparent',
            overflow: 'visible',
          };
      const cardInnerNode = hasDimOpacity ? (
        <View style={[innerContent, fillOuterHeight ? { flex: 1 } : null, { opacity: rawOpacity }]}>
          {children}
        </View>
      ) : (
        children
      );
      const accentRing = isAccentBorder ? (
        <View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            {
              borderRadius: r,
              borderCurve: 'continuous',
              borderWidth: accentBorderWidth,
              borderColor: rawBorderColor,
            },
          ]}
        />
      ) : null;
      const glassNode = (
        <LiquidGlassView
          variant={variant}
          interactive={false}
          borderRadius={r}
          tintColor={resolvedCardTint}
          style={glassContentStyle}
          {...rest}
        >
          {cardInnerNode}
          {accentRing}
        </LiquidGlassView>
      );
      if (onPress || onLongPress) {
        return (
          <Pressable
            onPress={onPress}
            onLongPress={onLongPress}
            disabled={disabled}
            style={({ pressed }) => [
              outerLayout,
              pressed && { transform: [{ scale: 0.992 }] },
            ]}
          >
            <View style={[shadowBaseStyle, fillOuterHeight ? { flex: 1 } : null]}>
              {glassNode}
            </View>
          </Pressable>
        );
      }
      return <View style={[outerLayout, shadowBaseStyle]}>{glassNode}</View>;
    }

    // Strip border/corner style keys so Fabric never overwrites iOS 26/27 UICornerConfiguration
    // after `glassCornerRadius` is applied, while keeping overflow:'visible' so interactive
    // UIGlassEffect native liquid bloom & rim magnification are never clipped.
    const iosGlassStyle: StyleProp<ViewStyle> = incoming
      ? (() => {
          const {
            backgroundColor: _bg,
            borderWidth: _bw,
            borderColor: _bc,
            borderRadius: _br,
            borderCurve: _bcv,
            overflow: _ov,
            ...restStyles
          } = incoming;
          return { ...restStyles, backgroundColor: 'transparent', overflow: 'visible' } as ViewStyle;
        })()
      : { backgroundColor: 'transparent', overflow: 'visible' };
    const isGlassInteractive =
      interactive !== undefined
        ? interactive
        : role !== 'modal' && role !== 'toast';
    const glassBody =
      role === 'modal' ? <GlassBackdropProvider>{children}</GlassBackdropProvider> : children;
    const glassNode = (
      <LiquidGlassView
        variant={variant}
        interactive={isGlassInteractive}
        borderRadius={r}
        tintColor={tintColor}
        style={iosGlassStyle}
        {...rest}
      >
        {glassBody}
      </LiquidGlassView>
    );
    if (onPress || onLongPress) {
      return (
        <Pressable onPress={onPress} onLongPress={onLongPress} disabled={disabled}>
          {glassNode}
        </Pressable>
      );
    }
    return glassNode;
  }

  const isFlatContentCard = role === 'card' || role === 'hero';
  const fillColor =
    tintColor ??
    (isFlatContentCard
      ? palette.surface
      : reduceTransparency
        ? m.opaqueOverlay
        : effectiveFrostedOnly
          ? m.frostedOverlay
          : m.overlay);
  const resolvedStrokeColor =
    isFlatContentCard && (!incoming?.borderColor || incoming.borderColor === palette.innerStroke)
      ? palette.hairline
      : strokeColor;
  const resolvedStrokeWidth =
    isFlatContentCard && incoming?.borderWidth === undefined
      ? StyleSheet.hairlineWidth
      : strokeWidth;
  const showSpecularHighlight =
    !reduceTransparency &&
    !isFlatContentCard &&
    (isLiveGlassRole || !(Platform.OS === 'android' && effectiveFrostedOnly));
  const backdropLayers = (
    <>
      {!effectiveFrostedOnly ? (
        <BlurView
          pointerEvents="none"
          blurTarget={blurTarget ?? undefined}
          intensity={intensity ?? m.intensity}
          tint={m.blurTint}
          blurMethod={Platform.OS === 'android' ? 'dimezisBlurViewSdk31Plus' : undefined}
          blurReductionFactor={m.reduction}
          style={[StyleSheet.absoluteFill, { borderRadius: r, borderCurve: 'continuous' }]}
        />
      ) : null}

      <View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          {
            borderRadius: r,
            borderCurve: 'continuous',
            backgroundColor: fillColor,
            borderWidth: resolvedStrokeWidth,
            borderColor: resolvedStrokeColor,
            overflow: 'hidden',
          },
        ]}
      >
        {showSpecularHighlight ? (
          <LinearGradient
            colors={
              isDark
                ? [
                    `rgba(255,255,255,${m.highlight})`,
                    'rgba(255,255,255,0.03)',
                    'rgba(255,255,255,0)',
                  ]
                : [
                    `rgba(255,255,255,${m.highlight})`,
                    'rgba(255,255,255,0.12)',
                    'rgba(255,255,255,0)',
                  ]
            }
            locations={HIGHLIGHT_LOCATIONS}
            style={StyleSheet.absoluteFill}
          />
        ) : null}
      </View>
    </>
  );

  const inner = (
    <>
      {backdropLayers}
      {children}
    </>
  );

  if ((onPress || onLongPress) && !asBackground) {
    if (activeOpacity != null) {
      return (
        <TouchableOpacity
          style={outerBoxStyle}
          onPress={onPress}
          onLongPress={onLongPress}
          activeOpacity={activeOpacity}
          disabled={disabled}
          {...(rest as any)}
        >
          {inner}
        </TouchableOpacity>
      );
    }
    return (
      <Pressable
        style={outerBoxStyle}
        onPress={onPress}
        onLongPress={onLongPress}
        disabled={disabled}
        {...(rest as any)}
      >
        {inner}
      </Pressable>
    );
  }

  return (
    <View pointerEvents={asBackground ? 'none' : 'auto'} style={outerBoxStyle} {...rest}>
      {inner}
    </View>
  );
}
