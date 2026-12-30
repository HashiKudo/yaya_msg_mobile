import React, {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { BlurTargetProvider, BlurTargetSurface } from '../components/BlurTarget';
import {
  BottomDockHost,
  TopDockHost,
  setBottomDockState,
  useBottomDockVisible,
} from '../components/DockPortal';
import {
  NavigationContainer,
  DefaultTheme,
  DarkTheme,
  StackActions,
  useIsFocused,
  useNavigationContainerRef,
} from '@react-navigation/native';
import { createBottomTabNavigator, type BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { createStackNavigator, type StackCardInterpolationProps } from '@react-navigation/stack';
import {
  AppState,
  Animated,
  Appearance,
  BackHandler,
  DeviceEventEmitter,
  Easing,
  ImageBackground,
  InteractionManager,
  Keyboard,
  Platform,
  StyleSheet,
  View,
} from 'react-native';
import { showPlatformToast } from '../utils/platformToast';
import { useSettingsStore, useUiStore, useUpdateStore } from '../store';
import { IS_PLUS_BUILD } from '../constants/channel';
import { setPipEnabled, listenPipToggle, listenPipDenied } from '../utils/pip';
import { Palettes } from '../theme/colors';
import { useAccessibilityPrefs } from '../hooks/useAccessibilityPrefs';
import { fixDataUriMime } from '../utils/dataUri';
import { ensureMemberData } from '../services/memberData';
import { refreshActiveRoomMappings } from '../services/roomMapCache';

import '../services/musicPlayer';
import { RootStackParamList, TabParamList } from './types';
import { MCI } from '../components/AppTabBar';
import { AppDialogHost } from '../components/AppDialog';
import { MiniPlayer } from '../components/MiniPlayer';
import MiniPlayerBar from '../components/MiniPlayerBar';
import FullScreenPlayer from '../components/FullScreenPlayer';
import { useMiniPlayerStore } from '../store/miniPlayerStore';
import { useMusicPlayerStore } from '../store/musicPlayerStore';
import { usePlayerStore } from '../player/store/playerStore';
import { LinearGradient } from 'expo-linear-gradient';
import { computeDuoStageInsets, useDuoLayout } from '../hooks/useDuoLayout';
import { setNativeWindowTheme, useSystemInsets } from '../hooks/useSafeAreaInsets';
import { useMusicMiniBarVisible } from '../hooks/useMusicMiniBarVisible';
import { getBottomNavShieldHeight, getMiniPlayerBottomOffset } from '../utils/safeAreaLayout';
import HomeScreen from '../screens/HomeScreen';
import MediaScreen from '../screens/MediaScreen';
import FollowedRoomsScreen from '../screens/FollowedRoomsScreen';
import LoginScreen from '../screens/LoginScreen';
import RechargeScreen from '../screens/RechargeScreen';
import FlipScreen from '../screens/FlipScreen';
import ProfileScreen from '../screens/ProfileScreen';
import SettingsScreen from '../screens/SettingsScreen';
import PhotosScreen from '../screens/PhotosScreen';
import RoomRadioScreen from '../screens/RoomRadioScreen';
import OpenLiveScreen from '../screens/OpenLiveScreen';
import OnMicScreen from '../screens/OnMicScreen';
import NetfaceScreen from '../screens/NetfaceScreen';
import PrivateMessagesScreen from '../screens/PrivateMessagesScreen';
import BilibiliLiveScreen from '../screens/BilibiliLiveScreen';
import MusicLibraryScreen from '../screens/MusicLibraryScreen';
import DownloadScreen from '../screens/DownloadScreen';
import UsagePreferencesScreen from '../screens/UsagePreferencesScreen';
import RealtimeNotifyScreen from '../screens/RealtimeNotifyScreen';
import AutoTasksScreen from '../screens/AutoTasksScreen';
import StorageCacheScreen from '../screens/StorageCacheScreen';
import VoiceAsrSettingsScreen from '../screens/VoiceAsrSettingsScreen';
import AboutScreen from '../screens/AboutScreen';
import DisclaimerScreen from '../screens/DisclaimerScreen';
import DatabaseScreen from '../screens/DatabaseScreen';
import MeleeRankScreen from '../screens/MeleeRankScreen';
import RoomAlbumScreen from '../screens/RoomAlbumScreen';
import InvoiceScreen from '../screens/InvoiceScreen';
import TripScheduleScreen from '../screens/TripScheduleScreen';
import PresenceProbeEntry from '../screens/PresenceProbeEntry';
import GlobalFeedScreen from '../screens/GlobalFeedScreen';
import AccountCenterScreen from '../screens/AccountCenterScreen';
import SocialRelationsScreen from '../screens/SocialRelationsScreen';
import { ALLOW_PRESENCE_PROBE } from '../constants/identityFeatures';
import AppToast from '../components/AppToast';
import ErrorBoundary from '../components/ErrorBoundary';
import { NetworkImage } from '../components/NetworkImage';
import { ui } from '../theme/ui';
import { useResolvedTheme } from '../hooks/useAppTheme';
import { useI18n } from '../i18n';
import { shouldHideTabBar } from './tabBarVisibility';
import { useKeyboardHeight } from '../hooks/useKeyboardHeight';
import {
  getActiveRouteName,
  notifyTransitionStart,
  setActiveRouteName,
} from '../services/perfScheduler';
import {
  consumePendingPushNavigation,
  onPushNavigate,
  type PushNavigationPayload,
} from '../native/PushNotify';
import {
  normalizeLivePushScope,
  syncRealtimePushForegroundContext,
  syncRealtimePushOnResume,
  syncRealtimePushService,
  scheduleRealtimePushSync,
} from '../services/realtimePush';
import { subscribeFollowedIds } from '../services/pocketSharedData';
import { onRoomGroupsMutated } from '../services/roomGroups';
import {
  startFollowedRoomAutoCache,
  triggerFollowedRoomAutoCacheSync,
} from '../services/followedRoomAutoCache';
import { startGlobalPmUnreadSync } from '../services/pmUnreadSync';
import { startGlobalFlipUnreadSync } from '../services/flipUnread';

// WWDC24 10145 fluid, interruptible critically-damped spring transitions on iOS
// (velocity-preserving, zero opacity flash so Liquid Glass stays crisp throughout).
const STACK_OPEN_SPEC =
  Platform.OS === 'ios'
    ? ({
        animation: 'spring' as const,
        config: {
          stiffness: 420,
          damping: 42,
          mass: 0.92,
          overshootClamping: false,
          restDisplacementThreshold: 0.01,
          restSpeedThreshold: 0.01,
        },
      } as const)
    : ({
        animation: 'timing' as const,
        config: {
          duration: 150,
          easing: Easing.out(Easing.cubic),
        },
      } as const);

const STACK_CLOSE_SPEC =
  Platform.OS === 'ios'
    ? ({
        animation: 'spring' as const,
        config: {
          stiffness: 480,
          damping: 46,
          mass: 0.85,
          overshootClamping: true,
          restDisplacementThreshold: 0.01,
          restSpeedThreshold: 0.01,
        },
      } as const)
    : ({
        animation: 'timing' as const,
        config: {
          duration: 130,
          easing: Easing.out(Easing.cubic),
        },
      } as const);

const STACK_REDUCED_SPEC = {
  animation: 'timing' as const,
  config: {
    duration: 1,
    easing: Easing.linear,
  },
};

function stackCardInterpolator({ current, next, layouts }: StackCardInterpolationProps) {
  if (Platform.OS === 'ios') {
    const translateXFocused = current.progress.interpolate({
      inputRange: [0, 1],
      outputRange: [layouts.screen.width, 0],
      extrapolate: 'clamp',
    });
    const translateXUnfocused = next
      ? next.progress.interpolate({
          inputRange: [0, 1],
          outputRange: [0, -Math.round(layouts.screen.width * 0.24)],
          extrapolate: 'clamp',
        })
      : 0;
    const overlayOpacity = current.progress.interpolate({
      inputRange: [0, 1],
      outputRange: [0, 0.1],
      extrapolate: 'clamp',
    });
    // Pure horizontal parallax (matching UIKit UINavigationController): never scale the
    // outgoing screen on iOS 26/27, as ancestor scale transforms invalidate live UIGlassEffect
    // backdrop refraction and cause dark-gray flicker during stack pushes.
    return {
      cardStyle: {
        backgroundColor: 'transparent',
        transform: [{ translateX: Animated.add(translateXFocused, translateXUnfocused) }],
      },
      overlayStyle: {
        backgroundColor: '#000',
        opacity: overlayOpacity,
      },
    };
  }
  const incomingOpacity = current.progress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });
  const translateX = current.progress.interpolate({
    inputRange: [0, 1],
    outputRange: [24, 0],
    extrapolate: 'clamp',
  });
  const outgoingOpacity = next
    ? next.progress.interpolate({
        inputRange: [0, 0.5, 1],
        outputRange: [1, 0, 0],
        extrapolate: 'clamp',
      })
    : 1;
  return {
    containerStyle: {
      opacity: Animated.multiply(incomingOpacity, outgoingOpacity),
    },
    cardStyle: {
      backgroundColor: 'transparent',
      transform: [{ translateX }],
    },
  };
}

const STACK_SCREEN_OPTIONS = {
  headerShown: false,
  gestureEnabled: Platform.OS === 'ios',
  gestureDirection: 'horizontal' as const,
  gestureResponseDistance: 64,
  cardOverlayEnabled: Platform.OS === 'ios',
  detachPreviousScreen: false,
  freezeOnBlur: Platform.OS !== 'ios',
  cardStyle: { backgroundColor: 'transparent' },
  cardStyleInterpolator: stackCardInterpolator,
  transitionSpec: {
    open: STACK_OPEN_SPEC,
    close: STACK_CLOSE_SPEC,
  },
} as const;

const MAIN_TAB_SCREEN_OPTIONS = {
  headerShown: false,
  lazy: Platform.OS === 'ios',
  freezeOnBlur: false,
  animation: 'none' as const,
  sceneStyle: { backgroundColor: 'transparent' },
} as const;

const TopEdgeScrim = React.memo(function TopEdgeScrim({
  topScrimColors,
}: {
  topScrimColors: readonly [string, string, string];
}) {
  const insets = useSystemInsets();
  return (
    <LinearGradient
      pointerEvents="none"
      colors={topScrimColors}
      locations={[0, 0.54, 1]}
      style={[styles.topEdgeScrim, { height: Math.max(insets.top + 78, 114) }]}
    />
  );
});

const BottomNavShield = React.memo(function BottomNavShield({
  theme,
}: {
  theme: 'light' | 'dark';
}) {
  const { navMode, ...insets } = useSystemInsets();
  const [kbVisible, setKbVisible] = useState(false);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const s1 = Keyboard.addListener('keyboardDidShow', () => setKbVisible(true));
    const s2 = Keyboard.addListener('keyboardDidHide', () => setKbVisible(false));
    return () => {
      s1.remove();
      s2.remove();
    };
  }, []);

  const shieldHeight = getBottomNavShieldHeight({
    insets,
    navMode,
    platform: Platform.OS,
    keyboardVisible: kbVisible,
  });

  if (shieldHeight <= 0) return null;

  return (
    <View
      pointerEvents="auto"
      style={[
        styles.bottomNavShield,
        {
          height: shieldHeight,
          backgroundColor: theme === 'dark' ? Palettes.dark.background : Palettes.light.background,
          borderTopColor: theme === 'dark' ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.08)',
        },
      ]}
    />
  );
});

const styles = StyleSheet.create({
  screenFill: { flex: 1 },
  topEdgeScrim: { position: 'absolute', top: 0, left: 0, right: 0 },
  bottomNavShield: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});

const Stack = createStackNavigator<RootStackParamList>();
const Tab = createBottomTabNavigator<TabParamList>();

const TAB_LABELS: Record<string, { icon: string; label: string }> = {
  Home: { icon: 'home', label: '主页' },
  Media: { icon: 'video', label: '直播' },
  Rooms: { icon: 'account-group', label: '房间' },
  Settings: { icon: 'cog', label: '设置' },
};

const StackScreenBackdrop = React.memo(function StackScreenBackdrop() {
  const theme = useResolvedTheme();
  const customBgRaw = useSettingsStore(
    (state) => state.settings.customBackgroundFile?.trim() || '',
  );
  const customBg = useMemo(() => fixDataUriMime(customBgRaw), [customBgRaw]);
  const hasBackground = !!customBg;
  const bgScrim = theme === 'dark' ? 'rgba(0,0,0,0.34)' : 'rgba(255,255,255,0.34)';
  // Use an instant opaque GPU backdrop when no custom wallpaper is set so pushing a Stack screen
  // never decodes a full-resolution JPEG on frame 0 of the 120Hz spring transition.
  const solidBase = theme === 'dark' ? '#0F1016' : '#E5E1F2';
  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { backgroundColor: solidBase }]}
    >
      {hasBackground ? (
        <>
          <ImageBackground
            source={{ uri: customBg }}
            resizeMode="cover"
            fadeDuration={0}
            style={StyleSheet.absoluteFill}
          />
          <View
            pointerEvents="none"
            style={[StyleSheet.absoluteFill, { backgroundColor: bgScrim }]}
          />
        </>
      ) : null}
    </View>
  );
});

function withPageMotion<T extends object>(
  Screen: React.ComponentType<T>,
  _duration = ui.motion.tabDuration,
  _distance = 8,
  isStackScreen = false,
  fullBleedStage = false,
) {
  const MemoizedScreen = React.memo(Screen) as React.ComponentType<T>;
  const autoKeyboard =
    Platform.OS === 'android' &&
    isStackScreen &&
    Screen !== PrivateMessagesScreen &&
    Screen !== OpenLiveScreen &&
    Screen !== BilibiliLiveScreen &&
    Screen !== NetfaceScreen;
  if (!autoKeyboard) {
    return function StaticMotionScreen(props: T) {
      const content = (
        <ErrorBoundary>
          <View style={styles.screenFill}>
            <MemoizedScreen {...props} />
          </View>
        </ErrorBoundary>
      );
      const staged = fullBleedStage ? content : <DuoContentStage>{content}</DuoContentStage>;
      if (isStackScreen) {
        return (
          <View style={styles.screenFill}>
            <StackScreenBackdrop />
            {staged}
          </View>
        );
      }
      return staged;
    };
  }
  return function PageMotionScreen(props: T) {
    const focused = useIsFocused();
    const keyboardHeight = useKeyboardHeight(focused);
    const content = (
      <ErrorBoundary>
        <View
          style={[styles.screenFill, keyboardHeight > 0 ? { paddingBottom: keyboardHeight } : null]}
        >
          <MemoizedScreen {...props} />
        </View>
      </ErrorBoundary>
    );
    const staged = fullBleedStage ? content : <DuoContentStage>{content}</DuoContentStage>;
    if (isStackScreen) {
      return (
        <View style={styles.screenFill}>
          <StackScreenBackdrop />
          {staged}
        </View>
      );
    }
    return staged;
  };
}

const HomeTabScreen = withPageMotion(HomeScreen, ui.motion.tabDuration, 8, false, true);
const MediaTabScreen = withPageMotion(MediaScreen, ui.motion.tabDuration, 8, false, true);
const RoomsTabScreen = withPageMotion(FollowedRoomsScreen, ui.motion.tabDuration, 8, false, true);
const SettingsTabScreen = withPageMotion(SettingsScreen, ui.motion.tabDuration, 8, false, true);
const PrivateMessagesStackScreen = withPageMotion(
  PrivateMessagesScreen,
  ui.motion.stackDuration,
  10,
  true,
  true,
);
const LoginStackScreen = withPageMotion(LoginScreen, ui.motion.stackDuration, 10, true);
const RechargeStackScreen = withPageMotion(RechargeScreen, ui.motion.stackDuration, 10, true);
const FlipStackScreen = withPageMotion(FlipScreen, ui.motion.stackDuration, 10, true, true);
const ProfileStackScreen = withPageMotion(ProfileScreen, ui.motion.stackDuration, 10, true);
const PhotosStackScreen = withPageMotion(PhotosScreen, ui.motion.stackDuration, 10, true);
const RoomRadioStackScreen = withPageMotion(RoomRadioScreen, ui.motion.stackDuration, 10, true);
const OpenLiveStackScreen = withPageMotion(OpenLiveScreen, ui.motion.stackDuration, 10, true, true);
const OnMicStackScreen = withPageMotion(OnMicScreen, ui.motion.stackDuration, 10, true);
const NetfaceStackScreen = withPageMotion(NetfaceScreen, ui.motion.stackDuration, 10, true);
const BilibiliLiveStackScreen = withPageMotion(
  BilibiliLiveScreen,
  ui.motion.stackDuration,
  10,
  true,
  true,
);
const MusicLibraryStackScreen = withPageMotion(
  MusicLibraryScreen,
  ui.motion.stackDuration,
  10,
  true,
);
const DownloadStackScreen = withPageMotion(DownloadScreen, ui.motion.stackDuration, 10, true, true);
const UsagePreferencesStackScreen = withPageMotion(
  UsagePreferencesScreen,
  ui.motion.stackDuration,
  10,
  true,
);
const RealtimeNotifyStackScreen = withPageMotion(
  RealtimeNotifyScreen,
  ui.motion.stackDuration,
  10,
  true,
);
const AutoTasksStackScreen = withPageMotion(AutoTasksScreen, ui.motion.stackDuration, 10, true);
const StorageCacheStackScreen = withPageMotion(
  StorageCacheScreen,
  ui.motion.stackDuration,
  10,
  true,
);
const VoiceAsrSettingsStackScreen = withPageMotion(
  VoiceAsrSettingsScreen,
  ui.motion.stackDuration,
  10,
  true,
);
const AboutStackScreen = withPageMotion(AboutScreen, ui.motion.stackDuration, 10, true);
const DisclaimerStackScreen = withPageMotion(DisclaimerScreen, ui.motion.stackDuration, 10, true);
const DatabaseStackScreen = withPageMotion(DatabaseScreen, ui.motion.stackDuration, 10, true);
const MeleeRankStackScreen = withPageMotion(MeleeRankScreen, ui.motion.stackDuration, 10, true, true);
const RoomAlbumStackScreen = withPageMotion(RoomAlbumScreen, ui.motion.stackDuration, 10, true);
const InvoiceStackScreen = withPageMotion(InvoiceScreen, ui.motion.stackDuration, 10, true);
const TripScheduleStackScreen = withPageMotion(
  TripScheduleScreen,
  ui.motion.stackDuration,
  10,
  true,
);
const PresenceProbeStackScreen = withPageMotion(
  PresenceProbeEntry,
  ui.motion.stackDuration,
  10,
  true,
);
const GlobalFeedStackScreen = withPageMotion(
  GlobalFeedScreen,
  ui.motion.stackDuration,
  10,
  true,
  true,
);
const AccountCenterStackScreen = withPageMotion(
  AccountCenterScreen,
  ui.motion.stackDuration,
  10,
  true,
);
const SocialRelationsStackScreen = withPageMotion(
  SocialRelationsScreen,
  ui.motion.stackDuration,
  10,
  true,
);

function MainTabBar({
  state,
  descriptors,
  navigation,
  hidden,
}: BottomTabBarProps & { hidden: boolean }) {
  const { t } = useI18n();
  const dockOwnerId = useId();
  const hasUpdate = useUpdateStore((s) => s.hasUpdate);
  const pmUnread = useUiStore((s) => s.pmUnread);
  const flipUnread = useUiStore((s) => s.flipUnread);
  const pmUnreadBadgeEnabled = useSettingsStore((s) => s.settings.yaya_pm_unread_badge !== false);
  const stateRef = useRef(state);
  stateRef.current = state;
  const descriptorsRef = useRef(descriptors);
  descriptorsRef.current = descriptors;

  const activeKey = state.routes[state.index]?.name || 'Home';
  const showHomeBadgeDot =
    pmUnreadBadgeEnabled && (pmUnread > 0 || flipUnread > 0) && activeKey !== 'Home';

  const items = useMemo(
    () =>
      state.routes.map((route) => {
        const tabMeta = TAB_LABELS[route.name];
        const descLabel = descriptorsRef.current[route.key]?.options?.tabBarLabel;
        const fallback = tabMeta
          ? { icon: MCI(tabMeta.icon), label: t(tabMeta.label) }
          : {
              icon: MCI('circle'),
              label: typeof descLabel === 'string' ? t(descLabel) : route.name,
            };
        return {
          key: route.name,
          icon: fallback.icon,
          label: fallback.label,
          badgeDot:
            (route.name === 'Settings' && hasUpdate && !IS_PLUS_BUILD) ||
            (route.name === 'Home' && showHomeBadgeDot),
        };
      }),
    [hasUpdate, showHomeBadgeDot, state.routes, t],
  );

  const handleSelect = useCallback(
    (key: string) => {
      const curState = stateRef.current;
      const index = curState.routes.findIndex((r) => r.name === key);
      if (index < 0) return;
      const route = curState.routes[index];
      const event = navigation.emit({
        type: 'tabPress',
        target: route.key,
        canPreventDefault: true,
      });
      if (event.defaultPrevented) return;
      if (curState.index !== index) {
        notifyTransitionStart('tab', Platform.OS === 'ios' ? 240 : 120);
        navigation.navigate(route.name);
      }
      const parentNav = (navigation as any).getParent?.();
      const parentState = parentNav?.getState?.();
      if (
        parentNav &&
        typeof parentNav.dispatch === 'function' &&
        Array.isArray(parentState?.routes) &&
        parentState.routes.length > 1
      ) {
        parentNav.dispatch(StackActions.popToTop());
      }
    },
    [navigation],
  );

  useLayoutEffect(() => {
    setBottomDockState({ items, activeKey, onSelect: handleSelect, hidden }, dockOwnerId);
  }, [items, activeKey, handleSelect, hidden, dockOwnerId]);

  useLayoutEffect(() => () => setBottomDockState(null, dockOwnerId), [dockOwnerId]);

  return null;
}

function MainTabs() {
  const hiddenByRoute = useUiStore((state) => state.tabBarHiddenByRoute);
  const mainFocused = useIsFocused();
  const activeVideoPlayer = usePlayerStore((s) => Boolean(s.source));
  const renderTabBar = useCallback(
    (props: BottomTabBarProps) => {
      const tabRoute = props.state.routes[props.state.index]?.name;
      // On iOS, keep the 4-tab navigation bar persistently available across pushed sub-pages
      // (Home shortcuts / tools) and hide it ONLY during live/video playback (or explicit room/media player).
      const hidden =
        Platform.OS === 'ios'
          ? activeVideoPlayer ||
            (mainFocused &&
              (tabRoute === 'Media' || tabRoute === 'Rooms') &&
              hiddenByRoute[tabRoute as 'Media' | 'Rooms'])
          : shouldHideTabBar(tabRoute, mainFocused, hiddenByRoute);
      return <MainTabBar {...props} hidden={hidden} />;
    },
    [activeVideoPlayer, mainFocused, hiddenByRoute],
  );
  return (
    <Tab.Navigator
      detachInactiveScreens={false}
      tabBar={renderTabBar}
      screenOptions={MAIN_TAB_SCREEN_OPTIONS}
    >
      <Tab.Screen name="Home" component={HomeTabScreen} options={{ tabBarLabel: '主页' }} />
      <Tab.Screen name="Media" component={MediaTabScreen} options={{ tabBarLabel: '直播' }} />
      <Tab.Screen name="Rooms" component={RoomsTabScreen} options={{ tabBarLabel: '房间' }} />
      <Tab.Screen name="Settings" component={SettingsTabScreen} options={{ tabBarLabel: '设置' }} />
    </Tab.Navigator>
  );
}

const AppTheme = {
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    primary: Palettes.light.tint,
    background: Palettes.light.background,
    card: Palettes.light.surface,
    text: Palettes.light.label,
    border: Palettes.light.hairline,
  },
};

const AppDarkTheme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    primary: Palettes.dark.tint,
    background: Palettes.dark.background,
    card: Palettes.dark.surface,
    text: Palettes.dark.label,
    border: Palettes.dark.hairline,
  },
};

function KeyboardBackBridge() {
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (Keyboard.isVisible()) {
        Keyboard.dismiss();
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, []);
  return null;
}

function PipToggleBridge() {
  const pipAuto = useSettingsStore((s) => s.settings.pip_auto);
  useEffect(() => {
    setPipEnabled(!!pipAuto);
  }, [pipAuto]);

  useEffect(() => {
    return listenPipToggle(() => {
      try {
        const mini = useMiniPlayerStore.getState();
        if (mini.visible && mini.info?.url) {
          useMiniPlayerStore.getState().requestSysToggle();
          return;
        }
        const ps = usePlayerStore.getState();
        if (ps.source?.url && (ps.state === 'playing' || ps.state === 'paused')) {
          ps.setState(ps.state === 'playing' ? 'paused' : 'playing');
        }
      } catch {}
    });
  }, []);

  useEffect(() => {
    return listenPipDenied((reason) => {
      const msg =
        reason === 'appops'
          ? '系统未允许画中画：请到 系统设置 → 应用 → 牙牙消息 → 画中画 中开启'
          : '系统未能进入小窗，请稍后重试';
      showPlatformToast(msg, 'long');
    });
  }, []);
  return null;
}

const GlobalMusicOverlay = React.memo(function GlobalMusicOverlay() {
  const bottomDockVisible = useBottomDockVisible();
  const duo = useDuoLayout();
  const { navMode, ...insets } = useSystemInsets();
  const fullScreenOpen = useMusicPlayerStore((s) => s.fullScreenOpen);
  const fullScreenInitialSheet = useMusicPlayerStore((s) => s.fullScreenInitialSheet);
  const openFullScreen = useMusicPlayerStore((s) => s.openFullScreen);
  const closeFullScreen = useMusicPlayerStore((s) => s.closeFullScreen);
  const [kbVisible, setKbVisible] = useState(false);

  useEffect(() => {
    const s1 = Keyboard.addListener('keyboardDidShow', () => setKbVisible(true));
    const s2 = Keyboard.addListener('keyboardDidHide', () => setKbVisible(false));
    return () => {
      s1.remove();
      s2.remove();
    };
  }, []);

  const miniVisible = useMusicMiniBarVisible({ kbVisible });
  const hasBottomHorizontalDock = bottomDockVisible && duo.railPlacement === 'bottom';
  const bottomOffset = getMiniPlayerBottomOffset(
    insets,
    navMode,
    hasBottomHorizontalDock,
    Platform.OS,
  );

  return (
    <>
      {miniVisible ? (
        <MiniPlayerBar
          bottomOffset={bottomOffset}
          onOpenFullScreen={() => openFullScreen('none')}
        />
      ) : null}
      <FullScreenPlayer
        visible={fullScreenOpen}
        initialSheet={fullScreenInitialSheet}
        onClose={closeFullScreen}
      />
    </>
  );
});

function DuoContentStage({ children }: { children: React.ReactNode }) {
  const duo = useDuoLayout();
  const dockVisible = useBottomDockVisible();
  const stageInsets = computeDuoStageInsets(duo, dockVisible);
  return (
    <View
      style={[
        styles.screenFill,
        stageInsets.left > 0 || stageInsets.right > 0
          ? { paddingLeft: stageInsets.left, paddingRight: stageInsets.right }
          : null,
      ]}
    >
      {children}
    </View>
  );
}

export default function AppNavigator() {
  const navRef = useNavigationContainerRef();

  useEffect(() => {
    const sub = DeviceEventEmitter.addListener('OpenMusicLibrary', () => {
      try {
        if (navRef.isReady()) (navRef as any).navigate('MusicLibraryScreen');
      } catch {}
    });
    return () => sub.remove();
  }, [navRef]);

  const theme = useResolvedTheme();
  const themeSetting = useSettingsStore((state) => state.settings.theme);
  const { reduceMotion } = useAccessibilityPrefs();
  const stackScreenOptions = useMemo(
    () =>
      reduceMotion
        ? {
            ...STACK_SCREEN_OPTIONS,
            transitionSpec: {
              open: STACK_REDUCED_SPEC,
              close: STACK_REDUCED_SPEC,
            },
          }
        : STACK_SCREEN_OPTIONS,
    [reduceMotion],
  );
  const screenBackdrop = useUiStore((state) => state.screenBackdrop);
  const customBgRaw = useSettingsStore(
    (state) => state.settings.customBackgroundFile?.trim() || '',
  );
  const pocketToken = useSettingsStore((state) => state.settings.p48Token);
  const realtimePushEnabled = useSettingsStore((state) =>
    Boolean(state.settings.yaya_realtime_push_enabled),
  );
  const memberBootRef = useRef<Promise<void> | null>(null);
  const pushBootSyncedTokenRef = useRef('');
  const lastPocketTokenRef = useRef<string | undefined>(undefined);

  const handlePushNavigation = useCallback(
    (payload: PushNavigationPayload | null) => {
      if (!payload || !navRef.isReady()) return;
      try {
        if (payload.target === 'flip') {
          (navRef as any).navigate('FlipScreen', { mode: 'view' });
        } else if (payload.target === 'room') {
          (navRef as any).navigate('Main', {
            screen: 'Rooms',
            params: {
              openMemberId: payload.memberId,
              openServerId: payload.serverId,
              openChannelId: payload.channelId,
              openNonce: Date.now(),
            },
          });
        } else if (payload.target === 'pm') {
          if (payload.targetUserId) {
            (navRef as any).navigate('PrivateMessagesScreen', {
              targetUserId: payload.targetUserId,
              targetName: payload.targetName,
              nonce: Date.now(),
            });
          } else {
            (navRef as any).navigate('PrivateMessagesScreen', {});
          }
        } else if (payload.target === 'live') {
          (navRef as any).navigate('Main', {
            screen: 'Media',
            params: {
              mode: 'live',
              playLiveId: payload.liveId || undefined,
              playTitle: payload.liveTitle || undefined,
              playCover: payload.liveCover || undefined,
              playNonce: Date.now(),
            },
          });
        } else if (payload.target === 'settings') {
          (navRef as any).navigate('RealtimeNotifyScreen');
        }
      } catch {}
    },
    [navRef],
  );

  useEffect(() => {
    const offPmUnread = startGlobalPmUnreadSync();
    const offFlipUnread = startGlobalFlipUnreadSync();
    return () => {
      offPmUnread();
      offFlipUnread();
    };
  }, []);

  useEffect(() => {
    const offAutoCache = startFollowedRoomAutoCache();
    const offNav = onPushNavigate((payload) => {
      void consumePendingPushNavigation();
      handlePushNavigation(payload);
    });
    const appSub = AppState.addEventListener('change', (state) => {
      const routeName = getActiveRouteName() || '';
      syncRealtimePushForegroundContext(state === 'active', routeName);
      if (state === 'active') {
        void triggerFollowedRoomAutoCacheSync('foreground');
      }
      if (state === 'active' && useSettingsStore.getState().settings.yaya_realtime_push_enabled) {
        const curTok = String(useSettingsStore.getState().settings.p48Token || '').trim();
        const wasSynced = Boolean(
          curTok && pushBootSyncedTokenRef.current && pushBootSyncedTokenRef.current === curTok,
        );
        void syncRealtimePushOnResume(wasSynced)
          .then((result) => {
            if (result === 'reconciled_stopped') {
              pushBootSyncedTokenRef.current = '';
            }
          })
          .catch(() => {});
      }
    });
    return () => {
      offAutoCache();
      offNav();
      appSub.remove();
    };
  }, [handlePushNavigation]);

  const customBg = useMemo(() => fixDataUriMime(customBgRaw), [customBgRaw]);
  const hasBackground = !!customBg;
  const navTheme = theme === 'dark' ? AppDarkTheme : AppTheme;

  const defaultBg =
    theme === 'dark'
      ? require('../../assets/defaults/bg-dark.jpg')
      : require('../../assets/defaults/bg-light.jpg');
  const bgSource = useMemo(
    () => (hasBackground ? { uri: customBg } : defaultBg),
    [hasBackground, customBg, defaultBg],
  );
  const themed = useMemo(
    () => ({
      ...navTheme,
      colors: { ...navTheme.colors, background: 'transparent', card: 'transparent' },
    }),
    [navTheme],
  );

  const bgScrim = theme === 'dark' ? 'rgba(0,0,0,0.34)' : 'rgba(255,255,255,0.34)';
  const topScrimColors: readonly [string, string, string] = useMemo(
    () =>
      theme === 'dark'
        ? ['rgba(10,11,15,0.82)', 'rgba(10,11,15,0.36)', 'rgba(10,11,15,0)']
        : ['rgba(242,243,247,0.78)', 'rgba(242,243,247,0.32)', 'rgba(242,243,247,0)'],
    [theme],
  );

  useEffect(() => {
    setNativeWindowTheme(theme === 'dark');
    if (Platform.OS === 'ios' && typeof Appearance.setColorScheme === 'function') {
      try {
        Appearance.setColorScheme(themeSetting === 'system' ? 'unspecified' : themeSetting);
      } catch {}
    }
  }, [theme, themeSetting]);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let interactionTask: { cancel?: () => void } | null = null;
    memberBootRef.current = new Promise<void>((resolve) => {
      timer = setTimeout(() => {
        timer = null;
        if (cancelled) {
          resolve();
          return;
        }
        interactionTask = InteractionManager.runAfterInteractions(() => {
          if (cancelled) {
            resolve();
            return;
          }
          ensureMemberData()
            .catch(() => {})
            .finally(resolve);
        });
      }, 2500);
    });
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      interactionTask?.cancel?.();
    };
  }, []);

  useEffect(() => {
    const offGroups = onRoomGroupsMutated(() => {
      scheduleRealtimePushSync();
    });
    const offFollowed = subscribeFollowedIds((_ids, token) => {
      const s = useSettingsStore.getState().settings;
      if (
        token &&
        token === String(s.p48Token || '').trim() &&
        s.yaya_realtime_push_enabled &&
        s.yaya_realtime_push_live &&
        normalizeLivePushScope(s.yaya_realtime_push_live_scope) === 'followed'
      ) {
        scheduleRealtimePushSync();
      }
    });
    return () => {
      offGroups();
      offFollowed();
    };
  }, []);

  useEffect(() => {
    const prev = lastPocketTokenRef.current;
    lastPocketTokenRef.current = pocketToken;
    if (prev !== undefined && prev !== pocketToken) {
      scheduleRealtimePushSync();
    }
  }, [pocketToken]);

  useEffect(() => {
    let active = true;
    const cleanToken = String(pocketToken || '').trim();
    if (!cleanToken || !realtimePushEnabled) {
      pushBootSyncedTokenRef.current = '';
    }
    if (cleanToken)
      void (memberBootRef.current || Promise.resolve())
        .then(() => {
          if (active) return refreshActiveRoomMappings().catch(() => {});
          return undefined;
        })
        .then(() => {
          if (active && realtimePushEnabled && pushBootSyncedTokenRef.current !== cleanToken) {
            return syncRealtimePushService().then((st) => {
              if (active && st) {
                pushBootSyncedTokenRef.current = cleanToken;
              }
              return st;
            });
          }
          return null;
        })
        .then(() => {
          if (active) void triggerFollowedRoomAutoCacheSync('boot');
        })
        .catch(() => {});
    return () => {
      active = false;
    };
  }, [pocketToken, realtimePushEnabled]);

  return (
    <ErrorBoundary>
      <BlurTargetProvider>
        <NavigationContainer
          ref={navRef}
          theme={themed}
          onReady={() => {
            try {
              const name = navRef.getCurrentRoute()?.name;
              if (name) {
                setActiveRouteName(name);
                syncRealtimePushForegroundContext(AppState.currentState === 'active', name);
              }
            } catch {}
            void consumePendingPushNavigation().then((pending) => {
              if (pending) handlePushNavigation(pending);
            });
          }}
          onStateChange={() => {
            if (Keyboard.isVisible()) Keyboard.dismiss();
            try {
              const name = navRef.getCurrentRoute()?.name;
              if (name && name !== getActiveRouteName()) {
                notifyTransitionStart('route', 300);
                setActiveRouteName(name);
                syncRealtimePushForegroundContext(AppState.currentState === 'active', name);
              }
            } catch {}
          }}
        >
          <>
            <BlurTargetSurface>
              {screenBackdrop?.uri ? (
                <View pointerEvents="none" style={StyleSheet.absoluteFill}>
                  <NetworkImage
                    source={{ uri: screenBackdrop.uri }}
                    resizeMode="cover"
                    style={StyleSheet.absoluteFill}
                    fallback={false}
                    fadeDuration={0}
                  />
                  <View
                    pointerEvents="none"
                    style={[StyleSheet.absoluteFill, { backgroundColor: screenBackdrop.scrim }]}
                  />
                </View>
              ) : (
                <View pointerEvents="none" style={StyleSheet.absoluteFill}>
                  <ImageBackground
                    source={bgSource as any}
                    resizeMode="cover"
                    fadeDuration={0}
                    style={StyleSheet.absoluteFill}
                  />
                  <View
                    pointerEvents="none"
                    style={[
                      StyleSheet.absoluteFill,
                      {
                        backgroundColor: hasBackground
                          ? bgScrim
                          : theme === 'dark'
                            ? 'rgba(0,0,0,0.18)'
                            : 'rgba(255,255,255,0.10)',
                      },
                    ]}
                  />
                </View>
              )}
              <TopEdgeScrim topScrimColors={topScrimColors} />

              <Stack.Navigator screenOptions={stackScreenOptions}>
                <Stack.Screen name="Main" component={MainTabs} />
                <Stack.Screen name="LoginScreen" component={LoginStackScreen} />
                <Stack.Screen name="RechargeScreen" component={RechargeStackScreen} />
                <Stack.Screen name="FlipScreen" component={FlipStackScreen} />
                <Stack.Screen name="ProfileScreen" component={ProfileStackScreen} />
                <Stack.Screen name="PhotosScreen" component={PhotosStackScreen} />
                <Stack.Screen name="RoomRadioScreen" component={RoomRadioStackScreen} />
                <Stack.Screen name="OpenLiveScreen" component={OpenLiveStackScreen} />
                <Stack.Screen name="OnMicScreen" component={OnMicStackScreen} />
                <Stack.Screen name="NetfaceScreen" component={NetfaceStackScreen} />
                <Stack.Screen
                  name="PrivateMessagesScreen"
                  component={PrivateMessagesStackScreen}
                />
                <Stack.Screen name="BilibiliLiveScreen" component={BilibiliLiveStackScreen} />
                <Stack.Screen name="MusicLibraryScreen" component={MusicLibraryStackScreen} />
                <Stack.Screen name="DownloadScreen" component={DownloadStackScreen} />
                <Stack.Screen name="UsagePreferences" component={UsagePreferencesStackScreen} />
                <Stack.Screen name="RealtimeNotifyScreen" component={RealtimeNotifyStackScreen} />
                <Stack.Screen name="AutoTasksScreen" component={AutoTasksStackScreen} />
                <Stack.Screen name="StorageCacheScreen" component={StorageCacheStackScreen} />
                <Stack.Screen
                  name="VoiceAsrSettingsScreen"
                  component={VoiceAsrSettingsStackScreen}
                />
                <Stack.Screen name="AboutScreen" component={AboutStackScreen} />
                <Stack.Screen name="DisclaimerScreen" component={DisclaimerStackScreen} />
                <Stack.Screen name="DatabaseScreen" component={DatabaseStackScreen} />
                <Stack.Screen name="MeleeRankScreen" component={MeleeRankStackScreen} />
                <Stack.Screen name="RoomAlbumScreen" component={RoomAlbumStackScreen} />
                <Stack.Screen name="InvoiceScreen" component={InvoiceStackScreen} />
                <Stack.Screen name="TripScheduleScreen" component={TripScheduleStackScreen} />
                <Stack.Screen name="GlobalFeedScreen" component={GlobalFeedStackScreen} />
                <Stack.Screen name="AccountCenterScreen" component={AccountCenterStackScreen} />
                <Stack.Screen
                  name="SocialRelationsScreen"
                  component={SocialRelationsStackScreen}
                />
                {ALLOW_PRESENCE_PROBE ? (
                  <Stack.Screen name="PresenceProbeScreen" component={PresenceProbeStackScreen} />
                ) : null}
              </Stack.Navigator>
              <BottomNavShield theme={theme} />
            </BlurTargetSurface>
            <TopDockHost />
            <BottomDockHost />
            <GlobalMusicOverlay />
            <AppToast />
            <MiniPlayer />
            <PipToggleBridge />
            <KeyboardBackBridge />
          </>
        </NavigationContainer>
        <AppDialogHost />
      </BlurTargetProvider>
    </ErrorBoundary>
  );
}
