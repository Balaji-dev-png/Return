import React, { useEffect, useMemo, useState } from 'react';
import { Check, GitMerge, RotateCcw, X } from 'lucide-react';
import type { MergeConflictBlock, WorkspaceFile } from '../types/editor';
import { parseMergeConflicts, resolveMergeConflictBlock } from '../engine/phase5Engine';

interface MergeEditorModalProps {
  open: boolean;
  file: WorkspaceFile | null;
  onApplyResolved: (fileId: string, resolvedContent: string) => void;
  onClose: () => void;
}

export const MergeEditorModal: React.FC<MergeEditorModalProps> = ({
  open,
  file,
  onApplyResolved,
  onClose,
}) => {
  const [workingText, setWorkingText] = useState('');
  const [activeConflictIdx, setActiveConflictIdx] = useState(0);

  useEffect(() => {
    if (open && file) {
      setWorkingText(file.content);
      setActiveConflictIdx(0);
    }
  }, [open, file?.id, file?.content]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const conflicts: MergeConflictBlock[] = useMemo(
    () => parseMergeConflicts(workingText),
    [workingText]
  );

  const selectedConflict = conflicts[Math.min(activeConflictIdx, Math.max(0, conflicts.length - 1))] ?? null;

  if (!open || !file) return null;

  const handleResolveOne = (
    block: MergeConflictBlock,
    choice: 'current' | 'incoming' | 'both'
  ) => {
    const updated = resolveMergeConflictBlock(workingText, block, choice);
    setWorkingText(updated);
    setActiveConflictIdx(0);
  };

  const handleResolveAll = (choice: 'current' | 'incoming' | 'both') => {
    let text = workingText;
    let remaining = parseMergeConflicts(text);
    while (remaining.length > 0) {
      text = resolveMergeConflictBlock(text, remaining[0], choice);
      remaining = parseMergeConflicts(text);
    }
    setWorkingText(text);
    setActiveConflictIdx(0);
  };

  const handleInsertDemoConflict = () => {
    const sample = [
      '<<<<<<< HEAD (Current Change)',
      'const maxConnections = 64;',
      'const mode = "monolith-local";',
      '=======',
      'const maxConnections = 128;',
      'const mode = "docked-workbench";',
      '>>>>>>> feature/workbench-parity (Incoming Change)',
    ].join('\n');
    setWorkingText((prev) => (prev.endsWith('\n') ? prev + '\n' + sample + '\n' : prev + '\n\n' + sample + '\n'));
  };

  const currentLines = selectedConflict ? selectedConflict.currentText.split('\n') : [];
  const incomingLines = selectedConflict ? selectedConflict.incomingText.split('\n') : [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-canvas/85 backdrop-blur-[1px] p-4"
      role="dialog"
      aria-modal="true"
      aria-label="3-Way Merge Editor"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-6xl h-[86vh] flex flex-col border border-hairline-strong bg-canvas animate-monolith-modal overflow-hidden">
        {/* Top bar */}
        <div className="flex items-center justify-between px-4 py-2.5 border-b border-hairline bg-surface shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <GitMerge className="w-4 h-4 text-ink-primary shrink-0" strokeWidth={1.5} />
            <span className="text-[12px] font-semibold tracking-wide text-ink-primary">
              3-Way Merge Editor
            </span>
            <span className="text-[11px] font-code text-ink-muted truncate">
              {file.path}
            </span>
            <span className="text-[10px] font-code px-1.5 py-0.5 border border-hairline text-ink-secondary tabular-nums">
              {conflicts.length} conflict{conflicts.length === 1 ? '' : 's'} remaining
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {conflicts.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => handleResolveAll('current')}
                  className="px-2 py-1 text-[11px] border border-hairline text-ink-secondary hover:text-ink-primary hover:border-ink-primary transition-colors cursor-pointer"
                >
                  All Current
                </button>
                <button
                  type="button"
                  onClick={() => handleResolveAll('incoming')}
                  className="px-2 py-1 text-[11px] border border-hairline text-ink-secondary hover:text-ink-primary hover:border-ink-primary transition-colors cursor-pointer"
                >
                  All Incoming
                </button>
                <button
                  type="button"
                  onClick={() => handleResolveAll('both')}
                  className="px-2 py-1 text-[11px] border border-hairline text-ink-secondary hover:text-ink-primary hover:border-ink-primary transition-colors cursor-pointer"
                >
                  All Both
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setWorkingText(file.content)}
              className="flex items-center gap-1 px-2 py-1 text-[11px] border border-hairline text-ink-muted hover:text-ink-primary transition-colors cursor-pointer"
              title="Reset merge buffer to file contents"
            >
              <RotateCcw className="w-3 h-3" strokeWidth={1.5} />
              Reset
            </button>
            <button
              type="button"
              onClick={() => {
                onApplyResolved(file.id, workingText);
                onClose();
              }}
              className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium border border-ink-primary bg-ink-primary text-canvas hover:opacity-90 transition-opacity cursor-pointer"
            >
              <Check className="w-3 h-3" strokeWidth={1.8} />
              Complete Merge
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1 text-ink-muted hover:text-ink-primary transition-colors cursor-pointer"
              aria-label="Close Merge Editor"
            >
              <X className="w-4 h-4" strokeWidth={1.5} />
            </button>
          </div>
        </div>

        {/* Conflict navigator bar */}
        <div className="flex items-center justify-between px-4 py-1.5 border-b border-hairline bg-canvas text-[11px] shrink-0">
          <div className="flex items-center gap-2 overflow-x-auto">
            {conflicts.length === 0 ? (
              <span className="text-ink-secondary font-code">
                No conflict markers (&lt;&lt;&lt;&lt;&lt;&lt;&lt;) found in buffer.
              </span>
            ) : (
              conflicts.map((c, idx) => (
                <button
                  key={c.index}
                  type="button"
                  onClick={() => setActiveConflictIdx(idx)}
                  className={`px-2 py-0.5 text-[10px] font-code border transition-colors cursor-pointer whitespace-nowrap ${
                    idx === activeConflictIdx
                      ? 'border-ink-primary bg-ink-primary text-canvas'
                      : 'border-hairline text-ink-secondary hover:border-ink-primary hover:text-ink-primary'
                  }`}
                >
                  Conflict #{idx + 1} (L{c.startLine + 1}–L{c.endLine + 1})
                </button>
              ))
            )}
          </div>
          {conflicts.length === 0 && (
            <button
              type="button"
              onClick={handleInsertDemoConflict}
              className="px-2 py-0.5 text-[10px] font-code border border-hairline text-ink-muted hover:text-ink-primary hover:border-ink-primary transition-colors cursor-pointer shrink-0"
            >
              + Insert Sample Conflict
            </button>
          )}
        </div>

        {/* Top half: Side-by-side Current (left) vs Incoming (right) */}
        <div className="grid grid-cols-1 md:grid-cols-2 border-b border-hairline h-[44%] min-h-[180px] shrink-0 overflow-hidden">
          {/* Current (HEAD) */}
          <div className="flex flex-col border-b md:border-b-0 md:border-r border-hairline min-h-0 overflow-hidden">
            <div className="flex items-center justify-between px-3 py-1.5 border-b border-hairline bg-surface text-[11px] shrink-0">
              <span className="font-semibold text-ink-primary truncate">
                Current ({selectedConflict?.currentLabel ?? 'HEAD'})
              </span>
              {selectedConflict && (
                <button
                  type="button"
                  onClick={() => handleResolveOne(selectedConflict, 'current')}
                  className="px-2 py-0.5 text-[10px] font-code border border-ink-primary text-ink-primary hover:bg-ink-primary hover:text-canvas transition-colors cursor-pointer"
                >
                  Accept Current
                </button>
              )}
            </div>
            <div className="flex-1 overflow-auto font-code text-[12px] leading-6 bg-canvas">
              {selectedConflict ? (
                currentLines.map((line, i) => (
                  <div
                    key={i}
                    className="flex items-stretch diff-hatch-removed border-b border-hairline/40"
                  >
                    <span className="w-10 px-2 text-right text-[10px] text-ink-muted select-none border-r border-hairline tabular-nums">
                      {selectedConflict.startLine + 2 + i}
                    </span>
                    <span className="px-2.5 text-ink-primary whitespace-pre flex-1">
                      {line || ' '}
                    </span>
                  </div>
                ))
              ) : (
                <div className="p-4 text-[11px] text-ink-muted">
                  All conflicts resolved — review the merged result below and click Complete Merge.
                </div>
              )}
            </div>
          </div>

          {/* Incoming */}
          <div className="flex flex-col min-h-0 overflow-hidden">
            <div className="flex items-center justify-between px-3 py-1.5 border-b border-hairline bg-surface text-[11px] shrink-0">
              <span className="font-semibold text-ink-primary truncate">
                Incoming ({selectedConflict?.incomingLabel ?? 'branch'})
              </span>
              {selectedConflict && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleResolveOne(selectedConflict, 'both')}
                    className="px-2 py-0.5 text-[10px] font-code border border-hairline text-ink-secondary hover:border-ink-primary hover:text-ink-primary transition-colors cursor-pointer"
                  >
                    Accept Both
                  </button>
                  <button
                    type="button"
                    onClick={() => handleResolveOne(selectedConflict, 'incoming')}
                    className="px-2 py-0.5 text-[10px] font-code border border-ink-primary text-ink-primary hover:bg-ink-primary hover:text-canvas transition-colors cursor-pointer"
                  >
                    Accept Incoming
                  </button>
                </div>
              )}
            </div>
            <div className="flex-1 overflow-auto font-code text-[12px] leading-6 bg-canvas">
              {selectedConflict ? (
                incomingLines.map((line, i) => (
                  <div
                    key={i}
                    className="flex items-stretch diff-tint-added border-b border-hairline/40"
                  >
                    <span className="w-10 px-2 text-right text-[10px] text-ink-muted select-none border-r border-hairline tabular-nums">
                      {selectedConflict.sepLine + 2 + i}
                    </span>
                    <span className="px-2.5 text-ink-primary whitespace-pre flex-1">
                      {line || ' '}
                    </span>
                  </div>
                ))
              ) : (
                <div className="p-4 text-[11px] text-ink-muted">
                  No incoming conflict hunks remaining.
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Bottom half: Live Editable Merged Result */}
        <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
          <div className="flex items-center justify-between px-3 py-1.5 border-b border-hairline bg-surface text-[11px] shrink-0">
            <span className="font-semibold text-ink-primary">
              Result (Editable Merged Buffer)
            </span>
            <span className="text-[10px] font-code text-ink-muted tabular-nums">
              {workingText.split('\n').length} lines · Proposal A Monochrome Diff
            </span>
          </div>
          <textarea
            value={workingText}
            onChange={(e) => setWorkingText(e.target.value)}
            spellCheck={false}
            className="flex-1 w-full p-3 bg-canvas text-ink-primary font-code text-[12px] leading-6 resize-none outline-none border-0"
            aria-label="Merged Result Buffer"
          />
        </div>
      </div>
    </div>
  );
};
