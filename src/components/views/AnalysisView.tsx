import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, CheckCircle2, Info } from 'lucide-react';
import type {
  CompilationResult,
  ModelDocument,
  SimulationResult,
  SystemAnalysis,
} from '../../types/control';
import { formatComplex, formatPoly } from '../../engine/math';
import { formatNum } from '../../lib/utils';
import {
  BodePlot,
  NyquistPlot,
  PoleZeroPlot,
  TimeSeriesPlot,
} from '../plots/EngineeringCharts';
import {
  CardSkeleton,
  EASE_APPLE,
  MetricsSkeleton,
  PlotSkeleton,
  SpringCard,
} from '../ui/MotionPrimitives';
import { SegmentedControl } from '../ui/primitives';

export function AnalysisView({
  model,
  simResult,
  compilation,
  analysis,
  isLoading = false,
}: {
  model: ModelDocument;
  simResult: SimulationResult | null;
  compilation: CompilationResult;
  analysis: SystemAnalysis | null;
  isLoading?: boolean;
}) {
  const [freqTab, setFreqTab] = useState<'bode' | 'nyquist' | 'root_locus' | 'pole_zero'>('bode');
  const [domainView, setDomainView] = useState<'s' | 'z'>('s');
  const [entering, setEntering] = useState(true);

  useEffect(() => {
    const t = window.setTimeout(() => setEntering(false), 210);
    return () => window.clearTimeout(t);
  }, []);

  const showSkeleton = isLoading || entering;

  const impulseSeries = useMemo(() => {
    if (!simResult?.success || !simResult.primaryOutId || !simResult.traces[simResult.primaryOutId]) {
      return null;
    }
    const y = simResult.traces[simResult.primaryOutId].values;
    const t = simResult.time;
    if (y.length < 3) return null;
    // Numerical derivative of unit step response approximates impulse response
    const refVal =
      simResult.primaryRefId && simResult.traces[simResult.primaryRefId]
        ? simResult.traces[simResult.primaryRefId].values[simResult.traces[simResult.primaryRefId].values.length - 1]
        : 1;
    const scale = Math.abs(refVal) > 1e-6 ? 1 / refVal : 1;
    const dy: number[] = [0];
    for (let i = 1; i < y.length; i++) {
      const dt = Math.max(1e-5, t[i] - t[i - 1]);
      dy.push(((y[i] - y[i - 1]) / dt) * scale);
    }
    return { t, dy };
  }, [simResult]);

  if (!compilation.compilable || !analysis) {
    return (
      <div className="flex h-full items-center justify-center p-8">
        <div className="max-w-lg rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6">
          <div className="flex items-center gap-2 text-amber-600 dark:text-amber-400">
            <AlertCircle className="h-5 w-5" />
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Linear Frequency-Domain Analysis Unavailable
            </h2>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">
            {compilation.systemEquation}
          </p>
          {compilation.unsupportedBlocks.length > 0 && (
            <ul className="mt-3 space-y-1.5 border-t border-[var(--border-hairline)] pt-3 text-xs text-[var(--text-secondary)]">
              {compilation.unsupportedBlocks.map((u) => (
                <li key={u.blockId}>
                  <span className="font-semibold text-[var(--text-primary)]">{u.label}</span>: {u.reason}
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-[11px] text-[var(--text-muted)]">
            Time-domain numerical simulation remains available on the Canvas Scope.
          </p>
        </div>
      </div>
    );
  }

  const stabLabel =
    analysis.stability === 'asymptotically_stable'
      ? 'Asymptotically Stable'
      : analysis.stability === 'marginally_stable'
      ? 'Marginally Stable'
      : 'Unstable';

  const stabColor =
    analysis.stability === 'asymptotically_stable'
      ? 'text-emerald-600 dark:text-emerald-400'
      : analysis.stability === 'marginally_stable'
      ? 'text-amber-600 dark:text-amber-400'
      : 'text-rose-600 dark:text-rose-400';

  const activeZpk =
    domainView === 'z' && compilation.discreteTF
      ? {
          poles: analysis.poles.map((p) => {
            const Ts = model.config.sampleTime || 0.02;
            const eRe = Math.exp(p.re * Ts);
            return { re: eRe * Math.cos(p.im * Ts), im: eRe * Math.sin(p.im * Ts) };
          }),
          zeros: analysis.zeros.map((z) => {
            const Ts = model.config.sampleTime || 0.02;
            const eRe = Math.exp(z.re * Ts);
            return { re: eRe * Math.cos(z.im * Ts), im: eRe * Math.sin(z.im * Ts) };
          }),
        }
      : { poles: analysis.poles, zeros: analysis.zeros };

  return (
    <div className="h-full overflow-y-auto bg-[var(--bg-canvas)] p-6">
      <div className="mx-auto max-w-[1220px] space-y-6">
        {/* Header summary strip */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-hairline)] pb-4">
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-[var(--text-primary)]">
              System Analysis — {model.name}
            </h1>
            <p className="mt-1 font-mono text-xs text-[var(--text-secondary)]">
              {compilation.systemEquation}
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs font-medium">
            {analysis.stability === 'asymptotically_stable' ? (
              <CheckCircle2 className={`h-4 w-4 ${stabColor}`} />
            ) : (
              <AlertCircle className={`h-4 w-4 ${stabColor}`} />
            )}
            <span className={stabColor}>{stabLabel}</span>
          </div>
        </div>

        {/* Key Analytical & Numerical Metrics (clean flat hairline grid, zero nested cards) */}
        {showSkeleton ? (
          <MetricsSkeleton count={6} />
        ) : (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.28, ease: EASE_APPLE }}
            className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-x-6 gap-y-4"
          >
            {[
              ['System Order', `${analysis.order} (${analysis.isStrictlyProper ? 'Strictly Proper' : analysis.isProper ? 'Proper' : 'Improper'})`],
              ['DC Gain', analysis.dcGain !== null ? formatNum(analysis.dcGain, 4) : '∞ (Integrator)'],
              ['Natural Freq (ω_n)', analysis.dominantMode?.naturalFreq ? `${formatNum(analysis.dominantMode.naturalFreq, 3)} rad/s` : '—'],
              ['Damping Ratio (ζ)', analysis.dominantMode?.dampingRatio !== null && analysis.dominantMode?.dampingRatio !== undefined ? formatNum(analysis.dominantMode.dampingRatio, 3) : '—'],
              ['Gain Margin', analysis.margins.gainMarginDb !== null ? `${formatNum(analysis.margins.gainMarginDb, 2)} dB` : '∞'],
              ['Phase Margin', analysis.margins.phaseMarginDeg !== null ? `${formatNum(analysis.margins.phaseMarginDeg, 1)}°` : '—'],
            ].map(([k, v]) => (
              <div
                key={k}
                className="group border-b border-[var(--border-hairline)] pb-2.5 transition-colors duration-150 hover:border-[var(--accent)]/60"
              >
                <div className="text-[11px] text-[var(--text-muted)] transition-colors group-hover:text-[var(--text-secondary)]">
                  {k}
                </div>
                <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                  {v}
                </div>
              </div>
            ))}
          </motion.div>
        )}

        {/* Main Frequency / s-Plane Plot Area */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <SpringCard delay={0.04} className="lg:col-span-2 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <SegmentedControl
                layoutId="analysis-freq-tab"
                size="xs"
                value={freqTab}
                onChange={setFreqTab}
                options={[
                  { value: 'bode', label: 'Bode' },
                  { value: 'nyquist', label: 'Nyquist' },
                  { value: 'root_locus', label: 'Root Locus' },
                  { value: 'pole_zero', label: 'Pole-Zero' },
                ]}
              />
              {(freqTab === 'pole_zero' || freqTab === 'root_locus') && (
                <SegmentedControl
                  layoutId="analysis-domain-tab"
                  size="xs"
                  value={domainView}
                  onChange={setDomainView}
                  options={[
                    { value: 's', label: 's-Plane' },
                    { value: 'z', label: 'z-Plane' },
                  ]}
                />
              )}
            </div>

            {showSkeleton ? (
              <PlotSkeleton height={300} />
            ) : (
              <AnimatePresence mode="wait">
                <motion.div
                  key={`${freqTab}-${domainView}`}
                  initial={{ opacity: 0, y: 5 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.2, ease: EASE_APPLE }}
                >
                  {freqTab === 'bode' && (
                    <BodePlot
                      points={analysis.bode}
                      gainCrossover={analysis.margins.gainCrossover}
                      phaseCrossover={analysis.margins.phaseCrossover}
                      height={300}
                    />
                  )}
                  {freqTab === 'nyquist' && <NyquistPlot points={analysis.nyquist} height={290} />}
                  {freqTab === 'root_locus' && (
                    <PoleZeroPlot
                      poles={analysis.poles}
                      zeros={analysis.zeros}
                      rootLocus={analysis.rootLocus}
                      domain="s"
                      height={290}
                    />
                  )}
                  {freqTab === 'pole_zero' && (
                    <PoleZeroPlot
                      poles={activeZpk.poles}
                      zeros={activeZpk.zeros}
                      domain={domainView}
                      height={290}
                    />
                  )}
                </motion.div>
              </AnimatePresence>
            )}
          </SpringCard>

          {/* Poles, Zeros & Characteristic Equation */}
          {showSkeleton ? (
            <CardSkeleton lines={8} />
          ) : (
          <SpringCard delay={0.09} className="p-4 space-y-4">
            <div>
              <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                Characteristic Equation
              </h3>
              <p className="mt-1.5 font-mono text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
                {formatPoly(analysis.transferFunction.den, 's', 3)} = 0
              </p>
            </div>

            <div>
              <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                Closed-Loop Poles ({analysis.poles.length})
              </h3>
              <div className="mt-1.5 space-y-1 font-mono text-xs tabular-nums">
                {analysis.poles.map((p, i) => (
                  <div
                    key={i}
                    className="flex items-center justify-between rounded px-1.5 py-0.5 text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)]"
                  >
                    <span>p{i + 1}</span>
                    <span className={p.re > 1e-6 ? 'text-rose-600 dark:text-rose-400' : 'text-[var(--text-primary)]'}>
                      {formatComplex(p, 4)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                Closed-Loop Zeros ({analysis.zeros.length})
              </h3>
              {analysis.zeros.length === 0 ? (
                <p className="mt-1 text-xs text-[var(--text-muted)]">No finite zeros.</p>
              ) : (
                <div className="mt-1.5 space-y-1 font-mono text-xs tabular-nums">
                  {analysis.zeros.map((z, i) => (
                    <div
                      key={i}
                      className="flex items-center justify-between rounded px-1.5 py-0.5 text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)]"
                    >
                      <span>z{i + 1}</span>
                      <span className="text-[var(--text-primary)]">{formatComplex(z, 4)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="border-t border-[var(--border-hairline)] pt-3 text-[11px] text-[var(--text-muted)]">
              {analysis.stabilityReason}
            </div>
          </SpringCard>
          )}
        </div>

        {/* Time-domain Step & Numerical Impulse Responses */}
        {simResult?.success && simResult.primaryOutId && simResult.primaryRefId && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <SpringCard delay={0.14} className="p-4">
              {showSkeleton ? (
                <PlotSkeleton height={210} />
              ) : (
                <TimeSeriesPlot
                  title="Closed-Loop Step Response"
                  time={simResult.time}
                  yLabel={model.outputUnit || 'Amplitude'}
                  height={210}
                  allowExport
                  exportName="step_response"
                  series={[
                    {
                      id: 'ref',
                      label: 'Reference',
                      color: '#64748b',
                      values: simResult.traces[simResult.primaryRefId]?.values ?? [],
                      dashed: true,
                      strokeWidth: 1.5,
                    },
                    {
                      id: 'out',
                      label: 'Actual Output',
                      color: 'var(--accent)',
                      values: simResult.traces[simResult.primaryOutId]?.values ?? [],
                      strokeWidth: 2,
                    },
                  ]}
                />
              )}
            </SpringCard>

            <SpringCard delay={0.18} className="p-4">
              {showSkeleton ? (
                <PlotSkeleton height={210} />
              ) : impulseSeries ? (
                <TimeSeriesPlot
                  title="Impulse Response (Numerical dy/dt)"
                  time={impulseSeries.t}
                  yLabel="Amplitude / s"
                  height={210}
                  allowExport
                  exportName="impulse_response"
                  series={[
                    {
                      id: 'imp',
                      label: 'h(t) ≈ dy/dt',
                      color: '#0d9488',
                      values: impulseSeries.dy,
                      strokeWidth: 1.9,
                    },
                  ]}
                />
              ) : (
                <div className="flex h-[210px] items-center justify-center text-xs text-[var(--text-muted)]">
                  Impulse approximation requires a step simulation trace.
                </div>
              )}
            </SpringCard>
          </div>
        )}

        {/* Transparent Assumptions & Limitations */}
        <SpringCard delay={0.22} className="px-4 py-3">
          <div className="flex items-start gap-2.5 text-xs text-[var(--text-secondary)]">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-muted)]" />
            <div className="space-y-1">
              <p className="font-medium text-[var(--text-primary)]">Analytical vs. Numerical Disclosure</p>
              <p>{analysis.analyticalVsNumericalNote}</p>
              {analysis.limitations.length > 0 && (
                <ul className="list-disc pl-4 text-[11.5px] text-[var(--text-muted)] space-y-0.5">
                  {analysis.limitations.map((lim, i) => (
                    <li key={i}>{lim}</li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </SpringCard>
      </div>
    </div>
  );
}
