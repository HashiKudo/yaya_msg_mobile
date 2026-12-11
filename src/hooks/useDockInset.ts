import { Platform } from 'react-native';
import { useMiniPlayerStore } from '../store/miniPlayerStore';
import { computeDockInset } from '../utils/safeAreaLayout';
import { useDuoLayout } from './useDuoLayout';
import { useSystemInsets } from './useSafeAreaInsets';
import { useMusicMiniBarVisible } from './useMusicMiniBarVisible';

export function useDockInset(base = 24, hasDock = true, routeName?: string): number {
  const { navMode, ...insets } = useSystemInsets();
  const videoMiniVisible = useMiniPlayerStore((s) => s.visible);
  const musicMiniVisible = useMusicMiniBarVisible({ routeName });
  const { railPlacement } = useDuoLayout();
  const bottomDockPresent = hasDock && railPlacement === 'bottom';
  return computeDockInset({
    insets,
    navMode,
    platform: Platform.OS,
    base,
    hasDock: bottomDockPresent,
    videoMiniVisible,
    musicMiniVisible,
  });
}
