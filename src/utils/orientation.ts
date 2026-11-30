import { Platform } from 'react-native';
import * as ScreenOrientation from 'expo-screen-orientation';

/**
 * Restore default app orientation:
 * - On iOS (especially iPhone Duo outer/inner screens), unlock orientation so
 *   the system can freely rotate in both portrait and landscape.
 * - On Android, preserve the existing PORTRAIT_UP default outside fullscreen players.
 */
export function resetDefaultOrientation(): void {
  if (Platform.OS === 'ios') {
    ScreenOrientation.unlockAsync().catch(() => {});
    return;
  }
  ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {});
}

export function lockLandscapeOrientation(): void {
  ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE).catch(() => {});
}

export function unlockOrientation(): void {
  ScreenOrientation.unlockAsync().catch(() => {});
}
