import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import * as TooltipPrimitive from '@radix-ui/react-tooltip';
import { Toaster, toast } from 'sonner';
import {
  Activity,
  Loader2,
  Moon,
  PanelLeft,
  PanelRight,
  Play,
  Save,
  Search,
  Square,
  Sun,
} from 'lucide-react';
import type {
  BlockNode,
  ConnectionEdge,
  ModelDocument,
  ParamValue,
  SavedExperiment,
  SimulationConfig,
  SimulationResult,
  WorkspaceTab,
} from './types/control';
import { analyzeTransferFunction } from './engine/analysis';
import { getBlockDef } from './engine/blocks';
import { compileModel } from './engine/compiler';
import { DEFAULT_CONFIG, PRESET_MODELS } from './engine/presets';
import { runSimulation } from './engine/simulation';
import {
  advanceRealtime,
  createRealtimeState,
  extractRealtimeSpec,
  type DocumentedFrame,
  type RealtimeControls,
  type RealtimeState,
} from './engine/realtime';
import { buildSeedExperiments, buildSeedFrames } from './engine/sampleData';
import { cn, uid } from './lib/utils';
import { ModelCanvas } from './components/canvas/ModelCanvas';
import { BlockLibrarySidebar } from './components/panels/BlockLibrarySidebar';
import { BottomConsole, type ConsoleTab } from './components/panels/BottomConsole';
import { PropertyInspector } from './components/panels/PropertyInspector';
import { AnalysisView } from './components/views/AnalysisView';
import { EquationsView } from './components/views/EquationsView';
import { ExperimentsView } from './components/views/ExperimentsView';
import { CommandPalette } from './components/CommandPalette';
import { EASE_APPLE, LoadingBar, SPRING_SNAPPY } from './components/ui/MotionPrimitives';
import { SplashLoader } from './components/ui/SplashLoader';
import { Button, Tooltip } from './components/ui/primitives';

const STORAGE_MODELS_KEY = 'csd_saved_models_v1';
const STORAGE_EXPS_KEY = 'csd_experiments_v1';
const STORAGE_FRAMES_KEY = 'csd_frames_v1';
const STORAGE_THEME_KEY = 'csd_theme_v1';

export default function App() {
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem(STORAGE_THEME_KEY) === 'dark';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem(STORAGE_THEME_KEY, darkMode ? 'dark' : 'light');
    } catch {
      // ignore storage quota errors
    }
  }, [darkMode]);

  const [savedModels, setSavedModels] = useState<ModelDocument[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_MODELS_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  const [experiments, setExperiments] = useState<SavedExperiment[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_EXPS_KEY);
      if (raw !== null) return JSON.parse(raw);
      return buildSeedExperiments();
    } catch {
      return buildSeedExperiments();
    }
  });

  const [showSplash, setShowSplash] = useState(true);
  const handleSplashDone = useCallback(() => setShowSplash(false), []);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('canvas');
  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
  const [consoleOpen, setConsoleOpen] = useState(true);
  const [requestedConsoleTab, setRequestedConsoleTab] = useState<ConsoleTab | null>(null);
  const [cmdOpen, setCmdOpen] = useState(false);

  const [model, setModel] = useState<ModelDocument>(() => structuredClone(PRESET_MODELS[0]));
  const [history, setHistory] = useState<ModelDocument[]>([]);
  const [future, setFuture] = useState<ModelDocument[]>([]);
  const [clipboard, setClipboard] = useState<BlockNode[]>([]);

  const [selectedBlockIds, setSelectedBlockIds] = useState<string[]>([]);
  const [selectedConnectionId, setSelectedConnectionId] = useState<string | null>(null);
  const [simResult, setSimResult] = useState<SimulationResult | null>(null);
  const [isSimulating, setIsSimulating] = useState(false);
  const simTimerRef = useRef<number | null>(null);

  // Real-time continuous simulation state & documented frames
  const [documentedFrames, setDocumentedFrames] = useState<DocumentedFrame[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_FRAMES_KEY);
      if (raw !== null) return JSON.parse(raw);
      return buildSeedFrames();
    } catch {
      return buildSeedFrames();
    }
  });

  const liveSpec = useMemo(() => extractRealtimeSpec(model), [model]);
  const [liveRunning, setLiveRunning] = useState(false);
  const [liveControls, setLiveControls] = useState<RealtimeControls>(() => ({
    setpoint: liveSpec.defaultSetpoint,
    kp: liveSpec.defaultGains.kp,
    ki: liveSpec.defaultGains.ki,
    kd: liveSpec.defaultGains.kd,
    filterN: liveSpec.defaultGains.filterN,
    uMin: liveSpec.defaultGains.uMin,
    uMax: liveSpec.defaultGains.uMax,
    disturbanceBias: 0,
    noiseAmp: 0,
  }));
  const [liveState, setLiveState] = useState<RealtimeState>(() => createRealtimeState(liveSpec));
  const liveControlsRef = useRef(liveControls);
  const liveSpecRef = useRef(liveSpec);
  liveControlsRef.current = liveControls;
  liveSpecRef.current = liveSpec;

  // Reset live plant cleanly when switching models
  useEffect(() => {
    const nextSpec = extractRealtimeSpec(model);
    setLiveControls({
      setpoint: nextSpec.defaultSetpoint,
      kp: nextSpec.defaultGains.kp,
      ki: nextSpec.defaultGains.ki,
      kd: nextSpec.defaultGains.kd,
      filterN: nextSpec.defaultGains.filterN,
      uMin: nextSpec.defaultGains.uMin,
      uMax: nextSpec.defaultGains.uMax,
      disturbanceBias: 0,
      noiseAmp: 0,
    });
    setLiveState(createRealtimeState(nextSpec));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model.id]);

  // Continuous requestAnimationFrame loop (runs until user clicks Stop)
  useEffect(() => {
    if (!liveRunning) return;
    let rafId = 0;
    let lastTs = performance.now();
    let acc = 0;
    const STEP_MS = 33; // ~30 Hz real-time oscilloscope update

    const tick = (now: number) => {
      const elapsed = Math.min(120, now - lastTs);
      lastTs = now;
      acc += elapsed;
      if (acc >= STEP_MS) {
        const dtSec = acc / 1000;
        acc = 0;
        setLiveState((prev) =>
          advanceRealtime(prev, liveSpecRef.current, liveControlsRef.current, dtSec)
        );
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [liveRunning]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_FRAMES_KEY, JSON.stringify(documentedFrames));
    } catch {
      // ignore storage errors
    }
  }, [documentedFrames]);

  const handleToggleLiveRun = useCallback(() => {
    setLiveRunning((prev) => {
      const next = !prev;
      if (next) {
        setActiveTab('canvas');
        setConsoleOpen(true);
        setRequestedConsoleTab('live');
        toast.success('Live simulation started — click Stop anytime to pause.');
      } else {
        toast.info('Live simulation stopped.');
      }
      return next;
    });
  }, []);

  const handleResetLive = useCallback(() => {
    setLiveState(createRealtimeState(liveSpecRef.current));
    toast.info('Live state reset to t = 0.00s');
  }, []);

  const handleUpdateLiveControls = useCallback((patch: Partial<RealtimeControls>) => {
    setLiveControls((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleInjectDisturbance = useCallback(
    (magnitude: number, durationSec: number, label: string) => {
      setLiveState((prev) => ({
        ...prev,
        pulses: [
          ...prev.pulses,
          { magnitude, endsAt: prev.t + durationSec, label },
        ],
      }));
      if (!liveRunning) {
        setLiveRunning(true);
        setConsoleOpen(true);
        setRequestedConsoleTab('live');
      }
      toast.info(`Injected ${label} (${durationSec.toFixed(2)}s)`);
    },
    [liveRunning]
  );

  const handleCaptureFrame = useCallback(
    (customLabel?: string, note = '') => {
      setDocumentedFrames((prev) => {
        const idx = prev.length + 1;
        const label = customLabel || `Frame #${idx}`;
        const spark = liveState.samples.slice(-60).map((s) => ({
          ref: s.ref,
          output: s.output,
        }));
        const next: DocumentedFrame = {
          id: uid('frm'),
          index: idx,
          simTime: liveState.t,
          wallTime: new Date().toLocaleTimeString(),
          label,
          note,
          setpoint: liveControls.setpoint,
          output: liveState.lastOutput,
          error: liveState.lastError,
          control: liveState.lastControl,
          disturbance: liveState.lastDisturbance,
          gains: { kp: liveControls.kp, ki: liveControls.ki, kd: liveControls.kd },
          sparkline: spark,
          modelName: model.name,
        };
        toast.success(`Documented ${label} at t = ${liveState.t.toFixed(2)}s`);
        return [next, ...prev];
      });
    },
    [liveState, liveControls, model.name]
  );

  const pushHistory = useCallback((prev: ModelDocument) => {
    setHistory((h) => [...h.slice(-29), structuredClone(prev)]);
    setFuture([]);
  }, []);

  const executeSimulation = useCallback(
    (targetModel: ModelDocument, silent = false, showLoader = false) => {
      const res = runSimulation(targetModel);
      if (simTimerRef.current) {
        window.clearTimeout(simTimerRef.current);
        simTimerRef.current = null;
      }

      const finish = () => {
        setSimResult(res);
        setIsSimulating(false);
        if (!silent) {
          if (res.success) {
            toast.success(
              `Simulated ${targetModel.name} (${res.solverUsed.toUpperCase()}, ${res.executionTimeMs} ms)`
            );
          } else {
            toast.error('Simulation failed — inspect Diagnostics for details.');
            setConsoleOpen(true);
          }
        }
      };

      if (showLoader) {
        setIsSimulating(true);
        simTimerRef.current = window.setTimeout(finish, 420);
      } else {
        finish();
      }
      return res;
    },
    []
  );

  useEffect(() => {
    return () => {
      if (simTimerRef.current) window.clearTimeout(simTimerRef.current);
    };
  }, []);

  // Auto-run initial DC Motor Speed Control demo on first load
  useEffect(() => {
    executeSimulation(model, true, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const compilation = useMemo(() => compileModel(model), [model]);
  const analysis = useMemo(() => {
    if (!compilation.compilable || !compilation.closedLoopTF) return null;
    return analyzeTransferFunction(compilation.closedLoopTF, compilation.openLoopTF ?? undefined);
  }, [compilation]);

  const issueBlockIds = useMemo(() => {
    const s = new Set<string>();
    for (const iss of simResult?.issues ?? []) {
      if (iss.blockId) s.add(iss.blockId);
    }
    return s;
  }, [simResult]);

  const selectedBlock = useMemo(() => {
    if (selectedBlockIds.length !== 1) return null;
    return model.blocks.find((b) => b.id === selectedBlockIds[0]) ?? null;
  }, [model.blocks, selectedBlockIds]);

  // Persist user models & experiments
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_MODELS_KEY, JSON.stringify(savedModels));
    } catch {
      // ignore
    }
  }, [savedModels]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_EXPS_KEY, JSON.stringify(experiments));
    } catch {
      // ignore
    }
  }, [experiments]);

  const handleSelectModel = useCallback(
    (next: ModelDocument) => {
      const copy = structuredClone(next);
      setModel(copy);
      setHistory([]);
      setFuture([]);
      setSelectedBlockIds([]);
      setSelectedConnectionId(null);
      executeSimulation(copy, true, true);
      toast.success(`Loaded "${next.name}"`);
    },
    [executeSimulation]
  );

  const handleCreateBlank = useCallback(() => {
    const blank: ModelDocument = {
      id: uid('model'),
      name: 'Untitled Control Model',
      description: 'Custom block-diagram model.',
      updatedAt: new Date().toISOString(),
      config: { ...DEFAULT_CONFIG },
      blocks: [],
      connections: [],
      annotations: [],
      groups: [],
    };
    setModel(blank);
    setHistory([]);
    setFuture([]);
    setSelectedBlockIds([]);
    setSelectedConnectionId(null);
    setSimResult(null);
    setActiveTab('canvas');
  }, []);

  const handleSaveModel = useCallback(() => {
    const stamped: ModelDocument = {
      ...structuredClone(model),
      id: model.isPreset ? uid('model') : model.id,
      isPreset: false,
      updatedAt: new Date().toISOString(),
    };
    setSavedModels((prev) => {
      const idx = prev.findIndex((m) => m.id === stamped.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = stamped;
        return next;
      }
      return [stamped, ...prev];
    });
    setModel(stamped);
    toast.success(`Saved "${stamped.name}" to workspace`);
  }, [model]);

  const handleImportModel = useCallback(
    (file: File) => {
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result)) as ModelDocument;
          if (!Array.isArray(parsed.blocks) || !Array.isArray(parsed.connections)) {
            throw new Error('Invalid schema');
          }
          const imported: ModelDocument = {
            ...parsed,
            id: uid('model'),
            isPreset: false,
            updatedAt: new Date().toISOString(),
          };
          setSavedModels((prev) => [imported, ...prev]);
          handleSelectModel(imported);
        } catch {
          toast.error('Invalid model JSON file.');
        }
      };
      reader.readAsText(file);
    },
    [handleSelectModel]
  );

  const handleAddBlock = useCallback(
    (type: string, x?: number, y?: number) => {
      const def = getBlockDef(type);
      if (!def) return;
      const offset = (model.blocks.length % 6) * 20;
      const node: BlockNode = {
        id: uid('blk'),
        type: def.type,
        label: def.name,
        x: x ?? 280 + offset,
        y: y ?? 120 + offset,
        params: { ...def.defaultParams },
      };
      setModel((prev) => {
        pushHistory(prev);
        return { ...prev, blocks: [...prev.blocks, node] };
      });
      setSelectedBlockIds([node.id]);
      setSelectedConnectionId(null);
      setActiveTab('canvas');
      if (!rightOpen) setRightOpen(true);
    },
    [model.blocks.length, pushHistory, rightOpen]
  );

  const handleMoveBlocks = useCallback(
    (updates: { id: string; x: number; y: number }[], recordHistory: boolean) => {
      setModel((prev) => {
        if (recordHistory) pushHistory(prev);
        const map = new Map(updates.map((u) => [u.id, u]));
        return {
          ...prev,
          blocks: prev.blocks.map((b) => {
            const u = map.get(b.id);
            return u ? { ...b, x: u.x, y: u.y } : b;
          }),
        };
      });
    },
    [pushHistory]
  );

  const handleConnect = useCallback(
    (edge: Omit<ConnectionEdge, 'id'>) => {
      setModel((prev) => {
        const exists = prev.connections.some(
          (c) =>
            c.sourceId === edge.sourceId &&
            c.sourcePort === edge.sourcePort &&
            c.targetId === edge.targetId &&
            c.targetPort === edge.targetPort
        );
        if (exists) return prev;
        pushHistory(prev);
        return {
          ...prev,
          connections: [...prev.connections, { ...edge, id: uid('conn') }],
        };
      });
    },
    [pushHistory]
  );

  const handleDeleteSelected = useCallback(() => {
    if (selectedConnectionId) {
      setModel((prev) => {
        pushHistory(prev);
        return {
          ...prev,
          connections: prev.connections.filter((c) => c.id !== selectedConnectionId),
        };
      });
      setSelectedConnectionId(null);
      return;
    }
    if (selectedBlockIds.length === 0) return;
    const delSet = new Set(selectedBlockIds);
    setModel((prev) => {
      pushHistory(prev);
      return {
        ...prev,
        blocks: prev.blocks.filter((b) => !delSet.has(b.id)),
        connections: prev.connections.filter((c) => !delSet.has(c.sourceId) && !delSet.has(c.targetId)),
      };
    });
    setSelectedBlockIds([]);
  }, [selectedBlockIds, selectedConnectionId, pushHistory]);

  const handleUpdateBlockParam = useCallback(
    (blockId: string, key: string, value: ParamValue) => {
      setModel((prev) => ({
        ...prev,
        blocks: prev.blocks.map((b) =>
          b.id === blockId ? { ...b, params: { ...b.params, [key]: value } } : b
        ),
      }));
    },
    []
  );

  const handleUpdateBlockLabel = useCallback((blockId: string, label: string) => {
    setModel((prev) => ({
      ...prev,
      blocks: prev.blocks.map((b) => (b.id === blockId ? { ...b, label } : b)),
    }));
  }, []);

  const handleResetBlockParams = useCallback(
    (blockId: string) => {
      setModel((prev) => {
        pushHistory(prev);
        return {
          ...prev,
          blocks: prev.blocks.map((b) => {
            if (b.id !== blockId) return b;
            const def = getBlockDef(b.type);
            return def ? { ...b, params: { ...def.defaultParams } } : b;
          }),
        };
      });
    },
    [pushHistory]
  );

  const handleDuplicateBlock = useCallback(
    (blockId: string) => {
      const target = model.blocks.find((b) => b.id === blockId);
      if (!target) return;
      const copy: BlockNode = {
        ...structuredClone(target),
        id: uid('blk'),
        label: `${target.label} Copy`,
        x: target.x + 40,
        y: target.y + 40,
      };
      setModel((prev) => {
        pushHistory(prev);
        return { ...prev, blocks: [...prev.blocks, copy] };
      });
      setSelectedBlockIds([copy.id]);
    },
    [model.blocks, pushHistory]
  );

  const handleAlignSelected = useCallback(
    (mode: 'centerY' | 'distributeX') => {
      if (selectedBlockIds.length < 2) return;
      setModel((prev) => {
        pushHistory(prev);
        const sel = prev.blocks.filter((b) => selectedBlockIds.includes(b.id));
        if (mode === 'centerY') {
          const avgY = Math.round(sel.reduce((s, b) => s + b.y, 0) / sel.length / 20) * 20;
          return {
            ...prev,
            blocks: prev.blocks.map((b) => (selectedBlockIds.includes(b.id) ? { ...b, y: avgY } : b)),
          };
        }
        const sorted = [...sel].sort((a, b) => a.x - b.x);
        const minX = sorted[0].x;
        const maxX = sorted[sorted.length - 1].x;
        const step = (maxX - minX) / (sorted.length - 1);
        const xMap = new Map(sorted.map((b, i) => [b.id, Math.round((minX + i * step) / 20) * 20]));
        return {
          ...prev,
          blocks: prev.blocks.map((b) => (xMap.has(b.id) ? { ...b, x: xMap.get(b.id)! } : b)),
        };
      });
    },
    [selectedBlockIds, pushHistory]
  );

  const handleUndo = useCallback(() => {
    setHistory((h) => {
      if (h.length === 0) return h;
      const last = h[h.length - 1];
      setFuture((f) => [structuredClone(model), ...f.slice(0, 29)]);
      setModel(last);
      return h.slice(0, -1);
    });
  }, [model]);

  const handleRedo = useCallback(() => {
    setFuture((f) => {
      if (f.length === 0) return f;
      const next = f[0];
      setHistory((h) => [...h.slice(-29), structuredClone(model)]);
      setModel(next);
      return f.slice(1);
    });
  }, [model]);

  const handleUpdateConfig = useCallback((patch: Partial<SimulationConfig>) => {
    setModel((prev) => ({ ...prev, config: { ...prev.config, ...patch } }));
  }, []);

  const handleApplyPidTuning = useCallback(
    (kp: number, ki: number, kd: number, filterN: number) => {
      const ctrl = model.blocks.find((b) => b.type === 'pid' || b.type === 'pi' || b.type === 'pd');
      if (!ctrl) return;
      const updated: ModelDocument = {
        ...model,
        blocks: model.blocks.map((b) => {
          if (b.id !== ctrl.id) return b;
          const nextParams: Record<string, ParamValue> = { ...b.params, kp };
          if (b.type === 'pid' || b.type === 'pi') nextParams.ki = ki;
          if (b.type === 'pid' || b.type === 'pd') {
            nextParams.kd = kd;
            nextParams.filterN = filterN;
          }
          return { ...b, params: nextParams };
        }),
      };
      pushHistory(model);
      setModel(updated);
      executeSimulation(updated, true);
      toast.success(`Applied tuning: Kp=${kp}, Ki=${ki}, Kd=${kd}`);
    },
    [model, pushHistory, executeSimulation]
  );

  // Global keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'c') {
        const picked = model.blocks.filter((b) => selectedBlockIds.includes(b.id));
        if (picked.length > 0) {
          setClipboard(structuredClone(picked));
          toast.info(`Copied ${picked.length} block${picked.length > 1 ? 's' : ''}`);
        }
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'v') {
        if (clipboard.length > 0) {
          const pasted = clipboard.map((b) => ({
            ...structuredClone(b),
            id: uid('blk'),
            x: b.x + 40,
            y: b.y + 40,
          }));
          setModel((prev) => {
            pushHistory(prev);
            return { ...prev, blocks: [...prev.blocks, ...pasted] };
          });
          setSelectedBlockIds(pasted.map((b) => b.id));
        }
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedBlockIds.length > 0 || selectedConnectionId) {
          e.preventDefault();
          handleDeleteSelected();
        }
      } else if (e.key.toLowerCase() === 'r' && !e.metaKey && !e.ctrlKey) {
        executeSimulation(model, false, true);
      } else if (e.key.toLowerCase() === 'f' && !e.metaKey && !e.ctrlKey) {
        handleCaptureFrame();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    handleUndo,
    handleRedo,
    handleDeleteSelected,
    handleCaptureFrame,
    model,
    selectedBlockIds,
    selectedConnectionId,
    clipboard,
    pushHistory,
    executeSimulation,
  ]);

  const navItems: { id: WorkspaceTab; label: string }[] = [
    { id: 'canvas', label: 'Canvas' },
    { id: 'analysis', label: 'Analysis' },
    { id: 'equations', label: 'Equations' },
    { id: 'experiments', label: 'Experiments' },
  ];

  return (
    <TooltipPrimitive.Provider>
      <div className="flex h-screen w-screen flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
        <SplashLoader visible={showSplash} onComplete={handleSplashDone} />
        <LoadingBar active={isSimulating} />

        {/* Clean 3-Zone Top Header Bar */}
        <header className="flex h-[50px] shrink-0 items-center justify-between gap-6 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4">
          {/* Zone 1: Single-line Brand Lockup */}
          <div className="flex items-center gap-2.5 shrink-0 group cursor-default">
            <img
              src="/favicon.svg"
              alt="Control Systems Designer"
              className="h-6 w-6 rounded-md shrink-0 transition-transform duration-200 group-hover:scale-105"
            />
            <span className="text-[14px] font-semibold tracking-[-0.01em] text-[var(--text-primary)] whitespace-nowrap shrink-0">
              Control Systems Designer
            </span>
          </div>

          {/* Zone 2: Clean single-line navigation links */}
          <nav aria-label="Workspace navigation" className="hidden sm:flex items-center gap-6">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={cn(
                    'group relative py-3.5 text-[13px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors duration-150',
                    active
                      ? 'text-[var(--text-primary)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  )}
                >
                  {item.label}
                  {!active && (
                    <span className="pointer-events-none absolute bottom-0 left-0 right-0 h-[2px] scale-x-0 rounded-full bg-[var(--border-strong)] transition-transform duration-200 origin-center group-hover:scale-x-100" />
                  )}
                  {active && (
                    <motion.span
                      layoutId="nav-active-bar"
                      transition={SPRING_SNAPPY}
                      className="absolute bottom-0 left-0 right-0 h-[2px] rounded-full bg-[var(--accent)]"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Primary Simulation Actions */}
          <div className="flex items-center gap-2 shrink-0">
            <Button
              variant={liveRunning ? 'danger' : 'secondary'}
              size="sm"
              data-testid="header-live-toggle"
              onClick={handleToggleLiveRun}
            >
              {liveRunning ? (
                <>
                  <Square className="h-3 w-3 fill-current" />
                  <span>Stop</span>
                </>
              ) : (
                <>
                  <Activity className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Live</span>
                </>
              )}
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={isSimulating}
              onClick={() => executeSimulation(model, false, true)}
            >
              {isSimulating ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Play className="h-3.5 w-3.5 fill-current" />
              )}
              <span>{isSimulating ? 'Running…' : 'Run'}</span>
            </Button>
          </div>
        </header>

        {/* Secondary Compact Workspace Toolbar (below top header) */}
        <div className="flex h-[38px] shrink-0 items-center justify-between gap-3 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3">
          <div className="flex items-center gap-2 min-w-0">
            {activeTab === 'canvas' && (
              <Tooltip content={leftOpen ? 'Hide library sidebar' : 'Show library sidebar'}>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  aria-label="Toggle block library"
                  onClick={() => setLeftOpen((o) => !o)}
                >
                  <PanelLeft className="h-3.5 w-3.5" />
                </Button>
              </Tooltip>
            )}
            <span className="truncate text-xs font-medium text-[var(--text-secondary)]">
              {model.name}
            </span>
            <span className="hidden md:inline text-[11px] font-mono text-[var(--text-muted)] shrink-0">
              · {model.blocks.length} blocks · {model.config.solver.toUpperCase()}
            </span>
          </div>

          <div className="flex sm:hidden items-center gap-1">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={cn(
                    'relative px-2 py-1 text-[11px] font-medium rounded-md whitespace-nowrap transition-colors',
                    active ? 'text-[var(--accent)]' : 'text-[var(--text-secondary)]'
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId="nav-active-pill"
                      transition={SPRING_SNAPPY}
                      className="absolute inset-0 rounded-md bg-[var(--accent-soft)]"
                    />
                  )}
                  <span className="relative z-10">{item.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <Button
              variant="ghost"
              size="xs"
              aria-label="Open command palette"
              onClick={() => setCmdOpen(true)}
            >
              <Search className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Commands</span>
              <span className="hidden md:inline font-mono text-[10px] text-[var(--text-muted)]">⌘K</span>
            </Button>
            <Tooltip content="Save model to workspace">
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                aria-label="Save model"
                onClick={handleSaveModel}
              >
                <Save className="h-3.5 w-3.5" />
              </Button>
            </Tooltip>
            <Tooltip content={darkMode ? 'Light mode' : 'Dark mode'}>
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                aria-label="Toggle color theme"
                onClick={() => setDarkMode((d) => !d)}
              >
                {darkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
              </Button>
            </Tooltip>
            {activeTab === 'canvas' && (
              <Tooltip content={rightOpen ? 'Hide inspector' : 'Show inspector'}>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  aria-label="Toggle property inspector"
                  onClick={() => setRightOpen((o) => !o)}
                >
                  <PanelRight className="h-3.5 w-3.5" />
                </Button>
              </Tooltip>
            )}
          </div>
        </div>

        {/* Main Workspace Body */}
        <main className="flex flex-1 min-h-0 overflow-hidden relative">
          <AnimatePresence mode="wait">
            {activeTab === 'canvas' && (
              <motion.div
                key="tab-canvas"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0, transition: { duration: 0.08 } }}
                transition={{ duration: 0.16, ease: EASE_APPLE }}
                className="flex flex-1 min-w-0 min-h-0"
              >
                <AnimatePresence initial={false}>
                  {leftOpen && (
                    <motion.div
                      key="left-sidebar"
                      initial={{ width: 0, opacity: 0 }}
                      animate={{ width: 268, opacity: 1 }}
                      exit={{ width: 0, opacity: 0 }}
                      transition={{ duration: 0.24, ease: EASE_APPLE }}
                      className="hidden md:flex h-full shrink-0 overflow-hidden"
                    >
                      <BlockLibrarySidebar
                        presets={PRESET_MODELS}
                        savedModels={savedModels}
                        activeModelId={model.id}
                        onSelectModel={handleSelectModel}
                        onCreateBlankModel={handleCreateBlank}
                        onImportModel={handleImportModel}
                        onAddBlock={(t) => handleAddBlock(t)}
                      />
                    </motion.div>
                  )}
                </AnimatePresence>

                <div className="flex flex-1 flex-col min-w-0 min-h-0">
                  <div className="flex-1 min-h-0 relative">
                    <ModelCanvas
                      model={model}
                      simResult={simResult}
                      liveRunning={liveRunning}
                      selectedBlockIds={selectedBlockIds}
                      selectedConnectionId={selectedConnectionId}
                      onSelectBlocks={setSelectedBlockIds}
                      onSelectConnection={setSelectedConnectionId}
                      onMoveBlocks={handleMoveBlocks}
                      onAddBlock={handleAddBlock}
                      onConnect={handleConnect}
                      onDeleteSelected={handleDeleteSelected}
                      onAddAnnotation={(x, y) => {
                        setModel((prev) => ({
                          ...prev,
                          annotations: [
                            ...prev.annotations,
                            { id: uid('ann'), x, y, text: 'Annotation (double-click to edit)', fontSize: 12 },
                          ],
                        }));
                      }}
                      onUpdateAnnotation={(id, text) => {
                        setModel((prev) => ({
                          ...prev,
                          annotations: prev.annotations.map((a) => (a.id === id ? { ...a, text } : a)),
                        }));
                      }}
                      onAlignSelected={handleAlignSelected}
                      onUndo={handleUndo}
                      onRedo={handleRedo}
                      canUndo={history.length > 0}
                      canRedo={future.length > 0}
                      issueBlockIds={issueBlockIds}
                    />
                  </div>

                  <BottomConsole
                    model={model}
                    result={simResult}
                    open={consoleOpen}
                    isSimulating={isSimulating}
                    onToggleOpen={() => setConsoleOpen((o) => !o)}
                    requestedTab={requestedConsoleTab}
                    onClearRequestedTab={() => setRequestedConsoleTab(null)}
                    liveRunning={liveRunning}
                    onToggleLiveRun={handleToggleLiveRun}
                    onResetLive={handleResetLive}
                    liveSpec={liveSpec}
                    liveState={liveState}
                    liveControls={liveControls}
                    onUpdateLiveControls={handleUpdateLiveControls}
                    onInjectDisturbance={handleInjectDisturbance}
                    documentedFrames={documentedFrames}
                    onCaptureFrame={handleCaptureFrame}
                    onUpdateFrameNote={(id, note) =>
                      setDocumentedFrames((prev) =>
                        prev.map((f) => (f.id === id ? { ...f, note } : f))
                      )
                    }
                    onDeleteFrame={(id) =>
                      setDocumentedFrames((prev) => prev.filter((f) => f.id !== id))
                    }
                    onClearFrames={() => {
                      setDocumentedFrames([]);
                      toast.info('Cleared documented frames.');
                    }}
                  />
                </div>

                <AnimatePresence initial={false}>
                  {rightOpen && (
                    <motion.div
                      key="right-sidebar"
                      initial={{ width: 0, opacity: 0 }}
                      animate={{ width: 280, opacity: 1 }}
                      exit={{ width: 0, opacity: 0 }}
                      transition={{ duration: 0.24, ease: EASE_APPLE }}
                      className="hidden lg:flex h-full shrink-0 overflow-hidden"
                    >
                      <PropertyInspector
                        model={model}
                        selectedBlock={selectedBlock}
                        issues={simResult?.issues ?? []}
                        onUpdateBlockLabel={handleUpdateBlockLabel}
                        onUpdateBlockParam={handleUpdateBlockParam}
                        onResetBlockParams={handleResetBlockParams}
                        onDuplicateBlock={handleDuplicateBlock}
                        onDeleteBlock={(id) => {
                          const del = new Set([id]);
                          setModel((prev) => {
                            pushHistory(prev);
                            return {
                              ...prev,
                              blocks: prev.blocks.filter((b) => !del.has(b.id)),
                              connections: prev.connections.filter(
                                (c) => !del.has(c.sourceId) && !del.has(c.targetId)
                              ),
                            };
                          });
                          setSelectedBlockIds([]);
                        }}
                        onUpdateConfig={handleUpdateConfig}
                        onUpdateModelMeta={(patch) => setModel((prev) => ({ ...prev, ...patch }))}
                      />
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>
            )}

            {activeTab === 'analysis' && (
              <motion.div
                key="tab-analysis"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, transition: { duration: 0.08 } }}
                transition={{ duration: 0.18, ease: EASE_APPLE }}
                className="flex-1 min-w-0 min-h-0"
              >
                <AnalysisView
                  model={model}
                  simResult={simResult}
                  compilation={compilation}
                  analysis={analysis}
                  isLoading={isSimulating}
                />
              </motion.div>
            )}

            {activeTab === 'equations' && (
              <motion.div
                key="tab-equations"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, transition: { duration: 0.08 } }}
                transition={{ duration: 0.18, ease: EASE_APPLE }}
                className="flex-1 min-w-0 min-h-0"
              >
                <EquationsView
                  model={model}
                  compilation={compilation}
                  onApplyPidTuning={handleApplyPidTuning}
                  onUpdateConfig={handleUpdateConfig}
                />
              </motion.div>
            )}

            {activeTab === 'experiments' && (
              <motion.div
                key="tab-experiments"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, transition: { duration: 0.08 } }}
                transition={{ duration: 0.18, ease: EASE_APPLE }}
                className="flex-1 min-w-0 min-h-0"
              >
                <ExperimentsView
                  model={model}
                  simResult={simResult}
                  experiments={experiments}
                  onSaveExperiment={(exp) => setExperiments((prev) => [exp, ...prev])}
                  onDeleteExperiment={(id) => setExperiments((prev) => prev.filter((e) => e.id !== id))}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </main>

        <CommandPalette
          open={cmdOpen}
          onOpenChange={setCmdOpen}
          presets={PRESET_MODELS}
          darkMode={darkMode}
          onToggleTheme={() => setDarkMode((d) => !d)}
          onRunSim={() => executeSimulation(model, false, true)}
          onNavigate={setActiveTab}
          onSelectModel={handleSelectModel}
          onAddBlock={(type) => handleAddBlock(type)}
        />

        <Toaster position="top-center" offset={62} richColors closeButton />
      </div>
    </TooltipPrimitive.Provider>
  );
}
