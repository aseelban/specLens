import { useEffect, useId, useState, type RefObject } from 'react'
import { ImagePreviewDialog } from './ImagePreviewDialog.tsx'

type MermaidModule = (typeof import('mermaid'))['default']

let mermaidPromise: Promise<MermaidModule> | null = null

function loadMermaid(): Promise<MermaidModule> {
  if (!mermaidPromise) {
    mermaidPromise = import('mermaid').then((module) => {
      const mermaid = module.default
      mermaid.initialize({ startOnLoad: false, securityLevel: 'strict' })
      return mermaid
    })
  }
  return mermaidPromise
}

// Gives the SVG explicit size from its viewBox so it keeps its aspect ratio
// when shown as an <img> in the preview.
function svgToDataUrl(svg: Element): string {
  const clone = svg.cloneNode(true) as SVGSVGElement
  const [, , width, height] = (svg.getAttribute('viewBox') ?? '')
    .split(/\s+/)
    .map(Number)
  if (width && height) {
    clone.setAttribute('width', String(width))
    clone.setAttribute('height', String(height))
  }
  clone.removeAttribute('style')
  const markup = new XMLSerializer().serializeToString(clone)
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`
}

type MermaidDiagramProps = {
  code: string
  dark?: boolean
  /** The rendered SVG is placed here so it can be exported. */
  containerRef: RefObject<HTMLDivElement>
}

export function MermaidDiagram({
  code,
  dark,
  containerRef,
}: MermaidDiagramProps) {
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [preview, setPreview] = useState<{ src: string; alt: string } | null>(
    null,
  )
  const rawId = useId()
  const renderId = `mermaid-${rawId.replace(/[^a-zA-Z0-9]/g, '')}`

  useEffect(() => {
    let cancelled = false

    async function render() {
      try {
        const mermaid = await loadMermaid()
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: 'strict',
          theme: dark ? 'dark' : 'default',
        })
        const { svg } = await mermaid.render(renderId, code)
        if (cancelled) return
        if (containerRef.current) containerRef.current.innerHTML = svg
        setReady(true)
        setError(null)
      } catch (cause) {
        if (cancelled) return
        setReady(false)
        setError(
          cause instanceof Error
            ? cause.message
            : 'The diagram could not be rendered.',
        )
      }
    }

    void render()
    return () => {
      cancelled = true
    }
  }, [code, dark, renderId, containerRef])

  return (
    <div className="flex flex-col gap-2">
      {error ? (
        <p
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200"
        >
          {error}
        </p>
      ) : null}

      <div
        ref={containerRef}
        aria-label="User flow diagram"
        onClick={(event) => {
          const svg = (event.target as Element).closest?.('svg')
          if (!svg || !containerRef.current?.contains(svg)) return
          setPreview({
            src: svgToDataUrl(svg),
            alt: 'User flow diagram',
          })
        }}
        className="overflow-auto rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900 [&_svg]:cursor-zoom-in [&_svg]:transition-opacity [&_svg:hover]:opacity-80"
      />

      {!ready && !error ? (
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Rendering diagram…
        </p>
      ) : null}

      {preview ? (
        <ImagePreviewDialog
          src={preview.src}
          alt={preview.alt}
          onClose={() => setPreview(null)}
        />
      ) : null}
    </div>
  )
}
