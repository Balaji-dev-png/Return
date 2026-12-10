import type { Diagnostic, FoldRegion, LanguageConfig, StyledToken, TokenKind } from '../types/editor';

const RUST_KEYWORDS = new Set([
  'as', 'async', 'await', 'break', 'const', 'continue', 'crate', 'dyn', 'else',
  'enum', 'extern', 'false', 'fn', 'for', 'if', 'impl', 'in', 'let', 'loop',
  'match', 'mod', 'move', 'mut', 'pub', 'ref', 'return', 'self', 'Self',
  'static', 'struct', 'super', 'trait', 'true', 'type', 'unsafe', 'use', 'where', 'while',
]);

const TS_KEYWORDS = new Set([
  'as', 'async', 'await', 'break', 'case', 'catch', 'class', 'const', 'continue',
  'default', 'delete', 'do', 'else', 'enum', 'export', 'extends', 'false', 'finally',
  'for', 'from', 'function', 'if', 'implements', 'import', 'in', 'instanceof',
  'interface', 'let', 'new', 'null', 'of', 'private', 'protected', 'public',
  'readonly', 'return', 'static', 'super', 'switch', 'this', 'throw', 'true',
  'try', 'type', 'typeof', 'undefined', 'var', 'void', 'while', 'yield',
]);

const PY_KEYWORDS = new Set([
  'and', 'as', 'assert', 'async', 'await', 'break', 'class', 'continue', 'def',
  'del', 'elif', 'else', 'except', 'False', 'finally', 'for', 'from', 'global',
  'if', 'import', 'in', 'is', 'lambda', 'None', 'nonlocal', 'not', 'or', 'pass',
  'raise', 'return', 'True', 'try', 'while', 'with', 'yield',
]);

export function detectLanguage(
  path: string,
  content: string,
  customLanguages: LanguageConfig[] = []
): string {
  const lower = path.toLowerCase();
  const ext = lower.includes('.') ? lower.split('.').pop() ?? '' : '';

  // 1. Check dynamically registered / custom languages first
  for (const lang of customLanguages) {
    if (ext && lang.extensions.some((e) => e.toLowerCase() === ext)) {
      return lang.id;
    }
  }

  // 2. Shebang check
  const firstLine = content.slice(0, 120).split(/\r?\n/)[0]?.trim() ?? '';
  if (firstLine.startsWith('#!')) {
    for (const lang of customLanguages) {
      if (lang.shebangs.some((s) => firstLine.includes(s))) return lang.id;
    }
    if (firstLine.includes('python')) return 'python';
    if (firstLine.includes('node') || firstLine.includes('deno')) return 'javascript';
    if (firstLine.includes('sh') || firstLine.includes('bash')) return 'shell';
  }

  // 3. Built-in extensions
  if (lower.endsWith('.rs')) return 'rust';
  if (lower.endsWith('.ts') || lower.endsWith('.tsx')) return 'typescript';
  if (lower.endsWith('.js') || lower.endsWith('.jsx') || lower.endsWith('.mjs')) return 'javascript';
  if (lower.endsWith('.json') || lower.endsWith('.jsonc')) return 'jsonc';
  if (lower.endsWith('.yaml') || lower.endsWith('.yml')) return 'yaml';
  if (lower.endsWith('.toml')) return 'toml';
  if (lower.endsWith('.py')) return 'python';
  if (lower.endsWith('.go')) return 'go';
  if (lower.endsWith('.md') || lower.endsWith('.markdown')) return 'markdown';
  if (lower.endsWith('.css')) return 'css';
  if (lower.endsWith('.editorconfig')) return 'ini';

  // 4. Content heuristics when extension is unknown
  const trimmed = content.trimStart();
  if (trimmed.startsWith('{') && trimmed.includes('":')) return 'jsonc';
  if (trimmed.includes('fn main()') || trimmed.includes('pub struct ')) return 'rust';
  if (trimmed.includes('export interface ') || trimmed.includes('export function ')) return 'typescript';
  if (/^def\s+\w+\(/.test(trimmed)) return 'python';

  return 'plaintext';
}

export function getCommentPrefix(language: string, customLanguages: LanguageConfig[] = []): string {
  const found = customLanguages.find((l) => l.id === language);
  if (found?.commentPrefix) return found.commentPrefix;
  switch (language) {
    case 'python':
    case 'toml':
    case 'shell':
    case 'ini':
      return '#';
    case 'markdown':
      return '>';
    default:
      return '//';
  }
}

function keywordsFor(language: string, customLanguages: LanguageConfig[] = []): Set<string> {
  const custom = customLanguages.find((l) => l.id === language);
  if (custom && custom.keywords.length > 0) return new Set(custom.keywords);
  if (language === 'rust') return RUST_KEYWORDS;
  if (language === 'typescript' || language === 'javascript') return TS_KEYWORDS;
  if (language === 'python') return PY_KEYWORDS;
  return new Set();
}

export function tokenizeLine(
  line: string,
  language: string,
  customLanguages: LanguageConfig[] = []
): StyledToken[] {
  if (!line) return [];
  if (language === 'plaintext') {
    return [{ text: line, kind: 'plain', start: 0, end: line.length }];
  }

  const tokens: StyledToken[] = [];
  const keywords = keywordsFor(language, customLanguages);
  const commentPrefix = getCommentPrefix(language, customLanguages);
  const hashComments = commentPrefix === '#';
  let i = 0;

  const push = (text: string, kind: TokenKind, start: number) => {
    if (text.length > 0) {
      tokens.push({ text, kind, start, end: start + text.length });
    }
  };

  while (i < line.length) {
    const ch = line[i];

    // Line comments
    if (
      (ch === '/' && line[i + 1] === '/') ||
      (hashComments && ch === '#')
    ) {
      push(line.slice(i), 'comment', i);
      break;
    }

    // Markdown headings
    if (language === 'markdown' && i === 0 && ch === '#') {
      push(line, 'keyword', 0);
      break;
    }

    // Strings
    if (ch === '"' || ch === '\'' || ch === '`') {
      const quote = ch;
      const start = i;
      i += 1;
      while (i < line.length) {
        if (line[i] === '\\' && i + 1 < line.length) {
          i += 2;
          continue;
        }
        if (line[i] === quote) {
          i += 1;
          break;
        }
        i += 1;
      }
      push(line.slice(start, i), 'string', start);
      continue;
    }

    // Numbers
    if (/[0-9]/.test(ch)) {
      const start = i;
      while (i < line.length && /[0-9a-fA-FxXoObB_.]/.test(line[i])) {
        i += 1;
      }
      push(line.slice(start, i), 'number', start);
      continue;
    }

    // Identifiers, keywords, types, functions, Rust macros
    if (/[A-Za-z_]/.test(ch)) {
      const start = i;
      while (i < line.length && /[A-Za-z0-9_]/.test(line[i])) {
        i += 1;
      }
      const word = line.slice(start, i);
      if (language === 'rust' && line[i] === '!') {
        i += 1;
        push(line.slice(start, i), 'macro', start);
      } else if (keywords.has(word)) {
        push(word, 'keyword', start);
      } else if (/^[A-Z][A-Za-z0-9_]*$/.test(word)) {
        push(word, 'type', start);
      } else if (line[i] === '(') {
        push(word, 'function', start);
      } else {
        push(word, 'plain', start);
      }
      continue;
    }

    // Operators & punctuation
    if (/[=+\-*/<>!&|^%?:]/.test(ch)) {
      const start = i;
      while (i < line.length && /[=+\-*/<>!&|^%?:]/.test(line[i])) {
        i += 1;
      }
      push(line.slice(start, i), 'operator', start);
      continue;
    }

    if (/[(){}[\],.;]/.test(ch)) {
      push(ch, 'punctuation', i);
      i += 1;
      continue;
    }

    // Whitespace / other
    const start = i;
    while (
      i < line.length &&
      !/[A-Za-z0-9_"'`/=+\-*/<>!&|^%?:(){}[\],.;#]/.test(line[i])
    ) {
      i += 1;
    }
    push(line.slice(start, i), 'plain', start);
  }

  return tokens;
}

export function extractFoldRegions(lines: string[], largeFileMode: boolean): FoldRegion[] {
  if (largeFileMode || lines.length > 20000) return [];
  const stack: Array<{ line: number; ch: string; label: string }> = [];
  const regionStack: Array<{ line: number; label: string }> = [];
  const byStart = new Map<number, FoldRegion>();

  const regionStartRe = /^\s*(?:\/\/|#|\/\*|<!--)\s*#?region\b(.*)$/i;
  const regionEndRe = /^\s*(?:\/\/|#|\/\*|<!--)\s*#?endregion\b/i;

  // 0. Explicit #region / #endregion markers
  for (let i = 0; i < lines.length; i++) {
    const startMatch = lines[i].match(regionStartRe);
    if (startMatch) {
      const label = startMatch[1]?.trim() || '#region';
      regionStack.push({ line: i, label: `#region ${label}`.trim() });
      continue;
    }
    if (regionEndRe.test(lines[i]) && regionStack.length > 0) {
      const top = regionStack.pop()!;
      if (i > top.line) {
        byStart.set(top.line, { startLine: top.line, endLine: i, label: top.label });
      }
    }
  }

  // 1. Bracket-delimited blocks ({...}, [...], (...))
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('#')) continue;
    if (trimmed.endsWith('{') || trimmed.endsWith('[') || trimmed.endsWith('(')) {
      stack.push({ line: i, ch: trimmed[trimmed.length - 1], label: trimmed });
    } else if (
      (trimmed.startsWith('}') || trimmed.startsWith(']') || trimmed.startsWith(')')) &&
      stack.length > 0
    ) {
      const top = stack.pop()!;
      if (i > top.line && !byStart.has(top.line)) {
        byStart.set(top.line, { startLine: top.line, endLine: i, label: top.label });
      }
    }
  }

  // 2. Indentation-based blocks (Python, YAML, TOML, Markdown, etc.)
  const indentOf = (s: string) => {
    let n = 0;
    for (const c of s) {
      if (c === ' ') n += 1;
      else if (c === '\t') n += 4;
      else break;
    }
    return n;
  };

  for (let i = 0; i < lines.length - 1; i++) {
    if (byStart.has(i)) continue;
    const trimmed = lines[i].trim();
    if (!trimmed) continue;
    const baseIndent = indentOf(lines[i]);
    let j = i + 1;
    let lastContentLine = i;
    while (j < lines.length) {
      const jt = lines[j].trim();
      if (!jt) {
        j += 1;
        continue;
      }
      if (indentOf(lines[j]) > baseIndent) {
        lastContentLine = j;
        j += 1;
      } else {
        break;
      }
    }
    if (lastContentLine > i + 1) {
      byStart.set(i, { startLine: i, endLine: lastContentLine, label: trimmed });
    }
  }

  return Array.from(byStart.values()).sort((a, b) => a.startLine - b.startLine);
}

/**
 * Compute nesting depth (1-based) of each fold region so "Fold Level 1..4"
 * matches VS Code's Ctrl+K Ctrl+1..4 behavior.
 */
export function computeFoldDepthMap(regions: FoldRegion[]): Map<number, number> {
  const depthMap = new Map<number, number>();
  for (const r of regions) {
    let depth = 1;
    for (const other of regions) {
      if (
        other.startLine < r.startLine &&
        other.endLine >= r.endLine
      ) {
        depth += 1;
      }
    }
    depthMap.set(r.startLine, depth);
  }
  return depthMap;
}

export function findStickyScope(
  lines: string[],
  topVisibleLine: number,
  largeFileMode: boolean
): { line: number; text: string } | null {
  if (largeFileMode || topVisibleLine <= 0) return null;
  const maxScan = Math.max(0, topVisibleLine - 250);
  const scopeRe = /^\s*(?:pub\s+)?(?:async\s+)?(?:fn|struct|enum|impl|trait|mod|export\s+(?:default\s+)?(?:function|class|interface)|function|class|def)\b/;
  let depth = 0;

  for (let i = Math.min(topVisibleLine, lines.length - 1); i >= maxScan; i--) {
    const t = lines[i].trim();
    if (t.startsWith('}')) depth += 1;
    if (t.endsWith('{')) {
      if (depth === 0 && i < topVisibleLine && scopeRe.test(lines[i])) {
        return { line: i, text: t };
      }
      if (depth > 0) depth -= 1;
    }
  }
  return null;
}

export function findMatchingBracket(text: string, cursorOffset: number): [number, number] | null {
  const pairs: Record<string, { target: string; dir: 1 | -1 }> = {
    '(': { target: ')', dir: 1 },
    '[': { target: ']', dir: 1 },
    '{': { target: '}', dir: 1 },
    ')': { target: '(', dir: -1 },
    ']': { target: '[', dir: -1 },
    '}': { target: '{', dir: -1 },
  };

  let idx = cursorOffset;
  if (!pairs[text[idx]] && cursorOffset > 0 && pairs[text[cursorOffset - 1]]) {
    idx = cursorOffset - 1;
  }
  const spec = pairs[text[idx]];
  if (!spec) return null;

  const openChar = text[idx];
  let depth = 0;
  const limit = Math.min(text.length, 50000);
  if (spec.dir === 1) {
    for (let i = idx + 1; i < limit; i++) {
      if (text[i] === openChar) depth += 1;
      else if (text[i] === spec.target) {
        if (depth === 0) return [idx, i];
        depth -= 1;
      }
    }
  } else {
    for (let i = idx - 1; i >= 0; i--) {
      if (text[i] === openChar) depth += 1;
      else if (text[i] === spec.target) {
        if (depth === 0) return [i, idx];
        depth -= 1;
      }
    }
  }
  return null;
}

/**
 * Lightweight local static checks (Phase 1 preview before Phase 2 LSP).
 * Surfaces genuine syntax/hygiene diagnostics in muted red (error) and muted amber (warning).
 */
export function computeLocalDiagnostics(
  content: string,
  language: string,
  largeFileMode: boolean
): Diagnostic[] {
  if (largeFileMode || content.length > 200_000) return [];
  const diagnostics: Diagnostic[] = [];
  const lines = content.split(/\r?\n/);

  // Bracket balance check
  const openStack: Array<{ ch: string; line: number; col: number }> = [];
  const closers: Record<string, string> = { ')': '(', ']': '[', '}': '{' };

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const line = lines[lineIdx];
    const trimmed = line.trim();

    if (/TODO|FIXME/.test(line) && (trimmed.startsWith('//') || trimmed.startsWith('#'))) {
      diagnostics.push({
        line: lineIdx,
        col: line.indexOf('TODO') !== -1 ? line.indexOf('TODO') : line.indexOf('FIXME'),
        severity: 'warning',
        message: 'Unresolved task marker in comment',
        source: 'local-check',
      });
    }

    if (language === 'rust' && /\bunwrap\(\)/.test(line) && !trimmed.startsWith('//')) {
      diagnostics.push({
        line: lineIdx,
        col: line.indexOf('unwrap()'),
        severity: 'warning',
        message: 'Direct unwrap() may panic; prefer explicit error propagation (?)',
        source: 'rust-lint',
      });
    }

    let inStr: string | null = null;
    for (let c = 0; c < line.length; c++) {
      const ch = line[c];
      if (!inStr && ch === '/' && line[c + 1] === '/') break;
      if (inStr) {
        if (ch === '\\') {
          c += 1;
          continue;
        }
        if (ch === inStr) inStr = null;
        continue;
      }
      if (ch === '"' || ch === '`') {
        inStr = ch;
        continue;
      }
      if (ch === '(' || ch === '[' || ch === '{') {
        openStack.push({ ch, line: lineIdx, col: c });
      } else if (closers[ch]) {
        const last = openStack[openStack.length - 1];
        if (!last || last.ch !== closers[ch]) {
          diagnostics.push({
            line: lineIdx,
            col: c,
            severity: 'error',
            message: `Unmatched closing delimiter '${ch}'`,
            source: 'syntax',
          });
        } else {
          openStack.pop();
        }
      }
    }
  }

  for (const unclosed of openStack.slice(0, 3)) {
    diagnostics.push({
      line: unclosed.line,
      col: unclosed.col,
      severity: 'error',
      message: `Unclosed delimiter '${unclosed.ch}'`,
      source: 'syntax',
    });
  }

  return diagnostics;
}
