import { useCallback, useState } from 'react'
import {
  clearAiSettings,
  DEFAULT_AI_SETTINGS,
  loadAiSettings,
  saveAiSettings,
  type AiSettings,
} from './settings.ts'

/**
 * AI settings live in React memory for the session. Only an explicit
 * "Remember on this device" save writes the key to localStorage.
 */
export function useAiSettings() {
  const [settings, setSettings] = useState<AiSettings>(
    () => loadAiSettings() ?? DEFAULT_AI_SETTINGS,
  )

  const saveSettings = useCallback((next: AiSettings) => {
    setSettings(next)
    saveAiSettings(next)
  }, [])

  const clearKey = useCallback(() => {
    setSettings((previous) => ({
      ...previous,
      apiKey: '',
      remember: false,
    }))
    clearAiSettings()
  }, [])

  return { settings, saveSettings, clearKey }
}
