import React from 'react';
import { Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { LiquidGlassView } from 'react-native-liquid-glassmorphism';
import MaterialCommunityIcons from 'react-native-vector-icons/MaterialCommunityIcons';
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

  // High-contrast ink & tinted glass backdrop so text remains razor-sharp over dark video frames
  // in both Light Mode (frosted light glass + deep ink) and Dark Mode (smoked dark glass + white ink).
  const glassTint = isDark ? 'rgba(20,22,30,0.56)' : 'rgba(255,255,255,0.78)';
  const inkPrimary = isIos ? (isDark ? '#FFFFFF' : '#12141A') : '#FFFFFF';
  const inkSecondary = isIos
    ? isDark
      ? 'rgba(255,255,255,0.78)'
      : 'rgba(18,20,26,0.72)'
    : 'rgba(255,255,255,0.78)';
  const surfaceInset = isIos
    ? isDark
      ? 'rgba(255,255,255,0.09)'
      : 'rgba(18,20,26,0.065)'
    : 'rgba(255,255,255,0.08)';
  const dividerColor = isIos
    ? isDark
      ? 'rgba(255,255,255,0.14)'
      : 'rgba(18,20,26,0.1)'
    : 'rgba(255,255,255,0.14)';
  const cardBorder = isIos
    ? isDark
      ? 'rgba(255,255,255,0.22)'
      : 'rgba(255,255,255,0.75)'
    : 'rgba(255,255,255,0.12)';

  const metaParts = [
    String(summary?.member || '').trim(),
    formatSummaryStartTime(summary?.startTime),
    String(summary?.duration || '').trim(),
  ].filter(Boolean);
  const topRows = (summary?.top || []).slice(0, 3);
  const resolvedSubtitle = String(subtitle || summary?.title || '').trim();

  const cardInner = (
    <>
      <View
        style={[
          styles.iconBadge,
          isCompactCard && styles.iconBadgeCompact,
          { backgroundColor: 'rgba(255,111,145,0.16)' },
        ]}
      >
        <MaterialCommunityIcons
          name="broadcast-off"
          size={isCompactCard ? 26 : 30}
          color={palette.tint}
        />
      </View>

      <Text
        style={[
          styles.title,
          isWideUnfolded && styles.titleWide,
          { color: inkPrimary },
        ]}
      >
        {title}
      </Text>

      {resolvedSubtitle ? (
        <Text
          style={[
            styles.subtitle,
            isWideUnfolded && styles.subtitleWide,
            { color: inkSecondary },
          ]}
          numberOfLines={2}
        >
          {resolvedSubtitle}
        </Text>
      ) : null}

      {metaParts.length > 0 ? (
        <View style={[styles.metaPill, { backgroundColor: surfaceInset }]}>
          <Text
            style={[styles.metaText, { color: inkSecondary }]}
            numberOfLines={1}
            ellipsizeMode="middle"
          >
            {metaParts.join(' · ')}
          </Text>
        </View>
      ) : null}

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

      {isIos ? (
        <TouchableOpacity onPress={onBack} activeOpacity={0.85} style={styles.btnWrap}>
          <LiquidGlassView
            variant="regular"
            interactive
            borderRadius={23}
            tintColor={palette.tint}
            style={styles.backBtn}
          >
            <Text style={styles.backBtnText}>{t('返回')}</Text>
          </LiquidGlassView>
        </TouchableOpacity>
      ) : (
        <TouchableOpacity
          onPress={onBack}
          activeOpacity={0.85}
          style={[styles.backBtn, styles.btnWrap, { backgroundColor: palette.tint }]}
        >
          <Text style={styles.backBtnText}>{t('返回')}</Text>
        </TouchableOpacity>
      )}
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
            style={[
              styles.card,
              isWideUnfolded && styles.cardWide,
              {
                borderColor: cardBorder,
                backgroundColor: 'transparent',
              },
            ]}
          >
            {cardInner}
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
  card: {
    width: '100%',
    alignItems: 'center',
    paddingHorizontal: 22,
    paddingVertical: 22,
    borderRadius: 30,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    gap: 10,
  },
  cardWide: {
    paddingHorizontal: 28,
    paddingVertical: 26,
    gap: 12,
  },
  iconBadge: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  iconBadgeCompact: {
    width: 48,
    height: 48,
    borderRadius: 24,
  },
  title: {
    fontSize: 20,
    lineHeight: 25,
    fontFamily: fontFamily.system,
    fontWeight: '800',
    textAlign: 'center',
    letterSpacing: -0.2,
  },
  titleWide: {
    fontSize: 22,
    lineHeight: 28,
  },
  subtitle: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: fontFamily.system,
    fontWeight: '600',
    textAlign: 'center',
    paddingHorizontal: 4,
  },
  subtitleWide: {
    fontSize: 15,
    lineHeight: 21,
  },
  metaPill: {
    maxWidth: '100%',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radii.pill,
    borderCurve: 'continuous',
  },
  metaText: {
    fontSize: 12.5,
    lineHeight: 16,
    fontFamily: fontFamily.system,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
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
