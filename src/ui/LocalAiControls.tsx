import { useEffect, useState, useSyncExternalStore } from 'react'
import {
  localAiService,
  REQUIRED_STORAGE_BUFFERS_PER_SHADER_STAGE,
  type LocalAiSnapshot,
  type LocalAiSupport,
} from '../ai/localAiService.ts'
import { LOCAL_MODEL_ID } from '../ai/models.ts'
import { localAi as en } from '../locales/en.ts'

const subscribe = (listener: () => void) => localAiService.subscribe(listener)
const getSnapshot = (): LocalAiSnapshot => localAiService.getState()

const primaryButtonClass =
  'inline-flex items-center justify-center rounded-lg bg-slate-900 px-3 py-2 text-sm font-medium text-white hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white'

const secondaryButtonClass =
  'inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'

type LocalAiControlsProps = {
  onSwitchToByok?: () => void
}

/**
 * Opt-in card + progress for the free local (WebLLM) model.
 * Downloading only ever starts from the explicit Activate button.
 */
export function LocalAiControls({ onSwitchToByok }: LocalAiControlsProps) {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot)
  const { state, progress, error } = snapshot
  const cached = localAiService.hasCachedModel()
  const [support, setSupport] = useState<LocalAiSupport | null>(null)

  // Strict WebGPU limits check on mount (opening settings / selecting the
  // Free tab) — before any download is offered.
  useEffect(() => {
    if (localAiService.isReady) return

    let cancelled = false
    void localAiService.checkSupport().then((result) => {
      if (!cancelled) setSupport(result)
    })
    return () => {
      cancelled = true
    }
  }, [])

  const isSupported = support?.supported === true || state === 'ready'

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-800/50">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-sm font-semibold text-slate-900 dark:text-slate-50">
            {en.cardTitle}{' '}
            <span className="font-normal text-slate-500 dark:text-slate-400">
              {en.cardSubtitle}
            </span>
          </p>
          <p className="mt-0.5 font-mono text-[0.6875rem] text-slate-400 dark:text-slate-500">
            {LOCAL_MODEL_ID}
          </p>
        </div>

        {state === 'ready' ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-medium text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300">
            <span
              aria-hidden="true"
              className="h-2 w-2 rounded-full bg-emerald-500"
            />
            {en.readyStatus}
          </span>
        ) : null}
      </div>

      {state === 'idle' && isSupported ? (
        <>
          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            {cached ? (
              <>
                {en.cachedDescriptionPrefix}{' '}
                <span className="font-medium">{en.cachedActivate}</span>{' '}
                {en.cachedDescriptionSuffix}
              </>
            ) : (
              <>
                <em>{en.downloadNote}</em> {en.nothingSent}
              </>
            )}
          </p>
          <div>
            <button
              type="button"
              disabled={!isSupported}
              onClick={() => void localAiService.initialize()}
              className={primaryButtonClass}
            >
              {cached ? en.activateLocalAi : en.activateAndDownload}
            </button>
          </div>
        </>
      ) : null}

      {state === 'checking' || (state === 'idle' && !isSupported) ? (
        <p
          role="status"
          className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300"
        >
          <span
            aria-hidden="true"
            className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-slate-300 border-t-sky-600 dark:border-slate-600 dark:border-t-sky-400"
          />
          {en.checkingSupport}
        </p>
      ) : null}

      {state === 'downloading' ? (
        <div>
          <div className="flex items-baseline justify-between gap-3">
            <p className="text-xs font-medium text-slate-700 dark:text-slate-200">
              {en.downloading}
            </p>
            <p className="font-mono text-xs text-slate-500 dark:text-slate-400">
              {en.percent(progress?.percentage ?? 0)}
            </p>
          </div>
          <div
            role="progressbar"
            aria-label={en.downloadProgressAriaLabel}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progress?.percentage ?? 0}
            className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700"
          >
            <div
              className="h-full rounded-full bg-sky-600 transition-[width] duration-300 ease-out dark:bg-sky-400"
              style={{ width: `${progress?.percentage ?? 0}%` }}
            />
          </div>
          <p className="mt-1.5 min-h-4 text-[0.6875rem] text-slate-500 dark:text-slate-400">
            {progress?.text ?? en.preparing} {en.keepTabOpen}
          </p>
        </div>
      ) : null}

      {state === 'ready' ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-xs text-slate-600 dark:text-slate-300">
            {en.readyDescription}
          </p>
          <button
            type="button"
            onClick={() => void localAiService.unloadModel()}
            className={secondaryButtonClass}
          >
            {en.unloadFromRam}
          </button>
        </div>
      ) : null}

      {state === 'error' ? (
        <div className="flex flex-col gap-2">
          <p
            role="alert"
            className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200"
          >
            {error ?? en.errorFallback}
          </p>
          <div>
            <button
              type="button"
              onClick={() => void localAiService.initialize()}
              className={secondaryButtonClass}
            >
              {en.tryAgain}
            </button>
          </div>
        </div>
      ) : null}

      {state === 'unsupported' ? (
        <div
          role="alert"
          className="flex flex-col gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200"
        >
          {support &&
          !support.supported &&
          support.reason === 'insufficient_limits' ? (
            <>
              <p className="text-sm font-semibold">
                {en.insufficientLimitsTitle}
              </p>
              <p>
                {en.insufficientLimitsPrefix(
                  support.currentLimit,
                  REQUIRED_STORAGE_BUFFERS_PER_SHADER_STAGE,
                )}
                {support.isFirefox ? (
                  <>
                    {en.firefoxLimitationBefore}
                    <strong>{en.firefoxName}</strong>
                    {en.firefoxLimitationAfter}
                  </>
                ) : (
                  en.otherLimitation
                )}
              </p>
              <p>
                <strong>{en.howToUseFreeLead}</strong> {en.howToUseFreeSwitchTo}{' '}
                <strong>{en.recommendedBrowsers}</strong>{' '}
                {en.howToUseFreeAfterBrowsers} <strong>{en.byokLabel}</strong>{' '}
                {en.howToUseFreeSuffix}
              </p>
            </>
          ) : (
            <>
              <p className="text-sm font-semibold">
                {en.webgpuUnavailableTitle}
              </p>
              <p>
                {support && !support.supported
                  ? en.webgpuUnavailableMessage
                  : (error ?? en.webgpuUnavailableMessage)}
              </p>
            </>
          )}
          {onSwitchToByok ? (
            <div>
              <button
                type="button"
                onClick={onSwitchToByok}
                className={secondaryButtonClass}
              >
                {en.switchToByok}
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
