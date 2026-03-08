import React, { createContext, useContext, useEffect, useState } from 'react';
import { useColorScheme } from 'react-native';
import { Colors, DarkColors, NewsColors } from './theme';

type ThemeColors = typeof Colors & {
  trustHigh: string;
  trustMid: string;
  trustLow: string;
  aiAccent: string;
  unseenDot: string;
  articleBg: string;
  tabBarBg: string;
  tabBarBorder: string;
};

interface ThemeContextType {
  isDark: boolean;
  colors: ThemeColors;
}

const ThemeContext = createContext<ThemeContextType>({
  isDark: false,
  colors: {} as ThemeColors,
});

function buildColors(isDark: boolean): ThemeColors {
  const base = isDark ? DarkColors : Colors;
  return {
    ...base,
    trustHigh: isDark ? NewsColors.trustHigh.dark : NewsColors.trustHigh.light,
    trustMid: isDark ? NewsColors.trustMid.dark : NewsColors.trustMid.light,
    trustLow: isDark ? NewsColors.trustLow.dark : NewsColors.trustLow.light,
    aiAccent: isDark ? NewsColors.aiAccent.dark : NewsColors.aiAccent.light,
    unseenDot: isDark ? NewsColors.unseenDot.dark : NewsColors.unseenDot.light,
    articleBg: isDark ? NewsColors.articleBg.dark : NewsColors.articleBg.light,
    tabBarBg: isDark ? '#18181B' : '#FFFFFF',
    tabBarBorder: isDark ? '#27272A' : '#F0F0F0',
  };
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const scheme = useColorScheme();
  const isDark = scheme === 'dark';
  const colors = buildColors(isDark);

  return (
    <ThemeContext.Provider value={{ isDark, colors }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}

export type { ThemeColors };
