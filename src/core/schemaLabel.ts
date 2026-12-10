import type { SchemaRef } from './model.ts'

/**
 * Human readable type for a schema node without expanding referenced schemas.
 * Kept in its own module so the explorer can use it without pulling the graph
 * layout dependencies into the initial bundle.
 */
export function schemaTypeLabel(node: SchemaRef): string {
  if (node.kind === 'array') {
    return `array<${node.items ? schemaTypeLabel(node.items) : 'unknown'}>`
  }
  if (node.schemaName) return node.schemaName
  if (node.kind === 'enum') {
    const preview = (node.enum ?? []).slice(0, 3).map((value) => String(value))
    const suffix = (node.enum?.length ?? 0) > preview.length ? ', …' : ''
    return `enum(${preview.join(' | ')}${suffix})`
  }
  if (node.kind === 'oneOf') return 'oneOf'
  if (node.kind === 'allOf') return 'allOf'
  if (node.kind === 'anyOf') return 'anyOf'
  if (node.kind === 'object') return 'object'
  return node.format
    ? `${node.type ?? 'string'}<${node.format}>`
    : (node.type ?? 'unknown')
}
