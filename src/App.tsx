/**
 * @license
 * SPDX-License-Identifier: MIT OR Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  BookmarkItem,
  BottomDrawerTab,
  CallHierarchyData,
  CursorPosition,
  DapBreakpointEntry,
  DapState,
  DapWatchItem,
  Diagnostic,
  DrawerView,
  EditorGridLayout,
  EditorGroup,
  EditorSettings,
  EditorViewMode,
  HistorySnapshot,
  KeymapMode,
  LanguageConfig,
  LocalCredentialItem,
  LocalGitCommit,
  LocalGitRepoState,
  MonochromeThemeTokens,
  NavLocation,
  PaletteMode,
  PanelPosition,
  RecentWorkspaceItem,
  RemoteTargetState,
  SearchQuery,
  SecondarySidebarView,
  SpecialTabId,
  SshHostConfigItem,
  SymbolLocation,
  TextEncoding,
  ThemeMode,
  TypeHierarchyData,
  VimMode,
  WasmPluginItem,
  WorkbenchActivity,
  WorkbenchLogEntry,
  WorkbenchLogLevel,
  WorkbenchState,
  WorkspaceFile,
  WslDistroItem,
} from './types/editor';
import {
  createUndoTree,
  formatSettingsAsJsonc,
  matchGlobPattern,
  pushUndoState,
  replaceInContent,
  stepRedo,
  stepUndo,
} from './engine/bufferOps';
import {
  computeLocalDiagnostics,
  detectLanguage,
} from './engine/monochromeSyntax';
import {
  loadLocalLanguages,
  saveCustomLanguageFromJsonc,
} from './engine/languageRegistry';
import {
  formatLocalDocument,
  renameSymbolInContent,
} from './engine/intelligence';
import {
  deleteLocalFileRecord,
  generateLargeStressFile,
  listLocalSnapshots,
  loadLocalFiles,
  loadLocalSession,
  loadLocalSettings,
  persistLocalSession,
  persistLocalSettings,
  saveLocalFileRecord,
  saveLocalSnapshot,
} from './engine/localStore';
import {
  inspectClientPlatformPath,
  resolveDefaultEolForOs,
} from './engine/phase8Engine';
import {
  DEFAULT_THEME_TOKENS,
  applyMonochromeThemeTokens,
  createLocalCommit,
  executeSandboxedPlugin,
  getBlameForLine,
  loadLocalGitCommits,
  loadLocalPlugins,
  loadThemeTokens,
  persistLocalGitCommits,
  persistLocalPlugins,
  persistThemeTokens,
} from './engine/phase3Engine';
import {
  closeTabInGroup,
  createDefaultWorkbenchState,
  loadLocalWorkbenchState,
  openTabInGroup,
  persistLocalWorkbenchState,
  togglePinTabInGroup,
} from './engine/workbenchStore';
import {
  detectBufferIndentation,
  isImageFile,
  reencodeDisplayInfo,
  trimTrailingWhitespace,
} from './engine/phase5Engine';
import {
  computeCallHierarchy,
  computeTypeHierarchy,
  loadLocalGitRepoState,
  mergeFileContents,
  persistLocalGitRepoState,
} from './engine/phase6Engine';
import {
  evaluateDebugExpression,
  getAdapterLabel,
  interpolateLogpointMessage,
  loadLaunchJsonRaw,
  loadTasksJsonRaw,
  parseLaunchJson,
  persistLaunchJsonRaw,
  persistTasksJsonRaw,
} from './engine/phase7Engine';
import {
  loadRemoteData,
  loadVaultEntries,
  persistRemoteData,
  persistVaultEntries,
  playAudioCue,
  validateDocumentSchema,
} from './engine/phase9Engine';
import { getRunCommandForFile } from './engine/codeRunner';
import {
  WorkbenchTitleBar,
  type MenuSection,
} from './components/WorkbenchTitleBar';
import { getUiStrings } from './i18n/locales';
import { ActivityBar } from './components/ActivityBar';
import { SecondarySidebar } from './components/SecondarySidebar';
import { EditorGroupTabBar } from './components/EditorGroupTabBar';
import { SpecialWorkbenchView } from './components/SpecialWorkbenchView';
import { SearchEditorView } from './components/SearchEditorView';
import { WorkspaceTrustModal } from './components/WorkspaceTrustModal';
import {
  EditorPane,
  type EditorCommandId,
  type FindBarMode,
} from './components/EditorPane';
import { BinaryImageViewer } from './components/BinaryImageViewer';
import { MarkdownPreviewPane } from './components/MarkdownPreviewPane';
import { RemoteConnectionModal } from './components/RemoteConnectionModal';
import { AccessibleHelpModal } from './components/AccessibleHelpModal';
import { PlatformSecurityModal } from './components/PlatformSecurityModal';
import { MergeEditorModal } from './components/MergeEditorModal';
import { StatusStrip } from './components/StatusStrip';
import { OverlayDrawer } from './components/OverlayDrawer';
import { BottomDrawer } from './components/BottomDrawer';
import { DiffViewerModal } from './components/DiffViewerModal';
import { CommandPalette, type PaletteCommand } from './components/CommandPalette';
import { UndoTreeModal } from './components/UndoTreeModal';

const BOOKMARKS_STORAGE_KEY = 'return.local.bookmarks.v5';
const ENCODING_CYCLE: TextEncoding[] = [
  'UTF-8',
  'UTF-8 BOM',
  'UTF-16 LE',
  'UTF-16 BE',
  'ISO-8859-1',
  'Windows-1252',
];

function isSpecialTab(id: string | null): id is SpecialTabId {
  return (
    id === '__special__:welcome' ||
    id === '__special__:walkthrough' ||
    id === '__special__:release-notes' ||
    id === '__special__:search-editor'
  );
}

export default function App() {
  const initialSettings = useMemo(() => loadLocalSettings(), []);

  const [files, setFiles] = useState<WorkspaceFile[]>([]);
  const [languages, setLanguages] = useState<LanguageConfig[]>(() => loadLocalLanguages());
  const [recentFileIds, setRecentFileIds] = useState<string[]>([]);
  const [workbench, setWorkbench] = useState<WorkbenchState>(() =>
    createDefaultWorkbenchState([])
  );
  const [workbenchReady, setWorkbenchReady] = useState(false);

  const [settings, setSettings] = useState<EditorSettings>(initialSettings.settings);
  const [settingsRawJsonc, setSettingsRawJsonc] = useState<string>(initialSettings.rawJsonc);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [resolvedDark, setResolvedDark] = useState<boolean>(true);

  const [overlayDrawer, setOverlayDrawer] = useState<DrawerView>(null);
  const [paletteMode, setPaletteMode] = useState<PaletteMode>(null);
  const [undoTreeOpen, setUndoTreeOpen] = useState(false);
  const [trustModalOpen, setTrustModalOpen] = useState(false);
  const [findBarMode, setFindBarMode] = useState<FindBarMode>('closed');
  const [zenMode, setZenMode] = useState(false);

  const [cursor, setCursor] = useState<CursorPosition>({
    line: 0,
    col: 0,
    offset: 0,
    utf16Col: 0,
  });
  const [extraCursorCount, setExtraCursorCount] = useState(0);
  const [snapshots, setSnapshots] = useState<HistorySnapshot[]>([]);
  const [references, setReferences] = useState<{ symbol: string; locations: SymbolLocation[] }>({
    symbol: '',
    locations: [],
  });
  const [jumpRequest, setJumpRequest] = useState<{
    line: number;
    col?: number;
    token: number;
  } | null>(null);
  const [commandRequest, setCommandRequest] = useState<{
    id: EditorCommandId;
    token: number;
  } | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const navHistoryRef = useRef<{ stack: NavLocation[]; index: number }>({
    stack: [],
    index: -1,
  });
  const isNavigatingRef = useRef(false);

  // Phase 3 local state: Git, WASM Plugins, Monochrome Theme Editor, Bottom Panel, DAP, Keymaps
  const [commits, setCommits] = useState<LocalGitCommit[]>([]);
  const [gitRepo, setGitRepo] = useState<LocalGitRepoState>(() => loadLocalGitRepoState([]));
  const [callHierarchy, setCallHierarchy] = useState<CallHierarchyData | null>(null);
  const [typeHierarchy, setTypeHierarchy] = useState<TypeHierarchyData | null>(null);
  const [searchEditorPattern, setSearchEditorPattern] = useState<string>('');
  const [terminalCommandRequest, setTerminalCommandRequest] = useState<{
    text: string;
    token: number;
  } | null>(null);
  const [terminalSplitToken, setTerminalSplitToken] = useState<number>(0);
  const [plugins, setPlugins] = useState<WasmPluginItem[]>(() => loadLocalPlugins());
  const [themeTokens, setThemeTokens] = useState<MonochromeThemeTokens>(() => loadThemeTokens());
  const [bottomTab, setBottomTab] = useState<BottomDrawerTab>(null);
  const [diffTargetFileId, setDiffTargetFileId] = useState<string | null>(null);
  const [breakpointsByFile, setBreakpointsByFile] = useState<Record<string, number[]>>({});
  const [bookmarksByFile, setBookmarksByFile] = useState<Record<string, number[]>>(() => {
    try {
      const raw = localStorage.getItem(BOOKMARKS_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as Record<string, number[]>) : {};
    } catch {
      return {};
    }
  });
  const [editorViewModeByFile, setEditorViewModeByFile] = useState<Record<string, EditorViewMode>>({});
  const [mergeModalOpen, setMergeModalOpen] = useState(false);
  const [dapState, setDapState] = useState<DapState>({
    running: false,
    paused: false,
    activeFilePath: null,
    activeLine: null,
    stackFrames: [],
    variables: [],
    loadedScripts: [],
    consoleEntries: [],
  });
  const [launchJsonRaw, setLaunchJsonRaw] = useState<string>(() => loadLaunchJsonRaw());
  const [selectedLaunchName, setSelectedLaunchName] = useState<string>(
    'Rust (CodeLLDB): Debug return-core'
  );
  const [extraDapBreakpoints, setExtraDapBreakpoints] = useState<DapBreakpointEntry[]>([]);
  const [disabledLineBpKeys, setDisabledLineBpKeys] = useState<Record<string, boolean>>({});
  const [dapWatches, setDapWatches] = useState<DapWatchItem[]>([
    { id: 'watch-line', expression: 'line_idx + 1' },
    { id: 'watch-bytes', expression: 'line_bytes > 0' },
  ]);
  const [tasksJsonRaw, setTasksJsonRaw] = useState<string>(() => loadTasksJsonRaw());
  const [runningBackgroundTaskIds, setRunningBackgroundTaskIds] = useState<string[]>([]);
  const [runBuildToken, setRunBuildToken] = useState<number>(0);
  const [taskProblems, setTaskProblems] = useState<Array<Diagnostic & { filePath: string }>>([]);
  const [vimMode, setVimMode] = useState<VimMode>('NORMAL');

  // Phase 9 state: Remote SSH/WSL, OS Keyring Vault, Accessible Help, Live SR Announcements, Output Logs
  const [remoteData, setRemoteData] = useState(() => loadRemoteData());
  const [vaultEntries, setVaultEntries] = useState<LocalCredentialItem[]>(() => loadVaultEntries());
  const [remoteModalOpen, setRemoteModalOpen] = useState(false);
  const [accessibleHelpOpen, setAccessibleHelpOpen] = useState(false);
  const [platformSecurityOpen, setPlatformSecurityOpen] = useState(false);
  const [liveAnnouncement, setLiveAnnouncement] = useState<string>('');
  const [workbenchLogs, setWorkbenchLogs] = useState<WorkbenchLogEntry[]>(() => [
    {
      id: 'log-boot-core',
      timestamp: Date.now() - 1200,
      channel: 'return-core',
      level: 'INFO',
      message: 'Initialized 100% local workspace engine (ropey + IndexedDB + atomic write policy).',
    },
    {
      id: 'log-boot-security',
      timestamp: Date.now() - 900,
      channel: 'Security',
      level: 'INFO',
      message: 'Telemetry permanently OFF. Local OS keyring vault and Workspace Trust active.',
    },
    {
      id: 'log-boot-lsp',
      timestamp: Date.now() - 600,
      channel: 'LSP',
      level: 'INFO',
      message: 'Bundled language intelligence & JSON/YAML schema validators ready.',
    },
  ]);

  const appendLog = useCallback(
    (
      channel: WorkbenchLogEntry['channel'],
      level: WorkbenchLogLevel,
      message: string
    ) => {
      setWorkbenchLogs((prev) => [
        ...prev.slice(-199),
        {
          id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: Date.now(),
          channel,
          level,
          message,
        },
      ]);
    },
    []
  );

  useEffect(() => {
    persistRemoteData(remoteData);
  }, [remoteData]);

  useEffect(() => {
    persistVaultEntries(vaultEntries);
  }, [vaultEntries]);

  useEffect(() => {
    try {
      localStorage.setItem(BOOKMARKS_STORAGE_KEY, JSON.stringify(bookmarksByFile));
    } catch {
      // Ignore storage quota errors
    }
  }, [bookmarksByFile]);

  useEffect(() => {
    if (workbenchReady) {
      persistLocalGitRepoState(gitRepo);
    }
  }, [gitRepo, workbenchReady]);

  const notify = useCallback((msg: string) => {
    setToastMessage(msg);
    setLiveAnnouncement(msg);
    window.setTimeout(() => {
      setToastMessage((cur) => (cur === msg ? null : cur));
    }, 2200);
  }, []);

  const dispatchEditorCommand = useCallback((id: EditorCommandId) => {
    setCommandRequest({ id, token: Date.now() + Math.random() });
  }, []);

  // Load 100% local IndexedDB workspace & Workbench state on boot
  useEffect(() => {
    let active = true;
    loadLocalFiles().then((loaded) => {
      if (!active) return;
      setFiles(loaded);
      const loadedCommits = loadLocalGitCommits(loaded);
      setCommits(loadedCommits);
      setGitRepo(loadLocalGitRepoState(loadedCommits));

      const validIds = loaded.map((f) => f.id);
      const wb = loadLocalWorkbenchState(validIds);
      setWorkbench(wb);
      setWorkbenchReady(true);

      const savedSession = loadLocalSession();
      const validSet = new Set(validIds);
      const restoredRecent = (savedSession?.recentFileIds ?? validIds.slice(0, 4)).filter((id) =>
        validSet.has(id)
      );
      setRecentFileIds(restoredRecent.length > 0 ? restoredRecent : validIds.slice(0, 4));

      const firstFileId = wb.groups[0]?.activeTabId;
      if (firstFileId && !isSpecialTab(firstFileId)) {
        navHistoryRef.current = {
          stack: [{ fileId: firstFileId, line: 0, col: 0 }],
          index: 0,
        };
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Persist local Workbench state
  useEffect(() => {
    if (!workbenchReady) return;
    persistLocalWorkbenchState(workbench);
    const primaryTabs = workbench.groups[0]?.tabs
      .map((t) => t.id)
      .filter((id) => !isSpecialTab(id)) ?? [];
    const primaryActive = workbench.groups[0]?.activeTabId;
    if (primaryTabs.length > 0 && primaryActive && !isSpecialTab(primaryActive)) {
      persistLocalSession({
        openTabIds: primaryTabs,
        activeTabId: primaryActive,
        splitTabId: workbench.groups[1]?.activeTabId ?? null,
        recentFileIds: recentFileIds.length > 0 ? recentFileIds : primaryTabs,
      });
    }
  }, [workbench, workbenchReady, recentFileIds]);

  // Apply monochrome Dark / Light / System theme + High Contrast to <html>
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const useDark =
        settings.theme === 'dark' || (settings.theme === 'system' && mq.matches);
      setResolvedDark(useDark);
      document.documentElement.classList.toggle('dark', useDark);
      document.documentElement.classList.toggle('high-contrast', settings.highContrast);
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [settings.theme, settings.highContrast]);

  // Apply customizable monochrome theme tokens (yield to .high-contrast when enabled)
  useEffect(() => {
    const root = document.documentElement;
    if (settings.highContrast) {
      root.style.removeProperty('--bg-canvas');
      root.style.removeProperty('--bg-surface');
      root.style.removeProperty('--border-hairline');
      root.style.removeProperty('--ink-primary');
    } else {
      applyMonochromeThemeTokens(themeTokens, resolvedDark);
    }
  }, [themeTokens, resolvedDark, settings.highContrast]);

  // Local Auto-Save after idle delay
  useEffect(() => {
    if (settings.autoSaveMode !== 'afterDelay' && (!settings.autoSaveMs || settings.autoSaveMs <= 0)) return;
    if (settings.autoSaveMode === 'off' || settings.autoSaveMode === 'onFocusChange') return;
    const delay = settings.autoSaveMs > 0 ? settings.autoSaveMs : 1000;
    const dirtyFiles = files.filter((f) => !f.largeFileMode && f.content !== f.savedContent);
    if (dirtyFiles.length === 0) return;

    const timer = window.setTimeout(() => {
      setFiles((prev) =>
        prev.map((file) => {
          if (file.largeFileMode || file.content === file.savedContent) return file;
          const saved: WorkspaceFile = {
            ...file,
            savedContent: file.content,
            updatedAt: Date.now(),
          };
          void saveLocalFileRecord(saved);
          return saved;
        })
      );
    }, delay);

    return () => window.clearTimeout(timer);
  }, [files, settings.autoSaveMs, settings.autoSaveMode]);

  const filesById = useMemo(() => {
    const map = new Map<string, WorkspaceFile>();
    for (const f of files) map.set(f.id, f);
    return map;
  }, [files]);

  const activeGroup = useMemo(
    () =>
      workbench.groups.find((g) => g.id === workbench.activeGroupId) ??
      workbench.groups[0] ??
      null,
    [workbench.groups, workbench.activeGroupId]
  );

  const focusedFile = useMemo(() => {
    const tabId = activeGroup?.activeTabId ?? null;
    if (tabId && !isSpecialTab(tabId)) {
      return filesById.get(tabId) ?? files[0] ?? null;
    }
    return files[0] ?? null;
  }, [activeGroup, filesById, files]);

  const activeTabIsSpecial = isSpecialTab(activeGroup?.activeTabId ?? null);

  const diagnostics = useMemo(() => {
    if (!focusedFile) return [];
    const base = computeLocalDiagnostics(
      focusedFile.content,
      focusedFile.language,
      focusedFile.largeFileMode
    );
    const schemaDiags = focusedFile.largeFileMode
      ? []
      : validateDocumentSchema(focusedFile.name, focusedFile.language, focusedFile.content);
    const matchingTaskProblems: Diagnostic[] = taskProblems
      .filter((p) => p.filePath === focusedFile.path)
      .map(({ filePath: _fp, ...diag }) => diag);
    return [...base, ...schemaDiags, ...matchingTaskProblems];
  }, [focusedFile, taskProblems]);

  const lineCount = useMemo(
    () => (focusedFile ? focusedFile.content.split('\n').length : 0),
    [focusedFile]
  );

  const gitChangedCount = useMemo(() => {
    const headFiles = commits[0]?.files ?? {};
    return files.filter((f) => !f.largeFileMode && headFiles[f.path] !== f.content).length;
  }, [files, commits]);

  const openEditorsList = useMemo(() => {
    const out: Array<{ groupId: string; file: WorkspaceFile; pinned: boolean; preview: boolean }> = [];
    for (const g of workbench.groups) {
      for (const t of g.tabs) {
        if (isSpecialTab(t.id)) continue;
        const f = filesById.get(t.id);
        if (f) out.push({ groupId: g.id, file: f, pinned: t.pinned, preview: t.preview });
      }
    }
    return out;
  }, [workbench.groups, filesById]);

  const activeProfile = useMemo(
    () =>
      workbench.profiles.find((p) => p.id === workbench.activeProfileId) ??
      workbench.profiles[0],
    [workbench.profiles, workbench.activeProfileId]
  );

  useEffect(() => {
    if (!focusedFile) return;
    listLocalSnapshots(focusedFile.path).then(setSnapshots);
  }, [focusedFile?.path, overlayDrawer, workbench.primaryActivity, workbench.secondarySidebarOpen]);

  const recordNavPoint = useCallback((fileId: string, line: number, col: number) => {
    if (isNavigatingRef.current) return;
    const hist = navHistoryRef.current;
    const current = hist.stack[hist.index];
    if (current && current.fileId === fileId && Math.abs(current.line - line) <= 2) {
      hist.stack[hist.index] = { fileId, line, col };
      return;
    }
    const truncated = hist.stack.slice(0, hist.index + 1);
    truncated.push({ fileId, line, col });
    const capped = truncated.length > 80 ? truncated.slice(truncated.length - 80) : truncated;
    navHistoryRef.current = {
      stack: capped,
      index: capped.length - 1,
    };
  }, []);

  const openTabInActiveGroup = useCallback(
    (tabId: string, preview: boolean, jumpLine?: number, jumpCol?: number) => {
      if (!isSpecialTab(tabId)) {
        setRecentFileIds((prev) => [tabId, ...prev.filter((id) => id !== tabId)].slice(0, 24));
      }
      setWorkbench((prev) => {
        const targetGroupId = prev.activeGroupId || prev.groups[0]?.id || 'group-1';
        return {
          ...prev,
          groups: prev.groups.map((g) =>
            g.id === targetGroupId ? openTabInGroup(g, tabId, preview) : g
          ),
        };
      });
      if (jumpLine !== undefined) {
        setJumpRequest({ line: jumpLine, col: jumpCol, token: Date.now() + Math.random() });
        if (!isSpecialTab(tabId)) recordNavPoint(tabId, jumpLine, jumpCol ?? 0);
      } else if (!isSpecialTab(tabId)) {
        recordNavPoint(tabId, 0, 0);
      }
    },
    [recordNavPoint]
  );

  const selectFile = useCallback(
    (fileId: string, jumpLine?: number, jumpCol?: number) => {
      openTabInActiveGroup(fileId, false, jumpLine, jumpCol);
    },
    [openTabInActiveGroup]
  );

  const openFilePreview = useCallback(
    (fileId: string) => {
      openTabInActiveGroup(fileId, true);
    },
    [openTabInActiveGroup]
  );

  const openSpecialTab = useCallback(
    (specialId: SpecialTabId) => {
      openTabInActiveGroup(specialId, false);
    },
    [openTabInActiveGroup]
  );

  const navigateHistory = useCallback(
    (delta: -1 | 1) => {
      const hist = navHistoryRef.current;
      const targetIdx = hist.index + delta;
      if (targetIdx < 0 || targetIdx >= hist.stack.length) {
        notify(delta < 0 ? 'At oldest navigation location' : 'At newest navigation location');
        return;
      }
      const loc = hist.stack[targetIdx];
      if (!filesById.has(loc.fileId)) return;
      hist.index = targetIdx;
      isNavigatingRef.current = true;
      setWorkbench((prev) => ({
        ...prev,
        groups: prev.groups.map((g) =>
          g.id === prev.activeGroupId ? openTabInGroup(g, loc.fileId, false) : g
        ),
      }));
      setJumpRequest({ line: loc.line, col: loc.col, token: Date.now() + Math.random() });
      window.setTimeout(() => {
        isNavigatingRef.current = false;
      }, 150);
    },
    [filesById, notify]
  );

  const setGridLayout = useCallback(
    (nextLayout: EditorGridLayout) => {
      setWorkbench((prev) => {
        const desiredCount =
          nextLayout === 'single' ? 1 : nextLayout === 'grid' ? 4 : 2;
        let nextGroups = [...prev.groups];

        if (nextGroups.length < desiredCount) {
          const seedTabId =
            prev.groups[0]?.activeTabId ?? files[0]?.id ?? '__special__:welcome';
          while (nextGroups.length < desiredCount) {
            const idx = nextGroups.length;
            const altFile = files[idx % Math.max(1, files.length)]?.id ?? seedTabId;
            nextGroups.push({
              id: `group-${idx + 1}`,
              tabs: [{ id: altFile, pinned: false, preview: false }],
              activeTabId: altFile,
            });
          }
        } else if (nextGroups.length > desiredCount) {
          // Merge extra groups' tabs into group 1 without losing any open tabs
          const kept = nextGroups.slice(0, desiredCount);
          const mergedTabs = [...kept[0].tabs];
          for (const extra of nextGroups.slice(desiredCount)) {
            for (const t of extra.tabs) {
              if (!mergedTabs.some((existing) => existing.id === t.id)) {
                mergedTabs.push(t);
              }
            }
          }
          kept[0] = { ...kept[0], tabs: mergedTabs };
          nextGroups = kept;
        }

        const activeGroupId = nextGroups.some((g) => g.id === prev.activeGroupId)
          ? prev.activeGroupId
          : nextGroups[0].id;

        return {
          ...prev,
          gridLayout: nextLayout,
          groups: nextGroups,
          activeGroupId,
        };
      });
    },
    [files]
  );

  const closeEditorGroup = useCallback((groupId: string) => {
    setWorkbench((prev) => {
      if (prev.groups.length <= 1) return prev;
      const remaining = prev.groups.filter((g) => g.id !== groupId);
      const nextLayout: EditorGridLayout =
        remaining.length === 1
          ? 'single'
          : remaining.length === 2
            ? prev.gridLayout === 'split-down'
              ? 'split-down'
              : 'split-right'
            : 'grid';
      return {
        ...prev,
        gridLayout: nextLayout,
        groups: remaining,
        activeGroupId:
          prev.activeGroupId === groupId ? remaining[0].id : prev.activeGroupId,
      };
    });
  }, []);

  const handleCloseTabInGroup = useCallback(
    (groupId: string, tabId: string, forcePinned = false) => {
      setWorkbench((prev) => {
        const nextGroups = prev.groups.map((g) =>
          g.id === groupId ? closeTabInGroup(g, tabId, forcePinned) : g
        );
        // Ensure at least one tab stays open (fallback to Welcome page)
        const totalTabs = nextGroups.reduce((acc, g) => acc + g.tabs.length, 0);
        if (totalTabs === 0) {
          nextGroups[0] = {
            ...nextGroups[0],
            tabs: [{ id: '__special__:welcome', pinned: false, preview: false }],
            activeTabId: '__special__:welcome',
          };
        }
        return { ...prev, groups: nextGroups };
      });
    },
    []
  );

  const handleCloseOtherTabs = useCallback((groupId: string, keepTabId: string) => {
    setWorkbench((prev) => ({
      ...prev,
      groups: prev.groups.map((g) => {
        if (g.id !== groupId) return g;
        const kept = g.tabs.filter((t) => t.id === keepTabId || t.pinned);
        return { ...g, tabs: kept, activeTabId: keepTabId };
      }),
    }));
  }, []);

  const handleDropTabBetweenGroups = useCallback(
    (sourceGroupId: string, targetGroupId: string, tabId: string, targetIndex?: number) => {
      setWorkbench((prev) => {
        const source = prev.groups.find((g) => g.id === sourceGroupId);
        const target = prev.groups.find((g) => g.id === targetGroupId);
        if (!source || !target) return prev;
        const moving = source.tabs.find((t) => t.id === tabId);
        if (!moving) return prev;

        if (sourceGroupId === targetGroupId) {
          // Reorder inside same group
          const filtered = source.tabs.filter((t) => t.id !== tabId);
          const idx = targetIndex !== undefined ? Math.min(targetIndex, filtered.length) : filtered.length;
          filtered.splice(idx, 0, moving);
          return {
            ...prev,
            groups: prev.groups.map((g) =>
              g.id === sourceGroupId ? { ...g, tabs: filtered, activeTabId: tabId } : g
            ),
            activeGroupId: targetGroupId,
          };
        }

        // Move across groups
        const nextSourceTabs = source.tabs.filter((t) => t.id !== tabId);
        const nextSourceActive =
          source.activeTabId === tabId
            ? nextSourceTabs[nextSourceTabs.length - 1]?.id ?? null
            : source.activeTabId;

        const promoted = { ...moving, preview: false };
        const nextTargetTabs = target.tabs.filter((t) => t.id !== tabId);
        const insertAt =
          targetIndex !== undefined
            ? Math.min(targetIndex, nextTargetTabs.length)
            : nextTargetTabs.length;
        nextTargetTabs.splice(insertAt, 0, promoted);

        return {
          ...prev,
          groups: prev.groups.map((g) => {
            if (g.id === sourceGroupId) {
              return { ...g, tabs: nextSourceTabs, activeTabId: nextSourceActive };
            }
            if (g.id === targetGroupId) {
              return { ...g, tabs: nextTargetTabs, activeTabId: tabId };
            }
            return g;
          }),
          activeGroupId: targetGroupId,
        };
      });
    },
    []
  );

  const cycleActiveGroupTab = useCallback((delta: 1 | -1) => {
    setWorkbench((prev) => {
      const grp = prev.groups.find((g) => g.id === prev.activeGroupId) ?? prev.groups[0];
      if (!grp || grp.tabs.length <= 1) return prev;
      const curIdx = grp.tabs.findIndex((t) => t.id === grp.activeTabId);
      const nextIdx = (Math.max(0, curIdx) + delta + grp.tabs.length) % grp.tabs.length;
      return {
        ...prev,
        groups: prev.groups.map((g) =>
          g.id === grp.id ? { ...g, activeTabId: grp.tabs[nextIdx].id } : g
        ),
      };
    });
  }, []);

  const openPanelOrActivity = useCallback(
    (activity: WorkbenchActivity) => {
      if (activity === 'debug') {
        setBottomTab((t) => (t === 'debug' ? null : 'debug'));
        return;
      }
      if (workbench.monolithMode) {
        setOverlayDrawer((cur) => (cur === activity ? null : activity));
      } else {
        setWorkbench((prev) => {
          if (prev.primarySidebarOpen && prev.primaryActivity === activity) {
            return { ...prev, primarySidebarOpen: false };
          }
          return { ...prev, primarySidebarOpen: true, primaryActivity: activity };
        });
      }
    },
    [workbench.monolithMode]
  );

  const updateFileContent = useCallback(
    (fileId: string, nextContent: string, label: string, cursorOffset: number) => {
      setFiles((prev) =>
        prev.map((file) => {
          if (file.id !== fileId) return file;
          const updated: WorkspaceFile = {
            ...file,
            content: nextContent,
            updatedAt: Date.now(),
            undoTree: file.largeFileMode
              ? file.undoTree
              : pushUndoState(file.undoTree, nextContent, label, cursorOffset),
          };
          void saveLocalFileRecord(updated);
          return updated;
        })
      );
      // Editing promotes any preview tab of this file to permanent (VS Code behavior)
      setWorkbench((prev) => ({
        ...prev,
        groups: prev.groups.map((g) => ({
          ...g,
          tabs: g.tabs.map((t) => (t.id === fileId && t.preview ? { ...t, preview: false } : t)),
        })),
      }));
    },
    []
  );

  const handleSaveFile = useCallback(
    async (fileId?: string) => {
      const target = files.find((f) => f.id === (fileId ?? focusedFile?.id));
      if (!target) return;

      let finalContent = target.content;
      if (settings.trimTrailingWhitespace && !target.largeFileMode) {
        finalContent = trimTrailingWhitespace(finalContent).content;
      }
      if (settings.formatOnSave && !target.largeFileMode) {
        finalContent = formatLocalDocument(
          finalContent,
          target.language,
          settings.tabSize,
          settings.insertSpaces
        );
      }

      const saved: WorkspaceFile = {
        ...target,
        content: finalContent,
        savedContent: finalContent,
        updatedAt: Date.now(),
        undoTree:
          finalContent !== target.content && !target.largeFileMode
            ? pushUndoState(target.undoTree, finalContent, 'Format & save', 0)
            : target.undoTree,
      };
      setFiles((prev) => prev.map((f) => (f.id === saved.id ? saved : f)));
      await saveLocalFileRecord(saved);
      if (!saved.largeFileMode) {
        await saveLocalSnapshot(saved.path, saved.content, 'Saved locally');
        const refreshed = await listLocalSnapshots(saved.path);
        setSnapshots(refreshed);
      }
      if (settings.audioCues) {
        playAudioCue('save');
      }
      appendLog('return-core', 'INFO', `Saved ${saved.path} locally.`);
      notify(
        settings.formatOnSave && !target.largeFileMode
          ? `Formatted & saved ${saved.name} locally`
          : `Saved ${saved.name} locally`
      );
    },
    [
      files,
      focusedFile,
      settings.formatOnSave,
      settings.trimTrailingWhitespace,
      settings.tabSize,
      settings.insertSpaces,
      settings.audioCues,
      appendLog,
      notify,
    ]
  );

  const handleSaveAllFiles = useCallback(async () => {
    const dirty = files.filter((f) => f.content !== f.savedContent);
    if (dirty.length === 0) {
      notify('All files are already saved locally');
      return;
    }
    const updatedFiles = files.map((file) => {
      if (file.content === file.savedContent) return file;
      let finalContent = file.content;
      if (settings.trimTrailingWhitespace && !file.largeFileMode) {
        finalContent = trimTrailingWhitespace(finalContent).content;
      }
      if (settings.formatOnSave && !file.largeFileMode) {
        finalContent = formatLocalDocument(
          finalContent,
          file.language,
          settings.tabSize,
          settings.insertSpaces
        );
      }
      const saved: WorkspaceFile = {
        ...file,
        content: finalContent,
        savedContent: finalContent,
        updatedAt: Date.now(),
      };
      void saveLocalFileRecord(saved);
      if (!saved.largeFileMode) {
        void saveLocalSnapshot(saved.path, saved.content, 'Save All');
      }
      return saved;
    });
    setFiles(updatedFiles);
    notify(`Saved ${dirty.length} file(s) locally`);
  }, [
    files,
    settings.formatOnSave,
    settings.trimTrailingWhitespace,
    settings.tabSize,
    settings.insertSpaces,
    notify,
  ]);

  // Phase 5: Bookmarks, Encoding, Indentation Detection, View Mode, Merge Resolution
  const handleToggleBookmark = useCallback(
    (fileId: string, lineIdx: number) => {
      setBookmarksByFile((prev) => {
        const current = prev[fileId] ?? [];
        const exists = current.includes(lineIdx);
        const next = exists
          ? current.filter((l) => l !== lineIdx)
          : [...current, lineIdx].sort((a, b) => a - b);
        notify(
          exists
            ? `Removed bookmark on line ${lineIdx + 1}`
            : `Bookmarked line ${lineIdx + 1}`
        );
        return { ...prev, [fileId]: next };
      });
    },
    [notify]
  );

  const allBookmarks = useMemo<BookmarkItem[]>(() => {
    const list: BookmarkItem[] = [];
    for (const [fileId, lineNums] of Object.entries(bookmarksByFile)) {
      const f = filesById.get(fileId);
      if (!f) continue;
      const linesArr = f.content.split('\n');
      for (const line of lineNums) {
        list.push({
          id: `${fileId}-${line}`,
          fileId,
          filePath: f.path,
          line,
          preview: (linesArr[line] ?? '').trim(),
        });
      }
    }
    return list;
  }, [bookmarksByFile, filesById]);

  const handleCycleEncoding = useCallback(() => {
    if (!focusedFile) return;
    const idx = ENCODING_CYCLE.indexOf(focusedFile.encoding);
    const nextEncoding = ENCODING_CYCLE[(idx + 1) % ENCODING_CYCLE.length];
    const info = reencodeDisplayInfo(nextEncoding);
    setFiles((prev) =>
      prev.map((f) => {
        if (f.id !== focusedFile.id) return f;
        const updated = { ...f, encoding: nextEncoding, updatedAt: Date.now() };
        void saveLocalFileRecord(updated);
        return updated;
      })
    );
    notify(`${info} — ${focusedFile.name}`);
  }, [focusedFile, notify]);

  const handleDetectIndentation = useCallback(() => {
    if (!focusedFile) return;
    const detected = detectBufferIndentation(focusedFile.content);
    setSettings((prev) => {
      const next: EditorSettings = {
        ...prev,
        insertSpaces: detected.insertSpaces,
        tabSize: detected.tabSize,
      };
      const formatted = formatSettingsAsJsonc(next);
      setSettingsRawJsonc(formatted);
      persistLocalSettings(formatted);
      return next;
    });
    notify(
      `Detected indentation: ${detected.insertSpaces ? 'Spaces' : 'Tabs'} (${detected.tabSize})`
    );
  }, [focusedFile, notify]);

  const getEffectiveViewMode = useCallback(
    (file: WorkspaceFile | null): EditorViewMode => {
      if (!file) return 'code';
      const explicit = editorViewModeByFile[file.id];
      if (explicit) return explicit;
      if (isImageFile(file)) return 'image';
      if (file.isBinary) return 'hex';
      return 'code';
    },
    [editorViewModeByFile]
  );

  const handleToggleViewMode = useCallback(
    (fileId?: string) => {
      const target = files.find((f) => f.id === (fileId ?? focusedFile?.id));
      if (!target) return;
      const cur = getEffectiveViewMode(target);
      const isImg = isImageFile(target);
      const isMd =
        target.language === 'markdown' ||
        target.name.toLowerCase().endsWith('.md') ||
        target.name.toLowerCase().endsWith('.markdown');
      const next: EditorViewMode = isMd
        ? cur === 'code'
          ? 'markdown-split'
          : cur === 'markdown-split'
            ? 'markdown-preview'
            : 'code'
        : isImg
          ? cur === 'image'
            ? 'hex'
            : cur === 'hex' && !target.isBinary
              ? 'code'
              : 'image'
          : cur === 'code'
            ? 'hex'
            : 'code';
      setEditorViewModeByFile((prev) => ({ ...prev, [target.id]: next }));
      notify(`Switched ${target.name} to ${next.toUpperCase()} view`);
    },
    [files, focusedFile, getEffectiveViewMode, notify]
  );

  const handleApplyMergeResolved = useCallback(
    (fileId: string, resolvedContent: string) => {
      setFiles((prev) =>
        prev.map((f) => {
          if (f.id !== fileId) return f;
          const updated: WorkspaceFile = {
            ...f,
            content: resolvedContent,
            updatedAt: Date.now(),
            undoTree: pushUndoState(f.undoTree, resolvedContent, 'Resolved 3-Way Merge', 0),
          };
          void saveLocalFileRecord(updated);
          return updated;
        })
      );
      notify('Applied 3-Way Merge resolution locally');
    },
    [notify]
  );

  const handleUndo = useCallback((fileId: string) => {
    setFiles((prev) =>
      prev.map((file) => {
        if (file.id !== fileId) return file;
        const nextTree = stepUndo(file.undoTree);
        const node = nextTree.nodes[nextTree.currentId];
        if (!node || nextTree.currentId === file.undoTree.currentId) return file;
        const updated = { ...file, content: node.content, undoTree: nextTree };
        void saveLocalFileRecord(updated);
        return updated;
      })
    );
  }, []);

  const handleRedo = useCallback((fileId: string) => {
    setFiles((prev) =>
      prev.map((file) => {
        if (file.id !== fileId) return file;
        const nextTree = stepRedo(file.undoTree);
        const node = nextTree.nodes[nextTree.currentId];
        if (!node || nextTree.currentId === file.undoTree.currentId) return file;
        const updated = { ...file, content: node.content, undoTree: nextTree };
        void saveLocalFileRecord(updated);
        return updated;
      })
    );
  }, []);

  const handleJumpUndoNode = useCallback(
    (nodeId: number) => {
      if (!focusedFile) return;
      setFiles((prev) =>
        prev.map((file) => {
          if (file.id !== focusedFile.id) return file;
          const node = file.undoTree.nodes[nodeId];
          if (!node) return file;
          const updated = {
            ...file,
            content: node.content,
            undoTree: { ...file.undoTree, currentId: nodeId },
          };
          void saveLocalFileRecord(updated);
          return updated;
        })
      );
      setUndoTreeOpen(false);
    },
    [focusedFile]
  );

  const handleCreateFile = useCallback(
    (path: string) => {
      const clean = path.replace(/^\/+/, '').trim();
      if (!clean) return;
      const pathAudit = inspectClientPlatformPath(clean, 'windows');
      if (pathAudit.windowsReservedName) {
        notify(
          `Blocked filename "${pathAudit.windowsReservedName}": reserved device name on Windows (CON, NUL, PRN, AUX, COM1-9, LPT1-9).`
        );
        return;
      }
      if (pathAudit.warnings.length > 0) {
        notify(pathAudit.warnings[0]);
      }
      const existing = files.find((f) => f.path === clean);
      if (existing) {
        selectFile(existing.id);
        return;
      }
      const name = clean.split('/').pop() ?? clean;
      const newFile: WorkspaceFile = {
        id: `file-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        path: clean,
        name,
        content: '',
        savedContent: '',
        language: detectLanguage(clean, '', languages),
        encoding: 'UTF-8',
        eol: resolveDefaultEolForOs(settings.defaultEolPolicy),
        largeFileMode: false,
        readOnly: false,
        updatedAt: Date.now(),
        undoTree: createUndoTree('', 'Created local file'),
      };
      setFiles((prev) => [...prev, newFile].sort((a, b) => a.path.localeCompare(b.path)));
      void saveLocalFileRecord(newFile);
      selectFile(newFile.id);
    },
    [files, selectFile, languages, settings.defaultEolPolicy, notify]
  );

  const handleRenameFile = useCallback(
    (fileId: string, newPath: string) => {
      const clean = newPath.replace(/^\/+/, '').trim();
      if (!clean) return;
      const name = clean.split('/').pop() ?? clean;
      setFiles((prev) =>
        prev
          .map((file) => {
            if (file.id !== fileId) return file;
            const renamed: WorkspaceFile = {
              ...file,
              path: clean,
              name,
              language: detectLanguage(clean, file.content, languages),
              updatedAt: Date.now(),
            };
            void saveLocalFileRecord(renamed);
            return renamed;
          })
          .sort((a, b) => a.path.localeCompare(b.path))
      );
      notify(`Renamed file to ${clean}`);
    },
    [languages, notify]
  );

  const handleDeleteFile = useCallback((fileId: string) => {
    setFiles((prev) => {
      if (prev.length <= 1) return prev;
      return prev.filter((f) => f.id !== fileId);
    });
    setWorkbench((prev) => ({
      ...prev,
      groups: prev.groups.map((g) => closeTabInGroup(g, fileId, true)),
    }));
    void deleteLocalFileRecord(fileId);
  }, []);

  const handleImportLocalFiles = useCallback(
    (fileList: FileList) => {
      Array.from(fileList).forEach((rawFile) => {
        const lower = rawFile.name.toLowerCase();
        const isImg =
          rawFile.type.startsWith('image/') ||
          /\.(png|jpe?g|gif|webp|bmp|ico|avif)$/.test(lower);
        const isBin =
          isImg ||
          /\.(wasm|bin|exe|dll|so|dylib|pdf|zip|tar|gz|o|a|class|pyc)$/.test(lower);

        const reader = new FileReader();
        reader.onload = () => {
          const resultStr = typeof reader.result === 'string' ? reader.result : '';
          const isLarge = !isBin && resultStr.length > 500_000;
          const imported: WorkspaceFile = {
            id: `file-import-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            path: rawFile.name,
            name: rawFile.name,
            content: isBin ? '' : resultStr,
            savedContent: isBin ? '' : resultStr,
            language: detectLanguage(rawFile.name, isBin ? '' : resultStr, languages),
            encoding: 'UTF-8',
            eol: !isBin && resultStr.includes('\r\n') ? 'CRLF' : 'LF',
            largeFileMode: isLarge,
            readOnly: isBin,
            isBinary: isBin,
            mimeType: rawFile.type || undefined,
            binaryDataUrl: isBin ? resultStr : undefined,
            updatedAt: Date.now(),
            undoTree: createUndoTree(isBin ? '' : resultStr, 'Imported from local disk'),
          };
          setFiles((prev) => [...prev, imported]);
          if (isImg) {
            setEditorViewModeByFile((prev) => ({ ...prev, [imported.id]: 'image' }));
          } else if (isBin) {
            setEditorViewModeByFile((prev) => ({ ...prev, [imported.id]: 'hex' }));
          }
          void saveLocalFileRecord(imported);
          selectFile(imported.id);
          notify(
            isImg
              ? `Opened image ${rawFile.name} locally`
              : isBin
                ? `Opened binary ${rawFile.name} in Hex Viewer`
                : `Opened ${rawFile.name} locally`
          );
        };
        if (isBin) {
          reader.readAsDataURL(rawFile);
        } else {
          reader.readAsText(rawFile);
        }
      });
    },
    [selectFile, languages, notify]
  );

  const handleOpenLargeStressFile = useCallback(() => {
    const existing = files.find((f) => f.id === 'file-large-stress');
    if (existing) {
      selectFile(existing.id);
      return;
    }
    const stress = generateLargeStressFile(100_000);
    setFiles((prev) => [...prev, stress]);
    selectFile(stress.id);
    notify('Generated 100,000-line local buffer (Large File Mode)');
  }, [files, selectFile, notify]);

  const handleReplaceInFiles = useCallback(
    (query: SearchQuery, replacement: string, includeGlob: string, excludeGlob: string) => {
      if (!query.pattern) return;
      let totalReplacements = 0;
      let filesTouched = 0;

      setFiles((prev) =>
        prev.map((file) => {
          if (file.largeFileMode) return file;
          if (includeGlob.trim() && !matchGlobPattern(file.path, includeGlob)) return file;
          if (excludeGlob.trim() && matchGlobPattern(file.path, excludeGlob)) return file;

          const res = replaceInContent(file.content, query, replacement);
          if (res.count === 0) return file;

          totalReplacements += res.count;
          filesTouched += 1;
          const updated: WorkspaceFile = {
            ...file,
            content: res.content,
            updatedAt: Date.now(),
            undoTree: pushUndoState(
              file.undoTree,
              res.content,
              `Replace in files: ${query.pattern} -> ${replacement}`,
              0
            ),
          };
          void saveLocalFileRecord(updated);
          return updated;
        })
      );

      notify(
        totalReplacements > 0
          ? `Replaced ${totalReplacements} occurrence(s) across ${filesTouched} file(s)`
          : 'No matching occurrences found'
      );
    },
    [notify]
  );

  const handleDiscardFileChanges = useCallback(
    (fileId: string) => {
      const headFiles = commits[0]?.files ?? {};
      const target = files.find((f) => f.id === fileId);
      if (!target) return;
      const baseContent = headFiles[target.path] ?? target.savedContent;
      if (baseContent === target.content) {
        notify(`No uncommitted changes in ${target.name}`);
        return;
      }
      setFiles((prev) =>
        prev.map((file) => {
          if (file.id !== fileId) return file;
          const reverted: WorkspaceFile = {
            ...file,
            content: baseContent,
            savedContent: baseContent,
            updatedAt: Date.now(),
            undoTree: file.largeFileMode
              ? file.undoTree
              : pushUndoState(file.undoTree, baseContent, 'Git discard changes', 0),
          };
          void saveLocalFileRecord(reverted);
          return reverted;
        })
      );
      notify(`Discarded local changes in ${target.name}`);
    },
    [commits, files, notify]
  );

  const handleRegisterLanguageJsonc = useCallback(
    (rawJsonc: string): string | null => {
      const res = saveCustomLanguageFromJsonc(rawJsonc, languages);
      if (res.error || !res.languages || !res.added) {
        return res.error ?? 'Invalid language definition';
      }
      setLanguages(res.languages);
      setFiles((prev) =>
        prev.map((f) => ({
          ...f,
          language: detectLanguage(f.path, f.content, res.languages!),
        }))
      );
      notify(`Registered ${res.added.displayName} locally without recompiling`);
      return null;
    },
    [languages, notify]
  );

  const handleRenameSymbolWorkspace = useCallback(
    (oldName: string, newName: string) => {
      let totalCount = 0;
      let touchedFiles = 0;
      setFiles((prev) =>
        prev.map((file) => {
          if (file.largeFileMode) return file;
          const res = renameSymbolInContent(file.content, oldName, newName);
          if (res.replacements === 0) return file;
          totalCount += res.replacements;
          touchedFiles += 1;
          const updated: WorkspaceFile = {
            ...file,
            content: res.content,
            updatedAt: Date.now(),
            undoTree: pushUndoState(
              file.undoTree,
              res.content,
              `Rename ${oldName} -> ${newName}`,
              0
            ),
          };
          void saveLocalFileRecord(updated);
          return updated;
        })
      );
      notify(
        `Renamed ${oldName} to ${newName} (${totalCount} edits across ${touchedFiles} file(s))`
      );
    },
    [notify]
  );

  const handlePatchSettings = useCallback((patch: Partial<EditorSettings>) => {
    setSettings((prev) => {
      const next: EditorSettings = { ...prev, ...patch, telemetry: false };
      const formatted = formatSettingsAsJsonc(next);
      setSettingsRawJsonc(formatted);
      setSettingsError(null);
      persistLocalSettings(formatted);
      return next;
    });
  }, []);

  const handleUpdateSettingsJsonc = useCallback((raw: string) => {
    setSettingsRawJsonc(raw);
    const res = persistLocalSettings(raw);
    if (res.error || !res.settings) {
      setSettingsError(res.error ?? 'Invalid JSONC');
    } else {
      setSettingsError(null);
      setSettings(res.settings);
    }
  }, []);

  const zoomEditor = useCallback(
    (delta: 1 | -1 | 0) => {
      const nextSize = delta === 0 ? 14 : Math.max(11, Math.min(22, settings.fontSize + delta));
      handlePatchSettings({ fontSize: nextSize });
      notify(`Editor font size: ${nextSize}px`);
    },
    [settings.fontSize, handlePatchSettings, notify]
  );

  const cycleTheme = useCallback(() => {
    const order: ThemeMode[] = ['dark', 'light', 'system'];
    const next = order[(order.indexOf(settings.theme) + 1) % order.length];
    handlePatchSettings({ theme: next });
  }, [settings.theme, handlePatchSettings]);

  const toggleEol = useCallback(() => {
    if (!focusedFile) return;
    const nextEol = focusedFile.eol === 'LF' ? 'CRLF' : 'LF';
    setFiles((prev) =>
      prev.map((f) => {
        if (f.id !== focusedFile.id) return f;
        const updated = { ...f, eol: nextEol as 'LF' | 'CRLF' };
        void saveLocalFileRecord(updated);
        return updated;
      })
    );
  }, [focusedFile]);

  const cycleKeymap = useCallback(() => {
    const order: KeymapMode[] = ['standard', 'vim', 'emacs'];
    const next = order[(order.indexOf(settings.keymapMode) + 1) % order.length];
    if (next === 'vim') setVimMode('NORMAL');
    handlePatchSettings({ keymapMode: next });
    notify(`Keybindings switched to ${next.toUpperCase()}`);
  }, [settings.keymapMode, handlePatchSettings, notify]);

  const applyProfile = useCallback(
    (profileId: string) => {
      const target = workbench.profiles.find((p) => p.id === profileId);
      if (!target) return;
      setWorkbench((prev) => ({
        ...prev,
        activeProfileId: target.id,
        monolithMode: target.monolithMode,
        centeredLayout: target.centeredLayout,
      }));
      handlePatchSettings({
        keymapMode: target.keymapMode,
        fontSize: target.fontSize,
        wordWrap: target.wordWrap,
        minimap: target.minimap,
      });
      notify(`Activated local profile: ${target.name}`);
    },
    [workbench.profiles, handlePatchSettings, notify]
  );

  const cycleProfile = useCallback(() => {
    const idx = workbench.profiles.findIndex((p) => p.id === workbench.activeProfileId);
    const next = workbench.profiles[(idx + 1) % workbench.profiles.length];
    if (next) applyProfile(next.id);
  }, [workbench.profiles, workbench.activeProfileId, applyProfile]);

  const createLocalProfile = useCallback(
    (name: string) => {
      const id = `profile-${Date.now()}`;
      setWorkbench((prev) => ({
        ...prev,
        activeProfileId: id,
        profiles: [
          ...prev.profiles,
          {
            id,
            name,
            keymapMode: settings.keymapMode,
            fontSize: settings.fontSize,
            monolithMode: prev.monolithMode,
            centeredLayout: prev.centeredLayout,
            wordWrap: settings.wordWrap,
            minimap: settings.minimap,
          },
        ],
      }));
      notify(`Saved local profile "${name}"`);
    },
    [settings, notify]
  );

  const toggleFullScreen = useCallback(() => {
    if (!document.fullscreenElement) {
      void document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      void document.exitFullscreen?.().catch(() => {});
    }
  }, []);

  const handleCommitLocal = useCallback(
    (stagedPaths: string[], message: string) => {
      const next = createLocalCommit(commits, files, stagedPaths, message);
      if (next[0]) next[0].branch = gitRepo.currentBranch;
      persistLocalGitCommits(next);
      setCommits(next);
      const newSha = next[0]?.sha ?? '';
      setGitRepo((prev) => ({
        ...prev,
        branches: { ...prev.branches, [prev.currentBranch]: newSha },
        stagedPaths: prev.stagedPaths.filter((p) => !stagedPaths.includes(p)),
        commitMessageHistory: [
          message.trim() || 'Local commit',
          ...prev.commitMessageHistory.filter((m) => m !== (message.trim() || 'Local commit')),
        ].slice(0, 20),
      }));
      notify(`Committed ${stagedPaths.length} file(s) locally (${newSha})`);
    },
    [commits, files, gitRepo.currentBranch, notify]
  );

  const handleGitStageFile = useCallback((path: string) => {
    setGitRepo((prev) =>
      prev.stagedPaths.includes(path)
        ? prev
        : { ...prev, stagedPaths: [...prev.stagedPaths, path] }
    );
  }, []);

  const handleGitUnstageFile = useCallback((path: string) => {
    setGitRepo((prev) => ({
      ...prev,
      stagedPaths: prev.stagedPaths.filter((p) => p !== path),
    }));
  }, []);

  const handleGitStageAll = useCallback((paths: string[]) => {
    setGitRepo((prev) => ({
      ...prev,
      stagedPaths: Array.from(new Set([...prev.stagedPaths, ...paths])),
    }));
  }, []);

  const handleGitUnstageAll = useCallback(() => {
    setGitRepo((prev) => ({ ...prev, stagedPaths: [] }));
  }, []);

  const handleGitCommit = useCallback(
    (message: string, amend: boolean) => {
      if (amend && commits.length > 0) {
        const head = commits[0];
        const nextFiles = { ...head.files };
        for (const p of gitRepo.stagedPaths) {
          const f = files.find((item) => item.path === p);
          if (f) nextFiles[p] = f.content;
        }
        const amendedSha = `${Math.random().toString(16).slice(2, 9)}`;
        const amended: LocalGitCommit = {
          ...head,
          sha: amendedSha,
          message: message.trim() || head.message,
          timestamp: Date.now(),
          branch: gitRepo.currentBranch,
          files: nextFiles,
        };
        const nextCommits = [amended, ...commits.slice(1)];
        persistLocalGitCommits(nextCommits);
        setCommits(nextCommits);
        setGitRepo((prev) => ({
          ...prev,
          branches: { ...prev.branches, [prev.currentBranch]: amendedSha },
          stagedPaths: [],
          commitMessageHistory: [
            amended.message,
            ...prev.commitMessageHistory.filter((m) => m !== amended.message),
          ].slice(0, 20),
        }));
        notify(`Amended HEAD commit (${amendedSha})`);
        return;
      }
      if (gitRepo.stagedPaths.length === 0) {
        notify('Stage at least one file before committing');
        return;
      }
      handleCommitLocal(gitRepo.stagedPaths, message);
    },
    [commits, files, gitRepo.currentBranch, gitRepo.stagedPaths, handleCommitLocal, notify]
  );

  const handleGitCreateBranch = useCallback(
    (name: string) => {
      if (gitRepo.branches[name]) {
        notify(`Branch '${name}' already exists`);
        return;
      }
      const headSha = gitRepo.branches[gitRepo.currentBranch] ?? commits[0]?.sha ?? 'initial';
      setGitRepo((prev) => ({
        ...prev,
        currentBranch: name,
        branches: { ...prev.branches, [name]: headSha },
      }));
      notify(`Created and switched to branch '${name}'`);
    },
    [commits, gitRepo.branches, gitRepo.currentBranch, notify]
  );

  const handleGitCheckoutBranch = useCallback(
    (name: string) => {
      const targetSha = gitRepo.branches[name];
      if (!targetSha) return;
      const targetCommit = commits.find((c) => c.sha === targetSha);
      if (targetCommit) {
        for (const [path, content] of Object.entries(targetCommit.files)) {
          const match = files.find((f) => f.path === path);
          if (match && match.content !== content) {
            updateFileContent(match.id, content, `Git checkout ${name}`, 0);
          }
        }
      }
      setGitRepo((prev) => ({ ...prev, currentBranch: name, stagedPaths: [] }));
      notify(`Checked out local branch '${name}'`);
    },
    [commits, files, gitRepo.branches, notify, updateFileContent]
  );

  const handleGitDeleteBranch = useCallback(
    (name: string) => {
      if (name === gitRepo.currentBranch) {
        notify('Cannot delete the currently active branch');
        return;
      }
      setGitRepo((prev) => {
        const nextBranches = { ...prev.branches };
        delete nextBranches[name];
        return { ...prev, branches: nextBranches };
      });
      notify(`Deleted local branch '${name}'`);
    },
    [gitRepo.currentBranch, notify]
  );

  const handleGitCreateTag = useCallback(
    (name: string, message?: string) => {
      const headSha = gitRepo.branches[gitRepo.currentBranch] ?? commits[0]?.sha ?? 'HEAD';
      setGitRepo((prev) => ({
        ...prev,
        tags: [
          { name, sha: headSha, message, createdAt: Date.now() },
          ...prev.tags.filter((t) => t.name !== name),
        ],
      }));
      notify(`Tagged ${headSha.slice(0, 7)} as '${name}'`);
    },
    [commits, gitRepo.branches, gitRepo.currentBranch, notify]
  );

  const handleGitStashPush = useCallback(
    (message: string) => {
      const headSha = gitRepo.branches[gitRepo.currentBranch] ?? commits[0]?.sha;
      const headCommit = commits.find((c) => c.sha === headSha) ?? commits[0];
      const headFiles = headCommit?.files ?? {};
      const stashedFiles: Record<string, string> = {};
      for (const f of files) {
        if (!f.largeFileMode && headFiles[f.path] !== f.content) {
          stashedFiles[f.path] = f.content;
          if (headFiles[f.path] !== undefined) {
            updateFileContent(f.id, headFiles[f.path], 'Git stash push', 0);
          }
        }
      }
      if (Object.keys(stashedFiles).length === 0) {
        notify('No local changes to stash');
        return;
      }
      setGitRepo((prev) => ({
        ...prev,
        stagedPaths: [],
        stashes: [
          {
            id: `stash-${Date.now()}`,
            message,
            branch: prev.currentBranch,
            timestamp: Date.now(),
            files: stashedFiles,
          },
          ...prev.stashes,
        ],
      }));
      notify(`Stashed ${Object.keys(stashedFiles).length} modified file(s) locally`);
    },
    [commits, files, gitRepo.branches, gitRepo.currentBranch, notify, updateFileContent]
  );

  const handleGitStashPop = useCallback(
    (stashId: string) => {
      const stash = gitRepo.stashes.find((s) => s.id === stashId);
      if (!stash) return;
      for (const [path, content] of Object.entries(stash.files)) {
        const match = files.find((f) => f.path === path);
        if (match) {
          updateFileContent(match.id, content, `Git stash pop (${stash.message})`, 0);
        }
      }
      setGitRepo((prev) => ({
        ...prev,
        stashes: prev.stashes.filter((s) => s.id !== stashId),
      }));
      notify(`Popped stash: ${stash.message}`);
    },
    [files, gitRepo.stashes, notify, updateFileContent]
  );

  const handleGitStashDrop = useCallback(
    (stashId: string) => {
      setGitRepo((prev) => ({
        ...prev,
        stashes: prev.stashes.filter((s) => s.id !== stashId),
      }));
      notify('Dropped local stash entry');
    },
    [notify]
  );

  const applyCommitMerge = useCallback(
    (sourceLabel: string, sourceFiles: Record<string, string>, opName: string) => {
      let conflictCount = 0;
      let mergedCount = 0;
      for (const [path, incomingContent] of Object.entries(sourceFiles)) {
        const match = files.find((f) => f.path === path);
        if (!match || match.content === incomingContent) continue;
        const merged = mergeFileContents(
          `HEAD (${gitRepo.currentBranch})`,
          match.content,
          sourceLabel,
          incomingContent
        );
        updateFileContent(match.id, merged.content, `Git ${opName} ${sourceLabel}`, 0);
        mergedCount += 1;
        if (merged.hasConflict) conflictCount += 1;
      }
      if (conflictCount > 0) {
        notify(`${opName} produced ${conflictCount} conflict(s) — open 3-Way Merge Editor to resolve`);
        setMergeModalOpen(true);
      } else {
        notify(`${opName} from '${sourceLabel}' applied cleanly (${mergedCount} file(s))`);
      }
    },
    [files, gitRepo.currentBranch, notify, updateFileContent]
  );

  const handleGitMergeBranch = useCallback(
    (branchName: string) => {
      const targetSha = gitRepo.branches[branchName];
      const targetCommit = commits.find((c) => c.sha === targetSha);
      if (!targetCommit) return;
      applyCommitMerge(branchName, targetCommit.files, 'merge');
    },
    [applyCommitMerge, commits, gitRepo.branches]
  );

  const handleGitRebaseBranch = useCallback(
    (branchName: string) => {
      const targetSha = gitRepo.branches[branchName];
      const targetCommit = commits.find((c) => c.sha === targetSha);
      if (!targetCommit) return;
      applyCommitMerge(branchName, targetCommit.files, 'rebase');
    },
    [applyCommitMerge, commits, gitRepo.branches]
  );

  const handleGitCherryPick = useCallback(
    (sha: string) => {
      const targetCommit = commits.find((c) => c.sha === sha);
      if (!targetCommit) return;
      applyCommitMerge(sha.slice(0, 7), targetCommit.files, 'cherry-pick');
    },
    [applyCommitMerge, commits]
  );

  const handleGitSync = useCallback(
    (action: 'fetch' | 'pull' | 'push' | 'sync') => {
      const headSha = gitRepo.branches[gitRepo.currentBranch] ?? commits[0]?.sha ?? 'HEAD';
      setGitRepo((prev) => ({
        ...prev,
        remoteBranches:
          action === 'push' || action === 'sync'
            ? { ...prev.remoteBranches, [prev.currentBranch]: headSha }
            : prev.remoteBranches,
        lastSyncAt: Date.now(),
      }));
      notify(
        `Local Git CLI ${action} completed for '${gitRepo.currentBranch}' (${gitRepo.remoteUrl})`
      );
    },
    [commits, gitRepo.branches, gitRepo.currentBranch, gitRepo.remoteUrl, notify]
  );

  const handleGitInitRepo = useCallback(() => {
    setGitRepo((prev) => ({ ...prev, initialized: true }));
    notify('Initialized local Git repository');
  }, [notify]);

  const handleGitCloneRepo = useCallback(
    (url: string) => {
      setGitRepo((prev) => ({ ...prev, initialized: true, remoteUrl: url }));
      notify(`Cloned local remote '${url}' into workspace`);
    },
    [notify]
  );

  const handleOpenSearchEditor = useCallback(
    (initialPattern?: string) => {
      if (initialPattern !== undefined) setSearchEditorPattern(initialPattern);
      openSpecialTab('__special__:search-editor');
    },
    [openSpecialTab]
  );

  const handleInspectHierarchySymbol = useCallback(
    (symbol: string) => {
      const clean = symbol.trim();
      if (!clean) return;
      setCallHierarchy(computeCallHierarchy(files, clean));
      setTypeHierarchy(computeTypeHierarchy(files, clean));
      setWorkbench((p) => ({
        ...p,
        monolithMode: false,
        secondarySidebarOpen: true,
        secondaryView: 'hierarchy',
      }));
    },
    [files]
  );

  const handleSendToTerminal = useCallback((text: string) => {
    setBottomTab('terminal');
    setTerminalCommandRequest({ text, token: Date.now() + Math.random() });
  }, []);

  const handleRunActiveFile = useCallback(
    (fileId?: string) => {
      if (!workbench.workspaceTrusted) {
        setTrustModalOpen(true);
        notify('Restricted Mode: Trust workspace to run code');
        return;
      }
      const target = files.find((f) => f.id === (fileId ?? focusedFile?.id));
      if (!target) {
        notify('No active code file to run');
        return;
      }
      if (target.isBinary) {
        notify(`Cannot execute binary file: ${target.name}`);
        return;
      }
      const isMd =
        target.language === 'markdown' ||
        target.name.toLowerCase().endsWith('.md') ||
        target.name.toLowerCase().endsWith('.markdown');
      if (isMd) {
        setEditorViewModeByFile((prev) => ({ ...prev, [target.id]: 'markdown-split' }));
        notify(`Opened live preview for ${target.name}`);
        return;
      }
      const activeRemote = remoteData.activeTarget;
      const wslDistro =
        activeRemote.kind === 'wsl' ? activeRemote.label.replace(/^WSL:\s*/i, '') : undefined;
      const cmd = getRunCommandForFile(target, undefined, wslDistro);
      setBottomTab('terminal');
      setTerminalCommandRequest({ text: cmd, token: Date.now() + Math.random() });
      appendLog('Tasks', 'INFO', `Executed \`${cmd}\``);
      if (settings.audioCues) {
        playAudioCue('taskDone');
      }
      notify(wslDistro ? `Running ${target.name} in WSL (${wslDistro})` : `Running ${target.name}`);
    },
    [
      workbench.workspaceTrusted,
      files,
      focusedFile,
      remoteData.activeTarget,
      settings.audioCues,
      appendLog,
      notify,
    ]
  );

  const handleJumpToFilePathLine = useCallback(
    (filePath: string, line: number, col = 0) => {
      const normalized = filePath.replace(/^\.\//, '');
      const match = files.find(
        (f) => f.path === normalized || f.path.endsWith(`/${normalized}`) || f.name === normalized
      );
      if (match) {
        selectFile(match.id, line, col);
        notify(`Opened ${match.path}:${line + 1}`);
      } else {
        notify(`File not found in workspace: ${filePath}`);
      }
    },
    [files, notify, selectFile]
  );

  const handleTerminalCommitAll = useCallback(
    (message: string) => {
      const headFiles = commits[0]?.files ?? {};
      const changedPaths = files
        .filter((f) => !f.largeFileMode && headFiles[f.path] !== f.content)
        .map((f) => f.path);
      if (changedPaths.length === 0) {
        notify('Working tree clean — nothing to commit');
        return;
      }
      handleCommitLocal(changedPaths, message);
    },
    [commits, files, handleCommitLocal, notify]
  );

  const handleTogglePluginEnabled = useCallback((id: string) => {
    setPlugins((prev) => {
      const next = prev.map((p) => (p.id === id ? { ...p, enabled: !p.enabled } : p));
      persistLocalPlugins(next);
      return next;
    });
  }, []);

  const handleTogglePluginCap = useCallback(
    (id: string, cap: 'readWorkspace' | 'writeBuffers' | 'registerCommands') => {
      setPlugins((prev) => {
        const next = prev.map((p) =>
          p.id === id
            ? { ...p, capabilities: { ...p.capabilities, [cap]: !p.capabilities[cap] } }
            : p
        );
        persistLocalPlugins(next);
        return next;
      });
    },
    []
  );

  const handleRunPlugin = useCallback(
    (plugin: WasmPluginItem) => {
      if (!workbench.workspaceTrusted) {
        notify('Blocked in Restricted Mode — trust workspace to run WASM plugins');
        setTrustModalOpen(true);
        return;
      }
      if (!focusedFile) return;
      const res = executeSandboxedPlugin(plugin, focusedFile);
      if (res.nextContent !== undefined && res.nextContent !== focusedFile.content) {
        updateFileContent(focusedFile.id, res.nextContent, `Plugin: ${plugin.name}`, 0);
      }
      notify(res.message);
    },
    [workbench.workspaceTrusted, focusedFile, updateFileContent, notify]
  );

  const handleInstallPlugin = useCallback((plugin: WasmPluginItem) => {
    setPlugins((prev) => {
      if (prev.some((p) => p.id === plugin.id)) return prev;
      const next = [...prev, plugin];
      persistLocalPlugins(next);
      return next;
    });
  }, []);

  const handleUpdatePlugin = useCallback(
    (pluginId: string, nextVersion: string) => {
      setPlugins((prev) => {
        const next = prev.map((p) =>
          p.id === pluginId ? { ...p, version: nextVersion, latestVersion: nextVersion } : p
        );
        persistLocalPlugins(next);
        return next;
      });
      notify(`Updated extension ${pluginId} to v${nextVersion}`);
    },
    [notify]
  );

  const handleUninstallPlugin = useCallback(
    (pluginId: string) => {
      setPlugins((prev) => {
        const next = prev.filter((p) => p.id !== pluginId);
        persistLocalPlugins(next);
        return next;
      });
      notify(`Uninstalled extension ${pluginId}`);
    },
    [notify]
  );

  const handleUpdatePluginSetting = useCallback(
    (pluginId: string, key: string, value: string | boolean) => {
      setPlugins((prev) => {
        const next = prev.map((p) =>
          p.id === pluginId
            ? {
                ...p,
                extensionSettings: { ...(p.extensionSettings ?? {}), [key]: value },
              }
            : p
        );
        persistLocalPlugins(next);
        return next;
      });
    },
    []
  );

  const handleSelectProfile = useCallback(
    (profileId: string) => {
      const target = workbench.profiles.find((p) => p.id === profileId);
      if (!target) return;
      setWorkbench((prev) => ({
        ...prev,
        activeProfileId: target.id,
        monolithMode: target.monolithMode,
        centeredLayout: target.centeredLayout,
      }));
      handlePatchSettings({
        keymapMode: target.keymapMode,
        fontSize: target.fontSize,
        wordWrap: target.wordWrap,
        minimap: target.minimap,
      });
      notify(`Activated profile "${target.name}"`);
    },
    [workbench.profiles, handlePatchSettings, notify]
  );

  const handleRestoreSyncBundle = useCallback(
    (payload: { settings: EditorSettings; themeTokens: MonochromeThemeTokens }) => {
      const jsonc = formatSettingsAsJsonc(payload.settings);
      setSettings(payload.settings);
      persistLocalSettings(jsonc);
      setSettingsRawJsonc(jsonc);
      setThemeTokens(payload.themeTokens);
      persistThemeTokens(payload.themeTokens);
    },
    []
  );

  const handleSyncToLocalGit = useCallback(
    (settingsSnapshotJsonc: string) => {
      const syncPath = '.return/settings-sync.jsonc';
      const existing = files.find((f) => f.path === syncPath);
      if (existing) {
        updateFileContent(existing.id, settingsSnapshotJsonc, 'Local Git Settings Sync', 0);
      } else {
        handleCreateFile(syncPath);
      }
      handleCommitLocal([syncPath], `sync: local settings snapshot (${settings.locale})`);
      notify(`Committed ${syncPath} to local Git repository`);
    },
    [files, updateFileContent, handleCreateFile, handleCommitLocal, settings.locale, notify]
  );

  const handleRunCliSimulation = useCallback(
    (cmdLine: string) => {
      const tokens = cmdLine.trim().split(/\s+/).filter(Boolean);
      const args = tokens[0] === 'return' ? tokens.slice(1) : tokens;
      if (args.includes('--diff')) {
        const idx = args.indexOf('--diff');
        const leftName = args[idx + 1];
        const target =
          files.find((f) => f.path === leftName || f.name === leftName) ?? focusedFile;
        if (target) {
          setDiffTargetFileId(target.id);
          notify(`return-cli --diff opened Proposal A monochrome diff for ${target.path}`);
        }
        return;
      }
      if (args.includes('--install-extension')) {
        const idx = args.indexOf('--install-extension');
        const extId = args[idx + 1] ?? 'local.cli-ext';
        openPanelOrActivity('plugins');
        notify(`return-cli --install-extension ${extId} — opened Extensions view`);
        return;
      }
      if (args.includes('--profile')) {
        const idx = args.indexOf('--profile');
        const profName = (args[idx + 1] ?? '').toLowerCase();
        const found = workbench.profiles.find((p) => p.name.toLowerCase().includes(profName));
        if (found) handleSelectProfile(found.id);
      }
      const gotoIdx = args.indexOf('--goto');
      const rawTarget =
        gotoIdx !== -1
          ? args[gotoIdx + 1]
          : args.find((a) => !a.startsWith('-')) ?? '';
      if (rawTarget && rawTarget !== '.') {
        const m = /^(.+?)(?::(\d+))?(?::(\d+))?$/.exec(rawTarget);
        const pathPart = m?.[1] ?? rawTarget;
        const lineNum = m?.[2] ? Math.max(0, Number(m[2]) - 1) : 0;
        const colNum = m?.[3] ? Math.max(0, Number(m[3]) - 1) : 0;
        const matched =
          files.find((f) => f.path === pathPart || f.path.endsWith(`/${pathPart}`) || f.name === pathPart);
        if (matched) {
          selectFile(matched.id, lineNum, colNum);
          notify(
            `return-cli opened ${matched.path}:${lineNum + 1}:${colNum + 1}${
              args.includes('--wait') ? ' (--wait active)' : ''
            }`
          );
          return;
        }
      }
      notify(`return-cli executed: ${cmdLine}`);
    },
    [files, focusedFile, workbench.profiles, openPanelOrActivity, handleSelectProfile, selectFile, notify]
  );

  const handleUpdateThemeTokens = useCallback((next: MonochromeThemeTokens) => {
    setThemeTokens(next);
    persistThemeTokens(next);
  }, []);

  const handleResetThemeTokens = useCallback(() => {
    setThemeTokens(DEFAULT_THEME_TOKENS);
    persistThemeTokens(DEFAULT_THEME_TOKENS);
    notify('Restored default monochrome theme tokens');
  }, [notify]);

  const handleToggleBreakpoint = useCallback((fileId: string, lineIdx: number) => {
    setBreakpointsByFile((prev) => {
      const current = prev[fileId] ?? [];
      const exists = current.includes(lineIdx);
      const nextList = exists
        ? current.filter((l) => l !== lineIdx)
        : [...current, lineIdx].sort((a, b) => a - b);
      return { ...prev, [fileId]: nextList };
    });
  }, []);

  const flatBreakpoints = useMemo(() => {
    const out: Array<{ fileId: string; filePath: string; line: number }> = [];
    for (const [fileId, lineList] of Object.entries(breakpointsByFile)) {
      const f = files.find((item) => item.id === fileId);
      if (!f) continue;
      for (const line of lineList) {
        out.push({ fileId, filePath: f.path, line });
      }
    }
    return out;
  }, [breakpointsByFile, files]);

  const allDapBreakpoints = useMemo<DapBreakpointEntry[]>(() => {
    const lineEntries: DapBreakpointEntry[] = flatBreakpoints.map((bp) => {
      const id = `line-${bp.fileId}-${bp.line}`;
      return {
        id,
        kind: 'line',
        enabled: !disabledLineBpKeys[id],
        fileId: bp.fileId,
        filePath: bp.filePath,
        line: bp.line,
      };
    });
    return [...lineEntries, ...extraDapBreakpoints];
  }, [flatBreakpoints, disabledLineBpKeys, extraDapBreakpoints]);

  const buildDebugFrameVars = useCallback(
    (file: WorkspaceFile, lineIdx: number, adapterLabel = 'CodeLLDB (Rust)') => {
      const lines = file.content.split('\n');
      const text = lines[lineIdx] ?? '';
      const trimmed = text.trim();
      const vars: Array<{
        name: string;
        value: string;
        type: string;
        scope?: 'Local' | 'Global';
      }> = [
        { name: 'file', value: `"${file.name}"`, type: '&str', scope: 'Local' },
        { name: 'line_idx', value: String(lineIdx + 1), type: 'usize', scope: 'Local' },
        {
          name: 'line_bytes',
          value: String(new TextEncoder().encode(text).length),
          type: 'usize',
          scope: 'Local',
        },
        { name: 'eol', value: `"${file.eol}"`, type: 'LineEnding', scope: 'Local' },
        { name: 'total_lines', value: String(lines.length), type: 'usize', scope: 'Global' },
        { name: 'adapter', value: `"${adapterLabel}"`, type: '&str', scope: 'Global' },
      ];
      // Extract local variable binding name from current or previous line for rich inline values
      const bindMatch =
        /(?:let\s+(?:mut\s+)?|const\s+|var\s+|([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*)([a-zA-Z_][a-zA-Z0-9_]*)/.exec(
          trimmed
        );
      if (bindMatch) {
        const sym = bindMatch[2] || bindMatch[1];
        if (sym && !vars.some((v) => v.name === sym)) {
          vars.unshift({
            name: sym,
            value: String((lineIdx + 1) * 4),
            type: file.language === 'python' ? 'int' : file.language === 'rust' ? 'usize' : 'number',
            scope: 'Local',
          });
        }
      }
      return vars;
    },
    []
  );

  const handleUpdateLaunchJson = useCallback((raw: string) => {
    setLaunchJsonRaw(raw);
    persistLaunchJsonRaw(raw);
  }, []);

  const handleUpdateTasksJson = useCallback((raw: string) => {
    setTasksJsonRaw(raw);
    persistTasksJsonRaw(raw);
  }, []);

  const handleTriggerRunBuildTask = useCallback(() => {
    if (!workbench.workspaceTrusted) {
      notify('Blocked in Restricted Mode — trust workspace to run build tasks');
      setTrustModalOpen(true);
      return;
    }
    setBottomTab('tasks');
    setRunBuildToken((t) => t + 1);
  }, [workbench.workspaceTrusted, notify]);

  const handleOpenDocumentLink = useCallback(
    (target: string, kind: 'url' | 'import' | 'include' | 'mod') => {
      if (kind === 'url') {
        notify(`Document Link (${target}) — local preview does not open external popups`);
        return;
      }
      const cleaned = target.replace(/^\.\//, '').replace(/^\.\.\//, '').replace(/\.[^.]+$/, '');
      const matched =
        files.find((f) => f.path === target || f.path.endsWith(`/${target}`)) ??
        files.find(
          (f) =>
            f.path.includes(cleaned) ||
            f.name.replace(/\.[^.]+$/, '').toLowerCase() === cleaned.toLowerCase()
        );
      if (matched) {
        selectFile(matched.id, 0, 0);
        notify(`LSP Document Link → ${matched.path}`);
      } else {
        notify(`Unresolved local link target: ${target}`);
      }
    },
    [files, selectFile, notify]
  );

  const handleLaunchDebugConfig = useCallback(
    (requestedConfigName?: string) => {
      if (!workbench.workspaceTrusted) {
        notify('Blocked in Restricted Mode — trust workspace to start DAP debugging');
        setTrustModalOpen(true);
        return;
      }
      const configName = requestedConfigName || selectedLaunchName;
      const parsed = parseLaunchJson(launchJsonRaw);
      const launchData = parsed.data;
      const compound = launchData?.compounds.find((c) => c.name === configName);
      const primaryConfig = compound
        ? launchData?.configurations.find((c) => c.name === compound.configurations[0])
        : launchData?.configurations.find((c) => c.name === configName) ??
          launchData?.configurations[0];

      const adapterLabel = compound
        ? `Compound (${compound.configurations.length} sessions)`
        : getAdapterLabel(primaryConfig?.type ?? 'lldb');

      const enabledLineBp = allDapBreakpoints.find(
        (bp) => bp.enabled && bp.kind !== 'function' && bp.kind !== 'data' && bp.fileId
      );
      const targetFile =
        (enabledLineBp?.fileId ? files.find((f) => f.id === enabledLineBp.fileId) : null) ??
        focusedFile;
      if (!targetFile) return;

      const startLine =
        enabledLineBp && enabledLineBp.line !== undefined
          ? enabledLineBp.line
          : Math.max(0, cursor.line);
      const vars = buildDebugFrameVars(targetFile, startLine, adapterLabel);
      const now = Date.now();
      const consoleEntries: NonNullable<DapState['consoleEntries']> = [
        {
          id: `dap-boot-${now}`,
          kind: 'system',
          text: `DAP initialize → ${adapterLabel} (${primaryConfig?.name ?? configName})`,
          timestamp: now,
        },
      ];
      if (compound) {
        consoleEntries.push({
          id: `dap-compound-${now}`,
          kind: 'system',
          text: `Compound launch active: ${compound.configurations.join(' + ')}`,
          timestamp: now,
        });
      }
      // Emit any active logpoint at entry line
      for (const bp of allDapBreakpoints) {
        if (
          bp.enabled &&
          bp.kind === 'logpoint' &&
          bp.logMessage &&
          bp.filePath === targetFile.path &&
          bp.line === startLine
        ) {
          consoleEntries.push({
            id: `dap-log-${now}-${bp.id}`,
            kind: 'logpoint',
            text: `[logpoint ${targetFile.name}:${startLine + 1}] ${interpolateLogpointMessage(
              bp.logMessage,
              vars
            )}`,
            timestamp: now,
          });
        }
      }

      const loadedScripts = files
        .filter((f) => !f.largeFileMode)
        .slice(0, 10)
        .map((f) => ({
          fileId: f.id,
          path: f.path,
          language: f.language,
        }));

      setSelectedLaunchName(configName);
      setDapState({
        running: true,
        paused: true,
        adapterName: adapterLabel,
        launchConfigName: configName,
        activeFrameId: 1,
        activeFilePath: targetFile.path,
        activeLine: startLine,
        stackFrames: [
          { id: 1, name: 'main', filePath: targetFile.path, line: startLine },
          {
            id: 2,
            name: 'return_core::Buffer::dispatch_event',
            filePath:
              files.find((f) => f.path.endsWith('buffer.rs'))?.path ?? targetFile.path,
            line: Math.max(0, startLine > 4 ? startLine - 4 : 4),
          },
          {
            id: 3,
            name: 'return_dap::DapSession::poll_frame',
            filePath: targetFile.path,
            line: 0,
          },
        ],
        variables: vars,
        loadedScripts,
        consoleEntries,
      });
      setBottomTab('debug');
      selectFile(targetFile.id, startLine);
      notify(`DAP (${adapterLabel}) paused at ${targetFile.name}:${startLine + 1}`);
    },
    [
      workbench.workspaceTrusted,
      selectedLaunchName,
      launchJsonRaw,
      allDapBreakpoints,
      files,
      focusedFile,
      cursor.line,
      buildDebugFrameVars,
      selectFile,
      notify,
    ]
  );

  const handleStartDebug = useCallback(() => {
    handleLaunchDebugConfig(selectedLaunchName);
  }, [handleLaunchDebugConfig, selectedLaunchName]);

  const handleContinueDebug = useCallback(() => {
    if (!dapState.running || !dapState.activeFilePath || dapState.activeLine === null) return;
    const currentFile = files.find((f) => f.path === dapState.activeFilePath);
    if (!currentFile) return;

    // Look for the next enabled breakpoint after current line in the same file
    const nextBp = allDapBreakpoints
      .filter(
        (bp) =>
          bp.enabled &&
          bp.filePath === currentFile.path &&
          bp.line !== undefined &&
          bp.line > dapState.activeLine!
      )
      .sort((a, b) => (a.line ?? 0) - (b.line ?? 0))[0];

    if (nextBp && nextBp.line !== undefined) {
      const nextVars = buildDebugFrameVars(
        currentFile,
        nextBp.line,
        dapState.adapterName ?? 'CodeLLDB (Rust)'
      );
      if (nextBp.kind === 'conditional' && nextBp.condition) {
        const evalCond = evaluateDebugExpression(nextBp.condition, nextVars);
        if (evalCond.value === 'false' || evalCond.value === '0') {
          setDapState((prev) => ({
            ...prev,
            paused: false,
            consoleEntries: [
              ...(prev.consoleEntries ?? []),
              {
                id: `cond-skip-${Date.now()}`,
                kind: 'system',
                text: `Condition "${nextBp.condition}" evaluated false at :${nextBp.line! + 1} — continuing`,
                timestamp: Date.now(),
              },
            ],
          }));
          notify(`Conditional breakpoint false — running`);
          return;
        }
      }
      const extraEntry =
        nextBp.kind === 'logpoint' && nextBp.logMessage
          ? [
              {
                id: `lp-${Date.now()}`,
                kind: 'logpoint' as const,
                text: `[logpoint ${currentFile.name}:${nextBp.line + 1}] ${interpolateLogpointMessage(
                  nextBp.logMessage,
                  nextVars
                )}`,
                timestamp: Date.now(),
              },
            ]
          : [];

      setDapState((prev) => ({
        ...prev,
        paused: true,
        activeLine: nextBp.line!,
        stackFrames: prev.stackFrames.map((f, idx) =>
          idx === 0 ? { ...f, line: nextBp.line! } : f
        ),
        variables: nextVars,
        consoleEntries: [...(prev.consoleEntries ?? []), ...extraEntry],
      }));
      setJumpRequest({ line: nextBp.line, token: Date.now() + Math.random() });
      notify(`DAP hit breakpoint at ${currentFile.name}:${nextBp.line + 1}`);
      return;
    }

    // Otherwise run unpaused
    setDapState((prev) => ({
      ...prev,
      paused: false,
      consoleEntries: [
        ...(prev.consoleEntries ?? []),
        {
          id: `cont-${Date.now()}`,
          kind: 'system',
          text: 'Session resumed (running). Press F6 or Pause to break.',
          timestamp: Date.now(),
        },
      ],
    }));
    notify('DAP session running');
  }, [dapState, files, allDapBreakpoints, buildDebugFrameVars, notify]);

  const handlePauseDebug = useCallback(() => {
    if (!dapState.running) return;
    setDapState((prev) => ({
      ...prev,
      paused: true,
      consoleEntries: [
        ...(prev.consoleEntries ?? []),
        {
          id: `pause-${Date.now()}`,
          kind: 'system',
          text: `Paused at ${prev.activeFilePath ?? 'buffer'}:${(prev.activeLine ?? 0) + 1}`,
          timestamp: Date.now(),
        },
      ],
    }));
    notify('DAP session paused');
  }, [dapState.running, notify]);

  const handleStepDebug = useCallback(
    (mode: 'over' | 'in' | 'out') => {
      if (!dapState.running || !dapState.activeFilePath || dapState.activeLine === null) return;
      const target = files.find((f) => f.path === dapState.activeFilePath);
      if (!target) return;
      const maxLine = Math.max(0, target.content.split('\n').length - 1);
      const nextLine = Math.min(maxLine, dapState.activeLine + 1);
      const vars = buildDebugFrameVars(
        target,
        nextLine,
        dapState.adapterName ?? 'CodeLLDB (Rust)'
      );
      const logEntries = allDapBreakpoints
        .filter(
          (bp) =>
            bp.enabled &&
            bp.kind === 'logpoint' &&
            bp.logMessage &&
            bp.filePath === target.path &&
            bp.line === nextLine
        )
        .map((bp) => ({
          id: `lp-step-${Date.now()}-${bp.id}`,
          kind: 'logpoint' as const,
          text: `[logpoint ${target.name}:${nextLine + 1}] ${interpolateLogpointMessage(
            bp.logMessage!,
            vars
          )}`,
          timestamp: Date.now(),
        }));

      setDapState((prev) => {
        let nextFrames = prev.stackFrames;
        if (mode === 'in') {
          nextFrames = [
            { id: Date.now(), name: 'step_inner', filePath: target.path, line: nextLine },
            ...prev.stackFrames.slice(0, 4),
          ];
        } else if (mode === 'out' && prev.stackFrames.length > 1) {
          nextFrames = prev.stackFrames.slice(1);
        } else {
          nextFrames = prev.stackFrames.map((f, idx) =>
            idx === 0 ? { ...f, line: nextLine } : f
          );
        }
        return {
          ...prev,
          paused: true,
          activeFrameId: nextFrames[0]?.id ?? 1,
          activeLine: nextLine,
          stackFrames: nextFrames,
          variables: vars,
          consoleEntries: [...(prev.consoleEntries ?? []), ...logEntries],
        };
      });
      setJumpRequest({ line: nextLine, token: Date.now() + Math.random() });
    },
    [dapState, files, allDapBreakpoints, buildDebugFrameVars]
  );

  const handleRestartDebug = useCallback(() => {
    handleLaunchDebugConfig(dapState.launchConfigName ?? selectedLaunchName);
  }, [handleLaunchDebugConfig, dapState.launchConfigName, selectedLaunchName]);

  const handleStopDebug = useCallback(() => {
    setDapState({
      running: false,
      paused: false,
      adapterName: undefined,
      launchConfigName: undefined,
      activeFrameId: undefined,
      activeFilePath: null,
      activeLine: null,
      stackFrames: [],
      variables: [],
      loadedScripts: [],
      consoleEntries: [],
    });
    notify('Stopped local DAP debug session');
  }, [notify]);

  const handleSelectStackFrame = useCallback(
    (frameId: number, filePath: string, line: number) => {
      const target = files.find((f) => f.path === filePath);
      setDapState((prev) => ({
        ...prev,
        activeFrameId: frameId,
        activeFilePath: filePath,
        activeLine: line,
        variables: target
          ? buildDebugFrameVars(target, line, prev.adapterName ?? 'CodeLLDB (Rust)')
          : prev.variables,
      }));
      if (target) {
        selectFile(target.id, line);
      }
    },
    [files, buildDebugFrameVars, selectFile]
  );

  const handleAddDapBreakpoint = useCallback(
    (bp: Omit<DapBreakpointEntry, 'id'>) => {
      if (bp.kind === 'line' && bp.fileId && bp.line !== undefined) {
        handleToggleBreakpoint(bp.fileId, bp.line);
        return;
      }
      setExtraDapBreakpoints((prev) => [
        ...prev,
        {
          ...bp,
          id: `bp-${bp.kind}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        },
      ]);
      notify(`Added ${bp.kind} breakpoint`);
    },
    [handleToggleBreakpoint, notify]
  );

  const handleToggleDapBreakpointEnabled = useCallback((id: string) => {
    if (id.startsWith('line-')) {
      setDisabledLineBpKeys((prev) => ({ ...prev, [id]: !prev[id] }));
    } else {
      setExtraDapBreakpoints((prev) =>
        prev.map((bp) => (bp.id === id ? { ...bp, enabled: !bp.enabled } : bp))
      );
    }
  }, []);

  const handleRemoveDapBreakpoint = useCallback(
    (id: string) => {
      if (id.startsWith('line-')) {
        const match = allDapBreakpoints.find((b) => b.id === id);
        if (match?.fileId && match.line !== undefined) {
          handleToggleBreakpoint(match.fileId, match.line);
        }
        setDisabledLineBpKeys((prev) => {
          const next = { ...prev };
          delete next[id];
          return next;
        });
      } else {
        setExtraDapBreakpoints((prev) => prev.filter((bp) => bp.id !== id));
      }
    },
    [allDapBreakpoints, handleToggleBreakpoint]
  );

  const handleAddWatch = useCallback((expression: string) => {
    setDapWatches((prev) => [
      ...prev,
      { id: `watch-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`, expression },
    ]);
  }, []);

  const handleRemoveWatch = useCallback((id: string) => {
    setDapWatches((prev) => prev.filter((w) => w.id !== id));
  }, []);

  const handleEvaluateRepl = useCallback(
    (expr: string) => {
      const now = Date.now();
      const res = evaluateDebugExpression(expr, dapState.variables);
      setDapState((prev) => ({
        ...prev,
        consoleEntries: [
          ...(prev.consoleEntries ?? []),
          { id: `in-${now}`, kind: 'input', text: expr, timestamp: now },
          {
            id: `out-${now}`,
            kind: res.isError ? 'error' : 'output',
            text: `${res.value} (${res.type})`,
            timestamp: now,
          },
        ],
      }));
    },
    [dapState.variables]
  );

  const handleClearDebugConsole = useCallback(() => {
    setDapState((prev) => ({ ...prev, consoleEntries: [] }));
  }, []);

  const activeBlameInfo = useMemo(() => {
    if (!settings.showGitBlame || !focusedFile) return null;
    const currentLineText = focusedFile.content.split('\n')[cursor.line] ?? '';
    return getBlameForLine(commits, focusedFile.path, currentLineText);
  }, [settings.showGitBlame, focusedFile, cursor.line, commits]);

  const handleOpenRecentWorkspace = useCallback(
    (ws: RecentWorkspaceItem) => {
      setWorkbench((prev) => ({
        ...prev,
        workspaceTrusted: ws.trusted,
        workspaceRoots: ws.roots.map((r, i) => ({
          id: `root-${ws.id}-${i}`,
          name: r,
          prefix: i === 0 ? '' : `${r}/`,
        })),
      }));
      notify(`Loaded local workspace "${ws.name}" (${ws.trusted ? 'Trusted' : 'Restricted Mode'})`);
    },
    [notify]
  );

  const uiStrings = useMemo(() => getUiStrings(settings.locale), [settings.locale]);

  // Full VS Code Menu Bar definitions
  const menuSections = useMemo<MenuSection[]>(
    () => [
      {
        id: 'file',
        label: uiStrings.menus.file,
        items: [
          {
            label: 'New Local File',
            shortcut: 'Ctrl+N',
            onSelect: () => handleCreateFile(`untitled-${files.length + 1}.rs`),
          },
          {
            label: 'Quick Open File...',
            shortcut: 'Ctrl+P',
            onSelect: () => setPaletteMode('files'),
          },
          {
            label: 'Save',
            shortcut: 'Ctrl+S',
            dividerBefore: true,
            onSelect: () => void handleSaveFile(),
          },
          {
            label: 'Save All',
            shortcut: 'Ctrl+Shift+S',
            onSelect: () => void handleSaveAllFiles(),
          },
          {
            label: 'Auto Save (1s idle)',
            checked: settings.autoSaveMs > 0,
            onSelect: () =>
              handlePatchSettings({ autoSaveMs: settings.autoSaveMs > 0 ? 0 : 1000 }),
          },
          {
            label: 'Add Folder to Workspace (Multi-Root)...',
            dividerBefore: true,
            onSelect: () => setTrustModalOpen(true),
          },
          {
            label: 'Manage Workspace Trust & Profiles...',
            onSelect: () => setTrustModalOpen(true),
          },
          {
            label: 'Preferences: Settings (JSONC)',
            shortcut: 'Ctrl+,',
            dividerBefore: true,
            onSelect: () => openPanelOrActivity('settings'),
          },
        ],
      },
      {
        id: 'edit',
        label: uiStrings.menus.edit,
        items: [
          {
            label: 'Undo',
            shortcut: 'Ctrl+Z',
            onSelect: () => focusedFile && handleUndo(focusedFile.id),
          },
          {
            label: 'Redo',
            shortcut: 'Ctrl+Y',
            onSelect: () => focusedFile && handleRedo(focusedFile.id),
          },
          {
            label: 'Find',
            shortcut: 'Ctrl+F',
            dividerBefore: true,
            onSelect: () => setFindBarMode('find'),
          },
          {
            label: 'Replace',
            shortcut: 'Ctrl+H',
            onSelect: () => setFindBarMode('replace'),
          },
          {
            label: 'Find & Replace in Files',
            shortcut: 'Ctrl+Shift+F',
            onSelect: () => openPanelOrActivity('search'),
          },
          {
            label: 'Toggle Line Comment',
            shortcut: 'Ctrl+/',
            dividerBefore: true,
            onSelect: () => dispatchEditorCommand('toggleLineComment'),
          },
          {
            label: 'Toggle Block Comment',
            shortcut: 'Shift+Alt+A',
            onSelect: () => dispatchEditorCommand('toggleBlockComment'),
          },
          {
            label: 'Format Document',
            shortcut: 'Shift+Alt+F',
            onSelect: () => dispatchEditorCommand('formatDocument'),
          },
        ],
      },
      {
        id: 'selection',
        label: uiStrings.menus.selection,
        items: [
          {
            label: 'Expand Selection',
            shortcut: 'Shift+Alt+Right',
            onSelect: () => dispatchEditorCommand('expandSelection'),
          },
          {
            label: 'Select All Occurrences',
            shortcut: 'Ctrl+Shift+L',
            dividerBefore: true,
            onSelect: () => dispatchEditorCommand('selectAllOccurrences'),
          },
          {
            label: 'Add Cursor Above',
            shortcut: 'Ctrl+Alt+Up',
            onSelect: () => dispatchEditorCommand('addCursorAbove'),
          },
          {
            label: 'Add Cursor Below',
            shortcut: 'Ctrl+Alt+Down',
            onSelect: () => dispatchEditorCommand('addCursorBelow'),
          },
          {
            label: 'Move Line Up',
            shortcut: 'Alt+Up',
            dividerBefore: true,
            onSelect: () => dispatchEditorCommand('moveLineUp'),
          },
          {
            label: 'Move Line Down',
            shortcut: 'Alt+Down',
            onSelect: () => dispatchEditorCommand('moveLineDown'),
          },
          {
            label: 'Copy Line Down',
            shortcut: 'Shift+Alt+Down',
            onSelect: () => dispatchEditorCommand('duplicateLineDown'),
          },
          {
            label: 'Join Lines',
            onSelect: () => dispatchEditorCommand('joinLines'),
          },
        ],
      },
      {
        id: 'view',
        label: uiStrings.menus.view,
        items: [
          {
            label: 'Command Palette...',
            shortcut: 'Ctrl+Shift+P',
            onSelect: () => setPaletteMode('commands'),
          },
          {
            label: 'Monolith Overlay Mode',
            shortcut: 'Ctrl+Alt+M',
            checked: workbench.monolithMode,
            dividerBefore: true,
            onSelect: () =>
              setWorkbench((p) => ({ ...p, monolithMode: !p.monolithMode })),
          },
          {
            label: 'Centered Layout',
            checked: workbench.centeredLayout,
            onSelect: () =>
              setWorkbench((p) => ({ ...p, centeredLayout: !p.centeredLayout })),
          },
          {
            label: 'Zen Mode',
            checked: zenMode,
            onSelect: () => setZenMode((z) => !z),
          },
          {
            label: 'Full Screen',
            shortcut: 'F11',
            onSelect: toggleFullScreen,
          },
          {
            label: 'Editor Layout: Single',
            checked: workbench.gridLayout === 'single',
            dividerBefore: true,
            onSelect: () => setGridLayout('single'),
          },
          {
            label: 'Editor Layout: Split Right',
            shortcut: 'Ctrl+\\',
            checked: workbench.gridLayout === 'split-right',
            onSelect: () => setGridLayout('split-right'),
          },
          {
            label: 'Editor Layout: Split Down',
            checked: workbench.gridLayout === 'split-down',
            onSelect: () => setGridLayout('split-down'),
          },
          {
            label: 'Editor Layout: 2×2 Grid',
            checked: workbench.gridLayout === 'grid',
            onSelect: () => setGridLayout('grid'),
          },
          {
            label: 'Primary Side Bar',
            shortcut: 'Ctrl+B',
            checked: workbench.primarySidebarOpen && !workbench.monolithMode,
            dividerBefore: true,
            onSelect: () =>
              workbench.monolithMode
                ? setOverlayDrawer((d) => (d === 'explorer' ? null : 'explorer'))
                : setWorkbench((p) => ({ ...p, primarySidebarOpen: !p.primarySidebarOpen })),
          },
          {
            label: 'Secondary Side Bar',
            shortcut: 'Ctrl+Alt+B',
            checked: workbench.secondarySidebarOpen && !workbench.monolithMode,
            onSelect: () =>
              setWorkbench((p) => ({
                ...p,
                monolithMode: false,
                secondarySidebarOpen: !p.secondarySidebarOpen,
              })),
          },
          {
            label: 'Activity Bar',
            checked: workbench.showActivityBar,
            onSelect: () =>
              setWorkbench((p) => ({ ...p, showActivityBar: !p.showActivityBar })),
          },
          {
            label: 'Word Wrap',
            shortcut: 'Alt+Z',
            checked: settings.wordWrap,
            dividerBefore: true,
            onSelect: () => handlePatchSettings({ wordWrap: !settings.wordWrap }),
          },
          {
            label: 'Minimap',
            checked: settings.minimap,
            onSelect: () => handlePatchSettings({ minimap: !settings.minimap }),
          },
        ],
      },
      {
        id: 'go',
        label: uiStrings.menus.go,
        items: [
          {
            label: 'Back',
            shortcut: 'Alt+Left',
            onSelect: () => navigateHistory(-1),
          },
          {
            label: 'Forward',
            shortcut: 'Alt+Right',
            onSelect: () => navigateHistory(1),
          },
          {
            label: 'Go to File...',
            shortcut: 'Ctrl+P',
            dividerBefore: true,
            onSelect: () => setPaletteMode('files'),
          },
          {
            label: 'Go to Symbol in Editor...',
            shortcut: 'Ctrl+Shift+O',
            onSelect: () => setPaletteMode('symbols'),
          },
          {
            label: 'Go to Symbol in Workspace...',
            shortcut: 'Ctrl+T',
            onSelect: () => setPaletteMode('workspace-symbols'),
          },
          {
            label: 'Go to Line/Column...',
            shortcut: 'Ctrl+G',
            onSelect: () => setPaletteMode('line'),
          },
          {
            label: 'Go to Matching Bracket',
            shortcut: 'Ctrl+Shift+\\',
            onSelect: () => dispatchEditorCommand('gotoBracket'),
          },
          {
            label: 'Next Problem',
            shortcut: 'F8',
            dividerBefore: true,
            onSelect: () => dispatchEditorCommand('nextProblem'),
          },
        ],
      },
      {
        id: 'run',
        label: uiStrings.menus.run,
        items: [
          {
            label: 'Run Active File',
            shortcut: 'Ctrl+Alt+N',
            onSelect: () => handleRunActiveFile(),
          },
          {
            label: dapState.running ? 'Continue Debugging (DAP)' : 'Start Debugging (DAP)',
            shortcut: 'F5',
            dividerBefore: true,
            onSelect: () => {
              setBottomTab('debug');
              if (dapState.running) handleContinueDebug();
              else handleStartDebug();
            },
          },
          {
            label: 'Pause Debugging',
            shortcut: 'F6',
            onSelect: handlePauseDebug,
          },
          {
            label: 'Step Over',
            shortcut: 'F10',
            onSelect: () => handleStepDebug('over'),
          },
          {
            label: 'Step Into',
            shortcut: 'F11',
            onSelect: () => handleStepDebug('in'),
          },
          {
            label: 'Step Out',
            shortcut: 'Shift+F11',
            onSelect: () => handleStepDebug('out'),
          },
          {
            label: 'Restart Debugging',
            shortcut: 'Ctrl+Shift+F5',
            onSelect: handleRestartDebug,
          },
          {
            label: 'Stop Debugging',
            shortcut: 'Shift+F5',
            onSelect: handleStopDebug,
          },
          {
            label: 'Run Build Task',
            shortcut: 'Ctrl+Shift+B',
            dividerBefore: true,
            onSelect: handleTriggerRunBuildTask,
          },
          {
            label: 'Open Local Task Runner (tasks.json)',
            onSelect: () => setBottomTab('tasks'),
          },
        ],
      },
      {
        id: 'terminal',
        label: uiStrings.menus.terminal,
        items: [
          {
            label: 'Toggle Integrated Terminal',
            shortcut: 'Ctrl+`',
            onSelect: () => setBottomTab((t) => (t === 'terminal' ? null : 'terminal')),
          },
          {
            label: 'Move Panel Bottom',
            checked: workbench.panelPosition === 'bottom',
            dividerBefore: true,
            onSelect: () => setWorkbench((p) => ({ ...p, panelPosition: 'bottom' })),
          },
          {
            label: 'Move Panel Left',
            checked: workbench.panelPosition === 'left',
            onSelect: () => setWorkbench((p) => ({ ...p, panelPosition: 'left' })),
          },
          {
            label: 'Move Panel Right',
            checked: workbench.panelPosition === 'right',
            onSelect: () => setWorkbench((p) => ({ ...p, panelPosition: 'right' })),
          },
        ],
      },
      {
        id: 'help',
        label: uiStrings.menus.help,
        items: [
          {
            label: 'Welcome',
            onSelect: () => openSpecialTab('__special__:welcome'),
          },
          {
            label: 'Interactive Walkthrough',
            onSelect: () => openSpecialTab('__special__:walkthrough'),
          },
          {
            label: 'Release Notes (v0.4.0)',
            onSelect: () => openSpecialTab('__special__:release-notes'),
          },
          {
            label: 'Workspace Trust & Profiles',
            dividerBefore: true,
            onSelect: () => setTrustModalOpen(true),
          },
          {
            label: 'Security, Keyring Vault & Privacy',
            onSelect: () => setPlatformSecurityOpen(true),
          },
          {
            label: 'Remote SSH / Windows WSL...',
            onSelect: () => setRemoteModalOpen(true),
          },
          {
            label: 'Accessible Help & Audio Cues',
            shortcut: 'Alt+F1',
            dividerBefore: true,
            onSelect: () => setAccessibleHelpOpen(true),
          },
          {
            label: 'Developer: Output / Logs',
            onSelect: () => setBottomTab('output'),
          },
          {
            label: 'Developer: Process Explorer & Profiler',
            onSelect: () => setBottomTab('processes'),
          },
        ],
      },
    ],
    [
      files.length,
      focusedFile,
      settings.autoSaveMs,
      settings.wordWrap,
      settings.minimap,
      workbench.monolithMode,
      workbench.centeredLayout,
      workbench.gridLayout,
      workbench.primarySidebarOpen,
      workbench.secondarySidebarOpen,
      workbench.showActivityBar,
      workbench.panelPosition,
      zenMode,
      handleCreateFile,
      handleSaveFile,
      handleSaveAllFiles,
      handlePatchSettings,
      handleUndo,
      handleRedo,
      openPanelOrActivity,
      dispatchEditorCommand,
      toggleFullScreen,
      setGridLayout,
      navigateHistory,
      uiStrings,
      dapState.running,
      handleStartDebug,
      handleContinueDebug,
      handlePauseDebug,
      handleStepDebug,
      handleRestartDebug,
      handleStopDebug,
      handleTriggerRunBuildTask,
      handleRunActiveFile,
      openSpecialTab,
    ]
  );

  // Command Palette entries (all VS Code + Phase 4 Workbench commands)
  const commands = useMemo<PaletteCommand[]>(
    () => [
      {
        id: 'quick-open',
        category: 'Navigate',
        label: 'Go to File (Quick Open)',
        shortcut: 'Ctrl+P',
        run: () => setPaletteMode('files'),
      },
      {
        id: 'goto-symbol-editor',
        category: 'Navigate',
        label: 'Go to Symbol in Editor (@)',
        shortcut: 'Ctrl+Shift+O',
        run: () => setPaletteMode('symbols'),
      },
      {
        id: 'goto-symbol-workspace',
        category: 'Navigate',
        label: 'Go to Symbol in Workspace (#)',
        shortcut: 'Ctrl+T',
        run: () => setPaletteMode('workspace-symbols'),
      },
      {
        id: 'goto-line',
        category: 'Navigate',
        label: 'Go to Line/Column (:)',
        shortcut: 'Ctrl+G',
        run: () => setPaletteMode('line'),
      },
      {
        id: 'goto-bracket',
        category: 'Navigate',
        label: 'Go to Matching Bracket',
        shortcut: 'Ctrl+Shift+\\',
        run: () => dispatchEditorCommand('gotoBracket'),
      },
      {
        id: 'nav-back',
        category: 'Navigate',
        label: 'Go Back',
        shortcut: 'Alt+Left',
        run: () => navigateHistory(-1),
      },
      {
        id: 'nav-forward',
        category: 'Navigate',
        label: 'Go Forward',
        shortcut: 'Alt+Right',
        run: () => navigateHistory(1),
      },
      {
        id: 'monolith-toggle',
        category: 'Workbench',
        label: workbench.monolithMode
          ? 'Switch to Docked Monochrome Workbench'
          : 'Switch to Monolith Overlay Mode',
        shortcut: 'Ctrl+Alt+M',
        run: () => setWorkbench((p) => ({ ...p, monolithMode: !p.monolithMode })),
      },
      {
        id: 'centered-layout',
        category: 'Workbench',
        label: workbench.centeredLayout ? 'Disable Centered Layout' : 'Enable Centered Layout',
        run: () => setWorkbench((p) => ({ ...p, centeredLayout: !p.centeredLayout })),
      },
      {
        id: 'secondary-sidebar',
        category: 'Workbench',
        label: 'Toggle Secondary Side Bar (Outline / Timeline)',
        shortcut: 'Ctrl+Alt+B',
        run: () =>
          setWorkbench((p) => ({
            ...p,
            monolithMode: false,
            secondarySidebarOpen: !p.secondarySidebarOpen,
          })),
      },
      {
        id: 'layout-single',
        category: 'Workbench',
        label: 'Editor Grid: Single Group',
        run: () => setGridLayout('single'),
      },
      {
        id: 'layout-split-right',
        category: 'Workbench',
        label: 'Editor Grid: Split Right',
        shortcut: 'Ctrl+\\',
        run: () => setGridLayout('split-right'),
      },
      {
        id: 'layout-split-down',
        category: 'Workbench',
        label: 'Editor Grid: Split Down',
        run: () => setGridLayout('split-down'),
      },
      {
        id: 'layout-2x2',
        category: 'Workbench',
        label: 'Editor Grid: 2×2 Grid Layout',
        run: () => setGridLayout('grid'),
      },
      {
        id: 'panel-bottom',
        category: 'Workbench',
        label: 'Move Panel to Bottom',
        run: () => setWorkbench((p) => ({ ...p, panelPosition: 'bottom' })),
      },
      {
        id: 'panel-left',
        category: 'Workbench',
        label: 'Move Panel to Left',
        run: () => setWorkbench((p) => ({ ...p, panelPosition: 'left' })),
      },
      {
        id: 'panel-right',
        category: 'Workbench',
        label: 'Move Panel to Right',
        run: () => setWorkbench((p) => ({ ...p, panelPosition: 'right' })),
      },
      {
        id: 'workspace-trust',
        category: 'Workspace',
        label: 'Manage Workspace Trust, Multi-Root Folders & Profiles',
        run: () => setTrustModalOpen(true),
      },
      {
        id: 'welcome-page',
        category: 'Help',
        label: 'Open Welcome Page',
        run: () => openSpecialTab('__special__:welcome'),
      },
      {
        id: 'walkthrough-page',
        category: 'Help',
        label: 'Open Interactive Walkthrough',
        run: () => openSpecialTab('__special__:walkthrough'),
      },
      {
        id: 'release-notes',
        category: 'Help',
        label: 'Show Release Notes (v0.4.0)',
        run: () => openSpecialTab('__special__:release-notes'),
      },
      {
        id: 'pin-active-tab',
        category: 'Tabs',
        label: 'Pin / Unpin Active Editor Tab',
        run: () => {
          if (!activeGroup?.activeTabId) return;
          setWorkbench((prev) => ({
            ...prev,
            groups: prev.groups.map((g) =>
              g.id === activeGroup.id
                ? togglePinTabInGroup(g, activeGroup.activeTabId!)
                : g
            ),
          }));
        },
      },
      {
        id: 'fullscreen',
        category: 'View',
        label: 'Toggle Full Screen',
        shortcut: 'F11',
        run: toggleFullScreen,
      },
      {
        id: 'find',
        category: 'Edit',
        label: 'Find in Active Editor',
        shortcut: 'Ctrl+F',
        run: () => setFindBarMode('find'),
      },
      {
        id: 'replace',
        category: 'Edit',
        label: 'Find and Replace in Active Editor',
        shortcut: 'Ctrl+H',
        run: () => setFindBarMode('replace'),
      },
      {
        id: 'workspace-search',
        category: 'Search',
        label: 'Search & Replace in Files',
        shortcut: 'Ctrl+Shift+F',
        run: () => openPanelOrActivity('search'),
      },
      {
        id: 'select-all-occurrences',
        category: 'Selection',
        label: 'Select All Occurrences',
        shortcut: 'Ctrl+Shift+L',
        run: () => dispatchEditorCommand('selectAllOccurrences'),
      },
      {
        id: 'add-cursor-above',
        category: 'Selection',
        label: 'Add Cursor Above',
        shortcut: 'Ctrl+Alt+Up',
        run: () => dispatchEditorCommand('addCursorAbove'),
      },
      {
        id: 'add-cursor-below',
        category: 'Selection',
        label: 'Add Cursor Below',
        shortcut: 'Ctrl+Alt+Down',
        run: () => dispatchEditorCommand('addCursorBelow'),
      },
      {
        id: 'expand-selection',
        category: 'Selection',
        label: 'Expand Smart Selection',
        shortcut: 'Shift+Alt+Right',
        run: () => dispatchEditorCommand('expandSelection'),
      },
      {
        id: 'fold',
        category: 'Fold',
        label: 'Fold Region at Cursor',
        shortcut: 'Ctrl+Shift+[',
        run: () => dispatchEditorCommand('fold'),
      },
      {
        id: 'unfold',
        category: 'Fold',
        label: 'Unfold Region at Cursor',
        shortcut: 'Ctrl+Shift+]',
        run: () => dispatchEditorCommand('unfold'),
      },
      {
        id: 'fold-all',
        category: 'Fold',
        label: 'Fold All Regions',
        run: () => dispatchEditorCommand('foldAll'),
      },
      {
        id: 'unfold-all',
        category: 'Fold',
        label: 'Unfold All Regions',
        run: () => dispatchEditorCommand('unfoldAll'),
      },
      {
        id: 'toggle-line-comment',
        category: 'Edit',
        label: 'Toggle Line Comment',
        shortcut: 'Ctrl+/',
        run: () => dispatchEditorCommand('toggleLineComment'),
      },
      {
        id: 'toggle-block-comment',
        category: 'Edit',
        label: 'Toggle Block Comment',
        shortcut: 'Shift+Alt+A',
        run: () => dispatchEditorCommand('toggleBlockComment'),
      },
      {
        id: 'sort-lines-asc',
        category: 'Edit',
        label: 'Sort Lines Ascending',
        run: () => dispatchEditorCommand('sortLinesAsc'),
      },
      {
        id: 'sort-lines-desc',
        category: 'Edit',
        label: 'Sort Lines Descending',
        run: () => dispatchEditorCommand('sortLinesDesc'),
      },
      {
        id: 'transform-upper',
        category: 'Edit',
        label: 'Transform to Uppercase',
        run: () => dispatchEditorCommand('transformUpper'),
      },
      {
        id: 'transform-lower',
        category: 'Edit',
        label: 'Transform to Lowercase',
        run: () => dispatchEditorCommand('transformLower'),
      },
      {
        id: 'transform-title',
        category: 'Edit',
        label: 'Transform to Title Case',
        run: () => dispatchEditorCommand('transformTitle'),
      },
      {
        id: 'join-lines',
        category: 'Edit',
        label: 'Join Lines',
        run: () => dispatchEditorCommand('joinLines'),
      },
      {
        id: 'format-doc',
        category: 'Intelligence',
        label: 'Format Document',
        shortcut: 'Shift+Alt+F',
        run: () => dispatchEditorCommand('formatDocument'),
      },
      {
        id: 'next-problem',
        category: 'Diagnostics',
        label: 'Go to Next Problem',
        shortcut: 'F8',
        run: () => dispatchEditorCommand('nextProblem'),
      },
      {
        id: 'save',
        category: 'File',
        label: 'Save File Locally',
        shortcut: 'Ctrl+S',
        run: () => void handleSaveFile(),
      },
      {
        id: 'save-all',
        category: 'File',
        label: 'Save All Files Locally',
        shortcut: 'Ctrl+Shift+S',
        run: () => void handleSaveAllFiles(),
      },
      {
        id: 'undo-tree',
        category: 'Edit',
        label: 'Open Branching Undo Tree',
        shortcut: 'Ctrl+U',
        run: () => setUndoTreeOpen(true),
      },
      {
        id: 'diff-viewer',
        category: 'Git',
        label: 'Open Proposal A Monochrome Diff Viewer',
        run: () => {
          if (focusedFile) setDiffTargetFileId(focusedFile.id);
        },
      },
      {
        id: 'terminal',
        category: 'Tools',
        label: 'Toggle Integrated Terminal',
        shortcut: 'Ctrl+`',
        run: () => setBottomTab((t) => (t === 'terminal' ? null : 'terminal')),
      },
      {
        id: 'theme-cycle',
        category: 'Appearance',
        label: 'Cycle Theme (Dark / Light / System)',
        run: cycleTheme,
      },
      {
        id: 'high-contrast',
        category: 'Accessibility',
        label: settings.highContrast ? 'Disable High Contrast' : 'Enable High Contrast',
        run: () => handlePatchSettings({ highContrast: !settings.highContrast }),
      },
      {
        id: 'zen',
        category: 'View',
        label: zenMode ? 'Exit Zen Mode' : 'Enter Zen Mode',
        run: () => setZenMode((z) => !z),
      },
      {
        id: 'zoom-in',
        category: 'View',
        label: 'Zoom In (Increase Font Size)',
        shortcut: 'Ctrl+=',
        run: () => zoomEditor(1),
      },
      {
        id: 'zoom-out',
        category: 'View',
        label: 'Zoom Out (Decrease Font Size)',
        shortcut: 'Ctrl+-',
        run: () => zoomEditor(-1),
      },
      {
        id: 'fold-level-1',
        category: 'Fold',
        label: 'Fold Level 1 Regions',
        run: () => dispatchEditorCommand('foldLevel1'),
      },
      {
        id: 'fold-level-2',
        category: 'Fold',
        label: 'Fold Level 2 Regions',
        run: () => dispatchEditorCommand('foldLevel2'),
      },
      {
        id: 'fold-level-3',
        category: 'Fold',
        label: 'Fold Level 3 Regions',
        run: () => dispatchEditorCommand('foldLevel3'),
      },
      {
        id: 'trim-trailing-ws',
        category: 'Edit',
        label: 'Trim Trailing Whitespace',
        run: () => dispatchEditorCommand('trimTrailingWhitespace'),
      },
      {
        id: 'organize-imports',
        category: 'Intelligence',
        label: 'Organize Imports',
        shortcut: 'Shift+Alt+O',
        run: () => dispatchEditorCommand('organizeImports'),
      },
      {
        id: 'format-selection',
        category: 'Intelligence',
        label: 'Format Selection',
        run: () => dispatchEditorCommand('formatSelection'),
      },
      {
        id: 'shrink-selection',
        category: 'Selection',
        label: 'Shrink Selection',
        shortcut: 'Shift+Alt+Left',
        run: () => dispatchEditorCommand('shrinkSelection'),
      },
      {
        id: 'peek-definition',
        category: 'Intelligence',
        label: 'Peek Definition (Inline)',
        shortcut: 'Alt+F12',
        run: () => dispatchEditorCommand('peekDefinition'),
      },
      {
        id: 'peek-references',
        category: 'Intelligence',
        label: 'Peek References (Inline)',
        shortcut: 'Shift+Alt+F12',
        run: () => dispatchEditorCommand('peekReferences'),
      },
      {
        id: 'goto-type-def',
        category: 'Navigation',
        label: 'Go to Type Definition',
        run: () => dispatchEditorCommand('gotoTypeDefinition'),
      },
      {
        id: 'goto-impl',
        category: 'Navigation',
        label: 'Go to Implementation',
        run: () => dispatchEditorCommand('gotoImplementation'),
      },
      {
        id: 'goto-decl',
        category: 'Navigation',
        label: 'Go to Declaration',
        run: () => dispatchEditorCommand('gotoDeclaration'),
      },
      {
        id: 'toggle-bookmark',
        category: 'Bookmarks',
        label: 'Toggle Bookmark on Current Line',
        shortcut: 'Ctrl+Alt+K',
        run: () => dispatchEditorCommand('toggleBookmark'),
      },
      {
        id: 'next-bookmark',
        category: 'Bookmarks',
        label: 'Jump to Next Bookmark',
        shortcut: 'Ctrl+Alt+L',
        run: () => dispatchEditorCommand('nextBookmark'),
      },
      {
        id: 'prev-bookmark',
        category: 'Bookmarks',
        label: 'Jump to Previous Bookmark',
        shortcut: 'Ctrl+Alt+J',
        run: () => dispatchEditorCommand('prevBookmark'),
      },
      {
        id: 'open-bookmarks-panel',
        category: 'Bookmarks',
        label: 'Show Bookmarks Sidebar View',
        run: () =>
          setWorkbench((p) => ({
            ...p,
            monolithMode: false,
            secondarySidebarOpen: true,
            secondaryView: 'bookmarks',
          })),
      },
      {
        id: 'merge-editor',
        category: 'Git',
        label: 'Open 3-Way Merge Editor',
        run: () => setMergeModalOpen(true),
      },
      {
        id: 'toggle-hex-viewer',
        category: 'View',
        label: 'Toggle Hex / Binary Viewer for Active File',
        run: () => handleToggleViewMode(),
      },
      {
        id: 'reopen-encoding',
        category: 'File',
        label: 'Reopen with Encoding (Cycle UTF-8 / UTF-16 / ISO-8859-1 / Win-1252)',
        run: handleCycleEncoding,
      },
      {
        id: 'detect-indentation',
        category: 'File',
        label: 'Detect Indentation from Content',
        run: handleDetectIndentation,
      },
      {
        id: 'toggle-ligatures',
        category: 'Appearance',
        label: settings.fontLigatures ? 'Disable Font Ligatures' : 'Enable Font Ligatures',
        run: () => handlePatchSettings({ fontLigatures: !settings.fontLigatures }),
      },
      {
        id: 'toggle-error-lens',
        category: 'Diagnostics',
        label: settings.errorLens ? 'Hide Inline Error Lens' : 'Show Inline Error Lens',
        run: () => handlePatchSettings({ errorLens: !settings.errorLens }),
      },
      {
        id: 'zoom-reset',
        category: 'View',
        label: 'Reset Zoom (14px)',
        shortcut: 'Ctrl+0',
        run: () => zoomEditor(0),
      },
      {
        id: 'open-search-editor',
        category: 'Search',
        label: 'Open Search Editor (Full-Tab Workspace Search & Preview)',
        run: () => handleOpenSearchEditor(),
      },
      {
        id: 'show-call-hierarchy',
        category: 'Navigation',
        label: 'Show Call Hierarchy (Incoming & Outgoing)',
        shortcut: 'Shift+Alt+H',
        run: () => dispatchEditorCommand('showCallHierarchy'),
      },
      {
        id: 'show-type-hierarchy',
        category: 'Navigation',
        label: 'Show Type Hierarchy (Supertypes & Subtypes)',
        run: () => dispatchEditorCommand('showTypeHierarchy'),
      },
      {
        id: 'send-to-terminal',
        category: 'Terminal',
        label: 'Send Selection / Active Line to Integrated Terminal',
        shortcut: 'Ctrl+Alt+Enter',
        run: () => dispatchEditorCommand('sendSelectionToTerminal'),
      },
      {
        id: 'split-terminal',
        category: 'Terminal',
        label: 'Split Integrated Terminal Side-by-Side',
        run: () => {
          setBottomTab('terminal');
          setTerminalSplitToken((t) => t + 1);
        },
      },
      {
        id: 'git-stage-all',
        category: 'Git',
        label: 'Git: Stage All Modified Files',
        run: () => {
          const headFiles = commits[0]?.files ?? {};
          const paths = files
            .filter((f) => !f.largeFileMode && headFiles[f.path] !== f.content)
            .map((f) => f.path);
          handleGitStageAll(paths);
          notify(`Staged ${paths.length} file(s)`);
        },
      },
      {
        id: 'git-stash-changes',
        category: 'Git',
        label: 'Git: Stash Working Tree Changes',
        run: () => handleGitStashPush(`WIP on ${gitRepo.currentBranch}`),
      },
      {
        id: 'git-sync-remote',
        category: 'Git',
        label: 'Git: Sync Branch with Local CLI Remote',
        run: () => handleGitSync('sync'),
      },
      {
        id: 'tasks-run-build',
        category: 'Tasks',
        label: 'Tasks: Run Build Task',
        shortcut: 'Ctrl+Shift+B',
        run: handleTriggerRunBuildTask,
      },
      {
        id: 'run-active-file',
        category: 'Run',
        label: 'Run: Run Active File in Terminal',
        shortcut: 'Ctrl+Alt+N',
        run: () => handleRunActiveFile(),
      },
      {
        id: 'tasks-configure-json',
        category: 'Tasks',
        label: 'Tasks: Open tasks.json & Auto-Detected Tasks',
        run: () => setBottomTab('tasks'),
      },
      {
        id: 'dap-start-continue',
        category: 'Debug',
        label: 'Debug: Start / Continue DAP Session',
        shortcut: 'F5',
        run: () => {
          if (dapState.running) handleContinueDebug();
          else handleStartDebug();
        },
      },
      {
        id: 'dap-stop-session',
        category: 'Debug',
        label: 'Debug: Stop DAP Session',
        shortcut: 'Shift+F5',
        run: handleStopDebug,
      },
      {
        id: 'lsp-manage-servers',
        category: 'Languages',
        label: 'LSP: Manage 10 Bundled Language Servers & Configs',
        run: () => openPanelOrActivity('languages'),
      },
      {
        id: 'ext-manage-openvsx',
        category: 'Extensions',
        label: 'Extensions: Manage WASM Plugins, Open VSX & Local Sideload',
        shortcut: 'Ctrl+Shift+X',
        run: () => openPanelOrActivity('plugins'),
      },
      {
        id: 'prefs-keybindings-ui',
        category: 'Preferences',
        label: 'Preferences: Open Keyboard Shortcuts (keybindings.json & when Clauses)',
        run: () => openPanelOrActivity('settings'),
      },
      {
        id: 'prefs-display-locale',
        category: 'Preferences',
        label: 'Preferences: Configure Display Language (i18n) & Local Settings Sync',
        run: () => openPanelOrActivity('settings'),
      },
      {
        id: 'remote-ssh-wsl',
        category: 'Remote',
        label: 'Remote: Connect to SSH Host or Windows WSL Distro',
        run: () => setRemoteModalOpen(true),
      },
      {
        id: 'markdown-preview-toggle',
        category: 'Markdown',
        label: 'Markdown: Toggle Live Preview / Side-by-Side Split',
        shortcut: 'Ctrl+Shift+V',
        run: () => {
          if (!focusedFile) return;
          const cur = getEffectiveViewMode(focusedFile);
          const next: EditorViewMode =
            cur === 'code'
              ? 'markdown-split'
              : cur === 'markdown-split'
                ? 'markdown-preview'
                : 'code';
          setEditorViewModeByFile((prev) => ({ ...prev, [focusedFile.id]: next }));
          notify(`Markdown preview mode: ${next}`);
        },
      },
      {
        id: 'accessible-help',
        category: 'Help',
        label: 'Help: Accessible Help, Screen Reader Landmarks & Audio Cues',
        shortcut: 'Alt+F1',
        run: () => setAccessibleHelpOpen(true),
      },
      {
        id: 'toggle-audio-cues',
        category: 'Accessibility',
        label: `Accessibility: ${settings.audioCues ? 'Disable' : 'Enable'} Audio Cues`,
        run: () => {
          const next = !settings.audioCues;
          handlePatchSettings({ audioCues: next });
          if (next) playAudioCue('save');
          notify(`Audio cues ${next ? 'enabled' : 'disabled'}`);
        },
      },
      {
        id: 'security-keyring-vault',
        category: 'Security',
        label: 'Security: Open OS Keyring Credential Vault & Privacy Policy',
        run: () => setPlatformSecurityOpen(true),
      },
      {
        id: 'dev-output-logs',
        category: 'Developer',
        label: 'Developer: Show Output / Logs Panel',
        run: () => setBottomTab('output'),
      },
      {
        id: 'dev-process-profiler',
        category: 'Developer',
        label: 'Developer: Open Process Explorer & Performance Profiler',
        run: () => setBottomTab('processes'),
      },
    ],
    [
      workbench.monolithMode,
      workbench.centeredLayout,
      activeGroup,
      focusedFile,
      settings.highContrast,
      settings.fontLigatures,
      settings.errorLens,
      zenMode,
      dapState.running,
      dispatchEditorCommand,
      navigateHistory,
      setGridLayout,
      openSpecialTab,
      toggleFullScreen,
      openPanelOrActivity,
      handleSaveFile,
      handleSaveAllFiles,
      handleToggleViewMode,
      handleCycleEncoding,
      handleDetectIndentation,
      cycleTheme,
      handlePatchSettings,
      zoomEditor,
      commits,
      files,
      gitRepo.currentBranch,
      handleOpenSearchEditor,
      handleGitStageAll,
      handleGitStashPush,
      handleGitSync,
      handleTriggerRunBuildTask,
      handleRunActiveFile,
      handleStartDebug,
      handleContinueDebug,
      handleStopDebug,
      notify,
    ]
  );

  // Global VS Code keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if (e.key === 'Escape') {
        if (remoteModalOpen) setRemoteModalOpen(false);
        else if (accessibleHelpOpen) setAccessibleHelpOpen(false);
        else if (platformSecurityOpen) setPlatformSecurityOpen(false);
        else if (trustModalOpen) setTrustModalOpen(false);
        else if (diffTargetFileId) setDiffTargetFileId(null);
        else if (paletteMode) setPaletteMode(null);
        else if (undoTreeOpen) setUndoTreeOpen(false);
        else if (overlayDrawer) setOverlayDrawer(null);
        else if (findBarMode !== 'closed') setFindBarMode('closed');
        return;
      }

      if (e.key === 'F1' && e.altKey && !mod) {
        e.preventDefault();
        setAccessibleHelpOpen((v) => !v);
        return;
      }

      if (e.key === 'F1' && !mod && !e.altKey) {
        e.preventDefault();
        setPaletteMode('commands');
        return;
      }
      if (e.key === 'F5') {
        e.preventDefault();
        if (mod && e.shiftKey) {
          handleRestartDebug();
        } else if (e.shiftKey) {
          handleStopDebug();
        } else if (dapState.running) {
          handleContinueDebug();
        } else {
          handleStartDebug();
        }
        return;
      }
      if (e.key === 'F6' && !mod && !e.altKey && dapState.running) {
        e.preventDefault();
        handlePauseDebug();
        return;
      }
      if (e.key === 'F10' && !mod && !e.altKey && dapState.running) {
        e.preventDefault();
        handleStepDebug('over');
        return;
      }
      if (e.key === 'F11' && !mod && !e.altKey) {
        e.preventDefault();
        if (dapState.running) {
          handleStepDebug(e.shiftKey ? 'out' : 'in');
        } else {
          toggleFullScreen();
        }
        return;
      }

      if (e.altKey && !mod && !e.shiftKey && e.key === 'ArrowLeft') {
        e.preventDefault();
        navigateHistory(-1);
        return;
      }
      if (e.altKey && !mod && !e.shiftKey && e.key === 'ArrowRight') {
        e.preventDefault();
        navigateHistory(1);
        return;
      }

      if (mod && e.altKey && !e.shiftKey && key === 'n') {
        e.preventDefault();
        handleRunActiveFile();
      } else if (mod && e.altKey && !e.shiftKey && key === 'm') {
        e.preventDefault();
        setWorkbench((p) => ({ ...p, monolithMode: !p.monolithMode }));
      } else if (mod && e.altKey && !e.shiftKey && key === 'b') {
        e.preventDefault();
        setWorkbench((p) => ({
          ...p,
          monolithMode: false,
          secondarySidebarOpen: !p.secondarySidebarOpen,
        }));
      } else if (mod && e.shiftKey && key === 'p') {
        e.preventDefault();
        setPaletteMode('commands');
      } else if (mod && !e.shiftKey && !e.altKey && key === 'p') {
        e.preventDefault();
        setPaletteMode('files');
      } else if (mod && e.shiftKey && key === 'o') {
        e.preventDefault();
        setPaletteMode('symbols');
      } else if (mod && !e.shiftKey && !e.altKey && key === 't') {
        e.preventDefault();
        setPaletteMode('workspace-symbols');
      } else if (mod && e.shiftKey && key === 'g') {
        e.preventDefault();
        openPanelOrActivity('git');
      } else if (mod && !e.shiftKey && !e.altKey && key === 'g') {
        e.preventDefault();
        setPaletteMode('line');
      } else if (mod && e.shiftKey && key === 'e') {
        e.preventDefault();
        openPanelOrActivity('explorer');
      } else if (mod && e.shiftKey && key === 'x') {
        e.preventDefault();
        openPanelOrActivity('plugins');
      } else if (mod && e.shiftKey && key === 'd') {
        e.preventDefault();
        setBottomTab((t) => (t === 'debug' ? null : 'debug'));
      } else if (mod && e.shiftKey && key === 'v') {
        if (focusedFile) {
          e.preventDefault();
          const cur = getEffectiveViewMode(focusedFile);
          const next: EditorViewMode =
            cur === 'code'
              ? 'markdown-split'
              : cur === 'markdown-split'
                ? 'markdown-preview'
                : 'code';
          setEditorViewModeByFile((prev) => ({ ...prev, [focusedFile.id]: next }));
          notify(`Markdown preview mode: ${next}`);
        }
      } else if (mod && e.shiftKey && key === 'm') {
        e.preventDefault();
        if (workbench.monolithMode) {
          setOverlayDrawer((d) => (d === 'problems' ? null : 'problems'));
        } else {
          setWorkbench((p) => ({
            ...p,
            secondarySidebarOpen:
              p.secondarySidebarOpen && p.secondaryView === 'problems' ? false : true,
            secondaryView: 'problems',
          }));
        }
      } else if (mod && e.key === '`') {
        e.preventDefault();
        setBottomTab((t) => (t ? null : 'terminal'));
      } else if (mod && e.shiftKey && !e.altKey && key === 'b') {
        e.preventDefault();
        handleTriggerRunBuildTask();
      } else if (mod && !e.shiftKey && !e.altKey && key === 'b') {
        e.preventDefault();
        if (workbench.monolithMode) {
          setOverlayDrawer((d) => (d === 'explorer' ? null : 'explorer'));
        } else {
          setWorkbench((p) => ({ ...p, primarySidebarOpen: !p.primarySidebarOpen }));
        }
      } else if (mod && e.shiftKey && (key === 'f' || key === 'h')) {
        e.preventDefault();
        openPanelOrActivity('search');
      } else if (mod && !e.shiftKey && !e.altKey && key === 'f') {
        e.preventDefault();
        setFindBarMode('find');
      } else if (mod && !e.shiftKey && !e.altKey && key === 'h') {
        e.preventDefault();
        setFindBarMode('replace');
      } else if (mod && e.altKey && !e.shiftKey && key === 'h') {
        e.preventDefault();
        openPanelOrActivity('history');
      } else if (mod && e.shiftKey && key === 's') {
        e.preventDefault();
        void handleSaveAllFiles();
      } else if (mod && !e.shiftKey && !e.altKey && key === 'u') {
        e.preventDefault();
        setUndoTreeOpen((v) => !v);
      } else if (mod && !e.shiftKey && !e.altKey && e.key === ',') {
        e.preventDefault();
        openPanelOrActivity('settings');
      } else if (mod && !e.shiftKey && !e.altKey && e.key === '\\') {
        e.preventDefault();
        setGridLayout(workbench.gridLayout === 'single' ? 'split-right' : 'single');
      } else if (mod && !e.shiftKey && !e.altKey && ['1', '2', '3', '4'].includes(e.key)) {
        const idx = Number(e.key) - 1;
        const target = workbench.groups[idx];
        if (target) {
          e.preventDefault();
          setWorkbench((p) => ({ ...p, activeGroupId: target.id }));
        }
      } else if (mod && e.key === 'PageDown') {
        e.preventDefault();
        cycleActiveGroupTab(1);
      } else if (mod && e.key === 'PageUp') {
        e.preventDefault();
        cycleActiveGroupTab(-1);
      } else if (mod && !e.shiftKey && !e.altKey && (e.key === '=' || e.key === '+')) {
        e.preventDefault();
        zoomEditor(1);
      } else if (mod && !e.shiftKey && !e.altKey && e.key === '-') {
        e.preventDefault();
        zoomEditor(-1);
      } else if (mod && !e.shiftKey && !e.altKey && e.key === '0') {
        e.preventDefault();
        zoomEditor(0);
      } else if (e.altKey && !mod && !e.shiftKey && key === 'z') {
        e.preventDefault();
        handlePatchSettings({ wordWrap: !settings.wordWrap });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    trustModalOpen,
    diffTargetFileId,
    paletteMode,
    undoTreeOpen,
    overlayDrawer,
    findBarMode,
    workbench.monolithMode,
    workbench.gridLayout,
    workbench.groups,
    settings.wordWrap,
    dapState.running,
    toggleFullScreen,
    navigateHistory,
    openPanelOrActivity,
    handleSaveAllFiles,
    setGridLayout,
    cycleActiveGroupTab,
    zoomEditor,
    handlePatchSettings,
    handleStartDebug,
    handleContinueDebug,
    handlePauseDebug,
    handleStepDebug,
    handleRestartDebug,
    handleStopDebug,
    handleTriggerRunBuildTask,
    handleRunActiveFile,
  ]);

  const themeKey = `${resolvedDark ? 'dark' : 'light'}-${settings.highContrast ? 'hc' : 'std'}-${themeTokens.darkCanvas}-${themeTokens.lightCanvas}`;

  const diffTargetFile = useMemo(
    () => (diffTargetFileId ? files.find((f) => f.id === diffTargetFileId) ?? null : null),
    [diffTargetFileId, files]
  );

  const headCommitForActiveBranch = useMemo(() => {
    const sha = gitRepo.branches[gitRepo.currentBranch];
    return commits.find((c) => c.sha === sha) ?? commits[0] ?? null;
  }, [commits, gitRepo.branches, gitRepo.currentBranch]);

  if (!workbenchReady || files.length === 0) {
    return (
      <div className="h-full w-full flex items-center justify-center bg-canvas text-ink-muted text-[13px]">
        Initializing local workspace...
      </div>
    );
  }

  const workspaceDisplayName = workbench.workspaceRoots.map((r) => r.name).join(' + ');

  const sharedDrawerProps = {
    files,
    activeFile: focusedFile ?? files[0],
    openEditors: openEditorsList,
    workspaceRoots: workbench.workspaceRoots,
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
    onSelectFile: selectFile,
    onOpenFilePreview: openFilePreview,
    onCloseOpenEditor: (groupId: string, fileId: string) =>
      handleCloseTabInGroup(groupId, fileId),
    onJumpToLine: (line: number) =>
      setJumpRequest({ line, col: 0, token: Date.now() + Math.random() }),
    onOpenTrustDialog: () => setTrustModalOpen(true),
    onOpenSearchEditor: handleOpenSearchEditor,
    onCreateFile: handleCreateFile,
    onRenameFile: handleRenameFile,
    onDeleteFile: handleDeleteFile,
    onImportLocalFiles: handleImportLocalFiles,
    onOpenLargeStressFile: handleOpenLargeStressFile,
    onReplaceInFiles: handleReplaceInFiles,
    onSaveSnapshot: async () => {
      const target = focusedFile ?? files[0];
      await saveLocalSnapshot(target.path, target.content, 'Manual snapshot');
      setSnapshots(await listLocalSnapshots(target.path));
      notify('Saved local snapshot');
    },
    onRestoreSnapshot: (snap: HistorySnapshot) => {
      const target = focusedFile ?? files[0];
      updateFileContent(target.id, snap.content, `Restored snapshot (${snap.label})`, 0);
      notify('Restored snapshot locally');
    },
    onRegisterLanguageJsonc: handleRegisterLanguageJsonc,
    onCommitLocal: handleCommitLocal,
    onGitStageFile: handleGitStageFile,
    onGitUnstageFile: handleGitUnstageFile,
    onGitStageAll: handleGitStageAll,
    onGitUnstageAll: handleGitUnstageAll,
    onGitCommit: handleGitCommit,
    onGitCreateBranch: handleGitCreateBranch,
    onGitCheckoutBranch: handleGitCheckoutBranch,
    onGitDeleteBranch: handleGitDeleteBranch,
    onGitCreateTag: handleGitCreateTag,
    onGitStashPush: handleGitStashPush,
    onGitStashPop: handleGitStashPop,
    onGitStashDrop: handleGitStashDrop,
    onGitMergeBranch: handleGitMergeBranch,
    onGitRebaseBranch: handleGitRebaseBranch,
    onGitCherryPick: handleGitCherryPick,
    onGitSync: handleGitSync,
    onGitInitRepo: handleGitInitRepo,
    onGitCloneRepo: handleGitCloneRepo,
    onDiscardFileChanges: handleDiscardFileChanges,
    onOpenDiffViewer: (fileId: string) => setDiffTargetFileId(fileId),
    onTogglePluginEnabled: handleTogglePluginEnabled,
    onTogglePluginCap: handleTogglePluginCap,
    onRunPlugin: handleRunPlugin,
    onInstallPlugin: handleInstallPlugin,
    onUpdatePlugin: handleUpdatePlugin,
    onUninstallPlugin: handleUninstallPlugin,
    onUpdatePluginSetting: handleUpdatePluginSetting,
    workspaceTrusted: workbench.workspaceTrusted,
    profiles: workbench.profiles,
    activeProfileId: workbench.activeProfileId,
    onSelectProfile: handleSelectProfile,
    onRestoreSyncBundle: handleRestoreSyncBundle,
    onSyncToLocalGit: handleSyncToLocalGit,
    onRunCliSimulation: handleRunCliSimulation,
    onNotify: notify,
    onUpdateThemeTokens: handleUpdateThemeTokens,
    onResetThemeTokens: handleResetThemeTokens,
    onOpenThemeEditor: () => openPanelOrActivity('theme'),
    onUpdateSettingsJsonc: handleUpdateSettingsJsonc,
    onPatchSettings: handlePatchSettings,
  };

  const panelNode = bottomTab ? (
    <BottomDrawer
      activeTab={bottomTab}
      panelPosition={workbench.panelPosition}
      workspaceTrusted={workbench.workspaceTrusted}
      files={files}
      commits={commits}
      breakpoints={flatBreakpoints}
      dapBreakpoints={allDapBreakpoints}
      dapWatches={dapWatches}
      launchJsonRaw={launchJsonRaw}
      selectedLaunchName={selectedLaunchName}
      tasksJsonRaw={tasksJsonRaw}
      runningBackgroundTaskIds={runningBackgroundTaskIds}
      runBuildToken={runBuildToken}
      dapState={dapState}
      terminalCommandRequest={terminalCommandRequest}
      terminalSplitToken={terminalSplitToken}
      onSelectTab={setBottomTab}
      onChangePanelPosition={(pos: PanelPosition) =>
        setWorkbench((p) => ({ ...p, panelPosition: pos }))
      }
      onOpenTrustDialog={() => setTrustModalOpen(true)}
      onJumpToFileLine={handleJumpToFilePathLine}
      onSelectLaunchName={setSelectedLaunchName}
      onUpdateLaunchJson={handleUpdateLaunchJson}
      onLaunchDebugConfig={handleLaunchDebugConfig}
      onContinueDebug={handleContinueDebug}
      onPauseDebug={handlePauseDebug}
      onStartDebug={handleStartDebug}
      onStepOver={() => handleStepDebug('over')}
      onStepIn={() => handleStepDebug('in')}
      onStepOut={() => handleStepDebug('out')}
      onRestartDebug={handleRestartDebug}
      onStopDebug={handleStopDebug}
      onSelectStackFrame={handleSelectStackFrame}
      onAddDapBreakpoint={handleAddDapBreakpoint}
      onToggleDapBreakpointEnabled={handleToggleDapBreakpointEnabled}
      onRemoveDapBreakpoint={handleRemoveDapBreakpoint}
      onAddWatch={handleAddWatch}
      onRemoveWatch={handleRemoveWatch}
      onEvaluateRepl={handleEvaluateRepl}
      onClearDebugConsole={handleClearDebugConsole}
      onUpdateTasksJson={handleUpdateTasksJson}
      onStartBackgroundTask={(taskId) =>
        setRunningBackgroundTaskIds((prev) => (prev.includes(taskId) ? prev : [...prev, taskId]))
      }
      onStopBackgroundTask={(taskId) =>
        setRunningBackgroundTaskIds((prev) => prev.filter((id) => id !== taskId))
      }
      onPublishTaskProblems={setTaskProblems}
      onJumpToBreakpoint={(fileId, line) => selectFile(fileId, line)}
      onRemoveBreakpoint={handleToggleBreakpoint}
      onTerminalCreateFile={handleCreateFile}
      onTerminalDeleteFile={handleDeleteFile}
      onTerminalCommitAll={handleTerminalCommitAll}
      workbenchLogs={workbenchLogs}
      onClearLogs={() => setWorkbenchLogs([])}
      remoteTarget={remoteData.activeTarget}
    />
  ) : null;

  const gridContainerClass =
    workbench.gridLayout === 'split-right'
      ? 'grid grid-cols-2 grid-rows-1'
      : workbench.gridLayout === 'split-down'
        ? 'grid grid-cols-1 grid-rows-2'
        : workbench.gridLayout === 'grid'
          ? 'grid grid-cols-2 grid-rows-2'
          : 'grid grid-cols-1 grid-rows-1';

  return (
    <div className="h-full w-full flex flex-col bg-canvas text-ink-primary overflow-hidden">
      <WorkbenchTitleBar
        workspaceName={workspaceDisplayName}
        workspaceTrusted={workbench.workspaceTrusted}
        showMenuBar={workbench.showMenuBar}
        monolithMode={workbench.monolithMode}
        zenMode={zenMode}
        primarySidebarOpen={workbench.primarySidebarOpen}
        secondarySidebarOpen={workbench.secondarySidebarOpen}
        bottomPanelOpen={Boolean(bottomTab)}
        panelPosition={workbench.panelPosition}
        gridLayout={workbench.gridLayout}
        themeMode={settings.theme}
        menus={menuSections}
        onOpenQuickOpen={() => setPaletteMode('files')}
        onTogglePrimarySidebar={() => {
          if (workbench.monolithMode) {
            setOverlayDrawer((d) => (d === 'explorer' ? null : 'explorer'));
          } else {
            setWorkbench((p) => ({ ...p, primarySidebarOpen: !p.primarySidebarOpen }));
          }
        }}
        onToggleSecondarySidebar={() =>
          setWorkbench((p) => ({
            ...p,
            monolithMode: false,
            secondarySidebarOpen: !p.secondarySidebarOpen,
          }))
        }
        onToggleBottomPanel={() => setBottomTab((cur) => (cur ? null : 'terminal'))}
        onToggleMonolithMode={() =>
          setWorkbench((p) => ({ ...p, monolithMode: !p.monolithMode }))
        }
        onCycleTheme={cycleTheme}
        onOpenTrustDialog={() => setTrustModalOpen(true)}
      />

      {/* Main Workbench Horizontal Region */}
      <div className="flex-1 flex min-h-0 min-w-0 overflow-hidden">
        {/* Docked Activity Bar */}
        <ActivityBar
          visible={!zenMode && !workbench.monolithMode && workbench.showActivityBar}
          primarySidebarOpen={workbench.primarySidebarOpen}
          activeActivity={workbench.primaryActivity}
          gitChangedCount={gitChangedCount}
          workspaceTrusted={workbench.workspaceTrusted}
          onSelectActivity={openPanelOrActivity}
          onOpenTrustDialog={() => setTrustModalOpen(true)}
        />

        {/* Docked Primary Sidebar (Hidden in Monolith or Zen mode) */}
        {!zenMode && !workbench.monolithMode && workbench.primarySidebarOpen && (
          <OverlayDrawer
            {...sharedDrawerProps}
            docked
            view={workbench.primaryActivity === 'debug' ? 'explorer' : workbench.primaryActivity}
            onClose={() => setWorkbench((p) => ({ ...p, primarySidebarOpen: false }))}
          />
        )}

        {/* Movable Panel Docked Left */}
        {!zenMode && workbench.panelPosition === 'left' && panelNode}

        {/* Center Stack: Multi-Group Editor Grid + Bottom-Docked Panel */}
        <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
          <div className="flex-1 flex min-h-0 min-w-0 bg-canvas overflow-hidden">
            <main
              className={`flex-1 min-h-0 min-w-0 ${gridContainerClass} gap-px bg-hairline ${
                workbench.centeredLayout
                  ? 'max-w-[940px] mx-auto border-x border-hairline w-full'
                  : ''
              }`}
            >
              {workbench.groups.map((group) => {
                const isGroupActive = group.id === workbench.activeGroupId;
                const activeTabId = group.activeTabId;
                const groupFile =
                  activeTabId && !isSpecialTab(activeTabId)
                    ? filesById.get(activeTabId) ?? null
                    : null;

                return (
                  <section
                    key={group.id}
                    aria-label={`Editor group ${group.id}`}
                    onClick={() => {
                      if (!isGroupActive) {
                        setWorkbench((p) => ({ ...p, activeGroupId: group.id }));
                      }
                    }}
                    className="flex flex-col min-w-0 min-h-0 bg-canvas overflow-hidden"
                  >
                    <EditorGroupTabBar
                      group={group}
                      isActiveGroup={isGroupActive}
                      canCloseGroup={workbench.groups.length > 1}
                      gridLayout={workbench.gridLayout}
                      filesById={filesById}
                      onFocusGroup={() =>
                        setWorkbench((p) => ({ ...p, activeGroupId: group.id }))
                      }
                      onSelectTab={(tabId) =>
                        setWorkbench((p) => ({
                          ...p,
                          activeGroupId: group.id,
                          groups: p.groups.map((g) =>
                            g.id === group.id ? { ...g, activeTabId: tabId } : g
                          ),
                        }))
                      }
                      onPromoteTab={(tabId) =>
                        setWorkbench((p) => ({
                          ...p,
                          groups: p.groups.map((g) =>
                            g.id === group.id
                              ? {
                                  ...g,
                                  tabs: g.tabs.map((t) =>
                                    t.id === tabId ? { ...t, preview: false } : t
                                  ),
                                }
                              : g
                          ),
                        }))
                      }
                      onTogglePinTab={(tabId) =>
                        setWorkbench((p) => ({
                          ...p,
                          groups: p.groups.map((g) =>
                            g.id === group.id ? togglePinTabInGroup(g, tabId) : g
                          ),
                        }))
                      }
                      onCloseTab={(tabId, forcePinned) =>
                        handleCloseTabInGroup(group.id, tabId, forcePinned)
                      }
                      onCloseOtherTabs={(keepId) => handleCloseOtherTabs(group.id, keepId)}
                      onDropTabFromGroup={(srcGroupId, tabId, targetIndex) =>
                        handleDropTabBetweenGroups(srcGroupId, group.id, tabId, targetIndex)
                      }
                      onSetGridLayout={setGridLayout}
                      onCloseGroup={() => closeEditorGroup(group.id)}
                      onRunActiveFile={handleRunActiveFile}
                    />

                    {activeTabId === '__special__:search-editor' ? (
                      <SearchEditorView
                        files={files}
                        initialPattern={searchEditorPattern}
                        onJumpToFileLine={(fileId, line, col) => selectFile(fileId, line, col)}
                        onReplaceInFiles={handleReplaceInFiles}
                      />
                    ) : isSpecialTab(activeTabId) ? (
                      <SpecialWorkbenchView
                        tabId={activeTabId}
                        recentWorkspaces={workbench.recentWorkspaces}
                        completedSteps={workbench.completedWalkthroughSteps}
                        onCreateNewFile={() =>
                          handleCreateFile(`untitled-${files.length + 1}.rs`)
                        }
                        onOpenQuickOpen={() => setPaletteMode('files')}
                        onOpenExplorer={() => openPanelOrActivity('explorer')}
                        onOpenTrustModal={() => setTrustModalOpen(true)}
                        onToggleMonolith={() =>
                          setWorkbench((p) => ({ ...p, monolithMode: !p.monolithMode }))
                        }
                        onCycleTheme={cycleTheme}
                        onOpenTerminal={() => setBottomTab('terminal')}
                        onOpenSpecialTab={openSpecialTab}
                        onToggleWalkthroughStep={(stepId) =>
                          setWorkbench((p) => ({
                            ...p,
                            completedWalkthroughSteps: p.completedWalkthroughSteps.includes(stepId)
                              ? p.completedWalkthroughSteps.filter((s) => s !== stepId)
                              : [...p.completedWalkthroughSteps, stepId],
                          }))
                        }
                        onOpenRecentWorkspace={handleOpenRecentWorkspace}
                      />
                    ) : groupFile ? (
                      getEffectiveViewMode(groupFile) === 'markdown-preview' ? (
                        <MarkdownPreviewPane
                          file={groupFile}
                          viewMode={getEffectiveViewMode(groupFile)}
                          onChangeViewMode={(mode) =>
                            setEditorViewModeByFile((prev) => ({
                              ...prev,
                              [groupFile.id]: mode,
                            }))
                          }
                          onJumpToLine={(line) => {
                            setEditorViewModeByFile((prev) => ({
                              ...prev,
                              [groupFile.id]: 'markdown-split',
                            }));
                            setJumpRequest({
                              line: Math.max(0, line - 1),
                              col: 0,
                              token: Date.now() + Math.random(),
                            });
                          }}
                        />
                      ) : getEffectiveViewMode(groupFile) === 'hex' ||
                        getEffectiveViewMode(groupFile) === 'image' ? (
                        <BinaryImageViewer
                          file={groupFile}
                          viewMode={getEffectiveViewMode(groupFile)}
                          onChangeViewMode={(mode) =>
                            setEditorViewModeByFile((prev) => ({
                              ...prev,
                              [groupFile.id]: mode,
                            }))
                          }
                        />
                      ) : (
                        <div
                          className={`flex-1 min-h-0 min-w-0 flex ${
                            getEffectiveViewMode(groupFile) === 'markdown-split'
                              ? 'divide-x divide-hairline'
                              : ''
                          }`}
                        >
                          <div className="flex-1 min-w-0 min-h-0 flex flex-col">
                        <EditorPane
                          file={groupFile}
                          allFiles={files}
                          languages={languages}
                          settings={settings}
                          diagnostics={
                            isGroupActive
                              ? diagnostics
                              : computeLocalDiagnostics(
                                  groupFile.content,
                                  groupFile.language,
                                  groupFile.largeFileMode
                                )
                          }
                          breakpoints={breakpointsByFile[groupFile.id] ?? []}
                          bookmarks={bookmarksByFile[groupFile.id] ?? []}
                          activeDebugLine={
                            dapState.running && dapState.activeFilePath === groupFile.path
                              ? dapState.activeLine
                              : null
                          }
                          vimMode={vimMode}
                          blameInfo={isGroupActive ? activeBlameInfo : null}
                          isPrimary={group.id === workbench.groups[0]?.id}
                          findBarMode={isGroupActive ? findBarMode : 'closed'}
                          jumpRequest={isGroupActive ? jumpRequest : null}
                          commandRequest={isGroupActive ? commandRequest : null}
                          themeKey={themeKey}
                          onFocusPane={() =>
                            setWorkbench((p) => ({ ...p, activeGroupId: group.id }))
                          }
                          onChangeContent={(next, label, off) =>
                            updateFileContent(groupFile.id, next, label, off)
                          }
                          onCursorChange={(pos, extra) => {
                            if (isGroupActive) {
                              setCursor(pos);
                              setExtraCursorCount(extra);
                            }
                          }}
                          onRecordNavPoint={recordNavPoint}
                          onCloseFindBar={() => setFindBarMode('closed')}
                          onOpenFindBar={(mode) => {
                            setWorkbench((p) => ({ ...p, activeGroupId: group.id }));
                            setFindBarMode(mode);
                          }}
                          onOpenSymbols={() => setPaletteMode('symbols')}
                          onOpenExplorer={() => openPanelOrActivity('explorer')}
                          onUndo={() => handleUndo(groupFile.id)}
                          onRedo={() => handleRedo(groupFile.id)}
                          onSave={() => void handleSaveFile(groupFile.id)}
                          onDropFiles={handleImportLocalFiles}
                          onGotoLocation={(loc) => {
                            selectFile(loc.fileId, loc.line, loc.col);
                            notify(`Jumped to ${loc.symbol} (${loc.filePath}:${loc.line + 1})`);
                          }}
                          onShowReferences={(symbol, locations) => {
                            setReferences({ symbol, locations });
                            if (workbench.monolithMode) {
                              setOverlayDrawer('references');
                            } else {
                              setWorkbench((p) => ({
                                ...p,
                                secondarySidebarOpen: true,
                                secondaryView: 'references',
                              }));
                            }
                          }}
                          onRenameSymbolWorkspace={handleRenameSymbolWorkspace}
                          onToggleBreakpoint={(lineIdx) =>
                            handleToggleBreakpoint(groupFile.id, lineIdx)
                          }
                          onToggleBookmark={(lineIdx) =>
                            handleToggleBookmark(groupFile.id, lineIdx)
                          }
                          onOpenMergeEditor={() => setMergeModalOpen(true)}
                          onToggleHexView={() => handleToggleViewMode(groupFile.id)}
                          headContent={headCommitForActiveBranch?.files[groupFile.path] ?? null}
                          debugVariables={dapState.variables}
                          isDebugPaused={dapState.running && dapState.paused}
                          onOpenDocumentLink={handleOpenDocumentLink}
                          onShowCallHierarchy={handleInspectHierarchySymbol}
                          onShowTypeHierarchy={handleInspectHierarchySymbol}
                          onSendToTerminal={handleSendToTerminal}
                          onEditorBlur={() => {
                            if (
                              settings.autoSaveMode === 'onFocusChange' &&
                              groupFile.content !== groupFile.savedContent
                            ) {
                              void handleSaveFile(groupFile.id);
                            }
                          }}
                          onVimModeChange={setVimMode}
                          onNotify={notify}
                        />
                          </div>
                          {getEffectiveViewMode(groupFile) === 'markdown-split' && (
                            <div className="w-1/2 min-w-0 min-h-0 flex flex-col">
                              <MarkdownPreviewPane
                                file={groupFile}
                                viewMode="markdown-split"
                                onChangeViewMode={(mode) =>
                                  setEditorViewModeByFile((prev) => ({
                                    ...prev,
                                    [groupFile.id]: mode,
                                  }))
                                }
                                onJumpToLine={(line) =>
                                  setJumpRequest({
                                    line: Math.max(0, line - 1),
                                    col: 0,
                                    token: Date.now() + Math.random(),
                                  })
                                }
                              />
                            </div>
                          )}
                        </div>
                      )
                    ) : (
                      <div className="flex-1 flex flex-col items-center justify-center gap-3 text-[12px] text-ink-muted">
                        <span>Empty editor group</span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setPaletteMode('files')}
                            className="px-3 py-1 border border-hairline text-ink-primary hover:bg-subtle"
                          >
                            Quick Open (Ctrl+P)
                          </button>
                          <button
                            type="button"
                            onClick={() => openSpecialTab('__special__:welcome')}
                            className="px-3 py-1 border border-hairline text-ink-secondary hover:text-ink-primary hover:bg-subtle"
                          >
                            Welcome Page
                          </button>
                        </div>
                      </div>
                    )}
                  </section>
                );
              })}
            </main>
          </div>

          {/* Movable Panel Docked Bottom */}
          {!zenMode && workbench.panelPosition === 'bottom' && panelNode}
        </div>

        {/* Movable Panel Docked Right */}
        {!zenMode && workbench.panelPosition === 'right' && panelNode}

        {/* Docked Secondary Sidebar (Outline, Timeline, Problems, References) */}
        {!zenMode && !workbench.monolithMode && (
          <SecondarySidebar
            open={workbench.secondarySidebarOpen}
            view={workbench.secondaryView}
            activeFile={activeTabIsSpecial ? null : focusedFile}
            diagnostics={diagnostics}
            snapshots={snapshots}
            commits={commits}
            references={references}
            bookmarks={allBookmarks}
            callHierarchy={callHierarchy}
            typeHierarchy={typeHierarchy}
            onSelectView={(v: SecondarySidebarView) =>
              setWorkbench((p) => ({ ...p, secondaryView: v }))
            }
            onClose={() => setWorkbench((p) => ({ ...p, secondarySidebarOpen: false }))}
            onJumpToLine={(line) =>
              setJumpRequest({ line, col: 0, token: Date.now() + Math.random() })
            }
            onSelectFile={selectFile}
            onRestoreSnapshot={(snap) => {
              if (!focusedFile) return;
              updateFileContent(focusedFile.id, snap.content, `Restored snapshot (${snap.label})`, 0);
              notify('Restored snapshot locally');
            }}
            onOpenDiffViewer={(fileId) => setDiffTargetFileId(fileId)}
            onRemoveBookmark={(fileId, line) => handleToggleBookmark(fileId, line)}
            onClearBookmarks={() => {
              setBookmarksByFile({});
              notify('Cleared all local bookmarks');
            }}
            onInspectHierarchySymbol={handleInspectHierarchySymbol}
          />
        )}
      </div>

      {/* Status Bar */}
      <StatusStrip
        file={activeTabIsSpecial ? null : focusedFile}
        cursor={cursor}
        extraCursorCount={extraCursorCount}
        lineCount={lineCount}
        diagnostics={diagnostics}
        keymapMode={settings.keymapMode}
        vimMode={vimMode}
        tabSize={settings.tabSize}
        insertSpaces={settings.insertSpaces}
        viewMode={getEffectiveViewMode(activeTabIsSpecial ? null : focusedFile)}
        bottomOpen={Boolean(bottomTab)}
        zenMode={zenMode}
        centeredLayout={workbench.centeredLayout}
        workspaceTrusted={workbench.workspaceTrusted}
        activeProfileName={activeProfile?.name ?? 'Default'}
        gitBranch={gitRepo.currentBranch}
        blameInfo={settings.showGitBlame && !activeTabIsSpecial ? activeBlameInfo : null}
        onOpenGit={() => openPanelOrActivity('git')}
        onToggleEol={toggleEol}
        onCycleEncoding={handleCycleEncoding}
        onDetectIndentation={handleDetectIndentation}
        onToggleViewMode={() => handleToggleViewMode()}
        onOpenProblems={() => {
          if (workbench.monolithMode) {
            setOverlayDrawer('problems');
          } else {
            setWorkbench((p) => ({
              ...p,
              secondarySidebarOpen: true,
              secondaryView: 'problems',
            }));
          }
        }}
        onOpenUndoTree={() => setUndoTreeOpen(true)}
        onOpenLanguages={() => openPanelOrActivity('languages')}
        onCycleKeymap={cycleKeymap}
        onCycleProfile={cycleProfile}
        onOpenTrustDialog={() => setTrustModalOpen(true)}
        onToggleTerminal={() => setBottomTab((cur) => (cur ? null : 'terminal'))}
        onToggleCentered={() =>
          setWorkbench((p) => ({ ...p, centeredLayout: !p.centeredLayout }))
        }
        onToggleZen={() => setZenMode((z) => !z)}
        remoteTarget={remoteData.activeTarget}
        onOpenRemote={() => setRemoteModalOpen(true)}
      />

      {/* Floating Monolith Overlay Drawer (used in Monolith mode or ad-hoc popovers) */}
      <OverlayDrawer
        {...sharedDrawerProps}
        docked={false}
        view={overlayDrawer}
        onClose={() => setOverlayDrawer(null)}
      />

      {/* Workspace Trust, Multi-Root, Profiles & Recent Workspaces Modal */}
      <WorkspaceTrustModal
        open={trustModalOpen}
        workspaceTrusted={workbench.workspaceTrusted}
        workspaceRoots={workbench.workspaceRoots}
        profiles={workbench.profiles}
        activeProfileId={workbench.activeProfileId}
        recentWorkspaces={workbench.recentWorkspaces}
        onClose={() => setTrustModalOpen(false)}
        onSetWorkspaceTrusted={(trusted) => {
          setWorkbench((p) => ({ ...p, workspaceTrusted: trusted }));
          notify(
            trusted
              ? 'Workspace marked as Trusted locally'
              : 'Switched workspace to Restricted Mode'
          );
        }}
        onAddWorkspaceRoot={(name, prefix) => {
          setWorkbench((p) => ({
            ...p,
            workspaceRoots: [
              ...p.workspaceRoots,
              { id: `root-${Date.now()}`, name, prefix },
            ],
          }));
          notify(`Added workspace root "${name}"`);
        }}
        onRemoveWorkspaceRoot={(id) => {
          setWorkbench((p) => ({
            ...p,
            workspaceRoots:
              p.workspaceRoots.length > 1
                ? p.workspaceRoots.filter((r) => r.id !== id)
                : p.workspaceRoots,
          }));
        }}
        onSelectProfile={applyProfile}
        onCreateProfile={createLocalProfile}
        onOpenRecentWorkspace={handleOpenRecentWorkspace}
      />

      <DiffViewerModal
        open={Boolean(diffTargetFile)}
        filePath={diffTargetFile?.path ?? ''}
        baseLabel={`HEAD (${commits[0]?.sha ?? 'initial'})`}
        oldText={
          diffTargetFile
            ? commits[0]?.files[diffTargetFile.path] ?? diffTargetFile.savedContent
            : ''
        }
        newText={diffTargetFile?.content ?? ''}
        onClose={() => setDiffTargetFileId(null)}
      />

      <MergeEditorModal
        open={mergeModalOpen}
        file={focusedFile}
        onApplyResolved={handleApplyMergeResolved}
        onClose={() => setMergeModalOpen(false)}
      />

      <CommandPalette
        mode={paletteMode}
        files={files}
        activeFile={focusedFile}
        recentFileIds={recentFileIds}
        commands={commands}
        maxLine={Math.max(1, lineCount)}
        onClose={() => setPaletteMode(null)}
        onSelectFile={(id, line, col) => selectFile(id, line, col)}
        onJumpToLine={(lineOneBased, colOneBased) =>
          setJumpRequest({
            line: lineOneBased - 1,
            col: colOneBased !== undefined ? Math.max(0, colOneBased - 1) : 0,
            token: Date.now() + Math.random(),
          })
        }
      />

      {focusedFile && (
        <UndoTreeModal
          open={undoTreeOpen}
          fileName={focusedFile.name}
          tree={focusedFile.undoTree}
          onJumpToNode={handleJumpUndoNode}
          onClose={() => setUndoTreeOpen(false)}
        />
      )}

      <RemoteConnectionModal
        open={remoteModalOpen}
        activeTarget={remoteData.activeTarget}
        sshHosts={remoteData.sshHosts}
        wslDistros={remoteData.wslDistros}
        onClose={() => setRemoteModalOpen(false)}
        onConnectLocal={() => {
          const nextTarget: RemoteTargetState = {
            kind: 'local',
            label: 'Local',
            detail: '100% Local Disk Storage',
          };
          setRemoteData((prev) => ({ ...prev, activeTarget: nextTarget }));
          appendLog('Remote', 'INFO', 'Switched back to local workspace.');
          notify('Connected to Local workspace');
          setRemoteModalOpen(false);
        }}
        onConnectSsh={(host: SshHostConfigItem) => {
          const nextTarget: RemoteTargetState = {
            kind: 'ssh',
            label: `SSH: ${host.alias}`,
            detail: `ssh://${host.user}@${host.hostName}:${host.port}${host.remotePath}`,
            sshAlias: host.alias,
            connectedAt: Date.now(),
          };
          setRemoteData((prev) => ({ ...prev, activeTarget: nextTarget }));
          appendLog('Remote', 'INFO', `Connected SSH workspace ${nextTarget.detail}.`);
          notify(`Connected to SSH: ${host.alias}`);
          setRemoteModalOpen(false);
        }}
        onConnectWsl={(distro: WslDistroItem) => {
          const nextTarget: RemoteTargetState = {
            kind: 'wsl',
            label: `WSL: ${distro.name}`,
            detail: `wsl://${distro.name}${distro.defaultPath} (WSL ${distro.wslVersion})`,
            wslDistro: distro.name,
            connectedAt: Date.now(),
          };
          setRemoteData((prev) => ({ ...prev, activeTarget: nextTarget }));
          appendLog('Remote', 'INFO', `Opened Windows WSL workspace ${nextTarget.detail}.`);
          notify(`Connected to WSL: ${distro.name}`);
          setRemoteModalOpen(false);
        }}
        onAddSshHosts={(added) => {
          setRemoteData((prev) => {
            const byAlias = new Map(prev.sshHosts.map((h) => [h.alias, h]));
            added.forEach((h) => byAlias.set(h.alias, h));
            return { ...prev, sshHosts: Array.from(byAlias.values()) };
          });
          appendLog('Remote', 'INFO', `Saved ${added.length} SSH host configuration(s).`);
        }}
        onRemoveSshHost={(alias) => {
          setRemoteData((prev) => ({
            ...prev,
            sshHosts: prev.sshHosts.filter((h) => h.alias !== alias),
          }));
        }}
      />

      <AccessibleHelpModal
        open={accessibleHelpOpen}
        audioCuesEnabled={Boolean(settings.audioCues)}
        highContrastEnabled={settings.highContrast}
        onClose={() => setAccessibleHelpOpen(false)}
        onToggleAudioCues={() => {
          const next = !settings.audioCues;
          handlePatchSettings({ audioCues: next });
          if (next) playAudioCue('save');
        }}
        onToggleHighContrast={() => {
          handlePatchSettings({ highContrast: !settings.highContrast });
        }}
      />

      <PlatformSecurityModal
        open={platformSecurityOpen}
        workspaceTrusted={workbench.workspaceTrusted}
        autoUpdateOptIn={Boolean(settings.autoUpdateOptIn)}
        crashReportingOptIn={Boolean(settings.crashReportingOptIn)}
        sandboxMode={settings.sandboxMode ?? 'standard'}
        credentials={vaultEntries}
        onClose={() => setPlatformSecurityOpen(false)}
        onToggleWorkspaceTrust={() => {
          const next = !workbench.workspaceTrusted;
          setWorkbench((p) => ({ ...p, workspaceTrusted: next }));
          appendLog('Security', 'INFO', next ? 'Workspace marked Trusted.' : 'Switched to Restricted Mode.');
        }}
        onToggleAutoUpdate={() => {
          const next = !settings.autoUpdateOptIn;
          handlePatchSettings({ autoUpdateOptIn: next });
          appendLog('Security', 'INFO', `Opt-in Auto-Update ${next ? 'enabled' : 'disabled'}.`);
        }}
        onToggleCrashReporting={() => {
          const next = !settings.crashReportingOptIn;
          handlePatchSettings({ crashReportingOptIn: next });
          appendLog('Security', 'INFO', `Opt-in Crash Reporting ${next ? 'enabled' : 'disabled'}.`);
        }}
        onChangeSandboxMode={(mode) => {
          handlePatchSettings({ sandboxMode: mode });
        }}
        onAddCredential={(item) => {
          setVaultEntries((prev) => [item, ...prev]);
        }}
        onDeleteCredential={(id) => {
          setVaultEntries((prev) => prev.filter((c) => c.id !== id));
          appendLog('Security', 'WARN', `Deleted credential ${id} from local keyring vault.`);
        }}
        onLogEvent={appendLog}
      />

      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>

      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-9 right-5 z-50 px-3 py-1.5 border border-hairline-strong bg-surface text-[12px] text-ink-primary animate-monolith-modal"
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
}
