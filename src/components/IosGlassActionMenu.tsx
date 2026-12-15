import React from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  PlatformColor,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { LiquidGlassView } from 'react-native-liquid-glassmorphism';
import MaterialCommunityIcons from 'react-native-vector-icons/MaterialCommunityIcons';
import { fontFamily, usePalette } from '../theme';
import { useI18n } from '../i18n';
import { ScalePressable } from './Motion';
import { IosLiquidSheet } from './IosLiquidSheet';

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
  /** Force compact floating context menu style (defaults to automatic when items.length <= 3). */
  compact?: boolean;
}

/**
 * Unified iOS Liquid Glass long-press menu:
 * - Compact floating Liquid Glass context menu for short menus (<= 3 items).
 * - Full Liquid Glass action sheet (IosLiquidSheet) for longer menus (> 3 items).
 */
export const IosGlassActionMenu = React.memo(function IosGlassActionMenu({
  visible,
  title,
  subtitle,
  header,
  items,
  onClose,
  compact,
}: IosGlassActionMenuProps) {
  const palette = usePalette();
  const { t } = useI18n();
  const isDark = palette.name === 'dark';

  if (!visible || Platform.OS !== 'ios') return null;

  const iosInk = PlatformColor('label') as unknown as string;
  const dividerColor = isDark ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.10)';
  const useContextMenu = compact ?? items.length <= 3;

  if (useContextMenu) {
    return (
      <Modal
        visible
        transparent
        animationType="fade"
        presentationStyle="overFullScreen"
        statusBarTranslucent
        navigationBarTranslucent
        supportedOrientations={['portrait', 'landscape', 'landscape-left', 'landscape-right']}
        onRequestClose={onClose}
      >
        <View style={styles.contextRoot}>
          <Pressable style={styles.contextBackdrop} onPress={onClose} />
          <View
            style={[
              styles.contextShadow,
              { shadowColor: isDark ? '#000000' : '#1E2436' },
            ]}
          >
            <LiquidGlassView
              variant="regular"
              interactive={false}
              borderRadius={22}
              style={styles.contextGlass}
            >
              {header ? (
                <View style={[styles.contextHeaderWrap, { borderBottomColor: dividerColor }]}>
                  {header}
                </View>
              ) : title || subtitle ? (
                <View style={[styles.contextHeaderWrap, { borderBottomColor: dividerColor }]}>
                  {title ? (
                    <Text
                      style={[styles.contextTitle, { color: iosInk }]}
                      numberOfLines={1}
                    >
                      {title}
                    </Text>
                  ) : null}
                  {subtitle ? (
                    <Text
                      style={[styles.contextSubtitle, { color: iosInk }]}
                      numberOfLines={2}
                    >
                      {subtitle}
                    </Text>
                  ) : null}
                </View>
              ) : null}

              {items.map((item, idx) => {
                const textColor = item.danger
                  ? palette.danger
                  : item.tint
                    ? palette.tint
                    : iosInk;
                return (
                  <TouchableOpacity
                    key={item.key}
                    disabled={item.disabled || item.loading}
                    activeOpacity={0.62}
                    onPress={item.onPress}
                    accessibilityRole="menuitem"
                    accessibilityLabel={item.label}
                    style={[
                      styles.contextRow,
                      idx > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: dividerColor },
                      item.disabled && styles.rowDisabled,
                    ]}
                  >
                    <Text
                      style={[styles.contextRowLabel, { color: textColor }]}
                      numberOfLines={1}
                    >
                      {item.label}
                    </Text>
                    {item.loading ? (
                      <ActivityIndicator size="small" color={textColor} />
                    ) : (
                      <MaterialCommunityIcons
                        name={item.icon as any}
                        size={20}
                        color={textColor}
                      />
                    )}
                  </TouchableOpacity>
                );
              })}
            </LiquidGlassView>
          </View>
        </View>
      </Modal>
    );
  }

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
        >
          <LiquidGlassView
            variant="regular"
            interactive
            borderRadius={18}
            style={styles.sheetCloseGlass}
          >
            <MaterialCommunityIcons name="close" size={18} color={iosInk} />
          </LiquidGlassView>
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
              activeOpacity={0.85}
              onPress={item.onPress}
              accessibilityRole="menuitem"
              accessibilityLabel={item.label}
              style={[styles.sheetRowWrap, item.disabled && styles.rowDisabled]}
            >
              <LiquidGlassView
                variant="regular"
                interactive={!item.disabled && !item.loading}
                borderRadius={16}
                style={styles.sheetRowGlass}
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
              </LiquidGlassView>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </IosLiquidSheet>
  );
});

const styles = StyleSheet.create({
  contextRoot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  contextBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.22)',
  },
  contextShadow: {
    width: 272,
    maxWidth: '88%',
    borderRadius: 22,
    borderCurve: 'continuous',
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.22,
    shadowRadius: 28,
  },
  contextGlass: {
    width: '100%',
    borderRadius: 22,
    overflow: 'visible',
  },
  contextHeaderWrap: {
    paddingHorizontal: 18,
    paddingTop: 13,
    paddingBottom: 11,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  contextTitle: {
    fontSize: 13.5,
    fontFamily: fontFamily.system,
    fontWeight: '700',
    opacity: 0.72,
  },
  contextSubtitle: {
    fontSize: 12,
    fontFamily: fontFamily.system,
    fontWeight: '500',
    opacity: 0.58,
    marginTop: 3,
    lineHeight: 16,
  },
  contextRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    minHeight: 50,
    paddingHorizontal: 18,
    paddingVertical: 12,
  },
  contextRowLabel: {
    flex: 1,
    fontSize: 16.5,
    fontFamily: fontFamily.system,
    fontWeight: '600',
  },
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
  sheetCloseGlass: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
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
  sheetRowWrap: {
    width: '100%',
  },
  sheetRowGlass: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 48,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 16,
    overflow: 'visible',
  },
  sheetRowLabel: {
    flex: 1,
    fontSize: 16,
    fontFamily: fontFamily.system,
    fontWeight: '600',
  },
});

export default IosGlassActionMenu;
