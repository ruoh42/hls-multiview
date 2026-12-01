import { nativeTheme } from 'electron';
import type { ThemeMode } from '../shared/types';

const BG = { light: '#ffffff', dark: '#0e0e10' } as const;

export function applyTheme(mode: ThemeMode): void {
  if (nativeTheme.themeSource !== mode) nativeTheme.themeSource = mode;
}

export const themeBackground = (): string => (nativeTheme.shouldUseDarkColors ? BG.dark : BG.light);
