import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useAiSettings } from './ai/useAiSettings.ts'
import type { ApiModel } from './core/model.ts'
import { Explorer } from './ui/Explorer.tsx'
import type { SpecFileInput } from './core/refs/bundleFiles.ts'
import { InputScreen } from './ui/InputScreen.tsx'
import { API_MODEL_QUERY_KEY, localStoragePersister } from './ui/queryClient.ts'
import { useSpecWorker } from './ui/useSpecWorker.ts'

type LoadedSpec = {
  rawText: string
  sourceName: string
}

const ERROR_KIND_LABEL = {
  invalid: 'Invalid specification',
  unsupported: 'Not supported yet',
  unresolved: 'Missing reference',
} as const

function initialDarkMode(): boolean {
  if (typeof window === 'undefined') return false
  if (typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

export default function App() {
  const [source, setSource] = useState<LoadedSpec | null>(null)
  const [dark, setDark] = useState(initialDarkMode)
  const {
    load,
    reset,
    status,
    progress,
    model: workerModel,
    error,
    layoutDiagram,
    getEndpointContext,
  } = useSpecWorker()
  const {
    settings: aiSettings,
    saveSettings: saveAiSettings,
    clearKey: clearAiKey,
  } = useAiSettings()

  const queryClient = useQueryClient()

  // The parsed model lives in the (persisted) query cache, so reloading the
  // page restores the previous spec instead of returning to the input screen.
  // The queryFn only runs when there is nothing cached yet.
  const { data: cachedModel } = useQuery<ApiModel | null>({
    queryKey: API_MODEL_QUERY_KEY,
    queryFn: async () => null,
    staleTime: Infinity,
    gcTime: Infinity,
    retry: false,
  })

  useEffect(() => {
    if (workerModel) {
      queryClient.setQueryData<ApiModel>(API_MODEL_QUERY_KEY, workerModel)
    }
  }, [queryClient, workerModel])

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
  }, [dark])

  const model = workerModel ?? cachedModel ?? null

  function loadSpec(rawText: string, sourceName: string) {
    setSource({ rawText, sourceName })
    load(rawText)
  }

  function loadSpecFiles(files: SpecFileInput[], sourceName: string) {
    setSource({ rawText: files[0]?.text ?? '', sourceName })
    load(files)
  }

  function loadSpecArchive(bytes: ArrayBuffer, sourceName: string) {
    setSource({ rawText: '', sourceName })
    load({ archive: bytes })
  }

  function loadDifferentSpec() {
    // Stop the worker and forget the current spec everywhere: in-memory
    // worker state, the query cache (model, diagram layouts, AI answers,
    // UI state), and the persisted cache in localStorage — synchronously,
    // so a reload cannot resurrect the old spec. This returns the app to
    // the upload/home screen (model becomes null below).
    //
    // Deliberately preserved: BYOK AI settings (including a remembered
    // key) and Free Local AI (loaded engine + `local_ai_enabled` flag) —
    // those live outside the query cache and are not touched here.
    reset()
    setSource(null)
    // Notify the mounted useQuery observer first; clear() alone leaves its
    // stale data in place, so the previous spec would stay on screen.
    queryClient.setQueryData(API_MODEL_QUERY_KEY, null)
    queryClient.clear()
    void localStoragePersister.removeClient()
  }

  if (model) {
    return (
      <Explorer
        model={model}
        dark={dark}
        layoutDiagram={layoutDiagram}
        getEndpointContext={getEndpointContext}
        aiSettings={aiSettings}
        onSaveAiSettings={saveAiSettings}
        onClearAiKey={clearAiKey}
        onToggleDark={() => setDark((value) => !value)}
        onLoadDifferentSpec={loadDifferentSpec}
      />
    )
  }

  const loading = status === 'loading'

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {loading ? (
        <div
          role="status"
          aria-live="polite"
          className="mx-auto flex w-full max-w-2xl flex-col items-center gap-4 px-4 py-24 text-center"
        >
          <div
            aria-hidden="true"
            className="h-8 w-8 animate-spin rounded-full border-2 border-slate-300 border-t-sky-600 dark:border-slate-700 dark:border-t-sky-400"
          />

          <div className="w-full max-w-sm">
            <div className="flex items-baseline justify-between gap-3">
              <p className="text-sm font-medium">
                Parsing and validating the spec…
              </p>
              <p className="shrink-0 font-mono text-xs text-slate-500 dark:text-slate-400">
                {progress?.percent ?? 0}%
              </p>
            </div>

            <div
              role="progressbar"
              aria-label="Spec loading progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progress?.percent ?? 0}
              className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800"
            >
              <div
                className="h-full rounded-full bg-sky-600 transition-[width] duration-300 ease-out dark:bg-sky-400"
                style={{ width: `${progress?.percent ?? 0}%` }}
              />
            </div>

            <p className="mt-2 min-h-5 text-xs text-slate-500 dark:text-slate-400">
              {progress?.message ?? 'Preparing the worker…'}
            </p>
          </div>

          <p className="max-w-md text-xs text-slate-400 dark:text-slate-500">
            Parsing and model building run in a background worker, so large
            documents (5–20 MB) do not freeze this page.
          </p>
        </div>
      ) : error ? (
        <section
          role="alert"
          className="mx-auto flex w-full max-w-2xl flex-col gap-5 px-4 py-12"
        >
          <header>
            <p className="text-sm font-medium tracking-wide text-rose-700 dark:text-rose-400">
              Could not load this spec
            </p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight">
              Fix these problems and try again
            </h1>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
              SpecLens could not validate{' '}
              <span className="font-medium">{source?.sourceName}</span>. The
              document stays in your browser.
            </p>
          </header>

          <ul className="flex flex-col gap-2">
            {error.map((issue, index) => (
              <li
                key={`${issue.path}-${index}`}
                className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-900 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200"
              >
                {issue.kind ? (
                  <p className="mb-0.5 text-[0.6875rem] font-semibold uppercase tracking-wide opacity-75">
                    {ERROR_KIND_LABEL[issue.kind]}
                  </p>
                ) : null}
                <p>{issue.message}</p>
                {issue.path ? (
                  <code className="mt-1 block break-all font-mono text-[0.6875rem] opacity-75">
                    {issue.path}
                  </code>
                ) : null}
              </li>
            ))}
          </ul>

          <div>
            <button
              type="button"
              onClick={loadDifferentSpec}
              className="inline-flex items-center justify-center rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
            >
              Load a different spec
            </button>
          </div>
        </section>
      ) : (
        <InputScreen
          onSpecLoaded={(rawText, sourceName) => {
            loadSpec(rawText, sourceName)
          }}
          onSpecFilesLoaded={loadSpecFiles}
          onArchiveLoaded={loadSpecArchive}
        />
      )}
    </div>
  )
}
