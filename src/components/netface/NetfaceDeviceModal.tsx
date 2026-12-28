import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import MaterialCommunityIcons from 'react-native-vector-icons/MaterialCommunityIcons';
import { GlassToggle } from '../GlassToggle';
import { IosLiquidSheet } from '../IosLiquidSheet';
import { LiquidGlassCloseButton } from '../LiquidGlassCloseButton';
import pocketApi from '../../api/pocket48';
import {
  createNetfaceEngine,
  destroyNetfaceEngine,
  enableNetfaceCamera,
  getNetfaceAudioRoute,
  isNetfaceRtcAvailable,
  muteNetfaceMicrophone,
  NetfaceVideoView,
  onNetfaceAudioRouteChange,
  onNetfaceCapturedSoundLevel,
  onNetfaceDeviceException,
  onNetfaceFirstFrame,
  onNetfaceMicPlaybackState,
  playNetfaceMicTest,
  requestNetfacePermissions,
  setNetfaceSpeakerRoute,
  startNetfacePreview,
  startNetfaceSoundLevel,
  stopNetfaceMicTest,
  stopNetfacePreview,
  stopNetfaceSoundLevel,
  setNetfaceFrontCamera,
  type NetfaceAudioRoute,
} from '../../native/NetfaceRtc';
import { claimAudioFocus, releaseAudioFocus } from '../../services/audioFocus';
import { setNetfacePipSuppressed } from '../../utils/pip';
import { fontFamily, usePalette } from '../../theme';
import { useI18n } from '../../i18n';

interface Props {
  visible: boolean;
  onClose: () => void;
  /** 设备检查占用 RTC 引擎/音频焦点时通知父组件，避免与 join 同时抢引擎。 */
  onBusyChange?: (busy: boolean) => void;
  adminAudioEnabled?: boolean;
  onToggleAdminAudio?: (next: boolean) => void;
}

const SOUND_BARS = 18;

export default function NetfaceDeviceModal({
  visible,
  onClose,
  onBusyChange,
  adminAudioEnabled = true,
  onToggleAdminAudio,
}: Props) {
  const palette = usePalette();
  const { t } = useI18n();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  // 预览区随屏幕自适应：320×568 等小屏不再被固定 210 高度挤出按钮。
  const previewHeight = Math.max(
    140,
    Math.min(210, Math.round(Math.min(windowHeight * 0.26, windowWidth * 0.56))),
  );

  const [initState, setInitState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [errorText, setErrorText] = useState('');
  const [cameraReady, setCameraReady] = useState(false);
  const [frontCamera, setFrontCamera] = useState(true);
  const [micTesting, setMicTesting] = useState(false);
  const [micPlaying, setMicPlaying] = useState(false);
  const [hasMicClip, setHasMicClip] = useState(false);
  const [soundLevel, setSoundLevel] = useState(0);
  const [speakerOn, setSpeakerOn] = useState(true);
  const [audioRoute, setAudioRoute] = useState<NetfaceAudioRoute>('speaker');
  const [btHint, setBtHint] = useState('');

  const sessionGenRef = useRef(0);
  const wasVisibleRef = useRef(false);
  const initStateRef = useRef(initState);
  initStateRef.current = initState;
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const frontCameraRef = useRef(frontCamera);
  frontCameraRef.current = frontCamera;
  const micTestingRef = useRef(micTesting);
  micTestingRef.current = micTesting;
  const previewSuspendedRef = useRef(false);
  const busyRef = useRef(false);
  const onBusyChangeRef = useRef(onBusyChange);
  onBusyChangeRef.current = onBusyChange;

  const notifyBusy = useCallback((busy: boolean) => {
    if (busyRef.current === busy) return;
    busyRef.current = busy;
    onBusyChangeRef.current?.(busy);
  }, []);

  const routeLabel = useCallback(
    (route: NetfaceAudioRoute): string => {
      switch (route) {
        case 'speaker':
          return t('扬声器');
        case 'receiver':
          return t('听筒');
        case 'bluetooth':
          return t('蓝牙耳机');
        case 'headphone':
          return t('有线耳机');
        case 'airplay':
          return t('AirPlay');
        case 'usb':
          return t('USB 音频');
        default:
          return t('系统默认');
      }
    },
    [t],
  );

  const cleanup = useCallback(
    async (expectedGen?: number) => {
      previewSuspendedRef.current = false;
      try {
        stopNetfaceMicTest();
      } catch {}
      try {
        stopNetfaceSoundLevel();
      } catch {}
      try {
        muteNetfaceMicrophone(true);
      } catch {}
      try {
        enableNetfaceCamera(false);
      } catch {}
      try {
        await stopNetfacePreview();
      } catch {}
      try {
        await destroyNetfaceEngine();
      } catch {}
      setNetfacePipSuppressed(false);
      releaseAudioFocus('netface');
      if (expectedGen === undefined || expectedGen === sessionGenRef.current) {
        notifyBusy(false);
      }
    },
    [notifyBusy],
  );

  const setup = useCallback(async () => {
    const gen = ++sessionGenRef.current;
    notifyBusy(true);
    setInitState('loading');
    setErrorText('');
    setCameraReady(false);
    setMicTesting(false);
    setMicPlaying(false);
    setHasMicClip(false);
    setSoundLevel(0);
    setBtHint('');

    claimAudioFocus('netface');
    setNetfacePipSuppressed(true);

    try {
      if (!isNetfaceRtcAvailable()) {
        throw new Error(t('当前构建未包含云握手音视频引擎'));
      }
      const perm = await requestNetfacePermissions();
      if (gen !== sessionGenRef.current) return;
      if (!perm.granted) {
        throw new Error(perm.message || t('需要相机与麦克风权限'));
      }
      if (!perm.bluetoothGranted) {
        setBtHint(t('未授予蓝牙连接权限：通话正常，蓝牙耳机切换将受限'));
      }

      const cfgRes: any = await pocketApi.getNetfaceRtcConfig();
      if (gen !== sessionGenRef.current) return;
      const content = cfgRes?.content ?? cfgRes?.data ?? {};
      const appId = Number(content?.appId);
      const appSign = String(content?.appSign || '');
      if (!appId || !appSign) {
        throw new Error(t('口袋未返回完整的音视频配置'));
      }

      await createNetfaceEngine(appId, appSign, 3);
      if (gen !== sessionGenRef.current) {
        if (!visibleRef.current) {
          await destroyNetfaceEngine().catch(() => {});
        }
        return;
      }

      setNetfaceFrontCamera(true);
      setFrontCamera(true);
      enableNetfaceCamera(true);
      await startNetfacePreview(true);
      if (gen !== sessionGenRef.current) return;
      setSpeakerOn(true);
      setNetfaceSpeakerRoute(true);
      if (gen !== sessionGenRef.current) return;
      const route = await getNetfaceAudioRoute();
      if (gen !== sessionGenRef.current) return;
      setAudioRoute(route);
      setInitState('ready');
    } catch (err: any) {
      if (gen !== sessionGenRef.current) return;
      setInitState('error');
      setErrorText(String(err?.message || err || t('设备检查失败')));
      await cleanup(gen);
    }
  }, [cleanup, notifyBusy, t]);

  useEffect(() => {
    if (!visible) {
      if (wasVisibleRef.current) {
        wasVisibleRef.current = false;
        const closeGen = ++sessionGenRef.current;
        void cleanup(closeGen);
        setInitState('idle');
      }
      return;
    }
    wasVisibleRef.current = true;
    const offFrame = onNetfaceFirstFrame((e) => {
      if (e.role === 'local') setCameraReady(true);
    });
    const offSound = onNetfaceCapturedSoundLevel((level) => {
      setSoundLevel(level);
    });
    const offRoute = onNetfaceAudioRouteChange((route) => {
      setAudioRoute(route);
    });
    const offPlayback = onNetfaceMicPlaybackState((playing) => {
      setMicPlaying(playing);
      if (!playing) setSoundLevel(0);
    });
    const offDevErr = onNetfaceDeviceException(() => {
      setInitState('error');
      setErrorText(t('设备采集异常，请检查系统相机/麦克风占用或权限'));
    });

    const sessionGen = sessionGenRef;
    void setup();

    return () => {
      offFrame();
      offSound();
      offRoute();
      offPlayback();
      offDevErr();
      const closeGen = sessionGen.current + 1;
      sessionGen.current = closeGen;
      if (wasVisibleRef.current) {
        wasVisibleRef.current = false;
        void cleanup(closeGen);
      }
    };
  }, [cleanup, setup, t, visible]);

  // 后台关闭摄像头预览（隐私/省电），回前台且弹窗仍可见且引擎就绪时恢复。
  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'background' || nextState === 'inactive') {
        if (initStateRef.current !== 'ready' || !visibleRef.current) return;
        previewSuspendedRef.current = true;
        try {
          enableNetfaceCamera(false);
        } catch {}
        void stopNetfacePreview().catch(() => {});
        if (micTestingRef.current) {
          micTestingRef.current = false;
          setMicTesting(false);
          setSoundLevel(0);
          try {
            muteNetfaceMicrophone(true);
            stopNetfaceSoundLevel();
          } catch {}
        }
        return;
      }
      if (
        nextState === 'active' &&
        previewSuspendedRef.current &&
        visibleRef.current &&
        initStateRef.current === 'ready'
      ) {
        previewSuspendedRef.current = false;
        try {
          enableNetfaceCamera(true);
        } catch {}
        void startNetfacePreview(frontCameraRef.current).catch(() => {});
      }
    });
    return () => sub.remove();
  }, []);

  const toggleMicTest = () => {
    if (initState !== 'ready') return;
    if (micTesting) {
      setMicTesting(false);
      setSoundLevel(0);
      muteNetfaceMicrophone(true);
      stopNetfaceSoundLevel();
      setHasMicClip(true);
      // Automatically play back the recorded clip so the user can hear their actual mic audio.
      void playNetfaceMicTest().then((ok) => {
        if (ok) setMicPlaying(true);
      });
    } else {
      stopNetfaceMicTest();
      setMicPlaying(false);
      setMicTesting(true);
      muteNetfaceMicrophone(false);
      startNetfaceSoundLevel(100);
    }
  };

  const toggleMicPlayback = () => {
    if (initState !== 'ready' || micTesting) return;
    if (micPlaying) {
      stopNetfaceMicTest();
      setMicPlaying(false);
      setSoundLevel(0);
    } else {
      void playNetfaceMicTest().then((ok) => {
        if (ok) setMicPlaying(true);
      });
    }
  };

  const toggleCameraSide = () => {
    if (initState !== 'ready') return;
    const next = !frontCamera;
    setFrontCamera(next);
    setNetfaceFrontCamera(next);
  };

  const toggleSpeaker = () => {
    if (initState !== 'ready') return;
    const next = !speakerOn;
    setSpeakerOn(next);
    setNetfaceSpeakerRoute(next);
  };

  const activeBars = micTesting || micPlaying ? Math.round((soundLevel / 100) * SOUND_BARS) : 0;
  const isIos = Platform.OS === 'ios';
  const isDark = palette.name === 'dark';
  const sectionBg = isIos
    ? isDark
      ? 'rgba(255,255,255,0.09)'
      : 'rgba(15,23,42,0.055)'
    : palette.fill2;
  const routeBtnBg = isIos
    ? isDark
      ? 'rgba(255,255,255,0.14)'
      : 'rgba(15,23,42,0.08)'
    : palette.fill1;

  const deviceContent = (
    <>
      <View style={styles.headerRow}>
        <Text style={[styles.title, { color: palette.label }]}>{t('检查麦克风 / 摄像头')}</Text>
        <LiquidGlassCloseButton onPress={onClose} />
      </View>

      <View style={[styles.previewBox, { height: previewHeight }]}>
        {initState === 'ready' && NetfaceVideoView ? (
          <NetfaceVideoView
            streamRole="local"
            viewMode="fill"
            active
            style={StyleSheet.absoluteFill}
          />
        ) : null}
        {initState === 'loading' ? (
          <View style={styles.previewOverlay}>
            <ActivityIndicator color="#FFFFFF" />
            <Text style={styles.previewHint}>{t('正在初始化音视频引擎…')}</Text>
          </View>
        ) : initState === 'error' ? (
          <View style={styles.previewOverlay}>
            <MaterialCommunityIcons name="alert-circle-outline" size={28} color={palette.danger} />
            <Text style={[styles.previewHint, { color: '#FFD2D2' }]}>{errorText}</Text>
          </View>
        ) : !cameraReady ? (
          <View style={styles.previewOverlay}>
            <Text style={styles.previewHint}>{t('正在等待摄像头画面…')}</Text>
          </View>
        ) : null}

        {initState === 'ready' ? (
          <TouchableOpacity style={styles.flipCornerBtn} onPress={toggleCameraSide}>
            <MaterialCommunityIcons name="camera-flip" size={18} color="#FFFFFF" />
            <Text style={styles.flipCornerText}>{frontCamera ? t('前置') : t('后置')}</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      <View style={[styles.sectionBox, { backgroundColor: sectionBg }]}>
        <View style={styles.sectionTopRow}>
          <View style={styles.sectionTitleRow}>
            {micTesting || micPlaying ? (
              <View
                style={[
                  styles.activeDot,
                  { backgroundColor: micPlaying ? palette.tint : palette.success },
                ]}
              />
            ) : null}
            <Text style={[styles.sectionTitle, { color: palette.label }]}>{t('麦克风试麦')}</Text>
          </View>
          <View style={styles.micActionRow}>
            {hasMicClip && !micTesting && Platform.OS === 'ios' ? (
              <TouchableOpacity
                style={[
                  styles.smallAction,
                  {
                    backgroundColor: micPlaying ? palette.tintSoft : routeBtnBg,
                    opacity: initState === 'ready' ? 1 : 0.45,
                  },
                ]}
                disabled={initState !== 'ready'}
                onPress={toggleMicPlayback}
              >
                <Text
                  style={{
                    color: micPlaying ? palette.tint : palette.label,
                    fontSize: 12,
                    fontWeight: '700',
                  }}
                >
                  {micPlaying ? t('停止回放') : t('回放试听')}
                </Text>
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity
              style={[
                styles.smallAction,
                {
                  backgroundColor: micTesting ? palette.danger : palette.tint,
                  opacity: initState === 'ready' ? 1 : 0.45,
                },
              ]}
              disabled={initState !== 'ready'}
              onPress={toggleMicTest}
            >
              <Text style={{ color: palette.onTint, fontSize: 12, fontWeight: '800' }}>
                {micTesting ? t('停止试麦') : t('开始试麦')}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
        <View style={styles.meterRow}>
          {Array.from({ length: SOUND_BARS }, (_, i) => (
            <View
              key={i}
              style={[
                styles.meterBar,
                {
                  backgroundColor: i < activeBars ? palette.tint : palette.hairline,
                },
              ]}
            />
          ))}
        </View>
        <Text style={[styles.sectionHint, { color: palette.labelTertiary }]}>
          {micTesting
            ? Platform.OS === 'ios'
              ? t('正在录音，点击「停止试麦」后将自动回放试听')
              : t('请对着麦克风说话，观察音量变化')
            : micPlaying
              ? t('正在回放试麦录音，可切换下方听筒/外放对比效果')
              : Platform.OS === 'ios'
                ? t('点击开始试麦说话，停止后自动回放确认收音效果')
                : t('点击开始试麦后，对着麦克风说话')}
        </Text>
      </View>

      <View style={[styles.sectionBox, { backgroundColor: sectionBg }]}>
        <View style={styles.sectionTopRow}>
          <View>
            <Text style={[styles.sectionTitle, { color: palette.label }]}>{t('声音输出路由')}</Text>
            <Text style={[styles.sectionHint, { color: palette.labelTertiary, marginTop: 2 }]}>
              {t('当前输出')}：{routeLabel(audioRoute)}
            </Text>
          </View>
          <TouchableOpacity
            style={[
              styles.smallAction,
              { backgroundColor: routeBtnBg, opacity: initState === 'ready' ? 1 : 0.45 },
            ]}
            disabled={initState !== 'ready'}
            onPress={toggleSpeaker}
          >
            <Text style={{ color: palette.label, fontSize: 12, fontWeight: '700' }}>
              {speakerOn ? t('切至听筒') : t('切至外放')}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {onToggleAdminAudio ? (
        <View style={[styles.sectionBox, { backgroundColor: sectionBg }]}>
          <View style={styles.sectionTopRow}>
            <View style={{ flex: 1, marginRight: 10 }}>
              <Text style={[styles.sectionTitle, { color: palette.label }]}>
                {t('工作人员声音')}
              </Text>
              <Text style={[styles.sectionHint, { color: palette.labelTertiary, marginTop: 2 }]}>
                {t('准备阶段即可听到工作人员语音指引（与官方一致）')}
              </Text>
            </View>
            <GlassToggle
              value={adminAudioEnabled}
              onValueChange={onToggleAdminAudio}
              accessibilityLabel={t('工作人员声音')}
            />
          </View>
        </View>
      ) : null}

      {btHint ? <Text style={[styles.btWarning, { color: palette.warning }]}>{btHint}</Text> : null}

      <View style={styles.footerRow}>
        {initState === 'error' ? (
          <TouchableOpacity
            style={[styles.btnSecondary, { borderColor: palette.hairline }]}
            onPress={() => void setup()}
          >
            <Text style={{ color: palette.label, fontSize: 13, fontWeight: '700' }}>
              {t('重新检查')}
            </Text>
          </TouchableOpacity>
        ) : null}
        <TouchableOpacity
          style={[styles.btnDone, { backgroundColor: palette.tint }]}
          onPress={onClose}
        >
          <Text style={{ color: palette.onTint, fontSize: 13, fontWeight: '800' }}>{t('完成')}</Text>
        </TouchableOpacity>
      </View>
    </>
  );

  if (isIos) {
    return (
      <IosLiquidSheet visible={visible} onClose={onClose} maxWidth={440} maxHeightRatio={0.86}>
        {deviceContent}
      </IosLiquidSheet>
    );
  }

  return (
    <Modal
      visible={visible}
      transparent
      statusBarTranslucent
      navigationBarTranslucent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={onClose} />
        <View
          style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.hairline }]}
        >
          <ScrollView
            style={styles.cardScroll}
            showsVerticalScrollIndicator={false}
            bounces={false}
            contentContainerStyle={styles.cardScrollContent}
          >
            {deviceContent}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.52)',
    padding: 18,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    maxHeight: '92%',
    borderRadius: 22,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  cardScroll: { flexGrow: 0, flexShrink: 1 },
  cardScrollContent: { padding: 16 },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 16, fontFamily: fontFamily.system, fontWeight: '800' },
  previewBox: {
    marginTop: 12,
    borderRadius: 16,
    borderCurve: 'continuous',
    overflow: 'hidden',
    backgroundColor: '#111217',
  },
  previewOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
    gap: 8,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  previewHint: { color: '#E5E5EA', fontSize: 12, textAlign: 'center', lineHeight: 18 },
  flipCornerBtn: {
    position: 'absolute',
    right: 10,
    bottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderCurve: 'continuous',
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  flipCornerText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700' },
  sectionBox: { marginTop: 12, padding: 12, borderRadius: 14, borderCurve: 'continuous' },
  sectionTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  sectionTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  micActionRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  activeDot: { width: 7, height: 7, borderRadius: 3.5, borderCurve: 'continuous' },
  sectionTitle: { fontSize: 13, fontFamily: fontFamily.system, fontWeight: '700' },
  sectionHint: { fontSize: 11, fontFamily: fontFamily.system, marginTop: 6 },
  smallAction: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderCurve: 'continuous',
  },
  meterRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 10, height: 18 },
  meterBar: { flex: 1, height: 12, borderRadius: 4, borderCurve: 'continuous' },
  btWarning: { fontSize: 11, marginTop: 8, lineHeight: 16 },
  footerRow: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 14 },
  btnSecondary: {
    height: 38,
    paddingHorizontal: 16,
    borderRadius: 12,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnDone: {
    height: 38,
    paddingHorizontal: 20,
    borderRadius: 12,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
