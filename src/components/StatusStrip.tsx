import React from 'react';
import { AlertCircle, AlertTriangle, Maximize2, Minimize2 } from 'lucide-react';
import type { CursorPosition, Diagnostic, KeymapMode, VimMode, WorkspaceFile } from '../types/editor';
import { en } from '../i18n/en';

interface StatusStripProps {
  file: WorkspaceFile;
  cursor: CursorPosition;
  extraCursorCount: number;
  lineCount: number;
  diagnostics: Diagnostic[];
  keymapMode: KeymapMode;
  vimMode: VimMode;
  bottomOpen: boolean;
  zenMode: boolean;
  onToggleEol: () => void;
  onOpenProblems: () => void;
  onOpenUndoTree: () => void;
  onOpenLanguages: () => void;
  onCycleKeymap: () => void;
  onToggleTerminal: () => void;
  onToggleZen: () => void;
}

export const StatusStrip: React.FC<StatusStripProps> = ({
  file,
  cursor,
  extraCursorCount,
  lineCount,
  diagnostics,
  keymapMode,
  vimMode,
  bottomOpen,
  zenMode,
  onToggleEol,
  onOpenProblems,
  onOpenUndoTree,
  onOpenLanguages,
  onCycleKeymap,
  onToggleTerminal,
  onToggleZen,
}) => {
  const errorCount = diagnostics.filter((d) => d.severity === 'error').length;
  const warnCount = diagnostics.filter((d) => d.severity === 'warning').length;
  const isDirty = file.content !== file.savedContent;

  const keymapLabel =
    keymapMode === 'vim'
      ? `VIM · ${vimMode}`
      : keymapMode === 'emacs'
        ? 'Emacs'
        : 'Standard';

  return (
    <footer
      role="status"
      aria-live="polite"
      className="h-[26px] shrink-0 flex items-center justify-between px-4 border-t border-hairline bg-canvas text-[11px] text-ink-secondary select-none"
    >
      {/* Left metadata — unboxed editorial text separated by middots */}
      <div className="flex items-center gap-2.5 min-w-0 overflow-hidden">
        <span className="font-code tabular-nums text-ink-primary whitespace-nowrap">
          Ln {cursor.line + 1}, Col {cursor.col + 1}
        </span>

        {extraCursorCount > 0 && (
          <>
            <span className="text-ink-faint" aria-hidden="true">·</span>
            <span className="font-code tabular-nums text-ink-primary whitespace-nowrap">
              {extraCursorCount + 1} {en.status.cursors}
            </span>
          </>
        )}

        <span className="text-ink-faint" aria-hidden="true">·</span>

        <span className="font-code tabular-nums whitespace-nowrap">
          {lineCount.toLocaleString()} {en.status.lines}
        </span>

        <span className="text-ink-faint" aria-hidden="true">·</span>

        <button
          type="button"
          onClick={onOpenProblems}
          className="flex items-center gap-2 hover:text-ink-primary transition-colors duration-100 whitespace-nowrap"
          title="Inspect Diagnostics"
        >
          <span
            className={`inline-flex items-center gap-1 tabular-nums ${
              errorCount > 0 ? 'text-diag-error font-medium' : 'text-ink-muted'
            }`}
          >
            <AlertCircle className="w-3 h-3" strokeWidth={1.6} />
            {errorCount} {errorCount === 1 ? en.status.error : en.status.errors}
          </span>
          <span
            className={`inline-flex items-center gap-1 tabular-nums ${
              warnCount > 0 ? 'text-diag-warn font-medium' : 'text-ink-muted'
            }`}
          >
            <AlertTriangle className="w-3 h-3" strokeWidth={1.6} />
            {warnCount} {warnCount === 1 ? en.status.warn : en.status.warns}
          </span>
        </button>

        <span className="hidden md:inline text-ink-faint" aria-hidden="true">·</span>
        <span className="hidden md:inline whitespace-nowrap">
          {isDirty ? en.status.unsaved : en.status.saved}
        </span>
      </div>

      {/* Right controls — clean typography only */}
      <div className="flex items-center gap-2.5 shrink-0">
        {file.largeFileMode && (
          <>
            <span className="text-ink-primary font-medium whitespace-nowrap">
              {en.status.largeFile}
            </span>
            <span className="text-ink-faint" aria-hidden="true">·</span>
          </>
        )}

        <button
          type="button"
          onClick={onCycleKeymap}
          className={`font-code hover:text-ink-primary transition-colors duration-100 whitespace-nowrap ${
            keymapMode !== 'standard' ? 'text-ink-primary font-medium' : ''
          }`}
          title="Click to cycle keybindings: Standard / Vim / Emacs"
        >
          {keymapLabel}
        </button>

        <span className="hidden sm:inline text-ink-faint" aria-hidden="true">·</span>

        <button
          type="button"
          onClick={onToggleTerminal}
          className={`hidden sm:inline hover:text-ink-primary transition-colors duration-100 whitespace-nowrap ${
            bottomOpen ? 'text-ink-primary font-medium' : ''
          }`}
          title="Toggle Terminal, Tasks & DAP (Ctrl+`)"
        >
          {en.actions.terminal}
        </button>

        <span className="hidden lg:inline text-ink-faint" aria-hidden="true">·</span>

        <button
          type="button"
          onClick={onOpenUndoTree}
          className="hidden lg:inline hover:text-ink-primary transition-colors duration-100 whitespace-nowrap"
          title="Open Branching Undo Tree (Ctrl+U)"
        >
          {en.actions.undoTree} ({file.undoTree.nodes.length})
        </button>

        <span className="hidden sm:inline text-ink-faint" aria-hidden="true">·</span>

        <span className="hidden md:inline font-code whitespace-nowrap">{file.encoding}</span>
        <span className="hidden md:inline text-ink-faint" aria-hidden="true">·</span>

        <button
          type="button"
          onClick={onToggleEol}
          className="font-code hover:text-ink-primary transition-colors duration-100 whitespace-nowrap"
          title="Toggle Line Endings (LF / CRLF)"
        >
          {file.eol}
        </button>

        <span className="text-ink-faint" aria-hidden="true">·</span>
        <button
          type="button"
          onClick={onOpenLanguages}
          className="capitalize hover:text-ink-primary transition-colors duration-100 whitespace-nowrap"
          title="Configure Languages, Grammars & Local LSP"
        >
          {file.language}
        </button>
        <span className="text-ink-faint" aria-hidden="true">·</span>

        <button
          type="button"
          onClick={onToggleZen}
          className="inline-flex items-center gap-1 hover:text-ink-primary transition-colors duration-100 whitespace-nowrap"
          title={zenMode ? 'Exit Distraction-Free Focus' : 'Distraction-Free Focus Mode'}
        >
          {zenMode ? (
            <>
              <Minimize2 className="w-3 h-3" strokeWidth={1.5} />
              <span>{en.actions.exitZen}</span>
            </>
          ) : (
            <>
              <Maximize2 className="w-3 h-3" strokeWidth={1.5} />
              <span>{en.actions.zen}</span>
            </>
          )}
        </button>
      </div>
    </footer>
  );
};
