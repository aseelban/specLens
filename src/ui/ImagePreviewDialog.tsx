import { useEffect, useId, useState } from 'react'
import { imagePreview as en } from '../locales/en.ts'

type ImagePreviewDialogProps = {
  src: string
  alt: string
  onClose: () => void
}

const MIN_ZOOM = 0.5
const MAX_ZOOM = 3
const ZOOM_STEP = 0.25

const controlClass =
  'inline-flex h-7 min-w-7 items-center justify-center rounded px-2 text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sky-600 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white'

export function ImagePreviewDialog({
  src,
  alt,
  onClose,
}: ImagePreviewDialogProps) {
  const titleId = useId()
  const [zoom, setZoom] = useState(1)

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  const clamp = (value: number) =>
    Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(value * 100) / 100))

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex max-h-[90vh] max-w-[95vw] flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl dark:border-slate-700 dark:bg-slate-900"
      >
        <div className="flex items-center justify-between gap-3">
          <h2
            id={titleId}
            className="min-w-0 truncate text-sm font-semibold text-slate-900 dark:text-slate-50"
          >
            {alt || en.defaultTitle}
          </h2>
          <div className="flex shrink-0 items-center gap-1">
            <div
              role="group"
              aria-label={en.zoom}
              className="flex items-center rounded-lg border border-slate-200 p-0.5 dark:border-slate-700"
            >
              <button
                type="button"
                onClick={() => setZoom((value) => clamp(value - ZOOM_STEP))}
                disabled={zoom <= MIN_ZOOM}
                aria-label={en.zoomOut}
                className={controlClass}
              >
                −
              </button>
              <button
                type="button"
                onClick={() => setZoom(1)}
                aria-label={en.resetZoom}
                className={`${controlClass} tabular-nums`}
              >
                {Math.round(zoom * 100)}%
              </button>
              <button
                type="button"
                onClick={() => setZoom((value) => clamp(value + ZOOM_STEP))}
                disabled={zoom >= MAX_ZOOM}
                aria-label={en.zoomIn}
                className={controlClass}
              >
                +
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={en.close}
              className="-mr-1 inline-flex h-7 w-7 items-center justify-center rounded text-slate-500 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sky-600 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              ×
            </button>
          </div>
        </div>
        <div className="overflow-auto">
          <img
            src={src}
            alt={alt}
            style={{ width: `calc(min(90vw, 1200px) * ${zoom})` }}
            className="h-auto max-w-none"
          />
        </div>
      </div>
    </div>
  )
}
