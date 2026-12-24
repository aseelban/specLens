import { useId, useMemo, useRef, useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import type { NodeMouseHandler } from '@xyflow/react'
import {
  buildDiagramGraph,
  type DiagramGraphOptions,
  type DiagramGraphResult,
  type DiagramMode,
} from '../../core/diagram.ts'
import {
  getConnectedNodeIds,
  schemaNames,
  schemaNodeHeight,
  searchGraphNodes,
  type EndpointNodeData,
  type SchemaNodeData,
  type TagNodeData,
} from '../../core/graph.ts'
import type { ApiModel, HttpMethod } from '../../core/model.ts'
import { HTTP_METHODS, methodAccent } from '../methodStyles.ts'
import { modelCacheKey } from '../modelKey.ts'
import { usePersistedState } from '../usePersistedState.ts'
import { diagram as en } from '../../locales/en.ts'
import { ExportMenu } from './ExportMenu.tsx'
import { GraphCanvas } from './GraphCanvas.tsx'

type DiagramViewProps = {
  model: ApiModel
  dark: boolean
  onOpenEndpoint: (endpointId: string) => void
  /** Worker-backed layout. Falls back to the pure function when omitted. */
  layoutDiagram?: (options: DiagramGraphOptions) => Promise<DiagramGraphResult>
}

const FOCUS_DEPTHS = [1, 2, 3, 4] as const

const EMPTY_GRAPH: DiagramGraphResult = {
  nodes: [],
  edges: [],
  truncated: false,
}

const controlClass =
  'rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 shadow-sm outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-200 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:focus:border-sky-400 dark:focus:ring-sky-500/30'

const primaryButtonClass =
  'inline-flex items-center justify-center rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white'

const secondaryButtonClass =
  'inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'

function useTagOptions(model: ApiModel): string[] {
  return useMemo(() => {
    const names = new Set(model.tags.map((tag) => tag.name))
    for (const endpoint of model.endpoints) {
      for (const tag of endpoint.tags) names.add(tag)
    }
    return [...names].sort((a, b) => a.localeCompare(b))
  }, [model])
}

function Legend({ mode }: { mode: DiagramMode }) {
  if (mode === 'endpoints') {
    return (
      <div className="pointer-events-none absolute left-3 top-3 z-10 max-w-[16rem] rounded-lg border border-slate-200 bg-white/90 px-3 py-2 text-[0.6875rem] text-slate-600 shadow-sm backdrop-blur dark:border-slate-700 dark:bg-slate-900/90 dark:text-slate-300">
        <p className="mb-1 font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
          {en.legend.methodHeading}
        </p>
        <div className="flex flex-wrap gap-x-2.5 gap-y-1">
          {HTTP_METHODS.map((method) => (
            <span key={method} className="inline-flex items-center gap-1">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: methodAccent[method] }}
              />
              {method}
            </span>
          ))}
        </div>
      </div>
    )
  }

  return (
    <div className="pointer-events-none absolute left-3 top-3 z-10 rounded-lg border border-slate-200 bg-white/90 px-3 py-2 text-[0.6875rem] text-slate-600 shadow-sm backdrop-blur dark:border-slate-700 dark:bg-slate-900/90 dark:text-slate-300">
      <p className="mb-1 font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
        {en.legend.referenceHeading}
      </p>
      <div className="flex flex-col gap-1">
        <span className="inline-flex items-center gap-2">
          <span className="inline-block w-6 border-t-2 border-slate-400" />
          {en.legend.required}
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="inline-block w-6 border-t-2 border-dashed border-slate-400" />
          {en.legend.array}
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="inline-block w-6 border-t-2 border-dotted border-slate-400" />
          {en.legend.optional}
        </span>
      </div>
    </div>
  )
}

type SelectedNodePanelProps = {
  data: SchemaNodeData | EndpointNodeData | TagNodeData
  focusSchema: string | null
  focusDepth: number
  onFocus: (schemaName: string) => void
  onExitFocus: () => void
  onDepthChange: (depth: number) => void
  onOpenEndpoint: (endpointId: string) => void
  onClear: () => void
}

function SelectedNodePanel({
  data,
  focusSchema,
  focusDepth,
  onFocus,
  onExitFocus,
  onDepthChange,
  onOpenEndpoint,
  onClear,
}: SelectedNodePanelProps) {
  const title = data.kind === 'endpoint' ? data.path : data.name
  const description = data.kind === 'endpoint' ? data.summary : data.description

  return (
    <aside
      aria-label={en.panel.ariaLabel}
      className="absolute right-3 top-12 z-10 w-64 rounded-xl border border-slate-200 bg-white/95 p-3 shadow-lg backdrop-blur dark:border-slate-700 dark:bg-slate-900/95"
    >
      <div className="flex items-start justify-between gap-2">
        <p className="text-[0.625rem] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
          {data.kind === 'schema'
            ? en.panel.kindSchema
            : data.kind === 'tag'
              ? en.panel.kindTag
              : en.panel.kindEndpoint}
        </p>
        <button
          type="button"
          onClick={onClear}
          aria-label={en.panel.clearSelection}
          className="-mt-1 inline-flex h-6 w-6 items-center justify-center rounded text-slate-500 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sky-600 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
        >
          {en.panel.clearSymbol}
        </button>
      </div>

      <p className="mt-1 break-all font-mono text-sm font-semibold text-slate-900 dark:text-slate-50">
        {title}
      </p>

      {description ? (
        <p className="mt-1 max-h-24 overflow-auto text-xs leading-relaxed text-slate-500 dark:text-slate-400">
          {description}
        </p>
      ) : null}

      {data.kind === 'schema' ? (
        <div className="mt-3 flex flex-col gap-2">
          <button
            type="button"
            onClick={() => onFocus(data.name)}
            className={primaryButtonClass}
          >
            {focusSchema === data.name
              ? en.panel.refitFocus
              : en.panel.focusOnSchema}
          </button>
          {focusSchema === data.name ? (
            <button
              type="button"
              onClick={onExitFocus}
              className={secondaryButtonClass}
            >
              {en.panel.exitFocus}
            </button>
          ) : null}
          <label className="flex items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
            {en.panel.depth}
            <select
              value={focusDepth}
              onChange={(event) => onDepthChange(Number(event.target.value))}
              className={controlClass}
            >
              {FOCUS_DEPTHS.map((depth) => (
                <option key={depth} value={depth}>
                  {depth}
                </option>
              ))}
            </select>
          </label>
          <p className="text-[0.6875rem] text-slate-500 dark:text-slate-400">
            {en.panel.depthHelp}
          </p>
        </div>
      ) : null}

      {data.kind === 'tag' ? (
        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
          {en.panel.tagSummary(data.endpointCount)}
        </p>
      ) : null}

      {data.kind === 'endpoint' ? (
        <button
          type="button"
          onClick={() => onOpenEndpoint(data.endpointId)}
          className={`${primaryButtonClass} mt-3 w-full`}
        >
          {en.panel.openEndpointDetails}
        </button>
      ) : null}
    </aside>
  )
}

/** Schema relationship graph and endpoint map with a shared toolbar. */
export default function DiagramView({
  model,
  dark,
  layoutDiagram,
  onOpenEndpoint,
}: DiagramViewProps) {
  const [query, setQuery] = useState('')
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null)
  const [retryToken, setRetryToken] = useState(0)
  const searchId = useId()
  const canvasRef = useRef<HTMLDivElement>(null)

  const cacheKey = useMemo(() => modelCacheKey(model), [model])

  // Filters live in the persisted query cache (scoped to this spec), so they
  // survive switching to Details and back — and a reload.
  const [mode, setMode] = usePersistedState<DiagramMode>(
    ['ui', 'diagram', cacheKey, 'mode'],
    'schemas',
  )
  const [tag, setTag] = usePersistedState<string>(
    ['ui', 'diagram', cacheKey, 'tag'],
    'all',
  )
  const [focusSchema, setFocusSchema] = usePersistedState<string | null>(
    ['ui', 'diagram', cacheKey, 'focus'],
    null,
  )
  const [focusDepth, setFocusDepth] = usePersistedState<number>(
    ['ui', 'diagram', cacheKey, 'depth'],
    1,
  )
  const [expandedSchemaIds, setExpandedSchemaIds] = usePersistedState<string[]>(
    ['ui', 'diagram', cacheKey, 'expanded-schemas'],
    [],
  )
  const expandedSchemaSet = useMemo(
    () => new Set(expandedSchemaIds),
    [expandedSchemaIds],
  )

  function toggleSchemaExpanded(nodeId: string) {
    setExpandedSchemaIds((previous) =>
      previous.includes(nodeId)
        ? previous.filter((id) => id !== nodeId)
        : [...previous, nodeId],
    )
  }

  const tagOptions = useTagOptions(model)
  const availableSchemas = useMemo(() => schemaNames(model), [model])

  const graphOptions = useMemo<DiagramGraphOptions>(
    () => ({
      mode,
      tag: tag === 'all' ? undefined : tag,
      focus:
        mode === 'schemas' && focusSchema
          ? { schema: focusSchema, depth: focusDepth }
          : undefined,
    }),
    [mode, tag, focusSchema, focusDepth],
  )

  // Tests and non-worker callers use the same pure builder synchronously.
  const syncGraph = useMemo(
    () => (layoutDiagram ? null : buildDiagramGraph(model, graphOptions)),
    [layoutDiagram, model, graphOptions],
  )

  // Layouts are cached (and persisted) per spec + filters, so revisiting a
  // view is instant and survives reloads. After a reload the worker has no
  // cached model, so fall back to the same pure builder locally.
  const layoutQuery = useQuery<DiagramGraphResult>({
    queryKey: [
      // v2: schema nodes now carry hiddenProperties for expansion.
      'diagram-graph-v2',
      cacheKey,
      graphOptions.mode,
      graphOptions.tag ?? '',
      graphOptions.focus?.schema ?? '',
      graphOptions.focus?.depth ?? 0,
      retryToken,
    ],
    queryFn: async () => {
      if (!layoutDiagram) return buildDiagramGraph(model, graphOptions)
      try {
        return await layoutDiagram(graphOptions)
      } catch {
        return buildDiagramGraph(model, graphOptions)
      }
    },
    enabled: Boolean(layoutDiagram),
    staleTime: Infinity,
    gcTime: Infinity,
    retry: false,
    placeholderData: keepPreviousData,
  })

  const graph = syncGraph ?? layoutQuery.data ?? EMPTY_GRAPH
  const layouting =
    layoutDiagram !== undefined &&
    (layoutQuery.isPending || layoutQuery.isFetching)
  const layoutError = layoutQuery.isError
    ? layoutQuery.error instanceof Error
      ? layoutQuery.error.message
      : en.errors.layoutFallback
    : null

  // Same rules as the sidebar search: filtering starts at 3+ characters.
  const searchActive = query.trim().length >= 3

  const matches = useMemo(
    () => searchGraphNodes(graph.nodes, query),
    [graph.nodes, query],
  )

  const selectedNode = graph.nodes.find((node) => node.id === selectedNodeId)

  const highlighted = useMemo(() => {
    // An active search is strict: only matches stay lit — including an
    // empty result set (everything dims), never a fallback to all nodes.
    if (searchActive) return matches

    // Focus mode: only the selected node and its direct neighbors stay lit.
    const connected = selectedNode
      ? getConnectedNodeIds(graph.nodes, graph.edges, selectedNode.id, 1)
      : new Set<string>()

    return connected.size > 0 ? connected : null
  }, [graph.nodes, graph.edges, selectedNode, matches, searchActive])

  const displayNodes = useMemo(
    () =>
      graph.nodes.map((node) => {
        const dim = highlighted ? !highlighted.has(node.id) : false

        // Expanded schema cards reveal every field and grow taller; the
        // surrounding layout positions stay as computed for collapsed cards.
        if (node.type === 'schema') {
          const data = node.data as SchemaNodeData
          const expanded = expandedSchemaSet.has(node.id)
          const totalProperties =
            data.properties.length +
            (data.hiddenProperties?.length ?? data.moreCount ?? 0)

          return {
            ...node,
            selected: node.id === selectedNodeId,
            height: expanded ? schemaNodeHeight(totalProperties) : node.height,
            data: {
              ...data,
              expanded,
              onToggleExpand: () => toggleSchemaExpanded(node.id),
            },
            style: {
              ...node.style,
              opacity: dim ? 0.35 : 1,
              transition: 'opacity 200ms ease',
            },
          }
        }

        return {
          ...node,
          selected: node.id === selectedNodeId,
          style: {
            ...node.style,
            opacity: dim ? 0.35 : 1,
            transition: 'opacity 200ms ease',
          },
        }
      }),
    // toggleSchemaExpanded reads the latest persisted ids via the setter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [graph.nodes, highlighted, selectedNodeId, expandedSchemaSet],
  )

  const displayEdges = useMemo(() => {
    // Strict focus isolation: while a node is focused (and no search is
    // active), only its direct edges render; all others are hidden.
    const focusedId = searchActive ? null : selectedNodeId

    return graph.edges.map((edge) => {
      const method = edge.data?.kind === 'uses' ? edge.data.method : undefined
      const isDirectlyConnected =
        focusedId !== null &&
        (edge.source === focusedId || edge.target === focusedId)

      let opacity: number
      if (focusedId !== null) {
        opacity = isDirectlyConnected ? 1 : 0
      } else if (searchActive) {
        const dim =
          highlighted !== null &&
          !(highlighted.has(edge.source) && highlighted.has(edge.target))
        opacity = dim ? 0.08 : 1
      } else {
        // Default overview: every edge present but subtle.
        opacity = 0.25
      }

      const pointerEvents: 'none' | 'auto' = opacity === 0 ? 'none' : 'auto'

      return {
        ...edge,
        style: {
          ...(method ? { stroke: methodAccent[method], strokeWidth: 1.5 } : {}),
          ...edge.style,
          ...(isDirectlyConnected ? { strokeWidth: 2.5 } : {}),
          opacity,
          pointerEvents,
        },
        labelStyle: {
          fill: dark ? '#cbd5e1' : '#475569',
          fontSize: 10,
          opacity,
        },
        labelBgStyle: {
          fill: dark ? '#0f172a' : '#ffffff',
          fillOpacity: 0.88 * opacity,
        },
      }
    })
  }, [graph.edges, highlighted, dark, searchActive, selectedNodeId])

  const fitViewSignature = `${mode}:${tag}:${focusSchema ?? ''}:${focusDepth}:${graph.nodes.length}`

  // Click focuses a node (only its direct relations stay lit); clicking
  // the same node again toggles the focus off and restores the overview.
  // It never navigates away from the diagram — leaving for the endpoint
  // page is an explicit action (the panel's "Open endpoint details"
  // button, or a double-click below). Pane clicks also clear the focus.
  const onNodeClick: NodeMouseHandler = (_event, node) => {
    setSelectedNodeId((previous) => (previous === node.id ? null : node.id))
  }

  const onNodeDoubleClick: NodeMouseHandler = (_event, node) => {
    if (node.type === 'endpoint') {
      const data = node.data as EndpointNodeData
      onOpenEndpoint(data.endpointId)
      return
    }

    if (node.type === 'schema') {
      const data = node.data as SchemaNodeData
      setSelectedNodeId(node.id)
      setMode('schemas')
      setTag('all')
      setFocusSchema(data.name)
    }
  }

  function focusOnSchema(schemaName: string) {
    setMode('schemas')
    setTag('all')
    setFocusSchema(schemaName)
    setSelectedNodeId(`schema:${schemaName}`)
  }

  function resetFilters() {
    setTag('all')
    setFocusSchema(null)
    setSelectedNodeId(null)
    setQuery('')
  }

  const selectedData = selectedNode?.data

  const selectedLabel = selectedData
    ? selectedData.kind === 'endpoint'
      ? en.selection.endpointLabel(
          selectedData.method.toUpperCase(),
          selectedData.path,
        )
      : selectedData.kind === 'tag'
        ? en.selection.tagLabel(selectedData.name)
        : en.selection.schemaLabel(selectedData.name)
    : ''

  return (
    <div className="flex h-full min-h-0 flex-col bg-slate-50 dark:bg-slate-950">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-slate-200 bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-900">
        <div
          role="tablist"
          aria-label={en.tabs.ariaLabel}
          className="flex gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'schemas'}
            onClick={() => {
              setMode('schemas')
              setSelectedNodeId(null)
            }}
            className={`rounded-md px-2.5 py-1 text-xs font-medium ${
              mode === 'schemas'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-50'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
            }`}
          >
            {en.tabs.schemaGraph}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'endpoints'}
            onClick={() => {
              setMode('endpoints')
              setFocusSchema(null)
              setSelectedNodeId(null)
            }}
            className={`rounded-md px-2.5 py-1 text-xs font-medium ${
              mode === 'endpoints'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-50'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
            }`}
          >
            {en.tabs.endpointMap}
          </button>
        </div>

        <div className="min-w-0">
          <label htmlFor={searchId} className="sr-only">
            {en.toolbar.searchLabel}
          </label>
          <input
            id={searchId}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={en.toolbar.searchPlaceholder}
            className={`${controlClass} w-44`}
          />
        </div>

        <label className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
          {en.toolbar.tag}
          <select
            value={tag}
            onChange={(event) => {
              setTag(event.target.value)
              setSelectedNodeId(null)
            }}
            className={controlClass}
          >
            <option value="all">{en.toolbar.allTags}</option>
            {tagOptions.map((tagName) => (
              <option key={tagName} value={tagName}>
                {tagName}
              </option>
            ))}
          </select>
        </label>

        {mode === 'schemas' ? (
          <label className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
            {en.toolbar.focus}
            <select
              value={focusSchema ?? ''}
              onChange={(event) => {
                setFocusSchema(event.target.value || null)
                setSelectedNodeId(null)
              }}
              className={`${controlClass} max-w-40`}
            >
              <option value="">{en.toolbar.noFocus}</option>
              {availableSchemas.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        {focusSchema ? (
          <label className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
            {en.toolbar.depth}
            <select
              value={focusDepth}
              onChange={(event) => setFocusDepth(Number(event.target.value))}
              className={controlClass}
            >
              {FOCUS_DEPTHS.map((depth) => (
                <option key={depth} value={depth}>
                  {depth}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        <div className="ml-auto flex items-center gap-2">
          <p className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
            {layouting ? (
              <>
                <span
                  aria-hidden="true"
                  className="h-3 w-3 animate-spin rounded-full border border-slate-400 border-t-sky-600 dark:border-slate-500 dark:border-t-sky-400"
                />
                {en.status.layingOut}
              </>
            ) : searchActive ? (
              en.status.matchCount(matches.size)
            ) : (
              en.status.nodeCount(graph.nodes.length)
            )}
          </p>
          {!layouting && graph.nodes.length > 0 ? (
            <ExportMenu
              nodes={displayNodes}
              apiTitle={model.info.title}
              apiVersion={model.info.version}
              view={mode === 'schemas' ? 'schema-graph' : 'endpoint-map'}
              containerRef={canvasRef}
            />
          ) : null}
        </div>
      </div>

      {query.trim().length > 0 && query.trim().length < 3 ? (
        <p className="shrink-0 px-3 pb-1.5 text-[0.6875rem] text-slate-500 dark:text-slate-400">
          {en.toolbar.minSearchHint}
        </p>
      ) : null}

      {graph.truncated ? (
        <div
          role="status"
          className="flex shrink-0 flex-wrap items-center gap-2 border-b border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200"
        >
          <span className="min-w-0 flex-1">{graph.warning}</span>
          <button
            type="button"
            onClick={resetFilters}
            className={secondaryButtonClass}
          >
            {en.banner.clearFilters}
          </button>
        </div>
      ) : null}

      {layoutError ? (
        <div
          role="alert"
          className="flex shrink-0 flex-wrap items-center gap-2 border-b border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-900 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200"
        >
          <span className="min-w-0 flex-1">{layoutError}</span>
          <button
            type="button"
            onClick={() => setRetryToken((value) => value + 1)}
            className={secondaryButtonClass}
          >
            {en.banner.retryLayout}
          </button>
        </div>
      ) : null}

      {searchActive && matches.size === 0 ? (
        <div
          role="status"
          className="shrink-0 border-b border-slate-200 bg-white px-3 py-2 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400"
        >
          {en.status.noMatches(query.trim())}
        </div>
      ) : null}

      {focusSchema ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900 dark:border-sky-500/30 dark:bg-sky-500/10 dark:text-sky-200">
          <span>
            {en.focusBanner.prefix}
            <code className="font-mono font-semibold">{focusSchema}</code>
            {en.focusBanner.upToDepth(focusDepth)}
          </span>
          <button
            type="button"
            onClick={() => setFocusSchema(null)}
            className={secondaryButtonClass}
          >
            {en.focusBanner.exitFocus}
          </button>
        </div>
      ) : null}

      <div ref={canvasRef} className="relative min-h-0 flex-1">
        {graph.nodes.length === 0 ? (
          <div className="flex h-full items-center justify-center p-6 text-center">
            {layouting ? (
              <div className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
                <span
                  aria-hidden="true"
                  className="h-4 w-4 animate-spin rounded-full border-2 border-slate-300 border-t-sky-600 dark:border-slate-700 dark:border-t-sky-400"
                />
                <p role="status">{en.status.layingOutDiagram}</p>
              </div>
            ) : (
              <div>
                <p className="text-sm font-medium text-slate-800 dark:text-slate-100">
                  {en.empty.title}
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {en.empty.description}
                </p>
              </div>
            )}
          </div>
        ) : (
          <GraphCanvas
            nodes={displayNodes}
            edges={displayEdges}
            dark={dark}
            fitViewSignature={fitViewSignature}
            onNodeClick={onNodeClick}
            onNodeDoubleClick={onNodeDoubleClick}
            onPaneClick={() => setSelectedNodeId(null)}
          />
        )}

        {layouting && graph.nodes.length > 0 ? (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-white/60 backdrop-blur-sm dark:bg-slate-950/60">
            <div
              role="status"
              className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 shadow-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <span
                aria-hidden="true"
                className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-slate-300 border-t-sky-600 dark:border-slate-600 dark:border-t-sky-400"
              />
              {en.status.layingOutDiagram}
            </div>
          </div>
        ) : null}

        <Legend mode={mode} />

        {selectedNodeId ? (
          <div className="absolute right-3 top-3 z-20 flex max-w-[min(20rem,calc(100%-1.5rem))] items-center gap-2 rounded-full border border-sky-300 bg-white/95 py-1 pl-3 pr-1 text-xs shadow-md backdrop-blur dark:border-sky-500/40 dark:bg-slate-900/95">
            <span className="min-w-0 truncate font-medium text-slate-700 dark:text-slate-200">
              {en.selection.focusingPrefix}
              <code className="font-mono">{selectedLabel}</code>
            </span>
            <button
              type="button"
              onClick={() => setSelectedNodeId(null)}
              aria-label={en.selection.clearFocusAria}
              className="inline-flex shrink-0 items-center gap-1 rounded-full bg-sky-500 px-2 py-0.5 text-[0.625rem] font-semibold text-slate-950 hover:bg-sky-400 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sky-400"
            >
              {en.selection.clear}
            </button>
          </div>
        ) : null}

        {selectedData ? (
          <SelectedNodePanel
            data={selectedData}
            focusSchema={focusSchema}
            focusDepth={focusDepth}
            onFocus={focusOnSchema}
            onExitFocus={() => setFocusSchema(null)}
            onDepthChange={setFocusDepth}
            onOpenEndpoint={onOpenEndpoint}
            onClear={() => setSelectedNodeId(null)}
          />
        ) : null}
      </div>
    </div>
  )
}

/** Re-exported for tests and potential callers that want the method names. */
export type { HttpMethod }
