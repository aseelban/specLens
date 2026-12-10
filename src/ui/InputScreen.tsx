import {
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
} from 'react'
import petstoreSpec from '../../tests/fixtures/petstore.yaml?raw'

const SPEC_FILE = /\.(json|ya?ml)$/i

type InputScreenProps = {
  onSpecLoaded: (rawText: string, sourceName: string) => void
}

const fieldClass =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-200 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-sky-400 dark:focus:ring-sky-500/30'

const buttonClass =
  'inline-flex items-center justify-center rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white'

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

export function InputScreen({ onSpecLoaded }: InputScreenProps) {
  const [paste, setPaste] = useState('')
  const [url, setUrl] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [dragOver, setDragOver] = useState(false)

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
        setError('That file is empty. Choose another file or paste the spec.')
        return
      }
      onSpecLoaded(text, file.name)
    } catch {
      setError('Could not read that file. Try another file or paste the spec.')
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

  return (
    <section
      className="mx-auto flex w-full max-w-2xl flex-col gap-8 px-4 py-10"
      aria-busy={loading}
    >
      <header className="flex flex-col gap-2">
        <p className="text-sm font-medium tracking-wide text-sky-800 dark:text-sky-300">
          SpecLens
        </p>
        <h1 className="text-3xl font-semibold tracking-tight">
          Load an OpenAPI spec
        </h1>
        <p className="text-slate-600 dark:text-slate-300">
          Files and pasted text are read in this browser and are not uploaded. A
          URL is fetched directly from your browser; if that is blocked, use a
          file or paste.
        </p>
      </header>

      <div>
        <button
          type="button"
          className={buttonClass}
          onClick={loadExample}
          disabled={loading}
        >
          Try the Petstore example
        </button>
      </div>

      <div
        onDragEnter={onDragOver}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
        className={`flex flex-col gap-3 rounded-xl border border-dashed px-4 py-6 ${
          dragOver
            ? 'border-sky-600 bg-sky-50 dark:border-sky-400 dark:bg-sky-500/10'
            : 'border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-900'
        }`}
      >
        <div>
          <h2 className="text-base font-medium">File</h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
            Drop a <span className="font-medium">.json</span>,{' '}
            <span className="font-medium">.yaml</span>, or{' '}
            <span className="font-medium">.yml</span> file here, or choose one.
          </p>
        </div>
        <label htmlFor="spec-file" className="text-sm font-medium">
          Choose a file
        </label>
        <input
          id="spec-file"
          className="text-sm file:mr-3 file:rounded-md file:border-0 file:bg-slate-900 file:px-3 file:py-2 file:text-sm file:font-medium file:text-white disabled:opacity-60 dark:file:bg-slate-100 dark:file:text-slate-900"
          type="file"
          accept=".json,.yaml,.yml,application/json,application/yaml,text/yaml"
          onChange={onFileChange}
          disabled={loading}
        />
      </div>

      <form className="flex flex-col gap-3" onSubmit={onPasteSubmit}>
        <div>
          <label htmlFor="spec-paste" className="text-base font-medium">
            Paste a spec
          </label>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
            JSON or YAML text.
          </p>
        </div>
        <textarea
          id="spec-paste"
          className={`${fieldClass} min-h-40 font-mono`}
          value={paste}
          onChange={(event) => setPaste(event.target.value)}
          spellCheck={false}
          placeholder="openapi: 3.0.3"
          disabled={loading}
        />
        <div>
          <button type="submit" className={buttonClass} disabled={loading}>
            Load pasted spec
          </button>
        </div>
      </form>

      <form className="flex flex-col gap-3" onSubmit={onUrlSubmit}>
        <div>
          <label htmlFor="spec-url" className="text-base font-medium">
            Spec URL
          </label>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
            Fetched from your browser. Cross-origin hosts must allow CORS.
          </p>
        </div>
        <input
          id="spec-url"
          className={fieldClass}
          type="url"
          inputMode="url"
          placeholder="https://example.com/openapi.yaml"
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          disabled={loading}
        />
        <div>
          <button type="submit" className={buttonClass} disabled={loading}>
            Load from URL
          </button>
        </div>
      </form>

      {loading ? (
        <p role="status" className="text-sm text-slate-600 dark:text-slate-300">
          Loading spec…
        </p>
      ) : null}
      {error ? (
        <p
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-200"
        >
          {error}
        </p>
      ) : null}
    </section>
  )
}
