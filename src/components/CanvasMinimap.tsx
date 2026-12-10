import React, { useEffect, useRef } from 'react';
import type { Diagnostic } from '../types/editor';

interface CanvasMinimapProps {
  lines: string[];
  scrollTop: number;
  viewportHeight: number;
  totalContentHeight: number;
  lineHeight: number;
  diagnostics: Diagnostic[];
  themeKey: string;
  onJumpToRatio: (ratio: number) => void;
}

export const CanvasMinimap: React.FC<CanvasMinimapProps> = ({
  lines,
  scrollTop,
  viewportHeight,
  totalContentHeight,
  diagnostics,
  themeKey,
  onJumpToRatio,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const draggingRef = useRef(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = 84;
    const height = Math.max(160, Math.floor(viewportHeight));

    if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
      canvas.width = width * dpr;
      canvas.height = height * dpr;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const styles = getComputedStyle(document.documentElement);
    const bg = styles.getPropertyValue('--bg-canvas').trim() || '#000000';
    const inkPrimary = styles.getPropertyValue('--ink-primary').trim() || '#ffffff';
    const inkMuted = styles.getPropertyValue('--ink-muted').trim() || '#666666';
    const hairline = styles.getPropertyValue('--border-strong').trim() || '#404040';
    const errColor = styles.getPropertyValue('--ink-primary').trim() || '#ffffff';
    const warnColor = styles.getPropertyValue('--ink-secondary').trim() || '#a8a8a8';

    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    const totalLines = Math.max(1, lines.length);
    const maxSampleRows = Math.min(totalLines, Math.floor(height / 2));
    const step = totalLines / Math.max(1, maxSampleRows);

    // Draw monochrome token density bars sampled cleanly across the entire file (O(height))
    for (let row = 0; row < maxSampleRows; row++) {
      const lineIdx = Math.min(totalLines - 1, Math.floor(row * step));
      const text = lines[lineIdx] ?? '';
      if (!text.trim()) continue;

      const indent = text.search(/\S/);
      const trimmedLen = text.trimEnd().length - Math.max(0, indent);
      const x = 6 + Math.min(28, Math.floor(Math.max(0, indent) * 0.8));
      const barW = Math.min(width - x - 6, Math.max(3, Math.floor(trimmedLen * 0.65)));
      const y = row * 2 + 2;

      const isComment = text.trimStart().startsWith('//') || text.trimStart().startsWith('#');
      ctx.fillStyle = isComment ? inkMuted : inkPrimary;
      ctx.globalAlpha = isComment ? 0.25 : 0.34;
      ctx.fillRect(x, y, barW, 1.2);
    }

    // Proposal A monochrome diagnostic ticks (solid bar for errors, hollow bar for warnings)
    ctx.globalAlpha = 0.9;
    for (const d of diagnostics) {
      const y = Math.floor((d.line / totalLines) * (height - 4));
      if (d.severity === 'error') {
        ctx.fillStyle = errColor;
        ctx.fillRect(width - 6, y, 4, 2.5);
      } else {
        ctx.strokeStyle = warnColor;
        ctx.lineWidth = 1;
        ctx.strokeRect(width - 6 + 0.5, y + 0.5, 3, 2);
      }
    }

    // Viewport lens box
    ctx.globalAlpha = 1;
    const safeTotal = Math.max(viewportHeight, totalContentHeight);
    const lensTop = (scrollTop / safeTotal) * height;
    const lensHeight = Math.max(20, (viewportHeight / safeTotal) * height);

    ctx.fillStyle = inkPrimary;
    ctx.globalAlpha = 0.06;
    ctx.fillRect(1, lensTop, width - 2, Math.min(lensHeight, height - lensTop));

    ctx.globalAlpha = 1;
    ctx.strokeStyle = hairline;
    ctx.lineWidth = 1;
    ctx.strokeRect(0.5, Math.floor(lensTop) + 0.5, width - 1, Math.max(18, Math.floor(lensHeight) - 1));
  }, [lines, scrollTop, viewportHeight, totalContentHeight, diagnostics, themeKey]);

  const handlePointer = (clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height)));
    onJumpToRatio(ratio);
  };

  return (
    <div
      className="w-[84px] shrink-0 border-l border-hairline bg-canvas select-none cursor-pointer relative overflow-hidden"
      aria-label="Document minimap"
      onMouseDown={(e) => {
        draggingRef.current = true;
        handlePointer(e.clientY);
      }}
      onMouseMove={(e) => {
        if (draggingRef.current) handlePointer(e.clientY);
      }}
      onMouseUp={() => {
        draggingRef.current = false;
      }}
      onMouseLeave={() => {
        draggingRef.current = false;
      }}
    >
      <canvas ref={canvasRef} className="block w-[84px] h-full" />
    </div>
  );
};
