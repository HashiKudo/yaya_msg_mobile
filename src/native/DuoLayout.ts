import { NativeEventEmitter, NativeModules, Platform } from 'react-native';

export interface DuoRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DuoEdgeInsets {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export type DuoVerticalBarEdge = 'none' | 'leading' | 'trailing';
export type DuoHingeStatus = 'unknown' | 'closed' | 'partiallyOpen' | 'fullyOpen';

export interface DuoVerticalBarMetrics {
  edge: DuoVerticalBarEdge;
  x: number;
  y: number;
  width: number;
  height: number;
  stripInset: number;
}

export interface DuoNativeMetrics {
  width: number;
  height: number;
  safeArea: DuoEdgeInsets;
  contentSafeArea?: DuoEdgeInsets;
  topBar: {
    top: number;
    left: number;
    right: number;
  };
  bottomBar: {
    bottom: number;
    left: number;
    right: number;
  };
  verticalBar?: DuoVerticalBarMetrics;
  verticalBarEdge: DuoVerticalBarEdge;
  hingeStatus: DuoHingeStatus;
  hingeAngle: number;
  occlusions: DuoRect[];
  divisions: DuoRect[];
}

interface DuoLayoutNativeModule {
  getMetrics?: () => Promise<DuoNativeMetrics>;
  triggerSelectionHaptic?: () => void;
}

const nativeMod: DuoLayoutNativeModule | undefined =
  Platform.OS === 'ios'
    ? ((NativeModules as Record<string, unknown>)?.DuoLayoutModule as
        | DuoLayoutNativeModule
        | undefined)
    : undefined;

const emitter =
  Platform.OS === 'ios' && nativeMod ? new NativeEventEmitter(nativeMod as any) : null;

export function isDuoLayoutNativeAvailable(): boolean {
  return Platform.OS === 'ios' && !!nativeMod;
}

export async function getDuoNativeMetrics(): Promise<DuoNativeMetrics | null> {
  if (!nativeMod?.getMetrics) return null;
  try {
    return await nativeMod.getMetrics();
  } catch {
    return null;
  }
}

export function subscribeDuoNativeMetrics(
  listener: (metrics: DuoNativeMetrics) => void,
): () => void {
  if (!emitter) return () => {};
  const sub = emitter.addListener('DuoLayout:change', (payload: DuoNativeMetrics) => {
    if (payload && typeof payload === 'object') {
      listener(payload);
    }
  });
  return () => sub.remove();
}

export function triggerDuoSelectionHaptic(): void {
  try {
    nativeMod?.triggerSelectionHaptic?.();
  } catch {}
}
