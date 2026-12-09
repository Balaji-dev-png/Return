import React from 'react';
import { GitBranch, X } from 'lucide-react';
import type { UndoTreeNode, UndoTreeState } from '../types/editor';

interface UndoTreeModalProps {
  open: boolean;
  fileName: string;
  tree: UndoTreeState;
  onJumpToNode: (nodeId: number) => void;
  onClose: () => void;
}

export const UndoTreeModal: React.FC<UndoTreeModalProps> = ({
  open,
  fileName,
  tree,
  onJumpToNode,
  onClose,
}) => {
  if (!open) return null;

  const renderBranch = (node: UndoTreeNode, depth: number): React.ReactNode => {
    const isCurrent = node.id === tree.currentId;
    const time = new Date(node.timestamp).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });

    return (
      <div key={node.id}>
        <button
          type="button"
          onClick={() => onJumpToNode(node.id)}
          style={{ paddingLeft: `${16 + depth * 18}px` }}
          className={`w-full flex items-center justify-between pr-4 py-2 text-left text-[12px] border-b border-hairline transition-colors duration-100 ${
            isCurrent
              ? 'bg-subtle text-ink-primary font-medium'
              : 'text-ink-secondary hover:bg-subtle/60 hover:text-ink-primary'
          }`}
        >
          <span className="flex items-center gap-2 min-w-0">
            <span className="font-code text-[11px] text-ink-muted tabular-nums">#{node.id}</span>
            <span className="truncate">{node.label}</span>
            {node.children.length > 1 && (
              <span className="text-[11px] text-ink-muted font-code">
                ({node.children.length} branches)
              </span>
            )}
            {isCurrent && (
              <span className="text-[11px] text-ink-primary font-medium">· Active</span>
            )}
          </span>
          <span className="font-code text-[11px] text-ink-muted tabular-nums shrink-0 ml-3">
            {time}
          </span>
        </button>
        {node.children.map((childId) => {
          const child = tree.nodes[childId];
          return child ? renderBranch(child, depth + (node.children.length > 1 ? 1 : 0)) : null;
        })}
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Branching undo tree"
    >
      <div
        className="w-full max-w-[540px] max-h-[75vh] flex flex-col border border-hairline-strong bg-surface animate-monolith-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-hairline">
          <div className="flex items-center gap-2">
            <GitBranch className="w-3.5 h-3.5 text-ink-primary" strokeWidth={1.5} />
            <h2 className="text-[13px] font-semibold text-ink-primary">
              Undo Tree · {fileName}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Undo Tree"
            className="p-1 text-ink-muted hover:text-ink-primary"
          >
            <X className="w-3.5 h-3.5" strokeWidth={1.5} />
          </button>
        </div>

        <p className="px-4 py-2 text-[11px] text-ink-muted border-b border-hairline">
          Non-destructive edit DAG stored locally. Select any revision or branch to restore it immediately.
        </p>

        <div className="overflow-y-auto flex-1">
          {tree.nodes[0] && renderBranch(tree.nodes[0], 0)}
        </div>
      </div>
    </div>
  );
};
