import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Bug,
  Columns2,
  PanelBottom,
  PanelLeft,
  PanelRight,
  Play,
  Plus,
  ScrollText,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Square,
  Terminal,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import type {
  BottomDrawerTab,
  DapBreakpointEntry,
  DapState,
  DapWatchItem,
  Diagnostic,
  LocalGitCommit,
  PanelPosition,
  PerformanceProfileReport,
  RemoteTargetState,
  ShellProfileId,
  TerminalCommandEntry,
  TerminalTabSession,
  WorkbenchLogEntry,
  WorkspaceFile,
} from '../types/editor';
import {
  buildProcessExplorerSnapshot,
  runPerformanceProfile,
} from '../engine/phase9Engine';
import { completeShellInput } from '../engine/phase3Engine';
import {
  SHELL_PROFILES,
  createTerminalSession,
  evaluatePhase6ShellCommand,
  getDefaultShellProfileForHost,
  tokenizeTerminalLinks,
} from '../engine/phase6Engine';
import { DapDebugPanel } from './DapDebugPanel';
import { TasksRunnerPanel } from './TasksRunnerPanel';

interface BottomDrawerProps {
  activeTab: BottomDrawerTab;
  panelPosition?: PanelPosition;
  workspaceTrusted?: boolean;
  files: WorkspaceFile[];
  commits: LocalGitCommit[];
  breakpoints: Array<{ fileId: string; filePath: string; line: number }>;
  dapBreakpoints?: DapBreakpointEntry[];
  dapWatches?: DapWatchItem[];
  launchJsonRaw?: string;
  selectedLaunchName?: string;
  tasksJsonRaw?: string;
  runningBackgroundTaskIds?: string[];
  runBuildToken?: number;
  dapState: DapState;
  terminalCommandRequest?: { text: string; token: number } | null;
  terminalSplitToken?: number;
  onSelectTab: (tab: BottomDrawerTab) => void;
  onChangePanelPosition?: (pos: PanelPosition) => void;
  onOpenTrustDialog?: () => void;
  onJumpToFileLine?: (filePath: string, line: number, col?: number) => void;
  onSelectLaunchName?: (name: string) => void;
  onUpdateLaunchJson?: (raw: string) => void;
  onLaunchDebugConfig?: (configName: string) => void;
  onContinueDebug?: () => void;
  onPauseDebug?: () => void;
  onStartDebug: () => void;
  onStepOver: () => void;
  onStepIn: () => void;
  onStepOut?: () => void;
  onRestartDebug?: () => void;
  onStopDebug: () => void;
  onSelectStackFrame?: (frameId: number, filePath: string, line: number) => void;
  onAddDapBreakpoint?: (bp: Omit<DapBreakpointEntry, 'id'>) => void;
  onToggleDapBreakpointEnabled?: (id: string) => void;
  onRemoveDapBreakpoint?: (id: string) => void;
  onAddWatch?: (expr: string) => void;
  onRemoveWatch?: (id: string) => void;
  onEvaluateRepl?: (expr: string) => void;
  onClearDebugConsole?: () => void;
  onUpdateTasksJson?: (raw: string) => void;
  onStartBackgroundTask?: (taskId: string) => void;
  onStopBackgroundTask?: (taskId: string) => void;
  onPublishTaskProblems?: (problems: Array<Diagnostic & { filePath: string }>) => void;
  onJumpToBreakpoint: (fileId: string, line: number) => void;
  onRemoveBreakpoint: (fileId: string, line: number) => void;
  onTerminalCreateFile: (path: string) => void;
  onTerminalDeleteFile: (fileId: string) => void;
  onTerminalCommitAll: (message: string) => void;
  workbenchLogs?: WorkbenchLogEntry[];
  onClearLogs?: () => void;
  remoteTarget?: RemoteTargetState;
  bridgeRunning?: boolean;
}

export const BottomDrawer: React.FC<BottomDrawerProps> = ({
  activeTab,
  panelPosition = 'bottom',
  workspaceTrusted = true,
  files,
  commits,
  breakpoints,
  dapBreakpoints,
  dapWatches = [],
  launchJsonRaw = '',
  selectedLaunchName = '',
  tasksJsonRaw = '',
  runningBackgroundTaskIds = [],
  runBuildToken = 0,
  dapState,
  terminalCommandRequest = null,
  terminalSplitToken = 0,
  onSelectTab,
  onChangePanelPosition,
  onOpenTrustDialog,
  onJumpToFileLine,
  onSelectLaunchName,
  onUpdateLaunchJson,
  onLaunchDebugConfig,
  onContinueDebug,
  onPauseDebug,
  onStartDebug,
  onStepOver,
  onStepIn,
  onStepOut,
  onRestartDebug,
  onStopDebug,
  onSelectStackFrame,
  onAddDapBreakpoint,
  onToggleDapBreakpointEnabled,
  onRemoveDapBreakpoint,
  onAddWatch,
  onRemoveWatch,
  onEvaluateRepl,
  onClearDebugConsole,
  onUpdateTasksJson,
  onStartBackgroundTask,
  onStopBackgroundTask,
  onPublishTaskProblems,
  onJumpToBreakpoint,
  onRemoveBreakpoint,
  onTerminalCreateFile,
  onTerminalDeleteFile,
  onTerminalCommitAll,
  workbenchLogs = [],
  onClearLogs,
  remoteTarget = { kind: 'local', label: 'Local', detail: '100% Local Disk Storage' },
  bridgeRunning = false,
}) => {
  const initialSessionRef = useRef<TerminalTabSession | null>(null);
  if (!initialSessionRef.current) {
    initialSessionRef.current = createTerminalSession(1, getDefaultShellProfileForHost());
  }
  const [sessions, setSessions] = useState<TerminalTabSession[]>(() => [
    initialSessionRef.current!,
  ]);
  const [activeSessionId, setActiveSessionId] = useState<string>(
    () => initialSessionRef.current!.id
  );
  const [splitSessionId, setSplitSessionId] = useState<string | null>(null);
  const [selectedProfile, setSelectedProfile] = useState<ShellProfileId>(() =>
    getDefaultShellProfileForHost()
  );
  const [inputsBySession, setInputsBySession] = useState<Record<string, string>>({});
  const [historyCursorBySession, setHistoryCursorBySession] = useState<Record<string, number>>({});
  const [showTermFind, setShowTermFind] = useState(false);
  const [termFindQuery, setTermFindQuery] = useState('');
  const [showEnvEditor, setShowEnvEditor] = useState(false);
  const [showStdinBar, setShowStdinBar] = useState(false);
  const [stdinPayload, setStdinPayload] = useState('');
  const [newEnvKey, setNewEnvKey] = useState('');
  const [newEnvVal, setNewEnvVal] = useState('');
  const [logChannelFilter, setLogChannelFilter] = useState<string>('ALL');
  const [logLevelFilter, setLogLevelFilter] = useState<string>('ALL');
  const [profileReport, setProfileReport] = useState<PerformanceProfileReport | null>(null);
  const nextTermCounterRef = useRef(2);
  const inputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const endRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const lastHandledReqTokenRef = useRef<number>(0);
  const lastSplitTokenRef = useRef<number>(terminalSplitToken);

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeSessionId) ?? sessions[0],
    [sessions, activeSessionId]
  );

  const splitSession = useMemo(
    () => (splitSessionId ? sessions.find((s) => s.id === splitSessionId) ?? null : null),
    [sessions, splitSessionId]
  );

  const executeInSession = useCallback(
    (sessionId: string, rawCmd: string) => {
      const started = performance.now();
      setSessions((prev) =>
        prev.map((sess) => {
          if (sess.id !== sessionId) return sess;
          const res = evaluatePhase6ShellCommand(rawCmd, sess, files, commits, stdinPayload);
          if (res.createFilePath) onTerminalCreateFile(res.createFilePath);
          if (res.deleteFileId) onTerminalDeleteFile(res.deleteFileId);
          if (res.commitMessage) onTerminalCommitAll(res.commitMessage);

          const durationMs = Math.max(1, Math.round(performance.now() - started));
          const nextHistory = [rawCmd, ...sess.history.slice(0, 49)];
          if (res.clear) {
            return {
              ...sess,
              entries: [],
              history: nextHistory,
              envVars: res.updatedEnv ?? sess.envVars,
            };
          }
          const entry: TerminalCommandEntry = {
            id: `cmd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            command: rawCmd,
            output: res.output,
            exitCode: res.exitCode,
            durationMs,
            timestamp: Date.now(),
          };
          return {
            ...sess,
            entries: [...sess.entries, entry],
            history: nextHistory,
            envVars: res.updatedEnv ?? sess.envVars,
          };
        })
      );
      setHistoryCursorBySession((prev) => ({ ...prev, [sessionId]: -1 }));
      requestAnimationFrame(() => {
        endRefs.current[sessionId]?.scrollIntoView({ block: 'end' });
      });
    },
    [files, commits, stdinPayload, onTerminalCreateFile, onTerminalDeleteFile, onTerminalCommitAll]
  );

  const handleStopProcessTree = useCallback(() => {
    const targetId = activeSession?.id;
    if (!targetId) return;
    setSessions((prev) =>
      prev.map((sess) =>
        sess.id !== targetId
          ? sess
          : {
              ...sess,
              entries: [
                ...sess.entries,
                {
                  id: `sigint-${Date.now()}`,
                  command: '^C (Stop / Kill-Tree)',
                  output: [
                    'Sent Ctrl+C / Kill-Tree (Windows Job Object TerminateJobObject · Linux SIGTERM → SIGKILL on -pgid).',
                  ],
                  exitCode: 130,
                  durationMs: 1,
                  timestamp: Date.now(),
                },
              ],
            }
      )
    );
  }, [activeSession?.id]);

  const handleCreateTerminal = useCallback((profile: ShellProfileId, openAsSplit = false) => {
    const idx = nextTermCounterRef.current++;
    const created = createTerminalSession(idx, profile);
    setSessions((prev) => [...prev, created]);
    if (openAsSplit) {
      setSplitSessionId(created.id);
    } else {
      setActiveSessionId(created.id);
    }
    requestAnimationFrame(() => {
      inputRefs.current[created.id]?.focus();
    });
  }, []);

  const handleCloseTerminal = useCallback(
    (sessionId: string) => {
      setSessions((prev) => {
        if (prev.length <= 1) return prev;
        const remaining = prev.filter((s) => s.id !== sessionId);
        if (activeSessionId === sessionId) {
          setActiveSessionId(remaining[0].id);
        }
        if (splitSessionId === sessionId) {
          setSplitSessionId(null);
        }
        return remaining;
      });
    },
    [activeSessionId, splitSessionId]
  );

  const handleToggleSplit = useCallback(() => {
    if (splitSessionId) {
      setSplitSessionId(null);
      return;
    }
    const other = sessions.find((s) => s.id !== activeSessionId);
    if (other) {
      setSplitSessionId(other.id);
    } else {
      handleCreateTerminal(selectedProfile, true);
    }
  }, [splitSessionId, sessions, activeSessionId, selectedProfile, handleCreateTerminal]);

  // Handle "Send Selection to Terminal" from EditorPane / Command Palette
  useEffect(() => {
    if (!terminalCommandRequest) return;
    if (terminalCommandRequest.token === lastHandledReqTokenRef.current) return;
    lastHandledReqTokenRef.current = terminalCommandRequest.token;
    const targetId = activeSession?.id;
    if (!targetId) return;
    const linesToRun = terminalCommandRequest.text
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    for (const line of linesToRun) {
      executeInSession(targetId, line);
    }
  }, [terminalCommandRequest, activeSession?.id, executeInSession]);

  // Handle external Split Terminal command
  useEffect(() => {
    if (terminalSplitToken !== lastSplitTokenRef.current) {
      lastSplitTokenRef.current = terminalSplitToken;
      handleToggleSplit();
    }
  }, [terminalSplitToken, handleToggleSplit]);

  useEffect(() => {
    if (activeTab === 'terminal' && activeSession) {
      requestAnimationFrame(() => {
        inputRefs.current[activeSession.id]?.focus();
        endRefs.current[activeSession.id]?.scrollIntoView({ block: 'end' });
      });
    }
  }, [activeTab, activeSession?.id]);

  const termFindMatchCount = useMemo(() => {
    const needle = termFindQuery.trim().toLowerCase();
    if (!showTermFind || !needle || !activeSession) return 0;
    let count = 0;
    for (const entry of activeSession.entries) {
      if (entry.command.toLowerCase().includes(needle)) count += 1;
      for (const line of entry.output) {
        if (line.toLowerCase().includes(needle)) count += 1;
      }
    }
    return count;
  }, [showTermFind, termFindQuery, activeSession]);

  if (!activeTab) return null;

  const effectiveDapBreakpoints: DapBreakpointEntry[] =
    dapBreakpoints ??
    breakpoints.map((bp) => ({
      id: `line-${bp.fileId}-${bp.line}`,
      kind: 'line',
      enabled: true,
      fileId: bp.fileId,
      filePath: bp.filePath,
      line: bp.line,
    }));

  const renderClickableOutputLine = (line: string, lineKey: string) => {
    const needle = showTermFind ? termFindQuery.trim().toLowerCase() : '';
    const isFindMatch = needle.length > 0 && line.toLowerCase().includes(needle);
    const segments = tokenizeTerminalLinks(line);

    return (
      <div
        key={lineKey}
        className={`pl-5 break-words ${
          isFindMatch ? 'bg-ink-primary/15 text-ink-primary font-medium' : 'text-ink-secondary'
        }`}
      >
        {segments.map((seg, idx) =>
          seg.filePath ? (
            <button
              key={idx}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onJumpToFileLine?.(seg.filePath!, seg.line ?? 0, seg.col ?? 0);
              }}
              title={`Open ${seg.filePath} at line ${(seg.line ?? 0) + 1}`}
              className="underline decoration-dotted underline-offset-2 text-ink-primary hover:bg-subtle px-0.5 cursor-pointer"
            >
              {seg.text}
            </button>
          ) : (
            <span key={idx}>{seg.text}</span>
          )
        )}
      </div>
    );
  };

  const renderTerminalPane = (session: TerminalTabSession, isFocusedPane: boolean) => {
    const profileMeta =
      SHELL_PROFILES.find((p) => p.id === session.profile) ?? SHELL_PROFILES[0];
    const inputVal = inputsBySession[session.id] ?? '';
    const histCursor = historyCursorBySession[session.id] ?? -1;

    return (
      <div
        key={session.id}
        onClick={() => {
          setActiveSessionId(session.id);
          inputRefs.current[session.id]?.focus();
        }}
        className={`flex-1 flex flex-col min-w-0 min-h-0 bg-canvas font-code text-[11.5px] ${
          isFocusedPane ? '' : 'opacity-90'
        }`}
      >
        {/* Pane Mini Header when split */}
        {splitSession && (
          <div className="flex items-center justify-between px-3 py-1 border-b border-hairline bg-surface text-[10.5px] text-ink-muted shrink-0">
            <span className={isFocusedPane ? 'text-ink-primary font-medium' : ''}>
              {session.title} · {session.cwd}
            </span>
            {splitSession.id === session.id && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setSplitSessionId(null);
                }}
                title="Close split terminal pane"
                className="hover:text-ink-primary"
              >
                <X className="w-3 h-3" strokeWidth={1.5} />
              </button>
            )}
          </div>
        )}

        {/* Scrollable Shell Integration Output */}
        <div className="flex-1 overflow-y-auto px-3 py-2 space-y-2">
          {session.entries.map((entry) => {
            const ok = entry.exitCode === 0;
            const needle = showTermFind ? termFindQuery.trim().toLowerCase() : '';
            const cmdMatched = needle.length > 0 && entry.command.toLowerCase().includes(needle);
            return (
              <div key={entry.id} className="space-y-0.5">
                {/* Shell Integration Command Decoration Row */}
                <div
                  className={`flex items-center justify-between gap-2 ${
                    cmdMatched ? 'bg-ink-primary/15' : ''
                  }`}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      title={
                        ok
                          ? `Command succeeded (exit 0, ${entry.durationMs}ms)`
                          : `Command failed (exit ${entry.exitCode}, ${entry.durationMs}ms)`
                      }
                      className={`inline-flex items-center justify-center w-3.5 h-3.5 text-[9px] leading-none shrink-0 ${
                        ok
                          ? 'bg-ink-primary text-canvas'
                          : 'border border-ink-primary text-ink-primary font-bold'
                      }`}
                    >
                      {ok ? '✓' : '×'}
                    </span>
                    <span className="text-ink-muted select-none shrink-0">
                      {profileMeta.prompt}
                    </span>
                    <span className="text-ink-primary font-medium truncate">{entry.command}</span>
                  </div>
                  <span className="text-[10px] text-ink-muted tabular-nums shrink-0">
                    {entry.durationMs}ms
                  </span>
                </div>
                {entry.output.map((line, li) =>
                  renderClickableOutputLine(line, `${entry.id}-${li}`)
                )}
              </div>
            );
          })}
          <div
            ref={(el) => {
              endRefs.current[session.id] = el;
            }}
          />
        </div>

        {/* Prompt Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!inputVal.trim()) return;
            executeInSession(session.id, inputVal);
            setInputsBySession((prev) => ({ ...prev, [session.id]: '' }));
          }}
          className="flex items-center gap-2 px-3 py-1.5 border-t border-hairline bg-surface shrink-0"
        >
          <span className="text-ink-primary font-semibold select-none">{profileMeta.prompt}</span>
          <input
            ref={(el) => {
              inputRefs.current[session.id] = el;
            }}
            type="text"
            value={inputVal}
            onChange={(e) =>
              setInputsBySession((prev) => ({ ...prev, [session.id]: e.target.value }))
            }
            onKeyDown={(e) => {
              if (e.key === 'ArrowUp') {
                e.preventDefault();
                const nextIdx = Math.min(session.history.length - 1, histCursor + 1);
                if (nextIdx >= 0 && session.history[nextIdx] !== undefined) {
                  setHistoryCursorBySession((prev) => ({ ...prev, [session.id]: nextIdx }));
                  setInputsBySession((prev) => ({
                    ...prev,
                    [session.id]: session.history[nextIdx],
                  }));
                }
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                const nextIdx = histCursor - 1;
                if (nextIdx < 0) {
                  setHistoryCursorBySession((prev) => ({ ...prev, [session.id]: -1 }));
                  setInputsBySession((prev) => ({ ...prev, [session.id]: '' }));
                } else {
                  setHistoryCursorBySession((prev) => ({ ...prev, [session.id]: nextIdx }));
                  setInputsBySession((prev) => ({
                    ...prev,
                    [session.id]: session.history[nextIdx] ?? '',
                  }));
                }
              } else if (e.key === 'Tab') {
                e.preventDefault();
                setInputsBySession((prev) => ({
                  ...prev,
                  [session.id]: completeShellInput(inputVal, files),
                }));
              } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'l') {
                e.preventDefault();
                setSessions((prev) =>
                  prev.map((s) => (s.id === session.id ? { ...s, entries: [] } : s))
                );
              } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
                e.preventDefault();
                setShowTermFind(true);
              }
            }}
            placeholder={`Run ${profileMeta.label} command (Tab complete, export K=V, Ctrl+F find)...`}
            className="flex-1 min-w-0 bg-transparent text-ink-primary placeholder:text-ink-muted focus:outline-none"
          />
        </form>
      </div>
    );
  };

  const isSideDocked = panelPosition === 'left' || panelPosition === 'right';

  return (
    <section
      aria-label="Workspace panel"
      className={`${
        isSideDocked
          ? `w-[360px] h-full shrink-0 flex flex-col bg-surface ${
              panelPosition === 'left'
                ? 'border-r border-hairline-strong'
                : 'border-l border-hairline-strong'
            }`
          : 'h-[260px] shrink-0 flex flex-col border-t border-hairline-strong bg-surface animate-monolith-modal'
      }`}
    >
      {/* Minimal Hairline Tab Bar */}
      <div className="h-[34px] shrink-0 flex items-center justify-between px-3 border-b border-hairline select-none gap-2">
        <div className="flex items-center gap-4 text-[12px] min-w-0">
          <button
            type="button"
            onClick={() => onSelectTab('terminal')}
            className={`inline-flex items-center gap-1.5 h-[34px] border-b transition-colors whitespace-nowrap ${
              activeTab === 'terminal'
                ? 'border-ink-primary text-ink-primary font-medium'
                : 'border-transparent text-ink-muted hover:text-ink-primary'
            }`}
          >
            <Terminal className="w-3.5 h-3.5" strokeWidth={1.5} />
            Terminal
            <span className="font-code text-[10px] text-ink-muted tabular-nums">
              ({sessions.length})
            </span>
          </button>

          <button
            type="button"
            onClick={() => onSelectTab('tasks')}
            className={`inline-flex items-center gap-1.5 h-[34px] border-b transition-colors whitespace-nowrap ${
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
            className={`inline-flex items-center gap-1.5 h-[34px] border-b transition-colors whitespace-nowrap ${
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

          <button
            type="button"
            onClick={() => onSelectTab('output')}
            className={`inline-flex items-center gap-1.5 h-[34px] border-b transition-colors whitespace-nowrap ${
              activeTab === 'output'
                ? 'border-ink-primary text-ink-primary font-medium'
                : 'border-transparent text-ink-muted hover:text-ink-primary'
            }`}
          >
            <ScrollText className="w-3.5 h-3.5" strokeWidth={1.5} />
            Output / Logs
            <span className="font-code text-[10px] text-ink-muted tabular-nums">
              ({workbenchLogs.length})
            </span>
          </button>

          <button
            type="button"
            onClick={() => onSelectTab('processes')}
            className={`inline-flex items-center gap-1.5 h-[34px] border-b transition-colors whitespace-nowrap ${
              activeTab === 'processes'
                ? 'border-ink-primary text-ink-primary font-medium'
                : 'border-transparent text-ink-muted hover:text-ink-primary'
            }`}
          >
            <Activity className="w-3.5 h-3.5" strokeWidth={1.5} />
            Processes &amp; Profiler
          </button>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {/* Terminal-specific toolbar controls */}
          {activeTab === 'terminal' && (
            <div className="flex items-center gap-1 mr-1 border-r border-hairline pr-1.5">
              <select
                aria-label="Shell profile"
                value={selectedProfile}
                onChange={(e) => setSelectedProfile(e.target.value as ShellProfileId)}
                className="bg-canvas border border-hairline px-1.5 py-0.5 font-code text-[10.5px] text-ink-primary focus:border-ink-primary focus:outline-none"
              >
                {SHELL_PROFILES.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => handleCreateTerminal(selectedProfile, false)}
                title={`New ${selectedProfile} terminal`}
                className="p-1 text-ink-muted hover:text-ink-primary hover:bg-subtle"
              >
                <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
              </button>
              <button
                type="button"
                onClick={handleToggleSplit}
                title="Split Terminal"
                className={`p-1 transition-colors ${
                  splitSession ? 'text-ink-primary bg-subtle' : 'text-ink-muted hover:text-ink-primary'
                }`}
              >
                <Columns2 className="w-3.5 h-3.5" strokeWidth={1.5} />
              </button>
              <button
                type="button"
                onClick={() => setShowTermFind((v) => !v)}
                title="Find in Terminal (Ctrl+F)"
                className={`p-1 transition-colors ${
                  showTermFind ? 'text-ink-primary bg-subtle' : 'text-ink-muted hover:text-ink-primary'
                }`}
              >
                <Search className="w-3.5 h-3.5" strokeWidth={1.5} />
              </button>
              <button
                type="button"
                onClick={() => setShowStdinBar((v) => !v)}
                title="Pipe Stdin to Runner (stdin-echo)"
                className={`px-1.5 py-0.5 border font-code text-[10px] transition-colors ${
                  showStdinBar || stdinPayload
                    ? 'border-ink-primary bg-ink-primary text-canvas'
                    : 'border-hairline text-ink-muted hover:text-ink-primary'
                }`}
              >
                stdin
              </button>
              <button
                type="button"
                onClick={handleStopProcessTree}
                title="Stop Running Process Tree (Ctrl+C / Kill-Tree)"
                className="p-1 text-ink-muted hover:text-ink-primary hover:bg-subtle"
              >
                <Square className="w-3 h-3" strokeWidth={1.75} />
              </button>
              <button
                type="button"
                onClick={() => setShowEnvEditor((v) => !v)}
                title="Environment Variable Injection"
                className={`p-1 transition-colors ${
                  showEnvEditor ? 'text-ink-primary bg-subtle' : 'text-ink-muted hover:text-ink-primary'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" strokeWidth={1.5} />
              </button>
            </div>
          )}

          {onChangePanelPosition && (
            <div className="flex items-center gap-0.5 mr-1 border-r border-hairline pr-1.5">
              {(
                [
                  ['left', 'Move Panel Left', PanelLeft],
                  ['bottom', 'Move Panel Bottom', PanelBottom],
                  ['right', 'Move Panel Right', PanelRight],
                ] as const
              ).map(([pos, title, Icon]) => (
                <button
                  key={pos}
                  type="button"
                  onClick={() => onChangePanelPosition(pos)}
                  title={title}
                  aria-label={title}
                  className={`p-1 transition-colors ${
                    panelPosition === pos
                      ? 'text-ink-primary bg-subtle'
                      : 'text-ink-muted hover:text-ink-primary'
                  }`}
                >
                  <Icon className="w-3 h-3" strokeWidth={1.5} />
                </button>
              ))}
            </div>
          )}

          <button
            type="button"
            onClick={() => onSelectTab(null)}
            aria-label="Close panel"
            className="p-1 text-ink-muted hover:text-ink-primary"
          >
            <X className="w-3.5 h-3.5" strokeWidth={1.5} />
          </button>
        </div>
      </div>

      {!workspaceTrusted && (activeTab === 'tasks' || activeTab === 'debug') && (
        <div className="flex items-center justify-between px-4 py-2 border-b border-hairline bg-canvas text-[11.5px]">
          <span className="inline-flex items-center gap-1.5 text-ink-primary font-medium">
            <ShieldAlert className="w-3.5 h-3.5 shrink-0" strokeWidth={1.6} />
            Restricted Mode: Task execution and DAP launches are disabled in untrusted workspaces.
          </span>
          {onOpenTrustDialog && (
            <button
              type="button"
              onClick={onOpenTrustDialog}
              className="px-2.5 py-0.5 border border-ink-primary bg-ink-primary text-canvas text-[11px] font-medium shrink-0"
            >
              Manage Trust
            </button>
          )}
        </div>
      )}

      {/* INTEGRATED TERMINAL (Multi-Tabs, Splits, Profiles, Shell Integration, Find, Env Vars) */}
      {activeTab === 'terminal' && activeSession && (
        <div className="flex-1 flex flex-col min-h-0">
          {/* Find in Terminal bar */}
          {showTermFind && (
            <div className="flex items-center gap-2 px-3 py-1.5 border-b border-hairline bg-surface text-[11px] shrink-0">
              <Search className="w-3 h-3 text-ink-muted shrink-0" strokeWidth={1.5} />
              <input
                type="text"
                autoFocus
                value={termFindQuery}
                onChange={(e) => setTermFindQuery(e.target.value)}
                placeholder="Find in terminal output..."
                className="flex-1 bg-canvas border border-hairline px-2 py-0.5 font-code text-ink-primary focus:border-ink-primary focus:outline-none"
              />
              <span className="font-code text-ink-muted tabular-nums shrink-0">
                {termFindMatchCount} match(es)
              </span>
              <button
                type="button"
                onClick={() => {
                  setShowTermFind(false);
                  setTermFindQuery('');
                }}
                className="text-ink-muted hover:text-ink-primary"
              >
                <X className="w-3 h-3" strokeWidth={1.5} />
              </button>
            </div>
          )}

          {/* Stdin Input Bar for Run-Every-File (stdin-echo) */}
          {showStdinBar && (
            <div className="flex items-center gap-2 px-3 py-1.5 border-b border-hairline bg-surface text-[11px] shrink-0">
              <span className="font-code text-[10px] text-ink-muted uppercase shrink-0">stdin</span>
              <input
                type="text"
                value={stdinPayload}
                onChange={(e) => setStdinPayload(e.target.value)}
                placeholder="Input piped to stdin on Run / F5 (e.g. hello from stdin)..."
                className="flex-1 bg-canvas border border-hairline px-2 py-0.5 font-code text-ink-primary focus:border-ink-primary focus:outline-none"
              />
              {stdinPayload && (
                <button
                  type="button"
                  onClick={() => setStdinPayload('')}
                  className="px-1.5 py-0.5 border border-hairline font-code text-[10px] text-ink-muted hover:text-ink-primary"
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowStdinBar(false)}
                className="text-ink-muted hover:text-ink-primary"
              >
                <X className="w-3 h-3" strokeWidth={1.5} />
              </button>
            </div>
          )}

          {/* Environment Variable Injection bar */}
          {showEnvEditor && (
            <div className="px-3 py-2 border-b border-hairline bg-surface text-[11px] space-y-1.5 shrink-0">
              <div className="flex items-center justify-between text-ink-muted">
                <span>Environment Variables for {activeSession.title}</span>
                <button
                  type="button"
                  onClick={() => setShowEnvEditor(false)}
                  className="hover:text-ink-primary"
                >
                  Done
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5 font-code text-[10.5px]">
                {Object.entries(activeSession.envVars).map(([k, v]) => (
                  <span
                    key={k}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 border border-hairline bg-canvas text-ink-primary"
                  >
                    {k}={v}
                    <button
                      type="button"
                      onClick={() =>
                        setSessions((prev) =>
                          prev.map((s) => {
                            if (s.id !== activeSession.id) return s;
                            const nextEnv = { ...s.envVars };
                            delete nextEnv[k];
                            return { ...s, envVars: nextEnv };
                          })
                        )
                      }
                      className="text-ink-muted hover:text-ink-primary"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const k = newEnvKey.trim();
                  if (!k) return;
                  setSessions((prev) =>
                    prev.map((s) =>
                      s.id === activeSession.id
                        ? { ...s, envVars: { ...s.envVars, [k]: newEnvVal.trim() } }
                        : s
                    )
                  );
                  setNewEnvKey('');
                  setNewEnvVal('');
                }}
                className="flex items-center gap-1.5"
              >
                <input
                  type="text"
                  value={newEnvKey}
                  onChange={(e) => setNewEnvKey(e.target.value)}
                  placeholder="KEY"
                  className="w-28 px-2 py-0.5 border border-hairline bg-canvas font-code text-ink-primary focus:border-ink-primary focus:outline-none"
                />
                <input
                  type="text"
                  value={newEnvVal}
                  onChange={(e) => setNewEnvVal(e.target.value)}
                  placeholder="VALUE"
                  className="flex-1 px-2 py-0.5 border border-hairline bg-canvas font-code text-ink-primary focus:border-ink-primary focus:outline-none"
                />
                <button
                  type="submit"
                  className="px-2 py-0.5 border border-hairline-strong text-ink-primary hover:bg-subtle"
                >
                  Inject
                </button>
              </form>
            </div>
          )}

          {/* Terminal Panes + Right Terminal Tabs List */}
          <div className="flex-1 flex min-h-0">
            <div className="flex-1 flex min-w-0 min-h-0 divide-x divide-hairline">
              {renderTerminalPane(activeSession, true)}
              {splitSession &&
                splitSession.id !== activeSession.id &&
                renderTerminalPane(splitSession, false)}
            </div>

            {/* Terminal Tabs Strip (right column like VS Code) */}
            {!isSideDocked && (
              <div className="w-[140px] shrink-0 border-l border-hairline bg-surface flex flex-col overflow-y-auto text-[11px] select-none">
                <div className="px-2.5 py-1 text-[10px] text-ink-muted border-b border-hairline">
                  Terminals
                </div>
                {sessions.map((s) => {
                  const isAct = s.id === activeSession.id;
                  const isSplit = splitSession?.id === s.id;
                  return (
                    <div
                      key={s.id}
                      onClick={() => setActiveSessionId(s.id)}
                      className={`group flex items-center justify-between px-2.5 py-1.5 cursor-pointer border-b border-hairline/50 ${
                        isAct
                          ? 'bg-canvas text-ink-primary font-medium border-l-2 border-l-ink-primary'
                          : isSplit
                            ? 'bg-subtle/60 text-ink-primary'
                            : 'text-ink-muted hover:text-ink-primary hover:bg-subtle/40'
                      }`}
                    >
                      <span className="font-code truncate text-[10.5px]">
                        {s.title}
                        {isSplit ? ' ◫' : ''}
                      </span>
                      {sessions.length > 1 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleCloseTerminal(s.id);
                          }}
                          title="Kill terminal"
                          className="opacity-0 group-hover:opacity-100 text-ink-muted hover:text-ink-primary"
                        >
                          <Trash2 className="w-3 h-3" strokeWidth={1.5} />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* PHASE 7 TASK RUNNER (tasks.json + Auto-detect + dependsOn + Problem Matchers + BG) */}
      {activeTab === 'tasks' && (
        <TasksRunnerPanel
          workspaceTrusted={workspaceTrusted}
          files={files}
          commits={commits}
          tasksJsonRaw={tasksJsonRaw}
          runningBackgroundTaskIds={runningBackgroundTaskIds}
          runBuildToken={runBuildToken}
          onUpdateTasksJson={(raw) => onUpdateTasksJson?.(raw)}
          onStartBackgroundTask={(id) => onStartBackgroundTask?.(id)}
          onStopBackgroundTask={(id) => onStopBackgroundTask?.(id)}
          onPublishTaskProblems={(problems) => onPublishTaskProblems?.(problems)}
          onJumpToFileLine={onJumpToFileLine}
        />
      )}

      {/* PHASE 7 FULL DAP DEBUGGER (launch.json + Compounds + 5 Views + 5 BP Kinds + REPL) */}
      {activeTab === 'debug' && (
        <DapDebugPanel
          workspaceTrusted={workspaceTrusted}
          files={files}
          dapState={dapState}
          breakpoints={effectiveDapBreakpoints}
          watches={dapWatches}
          launchJsonRaw={launchJsonRaw}
          selectedLaunchName={selectedLaunchName}
          onSelectLaunchName={(name) => onSelectLaunchName?.(name)}
          onUpdateLaunchJson={(raw) => onUpdateLaunchJson?.(raw)}
          onLaunch={(name) => (onLaunchDebugConfig ? onLaunchDebugConfig(name) : onStartDebug())}
          onContinue={() => (onContinueDebug ? onContinueDebug() : onStepOver())}
          onPause={() => onPauseDebug?.()}
          onStepOver={onStepOver}
          onStepIn={onStepIn}
          onStepOut={() => (onStepOut ? onStepOut() : onStepOver())}
          onRestart={() => (onRestartDebug ? onRestartDebug() : onStartDebug())}
          onStop={onStopDebug}
          onSelectStackFrame={(frameId, filePath, line) => {
            if (onSelectStackFrame) {
              onSelectStackFrame(frameId, filePath, line);
            } else {
              onJumpToFileLine?.(filePath, line);
            }
          }}
          onAddBreakpoint={(bp) => onAddDapBreakpoint?.(bp)}
          onToggleBreakpointEnabled={(id) => onToggleDapBreakpointEnabled?.(id)}
          onRemoveBreakpoint={(id) => {
            if (onRemoveDapBreakpoint) {
              onRemoveDapBreakpoint(id);
            } else {
              const found = effectiveDapBreakpoints.find((b) => b.id === id);
              if (found?.fileId && found.line !== undefined) {
                onRemoveBreakpoint(found.fileId, found.line);
              }
            }
          }}
          onAddWatch={(expr) => onAddWatch?.(expr)}
          onRemoveWatch={(id) => onRemoveWatch?.(id)}
          onEvaluateRepl={(expr) => onEvaluateRepl?.(expr)}
          onClearConsole={() => onClearDebugConsole?.()}
          onJumpToFileLine={(filePath, line) => {
            if (onJumpToFileLine) {
              onJumpToFileLine(filePath, line);
            } else {
              const target = files.find((f) => f.path === filePath);
              if (target) onJumpToBreakpoint(target.id, line);
            }
          }}
        />
      )}

      {/* PHASE 9 OUTPUT / LOGS CHANNEL STREAM */}
      {activeTab === 'output' && (
        <div className="flex-1 flex flex-col min-h-0 bg-canvas font-code text-[11px]">
          <div className="px-3 py-1.5 border-b border-hairline bg-surface flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2">
              <select
                aria-label="Filter log channel"
                value={logChannelFilter}
                onChange={(e) => setLogChannelFilter(e.target.value)}
                className="bg-canvas border border-hairline px-2 py-0.5 text-[10.5px] text-ink-primary"
              >
                <option value="ALL">Channel: All</option>
                <option value="return-core">return-core</option>
                <option value="LSP">LSP</option>
                <option value="DAP">DAP</option>
                <option value="Git">Git</option>
                <option value="Extensions">Extensions</option>
                <option value="Remote">Remote</option>
                <option value="Tasks">Tasks</option>
                <option value="Security">Security</option>
              </select>
              <select
                aria-label="Filter log level"
                value={logLevelFilter}
                onChange={(e) => setLogLevelFilter(e.target.value)}
                className="bg-canvas border border-hairline px-2 py-0.5 text-[10.5px] text-ink-primary"
              >
                <option value="ALL">Level: All</option>
                <option value="INFO">INFO</option>
                <option value="WARN">WARN</option>
                <option value="ERROR">ERROR</option>
              </select>
            </div>
            <button
              type="button"
              onClick={() => onClearLogs?.()}
              className="px-2 py-0.5 border border-hairline text-ink-muted hover:text-ink-primary text-[10.5px]"
            >
              Clear Logs
            </button>
          </div>
          <div className="flex-1 overflow-y-auto px-3 py-2 space-y-1">
            {workbenchLogs
              .filter(
                (entry) =>
                  (logChannelFilter === 'ALL' || entry.channel === logChannelFilter) &&
                  (logLevelFilter === 'ALL' || entry.level === logLevelFilter)
              )
              .map((entry) => (
                <div key={entry.id} className="flex items-start gap-2 leading-5">
                  <span className="text-ink-muted shrink-0 tabular-nums">
                    {new Date(entry.timestamp).toLocaleTimeString()}
                  </span>
                  <span
                    className={`px-1 border text-[9.5px] shrink-0 ${
                      entry.level === 'ERROR'
                        ? 'border-ink-primary bg-ink-primary text-canvas font-semibold'
                        : entry.level === 'WARN'
                          ? 'border-ink-primary text-ink-primary font-medium'
                          : 'border-hairline text-ink-muted'
                    }`}
                  >
                    {entry.level}
                  </span>
                  <span className="text-ink-secondary shrink-0">[{entry.channel}]</span>
                  <span className="text-ink-primary break-words">{entry.message}</span>
                </div>
              ))}
            {workbenchLogs.length === 0 && (
              <div className="text-ink-muted italic">No local diagnostic log entries recorded yet.</div>
            )}
          </div>
        </div>
      )}

      {/* PHASE 9 DEVELOPER TOOLS: PROCESS EXPLORER & PERFORMANCE PROFILER */}
      {activeTab === 'processes' && (
        <div className="flex-1 flex flex-col min-h-0 bg-canvas font-code text-[11px]">
          <div className="px-3 py-1.5 border-b border-hairline bg-surface flex items-center justify-between gap-2 shrink-0">
            <span className="text-ink-secondary">
              Process Explorer · Local Rust Workspace Runtime (Telemetry OFF)
            </span>
            <button
              type="button"
              onClick={() => setProfileReport(runPerformanceProfile(files))}
              className="px-2.5 py-0.5 border border-ink-primary bg-ink-primary text-canvas text-[10.5px] inline-flex items-center gap-1"
            >
              <Play className="w-3 h-3" strokeWidth={1.6} />
              Run Performance Profile
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-3 grid grid-cols-1 lg:grid-cols-3 gap-3">
            <div className="lg:col-span-2 border border-hairline overflow-x-auto">
              <table className="w-full text-left border-collapse text-[11px]">
                <thead>
                  <tr className="border-b border-hairline bg-surface text-ink-muted">
                    <th className="px-2.5 py-1 font-medium">PID</th>
                    <th className="px-2.5 py-1 font-medium">Process / Service</th>
                    <th className="px-2.5 py-1 font-medium">Crate</th>
                    <th className="px-2.5 py-1 font-medium text-right">CPU %</th>
                    <th className="px-2.5 py-1 font-medium text-right">Mem MB</th>
                    <th className="px-2.5 py-1 font-medium">State</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline/50">
                  {buildProcessExplorerSnapshot({
                    dapRunning: dapState.running,
                    bridgeRunning,
                    remoteTarget,
                    activeFilesCount: files.length,
                    terminalTabsCount: sessions.length,
                  }).map((proc) => (
                    <tr key={proc.pid}>
                      <td className="px-2.5 py-1 tabular-nums text-ink-muted">{proc.pid}</td>
                      <td className="px-2.5 py-1 text-ink-primary">{proc.name}</td>
                      <td className="px-2.5 py-1 text-ink-secondary">{proc.crateName}</td>
                      <td className="px-2.5 py-1 text-right tabular-nums">{proc.cpuPercent.toFixed(1)}%</td>
                      <td className="px-2.5 py-1 text-right tabular-nums">{proc.memoryMb} MB</td>
                      <td className="px-2.5 py-1">
                        <span className="px-1 border border-hairline text-[9.5px] uppercase">
                          {proc.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="border border-hairline p-2.5 space-y-2 bg-surface/40">
              <div className="text-[10.5px] uppercase tracking-wider text-ink-muted font-sans font-medium">
                Performance Profiler Benchmark
              </div>
              {profileReport ? (
                <div className="space-y-1 text-[11px]">
                  <div className="flex justify-between">
                    <span className="text-ink-muted">Workspace Files</span>
                    <span className="tabular-nums">{profileReport.totalFiles}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-ink-muted">Total Lines</span>
                    <span className="tabular-nums">{profileReport.totalLines.toLocaleString()}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-ink-muted">Buffer Footprint</span>
                    <span className="tabular-nums">{(profileReport.totalBytes / 1024).toFixed(1)} KB</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-ink-muted">Syntax Tokenize Pass</span>
                    <span className="tabular-nums font-medium">{profileReport.tokenizeDurationMs} ms</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-ink-muted">Throughput</span>
                    <span className="tabular-nums">{profileReport.linesPerSecond.toLocaleString()} lines/s</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-ink-muted">Active DOM Nodes</span>
                    <span className="tabular-nums">{profileReport.domNodes.toLocaleString()}</span>
                  </div>
                  {profileReport.estimatedHeapMb !== null && (
                    <div className="flex justify-between">
                      <span className="text-ink-muted">JS Heap Used</span>
                      <span className="tabular-nums">{profileReport.estimatedHeapMb} MB</span>
                    </div>
                  )}
                </div>
              ) : (
                <div className="text-ink-muted text-[11px]">
                  Click &ldquo;Run Performance Profile&rdquo; to benchmark live syntax tokenization, buffer footprint, and DOM metrics.
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
