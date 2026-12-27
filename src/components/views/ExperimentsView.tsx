import React, { useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { BookmarkPlus, Database, Download, Loader2, Play, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import type { ModelDocument, SavedExperiment, SimulationResult } from '../../types/control';
import { runSimulation } from '../../engine/simulation';
import { SYNTHETIC_BENCH_DATASETS } from '../../engine/sampleData';
import { downloadTextFile, formatNum, uid } from '../../lib/utils';
import { TimeSeriesPlot } from '../plots/EngineeringCharts';
import {
  EASE_APPLE,
  PlotSkeleton,
  SmoothSlider,
  SpringCard,
  TableSkeleton,
} from '../ui/MotionPrimitives';
import { Button, Input, SelectNative } from '../ui/primitives';

const SWEEP_COLORS = ['#0066cc', '#0d9488', '#d97706', '#7c3aed', '#e11d48', '#475569'];

export function ExperimentsView({
  model,
  simResult,
  experiments,
  onSaveExperiment,
  onDeleteExperiment,
}: {
  model: ModelDocument;
  simResult: SimulationResult | null;
  experiments: SavedExperiment[];
  onSaveExperiment: (exp: SavedExperiment) => void;
  onDeleteExperiment: (id: string) => void;
}) {
  const [snapName, setSnapName] = useState('');
  const [sweepParam, setSweepParam] = useState('kp');
  const [sweepMin, setSweepMin] = useState(0.6);
  const [sweepMax, setSweepMax] = useState(3.2);
  const [sweepSteps, setSweepSteps] = useState(5);
  const [sweepResults, setSweepResults] = useState<SavedExperiment[]>([]);
  const [isSweeping, setIsSweeping] = useState(false);
  const sweepTimerRef = useRef<number | null>(null);

  const ctrlBlock = model.blocks.find((b) => b.type === 'pid' || b.type === 'pi' || b.type === 'pd');

  const handleSaveCurrent = () => {
    if (!simResult?.success || !simResult.primaryOutId) {
      toast.error('Run a valid simulation first before saving an experiment.');
      return;
    }
    const name = snapName.trim() || `${model.name} Run ${experiments.length + 1}`;
    const snap: Record<string, Record<string, any>> = {};
    for (const b of model.blocks) snap[b.id] = { ...b.params };
    onSaveExperiment({
      id: uid('exp'),
      name,
      timestamp: new Date().toLocaleTimeString(),
      modelName: model.name,
      configSummary: `${model.config.solver.toUpperCase()} · dt ${model.config.dt}s · T ${model.config.duration}s`,
      solver: model.config.solver,
      duration: model.config.duration,
      dt: model.config.dt,
      paramSnapshot: snap,
      time: simResult.time,
      refValues: simResult.primaryRefId ? simResult.traces[simResult.primaryRefId]?.values ?? [] : [],
      outValues: simResult.traces[simResult.primaryOutId]?.values ?? [],
      ctrlValues: simResult.primaryCtrlId ? simResult.traces[simResult.primaryCtrlId]?.values ?? [] : [],
      metrics: simResult.metrics,
      color: SWEEP_COLORS[experiments.length % SWEEP_COLORS.length],
    });
    setSnapName('');
    toast.success(`Saved "${name}"`);
  };

  const handleRunSweep = () => {
    if (!ctrlBlock) {
      toast.error('Add a PID, PI, or PD controller block to execute a parameter sweep.');
      return;
    }
    if (sweepTimerRef.current) window.clearTimeout(sweepTimerRef.current);
    setIsSweeping(true);
    const count = Math.max(2, Math.min(6, Math.round(sweepSteps)));
    const runs: SavedExperiment[] = [];
    for (let i = 0; i < count; i++) {
      const val = sweepMin + ((sweepMax - sweepMin) * i) / (count - 1);
      const clone: ModelDocument = structuredClone(model);
      const target = clone.blocks.find((b) => b.id === ctrlBlock.id);
      if (target) {
        target.params[sweepParam] = Number(val.toFixed(3));
      }
      const res = runSimulation(clone);
      if (res.success && res.primaryOutId) {
        runs.push({
          id: uid('swp'),
          name: `${sweepParam.toUpperCase()} = ${val.toFixed(2)}`,
          timestamp: new Date().toLocaleTimeString(),
          modelName: model.name,
          configSummary: `${sweepParam}=${val.toFixed(2)} · ${clone.config.solver.toUpperCase()}`,
          solver: clone.config.solver,
          duration: clone.config.duration,
          dt: clone.config.dt,
          paramSnapshot: {},
          time: res.time,
          refValues: res.primaryRefId ? res.traces[res.primaryRefId]?.values ?? [] : [],
          outValues: res.traces[res.primaryOutId]?.values ?? [],
          ctrlValues: res.primaryCtrlId ? res.traces[res.primaryCtrlId]?.values ?? [] : [],
          metrics: res.metrics,
          color: SWEEP_COLORS[i % SWEEP_COLORS.length],
        });
      }
    }
    sweepTimerRef.current = window.setTimeout(() => {
      setSweepResults(runs);
      setIsSweeping(false);
      toast.success(`Completed ${runs.length}-run sweep on ${sweepParam.toUpperCase()}`);
    }, 340);
  };

  const overlayData = useMemo(() => {
    const active = sweepResults.length > 0 ? sweepResults : experiments;
    if (active.length === 0) return null;
    const base = active[0];
    const series = [];
    if (base.refValues.length > 0) {
      series.push({
        id: 'ref',
        label: 'Reference',
        color: '#94a3b8',
        values: base.refValues,
        dashed: true,
        strokeWidth: 1.4,
      });
    }
    for (const run of active) {
      series.push({
        id: run.id,
        label: run.name,
        color: run.color,
        values: run.outValues,
        strokeWidth: 1.9,
      });
    }
    return { time: base.time, series, rows: active };
  }, [sweepResults, experiments]);

  return (
    <div className="h-full overflow-y-auto bg-[var(--bg-canvas)] p-6">
      <div className="mx-auto max-w-[1220px] space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-hairline)] pb-4">
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-[var(--text-primary)]">
              Experiments & Parameter Sweep
            </h1>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Snapshot runs, sweep controller gains, compare overshoot and settling time, and export overlaid CSV/PNG figures.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Input
              placeholder="Snapshot label..."
              value={snapName}
              onChange={(e) => setSnapName(e.target.value)}
              className="w-44"
            />
            <Button variant="primary" size="sm" onClick={handleSaveCurrent}>
              <BookmarkPlus className="h-3.5 w-3.5" />
              <span>Save Run</span>
            </Button>
          </div>
        </div>

        {/* Sweep controls */}
        <SpringCard delay={0.04} className="p-4">
          <div className="flex flex-wrap items-end gap-4">
            <div className="w-40">
              <label className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]">
                Controller Gain
              </label>
              <SelectNative value={sweepParam} onChange={(e) => setSweepParam(e.target.value)}>
                <option value="kp">Kp (Proportional)</option>
                <option value="ki">Ki (Integral)</option>
                <option value="kd">Kd (Derivative)</option>
              </SelectNative>
            </div>
            <div className="w-24">
              <label className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]">Min</label>
              <Input
                type="number"
                step={0.1}
                value={sweepMin}
                onChange={(e) => setSweepMin(Number(e.target.value))}
                className="font-mono tabular-nums"
              />
            </div>
            <div className="w-24">
              <label className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]">Max</label>
              <Input
                type="number"
                step={0.2}
                value={sweepMax}
                onChange={(e) => setSweepMax(Number(e.target.value))}
                className="font-mono tabular-nums"
              />
            </div>
            <div className="w-36 pb-1">
              <SmoothSlider
                label="Runs"
                value={sweepSteps}
                min={2}
                max={6}
                step={1}
                onChange={(v) => setSweepSteps(Math.round(v))}
              />
            </div>
            <Button variant="primary" size="sm" onClick={handleRunSweep} disabled={isSweeping}>
              {isSweeping ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Play className="h-3.5 w-3.5" />
              )}
              <span>{isSweeping ? 'Sweeping…' : 'Run Sweep'}</span>
            </Button>
            {sweepResults.length > 0 && (
              <Button variant="ghost" size="sm" onClick={() => setSweepResults([])}>
                Clear Sweep
              </Button>
            )}
          </div>
        </SpringCard>

        {/* Overlay Chart */}
        <SpringCard delay={0.1} className="p-4">
          <AnimatePresence mode="wait">
            {isSweeping ? (
              <motion.div
                key="sweep-loading"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16 }}
              >
                <PlotSkeleton height={280} />
              </motion.div>
            ) : overlayData ? (
              <motion.div
                key={`overlay-${overlayData.rows.length}-${sweepResults.length}`}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.24, ease: EASE_APPLE }}
              >
                <TimeSeriesPlot
                  title={sweepResults.length > 0 ? `Sensitivity Sweep — ${sweepParam.toUpperCase()}` : 'Saved Runs Overlay'}
                  time={overlayData.time}
                  series={overlayData.series}
                  yLabel={model.outputUnit || 'Output'}
                  height={280}
                  allowExport
                  exportName="experiment_comparison"
                />
              </motion.div>
            ) : (
              <motion.div
                key="overlay-empty"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="flex h-[240px] flex-col items-center justify-center gap-3 text-center"
              >
                <p className="text-xs text-[var(--text-muted)]">
                  Save the current simulation or run a parameter sweep above to compare overlaid responses.
                </p>
                {ctrlBlock && (
                  <Button variant="secondary" size="sm" onClick={handleRunSweep}>
                    <Play className="h-3.5 w-3.5" />
                    <span>Run Default Kp Sweep</span>
                  </Button>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </SpringCard>

        {/* Comparison Table */}
        {(isSweeping || overlayData) && (
          <SpringCard delay={0.15} className="p-4 overflow-x-auto">
            <h2 className="mb-3 text-xs font-semibold text-[var(--text-primary)]">
              Performance Metrics Comparison
            </h2>
            {isSweeping ? (
              <TableSkeleton rows={sweepSteps} />
            ) : overlayData ? (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border-hairline)] text-[11px] text-[var(--text-muted)]">
                  <th className="py-2 pr-3 font-medium">Experiment</th>
                  <th className="py-2 px-3 font-medium">Configuration</th>
                  <th className="py-2 px-3 font-medium text-right">Overshoot</th>
                  <th className="py-2 px-3 font-medium text-right">Rise Time</th>
                  <th className="py-2 px-3 font-medium text-right">Settling (2%)</th>
                  <th className="py-2 px-3 font-medium text-right">e_ss</th>
                  <th className="py-2 px-3 font-medium text-right">IAE</th>
                  {sweepResults.length === 0 && <th className="py-2 pl-3 text-right font-medium"></th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {overlayData.rows.map((r) => (
                  <tr key={r.id} className="transition-colors duration-150 hover:bg-[var(--accent-soft)]/35">
                    <td className="py-2 pr-3 font-medium text-[var(--text-primary)] whitespace-nowrap">
                      <span
                        className="mr-2 inline-block h-2 w-2 rounded-full"
                        style={{ backgroundColor: r.color }}
                      />
                      {r.name}
                    </td>
                    <td className="py-2 px-3 font-mono text-[11px] text-[var(--text-secondary)]">
                      {r.configSummary}
                    </td>
                    <td className="py-2 px-3 font-mono tabular-nums text-right">
                      {r.metrics ? `${formatNum(r.metrics.overshootPct, 2)}%` : '—'}
                    </td>
                    <td className="py-2 px-3 font-mono tabular-nums text-right">
                      {r.metrics?.riseTime !== null && r.metrics?.riseTime !== undefined
                        ? `${formatNum(r.metrics.riseTime, 3)} s`
                        : '—'}
                    </td>
                    <td className="py-2 px-3 font-mono tabular-nums text-right">
                      {r.metrics?.settlingTime2Pct !== null && r.metrics?.settlingTime2Pct !== undefined
                        ? `${formatNum(r.metrics.settlingTime2Pct, 3)} s`
                        : '—'}
                    </td>
                    <td className="py-2 px-3 font-mono tabular-nums text-right">
                      {r.metrics ? formatNum(r.metrics.steadyStateError, 4) : '—'}
                    </td>
                    <td className="py-2 px-3 font-mono tabular-nums text-right">
                      {r.metrics ? formatNum(r.metrics.iae, 3) : '—'}
                    </td>
                    {sweepResults.length === 0 && (
                      <td className="py-2 pl-3 text-right">
                        <button
                          type="button"
                          aria-label={`Delete ${r.name}`}
                          onClick={() => onDeleteExperiment(r.id)}
                          className="rounded p-1 text-[var(--text-muted)] hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
            ) : null}
          </SpringCard>
        )}

        {/* Real-Case Synthetic Bench Datasets */}
        <SpringCard delay={0.2} className="p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-0.5">
              <h2 className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                <Database className="h-3.5 w-3.5 text-[var(--accent)]" />
                <span>Synthetic Bench Datasets (Real-Case CSV)</span>
              </h2>
              <p className="text-[11px] text-[var(--text-muted)]">
                Physics-simulated testbench logs with calibrated Gaussian sensor noise and external load disturbances.
              </p>
            </div>
            <span className="font-mono text-[10.5px] text-[var(--text-muted)]">
              {SYNTHETIC_BENCH_DATASETS.length} reproducible logs
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {SYNTHETIC_BENCH_DATASETS.map((ds) => (
              <div
                key={ds.id}
                className="flex flex-col justify-between gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5 transition-colors hover:border-[var(--border-strong)]"
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--text-primary)]">{ds.title}</span>
                  </div>
                  <div className="font-mono text-[10px] text-[var(--accent)]">
                    {ds.domain} · {ds.sampleCount} rows · {ds.sensorNoise}
                  </div>
                  <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
                    {ds.summary}
                  </p>
                </div>
                <Button
                  variant="secondary"
                  size="xs"
                  className="w-full"
                  onClick={() => {
                    downloadTextFile(ds.filename, ds.buildCsv(), 'text/csv');
                    toast.success(`Downloaded ${ds.filename}`);
                  }}
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Download {ds.filename}</span>
                </Button>
              </div>
            ))}
          </div>
        </SpringCard>
      </div>
    </div>
  );
}
