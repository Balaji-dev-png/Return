import React from 'react';
import {
  Blocks,
  Braces,
  Bug,
  FolderTree,
  GitBranch,
  History,
  Palette,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import type { WorkbenchActivity } from '../types/editor';

interface ActivityBarProps {
  visible: boolean;
  primarySidebarOpen: boolean;
  activeActivity: WorkbenchActivity;
  gitChangedCount: number;
  workspaceTrusted: boolean;
  onSelectActivity: (activity: WorkbenchActivity) => void;
  onOpenTrustDialog: () => void;
}

const TOP_ITEMS: Array<{
  id: WorkbenchActivity;
  label: string;
  shortcut: string;
  Icon: React.FC<{ className?: string; strokeWidth?: number }>;
}> = [
  { id: 'explorer', label: 'Explorer', shortcut: 'Ctrl+Shift+E', Icon: FolderTree },
  { id: 'search', label: 'Search', shortcut: 'Ctrl+Shift+F', Icon: Search },
  { id: 'git', label: 'Source Control', shortcut: 'Ctrl+Shift+G', Icon: GitBranch },
  { id: 'debug', label: 'Run and Debug', shortcut: 'Ctrl+Shift+D', Icon: Bug },
  { id: 'plugins', label: 'Extensions & WASM Plugins', shortcut: 'Ctrl+Shift+X', Icon: Blocks },
  { id: 'languages', label: 'Languages & Local LSP', shortcut: '', Icon: Braces },
];

export const ActivityBar: React.FC<ActivityBarProps> = ({
  visible,
  primarySidebarOpen,
  activeActivity,
  gitChangedCount,
  workspaceTrusted,
  onSelectActivity,
  onOpenTrustDialog,
}) => {
  if (!visible) return null;

  return (
    <aside
      aria-label="Activity Bar"
      className="w-[42px] shrink-0 flex flex-col items-center justify-between py-1.5 border-r border-hairline bg-surface select-none"
    >
      <div className="flex flex-col items-center gap-0.5 w-full">
        {TOP_ITEMS.map(({ id, label, shortcut, Icon }) => {
          const isActive = primarySidebarOpen && activeActivity === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelectActivity(id)}
              title={shortcut ? `${label} (${shortcut})` : label}
              aria-label={label}
              aria-pressed={isActive}
              className={`relative w-full h-[38px] flex items-center justify-center transition-colors duration-100 ${
                isActive
                  ? 'text-ink-primary bg-canvas'
                  : 'text-ink-muted hover:text-ink-primary'
              }`}
            >
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute left-0 top-1.5 bottom-1.5 w-[2px] bg-ink-primary"
                />
              )}
              <Icon className="w-[17px] h-[17px]" strokeWidth={isActive ? 1.8 : 1.4} />
              {id === 'git' && gitChangedCount > 0 && (
                <span className="absolute top-1 right-1 font-code text-[9px] tabular-nums leading-none px-1 py-0.5 bg-ink-primary text-canvas font-semibold">
                  {gitChangedCount > 9 ? '9+' : gitChangedCount}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="flex flex-col items-center gap-0.5 w-full">
        <button
          type="button"
          onClick={() => onSelectActivity('history')}
          title="Local History Snapshots (Ctrl+Alt+H)"
          aria-label="Local History"
          className={`relative w-full h-[36px] flex items-center justify-center transition-colors duration-100 ${
            primarySidebarOpen && activeActivity === 'history'
              ? 'text-ink-primary bg-canvas'
              : 'text-ink-muted hover:text-ink-primary'
          }`}
        >
          <History className="w-[16px] h-[16px]" strokeWidth={1.5} />
        </button>

        <button
          type="button"
          onClick={onOpenTrustDialog}
          title={
            workspaceTrusted
              ? 'Workspace Trusted — Manage Trust & Profiles'
              : 'Restricted Mode — Click to Manage Workspace Trust'
          }
          aria-label="Workspace Trust"
          className={`w-full h-[36px] flex items-center justify-center transition-colors duration-100 ${
            workspaceTrusted
              ? 'text-ink-muted hover:text-ink-primary'
              : 'bg-ink-primary text-canvas'
          }`}
        >
          {workspaceTrusted ? (
            <ShieldCheck className="w-[16px] h-[16px]" strokeWidth={1.5} />
          ) : (
            <ShieldAlert className="w-[16px] h-[16px]" strokeWidth={1.6} />
          )}
        </button>

        <button
          type="button"
          onClick={() => onSelectActivity('theme')}
          title="Monochrome Theme Editor"
          aria-label="Theme Editor"
          className={`w-full h-[36px] flex items-center justify-center transition-colors duration-100 ${
            primarySidebarOpen && activeActivity === 'theme'
              ? 'text-ink-primary bg-canvas'
              : 'text-ink-muted hover:text-ink-primary'
          }`}
        >
          <Palette className="w-[16px] h-[16px]" strokeWidth={1.5} />
        </button>

        <button
          type="button"
          onClick={() => onSelectActivity('settings')}
          title="Settings JSONC (Ctrl+,)"
          aria-label="Settings"
          className={`w-full h-[36px] flex items-center justify-center transition-colors duration-100 ${
            primarySidebarOpen && activeActivity === 'settings'
              ? 'text-ink-primary bg-canvas'
              : 'text-ink-muted hover:text-ink-primary'
          }`}
        >
          <Settings className="w-[16px] h-[16px]" strokeWidth={1.5} />
        </button>
      </div>
    </aside>
  );
};
