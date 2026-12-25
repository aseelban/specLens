import { aiPanel as en } from '../locales/en.ts'

export type NeuralLatticeLoaderProps = {
  status?: string
  subtitle?: string
  onCancel?: () => void
  cancelLabel?: string
  className?: string
}

type LatticeNode = {
  id: string
  x: number
  y: number
  r: number
  delay: number
}

const NODES: readonly LatticeNode[] = [
  { id: 'core', x: 140, y: 100, r: 5.2, delay: 0 },
  { id: 'inner-n', x: 140, y: 60, r: 4, delay: 300 },
  { id: 'inner-e', x: 180, y: 100, r: 4, delay: 600 },
  { id: 'inner-s', x: 140, y: 140, r: 4, delay: 900 },
  { id: 'inner-w', x: 100, y: 100, r: 4, delay: 0 },
  { id: 'outer-n', x: 140, y: 18, r: 3.4, delay: 600 },
  { id: 'outer-e', x: 222, y: 100, r: 3.4, delay: 900 },
  { id: 'outer-s', x: 140, y: 182, r: 3.4, delay: 300 },
  { id: 'outer-w', x: 58, y: 100, r: 3.4, delay: 0 },
  { id: 'mid-ne', x: 181, y: 59, r: 3, delay: 300 },
  { id: 'mid-se', x: 181, y: 141, r: 3, delay: 600 },
  { id: 'mid-sw', x: 99, y: 141, r: 3, delay: 900 },
  { id: 'mid-nw', x: 99, y: 59, r: 3, delay: 0 },
]

const NODE_LOOKUP = new Map(NODES.map((node) => [node.id, node]))

const EDGES: ReadonlyArray<readonly [string, string]> = [
  ['outer-n', 'mid-ne'],
  ['mid-ne', 'outer-e'],
  ['outer-e', 'mid-se'],
  ['mid-se', 'outer-s'],
  ['outer-s', 'mid-sw'],
  ['mid-sw', 'outer-w'],
  ['outer-w', 'mid-nw'],
  ['mid-nw', 'outer-n'],
  ['inner-n', 'inner-e'],
  ['inner-e', 'inner-s'],
  ['inner-s', 'inner-w'],
  ['inner-w', 'inner-n'],
  ['outer-n', 'inner-n'],
  ['outer-e', 'inner-e'],
  ['outer-s', 'inner-s'],
  ['outer-w', 'inner-w'],
  ['core', 'inner-n'],
  ['core', 'inner-e'],
  ['core', 'inner-s'],
  ['core', 'inner-w'],
  ['mid-ne', 'inner-n'],
  ['mid-ne', 'inner-e'],
  ['mid-se', 'inner-e'],
  ['mid-se', 'inner-s'],
  ['mid-sw', 'inner-s'],
  ['mid-sw', 'inner-w'],
  ['mid-nw', 'inner-w'],
  ['mid-nw', 'inner-n'],
]

const PULSES = [
  {
    id: 'outer',
    d: 'M140 18 L181 59 L222 100 L181 141 L140 182 L99 141 L58 100 L99 59 Z',
    duration: '5.4s',
    delay: '0s',
  },
  {
    id: 'inner',
    d: 'M140 60 L180 100 L140 140 L100 100 Z',
    duration: '3.4s',
    delay: '-0.7s',
  },
  {
    id: 'vertical',
    d: 'M140 18 L140 60 L140 100 L140 140 L140 182',
    duration: '3.8s',
    delay: '-1.5s',
  },
  {
    id: 'horizontal',
    d: 'M58 100 L100 100 L140 100 L180 100 L222 100',
    duration: '3.1s',
    delay: '-2.2s',
  },
] as const

/** Abstract SVG + CSS loading state for long-running AI generation. */
export function NeuralLatticeLoader({
  status = en.lattice.defaultStatus,
  subtitle = en.lattice.mappingSubtitle,
  onCancel,
  cancelLabel = en.cancel,
  className = '',
}: NeuralLatticeLoaderProps) {
  return (
    <section
      aria-busy="true"
      className={`relative flex min-h-[260px] w-full flex-col items-center justify-center overflow-hidden rounded-xl border border-slate-200/90 bg-slate-50/90 p-8 dark:border-slate-800/80 dark:bg-slate-950/90 ${className}`}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 dark:hidden"
        style={{
          backgroundImage:
            'radial-gradient(circle, #cbd5e1 1px, transparent 1px)',
          backgroundSize: '18px 18px',
          opacity: 0.35,
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 hidden dark:block"
        style={{
          backgroundImage:
            'radial-gradient(circle, #1e293b 1px, transparent 1px)',
          backgroundSize: '18px 18px',
          opacity: 0.55,
        }}
      />

      {onCancel ? (
        <button
          type="button"
          onClick={onCancel}
          className="absolute right-3 top-3 z-10 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-sm transition hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          {cancelLabel}
        </button>
      ) : null}

      <svg
        aria-hidden="true"
        viewBox="0 0 280 200"
        className="relative z-[1] h-44 w-full max-w-[280px] overflow-visible sm:h-48"
      >
        <g fill="none" strokeWidth="1.2">
          {EDGES.map(([fromId, toId]) => {
            const from = NODE_LOOKUP.get(fromId)
            const to = NODE_LOOKUP.get(toId)
            if (!from || !to) return null
            return (
              <line
                key={`${fromId}-${toId}`}
                x1={from.x}
                y1={from.y}
                x2={to.x}
                y2={to.y}
                className="stroke-sky-500/30 dark:stroke-sky-400/25"
              />
            )
          })}
        </g>

        <g fill="none" strokeWidth="1.6" strokeLinecap="round">
          {PULSES.map((pulse) => (
            <path
              key={pulse.id}
              d={pulse.d}
              pathLength={100}
              strokeDasharray="16 84"
              className="lattice-pulse stroke-sky-600 dark:stroke-sky-400"
              style={{
                animationDuration: pulse.duration,
                animationDelay: pulse.delay,
              }}
            />
          ))}
        </g>

        <circle
          cx="140"
          cy="100"
          r="14"
          fill="none"
          strokeWidth="1.2"
          className="stroke-sky-500/30 dark:stroke-sky-400/30"
        />
        <circle
          cx="140"
          cy="100"
          r="12"
          fill="none"
          strokeWidth="1.2"
          className="lattice-halo stroke-sky-500/60 dark:stroke-sky-400/60"
        />
        <circle
          cx="140"
          cy="100"
          r="12"
          fill="none"
          strokeWidth="1.2"
          className="lattice-halo stroke-sky-500/60 dark:stroke-sky-400/60"
          style={{ animationDelay: '1.2s' }}
        />

        {NODES.map((node) => (
          <circle
            key={node.id}
            cx={node.x}
            cy={node.y}
            r={node.r}
            className="animate-pulse fill-sky-600 dark:fill-sky-400"
            style={{
              animationDelay: `${node.delay}ms`,
              animationDuration: '2.4s',
            }}
          />
        ))}
      </svg>

      <div className="relative z-[1] mt-2 flex flex-col items-center gap-1.5">
        <div
          role="status"
          aria-live="polite"
          className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-700 shadow-sm dark:border-slate-800 dark:bg-slate-900/90 dark:text-slate-200"
        >
          <span className="relative flex h-2 w-2" aria-hidden="true">
            <span className="absolute inline-flex h-2 w-2 animate-ping rounded-full bg-sky-500 dark:bg-sky-400" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-sky-500 dark:bg-sky-400" />
          </span>
          {status}
        </div>
        <p className="text-center text-xs text-slate-500 dark:text-slate-400">
          {subtitle}
        </p>
      </div>
    </section>
  )
}
