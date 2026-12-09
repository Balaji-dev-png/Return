import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, Replace, X } from 'lucide-react';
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
  buildSearchRegex,
  computeAutoIndent,
  deleteLines,
  duplicateLines,
  expandSnippet,
  findMatchesInContent,
  lineStartOffset,
  moveLines,
  offsetToPosition,
  toggleCommentSelection,
} from '../engine/bufferOps';
import {
  extractFoldRegions,
  findMatchingBracket,
  findStickyScope,
  tokenizeLine,
} from '../engine/monochromeSyntax';
import {
  extractWordAt,
  findAllReferences,
  formatLocalDocument,
  getCodeActions,
  getCompletions,
  getHoverInfo,
  getSignatureHelp,
  gotoDefinition,
} from '../engine/intelligence';
import { CanvasMinimap } from './CanvasMinimap';

interface EditorPaneProps {
  file: WorkspaceFile;
  allFiles: WorkspaceFile[];
  languages: LanguageConfig[];
  settings: EditorSettings;
  diagnostics: Diagnostic[];
  breakpoints: number[];
  activeDebugLine: number | null;
  vimMode: VimMode;
  blameInfo: { sha: string; author: string; summary: string; relativeTime: string } | null;
  isPrimary: boolean;
  findBarOpen: boolean;
  jumpRequest: { line: number; token: number } | null;
  themeKey: string;
  onFocusPane: () => void;
  onChangeContent: (nextContent: string, label: string, cursorOffset: number) => void;
  onCursorChange: (pos: CursorPosition, extraCount: number) => void;
  onCloseFindBar: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onSave: () => void;
  onDropFiles: (fileList: FileList) => void;
  onGotoLocation: (loc: SymbolLocation) => void;
  onShowReferences: (symbol: string, locations: SymbolLocation[]) => void;
  onRenameSymbolWorkspace: (oldName: string, newName: string) => void;
  onToggleBreakpoint: (lineIdx: number) => void;
  onVimModeChange: (mode: VimMode) => void;
  onNotify: (msg: string) => void;
}

const OVERSCAN_LINES = 14;
const GUTTER_WIDTH = 68;

export const EditorPane: React.FC<EditorPaneProps> = ({
  file,
  allFiles,
  languages,
  settings,
  diagnostics,
  breakpoints,
  activeDebugLine,
  vimMode,
  blameInfo,
  isPrimary,
  findBarOpen,
  jumpRequest,
  themeKey,
  onFocusPane,
  onChangeContent,
  onCursorChange,
  onCloseFindBar,
  onUndo,
  onRedo,
  onSave,
  onDropFiles,
  onGotoLocation,
  onShowReferences,
  onRenameSymbolWorkspace,
  onToggleBreakpoint,
  onVimModeChange,
  onNotify,
}) => {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const findInputRef = useRef<HTMLInputElement | null>(null);
  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const pendingVimOpRef = useRef<string | null>(null);

  const [scrollTop, setScrollTop] = useState(0);
  const [scrollLeft, setScrollLeft] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(640);
  const [cursorOffset, setCursorOffset] = useState(0);
  const [extraCursors, setExtraCursors] = useState<ExtraCursor[]>([]);
  const [foldedStarts, setFoldedStarts] = useState<Set<number>>(() => new Set());
  const [dragOver, setDragOver] = useState(false);

  // Inline Find & Replace state
  const [findQuery, setFindQuery] = useState<SearchQuery>({
    pattern: '',
    isRegex: false,
    caseSensitive: false,
    wholeWord: false,
  });
  const [replaceText, setReplaceText] = useState('');
  const [showReplace, setShowReplace] = useState(false);
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);

  // Phase 2 Intelligence Popovers
  const [completionState, setCompletionState] = useState<{
    startOffset: number;
    items: CompletionItem[];
    selectedIdx: number;
  } | null>(null);
  const [hoverCard, setHoverCard] = useState<HoverInfo | null>(null);
  const [codeActionsMenu, setCodeActionsMenu] = useState<CodeActionItem[] | null>(null);
  const [renameState, setRenameState] = useState<{ oldName: string; draft: string } | null>(null);

  const lines = useMemo(() => file.content.split('\n'), [file.content]);
  const lineHeight = settings.lineHeight;
  const fontSize = settings.fontSize;

  useEffect(() => {
    setFoldedStarts(new Set());
    setExtraCursors([]);
    setCompletionState(null);
    setHoverCard(null);
    setCodeActionsMenu(null);
    setRenameState(null);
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

  useEffect(() => {
    if (findBarOpen) {
      requestAnimationFrame(() => findInputRef.current?.focus());
    }
  }, [findBarOpen]);

  useEffect(() => {
    if (renameState) {
      requestAnimationFrame(() => {
        renameInputRef.current?.focus();
        renameInputRef.current?.select();
      });
    }
  }, [Boolean(renameState)]);

  useEffect(() => {
    if (!jumpRequest) return;
    const clampedLine = Math.max(0, Math.min(jumpRequest.line, lines.length - 1));
    const offset = lineStartOffset(file.content, clampedLine);
    const targetTop = Math.max(0, clampedLine * lineHeight - viewportHeight * 0.3);
    if (scrollRef.current) {
      scrollRef.current.scrollTop = targetTop;
      setScrollTop(targetTop);
    }
    setCursorOffset(offset);
    if (textareaRef.current) {
      textareaRef.current.focus();
      textareaRef.current.setSelectionRange(offset, offset);
    }
    onCursorChange(offsetToPosition(file.content, offset), 0);
  }, [jumpRequest, file.content, lines.length, lineHeight, viewportHeight, onCursorChange]);

  const foldRegions = useMemo(
    () => extractFoldRegions(lines, file.largeFileMode),
    [lines, file.largeFileMode]
  );

  const foldMap = useMemo(() => {
    const map = new Map<number, number>();
    for (const r of foldRegions) map.set(r.startLine, r.endLine);
    return map;
  }, [foldRegions]);

  const diagByLine = useMemo(() => {
    const map = new Map<number, Diagnostic>();
    for (const d of diagnostics) {
      const prev = map.get(d.line);
      if (!prev || d.severity === 'error') map.set(d.line, d);
    }
    return map;
  }, [diagnostics]);

  const breakpointSet = useMemo(() => new Set(breakpoints), [breakpoints]);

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

  const totalContentHeight = Math.max(viewportHeight, lines.length * lineHeight + 120);
  const startLine = Math.max(0, Math.floor(scrollTop / lineHeight) - OVERSCAN_LINES);
  const visibleCount = Math.ceil(viewportHeight / lineHeight) + OVERSCAN_LINES * 2;
  const endLine = Math.min(lines.length, startLine + visibleCount);

  const topVisibleLine = Math.floor(scrollTop / lineHeight);
  const stickyScope = useMemo(
    () =>
      settings.stickyScroll
        ? findStickyScope(lines, topVisibleLine, file.largeFileMode)
        : null,
    [settings.stickyScroll, lines, topVisibleLine, file.largeFileMode]
  );

  const syncSelectionFromTextarea = useCallback(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    const off = ta.selectionStart ?? 0;
    setCursorOffset(off);
    onCursorChange(offsetToPosition(file.content, off), extraCursors.length);
  }, [file.content, extraCursors.length, onCursorChange]);

  const applyEditAndCursor = useCallback(
    (nextContent: string, nextStart: number, nextEnd: number, label: string) => {
      onChangeContent(nextContent, label, nextStart);
      setCursorOffset(nextStart);
      requestAnimationFrame(() => {
        if (textareaRef.current) {
          textareaRef.current.setSelectionRange(nextStart, nextEnd);
        }
        onCursorChange(offsetToPosition(nextContent, nextStart), extraCursors.length);
      });
    },
    [onChangeContent, onCursorChange, extraCursors.length]
  );

  const triggerAutocomplete = useCallback(
    (targetOffset: number) => {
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
      }
    },
    [file, allFiles, languages]
  );

  const acceptCompletion = useCallback(
    (item: CompletionItem) => {
      if (!completionState) return;
      const ta = textareaRef.current;
      const cur = ta ? ta.selectionStart : cursorOffset;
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
    [completionState, cursorOffset, file.content, applyEditAndCursor]
  );

  const triggerHover = useCallback(() => {
    const info = getHoverInfo(file, cursorOffset, allFiles, languages);
    if (info) {
      setHoverCard(info);
    } else {
      setHoverCard(null);
      onNotify('No symbol under cursor for hover info');
    }
  }, [file, cursorOffset, allFiles, languages, onNotify]);

  const triggerGotoDef = useCallback(() => {
    const loc = gotoDefinition(file, cursorOffset, allFiles);
    if (loc) {
      setHoverCard(null);
      onGotoLocation(loc);
    } else {
      onNotify('No local definition found for symbol under cursor');
    }
  }, [file, cursorOffset, allFiles, onGotoLocation, onNotify]);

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
      applyEditAndCursor(formatted, Math.min(cursorOffset, formatted.length), Math.min(cursorOffset, formatted.length), 'Format document');
      onNotify(`Formatted ${file.name}`);
    } else {
      onNotify(`${file.name} already formatted`);
    }
  }, [file, settings.tabSize, settings.insertSpaces, cursorOffset, applyEditAndCursor, onNotify]);

  const handleSelectNextOccurrence = useCallback(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    let start = ta.selectionStart;
    let end = ta.selectionEnd;

    if (start === end) {
      while (start > 0 && /[A-Za-z0-9_]/.test(file.content[start - 1])) start -= 1;
      while (end < file.content.length && /[A-Za-z0-9_]/.test(file.content[end])) end += 1;
      if (start === end) return;
      ta.setSelectionRange(start, end);
      setCursorOffset(start);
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
  }, [file.content, extraCursors, onCursorChange]);

  const applyMultiCursorInsert = useCallback(
    (inserted: string) => {
      const ta = textareaRef.current;
      if (!ta) return;
      const all = [
        { offset: ta.selectionStart, length: ta.selectionEnd - ta.selectionStart },
        ...extraCursors,
      ].sort((a, b) => a.offset - b.offset);

      let nextContent = file.content;
      let shift = 0;
      const updatedExtras: ExtraCursor[] = [];
      let primaryOffset = ta.selectionStart;

      all.forEach((sel, idx) => {
        const s = sel.offset + shift;
        const e = s + sel.length;
        nextContent = nextContent.slice(0, s) + inserted + nextContent.slice(e);
        const newPos = s + inserted.length;
        if (idx === 0) primaryOffset = newPos;
        else updatedExtras.push({ offset: newPos, length: 0 });
        shift += inserted.length - sel.length;
      });

      setExtraCursors(updatedExtras);
      applyEditAndCursor(nextContent, primaryOffset, primaryOffset, 'Multi-cursor edit');
    },
    [extraCursors, file.content, applyEditAndCursor]
  );

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const ta = e.currentTarget;
    const mod = e.ctrlKey || e.metaKey;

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
      ta.setSelectionRange(clamped, clamped);
      setCursorOffset(clamped);
      onCursorChange(offsetToPosition(file.content, clamped), extraCursors.length);
    };

    const getLineBounds = (offset: number) => {
      const start = file.content.lastIndexOf('\n', Math.max(0, offset - 1)) + 1;
      const rawEnd = file.content.indexOf('\n', offset);
      const end = rawEnd === -1 ? file.content.length : rawEnd;
      return { start, end };
    };

    const moveVertical = (delta: number) => {
      const pos = offsetToPosition(file.content, ta.selectionStart);
      const targetLine = Math.max(0, Math.min(lines.length - 1, pos.line + delta));
      const base = lineStartOffset(file.content, targetLine);
      const targetCol = Math.min(pos.col, (lines[targetLine] ?? '').length);
      moveCaret(base + targetCol);
    };

    if (e.key === 'Escape') {
      if (hoverCard || codeActionsMenu || renameState) {
        e.preventDefault();
        setHoverCard(null);
        setCodeActionsMenu(null);
        setRenameState(null);
        return;
      }
      if (extraCursors.length > 0) {
        e.preventDefault();
        setExtraCursors([]);
        onCursorChange(offsetToPosition(file.content, ta.selectionStart), 0);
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
          const { end } = getLineBounds(ta.selectionStart);
          moveCaret(Math.min(end, ta.selectionStart + 1));
          onVimModeChange('INSERT');
          return;
        }
        if (key === 'o') {
          e.preventDefault();
          pendingVimOpRef.current = null;
          const { end } = getLineBounds(ta.selectionStart);
          const next = file.content.slice(0, end) + '\n' + file.content.slice(end);
          applyEditAndCursor(next, end + 1, end + 1, 'Vim open line');
          onVimModeChange('INSERT');
          return;
        }
        if (key === 'h') {
          e.preventDefault();
          pendingVimOpRef.current = null;
          const { start } = getLineBounds(ta.selectionStart);
          moveCaret(Math.max(start, ta.selectionStart - 1));
          return;
        }
        if (key === 'l') {
          e.preventDefault();
          pendingVimOpRef.current = null;
          const { end } = getLineBounds(ta.selectionStart);
          moveCaret(Math.min(end, ta.selectionStart + 1));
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
          moveCaret(getLineBounds(ta.selectionStart).start);
          return;
        }
        if (key === '$') {
          e.preventDefault();
          pendingVimOpRef.current = null;
          moveCaret(getLineBounds(ta.selectionStart).end);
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
            const res = deleteLines(file.content, ta.selectionStart, ta.selectionEnd);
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
        moveCaret(getLineBounds(ta.selectionStart).start);
        return;
      }
      if (k === 'e') {
        e.preventDefault();
        moveCaret(getLineBounds(ta.selectionStart).end);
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
        const { end } = getLineBounds(ta.selectionStart);
        const killEnd = ta.selectionStart === end && end < file.content.length ? end + 1 : end;
        const next = file.content.slice(0, ta.selectionStart) + file.content.slice(killEnd);
        applyEditAndCursor(next, ta.selectionStart, ta.selectionStart, 'Emacs kill line');
        return;
      }
    }

    // Phase 2 Intelligence shortcuts
    if (mod && e.code === 'Space') {
      e.preventDefault();
      triggerAutocomplete(ta.selectionStart);
      return;
    }
    if (mod && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      triggerHover();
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

    // Phase 1 editing shortcuts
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
    if (mod && e.key.toLowerCase() === 'd') {
      e.preventDefault();
      handleSelectNextOccurrence();
      return;
    }
    if (mod && e.key === '/') {
      e.preventDefault();
      const res = toggleCommentSelection(
        file.content,
        ta.selectionStart,
        ta.selectionEnd,
        file.language
      );
      applyEditAndCursor(res.content, res.selStart, res.selEnd, 'Toggle comment');
      return;
    }
    if (e.altKey && !e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      const res = moveLines(
        file.content,
        ta.selectionStart,
        ta.selectionEnd,
        e.key === 'ArrowUp' ? -1 : 1
      );
      applyEditAndCursor(res.content, res.selStart, res.selEnd, 'Move line');
      return;
    }
    if (e.altKey && e.shiftKey && e.key === 'ArrowDown') {
      e.preventDefault();
      const res = duplicateLines(file.content, ta.selectionStart, ta.selectionEnd);
      applyEditAndCursor(res.content, res.selStart, res.selEnd, 'Duplicate line');
      return;
    }
    if (mod && e.shiftKey && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      const res = deleteLines(file.content, ta.selectionStart, ta.selectionEnd);
      applyEditAndCursor(res.content, res.selStart, res.selEnd, 'Delete line');
      return;
    }

    if (extraCursors.length > 0 && !mod && !e.altKey && e.key.length === 1) {
      e.preventDefault();
      applyMultiCursorInsert(e.key);
      return;
    }

    if (e.key === 'Tab') {
      e.preventDefault();
      if (ta.selectionStart === ta.selectionEnd) {
        const snip = expandSnippet(file.content, ta.selectionStart, file.language);
        if (snip) {
          applyEditAndCursor(snip.content, snip.cursor, snip.cursor, 'Expand snippet');
          return;
        }
      }
      const indentUnit = settings.insertSpaces ? ' '.repeat(settings.tabSize) : '\t';
      const next =
        file.content.slice(0, ta.selectionStart) +
        indentUnit +
        file.content.slice(ta.selectionEnd);
      const pos = ta.selectionStart + indentUnit.length;
      applyEditAndCursor(next, pos, pos, 'Indent');
      return;
    }

    if (e.key === 'Enter' && settings.autoIndent) {
      e.preventDefault();
      const indent = computeAutoIndent(
        file.content,
        ta.selectionStart,
        settings.tabSize,
        settings.insertSpaces
      );
      const insert = `\n${indent}`;
      const next =
        file.content.slice(0, ta.selectionStart) + insert + file.content.slice(ta.selectionEnd);
      const pos = ta.selectionStart + insert.length;
      applyEditAndCursor(next, pos, pos, 'New line');
      return;
    }

    if (settings.autoCloseBrackets && !mod && !e.altKey && e.key.length === 1) {
      const closing = autoCloseChar(e.key);
      if (closing) {
        e.preventDefault();
        const selected = file.content.slice(ta.selectionStart, ta.selectionEnd);
        const next =
          file.content.slice(0, ta.selectionStart) +
          e.key +
          selected +
          closing +
          file.content.slice(ta.selectionEnd);
        const nextStart = ta.selectionStart + 1;
        const nextEnd = nextStart + selected.length;
        applyEditAndCursor(next, nextStart, nextEnd, `Auto-close ${e.key}${closing}`);
      }
    }
  };

  const jumpToMatch = (idx: number) => {
    if (matches.length === 0) return;
    const safeIdx = ((idx % matches.length) + matches.length) % matches.length;
    setActiveMatchIdx(safeIdx);
    const m = matches[safeIdx];
    const targetTop = Math.max(0, m.line * lineHeight - viewportHeight * 0.35);
    if (scrollRef.current) {
      scrollRef.current.scrollTop = targetTop;
      setScrollTop(targetTop);
    }
    if (textareaRef.current) {
      textareaRef.current.setSelectionRange(m.startOffset, m.endOffset);
      setCursorOffset(m.startOffset);
    }
  };

  const handleReplaceOne = () => {
    if (matches.length === 0) return;
    const m = matches[activeMatchIdx % matches.length];
    const next =
      file.content.slice(0, m.startOffset) + replaceText + file.content.slice(m.endOffset);
    applyEditAndCursor(
      next,
      m.startOffset + replaceText.length,
      m.startOffset + replaceText.length,
      'Replace match'
    );
  };

  const handleReplaceAll = () => {
    const re = buildSearchRegex(findQuery);
    if (!re) return;
    const next = file.content.replace(re, replaceText);
    if (next !== file.content) {
      applyEditAndCursor(next, 0, 0, 'Replace all');
    }
  };

  const toggleFold = (lineIdx: number) => {
    setFoldedStarts((prev) => {
      const next = new Set(prev);
      if (next.has(lineIdx)) next.delete(lineIdx);
      else next.add(lineIdx);
      return next;
    });
  };

  const hiddenLines = useMemo(() => {
    if (foldedStarts.size === 0) return new Set<number>();
    const hidden = new Set<number>();
    foldedStarts.forEach((start) => {
      const end = foldMap.get(start);
      if (end !== undefined) {
        for (let l = start + 1; l <= end; l++) hidden.add(l);
      }
    });
    return hidden;
  }, [foldedStarts, foldMap]);

  const extraCursorPositions = useMemo(
    () =>
      extraCursors.map((c) => ({
        pos: offsetToPosition(file.content, c.offset),
        length: c.length,
      })),
    [extraCursors, file.content]
  );

  // Compute screen-relative anchor for floating LSP popovers
  const caretTopPx = Math.max(
    8,
    Math.min(viewportHeight - 180, cursorPos.line * lineHeight - scrollTop + lineHeight + 6)
  );
  const caretLeftPx = Math.max(
    GUTTER_WIDTH + 16,
    Math.min(520, GUTTER_WIDTH + 20 + cursorPos.col * (fontSize * 0.6) - scrollLeft)
  );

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
      {/* Subtle document path + Phase 2 intelligence triggers */}
      <div className="h-[28px] shrink-0 flex items-center justify-between px-4 border-b border-hairline text-[11px] text-ink-muted select-none gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-code truncate text-ink-secondary">{file.path}</span>
          {!isPrimary && <span className="text-ink-muted whitespace-nowrap">· Split Pane</span>}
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
            onClick={triggerGotoDef}
            title="Go to Definition (F12)"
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

      {/* Sticky Scroll Scope Header */}
      {stickyScope && (
        <button
          type="button"
          onClick={() => {
            const targetTop = Math.max(0, stickyScope.line * lineHeight);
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

      {/* Inline Find & Replace Overlay */}
      {findBarOpen && (
        <div className="absolute top-[36px] right-[100px] z-30 w-[340px] border border-hairline-strong bg-surface p-2.5 animate-monolith-modal">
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
                } else if (e.key === 'Enter') {
                  e.preventDefault();
                  jumpToMatch(e.shiftKey ? activeMatchIdx - 1 : activeMatchIdx + 1);
                }
              }}
              placeholder="Find (regex supported)..."
              className="flex-1 bg-canvas border border-hairline px-2 py-1 font-code text-[12px] text-ink-primary placeholder:text-ink-muted focus:border-ink-primary focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShowReplace((v) => !v)}
              title="Toggle Replace"
              className={`p-1 border ${
                showReplace ? 'border-ink-primary text-ink-primary' : 'border-hairline text-ink-muted'
              }`}
            >
              <Replace className="w-3.5 h-3.5" strokeWidth={1.5} />
            </button>
            <button
              type="button"
              onClick={onCloseFindBar}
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
                className={`px-1.5 py-0.5 border font-code ${
                  findQuery.wholeWord
                    ? 'border-ink-primary text-ink-primary bg-subtle'
                    : 'border-hairline text-ink-muted'
                }`}
              >
                \b
              </button>
            </div>
            <div className="flex items-center gap-2 font-code tabular-nums text-ink-muted">
              <span>
                {matches.length > 0 ? `${(activeMatchIdx % matches.length) + 1}/${matches.length}` : '0/0'}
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
                type="text"
                value={replaceText}
                onChange={(e) => setReplaceText(e.target.value)}
                placeholder="Replace with..."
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
          className="flex-1 overflow-auto relative bg-canvas"
        >
          <div
            style={{
              height: `${totalContentHeight}px`,
              minWidth: settings.wordWrap ? '100%' : 'max(100%, 1100px)',
            }}
            className="relative"
          >
            {/* Virtualized Syntax-Highlighted Visible Slice */}
            <div
              aria-hidden="true"
              style={{ transform: `translateY(${startLine * lineHeight}px)` }}
              className="absolute left-0 right-0 top-0 pointer-events-none select-none"
            >
              {lines.slice(startLine, endLine).map((rawLine, idx) => {
                const lineIdx = startLine + idx;
                if (hiddenLines.has(lineIdx)) {
                  return <div key={lineIdx} style={{ height: `${lineHeight}px` }} className="opacity-20" />;
                }

                const isCurrentLine = lineIdx === cursorPos.line;
                const diag = diagByLine.get(lineIdx);
                const hasBreakpoint = breakpointSet.has(lineIdx);
                const isPausedDebugLine = activeDebugLine === lineIdx;
                const foldEnd = foldMap.get(lineIdx);
                const isFolded = foldedStarts.has(lineIdx);
                const lineMatches = matchesByLine.get(lineIdx);
                const tokens = tokenizeLine(rawLine, file.language, languages);

                return (
                  <div
                    key={lineIdx}
                    style={{
                      height: `${lineHeight}px`,
                      lineHeight: `${lineHeight}px`,
                      fontSize: `${fontSize}px`,
                    }}
                    className={`flex items-baseline font-code relative ${
                      isPausedDebugLine
                        ? 'bg-subtle ring-1 ring-inset ring-ink-primary/40'
                        : isCurrentLine
                          ? 'bg-active-line'
                          : ''
                    }`}
                  >
                    {/* Hairline Gutter (click line number to toggle DAP breakpoint) */}
                    <div
                      style={{
                        width: `${GUTTER_WIDTH}px`,
                        transform: `translateX(${scrollLeft}px)`,
                      }}
                      className="shrink-0 flex items-center justify-end pr-2.5 gap-1 bg-canvas border-r border-hairline text-[11px] tabular-nums select-none pointer-events-auto z-10"
                    >
                      {hasBreakpoint && (
                        <span
                          title={`DAP Breakpoint at line ${lineIdx + 1}`}
                          className="w-1.5 h-1.5 bg-ink-primary shrink-0"
                        />
                      )}
                      {diag && (
                        <span
                          title={`${diag.severity.toUpperCase()}: ${diag.message}`}
                          className={`font-semibold text-[10px] ${
                            diag.severity === 'error' ? 'text-diag-error' : 'text-diag-warn'
                          }`}
                        >
                          {diag.severity === 'error' ? 'E' : 'W'}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => onToggleBreakpoint(lineIdx)}
                        title={
                          hasBreakpoint
                            ? `Remove breakpoint on line ${lineIdx + 1}`
                            : `Set DAP breakpoint on line ${lineIdx + 1}`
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
                    </div>

                    {/* Code Line Content */}
                    <div
                      className={`pl-5 pr-8 flex-1 relative ${
                        settings.wordWrap ? 'whitespace-pre-wrap break-all' : 'whitespace-pre'
                      }`}
                    >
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
                              ? 'underline decoration-diag-error decoration-wavy underline-offset-4'
                              : 'underline decoration-diag-warn decoration-dotted underline-offset-4'
                            : undefined
                        }
                      >
                        {tokens.length === 0 ? (
                          '\u200b'
                        ) : (
                          tokens.map((tok, ti) => (
                            <span key={ti} className={`tok-${tok.kind}`}>
                              {tok.text}
                            </span>
                          ))
                        )}
                      </span>

                      {isFolded && foldEnd !== undefined && (
                        <span className="ml-2 text-[11px] text-ink-muted font-sans">
                          ··· {foldEnd - lineIdx} lines folded
                        </span>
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

            {/* Synchronized Editable Textarea */}
            <textarea
              ref={textareaRef}
              aria-label={`Code editor for ${file.path}`}
              value={file.content}
              readOnly={file.readOnly}
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              wrap={settings.wordWrap ? 'soft' : 'off'}
              onChange={(e) => {
                const next = e.target.value;
                const pos = e.target.selectionStart ?? 0;
                onChangeContent(next, 'Edit buffer', pos);
                setCursorOffset(pos);
                setHoverCard(null);
                setCodeActionsMenu(null);
                onCursorChange(offsetToPosition(next, pos), extraCursors.length);

                // Refresh completion popup live if open
                if (completionState) {
                  const updated = getCompletions({ ...file, content: next }, pos, allFiles, languages);
                  if (updated.items.length > 0) {
                    setCompletionState({
                      startOffset: updated.startOffset,
                      items: updated.items,
                      selectedIdx: 0,
                    });
                  } else {
                    setCompletionState(null);
                  }
                }
              }}
              onKeyDown={handleKeyDown}
              onClick={() => {
                setCompletionState(null);
                setCodeActionsMenu(null);
                syncSelectionFromTextarea();
              }}
              onKeyUp={syncSelectionFromTextarea}
              onSelect={syncSelectionFromTextarea}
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
              className={`absolute top-0 bg-transparent text-transparent caret-ink-primary font-code resize-none border-0 focus:outline-none overflow-hidden selection:bg-selection/70 ${
                settings.wordWrap ? 'whitespace-pre-wrap break-all' : 'whitespace-pre'
              }`}
            />
          </div>
        </div>

        {/* Phase 2 Floating Signature Help Bar */}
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

        {/* Phase 2 Floating Autocomplete Popup */}
        {completionState && completionState.items.length > 0 && (
          <div
            style={{ top: `${caretTopPx}px`, left: `${caretLeftPx}px` }}
            role="listbox"
            aria-label="Autocomplete suggestions"
            className="absolute z-30 w-[320px] max-h-[240px] overflow-y-auto border border-hairline-strong bg-surface animate-monolith-modal"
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
                  <span className="font-code text-[10px] text-ink-muted w-[38px] shrink-0">
                    {item.kind}
                  </span>
                  <span className="font-code truncate">{item.label}</span>
                </span>
                <span className="text-[10px] font-code text-ink-muted truncate max-w-[110px] ml-2">
                  {item.detail}
                </span>
              </button>
            ))}
          </div>
        )}

        {/* Phase 2 Hover Info Card */}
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
                  onClick={triggerGotoDef}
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

        {/* Phase 2 Code Actions Menu */}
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

        {/* Phase 2 Inline Rename Symbol Modal */}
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

        {/* Optional GPU-friendly HTML5 Canvas Minimap */}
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
