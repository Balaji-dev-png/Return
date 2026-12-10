import React, { useMemo, useState } from 'react';
import { Binary, Code2, Image as ImageIcon, ZoomIn, ZoomOut, RotateCcw } from 'lucide-react';
import type { EditorViewMode, WorkspaceFile } from '../types/editor';
import { computeHexDumpRows, isImageFile } from '../engine/phase5Engine';

interface BinaryImageViewerProps {
  file: WorkspaceFile;
  viewMode: EditorViewMode;
  onChangeViewMode: (mode: EditorViewMode) => void;
}

export const BinaryImageViewer: React.FC<BinaryImageViewerProps> = ({
  file,
  viewMode,
  onChangeViewMode,
}) => {
  const [zoom, setZoom] = useState(100);
  const [imgDimensions, setImgDimensions] = useState<{ w: number; h: number } | null>(null);
  const [selectedByteOffset, setSelectedByteOffset] = useState<number | null>(null);

  const isImg = isImageFile(file);

  const hexData = useMemo(
    () => computeHexDumpRows(file.content, file.binaryDataUrl, 512),
    [file.content, file.binaryDataUrl]
  );

  const selectedByte = useMemo(() => {
    if (selectedByteOffset === null) return null;
    const rowIdx = Math.floor(selectedByteOffset / 16);
    const colIdx = selectedByteOffset % 16;
    const row = hexData.rows[rowIdx];
    if (!row || colIdx >= row.bytes.length) return null;
    const val = row.bytes[colIdx];
    const nextByte =
      colIdx + 1 < row.bytes.length
        ? row.bytes[colIdx + 1]
        : hexData.rows[rowIdx + 1]?.bytes[0] ?? 0;
    return {
      offset: selectedByteOffset,
      value: val,
      hex: val.toString(16).toUpperCase().padStart(2, '0'),
      bin: val.toString(2).padStart(8, '0'),
      uint16Le: val | (nextByte << 8),
      ascii: val >= 0x20 && val <= 0x7e ? String.fromCharCode(val) : 'non-printable',
    };
  }, [selectedByteOffset, hexData.rows]);

  const effectiveMode: 'image' | 'hex' =
    viewMode === 'image' || (viewMode !== 'hex' && isImg) ? 'image' : 'hex';

  const imageSrc = useMemo(() => {
    if (file.binaryDataUrl) return file.binaryDataUrl;
    if (file.path.toLowerCase().endsWith('.svg')) {
      return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(file.content)}`;
    }
    return '';
  }, [file.binaryDataUrl, file.path, file.content]);

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-canvas text-ink-primary overflow-hidden">
      {/* Hairline viewer toolbar */}
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-hairline bg-surface shrink-0 text-[11px]">
        <div className="flex items-center gap-2 min-w-0">
          {effectiveMode === 'image' ? (
            <ImageIcon className="w-3.5 h-3.5 text-ink-primary shrink-0" strokeWidth={1.5} />
          ) : (
            <Binary className="w-3.5 h-3.5 text-ink-primary shrink-0" strokeWidth={1.5} />
          )}
          <span className="font-semibold text-ink-primary">
            {effectiveMode === 'image' ? 'Image Viewer' : 'Hex Viewer'}
          </span>
          <span className="font-code text-ink-muted truncate">{file.path}</span>
          <span className="font-code text-[10px] text-ink-muted tabular-nums">
            {hexData.totalBytes.toLocaleString()} bytes
            {imgDimensions && effectiveMode === 'image'
              ? ` · ${imgDimensions.w}×${imgDimensions.h}px`
              : ''}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {effectiveMode === 'image' && (
            <div className="flex items-center gap-1 mr-2 border-r border-hairline pr-2">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(25, z - 25))}
                className="p-1 text-ink-secondary hover:text-ink-primary cursor-pointer"
                title="Zoom Out"
              >
                <ZoomOut className="w-3.5 h-3.5" strokeWidth={1.5} />
              </button>
              <span className="font-code text-[10px] tabular-nums w-9 text-center text-ink-primary">
                {zoom}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(400, z + 25))}
                className="p-1 text-ink-secondary hover:text-ink-primary cursor-pointer"
                title="Zoom In"
              >
                <ZoomIn className="w-3.5 h-3.5" strokeWidth={1.5} />
              </button>
              <button
                type="button"
                onClick={() => setZoom(100)}
                className="p-1 text-ink-muted hover:text-ink-primary cursor-pointer"
                title="Reset Zoom"
              >
                <RotateCcw className="w-3 h-3" strokeWidth={1.5} />
              </button>
            </div>
          )}

          {isImg && (
            <button
              type="button"
              onClick={() => onChangeViewMode('image')}
              className={`px-2 py-0.5 text-[10px] border transition-colors cursor-pointer ${
                effectiveMode === 'image'
                  ? 'border-ink-primary bg-ink-primary text-canvas'
                  : 'border-hairline text-ink-secondary hover:text-ink-primary'
              }`}
            >
              Image
            </button>
          )}
          <button
            type="button"
            onClick={() => onChangeViewMode('hex')}
            className={`px-2 py-0.5 text-[10px] border transition-colors cursor-pointer ${
              effectiveMode === 'hex'
                ? 'border-ink-primary bg-ink-primary text-canvas'
                : 'border-hairline text-ink-secondary hover:text-ink-primary'
            }`}
          >
            Hex
          </button>
          {(!file.isBinary || file.path.toLowerCase().endsWith('.svg')) && (
            <button
              type="button"
              onClick={() => onChangeViewMode('code')}
              className="flex items-center gap-1 px-2 py-0.5 text-[10px] border border-hairline text-ink-secondary hover:border-ink-primary hover:text-ink-primary transition-colors cursor-pointer"
            >
              <Code2 className="w-3 h-3" strokeWidth={1.5} />
              Code
            </button>
          )}
        </div>
      </div>

      {/* Main Content */}
      {effectiveMode === 'image' ? (
        <div className="flex-1 overflow-auto flex items-center justify-center p-8 checkerboard-monochrome">
          {imageSrc ? (
            <div className="border border-hairline bg-canvas p-2 shadow-none">
              <img
                src={imageSrc}
                alt={file.name}
                onLoad={(e) => {
                  const el = e.currentTarget;
                  setImgDimensions({ w: el.naturalWidth, h: el.naturalHeight });
                }}
                style={{
                  transform: `scale(${zoom / 100})`,
                  transformOrigin: 'center center',
                }}
                className="max-w-none block transition-transform duration-100"
              />
            </div>
          ) : (
            <div className="text-[12px] text-ink-muted font-code">
              No image payload available. Switch to Hex View to inspect raw bytes.
            </div>
          )}
        </div>
      ) : (
        <div className="flex-1 flex flex-col md:flex-row min-h-0 overflow-hidden">
          {/* Canonical 16-byte monochrome hex grid */}
          <div className="flex-1 overflow-auto p-3 font-code text-[12px] leading-6">
            <div className="flex items-center pb-1.5 mb-1.5 border-b border-hairline text-[10px] text-ink-muted select-none">
              <span className="w-24 shrink-0">OFFSET</span>
              <span className="flex-1 tracking-wide">
                00 01 02 03 04 05 06 07 &nbsp;08 09 0A 0B 0C 0D 0E 0F
              </span>
              <span className="w-40 shrink-0 pl-3 border-l border-hairline">ASCII</span>
            </div>
            {hexData.rows.map((row, rowIdx) => (
              <div
                key={row.offset}
                className="flex items-center hover:bg-subtle/60 transition-colors"
              >
                <span className="w-24 shrink-0 text-ink-muted select-none tabular-nums">
                  {row.offset}
                </span>
                <div className="flex-1 flex items-center flex-wrap gap-x-1">
                  {row.bytes.map((b, idx) => {
                    const absOffset = rowIdx * 16 + idx;
                    const isSelected = selectedByteOffset === absOffset;
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setSelectedByteOffset(absOffset)}
                        className={`px-0.5 tabular-nums cursor-pointer transition-colors ${
                          idx === 8 ? 'ml-2' : ''
                        } ${
                          isSelected
                            ? 'bg-ink-primary text-canvas font-semibold'
                            : b === 0
                              ? 'text-ink-faint hover:text-ink-primary'
                              : 'text-ink-primary hover:bg-selection'
                        }`}
                      >
                        {b.toString(16).toUpperCase().padStart(2, '0')}
                      </button>
                    );
                  })}
                </div>
                <span className="w-40 shrink-0 pl-3 border-l border-hairline text-ink-secondary whitespace-pre">
                  {row.ascii}
                </span>
              </div>
            ))}
            {hexData.totalBytes > 512 * 16 && (
              <div className="mt-3 pt-2 border-t border-hairline text-[11px] text-ink-muted">
                Showing first 512 rows (8,192 bytes) of {hexData.totalBytes.toLocaleString()} bytes.
              </div>
            )}
          </div>

          {/* Data Inspector sidebar */}
          <aside className="w-full md:w-56 border-t md:border-t-0 md:border-l border-hairline bg-surface p-3 shrink-0 overflow-y-auto">
            <div className="text-[10px] font-semibold uppercase tracking-widest text-ink-muted pb-2 border-b border-hairline">
              Byte Inspector
            </div>
            {selectedByte ? (
              <dl className="mt-2.5 space-y-2 text-[11px] font-code">
                <div className="flex justify-between">
                  <dt className="text-ink-muted">Offset</dt>
                  <dd className="text-ink-primary tabular-nums">
                    0x{selectedByte.offset.toString(16).toUpperCase()} ({selectedByte.offset})
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-ink-muted">Hex</dt>
                  <dd className="text-ink-primary font-semibold">0x{selectedByte.hex}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-ink-muted">Uint8</dt>
                  <dd className="text-ink-primary tabular-nums">{selectedByte.value}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-ink-muted">Uint16 LE</dt>
                  <dd className="text-ink-primary tabular-nums">{selectedByte.uint16Le}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-ink-muted">Binary</dt>
                  <dd className="text-ink-primary tabular-nums">{selectedByte.bin}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-ink-muted">ASCII</dt>
                  <dd className="text-ink-primary">{selectedByte.ascii}</dd>
                </div>
              </dl>
            ) : (
              <p className="mt-2.5 text-[11px] text-ink-muted leading-relaxed">
                Click any byte in the hex grid to inspect its offset, decimal, binary, Uint16 LE, and ASCII representation.
              </p>
            )}
          </aside>
        </div>
      )}
    </div>
  );
};
