import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Command } from 'cmdk';
import {
  Activity,
  Blocks,
  FileCode2,
  FlaskConical,
  Moon,
  Play,
  Plus,
  Search,
  Sun,
} from 'lucide-react';
import { BLOCK_DEFINITIONS } from '../engine/blocks';
import type { ModelDocument, WorkspaceTab } from '../types/control';
import { EASE_APPLE, SPRING_SNAPPY } from './ui/MotionPrimitives';

export function CommandPalette({
  open,
  onOpenChange,
  presets,
  darkMode,
  onToggleTheme,
  onRunSim,
  onNavigate,
  onSelectModel,
  onAddBlock,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  presets: ModelDocument[];
  darkMode: boolean;
  onToggleTheme: () => void;
  onRunSim: () => void;
  onNavigate: (tab: WorkspaceTab) => void;
  onSelectModel: (m: ModelDocument) => void;
  onAddBlock: (type: string) => void;
}) {
  const [query, setQuery] = useState('');

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        onOpenChange(!open);
      } else if (e.key === 'Escape' && open) {
        e.preventDefault();
        onOpenChange(false);
      }
    };
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  }, [open, onOpenChange]);

  const exec = (fn: () => void) => {
    fn();
    onOpenChange(false);
    setQuery('');
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="cmd-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16, ease: EASE_APPLE }}
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/35 pt-[14vh] backdrop-blur-[3px]"
          onClick={() => onOpenChange(false)}
        >
          <motion.div
            key="cmd-panel"
            initial={{ opacity: 0, y: -14, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.97 }}
            transition={SPRING_SNAPPY}
            className="liquid-glass w-full max-w-[540px] overflow-hidden rounded-2xl mx-4"
            onClick={(e) => e.stopPropagation()}
          >
            <Command className="w-full">
          <div className="flex items-center gap-2 border-b border-[var(--border-hairline)] px-3.5">
            <Search className="h-4 w-4 text-[var(--text-muted)] shrink-0" />
            <Command.Input
              autoFocus
              value={query}
              onValueChange={setQuery}
              placeholder="Jump to view, load example, or add a block..."
              className="h-11 w-full bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none"
            />
          </div>
          <Command.List className="max-h-[340px] overflow-y-auto p-2">
            <Command.Empty className="py-6 text-center text-xs text-[var(--text-muted)]">
              No matching commands.
            </Command.Empty>

            <Command.Group heading="Actions" className="px-2 py-1 text-[10.5px] font-semibold text-[var(--text-muted)]">
              <Command.Item
                onSelect={() => exec(onRunSim)}
                className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs text-[var(--text-primary)] aria-selected:bg-[var(--accent-soft)] aria-selected:text-[var(--accent)]"
              >
                <Play className="h-3.5 w-3.5" />
                <span>Run Simulation</span>
              </Command.Item>
              <Command.Item
                onSelect={() => exec(onToggleTheme)}
                className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs text-[var(--text-primary)] aria-selected:bg-[var(--accent-soft)] aria-selected:text-[var(--accent)]"
              >
                {darkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
                <span>Switch to {darkMode ? 'Light' : 'Dark'} Mode</span>
              </Command.Item>
            </Command.Group>

            <Command.Group heading="Workspaces" className="mt-1 px-2 py-1 text-[10.5px] font-semibold text-[var(--text-muted)]">
              <Command.Item
                onSelect={() => exec(() => onNavigate('canvas'))}
                className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs text-[var(--text-primary)] aria-selected:bg-[var(--accent-soft)] aria-selected:text-[var(--accent)]"
              >
                <Blocks className="h-3.5 w-3.5" />
                <span>Model Canvas</span>
              </Command.Item>
              <Command.Item
                onSelect={() => exec(() => onNavigate('analysis'))}
                className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs text-[var(--text-primary)] aria-selected:bg-[var(--accent-soft)] aria-selected:text-[var(--accent)]"
              >
                <Activity className="h-3.5 w-3.5" />
                <span>Analysis (Bode, Nyquist, Root Locus)</span>
              </Command.Item>
              <Command.Item
                onSelect={() => exec(() => onNavigate('equations'))}
                className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs text-[var(--text-primary)] aria-selected:bg-[var(--accent-soft)] aria-selected:text-[var(--accent)]"
              >
                <FileCode2 className="h-3.5 w-3.5" />
                <span>Equations, Tuning & Compilation</span>
              </Command.Item>
              <Command.Item
                onSelect={() => exec(() => onNavigate('experiments'))}
                className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs text-[var(--text-primary)] aria-selected:bg-[var(--accent-soft)] aria-selected:text-[var(--accent)]"
              >
                <FlaskConical className="h-3.5 w-3.5" />
                <span>Experiments & Parameter Sweep</span>
              </Command.Item>
            </Command.Group>

            <Command.Group heading="Reference Models" className="mt-1 px-2 py-1 text-[10.5px] font-semibold text-[var(--text-muted)]">
              {presets.map((m) => (
                <Command.Item
                  key={m.id}
                  onSelect={() => exec(() => onSelectModel(m))}
                  className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs text-[var(--text-primary)] aria-selected:bg-[var(--accent-soft)] aria-selected:text-[var(--accent)]"
                >
                  <span>{m.name}</span>
                  <span className="font-mono text-[10px] text-[var(--text-muted)]">{m.blocks.length} blocks</span>
                </Command.Item>
              ))}
            </Command.Group>

            <Command.Group heading="Add Block (57)" className="mt-1 px-2 py-1 text-[10.5px] font-semibold text-[var(--text-muted)]">
              {BLOCK_DEFINITIONS.slice(0, query ? 57 : 12).map((def) => (
                <Command.Item
                  key={def.type}
                  onSelect={() => exec(() => onAddBlock(def.type))}
                  className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs text-[var(--text-primary)] aria-selected:bg-[var(--accent-soft)] aria-selected:text-[var(--accent)]"
                >
                  <div className="flex items-center gap-2">
                    <Plus className="h-3 w-3 text-[var(--text-muted)]" />
                    <span>{def.name}</span>
                  </div>
                  <span className="text-[10.5px] text-[var(--text-muted)]">{def.category}</span>
                </Command.Item>
              ))}
            </Command.Group>
          </Command.List>
        </Command>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
