/**
 * Strict-JSON validation and Mermaid rendering for the "Suggest user flows"
 * feature. The model is asked to return JSON; we validate it with zod before
 * rendering anything.
 */

import { z } from 'zod'

export const flowStepSchema = z.object({
  title: z.string().min(1),
  endpoint: z.string().min(1),
  description: z.string().optional(),
})

export const userFlowSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  steps: z.array(flowStepSchema).min(1),
})

export const flowsResponseSchema = z.object({
  flows: z.array(userFlowSchema).min(1),
})

export type FlowStep = z.infer<typeof flowStepSchema>
export type UserFlow = z.infer<typeof userFlowSchema>
export type FlowsResponse = z.infer<typeof flowsResponseSchema>

export class FlowsValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'FlowsValidationError'
  }
}

/** Pull a JSON object out of a model response that may include code fences. */
function extractJson(text: string): string {
  const trimmed = text.trim()
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed)
  const candidate = fenced ? fenced[1]! : trimmed
  const start = candidate.indexOf('{')
  const end = candidate.lastIndexOf('}')
  if (start === -1 || end === -1 || end <= start) return candidate
  return candidate.slice(start, end + 1)
}

/** Parse and validate the model's flows JSON. Throws on invalid output. */
export function parseFlowsResponse(text: string): FlowsResponse {
  let json: unknown
  try {
    json = JSON.parse(extractJson(text))
  } catch {
    throw new FlowsValidationError(
      'The model did not return valid JSON. Try again.',
    )
  }

  const result = flowsResponseSchema.safeParse(json)
  if (!result.success) {
    throw new FlowsValidationError(
      'The model returned an unexpected flow format. Try again.',
    )
  }

  return result.data
}

function escapeText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '#quot;')
    .replace(/\r?\n/g, ' ')
}

export type MermaidKind = 'flowchart' | 'sequence'

/** Render validated flows as a Mermaid diagram. */
export function flowsToMermaid(
  response: FlowsResponse,
  kind: MermaidKind = 'flowchart',
): string {
  if (kind === 'sequence') {
    const lines = [
      'sequenceDiagram',
      '  autonumber',
      '  actor User',
      '  participant API',
    ]

    response.flows.forEach((flow, flowIndex) => {
      if (flowIndex > 0)
        lines.push('  Note over User,API: ' + escapeText(flow.name))
      for (const step of flow.steps) {
        lines.push(
          `  User->>API: ${escapeText(`${step.title} — ${step.endpoint}`)}`,
        )
      }
    })

    return lines.join('\n')
  }

  const lines = ['flowchart TD']

  response.flows.forEach((flow, flowIndex) => {
    const flowId = `flow${flowIndex}`
    lines.push(`  subgraph ${flowId}["${escapeText(flow.name)}"]`)
    lines.push('    direction TB')

    flow.steps.forEach((step, stepIndex) => {
      const nodeId = `${flowId}s${stepIndex}`
      const label = `${escapeText(`${stepIndex + 1}. ${step.title}`)}<br/>${escapeText(step.endpoint)}`
      lines.push(`    ${nodeId}["${label}"]`)
      if (stepIndex > 0) {
        lines.push(`    ${flowId}s${stepIndex - 1} --> ${nodeId}`)
      }
    })

    lines.push('  end')
  })

  return lines.join('\n')
}
