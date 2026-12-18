import React, { createContext, useEffect, useRef, useSyncExternalStore } from 'react';
import { AppTabBar, type TabBarItem } from './AppTabBar';
import { DuoVerticalBar } from './DuoVerticalBar';
import { FloatingTopDockBar, type TopDockEntry } from './FloatingTopDockBar';
import { useDuoLayout } from '../hooks/useDuoLayout';
import {
  configureNativeTabBar,
  hideNativeTabBar,
  isNativeTabBarAvailable,
  subscribeNativeTabBarSelect,
} from '../native/NativeTabBar';
import { useMusicPlayerStore } from '../store/musicPlayerStore';
import { usePalette } from '../theme';

export interface VerticalBarActionMetrics {
  size: number;
  iconSize?: number;
}

export const VerticalBarActionContext = createContext<VerticalBarActionMetrics | null>(null);

export interface BottomDockState {
  items: TabBarItem[];
  activeKey: string;
  onSelect: (key: string) => void;
  hidden: boolean;
}

let bottomDockState: BottomDockState | null = null;
let bottomDockOwnerId: string | null = null;
const bottomListeners = new Set<() => void>();

export function setBottomDockState(next: BottomDockState | null, ownerId?: string) {
  if (next === null) {
    if (ownerId && bottomDockOwnerId && bottomDockOwnerId !== ownerId) {
      return;
    }
    if (bottomDockState === null) return;
    bottomDockState = null;
    bottomDockOwnerId = null;
    for (const listener of bottomListeners) listener();
    return;
  }
  if (
    bottomDockState &&
    bottomDockState.activeKey === next.activeKey &&
    bottomDockState.hidden === next.hidden &&
    bottomDockState.onSelect === next.onSelect &&
    bottomDockState.items.length === next.items.length &&
    bottomDockState.items.every(
      (it, i) =>
        it.key === next.items[i].key &&
        it.label === next.items[i].label &&
        it.badgeDot === next.items[i].badgeDot,
    )
  ) {
    if (ownerId) bottomDockOwnerId = ownerId;
    return;
  }
  bottomDockState = next;
  if (ownerId) bottomDockOwnerId = ownerId;
  for (const listener of bottomListeners) listener();
}

function subscribeBottomDock(listener: () => void) {
  bottomListeners.add(listener);
  return () => {
    bottomListeners.delete(listener);
  };
}

function getBottomDockSnapshot() {
  return bottomDockState;
}

export function useBottomDockVisible(): boolean {
  const state = useSyncExternalStore(
    subscribeBottomDock,
    getBottomDockSnapshot,
    getBottomDockSnapshot,
  );
  return Boolean(state && !state.hidden);
}

interface VerticalNodeEntry {
  id: string;
  node: React.ReactNode;
  separate?: boolean;
}

const topDockMap = new Map<string, TopDockEntry>();
let topDockSnapshot: TopDockEntry[] = [];
let lastActiveTopDock: TopDockEntry | null = null;
const topListeners = new Set<() => void>();

function emitTopDock() {
  topDockSnapshot = Array.from(topDockMap.values());
  if (topDockSnapshot.length > 0) {
    lastActiveTopDock = topDockSnapshot[topDockSnapshot.length - 1];
  }
  for (const listener of topListeners) listener();
}

export function setTopDockEntry(id: string, entry: TopDockEntry) {
  topDockMap.set(id, entry);
  emitTopDock();
}

export function removeTopDockEntry(id: string) {
  if (topDockMap.delete(id)) emitTopDock();
}

function subscribeTopDock(listener: () => void) {
  topListeners.add(listener);
  return () => {
    topListeners.delete(listener);
  };
}

function getTopDockSnapshot() {
  return topDockSnapshot;
}

const verticalToolbarMap = new Map<string, { node: React.ReactNode; separate?: boolean }>();
let verticalToolbarSnapshot: VerticalNodeEntry[] = [];
const verticalToolbarListeners = new Set<() => void>();

function emitVerticalToolbar() {
  verticalToolbarSnapshot = Array.from(verticalToolbarMap, ([id, entry]) => ({
    id,
    node: entry.node,
    separate: entry.separate,
  }));
  for (const listener of verticalToolbarListeners) listener();
}

export function setVerticalToolbarEntry(
  id: string,
  node: React.ReactNode,
  options?: { separate?: boolean },
) {
  verticalToolbarMap.set(id, { node, separate: options?.separate });
  emitVerticalToolbar();
}

export function removeVerticalToolbarEntry(id: string) {
  if (verticalToolbarMap.delete(id)) emitVerticalToolbar();
}

function subscribeVerticalToolbar(listener: () => void) {
  verticalToolbarListeners.add(listener);
  return () => {
    verticalToolbarListeners.delete(listener);
  };
}

function getVerticalToolbarSnapshot() {
  return verticalToolbarSnapshot;
}

export interface VerticalBackAction {
  icon?: string;
  iconColor?: string;
  onPress: () => void;
  accessibilityLabel: string;
}

interface VerticalBackEntry {
  id: string;
  action: VerticalBackAction;
}

const verticalBackMap = new Map<string, VerticalBackAction>();
let verticalBackSnapshot: VerticalBackEntry[] = [];
const verticalBackListeners = new Set<() => void>();

function emitVerticalBack() {
  verticalBackSnapshot = Array.from(verticalBackMap, ([id, action]) => ({ id, action }));
  for (const listener of verticalBackListeners) listener();
}

export function setVerticalBackEntry(id: string, action: VerticalBackAction) {
  verticalBackMap.set(id, action);
  emitVerticalBack();
}

export function removeVerticalBackEntry(id: string) {
  if (verticalBackMap.delete(id)) emitVerticalBack();
}

function subscribeVerticalBack(listener: () => void) {
  verticalBackListeners.add(listener);
  return () => {
    verticalBackListeners.delete(listener);
  };
}

function getVerticalBackSnapshot() {
  return verticalBackSnapshot;
}

const verticalModeMap = new Map<string, React.ReactNode>();
let verticalModeSnapshot: VerticalNodeEntry[] = [];
const verticalModeListeners = new Set<() => void>();

function emitVerticalMode() {
  verticalModeSnapshot = Array.from(verticalModeMap, ([id, node]) => ({ id, node }));
  for (const listener of verticalModeListeners) listener();
}

export function setVerticalModeEntry(id: string, node: React.ReactNode) {
  verticalModeMap.set(id, node);
  emitVerticalMode();
}

export function removeVerticalModeEntry(id: string) {
  if (verticalModeMap.delete(id)) emitVerticalMode();
}

function subscribeVerticalMode(listener: () => void) {
  verticalModeListeners.add(listener);
  return () => {
    verticalModeListeners.delete(listener);
  };
}

function getVerticalModeSnapshot() {
  return verticalModeSnapshot;
}

export const BottomDockHost = React.memo(function BottomDockHost() {
  const duo = useDuoLayout();
  const palette = usePalette();
  const musicFullScreenOpen = useMusicPlayerStore((s) => s.fullScreenOpen);
  const useNativeTabBar = isNativeTabBarAvailable();
  const state = useSyncExternalStore(
    subscribeBottomDock,
    getBottomDockSnapshot,
    getBottomDockSnapshot,
  );
  const toolbarEntries = useSyncExternalStore(
    subscribeVerticalToolbar,
    getVerticalToolbarSnapshot,
    getVerticalToolbarSnapshot,
  );
  const backEntries = useSyncExternalStore(
    subscribeVerticalBack,
    getVerticalBackSnapshot,
    getVerticalBackSnapshot,
  );
  const modeEntries = useSyncExternalStore(
    subscribeVerticalMode,
    getVerticalModeSnapshot,
    getVerticalModeSnapshot,
  );

  const onSelectRef = useRef(state?.onSelect);
  onSelectRef.current = state?.onSelect;

  useEffect(() => {
    if (!useNativeTabBar) return;
    return subscribeNativeTabBarSelect((key) => {
      onSelectRef.current?.(key);
    });
  }, [useNativeTabBar]);

  const lastNativeSigRef = useRef('');
  useEffect(() => {
    if (!useNativeTabBar) return;
    if (!state || state.items.length === 0) {
      if (lastNativeSigRef.current !== 'HIDDEN') {
        lastNativeSigRef.current = 'HIDDEN';
        hideNativeTabBar();
      }
      return;
    }
    const hiddenNow = state.hidden || musicFullScreenOpen;
    const themeNow = palette.name === 'dark' ? 'dark' : 'light';
    const sig = `${state.activeKey}|${hiddenNow ? 1 : 0}|${palette.tint}|${themeNow}|${state.items
      .map((it) => `${it.key}:${it.label}:${it.badgeDot ? 1 : 0}`)
      .join(',')}`;
    if (lastNativeSigRef.current === sig) return;
    lastNativeSigRef.current = sig;
    configureNativeTabBar({
      items: state.items.map((it) => ({
        key: it.key,
        label: it.label,
        badgeDot: it.badgeDot,
      })),
      activeKey: state.activeKey,
      hidden: hiddenNow,
      tintColor: palette.tint,
      theme: themeNow,
    });
  }, [useNativeTabBar, state, musicFullScreenOpen, palette.tint, palette.name]);

  if (duo.railPlacement !== 'bottom') {
    const activeBack = backEntries.length > 0 ? backEntries[backEntries.length - 1].action : null;
    const activeMode = modeEntries.length > 0 ? modeEntries[modeEntries.length - 1].node : null;
    return (
      <DuoVerticalBar
        dockState={state}
        toolbarEntries={toolbarEntries}
        backAction={activeBack}
        modeAction={activeMode}
        hideTabsForNative={useNativeTabBar}
      />
    );
  }

  if (useNativeTabBar) {
    return null;
  }

  return state ? (
    <AppTabBar
      items={state.items}
      activeKey={state.activeKey}
      onSelect={state.onSelect}
      hidden={state.hidden}
    />
  ) : null;
});

export const TopDockHost = React.memo(function TopDockHost() {
  const entries = useSyncExternalStore(subscribeTopDock, getTopDockSnapshot, getTopDockSnapshot);
  const active = entries[entries.length - 1] ?? null;
  if (active) {
    return <FloatingTopDockBar entry={active} />;
  }
  if (lastActiveTopDock) {
    return <FloatingTopDockBar entry={{ ...lastActiveTopDock, hidden: true }} />;
  }
  return null;
});
