import type {
  EditorSettings,
  HistorySnapshot,
  SessionState,
  WorkspaceFile,
} from '../types/editor';
import { createUndoTree, formatSettingsAsJsonc, parseJsonc } from './bufferOps';
import { detectLanguage } from './monochromeSyntax';

const DB_NAME = 'return_local_workspace_v1';
const DB_VERSION = 1;
const STORE_FILES = 'files';
const STORE_HISTORY = 'history';
const KEY_SETTINGS_JSONC = 'return.settings.jsonc';
const KEY_SESSION = 'return.session.v1';

export const DEFAULT_SETTINGS: EditorSettings = {
  theme: 'dark',
  highContrast: false,
  fontSize: 14,
  lineHeight: 22,
  fontLigatures: true,
  tabSize: 4,
  insertSpaces: true,
  wordWrap: false,
  minimap: true,
  stickyScroll: true,
  autoCloseBrackets: true,
  autoIndent: true,
  autoSaveMode: 'afterDelay',
  autoSaveMs: 1500,
  formatOnSave: false,
  formatOnPaste: false,
  formatOnType: true,
  trimTrailingWhitespace: false,
  renderWhitespace: 'selection',
  renderIndentGuides: true,
  rulers: [100],
  cursorStyle: 'line',
  smoothScrolling: true,
  bracketPairDepth: true,
  inlayHints: true,
  codeLens: true,
  errorLens: true,
  colorDecorators: true,
  linkedEditing: true,
  keymapMode: 'standard',
  showGitBlame: false,
  locale: 'en',
  audioCues: false,
  autoUpdateOptIn: false,
  crashReportingOptIn: false,
  telemetry: false,
  keybindings: {
    commandPalette: 'Ctrl+Shift+P',
    quickOpen: 'Ctrl+P',
    toggleExplorer: 'Ctrl+B',
    find: 'Ctrl+F',
    searchWorkspace: 'Ctrl+Shift+F',
    save: 'Ctrl+S',
    undo: 'Ctrl+Z',
    redo: 'Ctrl+Shift+Z',
    undoTree: 'Ctrl+U',
    toggleComment: 'Ctrl+/',
    localHistory: 'Ctrl+H',
    settings: 'Ctrl+,',
    selectNextOccurrence: 'Ctrl+D',
    autocomplete: 'Ctrl+Space',
    hoverInfo: 'Ctrl+K',
    gotoDefinition: 'F12',
    findReferences: 'Shift+F12',
    renameSymbol: 'F2',
    codeActions: 'Ctrl+.',
    formatDocument: 'Shift+Alt+F',
  },
};

function makeStarterFile(id: string, path: string, content: string): WorkspaceFile {
  const name = path.split('/').pop() ?? path;
  return {
    id,
    path,
    name,
    content,
    savedContent: content,
    language: detectLanguage(path, content),
    encoding: 'UTF-8',
    eol: 'LF',
    largeFileMode: false,
    readOnly: false,
    updatedAt: Date.now(),
    undoTree: createUndoTree(content, 'Loaded from local workspace'),
  };
}

export function createStarterWorkspace(): WorkspaceFile[] {
  return [
    makeStarterFile(
      'file-buffer-rs',
      'crates/return-core/src/buffer.rs',
      `use ropey::Rope;
use std::path::PathBuf;

/// Core rope-backed text buffer for \`return\`.
/// Streams O(log N) viewport slices to maintain < 16 ms edit latency
/// even on files larger than 1 GB.
pub struct DocumentBuffer {
    pub path: Option<PathBuf>,
    rope: Rope,
    pub large_file_mode: bool,
    pub dirty: bool,
}

impl DocumentBuffer {
    pub fn from_str(content: &str, path: Option<PathBuf>) -> Self {
        let rope = Rope::from_str(content);
        Self {
            path,
            rope,
            large_file_mode: content.len() > 50 * 1024 * 1024,
            dirty: false,
        }
    }

    pub fn viewport_slice(&self, start_line: usize, count: usize) -> Vec<String> {
        let total = self.rope.len_lines();
        let end = (start_line + count).min(total);
        (start_line..end)
            .map(|idx| self.rope.line(idx).to_string())
            .collect()
    }

    pub fn char_to_utf16(&self, char_idx: usize) -> usize {
        self.rope.char_to_utf16_cu(char_idx)
    }
}
`
    ),
    makeStarterFile(
      'file-undo-rs',
      'crates/return-core/src/undo.rs',
      `/// Non-linear branching undo/redo DAG.
/// Undoing and typing creates a sibling branch instead of erasing history.
#[derive(Debug, Clone)]
pub struct UndoNode {
    pub id: usize,
    pub parent: Option<usize>,
    pub children: Vec<usize>,
    pub label: String,
}

pub struct UndoTree {
    nodes: Vec<UndoNode>,
    current: usize,
}

impl UndoTree {
    pub fn new() -> Self {
        Self {
            nodes: vec![UndoNode {
                id: 0,
                parent: None,
                children: Vec::new(),
                label: "Root".to_string(),
            }],
            current: 0,
        }
    }

    pub fn record(&mut self, label: impl Into<String>) -> usize {
        let id = self.nodes.len();
        let parent = self.current;
        self.nodes.push(UndoNode {
            id,
            parent: Some(parent),
            children: Vec::new(),
            label: label.into(),
        });
        self.nodes[parent].children.push(id);
        self.current = id;
        id
    }
}
`
    ),
    makeStarterFile(
      'file-settings-jsonc',
      '.return/settings.jsonc',
      `// return — Per-project local settings override (JSONC)
// Zero cloud sync. All files, history, and config stay on your disk.
{
  "theme": "dark",
  "highContrast": false,
  "fontSize": 14,
  "lineHeight": 22,
  "tabSize": 4,
  "insertSpaces": true,
  "wordWrap": false,
  "minimap": true,
  "stickyScroll": true,
  "autoCloseBrackets": true,
  "autoIndent": true,
  "telemetry": false,
}
`
    ),
    makeStarterFile(
      'file-editorconfig',
      '.editorconfig',
      `# return automatically honors local .editorconfig rules
root = true

[*]
charset = utf-8
end_of_line = lf
indent_style = space
indent_size = 4
trim_trailing_whitespace = true
insert_final_newline = true

[*.{ts,tsx,json,jsonc}]
indent_size = 2
`
    ),
    makeStarterFile(
      'file-readme-md',
      'README.md',
      `# return

Minimalist, cross-platform monochrome code editor written in Rust.

## Keyboard Quick Reference

- Ctrl+B — Toggle File Explorer overlay
- Ctrl+P — Quick File Open (fuzzy)
- Ctrl+Shift+P — Command Palette
- Ctrl+F — Find & Replace (regex)
- Ctrl+Shift+F — Multi-File Workspace Search
- Ctrl+D — Select Next Occurrence (multi-cursor)
- Ctrl+U — Inspect Branching Undo/Redo Tree
- Ctrl+H — Local File History Snapshots
- Ctrl+/ — Toggle Line Comment
- Alt+Up / Alt+Down — Move Line Up / Down
- Ctrl+, — Local JSONC Settings
- Esc — Close overlay & return to distraction-free focus
`
    ),
  ];
}

export function generateLargeStressFile(lineCount = 100_000): WorkspaceFile {
  const chunks: string[] = [
    '// Synthetic 100,000-line Rust buffer — Large File Mode benchmark',
    '// Virtualized DOM renders strictly ~45 visible lines at 60+ FPS.',
    '',
  ];
  for (let i = 1; i <= lineCount - 3; i++) {
    if (i % 25 === 0) {
      chunks.push(`pub fn segment_${i}(offset: usize) -> usize { offset.saturating_add(${i}) }`);
    } else if (i % 7 === 0) {
      chunks.push(`// Local viewport streaming check — line ${i} (zero cloud I/O)`);
    } else {
      chunks.push(`let line_${i}: u64 = ${(i * 2654435761) >>> 0}; // ropey slice verify`);
    }
  }
  const content = chunks.join('\n');
  return {
    id: 'file-large-stress',
    path: 'benches/large_100k_lines.rs',
    name: 'large_100k_lines.rs',
    content,
    savedContent: content,
    language: 'rust',
    encoding: 'UTF-8',
    eol: 'LF',
    largeFileMode: true,
    readOnly: false,
    updatedAt: Date.now(),
    undoTree: createUndoTree(content, 'Generated 100k-line stress buffer'),
  };
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_FILES)) {
        db.createObjectStore(STORE_FILES, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_HISTORY)) {
        const store = db.createObjectStore(STORE_HISTORY, { keyPath: 'id' });
        store.createIndex('byPath', 'filePath', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function loadLocalFiles(): Promise<WorkspaceFile[]> {
  try {
    const db = await openDb();
    const files = await new Promise<WorkspaceFile[]>((resolve, reject) => {
      const tx = db.transaction(STORE_FILES, 'readonly');
      const req = tx.objectStore(STORE_FILES).getAll();
      req.onsuccess = () => resolve(req.result as WorkspaceFile[]);
      req.onerror = () => reject(req.error);
    });
    if (files.length > 0) {
      return files.sort((a, b) => a.path.localeCompare(b.path));
    }
    const starter = createStarterWorkspace();
    await saveAllLocalFiles(starter);
    return starter;
  } catch {
    return createStarterWorkspace();
  }
}

export async function saveLocalFileRecord(file: WorkspaceFile): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_FILES, 'readwrite');
      tx.objectStore(STORE_FILES).put(file);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Graceful local-only fallback if browser blocks IndexedDB in private iframe
  }
}

export async function saveAllLocalFiles(files: WorkspaceFile[]): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_FILES, 'readwrite');
      const store = tx.objectStore(STORE_FILES);
      for (const file of files) {
        store.put(file);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Fallback
  }
}

export async function deleteLocalFileRecord(fileId: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_FILES, 'readwrite');
      tx.objectStore(STORE_FILES).delete(fileId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Fallback
  }
}

export async function saveLocalSnapshot(
  filePath: string,
  content: string,
  label: string
): Promise<HistorySnapshot> {
  const snapshot: HistorySnapshot = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    filePath,
    content,
    timestamp: Date.now(),
    byteLength: new TextEncoder().encode(content).length,
    label,
  };
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_HISTORY, 'readwrite');
      tx.objectStore(STORE_HISTORY).put(snapshot);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Fallback
  }
  return snapshot;
}

export async function listLocalSnapshots(filePath: string): Promise<HistorySnapshot[]> {
  try {
    const db = await openDb();
    const list = await new Promise<HistorySnapshot[]>((resolve, reject) => {
      const tx = db.transaction(STORE_HISTORY, 'readonly');
      const idx = tx.objectStore(STORE_HISTORY).index('byPath');
      const req = idx.getAll(IDBKeyRange.only(filePath));
      req.onsuccess = () => resolve(req.result as HistorySnapshot[]);
      req.onerror = () => reject(req.error);
    });
    return list.sort((a, b) => b.timestamp - a.timestamp).slice(0, 50);
  } catch {
    return [];
  }
}

export function loadLocalSettings(): { settings: EditorSettings; rawJsonc: string } {
  try {
    const raw = localStorage.getItem(KEY_SETTINGS_JSONC);
    if (raw) {
      const parsed = parseJsonc<Partial<EditorSettings>>(raw);
      if (parsed.value) {
        return {
          settings: {
            ...DEFAULT_SETTINGS,
            ...parsed.value,
            telemetry: false,
            keybindings: {
              ...DEFAULT_SETTINGS.keybindings,
              ...(parsed.value.keybindings ?? {}),
            },
          },
          rawJsonc: raw,
        };
      }
    }
  } catch {
    // Ignore storage quota / private mode error
  }
  return {
    settings: DEFAULT_SETTINGS,
    rawJsonc: formatSettingsAsJsonc(DEFAULT_SETTINGS),
  };
}

export function persistLocalSettings(rawJsonc: string): {
  settings: EditorSettings | null;
  error: string | null;
} {
  const parsed = parseJsonc<Partial<EditorSettings>>(rawJsonc);
  if (parsed.error || !parsed.value) {
    return { settings: null, error: parsed.error ?? 'Invalid JSONC' };
  }
  const merged: EditorSettings = {
    ...DEFAULT_SETTINGS,
    ...parsed.value,
    telemetry: false,
    keybindings: {
      ...DEFAULT_SETTINGS.keybindings,
      ...(parsed.value.keybindings ?? {}),
    },
  };
  try {
    localStorage.setItem(KEY_SETTINGS_JSONC, rawJsonc);
  } catch {
    // Ignore
  }
  return { settings: merged, error: null };
}

export function loadLocalSession(): SessionState | null {
  try {
    const raw = localStorage.getItem(KEY_SESSION);
    if (!raw) return null;
    return JSON.parse(raw) as SessionState;
  } catch {
    return null;
  }
}

export function persistLocalSession(session: SessionState): void {
  try {
    localStorage.setItem(KEY_SESSION, JSON.stringify(session));
  } catch {
    // Ignore
  }
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}
