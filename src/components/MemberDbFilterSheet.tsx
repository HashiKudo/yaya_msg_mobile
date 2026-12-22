import React from 'react';
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import MaterialCommunityIcons from 'react-native-vector-icons/MaterialCommunityIcons';
import { IosLiquidSheet } from './IosLiquidSheet';
import { ScalePressable } from './Motion';
import { useSafeAreaInsets } from '../hooks/useSafeAreaInsets';
import { useDuoLayout } from '../hooks/useDuoLayout';
import { useI18n } from '../i18n';
import { fontFamily, radii, usePalette } from '../theme';

export interface MemberDbFilterOption {
  key: string;
  label: string;
}

export interface MemberDbFilterSheetProps {
  visible: boolean;
  onClose: () => void;
  scope: 'in' | 'all';
  onChangeScope: (scope: 'in' | 'all') => void;
  unfollowedOnly: boolean;
  onToggleUnfollowed: () => void;
  groupOptions: MemberDbFilterOption[];
  selectedGroup: string;
  onSelectGroup: (group: string) => void;
  teamOptions: MemberDbFilterOption[];
  selectedTeam: string;
  onSelectTeam: (team: string) => void;
  resultCount: number;
  hasActiveFilters: boolean;
  onReset: () => void;
}

export const MemberDbFilterSheet = React.memo(function MemberDbFilterSheet({
  visible,
  onClose,
  scope,
  onChangeScope,
  unfollowedOnly,
  onToggleUnfollowed,
  groupOptions,
  selectedGroup,
  onSelectGroup,
  teamOptions,
  selectedTeam,
  onSelectTeam,
  resultCount,
  hasActiveFilters,
  onReset,
}: MemberDbFilterSheetProps) {
  const palette = usePalette();
  const isDark = palette.name === 'dark';
  const iosSubtleFill = isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.07)';
  const { t } = useI18n();
  const insets = useSafeAreaInsets();
  const duo = useDuoLayout();
  const isIos = Platform.OS === 'ios';
  // Keep header + scroll + footer always fitting completely within IosLiquidSheet on every screen
  // size (including compact Duo outer screens) so bottom Reset/Done buttons are never clipped.
  const scrollMaxHeight = Math.max(150, Math.round(duo.height * 0.78 - 178));

  if (!visible) return null;

  const renderChip = (
    key: string,
    label: string,
    active: boolean,
    onPress: () => void,
    icon?: string,
  ) => {
    const inner = (
      <>
        {icon ? (
          <MaterialCommunityIcons
            name={icon as any}
            size={15}
            color={active ? palette.onTint : palette.labelSecondary}
          />
        ) : null}
        <Text
          style={[
            styles.chipText,
            { color: active ? palette.onTint : palette.label },
          ]}
          numberOfLines={1}
        >
          {label}
        </Text>
      </>
    );

    return (
      <ScalePressable
        key={key}
        pressedScale={0.94}
        onPress={onPress}
        style={[
          styles.chip,
          isIos
            ? {
                backgroundColor: active ? palette.tint : iosSubtleFill,
                borderWidth: 0,
              }
            : {
                backgroundColor: active ? palette.tint : palette.fill2,
                borderColor: active ? palette.tint : palette.hairline,
              },
        ]}
      >
        {inner}
      </ScalePressable>
    );
  };

  const body = (
    <View style={styles.body}>
      <View style={styles.header}>
        <View style={styles.titleRow}>
          <Text style={[styles.title, { color: palette.label }]}>{t('筛选成员')}</Text>
          <View
            style={[
              styles.countBadge,
              { backgroundColor: isIos ? iosSubtleFill : palette.fill2 },
            ]}
          >
            <Text style={[styles.countBadgeText, { color: palette.labelSecondary }]}>
              {t('{count} 位', { count: resultCount })}
            </Text>
          </View>
        </View>
        <ScalePressable
          pressedScale={0.92}
          onPress={onClose}
          style={[
            isIos ? styles.closeBtnIos : styles.closeBtnAndroid,
            { backgroundColor: isIos ? iosSubtleFill : palette.fill2 },
          ]}
          accessibilityRole="button"
          accessibilityLabel={t('关闭')}
        >
          <MaterialCommunityIcons
            name="close"
            size={18}
            color={isIos ? palette.label : palette.labelSecondary}
          />
        </ScalePressable>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        style={[styles.scroll, { maxHeight: scrollMaxHeight }]}
        contentContainerStyle={styles.scrollContent}
      >
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: palette.labelSecondary }]}>
            {t('状态')}
          </Text>
          <View style={styles.chipWrap}>
            {renderChip('scope-in', t('在团'), scope === 'in', () => onChangeScope('in'))}
            {renderChip('scope-all', t('全部'), scope === 'all', () => onChangeScope('all'))}
            {renderChip(
              'unfollowed',
              t('仅未关注'),
              unfollowedOnly,
              onToggleUnfollowed,
              unfollowedOnly ? 'check-circle' : 'circle-outline',
            )}
          </View>
        </View>

        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: palette.labelSecondary }]}>
            {t('分团')}
          </Text>
          <View style={styles.chipWrap}>
            {groupOptions.map((opt) =>
              renderChip(
                `group-${opt.key}`,
                opt.label,
                selectedGroup === opt.key,
                () => onSelectGroup(opt.key),
              ),
            )}
          </View>
        </View>

        {teamOptions.length > 1 ? (
          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { color: palette.labelSecondary }]}>
              {t('队伍')}
            </Text>
            <View style={styles.chipWrap}>
              {teamOptions.map((opt) =>
                renderChip(
                  `team-${opt.key}`,
                  opt.label,
                  selectedTeam === opt.key,
                  () => onSelectTeam(opt.key),
                ),
              )}
            </View>
          </View>
        ) : null}
      </ScrollView>

      <View style={styles.footer}>
        <ScalePressable
          style={[
            styles.footerResetWrap,
            styles.footerBtn,
            isIos
              ? { backgroundColor: iosSubtleFill, borderWidth: 0 }
              : { backgroundColor: palette.fill2, borderColor: palette.hairline },
            !hasActiveFilters && styles.footerDisabled,
          ]}
          pressedScale={0.96}
          disabled={!hasActiveFilters}
          onPress={onReset}
        >
          <Text style={[styles.footerBtnText, { color: palette.label }]}>{t('重置')}</Text>
        </ScalePressable>
        <ScalePressable
          style={[
            styles.footerDoneWrap,
            styles.footerBtn,
            isIos
              ? { backgroundColor: palette.tint, borderWidth: 0 }
              : { backgroundColor: palette.tint, borderColor: palette.tint },
          ]}
          pressedScale={0.96}
          onPress={onClose}
        >
          <Text style={[styles.footerBtnText, { color: palette.onTint }]}>{t('完成')}</Text>
        </ScalePressable>
      </View>
    </View>
  );

  if (isIos) {
    return (
      <IosLiquidSheet
        visible
        onClose={onClose}
        maxWidth={560}
        maxHeightRatio={0.78}
        scrollable={false}
        contentStyle={styles.iosSheetContentZero}
      >
        {body}
      </IosLiquidSheet>
    );
  }

  return (
    <Modal
      visible
      transparent
      animationType="slide"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.androidShade}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View
          style={[
            styles.androidPanel,
            {
              backgroundColor: palette.surface,
              borderColor: palette.hairline,
              paddingBottom: Math.max(18, insets.bottom + 10),
            },
          ]}
        >
          <View style={[styles.androidHandle, { backgroundColor: palette.fill3 }]} />
          {body}
        </View>
      </View>
    </Modal>
  );
});

const styles = StyleSheet.create({
  iosSheetContentZero: {
    paddingHorizontal: 0,
    paddingTop: 0,
    paddingBottom: 0,
  },
  body: {
    paddingHorizontal: 16,
    paddingBottom: 14,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    fontSize: Platform.OS === 'ios' ? 21 : 19,
    fontFamily: fontFamily.system,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  countBadge: {
    height: 24,
    paddingHorizontal: 9,
    borderRadius: 12,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
  },
  countBadgeText: {
    fontSize: 12,
    fontFamily: fontFamily.system,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    includeFontPadding: false,
  },
  closeBtnIos: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeBtnAndroid: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: {
    flexShrink: 1,
    flexGrow: 0,
    marginHorizontal: -12,
    overflow: 'hidden',
  },
  scrollContent: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    gap: 16,
  },
  section: {
    gap: 10,
  },
  sectionTitle: {
    fontSize: 13,
    fontFamily: fontFamily.system,
    fontWeight: '700',
    paddingLeft: 2,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 34,
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 17,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
  },
  chipText: {
    fontSize: 13,
    fontFamily: fontFamily.system,
    fontWeight: '700',
    includeFontPadding: false,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingTop: 12,
  },
  footerResetWrap: {
    flex: 1,
  },
  footerDoneWrap: {
    flex: 1.5,
  },
  footerBtn: {
    height: 44,
    borderRadius: 20,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footerDisabled: {
    opacity: 0.45,
  },
  footerBtnText: {
    fontSize: 14.5,
    fontFamily: fontFamily.system,
    fontWeight: '700',
  },
  androidShade: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.42)',
    justifyContent: 'flex-end',
  },
  androidPanel: {
    maxHeight: '78%',
    borderTopLeftRadius: radii.sheet,
    borderTopRightRadius: radii.sheet,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    paddingTop: 12,
  },
  androidHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    borderCurve: 'continuous',
    alignSelf: 'center',
    marginBottom: 10,
  },
});

export default MemberDbFilterSheet;
