import type {
  CallHierarchyData,
  GutterDiffKind,
  HierarchyNode,
  LocalGitCommit,
  LocalGitRepoState,
  ReplacePreviewItem,
  SearchQuery,
  ShellProfileId,
  TerminalTabSession,
  TypeHierarchyData,
  WorkspaceFile,
} from '../types/editor';
import { matchGlobPattern, replaceInContent } from './bufferOps';
import { evaluateLocalShellCommand } from './phase3Engine';
import { detectHostDesktopOs } from './phase8Engine';
import { runCodeFileLocally } from './codeRunner';

const GIT_REPO_STATE_KEY = 'return.local.git.repo.v6';

/**
 * Compute per-line Replace-in-Files preview hunks across workspace files
 * respecting include/exclude globs and Preserve Case.
 */
export function computeReplacePreviewItems(
  files: WorkspaceFile[],
  query: SearchQuery,
  replacement: string,
  includeGlob: string,
  excludeGlob: string,
  maxItems = 200
): ReplacePreviewItem[] {
  if (!query.pattern) return [];
  const items: ReplacePreviewItem[] = [];

  for (const file of files) {
    if (file.largeFileMode || file.isBinary) continue;
    if (includeGlob.trim() && !matchGlobPattern(file.path, includeGlob)) continue;
    if (excludeGlob.trim() && matchGlobPattern(file.path, excludeGlob)) continue;

    const lines = file.content.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const res = replaceInContent(line, query, replacement);
      if (res.count > 0 && res.content !== line) {
        items.push({
          fileId: file.id,
          filePath: file.path,
          line: i,
          originalLine: line,
          replacedLine: res.content,
        });
        if (items.length >= maxItems) return items;
      }
    }
  }
  return items;
}

/**
 * Build Call Hierarchy (incoming callers + outgoing callees) for `targetSymbol`.
 */
export function computeCallHierarchy(
  files: WorkspaceFile[],
  targetSymbol: string
): CallHierarchyData {
  const incoming: HierarchyNode[] = [];
  const outgoing: HierarchyNode[] = [];
  const seenOutgoing = new Set<string>();

  if (!targetSymbol) return { target: '', incoming, outgoing };

  const declRe = /^\s*(?:pub\s+)?(?:async\s+)?(?:export\s+)?(?:fn|function|def)\s+([A-Za-z_][A-Za-z0-9_]*)/;
  const escaped = targetSymbol.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const callTargetRe = new RegExp(`(?<![A-Za-z0-9_])${escaped}\\s*\\(`);
  const calleeRe = /(?<![A-Za-z0-9_])([A-Za-z_][A-Za-z0-9_]*)\s*\(/g;
  const skip = new Set(['if', 'for', 'while', 'match', 'switch', 'return', 'catch', 'fn', 'function', 'def', 'typeof', 'new']);

  for (const file of files) {
    if (file.largeFileMode || file.isBinary) continue;
    const lines = file.content.split('\n');
    let currentFn: { name: string; declLine: number } | null = null;
    let braceDepth = 0;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const trimmed = line.trim();
      const dm = declRe.exec(trimmed);
      if (dm) {
        currentFn = { name: dm[1], declLine: i };
        braceDepth = 0;
      }

      if (currentFn) {
        if (currentFn.name !== targetSymbol && callTargetRe.test(trimmed)) {
          incoming.push({
            symbol: currentFn.name,
            kind: 'caller',
            fileId: file.id,
            filePath: file.path,
            line: i,
            col: Math.max(0, line.indexOf(targetSymbol)),
            detail: trimmed,
          });
        }

        if (currentFn.name === targetSymbol && i > currentFn.declLine) {
          calleeRe.lastIndex = 0;
          let cm: RegExpExecArray | null;
          while ((cm = calleeRe.exec(trimmed)) !== null) {
            const callee = cm[1];
            if (callee !== targetSymbol && !skip.has(callee) && !seenOutgoing.has(callee)) {
              seenOutgoing.add(callee);
              outgoing.push({
                symbol: callee,
                kind: 'callee',
                fileId: file.id,
                filePath: file.path,
                line: i,
                col: cm.index,
                detail: trimmed,
              });
            }
          }
        }
      }

      braceDepth += (line.match(/\{/g) ?? []).length;
      braceDepth -= (line.match(/\}/g) ?? []).length;
      if (braceDepth <= 0 && trimmed.includes('}')) {
        currentFn = null;
      }
    }
  }

  return { target: targetSymbol, incoming, outgoing };
}

/**
 * Build Type Hierarchy (supertypes & subtypes via Rust `impl Trait for Struct`,
 * TS/JS `extends` / `implements`, and Python `class Child(Base):`).
 */
export function computeTypeHierarchy(
  files: WorkspaceFile[],
  targetType: string
): TypeHierarchyData {
  const supertypes: HierarchyNode[] = [];
  const subtypes: HierarchyNode[] = [];

  if (!targetType) return { target: '', supertypes, subtypes };

  for (const file of files) {
    if (file.largeFileMode || file.isBinary) continue;
    const lines = file.content.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const trimmed = line.trim();

      // Rust: impl Trait for Struct
      const rustImpl = /^impl(?:<[^>]+>)?\s+([A-Za-z_][A-Za-z0-9_]*)(?:<[^>]+>)?\s+for\s+([A-Za-z_][A-Za-z0-9_]*)/.exec(trimmed);
      if (rustImpl) {
        const [, traitName, structName] = rustImpl;
        if (structName === targetType) {
          supertypes.push({
            symbol: traitName,
            kind: 'trait',
            fileId: file.id,
            filePath: file.path,
            line: i,
            col: Math.max(0, line.indexOf(traitName)),
            detail: trimmed,
          });
        } else if (traitName === targetType) {
          subtypes.push({
            symbol: structName,
            kind: 'impl',
            fileId: file.id,
            filePath: file.path,
            line: i,
            col: Math.max(0, line.indexOf(structName)),
            detail: trimmed,
          });
        }
      }

      // TS/JS class/interface extends / implements
      const tsDecl = /\b(?:class|interface)\s+([A-Za-z_][A-Za-z0-9_]*)(?:<[^>]+>)?\s+(?:extends|implements)\s+([A-Za-z0-9_,\s<>]+)/.exec(trimmed);
      if (tsDecl) {
        const declName = tsDecl[1];
        const parents = tsDecl[2]
          .replace(/\{.*/, '')
          .split(',')
          .map((s) => s.trim().replace(/<.*>/, ''))
          .filter(Boolean);
        for (const parent of parents) {
          if (declName === targetType) {
            supertypes.push({
              symbol: parent,
              kind: 'supertype',
              fileId: file.id,
              filePath: file.path,
              line: i,
              col: Math.max(0, line.indexOf(parent)),
              detail: trimmed,
            });
          } else if (parent === targetType) {
            subtypes.push({
              symbol: declName,
              kind: 'subtype',
              fileId: file.id,
              filePath: file.path,
              line: i,
              col: Math.max(0, line.indexOf(declName)),
              detail: trimmed,
            });
          }
        }
      }

      // Python class Child(Base):
      const pyDecl = /^class\s+([A-Za-z_][A-Za-z0-9_]*)\(([^)]+)\):/.exec(trimmed);
      if (pyDecl) {
        const child = pyDecl[1];
        const parents = pyDecl[2].split(',').map((s) => s.trim()).filter(Boolean);
        for (const p of parents) {
          if (child === targetType) {
            supertypes.push({
              symbol: p,
              kind: 'base',
              fileId: file.id,
              filePath: file.path,
              line: i,
              col: Math.max(0, line.indexOf(p)),
              detail: trimmed,
            });
          } else if (p === targetType) {
            subtypes.push({
              symbol: child,
              kind: 'subclass',
              fileId: file.id,
              filePath: file.path,
              line: i,
              col: Math.max(0, line.indexOf(child)),
              detail: trimmed,
            });
          }
        }
      }
    }
  }

  return { target: targetType, supertypes, subtypes };
}

/**
 * `.gitignore` parser & matcher (100% local, supports comments, globs, dirs, negation `!`).
 */
export function parseGitignoreRules(files: WorkspaceFile[]): string[] {
  const ignoreFile = files.find((f) => f.path === '.gitignore' || f.name === '.gitignore');
  if (!ignoreFile) return ['target/', 'node_modules/', 'dist/', '*.log'];
  return ignoreFile.content
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));
}

export function isPathGitignored(relPath: string, rules: string[]): boolean {
  const norm = relPath.replace(/^\.\//, '');
  let ignored = false;
  for (const raw of rules) {
    const negated = raw.startsWith('!');
    const pat = negated ? raw.slice(1) : raw;
    const clean = pat.replace(/\/$/, '');
    let matched = false;
    if (clean.startsWith('*.')) {
      matched = norm.endsWith(clean.slice(1));
    } else if (pat.endsWith('/')) {
      matched = norm === clean || norm.startsWith(`${clean}/`);
    } else {
      matched = norm === clean || norm.endsWith(`/${clean}`) || norm.startsWith(`${clean}/`);
    }
    if (matched) ignored = !negated;
  }
  return ignored;
}

/**
 * Compute inline gutter diff decorations (`added`, `modified`, `deleted`) comparing
 * HEAD snapshot text against current working buffer text.
 */
export function computeGutterDiffMap(
  headText: string,
  workingText: string
): Map<number, GutterDiffKind> {
  const map = new Map<number, GutterDiffKind>();
  if (headText === workingText) return map;

  const oldLines = headText.split('\n');
  const newLines = workingText.split('\n');

  // Fast guard for huge files
  if (oldLines.length > 4000 || newLines.length > 4000) return map;

  // Compute LCS diff for crisp, accurate line-level Added / Modified / Deleted markers
  const m = oldLines.length;
  const n = newLines.length;
  const dp: Uint16Array[] = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));

  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (oldLines[i] === newLines[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
  }

  let i = 0;
  let j = 0;
  while (i < m || j < n) {
    if (i < m && j < n && oldLines[i] === newLines[j]) {
      i += 1;
      j += 1;
      continue;
    }
    const delStart = i;
    const insStart = j;
    while (
      (i < m || j < n) &&
      !(i < m && j < n && oldLines[i] === newLines[j])
    ) {
      if (i < m && (j >= n || dp[i + 1][j] >= dp[i][j + 1])) {
        i += 1;
      } else {
        j += 1;
      }
    }
    const delCount = i - delStart;
    const insCount = j - insStart;
    if (insCount > 0 && delCount > 0) {
      for (let k = insStart; k < j; k++) map.set(k, 'modified');
    } else if (insCount > 0) {
      for (let k = insStart; k < j; k++) map.set(k, 'added');
    } else if (delCount > 0) {
      map.set(Math.max(0, insStart - 1), 'deleted');
    }
  }

  return map;
}

/**
 * Load & persist full local Git repository metadata (branches, stagedPaths, tags, stashes,
 * commit message history, optional local remote URL) in localStorage.
 */
export function loadLocalGitRepoState(commits: LocalGitCommit[]): LocalGitRepoState {
  const headSha = commits[0]?.sha ?? 'initial';
  try {
    const raw = localStorage.getItem(GIT_REPO_STATE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<LocalGitRepoState>;
      return {
        initialized: parsed.initialized ?? true,
        currentBranch: parsed.currentBranch || 'main',
        branches: parsed.branches && Object.keys(parsed.branches).length > 0
          ? parsed.branches
          : { main: headSha },
        stagedPaths: Array.isArray(parsed.stagedPaths) ? parsed.stagedPaths : [],
        tags: Array.isArray(parsed.tags) ? parsed.tags : [],
        stashes: Array.isArray(parsed.stashes) ? parsed.stashes : [],
        commitMessageHistory: Array.isArray(parsed.commitMessageHistory)
          ? parsed.commitMessageHistory
          : commits.map((c) => c.message).slice(0, 20),
        remoteUrl: parsed.remoteUrl ?? 'file:///local-origin/return.git',
        remoteBranches: parsed.remoteBranches ?? { main: headSha },
        lastSyncAt: parsed.lastSyncAt ?? null,
      };
    }
  } catch {
    // Fallback below
  }

  return {
    initialized: true,
    currentBranch: 'main',
    branches: { main: headSha },
    stagedPaths: [],
    tags: [{ name: 'v0.1.0-alpha', sha: headSha, message: 'Local milestone tag', createdAt: Date.now() - 86400_000 }],
    stashes: [],
    commitMessageHistory: commits.map((c) => c.message).slice(0, 20),
    remoteUrl: 'file:///local-origin/return.git',
    remoteBranches: { main: headSha },
    lastSyncAt: null,
  };
}

export function persistLocalGitRepoState(state: LocalGitRepoState): void {
  try {
    localStorage.setItem(GIT_REPO_STATE_KEY, JSON.stringify(state));
  } catch {
    // Ignore quota errors
  }
}

/**
 * Three-way text merge helper for local Git merge / rebase / cherry-pick.
 * Emits standard Git conflict markers (`<<<<<<<`, `=======`, `>>>>>>>`) when both sides diverge,
 * which immediately trigger Phase 5's 3-Way Merge Editor banner!
 */
export function mergeFileContents(
  baseLabel: string,
  currentText: string,
  incomingLabel: string,
  incomingText: string
): { content: string; hasConflict: boolean } {
  if (currentText === incomingText) {
    return { content: currentText, hasConflict: false };
  }
  if (!currentText.trim()) return { content: incomingText, hasConflict: false };
  if (!incomingText.trim()) return { content: currentText, hasConflict: false };

  const curLines = currentText.split('\n');
  const incLines = incomingText.split('\n');
  let prefix = 0;
  while (prefix < curLines.length && prefix < incLines.length && curLines[prefix] === incLines[prefix]) {
    prefix += 1;
  }
  let suffix = 0;
  while (
    suffix < curLines.length - prefix &&
    suffix < incLines.length - prefix &&
    curLines[curLines.length - 1 - suffix] === incLines[incLines.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  const curMid = curLines.slice(prefix, curLines.length - suffix);
  const incMid = incLines.slice(prefix, incLines.length - suffix);
  if (curMid.length === 0) {
    return { content: incomingText, hasConflict: false };
  }
  if (incMid.length === 0) {
    return { content: currentText, hasConflict: false };
  }

  const merged = [
    ...curLines.slice(0, prefix),
    `<<<<<<< ${baseLabel}`,
    ...curMid,
    '=======',
    ...incMid,
    `>>>>>>> ${incomingLabel}`,
    ...curLines.slice(curLines.length - suffix),
  ].join('\n');

  return { content: merged, hasConflict: true };
}

/**
 * Phase 2 / 6 Terminal helpers: All 8 Windows/Linux shell profiles (PowerShell 7 default on Win,
 * bash default on Linux), clickable POSIX/Python/MSVC file:line links, and shell evaluation.
 */
export const SHELL_PROFILES: Array<{ id: ShellProfileId; label: string; prompt: string }> = [
  { id: 'pwsh', label: 'PowerShell 7 (pwsh)', prompt: 'PS>' },
  { id: 'powershell', label: 'Windows PowerShell', prompt: 'PS>' },
  { id: 'cmd', label: 'cmd.exe', prompt: '>' },
  { id: 'git-bash', label: 'Git Bash', prompt: '$' },
  { id: 'wsl', label: 'WSL (Linux PTY)', prompt: 'wsl$' },
  { id: 'bash', label: 'bash', prompt: '$' },
  { id: 'zsh', label: 'zsh', prompt: '%' },
  { id: 'fish', label: 'fish', prompt: '❯' },
];

export function getDefaultShellProfileForHost(): ShellProfileId {
  return detectHostDesktopOs() === 'windows' ? 'pwsh' : 'bash';
}

export function createTerminalSession(
  index: number,
  profile: ShellProfileId = getDefaultShellProfileForHost()
): TerminalTabSession {
  return {
    id: `term-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: `${profile} #${index}`,
    profile,
    cwd: detectHostDesktopOs() === 'windows' ? 'C:\\workspace\\return' : '~/return-workspace',
    envVars: {
      RETURN_EDITOR: '1',
      RUST_BACKTRACE: '1',
      NODE_ENV: 'development',
    },
    entries: [
      {
        id: `welcome-${Date.now()}`,
        command: `init --profile ${profile}`,
        output: [
          `return integrated terminal [${profile}] — Windows ConPTY (1903+) / Linux openpty`,
          'Commands: help, ls, cat <file>, grep <pat>, env, export K=V, git status, cargo test, clear.',
          'Tip: Press F5 or click ▶ Run on any Tier 1 file; click path:line or MSVC path(line): links to jump.',
        ],
        exitCode: 0,
        durationMs: 2,
        timestamp: Date.now(),
      },
    ],
    history: [],
  };
}

export interface TerminalLinkSegment {
  text: string;
  filePath?: string;
  line?: number;
  col?: number;
}

export function tokenizeTerminalLinks(line: string): TerminalLinkSegment[] {
  // Matches POSIX/Rust/TS/GCC `path:line[:col]`, MSVC `path(line[,col]):`, and Python `File "path", line N`
  const re =
    /File\s+"([^"]+)",\s+line\s+(\d+)|([A-Za-z0-9_./\\-]+\.[A-Za-z0-9]+)\((\d+)(?:,(\d+))?\)\s*:|([A-Za-z0-9_./\\-]+\.[A-Za-z0-9]+):(\d+)(?::(\d+))?/g;
  const out: TerminalLinkSegment[] = [];
  let lastIdx = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line)) !== null) {
    if (m.index > lastIdx) {
      out.push({ text: line.slice(lastIdx, m.index) });
    }
    if (m[1] && m[2]) {
      out.push({
        text: m[0],
        filePath: m[1],
        line: Math.max(0, Number(m[2]) - 1),
        col: 0,
      });
    } else if (m[3] && m[4]) {
      out.push({
        text: m[0],
        filePath: m[3],
        line: Math.max(0, Number(m[4]) - 1),
        col: m[5] ? Math.max(0, Number(m[5]) - 1) : 0,
      });
    } else if (m[6] && m[7]) {
      out.push({
        text: m[0],
        filePath: m[6],
        line: Math.max(0, Number(m[7]) - 1),
        col: m[8] ? Math.max(0, Number(m[8]) - 1) : 0,
      });
    }
    lastIdx = m.index + m[0].length;
  }
  if (lastIdx < line.length) {
    out.push({ text: line.slice(lastIdx) });
  }
  return out.length > 0 ? out : [{ text: line }];
}

export function evaluatePhase6ShellCommand(
  rawCmd: string,
  session: TerminalTabSession,
  files: WorkspaceFile[],
  commits: LocalGitCommit[],
  stdinText = ''
): {
  output: string[];
  exitCode: number;
  clear?: boolean;
  createFilePath?: string;
  deleteFileId?: string;
  commitMessage?: string;
  updatedEnv?: Record<string, string>;
} {
  // Interpolate $VAR from session envVars
  const interpolated = rawCmd.replace(/\$([A-Za-z_][A-Za-z0-9_]*)/g, (orig, key: string) =>
    Object.prototype.hasOwnProperty.call(session.envVars, key) ? session.envVars[key] : orig
  );
  const trimmed = interpolated.trim();

  if (trimmed === 'env' || trimmed === 'printenv') {
    const lines = Object.entries(session.envVars).map(([k, v]) => `${k}=${v}`);
    return { output: lines.length > 0 ? lines : ['(no custom env vars)'], exitCode: 0 };
  }

  if (trimmed.startsWith('export ') || trimmed.startsWith('set ')) {
    const body = trimmed.replace(/^(?:export|set)\s+/, '');
    const eq = body.indexOf('=');
    if (eq > 0) {
      const k = body.slice(0, eq).trim();
      const v = body.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
      return {
        output: [`Set ${k}=${v} in ${session.title}`],
        exitCode: 0,
        updatedEnv: { ...session.envVars, [k]: v },
      };
    }
    return { output: ['Usage: export KEY=VALUE'], exitCode: 1 };
  }

  if (trimmed.startsWith('echo ')) {
    return { output: [trimmed.slice(5)], exitCode: 0 };
  }

  if (trimmed === 'pwd') {
    return { output: [session.cwd], exitCode: 0 };
  }

  // Unwrap optional `wsl.exe -d <distro> -- ` prefix when running inside Deep WSL
  const unwrapped = trimmed.replace(/^wsl\.exe\s+-d\s+\S+\s+--\s+/, '');

  // Direct OS-aware Tier 1/2/3 execution matching `runners.toml`
  const runMatch = unwrapped.match(
    /^(?:run|node|py\s+-3|python3?|rustc|javac|ruby|php|dotnet-script|lua|perl|zig\s+run|kotlinc|dart\s+run|elixir|Rscript|runghc|bash|zsh|fish|sh|npx(?:\.cmd)?(?:\s+--yes)?\s+tsx|go\s+run|cargo\s+run\s+--|g(?:\+\+)?(?:\s+-std=c\+\+20)?|gcc|clang(?:\+\+)?(?:\s+-std=c\+\+20)?|pwsh(?:\s+-NoProfile)?(?:\s+-ExecutionPolicy\s+Bypass)?\s+-File|cmd\.exe\s+\/C|sqlite3\s+:memory:\s+"\.read|return\s+--validate-(?:json|yaml))\s+([^\s"]+)/
  );
  if (runMatch) {
    const targetPath = runMatch[1].replace(/^["']|["']$/g, '');
    const targetFile = files.find(
      (f) => f.path === targetPath || f.name === targetPath || f.path.endsWith(`/${targetPath}`)
    );
    if (!targetFile) {
      return { output: [`File not found: ${targetPath}`], exitCode: 1 };
    }
    const result = runCodeFileLocally(targetFile, stdinText);
    return { output: result.output, exitCode: result.exitCode };
  }

  const base = evaluateLocalShellCommand(unwrapped, files, commits);
  const failed = base.output.some(
    (l) => l.startsWith('Unknown command') || l.startsWith('File not found') || l.startsWith('Usage:')
  );
  return {
    output: base.output,
    exitCode: failed ? 1 : 0,
    clear: base.clear,
    createFilePath: base.createFilePath,
    deleteFileId: base.deleteFileId,
    commitMessage: base.commitMessage,
  };
}
