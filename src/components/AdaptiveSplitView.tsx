import React, { useMemo } from 'react';
import { Platform, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import MaterialCommunityIcons from 'react-native-vector-icons/MaterialCommunityIcons';
import { computeDuoStageInsets, useDuoLayout } from '../hooks/useDuoLayout';
import { fontFamily, usePalette } from '../theme';
import { useBottomDockVisible } from './DockPortal';

export interface AdaptiveSplitViewProps {
  /** Master pane (sidebar list). Always mounted so list scroll position is preserved. */
  master: React.ReactNode;
  /** Detail pane (selected room / conversation). */
  detail: React.ReactNode | null;
  /** Shown in the right pane when split mode is active and nothing is selected. */
  emptyDetail?: React.ReactNode;
  /** Whether split-pane mode is permitted right now (e.g. false during fullscreen video). */
  enabled?: boolean;
  /** Target master pane width ratio relative to available stage width (default 0.38). */
  masterRatio?: number;
  /** Minimum master pane width in pt (default 290). */
  minMasterWidth?: number;
  /** Maximum master pane width in pt (default 380). */
  maxMasterWidth?: number;
  /** Optional style for the outer container. */
  style?: StyleProp<ViewStyle>;
}

/**
 * Adaptive Master-Detail Split View for iPhone Duo unfolded inner screen (7.6").
 *
 * - On unfolded iPhone Duo (`Platform.OS === 'ios' && duo.isUnfolded && enabled`):
 *   renders `master` and `detail` (or `emptyDetail`) side-by-side, snapping the
 *   divider to any active vertical hinge `division` reported by UIKit.
 * - On compact outer screen, standard iPhones, and Android:
 *   renders `master` with `detail` overlaid cleanly without changing single-pane behavior.
 */
export function AdaptiveSplitView({
  master,
  detail,
  emptyDetail,
  enabled = true,
  masterRatio = 0.38,
  minMasterWidth = 290,
  maxMasterWidth = 380,
  style,
}: AdaptiveSplitViewProps) {
  const duo = useDuoLayout();
  const palette = usePalette();
  const dockVisible = useBottomDockVisible();
  const stageInsets = computeDuoStageInsets(duo, dockVisible);

  const isSplit = Platform.OS === 'ios' && duo.isUnfolded && duo.isLandscape && enabled;

  const splitMetrics = useMemo(() => {
    if (!isSplit) return null;
    const stageWidth = Math.max(320, duo.width - stageInsets.left - stageInsets.right);
    // Snap to vertical hinge division if UIKit reports one within usable bounds.
    const verticalDivision = duo.divisions.find(
      (d) =>
        d.height > d.width &&
        d.x - stageInsets.left >= 220 &&
        d.x - stageInsets.left <= stageWidth - 260,
    );
    if (verticalDivision) {
      return {
        masterWidth: Math.round(verticalDivision.x - stageInsets.left),
        dividerWidth: Math.max(1, Math.round(verticalDivision.width)),
        isHingeGap: verticalDivision.width >= 4,
      };
    }
    const target = Math.round(stageWidth * masterRatio);
    const clamped = Math.max(
      minMasterWidth,
      Math.min(maxMasterWidth, Math.min(target, Math.round(stageWidth * 0.46))),
    );
    return {
      masterWidth: clamped,
      dividerWidth: StyleSheet.hairlineWidth,
      isHingeGap: false,
    };
  }, [
    isSplit,
    duo.width,
    duo.divisions,
    stageInsets.left,
    stageInsets.right,
    masterRatio,
    minMasterWidth,
    maxMasterWidth,
  ]);

  if (!isSplit || !splitMetrics) {
    return (
      <View style={[styles.singleRoot, style]}>
        {master}
        {detail}
      </View>
    );
  }

  return (
    <View style={[styles.splitRoot, style]}>
      <View style={[styles.masterPane, { width: splitMetrics.masterWidth }]}>{master}</View>
      <View
        style={[
          styles.divider,
          {
            width: splitMetrics.dividerWidth,
            backgroundColor: splitMetrics.isHingeGap ? 'transparent' : palette.hairline,
          },
        ]}
      />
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
  divider: {
    height: '100%',
    flexShrink: 0,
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
