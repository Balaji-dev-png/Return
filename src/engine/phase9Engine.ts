import {
  Diagnostic,
  LocalCredentialItem,
  PerformanceProfileReport,
  ProcessMetricItem,
  RemoteTargetState,
  SshHostConfigItem,
  WorkspaceFile,
  WslDistroItem,
} from '../types/editor';
import { tokenizeLine } from './monochromeSyntax';

const REMOTE_STORAGE_KEY = 'return.local.remote.v9';
const VAULT_STORAGE_KEY = 'return.local.keyring.v9';

export const DEFAULT_SSH_HOSTS: SshHostConfigItem[] = [
  {
    alias: 'dev-build-box',
    hostName: '10.0.4.22',
    user: 'dev',
    port: 22,
    identityFile: '~/.ssh/id_ed25519',
    remotePath: '/home/dev/workspace',
  },
  {
    alias: 'rust-ci-runner',
    hostName: '192.168.1.88',
    user: 'builder',
    port: 2222,
    identityFile: '~/.ssh/id_ed25519_ci',
    remotePath: '/srv/return-build',
  },
];

export const DEFAULT_WSL_DISTROS: WslDistroItem[] = [
  {
    name: 'Ubuntu-24.04',
    wslVersion: 2,
    state: 'Running',
    isDefault: true,
    defaultPath: '/home/dev/projects/return',
  },
  {
    name: 'Debian',
    wslVersion: 2,
    state: 'Stopped',
    isDefault: false,
    defaultPath: '/home/dev/src',
  },
  {
    name: 'Arch',
    wslVersion: 2,
    state: 'Stopped',
    isDefault: false,
    defaultPath: '/home/dev/code',
  },
];

export interface PersistedRemoteData {
  activeTarget: RemoteTargetState;
  sshHosts: SshHostConfigItem[];
  wslDistros: WslDistroItem[];
}

export function loadRemoteData(): PersistedRemoteData {
  try {
    const raw = window.localStorage.getItem(REMOTE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedRemoteData>;
      return {
        activeTarget: parsed.activeTarget ?? {
          kind: 'local',
          label: 'Local',
          detail: '100% Local Disk Storage',
        },
        sshHosts: Array.isArray(parsed.sshHosts) && parsed.sshHosts.length > 0 ? parsed.sshHosts : DEFAULT_SSH_HOSTS,
        wslDistros: Array.isArray(parsed.wslDistros) && parsed.wslDistros.length > 0 ? parsed.wslDistros : DEFAULT_WSL_DISTROS,
      };
    }
  } catch {
    // Fallback to defaults
  }
  return {
    activeTarget: {
      kind: 'local',
      label: 'Local',
      detail: '100% Local Disk Storage',
    },
    sshHosts: DEFAULT_SSH_HOSTS,
    wslDistros: DEFAULT_WSL_DISTROS,
  };
}

export function persistRemoteData(data: PersistedRemoteData): void {
  try {
    window.localStorage.setItem(REMOTE_STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota errors
  }
}

export function parseSshConfigText(configText: string): SshHostConfigItem[] {
  const entries: SshHostConfigItem[] = [];
  let current: SshHostConfigItem | null = null;

  for (const rawLine of configText.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const match = line.match(/^([A-Za-z]+)\s+(.+)$/);
    if (!match) continue;
    const key = match[1].toLowerCase();
    const val = match[2].trim();

    if (key === 'host') {
      if (current) entries.push(current);
      if (val.includes('*') || val.includes('?')) {
        current = null;
        continue;
      }
      const alias = val.split(/\s+/)[0];
      current = {
        alias,
        hostName: alias,
        user: 'dev',
        port: 22,
        remotePath: `/home/dev/${alias}`,
      };
    } else if (current) {
      if (key === 'hostname') current.hostName = val;
      else if (key === 'user') current.user = val;
      else if (key === 'port') {
        const parsedPort = Number.parseInt(val, 10);
        if (!Number.isNaN(parsedPort) && parsedPort > 0 && parsedPort <= 65535) {
          current.port = parsedPort;
        }
      } else if (key === 'identityfile') {
        current.identityFile = val;
      }
    }
  }
  if (current) entries.push(current);
  return entries;
}

export function translateWinWslPath(inputPath: string): { direction: 'win->wsl' | 'wsl->win'; output: string } {
  const trimmed = inputPath.trim();
  const winMatch = trimmed.match(/^([A-Za-z]):[\\/](.*)$/);
  if (winMatch) {
    const drive = winMatch[1].toLowerCase();
    const rest = winMatch[2].replace(/\\/g, '/');
    return {
      direction: 'win->wsl',
      output: `/mnt/${drive}/${rest}`,
    };
  }
  const wslMatch = trimmed.match(/^\/mnt\/([a-z])\/(.*)$/);
  if (wslMatch) {
    const drive = wslMatch[1].toUpperCase();
    const rest = wslMatch[2].replace(/\//g, '\\');
    return {
      direction: 'wsl->win',
      output: `${drive}:\\${rest}`,
    };
  }
  if (trimmed.startsWith('/')) {
    return {
      direction: 'wsl->win',
      output: `\\\\wsl$\\Ubuntu-24.04${trimmed.replace(/\//g, '\\')}`,
    };
  }
  return {
    direction: 'win->wsl',
    output: trimmed.replace(/\\/g, '/'),
  };
}

// ---------------------------------------------------------------------------
// Local Keyring Credential Vault (never leaves device)
// ---------------------------------------------------------------------------

export function encodeLocalSecret(plain: string): string {
  try {
    const bytes = new TextEncoder().encode(plain);
    let bin = '';
    bytes.forEach((b) => {
      bin += String.fromCharCode(b);
    });
    return btoa(bin);
  } catch {
    return plain;
  }
}

export function decodeLocalSecret(encoded: string): string {
  try {
    const bin = atob(encoded);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch {
    return '';
  }
}

export function loadVaultEntries(): LocalCredentialItem[] {
  try {
    const raw = window.localStorage.getItem(VAULT_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as LocalCredentialItem[];
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // Ignore parse errors
  }
  return [
    {
      id: 'cred-ssh-passphrase',
      service: 'return.ssh.agent',
      account: 'dev@10.0.4.22',
      secretEncoded: encodeLocalSecret('local-ed25519-key-token'),
      backend: 'os-keyring',
      updatedAt: Date.now() - 86_400_000,
    },
  ];
}

export function persistVaultEntries(entries: LocalCredentialItem[]): void {
  try {
    window.localStorage.setItem(VAULT_STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // Ignore storage quota errors
  }
}

// ---------------------------------------------------------------------------
// Accessibility Audio Cues (Web Audio API — zero external assets)
// ---------------------------------------------------------------------------

export type AudioCueKind = 'error' | 'warning' | 'breakpoint' | 'taskDone' | 'save';

let sharedAudioCtx: AudioContext | null = null;

export function playAudioCue(kind: AudioCueKind): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    if (!sharedAudioCtx) {
      sharedAudioCtx = new AudioCtx();
    }
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume();
    }
    const now = sharedAudioCtx.currentTime;
    const osc = sharedAudioCtx.createOscillator();
    const gain = sharedAudioCtx.createGain();
    osc.connect(gain);
    gain.connect(sharedAudioCtx.destination);

    const patterns: Record<AudioCueKind, { freq1: number; freq2: number; duration: number; type: OscillatorType }> = {
      error: { freq1: 240, freq2: 185, duration: 0.14, type: 'triangle' },
      warning: { freq1: 420, freq2: 380, duration: 0.1, type: 'sine' },
      breakpoint: { freq1: 520, freq2: 660, duration: 0.11, type: 'sine' },
      taskDone: { freq1: 523.25, freq2: 659.25, duration: 0.14, type: 'sine' },
      save: { freq1: 600, freq2: 600, duration: 0.06, type: 'sine' },
    };

    const spec = patterns[kind];
    osc.type = spec.type;
    osc.frequency.setValueAtTime(spec.freq1, now);
    osc.frequency.exponentialRampToValueAtTime(spec.freq2, now + spec.duration);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.045, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + spec.duration);

    osc.start(now);
    osc.stop(now + spec.duration + 0.02);
  } catch {
    // Fail silently if browser blocks audio context
  }
}

// ---------------------------------------------------------------------------
// Built-in JSON & YAML Schema Validator (mirrors return-syntax::schema)
// ---------------------------------------------------------------------------

export function validateDocumentSchema(fileName: string, language: string, content: string): Diagnostic[] {
  const lowerName = fileName.toLowerCase();
  const isJson = language === 'json' || lowerName.endsWith('.json') || lowerName.endsWith('.jsonc');
  const isYaml = language === 'yaml' || lowerName.endsWith('.yaml') || lowerName.endsWith('.yml');

  if (isJson) {
    return validateJsonDocument(lowerName, content);
  }
  if (isYaml) {
    return validateYamlDocument(content);
  }
  return [];
}

function stripJsoncComments(input: string): string {
  // Replace // and /* */ outside strings with spaces to preserve line numbers
  let out = '';
  let inStr = false;
  let escaped = false;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    const next = input[i + 1];
    if (inStr) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inStr = false;
      }
      continue;
    }
    if (ch === '"') {
      inStr = true;
      out += ch;
      continue;
    }
    if (ch === '/' && next === '/') {
      while (i < input.length && input[i] !== '\n') {
        out += ' ';
        i++;
      }
      if (i < input.length) out += '\n';
      continue;
    }
    if (ch === '/' && next === '*') {
      out += '  ';
      i += 2;
      while (i < input.length && !(input[i] === '*' && input[i + 1] === '/')) {
        out += input[i] === '\n' ? '\n' : ' ';
        i++;
      }
      out += '  ';
      i++;
      continue;
    }
    out += ch;
  }
  return out;
}

function validateJsonDocument(lowerName: string, content: string): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const clean = lowerName.endsWith('.jsonc') ? stripJsoncComments(content) : content;
  const lines = clean.split('\n');

  // Trailing comma check
  for (let idx = 0; idx < lines.length; idx++) {
    const trimmed = lines[idx].trim();
    if (/,\s*$/.test(trimmed)) {
      const nextNonEmpty = lines.slice(idx + 1).find((l) => l.trim().length > 0)?.trim() ?? '';
      if (nextNonEmpty.startsWith('}') || nextNonEmpty.startsWith(']')) {
        diagnostics.push({
          line: idx + 1,
          col: Math.max(1, lines[idx].lastIndexOf(',') + 1),
          severity: lowerName.endsWith('.jsonc') ? 'warning' : 'error',
          message: 'Schema: trailing comma before closing bracket/brace.',
          source: 'json-schema',
        });
      }
    }
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(clean);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Invalid JSON syntax';
    const posMatch = msg.match(/position\s+(\d+)/i);
    let line = 1;
    let col = 1;
    if (posMatch) {
      const offset = Number.parseInt(posMatch[1], 10);
      const before = clean.slice(0, offset);
      const splitBefore = before.split('\n');
      line = splitBefore.length;
      col = splitBefore[splitBefore.length - 1].length + 1;
    }
    diagnostics.push({
      line,
      col,
      severity: 'error',
      message: `JSON Parse Error: ${msg}`,
      source: 'json-schema',
    });
    return diagnostics;
  }

  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const obj = parsed as Record<string, unknown>;
    if (lowerName === 'package.json') {
      if (typeof obj.name !== 'string' || !obj.name.trim()) {
        diagnostics.push({
          line: 1,
          col: 1,
          severity: 'warning',
          message: 'Schema(package.json): missing required string property "name".',
          source: 'json-schema',
        });
      }
      if (typeof obj.version !== 'string') {
        diagnostics.push({
          line: 1,
          col: 1,
          severity: 'warning',
          message: 'Schema(package.json): missing recommended semver property "version".',
          source: 'json-schema',
        });
      }
    } else if (lowerName === 'launch.json') {
      if (!Array.isArray(obj.configurations)) {
        diagnostics.push({
          line: 1,
          col: 1,
          severity: 'error',
          message: 'Schema(launch.json): "configurations" must be an array.',
          source: 'json-schema',
        });
      } else {
        obj.configurations.forEach((cfg, idx) => {
          const item = cfg as Record<string, unknown>;
          if (!item?.type || !item?.request || !item?.name) {
            diagnostics.push({
              line: 1,
              col: 1,
              severity: 'error',
              message: `Schema(launch.json): configurations[${idx}] requires "name", "type", and "request".`,
              source: 'json-schema',
            });
          }
        });
      }
    } else if (lowerName === 'tasks.json') {
      if (!Array.isArray(obj.tasks)) {
        diagnostics.push({
          line: 1,
          col: 1,
          severity: 'error',
          message: 'Schema(tasks.json): "tasks" must be an array.',
          source: 'json-schema',
        });
      }
    } else if (lowerName === 'tsconfig.json') {
      if (obj.compilerOptions && typeof obj.compilerOptions !== 'object') {
        diagnostics.push({
          line: 1,
          col: 1,
          severity: 'error',
          message: 'Schema(tsconfig.json): "compilerOptions" must be an object.',
          source: 'json-schema',
        });
      }
    }
  }

  return diagnostics;
}

function validateYamlDocument(content: string): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const lines = content.split('\n');
  const seenRootKeys = new Map<string, number>();

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const lineNum = i + 1;
    if (/^\t/.test(raw)) {
      diagnostics.push({
        line: lineNum,
        col: 1,
        severity: 'error',
        message: 'YAML Schema: tabs are forbidden for indentation; use spaces.',
        source: 'yaml-schema',
      });
    }

    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed === '---' || trimmed === '...') continue;

    // Duplicate top-level key check
    const rootMatch = raw.match(/^([A-Za-z0-9_.-]+)\s*:(.*)$/);
    if (rootMatch) {
      const key = rootMatch[1];
      if (seenRootKeys.has(key)) {
        diagnostics.push({
          line: lineNum,
          col: 1,
          severity: 'warning',
          message: `YAML Schema: duplicate top-level key "${key}" (first defined on line ${seenRootKeys.get(key)}).`,
          source: 'yaml-schema',
        });
      } else {
        seenRootKeys.set(key, lineNum);
      }
    }

    // Missing space after colon in mapping
    const badColon = trimmed.match(/^([A-Za-z0-9_.-]+):([^\s/].*)$/);
    if (badColon && !trimmed.startsWith('http://') && !trimmed.startsWith('https://')) {
      diagnostics.push({
        line: lineNum,
        col: raw.indexOf(':') + 1,
        severity: 'error',
        message: `YAML Schema: expected whitespace after ":" in mapping "${badColon[1]}".`,
        source: 'yaml-schema',
      });
    }
  }

  return diagnostics;
}

// ---------------------------------------------------------------------------
// Safe React-AST Markdown Parser (Zero dangerouslySetInnerHTML)
// ---------------------------------------------------------------------------

export type MarkdownInlineToken =
  | { type: 'text'; value: string }
  | { type: 'bold'; value: string }
  | { type: 'italic'; value: string }
  | { type: 'code'; value: string }
  | { type: 'link'; label: string; href: string };

export type MarkdownBlock =
  | { type: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; text: string; line: number }
  | { type: 'paragraph'; text: string; line: number }
  | { type: 'code'; language: string; code: string; line: number }
  | { type: 'blockquote'; lines: string[]; line: number }
  | { type: 'list'; ordered: boolean; items: Array<{ text: string; checked?: boolean }>; line: number }
  | { type: 'table'; headers: string[]; rows: string[][]; line: number }
  | { type: 'hr'; line: number };

export function parseMarkdownInline(text: string): MarkdownInlineToken[] {
  const tokens: MarkdownInlineToken[] = [];
  const pattern = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ type: 'text', value: text.slice(lastIndex, match.index) });
    }
    const raw = match[0];
    if (raw.startsWith('**') && raw.endsWith('**')) {
      tokens.push({ type: 'bold', value: raw.slice(2, -2) });
    } else if (raw.startsWith('*') && raw.endsWith('*')) {
      tokens.push({ type: 'italic', value: raw.slice(1, -1) });
    } else if (raw.startsWith('`') && raw.endsWith('`')) {
      tokens.push({ type: 'code', value: raw.slice(1, -1) });
    } else if (raw.startsWith('[')) {
      const m = raw.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      if (m) {
        const href = m[2].trim();
        // Safe URL check — reject javascript:/data: protocols
        const safeHref = /^(https?:\/\/|#|\/|\.)/i.test(href) ? href : '#';
        tokens.push({ type: 'link', label: m[1], href: safeHref });
      } else {
        tokens.push({ type: 'text', value: raw });
      }
    }
    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    tokens.push({ type: 'text', value: text.slice(lastIndex) });
  }
  return tokens;
}

export function parseMarkdownBlocks(content: string): MarkdownBlock[] {
  const lines = content.split(/\r?\n/);
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Fenced code block
    const fenceMatch = trimmed.match(/^```([\w+-]*)$/);
    if (fenceMatch) {
      const startLine = i + 1;
      const lang = fenceMatch[1] || 'text';
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      i++; // skip closing fence
      blocks.push({ type: 'code', language: lang, code: codeLines.join('\n'), line: startLine });
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ type: 'hr', line: i + 1 });
      i++;
      continue;
    }

    // Heading
    const headingMatch = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      const level = Math.min(6, headingMatch[1].length) as 1 | 2 | 3 | 4 | 5 | 6;
      blocks.push({ type: 'heading', level, text: headingMatch[2], line: i + 1 });
      i++;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const startLine = i + 1;
      const qLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        qLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      blocks.push({ type: 'blockquote', lines: qLines, line: startLine });
      continue;
    }

    // GFM Table
    if (
      trimmed.includes('|') &&
      i + 1 < lines.length &&
      /^\|?(\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?$/.test(lines[i + 1].trim())
    ) {
      const startLine = i + 1;
      const splitRow = (row: string) =>
        row
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => c.trim());
      const headers = splitRow(trimmed);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes('|')) {
        rows.push(splitRow(lines[i]));
        i++;
      }
      blocks.push({ type: 'table', headers, rows, line: startLine });
      continue;
    }

    // Unordered / Checklist / Ordered list
    if (/^([-*+]|\d+\.)\s+/.test(trimmed)) {
      const startLine = i + 1;
      const ordered = /^\d+\.\s+/.test(trimmed);
      const items: Array<{ text: string; checked?: boolean }> = [];
      while (i < lines.length && /^([-*+]|\d+\.)\s+/.test(lines[i].trim())) {
        const itemText = lines[i].trim().replace(/^([-*+]|\d+\.)\s+/, '');
        const checkMatch = itemText.match(/^\[([ xX])\]\s+(.*)$/);
        if (checkMatch) {
          items.push({ text: checkMatch[2], checked: checkMatch[1].toLowerCase() === 'x' });
        } else {
          items.push({ text: itemText });
        }
        i++;
      }
      blocks.push({ type: 'list', ordered, items, line: startLine });
      continue;
    }

    // Paragraph
    const startLine = i + 1;
    const pLines: string[] = [trimmed];
    i++;
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(#{1,6}\s|```|>|[-*+]\s|\d+\.\s|-{3,}|\*{3,})/.test(lines[i].trim())
    ) {
      pLines.push(lines[i].trim());
      i++;
    }
    blocks.push({ type: 'paragraph', text: pLines.join(' '), line: startLine });
  }

  return blocks;
}

// ---------------------------------------------------------------------------
// Developer Tools: Process Explorer & Performance Profiler
// ---------------------------------------------------------------------------

export function buildProcessExplorerSnapshot(opts: {
  dapRunning: boolean;
  bridgeRunning: boolean;
  remoteTarget: RemoteTargetState;
  activeFilesCount: number;
  terminalTabsCount: number;
}): ProcessMetricItem[] {
  const list: ProcessMetricItem[] = [
    {
      pid: 1001,
      name: 'return-ui (Tauri WebView / Main)',
      crateName: 'return-ui',
      cpuPercent: 1.4,
      memoryMb: 64 + opts.activeFilesCount * 2,
      status: 'Running',
    },
    {
      pid: 1012,
      name: 'return-core (Rope / Search / UndoTree)',
      crateName: 'return-core',
      cpuPercent: 0.3,
      memoryMb: 18,
      status: 'Running',
    },
    {
      pid: 1024,
      name: 'return-syntax (Tree-sitter + Schema)',
      crateName: 'return-syntax',
      cpuPercent: 0.4,
      memoryMb: 24,
      status: 'Running',
    },
    {
      pid: 1038,
      name: 'return-lsp (Language Server Router)',
      crateName: 'return-lsp',
      cpuPercent: 0.6,
      memoryMb: 42,
      status: 'Running',
    },
    {
      pid: 1049,
      name: 'return-plugins (Extism WASM Sandbox)',
      crateName: 'return-plugins',
      cpuPercent: 0.1,
      memoryMb: 14,
      status: 'Sandboxed',
    },
    {
      pid: 1061,
      name: `return-terminal (portable-pty × ${opts.terminalTabsCount})`,
      crateName: 'return-terminal',
      cpuPercent: 0.2,
      memoryMb: 12 + opts.terminalTabsCount * 6,
      status: 'Running',
    },
  ];

  if (opts.dapRunning) {
    list.push({
      pid: 2104,
      name: 'return-dap (Active Debug Session)',
      crateName: 'return-dap',
      cpuPercent: 1.1,
      memoryMb: 38,
      status: 'Running',
    });
  }

  if (opts.bridgeRunning) {
    list.push({
      pid: 3310,
      name: 'return-ext-bridge (Isolated Node.js Host)',
      crateName: 'return-ext-bridge',
      cpuPercent: 0.8,
      memoryMb: 72,
      status: 'Sandboxed',
    });
  }

  if (opts.remoteTarget.kind !== 'local') {
    list.push({
      pid: 4402,
      name:
        opts.remoteTarget.kind === 'ssh'
          ? `return-remote (SSH Tunnel: ${opts.remoteTarget.sshAlias})`
          : `return-remote (WSL Bridge: ${opts.remoteTarget.wslDistro})`,
      crateName: 'return-remote',
      cpuPercent: 0.5,
      memoryMb: 19,
      status: 'Connected',
    });
  }

  return list;
}

export function runPerformanceProfile(files: WorkspaceFile[]): PerformanceProfileReport {
  let totalLines = 0;
  let totalBytes = 0;
  const start = performance.now();

  for (const file of files) {
    if (file.isBinary) continue;
    totalBytes += new Blob([file.content]).size;
    const lines = file.content.split('\n');
    totalLines += lines.length;
    for (let i = 0; i < Math.min(lines.length, 400); i++) {
      tokenizeLine(lines[i], file.language);
    }
  }

  const durationMs = Math.max(0.1, performance.now() - start);
  const linesPerSecond = Math.round((totalLines / durationMs) * 1000);
  const perfMem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
  const estimatedHeapMb = perfMem ? Math.round((perfMem.usedJSHeapSize / (1024 * 1024)) * 10) / 10 : null;

  return {
    measuredAt: Date.now(),
    totalFiles: files.length,
    totalLines,
    totalBytes,
    tokenizeDurationMs: Math.round(durationMs * 100) / 100,
    linesPerSecond,
    domNodes: typeof document !== 'undefined' ? document.querySelectorAll('*').length : 0,
    estimatedHeapMb,
  };
}
