import React from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import MaterialCommunityIcons from 'react-native-vector-icons/MaterialCommunityIcons';
import { FadeInView, ScalePressable } from '../../components/Motion';
import { SectionTitle } from '../../components/SectionTitle';
import { GlassSurface } from '../../components/GlassSurface';
import { usePalette, fontFamily, radii } from '../../theme';
import { useI18n } from '../../i18n';
import { styles } from './styles';
import type { NavItem } from './types';

export interface QuickModuleProps {
  quick: NavItem[];
  quickCellW: number;
  columns?: number;
  compact?: boolean;
  pmUnread: number;
  showPmBadge: boolean;
  onPressItem: (item: NavItem) => void;
}

export default React.memo(function QuickModule({
  quick,
  quickCellW,
  columns = 4,
  compact = false,
  pmUnread,
  showPmBadge,
  onPressItem,
}: QuickModuleProps) {
  const { t } = useI18n();
  const palette = usePalette();
  const isTwoCol = columns <= 2;

  return (
    <View style={[styles.sectionOuter, compact && styles.sectionOuterCompact]}>
      <SectionTitle icon="view-grid-outline" title={t('快捷入口')} compact={compact} />
      <View style={[styles.quickRow, isTwoCol && styles.quickRowWrap]}>
        {quick.map((item) => {
          const badgeNode =
            item.route === 'PrivateMessagesScreen' && pmUnread > 0 && showPmBadge ? (
              <View
                style={{
                  position: 'absolute',
                  top: -4,
                  right: -4,
                  minWidth: 18,
                  height: 18,
                  borderRadius: 9,
                  borderCurve: 'continuous',
                  backgroundColor: palette.danger,
                  alignItems: 'center',
                  justifyContent: 'center',
                  paddingHorizontal: 5,
                }}
              >
                <Text
                  style={{
                    color: palette.onTint,
                    fontSize: 11,
                    fontFamily: fontFamily.system,
                    fontWeight: '800',
                  }}
                >
                  {pmUnread > 99 ? '99+' : String(pmUnread)}
                </Text>
              </View>
            ) : null;
          if (Platform.OS === 'ios') {
            return (
              <View key={item.title} style={[styles.quickCell, { width: quickCellW }]}>
                <Pressable
                  onPress={() => onPressItem(item)}
                  accessibilityRole="button"
                  accessibilityLabel={item.title}
                  style={({ pressed }) => [styles.quickCellInner, pressed && { opacity: 0.78 }]}
                >
                  <View
                    style={[
                      isTwoCol ? styles.iosLiquidChipWide : styles.iosLiquidChip,
                      {
                        backgroundColor: palette.surface,
                        borderColor: palette.hairline,
                        borderWidth: StyleSheet.hairlineWidth,
                        borderRadius: radii.lg,
                        borderCurve: 'continuous',
                      },
                    ]}
                  >
                    <View style={[styles.chipIcon, { backgroundColor: palette.tintSoft }]}>
                      <MaterialCommunityIcons
                        name={item.icon}
                        color={palette.tint}
                        size={isTwoCol ? 18 : 17}
                      />
                    </View>
                    <Text
                      style={[
                        styles.chipText,
                        isTwoCol && styles.chipTextWide,
                        { color: palette.label },
                      ]}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={isTwoCol ? 0.88 : 0.78}
                    >
                      {item.title}
                    </Text>
                  </View>
                  {badgeNode}
                </Pressable>
              </View>
            );
          }
          const cellBody = (
            <ScalePressable
              onPress={() => onPressItem(item)}
              pressedScale={0.94}
              accessibilityRole="button"
              accessibilityLabel={item.title}
              style={styles.quickCellInner}
            >
              <GlassSurface
                radius={18}
                role="card"
                frostedOnly
                style={[
                  styles.quickTile,
                  {
                    backgroundColor: 'transparent',
                    borderColor: palette.innerStroke,
                  },
                ]}
              >
                <View style={[styles.quickTileIcon, { backgroundColor: palette.tintSoft }]}>
                  <MaterialCommunityIcons name={item.icon} color={palette.tint} size={19} />
                </View>
                <Text
                  style={[styles.quickTileText, { color: palette.label }]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.85}
                >
                  {item.title}
                </Text>
              </GlassSurface>
              {badgeNode}
            </ScalePressable>
          );
          return (
            <FadeInView
              key={item.title}
              delay={0}
              duration={160}
              distance={8}
              style={[styles.quickCell, { width: quickCellW }]}
            >
              {cellBody}
            </FadeInView>
          );
        })}
      </View>
    </View>
  );
});
