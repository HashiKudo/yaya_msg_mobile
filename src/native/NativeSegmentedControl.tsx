import React from 'react';
import {
  Platform,
  requireNativeComponent,
  UIManager,
  type NativeSyntheticEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

export interface NativeSegmentedChangeEvent {
  selectedIndex: number;
}

export interface NativeSegmentedControlProps {
  values: string[];
  selectedIndex: number;
  tintColorHex?: string;
  theme?: 'light' | 'dark';
  fontSize?: number;
  apportionWidths?: boolean;
  onSegmentChange?: (event: NativeSyntheticEvent<NativeSegmentedChangeEvent>) => void;
  style?: StyleProp<ViewStyle>;
}

const COMPONENT_NAME = 'NativeSegmentedControl';

let cachedComponent: React.ComponentType<NativeSegmentedControlProps> | null | undefined;

export function isNativeSegmentedControlAvailable(): boolean {
  if (Platform.OS !== 'ios') return false;
  try {
    return Boolean(UIManager.getViewManagerConfig?.(COMPONENT_NAME));
  } catch {
    return false;
  }
}

export function getNativeSegmentedControl(): React.ComponentType<NativeSegmentedControlProps> | null {
  if (cachedComponent !== undefined) return cachedComponent;
  if (!isNativeSegmentedControlAvailable()) {
    cachedComponent = null;
    return null;
  }
  try {
    cachedComponent = requireNativeComponent<NativeSegmentedControlProps>(COMPONENT_NAME);
  } catch {
    cachedComponent = null;
  }
  return cachedComponent;
}
