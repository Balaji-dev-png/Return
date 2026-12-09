import type { LanguageConfig } from '../types/editor';
import { parseJsonc } from './bufferOps';

const KEY_CUSTOM_LANGUAGES = 'return.languages.jsonc';

export const BUILTIN_LANGUAGES: LanguageConfig[] = [
  {
    id: 'rust',
    displayName: 'Rust',
    extensions: ['rs'],
    shebangs: ['rust-script'],
    commentPrefix: '//',
    keywords: [
      'as', 'async', 'await', 'break', 'const', 'continue', 'crate', 'dyn', 'else',
      'enum', 'extern', 'false', 'fn', 'for', 'if', 'impl', 'in', 'let', 'loop',
      'match', 'mod', 'move', 'mut', 'pub', 'ref', 'return', 'self', 'Self',
      'static', 'struct', 'super', 'trait', 'true', 'type', 'unsafe', 'use', 'where', 'while',
    ],
    treeSitterGrammar: 'tree-sitter-rust',
    textMateFallback: 'Rust.sublime-syntax',
    lspCommand: 'rust-analyzer',
    lspArgs: [],
    formatterCommand: 'rustfmt --edition 2021',
  },
  {
    id: 'typescript',
    displayName: 'TypeScript',
    extensions: ['ts', 'tsx'],
    shebangs: ['ts-node', 'deno', 'bun'],
    commentPrefix: '//',
    keywords: [
      'as', 'async', 'await', 'break', 'case', 'catch', 'class', 'const', 'continue',
      'default', 'delete', 'do', 'else', 'enum', 'export', 'extends', 'false', 'finally',
      'for', 'from', 'function', 'if', 'implements', 'import', 'in', 'instanceof',
      'interface', 'let', 'new', 'null', 'of', 'private', 'protected', 'public',
      'readonly', 'return', 'static', 'super', 'switch', 'this', 'throw', 'true',
      'try', 'type', 'typeof', 'undefined', 'var', 'void', 'while', 'yield',
    ],
    treeSitterGrammar: 'tree-sitter-typescript',
    textMateFallback: 'TypeScript.tmLanguage',
    lspCommand: 'typescript-language-server',
    lspArgs: ['--stdio'],
    formatterCommand: 'prettier --parser typescript',
  },
  {
    id: 'javascript',
    displayName: 'JavaScript',
    extensions: ['js', 'jsx', 'mjs', 'cjs'],
    shebangs: ['node'],
    commentPrefix: '//',
    keywords: [
      'async', 'await', 'break', 'case', 'catch', 'class', 'const', 'continue',
      'default', 'else', 'export', 'extends', 'false', 'finally', 'for', 'from',
      'function', 'if', 'import', 'in', 'let', 'new', 'null', 'of', 'return',
      'switch', 'this', 'throw', 'true', 'try', 'typeof', 'undefined', 'var', 'while',
    ],
    treeSitterGrammar: 'tree-sitter-javascript',
    textMateFallback: 'JavaScript.sublime-syntax',
    lspCommand: 'typescript-language-server',
    lspArgs: ['--stdio'],
    formatterCommand: 'prettier --parser babel',
  },
  {
    id: 'python',
    displayName: 'Python',
    extensions: ['py', 'pyi'],
    shebangs: ['python', 'python3'],
    commentPrefix: '#',
    keywords: [
      'and', 'as', 'assert', 'async', 'await', 'break', 'class', 'continue', 'def',
      'del', 'elif', 'else', 'except', 'False', 'finally', 'for', 'from', 'global',
      'if', 'import', 'in', 'is', 'lambda', 'None', 'nonlocal', 'not', 'or', 'pass',
      'raise', 'return', 'True', 'try', 'while', 'with', 'yield',
    ],
    treeSitterGrammar: 'tree-sitter-python',
    textMateFallback: 'Python.sublime-syntax',
    lspCommand: 'pyright-langserver',
    lspArgs: ['--stdio'],
    formatterCommand: 'ruff format -',
  },
  {
    id: 'go',
    displayName: 'Go',
    extensions: ['go'],
    shebangs: [],
    commentPrefix: '//',
    keywords: [
      'break', 'case', 'chan', 'const', 'continue', 'default', 'defer', 'else',
      'fallthrough', 'for', 'func', 'go', 'goto', 'if', 'import', 'interface',
      'map', 'package', 'range', 'return', 'select', 'struct', 'switch', 'type', 'var',
    ],
    treeSitterGrammar: 'tree-sitter-go',
    textMateFallback: 'Go.sublime-syntax',
    lspCommand: 'gopls',
    lspArgs: [],
    formatterCommand: 'gofmt',
  },
  {
    id: 'jsonc',
    displayName: 'JSON / JSONC',
    extensions: ['json', 'jsonc'],
    shebangs: [],
    commentPrefix: '//',
    keywords: ['true', 'false', 'null'],
    treeSitterGrammar: 'tree-sitter-json',
    textMateFallback: 'JSON.sublime-syntax',
    formatterCommand: 'prettier --parser json',
  },
  {
    id: 'toml',
    displayName: 'TOML',
    extensions: ['toml'],
    shebangs: [],
    commentPrefix: '#',
    keywords: ['true', 'false'],
    treeSitterGrammar: 'tree-sitter-toml',
    textMateFallback: 'TOML.tmLanguage',
    lspCommand: 'taplo',
    lspArgs: ['lsp', 'stdio'],
    formatterCommand: 'taplo fmt -',
  },
  {
    id: 'markdown',
    displayName: 'Markdown',
    extensions: ['md', 'markdown'],
    shebangs: [],
    commentPrefix: '>',
    keywords: [],
    textMateFallback: 'Markdown.sublime-syntax',
  },
  {
    id: 'shell',
    displayName: 'Shell',
    extensions: ['sh', 'bash', 'zsh'],
    shebangs: ['bash', 'sh', 'zsh'],
    commentPrefix: '#',
    keywords: ['if', 'then', 'else', 'fi', 'for', 'in', 'do', 'done', 'case', 'esac', 'function', 'export', 'local', 'return'],
    treeSitterGrammar: 'tree-sitter-bash',
    textMateFallback: 'Bash.sublime-syntax',
    lspCommand: 'bash-language-server',
    lspArgs: ['start'],
  },
];

export const SAMPLE_CUSTOM_LANGUAGE_JSONC = `// Add any language without recompiling return (100% local config)
{
  "id": "zig",
  "displayName": "Zig",
  "extensions": ["zig"],
  "shebangs": [],
  "commentPrefix": "//",
  "keywords": ["const", "var", "fn", "pub", "return", "struct", "enum", "if", "else", "for", "while", "try", "catch", "comptime"],
  "treeSitterGrammar": "~/.local/share/return/grammars/libtree_sitter_zig.so",
  "textMateFallback": "~/.local/share/return/grammars/zig.tmLanguage",
  "lspCommand": "zls",
  "lspArgs": [],
  "formatterCommand": "zig fmt --stdin"
}
`;

export function loadLocalLanguages(): LanguageConfig[] {
  try {
    const raw = localStorage.getItem(KEY_CUSTOM_LANGUAGES);
    if (!raw) return BUILTIN_LANGUAGES;
    const custom = JSON.parse(raw) as LanguageConfig[];
    const merged = new Map<string, LanguageConfig>();
    for (const lang of BUILTIN_LANGUAGES) merged.set(lang.id, lang);
    for (const lang of custom) merged.set(lang.id, { ...lang, isCustom: true });
    return Array.from(merged.values());
  } catch {
    return BUILTIN_LANGUAGES;
  }
}

export function saveCustomLanguageFromJsonc(
  rawJsonc: string,
  current: LanguageConfig[]
): { languages: LanguageConfig[] | null; added: LanguageConfig | null; error: string | null } {
  const parsed = parseJsonc<Partial<LanguageConfig>>(rawJsonc);
  if (parsed.error || !parsed.value) {
    return { languages: null, added: null, error: parsed.error ?? 'Invalid JSONC' };
  }
  const v = parsed.value;
  if (!v.id || typeof v.id !== 'string') {
    return { languages: null, added: null, error: 'Language config requires a string "id".' };
  }

  const normalized: LanguageConfig = {
    id: v.id.trim().toLowerCase(),
    displayName: (v.displayName ?? v.id).trim(),
    extensions: Array.isArray(v.extensions) ? v.extensions.map((e) => String(e).replace(/^\./, '')) : [],
    shebangs: Array.isArray(v.shebangs) ? v.shebangs.map(String) : [],
    commentPrefix: v.commentPrefix ?? '//',
    keywords: Array.isArray(v.keywords) ? v.keywords.map(String) : [],
    treeSitterGrammar: v.treeSitterGrammar,
    textMateFallback: v.textMateFallback,
    lspCommand: v.lspCommand,
    lspArgs: Array.isArray(v.lspArgs) ? v.lspArgs.map(String) : [],
    formatterCommand: v.formatterCommand,
    isCustom: true,
  };

  const map = new Map<string, LanguageConfig>();
  for (const item of current) map.set(item.id, item);
  map.set(normalized.id, normalized);

  const all = Array.from(map.values());
  const customOnly = all.filter((l) => l.isCustom);
  try {
    localStorage.setItem(KEY_CUSTOM_LANGUAGES, JSON.stringify(customOnly));
  } catch {
    // Ignore quota errors
  }
  return { languages: all, added: normalized, error: null };
}
