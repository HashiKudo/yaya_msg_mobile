import React from 'react';
import {
  ActivityIndicator,
  Platform,
  PlatformColor,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import MaterialCommunityIcons from 'react-native-vector-icons/MaterialCommunityIcons';
import { fontFamily, usePalette } from '../theme';
import { useI18n } from '../i18n';
import { ScalePressable } from './Motion';
import { IosLiquidSheet } from './IosLiquidSheet';
import {
  LiquidGlassPopoverMenu,
  type PopoverAnchorRect,
} from './LiquidGlassPopoverMenu';

export interface GlassActionItem {
  key: string;
  icon: string;
  label: string;
  danger?: boolean;
  tint?: boolean;
  disabled?: boolean;
  loading?: boolean;
  onPress: () => void;
}

export interface IosGlassActionMenuProps {
  visible: boolean;
  title?: string;
  subtitle?: string;
  header?: React.ReactNode;
  items: GlassActionItem[];
  onClose: () => void;
  /** Force compact floating popover menu style (defaults to automatic when items.length <= 3). */
  compact?: boolean;
  /** Optional trigger window rect so compact menus spring out from their anchor button. */
  anchor?: PopoverAnchorRect | null;
}

/**
 * Unified iOS Liquid Glass menu:
 * - Compact floating Liquid Glass popover menu (LiquidGlassPopoverMenu) for short menus (<= 3 items).
 * - Full Liquid Glass action sheet (IosLiquidSheet) with flat controls inside for longer menus (> 3 items).
 */
export const IosGlassActionMenu = React.memo(function IosGlassActionMenu({
  visible,
  title,
  subtitle,
  header,
  items,
  onClose,
  compact,
  anchor,
}: IosGlassActionMenuProps) {
  const palette = usePalette();
  const { t } = useI18n();
  const isDark = palette.name === 'dark';

  if (Platform.OS !== 'ios') return null;

  const useContextMenu = compact ?? items.length <= 3;

  if (useContextMenu) {
    return (
      <LiquidGlassPopoverMenu
        visible={visible}
        onClose={onClose}
        anchor={anchor}
        title={title}
        subtitle={subtitle}
        header={header}
        width={260}
        items={items.map((item) => ({
          key: item.key,
          icon: item.icon,
          label: item.label,
          danger: item.danger,
          tint: item.tint,
          disabled: item.disabled,
          loading: item.loading,
          onPress: item.onPress,
        }))}
      />
    );
  }

  if (!visible) return null;

  const iosInk = PlatformColor('label') as unknown as string;
  const flatRowBg = isDark ? 'rgba(255,255,255,0.10)' : 'rgba(15,23,42,0.065)';
  const flatCloseBg = isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.08)';

  return (
    <IosLiquidSheet
      visible
      onClose={onClose}
      scrollable={false}
      maxWidth={460}
      maxHeightRatio={0.78}
    >
      <View style={styles.sheetHeader}>
        <View style={styles.sheetTitleCol}>
          {title ? (
            <Text style={[styles.sheetTitle, { color: iosInk }]} numberOfLines={1}>
              {title}
            </Text>
          ) : null}
          {subtitle ? (
            <Text style={[styles.sheetSubtitle, { color: iosInk }]} numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>
        <ScalePressable
          onPress={onClose}
          pressedScale={0.92}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          accessibilityRole="button"
          accessibilityLabel={t('关闭')}
          style={[styles.sheetCloseFlat, { backgroundColor: flatCloseBg }]}
        >
          <MaterialCommunityIcons name="close" size={18} color={iosInk} />
        </ScalePressable>
      </View>

      {header ? <View style={styles.sheetCustomHeader}>{header}</View> : null}

      <ScrollView
        style={styles.sheetListBleed}
        contentContainerStyle={styles.sheetListContent}
        showsVerticalScrollIndicator={false}
      >
        {items.map((item) => {
          const textColor = item.danger
            ? palette.danger
            : item.tint
              ? palette.tint
              : iosInk;
          return (
            <TouchableOpacity
              key={item.key}
              disabled={item.disabled || item.loading}
              activeOpacity={0.72}
              onPress={item.onPress}
              accessibilityRole="menuitem"
              accessibilityLabel={item.label}
              style={[
                styles.sheetRowFlat,
                { backgroundColor: flatRowBg },
                item.disabled && styles.rowDisabled,
              ]}
            >
              {item.loading ? (
                <ActivityIndicator size="small" color={textColor} />
              ) : (
                <MaterialCommunityIcons
                  name={item.icon as any}
                  size={20}
                  color={textColor}
                />
              )}
              <Text
                style={[styles.sheetRowLabel, { color: textColor }]}
                numberOfLines={1}
              >
                {item.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </IosLiquidSheet>
  );
});

const styles = StyleSheet.create({
  rowDisabled: {
    opacity: 0.42,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 12,
  },
  sheetTitleCol: {
    flex: 1,
    minWidth: 0,
  },
  sheetTitle: {
    fontSize: 21,
    fontFamily: fontFamily.system,
    fontWeight: '800',
  },
  sheetSubtitle: {
    fontSize: 13,
    fontFamily: fontFamily.system,
    fontWeight: '500',
    opacity: 0.7,
    marginTop: 2,
  },
  sheetCloseFlat: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetCustomHeader: {
    marginBottom: 10,
  },
  sheetListBleed: {
    maxHeight: 380,
    marginHorizontal: -8,
  },
  sheetListContent: {
    paddingHorizontal: 8,
    paddingTop: 2,
    paddingBottom: 8,
    gap: 8,
  },
  sheetRowFlat: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 48,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 16,
    borderCurve: 'continuous',
  },
  sheetRowLabel: {
    flex: 1,
    fontSize: 16,
    fontFamily: fontFamily.system,
    fontWeight: '600',
  },
});

export default IosGlassActionMenu;
