import React from 'react';
import {
  BookOpen,
  Check,
  FilePlus,
  FolderOpen,
  Layers,
  ShieldCheck,
  Sparkles,
  Terminal,
} from 'lucide-react';
import type { RecentWorkspaceItem, SpecialTabId } from '../types/editor';

interface SpecialWorkbenchViewProps {
  tabId: SpecialTabId;
  recentWorkspaces: RecentWorkspaceItem[];
  completedSteps: string[];
  onCreateNewFile: () => void;
  onOpenQuickOpen: () => void;
  onOpenExplorer: () => void;
  onOpenTrustModal: () => void;
  onToggleMonolith: () => void;
  onCycleTheme: () => void;
  onOpenTerminal: () => void;
  onOpenSpecialTab: (id: SpecialTabId) => void;
  onToggleWalkthroughStep: (stepId: string) => void;
  onOpenRecentWorkspace: (ws: RecentWorkspaceItem) => void;
}

const WALKTHROUGH_STEPS = [
  {
    id: 'step-theme',
    title: '1. Monochrome Light & Dark Adaptation',
    description:
      'Switch between OLED Black, Crisp White, System theme, or High Contrast while keeping zero-color Proposal A hatching for diffs and diagnostics.',
    actionLabel: 'Cycle Theme',
  },
  {
    id: 'step-monolith',
    title: '2. Switch Between Docked Workbench & Monolith Overlay',
    description:
      'Use full VS Code regions (Activity Bar, Primary/Secondary Sidebars, Editor Grid) or collapse into distraction-free Monolith overlays anytime with Ctrl+Alt+M.',
    actionLabel: 'Toggle Monolith',
  },
  {
    id: 'step-quickopen',
    title: '3. Master Unified Quick Open',
    description:
      'Press Ctrl+P for fuzzy files, > for commands, @ for document symbols, # for workspace symbols, and :line:col for instant navigation.',
    actionLabel: 'Open Quick Open',
  },
  {
    id: 'step-trust',
    title: '4. Configure Workspace Trust & Multi-Root Profiles',
    description:
      'Keep untrusted folders in Restricted Mode, attach multiple local workspace roots, and switch between custom profiles stored 100% locally.',
    actionLabel: 'Manage Trust & Profiles',
  },
  {
    id: 'step-terminal',
    title: '5. Launch Integrated Local Terminal & Tasks',
    description:
      'Press Ctrl+` to open the movable panel with interactive shell history, Tab path completion, Cargo tasks, and local DAP debugging.',
    actionLabel: 'Open Terminal',
  },
];

export const SpecialWorkbenchView: React.FC<SpecialWorkbenchViewProps> = ({
  tabId,
  recentWorkspaces,
  completedSteps,
  onCreateNewFile,
  onOpenQuickOpen,
  onOpenExplorer,
  onOpenTrustModal,
  onToggleMonolith,
  onCycleTheme,
  onOpenTerminal,
  onOpenSpecialTab,
  onToggleWalkthroughStep,
  onOpenRecentWorkspace,
}) => {
  if (tabId === '__special__:welcome') {
    return (
      <div className="flex-1 overflow-y-auto bg-canvas px-10 py-12">
        <div className="max-w-[820px] mx-auto space-y-10">
          <div className="space-y-2 border-b border-hairline pb-6">
            <h1 className="text-[28px] font-semibold tracking-tight text-ink-primary">return</h1>
            <p className="text-[13.5px] text-ink-secondary">
              Minimalist monochrome Rust code editor · Full VS Code ergonomics · 100% local data storage
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            {/* Start Column */}
            <div className="space-y-5">
              <div className="space-y-2">
                <h2 className="text-[12px] font-semibold text-ink-primary">Start</h2>
                <div className="space-y-1">
                  <button
                    type="button"
                    onClick={onCreateNewFile}
                    className="w-full flex items-center gap-2.5 px-2.5 py-2 text-left text-[12.5px] text-ink-primary hover:bg-subtle transition-colors"
                  >
                    <FilePlus className="w-4 h-4 text-ink-muted" strokeWidth={1.5} />
                    <span>New Local File...</span>
                  </button>
                  <button
                    type="button"
                    onClick={onOpenExplorer}
                    className="w-full flex items-center gap-2.5 px-2.5 py-2 text-left text-[12.5px] text-ink-primary hover:bg-subtle transition-colors"
                  >
                    <FolderOpen className="w-4 h-4 text-ink-muted" strokeWidth={1.5} />
                    <span>Open Workspace Explorer (Ctrl+B)</span>
                  </button>
                  <button
                    type="button"
                    onClick={onOpenQuickOpen}
                    className="w-full flex items-center gap-2.5 px-2.5 py-2 text-left text-[12.5px] text-ink-primary hover:bg-subtle transition-colors"
                  >
                    <Terminal className="w-4 h-4 text-ink-muted" strokeWidth={1.5} />
                    <span>Quick Open File or Symbol (Ctrl+P)</span>
                  </button>
                  <button
                    type="button"
                    onClick={onToggleMonolith}
                    className="w-full flex items-center gap-2.5 px-2.5 py-2 text-left text-[12.5px] text-ink-primary hover:bg-subtle transition-colors"
                  >
                    <Layers className="w-4 h-4 text-ink-muted" strokeWidth={1.5} />
                    <span>Toggle Workbench / Monolith Mode (Ctrl+Alt+M)</span>
                  </button>
                  <button
                    type="button"
                    onClick={onOpenTrustModal}
                    className="w-full flex items-center gap-2.5 px-2.5 py-2 text-left text-[12.5px] text-ink-primary hover:bg-subtle transition-colors"
                  >
                    <ShieldCheck className="w-4 h-4 text-ink-muted" strokeWidth={1.5} />
                    <span>Manage Workspace Trust & Profiles</span>
                  </button>
                </div>
              </div>

              <div className="space-y-2 pt-2 border-t border-hairline">
                <h2 className="text-[12px] font-semibold text-ink-primary">Recent Workspaces</h2>
                <div className="space-y-1">
                  {recentWorkspaces.map((ws) => (
                    <button
                      key={ws.id}
                      type="button"
                      onClick={() => onOpenRecentWorkspace(ws)}
                      className="w-full flex items-center justify-between px-2.5 py-1.5 text-left hover:bg-subtle transition-colors"
                    >
                      <span className="text-[12px] text-ink-primary truncate">{ws.name}</span>
                      <span className="font-code text-[10.5px] text-ink-muted shrink-0">
                        {ws.trusted ? 'Trusted' : 'Restricted'}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Walkthroughs & Release Notes Column */}
            <div className="space-y-4">
              <h2 className="text-[12px] font-semibold text-ink-primary">Walkthroughs & Docs</h2>

              <button
                type="button"
                onClick={() => onOpenSpecialTab('__special__:walkthrough')}
                className="w-full text-left border border-hairline hover:border-ink-primary p-4 space-y-1.5 transition-colors"
              >
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-2 text-[13px] font-medium text-ink-primary">
                    <BookOpen className="w-4 h-4" strokeWidth={1.5} />
                    Get Started with return
                  </span>
                  <span className="font-code text-[11px] text-ink-muted tabular-nums">
                    {completedSteps.length}/{WALKTHROUGH_STEPS.length}
                  </span>
                </div>
                <p className="text-[11.5px] text-ink-secondary leading-relaxed">
                  Interactive tour of the monochrome workbench, Proposal A diff hatching, multi-group tabs, and local trust controls.
                </p>
              </button>

              <button
                type="button"
                onClick={() => onOpenSpecialTab('__special__:release-notes')}
                className="w-full text-left border border-hairline hover:border-ink-primary p-4 space-y-1.5 transition-colors"
              >
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-2 text-[13px] font-medium text-ink-primary">
                    <Sparkles className="w-4 h-4" strokeWidth={1.5} />
                    Release Notes · Phase 4
                  </span>
                  <span className="font-code text-[10.5px] text-ink-muted">v0.4.0</span>
                </div>
                <p className="text-[11.5px] text-ink-secondary leading-relaxed">
                  Dockable monochrome VS Code workbench, multi-group grid layouts, pinned/preview tabs, and zero-color Proposal A encoding.
                </p>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (tabId === '__special__:walkthrough') {
    const runStepAction = (id: string) => {
      if (id === 'step-theme') onCycleTheme();
      else if (id === 'step-monolith') onToggleMonolith();
      else if (id === 'step-quickopen') onOpenQuickOpen();
      else if (id === 'step-trust') onOpenTrustModal();
      else if (id === 'step-terminal') onOpenTerminal();
      if (!completedSteps.includes(id)) {
        onToggleWalkthroughStep(id);
      }
    };

    return (
      <div className="flex-1 overflow-y-auto bg-canvas px-10 py-10">
        <div className="max-w-[740px] mx-auto space-y-6">
          <div className="flex items-center justify-between border-b border-hairline pb-4">
            <div>
              <h1 className="text-[22px] font-semibold text-ink-primary">
                Interactive Walkthrough
              </h1>
              <p className="text-[12.5px] text-ink-secondary mt-0.5">
                {completedSteps.length} of {WALKTHROUGH_STEPS.length} local milestones completed
              </p>
            </div>
            <button
              type="button"
              onClick={() => onOpenSpecialTab('__special__:welcome')}
              className="px-3 py-1.5 border border-hairline text-[11.5px] text-ink-secondary hover:text-ink-primary hover:bg-subtle"
            >
              Back to Welcome
            </button>
          </div>

          <div className="space-y-3">
            {WALKTHROUGH_STEPS.map((step) => {
              const done = completedSteps.includes(step.id);
              return (
                <div
                  key={step.id}
                  className={`border p-4 space-y-2 transition-colors ${
                    done ? 'border-hairline bg-surface/60' : 'border-hairline-strong bg-canvas'
                  }`}
                >
                  <div className="flex items-center justify-between gap-4">
                    <button
                      type="button"
                      onClick={() => onToggleWalkthroughStep(step.id)}
                      className="flex items-center gap-2.5 text-left"
                    >
                      <span
                        className={`w-4 h-4 flex items-center justify-center border shrink-0 ${
                          done
                            ? 'bg-ink-primary text-canvas border-ink-primary'
                            : 'border-hairline-strong text-transparent'
                        }`}
                      >
                        <Check className="w-3 h-3" strokeWidth={2} />
                      </span>
                      <span className="text-[13px] font-medium text-ink-primary">
                        {step.title}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => runStepAction(step.id)}
                      className="px-3 py-1 border border-hairline-strong text-[11.5px] text-ink-primary hover:bg-subtle whitespace-nowrap shrink-0"
                    >
                      {step.actionLabel}
                    </button>
                  </div>
                  <p className="text-[12px] text-ink-secondary pl-6 leading-relaxed">
                    {step.description}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // Release Notes View
  return (
    <div className="flex-1 overflow-y-auto bg-canvas px-10 py-10">
      <div className="max-w-[740px] mx-auto space-y-6">
        <div className="flex items-center justify-between border-b border-hairline pb-4">
          <div>
            <h1 className="text-[22px] font-semibold text-ink-primary">
              return Release Notes — Phase 4 (v0.4.0)
            </h1>
            <p className="text-[12px] text-ink-muted mt-0.5 font-code">
              Dual MIT OR Apache-2.0 · 100% Local Storage · Zero Telemetry
            </p>
          </div>
          <button
            type="button"
            onClick={() => onOpenSpecialTab('__special__:welcome')}
            className="px-3 py-1.5 border border-hairline text-[11.5px] text-ink-secondary hover:text-ink-primary hover:bg-subtle"
          >
            Welcome Page
          </button>
        </div>

        <section className="space-y-2 border-b border-hairline pb-5">
          <h2 className="text-[14px] font-semibold text-ink-primary">
            Dockable Monochrome VS Code Workbench + Monolith Toggle
          </h2>
          <p className="text-[12.5px] text-ink-secondary leading-relaxed">
            Added Activity Bar, Primary Sidebar (Explorer with Open Editors, Multi-Root, Outline &
            Timeline), Secondary Sidebar (Outline, Timeline, Problems, References), interactive Menu
            Bar, movable Bottom/Left/Right Panel, Centered Layout, Full Screen, and one-keystroke
            Monolith Overlay Mode (Ctrl+Alt+M).
          </p>
        </section>

        <section className="space-y-2 border-b border-hairline pb-5">
          <h2 className="text-[14px] font-semibold text-ink-primary">
            Editor Groups, Drag-and-Drop Tabs, Pinned & Preview Tabs
          </h2>
          <p className="text-[12.5px] text-ink-secondary leading-relaxed">
            Split editors right, down, or into a 2×2 grid. Single-clicking files opens italic
            preview tabs; double-clicking or editing promotes them permanently. Pin tabs to lock
            them left, drag tabs across groups, and use the tab overflow dropdown for dense sessions.
          </p>
        </section>

        <section className="space-y-2 border-b border-hairline pb-5">
          <h2 className="text-[14px] font-semibold text-ink-primary">
            Proposal A: Strict Zero-Color Architectural Encoding
          </h2>
          <p className="text-[12.5px] text-ink-secondary leading-relaxed">
            Errors render with crisp double underlines and filled [×] gutter squares; warnings use
            dotted underlines and [▲] triangles; diff removals use 45-degree monochrome hatching
            while additions use subtle luminance tinting and a 2px solid vertical rail.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-[14px] font-semibold text-ink-primary">
            Rust Core Multi-Root, Workspace Trust & Local Profiles
          </h2>
          <p className="text-[12.5px] text-ink-secondary leading-relaxed">
            Added `return-core::workbench` with unit-tested Restricted Mode capability gating,
            multi-root folder management, local profile switching, and serialized editor group
            state.
          </p>
        </section>
      </div>
    </div>
  );
};
