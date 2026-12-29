/**
 * gloCOM - Agent edition inspired palette and design tokens.
 */

import '@/global.css';

import { Platform } from 'react-native';

export const GloColors = {
  blue: '#0082C8',
  blueDark: '#006BA6',
  blueHover: '#0A90D6',
  blueSoft: '#DCEBFF',
  bluePale: '#EFF7FD',
  blueBorder: '#B7DAEE',
  white: '#FFFFFF',
  surface: '#F7F8FA',
  surfaceMuted: '#F3F4F6',
  zebraRow: '#F6F8FA',
  border: '#DCE3E8',
  borderLight: '#E9EEF2',
  text: '#2B343B',
  textSecondary: '#6F7B85',
  textMuted: '#98A3AC',
  online: '#44B944',
  offline: '#9FA7AE',
  amber: '#F2A922',
  danger: '#D9514B',
  success: '#2E9E47',
  avatarGray: '#9FA8B2',
} as const;

export const Colors = {
  light: {
    text: GloColors.text,
    background: GloColors.white,
    backgroundElement: GloColors.surface,
    backgroundSelected: GloColors.blueSoft,
    textSecondary: GloColors.textSecondary,
  },
  dark: {
    text: GloColors.text,
    background: GloColors.white,
    backgroundElement: GloColors.surface,
    backgroundSelected: GloColors.blueSoft,
    textSecondary: GloColors.textSecondary,
  },
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

export const Fonts = Platform.select({
  ios: {
    sans: 'system-ui',
    serif: 'ui-serif',
    rounded: 'ui-rounded',
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: "'Segoe UI', -apple-system, BlinkMacSystemFont, 'Helvetica Neue', Arial, sans-serif",
    serif: 'Georgia, serif',
    rounded: "'Segoe UI', -apple-system, BlinkMacSystemFont, sans-serif",
    mono: "'Cascadia Code', Consolas, monospace",
  },
});

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const BottomTabInset = Platform.select({ ios: 50, android: 80 }) ?? 0;
export const MaxContentWidth = 800;
