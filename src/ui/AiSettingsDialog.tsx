import {
  useEffect,
  useId,
  useMemo,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react'
import {
  fetchOpenRouterModels,
  getModelInfo,
  LOCAL_MODEL_ID,
  modelDetailLine,
  modelOptionLabel,
  type AiModelInfo,
} from '../ai/models.ts'
import { LocalAiControls } from './LocalAiControls.tsx'
import {
  AI_PROVIDER_OPTIONS,
  getProviderOption,
  type AiProviderId,
} from '../ai/providers.ts'
import { validateAiSettings, type AiSettings } from '../ai/settings.ts'

const CUSTOM_MODEL_VALUE = '__custom__'

type AiSettingsDialogProps = {
  open: boolean
  settings: AiSettings
  onClose: () => void
  onSave: (settings: AiSettings) => void
  onClearKey: () => void
}

const fieldClass =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm outline-none placeholder:text-slate-400 focus:border-sky-600 focus:ring-2 focus:ring-sky-200 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-sky-400 dark:focus:ring-sky-500/30'

const secondaryButtonClass =
  'inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'

const primaryButtonClass =
  'inline-flex items-center justify-center rounded-lg bg-slate-900 px-3 py-2 text-sm font-medium text-white hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white'

const labelClass =
  'text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400'

export function AiSettingsDialog(props: AiSettingsDialogProps) {
  if (!props.open) return null
  return <AiSettingsDialogContent {...props} />
}

function AiSettingsDialogContent({
  settings,
  onClose,
  onSave,
  onClearKey,
}: AiSettingsDialogProps) {
  const [providerId, setProviderId] = useState<AiProviderId>(
    settings.providerId,
  )
  const [apiKey, setApiKey] = useState(settings.apiKey)
  const [model, setModel] = useState(settings.model)
  const [baseUrl, setBaseUrl] = useState(settings.baseUrl)
  const [remember, setRemember] = useState(settings.remember)
  const [error, setError] = useState<string | null>(null)
  const [mode, setMode] = useState<'free' | 'byok'>(
    settings.providerId === 'local' ? 'free' : 'byok',
  )
  const [lastByokProvider, setLastByokProvider] = useState<AiProviderId>(
    settings.providerId === 'local' ? 'anthropic' : settings.providerId,
  )

  function switchMode(next: 'free' | 'byok') {
    setError(null)
    if (next === 'free') {
      if (providerId !== 'local') setLastByokProvider(providerId)
      setProviderId('local')
      setModel(LOCAL_MODEL_ID)
    } else {
      setProviderId(lastByokProvider)
      setModel(
        getProviderOption(lastByokProvider)?.defaultModel ?? LOCAL_MODEL_ID,
      )
    }
    setMode(next)
  }

  const titleId = useId()
  const privacyId = useId()
  const providerIdField = useId()
  const apiKeyField = useId()
  const modelField = useId()
  const customModelField = useId()
  const baseUrlField = useId()
  const rememberField = useId()

  const option = getProviderOption(providerId) ?? AI_PROVIDER_OPTIONS[0]!

  // OpenRouter hosts hundreds of models; merge its live catalog (with live
  // prices) over the static fallback list when available.
  const [liveState, setLiveState] = useState<{
    provider: AiProviderId
    models: AiModelInfo[]
    settled: boolean
  } | null>(null)

  useEffect(() => {
    if (providerId !== 'openrouter') return

    const controller = new AbortController()
    fetchOpenRouterModels(controller.signal)
      .then((models) => {
        setLiveState({ provider: providerId, models, settled: true })
      })
      .catch(() => {
        // Fall back to the static list silently.
        setLiveState({ provider: providerId, models: [], settled: true })
      })

    return () => controller.abort()
  }, [providerId])

  const liveModels =
    liveState?.provider === 'openrouter' && liveState.models.length > 0
      ? liveState.models
      : null
  const loadingLiveModels =
    providerId === 'openrouter' &&
    !(liveState?.provider === 'openrouter' && liveState.settled)

  const models = useMemo<readonly AiModelInfo[]>(() => {
    if (providerId === 'openrouter' && liveModels) {
      return liveModels
    }
    return option.models
  }, [providerId, liveModels, option.models])

  const selectedModelInfo =
    models.find((candidate) => candidate.id === model) ??
    getModelInfo(providerId, model)
  const isCustomModel = !selectedModelInfo

  function save(event?: FormEvent) {
    event?.preventDefault()
    const cleared = apiKey.trim() === ''
    const next: AiSettings = {
      providerId,
      apiKey: apiKey.trim(),
      model: model.trim(),
      baseUrl: providerId === 'custom' ? baseUrl.trim() : '',
      // Saving with no key is how a stored key is cleared: never remember it.
      remember: cleared ? false : remember,
    }

    const message = validateAiSettings(next)
    if (message) {
      setError(message)
      return
    }

    if (cleared) onClearKey()
    onSave(next)
  }

  function clearKey() {
    onClearKey()
    setApiKey('')
    setRemember(false)
    setError(null)
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.stopPropagation()
      onClose()
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
      onKeyDown={onKeyDown}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={privacyId}
        className="max-h-[90vh] w-full max-w-xl overflow-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2
              id={titleId}
              className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-50"
            >
              AI settings
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Free local AI (no key) or bring your own key. Change anytime.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close AI settings"
            className="-mr-1 -mt-1 inline-flex h-7 w-7 items-center justify-center rounded text-slate-500 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sky-600 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            ×
          </button>
        </div>

        <p
          id={privacyId}
          className="mt-4 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs leading-relaxed text-sky-900 dark:border-sky-500/30 dark:bg-sky-500/10 dark:text-sky-200"
        >
          Your key and spec go directly from your browser to the provider you
          choose. Nothing passes through our servers.
        </p>

        <form className="mt-4 flex flex-col gap-4" onSubmit={save}>
          <div
            role="group"
            aria-label="AI mode"
            className="flex gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800"
          >
            <button
              type="button"
              aria-pressed={mode === 'free'}
              onClick={() => switchMode('free')}
              className={`flex-1 rounded-md px-2.5 py-1.5 text-xs font-medium ${
                mode === 'free'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-50'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              Free Local AI (No API Key)
            </button>
            <button
              type="button"
              aria-pressed={mode === 'byok'}
              onClick={() => switchMode('byok')}
              className={`flex-1 rounded-md px-2.5 py-1.5 text-xs font-medium ${
                mode === 'byok'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-50'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              Bring Your Own Key
            </button>
          </div>

          {mode === 'byok' ? (
            <p className="text-[0.6875rem] text-slate-400 dark:text-slate-500">
              Tip: You can get a free API key with no credit card required from
              Google AI Studio (Gemini) or OpenRouter.
            </p>
          ) : null}

          {mode === 'free' ? (
            <LocalAiControls onSwitchToByok={() => switchMode('byok')} />
          ) : (
            <>
              <div className="flex flex-col gap-1.5">
                <label htmlFor={providerIdField} className={labelClass}>
                  Provider
                </label>
                <select
                  id={providerIdField}
                  value={providerId}
                  autoFocus
                  onChange={(event) => {
                    const next = getProviderOption(
                      event.target.value as AiProviderId,
                    )
                    if (!next) return
                    setProviderId(next.id)
                    setLastByokProvider(next.id)
                    setModel(next.defaultModel)
                    setError(null)
                  }}
                  className={fieldClass}
                >
                  {AI_PROVIDER_OPTIONS.filter(
                    (candidate) => candidate.id !== 'local',
                  ).map((candidate) => (
                    <option key={candidate.id} value={candidate.id}>
                      {candidate.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-baseline justify-between gap-2">
                  <label htmlFor={apiKeyField} className={labelClass}>
                    API key
                  </label>
                  <span className="text-[0.6875rem] text-slate-400 dark:text-slate-500">
                    {option.requiresKey
                      ? 'Required'
                      : 'Optional for local servers'}
                  </span>
                </div>
                <input
                  id={apiKeyField}
                  type="password"
                  value={apiKey}
                  onChange={(event) => {
                    setApiKey(event.target.value)
                    setError(null)
                  }}
                  placeholder={option.keyPlaceholder}
                  autoComplete="new-password"
                  spellCheck={false}
                  className={`${fieldClass} font-mono`}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-baseline justify-between gap-2">
                  <label htmlFor={modelField} className={labelClass}>
                    Model
                  </label>
                  {providerId === 'openrouter' ? (
                    <span className="text-[0.6875rem] text-slate-400 dark:text-slate-500">
                      {loadingLiveModels
                        ? 'Loading live catalog…'
                        : liveModels
                          ? `Live catalog · ${liveModels.length} models`
                          : 'Popular models'}
                    </span>
                  ) : null}
                </div>
                <select
                  id={modelField}
                  value={isCustomModel ? CUSTOM_MODEL_VALUE : model}
                  onChange={(event) => {
                    setError(null)
                    if (event.target.value === CUSTOM_MODEL_VALUE) {
                      setModel('')
                    } else {
                      setModel(event.target.value)
                    }
                  }}
                  className={fieldClass}
                >
                  {model && !selectedModelInfo ? (
                    <option value={model}>{model} — current</option>
                  ) : null}
                  {models.map((candidate) => (
                    <option key={candidate.id} value={candidate.id}>
                      {modelOptionLabel(candidate)}
                    </option>
                  ))}
                  <option value={CUSTOM_MODEL_VALUE}>Custom model…</option>
                </select>

                {isCustomModel ? (
                  <input
                    id={customModelField}
                    type="text"
                    value={model}
                    onChange={(event) => {
                      setModel(event.target.value)
                      setError(null)
                    }}
                    placeholder={option.defaultModel}
                    aria-label="Custom model ID"
                    autoComplete="off"
                    spellCheck={false}
                    className={`${fieldClass} font-mono`}
                  />
                ) : null}

                <p className="text-[0.6875rem] leading-relaxed text-slate-500 dark:text-slate-400">
                  {selectedModelInfo
                    ? modelDetailLine(selectedModelInfo)
                    : providerId === 'custom'
                      ? 'Pricing depends on your server.'
                      : 'Custom model — pricing is set by the provider.'}
                </p>
              </div>

              {option.needsBaseUrl ? (
                <div className="flex flex-col gap-1.5">
                  <label htmlFor={baseUrlField} className={labelClass}>
                    Custom base URL
                  </label>
                  <input
                    id={baseUrlField}
                    type="url"
                    value={baseUrl}
                    onChange={(event) => {
                      setBaseUrl(event.target.value)
                      setError(null)
                    }}
                    placeholder={option.baseUrlPlaceholder}
                    autoComplete="off"
                    spellCheck={false}
                    className={`${fieldClass} font-mono`}
                  />
                  <p className="text-[0.6875rem] text-slate-500 dark:text-slate-400">
                    Use the OpenAI-compatible base URL, for example Ollama at{' '}
                    <code>http://localhost:11434/v1</code> or LM Studio at{' '}
                    <code>http://localhost:1234/v1</code>.
                  </p>
                </div>
              ) : null}

              <label
                htmlFor={rememberField}
                className="flex items-start gap-2.5 rounded-lg border border-slate-200 px-3 py-2.5 dark:border-slate-700"
              >
                <input
                  id={rememberField}
                  type="checkbox"
                  checked={remember}
                  onChange={(event) => setRemember(event.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500 dark:border-slate-600 dark:bg-slate-900"
                />
                <span>
                  <span className="block text-sm font-medium text-slate-800 dark:text-slate-100">
                    Remember on this device
                  </span>
                  <span className="mt-0.5 block text-xs text-slate-500 dark:text-slate-400">
                    Stores the key in this browser's localStorage. Leave
                    unchecked to keep it in memory only for this session.
                  </span>
                </span>
              </label>
            </>
          )}

          {error ? (
            <p
              role="alert"
              className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200"
            >
              {error}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 pt-4 dark:border-slate-700">
            {mode === 'byok' ? (
              <button
                type="button"
                onClick={clearKey}
                className={secondaryButtonClass}
              >
                Clear key
              </button>
            ) : null}
            <div className="ml-auto flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className={secondaryButtonClass}
              >
                Cancel
              </button>
              <button type="submit" className={primaryButtonClass}>
                Save
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  )
}
