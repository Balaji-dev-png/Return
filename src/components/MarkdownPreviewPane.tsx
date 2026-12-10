import React, { useMemo } from 'react';
import { Code2, Columns2, Eye, FileText } from 'lucide-react';
import { EditorViewMode, WorkspaceFile } from '../types/editor';
import { MarkdownInlineToken, parseMarkdownBlocks, parseMarkdownInline } from '../engine/phase9Engine';

interface MarkdownPreviewPaneProps {
  file: WorkspaceFile;
  viewMode: EditorViewMode;
  onChangeViewMode: (mode: EditorViewMode) => void;
  onJumpToLine?: (line: number) => void;
}

function InlineTokens({ tokens }: { tokens: MarkdownInlineToken[] }) {
  return (
    <>
      {tokens.map((tok, idx) => {
        if (tok.type === 'bold') {
          return (
            <strong key={idx} className="font-semibold text-neutral-950 dark:text-neutral-50">
              {tok.value}
            </strong>
          );
        }
        if (tok.type === 'italic') {
          return (
            <em key={idx} className="italic text-neutral-700 dark:text-neutral-300">
              {tok.value}
            </em>
          );
        }
        if (tok.type === 'code') {
          return (
            <code
              key={idx}
              className="font-mono text-[12px] px-1 py-0.5 border border-neutral-300 dark:border-neutral-800 bg-neutral-100 dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100"
            >
              {tok.value}
            </code>
          );
        }
        if (tok.type === 'link') {
          return (
            <span
              key={idx}
              title={tok.href}
              className="underline decoration-neutral-500 underline-offset-2 text-neutral-900 dark:text-neutral-100 cursor-default"
            >
              {tok.label}
            </span>
          );
        }
        return <React.Fragment key={idx}>{tok.value}</React.Fragment>;
      })}
    </>
  );
}

export const MarkdownPreviewPane: React.FC<MarkdownPreviewPaneProps> = ({
  file,
  viewMode,
  onChangeViewMode,
  onJumpToLine,
}) => {
  const blocks = useMemo(() => parseMarkdownBlocks(file.content), [file.content]);

  return (
    <div
      className="h-full w-full flex flex-col bg-white dark:bg-[#0A0A0A] text-neutral-900 dark:text-neutral-100 overflow-hidden"
      role="region"
      aria-label={`Markdown preview for ${file.name}`}
    >
      {/* Monochrome Preview Header */}
      <div className="h-8 px-3 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between text-[11px] shrink-0 bg-neutral-50 dark:bg-[#0D0D0D]">
        <div className="flex items-center gap-2 min-w-0">
          <FileText className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
          <span className="font-medium truncate">{file.name}</span>
          <span className="text-neutral-500 uppercase tracking-wider text-[10px]">
            Preview · {blocks.length} blocks
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onChangeViewMode('code')}
            title="Switch to Source Editor"
            className={`px-2 py-0.5 border text-[10px] flex items-center gap-1 transition-colors duration-100 ${
              viewMode === 'code'
                ? 'border-neutral-900 dark:border-neutral-100 bg-neutral-900 dark:bg-neutral-100 text-white dark:text-black'
                : 'border-neutral-300 dark:border-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-900'
            }`}
          >
            <Code2 className="w-3 h-3" />
            Source
          </button>
          <button
            type="button"
            onClick={() => onChangeViewMode('markdown-split')}
            title="Side-by-Side Source + Live Preview"
            className={`px-2 py-0.5 border text-[10px] flex items-center gap-1 transition-colors duration-100 ${
              viewMode === 'markdown-split'
                ? 'border-neutral-900 dark:border-neutral-100 bg-neutral-900 dark:bg-neutral-100 text-white dark:text-black'
                : 'border-neutral-300 dark:border-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-900'
            }`}
          >
            <Columns2 className="w-3 h-3" />
            Split
          </button>
          <button
            type="button"
            onClick={() => onChangeViewMode('markdown-preview')}
            title="Full Markdown Preview"
            className={`px-2 py-0.5 border text-[10px] flex items-center gap-1 transition-colors duration-100 ${
              viewMode === 'markdown-preview'
                ? 'border-neutral-900 dark:border-neutral-100 bg-neutral-900 dark:bg-neutral-100 text-white dark:text-black'
                : 'border-neutral-300 dark:border-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-900'
            }`}
          >
            <Eye className="w-3 h-3" />
            Preview
          </button>
        </div>
      </div>

      {/* Monochrome Rendered Document Body (100% Safe React JSX) */}
      <div className="flex-1 overflow-y-auto px-6 py-5">
        <article className="max-w-3xl mx-auto space-y-4 text-[13px] leading-relaxed">
          {blocks.length === 0 ? (
            <p className="text-neutral-500 italic text-xs">Empty Markdown document.</p>
          ) : (
            blocks.map((block, idx) => {
              if (block.type === 'heading') {
                const sizeClasses: Record<number, string> = {
                  1: 'text-2xl font-semibold tracking-tight pb-2 border-b border-neutral-300 dark:border-neutral-800',
                  2: 'text-lg font-semibold tracking-tight pb-1 border-b border-neutral-200 dark:border-neutral-900 mt-5',
                  3: 'text-base font-semibold mt-4',
                  4: 'text-sm font-semibold mt-3',
                  5: 'text-xs font-semibold uppercase tracking-wider mt-3',
                  6: 'text-xs font-medium uppercase tracking-wider text-neutral-500 mt-3',
                };
                return (
                  <div
                    key={idx}
                    onClick={() => onJumpToLine?.(block.line)}
                    title={`Line ${block.line}`}
                    className={`${sizeClasses[block.level]} cursor-pointer hover:opacity-80`}
                  >
                    <InlineTokens tokens={parseMarkdownInline(block.text)} />
                  </div>
                );
              }

              if (block.type === 'hr') {
                return <hr key={idx} className="border-t border-neutral-300 dark:border-neutral-800 my-4" />;
              }

              if (block.type === 'code') {
                return (
                  <div
                    key={idx}
                    className="border border-neutral-300 dark:border-neutral-800 bg-neutral-50 dark:bg-[#111111]"
                  >
                    <div className="px-3 py-1 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between text-[10px] uppercase tracking-wider text-neutral-500 font-mono">
                      <span>{block.language}</span>
                      <span>Ln {block.line}</span>
                    </div>
                    <pre className="p-3 overflow-x-auto font-mono text-[12px] leading-5 text-neutral-800 dark:text-neutral-200">
                      <code>{block.code}</code>
                    </pre>
                  </div>
                );
              }

              if (block.type === 'blockquote') {
                return (
                  <blockquote
                    key={idx}
                    className="border-l-2 border-neutral-500 dark:border-neutral-400 pl-3 py-0.5 text-neutral-700 dark:text-neutral-300 italic space-y-1 bg-neutral-50/50 dark:bg-neutral-900/30"
                  >
                    {block.lines.map((line, lIdx) => (
                      <p key={lIdx}>
                        <InlineTokens tokens={parseMarkdownInline(line)} />
                      </p>
                    ))}
                  </blockquote>
                );
              }

              if (block.type === 'table') {
                return (
                  <div key={idx} className="overflow-x-auto border border-neutral-300 dark:border-neutral-800">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-neutral-300 dark:border-neutral-800 bg-neutral-100 dark:bg-neutral-900">
                          {block.headers.map((h, hIdx) => (
                            <th key={hIdx} className="px-3 py-1.5 font-semibold border-r last:border-r-0 border-neutral-200 dark:border-neutral-800">
                              <InlineTokens tokens={parseMarkdownInline(h)} />
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {block.rows.map((row, rIdx) => (
                          <tr key={rIdx} className="border-b last:border-b-0 border-neutral-200 dark:border-neutral-900">
                            {row.map((cell, cIdx) => (
                              <td key={cIdx} className="px-3 py-1.5 border-r last:border-r-0 border-neutral-200 dark:border-neutral-900">
                                <InlineTokens tokens={parseMarkdownInline(cell)} />
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                );
              }

              if (block.type === 'list') {
                const Tag = block.ordered ? 'ol' : 'ul';
                return (
                  <Tag
                    key={idx}
                    className={`space-y-1 pl-5 ${block.ordered ? 'list-decimal' : 'list-disc'}`}
                  >
                    {block.items.map((item, iIdx) => (
                      <li key={iIdx} className={item.checked !== undefined ? 'list-none -ml-4 flex items-start gap-2' : ''}>
                        {item.checked !== undefined && (
                          <span
                            className="inline-flex items-center justify-center w-3.5 h-3.5 mt-1 border border-neutral-500 text-[9px] font-mono shrink-0"
                            aria-label={item.checked ? 'Checked' : 'Unchecked'}
                          >
                            {item.checked ? '×' : ''}
                          </span>
                        )}
                        <span className={item.checked ? 'line-through text-neutral-500' : ''}>
                          <InlineTokens tokens={parseMarkdownInline(item.text)} />
                        </span>
                      </li>
                    ))}
                  </Tag>
                );
              }

              return (
                <p
                  key={idx}
                  onClick={() => onJumpToLine?.(block.line)}
                  className="text-neutral-800 dark:text-neutral-200"
                >
                  <InlineTokens tokens={parseMarkdownInline(block.text)} />
                </p>
              );
            })
          )}
        </article>
      </div>
    </div>
  );
};
