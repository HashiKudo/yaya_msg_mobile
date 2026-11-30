import { NativeEventEmitter, NativeModules, Platform } from 'react-native';

export interface NativeTabBarItemSpec {
  key: string;
  label: string;
  sfSymbol?: string;
  badgeDot?: boolean;
}

interface NativeTabBarModuleSpec {
  configure(
    items: NativeTabBarItemSpec[],
    activeKey: string,
    hidden: boolean,
    tintColor: string | null,
    theme: 'light' | 'dark',
  ): void;
  hide(): void;
  getConstants?(): { available?: boolean };
  available?: boolean;
}

const NativeTabBarMod: NativeTabBarModuleSpec | undefined =
  Platform.OS === 'ios' ? NativeModules.NativeTabBar : undefined;

const emitter = NativeTabBarMod ? new NativeEventEmitter(NativeTabBarMod as any) : null;

export function isNativeTabBarAvailable(): boolean {
  if (Platform.OS !== 'ios' || !NativeTabBarMod) return false;
  const consts =
    typeof NativeTabBarMod.getConstants === 'function'
      ? NativeTabBarMod.getConstants()
      : NativeTabBarMod;
  return Boolean(consts?.available && typeof NativeTabBarMod.configure === 'function');
}

export function configureNativeTabBar(params: {
  items: NativeTabBarItemSpec[];
  activeKey: string;
  hidden: boolean;
  tintColor?: string;
  theme: 'light' | 'dark';
}) {
  if (!isNativeTabBarAvailable()) return;
  NativeTabBarMod!.configure(
    params.items,
    params.activeKey,
    params.hidden,
    params.tintColor ?? null,
    params.theme,
  );
}

export function hideNativeTabBar() {
  if (!isNativeTabBarAvailable()) return;
  NativeTabBarMod!.hide();
}

export function subscribeNativeTabBarSelect(listener: (key: string) => void): () => void {
  if (!emitter || !isNativeTabBarAvailable()) return () => {};
  const sub = emitter.addListener('NativeTabBar:select', (payload: { key?: string } | null) => {
    if (payload?.key) listener(payload.key);
  });
  return () => sub.remove();
}
