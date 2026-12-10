import React, { useMemo, useState } from 'react';
import {
  CornerDownRight,
  CornerUpLeft,
  FileJson,
  Pause,
  Play,
  Plus,
  RotateCw,
  Square,
  StepForward,
  Terminal,
  Trash2,
} from 'lucide-react';
import type {
  DapBreakpointEntry,
  DapConsoleEntry,
  DapState,
  DapWatchItem,
  WorkspaceFile,
} from '../types/editor';
import {
  evaluateDebugExpression,
  getAdapterLabel,
  parseLaunchJson,
} from '../engine/phase7Engine';

interface DapDebugPanelProps {
  workspaceTrusted: boolean;
  files: WorkspaceFile[];
  dapState: DapState;
  breakpoints: DapBreakpointEntry[];
  watches: DapWatchItem[];
  launchJsonRaw: string;
  selectedLaunchName: string;
  onSelectLaunchName: (name: string) => void;
  onUpdateLaunchJson: (raw: string) => void;
  onLaunch: (configName: string) => void;
  onContinue: () => void;
  onPause: () => void;
  onStepOver: () => void;
  onStepIn: () => void;
  onStepOut: () => void;
  onRestart: () => void;
  onStop: () => void;
  onSelectStackFrame: (frameId: number, filePath: string, line: number) => void;
  onAddBreakpoint: (bp: Omit<DapBreakpointEntry, 'id'>) => void;
  onToggleBreakpointEnabled: (id: string) => void;
  onRemoveBreakpoint: (id: string) => void;
  onAddWatch: (expression: string) => void;
  onRemoveWatch: (id: string) => void;
  onEvaluateRepl: (expression: string) => void;
  onClearConsole: () => void;
  onJumpToFileLine: (filePath: string, line: number) => void;
}

type DebugViewTab = 'variables' | 'watch' | 'stack' | 'scripts' | 'breakpoints';

export const DapDebugPanel: React.FC<DapDebugPanelProps> = ({
  workspaceTrusted,
  files,
  dapState,
  breakpoints,
  watches,
  launchJsonRaw,
  selectedLaunchName,
  onSelectLaunchName,
  onUpdateLaunchJson,
  onLaunch,
  onContinue,
  onPause,
  onStepOver,
  onStepIn,
  onStepOut,
  onRestart,
  onStop,
  onSelectStackFrame,
  onAddBreakpoint,
  onToggleBreakpointEnabled,
  onRemoveBreakpoint,
  onAddWatch,
  onRemoveWatch,
  onEvaluateRepl,
  onClearConsole,
  onJumpToFileLine,
}) => {
  const [activeView, setActiveView] = useState<DebugViewTab>('variables');
  const [editingLaunch, setEditingLaunch] = useState(false);
  const [watchInput, setWatchInput] = useState('');
  const [replInput, setReplInput] = useState('');
  const [bpKind, setBpKind] = useState<'conditional' | 'logpoint' | 'function' | 'data'>(
    'conditional'
  );
  const [bpPrimary, setBpPrimary] = useState('');
  const [bpSecondary, setBpSecondary] = useState('');

  const parsedLaunch = useMemo(() => parseLaunchJson(launchJsonRaw), [launchJsonRaw]);

  const launchOptions = useMemo(() => {
    const list: Array<{ name: string; label: string; isCompound: boolean }> = [];
    for (const c of parsedLaunch.data?.configurations ?? []) {
      list.push({
        name: c.name,
        label: `${c.name} [${getAdapterLabel(c.type)}]`,
        isCompound: false,
      });
    }
    for (const cmp of parsedLaunch.data?.compounds ?? []) {
      list.push({
        name: cmp.name,
        label: `[Compound] ${cmp.name} (${cmp.configurations.length})`,
        isCompound: true,
      });
    }
    return list;
  }, [parsedLaunch]);

  const effectiveLaunchName = selectedLaunchName || launchOptions[0]?.name || '';
  const loadedScripts = useMemo(
    () =>
      dapState.loadedScripts ??
      files
        .filter((f) => !f.isBinary && !f.largeFileMode)
        .map((f) => ({ fileId: f.id, path: f.path, language: f.language })),
    [dapState.loadedScripts, files]
  );

  const consoleEntries: DapConsoleEntry[] = dapState.consoleEntries ?? [];

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-canvas">
      {/* Top DAP Transport & launch.json Bar */}
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-hairline bg-surface gap-2 text-[11px] shrink-0 flex-wrap">
        <div className="flex items-center gap-1.5 flex-wrap">
          <select
            aria-label="Launch configuration"
            value={effectiveLaunchName}
            onChange={(e) => onSelectLaunchName(e.target.value)}
            className="bg-canvas border border-hairline px-2 py-0.5 font-code text-[11px] text-ink-primary max-w-[260px] focus:border-ink-primary focus:outline-none"
          >
            {launchOptions.map((opt) => (
              <option key={opt.name} value={opt.name}>
                {opt.label}
              </option>
            ))}
          </select>

          {!dapState.running ? (
            <button
              type="button"
              disabled={!workspaceTrusted || !effectiveLaunchName}
              onClick={() => onLaunch(effectiveLaunchName)}
              title="Start Debugging (F5)"
              className="inline-flex items-center gap-1 px-2.5 py-0.5 border border-ink-primary bg-ink-primary text-canvas font-medium hover:opacity-90 disabled:opacity-40"
            >
              <Play className="w-3 h-3" strokeWidth={1.6} />
              Launch (F5)
            </button>
          ) : (
            <div className="flex items-center gap-1">
              {dapState.paused ? (
                <button
                  type="button"
                  onClick={onContinue}
                  title="Continue (F5)"
                  className="inline-flex items-center gap-1 px-2 py-0.5 border border-ink-primary bg-ink-primary text-canvas font-medium"
                >
                  <Play className="w-3 h-3" strokeWidth={1.6} />
                  Continue
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onPause}
                  title="Pause (F6)"
                  className="inline-flex items-center gap-1 px-2 py-0.5 border border-hairline-strong text-ink-primary hover:bg-subtle"
                >
                  <Pause className="w-3 h-3" strokeWidth={1.5} />
                  Pause
                </button>
              )}
              <button
                type="button"
                onClick={onStepOver}
                title="Step Over (F10)"
                className="inline-flex items-center gap-1 px-1.5 py-0.5 border border-hairline text-ink-primary hover:bg-subtle"
              >
                <StepForward className="w-3 h-3" strokeWidth={1.5} />
                Over
              </button>
              <button
                type="button"
                onClick={onStepIn}
                title="Step Into (F11)"
                className="inline-flex items-center gap-1 px-1.5 py-0.5 border border-hairline text-ink-primary hover:bg-subtle"
              >
                <CornerDownRight className="w-3 h-3" strokeWidth={1.5} />
                Into
              </button>
              <button
                type="button"
                onClick={onStepOut}
                title="Step Out (Shift+F11)"
                className="inline-flex items-center gap-1 px-1.5 py-0.5 border border-hairline text-ink-primary hover:bg-subtle"
              >
                <CornerUpLeft className="w-3 h-3" strokeWidth={1.5} />
                Out
              </button>
              <button
                type="button"
                onClick={onRestart}
                title="Restart Session (Ctrl+Shift+F5)"
                className="p-1 border border-hairline text-ink-primary hover:bg-subtle"
              >
                <RotateCw className="w-3 h-3" strokeWidth={1.5} />
              </button>
              <button
                type="button"
                onClick={onStop}
                title="Stop Session (Shift+F5)"
                className="inline-flex items-center gap-1 px-1.5 py-0.5 border border-hairline-strong text-ink-primary hover:bg-subtle"
              >
                <Square className="w-3 h-3" strokeWidth={1.5} />
                Stop
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setEditingLaunch((v) => !v)}
            className={`inline-flex items-center gap-1 px-2 py-0.5 border ${
              editingLaunch
                ? 'border-ink-primary text-ink-primary bg-subtle'
                : 'border-hairline text-ink-muted hover:text-ink-primary'
            }`}
          >
            <FileJson className="w-3 h-3" strokeWidth={1.5} />
            launch.json
          </button>
        </div>

        <span className="font-code text-[10.5px] text-ink-muted truncate">
          {dapState.running
            ? `${dapState.adapterName ?? 'DAP'} · ${dapState.paused ? 'Paused' : 'Running'} at ${dapState.activeFilePath ?? ''}:${(dapState.activeLine ?? 0) + 1}`
            : 'Adapters: CodeLLDB · js-debug · debugpy'}
        </span>
      </div>

      {/* Inline launch.json Editor */}
      {editingLaunch ? (
        <div className="flex-1 flex flex-col min-h-0 p-3 gap-2">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-code text-ink-primary font-medium">
              .return/launch.json (Configurations &amp; Compounds)
            </span>
            {parsedLaunch.error ? (
              <span className="font-code text-ink-primary border border-ink-primary px-2 py-0.5">
                JSON Error: {parsedLaunch.error}
              </span>
            ) : (
              <span className="font-code text-ink-muted">
                Valid · {parsedLaunch.data?.configurations.length ?? 0} configs,{' '}
                {parsedLaunch.data?.compounds.length ?? 0} compound(s)
              </span>
            )}
          </div>
          <textarea
            aria-label="launch.json editor"
            value={launchJsonRaw}
            onChange={(e) => onUpdateLaunchJson(e.target.value)}
            spellCheck={false}
            className="flex-1 p-2.5 border border-hairline bg-surface font-code text-[11px] text-ink-primary focus:border-ink-primary focus:outline-none resize-none"
          />
        </div>
      ) : (
        /* Split: Left 5 DAP Views | Right Debug Console (REPL) */
        <div className="flex-1 grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-hairline min-h-0">
          {/* Left: Variables, Watch, Call Stack, Loaded Scripts, Breakpoints */}
          <div className="flex flex-col min-h-0">
            <div className="flex items-center border-b border-hairline bg-surface text-[10.5px] overflow-x-auto shrink-0">
              {(
                [
                  ['variables', `Variables (${dapState.variables.length})`],
                  ['watch', `Watch (${watches.length})`],
                  ['stack', `Call Stack (${dapState.stackFrames.length})`],
                  ['scripts', `Scripts (${loadedScripts.length})`],
                  ['breakpoints', `Breakpoints (${breakpoints.length})`],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveView(id)}
                  className={`px-2.5 py-1.5 border-b-2 whitespace-nowrap transition-colors ${
                    activeView === id
                      ? 'border-b-ink-primary text-ink-primary font-medium bg-canvas'
                      : 'border-b-transparent text-ink-muted hover:text-ink-primary'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-y-auto p-2.5 font-code text-[11px]">
              {/* 1. VARIABLES */}
              {activeView === 'variables' && (
                dapState.variables.length === 0 ? (
                  <p className="text-ink-muted font-sans text-[11.5px]">
                    Start a DAP session to inspect local &amp; global frame variables.
                  </p>
                ) : (
                  <ul className="space-y-1">
                    {dapState.variables.map((v) => (
                      <li
                        key={`${v.scope ?? 'Local'}-${v.name}`}
                        className="flex items-center justify-between gap-2 px-1.5 py-0.5 hover:bg-subtle/60"
                      >
                        <span className="text-ink-primary">
                          <span className="text-[9.5px] text-ink-muted mr-1.5">
                            [{v.scope ?? 'Local'}]
                          </span>
                          {v.name}
                        </span>
                        <span className="text-ink-secondary truncate">
                          {v.value} <span className="text-ink-muted">: {v.type}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                )
              )}

              {/* 2. WATCH */}
              {activeView === 'watch' && (
                <div className="space-y-2">
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!watchInput.trim()) return;
                      onAddWatch(watchInput.trim());
                      setWatchInput('');
                    }}
                    className="flex items-center gap-1.5"
                  >
                    <input
                      type="text"
                      value={watchInput}
                      onChange={(e) => setWatchInput(e.target.value)}
                      placeholder="Add watch expression (e.g. cursor_line + 1)..."
                      className="flex-1 px-2 py-1 border border-hairline bg-surface text-[11px] text-ink-primary focus:border-ink-primary focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1 px-2 py-1 border border-hairline-strong text-ink-primary hover:bg-subtle"
                    >
                      <Plus className="w-3 h-3" strokeWidth={1.5} />
                      Watch
                    </button>
                  </form>
                  {watches.length === 0 ? (
                    <p className="text-ink-muted font-sans text-[11.5px]">
                      No watch expressions. Add any variable or arithmetic expression above.
                    </p>
                  ) : (
                    <ul className="divide-y divide-hairline/60">
                      {watches.map((w) => {
                        const evalRes = dapState.running
                          ? evaluateDebugExpression(w.expression, dapState.variables)
                          : { value: '<not paused>', type: 'idle' };
                        return (
                          <li
                            key={w.id}
                            className="flex items-center justify-between py-1 gap-2"
                          >
                            <span className="text-ink-primary truncate">{w.expression}</span>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="text-ink-secondary">
                                = {evalRes.value}
                              </span>
                              <button
                                type="button"
                                onClick={() => onRemoveWatch(w.id)}
                                className="text-ink-muted hover:text-ink-primary"
                              >
                                <Trash2 className="w-3 h-3" strokeWidth={1.5} />
                              </button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              )}

              {/* 3. CALL STACK */}
              {activeView === 'stack' && (
                dapState.stackFrames.length === 0 ? (
                  <p className="text-ink-muted font-sans text-[11.5px]">No active call stack.</p>
                ) : (
                  <ul className="space-y-1">
                    {dapState.stackFrames.map((frame) => {
                      const isActive = (dapState.activeFrameId ?? 1) === frame.id;
                      return (
                        <li key={frame.id}>
                          <button
                            type="button"
                            onClick={() => onSelectStackFrame(frame.id, frame.filePath, frame.line)}
                            className={`w-full flex items-center justify-between px-2 py-1 text-left transition-colors ${
                              isActive
                                ? 'bg-subtle text-ink-primary font-medium border-l-2 border-l-ink-primary'
                                : 'text-ink-secondary hover:bg-subtle/50'
                            }`}
                          >
                            <span className="truncate">{frame.name}</span>
                            <span className="text-ink-muted shrink-0 ml-2">
                              {frame.filePath}:{frame.line + 1}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )
              )}

              {/* 4. LOADED SCRIPTS */}
              {activeView === 'scripts' && (
                <ul className="space-y-0.5">
                  {loadedScripts.map((sc) => (
                    <li key={sc.fileId}>
                      <button
                        type="button"
                        onClick={() => onJumpToFileLine(sc.path, 0)}
                        className="w-full flex items-center justify-between px-2 py-1 text-left text-ink-primary hover:bg-subtle"
                      >
                        <span className="truncate">{sc.path}</span>
                        <span className="text-[10px] text-ink-muted ml-2 shrink-0">
                          {sc.language}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              {/* 5. BREAKPOINTS (Line, Conditional, Logpoint, Function, Data) */}
              {activeView === 'breakpoints' && (
                <div className="space-y-2">
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!bpPrimary.trim()) return;
                      if (bpKind === 'function') {
                        onAddBreakpoint({
                          kind: 'function',
                          enabled: true,
                          functionName: bpPrimary.trim(),
                          condition: bpSecondary.trim() || undefined,
                        });
                      } else if (bpKind === 'data') {
                        onAddBreakpoint({
                          kind: 'data',
                          enabled: true,
                          dataVariable: bpPrimary.trim(),
                          dataAccess: 'write',
                        });
                      } else {
                        const activeFile = files[0];
                        const lineNum = Math.max(0, (Number(bpPrimary) || 1) - 1);
                        onAddBreakpoint({
                          kind: bpKind,
                          enabled: true,
                          fileId: activeFile?.id,
                          filePath: dapState.activeFilePath ?? activeFile?.path ?? 'src/main.rs',
                          line: lineNum,
                          condition: bpKind === 'conditional' ? bpSecondary.trim() || 'true' : undefined,
                          logMessage:
                            bpKind === 'logpoint'
                              ? bpSecondary.trim() || 'Hit line {cursor_line}'
                              : undefined,
                        });
                      }
                      setBpPrimary('');
                      setBpSecondary('');
                    }}
                    className="flex items-center gap-1 flex-wrap"
                  >
                    <select
                      aria-label="Breakpoint type"
                      value={bpKind}
                      onChange={(e) =>
                        setBpKind(
                          e.target.value as 'conditional' | 'logpoint' | 'function' | 'data'
                        )
                      }
                      className="bg-surface border border-hairline px-1.5 py-0.5 text-[10.5px] text-ink-primary"
                    >
                      <option value="conditional">Conditional</option>
                      <option value="logpoint">Logpoint</option>
                      <option value="function">Function</option>
                      <option value="data">Data</option>
                    </select>
                    <input
                      type="text"
                      value={bpPrimary}
                      onChange={(e) => setBpPrimary(e.target.value)}
                      placeholder={
                        bpKind === 'function'
                          ? 'fn name'
                          : bpKind === 'data'
                            ? 'variable name'
                            : 'line #'
                      }
                      className="w-24 px-1.5 py-0.5 border border-hairline bg-surface text-[10.5px] text-ink-primary focus:border-ink-primary focus:outline-none"
                    />
                    {(bpKind === 'conditional' || bpKind === 'logpoint') && (
                      <input
                        type="text"
                        value={bpSecondary}
                        onChange={(e) => setBpSecondary(e.target.value)}
                        placeholder={
                          bpKind === 'conditional'
                            ? 'cond (e.g. line > 5)'
                            : 'msg (e.g. val={cursor_line})'
                        }
                        className="flex-1 min-w-[110px] px-1.5 py-0.5 border border-hairline bg-surface text-[10.5px] text-ink-primary focus:border-ink-primary focus:outline-none"
                      />
                    )}
                    <button
                      type="submit"
                      className="px-2 py-0.5 border border-hairline-strong text-ink-primary hover:bg-subtle"
                    >
                      + Add
                    </button>
                  </form>

                  {breakpoints.length === 0 ? (
                    <p className="text-ink-muted font-sans text-[11.5px]">
                      Click any editor line number or add a conditional/logpoint/function/data breakpoint above.
                    </p>
                  ) : (
                    <ul className="divide-y divide-hairline/50">
                      {breakpoints.map((bp) => (
                        <li
                          key={bp.id}
                          className="flex items-center justify-between py-1 gap-2"
                        >
                          <label className="flex items-center gap-1.5 min-w-0 flex-1 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={bp.enabled}
                              onChange={() => onToggleBreakpointEnabled(bp.id)}
                              className="accent-current shrink-0"
                            />
                            <span className="px-1 border border-hairline text-[9.5px] uppercase text-ink-muted shrink-0">
                              {bp.kind}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                if (bp.filePath && bp.line !== undefined) {
                                  onJumpToFileLine(bp.filePath, bp.line);
                                }
                              }}
                              className="truncate text-ink-primary hover:underline text-left"
                            >
                              {bp.kind === 'function'
                                ? `fn ${bp.functionName}`
                                : bp.kind === 'data'
                                  ? `data ${bp.dataVariable} (${bp.dataAccess ?? 'write'})`
                                  : `${bp.filePath ?? 'file'}:${(bp.line ?? 0) + 1}`}
                              {bp.condition ? ` [if ${bp.condition}]` : ''}
                              {bp.logMessage ? ` [log "${bp.logMessage}"]` : ''}
                            </button>
                          </label>
                          <button
                            type="button"
                            onClick={() => onRemoveBreakpoint(bp.id)}
                            className="text-ink-muted hover:text-ink-primary shrink-0"
                          >
                            ×
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Right: Debug Console (REPL) */}
          <div className="flex flex-col min-h-0">
            <div className="flex items-center justify-between px-3 py-1.5 border-b border-hairline bg-surface text-[10.5px] shrink-0">
              <span className="inline-flex items-center gap-1.5 text-ink-primary font-medium">
                <Terminal className="w-3 h-3 text-ink-muted" strokeWidth={1.5} />
                Debug Console (REPL)
              </span>
              <button
                type="button"
                onClick={onClearConsole}
                className="text-ink-muted hover:text-ink-primary"
              >
                Clear
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-3 py-2 font-code text-[11px] space-y-1">
              {consoleEntries.length === 0 ? (
                <div className="text-ink-muted">
                  Evaluate expressions against the active paused stack frame (e.g. `locals`, `cursor_line + 1`).
                </div>
              ) : (
                consoleEntries.map((entry) => (
                  <div
                    key={entry.id}
                    className={
                      entry.kind === 'input'
                        ? 'text-ink-primary font-medium'
                        : entry.kind === 'logpoint'
                          ? 'text-ink-primary border-l-2 border-l-ink-primary pl-2'
                          : entry.kind === 'error'
                            ? 'text-ink-primary underline decoration-dotted'
                            : 'text-ink-secondary'
                    }
                  >
                    {entry.kind === 'input' ? `> ${entry.text}` : entry.text}
                  </div>
                ))
              )}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!replInput.trim()) return;
                onEvaluateRepl(replInput.trim());
                setReplInput('');
              }}
              className="flex items-center gap-2 px-3 py-1.5 border-t border-hairline bg-surface font-code text-[11px] shrink-0"
            >
              <span className="text-ink-primary font-semibold select-none">&gt;</span>
              <input
                type="text"
                value={replInput}
                onChange={(e) => setReplInput(e.target.value)}
                placeholder="Evaluate expression in DAP REPL..."
                className="flex-1 bg-transparent text-ink-primary placeholder:text-ink-muted focus:outline-none"
              />
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
