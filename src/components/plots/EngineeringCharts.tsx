import React, { useMemo, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import type { Complex, FrequencyPoint, RootLocusBranch } from '../../types/control';
import { downloadTextFile, formatNum } from '../../lib/utils';

export interface SeriesLine {
  id: string;
  label: string;
  color: string;
  values: number[];
  dashed?: boolean;
  strokeWidth?: number;
}

function niceTicks(min: number, max: number, count = 5): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0, 1];
  if (Math.abs(max - min) < 1e-12) {
    return [min - 1, min, min + 1];
  }
  const span = max - min;
  const rawStep = span / Math.max(1, count - 1);
  const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const norm = rawStep / mag;
  let step = mag;
  if (norm > 5) step = 10 * mag;
  else if (norm > 2) step = 5 * mag;
  else if (norm > 1) step = 2 * mag;

  const start = Math.floor(min / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= max + step * 0.5; v += step) {
    ticks.push(Number(v.toPrecision(6)));
    if (ticks.length > 12) break;
  }
  return ticks;
}

export function exportSvgAsPng(svgEl: SVGSVGElement | null, filename: string) {
  if (!svgEl) return;
  const serializer = new XMLSerializer();
  const rect = svgEl.getBoundingClientRect();
  const clone = svgEl.cloneNode(true) as SVGSVGElement;
  const w = Math.max(600, Math.round(rect.width) * 2);
  const h = Math.max(300, Math.round(rect.height) * 2);
  clone.setAttribute('width', String(w));
  clone.setAttribute('height', String(h));
  const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg-surface').trim() || '#ffffff';
  const bgRect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  bgRect.setAttribute('width', '100%');
  bgRect.setAttribute('height', '100%');
  bgRect.setAttribute('fill', bg);
  clone.insertBefore(bgRect, clone.firstChild);
  const source = serializer.serializeToString(clone);
  const blob = new Blob([source], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const img = new Image();
  img.onload = () => {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.drawImage(img, 0, 0, w, h);
      const a = document.createElement('a');
      a.download = filename;
      a.href = canvas.toDataURL('image/png');
      a.click();
    }
    URL.revokeObjectURL(url);
  };
  img.src = url;
}

// ---------------------------------------------------------------------------
// 1. Time-Series Interactive Plot
// ---------------------------------------------------------------------------

export function TimeSeriesPlot({
  time,
  series,
  xLabel = 'Time (s)',
  yLabel = 'Amplitude',
  height = 220,
  title,
  allowExport = false,
  exportName = 'simulation_plot',
}: {
  time: number[];
  series: SeriesLine[];
  xLabel?: string;
  yLabel?: string;
  height?: number;
  title?: string;
  allowExport?: boolean;
  exportName?: string;
}) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const width = 960;
  const pad = { top: 20, right: 24, bottom: 34, left: 54 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const { xMin, xMax, yMin, yMax, xTicks, yTicks } = useMemo(() => {
    const t0 = time[0] ?? 0;
    const t1 = time[time.length - 1] ?? 1;
    let mn = Infinity;
    let mx = -Infinity;
    for (const s of series) {
      for (const v of s.values) {
        if (Number.isFinite(v)) {
          if (v < mn) mn = v;
          if (v > mx) mx = v;
        }
      }
    }
    if (!Number.isFinite(mn) || !Number.isFinite(mx)) {
      mn = 0;
      mx = 1;
    }
    if (Math.abs(mx - mn) < 1e-6) {
      mn -= 0.5;
      mx += 0.5;
    } else {
      const margin = (mx - mn) * 0.1;
      mn -= margin;
      mx += margin;
    }
    return {
      xMin: t0,
      xMax: Math.max(t0 + 1e-6, t1),
      yMin: mn,
      yMax: mx,
      xTicks: niceTicks(t0, t1, 6),
      yTicks: niceTicks(mn, mx, 5),
    };
  }, [time, series]);

  const toX = (t: number) => pad.left + ((t - xMin) / (xMax - xMin)) * plotW;
  const toY = (y: number) => pad.top + plotH - ((y - yMin) / (yMax - yMin)) * plotH;

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (time.length < 2) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * width;
    const tHover = xMin + ((relX - pad.left) / plotW) * (xMax - xMin);
    if (tHover < xMin || tHover > xMax) {
      setHoverIdx(null);
      return;
    }
    // Binary search nearest time index
    let lo = 0;
    let hi = time.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (time[mid] < tHover) lo = mid + 1;
      else hi = mid;
    }
    setHoverIdx(lo);
  };

  const handleExportCsv = () => {
    const header = ['time_s', ...series.map((s) => s.label.replace(/,/g, '_'))].join(',');
    const rows = time.map((t, i) => [t, ...series.map((s) => s.values[i] ?? '')].join(','));
    downloadTextFile(`${exportName}.csv`, [header, ...rows].join('\n'), 'text/csv');
  };

  return (
    <div className="w-full">
      {(title || allowExport || series.length > 0) && (
        <div className="mb-1.5 flex items-center justify-between gap-3 px-1">
          <div className="flex items-center gap-3 min-w-0 flex-wrap">
            {title && <span className="text-xs font-semibold text-[var(--text-primary)]">{title}</span>}
            <div className="flex items-center gap-3 flex-wrap">
              {series.map((s) => (
                <div key={s.id} className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
                  <span
                    className="inline-block h-[2px] w-3.5 rounded-full"
                    style={{
                      backgroundColor: s.color,
                      borderTop: s.dashed ? `2px dashed ${s.color}` : undefined,
                    }}
                  />
                  <span className="truncate max-w-[140px]">{s.label}</span>
                  {hoverIdx !== null && (
                    <span className="font-mono tabular-nums text-[var(--text-primary)]">
                      {formatNum(s.values[hoverIdx], 3)}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {hoverIdx !== null && (
              <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                t = {formatNum(time[hoverIdx], 3)} s
              </span>
            )}
            {allowExport && (
              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
                  aria-label="Export CSV"
                >
                  <Download className="h-3 w-3" />
                  <span>CSV</span>
                </button>
                <button
                  type="button"
                  onClick={() => exportSvgAsPng(svgRef.current, `${exportName}.png`)}
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
                  aria-label="Export PNG"
                >
                  <Download className="h-3 w-3" />
                  <span>PNG</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      <svg
        ref={svgRef}
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto select-none cursor-crosshair"
        style={{ maxHeight: `${height}px` }}
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setHoverIdx(null)}
      >
        {/* Grid lines */}
        {yTicks.map((tv) => (
          <g key={`y-${tv}`}>
            <line
              x1={pad.left}
              x2={width - pad.right}
              y1={toY(tv)}
              y2={toY(tv)}
              stroke="var(--border-hairline)"
              strokeWidth={1}
            />
            <text
              x={pad.left - 8}
              y={toY(tv) + 3.5}
              textAnchor="end"
              fontSize="10"
              fill="var(--text-muted)"
              fontFamily="var(--font-mono)"
            >
              {formatNum(tv, 2)}
            </text>
          </g>
        ))}

        {xTicks.map((tv) => (
          <g key={`x-${tv}`}>
            <line
              x1={toX(tv)}
              x2={toX(tv)}
              y1={pad.top}
              y2={pad.top + plotH}
              stroke="var(--border-hairline)"
              strokeWidth={1}
              strokeDasharray="2 3"
            />
            <text
              x={toX(tv)}
              y={pad.top + plotH + 14}
              textAnchor="middle"
              fontSize="10"
              fill="var(--text-muted)"
              fontFamily="var(--font-mono)"
            >
              {formatNum(tv, 2)}
            </text>
          </g>
        ))}

        {/* Axis labels */}
        <text
          x={pad.left + plotW / 2}
          y={height - 4}
          textAnchor="middle"
          fontSize="10"
          fill="var(--text-secondary)"
        >
          {xLabel}
        </text>
        <text
          x={12}
          y={pad.top + plotH / 2}
          textAnchor="middle"
          fontSize="10"
          fill="var(--text-secondary)"
          transform={`rotate(-90 12 ${pad.top + plotH / 2})`}
        >
          {yLabel}
        </text>

        {/* Zero line if inside range */}
        {yMin < 0 && yMax > 0 && (
          <line
            x1={pad.left}
            x2={width - pad.right}
            y1={toY(0)}
            y2={toY(0)}
            stroke="var(--border-strong)"
            strokeWidth={1}
          />
        )}

        {/* Frame */}
        <rect
          x={pad.left}
          y={pad.top}
          width={plotW}
          height={plotH}
          fill="none"
          stroke="var(--border-hairline)"
          strokeWidth={1}
        />

        {/* Traces */}
        {series.map((s) => {
          const pts = s.values
            .map((v, i) => (Number.isFinite(v) && i < time.length ? `${toX(time[i]).toFixed(1)},${toY(v).toFixed(1)}` : null))
            .filter(Boolean)
            .join(' ');
          return (
            <polyline
              key={s.id}
              fill="none"
              stroke={s.color}
              strokeWidth={s.strokeWidth ?? 1.9}
              strokeDasharray={s.dashed ? '5 4' : undefined}
              strokeLinejoin="round"
              strokeLinecap="round"
              points={pts}
            />
          );
        })}

        {/* Hover crosshair */}
        {hoverIdx !== null && time[hoverIdx] !== undefined && (
          <g>
            <line
              x1={toX(time[hoverIdx])}
              x2={toX(time[hoverIdx])}
              y1={pad.top}
              y2={pad.top + plotH}
              stroke="var(--text-muted)"
              strokeWidth={1}
              strokeDasharray="3 3"
            />
            {series.map((s) => {
              const v = s.values[hoverIdx];
              if (!Number.isFinite(v)) return null;
              return (
                <circle
                  key={`dot-${s.id}`}
                  cx={toX(time[hoverIdx])}
                  cy={toY(v)}
                  r={3.5}
                  fill={s.color}
                  stroke="var(--bg-surface)"
                  strokeWidth={1.5}
                />
              );
            })}
          </g>
        )}
      </svg>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 2. Bode Plot (Magnitude dB + Phase deg)
// ---------------------------------------------------------------------------

export function BodePlot({
  points,
  gainCrossover,
  phaseCrossover,
  height = 290,
}: {
  points: FrequencyPoint[];
  gainCrossover?: number | null;
  phaseCrossover?: number | null;
  height?: number;
}) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const width = 620;
  const pad = { top: 16, right: 20, bottom: 30, left: 54 };
  const gap = 22;
  const eachH = (height - pad.top - pad.bottom - gap) / 2;
  const plotW = width - pad.left - pad.right;

  const stats = useMemo(() => {
    if (points.length === 0) return null;
    const lwMin = Math.log10(points[0].omega);
    const lwMax = Math.log10(points[points.length - 1].omega);
    const mags = points.map((p) => p.magDb);
    const phases = points.map((p) => p.phaseDeg);
    const mMin = Math.min(...mags, -20);
    const mMax = Math.max(...mags, 20);
    const pMin = Math.min(...phases, -180);
    const pMax = Math.max(...phases, 0);
    const decades: number[] = [];
    for (let d = Math.ceil(lwMin); d <= Math.floor(lwMax); d++) decades.push(d);
    return { lwMin, lwMax, mMin, mMax, pMin, pMax, decades };
  }, [points]);

  if (!stats) {
    return <div className="p-6 text-center text-xs text-[var(--text-muted)]">No frequency data available.</div>;
  }

  const toX = (w: number) => pad.left + ((Math.log10(w) - stats.lwMin) / (stats.lwMax - stats.lwMin || 1)) * plotW;
  const toYMag = (db: number) => pad.top + eachH - ((db - stats.mMin) / (stats.mMax - stats.mMin || 1)) * eachH;
  const pTop = pad.top + eachH + gap;
  const toYPhase = (deg: number) => pTop + eachH - ((deg - stats.pMin) / (stats.pMax - stats.pMin || 1)) * eachH;

  const magPts = points.map((p) => `${toX(p.omega).toFixed(1)},${toYMag(p.magDb).toFixed(1)}`).join(' ');
  const phasePts = points.map((p) => `${toX(p.omega).toFixed(1)},${toYPhase(p.phaseDeg).toFixed(1)}`).join(' ');

  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * width;
    const frac = (relX - pad.left) / plotW;
    if (frac < 0 || frac > 1) return setHoverIdx(null);
    const idx = Math.round(frac * (points.length - 1));
    setHoverIdx(Math.max(0, Math.min(points.length - 1, idx)));
  };

  const hp = hoverIdx !== null ? points[hoverIdx] : null;

  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between text-[11px]">
        <div className="flex items-center gap-3 font-mono tabular-nums text-[var(--text-secondary)]">
          {hp ? (
            <>
              <span>ω = {formatNum(hp.omega, 3)} rad/s</span>
              <span className="text-[var(--accent)]">{formatNum(hp.magDb, 2)} dB</span>
              <span>{formatNum(hp.phaseDeg, 1)}°</span>
            </>
          ) : (
            <span className="font-sans text-[var(--text-muted)]">Hover plot to inspect frequency response</span>
          )}
        </div>
        <button
          type="button"
          onClick={() => exportSvgAsPng(svgRef.current, 'bode_plot.png')}
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
        >
          <Download className="h-3 w-3" />
          <span>PNG</span>
        </button>
      </div>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto cursor-crosshair select-none"
        onMouseMove={onMove}
        onMouseLeave={() => setHoverIdx(null)}
      >
        {/* Magnitude subplot */}
        {niceTicks(stats.mMin, stats.mMax, 4).map((tv) => (
          <g key={`m-${tv}`}>
            <line x1={pad.left} x2={width - pad.right} y1={toYMag(tv)} y2={toYMag(tv)} stroke="var(--border-hairline)" />
            <text x={pad.left - 8} y={toYMag(tv) + 3.5} textAnchor="end" fontSize="9.5" fill="var(--text-muted)" fontFamily="var(--font-mono)">
              {formatNum(tv, 1)}
            </text>
          </g>
        ))}
        {/* 0 dB line */}
        {stats.mMin < 0 && stats.mMax > 0 && (
          <line x1={pad.left} x2={width - pad.right} y1={toYMag(0)} y2={toYMag(0)} stroke="var(--border-strong)" strokeDasharray="4 3" />
        )}
        {/* Phase subplot */}
        {niceTicks(stats.pMin, stats.pMax, 4).map((tv) => (
          <g key={`p-${tv}`}>
            <line x1={pad.left} x2={width - pad.right} y1={toYPhase(tv)} y2={toYPhase(tv)} stroke="var(--border-hairline)" />
            <text x={pad.left - 8} y={toYPhase(tv) + 3.5} textAnchor="end" fontSize="9.5" fill="var(--text-muted)" fontFamily="var(--font-mono)">
              {formatNum(tv, 0)}°
            </text>
          </g>
        ))}
        {/* -180 deg reference */}
        {stats.pMin <= -180 && stats.pMax >= -180 && (
          <line x1={pad.left} x2={width - pad.right} y1={toYPhase(-180)} y2={toYPhase(-180)} stroke="#e11d48" strokeOpacity={0.5} strokeDasharray="4 3" />
        )}
        {/* Decade grid */}
        {stats.decades.map((d) => {
          const x = toX(Math.pow(10, d));
          return (
            <g key={`d-${d}`}>
              <line x1={x} x2={x} y1={pad.top} y2={pad.top + eachH} stroke="var(--border-hairline)" strokeDasharray="2 3" />
              <line x1={x} x2={x} y1={pTop} y2={pTop + eachH} stroke="var(--border-hairline)" strokeDasharray="2 3" />
              <text x={x} y={height - 10} textAnchor="middle" fontSize="9.5" fill="var(--text-muted)" fontFamily="var(--font-mono)">
                10^{d}
              </text>
            </g>
          );
        })}
        <text x={pad.left + plotW / 2} y={height - 1} textAnchor="middle" fontSize="9.5" fill="var(--text-secondary)">
          Frequency ω (rad/s)
        </text>
        <text x={11} y={pad.top + eachH / 2} textAnchor="middle" fontSize="9.5" fill="var(--text-secondary)" transform={`rotate(-90 11 ${pad.top + eachH / 2})`}>
          Mag (dB)
        </text>
        <text x={11} y={pTop + eachH / 2} textAnchor="middle" fontSize="9.5" fill="var(--text-secondary)" transform={`rotate(-90 11 ${pTop + eachH / 2})`}>
          Phase (deg)
        </text>

        <rect x={pad.left} y={pad.top} width={plotW} height={eachH} fill="none" stroke="var(--border-hairline)" />
        <rect x={pad.left} y={pTop} width={plotW} height={eachH} fill="none" stroke="var(--border-hairline)" />

        <polyline fill="none" stroke="var(--accent)" strokeWidth={1.9} points={magPts} />
        <polyline fill="none" stroke="#0d9488" strokeWidth={1.9} points={phasePts} />

        {gainCrossover && gainCrossover >= points[0].omega && gainCrossover <= points[points.length - 1].omega && (
          <line x1={toX(gainCrossover)} x2={toX(gainCrossover)} y1={pad.top} y2={pTop + eachH} stroke="var(--accent)" strokeOpacity={0.35} strokeDasharray="3 3" />
        )}
        {phaseCrossover && phaseCrossover >= points[0].omega && phaseCrossover <= points[points.length - 1].omega && (
          <line x1={toX(phaseCrossover)} x2={toX(phaseCrossover)} y1={pad.top} y2={pTop + eachH} stroke="#e11d48" strokeOpacity={0.35} strokeDasharray="3 3" />
        )}

        {hp && (
          <g>
            <line x1={toX(hp.omega)} x2={toX(hp.omega)} y1={pad.top} y2={pTop + eachH} stroke="var(--text-muted)" strokeDasharray="2 2" />
            <circle cx={toX(hp.omega)} cy={toYMag(hp.magDb)} r={3.5} fill="var(--accent)" stroke="var(--bg-surface)" strokeWidth={1.5} />
            <circle cx={toX(hp.omega)} cy={toYPhase(hp.phaseDeg)} r={3.5} fill="#0d9488" stroke="var(--bg-surface)" strokeWidth={1.5} />
          </g>
        )}
      </svg>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 3. Nyquist Plot
// ---------------------------------------------------------------------------

export function NyquistPlot({
  points,
  height = 260,
}: {
  points: { real: number; imag: number; omega: number }[];
  height?: number;
}) {
  const width = 380;
  const pad = 34;

  const bounds = useMemo(() => {
    const valid = points.filter((p) => Number.isFinite(p.real) && Number.isFinite(p.imag) && Math.abs(p.real) < 1e3 && Math.abs(p.imag) < 1e3);
    let maxAbs = 1.5;
    for (const p of valid) {
      maxAbs = Math.max(maxAbs, Math.abs(p.real), Math.abs(p.imag));
    }
    maxAbs = Math.min(20, maxAbs * 1.15);
    return { valid, lim: maxAbs };
  }, [points]);

  const plotW = width - pad * 2;
  const plotH = height - pad * 2;
  const scale = Math.min(plotW, plotH) / (2 * bounds.lim);
  const cx = width / 2;
  const cy = height / 2;
  const toX = (r: number) => cx + r * scale;
  const toY = (i: number) => cy - i * scale;

  const posPts = bounds.valid.map((p) => `${toX(p.real).toFixed(1)},${toY(p.imag).toFixed(1)}`).join(' ');
  const negPts = bounds.valid.map((p) => `${toX(p.real).toFixed(1)},${toY(-p.imag).toFixed(1)}`).join(' ');

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto select-none">
      <line x1={pad} x2={width - pad} y1={cy} y2={cy} stroke="var(--border-strong)" />
      <line x1={cx} x2={cx} y1={pad} y2={height - pad} stroke="var(--border-strong)" />
      <rect x={pad} y={pad} width={plotW} height={plotH} fill="none" stroke="var(--border-hairline)" />
      <polyline fill="none" stroke="var(--accent)" strokeWidth={1.8} points={posPts} />
      <polyline fill="none" stroke="var(--accent)" strokeOpacity={0.45} strokeWidth={1.4} strokeDasharray="4 3" points={negPts} />
      {/* Critical point (-1, 0) */}
      <g transform={`translate(${toX(-1)}, ${toY(0)})`}>
        <line x1={-5} x2={5} y1={0} y2={0} stroke="#e11d48" strokeWidth={1.8} />
        <line x1={0} x2={0} y1={-5} y2={5} stroke="#e11d48" strokeWidth={1.8} />
        <text x={6} y={-7} fontSize="9.5" fill="#e11d48" fontFamily="var(--font-mono)">−1</text>
      </g>
      <text x={width - pad} y={cy - 6} textAnchor="end" fontSize="9.5" fill="var(--text-muted)">Re</text>
      <text x={cx + 6} y={pad + 10} fontSize="9.5" fill="var(--text-muted)">Im</text>
    </svg>
  );
}

// ---------------------------------------------------------------------------
// 4. Pole-Zero Map & Root Locus
// ---------------------------------------------------------------------------

export function PoleZeroPlot({
  poles,
  zeros,
  domain = 's',
  rootLocus,
  height = 260,
}: {
  poles: Complex[];
  zeros: Complex[];
  domain?: 's' | 'z';
  rootLocus?: RootLocusBranch[];
  height?: number;
}) {
  const width = 380;
  const pad = 34;

  const bounds = useMemo(() => {
    const all: Complex[] = [...poles, ...zeros];
    if (rootLocus) {
      for (const b of rootLocus) {
        for (const p of b.poles) {
          if (Math.abs(p.re) < 40 && Math.abs(p.im) < 40) all.push(p);
        }
      }
    }
    let minR = domain === 'z' ? -1.4 : -6;
    let maxR = domain === 'z' ? 1.4 : 2;
    let maxI = domain === 'z' ? 1.4 : 5;
    for (const p of all) {
      if (Number.isFinite(p.re) && Number.isFinite(p.im)) {
        minR = Math.min(minR, p.re - 1);
        maxR = Math.max(maxR, p.re + 1);
        maxI = Math.max(maxI, Math.abs(p.im) + 1);
      }
    }
    return { minR, maxR, maxI };
  }, [poles, zeros, rootLocus, domain]);

  const plotW = width - pad * 2;
  const plotH = height - pad * 2;
  const toX = (re: number) => pad + ((re - bounds.minR) / (bounds.maxR - bounds.minR || 1)) * plotW;
  const toY = (im: number) => pad + plotH / 2 - (im / (bounds.maxI || 1)) * (plotH / 2);

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto select-none">
      {/* Shaded unstable RHP for s-plane */}
      {domain === 's' && bounds.maxR > 0 && (
        <rect
          x={toX(0)}
          y={pad}
          width={Math.max(0, width - pad - toX(0))}
          height={plotH}
          fill="#e11d48"
          fillOpacity={0.045}
        />
      )}

      {/* Unit circle for z-plane */}
      {domain === 'z' && (
        <ellipse
          cx={toX(0)}
          cy={toY(0)}
          rx={Math.abs(toX(1) - toX(0))}
          ry={Math.abs(toY(1) - toY(0))}
          fill="none"
          stroke="var(--border-strong)"
          strokeDasharray="4 3"
        />
      )}

      <line x1={pad} x2={width - pad} y1={toY(0)} y2={toY(0)} stroke="var(--border-strong)" />
      <line x1={toX(0)} x2={toX(0)} y1={pad} y2={height - pad} stroke="var(--border-strong)" />
      <rect x={pad} y={pad} width={plotW} height={plotH} fill="none" stroke="var(--border-hairline)" />

      {/* Root locus points */}
      {rootLocus &&
        rootLocus.map((br, bi) =>
          br.poles.map((p, pi) => {
            if (Math.abs(p.re) > 40 || Math.abs(p.im) > 40) return null;
            return (
              <circle
                key={`rl-${bi}-${pi}`}
                cx={toX(p.re)}
                cy={toY(p.im)}
                r={1.45}
                fill="var(--accent)"
                fillOpacity={0.35 + (bi / rootLocus.length) * 0.5}
              />
            );
          })
        )}

      {/* Open/Closed-loop zeros */}
      {zeros.map((z, i) => (
        <circle
          key={`z-${i}`}
          cx={toX(z.re)}
          cy={toY(z.im)}
          r={4.5}
          fill="var(--bg-surface)"
          stroke="#0d9488"
          strokeWidth={2}
        />
      ))}

      {/* Poles */}
      {poles.map((p, i) => {
        const unstable = domain === 's' ? p.re > 1e-6 : Math.hypot(p.re, p.im) > 1 + 1e-6;
        const col = unstable ? '#e11d48' : 'var(--accent)';
        const px = toX(p.re);
        const py = toY(p.im);
        return (
          <g key={`p-${i}`} transform={`translate(${px}, ${py})`}>
            <line x1={-4.5} x2={4.5} y1={-4.5} y2={4.5} stroke={col} strokeWidth={2} />
            <line x1={-4.5} x2={4.5} y1={4.5} y2={-4.5} stroke={col} strokeWidth={2} />
          </g>
        );
      })}

      <text x={width - pad - 4} y={toY(0) - 6} textAnchor="end" fontSize="9.5" fill="var(--text-muted)">
        Re ({domain})
      </text>
      <text x={toX(0) + 6} y={pad + 11} fontSize="9.5" fill="var(--text-muted)">
        Im ({domain})
      </text>
    </svg>
  );
}
