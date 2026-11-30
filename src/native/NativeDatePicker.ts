import { NativeModules, Platform } from 'react-native';

interface NativeDatePickerSpec {
  open(initialYmd: string | null): Promise<string | null>;
}

const NativeDatePicker: NativeDatePickerSpec | undefined =
  Platform.OS === 'ios' ? NativeModules.NativeDatePicker : undefined;

export function isNativeDatePickerAvailable(): boolean {
  return Platform.OS === 'ios' && typeof NativeDatePicker?.open === 'function';
}

/**
 * Presents iOS native inline UIDatePicker sheet and resolves to 'YYYY-MM-DD' or null if cancelled.
 */
export async function openNativeDatePicker(initialYmd?: string): Promise<string | null> {
  if (!isNativeDatePickerAvailable()) return null;
  try {
    const picked = await NativeDatePicker!.open(initialYmd || null);
    return typeof picked === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(picked) ? picked : null;
  } catch {
    return null;
  }
}
