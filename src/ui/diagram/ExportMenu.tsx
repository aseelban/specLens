import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from 'react'
import type { Node as FlowNode } from '@xyflow/react'
import { exportMenu as en } from '../../locales/en.ts'
import {
  checkPngCanvasSize,
  downloadExport,
  exportDiagram,
  exportElement,
  ExportTooLargeError,
  type ExportBackground,
  type ExportFormat,
  type PdfPageSize,
  type PngScale,
} from '../../export/exportDiagram.ts'

type ExportMenuProps = {
  /** Nodes currently rendered in the diagram (React Flow mode). */
  nodes?: FlowNode[]
  apiTitle: string
  apiVersion: string
  /** Used in the filename, e.g. `schema-graph`. */
  view: string
  /** Container that holds the React Flow canvas. */
  containerRef?: RefObject<HTMLDivElement>
  /** A rendered element to capture directly (e.g. a Mermaid diagram). */
  elementRef?: RefObject<HTMLElement>
}

type Toast = {
  id: number
  kind: 'success' | 'error'
  message: string
}

const triggerClass =
  'inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 shadow-sm hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'

const secondaryButtonClass =
  'inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'

const primaryButtonClass =
  'inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white'

const selectClass =
  'rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-200 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:focus:border-sky-400 dark:focus:ring-sky-500/30'

const fieldLabelClass =
  'flex items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300'

function formatPixels(value: number): string {
  return value.toLocaleString('en-US')
}

export function ExportMenu({
  nodes,
  apiTitle,
  apiVersion,
  view,
  containerRef,
  elementRef,
}: ExportMenuProps) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState<ExportFormat | null>(null)
  const [pngScale, setPngScale] = useState<PngScale>(2)
  const [background, setBackground] = useState<ExportBackground>('transparent')
  const [pdfPageSize, setPdfPageSize] = useState<PdfPageSize>('fit')
  const [tooLarge, setTooLarge] = useState<ExportTooLargeError | null>(null)
  const [toast, setToast] = useState<Toast | null>(null)

  const wrapperRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const scaleId = useId()
  const backgroundId = useId()
  const pdfPageSizeId = useId()

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), 6000)
    return () => window.clearTimeout(timer)
  }, [toast])

  useEffect(() => {
    if (!open) return

    function onPointerDown(event: MouseEvent) {
      const target = event.target
      if (
        target instanceof Node &&
        wrapperRef.current &&
        !wrapperRef.current.contains(target)
      ) {
        setOpen(false)
      }
    }

    document.addEventListener('mousedown', onPointerDown)
    return () => document.removeEventListener('mousedown', onPointerDown)
  }, [open])

  function closeMenu() {
    setOpen(false)
    setTooLarge(null)
    triggerRef.current?.focus()
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.stopPropagation()
      closeMenu()
    }
  }

  function showToast(kind: Toast['kind'], message: string) {
    setToast({ id: Date.now(), kind, message })
  }

  function errorMessage(error: unknown): string {
    if (error instanceof Error && error.message) {
      return en.errors.withMessage(error.message)
    }
    return en.errors.generic
  }

  async function runExport(format: ExportFormat, scaleOverride?: PngScale) {
    if (busy) return

    setBusy(format)
    setTooLarge(null)

    try {
      const shared = {
        format,
        apiTitle,
        apiVersion,
        view,
        date: new Date(),
        scale: scaleOverride ?? pngScale,
        background,
        pdfPageSize,
      }

      let result
      if (elementRef?.current) {
        result = await exportElement(elementRef.current, shared)
      } else {
        const element =
          containerRef?.current?.querySelector<HTMLElement>(
            '.react-flow__viewport',
          ) ?? null

        if (!element) {
          throw new Error(en.errors.canvasLoading)
        }
        if (!nodes) {
          throw new Error(en.errors.noNodes)
        }

        result = await exportDiagram(element, { ...shared, nodes })
      }

      await downloadExport(result)
      showToast('success', en.toast.downloaded(result.filename))
      setOpen(false)
    } catch (error: unknown) {
      if (error instanceof ExportTooLargeError) {
        setTooLarge(error)
        return
      }
      showToast('error', errorMessage(error))
    } finally {
      setBusy(null)
    }
  }

  const disabled = busy !== null
  const oneXSize = tooLarge
    ? {
        width: tooLarge.width / pngScale,
        height: tooLarge.height / pngScale,
      }
    : null
  const canTryOneX = oneXSize
    ? checkPngCanvasSize(oneXSize.width, oneXSize.height).ok
    : false

  return (
    <>
      <div ref={wrapperRef} className="relative" onKeyDown={onKeyDown}>
        <button
          ref={triggerRef}
          type="button"
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-label={en.aria.exportDiagram}
          onClick={() => {
            setOpen((value) => !value)
            setTooLarge(null)
          }}
          disabled={disabled}
          className={triggerClass}
        >
          {busy ? (
            <span
              aria-hidden="true"
              className="h-3 w-3 animate-spin rounded-full border border-slate-400 border-t-sky-600 dark:border-slate-500 dark:border-t-sky-400"
            />
          ) : (
            <svg
              aria-hidden="true"
              viewBox="0 0 20 20"
              fill="currentColor"
              className="h-3.5 w-3.5"
            >
              <path d="M10 2a1 1 0 0 1 1 1v7.6l2.3-2.3a1 1 0 1 1 1.4 1.4l-4 4a1 1 0 0 1-1.4 0l-4-4a1 1 0 1 1 1.4-1.4l2.3 2.3V3a1 1 0 0 1 1-1Z" />
              <path d="M3 14a1 1 0 0 1 1 1v1h12v-1a1 1 0 1 1 2 0v2a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1v-2a1 1 0 0 1 1-1Z" />
            </svg>
          )}
          {busy ? en.trigger.exporting : en.trigger.export}
        </button>

        {open ? (
          <div
            role="dialog"
            aria-label={en.aria.exportDiagram}
            aria-busy={disabled}
            className="absolute right-0 z-30 mt-1.5 w-72 rounded-xl border border-slate-200 bg-white p-3 text-left shadow-xl dark:border-slate-700 dark:bg-slate-900"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-50">
                  {en.dialog.title}
                </p>
                <p className="mt-0.5 text-[0.6875rem] text-slate-500 dark:text-slate-400">
                  {en.dialog.subtitle}
                </p>
              </div>
              <button
                type="button"
                onClick={closeMenu}
                aria-label={en.aria.closeMenu}
                className="-mt-1 inline-flex h-6 w-6 items-center justify-center rounded text-slate-500 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sky-600 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                {en.dialog.closeSymbol}
              </button>
            </div>

            {tooLarge ? (
              <div
                role="alert"
                className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[0.6875rem] leading-relaxed text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200"
              >
                <p className="font-semibold">{en.tooLarge.title}</p>
                <p className="mt-1">
                  {en.tooLarge.dimensions(
                    formatPixels(tooLarge.width),
                    formatPixels(tooLarge.height),
                    formatPixels(tooLarge.maxDimension),
                    formatPixels(tooLarge.maxPixels),
                  )}
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => void runExport('svg')}
                    disabled={disabled}
                    className={secondaryButtonClass}
                  >
                    {en.tooLarge.exportSvgInstead}
                  </button>
                  {canTryOneX ? (
                    <button
                      type="button"
                      onClick={() => {
                        setPngScale(1)
                        void runExport('png', 1)
                      }}
                      disabled={disabled}
                      className={secondaryButtonClass}
                    >
                      {en.tooLarge.tryOneX}
                    </button>
                  ) : null}
                </div>
              </div>
            ) : null}

            <section className="mt-3" aria-labelledby={`${scaleId}-png`}>
              <div className="flex items-center justify-between">
                <h3
                  id={`${scaleId}-png`}
                  className="text-[0.6875rem] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400"
                >
                  {en.png.title}
                </h3>
                <span className="text-[0.625rem] text-slate-400 dark:text-slate-500">
                  {en.png.badge}
                </span>
              </div>

              <div className="mt-2 flex flex-col gap-1.5">
                <label htmlFor={scaleId} className={fieldLabelClass}>
                  {en.png.scale}
                  <select
                    id={scaleId}
                    value={pngScale}
                    onChange={(event) => {
                      setPngScale(Number(event.target.value) as PngScale)
                      setTooLarge(null)
                    }}
                    disabled={disabled}
                    className={selectClass}
                  >
                    <option value={1}>{en.png.scale1}</option>
                    <option value={2}>{en.png.scale2}</option>
                    <option value={4}>{en.png.scale4}</option>
                  </select>
                </label>

                <label htmlFor={backgroundId} className={fieldLabelClass}>
                  {en.png.background}
                  <select
                    id={backgroundId}
                    value={background}
                    onChange={(event) =>
                      setBackground(event.target.value as ExportBackground)
                    }
                    disabled={disabled}
                    className={selectClass}
                  >
                    <option value="transparent">{en.png.transparent}</option>
                    <option value="white">{en.png.white}</option>
                    <option value="dark">{en.png.dark}</option>
                  </select>
                </label>
              </div>

              <button
                type="button"
                onClick={() => void runExport('png')}
                disabled={disabled}
                aria-label={en.png.exportAria}
                className={`${primaryButtonClass} mt-2`}
              >
                {busy === 'png' ? en.png.exporting : en.png.export}
              </button>
            </section>

            <div className="my-3 border-t border-slate-200 dark:border-slate-700" />

            <section aria-labelledby={`${scaleId}-svg`}>
              <div className="flex items-center justify-between">
                <h3
                  id={`${scaleId}-svg`}
                  className="text-[0.6875rem] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400"
                >
                  {en.svg.title}
                </h3>
                <span className="text-[0.625rem] text-slate-400 dark:text-slate-500">
                  {en.svg.badge}
                </span>
              </div>
              <p className="mt-1 text-[0.6875rem] text-slate-500 dark:text-slate-400">
                {en.svg.description}
              </p>
              <button
                type="button"
                onClick={() => void runExport('svg')}
                disabled={disabled}
                aria-label={en.svg.exportAria}
                className={`${primaryButtonClass} mt-2`}
              >
                {busy === 'svg' ? en.svg.exporting : en.svg.export}
              </button>
            </section>

            <div className="my-3 border-t border-slate-200 dark:border-slate-700" />

            <section aria-labelledby={`${scaleId}-pdf`}>
              <div className="flex items-center justify-between">
                <h3
                  id={`${scaleId}-pdf`}
                  className="text-[0.6875rem] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400"
                >
                  {en.pdf.title}
                </h3>
                <span className="text-[0.625rem] text-slate-400 dark:text-slate-500">
                  {en.pdf.badge}
                </span>
              </div>

              <label
                htmlFor={pdfPageSizeId}
                className={`${fieldLabelClass} mt-2`}
              >
                {en.pdf.pageSize}
                <select
                  id={pdfPageSizeId}
                  value={pdfPageSize}
                  onChange={(event) =>
                    setPdfPageSize(event.target.value as PdfPageSize)
                  }
                  disabled={disabled}
                  className={selectClass}
                >
                  <option value="fit">{en.pdf.fitDiagram}</option>
                  <option value="a4-landscape">{en.pdf.a4Landscape}</option>
                </select>
              </label>
              <p className="mt-1 text-[0.6875rem] text-slate-500 dark:text-slate-400">
                {en.pdf.description}
              </p>
              <button
                type="button"
                onClick={() => void runExport('pdf')}
                disabled={disabled}
                aria-label={en.pdf.exportAria}
                className={`${primaryButtonClass} mt-2`}
              >
                {busy === 'pdf' ? en.pdf.exporting : en.pdf.export}
              </button>
            </section>
          </div>
        ) : null}
      </div>

      {toast ? (
        <div
          role={toast.kind === 'error' ? 'alert' : 'status'}
          aria-live={toast.kind === 'error' ? 'assertive' : 'polite'}
          className={`fixed bottom-4 right-4 z-50 flex max-w-sm items-start gap-3 rounded-xl border px-4 py-3 text-sm shadow-lg ${
            toast.kind === 'error'
              ? 'border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200'
              : 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200'
          }`}
        >
          <span className="min-w-0 flex-1">{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label={en.toast.dismiss}
            className="-mr-1 -mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-current opacity-70 hover:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-current"
          >
            {en.toast.closeSymbol}
          </button>
        </div>
      ) : null}
    </>
  )
}
