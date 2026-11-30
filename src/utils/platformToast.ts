import { Platform, ToastAndroid } from 'react-native';
import { useUiStore } from '../store';

export function showPlatformToast(message: string, duration: 'short' | 'long' = 'short'): void {
  if (!message) return;
  if (Platform.OS === 'android' && ToastAndroid?.show) {
    ToastAndroid.show(message, duration === 'long' ? ToastAndroid.LONG : ToastAndroid.SHORT);
    return;
  }
  useUiStore.getState().showToast(message);
}
