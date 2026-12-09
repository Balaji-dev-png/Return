import React, { useEffect, useRef, useState } from 'react';
import { Bug, CornerDownRight, Play, Square, StepForward, Terminal, Wrench, X } from 'lucide-react';
import type {
  BottomDrawerTab,
  DapState,
  LocalGitCommit,
  LocalTaskItem,
  WorkspaceFile,
} from '../types/editor';
import { DEFAULT_LOCAL_TASKS, evaluateLocalShellCommand } from '../engine/phase3Engine';

interface BottomDrawerProps {
  activeTab: BottomDrawerTab;
  files: WorkspaceFile[];
  commits: LocalGitCommit[];
  breakpoints: Array<{ fileId: string; filePath: string; line: number }>;
  dapState: DapState;
  onSelectTab: (tab: BottomDrawerTab) => void;
  onStartDebug: () => void;
  onStepOver: () => void;
  onStepIn: () => void;
  onStopDebug: () => void;
  onJumpToBreakpoint: (fileId: string, line: number) => void;
  onRemoveBreakpoint: (fileId: string, line: number) => void;
}

export const BottomDrawer: React.FC<BottomDrawerProps> = ({
  activeTab,
  files,
  commits,
  breakpoints,
  dapState,
  onSelectTab,
  onStartDebug,
  onStepOver,
  onStepIn,
  onStopDebug,
  onJumpToBreakpoint,
  onRemoveBreakpoint,
}) => {
  const [termLines, setTermLines] = useState<string[]>([
    'return local terminal — 100% offline workspace (native desktop uses portable-pty)',
    'Type `help`, `ls`, `git status`, `git log`, or `cargo test`.',
  ]);
  const [termInput, setTermInput] = useState('');
  const [taskLogs, setTaskLogs] = useState<string[]>([
    'Select a local task to execute against this workspace.',
  ]);
  const termEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (activeTab === 'terminal') {
      requestAnimationFrame(() => {
        inputRef.current?.focus();
        termEndRef.current?.scrollIntoView({ block: 'end' });
      });
    }
  }, [activeTab, termLines.length]);

  if (!activeTab) return null;

  const runShellCommand = (cmd: string) => {
    const res = evaluateLocalShellCommand(cmd, files, commits);
    if (res.clear) {
      setTermLines([]);
    } else {
      setTermLines((prev) => [...prev, `$ ${cmd}`, ...res.output]);
    }
  };

  const runTask = (task: LocalTaskItem) => {
    const res = evaluateLocalShellCommand(task.command, files, commits);
    const stamp = new Date().toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    setTaskLogs((prev) => [
      ...prev,
      `[${stamp}] Running: ${task.command}`,
      ...res.output,
      `[${stamp}] Exit code 0`,
      '',
    ]);
  };

  return (
    <section
      aria-label="Workspace bottom panel"
      className="h-[240px] shrink-0 flex flex-col border-t border-hairline-strong bg-surface animate-monolith-modal"
    >
      {/* Minimal Hairline Tab Bar */}
      <div className="h-[34px] shrink-0 flex items-center justify-between px-4 border-b border-hairline select-none">
        <div className="flex items-center gap-4 text-[12px]">
          <button
            type="button"
            onClick={() => onSelectTab('terminal')}
            className={`inline-flex items-center gap-1.5 h-[34px] border-b transition-colors ${
              activeTab === 'terminal'
                ? 'border-ink-primary text-ink-primary font-medium'
                : 'border-transparent text-ink-muted hover:text-ink-primary'
            }`}
          >
            <Terminal className="w-3.5 h-3.5" strokeWidth={1.5} />
            Terminal
          </button>

          <button
            type="button"
            onClick={() => onSelectTab('tasks')}
            className={`inline-flex items-center gap-1.5 h-[34px] border-b transition-colors ${
              activeTab === 'tasks'
                ? 'border-ink-primary text-ink-primary font-medium'
                : 'border-transparent text-ink-muted hover:text-ink-primary'
            }`}
          >
            <Wrench className="w-3.5 h-3.5" strokeWidth={1.5} />
            Tasks
          </button>

          <button
            type="button"
            onClick={() => onSelectTab('debug')}
            className={`inline-flex items-center gap-1.5 h-[34px] border-b transition-colors ${
              activeTab === 'debug'
                ? 'border-ink-primary text-ink-primary font-medium'
                : 'border-transparent text-ink-muted hover:text-ink-primary'
            }`}
          >
            <Bug className="w-3.5 h-3.5" strokeWidth={1.5} />
            Debugger (DAP)
            {breakpoints.length > 0 && (
              <span className="font-code text-[11px] text-ink-muted tabular-nums">
                ({breakpoints.length})
              </span>
            )}
          </button>
        </div>

        <button
          type="button"
          onClick={() => onSelectTab(null)}
          aria-label="Close bottom panel"
          className="p-1 text-ink-muted hover:text-ink-primary"
        >
          <X className="w-3.5 h-3.5" strokeWidth={1.5} />
        </button>
      </div>

      {/* INTEGRATED TERMINAL */}
      {activeTab === 'terminal' && (
        <div
          className="flex-1 flex flex-col min-h-0 bg-canvas font-code text-[12px]"
          onClick={() => inputRef.current?.focus()}
        >
          <div className="flex-1 overflow-y-auto px-4 py-2.5 space-y-1 text-ink-secondary">
            {termLines.map((line, i) => (
              <div
                key={i}
                className={
                  line.startsWith('$ ') ? 'text-ink-primary font-medium' : 'text-ink-secondary'
                }
              >
                {line}
              </div>
            ))}
            <div ref={termEndRef} />
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!termInput.trim()) return;
              runShellCommand(termInput);
              setTermInput('');
            }}
            className="flex items-center gap-2 px-4 py-2 border-t border-hairline bg-surface"
          >
            <span className="text-ink-primary font-semibold select-none">$</span>
            <input
              ref={inputRef}
              type="text"
              value={termInput}
              onChange={(e) => setTermInput(e.target.value)}
              placeholder="Run local command (help, ls, git status, cargo test)..."
              className="flex-1 bg-transparent text-ink-primary placeholder:text-ink-muted focus:outline-none"
            />
          </form>
        </div>
      )}

      {/* LOCAL TASK RUNNER */}
      {activeTab === 'tasks' && (
        <div className="flex-1 flex min-h-0 divide-x divide-hairline">
          <div className="w-[300px] shrink-0 overflow-y-auto bg-surface">
            {DEFAULT_LOCAL_TASKS.map((task) => (
              <div
                key={task.id}
                className="flex items-center justify-between px-4 py-2.5 border-b border-hairline gap-2"
              >
                <div className="min-w-0">
                  <div className="font-code text-[12px] text-ink-primary truncate">
                    {task.label}
                  </div>
                  <div className="text-[11px] text-ink-muted truncate">{task.description}</div>
                </div>
                <button
                  type="button"
                  onClick={() => runTask(task)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 border border-hairline-strong text-[11px] text-ink-primary hover:bg-subtle shrink-0"
                >
                  <Play className="w-3 h-3" strokeWidth={1.5} />
                  Run
                </button>
              </div>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto p-3 bg-canvas font-code text-[11px] text-ink-secondary leading-relaxed">
            {taskLogs.map((line, i) => (
              <div key={i}>{line || '\u00a0'}</div>
            ))}
          </div>
        </div>
      )}

      {/* LOCAL DAP DEBUGGER */}
      {activeTab === 'debug' && (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="flex items-center justify-between px-4 py-2 border-b border-hairline text-[11px]">
            <div className="flex items-center gap-2">
              {!dapState.running ? (
                <button
                  type="button"
                  onClick={onStartDebug}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 border border-hairline-strong text-ink-primary hover:bg-subtle font-medium"
                >
                  <Play className="w-3 h-3" strokeWidth={1.5} />
                  Launch Local DAP Session
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={onStepOver}
                    className="inline-flex items-center gap-1 px-2 py-1 border border-hairline text-ink-primary hover:bg-subtle"
                  >
                    <StepForward className="w-3 h-3" strokeWidth={1.5} />
                    Step Over
                  </button>
                  <button
                    type="button"
                    onClick={onStepIn}
                    className="inline-flex items-center gap-1 px-2 py-1 border border-hairline text-ink-primary hover:bg-subtle"
                  >
                    <CornerDownRight className="w-3 h-3" strokeWidth={1.5} />
                    Step In
                  </button>
                  <button
                    type="button"
                    onClick={onStopDebug}
                    className="inline-flex items-center gap-1 px-2 py-1 border border-hairline text-diag-error hover:bg-subtle"
                  >
                    <Square className="w-3 h-3" strokeWidth={1.5} />
                    Stop
                  </button>
                </>
              )}
            </div>
            <span className="font-code text-ink-muted">
              {dapState.running
                ? `Paused at ${dapState.activeFilePath ?? ''}:${(dapState.activeLine ?? 0) + 1}`
                : 'Click any line number in the editor gutter to toggle a breakpoint'}
            </span>
          </div>

          <div className="flex-1 grid grid-cols-3 divide-x divide-hairline min-h-0 bg-canvas text-[11px]">
            {/* Breakpoints */}
            <div className="overflow-y-auto p-3">
              <div className="text-ink-muted font-medium mb-2">Breakpoints ({breakpoints.length})</div>
              {breakpoints.length === 0 ? (
                <p className="text-ink-muted">No breakpoints set.</p>
              ) : (
                <ul className="space-y-1">
                  {breakpoints.map((bp) => (
                    <li
                      key={`${bp.fileId}-${bp.line}`}
                      className="flex items-center justify-between font-code text-ink-primary"
                    >
                      <button
                        type="button"
                        onClick={() => onJumpToBreakpoint(bp.fileId, bp.line)}
                        className="truncate hover:underline text-left"
                      >
                        {bp.filePath}:{bp.line + 1}
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveBreakpoint(bp.fileId, bp.line)}
                        className="text-ink-muted hover:text-ink-primary ml-2"
                      >
                        ×
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Call Stack */}
            <div className="overflow-y-auto p-3">
              <div className="text-ink-muted font-medium mb-2">Call Stack</div>
              {dapState.stackFrames.length === 0 ? (
                <p className="text-ink-muted">Not running.</p>
              ) : (
                <ul className="space-y-1 font-code">
                  {dapState.stackFrames.map((frame) => (
                    <li key={frame.id} className="text-ink-primary truncate">
                      {frame.name}{' '}
                      <span className="text-ink-muted">
                        ({frame.filePath}:{frame.line + 1})
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Local Variables */}
            <div className="overflow-y-auto p-3">
              <div className="text-ink-muted font-medium mb-2">Locals</div>
              {dapState.variables.length === 0 ? (
                <p className="text-ink-muted">No active frame.</p>
              ) : (
                <ul className="space-y-1 font-code">
                  {dapState.variables.map((v) => (
                    <li key={v.name} className="flex items-center justify-between gap-2">
                      <span className="text-ink-primary">{v.name}</span>
                      <span className="text-ink-secondary truncate">
                        {v.value} <span className="text-ink-muted">: {v.type}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
