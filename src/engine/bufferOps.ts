import type {
  CursorPosition,
  EditorSettings,
  SearchMatch,
  SearchQuery,
  UndoTreeState,
} from '../types/editor';
import { getCommentPrefix } from './monochromeSyntax';

export function createUndoTree(initialContent: string, label = 'Initial buffer'): UndoTreeState {
  return {
    nodes: [
      {
        id: 0,
        parent: null,
        children: [],
        activeChild: 0,
        content: initialContent,
        label,
        timestamp: Date.now(),
        cursorOffset: 0,
      },
    ],
    currentId: 0,
  };
}

export function pushUndoState(
  tree: UndoTreeState,
  content: string,
  label: string,
  cursorOffset: number
): UndoTreeState {
  const current = tree.nodes[tree.currentId];
  if (current && current.content === content) {
    return tree;
  }
  const newId = tree.nodes.length;
  const newNode = {
    id: newId,
    parent: tree.currentId,
    children: [],
    activeChild: 0,
    content,
    label,
    timestamp: Date.now(),
    cursorOffset,
  };
  const nodes = tree.nodes.map((node) => {
    if (node.id === tree.currentId) {
      const nextChildren = [...node.children, newId];
      return {
        ...node,
        children: nextChildren,
        activeChild: nextChildren.length - 1,
      };
    }
    return node;
  });
  nodes.push(newNode);
  return { nodes, currentId: newId };
}

export function stepUndo(tree: UndoTreeState): UndoTreeState {
  const current = tree.nodes[tree.currentId];
  if (!current || current.parent === null) return tree;
  return { ...tree, currentId: current.parent };
}

export function stepRedo(tree: UndoTreeState, branchIndex?: number): UndoTreeState {
  const current = tree.nodes[tree.currentId];
  if (!current || current.children.length === 0) return tree;
  const idx =
    branchIndex !== undefined
      ? Math.max(0, Math.min(branchIndex, current.children.length - 1))
      : current.activeChild;
  const nextId = current.children[idx] ?? current.children[0];
  const nodes = tree.nodes.map((n) =>
    n.id === current.id ? { ...n, activeChild: idx } : n
  );
  return { nodes, currentId: nextId };
}

export function offsetToPosition(content: string, offset: number): CursorPosition {
  const clamped = Math.max(0, Math.min(offset, content.length));
  const prefix = content.slice(0, clamped);
  const lastNl = prefix.lastIndexOf('\n');
  const line = lastNl === -1 ? 0 : prefix.split('\n').length - 1;
  const lineSlice = lastNl === -1 ? prefix : prefix.slice(lastNl + 1);
  // JS string length is UTF-16 code units; Array.from measures Unicode scalar values (UTF-8 chars)
  const utf16Col = lineSlice.length;
  const col = Array.from(lineSlice).length;
  return { line, col, offset: clamped, utf16Col };
}

export function lineStartOffset(content: string, targetLine: number): number {
  if (targetLine <= 0) return 0;
  let line = 0;
  for (let i = 0; i < content.length; i++) {
    if (content[i] === '\n') {
      line += 1;
      if (line === targetLine) return i + 1;
    }
  }
  return content.length;
}

export function autoCloseChar(ch: string): string | null {
  switch (ch) {
    case '(':
      return ')';
    case '[':
      return ']';
    case '{':
      return '}';
    case '"':
      return '"';
    case "'":
      return "'";
    case '`':
      return '`';
    default:
      return null;
  }
}

export function computeAutoIndent(content: string, offset: number, tabSize: number, insertSpaces: boolean): string {
  const lineStart = content.lastIndexOf('\n', Math.max(0, offset - 1)) + 1;
  const currentLine = content.slice(lineStart, offset);
  const leading = currentLine.match(/^[ \t]*/)?.[0] ?? '';
  const trimmed = currentLine.trimEnd();
  const unit = insertSpaces ? ' '.repeat(tabSize) : '\t';
  if (trimmed.endsWith('{') || trimmed.endsWith('[') || trimmed.endsWith('(') || trimmed.endsWith(':')) {
    return leading + unit;
  }
  return leading;
}

export function toggleCommentSelection(
  content: string,
  selStart: number,
  selEnd: number,
  language: string
): { content: string; selStart: number; selEnd: number } {
  const prefix = getCommentPrefix(language);
  const lines = content.split('\n');
  const startLine = offsetToPosition(content, selStart).line;
  const endLine = offsetToPosition(content, selEnd).line;

  const targetIndices: number[] = [];
  for (let i = startLine; i <= endLine; i++) {
    targetIndices.push(i);
  }
  const allCommented = targetIndices.every((i) => lines[i].trimStart().startsWith(prefix));

  for (const i of targetIndices) {
    if (allCommented) {
      lines[i] = lines[i].replace(new RegExp(`^(\\s*)${escapeRegExp(prefix)}\\s?`), '$1');
    } else {
      lines[i] = lines[i].replace(/^(\s*)/, `$1${prefix} `);
    }
  }

  const nextContent = lines.join('\n');
  const nextStart = lineStartOffset(nextContent, startLine);
  const nextEnd = Math.min(nextContent.length, lineStartOffset(nextContent, endLine + 1));
  return { content: nextContent, selStart: nextStart, selEnd: nextEnd };
}

export function moveLines(
  content: string,
  selStart: number,
  selEnd: number,
  direction: -1 | 1
): { content: string; selStart: number; selEnd: number } {
  const lines = content.split('\n');
  const startLine = offsetToPosition(content, selStart).line;
  const endLine = offsetToPosition(content, selEnd).line;

  if (direction === -1 && startLine === 0) return { content, selStart, selEnd };
  if (direction === 1 && endLine >= lines.length - 1) return { content, selStart, selEnd };

  const block = lines.slice(startLine, endLine + 1);
  if (direction === -1) {
    const above = lines[startLine - 1];
    lines.splice(startLine - 1, block.length + 1, ...block, above);
    const next = lines.join('\n');
    const newStart = lineStartOffset(next, startLine - 1);
    return { content: next, selStart: newStart, selEnd: newStart };
  } else {
    const below = lines[endLine + 1];
    lines.splice(startLine, block.length + 1, below, ...block);
    const next = lines.join('\n');
    const newStart = lineStartOffset(next, startLine + 1);
    return { content: next, selStart: newStart, selEnd: newStart };
  }
}

export function duplicateLines(
  content: string,
  selStart: number,
  selEnd: number
): { content: string; selStart: number; selEnd: number } {
  const lines = content.split('\n');
  const startLine = offsetToPosition(content, selStart).line;
  const endLine = offsetToPosition(content, selEnd).line;
  const block = lines.slice(startLine, endLine + 1);
  lines.splice(endLine + 1, 0, ...block);
  const next = lines.join('\n');
  const newStart = lineStartOffset(next, endLine + 1);
  return { content: next, selStart: newStart, selEnd: newStart };
}

export function deleteLines(
  content: string,
  selStart: number,
  selEnd: number
): { content: string; selStart: number; selEnd: number } {
  const lines = content.split('\n');
  const startLine = offsetToPosition(content, selStart).line;
  const endLine = offsetToPosition(content, selEnd).line;
  lines.splice(startLine, endLine - startLine + 1);
  if (lines.length === 0) lines.push('');
  const next = lines.join('\n');
  const newStart = lineStartOffset(next, Math.min(startLine, lines.length - 1));
  return { content: next, selStart: newStart, selEnd: newStart };
}

export function expandSnippet(
  content: string,
  offset: number,
  language: string
): { content: string; cursor: number } | null {
  const lineStart = content.lastIndexOf('\n', Math.max(0, offset - 1)) + 1;
  const before = content.slice(lineStart, offset);
  const indent = before.match(/^[ \t]*/)?.[0] ?? '';
  const word = before.trim();

  const snippets: Record<string, Record<string, string>> = {
    rust: {
      fn: `fn name() -> Result<(), Error> {\n${indent}    todo!()\n${indent}}`,
      struct: `#[derive(Debug, Clone)]\npub struct Name {\n${indent}    pub field: String,\n${indent}}`,
      test: `#[test]\n${indent}fn test_case() {\n${indent}    assert!(true);\n${indent}}`,
      impl: `impl Name {\n${indent}    pub fn new() -> Self {\n${indent}        Self {}\n${indent}    }\n${indent}}`,
    },
    typescript: {
      fn: `export function name(): void {\n${indent}  \n${indent}}`,
      iface: `export interface Name {\n${indent}  id: string;\n${indent}}`,
    },
  };

  const expansion = snippets[language]?.[word];
  if (!expansion) return null;

  const replaceStart = offset - word.length;
  const next = content.slice(0, replaceStart) + expansion + content.slice(offset);
  return { content: next, cursor: replaceStart + expansion.length };
}

export function escapeRegExp(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function buildSearchRegex(query: SearchQuery): RegExp | null {
  if (!query.pattern) return null;
  try {
    let source = query.isRegex ? query.pattern : escapeRegExp(query.pattern);
    if (query.wholeWord) {
      source = `\\b(?:${source})\\b`;
    }
    const flags = query.caseSensitive ? 'gm' : 'gim';
    return new RegExp(source, flags);
  } catch {
    return null;
  }
}

export function findMatchesInContent(content: string, query: SearchQuery, max = 2000): SearchMatch[] {
  const re = buildSearchRegex(query);
  if (!re) return [];

  const matches: SearchMatch[] = [];
  const lineStarts: number[] = [0];
  for (let i = 0; i < content.length; i++) {
    if (content[i] === '\n') lineStarts.push(i + 1);
  }

  const findLine = (offset: number): number => {
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (lineStarts[mid] <= offset) lo = mid + 1;
      else hi = mid - 1;
    }
    return Math.max(0, hi);
  };

  let m: RegExpExecArray | null;
  while ((m = re.exec(content)) !== null) {
    if (m[0].length === 0) {
      re.lastIndex += 1;
      continue;
    }
    const line = findLine(m.index);
    const lStart = lineStarts[line];
    const lEnd = line + 1 < lineStarts.length ? lineStarts[line + 1] - 1 : content.length;
    matches.push({
      line,
      col: m.index - lStart,
      startOffset: m.index,
      endOffset: m.index + m[0].length,
      length: m[0].length,
      lineText: content.slice(lStart, lEnd),
    });
    if (matches.length >= max) break;
  }

  return matches;
}

export function fuzzyScore(query: string, candidate: string): number {
  const q = query.trim().toLowerCase();
  if (!q) return 1;
  const c = candidate.toLowerCase();
  let qi = 0;
  let score = 0;
  let consecutive = 0;

  for (let ci = 0; ci < c.length && qi < q.length; ci++) {
    if (c[ci] === q[qi]) {
      qi += 1;
      consecutive += 1;
      score += 10 + consecutive * 4 + (ci === 0 || c[ci - 1] === '/' || c[ci - 1] === '_' ? 8 : 0);
    } else {
      consecutive = 0;
    }
  }
  return qi === q.length ? score - c.length * 0.1 : -1;
}

/**
 * Strips single-line (`//`), block (`/* ... *\/`), and trailing commas so JSONC
 * settings parse cleanly without external dependencies.
 */
export function parseJsonc<T>(raw: string): { value: T | null; error: string | null } {
  try {
    let out = '';
    let inStr = false;
    let i = 0;
    while (i < raw.length) {
      const ch = raw[i];
      if (inStr) {
        out += ch;
        if (ch === '\\' && i + 1 < raw.length) {
          out += raw[i + 1];
          i += 2;
          continue;
        }
        if (ch === '"') inStr = false;
        i += 1;
        continue;
      }
      if (ch === '"') {
        inStr = true;
        out += ch;
        i += 1;
        continue;
      }
      if (ch === '/' && raw[i + 1] === '/') {
        while (i < raw.length && raw[i] !== '\n') i += 1;
        continue;
      }
      if (ch === '/' && raw[i + 1] === '*') {
        i += 2;
        while (i < raw.length && !(raw[i] === '*' && raw[i + 1] === '/')) i += 1;
        i += 2;
        continue;
      }
      out += ch;
      i += 1;
    }
    const noTrailingCommas = out.replace(/,\s*([}\]])/g, '$1');
    return { value: JSON.parse(noTrailingCommas) as T, error: null };
  } catch (err) {
    return {
      value: null,
      error: err instanceof Error ? err.message : 'Invalid JSONC syntax',
    };
  }
}

export function formatSettingsAsJsonc(settings: EditorSettings): string {
  return `// return — 100% Local Settings (JSONC)\n// Stored strictly on your device. Telemetry is disabled by design.\n${JSON.stringify(
    settings,
    null,
    2
  )}\n`;
}
