import React from 'react';
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { LiquidGlassView } from 'react-native-liquid-glassmorphism';
import { GlassBackdropProvider } from './GlassBackdropContext';
import { computeDuoStageInsets, useDuoLayout } from '../hooks/useDuoLayout';
import { useBottomDockVisible } from './DockPortal';
import { fontFamily, usePalette } from '../theme';
import { translate, useI18n } from '../i18n';
import { SquircleView } from './SquircleView';

export type DialogButtonStyle = 'default' | 'cancel' | 'destructive';

export interface DialogButton {
  text: string;
  style?: DialogButtonStyle;
  onPress?: () => void | Promise<void>;
}

interface DialogState {
  title: string;
  message?: string;
  buttons: DialogButton[];
}

let current: DialogState | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

export function showDialog(title: string, message?: string, buttons?: DialogButton[]) {
  current = {
    title: String(title || ''),
    message: message ? String(message) : undefined,
    buttons: buttons && buttons.length ? buttons : [{ text: translate('好的'), style: 'cancel' }],
  };
  notify();
}

export function hideDialog() {
  current = null;
  notify();
}

export function AppDialogHost() {
  const palette = usePalette();
  const { t } = useI18n();
  const duo = useDuoLayout();
  const dockVisible = useBottomDockVisible();
  const stageInsets = computeDuoStageInsets(duo, dockVisible);
  const padLeft = Math.max(24, stageInsets.left + 16);
  const padRight = Math.max(24, stageInsets.right + 16);
  const [state, setState] = React.useState<DialogState | null>(current);

  React.useEffect(() => {
    const l = () => setState(current);
    listeners.add(l);

    if (current) setState(current);
    return () => {
      listeners.delete(l);
    };
  }, []);

  const close = (btn?: DialogButton) => {
    hideDialog();
    if (btn?.onPress) {
      try {
        void Promise.resolve(btn.onPress()).catch(() => {});
      } catch {}
    }
  };

  const buttons = state?.buttons || [];

  if (!state) return null;

  return (
    <Modal
      visible
      transparent
      presentationStyle="overFullScreen"
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      supportedOrientations={['portrait', 'landscape', 'landscape-left', 'landscape-right']}
      onRequestClose={() => close()}
    >
      <View style={styles.shade}>
        <TouchableOpacity
          style={StyleSheet.absoluteFill}
          activeOpacity={1}
          onPress={() => close()}
        />
        {state
          ? (() => {
              const isRow =
                buttons.length === 2 && buttons.every((b) => (b.text || t('好的')).length <= 6);
              return (
                <View
                  style={[styles.center, { paddingLeft: padLeft, paddingRight: padRight }]}
                  pointerEvents="box-none"
                >
                  {Platform.OS === 'ios' ? (
                    <View
                      style={[
                        styles.iosShadow,
                        { shadowColor: palette.name === 'dark' ? '#000000' : '#1E2436' },
                      ]}
                    >
                      <LiquidGlassView
                        accessibilityViewIsModal
                        variant="regular"
                        interactive={false}
                        borderRadius={28}
                        style={styles.iosPanel}
                      >
                        <GlassBackdropProvider>
                          <ScrollView
                            style={styles.bodyScroll}
                            contentContainerStyle={[styles.body, styles.iosBody]}
                            bounces={false}
                            showsVerticalScrollIndicator
                          >
                            <Text
                              style={[styles.title, styles.iosTitleLeft, { color: palette.label }]}
                              numberOfLines={2}
                            >
                              {state.title}
                            </Text>
                            {state.message ? (
                              <Text
                                style={[
                                  styles.message,
                                  styles.iosMessageLeft,
                                  { color: palette.labelSecondary },
                                ]}
                              >
                                {state.message}
                              </Text>
                            ) : null}
                          </ScrollView>
                          <View style={[styles.iosActions, isRow && styles.iosActionsRow]}>
                            {buttons.map((btn, i) => {
                              const danger = btn.style === 'destructive';
                              const cancel = btn.style === 'cancel';
                              const primary = !danger && !cancel;
                              const btnBg = danger
                                ? palette.danger
                                : primary
                                  ? palette.tint
                                  : palette.name === 'dark'
                                    ? 'rgba(255,255,255,0.14)'
                                    : 'rgba(15,23,42,0.08)';
                              return (
                                <Pressable
                                  key={`${btn.text}-${i}`}
                                  onPress={() => close(btn)}
                                  accessibilityRole="button"
                                  accessibilityLabel={btn.text}
                                  style={({ pressed }) => [
                                    styles.iosFlatBtn,
                                    isRow && styles.iosFlatBtnRow,
                                    { backgroundColor: btnBg },
                                    pressed && styles.iosFlatBtnPressed,
                                  ]}
                                >
                                  <Text
                                    style={[
                                      styles.btnText,
                                      {
                                        color: danger || primary ? palette.onTint : palette.label,
                                      },
                                      !cancel && !danger && styles.btnTextStrong,
                                    ]}
                                    numberOfLines={1}
                                  >
                                    {btn.text || t('好的')}
                                  </Text>
                                </Pressable>
                              );
                            })}
                          </View>
                        </GlassBackdropProvider>
                      </LiquidGlassView>
                    </View>
                  ) : (
                    <View
                      accessibilityViewIsModal
                      style={[
                        styles.panelShadow,
                        {
                          shadowColor: '#000000',
                          shadowOpacity: palette.name === 'dark' ? 0.36 : 0.14,
                          shadowRadius: 20,
                          shadowOffset: { width: 0, height: 10 },
                        },
                      ]}
                    >
                      <SquircleView
                        radius={24}
                        smoothCurve
                        style={[
                          styles.panel,
                          {
                            backgroundColor: palette.surfaceElevated,
                            borderColor: palette.hairline,
                            elevation: 12,
                          },
                        ]}
                      >
                        <ScrollView
                          style={styles.bodyScroll}
                          contentContainerStyle={styles.body}
                          bounces={false}
                          showsVerticalScrollIndicator
                        >
                          <Text style={[styles.title, { color: palette.label }]} numberOfLines={2}>
                            {state.title}
                          </Text>
                          {state.message ? (
                            <Text style={[styles.message, { color: palette.labelSecondary }]}>
                              {state.message}
                            </Text>
                          ) : null}
                        </ScrollView>
                        <View
                          style={[
                            styles.actions,
                            { borderTopColor: palette.hairline },
                            isRow && styles.actionsRow,
                          ]}
                        >
                          {buttons.map((btn, i) => {
                            const danger = btn.style === 'destructive';
                            const cancel = btn.style === 'cancel';
                            return (
                              <TouchableOpacity
                                key={`${btn.text}-${i}`}
                                activeOpacity={0.75}
                                onPress={() => close(btn)}
                                style={[
                                  styles.btn,
                                  isRow && styles.btnRow,
                                  i > 0 &&
                                    (isRow
                                      ? {
                                          borderLeftWidth: StyleSheet.hairlineWidth,
                                          borderLeftColor: palette.hairline,
                                        }
                                      : {
                                          borderTopWidth: StyleSheet.hairlineWidth,
                                          borderTopColor: palette.hairline,
                                        }),
                                ]}
                                accessibilityRole="button"
                                accessibilityLabel={btn.text}
                              >
                                <Text
                                  style={[
                                    styles.btnText,
                                    {
                                      color: danger
                                        ? palette.danger
                                        : cancel
                                          ? palette.labelSecondary
                                          : palette.tint,
                                    },
                                    !cancel && !danger && styles.btnTextStrong,
                                  ]}
                                  numberOfLines={1}
                                >
                                  {btn.text || t('好的')}
                                </Text>
                              </TouchableOpacity>
                            );
                          })}
                        </View>
                      </SquircleView>
                    </View>
                  )}
                </View>
              );
            })()
          : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  shade: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.42)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  center: { width: '100%', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28 },
  iosShadow: {
    width: '100%',
    maxWidth: 360,
    maxHeight: '80%',
    borderRadius: 28,
    borderCurve: 'continuous',
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.2,
    shadowRadius: 28,
  },
  iosPanel: {
    width: '100%',
    maxHeight: '100%',
    overflow: 'visible',
  },
  iosActions: {
    paddingHorizontal: 16,
    paddingBottom: 16,
    gap: 8,
    flexShrink: 0,
  },
  iosActionsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  iosFlatBtn: {
    minHeight: 46,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 23,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iosFlatBtnRow: {
    flex: 1,
  },
  iosBody: {
    paddingHorizontal: 22,
    paddingTop: 22,
    paddingBottom: 18,
    alignItems: 'flex-start',
  },
  iosTitleLeft: {
    textAlign: 'left',
    fontSize: 18,
    lineHeight: 24,
  },
  iosMessageLeft: {
    textAlign: 'left',
  },
  iosFlatBtnPressed: {
    opacity: 0.78,
  },
  panelShadow: {
    width: '100%',
    maxWidth: 360,
    maxHeight: '80%',
    borderRadius: 24,
    borderCurve: 'continuous',
  },
  panel: {
    width: '100%',
    maxHeight: '100%',
    borderRadius: 24,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  bodyScroll: { flexGrow: 0, flexShrink: 1 },
  body: { paddingHorizontal: 20, paddingTop: 22, paddingBottom: 18 },
  title: {
    fontSize: 17,
    fontFamily: fontFamily.system,
    fontWeight: '700',
    lineHeight: 22,
    textAlign: 'center',
  },
  message: {
    marginTop: 8,
    fontSize: 14,
    fontFamily: fontFamily.system,
    lineHeight: 20,
    textAlign: 'center',
  },
  actions: { borderTopWidth: StyleSheet.hairlineWidth, flexShrink: 0 },
  actionsRow: { flexDirection: 'row' },
  btn: {
    minHeight: 48,
    paddingVertical: 13,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnRow: { flex: 1 },
  btnText: { fontSize: 16, fontFamily: fontFamily.system, fontWeight: '600' },
  btnTextStrong: { fontWeight: '700' },
});
