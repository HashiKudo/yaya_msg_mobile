import React from 'react';
import { Platform, requireNativeComponent, StyleSheet, UIManager, type ViewStyle } from 'react-native';

export interface NativeSheetDetentProps {
  detentHeight: number;
  theme?: 'light' | 'dark';
  grabberVisible?: boolean;
  style?: ViewStyle;
}

const COMPONENT_NAME = 'NativeSheetDetent';

let cachedComponent: React.ComponentType<NativeSheetDetentProps> | null | undefined;

function getNativeSheetDetentComponent(): React.ComponentType<NativeSheetDetentProps> | null {
  if (cachedComponent !== undefined) return cachedComponent;
  if (Platform.OS !== 'ios') {
    cachedComponent = null;
    return null;
  }
  try {
    if (!UIManager.getViewManagerConfig?.(COMPONENT_NAME)) {
      cachedComponent = null;
      return null;
    }
    cachedComponent = requireNativeComponent<NativeSheetDetentProps>(COMPONENT_NAME);
  } catch {
    cachedComponent = null;
  }
  return cachedComponent;
}

export const NativeSheetDetent = React.memo(function NativeSheetDetent({
  detentHeight,
  theme = 'light',
  grabberVisible = true,
}: Omit<NativeSheetDetentProps, 'style'>) {
  const NativeComp = getNativeSheetDetentComponent();
  if (!NativeComp) return null;
  return (
    <NativeComp
      detentHeight={detentHeight}
      theme={theme}
      grabberVisible={grabberVisible}
      style={styles.hidden}
    />
  );
});

const styles = StyleSheet.create({
  hidden: {
    position: 'absolute',
    width: 0,
    height: 0,
    opacity: 0,
  },
});
