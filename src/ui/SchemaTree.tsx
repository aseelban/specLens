import { useId, useState } from 'react'
import type { ApiModel, SchemaRef } from '../core/model.ts'
import { schemaTypeLabel } from '../core/schemaLabel.ts'
import { schemaTree as en } from '../locales/en.ts'

type SchemaTreeProps = {
  model: ApiModel
  schemaName: string
  /** How many levels are expanded initially. Defaults to one. */
  defaultDepth?: number
  className?: string
}

type SchemaNodeViewProps = {
  model: ApiModel
  node: SchemaRef
  name: string
  depth: number
  ancestors: Set<string>
  defaultDepth: number
  required?: boolean
  isRoot?: boolean
}

type ResolvedContent = {
  content: SchemaRef
  cycle: boolean
  ancestors: Set<string>
}

/**
 * Follow named references (and array items) one logical level down so the tree
 * can show the properties of the referenced schema. Cycles stop with a marker.
 */
function resolveContent(
  model: ApiModel,
  source: SchemaRef,
  ancestors: Set<string>,
): ResolvedContent {
  let current = source
  let nextAncestors = ancestors

  // Follow named references and array items until we reach properties, an
  // enum, a composition, or a primitive. The guard keeps pathological inline
  // nesting from looping forever.
  for (let guard = 0; guard < 100; guard += 1) {
    if (current.schemaName) {
      const name = current.schemaName

      if (nextAncestors.has(name)) {
        return { content: current, cycle: true, ancestors: nextAncestors }
      }

      const schema = model.schemas[name]
      if (!schema) {
        return { content: current, cycle: false, ancestors: nextAncestors }
      }

      nextAncestors = new Set(nextAncestors).add(name)
      current = schema
      continue
    }

    if (current.kind === 'array' && current.items) {
      current = current.items
      continue
    }

    break
  }

  return { content: current, cycle: false, ancestors: nextAncestors }
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-90' : ''}`}
      fill="currentColor"
    >
      <path d="M7.2 4.4 12.8 10l-5.6 5.6-1.1-1.1L10.6 10 6.1 5.5l1.1-1.1Z" />
    </svg>
  )
}

function EnumValues({ values }: { values: NonNullable<SchemaRef['enum']> }) {
  const shown = values.slice(0, 24)
  const hidden = values.length - shown.length

  return (
    <div className="mt-1.5 flex flex-wrap gap-1">
      {shown.map((value, index) => (
        <code
          key={`${String(value)}-${index}`}
          className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[0.6875rem] text-slate-700 dark:bg-slate-800 dark:text-slate-300"
        >
          {JSON.stringify(value)}
        </code>
      ))}
      {hidden > 0 ? (
        <span className="px-1 text-xs text-slate-500 dark:text-slate-400">
          {en.moreValues(hidden)}
        </span>
      ) : null}
    </div>
  )
}

function SchemaNodeView({
  model,
  node,
  name,
  depth,
  ancestors,
  defaultDepth,
  required,
  isRoot = false,
}: SchemaNodeViewProps) {
  const bodyId = useId()
  const resolved = resolveContent(model, node, ancestors)
  const content = resolved.content
  const properties = content.properties ?? []
  const composition = [
    ...new Set([
      ...(content.oneOf ?? []),
      ...(content.allOf ?? []),
      ...(content.anyOf ?? []),
    ]),
  ]
  const enumValues = content.kind === 'enum' ? (content.enum ?? []) : []
  const hasChildren =
    !resolved.cycle && (properties.length > 0 || composition.length > 0)
  const [open, setOpen] = useState(depth < defaultDepth)
  const description = node.description ?? content.description
  const type = isRoot
    ? node.kind === 'array'
      ? schemaTypeLabel(node)
      : content.kind
    : schemaTypeLabel(node)
  const hideDuplicateType =
    !isRoot && node.schemaName !== undefined && node.schemaName === name

  return (
    <div
      role="treeitem"
      aria-expanded={hasChildren ? open : undefined}
      aria-level={depth + 1}
      className={depth === 0 ? '' : 'mt-1'}
    >
      <div className="flex items-start gap-1.5">
        {hasChildren ? (
          <button
            type="button"
            onClick={() => setOpen((value) => !value)}
            aria-expanded={open}
            aria-controls={bodyId}
            aria-label={open ? en.collapse(name) : en.expand(name)}
            className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-slate-500 hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sky-600 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <Chevron open={open} />
          </button>
        ) : (
          <span className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
        )}

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <code
              className={
                isRoot
                  ? 'font-mono text-sm font-semibold text-slate-900 dark:text-slate-100'
                  : 'font-mono text-sm text-slate-800 dark:text-slate-200'
              }
            >
              {name}
            </code>
            {!hideDuplicateType ? (
              <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                {type}
              </span>
            ) : null}
            {required !== undefined ? (
              <span
                className={`rounded px-1.5 py-0.5 text-[0.625rem] font-medium uppercase tracking-wide ${
                  required
                    ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300'
                    : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                }`}
              >
                {required ? en.required : en.optional}
              </span>
            ) : null}
            {resolved.cycle ? (
              <span
                className="rounded bg-violet-100 px-1.5 py-0.5 text-[0.625rem] font-medium uppercase tracking-wide text-violet-700 dark:bg-violet-500/15 dark:text-violet-300"
                title={en.circularTitle}
              >
                {en.circular}
              </span>
            ) : null}
            {content.kind === 'enum' && enumValues.length > 0 ? (
              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[0.625rem] font-medium uppercase tracking-wide text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                {en.enum}
              </span>
            ) : null}
          </div>

          {description ? (
            <p className="mt-0.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              {description}
            </p>
          ) : null}

          {enumValues.length > 0 ? <EnumValues values={enumValues} /> : null}
        </div>
      </div>

      {open && hasChildren ? (
        <div
          id={bodyId}
          role="group"
          className="ml-2.5 border-l border-slate-200 pl-3 dark:border-slate-700"
        >
          {properties.map((property) => (
            <SchemaNodeView
              key={property.name}
              model={model}
              node={property}
              name={property.name}
              required={property.required}
              depth={depth + 1}
              ancestors={resolved.ancestors}
              defaultDepth={defaultDepth}
            />
          ))}
          {composition.map((compositionName) => (
            <SchemaNodeView
              key={compositionName}
              model={model}
              node={{ kind: 'object', schemaName: compositionName }}
              name={compositionName}
              depth={depth + 1}
              ancestors={resolved.ancestors}
              defaultDepth={defaultDepth}
            />
          ))}
        </div>
      ) : null}
    </div>
  )
}

/** Collapsible schema tree that resolves named references from the model. */
export function SchemaTree({
  model,
  schemaName,
  defaultDepth = 1,
  className = '',
}: SchemaTreeProps) {
  const schema = model.schemas[schemaName]

  if (!schema) {
    return (
      <p className="rounded-md border border-dashed border-slate-300 px-3 py-2 text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">
        {en.missingSchema(schemaName)}
      </p>
    )
  }

  return (
    <div
      role="tree"
      aria-label={en.treeLabel(schemaName)}
      className={`rounded-lg border border-slate-200 bg-white px-3 py-2.5 dark:border-slate-700 dark:bg-slate-900/60 ${className}`}
    >
      <SchemaNodeView
        model={model}
        node={schema}
        name={schemaName}
        depth={0}
        ancestors={new Set([schemaName])}
        defaultDepth={defaultDepth}
        isRoot
      />
    </div>
  )
}
