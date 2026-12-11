import { useMemo, useState } from 'react'
import { generateCode, type CodeLanguage } from '../core/codegen.ts'
import type { ApiEndpoint, ApiModel } from '../core/model.ts'
import {
  generateMockResponse,
  responseSchema,
  pickSuccessResponse,
  type MockResponse,
} from '../core/mock.ts'

type EndpointCodeProps = {
  model: ApiModel
  endpoint: ApiEndpoint
}

const LANGUAGES: Array<{ id: CodeLanguage; label: string }> = [
  { id: 'fetch', label: 'fetch' },
  { id: 'axios', label: 'axios' },
  { id: 'react-query', label: 'React Query' },
]

const languageButtonClass =
  'rounded-md px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sky-600'

const secondaryButtonClass =
  'inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'

const primaryButtonClass =
  'inline-flex items-center justify-center rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white'

type CopiedKind = 'code' | 'mock'

export function EndpointCode({ model, endpoint }: EndpointCodeProps) {
  const [language, setLanguage] = useState<CodeLanguage>('fetch')
  const [copied, setCopied] = useState<CopiedKind | null>(null)
  const [copyError, setCopyError] = useState<string | null>(null)
  const [mock, setMock] = useState<MockResponse | null>(null)
  const [mockMissing, setMockMissing] = useState(false)

  const snippet = useMemo(
    () => generateCode(model, endpoint, language),
    [model, endpoint, language],
  )

  const response = pickSuccessResponse(endpoint)
  const canGenerateMock = Boolean(responseSchema(model, response))
  const mockJson = mock ? JSON.stringify(mock.value, null, 2) : ''

  async function copy(text: string, kind: CopiedKind) {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(kind)
      setCopyError(null)
    } catch {
      setCopied(null)
      setCopyError('Copy failed. Select the text and copy it manually.')
    }
  }

  function generateMock() {
    const generated = generateMockResponse(model, endpoint)
    setMock(generated ?? null)
    setMockMissing(generated === undefined)
    setCopied(null)
    setCopyError(null)
  }

  return (
    <div className="mt-6">
      <div className="flex flex-wrap items-center gap-2">
        <div
          role="group"
          aria-label="Snippet language"
          className="flex gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800"
        >
          {LANGUAGES.map((option) => {
            const selected = language === option.id
            return (
              <button
                key={option.id}
                type="button"
                aria-pressed={selected}
                onClick={() => {
                  setLanguage(option.id)
                  setCopied(null)
                  setCopyError(null)
                }}
                className={`${languageButtonClass} ${
                  selected
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-50'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                {option.label}
              </button>
            )
          })}
        </div>

        <button
          type="button"
          onClick={() => void copy(snippet.text, 'code')}
          className={secondaryButtonClass}
        >
          {copied === 'code' ? 'Copied' : 'Copy code'}
        </button>

        <button
          type="button"
          onClick={generateMock}
          title={
            canGenerateMock
              ? 'Generate example JSON from the response schema'
              : 'This endpoint has no response schema to generate from'
          }
          className={primaryButtonClass}
        >
          Mock data
        </button>
      </div>

      {copyError ? (
        <p
          role="alert"
          className="mt-2 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200"
        >
          {copyError}
        </p>
      ) : null}

      <pre className="mt-3 max-h-[30rem] overflow-auto rounded-xl border border-slate-800 bg-slate-950 p-4 text-[0.6875rem] leading-relaxed text-slate-100">
        <code>{snippet.text}</code>
      </pre>

      {mock ? (
        <section className="mt-4 overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700">
          <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-700 dark:bg-slate-800/60">
            <div className="min-w-0">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                Mock data
              </h3>
              <p className="mt-0.5 text-[0.6875rem] text-slate-500 dark:text-slate-400">
                {mock.status} response
                {mock.schemaName ? ` · ${mock.schemaName}` : ''} · seeded
              </p>
            </div>
            <button
              type="button"
              onClick={() => void copy(mockJson, 'mock')}
              className={secondaryButtonClass}
            >
              {copied === 'mock' ? 'Copied' : 'Copy JSON'}
            </button>
          </header>
          <pre className="max-h-[24rem] overflow-auto bg-white p-3 text-[0.6875rem] leading-relaxed text-slate-800 dark:bg-slate-900 dark:text-slate-200">
            <code>{mockJson}</code>
          </pre>
        </section>
      ) : mockMissing ? (
        <p
          role="status"
          className="mt-3 rounded-lg border border-dashed border-slate-300 px-3 py-2 text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400"
        >
          This endpoint's success response has no schema, so there is nothing to
          generate.
        </p>
      ) : null}
    </div>
  )
}
