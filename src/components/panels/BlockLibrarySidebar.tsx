import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronRight, FolderPlus, Plus, Search, Upload } from 'lucide-react';
import type { BlockCategory, ModelDocument } from '../../types/control';
import { BLOCK_CATEGORIES, BLOCK_DEFINITIONS } from '../../engine/blocks';
import { cn } from '../../lib/utils';
import { EASE_APPLE, PanelSkeleton, SPRING_SNAPPY } from '../ui/MotionPrimitives';
import { Button, Input, SegmentedControl } from '../ui/primitives';

export function BlockLibrarySidebar({
  presets,
  savedModels,
  activeModelId,
  onSelectModel,
  onCreateBlankModel,
  onImportModel,
  onAddBlock,
}: {
  presets: ModelDocument[];
  savedModels: ModelDocument[];
  activeModelId: string;
  onSelectModel: (model: ModelDocument) => void;
  onCreateBlankModel: () => void;
  onImportModel: (file: File) => void;
  onAddBlock: (type: string) => void;
}) {
  const [pane, setPane] = useState<'library' | 'models'>('library');
  const [modelsLoading, setModelsLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [openCategories, setOpenCategories] = useState<Record<string, boolean>>({
    Sources: true,
    Controllers: true,
    Continuous: true,
    'Math Operations': true,
  });

  const handlePaneChange = (next: 'library' | 'models') => {
    setPane(next);
    if (next === 'models') {
      setModelsLoading(true);
      window.setTimeout(() => setModelsLoading(false), 200);
    }
  };

  const filteredByCategory = useMemo(() => {
    const q = search.trim().toLowerCase();
    const map = new Map<BlockCategory, typeof BLOCK_DEFINITIONS>();
    for (const cat of BLOCK_CATEGORIES) {
      const items = BLOCK_DEFINITIONS.filter((def) => {
        if (def.category !== cat) return false;
        if (!q) return true;
        return (
          def.name.toLowerCase().includes(q) ||
          def.shortLabel.toLowerCase().includes(q) ||
          def.description.toLowerCase().includes(q) ||
          def.category.toLowerCase().includes(q)
        );
      });
      if (items.length > 0) map.set(cat, items);
    }
    return map;
  }, [search]);

  const totalMatches = useMemo(
    () => Array.from(filteredByCategory.values()).reduce((sum, list) => sum + list.length, 0),
    [filteredByCategory]
  );

  const toggleCat = (cat: string) => {
    setOpenCategories((prev) => ({ ...prev, [cat]: !prev[cat] }));
  };

  return (
    <aside className="flex h-full w-[256px] shrink-0 flex-col border-r border-[var(--border-hairline)] bg-[var(--bg-surface)]">
      <div className="border-b border-[var(--border-hairline)] p-2.5">
        <SegmentedControl
          value={pane}
          onChange={handlePaneChange}
          className="w-full"
          options={[
            { value: 'library', label: 'Library (57)' },
            { value: 'models', label: 'Models' },
          ]}
        />
      </div>

      <AnimatePresence mode="wait" initial={false}>
        {pane === 'library' ? (
          <motion.div
            key="lib"
            initial={{ opacity: 0, x: -6 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -6 }}
            transition={{ duration: 0.18, ease: EASE_APPLE }}
            className="flex flex-1 flex-col min-h-0"
          >
            <div className="p-2.5 pb-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
                <Input
                  aria-label="Search blocks"
                  placeholder="Search 57 blocks..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="pl-8"
                />
              </div>
              <div className="mt-1.5 flex items-center justify-between px-0.5 text-[11px] text-[var(--text-muted)]">
                <span>{totalMatches} blocks</span>
                <span>Click or drag to add</span>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-2 pb-4">
              {Array.from(filteredByCategory.entries()).map(([cat, defs]) => {
                const isOpen = Boolean(search.trim()) || openCategories[cat];
                return (
                  <div key={cat} className="mb-1">
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => toggleCat(cat)}
                      className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-[11.5px] font-semibold text-[var(--text-secondary)] transition-colors duration-150 hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <span className="truncate">{cat}</span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
                          {defs.length}
                        </span>
                        <ChevronRight
                          className={cn(
                            'h-3 w-3 text-[var(--text-muted)] transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)]',
                            isOpen && 'rotate-90'
                          )}
                        />
                      </div>
                    </button>

                    <AnimatePresence initial={false}>
                      {isOpen && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.2, ease: EASE_APPLE }}
                          className="overflow-hidden"
                        >
                          <div className="mt-0.5 space-y-0.5 pl-1">
                            {defs.map((def) => (
                              <motion.button
                                key={def.type}
                                type="button"
                                draggable
                                whileHover={{ x: 3 }}
                                whileTap={{ scale: 0.975 }}
                                transition={SPRING_SNAPPY}
                                onDragStart={(e) => {
                                  const ev = e as unknown as React.DragEvent<HTMLButtonElement>;
                                  ev.dataTransfer?.setData('application/x-control-block', def.type);
                                  if (ev.dataTransfer) ev.dataTransfer.effectAllowed = 'copy';
                                }}
                                onClick={() => onAddBlock(def.type)}
                                title={`${def.description}\n${def.equation}`}
                                className="group flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition-colors duration-150 hover:bg-[var(--bg-subtle)] cursor-grab active:cursor-grabbing"
                              >
                                <div className="min-w-0">
                                  <div className="truncate text-xs font-medium text-[var(--text-primary)] transition-colors group-hover:text-[var(--accent)]">
                                    {def.name}
                                  </div>
                                  <div className="truncate font-mono text-[10px] text-[var(--text-muted)]">
                                    {def.shortLabel} · {def.domain}
                                  </div>
                                </div>
                                <Plus className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)] opacity-0 transition-all duration-150 group-hover:opacity-100 group-hover:text-[var(--accent)] group-hover:rotate-90" />
                              </motion.button>
                            ))}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              })}

              {totalMatches === 0 && (
                <div className="px-3 py-8 text-center text-xs text-[var(--text-muted)]">
                  No blocks match "{search}".
                </div>
              )}
            </div>
          </motion.div>
        ) : (
          <motion.div
            key="models"
            initial={{ opacity: 0, x: 6 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 6 }}
            transition={{ duration: 0.18, ease: EASE_APPLE }}
            className="flex-1 overflow-y-auto p-2.5 space-y-4"
          >
            <div className="flex items-center gap-1.5">
              <Button variant="secondary" size="xs" className="flex-1" onClick={onCreateBlankModel}>
                <FolderPlus className="h-3.5 w-3.5" />
                <span>New</span>
              </Button>
              <label className="flex-1">
                <input
                  type="file"
                  accept=".json"
                  className="sr-only"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) onImportModel(file);
                    e.currentTarget.value = '';
                  }}
                />
                <span className="inline-flex h-7 w-full items-center justify-center gap-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-primary)] transition-all duration-150 hover:bg-[var(--bg-subtle)] hover:border-[var(--border-strong)] active:scale-[0.97] cursor-pointer">
                  <Upload className="h-3.5 w-3.5" />
                  <span>Import</span>
                </span>
              </label>
            </div>

            {modelsLoading ? (
              <PanelSkeleton items={5} />
            ) : (
              <>
                <div>
                  <p className="mb-1.5 px-1.5 text-[11px] font-semibold text-[var(--text-muted)]">
                    Real-World Templates ({presets.length})
                  </p>
                  <div className="space-y-1">
                    {presets.map((m, idx) => {
                      const active = m.id === activeModelId;
                      return (
                        <motion.button
                          key={m.id}
                          type="button"
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          whileHover={{ x: 3, scale: 1.01 }}
                          whileTap={{ scale: 0.98 }}
                          transition={{
                            opacity: { duration: 0.2, delay: idx * 0.03 },
                            y: { ...SPRING_SNAPPY, delay: idx * 0.03 },
                            x: SPRING_SNAPPY,
                            scale: SPRING_SNAPPY,
                          }}
                          onClick={() => onSelectModel(m)}
                          className={cn(
                            'w-full rounded-lg border px-2.5 py-2 text-left transition-colors duration-150 cursor-pointer',
                            active
                              ? 'border-[var(--accent)]/30 bg-[var(--accent-soft)] text-[var(--accent)] shadow-2xs'
                              : 'border-transparent hover:border-[var(--border-hairline)] hover:bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                          )}
                        >
                          <div className="truncate text-xs font-semibold">{m.name}</div>
                          <div className="truncate text-[10.5px] text-[var(--text-secondary)]">
                            {m.domainNote || `${m.blocks.length} blocks · ${m.config.duration}s`}
                          </div>
                          <div className="truncate font-mono text-[9.5px] text-[var(--text-muted)] mt-0.5">
                            {m.blocks.length} blocks · {m.config.duration}s · {m.config.solver.toUpperCase()}
                          </div>
                        </motion.button>
                      );
                    })}
                  </div>
                </div>

                {savedModels.length > 0 && (
                  <div>
                    <p className="mb-1.5 px-1.5 text-[11px] font-semibold text-[var(--text-muted)]">
                      Saved Workspace Models
                    </p>
                    <div className="space-y-1">
                      {savedModels.map((m, idx) => {
                        const active = m.id === activeModelId;
                        return (
                          <motion.button
                            key={m.id}
                            type="button"
                            initial={{ opacity: 0, y: 6 }}
                            animate={{ opacity: 1, y: 0 }}
                            whileHover={{ x: 3, scale: 1.01 }}
                            whileTap={{ scale: 0.98 }}
                            transition={{
                              opacity: { duration: 0.2, delay: idx * 0.03 },
                              y: { ...SPRING_SNAPPY, delay: idx * 0.03 },
                              x: SPRING_SNAPPY,
                              scale: SPRING_SNAPPY,
                            }}
                            onClick={() => onSelectModel(m)}
                            className={cn(
                              'w-full rounded-lg border px-2.5 py-2 text-left transition-colors duration-150 cursor-pointer',
                              active
                                ? 'border-[var(--accent)]/30 bg-[var(--accent-soft)] text-[var(--accent)]'
                                : 'border-transparent hover:border-[var(--border-hairline)] hover:bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                            )}
                          >
                            <div className="truncate text-xs font-semibold">{m.name}</div>
                            <div className="truncate text-[10.5px] text-[var(--text-muted)]">
                              {m.blocks.length} blocks · {m.config.solver.toUpperCase()}
                            </div>
                          </motion.button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </aside>
  );
}
