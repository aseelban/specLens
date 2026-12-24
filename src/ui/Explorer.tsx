import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react'
import { FixedSizeList, type ListChildComponentProps } from 'react-window'
import { ChevronRight, LayoutGrid } from 'lucide-react'
import type {
  DiagramGraphOptions,
  DiagramGraphResult,
} from '../core/diagram.ts'
import type {
  ApiEndpoint,
  ApiModel,
  ApiParameter,
  ApiResponse,
} from '../core/model.ts'
import type { AiSettings } from '../ai/settings.ts'
import { AiPanel } from './AiPanel.tsx'
import { AiSettingsDialog } from './AiSettingsDialog.tsx'
import { ConfirmDialog } from './ConfirmDialog.tsx'
import { modelCacheKey } from './modelKey.ts'
import { usePersistedState } from './usePersistedState.ts'
import { EndpointCode } from './EndpointCode.tsx'
import { MethodBadge } from './MethodBadge.tsx'
import { SchemaTree } from './SchemaTree.tsx'

const DiagramView = lazy(() => import('./diagram/DiagramView.tsx'))

type ExplorerProps = {
  model: ApiModel
  onLoadDifferentSpec: () => void
  dark: boolean
  onToggleDark: () => void
  /**
   * Optional worker-backed layout function. When omitted (for example in
   * tests), DiagramView computes the layout locally with the same pure code.
   */
  layoutDiagram?: (options: DiagramGraphOptions) => Promise<DiagramGraphResult>
  getEndpointContext?: (path: string, method: string) => Promise<string>
  aiSettings?: AiSettings
  onSaveAiSettings?: (settings: AiSettings) => void
  onClearAiKey?: () => void
}

type View = 'overview' | 'details' | 'diagram' | 'ai'

type SidebarGroup = {
  kind: 'group'
  tag: string
  description?: string
  count: number
}

type SidebarEndpoint = {
  kind: 'endpoint'
  endpoint: ApiEndpoint
}

type SidebarRow = SidebarGroup | SidebarEndpoint

type SidebarRowData = {
  rows: SidebarRow[]
  selectedId: string | null
  activeIndex: number
  onSelect: (id: string, index: number) => void
}

const SIDEBAR_ROW_HEIGHT = 60

function isEndpointRow(row: SidebarRow | undefined): row is SidebarEndpoint {
  return row?.kind === 'endpoint'
}

function firstEndpointIndex(rows: SidebarRow[]): number {
  return rows.findIndex(isEndpointRow)
}

function nextEndpointIndex(
  rows: SidebarRow[],
  from: number,
  direction: 1 | -1,
): number {
  let index = from + direction

  while (index >= 0 && index < rows.length) {
    if (rows[index]?.kind === 'endpoint') return index
    index += direction
  }

  return from
}

function normalizeSearchText(value: string): string {
  return value.normalize('NFKC').toLowerCase()
}

/**
 * Searchable text for an endpoint: path, summary, description,
 * operationId, method, and tags. Deliberately NOT schema internals —
 * matching deep fields (e.g. every endpoint transitively referencing a
 * `refunded_amount` property) would make terms like "refund" match all.
 */
function endpointSearchText(endpoint: ApiEndpoint): string {
  return normalizeSearchText(
    [
      endpoint.method,
      endpoint.path,
      endpoint.summary ?? '',
      endpoint.description ?? '',
      endpoint.operationId ?? '',
      ...endpoint.tags,
    ].join(' '),
  )
}

/** Sidebar filtering only kicks in at 3+ trimmed characters. */
const SIDEBAR_SEARCH_MIN_LENGTH = 3

function buildSidebarRows(model: ApiModel, query: string): SidebarRow[] {
  const normalizedQuery = normalizeSearchText(query.trim())
  // Below the threshold the full list stays visible while typing; at or
  // above it we filter strictly — including down to an empty list. There
  // is intentionally no fallback to all endpoints on zero matches.
  const filtering = normalizedQuery.length >= SIDEBAR_SEARCH_MIN_LENGTH
  const groups = new Map<string, ApiEndpoint[]>()

  for (const endpoint of model.endpoints) {
    if (filtering && !endpointSearchText(endpoint).includes(normalizedQuery)) {
      continue
    }

    const tag = endpoint.tags[0] ?? 'Untagged'
    const existing = groups.get(tag)
    if (existing) {
      existing.push(endpoint)
    } else {
      groups.set(tag, [endpoint])
    }
  }

  const tagDescriptions = new Map(
    model.tags.map((tag) => [tag.name, tag.description]),
  )
  const orderedTags = [
    ...new Set([...model.tags.map((tag) => tag.name), ...groups.keys()]),
  ]

  const rows: SidebarRow[] = []
  for (const tag of orderedTags) {
    const endpoints = groups.get(tag)
    if (!endpoints || endpoints.length === 0) continue

    rows.push({
      kind: 'group',
      tag,
      description: tagDescriptions.get(tag),
      count: endpoints.length,
    })

    for (const endpoint of endpoints) {
      rows.push({ kind: 'endpoint', endpoint })
    }
  }

  return rows
}

function countEndpointRows(rows: SidebarRow[]): number {
  return rows.reduce(
    (total, row) => total + (row.kind === 'endpoint' ? 1 : 0),
    0,
  )
}

/** Measure a container so react-window can fill the available height. */
function useElementHeight<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [height, setHeight] = useState(600)

  useEffect(() => {
    const element = ref.current
    if (!element) return

    const update = () => {
      const measured = element.getBoundingClientRect().height
      setHeight(measured > 0 ? measured : 600)
    }

    update()

    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', update)
      return () => window.removeEventListener('resize', update)
    }

    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  return { ref, height }
}

function SidebarRowView({
  index,
  style,
  data,
}: ListChildComponentProps<SidebarRowData>) {
  const row = data.rows[index]

  if (!row) return null

  if (row.kind === 'group') {
    return (
      <div
        style={style}
        role="presentation"
        className="flex items-end justify-between gap-2 px-4 pb-1 pt-4 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400"
      >
        <span className="truncate" title={row.description}>
          {row.tag}
        </span>
        <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[0.625rem] font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-400">
          {row.count}
        </span>
      </div>
    )
  }

  const selected = row.endpoint.id === data.selectedId
  const active = index === data.activeIndex

  return (
    <div style={style} className="px-2">
      <button
        type="button"
        id={`sidebar-row-${index}`}
        role="option"
        aria-selected={selected}
        tabIndex={-1}
        onClick={() => data.onSelect(row.endpoint.id, index)}
        className={`flex h-full w-full items-start gap-2 rounded-lg px-2 py-2 text-left focus:outline-none ${
          selected
            ? 'bg-sky-50 ring-1 ring-inset ring-sky-200 dark:bg-sky-500/10 dark:ring-sky-400/30'
            : active
              ? 'bg-slate-50 ring-1 ring-inset ring-slate-200 dark:bg-slate-800/60 dark:ring-slate-700'
              : ''
        }`}
      >
        <MethodBadge method={row.endpoint.method} className="mt-0.5" />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-mono text-xs text-slate-800 dark:text-slate-200">
            {row.endpoint.path}
          </span>
          <span className="mt-0.5 block truncate text-xs text-slate-500 dark:text-slate-400">
            {row.endpoint.summary ?? row.endpoint.operationId ?? 'No summary'}
          </span>
        </span>
      </button>
    </div>
  )
}

function statusBadgeClass(status: string): string {
  if (/^2/.test(status)) {
    return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300'
  }
  if (/^3/.test(status)) {
    return 'bg-amber-100 text-amber-900 dark:bg-amber-500/15 dark:text-amber-300'
  }
  if (/^4/.test(status)) {
    return 'bg-rose-100 text-rose-800 dark:bg-rose-500/15 dark:text-rose-300'
  }
  if (/^5/.test(status)) {
    return 'bg-violet-100 text-violet-800 dark:bg-violet-500/15 dark:text-violet-300'
  }
  return 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
}

function compareStatuses(a: ApiResponse, b: ApiResponse): number {
  const numeric = (status: string) => /^\d+$/.test(status)
  if (numeric(a.status) && numeric(b.status)) {
    return Number(a.status) - Number(b.status)
  }
  if (numeric(a.status)) return -1
  if (numeric(b.status)) return 1
  if (a.status === 'default') return 1
  if (b.status === 'default') return -1
  return a.status.localeCompare(b.status)
}

function parameterType(parameter: ApiParameter): string {
  return parameter.schemaName ?? parameter.type ?? 'unknown'
}

function SectionHeading({
  id,
  children,
}: {
  id: string
  children: React.ReactNode
}) {
  return (
    <h3
      id={id}
      className="text-sm font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400"
    >
      {children}
    </h3>
  )
}

function ParametersSection({ endpoint }: { endpoint: ApiEndpoint }) {
  const id = useId()

  return (
    <section aria-labelledby={id} className="mt-8">
      <SectionHeading id={id}>Parameters</SectionHeading>
      {endpoint.parameters.length === 0 ? (
        <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
          No parameters.
        </p>
      ) : (
        <div className="mt-2 overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700">
          <table className="w-full min-w-[36rem] border-collapse text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500 dark:bg-slate-800/60 dark:text-slate-400">
              <tr>
                <th scope="col" className="px-3 py-2 font-medium">
                  Name
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  In
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  Type
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  Required
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  Description
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
              {endpoint.parameters.map((parameter) => (
                <tr
                  key={`${parameter.in}:${parameter.name}`}
                  className="align-top"
                >
                  <td className="px-3 py-2">
                    <code className="font-mono text-xs text-slate-800 dark:text-slate-200">
                      {parameter.name}
                    </code>
                    {parameter.deprecated ? (
                      <span className="ml-2 rounded bg-amber-100 px-1 py-0.5 text-[0.625rem] font-medium uppercase text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
                        deprecated
                      </span>
                    ) : null}
                  </td>
                  <td className="px-3 py-2 text-slate-600 dark:text-slate-300">
                    {parameter.in}
                  </td>
                  <td className="px-3 py-2">
                    <code className="font-mono text-xs text-slate-600 dark:text-slate-300">
                      {parameterType(parameter)}
                    </code>
                  </td>
                  <td className="px-3 py-2 text-slate-600 dark:text-slate-300">
                    {parameter.required ? 'Yes' : 'No'}
                  </td>
                  <td className="px-3 py-2 text-slate-600 dark:text-slate-300">
                    {parameter.description ?? '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

function RequestBodySection({
  model,
  endpoint,
}: {
  model: ApiModel
  endpoint: ApiEndpoint
}) {
  const id = useId()
  const body = endpoint.requestBody

  return (
    <section aria-labelledby={id} className="mt-8">
      <div className="flex items-center gap-2">
        <SectionHeading id={id}>Request body</SectionHeading>
        {body ? (
          <span
            className={`rounded px-1.5 py-0.5 text-[0.625rem] font-medium uppercase tracking-wide ${
              body.required
                ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300'
                : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
            }`}
          >
            {body.required ? 'required' : 'optional'}
          </span>
        ) : null}
      </div>

      {!body ? (
        <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
          No request body.
        </p>
      ) : (
        <div className="mt-2 flex flex-col gap-3">
          {body.description ? (
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {body.description}
            </p>
          ) : null}
          <ContentTypeChips contentTypes={body.contentTypes} />
          {body.schemaName ? (
            <SchemaTree model={model} schemaName={body.schemaName} />
          ) : (
            <p className="rounded-md border border-dashed border-slate-300 px-3 py-2 text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">
              This body uses an anonymous schema.
            </p>
          )}
        </div>
      )}
    </section>
  )
}

function ContentTypeChips({ contentTypes }: { contentTypes: string[] }) {
  if (contentTypes.length === 0) return null

  return (
    <div className="flex flex-wrap gap-1.5">
      {contentTypes.map((contentType) => (
        <code
          key={contentType}
          className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[0.6875rem] text-slate-600 dark:bg-slate-800 dark:text-slate-300"
        >
          {contentType}
        </code>
      ))}
    </div>
  )
}

function ResponsesSection({
  model,
  endpoint,
}: {
  model: ApiModel
  endpoint: ApiEndpoint
}) {
  const id = useId()
  const responses = Object.values(endpoint.responses).sort(compareStatuses)

  return (
    <section aria-labelledby={id} className="mt-8">
      <SectionHeading id={id}>Responses</SectionHeading>
      {responses.length === 0 ? (
        <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
          No responses documented.
        </p>
      ) : (
        <div className="mt-2 flex flex-col gap-3">
          {responses.map((response) => (
            <div
              key={response.status}
              className="rounded-lg border border-slate-200 dark:border-slate-700"
            >
              <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 px-3 py-2 dark:border-slate-700">
                <span
                  className={`rounded px-2 py-0.5 font-mono text-xs font-semibold ${statusBadgeClass(response.status)}`}
                >
                  {response.status}
                </span>
                <p className="min-w-0 flex-1 text-sm text-slate-700 dark:text-slate-300">
                  {response.description || 'No description'}
                </p>
              </div>
              <div className="flex flex-col gap-2 p-3">
                <ContentTypeChips contentTypes={response.contentTypes} />
                {response.schemaName ? (
                  <SchemaTree model={model} schemaName={response.schemaName} />
                ) : (
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    No schema documented for this response.
                  </p>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

function SecuritySection({
  model,
  endpoint,
}: {
  model: ApiModel
  endpoint: ApiEndpoint
}) {
  const id = useId()

  return (
    <section aria-labelledby={id} className="mt-8">
      <SectionHeading id={id}>Security</SectionHeading>
      {endpoint.security.length === 0 ? (
        <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
          No authentication requirements for this operation.
        </p>
      ) : (
        <ul className="mt-2 flex flex-col gap-2">
          {endpoint.security.map((requirement, index) => (
            <li
              key={index}
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-700"
            >
              {Object.entries(requirement).map(([name, scopes]) => {
                const scheme = model.securitySchemes[name]
                return (
                  <div
                    key={name}
                    className="flex flex-wrap items-baseline gap-2"
                  >
                    <code className="font-mono text-xs font-semibold text-slate-800 dark:text-slate-200">
                      {name}
                    </code>
                    {scheme ? (
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        {scheme.type}
                        {scheme.scheme ? ` · ${scheme.scheme}` : ''}
                        {scheme.in ? ` · ${scheme.in}` : ''}
                      </span>
                    ) : null}
                    {scopes.length > 0 ? (
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        scopes: {scopes.join(', ')}
                      </span>
                    ) : null}
                  </div>
                )
              })}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function EndpointDetails({
  model,
  endpoint,
}: {
  model: ApiModel
  endpoint: ApiEndpoint | undefined
}) {
  if (!endpoint) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center">
        <h2 className="text-lg font-semibold text-slate-800 dark:text-slate-100">
          No endpoint selected
        </h2>
        <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
          Choose an endpoint from the sidebar or clear the search filter.
        </p>
      </div>
    )
  }

  return <EndpointDetailsContent model={model} endpoint={endpoint} />
}

function EndpointDetailsContent({
  model,
  endpoint,
}: {
  model: ApiModel
  endpoint: ApiEndpoint
}) {
  const [tab, setTab] = usePersistedState<'overview' | 'code'>(
    ['ui', 'endpoint-tab', endpoint.id],
    'overview',
  )
  const title =
    endpoint.summary ??
    endpoint.operationId ??
    `${endpoint.method.toUpperCase()} ${endpoint.path}`

  return (
    <article className="mx-auto w-full max-w-4xl px-4 py-6 md:px-8">
      <div className="flex flex-wrap items-center gap-2">
        <MethodBadge method={endpoint.method} />
        <code className="break-all font-mono text-sm font-medium text-slate-900 dark:text-slate-100">
          {endpoint.path}
        </code>
        {endpoint.deprecated ? (
          <span className="rounded bg-amber-100 px-2 py-0.5 text-[0.625rem] font-semibold uppercase tracking-wide text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
            deprecated
          </span>
        ) : null}
      </div>

      <h2 className="mt-3 text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
        {title}
      </h2>

      {endpoint.description && endpoint.description !== endpoint.summary ? (
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-600 dark:text-slate-300">
          {endpoint.description}
        </p>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
        {endpoint.operationId ? (
          <code className="rounded bg-slate-100 px-2 py-0.5 font-mono dark:bg-slate-800">
            operationId: {endpoint.operationId}
          </code>
        ) : null}
        {endpoint.tags.map((tag) => (
          <span
            key={tag}
            className="rounded bg-sky-50 px-2 py-0.5 text-sky-700 ring-1 ring-inset ring-sky-200 dark:bg-sky-500/10 dark:text-sky-300 dark:ring-sky-400/30"
          >
            {tag}
          </span>
        ))}
      </div>

      <div
        role="tablist"
        aria-label="Endpoint view"
        className="mt-5 flex w-fit gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800"
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'overview'}
          onClick={() => setTab('overview')}
          className={`rounded-md px-2.5 py-1 text-xs font-medium ${
            tab === 'overview'
              ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-50'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
          }`}
        >
          Overview
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'code'}
          onClick={() => setTab('code')}
          className={`rounded-md px-2.5 py-1 text-xs font-medium ${
            tab === 'code'
              ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-50'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
          }`}
        >
          Code
        </button>
      </div>

      {tab === 'overview' ? (
        <>
          <ParametersSection endpoint={endpoint} />
          <RequestBodySection model={model} endpoint={endpoint} />
          <ResponsesSection model={model} endpoint={endpoint} />
          <SecuritySection model={model} endpoint={endpoint} />
        </>
      ) : (
        <EndpointCode key={endpoint.id} model={model} endpoint={endpoint} />
      )}
    </article>
  )
}

export function Explorer({
  model,
  onLoadDifferentSpec,
  dark,
  onToggleDark,
  layoutDiagram,
  getEndpointContext,
  aiSettings,
  onSaveAiSettings,
  onClearAiKey,
}: ExplorerProps) {
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [confirmLoadOpen, setConfirmLoadOpen] = useState(false)
  const [query, setQuery] = useState('')
  const tabId = useId()

  // View + selection come from the persisted query cache, so switching tabs
  // or reloading keeps your place. The key is scoped to this spec.
  const cacheKey = useMemo(() => modelCacheKey(model), [model])
  const [uiState, setUiState] = usePersistedState<{
    view: View
    selectedId: string | null
  }>(['ui', 'explorer', cacheKey], () => ({
    view: 'overview',
    selectedId: model.endpoints[0]?.id ?? null,
  }))
  const view = uiState.view
  const selectedId = uiState.selectedId

  const setView = useCallback(
    (next: View) => setUiState((previous) => ({ ...previous, view: next })),
    [setUiState],
  )
  const setSelectedId = useCallback(
    (next: string | null) =>
      setUiState((previous) => ({ ...previous, selectedId: next })),
    [setUiState],
  )

  const rows = useMemo(() => buildSidebarRows(model, query), [model, query])
  const endpointCount = useMemo(() => countEndpointRows(rows), [rows])
  const firstEndpoint = firstEndpointIndex(rows)
  const [activeIndex, setActiveIndex] = useState(firstEndpoint)
  const safeActiveIndex = isEndpointRow(rows[activeIndex])
    ? activeIndex
    : firstEndpoint

  const { ref: listWrapperRef, height: listHeight } =
    useElementHeight<HTMLDivElement>()
  const listRef = useRef<FixedSizeList>(null)

  const selectedEndpoint =
    model.endpoints.find((endpoint) => endpoint.id === selectedId) ??
    model.endpoints[0]

  useEffect(() => {
    if (safeActiveIndex >= 0) {
      listRef.current?.scrollToItem(safeActiveIndex, 'smart')
    }
  }, [safeActiveIndex])

  const selectEndpoint = useCallback(
    (id: string, index: number) => {
      setSelectedId(id)
      setActiveIndex(index)
      setView('details')
    },
    [setSelectedId, setView],
  )

  const openEndpointFromDiagram = useCallback(
    (id: string) => {
      setSelectedId(id)
      setView('details')
      const index = rows.findIndex(
        (row) => row.kind === 'endpoint' && row.endpoint.id === id,
      )
      if (index >= 0) setActiveIndex(index)
    },
    [rows, setSelectedId, setView],
  )

  function selectActiveRow() {
    const row = rows[safeActiveIndex]
    if (isEndpointRow(row)) selectEndpoint(row.endpoint.id, safeActiveIndex)
  }

  function onListKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (rows.length === 0) return

    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      setActiveIndex(
        nextEndpointIndex(
          rows,
          safeActiveIndex >= 0 ? safeActiveIndex : firstEndpoint,
          event.key === 'ArrowDown' ? 1 : -1,
        ),
      )
      return
    }

    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault()
      const fromEnd = event.key === 'End'
      let index = fromEnd ? rows.length - 1 : 0
      while (
        index >= 0 &&
        index < rows.length &&
        rows[index]?.kind !== 'endpoint'
      ) {
        index += fromEnd ? -1 : 1
      }
      if (index >= 0 && index < rows.length) setActiveIndex(index)
      return
    }

    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      selectActiveRow()
    }
  }

  // Only one sidebar item may look active: while API Overview is the page,
  // no endpoint row is selected or keyboard-highlighted.
  const overviewActive = view === 'overview'
  const sidebarRowData: SidebarRowData = {
    rows,
    selectedId: overviewActive ? null : (selectedEndpoint?.id ?? null),
    activeIndex: overviewActive ? -1 : safeActiveIndex,
    onSelect: selectEndpoint,
  }

  return (
    <div className="flex h-screen flex-col bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <header className="sticky top-0 z-40 flex shrink-0 items-center gap-3 border-b border-slate-200 bg-white px-4 py-2.5 dark:border-slate-800 dark:bg-slate-900">
        <img
          src={`${import.meta.env.BASE_URL}logo.svg`}
          alt=""
          aria-hidden="true"
          className="h-8 w-8 shrink-0"
        />
        <div className="min-w-0">
          <h1 className="truncate text-base font-semibold tracking-tight">
            {model.info.title}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Version {model.info.version} ·{' '}
            {model.endpoints.length.toLocaleString()} endpoint
            {model.endpoints.length === 1 ? '' : 's'}
          </p>
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-2">
          {aiSettings && onSaveAiSettings && onClearAiKey ? (
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="AI settings"
              title="AI settings"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 text-slate-600 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                className="h-4 w-4"
              >
                <path d="M4 7h16M4 12h16M4 17h16" />
                <circle cx="8" cy="7" r="2" fill="currentColor" stroke="none" />
                <circle
                  cx="16"
                  cy="12"
                  r="2"
                  fill="currentColor"
                  stroke="none"
                />
                <circle
                  cx="10"
                  cy="17"
                  r="2"
                  fill="currentColor"
                  stroke="none"
                />
              </svg>
              <span className="hidden text-xs font-medium sm:inline">
                AI settings
              </span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={onToggleDark}
            aria-pressed={dark}
            aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            {dark ? (
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                className="h-4 w-4"
                fill="currentColor"
              >
                <path d="M12 4a1 1 0 0 1 1 1v2a1 1 0 0 1-2 0V5a1 1 0 0 1 1-1Zm0 12a1 1 0 0 1 1 1v2a1 1 0 0 1-2 0v-2a1 1 0 0 1 1-1Zm8-5a1 1 0 0 1-1 1h-2a1 1 0 0 1 0-2h2a1 1 0 0 1 1 1ZM6 12a1 1 0 0 1-1 1H3a1 1 0 0 1 0-2h2a1 1 0 0 1 1 1Zm11.66-6.66a1 1 0 0 1 0 1.42l-1.42 1.41a1 1 0 1 1-1.41-1.41l1.41-1.42a1 1 0 0 1 1.42 0ZM8.17 15.83a1 1 0 0 1 0 1.42l-1.42 1.41a1 1 0 0 1-1.41-1.41l1.41-1.42a1 1 0 0 1 1.42 0Zm9.49 2.83a1 1 0 0 1-1.42 0l-1.41-1.41a1 1 0 0 1 1.41-1.42l1.42 1.42a1 1 0 0 1 0 1.41ZM8.17 8.17a1 1 0 0 1-1.42 0L5.34 6.75a1 1 0 0 1 1.41-1.41l1.42 1.41a1 1 0 0 1 0 1.42ZM12 7a5 5 0 1 1 0 10 5 5 0 0 1 0-10Z" />
              </svg>
            ) : (
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                className="h-4 w-4"
                fill="currentColor"
              >
                <path d="M12.3 3a9 9 0 1 0 8.7 11.5 1 1 0 0 0-1.35-1.15A7 7 0 0 1 11.1 4.4 1 1 0 0 0 10 3.2c.7-.13 1.5-.2 2.3-.2Z" />
              </svg>
            )}
          </button>

          <button
            type="button"
            onClick={() => setConfirmLoadOpen(true)}
            className="inline-flex items-center justify-center rounded-lg bg-slate-900 px-3 py-2 text-sm font-medium text-white hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
          >
            Load different spec
          </button>
          <ConfirmDialog
            open={confirmLoadOpen}
            title="Load a Different Spec?"
            message="Starting a new specification will discard your current work. Are you sure you want to continue?"
            cancelLabel="Cancel"
            confirmLabel="Start New Spec"
            onCancel={() => setConfirmLoadOpen(false)}
            onConfirm={() => {
              setConfirmLoadOpen(false)
              onLoadDifferentSpec()
            }}
          />
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <aside className="flex w-full shrink-0 flex-col border-b border-slate-200 bg-white md:w-80 md:border-b-0 md:border-r dark:border-slate-800 dark:bg-slate-900/40">
          <div className="p-3">
            <label htmlFor="endpoint-search" className="sr-only">
              Search endpoints
            </label>
            <input
              id="endpoint-search"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search path, method, summary…"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm outline-none placeholder:text-slate-400 focus:border-sky-600 focus:ring-2 focus:ring-sky-200 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-sky-400 dark:focus:ring-sky-500/30"
            />
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              {endpointCount.toLocaleString()} of{' '}
              {model.endpoints.length.toLocaleString()} endpoints
            </p>
            {query.trim().length > 0 &&
            query.trim().length < SIDEBAR_SEARCH_MIN_LENGTH ? (
              <p className="mt-1 text-[0.6875rem] text-slate-400 dark:text-slate-500">
                Type at least 3 characters to filter…
              </p>
            ) : null}
          </div>

          <div className="px-3 pb-3.5 mb-3.5 border-b border-slate-800/80">
            <button
              type="button"
              onClick={() => setView('overview')}
              aria-current={overviewActive ? 'page' : undefined}
              className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl border text-sm font-medium transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 ${
                overviewActive
                  ? 'bg-[#0c2d48]/70 border-sky-400/70 text-white shadow-[0_0_18px_rgba(56,189,248,0.12)]'
                  : 'bg-slate-900/60 border-slate-800 text-slate-300 hover:bg-slate-800/70 hover:border-slate-700 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-3">
                <span
                  className={`p-2 rounded-lg border transition-colors ${
                    overviewActive
                      ? 'bg-sky-500/15 border-sky-400/40 text-sky-400'
                      : 'bg-slate-800/80 border-slate-700/70 text-slate-400'
                  }`}
                >
                  <LayoutGrid className="w-4 h-4" strokeWidth={1.8} />
                </span>
                <span>API Overview</span>
              </span>
              <ChevronRight
                className={`w-4 h-4 ${overviewActive ? 'text-sky-400' : 'text-slate-500'}`}
              />
            </button>
          </div>

          <div
            ref={listWrapperRef}
            role="listbox"
            aria-label="Endpoints"
            aria-activedescendant={
              isEndpointRow(rows[safeActiveIndex])
                ? `sidebar-row-${safeActiveIndex}`
                : undefined
            }
            tabIndex={0}
            onKeyDown={onListKeyDown}
            onFocus={() => {
              if (!isEndpointRow(rows[safeActiveIndex]) && firstEndpoint >= 0) {
                setActiveIndex(firstEndpoint)
              }
            }}
            className="h-[40vh] min-h-0 overflow-hidden outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sky-600 md:h-auto md:flex-1"
          >
            {rows.length === 0 ? (
              <div className="px-4 py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                No endpoints found matching '{query.trim()}'
              </div>
            ) : (
              <FixedSizeList
                ref={listRef}
                height={listHeight}
                width="100%"
                itemCount={rows.length}
                itemSize={SIDEBAR_ROW_HEIGHT}
                itemData={sidebarRowData}
              >
                {SidebarRowView}
              </FixedSizeList>
            )}
          </div>
        </aside>

        <main className="flex min-w-0 flex-1 flex-col">
          {view !== 'overview' ? (
            <div className="flex shrink-0 items-center gap-2 border-b border-slate-200 px-3 py-2 dark:border-slate-800">
              <div
                role="tablist"
                aria-label="Explorer view"
                className="flex gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800"
              >
                <button
                  type="button"
                  role="tab"
                  id={`${tabId}-details`}
                  aria-selected={view === 'details'}
                  aria-controls={`${tabId}-panel`}
                  onClick={() => setView('details')}
                  className={`rounded-md px-3 py-1 text-xs font-medium ${
                    view === 'details'
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-50'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                  }`}
                >
                  Details
                </button>
                <button
                  type="button"
                  role="tab"
                  id={`${tabId}-diagram`}
                  aria-selected={view === 'diagram'}
                  aria-controls={`${tabId}-panel`}
                  onClick={() => setView('diagram')}
                  className={`rounded-md px-3 py-1 text-xs font-medium ${
                    view === 'diagram'
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-50'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                  }`}
                >
                  Diagram
                </button>
                {aiSettings ? (
                  <button
                    type="button"
                    role="tab"
                    id={`${tabId}-ai`}
                    aria-selected={view === 'ai'}
                    aria-controls={`${tabId}-panel`}
                    onClick={() => setView('ai')}
                    className={`rounded-md px-3 py-1 text-xs font-medium ${
                      view === 'ai'
                        ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-50'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                    }`}
                  >
                    AI
                  </button>
                ) : null}
              </div>
              {selectedEndpoint ? (
                <p className="ml-auto min-w-0 truncate text-xs text-slate-500 dark:text-slate-400">
                  {selectedEndpoint.summary ?? selectedEndpoint.path}
                </p>
              ) : null}
            </div>
          ) : null}

          <div
            id={`${tabId}-panel`}
            role="tabpanel"
            aria-label={view === 'overview' ? 'API Overview' : undefined}
            aria-labelledby={
              view === 'overview'
                ? undefined
                : view === 'details'
                  ? `${tabId}-details`
                  : view === 'ai'
                    ? `${tabId}-ai`
                    : `${tabId}-diagram`
            }
            className={`min-h-0 flex-1 ${
              view === 'diagram' ? 'overflow-hidden' : 'overflow-auto'
            }`}
          >
            {view === 'overview' && aiSettings ? (
              <AiPanel
                model={model}
                aiSettings={aiSettings}
                dark={dark}
                title="API Overview"
                features={['explain-api', 'suggest-flows']}
                onOpenSettings={() => setSettingsOpen(true)}
                onSaveAiSettings={onSaveAiSettings}
                getEndpointContext={getEndpointContext}
              />
            ) : view === 'ai' && aiSettings ? (
              <AiPanel
                model={model}
                aiSettings={aiSettings}
                endpoint={selectedEndpoint}
                dark={dark}
                features={['explain-endpoint']}
                onOpenSettings={() => setSettingsOpen(true)}
                onSaveAiSettings={onSaveAiSettings}
                getEndpointContext={getEndpointContext}
              />
            ) : view === 'overview' ? null : view === 'details' ? (
              <EndpointDetails
                model={model}
                endpoint={rows.length === 0 ? undefined : selectedEndpoint}
              />
            ) : (
              <Suspense
                fallback={
                  <div className="flex h-full items-center justify-center text-sm text-slate-500 dark:text-slate-400">
                    Loading diagram…
                  </div>
                }
              >
                <DiagramView
                  model={model}
                  dark={dark}
                  layoutDiagram={layoutDiagram}
                  onOpenEndpoint={openEndpointFromDiagram}
                />
              </Suspense>
            )}
          </div>
        </main>
      </div>

      {aiSettings && onSaveAiSettings && onClearAiKey ? (
        <AiSettingsDialog
          open={settingsOpen}
          settings={aiSettings}
          onClose={() => setSettingsOpen(false)}
          onSave={(next) => {
            onSaveAiSettings(next)
            setSettingsOpen(false)
          }}
          onClearKey={onClearAiKey}
        />
      ) : null}
    </div>
  )
}
