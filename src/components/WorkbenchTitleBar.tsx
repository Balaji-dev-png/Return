import React, { useEffect, useRef, useState } from 'react';
import {
  Layers,
  Monitor,
  Moon,
  PanelBottom,
  PanelLeft,
  PanelRight,
  Search,
  ShieldAlert,
  Sun,
} from 'lucide-react';
import type { EditorGridLayout, PanelPosition, ThemeMode } from '../types/editor';

export interface MenuActionItem {
  label: string;
  shortcut?: string;
  dividerBefore?: boolean;
  checked?: boolean;
  onSelect: () => void;
}

export interface MenuSection {
  id: string;
  label: string;
  items: MenuActionItem[];
}

interface WorkbenchTitleBarProps {
  workspaceName: string;
  workspaceTrusted: boolean;
  showMenuBar: boolean;
  monolithMode: boolean;
  zenMode: boolean;
  primarySidebarOpen: boolean;
  secondarySidebarOpen: boolean;
  bottomPanelOpen: boolean;
  panelPosition: PanelPosition;
  gridLayout: EditorGridLayout;
  themeMode: ThemeMode;
  menus: MenuSection[];
  onOpenQuickOpen: () => void;
  onTogglePrimarySidebar: () => void;
  onToggleSecondarySidebar: () => void;
  onToggleBottomPanel: () => void;
  onToggleMonolithMode: () => void;
  onCycleTheme: () => void;
  onOpenTrustDialog: () => void;
}

export const WorkbenchTitleBar: React.FC<WorkbenchTitleBarProps> = ({
  workspaceName,
  workspaceTrusted,
  showMenuBar,
  monolithMode,
  zenMode,
  primarySidebarOpen,
  secondarySidebarOpen,
  bottomPanelOpen,
  themeMode,
  menus,
  onOpenQuickOpen,
  onTogglePrimarySidebar,
  onToggleSecondarySidebar,
  onToggleBottomPanel,
  onToggleMonolithMode,
  onCycleTheme,
  onOpenTrustDialog,
}) => {
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const menuBarRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!openMenuId) return;
    const onDocDown = (e: MouseEvent) => {
      if (menuBarRef.current && !menuBarRef.current.contains(e.target as Node)) {
        setOpenMenuId(null);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenuId(null);
    };
    window.addEventListener('mousedown', onDocDown);
    window.addEventListener('keydown', onEsc);
    return () => {
      window.removeEventListener('mousedown', onDocDown);
      window.removeEventListener('keydown', onEsc);
    };
  }, [openMenuId]);

  if (zenMode) return null;

  const ThemeIcon = themeMode === 'dark' ? Moon : themeMode === 'light' ? Sun : Monitor;

  return (
    <header
      data-tauri-drag-region
      className="h-[36px] shrink-0 flex items-center justify-between border-b border-hairline bg-canvas select-none px-3 gap-4 z-30"
    >
      {/* Left: Brand Wordmark + Interactive Menu Bar */}
      <div ref={menuBarRef} className="flex items-center min-w-0 gap-1">
        <span className="text-[13px] font-semibold tracking-tight text-ink-primary whitespace-nowrap shrink-0 pr-3 mr-1 border-r border-hairline">
          return
        </span>

        {showMenuBar && (
          <nav aria-label="Application menu bar" className="hidden md:flex items-center gap-0.5">
            {menus.map((menu) => {
              const isOpen = openMenuId === menu.id;
              return (
                <div key={menu.id} className="relative">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenMenuId((cur) => (cur === menu.id ? null : menu.id))}
                    onMouseEnter={() => {
                      if (openMenuId && openMenuId !== menu.id) setOpenMenuId(menu.id);
                    }}
                    className={`px-2 py-1 text-[11.5px] whitespace-nowrap shrink-0 transition-colors duration-100 ${
                      isOpen
                        ? 'bg-ink-primary text-canvas font-medium'
                        : 'text-ink-secondary hover:text-ink-primary hover:bg-subtle'
                    }`}
                  >
                    {menu.label}
                  </button>

                  {isOpen && (
                    <div
                      role="menu"
                      className="absolute left-0 top-[30px] w-[264px] border border-hairline-strong bg-canvas py-1 z-50 animate-monolith-modal"
                    >
                      {menu.items.map((item, idx) => (
                        <React.Fragment key={`${menu.id}-${idx}`}>
                          {item.dividerBefore && (
                            <div className="my-1 border-t border-hairline" role="separator" />
                          )}
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setOpenMenuId(null);
                              item.onSelect();
                            }}
                            className="w-full flex items-center justify-between gap-3 px-3 py-1.5 text-left text-[11.5px] text-ink-primary hover:bg-subtle transition-colors duration-100"
                          >
                            <span className="flex items-center gap-2 truncate">
                              <span className="w-3 text-center font-code text-[10px] text-ink-primary shrink-0">
                                {item.checked ? '✓' : ''}
                              </span>
                              <span className="truncate">{item.label}</span>
                            </span>
                            {item.shortcut && (
                              <span className="font-code text-[10px] text-ink-muted whitespace-nowrap shrink-0">
                                {item.shortcut}
                              </span>
                            )}
                          </button>
                        </React.Fragment>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </nav>
        )}
      </div>

      {/* Center: Command Center / Quick Open Bar */}
      <div className="flex items-center justify-center flex-1 max-w-[440px] min-w-[140px]">
        <button
          type="button"
          onClick={onOpenQuickOpen}
          title="Quick Open Files, Symbols & Commands (Ctrl+P)"
          className="w-full h-[24px] flex items-center justify-center gap-2 px-3 border border-hairline bg-surface hover:border-hairline-strong text-[11.5px] text-ink-secondary hover:text-ink-primary transition-colors duration-100 truncate"
        >
          <Search className="w-3 h-3 shrink-0 text-ink-muted" strokeWidth={1.5} />
          <span className="truncate">{workspaceName}</span>
          <span className="hidden lg:inline font-code text-[10px] text-ink-muted shrink-0">
            Ctrl+P
          </span>
        </button>
      </div>

      {/* Right: Workbench Layout Controls + Monolith Toggle + Theme */}
      <div className="flex items-center gap-1 shrink-0">
        {!workspaceTrusted && (
          <button
            type="button"
            onClick={onOpenTrustDialog}
            title="Restricted Mode active — click to manage Workspace Trust"
            className="flex items-center gap-1 px-2 py-1 border border-ink-primary bg-ink-primary text-canvas text-[11px] font-medium whitespace-nowrap shrink-0 mr-1"
          >
            <ShieldAlert className="w-3 h-3" strokeWidth={1.6} />
            <span className="hidden sm:inline">Restricted</span>
          </button>
        )}

        <button
          type="button"
          onClick={onTogglePrimarySidebar}
          title="Toggle Primary Side Bar (Ctrl+B)"
          aria-pressed={primarySidebarOpen && !monolithMode}
          className={`p-1.5 transition-colors duration-100 ${
            primarySidebarOpen && !monolithMode
              ? 'text-ink-primary bg-subtle'
              : 'text-ink-muted hover:text-ink-primary'
          }`}
        >
          <PanelLeft className="w-3.5 h-3.5" strokeWidth={1.5} />
        </button>

        <button
          type="button"
          onClick={onToggleBottomPanel}
          title="Toggle Panel (Ctrl+`)"
          aria-pressed={bottomPanelOpen}
          className={`p-1.5 transition-colors duration-100 ${
            bottomPanelOpen
              ? 'text-ink-primary bg-subtle'
              : 'text-ink-muted hover:text-ink-primary'
          }`}
        >
          <PanelBottom className="w-3.5 h-3.5" strokeWidth={1.5} />
        </button>

        <button
          type="button"
          onClick={onToggleSecondarySidebar}
          title="Toggle Secondary Side Bar (Ctrl+Alt+B)"
          aria-pressed={secondarySidebarOpen && !monolithMode}
          className={`p-1.5 transition-colors duration-100 ${
            secondarySidebarOpen && !monolithMode
              ? 'text-ink-primary bg-subtle'
              : 'text-ink-muted hover:text-ink-primary'
          }`}
        >
          <PanelRight className="w-3.5 h-3.5" strokeWidth={1.5} />
        </button>

        <span className="w-px h-3.5 bg-hairline mx-1" aria-hidden="true" />

        <button
          type="button"
          onClick={onToggleMonolithMode}
          title={
            monolithMode
              ? 'Switch to Docked Monochrome Workbench (Ctrl+Alt+M)'
              : 'Switch to Monolith Overlay Mode (Ctrl+Alt+M)'
          }
          className={`flex items-center gap-1.5 px-2 py-1 text-[11px] whitespace-nowrap shrink-0 border transition-colors duration-100 ${
            monolithMode
              ? 'border-ink-primary bg-ink-primary text-canvas font-medium'
              : 'border-hairline text-ink-secondary hover:text-ink-primary hover:border-hairline-strong'
          }`}
        >
          <Layers className="w-3 h-3" strokeWidth={1.5} />
          <span className="hidden lg:inline">{monolithMode ? 'Monolith' : 'Workbench'}</span>
        </button>

        <button
          type="button"
          onClick={onCycleTheme}
          title={`Theme: ${themeMode} (click to cycle Dark / Light / System)`}
          className="p-1.5 text-ink-secondary hover:text-ink-primary transition-colors duration-100"
        >
          <ThemeIcon className="w-3.5 h-3.5" strokeWidth={1.5} />
        </button>
      </div>
    </header>
  );
};
