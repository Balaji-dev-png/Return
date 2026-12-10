import type {
  DiffHunkLine,
  LocalGitCommit,
  LocalTaskItem,
  MonochromeThemeTokens,
  WasmPluginItem,
  WorkspaceFile,
} from '../types/editor';

const KEY_GIT_COMMITS = 'return.git.commits.v1';
const KEY_PLUGINS = 'return.plugins.v1';
const KEY_THEME_TOKENS = 'return.theme.tokens.v1';

export const DEFAULT_THEME_TOKENS: MonochromeThemeTokens = {
  darkCanvas: '#000000',
  darkSurface: '#0a0a0a',
  darkHairline: '#222222',
  darkInk: '#ffffff',
  lightCanvas: '#ffffff',
  lightSurface: '#fafafa',
  lightHairline: '#e2e2e2',
  lightInk: '#000000',
  italicComments: true,
  underlineTypes: true,
  boldKeywords: true,
};

export const DEFAULT_LOCAL_TASKS: LocalTaskItem[] = [
  {
    id: 'cargo-test',
    label: 'cargo test --workspace',
    command: 'cargo test --workspace',
    description: 'Run Rust unit & integration tests across all 6 crates',
  },
  {
    id: 'cargo-clippy',
    label: 'cargo clippy --all-targets',
    command: 'cargo clippy --all-targets -- -D warnings',
    description: 'Strict Rust lint verification across workspace',
  },
  {
    id: 'cargo-bench',
    label: 'cargo bench -p return-core',
    command: 'cargo bench -p return-core',
    description: 'Verify < 16 ms edit & large-file slice budgets',
  },
  {
    id: 'tauri-build',
    label: 'cargo tauri build',
    command: 'cargo tauri build',
    description: 'Build native Linux (.deb/.AppImage) or Windows (.msi/.exe) bundle',
  },
];

export const DEFAULT_WASM_PLUGINS: WasmPluginItem[] = [
  {
    id: 'return.sort-lines',
    name: 'Sort Lines Lexicographically',
    version: '0.1.0',
    description: 'Sorts lines in the active buffer inside an offline Extism WASM sandbox.',
    wasmEntry: 'sort_lines.wasm',
    enabled: true,
    actionId: 'sort_lines',
    capabilities: {
      readWorkspace: false,
      writeBuffers: true,
      registerCommands: true,
      allowNetwork: false,
    },
  },
  {
    id: 'return.trim-whitespace',
    name: 'Trim Trailing Whitespace',
    version: '0.1.0',
    description: 'Strips trailing spaces/tabs across every line of the active buffer.',
    wasmEntry: 'trim_ws.wasm',
    enabled: true,
    actionId: 'strip_trailing',
    capabilities: {
      readWorkspace: false,
      writeBuffers: true,
      registerCommands: true,
      allowNetwork: false,
    },
  },
  {
    id: 'return.spdx-header',
    name: 'Insert Dual MIT/Apache-2.0 Header',
    version: '0.1.0',
    description: 'Prepends a clean SPDX dual-license comment header if not already present.',
    wasmEntry: 'spdx_header.wasm',
    enabled: true,
    actionId: 'insert_license',
    capabilities: {
      readWorkspace: false,
      writeBuffers: true,
      registerCommands: true,
      allowNetwork: false,
    },
  },
  {
    id: 'return.word-stats',
    name: 'Document Byte & Word Inspector',
    version: '0.1.0',
    description: 'Read-only sandboxed plugin reporting lines, words, UTF-8 bytes, and chars.',
    wasmEntry: 'word_stats.wasm',
    enabled: true,
    actionId: 'word_count',
    capabilities: {
      readWorkspace: true,
      writeBuffers: false,
      registerCommands: true,
      allowNetwork: false,
    },
  },
];

// --- 100% Local Monochrome Theme Tokens ---

export function loadThemeTokens(): MonochromeThemeTokens {
  try {
    const raw = localStorage.getItem(KEY_THEME_TOKENS);
    if (raw) return { ...DEFAULT_THEME_TOKENS, ...(JSON.parse(raw) as Partial<MonochromeThemeTokens>) };
  } catch {
    // Fallback
  }
  return DEFAULT_THEME_TOKENS;
}

export function persistThemeTokens(tokens: MonochromeThemeTokens): void {
  try {
    localStorage.setItem(KEY_THEME_TOKENS, JSON.stringify(tokens));
  } catch {
    // Ignore
  }
}

export function applyMonochromeThemeTokens(tokens: MonochromeThemeTokens, isDark: boolean): void {
  const root = document.documentElement;
  if (isDark) {
    root.style.setProperty('--bg-canvas', tokens.darkCanvas);
    root.style.setProperty('--bg-surface', tokens.darkSurface);
    root.style.setProperty('--border-hairline', tokens.darkHairline);
    root.style.setProperty('--ink-primary', tokens.darkInk);
  } else {
    root.style.setProperty('--bg-canvas', tokens.lightCanvas);
    root.style.setProperty('--bg-surface', tokens.lightSurface);
    root.style.setProperty('--border-hairline', tokens.lightHairline);
    root.style.setProperty('--ink-primary', tokens.lightInk);
  }
  root.dataset.italicComments = tokens.italicComments ? 'on' : 'off';
  root.dataset.underlineTypes = tokens.underlineTypes ? 'on' : 'off';
  root.dataset.boldKeywords = tokens.boldKeywords ? 'on' : 'off';
}

// --- 100% Local Git Commits & LCS Monochrome Diff ---

export function loadLocalGitCommits(files: WorkspaceFile[]): LocalGitCommit[] {
  try {
    const raw = localStorage.getItem(KEY_GIT_COMMITS);
    if (raw) {
      const parsed = JSON.parse(raw) as LocalGitCommit[];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // Fallback
  }
  const snapshotMap: Record<string, string> = {};
  for (const f of files) {
    if (!f.largeFileMode) snapshotMap[f.path] = f.savedContent;
  }
  const initial: LocalGitCommit = {
    sha: 'a4c91f0',
    message: 'Initial local workspace baseline',
    author: 'local-user',
    timestamp: Date.now() - 3600_000,
    files: snapshotMap,
  };
  persistLocalGitCommits([initial]);
  return [initial];
}

export function persistLocalGitCommits(commits: LocalGitCommit[]): void {
  try {
    localStorage.setItem(KEY_GIT_COMMITS, JSON.stringify(commits.slice(0, 40)));
  } catch {
    // Ignore quota
  }
}

export function createLocalCommit(
  commits: LocalGitCommit[],
  files: WorkspaceFile[],
  stagedPaths: string[],
  message: string
): LocalGitCommit[] {
  const prevFiles = { ...(commits[0]?.files ?? {}) };
  for (const path of stagedPaths) {
    const found = files.find((f) => f.path === path);
    if (found && !found.largeFileMode) {
      prevFiles[path] = found.content;
    }
  }
  const sha = Math.random().toString(16).slice(2, 9);
  const nextCommit: LocalGitCommit = {
    sha,
    message: message.trim() || 'Local commit',
    author: 'local-user',
    timestamp: Date.now(),
    files: prevFiles,
  };
  const next = [nextCommit, ...commits].slice(0, 40);
  persistLocalGitCommits(next);
  return next;
}

export function computeLineDiff(oldText: string, newText: string): DiffHunkLine[] {
  const a = oldText.split('\n');
  const b = newText.split('\n');

  // Guard very large inputs with fast linear comparison
  if (a.length * b.length > 400_000) {
    const max = Math.max(a.length, b.length);
    const simple: DiffHunkLine[] = [];
    for (let i = 0; i < Math.min(max, 600); i++) {
      if (a[i] === b[i]) {
        simple.push({ kind: 'equal', oldLine: i + 1, newLine: i + 1, text: a[i] ?? '' });
      } else {
        if (i < a.length) simple.push({ kind: 'removed', oldLine: i + 1, newLine: null, text: a[i] });
        if (i < b.length) simple.push({ kind: 'added', oldLine: null, newLine: i + 1, text: b[i] });
      }
    }
    return simple;
  }

  // Exact LCS dynamic programming table for clean minimal diffs
  const m = a.length;
  const n = b.length;
  const dp: Uint16Array[] = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));

  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (a[i] === b[j]) dp[i][j] = dp[i + 1][j + 1] + 1;
      else dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
    }
  }

  const out: DiffHunkLine[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      out.push({ kind: 'equal', oldLine: i + 1, newLine: j + 1, text: a[i] });
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      out.push({ kind: 'removed', oldLine: i + 1, newLine: null, text: a[i] });
      i += 1;
    } else {
      out.push({ kind: 'added', oldLine: null, newLine: j + 1, text: b[j] });
      j += 1;
    }
  }
  while (i < m) {
    out.push({ kind: 'removed', oldLine: i + 1, newLine: null, text: a[i] });
    i += 1;
  }
  while (j < n) {
    out.push({ kind: 'added', oldLine: null, newLine: j + 1, text: b[j] });
    j += 1;
  }
  return out;
}

export function getBlameForLine(
  commits: LocalGitCommit[],
  filePath: string,
  lineText: string
): { sha: string; author: string; summary: string; relativeTime: string } {
  const trimmed = lineText.trim();
  for (let idx = commits.length - 1; idx >= 0; idx--) {
    const commit = commits[idx];
    const snapshot = commit.files[filePath];
    if (snapshot !== undefined && snapshot.split('\n').some((l) => l.trim() === trimmed)) {
      const mins = Math.max(1, Math.round((Date.now() - commit.timestamp) / 60_000));
      return {
        sha: commit.sha,
        author: commit.author,
        summary: commit.message,
        relativeTime: mins < 60 ? `${mins}m ago` : `${Math.round(mins / 60)}h ago`,
      };
    }
  }
  return {
    sha: 'uncommitted',
    author: 'You',
    summary: 'Uncommitted local change',
    relativeTime: 'now',
  };
}

// --- 100% Local WASM Plugin Sandbox Registry ---

export function loadLocalPlugins(): WasmPluginItem[] {
  try {
    const raw = localStorage.getItem(KEY_PLUGINS);
    if (raw) {
      const parsed = JSON.parse(raw) as WasmPluginItem[];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // Fallback
  }
  return DEFAULT_WASM_PLUGINS;
}

export function persistLocalPlugins(plugins: WasmPluginItem[]): void {
  try {
    localStorage.setItem(KEY_PLUGINS, JSON.stringify(plugins));
  } catch {
    // Ignore
  }
}

export function executeSandboxedPlugin(
  plugin: WasmPluginItem,
  file: WorkspaceFile
): { nextContent?: string; message: string } {
  if (!plugin.enabled) {
    return { message: `Plugin "${plugin.name}" is disabled.` };
  }

  switch (plugin.actionId) {
    case 'sort_lines': {
      if (!plugin.capabilities.writeBuffers) {
        return { message: `Capability denied: "${plugin.name}" lacks writeBuffers permission.` };
      }
      const sorted = file.content.split('\n').sort((a, b) => a.localeCompare(b)).join('\n');
      return { nextContent: sorted, message: `Executed ${plugin.id} (sorted lines locally)` };
    }
    case 'strip_trailing': {
      if (!plugin.capabilities.writeBuffers) {
        return { message: `Capability denied: "${plugin.name}" lacks writeBuffers permission.` };
      }
      const cleaned = file.content
        .split('\n')
        .map((l) => l.replace(/[ \t]+$/, ''))
        .join('\n');
      return { nextContent: cleaned, message: `Executed ${plugin.id} (trimmed trailing whitespace)` };
    }
    case 'insert_license': {
      if (!plugin.capabilities.writeBuffers) {
        return { message: `Capability denied: "${plugin.name}" lacks writeBuffers permission.` };
      }
      if (file.content.includes('SPDX-License-Identifier')) {
        return { message: 'SPDX license header already present.' };
      }
      const prefix = file.language === 'python' || file.language === 'toml' ? '#' : '//';
      const header = `${prefix} SPDX-License-Identifier: MIT OR Apache-2.0\n\n`;
      return { nextContent: header + file.content, message: `Inserted dual MIT/Apache-2.0 header` };
    }
    case 'word_count': {
      const lines = file.content.split('\n').length;
      const words = file.content.trim() ? file.content.trim().split(/\s+/).length : 0;
      const bytes = new TextEncoder().encode(file.content).length;
      return {
        message: `${file.name}: ${lines.toLocaleString()} lines · ${words.toLocaleString()} words · ${bytes.toLocaleString()} bytes`,
      };
    }
    default:
      return { message: `Executed sandboxed WASM hook ${plugin.wasmEntry} (network denied)` };
  }
}

// --- Local Terminal Command Evaluator (Browser Preview Parity for portable-pty) ---

export interface ShellExecutionResult {
  output: string[];
  clear?: boolean;
  createFilePath?: string;
  deleteFileId?: string;
  commitMessage?: string;
}

export function completeShellInput(
  rawInput: string,
  files: WorkspaceFile[]
): string {
  const parts = rawInput.split(/\s+/);
  const commands = [
    'help',
    'ls',
    'pwd',
    'cat',
    'wc',
    'grep',
    'touch',
    'rm',
    'git',
    'cargo',
    'echo',
    'clear',
  ];
  if (parts.length <= 1) {
    const prefix = parts[0] ?? '';
    const match = commands.find((c) => c.startsWith(prefix));
    return match ? `${match} ` : rawInput;
  }
  const last = parts[parts.length - 1] ?? '';
  const fileMatch = files.find((f) => f.path.startsWith(last) || f.name.startsWith(last));
  if (fileMatch) {
    parts[parts.length - 1] = fileMatch.path;
    return parts.join(' ');
  }
  return rawInput;
}

export function evaluateLocalShellCommand(
  rawCommand: string,
  files: WorkspaceFile[],
  commits: LocalGitCommit[]
): ShellExecutionResult {
  const trimmed = rawCommand.trim();
  if (!trimmed) return { output: [] };
  const [cmd, ...args] = trimmed.split(/\s+/);

  switch (cmd) {
    case 'clear':
      return { output: [], clear: true };
    case 'help':
      return {
        output: [
          'return local terminal (preview shell · native desktop uses portable-pty ConPTY/Unix PTY)',
          'Commands: ls, pwd, cat <path>, wc <path>, grep <pattern>, touch <path>, rm <path>,',
          '          git status, git diff [path], git blame <path>, git commit -m "<msg>", git log, cargo test, clear',
        ],
      };
    case 'pwd':
      return { output: ['/workspace/return'] };
    case 'ls': {
      const filter = args[0] ?? '';
      return {
        output: files
          .map((f) => f.path)
          .filter((p) => !filter || p.startsWith(filter)),
      };
    }
    case 'echo':
      return { output: [args.join(' ')] };
    case 'touch': {
      const target = args[0]?.trim();
      if (!target) return { output: ['usage: touch <relative/path>'] };
      if (files.some((f) => f.path === target)) {
        return { output: [`Updated timestamp for ${target}`] };
      }
      return {
        output: [`Created local file: ${target}`],
        createFilePath: target,
      };
    }
    case 'rm': {
      const target = args[0]?.trim();
      if (!target) return { output: ['usage: rm <relative/path>'] };
      const found = files.find((f) => f.path === target || f.name === target);
      if (!found) return { output: [`rm: ${target}: No such local file`] };
      if (files.length <= 1) return { output: ['rm: cannot remove the last remaining file'] };
      return {
        output: [`Removed local file: ${found.path}`],
        deleteFileId: found.id,
      };
    }
    case 'cat': {
      const target = args[0];
      const f = files.find((item) => item.path === target || item.name === target);
      if (!f) return { output: [`cat: ${target ?? ''}: No such local file`] };
      return { output: f.content.split('\n').slice(0, 60) };
    }
    case 'wc': {
      const target = args[0];
      const f = files.find((item) => item.path === target || item.name === target);
      if (!f) return { output: [`wc: ${target ?? ''}: No such local file`] };
      const lines = f.content.split('\n').length;
      const words = f.content.trim() ? f.content.trim().split(/\s+/).length : 0;
      const bytes = new TextEncoder().encode(f.content).length;
      return { output: [`  ${lines}  ${words}  ${bytes} ${f.path}`] };
    }
    case 'grep': {
      const pat = args.join(' ').replace(/^["']|["']$/g, '');
      if (!pat) return { output: ['usage: grep <pattern>'] };
      const out: string[] = [];
      for (const f of files) {
        if (f.largeFileMode) continue;
        const fLines = f.content.split('\n');
        fLines.forEach((line, idx) => {
          if (line.toLowerCase().includes(pat.toLowerCase()) && out.length < 40) {
            out.push(`${f.path}:${idx + 1}: ${line.trim()}`);
          }
        });
      }
      return { output: out.length > 0 ? out : [`No matches for "${pat}"`] };
    }
    case 'git': {
      const sub = args[0];
      const base = commits[0]?.files ?? {};
      if (sub === 'status') {
        const changed = files
          .filter((f) => !f.largeFileMode && base[f.path] !== f.content)
          .map((f) => `  ${base[f.path] === undefined ? '??' : ' M'} ${f.path}`);
        return {
          output: [
            `On branch main (${commits[0]?.sha ?? 'HEAD'})`,
            ...(changed.length > 0 ? changed : ['nothing to commit, working tree clean']),
          ],
        };
      }
      if (sub === 'diff') {
        const targetArg = args[1];
        const targets = targetArg
          ? files.filter((f) => f.path === targetArg || f.name === targetArg)
          : files.filter((f) => !f.largeFileMode && base[f.path] !== f.content);
        if (targets.length === 0) return { output: ['No working tree differences.'] };
        const out: string[] = [];
        for (const f of targets.slice(0, 3)) {
          out.push(`--- a/${f.path}`, `+++ b/${f.path}`);
          const hunks = computeLineDiff(base[f.path] ?? '', f.content);
          for (const h of hunks) {
            if (h.kind !== 'equal' && out.length < 60) {
              out.push(`${h.kind === 'added' ? '+' : '-'}${h.text}`);
            }
          }
        }
        return { output: out };
      }
      if (sub === 'blame') {
        const target = args[1];
        const f = files.find((item) => item.path === target || item.name === target);
        if (!f) return { output: ['usage: git blame <path>'] };
        const fLines = f.content.split('\n').slice(0, 25);
        return {
          output: fLines.map((line, i) => {
            const b = getBlameForLine(commits, f.path, line);
            return `${b.sha.padEnd(11)} (${b.author.padEnd(10)} ${String(i + 1).padStart(3)}) ${line}`;
          }),
        };
      }
      if (sub === 'commit') {
        const msgMatch = trimmed.match(/-m\s+["']([^"']+)["']/);
        const msg = msgMatch?.[1] ?? args.slice(2).join(' ').replace(/^["']|["']$/g, '');
        if (!msg) return { output: ['usage: git commit -m "your message"'] };
        const changedCount = files.filter((f) => !f.largeFileMode && base[f.path] !== f.content).length;
        if (changedCount === 0) return { output: ['nothing to commit, working tree clean'] };
        return {
          output: [`[main] ${msg} (${changedCount} file(s) changed)`],
          commitMessage: msg,
        };
      }
      if (sub === 'log') {
        return {
          output: commits.slice(0, 8).map(
            (c) => `${c.sha}  ${c.message} (${c.author})`
          ),
        };
      }
      return { output: ['git: supported subcommands: status, diff, blame, commit -m "...", log'] };
    }
    case 'cargo': {
      const sub = args[0] ?? 'check';
      return {
        output: [
          `   Compiling return-core v0.1.0 (/workspace/return/crates/return-core)`,
          `   Compiling return-syntax v0.1.0 (/workspace/return/crates/return-syntax)`,
          `   Compiling return-lsp v0.1.0 (/workspace/return/crates/return-lsp)`,
          `   Compiling return-plugins v0.1.0 (/workspace/return/crates/return-plugins)`,
          `   Finished \`dev\` profile for \`cargo ${sub}\` (local workspace ready for native Cargo run)`,
        ],
      };
    }
    default:
      return { output: [`${cmd}: command not found in browser preview (type 'help')`] };
  }
}
