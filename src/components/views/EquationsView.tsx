import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, Check, Copy, Download, Wand2 } from 'lucide-react';
import { toast } from 'sonner';
import type {
  CompilationResult,
  ModelDocument,
  SimulationConfig,
  TuningRecommendation,
} from '../../types/control';
import { computePidTunings } from '../../engine/analysis';
import { c2dTustin, c2dZoh, formatDifferenceEquation, formatPoly } from '../../engine/math';
import { runSimulation } from '../../engine/simulation';
import { downloadTextFile, formatNum } from '../../lib/utils';
import { CardSkeleton, EASE_APPLE, SpringCard } from '../ui/MotionPrimitives';
import { Button, Input, SegmentedControl } from '../ui/primitives';

export function EquationsView({
  model,
  compilation,
  onApplyPidTuning,
  onUpdateConfig,
}: {
  model: ModelDocument;
  compilation: CompilationResult;
  onApplyPidTuning: (kp: number, ki: number, kd: number, filterN: number) => void;
  onUpdateConfig: (patch: Partial<SimulationConfig>) => void;
}) {
  const [codeTab, setCodeTab] = useState<'python' | 'matlab' | 'json'>('python');
  const [copied, setCopied] = useState(false);
  const [entering, setEntering] = useState(true);

  useEffect(() => {
    const t = window.setTimeout(() => setEntering(false), 200);
    return () => window.clearTimeout(t);
  }, []);

  const hasController = model.blocks.some((b) => b.type === 'pid' || b.type === 'pi' || b.type === 'pd');

  // Compute open-loop step response for PID tuning methods
  const tunings: TuningRecommendation[] = useMemo(() => {
    const plant = model.blocks.find((b) =>
      ['transfer_fcn', 'first_order_lag', 'zero_pole', 'state_space'].includes(b.type)
    );
    if (!plant) return [];
    const openLoopDoc: ModelDocument = {
      ...model,
      id: 'ol_tune_tmp',
      blocks: [
        { id: 'u', type: 'step', label: 'Unit Step', x: 0, y: 0, params: { stepTime: 0, initialValue: 0, finalValue: 1 } },
        { ...plant, id: 'p' },
      ],
      connections: [{ id: 'c1', sourceId: 'u', sourcePort: 'y', targetId: 'p', targetPort: 'u' }],
      config: { ...model.config, duration: Math.max(4, model.config.duration) },
    };
    const res = runSimulation(openLoopDoc);
    if (!res.success || !res.traces.p) return [];
    return computePidTunings(res.time, res.traces.p.values, 1);
  }, [model]);

  const discreteComparison = useMemo(() => {
    if (!compilation.closedLoopTF) return null;
    const Ts = Math.max(0.001, model.config.sampleTime || 0.02);
    const zoh = c2dZoh(compilation.closedLoopTF, Ts);
    const tustin = c2dTustin(compilation.closedLoopTF, Ts);
    return { Ts, zoh, tustin };
  }, [compilation.closedLoopTF, model.config.sampleTime]);

  const activeCode =
    codeTab === 'python'
      ? compilation.pythonCode
      : codeTab === 'matlab'
      ? compilation.matlabCode
      : compilation.jsonDefinition;

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(activeCode);
      setCopied(true);
      toast.success(`Copied ${codeTab.toUpperCase()} export to clipboard`);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error('Clipboard permission unavailable');
    }
  };

  const downloadCode = () => {
    const ext = codeTab === 'python' ? 'py' : codeTab === 'matlab' ? 'm' : 'json';
    const slug = model.name.toLowerCase().replace(/[^a-z0-9]+/g, '_');
    downloadTextFile(`${slug}.${ext}`, activeCode);
    toast.success(`Downloaded ${slug}.${ext}`);
  };

  return (
    <div className="h-full overflow-y-auto bg-[var(--bg-canvas)] p-6">
      <div className="mx-auto max-w-[1220px] space-y-6">
        <div className="border-b border-[var(--border-hairline)] pb-4">
          <h1 className="text-lg font-semibold tracking-tight text-[var(--text-primary)]">
            Equations, Tuning & Model Compilation
          </h1>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Inspect symbolic block equations, state-space matrices, discrete Z-domain conversions, PID tuning rules, and standalone Python/MATLAB exports.
          </p>
        </div>

        {/* Compilation status banner if unsupported blocks */}
        {!compilation.compilable && (
          <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/25 p-4 text-xs">
            <div className="flex items-center gap-2 font-semibold text-amber-800 dark:text-amber-300">
              <AlertTriangle className="h-4 w-4" />
              <span>Exact Linear Compilation Refused</span>
            </div>
            <p className="mt-1 text-[var(--text-secondary)]">{compilation.systemEquation}</p>
            <ul className="mt-2 list-disc pl-5 space-y-0.5 text-[var(--text-secondary)]">
              {compilation.unsupportedBlocks.map((u) => (
                <li key={u.blockId}>
                  <strong>{u.label}</strong> ({u.type}): {u.reason}
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Top 2-column grid: Symbolic System & Discrete Conversion */}
        {entering ? (
          <div className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <CardSkeleton lines={6} />
              <CardSkeleton lines={6} />
            </div>
            <CardSkeleton lines={5} />
          </div>
        ) : (
        <>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <SpringCard delay={0.04} className="p-4 space-y-4">
            <h2 className="text-xs font-semibold text-[var(--text-primary)]">
              Compiled System Representation
            </h2>

            <div>
              <div className="text-[11px] text-[var(--text-muted)]">Closed-Loop Transfer Function</div>
              <div className="mt-1 rounded-lg bg-[var(--bg-subtle)] p-2.5 font-mono text-xs text-[var(--text-primary)] break-words">
                {compilation.systemEquation}
              </div>
            </div>

            {compilation.stateSpace && (
              <div className="space-y-2">
                <div className="text-[11px] text-[var(--text-muted)]">
                  Controllable Canonical State-Space (ẋ = Ax + Bu, y = Cx + Du)
                </div>
                <div className="rounded-lg bg-[var(--bg-subtle)] p-2.5 font-mono text-[11px] text-[var(--text-primary)] overflow-x-auto space-y-1">
                  <div>
                    A = [{compilation.stateSpace.A.map((r) => `[${r.map((v) => formatNum(v, 3)).join(', ')}]`).join('; ')}]
                  </div>
                  <div>
                    B = [{compilation.stateSpace.B.map((r) => formatNum(r[0], 3)).join('; ')}]
                  </div>
                  <div>
                    C = [{compilation.stateSpace.C[0]?.map((v) => formatNum(v, 3)).join(', ')}]
                  </div>
                  <div>D = [{formatNum(compilation.stateSpace.D[0]?.[0], 3)}]</div>
                </div>
              </div>
            )}

            {compilation.limitations.length > 0 && (
              <p className="text-[11px] text-[var(--text-muted)]">{compilation.limitations.join(' ')}</p>
            )}
          </SpringCard>

          {/* Continuous-to-Discrete Converter */}
          <SpringCard delay={0.09} className="p-4 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-semibold text-[var(--text-primary)]">
                Digital Discretization (c2d)
              </h2>
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-[var(--text-muted)]">Ts (s)</span>
                <Input
                  type="number"
                  min={0.001}
                  step={0.005}
                  value={model.config.sampleTime}
                  onChange={(e) =>
                    onUpdateConfig({ sampleTime: Math.max(0.001, Number(e.target.value) || 0.02) })
                  }
                  className="h-7 w-20 font-mono tabular-nums"
                />
              </div>
            </div>

            {discreteComparison?.zoh ? (
              <div className="space-y-3">
                <div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    Zero-Order Hold (Exact Matrix Exponential)
                  </div>
                  <div className="mt-1 rounded-lg bg-[var(--bg-subtle)] p-2.5 font-mono text-[11px] text-[var(--text-primary)] break-words">
                    G(z) = ({formatPoly(discreteComparison.zoh.num, 'z', 4)}) / (
                    {formatPoly(discreteComparison.zoh.den, 'z', 4)})
                  </div>
                  <div className="mt-1 font-mono text-[10.5px] text-[var(--text-secondary)]">
                    {formatDifferenceEquation(discreteComparison.zoh, 4)}
                  </div>
                </div>

                {discreteComparison.tustin && (
                  <div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      Tustin Bilinear Approximation
                    </div>
                    <div className="mt-1 rounded-lg bg-[var(--bg-subtle)] p-2.5 font-mono text-[11px] text-[var(--text-primary)] break-words">
                      G(z) = ({formatPoly(discreteComparison.tustin.num, 'z', 4)}) / (
                      {formatPoly(discreteComparison.tustin.den, 'z', 4)})
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs text-[var(--text-muted)]">
                Discretization requires a compilable linear transfer function.
              </p>
            )}
          </SpringCard>
        </div>

        {/* PID Auto-Tuner */}
        {hasController && tunings.length > 0 && (
          <SpringCard delay={0.14} className="p-4">
            <div className="mb-3 flex items-center gap-2">
              <Wand2 className="h-4 w-4 text-[var(--accent)]" />
              <h2 className="text-xs font-semibold text-[var(--text-primary)]">
                Controller Tuning Recommendations
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--border-hairline)] text-[11px] text-[var(--text-muted)]">
                    <th className="py-2 pr-3 font-medium">Method</th>
                    <th className="py-2 px-3 font-medium text-right">Kp</th>
                    <th className="py-2 px-3 font-medium text-right">Ki</th>
                    <th className="py-2 px-3 font-medium text-right">Kd</th>
                    <th className="py-2 px-3 font-medium">Assumptions & Limitations</th>
                    <th className="py-2 pl-3 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)]">
                  {tunings.map((t) => (
                    <tr key={t.method} className="transition-colors duration-150 hover:bg-[var(--accent-soft)]/35">
                      <td className="py-2.5 pr-3 font-medium text-[var(--text-primary)] whitespace-nowrap">
                        {t.method}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-right">{formatNum(t.kp, 3)}</td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-right">{formatNum(t.ki, 3)}</td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-right">{formatNum(t.kd, 3)}</td>
                      <td className="py-2.5 px-3 text-[11px] text-[var(--text-secondary)] max-w-[400px]">
                        {t.assumptions[0]} {t.limitations[0]}
                      </td>
                      <td className="py-2.5 pl-3 text-right">
                        <Button
                          variant="secondary"
                          size="xs"
                          onClick={() => onApplyPidTuning(t.kp, t.ki, t.kd, t.filterN)}
                        >
                          Apply
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SpringCard>
        )}

        {/* Code Export & Block Equations */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <SpringCard delay={0.18} className="p-4">
            <h2 className="mb-3 text-xs font-semibold text-[var(--text-primary)]">
              Block-Level Equations
            </h2>
            <div className="space-y-2.5 max-h-[340px] overflow-y-auto pr-1">
              {compilation.blockEquations.map((eq) => (
                <div
                  key={eq.blockId}
                  className="rounded-md border-b border-[var(--border-hairline)] px-1.5 pb-2 pt-1 last:border-b-0 transition-colors duration-150 hover:bg-[var(--bg-subtle)]/70"
                >
                  <div className="text-xs font-medium text-[var(--text-primary)]">{eq.label}</div>
                  <div className="mt-0.5 font-mono text-[11px] text-[var(--text-secondary)] break-words">
                    {eq.substituted}
                  </div>
                </div>
              ))}
            </div>
          </SpringCard>

          <SpringCard delay={0.22} className="lg:col-span-2 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <SegmentedControl
                layoutId="equations-code-tab"
                size="xs"
                value={codeTab}
                onChange={setCodeTab}
                options={[
                  { value: 'python', label: 'Python (SciPy)' },
                  { value: 'matlab', label: 'MATLAB (.m)' },
                  { value: 'json', label: 'JSON Model' },
                ]}
              />
              <div className="flex items-center gap-1.5">
                <Button variant="secondary" size="xs" onClick={copyCode}>
                  {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </Button>
                <Button variant="primary" size="xs" onClick={downloadCode}>
                  <Download className="h-3.5 w-3.5" />
                  <span>Download</span>
                </Button>
              </div>
            </div>
            <AnimatePresence mode="wait">
              <motion.pre
                key={codeTab}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -3 }}
                transition={{ duration: 0.18, ease: EASE_APPLE }}
                className="max-h-[340px] overflow-auto rounded-lg bg-[var(--bg-subtle)] p-3 font-mono text-[11px] leading-relaxed text-[var(--text-primary)]"
              >
                {activeCode}
              </motion.pre>
            </AnimatePresence>
          </SpringCard>
        </div>
        </>
        )}
      </div>
    </div>
  );
}
