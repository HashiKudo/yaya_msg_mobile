import React, { useContext } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text } from 'react-native';
import MaterialCommunityIcons from 'react-native-vector-icons/MaterialCommunityIcons';
import { useI18n } from '../i18n';
import { usePalette } from '../theme';
import { fontFamily, typography } from '../theme/typography';
import { VerticalBarActionContext } from './DockPortal';
import { ScalePressable } from './Motion';

export interface HeaderActionProps {
  label: string;
  onPress?: () => void;
  disabled?: boolean;
  loading?: boolean;
  icon?: string;
  active?: boolean;
}

export function HeaderAction({ label, onPress, disabled, loading, icon, active }: HeaderActionProps) {
  const palette = usePalette();
  const { t } = useI18n();
  const verticalBarAction = useContext(VerticalBarActionContext);
  const inVerticalBar = verticalBarAction !== null;
  const btnSize = verticalBarAction?.size ?? 36;
  const inactive = disabled || loading;

  const resolvedIcon =
    icon ||
    (label === t('刷新') || label === t('刷新状态')
      ? 'refresh'
      : label === t('清理')
        ? 'trash-can-outline'
        : label === t('发送翻牌')
          ? 'send-outline'
          : undefined);

  if (resolvedIcon) {
    if (Platform.OS === 'ios') {
      return (
        <Pressable
          onPress={inactive ? undefined : onPress}
          disabled={Boolean(disabled)}
          hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
          style={[
            styles.iconBtn,
            inVerticalBar ? { width: btnSize, height: btnSize, borderRadius: btnSize / 2 } : null,
            {
              backgroundColor: 'transparent',
              opacity: inactive && !loading ? 0.4 : 1,
            },
          ]}
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityState={{ disabled: inactive, busy: !!loading }}
        >
          {loading ? (
            <ActivityIndicator size="small" color={palette.tint} />
          ) : (
            <MaterialCommunityIcons
              name={resolvedIcon}
              size={inVerticalBar ? (verticalBarAction?.iconSize ?? 24) : 19}
              color={active || resolvedIcon === 'send-outline' ? palette.tint : palette.label}
            />
          )}
        </Pressable>
      );
    }
    return (
      <ScalePressable
        onPress={onPress}
        disabled={inactive}
        pressedScale={0.9}
        hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
        style={[
          styles.iconBtn,
          {
            backgroundColor:
              palette.name === 'light' ? 'rgba(255,255,255,0.88)' : 'rgba(255,255,255,0.12)',
            borderColor: palette.hairline,
            borderWidth: StyleSheet.hairlineWidth,
            opacity: inactive && !loading ? 0.4 : 1,
          },
        ]}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled: inactive, busy: !!loading }}
      >
        {loading ? (
          <ActivityIndicator size="small" color={palette.tint} />
        ) : (
          <MaterialCommunityIcons
            name={resolvedIcon}
            size={20}
            color={active || resolvedIcon === 'send-outline' ? palette.tint : palette.label}
          />
        )}
      </ScalePressable>
    );
  }

  return (
    <ScalePressable
      onPress={onPress}
      disabled={inactive}
      pressedScale={0.92}
      hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
      style={[
        styles.pillBtn,
        {
          backgroundColor:
            Platform.OS === 'ios'
              ? 'transparent'
              : palette.name === 'light'
                ? 'rgba(255,255,255,0.88)'
                : 'rgba(255,255,255,0.12)',
          ...(Platform.OS === 'ios'
            ? null
            : {
                borderColor: palette.hairline,
                borderWidth: StyleSheet.hairlineWidth,
              }),
          opacity: inactive && !loading ? 0.45 : 1,
        },
      ]}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: inactive, busy: !!loading }}
    >
      {loading ? (
        <ActivityIndicator size="small" color={palette.tint} />
      ) : (
        <Text
          style={[
            typography.footnote,
            {
              color: palette.tint,
              fontWeight: '700',
              fontFamily: fontFamily.system,
              includeFontPadding: false,
            },
          ]}
        >
          {label}
        </Text>
      )}
    </ScalePressable>
  );
}

const styles = StyleSheet.create({
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillBtn: {
    minWidth: 48,
    height: 38,
    paddingHorizontal: 14,
    borderRadius: 19,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
