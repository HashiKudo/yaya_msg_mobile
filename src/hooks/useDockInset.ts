import { useMiniPlayerStore } from '../store/miniPlayerStore';
import { useDuoLayout } from './useDuoLayout';

const TAB_BAR_SPACE = 76;
const MINI_PLAYER_SPACE = 78;

export function useDockInset(base = 24, hasDock = true): number {
  const miniVisible = useMiniPlayerStore((s) => s.visible);
  const { railPlacement } = useDuoLayout();
  const bottomDockPresent = hasDock && railPlacement === 'bottom';
  return base + (bottomDockPresent ? TAB_BAR_SPACE : 0) + (miniVisible ? MINI_PLAYER_SPACE : 0);
}
