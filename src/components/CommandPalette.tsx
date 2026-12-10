import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { PaletteMode, WorkspaceFile } from '../types/editor';
import { fuzzyScore } from '../engine/bufferOps';
import {
  getDocumentSymbols,
  indexWorkspaceSymbols,
  type IndexedSymbol,
} from '../engine/intelligence';

export interface PaletteCommand {
  id: string;
  label: string;
  shortcut?: string;
  category: string;
  run: () => void;
}

interface CommandPaletteProps {
  mode: PaletteMode;
  files: WorkspaceFile[];
  activeFile: WorkspaceFile | null;
  recentFileIds: string[];
  commands: PaletteCommand[];
  maxLine: number;
  onClose: () => void;
  onSelectFile: (fileId: string, jumpLine?: number, jumpCol?: number) => void;
  onJumpToLine: (lineOneBased: number, colOneBased?: number) => void;
}

type EffectiveMode = 'commands' | 'files' | 'line' | 'symbols' | 'workspace-symbols';

function prefixForMode(mode: PaletteMode): string {
  switch (mode) {
    case 'commands':
      return '>';
    case 'symbols':
      return '@';
    case 'workspace-symbols':
      return '#';
    case 'line':
      return ':';
    default:
      return '';
  }
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  mode,
  files,
  activeFile,
  recentFileIds,
  commands,
  maxLine,
  onClose,
  onSelectFile,
  onJumpToLine,
}) => {
  const [rawInput, setRawInput] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (mode) {
      const initial = prefixForMode(mode);
      setRawInput(initial);
      setSelectedIdx(0);
      requestAnimationFrame(() => {
        if (inputRef.current) {
          inputRef.current.focus();
          inputRef.current.setSelectionRange(initial.length, initial.length);
        }
      });
    }
  }, [mode]);

  const { effectiveMode, query } = useMemo<{
    effectiveMode: EffectiveMode;
    query: string;
  }>(() => {
    if (rawInput.startsWith('>')) {
      return { effectiveMode: 'commands', query: rawInput.slice(1).trimStart() };
    }
    if (rawInput.startsWith('@')) {
      return { effectiveMode: 'symbols', query: rawInput.slice(1).trimStart() };
    }
    if (rawInput.startsWith('#')) {
      return { effectiveMode: 'workspace-symbols', query: rawInput.slice(1).trimStart() };
    }
    if (rawInput.startsWith(':')) {
      return { effectiveMode: 'line', query: rawInput.slice(1).trim() };
    }
    return { effectiveMode: 'files', query: rawInput.trim() };
  }, [rawInput]);

  const rankedCommands = useMemo(() => {
    if (effectiveMode !== 'commands') return [];
    return commands
      .map((cmd) => ({ cmd, score: fuzzyScore(query, `${cmd.category} ${cmd.label}`) }))
      .filter((item) => item.score >= 0)
      .sort((a, b) => b.score - a.score)
      .map((item) => item.cmd);
  }, [effectiveMode, commands, query]);

  const rankedFiles = useMemo(() => {
    if (effectiveMode !== 'files') return [];
    const recentBoost = new Map<string, number>();
    recentFileIds.forEach((id, idx) => {
      recentBoost.set(id, Math.max(0, 20 - idx * 2));
    });
    return files
      .map((file) => {
        const base = fuzzyScore(query, file.path);
        const boost = query ? 0 : (recentBoost.get(file.id) ?? 0);
        return { file, score: base >= 0 ? base + boost : -1 };
      })
      .filter((item) => item.score >= 0)
      .sort((a, b) => b.score - a.score)
      .map((item) => item.file);
  }, [effectiveMode, files, query, recentFileIds]);

  const rankedSymbols = useMemo<IndexedSymbol[]>(() => {
    if (effectiveMode !== 'symbols' && effectiveMode !== 'workspace-symbols') return [];
    const pool =
      effectiveMode === 'symbols'
        ? activeFile
          ? getDocumentSymbols(activeFile)
          : []
        : indexWorkspaceSymbols(files);
    return pool
      .map((sym) => ({ sym, score: fuzzyScore(query, `${sym.name} ${sym.kind}`) }))
      .filter((item) => item.score >= 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 80)
      .map((item) => item.sym);
  }, [effectiveMode, activeFile, files, query]);

  if (!mode) return null;

  const listLength =
    effectiveMode === 'commands'
      ? rankedCommands.length
      : effectiveMode === 'files'
        ? rankedFiles.length
        : effectiveMode === 'symbols' || effectiveMode === 'workspace-symbols'
          ? rankedSymbols.length
          : 0;

  const placeholder =
    effectiveMode === 'commands'
      ? 'Type a command...'
      : effectiveMode === 'symbols'
        ? 'Go to symbol in current file (@)...'
        : effectiveMode === 'workspace-symbols'
          ? 'Go to symbol across local workspace (#)...'
          : effectiveMode === 'line'
            ? 'Go to line[:column] (e.g. :42 or :42:10)...'
            : 'Search files by name (type > commands, @ symbols, # workspace, : line)...';

  const executeSelection = () => {
    if (effectiveMode === 'line') {
      const [linePart, colPart] = query.split(':');
      const parsedLine = parseInt(linePart ?? '', 10);
      const parsedCol = colPart ? parseInt(colPart, 10) : undefined;
      if (!Number.isNaN(parsedLine) && parsedLine >= 1) {
        onJumpToLine(
          Math.min(parsedLine, maxLine),
          parsedCol && !Number.isNaN(parsedCol) && parsedCol >= 1 ? parsedCol : undefined
        );
      }
      onClose();
      return;
    }
    if (effectiveMode === 'commands' && rankedCommands[selectedIdx]) {
      const cmd = rankedCommands[selectedIdx];
      onClose();
      cmd.run();
      return;
    }
    if (effectiveMode === 'files' && rankedFiles[selectedIdx]) {
      const file = rankedFiles[selectedIdx];
      onClose();
      onSelectFile(file.id);
      return;
    }
    if (
      (effectiveMode === 'symbols' || effectiveMode === 'workspace-symbols') &&
      rankedSymbols[selectedIdx]
    ) {
      const sym = rankedSymbols[selectedIdx];
      onClose();
      onSelectFile(sym.fileId, sym.line, sym.col);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[10vh] bg-black/40"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Quick Open & Command Palette"
    >
      <div
        className="w-full max-w-[600px] mx-4 border border-hairline-strong bg-surface animate-monolith-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center border-b border-hairline px-4 py-3 gap-3">
          <input
            ref={inputRef}
            type="text"
            value={rawInput}
            onChange={(e) => {
              setRawInput(e.target.value);
              setSelectedIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              } else if (e.key === 'ArrowDown' && listLength > 0) {
                e.preventDefault();
                setSelectedIdx((i) => (i + 1) % listLength);
              } else if (e.key === 'ArrowUp' && listLength > 0) {
                e.preventDefault();
                setSelectedIdx((i) => (i - 1 + listLength) % listLength);
              } else if (e.key === 'Enter') {
                e.preventDefault();
                executeSelection();
              }
            }}
            placeholder={placeholder}
            className="w-full bg-transparent text-[13px] font-code text-ink-primary placeholder:font-sans placeholder:text-ink-muted focus:outline-none"
          />
          <span className="text-[11px] font-code text-ink-muted shrink-0">Esc</span>
        </div>

        {/* VS Code Quick-Switch Prefix Hints */}
        <div className="flex items-center justify-between px-4 py-1.5 border-b border-hairline text-[10px] text-ink-muted font-code select-none">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setRawInput('')}
              className={effectiveMode === 'files' ? 'text-ink-primary font-semibold' : 'hover:text-ink-primary'}
            >
              Files
            </button>
            <button
              type="button"
              onClick={() => setRawInput('>')}
              className={effectiveMode === 'commands' ? 'text-ink-primary font-semibold' : 'hover:text-ink-primary'}
            >
              &gt; Commands
            </button>
            <button
              type="button"
              onClick={() => setRawInput('@')}
              className={effectiveMode === 'symbols' ? 'text-ink-primary font-semibold' : 'hover:text-ink-primary'}
            >
              @ Symbols
            </button>
            <button
              type="button"
              onClick={() => setRawInput('#')}
              className={
                effectiveMode === 'workspace-symbols'
                  ? 'text-ink-primary font-semibold'
                  : 'hover:text-ink-primary'
              }
            >
              # Workspace
            </button>
            <button
              type="button"
              onClick={() => setRawInput(':')}
              className={effectiveMode === 'line' ? 'text-ink-primary font-semibold' : 'hover:text-ink-primary'}
            >
              : Line:Col
            </button>
          </div>
          <span className="tabular-nums">
            {effectiveMode === 'line' ? `1–${maxLine.toLocaleString()}` : `${listLength} results`}
          </span>
        </div>

        {effectiveMode === 'line' ? (
          <div className="px-4 py-3 text-[12px] text-ink-secondary">
            Enter a line (or <span className="font-code text-ink-primary">line:column</span>) between{' '}
            <span className="font-code text-ink-primary">1</span> and{' '}
            <span className="font-code text-ink-primary">{maxLine.toLocaleString()}</span>, then press Enter.
          </div>
        ) : (
          <ul className="max-h-[360px] overflow-y-auto py-1" role="listbox">
            {effectiveMode === 'commands' &&
              rankedCommands.map((cmd, idx) => (
                <li
                  key={cmd.id}
                  role="option"
                  aria-selected={idx === selectedIdx}
                  onMouseEnter={() => setSelectedIdx(idx)}
                  onClick={() => {
                    onClose();
                    cmd.run();
                  }}
                  className={`flex items-center justify-between px-4 py-2 text-[12px] cursor-pointer transition-colors duration-75 ${
                    idx === selectedIdx
                      ? 'bg-subtle text-ink-primary font-medium'
                      : 'text-ink-secondary hover:text-ink-primary'
                  }`}
                >
                  <span className="truncate">
                    <span className="text-ink-muted mr-2">{cmd.category}:</span>
                    {cmd.label}
                  </span>
                  {cmd.shortcut && (
                    <span className="font-code text-[11px] text-ink-muted ml-4 shrink-0">
                      {cmd.shortcut}
                    </span>
                  )}
                </li>
              ))}

            {effectiveMode === 'files' &&
              rankedFiles.map((file, idx) => (
                <li
                  key={file.id}
                  role="option"
                  aria-selected={idx === selectedIdx}
                  onMouseEnter={() => setSelectedIdx(idx)}
                  onClick={() => {
                    onClose();
                    onSelectFile(file.id);
                  }}
                  className={`flex items-center justify-between px-4 py-2 text-[12px] cursor-pointer transition-colors duration-75 ${
                    idx === selectedIdx
                      ? 'bg-subtle text-ink-primary font-medium'
                      : 'text-ink-secondary hover:text-ink-primary'
                  }`}
                >
                  <span className="truncate font-code">{file.path}</span>
                  <span className="text-[11px] text-ink-muted ml-4 shrink-0 capitalize">
                    {file.language}
                  </span>
                </li>
              ))}

            {(effectiveMode === 'symbols' || effectiveMode === 'workspace-symbols') &&
              rankedSymbols.map((sym, idx) => (
                <li
                  key={`${sym.fileId}-${sym.line}-${sym.name}-${idx}`}
                  role="option"
                  aria-selected={idx === selectedIdx}
                  onMouseEnter={() => setSelectedIdx(idx)}
                  onClick={() => {
                    onClose();
                    onSelectFile(sym.fileId, sym.line, sym.col);
                  }}
                  className={`flex items-center justify-between px-4 py-2 text-[12px] cursor-pointer transition-colors duration-75 ${
                    idx === selectedIdx
                      ? 'bg-subtle text-ink-primary font-medium'
                      : 'text-ink-secondary hover:text-ink-primary'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span className="font-code text-[10px] text-ink-muted w-[42px] shrink-0">
                      {sym.kind}
                    </span>
                    <span className="font-code truncate text-ink-primary">{sym.name}</span>
                  </span>
                  <span className="font-code text-[11px] text-ink-muted ml-4 shrink-0 tabular-nums">
                    {effectiveMode === 'workspace-symbols' ? `${sym.filePath}:` : 'Ln '}
                    {sym.line + 1}
                  </span>
                </li>
              ))}

            {listLength === 0 && (
              <li className="px-4 py-6 text-center text-[12px] text-ink-muted">
                No matching items found.
              </li>
            )}
          </ul>
        )}
      </div>
    </div>
  );
};
