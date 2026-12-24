import type { HttpMethod } from '../core/model.ts'

export const HTTP_METHODS: readonly HttpMethod[] = [
  'get',
  'query',
  'post',
  'put',
  'patch',
  'delete',
  'options',
  'head',
  'trace',
]

/** Tailwind classes for method badges. Kept as full strings so Tailwind sees them. */
export const methodBadgeClass: Record<HttpMethod, string> = {
  get: 'bg-emerald-100 text-emerald-800 ring-1 ring-inset ring-emerald-600/20 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-400/30',

  query:
    'bg-fuchsia-100 text-fuchsia-800 ring-1 ring-inset ring-fuchsia-600/20 dark:bg-fuchsia-500/15 dark:text-fuchsia-300 dark:ring-fuchsia-400/30',
  post: 'bg-sky-100 text-sky-800 ring-1 ring-inset ring-sky-600/20 dark:bg-sky-500/15 dark:text-sky-300 dark:ring-sky-400/30',
  put: 'bg-amber-100 text-amber-900 ring-1 ring-inset ring-amber-600/20 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-400/30',
  patch:
    'bg-orange-100 text-orange-900 ring-1 ring-inset ring-orange-600/20 dark:bg-orange-500/15 dark:text-orange-300 dark:ring-orange-400/30',
  delete:
    'bg-rose-100 text-rose-800 ring-1 ring-inset ring-rose-600/20 dark:bg-rose-500/15 dark:text-rose-300 dark:ring-rose-400/30',
  options:
    'bg-violet-100 text-violet-800 ring-1 ring-inset ring-violet-600/20 dark:bg-violet-500/15 dark:text-violet-300 dark:ring-violet-400/30',
  head: 'bg-cyan-100 text-cyan-800 ring-1 ring-inset ring-cyan-600/20 dark:bg-cyan-500/15 dark:text-cyan-300 dark:ring-cyan-400/30',
  trace:
    'bg-slate-200 text-slate-700 ring-1 ring-inset ring-slate-500/20 dark:bg-slate-500/20 dark:text-slate-300 dark:ring-slate-400/30',
}

/** Accent colours used by diagram edges and node borders. */
export const methodAccent: Record<HttpMethod, string> = {
  get: '#059669',
  query: '#c026d3',
  post: '#0284c7',
  put: '#d97706',
  patch: '#ea580c',
  delete: '#e11d48',
  options: '#7c3aed',
  head: '#0891b2',
  trace: '#64748b',
}

/** Subtle surface classes for endpoint cards in the diagram. */
export const methodCardClass: Record<HttpMethod, string> = {
  get: 'border-emerald-300 bg-emerald-50/80 dark:border-emerald-500/40 dark:bg-emerald-500/10',

  query:
    'border-fuchsia-300 bg-fuchsia-50/80 dark:border-fuchsia-500/40 dark:bg-fuchsia-500/10',
  post: 'border-sky-300 bg-sky-50/80 dark:border-sky-500/40 dark:bg-sky-500/10',
  put: 'border-amber-300 bg-amber-50/80 dark:border-amber-500/40 dark:bg-amber-500/10',
  patch:
    'border-orange-300 bg-orange-50/80 dark:border-orange-500/40 dark:bg-orange-500/10',
  delete:
    'border-rose-300 bg-rose-50/80 dark:border-rose-500/40 dark:bg-rose-500/10',
  options:
    'border-violet-300 bg-violet-50/80 dark:border-violet-500/40 dark:bg-violet-500/10',
  head: 'border-cyan-300 bg-cyan-50/80 dark:border-cyan-500/40 dark:bg-cyan-500/10',
  trace:
    'border-slate-300 bg-slate-50/80 dark:border-slate-500/40 dark:bg-slate-500/10',
}
