import { createContext } from 'react'

export interface ThemeValue {
  isDark: boolean
  toggle: () => void
}

/**
 * Theme context. `null` means no ThemeProvider is mounted — `useTheme`
 * falls back to local component state in that case so isolated usages
 * (tests, Storybook-style previews) still work.
 */
export const ThemeContext = createContext<ThemeValue | null>(null)
