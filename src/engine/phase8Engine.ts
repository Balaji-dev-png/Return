import type {
  EditorSettings,
  FileIconThemeId,
  KeybindingEntry,
  KeymapMode,
  MonochromeThemeTokens,
  NodeExtBridgeState,
  OpenVsxListing,
  ProductIconThemeId,
  ScopedSettingsStore,
  WasmPluginItem,
  WorkspaceFile,
} from '../types/editor';

const KEY_OPENVSX_OPTIN = 'return.local.openvsx.optin.v8';
const KEY_NODE_BRIDGE = 'return.local.node.bridge.v8';
const KEY_SCOPED_SETTINGS = 'return.local.scoped.settings.v8';
const KEY_KEYBINDINGS = 'return.local.keybindings.v8';

// ---------------------------------------------------------------------------
// 1. EXTENSIONS — Open VSX Opt-In Catalog, Contribution Points, Sideloading
// ---------------------------------------------------------------------------

export const CURATED_OPENVSX_CATALOG: OpenVsxListing[] = [
  {
    id: 'rust-lang.rust-analyzer',
    publisher: 'rust-lang',
    name: 'rust-analyzer',
    version: '0.3.2248',
    description: 'Rust language support with semantic tokens, inlay hints, and Cargo tasks.',
    license: 'MIT OR Apache-2.0',
    runtime: 'wasm-sandbox',
    activationEvents: ['onLanguage:rust', 'workspaceContains:Cargo.toml'],
    contributes: {
      commands: [
        { command: 'rust-analyzer.reload', title: 'Reload Workspace', category: 'rust-analyzer' },
        { command: 'rust-analyzer.expandMacro', title: 'Expand Macro Recursively', category: 'rust-analyzer' },
      ],
      languages: ['rust'],
      settings: [
        {
          key: 'rust-analyzer.inlayHints.typeHints.enable',
          description: 'Show monochrome inline type hints for local bindings.',
          defaultValue: 'true',
        },
      ],
    },
    recommendedForFiles: ['Cargo.toml', '.rs'],
  },
  {
    id: 'ms-python.basedpyright-openvsx',
    publisher: 'detachhead',
    name: 'BasedPyright (Open VSX)',
    version: '1.22.0',
    description: 'Static type checker and LSP completions for Python workspaces.',
    license: 'MIT',
    runtime: 'wasm-sandbox',
    activationEvents: ['onLanguage:python', 'workspaceContains:pyproject.toml'],
    contributes: {
      commands: [{ command: 'basedpyright.restart', title: 'Restart Language Server', category: 'Python' }],
      languages: ['python'],
      settings: [
        {
          key: 'basedpyright.analysis.typeCheckingMode',
          description: 'Strictness level for local Python type diagnostics.',
          defaultValue: '"standard"',
        },
      ],
    },
    recommendedForFiles: ['pyproject.toml', '.py'],
  },
  {
    id: 'llvm-vs-code-extensions.vscode-clangd',
    publisher: 'llvm-vs-code-extensions',
    name: 'clangd (C / C++)',
    version: '0.1.33',
    description: 'C/C++ completion, cross-references, formatting, and clang-tidy diagnostics.',
    license: 'MIT',
    runtime: 'wasm-sandbox',
    activationEvents: ['onLanguage:c', 'onLanguage:cpp', 'workspaceContains:CMakeLists.txt'],
    contributes: {
      commands: [{ command: 'clangd.switchheadersource', title: 'Switch Between Source/Header', category: 'clangd' }],
      languages: ['c', 'cpp'],
      keybindings: [{ command: 'clangd.switchheadersource', key: 'Alt+O', when: 'editorTextFocus' }],
    },
    recommendedForFiles: ['.c', '.cpp', '.h', 'Makefile'],
  },
  {
    id: 'esbenp.prettier-vscode',
    publisher: 'esbenp',
    name: 'Prettier Code Formatter',
    version: '11.0.0',
    description: 'Opinionated local formatter for TypeScript, JavaScript, JSON, HTML, CSS, and Markdown.',
    license: 'MIT',
    runtime: 'node-bridge',
    activationEvents: ['onLanguage:typescript', 'onLanguage:javascript', 'onLanguage:json'],
    contributes: {
      commands: [{ command: 'prettier.forceFormatDocument', title: 'Force Format Document', category: 'Prettier' }],
      menus: ['editor/context'],
      settings: [
        { key: 'prettier.singleQuote', description: 'Use single quotes instead of double quotes.', defaultValue: 'true' },
      ],
    },
    recommendedForFiles: ['package.json', '.ts', '.tsx', '.js'],
  },
  {
    id: 'tamasfe.even-better-toml',
    publisher: 'tamasfe',
    name: 'Even Better TOML',
    version: '0.21.2',
    description: 'TOML syntax, schema validation for Cargo.toml, and local formatting.',
    license: 'MIT',
    runtime: 'wasm-sandbox',
    activationEvents: ['onLanguage:toml', 'workspaceContains:Cargo.toml'],
    contributes: {
      languages: ['toml'],
      snippets: ['toml.json'],
      commands: [{ command: 'evenBetterToml.format', title: 'Format TOML Document', category: 'TOML' }],
    },
    recommendedForFiles: ['Cargo.toml', '.toml'],
  },
  {
    id: 'return.monochrome-drafting-pack',
    publisher: 'return-community',
    name: 'Monochrome Drafting Pack',
    version: '1.2.0',
    description: 'High-contrast architectural greyscale themes, ASCII file glyphs, and prose snippets.',
    license: 'MIT OR Apache-2.0',
    runtime: 'wasm-sandbox',
    activationEvents: ['onStartupFinished'],
    contributes: {
      themes: ['Pure OLED Monochrome', 'Drafting Paper Light', 'Graphite Hairline'],
      snippets: ['markdown.json', 'rust.json'],
      views: ['monochrome.paletteInspector'],
    },
    recommendedForFiles: ['.md', 'README.md'],
  },
];

export function enrichPluginMetadata(plugin: WasmPluginItem): WasmPluginItem {
  if (plugin.activationEvents && plugin.contributes) return plugin;
  const defaultContribs: Record<string, Partial<WasmPluginItem>> = {
    'return.word-count': {
      publisher: 'return-core',
      source: 'builtin',
      runtime: 'wasm-sandbox',
      latestVersion: '1.1.0',
      activationEvents: ['onCommand:return.wordCount', 'onStartupFinished'],
      contributes: {
        commands: [{ command: 'return.wordCount', title: 'Count Words & Bytes', category: 'Metrics' }],
        views: ['statusBar.wordCount'],
        settings: [{ key: 'wordCount.includeWhitespace', description: 'Count whitespace bytes', defaultValue: 'false' }],
      },
      extensionSettings: { 'wordCount.includeWhitespace': false },
    },
    'return.sort-lines': {
      publisher: 'return-core',
      source: 'builtin',
      runtime: 'wasm-sandbox',
      latestVersion: plugin.version,
      activationEvents: ['onCommand:return.sortLines'],
      contributes: {
        commands: [{ command: 'return.sortLines', title: 'Sort Document Lines A→Z', category: 'Edit' }],
        menus: ['editor/context'],
        keybindings: [{ command: 'return.sortLines', key: 'Ctrl+Alt+S', when: 'editorTextFocus && !editorReadonly' }],
      },
    },
    'return.strip-trailing': {
      publisher: 'return-core',
      source: 'builtin',
      runtime: 'wasm-sandbox',
      latestVersion: plugin.version,
      activationEvents: ['onCommand:return.stripTrailing', 'onStartupFinished'],
      contributes: {
        commands: [{ command: 'return.stripTrailing', title: 'Strip Trailing Whitespace', category: 'Format' }],
        settings: [{ key: 'stripTrailing.onSave', description: 'Auto-run before save', defaultValue: 'true' }],
      },
      extensionSettings: { 'stripTrailing.onSave': true },
    },
    'return.spdx-header': {
      publisher: 'return-core',
      source: 'builtin',
      runtime: 'wasm-sandbox',
      latestVersion: '1.0.2',
      activationEvents: ['onLanguage:rust', 'onLanguage:typescript', 'onCommand:return.insertSpdx'],
      contributes: {
        commands: [{ command: 'return.insertSpdx', title: 'Insert Dual MIT/Apache-2.0 SPDX Header', category: 'License' }],
        snippets: ['spdx-headers.json'],
      },
    },
  };
  return {
    publisher: 'local',
    source: 'builtin',
    runtime: 'wasm-sandbox',
    activationEvents: ['onStartupFinished'],
    contributes: { commands: [{ command: plugin.id, title: plugin.name }] },
    ...(defaultContribs[plugin.id] ?? {}),
    ...plugin,
  };
}

export function loadOpenVsxOptIn(): boolean {
  try {
    return localStorage.getItem(KEY_OPENVSX_OPTIN) === 'true';
  } catch {
    return false;
  }
}

export function persistOpenVsxOptIn(optedIn: boolean): void {
  try {
    localStorage.setItem(KEY_OPENVSX_OPTIN, optedIn ? 'true' : 'false');
  } catch {
    // Ignore quota errors
  }
}

export function loadNodeBridgeState(): NodeExtBridgeState {
  try {
    const raw = localStorage.getItem(KEY_NODE_BRIDGE);
    if (raw) return JSON.parse(raw) as NodeExtBridgeState;
  } catch {
    // Fallback
  }
  return {
    enabled: false,
    running: false,
    pid: null,
    memoryLimitMb: 512,
    activatedEvents: [],
  };
}

export function persistNodeBridgeState(state: NodeExtBridgeState): void {
  try {
    localStorage.setItem(KEY_NODE_BRIDGE, JSON.stringify(state));
  } catch {
    // Ignore quota errors
  }
}

export function getWorkspaceRecommendations(files: WorkspaceFile[]): OpenVsxListing[] {
  return CURATED_OPENVSX_CATALOG.filter((ext) => {
    const patterns = ext.recommendedForFiles ?? [];
    return files.some((f) =>
      patterns.some((pat) => f.name === pat || f.path.endsWith(pat))
    );
  });
}

export function listingToPlugin(listing: OpenVsxListing): WasmPluginItem {
  return {
    id: listing.id,
    name: listing.name,
    publisher: listing.publisher,
    version: listing.version,
    latestVersion: listing.version,
    description: listing.description,
    wasmEntry:
      listing.runtime === 'wasm-sandbox'
        ? `extensions/${listing.id}/plugin.wasm`
        : `ext-bridge/${listing.id}/extension.js`,
    enabled: true,
    source: 'open-vsx',
    runtime: listing.runtime,
    activationEvents: listing.activationEvents,
    contributes: listing.contributes,
    extensionSettings: Object.fromEntries(
      (listing.contributes.settings ?? []).map((s) => [s.key, s.defaultValue])
    ),
    actionId: 'word_count',
    capabilities: {
      readWorkspace: true,
      writeBuffers: false,
      registerCommands: true,
      allowNetwork: false,
    },
  };
}

/**
 * Attempts a live query against Eclipse Open VSX (only when user has opted in),
 * seamlessly merging with the local Open VSX catalog if offline or CORS-restricted.
 */
export async function searchOpenVsxRegistry(
  query: string,
  optedIn: boolean
): Promise<{ items: OpenVsxListing[]; liveFetched: boolean }> {
  const q = query.trim().toLowerCase();
  const localMatches = CURATED_OPENVSX_CATALOG.filter(
    (item) =>
      !q ||
      item.name.toLowerCase().includes(q) ||
      item.id.toLowerCase().includes(q) ||
      item.description.toLowerCase().includes(q)
  );
  if (!optedIn) {
    return { items: [], liveFetched: false };
  }
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 2400);
    const resp = await fetch(
      `https://open-vsx.org/api/-/search?query=${encodeURIComponent(query.trim() || 'rust')}&size=10`,
      { signal: controller.signal }
    );
    window.clearTimeout(timer);
    if (!resp.ok) return { items: localMatches, liveFetched: false };
    const data = (await resp.json()) as {
      extensions?: Array<{
        namespace?: string;
        name?: string;
        displayName?: string;
        version?: string;
        description?: string;
      }>;
    };
    const remoteItems: OpenVsxListing[] = (data.extensions ?? []).map((ext) => ({
      id: `${ext.namespace ?? 'openvsx'}.${ext.name ?? 'extension'}`,
      publisher: ext.namespace ?? 'openvsx',
      name: ext.displayName || ext.name || 'Open VSX Extension',
      version: ext.version ?? '0.1.0',
      description: ext.description || 'Eclipse Open VSX community extension.',
      license: 'Open Source (Open VSX)',
      runtime: 'node-bridge',
      activationEvents: ['onStartupFinished'],
      contributes: {
        commands: [
          {
            command: `${ext.namespace ?? 'ext'}.${ext.name ?? 'run'}`,
            title: `Activate ${ext.displayName || ext.name || 'Extension'}`,
          },
        ],
      },
    }));
    const seen = new Set(localMatches.map((m) => m.id));
    const merged = [...localMatches, ...remoteItems.filter((r) => !seen.has(r.id))];
    return { items: merged, liveFetched: true };
  } catch {
    return { items: localMatches, liveFetched: false };
  }
}

export function parseSideloadedExtensionFile(
  fileName: string,
  textContent: string
): { plugin: WasmPluginItem | null; error: string | null } {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.json')) {
    try {
      const parsed = JSON.parse(textContent) as Record<string, unknown>;
      const id = String(parsed.id || parsed.name || `local.${fileName.replace(/\.json$/, '')}`);
      const name = String(parsed.displayName || parsed.name || id);
      const version = String(parsed.version || '0.1.0');
      const description = String(parsed.description || 'Sideloaded local extension manifest.');
      const activationEvents = Array.isArray(parsed.activationEvents)
        ? (parsed.activationEvents as string[])
        : ['onStartupFinished'];
      return {
        plugin: {
          id,
          name,
          publisher: String(parsed.publisher || 'local-sideload'),
          version,
          latestVersion: version,
          description,
          wasmEntry: `sideload/${fileName}`,
          enabled: true,
          source: 'sideload',
          runtime: parsed.main ? 'node-bridge' : 'wasm-sandbox',
          activationEvents,
          contributes: {
            commands: [{ command: `${id}.run`, title: `Run ${name}` }],
          },
          actionId: 'word_count',
          capabilities: {
            readWorkspace: true,
            writeBuffers: false,
            registerCommands: true,
            allowNetwork: false,
          },
        },
        error: null,
      };
    } catch (err) {
      return {
        plugin: null,
        error: err instanceof Error ? err.message : 'Invalid JSON manifest',
      };
    }
  }
  if (lower.endsWith('.wasm') || lower.endsWith('.vsix')) {
    const base = fileName.replace(/\.(wasm|vsix)$/i, '');
    const isVsix = lower.endsWith('.vsix');
    return {
      plugin: {
        id: `sideload.${base.toLowerCase().replace(/[^a-z0-9-_]/g, '-')}`,
        name: base,
        publisher: 'local-sideload',
        version: '0.1.0',
        latestVersion: '0.1.0',
        description: isVsix
          ? `Locally sideloaded VSIX package (${fileName}) targeting optional Node.js Extension Host Bridge.`
          : `Locally sideloaded Extism WebAssembly module (${fileName}) isolated in Wasmtime sandbox.`,
        wasmEntry: `sideload/${fileName}`,
        enabled: true,
        source: 'sideload',
        runtime: isVsix ? 'node-bridge' : 'wasm-sandbox',
        activationEvents: ['onStartupFinished'],
        contributes: {
          commands: [{ command: `sideload.${base}.execute`, title: `Execute ${base}` }],
        },
        actionId: 'word_count',
        capabilities: {
          readWorkspace: true,
          writeBuffers: false,
          registerCommands: true,
          allowNetwork: false,
        },
      },
      error: null,
    };
  }
  return {
    plugin: null,
    error: 'Unsupported file type. Sideload a .wasm, .vsix, or extension package.json file.',
  };
}

// ---------------------------------------------------------------------------
// 2. KEYBINDINGS — Windows & Linux Ctrl-Only + Linux DE Conflict Detection
// ---------------------------------------------------------------------------

export function detectHostDesktopOs(): 'windows' | 'linux' {
  if (typeof navigator === 'undefined') return 'linux';
  const ua = `${navigator.platform || ''} ${navigator.userAgent || ''}`;
  return /Win/i.test(ua) ? 'windows' : 'linux';
}

export function resolveDefaultEolForOs(policy?: 'auto' | 'CRLF' | 'LF'): 'CRLF' | 'LF' {
  if (policy === 'CRLF' || policy === 'LF') return policy;
  return detectHostDesktopOs() === 'windows' ? 'CRLF' : 'LF';
}

export function normalizeCtrlChord(chord: string): string {
  return chord
    .replace(/Cmd\+/gi, 'Ctrl+')
    .replace(/Meta\+/gi, 'Ctrl+')
    .replace(/Opt\+/gi, 'Alt+')
    .trim();
}

export function formatShortcutForOs(chord: string): string {
  return normalizeCtrlChord(chord);
}

export function detectLinuxDeConflicts(entries: KeybindingEntry[]): import('../types/editor').LinuxDeConflictItem[] {
  const conflicts: import('../types/editor').LinuxDeConflictItem[] = [];
  for (const rule of entries) {
    const k = normalizeCtrlChord(rule.key).toLowerCase();
    if (k === 'ctrl+alt+up' || k === 'ctrl+alt+down') {
      conflicts.push({
        ruleId: rule.id,
        key: rule.key,
        command: rule.command,
        desktopEnvironment: 'GNOME / KDE / XFCE',
        reason: 'Linux desktop environments often bind Ctrl+Alt+Up/Down to switch workspaces.',
        suggestedRebind: k.endsWith('up') ? 'Shift+Alt+Up' : 'Shift+Alt+Down',
      });
    } else if (k === 'ctrl+alt+left' || k === 'ctrl+alt+right') {
      conflicts.push({
        ruleId: rule.id,
        key: rule.key,
        command: rule.command,
        desktopEnvironment: 'GNOME / Cinnamon / XFCE',
        reason: 'Ctrl+Alt+Left/Right switches virtual desktops on many Linux window managers.',
        suggestedRebind: k.endsWith('left') ? 'Ctrl+PageUp' : 'Ctrl+PageDown',
      });
    } else if (k === 'ctrl+alt+l') {
      conflicts.push({
        ruleId: rule.id,
        key: rule.key,
        command: rule.command,
        desktopEnvironment: 'GNOME / KDE / Cinnamon',
        reason: 'Ctrl+Alt+L triggers desktop screen lock on most Linux distributions.',
        suggestedRebind: 'Ctrl+Shift+Alt+L',
      });
    } else if (k === 'ctrl+shift+u') {
      conflicts.push({
        ruleId: rule.id,
        key: rule.key,
        command: rule.command,
        desktopEnvironment: 'IBus / GTK / Wayland IME',
        reason: 'Ctrl+Shift+U activates Unicode hex input in GTK/IBus on Linux.',
        suggestedRebind: 'Ctrl+Alt+U',
      });
    } else if (k === 'alt+drag' || k === 'alt+click') {
      conflicts.push({
        ruleId: rule.id,
        key: rule.key,
        command: rule.command,
        desktopEnvironment: 'X11 / KDE / XFCE',
        reason: 'Window managers commonly reserve Alt+Drag for moving windows.',
        suggestedRebind: 'Ctrl+Alt+Click',
      });
    }
  }
  return conflicts;
}

const WINDOWS_RESERVED_NAMES = new Set([
  'CON',
  'PRN',
  'AUX',
  'NUL',
  'COM1',
  'COM2',
  'COM3',
  'COM4',
  'COM5',
  'COM6',
  'COM7',
  'COM8',
  'COM9',
  'LPT1',
  'LPT2',
  'LPT3',
  'LPT4',
  'LPT5',
  'LPT6',
  'LPT7',
  'LPT8',
  'LPT9',
]);

export function inspectClientPlatformPath(
  raw: string,
  targetOs: 'windows' | 'linux'
): import('../types/editor').ClientPlatformPathInfo {
  const trimmed = raw.trim();
  const isUnc = trimmed.startsWith('\\\\') || trimmed.startsWith('//');
  const hasDriveLetter = /^[a-zA-Z]:[\\/]/.test(trimmed);
  const warnings: string[] = [];

  let windowsReservedName: string | null = null;
  for (const segment of trimmed.split(/[\\/]+/)) {
    if (!segment) continue;
    const stem = segment.split('.')[0].toUpperCase();
    if (WINDOWS_RESERVED_NAMES.has(stem)) {
      windowsReservedName = segment;
      warnings.push(
        `Windows reserved device name "${segment}" is forbidden on NTFS/FAT32 (CON, NUL, PRN, AUX, COM1-9, LPT1-9).`
      );
      break;
    }
    if (segment.endsWith('.') || segment.endsWith(' ')) {
      warnings.push(
        `Segment "${segment}" ends with a trailing dot or space, which Windows Win32 APIs reject.`
      );
    }
  }

  const needsWindowsLongPathPrefix =
    trimmed.length >= 248 && !trimmed.startsWith('\\\\?\\');
  if (targetOs === 'windows' && needsWindowsLongPathPrefix) {
    warnings.push(
      `Path length (${trimmed.length} chars) approaches Windows MAX_PATH (260); return-core automatically prefixes \\\\?\\ on save.`
    );
  }

  return {
    normalized: trimmed,
    isUnc,
    hasDriveLetter,
    needsWindowsLongPathPrefix,
    windowsReservedName,
    caseSensitiveFs: targetOs === 'linux',
    warnings,
  };
}

export function evaluateWhenClause(
  expr: string,
  ctx: { flags: Record<string, boolean>; values: Record<string, string> }
): boolean {
  const trimmed = expr.trim();
  if (!trimmed) return true;

  const stripParens = (s: string): string => {
    let cur = s.trim();
    while (cur.startsWith('(') && cur.endsWith(')')) {
      let depth = 0;
      let wraps = true;
      for (let i = 0; i < cur.length; i++) {
        if (cur[i] === '(') depth++;
        else if (cur[i] === ')') {
          depth--;
          if (depth === 0 && i < cur.length - 1) {
            wraps = false;
            break;
          }
        }
      }
      if (wraps) cur = cur.slice(1, -1).trim();
      else break;
    }
    return cur;
  };

  const splitTopLevel = (s: string, op: '||' | '&&'): string[] => {
    const parts: string[] = [];
    let depth = 0;
    let start = 0;
    for (let i = 0; i < s.length; i++) {
      if (s[i] === '(') depth++;
      else if (s[i] === ')') depth--;
      else if (depth === 0 && s.slice(i, i + op.length) === op) {
        parts.push(s.slice(start, i).trim());
        i += op.length - 1;
        start = i + 1;
      }
    }
    parts.push(s.slice(start).trim());
    return parts;
  };

  const evalOr = (s: string): boolean => {
    const clean = stripParens(s);
    const parts = splitTopLevel(clean, '||');
    if (parts.length > 1) return parts.some(evalAnd);
    return evalAnd(clean);
  };

  const evalAnd = (s: string): boolean => {
    const clean = stripParens(s);
    const parts = splitTopLevel(clean, '&&');
    if (parts.length > 1) return parts.every(evalAtom);
    return evalAtom(clean);
  };

  const evalAtom = (s: string): boolean => {
    const clean = stripParens(s);
    if (clean.startsWith('!')) return !evalAtom(clean.slice(1));
    const neq = clean.indexOf('!=');
    if (neq !== -1) {
      const k = clean.slice(0, neq).trim();
      const v = clean.slice(neq + 2).trim().replace(/^['"]|['"]$/g, '');
      return (ctx.values[k] ?? '') !== v;
    }
    const eq = clean.indexOf('==');
    if (eq !== -1) {
      const k = clean.slice(0, eq).trim();
      const v = clean.slice(eq + 2).trim().replace(/^['"]|['"]$/g, '');
      return (ctx.values[k] ?? '') === v;
    }
    if (clean === 'true') return true;
    if (clean === 'false') return false;
    return Boolean(ctx.flags[clean]);
  };

  return evalOr(trimmed);
}

export function getDefaultKeybindings(keymap: KeymapMode): KeybindingEntry[] {
  const core: KeybindingEntry[] = [
    { id: 'kb-cmd-palette', key: 'Ctrl+Shift+P', command: 'workbench.action.showCommands', label: 'Show All Commands', when: '', source: 'default' },
    { id: 'kb-quick-open', key: 'Ctrl+P', command: 'workbench.action.quickOpen', label: 'Quick Open File', when: '', source: 'default' },
    { id: 'kb-save', key: 'Ctrl+S', command: 'workbench.action.files.save', label: 'Save File', when: 'editorTextFocus', source: 'default' },
    { id: 'kb-find', key: 'Ctrl+F', command: 'actions.find', label: 'Find in File', when: 'editorFocus', source: 'default' },
    { id: 'kb-replace', key: 'Ctrl+H', command: 'editor.action.startFindReplaceAction', label: 'Replace in File', when: 'editorFocus', source: 'default' },
    { id: 'kb-search-ws', key: 'Ctrl+Shift+F', command: 'workbench.action.findInFiles', label: 'Search Across Files', when: '', source: 'default' },
    { id: 'kb-next-match', key: 'Ctrl+D', command: 'editor.action.addSelectionToNextFindMatch', label: 'Add Selection to Next Find Match', when: 'editorTextFocus', source: 'default' },
    { id: 'kb-select-all-occ', key: 'Ctrl+Shift+L', command: 'editor.action.selectHighlights', label: 'Select All Occurrences', when: 'editorTextFocus', source: 'default' },
    { id: 'kb-cursor-below', key: 'Ctrl+Alt+Down', command: 'editor.action.insertCursorBelow', label: 'Insert Cursor Below', when: 'editorTextFocus', source: 'default' },
    { id: 'kb-toggle-comment', key: 'Ctrl+/', command: 'editor.action.commentLine', label: 'Toggle Line Comment', when: 'editorTextFocus && !editorReadonly', source: 'default' },
    { id: 'kb-format-doc', key: 'Shift+Alt+F', command: 'editor.action.formatDocument', label: 'Format Document', when: 'editorTextFocus && !editorReadonly', source: 'default' },
    { id: 'kb-goto-def', key: 'F12', command: 'editor.action.revealDefinition', label: 'Go to Definition', when: 'editorTextFocus', source: 'default' },
    { id: 'kb-rename', key: 'F2', command: 'editor.action.rename', label: 'Rename Symbol', when: 'editorTextFocus && !editorReadonly', source: 'default' },
    { id: 'kb-build-task', key: 'Ctrl+Shift+B', command: 'workbench.action.tasks.build', label: 'Run Build Task', when: 'workspaceTrusted', source: 'default' },
    { id: 'kb-run-file', key: 'F5', command: 'return.runActiveFile', label: 'Run Active File / Start Debugging', when: 'workspaceTrusted', source: 'default' },
    { id: 'kb-terminal', key: 'Ctrl+`', command: 'workbench.action.terminal.toggleTerminal', label: 'Toggle Integrated Terminal', when: '', source: 'default' },
    { id: 'kb-monolith', key: 'Ctrl+Alt+M', command: 'return.toggleMonolithMode', label: 'Toggle Monolith Overlay Mode', when: '', source: 'default' },
  ];

  if (keymap === 'vim') {
    core.push(
      { id: 'kb-vim-dd', key: 'd d', command: 'editor.action.deleteLines', label: 'Vim: Delete Line', when: "editorTextFocus && vim.mode == 'NORMAL'", source: 'vim' },
      { id: 'kb-vim-yy', key: 'y y', command: 'editor.action.copyLinesDownAction', label: 'Vim: Yank Line', when: "editorTextFocus && vim.mode == 'NORMAL'", source: 'vim' },
      { id: 'kb-vim-insert', key: 'i', command: 'vim.enterInsertMode', label: 'Vim: Enter Insert Mode', when: "editorTextFocus && vim.mode == 'NORMAL'", source: 'vim' }
    );
  } else if (keymap === 'emacs') {
    core.push(
      { id: 'kb-emacs-kill', key: 'Ctrl+K', command: 'editor.action.deleteLines', label: 'Emacs: Kill Line', when: 'editorTextFocus && !editorReadonly', source: 'emacs' },
      { id: 'kb-emacs-bol', key: 'Ctrl+A', command: 'cursorHome', label: 'Emacs: Beginning of Line', when: 'editorTextFocus', source: 'emacs' },
      { id: 'kb-emacs-eol', key: 'Ctrl+E', command: 'cursorEnd', label: 'Emacs: End of Line', when: 'editorTextFocus', source: 'emacs' }
    );
  } else if (keymap === 'sublime') {
    core.push(
      { id: 'kb-sub-join', key: 'Ctrl+J', command: 'editor.action.joinLines', label: 'Sublime: Join Lines', when: 'editorTextFocus && !editorReadonly', source: 'sublime' },
      { id: 'kb-sub-dup', key: 'Ctrl+Shift+D', command: 'editor.action.copyLinesDownAction', label: 'Sublime: Duplicate Line', when: 'editorTextFocus && !editorReadonly', source: 'sublime' },
      { id: 'kb-sub-del', key: 'Ctrl+Shift+K', command: 'editor.action.deleteLines', label: 'Sublime: Delete Line', when: 'editorTextFocus && !editorReadonly', source: 'sublime' },
      { id: 'kb-sub-swap-up', key: 'Ctrl+Shift+Up', command: 'editor.action.moveLinesUpAction', label: 'Sublime: Swap Line Up', when: 'editorTextFocus && !editorReadonly', source: 'sublime' }
    );
  }
  return core;
}

export function loadUserKeybindings(): KeybindingEntry[] {
  try {
    const raw = localStorage.getItem(KEY_KEYBINDINGS);
    if (raw) return JSON.parse(raw) as KeybindingEntry[];
  } catch {
    // Fallback
  }
  return [];
}

export function persistUserKeybindings(entries: KeybindingEntry[]): void {
  try {
    localStorage.setItem(KEY_KEYBINDINGS, JSON.stringify(entries));
  } catch {
    // Ignore quota errors
  }
}

// ---------------------------------------------------------------------------
// 3. SCOPED SETTINGS & FULL VS CODE SETTING ID MAPPING
// ---------------------------------------------------------------------------

export function loadScopedSettings(): ScopedSettingsStore {
  try {
    const raw = localStorage.getItem(KEY_SCOPED_SETTINGS);
    if (raw) return JSON.parse(raw) as ScopedSettingsStore;
  } catch {
    // Fallback
  }
  return {
    workspace: {
      'editor.tabSize': 4,
      'files.trimTrailingWhitespace': true,
    },
    folder: {
      'editor.rulers': [80, 100],
    },
    languageOverrides: {
      rust: { 'editor.tabSize': 4, 'editor.formatOnSave': true },
      typescript: { 'editor.tabSize': 2, 'editor.formatOnSave': true },
      python: { 'editor.tabSize': 4, 'editor.insertSpaces': true },
      markdown: { 'editor.wordWrap': 'on', 'editor.minimap.enabled': false },
    },
  };
}

export function persistScopedSettings(store: ScopedSettingsStore): void {
  try {
    localStorage.setItem(KEY_SCOPED_SETTINGS, JSON.stringify(store));
  } catch {
    // Ignore quota errors
  }
}

export function formatVsCodeSettingsJsonc(
  settings: EditorSettings,
  scoped: ScopedSettingsStore
): string {
  const doc: Record<string, unknown> = {
    'workbench.colorTheme': settings.highContrast
      ? `return Monochrome High Contrast (${settings.theme})`
      : `return Monochrome (${settings.theme})`,
    'workbench.iconTheme': settings.fileIconTheme ?? 'minimal-mono',
    'workbench.productIconTheme': settings.productIconTheme ?? 'hairline-lucide',
    'editor.fontFamily': "'JetBrains Mono', monospace",
    'editor.fontSize': settings.fontSize,
    'editor.lineHeight': settings.lineHeight,
    'editor.fontLigatures': settings.fontLigatures,
    'editor.tabSize': settings.tabSize,
    'editor.insertSpaces': settings.insertSpaces,
    'editor.wordWrap': settings.wordWrap ? 'on' : 'off',
    'editor.minimap.enabled': settings.minimap,
    'editor.stickyScroll.enabled': settings.stickyScroll,
    'editor.cursorStyle': settings.cursorStyle,
    'editor.renderWhitespace': settings.renderWhitespace,
    'editor.guides.indentation': settings.renderIndentGuides,
    'editor.guides.bracketPairs': settings.bracketPairDepth,
    'editor.smoothScrolling': settings.smoothScrolling,
    'editor.inlayHints.enabled': settings.inlayHints ? 'on' : 'off',
    'editor.codeLens': settings.codeLens,
    'editor.colorDecorators': settings.colorDecorators,
    'editor.linkedEditing': settings.linkedEditing,
    'editor.formatOnSave': settings.formatOnSave,
    'editor.formatOnPaste': settings.formatOnPaste,
    'editor.formatOnType': settings.formatOnType,
    'files.autoSave': settings.autoSaveMode,
    'files.autoSaveDelay': settings.autoSaveMs,
    'files.trimTrailingWhitespace': settings.trimTrailingWhitespace,
    'return.keymapMode': settings.keymapMode,
    'return.locale': settings.locale,
    'telemetry.telemetryLevel': 'off',
  };

  for (const [lang, overrides] of Object.entries(scoped.languageOverrides)) {
    doc[`[${lang}]`] = overrides;
  }

  return `// return local settings.jsonc (VS Code setting IDs, 100% local)\n${JSON.stringify(doc, null, 2)}\n`;
}

// ---------------------------------------------------------------------------
// 4. MONOCHROME FILE ICON & PRODUCT ICON THEMES
// ---------------------------------------------------------------------------

export const FILE_ICON_THEMES: Array<{
  id: FileIconThemeId;
  label: string;
  description: string;
  sample: string;
}> = [
  { id: 'minimal-mono', label: 'Minimal Monochrome', description: 'Crisp 1px hairline outline file icons', sample: '▢ .rs  ▢ .ts  ▢ .py' },
  { id: 'geometric-outline', label: 'Geometric Hairline', description: 'Distinct geometric monochrome shapes per language', sample: '◇ .rs  △ .ts  ○ .py' },
  { id: 'ascii-glyph', label: 'ASCII Typographic', description: 'Pure JetBrains Mono two-letter tags', sample: '[RS] [TS] [PY] [MD]' },
  { id: 'none', label: 'None (Text Only)', description: 'Zero icons — pure typographic tree', sample: 'main.rs  App.tsx' },
];

export const PRODUCT_ICON_THEMES: Array<{
  id: ProductIconThemeId;
  label: string;
  description: string;
}> = [
  { id: 'hairline-lucide', label: 'Hairline Stroke (1.5px)', description: 'Ultra-thin architectural stroke icons' },
  { id: 'sharp-box', label: 'Sharp Drafting (1.2px)', description: 'Crisp geometric drafting strokes' },
  { id: 'codicon-mono', label: 'Dense Monochrome (1.8px)', description: 'Higher-weight monochrome UI glyphs' },
];

export function getFileIconBadge(
  fileName: string,
  theme: FileIconThemeId = 'minimal-mono'
): string | null {
  if (theme === 'none') return null;
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  if (theme === 'ascii-glyph') {
    const map: Record<string, string> = {
      rs: 'RS',
      ts: 'TS',
      tsx: 'TX',
      js: 'JS',
      py: 'PY',
      md: 'MD',
      json: 'JN',
      toml: 'TM',
      css: 'CS',
      html: 'HT',
      c: 'C',
      cpp: 'C+',
    };
    return `[${map[ext] ?? 'TX'}]`;
  }
  if (theme === 'geometric-outline') {
    const map: Record<string, string> = {
      rs: '◇',
      ts: '△',
      tsx: '▲',
      js: '▽',
      py: '○',
      md: '≡',
      json: '◈',
      toml: '▣',
      css: '◎',
      html: '◫',
    };
    return map[ext] ?? '□';
  }
  return null;
}

// ---------------------------------------------------------------------------
// 5. LOCAL ENCRYPTED ARCHIVE SETTINGS SYNC (Web Crypto AES-GCM, 100% Local)
// ---------------------------------------------------------------------------

export interface LocalSyncBundle {
  schemaVersion: number;
  exportedAt: string;
  profileName: string;
  settings: EditorSettings;
  scopedSettings: ScopedSettingsStore;
  themeTokens: MonochromeThemeTokens;
  userKeybindings: KeybindingEntry[];
  installedPluginIds: string[];
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

async function deriveAesKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations: 60000,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptLocalSyncBundle(
  bundle: LocalSyncBundle,
  passphrase: string
): Promise<string> {
  if (passphrase.length < 4) {
    throw new Error('Passphrase must be at least 4 characters');
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(passphrase, salt);
  const plaintext = new TextEncoder().encode(JSON.stringify(bundle));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext)
  );
  return JSON.stringify(
    {
      format: 'return-local-sync-aes256gcm-v1',
      salt: bytesToBase64(salt),
      iv: bytesToBase64(iv),
      ciphertext: bytesToBase64(ciphertext),
    },
    null,
    2
  );
}

export async function decryptLocalSyncBundle(
  archiveJson: string,
  passphrase: string
): Promise<LocalSyncBundle> {
  const parsed = JSON.parse(archiveJson) as {
    format?: string;
    salt?: string;
    iv?: string;
    ciphertext?: string;
  };
  if (parsed.format !== 'return-local-sync-aes256gcm-v1' || !parsed.salt || !parsed.iv || !parsed.ciphertext) {
    throw new Error('Unrecognized local sync archive format');
  }
  const salt = base64ToBytes(parsed.salt);
  const iv = base64ToBytes(parsed.iv);
  const ciphertext = base64ToBytes(parsed.ciphertext);
  const key = await deriveAesKey(passphrase, salt);
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    ciphertext as BufferSource
  );
  return JSON.parse(new TextDecoder().decode(decrypted)) as LocalSyncBundle;
}
