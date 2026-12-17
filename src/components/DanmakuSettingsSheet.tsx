import React from 'react';
import {
  Modal,
  Platform,
  PlatformColor,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { LiquidGlassView } from 'react-native-liquid-glassmorphism';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GlassToggle } from './GlassToggle';
import { IosLiquidSheet } from './IosLiquidSheet';
import MaterialCommunityIcons from 'react-native-vector-icons/MaterialCommunityIcons';
import { useDanmakuSettings, DanmakuArea, DanmakuFeedHeight } from '../store/danmakuSettings';
import { useI18n } from '../i18n';
import { usePalette, radii, spacing, fontFamily } from '../theme';
import { typography } from '../theme/typography';
import { Button } from './Button';
import { GlassSegmented } from '../components/GlassSegmented';
import { usePlayerStore } from '../player/store/playerStore';

interface Props {
  visible: boolean;
  onClose: () => void;
  staticFeed?: boolean;
}

const AREAS: { key: DanmakuArea; label: string }[] = [
  { key: 'top', label: '顶部' },
  { key: 'half', label: '半屏' },
  { key: 'full', label: '全屏' },
];
const SPEEDS: { v: number; label: string }[] = [
  { v: 0.5, label: '0.5x' },
  { v: 1, label: '1x' },
  { v: 1.5, label: '1.5x' },
  { v: 2, label: '2x' },
];
const SIZES: { v: number; label: string }[] = [
  { v: 13, label: '小' },
  { v: 15, label: '中' },
  { v: 20, label: '大' },
];
const OPACITIES: { v: number; label: string }[] = [
  { v: 0.4, label: '低' },
  { v: 0.7, label: '中' },
  { v: 1, label: '高' },
];
const FEED_HEIGHTS: { key: DanmakuFeedHeight; label: string }[] = [
  { key: 'compact', label: '紧凑' },
  { key: 'normal', label: '标准' },
  { key: 'tall', label: '较高' },
];

export default function DanmakuSettingsSheet({ visible, onClose, staticFeed = false }: Props) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const { t } = useI18n();
  const { enabled, area, speed, fontSize, opacity, hideGift, feedHeight, set, reset } =
    useDanmakuSettings();

  const iosInk = (
    Platform.OS === 'ios' ? PlatformColor('label') : palette.label
  ) as unknown as string;

  const chipRow = (
    items: { key?: string; label: string; active: boolean; onPress: () => void }[],
  ) => {
    if (Platform.OS === 'ios') {
      return (
        <View style={styles.iosChipRow}>
          {items.map((item, idx) => (
            <TouchableOpacity
              key={item.key || String(idx)}
              style={{ flex: 1 }}
              activeOpacity={0.85}
              onPress={item.onPress}
            >
              <LiquidGlassView
                variant="regular"
                interactive
                borderRadius={18}
                tintColor={item.active ? palette.tint : undefined}
                style={styles.iosOptionPill}
              >
                <Text
                  style={[
                    styles.iosOptionText,
                    { color: item.active ? palette.onTint : iosInk },
                  ]}
                  numberOfLines={1}
                >
                  {item.label}
                </Text>
              </LiquidGlassView>
            </TouchableOpacity>
          ))}
        </View>
      );
    }
    const activeIdx = Math.max(
      0,
      items.findIndex((i) => i.active),
    );
    return (
      <GlassSegmented
        options={items.map((item, i) => ({ key: String(i), label: item.label }))}
        value={String(activeIdx)}
        onChange={(k: string) => items[Number(k)]?.onPress()}
        height={34}
      />
    );
  };

  if (Platform.OS === 'ios') {
    return (
      <IosLiquidSheet visible={visible} onClose={onClose}>
        <View style={styles.iosHeader}>
          <Text style={[styles.iosTitle, { color: iosInk }]}>{t('弹幕设置')}</Text>
          <TouchableOpacity
            onPress={onClose}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={t('关闭')}
          >
            <LiquidGlassView
              variant="regular"
              interactive
              borderRadius={18}
              style={styles.iosCloseBtn}
            >
              <MaterialCommunityIcons name="close" size={18} color={iosInk} />
            </LiquidGlassView>
          </TouchableOpacity>
        </View>

        <View style={styles.row}>
          <Text style={[typography.subhead, { color: iosInk, fontWeight: '700' }]}>
            {t('显示弹幕')}
          </Text>
          <GlassToggle
            value={enabled}
            onValueChange={(v) => {
              set({ enabled: v });
              if (staticFeed && v && !usePlayerStore.getState().danmakuOn)
                usePlayerStore.getState().toggleDanmaku();
            }}
            accessibilityLabel={t('显示弹幕')}
          />
        </View>

        {!staticFeed ? (
          <>
            <Text style={[styles.iosSection, { color: iosInk }]}>{t('显示区域')}</Text>
            {chipRow(
              AREAS.map((a) => ({
                key: a.key,
                label: t(a.label),
                active: area === a.key,
                onPress: () => set({ area: a.key }),
              })),
            )}

            <Text style={[styles.iosSection, { color: iosInk }]}>{t('滚动速度')}</Text>
            {chipRow(
              SPEEDS.map((s) => ({
                key: s.label,
                label: t(s.label),
                active: speed === s.v,
                onPress: () => set({ speed: s.v }),
              })),
            )}
          </>
        ) : null}

        <Text style={[styles.iosSection, { color: iosInk }]}>{t('字号')}</Text>
        {chipRow(
          SIZES.map((s) => ({
            key: s.label,
            label: t(s.label),
            active: Math.abs(fontSize - s.v) <= 1,
            onPress: () => set({ fontSize: s.v }),
          })),
        )}

        <Text style={[styles.iosSection, { color: iosInk }]}>{t('不透明度')}</Text>
        {chipRow(
          OPACITIES.map((o) => ({
            key: o.label,
            label: t(o.label),
            active: opacity === o.v,
            onPress: () => set({ opacity: o.v }),
          })),
        )}

        <View style={styles.resetWrap}>
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => {
              reset();
              if (staticFeed && !usePlayerStore.getState().danmakuOn)
                usePlayerStore.getState().toggleDanmaku();
            }}
          >
            <LiquidGlassView
              variant="regular"
              interactive
              borderRadius={20}
              style={styles.iosResetBtn}
            >
              <Text style={[styles.iosResetText, { color: iosInk }]}>{t('恢复默认')}</Text>
            </LiquidGlassView>
          </TouchableOpacity>
        </View>
      </IosLiquidSheet>
    );
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      <TouchableOpacity style={styles.mask} activeOpacity={1} onPress={onClose}>
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: palette.surfaceElevated,
              borderTopColor: palette.hairline,
              borderTopWidth: StyleSheet.hairlineWidth,
              borderTopLeftRadius: radii.sheet,
              borderTopRightRadius: radii.sheet,
              borderCurve: 'continuous',
              paddingBottom: Math.max(18, insets.bottom + 12),
            },
          ]}
          onStartShouldSetResponder={() => true}
        >
          <View style={[styles.handle, { backgroundColor: palette.fill3 }]} />
          <View style={styles.header}>
            <Text style={[typography.headline, { color: palette.label }]}>{t('弹幕设置')}</Text>
            <TouchableOpacity
              onPress={onClose}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              activeOpacity={0.7}
              style={[styles.closeBtn, { backgroundColor: palette.fill2 }]}
            >
              <MaterialCommunityIcons name="close" size={18} color={palette.labelSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.body} showsVerticalScrollIndicator={false}>
            <View style={styles.row}>
              <Text style={[typography.subhead, { color: palette.label, fontWeight: '600' }]}>
                {t('显示弹幕')}
              </Text>
              <GlassToggle
                value={enabled}
                onValueChange={(v) => {
                  set({ enabled: v });
                  if (staticFeed && v && !usePlayerStore.getState().danmakuOn)
                    usePlayerStore.getState().toggleDanmaku();
                }}
                accessibilityLabel={t('显示弹幕')}
              />
            </View>

            {!staticFeed && (
              <>
                <Text style={[styles.section, { color: palette.labelTertiary }]}>
                  {t('显示区域')}
                </Text>
                {chipRow(
                  AREAS.map((a) => ({
                    key: a.key,
                    label: t(a.label),
                    active: area === a.key,
                    onPress: () => set({ area: a.key }),
                  })),
                )}

                <Text style={[styles.section, { color: palette.labelTertiary }]}>
                  {t('滚动速度')}
                </Text>
                {chipRow(
                  SPEEDS.map((s) => ({
                    key: s.label,
                    label: t(s.label),
                    active: speed === s.v,
                    onPress: () => set({ speed: s.v }),
                  })),
                )}
              </>
            )}

            {staticFeed && (
              <>
                <View style={styles.row}>
                  <Text style={[typography.subhead, { color: palette.label, fontWeight: '600' }]}>
                    {t('屏蔽礼物刷屏')}
                  </Text>
                  <GlassToggle
                    value={hideGift}
                    onValueChange={(v) => set({ hideGift: v })}
                    accessibilityLabel={t('屏蔽礼物刷屏')}
                  />
                </View>

                <Text style={[styles.section, { color: palette.labelTertiary }]}>
                  {t('弹幕区高度')}
                </Text>
                {chipRow(
                  FEED_HEIGHTS.map((h) => ({
                    key: h.key,
                    label: t(h.label),
                    active: feedHeight === h.key,
                    onPress: () => set({ feedHeight: h.key }),
                  })),
                )}
              </>
            )}

            <Text style={[styles.section, { color: palette.labelTertiary }]}>{t('字号')}</Text>
            {chipRow(
              SIZES.map((s) => ({
                key: s.label,
                label: t(s.label),
                active: Math.abs(fontSize - s.v) <= 1,
                onPress: () => set({ fontSize: s.v }),
              })),
            )}

            <Text style={[styles.section, { color: palette.labelTertiary }]}>{t('不透明度')}</Text>
            {chipRow(
              OPACITIES.map((o) => ({
                key: o.label,
                label: t(o.label),
                active: opacity === o.v,
                onPress: () => set({ opacity: o.v }),
              })),
            )}

            <View style={styles.resetWrap}>
              <Button
                title={t('恢复默认')}
                onPress={() => {
                  reset();
                  if (staticFeed && !usePlayerStore.getState().danmakuOn)
                    usePlayerStore.getState().toggleDanmaku();
                }}
                variant="plain"
                size="sm"
              />
            </View>
          </ScrollView>
        </View>
      </TouchableOpacity>
    </Modal>
  );
}

const styles = StyleSheet.create({
  mask: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  sheet: {
    maxHeight: '82%',
  },
  closeBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
  },
  handle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    borderCurve: 'continuous',
    alignSelf: 'center',
    marginTop: 8,
    marginBottom: 4,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
  },
  body: { paddingHorizontal: spacing.md },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
  },
  section: {
    fontSize: 12,
    fontFamily: fontFamily.system,
    fontWeight: '700',
    marginTop: 12,
    marginBottom: 6,
  },
  resetWrap: { marginTop: 18, alignItems: 'center' },
  iosHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  iosTitle: {
    fontSize: 21,
    fontFamily: fontFamily.system,
    fontWeight: '800',
  },
  iosCloseBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  iosSection: {
    fontSize: 13,
    fontFamily: fontFamily.system,
    fontWeight: '700',
    opacity: 0.78,
    marginTop: 14,
    marginBottom: 8,
  },
  iosChipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  iosOptionPill: {
    height: 38,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
    overflow: 'visible',
  },
  iosOptionText: {
    fontSize: 14,
    fontFamily: fontFamily.system,
    fontWeight: '700',
  },
  iosResetBtn: {
    height: 40,
    paddingHorizontal: 22,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  iosResetText: {
    fontSize: 14,
    fontFamily: fontFamily.system,
    fontWeight: '700',
  },
});
