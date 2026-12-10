import React from 'react';
import {
  Blocks,
  Columns2,
  Command,
  FolderOpen,
  GitBranch,
  History,
  Monitor,
  Moon,
  Search,
  Settings,
  Sun,
  Terminal,
  X,
} from 'lucide-react';
import type { DrawerView, ThemeMode, WorkspaceFile } from '../types/editor';
import { en } from '../i18n/en';

interface TitleBarProps {
  openTabs: WorkspaceFile[];
  activeTabId: string;
  splitEnabled: boolean;
  activeDrawer: DrawerView;
  bottomOpen: boolean;
  themeMode: ThemeMode;
  zenMode: boolean;
  onSelectTab: (id: string) => void;
  onCloseTab: (id: string) => void;
  onToggleDrawer: (drawer: Exclude<DrawerView, null>) => void;
  onToggleTerminal: () => void;
  onOpenPalette: () => void;
  onToggleSplit: () => void;
  onCycleTheme: () => void;
}

export const TitleBar: React.FC<TitleBarProps> = ({
  openTabs,
  activeTabId,
  splitEnabled,
  activeDrawer,
  bottomOpen,
  themeMode,
  zenMode,
  onSelectTab,
  onCloseTab,
  onToggleDrawer,
  onToggleTerminal,
  onOpenPalette,
  onToggleSplit,
  onCycleTheme,
}) => {
  if (zenMode) return null;

  const ThemeIcon = themeMode === 'dark' ? Moon : themeMode === 'light' ? Sun : Monitor;

  return (
    <header
      data-tauri-drag-region
      className="h-[38px] shrink-0 flex items-center justify-between border-b border-hairline bg-canvas select-none px-3 gap-4"
    >
      {/* Zone 1: Wordmark + Open Tabs */}
      <div className="flex items-center min-w-0 flex-1 h-full">
        <span className="text-[14px] font-semibold tracking-tight text-ink-primary whitespace-nowrap shrink-0 pr-3 mr-2 border-r border-hairline">
          {en.appName}
        </span>

        <div
          role="tablist"
          aria-label="Open files"
          className="flex items-center h-full overflow-x-auto min-w-0 gap-0.5"
        >
          {openTabs.map((tab) => {
            const isActive = tab.id === activeTabId;
            const isDirty = tab.content !== tab.savedContent;
            return (
              <div
                key={tab.id}
                role="tab"
                aria-selected={isActive}
                onClick={() => onSelectTab(tab.id)}
                onAuxClick={(e) => {
                  if (e.button === 1 && openTabs.length > 1) {
                    e.preventDefault();
                    onCloseTab(tab.id);
                  }
                }}
                className={`group h-full flex items-center gap-2 px-3 text-[12px] cursor-pointer transition-colors duration-100 whitespace-nowrap shrink-0 border-b ${
                  isActive
                    ? 'border-ink-primary text-ink-primary font-medium'
                    : 'border-transparent text-ink-muted hover:text-ink-primary font-normal'
                }`}
              >
                <span className="truncate max-w-[160px]">{tab.name}</span>
                {isDirty && (
                  <span className="text-ink-secondary font-code text-[11px]" title="Unsaved local edits">
                    *
                  </span>
                )}
                {openTabs.length > 1 && (
                  <button
                    type="button"
                    aria-label={`Close ${tab.name}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onCloseTab(tab.id);
                    }}
                    className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 p-0.5 text-ink-muted hover:text-ink-primary transition-opacity duration-100"
                  >
                    <X className="w-3 h-3" strokeWidth={1.5} />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Zone 2: Minimal Monolith Overlay Triggers */}
      <nav aria-label="Workspace tools" className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={() => onToggleDrawer('explorer')}
          title="Files (Ctrl+B / Ctrl+Shift+E)"
          className={`flex items-center gap-1.5 px-2 py-1 text-[12px] whitespace-nowrap shrink-0 transition-colors duration-100 ${
            activeDrawer === 'explorer'
              ? 'text-ink-primary bg-subtle font-medium'
              : 'text-ink-secondary hover:text-ink-primary'
          }`}
        >
          <FolderOpen className="w-3.5 h-3.5" strokeWidth={1.5} />
          <span className="hidden sm:inline">{en.actions.files}</span>
        </button>

        <button
          type="button"
          onClick={() => onToggleDrawer('search')}
          title="Search & Replace in Files (Ctrl+Shift+F / Ctrl+Shift+H)"
          className={`flex items-center gap-1.5 px-2 py-1 text-[12px] whitespace-nowrap shrink-0 transition-colors duration-100 ${
            activeDrawer === 'search'
              ? 'text-ink-primary bg-subtle font-medium'
              : 'text-ink-secondary hover:text-ink-primary'
          }`}
        >
          <Search className="w-3.5 h-3.5" strokeWidth={1.5} />
          <span className="hidden md:inline">{en.actions.search}</span>
        </button>

        <button
          type="button"
          onClick={() => onToggleDrawer('git')}
          title="Source Control (Ctrl+Shift+G)"
          className={`flex items-center gap-1.5 px-2 py-1 text-[12px] whitespace-nowrap shrink-0 transition-colors duration-100 ${
            activeDrawer === 'git'
              ? 'text-ink-primary bg-subtle font-medium'
              : 'text-ink-secondary hover:text-ink-primary'
          }`}
        >
          <GitBranch className="w-3.5 h-3.5" strokeWidth={1.5} />
          <span className="hidden lg:inline">{en.actions.git}</span>
        </button>

        <button
          type="button"
          onClick={onToggleTerminal}
          title="Integrated Terminal, Tasks & DAP (Ctrl+`)"
          className={`flex items-center gap-1.5 px-2 py-1 text-[12px] whitespace-nowrap shrink-0 transition-colors duration-100 ${
            bottomOpen
              ? 'text-ink-primary bg-subtle font-medium'
              : 'text-ink-secondary hover:text-ink-primary'
          }`}
        >
          <Terminal className="w-3.5 h-3.5" strokeWidth={1.5} />
          <span className="hidden xl:inline">{en.actions.terminal}</span>
        </button>

        <button
          type="button"
          onClick={() => onToggleDrawer('plugins')}
          title="WASM Plugins (Extism Sandbox)"
          className={`flex items-center gap-1.5 px-2 py-1 text-[12px] whitespace-nowrap shrink-0 transition-colors duration-100 ${
            activeDrawer === 'plugins'
              ? 'text-ink-primary bg-subtle font-medium'
              : 'text-ink-secondary hover:text-ink-primary'
          }`}
        >
          <Blocks className="w-3.5 h-3.5" strokeWidth={1.5} />
          <span className="hidden 2xl:inline">{en.actions.plugins}</span>
        </button>

        <button
          type="button"
          onClick={() => onToggleDrawer('history')}
          title="Local History (Ctrl+Alt+H)"
          className={`flex items-center gap-1.5 px-2 py-1 text-[12px] whitespace-nowrap shrink-0 transition-colors duration-100 ${
            activeDrawer === 'history'
              ? 'text-ink-primary bg-subtle font-medium'
              : 'text-ink-secondary hover:text-ink-primary'
          }`}
        >
          <History className="w-3.5 h-3.5" strokeWidth={1.5} />
          <span className="hidden 2xl:inline">{en.actions.history}</span>
        </button>

        <button
          type="button"
          onClick={onToggleSplit}
          title={splitEnabled ? 'Close Split Pane (Ctrl+\\)' : 'Split Editor (Ctrl+\\)'}
          className={`flex items-center gap-1.5 px-2 py-1 text-[12px] whitespace-nowrap shrink-0 transition-colors duration-100 ${
            splitEnabled
              ? 'text-ink-primary bg-subtle font-medium'
              : 'text-ink-secondary hover:text-ink-primary'
          }`}
        >
          <Columns2 className="w-3.5 h-3.5" strokeWidth={1.5} />
        </button>

        <button
          type="button"
          onClick={onOpenPalette}
          title="Command Palette (Ctrl+Shift+P / F1)"
          className="flex items-center gap-1.5 px-2 py-1 text-[12px] text-ink-secondary hover:text-ink-primary whitespace-nowrap shrink-0 transition-colors duration-100"
        >
          <Command className="w-3.5 h-3.5" strokeWidth={1.5} />
        </button>

        <span className="w-px h-3.5 bg-hairline mx-1" aria-hidden="true" />

        <button
          type="button"
          onClick={onCycleTheme}
          title={`Theme: ${themeMode} (click to cycle Dark / Light / System)`}
          className="flex items-center gap-1.5 px-2 py-1 text-[12px] text-ink-secondary hover:text-ink-primary whitespace-nowrap shrink-0 transition-colors duration-100"
        >
          <ThemeIcon className="w-3.5 h-3.5" strokeWidth={1.5} />
          <span className="hidden md:inline capitalize">{themeMode}</span>
        </button>

        <button
          type="button"
          onClick={() => onToggleDrawer('settings')}
          title="Local Settings JSONC (Ctrl+,)"
          className={`p-1.5 whitespace-nowrap shrink-0 transition-colors duration-100 ${
            activeDrawer === 'settings'
              ? 'text-ink-primary bg-subtle'
              : 'text-ink-secondary hover:text-ink-primary'
          }`}
          aria-label="Settings"
        >
          <Settings className="w-3.5 h-3.5" strokeWidth={1.5} />
        </button>
      </nav>
    </header>
  );
};
