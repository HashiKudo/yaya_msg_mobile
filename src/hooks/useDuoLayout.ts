import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Platform, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets, type SafeAreaInsets } from './useSafeAreaInsets';
import {
  getDuoNativeMetrics,
  isDuoLayoutNativeAvailable,
  subscribeDuoNativeMetrics,
  type DuoHingeStatus,
  type DuoNativeMetrics,
  type DuoRect,
  type DuoVerticalBarEdge,
  type DuoVerticalBarMetrics,
} from '../native/DuoLayout';

export type DuoRailPlacement = 'bottom' | 'right' | 'left';

export interface DuoLayoutInfo {
  width: number;
  height: number;
  isUnfolded: boolean;
  isCompact: boolean;
  isLandscape: boolean;
  aspectRatio: number;
  safeInsets: SafeAreaInsets;
  /**
   * Single-strip content safe area (asymmetric on iPhone Duo: reserves the exact
   * vertical bar strip on verticalBarEdge without double-counting safeAreaInsets).
   */
  contentSafeInsets: SafeAreaInsets;
  topBarInsets: {
    top: number;
    left: number;
    right: number;
  };
  bottomBarInsets: {
    bottom: number;
    left: number;
    right: number;
  };
  /**
   * System-driven vertical bar placement from UITraitCollection.verticalBarEdge:
   * - 'right' when verticalBarEdge === 'trailing'
   * - 'left' when verticalBarEdge === 'leading'
   * - 'bottom' when verticalBarEdge === 'none' (inner portrait / standard iPhone / Android)
   */
  railPlacement: DuoRailPlacement;
  verticalBarEdge: DuoVerticalBarEdge;
  verticalBar: DuoVerticalBarMetrics;
  hingeStatus: DuoHingeStatus;
  hingeAngle: number;
  occlusions: DuoRect[];
  divisions: DuoRect[];
}

let cachedNativeMetrics: DuoNativeMetrics | null = null;
const metricsListeners = new Set<() => void>();
let nativeBridgeStarted = false;

function emitNativeMetrics(next: DuoNativeMetrics) {
  cachedNativeMetrics = next;
  for (const fn of metricsListeners) fn();
}

function ensureNativeBridge() {
  if (nativeBridgeStarted || !isDuoLayoutNativeAvailable()) return;
  nativeBridgeStarted = true;
  subscribeDuoNativeMetrics(emitNativeMetrics);
  void getDuoNativeMetrics().then((initial) => {
    if (initial) emitNativeMetrics(initial);
  });
}

function subscribeMetrics(listener: () => void): () => void {
  ensureNativeBridge();
  metricsListeners.add(listener);
  return () => {
    metricsListeners.delete(listener);
  };
}

function getMetricsSnapshot(): DuoNativeMetrics | null {
  return cachedNativeMetrics;
}

const EMPTY_RECTS: DuoRect[] = [];
const EMPTY_VERTICAL_BAR: DuoVerticalBarMetrics = {
  edge: 'none',
  x: 0,
  y: 0,
  width: 0,
  height: 0,
  stripInset: 0,
};

export function useDuoLayout(): DuoLayoutInfo {
  const { width, height } = useWindowDimensions();
  const rnInsets = useSafeAreaInsets();
  const native = useSyncExternalStore(subscribeMetrics, getMetricsSnapshot, getMetricsSnapshot);

  // Outer screen on iPhone Duo is ~450x660 (min=450) in both portrait and landscape;
  // unfolded 7.6" inner screen is ~754x1080 (min=754). Use min(width, height) so
  // rotating the outer screen to landscape stays in single-pane outer mode.
  const isUnfolded = Math.min(width, height) >= 600;
  const isCompact = !isUnfolded;
  const isLandscape = width > height;
  const aspectRatio = width / (height || 1);
  const verticalBarEdge: DuoVerticalBarEdge = native?.verticalBarEdge ?? 'none';
  const hingeStatus: DuoHingeStatus = native?.hingeStatus ?? 'unknown';
  // Standard slab iPhones have no verticalBarEdge and min(width, height) < 600.
  // Keep their stage & bar horizontal insets strictly equal to standard safeInsets
  // (0 in portrait) so every screen matches the native bottom UITabBar width without
  // affecting any iPhone Duo posture (outer verticalBarEdge or unfolded inner screen).
  const isSlabIphone = Platform.OS === 'ios' && !isUnfolded && verticalBarEdge === 'none';

  const safeInsets: SafeAreaInsets =
    Platform.OS === 'ios' && native
      ? {
          top: Math.max(rnInsets.top, native.safeArea.top),
          bottom: Math.max(rnInsets.bottom, native.safeArea.bottom),
          left: Math.max(rnInsets.left, native.safeArea.left),
          right: Math.max(rnInsets.right, native.safeArea.right),
        }
      : rnInsets;

  const contentSafeInsets: SafeAreaInsets =
    Platform.OS === 'ios' && !isSlabIphone && native?.contentSafeArea
      ? {
          top: Math.max(safeInsets.top, native.contentSafeArea.top),
          bottom: Math.max(safeInsets.bottom, native.contentSafeArea.bottom),
          left: Math.max(safeInsets.left, native.contentSafeArea.left),
          right: Math.max(safeInsets.right, native.contentSafeArea.right),
        }
      : safeInsets;

  const topBarInsets =
    Platform.OS === 'ios' && !isSlabIphone && native
      ? {
          top: native.topBar.top,
          left: Math.max(safeInsets.left, native.topBar.left),
          right: Math.max(safeInsets.right, native.topBar.right),
        }
      : {
          top:
            Platform.OS === 'ios' && native
              ? Math.max(safeInsets.top, native.topBar.top)
              : safeInsets.top,
          left: safeInsets.left,
          right: safeInsets.right,
        };

  const bottomBarInsets =
    Platform.OS === 'ios' && !isSlabIphone && native
      ? {
          bottom: Math.max(safeInsets.bottom, native.bottomBar.bottom),
          left: Math.max(safeInsets.left, native.bottomBar.left),
          right: Math.max(safeInsets.right, native.bottomBar.right),
        }
      : {
          bottom: safeInsets.bottom,
          left: safeInsets.left,
          right: safeInsets.right,
        };

  // Strictly follow Apple's UITraitCollection.verticalBarEdge (iOS 27.1+ HIG).
  const railPlacement: DuoRailPlacement =
    Platform.OS !== 'ios'
      ? 'bottom'
      : verticalBarEdge === 'leading'
        ? 'left'
        : verticalBarEdge === 'trailing'
          ? 'right'
          : 'bottom';

  const verticalBar: DuoVerticalBarMetrics =
    Platform.OS === 'ios' && native?.verticalBar && native.verticalBar.edge !== 'none'
      ? native.verticalBar
      : EMPTY_VERTICAL_BAR;

  return {
    width,
    height,
    isUnfolded,
    isCompact,
    isLandscape,
    aspectRatio,
    safeInsets,
    contentSafeInsets,
    topBarInsets,
    bottomBarInsets,
    railPlacement,
    verticalBarEdge,
    verticalBar,
    hingeStatus,
    hingeAngle: native?.hingeAngle ?? 0,
    occlusions: native?.occlusions ?? EMPTY_RECTS,
    divisions: native?.divisions ?? EMPTY_RECTS,
  };
}

/**
 * Single-strip horizontal padding for the foreground content stage on iOS.
 * Follows Apple Tech Talk 111461:
 * - Background artwork extends edge-to-edge behind the vertical bar.
 * - Foreground content stays strictly inside the asymmetric safe area
 *   (already accounting for the single vertical bar strip — never doubled).
 */
export function computeDuoStageInsets(
  layout: DuoLayoutInfo,
  _dockVisible?: boolean,
): { left: number; right: number } {
  if (Platform.OS !== 'ios') {
    return { left: 0, right: 0 };
  }
  return {
    left: layout.contentSafeInsets.left,
    right: layout.contentSafeInsets.right,
  };
}

/**
 * Computes the minimum top Y coordinate a bottom sheet should stay below so its
 * header & close button are never covered by an active Dynamic Island / Live Activity
 * occlusion overlapping the sheet's horizontal span `[sheetLeft, layout.width - sheetRight]`.
 */
export function computeSheetOcclusionTop(
  layout: DuoLayoutInfo,
  sheetLeft: number,
  sheetRight: number,
): number {
  if (Platform.OS !== 'ios' || layout.width <= 0 || layout.height <= 0) return 0;
  const spanLeft = Math.max(0, sheetLeft);
  const spanRight = Math.max(spanLeft, layout.width - Math.max(0, sheetRight));
  let maxBottom = 0;
  for (const occ of layout.occlusions) {
    if (!occ || occ.width <= 0 || occ.height <= 0) continue;
    if (occ.y >= layout.height * 0.55) continue;
    const occLeft = occ.x;
    const occRight = occ.x + occ.width;
    if (occRight > spanLeft + 2 && occLeft < spanRight - 2) {
      maxBottom = Math.max(maxBottom, Math.ceil(occ.y + occ.height + 10));
    }
  }
  return maxBottom;
}

export interface TabletopLayoutInfo {
  isTabletop: boolean;
  topHeight: number;
  creaseHeight: number;
  bottomTop: number;
  bottomHeight: number;
  hingeAngle: number;
}

const INACTIVE_TABLETOP: TabletopLayoutInfo = {
  isTabletop: false,
  topHeight: 0,
  creaseHeight: 0,
  bottomTop: 0,
  bottomHeight: 0,
  hingeAngle: 0,
};

/**
 * Pure helper to compute Tabletop Pose (Flex Mode) split geometry from Duo layout metrics.
 * Active on iOS ONLY when the inner screen is unfolded in PORTRAIT (`isUnfolded && !isLandscape`)
 * AND the device is half-folded (`hingeStatus === 'partiallyOpen'` with a tabletop hinge angle)
 * or UIKit reports an explicit horizontal hinge division (`reservedRegions(kind: .division)`).
 */
export function computeTabletopLayout(layout: DuoLayoutInfo): TabletopLayoutInfo {
  if (
    Platform.OS !== 'ios' ||
    !layout.isUnfolded ||
    layout.isLandscape ||
    layout.height < 360
  ) {
    return INACTIVE_TABLETOP;
  }

  const horizontalDivision = layout.divisions.find(
    (d) =>
      d.width > d.height &&
      d.y >= 120 &&
      d.y + d.height <= layout.height - 120,
  );

  const angle = layout.hingeAngle;
  const angleInTabletopBand = angle <= 0 || (angle >= 40 && angle <= 155);
  const isHalfOpen = layout.hingeStatus === 'partiallyOpen' && angleInTabletopBand;
  if (!horizontalDivision && !isHalfOpen) {
    return INACTIVE_TABLETOP;
  }

  const creaseHeight = horizontalDivision ? Math.max(8, Math.round(horizontalDivision.height)) : 12;
  const topHeight = horizontalDivision
    ? Math.max(160, Math.round(horizontalDivision.y))
    : Math.round((layout.height - creaseHeight) / 2);
  const bottomTop = topHeight + creaseHeight;
  const bottomHeight = Math.max(140, Math.round(layout.height - bottomTop));

  return {
    isTabletop: true,
    topHeight,
    creaseHeight,
    bottomTop,
    bottomHeight,
    hingeAngle: layout.hingeAngle,
  };
}

const TABLETOP_ENTER_SETTLE_MS = 520;

export function useTabletopLayout(): TabletopLayoutInfo {
  const layout = useDuoLayout();
  const raw = computeTabletopLayout(layout);
  const [settled, setSettled] = useState<TabletopLayoutInfo>(INACTIVE_TABLETOP);
  const activeRef = useRef(false);
  const latestRawRef = useRef(raw);
  latestRawRef.current = raw;

  useEffect(() => {
    if (!raw.isTabletop) {
      activeRef.current = false;
      setSettled((prev) => (prev.isTabletop ? INACTIVE_TABLETOP : prev));
      return;
    }
    if (activeRef.current) return;
    // Wait briefly before entering Tabletop Mode so normal fold/unfold gestures
    // passing through intermediate hinge angles never flicker or jump the UI.
    const timer = setTimeout(() => {
      activeRef.current = true;
      setSettled(latestRawRef.current);
    }, TABLETOP_ENTER_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [raw.isTabletop]);

  useEffect(() => {
    if (!raw.isTabletop || !activeRef.current) return;
    setSettled((prev) =>
      prev.isTabletop &&
      prev.topHeight === raw.topHeight &&
      prev.creaseHeight === raw.creaseHeight &&
      prev.bottomTop === raw.bottomTop &&
      prev.bottomHeight === raw.bottomHeight &&
      Math.round(prev.hingeAngle) === Math.round(raw.hingeAngle)
        ? prev
        : raw,
    );
  }, [
    raw.isTabletop,
    raw.topHeight,
    raw.creaseHeight,
    raw.bottomTop,
    raw.bottomHeight,
    raw.hingeAngle,
    raw,
  ]);

  return raw.isTabletop ? settled : INACTIVE_TABLETOP;
}
