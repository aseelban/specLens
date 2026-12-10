import { useEffect, useRef, useState } from 'react'
import { buildModel } from './core/buildModel.ts'
import type { ApiModel } from './core/model.ts'
import type { ParseError } from './core/parse.ts'
import { Explorer } from './ui/Explorer.tsx'
import { InputScreen } from './ui/InputScreen.tsx'

type LoadedSpec = {
  rawText: string
  sourceName: string
}

function initialDarkMode(): boolean {
  if (typeof window === 'undefined') return false
  if (typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

export default function App() {
  const [source, setSource] = useState<LoadedSpec | null>(null)
  const [model, setModel] = useState<ApiModel | null>(null)
  const [errors, setErrors] = useState<ParseError[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [dark, setDark] = useState(initialDarkMode)
  const requestId = useRef(0)

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
  }, [dark])

  async function loadSpec(rawText: string, sourceName: string) {
    const currentRequest = requestId.current + 1
    requestId.current = currentRequest

    setSource({ rawText, sourceName })
    setLoading(true)
    setErrors(null)
    setModel(null)

    try {
      const { parseSpec } = await import('./core/parse.ts')
      const result = await parseSpec(rawText)
      if (requestId.current !== currentRequest) return

      if (!result.ok) {
        setErrors(result.errors)
        return
      }

      setModel(buildModel(result.spec))
    } catch (error: unknown) {
      if (requestId.current !== currentRequest) return
      setErrors([
        {
          message:
            error instanceof Error
              ? error.message
              : 'The spec could not be parsed.',
          path: '$',
        },
      ])
    } finally {
      if (requestId.current === currentRequest) setLoading(false)
    }
  }

  function loadDifferentSpec() {
    requestId.current += 1
    setSource(null)
    setModel(null)
    setErrors(null)
    setLoading(false)
  }

  if (model) {
    return (
      <Explorer
        model={model}
        dark={dark}
        onToggleDark={() => setDark((value) => !value)}
        onLoadDifferentSpec={loadDifferentSpec}
      />
    )
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {loading ? (
        <div
          role="status"
          className="mx-auto flex w-full max-w-2xl flex-col items-center gap-2 px-4 py-24 text-center"
        >
          <div
            aria-hidden="true"
            className="h-8 w-8 animate-spin rounded-full border-2 border-slate-300 border-t-sky-600 dark:border-slate-700 dark:border-t-sky-400"
          />
          <p className="text-sm font-medium">
            Parsing and validating the spec…
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Large documents can take a moment.
          </p>
        </div>
      ) : errors ? (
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
            {errors.map((error, index) => (
              <li
                key={`${error.path}-${index}`}
                className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-900 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200"
              >
                <p>{error.message}</p>
                {error.path ? (
                  <code className="mt-1 block break-all font-mono text-[0.6875rem] opacity-75">
                    {error.path}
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
            void loadSpec(rawText, sourceName)
          }}
        />
      )}
    </div>
  )
}
