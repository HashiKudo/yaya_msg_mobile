import React, { useCallback, useId, useLayoutEffect, useRef } from 'react';
import { Keyboard, Platform, Pressable, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import { computeDuoStageInsets, useDuoLayout } from '../hooks/useDuoLayout';
import {
  removeVerticalBackEntry,
  removeVerticalToolbarEntry,
  setVerticalBackEntry,
  setVerticalToolbarEntry,
  useBottomDockVisible,
} from './DockPortal';
import { useI18n } from '../i18n';
import { fontFamily, usePalette } from '../theme';
import MaterialCommunityIcons from 'react-native-vector-icons/MaterialCommunityIcons';
import { LinearGradient } from 'expo-linear-gradient';
import { LiquidGlassContainer } from 'react-native-liquid-glassmorphism';
import { ScalePressable } from './Motion';
import { GlassSurface } from './GlassSurface';
import { FLOATING_BAR_HEIGHT } from './FloatingTabHeader';
import { type NativeLiquidMenuTriggerProps } from './NativeLiquidMenu';
import { useAccessibilityPrefs } from '../hooks/useAccessibilityPrefs';

interface Props {
  title: string;
  titleMeta?: string;
  titleBadge?: React.ReactNode;
  onTitlePress?: () => void;
  titleAccessibilityLabel?: string;
  onBack?: () => void;
  right?: React.ReactNode;

  leading?: React.ReactNode;
  style?: ViewStyle;

  overlay?: boolean;

  hideBack?: boolean;

  /**
   * When rendered inside an AdaptiveSplitView pane on iPhone Duo:
   * - 'master' clears only leading top-bar edge insets (not top-right status bar).
   * - 'detail' clears only trailing top-bar edge insets (not top-left edge).
   */
  paneRole?: 'full' | 'master' | 'detail';
  frostedOnly?: boolean;
  /**
   * Set true when ScreenHeader is rendered inside a fullBleedStage screen (not wrapped by
   * DuoContentStage) so it applies full stage + topBarInsets horizontal clearance automatically.
   */
  fullBleed?: boolean;
  /**
   * Render each child passed in `right` as an independent circular glass button with spacing
   * instead of grouping them into one shared capsule.
   */
  separateRightActions?: boolean;
  /**
   * Render a soft top gradient mask behind a floating header so scrolled content fades smoothly
   * beneath the title instead of clashing text-on-text.
   */
  topFade?: boolean;
}

function isNativeMenuTriggerElement(el: React.ReactElement): boolean {
  const t = el.type as { isNativeLiquidMenuTrigger?: boolean; displayName?: string } | undefined;
  return Boolean(t?.isNativeLiquidMenuTrigger || t?.displayName === 'NativeLiquidMenuTrigger');
}

function flattenRightActions(node: React.ReactNode): React.ReactElement[] {
  const out: React.ReactElement[] = [];
  const visit = (cur: React.ReactNode) => {
    if (cur == null || typeof cur === 'boolean') return;
    if (Array.isArray(cur)) {
      for (const child of cur) visit(child);
      return;
    }
    if (React.isValidElement(cur)) {
      if (cur.type === React.Fragment) {
        visit((cur.props as { children?: React.ReactNode }).children);
      } else {
        out.push(cur);
      }
    }
  };
  visit(node);
  return out;
}

export default function ScreenHeader({
  title,
  titleMeta,
  titleBadge,
  onTitlePress,
  titleAccessibilityLabel,
  onBack,
  right,
  leading,
  style,
  overlay,
  hideBack,
  paneRole = 'full',
  frostedOnly,
  fullBleed = false,
  separateRightActions = false,
  topFade = false,
}: Props) {
  const navigation = useNavigation();
  const isFocused = useIsFocused();
  const portalId = useId();
  const { t } = useI18n();
  const palette = usePalette();
  const isDark = palette.name === 'dark';
  const { reduceTransparency } = useAccessibilityPrefs();
  const duo = useDuoLayout();
  const dockVisible = useBottomDockVisible();
  const stageInsets = computeDuoStageInsets(duo, dockVisible);
  const { topBarInsets, railPlacement } = duo;
  const isVerticalBar = railPlacement !== 'bottom';
  // On outer screen landscape, keep Back inline to the left of the title so the right vertical
  // toolbar capsule retains its full size without colliding with the 4-tab bar.
  const useVerticalBack = isVerticalBar && !(duo.isCompact && duo.isLandscape);
  const goBack = useCallback(() => {
    Keyboard.dismiss();
    if (onBack) onBack();
    else navigation.goBack();
  }, [onBack, navigation]);
  // On iPhone Duo vertical bar mode (except outer landscape), pin the Back button at the top
  // of the right-side Liquid Glass vertical bar (Apple HIG) so it never scrolls off-screen.
  const backLabel = t('返回');
  useLayoutEffect(() => {
    if (useVerticalBack && !hideBack && isFocused) {
      setVerticalBackEntry(portalId, {
        icon: 'chevron-left',
        onPress: goBack,
        accessibilityLabel: backLabel,
      });
    } else {
      removeVerticalBackEntry(portalId);
    }
    return () => {
      removeVerticalBackEntry(portalId);
    };
  }, [useVerticalBack, hideBack, isFocused, portalId, goBack, backLabel]);

  const showInlineBack = !hideBack && !useVerticalBack;
  const portalRightToVerticalBar = Platform.OS === 'ios' && isVerticalBar && !!right;
  const wasVerticalRightMountedRef = useRef(false);
  useLayoutEffect(() => {
    if (portalRightToVerticalBar && isFocused && right) {
      wasVerticalRightMountedRef.current = true;
      setVerticalToolbarEntry(portalId, right, { separate: separateRightActions });
    } else if (wasVerticalRightMountedRef.current) {
      wasVerticalRightMountedRef.current = false;
      removeVerticalToolbarEntry(portalId);
    }
    return () => {
      if (wasVerticalRightMountedRef.current) {
        wasVerticalRightMountedRef.current = false;
        removeVerticalToolbarEntry(portalId);
      }
    };
  }, [portalRightToVerticalBar, isFocused, right, portalId, separateRightActions]);

  const topPad = topBarInsets.top + 8;
  const isSlabIphone = Platform.OS === 'ios' && !duo.isUnfolded && !isVerticalBar;
  const baseSidePad = fullBleed && isSlabIphone ? 16 : 12;
  // ScreenHeader is rendered inside the Navigation content stage which already applies stageInsets
  // unless `fullBleed` is enabled on a fullBleedStage screen.
  const extraLeft = paneRole === 'detail' ? 0 : Math.max(0, topBarInsets.left - stageInsets.left);
  const extraRight =
    paneRole === 'master' ? 0 : Math.max(0, topBarInsets.right - stageInsets.right);
  const padLeft = fullBleed
    ? Math.max(
        stageInsets.left > 0 ? stageInsets.left + 12 : baseSidePad,
        topBarInsets.left > 0 ? topBarInsets.left + 8 : baseSidePad,
      )
    : extraLeft > 0
      ? extraLeft + 8
      : 12;
  const padRight = fullBleed
    ? Math.max(
        stageInsets.right > 0 ? stageInsets.right + 12 : baseSidePad,
        topBarInsets.right > 0 ? topBarInsets.right + 8 : baseSidePad,
      )
    : extraRight > 0
      ? extraRight + 8
      : 12;
  const separatedActions = separateRightActions && right ? flattenRightActions(right) : null;

  const titleShadow = overlay
    ? {
        textShadowColor: 'rgba(0,0,0,0.30)',
        textShadowOffset: { width: 0, height: 1 },
        textShadowRadius: 3,
      }
    : null;

  const topFadeNode = topFade ? (
    <LinearGradient
      pointerEvents="none"
      colors={
        isDark
          ? ['rgba(11,11,15,0.92)', 'rgba(11,11,15,0.62)', 'rgba(11,11,15,0)']
          : ['rgba(239,238,245,0.95)', 'rgba(239,238,245,0.70)', 'rgba(239,238,245,0)']
      }
      locations={[0, 0.58, 1]}
      style={[styles.topFadeMask, { height: topPad + FLOATING_BAR_HEIGHT + 22 }]}
    />
  ) : null;

  if (Platform.OS === 'ios') {
    return (
      <View
        style={[
          styles.header,
          { paddingTop: topPad, paddingLeft: padLeft, paddingRight: padRight },
          style,
        ]}
      >
        {topFadeNode}
        <View style={styles.iosLeftRow}>
          {showInlineBack ? (
            <Pressable
              onPress={goBack}
              accessibilityRole="button"
              accessibilityLabel={backLabel}
              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
              style={styles.islandShadow}
            >
              <GlassSurface
                role="bar"
                radius={FLOATING_BAR_HEIGHT / 2}
                style={styles.iosBackCircle}
              >
                <MaterialCommunityIcons name="chevron-left" color={palette.label} size={24} />
              </GlassSurface>
            </Pressable>
          ) : null}
          {onTitlePress ? (
            <ScalePressable
              onPress={onTitlePress}
              pressedScale={0.96}
              hitSlop={{ top: 6, bottom: 6, left: 4, right: 8 }}
              accessibilityRole="button"
              accessibilityLabel={titleAccessibilityLabel || title}
              style={styles.iosTitlePressRow}
            >
              {leading ? <View style={styles.leading}>{leading}</View> : null}
              <Text
                numberOfLines={1}
                accessibilityRole="header"
                style={[
                  showInlineBack ? styles.iosTitleInline : styles.iosTitleLarge,
                  { color: palette.label },
                  titleShadow,
                ]}
              >
                {title}
              </Text>
              {titleBadge}
              <MaterialCommunityIcons
                name="chevron-right"
                size={18}
                color={palette.labelTertiary}
              />
            </ScalePressable>
          ) : (
            <>
              {leading ? <View style={styles.leading}>{leading}</View> : null}
              <Text
                numberOfLines={1}
                accessibilityRole="header"
                style={[
                  showInlineBack ? styles.iosTitleInline : styles.iosTitleLarge,
                  { color: palette.label },
                  titleShadow,
                ]}
              >
                {title}
              </Text>
              {titleBadge}
            </>
          )}
          {titleMeta ? (
            <>
              <View style={[styles.iosTitleDivider, { backgroundColor: palette.separator }]} />
              <Text
                numberOfLines={1}
                style={[styles.iosTitleMeta, { color: palette.labelSecondary }, titleShadow]}
              >
                {titleMeta}
              </Text>
            </>
          ) : null}
        </View>

        {right && !portalRightToVerticalBar ? (
          (() => {
            const renderSeparateAction = (action: React.ReactElement, idx: number) => {
              const key = action.key ?? idx;
              if (isNativeMenuTriggerElement(action)) {
                const trigger = action as React.ReactElement<NativeLiquidMenuTriggerProps>;
                return React.cloneElement(trigger, {
                  key,
                  nativeGlass: true,
                  style: [styles.iosRightCircle, trigger.props.style],
                  children: (
                    <View pointerEvents="none" style={styles.iosRightCircle}>
                      {trigger.props.children}
                    </View>
                  ),
                });
              }
              return (
                <GlassSurface
                  key={key}
                  role="bar"
                  radius={FLOATING_BAR_HEIGHT / 2}
                  style={[styles.iosRightCircle, styles.islandShadow]}
                >
                  {action}
                </GlassSurface>
              );
            };
            if (separatedActions && separatedActions.length > 0) {
              return (
                <LiquidGlassContainer spacing={10} style={styles.iosSeparateRightRow}>
                  {separatedActions.map(renderSeparateAction)}
                </LiquidGlassContainer>
              );
            }
            const flatRight = flattenRightActions(right);
            if (flatRight.length > 0 && flatRight.some(isNativeMenuTriggerElement)) {
              const regularActions = flatRight.filter((el) => !isNativeMenuTriggerElement(el));
              const menuActions = flatRight.filter(isNativeMenuTriggerElement);
              return (
                <LiquidGlassContainer spacing={10} style={styles.iosSeparateRightRow}>
                  {regularActions.length > 0 ? (
                    <GlassSurface
                      role="bar"
                      radius={FLOATING_BAR_HEIGHT / 2}
                      style={[styles.rightGlass, styles.islandShadow]}
                    >
                      {regularActions}
                    </GlassSurface>
                  ) : null}
                  {menuActions.map(renderSeparateAction)}
                </LiquidGlassContainer>
              );
            }
            return (
              <GlassSurface
                role="bar"
                radius={FLOATING_BAR_HEIGHT / 2}
                style={[styles.rightGlass, styles.islandShadow]}
              >
                {right}
              </GlassSurface>
            );
          })()
        ) : null}
      </View>
    );
  }

  const outerContourColor = reduceTransparency
    ? palette.separator
    : isDark
      ? 'rgba(0,0,0,0.44)'
      : 'rgba(20,24,42,0.10)';
  const innerRimColor = reduceTransparency
    ? palette.separator
    : isDark
      ? 'rgba(255,255,255,0.22)'
      : 'rgba(255,255,255,0.92)';

  const leftContent = (
    <GlassSurface
      role="dock"
      radius={FLOATING_BAR_HEIGHT / 2}
      frostedOnly={frostedOnly}
      style={[
        styles.leftGlass,
        !showInlineBack ? styles.leftGlassNoBack : null,
        { borderColor: innerRimColor },
      ]}
    >
      {showInlineBack ? (
        <View style={styles.backIcon}>
          <MaterialCommunityIcons name="arrow-left" color={palette.label} size={20} />
        </View>
      ) : null}
      {leading ? <View style={styles.leading}>{leading}</View> : null}
      <Text
        numberOfLines={1}
        accessibilityRole="header"
        style={[styles.title, { color: palette.label }, titleShadow]}
      >
        {title}
      </Text>
    </GlassSurface>
  );

  return (
    <View
      style={[
        styles.header,
        { paddingTop: topPad, paddingLeft: padLeft, paddingRight: padRight },
        style,
      ]}
    >
      {topFadeNode}
      <ScalePressable
        onPress={showInlineBack ? goBack : undefined}
        disabled={!showInlineBack}
        accessibilityRole={showInlineBack ? 'button' : undefined}
        accessibilityLabel={showInlineBack ? backLabel : undefined}
        pressedScale={showInlineBack ? 0.96 : 1}
        hitSlop={showInlineBack ? { top: 6, bottom: 6, left: 6, right: 6 } : undefined}
        style={[
          styles.leftWrap,
          styles.islandShadow,
          styles.islandContour,
          { borderColor: outerContourColor, maxWidth: right ? '68%' : '96%' },
        ]}
      >
        {leftContent}
      </ScalePressable>

      {right ? (
        separatedActions && separatedActions.length > 0 ? (
          <View style={styles.androidSeparateRightRow}>
            {separatedActions.map((action, idx) => (
              <View
                key={action.key ?? idx}
                style={[styles.islandShadow, styles.islandContour, { borderColor: outerContourColor }]}
              >
                <GlassSurface
                  role="dock"
                  radius={FLOATING_BAR_HEIGHT / 2}
                  frostedOnly={frostedOnly}
                  style={[styles.rightCircle, { borderColor: innerRimColor }]}
                >
                  {action}
                </GlassSurface>
              </View>
            ))}
          </View>
        ) : (
          <View style={[styles.islandShadow, styles.islandContour, { borderColor: outerContourColor }]}>
            <GlassSurface
              role="dock"
              radius={FLOATING_BAR_HEIGHT / 2}
              frostedOnly={frostedOnly}
              style={[styles.rightGlass, { borderColor: innerRimColor }]}
            >
              {right}
            </GlassSurface>
          </View>
        )
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    position: 'relative',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingBottom: 10,
    gap: 10,
  },
  topFadeMask: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
  islandShadow: {
    borderRadius: FLOATING_BAR_HEIGHT / 2,
    borderCurve: 'continuous',
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.09,
        shadowRadius: 14,
      },
      android: null,
      default: null,
    }),
  },
  islandContour: {
    borderWidth: StyleSheet.hairlineWidth,
  },
  leftWrap: {
    flexShrink: 1,
  },
  leftGlass: {
    height: FLOATING_BAR_HEIGHT,
    paddingLeft: 10,
    paddingRight: 16,
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
    gap: 6,
  },
  leftGlassNoBack: {
    paddingLeft: 16,
  },
  rightGlass: {
    height: FLOATING_BAR_HEIGHT,
    minWidth: FLOATING_BAR_HEIGHT,
    paddingHorizontal: 4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    flexShrink: 0,
  },
  rightCircle: {
    width: FLOATING_BAR_HEIGHT,
    height: FLOATING_BAR_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  iosSeparateRightRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flexShrink: 0,
  },
  androidSeparateRightRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 0,
  },
  iosRightCircle: {
    width: FLOATING_BAR_HEIGHT,
    height: FLOATING_BAR_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  leading: { alignItems: 'center', justifyContent: 'center' },
  backIcon: {
    width: 26,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    flexShrink: 1,
    minWidth: 0,
    fontSize: 16,
    lineHeight: 20,
    fontFamily: fontFamily.system,
    fontWeight: '700',
    includeFontPadding: false,
    textAlignVertical: 'center',
    ...Platform.select({ android: { paddingTop: 1 }, default: null }),
  },
  iosLeftRow: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  iosTitlePressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 1,
    minWidth: 0,
  },
  iosBackCircle: {
    width: FLOATING_BAR_HEIGHT,
    height: FLOATING_BAR_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iosTitleLarge: {
    flexShrink: 1,
    minWidth: 0,
    fontSize: 26,
    lineHeight: 32,
    fontFamily: fontFamily.system,
    fontWeight: '800',
    letterSpacing: -0.4,
    paddingLeft: 4,
  },
  iosTitleInline: {
    flexShrink: 1,
    minWidth: 0,
    fontSize: 22,
    lineHeight: 28,
    fontFamily: fontFamily.system,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  iosTitleDivider: {
    width: 1,
    height: 15,
    marginHorizontal: 2,
  },
  iosTitleMeta: {
    fontSize: 13,
    lineHeight: 18,
    fontFamily: fontFamily.system,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    flexShrink: 0,
  },
});
