import React, { useMemo, useState } from 'react';
import { FileJson, Hammer, Play, Square, Wrench } from 'lucide-react';
import type { Diagnostic, TaskConfigItem, WorkspaceFile } from '../types/editor';
import {
  autoDetectWorkspaceTasks,
  parseTasksJson,
  resolveTaskDependencies,
  runProblemMatcher,
} from '../engine/phase7Engine';
import { evaluateLocalShellCommand } from '../engine/phase3Engine';
import type { LocalGitCommit } from '../types/editor';

interface TasksRunnerPanelProps {
  workspaceTrusted: boolean;
  files: WorkspaceFile[];
  commits: LocalGitCommit[];
  tasksJsonRaw: string;
  runningBackgroundTaskIds: string[];
  onUpdateTasksJson: (raw: string) => void;
  onStartBackgroundTask: (taskId: string) => void;
  onStopBackgroundTask: (taskId: string) => void;
  onPublishTaskProblems: (problems: Array<Diagnostic & { filePath: string }>) => void;
  onJumpToFileLine?: (filePath: string, line: number, col?: number) => void;
  runBuildToken?: number;
}

export const TasksRunnerPanel: React.FC<TasksRunnerPanelProps> = ({
  workspaceTrusted,
  files,
  commits,
  tasksJsonRaw,
  runningBackgroundTaskIds,
  onUpdateTasksJson,
  onStartBackgroundTask,
  onStopBackgroundTask,
  onPublishTaskProblems,
  onJumpToFileLine,
  runBuildToken = 0,
}) => {
  const [editingTasksJson, setEditingTasksJson] = useState(false);
  const [taskLogs, setTaskLogs] = useState<string[]>([
    'Task Runner ready (tasks.json + auto-detected cargo/npm/make/python + Problem Matchers).',
    'Press Ctrl+Shift+B to execute the default Build task with dependsOn resolution.',
  ]);
  const [matchedProblems, setMatchedProblems] = useState<
    Array<Diagnostic & { filePath: string }>
  >([]);
  const lastBuildTokenRef = React.useRef(runBuildToken);

  const parsedCfg = useMemo(() => parseTasksJson(tasksJsonRaw), [tasksJsonRaw]);
  const autoTasks = useMemo(() => autoDetectWorkspaceTasks(files), [files]);

  const allTasks = useMemo<TaskConfigItem[]>(
    () => [...parsedCfg.tasks, ...autoTasks],
    [parsedCfg.tasks, autoTasks]
  );

  const defaultBuildTask = useMemo(
    () =>
      allTasks.find((t) => t.isDefaultBuild) ??
      allTasks.find((t) => t.group === 'build') ??
      allTasks[0],
    [allTasks]
  );

  const executeTaskChain = React.useCallback(
    (target: TaskConfigItem) => {
      if (!workspaceTrusted) {
        setTaskLogs((prev) => [
          ...prev,
          `[Restricted Mode] Blocked task '${target.label}'. Trust workspace to execute tasks.`,
        ]);
        return;
      }

      const resolved = resolveTaskDependencies(allTasks, target.label);
      if (resolved.error) {
        setTaskLogs((prev) => [...prev, `[Task Error] ${resolved.error}`]);
        return;
      }

      const stamp = new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });

      const appendedLogs: string[] = [];
      const collectedProblems: Array<Diagnostic & { filePath: string }> = [];

      if (resolved.order.length > 1) {
        appendedLogs.push(
          `[${stamp}] Dependency chain: ${resolved.order.map((t) => t.label).join(' → ')}`
        );
      }

      for (const task of resolved.order) {
        appendedLogs.push(
          `[${stamp}] > ${task.label} (${task.command})${task.isBackground ? ' [background]' : ''}`
        );
        if (task.isBackground) {
          onStartBackgroundTask(task.id);
          appendedLogs.push(`  Watching workspace locally (problemMatcher: ${task.problemMatcher || 'none'})...`);
        }

        const res = evaluateLocalShellCommand(task.command, files, commits);
        const outLines = [...res.output];

        // Also scan workspace files for any real TODO/FIXME or syntax markers so problem matchers
        // demonstrate live diagnostic extraction into the Problems view.
        if (task.problemMatcher) {
          for (const f of files.slice(0, 6)) {
            if (f.largeFileMode || f.isBinary) continue;
            const lines = f.content.split('\n');
            lines.forEach((ln, idx) => {
              if (ln.includes('FIXME') || ln.includes('unwrap()')) {
                outLines.push(
                  `${f.path}:${idx + 1}:1: warning: [${task.problemMatcher}] ${
                    ln.includes('FIXME') ? 'FIXME marker found' : 'Avoid unwrap() in production code'
                  }`
                );
              }
            });
          }
          const parsed = runProblemMatcher(task.problemMatcher, outLines);
          collectedProblems.push(...parsed);
        }

        appendedLogs.push(...outLines);
        appendedLogs.push(
          `[${stamp}] Completed '${task.label}' (exit 0${
            task.problemMatcher ? `, matcher ${task.problemMatcher}` : ''
          })`
        );
      }

      setTaskLogs((prev) => [...prev, ...appendedLogs, '']);
      setMatchedProblems(collectedProblems);
      onPublishTaskProblems(collectedProblems);
    },
    [
      allTasks,
      commits,
      files,
      onPublishTaskProblems,
      onStartBackgroundTask,
      workspaceTrusted,
    ]
  );

  // Trigger Run Build Task (Ctrl+Shift+B) when requested from App
  React.useEffect(() => {
    if (runBuildToken !== lastBuildTokenRef.current) {
      lastBuildTokenRef.current = runBuildToken;
      if (defaultBuildTask) executeTaskChain(defaultBuildTask);
    }
  }, [runBuildToken, defaultBuildTask, executeTaskChain]);

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-canvas">
      {/* Top Tasks Toolbar */}
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-hairline bg-surface text-[11px] gap-2 shrink-0">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={!workspaceTrusted || !defaultBuildTask}
            onClick={() => defaultBuildTask && executeTaskChain(defaultBuildTask)}
            title="Run Default Build Task (Ctrl+Shift+B)"
            className="inline-flex items-center gap-1 px-2.5 py-0.5 border border-ink-primary bg-ink-primary text-canvas font-medium hover:opacity-90 disabled:opacity-40"
          >
            <Hammer className="w-3 h-3" strokeWidth={1.6} />
            Run Build Task (Ctrl+Shift+B)
          </button>
          <button
            type="button"
            onClick={() => setEditingTasksJson((v) => !v)}
            className={`inline-flex items-center gap-1 px-2 py-0.5 border ${
              editingTasksJson
                ? 'border-ink-primary text-ink-primary bg-subtle'
                : 'border-hairline text-ink-muted hover:text-ink-primary'
            }`}
          >
            <FileJson className="w-3 h-3" strokeWidth={1.5} />
            tasks.json
          </button>
        </div>

        <div className="flex items-center gap-3 font-code text-[10.5px] text-ink-muted">
          {runningBackgroundTaskIds.length > 0 && (
            <span className="text-ink-primary font-medium">
              BG Running: {runningBackgroundTaskIds.length}
            </span>
          )}
          <span>Matched Problems: {matchedProblems.length}</span>
          <button
            type="button"
            onClick={() => setTaskLogs([])}
            className="hover:text-ink-primary"
          >
            Clear Log
          </button>
        </div>
      </div>

      {editingTasksJson ? (
        <div className="flex-1 flex flex-col min-h-0 p-3 gap-2">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-code text-ink-primary font-medium">
              .return/tasks.json (dependsOn, isBackground, problemMatcher)
            </span>
            {parsedCfg.error ? (
              <span className="font-code text-ink-primary border border-ink-primary px-2 py-0.5">
                JSON Error: {parsedCfg.error}
              </span>
            ) : (
              <span className="font-code text-ink-muted">
                Valid · {parsedCfg.tasks.length} configured + {autoTasks.length} auto-detected
              </span>
            )}
          </div>
          <textarea
            aria-label="tasks.json editor"
            value={tasksJsonRaw}
            onChange={(e) => onUpdateTasksJson(e.target.value)}
            spellCheck={false}
            className="flex-1 p-2.5 border border-hairline bg-surface font-code text-[11px] text-ink-primary focus:border-ink-primary focus:outline-none resize-none"
          />
        </div>
      ) : (
        <div className="flex-1 flex min-h-0 divide-x divide-hairline">
          {/* Task Catalog (tasks.json + auto-detected) */}
          <div className="w-[330px] shrink-0 overflow-y-auto bg-surface">
            {allTasks.map((task) => {
              const isBgActive = runningBackgroundTaskIds.includes(task.id);
              return (
                <div
                  key={task.id}
                  className="flex items-center justify-between px-3 py-2 border-b border-hairline gap-2"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <Wrench className="w-3 h-3 text-ink-muted shrink-0" strokeWidth={1.5} />
                      <span className="font-code text-[11.5px] text-ink-primary font-medium truncate">
                        {task.label}
                      </span>
                      {task.isDefaultBuild && (
                        <span className="px-1 border border-ink-primary text-[9px] font-code text-ink-primary shrink-0">
                          BUILD
                        </span>
                      )}
                      {task.isBackground && (
                        <span className="px-1 border border-hairline-strong text-[9px] font-code text-ink-secondary shrink-0">
                          {isBgActive ? 'ACTIVE' : 'BG'}
                        </span>
                      )}
                    </div>
                    <div className="font-code text-[10px] text-ink-muted truncate mt-0.5">
                      {task.command}
                      {task.dependsOn && task.dependsOn.length > 0
                        ? ` · deps: ${task.dependsOn.join(', ')}`
                        : ''}
                      {task.problemMatcher ? ` · ${task.problemMatcher}` : ''}
                    </div>
                  </div>
                  {isBgActive ? (
                    <button
                      type="button"
                      onClick={() => onStopBackgroundTask(task.id)}
                      className="inline-flex items-center gap-1 px-2 py-1 border border-ink-primary text-[10.5px] text-ink-primary hover:bg-subtle shrink-0"
                    >
                      <Square className="w-3 h-3" strokeWidth={1.5} />
                      Stop
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={!workspaceTrusted}
                      onClick={() => executeTaskChain(task)}
                      className="inline-flex items-center gap-1 px-2 py-1 border border-hairline-strong text-[10.5px] text-ink-primary hover:bg-subtle disabled:opacity-40 shrink-0"
                    >
                      <Play className="w-3 h-3" strokeWidth={1.5} />
                      Run
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {/* Output Log + Matched Problems */}
          <div className="flex-1 flex flex-col min-w-0 min-h-0">
            {matchedProblems.length > 0 && (
              <div className="max-h-[82px] overflow-y-auto border-b border-hairline bg-surface px-3 py-1.5 space-y-1 shrink-0">
                <div className="text-[10px] text-ink-muted font-medium">
                  Problem Matcher Output ({matchedProblems.length})
                </div>
                {matchedProblems.map((p, idx) => (
                  <button
                    key={`${p.filePath}-${p.line}-${idx}`}
                    type="button"
                    onClick={() => onJumpToFileLine?.(p.filePath, p.line, p.col)}
                    className="w-full flex items-center justify-between text-left font-code text-[10.5px] text-ink-primary hover:bg-subtle px-1 py-0.5"
                  >
                    <span className="truncate">
                      [{p.severity === 'error' ? '×' : '▲'}] {p.filePath}:{p.line + 1} — {p.message}
                    </span>
                    <span className="text-ink-muted shrink-0 ml-2">{p.source}</span>
                  </button>
                ))}
              </div>
            )}
            <div className="flex-1 overflow-y-auto p-3 bg-canvas font-code text-[11px] text-ink-secondary leading-relaxed">
              {taskLogs.map((line, i) => (
                <div
                  key={i}
                  className={line.includes(' > ') ? 'text-ink-primary font-medium' : ''}
                >
                  {line || '\u00a0'}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
