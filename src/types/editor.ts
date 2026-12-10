export type ThemeMode = 'dark' | 'light' | 'system';

export type LineEnding = 'LF' | 'CRLF';

export type TextEncoding =
  | 'UTF-8'
  | 'UTF-8 BOM'
  | 'UTF-16 LE'
  | 'UTF-16 BE'
  | 'ISO-8859-1'
  | 'Windows-1252';

export type TokenKind =
  | 'keyword'
  | 'type'
  | 'function'
  | 'string'
  | 'number'
  | 'comment'
  | 'macro'
  | 'operator'
  | 'punctuation'
  | 'plain';

export interface StyledToken {
  text: string;
  kind: TokenKind;
  start: number;
  end: number;
}

export interface Diagnostic {
  line: number;
  col: number;
  severity: 'error' | 'warning';
  message: string;
  source: string;
}

export interface FoldRegion {
  startLine: number;
  endLine: number;
  label: string;
}

export interface UndoTreeNode {
  id: number;
  parent: number | null;
  children: number[];
  activeChild: number;
  content: string;
  label: string;
  timestamp: number;
  cursorOffset: number;
}

export interface UndoTreeState {
  nodes: UndoTreeNode[];
  currentId: number;
}

export interface HistorySnapshot {
  id: string;
  filePath: string;
  content: string;
  timestamp: number;
  byteLength: number;
  label: string;
}

export interface WorkspaceFile {
  id: string;
  path: string;
  name: string;
  content: string;
  savedContent: string;
  language: string;
  encoding: TextEncoding;
  eol: LineEnding;
  largeFileMode: boolean;
  readOnly: boolean;
  updatedAt: number;
  undoTree: UndoTreeState;
  isBinary?: boolean;
  mimeType?: string;
  binaryDataUrl?: string;
}

export type WhitespaceRenderMode = 'none' | 'boundary' | 'selection' | 'all';
export type CursorStyleMode = 'line' | 'block' | 'underline';
export type AutoSaveMode = 'off' | 'afterDelay' | 'onFocusChange';
export type EditorViewMode = 'code' | 'hex' | 'image' | 'markdown-preview' | 'markdown-split';

export interface BookmarkItem {
  id: string;
  fileId: string;
  filePath: string;
  line: number;
  label?: string;
  preview?: string;
}

export interface MergeConflictBlock {
  index: number;
  startLine: number;
  sepLine: number;
  endLine: number;
  currentLabel: string;
  incomingLabel: string;
  currentText: string;
  incomingText: string;
}

export interface EditorSettings {
  theme: ThemeMode;
  highContrast: boolean;
  fontSize: number;
  lineHeight: number;
  fontLigatures: boolean;
  tabSize: number;
  insertSpaces: boolean;
  wordWrap: boolean;
  minimap: boolean;
  stickyScroll: boolean;
  autoCloseBrackets: boolean;
  autoIndent: boolean;
  autoSaveMode: AutoSaveMode;
  autoSaveMs: number;
  formatOnSave: boolean;
  formatOnPaste: boolean;
  formatOnType: boolean;
  trimTrailingWhitespace: boolean;
  renderWhitespace: WhitespaceRenderMode;
  renderIndentGuides: boolean;
  rulers: number[];
  cursorStyle: CursorStyleMode;
  smoothScrolling: boolean;
  bracketPairDepth: boolean;
  inlayHints: boolean;
  codeLens: boolean;
  errorLens: boolean;
  colorDecorators: boolean;
  linkedEditing: boolean;
  keymapMode: KeymapMode;
  showGitBlame: boolean;
  locale: string;
  fileIconTheme?: FileIconThemeId;
  productIconTheme?: ProductIconThemeId;
  audioCues?: boolean;
  autoUpdateOptIn?: boolean;
  crashReportingOptIn?: boolean;
  defaultEolPolicy?: 'auto' | 'CRLF' | 'LF';
  sandboxMode?: 'standard' | 'linux-bwrap' | 'windows-restricted';
  telemetry: false;
  keybindings: Record<string, string>;
}

export interface SearchQuery {
  pattern: string;
  isRegex: boolean;
  caseSensitive: boolean;
  wholeWord: boolean;
  preserveCase?: boolean;
}

export interface SearchMatch {
  line: number;
  col: number;
  startOffset: number;
  endOffset: number;
  length: number;
  lineText: string;
}

export interface WorkspaceSearchMatch {
  fileId: string;
  filePath: string;
  line: number;
  col: number;
  lineText: string;
}

export interface CursorPosition {
  line: number;
  col: number;
  offset: number;
  utf16Col: number;
}

export interface ExtraCursor {
  offset: number;
  length: number;
}

export interface LanguageConfig {
  id: string;
  displayName: string;
  extensions: string[];
  shebangs: string[];
  commentPrefix: string;
  keywords: string[];
  treeSitterGrammar?: string;
  textMateFallback?: string;
  lspCommand?: string;
  lspArgs?: string[];
  formatterCommand?: string;
  isCustom?: boolean;
}

export type CompletionKind = 'fn' | 'struct' | 'trait' | 'var' | 'keyword' | 'snippet';

export interface CompletionItem {
  label: string;
  insertText: string;
  kind: CompletionKind;
  detail: string;
  documentation?: string;
}

export interface HoverInfo {
  symbol: string;
  kind: string;
  signature: string;
  documentation?: string;
  filePath: string;
  line: number;
}

export interface SignatureHelpInfo {
  functionName: string;
  signature: string;
  parameters: string[];
  activeParameter: number;
  documentation?: string;
}

export interface SymbolLocation {
  fileId: string;
  filePath: string;
  line: number;
  col: number;
  lineText: string;
  symbol: string;
}

export interface CodeActionItem {
  id: string;
  title: string;
  kind: 'quickfix' | 'refactor' | 'format';
  apply: (content: string) => string;
}

export type KeymapMode = 'standard' | 'vim' | 'emacs' | 'sublime';

export type FileIconThemeId = 'minimal-mono' | 'geometric-outline' | 'ascii-glyph' | 'none';
export type ProductIconThemeId = 'hairline-lucide' | 'sharp-box' | 'codicon-mono';
export type SettingsScopeId = 'user' | 'workspace' | 'folder' | 'language';
export type SupportedLocaleId = 'en' | 'es' | 'fr' | 'de' | 'ja' | 'zh-CN';

export type VimMode = 'NORMAL' | 'INSERT';

export interface MonochromeThemeTokens {
  darkCanvas: string;
  darkSurface: string;
  darkHairline: string;
  darkInk: string;
  lightCanvas: string;
  lightSurface: string;
  lightHairline: string;
  lightInk: string;
  italicComments: boolean;
  underlineTypes: boolean;
  boldKeywords: boolean;
}

export interface LocalGitCommit {
  sha: string;
  message: string;
  author: string;
  timestamp: number;
  branch?: string;
  files: Record<string, string>;
}

export type GutterDiffKind = 'added' | 'modified' | 'deleted';

export interface GitTagItem {
  name: string;
  sha: string;
  message?: string;
  createdAt: number;
}

export interface GitStashItem {
  id: string;
  message: string;
  branch: string;
  timestamp: number;
  files: Record<string, string>;
}

export interface LocalGitRepoState {
  initialized: boolean;
  currentBranch: string;
  branches: Record<string, string>; // branchName -> head commit sha
  stagedPaths: string[];
  tags: GitTagItem[];
  stashes: GitStashItem[];
  commitMessageHistory: string[];
  remoteUrl: string;
  remoteBranches: Record<string, string>; // simulated local bare remote refs
  lastSyncAt: number | null;
}

export interface HierarchyNode {
  symbol: string;
  kind: string;
  fileId: string;
  filePath: string;
  line: number;
  col: number;
  detail: string;
}

export interface CallHierarchyData {
  target: string;
  incoming: HierarchyNode[];
  outgoing: HierarchyNode[];
}

export interface TypeHierarchyData {
  target: string;
  supertypes: HierarchyNode[];
  subtypes: HierarchyNode[];
}

export interface ReplacePreviewItem {
  fileId: string;
  filePath: string;
  line: number;
  originalLine: string;
  replacedLine: string;
}

export type ShellProfileId =
  | 'pwsh'
  | 'powershell'
  | 'cmd'
  | 'git-bash'
  | 'wsl'
  | 'bash'
  | 'zsh'
  | 'fish';

export interface TerminalCommandEntry {
  id: string;
  command: string;
  output: string[];
  exitCode: number;
  durationMs: number;
  timestamp: number;
}

export interface TerminalTabSession {
  id: string;
  title: string;
  profile: ShellProfileId;
  cwd: string;
  envVars: Record<string, string>;
  entries: TerminalCommandEntry[];
  history: string[];
}

export interface DiffHunkLine {
  kind: 'equal' | 'added' | 'removed';
  oldLine: number | null;
  newLine: number | null;
  text: string;
}

export interface ExtensionContributions {
  commands?: Array<{ command: string; title: string; category?: string }>;
  menus?: string[];
  keybindings?: Array<{ command: string; key: string; when?: string }>;
  themes?: string[];
  languages?: string[];
  snippets?: string[];
  views?: string[];
  settings?: Array<{ key: string; description: string; defaultValue: string }>;
}

export interface WasmPluginItem {
  id: string;
  name: string;
  publisher?: string;
  version: string;
  latestVersion?: string;
  description: string;
  wasmEntry: string;
  enabled: boolean;
  source?: 'builtin' | 'open-vsx' | 'sideload';
  runtime?: 'wasm-sandbox' | 'node-bridge';
  activationEvents?: string[];
  contributes?: ExtensionContributions;
  extensionSettings?: Record<string, string | boolean | number>;
  actionId: 'sort_lines' | 'strip_trailing' | 'insert_license' | 'word_count' | 'custom';
  capabilities: {
    readWorkspace: boolean;
    writeBuffers: boolean;
    registerCommands: boolean;
    allowNetwork: false;
  };
}

export interface OpenVsxListing {
  id: string;
  publisher: string;
  name: string;
  version: string;
  description: string;
  license: string;
  runtime: 'wasm-sandbox' | 'node-bridge';
  activationEvents: string[];
  contributes: ExtensionContributions;
  recommendedForFiles?: string[];
}

export interface KeybindingEntry {
  id: string;
  key: string;
  command: string;
  label: string;
  when: string;
  source: 'default' | 'user' | 'vim' | 'emacs' | 'sublime' | 'extension';
}

export interface LinuxDeConflictItem {
  ruleId: string;
  key: string;
  command: string;
  desktopEnvironment: string;
  reason: string;
  suggestedRebind: string;
}

export interface ClientPlatformPathInfo {
  normalized: string;
  isUnc: boolean;
  hasDriveLetter: boolean;
  needsWindowsLongPathPrefix: boolean;
  windowsReservedName: string | null;
  caseSensitiveFs: boolean;
  warnings: string[];
}

export interface ScopedSettingsStore {
  workspace: Record<string, unknown>;
  folder: Record<string, unknown>;
  languageOverrides: Record<string, Record<string, unknown>>;
}

export interface NodeExtBridgeState {
  enabled: boolean;
  running: boolean;
  pid: number | null;
  memoryLimitMb: number;
  activatedEvents: string[];
}

export interface LocalTaskItem {
  id: string;
  label: string;
  command: string;
  description: string;
}

export type DapAdapterId = 'codelldb' | 'js-debug' | 'debugpy';

export type DapBreakpointKind = 'line' | 'conditional' | 'logpoint' | 'function' | 'data';

export interface DapBreakpointEntry {
  id: string;
  kind: DapBreakpointKind;
  enabled: boolean;
  fileId?: string;
  filePath?: string;
  line?: number;
  condition?: string;
  logMessage?: string;
  functionName?: string;
  dataVariable?: string;
  dataAccess?: 'read' | 'write' | 'readWrite';
}

export interface DapWatchItem {
  id: string;
  expression: string;
}

export interface DapConsoleEntry {
  id: string;
  kind: 'input' | 'output' | 'logpoint' | 'error' | 'system';
  text: string;
  timestamp: number;
}

export interface DapLaunchConfig {
  name: string;
  type: string; // 'lldb' | 'pwa-node' | 'python'
  request: 'launch' | 'attach';
  program?: string;
  args?: string[];
  cwd?: string;
  preLaunchTask?: string;
}

export interface DapCompoundLaunchConfig {
  name: string;
  configurations: string[];
  stopAll?: boolean;
}

export interface DapLaunchFile {
  version: string;
  configurations: DapLaunchConfig[];
  compounds: DapCompoundLaunchConfig[];
}

export interface DapState {
  running: boolean;
  paused: boolean;
  adapterName?: string;
  launchConfigName?: string;
  activeFrameId?: number;
  activeFilePath: string | null;
  activeLine: number | null;
  stackFrames: Array<{ id: number; name: string; filePath: string; line: number }>;
  variables: Array<{ name: string; value: string; type: string; scope?: 'Local' | 'Global' }>;
  loadedScripts?: Array<{ fileId: string; path: string; language: string }>;
  consoleEntries?: DapConsoleEntry[];
}

export interface TaskConfigItem {
  id: string;
  label: string;
  type: 'cargo' | 'npm' | 'shell' | 'make' | 'python';
  command: string;
  description?: string;
  group?: 'build' | 'test' | 'none';
  isDefaultBuild?: boolean;
  isBackground?: boolean;
  dependsOn?: string[];
  problemMatcher?: '$rustc' | '$tsc' | '$eslint-compact' | '$gcc' | '';
  source: 'tasks.json' | 'auto-detected';
}

export type LspServerStatus = 'installed' | 'running' | 'available';

export interface BundledLspServerInfo {
  languageId: string;
  displayName: string;
  extensions: string[];
  serverName: string;
  binary: string;
  installCommand: string;
  grammarEngine: 'tree-sitter' | 'textmate-fallback';
  capabilities: {
    completion: boolean;
    hover: boolean;
    signatureHelp: boolean;
    diagnostics: boolean;
    formatting: boolean;
    rename: boolean;
    codeActions: boolean;
    semanticTokens: boolean;
    inlayHints: boolean;
    foldingRanges: boolean;
    documentLinks: boolean;
    workspaceEdit: boolean;
  };
}

export interface DocumentLinkItem {
  line: number;
  startCol: number;
  endCol: number;
  target: string;
  kind: 'url' | 'import' | 'include' | 'mod';
}

export type BottomDrawerTab = 'terminal' | 'tasks' | 'debug' | 'output' | 'processes' | null;

export type DrawerView =
  | 'explorer'
  | 'search'
  | 'history'
  | 'settings'
  | 'problems'
  | 'languages'
  | 'references'
  | 'git'
  | 'plugins'
  | 'theme'
  | null;

export type PaletteMode =
  | 'commands'
  | 'files'
  | 'line'
  | 'symbols'
  | 'workspace-symbols'
  | null;

export interface NavLocation {
  fileId: string;
  line: number;
  col: number;
}

export type WorkbenchActivity =
  | 'explorer'
  | 'search'
  | 'git'
  | 'debug'
  | 'plugins'
  | 'languages'
  | 'history'
  | 'settings'
  | 'theme';

export type SecondarySidebarView =
  | 'outline'
  | 'timeline'
  | 'references'
  | 'problems'
  | 'bookmarks'
  | 'hierarchy';

export type PanelPosition = 'bottom' | 'left' | 'right';

export type EditorGridLayout = 'single' | 'split-right' | 'split-down' | 'grid';

export type SpecialTabId =
  | '__special__:welcome'
  | '__special__:walkthrough'
  | '__special__:release-notes'
  | '__special__:search-editor';

export interface EditorTabEntry {
  id: string; // WorkspaceFile.id or SpecialTabId
  pinned: boolean;
  preview: boolean;
}

export interface EditorGroup {
  id: string;
  tabs: EditorTabEntry[];
  activeTabId: string | null;
}

export interface WorkspaceRootFolder {
  id: string;
  name: string;
  prefix: string; // virtual folder prefix in local workspace
}

export interface WorkspaceProfile {
  id: string;
  name: string;
  keymapMode: KeymapMode;
  fontSize: number;
  monolithMode: boolean;
  centeredLayout: boolean;
  wordWrap: boolean;
  minimap: boolean;
}

export interface RecentWorkspaceItem {
  id: string;
  name: string;
  roots: string[];
  lastOpened: number;
  trusted: boolean;
}

export interface WorkbenchState {
  monolithMode: boolean;
  centeredLayout: boolean;
  showMenuBar: boolean;
  showActivityBar: boolean;
  primarySidebarOpen: boolean;
  primaryActivity: WorkbenchActivity;
  secondarySidebarOpen: boolean;
  secondaryView: SecondarySidebarView;
  panelPosition: PanelPosition;
  gridLayout: EditorGridLayout;
  groups: EditorGroup[];
  activeGroupId: string;
  workspaceTrusted: boolean;
  workspaceRoots: WorkspaceRootFolder[];
  activeProfileId: string;
  profiles: WorkspaceProfile[];
  recentWorkspaces: RecentWorkspaceItem[];
  completedWalkthroughSteps: string[];
}

export interface SessionState {
  openTabIds: string[];
  activeTabId: string;
  splitTabId: string | null;
  recentFileIds: string[];
}

export type RemoteTargetKind = 'local' | 'ssh' | 'wsl';

export interface SshHostConfigItem {
  alias: string;
  hostName: string;
  user: string;
  port: number;
  identityFile?: string;
  remotePath: string;
}

export interface WslDistroItem {
  name: string;
  wslVersion: 1 | 2;
  state: 'Running' | 'Stopped';
  isDefault: boolean;
  defaultPath: string;
}

export interface RemoteTargetState {
  kind: RemoteTargetKind;
  label: string;
  detail: string;
  sshAlias?: string;
  wslDistro?: string;
  connectedAt?: number;
}

export interface LocalCredentialItem {
  id: string;
  service: string;
  account: string;
  secretEncoded: string;
  backend: 'os-keyring' | 'local-encrypted-vault';
  updatedAt: number;
}

export type WorkbenchLogLevel = 'INFO' | 'WARN' | 'ERROR';

export interface WorkbenchLogEntry {
  id: string;
  timestamp: number;
  channel: 'return-core' | 'LSP' | 'DAP' | 'Git' | 'Extensions' | 'Remote' | 'Tasks' | 'Security';
  level: WorkbenchLogLevel;
  message: string;
}

export interface ProcessMetricItem {
  pid: number;
  name: string;
  crateName: string;
  cpuPercent: number;
  memoryMb: number;
  status: 'Running' | 'Idle' | 'Sandboxed' | 'Connected';
}

export interface PerformanceProfileReport {
  measuredAt: number;
  totalFiles: number;
  totalLines: number;
  totalBytes: number;
  tokenizeDurationMs: number;
  linesPerSecond: number;
  domNodes: number;
  estimatedHeapMb: number | null;
}

