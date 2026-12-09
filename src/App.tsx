/**
 * @license
 * SPDX-License-Identifier: MIT OR Apache-2.0
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  BottomDrawerTab,
  CursorPosition,
  DapState,
  DrawerView,
  EditorSettings,
  HistorySnapshot,
  KeymapMode,
  LanguageConfig,
  LocalGitCommit,
  MonochromeThemeTokens,
  PaletteMode,
  SymbolLocation,
  ThemeMode,
  VimMode,
  WasmPluginItem,
  WorkspaceFile,
} from './types/editor';
import {
  createUndoTree,
  formatSettingsAsJsonc,
  pushUndoState,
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
  DEFAULT_THEME_TOKENS,
  applyMonochromeThemeTokens,
  createLocalCommit,
  executeSandboxedPlugin,
  getBlameForLine,
  loadLocalGitCommits,
  loadLocalPlugins,
  loadThemeTokens,
  persistLocalPlugins,
  persistThemeTokens,
} from './engine/phase3Engine';
import { TitleBar } from './components/TitleBar';
import { EditorPane } from './components/EditorPane';
import { StatusStrip } from './components/StatusStrip';
import { OverlayDrawer } from './components/OverlayDrawer';
import { BottomDrawer } from './components/BottomDrawer';
import { DiffViewerModal } from './components/DiffViewerModal';
import { CommandPalette, type PaletteCommand } from './components/CommandPalette';
import { UndoTreeModal } from './components/UndoTreeModal';

export default function App() {
  const initialSettings = useMemo(() => loadLocalSettings(), []);

  const [files, setFiles] = useState<WorkspaceFile[]>([]);
  const [languages, setLanguages] = useState<LanguageConfig[]>(() => loadLocalLanguages());
  const [openTabIds, setOpenTabIds] = useState<string[]>([]);
  const [activeTabId, setActiveTabId] = useState<string>('');
  const [splitTabId, setSplitTabId] = useState<string | null>(null);
  const [focusedPane, setFocusedPane] = useState<'primary' | 'secondary'>('primary');

  const [settings, setSettings] = useState<EditorSettings>(initialSettings.settings);
  const [settingsRawJsonc, setSettingsRawJsonc] = useState<string>(initialSettings.rawJsonc);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [resolvedDark, setResolvedDark] = useState<boolean>(true);

  const [drawer, setDrawer] = useState<DrawerView>(null);
  const [paletteMode, setPaletteMode] = useState<PaletteMode>(null);
  const [undoTreeOpen, setUndoTreeOpen] = useState(false);
  const [findBarOpen, setFindBarOpen] = useState(false);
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
  const [jumpRequest, setJumpRequest] = useState<{ line: number; token: number } | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Phase 3 local state: Git, WASM Plugins, Monochrome Theme Editor, Bottom Drawer, DAP, Keymaps
  const [commits, setCommits] = useState<LocalGitCommit[]>([]);
  const [plugins, setPlugins] = useState<WasmPluginItem[]>(() => loadLocalPlugins());
  const [themeTokens, setThemeTokens] = useState<MonochromeThemeTokens>(() => loadThemeTokens());
  const [bottomTab, setBottomTab] = useState<BottomDrawerTab>(null);
  const [diffTargetFileId, setDiffTargetFileId] = useState<string | null>(null);
  const [breakpointsByFile, setBreakpointsByFile] = useState<Record<string, number[]>>({});
  const [dapState, setDapState] = useState<DapState>({
    running: false,
    paused: false,
    activeFilePath: null,
    activeLine: null,
    stackFrames: [],
    variables: [],
  });
  const [vimMode, setVimMode] = useState<VimMode>('NORMAL');

  const notify = useCallback((msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => {
      setToastMessage((cur) => (cur === msg ? null : cur));
    }, 2000);
  }, []);

  // Load 100% local IndexedDB workspace & session restore on boot
  useEffect(() => {
    let active = true;
    loadLocalFiles().then((loaded) => {
      if (!active) return;
      setFiles(loaded);
      setCommits(loadLocalGitCommits(loaded));
      const savedSession = loadLocalSession();
      const validIds = new Set(loaded.map((f) => f.id));

      if (savedSession && savedSession.openTabIds.some((id) => validIds.has(id))) {
        const restoredTabs = savedSession.openTabIds.filter((id) => validIds.has(id));
        setOpenTabIds(restoredTabs);
        setActiveTabId(
          validIds.has(savedSession.activeTabId) ? savedSession.activeTabId : restoredTabs[0]
        );
        setSplitTabId(
          savedSession.splitTabId && validIds.has(savedSession.splitTabId)
            ? savedSession.splitTabId
            : null
        );
      } else {
        const defaultTabs = loaded.slice(0, 3).map((f) => f.id);
        setOpenTabIds(defaultTabs);
        setActiveTabId(loaded[0]?.id ?? '');
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Persist local session state
  useEffect(() => {
    if (openTabIds.length === 0 || !activeTabId) return;
    persistLocalSession({
      openTabIds,
      activeTabId,
      splitTabId,
      recentFileIds: openTabIds,
    });
  }, [openTabIds, activeTabId, splitTabId]);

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

  const activeFile = useMemo(
    () => files.find((f) => f.id === activeTabId) ?? files[0] ?? null,
    [files, activeTabId]
  );

  const secondaryFile = useMemo(
    () => (splitTabId ? files.find((f) => f.id === splitTabId) ?? null : null),
    [files, splitTabId]
  );

  const focusedFile = focusedPane === 'secondary' && secondaryFile ? secondaryFile : activeFile;

  const openTabs = useMemo(
    () =>
      openTabIds
        .map((id) => files.find((f) => f.id === id))
        .filter((f): f is WorkspaceFile => Boolean(f)),
    [openTabIds, files]
  );

  const diagnostics = useMemo(
    () =>
      focusedFile
        ? computeLocalDiagnostics(focusedFile.content, focusedFile.language, focusedFile.largeFileMode)
        : [],
    [focusedFile]
  );

  const lineCount = useMemo(
    () => (focusedFile ? focusedFile.content.split('\n').length : 0),
    [focusedFile]
  );

  useEffect(() => {
    if (!focusedFile) return;
    listLocalSnapshots(focusedFile.path).then(setSnapshots);
  }, [focusedFile?.path, drawer]);

  const selectFile = useCallback(
    (fileId: string, jumpLine?: number) => {
      setOpenTabIds((prev) => (prev.includes(fileId) ? prev : [...prev, fileId]));
      if (focusedPane === 'secondary' && splitTabId) {
        setSplitTabId(fileId);
      } else {
        setActiveTabId(fileId);
      }
      if (jumpLine !== undefined) {
        setJumpRequest({ line: jumpLine, token: Date.now() });
      }
    },
    [focusedPane, splitTabId]
  );

  const closeTab = useCallback(
    (fileId: string) => {
      setOpenTabIds((prev) => {
        if (prev.length <= 1) return prev;
        const next = prev.filter((id) => id !== fileId);
        if (activeTabId === fileId) {
          setActiveTabId(next[Math.max(0, next.length - 1)]);
        }
        if (splitTabId === fileId) {
          setSplitTabId(null);
        }
        return next;
      });
    },
    [activeTabId, splitTabId]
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
    },
    []
  );

  const handleSaveFile = useCallback(
    async (fileId?: string) => {
      const target = files.find((f) => f.id === (fileId ?? focusedFile?.id));
      if (!target) return;

      const finalContent =
        settings.formatOnSave && !target.largeFileMode
          ? formatLocalDocument(
              target.content,
              target.language,
              settings.tabSize,
              settings.insertSpaces
            )
          : target.content;

      const saved: WorkspaceFile = {
        ...target,
        content: finalContent,
        savedContent: finalContent,
        updatedAt: Date.now(),
        undoTree:
          finalContent !== target.content && !target.largeFileMode
            ? pushUndoState(target.undoTree, finalContent, 'Format on save', 0)
            : target.undoTree,
      };
      setFiles((prev) => prev.map((f) => (f.id === saved.id ? saved : f)));
      await saveLocalFileRecord(saved);
      if (!saved.largeFileMode) {
        await saveLocalSnapshot(saved.path, saved.content, 'Saved locally');
        const refreshed = await listLocalSnapshots(saved.path);
        setSnapshots(refreshed);
      }
      notify(
        settings.formatOnSave && !target.largeFileMode
          ? `Formatted & saved ${saved.name} locally`
          : `Saved ${saved.name} locally`
      );
    },
    [files, focusedFile, settings.formatOnSave, settings.tabSize, settings.insertSpaces, notify]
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
      const clean = path.replace(/^\/+/, '');
      const name = clean.split('/').pop() ?? clean;
      const newFile: WorkspaceFile = {
        id: `file-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        path: clean,
        name,
        content: '',
        savedContent: '',
        language: detectLanguage(clean, '', languages),
        encoding: 'UTF-8',
        eol: 'LF',
        largeFileMode: false,
        readOnly: false,
        updatedAt: Date.now(),
        undoTree: createUndoTree('', 'Created local file'),
      };
      setFiles((prev) => [...prev, newFile].sort((a, b) => a.path.localeCompare(b.path)));
      void saveLocalFileRecord(newFile);
      selectFile(newFile.id);
    },
    [selectFile, languages]
  );

  const handleDeleteFile = useCallback(
    (fileId: string) => {
      setFiles((prev) => {
        if (prev.length <= 1) return prev;
        return prev.filter((f) => f.id !== fileId);
      });
      closeTab(fileId);
      void deleteLocalFileRecord(fileId);
    },
    [closeTab]
  );

  const handleImportLocalFiles = useCallback(
    (fileList: FileList) => {
      Array.from(fileList).forEach((rawFile) => {
        const reader = new FileReader();
        reader.onload = () => {
          const text = typeof reader.result === 'string' ? reader.result : '';
          const isLarge = text.length > 500_000;
          const imported: WorkspaceFile = {
            id: `file-import-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            path: rawFile.name,
            name: rawFile.name,
            content: text,
            savedContent: text,
            language: detectLanguage(rawFile.name, text, languages),
            encoding: 'UTF-8',
            eol: text.includes('\r\n') ? 'CRLF' : 'LF',
            largeFileMode: isLarge,
            readOnly: false,
            updatedAt: Date.now(),
            undoTree: createUndoTree(text, 'Imported from local disk'),
          };
          setFiles((prev) => [...prev, imported]);
          void saveLocalFileRecord(imported);
          selectFile(imported.id);
          notify(`Opened ${rawFile.name} locally`);
        };
        reader.readAsText(rawFile);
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

  const handleRegisterLanguageJsonc = useCallback(
    (rawJsonc: string): string | null => {
      const res = saveCustomLanguageFromJsonc(rawJsonc, languages);
      if (res.error || !res.languages || !res.added) {
        return res.error ?? 'Invalid language definition';
      }
      setLanguages(res.languages);
      // Re-detect languages on open files so newly added extensions activate immediately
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
      notify(`Renamed ${oldName} to ${newName} (${totalCount} edits across ${touchedFiles} file(s))`);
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

  const cycleTheme = useCallback(() => {
    const order: ThemeMode[] = ['dark', 'light', 'system'];
    const next = order[(order.indexOf(settings.theme) + 1) % order.length];
    handlePatchSettings({ theme: next });
  }, [settings.theme, handlePatchSettings]);

  const toggleSplit = useCallback(() => {
    if (splitTabId) {
      setSplitTabId(null);
      setFocusedPane('primary');
    } else {
      const alternate = files.find((f) => f.id !== activeTabId) ?? activeFile;
      if (alternate) setSplitTabId(alternate.id);
    }
  }, [splitTabId, files, activeTabId, activeFile]);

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

  const handleCommitLocal = useCallback(
    (stagedPaths: string[], message: string) => {
      const next = createLocalCommit(commits, files, stagedPaths, message);
      setCommits(next);
      notify(`Committed ${stagedPaths.length} file(s) locally (${next[0]?.sha ?? ''})`);
    },
    [commits, files, notify]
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
      const target = focusedFile ?? activeFile;
      if (!target) return;
      const res = executeSandboxedPlugin(plugin, target);
      if (res.nextContent !== undefined && res.nextContent !== target.content) {
        updateFileContent(target.id, res.nextContent, `Plugin: ${plugin.name}`, 0);
      }
      notify(res.message);
    },
    [focusedFile, activeFile, updateFileContent, notify]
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

  const buildDebugFrameVars = useCallback(
    (file: WorkspaceFile, lineIdx: number) => {
      const text = file.content.split('\n')[lineIdx] ?? '';
      return [
        { name: 'file', value: `"${file.name}"`, type: '&str' },
        { name: 'line_idx', value: String(lineIdx + 1), type: 'usize' },
        { name: 'line_bytes', value: String(new TextEncoder().encode(text).length), type: 'usize' },
        { name: 'eol', value: file.eol, type: 'LineEnding' },
      ];
    },
    []
  );

  const handleStartDebug = useCallback(() => {
    const firstBp = flatBreakpoints[0];
    const targetFile =
      (firstBp ? files.find((f) => f.id === firstBp.fileId) : null) ?? focusedFile ?? activeFile;
    if (!targetFile) return;
    const startLine = firstBp ? firstBp.line : Math.max(0, cursor.line);
    setDapState({
      running: true,
      paused: true,
      activeFilePath: targetFile.path,
      activeLine: startLine,
      stackFrames: [
        { id: 1, name: 'main', filePath: targetFile.path, line: startLine },
        { id: 2, name: 'return_core::Buffer::open', filePath: 'crates/return-core/src/buffer.rs', line: 12 },
      ],
      variables: buildDebugFrameVars(targetFile, startLine),
    });
    selectFile(targetFile.id, startLine);
    notify(`DAP session paused at ${targetFile.name}:${startLine + 1}`);
  }, [flatBreakpoints, files, focusedFile, activeFile, cursor.line, buildDebugFrameVars, selectFile, notify]);

  const handleStepDebug = useCallback(
    (mode: 'over' | 'in') => {
      if (!dapState.running || !dapState.activeFilePath || dapState.activeLine === null) return;
      const target = files.find((f) => f.path === dapState.activeFilePath);
      if (!target) return;
      const maxLine = Math.max(0, target.content.split('\n').length - 1);
      const nextLine = Math.min(maxLine, dapState.activeLine + 1);
      setDapState((prev) => ({
        ...prev,
        activeLine: nextLine,
        stackFrames:
          mode === 'in'
            ? [
                { id: Date.now(), name: 'step_inner', filePath: target.path, line: nextLine },
                ...prev.stackFrames.slice(0, 3),
              ]
            : prev.stackFrames.map((f, idx) => (idx === 0 ? { ...f, line: nextLine } : f)),
        variables: buildDebugFrameVars(target, nextLine),
      }));
      setJumpRequest({ line: nextLine, token: Date.now() });
    },
    [dapState, files, buildDebugFrameVars]
  );

  const handleStopDebug = useCallback(() => {
    setDapState({
      running: false,
      paused: false,
      activeFilePath: null,
      activeLine: null,
      stackFrames: [],
      variables: [],
    });
    notify('Stopped local DAP debug session');
  }, [notify]);

  const activeBlameInfo = useMemo(() => {
    if (!settings.showGitBlame || !focusedFile) return null;
    const currentLineText = focusedFile.content.split('\n')[cursor.line] ?? '';
    return getBlameForLine(commits, focusedFile.path, currentLineText);
  }, [settings.showGitBlame, focusedFile, cursor.line, commits]);

  const commands = useMemo<PaletteCommand[]>(
    () => [
      {
        id: 'files',
        category: 'View',
        label: 'Toggle File Explorer',
        shortcut: 'Ctrl+B',
        run: () => setDrawer((d) => (d === 'explorer' ? null : 'explorer')),
      },
      {
        id: 'quick-open',
        category: 'Navigate',
        label: 'Quick File Open (Fuzzy)',
        shortcut: 'Ctrl+P',
        run: () => setPaletteMode('files'),
      },
      {
        id: 'goto-line',
        category: 'Navigate',
        label: 'Go to Line',
        shortcut: 'Ctrl+G',
        run: () => setPaletteMode('line'),
      },
      {
        id: 'find',
        category: 'Edit',
        label: 'Find & Replace (Regex)',
        shortcut: 'Ctrl+F',
        run: () => setFindBarOpen(true),
      },
      {
        id: 'workspace-search',
        category: 'Search',
        label: 'Multi-File Workspace Search',
        shortcut: 'Ctrl+Shift+F',
        run: () => setDrawer('search'),
      },
      {
        id: 'languages-lsp',
        category: 'Intelligence',
        label: 'Configure Languages, Grammars & Local LSP',
        run: () => setDrawer('languages'),
      },
      {
        id: 'format-doc',
        category: 'Intelligence',
        label: 'Format Active Document',
        shortcut: 'Shift+Alt+F',
        run: () => {
          if (!focusedFile || focusedFile.largeFileMode) return;
          const formatted = formatLocalDocument(
            focusedFile.content,
            focusedFile.language,
            settings.tabSize,
            settings.insertSpaces
          );
          updateFileContent(focusedFile.id, formatted, 'Format document', 0);
          notify(`Formatted ${focusedFile.name}`);
        },
      },
      {
        id: 'format-on-save',
        category: 'Intelligence',
        label: settings.formatOnSave ? 'Disable Format on Save' : 'Enable Format on Save',
        run: () => handlePatchSettings({ formatOnSave: !settings.formatOnSave }),
      },
      {
        id: 'save',
        category: 'File',
        label: 'Save File Locally',
        shortcut: 'Ctrl+S',
        run: () => void handleSaveFile(),
      },
      {
        id: 'history',
        category: 'File',
        label: 'Local File History Snapshots',
        shortcut: 'Ctrl+H',
        run: () => setDrawer('history'),
      },
      {
        id: 'undo-tree',
        category: 'Edit',
        label: 'Open Branching Undo Tree',
        shortcut: 'Ctrl+U',
        run: () => setUndoTreeOpen(true),
      },
      {
        id: 'problems',
        category: 'Diagnostics',
        label: 'Inspect Errors & Warnings',
        run: () => setDrawer('problems'),
      },
      {
        id: 'settings',
        category: 'Preferences',
        label: 'Open Local Settings (JSONC)',
        shortcut: 'Ctrl+,',
        run: () => setDrawer('settings'),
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
        id: 'word-wrap',
        category: 'View',
        label: settings.wordWrap ? 'Disable Word Wrap' : 'Enable Word Wrap',
        shortcut: 'Alt+Z',
        run: () => handlePatchSettings({ wordWrap: !settings.wordWrap }),
      },
      {
        id: 'minimap',
        category: 'View',
        label: settings.minimap ? 'Hide Canvas Minimap' : 'Show Canvas Minimap',
        run: () => handlePatchSettings({ minimap: !settings.minimap }),
      },
      {
        id: 'split',
        category: 'View',
        label: splitTabId ? 'Close Split Pane' : 'Open Split Pane',
        run: toggleSplit,
      },
      {
        id: 'zen',
        category: 'View',
        label: zenMode ? 'Exit Distraction-Free Focus' : 'Enter Distraction-Free Focus',
        run: () => setZenMode((z) => !z),
      },
      {
        id: 'git-panel',
        category: 'Git',
        label: 'Open Local Git Status, Commit & History',
        shortcut: 'Ctrl+Shift+G',
        run: () => setDrawer((d) => (d === 'git' ? null : 'git')),
      },
      {
        id: 'diff-viewer',
        category: 'Git',
        label: 'Open Monochrome Diff Viewer for Active File',
        run: () => {
          const target = focusedFile ?? activeFile;
          if (target) setDiffTargetFileId(target.id);
        },
      },
      {
        id: 'git-blame',
        category: 'Git',
        label: settings.showGitBlame ? 'Hide Inline Git Blame' : 'Show Inline Git Blame',
        run: () => handlePatchSettings({ showGitBlame: !settings.showGitBlame }),
      },
      {
        id: 'terminal',
        category: 'Tools',
        label: 'Toggle Integrated Terminal',
        shortcut: 'Ctrl+`',
        run: () => setBottomTab((t) => (t === 'terminal' ? null : 'terminal')),
      },
      {
        id: 'tasks',
        category: 'Tools',
        label: 'Open Local Task Runner',
        run: () => setBottomTab('tasks'),
      },
      {
        id: 'debugger',
        category: 'Tools',
        label: 'Open Local Debugger (DAP)',
        run: () => setBottomTab('debug'),
      },
      {
        id: 'plugins',
        category: 'Plugins',
        label: 'Manage WASM Plugins (Extism Sandbox)',
        run: () => setDrawer((d) => (d === 'plugins' ? null : 'plugins')),
      },
      {
        id: 'theme-editor',
        category: 'Appearance',
        label: 'Open Monochrome Theme Editor',
        run: () => setDrawer((d) => (d === 'theme' ? null : 'theme')),
      },
      {
        id: 'keymap-cycle',
        category: 'Preferences',
        label: `Cycle Keybindings (Current: ${settings.keymapMode.toUpperCase()})`,
        run: cycleKeymap,
      },
      {
        id: 'large-stress',
        category: 'Benchmark',
        label: 'Open 100,000-Line Large File Mode Test',
        run: handleOpenLargeStressFile,
      },
    ],
    [
      focusedFile,
      activeFile,
      settings.tabSize,
      settings.insertSpaces,
      settings.formatOnSave,
      settings.highContrast,
      settings.wordWrap,
      settings.minimap,
      settings.showGitBlame,
      settings.keymapMode,
      updateFileContent,
      notify,
      handlePatchSettings,
      handleSaveFile,
      cycleTheme,
      cycleKeymap,
      splitTabId,
      toggleSplit,
      zenMode,
      handleOpenLargeStressFile,
    ]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if (e.key === 'Escape') {
        if (diffTargetFileId) setDiffTargetFileId(null);
        else if (paletteMode) setPaletteMode(null);
        else if (undoTreeOpen) setUndoTreeOpen(false);
        else if (drawer) setDrawer(null);
        else if (findBarOpen) setFindBarOpen(false);
        return;
      }

      if (mod && e.shiftKey && key === 'p') {
        e.preventDefault();
        setPaletteMode('commands');
      } else if (mod && !e.shiftKey && key === 'p') {
        e.preventDefault();
        setPaletteMode('files');
      } else if (mod && e.shiftKey && key === 'g') {
        e.preventDefault();
        setDrawer((d) => (d === 'git' ? null : 'git'));
      } else if (mod && !e.shiftKey && key === 'g') {
        e.preventDefault();
        setPaletteMode('line');
      } else if (mod && e.key === '`') {
        e.preventDefault();
        setBottomTab((t) => (t ? null : 'terminal'));
      } else if (mod && !e.shiftKey && key === 'b') {
        e.preventDefault();
        setDrawer((d) => (d === 'explorer' ? null : 'explorer'));
      } else if (mod && e.shiftKey && key === 'f') {
        e.preventDefault();
        setDrawer((d) => (d === 'search' ? null : 'search'));
      } else if (mod && !e.shiftKey && key === 'f') {
        e.preventDefault();
        setFindBarOpen(true);
      } else if (mod && !e.shiftKey && key === 'h') {
        e.preventDefault();
        setDrawer((d) => (d === 'history' ? null : 'history'));
      } else if (mod && !e.shiftKey && key === 'u') {
        e.preventDefault();
        setUndoTreeOpen((v) => !v);
      } else if (mod && e.key === ',') {
        e.preventDefault();
        setDrawer((d) => (d === 'settings' ? null : 'settings'));
      } else if (e.altKey && !mod && key === 'z') {
        e.preventDefault();
        handlePatchSettings({ wordWrap: !settings.wordWrap });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    diffTargetFileId,
    paletteMode,
    undoTreeOpen,
    drawer,
    findBarOpen,
    settings.wordWrap,
    handlePatchSettings,
  ]);

  const themeKey = `${resolvedDark ? 'dark' : 'light'}-${settings.highContrast ? 'hc' : 'std'}-${themeTokens.darkCanvas}-${themeTokens.lightCanvas}`;

  const diffTargetFile = useMemo(
    () => (diffTargetFileId ? files.find((f) => f.id === diffTargetFileId) ?? null : null),
    [diffTargetFileId, files]
  );

  if (!activeFile) {
    return (
      <div className="h-full w-full flex items-center justify-center bg-canvas text-ink-muted text-[13px]">
        Initializing local workspace...
      </div>
    );
  }

  return (
    <div className="h-full w-full flex flex-col bg-canvas text-ink-primary overflow-hidden">
      <TitleBar
        openTabs={openTabs}
        activeTabId={activeTabId}
        splitEnabled={Boolean(splitTabId)}
        activeDrawer={drawer}
        bottomOpen={Boolean(bottomTab)}
        themeMode={settings.theme}
        zenMode={zenMode}
        onSelectTab={(id) => {
          setFocusedPane('primary');
          setActiveTabId(id);
        }}
        onCloseTab={closeTab}
        onToggleDrawer={(view) => setDrawer((cur) => (cur === view ? null : view))}
        onToggleTerminal={() => setBottomTab((cur) => (cur ? null : 'terminal'))}
        onOpenPalette={() => setPaletteMode('commands')}
        onToggleSplit={toggleSplit}
        onCycleTheme={cycleTheme}
      />

      <main className="flex-1 flex min-h-0 min-w-0 divide-x divide-hairline">
        <EditorPane
          file={activeFile}
          allFiles={files}
          languages={languages}
          settings={settings}
          diagnostics={
            focusedPane === 'primary'
              ? diagnostics
              : computeLocalDiagnostics(
                  activeFile.content,
                  activeFile.language,
                  activeFile.largeFileMode
                )
          }
          breakpoints={breakpointsByFile[activeFile.id] ?? []}
          activeDebugLine={
            dapState.running && dapState.activeFilePath === activeFile.path
              ? dapState.activeLine
              : null
          }
          vimMode={vimMode}
          blameInfo={focusedPane === 'primary' ? activeBlameInfo : null}
          isPrimary
          findBarOpen={findBarOpen && focusedPane === 'primary'}
          jumpRequest={focusedPane === 'primary' ? jumpRequest : null}
          themeKey={themeKey}
          onFocusPane={() => setFocusedPane('primary')}
          onChangeContent={(next, label, off) => updateFileContent(activeFile.id, next, label, off)}
          onCursorChange={(pos, extra) => {
            setCursor(pos);
            setExtraCursorCount(extra);
          }}
          onCloseFindBar={() => setFindBarOpen(false)}
          onUndo={() => handleUndo(activeFile.id)}
          onRedo={() => handleRedo(activeFile.id)}
          onSave={() => void handleSaveFile(activeFile.id)}
          onDropFiles={handleImportLocalFiles}
          onGotoLocation={(loc) => {
            selectFile(loc.fileId, loc.line);
            notify(`Jumped to ${loc.symbol} (${loc.filePath}:${loc.line + 1})`);
          }}
          onShowReferences={(symbol, locations) => {
            setReferences({ symbol, locations });
            setDrawer('references');
          }}
          onRenameSymbolWorkspace={handleRenameSymbolWorkspace}
          onToggleBreakpoint={(lineIdx) => handleToggleBreakpoint(activeFile.id, lineIdx)}
          onVimModeChange={setVimMode}
          onNotify={notify}
        />

        {secondaryFile && (
          <EditorPane
            file={secondaryFile}
            allFiles={files}
            languages={languages}
            settings={settings}
            diagnostics={computeLocalDiagnostics(
              secondaryFile.content,
              secondaryFile.language,
              secondaryFile.largeFileMode
            )}
            breakpoints={breakpointsByFile[secondaryFile.id] ?? []}
            activeDebugLine={
              dapState.running && dapState.activeFilePath === secondaryFile.path
                ? dapState.activeLine
                : null
            }
            vimMode={vimMode}
            blameInfo={focusedPane === 'secondary' ? activeBlameInfo : null}
            isPrimary={false}
            findBarOpen={findBarOpen && focusedPane === 'secondary'}
            jumpRequest={focusedPane === 'secondary' ? jumpRequest : null}
            themeKey={themeKey}
            onFocusPane={() => setFocusedPane('secondary')}
            onChangeContent={(next, label, off) =>
              updateFileContent(secondaryFile.id, next, label, off)
            }
            onCursorChange={(pos, extra) => {
              setCursor(pos);
              setExtraCursorCount(extra);
            }}
            onCloseFindBar={() => setFindBarOpen(false)}
            onUndo={() => handleUndo(secondaryFile.id)}
            onRedo={() => handleRedo(secondaryFile.id)}
            onSave={() => void handleSaveFile(secondaryFile.id)}
            onDropFiles={handleImportLocalFiles}
            onGotoLocation={(loc) => {
              selectFile(loc.fileId, loc.line);
              notify(`Jumped to ${loc.symbol} (${loc.filePath}:${loc.line + 1})`);
            }}
            onShowReferences={(symbol, locations) => {
              setReferences({ symbol, locations });
              setDrawer('references');
            }}
            onRenameSymbolWorkspace={handleRenameSymbolWorkspace}
            onToggleBreakpoint={(lineIdx) => handleToggleBreakpoint(secondaryFile.id, lineIdx)}
            onVimModeChange={setVimMode}
            onNotify={notify}
          />
        )}
      </main>

      <BottomDrawer
        activeTab={bottomTab}
        files={files}
        commits={commits}
        breakpoints={flatBreakpoints}
        dapState={dapState}
        onSelectTab={setBottomTab}
        onStartDebug={handleStartDebug}
        onStepOver={() => handleStepDebug('over')}
        onStepIn={() => handleStepDebug('in')}
        onStopDebug={handleStopDebug}
        onJumpToBreakpoint={(fileId, line) => selectFile(fileId, line)}
        onRemoveBreakpoint={handleToggleBreakpoint}
      />

      <StatusStrip
        file={focusedFile ?? activeFile}
        cursor={cursor}
        extraCursorCount={extraCursorCount}
        lineCount={lineCount}
        diagnostics={diagnostics}
        keymapMode={settings.keymapMode}
        vimMode={vimMode}
        bottomOpen={Boolean(bottomTab)}
        zenMode={zenMode}
        onToggleEol={toggleEol}
        onOpenProblems={() => setDrawer('problems')}
        onOpenUndoTree={() => setUndoTreeOpen(true)}
        onOpenLanguages={() => setDrawer('languages')}
        onCycleKeymap={cycleKeymap}
        onToggleTerminal={() => setBottomTab((cur) => (cur ? null : 'terminal'))}
        onToggleZen={() => setZenMode((z) => !z)}
      />

      <OverlayDrawer
        view={drawer}
        files={files}
        activeFile={focusedFile ?? activeFile}
        diagnostics={diagnostics}
        snapshots={snapshots}
        languages={languages}
        references={references}
        commits={commits}
        plugins={plugins}
        themeTokens={themeTokens}
        settings={settings}
        settingsRawJsonc={settingsRawJsonc}
        settingsError={settingsError}
        onClose={() => setDrawer(null)}
        onSelectFile={selectFile}
        onCreateFile={handleCreateFile}
        onDeleteFile={handleDeleteFile}
        onImportLocalFiles={handleImportLocalFiles}
        onOpenLargeStressFile={handleOpenLargeStressFile}
        onSaveSnapshot={async () => {
          const target = focusedFile ?? activeFile;
          await saveLocalSnapshot(target.path, target.content, 'Manual snapshot');
          setSnapshots(await listLocalSnapshots(target.path));
          notify('Saved local snapshot');
        }}
        onRestoreSnapshot={(snap) => {
          const target = focusedFile ?? activeFile;
          updateFileContent(target.id, snap.content, `Restored snapshot (${snap.label})`, 0);
          notify('Restored snapshot locally');
        }}
        onRegisterLanguageJsonc={handleRegisterLanguageJsonc}
        onCommitLocal={handleCommitLocal}
        onOpenDiffViewer={(fileId) => setDiffTargetFileId(fileId)}
        onTogglePluginEnabled={handleTogglePluginEnabled}
        onTogglePluginCap={handleTogglePluginCap}
        onRunPlugin={handleRunPlugin}
        onUpdateThemeTokens={handleUpdateThemeTokens}
        onResetThemeTokens={handleResetThemeTokens}
        onOpenThemeEditor={() => setDrawer('theme')}
        onUpdateSettingsJsonc={handleUpdateSettingsJsonc}
        onPatchSettings={handlePatchSettings}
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

      <CommandPalette
        mode={paletteMode}
        files={files}
        commands={commands}
        maxLine={Math.max(1, lineCount)}
        onClose={() => setPaletteMode(null)}
        onSelectFile={(id) => selectFile(id)}
        onJumpToLine={(lineOneBased) =>
          setJumpRequest({ line: lineOneBased - 1, token: Date.now() })
        }
      />

      <UndoTreeModal
        open={undoTreeOpen}
        fileName={(focusedFile ?? activeFile).name}
        tree={(focusedFile ?? activeFile).undoTree}
        onJumpToNode={handleJumpUndoNode}
        onClose={() => setUndoTreeOpen(false)}
      />

      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-10 right-5 z-50 px-3 py-1.5 border border-hairline-strong bg-surface text-[12px] text-ink-primary animate-monolith-modal"
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
}
