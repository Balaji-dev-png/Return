import type {
  BundledLspServerInfo,
  DapLaunchFile,
  Diagnostic,
  DocumentLinkItem,
  LspServerStatus,
  TaskConfigItem,
  WorkspaceFile,
} from '../types/editor';

const KEY_LAUNCH_JSON = 'return.local.launch.json.v7';
const KEY_TASKS_JSON = 'return.local.tasks.json.v7';
const KEY_LSP_STATUS = 'return.local.lsp.status.v7';

// ---------------------------------------------------------------------------
// 1. DEBUG ADAPTER PROTOCOL (DAP) — launch.json, compounds, REPL & eval
// ---------------------------------------------------------------------------

export const DEFAULT_LAUNCH_JSON = `{
  "version": "0.2.0",
  "configurations": [
    {
      "name": "Rust (CodeLLDB): Debug return-core",
      "type": "lldb",
      "request": "launch",
      "program": "\${workspaceFolder}/target/debug/return",
      "args": ["--workspace", "."],
      "cwd": "\${workspaceFolder}",
      "preLaunchTask": "cargo: build"
    },
    {
      "name": "JS/TS (js-debug): Debug UI Harness",
      "type": "pwa-node",
      "request": "launch",
      "program": "\${workspaceFolder}/src/main.tsx",
      "cwd": "\${workspaceFolder}"
    },
    {
      "name": "Python (debugpy): Run Local Script",
      "type": "python",
      "request": "launch",
      "program": "\${workspaceFolder}/scripts/analyze.py",
      "cwd": "\${workspaceFolder}"
    }
  ],
  "compounds": [
    {
      "name": "Full Local Stack (CodeLLDB + JS/TS)",
      "configurations": [
        "Rust (CodeLLDB): Debug return-core",
        "JS/TS (js-debug): Debug UI Harness"
      ],
      "stopAll": true
    }
  ]
}`;

export function loadLaunchJsonRaw(): string {
  try {
    return localStorage.getItem(KEY_LAUNCH_JSON) ?? DEFAULT_LAUNCH_JSON;
  } catch {
    return DEFAULT_LAUNCH_JSON;
  }
}

export function persistLaunchJsonRaw(raw: string): void {
  try {
    localStorage.setItem(KEY_LAUNCH_JSON, raw);
  } catch {
    // Ignore storage quota errors
  }
}

export function parseLaunchJson(raw: string): { data: DapLaunchFile | null; error: string | null } {
  try {
    const cleaned = raw.replace(/\/\/[^\n]*/g, '').replace(/,\s*([}\]])/g, '$1');
    const parsed = JSON.parse(cleaned) as Partial<DapLaunchFile>;
    const configurations = Array.isArray(parsed.configurations) ? parsed.configurations : [];
    const compounds = Array.isArray(parsed.compounds) ? parsed.compounds : [];
    return {
      data: {
        version: parsed.version ?? '0.2.0',
        configurations,
        compounds,
      },
      error: null,
    };
  } catch (err) {
    return {
      data: null,
      error: err instanceof Error ? err.message : 'Invalid launch.json syntax',
    };
  }
}

export function getAdapterLabel(adapterType: string): string {
  const lower = adapterType.toLowerCase();
  if (lower.includes('lldb') || lower === 'rust') return 'CodeLLDB (Rust)';
  if (lower.includes('node') || lower.includes('js') || lower.includes('ts')) {
    return 'js-debug (JS/TS)';
  }
  if (lower.includes('python') || lower.includes('debugpy')) return 'debugpy (Python)';
  return adapterType;
}

/**
 * Sandboxed local expression evaluator for DAP Watch, Debug Console REPL,
 * Conditional Breakpoints, Logpoints, and Hover Evaluate.
 */
export function evaluateDebugExpression(
  rawExpr: string,
  variables: Array<{ name: string; value: string; type: string }>
): { value: string; type: string; isError?: boolean } {
  const expr = rawExpr.trim();
  if (!expr) return { value: 'undefined', type: 'void' };

  const varMap = new Map(variables.map((v) => [v.name, v]));

  // Direct variable lookup
  const direct = varMap.get(expr);
  if (direct) return { value: direct.value, type: direct.type };

  // Built-in `.len()` / `.length` inspection
  const lenMatch = /^([A-Za-z_][A-Za-z0-9_]*)\.(?:len\(\)|length)$/.exec(expr);
  if (lenMatch) {
    const target = varMap.get(lenMatch[1]);
    if (target) {
      const stripped = target.value.replace(/^["']|["']$/g, '');
      return { value: String(stripped.length), type: 'usize' };
    }
  }

  // Built-in helper commands in Debug Console
  if (expr === 'locals' || expr === 'vars') {
    return {
      value: variables.map((v) => `${v.name}=${v.value}`).join(', ') || '(empty)',
      type: 'FrameScope',
    };
  }

  // Safe arithmetic & comparison evaluation over known numeric/string variables
  const cmpMatch = /^([A-Za-z0-9_."']+)\s*(==|!=|>=|<=|>|<|\+|-|\*|\/)\s*([A-Za-z0-9_."']+)$/.exec(
    expr
  );
  if (cmpMatch) {
    const resolveAtom = (tok: string): number | string | null => {
      const found = varMap.get(tok);
      const raw = found ? found.value : tok;
      if (/^-?\d+(\.\d+)?$/.test(raw)) return Number(raw);
      if (/^["'].*["']$/.test(raw)) return raw.slice(1, -1);
      if (raw === 'true') return 1;
      if (raw === 'false') return 0;
      return found ? raw : null;
    };
    const lhs = resolveAtom(cmpMatch[1]);
    const op = cmpMatch[2];
    const rhs = resolveAtom(cmpMatch[3]);
    if (lhs !== null && rhs !== null) {
      if (typeof lhs === 'number' && typeof rhs === 'number') {
        switch (op) {
          case '+':
            return { value: String(lhs + rhs), type: 'number' };
          case '-':
            return { value: String(lhs - rhs), type: 'number' };
          case '*':
            return { value: String(lhs * rhs), type: 'number' };
          case '/':
            return {
              value: rhs === 0 ? 'NaN' : String(Number((lhs / rhs).toFixed(4))),
              type: 'number',
            };
          case '==':
            return { value: String(lhs === rhs), type: 'bool' };
          case '!=':
            return { value: String(lhs !== rhs), type: 'bool' };
          case '>':
            return { value: String(lhs > rhs), type: 'bool' };
          case '<':
            return { value: String(lhs < rhs), type: 'bool' };
          case '>=':
            return { value: String(lhs >= rhs), type: 'bool' };
          case '<=':
            return { value: String(lhs <= rhs), type: 'bool' };
        }
      } else {
        if (op === '==') return { value: String(String(lhs) === String(rhs)), type: 'bool' };
        if (op === '!=') return { value: String(String(lhs) !== String(rhs)), type: 'bool' };
        if (op === '+') return { value: `"${String(lhs)}${String(rhs)}"`, type: 'string' };
      }
    }
  }

  return { value: `<not available: ${expr}>`, type: 'error', isError: true };
}

export function interpolateLogpointMessage(
  template: string,
  variables: Array<{ name: string; value: string; type: string }>
): string {
  return template.replace(/\{([^}]+)\}/g, (_, inner: string) => {
    const res = evaluateDebugExpression(inner.trim(), variables);
    return res.value;
  });
}

/**
 * Extract Proposal A inline variable value hints for a given source line while paused in DAP.
 */
export function extractInlineDebugValuesForLine(
  lineText: string,
  variables: Array<{ name: string; value: string; type: string }>
): string | null {
  if (!lineText.trim() || variables.length === 0) return null;
  const shown: string[] = [];
  for (const v of variables) {
    const re = new RegExp(`(?<![A-Za-z0-9_])${v.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9_])`);
    if (re.test(lineText)) {
      shown.push(`${v.name} = ${v.value}`);
      if (shown.length >= 3) break;
    }
  }
  return shown.length > 0 ? shown.join(', ') : null;
}

// ---------------------------------------------------------------------------
// 2. TASKS & RUN — tasks.json, Auto-detection, dependsOn & Problem Matchers
// ---------------------------------------------------------------------------

export const DEFAULT_TASKS_JSON = `{
  "version": "2.0.0",
  "tasks": [
    {
      "label": "cargo: check",
      "type": "cargo",
      "command": "cargo check --workspace",
      "group": "build",
      "isDefaultBuild": false,
      "problemMatcher": "$rustc"
    },
    {
      "label": "cargo: build",
      "type": "cargo",
      "command": "cargo build --workspace",
      "group": "build",
      "isDefaultBuild": true,
      "dependsOn": ["cargo: check"],
      "problemMatcher": "$rustc"
    },
    {
      "label": "cargo: test",
      "type": "cargo",
      "command": "cargo test --workspace",
      "group": "test",
      "dependsOn": ["cargo: build"],
      "problemMatcher": "$rustc"
    },
    {
      "label": "cargo: watch (background)",
      "type": "cargo",
      "command": "cargo watch -x check",
      "isBackground": true,
      "problemMatcher": "$rustc"
    },
    {
      "label": "tsc: typecheck",
      "type": "npm",
      "command": "npm run lint",
      "group": "test",
      "problemMatcher": "$tsc"
    }
  ]
}`;

export function loadTasksJsonRaw(): string {
  try {
    return localStorage.getItem(KEY_TASKS_JSON) ?? DEFAULT_TASKS_JSON;
  } catch {
    return DEFAULT_TASKS_JSON;
  }
}

export function persistTasksJsonRaw(raw: string): void {
  try {
    localStorage.setItem(KEY_TASKS_JSON, raw);
  } catch {
    // Ignore
  }
}

export function parseTasksJson(raw: string): { tasks: TaskConfigItem[]; error: string | null } {
  try {
    const cleaned = raw.replace(/\/\/[^\n]*/g, '').replace(/,\s*([}\]])/g, '$1');
    const parsed = JSON.parse(cleaned) as { tasks?: Array<Partial<TaskConfigItem>> };
    const list = Array.isArray(parsed.tasks) ? parsed.tasks : [];
    const tasks: TaskConfigItem[] = list
      .filter((t) => Boolean(t.label && t.command))
      .map((t, idx) => ({
        id: `cfg-${idx}-${t.label}`,
        label: String(t.label),
        type: (t.type as TaskConfigItem['type']) ?? 'shell',
        command: String(t.command),
        description: t.description ?? `tasks.json (${t.group ?? 'task'})`,
        group: t.group ?? 'none',
        isDefaultBuild: Boolean(t.isDefaultBuild),
        isBackground: Boolean(t.isBackground),
        dependsOn: Array.isArray(t.dependsOn) ? t.dependsOn.map(String) : [],
        problemMatcher: t.problemMatcher ?? '',
        source: 'tasks.json',
      }));
    return { tasks, error: null };
  } catch (err) {
    return {
      tasks: [],
      error: err instanceof Error ? err.message : 'Invalid tasks.json syntax',
    };
  }
}

/**
 * Auto-detect tasks from local workspace files (Cargo.toml, package.json, Makefile, *.py).
 */
export function autoDetectWorkspaceTasks(files: WorkspaceFile[]): TaskConfigItem[] {
  const detected: TaskConfigItem[] = [];
  const hasRust = files.some((f) => f.path.endsWith('Cargo.toml') || f.language === 'rust');
  const pkgFile = files.find((f) => f.name === 'package.json');
  const hasMakefile = files.some((f) => f.name === 'Makefile');
  const hasPython = files.some((f) => f.language === 'python' || f.name === 'pyproject.toml');
  const hasCpp = files.some((f) => f.language === 'c' || f.language === 'cpp');

  if (hasRust) {
    detected.push({
      id: 'auto-cargo-clippy',
      label: 'auto: cargo clippy',
      type: 'cargo',
      command: 'cargo clippy --all-targets',
      description: 'Auto-detected from Rust workspace',
      group: 'test',
      problemMatcher: '$rustc',
      source: 'auto-detected',
    });
  }
  if (pkgFile) {
    try {
      const parsed = JSON.parse(pkgFile.content) as { scripts?: Record<string, string> };
      for (const scriptName of Object.keys(parsed.scripts ?? {})) {
        detected.push({
          id: `auto-npm-${scriptName}`,
          label: `auto: npm run ${scriptName}`,
          type: 'npm',
          command: `npm run ${scriptName}`,
          description: `Auto-detected from package.json`,
          group: scriptName === 'build' ? 'build' : scriptName === 'test' ? 'test' : 'none',
          isBackground: scriptName === 'dev' || scriptName === 'watch',
          problemMatcher: '$tsc',
          source: 'auto-detected',
        });
      }
    } catch {
      // Ignore malformed package.json
    }
  } else {
    detected.push({
      id: 'auto-npm-build',
      label: 'auto: npm run build',
      type: 'npm',
      command: 'npm run build',
      description: 'Auto-detected Vite/TS frontend build',
      group: 'build',
      problemMatcher: '$tsc',
      source: 'auto-detected',
    });
  }
  if (hasMakefile) {
    detected.push({
      id: 'auto-make-all',
      label: 'auto: make all',
      type: 'make',
      command: 'make all',
      description: 'Auto-detected from Makefile',
      group: 'build',
      problemMatcher: '$gcc',
      source: 'auto-detected',
    });
  }
  if (hasPython) {
    detected.push({
      id: 'auto-python-ruff',
      label: 'auto: ruff check .',
      type: 'python',
      command: 'ruff check .',
      description: 'Auto-detected Python linter',
      group: 'test',
      problemMatcher: '$eslint-compact',
      source: 'auto-detected',
    });
  }
  if (hasCpp) {
    detected.push({
      id: 'auto-clang-check',
      label: 'auto: clang++ -fsyntax-only',
      type: 'shell',
      command: 'clang++ -Wall -fsyntax-only main.cpp',
      description: 'Auto-detected C/C++ syntax check',
      group: 'build',
      problemMatcher: '$gcc',
      source: 'auto-detected',
    });
  }

  return detected;
}

/**
 * Topological sort for task `dependsOn` chains with cycle protection.
 */
export function resolveTaskDependencies(
  allTasks: TaskConfigItem[],
  targetLabel: string
): { order: TaskConfigItem[]; error: string | null } {
  const byLabel = new Map(allTasks.map((t) => [t.label, t]));
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const order: TaskConfigItem[] = [];

  const dfs = (label: string): string | null => {
    if (visited.has(label)) return null;
    if (visiting.has(label)) return `Cyclic task dependency detected on '${label}'`;
    const task = byLabel.get(label);
    if (!task) return `Missing dependency task '${label}'`;
    visiting.add(label);
    for (const dep of task.dependsOn ?? []) {
      const err = dfs(dep);
      if (err) return err;
    }
    visiting.delete(label);
    visited.add(label);
    order.push(task);
    return null;
  };

  const err = dfs(targetLabel);
  return { order, error: err };
}

/**
 * Run a VS Code Problem Matcher (`$rustc`, `$tsc`, `$eslint-compact`, `$gcc`) over task output
 * lines and return structured Diagnostics.
 */
export function runProblemMatcher(
  matcher: string,
  outputLines: string[]
): Array<Diagnostic & { filePath: string }> {
  if (!matcher) return [];
  const results: Array<Diagnostic & { filePath: string }> = [];
  const colonRe = /^([^\s:()]+):(\d+):(\d+):\s*(error|warning)[^:]*:\s*(.+)$/i;
  const tscRe = /^([^\s(]+)\((\d+),(\d+)\):\s*(error|warning)\s+[A-Z0-9]+:\s*(.+)$/i;

  for (const raw of outputLines) {
    const line = raw.trim();
    const m = colonRe.exec(line) ?? tscRe.exec(line);
    if (!m) continue;
    const sev = m[4].toLowerCase() === 'error' ? 'error' : 'warning';
    results.push({
      filePath: m[1],
      line: Math.max(0, Number(m[2]) - 1),
      col: Math.max(0, Number(m[3]) - 1),
      severity: sev,
      message: m[5],
      source: `task:${matcher}`,
    });
  }
  return results;
}

// ---------------------------------------------------------------------------
// 3. LANGUAGE SUPPORT — 10 Bundled LSP Servers, Auto-Install, Document Links
// ---------------------------------------------------------------------------

const FULL_LSP_CAPS = {
  completion: true,
  hover: true,
  signatureHelp: true,
  diagnostics: true,
  formatting: true,
  rename: true,
  codeActions: true,
  semanticTokens: true,
  inlayHints: true,
  foldingRanges: true,
  documentLinks: true,
  workspaceEdit: true,
};

export const BUNDLED_LSP_SERVERS: BundledLspServerInfo[] = [
  {
    languageId: 'rust',
    displayName: 'Rust',
    extensions: ['rs'],
    serverName: 'rust-analyzer',
    binary: 'rust-analyzer',
    installCommand: 'rustup component add rust-analyzer',
    grammarEngine: 'tree-sitter',
    capabilities: { ...FULL_LSP_CAPS },
  },
  {
    languageId: 'python',
    displayName: 'Python',
    extensions: ['py', 'pyi'],
    serverName: 'pyright / ruff',
    binary: 'pyright-langserver',
    installCommand: 'pip install pyright ruff',
    grammarEngine: 'tree-sitter',
    capabilities: { ...FULL_LSP_CAPS },
  },
  {
    languageId: 'typescript',
    displayName: 'TypeScript',
    extensions: ['ts', 'tsx'],
    serverName: 'typescript-language-server',
    binary: 'typescript-language-server',
    installCommand: 'npm install -g typescript typescript-language-server',
    grammarEngine: 'tree-sitter',
    capabilities: { ...FULL_LSP_CAPS },
  },
  {
    languageId: 'javascript',
    displayName: 'JavaScript',
    extensions: ['js', 'jsx', 'mjs'],
    serverName: 'typescript-language-server',
    binary: 'typescript-language-server',
    installCommand: 'npm install -g typescript typescript-language-server',
    grammarEngine: 'tree-sitter',
    capabilities: { ...FULL_LSP_CAPS },
  },
  {
    languageId: 'html',
    displayName: 'HTML',
    extensions: ['html', 'htm'],
    serverName: 'vscode-html-language-server',
    binary: 'vscode-html-language-server',
    installCommand: 'npm install -g vscode-langservers-extracted',
    grammarEngine: 'tree-sitter',
    capabilities: { ...FULL_LSP_CAPS },
  },
  {
    languageId: 'css',
    displayName: 'CSS',
    extensions: ['css', 'scss'],
    serverName: 'vscode-css-language-server',
    binary: 'vscode-css-language-server',
    installCommand: 'npm install -g vscode-langservers-extracted',
    grammarEngine: 'tree-sitter',
    capabilities: { ...FULL_LSP_CAPS },
  },
  {
    languageId: 'json',
    displayName: 'JSON',
    extensions: ['json', 'jsonc'],
    serverName: 'vscode-json-language-server',
    binary: 'vscode-json-language-server',
    installCommand: 'npm install -g vscode-langservers-extracted',
    grammarEngine: 'tree-sitter',
    capabilities: { ...FULL_LSP_CAPS },
  },
  {
    languageId: 'markdown',
    displayName: 'Markdown',
    extensions: ['md', 'mdx'],
    serverName: 'marksman',
    binary: 'marksman',
    installCommand: 'winget install Artempyanykh.Marksman || mise use -g marksman',
    grammarEngine: 'textmate-fallback',
    capabilities: { ...FULL_LSP_CAPS },
  },
  {
    languageId: 'c',
    displayName: 'C',
    extensions: ['c', 'h'],
    serverName: 'clangd',
    binary: 'clangd',
    installCommand: 'winget install LLVM.LLVM || sudo apt install -y clangd',
    grammarEngine: 'tree-sitter',
    capabilities: { ...FULL_LSP_CAPS },
  },
  {
    languageId: 'cpp',
    displayName: 'C++',
    extensions: ['cpp', 'cc', 'cxx', 'hpp'],
    serverName: 'clangd',
    binary: 'clangd',
    installCommand: 'winget install LLVM.LLVM || sudo apt install -y clangd',
    grammarEngine: 'tree-sitter',
    capabilities: { ...FULL_LSP_CAPS },
  },
];

export function loadLspServerStatuses(): Record<string, LspServerStatus> {
  const defaults: Record<string, LspServerStatus> = {
    rust: 'running',
    typescript: 'running',
    javascript: 'running',
    json: 'running',
    markdown: 'installed',
    html: 'installed',
    css: 'installed',
    python: 'available',
    c: 'available',
    cpp: 'available',
  };
  try {
    const raw = localStorage.getItem(KEY_LSP_STATUS);
    if (!raw) return defaults;
    return { ...defaults, ...(JSON.parse(raw) as Record<string, LspServerStatus>) };
  } catch {
    return defaults;
  }
}

export function persistLspServerStatuses(map: Record<string, LspServerStatus>): void {
  try {
    localStorage.setItem(KEY_LSP_STATUS, JSON.stringify(map));
  } catch {
    // Ignore
  }
}

/**
 * Extract LSP `textDocument/documentLink` items (URLs, relative imports, `#include`, Rust `mod`).
 */
export function extractDocumentLinks(content: string): DocumentLinkItem[] {
  const links: DocumentLinkItem[] = [];
  const lines = content.split('\n');
  const urlRe = /https?:\/\/[^\s"'`)>\]]+/g;
  const importRe = /(?:from\s+|require\()(['"])(\.\.?\/[^'"]+)\1/g;
  const includeRe = /#include\s+"([^"]+)"/g;
  const rustModRe = /^\s*(?:pub\s+)?mod\s+([a-zA-Z_][a-zA-Z0-9_]*)\s*;/;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let m: RegExpExecArray | null;

    urlRe.lastIndex = 0;
    while ((m = urlRe.exec(line)) !== null) {
      links.push({
        line: i,
        startCol: m.index,
        endCol: m.index + m[0].length,
        target: m[0],
        kind: 'url',
      });
    }

    importRe.lastIndex = 0;
    while ((m = importRe.exec(line)) !== null) {
      const target = m[2];
      const idx = line.indexOf(target, m.index);
      if (idx >= 0) {
        links.push({
          line: i,
          startCol: idx,
          endCol: idx + target.length,
          target,
          kind: 'import',
        });
      }
    }

    includeRe.lastIndex = 0;
    while ((m = includeRe.exec(line)) !== null) {
      const target = m[1];
      const idx = line.indexOf(target, m.index);
      if (idx >= 0) {
        links.push({
          line: i,
          startCol: idx,
          endCol: idx + target.length,
          target,
          kind: 'include',
        });
      }
    }

    const rm = rustModRe.exec(line);
    if (rm) {
      const modName = rm[1];
      const idx = line.indexOf(modName);
      if (idx >= 0) {
        links.push({
          line: i,
          startCol: idx,
          endCol: idx + modName.length,
          target: `${modName}.rs`,
          kind: 'mod',
        });
      }
    }
  }
  return links;
}

export function getLanguageConfigurationJson(languageId: string): string {
  const isPython = languageId === 'python';
  const isMarkup = languageId === 'html' || languageId === 'markdown';
  const cfg = {
    comments: isPython
      ? { lineComment: '#', blockComment: ['"""', '"""'] }
      : isMarkup
        ? { blockComment: ['<!--', '-->'] }
        : { lineComment: '//', blockComment: ['/*', '*/'] },
    brackets: isMarkup
      ? [
          ['<', '>'],
          ['(', ')'],
          ['[', ']'],
        ]
      : [
          ['{', '}'],
          ['[', ']'],
          ['(', ')'],
        ],
    autoClosingPairs: [
      { open: '{', close: '}' },
      { open: '[', close: ']' },
      { open: '(', close: ')' },
      { open: '"', close: '"' },
      { open: "'", close: "'" },
      { open: '`', close: '`' },
    ],
    indentationRules: {
      increaseIndentPattern: isPython ? ':\\s*(#.*)?$' : '\\{\\s*$|\\(\\s*$|\\[\\s*$',
      decreaseIndentPattern: isPython
        ? '^\\s*(elif|else|except|finally)\\b'
        : '^\\s*[\\}\\)\\]]',
    },
  };
  return JSON.stringify(cfg, null, 2);
}
