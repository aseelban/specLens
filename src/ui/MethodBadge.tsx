import type { HttpMethod } from '../core/model.ts'
import { methodBadgeClass } from './methodStyles.ts'

type MethodBadgeProps = {
  method: HttpMethod
  className?: string
}

/** Small, colour-coded HTTP method badge used across the explorer and diagrams. */
export function MethodBadge({ method, className = '' }: MethodBadgeProps) {
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-md px-2 py-0.5 font-mono text-[0.6875rem] font-bold uppercase tracking-wide ${methodBadgeClass[method]} ${className}`}
    >
      {method}
    </span>
  )
}
