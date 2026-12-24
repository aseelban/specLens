import { Handle, Position, type NodeProps } from '@xyflow/react'
import type { SchemaGraphNode } from '../../../core/graph.ts'
import { diagramNodes as en } from '../../../locales/en.ts'

const handleClass = '!h-2 !w-2 !border-0 !bg-slate-400 dark:!bg-slate-500'

/**
 * React Flow node showing a schema name, kind, and a short property preview.
 * When the schema has more fields than the preview shows, a "+N more" button
 * expands the card to reveal the rest (the node height grows with it).
 */
export function SchemaNode({ data, selected }: NodeProps<SchemaGraphNode>) {
  const expanded = data.expanded ?? false
  const visibleProperties = expanded
    ? [...data.properties, ...(data.hiddenProperties ?? [])]
    : data.properties

  return (
    <div
      className={`flex h-full w-full flex-col overflow-hidden rounded-xl border bg-white px-3 py-2 shadow-sm transition-colors dark:bg-slate-900 ${
        selected
          ? 'border-sky-400 ring-2 ring-sky-400'
          : 'border-slate-200 dark:border-slate-700'
      }`}
    >
      <Handle type="target" position={Position.Left} className={handleClass} />

      <div className="flex items-center gap-2">
        <span
          className="min-w-0 truncate font-mono text-sm font-semibold text-slate-900 dark:text-slate-50"
          title={data.name}
        >
          {data.name}
        </span>
        <span className="ml-auto shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[0.625rem] font-medium uppercase tracking-wide text-slate-500 dark:bg-slate-800 dark:text-slate-400">
          {data.schemaKind}
        </span>
      </div>

      {data.description ? (
        <p
          className="mt-0.5 truncate text-[0.6875rem] text-slate-500 dark:text-slate-400"
          title={data.description}
        >
          {data.description}
        </p>
      ) : null}

      {visibleProperties.length > 0 ? (
        <ul
          className={`mt-1.5 space-y-0.5 ${
            expanded ? 'nowheel min-h-0 flex-1 overflow-y-auto pr-1' : ''
          }`}
        >
          {visibleProperties.map((property) => (
            <li
              key={property.name}
              className="flex items-baseline gap-1.5 leading-4"
            >
              <span
                className="min-w-0 truncate font-mono text-[0.6875rem] text-slate-700 dark:text-slate-300"
                title={property.name}
              >
                {property.name}
              </span>
              {property.required ? (
                <span
                  className="text-[0.625rem] text-rose-500"
                  title={en.schema.required}
                >
                  *
                </span>
              ) : null}
              <span
                className="ml-auto min-w-0 truncate text-right font-mono text-[0.625rem] text-slate-400 dark:text-slate-500"
                title={property.type}
              >
                {property.type}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1 text-[0.6875rem] text-slate-400 dark:text-slate-500">
          {en.schema.noProperties}
        </p>
      )}

      {(data.hiddenProperties?.length ?? 0) > 0 ? (
        <button
          type="button"
          aria-expanded={expanded}
          title={expanded ? en.schema.showFewerFields : en.schema.showAllFields}
          onClick={(event) => {
            event.stopPropagation()
            data.onToggleExpand?.()
          }}
          onDoubleClick={(event) => event.stopPropagation()}
          className="nodrag nopan mt-1 w-fit shrink-0 rounded text-[0.625rem] font-medium text-slate-500 hover:text-sky-700 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sky-600 dark:text-slate-400 dark:hover:text-sky-300"
        >
          {expanded ? en.schema.showLess : en.schema.moreFields(data.moreCount)}
        </button>
      ) : null}

      <Handle type="source" position={Position.Right} className={handleClass} />
    </div>
  )
}
