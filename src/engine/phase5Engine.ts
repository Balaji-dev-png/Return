import type {
  MergeConflictBlock,
  SymbolLocation,
  TextEncoding,
  WorkspaceFile,
} from '../types/editor';
import { formatLocalDocument } from './intelligence';

export function trimTrailingWhitespace(content: string): {
  content: string;
  trimmedLines: number;
} {
  let trimmedLines = 0;
  const lines = content.split('\n').map((line) => {
    const cleaned = line.replace(/[ \t]+$/, '');
    if (cleaned.length !== line.length) trimmedLines += 1;
    return cleaned;
  });
  return { content: lines.join('\n'), trimmedLines };
}

export function detectBufferIndentation(content: string): {
  insertSpaces: boolean;
  tabSize: number;
} {
  let tabLines = 0;
  let spaceLines = 0;
  const diffCounts = new Map<number, number>();
  let prevSpaces = 0;
  const lines = content.split('\n');
  const limit = Math.min(lines.length, 600);

  for (let i = 0; i < limit; i++) {
    const line = lines[i];
    if (!line.trim()) continue;
    if (line.startsWith('\t')) {
      tabLines += 1;
      continue;
    }
    const m = /^ +/.exec(line);
    if (m) {
      spaceLines += 1;
      const n = m[0].length;
      const diff = Math.abs(n - prevSpaces);
      if (diff >= 2 && diff <= 8) {
        diffCounts.set(diff, (diffCounts.get(diff) ?? 0) + 1);
      }
      prevSpaces = n;
    } else {
      prevSpaces = 0;
    }
  }

  if (tabLines > spaceLines) {
    return { insertSpaces: false, tabSize: 4 };
  }

  let bestSize = 4;
  let bestScore = 0;
  for (const width of [2, 4, 8, 3, 6]) {
    const score = diffCounts.get(width) ?? 0;
    if (score > bestScore) {
      bestScore = score;
      bestSize = width;
    }
  }
  return { insertSpaces: true, tabSize: bestSize };
}

export function organizeImportsInContent(content: string, language: string): string {
  const lines = content.split('\n');
  const isImportLine = (line: string): boolean => {
    const t = line.trim();
    if (language === 'rust') return /^use\s+.+;$/.test(t);
    if (language === 'python') return /^(import|from)\s+/.test(t);
    if (language === 'typescript' || language === 'javascript') return /^import\s+/.test(t);
    if (language === 'c' || language === 'cpp') return /^#include\s+/.test(t);
    return false;
  };

  const imports: string[] = [];
  const rest: string[] = [];
  let inHeader = true;

  for (const line of lines) {
    if (inHeader && isImportLine(line)) {
      if (!imports.includes(line)) imports.push(line);
    } else if (inHeader && imports.length > 0 && line.trim() === '') {
      continue;
    } else {
      inHeader = false;
      rest.push(line);
    }
  }

  if (imports.length === 0) return content;
  imports.sort((a, b) => a.localeCompare(b));
  const joined = [...imports, '', ...rest].join('\n');
  return content.endsWith('\n') && !joined.endsWith('\n') ? `${joined}\n` : joined;
}

export function formatSelectionRange(
  content: string,
  selStart: number,
  selEnd: number,
  language: string,
  tabSize: number,
  insertSpaces: boolean
): { content: string; selStart: number; selEnd: number } {
  if (selStart === selEnd) {
    const formatted = formatLocalDocument(content, language, tabSize, insertSpaces);
    return { content: formatted, selStart: 0, selEnd: 0 };
  }
  const lineStart = content.lastIndexOf('\n', Math.max(0, selStart - 1)) + 1;
  const rawEnd = content.indexOf('\n', selEnd);
  const lineEnd = rawEnd === -1 ? content.length : rawEnd;
  const target = content.slice(lineStart, lineEnd);
  const formatted = formatLocalDocument(target, language, tabSize, insertSpaces).replace(/\n$/, '');
  const next = content.slice(0, lineStart) + formatted + content.slice(lineEnd);
  return { content: next, selStart: lineStart, selEnd: lineStart + formatted.length };
}

/**
 * Emmet abbreviation expansion for HTML, JSX, TSX, XML, and Markdown.
 * Supports `!`, `tag.class#id`, `>`, `+`, and `*N` multipliers (e.g. `ul.list>li*3`).
 */
export function expandEmmet(
  linePrefix: string,
  language: string,
  indentUnit: string,
  baseIndent: string
): { triggerLength: number; expanded: string; cursorOffset: number } | null {
  if (!['html', 'typescript', 'javascript', 'markdown', 'xml'].includes(language)) {
    return null;
  }
  const match = /([!a-zA-Z0-9_.#>*+-]+)$/.exec(linePrefix);
  if (!match) return null;
  const abbr = match[1];
  if (abbr === '!') {
    const html = [
      '<!DOCTYPE html>',
      '<html lang="en">',
      '<head>',
      `${indentUnit}<meta charset="UTF-8" />`,
      `${indentUnit}<meta name="viewport" content="width=device-width, initial-scale=1.0" />`,
      `${indentUnit}<title>Document</title>`,
      '</head>',
      '<body>',
      `${indentUnit}`,
      '</body>',
      '</html>',
    ]
      .map((l, idx) => (idx === 0 ? l : `${baseIndent}${l}`))
      .join('\n');
    return { triggerLength: 1, expanded: html, cursorOffset: html.indexOf('<body>') + 7 + baseIndent.length + indentUnit.length };
  }

  // Require at least one Emmet operator so normal words are never hijacked
  if (!/[.#>*+]/.test(abbr)) return null;
  if (/^\d/.test(abbr) || abbr.includes('..') || abbr.endsWith('.')) return null;

  const isJsx = language === 'typescript' || language === 'javascript';
  const classAttr = isJsx ? 'className' : 'class';

  const renderChain = (parts: string[], depth: number): string | null => {
    const head = parts[0];
    if (!head) return null;
    const siblings = head.split('+');
    const pad = baseIndent + indentUnit.repeat(depth);
    const out: string[] = [];

    for (let si = 0; si < siblings.length; si++) {
      const sib = siblings[si];
      if (!sib) return null;
      const multParts = sib.split('*');
      const rawTag = multParts[0];
      const count = multParts[1] ? Math.max(1, Math.min(20, Number(multParts[1]) || 1)) : 1;

      const tokens = rawTag.match(/([.#]?[a-zA-Z0-9_-]+)/g);
      if (!tokens) return null;

      let tag = 'div';
      let id = '';
      const classes: string[] = [];
      for (const tok of tokens) {
        if (tok.startsWith('#')) id = tok.slice(1);
        else if (tok.startsWith('.')) classes.push(tok.slice(1));
        else tag = tok;
      }

      let attrs = '';
      if (id) attrs += ` id="${id}"`;
      if (classes.length > 0) attrs += ` ${classAttr}="${classes.join(' ')}"`;

      const isLastSibling = si === siblings.length - 1;
      const child = isLastSibling && parts.length > 1 ? renderChain(parts.slice(1), depth + 1) : null;
      if (isLastSibling && parts.length > 1 && child === null) return null;

      for (let c = 0; c < count; c++) {
        if (child !== null) {
          out.push(`${pad}<${tag}${attrs}>\n${child}\n${pad}</${tag}>`);
        } else {
          out.push(`${pad}<${tag}${attrs}></${tag}>`);
        }
      }
    }
    return out.join('\n');
  };

  const chain = abbr.split('>');
  const expandedRaw = renderChain(chain, 0);
  if (!expandedRaw) return null;
  // Strip baseIndent on very first line since linePrefix already holds baseIndent
  const expanded = expandedRaw.startsWith(baseIndent)
    ? expandedRaw.slice(baseIndent.length)
    : expandedRaw;
  const firstClose = expanded.indexOf('></');
  const cursorOffset = firstClose >= 0 ? firstClose + 1 : expanded.length;
  return { triggerLength: abbr.length, expanded, cursorOffset };
}

export interface ExpandedSnippetResult {
  text: string;
  tabstops: Array<{ start: number; end: number }>;
}

const VSCODE_SNIPPETS: Record<string, Record<string, string>> = {
  rust: {
    fn: 'fn ${1:name}(${2:arg}: ${3:Type}) -> ${4:Result<()>} {\n    ${0:todo!()}\n}',
    pfn: 'pub fn ${1:name}(${2:arg}: ${3:Type}) -> ${4:Self} {\n    ${0:todo!()}\n}',
    struct: '#[derive(Debug, Clone)]\npub struct ${1:Name} {\n    pub ${2:field}: ${3:String},\n}\n$0',
    impl: 'impl ${1:Name} {\n    pub fn new() -> Self {\n        ${0:todo!()}\n    }\n}',
    test: '#[test]\nfn ${1:it_works}() {\n    assert_eq!(${2:left}, ${3:right});\n    $0\n}',
    hdr: '// $TM_FILENAME — created $CURRENT_YEAR\n// Line $TM_LINE_NUMBER\n$0',
  },
  typescript: {
    fn: 'export function ${1:name}(${2:param}: ${3:string}): ${4:void} {\n  $0\n}',
    afn: 'const ${1:name} = (${2:args}) => {\n  $0\n};',
    rfc: 'export const ${1:$TM_FILENAME_BASE}: React.FC = () => {\n  return <div>${2:Content}</div>;\n};\n$0',
    iface: 'export interface ${1:Name} {\n  ${2:id}: ${3:string};\n}\n$0',
    clg: 'console.log(${1:value});$0',
    hdr: '// $TM_FILENAME ($CURRENT_YEAR)\n$0',
  },
  javascript: {
    fn: 'function ${1:name}(${2:args}) {\n  $0\n}',
    clg: 'console.log(${1:value});$0',
  },
  python: {
    def: 'def ${1:name}(${2:arg}) -> ${3:None}:\n    ${0:pass}',
    cls: 'class ${1:Name}:\n    def __init__(self, ${2:value}):\n        self.${2:value} = ${2:value}\n        $0',
    main: 'if __name__ == "__main__":\n    ${0:main()}',
  },
  '*': {
    region: '// #region ${1:Section}\n$0\n// #endregion',
    todo: '// TODO($CURRENT_YEAR): ${1:describe task}$0',
  },
};

export function expandVsCodeSnippet(
  trigger: string,
  language: string,
  fileName: string,
  lineOneBased: number,
  indent: string
): ExpandedSnippetResult | null {
  const template =
    VSCODE_SNIPPETS[language]?.[trigger] ?? VSCODE_SNIPPETS['*']?.[trigger];
  if (!template) return null;

  const baseName = fileName.includes('.') ? fileName.slice(0, fileName.lastIndexOf('.')) : fileName;
  const year = String(new Date().getFullYear());
  const substituted = template
    .replace(/\$TM_FILENAME_BASE/g, baseName)
    .replace(/\$TM_FILENAME/g, fileName)
    .replace(/\$TM_LINE_NUMBER/g, String(lineOneBased))
    .replace(/\$CURRENT_YEAR/g, year)
    .split('\n')
    .map((l, idx) => (idx === 0 ? l : `${indent}${l}`))
    .join('\n');

  let out = '';
  const rawStops: Array<{ order: number; start: number; end: number }> = [];
  let i = 0;

  while (i < substituted.length) {
    if (substituted[i] === '$') {
      if (substituted[i + 1] === '{') {
        const close = substituted.indexOf('}', i + 2);
        if (close !== -1) {
          const body = substituted.slice(i + 2, close);
          const colon = body.indexOf(':');
          const order = Number(colon === -1 ? body : body.slice(0, colon));
          const placeholder = colon === -1 ? '' : body.slice(colon + 1);
          const start = out.length;
          out += placeholder;
          rawStops.push({ order: Number.isNaN(order) ? 99 : order, start, end: out.length });
          i = close + 1;
          continue;
        }
      } else if (/\d/.test(substituted[i + 1] ?? '')) {
        const order = Number(substituted[i + 1]);
        const start = out.length;
        rawStops.push({ order, start, end: start });
        i += 2;
        continue;
      }
    }
    out += substituted[i];
    i += 1;
  }

  rawStops.sort((a, b) => {
    if (a.order === 0 && b.order !== 0) return 1;
    if (b.order === 0 && a.order !== 0) return -1;
    return a.order - b.order;
  });

  return {
    text: out,
    tabstops: rawStops.map(({ start, end }) => ({ start, end })),
  };
}

/**
 * Linked Editing / Auto-Rename Tag for HTML/JSX/XML.
 * When the user modifies an opening tag `<oldTag...>` into `<newTag...>`,
 * mirrors the change to its matching closing `</oldTag>` tag automatically.
 */
export function syncLinkedHtmlTag(
  prevContent: string,
  nextContent: string,
  caretOffset: number
): string | null {
  const openStart = nextContent.lastIndexOf('<', Math.max(0, caretOffset - 1));
  if (openStart < 0 || nextContent[openStart + 1] === '/' || nextContent[openStart + 1] === '!') {
    return null;
  }
  const openEnd = nextContent.indexOf('>', openStart);
  if (openEnd === -1 || caretOffset > openEnd) return null;

  const newTagMatch = /^<([A-Za-z][A-Za-z0-9:-]*)/.exec(nextContent.slice(openStart, openEnd + 1));
  const oldTagMatch = /^<([A-Za-z][A-Za-z0-9:-]*)/.exec(prevContent.slice(openStart));
  if (!newTagMatch || !oldTagMatch) return null;
  const newTag = newTagMatch[1];
  const oldTag = oldTagMatch[1];
  if (newTag === oldTag) return null;
  // Caret must be inside the tag name itself
  if (caretOffset > openStart + 1 + newTag.length + 1) return null;

  // Find matching closing `</oldTag>` respecting nested `<oldTag>`
  let depth = 1;
  const scanRe = new RegExp(`<(\\/)?${oldTag}\\b[^>]*>`, 'g');
  scanRe.lastIndex = openEnd + 1;
  let m: RegExpExecArray | null;
  while ((m = scanRe.exec(nextContent)) !== null) {
    const isClose = Boolean(m[1]);
    const isSelfClose = m[0].endsWith('/>');
    if (isSelfClose) continue;
    depth += isClose ? -1 : 1;
    if (depth === 0) {
      const closeStart = m.index;
      const replaced = `</${newTag}>`;
      return (
        nextContent.slice(0, closeStart) +
        replaced +
        nextContent.slice(closeStart + m[0].length)
      );
    }
  }
  return null;
}

export interface InlineInlayHint {
  col: number;
  label: string;
}

export function extractInlayHintsForLine(line: string, language: string): InlineInlayHint[] {
  const hints: InlineInlayHint[] = [];
  if (language === 'rust') {
    const m = /^(\s*let\s+(?:mut\s+)?)([a-zA-Z_]\w*)\s*=\s*(.+);/.exec(line);
    if (m && !line.slice(0, line.indexOf('=')).includes(':')) {
      const expr = m[3].trim();
      let inferred = '';
      if (/^".*"$/.test(expr)) inferred = ': &str';
      else if (/^\d+$/.test(expr)) inferred = ': usize';
      else if (/^\d+\.\d+$/.test(expr)) inferred = ': f64';
      else if (expr === 'true' || expr === 'false') inferred = ': bool';
      else if (expr.startsWith('Rope::')) inferred = ': Rope';
      else if (expr.startsWith('Vec::') || expr.startsWith('vec!')) inferred = ': Vec<_>';
      else if (expr.startsWith('String::') || expr.endsWith('.to_string()')) inferred = ': String';
      if (inferred) {
        hints.push({ col: m[1].length + m[2].length, label: inferred });
      }
    }
  } else if (language === 'typescript' || language === 'javascript') {
    const m = /^(\s*(?:const|let)\s+)([a-zA-Z_]\w*)\s*=\s*(.+);?/.exec(line);
    if (m && !line.slice(0, line.indexOf('=')).includes(':')) {
      const expr = m[3].trim();
      let inferred = '';
      if (/^['"`].*['"`];?$/.test(expr)) inferred = ': string';
      else if (/^\d+;?$/.test(expr)) inferred = ': number';
      else if (/^(true|false);?$/.test(expr)) inferred = ': boolean';
      if (inferred) {
        hints.push({ col: m[1].length + m[2].length, label: inferred });
      }
    }
  }
  return hints;
}

export interface CodeLensItem {
  label: string;
  action: 'references' | 'peek' | 'run-test';
  symbol: string;
  line: number;
}

export function extractCodeLenses(
  lines: string[],
  allFiles: WorkspaceFile[]
): Map<number, CodeLensItem[]> {
  const map = new Map<number, CodeLensItem[]>();
  const declRe =
    /^\s*(?:pub\s+)?(?:async\s+)?(?:export\s+)?(?:fn|struct|trait|enum|class|function|interface|def)\s+([A-Za-z_][A-Za-z0-9_]*)/;

  for (let i = 0; i < lines.length && i < 600; i++) {
    const line = lines[i];
    const m = declRe.exec(line);
    if (!m) continue;
    const symbol = m[1];
    const escaped = symbol.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const symRe = new RegExp(`\\b${escaped}\\b`, 'g');
    let refCount = 0;
    for (const wf of allFiles) {
      if (wf.largeFileMode) continue;
      const matches = wf.content.match(symRe);
      if (matches) refCount += matches.length;
    }
    const items: CodeLensItem[] = [
      {
        label: `${refCount} ${refCount === 1 ? 'reference' : 'references'}`,
        action: 'references',
        symbol,
        line: i,
      },
      {
        label: 'Peek',
        action: 'peek',
        symbol,
        line: i,
      },
    ];
    if (i > 0 && lines[i - 1].trim().startsWith('#[test]')) {
      items.push({
        label: 'Run Test',
        action: 'run-test',
        symbol,
        line: i,
      });
    }
    map.set(i, items);
  }
  return map;
}

export interface ColorDecoratorMatch {
  start: number;
  end: number;
  value: string;
  hex: string;
}

export function extractColorDecorators(line: string): ColorDecoratorMatch[] {
  const out: ColorDecoratorMatch[] = [];
  const re = /#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line)) !== null) {
    const raw = m[0];
    const hex =
      raw.length === 4
        ? `#${raw[1]}${raw[1]}${raw[2]}${raw[2]}${raw[3]}${raw[3]}`
        : raw;
    out.push({ start: m.index, end: m.index + raw.length, value: raw, hex });
  }
  return out;
}

export function parseMergeConflicts(content: string): MergeConflictBlock[] {
  const lines = content.split('\n');
  const blocks: MergeConflictBlock[] = [];
  let i = 0;
  let idx = 0;

  while (i < lines.length) {
    if (lines[i].startsWith('<<<<<<<')) {
      const startLine = i;
      const currentLabel = lines[i].slice(7).trim() || 'HEAD';
      let sepLine = -1;
      let endLine = -1;
      for (let j = i + 1; j < lines.length; j++) {
        if (sepLine === -1 && lines[j].startsWith('=======')) {
          sepLine = j;
        } else if (sepLine !== -1 && lines[j].startsWith('>>>>>>>')) {
          endLine = j;
          break;
        }
      }
      if (sepLine !== -1 && endLine !== -1) {
        const incomingLabel = lines[endLine].slice(7).trim() || 'incoming';
        blocks.push({
          index: idx++,
          startLine,
          sepLine,
          endLine,
          currentLabel,
          incomingLabel,
          currentText: lines.slice(startLine + 1, sepLine).join('\n'),
          incomingText: lines.slice(sepLine + 1, endLine).join('\n'),
        });
        i = endLine + 1;
        continue;
      }
    }
    i += 1;
  }
  return blocks;
}

export function resolveMergeConflictBlock(
  content: string,
  block: MergeConflictBlock,
  choice: 'current' | 'incoming' | 'both'
): string {
  const lines = content.split('\n');
  const replacement =
    choice === 'current'
      ? block.currentText
      : choice === 'incoming'
        ? block.incomingText
        : `${block.currentText}\n${block.incomingText}`;
  const repLines = replacement ? replacement.split('\n') : [];
  lines.splice(block.startLine, block.endLine - block.startLine + 1, ...repLines);
  return lines.join('\n');
}

export function isImageFile(file: WorkspaceFile): boolean {
  if (file.mimeType?.startsWith('image/')) return true;
  return /\.(png|jpe?g|gif|webp|svg|bmp|ico)$/i.test(file.name);
}

export function computeHexDumpRows(
  content: string,
  binaryDataUrl?: string,
  maxRows = 512
): { totalBytes: number; rows: Array<{ offset: string; bytes: number[]; ascii: string }> } {
  let bytes: Uint8Array;
  if (binaryDataUrl && binaryDataUrl.includes(',')) {
    try {
      const b64 = binaryDataUrl.split(',')[1];
      const binStr = atob(b64);
      bytes = new Uint8Array(binStr.length);
      for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
    } catch {
      bytes = new TextEncoder().encode(content);
    }
  } else {
    bytes = new TextEncoder().encode(content);
  }

  const rows: Array<{ offset: string; bytes: number[]; ascii: string }> = [];
  const limit = Math.min(bytes.length, maxRows * 16);
  for (let off = 0; off < limit; off += 16) {
    const slice = Array.from(bytes.slice(off, Math.min(bytes.length, off + 16)));
    const ascii = slice.map((b) => (b >= 32 && b <= 126 ? String.fromCharCode(b) : '.')).join('');
    rows.push({
      offset: off.toString(16).padStart(8, '0'),
      bytes: slice,
      ascii,
    });
  }
  return { totalBytes: bytes.length, rows };
}

export function resolveSymbolKindJump(
  allFiles: WorkspaceFile[],
  word: string,
  kind: 'type' | 'implementation' | 'declaration'
): SymbolLocation | null {
  if (!word) return null;
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern =
    kind === 'type'
      ? new RegExp(`\\b(?:struct|enum|interface|type|class)\\s+${escaped}\\b`)
      : kind === 'implementation'
        ? new RegExp(`\\b(?:impl\\b[^\\n]*\\b${escaped}\\b|implements\\s+[^{]*\\b${escaped}\\b)`)
        : new RegExp(`\\b(?:pub\\s+)?(?:fn|struct|trait|enum|interface|class|function|const|let|def)\\s+${escaped}\\b`);

  for (const file of allFiles) {
    if (file.largeFileMode) continue;
    const lines = file.content.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const m = pattern.exec(lines[i]);
      if (m) {
        return {
          fileId: file.id,
          filePath: file.path,
          line: i,
          col: m.index,
          lineText: lines[i],
          symbol: word,
        };
      }
    }
  }
  return null;
}

export function formatWhitespaceOverlay(text: string): string {
  return text.replace(/ /g, '·').replace(/\t/g, '→   ');
}

export function reencodeDisplayInfo(encoding: TextEncoding): string {
  switch (encoding) {
    case 'UTF-8 BOM':
      return 'Reopened with UTF-8 BOM (EF BB BF)';
    case 'UTF-16 LE':
      return 'Reopened with UTF-16 LE';
    case 'UTF-16 BE':
      return 'Reopened with UTF-16 BE';
    case 'ISO-8859-1':
      return 'Reopened with ISO-8859-1 (Latin-1)';
    case 'Windows-1252':
      return 'Reopened with Windows-1252';
    default:
      return 'Reopened with UTF-8';
  }
}
