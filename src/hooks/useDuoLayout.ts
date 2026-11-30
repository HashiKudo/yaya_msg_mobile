import { useSyncExternalStore } from 'react';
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
    Platform.OS === 'ios' && native?.contentSafeArea
      ? {
          top: Math.max(safeInsets.top, native.contentSafeArea.top),
          bottom: Math.max(safeInsets.bottom, native.contentSafeArea.bottom),
          left: Math.max(safeInsets.left, native.contentSafeArea.left),
          right: Math.max(safeInsets.right, native.contentSafeArea.right),
        }
      : safeInsets;

  const topBarInsets =
    Platform.OS === 'ios' && native
      ? {
          top: native.topBar.top,
          left: Math.max(safeInsets.left, native.topBar.left),
          right: Math.max(safeInsets.right, native.topBar.right),
        }
      : {
          top: safeInsets.top,
          left: safeInsets.left,
          right: safeInsets.right,
        };

  const bottomBarInsets =
    Platform.OS === 'ios' && native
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

  // Outer screen on iPhone Duo is ~450x660 (min=450) in both portrait and landscape;
  // unfolded 7.6" inner screen is ~754x1080 (min=754). Use min(width, height) so
  // rotating the outer screen to landscape stays in single-pane outer mode.
  const isUnfolded = Math.min(width, height) >= 600;
  const isCompact = !isUnfolded;
  const isLandscape = width > height;
  const aspectRatio = width / (height || 1);
  const verticalBarEdge: DuoVerticalBarEdge = native?.verticalBarEdge ?? 'none';
  const hingeStatus: DuoHingeStatus = native?.hingeStatus ?? 'unknown';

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
 * Active on iOS when the device is half-folded (`hingeStatus === 'partiallyOpen'`) or when
 * UIKit reports an explicit horizontal hinge division (`reservedRegions(kind: .division)`).
 */
export function computeTabletopLayout(layout: DuoLayoutInfo): TabletopLayoutInfo {
  if (Platform.OS !== 'ios' || layout.height < 360) {
    return INACTIVE_TABLETOP;
  }

  const horizontalDivision = layout.divisions.find(
    (d) =>
      d.width > d.height &&
      d.y >= 120 &&
      d.y + d.height <= layout.height - 120,
  );

  const isHalfOpen = layout.hingeStatus === 'partiallyOpen';
  if (!horizontalDivision && !isHalfOpen) {
    return INACTIVE_TABLETOP;
  }

  // Only enter Tabletop Pose when the hinge is physically horizontal (landscape/square unfolded)
  // or UIKit explicitly gave us a horizontal division rect.
  if (!horizontalDivision && layout.width < 520) {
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

export function useTabletopLayout(): TabletopLayoutInfo {
  const layout = useDuoLayout();
  return computeTabletopLayout(layout);
}
