import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlignCenterHorizontal,
  AlignHorizontalSpaceBetween,
  Grid3x3,
  Hand,
  Maximize2,
  MousePointer2,
  Redo2,
  StickyNote,
  Trash2,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { BlockNode, ConnectionEdge, ModelDocument, SimulationResult } from '../../types/control';
import { getBlockDef } from '../../engine/blocks';
import { computeWirePath, type WireKind } from '../../engine/routing';
import { cn, formatNum } from '../../lib/utils';
import { Tooltip } from '../ui/primitives';

const SPRING_NODE = { type: 'spring' as const, stiffness: 460, damping: 28, mass: 0.72 };
const SPRING_HALO = { type: 'spring' as const, stiffness: 420, damping: 26, mass: 0.65 };

export const BLOCK_W = 148;
export const BLOCK_H = 66;
export const SUM_SIZE = 44;

function getBlockDims(node: BlockNode) {
  if (node.type === 'sum') return { w: SUM_SIZE, h: SUM_SIZE };
  return { w: node.width ?? BLOCK_W, h: node.height ?? BLOCK_H };
}

function getPortPos(node: BlockNode, portId: string, side: 'in' | 'out'): { x: number; y: number } {
  const def = getBlockDef(node.type);
  const { w, h } = getBlockDims(node);
  const list = side === 'in' ? def?.inputs ?? [] : def?.outputs ?? [];
  const idx = Math.max(0, list.findIndex((p) => p.id === portId));
  const count = Math.max(1, list.length);

  if (node.type === 'sum') {
    if (side === 'out') return { x: node.x + w, y: node.y + h / 2 };
    if (idx === 0) return { x: node.x, y: node.y + h / 2 };
    return { x: node.x + w / 2, y: node.y + h };
  }

  const yOffset = ((idx + 1) / (count + 1)) * h;
  return {
    x: side === 'in' ? node.x : node.x + w,
    y: node.y + yOffset,
  };
}

function blockSummaryLine(node: BlockNode): string {
  const p = node.params;
  const f = (v: unknown) => {
    const n = Number(v);
    return Number.isFinite(n) ? Number(n.toFixed(2)).toString() : String(v ?? '');
  };
  switch (node.type) {
    case 'step':
      return `${f(p.initialValue)} → ${f(p.finalValue)} @ ${f(p.stepTime)}s`;
    case 'constant':
      return `c = ${f(p.value)}`;
    case 'sine':
      return `A=${f(p.amplitude)}, ω=${f(p.frequency)}`;
    case 'ramp':
      return `slope = ${f(p.slope)}`;
    case 'gain':
      return `K = ${f(p.gain)}`;
    case 'pid':
      return `Kp ${f(p.kp)} · Ki ${f(p.ki)} · Kd ${f(p.kd)}`;
    case 'pi':
      return `Kp ${f(p.kp)} · Ki ${f(p.ki)}`;
    case 'pd':
      return `Kp ${f(p.kp)} · Kd ${f(p.kd)}`;
    case 'transfer_fcn':
      return `${String(p.numerator)} / ${String(p.denominator)}`;
    case 'first_order_lag':
      return `K=${f(p.gain)}, τ=${f(p.tau)}s`;
    case 'saturation':
      return `[${f(p.lowerLimit)}, ${f(p.upperLimit)}]`;
    case 'transport_delay':
      return `τ = ${f(p.delay)}s`;
    case 'discrete_tf':
      return `Ts = ${f(p.Ts)}s`;
    case 'zoh':
    case 'unit_delay':
      return `Ts = ${f(p.Ts)}s`;
    case 'lead_lag':
      return `Tz=${f(p.tz)}, Tp=${f(p.tp)}`;
    default:
      return getBlockDef(node.type)?.shortLabel ?? node.type;
  }
}

export function ModelCanvas({
  model,
  simResult,
  liveRunning = false,
  selectedBlockIds,
  selectedConnectionId,
  onSelectBlocks,
  onSelectConnection,
  onMoveBlocks,
  onAddBlock,
  onConnect,
  onDeleteSelected,
  onAddAnnotation,
  onUpdateAnnotation,
  onAlignSelected,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
  issueBlockIds,
}: {
  model: ModelDocument;
  simResult: SimulationResult | null;
  liveRunning?: boolean;
  selectedBlockIds: string[];
  selectedConnectionId: string | null;
  onSelectBlocks: (ids: string[]) => void;
  onSelectConnection: (id: string | null) => void;
  onMoveBlocks: (updates: { id: string; x: number; y: number }[], recordHistory: boolean) => void;
  onAddBlock: (type: string, x: number, y: number) => void;
  onConnect: (edge: Omit<ConnectionEdge, 'id'>) => void;
  onDeleteSelected: () => void;
  onAddAnnotation: (x: number, y: number) => void;
  onUpdateAnnotation: (id: string, text: string) => void;
  onAlignSelected: (mode: 'centerY' | 'distributeX') => void;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  issueBlockIds: Set<string>;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [tool, setTool] = useState<'select' | 'pan'>('select');
  const [snapToGrid, setSnapToGrid] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 30, y: 24 });
  const [isPanning, setIsPanning] = useState(false);
  const panStartRef = useRef<{ x: number; y: number; px: number; py: number } | null>(null);

  const [dragState, setDragState] = useState<{
    ids: string[];
    startClientX: number;
    startClientY: number;
    origins: Record<string, { x: number; y: number }>;
    moved: boolean;
  } | null>(null);

  const [wiring, setWiring] = useState<{
    sourceId: string;
    sourcePort: string;
    cursorX: number;
    cursorY: number;
  } | null>(null);

  const [snapTarget, setSnapTarget] = useState<{ nodeId: string; portId: string; x: number; y: number } | null>(null);
  const [hoveredWireId, setHoveredWireId] = useState<string | null>(null);
  const [editingAnnId, setEditingAnnId] = useState<string | null>(null);

  const toCanvasCoords = useCallback(
    (clientX: number, clientY: number) => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return { x: 0, y: 0 };
      return {
        x: (clientX - rect.left - pan.x) / zoom,
        y: (clientY - rect.top - pan.y) / zoom,
      };
    },
    [pan, zoom]
  );

  const fitToView = useCallback(() => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || model.blocks.length === 0) {
      setZoom(1);
      setPan({ x: 30, y: 24 });
      return;
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const b of model.blocks) {
      const { w, h } = getBlockDims(b);
      minX = Math.min(minX, b.x);
      minY = Math.min(minY, b.y);
      maxX = Math.max(maxX, b.x + w);
      maxY = Math.max(maxY, b.y + h);
    }
    const contentW = Math.max(200, maxX - minX + 120);
    const contentH = Math.max(160, maxY - minY + 120);
    const nextZoom = Math.min(1.18, Math.max(0.55, Math.min(rect.width / contentW, rect.height / contentH)));
    const nextPanX = (rect.width - (maxX - minX) * nextZoom) / 2 - minX * nextZoom;
    const nextPanY = (rect.height - (maxY - minY) * nextZoom) / 2 - minY * nextZoom;
    setZoom(Number(nextZoom.toFixed(2)));
    setPan({ x: Math.round(nextPanX), y: Math.round(nextPanY) });
  }, [model.blocks]);

  // Fit whenever switching model document ID
  useEffect(() => {
    const timer = setTimeout(fitToView, 60);
    return () => clearTimeout(timer);
  }, [model.id, fitToView]);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (isPanning && panStartRef.current) {
        setPan({
          x: panStartRef.current.px + (e.clientX - panStartRef.current.x),
          y: panStartRef.current.py + (e.clientY - panStartRef.current.y),
        });
        return;
      }
      if (wiring) {
        const pt = toCanvasCoords(e.clientX, e.clientY);
        setWiring((prev) => (prev ? { ...prev, cursorX: pt.x, cursorY: pt.y } : null));
        return;
      }
      if (dragState) {
        const dx = (e.clientX - dragState.startClientX) / zoom;
        const dy = (e.clientY - dragState.startClientY) / zoom;
        if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
          const updates = dragState.ids.map((id) => {
            const orig = dragState.origins[id];
            const nx = orig.x + dx;
            const ny = orig.y + dy;
            return {
              id,
              x: snapToGrid ? Math.round(nx / 20) * 20 : Math.round(nx),
              y: snapToGrid ? Math.round(ny / 20) * 20 : Math.round(ny),
            };
          });
          onMoveBlocks(updates, false);
          if (!dragState.moved) setDragState((s) => (s ? { ...s, moved: true } : null));
        }
      }
    };

    const onUp = () => {
      if (isPanning) {
        setIsPanning(false);
        panStartRef.current = null;
      }
      if (dragState) {
        if (dragState.moved) {
          const updates = dragState.ids
            .map((id) => {
              const b = model.blocks.find((n) => n.id === id);
              return b ? { id, x: b.x, y: b.y } : null;
            })
            .filter(Boolean) as { id: string; x: number; y: number }[];
          onMoveBlocks(updates, true);
        }
        setDragState(null);
      }
      if (wiring) {
        setWiring(null);
        setSnapTarget(null);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [isPanning, dragState, wiring, zoom, snapToGrid, onMoveBlocks, toCanvasCoords, model.blocks]);

  const blockMap = useMemo(() => new Map(model.blocks.map((b) => [b.id, b])), [model.blocks]);

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const blockType = e.dataTransfer.getData('application/x-control-block');
    if (!blockType) return;
    const pt = toCanvasCoords(e.clientX, e.clientY);
    const x = snapToGrid ? Math.round((pt.x - BLOCK_W / 2) / 20) * 20 : Math.round(pt.x - BLOCK_W / 2);
    const y = snapToGrid ? Math.round((pt.y - BLOCK_H / 2) / 20) * 20 : Math.round(pt.y - BLOCK_H / 2);
    onAddBlock(blockType, x, y);
  };

  return (
    <div
      ref={containerRef}
      data-testid="model-canvas"
      className={cn(
        'relative h-full w-full overflow-hidden bg-[var(--bg-canvas)] select-none',
        tool === 'pan' || isPanning ? 'cursor-grab active:cursor-grabbing' : 'cursor-default'
      )}
      style={{
        backgroundImage:
          'radial-gradient(var(--grid-dot) 1px, transparent 1px)',
        backgroundSize: `${20 * zoom}px ${20 * zoom}px`,
        backgroundPosition: `${pan.x}px ${pan.y}px`,
      }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={handleDrop}
      onPointerDown={(e) => {
        if (e.target === e.currentTarget || (e.target as HTMLElement).dataset?.canvasBg === 'true') {
          if (tool === 'pan' || e.button === 1) {
            setIsPanning(true);
            panStartRef.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y };
          } else {
            onSelectBlocks([]);
            onSelectConnection(null);
            setEditingAnnId(null);
          }
        }
      }}
      onWheel={(e) => {
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          const factor = e.deltaY < 0 ? 1.08 : 0.92;
          setZoom((z) => Number(Math.max(0.4, Math.min(2.2, z * factor)).toFixed(2)));
        } else {
          setPan((p) => ({ x: p.x - e.deltaX * 0.6, y: p.y - e.deltaY * 0.6 }));
        }
      }}
    >
      {/* Floating Liquid Glass Canvas Toolbar */}
      <div className="liquid-glass absolute left-1/2 top-3 z-20 flex -translate-x-1/2 items-center gap-0.5 rounded-xl px-1.5 py-1 transition-shadow duration-200 hover:shadow-lg">
        <Tooltip content="Select tool (V)">
          <button
            type="button"
            aria-label="Select tool"
            onClick={() => setTool('select')}
            className={cn(
              'flex h-7 w-7 items-center justify-center rounded-lg cursor-pointer transition-all duration-150 hover:scale-[1.06] active:scale-[0.94]',
              tool === 'select'
                ? 'bg-[var(--accent)] text-white shadow-xs'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
            )}
          >
            <MousePointer2 className="h-3.5 w-3.5" />
          </button>
        </Tooltip>
        <Tooltip content="Pan canvas tool (H)">
          <button
            type="button"
            aria-label="Pan canvas"
            onClick={() => setTool('pan')}
            className={cn(
              'flex h-7 w-7 items-center justify-center rounded-lg cursor-pointer transition-all duration-150 hover:scale-[1.06] active:scale-[0.94]',
              tool === 'pan'
                ? 'bg-[var(--accent)] text-white shadow-xs'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
            )}
          >
            <Hand className="h-3.5 w-3.5" />
          </button>
        </Tooltip>

        <div className="mx-1 h-4 w-px bg-[var(--border-hairline)]" />

        <Tooltip content="Undo (⌘Z)">
          <button
            type="button"
            aria-label="Undo"
            disabled={!canUndo}
            onClick={onUndo}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-secondary)] transition-all duration-150 hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] hover:scale-[1.06] active:scale-[0.94] disabled:opacity-35 disabled:hover:scale-100 cursor-pointer"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
        </Tooltip>
        <Tooltip content="Redo (⌘⇧Z)">
          <button
            type="button"
            aria-label="Redo"
            disabled={!canRedo}
            onClick={onRedo}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-secondary)] transition-all duration-150 hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] hover:scale-[1.06] active:scale-[0.94] disabled:opacity-35 disabled:hover:scale-100 cursor-pointer"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>
        </Tooltip>

        <div className="mx-1 h-4 w-px bg-[var(--border-hairline)]" />

        <Tooltip content="Zoom out">
          <button
            type="button"
            aria-label="Zoom out"
            onClick={() => setZoom((z) => Number(Math.max(0.4, z - 0.1).toFixed(2)))}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-secondary)] transition-all duration-150 hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] hover:scale-[1.06] active:scale-[0.94] cursor-pointer"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
        </Tooltip>
        <span className="w-10 text-center font-mono text-[11px] tabular-nums text-[var(--text-secondary)]">
          {Math.round(zoom * 100)}%
        </span>
        <Tooltip content="Zoom in">
          <button
            type="button"
            aria-label="Zoom in"
            onClick={() => setZoom((z) => Number(Math.min(2.2, z + 0.1).toFixed(2)))}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-secondary)] transition-all duration-150 hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] hover:scale-[1.06] active:scale-[0.94] cursor-pointer"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
        </Tooltip>
        <Tooltip content="Fit diagram to view">
          <button
            type="button"
            aria-label="Fit to view"
            onClick={fitToView}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-secondary)] transition-all duration-150 hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] hover:scale-[1.06] active:scale-[0.94] cursor-pointer"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
        </Tooltip>

        <div className="mx-1 h-4 w-px bg-[var(--border-hairline)]" />

        <Tooltip content={snapToGrid ? 'Grid snapping on' : 'Grid snapping off'}>
          <button
            type="button"
            aria-label="Toggle grid snapping"
            onClick={() => setSnapToGrid((s) => !s)}
            className={cn(
              'flex h-7 w-7 items-center justify-center rounded-lg cursor-pointer transition-all duration-150 hover:scale-[1.06] active:scale-[0.94]',
              snapToGrid
                ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
            )}
          >
            <Grid3x3 className="h-3.5 w-3.5" />
          </button>
        </Tooltip>

        <Tooltip content="Add annotation">
          <button
            type="button"
            aria-label="Add annotation"
            onClick={() => onAddAnnotation(120 - pan.x / zoom, 100 - pan.y / zoom)}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-secondary)] transition-all duration-150 hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] hover:scale-[1.06] active:scale-[0.94] cursor-pointer"
          >
            <StickyNote className="h-3.5 w-3.5" />
          </button>
        </Tooltip>

        {selectedBlockIds.length > 1 && (
          <>
            <div className="mx-1 h-4 w-px bg-[var(--border-hairline)]" />
            <Tooltip content="Align vertically">
              <button
                type="button"
                aria-label="Align selected blocks"
                onClick={() => onAlignSelected('centerY')}
                className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
              >
                <AlignCenterHorizontal className="h-3.5 w-3.5" />
              </button>
            </Tooltip>
            <Tooltip content="Distribute horizontally">
              <button
                type="button"
                aria-label="Distribute selected blocks"
                onClick={() => onAlignSelected('distributeX')}
                className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
              >
                <AlignHorizontalSpaceBetween className="h-3.5 w-3.5" />
              </button>
            </Tooltip>
          </>
        )}

        {(selectedBlockIds.length > 0 || selectedConnectionId) && (
          <>
            <div className="mx-1 h-4 w-px bg-[var(--border-hairline)]" />
            <Tooltip content="Delete selection (⌫)">
              <button
                type="button"
                aria-label="Delete selected"
                onClick={onDeleteSelected}
                className="flex h-7 w-7 items-center justify-center rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </Tooltip>
          </>
        )}
      </div>

      {/* Transformed Scene */}
      <div
        data-canvas-bg="true"
        className="absolute inset-0 origin-top-left"
        style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}
      >
        {/* Group frames */}
        {model.groups.map((grp) => (
          <div
            key={grp.id}
            style={{ left: grp.x, top: grp.y, width: grp.width, height: grp.height }}
            className="pointer-events-none absolute rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--accent-soft)]/30"
          >
            <span className="absolute -top-2.5 left-3 bg-[var(--bg-canvas)] px-1.5 text-[10px] font-medium text-[var(--text-muted)]">
              {grp.label}
            </span>
          </div>
        ))}

        {/* Signal wires SVG layer */}
        <svg className="pointer-events-none absolute left-0 top-0 h-[2400px] w-[3200px] overflow-visible">
          <defs>
            <marker
              id="arrow-default"
              viewBox="0 0 10 10"
              refX="8.5"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="var(--text-muted)" />
            </marker>
            <marker
              id="arrow-active"
              viewBox="0 0 10 10"
              refX="8.5"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="var(--accent)" />
            </marker>
            <marker
              id="arrow-feedback"
              viewBox="0 0 10 10"
              refX="8.5"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#0d9488" />
            </marker>
            {/* Subtle luminous glow filters for signal pulses and active routing */}
            <filter id="wire-glow" x="-30%" y="-30%" width="160%" height="160%">
              <feGaussianBlur stdDeviation="2.6" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
            <filter id="pulse-glow" x="-140%" y="-140%" width="380%" height="380%">
              <feGaussianBlur stdDeviation="2.8" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {model.connections.map((conn, connIdx) => {
            const src = blockMap.get(conn.sourceId);
            const tgt = blockMap.get(conn.targetId);
            if (!src || !tgt) return null;
            const p1 = getPortPos(src, conn.sourcePort, 'out');
            const p2 = getPortPos(tgt, conn.targetPort, 'in');
            const kind: WireKind =
              p2.x < p1.x - 10
                ? 'feedback'
                : p2.x - p1.x > 340 && tgt.type === 'scope' && conn.targetPort === 'u2'
                ? 'bypass'
                : 'normal';
            const { d, lx, ly } = computeWirePath(p1.x, p1.y, p2.x, p2.y, kind);
            const isSelected = conn.id === selectedConnectionId;
            const isHovered = conn.id === hoveredWireId;
            const isConnectedToSelected =
              selectedBlockIds.includes(conn.sourceId) || selectedBlockIds.includes(conn.targetId);
            const isHighlighted = isSelected || isHovered || isConnectedToSelected;
            const hasAnySelection = selectedBlockIds.length > 0 || selectedConnectionId !== null;
            const isFeedback = kind === 'feedback';
            const pulseColor = isFeedback ? '#0d9488' : 'var(--accent)';
            const pulseDuration = liveRunning
              ? kind === 'bypass'
                ? 2.2
                : 1.45
              : isHighlighted
              ? 1.9
              : 3.1;
            const staggerDelay = -((connIdx * 0.42) % pulseDuration);
            const pathId = `wire-path-${conn.id}`;

            return (
              <g
                key={conn.id}
                data-testid={`wire-${conn.id}`}
                data-highlighted={isHighlighted ? 'true' : 'false'}
                className="group/wire pointer-events-auto cursor-pointer"
                onPointerEnter={() => setHoveredWireId(conn.id)}
                onPointerLeave={() => setHoveredWireId((cur) => (cur === conn.id ? null : cur))}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectConnection(conn.id);
                  onSelectBlocks([]);
                }}
              >
                {/* Invisible wider hit target for effortless click selection */}
                <path d={d} fill="none" stroke="transparent" strokeWidth={14} />

                {/* Soft under-glow halo on selected, hovered, connected, or live wires */}
                {(isHighlighted || liveRunning) && (
                  <path
                    d={d}
                    fill="none"
                    stroke={pulseColor}
                    strokeWidth={isSelected ? 5.2 : isHighlighted ? 4 : 3}
                    strokeOpacity={isSelected ? 0.28 : isHighlighted ? 0.18 : 0.1}
                    strokeLinecap="round"
                    filter="url(#wire-glow)"
                    className="transition-[stroke-opacity,stroke-width] duration-200"
                  />
                )}

                {/* Base structural wire path */}
                <path
                  id={pathId}
                  d={d}
                  fill="none"
                  stroke={
                    isHighlighted
                      ? pulseColor
                      : 'var(--text-muted)'
                  }
                  strokeWidth={isSelected ? 2.4 : isHighlighted ? 2.05 : kind === 'bypass' ? 1.3 : 1.6}
                  strokeDasharray={kind === 'bypass' ? '4 4' : undefined}
                  strokeOpacity={
                    isHighlighted
                      ? 1
                      : hasAnySelection
                      ? kind === 'bypass'
                        ? 0.26
                        : 0.36
                      : kind === 'bypass'
                      ? 0.55
                      : 0.72
                  }
                  markerEnd={
                    isHighlighted
                      ? isFeedback
                        ? 'url(#arrow-feedback)'
                        : 'url(#arrow-active)'
                      : 'url(#arrow-default)'
                  }
                  className="transition-[stroke,stroke-opacity,stroke-width] duration-200"
                />

                {/* Flowing glowing signal wave dash overlay */}
                {kind !== 'bypass' && (isHighlighted || liveRunning) && (
                  <path
                    d={d}
                    fill="none"
                    stroke={pulseColor}
                    strokeWidth={isSelected ? 2.6 : 2.1}
                    strokeLinecap="round"
                    strokeDasharray="10 22"
                    strokeOpacity={isSelected ? 0.92 : isHighlighted ? 0.75 : 0.45}
                    className={liveRunning || isSelected ? 'signal-pulse-dash-fast' : 'signal-pulse-dash'}
                  />
                )}

                {/* Traveling glowing signal pulse bead */}
                <g filter="url(#pulse-glow)">
                  <circle
                    r={isSelected ? 3.5 : isHighlighted || liveRunning ? 2.9 : 2.1}
                    fill={isFeedback ? '#14b8a6' : 'var(--accent)'}
                    opacity={isHighlighted || liveRunning ? 0.95 : hasAnySelection ? 0.22 : 0.6}
                  >
                    <animateMotion
                      dur={`${pulseDuration}s`}
                      begin={`${staggerDelay}s`}
                      repeatCount="indefinite"
                      rotate="auto"
                    >
                      <mpath href={`#${pathId}`} />
                    </animateMotion>
                  </circle>
                  {/* Second trailing pulse bead during Live mode or active selection for fluid signal rhythm */}
                  {(liveRunning || isHighlighted) && (
                    <circle
                      r={isSelected ? 2.4 : 1.9}
                      fill={isFeedback ? '#2dd4bf' : '#60a5fa'}
                      opacity={0.75}
                    >
                      <animateMotion
                        dur={`${pulseDuration}s`}
                        begin={`${staggerDelay - pulseDuration / 2}s`}
                        repeatCount="indefinite"
                        rotate="auto"
                      >
                        <mpath href={`#${pathId}`} />
                      </animateMotion>
                    </circle>
                  )}
                </g>

                {conn.signalName && (
                  <g>
                    <rect
                      x={lx - conn.signalName.length * 3.4 - 5}
                      y={ly - 9.5}
                      width={conn.signalName.length * 6.8 + 10}
                      height={14}
                      rx={4}
                      fill="var(--bg-canvas)"
                      stroke={isHighlighted ? pulseColor : 'transparent'}
                      strokeOpacity={isHighlighted ? 0.35 : 0}
                      strokeWidth={0.85}
                      className="transition-[stroke,stroke-opacity] duration-150"
                    />
                    <text
                      x={lx}
                      y={ly + 0.5}
                      textAnchor="middle"
                      fontSize="10"
                      fontFamily="var(--font-mono)"
                      fontWeight={isHighlighted ? 600 : 400}
                      fill={isHighlighted ? pulseColor : 'var(--text-muted)'}
                      className="transition-[fill] duration-150"
                    >
                      {conn.signalName}
                    </text>
                  </g>
                )}
              </g>
            );
          })}

          {wiring &&
            (() => {
              const src = blockMap.get(wiring.sourceId);
              if (!src) return null;
              const p1 = getPortPos(src, wiring.sourcePort, 'out');
              const endX = snapTarget ? snapTarget.x : wiring.cursorX;
              const endY = snapTarget ? snapTarget.y : wiring.cursorY;
              const { d } = computeWirePath(p1.x, p1.y, endX, endY, 'normal');
              return (
                <g filter="url(#wire-glow)">
                  <path
                    d={d}
                    fill="none"
                    stroke="var(--accent)"
                    strokeWidth={3.5}
                    strokeOpacity={0.2}
                    strokeLinecap="round"
                  />
                  <path
                    d={d}
                    fill="none"
                    stroke="var(--accent)"
                    strokeWidth={2}
                    strokeDasharray="6 4"
                    className="signal-pulse-dash-fast"
                  />
                  <circle
                    cx={endX}
                    cy={endY}
                    r={snapTarget ? 5.5 : 3.5}
                    fill="var(--accent)"
                    opacity={0.9}
                    filter="url(#pulse-glow)"
                  />
                </g>
              );
            })()}
        </svg>

        {/* Annotations */}
        {model.annotations.map((ann) => (
          <div
            key={ann.id}
            style={{ left: ann.x, top: ann.y, fontSize: ann.fontSize ?? 12 }}
            className="absolute z-10 max-w-[360px]"
            onDoubleClick={() => setEditingAnnId(ann.id)}
          >
            {editingAnnId === ann.id ? (
              <input
                autoFocus
                defaultValue={ann.text}
                onBlur={(e) => {
                  onUpdateAnnotation(ann.id, e.target.value);
                  setEditingAnnId(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    onUpdateAnnotation(ann.id, (e.target as HTMLInputElement).value);
                    setEditingAnnId(null);
                  }
                }}
                className="rounded border border-[var(--accent)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-xs text-[var(--text-primary)] outline-none"
              />
            ) : (
              <p className="font-medium text-[var(--text-secondary)]">{ann.text}</p>
            )}
          </div>
        ))}

        {/* Functional Blocks */}
        {model.blocks.map((node) => {
          const def = getBlockDef(node.type);
          const { w, h } = getBlockDims(node);
          const isSelected = selectedBlockIds.includes(node.id);
          const hasIssue = issueBlockIds.has(node.id);
          const trace = simResult?.traces[node.id];
          const lastVal = trace && trace.values.length ? trace.values[trace.values.length - 1] : null;

          const startDrag = (e: React.PointerEvent) => {
            if (tool === 'pan' || e.button !== 0) return;
            e.stopPropagation();
            let nextSelected = selectedBlockIds;
            if (e.shiftKey) {
              nextSelected = selectedBlockIds.includes(node.id)
                ? selectedBlockIds.filter((i) => i !== node.id)
                : [...selectedBlockIds, node.id];
            } else if (!selectedBlockIds.includes(node.id)) {
              nextSelected = [node.id];
            }
            onSelectBlocks(nextSelected);
            onSelectConnection(null);
            const origins: Record<string, { x: number; y: number }> = {};
            for (const id of nextSelected) {
              const target = blockMap.get(id);
              if (target) origins[id] = { x: target.x, y: target.y };
            }
            setDragState({
              ids: nextSelected,
              startClientX: e.clientX,
              startClientY: e.clientY,
              origins,
              moved: false,
            });
          };

          if (node.type === 'sum') {
            const signs = String(node.params.signs ?? '+-');
            const isDraggingThis = Boolean(dragState?.ids.includes(node.id));
            return (
              <motion.div
                key={node.id}
                data-testid={`block-${node.id}`}
                data-selected={isSelected ? 'true' : 'false'}
                style={{ left: node.x, top: node.y, width: w, height: h }}
                initial={{ opacity: 0, scale: 0.84 }}
                animate={{
                  opacity: 1,
                  scale: isDraggingThis ? 1.07 : isSelected ? 1.045 : 1,
                }}
                whileHover={{ scale: isDraggingThis ? 1.07 : 1.075 }}
                whileTap={{ scale: 0.96 }}
                transition={SPRING_NODE}
                onPointerDown={startDrag}
                className={cn(
                  'absolute z-10 flex items-center justify-center rounded-full border bg-[var(--bg-surface)] cursor-move transition-[border-color,box-shadow] duration-200',
                  isSelected
                    ? 'border-[var(--accent)] shadow-[0_0_0_4px_var(--accent-soft),0_8px_22px_-8px_rgba(0,102,204,0.48)]'
                    : hasIssue
                    ? 'border-amber-500'
                    : 'border-[var(--border-strong)] hover:border-[var(--accent)]/70 shadow-2xs hover:shadow-md'
                )}
              >
                <AnimatePresence>
                  {isSelected && (
                    <motion.span
                      key="sum-halo"
                      initial={{ opacity: 0, scale: 0.82 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.86 }}
                      transition={SPRING_HALO}
                      className="pointer-events-none absolute -inset-[5px] rounded-full border border-[var(--accent)]/45"
                    />
                  )}
                </AnimatePresence>
                <span className="text-sm font-semibold text-[var(--text-primary)]">Σ</span>
                <span className="pointer-events-none absolute left-1.5 top-1/2 -translate-y-1/2 text-[9px] font-mono font-semibold text-[var(--text-muted)]">
                  {signs[0]}
                </span>
                <span className="pointer-events-none absolute bottom-0.5 left-1/2 -translate-x-1/2 text-[9px] font-mono font-semibold text-[var(--text-muted)]">
                  {signs[1]}
                </span>
                {/* Ports */}
                <button
                  type="button"
                  aria-label={`${node.label} input u1`}
                  onPointerEnter={() => {
                    if (wiring && wiring.sourceId !== node.id) {
                      const pt = getPortPos(node, 'u1', 'in');
                      setSnapTarget({ nodeId: node.id, portId: 'u1', x: pt.x, y: pt.y });
                    }
                  }}
                  onPointerLeave={() => setSnapTarget((t) => (t?.nodeId === node.id && t?.portId === 'u1' ? null : t))}
                  onPointerUp={(e) => {
                    e.stopPropagation();
                    if (wiring && wiring.sourceId !== node.id) {
                      onConnect({
                        sourceId: wiring.sourceId,
                        sourcePort: wiring.sourcePort,
                        targetId: node.id,
                        targetPort: 'u1',
                      });
                      setWiring(null);
                      setSnapTarget(null);
                    }
                  }}
                  className={cn(
                    'absolute -left-1.5 top-1/2 h-3 w-3 -translate-y-1/2 rounded-full border bg-[var(--bg-surface)] transition-all duration-150 hover:scale-125 hover:border-[var(--accent)] hover:bg-[var(--accent)] cursor-crosshair',
                    wiring && wiring.sourceId !== node.id
                      ? 'border-[var(--accent)] port-magnetic-target'
                      : 'border-[var(--border-strong)]'
                  )}
                />
                <button
                  type="button"
                  aria-label={`${node.label} input u2`}
                  onPointerEnter={() => {
                    if (wiring && wiring.sourceId !== node.id) {
                      const pt = getPortPos(node, 'u2', 'in');
                      setSnapTarget({ nodeId: node.id, portId: 'u2', x: pt.x, y: pt.y });
                    }
                  }}
                  onPointerLeave={() => setSnapTarget((t) => (t?.nodeId === node.id && t?.portId === 'u2' ? null : t))}
                  onPointerUp={(e) => {
                    e.stopPropagation();
                    if (wiring && wiring.sourceId !== node.id) {
                      onConnect({
                        sourceId: wiring.sourceId,
                        sourcePort: wiring.sourcePort,
                        targetId: node.id,
                        targetPort: 'u2',
                      });
                      setWiring(null);
                      setSnapTarget(null);
                    }
                  }}
                  className={cn(
                    'absolute -bottom-1.5 left-1/2 h-3 w-3 -translate-x-1/2 rounded-full border bg-[var(--bg-surface)] transition-all duration-150 hover:scale-125 hover:border-[var(--accent)] hover:bg-[var(--accent)] cursor-crosshair',
                    wiring && wiring.sourceId !== node.id
                      ? 'border-[var(--accent)] scale-125'
                      : 'border-[var(--border-strong)]'
                  )}
                />
                <button
                  type="button"
                  aria-label={`${node.label} output y`}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    const pt = getPortPos(node, 'y', 'out');
                    setWiring({ sourceId: node.id, sourcePort: 'y', cursorX: pt.x, cursorY: pt.y });
                  }}
                  className="absolute -right-1.5 top-1/2 h-3 w-3 -translate-y-1/2 rounded-full border border-[var(--accent)] bg-[var(--bg-surface)] transition-all duration-150 hover:scale-125 hover:bg-[var(--accent)] cursor-crosshair"
                />
              </motion.div>
            );
          }

          const isDraggingThis = Boolean(dragState?.ids.includes(node.id));
          return (
            <motion.div
              key={node.id}
              data-testid={`block-${node.id}`}
              data-selected={isSelected ? 'true' : 'false'}
              style={{ left: node.x, top: node.y, width: w, height: h }}
              initial={{ opacity: 0, scale: 0.9, y: 6 }}
              animate={{
                opacity: 1,
                scale: isDraggingThis ? 1.032 : isSelected ? 1.022 : 1,
                y: isDraggingThis ? -3 : isSelected ? -1.5 : 0,
              }}
              whileHover={{
                y: isDraggingThis ? -3 : -2.5,
                scale: isDraggingThis ? 1.032 : isSelected ? 1.025 : 1.01,
              }}
              whileTap={{ scale: 0.985 }}
              transition={SPRING_NODE}
              onPointerDown={startDrag}
              className={cn(
                'group absolute z-10 flex flex-col justify-between rounded-xl border bg-[var(--bg-surface)] px-3 py-2 cursor-move transition-[border-color,box-shadow] duration-200',
                isSelected
                  ? 'border-[var(--accent)] shadow-[0_0_0_3px_var(--accent-soft),0_12px_26px_-10px_rgba(0,102,204,0.42)]'
                  : hasIssue
                  ? 'border-amber-500 shadow-xs hover:shadow-md'
                  : 'border-[var(--border-hairline)] hover:border-[var(--accent)]/55 shadow-xs hover:shadow-md'
              )}
            >
              {/* Animated spring selection halo outline */}
              <AnimatePresence>
                {isSelected && (
                  <motion.span
                    key="node-halo"
                    initial={{ opacity: 0, scale: 0.94 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.95 }}
                    transition={SPRING_HALO}
                    className="pointer-events-none absolute -inset-[4px] rounded-[15px] border border-[var(--accent)]/45"
                  />
                )}
              </AnimatePresence>

              <div className="flex items-center justify-between gap-1.5">
                <span className="truncate text-[11.5px] font-semibold text-[var(--text-primary)]">
                  {node.label}
                </span>
                <span className="shrink-0 font-mono text-[9.5px] text-[var(--text-muted)]">
                  {def?.shortLabel ?? node.type}
                </span>
              </div>

              <div className="flex items-end justify-between gap-1.5">
                <span className="truncate font-mono text-[10px] tabular-nums text-[var(--text-secondary)]">
                  {node.type === 'display' && lastVal !== null
                    ? `${formatNum(lastVal, Number(node.params.decimals ?? 3))} ${node.params.unit ?? ''}`
                    : blockSummaryLine(node)}
                </span>
                {node.type === 'scope' && trace && trace.values.length > 2 && (
                  <svg width="32" height="14" viewBox="0 0 32 14" className="shrink-0">
                    <polyline
                      fill="none"
                      stroke="var(--accent)"
                      strokeWidth="1.5"
                      points={(() => {
                        const vals = trace.values;
                        const mn = Math.min(...vals);
                        const mx = Math.max(...vals);
                        const span = Math.max(1e-6, mx - mn);
                        const step = Math.max(1, Math.floor(vals.length / 20));
                        const pts: string[] = [];
                        for (let i = 0; i < vals.length; i += step) {
                          const x = (i / (vals.length - 1)) * 32;
                          const y = 12 - ((vals[i] - mn) / span) * 10;
                          pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
                        }
                        return pts.join(' ');
                      })()}
                    />
                  </svg>
                )}
              </div>

              {/* Input Ports */}
              {(def?.inputs ?? []).map((port, idx, arr) => {
                const topPct = ((idx + 1) / (arr.length + 1)) * 100;
                const isMagnetic = Boolean(wiring && wiring.sourceId !== node.id);
                const isSnapped = snapTarget?.nodeId === node.id && snapTarget?.portId === port.id;
                return (
                  <button
                    key={port.id}
                    type="button"
                    aria-label={`${node.label} input ${port.label}`}
                    style={{ top: `${topPct}%` }}
                    onPointerEnter={() => {
                      if (isMagnetic) {
                        const pt = getPortPos(node, port.id, 'in');
                        setSnapTarget({ nodeId: node.id, portId: port.id, x: pt.x, y: pt.y });
                      }
                    }}
                    onPointerLeave={() =>
                      setSnapTarget((t) => (t?.nodeId === node.id && t?.portId === port.id ? null : t))
                    }
                    onPointerUp={(e) => {
                      e.stopPropagation();
                      if (isMagnetic && wiring) {
                        onConnect({
                          sourceId: wiring.sourceId,
                          sourcePort: wiring.sourcePort,
                          targetId: node.id,
                          targetPort: port.id,
                        });
                        setWiring(null);
                        setSnapTarget(null);
                      }
                    }}
                    className={cn(
                      'absolute -left-1.5 h-3 w-3 -translate-y-1/2 rounded-full border bg-[var(--bg-surface)] transition-all duration-150 hover:scale-125 hover:border-[var(--accent)] hover:bg-[var(--accent)] cursor-crosshair',
                      isSnapped
                        ? 'scale-135 border-[var(--accent)] bg-[var(--accent)] shadow-[0_0_0_4px_var(--accent-soft)]'
                        : isMagnetic
                        ? 'border-[var(--accent)] port-magnetic-target'
                        : 'border-[var(--border-strong)]'
                    )}
                    title={`In: ${port.label}`}
                  />
                );
              })}

              {/* Output Ports */}
              {(def?.outputs ?? []).map((port, idx, arr) => {
                const topPct = ((idx + 1) / (arr.length + 1)) * 100;
                return (
                  <button
                    key={port.id}
                    type="button"
                    aria-label={`${node.label} output ${port.label}`}
                    style={{ top: `${topPct}%` }}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      const pt = getPortPos(node, port.id, 'out');
                      setWiring({ sourceId: node.id, sourcePort: port.id, cursorX: pt.x, cursorY: pt.y });
                    }}
                    className="absolute -right-1.5 h-3 w-3 -translate-y-1/2 rounded-full border border-[var(--accent)] bg-[var(--bg-surface)] transition-all duration-150 hover:scale-125 hover:bg-[var(--accent)] hover:shadow-[0_0_0_4px_var(--accent-soft)] cursor-crosshair"
                    title={`Out: ${port.label} (drag to connect)`}
                  />
                );
              })}
            </motion.div>
          );
        })}

        {model.blocks.length === 0 && (
          <div className="pointer-events-none flex h-[500px] w-[800px] items-center justify-center">
            <div className="text-center">
              <p className="text-sm font-medium text-[var(--text-secondary)]">Empty model canvas</p>
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                Drag or click any block from the library to start building.
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Subtle bottom-right canvas hint */}
      <div className="pointer-events-none absolute bottom-2.5 right-3 z-10 text-[10.5px] text-[var(--text-muted)]">
        Drag from output dot to input dot to wire · Shift+click multi-select · ⌘K commands
      </div>
    </div>
  );
}
