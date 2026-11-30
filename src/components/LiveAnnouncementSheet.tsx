import React, { useCallback, useState } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import MaterialCommunityIcons from 'react-native-vector-icons/MaterialCommunityIcons';
import { LiquidGlassView } from 'react-native-liquid-glassmorphism';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NativeSheetDetent } from '../native/NativeSheetDetent';
import { fontFamily } from '../theme';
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
  const insets = useSafeAreaInsets();
  const [sheetHeight, setSheetHeight] = useState(260);

  const handleLayout = useCallback((e: LayoutChangeEvent) => {
    const h = Math.ceil(e.nativeEvent.layout.height);
    if (h >= 180) {
      setSheetHeight((prev) => (Math.abs(prev - h) > 3 ? Math.min(480, h) : prev));
    }
  }, []);

  if (!visible || !announcement) return null;

  if (Platform.OS === 'ios') {
    return (
      <Modal
        visible
        transparent={false}
        presentationStyle="formSheet"
        allowSwipeDismissal
        animationType="slide"
        supportedOrientations={['portrait', 'landscape', 'landscape-left', 'landscape-right']}
        onRequestClose={onClose}
      >
        <View style={styles.iosRoot}>
          <NativeSheetDetent detentHeight={sheetHeight} theme="dark" grabberVisible />
          <ScrollView
            bounces={false}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.iosScroll}
          >
            <View
              onLayout={handleLayout}
              style={[styles.iosInner, { paddingBottom: Math.max(24, insets.bottom + 14) }]}
            >
              <View style={styles.iosHeader}>
                <View style={styles.iosTitleRow}>
                  <MaterialCommunityIcons name="bullhorn" size={18} color="#FFFFFF" />
                  <Text style={styles.iosTitle} numberOfLines={1}>
                    {t('公告')}
                  </Text>
                </View>
                <View style={styles.iosHeaderBtns}>
                  {onRefresh ? (
                    <Pressable
                      onPress={onRefresh}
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
                        <MaterialCommunityIcons name="refresh" size={15} color="#FFFFFF" />
                        <Text style={styles.iosRefreshText}>{t('刷新')}</Text>
                      </LiquidGlassView>
                    </Pressable>
                  ) : null}
                  <Pressable
                    onPress={onClose}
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
                      <MaterialCommunityIcons name="close" size={18} color="#FFFFFF" />
                    </LiquidGlassView>
                  </Pressable>
                </View>
              </View>

              <View style={styles.iosBodyCard}>
                <Text style={styles.iosBodyText} selectable>
                  {announcement}
                </Text>
              </View>
            </View>
          </ScrollView>
        </View>
      </Modal>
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
  iosRoot: { flex: 1, backgroundColor: 'transparent' },
  iosScroll: { flexGrow: 1 },
  iosInner: { paddingHorizontal: 20, paddingTop: 22 },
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
    fontSize: 18,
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
