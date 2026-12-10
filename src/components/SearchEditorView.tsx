import React, { useMemo, useState } from 'react';
import { Replace, Search } from 'lucide-react';
import type { SearchQuery, WorkspaceFile } from '../types/editor';
import { findMatchesInContent, matchGlobPattern } from '../engine/bufferOps';
import { computeReplacePreviewItems } from '../engine/phase6Engine';

interface SearchEditorViewProps {
  files: WorkspaceFile[];
  initialPattern?: string;
  onJumpToFileLine: (fileId: string, line: number, col?: number) => void;
  onReplaceInFiles: (
    query: SearchQuery,
    replacement: string,
    includeGlob: string,
    excludeGlob: string
  ) => void;
}

export const SearchEditorView: React.FC<SearchEditorViewProps> = ({
  files,
  initialPattern = '',
  onJumpToFileLine,
  onReplaceInFiles,
}) => {
  const [query, setQuery] = useState<SearchQuery>({
    pattern: initialPattern,
    isRegex: false,
    caseSensitive: false,
    wholeWord: false,
    preserveCase: false,
  });
  const [replacement, setReplacement] = useState('');
  const [includeGlob, setIncludeGlob] = useState('');
  const [excludeGlob, setExcludeGlob] = useState('node_modules/**, target/**');
  const [contextLines, setContextLines] = useState(2);
  const [showReplacePreview, setShowReplacePreview] = useState(false);

  const groupedResults = useMemo(() => {
    if (!query.pattern.trim()) return [];
    const groups: Array<{
      file: WorkspaceFile;
      lines: string[];
      matchLineSet: Set<number>;
      matchCols: Map<number, number>;
      matchCount: number;
    }> = [];

    for (const file of files) {
      if (file.largeFileMode || file.isBinary) continue;
      if (includeGlob.trim() && !matchGlobPattern(file.path, includeGlob)) continue;
      if (excludeGlob.trim() && matchGlobPattern(file.path, excludeGlob)) continue;

      const matches = findMatchesInContent(file.content, query);
      if (matches.length === 0) continue;

      const matchLineSet = new Set<number>();
      const matchCols = new Map<number, number>();
      for (const m of matches) {
        matchLineSet.add(m.line);
        if (!matchCols.has(m.line)) matchCols.set(m.line, m.col);
      }
      groups.push({
        file,
        lines: file.content.split('\n'),
        matchLineSet,
        matchCols,
        matchCount: matches.length,
      });
    }
    return groups;
  }, [files, query, includeGlob, excludeGlob]);

  const previewItems = useMemo(
    () =>
      showReplacePreview && query.pattern.trim()
        ? computeReplacePreviewItems(files, query, replacement, includeGlob, excludeGlob, 150)
        : [],
    [showReplacePreview, files, query, replacement, includeGlob, excludeGlob]
  );

  const totalMatches = groupedResults.reduce((acc, g) => acc + g.matchCount, 0);

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-canvas text-ink-primary overflow-hidden">
      {/* Search Editor Header Controls */}
      <div className="p-4 border-b border-hairline bg-surface space-y-2.5 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Search className="w-4 h-4 text-ink-primary" strokeWidth={1.5} />
            <span className="text-[12px] font-semibold tracking-wide">Search Editor</span>
            <span className="font-code text-[11px] text-ink-muted tabular-nums">
              {totalMatches} match{totalMatches === 1 ? '' : 'es'} in {groupedResults.length} file
              {groupedResults.length === 1 ? '' : 's'}
            </span>
          </div>
          <div className="flex items-center gap-2 text-[11px]">
            <label className="flex items-center gap-1.5 text-ink-secondary">
              Context lines
              <input
                type="number"
                min={0}
                max={6}
                value={contextLines}
                onChange={(e) => setContextLines(Math.max(0, Math.min(6, Number(e.target.value) || 0)))}
                className="w-11 px-1.5 py-0.5 border border-hairline bg-canvas font-code text-ink-primary text-center focus:border-ink-primary focus:outline-none"
              />
            </label>
            <button
              type="button"
              onClick={() => setShowReplacePreview((v) => !v)}
              className={`px-2 py-0.5 border text-[11px] cursor-pointer ${
                showReplacePreview
                  ? 'border-ink-primary bg-ink-primary text-canvas'
                  : 'border-hairline text-ink-secondary hover:text-ink-primary'
              }`}
            >
              {showReplacePreview ? 'Hide Replace Preview' : 'Replace Preview'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
          <div className="flex items-center gap-1">
            <input
              type="text"
              value={query.pattern}
              onChange={(e) => setQuery((q) => ({ ...q, pattern: e.target.value }))}
              placeholder="Search pattern across local workspace..."
              className="flex-1 bg-canvas border border-hairline px-2.5 py-1.5 font-code text-[12px] text-ink-primary placeholder:text-ink-muted focus:border-ink-primary focus:outline-none"
            />
            {(
              [
                ['isRegex', '.*', 'Regular Expression'],
                ['caseSensitive', 'Aa', 'Match Case'],
                ['wholeWord', '\\b', 'Whole Word'],
                ['preserveCase', 'AB', 'Preserve Case'],
              ] as const
            ).map(([k, lbl, title]) => (
              <button
                key={k}
                type="button"
                title={title}
                onClick={() => setQuery((q) => ({ ...q, [k]: !q[k] }))}
                className={`px-2 py-1.5 border font-code text-[11px] cursor-pointer ${
                  query[k]
                    ? 'border-ink-primary bg-ink-primary text-canvas font-medium'
                    : 'border-hairline text-ink-muted hover:text-ink-primary'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={replacement}
              onChange={(e) => setReplacement(e.target.value)}
              placeholder="Replace with ($1 capture & Preserve Case supported)..."
              className="flex-1 bg-canvas border border-hairline px-2.5 py-1.5 font-code text-[12px] text-ink-primary placeholder:text-ink-muted focus:border-ink-primary focus:outline-none"
            />
            <button
              type="button"
              disabled={!query.pattern.trim() || totalMatches === 0}
              onClick={() => onReplaceInFiles(query, replacement, includeGlob, excludeGlob)}
              className="inline-flex items-center gap-1 px-3 py-1.5 border border-ink-primary bg-ink-primary text-canvas text-[11px] font-medium disabled:opacity-40 cursor-pointer shrink-0"
            >
              <Replace className="w-3.5 h-3.5" strokeWidth={1.5} />
              Replace All
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-[11px]">
          <input
            type="text"
            value={includeGlob}
            onChange={(e) => setIncludeGlob(e.target.value)}
            placeholder="Files to include (e.g. src/**/*.rs, *.ts)"
            className="bg-canvas border border-hairline px-2.5 py-1 font-code text-ink-primary placeholder:text-ink-muted focus:border-ink-primary focus:outline-none"
          />
          <input
            type="text"
            value={excludeGlob}
            onChange={(e) => setExcludeGlob(e.target.value)}
            placeholder="Files to exclude (e.g. target/**, node_modules/**)"
            className="bg-canvas border border-hairline px-2.5 py-1 font-code text-ink-primary placeholder:text-ink-muted focus:border-ink-primary focus:outline-none"
          />
        </div>
      </div>

      {/* Results Body */}
      <div className="flex-1 overflow-auto p-4 space-y-4 font-code text-[12px]">
        {!query.pattern.trim() ? (
          <div className="text-ink-muted font-sans text-[12px]">
            Enter a query above to inspect full context matches or preview Proposal A replacements across all local workspace files.
          </div>
        ) : showReplacePreview ? (
          previewItems.length === 0 ? (
            <div className="text-ink-muted font-sans text-[12px]">
              No lines would change with the current replacement string.
            </div>
          ) : (
            <div className="space-y-2">
              <div className="text-[11px] font-sans text-ink-secondary">
                Previewing {previewItems.length} line change(s) before writing to local disk:
              </div>
              {previewItems.map((item, idx) => (
                <div
                  key={`${item.fileId}-${item.line}-${idx}`}
                  className="border border-hairline overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => onJumpToFileLine(item.fileId, item.line, 0)}
                    className="w-full text-left px-3 py-1 bg-surface border-b border-hairline text-[11px] text-ink-primary hover:underline cursor-pointer"
                  >
                    {item.filePath}:{item.line + 1}
                  </button>
                  <div className="px-3 py-0.5 diff-hatch-removed text-ink-secondary whitespace-pre overflow-x-auto">
                    - {item.originalLine}
                  </div>
                  <div className="px-3 py-0.5 diff-tint-added text-ink-primary whitespace-pre overflow-x-auto">
                    + {item.replacedLine}
                  </div>
                </div>
              ))}
            </div>
          )
        ) : groupedResults.length === 0 ? (
          <div className="text-ink-muted font-sans text-[12px]">No matches found.</div>
        ) : (
          groupedResults.map((group) => {
            const visibleSet = new Set<number>();
            group.matchLineSet.forEach((lineNum) => {
              for (
                let l = Math.max(0, lineNum - contextLines);
                l <= Math.min(group.lines.length - 1, lineNum + contextLines);
                l++
              ) {
                visibleSet.add(l);
              }
            });
            const ordered = Array.from(visibleSet).sort((a, b) => a - b);

            return (
              <div key={group.file.id} className="border border-hairline">
                <div className="flex items-center justify-between px-3 py-1.5 bg-surface border-b border-hairline">
                  <button
                    type="button"
                    onClick={() => onJumpToFileLine(group.file.id, ordered[0] ?? 0, 0)}
                    className="text-ink-primary font-medium hover:underline cursor-pointer"
                  >
                    {group.file.path}
                  </button>
                  <span className="text-[10px] text-ink-muted tabular-nums">
                    {group.matchCount} match{group.matchCount === 1 ? '' : 'es'}
                  </span>
                </div>
                <div className="divide-y divide-hairline/40">
                  {ordered.map((lineIdx, idx) => {
                    const isMatch = group.matchLineSet.has(lineIdx);
                    const gap = idx > 0 && lineIdx > ordered[idx - 1] + 1;
                    return (
                      <React.Fragment key={lineIdx}>
                        {gap && (
                          <div className="px-3 py-0.5 text-[10px] text-ink-faint bg-surface/50 select-none">
                            ···
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            onJumpToFileLine(
                              group.file.id,
                              lineIdx,
                              group.matchCols.get(lineIdx) ?? 0
                            )
                          }
                          className={`w-full flex items-baseline text-left px-3 py-0.5 hover:bg-subtle cursor-pointer ${
                            isMatch ? 'bg-active-line text-ink-primary font-medium' : 'text-ink-muted'
                          }`}
                        >
                          <span className="w-10 shrink-0 text-right pr-3 text-[10px] tabular-nums select-none">
                            {lineIdx + 1}
                            {isMatch ? ':' : ' '}
                          </span>
                          <span className="whitespace-pre truncate">{group.lines[lineIdx] || ' '}</span>
                        </button>
                      </React.Fragment>
                    );
                  })}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
