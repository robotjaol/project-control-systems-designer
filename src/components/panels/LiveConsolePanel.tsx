import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Camera,
  Download,
  Play,
  RotateCcw,
  Square,
  Trash2,
  Waves,
  Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import type {
  DocumentedFrame,
  RealtimeControls,
  RealtimePlantSpec,
  RealtimeState,
} from '../../engine/realtime';
import { framesToCsv } from '../../engine/realtime';
import { cn, downloadTextFile, formatNum } from '../../lib/utils';
import { EASE_APPLE, SPRING_SNAPPY, SmoothSlider } from '../ui/MotionPrimitives';
import { Button, Input } from '../ui/primitives';

export function LiveConsolePanel({
  isRunning,
  onToggleRun,
  onReset,
  spec,
  state,
  controls,
  onUpdateControls,
  onInjectDisturbance,
  frames,
  onCaptureFrame,
  onUpdateFrameNote,
  onDeleteFrame,
  onClearFrames,
}: {
  isRunning: boolean;
  onToggleRun: () => void;
  onReset: () => void;
  spec: RealtimePlantSpec;
  state: RealtimeState;
  controls: RealtimeControls;
  onUpdateControls: (patch: Partial<RealtimeControls>) => void;
  onInjectDisturbance: (magnitude: number, durationSec: number, label: string) => void;
  frames: DocumentedFrame[];
  onCaptureFrame: (label?: string, note?: string) => void;
  onUpdateFrameNote: (id: string, note: string) => void;
  onDeleteFrame: (id: string) => void;
  onClearFrames: () => void;
}) {
  const [subView, setSubView] = useState<'scope' | 'frames'>('scope');
  const [frameNote, setFrameNote] = useState('');

  // Compute responsive SVG oscilloscope paths
  const plot = useMemo(() => {
    const samples = state.samples;
    const W = 720;
    const H = 148;
    const padL = 38;
    const padR = 10;
    const padT = 10;
    const padB = 20;
    const pw = W - padL - padR;
    const ph = H - padT - padB;

    if (samples.length === 0) return { W, H, padL, padR, padT, padB, pw, ph, refPath: '', outPath: '', distPath: '', tMin: 0, tMax: 1, yMin: 0, yMax: 10 };

    const tMin = samples[0].t;
    const tMax = Math.max(tMin + 2, samples[samples.length - 1].t);
    let yMin = Infinity;
    let yMax = -Infinity;
    for (const s of samples) {
      yMin = Math.min(yMin, s.ref, s.output, s.disturbance);
      yMax = Math.max(yMax, s.ref, s.output, s.disturbance);
    }
    const span = Math.max(1.5, yMax - yMin);
    yMin -= span * 0.14;
    yMax += span * 0.14;

    const sx = (t: number) => padL + ((t - tMin) / Math.max(1e-6, tMax - tMin)) * pw;
    const sy = (v: number) => padT + (1 - (v - yMin) / Math.max(1e-6, yMax - yMin)) * ph;

    const buildPath = (fn: (s: (typeof samples)[number]) => number) =>
      samples
        .map((s, i) => `${i === 0 ? 'M' : 'L'} ${sx(s.t).toFixed(1)} ${sy(fn(s)).toFixed(1)}`)
        .join(' ');

    return {
      W,
      H,
      padL,
      padR,
      padT,
      padB,
      pw,
      ph,
      refPath: buildPath((s) => s.ref),
      outPath: buildPath((s) => s.output),
      distPath: buildPath((s) => s.disturbance),
      tMin,
      tMax,
      yMin,
      yMax,
      zeroY: sy(0),
      showZero: yMin < 0 && yMax > 0,
    };
  }, [state.samples]);

  const activePulse = state.pulses[0];

  const handleExportCsv = () => {
    if (frames.length === 0) return;
    downloadTextFile('documented_frames.csv', framesToCsv(frames), 'text/csv');
    toast.success(`Exported ${frames.length} documented frame${frames.length > 1 ? 's' : ''} to CSV`);
  };

  const handleExportJson = () => {
    if (frames.length === 0) return;
    downloadTextFile('documented_frames.json', JSON.stringify(frames, null, 2), 'application/json');
    toast.success(`Exported ${frames.length} documented frame${frames.length > 1 ? 's' : ''} to JSON`);
  };

  return (
    <div className="flex h-full flex-col gap-2 py-0.5">
      {/* Compact Live Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Button
            variant={isRunning ? 'danger' : 'primary'}
            size="xs"
            onClick={onToggleRun}
            data-testid="live-run-toggle"
          >
            {isRunning ? (
              <>
                <Square className="h-3 w-3 fill-current" />
                <span>Stop</span>
              </>
            ) : (
              <>
                <Play className="h-3 w-3 fill-current" />
                <span>Start Live</span>
              </>
            )}
          </Button>
          <Button variant="ghost" size="xs" onClick={onReset} aria-label="Reset live state">
            <RotateCcw className="h-3 w-3" />
          </Button>

          <div className="h-4 w-px bg-[var(--border-hairline)]" />

          {/* Status indicator */}
          <div className="flex items-center gap-1.5 text-[11px] font-mono tabular-nums">
            <span
              className={cn(
                'h-2 w-2 rounded-full transition-colors',
                isRunning
                  ? 'bg-emerald-500 animate-pulse shadow-[0_0_0_3px_rgba(16,185,129,0.22)]'
                  : 'bg-[var(--border-strong)]'
              )}
            />
            <span className="text-[var(--text-primary)] font-medium">
              t = {state.t.toFixed(2)}s
            </span>
            <span className="hidden md:inline text-[var(--text-muted)]">
              y={formatNum(state.lastOutput, 2)} · e={formatNum(state.lastError, 2)} · u={formatNum(state.lastControl, 2)}
            </span>
            {activePulse && (
              <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                {activePulse.label}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {/* Sub-view switcher */}
          <div className="inline-flex rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-0.5 text-[10.5px]">
            <button
              type="button"
              onClick={() => setSubView('scope')}
              className={cn(
                'relative rounded px-2 py-0.5 font-medium cursor-pointer transition-colors',
                subView === 'scope' ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              )}
            >
              {subView === 'scope' && (
                <motion.span
                  layoutId="live-subview-pill"
                  transition={SPRING_SNAPPY}
                  className="absolute inset-0 rounded bg-[var(--bg-surface)] shadow-2xs"
                />
              )}
              <span className="relative z-10">Scope & Inject</span>
            </button>
            <button
              type="button"
              onClick={() => setSubView('frames')}
              className={cn(
                'relative rounded px-2 py-0.5 font-medium cursor-pointer transition-colors',
                subView === 'frames' ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              )}
            >
              {subView === 'frames' && (
                <motion.span
                  layoutId="live-subview-pill"
                  transition={SPRING_SNAPPY}
                  className="absolute inset-0 rounded bg-[var(--bg-surface)] shadow-2xs"
                />
              )}
              <span className="relative z-10">Frames ({frames.length})</span>
            </button>
          </div>

          <Button
            variant="secondary"
            size="xs"
            data-testid="capture-frame-btn"
            onClick={() => {
              onCaptureFrame(undefined, frameNote.trim());
              setFrameNote('');
            }}
          >
            <Camera className="h-3 w-3 text-[var(--accent)]" />
            <span>Capture Frame</span>
          </Button>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 min-h-0 overflow-hidden">
        <AnimatePresence mode="wait" initial={false}>
          {subView === 'scope' ? (
            <motion.div
              key="live-scope"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16, ease: EASE_APPLE }}
              className="grid h-full grid-cols-1 lg:grid-cols-12 gap-3"
            >
              {/* Rolling Real-Time SVG Oscilloscope */}
              <div className="lg:col-span-8 flex flex-col rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 py-1 min-h-0">
                <div className="flex items-center justify-between text-[10px] px-1">
                  <div className="flex items-center gap-3">
                    <span className="inline-flex items-center gap-1 text-[var(--text-secondary)]">
                      <span className="h-0.5 w-3 border-t border-dashed border-slate-500" />
                      Setpoint
                    </span>
                    <span className="inline-flex items-center gap-1 font-medium text-[var(--accent)]">
                      <span className="h-0.5 w-3 rounded bg-[var(--accent)]" />
                      Output ({spec.outputUnit})
                    </span>
                    <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
                      <span className="h-0.5 w-3 rounded bg-amber-500" />
                      Disturbance
                    </span>
                  </div>
                  <span className="truncate max-w-[260px] font-mono text-[9.5px] text-[var(--text-muted)]">
                    RK4 · {spec.isFallback ? 'Fallback plant' : spec.label.split(':')[0]}
                  </span>
                </div>

                <svg
                  viewBox={`0 0 ${plot.W} ${plot.H}`}
                  className="h-full w-full flex-1"
                  preserveAspectRatio="none"
                >
                  {/* Grid lines */}
                  {[0, 0.25, 0.5, 0.75, 1].map((f) => {
                    const y = plot.padT + f * plot.ph;
                    const val = plot.yMax - f * (plot.yMax - plot.yMin);
                    return (
                      <g key={f}>
                        <line
                          x1={plot.padL}
                          y1={y}
                          x2={plot.W - plot.padR}
                          y2={y}
                          stroke="var(--border-hairline)"
                          strokeWidth="0.7"
                        />
                        {f === 0 || f === 0.5 || f === 1 ? (
                          <text
                            x={plot.padL - 5}
                            y={y + 3}
                            textAnchor="end"
                            fontSize="9"
                            fontFamily="var(--font-mono)"
                            fill="var(--text-muted)"
                          >
                            {val.toFixed(1)}
                          </text>
                        ) : null}
                      </g>
                    );
                  })}
                  {plot.showZero && (
                    <line
                      x1={plot.padL}
                      y1={plot.zeroY}
                      x2={plot.W - plot.padR}
                      y2={plot.zeroY}
                      stroke="var(--border-strong)"
                      strokeWidth="0.9"
                    />
                  )}

                  {/* Disturbance trace */}
                  {plot.distPath && (
                    <path
                      d={plot.distPath}
                      fill="none"
                      stroke="#d97706"
                      strokeWidth="1.25"
                      strokeOpacity="0.8"
                    />
                  )}
                  {/* Reference setpoint dashed trace */}
                  {plot.refPath && (
                    <path
                      d={plot.refPath}
                      fill="none"
                      stroke="#64748b"
                      strokeWidth="1.4"
                      strokeDasharray="4 3"
                    />
                  )}
                  {/* Live plant output trace */}
                  {plot.outPath && (
                    <path
                      d={plot.outPath}
                      fill="none"
                      stroke="var(--accent)"
                      strokeWidth="2.1"
                      strokeLinejoin="round"
                    />
                  )}

                  {/* Time ticks */}
                  <text
                    x={plot.padL}
                    y={plot.H - 4}
                    fontSize="9"
                    fontFamily="var(--font-mono)"
                    fill="var(--text-muted)"
                  >
                    {plot.tMin.toFixed(1)}s
                  </text>
                  <text
                    x={plot.W - plot.padR}
                    y={plot.H - 4}
                    textAnchor="end"
                    fontSize="9"
                    fontFamily="var(--font-mono)"
                    fill="var(--text-muted)"
                  >
                    {plot.tMax.toFixed(1)}s
                  </text>
                </svg>
              </div>

              {/* Real-Time Control & Disturbance Panel */}
              <div className="lg:col-span-4 flex flex-col justify-between gap-2 overflow-y-auto rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2">
                <div className="space-y-2">
                  <SmoothSlider
                    label="Setpoint (r)"
                    value={controls.setpoint}
                    min={-10}
                    max={20}
                    step={0.5}
                    onChange={(v) => onUpdateControls({ setpoint: v })}
                  />
                  <SmoothSlider
                    label="Load Disturbance (d)"
                    value={controls.disturbanceBias}
                    min={-10}
                    max={10}
                    step={0.25}
                    onChange={(v) => onUpdateControls({ disturbanceBias: v })}
                  />
                </div>

                {/* One-click real-time disturbance injection buttons */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[10px] font-medium text-[var(--text-muted)]">
                    <span className="inline-flex items-center gap-1">
                      <Zap className="h-3 w-3 text-amber-500" />
                      Inject Disturbance
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateControls({ noiseAmp: controls.noiseAmp > 0 ? 0 : 1.2 })
                      }
                      className={cn(
                        'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] cursor-pointer transition-colors',
                        controls.noiseAmp > 0
                          ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 font-semibold'
                          : 'hover:bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                      )}
                    >
                      <Waves className="h-2.5 w-2.5" />
                      Noise {controls.noiseAmp > 0 ? 'ON' : 'OFF'}
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    <motion.button
                      type="button"
                      whileHover={{ y: -1 }}
                      whileTap={{ scale: 0.94 }}
                      transition={SPRING_SNAPPY}
                      onClick={() => onInjectDisturbance(6, 0.35, '+6 Spike')}
                      className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] py-1 text-[10.5px] font-mono font-medium text-[var(--text-primary)] hover:border-amber-500/50 hover:text-amber-600 dark:hover:text-amber-400 cursor-pointer"
                    >
                      +6 Spike
                    </motion.button>
                    <motion.button
                      type="button"
                      whileHover={{ y: -1 }}
                      whileTap={{ scale: 0.94 }}
                      transition={SPRING_SNAPPY}
                      onClick={() => onInjectDisturbance(-6, 0.35, '-6 Drop')}
                      className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] py-1 text-[10.5px] font-mono font-medium text-[var(--text-primary)] hover:border-amber-500/50 hover:text-amber-600 dark:hover:text-amber-400 cursor-pointer"
                    >
                      -6 Drop
                    </motion.button>
                    <motion.button
                      type="button"
                      whileHover={{ y: -1 }}
                      whileTap={{ scale: 0.94 }}
                      transition={SPRING_SNAPPY}
                      onClick={() => onInjectDisturbance(3.5, 1.4, 'Load +3.5')}
                      className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] py-1 text-[10.5px] font-mono font-medium text-[var(--text-primary)] hover:border-amber-500/50 hover:text-amber-600 dark:hover:text-amber-400 cursor-pointer"
                    >
                      Load +3.5
                    </motion.button>
                  </div>
                </div>

                {/* Quick frame note input */}
                <Input
                  placeholder="Optional frame note before Capture…"
                  value={frameNote}
                  onChange={(e) => setFrameNote(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      onCaptureFrame(undefined, frameNote.trim());
                      setFrameNote('');
                    }
                  }}
                  className="h-7 text-[11px]"
                />
              </div>
            </motion.div>
          ) : (
            <motion.div
              key="live-frames"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16, ease: EASE_APPLE }}
              className="flex h-full flex-col gap-2"
            >
              <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                <span>
                  {frames.length === 0
                    ? 'No documented frames yet. Click "Capture Frame" while running to snapshot system state.'
                    : `${frames.length} documented frame${frames.length > 1 ? 's' : ''} captured`}
                </span>
                {frames.length > 0 && (
                  <div className="flex items-center gap-1.5">
                    <Button variant="ghost" size="xs" onClick={handleExportCsv}>
                      <Download className="h-3 w-3" />
                      <span>CSV</span>
                    </Button>
                    <Button variant="ghost" size="xs" onClick={handleExportJson}>
                      <Download className="h-3 w-3" />
                      <span>JSON</span>
                    </Button>
                    <Button variant="danger" size="xs" onClick={onClearFrames}>
                      <Trash2 className="h-3 w-3" />
                      <span>Clear</span>
                    </Button>
                  </div>
                )}
              </div>

              {frames.length > 0 && (
                <div className="flex-1 overflow-y-auto pr-1">
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
                    {frames.map((f) => {
                      const vals = f.sparkline.map((s) => s.output);
                      const refs = f.sparkline.map((s) => s.ref);
                      const mn = Math.min(...vals, ...refs, 0);
                      const mx = Math.max(...vals, ...refs, 1);
                      const span = Math.max(1e-4, mx - mn);
                      const pts = f.sparkline
                        .map((s, i) => {
                          const x = (i / Math.max(1, f.sparkline.length - 1)) * 100;
                          const y = 26 - ((s.output - mn) / span) * 22;
                          return `${x.toFixed(1)},${y.toFixed(1)}`;
                        })
                        .join(' ');
                      const refPts = f.sparkline
                        .map((s, i) => {
                          const x = (i / Math.max(1, f.sparkline.length - 1)) * 100;
                          const y = 26 - ((s.ref - mn) / span) * 22;
                          return `${x.toFixed(1)},${y.toFixed(1)}`;
                        })
                        .join(' ');
                      return (
                        <motion.div
                          key={f.id}
                          layout
                          initial={{ opacity: 0, scale: 0.96, y: 6 }}
                          animate={{ opacity: 1, scale: 1, y: 0 }}
                          exit={{ opacity: 0, scale: 0.94 }}
                          whileHover={{ y: -2 }}
                          transition={SPRING_SNAPPY}
                          className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2.5 space-y-1.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-primary)]">
                                <span>{f.label}</span>
                                <span className="font-mono text-[10px] font-normal text-[var(--text-muted)]">
                                  t={f.simTime.toFixed(2)}s
                                </span>
                              </div>
                              <div className="font-mono text-[10px] tabular-nums text-[var(--text-secondary)]">
                                r={formatNum(f.setpoint, 2)} · y={formatNum(f.output, 2)} · d={formatNum(f.disturbance, 2)}
                              </div>
                            </div>
                            <button
                              type="button"
                              aria-label={`Delete ${f.label}`}
                              onClick={() => onDeleteFrame(f.id)}
                              className="rounded p-0.5 text-[var(--text-muted)] hover:text-rose-500 cursor-pointer"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>

                          <svg viewBox="0 0 100 28" className="h-7 w-full rounded bg-[var(--bg-surface)] px-0.5">
                            <polyline
                              fill="none"
                              stroke="#64748b"
                              strokeWidth="0.9"
                              strokeDasharray="2.5 2"
                              points={refPts}
                            />
                            <polyline fill="none" stroke="var(--accent)" strokeWidth="1.6" points={pts} />
                          </svg>

                          <input
                            type="text"
                            value={f.note}
                            placeholder="Add observation note…"
                            onChange={(e) => onUpdateFrameNote(f.id, e.target.value)}
                            className="w-full rounded border border-transparent bg-transparent px-1 py-0.5 text-[10.5px] text-[var(--text-secondary)] placeholder:text-[var(--text-muted)] hover:border-[var(--border-hairline)] focus:border-[var(--accent)] focus:bg-[var(--bg-surface)] focus:outline-none"
                          />
                        </motion.div>
                      );
                    })}
                  </div>
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
