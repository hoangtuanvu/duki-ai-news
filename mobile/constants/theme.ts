import { Platform, StyleSheet } from 'react-native';

export const Colors = {
  bg: '#F9FAFB',
  cardBg: '#FFFFFF',
  inputBg: '#F3F4F6',
  textPrimary: '#111827',
  textSecondary: '#374151',
  textTertiary: '#6B7280',
  textMuted: '#9CA3AF',
  accent: '#6366F1',
  accentLight: 'rgba(99, 102, 241, 0.1)',
  error: '#EF4444',
  success: '#10B981',
  warning: '#F59E0B',
  border: '#F0F0F0',
  borderMed: '#E5E7EB',
} as const;

export const DarkColors = {
  bg: '#1A1A1E',
  cardBg: '#27272A',
  inputBg: '#3F3F46',
  textPrimary: '#F9FAFB',
  textSecondary: '#D1D5DB',
  textTertiary: '#9CA3AF',
  textMuted: '#6B7280',
  accent: '#818CF8',
  accentLight: 'rgba(129, 140, 248, 0.15)',
  error: '#EF4444',
  success: '#22C55E',
  warning: '#F59E0B',
  border: '#3F3F46',
  borderMed: '#52525B',
} as const;

// News-specific design tokens
export const NewsColors = {
  trustHigh: { light: '#1A7F4B', dark: '#22C55E' },
  trustMid: { light: '#B45309', dark: '#F59E0B' },
  trustLow: { light: '#B91C1C', dark: '#EF4444' },
  aiAccent: { light: '#2563EB', dark: '#60A5FA' },
  unseenDot: { light: '#7C3AED', dark: '#A78BFA' },
  articleBg: { light: '#F7F7F5', dark: '#1A1A1E' },
} as const;

export const NewsTypography = {
  feedHeadline: { fontSize: 17, fontWeight: '600' as const, lineHeight: 22 },
  feedSummary: { fontSize: 14, fontWeight: '400' as const, lineHeight: 20 },
  articleBody: { fontSize: 16, fontWeight: '400' as const, lineHeight: 26 },
  articleHeadline: { fontSize: 22, fontWeight: '700' as const, lineHeight: 28 },
  trustLabel: { fontSize: 11, fontWeight: '600' as const, lineHeight: 14 },
  aiLabel: { fontSize: 11, fontWeight: '700' as const, lineHeight: 14 },
} as const;

export const Shadows = {
  card: Platform.select({
    ios: { shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.06, shadowRadius: 4 },
    android: { elevation: 2 },
  }),
  elevated: Platform.select({
    ios: { shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.1, shadowRadius: 8 },
    android: { elevation: 6 },
  }),
} as const;
