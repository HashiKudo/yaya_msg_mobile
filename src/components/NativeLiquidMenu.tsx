import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  Platform,
  Pressable,
  requireNativeComponent,
  UIManager,
  View,
  type NativeSyntheticEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import {
  LiquidGlassPopoverMenu,
  measureAnchorRect,
  type LiquidGlassPopoverMenuItem,
  type PopoverAnchorRect,
} from './LiquidGlassPopoverMenu';
import { usePalette } from '../theme';

export interface NativeLiquidMenuItem {
  key: string;
  label: string;
  subtitle?: string;
  icon?: string;
  selected?: boolean;
  danger?: boolean;
  disabled?: boolean;
  section?: string;
  onPress?: () => void;
  children?: NativeLiquidMenuItem[];
}

interface SerializedNativeMenuItem {
  key: string;
  label: string;
  subtitle?: string;
  icon?: string;
  selected?: boolean;
  danger?: boolean;
  disabled?: boolean;
  section?: string;
  children?: SerializedNativeMenuItem[];
}

interface NativeLiquidMenuSelectEvent {
  key?: string;
}

interface NativeLiquidMenuTriggerNativeProps {
  menuTitle?: string;
  items: SerializedNativeMenuItem[];
  theme?: 'light' | 'dark';
  disabled?: boolean;
  /** Uses UIButton.Configuration.glass() directly on iOS 26+ for authentic native glass-to-menu morphing. */
  nativeGlass?: boolean;
  /** Fixed corner radius for nativeGlass; omit or <= 0 for capsule. */
  glassCornerRadius?: number;
  /** Optional tint color for nativeGlass. */
  glassTintColor?: string;
  onSelectItem?: (event: NativeSyntheticEvent<NativeLiquidMenuSelectEvent>) => void;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  children?: React.ReactNode;
}

const COMPONENT_NAME = 'NativeLiquidMenuTrigger';

let cachedNativeComp: React.ComponentType<NativeLiquidMenuTriggerNativeProps> | null | undefined;

export function isNativeLiquidMenuAvailable(): boolean {
  if (Platform.OS !== 'ios') return false;
  try {
    return !!UIManager.getViewManagerConfig?.(COMPONENT_NAME);
  } catch {
    return false;
  }
}

function getNativeLiquidMenuComponent(): React.ComponentType<NativeLiquidMenuTriggerNativeProps> | null {
  if (cachedNativeComp !== undefined) return cachedNativeComp;
  if (!isNativeLiquidMenuAvailable()) {
    cachedNativeComp = null;
    return null;
  }
  try {
    cachedNativeComp = requireNativeComponent<NativeLiquidMenuTriggerNativeProps>(COMPONENT_NAME);
  } catch {
    cachedNativeComp = null;
  }
  return cachedNativeComp;
}

function serializeMenuItems(
  items: NativeLiquidMenuItem[],
  handlerMap: Map<string, () => void>,
): SerializedNativeMenuItem[] {
  const out: SerializedNativeMenuItem[] = [];
  for (const item of items) {
    if (!item || !item.label) continue;
    if (item.onPress) {
      handlerMap.set(item.key, item.onPress);
    }
    const serialized: SerializedNativeMenuItem = {
      key: item.key,
      label: item.label,
    };
    if (item.subtitle) serialized.subtitle = item.subtitle;
    if (item.icon) serialized.icon = item.icon;
    if (item.selected) serialized.selected = true;
    if (item.danger) serialized.danger = true;
    if (item.disabled) serialized.disabled = true;
    if (item.section) serialized.section = item.section;
    if (item.children && item.children.length > 0) {
      serialized.children = serializeMenuItems(item.children, handlerMap);
    }
    out.push(serialized);
  }
  return out;
}

function flattenForPopoverFallback(
  items: NativeLiquidMenuItem[],
  closeMenu: () => void,
): LiquidGlassPopoverMenuItem[] {
  const out: LiquidGlassPopoverMenuItem[] = [];
  for (const item of items) {
    if (!item || !item.label) continue;
    if (item.children && item.children.length > 0) {
      for (const child of item.children) {
        if (!child || !child.label) continue;
        out.push({
          key: child.key,
          label: `${item.label} · ${child.label}`,
          subtitle: child.subtitle,
          icon: child.icon || item.icon,
          selected: child.selected,
          danger: child.danger,
          disabled: child.disabled,
          onPress: () => {
            closeMenu();
            child.onPress?.();
          },
        });
      }
      continue;
    }
    out.push({
      key: item.key,
      label: item.label,
      subtitle: item.subtitle,
      icon: item.icon,
      selected: item.selected,
      danger: item.danger,
      disabled: item.disabled,
      onPress: () => {
        closeMenu();
        item.onPress?.();
      },
    });
  }
  return out;
}

export interface NativeLiquidMenuTriggerProps {
  items: NativeLiquidMenuItem[];
  menuTitle?: string;
  /** Optional metadata used when this trigger overflows into DuoVerticalBar's `•••` menu. */
  overflowLabel?: string;
  overflowIcon?: string;
  disabled?: boolean;
  /** Uses native UIButton.Configuration.glass() on iOS 26+ (no nested LiquidGlassView needed). */
  nativeGlass?: boolean;
  /** Fixed corner radius when nativeGlass is enabled; omit for capsule. */
  glassCornerRadius?: number;
  /** Optional tint color when nativeGlass is enabled. */
  glassTintColor?: string;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  /** Fallback popover options (Android / pre-rebuild iOS). */
  fallbackWidth?: number;
  fallbackAlign?: 'left' | 'right' | 'center';
  fallbackPlacement?: 'auto' | 'below' | 'above';
  children: React.ReactNode;
}

/**
 * Genuine UIKit native `UIMenu` trigger (`UIButton.showsMenuAsPrimaryAction = true`) on iOS.
 * Provides authentic iOS 26/27 Liquid Glass menu morphing, drag-to-scrub selection highlighting,
 * native SF Symbols, `.on` checkmarks, inline dividers, subtitles, and nested submenus.
 *
 * Automatically falls back to `LiquidGlassPopoverMenu` on Android (or if native binary hasn't
 * been rebuilt yet).
 */
export const NativeLiquidMenuTrigger: React.FC<NativeLiquidMenuTriggerProps> & {
  isNativeLiquidMenuTrigger?: boolean;
} = ({
  items,
  menuTitle = '',
  disabled = false,
  nativeGlass = false,
  glassCornerRadius,
  glassTintColor,
  style,
  accessibilityLabel,
  fallbackWidth = 224,
  fallbackAlign = 'right',
  fallbackPlacement = 'auto',
  children,
}) => {
  const palette = usePalette();
  const NativeComp = getNativeLiquidMenuComponent();
  const [fallbackOpen, setFallbackOpen] = useState(false);
  const [fallbackAnchor, setFallbackAnchor] = useState<PopoverAnchorRect | null>(null);
  const fallbackRef = useRef<View>(null);

  const { serializedItems, handlerMap } = useMemo(() => {
    const map = new Map<string, () => void>();
    const serialized = serializeMenuItems(items, map);
    return { serializedItems: serialized, handlerMap: map };
  }, [items]);

  const handlerMapRef = useRef(handlerMap);
  handlerMapRef.current = handlerMap;

  const handleSelectNative = useCallback(
    (event: NativeSyntheticEvent<NativeLiquidMenuSelectEvent>) => {
      const key = event?.nativeEvent?.key;
      if (!key) return;
      const fn = handlerMapRef.current.get(key);
      if (fn) fn();
    },
    [],
  );

  const openFallback = useCallback(() => {
    if (disabled || items.length === 0) return;
    measureAnchorRect(fallbackRef.current, (rect) => {
      setFallbackAnchor(rect);
      setFallbackOpen(true);
    });
  }, [disabled, items.length]);

  const closeFallback = useCallback(() => {
    setFallbackOpen(false);
  }, []);

  const fallbackItems = useMemo(
    () => (NativeComp ? [] : flattenForPopoverFallback(items, closeFallback)),
    [NativeComp, closeFallback, items],
  );

  if (NativeComp) {
    return (
      <NativeComp
        menuTitle={menuTitle}
        items={serializedItems}
        theme={palette.name === 'dark' ? 'dark' : 'light'}
        disabled={disabled || serializedItems.length === 0}
        nativeGlass={nativeGlass}
        glassCornerRadius={glassCornerRadius}
        glassTintColor={glassTintColor}
        onSelectItem={handleSelectNative}
        accessibilityLabel={accessibilityLabel}
        style={style}
      >
        {children}
      </NativeComp>
    );
  }

  return (
    <View ref={fallbackRef} collapsable={false} style={style}>
      <Pressable
        disabled={disabled || items.length === 0}
        onPress={openFallback}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
      >
        <View pointerEvents="none">{children}</View>
      </Pressable>
      <LiquidGlassPopoverMenu
        visible={fallbackOpen}
        onClose={closeFallback}
        anchor={fallbackAnchor}
        title={menuTitle || undefined}
        align={fallbackAlign}
        placement={fallbackPlacement}
        width={fallbackWidth}
        items={fallbackItems}
      />
    </View>
  );
};

NativeLiquidMenuTrigger.displayName = 'NativeLiquidMenuTrigger';
NativeLiquidMenuTrigger.isNativeLiquidMenuTrigger = true;
