import { NativeModules, Platform } from 'react-native';

interface LocalReminderNative {
  scheduleReminder(id: string, triggerAtMs: number, title: string, body: string): Promise<boolean>;
  cancelReminder(id: string): Promise<boolean>;
  cancelAllReminders(): Promise<boolean>;
}

const nativeMod: LocalReminderNative | undefined = NativeModules.LocalReminder;

const isSupportedPlatform = Platform.OS === 'android' || Platform.OS === 'ios';

export const isLocalReminderAvailable = isSupportedPlatform && Boolean(nativeMod);

export async function scheduleLocalReminder(
  id: string,
  triggerAtMs: number,
  title: string,
  body: string,
): Promise<boolean> {
  if (!isSupportedPlatform || !nativeMod?.scheduleReminder) return false;
  return Boolean(await nativeMod.scheduleReminder(id, triggerAtMs, title, body));
}

export async function cancelLocalReminder(id: string): Promise<boolean> {
  if (!isSupportedPlatform || !nativeMod?.cancelReminder) return false;
  return Boolean(await nativeMod.cancelReminder(id));
}

export async function cancelAllLocalReminders(): Promise<boolean> {
  if (!isSupportedPlatform || !nativeMod?.cancelAllReminders) return false;
  return Boolean(await nativeMod.cancelAllReminders());
}
