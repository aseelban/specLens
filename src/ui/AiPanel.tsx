import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  runApiAnalysis,
  type AnalysisStep,
} from '../ai/features/chunkedAnalysis.ts'
import { chunkBudgetTokens } from '../ai/features/chunkPlan.ts'
import { buildExplainApiMessages } from '../ai/features/explainApi.ts'
import { buildExplainEndpointMessages } from '../ai/features/explainEndpoint.ts'
import {
  buildSuggestFlowsMessages,
  FlowsValidationError,
  filterFlowsByEndpoints,
  flowsToMermaid,
  parseFlowsResponse,
  type FlowsResponse,
  type MermaidKind,
} from '../ai/features/suggestFlows.ts'
import { estimateMessagesTokens } from '../ai/features/tokens.ts'
import { localAiService } from '../ai/localAiService.ts'
import { formatUsdPer1M, getModelInfo, LOCAL_MODEL_ID } from '../ai/models.ts'
import { buildEndpointExplainerMessages } from '../ai/prompts/endpointExplainerPrompt.ts'
import {
  createAiProvider,
  getProviderOption,
  type AiMessage,
} from '../ai/providers.ts'
import type { AiSettings } from '../ai/settings.ts'
import type { ApiEndpoint, ApiModel } from '../core/model.ts'
import { ExportMenu } from './diagram/ExportMenu.tsx'
import { LocalAiControls } from './LocalAiControls.tsx'
import { MarkdownRenderer } from './MarkdownRenderer.tsx'
import { MermaidDiagram } from './MermaidDiagram.tsx'
import { NeuralLatticeLoader } from './NeuralLatticeLoader.tsx'
import { modelCacheKey } from './modelKey.ts'
import { hashString, usePersistedState } from './usePersistedState.ts'
import { aiPanel as en } from '../locales/en.ts'

type CachedAiResult = {
  output: string
  flows?: FlowsResponse
}

type AiPanelProps = {
  /** The normalized active document produced by the spec parser/worker. */
  parsedSpec: ApiModel
  aiSettings: AiSettings
  endpoint?: ApiEndpoint
  dark?: boolean
  title?: string
  /** Which features this panel offers. Defaults to all of them. */
  features?: FeatureId[]
  onOpenSettings: () => void
  onSaveAiSettings?: (settings: AiSettings) => void
  getEndpointContext?: (path: string, method: string) => Promise<string>
  /** Called when the endpoint dropdown changes in the assistant view. */
  onSelectEndpoint?: (endpointId: string) => void
}

type FeatureId = 'explain-api' | 'explain-endpoint' | 'suggest-flows'

const ALL_FEATURES: FeatureId[] = [
  'explain-api',
  'explain-endpoint',
  'suggest-flows',
]
type Phase = 'idle' | 'confirm' | 'streaming' | 'done' | 'error'

const LOADER_EXIT_MS = 260

const FEATURES: Array<{ id: FeatureId; label: string; hint: string }> = [
  {
    id: 'explain-api',
    label: en.featureExplainApiLabel,
    hint: en.featureExplainApiHint,
  },
  {
    id: 'explain-endpoint',
    label: en.featureExplainEndpointLabel,
    hint: en.featureExplainEndpointHint,
  },
  {
    id: 'suggest-flows',
    label: en.featureSuggestFlowsLabel,
    hint: en.featureSuggestFlowsHint,
  },
]

const primaryButtonClass =
  'inline-flex items-center justify-center rounded-lg bg-slate-900 px-3 py-2 text-sm font-medium text-white hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white'

const secondaryButtonClass =
  'inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'

const selectClass =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-200 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:focus:border-sky-400 dark:focus:ring-sky-500/30'

// A stored feature that this panel doesn't offer falls back to its first one.
function resolveFeature(
  stored: FeatureId,
  visible: Array<{ id: FeatureId }>,
): FeatureId {
  return visible.some((item) => item.id === stored)
    ? stored
    : (visible[0]?.id ?? stored)
}

// Keyed by provider, model and exact messages. The API key is never part of it.
function chunkCacheKey(settings: AiSettings, messages: AiMessage[]) {
  return [
    'ai-chunk',
    settings.providerId,
    settings.model,
    hashString(JSON.stringify(messages)),
  ] as const
}

const STEP_STATUS_CLASS = {
  done: 'text-emerald-600 dark:text-emerald-400',
  running: 'text-sky-600 dark:text-sky-400',
  error: 'text-rose-600 dark:text-rose-400',
  pending: 'text-slate-400 dark:text-slate-500',
} as const

const STEP_STATUS_ICON = {
  done: '✓',
  running: '●',
  error: '!',
  pending: '○',
} as const

/** Tag recorded on a flow merged from a chunked analysis, if any. */
function flowTag(flow: FlowsResponse['flows'][number]): string | null {
  if (flow.tag) return flow.tag
  const match = /^Tag: (.+)$/.exec(flow.description ?? '')
  return match ? match[1]! : null
}

/** Latest complete flow name detected in the hidden stream buffer. */
function latestFlowName(buffer: string): string | null {
  const matches = [...buffer.matchAll(/"name"\s*:\s*"((?:[^"\\]|\\.)*)"/g)]
  const raw = matches.at(-1)?.[1]
  if (!raw) return null
  try {
    const decoded: unknown = JSON.parse(`"${raw}"`)
    if (typeof decoded !== 'string') return null
    const name = decoded.trim()
    return name || null
  } catch {
    return null
  }
}

function AnalysisProgress({ steps }: { steps: AnalysisStep[] }) {
  return (
    <ol
      aria-label={en.analysisProgressAriaLabel}
      className="flex flex-col gap-1.5 rounded-lg border border-slate-200 bg-white p-3 text-xs dark:border-slate-700 dark:bg-slate-900"
    >
      {steps.map((step, index) => (
        <li key={step.id} className="flex items-start gap-2">
          <span
            aria-hidden="true"
            className={`w-3 shrink-0 text-center font-bold ${STEP_STATUS_CLASS[step.status]}`}
          >
            {STEP_STATUS_ICON[step.status]}
          </span>
          <span className="min-w-0 text-slate-700 dark:text-slate-200">
            {index + 1}. {step.label}
            {step.total > 1 ? ` (${step.done}/${step.total})` : ''}
            {step.status === 'error' && step.error ? (
              <span className="text-rose-700 dark:text-rose-300">
                {' '}
                — {step.error}
              </span>
            ) : null}
          </span>
        </li>
      ))}
    </ol>
  )
}

export function AiPanel({
  parsedSpec,
  aiSettings,
  endpoint,
  dark,
  title = en.defaultTitle,
  features = ALL_FEATURES,
  onOpenSettings,
  onSaveAiSettings,
  getEndpointContext,
  onSelectEndpoint,
}: AiPanelProps) {
  const model = parsedSpec
  const queryClient = useQueryClient()
  const cacheKey = useMemo(() => modelCacheKey(model), [model])

  // Feature + endpoint choice persist (per spec) across tab switches/reloads.
  const [storedFeature, setFeature] = usePersistedState<FeatureId>(
    ['ui', 'ai', cacheKey, 'feature'],
    'explain-api',
  )
  const visibleFeatures = useMemo(
    () => FEATURES.filter((item) => features.includes(item.id)),
    [features],
  )
  const feature = useMemo(
    () => resolveFeature(storedFeature, visibleFeatures),
    [storedFeature, visibleFeatures],
  )
  const [endpointId, setEndpointId] = usePersistedState<string>(
    ['ui', 'ai', cacheKey, 'endpoint'],
    () => endpoint?.id ?? model.endpoints[0]?.id ?? '',
  )

  const [phase, setPhase] = useState<Phase>('idle')
  const [streamBuffer, setStreamBuffer] = useState('')
  const [loaderLeaving, setLoaderLeaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [flows, setFlows] = useState<FlowsResponse | null>(null)
  const [steps, setSteps] = useState<AnalysisStep[]>([])
  const stepsRef = useRef<AnalysisStep[]>([])
  const [mermaidKind, setMermaidKind] = useState<MermaidKind>('flowchart')
  const [flowTagFilter, setFlowTagFilter] = useState('all')
  const [dismissedKey, setDismissedKey] = useState<string | null>(null)
  const [localContextMessages, setLocalContextMessages] = useState<
    AiMessage[] | null
  >(null)
  const [lastByokProvider, setLastByokProvider] = useState<
    AiSettings['providerId']
  >(aiSettings.providerId === 'local' ? 'anthropic' : aiSettings.providerId)

  const abortRef = useRef<AbortController | null>(null)
  const loaderTimerRef = useRef<number | null>(null)
  const diagramRef = useRef<HTMLDivElement>(null)

  const usesLatticeLoader =
    feature === 'explain-api' || feature === 'suggest-flows'
  const liveFlowName = useMemo(
    () => (feature === 'suggest-flows' ? latestFlowName(streamBuffer) : null),
    [feature, streamBuffer],
  )
  const stopLoaderExit = useCallback(() => {
    if (loaderTimerRef.current !== null) {
      window.clearTimeout(loaderTimerRef.current)
      loaderTimerRef.current = null
    }
    setLoaderLeaving(false)
  }, [])
  useEffect(
    () => () => {
      if (loaderTimerRef.current !== null) {
        window.clearTimeout(loaderTimerRef.current)
      }
      // Abort any in-flight request when the panel unmounts (for example when
      // the selected endpoint changes while the assistant is open).
      abortRef.current?.abort()
      abortRef.current = null
    },
    [],
  )

  const providerOption = getProviderOption(aiSettings.providerId)
  const providerName = providerOption?.name ?? en.providerFallbackName
  const isLocal = aiSettings.providerId === 'local'
  const configured = isLocal
    ? true
    : Boolean(
        providerOption &&
        aiSettings.model.trim() &&
        (!providerOption.requiresKey || aiSettings.apiKey.trim()) &&
        (!providerOption.needsBaseUrl || aiSettings.baseUrl.trim()),
      )

  function switchToLocal() {
    if (!onSaveAiSettings || isLocal) return
    setLastByokProvider(aiSettings.providerId)
    reset()
    onSaveAiSettings({
      ...aiSettings,
      providerId: 'local',
      model: LOCAL_MODEL_ID,
    })
  }

  function switchToByok() {
    if (!onSaveAiSettings || !isLocal) return
    reset()
    onSaveAiSettings({
      ...aiSettings,
      providerId: lastByokProvider,
      model:
        getProviderOption(lastByokProvider)?.defaultModel ?? aiSettings.model,
    })
  }

  // When the host supplies the current endpoint (the Explorer AI tab), it is
  // the source of truth so selecting an endpoint elsewhere updates the panel.
  const selectedEndpoint =
    endpoint ??
    model.endpoints.find((item) => item.id === endpointId) ??
    model.endpoints[0]
  // The exact messages that would be sent right now. Completed answers are
  // cached under a hash of these (+ provider/model), never under the API key.
  const currentMessages = useMemo<AiMessage[] | null>(() => {
    if (feature === 'explain-api') return buildExplainApiMessages(parsedSpec)
    if (feature === 'explain-endpoint') {
      return selectedEndpoint
        ? buildExplainEndpointMessages(parsedSpec, selectedEndpoint)
        : null
    }
    return buildSuggestFlowsMessages(parsedSpec)
  }, [feature, parsedSpec, selectedEndpoint])

  // Local endpoint explanations use the worker-extracted raw-spec context
  // when available; everything else uses the ApiModel summary above.
  const effectiveMessages = localContextMessages ?? currentMessages

  const promptHash = useMemo(
    () => hashString(JSON.stringify(effectiveMessages ?? feature)),
    [effectiveMessages, feature],
  )
  const resultKey = useMemo(
    () => [
      'ai-result',
      promptHash,
      aiSettings.providerId,
      aiSettings.model,
      aiSettings.providerId === 'custom' ? aiSettings.baseUrl : '',
    ],
    [promptHash, aiSettings.providerId, aiSettings.model, aiSettings.baseUrl],
  )
  const resultKeyJson = JSON.stringify(resultKey)

  const { data: cachedResult } = useQuery<CachedAiResult | null>({
    queryKey: resultKey,
    queryFn: async () => null,
    enabled: false,
    staleTime: Infinity,
    gcTime: Infinity,
    retry: false,
  })

  const estimate = useMemo(
    () => (effectiveMessages ? estimateMessagesTokens(effectiveMessages) : 0),
    [effectiveMessages],
  )

  const cachedFlows = cachedResult?.flows
    ? filterFlowsByEndpoints(cachedResult.flows, model.endpoints)
    : null
  const showCached = Boolean(
    phase === 'idle' &&
    cachedResult &&
    dismissedKey !== resultKeyJson &&
    (feature !== 'suggest-flows' || cachedFlows !== null),
  )
  const displayPhase: Phase = showCached ? 'done' : phase
  const displayOutput =
    phase === 'done' || phase === 'streaming'
      ? streamBuffer
      : showCached
        ? (cachedResult?.output ?? '')
        : streamBuffer
  const displayFlows = flows ?? (showCached ? cachedFlows : null)

  const selectedModelInfo = getModelInfo(
    aiSettings.providerId,
    aiSettings.model,
  )
  const estimatedInputCost =
    selectedModelInfo?.inputUsdPer1M !== undefined
      ? (estimate / 1_000_000) * selectedModelInfo.inputUsdPer1M
      : null

  function reset() {
    stopLoaderExit()
    abortRef.current?.abort()
    abortRef.current = null
    setPhase('idle')
    setStreamBuffer('')
    setError(null)
    setFlows(null)
    setLocalContextMessages(null)
    setDismissedKey(resultKeyJson)
  }

  const clearAiResponseCache = useCallback(() => {
    queryClient.removeQueries({
      predicate: (query) => {
        const root = query.queryKey[0]
        return root === 'ai-chunk' || root === 'ai-result'
      },
    })
  }, [queryClient])

  const previousParsedSpec = useRef(parsedSpec)
  useEffect(() => {
    if (previousParsedSpec.current === parsedSpec) return
    previousParsedSpec.current = parsedSpec

    stopLoaderExit()
    abortRef.current?.abort()
    abortRef.current = null
    setPhase('idle')
    setStreamBuffer('')
    setError(null)
    setFlows(null)
    setSteps([])
    setLocalContextMessages(null)
    setDismissedKey(resultKeyJson)
    clearAiResponseCache()
  }, [clearAiResponseCache, parsedSpec, resultKeyJson, stopLoaderExit])

  function chooseFeature(next: FeatureId) {
    reset()
    setFeature(next)
  }

  async function prepare() {
    stopLoaderExit()
    setError(null)
    setFlows(null)
    setStreamBuffer('')
    setDismissedKey(null)
    setLocalContextMessages(null)

    if (feature === 'explain-endpoint' && !selectedEndpoint) {
      setError(en.chooseEndpointError)
      return
    }
    if (!currentMessages) {
      setError(en.chooseEndpointError)
      return
    }

    if (isLocal) {
      if (!localAiService.isReady) {
        setError(en.activateLocalAiError)
        return
      }

      // Prefer the worker-extracted raw-spec context for small local models.
      if (
        feature === 'explain-endpoint' &&
        selectedEndpoint &&
        getEndpointContext
      ) {
        try {
          const contextJson = await getEndpointContext(
            selectedEndpoint.path,
            selectedEndpoint.method,
          )
          if (contextJson && contextJson !== '{}') {
            setLocalContextMessages(buildEndpointExplainerMessages(contextJson))
          }
        } catch {
          // Fall back to the ApiModel summary messages below.
          setLocalContextMessages(null)
        }
      }
    }

    setPhase('confirm')
  }

  async function send() {
    if (!effectiveMessages || !configured) return
    const messagesToSend = effectiveMessages

    let provider
    try {
      provider = createAiProvider({
        providerId: aiSettings.providerId,
        apiKey: aiSettings.apiKey,
        model: aiSettings.model,
        baseUrl: aiSettings.baseUrl,
      })
    } catch (cause) {
      setPhase('error')
      setError(cause instanceof Error ? cause.message : en.invalidSettingsError)
      return
    }

    const controller = new AbortController()
    abortRef.current = controller
    stopLoaderExit()
    setPhase('streaming')
    setStreamBuffer('')
    setError(null)
    setFlows(null)
    setSteps([])

    let text = ''
    let parsedFlows: FlowsResponse | undefined
    try {
      const maxAttempts = isLocal && feature === 'suggest-flows' ? 4 : 1

      for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
        if (attempt > 0) clearAiResponseCache()
        text = ''
        parsedFlows = undefined
        setStreamBuffer('')
        setFlows(null)
        setSteps([])

        try {
          if (feature === 'explain-api' || feature === 'suggest-flows') {
            const contextWindow = getModelInfo(
              aiSettings.providerId,
              aiSettings.model,
            )?.contextWindowTokens
            text = await runApiAnalysis({
              model,
              target: feature,
              budgetTokens: chunkBudgetTokens(contextWindow, isLocal),
              complete: (messages, options) =>
                provider.complete(messages, options),
              cache: {
                get: (messages) =>
                  queryClient.getQueryData<string>(
                    chunkCacheKey(aiSettings, messages),
                  ),
                set: (messages, value) =>
                  queryClient.setQueryData(
                    chunkCacheKey(aiSettings, messages),
                    value,
                  ),
              },
              signal: controller.signal,
              onSteps: (next) => {
                stepsRef.current = next
                setSteps(next)
              },
              onText: setStreamBuffer,
            })
          } else {
            for await (const chunk of provider.complete(messagesToSend, {
              signal: controller.signal,
              maxTokens: 2048,
            })) {
              text += chunk
              setStreamBuffer(text)
            }
          }

          if (feature === 'suggest-flows') {
            const validatedFlows = parseFlowsResponse(text)
            const filteredFlows = filterFlowsByEndpoints(
              validatedFlows,
              model.endpoints,
            )
            if (!filteredFlows) {
              throw new FlowsValidationError(
                'The model did not use any available endpoints. Try again.',
              )
            }
            parsedFlows = filteredFlows
            setFlows(parsedFlows)
          }

          // A chunked run can finish with some sections failed. Keep what
          // succeeded instead of discarding it as an error.
          if (stepsRef.current.some((step) => step.status === 'error')) {
            setError(en.partialResults)
          }
        } catch (cause) {
          if (
            !(cause instanceof FlowsValidationError) ||
            attempt === maxAttempts - 1
          ) {
            if (cause instanceof FlowsValidationError && isLocal) {
              clearAiResponseCache()
            }
            throw cause
          }
        }
      }

      // Cache the completed answer so tab switches and reloads restore it
      // without spending another request.
      queryClient.setQueryData<CachedAiResult>(resultKey, {
        output: text,
        ...(parsedFlows ? { flows: parsedFlows } : {}),
      })
      if (usesLatticeLoader) {
        setLoaderLeaving(true)
        loaderTimerRef.current = window.setTimeout(() => {
          loaderTimerRef.current = null
          setLoaderLeaving(false)
        }, LOADER_EXIT_MS)
      }
      setPhase('done')
    } catch (cause) {
      stopLoaderExit()
      if (controller.signal.aborted) {
        setPhase('idle')
        setError(en.requestCancelledError)
      } else {
        setPhase('error')
        setError(cause instanceof Error ? cause.message : en.requestFailedError)
      }
    } finally {
      abortRef.current = null
    }
  }

  function cancel() {
    abortRef.current?.abort()
  }

  const flowTags = useMemo(() => {
    const tags = new Set<string>()
    for (const flow of displayFlows?.flows ?? []) {
      const tag = flowTag(flow)
      if (tag) tags.add(tag)
    }
    return [...tags]
  }, [displayFlows])

  const visibleFlows = useMemo<FlowsResponse | null>(() => {
    if (!displayFlows) return null
    if (flowTagFilter === 'all' || displayFlows.flows.length <= 3) {
      return displayFlows
    }
    const flows = displayFlows.flows.filter(
      (flow) => flowTag(flow) === flowTagFilter,
    )
    return flows.length > 0 ? { flows } : displayFlows
  }, [displayFlows, flowTagFilter])

  const mermaidCode = visibleFlows
    ? flowsToMermaid(visibleFlows, mermaidKind)
    : ''

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 px-4 py-6 md:px-8">
      <div>
        <h2 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-50">
          {title}
        </h2>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          {en.privacyNotice(providerName)}
        </p>
      </div>

      {!configured ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
          <p className="font-medium">{en.notConfiguredTitle}</p>
          <p className="mt-1 text-xs">{en.notConfiguredHint}</p>
          <button
            type="button"
            onClick={onOpenSettings}
            className={`${secondaryButtonClass} mt-3`}
          >
            {en.openAiSettings}
          </button>
        </div>
      ) : null}

      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
        {onSaveAiSettings ? (
          <div
            role="group"
            aria-label={en.providerModeAriaLabel}
            className="flex w-fit gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800"
          >
            <button
              type="button"
              aria-pressed={isLocal}
              onClick={switchToLocal}
              className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                isLocal
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-50'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              {en.freeLocalAiLabel}
            </button>
            <button
              type="button"
              aria-pressed={!isLocal}
              onClick={switchToByok}
              className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                !isLocal
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-50'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              {en.byokLabel}
            </button>
          </div>
        ) : null}

        {isLocal ? <LocalAiControls onSwitchToByok={switchToByok} /> : null}

        {visibleFeatures.length > 1 ? (
          <div
            role="group"
            aria-label={en.featureGroupAriaLabel}
            className="flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800"
          >
            {visibleFeatures.map((item) => {
              const selected = feature === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => chooseFeature(item.id)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                    selected
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-50'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              )
            })}
          </div>
        ) : null}

        <p className="text-xs text-slate-500 dark:text-slate-400">
          {FEATURES.find((item) => item.id === feature)?.hint}
        </p>

        {feature === 'explain-endpoint' ? (
          <label className="flex flex-col gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            {en.endpointLabel}
            <select
              value={selectedEndpoint?.id ?? endpointId}
              onChange={(event) => {
                const nextId = event.target.value
                reset()
                setEndpointId(nextId)
                onSelectEndpoint?.(nextId)
              }}
              className={`${selectClass} font-mono normal-case tracking-normal`}
            >
              {model.endpoints.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.method.toUpperCase()} {item.path}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        {displayPhase === 'idle' || displayPhase === 'error' ? (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void prepare()}
              disabled={!configured}
              className={primaryButtonClass}
            >
              {phase === 'error' ? en.tryAgain : en.generate}
            </button>
            {error ? (
              <p
                role="alert"
                className="text-xs text-rose-700 dark:text-rose-300"
              >
                {error}
              </p>
            ) : null}
          </div>
        ) : null}

        {phase === 'error' && steps.length > 1 ? (
          <AnalysisProgress steps={steps} />
        ) : null}

        {phase === 'confirm' ? (
          <div className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-3 text-xs text-sky-900 dark:border-sky-500/30 dark:bg-sky-500/10 dark:text-sky-200">
            <p className="font-semibold">
              {en.estimatedInput(estimate.toLocaleString())}
            </p>
            <p className="mt-1">
              {en.providerAndModel(providerName)}{' '}
              <code className="font-mono">{aiSettings.model}</code>
              {selectedModelInfo?.inputUsdPer1M !== undefined &&
              estimatedInputCost !== null ? (
                <>
                  {' '}
                  {en.confirmPricing(
                    formatUsdPer1M(selectedModelInfo.inputUsdPer1M),
                    estimatedInputCost < 0.01
                      ? estimatedInputCost.toFixed(4)
                      : estimatedInputCost.toFixed(2),
                  )}
                </>
              ) : null}
            </p>
            <p className="mt-1">{en.confirmPrivacyNotice(providerName)}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void send()}
                className={primaryButtonClass}
              >
                {en.sendToProvider}
              </button>
              <button
                type="button"
                onClick={reset}
                className={secondaryButtonClass}
              >
                {en.cancel}
              </button>
            </div>
          </div>
        ) : null}

        <div className="relative">
          {(phase === 'streaming' || loaderLeaving) && usesLatticeLoader ? (
            <div
              className={
                loaderLeaving
                  ? 'lattice-loader-leave pointer-events-none absolute inset-0 z-20'
                  : 'lattice-loader-enter flex flex-col gap-2'
              }
            >
              <NeuralLatticeLoader
                status={
                  feature === 'suggest-flows'
                    ? en.lattice.flowsStatus
                    : en.lattice.overviewStatus
                }
                subtitle={
                  liveFlowName
                    ? en.lattice.draftingWorkflow(liveFlowName)
                    : en.lattice.mappingSubtitle
                }
                onCancel={phase === 'streaming' ? cancel : undefined}
              />
              {steps.length > 1 ? <AnalysisProgress steps={steps} /> : null}
            </div>
          ) : null}

          {phase === 'streaming' && !usesLatticeLoader ? (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <p
                  role="status"
                  className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400"
                >
                  <span
                    aria-hidden="true"
                    className="h-3 w-3 animate-spin rounded-full border border-slate-400 border-t-sky-600 dark:border-slate-500 dark:border-t-sky-400"
                  />
                  {steps.length > 1 ? en.analyzingApi : en.streamingResponse}
                </p>
                <button
                  type="button"
                  onClick={cancel}
                  className={secondaryButtonClass}
                >
                  {en.cancel}
                </button>
              </div>
              {steps.length > 1 ? <AnalysisProgress steps={steps} /> : null}
              <div className="max-h-[28rem] overflow-auto rounded-lg border border-slate-800 bg-slate-950 p-4">
                {streamBuffer ? (
                  <MarkdownRenderer content={streamBuffer} />
                ) : (
                  <p className="text-sm text-slate-400">
                    {en.streamingPlaceholder}
                  </p>
                )}
              </div>
            </div>
          ) : null}

          {displayPhase === 'done' ? (
            <div className="result-fade-in flex flex-col gap-3">
              {error ? (
                <p
                  role="status"
                  className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200"
                >
                  {error}
                </p>
              ) : null}
              {feature === 'suggest-flows' && visibleFlows ? (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    {displayFlows &&
                    displayFlows.flows.length > 3 &&
                    flowTags.length > 0 ? (
                      <label className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
                        {en.filterFlowsByTag}
                        <select
                          value={flowTagFilter}
                          onChange={(event) =>
                            setFlowTagFilter(event.target.value)
                          }
                          className={`${selectClass} w-auto`}
                        >
                          <option value="all">{en.allTags}</option>
                          {flowTags.map((tag) => (
                            <option key={tag} value={tag}>
                              {tag}
                            </option>
                          ))}
                        </select>
                      </label>
                    ) : null}
                    <div
                      role="group"
                      aria-label={en.diagramTypeAriaLabel}
                      className="flex gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800"
                    >
                      {(['flowchart', 'sequence'] as const).map((kind) => (
                        <button
                          key={kind}
                          type="button"
                          aria-pressed={mermaidKind === kind}
                          onClick={() => setMermaidKind(kind)}
                          className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                            mermaidKind === kind
                              ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-50'
                              : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                          }`}
                        >
                          {kind === 'flowchart' ? en.flowchart : en.sequence}
                        </button>
                      ))}
                    </div>
                    <div className="ml-auto">
                      <ExportMenu
                        elementRef={diagramRef}
                        apiTitle={model.info.title}
                        apiVersion={model.info.version}
                        view="user-flows"
                      />
                    </div>
                  </div>

                  <MermaidDiagram
                    code={mermaidCode}
                    dark={dark}
                    containerRef={diagramRef}
                  />

                  <ol className="flex flex-col gap-2">
                    {visibleFlows.flows.map((flow) => (
                      <li
                        key={flow.name}
                        className="rounded-lg border border-slate-200 px-3 py-2 dark:border-slate-700"
                      >
                        <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                          {flow.name}
                        </p>
                        {flow.description ? (
                          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                            {flow.description}
                          </p>
                        ) : null}
                        <ol className="mt-1.5 flex flex-col gap-1">
                          {flow.steps.map((step, index) => (
                            <li
                              key={`${step.endpoint}-${index}`}
                              className="text-xs text-slate-600 dark:text-slate-300"
                            >
                              <span className="font-medium">{index + 1}.</span>{' '}
                              {step.title}{' '}
                              <code className="font-mono text-[0.6875rem] text-sky-700 dark:text-sky-300">
                                {step.endpoint}
                              </code>
                            </li>
                          ))}
                        </ol>
                      </li>
                    ))}
                  </ol>
                </>
              ) : (
                <div className="max-h-[32rem] overflow-auto rounded-lg border border-slate-800 bg-slate-950 p-4">
                  <MarkdownRenderer content={displayOutput} />
                </div>
              )}

              <div>
                <button
                  type="button"
                  onClick={reset}
                  className={secondaryButtonClass}
                >
                  {en.newRequest}
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  )
}
