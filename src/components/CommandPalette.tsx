import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { PaletteMode, WorkspaceFile } from '../types/editor';
import { fuzzyScore } from '../engine/bufferOps';
import { en } from '../i18n/en';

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
  commands: PaletteCommand[];
  maxLine: number;
  onClose: () => void;
  onSelectFile: (fileId: string) => void;
  onJumpToLine: (lineOneBased: number) => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  mode,
  files,
  commands,
  maxLine,
  onClose,
  onSelectFile,
  onJumpToLine,
}) => {
  const [query, setQuery] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (mode) {
      setQuery('');
      setSelectedIdx(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [mode]);

  const rankedCommands = useMemo(() => {
    if (mode !== 'commands') return [];
    return commands
      .map((cmd) => ({ cmd, score: fuzzyScore(query, `${cmd.category} ${cmd.label}`) }))
      .filter((item) => item.score >= 0)
      .sort((a, b) => b.score - a.score)
      .map((item) => item.cmd);
  }, [mode, commands, query]);

  const rankedFiles = useMemo(() => {
    if (mode !== 'files') return [];
    return files
      .map((file) => ({ file, score: fuzzyScore(query, file.path) }))
      .filter((item) => item.score >= 0)
      .sort((a, b) => b.score - a.score)
      .map((item) => item.file);
  }, [mode, files, query]);

  if (!mode) return null;

  const listLength =
    mode === 'commands' ? rankedCommands.length : mode === 'files' ? rankedFiles.length : 0;

  const placeholder =
    mode === 'commands'
      ? en.palette.commandPlaceholder
      : mode === 'files'
        ? en.palette.filePlaceholder
        : en.palette.linePlaceholder;

  const executeSelection = () => {
    if (mode === 'line') {
      const parsed = parseInt(query.trim(), 10);
      if (!Number.isNaN(parsed) && parsed >= 1) {
        onJumpToLine(Math.min(parsed, maxLine));
      }
      onClose();
      return;
    }
    if (mode === 'commands' && rankedCommands[selectedIdx]) {
      const cmd = rankedCommands[selectedIdx];
      onClose();
      cmd.run();
      return;
    }
    if (mode === 'files' && rankedFiles[selectedIdx]) {
      const file = rankedFiles[selectedIdx];
      onClose();
      onSelectFile(file.id);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] bg-black/40"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
    >
      <div
        className="w-full max-w-[560px] mx-4 border border-hairline-strong bg-surface animate-monolith-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center border-b border-hairline px-4 py-3 gap-3">
          <span className="text-[12px] text-ink-muted font-code shrink-0">
            {mode === 'commands' ? '>' : mode === 'files' ? '/' : ':'}
          </span>
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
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
            className="w-full bg-transparent text-[13px] text-ink-primary placeholder:text-ink-muted focus:outline-none"
          />
          <span className="text-[11px] font-code text-ink-muted shrink-0">Esc</span>
        </div>

        {mode === 'line' ? (
          <div className="px-4 py-3 text-[12px] text-ink-secondary">
            Enter a line number between <span className="font-code text-ink-primary">1</span> and{' '}
            <span className="font-code text-ink-primary">{maxLine.toLocaleString()}</span>, then press Enter.
          </div>
        ) : (
          <ul className="max-h-[340px] overflow-y-auto py-1" role="listbox">
            {mode === 'commands' &&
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
                    <span className="text-ink-muted mr-2">{cmd.category}</span>
                    {cmd.label}
                  </span>
                  {cmd.shortcut && (
                    <span className="font-code text-[11px] text-ink-muted ml-4 shrink-0">
                      {cmd.shortcut}
                    </span>
                  )}
                </li>
              ))}

            {mode === 'files' &&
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
