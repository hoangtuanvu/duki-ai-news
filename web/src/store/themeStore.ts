import { create } from 'zustand'

type Theme = 'light' | 'dark' | 'system'

interface ThemeState {
  theme: Theme
  setTheme: (theme: Theme) => void
}

const THEME_STORAGE_KEY = 'theme'
let systemThemeMedia: MediaQueryList | null = null
let hasSystemThemeListener = false

function getSystemThemeMedia(): MediaQueryList | null {
  if (typeof window === 'undefined') return null
  if (!systemThemeMedia) {
    systemThemeMedia = window.matchMedia('(prefers-color-scheme: dark)')
  }
  return systemThemeMedia
}

function getStoredTheme(): Theme | null {
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY)
    if (stored === 'light' || stored === 'dark' || stored === 'system') return stored
  } catch {
    // Ignore storage access issues and fallback to system.
  }
  return null
}

function getInitialTheme(): Theme {
  return getStoredTheme() || 'system'
}

function applyTheme(theme: Theme) {
  const root = document.documentElement
  const media = getSystemThemeMedia()
  const isDark =
    theme === 'dark' ||
    (theme === 'system' && !!media?.matches)

  root.classList.toggle('dark', isDark)
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme)
  } catch {
    // Ignore storage access issues.
  }
}

function listenForSystemThemeChanges() {
  if (hasSystemThemeListener) return
  const media = getSystemThemeMedia()
  if (!media) return

  media.addEventListener('change', () => {
    if (getStoredTheme() === 'system') {
      applyTheme('system')
    }
  })
  hasSystemThemeListener = true
}

export const useThemeStore = create<ThemeState>((set) => {
  const initial = getInitialTheme()
  applyTheme(initial)
  listenForSystemThemeChanges()

  return {
    theme: initial,
    setTheme: (theme) => {
      applyTheme(theme)
      set({ theme })
    },
  }
})
