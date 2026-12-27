import React, { useState } from 'react';
import { motion } from 'framer-motion';
import * as SliderPrimitive from '@radix-ui/react-slider';
import { cn, formatNum } from '../../lib/utils';

export const EASE_APPLE: [number, number, number, number] = [0.16, 1, 0.3, 1];
export const SPRING_SNAPPY = { type: 'spring' as const, stiffness: 460, damping: 34, mass: 0.7 };
export const SPRING_SOFT = { type: 'spring' as const, stiffness: 320, damping: 28, mass: 0.85 };
export const SPRING_CARD = { type: 'spring' as const, stiffness: 380, damping: 28, mass: 0.75 };

/**
 * Razor-thin indeterminate progress bar anchored under the top header.
 */
export function LoadingBar({ active }: { active: boolean }) {
  if (!active) return null;
  return (
    <div
      role="progressbar"
      aria-label="Simulation running"
      aria-busy="true"
      className="pointer-events-none fixed left-0 right-0 top-[49px] z-50 h-[2px] overflow-hidden bg-[var(--accent-soft)]"
    >
      <div className="loading-bar-track h-full w-1/2 rounded-full bg-[var(--accent)]" />
    </div>
  );
}

/**
 * Geometry-matched shimmer skeleton block.
 */
export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('skeleton-shimmer rounded-md', className)} aria-hidden="true" />;
}

export function PlotSkeleton({ height = 190 }: { height?: number }) {
  return (
    <div
      aria-label="Loading plot data"
      aria-busy="true"
      className="w-full space-y-2.5 p-1"
      style={{ height }}
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-3 w-20" />
        </div>
        <div className="flex items-center gap-2">
          <Skeleton className="h-3 w-10" />
          <Skeleton className="h-3 w-10" />
        </div>
      </div>
      <div className="relative h-[calc(100%-26px)] w-full rounded-lg border border-[var(--border-hairline)] overflow-hidden">
        <Skeleton className="h-full w-full rounded-none opacity-45" />
        <div className="pointer-events-none absolute inset-x-4 bottom-6 h-px bg-[var(--border-strong)]/60" />
        <div className="pointer-events-none absolute inset-x-4 top-1/2 h-px bg-[var(--border-strong)]/40" />
      </div>
    </div>
  );
}

export function MetricsSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-x-6 gap-y-3 py-2 px-1" aria-busy="true">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="border-b border-[var(--border-hairline)] pb-2 space-y-1.5">
          <Skeleton className="h-2.5 w-20" />
          <Skeleton className="h-5 w-16" />
        </div>
      ))}
    </div>
  );
}

export function TableSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-2.5 py-2" aria-busy="true">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="grid grid-cols-6 gap-4 items-center py-1.5 border-b border-[var(--border-hairline)]">
          <Skeleton className="h-3.5 w-24" />
          <Skeleton className="h-3.5 w-28" />
          <Skeleton className="h-3.5 w-12 ml-auto" />
          <Skeleton className="h-3.5 w-12 ml-auto" />
          <Skeleton className="h-3.5 w-12 ml-auto" />
          <Skeleton className="h-3.5 w-12 ml-auto" />
        </div>
      ))}
    </div>
  );
}

export function CardSkeleton({
  lines = 4,
  className,
}: {
  lines?: number;
  className?: string;
}) {
  return (
    <div
      aria-busy="true"
      className={cn(
        'rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 space-y-3',
        className
      )}
    >
      <Skeleton className="h-4 w-36" />
      <div className="space-y-2">
        {Array.from({ length: lines }).map((_, i) => (
          <Skeleton
            key={i}
            className={cn('h-3.5', i === 0 ? 'w-full' : i === lines - 1 ? 'w-3/5' : 'w-5/6')}
          />
        ))}
      </div>
    </div>
  );
}

export function PanelSkeleton({ items = 5 }: { items?: number }) {
  return (
    <div aria-busy="true" className="space-y-2 p-1">
      {Array.from({ length: items }).map((_, i) => (
        <div
          key={i}
          className="rounded-lg border border-[var(--border-hairline)] px-2.5 py-2 space-y-1.5"
        >
          <Skeleton className="h-3.5 w-3/4" />
          <Skeleton className="h-2.5 w-1/2" />
        </div>
      ))}
    </div>
  );
}

/**
 * Interactive card wrapper with Framer Motion spring lift, press detent,
 * and cursor-tracking radial spotlight glow on both surface and border rim.
 */
export function SpringCard({
  children,
  className,
  delay = 0,
  interactive = true,
}: {
  children: React.ReactNode;
  className?: string;
  delay?: number;
  interactive?: boolean;
}) {
  const [spot, setSpot] = useState<{ x: number; y: number; active: boolean }>({
    x: 0,
    y: 0,
    active: false,
  });

  return (
    <motion.div
      initial={{ opacity: 0, y: 12, scale: 0.992 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      whileHover={interactive ? { y: -2.5, scale: 1.003 } : undefined}
      whileTap={interactive ? { scale: 0.996 } : undefined}
      transition={{
        opacity: { duration: 0.28, delay, ease: EASE_APPLE },
        y: { ...SPRING_CARD, delay },
        scale: SPRING_CARD,
      }}
      onMouseMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        setSpot({ x: e.clientX - rect.left, y: e.clientY - rect.top, active: true });
      }}
      onMouseLeave={() => setSpot((s) => ({ ...s, active: false }))}
      className={cn(
        'group/card relative overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] transition-[border-color,box-shadow] duration-200 hover:border-[var(--border-strong)] hover:shadow-[0_10px_28px_-12px_rgba(0,0,0,0.12)] dark:hover:shadow-[0_12px_32px_-12px_rgba(0,0,0,0.55)]',
        className
      )}
    >
      {/* Subtle surface spotlight */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-px rounded-xl transition-opacity duration-300"
        style={{
          opacity: spot.active ? 1 : 0,
          background: `radial-gradient(300px circle at ${spot.x}px ${spot.y}px, color-mix(in srgb, var(--accent) 8%, transparent), transparent 72%)`,
        }}
      />
      {/* Crisp illuminated border rim following cursor */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-xl transition-opacity duration-300"
        style={{
          opacity: spot.active ? 1 : 0,
          boxShadow: `inset 0 0 0 1px color-mix(in srgb, var(--accent) 24%, transparent)`,
          maskImage: `radial-gradient(220px circle at ${spot.x}px ${spot.y}px, black, transparent 70%)`,
          WebkitMaskImage: `radial-gradient(220px circle at ${spot.x}px ${spot.y}px, black, transparent 70%)`,
        }}
      />
      <div className="relative z-10">{children}</div>
    </motion.div>
  );
}

/**
 * Spring-animated interactive button/row wrapper for micro-interactions.
 */
export function SpringInteractive({
  children,
  className,
  onClick,
}: {
  children: React.ReactNode;
  className?: string;
  onClick?: () => void;
}) {
  return (
    <motion.div
      whileHover={{ y: -1, scale: 1.008 }}
      whileTap={{ scale: 0.985 }}
      transition={SPRING_SNAPPY}
      onClick={onClick}
      className={className}
    >
      {children}
    </motion.div>
  );
}

/**
 * Apple-inspired smooth tactile slider backed by Radix UI Slider.
 */
export function SmoothSlider({
  label,
  value,
  min,
  max,
  step = 0.05,
  unit,
  onChange,
  onCommit,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (val: number) => void;
  onCommit?: (val: number) => void;
}) {
  const clamped = Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));
  return (
    <div className="group space-y-1.5">
      <div className="flex items-center justify-between text-[11px]">
        <span className="font-medium text-[var(--text-secondary)] transition-colors group-hover:text-[var(--text-primary)]">
          {label}
        </span>
        <span className="font-mono tabular-nums text-[var(--text-primary)]">
          {formatNum(value, 3)}
          {unit ? ` ${unit}` : ''}
        </span>
      </div>
      <SliderPrimitive.Root
        min={min}
        max={max}
        step={step}
        value={[clamped]}
        onValueChange={([v]) => onChange(v)}
        onValueCommit={([v]) => onCommit?.(v)}
        className="relative flex h-4 w-full touch-none select-none items-center cursor-pointer"
      >
        <SliderPrimitive.Track className="relative h-1 w-full grow overflow-hidden rounded-full bg-[var(--bg-subtle)] transition-all duration-150 group-hover:h-1.5">
          <SliderPrimitive.Range className="absolute h-full rounded-full bg-[var(--accent)]" />
        </SliderPrimitive.Track>
        <SliderPrimitive.Thumb
          aria-label={label}
          className="block h-3.5 w-3.5 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-sm transition-transform duration-150 hover:scale-125 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/40 active:scale-110"
        />
      </SliderPrimitive.Root>
    </div>
  );
}
