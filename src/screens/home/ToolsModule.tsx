import React from 'react';
import { Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { LiquidGlassView } from 'react-native-liquid-glassmorphism';
import MaterialCommunityIcons from 'react-native-vector-icons/MaterialCommunityIcons';
import { FadeInView, ScalePressable } from '../../components/Motion';
import { SectionTitle } from '../../components/SectionTitle';
import { GlassSurface } from '../../components/GlassSurface';
import { radii, spacing, usePalette } from '../../theme';
import { useI18n } from '../../i18n';
import { styles } from './styles';
import type { NavItem } from './types';

export interface ToolsModuleProps {
  toolChips: NavItem[];
  quickCellW: number;
  stageInsets?: { left: number; right: number };
  onPressItem: (item: NavItem) => void;
}

export default React.memo(function ToolsModule({
  toolChips,
  quickCellW,
  stageInsets,
  onPressItem,
}: ToolsModuleProps) {
  const { t } = useI18n();
  const palette = usePalette();
  const insetLeft = stageInsets?.left ?? 0;
  const insetRight = stageInsets?.right ?? 0;

  return (
    <View style={{ marginBottom: 12 }}>
      <View style={{ paddingLeft: spacing.md + insetLeft, paddingRight: spacing.md + insetRight }}>
        <SectionTitle icon="tools" title={t('工具')} />
      </View>
      {(() => {
        const toolsScroll = (
          <View style={{ position: 'relative', overflow: 'visible' }}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={Platform.OS === 'ios' ? { marginVertical: -10, overflow: 'visible' } : undefined}
              contentContainerStyle={[
                styles.toolChipsContent,
                Platform.OS === 'ios' ? { paddingVertical: 10 } : null,
                {
                  paddingLeft: spacing.md + insetLeft,
                  paddingRight: spacing.md + insetRight,
                },
              ]}
            >
              {toolChips.map((item) =>
                Platform.OS === 'ios' ? (
                  <Pressable
                    key={item.title}
                    onPress={() => onPressItem(item)}
                    accessibilityRole="button"
                    accessibilityLabel={item.title}
                    style={{ minWidth: quickCellW }}
                  >
                    <LiquidGlassView
                      variant="regular"
                      interactive
                      borderRadius={radii.lg}
                      style={[styles.iosLiquidChip, { minWidth: quickCellW }]}
                    >
                      <View style={[styles.chipIcon, { backgroundColor: palette.tintSoft }]}>
                        <MaterialCommunityIcons name={item.icon} color={palette.tint} size={17} />
                      </View>
                      <Text style={[styles.chipText, { color: palette.label }]} numberOfLines={1}>
                        {item.title}
                      </Text>
                    </LiquidGlassView>
                  </Pressable>
                ) : (
                  <ScalePressable
                    key={item.title}
                    onPress={() => onPressItem(item)}
                    pressedScale={0.94}
                    accessibilityRole="button"
                    accessibilityLabel={item.title}
                    style={{ minWidth: quickCellW }}
                  >
                    <GlassSurface
                      radius={radii.lg}
                      role="card"
                      frostedOnly
                      style={[
                        styles.chip,
                        {
                          minWidth: quickCellW,
                          backgroundColor: 'transparent',
                          borderColor: palette.innerStroke,
                        },
                      ]}
                    >
                      <View style={[styles.chipIcon, { backgroundColor: palette.tintSoft }]}>
                        <MaterialCommunityIcons name={item.icon} color={palette.tint} size={16} />
                      </View>
                      <Text style={[styles.chipText, { color: palette.label }]} numberOfLines={1}>
                        {item.title}
                      </Text>
                    </GlassSurface>
                  </ScalePressable>
                ),
              )}
            </ScrollView>
          </View>
        );
        return Platform.OS === 'ios' ? toolsScroll : <FadeInView delay={0} duration={320}>{toolsScroll}</FadeInView>;
      })()}
    </View>
  );
});
