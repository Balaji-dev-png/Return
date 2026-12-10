import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Archive,
  ArrowDownToLine,
  ArrowUpFromLine,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Eye,
  FileDiff,
  FilePlus,
  FileText,
  Folder,
  FolderGit2,
  FolderOpen,
  GitBranch,
  GitCommit,
  GitMerge,
  History,
  Layers,
  Lock,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Tag,
  Trash2,
  Undo2,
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
  LocalGitRepoState,
  MonochromeThemeTokens,
  SearchQuery,
  SymbolLocation,
  ThemeMode,
  WasmPluginItem,
  WorkspaceFile,
  WorkspaceProfile,
  WorkspaceRootFolder,
  WorkspaceSearchMatch,
  LspServerStatus,
} from '../types/editor';
import {
  findMatchesInContent,
  matchGlobPattern,
} from '../engine/bufferOps';
import { getDocumentSymbols } from '../engine/intelligence';
import {
  computeReplacePreviewItems,
  isPathGitignored,
  parseGitignoreRules,
} from '../engine/phase6Engine';
import {
  BUNDLED_LSP_SERVERS,
  getLanguageConfigurationJson,
  loadLspServerStatuses,
  persistLspServerStatuses,
} from '../engine/phase7Engine';
import {
  FILE_ICON_THEMES,
  PRODUCT_ICON_THEMES,
  getFileIconBadge,
} from '../engine/phase8Engine';
import { SAMPLE_CUSTOM_LANGUAGE_JSONC } from '../engine/languageRegistry';
import { en } from '../i18n/en';
import { getUiStrings } from '../i18n/locales';
import { ExtensionsPanel } from './ExtensionsPanel';
import { SettingsParityPanel } from './SettingsParityPanel';

interface FolderNode {
  name: string;
  fullPath: string;
  folders: Map<string, FolderNode>;
  files: WorkspaceFile[];
}

function buildFolderTree(files: WorkspaceFile[]): FolderNode {
  const root: FolderNode = { name: '', fullPath: '', folders: new Map(), files: [] };
  const sorted = [...files].sort((a, b) => a.path.localeCompare(b.path));
  for (const file of sorted) {
    const parts = file.path.split('/');
    let cur = root;
    for (let i = 0; i < parts.length - 1; i++) {
      const seg = parts[i];
      let next = cur.folders.get(seg);
      if (!next) {
        next = {
          name: seg,
          fullPath: cur.fullPath ? `${cur.fullPath}/${seg}` : seg,
          folders: new Map(),
          files: [],
        };
        cur.folders.set(seg, next);
      }
      cur = next;
    }
    cur.files.push(file);
  }
  return root;
}

interface OverlayDrawerProps {
  view: DrawerView;
  docked?: boolean;
  files: WorkspaceFile[];
  activeFile: WorkspaceFile;
  openEditors?: Array<{ groupId: string; file: WorkspaceFile; pinned: boolean; preview: boolean }>;
  workspaceRoots?: WorkspaceRootFolder[];
  diagnostics: Diagnostic[];
  snapshots: HistorySnapshot[];
  languages: LanguageConfig[];
  references: { symbol: string; locations: SymbolLocation[] };
  commits: LocalGitCommit[];
  gitRepo?: LocalGitRepoState;
  plugins: WasmPluginItem[];
  themeTokens: MonochromeThemeTokens;
  settings: EditorSettings;
  settingsRawJsonc: string;
  settingsError: string | null;
  onClose: () => void;
  onSelectFile: (fileId: string, jumpLine?: number) => void;
  onOpenFilePreview?: (fileId: string) => void;
  onCloseOpenEditor?: (groupId: string, fileId: string) => void;
  onJumpToLine?: (lineZeroBased: number) => void;
  onOpenTrustDialog?: () => void;
  onOpenSearchEditor?: (initialPattern?: string) => void;
  onCreateFile: (path: string) => void;
  onRenameFile: (fileId: string, newPath: string) => void;
  onDeleteFile: (fileId: string) => void;
  onImportLocalFiles: (fileList: FileList) => void;
  onOpenLargeStressFile: () => void;
  onReplaceInFiles: (
    query: SearchQuery,
    replacement: string,
    includeGlob: string,
    excludeGlob: string
  ) => void;
  onSaveSnapshot: () => void;
  onRestoreSnapshot: (snapshot: HistorySnapshot) => void;
  onRegisterLanguageJsonc: (rawJsonc: string) => string | null;
  onCommitLocal: (stagedPaths: string[], message: string) => void;
  onGitStageFile?: (path: string) => void;
  onGitUnstageFile?: (path: string) => void;
  onGitStageAll?: (paths: string[]) => void;
  onGitUnstageAll?: () => void;
  onGitCommit?: (message: string, amend: boolean) => void;
  onGitCreateBranch?: (name: string) => void;
  onGitCheckoutBranch?: (name: string) => void;
  onGitDeleteBranch?: (name: string) => void;
  onGitCreateTag?: (name: string, message?: string) => void;
  onGitStashPush?: (message: string) => void;
  onGitStashPop?: (stashId: string) => void;
  onGitStashDrop?: (stashId: string) => void;
  onGitMergeBranch?: (branchName: string) => void;
  onGitRebaseBranch?: (branchName: string) => void;
  onGitCherryPick?: (sha: string) => void;
  onGitSync?: (action: 'fetch' | 'pull' | 'push' | 'sync') => void;
  onGitInitRepo?: () => void;
  onGitCloneRepo?: (url: string) => void;
  onDiscardFileChanges: (fileId: string) => void;
  onOpenDiffViewer: (fileId: string) => void;
  onTogglePluginEnabled: (id: string) => void;
  onTogglePluginCap: (
    id: string,
    cap: 'readWorkspace' | 'writeBuffers' | 'registerCommands'
  ) => void;
  onRunPlugin: (plugin: WasmPluginItem) => void;
  onInstallPlugin?: (plugin: WasmPluginItem) => void;
  onUpdatePlugin?: (pluginId: string, nextVersion: string) => void;
  onUninstallPlugin?: (pluginId: string) => void;
  onUpdatePluginSetting?: (pluginId: string, key: string, value: string | boolean) => void;
  workspaceTrusted?: boolean;
  profiles?: WorkspaceProfile[];
  activeProfileId?: string;
  onSelectProfile?: (profileId: string) => void;
  onRestoreSyncBundle?: (payload: {
    settings: EditorSettings;
    themeTokens: MonochromeThemeTokens;
  }) => void;
  onSyncToLocalGit?: (summary: string) => void;
  onRunCliSimulation?: (cmdLine: string) => void;
  onNotify?: (msg: string) => void;
  onUpdateThemeTokens: (tokens: MonochromeThemeTokens) => void;
  onResetThemeTokens: () => void;
  onOpenThemeEditor: () => void;
  onUpdateSettingsJsonc: (raw: string) => void;
  onPatchSettings: (patch: Partial<EditorSettings>) => void;
}

export const OverlayDrawer: React.FC<OverlayDrawerProps> = ({
  view,
  docked = false,
  files,
  activeFile,
  openEditors = [],
  workspaceRoots = [],
  diagnostics,
  snapshots,
  languages,
  references,
  commits,
  gitRepo,
  plugins,
  themeTokens,
  settings,
  settingsRawJsonc,
  settingsError,
  onClose,
  onSelectFile,
  onOpenFilePreview,
  onCloseOpenEditor,
  onJumpToLine,
  onOpenTrustDialog,
  onOpenSearchEditor,
  onCreateFile,
  onRenameFile,
  onDeleteFile,
  onImportLocalFiles,
  onOpenLargeStressFile,
  onReplaceInFiles,
  onSaveSnapshot,
  onRestoreSnapshot,
  onRegisterLanguageJsonc,
  onCommitLocal,
  onGitStageFile,
  onGitUnstageFile,
  onGitStageAll,
  onGitUnstageAll,
  onGitCommit,
  onGitCreateBranch,
  onGitCheckoutBranch,
  onGitDeleteBranch,
  onGitCreateTag,
  onGitStashPush,
  onGitStashPop,
  onGitStashDrop,
  onGitMergeBranch,
  onGitRebaseBranch,
  onGitCherryPick,
  onGitSync,
  onGitInitRepo,
  onGitCloneRepo,
  onDiscardFileChanges,
  onOpenDiffViewer,
  onTogglePluginEnabled,
  onTogglePluginCap,
  onRunPlugin,
  onInstallPlugin,
  onUpdatePlugin,
  onUninstallPlugin,
  onUpdatePluginSetting,
  workspaceTrusted = true,
  profiles = [],
  activeProfileId = '',
  onSelectProfile,
  onRestoreSyncBundle,
  onSyncToLocalGit,
  onRunCliSimulation,
  onNotify,
  onUpdateThemeTokens,
  onResetThemeTokens,
  onOpenThemeEditor,
  onUpdateSettingsJsonc,
  onPatchSettings,
}) => {
  const [newPath, setNewPath] = useState('');
  const [creating, setCreating] = useState(false);
  const [openEditorsExpanded, setOpenEditorsExpanded] = useState(true);
  const [outlineExpanded, setOutlineExpanded] = useState(false);
  const [timelineExpanded, setTimelineExpanded] = useState(false);
  const [collapsedDirs, setCollapsedDirs] = useState<Set<string>>(() => new Set());
  const [renamingFileId, setRenamingFileId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [searchQuery, setSearchQuery] = useState<SearchQuery>({
    pattern: '',
    isRegex: false,
    caseSensitive: false,
    wholeWord: false,
    preserveCase: false,
  });
  const [replacePattern, setReplacePattern] = useState('');
  const [showReplacePreview, setShowReplacePreview] = useState(false);
  const [includeGlob, setIncludeGlob] = useState('');
  const [excludeGlob, setExcludeGlob] = useState('');
  const [selectedSnapshotId, setSelectedSnapshotId] = useState<string | null>(null);
  const [langTab, setLangTab] = useState<'servers' | 'configs' | 'custom'>('servers');
  const [selectedLangCfgId, setSelectedLangCfgId] = useState<string>('rust');
  const [lspStatuses, setLspStatuses] = useState<Record<string, LspServerStatus>>(() =>
    loadLspServerStatuses()
  );
  const [langJsonc, setLangJsonc] = useState(SAMPLE_CUSTOM_LANGUAGE_JSONC);
  const [langError, setLangError] = useState<string | null>(null);
  const [commitMessage, setCommitMessage] = useState('');
  const [amendCommit, setAmendCommit] = useState(false);
  const [showCommitHistory, setShowCommitHistory] = useState(false);
  const [gitSection, setGitSection] = useState<'changes' | 'branches' | 'tags' | 'stash' | 'history'>('changes');
  const [newBranchName, setNewBranchName] = useState('');
  const [newTagName, setNewTagName] = useState('');
  const [newTagMsg, setNewTagMsg] = useState('');
  const [stashMsg, setStashMsg] = useState('');
  const [cloneUrl, setCloneUrl] = useState('file:///local-origin/demo-crate.git');
  const [showRepoTools, setShowRepoTools] = useState(false);
  const [showIgnoredFiles, setShowIgnoredFiles] = useState(false);
  const [unstagedPaths, setUnstagedPaths] = useState<Set<string>>(() => new Set());
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const folderTree = useMemo(() => buildFolderTree(files), [files]);

  const workspaceMatches = useMemo<WorkspaceSearchMatch[]>(() => {
    if (view !== 'search' || !searchQuery.pattern.trim()) return [];
    const results: WorkspaceSearchMatch[] = [];
    for (const file of files) {
      if (file.largeFileMode && searchQuery.pattern.length < 2) continue;
      if (includeGlob.trim() && !matchGlobPattern(file.path, includeGlob)) continue;
      if (excludeGlob.trim() && matchGlobPattern(file.path, excludeGlob)) continue;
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
  }, [view, files, searchQuery, includeGlob, excludeGlob]);

  const replacePreviewItems = useMemo(() => {
    if (view !== 'search' || !showReplacePreview || !searchQuery.pattern.trim()) return [];
    return computeReplacePreviewItems(
      files,
      searchQuery,
      replacePattern,
      includeGlob,
      excludeGlob,
      120
    );
  }, [view, showReplacePreview, files, searchQuery, replacePattern, includeGlob, excludeGlob]);

  const groupedMatches = useMemo(() => {
    const groups = new Map<string, WorkspaceSearchMatch[]>();
    for (const m of workspaceMatches) {
      const list = groups.get(m.filePath) ?? [];
      list.push(m);
      groups.set(m.filePath, list);
    }
    return Array.from(groups.entries());
  }, [workspaceMatches]);

  const gitignoreRules = useMemo(() => parseGitignoreRules(files), [files]);

  const headCommitForBranch = useMemo(() => {
    if (gitRepo) {
      const targetSha = gitRepo.branches[gitRepo.currentBranch];
      const found = commits.find((c) => c.sha === targetSha);
      if (found) return found;
    }
    return commits[0];
  }, [commits, gitRepo]);

  const ignoredGitFiles = useMemo(
    () => files.filter((f) => isPathGitignored(f.path, gitignoreRules)),
    [files, gitignoreRules]
  );

  const changedGitFiles = useMemo(() => {
    const headFiles = headCommitForBranch?.files ?? {};
    return files
      .filter(
        (f) =>
          !f.largeFileMode &&
          !isPathGitignored(f.path, gitignoreRules) &&
          headFiles[f.path] !== f.content
      )
      .map((f) => ({
        file: f,
        status: headFiles[f.path] === undefined ? 'Untracked' : 'Modified',
      }));
  }, [files, headCommitForBranch, gitignoreRules]);

  if (!view) return null;

  const isRightDrawer =
    view === 'settings' ||
    view === 'history' ||
    view === 'problems' ||
    view === 'languages' ||
    view === 'references' ||
    view === 'plugins' ||
    view === 'theme';

  const ui = getUiStrings(settings.locale);

  const title =
    view === 'explorer'
      ? ui.drawers.explorerTitle
      : view === 'search'
        ? ui.drawers.searchTitle
        : view === 'git'
          ? ui.drawers.gitTitle
          : view === 'plugins'
            ? ui.drawers.pluginsTitle
            : view === 'theme'
              ? ui.drawers.themeTitle
              : view === 'history'
                ? ui.drawers.historyTitle
                : view === 'problems'
                  ? ui.drawers.problemsTitle
                  : view === 'languages'
                    ? ui.drawers.languagesTitle
                    : view === 'references'
                      ? `${ui.drawers.referencesTitle}${references.symbol ? ` · ${references.symbol}` : ''}`
                      : ui.drawers.settingsTitle;

  const selectedSnapshot =
    snapshots.find((s) => s.id === selectedSnapshotId) ?? snapshots[0] ?? null;

  const docSymbols = useMemo(
    () => (view === 'explorer' && outlineExpanded ? getDocumentSymbols(activeFile) : []),
    [view, outlineExpanded, activeFile]
  );

  const panelContent = (
    <aside
      onClick={(e) => e.stopPropagation()}
      aria-label={title}
      className={
        docked
          ? 'h-full w-[280px] shrink-0 bg-surface flex flex-col border-r border-hairline min-h-0'
          : `h-full w-full ${
              view === 'settings' || view === 'languages' || view === 'plugins' || view === 'theme'
                ? 'max-w-[490px]'
                : 'max-w-[390px]'
            } bg-surface flex flex-col ${
              isRightDrawer
                ? 'border-l border-hairline-strong animate-drawer-right'
                : 'border-r border-hairline-strong animate-drawer-left'
            }`
      }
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

            {/* OPEN EDITORS (VS Code Explorer Section) */}
            {openEditors.length > 0 && (
              <div className="border-b border-hairline">
                <button
                  type="button"
                  onClick={() => setOpenEditorsExpanded((v) => !v)}
                  className="w-full flex items-center justify-between px-3 py-1.5 text-[11px] font-medium text-ink-secondary hover:text-ink-primary bg-surface"
                >
                  <span className="flex items-center gap-1">
                    {openEditorsExpanded ? (
                      <ChevronDown className="w-3 h-3" strokeWidth={1.5} />
                    ) : (
                      <ChevronRight className="w-3 h-3" strokeWidth={1.5} />
                    )}
                    Open Editors
                  </span>
                  <span className="font-code text-[10px] text-ink-muted tabular-nums">
                    {openEditors.length}
                  </span>
                </button>
                {openEditorsExpanded && (
                  <div className="max-h-[120px] overflow-y-auto py-0.5">
                    {openEditors.map((oe) => {
                      const dirty = oe.file.content !== oe.file.savedContent;
                      const active = oe.file.id === activeFile.id;
                      return (
                        <div
                          key={`${oe.groupId}-${oe.file.id}`}
                          onClick={() => {
                            onSelectFile(oe.file.id);
                            if (!docked) onClose();
                          }}
                          className={`group flex items-center justify-between px-4 py-1 text-[11.5px] cursor-pointer ${
                            active
                              ? 'bg-subtle text-ink-primary font-medium'
                              : 'text-ink-secondary hover:bg-subtle/50 hover:text-ink-primary'
                          }`}
                        >
                          <span
                            className={`truncate font-code ${oe.preview ? 'italic' : ''}`}
                          >
                            {oe.pinned ? '▪ ' : ''}
                            {oe.file.name}
                            {dirty ? ' *' : ''}
                          </span>
                          {onCloseOpenEditor && !oe.pinned && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onCloseOpenEditor(oe.groupId, oe.file.id);
                              }}
                              aria-label={`Close ${oe.file.name}`}
                              className="opacity-0 group-hover:opacity-100 p-0.5 text-ink-muted hover:text-ink-primary"
                            >
                              <X className="w-3 h-3" strokeWidth={1.5} />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* MULTI-ROOT WORKSPACE HEADER */}
            {workspaceRoots.length > 0 && (
              <div className="flex items-center justify-between px-3 py-1.5 border-b border-hairline text-[11px] font-medium text-ink-primary bg-surface">
                <span className="truncate">
                  {workspaceRoots.map((r) => r.name).join(' · ')}
                </span>
                {onOpenTrustDialog && (
                  <button
                    type="button"
                    onClick={onOpenTrustDialog}
                    className="text-[10.5px] text-ink-muted hover:text-ink-primary shrink-0"
                    title="Manage Multi-Root Folders & Trust"
                  >
                    Roots ({workspaceRoots.length})
                  </button>
                )}
              </div>
            )}

            {/* Hierarchical Collapsible Folder Tree */}
            <div role="tree" className="flex-1 overflow-y-auto py-1">
              {(() => {
                const toggleDir = (dirPath: string) => {
                  setCollapsedDirs((prev) => {
                    const next = new Set(prev);
                    if (next.has(dirPath)) next.delete(dirPath);
                    else next.add(dirPath);
                    return next;
                  });
                };

                const renderNode = (node: FolderNode, depth: number): React.ReactNode => {
                  const sortedDirs = Array.from(node.folders.values()).sort((a, b) =>
                    a.name.localeCompare(b.name)
                  );
                  return (
                    <>
                      {sortedDirs.map((dir) => {
                        const isCollapsed = collapsedDirs.has(dir.fullPath);
                        return (
                          <div key={`dir-${dir.fullPath}`}>
                            <div
                              role="treeitem"
                              aria-expanded={!isCollapsed}
                              style={{ paddingLeft: `${12 + depth * 14}px` }}
                              onClick={() => toggleDir(dir.fullPath)}
                              className="flex items-center gap-1.5 pr-4 py-1.5 text-[12px] text-ink-secondary hover:bg-subtle/50 hover:text-ink-primary cursor-pointer select-none"
                            >
                              {isCollapsed ? (
                                <ChevronRight className="w-3 h-3 shrink-0 text-ink-muted" strokeWidth={1.5} />
                              ) : (
                                <ChevronDown className="w-3 h-3 shrink-0 text-ink-muted" strokeWidth={1.5} />
                              )}
                              {isCollapsed ? (
                                <Folder className="w-3.5 h-3.5 shrink-0 text-ink-muted" strokeWidth={1.4} />
                              ) : (
                                <FolderOpen className="w-3.5 h-3.5 shrink-0 text-ink-muted" strokeWidth={1.4} />
                              )}
                              <span className="truncate font-code text-[12px]">{dir.name}</span>
                            </div>
                            {!isCollapsed && renderNode(dir, depth + 1)}
                          </div>
                        );
                      })}

                      {node.files.map((file) => {
                        const isActive = file.id === activeFile.id;
                        const isDirty = file.content !== file.savedContent;
                        const isRenaming = renamingFileId === file.id;

                        if (isRenaming) {
                          return (
                            <form
                              key={file.id}
                              style={{ paddingLeft: `${26 + depth * 14}px` }}
                              onSubmit={(e) => {
                                e.preventDefault();
                                const clean = renameDraft.trim();
                                if (clean && clean !== file.path) {
                                  onRenameFile(file.id, clean);
                                }
                                setRenamingFileId(null);
                              }}
                              className="flex items-center gap-1.5 pr-3 py-1 bg-canvas border-y border-hairline"
                            >
                              <input
                                type="text"
                                autoFocus
                                value={renameDraft}
                                onChange={(e) => setRenameDraft(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Escape') setRenamingFileId(null);
                                }}
                                className="flex-1 bg-transparent font-code text-[11px] text-ink-primary focus:outline-none"
                              />
                              <button
                                type="submit"
                                className="px-1.5 py-0.5 border border-hairline text-[10px] text-ink-primary"
                              >
                                OK
                              </button>
                            </form>
                          );
                        }

                        return (
                          <div
                            key={file.id}
                            role="treeitem"
                            aria-selected={isActive}
                            style={{ paddingLeft: `${26 + depth * 14}px` }}
                            className={`group flex items-center justify-between pr-3 py-1.5 text-[12px] cursor-pointer transition-colors duration-75 ${
                              isActive
                                ? 'bg-subtle text-ink-primary font-medium'
                                : 'text-ink-secondary hover:bg-subtle/50 hover:text-ink-primary'
                            }`}
                            onClick={() => {
                              if (onOpenFilePreview) {
                                onOpenFilePreview(file.id);
                              } else {
                                onSelectFile(file.id);
                              }
                              if (!docked) onClose();
                            }}
                            onDoubleClick={() => {
                              onSelectFile(file.id);
                              if (!docked) onClose();
                            }}
                          >
                            <div className="flex items-center gap-1.5 min-w-0">
                              {(() => {
                                const iconTheme = settings.fileIconTheme ?? 'minimal-mono';
                                const badge = getFileIconBadge(file.name, iconTheme);
                                if (iconTheme === 'none') return null;
                                if (badge) {
                                  return (
                                    <span className="font-code text-[10px] text-ink-muted shrink-0">
                                      {badge}
                                    </span>
                                  );
                                }
                                return (
                                  <FileText
                                    className="w-3.5 h-3.5 shrink-0 text-ink-muted"
                                    strokeWidth={
                                      settings.productIconTheme === 'sharp-box'
                                        ? 1.2
                                        : settings.productIconTheme === 'codicon-mono'
                                          ? 1.8
                                          : 1.4
                                    }
                                  />
                                );
                              })()}
                              <span className="truncate font-code text-[12px]">{file.name}</span>
                              {isDirty && <span className="font-code text-ink-muted">*</span>}
                            </div>
                            <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                              <button
                                type="button"
                                aria-label={`Rename ${file.path}`}
                                title="Rename file"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setRenamingFileId(file.id);
                                  setRenameDraft(file.path);
                                }}
                                className="p-1 text-ink-muted hover:text-ink-primary"
                              >
                                <Pencil className="w-3 h-3" strokeWidth={1.5} />
                              </button>
                              {files.length > 1 && (
                                <button
                                  type="button"
                                  aria-label={`Delete ${file.path}`}
                                  title="Delete file"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onDeleteFile(file.id);
                                  }}
                                  className="p-1 text-ink-muted hover:text-diag-error"
                                >
                                  <Trash2 className="w-3 h-3" strokeWidth={1.5} />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </>
                  );
                };
                return renderNode(folderTree, 0);
              })()}
            </div>

            {/* EXPLORER OUTLINE ACCORDION */}
            <div className="border-t border-hairline">
              <button
                type="button"
                onClick={() => setOutlineExpanded((v) => !v)}
                className="w-full flex items-center justify-between px-3 py-1.5 text-[11px] font-medium text-ink-secondary hover:text-ink-primary bg-surface"
              >
                <span className="flex items-center gap-1">
                  {outlineExpanded ? (
                    <ChevronDown className="w-3 h-3" strokeWidth={1.5} />
                  ) : (
                    <ChevronRight className="w-3 h-3" strokeWidth={1.5} />
                  )}
                  Outline
                </span>
                <span className="font-code text-[10px] text-ink-muted">{activeFile.name}</span>
              </button>
              {outlineExpanded && (
                <div className="max-h-[140px] overflow-y-auto px-2 py-1 space-y-0.5 bg-canvas">
                  {docSymbols.length === 0 ? (
                    <div className="px-2 py-1 text-[11px] text-ink-muted">No symbols found</div>
                  ) : (
                    docSymbols.map((sym, idx) => (
                      <button
                        key={`${sym.name}-${sym.line}-${idx}`}
                        type="button"
                        onClick={() => onJumpToLine?.(sym.line)}
                        className="w-full flex items-center justify-between px-2 py-1 text-left text-[11px] hover:bg-subtle"
                      >
                        <span className="font-code text-ink-primary truncate">{sym.name}</span>
                        <span className="font-code text-[10px] text-ink-muted tabular-nums shrink-0">
                          {sym.kind} :{sym.line + 1}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>

            {/* EXPLORER TIMELINE ACCORDION */}
            <div className="border-t border-hairline">
              <button
                type="button"
                onClick={() => setTimelineExpanded((v) => !v)}
                className="w-full flex items-center justify-between px-3 py-1.5 text-[11px] font-medium text-ink-secondary hover:text-ink-primary bg-surface"
              >
                <span className="flex items-center gap-1">
                  {timelineExpanded ? (
                    <ChevronDown className="w-3 h-3" strokeWidth={1.5} />
                  ) : (
                    <ChevronRight className="w-3 h-3" strokeWidth={1.5} />
                  )}
                  Timeline
                </span>
                <span className="font-code text-[10px] text-ink-muted tabular-nums">
                  {snapshots.length + commits.length}
                </span>
              </button>
              {timelineExpanded && (
                <div className="max-h-[140px] overflow-y-auto px-2 py-1 space-y-1 bg-canvas">
                  {snapshots.slice(0, 4).map((snap) => (
                    <button
                      key={snap.id}
                      type="button"
                      onClick={() => onRestoreSnapshot(snap)}
                      className="w-full flex items-center justify-between px-2 py-1 text-left text-[11px] hover:bg-subtle"
                    >
                      <span className="text-ink-primary truncate">{snap.label}</span>
                      <span className="font-code text-[10px] text-ink-muted tabular-nums shrink-0">
                        {new Date(snap.timestamp).toLocaleTimeString()}
                      </span>
                    </button>
                  ))}
                  {commits.slice(0, 4).map((c) => (
                    <button
                      key={c.sha}
                      type="button"
                      onClick={() => onOpenDiffViewer(activeFile.id)}
                      className="w-full flex items-center justify-between px-2 py-1 text-left text-[11px] hover:bg-subtle"
                    >
                      <span className="text-ink-secondary truncate">{c.message}</span>
                      <span className="font-code text-[10px] text-ink-muted shrink-0">
                        {c.sha}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="p-3 border-t border-hairline space-y-2">
              <button
                type="button"
                onClick={() => {
                  onOpenLargeStressFile();
                  if (!docked) onClose();
                }}
                className="w-full flex items-center justify-center gap-2 py-1.5 px-3 border border-hairline-strong text-[11.5px] text-ink-primary hover:bg-subtle transition-colors duration-100"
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

        {/* MULTI-FILE WORKSPACE SEARCH & REPLACE */}
        {view === 'search' && (
          <div className="flex flex-col flex-1 min-h-0">
            <div className="p-4 border-b border-hairline space-y-2">
              <input
                type="text"
                autoFocus
                value={searchQuery.pattern}
                onChange={(e) => setSearchQuery((q) => ({ ...q, pattern: e.target.value }))}
                placeholder="Search across all local files..."
                className="w-full px-3 py-1.5 border border-hairline bg-canvas font-code text-[12px] text-ink-primary placeholder:text-ink-muted focus:border-ink-primary focus:outline-none"
              />
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={replacePattern}
                  onChange={(e) => setReplacePattern(e.target.value)}
                  placeholder="Replace in files ($1 regex supported)..."
                  className="flex-1 px-3 py-1.5 border border-hairline bg-canvas font-code text-[12px] text-ink-primary placeholder:text-ink-muted focus:border-ink-primary focus:outline-none"
                />
                <button
                  type="button"
                  disabled={workspaceMatches.length === 0}
                  onClick={() =>
                    onReplaceInFiles(searchQuery, replacePattern, includeGlob, excludeGlob)
                  }
                  className="px-2.5 py-1.5 border border-hairline-strong text-[11px] font-medium text-ink-primary hover:bg-subtle disabled:opacity-40 whitespace-nowrap"
                >
                  Replace All
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  type="text"
                  value={includeGlob}
                  onChange={(e) => setIncludeGlob(e.target.value)}
                  placeholder="Include (e.g. *.rs)"
                  className="px-2.5 py-1 border border-hairline bg-canvas font-code text-[11px] text-ink-primary placeholder:text-ink-muted focus:border-ink-primary focus:outline-none"
                />
                <input
                  type="text"
                  value={excludeGlob}
                  onChange={(e) => setExcludeGlob(e.target.value)}
                  placeholder="Exclude (e.g. *.md)"
                  className="px-2.5 py-1 border border-hairline bg-canvas font-code text-[11px] text-ink-primary placeholder:text-ink-muted focus:border-ink-primary focus:outline-none"
                />
              </div>
              <div className="flex items-center justify-between text-[11px] pt-0.5 gap-1">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    title="Use Regular Expression"
                    onClick={() => setSearchQuery((q) => ({ ...q, isRegex: !q.isRegex }))}
                    className={`px-1.5 py-0.5 border font-code ${
                      searchQuery.isRegex
                        ? 'border-ink-primary text-ink-primary bg-subtle'
                        : 'border-hairline text-ink-muted hover:text-ink-primary'
                    }`}
                  >
                    .*
                  </button>
                  <button
                    type="button"
                    title="Match Case"
                    onClick={() =>
                      setSearchQuery((q) => ({ ...q, caseSensitive: !q.caseSensitive }))
                    }
                    className={`px-1.5 py-0.5 border font-code ${
                      searchQuery.caseSensitive
                        ? 'border-ink-primary text-ink-primary bg-subtle'
                        : 'border-hairline text-ink-muted hover:text-ink-primary'
                    }`}
                  >
                    Aa
                  </button>
                  <button
                    type="button"
                    title="Match Whole Word"
                    onClick={() => setSearchQuery((q) => ({ ...q, wholeWord: !q.wholeWord }))}
                    className={`px-1.5 py-0.5 border font-code ${
                      searchQuery.wholeWord
                        ? 'border-ink-primary text-ink-primary bg-subtle'
                        : 'border-hairline text-ink-muted hover:text-ink-primary'
                    }`}
                  >
                    \b
                  </button>
                  <button
                    type="button"
                    title="Preserve Case on Replace"
                    onClick={() =>
                      setSearchQuery((q) => ({ ...q, preserveCase: !q.preserveCase }))
                    }
                    className={`px-1.5 py-0.5 border font-code ${
                      searchQuery.preserveCase
                        ? 'border-ink-primary text-ink-primary bg-subtle'
                        : 'border-hairline text-ink-muted hover:text-ink-primary'
                    }`}
                  >
                    AB
                  </button>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setShowReplacePreview((v) => !v)}
                    title="Preview Replace in Files (Proposal A Diff)"
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 border text-[10.5px] ${
                      showReplacePreview
                        ? 'border-ink-primary text-ink-primary bg-subtle'
                        : 'border-hairline text-ink-muted hover:text-ink-primary'
                    }`}
                  >
                    <Eye className="w-3 h-3" strokeWidth={1.5} />
                    Preview
                  </button>
                  {onOpenSearchEditor && (
                    <button
                      type="button"
                      onClick={() => onOpenSearchEditor(searchQuery.pattern)}
                      title="Open in Full-Tab Search Editor"
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 border border-hairline text-[10.5px] text-ink-muted hover:text-ink-primary hover:border-hairline-strong"
                    >
                      <ExternalLink className="w-3 h-3" strokeWidth={1.5} />
                    </button>
                  )}
                </div>
              </div>
              <div className="text-[10.5px] font-code tabular-nums text-ink-muted">
                {workspaceMatches.length} matches in {groupedMatches.length} file(s)
              </div>
            </div>

            <div className="flex-1 overflow-y-auto">
              {!searchQuery.pattern.trim() ? (
                <p className="p-4 text-[12px] text-ink-muted leading-relaxed">
                  {en.drawers.emptySearch}
                </p>
              ) : showReplacePreview ? (
                replacePreviewItems.length === 0 ? (
                  <p className="p-4 text-[12px] text-ink-muted">
                    No lines would change with current replacement.
                  </p>
                ) : (
                  <div className="divide-y divide-hairline">
                    <div className="px-4 py-1.5 bg-canvas text-[10.5px] text-ink-muted">
                      Replace Preview ({replacePreviewItems.length} hunk(s)) — Proposal A monochrome diff
                    </div>
                    {replacePreviewItems.map((item, idx) => (
                      <div
                        key={`${item.fileId}-${item.line}-${idx}`}
                        onClick={() => onSelectFile(item.fileId, item.line)}
                        className="cursor-pointer hover:bg-subtle/40 text-[11px] font-code"
                      >
                        <div className="px-3 py-1 text-[10px] text-ink-muted flex justify-between bg-surface">
                          <span className="truncate">{item.filePath}</span>
                          <span className="tabular-nums shrink-0 ml-2">Ln {item.line + 1}</span>
                        </div>
                        <div className="px-3 py-0.5 diff-hatch-removed text-ink-secondary line-through truncate">
                          - {item.originalLine.trim()}
                        </div>
                        <div className="px-3 py-0.5 diff-tint-added border-l-2 border-l-ink-primary text-ink-primary truncate">
                          + {item.replacedLine.trim()}
                        </div>
                      </div>
                    ))}
                  </div>
                )
              ) : groupedMatches.length === 0 ? (
                <p className="p-4 text-[12px] text-ink-muted">No matches in local workspace.</p>
              ) : (
                <div>
                  {groupedMatches.map(([filePath, list]) => (
                    <div key={filePath} className="border-b border-hairline">
                      <div className="flex items-center justify-between px-4 py-1.5 bg-canvas text-[11px] font-code text-ink-secondary">
                        <span className="truncate">{filePath}</span>
                        <span className="tabular-nums text-ink-muted ml-2 shrink-0">
                          {list.length}
                        </span>
                      </div>
                      <ul>
                        {list.map((m, idx) => (
                          <li
                            key={`${m.fileId}-${m.line}-${m.col}-${idx}`}
                            onClick={() => {
                              onSelectFile(m.fileId, m.line);
                              onClose();
                            }}
                            className="flex items-baseline gap-3 px-4 py-1.5 cursor-pointer hover:bg-subtle transition-colors duration-75"
                          >
                            <span className="font-code text-[10px] text-ink-muted tabular-nums w-7 text-right shrink-0">
                              {m.line + 1}
                            </span>
                            <span className="font-code text-[12px] text-ink-primary truncate">
                              {m.lineText}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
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

        {/* LANGUAGES, TREE-SITTER/TEXTMATE GRAMMARS & FULL LSP MANAGER */}
        {view === 'languages' && (
          <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
            {/* Segmented Sub-tabs */}
            <div className="grid grid-cols-3 border-b border-hairline bg-surface text-[11px] shrink-0">
              {(
                [
                  ['servers', 'LSP Servers (10)'],
                  ['configs', 'Lang Configs'],
                  ['custom', 'Register Custom'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setLangTab(id)}
                  className={`py-2 text-center border-b-2 transition-colors ${
                    langTab === id
                      ? 'border-b-ink-primary text-ink-primary font-medium bg-canvas'
                      : 'border-b-transparent text-ink-muted hover:text-ink-primary'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {langTab === 'servers' && (
              <div className="flex-1 overflow-y-auto">
                <div className="px-3 py-2 border-b border-hairline bg-canvas text-[10.5px] text-ink-muted space-y-1">
                  <div className="text-ink-primary font-medium">
                    Full LSP 3.17 Spec (12/12 Capabilities) · Tree-sitter + TextMate Fallback
                  </div>
                  <div className="font-code text-[9.5px] leading-relaxed">
                    Completion · Hover · SigHelp · Diagnostics · Formatting · Rename · CodeActions · SemanticTokens · InlayHints · Folding · DocumentLinks · WorkspaceEdit
                  </div>
                </div>
                <div className="divide-y divide-hairline">
                  {BUNDLED_LSP_SERVERS.map((srv) => {
                    const status: LspServerStatus = lspStatuses[srv.languageId] ?? 'available';
                    const updateStatus = (next: LspServerStatus) => {
                      setLspStatuses((prev) => {
                        const updated = { ...prev, [srv.languageId]: next };
                        persistLspServerStatuses(updated);
                        return updated;
                      });
                    };
                    return (
                      <div key={srv.languageId} className="px-3 py-2.5 space-y-1.5 text-[11.5px]">
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <span className="font-medium text-ink-primary">{srv.displayName}</span>
                            <span className="font-code text-[10px] text-ink-muted ml-1.5">
                              {srv.extensions.map((e) => `.${e}`).join(', ')}
                            </span>
                          </div>
                          <span
                            className={`px-1.5 py-0.5 font-code text-[9.5px] uppercase shrink-0 ${
                              status === 'running'
                                ? 'bg-ink-primary text-canvas font-medium'
                                : status === 'installed'
                                  ? 'border border-hairline-strong text-ink-primary'
                                  : 'border border-hairline text-ink-muted'
                            }`}
                          >
                            {status}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 font-code text-[10.5px] text-ink-secondary">
                          <span className="truncate">{srv.serverName}</span>
                          <span className="text-[9.5px] text-ink-muted shrink-0">
                            {srv.grammarEngine}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 pt-0.5">
                          <span
                            title={srv.installCommand}
                            className="font-code text-[9.5px] text-ink-muted truncate"
                          >
                            $ {srv.installCommand}
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            {status === 'available' ? (
                              <button
                                type="button"
                                onClick={() => updateStatus('running')}
                                className="px-2 py-0.5 border border-ink-primary bg-ink-primary text-canvas text-[10px] font-medium hover:opacity-90"
                              >
                                Auto-Install
                              </button>
                            ) : status === 'installed' ? (
                              <button
                                type="button"
                                onClick={() => updateStatus('running')}
                                className="px-2 py-0.5 border border-hairline-strong text-ink-primary text-[10px] hover:bg-subtle"
                              >
                                Start LSP
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => updateStatus('installed')}
                                className="px-2 py-0.5 border border-hairline text-ink-muted text-[10px] hover:text-ink-primary hover:bg-subtle"
                              >
                                Stop
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {langTab === 'configs' && (
              <div className="flex-1 flex flex-col min-h-0 p-3 space-y-2 overflow-y-auto">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-ink-primary">
                    language-configuration.json
                  </span>
                  <select
                    aria-label="Inspect language configuration"
                    value={selectedLangCfgId}
                    onChange={(e) => setSelectedLangCfgId(e.target.value)}
                    className="bg-canvas border border-hairline px-2 py-0.5 font-code text-[11px] text-ink-primary focus:border-ink-primary focus:outline-none"
                  >
                    {BUNDLED_LSP_SERVERS.map((s) => (
                      <option key={s.languageId} value={s.languageId}>
                        {s.displayName} ({s.languageId})
                      </option>
                    ))}
                  </select>
                </div>
                <pre className="p-3 border border-hairline bg-canvas font-code text-[10.5px] text-ink-secondary overflow-x-auto leading-relaxed">
                  {getLanguageConfigurationJson(selectedLangCfgId)}
                </pre>
                <div className="pt-2 border-t border-hairline">
                  <div className="text-[11px] text-ink-muted font-medium mb-1.5">
                    Registered Workspace Languages ({languages.length})
                  </div>
                  <div className="divide-y divide-hairline border border-hairline">
                    {languages.map((lang) => (
                      <div
                        key={lang.id}
                        className="px-3 py-1.5 text-[11px] flex items-center justify-between"
                      >
                        <span className="text-ink-primary font-medium">
                          {lang.displayName}
                          {lang.isCustom ? ' · Custom' : ''}
                        </span>
                        <span className="font-code text-[10px] text-ink-muted">
                          {lang.extensions.map((e) => `.${e}`).join(', ') || 'heuristic'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {langTab === 'custom' && (
              <div className="flex flex-col flex-1 p-3 space-y-2.5 overflow-y-auto">
                <div className="flex items-center justify-between">
                  <span className="text-[11.5px] font-medium text-ink-primary">
                    Register Tree-sitter / TextMate Grammar (JSONC)
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const err = onRegisterLanguageJsonc(langJsonc);
                      setLangError(err);
                    }}
                    className="px-2.5 py-1 border border-hairline-strong text-[11px] font-medium text-ink-primary hover:bg-subtle"
                  >
                    Register Locally
                  </button>
                </div>

                {langError && (
                  <div className="flex items-center gap-1.5 text-[11px] text-ink-primary border border-ink-primary px-2.5 py-1.5">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" strokeWidth={1.6} />
                    <span>Error: {langError}</span>
                  </div>
                )}

                <textarea
                  aria-label="Custom language JSONC definition"
                  value={langJsonc}
                  onChange={(e) => setLangJsonc(e.target.value)}
                  spellCheck={false}
                  className="flex-1 min-h-[220px] p-3 border border-hairline bg-canvas font-code text-[11px] leading-relaxed text-ink-primary focus:border-ink-primary focus:outline-none resize-none"
                />
              </div>
            )}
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

        {/* LOCAL GIT SOURCE CONTROL (Full Local Git CLI + gitoxide) */}
        {view === 'git' && (() => {
          const activeBranch = gitRepo?.currentBranch ?? 'main';
          const branchNames = gitRepo ? Object.keys(gitRepo.branches) : ['main'];
          const stagedSet = new Set(
            gitRepo
              ? gitRepo.stagedPaths
              : changedGitFiles
                  .map((c) => c.file.path)
                  .filter((p) => !unstagedPaths.has(p))
          );
          const stagedList = changedGitFiles.filter((c) => stagedSet.has(c.file.path));
          const unstagedList = changedGitFiles.filter((c) => !stagedSet.has(c.file.path));
          const historyMsgs = gitRepo?.commitMessageHistory ?? [];
          const headSha = gitRepo?.branches[activeBranch] ?? commits[0]?.sha ?? 'HEAD';

          return (
            <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
              {/* Repo Header: Branch Switcher + Local CLI Sync/Pull/Push/Fetch + Init/Clone */}
              <div className="px-3 py-2 border-b border-hairline space-y-2 bg-canvas shrink-0">
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1.5 min-w-0 flex-1">
                    <GitBranch className="w-3.5 h-3.5 text-ink-muted shrink-0" strokeWidth={1.5} />
                    <select
                      aria-label="Active Git branch"
                      value={activeBranch}
                      onChange={(e) => onGitCheckoutBranch?.(e.target.value)}
                      className="font-code text-[11px] text-ink-primary bg-surface border border-hairline px-1.5 py-0.5 truncate focus:border-ink-primary focus:outline-none max-w-[125px]"
                    >
                      {branchNames.map((b) => (
                        <option key={b} value={b}>
                          {b}
                        </option>
                      ))}
                    </select>
                    <span className="font-code text-[10px] text-ink-muted shrink-0">
                      {headSha.slice(0, 7)}
                    </span>
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onGitSync?.('fetch')}
                      title="Git Fetch (Local CLI Remote)"
                      className="p-1 text-ink-muted hover:text-ink-primary hover:bg-subtle"
                    >
                      <ArrowDownToLine className="w-3.5 h-3.5" strokeWidth={1.5} />
                    </button>
                    <button
                      type="button"
                      onClick={() => onGitSync?.('push')}
                      title="Git Push (Local CLI Remote)"
                      className="p-1 text-ink-muted hover:text-ink-primary hover:bg-subtle"
                    >
                      <ArrowUpFromLine className="w-3.5 h-3.5" strokeWidth={1.5} />
                    </button>
                    <button
                      type="button"
                      onClick={() => onGitSync?.('sync')}
                      title="Git Sync (Pull & Push Local CLI Remote)"
                      className="p-1 text-ink-muted hover:text-ink-primary hover:bg-subtle"
                    >
                      <RefreshCw className="w-3.5 h-3.5" strokeWidth={1.5} />
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowRepoTools((v) => !v)}
                      title="Init / Clone Local Repository"
                      className={`p-1 hover:text-ink-primary ${
                        showRepoTools ? 'bg-subtle text-ink-primary' : 'text-ink-muted'
                      }`}
                    >
                      <FolderGit2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between text-[10.5px] text-ink-muted">
                  <label className="inline-flex items-center gap-1.5 text-ink-secondary cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.showGitBlame}
                      onChange={(e) => onPatchSettings({ showGitBlame: e.target.checked })}
                      className="accent-current"
                    />
                    Inline &amp; Status Blame
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowIgnoredFiles((v) => !v)}
                    className="font-code text-[10px] hover:text-ink-primary"
                    title=".gitignore awareness active"
                  >
                    .gitignore ({ignoredGitFiles.length})
                  </button>
                </div>

                {showRepoTools && (
                  <div className="pt-2 border-t border-hairline space-y-1.5">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-[10px] font-code text-ink-muted truncate">
                        {gitRepo?.initialized ? 'Repo initialized locally' : 'Not initialized'}
                      </span>
                      <button
                        type="button"
                        onClick={() => onGitInitRepo?.()}
                        className="px-2 py-0.5 border border-hairline text-[10.5px] text-ink-primary hover:bg-subtle shrink-0"
                      >
                        git init
                      </button>
                    </div>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!cloneUrl.trim()) return;
                        onGitCloneRepo?.(cloneUrl.trim());
                        setShowRepoTools(false);
                      }}
                      className="flex items-center gap-1"
                    >
                      <input
                        type="text"
                        value={cloneUrl}
                        onChange={(e) => setCloneUrl(e.target.value)}
                        placeholder="Local path or git URL..."
                        className="flex-1 min-w-0 px-2 py-1 border border-hairline bg-surface font-code text-[10.5px] text-ink-primary focus:border-ink-primary focus:outline-none"
                      />
                      <button
                        type="submit"
                        className="px-2 py-1 border border-hairline-strong text-[10.5px] text-ink-primary hover:bg-subtle shrink-0"
                      >
                        Clone
                      </button>
                    </form>
                  </div>
                )}
              </div>

              {/* Sub-navigation Tabs: Changes | Branches | Tags | Stash | Log */}
              <div className="grid grid-cols-5 border-b border-hairline bg-surface text-[10.5px] shrink-0">
                {(
                  [
                    ['changes', `Diff (${changedGitFiles.length})`],
                    ['branches', `Br (${branchNames.length})`],
                    ['tags', `Tag (${gitRepo?.tags.length ?? 0})`],
                    ['stash', `St (${gitRepo?.stashes.length ?? 0})`],
                    ['history', `Log (${commits.length})`],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setGitSection(id)}
                    className={`py-1.5 text-center border-b-2 transition-colors truncate px-1 ${
                      gitSection === id
                        ? 'border-b-ink-primary text-ink-primary font-medium bg-canvas'
                        : 'border-b-transparent text-ink-muted hover:text-ink-primary'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {/* SECTION: CHANGES (Commit box + Staged + Unstaged) */}
              {gitSection === 'changes' && (
                <div className="flex flex-col flex-1 min-h-0 overflow-y-auto">
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (onGitCommit) {
                        onGitCommit(commitMessage, amendCommit);
                      } else {
                        const staged = stagedList.map((c) => c.file.path);
                        if (staged.length === 0) return;
                        onCommitLocal(staged, commitMessage);
                      }
                      setCommitMessage('');
                      setAmendCommit(false);
                    }}
                    className="p-3 border-b border-hairline space-y-2"
                  >
                    <div className="relative">
                      <textarea
                        rows={2}
                        value={commitMessage}
                        onChange={(e) => setCommitMessage(e.target.value)}
                        placeholder={
                          amendCommit
                            ? 'Amend HEAD commit message...'
                            : 'Commit message (Ctrl+Enter)...'
                        }
                        className="w-full px-2.5 py-1.5 border border-hairline bg-canvas text-[11.5px] text-ink-primary placeholder:text-ink-muted focus:border-ink-primary focus:outline-none resize-none"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[10.5px]">
                      <div className="flex items-center gap-2">
                        <label className="inline-flex items-center gap-1 text-ink-secondary cursor-pointer">
                          <input
                            type="checkbox"
                            checked={amendCommit}
                            onChange={(e) => setAmendCommit(e.target.checked)}
                            className="accent-current"
                          />
                          Amend
                        </label>
                        {historyMsgs.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setShowCommitHistory((v) => !v)}
                            className="text-ink-muted hover:text-ink-primary underline underline-offset-2"
                          >
                            History ({historyMsgs.length})
                          </button>
                        )}
                      </div>
                      <button
                        type="submit"
                        disabled={stagedList.length === 0 && !amendCommit}
                        className="px-2.5 py-1 border border-hairline-strong text-[11px] font-medium text-ink-primary hover:bg-subtle disabled:opacity-40"
                      >
                        {amendCommit ? 'Amend HEAD' : `Commit (${stagedList.length})`}
                      </button>
                    </div>

                    {showCommitHistory && historyMsgs.length > 0 && (
                      <div className="border border-hairline bg-canvas max-h-[110px] overflow-y-auto divide-y divide-hairline/60">
                        {historyMsgs.map((msg, idx) => (
                          <button
                            key={`${idx}-${msg}`}
                            type="button"
                            onClick={() => {
                              setCommitMessage(msg);
                              setShowCommitHistory(false);
                            }}
                            className="w-full text-left px-2.5 py-1 text-[11px] text-ink-secondary hover:bg-subtle hover:text-ink-primary truncate"
                          >
                            {msg}
                          </button>
                        ))}
                      </div>
                    )}
                  </form>

                  {/* Staged Changes */}
                  <div className="border-b border-hairline">
                    <div className="flex items-center justify-between px-3 py-1.5 text-[10.5px] text-ink-muted font-medium bg-canvas border-b border-hairline/60">
                      <span>Staged Changes ({stagedList.length})</span>
                      {stagedList.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            if (onGitUnstageAll) onGitUnstageAll();
                            else setUnstagedPaths(new Set(changedGitFiles.map((c) => c.file.path)));
                          }}
                          className="hover:text-ink-primary font-normal"
                        >
                          Unstage All
                        </button>
                      )}
                    </div>
                    {stagedList.length === 0 ? (
                      <p className="px-3 py-2 text-[11px] text-ink-muted">No staged files.</p>
                    ) : (
                      <ul>
                        {stagedList.map(({ file, status }) => (
                          <li
                            key={`staged-${file.id}`}
                            className="flex items-center justify-between px-3 py-1.5 border-b border-hairline/40 text-[11.5px] gap-1"
                          >
                            <button
                              type="button"
                              onClick={() => onSelectFile(file.id)}
                              className="flex items-center gap-1.5 min-w-0 flex-1 text-left"
                            >
                              <span className="font-code text-[10px] px-1 border border-hairline-strong text-ink-primary shrink-0">
                                {status === 'Untracked' ? 'A' : 'M'}
                              </span>
                              <span className="font-code text-[11px] text-ink-primary truncate">
                                {file.path}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (onGitUnstageFile) onGitUnstageFile(file.path);
                                else setUnstagedPaths((prev) => new Set(prev).add(file.path));
                              }}
                              title="Unstage file"
                              className="px-1.5 py-0.5 border border-hairline text-[10px] text-ink-muted hover:text-ink-primary"
                            >
                              −
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onOpenDiffViewer(file.id);
                                onClose();
                              }}
                              title="Open monochrome diff"
                              className="p-1 text-ink-muted hover:text-ink-primary"
                            >
                              <FileDiff className="w-3.5 h-3.5" strokeWidth={1.5} />
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  {/* Unstaged Changes */}
                  <div className="border-b border-hairline">
                    <div className="flex items-center justify-between px-3 py-1.5 text-[10.5px] text-ink-muted font-medium bg-canvas border-b border-hairline/60">
                      <span>Changes ({unstagedList.length})</span>
                      {unstagedList.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            if (onGitStageAll) onGitStageAll(unstagedList.map((u) => u.file.path));
                            else setUnstagedPaths(new Set());
                          }}
                          className="hover:text-ink-primary font-normal"
                        >
                          Stage All
                        </button>
                      )}
                    </div>
                    {unstagedList.length === 0 ? (
                      <p className="px-3 py-2.5 text-[11px] text-ink-muted">
                        {changedGitFiles.length === 0
                          ? 'Working tree clean.'
                          : 'All modified files are staged.'}
                      </p>
                    ) : (
                      <ul>
                        {unstagedList.map(({ file, status }) => (
                          <li
                            key={`unstaged-${file.id}`}
                            className="flex items-center justify-between px-3 py-1.5 border-b border-hairline/40 text-[11.5px] gap-1"
                          >
                            <button
                              type="button"
                              onClick={() => onSelectFile(file.id)}
                              className="flex items-center gap-1.5 min-w-0 flex-1 text-left"
                            >
                              <span className="font-code text-[10px] text-ink-muted shrink-0">
                                {status === 'Untracked' ? 'U' : 'M'}
                              </span>
                              <span className="font-code text-[11px] text-ink-primary truncate">
                                {file.path}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (onGitStageFile) onGitStageFile(file.path);
                                else {
                                  setUnstagedPaths((prev) => {
                                    const next = new Set(prev);
                                    next.delete(file.path);
                                    return next;
                                  });
                                }
                              }}
                              title="Stage file"
                              className="px-1.5 py-0.5 border border-hairline text-[10px] text-ink-muted hover:text-ink-primary"
                            >
                              +
                            </button>
                            {status === 'Modified' && (
                              <button
                                type="button"
                                onClick={() => onDiscardFileChanges(file.id)}
                                title="Discard changes and revert to HEAD"
                                className="p-1 text-ink-muted hover:text-ink-primary"
                              >
                                <Undo2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                onOpenDiffViewer(file.id);
                                onClose();
                              }}
                              title="Open monochrome diff"
                              className="p-1 text-ink-muted hover:text-ink-primary"
                            >
                              <FileDiff className="w-3.5 h-3.5" strokeWidth={1.5} />
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  {showIgnoredFiles && (
                    <div className="p-3 bg-canvas/50 text-[11px]">
                      <div className="font-medium text-ink-muted mb-1">
                        .gitignore Rules ({gitignoreRules.length})
                      </div>
                      <div className="font-code text-[10px] text-ink-muted mb-2">
                        {gitignoreRules.join(', ')}
                      </div>
                      {ignoredGitFiles.length === 0 ? (
                        <div className="text-ink-muted">No workspace files currently ignored.</div>
                      ) : (
                        <ul className="space-y-0.5 font-code text-[10.5px] text-ink-muted">
                          {ignoredGitFiles.map((f) => (
                            <li key={f.id}>{f.path} (ignored)</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* SECTION: BRANCHES (Create, Checkout, Merge, Rebase, Delete) */}
              {gitSection === 'branches' && (
                <div className="flex flex-col flex-1 min-h-0 overflow-y-auto">
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const clean = newBranchName.trim().replace(/\s+/g, '-');
                      if (!clean) return;
                      onGitCreateBranch?.(clean);
                      setNewBranchName('');
                    }}
                    className="p-3 border-b border-hairline flex items-center gap-1.5"
                  >
                    <input
                      type="text"
                      value={newBranchName}
                      onChange={(e) => setNewBranchName(e.target.value)}
                      placeholder="New branch (e.g. feat/pty)..."
                      className="flex-1 min-w-0 px-2.5 py-1 border border-hairline bg-canvas font-code text-[11px] text-ink-primary focus:border-ink-primary focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="px-2.5 py-1 border border-hairline-strong text-[11px] text-ink-primary hover:bg-subtle shrink-0"
                    >
                      Create
                    </button>
                  </form>
                  <ul className="divide-y divide-hairline/60">
                    {branchNames.map((b) => {
                      const isCur = b === activeBranch;
                      const sha = gitRepo?.branches[b] ?? 'HEAD';
                      return (
                        <li key={b} className="px-3 py-2 space-y-1.5">
                          <div className="flex items-center justify-between text-[11.5px]">
                            <span className="font-code text-ink-primary font-medium truncate">
                              {isCur ? '● ' : '○ '}
                              {b}
                            </span>
                            <span className="font-code text-[10px] text-ink-muted">
                              {sha.slice(0, 7)}
                            </span>
                          </div>
                          {!isCur && (
                            <div className="flex items-center gap-1.5 flex-wrap text-[10.5px]">
                              <button
                                type="button"
                                onClick={() => onGitCheckoutBranch?.(b)}
                                className="px-2 py-0.5 border border-hairline text-ink-secondary hover:text-ink-primary hover:bg-subtle"
                              >
                                Checkout
                              </button>
                              <button
                                type="button"
                                onClick={() => onGitMergeBranch?.(b)}
                                className="inline-flex items-center gap-1 px-2 py-0.5 border border-hairline text-ink-secondary hover:text-ink-primary hover:bg-subtle"
                              >
                                <GitMerge className="w-3 h-3" strokeWidth={1.5} />
                                Merge
                              </button>
                              <button
                                type="button"
                                onClick={() => onGitRebaseBranch?.(b)}
                                className="px-2 py-0.5 border border-hairline text-ink-secondary hover:text-ink-primary hover:bg-subtle"
                              >
                                Rebase
                              </button>
                              <button
                                type="button"
                                onClick={() => onGitDeleteBranch?.(b)}
                                className="px-1.5 py-0.5 border border-hairline text-ink-muted hover:text-ink-primary"
                                title="Delete branch"
                              >
                                <Trash2 className="w-3 h-3" strokeWidth={1.5} />
                              </button>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              {/* SECTION: TAGS */}
              {gitSection === 'tags' && (
                <div className="flex flex-col flex-1 min-h-0 overflow-y-auto">
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const clean = newTagName.trim();
                      if (!clean) return;
                      onGitCreateTag?.(clean, newTagMsg.trim() || undefined);
                      setNewTagName('');
                      setNewTagMsg('');
                    }}
                    className="p-3 border-b border-hairline space-y-1.5"
                  >
                    <input
                      type="text"
                      value={newTagName}
                      onChange={(e) => setNewTagName(e.target.value)}
                      placeholder="Tag name (e.g. v0.2.0)..."
                      className="w-full px-2.5 py-1 border border-hairline bg-canvas font-code text-[11px] text-ink-primary focus:border-ink-primary focus:outline-none"
                    />
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={newTagMsg}
                        onChange={(e) => setNewTagMsg(e.target.value)}
                        placeholder="Annotation message (optional)..."
                        className="flex-1 min-w-0 px-2.5 py-1 border border-hairline bg-canvas text-[11px] text-ink-primary focus:border-ink-primary focus:outline-none"
                      />
                      <button
                        type="submit"
                        className="px-2.5 py-1 border border-hairline-strong text-[11px] text-ink-primary hover:bg-subtle shrink-0"
                      >
                        Tag HEAD
                      </button>
                    </div>
                  </form>
                  <ul className="divide-y divide-hairline/60">
                    {(gitRepo?.tags ?? []).map((t) => (
                      <li key={t.name} className="px-3 py-2 text-[11.5px] space-y-0.5">
                        <div className="flex items-center justify-between">
                          <span className="inline-flex items-center gap-1.5 font-code text-ink-primary font-medium">
                            <Tag className="w-3 h-3 text-ink-muted" strokeWidth={1.5} />
                            {t.name}
                          </span>
                          <span className="font-code text-[10px] text-ink-muted">
                            {t.sha.slice(0, 7)}
                          </span>
                        </div>
                        {t.message && (
                          <div className="text-[11px] text-ink-secondary">{t.message}</div>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* SECTION: STASH */}
              {gitSection === 'stash' && (
                <div className="flex flex-col flex-1 min-h-0 overflow-y-auto">
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      onGitStashPush?.(stashMsg.trim() || `WIP on ${activeBranch}`);
                      setStashMsg('');
                    }}
                    className="p-3 border-b border-hairline flex items-center gap-1.5"
                  >
                    <input
                      type="text"
                      value={stashMsg}
                      onChange={(e) => setStashMsg(e.target.value)}
                      placeholder="Stash message..."
                      className="flex-1 min-w-0 px-2.5 py-1 border border-hairline bg-canvas text-[11px] text-ink-primary focus:border-ink-primary focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={changedGitFiles.length === 0}
                      className="inline-flex items-center gap-1 px-2.5 py-1 border border-hairline-strong text-[11px] text-ink-primary hover:bg-subtle disabled:opacity-40 shrink-0"
                    >
                      <Archive className="w-3 h-3" strokeWidth={1.5} />
                      Stash
                    </button>
                  </form>
                  {(gitRepo?.stashes ?? []).length === 0 ? (
                    <p className="p-3 text-[11.5px] text-ink-muted">
                      No local stashes. Stash dirty changes to switch branches cleanly.
                    </p>
                  ) : (
                    <ul className="divide-y divide-hairline/60">
                      {(gitRepo?.stashes ?? []).map((st, idx) => (
                        <li key={st.id} className="px-3 py-2 space-y-1.5">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="font-code text-ink-primary font-medium truncate">
                              stash@{`{${idx}}`}: {st.message}
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-[10.5px] text-ink-muted">
                            <span className="font-code">{st.branch}</span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => onGitStashPop?.(st.id)}
                                className="px-2 py-0.5 border border-hairline text-ink-primary hover:bg-subtle"
                              >
                                Pop
                              </button>
                              <button
                                type="button"
                                onClick={() => onGitStashDrop?.(st.id)}
                                className="px-2 py-0.5 border border-hairline text-ink-muted hover:text-ink-primary"
                              >
                                Drop
                              </button>
                            </div>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {/* SECTION: COMMIT HISTORY + CHERRY-PICK */}
              {gitSection === 'history' && (
                <div className="flex-1 overflow-y-auto">
                  <ul>
                    {commits.map((c) => (
                      <li key={c.sha} className="px-3 py-2.5 border-b border-hairline/50 space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="inline-flex items-center gap-1.5 font-code text-ink-primary font-medium">
                            <GitCommit className="w-3 h-3 text-ink-muted" strokeWidth={1.5} />
                            {c.sha.slice(0, 7)}
                            {c.branch && (
                              <span className="text-[10px] text-ink-muted font-normal">
                                ({c.branch})
                              </span>
                            )}
                          </span>
                          <span className="font-code text-ink-muted tabular-nums">
                            {new Date(c.timestamp).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </div>
                        <p className="text-[11.5px] text-ink-primary truncate">{c.message}</p>
                        <div className="flex items-center justify-between text-[10.5px] text-ink-muted">
                          <span className="font-code">{c.author}</span>
                          {onGitCherryPick && (
                            <button
                              type="button"
                              onClick={() => onGitCherryPick(c.sha)}
                              className="px-2 py-0.5 border border-hairline text-[10px] text-ink-secondary hover:text-ink-primary hover:bg-subtle"
                            >
                              Cherry-pick
                            </button>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          );
        })()}

        {/* PHASE 8 EXTENSIONS VIEW (WASM Sandbox + Open VSX Opt-In + Sideload + Node Bridge) */}
        {view === 'plugins' && (
          <ExtensionsPanel
            plugins={plugins}
            files={files}
            workspaceTrusted={workspaceTrusted}
            onTogglePluginEnabled={onTogglePluginEnabled}
            onTogglePluginCap={onTogglePluginCap}
            onRunPlugin={onRunPlugin}
            onInstallPlugin={(p) => onInstallPlugin?.(p)}
            onUpdatePlugin={(id, ver) => onUpdatePlugin?.(id, ver)}
            onUninstallPlugin={(id) => onUninstallPlugin?.(id)}
            onUpdatePluginSetting={(id, key, val) => onUpdatePluginSetting?.(id, key, val)}
            onOpenTrustDialog={onOpenTrustDialog}
            onNotify={(m) => onNotify?.(m)}
          />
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

            {/* Monochrome File Icon & Product Icon Themes (Phase 8) */}
            <div className="space-y-2 border-t border-hairline pt-4">
              <div className="text-[11px] font-medium text-ink-primary">
                Monochrome File Icon Theme
              </div>
              <div className="space-y-1.5 text-[11px]">
                {FILE_ICON_THEMES.map((ft) => {
                  const active = (settings.fileIconTheme ?? 'minimal-mono') === ft.id;
                  return (
                    <button
                      key={ft.id}
                      type="button"
                      onClick={() => onPatchSettings({ fileIconTheme: ft.id })}
                      className={`w-full text-left px-3 py-2 border flex items-center justify-between ${
                        active
                          ? 'border-ink-primary bg-ink-primary text-canvas'
                          : 'border-hairline text-ink-secondary hover:text-ink-primary hover:bg-subtle/40'
                      }`}
                    >
                      <div>
                        <div className="font-medium">{ft.label}</div>
                        <div className="text-[10px] opacity-75">{ft.description}</div>
                      </div>
                      <span className="font-code text-[10px] shrink-0 ml-2">{ft.sample}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2 border-t border-hairline pt-4">
              <div className="text-[11px] font-medium text-ink-primary">
                Monochrome Product Icon Theme
              </div>
              <div className="grid grid-cols-1 gap-1.5 text-[11px]">
                {PRODUCT_ICON_THEMES.map((pt) => {
                  const active = (settings.productIconTheme ?? 'hairline-lucide') === pt.id;
                  return (
                    <button
                      key={pt.id}
                      type="button"
                      onClick={() => onPatchSettings({ productIconTheme: pt.id })}
                      className={`w-full text-left px-3 py-1.5 border ${
                        active
                          ? 'border-ink-primary bg-ink-primary text-canvas'
                          : 'border-hairline text-ink-secondary hover:text-ink-primary hover:bg-subtle/40'
                      }`}
                    >
                      <div className="font-medium">{pt.label}</div>
                      <div className="text-[10px] opacity-75">{pt.description}</div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* PHASE 8 SETTINGS, KEYBINDINGS, LOCAL SYNC, i18n & CLI */}
        {view === 'settings' && (
          <SettingsParityPanel
            settings={settings}
            settingsRawJsonc={settingsRawJsonc}
            settingsError={settingsError}
            themeTokens={themeTokens}
            plugins={plugins}
            activeLanguage={activeFile.language}
            workspaceTrusted={workspaceTrusted}
            profiles={profiles}
            activeProfileId={activeProfileId}
            onPatchSettings={onPatchSettings}
            onUpdateSettingsJsonc={onUpdateSettingsJsonc}
            onOpenThemeEditor={onOpenThemeEditor}
            onSelectProfile={onSelectProfile}
            onRestoreSyncBundle={onRestoreSyncBundle}
            onSyncToLocalGit={onSyncToLocalGit}
            onRunCliSimulation={onRunCliSimulation}
            onNotify={(m) => onNotify?.(m)}
          />
        )}
      </aside>
  );

  if (docked) {
    return panelContent;
  }

  return (
    <div
      className="fixed inset-0 z-40 flex bg-black/25"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      {isRightDrawer && <div className="flex-1" />}
      {panelContent}
    </div>
  );
};
