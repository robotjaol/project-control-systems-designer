import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  XCircle,
} from 'lucide-react';
import type { ModelDocument, SimulationResult } from '../../types/control';
import type {
  DocumentedFrame,
  RealtimeControls,
  RealtimePlantSpec,
  RealtimeState,
} from '../../engine/realtime';
import { cn, formatNum } from '../../lib/utils';
import { TimeSeriesPlot } from '../plots/EngineeringCharts';
import { LiveConsolePanel } from './LiveConsolePanel';
import { EASE_APPLE, MetricsSkeleton, PlotSkeleton } from '../ui/MotionPrimitives';
import { SegmentedControl } from '../ui/primitives';

export type ConsoleTab = 'scope' | 'metrics' | 'diagnostics' | 'live';

export function BottomConsole({
  model,
  result,
  open,
  isSimulating = false,
  onToggleOpen,
  requestedTab,
  onClearRequestedTab,
  liveRunning,
  onToggleLiveRun,
  onResetLive,
  liveSpec,
  liveState,
  liveControls,
  onUpdateLiveControls,
  onInjectDisturbance,
  documentedFrames,
  onCaptureFrame,
  onUpdateFrameNote,
  onDeleteFrame,
  onClearFrames,
}: {
  model: ModelDocument;
  result: SimulationResult | null;
  open: boolean;
  isSimulating?: boolean;
  onToggleOpen: () => void;
  requestedTab?: ConsoleTab | null;
  onClearRequestedTab?: () => void;
  liveRunning: boolean;
  onToggleLiveRun: () => void;
  onResetLive: () => void;
  liveSpec: RealtimePlantSpec;
  liveState: RealtimeState;
  liveControls: RealtimeControls;
  onUpdateLiveControls: (patch: Partial<RealtimeControls>) => void;
  onInjectDisturbance: (magnitude: number, durationSec: number, label: string) => void;
  documentedFrames: DocumentedFrame[];
  onCaptureFrame: (label?: string, note?: string) => void;
  onUpdateFrameNote: (id: string, note: string) => void;
  onDeleteFrame: (id: string) => void;
  onClearFrames: () => void;
}) {
  const [tab, setTab] = useState<ConsoleTab>('scope');
  const [showControl, setShowControl] = useState(false);

  useEffect(() => {
    if (requestedTab) {
      setTab(requestedTab);
      onClearRequestedTab?.();
    }
  }, [requestedTab, onClearRequestedTab]);

  const errorCount = result?.issues.filter((i) => i.severity === 'error').length ?? 0;
  const warnCount = result?.issues.filter((i) => i.severity === 'warning').length ?? 0;

  const series = [];
  if (result?.success) {
    if (result.primaryRefId && result.traces[result.primaryRefId]) {
      series.push({
        id: 'ref',
        label: result.traces[result.primaryRefId].label || 'Reference',
        color: '#64748b',
        values: result.traces[result.primaryRefId].values,
        dashed: true,
        strokeWidth: 1.5,
      });
    }
    if (result.primaryOutId && result.traces[result.primaryOutId]) {
      series.push({
        id: 'out',
        label: result.traces[result.primaryOutId].label || 'Output',
        color: 'var(--accent)',
        values: result.traces[result.primaryOutId].values,
        strokeWidth: 2,
      });
    }
    if (showControl && result.primaryCtrlId && result.traces[result.primaryCtrlId]) {
      series.push({
        id: 'ctrl',
        label: `${result.traces[result.primaryCtrlId].label} (u)`,
        color: '#0d9488',
        values: result.traces[result.primaryCtrlId].values,
        strokeWidth: 1.5,
      });
    }
  }

  return (
    <div
      className={cn(
        'flex shrink-0 flex-col border-t border-[var(--border-hairline)] bg-[var(--bg-surface)] transition-all duration-250 ease-[cubic-bezier(0.16,1,0.3,1)]',
        open ? (tab === 'live' ? 'h-[304px]' : 'h-[268px]') : 'h-[36px]'
      )}
    >
      {/* Tray header */}
      <div className="flex h-[36px] shrink-0 items-center justify-between gap-3 border-b border-[var(--border-hairline)] px-3">
        <div className="flex items-center gap-3 min-w-0">
          <SegmentedControl
            size="xs"
            value={tab}
            onChange={(t) => {
              setTab(t);
              if (!open) onToggleOpen();
            }}
            options={[
              { value: 'scope', label: 'Scope' },
              {
                value: 'live',
                label: liveRunning ? 'Live ●' : documentedFrames.length > 0 ? `Live (${documentedFrames.length})` : 'Live',
              },
              { value: 'metrics', label: 'Metrics' },
              {
                value: 'diagnostics',
                label: errorCount > 0 ? `Diagnostics (${errorCount})` : warnCount > 0 ? `Diagnostics (${warnCount})` : 'Diagnostics',
              },
            ]}
          />

          {result?.success && result.metrics && !isSimulating && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.25 }}
              className="hidden lg:flex items-center gap-2.5 text-[11px] font-mono tabular-nums text-[var(--text-secondary)] truncate"
            >
              <span>OS {formatNum(result.metrics.overshootPct, 1)}%</span>
              <span aria-hidden="true" className="text-[var(--border-strong)]">·</span>
              <span>Ts₂% {result.metrics.settlingTime2Pct !== null ? `${formatNum(result.metrics.settlingTime2Pct, 2)}s` : '—'}</span>
              <span aria-hidden="true" className="text-[var(--border-strong)]">·</span>
              <span>Tr {result.metrics.riseTime !== null ? `${formatNum(result.metrics.riseTime, 2)}s` : '—'}</span>
              <span aria-hidden="true" className="text-[var(--border-strong)]">·</span>
              <span>e_ss {formatNum(result.metrics.steadyStateError, 3)}</span>
            </motion.div>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {tab === 'scope' && open && result?.primaryCtrlId && (
            <button
              type="button"
              onClick={() => setShowControl((v) => !v)}
              className={cn(
                'rounded-md px-2 py-0.5 text-[11px] font-medium cursor-pointer transition-all duration-150 active:scale-95',
                showControl
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
              )}
            >
              {showControl ? 'Hide u(t)' : 'Overlay u(t)'}
            </button>
          )}
          {result && (
            <span className="hidden sm:inline font-mono text-[10.5px] tabular-nums text-[var(--text-muted)]">
              {isSimulating
                ? 'Solving…'
                : `${result.solverUsed.toUpperCase()} · dt ${result.dtUsed}s · ${result.executionTimeMs} ms`}
            </span>
          )}
          <button
            type="button"
            aria-label={open ? 'Collapse simulation console' : 'Expand simulation console'}
            onClick={onToggleOpen}
            className="flex h-6 w-6 items-center justify-center rounded text-[var(--text-secondary)] transition-all duration-150 hover:bg-[var(--bg-subtle)] active:scale-90 cursor-pointer"
          >
            {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {/* Tray body */}
      {open && (
        <div className="flex-1 overflow-y-auto px-3 py-2">
          {tab === 'scope' && (
            isSimulating ? (
              <div className="h-full">
                <PlotSkeleton height={198} />
              </div>
            ) : (
              <motion.div
                key="scope-ready"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2, ease: EASE_APPLE }}
                className="h-full"
              >
                  {result?.success && series.length > 0 ? (
                    <TimeSeriesPlot
                      time={result.time}
                      series={series}
                      yLabel={model.outputUnit || 'Amplitude'}
                      height={190}
                      allowExport
                      exportName={`${model.name.toLowerCase().replace(/\s+/g, '_')}_response`}
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center text-xs text-[var(--text-muted)]">
                      {result && !result.success
                        ? 'Simulation halted due to model validation errors. Open Diagnostics for details.'
                        : 'Click Run to execute the numerical simulation and inspect time-domain responses.'}
                    </div>
                  )}
                </motion.div>
              )
            )}

            {tab === 'metrics' && (
              isSimulating ? (
                <div key="metrics-sk">
                  <MetricsSkeleton count={12} />
                </div>
              ) : (
                <motion.div
                  key="metrics"
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.18, ease: EASE_APPLE }}
                >
                  {result?.metrics ? (
                  <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-x-6 gap-y-3 py-2 px-1">
                    {[
                      ['Overshoot', `${formatNum(result.metrics.overshootPct, 2)} %`],
                      ['Rise Time (10–90%)', result.metrics.riseTime !== null ? `${formatNum(result.metrics.riseTime, 3)} s` : '—'],
                      ['Settling Time (2%)', result.metrics.settlingTime2Pct !== null ? `${formatNum(result.metrics.settlingTime2Pct, 3)} s` : '—'],
                      ['Settling Time (5%)', result.metrics.settlingTime5Pct !== null ? `${formatNum(result.metrics.settlingTime5Pct, 3)} s` : '—'],
                      ['Peak Time', result.metrics.peakTime !== null ? `${formatNum(result.metrics.peakTime, 3)} s` : '—'],
                      ['Peak Value', `${formatNum(result.metrics.peakValue, 3)} ${model.outputUnit || ''}`],
                      ['Final Value', `${formatNum(result.metrics.finalValue, 3)} ${model.outputUnit || ''}`],
                      ['Steady-State Error', `${formatNum(result.metrics.steadyStateError, 4)} ${model.outputUnit || ''}`],
                      ['IAE', formatNum(result.metrics.iae, 3)],
                      ['ISE', formatNum(result.metrics.ise, 3)],
                      ['ITAE', formatNum(result.metrics.itae, 3)],
                      ['Control Effort ∫u²dt', formatNum(result.metrics.controlEffort, 2)],
                    ].map(([label, val]) => (
                      <div
                        key={label}
                        className="group border-b border-[var(--border-hairline)] pb-2 transition-colors duration-150 hover:border-[var(--accent)]/50"
                      >
                        <div className="text-[11px] text-[var(--text-muted)] transition-colors group-hover:text-[var(--text-secondary)]">
                          {label}
                        </div>
                        <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                          {val}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="flex h-full items-center justify-center text-xs text-[var(--text-muted)]">
                    No metrics computed yet. Run a simulation with a reference source and plant output.
                  </div>
                )}
              </motion.div>
              )
            )}

            {tab === 'diagnostics' && (
              <motion.div
                key="diagnostics"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2, ease: EASE_APPLE }}
                className="space-y-1.5 py-1"
              >
                {result && result.issues.length === 0 && (
                  <div className="flex items-center gap-2 rounded-lg bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-secondary)]">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>
                      Model validated cleanly. {result.stepsComputed} steps executed via{' '}
                      {result.solverUsed.toUpperCase()} in {result.executionTimeMs} ms. Checksum:{' '}
                      <span className="font-mono text-[var(--text-primary)]">{result.determinismHash}</span>
                    </span>
                  </div>
                )}
                {result?.issues.map((iss) => (
                  <div
                    key={iss.id}
                    className="hover-card-fx flex items-start gap-2.5 rounded-lg border border-[var(--border-hairline)] px-3 py-2 text-xs"
                  >
                    {iss.severity === 'error' ? (
                      <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600 dark:text-rose-400" />
                    ) : (
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                    )}
                    <div className="min-w-0">
                      <div className="font-medium text-[var(--text-primary)]">{iss.message}</div>
                      {iss.suggestion && (
                        <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">{iss.suggestion}</div>
                      )}
                    </div>
                  </div>
                ))}
              </motion.div>
            )}

            {tab === 'live' && (
              <motion.div
                key="live-panel"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.18, ease: EASE_APPLE }}
                className="h-full"
              >
                <LiveConsolePanel
                  isRunning={liveRunning}
                  onToggleRun={onToggleLiveRun}
                  onReset={onResetLive}
                  spec={liveSpec}
                  state={liveState}
                  controls={liveControls}
                  onUpdateControls={onUpdateLiveControls}
                  onInjectDisturbance={onInjectDisturbance}
                  frames={documentedFrames}
                  onCaptureFrame={onCaptureFrame}
                  onUpdateFrameNote={onUpdateFrameNote}
                  onDeleteFrame={onDeleteFrame}
                  onClearFrames={onClearFrames}
                />
              </motion.div>
            )}
        </div>
      )}
    </div>
  );
}
