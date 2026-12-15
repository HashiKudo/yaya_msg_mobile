import React from 'react';
import {
  ActivityIndicator,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { LiquidGlassView } from 'react-native-liquid-glassmorphism';
import MaterialCommunityIcons from 'react-native-vector-icons/MaterialCommunityIcons';
import { useI18n } from '../i18n';
import { fontFamily, radii, radiiAlias, usePalette } from '../theme';
import type { RoomGateInfo } from '../utils/roomGate';
import { ScalePressable } from './Motion';

export interface RoomGateCardProps {
  gate: Exclude<RoomGateInfo, { kind: 'open' }>;
  answer: string;
  onChangeAnswer: (value: string) => void;
  submitting: boolean;
  error: string;
  onSubmitAnswer: () => void;
  onRetry: () => void;
  onBackToBig?: () => void;
  bottomPadding?: number;
  paddingLeft?: number;
  paddingRight?: number;
  scrollable?: boolean;
}

function gateIconName(
  kind: Exclude<RoomGateInfo, { kind: 'open' }>['kind'],
):
  'key-variant' | 'gift-outline' | 'shield-lock-outline' | 'alert-circle-outline' | 'lock-outline' {
  if (kind === 'question') return 'key-variant';
  if (kind === 'gift') return 'gift-outline';
  if (kind === 'guard') return 'shield-lock-outline';
  if (kind === 'missing') return 'alert-circle-outline';
  return 'lock-outline';
}

export function RoomGateCard({
  gate,
  answer,
  onChangeAnswer,
  submitting,
  error,
  onSubmitAnswer,
  onRetry,
  onBackToBig,
  bottomPadding = 24,
  paddingLeft,
  paddingRight,
  scrollable = true,
}: RoomGateCardProps) {
  const palette = usePalette();
  const { t } = useI18n();
  const isIos = Platform.OS === 'ios';

  const titleText =
    gate.kind === 'question'
      ? t('小房间暗号验证')
      : gate.kind === 'gift' || gate.kind === 'guard'
        ? t('暂未满足小房间进入条件')
        : gate.kind === 'missing'
          ? t('小房间已失效或不存在')
          : t('暂无权限访问该小房间');

  if (!scrollable) {
    const compactContent =
      gate.kind === 'question' ? (
        <>
          <View style={styles.compactHeaderRow}>
            <Text
              style={[styles.compactQuestion, { color: palette.label }]}
              numberOfLines={2}
              ellipsizeMode="tail"
            >
              {gate.question || gate.rawMessage}
            </Text>
            {isIos ? (
              <LiquidGlassView
                variant="regular"
                interactive={false}
                borderRadius={12}
                tintColor={palette.tintSoft}
                style={styles.compactBadgeIos}
              >
                <MaterialCommunityIcons name="key-variant" size={12} color={palette.tint} />
                <Text style={[styles.compactBadgeText, { color: palette.tint }]}>{t('暗号')}</Text>
              </LiquidGlassView>
            ) : (
              <View style={[styles.compactBadge, { backgroundColor: palette.tintSoft }]}>
                <MaterialCommunityIcons name="key-variant" size={11} color={palette.tint} />
                <Text style={[styles.compactBadgeText, { color: palette.tint }]}>{t('暗号')}</Text>
              </View>
            )}
          </View>
          <View style={styles.compactInputRow}>
            {isIos ? (
              <LiquidGlassView
                variant="regular"
                interactive={false}
                borderRadius={21}
                style={[
                  styles.compactInputGlass,
                  error ? { borderWidth: 1, borderColor: palette.danger } : null,
                ]}
              >
                <TextInput
                  style={[styles.compactInputIos, { color: palette.label }]}
                  placeholder={t('请输入暗号答案')}
                  placeholderTextColor={palette.labelSecondary}
                  value={answer}
                  onChangeText={onChangeAnswer}
                  editable={!submitting}
                  returnKeyType="done"
                  onSubmitEditing={onSubmitAnswer}
                />
              </LiquidGlassView>
            ) : (
              <TextInput
                style={[
                  styles.compactInput,
                  {
                    backgroundColor: palette.surface,
                    borderColor: error ? palette.danger : palette.innerStroke,
                    color: palette.label,
                  },
                ]}
                placeholder={t('请输入暗号答案')}
                placeholderTextColor={palette.labelTertiary}
                value={answer}
                onChangeText={onChangeAnswer}
                editable={!submitting}
                returnKeyType="done"
                onSubmitEditing={onSubmitAnswer}
              />
            )}
            {isIos ? (
              <LiquidGlassView
                variant="regular"
                interactive
                borderRadius={21}
                tintColor={palette.tint}
                style={[styles.compactVerifyGlass, { opacity: submitting ? 0.7 : 1 }]}
              >
                <ScalePressable
                  pressedScale={0.96}
                  disabled={submitting}
                  onPress={onSubmitAnswer}
                  style={styles.compactVerifyGlassTap}
                >
                  {submitting ? <ActivityIndicator size="small" color={palette.onTint} /> : null}
                  <Text style={[styles.compactVerifyText, { color: palette.onTint }]}>
                    {t('验证')}
                  </Text>
                </ScalePressable>
              </LiquidGlassView>
            ) : (
              <ScalePressable
                pressedScale={0.96}
                disabled={submitting}
                onPress={onSubmitAnswer}
                style={[
                  styles.compactVerifyBtn,
                  {
                    backgroundColor: palette.tint,
                    opacity: submitting ? 0.7 : 1,
                  },
                ]}
              >
                {submitting ? <ActivityIndicator size="small" color={palette.onTint} /> : null}
                <Text style={[styles.compactVerifyText, { color: palette.onTint }]}>
                  {t('验证')}
                </Text>
              </ScalePressable>
            )}
          </View>
          {error ? (
            <Text style={[styles.compactError, { color: palette.danger }]}>{error}</Text>
          ) : null}
        </>
      ) : (
        <View style={styles.compactStatusRow}>
          <MaterialCommunityIcons
            name={gateIconName(gate.kind)}
            size={18}
            color={palette.tint}
          />
          <View style={styles.compactStatusCopy}>
            <Text
              style={[styles.compactStatusTitle, { color: palette.label }]}
              numberOfLines={1}
            >
              {titleText}
            </Text>
            {gate.message ? (
              <Text
                style={[styles.compactStatusDesc, { color: palette.labelSecondary }]}
                numberOfLines={2}
              >
                {gate.message}
              </Text>
            ) : null}
          </View>
          {isIos ? (
            <LiquidGlassView
              variant="regular"
              interactive
              borderRadius={16}
              tintColor={palette.tint}
              style={styles.compactRetryGlass}
            >
              <ScalePressable
                pressedScale={0.96}
                onPress={onRetry}
                style={styles.compactRetryGlassTap}
              >
                <Text style={[styles.compactRetryText, { color: palette.onTint }]}>
                  {t('重试')}
                </Text>
              </ScalePressable>
            </LiquidGlassView>
          ) : (
            <ScalePressable
              pressedScale={0.96}
              onPress={onRetry}
              style={[styles.compactRetryBtn, { backgroundColor: palette.tint }]}
            >
              <Text style={[styles.compactRetryText, { color: palette.onTint }]}>{t('重试')}</Text>
            </ScalePressable>
          )}
        </View>
      );

    return (
      <View
        style={[
          styles.compactWrap,
          {
            paddingBottom: bottomPadding,
            paddingLeft: paddingLeft ?? 12,
            paddingRight: paddingRight ?? 12,
          },
        ]}
      >
        {isIos ? (
          <LiquidGlassView
            variant="regular"
            interactive={false}
            borderRadius={22}
            style={styles.compactCardIos}
          >
            {compactContent}
          </LiquidGlassView>
        ) : (
          <View
            style={[
              styles.compactCard,
              {
                backgroundColor: palette.surfaceGlassStrong,
                borderColor: palette.hairline,
              },
            ]}
          >
            {compactContent}
          </View>
        )}
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={[styles.wrap, { paddingBottom: bottomPadding }]}
      keyboardShouldPersistTaps="handled"
    >
      <View
        style={[
          styles.card,
          {
            backgroundColor: palette.surfaceGlassStrong,
            borderColor: palette.hairline,
          },
        ]}
      >
        <View style={[styles.iconWrap, { backgroundColor: palette.tintSoft }]}>
          <MaterialCommunityIcons name={gateIconName(gate.kind)} size={24} color={palette.tint} />
        </View>

        <Text style={[styles.title, { color: palette.label }]}>{titleText}</Text>

        {gate.kind === 'question' ? (
          <>
            <View
              style={[
                styles.questionBox,
                {
                  backgroundColor: palette.fill2,
                  borderColor: palette.hairline,
                },
              ]}
            >
              <Text style={[styles.questionLabel, { color: palette.labelSecondary }]}>
                {t('验证问题')}
              </Text>
              <Text style={[styles.questionText, { color: palette.label }]}>
                {gate.question || gate.rawMessage}
              </Text>
            </View>
            <TextInput
              style={[
                styles.input,
                {
                  backgroundColor: palette.surface,
                  borderColor: error ? palette.danger : palette.innerStroke,
                  color: palette.label,
                },
              ]}
              placeholder={t('请输入暗号答案')}
              placeholderTextColor={palette.labelTertiary}
              value={answer}
              onChangeText={onChangeAnswer}
              editable={!submitting}
              returnKeyType="done"
              onSubmitEditing={onSubmitAnswer}
            />
            {error ? (
              <Text style={[styles.errorText, { color: palette.danger }]}>{error}</Text>
            ) : null}
            <View style={styles.actions}>
              <ScalePressable
                pressedScale={0.96}
                disabled={submitting}
                onPress={onSubmitAnswer}
                style={[
                  styles.primaryBtn,
                  {
                    backgroundColor: palette.tint,
                    opacity: submitting ? 0.7 : 1,
                  },
                ]}
              >
                {submitting ? <ActivityIndicator size="small" color={palette.onTint} /> : null}
                <Text style={[styles.primaryBtnText, { color: palette.onTint }]}>
                  {t('验证并进入')}
                </Text>
              </ScalePressable>
              {onBackToBig ? (
                <ScalePressable
                  pressedScale={0.96}
                  disabled={submitting}
                  onPress={onBackToBig}
                  style={[
                    styles.secondaryBtn,
                    {
                      backgroundColor: palette.surface,
                      borderColor: palette.innerStroke,
                    },
                  ]}
                >
                  <Text style={[styles.secondaryBtnText, { color: palette.label }]}>
                    {t('返回大房间')}
                  </Text>
                </ScalePressable>
              ) : null}
            </View>
          </>
        ) : (
          <>
            <Text style={[styles.desc, { color: palette.labelSecondary }]}>{gate.message}</Text>
            <View style={styles.actions}>
              <ScalePressable
                pressedScale={0.96}
                onPress={onRetry}
                style={[styles.primaryBtn, { backgroundColor: palette.tint }]}
              >
                <Text style={[styles.primaryBtnText, { color: palette.onTint }]}>
                  {t('重新检查权限')}
                </Text>
              </ScalePressable>
              {onBackToBig ? (
                <ScalePressable
                  pressedScale={0.96}
                  onPress={onBackToBig}
                  style={[
                    styles.secondaryBtn,
                    {
                      backgroundColor: palette.surface,
                      borderColor: palette.innerStroke,
                    },
                  ]}
                >
                  <Text style={[styles.secondaryBtnText, { color: palette.label }]}>
                    {t('返回大房间')}
                  </Text>
                </ScalePressable>
              ) : null}
            </View>
          </>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  compactWrap: {
    width: '100%',
    paddingTop: 6,
    overflow: 'visible',
  },
  compactCard: {
    width: '100%',
    borderRadius: radii.md,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 10,
  },
  compactCardIos: {
    width: '100%',
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 10,
    overflow: 'visible',
  },
  compactHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  compactBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
    borderCurve: 'continuous',
  },
  compactBadgeIos: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 24,
    paddingHorizontal: 9,
    overflow: 'visible',
  },
  compactBadgeText: {
    fontSize: 12,
    fontFamily: fontFamily.system,
    fontWeight: '700',
    includeFontPadding: false,
  },
  compactQuestion: {
    flex: 1,
    fontSize: 15.5,
    fontFamily: fontFamily.system,
    fontWeight: '700',
    lineHeight: 21,
  },
  compactInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    overflow: 'visible',
  },
  compactInput: {
    flex: 1,
    height: 40,
    borderRadius: 14,
    borderCurve: 'continuous',
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 0,
    fontSize: 14,
    fontFamily: fontFamily.system,
    textAlignVertical: 'center',
    includeFontPadding: false,
  },
  compactInputGlass: {
    flex: 1,
    height: 42,
    justifyContent: 'center',
    overflow: 'visible',
  },
  compactInputIos: {
    flex: 1,
    height: 42,
    paddingHorizontal: 14,
    paddingVertical: 0,
    fontSize: 14.5,
    fontFamily: fontFamily.system,
    includeFontPadding: false,
  },
  compactVerifyBtn: {
    height: 40,
    paddingHorizontal: 18,
    borderRadius: 14,
    borderCurve: 'continuous',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  compactVerifyGlass: {
    height: 42,
    overflow: 'visible',
  },
  compactVerifyGlassTap: {
    height: 42,
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  compactVerifyText: {
    fontSize: 14,
    fontFamily: fontFamily.system,
    fontWeight: '700',
  },
  compactError: {
    fontSize: 12,
    fontFamily: fontFamily.system,
    fontWeight: '600',
    lineHeight: 16,
  },
  compactStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  compactStatusCopy: {
    flex: 1,
    gap: 2,
  },
  compactStatusTitle: {
    fontSize: 14,
    fontFamily: fontFamily.system,
    fontWeight: '700',
  },
  compactStatusDesc: {
    fontSize: 12.5,
    fontFamily: fontFamily.system,
    lineHeight: 17,
  },
  compactRetryBtn: {
    height: 34,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
  },
  compactRetryGlass: {
    height: 34,
    overflow: 'visible',
  },
  compactRetryGlassTap: {
    height: 34,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  compactRetryText: {
    fontSize: 13,
    fontFamily: fontFamily.system,
    fontWeight: '700',
  },
  scroll: { flex: 1 },
  wrap: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    paddingTop: 20,
  },
  card: {
    width: '100%',
    maxWidth: 360,
    borderRadius: radii.lg,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 20,
    paddingVertical: 22,
    alignItems: 'center',
    gap: 12,
  },
  iconWrap: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 16,
    fontFamily: fontFamily.system,
    fontWeight: '800',
    textAlign: 'center',
  },
  questionBox: {
    width: '100%',
    borderRadius: radiiAlias.cardCompact,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 4,
  },
  questionLabel: {
    fontSize: 11,
    fontFamily: fontFamily.system,
    fontWeight: '700',
  },
  questionText: {
    fontSize: 14,
    fontFamily: fontFamily.system,
    fontWeight: '600',
    lineHeight: 20,
  },
  input: {
    width: '100%',
    height: 42,
    borderRadius: radiiAlias.input,
    borderCurve: 'continuous',
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 0,
    fontSize: 14,
    fontFamily: fontFamily.system,
    textAlignVertical: 'center',
    includeFontPadding: false,
  },
  errorText: {
    width: '100%',
    fontSize: 12,
    fontFamily: fontFamily.system,
    fontWeight: '600',
  },
  desc: {
    fontSize: 13.5,
    fontFamily: fontFamily.system,
    lineHeight: 20,
    textAlign: 'center',
  },
  actions: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 4,
  },
  primaryBtn: {
    flex: 1,
    minHeight: 42,
    borderRadius: radiiAlias.button,
    borderCurve: 'continuous',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 14,
  },
  primaryBtnText: {
    fontSize: 14,
    fontFamily: fontFamily.system,
    fontWeight: '800',
  },
  secondaryBtn: {
    flex: 1,
    minHeight: 42,
    borderRadius: radiiAlias.button,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  secondaryBtnText: {
    fontSize: 14,
    fontFamily: fontFamily.system,
    fontWeight: '700',
  },
});
