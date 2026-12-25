import {
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent,
} from 'react'
import { Cpu, KeyRound, ShieldCheck } from 'lucide-react'
import type { SpecFileInput } from '../core/refs/bundleFiles.ts'
import { input as en } from '../locales/en.ts'
import petstoreSpec from '../../tests/fixtures/petstore.yaml?raw'
import { ThemeToggle } from './ThemeToggle.tsx'

const SPEC_FILE = /\.(json|ya?ml)$/i
const ARCHIVE_FILE = /\.zip$/i

type InputScreenProps = {
  onSpecLoaded: (rawText: string, sourceName: string) => void
  onSpecFilesLoaded: (files: SpecFileInput[], sourceName: string) => void
  onArchiveLoaded: (bytes: ArrayBuffer, sourceName: string) => void
  dark?: boolean
  onToggleDark?: () => void
}

function relativePathOf(file: File): string {
  return (
    (file as File & { webkitRelativePath?: string }).webkitRelativePath ||
    file.name
  )
}

type InputTab = 'upload' | 'paste' | 'url'

const fieldClass =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none placeholder:text-slate-400 focus:border-sky-500/60 focus:ring-2 focus:ring-sky-500/20 disabled:opacity-60 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200 dark:placeholder:text-slate-600'

const primaryButtonClass =
  'inline-flex items-center justify-center rounded-lg bg-sky-500 px-4 py-2 text-sm font-medium text-slate-950 transition hover:bg-sky-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 disabled:cursor-not-allowed disabled:opacity-60'

const secondaryButtonClass =
  'inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 dark:focus-visible:outline-sky-400'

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
  { id: 'upload', label: en.tabs.upload },
  { id: 'paste', label: en.tabs.paste },
  { id: 'url', label: en.tabs.url },
]

function tabClass(selected: boolean): string {
  return `flex-1 rounded-lg px-3 py-1.5 text-xs font-medium transition focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sky-400 ${
    selected
      ? 'bg-slate-200 text-slate-900 shadow-sm dark:bg-slate-800 dark:text-slate-100'
      : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
  }`
}

export function InputScreen({
  onSpecLoaded,
  onSpecFilesLoaded,
  onArchiveLoaded,
  dark = false,
  onToggleDark,
}: InputScreenProps) {
  const [tab, setTab] = useState<InputTab>('upload')
  const [paste, setPaste] = useState('')
  const [url, setUrl] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  async function loadFile(file: File) {
    if (!isSpecFile(file)) {
      setError(en.errors.invalidFileType)
      return
    }

    setError(null)
    setLoading(true)
    try {
      const text = await file.text()
      if (!text.trim()) {
        setError(en.errors.emptyFile)
        return
      }
      onSpecLoaded(text, file.name)
    } catch {
      setError(en.errors.readFileFailed)
    } finally {
      setLoading(false)
    }
  }

  async function loadFiles(list: File[]) {
    const archive = list.find((file) => ARCHIVE_FILE.test(file.name))
    if (archive) {
      if (list.length > 1) {
        setError(en.errors.zipAlone)
        return
      }
      setError(null)
      setLoading(true)
      try {
        onArchiveLoaded(await archive.arrayBuffer(), archive.name)
      } catch {
        setError(en.errors.readZipFailed)
      } finally {
        setLoading(false)
      }
      return
    }

    if (list.length === 1) {
      await loadFile(list[0]!)
      return
    }

    const invalid = list.find((file) => !isSpecFile(file))
    if (invalid) {
      setError(en.errors.fileNotSpec(invalid.name))
      return
    }

    setError(null)
    setLoading(true)
    try {
      const inputs = await Promise.all(
        list.map(async (file) => ({
          path: relativePathOf(file),
          text: await file.text(),
        })),
      )
      const empty = inputs.find((input) => !input.text.trim())
      if (empty) {
        setError(en.errors.emptyFileInList(empty.path))
        return
      }
      onSpecFilesLoaded(
        inputs,
        en.sourceName.moreFiles(inputs[0]!.path, inputs.length - 1),
      )
    } catch {
      setError(en.errors.readFilesFailed)
    } finally {
      setLoading(false)
    }
  }

  function onFileChange(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? [])
    // Allow picking the same file again after a failed read.
    event.target.value = ''
    if (files.length > 0) void loadFiles(files)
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
    const files = Array.from(event.dataTransfer.files)
    if (files.length === 0) {
      setError(en.errors.dropFile)
      return
    }
    void loadFiles(files)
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
      setError(en.errors.pasteEmpty)
      return
    }
    setError(null)
    onSpecLoaded(paste, 'pasted-spec')
  }

  async function onUrlSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const target = url.trim()
    if (!target) {
      setError(en.errors.urlEmpty)
      return
    }

    setError(null)
    setLoading(true)
    try {
      const response = await fetch(target)
      if (!response.ok) {
        setError(en.errors.urlHttp(response.status))
        return
      }
      const text = await response.text()
      if (!text.trim()) {
        setError(en.errors.urlEmptyDocument)
        return
      }
      onSpecFilesLoaded([{ path: target, text }], sourceNameFromUrl(target))
    } catch {
      // fetch throws TypeError for CORS failures and most network errors.
      setError(en.errors.urlFetchFailed)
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
      className="mx-auto flex min-h-screen w-full max-w-xl flex-col items-center justify-center bg-slate-50 px-4 py-8 text-slate-900 dark:bg-slate-950 dark:text-slate-100"
      aria-busy={loading}
    >
      <header className="flex w-full flex-col items-center text-center">
        <div className="flex w-full items-center justify-between gap-3">
          <span className="flex items-center gap-2">
            <img
              src={`${import.meta.env.BASE_URL}logo.svg`}
              alt=""
              aria-hidden="true"
              className="h-7 w-7 shrink-0"
            />
            <span className="text-base font-semibold tracking-tight text-slate-900 dark:text-slate-50">
              {en.appName}
            </span>
          </span>
          <div className="flex items-center gap-2">
            {onToggleDark ? (
              <ThemeToggle dark={dark} onToggle={onToggleDark} />
            ) : null}
            <a
              href="https://github.com/aseelban/swaglens"
              target="_blank"
              rel="noreferrer noopener"
              className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-600 transition hover:border-slate-400 hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300 dark:hover:border-slate-600 dark:hover:bg-slate-800/70 dark:hover:text-white"
            >
              <svg
                viewBox="0 0 24 24"
                fill="currentColor"
                className="h-3.5 w-3.5"
                aria-hidden="true"
              >
                <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.56 0-.28-.01-1.02-.02-2-3.2.7-3.88-1.54-3.88-1.54-.52-1.33-1.28-1.68-1.28-1.68-1.04-.71.08-.7.08-.7 1.15.08 1.76 1.18 1.76 1.18 1.03 1.76 2.69 1.25 3.35.96.1-.75.4-1.25.72-1.54-2.55-.29-5.24-1.28-5.24-5.68 0-1.26.45-2.28 1.18-3.09-.12-.29-.51-1.46.11-3.05 0 0 .96-.31 3.15 1.18a10.9 10.9 0 0 1 2.87-.39c.97 0 1.96.13 2.87.39 2.19-1.49 3.15-1.18 3.15-1.18.62 1.59.23 2.76.11 3.05.73.81 1.18 1.83 1.18 3.09 0 4.41-2.69 5.38-5.25 5.67.41.35.78 1.05.78 2.12 0 1.53-.01 2.76-.01 3.14 0 .31.21.67.8.56A10.52 10.52 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
              </svg>
              {en.githubLabel}
            </a>
          </div>
        </div>

        <h1 className="mt-5 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl dark:text-slate-100">
          {en.heroHeading}
        </h1>
        <p className="mx-auto mt-3 max-w-xl text-sm leading-relaxed text-slate-600 sm:text-base dark:text-slate-400">
          {en.heroDescription}
        </p>
      </header>

      <div className="mt-6 w-full rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg backdrop-blur dark:border-slate-800 dark:bg-slate-900/70">
        <div
          role="tablist"
          aria-label={en.inputMethodLabel}
          className="flex gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-950/60"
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
                aria-label={en.upload.ariaLabel}
                onClick={openFilePicker}
                onKeyDown={onDropzoneKeyDown}
                onDragEnter={onDragOver}
                onDragOver={onDragOver}
                onDragLeave={onDragLeave}
                onDrop={onDrop}
                className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 px-4 py-10 text-center transition hover:border-sky-500/60 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 dark:border-slate-700 dark:hover:bg-slate-800/40 ${
                  dragOver
                    ? 'border-sky-400 bg-sky-500/10'
                    : 'bg-slate-50 dark:bg-slate-950/40'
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
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  {en.upload.dropPrefix}{' '}
                  <span className="font-medium text-slate-900 dark:text-slate-100">
                    {en.upload.jsonExtension}
                  </span>{' '}
                  {en.upload.or}{' '}
                  <span className="font-medium text-slate-900 dark:text-slate-100">
                    {en.upload.yamlExtension}
                  </span>{' '}
                  {en.upload.dropSuffix}{' '}
                  <span className="font-medium text-sky-600 underline underline-offset-2 dark:text-sky-400">
                    {en.upload.clickToBrowse}
                  </span>
                </p>
                <p className="text-[0.6875rem] text-slate-500 dark:text-slate-500">
                  {en.upload.formatsHint}
                </p>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                aria-label={en.upload.fileInputLabel}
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
                {en.paste.label}
              </label>
              <textarea
                id="spec-paste"
                className={`${fieldClass} min-h-44 font-mono text-xs`}
                value={paste}
                onChange={(event) => setPaste(event.target.value)}
                spellCheck={false}
                placeholder={en.paste.placeholder}
                disabled={loading}
              />
              <div className="flex justify-end">
                <button
                  type="submit"
                  className={primaryButtonClass}
                  disabled={loading}
                >
                  {en.paste.submit}
                </button>
              </div>
            </form>
          ) : null}

          {tab === 'url' ? (
            <form className="flex flex-col gap-2" onSubmit={onUrlSubmit}>
              <div className="flex flex-col gap-2 sm:flex-row">
                <label htmlFor="spec-url" className="sr-only">
                  {en.url.label}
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
                  {en.url.submit}
                </button>
              </div>
              <p className="text-[0.6875rem] text-slate-500">{en.url.hint}</p>
            </form>
          ) : null}
        </div>
      </div>

      <button
        type="button"
        onClick={loadExample}
        disabled={loading}
        className="mt-4 text-xs text-slate-500 underline-offset-4 transition hover:text-sky-600 hover:underline disabled:opacity-60 dark:text-slate-500 dark:hover:text-sky-400"
      >
        {en.exampleButton}
      </button>

      {loading ? (
        <p
          role="status"
          className="mt-3 text-xs text-slate-500 dark:text-slate-400"
        >
          {en.loading}
        </p>
      ) : null}
      {error ? (
        <p
          role="alert"
          className="mt-4 w-full rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-center text-sm text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300"
        >
          {error}
        </p>
      ) : null}

      <ul className="mt-8 grid w-full grid-cols-1 gap-3 sm:grid-cols-3">
        <li className="flex flex-col items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-4 text-center dark:border-slate-800/80 dark:bg-slate-900/40">
          <ShieldCheck className="h-4 w-4 text-sky-400" aria-hidden="true" />
          <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
            {en.capabilities.clientSide.title}
          </span>
          <span className="text-[0.6875rem] leading-relaxed text-slate-500">
            {en.capabilities.clientSide.description}
          </span>
        </li>
        <li className="flex flex-col items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-4 text-center dark:border-slate-800/80 dark:bg-slate-900/40">
          <Cpu className="h-4 w-4 text-sky-400" aria-hidden="true" />
          <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
            {en.capabilities.localAi.title}
          </span>
          <span className="text-[0.6875rem] leading-relaxed text-slate-500">
            {en.capabilities.localAi.description}
          </span>
        </li>
        <li className="flex flex-col items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-4 text-center dark:border-slate-800/80 dark:bg-slate-900/40">
          <KeyRound className="h-4 w-4 text-sky-400" aria-hidden="true" />
          <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
            {en.capabilities.byok.title}
          </span>
          <span className="text-[0.6875rem] leading-relaxed text-slate-500">
            {en.capabilities.byok.description}
          </span>
        </li>
      </ul>
    </section>
  )
}
