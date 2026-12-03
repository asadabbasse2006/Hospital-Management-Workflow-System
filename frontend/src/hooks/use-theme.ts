import {
  useCallback,
  useContext,
  useEffect,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react'

import { ThemeContext, type ThemeValue } from './theme-context'

const STORAGE_KEY = 'hwms-theme'

function systemPrefersDark(): boolean {
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
  )
}

function readStoredTheme(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY)
  } catch {
    return null // storage unavailable (private mode, disabled cookies)
  }
}

function writeStoredTheme(value: string) {
  try {
    window.localStorage.setItem(STORAGE_KEY, value)
  } catch {
    // preference simply won't persist
  }
}

function initialDark(): boolean {
  const stored = readStoredTheme()
  if (stored === 'dark') return true
  if (stored === 'light') return false
  return systemPrefersDark()
}

function applyDark(isDark: boolean) {
  document.documentElement.classList.toggle('dark', isDark)
}

function useLocalTheme(): [boolean, Dispatch<SetStateAction<boolean>>] {
  const [isDark, setIsDark] = useState(initialDark)
  return [isDark, setIsDark]
}

/**
 * Single source of truth for light/dark theme when mounted via
 * <ThemeProvider>: owns the `.dark` class on <html> (which activates the
 * dark token block in index.css) and persists the choice in localStorage —
 * a UI preference, not a credential.
 */
export function useThemeState(): ThemeValue {
  const [isDark, setIsDark] = useLocalTheme()

  useEffect(() => {
    applyDark(isDark)
    writeStoredTheme(isDark ? 'dark' : 'light')
  }, [isDark])

  const toggle = useCallback(() => setIsDark((d) => !d), [setIsDark])

  return { isDark, toggle }
}

/**
 * Theme hook. Uses the shared ThemeContext when a provider is mounted (the
 * normal app case — navbar and pages stay in sync); otherwise falls back to
 * independent local state so isolated component usage still works.
 */
export function useTheme(): ThemeValue {
  const ctx = useContext(ThemeContext)
  const [localDark, setLocalDark] = useLocalTheme()

  useEffect(() => {
    // The provider owns the DOM class and storage when present; the local
    // fallback only applies its own state when there is no provider.
    if (ctx) return
    applyDark(localDark)
    writeStoredTheme(localDark ? 'dark' : 'light')
  }, [localDark, ctx])

  const toggle = useCallback(() => {
    if (ctx) {
      ctx.toggle()
    } else {
      setLocalDark((d) => !d)
    }
  }, [ctx, setLocalDark])

  return ctx ?? { isDark: localDark, toggle }
}
