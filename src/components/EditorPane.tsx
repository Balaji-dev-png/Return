import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bookmark, ChevronDown, ChevronRight, Eye, GitMerge, Replace, X } from 'lucide-react';
import type {
  CodeActionItem,
  CompletionItem,
  CursorPosition,
  Diagnostic,
  EditorSettings,
  ExtraCursor,
  HoverInfo,
  LanguageConfig,
  SearchQuery,
  SymbolLocation,
  VimMode,
  WorkspaceFile,
} from '../types/editor';
import {
  autoCloseChar,
  computeAutoIndent,
  computeSmartHomeOffset,
  deleteLines,
  duplicateLines,
  expandSelectionRange,
  expandSnippet,
  findMatchesInContent,
  indentLines,
  insertLineRelative,
  joinLines,
  lineStartOffset,
  moveLines,
  offsetToPosition,
  outdentLines,
  replaceInContent,
  selectLineRange,
  sortSelectedLines,
  toggleBlockComment,
  toggleCommentSelection,
  transformSelectionCase,
} from '../engine/bufferOps';
import {
  computeFoldDepthMap,
  extractFoldRegions,
  findMatchingBracket,
  findStickyScope,
  tokenizeLine,
} from '../engine/monochromeSyntax';
import {
  expandEmmet,
  expandVsCodeSnippet,
  extractCodeLenses,
  extractColorDecorators,
  extractInlayHintsForLine,
  formatSelectionRange,
  organizeImportsInContent,
  parseMergeConflicts,
  resolveSymbolKindJump,
  syncLinkedHtmlTag,
  trimTrailingWhitespace,
} from '../engine/phase5Engine';
import { computeGutterDiffMap } from '../engine/phase6Engine';
import {
  evaluateDebugExpression,
  extractDocumentLinks,
  extractInlineDebugValuesForLine,
} from '../engine/phase7Engine';
import {
  extractWordAt,
  findAllReferences,
  formatLocalDocument,
  getCodeActions,
  getCompletions,
  getDocumentSymbols,
  getHoverInfo,
  getSignatureHelp,
  gotoDefinition,
} from '../engine/intelligence';
import { CanvasMinimap } from './CanvasMinimap';

export type FindBarMode = 'closed' | 'find' | 'replace';

export type EditorCommandId =
  | 'fold'
  | 'unfold'
  | 'foldAll'
  | 'unfoldAll'
  | 'foldLevel1'
  | 'foldLevel2'
  | 'foldLevel3'
  | 'foldLevel4'
  | 'selectAllOccurrences'
  | 'addCursorAbove'
  | 'addCursorBelow'
  | 'toggleLineComment'
  | 'toggleBlockComment'
  | 'indentLine'
  | 'outdentLine'
  | 'moveLineUp'
  | 'moveLineDown'
  | 'duplicateLineUp'
  | 'duplicateLineDown'
  | 'deleteLine'
  | 'insertLineBelow'
  | 'insertLineAbove'
  | 'joinLines'
  | 'sortLinesAsc'
  | 'sortLinesDesc'
  | 'transformUpper'
  | 'transformLower'
  | 'transformTitle'
  | 'trimTrailingWhitespace'
  | 'organizeImports'
  | 'formatSelection'
  | 'gotoBracket'
  | 'expandSelection'
  | 'shrinkSelection'
  | 'nextProblem'
  | 'prevProblem'
  | 'triggerSuggest'
  | 'triggerHover'
  | 'gotoDefinition'
  | 'gotoTypeDefinition'
  | 'gotoImplementation'
  | 'gotoDeclaration'
  | 'peekDefinition'
  | 'peekReferences'
  | 'findReferences'
  | 'renameSymbol'
  | 'codeActions'
  | 'formatDocument'
  | 'toggleBookmark'
  | 'nextBookmark'
  | 'prevBookmark'
  | 'openMergeEditor'
  | 'toggleHexView'
  | 'showCallHierarchy'
  | 'showTypeHierarchy'
  | 'sendSelectionToTerminal';

interface EditorPaneProps {
  file: WorkspaceFile;
  allFiles: WorkspaceFile[];
  languages: LanguageConfig[];
  settings: EditorSettings;
  diagnostics: Diagnostic[];
  breakpoints: number[];
  bookmarks?: number[];
  activeDebugLine: number | null;
  vimMode: VimMode;
  blameInfo: { sha: string; author: string; summary: string; relativeTime: string } | null;
  isPrimary: boolean;
  findBarMode: FindBarMode;
  jumpRequest: { line: number; col?: number; token: number } | null;
  commandRequest: { id: EditorCommandId; token: number } | null;
  themeKey: string;
  onFocusPane: () => void;
  onChangeContent: (nextContent: string, label: string, cursorOffset: number) => void;
  onCursorChange: (pos: CursorPosition, extraCount: number) => void;
  onRecordNavPoint: (fileId: string, line: number, col: number) => void;
  onCloseFindBar: () => void;
  onOpenFindBar: (mode: 'find' | 'replace') => void;
  onOpenSymbols: () => void;
  onOpenExplorer: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onSave: () => void;
  onDropFiles: (fileList: FileList) => void;
  onGotoLocation: (loc: SymbolLocation) => void;
  onShowReferences: (symbol: string, locations: SymbolLocation[]) => void;
  onRenameSymbolWorkspace: (oldName: string, newName: string) => void;
  onToggleBreakpoint: (lineIdx: number) => void;
  onToggleBookmark?: (lineIdx: number) => void;
  onOpenMergeEditor?: () => void;
  onToggleHexView?: () => void;
  headContent?: string | null;
  debugVariables?: Array<{ name: string; value: string; type: string }>;
  isDebugPaused?: boolean;
  onOpenDocumentLink?: (target: string, kind: 'url' | 'import' | 'include' | 'mod') => void;
  onShowCallHierarchy?: (symbol: string) => void;
  onShowTypeHierarchy?: (symbol: string) => void;
  onSendToTerminal?: (text: string) => void;
  onEditorBlur?: () => void;
  onVimModeChange: (mode: VimMode) => void;
  onNotify: (msg: string) => void;
}

const OVERSCAN_LINES = 14;
const GUTTER_WIDTH = 68;
const CLOSING_CHARS = new Set([')', ']', '}', '"', "'", '`']);

export const EditorPane: React.FC<EditorPaneProps> = ({
  file,
  allFiles,
  languages,
  settings,
  diagnostics,
  breakpoints,
  bookmarks = [],
  activeDebugLine,
  vimMode,
  blameInfo,
  isPrimary,
  findBarMode,
  jumpRequest,
  commandRequest,
  themeKey,
  onFocusPane,
  onChangeContent,
  onCursorChange,
  onRecordNavPoint,
  onCloseFindBar,
  onOpenFindBar,
  onOpenSymbols,
  onOpenExplorer,
  onUndo,
  onRedo,
  onSave,
  onDropFiles,
  onGotoLocation,
  onShowReferences,
  onRenameSymbolWorkspace,
  onToggleBreakpoint,
  onToggleBookmark,
  onOpenMergeEditor,
  onToggleHexView,
  headContent = null,
  debugVariables = [],
  isDebugPaused = false,
  onOpenDocumentLink,
  onShowCallHierarchy,
  onShowTypeHierarchy,
  onSendToTerminal,
  onEditorBlur,
  onVimModeChange,
  onNotify,
}) => {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const findInputRef = useRef<HTMLInputElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const pendingVimOpRef = useRef<string | null>(null);
  const lineClipboardRef = useRef<string | null>(null);
  const selectionStackRef = useRef<Array<{ start: number; end: number }>>([]);
  const snippetTabstopsRef = useRef<Array<{ start: number; end: number }>>([]);
  const lastNavLineRef = useRef<number>(-1);

  const [scrollTop, setScrollTop] = useState(0);
  const [scrollLeft, setScrollLeft] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(640);
  const [cursorOffset, setCursorOffset] = useState(0);
  const [selectionRange, setSelectionRange] = useState<{ start: number; end: number }>({
    start: 0,
    end: 0,
  });
  const [extraCursors, setExtraCursors] = useState<ExtraCursor[]>([]);
  const [foldedStarts, setFoldedStarts] = useState<Set<number>>(() => new Set());
  const [dragOver, setDragOver] = useState(false);

  // Inline Find & Replace state
  const [findQuery, setFindQuery] = useState<SearchQuery>({
    pattern: '',
    isRegex: false,
    caseSensitive: false,
    wholeWord: false,
    preserveCase: false,
  });
  const [replaceText, setReplaceText] = useState('');
  const [showReplace, setShowReplace] = useState(false);
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);

  // Phase 2 & Phase 5 Intelligence Popovers & Embedded Peek
  const [completionState, setCompletionState] = useState<{
    startOffset: number;
    items: CompletionItem[];
    selectedIdx: number;
  } | null>(null);
  const [hoverCard, setHoverCard] = useState<HoverInfo | null>(null);
  const [codeActionsMenu, setCodeActionsMenu] = useState<CodeActionItem[] | null>(null);
  const [renameState, setRenameState] = useState<{ oldName: string; draft: string } | null>(null);
  const [peekWidget, setPeekWidget] = useState<{
    title: string;
    locations: SymbolLocation[];
    activeIdx: number;
  } | null>(null);

  const findBarOpen = findBarMode !== 'closed';
  const lines = useMemo(() => file.content.split('\n'), [file.content]);
  const lineHeight = settings.lineHeight;
  const fontSize = settings.fontSize;

  useEffect(() => {
    setFoldedStarts(new Set());
    setExtraCursors([]);
    setCompletionState(null);
    setHoverCard(null);
    setCodeActionsMenu(null);
    setPeekWidget(null);
    snippetTabstopsRef.current = [];
    setRenameState(null);
    selectionStackRef.current = [];
    lastNavLineRef.current = -1;
    setScrollTop(0);
    setScrollLeft(0);
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
      scrollRef.current.scrollLeft = 0;
    }
  }, [file.id]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const update = () => setViewportHeight(el.clientHeight || 640);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // VS Code Find/Replace open behavior: auto-populate with selection or word under cursor
  useEffect(() => {
    if (findBarMode === 'closed') return;
    setShowReplace(findBarMode === 'replace');
    const ta = textareaRef.current;
    if (ta) {
      const s = ta.selectionStart;
      const e = ta.selectionEnd;
      if (e > s && !file.content.slice(s, e).includes('\n')) {
        const selected = file.content.slice(s, e);
        setFindQuery((q) => ({ ...q, pattern: selected }));
        setActiveMatchIdx(0);
      }
    }
    requestAnimationFrame(() => {
      if (findBarMode === 'replace' && findQuery.pattern) {
        replaceInputRef.current?.focus();
        replaceInputRef.current?.select();
      } else {
        findInputRef.current?.focus();
        findInputRef.current?.select();
      }
    });
  }, [findBarMode]);

  useEffect(() => {
    if (renameState) {
      requestAnimationFrame(() => {
        renameInputRef.current?.focus();
        renameInputRef.current?.select();
      });
    }
  }, [Boolean(renameState)]);

  // Code folding structures & real vertical collapsing projection
  const foldRegions = useMemo(
    () => extractFoldRegions(lines, file.largeFileMode),
    [lines, file.largeFileMode]
  );

  const foldMap = useMemo(() => {
    const map = new Map<number, number>();
    for (const r of foldRegions) map.set(r.startLine, r.endLine);
    return map;
  }, [foldRegions]);

  const foldDepthMap = useMemo(() => computeFoldDepthMap(foldRegions), [foldRegions]);

  const bookmarkSet = useMemo(() => new Set(bookmarks), [bookmarks]);

  const mergeConflicts = useMemo(() => parseMergeConflicts(file.content), [file.content]);

  const codeLensByLine = useMemo(() => {
    const map = new Map<number, { label: string; symbol: string }>();
    if (!settings.codeLens || file.largeFileMode) return map;
    const rawLenses = extractCodeLenses(lines, allFiles);
    rawLenses.forEach((items, lineNum) => {
      if (items.length > 0) {
        map.set(lineNum, { label: items[0].label, symbol: items[0].symbol });
      }
    });
    return map;
  }, [settings.codeLens, lines, file.largeFileMode, allFiles]);

  const { visibleLineIndices, visibleText, hiddenByAnchor, logicalToVisualLine } = useMemo(() => {
    if (foldedStarts.size === 0) {
      const indices = Array.from({ length: lines.length }, (_, i) => i);
      const l2v = new Map<number, number>();
      return {
        visibleLineIndices: indices,
        visibleText: file.content,
        hiddenByAnchor: new Map<number, string[]>(),
        logicalToVisualLine: l2v,
      };
    }

    const hidden = new Set<number>();
    const chunks = new Map<number, string[]>();
    const sortedStarts = Array.from(foldedStarts).sort((a, b) => a - b);
    for (const start of sortedStarts) {
      if (hidden.has(start)) continue;
      const end = foldMap.get(start);
      if (end !== undefined && end > start && end < lines.length) {
        const chunk: string[] = [];
        for (let l = start + 1; l <= end; l++) {
          hidden.add(l);
          chunk.push(lines[l]);
        }
        chunks.set(start, chunk);
      }
    }

    const indices: number[] = [];
    const l2v = new Map<number, number>();
    for (let i = 0; i < lines.length; i++) {
      if (!hidden.has(i)) {
        l2v.set(i, indices.length);
        indices.push(i);
      }
    }
    return {
      visibleLineIndices: indices,
      visibleText: indices.map((i) => lines[i]).join('\n'),
      hiddenByAnchor: chunks,
      logicalToVisualLine: l2v,
    };
  }, [lines, file.content, foldedStarts, foldMap]);

  // Offset conversion between visual (collapsed) textarea and logical full document
  const visualOffsetToLogical = useCallback(
    (visOffset: number): number => {
      if (foldedStarts.size === 0) return visOffset;
      const visPos = offsetToPosition(visibleText, visOffset);
      const logicalLine =
        visibleLineIndices[Math.min(visPos.line, visibleLineIndices.length - 1)] ?? 0;
      const base = lineStartOffset(file.content, logicalLine);
      const lineLen = (lines[logicalLine] ?? '').length;
      return base + Math.min(visPos.utf16Col, lineLen);
    },
    [foldedStarts.size, visibleText, visibleLineIndices, file.content, lines]
  );

  const logicalOffsetToVisual = useCallback(
    (logOffset: number): number => {
      if (foldedStarts.size === 0) return logOffset;
      const pos = offsetToPosition(file.content, logOffset);
      let visLine = logicalToVisualLine.get(pos.line);
      if (visLine === undefined) {
        // Find closest preceding visible line
        let search = pos.line;
        while (search > 0 && !logicalToVisualLine.has(search)) search -= 1;
        visLine = logicalToVisualLine.get(search) ?? 0;
      }
      const base = lineStartOffset(visibleText, visLine);
      const visLineLen = (lines[visibleLineIndices[visLine] ?? 0] ?? '').length;
      return base + Math.min(pos.utf16Col, visLineLen);
    },
    [foldedStarts.size, file.content, logicalToVisualLine, visibleText, lines, visibleLineIndices]
  );

  // Merge edits from collapsed textarea back into full logical document without losing hidden lines
  const reconstructFromVisibleEdit = useCallback(
    (nextVisible: string, nextVisCursor: number): { content: string; logicalCursor: number; unfoldAll: boolean } => {
      if (foldedStarts.size === 0) {
        return { content: nextVisible, logicalCursor: nextVisCursor, unfoldAll: false };
      }
      const prevVisLines = visibleLineIndices.map((i) => lines[i]);
      const nextVisLines = nextVisible.split('\n');
      const deltaLines = nextVisLines.length - prevVisLines.length;
      const visCursorLine = offsetToPosition(nextVisible, nextVisCursor).line;

      // Determine anchor positions mapped to visible line indices
      const anchorVisIndices: Array<{ visIdx: number; logicalStart: number; chunk: string[] }> = [];
      visibleLineIndices.forEach((logIdx, visIdx) => {
        const chunk = hiddenByAnchor.get(logIdx);
        if (chunk) {
          anchorVisIndices.push({ visIdx, logicalStart: logIdx, chunk });
        }
      });

      const rebuilt: string[] = [];
      let cursorLogicalLine = visCursorLine;
      let cursorVisCol = offsetToPosition(nextVisible, nextVisCursor).utf16Col;

      for (let v = 0; v < nextVisLines.length; v++) {
        if (v === visCursorLine) {
          cursorLogicalLine = rebuilt.length;
        }
        rebuilt.push(nextVisLines[v]);
        // Reattach hidden chunk after its anchor (accounting for line insertions/deletions above it)
        for (const anchor of anchorVisIndices) {
          const shiftedAnchorV =
            anchor.visIdx < visCursorLine ? anchor.visIdx : anchor.visIdx + deltaLines;
          if (v === shiftedAnchorV) {
            rebuilt.push(...anchor.chunk);
          }
        }
      }

      const fullContent = rebuilt.join('\n');
      const logCursor =
        lineStartOffset(fullContent, Math.min(cursorLogicalLine, rebuilt.length - 1)) +
        Math.min(cursorVisCol, (rebuilt[cursorLogicalLine] ?? '').length);
      return { content: fullContent, logicalCursor: logCursor, unfoldAll: deltaLines !== 0 };
    },
    [foldedStarts.size, visibleLineIndices, lines, hiddenByAnchor]
  );

  // Jump request handler (unfolds target line automatically if inside a fold, just like VS Code!)
  useEffect(() => {
    if (!jumpRequest) return;
    const clampedLine = Math.max(0, Math.min(jumpRequest.line, lines.length - 1));

    // Auto-unfold any fold region hiding the jump target
    setFoldedStarts((prev) => {
      if (prev.size === 0) return prev;
      let changed = false;
      const next = new Set(prev);
      for (const start of prev) {
        const end = foldMap.get(start);
        if (end !== undefined && clampedLine > start && clampedLine <= end) {
          next.delete(start);
          changed = true;
        }
      }
      return changed ? next : prev;
    });

    const lineLen = (lines[clampedLine] ?? '').length;
    const clampedCol = Math.max(0, Math.min(jumpRequest.col ?? 0, lineLen));
    const offset = lineStartOffset(file.content, clampedLine) + clampedCol;
    const visLine = logicalToVisualLine.get(clampedLine) ?? clampedLine;
    const targetTop = Math.max(0, visLine * lineHeight - viewportHeight * 0.3);
    if (scrollRef.current) {
      scrollRef.current.scrollTop = targetTop;
      setScrollTop(targetTop);
    }
    setCursorOffset(offset);
    requestAnimationFrame(() => {
      const visOff = logicalOffsetToVisual(offset);
      if (textareaRef.current) {
        textareaRef.current.focus();
        textareaRef.current.setSelectionRange(visOff, visOff);
      }
    });
    onCursorChange(offsetToPosition(file.content, offset), 0);
  }, [jumpRequest]);

  const diagByLine = useMemo(() => {
    const map = new Map<number, Diagnostic>();
    for (const d of diagnostics) {
      const prev = map.get(d.line);
      if (!prev || d.severity === 'error') map.set(d.line, d);
    }
    return map;
  }, [diagnostics]);

  const breakpointSet = useMemo(() => new Set(breakpoints), [breakpoints]);

  const gutterDiffMap = useMemo(
    () => (headContent !== null ? computeGutterDiffMap(headContent, file.content) : new Map()),
    [headContent, file.content]
  );

  const docLinksByLine = useMemo(() => {
    const map = new Map<number, ReturnType<typeof extractDocumentLinks>>();
    if (file.largeFileMode) return map;
    for (const link of extractDocumentLinks(file.content)) {
      const list = map.get(link.line) ?? [];
      list.push(link);
      map.set(link.line, list);
    }
    return map;
  }, [file.content, file.largeFileMode]);

  const matches = useMemo(
    () => (findBarOpen && findQuery.pattern ? findMatchesInContent(file.content, findQuery) : []),
    [findBarOpen, file.content, findQuery]
  );

  const matchesByLine = useMemo(() => {
    const map = new Map<number, Array<{ col: number; length: number; isActive: boolean }>>();
    matches.forEach((m, idx) => {
      const list = map.get(m.line) ?? [];
      list.push({ col: m.col, length: m.length, isActive: idx === activeMatchIdx });
      map.set(m.line, list);
    });
    return map;
  }, [matches, activeMatchIdx]);

  const cursorPos = useMemo(
    () => offsetToPosition(file.content, cursorOffset),
    [file.content, cursorOffset]
  );

  // Active breadcrumb symbol (like VS Code breadcrumbs)
  const documentSymbols = useMemo(
    () => (file.largeFileMode ? [] : getDocumentSymbols(file)),
    [file]
  );

  const activeBreadcrumbSymbol = useMemo(() => {
    let best = null as (typeof documentSymbols)[number] | null;
    for (const sym of documentSymbols) {
      if (sym.line <= cursorPos.line) best = sym;
      else break;
    }
    return best;
  }, [documentSymbols, cursorPos.line]);

  // Active word under cursor for subtle VS Code occurrence highlights
  const activeWord = useMemo(() => {
    if (file.largeFileMode || findBarOpen) return '';
    const { word } = extractWordAt(file.content, cursorOffset);
    return word.length >= 2 ? word : '';
  }, [file.largeFileMode, findBarOpen, file.content, cursorOffset]);

  const signatureHelp = useMemo(
    () => (file.largeFileMode ? null : getSignatureHelp(file, cursorOffset, allFiles)),
    [file, cursorOffset, allFiles]
  );

  const bracketPair = useMemo(() => {
    if (file.largeFileMode) return null;
    const pair = findMatchingBracket(file.content, cursorOffset);
    if (!pair) return null;
    return [
      offsetToPosition(file.content, pair[0]),
      offsetToPosition(file.content, pair[1]),
    ] as const;
  }, [file.content, cursorOffset, file.largeFileMode]);

  const totalVisibleLines = visibleLineIndices.length;
  const totalContentHeight = Math.max(viewportHeight, totalVisibleLines * lineHeight + 120);
  const startVisual = Math.max(0, Math.floor(scrollTop / lineHeight) - OVERSCAN_LINES);
  const visibleCount = Math.ceil(viewportHeight / lineHeight) + OVERSCAN_LINES * 2;
  const endVisual = Math.min(totalVisibleLines, startVisual + visibleCount);

  const topVisibleVisual = Math.floor(scrollTop / lineHeight);
  const topLogicalLine = visibleLineIndices[Math.min(topVisibleVisual, totalVisibleLines - 1)] ?? 0;
  const stickyScope = useMemo(
    () =>
      settings.stickyScroll
        ? findStickyScope(lines, topLogicalLine, file.largeFileMode)
        : null,
    [settings.stickyScroll, lines, topLogicalLine, file.largeFileMode]
  );

  const syncSelectionFromTextarea = useCallback(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    const visOff = ta.selectionStart ?? 0;
    const logOff = visualOffsetToLogical(visOff);
    setCursorOffset(logOff);
    const pos = offsetToPosition(file.content, logOff);
    onCursorChange(pos, extraCursors.length);
    if (Math.abs(pos.line - lastNavLineRef.current) >= 4) {
      lastNavLineRef.current = pos.line;
      onRecordNavPoint(file.id, pos.line, pos.col);
    }
  }, [file.content, file.id, extraCursors.length, onCursorChange, onRecordNavPoint, visualOffsetToLogical]);

  const setLogicalSelection = useCallback(
    (start: number, end: number, contentOverride?: string) => {
      const targetContent = contentOverride ?? file.content;
      const clampedStart = Math.max(0, Math.min(targetContent.length, start));
      const clampedEnd = Math.max(0, Math.min(targetContent.length, end));
      setCursorOffset(clampedStart);
      requestAnimationFrame(() => {
        if (textareaRef.current) {
          const vStart = contentOverride ? clampedStart : logicalOffsetToVisual(clampedStart);
          const vEnd = contentOverride ? clampedEnd : logicalOffsetToVisual(clampedEnd);
          textareaRef.current.setSelectionRange(vStart, vEnd);
        }
        onCursorChange(offsetToPosition(targetContent, clampedStart), extraCursors.length);
      });
    },
    [file.content, logicalOffsetToVisual, onCursorChange, extraCursors.length]
  );

  const applyEditAndCursor = useCallback(
    (nextContent: string, nextStart: number, nextEnd: number, label: string) => {
      if (foldedStarts.size > 0) setFoldedStarts(new Set());
      onChangeContent(nextContent, label, nextStart);
      setCursorOffset(nextStart);
      requestAnimationFrame(() => {
        if (textareaRef.current) {
          textareaRef.current.setSelectionRange(nextStart, nextEnd);
        }
        onCursorChange(offsetToPosition(nextContent, nextStart), extraCursors.length);
      });
    },
    [foldedStarts.size, onChangeContent, onCursorChange, extraCursors.length]
  );

  const triggerAutocomplete = useCallback(
    (targetOffset: number, silent = false) => {
      if (file.largeFileMode) return;
      const res = getCompletions(file, targetOffset, allFiles, languages);
      if (res.items.length > 0) {
        setCompletionState({
          startOffset: res.startOffset,
          items: res.items,
          selectedIdx: 0,
        });
      } else {
        setCompletionState(null);
        if (!silent) onNotify('No suggestions at cursor');
      }
    },
    [file, allFiles, languages, onNotify]
  );

  const acceptCompletion = useCallback(
    (item: CompletionItem) => {
      if (!completionState) return;
      const ta = textareaRef.current;
      const cur = ta ? visualOffsetToLogical(ta.selectionStart) : cursorOffset;
      const next =
        file.content.slice(0, completionState.startOffset) +
        item.insertText +
        file.content.slice(cur);
      const nextPos =
        completionState.startOffset +
        (item.insertText.endsWith('()') ? item.insertText.length - 1 : item.insertText.length);
      setCompletionState(null);
      applyEditAndCursor(next, nextPos, nextPos, `Complete ${item.label}`);
    },
    [completionState, cursorOffset, file.content, applyEditAndCursor, visualOffsetToLogical]
  );

  const triggerHover = useCallback(() => {
    const info = getHoverInfo(file, cursorOffset, allFiles, languages);
    const { word } = extractWordAt(file.content, cursorOffset);
    const debugEval =
      isDebugPaused && word && debugVariables.length > 0
        ? evaluateDebugExpression(word, debugVariables)
        : null;

    if (debugEval && !debugEval.isError) {
      setHoverCard({
        symbol: word,
        kind: info?.kind ?? debugEval.type,
        signature: info
          ? `${info.signature}\n[DAP Hover Eval] ${word} = ${debugEval.value} : ${debugEval.type}`
          : `[DAP Hover Eval] ${word} = ${debugEval.value} : ${debugEval.type}`,
        documentation: info?.documentation ?? 'Live evaluated value from active DAP frame.',
        filePath: info?.filePath ?? file.path,
        line: info?.line ?? cursorPos.line,
      });
      return;
    }

    if (info) {
      setHoverCard(info);
    } else {
      setHoverCard(null);
      onNotify('No symbol under cursor for hover info');
    }
  }, [
    file,
    cursorOffset,
    cursorPos.line,
    allFiles,
    languages,
    isDebugPaused,
    debugVariables,
    onNotify,
  ]);

  const triggerGotoDef = useCallback(
    (offsetOverride?: number) => {
      const targetOff = offsetOverride ?? cursorOffset;
      const loc = gotoDefinition(file, targetOff, allFiles);
      if (loc) {
        setHoverCard(null);
        const curPos = offsetToPosition(file.content, targetOff);
        onRecordNavPoint(file.id, curPos.line, curPos.col);
        onGotoLocation(loc);
      } else {
        onNotify('No local definition found for symbol under cursor');
      }
    },
    [file, cursorOffset, allFiles, onGotoLocation, onNotify, onRecordNavPoint]
  );

  const triggerFindReferences = useCallback(() => {
    const res = findAllReferences(file, cursorOffset, allFiles);
    if (res.locations.length > 0) {
      setHoverCard(null);
      onShowReferences(res.symbol, res.locations);
    } else {
      onNotify('No symbol references found under cursor');
    }
  }, [file, cursorOffset, allFiles, onShowReferences, onNotify]);

  const triggerRename = useCallback(() => {
    const { word } = extractWordAt(file.content, cursorOffset);
    if (!word) {
      onNotify('Place cursor on a symbol to rename');
      return;
    }
    setHoverCard(null);
    setCompletionState(null);
    setRenameState({ oldName: word, draft: word });
  }, [file.content, cursorOffset, onNotify]);

  const triggerCodeActions = useCallback(() => {
    const actions = getCodeActions(
      file,
      cursorPos.line,
      diagnostics,
      settings.tabSize,
      settings.insertSpaces
    );
    setCodeActionsMenu(actions);
  }, [file, cursorPos.line, diagnostics, settings.tabSize, settings.insertSpaces]);

  const triggerFormatDocument = useCallback(() => {
    if (file.largeFileMode) {
      onNotify('Formatting is disabled in Large File Mode');
      return;
    }
    const formatted = formatLocalDocument(
      file.content,
      file.language,
      settings.tabSize,
      settings.insertSpaces
    );
    if (formatted !== file.content) {
      const clamped = Math.min(cursorOffset, formatted.length);
      applyEditAndCursor(formatted, clamped, clamped, 'Format document');
      onNotify(`Formatted ${file.name}`);
    } else {
      onNotify(`${file.name} already formatted`);
    }
  }, [file, settings.tabSize, settings.insertSpaces, cursorOffset, applyEditAndCursor, onNotify]);

  // --- Multi-cursor helpers (VS Code Ctrl+D, Ctrl+Shift+L, Ctrl+Alt+Up/Down, Alt+Click) ---

  const getLogicalSel = useCallback(() => {
    const ta = textareaRef.current;
    if (!ta) return { start: cursorOffset, end: cursorOffset };
    return {
      start: visualOffsetToLogical(ta.selectionStart),
      end: visualOffsetToLogical(ta.selectionEnd),
    };
  }, [cursorOffset, visualOffsetToLogical]);

  const handleSelectNextOccurrence = useCallback(() => {
    const { start, end } = getLogicalSel();
    if (start === end) {
      const { word, start: ws, end: we } = extractWordAt(file.content, start);
      if (!word) return;
      setLogicalSelection(ws, we);
      return;
    }

    const needle = file.content.slice(start, end);
    if (!needle) return;
    const lastOffset =
      extraCursors.length > 0
        ? extraCursors[extraCursors.length - 1].offset + extraCursors[extraCursors.length - 1].length
        : end;

    let nextIdx = file.content.indexOf(needle, lastOffset);
    if (nextIdx === -1) nextIdx = file.content.indexOf(needle, 0);
    if (
      nextIdx !== -1 &&
      nextIdx !== start &&
      !extraCursors.some((c) => c.offset === nextIdx)
    ) {
      const nextExtras = [...extraCursors, { offset: nextIdx, length: needle.length }];
      setExtraCursors(nextExtras);
      onCursorChange(offsetToPosition(file.content, start), nextExtras.length);
    }
  }, [file.content, extraCursors, getLogicalSel, setLogicalSelection, onCursorChange]);

  const handleSelectAllOccurrences = useCallback(() => {
    let { start, end } = getLogicalSel();
    if (start === end) {
      const found = extractWordAt(file.content, start);
      if (!found.word) return;
      start = found.start;
      end = found.end;
      setLogicalSelection(start, end);
    }
    const needle = file.content.slice(start, end);
    if (!needle) return;

    const allOffsets: number[] = [];
    let idx = 0;
    while ((idx = file.content.indexOf(needle, idx)) !== -1 && allOffsets.length < 200) {
      if (idx !== start) allOffsets.push(idx);
      idx += Math.max(1, needle.length);
    }
    const nextExtras = allOffsets.map((offset) => ({ offset, length: needle.length }));
    setExtraCursors(nextExtras);
    onCursorChange(offsetToPosition(file.content, start), nextExtras.length);
    if (nextExtras.length > 0) {
      onNotify(`Selected ${nextExtras.length + 1} occurrences of "${needle}"`);
    }
  }, [file.content, getLogicalSel, setLogicalSelection, onCursorChange, onNotify]);

  const handleAddCursorVertical = useCallback(
    (delta: -1 | 1) => {
      const { start } = getLogicalSel();
      const allOffsets = [start, ...extraCursors.map((c) => c.offset)].sort((a, b) => a - b);
      const anchorOffset = delta === -1 ? allOffsets[0] : allOffsets[allOffsets.length - 1];
      const pos = offsetToPosition(file.content, anchorOffset);
      const targetLine = pos.line + delta;
      if (targetLine < 0 || targetLine >= lines.length) return;
      const nextOff =
        lineStartOffset(file.content, targetLine) +
        Math.min(pos.utf16Col, (lines[targetLine] ?? '').length);
      if (nextOff === start || extraCursors.some((c) => c.offset === nextOff)) return;
      const nextExtras = [...extraCursors, { offset: nextOff, length: 0 }];
      setExtraCursors(nextExtras);
      onCursorChange(offsetToPosition(file.content, start), nextExtras.length);
    },
    [file.content, lines, extraCursors, getLogicalSel, onCursorChange]
  );

  const applyMultiCursorEdit = useCallback(
    (
      action:
        | { kind: 'insert'; text: string }
        | { kind: 'insertLines'; perCursor: string[] }
        | { kind: 'backspace' }
        | { kind: 'delete' }
        | { kind: 'move'; delta: -1 | 1 }
    ) => {
      const { start, end } = getLogicalSel();
      const all = [
        { offset: start, length: end - start, isPrimary: true },
        ...extraCursors.map((c) => ({ ...c, isPrimary: false })),
      ].sort((a, b) => a.offset - b.offset);

      if (action.kind === 'move') {
        let primaryNext = start;
        const nextExtras: ExtraCursor[] = [];
        for (const c of all) {
          const moved = Math.max(0, Math.min(file.content.length, c.offset + action.delta));
          if (c.isPrimary) primaryNext = moved;
          else nextExtras.push({ offset: moved, length: 0 });
        }
        setExtraCursors(nextExtras);
        setLogicalSelection(primaryNext, primaryNext);
        return;
      }

      let nextContent = file.content;
      let shift = 0;
      const updatedExtras: ExtraCursor[] = [];
      let primaryOffset = start;

      all.forEach((sel, idx) => {
        let s = sel.offset + shift;
        let e = s + sel.length;
        let replacement = '';

        if (action.kind === 'insert') {
          replacement = action.text;
        } else if (action.kind === 'insertLines') {
          replacement = action.perCursor[idx] ?? action.perCursor[action.perCursor.length - 1] ?? '';
        } else if (action.kind === 'backspace') {
          if (s === e && s > 0) s -= 1;
          replacement = '';
        } else if (action.kind === 'delete') {
          if (s === e && e < nextContent.length) e += 1;
          replacement = '';
        }

        nextContent = nextContent.slice(0, s) + replacement + nextContent.slice(e);
        const newPos = s + replacement.length;
        if (sel.isPrimary) primaryOffset = newPos;
        else updatedExtras.push({ offset: newPos, length: 0 });
        shift += replacement.length - (e - s);
      });

      setExtraCursors(updatedExtras);
      applyEditAndCursor(nextContent, primaryOffset, primaryOffset, 'Multi-cursor edit');
    },
    [extraCursors, file.content, getLogicalSel, setLogicalSelection, applyEditAndCursor]
  );

  // Jump to next/previous diagnostic (F8 / Shift+F8)
  const jumpToDiagnostic = useCallback(
    (direction: 1 | -1) => {
      if (diagnostics.length === 0) {
        onNotify('No errors or warnings in current file');
        return;
      }
      const sorted = [...diagnostics].sort((a, b) => a.line - b.line || a.col - b.col);
      let target = sorted[0];
      if (direction === 1) {
        target =
          sorted.find(
            (d) => d.line > cursorPos.line || (d.line === cursorPos.line && d.col > cursorPos.col)
          ) ?? sorted[0];
      } else {
        target =
          [...sorted]
            .reverse()
            .find(
              (d) => d.line < cursorPos.line || (d.line === cursorPos.line && d.col < cursorPos.col)
            ) ?? sorted[sorted.length - 1];
      }
      const off = lineStartOffset(file.content, target.line) + target.col;
      setLogicalSelection(off, off);
      const visLine = logicalToVisualLine.get(target.line) ?? target.line;
      if (scrollRef.current) {
        const top = Math.max(0, visLine * lineHeight - viewportHeight * 0.35);
        scrollRef.current.scrollTop = top;
        setScrollTop(top);
      }
      onNotify(`${target.severity.toUpperCase()} (Ln ${target.line + 1}): ${target.message}`);
    },
    [diagnostics, cursorPos.line, cursorPos.col, file.content, setLogicalSelection, logicalToVisualLine, lineHeight, viewportHeight, onNotify]
  );

  const toggleFold = useCallback((lineIdx: number) => {
    setFoldedStarts((prev) => {
      const next = new Set(prev);
      if (next.has(lineIdx)) next.delete(lineIdx);
      else next.add(lineIdx);
      return next;
    });
  }, []);

  const foldAtCursor = useCallback(() => {
    const enclosing = [...foldRegions]
      .reverse()
      .find((r) => cursorPos.line >= r.startLine && cursorPos.line <= r.endLine);
    if (enclosing) {
      setFoldedStarts((prev) => new Set(prev).add(enclosing.startLine));
    }
  }, [foldRegions, cursorPos.line]);

  const unfoldAtCursor = useCallback(() => {
    setFoldedStarts((prev) => {
      const next = new Set(prev);
      for (const start of prev) {
        const end = foldMap.get(start);
        if (end !== undefined && cursorPos.line >= start && cursorPos.line <= end) {
          next.delete(start);
        }
      }
      return next;
    });
  }, [foldMap, cursorPos.line]);

  const jumpToMatchingBracket = useCallback(() => {
    const pair = findMatchingBracket(file.content, cursorOffset);
    if (!pair) {
      onNotify('Place cursor adjacent to a bracket to jump');
      return;
    }
    const target = Math.abs(cursorOffset - pair[0]) <= 1 ? pair[1] : pair[0];
    setLogicalSelection(target, target);
    const targetLine = offsetToPosition(file.content, target).line;
    const visLine = logicalToVisualLine.get(targetLine) ?? targetLine;
    if (scrollRef.current) {
      const top = Math.max(0, visLine * lineHeight - viewportHeight * 0.35);
      scrollRef.current.scrollTop = top;
      setScrollTop(top);
    }
  }, [file.content, cursorOffset, setLogicalSelection, logicalToVisualLine, lineHeight, viewportHeight, onNotify]);

  const foldToLevel = useCallback(
    (level: number) => {
      const next = new Set<number>();
      for (const r of foldRegions) {
        const depth = foldDepthMap.get(r.startLine) ?? 1;
        if (depth === level) next.add(r.startLine);
      }
      setFoldedStarts(next);
      onNotify(`Folded level ${level} (${next.size} region${next.size === 1 ? '' : 's'})`);
    },
    [foldRegions, foldDepthMap, onNotify]
  );

  const openPeekWidget = useCallback(
    (mode: 'definition' | 'references', explicitWord?: string) => {
      const targetWord = explicitWord ?? extractWordAt(file.content, cursorOffset).word;
      if (!targetWord) {
        onNotify('Place cursor on a symbol to peek');
        return;
      }
      if (mode === 'definition') {
        const def = gotoDefinition(file, cursorOffset, allFiles);
        if (!def) {
          onNotify(`No definition found for "${targetWord}"`);
          return;
        }
        setPeekWidget({
          title: `Peek Definition · ${targetWord}`,
          locations: [def],
          activeIdx: 0,
        });
      } else {
        let locations: SymbolLocation[] = [];
        if (explicitWord) {
          const escaped = explicitWord.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const re = new RegExp(`\\b${escaped}\\b`, 'g');
          for (const wf of allFiles) {
            if (wf.largeFileMode) continue;
            const wfLines = wf.content.split('\n');
            for (let li = 0; li < wfLines.length; li++) {
              re.lastIndex = 0;
              let m: RegExpExecArray | null;
              while ((m = re.exec(wfLines[li])) !== null) {
                locations.push({
                  fileId: wf.id,
                  filePath: wf.path,
                  line: li,
                  col: m.index,
                  lineText: wfLines[li],
                  symbol: explicitWord,
                });
              }
            }
          }
        } else {
          locations = findAllReferences(file, cursorOffset, allFiles).locations;
        }
        if (locations.length === 0) {
          onNotify(`No references found for "${targetWord}"`);
          return;
        }
        setPeekWidget({
          title: `Peek References · ${targetWord} (${locations.length})`,
          locations,
          activeIdx: 0,
        });
      }
    },
    [file, cursorOffset, allFiles, onNotify]
  );

  const jumpBookmark = useCallback(
    (delta: 1 | -1) => {
      if (bookmarks.length === 0) {
        onNotify('No bookmarks in current file (Ctrl+Alt+K to toggle)');
        return;
      }
      const sorted = [...bookmarks].sort((a, b) => a - b);
      let target = sorted[0];
      if (delta === 1) {
        target = sorted.find((l) => l > cursorPos.line) ?? sorted[0];
      } else {
        target = [...sorted].reverse().find((l) => l < cursorPos.line) ?? sorted[sorted.length - 1];
      }
      const off = lineStartOffset(file.content, target);
      setLogicalSelection(off, off);
      const visLine = logicalToVisualLine.get(target) ?? target;
      if (scrollRef.current) {
        const top = Math.max(0, visLine * lineHeight - viewportHeight * 0.35);
        scrollRef.current.scrollTop = top;
        setScrollTop(top);
      }
      onNotify(`Jumped to bookmark on line ${target + 1}`);
    },
    [bookmarks, cursorPos.line, file.content, setLogicalSelection, logicalToVisualLine, lineHeight, viewportHeight, onNotify]
  );

  const handleReplaceColorHex = useCallback(
    (lineIdx: number, startCol: number, endCol: number, nextHex: string) => {
      const base = lineStartOffset(file.content, lineIdx);
      const next =
        file.content.slice(0, base + startCol) +
        nextHex +
        file.content.slice(base + endCol);
      applyEditAndCursor(next, base + startCol + nextHex.length, base + startCol + nextHex.length, 'Update CSS color');
    },
    [file.content, applyEditAndCursor]
  );

  // Execute commands dispatched from Command Palette directly on this EditorPane
  useEffect(() => {
    if (!commandRequest) return;
    const { start, end } = getLogicalSel();
    switch (commandRequest.id) {
      case 'fold':
        foldAtCursor();
        break;
      case 'unfold':
        unfoldAtCursor();
        break;
      case 'foldAll':
        setFoldedStarts(new Set(foldRegions.map((r) => r.startLine)));
        break;
      case 'unfoldAll':
        setFoldedStarts(new Set());
        break;
      case 'foldLevel1':
        foldToLevel(1);
        break;
      case 'foldLevel2':
        foldToLevel(2);
        break;
      case 'foldLevel3':
        foldToLevel(3);
        break;
      case 'foldLevel4':
        foldToLevel(4);
        break;
      case 'selectAllOccurrences':
        handleSelectAllOccurrences();
        break;
      case 'addCursorAbove':
        handleAddCursorVertical(-1);
        break;
      case 'addCursorBelow':
        handleAddCursorVertical(1);
        break;
      case 'toggleLineComment': {
        const res = toggleCommentSelection(file.content, start, end, file.language);
        applyEditAndCursor(res.content, res.selStart, res.selEnd, 'Toggle line comment');
        break;
      }
      case 'toggleBlockComment': {
        const res = toggleBlockComment(file.content, start, end, file.language);
        applyEditAndCursor(res.content, res.selStart, res.selEnd, 'Toggle block comment');
        break;
      }
      case 'indentLine': {
        const res = indentLines(file.content, start, end, settings.tabSize, settings.insertSpaces);
        applyEditAndCursor(res.content, res.selStart, res.selEnd, 'Indent line');
        break;
      }
      case 'outdentLine': {
        const res = outdentLines(file.content, start, end, settings.tabSize, settings.insertSpaces);
        applyEditAndCursor(res.content, res.selStart, res.selEnd, 'Outdent line');
        break;
      }
      case 'moveLineUp': {
        const res = moveLines(file.content, start, end, -1);
        applyEditAndCursor(res.content, res.selStart, res.selEnd, 'Move line up');
        break;
      }
      case 'moveLineDown': {
        const res = moveLines(file.content, start, end, 1);
        applyEditAndCursor(res.content, res.selStart, res.selEnd, 'Move line down');
        break;
      }
      case 'duplicateLineUp': {
        const res = duplicateLines(file.content, start, end, 'up');
        applyEditAndCursor(res.content, res.selStart, res.selEnd, 'Copy line up');
        break;
      }
      case 'duplicateLineDown': {
        const res = duplicateLines(file.content, start, end, 'down');
        applyEditAndCursor(res.content, res.selStart, res.selEnd, 'Copy line down');
        break;
      }
      case 'deleteLine': {
        const res = deleteLines(file.content, start, end);
        applyEditAndCursor(res.content, res.selStart, res.selEnd, 'Delete line');
        break;
      }
      case 'insertLineBelow': {
        const res = insertLineRelative(
          file.content,
          end,
          'below',
          settings.tabSize,
          settings.insertSpaces
        );
        applyEditAndCursor(res.content, res.selStart, res.selEnd, 'Insert line below');
        break;
      }
      case 'insertLineAbove': {
        const res = insertLineRelative(
          file.content,
          start,
          'above',
          settings.tabSize,
          settings.insertSpaces
        );
        applyEditAndCursor(res.content, res.selStart, res.selEnd, 'Insert line above');
        break;
      }
      case 'joinLines': {
        const res = joinLines(file.content, start, end);
        applyEditAndCursor(res.content, res.selStart, res.selEnd, 'Join lines');
        break;
      }
      case 'sortLinesAsc': {
        const res = sortSelectedLines(file.content, start, end, true);
        applyEditAndCursor(res.content, res.selStart, res.selEnd, 'Sort lines ascending');
        break;
      }
      case 'sortLinesDesc': {
        const res = sortSelectedLines(file.content, start, end, false);
        applyEditAndCursor(res.content, res.selStart, res.selEnd, 'Sort lines descending');
        break;
      }
      case 'transformUpper': {
        const res = transformSelectionCase(file.content, start, end, 'upper');
        applyEditAndCursor(res.content, res.selStart, res.selEnd, 'Transform to uppercase');
        break;
      }
      case 'transformLower': {
        const res = transformSelectionCase(file.content, start, end, 'lower');
        applyEditAndCursor(res.content, res.selStart, res.selEnd, 'Transform to lowercase');
        break;
      }
      case 'transformTitle': {
        const res = transformSelectionCase(file.content, start, end, 'title');
        applyEditAndCursor(res.content, res.selStart, res.selEnd, 'Transform to title case');
        break;
      }
      case 'trimTrailingWhitespace': {
        const res = trimTrailingWhitespace(file.content);
        if (res.trimmedLines > 0) {
          const pos = Math.min(start, res.content.length);
          applyEditAndCursor(res.content, pos, pos, 'Trim trailing whitespace');
          onNotify(`Trimmed trailing whitespace on ${res.trimmedLines} line(s)`);
        } else {
          onNotify('No trailing whitespace found');
        }
        break;
      }
      case 'organizeImports': {
        const organized = organizeImportsInContent(file.content, file.language);
        if (organized !== file.content) {
          const pos = Math.min(start, organized.length);
          applyEditAndCursor(organized, pos, pos, 'Organize imports');
          onNotify('Organized and deduplicated imports');
        } else {
          onNotify('Imports already organized');
        }
        break;
      }
      case 'formatSelection': {
        if (start === end) {
          triggerFormatDocument();
        } else {
          const res = formatSelectionRange(
            file.content,
            start,
            end,
            file.language,
            settings.tabSize,
            settings.insertSpaces
          );
          applyEditAndCursor(res.content, res.selStart, res.selEnd, 'Format selection');
          onNotify('Formatted selected range');
        }
        break;
      }
      case 'gotoBracket':
        jumpToMatchingBracket();
        break;
      case 'expandSelection': {
        selectionStackRef.current.push({ start, end });
        const next = expandSelectionRange(file.content, start, end);
        setLogicalSelection(next.selStart, next.selEnd);
        break;
      }
      case 'shrinkSelection': {
        const prev = selectionStackRef.current.pop();
        if (prev) setLogicalSelection(prev.start, prev.end);
        else onNotify('Selection history empty');
        break;
      }
      case 'nextProblem':
        jumpToDiagnostic(1);
        break;
      case 'prevProblem':
        jumpToDiagnostic(-1);
        break;
      case 'triggerSuggest':
        triggerAutocomplete(start);
        break;
      case 'triggerHover':
        triggerHover();
        break;
      case 'gotoDefinition':
        triggerGotoDef();
        break;
      case 'gotoTypeDefinition':
      case 'gotoImplementation':
      case 'gotoDeclaration': {
        const kindMap = {
          gotoTypeDefinition: 'type',
          gotoImplementation: 'implementation',
          gotoDeclaration: 'declaration',
        } as const;
        const { word } = extractWordAt(file.content, start);
        const found = resolveSymbolKindJump(allFiles, word, kindMap[commandRequest.id]);
        if (found) {
          onRecordNavPoint(file.id, cursorPos.line, cursorPos.col);
          onGotoLocation(found);
        } else {
          triggerGotoDef(start);
        }
        break;
      }
      case 'peekDefinition':
        openPeekWidget('definition');
        break;
      case 'peekReferences':
        openPeekWidget('references');
        break;
      case 'findReferences':
        triggerFindReferences();
        break;
      case 'renameSymbol':
        triggerRename();
        break;
      case 'codeActions':
        triggerCodeActions();
        break;
      case 'formatDocument':
        triggerFormatDocument();
        break;
      case 'toggleBookmark':
        onToggleBookmark?.(cursorPos.line);
        break;
      case 'nextBookmark':
        jumpBookmark(1);
        break;
      case 'prevBookmark':
        jumpBookmark(-1);
        break;
      case 'openMergeEditor':
        onOpenMergeEditor?.();
        break;
      case 'toggleHexView':
        onToggleHexView?.();
        break;
      case 'showCallHierarchy': {
        const { word } = extractWordAt(file.content, start);
        if (word) onShowCallHierarchy?.(word);
        else onNotify('Place cursor on a function identifier to inspect Call Hierarchy');
        break;
      }
      case 'showTypeHierarchy': {
        const { word } = extractWordAt(file.content, start);
        if (word) onShowTypeHierarchy?.(word);
        else onNotify('Place cursor on a type/struct/interface identifier to inspect Type Hierarchy');
        break;
      }
      case 'sendSelectionToTerminal': {
        const selected =
          end > start
            ? file.content.slice(start, end)
            : (lines[cursorPos.line] ?? '').trim();
        if (selected.trim()) {
          onSendToTerminal?.(selected.trim());
        } else {
          onNotify('Select text or place cursor on a non-empty line to send to terminal');
        }
        break;
      }
    }
  }, [commandRequest]);

  const jumpToMatch = useCallback(
    (idx: number) => {
      if (matches.length === 0) return;
      const safeIdx = ((idx % matches.length) + matches.length) % matches.length;
      setActiveMatchIdx(safeIdx);
      const m = matches[safeIdx];
      const visLine = logicalToVisualLine.get(m.line) ?? m.line;
      const targetTop = Math.max(0, visLine * lineHeight - viewportHeight * 0.35);
      if (scrollRef.current) {
        scrollRef.current.scrollTop = targetTop;
        setScrollTop(targetTop);
      }
      setLogicalSelection(m.startOffset, m.endOffset);
    },
    [matches, logicalToVisualLine, lineHeight, viewportHeight, setLogicalSelection]
  );

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const ta = e.currentTarget;
    const mod = e.ctrlKey || e.metaKey;
    const { start: selStart, end: selEnd } = getLogicalSel();

    // Autocomplete popup keyboard handling
    if (completionState && completionState.items.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setCompletionState((s) =>
          s ? { ...s, selectedIdx: (s.selectedIdx + 1) % s.items.length } : null
        );
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setCompletionState((s) =>
          s
            ? { ...s, selectedIdx: (s.selectedIdx - 1 + s.items.length) % s.items.length }
            : null
        );
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        acceptCompletion(completionState.items[completionState.selectedIdx]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setCompletionState(null);
        return;
      }
    }

    const moveCaret = (nextOffset: number) => {
      const clamped = Math.max(0, Math.min(file.content.length, nextOffset));
      setLogicalSelection(clamped, clamped);
    };

    const getLineBounds = (offset: number) => {
      const start = file.content.lastIndexOf('\n', Math.max(0, offset - 1)) + 1;
      const rawEnd = file.content.indexOf('\n', offset);
      const end = rawEnd === -1 ? file.content.length : rawEnd;
      return { start, end };
    };

    const moveVertical = (delta: number) => {
      const pos = offsetToPosition(file.content, selStart);
      const targetLine = Math.max(0, Math.min(lines.length - 1, pos.line + delta));
      const base = lineStartOffset(file.content, targetLine);
      const targetCol = Math.min(pos.utf16Col, (lines[targetLine] ?? '').length);
      moveCaret(base + targetCol);
    };

    if (e.key === 'Escape') {
      if (hoverCard || codeActionsMenu || renameState || peekWidget) {
        e.preventDefault();
        setHoverCard(null);
        setCodeActionsMenu(null);
        setRenameState(null);
        setPeekWidget(null);
        return;
      }
      if (extraCursors.length > 0) {
        e.preventDefault();
        setExtraCursors([]);
        onCursorChange(offsetToPosition(file.content, selStart), 0);
        return;
      }
      if (settings.keymapMode === 'vim' && vimMode !== 'NORMAL') {
        e.preventDefault();
        pendingVimOpRef.current = null;
        onVimModeChange('NORMAL');
        return;
      }
    }

    // Phase 3 Vim modal keybindings
    if (settings.keymapMode === 'vim' && vimMode === 'NORMAL') {
      if (mod && e.key.toLowerCase() === 'r') {
        e.preventDefault();
        onRedo();
        return;
      }
      if (!mod && !e.altKey) {
        const key = e.key;
        if (key === 'i') {
          e.preventDefault();
          pendingVimOpRef.current = null;
          onVimModeChange('INSERT');
          return;
        }
        if (key === 'a') {
          e.preventDefault();
          pendingVimOpRef.current = null;
          const { end } = getLineBounds(selStart);
          moveCaret(Math.min(end, selStart + 1));
          onVimModeChange('INSERT');
          return;
        }
        if (key === 'o') {
          e.preventDefault();
          pendingVimOpRef.current = null;
          const res = insertLineRelative(
            file.content,
            selStart,
            'below',
            settings.tabSize,
            settings.insertSpaces
          );
          applyEditAndCursor(res.content, res.selStart, res.selEnd, 'Vim open line');
          onVimModeChange('INSERT');
          return;
        }
        if (key === 'O') {
          e.preventDefault();
          pendingVimOpRef.current = null;
          const res = insertLineRelative(
            file.content,
            selStart,
            'above',
            settings.tabSize,
            settings.insertSpaces
          );
          applyEditAndCursor(res.content, res.selStart, res.selEnd, 'Vim open line above');
          onVimModeChange('INSERT');
          return;
        }
        if (key === 'h') {
          e.preventDefault();
          pendingVimOpRef.current = null;
          const { start } = getLineBounds(selStart);
          moveCaret(Math.max(start, selStart - 1));
          return;
        }
        if (key === 'l') {
          e.preventDefault();
          pendingVimOpRef.current = null;
          const { end } = getLineBounds(selStart);
          moveCaret(Math.min(end, selStart + 1));
          return;
        }
        if (key === 'j') {
          e.preventDefault();
          pendingVimOpRef.current = null;
          moveVertical(1);
          return;
        }
        if (key === 'k') {
          e.preventDefault();
          pendingVimOpRef.current = null;
          moveVertical(-1);
          return;
        }
        if (key === '0') {
          e.preventDefault();
          pendingVimOpRef.current = null;
          moveCaret(getLineBounds(selStart).start);
          return;
        }
        if (key === '$') {
          e.preventDefault();
          pendingVimOpRef.current = null;
          moveCaret(getLineBounds(selStart).end);
          return;
        }
        if (key === 'u') {
          e.preventDefault();
          pendingVimOpRef.current = null;
          onUndo();
          return;
        }
        if (key === 'd') {
          e.preventDefault();
          if (pendingVimOpRef.current === 'd') {
            pendingVimOpRef.current = null;
            const res = deleteLines(file.content, selStart, selEnd);
            applyEditAndCursor(res.content, res.selStart, res.selEnd, 'Vim dd delete line');
          } else {
            pendingVimOpRef.current = 'd';
          }
          return;
        }
        if (key.length === 1 || key === 'Backspace' || key === 'Delete' || key === 'Enter') {
          e.preventDefault();
          pendingVimOpRef.current = null;
          return;
        }
      }
    }

    // Phase 3 Emacs keybindings
    if (settings.keymapMode === 'emacs' && e.ctrlKey && !e.metaKey && !e.altKey) {
      const k = e.key.toLowerCase();
      if (k === 'a') {
        e.preventDefault();
        moveCaret(getLineBounds(selStart).start);
        return;
      }
      if (k === 'e') {
        e.preventDefault();
        moveCaret(getLineBounds(selStart).end);
        return;
      }
      if (k === 'n') {
        e.preventDefault();
        moveVertical(1);
        return;
      }
      if (k === 'p') {
        e.preventDefault();
        moveVertical(-1);
        return;
      }
      if (k === 'k') {
        e.preventDefault();
        const { end } = getLineBounds(selStart);
        const killEnd = selStart === end && end < file.content.length ? end + 1 : end;
        const next = file.content.slice(0, selStart) + file.content.slice(killEnd);
        applyEditAndCursor(next, selStart, selStart, 'Emacs kill line');
        return;
      }
    }

    // Phase 8 Sublime Text keymap bindings
    if (settings.keymapMode === 'sublime' && mod && !e.altKey) {
      const k = e.key.toLowerCase();
      if (!e.shiftKey && k === 'j') {
        e.preventDefault();
        const { start, end } = getLineBounds(selStart);
        if (end < file.content.length) {
          const nextLineEnd = file.content.indexOf('\n', end + 1);
          const tail = file.content.slice(end + 1, nextLineEnd === -1 ? undefined : nextLineEnd).trimStart();
          const next =
            file.content.slice(0, end) +
            (end > start ? ' ' : '') +
            tail +
            (nextLineEnd === -1 ? '' : file.content.slice(nextLineEnd));
          applyEditAndCursor(next, end, end, 'Sublime join lines');
        }
        return;
      }
      if (e.shiftKey && k === 'd') {
        e.preventDefault();
        const { start, end } = getLineBounds(selStart);
        const lineStr = file.content.slice(start, end);
        const next = file.content.slice(0, end) + '\n' + lineStr + file.content.slice(end);
        const newPos = end + 1 + (selStart - start);
        applyEditAndCursor(next, newPos, newPos, 'Sublime duplicate line');
        return;
      }
      if (e.shiftKey && k === 'k') {
        e.preventDefault();
        const { start, end } = getLineBounds(selStart);
        const delStart = start > 0 && end === file.content.length ? start - 1 : start;
        const delEnd = end < file.content.length ? end + 1 : end;
        const next = file.content.slice(0, delStart) + file.content.slice(delEnd);
        applyEditAndCursor(next, delStart, delStart, 'Sublime delete line');
        return;
      }
    }

    // VS Code Intelligence & Diagnostics shortcuts
    if (mod && e.code === 'Space') {
      e.preventDefault();
      triggerAutocomplete(selStart);
      return;
    }
    if (mod && !e.shiftKey && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      triggerHover();
      return;
    }
    if (e.key === 'F12' && e.altKey && !e.shiftKey) {
      e.preventDefault();
      openPeekWidget('definition');
      return;
    }
    if (e.key === 'F12' && e.altKey && e.shiftKey) {
      e.preventDefault();
      openPeekWidget('references');
      return;
    }
    if (e.key === 'F12' && !e.shiftKey) {
      e.preventDefault();
      triggerGotoDef();
      return;
    }
    if (e.key === 'F12' && e.shiftKey) {
      e.preventDefault();
      triggerFindReferences();
      return;
    }
    if (e.key === 'F2') {
      e.preventDefault();
      triggerRename();
      return;
    }
    if (e.key === 'F8') {
      e.preventDefault();
      jumpToDiagnostic(e.shiftKey ? -1 : 1);
      return;
    }
    if (e.key === 'F3') {
      e.preventDefault();
      if (!findBarOpen) onOpenFindBar('find');
      else jumpToMatch(e.shiftKey ? activeMatchIdx - 1 : activeMatchIdx + 1);
      return;
    }
    if (mod && e.key === '.') {
      e.preventDefault();
      triggerCodeActions();
      return;
    }
    if (e.shiftKey && e.altKey && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      triggerFormatDocument();
      return;
    }
    if (e.shiftKey && e.altKey && e.key.toLowerCase() === 'o') {
      e.preventDefault();
      const organized = organizeImportsInContent(file.content, file.language);
      if (organized !== file.content) {
        applyEditAndCursor(organized, Math.min(selStart, organized.length), Math.min(selStart, organized.length), 'Organize imports');
        onNotify('Organized imports');
      } else {
        onNotify('Imports already organized');
      }
      return;
    }
    // Phase 5 Bookmarks: Ctrl+Alt+K toggle, Ctrl+Alt+L next, Ctrl+Alt+J prev
    if (mod && e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      onToggleBookmark?.(cursorPos.line);
      return;
    }
    if (mod && e.altKey && !e.shiftKey && e.key.toLowerCase() === 'l') {
      e.preventDefault();
      jumpBookmark(1);
      return;
    }
    if (mod && e.altKey && !e.shiftKey && e.key.toLowerCase() === 'j') {
      e.preventDefault();
      jumpBookmark(-1);
      return;
    }
    // Phase 6: Shift+Alt+H -> Call Hierarchy; Ctrl+Alt+Enter -> Send Selection/Line to Terminal
    if (e.shiftKey && e.altKey && !mod && e.key.toLowerCase() === 'h') {
      e.preventDefault();
      const { word } = extractWordAt(file.content, selStart);
      if (word) onShowCallHierarchy?.(word);
      return;
    }
    if (mod && e.altKey && e.key === 'Enter') {
      e.preventDefault();
      const selected =
        selEnd > selStart
          ? file.content.slice(selStart, selEnd)
          : (lines[cursorPos.line] ?? '').trim();
      if (selected.trim()) onSendToTerminal?.(selected.trim());
      return;
    }

    // VS Code Core Editing & Navigation Shortcuts
    if (mod && e.key.toLowerCase() === 's') {
      e.preventDefault();
      onSave();
      return;
    }
    if (mod && !e.shiftKey && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      onUndo();
      return;
    }
    if (mod && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) {
      e.preventDefault();
      onRedo();
      return;
    }

    // VS Code Whole-line Copy / Cut when no text is selected
    if (mod && !e.shiftKey && !e.altKey && (e.key.toLowerCase() === 'c' || e.key.toLowerCase() === 'x') && selStart === selEnd && extraCursors.length === 0) {
      e.preventDefault();
      const { start: ls, end: le } = getLineBounds(selStart);
      const hasNl = le < file.content.length && file.content[le] === '\n';
      const lineWithNl = file.content.slice(ls, hasNl ? le + 1 : le) + (hasNl ? '' : '\n');
      lineClipboardRef.current = lineWithNl;
      void navigator.clipboard?.writeText(lineWithNl).catch(() => {});
      if (e.key.toLowerCase() === 'x') {
        const res = deleteLines(file.content, selStart, selEnd);
        applyEditAndCursor(res.content, res.selStart, res.selEnd, 'Cut line');
      } else {
        onNotify('Copied current line');
      }
      return;
    }

    // Multi-cursor shortcuts: Ctrl+D, Ctrl+Shift+L, Ctrl+Alt+Up/Down
    if (mod && !e.shiftKey && e.key.toLowerCase() === 'd') {
      e.preventDefault();
      handleSelectNextOccurrence();
      return;
    }
    if (mod && e.shiftKey && e.key.toLowerCase() === 'l') {
      e.preventDefault();
      handleSelectAllOccurrences();
      return;
    }
    if (mod && e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      handleAddCursorVertical(e.key === 'ArrowUp' ? -1 : 1);
      return;
    }

    // Select Line (Ctrl+L)
    if (mod && !e.shiftKey && e.key.toLowerCase() === 'l') {
      e.preventDefault();
      const range = selectLineRange(file.content, selStart, selEnd);
      setLogicalSelection(range.selStart, range.selEnd);
      return;
    }

    // Smart Home key (Home / Shift+Home)
    if (e.key === 'Home' && !mod && !e.altKey && extraCursors.length === 0) {
      e.preventDefault();
      const target = computeSmartHomeOffset(file.content, selStart);
      if (e.shiftKey) {
        setLogicalSelection(Math.min(target, selEnd), Math.max(target, selEnd));
      } else {
        setLogicalSelection(target, target);
      }
      return;
    }

    // Expand / Shrink Selection (Shift+Alt+Right / Shift+Alt+Left)
    if (e.shiftKey && e.altKey && e.key === 'ArrowRight') {
      e.preventDefault();
      selectionStackRef.current.push({ start: selStart, end: selEnd });
      const expanded = expandSelectionRange(file.content, selStart, selEnd);
      setLogicalSelection(expanded.selStart, expanded.selEnd);
      return;
    }
    if (e.shiftKey && e.altKey && e.key === 'ArrowLeft') {
      e.preventDefault();
      const prev = selectionStackRef.current.pop();
      if (prev) setLogicalSelection(prev.start, prev.end);
      return;
    }

    // Comments: Ctrl+/ (Line) & Shift+Alt+A (Block)
    if (mod && e.key === '/') {
      e.preventDefault();
      const res = toggleCommentSelection(file.content, selStart, selEnd, file.language);
      applyEditAndCursor(res.content, res.selStart, res.selEnd, 'Toggle line comment');
      return;
    }
    if (e.shiftKey && e.altKey && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      const res = toggleBlockComment(file.content, selStart, selEnd, file.language);
      applyEditAndCursor(res.content, res.selStart, res.selEnd, 'Toggle block comment');
      return;
    }

    // Code Folding & Bracket Jump: Ctrl+Shift+[ / ], Ctrl+Shift+\
    if (mod && e.shiftKey && e.code === 'BracketLeft') {
      e.preventDefault();
      foldAtCursor();
      return;
    }
    if (mod && e.shiftKey && e.code === 'BracketRight') {
      e.preventDefault();
      unfoldAtCursor();
      return;
    }
    if (mod && e.shiftKey && e.code === 'Backslash') {
      e.preventDefault();
      jumpToMatchingBracket();
      return;
    }

    // Indent / Outdent Line: Ctrl+] / Ctrl+[
    if (mod && !e.shiftKey && e.code === 'BracketRight') {
      e.preventDefault();
      const res = indentLines(file.content, selStart, selEnd, settings.tabSize, settings.insertSpaces);
      applyEditAndCursor(res.content, res.selStart, res.selEnd, 'Indent line');
      return;
    }
    if (mod && !e.shiftKey && e.code === 'BracketLeft') {
      e.preventDefault();
      const res = outdentLines(file.content, selStart, selEnd, settings.tabSize, settings.insertSpaces);
      applyEditAndCursor(res.content, res.selStart, res.selEnd, 'Outdent line');
      return;
    }

    // Move Lines (Alt+Up/Down) & Duplicate Lines (Shift+Alt+Up/Down)
    if (e.altKey && !e.shiftKey && !mod && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      const res = moveLines(file.content, selStart, selEnd, e.key === 'ArrowUp' ? -1 : 1);
      applyEditAndCursor(res.content, res.selStart, res.selEnd, 'Move line');
      return;
    }
    if (e.altKey && e.shiftKey && !mod && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      const res = duplicateLines(
        file.content,
        selStart,
        selEnd,
        e.key === 'ArrowUp' ? 'up' : 'down'
      );
      applyEditAndCursor(res.content, res.selStart, res.selEnd, 'Duplicate line');
      return;
    }

    // Delete Line (Ctrl+Shift+K)
    if (mod && e.shiftKey && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      const res = deleteLines(file.content, selStart, selEnd);
      applyEditAndCursor(res.content, res.selStart, res.selEnd, 'Delete line');
      return;
    }

    // Insert Line Below (Ctrl+Enter) & Above (Ctrl+Shift+Enter)
    if (mod && e.key === 'Enter') {
      e.preventDefault();
      const res = insertLineRelative(
        file.content,
        e.shiftKey ? selStart : selEnd,
        e.shiftKey ? 'above' : 'below',
        settings.tabSize,
        settings.insertSpaces
      );
      applyEditAndCursor(
        res.content,
        res.selStart,
        res.selEnd,
        e.shiftKey ? 'Insert line above' : 'Insert line below'
      );
      return;
    }

    // Full Multi-Cursor Editing (typing, Backspace, Delete, Enter, Tab, Arrows)
    if (extraCursors.length > 0 && !mod && !e.altKey) {
      if (e.key === 'Backspace') {
        e.preventDefault();
        applyMultiCursorEdit({ kind: 'backspace' });
        return;
      }
      if (e.key === 'Delete') {
        e.preventDefault();
        applyMultiCursorEdit({ kind: 'delete' });
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        applyMultiCursorEdit({ kind: 'insert', text: '\n' });
        return;
      }
      if (e.key === 'Tab') {
        e.preventDefault();
        const unit = settings.insertSpaces ? ' '.repeat(settings.tabSize) : '\t';
        applyMultiCursorEdit({ kind: 'insert', text: unit });
        return;
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        applyMultiCursorEdit({ kind: 'move', delta: e.key === 'ArrowLeft' ? -1 : 1 });
        return;
      }
      if (e.key.length === 1) {
        e.preventDefault();
        applyMultiCursorEdit({ kind: 'insert', text: e.key });
        return;
      }
    }

    // Tab / Shift+Tab (VS Code tabstops, Emmet, VS Code snippets, multi-line indent & outdent)
    if (e.key === 'Tab') {
      e.preventDefault();
      if (e.shiftKey) {
        const res = outdentLines(
          file.content,
          selStart,
          selEnd,
          settings.tabSize,
          settings.insertSpaces
        );
        applyEditAndCursor(res.content, res.selStart, res.selEnd, 'Outdent');
        return;
      }
      // Step through queued VS Code snippet tabstops ($1, $2, ...)
      if (snippetTabstopsRef.current.length > 0) {
        const nextStop = snippetTabstopsRef.current.shift()!;
        const s = Math.min(nextStop.start, file.content.length);
        const en = Math.min(nextStop.end, file.content.length);
        setLogicalSelection(s, en);
        return;
      }
      const selected = file.content.slice(selStart, selEnd);
      if (selStart !== selEnd && selected.includes('\n')) {
        const res = indentLines(
          file.content,
          selStart,
          selEnd,
          settings.tabSize,
          settings.insertSpaces
        );
        applyEditAndCursor(res.content, res.selStart, res.selEnd, 'Indent selection');
        return;
      }
      if (selStart === selEnd) {
        const ls = file.content.lastIndexOf('\n', Math.max(0, selStart - 1)) + 1;
        const linePrefix = file.content.slice(ls, selStart);
        const baseIndent = linePrefix.match(/^[ \t]*/)?.[0] ?? '';
        const indentUnit = settings.insertSpaces ? ' '.repeat(settings.tabSize) : '\t';

        // 1. Try Emmet abbreviation expansion (HTML/TSX/JSX/Markdown)
        const emmet = expandEmmet(linePrefix, file.language, indentUnit, baseIndent);
        if (emmet) {
          const replaceStart = selStart - emmet.triggerLength;
          const next =
            file.content.slice(0, replaceStart) +
            emmet.expanded +
            file.content.slice(selStart);
          const nextCaret = replaceStart + emmet.cursorOffset;
          applyEditAndCursor(next, nextCaret, nextCaret, 'Expand Emmet');
          return;
        }
        // 2. Try VS Code snippet with placeholders ($1/${1:name}) & variables ($TM_FILENAME, etc.)
        const trigMatch = /([A-Za-z_][A-Za-z0-9_]*)$/.exec(linePrefix);
        if (trigMatch) {
          const trigger = trigMatch[1];
          const vsSnip = expandVsCodeSnippet(
            trigger,
            file.language,
            file.name,
            cursorPos.line + 1,
            baseIndent
          );
          if (vsSnip) {
            const replaceStart = selStart - trigger.length;
            const next =
              file.content.slice(0, replaceStart) +
              vsSnip.text +
              file.content.slice(selStart);
            const absStops = vsSnip.tabstops.map((s) => ({
              start: replaceStart + s.start,
              end: replaceStart + s.end,
            }));
            const [firstStop, ...restStops] = absStops;
            snippetTabstopsRef.current = restStops;
            if (firstStop) {
              applyEditAndCursor(next, firstStop.start, firstStop.end, 'Expand snippet');
            } else {
              const endPos = replaceStart + vsSnip.text.length;
              applyEditAndCursor(next, endPos, endPos, 'Expand snippet');
            }
            return;
          }
        }
        // 3. Fallback quick snippets
        const snip = expandSnippet(file.content, selStart, file.language);
        if (snip) {
          applyEditAndCursor(snip.content, snip.cursor, snip.cursor, 'Expand snippet');
          return;
        }
      }
      const indentUnit = settings.insertSpaces ? ' '.repeat(settings.tabSize) : '\t';
      const next = file.content.slice(0, selStart) + indentUnit + file.content.slice(selEnd);
      const pos = selStart + indentUnit.length;
      applyEditAndCursor(next, pos, pos, 'Indent');
      return;
    }

    // Smart Backspace: delete empty auto-closed pairs () [] {} "" '' `` at once
    if (
      e.key === 'Backspace' &&
      settings.autoCloseBrackets &&
      selStart === selEnd &&
      selStart > 0 &&
      selStart < file.content.length
    ) {
      const prevCh = file.content[selStart - 1];
      const nextCh = file.content[selStart];
      if (autoCloseChar(prevCh) === nextCh) {
        e.preventDefault();
        const next = file.content.slice(0, selStart - 1) + file.content.slice(selStart + 1);
        applyEditAndCursor(next, selStart - 1, selStart - 1, 'Delete bracket pair');
        return;
      }
    }

    // Smart Enter: expand {|} / [|] / (|) into 3-line block + auto-indent
    if (e.key === 'Enter' && settings.autoIndent) {
      e.preventDefault();
      const indent = computeAutoIndent(
        file.content,
        selStart,
        settings.tabSize,
        settings.insertSpaces
      );
      const prevCh = selStart > 0 ? file.content[selStart - 1] : '';
      const nextCh = selEnd < file.content.length ? file.content[selEnd] : '';
      const isBetweenPair =
        (prevCh === '{' && nextCh === '}') ||
        (prevCh === '[' && nextCh === ']') ||
        (prevCh === '(' && nextCh === ')');

      if (isBetweenPair) {
        const lineStart = file.content.lastIndexOf('\n', Math.max(0, selStart - 1)) + 1;
        const baseIndent = file.content.slice(lineStart, selStart).match(/^[ \t]*/)?.[0] ?? '';
        const inserted = `\n${indent}\n${baseIndent}`;
        const next = file.content.slice(0, selStart) + inserted + file.content.slice(selEnd);
        const caret = selStart + 1 + indent.length;
        applyEditAndCursor(next, caret, caret, 'Expand bracket block');
        return;
      }

      const insert = `\n${indent}`;
      const next = file.content.slice(0, selStart) + insert + file.content.slice(selEnd);
      const pos = selStart + insert.length;
      applyEditAndCursor(next, pos, pos, 'New line');
      return;
    }

    // Smart Overtype closing delimiter & Auto-Close Brackets/Quotes
    if (settings.autoCloseBrackets && !mod && !e.altKey && e.key.length === 1) {
      // Overtype existing closing bracket/quote
      if (
        selStart === selEnd &&
        CLOSING_CHARS.has(e.key) &&
        file.content[selStart] === e.key
      ) {
        e.preventDefault();
        setLogicalSelection(selStart + 1, selStart + 1);
        return;
      }

      const closing = autoCloseChar(e.key);
      if (closing) {
        // Don't auto-close quote directly after an identifier (e.g. Rust lifetime 'a or English don't)
        const prevCh = selStart > 0 ? file.content[selStart - 1] : '';
        if (e.key === "'" && /[A-Za-z0-9_&]/.test(prevCh) && selStart === selEnd) {
          return;
        }
        e.preventDefault();
        const selected = file.content.slice(selStart, selEnd);
        const next =
          file.content.slice(0, selStart) +
          e.key +
          selected +
          closing +
          file.content.slice(selEnd);
        const nextStart = selStart + 1;
        const nextEnd = nextStart + selected.length;
        applyEditAndCursor(next, nextStart, nextEnd, `Auto-close ${e.key}${closing}`);
      }
    }
  };

  // VS Code smart paste: distribute lines across multi-cursors, or insert whole-line copy above current line
  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const pasted = e.clipboardData.getData('text/plain');
    if (!pasted) return;

    if (extraCursors.length > 0) {
      e.preventDefault();
      const splitLines = pasted.replace(/\r\n/g, '\n').split('\n');
      if (splitLines.length === extraCursors.length + 1) {
        applyMultiCursorEdit({ kind: 'insertLines', perCursor: splitLines });
      } else {
        applyMultiCursorEdit({ kind: 'insert', text: pasted });
      }
      return;
    }

    const { start, end } = getLogicalSel();
    if (start === end && lineClipboardRef.current && pasted === lineClipboardRef.current) {
      e.preventDefault();
      const lineStart = file.content.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
      const next = file.content.slice(0, lineStart) + pasted + file.content.slice(lineStart);
      const nextPos = start + pasted.length;
      applyEditAndCursor(next, nextPos, nextPos, 'Paste line');
      return;
    }

    if (settings.formatOnPaste) {
      e.preventDefault();
      const normalized = pasted.replace(/\r\n/g, '\n');
      const rawNext = file.content.slice(0, start) + normalized + file.content.slice(end);
      const fmt = formatSelectionRange(
        rawNext,
        start,
        start + normalized.length,
        file.language,
        settings.tabSize,
        settings.insertSpaces
      );
      applyEditAndCursor(fmt.content, fmt.selEnd, fmt.selEnd, 'Paste & format');
    }
  };

  const handleReplaceOne = () => {
    if (matches.length === 0) return;
    const m = matches[activeMatchIdx % matches.length];
    const segment = file.content.slice(m.startOffset, m.endOffset);
    const singleRes = replaceInContent(segment, findQuery, replaceText);
    const replacement = singleRes.count > 0 ? singleRes.content : replaceText;
    const next = file.content.slice(0, m.startOffset) + replacement + file.content.slice(m.endOffset);
    applyEditAndCursor(
      next,
      m.startOffset + replacement.length,
      m.startOffset + replacement.length,
      'Replace match'
    );
  };

  const handleReplaceAll = () => {
    const res = replaceInContent(file.content, findQuery, replaceText);
    if (res.count > 0 && res.content !== file.content) {
      applyEditAndCursor(res.content, 0, 0, `Replace all (${res.count})`);
      onNotify(`Replaced ${res.count} occurrence(s)`);
    }
  };

  const extraCursorPositions = useMemo(
    () =>
      extraCursors.map((c) => ({
        pos: offsetToPosition(file.content, c.offset),
        length: c.length,
      })),
    [extraCursors, file.content]
  );

  // Screen-relative anchor for floating LSP popovers
  const caretVisLine = logicalToVisualLine.get(cursorPos.line) ?? cursorPos.line;
  const caretTopPx = Math.max(
    8,
    Math.min(viewportHeight - 180, caretVisLine * lineHeight - scrollTop + lineHeight + 6)
  );
  const caretLeftPx = Math.max(
    GUTTER_WIDTH + 16,
    Math.min(520, GUTTER_WIDTH + 20 + cursorPos.col * (fontSize * 0.6) - scrollLeft)
  );

  const pathSegments = file.path.split('/');

  return (
    <section
      onClick={onFocusPane}
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
          onDropFiles(e.dataTransfer.files);
        }
      }}
      className={`relative flex-1 flex flex-col min-w-0 min-h-0 bg-canvas ${
        dragOver ? 'ring-1 ring-inset ring-ink-primary' : ''
      }`}
    >
      {/* Breadcrumbs + Intelligence Triggers */}
      <div className="h-[28px] shrink-0 flex items-center justify-between px-4 border-b border-hairline text-[11px] text-ink-muted select-none gap-3">
        <div className="flex items-center gap-1 min-w-0 font-code overflow-hidden">
          {pathSegments.map((seg, idx) => (
            <React.Fragment key={`${seg}-${idx}`}>
              {idx > 0 && <span className="text-ink-faint">›</span>}
              <button
                type="button"
                onClick={onOpenExplorer}
                className={`truncate hover:text-ink-primary ${
                  idx === pathSegments.length - 1 ? 'text-ink-secondary' : 'text-ink-muted'
                }`}
                title="Reveal in Files Explorer (Ctrl+B)"
              >
                {seg}
              </button>
            </React.Fragment>
          ))}
          {activeBreadcrumbSymbol && (
            <>
              <span className="text-ink-faint">›</span>
              <button
                type="button"
                onClick={onOpenSymbols}
                title="Go to Symbol in Editor (Ctrl+Shift+O)"
                className="truncate text-ink-primary font-medium hover:underline"
              >
                {activeBreadcrumbSymbol.name}
              </button>
            </>
          )}
          {!isPrimary && <span className="text-ink-muted font-sans whitespace-nowrap ml-1">· Split</span>}
        </div>

        <div className="hidden md:flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => triggerAutocomplete(cursorOffset)}
            title="Autocomplete (Ctrl+Space)"
            className="hover:text-ink-primary transition-colors whitespace-nowrap"
          >
            Complete
          </button>
          <span className="text-ink-faint" aria-hidden="true">·</span>
          <button
            type="button"
            onClick={triggerHover}
            title="Symbol Hover Info (Ctrl+K)"
            className="hover:text-ink-primary transition-colors whitespace-nowrap"
          >
            Hover
          </button>
          <span className="text-ink-faint" aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => triggerGotoDef()}
            title="Go to Definition (F12 or Ctrl+Click)"
            className="hover:text-ink-primary transition-colors whitespace-nowrap"
          >
            Definition
          </button>
          <span className="text-ink-faint" aria-hidden="true">·</span>
          <button
            type="button"
            onClick={triggerRename}
            title="Rename Symbol (F2)"
            className="hover:text-ink-primary transition-colors whitespace-nowrap"
          >
            Rename
          </button>
          <span className="text-ink-faint" aria-hidden="true">·</span>
          <button
            type="button"
            onClick={triggerCodeActions}
            title="Code Actions & Quick Fixes (Ctrl+.)"
            className="hover:text-ink-primary transition-colors whitespace-nowrap"
          >
            Actions
          </button>
          <span className="text-ink-faint" aria-hidden="true">·</span>
          <button
            type="button"
            onClick={triggerFormatDocument}
            title="Format Document (Shift+Alt+F)"
            className="hover:text-ink-primary transition-colors whitespace-nowrap"
          >
            Format
          </button>
        </div>
      </div>

      {/* Phase 5 Merge Conflict Detection Banner */}
      {mergeConflicts.length > 0 && onOpenMergeEditor && (
        <div className="h-[28px] shrink-0 flex items-center justify-between px-4 border-b border-hairline bg-surface text-[11px]">
          <span className="flex items-center gap-2 font-code text-ink-primary">
            <GitMerge className="w-3.5 h-3.5" strokeWidth={1.5} />
            {mergeConflicts.length} merge conflict{mergeConflicts.length === 1 ? '' : 's'} detected in buffer
          </span>
          <button
            type="button"
            onClick={onOpenMergeEditor}
            className="px-2 py-0.5 border border-ink-primary text-[10px] font-medium text-ink-primary hover:bg-ink-primary hover:text-canvas transition-colors cursor-pointer"
          >
            Open 3-Way Merge Editor
          </button>
        </div>
      )}

      {/* Sticky Scroll Scope Header */}
      {stickyScope && (
        <button
          type="button"
          onClick={() => {
            const visLine = logicalToVisualLine.get(stickyScope.line) ?? stickyScope.line;
            const targetTop = Math.max(0, visLine * lineHeight);
            if (scrollRef.current) {
              scrollRef.current.scrollTop = targetTop;
              setScrollTop(targetTop);
            }
          }}
          className="h-[26px] shrink-0 flex items-center gap-3 px-4 border-b border-hairline bg-surface text-left hover:bg-subtle transition-colors duration-75"
        >
          <span className="font-code text-[11px] text-ink-muted tabular-nums w-[36px] text-right">
            {stickyScope.line + 1}
          </span>
          <span className="font-code text-[12px] text-ink-primary font-medium truncate">
            {stickyScope.text}
          </span>
        </button>
      )}

      {/* Inline Find & Replace Overlay (VS Code Ctrl+F / Ctrl+H / Alt+Enter multi-select) */}
      {findBarOpen && (
        <div className="absolute top-[36px] right-[100px] z-30 w-[356px] border border-hairline-strong bg-surface p-2.5 animate-monolith-modal">
          <div className="flex items-center gap-1.5">
            <input
              ref={findInputRef}
              type="text"
              value={findQuery.pattern}
              onChange={(e) => {
                setFindQuery((q) => ({ ...q, pattern: e.target.value }));
                setActiveMatchIdx(0);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault();
                  onCloseFindBar();
                  textareaRef.current?.focus();
                } else if (e.key === 'Enter' && e.altKey && matches.length > 0) {
                  // VS Code Alt+Enter: select all find matches as multi-cursors
                  e.preventDefault();
                  const [first, ...rest] = matches.slice(0, 200);
                  setExtraCursors(rest.map((m) => ({ offset: m.startOffset, length: m.length })));
                  onCloseFindBar();
                  textareaRef.current?.focus();
                  setLogicalSelection(first.startOffset, first.endOffset);
                  onNotify(`Selected ${Math.min(matches.length, 200)} match(es)`);
                } else if (e.key === 'Enter') {
                  e.preventDefault();
                  jumpToMatch(e.shiftKey ? activeMatchIdx - 1 : activeMatchIdx + 1);
                }
              }}
              placeholder="Find (Enter: next, Alt+Enter: select all)..."
              className="flex-1 bg-canvas border border-hairline px-2 py-1 font-code text-[12px] text-ink-primary placeholder:text-ink-muted focus:border-ink-primary focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShowReplace((v) => !v)}
              title="Toggle Replace (Ctrl+H)"
              className={`p-1 border ${
                showReplace ? 'border-ink-primary text-ink-primary' : 'border-hairline text-ink-muted'
              }`}
            >
              <Replace className="w-3.5 h-3.5" strokeWidth={1.5} />
            </button>
            <button
              type="button"
              onClick={() => {
                onCloseFindBar();
                textareaRef.current?.focus();
              }}
              aria-label="Close Find bar"
              className="p-1 text-ink-muted hover:text-ink-primary"
            >
              <X className="w-3.5 h-3.5" strokeWidth={1.5} />
            </button>
          </div>

          <div className="flex items-center justify-between mt-2 text-[11px]">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setFindQuery((q) => ({ ...q, isRegex: !q.isRegex }))}
                title="Use Regular Expression"
                className={`px-1.5 py-0.5 border font-code ${
                  findQuery.isRegex
                    ? 'border-ink-primary text-ink-primary bg-subtle'
                    : 'border-hairline text-ink-muted'
                }`}
              >
                .*
              </button>
              <button
                type="button"
                onClick={() => setFindQuery((q) => ({ ...q, caseSensitive: !q.caseSensitive }))}
                title="Match Case"
                className={`px-1.5 py-0.5 border font-code ${
                  findQuery.caseSensitive
                    ? 'border-ink-primary text-ink-primary bg-subtle'
                    : 'border-hairline text-ink-muted'
                }`}
              >
                Aa
              </button>
              <button
                type="button"
                onClick={() => setFindQuery((q) => ({ ...q, wholeWord: !q.wholeWord }))}
                title="Match Whole Word"
                className={`px-1.5 py-0.5 border font-code ${
                  findQuery.wholeWord
                    ? 'border-ink-primary text-ink-primary bg-subtle'
                    : 'border-hairline text-ink-muted'
                }`}
              >
                \b
              </button>
              <button
                type="button"
                onClick={() => setFindQuery((q) => ({ ...q, preserveCase: !q.preserveCase }))}
                title="Preserve Case on Replace"
                className={`px-1.5 py-0.5 border font-code ${
                  findQuery.preserveCase
                    ? 'border-ink-primary text-ink-primary bg-subtle'
                    : 'border-hairline text-ink-muted'
                }`}
              >
                AB
              </button>
            </div>
            <div className="flex items-center gap-2 font-code tabular-nums text-ink-muted">
              <span>
                {matches.length > 0 ? `${(activeMatchIdx % matches.length) + 1}/${matches.length}` : 'No results'}
              </span>
              <button
                type="button"
                onClick={() => jumpToMatch(activeMatchIdx - 1)}
                className="text-ink-secondary hover:text-ink-primary"
              >
                Prev
              </button>
              <button
                type="button"
                onClick={() => jumpToMatch(activeMatchIdx + 1)}
                className="text-ink-secondary hover:text-ink-primary"
              >
                Next
              </button>
            </div>
          </div>

          {showReplace && (
            <div className="flex items-center gap-1.5 mt-2 pt-2 border-t border-hairline">
              <input
                ref={replaceInputRef}
                type="text"
                value={replaceText}
                onChange={(e) => setReplaceText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    onCloseFindBar();
                    textareaRef.current?.focus();
                  } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                    e.preventDefault();
                    handleReplaceAll();
                  } else if (e.key === 'Enter') {
                    e.preventDefault();
                    handleReplaceOne();
                  }
                }}
                placeholder="Replace ($1 capture supported)..."
                className="flex-1 bg-canvas border border-hairline px-2 py-1 font-code text-[12px] text-ink-primary placeholder:text-ink-muted focus:border-ink-primary focus:outline-none"
              />
              <button
                type="button"
                onClick={handleReplaceOne}
                className="px-2 py-1 border border-hairline text-[11px] text-ink-primary hover:bg-subtle"
              >
                One
              </button>
              <button
                type="button"
                onClick={handleReplaceAll}
                className="px-2 py-1 border border-hairline text-[11px] text-ink-primary hover:bg-subtle"
              >
                All
              </button>
            </div>
          )}
        </div>
      )}

      {/* Main Hybrid Editor Body */}
      <div className="flex flex-1 min-h-0 min-w-0 relative">
        <div
          ref={scrollRef}
          onScroll={(e) => {
            const el = e.currentTarget;
            setScrollTop(el.scrollTop);
            setScrollLeft(el.scrollLeft);
          }}
          className={`flex-1 overflow-auto relative bg-canvas ${
            settings.smoothScrolling ? 'scroll-smooth' : ''
          }`}
        >
          <div
            style={{
              height: `${totalContentHeight}px`,
              minWidth: settings.wordWrap ? '100%' : 'max(100%, 1100px)',
            }}
            className="relative"
          >
            {/* Phase 5 Column Rulers */}
            {settings.rulers.map((col) => (
              <div
                key={`ruler-${col}`}
                aria-hidden="true"
                style={{
                  left: `calc(${GUTTER_WIDTH}px + 1.25rem + ${col}ch)`,
                }}
                className="absolute top-0 bottom-0 w-px bg-hairline opacity-70 pointer-events-none z-0"
              />
            ))}

            {/* Virtualized Syntax-Highlighted Visible Slice (Truly Collapsed Folding) */}
            <div
              aria-hidden="true"
              style={{ transform: `translateY(${startVisual * lineHeight}px)` }}
              className="absolute left-0 right-0 top-0 pointer-events-none select-none"
            >
              {visibleLineIndices.slice(startVisual, endVisual).map((lineIdx) => {
                const rawLine = lines[lineIdx] ?? '';
                const isCurrentLine = lineIdx === cursorPos.line;
                const diag = diagByLine.get(lineIdx);
                const hasBreakpoint = breakpointSet.has(lineIdx);
                const hasBookmark = bookmarkSet.has(lineIdx);
                const isPausedDebugLine = activeDebugLine === lineIdx;
                const foldEnd = foldMap.get(lineIdx);
                const isFolded = foldedStarts.has(lineIdx);
                const lineMatches = matchesByLine.get(lineIdx);
                const tokens = tokenizeLine(rawLine, file.language, languages);

                // Phase 5 Indent Guides calculation
                const indentGuideStops: number[] = [];
                if (settings.renderIndentGuides && !file.largeFileMode) {
                  let leadingCols = 0;
                  for (const ch of rawLine) {
                    if (ch === ' ') leadingCols += 1;
                    else if (ch === '\t') leadingCols += settings.tabSize;
                    else break;
                  }
                  for (let stop = settings.tabSize; stop <= leadingCols; stop += settings.tabSize) {
                    indentGuideStops.push(stop - settings.tabSize);
                  }
                }

                // Phase 5 Inlay hints, Code Lens, CSS Color Swatches
                const inlayHints =
                  settings.inlayHints && !file.largeFileMode
                    ? extractInlayHintsForLine(rawLine, file.language)
                    : [];
                const codeLens = codeLensByLine.get(lineIdx);
                const colorSwatches =
                  settings.colorDecorators && !file.largeFileMode
                    ? extractColorDecorators(rawLine)
                    : [];

                // Subtle VS Code word occurrence highlights
                const wordHighlightCols: number[] = [];
                if (activeWord && rawLine.includes(activeWord)) {
                  const re = new RegExp(`\\b${activeWord.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'g');
                  let wm: RegExpExecArray | null;
                  while ((wm = re.exec(rawLine)) !== null) {
                    wordHighlightCols.push(wm.index);
                  }
                }

                // Phase 5 Whitespace markers (boundary / all / selection)
                const wsMode = settings.renderWhitespace;
                const leadingWsLen = rawLine.match(/^[ \t]*/)?.[0].length ?? 0;
                const trailingWsStart = rawLine.trimEnd().length;
                const lineAbsStart = wsMode === 'selection' ? lineStartOffset(file.content, lineIdx) : 0;

                // Track per-line bracket depth for monochrome bracket-pair colorization
                let runningBracketDepth = 0;

                return (
                  <div
                    key={lineIdx}
                    style={{
                      height: `${lineHeight}px`,
                      lineHeight: `${lineHeight}px`,
                      fontSize: `${fontSize}px`,
                    }}
                    className={`flex items-baseline font-code relative ${
                      settings.fontLigatures ? '' : 'font-code-no-ligatures'
                    } ${
                      isPausedDebugLine
                        ? 'bg-subtle ring-1 ring-inset ring-ink-primary/40'
                        : isCurrentLine
                          ? 'bg-active-line'
                          : ''
                    }`}
                  >
                    {/* Hairline Gutter (click line number to toggle DAP breakpoint; Alt+Click for Bookmark) */}
                    <div
                      style={{
                        width: `${GUTTER_WIDTH}px`,
                        transform: `translateX(${scrollLeft}px)`,
                      }}
                      className="relative shrink-0 flex items-center justify-end pr-2.5 gap-1 bg-canvas border-r border-hairline text-[11px] tabular-nums select-none pointer-events-auto z-10"
                    >
                      {hasBookmark && (
                        <button
                          type="button"
                          onClick={() => onToggleBookmark?.(lineIdx)}
                          title={`Remove bookmark at line ${lineIdx + 1}`}
                          className="text-ink-primary hover:opacity-70 shrink-0 cursor-pointer"
                        >
                          <Bookmark className="w-2.5 h-2.5 fill-current" strokeWidth={1.6} />
                        </button>
                      )}
                      {hasBreakpoint && (
                        <span
                          title={`DAP Breakpoint at line ${lineIdx + 1}`}
                          className="w-1.5 h-1.5 bg-ink-primary shrink-0"
                        />
                      )}
                      {diag && (
                        <span
                          title={`${diag.severity.toUpperCase()}: ${diag.message}`}
                          className={`inline-flex items-center justify-center w-3.5 h-3.5 text-[9px] leading-none font-semibold shrink-0 ${
                            diag.severity === 'error'
                              ? 'bg-ink-primary text-canvas'
                              : 'border border-ink-secondary text-ink-primary'
                          }`}
                        >
                          {diag.severity === 'error' ? '×' : '▲'}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          if (e.altKey) {
                            onToggleBookmark?.(lineIdx);
                          } else {
                            onToggleBreakpoint(lineIdx);
                          }
                        }}
                        title={
                          hasBreakpoint
                            ? `Remove breakpoint on line ${lineIdx + 1} (Alt+Click for bookmark)`
                            : `Set DAP breakpoint on line ${lineIdx + 1} (Alt+Click for bookmark)`
                        }
                        className={`cursor-pointer hover:text-ink-primary ${
                          isCurrentLine || isPausedDebugLine
                            ? 'text-ink-primary font-medium'
                            : 'text-ink-muted'
                        }`}
                      >
                        {lineIdx + 1}
                      </button>
                      <span className="w-3 flex items-center justify-center">
                        {foldEnd !== undefined && (
                          <button
                            type="button"
                            onClick={() => toggleFold(lineIdx)}
                            title={isFolded ? 'Unfold block' : 'Fold block'}
                            className="text-ink-muted hover:text-ink-primary pointer-events-auto"
                          >
                            {isFolded ? (
                              <ChevronRight className="w-3 h-3" strokeWidth={1.5} />
                            ) : (
                              <ChevronDown className="w-3 h-3" strokeWidth={1.5} />
                            )}
                          </button>
                        )}
                      </span>
                      {/* Phase 6 Inline Git Gutter Diff Decoration (Proposal A Zero-Color Monochrome) */}
                      {(() => {
                        const diffKind = gutterDiffMap.get(lineIdx);
                        if (diffKind === 'added') {
                          return (
                            <span
                              title="Git: Added line (vs HEAD)"
                              className="absolute right-0 top-0 bottom-0 w-[2.5px] bg-ink-primary pointer-events-none"
                            />
                          );
                        }
                        if (diffKind === 'modified') {
                          return (
                            <span
                              title="Git: Modified line (vs HEAD)"
                              className="absolute right-0 top-0 bottom-0 w-[2.5px] diff-rail-modified pointer-events-none"
                            />
                          );
                        }
                        if (diffKind === 'deleted') {
                          return (
                            <span
                              title="Git: Deleted line(s) below (vs HEAD)"
                              className="absolute right-0 bottom-0 w-[5px] h-[2px] bg-ink-primary pointer-events-none"
                            />
                          );
                        }
                        return null;
                      })()}
                    </div>

                    {/* Code Line Content */}
                    <div
                      className={`pl-5 pr-8 flex-1 relative ${
                        settings.wordWrap ? 'whitespace-pre-wrap break-all' : 'whitespace-pre'
                      }`}
                    >
                      {/* Phase 5 Vertical Indent Guides */}
                      {indentGuideStops.map((col) => (
                        <span
                          key={`ig-${col}`}
                          style={{ left: `calc(1.25rem + ${col}ch)` }}
                          className="absolute top-0 bottom-0 w-px bg-hairline pointer-events-none"
                        />
                      ))}

                      {/* Phase 5 Block / Underline Primary Cursor visual overlay */}
                      {isCurrentLine &&
                        (settings.cursorStyle === 'block' || settings.cursorStyle === 'underline') && (
                          <span
                            style={{
                              left: `calc(1.25rem + ${cursorPos.col}ch)`,
                              width: '1ch',
                            }}
                            className={
                              settings.cursorStyle === 'block'
                                ? 'absolute top-[2px] bottom-[2px] bg-ink-primary/25 border border-ink-primary pointer-events-none'
                                : 'absolute bottom-[1px] h-[2px] bg-ink-primary pointer-events-none'
                            }
                          />
                        )}

                      {/* Word occurrence highlights */}
                      {wordHighlightCols.map((col, wi) => (
                        <span
                          key={`wh-${wi}`}
                          style={{
                            left: `calc(1.25rem + ${col}ch)`,
                            width: `${activeWord.length}ch`,
                          }}
                          className="absolute top-[2px] bottom-[2px] bg-ink-primary/10 pointer-events-none"
                        />
                      ))}

                      {lineMatches?.map((m, mi) => (
                        <span
                          key={mi}
                          style={{
                            left: `calc(1.25rem + ${m.col}ch)`,
                            width: `${m.length}ch`,
                          }}
                          className={`absolute top-[2px] bottom-[2px] pointer-events-none ${
                            m.isActive
                              ? 'bg-ink-primary/25 border-b border-ink-primary'
                              : 'bg-ink-primary/12'
                          }`}
                        />
                      ))}

                      {bracketPair?.map(
                        (bp, bi) =>
                          bp.line === lineIdx && (
                            <span
                              key={bi}
                              style={{
                                left: `calc(1.25rem + ${bp.col}ch)`,
                                width: '1ch',
                              }}
                              className="absolute top-[1px] bottom-[1px] border-b border-ink-primary bg-ink-primary/10 pointer-events-none"
                            />
                          )
                      )}

                      {extraCursorPositions.map(
                        (ec, ei) =>
                          ec.pos.line === lineIdx && (
                            <span
                              key={ei}
                              style={{
                                left: `calc(1.25rem + ${ec.pos.col}ch)`,
                                width: ec.length > 0 ? `${ec.length}ch` : '1.5px',
                              }}
                              className={`absolute top-[2px] bottom-[2px] pointer-events-none ${
                                ec.length > 0
                                  ? 'bg-ink-primary/20 border-r border-ink-primary'
                                  : 'bg-ink-primary'
                              }`}
                            />
                          )
                      )}

                      <span
                        className={
                          diag
                            ? diag.severity === 'error'
                              ? 'diag-error-underline'
                              : 'diag-warn-underline'
                            : undefined
                        }
                      >
                        {tokens.length === 0 ? (
                          '\u200b'
                        ) : (
                          tokens.map((tok, ti) => {
                            let cls = `tok-${tok.kind}`;
                            if (
                              settings.bracketPairDepth &&
                              tok.kind === 'punctuation' &&
                              tok.text.length === 1 &&
                              '()[]{}'.includes(tok.text)
                            ) {
                              const isOpen = '([{'.includes(tok.text);
                              const depth = isOpen
                                ? runningBracketDepth++
                                : Math.max(0, --runningBracketDepth);
                              cls = `bracket-depth-${depth % 4}`;
                            }
                            let renderedText = tok.text;
                            if (wsMode !== 'none' && (tok.text.includes(' ') || tok.text.includes('\t'))) {
                              let out = '';
                              for (let ci = 0; ci < tok.text.length; ci++) {
                                const ch = tok.text[ci];
                                const col = tok.start + ci;
                                const isBoundary = col < leadingWsLen || col >= trailingWsStart;
                                const inSel =
                                  selectionRange.start !== selectionRange.end &&
                                  lineAbsStart + col >= selectionRange.start &&
                                  lineAbsStart + col < selectionRange.end;
                                const showDot =
                                  wsMode === 'all' ||
                                  (wsMode === 'boundary' && isBoundary) ||
                                  (wsMode === 'selection' && inSel);
                                if (showDot && ch === ' ') out += '·';
                                else if (showDot && ch === '\t') out += '→';
                                else out += ch;
                              }
                              renderedText = out;
                            }
                            return (
                              <span key={ti} className={cls}>
                                {renderedText}
                              </span>
                            );
                          })
                        )}
                      </span>

                      {/* Phase 5 Natural-Color CSS Swatches (confirmed monochrome exception) */}
                      {colorSwatches.map((sw, si) => (
                        <label
                          key={`sw-${si}`}
                          title={`CSS Color ${sw.hex} — click to pick color`}
                          className="inline-flex items-center ml-1.5 align-middle pointer-events-auto cursor-pointer border border-hairline-strong"
                          style={{
                            width: '10px',
                            height: '10px',
                            backgroundColor: sw.hex,
                          }}
                        >
                          <input
                            type="color"
                            value={
                              sw.hex.length === 4
                                ? `#${sw.hex[1]}${sw.hex[1]}${sw.hex[2]}${sw.hex[2]}${sw.hex[3]}${sw.hex[3]}`
                                : sw.hex.slice(0, 7)
                            }
                            onChange={(e) =>
                              handleReplaceColorHex(lineIdx, sw.start, sw.end, e.target.value)
                            }
                            className="sr-only"
                            aria-label={`Edit CSS color ${sw.hex}`}
                          />
                        </label>
                      ))}

                      {/* Phase 5 Inlay Type Hints */}
                      {inlayHints.length > 0 && !isFolded && (
                        <span className="ml-2 px-1 text-[10px] font-code border border-hairline bg-surface text-ink-muted">
                          {inlayHints[0].label}
                        </span>
                      )}

                      {/* Phase 5 Code Lens (clickable reference count -> Peek) */}
                      {codeLens && !isFolded && (
                        <button
                          type="button"
                          onClick={() => openPeekWidget('references', codeLens.symbol)}
                          className="ml-3 text-[10px] font-sans text-ink-muted hover:text-ink-primary hover:underline pointer-events-auto cursor-pointer"
                          title={`Peek ${codeLens.label} for ${codeLens.symbol}`}
                        >
                          {codeLens.label} · Peek
                        </button>
                      )}

                      {/* Phase 5 Error Lens Inline Diagnostics (Proposal A monochrome) */}
                      {settings.errorLens && diag && !isFolded && (
                        <span className="ml-4 px-1.5 py-0.2 text-[10px] font-sans border border-hairline bg-surface text-ink-secondary">
                          [{diag.severity === 'error' ? '×' : '▲'}] {diag.message}
                        </span>
                      )}

                      {/* Phase 7 LSP Document Links (clickable URLs, relative imports, #include, Rust mod) */}
                      {!isFolded &&
                        (docLinksByLine.get(lineIdx) ?? []).map((lnk, li) => (
                          <button
                            key={`dl-${li}`}
                            type="button"
                            onClick={() => onOpenDocumentLink?.(lnk.target, lnk.kind)}
                            title={`LSP Document Link (${lnk.kind}): ${lnk.target}`}
                            className="ml-2 px-1 text-[10px] font-code border border-hairline bg-surface text-ink-secondary hover:text-ink-primary hover:border-ink-primary underline decoration-dotted pointer-events-auto cursor-pointer"
                          >
                            ↗ {lnk.target}
                          </button>
                        ))}

                      {/* Phase 7 DAP Inline Variable Values (Proposal A monochrome) */}
                      {isDebugPaused &&
                        debugVariables.length > 0 &&
                        !isFolded &&
                        (() => {
                          const inlineVal = extractInlineDebugValuesForLine(rawLine, debugVariables);
                          if (!inlineVal) return null;
                          return (
                            <span
                              title="DAP Inline Values"
                              className="ml-3 px-1.5 text-[10px] font-code bg-subtle border border-hairline-strong text-ink-primary"
                            >
                              [DAP] {inlineVal}
                            </span>
                          );
                        })()}

                      {isFolded && foldEnd !== undefined && (
                        <button
                          type="button"
                          onClick={() => toggleFold(lineIdx)}
                          className="ml-2 px-1.5 border border-hairline text-[10px] text-ink-muted hover:text-ink-primary hover:border-ink-primary font-code pointer-events-auto"
                        >
                          ··· {foldEnd - lineIdx} lines
                        </button>
                      )}

                      {isCurrentLine && settings.showGitBlame && blameInfo && !isFolded && (
                        <span className="ml-6 text-[11px] font-sans text-ink-muted opacity-70">
                          {blameInfo.sha} · {blameInfo.author}, {blameInfo.relativeTime} —{' '}
                          {blameInfo.summary}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Synchronized Editable Textarea (Collapsed-Aware + Ctrl+Click & Alt+Click + Shift+Alt+Click Column Select) */}
            <textarea
              ref={textareaRef}
              aria-label={`Code editor for ${file.path}`}
              value={visibleText}
              readOnly={file.readOnly}
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              wrap={settings.wordWrap ? 'soft' : 'off'}
              onBlur={() => {
                onEditorBlur?.();
              }}
              onChange={(e) => {
                const nextVis = e.target.value;
                const visPos = e.target.selectionStart ?? 0;
                const { content: rawLogical, logicalCursor: rawCursor, unfoldAll } =
                  reconstructFromVisibleEdit(nextVis, visPos);
                if (unfoldAll) setFoldedStarts(new Set());

                let nextLogical = rawLogical;
                let logicalCursor = rawCursor;

                // Phase 5 Linked HTML/JSX tag auto-rename
                if (settings.linkedEditing && !file.largeFileMode) {
                  const linked = syncLinkedHtmlTag(file.content, nextLogical, logicalCursor);
                  if (linked) {
                    nextLogical = linked;
                  }
                }

                // Phase 5 Format on Type: auto-outdent closing '}' when typed on a blank indented line
                if (
                  settings.formatOnType &&
                  logicalCursor > 0 &&
                  nextLogical[logicalCursor - 1] === '}' &&
                  nextLogical.length > file.content.length
                ) {
                  const ls = nextLogical.lastIndexOf('\n', Math.max(0, logicalCursor - 2)) + 1;
                  const beforeBrace = nextLogical.slice(ls, logicalCursor - 1);
                  const unit = settings.insertSpaces ? ' '.repeat(settings.tabSize) : '\t';
                  if (/^[ \t]+$/.test(beforeBrace) && beforeBrace.endsWith(unit)) {
                    nextLogical =
                      nextLogical.slice(0, ls) +
                      beforeBrace.slice(0, beforeBrace.length - unit.length) +
                      nextLogical.slice(logicalCursor - 1);
                    logicalCursor -= unit.length;
                  }
                }

                onChangeContent(nextLogical, 'Edit buffer', logicalCursor);
                setCursorOffset(logicalCursor);
                setSelectionRange({ start: logicalCursor, end: logicalCursor });
                setHoverCard(null);
                setCodeActionsMenu(null);
                onCursorChange(offsetToPosition(nextLogical, logicalCursor), extraCursors.length);

                // VS Code live IntelliSense auto-trigger while typing identifiers or '.' / '::'
                if (!file.largeFileMode && (settings.keymapMode !== 'vim' || vimMode === 'INSERT')) {
                  const charBefore = logicalCursor > 0 ? nextLogical[logicalCursor - 1] : '';
                  const { word } = extractWordAt(nextLogical, logicalCursor);
                  const shouldSuggest =
                    completionState !== null ||
                    charBefore === '.' ||
                    (charBefore === ':' && nextLogical[logicalCursor - 2] === ':') ||
                    (word.length >= 2 && /[A-Za-z0-9_]/.test(charBefore));
                  if (shouldSuggest) {
                    const updated = getCompletions(
                      { ...file, content: nextLogical },
                      logicalCursor,
                      allFiles,
                      languages
                    );
                    if (
                      updated.items.length > 0 &&
                      !(updated.items.length === 1 && updated.items[0].label === word)
                    ) {
                      setCompletionState({
                        startOffset: updated.startOffset,
                        items: updated.items,
                        selectedIdx: 0,
                      });
                    } else {
                      setCompletionState(null);
                    }
                  }
                }
              }}
              onKeyDown={handleKeyDown}
              onPaste={handlePaste}
              onClick={(e) => {
                const ta = e.currentTarget;
                const clickedLogOff = visualOffsetToLogical(ta.selectionStart ?? 0);
                setCompletionState(null);
                setCodeActionsMenu(null);

                // Phase 5 Shift+Alt+Click: Column / Box Selection across lines
                if (e.shiftKey && e.altKey && !e.ctrlKey && !e.metaKey) {
                  e.preventDefault();
                  const anchorPos = offsetToPosition(file.content, cursorOffset);
                  const targetPos = offsetToPosition(file.content, clickedLogOff);
                  const minLine = Math.min(anchorPos.line, targetPos.line);
                  const maxLine = Math.max(anchorPos.line, targetPos.line);
                  const minCol = Math.min(anchorPos.utf16Col, targetPos.utf16Col);
                  const maxCol = Math.max(anchorPos.utf16Col, targetPos.utf16Col);
                  const extras: ExtraCursor[] = [];
                  for (let l = minLine; l <= maxLine; l++) {
                    if (l === anchorPos.line) continue;
                    const lineLen = (lines[l] ?? '').length;
                    const sCol = Math.min(minCol, lineLen);
                    const eCol = Math.min(maxCol, lineLen);
                    extras.push({
                      offset: lineStartOffset(file.content, l) + sCol,
                      length: Math.max(0, eCol - sCol),
                    });
                  }
                  const anchorBase = lineStartOffset(file.content, anchorPos.line);
                  const anchorLen = (lines[anchorPos.line] ?? '').length;
                  setExtraCursors(extras);
                  setLogicalSelection(
                    anchorBase + Math.min(minCol, anchorLen),
                    anchorBase + Math.min(maxCol, anchorLen)
                  );
                  onCursorChange(anchorPos, extras.length);
                  return;
                }

                // VS Code Alt+Click: add or remove an extra cursor
                if (e.altKey && !e.ctrlKey && !e.metaKey) {
                  e.preventDefault();
                  setExtraCursors((prev) => {
                    const exists = prev.some((c) => c.offset === clickedLogOff);
                    const next = exists
                      ? prev.filter((c) => c.offset !== clickedLogOff)
                      : [...prev, { offset: clickedLogOff, length: 0 }];
                    onCursorChange(offsetToPosition(file.content, cursorOffset), next.length);
                    return next;
                  });
                  return;
                }

                // VS Code Ctrl+Click (or Cmd+Click): Go to Definition
                if ((e.ctrlKey || e.metaKey) && !e.altKey) {
                  e.preventDefault();
                  setCursorOffset(clickedLogOff);
                  triggerGotoDef(clickedLogOff);
                  return;
                }

                if (extraCursors.length > 0) setExtraCursors([]);
                selectionStackRef.current = [];
                snippetTabstopsRef.current = [];
                syncSelectionFromTextarea();
              }}
              onKeyUp={() => {
                const s = getLogicalSel();
                setSelectionRange(s);
                syncSelectionFromTextarea();
              }}
              onSelect={() => {
                const s = getLogicalSel();
                setSelectionRange(s);
                syncSelectionFromTextarea();
              }}
              style={{
                left: `${GUTTER_WIDTH}px`,
                width: `calc(100% - ${GUTTER_WIDTH}px)`,
                height: `${totalContentHeight}px`,
                lineHeight: `${lineHeight}px`,
                fontSize: `${fontSize}px`,
                tabSize: settings.tabSize,
                paddingLeft: '20px',
                paddingRight: '32px',
                paddingTop: '0px',
              }}
              className={`absolute top-0 bg-transparent text-transparent ${
                settings.cursorStyle === 'line' ? 'caret-ink-primary' : 'caret-transparent'
              } font-code ${
                settings.fontLigatures ? '' : 'font-code-no-ligatures'
              } resize-none border-0 focus:outline-none overflow-hidden selection:bg-selection/70 ${
                settings.wordWrap ? 'whitespace-pre-wrap break-all' : 'whitespace-pre'
              }`}
            />
          </div>
        </div>

        {/* Floating Signature Help Bar */}
        {signatureHelp && !completionState && (
          <div
            style={{ top: `${Math.max(8, caretTopPx - lineHeight - 36)}px`, left: `${caretLeftPx}px` }}
            className="absolute z-20 max-w-[420px] border border-hairline-strong bg-surface px-3 py-1.5 animate-monolith-modal pointer-events-none"
          >
            <div className="font-code text-[11px] text-ink-secondary truncate">
              <span className="text-ink-primary font-medium">{signatureHelp.functionName}</span>(
              {signatureHelp.parameters.map((param, idx) => (
                <span key={idx}>
                  <span
                    className={
                      idx === signatureHelp.activeParameter
                        ? 'text-ink-primary font-semibold underline underline-offset-2'
                        : 'text-ink-muted'
                    }
                  >
                    {param}
                  </span>
                  {idx < signatureHelp.parameters.length - 1 ? ', ' : ''}
                </span>
              ))}
              )
            </div>
          </div>
        )}

        {/* Floating Autocomplete Popup */}
        {completionState && completionState.items.length > 0 && (
          <div
            style={{ top: `${caretTopPx}px`, left: `${caretLeftPx}px` }}
            role="listbox"
            aria-label="Autocomplete suggestions"
            className="absolute z-30 w-[340px] max-h-[240px] overflow-y-auto border border-hairline-strong bg-surface animate-monolith-modal"
          >
            {completionState.items.map((item, idx) => (
              <button
                key={`${item.label}-${idx}`}
                type="button"
                role="option"
                aria-selected={idx === completionState.selectedIdx}
                onMouseDown={(e) => {
                  e.preventDefault();
                  acceptCompletion(item);
                }}
                className={`w-full flex items-center justify-between px-3 py-1.5 text-left text-[12px] border-b border-hairline last:border-b-0 ${
                  idx === completionState.selectedIdx
                    ? 'bg-subtle text-ink-primary font-medium'
                    : 'text-ink-secondary hover:bg-subtle/60 hover:text-ink-primary'
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <span className="font-code text-[10px] text-ink-muted w-[42px] shrink-0">
                    {item.kind}
                  </span>
                  <span className="font-code truncate">{item.label}</span>
                </span>
                <span className="text-[10px] font-code text-ink-muted truncate max-w-[120px] ml-2">
                  {item.detail}
                </span>
              </button>
            ))}
          </div>
        )}

        {/* Hover Info Card */}
        {hoverCard && (
          <div
            style={{ top: `${caretTopPx}px`, left: `${caretLeftPx}px` }}
            className="absolute z-30 w-[380px] border border-hairline-strong bg-surface p-3 animate-monolith-modal space-y-2"
          >
            <div className="flex items-start justify-between gap-2">
              <code className="font-code text-[12px] text-ink-primary font-medium break-all">
                {hoverCard.signature}
              </code>
              <button
                type="button"
                onClick={() => setHoverCard(null)}
                aria-label="Close hover card"
                className="p-0.5 text-ink-muted hover:text-ink-primary shrink-0"
              >
                <X className="w-3 h-3" strokeWidth={1.5} />
              </button>
            </div>
            {hoverCard.documentation && (
              <p className="text-[12px] text-ink-secondary leading-relaxed">
                {hoverCard.documentation}
              </p>
            )}
            <div className="flex items-center justify-between pt-2 border-t border-hairline text-[11px] text-ink-muted">
              <span className="font-code truncate">
                {hoverCard.filePath}:{hoverCard.line + 1}
              </span>
              <div className="flex items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => triggerGotoDef()}
                  className="text-ink-primary hover:underline"
                >
                  Definition (F12)
                </button>
                <button
                  type="button"
                  onClick={triggerFindReferences}
                  className="text-ink-primary hover:underline"
                >
                  References
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Code Actions Menu */}
        {codeActionsMenu && (
          <div
            style={{ top: `${caretTopPx}px`, left: `${caretLeftPx}px` }}
            className="absolute z-30 w-[320px] border border-hairline-strong bg-surface animate-monolith-modal"
          >
            <div className="flex items-center justify-between px-3 py-1.5 border-b border-hairline text-[11px] text-ink-muted">
              <span>Code Actions</span>
              <button
                type="button"
                onClick={() => setCodeActionsMenu(null)}
                className="hover:text-ink-primary"
              >
                Esc
              </button>
            </div>
            {codeActionsMenu.map((action) => (
              <button
                key={action.id}
                type="button"
                onClick={() => {
                  const next = action.apply(file.content);
                  setCodeActionsMenu(null);
                  applyEditAndCursor(
                    next,
                    Math.min(cursorOffset, next.length),
                    Math.min(cursorOffset, next.length),
                    action.title
                  );
                  onNotify(`Applied: ${action.title}`);
                }}
                className="w-full text-left px-3 py-2 text-[12px] text-ink-primary hover:bg-subtle border-b border-hairline last:border-b-0"
              >
                <span className="font-code text-[10px] text-ink-muted mr-2">[{action.kind}]</span>
                {action.title}
              </button>
            ))}
          </div>
        )}

        {/* Inline Rename Symbol Modal */}
        {renameState && (
          <form
            style={{ top: `${caretTopPx}px`, left: `${caretLeftPx}px` }}
            onSubmit={(e) => {
              e.preventDefault();
              const trimmed = renameState.draft.trim();
              if (trimmed && trimmed !== renameState.oldName) {
                onRenameSymbolWorkspace(renameState.oldName, trimmed);
              }
              setRenameState(null);
            }}
            className="absolute z-30 w-[300px] border border-hairline-strong bg-surface p-2.5 animate-monolith-modal space-y-2"
          >
            <div className="flex items-center justify-between text-[11px] text-ink-muted">
              <span>Rename symbol across local workspace</span>
              <button
                type="button"
                onClick={() => setRenameState(null)}
                className="hover:text-ink-primary"
              >
                Esc
              </button>
            </div>
            <div className="flex items-center gap-1.5">
              <input
                ref={renameInputRef}
                type="text"
                value={renameState.draft}
                onChange={(e) => setRenameState((r) => (r ? { ...r, draft: e.target.value } : null))}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    setRenameState(null);
                  }
                }}
                className="flex-1 bg-canvas border border-hairline px-2 py-1 font-code text-[12px] text-ink-primary focus:border-ink-primary focus:outline-none"
              />
              <button
                type="submit"
                className="px-2.5 py-1 border border-hairline-strong text-[11px] font-medium text-ink-primary hover:bg-subtle"
              >
                Rename
              </button>
            </div>
          </form>
        )}

        {/* Phase 5 Embedded Peek Definition / Peek References Widget (Alt+F12) */}
        {peekWidget && peekWidget.locations.length > 0 && (() => {
          const activeLoc = peekWidget.locations[Math.min(peekWidget.activeIdx, peekWidget.locations.length - 1)];
          const targetFile = allFiles.find((f) => f.id === activeLoc.fileId);
          const targetLines = targetFile ? targetFile.content.split('\n') : [];
          const fromLine = Math.max(0, activeLoc.line - 3);
          const toLine = Math.min(targetLines.length, activeLoc.line + 9);
          return (
            <div
              style={{ top: `${Math.min(Math.max(12, caretTopPx), Math.max(24, viewportHeight - 250))}px` }}
              className="absolute left-6 right-12 z-30 border border-ink-primary bg-surface animate-monolith-modal flex flex-col max-h-[240px] overflow-hidden"
            >
              <div className="flex items-center justify-between px-3 py-1.5 border-b border-hairline bg-canvas text-[11px] shrink-0">
                <span className="flex items-center gap-2 font-medium text-ink-primary truncate">
                  <Eye className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                  {peekWidget.title}
                  <span className="font-code text-ink-muted">
                    {activeLoc.filePath}:{activeLoc.line + 1}
                  </span>
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      onRecordNavPoint(file.id, cursorPos.line, cursorPos.col);
                      onGotoLocation(activeLoc);
                      setPeekWidget(null);
                    }}
                    className="px-2 py-0.5 text-[10px] border border-hairline-strong text-ink-primary hover:bg-ink-primary hover:text-canvas transition-colors cursor-pointer"
                  >
                    Open in Editor
                  </button>
                  <button
                    type="button"
                    onClick={() => setPeekWidget(null)}
                    className="p-0.5 text-ink-muted hover:text-ink-primary cursor-pointer"
                    aria-label="Close Peek Widget"
                  >
                    <X className="w-3.5 h-3.5" strokeWidth={1.5} />
                  </button>
                </div>
              </div>
              <div className="flex-1 flex min-h-0 overflow-hidden">
                <div className="flex-1 overflow-auto p-2 font-code text-[11px] leading-5 bg-canvas">
                  {targetLines.slice(fromLine, toLine).map((txt, idx) => {
                    const num = fromLine + idx;
                    const isTarget = num === activeLoc.line;
                    return (
                      <div
                        key={num}
                        className={`flex ${isTarget ? 'bg-subtle font-medium text-ink-primary' : 'text-ink-secondary'}`}
                      >
                        <span className="w-9 pr-2 text-right text-ink-muted select-none tabular-nums">
                          {num + 1}
                        </span>
                        <span className="whitespace-pre">{txt || ' '}</span>
                      </div>
                    );
                  })}
                </div>
                {peekWidget.locations.length > 1 && (
                  <div className="w-56 border-l border-hairline bg-surface overflow-y-auto shrink-0">
                    {peekWidget.locations.map((loc, idx) => (
                      <button
                        key={`${loc.fileId}-${loc.line}-${idx}`}
                        type="button"
                        onClick={() => setPeekWidget((p) => (p ? { ...p, activeIdx: idx } : null))}
                        onDoubleClick={() => {
                          onRecordNavPoint(file.id, cursorPos.line, cursorPos.col);
                          onGotoLocation(loc);
                          setPeekWidget(null);
                        }}
                        className={`w-full text-left px-2.5 py-1.5 text-[11px] border-b border-hairline/60 cursor-pointer ${
                          idx === peekWidget.activeIdx
                            ? 'bg-ink-primary text-canvas'
                            : 'text-ink-secondary hover:bg-subtle hover:text-ink-primary'
                        }`}
                      >
                        <div className="font-code text-[10px] truncate">
                          {loc.filePath}:{loc.line + 1}
                        </div>
                        <div className="font-code text-[10px] opacity-80 truncate">
                          {loc.lineText.trim()}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          );
        })()}

        {/* GPU-friendly HTML5 Canvas Minimap */}
        {settings.minimap && (
          <CanvasMinimap
            lines={lines}
            scrollTop={scrollTop}
            viewportHeight={viewportHeight}
            totalContentHeight={totalContentHeight}
            lineHeight={lineHeight}
            diagnostics={diagnostics}
            themeKey={themeKey}
            onJumpToRatio={(ratio) => {
              const el = scrollRef.current;
              if (!el) return;
              const maxScroll = Math.max(0, totalContentHeight - viewportHeight);
              const nextTop = ratio * maxScroll;
              el.scrollTop = nextTop;
              setScrollTop(nextTop);
            }}
          />
        )}
      </div>
    </section>
  );
};
