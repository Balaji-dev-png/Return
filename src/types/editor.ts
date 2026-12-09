export type ThemeMode = 'dark' | 'light' | 'system';

export type LineEnding = 'LF' | 'CRLF';

export type TextEncoding = 'UTF-8' | 'UTF-8 BOM' | 'UTF-16 LE' | 'UTF-16 BE';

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
}

export interface EditorSettings {
  theme: ThemeMode;
  highContrast: boolean;
  fontSize: number;
  lineHeight: number;
  tabSize: number;
  insertSpaces: boolean;
  wordWrap: boolean;
  minimap: boolean;
  stickyScroll: boolean;
  autoCloseBrackets: boolean;
  autoIndent: boolean;
  autoSaveMs: number;
  formatOnSave: boolean;
  keymapMode: KeymapMode;
  showGitBlame: boolean;
  locale: string;
  telemetry: false;
  keybindings: Record<string, string>;
}

export interface SearchQuery {
  pattern: string;
  isRegex: boolean;
  caseSensitive: boolean;
  wholeWord: boolean;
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

export type KeymapMode = 'standard' | 'vim' | 'emacs';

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
  files: Record<string, string>;
}

export interface DiffHunkLine {
  kind: 'equal' | 'added' | 'removed';
  oldLine: number | null;
  newLine: number | null;
  text: string;
}

export interface WasmPluginItem {
  id: string;
  name: string;
  version: string;
  description: string;
  wasmEntry: string;
  enabled: boolean;
  actionId: 'sort_lines' | 'strip_trailing' | 'insert_license' | 'word_count' | 'custom';
  capabilities: {
    readWorkspace: boolean;
    writeBuffers: boolean;
    registerCommands: boolean;
    allowNetwork: false;
  };
}

export interface LocalTaskItem {
  id: string;
  label: string;
  command: string;
  description: string;
}

export interface DapState {
  running: boolean;
  paused: boolean;
  activeFilePath: string | null;
  activeLine: number | null;
  stackFrames: Array<{ id: number; name: string; filePath: string; line: number }>;
  variables: Array<{ name: string; value: string; type: string }>;
}

export type BottomDrawerTab = 'terminal' | 'tasks' | 'debug' | null;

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

export type PaletteMode = 'commands' | 'files' | 'line' | null;

export interface SessionState {
  openTabIds: string[];
  activeTabId: string;
  splitTabId: string | null;
  recentFileIds: string[];
}
