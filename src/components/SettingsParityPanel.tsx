import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Download,
  GitBranch,
  Globe,
  Keyboard,
  Lock,
  Plus,
  Terminal,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  EditorSettings,
  KeybindingEntry,
  KeymapMode,
  MonochromeThemeTokens,
  ScopedSettingsStore,
  SettingsScopeId,
  SupportedLocaleId,
  ThemeMode,
  WasmPluginItem,
  WorkspaceProfile,
} from '../types/editor';
import { SUPPORTED_LOCALES } from '../i18n/locales';
import {
  FILE_ICON_THEMES,
  PRODUCT_ICON_THEMES,
  decryptLocalSyncBundle,
  detectHostDesktopOs,
  detectLinuxDeConflicts,
  encryptLocalSyncBundle,
  evaluateWhenClause,
  formatShortcutForOs,
  formatVsCodeSettingsJsonc,
  getDefaultKeybindings,
  loadScopedSettings,
  loadUserKeybindings,
  persistScopedSettings,
  persistUserKeybindings,
  resolveDefaultEolForOs,
} from '../engine/phase8Engine';

interface SettingsParityPanelProps {
  settings: EditorSettings;
  settingsRawJsonc: string;
  settingsError: string | null;
  themeTokens: MonochromeThemeTokens;
  plugins: WasmPluginItem[];
  activeLanguage: string;
  workspaceTrusted: boolean;
  profiles: WorkspaceProfile[];
  activeProfileId: string;
  onPatchSettings: (patch: Partial<EditorSettings>) => void;
  onUpdateSettingsJsonc: (raw: string) => void;
  onOpenThemeEditor: () => void;
  onSelectProfile?: (profileId: string) => void;
  onRestoreSyncBundle?: (payload: {
    settings: EditorSettings;
    themeTokens: MonochromeThemeTokens;
  }) => void;
  onSyncToLocalGit?: (summary: string) => void;
  onRunCliSimulation?: (cmdLine: string) => void;
  onNotify: (msg: string) => void;
}

type SettingsTab = 'settings' | 'keybindings' | 'sync' | 'cli';

export const SettingsParityPanel: React.FC<SettingsParityPanelProps> = ({
  settings,
  settingsRawJsonc,
  settingsError,
  themeTokens,
  plugins,
  activeLanguage,
  workspaceTrusted,
  profiles,
  activeProfileId,
  onPatchSettings,
  onUpdateSettingsJsonc,
  onOpenThemeEditor,
  onSelectProfile,
  onRestoreSyncBundle,
  onSyncToLocalGit,
  onRunCliSimulation,
  onNotify,
}) => {
  const [activeTab, setActiveTab] = useState<SettingsTab>('settings');
  const [scope, setScope] = useState<SettingsScopeId>('user');
  const [scopeLang, setScopeLang] = useState<string>(activeLanguage || 'rust');
  const [scopedStore, setScopedStore] = useState<ScopedSettingsStore>(() => loadScopedSettings());
  const [settingSearch, setSettingSearch] = useState('');
  const [showRawJson, setShowRawJson] = useState(false);

  // Keybindings state
  const [kbQuery, setKbQuery] = useState('');
  const [showKbJson, setShowKbJson] = useState(false);
  const [userKeybindings, setUserKeybindings] = useState<KeybindingEntry[]>(() =>
    loadUserKeybindings()
  );
  const [kbJsonDraft, setKbJsonDraft] = useState(() =>
    JSON.stringify(loadUserKeybindings(), null, 2)
  );
  const [newKbKey, setNewKbKey] = useState('Ctrl+Alt+R');
  const [newKbCmd, setNewKbCmd] = useState('editor.action.formatDocument');
  const [newKbWhen, setNewKbWhen] = useState("editorTextFocus && !editorReadonly && editorLangId == 'rust'");
  const [whenTestExpr, setWhenTestExpr] = useState(
    `editorTextFocus && !editorReadonly && editorLangId == '${activeLanguage || 'rust'}'`
  );

  // Local Sync state (Encrypted AES-GCM Archive + Local Git Repo Sync)
  const [syncPassphrase, setSyncPassphrase] = useState('monochrome-local');
  const [syncArchivePreview, setSyncArchivePreview] = useState('');
  const [syncError, setSyncError] = useState<string | null>(null);
  const syncFileInputRef = useRef<HTMLInputElement>(null);

  // CLI simulator state
  const [cliInput, setCliInput] = useState('return --goto src/main.rs:12:4 --wait');

  const whenEvalContext = useMemo(
    () => ({
      flags: {
        editorTextFocus: true,
        editorFocus: true,
        editorReadonly: false,
        workspaceTrusted,
      },
      values: {
        editorLangId: activeLanguage || 'rust',
        'vim.mode': 'NORMAL',
      },
    }),
    [workspaceTrusted, activeLanguage]
  );

  const whenTestPassed = useMemo(
    () => evaluateWhenClause(whenTestExpr, whenEvalContext),
    [whenTestExpr, whenEvalContext]
  );

  const mergedKeybindings = useMemo(() => {
    const defaults = getDefaultKeybindings(settings.keymapMode);
    const overriddenCommands = new Set(userKeybindings.map((u) => u.command));
    const filteredDefaults = defaults.filter((d) => !overriddenCommands.has(d.command));
    const all = [...userKeybindings, ...filteredDefaults];
    const q = kbQuery.trim().toLowerCase();
    if (!q) return all;
    return all.filter(
      (k) =>
        k.label.toLowerCase().includes(q) ||
        k.command.toLowerCase().includes(q) ||
        k.key.toLowerCase().includes(q) ||
        k.when.toLowerCase().includes(q)
    );
  }, [settings.keymapMode, userKeybindings, kbQuery]);

  const linuxDeConflicts = useMemo(
    () => detectLinuxDeConflicts(mergedKeybindings),
    [mergedKeybindings]
  );

  const handleRebindLinuxConflict = (
    conflict: ReturnType<typeof detectLinuxDeConflicts>[number]
  ) => {
    const existing = mergedKeybindings.find((k) => k.id === conflict.ruleId);
    const entry: KeybindingEntry = {
      id: `user-rebind-${conflict.command}-${Date.now()}`,
      key: conflict.suggestedRebind,
      command: conflict.command,
      label: existing?.label ?? conflict.command,
      when: existing?.when ?? '',
      source: 'user',
    };
    const next = [
      entry,
      ...userKeybindings.filter((u) => u.command !== conflict.command),
    ];
    setUserKeybindings(next);
    persistUserKeybindings(next);
    setKbJsonDraft(JSON.stringify(next, null, 2));
    onNotify(
      `Rebound ${conflict.command}: ${conflict.key} → ${conflict.suggestedRebind} (Linux DE safe)`
    );
  };

  const updateScopedValue = (vsCodeId: string, value: unknown) => {
    const next: ScopedSettingsStore = {
      workspace: { ...scopedStore.workspace },
      folder: { ...scopedStore.folder },
      languageOverrides: { ...scopedStore.languageOverrides },
    };
    if (scope === 'workspace') {
      next.workspace[vsCodeId] = value;
    } else if (scope === 'folder') {
      next.folder[vsCodeId] = value;
    } else if (scope === 'language') {
      next.languageOverrides[scopeLang] = {
        ...(next.languageOverrides[scopeLang] ?? {}),
        [vsCodeId]: value,
      };
    }
    setScopedStore(next);
    persistScopedSettings(next);
    onNotify(`Updated ${scope === 'language' ? `[${scopeLang}]` : scope} override: ${vsCodeId}`);
  };

  const handleAddKeybinding = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newKbKey.trim() || !newKbCmd.trim()) return;
    const entry: KeybindingEntry = {
      id: `user-${Date.now()}`,
      key: newKbKey.trim(),
      command: newKbCmd.trim(),
      label: newKbCmd.trim(),
      when: newKbWhen.trim(),
      source: 'user',
    };
    const next = [entry, ...userKeybindings];
    setUserKeybindings(next);
    persistUserKeybindings(next);
    setKbJsonDraft(JSON.stringify(next, null, 2));
    onNotify(`Bound ${formatShortcutForOs(entry.key)} → ${entry.command}`);
  };

  const handleRemoveUserKeybinding = (id: string) => {
    const next = userKeybindings.filter((k) => k.id !== id);
    setUserKeybindings(next);
    persistUserKeybindings(next);
    setKbJsonDraft(JSON.stringify(next, null, 2));
  };

  const handleApplyKeybindingsJson = () => {
    try {
      const parsed = JSON.parse(kbJsonDraft) as KeybindingEntry[];
      if (!Array.isArray(parsed)) throw new Error('keybindings.json must be a JSON array');
      setUserKeybindings(parsed);
      persistUserKeybindings(parsed);
      onNotify(`Saved ${parsed.length} custom rule(s) to keybindings.json`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Invalid keybindings.json');
    }
  };

  const handleExportEncryptedSync = async () => {
    setSyncError(null);
    try {
      const activeProfile = profiles.find((p) => p.id === activeProfileId);
      const encrypted = await encryptLocalSyncBundle(
        {
          schemaVersion: 1,
          exportedAt: new Date().toISOString(),
          profileName: activeProfile?.name ?? 'Default Monochrome',
          settings,
          scopedSettings: scopedStore,
          themeTokens,
          userKeybindings,
          installedPluginIds: plugins.map((p) => p.id),
        },
        syncPassphrase
      );
      setSyncArchivePreview(encrypted);
      const blob = new Blob([encrypted], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `return-settings-sync.enc.json`;
      a.click();
      URL.revokeObjectURL(url);
      onNotify('Exported AES-256-GCM encrypted local Settings Sync archive');
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'Failed to encrypt sync archive');
    }
  };

  const handleImportEncryptedSync = async (rawText: string) => {
    setSyncError(null);
    try {
      const restored = await decryptLocalSyncBundle(rawText, syncPassphrase);
      setScopedStore(restored.scopedSettings);
      persistScopedSettings(restored.scopedSettings);
      setUserKeybindings(restored.userKeybindings ?? []);
      persistUserKeybindings(restored.userKeybindings ?? []);
      onRestoreSyncBundle?.({
        settings: restored.settings,
        themeTokens: restored.themeTokens,
      });
      onNotify(`Restored encrypted local sync archive (${restored.profileName})`);
    } catch (err) {
      setSyncError(
        err instanceof Error ? err.message : 'Decryption failed — check passphrase or archive'
      );
    }
  };

  const settingToggleItems: Array<{
    key: keyof EditorSettings;
    vsId: string;
    label: string;
  }> = [
    { key: 'highContrast', vsId: 'workbench.highContrast', label: 'High Contrast' },
    { key: 'fontLigatures', vsId: 'editor.fontLigatures', label: 'JetBrains Mono Ligatures' },
    { key: 'wordWrap', vsId: 'editor.wordWrap', label: 'Word Wrap' },
    { key: 'minimap', vsId: 'editor.minimap.enabled', label: 'Canvas Minimap' },
    { key: 'stickyScroll', vsId: 'editor.stickyScroll.enabled', label: 'Sticky Scroll' },
    { key: 'smoothScrolling', vsId: 'editor.smoothScrolling', label: 'Smooth Scrolling' },
    { key: 'renderIndentGuides', vsId: 'editor.guides.indentation', label: 'Indent Guides' },
    { key: 'bracketPairDepth', vsId: 'editor.guides.bracketPairs', label: 'Bracket Pair Depth' },
    { key: 'inlayHints', vsId: 'editor.inlayHints.enabled', label: 'Inlay Type Hints' },
    { key: 'codeLens', vsId: 'editor.codeLens', label: 'Code Lens' },
    { key: 'errorLens', vsId: 'return.errorLens', label: 'Inline Error Lens' },
    { key: 'colorDecorators', vsId: 'editor.colorDecorators', label: 'CSS Color Swatches' },
    { key: 'linkedEditing', vsId: 'editor.linkedEditing', label: 'Linked HTML Tags' },
    { key: 'autoCloseBrackets', vsId: 'editor.autoClosingBrackets', label: 'Auto-Close Brackets' },
    { key: 'autoIndent', vsId: 'editor.autoIndent', label: 'Auto-Indent' },
    { key: 'formatOnSave', vsId: 'editor.formatOnSave', label: 'Format on Save' },
    { key: 'formatOnPaste', vsId: 'editor.formatOnPaste', label: 'Format on Paste' },
    { key: 'formatOnType', vsId: 'editor.formatOnType', label: 'Format on Type' },
    { key: 'trimTrailingWhitespace', vsId: 'files.trimTrailingWhitespace', label: 'Trim Trailing Space' },
    { key: 'showGitBlame', vsId: 'return.git.inlineBlame', label: 'Inline Git Blame' },
  ];

  const filteredToggles = useMemo(() => {
    const q = settingSearch.trim().toLowerCase();
    if (!q) return settingToggleItems;
    return settingToggleItems.filter(
      (i) => i.label.toLowerCase().includes(q) || i.vsId.toLowerCase().includes(q)
    );
  }, [settingSearch]);

  return (
    <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
      {/* Top Sub-Navigation */}
      <div className="grid grid-cols-4 border-b border-hairline bg-surface text-[10.5px] shrink-0 select-none">
        {(
          [
            ['settings', 'Settings'],
            ['keybindings', 'Shortcuts'],
            ['sync', 'Sync/i18n'],
            ['cli', 'CLI'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setActiveTab(id)}
            className={`py-1.5 text-center border-b-2 transition-colors truncate px-1 ${
              activeTab === id
                ? 'border-b-ink-primary text-ink-primary font-medium bg-canvas'
                : 'border-b-transparent text-ink-muted hover:text-ink-primary'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* TAB 1: SCOPED SETTINGS + VS CODE SETTING IDS + JSONC */}
      {activeTab === 'settings' && (
        <div className="flex flex-col flex-1 min-h-0 overflow-y-auto">
          {/* Scope Selector: User | Workspace | Folder | [Language] */}
          <div className="px-3 py-2 border-b border-hairline bg-canvas space-y-2 shrink-0">
            <div className="flex items-center justify-between gap-1 text-[10.5px]">
              <div className="flex border border-hairline">
                {(
                  [
                    ['user', 'User'],
                    ['workspace', 'Workspace'],
                    ['folder', 'Folder'],
                    ['language', '[Lang]'],
                  ] as const
                ).map(([s, label]) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setScope(s)}
                    className={`px-2 py-0.5 ${
                      scope === s
                        ? 'bg-ink-primary text-canvas font-medium'
                        : 'text-ink-secondary hover:text-ink-primary'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setShowRawJson((v) => !v)}
                className="px-2 py-0.5 border border-hairline font-code text-[10px] text-ink-primary hover:bg-subtle"
              >
                {showRawJson ? 'UI View' : 'settings.json'}
              </button>
            </div>

            {scope === 'language' && (
              <div className="flex items-center justify-between gap-2 text-[10.5px]">
                <span className="text-ink-muted">Language-specific override:</span>
                <select
                  aria-label="Language settings scope"
                  value={scopeLang}
                  onChange={(e) => setScopeLang(e.target.value)}
                  className="bg-surface border border-hairline px-2 py-0.5 font-code text-[10.5px] text-ink-primary"
                >
                  {['rust', 'typescript', 'javascript', 'python', 'html', 'css', 'json', 'markdown', 'c', 'cpp'].map(
                    (l) => (
                      <option key={l} value={l}>
                        [{l}]
                      </option>
                    )
                  )}
                </select>
              </div>
            )}

            {!showRawJson && (
              <input
                type="text"
                value={settingSearch}
                onChange={(e) => setSettingSearch(e.target.value)}
                placeholder="Search VS Code setting IDs (e.g. editor.fontLigatures)..."
                className="w-full px-2.5 py-1 border border-hairline bg-surface font-code text-[10.5px] text-ink-primary placeholder:text-ink-muted focus:border-ink-primary focus:outline-none"
              />
            )}
          </div>

          {showRawJson ? (
            <div className="flex flex-col flex-1 p-3 space-y-2 min-h-[280px]">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-code text-ink-primary">
                  settings.jsonc ({scope === 'language' ? `[${scopeLang}]` : scope})
                </span>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSettingsJsonc(formatVsCodeSettingsJsonc(settings, scopedStore))
                  }
                  className="text-[10.5px] text-ink-muted hover:text-ink-primary underline"
                >
                  Export VS Code IDs
                </button>
              </div>
              {settingsError && (
                <div className="flex items-center gap-1.5 text-[11px] text-ink-primary border border-ink-primary px-2 py-1">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" strokeWidth={1.6} />
                  <span>{settingsError}</span>
                </div>
              )}
              <textarea
                aria-label="Raw JSONC settings editor"
                value={settingsRawJsonc}
                onChange={(e) => onUpdateSettingsJsonc(e.target.value)}
                spellCheck={false}
                className="flex-1 w-full min-h-[240px] p-2.5 border border-hairline bg-canvas font-code text-[11px] leading-relaxed text-ink-primary focus:border-ink-primary focus:outline-none resize-none"
              />
            </div>
          ) : (
            <div className="p-3 space-y-3.5 text-[11.5px]">
              {/* Theme & Monochrome Icon Themes */}
              <div className="space-y-2 border-b border-hairline pb-3">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-ink-primary font-medium">Theme</div>
                    <div className="font-code text-[9.5px] text-ink-muted">workbench.colorTheme</div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <div className="flex border border-hairline">
                      {(['dark', 'light', 'system'] as ThemeMode[]).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => onPatchSettings({ theme: mode })}
                          className={`px-2 py-0.5 text-[10.5px] capitalize ${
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
                      className="px-2 py-0.5 border border-hairline text-[10.5px] text-ink-secondary hover:text-ink-primary"
                    >
                      Edit
                    </button>
                  </div>
                </div>

                {/* Monochrome File Icon Theme */}
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-ink-secondary text-[11px]">File Icon Theme</div>
                    <div className="font-code text-[9.5px] text-ink-muted">workbench.iconTheme</div>
                  </div>
                  <select
                    aria-label="Monochrome file icon theme"
                    value={settings.fileIconTheme ?? 'minimal-mono'}
                    onChange={(e) =>
                      onPatchSettings({
                        fileIconTheme: e.target.value as EditorSettings['fileIconTheme'],
                      })
                    }
                    className="bg-canvas border border-hairline px-2 py-0.5 font-code text-[10.5px] text-ink-primary"
                  >
                    {FILE_ICON_THEMES.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Monochrome Product Icon Theme */}
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-ink-secondary text-[11px]">Product Icon Theme</div>
                    <div className="font-code text-[9.5px] text-ink-muted">
                      workbench.productIconTheme
                    </div>
                  </div>
                  <select
                    aria-label="Monochrome product icon theme"
                    value={settings.productIconTheme ?? 'hairline-lucide'}
                    onChange={(e) =>
                      onPatchSettings({
                        productIconTheme: e.target.value as EditorSettings['productIconTheme'],
                      })
                    }
                    className="bg-canvas border border-hairline px-2 py-0.5 font-code text-[10.5px] text-ink-primary"
                  >
                    {PRODUCT_ICON_THEMES.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Typography & Indentation */}
              <div className="grid grid-cols-2 gap-2">
                <label className="flex items-center justify-between border border-hairline px-2.5 py-1.5">
                  <div>
                    <div className="text-ink-secondary text-[11px]">Font Size</div>
                    <div className="font-code text-[9px] text-ink-muted">editor.fontSize</div>
                  </div>
                  <input
                    type="number"
                    min={11}
                    max={22}
                    value={settings.fontSize}
                    onChange={(e) => {
                      const val = Math.max(11, Math.min(22, Number(e.target.value) || 14));
                      if (scope === 'user') onPatchSettings({ fontSize: val });
                      else updateScopedValue('editor.fontSize', val);
                    }}
                    className="w-11 text-right bg-transparent font-code text-ink-primary focus:outline-none"
                  />
                </label>

                <label className="flex items-center justify-between border border-hairline px-2.5 py-1.5">
                  <div>
                    <div className="text-ink-secondary text-[11px]">Tab Size</div>
                    <div className="font-code text-[9px] text-ink-muted">editor.tabSize</div>
                  </div>
                  <input
                    type="number"
                    min={2}
                    max={8}
                    value={settings.tabSize}
                    onChange={(e) => {
                      const val = Math.max(2, Math.min(8, Number(e.target.value) || 4));
                      if (scope === 'user') onPatchSettings({ tabSize: val });
                      else updateScopedValue('editor.tabSize', val);
                    }}
                    className="w-11 text-right bg-transparent font-code text-ink-primary focus:outline-none"
                  />
                </label>
              </div>

              {/* Segmented Controls */}
              <div className="space-y-1.5 text-[11px] border-b border-hairline pb-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-ink-secondary">files.autoSave</span>
                  <div className="flex border border-hairline">
                    {(['off', 'afterDelay', 'onFocusChange'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() =>
                          onPatchSettings({
                            autoSaveMode: m,
                            autoSaveMs: m === 'afterDelay' ? 1000 : 0,
                          })
                        }
                        className={`px-2 py-0.5 text-[10px] font-code ${
                          settings.autoSaveMode === m
                            ? 'bg-ink-primary text-canvas font-medium'
                            : 'text-ink-secondary hover:text-ink-primary'
                        }`}
                      >
                        {m === 'afterDelay' ? 'Delay' : m === 'onFocusChange' ? 'Blur' : 'Off'}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-ink-secondary">editor.cursorStyle</span>
                  <div className="flex border border-hairline">
                    {(['line', 'block', 'underline'] as const).map((cs) => (
                      <button
                        key={cs}
                        type="button"
                        onClick={() => onPatchSettings({ cursorStyle: cs })}
                        className={`px-2 py-0.5 text-[10px] font-code capitalize ${
                          settings.cursorStyle === cs
                            ? 'bg-ink-primary text-canvas font-medium'
                            : 'text-ink-secondary hover:text-ink-primary'
                        }`}
                      >
                        {cs}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-ink-secondary">editor.renderWhitespace</span>
                  <div className="flex border border-hairline">
                    {(['none', 'boundary', 'selection', 'all'] as const).map((ws) => (
                      <button
                        key={ws}
                        type="button"
                        onClick={() => onPatchSettings({ renderWhitespace: ws })}
                        className={`px-1.5 py-0.5 text-[10px] font-code capitalize ${
                          settings.renderWhitespace === ws
                            ? 'bg-ink-primary text-canvas font-medium'
                            : 'text-ink-secondary hover:text-ink-primary'
                        }`}
                      >
                        {ws}
                      </button>
                    ))}
                  </div>
                </div>

                {/* OS Default EOL Policy (Windows CRLF / Linux LF) */}
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="text-ink-secondary">files.eol (Default)</span>
                    <div className="font-code text-[9px] text-ink-muted">
                      Active: {resolveDefaultEolForOs(settings.defaultEolPolicy)} ({detectHostDesktopOs()})
                    </div>
                  </div>
                  <div className="flex border border-hairline">
                    {(['auto', 'CRLF', 'LF'] as const).map((eolMode) => (
                      <button
                        key={eolMode}
                        type="button"
                        onClick={() => {
                          onPatchSettings({ defaultEolPolicy: eolMode });
                          onNotify(`Default EOL policy set to ${eolMode}`);
                        }}
                        className={`px-2 py-0.5 text-[10px] font-code ${
                          (settings.defaultEolPolicy ?? 'auto') === eolMode
                            ? 'bg-ink-primary text-canvas font-medium'
                            : 'text-ink-secondary hover:text-ink-primary'
                        }`}
                      >
                        {eolMode === 'auto' ? 'Auto' : eolMode}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Windows & Linux Platform Storage / Watcher Diagnostics */}
              <div className="border border-hairline bg-canvas p-2.5 space-y-1.5 text-[10px]">
                <div className="flex items-center justify-between text-ink-primary font-medium text-[10.5px]">
                  <span>Windows &amp; Linux Platform Storage &amp; Watcher</span>
                  <span className="font-code text-[9px] text-ink-muted uppercase">x64</span>
                </div>
                <div className="font-code text-[9.5px] text-ink-secondary space-y-0.5">
                  <div>Win: %APPDATA%\return · \\?\ long paths · ReadDirectoryChangesW</div>
                  <div>Linux: $XDG_CONFIG_HOME/return · Wayland/X11 · inotify</div>
                </div>
                <div className="pt-1 border-t border-hairline flex items-center justify-between gap-2">
                  <span className="text-ink-muted text-[9.5px]">
                    Linux inotify watch limit fix (524288 watches):
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const cmd =
                        'echo fs.inotify.max_user_watches=524288 | sudo tee -a /etc/sysctl.conf && sudo sysctl -p';
                      void navigator.clipboard?.writeText(cmd);
                      onNotify('Copied Linux inotify sysctl remediation command to clipboard');
                    }}
                    className="px-1.5 py-0.5 border border-hairline text-[9.5px] font-code text-ink-primary hover:bg-subtle shrink-0"
                  >
                    Copy sysctl fix
                  </button>
                </div>
              </div>

              {/* VS Code Boolean Settings Grid */}
              <div className="space-y-1">
                {filteredToggles.map((item) => (
                  <label
                    key={item.vsId}
                    className="flex items-center justify-between border border-hairline px-2.5 py-1.5 cursor-pointer hover:bg-subtle/40"
                  >
                    <div className="min-w-0 pr-2">
                      <div className="text-[11px] text-ink-primary truncate">{item.label}</div>
                      <div className="font-code text-[9.5px] text-ink-muted truncate">
                        {item.vsId}
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={Boolean(settings[item.key])}
                      onChange={(e) => {
                        if (scope === 'user') {
                          onPatchSettings({ [item.key]: e.target.checked });
                        } else {
                          updateScopedValue(item.vsId, e.target.checked);
                        }
                      }}
                      className="accent-current shrink-0"
                    />
                  </label>
                ))}
              </div>

              {/* Active Scope Overrides Preview */}
              {scope !== 'user' && (
                <div className="border border-hairline bg-canvas p-2.5 space-y-1">
                  <div className="text-[10.5px] font-medium text-ink-primary">
                    Active {scope === 'language' ? `[${scopeLang}]` : scope} overrides
                  </div>
                  <pre className="font-code text-[10px] text-ink-secondary overflow-x-auto">
                    {JSON.stringify(
                      scope === 'workspace'
                        ? scopedStore.workspace
                        : scope === 'folder'
                          ? scopedStore.folder
                          : scopedStore.languageOverrides[scopeLang] ?? {},
                      null,
                      2
                    )}
                  </pre>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: KEYBOARD SHORTCUTS EDITOR UI + keybindings.json + "when" CLAUSES + VIM/EMACS/SUBLIME */}
      {activeTab === 'keybindings' && (
        <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
          <div className="p-3 border-b border-hairline bg-canvas space-y-2 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-ink-primary">
                <Keyboard className="w-3.5 h-3.5" strokeWidth={1.5} />
                Keymap Preset
              </span>
              <button
                type="button"
                onClick={() => setShowKbJson((v) => !v)}
                className="px-2 py-0.5 border border-hairline font-code text-[10px] text-ink-primary hover:bg-subtle"
              >
                {showKbJson ? 'Table UI' : 'keybindings.json'}
              </button>
            </div>
            <div className="grid grid-cols-4 border border-hairline text-[10.5px]">
              {(['standard', 'vim', 'emacs', 'sublime'] as KeymapMode[]).map((km) => (
                <button
                  key={km}
                  type="button"
                  onClick={() => {
                    onPatchSettings({ keymapMode: km });
                    onNotify(`Switched keymap preset to ${km.toUpperCase()}`);
                  }}
                  className={`py-1 capitalize ${
                    settings.keymapMode === km
                      ? 'bg-ink-primary text-canvas font-medium'
                      : 'text-ink-secondary hover:text-ink-primary'
                  }`}
                >
                  {km}
                </button>
              ))}
            </div>

            {!showKbJson && (
              <input
                type="text"
                value={kbQuery}
                onChange={(e) => setKbQuery(e.target.value)}
                placeholder="Filter commands, shortcuts, or when clauses..."
                className="w-full px-2.5 py-1 border border-hairline bg-surface font-code text-[10.5px] text-ink-primary focus:border-ink-primary focus:outline-none"
              />
            )}
          </div>

          {showKbJson ? (
            <div className="flex flex-col flex-1 p-3 space-y-2 min-h-0">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-code text-ink-primary">keybindings.json</span>
                <button
                  type="button"
                  onClick={handleApplyKeybindingsJson}
                  className="px-2.5 py-0.5 border border-ink-primary bg-ink-primary text-canvas text-[10.5px] font-medium"
                >
                  Save JSON
                </button>
              </div>
              <textarea
                aria-label="keybindings.json editor"
                value={kbJsonDraft}
                onChange={(e) => setKbJsonDraft(e.target.value)}
                spellCheck={false}
                className="flex-1 p-2.5 border border-hairline bg-canvas font-code text-[11px] text-ink-primary focus:border-ink-primary focus:outline-none resize-none"
              />
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto divide-y divide-hairline">
              {/* Live "when" Clause Evaluator */}
              <div className="p-3 bg-surface/60 space-y-1.5 text-[10.5px]">
                <div className="flex items-center justify-between">
                  <span className="text-ink-muted font-medium">Live &quot;when&quot; Clause Tester</span>
                  <span
                    className={`font-code text-[10px] px-1.5 py-0.5 border ${
                      whenTestPassed
                        ? 'border-ink-primary bg-ink-primary text-canvas font-medium'
                        : 'border-hairline text-ink-muted'
                    }`}
                  >
                    {whenTestPassed ? 'MATCH = TRUE' : 'FALSE'}
                  </span>
                </div>
                <input
                  type="text"
                  value={whenTestExpr}
                  onChange={(e) => setWhenTestExpr(e.target.value)}
                  className="w-full px-2 py-1 border border-hairline bg-canvas font-code text-[10.5px] text-ink-primary focus:border-ink-primary focus:outline-none"
                />
                <div className="font-code text-[9.5px] text-ink-muted">
                  Context: editorLangId=&apos;{activeLanguage}&apos; · workspaceTrusted={String(workspaceTrusted)}
                </div>
              </div>

              {/* Add Custom Keybinding */}
              <form onSubmit={handleAddKeybinding} className="p-3 space-y-1.5 text-[10.5px]">
                <div className="text-ink-muted font-medium">Add Custom Binding</div>
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    type="text"
                    value={newKbKey}
                    onChange={(e) => setNewKbKey(e.target.value)}
                    placeholder="Key (Ctrl+Alt+R)"
                    className="px-2 py-1 border border-hairline bg-canvas font-code text-ink-primary"
                  />
                  <input
                    type="text"
                    value={newKbCmd}
                    onChange={(e) => setNewKbCmd(e.target.value)}
                    placeholder="command.id"
                    className="px-2 py-1 border border-hairline bg-canvas font-code text-ink-primary"
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={newKbWhen}
                    onChange={(e) => setNewKbWhen(e.target.value)}
                    placeholder="when clause (optional)"
                    className="flex-1 px-2 py-1 border border-hairline bg-canvas font-code text-ink-primary"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 px-2 py-1 border border-hairline-strong text-ink-primary hover:bg-subtle shrink-0"
                  >
                    <Plus className="w-3 h-3" strokeWidth={1.5} />
                    Bind
                  </button>
                </div>
              </form>

              {/* Linux Desktop Environment Conflict Detector */}
              {linuxDeConflicts.length > 0 && (
                <div className="p-3 bg-canvas space-y-2 text-[10.5px]">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-ink-primary font-medium">
                      <AlertCircle className="w-3.5 h-3.5" strokeWidth={1.5} />
                      Linux DE Shortcut Conflicts ({linuxDeConflicts.length})
                    </span>
                    <span className="font-code text-[9px] text-ink-muted">GNOME / KDE / XFCE / IBus</span>
                  </div>
                  <div className="space-y-1.5">
                    {linuxDeConflicts.map((c) => (
                      <div
                        key={`${c.ruleId}-${c.key}`}
                        className="border border-hairline p-2 space-y-1 bg-surface/50"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-code text-[10px] text-ink-primary">
                            {c.key} · {c.command}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleRebindLinuxConflict(c)}
                            className="px-1.5 py-0.5 border border-ink-primary text-[9.5px] font-code text-ink-primary hover:bg-ink-primary hover:text-canvas shrink-0"
                          >
                            Rebind → {c.suggestedRebind}
                          </button>
                        </div>
                        <div className="text-[9.5px] text-ink-muted">
                          {c.desktopEnvironment}: {c.reason}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Keybindings List */}
              {mergedKeybindings.map((kb) => {
                const whenActive = evaluateWhenClause(kb.when, whenEvalContext);
                return (
                  <div key={kb.id} className="px-3 py-2 text-[11px] space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-ink-primary font-medium truncate">{kb.label}</span>
                      <div className="flex items-center gap-1 shrink-0">
                        <span className="font-code text-[10px] px-1.5 py-0.5 border border-hairline-strong bg-canvas text-ink-primary">
                          {formatShortcutForOs(kb.key)}
                        </span>
                        {kb.source === 'user' && (
                          <button
                            type="button"
                            onClick={() => handleRemoveUserKeybinding(kb.id)}
                            className="p-0.5 text-ink-muted hover:text-ink-primary"
                            title="Remove custom binding"
                          >
                            <Trash2 className="w-3 h-3" strokeWidth={1.5} />
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2 font-code text-[9.5px] text-ink-muted">
                      <span className="truncate">{kb.command}</span>
                      <span className="shrink-0">{kb.source}</span>
                    </div>
                    {kb.when && (
                      <div className="font-code text-[9.5px] text-ink-muted flex items-center justify-between">
                        <span className="truncate">when: {kb.when}</span>
                        <span className={whenActive ? 'text-ink-primary' : 'opacity-50'}>
                          {whenActive ? '●' : '○'}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: LOCAL SETTINGS SYNC (ENCRYPTED ARCHIVE + LOCAL GIT REPO) + PROFILES + MULTI-LANGUAGE i18n */}
      {activeTab === 'sync' && (
        <div className="flex-1 overflow-y-auto p-3 space-y-4 text-[11px]">
          {/* Multi-Language UI (i18n) */}
          <div className="border border-hairline bg-canvas p-3 space-y-2">
            <div className="flex items-center gap-1.5 text-ink-primary font-medium text-[11.5px]">
              <Globe className="w-3.5 h-3.5" strokeWidth={1.5} />
              Display Language (Multi-Language UI / i18n)
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {SUPPORTED_LOCALES.map((loc) => (
                <button
                  key={loc.id}
                  type="button"
                  onClick={() => {
                    onPatchSettings({ locale: loc.id as SupportedLocaleId });
                    onNotify(`UI display language switched to ${loc.native} (${loc.id})`);
                  }}
                  className={`px-2 py-1.5 border text-left ${
                    settings.locale === loc.id
                      ? 'border-ink-primary bg-ink-primary text-canvas font-medium'
                      : 'border-hairline text-ink-secondary hover:text-ink-primary hover:bg-subtle'
                  }`}
                >
                  <div className="text-[11px]">{loc.native}</div>
                  <div className="font-code text-[9.5px] opacity-75">{loc.id}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Workspace Profiles */}
          <div className="border border-hairline bg-canvas p-3 space-y-2">
            <div className="text-ink-primary font-medium text-[11.5px]">Workspace Profiles</div>
            <div className="space-y-1">
              {profiles.map((prof) => {
                const isActive = prof.id === activeProfileId;
                return (
                  <button
                    key={prof.id}
                    type="button"
                    onClick={() => onSelectProfile?.(prof.id)}
                    className={`w-full flex items-center justify-between px-2.5 py-1.5 border text-left ${
                      isActive
                        ? 'border-ink-primary bg-ink-primary text-canvas font-medium'
                        : 'border-hairline text-ink-secondary hover:text-ink-primary hover:bg-subtle'
                    }`}
                  >
                    <span>{prof.name}</span>
                    <span className="font-code text-[10px] opacity-80">
                      {prof.keymapMode} · {prof.fontSize}px
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Local Encrypted Archive Settings Sync */}
          <div className="border border-hairline bg-canvas p-3 space-y-2.5">
            <div className="flex items-center gap-1.5 text-ink-primary font-medium text-[11.5px]">
              <Lock className="w-3.5 h-3.5" strokeWidth={1.5} />
              Local Encrypted Settings Sync (AES-256-GCM)
            </div>
            <p className="text-[10.5px] text-ink-muted leading-relaxed">
              100% offline cross-device sync — zero cloud accounts. Encrypt settings, keybindings, monochrome theme tokens, and extension list locally with your passphrase.
            </p>
            <input
              type="password"
              value={syncPassphrase}
              onChange={(e) => setSyncPassphrase(e.target.value)}
              placeholder="Local encryption passphrase..."
              className="w-full px-2.5 py-1 border border-hairline bg-surface font-code text-[11px] text-ink-primary focus:border-ink-primary focus:outline-none"
            />
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => void handleExportEncryptedSync()}
                className="inline-flex items-center justify-center gap-1.5 py-1.5 border border-ink-primary bg-ink-primary text-canvas font-medium"
              >
                <Download className="w-3.5 h-3.5" strokeWidth={1.5} />
                Export Encrypted
              </button>
              <button
                type="button"
                onClick={() => syncFileInputRef.current?.click()}
                className="inline-flex items-center justify-center gap-1.5 py-1.5 border border-hairline-strong text-ink-primary hover:bg-subtle"
              >
                <Upload className="w-3.5 h-3.5" strokeWidth={1.5} />
                Import Archive
              </button>
            </div>
            <input
              ref={syncFileInputRef}
              type="file"
              accept=".json"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) {
                  void file.text().then(handleImportEncryptedSync);
                }
                e.target.value = '';
              }}
              className="hidden"
            />
            {syncError && (
              <div className="border border-ink-primary px-2 py-1 text-[10.5px] text-ink-primary">
                {syncError}
              </div>
            )}
            {syncArchivePreview && (
              <pre className="max-h-[90px] overflow-auto p-2 border border-hairline bg-surface font-code text-[9.5px] text-ink-muted">
                {syncArchivePreview.slice(0, 320)}...
              </pre>
            )}
          </div>

          {/* Local Git Repo Settings Sync */}
          <div className="border border-hairline bg-canvas p-3 space-y-2">
            <div className="flex items-center gap-1.5 text-ink-primary font-medium text-[11.5px]">
              <GitBranch className="w-3.5 h-3.5" strokeWidth={1.5} />
              Local Git Repository Settings Sync
            </div>
            <p className="text-[10.5px] text-ink-muted">
              Commit a `.return/settings-sync.json` snapshot into your local Git repository for offline machine-to-machine synchronization via `git push/pull`.
            </p>
            <button
              type="button"
              onClick={() => {
                onSyncToLocalGit?.(
                  formatVsCodeSettingsJsonc(settings, scopedStore)
                );
              }}
              className="w-full py-1.5 border border-hairline-strong text-ink-primary hover:bg-subtle font-medium"
            >
              Commit Settings Snapshot to Local Git Repo
            </button>
          </div>
        </div>
      )}

      {/* TAB 4: CODE-STYLE CLI (`return file:line`, --diff, --goto, --wait) */}
      {activeTab === 'cli' && (
        <div className="flex-1 overflow-y-auto p-3 space-y-3 text-[11px]">
          <div className="border border-hairline bg-canvas p-3 space-y-2">
            <div className="flex items-center gap-1.5 text-ink-primary font-medium text-[11.5px]">
              <Terminal className="w-3.5 h-3.5" strokeWidth={1.5} />
              return-cli (VS Code-Compatible CLI)
            </div>
            <p className="text-[10.5px] text-ink-muted leading-relaxed">
              Native Rust CLI binary (<span className="font-code text-ink-primary">crates/return-cli</span>) supporting single-instance IPC, jump coordinates, monochrome diff, and blocking `--wait`.
            </p>
            <div className="font-code text-[10px] space-y-1 bg-surface border border-hairline p-2 text-ink-secondary">
              <div>return .</div>
              <div>return src/main.rs:42:10</div>
              <div>return --goto crates/return-core/src/lib.rs:18</div>
              <div>return --diff Cargo.toml package.json</div>
              <div>return --wait --profile minimal README.md</div>
              <div>return --install-extension rust-lang.rust-analyzer</div>
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!cliInput.trim()) return;
              onRunCliSimulation?.(cliInput.trim());
            }}
            className="border border-hairline bg-canvas p-3 space-y-2"
          >
            <div className="text-ink-primary font-medium">Test CLI Invocation Locally</div>
            <input
              type="text"
              value={cliInput}
              onChange={(e) => setCliInput(e.target.value)}
              className="w-full px-2.5 py-1.5 border border-hairline bg-surface font-code text-[11px] text-ink-primary focus:border-ink-primary focus:outline-none"
            />
            <button
              type="submit"
              className="w-full py-1.5 border border-ink-primary bg-ink-primary text-canvas font-medium"
            >
              Run CLI Command in Workbench
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
