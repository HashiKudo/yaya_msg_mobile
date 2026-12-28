import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  LayoutAnimation,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  UIManager,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import MaterialCommunityIcons from 'react-native-vector-icons/MaterialCommunityIcons';
import { FadeInView, ScalePressable } from '../../components/Motion';
import { SectionTitle } from '../../components/SectionTitle';
import { GlassSurface } from '../../components/GlassSurface';
import { useAccessibilityPrefs } from '../../hooks/useAccessibilityPrefs';
import { radii, spacing, usePalette } from '../../theme';
import { useI18n } from '../../i18n';
import { styles } from './styles';
import type { NavItem } from './types';

const TOOLS_EXPANDED_KEY = 'yaya_home_tools_expanded_v1';
const DEFAULT_COLUMNS = 4;

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

export interface ToolsModuleProps {
  toolChips: NavItem[];
  quickCellW: number;
  columns?: number;
  compact?: boolean;
  stageInsets?: { left: number; right: number };
  onPressItem: (item: NavItem) => void;
}

export default React.memo(function ToolsModule({
  toolChips,
  quickCellW,
  columns = DEFAULT_COLUMNS,
  compact = false,
  stageInsets,
  onPressItem,
}: ToolsModuleProps) {
  const { t } = useI18n();
  const palette = usePalette();
  const insetLeft = stageInsets?.left ?? 0;
  const insetRight = stageInsets?.right ?? 0;
  const { reduceMotion } = useAccessibilityPrefs();
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    let alive = true;
    void AsyncStorage.getItem(TOOLS_EXPANDED_KEY)
      .then((val) => {
        if (alive && val === '1') setExpanded(true);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const colCount = Math.max(1, columns);
  const canToggle = toolChips.length > colCount;
  const toggleExpanded = useCallback(() => {
    if (!reduceMotion) {
      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    }
    setExpanded((prev) => {
      const next = !prev;
      void AsyncStorage.setItem(TOOLS_EXPANDED_KEY, next ? '1' : '0').catch(() => {});
      return next;
    });
  }, [reduceMotion]);

  const rows = useMemo(() => {
    const visible = expanded || !canToggle ? toolChips : toolChips.slice(0, colCount);
    const out: NavItem[][] = [];
    for (let i = 0; i < visible.length; i += colCount) {
      out.push(visible.slice(i, i + colCount));
    }
    return out;
  }, [canToggle, colCount, expanded, toolChips]);

  const gridBody = (
    <View style={styles.toolGrid}>
      {rows.map((row, rowIdx) => (
        <View key={rowIdx} style={styles.toolRow}>
          {row.map((item) =>
            Platform.OS === 'ios' ? (
              <Pressable
                key={item.title}
                onPress={() => onPressItem(item)}
                accessibilityRole="button"
                accessibilityLabel={item.title}
                style={({ pressed }) => ({ width: quickCellW, opacity: pressed ? 0.78 : 1 })}
              >
                <View
                  style={[
                    compact ? styles.iosLiquidChipToolCompact : styles.iosLiquidChip,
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
                    <MaterialCommunityIcons name={item.icon} color={palette.tint} size={17} />
                  </View>
                  <Text
                    style={[styles.chipText, { color: palette.label }]}
                    numberOfLines={1}
                    ellipsizeMode="tail"
                    maxFontSizeMultiplier={1.15}
                    adjustsFontSizeToFit
                    minimumFontScale={compact ? 0.85 : 0.75}
                  >
                    {item.title}
                  </Text>
                </View>
              </Pressable>
            ) : (
              <ScalePressable
                key={item.title}
                onPress={() => onPressItem(item)}
                pressedScale={0.94}
                accessibilityRole="button"
                accessibilityLabel={item.title}
                style={{ width: quickCellW }}
              >
                <GlassSurface
                  radius={18}
                  role="card"
                  frostedOnly
                  style={[
                    styles.toolTile,
                    {
                      width: quickCellW,
                      backgroundColor: 'transparent',
                      borderColor: palette.innerStroke,
                    },
                  ]}
                >
                  <View style={[styles.toolTileIcon, { backgroundColor: palette.tintSoft }]}>
                    <MaterialCommunityIcons name={item.icon} color={palette.tint} size={19} />
                  </View>
                  <Text
                    style={[styles.toolTileText, { color: palette.label }]}
                    numberOfLines={1}
                    ellipsizeMode="tail"
                    maxFontSizeMultiplier={1.15}
                  >
                    {item.title}
                  </Text>
                </GlassSurface>
              </ScalePressable>
            ),
          )}
        </View>
      ))}
    </View>
  );

  return (
    <View
      style={[
        styles.sectionOuter,
        compact && styles.sectionOuterCompact,
        insetLeft > 0 || insetRight > 0
          ? {
              paddingLeft: spacing.md + insetLeft,
              paddingRight: spacing.md + insetRight,
            }
          : null,
      ]}
    >
      <SectionTitle
        icon="tools"
        title={t('工具')}
        compact={compact}
        actionLabel={canToggle ? (expanded ? t('收起') : t('全部')) : undefined}
        actionIcon={expanded ? 'chevron-up' : 'chevron-down'}
        onAction={canToggle ? toggleExpanded : undefined}
      />
      {Platform.OS === 'ios' ? (
        gridBody
      ) : (
        <FadeInView delay={0} duration={260}>
          {gridBody}
        </FadeInView>
      )}
    </View>
  );
});
