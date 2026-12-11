import { useId, useState, type FormEvent, type KeyboardEvent } from 'react'
import {
  AI_PROVIDER_OPTIONS,
  getProviderOption,
  type AiProviderId,
} from '../ai/providers.ts'
import { validateAiSettings, type AiSettings } from '../ai/settings.ts'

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

  const titleId = useId()
  const privacyId = useId()
  const providerIdField = useId()
  const apiKeyField = useId()
  const modelField = useId()
  const modelListId = useId()
  const baseUrlField = useId()
  const rememberField = useId()

  const option = getProviderOption(providerId) ?? AI_PROVIDER_OPTIONS[0]!

  function save(event?: FormEvent) {
    event?.preventDefault()
    const next: AiSettings = {
      providerId,
      apiKey: apiKey.trim(),
      model: model.trim(),
      baseUrl: providerId === 'custom' ? baseUrl.trim() : '',
      remember,
    }

    const message = validateAiSettings(next)
    if (message) {
      setError(message)
      return
    }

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
              Bring your own key. You can change this at any time.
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
                setModel(next.defaultModel)
                setError(null)
              }}
              className={fieldClass}
            >
              {AI_PROVIDER_OPTIONS.map((candidate) => (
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
                {option.requiresKey ? 'Required' : 'Optional for local servers'}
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
            <label htmlFor={modelField} className={labelClass}>
              Model
            </label>
            <input
              id={modelField}
              list={modelListId}
              value={model}
              onChange={(event) => {
                setModel(event.target.value)
                setError(null)
              }}
              placeholder={option.defaultModel}
              autoComplete="off"
              spellCheck={false}
              className={`${fieldClass} font-mono`}
            />
            <datalist id={modelListId}>
              {option.models.map((candidate) => (
                <option key={candidate} value={candidate} />
              ))}
            </datalist>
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
                Stores the key in this browser's localStorage. Leave unchecked
                to keep it in memory only for this session.
              </span>
            </span>
          </label>

          {error ? (
            <p
              role="alert"
              className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200"
            >
              {error}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 pt-4 dark:border-slate-700">
            <button
              type="button"
              onClick={clearKey}
              className={secondaryButtonClass}
            >
              Clear key
            </button>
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
