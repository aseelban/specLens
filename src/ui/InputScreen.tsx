import {
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent,
} from 'react'
import petstoreSpec from '../../tests/fixtures/petstore.yaml?raw'

const SPEC_FILE = /\.(json|ya?ml)$/i

type InputScreenProps = {
  onSpecLoaded: (rawText: string, sourceName: string) => void
}

type InputTab = 'upload' | 'paste' | 'url'

const fieldClass =
  'w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-sm text-slate-200 outline-none placeholder:text-slate-600 focus:border-sky-500/60 focus:ring-2 focus:ring-sky-500/20 disabled:opacity-60'

const primaryButtonClass =
  'inline-flex items-center justify-center rounded-lg bg-sky-500 px-4 py-2 text-sm font-medium text-slate-950 transition hover:bg-sky-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 disabled:cursor-not-allowed disabled:opacity-60'

const secondaryButtonClass =
  'inline-flex items-center justify-center rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-sm font-medium text-slate-100 transition hover:bg-slate-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 disabled:cursor-not-allowed disabled:opacity-60'

function isSpecFile(file: File): boolean {
  return SPEC_FILE.test(file.name)
}

function sourceNameFromUrl(target: string): string {
  try {
    const last = new URL(target).pathname.split('/').filter(Boolean).pop()
    return last || 'remote-spec'
  } catch {
    return 'remote-spec'
  }
}

const TABS: Array<{ id: InputTab; label: string }> = [
  { id: 'upload', label: 'Upload File' },
  { id: 'paste', label: 'Paste Spec' },
  { id: 'url', label: 'Fetch URL' },
]

function tabClass(selected: boolean): string {
  return `flex-1 rounded-lg px-3 py-1.5 text-xs font-medium transition focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sky-400 ${
    selected
      ? 'bg-slate-800 text-slate-100 shadow-sm'
      : 'text-slate-400 hover:text-slate-200'
  }`
}

export function InputScreen({ onSpecLoaded }: InputScreenProps) {
  const [tab, setTab] = useState<InputTab>('upload')
  const [paste, setPaste] = useState('')
  const [url, setUrl] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  async function loadFile(file: File) {
    if (!isSpecFile(file)) {
      setError('Use a .json, .yaml, or .yml file, or paste the spec instead.')
      return
    }

    setError(null)
    setLoading(true)
    try {
      const text = await file.text()
      if (!text.trim()) {
        setError(
          'That file is empty. Drop another file or paste the spec instead.',
        )
        return
      }
      onSpecLoaded(text, file.name)
    } catch {
      setError(
        'Could not read that file. Drop another file or paste the spec instead.',
      )
    } finally {
      setLoading(false)
    }
  }

  function onFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    // Allow picking the same file again after a failed read.
    event.target.value = ''
    if (file) void loadFile(file)
  }

  function openFilePicker() {
    fileInputRef.current?.click()
  }

  function onDragOver(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    setDragOver(true)
  }

  function onDragLeave(event: DragEvent<HTMLDivElement>) {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return
    setDragOver(false)
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    setDragOver(false)
    const file = event.dataTransfer.files[0]
    if (!file) {
      setError('Drop a .json, .yaml, or .yml file, or paste the spec instead.')
      return
    }
    void loadFile(file)
  }

  function onDropzoneKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      openFilePicker()
    }
  }

  function onPasteSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!paste.trim()) {
      setError('Paste a spec first.')
      return
    }
    setError(null)
    onSpecLoaded(paste, 'pasted-spec')
  }

  async function onUrlSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const target = url.trim()
    if (!target) {
      setError('Enter a URL to load.')
      return
    }

    setError(null)
    setLoading(true)
    try {
      const response = await fetch(target)
      if (!response.ok) {
        setError(
          `Could not load that URL (HTTP ${response.status}). Upload the file or paste the spec instead.`,
        )
        return
      }
      const text = await response.text()
      if (!text.trim()) {
        setError(
          'That URL returned an empty document. Upload the file or paste the spec instead.',
        )
        return
      }
      onSpecLoaded(text, sourceNameFromUrl(target))
    } catch {
      // fetch throws TypeError for CORS failures and most network errors.
      setError(
        'Could not fetch that URL. Browsers block many cross-origin spec URLs (CORS) and offline requests fail the same way. Upload the file or paste the spec instead — those stay on this device.',
      )
    } finally {
      setLoading(false)
    }
  }

  function loadExample() {
    setError(null)
    onSpecLoaded(petstoreSpec, 'petstore.yaml')
  }

  function switchTab(next: InputTab) {
    setTab(next)
    setError(null)
    setDragOver(false)
  }

  return (
    <section
      className="mx-auto flex min-h-screen w-full max-w-xl flex-col items-center justify-center px-4 py-8"
      aria-busy={loading}
    >
      <header className="flex flex-col items-center text-center">
        <div className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className="flex h-6 w-6 items-center justify-center rounded-md bg-sky-500 font-mono text-xs font-bold text-slate-950"
          >
            {'{}'}
          </span>
          <span className="text-base font-semibold tracking-tight text-slate-900 dark:text-slate-50">
            SpecLens
          </span>
          <span className="rounded-full border border-slate-300 px-2 py-0.5 text-[0.625rem] font-medium text-slate-500 dark:border-slate-700 dark:text-slate-400">
            Local &amp; Open Source
          </span>
        </div>

        <h1 className="mt-5 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl dark:text-slate-50">
          Understand any OpenAPI spec in seconds
        </h1>
        <p className="mt-2 max-w-md text-sm text-slate-500 dark:text-slate-400">
          Visualize schemas and get plain-English endpoint explanations—100% in
          your browser.
        </p>
      </header>

      <div className="mt-6 w-full rounded-xl border border-slate-800 bg-slate-900/70 p-1.5 shadow-lg backdrop-blur">
        <div
          role="tablist"
          aria-label="Spec input method"
          className="flex gap-1 rounded-lg bg-slate-950/60 p-1"
        >
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              onClick={() => switchTab(item.id)}
              className={tabClass(tab === item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="p-3">
          {tab === 'upload' ? (
            <>
              <div
                role="button"
                tabIndex={0}
                aria-label="Upload spec file"
                onClick={openFilePicker}
                onKeyDown={onDropzoneKeyDown}
                onDragEnter={onDragOver}
                onDragOver={onDragOver}
                onDragLeave={onDragLeave}
                onDrop={onDrop}
                className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-slate-700 px-4 py-10 text-center transition hover:border-sky-500/60 hover:bg-slate-800/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 ${
                  dragOver ? 'border-sky-400 bg-sky-500/10' : 'bg-slate-950/40'
                }`}
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="h-7 w-7 text-slate-500"
                >
                  <path d="M12 16V4m0 0 4 4m-4-4L8 8" />
                  <path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" />
                </svg>
                <p className="text-sm text-slate-300">
                  Drop your{' '}
                  <span className="font-medium text-slate-100">.json</span> or{' '}
                  <span className="font-medium text-slate-100">.yaml</span> file
                  here, or{' '}
                  <span className="font-medium text-sky-400 underline underline-offset-2">
                    click to browse
                  </span>
                </p>
                <p className="text-[0.6875rem] text-slate-500">
                  .json · .yaml · .yml — read locally, never uploaded
                </p>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                aria-label="Spec file input"
                accept=".json,.yaml,.yml,application/json,application/yaml,text/yaml"
                onChange={onFileChange}
                disabled={loading}
                className="sr-only"
              />
            </>
          ) : null}

          {tab === 'paste' ? (
            <form className="flex flex-col gap-3" onSubmit={onPasteSubmit}>
              <label htmlFor="spec-paste" className="sr-only">
                Paste a spec
              </label>
              <textarea
                id="spec-paste"
                className={`${fieldClass} min-h-44 font-mono text-xs`}
                value={paste}
                onChange={(event) => setPaste(event.target.value)}
                spellCheck={false}
                placeholder="openapi: 3.0.3"
                disabled={loading}
              />
              <div className="flex justify-end">
                <button
                  type="submit"
                  className={primaryButtonClass}
                  disabled={loading}
                >
                  Visualize Spec
                </button>
              </div>
            </form>
          ) : null}

          {tab === 'url' ? (
            <form className="flex flex-col gap-2" onSubmit={onUrlSubmit}>
              <div className="flex flex-col gap-2 sm:flex-row">
                <label htmlFor="spec-url" className="sr-only">
                  Spec URL
                </label>
                <input
                  id="spec-url"
                  className={`${fieldClass} flex-1 font-mono text-xs`}
                  type="url"
                  inputMode="url"
                  placeholder="https://example.com/openapi.yaml"
                  value={url}
                  onChange={(event) => setUrl(event.target.value)}
                  disabled={loading}
                />
                <button
                  type="submit"
                  className={`${secondaryButtonClass} shrink-0`}
                  disabled={loading}
                >
                  Load from URL
                </button>
              </div>
              <p className="text-[0.6875rem] text-slate-500">
                Fetched directly from your browser — the host must allow CORS.
              </p>
            </form>
          ) : null}
        </div>
      </div>

      <button
        type="button"
        onClick={loadExample}
        disabled={loading}
        className="mt-4 text-xs text-slate-400 underline-offset-4 transition hover:text-sky-400 hover:underline disabled:opacity-60 dark:text-slate-500"
      >
        Try the Petstore example
      </button>

      {loading ? (
        <p role="status" className="mt-3 text-xs text-slate-400">
          Loading spec…
        </p>
      ) : null}
      {error ? (
        <p
          role="alert"
          className="mt-4 w-full rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-center text-sm text-rose-300"
        >
          {error}
        </p>
      ) : null}
    </section>
  )
}
