import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { EASE_APPLE, SPRING_SNAPPY } from './MotionPrimitives';

const BOOT_PHASES = [
  { at: 0, label: 'Initializing 57 functional blocks…', pct: 24 },
  { at: 380, label: 'Loading RK4 solver & matrix engine…', pct: 68 },
  { at: 780, label: 'Compiling default control loop…', pct: 94 },
  { at: 1080, label: 'Workspace ready', pct: 100 },
];

/**
 * Full-viewport entrance loading screen featuring an animated closed-loop
 * step-response curve rising past its setpoint and settling at steady state.
 */
export function SplashLoader({
  visible,
  onComplete,
}: {
  visible: boolean;
  onComplete: () => void;
}) {
  const [phaseIdx, setPhaseIdx] = useState(0);

  useEffect(() => {
    if (!visible) return;
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (reduced) {
      const t = window.setTimeout(onComplete, 180);
      return () => window.clearTimeout(t);
    }

    const timers: number[] = [];
    for (let i = 1; i < BOOT_PHASES.length; i++) {
      timers.push(window.setTimeout(() => setPhaseIdx(i), BOOT_PHASES[i].at));
    }
    timers.push(window.setTimeout(onComplete, 1340));

    return () => {
      for (const id of timers) window.clearTimeout(id);
    };
  }, [visible, onComplete]);

  const phase = BOOT_PHASES[phaseIdx];

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key="csd-splash"
          data-testid="splash-loader"
          role="status"
          aria-live="polite"
          aria-label="Loading Control Systems Designer"
          initial={{ opacity: 1 }}
          exit={{
            opacity: 0,
            scale: 1.025,
            filter: 'blur(6px)',
            transition: { duration: 0.42, ease: EASE_APPLE },
          }}
          className="fixed inset-0 z-[100] flex flex-col items-center justify-center overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]"
          style={{
            backgroundImage: 'radial-gradient(var(--grid-dot) 1px, transparent 1px)',
            backgroundSize: '24px 24px',
          }}
        >
          {/* Ambient radial glow centered behind emblem */}
          <motion.div
            aria-hidden="true"
            initial={{ opacity: 0, scale: 0.85 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.8, ease: EASE_APPLE }}
            className="pointer-events-none absolute h-[380px] w-[380px] rounded-full"
            style={{
              background:
                'radial-gradient(circle, color-mix(in srgb, var(--accent) 16%, transparent) 0%, transparent 70%)',
            }}
          />

          <motion.div
            initial={{ opacity: 0, y: 14, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.45, ease: EASE_APPLE }}
            className="relative flex flex-col items-center gap-6 px-6"
          >
            {/* Animated step-response emblem tile */}
            <div className="liquid-glass relative flex h-24 w-24 items-center justify-center rounded-3xl shadow-lg">
              <svg
                width="68"
                height="68"
                viewBox="0 0 68 68"
                fill="none"
                aria-hidden="true"
                className="overflow-visible"
              >
                {/* Reference setpoint dashed line */}
                <motion.line
                  x1="6"
                  y1="26"
                  x2="62"
                  y2="26"
                  stroke="var(--text-muted)"
                  strokeWidth="1.25"
                  strokeDasharray="3.5 3.5"
                  strokeOpacity="0.65"
                  initial={{ pathLength: 0, opacity: 0 }}
                  animate={{ pathLength: 1, opacity: 1 }}
                  transition={{ duration: 0.45, ease: EASE_APPLE }}
                />

                {/* Baseline axis */}
                <line
                  x1="6"
                  y1="52"
                  x2="62"
                  y2="52"
                  stroke="var(--border-strong)"
                  strokeWidth="1.25"
                  strokeLinecap="round"
                />

                {/* Underdamped step-response trajectory */}
                <motion.path
                  d="M 8 52 C 16 52, 18 14, 28 14 C 35 14, 37 31, 45 27 C 50 25, 54 26, 60 26"
                  stroke="var(--accent)"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  initial={{ pathLength: 0, opacity: 0.3 }}
                  animate={{ pathLength: 1, opacity: 1 }}
                  transition={{ duration: 0.92, delay: 0.08, ease: EASE_APPLE }}
                />

                {/* Overshoot peak marker dot */}
                <motion.circle
                  cx="28"
                  cy="14"
                  r="4"
                  fill="var(--accent)"
                  stroke="var(--bg-surface)"
                  strokeWidth="2"
                  initial={{ scale: 0, opacity: 0 }}
                  animate={{ scale: [0, 1.35, 1], opacity: 1 }}
                  transition={{ duration: 0.42, delay: 0.44, ease: EASE_APPLE }}
                />

                {/* Steady-state tracking dot */}
                <motion.circle
                  cx="60"
                  cy="26"
                  r="3"
                  fill="#0d9488"
                  stroke="var(--bg-surface)"
                  strokeWidth="1.5"
                  initial={{ scale: 0, opacity: 0 }}
                  animate={{ scale: [0, 1.25, 1], opacity: 1 }}
                  transition={{ duration: 0.35, delay: 0.88, ease: EASE_APPLE }}
                />
              </svg>
            </div>

            {/* Brand typography */}
            <div className="text-center space-y-1.5">
              <motion.h1
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.4, delay: 0.14, ease: EASE_APPLE }}
                className="text-xl font-semibold tracking-[-0.02em] text-[var(--text-primary)]"
              >
                Control Systems Designer
              </motion.h1>
              <motion.p
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.4, delay: 0.24, ease: EASE_APPLE }}
                className="text-xs text-[var(--text-muted)]"
              >
                Modeling · Simulation · Frequency Analysis · Compilation
              </motion.p>
            </div>

            {/* Smooth progress track + status text */}
            <div className="w-[320px] space-y-2">
              <div className="h-[3px] w-full overflow-hidden rounded-full bg-[var(--border-hairline)]">
                <motion.div
                  className="h-full rounded-full bg-[var(--accent)]"
                  initial={{ width: '6%' }}
                  animate={{ width: `${phase.pct}%` }}
                  transition={{ duration: 0.38, ease: EASE_APPLE }}
                />
              </div>

              <div className="flex items-center justify-between text-[11px] font-mono text-[var(--text-muted)] h-4">
                <AnimatePresence mode="wait">
                  <motion.span
                    key={phaseIdx}
                    initial={{ opacity: 0, y: 3 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -3 }}
                    transition={SPRING_SNAPPY}
                    className="truncate pr-2"
                  >
                    {phase.label}
                  </motion.span>
                </AnimatePresence>
                <span className="tabular-nums shrink-0">{phase.pct}%</span>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
