import React from 'react';
import { GitBranch, Maximize2, Minimize2, ShieldAlert, ShieldCheck, User } from 'lucide-react';
import type {
  CursorPosition,
  Diagnostic,
  EditorViewMode,
  KeymapMode,
  RemoteTargetState,
  VimMode,
  WorkspaceFile,
} from '../types/editor';
import { en } from '../i18n/en';

interface StatusStripProps {
  file: WorkspaceFile | null;
  cursor: CursorPosition;
  extraCursorCount: number;
  lineCount: number;
  diagnostics: Diagnostic[];
  keymapMode: KeymapMode;
  vimMode: VimMode;
  tabSize: number;
  insertSpaces: boolean;
  viewMode: EditorViewMode;
  bottomOpen: boolean;
  zenMode: boolean;
  centeredLayout: boolean;
  workspaceTrusted: boolean;
  activeProfileName: string;
  gitBranch?: string;
  blameInfo?: { sha: string; author: string; summary: string; relativeTime: string } | null;
  onOpenGit?: () => void;
  onToggleEol: () => void;
  onCycleEncoding: () => void;
  onDetectIndentation: () => void;
  onToggleViewMode: () => void;
  onOpenProblems: () => void;
  onOpenUndoTree: () => void;
  onOpenLanguages: () => void;
  onCycleKeymap: () => void;
  onCycleProfile: () => void;
  onOpenTrustDialog: () => void;
  onToggleTerminal: () => void;
  onToggleCentered: () => void;
  onToggleZen: () => void;
  remoteTarget?: RemoteTargetState;
  onOpenRemote?: () => void;
}

export const StatusStrip: React.FC<StatusStripProps> = ({
  file,
  cursor,
  extraCursorCount,
  lineCount,
  diagnostics,
  keymapMode,
  vimMode,
  tabSize,
  insertSpaces,
  viewMode,
  bottomOpen,
  zenMode,
  centeredLayout,
  workspaceTrusted,
  activeProfileName,
  gitBranch,
  blameInfo,
  onOpenGit,
  onToggleEol,
  onCycleEncoding,
  onDetectIndentation,
  onToggleViewMode,
  onOpenProblems,
  onOpenUndoTree,
  onOpenLanguages,
  onCycleKeymap,
  onCycleProfile,
  onOpenTrustDialog,
  onToggleTerminal,
  onToggleCentered,
  onToggleZen,
  remoteTarget,
  onOpenRemote,
}) => {
  const errorCount = diagnostics.filter((d) => d.severity === 'error').length;
  const warnCount = diagnostics.filter((d) => d.severity === 'warning').length;
  const isDirty = file ? file.content !== file.savedContent : false;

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
      className="h-[26px] shrink-0 flex items-center justify-between px-3 border-t border-hairline bg-canvas text-[11px] text-ink-secondary select-none"
    >
      {/* Left metadata — Proposal A monochrome markers & unboxed editorial typography */}
      <div className="flex items-center gap-2.5 min-w-0 overflow-hidden">
        {onOpenRemote && (
          <button
            type="button"
            onClick={onOpenRemote}
            title={`Remote Target: ${remoteTarget?.label ?? 'Local'} (${remoteTarget?.detail ?? 'Local Disk'}) — click to connect SSH or Windows WSL`}
            className={`inline-flex items-center gap-1 px-1.5 font-code text-[10.5px] whitespace-nowrap shrink-0 transition-colors duration-100 ${
              remoteTarget && remoteTarget.kind !== 'local'
                ? 'bg-ink-primary text-canvas font-medium'
                : 'border border-hairline-strong text-ink-primary hover:bg-subtle'
            }`}
          >
            <span>&gt;&lt;</span>
            <span>{remoteTarget?.label ?? 'Local'}</span>
          </button>
        )}

        <button
          type="button"
          onClick={onOpenTrustDialog}
          title={
            workspaceTrusted
              ? 'Workspace Trusted (click to manage trust)'
              : 'Restricted Mode active — tasks, plugins & debug disabled'
          }
          className={`inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors duration-100 ${
            workspaceTrusted
              ? 'text-ink-muted hover:text-ink-primary'
              : 'px-1.5 bg-ink-primary text-canvas font-medium'
          }`}
        >
          {workspaceTrusted ? (
            <ShieldCheck className="w-3 h-3" strokeWidth={1.5} />
          ) : (
            <ShieldAlert className="w-3 h-3" strokeWidth={1.6} />
          )}
          <span className="hidden sm:inline">
            {workspaceTrusted ? 'Trusted' : 'Restricted Mode'}
          </span>
        </button>

        {gitBranch && (
          <>
            <span className="text-ink-faint" aria-hidden="true">·</span>
            <button
              type="button"
              onClick={onOpenGit}
              title={`Active Git branch: ${gitBranch} (click to open Source Control)`}
              className="inline-flex items-center gap-1 font-code text-ink-primary hover:text-ink-secondary transition-colors duration-100 whitespace-nowrap shrink-0"
            >
              <GitBranch className="w-3 h-3 text-ink-muted" strokeWidth={1.5} />
              <span>{gitBranch}</span>
            </button>
          </>
        )}

        <span className="text-ink-faint" aria-hidden="true">·</span>

        <button
          type="button"
          onClick={onOpenProblems}
          className="flex items-center gap-2 hover:text-ink-primary transition-colors duration-100 whitespace-nowrap"
          title="Inspect Diagnostics (Ctrl+Shift+M)"
        >
          <span
            className={`inline-flex items-center gap-1 tabular-nums ${
              errorCount > 0 ? 'text-ink-primary font-semibold' : 'text-ink-muted'
            }`}
          >
            <span
              className={`inline-flex items-center justify-center w-3 h-3 text-[8.5px] leading-none ${
                errorCount > 0
                  ? 'bg-ink-primary text-canvas'
                  : 'border border-hairline-strong text-ink-muted'
              }`}
            >
              ×
            </span>
            {errorCount}
          </span>
          <span
            className={`inline-flex items-center gap-1 tabular-nums ${
              warnCount > 0 ? 'text-ink-primary font-medium' : 'text-ink-muted'
            }`}
          >
            <span className="inline-flex items-center justify-center w-3 h-3 text-[8px] leading-none border border-ink-secondary text-ink-secondary">
              ▲
            </span>
            {warnCount}
          </span>
        </button>

        {file && (
          <>
            <span className="text-ink-faint" aria-hidden="true">·</span>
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

            <span className="hidden md:inline text-ink-faint" aria-hidden="true">·</span>
            <span className="hidden md:inline font-code tabular-nums whitespace-nowrap">
              {lineCount.toLocaleString()} {en.status.lines}
            </span>

            <span className="hidden lg:inline text-ink-faint" aria-hidden="true">·</span>
            <span className="hidden lg:inline whitespace-nowrap">
              {isDirty ? en.status.unsaved : en.status.saved}
            </span>

            {blameInfo && (
              <>
                <span className="hidden xl:inline text-ink-faint" aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={onOpenGit}
                  title={`Git Blame: ${blameInfo.sha} — ${blameInfo.summary} (${blameInfo.author}, ${blameInfo.relativeTime})`}
                  className="hidden xl:inline font-code text-[10.5px] text-ink-muted hover:text-ink-primary truncate max-w-[230px]"
                >
                  {blameInfo.sha.slice(0, 7)} · {blameInfo.author}, {blameInfo.relativeTime}
                </button>
              </>
            )}
          </>
        )}
      </div>

      {/* Right controls — clean typography only */}
      <div className="flex items-center gap-2.5 shrink-0">
        {file?.largeFileMode && (
          <>
            <span className="text-ink-primary font-medium whitespace-nowrap">
              {en.status.largeFile}
            </span>
            <span className="text-ink-faint" aria-hidden="true">·</span>
          </>
        )}

        <button
          type="button"
          onClick={onCycleProfile}
          className="hidden xl:inline-flex items-center gap-1 hover:text-ink-primary transition-colors duration-100 whitespace-nowrap"
          title="Click to switch local Workbench Profile"
        >
          <User className="w-3 h-3" strokeWidth={1.5} />
          <span>{activeProfileName}</span>
        </button>

        <span className="hidden xl:inline text-ink-faint" aria-hidden="true">·</span>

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
          title="Toggle Panel (Ctrl+`)"
        >
          {en.actions.terminal}
        </button>

        {file && (
          <>
            <span className="hidden lg:inline text-ink-faint" aria-hidden="true">·</span>
            <button
              type="button"
              onClick={onOpenUndoTree}
              className="hidden lg:inline hover:text-ink-primary transition-colors duration-100 whitespace-nowrap"
              title="Open Branching Undo Tree (Ctrl+U)"
            >
              {en.actions.undoTree} ({file.undoTree.nodes.length})
            </button>

            <span className="hidden lg:inline text-ink-faint" aria-hidden="true">·</span>
            <button
              type="button"
              onClick={onDetectIndentation}
              className="hidden lg:inline font-code hover:text-ink-primary transition-colors duration-100 whitespace-nowrap cursor-pointer"
              title="Click to Auto-Detect Indentation from buffer"
            >
              {insertSpaces ? `Spaces: ${tabSize}` : `Tabs: ${tabSize}`}
            </button>

            <span className="hidden md:inline text-ink-faint" aria-hidden="true">·</span>
            <button
              type="button"
              onClick={onCycleEncoding}
              className="hidden md:inline font-code hover:text-ink-primary transition-colors duration-100 whitespace-nowrap cursor-pointer"
              title="Reopen with Encoding (cycles UTF-8, UTF-8 BOM, UTF-16 LE/BE, ISO-8859-1, Windows-1252)"
            >
              {file.encoding}
            </button>
            <span className="hidden md:inline text-ink-faint" aria-hidden="true">·</span>

            <button
              type="button"
              onClick={onToggleEol}
              className="font-code hover:text-ink-primary transition-colors duration-100 whitespace-nowrap cursor-pointer"
              title="Toggle Line Endings (LF / CRLF)"
            >
              {file.eol}
            </button>

            <span className="hidden sm:inline text-ink-faint" aria-hidden="true">·</span>
            <button
              type="button"
              onClick={onToggleViewMode}
              className={`hidden sm:inline font-code hover:text-ink-primary transition-colors duration-100 whitespace-nowrap cursor-pointer ${
                viewMode !== 'code' ? 'text-ink-primary font-medium' : ''
              }`}
              title="Toggle Code / Markdown Preview / Hex / Image Viewer"
            >
              {viewMode === 'markdown-split'
                ? 'MD SPLIT'
                : viewMode === 'markdown-preview'
                  ? 'MD PREVIEW'
                  : viewMode.toUpperCase()}
            </button>

            <span className="text-ink-faint" aria-hidden="true">·</span>
            <button
              type="button"
              onClick={onOpenLanguages}
              className="capitalize hover:text-ink-primary transition-colors duration-100 whitespace-nowrap cursor-pointer"
              title="Configure Languages, Grammars & Local LSP"
            >
              {file.language}
            </button>
          </>
        )}

        <span className="hidden md:inline text-ink-faint" aria-hidden="true">·</span>
        <button
          type="button"
          onClick={onToggleCentered}
          className={`hidden md:inline hover:text-ink-primary transition-colors duration-100 whitespace-nowrap ${
            centeredLayout ? 'text-ink-primary font-medium' : ''
          }`}
          title="Toggle Centered Editor Layout"
        >
          {centeredLayout ? 'Centered' : 'Wide'}
        </button>

        <span className="text-ink-faint" aria-hidden="true">·</span>

        <button
          type="button"
          onClick={onToggleZen}
          className="inline-flex items-center gap-1 hover:text-ink-primary transition-colors duration-100 whitespace-nowrap"
          title={zenMode ? 'Exit Zen Mode (Ctrl+K Z)' : 'Enter Zen Mode (Ctrl+K Z)'}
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
