import type { ReactNode } from 'react'

import { ThemeContext } from '@/hooks/theme-context'
import { useThemeState } from '@/hooks/use-theme'

/**
 * Provides the shared light/dark theme to the whole app so every toggle
 * (navbar, preview pages) stays in sync.
 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const theme = useThemeState()
  return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>
}
