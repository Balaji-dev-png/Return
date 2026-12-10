import type {
  CodeActionItem,
  CompletionItem,
  Diagnostic,
  HoverInfo,
  LanguageConfig,
  SignatureHelpInfo,
  SymbolLocation,
  WorkspaceFile,
} from '../types/editor';
import { escapeRegExp, offsetToPosition, parseJsonc } from './bufferOps';

export interface IndexedSymbol {
  name: string;
  kind: 'fn' | 'struct' | 'trait' | 'var';
  signature: string;
  parameters: string[];
  documentation?: string;
  fileId: string;
  filePath: string;
  line: number;
  col: number;
}

/**
 * Extracts local definitions (functions, structs, enums, traits, interfaces, classes,
 * constants) and leading doc comments across all workspace files.
 */
export function indexWorkspaceSymbols(files: WorkspaceFile[]): IndexedSymbol[] {
  const symbols: IndexedSymbol[] = [];

  for (const file of files) {
    if (file.largeFileMode) continue;
    const lines = file.content.split('\n');

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const trimmed = line.trim();

      const extractDocs = (): string | undefined => {
        const docs: string[] = [];
        for (let d = i - 1; d >= Math.max(0, i - 6); d--) {
          const dt = lines[d].trim();
          if (dt.startsWith('///') || dt.startsWith('//') || dt.startsWith('#')) {
            docs.unshift(dt.replace(/^(\/\/\/|\/\/|#)\s?/, ''));
          } else if (dt.startsWith('*') && !dt.startsWith('*/')) {
            docs.unshift(dt.replace(/^\*\s?/, ''));
          } else {
            break;
          }
        }
        return docs.length > 0 ? docs.join(' ') : undefined;
      };

      // Rust / TS / JS / Python / Go functions
      const fnMatch =
        trimmed.match(/^(?:pub\s+)?(?:async\s+)?(?:export\s+)?(?:fn|function|def|func)\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)/);
      if (fnMatch) {
        const name = fnMatch[1];
        const paramsRaw = fnMatch[2].trim();
        const params = paramsRaw
          ? paramsRaw.split(',').map((p) => p.trim()).filter(Boolean)
          : [];
        symbols.push({
          name,
          kind: 'fn',
          signature: trimmed.replace(/\s*\{$/, ''),
          parameters: params,
          documentation: extractDocs(),
          fileId: file.id,
          filePath: file.path,
          line: i,
          col: Math.max(0, line.indexOf(name)),
        });
        continue;
      }

      // Structs, enums, traits, interfaces, classes
      const typeMatch = trimmed.match(
        /^(?:pub\s+)?(?:export\s+)?(?:struct|enum|trait|interface|class|type)\s+([A-Za-z_][A-Za-z0-9_]*)/
      );
      if (typeMatch) {
        const name = typeMatch[1];
        symbols.push({
          name,
          kind: trimmed.includes('trait') || trimmed.includes('interface') ? 'trait' : 'struct',
          signature: trimmed.replace(/\s*\{$/, ''),
          parameters: [],
          documentation: extractDocs(),
          fileId: file.id,
          filePath: file.path,
          line: i,
          col: Math.max(0, line.indexOf(name)),
        });
        continue;
      }

      // Constants / top-level let bindings
      const varMatch = trimmed.match(
        /^(?:pub\s+)?(?:export\s+)?(?:const|static|let(?:\s+mut)?)\s+([A-Za-z_][A-Za-z0-9_]*)/
      );
      if (varMatch) {
        const name = varMatch[1];
        symbols.push({
          name,
          kind: 'var',
          signature: trimmed.replace(/;$/, ''),
          parameters: [],
          documentation: extractDocs(),
          fileId: file.id,
          filePath: file.path,
          line: i,
          col: Math.max(0, line.indexOf(name)),
        });
      }
    }
  }

  return symbols;
}

export function getDocumentSymbols(file: WorkspaceFile): IndexedSymbol[] {
  return indexWorkspaceSymbols([file]);
}

export function extractWordAt(content: string, offset: number): { word: string; start: number; end: number } {
  let start = offset;
  let end = offset;
  while (start > 0 && /[A-Za-z0-9_]/.test(content[start - 1])) start -= 1;
  while (end < content.length && /[A-Za-z0-9_]/.test(content[end])) end += 1;
  return { word: content.slice(start, end), start, end };
}

export function getCompletions(
  file: WorkspaceFile,
  offset: number,
  files: WorkspaceFile[],
  languages: LanguageConfig[]
): { prefix: string; startOffset: number; items: CompletionItem[] } {
  const { word, start } = extractWordAt(file.content, offset);
  const prefix = file.content.slice(start, offset);
  const lower = prefix.toLowerCase();

  const symbols = indexWorkspaceSymbols(files);
  const lang = languages.find((l) => l.id === file.language);
  const seen = new Set<string>();
  const items: CompletionItem[] = [];

  for (const sym of symbols) {
    if (seen.has(sym.name)) continue;
    if (!lower || sym.name.toLowerCase().startsWith(lower) || sym.name.toLowerCase().includes(lower)) {
      seen.add(sym.name);
      items.push({
        label: sym.name,
        insertText: sym.kind === 'fn' ? `${sym.name}()` : sym.name,
        kind: sym.kind,
        detail: sym.signature,
        documentation: sym.documentation ?? `Defined in ${sym.filePath}:${sym.line + 1}`,
      });
    }
  }

  for (const kw of lang?.keywords ?? []) {
    if (seen.has(kw)) continue;
    if (!lower || kw.toLowerCase().startsWith(lower)) {
      seen.add(kw);
      items.push({
        label: kw,
        insertText: kw,
        kind: 'keyword',
        detail: `${lang?.displayName ?? file.language} keyword`,
      });
    }
  }

  // Local buffer identifiers (VS Code word-based suggestions fallback)
  if (!file.largeFileMode && file.content.length < 150_000) {
    const wordMatches = file.content.match(/\b[A-Za-z_][A-Za-z0-9_]{2,}\b/g) ?? [];
    for (const w of wordMatches) {
      if (seen.has(w) || w === prefix) continue;
      if (!lower || w.toLowerCase().startsWith(lower)) {
        seen.add(w);
        items.push({
          label: w,
          insertText: w,
          kind: 'var',
          detail: 'Local identifier',
        });
      }
    }
  }

  // Sort prefix matches first
  items.sort((a, b) => {
    const aStarts = a.label.toLowerCase().startsWith(lower) ? 0 : 1;
    const bStarts = b.label.toLowerCase().startsWith(lower) ? 0 : 1;
    if (aStarts !== bStarts) return aStarts - bStarts;
    return a.label.localeCompare(b.label);
  });

  return { prefix: word ? prefix : '', startOffset: start, items: items.slice(0, 14) };
}

export function getHoverInfo(
  file: WorkspaceFile,
  offset: number,
  files: WorkspaceFile[],
  languages: LanguageConfig[]
): HoverInfo | null {
  const { word } = extractWordAt(file.content, offset);
  if (!word) return null;

  const symbols = indexWorkspaceSymbols(files);
  const exact = symbols.find((s) => s.name === word);
  if (exact) {
    return {
      symbol: exact.name,
      kind: exact.kind,
      signature: exact.signature,
      documentation: exact.documentation,
      filePath: exact.filePath,
      line: exact.line,
    };
  }

  const lang = languages.find((l) => l.id === file.language);
  if (lang?.keywords.includes(word)) {
    return {
      symbol: word,
      kind: 'keyword',
      signature: `${lang.displayName} keyword`,
      documentation: lang.lspCommand
        ? `Local LSP server configured: ${lang.lspCommand}`
        : undefined,
      filePath: file.path,
      line: offsetToPosition(file.content, offset).line,
    };
  }

  return null;
}

export function getSignatureHelp(
  file: WorkspaceFile,
  offset: number,
  files: WorkspaceFile[]
): SignatureHelpInfo | null {
  const lineStart = file.content.lastIndexOf('\n', Math.max(0, offset - 1)) + 1;
  const before = file.content.slice(lineStart, offset);

  // Walk backward to find enclosing open paren
  let depth = 0;
  let commaCount = 0;
  let openIdx = -1;
  for (let i = before.length - 1; i >= 0; i--) {
    const ch = before[i];
    if (ch === ')') depth += 1;
    else if (ch === '(') {
      if (depth === 0) {
        openIdx = i;
        break;
      }
      depth -= 1;
    } else if (ch === ',' && depth === 0) {
      commaCount += 1;
    }
  }
  if (openIdx <= 0) return null;

  const fnNameMatch = before.slice(0, openIdx).match(/([A-Za-z_][A-Za-z0-9_]*)\s*$/);
  if (!fnNameMatch) return null;

  const fnName = fnNameMatch[1];
  const symbols = indexWorkspaceSymbols(files);
  const sym = symbols.find((s) => s.kind === 'fn' && s.name === fnName);
  if (!sym) return null;

  return {
    functionName: sym.name,
    signature: sym.signature,
    parameters: sym.parameters,
    activeParameter: Math.min(commaCount, Math.max(0, sym.parameters.length - 1)),
    documentation: sym.documentation,
  };
}

export function gotoDefinition(
  file: WorkspaceFile,
  offset: number,
  files: WorkspaceFile[]
): SymbolLocation | null {
  const { word } = extractWordAt(file.content, offset);
  if (!word) return null;
  const symbols = indexWorkspaceSymbols(files);
  const match =
    symbols.find((s) => s.name === word && s.fileId === file.id) ??
    symbols.find((s) => s.name === word);
  if (!match) return null;
  return {
    fileId: match.fileId,
    filePath: match.filePath,
    line: match.line,
    col: match.col,
    lineText: match.signature,
    symbol: match.name,
  };
}

export function findAllReferences(
  file: WorkspaceFile,
  offset: number,
  files: WorkspaceFile[]
): { symbol: string; locations: SymbolLocation[] } {
  const { word } = extractWordAt(file.content, offset);
  if (!word) return { symbol: '', locations: [] };
  const re = new RegExp(`\\b${escapeRegExp(word)}\\b`, 'g');
  const locations: SymbolLocation[] = [];

  for (const f of files) {
    if (f.largeFileMode) continue;
    const lines = f.content.split('\n');
    for (let i = 0; i < lines.length; i++) {
      re.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = re.exec(lines[i])) !== null) {
        locations.push({
          fileId: f.id,
          filePath: f.path,
          line: i,
          col: m.index,
          lineText: lines[i].trim(),
          symbol: word,
        });
      }
    }
  }
  return { symbol: word, locations };
}

export function renameSymbolInContent(
  content: string,
  oldName: string,
  newName: string
): { content: string; replacements: number } {
  if (!oldName || !newName || oldName === newName) {
    return { content, replacements: 0 };
  }
  const re = new RegExp(`\\b${escapeRegExp(oldName)}\\b`, 'g');
  let replacements = 0;
  const next = content.replace(re, () => {
    replacements += 1;
    return newName;
  });
  return { content: next, replacements };
}

export function getCodeActions(
  file: WorkspaceFile,
  cursorLine: number,
  diagnostics: Diagnostic[],
  tabSize: number,
  insertSpaces: boolean
): CodeActionItem[] {
  const actions: CodeActionItem[] = [];
  const lineDiags = diagnostics.filter((d) => d.line === cursorLine);

  for (const d of lineDiags) {
    if (d.message.includes('unwrap()')) {
      actions.push({
        id: `fix-unwrap-${d.line}`,
        title: 'Replace .unwrap() with error propagation (?)',
        kind: 'quickfix',
        apply: (content) => {
          const lines = content.split('\n');
          lines[d.line] = lines[d.line].replace('.unwrap()', '?');
          return lines.join('\n');
        },
      });
    }
    if (d.message.includes('Unclosed delimiter')) {
      const m = d.message.match(/'([([{])'/);
      const closerMap: Record<string, string> = { '(': ')', '[': ']', '{': '}' };
      const closer = m ? closerMap[m[1]] : null;
      if (closer) {
        actions.push({
          id: `fix-delim-${d.line}`,
          title: `Append missing '${closer}' at end of document`,
          kind: 'quickfix',
          apply: (content) => `${content.trimEnd()}\n${closer}\n`,
        });
      }
    }
    if (d.message.includes('Unresolved task marker')) {
      actions.push({
        id: `fix-todo-${d.line}`,
        title: 'Mark task comment as resolved (DONE)',
        kind: 'quickfix',
        apply: (content) => {
          const lines = content.split('\n');
          lines[d.line] = lines[d.line].replace(/TODO|FIXME/, 'DONE');
          return lines.join('\n');
        },
      });
    }
  }

  actions.push({
    id: 'format-doc',
    title: `Format Document (${file.language})`,
    kind: 'format',
    apply: (content) => formatLocalDocument(content, file.language, tabSize, insertSpaces),
  });

  return actions;
}

/**
 * Deterministic local formatter honoring tabSize & insertSpaces.
 * Mirrors Phase 2's standalone external formatter runner in the browser preview.
 */
export function formatLocalDocument(
  content: string,
  language: string,
  tabSize: number,
  insertSpaces: boolean
): string {
  const indentUnit = insertSpaces ? ' '.repeat(tabSize) : '\t';

  if (language === 'jsonc') {
    // Preserve leading comment lines, pretty-print JSON body if valid
    const lines = content.split('\n');
    const commentHeader: string[] = [];
    let bodyStart = 0;
    while (bodyStart < lines.length && lines[bodyStart].trimStart().startsWith('//')) {
      commentHeader.push(lines[bodyStart].trimEnd());
      bodyStart += 1;
    }
    const parsed = parseJsonc<unknown>(content);
    if (parsed.value !== null) {
      const pretty = JSON.stringify(parsed.value, null, insertSpaces ? tabSize : '\t');
      return `${commentHeader.length ? `${commentHeader.join('\n')}\n` : ''}${pretty}\n`;
    }
  }

  // Brace-based canonical indentation & whitespace cleanup for Rust/TS/JS/Go/CSS/Zig
  const braceLangs = new Set(['rust', 'typescript', 'javascript', 'go', 'css', 'zig', 'c', 'cpp']);
  const rawLines = content.replace(/\r\n/g, '\n').split('\n');

  if (braceLangs.has(language)) {
    let depth = 0;
    const formatted: string[] = [];
    for (const raw of rawLines) {
      const trimmed = raw.trim();
      if (!trimmed) {
        formatted.push('');
        continue;
      }
      if (/^[}\])]/.test(trimmed)) {
        depth = Math.max(0, depth - 1);
      }
      formatted.push(`${indentUnit.repeat(depth)}${trimmed}`);
      const opens = (trimmed.match(/[{([]/g) ?? []).length;
      const closes = (trimmed.match(/[})\]]/g) ?? []).length;
      if (/^[}\])]/.test(trimmed)) {
        depth = Math.max(0, depth + Math.max(0, opens - (closes - 1)));
      } else {
        depth = Math.max(0, depth + opens - closes);
      }
    }
    return `${formatted.join('\n').trimEnd()}\n`;
  }

  // Generic trim trailing whitespace + ensure final newline
  return `${rawLines.map((l) => l.trimEnd()).join('\n').trimEnd()}\n`;
}
