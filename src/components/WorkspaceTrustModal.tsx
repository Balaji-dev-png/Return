import React, { useState } from 'react';
import { FolderPlus, ShieldAlert, ShieldCheck, Trash2, UserPlus, X } from 'lucide-react';
import type {
  RecentWorkspaceItem,
  WorkspaceProfile,
  WorkspaceRootFolder,
} from '../types/editor';

interface WorkspaceTrustModalProps {
  open: boolean;
  workspaceTrusted: boolean;
  workspaceRoots: WorkspaceRootFolder[];
  profiles: WorkspaceProfile[];
  activeProfileId: string;
  recentWorkspaces: RecentWorkspaceItem[];
  onClose: () => void;
  onSetWorkspaceTrusted: (trusted: boolean) => void;
  onAddWorkspaceRoot: (name: string, prefix: string) => void;
  onRemoveWorkspaceRoot: (id: string) => void;
  onSelectProfile: (profileId: string) => void;
  onCreateProfile: (name: string) => void;
  onOpenRecentWorkspace: (ws: RecentWorkspaceItem) => void;
}

export const WorkspaceTrustModal: React.FC<WorkspaceTrustModalProps> = ({
  open,
  workspaceTrusted,
  workspaceRoots,
  profiles,
  activeProfileId,
  recentWorkspaces,
  onClose,
  onSetWorkspaceTrusted,
  onAddWorkspaceRoot,
  onRemoveWorkspaceRoot,
  onSelectProfile,
  onCreateProfile,
  onOpenRecentWorkspace,
}) => {
  const [tab, setTab] = useState<'trust' | 'roots' | 'profiles' | 'recent'>('trust');
  const [rootName, setRootName] = useState('');
  const [rootPrefix, setRootPrefix] = useState('');
  const [profileName, setProfileName] = useState('');

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Workspace Trust, Multi-Root Folders, and Profiles"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[680px] border border-hairline-strong bg-canvas animate-monolith-modal flex flex-col max-h-[82vh]"
      >
        <div className="h-[44px] shrink-0 flex items-center justify-between px-4 border-b border-hairline bg-surface">
          <div className="flex items-center gap-2">
            {workspaceTrusted ? (
              <ShieldCheck className="w-4 h-4 text-ink-primary" strokeWidth={1.6} />
            ) : (
              <ShieldAlert className="w-4 h-4 text-ink-primary" strokeWidth={1.6} />
            )}
            <h2 className="text-[13px] font-semibold text-ink-primary">
              Workspace Governance & Local Profiles
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1 text-ink-muted hover:text-ink-primary"
          >
            <X className="w-4 h-4" strokeWidth={1.5} />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center border-b border-hairline bg-surface px-3 gap-1">
          {(
            [
              ['trust', 'Workspace Trust'],
              ['roots', `Multi-Root (${workspaceRoots.length})`],
              ['profiles', `Profiles (${profiles.length})`],
              ['recent', 'Recent Workspaces'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`px-3 py-2 text-[11.5px] whitespace-nowrap transition-colors duration-100 border-b ${
                tab === id
                  ? 'border-ink-primary text-ink-primary font-medium'
                  : 'border-transparent text-ink-muted hover:text-ink-primary'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-[12px]">
          {/* WORKSPACE TRUST / RESTRICTED MODE */}
          {tab === 'trust' && (
            <>
              <div className="border border-hairline p-4 space-y-3 bg-surface">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="text-[13px] font-semibold text-ink-primary">
                      {workspaceTrusted ? 'Trusted Local Workspace' : 'Restricted Mode Active'}
                    </div>
                    <p className="text-[11.5px] text-ink-secondary mt-1 leading-relaxed">
                      {workspaceTrusted
                        ? 'Tasks, local DAP debugger sessions, WASM plugins, and LSP servers are enabled for this workspace.'
                        : 'Untrusted folders run in Restricted Mode. Code editing and search stay active, while tasks, debugger launches, and WASM plugins are blocked.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onSetWorkspaceTrusted(!workspaceTrusted)}
                    className={`px-3.5 py-2 text-[11.5px] font-medium whitespace-nowrap shrink-0 border transition-colors duration-100 ${
                      workspaceTrusted
                        ? 'border-hairline-strong text-ink-primary hover:bg-subtle'
                        : 'border-ink-primary bg-ink-primary text-canvas'
                    }`}
                  >
                    {workspaceTrusted ? 'Switch to Restricted Mode' : 'Trust Workspace'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 text-[11.5px]">
                <div className="border border-hairline p-3 space-y-1.5">
                  <div className="font-medium text-ink-primary">Always Allowed</div>
                  <div className="text-ink-secondary">· Reading & editing local files</div>
                  <div className="text-ink-secondary">· Monochrome syntax & folding</div>
                  <div className="text-ink-secondary">· Search, diff viewer & local history</div>
                </div>
                <div className="border border-hairline p-3 space-y-1.5">
                  <div className="font-medium text-ink-primary">
                    Gated by Trust ({workspaceTrusted ? 'Enabled' : 'Blocked'})
                  </div>
                  <div className="text-ink-secondary">· Running local tasks & build scripts</div>
                  <div className="text-ink-secondary">· Launching DAP debug sessions</div>
                  <div className="text-ink-secondary">· Executing WASM plugins & auto-LSPs</div>
                </div>
              </div>
            </>
          )}

          {/* MULTI-ROOT WORKSPACES */}
          {tab === 'roots' && (
            <div className="space-y-4">
              <p className="text-[11.5px] text-ink-secondary">
                Attach multiple local folder roots into a single workspace session. Files matching
                each root prefix group cleanly in the Explorer.
              </p>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!rootName.trim()) return;
                  onAddWorkspaceRoot(rootName.trim(), rootPrefix.trim());
                  setRootName('');
                  setRootPrefix('');
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  value={rootName}
                  onChange={(e) => setRootName(e.target.value)}
                  placeholder="Root name (e.g. docs)"
                  className="flex-1 h-[30px] px-2.5 border border-hairline bg-canvas text-[12px] text-ink-primary focus:border-ink-primary focus:outline-none"
                />
                <input
                  type="text"
                  value={rootPrefix}
                  onChange={(e) => setRootPrefix(e.target.value)}
                  placeholder="Path prefix (e.g. docs/)"
                  className="flex-1 h-[30px] px-2.5 border border-hairline bg-canvas font-code text-[12px] text-ink-primary focus:border-ink-primary focus:outline-none"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 h-[30px] px-3 border border-ink-primary bg-ink-primary text-canvas text-[11.5px] font-medium whitespace-nowrap"
                >
                  <FolderPlus className="w-3.5 h-3.5" strokeWidth={1.5} />
                  Add Root
                </button>
              </form>

              <div className="divide-y divide-hairline border border-hairline">
                {workspaceRoots.map((r) => (
                  <div
                    key={r.id}
                    className="flex items-center justify-between px-3 py-2.5 bg-canvas"
                  >
                    <div>
                      <div className="font-medium text-ink-primary">{r.name}</div>
                      <div className="font-code text-[11px] text-ink-muted">
                        {r.prefix ? `/${r.prefix}` : '/ (workspace root)'}
                      </div>
                    </div>
                    {workspaceRoots.length > 1 && (
                      <button
                        type="button"
                        onClick={() => onRemoveWorkspaceRoot(r.id)}
                        className="p-1 text-ink-muted hover:text-ink-primary"
                        title={`Remove ${r.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* WORKBENCH PROFILES */}
          {tab === 'profiles' && (
            <div className="space-y-4">
              <p className="text-[11.5px] text-ink-secondary">
                Switch local profiles to swap keymaps, font size, Monolith/Workbench layout, wrap,
                and minimap preferences in one click.
              </p>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!profileName.trim()) return;
                  onCreateProfile(profileName.trim());
                  setProfileName('');
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  placeholder="Save current layout as profile..."
                  className="flex-1 h-[30px] px-2.5 border border-hairline bg-canvas text-[12px] text-ink-primary focus:border-ink-primary focus:outline-none"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 h-[30px] px-3 border border-ink-primary bg-ink-primary text-canvas text-[11.5px] font-medium whitespace-nowrap"
                >
                  <UserPlus className="w-3.5 h-3.5" strokeWidth={1.5} />
                  Create Profile
                </button>
              </form>

              <div className="space-y-2">
                {profiles.map((p) => {
                  const active = p.id === activeProfileId;
                  return (
                    <div
                      key={p.id}
                      className={`flex items-center justify-between px-3 py-2.5 border ${
                        active ? 'border-ink-primary bg-surface' : 'border-hairline'
                      }`}
                    >
                      <div>
                        <div className="font-medium text-ink-primary">
                          {p.name} {active && <span className="text-ink-muted font-normal">· Active</span>}
                        </div>
                        <div className="font-code text-[10.5px] text-ink-muted mt-0.5">
                          Keymap: {p.keymapMode} · {p.fontSize}px ·{' '}
                          {p.monolithMode ? 'Monolith' : 'Workbench'} ·{' '}
                          {p.centeredLayout ? 'Centered' : 'Wide'}
                        </div>
                      </div>
                      {!active && (
                        <button
                          type="button"
                          onClick={() => onSelectProfile(p.id)}
                          className="px-3 py-1 border border-hairline-strong text-[11px] text-ink-primary hover:bg-subtle"
                        >
                          Activate
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* RECENT WORKSPACES */}
          {tab === 'recent' && (
            <div className="space-y-2">
              {recentWorkspaces.map((ws) => (
                <button
                  key={ws.id}
                  type="button"
                  onClick={() => {
                    onOpenRecentWorkspace(ws);
                    onClose();
                  }}
                  className="w-full text-left flex items-center justify-between px-3 py-2.5 border border-hairline hover:border-ink-primary hover:bg-subtle transition-colors duration-100"
                >
                  <div>
                    <div className="font-medium text-ink-primary">{ws.name}</div>
                    <div className="font-code text-[10.5px] text-ink-muted mt-0.5">
                      Roots: {ws.roots.join(', ')} · {ws.trusted ? 'Trusted' : 'Restricted Mode'}
                    </div>
                  </div>
                  <span className="font-code text-[10.5px] text-ink-muted tabular-nums">
                    {new Date(ws.lastOpened).toLocaleDateString()}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
