import React, { useMemo, useState } from 'react';
import { Columns2, Rows2, X } from 'lucide-react';
import { computeLineDiff } from '../engine/phase3Engine';

interface DiffViewerModalProps {
  open: boolean;
  filePath: string;
  baseLabel: string;
  oldText: string;
  newText: string;
  onClose: () => void;
}

export const DiffViewerModal: React.FC<DiffViewerModalProps> = ({
  open,
  filePath,
  baseLabel,
  oldText,
  newText,
  onClose,
}) => {
  const [sideBySide, setSideBySide] = useState(true);

  const lines = useMemo(
    () => (open ? computeLineDiff(oldText, newText) : []),
    [open, oldText, newText]
  );

  if (!open) return null;

  const addedCount = lines.filter((l) => l.kind === 'added').length;
  const removedCount = lines.filter((l) => l.kind === 'removed').length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-6"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Monochrome diff viewer for ${filePath}`}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[1060px] h-[80vh] flex flex-col border border-hairline-strong bg-canvas animate-monolith-modal"
      >
        <div className="h-[44px] shrink-0 flex items-center justify-between px-4 border-b border-hairline bg-surface">
          <div className="flex items-center gap-3 min-w-0">
            <h2 className="text-[13px] font-semibold text-ink-primary truncate font-code">
              {filePath}
            </h2>
            <span className="text-[11px] text-ink-muted whitespace-nowrap">
              {baseLabel} → Working Tree
            </span>
            <span className="font-code text-[11px] tabular-nums text-ink-primary whitespace-nowrap">
              +{addedCount} / −{removedCount}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setSideBySide((s) => !s)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 border border-hairline text-[11px] text-ink-primary hover:bg-subtle"
            >
              {sideBySide ? (
                <>
                  <Rows2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                  Unified
                </>
              ) : (
                <>
                  <Columns2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                  Split
                </>
              )}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Diff Viewer"
              className="p-1 text-ink-muted hover:text-ink-primary"
            >
              <X className="w-4 h-4" strokeWidth={1.5} />
            </button>
          </div>
        </div>

        {/* Diff Body — strictly monochrome luminance + typographic + / - markers */}
        <div className="flex-1 overflow-auto font-code text-[12px] leading-[22px]">
          {addedCount === 0 && removedCount === 0 ? (
            <div className="p-8 text-center text-ink-muted font-sans text-[13px]">
              Working buffer matches {baseLabel} with zero differences.
            </div>
          ) : sideBySide ? (
            <div className="min-w-[720px]">
              {lines.map((line, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-2 divide-x divide-hairline border-b border-hairline/40"
                >
                  {/* Left: Base */}
                  <div
                    className={`flex px-3 ${
                      line.kind === 'removed'
                        ? 'diff-hatch-removed text-ink-primary'
                        : line.kind === 'added'
                          ? 'bg-canvas text-ink-faint'
                          : 'text-ink-secondary'
                    }`}
                  >
                    <span className="w-10 text-right pr-3 text-ink-muted tabular-nums select-none shrink-0">
                      {line.oldLine ?? ''}
                    </span>
                    <span className="w-4 select-none shrink-0 font-semibold text-ink-primary">
                      {line.kind === 'removed' ? '−' : ' '}
                    </span>
                    <span
                      className={`whitespace-pre overflow-x-hidden ${
                        line.kind === 'removed' ? 'opacity-85' : ''
                      }`}
                    >
                      {line.kind === 'added' ? '' : line.text}
                    </span>
                  </div>

                  {/* Right: Working */}
                  <div
                    className={`flex px-3 ${
                      line.kind === 'added'
                        ? 'diff-tint-added text-ink-primary font-medium'
                        : line.kind === 'removed'
                          ? 'bg-canvas text-ink-faint'
                          : 'text-ink-secondary'
                    }`}
                  >
                    <span className="w-10 text-right pr-3 text-ink-muted tabular-nums select-none shrink-0">
                      {line.newLine ?? ''}
                    </span>
                    <span className="w-4 select-none shrink-0 font-semibold text-ink-primary">
                      {line.kind === 'added' ? '+' : ' '}
                    </span>
                    <span className="whitespace-pre overflow-x-hidden">
                      {line.kind === 'removed' ? '' : line.text}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div>
              {lines.map((line, idx) => (
                <div
                  key={idx}
                  className={`flex px-3 border-b border-hairline/30 ${
                    line.kind === 'added'
                      ? 'diff-tint-added text-ink-primary font-medium'
                      : line.kind === 'removed'
                        ? 'diff-hatch-removed text-ink-secondary'
                        : 'text-ink-secondary'
                  }`}
                >
                  <span className="w-10 text-right pr-2 text-ink-muted tabular-nums select-none shrink-0">
                    {line.oldLine ?? ''}
                  </span>
                  <span className="w-10 text-right pr-3 text-ink-muted tabular-nums select-none shrink-0">
                    {line.newLine ?? ''}
                  </span>
                  <span className="w-5 select-none shrink-0 font-semibold text-ink-primary">
                    {line.kind === 'added' ? '+' : line.kind === 'removed' ? '−' : ' '}
                  </span>
                  <span className="whitespace-pre">{line.text}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
