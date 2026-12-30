import React from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import MaterialCommunityIcons from 'react-native-vector-icons/MaterialCommunityIcons';
import { FadeInView, ScalePressable } from '../../components/Motion';
import { SectionTitle } from '../../components/SectionTitle';
import { GlassSurface } from '../../components/GlassSurface';
import { usePalette, radii } from '../../theme';
import { useI18n } from '../../i18n';
import { styles } from './styles';
import type { NavItem } from './types';

export interface QuickModuleProps {
  quick: NavItem[];
  quickCellW: number;
  columns?: number;
  compact?: boolean;
  onPressItem: (item: NavItem) => void;
}

const ICON_WRAP_STYLE = { position: 'relative' as const };
const BADGE_PILL_STYLE = {
  position: 'absolute' as const,
  top: -5,
  right: -8,
  minWidth: 16,
  height: 16,
  paddingHorizontal: 4,
  borderRadius: 8,
  alignItems: 'center' as const,
  justifyContent: 'center' as const,
};
const BADGE_DOT_STYLE = {
  position: 'absolute' as const,
  top: -2,
  right: -2,
  width: 8,
  height: 8,
  borderRadius: 4,
  borderWidth: 1.5,
};
const BADGE_TEXT_STYLE = {
  fontSize: 10,
  fontWeight: '700' as const,
  lineHeight: 12,
  color: '#FFFFFF',
  includeFontPadding: false,
};

export default React.memo(function QuickModule({
  quick,
  quickCellW,
  columns = 4,
  compact = false,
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
          const badgeCount =
            typeof item.badge === 'number' && Number.isFinite(item.badge) && item.badge > 0
              ? Math.floor(item.badge)
              : 0;
          const badgeText = badgeCount > 99 ? '99+' : badgeCount > 0 ? String(badgeCount) : '';
          const showDot = !badgeText && item.badge === true;

          if (Platform.OS === 'ios') {
            return (
              <View key={item.title} style={[styles.quickCell, { width: quickCellW }]}>
                <Pressable
                  onPress={() => onPressItem(item)}
                  accessibilityRole="button"
                  accessibilityLabel={item.title}
                  style={({ pressed }) => [
                    styles.quickCellInner,
                    pressed && { transform: [{ scale: 0.97 }] },
                  ]}
                >
                  <GlassSurface
                    radius={radii.lg}
                    role="card"
                    frostedOnly
                    style={isTwoCol ? styles.iosLiquidChipWide : styles.iosLiquidChip}
                  >
                    <View style={ICON_WRAP_STYLE}>
                      <View style={[styles.chipIcon, { backgroundColor: palette.tintSoft }]}>
                        <MaterialCommunityIcons
                          name={item.icon}
                          color={palette.tint}
                          size={isTwoCol ? 18 : 17}
                        />
                      </View>
                      {badgeText ? (
                        <View
                          pointerEvents="none"
                          style={[BADGE_PILL_STYLE, { backgroundColor: palette.danger }]}
                        >
                          <Text allowFontScaling={false} style={BADGE_TEXT_STYLE} numberOfLines={1}>
                            {badgeText}
                          </Text>
                        </View>
                      ) : showDot ? (
                        <View
                          pointerEvents="none"
                          style={[
                            BADGE_DOT_STYLE,
                            {
                              backgroundColor: palette.danger,
                              borderColor: palette.surfaceElevated,
                            },
                          ]}
                        />
                      ) : null}
                    </View>
                    <Text
                      style={[
                        styles.chipText,
                        isTwoCol && styles.chipTextWide,
                        { color: palette.label },
                      ]}
                      numberOfLines={1}
                      ellipsizeMode="tail"
                      maxFontSizeMultiplier={1.15}
                      adjustsFontSizeToFit
                      minimumFontScale={isTwoCol ? 0.88 : 0.78}
                    >
                      {item.title}
                    </Text>
                  </GlassSurface>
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
                <View style={ICON_WRAP_STYLE}>
                  <View style={[styles.quickTileIcon, { backgroundColor: palette.tintSoft }]}>
                    <MaterialCommunityIcons name={item.icon} color={palette.tint} size={19} />
                  </View>
                  {badgeText ? (
                    <View
                      pointerEvents="none"
                      style={[BADGE_PILL_STYLE, { backgroundColor: palette.danger }]}
                    >
                      <Text allowFontScaling={false} style={BADGE_TEXT_STYLE} numberOfLines={1}>
                        {badgeText}
                      </Text>
                    </View>
                  ) : showDot ? (
                    <View
                      pointerEvents="none"
                      style={[
                        BADGE_DOT_STYLE,
                        {
                          backgroundColor: palette.danger,
                          borderColor: palette.surfaceElevated,
                        },
                      ]}
                    />
                  ) : null}
                </View>
                <Text
                  style={[styles.quickTileText, { color: palette.label }]}
                  numberOfLines={1}
                  ellipsizeMode="tail"
                  maxFontSizeMultiplier={1.15}
                >
                  {item.title}
                </Text>
              </GlassSurface>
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
