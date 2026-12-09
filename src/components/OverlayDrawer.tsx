import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  FileDiff,
  FilePlus,
  FileText,
  GitBranch,
  GitCommit,
  History,
  Layers,
  Lock,
  Play,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  Diagnostic,
  DrawerView,
  EditorSettings,
  HistorySnapshot,
  KeymapMode,
  LanguageConfig,
  LocalGitCommit,
  MonochromeThemeTokens,
  SearchQuery,
  SymbolLocation,
  ThemeMode,
  WasmPluginItem,
  WorkspaceFile,
  WorkspaceSearchMatch,
} from '../types/editor';
import { findMatchesInContent, formatSettingsAsJsonc } from '../engine/bufferOps';
import { SAMPLE_CUSTOM_LANGUAGE_JSONC } from '../engine/languageRegistry';
import { en } from '../i18n/en';

interface OverlayDrawerProps {
  view: DrawerView;
  files: WorkspaceFile[];
  activeFile: WorkspaceFile;
  diagnostics: Diagnostic[];
  snapshots: HistorySnapshot[];
  languages: LanguageConfig[];
  references: { symbol: string; locations: SymbolLocation[] };
  commits: LocalGitCommit[];
  plugins: WasmPluginItem[];
  themeTokens: MonochromeThemeTokens;
  settings: EditorSettings;
  settingsRawJsonc: string;
  settingsError: string | null;
  onClose: () => void;
  onSelectFile: (fileId: string, jumpLine?: number) => void;
  onCreateFile: (path: string) => void;
  onDeleteFile: (fileId: string) => void;
  onImportLocalFiles: (fileList: FileList) => void;
  onOpenLargeStressFile: () => void;
  onSaveSnapshot: () => void;
  onRestoreSnapshot: (snapshot: HistorySnapshot) => void;
  onRegisterLanguageJsonc: (rawJsonc: string) => string | null;
  onCommitLocal: (stagedPaths: string[], message: string) => void;
  onOpenDiffViewer: (fileId: string) => void;
  onTogglePluginEnabled: (id: string) => void;
  onTogglePluginCap: (
    id: string,
    cap: 'readWorkspace' | 'writeBuffers' | 'registerCommands'
  ) => void;
  onRunPlugin: (plugin: WasmPluginItem) => void;
  onUpdateThemeTokens: (tokens: MonochromeThemeTokens) => void;
  onResetThemeTokens: () => void;
  onOpenThemeEditor: () => void;
  onUpdateSettingsJsonc: (raw: string) => void;
  onPatchSettings: (patch: Partial<EditorSettings>) => void;
}

export const OverlayDrawer: React.FC<OverlayDrawerProps> = ({
  view,
  files,
  activeFile,
  diagnostics,
  snapshots,
  languages,
  references,
  commits,
  plugins,
  themeTokens,
  settings,
  settingsRawJsonc,
  settingsError,
  onClose,
  onSelectFile,
  onCreateFile,
  onDeleteFile,
  onImportLocalFiles,
  onOpenLargeStressFile,
  onSaveSnapshot,
  onRestoreSnapshot,
  onRegisterLanguageJsonc,
  onCommitLocal,
  onOpenDiffViewer,
  onTogglePluginEnabled,
  onTogglePluginCap,
  onRunPlugin,
  onUpdateThemeTokens,
  onResetThemeTokens,
  onOpenThemeEditor,
  onUpdateSettingsJsonc,
  onPatchSettings,
}) => {
  const [newPath, setNewPath] = useState('');
  const [creating, setCreating] = useState(false);
  const [searchQuery, setSearchQuery] = useState<SearchQuery>({
    pattern: '',
    isRegex: false,
    caseSensitive: false,
    wholeWord: false,
  });
  const [selectedSnapshotId, setSelectedSnapshotId] = useState<string | null>(null);
  const [langJsonc, setLangJsonc] = useState(SAMPLE_CUSTOM_LANGUAGE_JSONC);
  const [langError, setLangError] = useState<string | null>(null);
  const [commitMessage, setCommitMessage] = useState('');
  const [unstagedPaths, setUnstagedPaths] = useState<Set<string>>(() => new Set());
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const workspaceMatches = useMemo<WorkspaceSearchMatch[]>(() => {
    if (view !== 'search' || !searchQuery.pattern.trim()) return [];
    const results: WorkspaceSearchMatch[] = [];
    for (const file of files) {
      if (file.largeFileMode && searchQuery.pattern.length < 2) continue;
      const matches = findMatchesInContent(file.content, searchQuery, 80);
      for (const m of matches) {
        results.push({
          fileId: file.id,
          filePath: file.path,
          line: m.line,
          col: m.col,
          lineText: m.lineText.trim(),
        });
        if (results.length >= 250) return results;
      }
    }
    return results;
  }, [view, files, searchQuery]);

  const changedGitFiles = useMemo(() => {
    const headFiles = commits[0]?.files ?? {};
    return files
      .filter((f) => !f.largeFileMode && headFiles[f.path] !== f.content)
      .map((f) => ({
        file: f,
        status: headFiles[f.path] === undefined ? 'Untracked' : 'Modified',
      }));
  }, [files, commits]);

  if (!view) return null;

  const isRightDrawer =
    view === 'settings' ||
    view === 'history' ||
    view === 'problems' ||
    view === 'languages' ||
    view === 'references' ||
    view === 'plugins' ||
    view === 'theme';

  const title =
    view === 'explorer'
      ? en.drawers.explorerTitle
      : view === 'search'
        ? en.drawers.searchTitle
        : view === 'git'
          ? en.drawers.gitTitle
          : view === 'plugins'
            ? en.drawers.pluginsTitle
            : view === 'theme'
              ? en.drawers.themeTitle
              : view === 'history'
                ? en.drawers.historyTitle
                : view === 'problems'
                  ? en.drawers.problemsTitle
                  : view === 'languages'
                    ? en.drawers.languagesTitle
                    : view === 'references'
                      ? `${en.drawers.referencesTitle}${references.symbol ? ` · ${references.symbol}` : ''}`
                      : en.drawers.settingsTitle;

  const selectedSnapshot =
    snapshots.find((s) => s.id === selectedSnapshotId) ?? snapshots[0] ?? null;

  return (
    <div
      className="fixed inset-0 z-40 flex bg-black/25"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      {isRightDrawer && <div className="flex-1" />}

      <aside
        onClick={(e) => e.stopPropagation()}
        className={`h-full w-full ${
          view === 'settings' || view === 'languages' || view === 'plugins' || view === 'theme'
            ? 'max-w-[490px]'
            : 'max-w-[390px]'
        } bg-surface flex flex-col ${
          isRightDrawer
            ? 'border-l border-hairline-strong animate-drawer-right'
            : 'border-r border-hairline-strong animate-drawer-left'
        }`}
      >
        <div className="h-[44px] shrink-0 flex items-center justify-between px-4 border-b border-hairline">
          <h2 className="text-[13px] font-semibold text-ink-primary tracking-tight truncate">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close panel"
            className="p-1 text-ink-muted hover:text-ink-primary transition-colors duration-100"
          >
            <X className="w-3.5 h-3.5" strokeWidth={1.5} />
          </button>
        </div>

        {/* FILE EXPLORER */}
        {view === 'explorer' && (
          <div className="flex flex-col flex-1 min-h-0">
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-hairline gap-2">
              <button
                type="button"
                onClick={() => setCreating((v) => !v)}
                className="inline-flex items-center gap-1.5 text-[12px] text-ink-primary hover:underline whitespace-nowrap"
              >
                <FilePlus className="w-3.5 h-3.5" strokeWidth={1.5} />
                {en.actions.newFile}
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 text-[12px] text-ink-secondary hover:text-ink-primary whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" strokeWidth={1.5} />
                Import Local
              </button>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files && e.target.files.length > 0) {
                    onImportLocalFiles(e.target.files);
                    e.target.value = '';
                  }
                }}
              />
            </div>

            {creating && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const clean = newPath.trim();
                  if (clean) {
                    onCreateFile(clean);
                    setNewPath('');
                    setCreating(false);
                  }
                }}
                className="flex items-center gap-2 px-4 py-2.5 border-b border-hairline bg-canvas"
              >
                <input
                  type="text"
                  autoFocus
                  value={newPath}
                  onChange={(e) => setNewPath(e.target.value)}
                  placeholder="crates/return-core/src/mod.rs"
                  className="flex-1 bg-transparent font-code text-[12px] text-ink-primary placeholder:text-ink-muted focus:outline-none"
                />
                <button
                  type="submit"
                  className="px-2.5 py-1 text-[11px] font-medium border border-hairline-strong text-ink-primary hover:bg-subtle"
                >
                  Create
                </button>
              </form>
            )}

            <ul role="tree" className="flex-1 overflow-y-auto py-1">
              {files.map((file) => {
                const isActive = file.id === activeFile.id;
                const isDirty = file.content !== file.savedContent;
                return (
                  <li
                    key={file.id}
                    role="treeitem"
                    aria-selected={isActive}
                    className={`group flex items-center justify-between px-4 py-2 text-[12px] cursor-pointer transition-colors duration-75 ${
                      isActive
                        ? 'bg-subtle text-ink-primary font-medium'
                        : 'text-ink-secondary hover:bg-subtle/50 hover:text-ink-primary'
                    }`}
                    onClick={() => {
                      onSelectFile(file.id);
                      onClose();
                    }}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <FileText className="w-3.5 h-3.5 shrink-0 text-ink-muted" strokeWidth={1.4} />
                      <span className="truncate font-code text-[12px]">{file.path}</span>
                      {isDirty && <span className="font-code text-ink-muted">*</span>}
                    </div>
                    {files.length > 1 && (
                      <button
                        type="button"
                        aria-label={`Delete ${file.path}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteFile(file.id);
                        }}
                        className="opacity-0 group-hover:opacity-100 p-1 text-ink-muted hover:text-diag-error transition-opacity"
                      >
                        <Trash2 className="w-3 h-3" strokeWidth={1.5} />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>

            <div className="p-4 border-t border-hairline space-y-2.5">
              <button
                type="button"
                onClick={() => {
                  onOpenLargeStressFile();
                  onClose();
                }}
                className="w-full flex items-center justify-center gap-2 py-2 px-3 border border-hairline-strong text-[12px] text-ink-primary hover:bg-subtle transition-colors duration-100"
              >
                <Layers className="w-3.5 h-3.5" strokeWidth={1.5} />
                {en.actions.largeFileDemo}
              </button>
              <p className="text-[11px] text-ink-muted leading-relaxed">
                100% local storage (IndexedDB / OS disk). Drag and drop local files onto the canvas to open immediately.
              </p>
            </div>
          </div>
        )}

        {/* MULTI-FILE WORKSPACE SEARCH */}
        {view === 'search' && (
          <div className="flex flex-col flex-1 min-h-0">
            <div className="p-4 border-b border-hairline space-y-2.5">
              <input
                type="text"
                autoFocus
                value={searchQuery.pattern}
                onChange={(e) => setSearchQuery((q) => ({ ...q, pattern: e.target.value }))}
                placeholder="Search across all local files..."
                className="w-full px-3 py-2 border border-hairline bg-canvas font-code text-[12px] text-ink-primary placeholder:text-ink-muted focus:border-ink-primary focus:outline-none"
              />
              <div className="flex items-center justify-between text-[11px]">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSearchQuery((q) => ({ ...q, isRegex: !q.isRegex }))}
                    className={`px-2 py-0.5 border font-code ${
                      searchQuery.isRegex
                        ? 'border-ink-primary text-ink-primary bg-subtle'
                        : 'border-hairline text-ink-muted hover:text-ink-primary'
                    }`}
                  >
                    .*
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setSearchQuery((q) => ({ ...q, caseSensitive: !q.caseSensitive }))
                    }
                    className={`px-2 py-0.5 border font-code ${
                      searchQuery.caseSensitive
                        ? 'border-ink-primary text-ink-primary bg-subtle'
                        : 'border-hairline text-ink-muted hover:text-ink-primary'
                    }`}
                  >
                    Aa
                  </button>
                  <button
                    type="button"
                    onClick={() => setSearchQuery((q) => ({ ...q, wholeWord: !q.wholeWord }))}
                    className={`px-2 py-0.5 border font-code ${
                      searchQuery.wholeWord
                        ? 'border-ink-primary text-ink-primary bg-subtle'
                        : 'border-hairline text-ink-muted hover:text-ink-primary'
                    }`}
                  >
                    \b
                  </button>
                </div>
                <span className="font-code tabular-nums text-ink-muted">
                  {workspaceMatches.length} matches
                </span>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto">
              {!searchQuery.pattern.trim() ? (
                <p className="p-4 text-[12px] text-ink-muted leading-relaxed">
                  {en.drawers.emptySearch}
                </p>
              ) : workspaceMatches.length === 0 ? (
                <p className="p-4 text-[12px] text-ink-muted">No matches in local workspace.</p>
              ) : (
                <ul>
                  {workspaceMatches.map((m, idx) => (
                    <li
                      key={`${m.fileId}-${m.line}-${m.col}-${idx}`}
                      onClick={() => {
                        onSelectFile(m.fileId, m.line);
                        onClose();
                      }}
                      className="px-4 py-2.5 border-b border-hairline cursor-pointer hover:bg-subtle transition-colors duration-75"
                    >
                      <div className="flex items-center justify-between text-[11px] text-ink-muted mb-1">
                        <span className="font-code truncate">{m.filePath}</span>
                        <span className="font-code tabular-nums shrink-0 ml-2">
                          Ln {m.line + 1}
                        </span>
                      </div>
                      <div className="font-code text-[12px] text-ink-primary truncate">
                        {m.lineText}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}

        {/* SYMBOL REFERENCES */}
        {view === 'references' && (
          <div className="flex-1 overflow-y-auto">
            {references.locations.length === 0 ? (
              <p className="p-4 text-[12px] text-ink-muted leading-relaxed">
                {en.drawers.emptyReferences}
              </p>
            ) : (
              <ul>
                {references.locations.map((loc, idx) => (
                  <li
                    key={`${loc.fileId}-${loc.line}-${loc.col}-${idx}`}
                    onClick={() => {
                      onSelectFile(loc.fileId, loc.line);
                      onClose();
                    }}
                    className="px-4 py-2.5 border-b border-hairline cursor-pointer hover:bg-subtle transition-colors duration-75"
                  >
                    <div className="flex items-center justify-between text-[11px] text-ink-muted mb-1">
                      <span className="font-code truncate">{loc.filePath}</span>
                      <span className="font-code tabular-nums shrink-0 ml-2">
                        Ln {loc.line + 1}, Col {loc.col + 1}
                      </span>
                    </div>
                    <div className="font-code text-[12px] text-ink-primary truncate">
                      {loc.lineText}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* LANGUAGES, TREE-SITTER/TEXTMATE GRAMMARS & LOCAL LSP */}
        {view === 'languages' && (
          <div className="flex flex-col flex-1 min-h-0 overflow-y-auto">
            <div className="px-4 py-2.5 border-b border-hairline text-[11px] text-ink-muted leading-relaxed">
              Add new languages, tree-sitter `.so`/`.dll` grammars, TextMate fallbacks, local LSP servers, and external formatters without recompiling.
            </div>

            <div className="max-h-[42%] overflow-y-auto border-b border-hairline">
              {languages.map((lang) => (
                <div
                  key={lang.id}
                  className="px-4 py-2.5 border-b border-hairline text-[12px] space-y-1"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-ink-primary">
                      {lang.displayName}
                      {lang.isCustom ? ' · Custom' : ''}
                    </span>
                    <span className="font-code text-[11px] text-ink-muted">
                      {lang.extensions.map((e) => `.${e}`).join(', ') || 'heuristic'}
                    </span>
                  </div>
                  <div className="font-code text-[11px] text-ink-secondary flex flex-wrap gap-x-3 gap-y-0.5">
                    <span>LSP: {lang.lspCommand ?? 'none'}</span>
                    <span>Fmt: {lang.formatterCommand ?? 'built-in'}</span>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-col flex-1 p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-medium text-ink-primary">
                  Register Language Config (Local JSONC)
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const err = onRegisterLanguageJsonc(langJsonc);
                    setLangError(err);
                  }}
                  className="px-3 py-1 border border-hairline-strong text-[11px] font-medium text-ink-primary hover:bg-subtle"
                >
                  Register Locally
                </button>
              </div>

              {langError && (
                <div className="flex items-center gap-1.5 text-[11px] text-diag-error border border-diag-error/40 px-2.5 py-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" strokeWidth={1.6} />
                  <span>Error: {langError}</span>
                </div>
              )}

              <textarea
                aria-label="Custom language JSONC definition"
                value={langJsonc}
                onChange={(e) => setLangJsonc(e.target.value)}
                spellCheck={false}
                className="flex-1 min-h-[190px] p-3 border border-hairline bg-canvas font-code text-[11px] leading-relaxed text-ink-primary focus:border-ink-primary focus:outline-none resize-none"
              />
            </div>
          </div>
        )}

        {/* LOCAL FILE HISTORY */}
        {view === 'history' && (
          <div className="flex flex-col flex-1 min-h-0">
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-hairline">
              <span className="font-code text-[11px] text-ink-secondary truncate">
                {activeFile.path}
              </span>
              <button
                type="button"
                onClick={onSaveSnapshot}
                className="inline-flex items-center gap-1 px-2.5 py-1 border border-hairline-strong text-[11px] font-medium text-ink-primary hover:bg-subtle whitespace-nowrap shrink-0"
              >
                <Plus className="w-3 h-3" strokeWidth={1.5} />
                {en.actions.snapshot}
              </button>
            </div>

            {snapshots.length === 0 ? (
              <div className="p-4 text-[12px] text-ink-muted leading-relaxed">
                {en.drawers.emptyHistory}
              </div>
            ) : (
              <div className="flex flex-col flex-1 min-h-0">
                <ul className="max-h-[45%] overflow-y-auto border-b border-hairline">
                  {snapshots.map((snap) => {
                    const isSel = selectedSnapshot?.id === snap.id;
                    const stamp = new Date(snap.timestamp).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                    });
                    return (
                      <li
                        key={snap.id}
                        onClick={() => setSelectedSnapshotId(snap.id)}
                        className={`px-4 py-2.5 border-b border-hairline cursor-pointer transition-colors duration-75 ${
                          isSel ? 'bg-subtle text-ink-primary' : 'text-ink-secondary hover:bg-subtle/50'
                        }`}
                      >
                        <div className="flex items-center justify-between text-[12px]">
                          <span className="inline-flex items-center gap-1.5 font-medium">
                            <History className="w-3 h-3 text-ink-muted" strokeWidth={1.5} />
                            {snap.label}
                          </span>
                          <span className="font-code text-[11px] text-ink-muted tabular-nums">
                            {stamp}
                          </span>
                        </div>
                        <div className="text-[11px] font-code text-ink-muted mt-0.5 tabular-nums">
                          {snap.byteLength.toLocaleString()} bytes · local snapshot
                        </div>
                      </li>
                    );
                  })}
                </ul>

                {selectedSnapshot && (
                  <div className="flex flex-col flex-1 min-h-0">
                    <div className="flex items-center justify-between px-4 py-2 border-b border-hairline">
                      <span className="text-[11px] text-ink-muted">Snapshot Preview</span>
                      <button
                        type="button"
                        onClick={() => {
                          onRestoreSnapshot(selectedSnapshot);
                          onClose();
                        }}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 border border-hairline-strong text-[11px] font-medium text-ink-primary hover:bg-subtle"
                      >
                        <RotateCcw className="w-3 h-3" strokeWidth={1.5} />
                        {en.actions.restore}
                      </button>
                    </div>
                    <pre className="flex-1 overflow-auto p-4 font-code text-[11px] text-ink-secondary leading-relaxed whitespace-pre-wrap">
                      {selectedSnapshot.content.slice(0, 4000)}
                    </pre>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* DIAGNOSTICS (PROBLEMS) */}
        {view === 'problems' && (
          <div className="flex-1 overflow-y-auto">
            {diagnostics.length === 0 ? (
              <p className="p-4 text-[12px] text-ink-muted leading-relaxed">
                {en.drawers.emptyProblems}
              </p>
            ) : (
              <ul>
                {diagnostics.map((d, idx) => (
                  <li
                    key={`${d.line}-${d.col}-${idx}`}
                    onClick={() => {
                      onSelectFile(activeFile.id, d.line);
                      onClose();
                    }}
                    className="px-4 py-3 border-b border-hairline cursor-pointer hover:bg-subtle transition-colors duration-75"
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span
                        className={`inline-flex items-center gap-1.5 text-[11px] font-medium ${
                          d.severity === 'error' ? 'text-diag-error' : 'text-diag-warn'
                        }`}
                      >
                        {d.severity === 'error' ? (
                          <AlertCircle className="w-3.5 h-3.5" strokeWidth={1.6} />
                        ) : (
                          <AlertTriangle className="w-3.5 h-3.5" strokeWidth={1.6} />
                        )}
                        {d.severity === 'error' ? en.status.error : en.status.warn}
                      </span>
                      <span className="font-code text-[11px] text-ink-muted tabular-nums">
                        Ln {d.line + 1}, Col {d.col + 1} · {d.source}
                      </span>
                    </div>
                    <p className="text-[12px] text-ink-primary">{d.message}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* LOCAL GIT (Hybrid gitoxide reads + local git CLI writes) */}
        {view === 'git' && (
          <div className="flex flex-col flex-1 min-h-0 overflow-y-auto">
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-hairline text-[12px]">
              <span className="inline-flex items-center gap-1.5 font-code text-ink-primary">
                <GitBranch className="w-3.5 h-3.5 text-ink-muted" strokeWidth={1.5} />
                main · {commits[0]?.sha ?? 'HEAD'}
              </span>
              <label className="inline-flex items-center gap-1.5 text-[11px] text-ink-secondary cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.showGitBlame}
                  onChange={(e) => onPatchSettings({ showGitBlame: e.target.checked })}
                  className="accent-current"
                />
                Inline Blame
              </label>
            </div>

            {/* Commit Composer */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const staged = changedGitFiles
                  .map((c) => c.file.path)
                  .filter((p) => !unstagedPaths.has(p));
                if (staged.length === 0) return;
                onCommitLocal(staged, commitMessage);
                setCommitMessage('');
                setUnstagedPaths(new Set());
              }}
              className="p-4 border-b border-hairline space-y-2.5"
            >
              <input
                type="text"
                value={commitMessage}
                onChange={(e) => setCommitMessage(e.target.value)}
                placeholder="Commit message (100% local repository)..."
                className="w-full px-3 py-2 border border-hairline bg-canvas text-[12px] text-ink-primary placeholder:text-ink-muted focus:border-ink-primary focus:outline-none"
              />
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-code text-ink-muted tabular-nums">
                  {changedGitFiles.filter((c) => !unstagedPaths.has(c.file.path)).length} staged /{' '}
                  {changedGitFiles.length} changed
                </span>
                <button
                  type="submit"
                  disabled={
                    changedGitFiles.filter((c) => !unstagedPaths.has(c.file.path)).length === 0
                  }
                  className="px-3 py-1 border border-hairline-strong text-[11px] font-medium text-ink-primary hover:bg-subtle disabled:opacity-40"
                >
                  Commit Locally
                </button>
              </div>
            </form>

            {/* Working Tree Changes */}
            <div className="border-b border-hairline">
              <div className="px-4 py-2 text-[11px] text-ink-muted font-medium border-b border-hairline/60">
                Working Tree Changes
              </div>
              {changedGitFiles.length === 0 ? (
                <p className="px-4 py-3 text-[12px] text-ink-muted">
                  Working tree clean. Edit any local file to inspect monochrome diffs and commit.
                </p>
              ) : (
                <ul>
                  {changedGitFiles.map(({ file, status }) => {
                    const isStaged = !unstagedPaths.has(file.path);
                    return (
                      <li
                        key={file.id}
                        className="flex items-center justify-between px-4 py-2 border-b border-hairline/50 text-[12px] gap-2"
                      >
                        <label className="flex items-center gap-2 min-w-0 cursor-pointer flex-1">
                          <input
                            type="checkbox"
                            checked={isStaged}
                            onChange={() => {
                              setUnstagedPaths((prev) => {
                                const next = new Set(prev);
                                if (next.has(file.path)) next.delete(file.path);
                                else next.add(file.path);
                                return next;
                              });
                            }}
                            className="accent-current shrink-0"
                          />
                          <span className="font-code text-[11px] text-ink-primary truncate">
                            {file.path}
                          </span>
                          <span className="font-code text-[10px] text-ink-muted shrink-0">
                            {status === 'Untracked' ? 'U' : 'M'}
                          </span>
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            onOpenDiffViewer(file.id);
                            onClose();
                          }}
                          className="inline-flex items-center gap-1 px-2 py-0.5 border border-hairline text-[11px] text-ink-secondary hover:text-ink-primary hover:bg-subtle shrink-0"
                        >
                          <FileDiff className="w-3 h-3" strokeWidth={1.5} />
                          Diff
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {/* Local Commit Log */}
            <div className="flex-1 overflow-y-auto">
              <div className="px-4 py-2 text-[11px] text-ink-muted font-medium border-b border-hairline/60">
                Local Commit History ({commits.length})
              </div>
              <ul>
                {commits.map((c) => (
                  <li key={c.sha} className="px-4 py-2.5 border-b border-hairline/50 space-y-0.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="inline-flex items-center gap-1.5 font-code text-ink-primary font-medium">
                        <GitCommit className="w-3 h-3 text-ink-muted" strokeWidth={1.5} />
                        {c.sha}
                      </span>
                      <span className="font-code text-ink-muted tabular-nums">
                        {new Date(c.timestamp).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                    <p className="text-[12px] text-ink-primary truncate">{c.message}</p>
                    <p className="text-[11px] text-ink-muted font-code">{c.author}</p>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}

        {/* WASM PLUGINS (Extism / Wasmtime Local Sandbox) */}
        {view === 'plugins' && (
          <div className="flex flex-col flex-1 min-h-0 overflow-y-auto">
            <div className="px-4 py-2.5 border-b border-hairline text-[11px] text-ink-muted leading-relaxed">
              Sandboxed WebAssembly extensions powered by Extism over Wasmtime. Network access is strictly denied by default to guarantee 100% local execution.
            </div>
            <div className="divide-y divide-hairline">
              {plugins.map((plugin) => (
                <div key={plugin.id} className="p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[13px] font-medium text-ink-primary truncate">
                          {plugin.name}
                        </span>
                        <span className="font-code text-[10px] text-ink-muted">
                          v{plugin.version}
                        </span>
                      </div>
                      <p className="text-[11px] text-ink-secondary mt-0.5 leading-relaxed">
                        {plugin.description}
                      </p>
                      <div className="font-code text-[10px] text-ink-muted mt-1">
                        {plugin.id} · {plugin.wasmEntry}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <label className="inline-flex items-center gap-1.5 text-[11px] text-ink-secondary cursor-pointer">
                        <input
                          type="checkbox"
                          checked={plugin.enabled}
                          onChange={() => onTogglePluginEnabled(plugin.id)}
                          className="accent-current"
                        />
                        Enabled
                      </label>
                      <button
                        type="button"
                        disabled={!plugin.enabled}
                        onClick={() => onRunPlugin(plugin)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 border border-hairline-strong text-[11px] text-ink-primary hover:bg-subtle disabled:opacity-40"
                      >
                        <Play className="w-3 h-3" strokeWidth={1.5} />
                        Run
                      </button>
                    </div>
                  </div>

                  {/* Capability Sandbox Matrix */}
                  <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] font-code">
                    {(
                      [
                        ['readWorkspace', 'readWorkspace'],
                        ['writeBuffers', 'writeBuffers'],
                        ['registerCommands', 'registerCommands'],
                      ] as const
                    ).map(([capKey, label]) => (
                      <label
                        key={capKey}
                        className="inline-flex items-center gap-1.5 px-2 py-0.5 border border-hairline cursor-pointer text-ink-secondary hover:text-ink-primary"
                      >
                        <input
                          type="checkbox"
                          checked={plugin.capabilities[capKey]}
                          onChange={() => onTogglePluginCap(plugin.id, capKey)}
                          className="accent-current"
                        />
                        {label}
                      </label>
                    ))}
                    <span
                      title="Hard-enforced local-only invariant: plugins cannot open sockets or HTTP connections"
                      className="inline-flex items-center gap-1 px-2 py-0.5 border border-hairline text-ink-muted"
                    >
                      <Lock className="w-2.5 h-2.5" strokeWidth={1.5} />
                      allowNetwork: denied
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* MONOCHROME THEME EDITOR */}
        {view === 'theme' && (
          <div className="flex flex-col flex-1 min-h-0 overflow-y-auto p-4 space-y-5">
            <div className="flex items-center justify-between">
              <p className="text-[11px] text-ink-muted leading-relaxed">
                Fine-tune pure monochrome luminance steps and typographic syntax rules. Saved strictly locally.
              </p>
              <button
                type="button"
                onClick={onResetThemeTokens}
                className="px-2.5 py-1 border border-hairline text-[11px] text-ink-secondary hover:text-ink-primary hover:bg-subtle shrink-0 ml-3"
              >
                Reset Defaults
              </button>
            </div>

            {/* Monochrome Presets */}
            <div className="space-y-2">
              <div className="text-[11px] font-medium text-ink-primary">Monochrome Presets</div>
              <div className="grid grid-cols-3 gap-2 text-[11px]">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateThemeTokens({
                      ...themeTokens,
                      darkCanvas: '#000000',
                      darkSurface: '#0a0a0a',
                      darkHairline: '#222222',
                      darkInk: '#ffffff',
                      lightCanvas: '#ffffff',
                      lightSurface: '#fafafa',
                      lightHairline: '#e2e2e2',
                      lightInk: '#000000',
                    })
                  }
                  className="py-1.5 px-2 border border-hairline hover:border-ink-primary text-ink-primary"
                >
                  Pure OLED
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateThemeTokens({
                      ...themeTokens,
                      darkCanvas: '#0c0c0c',
                      darkSurface: '#141414',
                      darkHairline: '#2a2a2a',
                      darkInk: '#f0f0f0',
                      lightCanvas: '#f6f6f6',
                      lightSurface: '#eeeeee',
                      lightHairline: '#d4d4d4',
                      lightInk: '#141414',
                    })
                  }
                  className="py-1.5 px-2 border border-hairline hover:border-ink-primary text-ink-primary"
                >
                  Soft Paper
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateThemeTokens({
                      ...themeTokens,
                      darkCanvas: '#111111',
                      darkSurface: '#191919',
                      darkHairline: '#333333',
                      darkInk: '#fafafa',
                      lightCanvas: '#ffffff',
                      lightSurface: '#f4f4f4',
                      lightHairline: '#cccccc',
                      lightInk: '#000000',
                    })
                  }
                  className="py-1.5 px-2 border border-hairline hover:border-ink-primary text-ink-primary"
                >
                  Graphite
                </button>
              </div>
            </div>

            {/* Dark Greyscale Tokens */}
            <div className="space-y-2 border-t border-hairline pt-4">
              <div className="text-[11px] font-medium text-ink-primary">Dark Theme Luminance</div>
              <div className="grid grid-cols-2 gap-2.5 text-[11px]">
                {(
                  [
                    ['darkCanvas', 'Canvas'],
                    ['darkSurface', 'Surface'],
                    ['darkHairline', 'Hairline'],
                    ['darkInk', 'Primary Ink'],
                  ] as const
                ).map(([key, label]) => (
                  <label
                    key={key}
                    className="flex items-center justify-between border border-hairline px-2.5 py-2"
                  >
                    <span className="text-ink-secondary">{label}</span>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={themeTokens[key]}
                        onChange={(e) => {
                          // Clamp selected color to pure greyscale luminance to honor strict monochrome rule
                          const hex = e.target.value;
                          const r = parseInt(hex.slice(1, 3), 16);
                          const g = parseInt(hex.slice(3, 5), 16);
                          const b = parseInt(hex.slice(5, 7), 16);
                          const lum = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
                          const h = lum.toString(16).padStart(2, '0');
                          onUpdateThemeTokens({ ...themeTokens, [key]: `#${h}${h}${h}` });
                        }}
                        className="w-5 h-5 bg-transparent border border-hairline cursor-pointer"
                      />
                      <span className="font-code text-ink-primary">{themeTokens[key]}</span>
                    </div>
                  </label>
                ))}
              </div>
            </div>

            {/* Light Greyscale Tokens */}
            <div className="space-y-2 border-t border-hairline pt-4">
              <div className="text-[11px] font-medium text-ink-primary">Light Theme Luminance</div>
              <div className="grid grid-cols-2 gap-2.5 text-[11px]">
                {(
                  [
                    ['lightCanvas', 'Canvas'],
                    ['lightSurface', 'Surface'],
                    ['lightHairline', 'Hairline'],
                    ['lightInk', 'Primary Ink'],
                  ] as const
                ).map(([key, label]) => (
                  <label
                    key={key}
                    className="flex items-center justify-between border border-hairline px-2.5 py-2"
                  >
                    <span className="text-ink-secondary">{label}</span>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={themeTokens[key]}
                        onChange={(e) => {
                          const hex = e.target.value;
                          const r = parseInt(hex.slice(1, 3), 16);
                          const g = parseInt(hex.slice(3, 5), 16);
                          const b = parseInt(hex.slice(5, 7), 16);
                          const lum = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
                          const h = lum.toString(16).padStart(2, '0');
                          onUpdateThemeTokens({ ...themeTokens, [key]: `#${h}${h}${h}` });
                        }}
                        className="w-5 h-5 bg-transparent border border-hairline cursor-pointer"
                      />
                      <span className="font-code text-ink-primary">{themeTokens[key]}</span>
                    </div>
                  </label>
                ))}
              </div>
            </div>

            {/* Monochrome Syntax Typography Controls */}
            <div className="space-y-2 border-t border-hairline pt-4">
              <div className="text-[11px] font-medium text-ink-primary">
                Typographic Syntax Differentiation
              </div>
              <div className="space-y-2 text-[12px]">
                {(
                  [
                    ['boldKeywords', 'Bold Keywords (Weight 600)'],
                    ['italicComments', 'Italic Comments (Muted Grey)'],
                    ['underlineTypes', 'Underlined Types & Structs'],
                  ] as const
                ).map(([key, label]) => (
                  <label
                    key={key}
                    className="flex items-center justify-between border border-hairline px-3 py-2 cursor-pointer hover:bg-subtle/50"
                  >
                    <span className="text-ink-secondary">{label}</span>
                    <input
                      type="checkbox"
                      checked={themeTokens[key]}
                      onChange={(e) =>
                        onUpdateThemeTokens({ ...themeTokens, [key]: e.target.checked })
                      }
                      className="accent-current"
                    />
                  </label>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* LOCAL JSONC SETTINGS */}
        {view === 'settings' && (
          <div className="flex flex-col flex-1 min-h-0 overflow-y-auto">
            <div className="p-4 border-b border-hairline space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-[12px] text-ink-primary">Theme</span>
                <div className="flex items-center gap-2">
                  <div className="flex items-center border border-hairline">
                    {(['dark', 'light', 'system'] as ThemeMode[]).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => onPatchSettings({ theme: mode })}
                        className={`px-3 py-1 text-[11px] capitalize transition-colors duration-100 ${
                          settings.theme === mode
                            ? 'bg-ink-primary text-canvas font-medium'
                            : 'text-ink-secondary hover:text-ink-primary'
                        }`}
                      >
                        {mode}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={onOpenThemeEditor}
                    className="px-2.5 py-1 border border-hairline text-[11px] text-ink-secondary hover:text-ink-primary hover:bg-subtle"
                  >
                    Customize
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-[12px] text-ink-primary">Keybindings</span>
                <div className="flex items-center border border-hairline">
                  {(['standard', 'vim', 'emacs'] as KeymapMode[]).map((km) => (
                    <button
                      key={km}
                      type="button"
                      onClick={() => onPatchSettings({ keymapMode: km })}
                      className={`px-3 py-1 text-[11px] capitalize transition-colors duration-100 ${
                        settings.keymapMode === km
                          ? 'bg-ink-primary text-canvas font-medium'
                          : 'text-ink-secondary hover:text-ink-primary'
                      }`}
                    >
                      {km}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 text-[12px]">
                <label className="flex items-center justify-between border border-hairline px-3 py-2">
                  <span className="text-ink-secondary">Font Size</span>
                  <input
                    type="number"
                    min={11}
                    max={22}
                    value={settings.fontSize}
                    onChange={(e) =>
                      onPatchSettings({
                        fontSize: Math.max(11, Math.min(22, Number(e.target.value) || 14)),
                      })
                    }
                    className="w-12 text-right bg-transparent font-code text-ink-primary focus:outline-none"
                  />
                </label>

                <label className="flex items-center justify-between border border-hairline px-3 py-2">
                  <span className="text-ink-secondary">Tab Size</span>
                  <input
                    type="number"
                    min={2}
                    max={8}
                    value={settings.tabSize}
                    onChange={(e) =>
                      onPatchSettings({
                        tabSize: Math.max(2, Math.min(8, Number(e.target.value) || 4)),
                      })
                    }
                    className="w-12 text-right bg-transparent font-code text-ink-primary focus:outline-none"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2 text-[12px]">
                {(
                  [
                    ['highContrast', 'High Contrast'],
                    ['wordWrap', 'Word Wrap'],
                    ['minimap', 'Canvas Minimap'],
                    ['stickyScroll', 'Sticky Scroll'],
                    ['autoCloseBrackets', 'Auto-Close Brackets'],
                    ['autoIndent', 'Auto-Indent'],
                    ['formatOnSave', 'Format on Save'],
                    ['showGitBlame', 'Inline Git Blame'],
                  ] as const
                ).map(([key, label]) => (
                  <label
                    key={key}
                    className="flex items-center justify-between border border-hairline px-3 py-2 cursor-pointer hover:bg-subtle/50"
                  >
                    <span className="text-ink-secondary">{label}</span>
                    <input
                      type="checkbox"
                      checked={Boolean(settings[key])}
                      onChange={(e) => onPatchSettings({ [key]: e.target.checked })}
                      className="accent-current"
                    />
                  </label>
                ))}
              </div>
            </div>

            <div className="flex flex-col flex-1 min-h-[240px] p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-medium text-ink-primary">
                  settings.jsonc (Local Only)
                </span>
                <button
                  type="button"
                  onClick={() => onUpdateSettingsJsonc(formatSettingsAsJsonc(settings))}
                  className="text-[11px] text-ink-muted hover:text-ink-primary"
                >
                  Format JSONC
                </button>
              </div>

              {settingsError && (
                <div className="flex items-center gap-1.5 text-[11px] text-diag-error border border-diag-error/40 px-2.5 py-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" strokeWidth={1.6} />
                  <span>Error: {settingsError}</span>
                </div>
              )}

              <textarea
                aria-label="Raw JSONC settings editor"
                value={settingsRawJsonc}
                onChange={(e) => onUpdateSettingsJsonc(e.target.value)}
                spellCheck={false}
                className="flex-1 w-full min-h-[200px] p-3 border border-hairline bg-canvas font-code text-[12px] leading-relaxed text-ink-primary focus:border-ink-primary focus:outline-none resize-none"
              />
            </div>
          </div>
        )}
      </aside>
    </div>
  );
};
