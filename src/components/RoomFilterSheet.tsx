import React from 'react';
import { Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { LiquidGlassView } from 'react-native-liquid-glassmorphism';
import MaterialCommunityIcons from 'react-native-vector-icons/MaterialCommunityIcons';
import { ScalePressable } from './Motion';
import { IosLiquidSheet } from './IosLiquidSheet';
import { fontFamily, usePalette } from '../theme';
import { useI18n } from '../i18n';
import type { RoomMessageDateFilter, RoomMessageTypeFilter } from '../utils/roomTimeline';

export interface RoomFilterSheetProps {
  visible: boolean;
  onClose: () => void;
  typeOptions: Array<{ key: RoomMessageTypeFilter; label: string }>;
  selectedTypes: RoomMessageTypeFilter[];
  typeCounts: Record<RoomMessageTypeFilter, number>;
  onToggleType: (key: RoomMessageTypeFilter) => void;
  dateOptions: Array<{ key: RoomMessageDateFilter; label: string }>;
  selectedDate: RoomMessageDateFilter;
  onSelectDate: (key: RoomMessageDateFilter) => void;
  availableDates: Array<{ key: string; label: string; count: number }>;
  isSpecificDateActive: boolean;
  customDateLabel: string;
  onOpenCalendar: () => void;
  hasActiveFilters: boolean;
  filteredCount: number;
  onReset: () => void;
}

const TYPE_ICONS: Record<RoomMessageTypeFilter, string> = {
  all: 'apps',
  text: 'message-text-outline',
  image: 'image-outline',
  voice: 'microphone-outline',
  video: 'video-outline',
  flip: 'card-text-outline',
  live: 'broadcast',
  gift: 'gift-outline',
};

export const RoomFilterSheet = React.memo(function RoomFilterSheet({
  visible,
  onClose,
  typeOptions,
  selectedTypes,
  typeCounts,
  onToggleType,
  dateOptions,
  selectedDate,
  onSelectDate,
  availableDates,
  isSpecificDateActive,
  customDateLabel,
  onOpenCalendar,
  hasActiveFilters,
  filteredCount,
  onReset,
}: RoomFilterSheetProps) {
  const palette = usePalette();
  const isDark = palette.name === 'dark';
  const { t } = useI18n();

  if (!visible || Platform.OS !== 'ios') return null;

  const countMutedColor = isDark ? 'rgba(235,238,248,0.74)' : 'rgba(30,36,52,0.68)';
  const dividerColor = isDark ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.09)';

  return (
    <IosLiquidSheet visible={visible} onClose={onClose}>
      <View style={styles.header}>
        <View style={styles.titleRow}>
          <MaterialCommunityIcons name="filter-variant" size={20} color={palette.tint} />
          <Text style={[styles.title, { color: palette.label }]} numberOfLines={1}>
            {t('消息类型筛选')}
          </Text>
          <LiquidGlassView
            variant="regular"
            interactive={false}
            borderRadius={11}
            style={styles.countBadge}
          >
            <Text style={[styles.countBadgeText, { color: palette.label }]}>
              {filteredCount}
            </Text>
          </LiquidGlassView>
        </View>
        <ScalePressable
          onPress={onClose}
          pressedScale={0.92}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          accessibilityRole="button"
          accessibilityLabel={t('关闭')}
        >
          <LiquidGlassView
            variant="regular"
            interactive
            borderRadius={18}
            style={styles.closeBtn}
          >
            <MaterialCommunityIcons name="close" size={18} color={palette.label} />
          </LiquidGlassView>
        </ScalePressable>
      </View>

      <Text style={[styles.sectionLabel, { color: palette.labelSecondary }]}>{t('消息类型')}</Text>
      <View style={styles.chipGrid}>
        {typeOptions.map((opt) => {
          const active =
            opt.key === 'all' ? selectedTypes.length === 0 : selectedTypes.includes(opt.key);
          const cnt = typeCounts[opt.key];
          return (
            <ScalePressable
              key={opt.key}
              pressedScale={0.95}
              onPress={() => onToggleType(opt.key)}
            >
              <LiquidGlassView
                variant="regular"
                interactive
                borderRadius={18}
                tintColor={active ? palette.tint : undefined}
                style={styles.chip}
              >
                <MaterialCommunityIcons
                  name={TYPE_ICONS[opt.key] as any}
                  size={15}
                  color={active ? palette.onTint : palette.label}
                />
                <Text style={[styles.chipText, { color: active ? palette.onTint : palette.label }]}>
                  {opt.label}
                </Text>
                {cnt > 0 ? (
                  <Text
                    style={[
                      styles.chipCount,
                      { color: active ? 'rgba(255,255,255,0.88)' : countMutedColor },
                    ]}
                  >
                    {cnt}
                  </Text>
                ) : null}
              </LiquidGlassView>
            </ScalePressable>
          );
        })}
      </View>

      <View style={[styles.divider, { backgroundColor: dividerColor }]} />

      <Text style={[styles.sectionLabel, { color: palette.labelSecondary }]}>{t('时间范围')}</Text>
      <View style={styles.chipGrid}>
        {dateOptions.map((opt) => {
          const active = selectedDate === opt.key;
          return (
            <ScalePressable
              key={opt.key}
              pressedScale={0.95}
              onPress={() => onSelectDate(opt.key)}
            >
              <LiquidGlassView
                variant="regular"
                interactive
                borderRadius={18}
                tintColor={active ? palette.tint : undefined}
                style={styles.chip}
              >
                <Text style={[styles.chipText, { color: active ? palette.onTint : palette.label }]}>
                  {opt.label}
                </Text>
              </LiquidGlassView>
            </ScalePressable>
          );
        })}
        <ScalePressable key="__calendar__" pressedScale={0.95} onPress={onOpenCalendar}>
          <LiquidGlassView
            variant="regular"
            interactive
            borderRadius={18}
            tintColor={isSpecificDateActive ? palette.tint : undefined}
            style={styles.chip}
          >
            <MaterialCommunityIcons
              name="calendar-month-outline"
              size={15}
              color={isSpecificDateActive ? palette.onTint : palette.tint}
            />
            <Text
              style={[
                styles.chipText,
                { color: isSpecificDateActive ? palette.onTint : palette.tint },
              ]}
            >
              {customDateLabel}
            </Text>
          </LiquidGlassView>
        </ScalePressable>
      </View>

      {availableDates.length > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.recentDatesScroll}
          contentContainerStyle={styles.recentDatesRow}
        >
          {availableDates.map((d) => {
            const active = selectedDate === d.key;
            return (
              <ScalePressable
                key={d.key}
                pressedScale={0.95}
                onPress={() => onSelectDate(d.key)}
              >
                <LiquidGlassView
                  variant="regular"
                  interactive
                  borderRadius={16}
                  tintColor={active ? palette.tint : undefined}
                  style={styles.recentDateChip}
                >
                  <Text
                    style={[
                      styles.recentDateText,
                      { color: active ? palette.onTint : palette.label },
                    ]}
                  >
                    {d.label}
                  </Text>
                  <Text
                    style={[
                      styles.recentDateCount,
                      { color: active ? 'rgba(255,255,255,0.88)' : countMutedColor },
                    ]}
                  >
                    {d.count}
                  </Text>
                </LiquidGlassView>
              </ScalePressable>
            );
          })}
        </ScrollView>
      ) : null}

      <View style={styles.footer}>
        <ScalePressable
          pressedScale={0.97}
          disabled={!hasActiveFilters}
          onPress={onReset}
          style={[styles.footerSecondaryBtn, { opacity: hasActiveFilters ? 1 : 0.45 }]}
        >
          <LiquidGlassView
            variant="regular"
            interactive={hasActiveFilters}
            borderRadius={23}
            style={styles.footerBtn}
          >
            <Text style={[styles.footerBtnText, { color: palette.label }]}>{t('重置')}</Text>
          </LiquidGlassView>
        </ScalePressable>
        <ScalePressable pressedScale={0.97} onPress={onClose} style={styles.footerPrimaryBtn}>
          <LiquidGlassView
            variant="regular"
            interactive
            borderRadius={23}
            tintColor={palette.tint}
            style={styles.footerBtn}
          >
            <Text style={[styles.footerBtnText, { color: palette.onTint }]}>{t('完成')}</Text>
          </LiquidGlassView>
        </ScalePressable>
      </View>
    </IosLiquidSheet>
  );
});

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 14,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    minWidth: 0,
  },
  title: {
    fontSize: Platform.OS === 'ios' ? 21 : 18,
    fontFamily: fontFamily.system,
    fontWeight: '800',
    flexShrink: 1,
  },
  countBadge: {
    height: 22,
    minWidth: 26,
    paddingHorizontal: 8,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  countBadgeText: {
    fontSize: 12,
    fontFamily: fontFamily.system,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  sectionLabel: {
    fontSize: 12.5,
    fontFamily: fontFamily.system,
    fontWeight: '700',
    marginBottom: 10,
    letterSpacing: 0.2,
  },
  chipGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    height: 36,
    paddingHorizontal: 13,
    borderRadius: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    overflow: 'visible',
  },
  chipText: {
    fontSize: 13.5,
    fontFamily: fontFamily.system,
    fontWeight: '600',
  },
  chipCount: {
    fontSize: 12,
    fontFamily: fontFamily.system,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: 14,
  },
  recentDatesScroll: {
    marginVertical: -6,
    overflow: 'visible',
  },
  recentDatesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingTop: 16,
    paddingBottom: 8,
    paddingHorizontal: 2,
  },
  recentDateChip: {
    height: 32,
    paddingHorizontal: 11,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    overflow: 'visible',
  },
  recentDateText: {
    fontSize: 12.5,
    fontFamily: fontFamily.system,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  recentDateCount: {
    fontSize: 11.5,
    fontFamily: fontFamily.system,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 18,
  },
  footerBtn: {
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  footerSecondaryBtn: {
    flex: 1,
  },
  footerPrimaryBtn: {
    flex: 2,
  },
  footerBtnText: {
    fontSize: 15,
    fontFamily: fontFamily.system,
    fontWeight: '700',
  },
});

export default RoomFilterSheet;
