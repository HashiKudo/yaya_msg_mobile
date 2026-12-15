import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  PanResponder,
  Platform,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Reanimated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import MaterialCommunityIcons from 'react-native-vector-icons/MaterialCommunityIcons';
import { computeDuoStageInsets, useDuoLayout } from '../hooks/useDuoLayout';
import { fontFamily, usePalette } from '../theme';
import { useBottomDockVisible } from './DockPortal';

let persistedMasterWidth: number | null = null;

export interface AdaptiveSplitViewProps {
  /** Master pane (sidebar list). Always mounted so list scroll position is preserved. */
  master: React.ReactNode;
  /** Detail pane (selected room / conversation). */
  detail: React.ReactNode | null;
  /** Shown in the right pane when split mode is active and nothing is selected. */
  emptyDetail?: React.ReactNode;
  /** Whether split-pane mode is permitted right now (e.g. false during fullscreen video). */
  enabled?: boolean;
  /** Target master pane width ratio relative to available stage width (default 0.40). */
  masterRatio?: number;
  /** Minimum master pane width in pt (default 280). */
  minMasterWidth?: number;
  /** Maximum master pane width in pt (default 480). */
  maxMasterWidth?: number;
  /** Allow dragging the split divider to resize master pane width (default true). */
  resizable?: boolean;
  /** Optional override for the hairline divider color between master and detail panes. */
  dividerColor?: string;
  /** Optional style for the outer container. */
  style?: StyleProp<ViewStyle>;
}

/**
 * Adaptive Master-Detail Split View for iPhone Duo unfolded inner screen (7.6").
 *
 * - On unfolded iPhone Duo (`Platform.OS === 'ios' && duo.isUnfolded && enabled`):
 *   renders `master` and `detail` (or `emptyDetail`) side-by-side, snapping the
 *   divider to any active vertical hinge `division` reported by UIKit and supporting
 *   drag-to-resize on the center divider.
 * - On compact outer screen, standard iPhones, and Android:
 *   renders `master` with `detail` overlaid cleanly without changing single-pane behavior.
 */
export function AdaptiveSplitView({
  master,
  detail,
  emptyDetail,
  enabled = true,
  masterRatio = 0.4,
  minMasterWidth = 280,
  maxMasterWidth = 480,
  resizable = true,
  dividerColor,
  style,
}: AdaptiveSplitViewProps) {
  const duo = useDuoLayout();
  const palette = usePalette();
  const dockVisible = useBottomDockVisible();
  const stageInsets = computeDuoStageInsets(duo, dockVisible);

  const canSplit = Platform.OS === 'ios' && duo.isUnfolded && duo.isLandscape;
  const isSplit = canSplit && enabled;
  // Keep splitRoot mounted when collapsing the master sidebar (e.g. entering dual-pane room live)
  // so the left room list smoothly eases out instead of snapping away abruptly.
  const keepSplitHost = canSplit && (enabled || detail != null);
  const [customWidth, setCustomWidth] = useState<number | null>(() => persistedMasterWidth);
  const [dragging, setDragging] = useState(false);

  const splitMetrics = useMemo(() => {
    if (!keepSplitHost) return null;
    const stageWidth = Math.max(320, duo.width - stageInsets.left - stageInsets.right);
    const hardMax = Math.max(
      minMasterWidth,
      Math.min(maxMasterWidth, Math.round(stageWidth * 0.56)),
    );
    // Snap to vertical hinge division if UIKit reports one within usable bounds and user hasn't dragged.
    const verticalDivision = duo.divisions.find(
      (d) =>
        d.height > d.width &&
        d.x - stageInsets.left >= 220 &&
        d.x - stageInsets.left <= stageWidth - 260,
    );
    const defaultWidth = verticalDivision
      ? Math.round(verticalDivision.x + verticalDivision.width / 2 - stageInsets.left)
      : Math.max(
          minMasterWidth,
          Math.min(hardMax, Math.round(stageWidth * masterRatio)),
        );
    const activeWidth =
      customWidth !== null
        ? Math.max(minMasterWidth, Math.min(hardMax, Math.round(customWidth)))
        : defaultWidth;
    return {
      masterWidth: activeWidth,
      minWidth: minMasterWidth,
      maxWidth: hardMax,
      dividerWidth: StyleSheet.hairlineWidth,
      isHingeGap: false,
    };
  }, [
    keepSplitHost,
    duo.width,
    duo.divisions,
    stageInsets.left,
    stageInsets.right,
    masterRatio,
    minMasterWidth,
    maxMasterWidth,
    customWidth,
  ]);

  const targetMasterW = isSplit && splitMetrics ? splitMetrics.masterWidth : 0;
  const masterWidthSv = useSharedValue(targetMasterW);
  const masterOpacitySv = useSharedValue(Platform.OS === 'ios' ? 1 : isSplit ? 1 : 0);
  const masterShiftSv = useSharedValue(isSplit ? 0 : -24);
  const draggingRef = useRef(false);
  draggingRef.current = dragging;
  const prevIsSplitRef = useRef(isSplit);
  const prevCanSplitRef = useRef(canSplit);

  useEffect(() => {
    const toggledSplit = prevIsSplitRef.current !== isSplit;
    const stayedInSplitHost = prevCanSplitRef.current && canSplit;
    prevIsSplitRef.current = isSplit;
    prevCanSplitRef.current = canSplit;
    if (draggingRef.current) {
      masterWidthSv.value = targetMasterW;
      return;
    }
    // Only animate width/shift when toggling sidebar visibility while already unfolded;
    // when unfolding outer -> inner, snap immediately so iOS UIGlassEffect never mounts at width 0.
    if (toggledSplit && stayedInSplitHost) {
      const ease = Easing.out(Easing.cubic);
      masterWidthSv.value = withTiming(targetMasterW, { duration: 280, easing: ease });
      if (Platform.OS !== 'ios') {
        masterOpacitySv.value = withTiming(isSplit ? 1 : 0, {
          duration: isSplit ? 260 : 200,
          easing: ease,
        });
      } else {
        // Never animate opacity < 1 on iOS ancestors of UIGlassEffect (breaks backdrop sampling).
        masterOpacitySv.value = 1;
      }
      masterShiftSv.value = withTiming(isSplit ? 0 : -24, { duration: 260, easing: ease });
    } else {
      masterWidthSv.value = targetMasterW;
      masterOpacitySv.value = Platform.OS === 'ios' ? 1 : isSplit ? 1 : 0;
      masterShiftSv.value = isSplit ? 0 : -24;
    }
  }, [canSplit, isSplit, targetMasterW, masterWidthSv, masterOpacitySv, masterShiftSv]);

  const masterOuterAnimStyle = useAnimatedStyle(() => ({
    width: masterWidthSv.value,
  }));
  const masterInnerAnimStyle = useAnimatedStyle(() =>
    Platform.OS === 'ios'
      ? {
          transform: [{ translateX: masterShiftSv.value }],
        }
      : {
          opacity: masterOpacitySv.value,
          transform: [{ translateX: masterShiftSv.value }],
        },
  );

  const dragStateRef = useRef({ startW: 380, minW: 280, maxW: 480 });
  if (splitMetrics) {
    dragStateRef.current.minW = splitMetrics.minWidth;
    dragStateRef.current.maxW = splitMetrics.maxWidth;
  }
  const activeWidthRef = useRef(splitMetrics?.masterWidth ?? 380);
  activeWidthRef.current = splitMetrics?.masterWidth ?? 380;

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => resizable,
        onMoveShouldSetPanResponder: (_evt, g) => resizable && Math.abs(g.dx) > 2,
        onPanResponderGrant: () => {
          dragStateRef.current.startW = activeWidthRef.current;
          setDragging(true);
        },
        onPanResponderMove: (_evt, g) => {
          const { startW, minW, maxW } = dragStateRef.current;
          const next = Math.max(minW, Math.min(maxW, Math.round(startW + g.dx)));
          persistedMasterWidth = next;
          masterWidthSv.value = next;
          setCustomWidth(next);
        },
        onPanResponderRelease: () => {
          setDragging(false);
        },
        onPanResponderTerminate: () => {
          setDragging(false);
        },
      }),
    [resizable, masterWidthSv],
  );

  if (!keepSplitHost || !splitMetrics) {
    return (
      <View style={[styles.singleRoot, style]}>
        {master}
        {detail}
      </View>
    );
  }

  return (
    <View style={[styles.splitRoot, style]}>
      <Reanimated.View
        pointerEvents={isSplit ? 'auto' : 'none'}
        style={[styles.masterPane, masterOuterAnimStyle]}
      >
        <Reanimated.View
          style={[styles.masterInner, { width: splitMetrics.masterWidth }, masterInnerAnimStyle]}
        >
          {master}
        </Reanimated.View>
      </Reanimated.View>
      {isSplit ? (
        <View
          style={[
            styles.divider,
            {
              width: splitMetrics.dividerWidth,
              backgroundColor: dragging
                ? palette.tint
                : splitMetrics.isHingeGap
                  ? 'transparent'
                  : (dividerColor ?? palette.hairline),
            },
          ]}
        />
      ) : null}
      {isSplit && resizable ? (
        <View
          {...panResponder.panHandlers}
          style={[
            styles.resizeHitZone,
            { left: splitMetrics.masterWidth - 11 },
          ]}
        >
          <View
            pointerEvents="none"
            style={[
              styles.resizeGrabPill,
              {
                backgroundColor: dragging
                  ? palette.tint
                  : palette.name === 'dark'
                    ? 'rgba(255,255,255,0.28)'
                    : 'rgba(15,23,42,0.18)',
                opacity: dragging ? 0.95 : 0.6,
              },
            ]}
          />
        </View>
      ) : null}
      <View style={styles.detailPane}>{detail ?? emptyDetail ?? null}</View>
    </View>
  );
}

export function SplitEmptyPane({
  icon,
  title,
  subtitle,
}: {
  icon: string;
  title: string;
  subtitle?: string;
}) {
  const palette = usePalette();
  return (
    <View style={styles.emptyRoot}>
      <View style={[styles.emptyIconWrap, { backgroundColor: palette.tintSoft }]}>
        <MaterialCommunityIcons name={icon as any} size={30} color={palette.tint} />
      </View>
      <Text style={[styles.emptyTitle, { color: palette.label }]}>{title}</Text>
      {subtitle ? (
        <Text style={[styles.emptySubtitle, { color: palette.labelSecondary }]}>{subtitle}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  singleRoot: {
    flex: 1,
  },
  splitRoot: {
    flex: 1,
    flexDirection: 'row',
  },
  masterPane: {
    height: '100%',
    flexShrink: 0,
    overflow: 'hidden',
  },
  masterInner: {
    height: '100%',
  },
  divider: {
    height: '100%',
    flexShrink: 0,
  },
  resizeHitZone: {
    position: 'absolute',
    top: '30%',
    bottom: '30%',
    width: 22,
    zIndex: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resizeGrabPill: {
    width: 4,
    height: 36,
    borderRadius: 2,
    borderCurve: 'continuous',
  },
  detailPane: {
    flex: 1,
    minWidth: 0,
    height: '100%',
    overflow: 'hidden',
  },
  emptyRoot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    gap: 10,
  },
  emptyIconWrap: {
    width: 64,
    height: 64,
    borderRadius: 20,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyTitle: {
    fontSize: 16,
    fontFamily: fontFamily.system,
    fontWeight: '700',
    textAlign: 'center',
  },
  emptySubtitle: {
    fontSize: 13,
    fontFamily: fontFamily.system,
    textAlign: 'center',
    lineHeight: 19,
  },
});

export default AdaptiveSplitView;
