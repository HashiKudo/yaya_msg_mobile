import React, { createContext, useContext } from 'react';

/**
 * Tracks whether the current subtree is rendered on top of an iOS Liquid Glass
 * modal/sheet/popover backdrop. Nested controls read this flag to avoid stacking
 * Liquid Glass on top of Liquid Glass (Apple HIG / iOS 26+ Liquid Glass rule).
 */
const GlassBackdropContext = createContext(false);

export function GlassBackdropProvider({
  value = true,
  children,
}: {
  value?: boolean;
  children: React.ReactNode;
}) {
  return <GlassBackdropContext.Provider value={value}>{children}</GlassBackdropContext.Provider>;
}

export function useInsideGlassBackdrop(): boolean {
  return useContext(GlassBackdropContext);
}
