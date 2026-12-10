import React, { useMemo, useState } from 'react';
import { Bookmark, Clock, GitCommit, GitFork, ListTree, Trash2, X } from 'lucide-react';
import type {
  BookmarkItem,
  CallHierarchyData,
  Diagnostic,
  HistorySnapshot,
  LocalGitCommit,
  SecondarySidebarView,
  SymbolLocation,
  TypeHierarchyData,
  WorkspaceFile,
} from '../types/editor';
import { getDocumentSymbols } from '../engine/intelligence';

interface SecondarySidebarProps {
  open: boolean;
  view: SecondarySidebarView;
  activeFile: WorkspaceFile | null;
  diagnostics: Diagnostic[];
  snapshots: HistorySnapshot[];
  commits: LocalGitCommit[];
  references: { symbol: string; locations: SymbolLocation[] };
  bookmarks?: BookmarkItem[];
  callHierarchy?: CallHierarchyData | null;
  typeHierarchy?: TypeHierarchyData | null;
  onSelectView: (view: SecondarySidebarView) => void;
  onClose: () => void;
  onJumpToLine: (lineZeroBased: number) => void;
  onSelectFile: (fileId: string, lineZeroBased?: number) => void;
  onRestoreSnapshot: (snap: HistorySnapshot) => void;
  onOpenDiffViewer: (fileId: string) => void;
  onRemoveBookmark?: (fileId: string, lineZeroBased: number) => void;
  onClearBookmarks?: () => void;
  onInspectHierarchySymbol?: (symbol: string) => void;
}

export const SecondarySidebar: React.FC<SecondarySidebarProps> = ({
  open,
  view,
  activeFile,
  diagnostics,
  snapshots,
  commits,
  references,
  bookmarks = [],
  callHierarchy = null,
  typeHierarchy = null,
  onSelectView,
  onClose,
  onJumpToLine,
  onSelectFile,
  onRestoreSnapshot,
  onOpenDiffViewer,
  onRemoveBookmark,
  onClearBookmarks,
  onInspectHierarchySymbol,
}) => {
  const [hierarchyMode, setHierarchyMode] = useState<'call' | 'type'>('call');
  const [hierarchyDraft, setHierarchyDraft] = useState('');
  const symbols = useMemo(
    () => (activeFile ? getDocumentSymbols(activeFile) : []),
    [activeFile]
  );

  const fileCommits = useMemo(() => {
    if (!activeFile) return [];
    return commits.filter((c) => Object.prototype.hasOwnProperty.call(c.files, activeFile.path));
  }, [commits, activeFile]);

  if (!open) return null;

  return (
    <aside
      aria-label="Secondary Side Bar"
      className="w-[264px] shrink-0 border-l border-hairline bg-canvas flex flex-col min-h-0 select-none animate-drawer-right"
    >
      {/* Header Tabs */}
      <div className="h-[34px] shrink-0 flex items-center justify-between px-2 border-b border-hairline bg-surface">
        <div className="flex items-center gap-0.5 min-w-0 overflow-x-auto">
          {(
            [
              ['outline', 'Outline'],
              ['timeline', 'Timeline'],
              ['problems', 'Problems'],
              ['references', 'Refs'],
              ['hierarchy', 'Tree'],
              ['bookmarks', 'Marks'],
            ] as Array<[SecondarySidebarView, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => onSelectView(id)}
              className={`px-2 py-1 text-[11px] whitespace-nowrap transition-colors duration-100 ${
                view === id
                  ? 'text-ink-primary font-medium border-b border-ink-primary'
                  : 'text-ink-muted hover:text-ink-primary'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={onClose}
          title="Close Secondary Side Bar (Ctrl+Alt+B)"
          aria-label="Close Secondary Side Bar"
          className="p-1 text-ink-muted hover:text-ink-primary shrink-0"
        >
          <X className="w-3.5 h-3.5" strokeWidth={1.5} />
        </button>
      </div>

      {/* Outline View */}
      {view === 'outline' && (
        <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
          {!activeFile ? (
            <div className="p-4 text-[11.5px] text-ink-muted">No active document.</div>
          ) : symbols.length === 0 ? (
            <div className="p-4 text-[11.5px] text-ink-muted">
              No symbols indexed in {activeFile.name}.
            </div>
          ) : (
            symbols.map((sym, idx) => (
              <button
                key={`${sym.name}-${sym.line}-${idx}`}
                type="button"
                onClick={() => onJumpToLine(sym.line)}
                className="w-full flex items-center justify-between gap-2 px-2 py-1.5 text-left text-[11.5px] hover:bg-subtle transition-colors duration-100"
              >
                <span className="flex items-center gap-2 min-w-0">
                  <ListTree className="w-3 h-3 text-ink-muted shrink-0" strokeWidth={1.5} />
                  <span className="font-code text-ink-primary truncate">{sym.name}</span>
                </span>
                <span className="flex items-center gap-1.5 shrink-0 font-code text-[10px] text-ink-muted tabular-nums">
                  <span>{sym.kind}</span>
                  <span>:{sym.line + 1}</span>
                </span>
              </button>
            ))
          )}
        </div>
      )}

      {/* Timeline View (Unified Git Commits + Local File Snapshots) */}
      {view === 'timeline' && (
        <div className="flex-1 overflow-y-auto p-2 space-y-2">
          {!activeFile ? (
            <div className="p-4 text-[11.5px] text-ink-muted">Open a file to inspect its timeline.</div>
          ) : (
            <>
              <div className="px-2 pt-1 text-[10.5px] font-medium text-ink-muted">
                Local Snapshots ({snapshots.length})
              </div>
              {snapshots.length === 0 ? (
                <div className="px-2 py-1 text-[11px] text-ink-muted">
                  Save the file to record local history entries.
                </div>
              ) : (
                snapshots.slice(0, 12).map((snap) => (
                  <div
                    key={snap.id}
                    className="px-2 py-1.5 border border-hairline hover:border-hairline-strong text-[11px] space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 text-ink-primary font-medium truncate">
                        <Clock className="w-3 h-3 text-ink-muted shrink-0" strokeWidth={1.5} />
                        <span className="truncate">{snap.label}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => onRestoreSnapshot(snap)}
                        className="text-[10.5px] text-ink-secondary hover:text-ink-primary underline shrink-0"
                      >
                        Restore
                      </button>
                    </div>
                    <div className="font-code text-[10px] text-ink-muted tabular-nums">
                      {new Date(snap.timestamp).toLocaleTimeString()} · {snap.byteLength} B
                    </div>
                  </div>
                ))
              )}

              <div className="px-2 pt-2 text-[10.5px] font-medium text-ink-muted border-t border-hairline">
                Local Git Commits ({fileCommits.length})
              </div>
              {fileCommits.map((c) => (
                <button
                  key={c.sha}
                  type="button"
                  onClick={() => onOpenDiffViewer(activeFile.id)}
                  className="w-full text-left px-2 py-1.5 border border-hairline hover:bg-subtle text-[11px] space-y-0.5"
                >
                  <div className="flex items-center gap-1.5 text-ink-primary truncate">
                    <GitCommit className="w-3 h-3 text-ink-muted shrink-0" strokeWidth={1.5} />
                    <span className="truncate">{c.message}</span>
                  </div>
                  <div className="font-code text-[10px] text-ink-muted tabular-nums">
                    {c.sha} · {new Date(c.timestamp).toLocaleDateString()}
                  </div>
                </button>
              ))}
            </>
          )}
        </div>
      )}

      {/* Problems View (Proposal A zero-color monochrome glyphs) */}
      {view === 'problems' && (
        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {diagnostics.length === 0 ? (
            <div className="p-4 text-[11.5px] text-ink-muted">No problems detected in active buffer.</div>
          ) : (
            diagnostics.map((d, idx) => (
              <button
                key={`${d.line}-${d.col}-${idx}`}
                type="button"
                onClick={() => onJumpToLine(d.line)}
                className="w-full text-left px-2 py-1.5 border border-hairline hover:bg-subtle text-[11px] space-y-0.5"
              >
                <div className="flex items-center gap-1.5 text-ink-primary">
                  <span
                    className={`inline-flex items-center justify-center w-3.5 h-3.5 text-[9px] leading-none font-semibold shrink-0 ${
                      d.severity === 'error'
                        ? 'bg-ink-primary text-canvas'
                        : 'border border-ink-secondary text-ink-primary'
                    }`}
                  >
                    {d.severity === 'error' ? '×' : '▲'}
                  </span>
                  <span className="truncate font-medium">{d.message}</span>
                </div>
                <div className="font-code text-[10px] text-ink-muted tabular-nums pl-5">
                  Ln {d.line + 1}, Col {d.col + 1} · {d.source}
                </div>
              </button>
            ))
          )}
        </div>
      )}

      {/* References View */}
      {view === 'references' && (
        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {references.locations.length === 0 ? (
            <div className="p-4 text-[11.5px] text-ink-muted">
              Run Find All References (Shift+F12) on any symbol to populate this view.
            </div>
          ) : (
            <>
              <div className="px-2 py-1 text-[11px] text-ink-secondary font-code">
                {references.symbol} ({references.locations.length})
              </div>
              {references.locations.map((loc, idx) => (
                <button
                  key={`${loc.fileId}-${loc.line}-${idx}`}
                  type="button"
                  onClick={() => onSelectFile(loc.fileId, loc.line)}
                  className="w-full text-left px-2 py-1.5 border border-hairline hover:bg-subtle text-[11px]"
                >
                  <div className="font-code text-[10.5px] text-ink-primary truncate">
                    {loc.filePath}:{loc.line + 1}
                  </div>
                  <div className="font-code text-[10.5px] text-ink-muted truncate">
                    {loc.lineText.trim()}
                  </div>
                </button>
              ))}
            </>
          )}
        </div>
      )}

      {/* Bookmarks View */}
      {view === 'bookmarks' && (
        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          <div className="flex items-center justify-between px-2 py-1 text-[10.5px] text-ink-muted border-b border-hairline mb-1">
            <span>Bookmarks ({bookmarks.length})</span>
            {bookmarks.length > 0 && onClearBookmarks && (
              <button
                type="button"
                onClick={onClearBookmarks}
                className="text-ink-muted hover:text-ink-primary underline cursor-pointer"
              >
                Clear All
              </button>
            )}
          </div>
          {bookmarks.length === 0 ? (
            <div className="p-4 text-[11.5px] text-ink-muted leading-relaxed">
              No bookmarks yet. Press <span className="font-code text-ink-primary">Ctrl+Alt+K</span> or Alt+Click a line number to bookmark lines.
            </div>
          ) : (
            bookmarks.map((bm) => (
              <div
                key={`${bm.fileId}-${bm.line}`}
                className="flex items-start justify-between gap-1.5 px-2 py-1.5 border border-hairline hover:bg-subtle text-[11px]"
              >
                <button
                  type="button"
                  onClick={() => onSelectFile(bm.fileId, bm.line)}
                  className="flex-1 text-left min-w-0 cursor-pointer"
                >
                  <div className="flex items-center gap-1.5 font-code text-[10.5px] text-ink-primary truncate">
                    <Bookmark className="w-3 h-3 fill-current shrink-0" strokeWidth={1.5} />
                    <span className="truncate">
                      {bm.filePath}:{bm.line + 1}
                    </span>
                  </div>
                  <div className="font-code text-[10px] text-ink-muted truncate pl-4 mt-0.5">
                    {bm.preview || '(empty line)'}
                  </div>
                </button>
                {onRemoveBookmark && (
                  <button
                    type="button"
                    onClick={() => onRemoveBookmark(bm.fileId, bm.line)}
                    title="Remove bookmark"
                    className="p-1 text-ink-muted hover:text-ink-primary shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" strokeWidth={1.5} />
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      )}
      {/* Call & Type Hierarchy View */}
      {view === 'hierarchy' && (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="p-2 border-b border-hairline space-y-1.5 bg-surface shrink-0">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setHierarchyMode('call')}
                className={`flex-1 py-1 text-[10.5px] border cursor-pointer ${
                  hierarchyMode === 'call'
                    ? 'border-ink-primary bg-ink-primary text-canvas font-medium'
                    : 'border-hairline text-ink-secondary hover:text-ink-primary'
                }`}
              >
                Call Hierarchy
              </button>
              <button
                type="button"
                onClick={() => setHierarchyMode('type')}
                className={`flex-1 py-1 text-[10.5px] border cursor-pointer ${
                  hierarchyMode === 'type'
                    ? 'border-ink-primary bg-ink-primary text-canvas font-medium'
                    : 'border-hairline text-ink-secondary hover:text-ink-primary'
                }`}
              >
                Type Hierarchy
              </button>
            </div>
            {onInspectHierarchySymbol && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (hierarchyDraft.trim()) {
                    onInspectHierarchySymbol(hierarchyDraft.trim());
                  }
                }}
                className="flex items-center gap-1"
              >
                <input
                  type="text"
                  value={hierarchyDraft}
                  onChange={(e) => setHierarchyDraft(e.target.value)}
                  placeholder="Inspect symbol name..."
                  className="flex-1 bg-canvas border border-hairline px-2 py-1 font-code text-[11px] text-ink-primary placeholder:text-ink-muted focus:border-ink-primary focus:outline-none"
                />
                <button
                  type="submit"
                  className="px-2 py-1 border border-hairline text-[10px] text-ink-primary hover:bg-subtle cursor-pointer"
                >
                  Go
                </button>
              </form>
            )}
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-2 text-[11px]">
            {hierarchyMode === 'call' ? (
              !callHierarchy || !callHierarchy.target ? (
                <div className="p-3 text-ink-muted leading-relaxed">
                  Run <span className="font-code text-ink-primary">Show Call Hierarchy</span> from the Command Palette or enter a function name above.
                </div>
              ) : (
                <>
                  <div className="px-2 py-1 font-code text-ink-primary font-semibold border-b border-hairline flex items-center gap-1.5">
                    <GitFork className="w-3 h-3 shrink-0" strokeWidth={1.5} />
                    {callHierarchy.target}()
                  </div>
                  <div className="px-2 text-[10px] uppercase tracking-wider text-ink-muted">
                    Incoming Callers ({callHierarchy.incoming.length})
                  </div>
                  {callHierarchy.incoming.length === 0 ? (
                    <div className="px-2 text-ink-muted text-[10.5px]">No incoming callers found.</div>
                  ) : (
                    callHierarchy.incoming.map((n, idx) => (
                      <button
                        key={`in-${n.fileId}-${n.line}-${idx}`}
                        type="button"
                        onClick={() => onSelectFile(n.fileId, n.line)}
                        className="w-full text-left px-2 py-1.5 border border-hairline hover:bg-subtle cursor-pointer"
                      >
                        <div className="font-code text-ink-primary truncate">
                          ← {n.symbol}() · {n.filePath}:{n.line + 1}
                        </div>
                        <div className="font-code text-[10px] text-ink-muted truncate">{n.detail}</div>
                      </button>
                    ))
                  )}

                  <div className="px-2 pt-2 text-[10px] uppercase tracking-wider text-ink-muted border-t border-hairline">
                    Outgoing Callees ({callHierarchy.outgoing.length})
                  </div>
                  {callHierarchy.outgoing.length === 0 ? (
                    <div className="px-2 text-ink-muted text-[10.5px]">No outgoing calls found.</div>
                  ) : (
                    callHierarchy.outgoing.map((n, idx) => (
                      <button
                        key={`out-${n.fileId}-${n.line}-${idx}`}
                        type="button"
                        onClick={() => onSelectFile(n.fileId, n.line)}
                        className="w-full text-left px-2 py-1.5 border border-hairline hover:bg-subtle cursor-pointer"
                      >
                        <div className="font-code text-ink-primary truncate">
                          → {n.symbol}() · :{n.line + 1}
                        </div>
                        <div className="font-code text-[10px] text-ink-muted truncate">{n.detail}</div>
                      </button>
                    ))
                  )}
                </>
              )
            ) : !typeHierarchy || !typeHierarchy.target ? (
              <div className="p-3 text-ink-muted leading-relaxed">
                Run <span className="font-code text-ink-primary">Show Type Hierarchy</span> from the Command Palette or enter a struct/trait/class name above.
              </div>
            ) : (
              <>
                <div className="px-2 py-1 font-code text-ink-primary font-semibold border-b border-hairline">
                  {typeHierarchy.target}
                </div>
                <div className="px-2 text-[10px] uppercase tracking-wider text-ink-muted">
                  Supertypes / Traits ({typeHierarchy.supertypes.length})
                </div>
                {typeHierarchy.supertypes.length === 0 ? (
                  <div className="px-2 text-ink-muted text-[10.5px]">No supertypes found.</div>
                ) : (
                  typeHierarchy.supertypes.map((n, idx) => (
                    <button
                      key={`sup-${n.fileId}-${n.line}-${idx}`}
                      type="button"
                      onClick={() => onSelectFile(n.fileId, n.line)}
                      className="w-full text-left px-2 py-1.5 border border-hairline hover:bg-subtle cursor-pointer"
                    >
                      <div className="font-code text-ink-primary truncate">
                        ↑ {n.symbol} ({n.kind}) · {n.filePath}:{n.line + 1}
                      </div>
                      <div className="font-code text-[10px] text-ink-muted truncate">{n.detail}</div>
                    </button>
                  ))
                )}

                <div className="px-2 pt-2 text-[10px] uppercase tracking-wider text-ink-muted border-t border-hairline">
                  Subtypes / Implementations ({typeHierarchy.subtypes.length})
                </div>
                {typeHierarchy.subtypes.length === 0 ? (
                  <div className="px-2 text-ink-muted text-[10.5px]">No subtypes found.</div>
                ) : (
                  typeHierarchy.subtypes.map((n, idx) => (
                    <button
                      key={`sub-${n.fileId}-${n.line}-${idx}`}
                      type="button"
                      onClick={() => onSelectFile(n.fileId, n.line)}
                      className="w-full text-left px-2 py-1.5 border border-hairline hover:bg-subtle cursor-pointer"
                    >
                      <div className="font-code text-ink-primary truncate">
                        ↓ {n.symbol} ({n.kind}) · {n.filePath}:{n.line + 1}
                      </div>
                      <div className="font-code text-[10px] text-ink-muted truncate">{n.detail}</div>
                    </button>
                  ))
                )}
              </>
            )}
          </div>
        </div>
      )}
    </aside>
  );
};
