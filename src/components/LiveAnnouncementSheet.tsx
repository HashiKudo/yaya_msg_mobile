import React from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { LiquidGlassView } from 'react-native-liquid-glassmorphism';
import MaterialCommunityIcons from 'react-native-vector-icons/MaterialCommunityIcons';
import { ScalePressable } from './Motion';
import { IosLiquidSheet } from './IosLiquidSheet';
import { fontFamily, usePalette } from '../theme';
import { useI18n } from '../i18n';

export interface LiveAnnouncementSheetProps {
  visible: boolean;
  announcement: string;
  onClose: () => void;
  onRefresh?: () => void;
  topOffset?: number;
  leftOffset?: number;
  rightOffset?: number;
}

export const LiveAnnouncementSheet = React.memo(function LiveAnnouncementSheet({
  visible,
  announcement,
  onClose,
  onRefresh,
  topOffset = 68,
  leftOffset = 12,
  rightOffset = 12,
}: LiveAnnouncementSheetProps) {
  const { t } = useI18n();
  const palette = usePalette();
  const isDark = palette.name === 'dark';

  if (!visible || !announcement) return null;

  if (Platform.OS === 'ios') {
    return (
      <IosLiquidSheet visible onClose={onClose}>
        <View style={styles.iosHeader}>
          <View style={styles.iosTitleRow}>
            <MaterialCommunityIcons name="bullhorn" size={18} color={palette.label} />
            <Text style={[styles.iosTitle, { color: palette.label }]} numberOfLines={1}>
              {t('公告')}
            </Text>
          </View>
          <View style={styles.iosHeaderBtns}>
            {onRefresh ? (
              <ScalePressable
                onPress={onRefresh}
                pressedScale={0.94}
                hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                accessibilityRole="button"
                accessibilityLabel={t('刷新')}
              >
                <LiquidGlassView
                  variant="regular"
                  interactive
                  borderRadius={18}
                  style={styles.iosRefreshPill}
                >
                  <MaterialCommunityIcons name="refresh" size={15} color={palette.label} />
                  <Text style={[styles.iosRefreshText, { color: palette.label }]}>
                    {t('刷新')}
                  </Text>
                </LiquidGlassView>
              </ScalePressable>
            ) : null}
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
                style={styles.iosCloseBtn}
              >
                <MaterialCommunityIcons name="close" size={18} color={palette.label} />
              </LiquidGlassView>
            </ScalePressable>
          </View>
        </View>

        <View
          style={[
            styles.iosBodyCard,
            {
              backgroundColor: isDark ? 'rgba(255,255,255,0.10)' : 'rgba(15,23,42,0.06)',
            },
          ]}
        >
          <Text style={[styles.iosBodyText, { color: palette.label }]} selectable>
            {announcement}
          </Text>
        </View>
      </IosLiquidSheet>
    );
  }

  return (
    <>
      <Pressable style={[StyleSheet.absoluteFillObject, { zIndex: 28 }]} onPress={onClose} />
      <View
        nativeID="yaya.pip.overlay"
        collapsable={false}
        style={[
          styles.androidPanel,
          { top: topOffset, left: leftOffset, right: rightOffset },
        ]}
      >
        <View style={styles.androidHeader}>
          <View style={styles.androidTitleRow}>
            <MaterialCommunityIcons
              name="bullhorn"
              size={14}
              color="#FFFFFF"
              style={styles.androidTitleIcon}
            />
            <Text style={styles.androidTitle} numberOfLines={1}>
              {t('公告')}
            </Text>
          </View>
          <View style={styles.androidBtns}>
            {onRefresh ? (
              <TouchableOpacity onPress={onRefresh} style={styles.androidSmallBtn}>
                <Text style={styles.androidSmallBtnText}>{t('刷新')}</Text>
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity onPress={onClose} style={styles.androidSmallBtn}>
              <Text style={styles.androidSmallBtnText}>{t('收起')}</Text>
            </TouchableOpacity>
          </View>
        </View>
        <ScrollView style={styles.androidBody}>
          <Text style={styles.androidBodyText}>{announcement}</Text>
        </ScrollView>
      </View>
    </>
  );
});

const styles = StyleSheet.create({
  iosHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 14,
  },
  iosTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    minWidth: 0,
  },
  iosTitle: {
    color: '#FFFFFF',
    fontSize: 21,
    fontFamily: fontFamily.system,
    fontWeight: '800',
  },
  iosHeaderBtns: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 0,
  },
  iosRefreshPill: {
    height: 36,
    paddingHorizontal: 12,
    borderRadius: 18,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    overflow: 'visible',
  },
  iosRefreshText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontFamily: fontFamily.system,
    fontWeight: '700',
  },
  iosCloseBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  iosBodyCard: {
    borderRadius: 18,
    borderCurve: 'continuous',
    paddingHorizontal: 16,
    paddingVertical: 14,
    backgroundColor: 'rgba(255,255,255,0.09)',
  },
  iosBodyText: {
    color: 'rgba(255,255,255,0.94)',
    fontSize: 15,
    fontFamily: fontFamily.system,
    lineHeight: 23,
  },
  androidPanel: {
    position: 'absolute',
    zIndex: 29,
    borderRadius: 14,
    borderCurve: 'continuous',
    backgroundColor: 'rgba(18,20,28,0.92)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.16)',
    overflow: 'hidden',
  },
  androidHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255,255,255,0.12)',
  },
  androidTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    minWidth: 0,
  },
  androidTitleIcon: { marginRight: 5 },
  androidTitle: {
    color: '#FFFFFF',
    fontSize: 13,
    fontFamily: fontFamily.system,
    fontWeight: '800',
  },
  androidBtns: { flexDirection: 'row', gap: 8, flexShrink: 0 },
  androidSmallBtn: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  androidSmallBtnText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontFamily: fontFamily.system,
    fontWeight: '700',
  },
  androidBody: { paddingHorizontal: 12, paddingVertical: 8, maxHeight: 200 },
  androidBodyText: { color: '#f2f2f2', fontSize: 12, lineHeight: 19 },
});
