import {
  colors,
  elevation,
  font,
  motion,
  pressScale,
  radius,
  space,
  springs,
  touchTarget,
  type ColorScheme,
} from '@fitcraft/ui-tokens';
import Storage from '@/lib/kv';
import { createContext, createElement, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';

export type SchemeName = 'light' | 'dark';
/** Kept so older settings still read; the app has one dark theme. */
export type ThemePreference = 'dark' | 'light' | 'system';

export interface Theme {
  scheme: SchemeName;
  colors: ColorScheme;
  space: typeof space;
  radius: typeof radius;
  font: typeof font;
  touchTarget: number;
  motion: typeof motion;
  springs: typeof springs;
  pressScale: number;
  elevation: typeof elevation;
}

const make = (scheme: SchemeName): Theme => ({
  scheme,
  colors: colors[scheme],
  space,
  radius,
  font,
  touchTarget,
  motion,
  springs,
  pressScale,
  elevation,
});

const themes: Record<SchemeName, Theme> = { light: make('light'), dark: make('dark') };

const STORAGE_KEY = 'fitcraft.themePreference';

function readPreference(): ThemePreference {
  try {
    const v = Storage.getItemSync(STORAGE_KEY);
    return v === 'light' || v === 'system' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';
  }
}

interface ThemeContextValue {
  theme: Theme;
  preference: ThemePreference;
  setPreference: (p: ThemePreference) => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: themes.dark,
  preference: 'system',
  setPreference: () => undefined,
});

export function AppThemeProvider({ children }: { children: ReactNode }) {
  const system = useColorScheme();
  const [preference, setPref] = useState<ThemePreference>(readPreference);

  const setPreference = useCallback((p: ThemePreference) => {
    setPref(p);
    try {
      Storage.setItemSync(STORAGE_KEY, p);
    } catch {
      // Preference is a convenience; failing to persist it is not an error for the member.
    }
  }, []);

  // Slate Glass is a single dark theme; the stored preference no longer changes the look.
  void system;
  const scheme: SchemeName = 'dark';
  const value = useMemo(() => ({ theme: themes[scheme], preference, setPreference }), [scheme, preference, setPreference]);
  return createElement(ThemeContext.Provider, { value }, children);
}

/** The active theme. */
export function useTheme(): Theme {
  return useContext(ThemeContext).theme;
}

/** Read and change the member's light/dark preference. */
export function useThemePreference() {
  const { preference, setPreference } = useContext(ThemeContext);
  return { preference, setPreference };
}

export { space, radius, font, touchTarget };

/** Modal backdrop for callers outside the theme; prefer `useTheme().colors.scrim`. */
export const scrim = colors.dark.scrim;
