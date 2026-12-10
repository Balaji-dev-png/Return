import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Columns2,
  Grid2x2,
  Pin,
  Play,
  Rows2,
  X,
} from 'lucide-react';
import type { EditorGridLayout, EditorGroup, WorkspaceFile } from '../types/editor';

interface EditorGroupTabBarProps {
  group: EditorGroup;
  isActiveGroup: boolean;
  canCloseGroup: boolean;
  gridLayout: EditorGridLayout;
  filesById: Map<string, WorkspaceFile>;
  onFocusGroup: () => void;
  onSelectTab: (tabId: string) => void;
  onPromoteTab: (tabId: string) => void;
  onTogglePinTab: (tabId: string) => void;
  onCloseTab: (tabId: string, forcePinned?: boolean) => void;
  onCloseOtherTabs: (keepTabId: string) => void;
  onDropTabFromGroup: (sourceGroupId: string, tabId: string, targetIndex?: number) => void;
  onSetGridLayout: (layout: EditorGridLayout) => void;
  onCloseGroup: () => void;
  onRunActiveFile?: (fileId: string) => void;
}

export function getTabDisplayName(
  tabId: string,
  filesById: Map<string, WorkspaceFile>
): { label: string; dirty: boolean } {
  if (tabId === '__special__:welcome') return { label: 'Welcome', dirty: false };
  if (tabId === '__special__:walkthrough') return { label: 'Walkthrough', dirty: false };
  if (tabId === '__special__:release-notes') return { label: 'Release Notes', dirty: false };
  if (tabId === '__special__:search-editor') return { label: 'Search Editor', dirty: false };
  const file = filesById.get(tabId);
  if (!file) return { label: 'Untitled', dirty: false };
  return {
    label: file.name,
    dirty: file.content !== file.savedContent,
  };
}

export const EditorGroupTabBar: React.FC<EditorGroupTabBarProps> = ({
  group,
  isActiveGroup,
  canCloseGroup,
  gridLayout,
  filesById,
  onFocusGroup,
  onSelectTab,
  onPromoteTab,
  onTogglePinTab,
  onCloseTab,
  onCloseOtherTabs,
  onDropTabFromGroup,
  onSetGridLayout,
  onCloseGroup,
  onRunActiveFile,
}) => {
  const [overflowOpen, setOverflowOpen] = useState(false);
  const [dragOverBar, setDragOverBar] = useState(false);
  const overflowRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!overflowOpen) return;
    const onDown = (e: MouseEvent) => {
      if (overflowRef.current && !overflowRef.current.contains(e.target as Node)) {
        setOverflowOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [overflowOpen]);

  return (
    <div
      onClick={onFocusGroup}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('application/x-return-tab')) {
          e.preventDefault();
          setDragOverBar(true);
        }
      }}
      onDragLeave={() => setDragOverBar(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOverBar(false);
        const raw = e.dataTransfer.getData('application/x-return-tab');
        if (!raw) return;
        try {
          const parsed = JSON.parse(raw) as { groupId: string; tabId: string };
          onDropTabFromGroup(parsed.groupId, parsed.tabId);
        } catch {
          // ignore invalid drag payload
        }
      }}
      className={`h-[34px] shrink-0 flex items-center justify-between border-b border-hairline bg-surface select-none ${
        dragOverBar ? 'bg-subtle ring-1 ring-inset ring-ink-primary' : ''
      }`}
    >
      {/* Scrollable Tabs */}
      <div
        role="tablist"
        aria-label={`Editor group ${group.id} tabs`}
        className="flex items-center h-full overflow-x-auto min-w-0 flex-1"
      >
        {group.tabs.map((tab, idx) => {
          const { label, dirty } = getTabDisplayName(tab.id, filesById);
          const isActive = group.activeTabId === tab.id;
          return (
            <div
              key={tab.id}
              role="tab"
              aria-selected={isActive}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData(
                  'application/x-return-tab',
                  JSON.stringify({ groupId: group.id, tabId: tab.id })
                );
                e.dataTransfer.effectAllowed = 'move';
              }}
              onDragOver={(e) => {
                if (e.dataTransfer.types.includes('application/x-return-tab')) {
                  e.preventDefault();
                }
              }}
              onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setDragOverBar(false);
                const raw = e.dataTransfer.getData('application/x-return-tab');
                if (!raw) return;
                try {
                  const parsed = JSON.parse(raw) as { groupId: string; tabId: string };
                  onDropTabFromGroup(parsed.groupId, parsed.tabId, idx);
                } catch {
                  // ignore
                }
              }}
              onClick={(e) => {
                e.stopPropagation();
                onFocusGroup();
                onSelectTab(tab.id);
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                onPromoteTab(tab.id);
              }}
              onAuxClick={(e) => {
                if (e.button === 1) {
                  e.preventDefault();
                  onCloseTab(tab.id);
                }
              }}
              title={
                tab.preview
                  ? `${label} (Preview tab — double-click to keep open, drag to move between groups)`
                  : tab.pinned
                    ? `${label} (Pinned tab)`
                    : `${label} (Drag to reorder or move to another group)`
              }
              className={`group h-full flex items-center gap-1.5 px-2.5 text-[11.5px] cursor-pointer whitespace-nowrap shrink-0 border-r border-hairline transition-colors duration-75 ${
                isActive
                  ? isActiveGroup
                    ? 'bg-canvas text-ink-primary font-medium border-t-2 border-t-ink-primary'
                    : 'bg-canvas text-ink-secondary font-medium border-t-2 border-t-hairline-strong'
                  : 'bg-surface text-ink-muted hover:text-ink-primary hover:bg-subtle/60 border-t-2 border-t-transparent'
              }`}
            >
              {tab.pinned && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onTogglePinTab(tab.id);
                  }}
                  title="Unpin tab"
                  aria-label={`Unpin ${label}`}
                  className="text-ink-primary hover:text-ink-secondary"
                >
                  <Pin className="w-3 h-3" strokeWidth={1.6} />
                </button>
              )}

              <span className={`truncate max-w-[140px] ${tab.preview ? 'italic' : ''}`}>
                {label}
              </span>

              {dirty && (
                <span className="font-code text-[11px] text-ink-primary" title="Unsaved local edits">
                  *
                </span>
              )}

              {!tab.pinned && (
                <div className="flex items-center gap-0.5 ml-0.5">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onTogglePinTab(tab.id);
                    }}
                    title="Pin tab"
                    aria-label={`Pin ${label}`}
                    className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 p-0.5 text-ink-muted hover:text-ink-primary transition-opacity"
                  >
                    <Pin className="w-2.5 h-2.5" strokeWidth={1.5} />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onCloseTab(tab.id);
                    }}
                    title="Close tab"
                    aria-label={`Close ${label}`}
                    className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 p-0.5 text-ink-muted hover:text-ink-primary transition-opacity"
                  >
                    <X className="w-3 h-3" strokeWidth={1.5} />
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Right Group Controls: Run Code, Overflow, Split Right, Split Down, 2x2 Grid, Close Group */}
      <div className="flex items-center gap-0.5 px-1.5 border-l border-hairline shrink-0 relative">
        {onRunActiveFile &&
          group.activeTabId &&
          filesById.has(group.activeTabId) &&
          !filesById.get(group.activeTabId)?.isBinary && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onFocusGroup();
                onRunActiveFile(group.activeTabId!);
              }}
              title={`Run ${filesById.get(group.activeTabId)?.name ?? 'Active File'} (Ctrl+Alt+N)`}
              aria-label={`Run ${filesById.get(group.activeTabId)?.name ?? 'Active File'}`}
              className="mr-1 px-2 py-0.5 border border-ink-primary bg-ink-primary text-canvas hover:opacity-85 transition-opacity duration-100 inline-flex items-center gap-1 text-[11px] font-medium cursor-pointer"
            >
              <Play className="w-3 h-3 fill-current" strokeWidth={1.6} />
              <span>Run</span>
            </button>
          )}

        <div ref={overflowRef} className="relative">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setOverflowOpen((v) => !v);
            }}
            title="Show Opened Editors & Tab Actions"
            aria-label="Tab overflow menu"
            className="p-1 text-ink-muted hover:text-ink-primary"
          >
            <ChevronDown className="w-3.5 h-3.5" strokeWidth={1.5} />
          </button>

          {overflowOpen && (
            <div className="absolute right-0 top-[28px] w-[220px] border border-hairline-strong bg-canvas py-1 z-40 animate-monolith-modal">
              <div className="px-2.5 py-1 text-[10px] text-ink-muted border-b border-hairline">
                Tabs in Group ({group.tabs.length})
              </div>
              <div className="max-h-[200px] overflow-y-auto">
                {group.tabs.map((t) => {
                  const info = getTabDisplayName(t.id, filesById);
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        onSelectTab(t.id);
                        setOverflowOpen(false);
                      }}
                      className="w-full flex items-center justify-between px-2.5 py-1.5 text-left text-[11px] text-ink-primary hover:bg-subtle"
                    >
                      <span className={`truncate font-code ${t.preview ? 'italic' : ''}`}>
                        {t.pinned ? '▪ ' : ''}
                        {info.label}
                        {info.dirty ? ' *' : ''}
                      </span>
                    </button>
                  );
                })}
              </div>
              {group.activeTabId && (
                <div className="border-t border-hairline mt-1 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      onTogglePinTab(group.activeTabId!);
                      setOverflowOpen(false);
                    }}
                    className="w-full text-left px-2.5 py-1 text-[11px] text-ink-secondary hover:text-ink-primary hover:bg-subtle"
                  >
                    Pin / Unpin Active Tab
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onCloseOtherTabs(group.activeTabId!);
                      setOverflowOpen(false);
                    }}
                    className="w-full text-left px-2.5 py-1 text-[11px] text-ink-secondary hover:text-ink-primary hover:bg-subtle"
                  >
                    Close Other Unpinned Tabs
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onSetGridLayout(gridLayout === 'split-right' ? 'single' : 'split-right');
          }}
          title="Split Editor Right (Ctrl+\\)"
          aria-label="Split Editor Right"
          className={`p-1 transition-colors ${
            gridLayout === 'split-right'
              ? 'text-ink-primary bg-subtle'
              : 'text-ink-muted hover:text-ink-primary'
          }`}
        >
          <Columns2 className="w-3.5 h-3.5" strokeWidth={1.5} />
        </button>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onSetGridLayout(gridLayout === 'split-down' ? 'single' : 'split-down');
          }}
          title="Split Editor Down"
          aria-label="Split Editor Down"
          className={`p-1 transition-colors ${
            gridLayout === 'split-down'
              ? 'text-ink-primary bg-subtle'
              : 'text-ink-muted hover:text-ink-primary'
          }`}
        >
          <Rows2 className="w-3.5 h-3.5" strokeWidth={1.5} />
        </button>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onSetGridLayout(gridLayout === 'grid' ? 'single' : 'grid');
          }}
          title="2×2 Editor Grid Layout"
          aria-label="2x2 Editor Grid"
          className={`p-1 transition-colors ${
            gridLayout === 'grid'
              ? 'text-ink-primary bg-subtle'
              : 'text-ink-muted hover:text-ink-primary'
          }`}
        >
          <Grid2x2 className="w-3.5 h-3.5" strokeWidth={1.5} />
        </button>

        {canCloseGroup && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onCloseGroup();
            }}
            title="Close Editor Group"
            aria-label="Close Editor Group"
            className="p-1 text-ink-muted hover:text-ink-primary"
          >
            <X className="w-3.5 h-3.5" strokeWidth={1.5} />
          </button>
        )}
      </div>
    </div>
  );
};
