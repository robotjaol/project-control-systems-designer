import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  Copy,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  XCircle,
} from 'lucide-react';
import type {
  BlockNode,
  ModelDocument,
  ParamDef,
  ParamValue,
  SimulationConfig,
  ValidationIssue,
} from '../../types/control';
import { getBlockDef } from '../../engine/blocks';
import { EASE_APPLE, SmoothSlider } from '../ui/MotionPrimitives';
import {
  Button,
  DisclosureSection,
  Input,
  SelectNative,
  Switch,
} from '../ui/primitives';

const SLIDER_SPECS: Record<string, { min: number; max: number; step: number }> = {
  kp: { min: 0, max: 20, step: 0.05 },
  ki: { min: 0, max: 15, step: 0.05 },
  kd: { min: 0, max: 5, step: 0.01 },
  gain: { min: -10, max: 20, step: 0.1 },
  tau: { min: 0.05, max: 10, step: 0.05 },
  finalValue: { min: -10, max: 20, step: 0.1 },
  initialValue: { min: -10, max: 10, step: 0.1 },
  stepTime: { min: 0, max: 10, step: 0.1 },
  delay: { min: 0, max: 5, step: 0.05 },
  amplitude: { min: 0, max: 10, step: 0.1 },
  frequency: { min: 0.1, max: 20, step: 0.1 },
  cutoffRad: { min: 0.1, max: 50, step: 0.2 },
  slope: { min: -5, max: 5, step: 0.1 },
  value: { min: -10, max: 20, step: 0.1 },
  bias: { min: -10, max: 10, step: 0.1 },
  filterN: { min: 1, max: 100, step: 1 },
  uMax: { min: 0.1, max: 50, step: 0.5 },
  uMin: { min: -50, max: 0, step: 0.5 },
  upperLimit: { min: 0, max: 50, step: 0.5 },
  lowerLimit: { min: -50, max: 0, step: 0.5 },
  Ts: { min: 0.002, max: 0.5, step: 0.002 },
  tz: { min: 0.01, max: 5, step: 0.02 },
  tp: { min: 0.01, max: 5, step: 0.02 },
};

export function PropertyInspector({
  model,
  selectedBlock,
  issues,
  onUpdateBlockLabel,
  onUpdateBlockParam,
  onResetBlockParams,
  onDuplicateBlock,
  onDeleteBlock,
  onUpdateConfig,
  onUpdateModelMeta,
}: {
  model: ModelDocument;
  selectedBlock: BlockNode | null;
  issues: ValidationIssue[];
  onUpdateBlockLabel: (blockId: string, label: string) => void;
  onUpdateBlockParam: (blockId: string, key: string, value: ParamValue) => void;
  onResetBlockParams: (blockId: string) => void;
  onDuplicateBlock: (blockId: string) => void;
  onDeleteBlock: (blockId: string) => void;
  onUpdateConfig: (patch: Partial<SimulationConfig>) => void;
  onUpdateModelMeta: (patch: Partial<Pick<ModelDocument, 'name' | 'description'>>) => void;
}) {
  const renderModelView = () => (
    <motion.div
      key="__model__"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -4 }}
      transition={{ duration: 0.2, ease: EASE_APPLE }}
    >
      <div className="border-b border-[var(--border-hairline)] px-3.5 py-3">
        <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
          <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--text-muted)]" />
          <span>Model & Solver</span>
        </div>
        <p className="mt-1 text-[11px] text-[var(--text-muted)]">
          Select any block to edit its parameters, or configure simulation settings below.
        </p>
      </div>

      <DisclosureSection title="Model Identity" defaultOpen>
        <div className="space-y-2.5">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]">
              Name
            </label>
            <Input
              value={model.name}
              onChange={(e) => onUpdateModelMeta({ name: e.target.value })}
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]">
              Description
            </label>
            <textarea
              rows={5}
              value={model.description}
              onChange={(e) => onUpdateModelMeta({ description: e.target.value })}
              className="w-full resize-none rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs leading-relaxed text-[var(--text-primary)] transition-colors duration-150 hover:border-[var(--border-strong)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/15"
            />
          </div>
        </div>
      </DisclosureSection>

      <DisclosureSection title="Simulation Solver" defaultOpen>
        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]">
              Integration method
            </label>
            <SelectNative
              value={model.config.solver}
              onChange={(e) =>
                onUpdateConfig({ solver: e.target.value as SimulationConfig['solver'] })
              }
            >
              <option value="rk4">Runge-Kutta 4 (RK4)</option>
              <option value="heun">Heun (RK2)</option>
              <option value="euler">Forward Euler</option>
            </SelectNative>
          </div>
          <SmoothSlider
            label="Duration"
            unit="s"
            value={model.config.duration}
            min={0.5}
            max={20}
            step={0.5}
            onChange={(v) => onUpdateConfig({ duration: v })}
          />
          <SmoothSlider
            label="Time step (dt)"
            unit="s"
            value={model.config.dt}
            min={0.001}
            max={0.05}
            step={0.001}
            onChange={(v) => onUpdateConfig({ dt: v })}
          />
        </div>
      </DisclosureSection>

      <DisclosureSection title="Discretization & Loops" defaultOpen={false}>
        <div className="space-y-2.5">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]">
                Sample Ts (s)
              </label>
              <Input
                type="number"
                min={0.001}
                step={0.005}
                value={model.config.sampleTime}
                onChange={(e) =>
                  onUpdateConfig({ sampleTime: Math.max(0.001, Number(e.target.value) || 0.02) })
                }
                className="font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]">
                Method
              </label>
              <SelectNative
                value={model.config.discretizationMethod}
                onChange={(e) =>
                  onUpdateConfig({
                    discretizationMethod: e.target.value as SimulationConfig['discretizationMethod'],
                  })
                }
              >
                <option value="zoh">ZOH</option>
                <option value="tustin">Tustin</option>
              </SelectNative>
            </div>
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]">
              Algebraic loop handling
            </label>
            <SelectNative
              value={model.config.algebraicLoopMode}
              onChange={(e) =>
                onUpdateConfig({
                  algebraicLoopMode: e.target.value as SimulationConfig['algebraicLoopMode'],
                })
              }
            >
              <option value="iterate">Iterative relaxation</option>
              <option value="error">Report as error</option>
            </SelectNative>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]">
                RelTol
              </label>
              <Input
                type="number"
                step={0.0001}
                value={model.config.relTol}
                onChange={(e) => onUpdateConfig({ relTol: Number(e.target.value) || 1e-4 })}
                className="font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]">
                AbsTol
              </label>
              <Input
                type="number"
                step={0.000001}
                value={model.config.absTol}
                onChange={(e) => onUpdateConfig({ absTol: Number(e.target.value) || 1e-6 })}
                className="font-mono tabular-nums"
              />
            </div>
          </div>
        </div>
      </DisclosureSection>
    </motion.div>
  );

  const def = selectedBlock ? getBlockDef(selectedBlock.type) : undefined;
  const blockIssues = selectedBlock ? issues.filter((i) => i.blockId === selectedBlock.id) : [];
  const primaryParams = (def?.paramDefs ?? []).filter((p) => !p.advanced);
  const advancedParams = (def?.paramDefs ?? []).filter((p) => p.advanced);

  const renderField = (pd: ParamDef) => {
    if (!selectedBlock) return null;
    const val = selectedBlock.params[pd.key];
    if (pd.type === 'boolean') {
      return (
        <div key={pd.key} className="flex items-center justify-between gap-2 py-0.5">
          <label className="text-xs text-[var(--text-secondary)]">{pd.label}</label>
          <Switch
            checked={Boolean(val)}
            onCheckedChange={(checked) => onUpdateBlockParam(selectedBlock.id, pd.key, checked)}
          />
        </div>
      );
    }
    if (pd.type === 'select') {
      return (
        <div key={pd.key}>
          <label className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]">
            {pd.label}
          </label>
          <SelectNative
            value={String(val ?? '')}
            onChange={(e) => onUpdateBlockParam(selectedBlock.id, pd.key, e.target.value)}
          >
            {(pd.options ?? []).map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </SelectNative>
        </div>
      );
    }
    if (pd.type === 'number') {
      const spec = SLIDER_SPECS[pd.key];
      const numericVal = Number(val ?? 0);
      const min = pd.min ?? spec?.min;
      const max = pd.max ?? spec?.max;
      const step = pd.step ?? spec?.step ?? 0.1;
      const showSlider = spec !== undefined && min !== undefined && max !== undefined && max > min;
      return (
        <div key={pd.key} className="space-y-1.5">
          {showSlider ? (
            <SmoothSlider
              label={pd.label}
              unit={pd.unit}
              value={Number.isFinite(numericVal) ? numericVal : 0}
              min={min}
              max={max}
              step={step}
              onChange={(v) => onUpdateBlockParam(selectedBlock.id, pd.key, v)}
            />
          ) : (
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-medium text-[var(--text-secondary)]">
                {pd.label}
              </label>
              {pd.unit && <span className="font-mono text-[10px] text-[var(--text-muted)]">{pd.unit}</span>}
            </div>
          )}
          <Input
            type="number"
            min={pd.min}
            max={pd.max}
            step={pd.step ?? spec?.step ?? 0.1}
            value={val === undefined ? '' : String(val)}
            onChange={(e) => {
              const num = Number(e.target.value);
              onUpdateBlockParam(selectedBlock.id, pd.key, Number.isFinite(num) ? num : 0);
            }}
            className="font-mono tabular-nums"
          />
        </div>
      );
    }
    return (
      <div key={pd.key}>
        <label className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]">
          {pd.label}
        </label>
        <Input
          type="text"
          value={String(val ?? '')}
          onChange={(e) => selectedBlock && onUpdateBlockParam(selectedBlock.id, pd.key, e.target.value)}
          className={pd.type === 'vector' || pd.type === 'matrix' || pd.type === 'expression' ? 'font-mono text-[11.5px]' : ''}
        />
        {pd.description && (
          <p className="mt-1 text-[10.5px] text-[var(--text-muted)]">{pd.description}</p>
        )}
      </div>
    );
  };

  return (
    <aside className="flex h-full w-[280px] shrink-0 flex-col overflow-y-auto overflow-x-hidden border-l border-[var(--border-hairline)] bg-[var(--bg-surface)]">
      <AnimatePresence mode="wait">
        {!selectedBlock ? (
          renderModelView()
        ) : (
          <motion.div
            key={selectedBlock.id}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.2, ease: EASE_APPLE }}
          >
            {/* Header */}
            <div className="border-b border-[var(--border-hairline)] px-3.5 py-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] text-[var(--text-muted)]">
                    {def?.category} · {def?.domain}
                  </div>
                  <h3 className="truncate text-sm font-semibold text-[var(--text-primary)]">
                    {def?.name ?? selectedBlock.type}
                  </h3>
                </div>
                <div className="flex items-center gap-0.5 shrink-0">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    aria-label="Duplicate block"
                    onClick={() => onDuplicateBlock(selectedBlock.id)}
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    aria-label="Reset block parameters"
                    onClick={() => onResetBlockParams(selectedBlock.id)}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    variant="danger"
                    size="icon"
                    className="h-7 w-7"
                    aria-label="Delete block"
                    onClick={() => onDeleteBlock(selectedBlock.id)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>

              <p className="mt-1.5 text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
                {def?.description}
              </p>

              <div className="mt-2 rounded-md bg-[var(--bg-subtle)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--text-primary)] transition-colors hover:bg-[var(--accent-soft)]/40">
                {def?.equation}
              </div>
            </div>

            {/* Block Validation Issues */}
            {blockIssues.length > 0 && (
              <div className="border-b border-[var(--border-hairline)] bg-amber-50/60 dark:bg-amber-950/20 px-3.5 py-2.5 space-y-1.5">
                {blockIssues.map((iss) => (
                  <div key={iss.id} className="flex items-start gap-2 text-[11px]">
                    {iss.severity === 'error' ? (
                      <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600 dark:text-rose-400" />
                    ) : (
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                    )}
                    <span className="text-[var(--text-primary)] leading-snug">{iss.message}</span>
                  </div>
                ))}
              </div>
            )}

            {/* General */}
            <DisclosureSection title="Block Label" defaultOpen>
              <Input
                value={selectedBlock.label}
                onChange={(e) => onUpdateBlockLabel(selectedBlock.id, e.target.value)}
              />
            </DisclosureSection>

            {/* Primary Parameters */}
            {primaryParams.length > 0 && (
              <DisclosureSection title="Parameters" defaultOpen>
                <div className="space-y-3">{primaryParams.map(renderField)}</div>
              </DisclosureSection>
            )}

            {/* Advanced Parameters */}
            {advancedParams.length > 0 && (
              <DisclosureSection title="Advanced Settings" defaultOpen={false}>
                <div className="space-y-3">{advancedParams.map(renderField)}</div>
              </DisclosureSection>
            )}

            {/* Port Specification */}
            <DisclosureSection title="Ports & Signals" defaultOpen={false}>
              <div className="space-y-1.5 text-[11px]">
                <div className="text-[var(--text-muted)]">
                  Inputs:{' '}
                  <span className="font-mono text-[var(--text-primary)]">
                    {def?.inputs.length ? def.inputs.map((p) => `${p.label} (${p.signalType})`).join(', ') : 'None'}
                  </span>
                </div>
                <div className="text-[var(--text-muted)]">
                  Outputs:{' '}
                  <span className="font-mono text-[var(--text-primary)]">
                    {def?.outputs.length ? def.outputs.map((p) => `${p.label} (${p.signalType})`).join(', ') : 'None'}
                  </span>
                </div>
              </div>
            </DisclosureSection>
          </motion.div>
        )}
      </AnimatePresence>
    </aside>
  );
}
