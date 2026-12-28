import React from 'react';
import { Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { LiquidGlassView } from 'react-native-liquid-glassmorphism';
import MaterialCommunityIcons from 'react-native-vector-icons/MaterialCommunityIcons';
import { GlassBackdropProvider } from './GlassBackdropContext';
import { computeDuoStageInsets, useDuoLayout, useTabletopLayout } from '../hooks/useDuoLayout';
import { useSafeAreaInsets } from '../hooks/useSafeAreaInsets';
import { useI18n } from '../i18n';
import { fontFamily, radii, usePalette } from '../theme';

export interface LiveEndedSummaryData {
  title?: string;
  member?: string;
  startTime?: string;
  duration?: string;
  top?: Array<{ name: string; value: string }>;
}

interface Props {
  title: string;
  subtitle?: string;
  summary?: LiveEndedSummaryData | null;
  onBack: () => void;
  dualPane?: boolean;
}

function formatSummaryStartTime(raw?: string): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/^\d{10,13}$/.test(s)) {
    const n = Number(s);
    const ms = s.length === 10 ? n * 1000 : n;
    const d = new Date(ms);
    if (!Number.isNaN(d.getTime()) && d.getFullYear() >= 2015 && d.getFullYear() <= 2100) {
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      const hh = String(d.getHours()).padStart(2, '0');
      const mi = String(d.getMinutes()).padStart(2, '0');
      return `${mm}-${dd} ${hh}:${mi}`;
    }
    return '';
  }
  return s;
}

const RANK_BADGE_COLORS = ['#F5A623', '#8FA3BF', '#D98245'];

export const LiveEndedCard = React.memo(function LiveEndedCard({
  title,
  subtitle,
  summary,
  onBack,
  dualPane = false,
}: Props) {
  const { t } = useI18n();
  const palette = usePalette();
  const isDark = palette.name === 'dark';
  const duo = useDuoLayout();
  const tabletop = useTabletopLayout();
  const insets = useSafeAreaInsets();
  const stageInsets = computeDuoStageInsets(duo);
  const isIos = Platform.OS === 'ios';

  const isWideUnfolded = duo.isUnfolded && !dualPane;
  const isCompactCard = dualPane || duo.isCompact;

  const padLeft = dualPane ? 14 : Math.max(20, stageInsets.left + 16);
  const padRight = Math.max(20, stageInsets.right + 16);
  const maxCardWidth = dualPane
    ? Math.min(340, Math.max(250, Math.round(duo.width * 0.46) - padLeft - padRight))
    : isWideUnfolded
      ? 400
      : 336;

  // Genuine translucent Liquid Glass over live video frames: smoked glass tint + bright
  // high-contrast ink keeps the frozen video gently refracting through while ensuring
  // razor-sharp legibility in both Light Mode and Dark Mode.
  const glassTint = isDark ? 'rgba(18,20,28,0.34)' : 'rgba(20,24,34,0.28)';
  const inkPrimary = '#FFFFFF';
  const inkSecondary = 'rgba(255,255,255,0.82)';
  const surfaceInset = isIos ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.08)';
  const dividerColor = 'rgba(255,255,255,0.18)';
  const cardBorder = 'rgba(255,255,255,0.16)';

  const metaParts = [
    String(summary?.member || '').trim(),
    formatSummaryStartTime(summary?.startTime),
    String(summary?.duration || '').trim(),
  ].filter(Boolean);
  const topRows = (summary?.top || []).slice(0, 3);
  const resolvedSubtitle = String(subtitle || summary?.title || '').trim();

  const cardInner = (
    <>
      <View style={styles.headerRow}>
        <View
          style={[
            styles.iconBadge,
            isCompactCard && styles.iconBadgeCompact,
            { backgroundColor: 'rgba(255,111,145,0.20)' },
          ]}
        >
          <MaterialCommunityIcons
            name="broadcast-off"
            size={isCompactCard ? 22 : 24}
            color={palette.tint}
          />
        </View>
        <View style={styles.headerCopy}>
          <View style={styles.headerTitleLine}>
            <Text
              style={[
                styles.title,
                isWideUnfolded && styles.titleWide,
                { color: inkPrimary },
              ]}
              numberOfLines={1}
            >
              {title}
            </Text>
            {resolvedSubtitle ? (
              <View style={[styles.typeTag, { backgroundColor: surfaceInset }]}>
                <Text
                  style={[styles.typeTagText, { color: inkSecondary }]}
                  numberOfLines={1}
                >
                  {resolvedSubtitle}
                </Text>
              </View>
            ) : null}
          </View>
          {metaParts.length > 0 ? (
            <Text
              style={[styles.metaLineText, { color: inkSecondary }]}
              numberOfLines={1}
              ellipsizeMode="tail"
            >
              {metaParts.join(' · ')}
            </Text>
          ) : null}
        </View>
      </View>

      {topRows.length > 0 ? (
        <View
          style={[
            styles.rankBox,
            { backgroundColor: surfaceInset, borderColor: dividerColor },
          ]}
        >
          <Text style={[styles.rankHeading, { color: inkSecondary }]}>{t('贡献榜')}</Text>
          {topRows.map((row, index) => (
            <View
              key={`${row.name}-${index}`}
              style={[
                styles.rankRow,
                index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: dividerColor },
              ]}
            >
              <View
                style={[
                  styles.rankBadge,
                  { backgroundColor: RANK_BADGE_COLORS[index] || palette.tint },
                ]}
              >
                <Text style={styles.rankBadgeText}>{index + 1}</Text>
              </View>
              <Text
                style={[styles.rankName, { color: inkPrimary }]}
                numberOfLines={1}
                ellipsizeMode="tail"
              >
                {row.name}
              </Text>
              {row.value ? (
                <Text style={[styles.rankValue, { color: palette.tint }]} numberOfLines={1}>
                  {row.value}
                </Text>
              ) : null}
            </View>
          ))}
        </View>
      ) : null}

      <TouchableOpacity
        onPress={onBack}
        activeOpacity={0.85}
        style={[styles.backBtn, styles.btnWrap, { backgroundColor: palette.tint }]}
      >
        <Text style={styles.backBtnText}>{t('返回')}</Text>
      </TouchableOpacity>
    </>
  );

  return (
    <View
      pointerEvents="auto"
      style={[
        styles.overlay,
        {
          paddingLeft: padLeft,
          paddingRight: padRight,
          paddingTop: tabletop.isTabletop
            ? tabletop.bottomTop + 12
            : Math.max(24, insets.top + 16),
          paddingBottom: Math.max(20, insets.bottom + 12),
        },
      ]}
    >
      {isIos ? (
        <View style={[styles.shadowWrap, { maxWidth: maxCardWidth }]}>
          <LiquidGlassView
            variant="regular"
            interactive={false}
            borderRadius={30}
            tintColor={glassTint}
            style={[styles.cardIos, isWideUnfolded && styles.cardWide]}
          >
            <GlassBackdropProvider>{cardInner}</GlassBackdropProvider>
          </LiquidGlassView>
        </View>
      ) : (
        <View
          style={[
            styles.card,
            isWideUnfolded && styles.cardWide,
            {
              maxWidth: maxCardWidth,
              borderColor: cardBorder,
              backgroundColor: 'rgba(26,27,34,0.95)',
            },
          ]}
        >
          {cardInner}
        </View>
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 60,
    backgroundColor: 'rgba(0,0,0,0.52)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shadowWrap: {
    width: '100%',
    borderRadius: 30,
    borderCurve: 'continuous',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.28,
    shadowRadius: 28,
  },
  cardIos: {
    width: '100%',
    alignItems: 'stretch',
    paddingHorizontal: 22,
    paddingVertical: 22,
    gap: 12,
  },
  card: {
    width: '100%',
    alignItems: 'stretch',
    paddingHorizontal: 22,
    paddingVertical: 22,
    borderRadius: 30,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    gap: 12,
  },
  cardWide: {
    paddingHorizontal: 28,
    paddingVertical: 26,
    gap: 14,
  },
  headerRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  headerCopy: {
    flex: 1,
    minWidth: 0,
    alignItems: 'flex-start',
    gap: 4,
  },
  headerTitleLine: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  iconBadge: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  iconBadgeCompact: {
    width: 40,
    height: 40,
    borderRadius: 20,
  },
  title: {
    fontSize: 19,
    lineHeight: 24,
    fontFamily: fontFamily.system,
    fontWeight: '800',
    textAlign: 'left',
    letterSpacing: -0.2,
  },
  titleWide: {
    fontSize: 21,
    lineHeight: 26,
  },
  typeTag: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radii.pill,
    borderCurve: 'continuous',
  },
  typeTagText: {
    fontSize: 11.5,
    lineHeight: 14,
    fontFamily: fontFamily.system,
    fontWeight: '700',
  },
  metaLineText: {
    fontSize: 13.5,
    lineHeight: 18,
    fontFamily: fontFamily.system,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    textAlign: 'left',
  },
  rankBox: {
    width: '100%',
    marginTop: 2,
    borderRadius: 18,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  rankHeading: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: fontFamily.system,
    fontWeight: '700',
    marginBottom: 6,
  },
  rankRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingVertical: 7,
  },
  rankBadge: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rankBadgeText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontFamily: fontFamily.system,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  rankName: {
    flex: 1,
    minWidth: 0,
    fontSize: 14,
    lineHeight: 18,
    fontFamily: fontFamily.system,
    fontWeight: '600',
  },
  rankValue: {
    fontSize: 13.5,
    lineHeight: 18,
    fontFamily: fontFamily.system,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  btnWrap: {
    width: '100%',
    marginTop: 6,
  },
  backBtn: {
    width: '100%',
    height: 46,
    borderRadius: 23,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  backBtnText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontFamily: fontFamily.system,
    fontWeight: '700',
  },
});

export default LiveEndedCard;
