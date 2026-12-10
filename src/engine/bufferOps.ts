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
  const startPos = offsetToPosition(content, selStart);
  const effectiveEnd =
    selEnd > selStart && content[selEnd - 1] === '\n' ? selEnd - 1 : selEnd;
  const endPos = offsetToPosition(content, effectiveEnd);
  const startLine = startPos.line;
  const endLine = endPos.line;

  const nonEmptyIndices: number[] = [];
  for (let i = startLine; i <= endLine; i++) {
    if (lines[i].trim().length > 0 || startLine === endLine) {
      nonEmptyIndices.push(i);
    }
  }
  const allCommented =
    nonEmptyIndices.length > 0 &&
    nonEmptyIndices.every((i) => lines[i].trimStart().startsWith(prefix));

  let minIndent = Infinity;
  if (!allCommented) {
    for (const i of nonEmptyIndices) {
      const m = lines[i].match(/^[ \t]*/);
      minIndent = Math.min(minIndent, m ? m[0].length : 0);
    }
    if (!Number.isFinite(minIndent)) minIndent = 0;
  }

  let startDelta = 0;
  let totalDelta = 0;

  for (const i of nonEmptyIndices) {
    const before = lines[i];
    if (allCommented) {
      lines[i] = before.replace(new RegExp(`^([ \\t]*)${escapeRegExp(prefix)} ?`), '$1');
    } else {
      lines[i] = `${before.slice(0, minIndent)}${prefix} ${before.slice(minIndent)}`;
    }
    const diff = lines[i].length - before.length;
    if (i === startLine) startDelta = diff;
    totalDelta += diff;
  }

  const nextContent = lines.join('\n');
  if (selStart === selEnd) {
    const nextPos = Math.max(lineStartOffset(nextContent, startLine), selStart + startDelta);
    return { content: nextContent, selStart: nextPos, selEnd: nextPos };
  }
  return {
    content: nextContent,
    selStart: Math.max(0, selStart + startDelta),
    selEnd: Math.max(0, selEnd + totalDelta),
  };
}

export function toggleBlockComment(
  content: string,
  selStart: number,
  selEnd: number,
  language: string
): { content: string; selStart: number; selEnd: number } {
  const [open, close] =
    language === 'python'
      ? ['"""', '"""']
      : language === 'markdown'
        ? ['<!-- ', ' -->']
        : ['/* ', ' */'];

  const selected = content.slice(selStart, selEnd);
  if (selected.startsWith(open.trim()) && selected.endsWith(close.trim())) {
    const inner = selected
      .replace(new RegExp(`^${escapeRegExp(open.trim())} ?`), '')
      .replace(new RegExp(` ?${escapeRegExp(close.trim())}$`), '');
    const next = content.slice(0, selStart) + inner + content.slice(selEnd);
    return { content: next, selStart, selEnd: selStart + inner.length };
  }

  const wrapped = `${open}${selected}${close}`;
  const next = content.slice(0, selStart) + wrapped + content.slice(selEnd);
  if (selStart === selEnd) {
    const caret = selStart + open.length;
    return { content: next, selStart: caret, selEnd: caret };
  }
  return { content: next, selStart, selEnd: selStart + wrapped.length };
}

export function indentLines(
  content: string,
  selStart: number,
  selEnd: number,
  tabSize: number,
  insertSpaces: boolean
): { content: string; selStart: number; selEnd: number } {
  const unit = insertSpaces ? ' '.repeat(tabSize) : '\t';
  const lines = content.split('\n');
  const startLine = offsetToPosition(content, selStart).line;
  const effectiveEnd =
    selEnd > selStart && content[selEnd - 1] === '\n' ? selEnd - 1 : selEnd;
  const endLine = offsetToPosition(content, effectiveEnd).line;

  let addedTotal = 0;
  for (let i = startLine; i <= endLine; i++) {
    lines[i] = unit + lines[i];
    addedTotal += unit.length;
  }
  return {
    content: lines.join('\n'),
    selStart: selStart + unit.length,
    selEnd: selEnd + addedTotal,
  };
}

export function outdentLines(
  content: string,
  selStart: number,
  selEnd: number,
  tabSize: number,
  insertSpaces: boolean
): { content: string; selStart: number; selEnd: number } {
  const lines = content.split('\n');
  const startLine = offsetToPosition(content, selStart).line;
  const effectiveEnd =
    selEnd > selStart && content[selEnd - 1] === '\n' ? selEnd - 1 : selEnd;
  const endLine = offsetToPosition(content, effectiveEnd).line;

  let firstRemoved = 0;
  let totalRemoved = 0;
  const spaceRe = new RegExp(`^ {1,${tabSize}}`);

  for (let i = startLine; i <= endLine; i++) {
    let removed = 0;
    if (lines[i].startsWith('\t')) {
      lines[i] = lines[i].slice(1);
      removed = 1;
    } else if (insertSpaces || lines[i].startsWith(' ')) {
      const m = lines[i].match(spaceRe);
      if (m) {
        lines[i] = lines[i].slice(m[0].length);
        removed = m[0].length;
      }
    }
    if (i === startLine) firstRemoved = removed;
    totalRemoved += removed;
  }

  const nextContent = lines.join('\n');
  const nextStart = Math.max(lineStartOffset(nextContent, startLine), selStart - firstRemoved);
  const nextEnd = Math.max(nextStart, selEnd - totalRemoved);
  return { content: nextContent, selStart: nextStart, selEnd: nextEnd };
}

export function moveLines(
  content: string,
  selStart: number,
  selEnd: number,
  direction: -1 | 1
): { content: string; selStart: number; selEnd: number } {
  const lines = content.split('\n');
  const startPos = offsetToPosition(content, selStart);
  const effectiveEnd =
    selEnd > selStart && content[selEnd - 1] === '\n' ? selEnd - 1 : selEnd;
  const endPos = offsetToPosition(content, effectiveEnd);
  const startLine = startPos.line;
  const endLine = endPos.line;

  if (direction === -1 && startLine === 0) return { content, selStart, selEnd };
  if (direction === 1 && endLine >= lines.length - 1) return { content, selStart, selEnd };

  const block = lines.slice(startLine, endLine + 1);
  if (direction === -1) {
    const above = lines[startLine - 1];
    lines.splice(startLine - 1, block.length + 1, ...block, above);
    const next = lines.join('\n');
    const shift = -(above.length + 1);
    return {
      content: next,
      selStart: Math.max(0, selStart + shift),
      selEnd: Math.max(0, selEnd + shift),
    };
  } else {
    const below = lines[endLine + 1];
    lines.splice(startLine, block.length + 1, below, ...block);
    const next = lines.join('\n');
    const shift = below.length + 1;
    return {
      content: next,
      selStart: Math.min(next.length, selStart + shift),
      selEnd: Math.min(next.length, selEnd + shift),
    };
  }
}

export function duplicateLines(
  content: string,
  selStart: number,
  selEnd: number,
  direction: 'up' | 'down' = 'down'
): { content: string; selStart: number; selEnd: number } {
  const lines = content.split('\n');
  const startLine = offsetToPosition(content, selStart).line;
  const effectiveEnd =
    selEnd > selStart && content[selEnd - 1] === '\n' ? selEnd - 1 : selEnd;
  const endLine = offsetToPosition(content, effectiveEnd).line;
  const block = lines.slice(startLine, endLine + 1);
  const insertedTextLen = block.join('\n').length + 1;

  lines.splice(endLine + 1, 0, ...block);
  const next = lines.join('\n');

  if (direction === 'up') {
    return { content: next, selStart, selEnd };
  }
  return {
    content: next,
    selStart: Math.min(next.length, selStart + insertedTextLen),
    selEnd: Math.min(next.length, selEnd + insertedTextLen),
  };
}

export function deleteLines(
  content: string,
  selStart: number,
  selEnd: number
): { content: string; selStart: number; selEnd: number } {
  const lines = content.split('\n');
  const startPos = offsetToPosition(content, selStart);
  const effectiveEnd =
    selEnd > selStart && content[selEnd - 1] === '\n' ? selEnd - 1 : selEnd;
  const endLine = offsetToPosition(content, effectiveEnd).line;
  lines.splice(startPos.line, endLine - startPos.line + 1);
  if (lines.length === 0) lines.push('');
  const next = lines.join('\n');
  const targetLine = Math.min(startPos.line, lines.length - 1);
  const targetCol = Math.min(startPos.utf16Col, lines[targetLine].length);
  const newStart = lineStartOffset(next, targetLine) + targetCol;
  return { content: next, selStart: newStart, selEnd: newStart };
}

export function insertLineRelative(
  content: string,
  offset: number,
  direction: 'above' | 'below',
  tabSize: number,
  insertSpaces: boolean
): { content: string; selStart: number; selEnd: number } {
  const lineStart = content.lastIndexOf('\n', Math.max(0, offset - 1)) + 1;
  const rawEnd = content.indexOf('\n', offset);
  const lineEnd = rawEnd === -1 ? content.length : rawEnd;
  const currentLine = content.slice(lineStart, lineEnd);
  const leading = currentLine.match(/^[ \t]*/)?.[0] ?? '';

  if (direction === 'above') {
    const inserted = `${leading}\n`;
    const next = content.slice(0, lineStart) + inserted + content.slice(lineStart);
    const caret = lineStart + leading.length;
    return { content: next, selStart: caret, selEnd: caret };
  }

  const nextIndent = computeAutoIndent(content, lineEnd, tabSize, insertSpaces);
  const inserted = `\n${nextIndent}`;
  const next = content.slice(0, lineEnd) + inserted + content.slice(lineEnd);
  const caret = lineEnd + inserted.length;
  return { content: next, selStart: caret, selEnd: caret };
}

export function selectLineRange(
  content: string,
  selStart: number,
  selEnd: number
): { selStart: number; selEnd: number } {
  const startLineStart = content.lastIndexOf('\n', Math.max(0, selStart - 1)) + 1;
  const scanFrom = selEnd > selStart && content[selEnd - 1] === '\n' ? selEnd : selEnd;
  const nextNl = content.indexOf('\n', scanFrom);
  const nextEnd = nextNl === -1 ? content.length : nextNl + 1;
  return { selStart: startLineStart, selEnd: nextEnd };
}

export function computeSmartHomeOffset(content: string, offset: number): number {
  const lineStart = content.lastIndexOf('\n', Math.max(0, offset - 1)) + 1;
  const rawEnd = content.indexOf('\n', offset);
  const lineEnd = rawEnd === -1 ? content.length : rawEnd;
  const lineText = content.slice(lineStart, lineEnd);
  const firstNonWs = lineText.search(/\S/);
  if (firstNonWs === -1) return lineStart;
  const indentOffset = lineStart + firstNonWs;
  return offset === indentOffset ? lineStart : indentOffset;
}

export function joinLines(
  content: string,
  selStart: number,
  selEnd: number
): { content: string; selStart: number; selEnd: number } {
  const lines = content.split('\n');
  const startLine = offsetToPosition(content, selStart).line;
  const endLine = offsetToPosition(content, selEnd).line;
  const targetEnd = startLine === endLine ? Math.min(lines.length - 1, startLine + 1) : endLine;
  if (targetEnd <= startLine) return { content, selStart, selEnd };

  const joined = lines
    .slice(startLine, targetEnd + 1)
    .map((l, idx) => (idx === 0 ? l.trimEnd() : l.trim()))
    .filter((l, idx) => idx === 0 || l.length > 0)
    .join(' ');
  lines.splice(startLine, targetEnd - startLine + 1, joined);
  const next = lines.join('\n');
  const pos = lineStartOffset(next, startLine) + joined.length;
  return { content: next, selStart: pos, selEnd: pos };
}

export function sortSelectedLines(
  content: string,
  selStart: number,
  selEnd: number,
  ascending: boolean
): { content: string; selStart: number; selEnd: number } {
  const lines = content.split('\n');
  const startLine = selStart === selEnd ? 0 : offsetToPosition(content, selStart).line;
  const effectiveEnd =
    selEnd > selStart && content[selEnd - 1] === '\n' ? selEnd - 1 : selEnd;
  const endLine = selStart === selEnd ? lines.length - 1 : offsetToPosition(content, effectiveEnd).line;
  const slice = lines.slice(startLine, endLine + 1);
  slice.sort((a, b) => (ascending ? a.localeCompare(b) : b.localeCompare(a)));
  lines.splice(startLine, endLine - startLine + 1, ...slice);
  const next = lines.join('\n');
  const nextStart = lineStartOffset(next, startLine);
  const nextEnd = Math.min(next.length, lineStartOffset(next, endLine + 1));
  return { content: next, selStart: nextStart, selEnd: nextEnd };
}

export function transformSelectionCase(
  content: string,
  selStart: number,
  selEnd: number,
  mode: 'upper' | 'lower' | 'title'
): { content: string; selStart: number; selEnd: number } {
  let start = selStart;
  let end = selEnd;
  if (start === end) {
    while (start > 0 && /[A-Za-z0-9_]/.test(content[start - 1])) start -= 1;
    while (end < content.length && /[A-Za-z0-9_]/.test(content[end])) end += 1;
  }
  if (start === end) return { content, selStart, selEnd };
  const raw = content.slice(start, end);
  const transformed =
    mode === 'upper'
      ? raw.toUpperCase()
      : mode === 'lower'
        ? raw.toLowerCase()
        : raw.replace(/\b\w/g, (ch) => ch.toUpperCase());
  const next = content.slice(0, start) + transformed + content.slice(end);
  return { content: next, selStart: start, selEnd: start + transformed.length };
}

export function expandSelectionRange(
  content: string,
  selStart: number,
  selEnd: number
): { selStart: number; selEnd: number } {
  // 1. Expand to word
  let wStart = selStart;
  let wEnd = selEnd;
  while (wStart > 0 && /[A-Za-z0-9_]/.test(content[wStart - 1])) wStart -= 1;
  while (wEnd < content.length && /[A-Za-z0-9_]/.test(content[wEnd])) wEnd += 1;
  if (wStart < selStart || wEnd > selEnd) {
    return { selStart: wStart, selEnd: wEnd };
  }

  // 2. Expand to enclosing quotes or brackets
  const pairs: Array<[string, string]> = [
    ['"', '"'],
    ["'", "'"],
    ['`', '`'],
    ['(', ')'],
    ['[', ']'],
    ['{', '}'],
  ];
  for (const [open, close] of pairs) {
    let left = selStart - 1;
    let depth = 0;
    while (left >= 0) {
      if (open !== close && content[left] === close) depth += 1;
      else if (content[left] === open) {
        if (depth === 0) break;
        depth -= 1;
      }
      left -= 1;
    }
    if (left >= 0) {
      let right = selEnd;
      depth = 0;
      while (right < content.length) {
        if (open !== close && content[right] === open) depth += 1;
        else if (content[right] === close) {
          if (depth === 0) break;
          depth -= 1;
        }
        right += 1;
      }
      if (right < content.length) {
        // First expand to inside delimiters, then include delimiters
        if (left + 1 < selStart || right > selEnd) {
          return { selStart: left + 1, selEnd: right };
        }
        if (left < selStart || right + 1 > selEnd) {
          return { selStart: left, selEnd: right + 1 };
        }
      }
    }
  }

  // 3. Expand to whole line, then whole document
  const lineStart = content.lastIndexOf('\n', Math.max(0, selStart - 1)) + 1;
  const rawLineEnd = content.indexOf('\n', selEnd);
  const lineEnd = rawLineEnd === -1 ? content.length : rawLineEnd;
  if (lineStart < selStart || lineEnd > selEnd) {
    return { selStart: lineStart, selEnd: lineEnd };
  }
  return { selStart: 0, selEnd: content.length };
}

export function matchGlobPattern(filePath: string, rawPattern: string): boolean {
  const trimmed = rawPattern.trim();
  if (!trimmed) return true;
  const patterns = trimmed
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (patterns.length === 0) return true;

  return patterns.some((pat) => {
    const escaped = pat
      .replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replace(/\*\*/g, '.__DBLSTAR__.')
      .replace(/\*/g, '[^/]*')
      .replace(/\.__DBLSTAR__\./g, '.*')
      .replace(/\?/g, '.');
    const re = new RegExp(`(^|/)${escaped}$`, 'i');
    return re.test(filePath) || filePath.toLowerCase().includes(pat.toLowerCase());
  });
}

export function applyPreserveCase(matched: string, replacement: string): string {
  if (!matched || !replacement) return replacement;
  const letters = matched.replace(/[^A-Za-z]/g, '');
  if (!letters) return replacement;
  if (letters === letters.toUpperCase()) return replacement.toUpperCase();
  if (letters === letters.toLowerCase()) return replacement.toLowerCase();
  if (
    letters[0] === letters[0].toUpperCase() &&
    letters.slice(1) === letters.slice(1).toLowerCase()
  ) {
    return replacement[0].toUpperCase() + replacement.slice(1).toLowerCase();
  }
  return replacement;
}

export function replaceInContent(
  content: string,
  query: SearchQuery,
  replacement: string
): { content: string; count: number } {
  const re = buildSearchRegex(query);
  if (!re) return { content, count: 0 };
  let count = 0;
  const next = content.replace(re, (...args) => {
    count += 1;
    const matchStr = args[0] as string;
    let resolved = replacement;
    if (query.isRegex) {
      // Support standard $1, $2 regex capture groups like VS Code
      const captures = args.slice(1, -2) as string[];
      resolved = replacement.replace(/\$(\d+|&)/g, (_, token: string) => {
        if (token === '&') return matchStr;
        const idx = parseInt(token, 10) - 1;
        return captures[idx] ?? '';
      });
    }
    return query.preserveCase ? applyPreserveCase(matchStr, resolved) : resolved;
  });
  return { content: next, count };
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
      struct: `#[derive(Debug, Clone)]\n${indent}pub struct Name {\n${indent}    pub field: String,\n${indent}}`,
      test: `#[test]\n${indent}fn test_case() {\n${indent}    assert!(true);\n${indent}}`,
      impl: `impl Name {\n${indent}    pub fn new() -> Self {\n${indent}        Self {}\n${indent}    }\n${indent}}`,
      match: `match value {\n${indent}    Some(v) => v,\n${indent}    None => return,\n${indent}}`,
    },
    typescript: {
      fn: `export function name(): void {\n${indent}  \n${indent}}`,
      iface: `export interface Name {\n${indent}  id: string;\n${indent}}`,
      clg: `console.log()`,
    },
    javascript: {
      fn: `export function name() {\n${indent}  \n${indent}}`,
      clg: `console.log()`,
    },
    python: {
      def: `def name() -> None:\n${indent}    pass`,
      cls: `class Name:\n${indent}    def __init__(self) -> None:\n${indent}        pass`,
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
