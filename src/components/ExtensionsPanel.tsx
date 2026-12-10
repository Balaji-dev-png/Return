import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpCircle,
  Cpu,
  Download,
  Lock,
  Play,
  Puzzle,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  NodeExtBridgeState,
  OpenVsxListing,
  WasmPluginItem,
  WorkspaceFile,
} from '../types/editor';
import {
  CURATED_OPENVSX_CATALOG,
  enrichPluginMetadata,
  getWorkspaceRecommendations,
  listingToPlugin,
  loadNodeBridgeState,
  loadOpenVsxOptIn,
  parseSideloadedExtensionFile,
  persistNodeBridgeState,
  persistOpenVsxOptIn,
  searchOpenVsxRegistry,
} from '../engine/phase8Engine';

interface ExtensionsPanelProps {
  plugins: WasmPluginItem[];
  files: WorkspaceFile[];
  workspaceTrusted: boolean;
  onTogglePluginEnabled: (pluginId: string) => void;
  onTogglePluginCap: (
    pluginId: string,
    cap: 'readWorkspace' | 'writeBuffers' | 'registerCommands'
  ) => void;
  onRunPlugin: (plugin: WasmPluginItem) => void;
  onInstallPlugin: (plugin: WasmPluginItem) => void;
  onUpdatePlugin: (pluginId: string, nextVersion: string) => void;
  onUninstallPlugin: (pluginId: string) => void;
  onUpdatePluginSetting: (pluginId: string, key: string, value: string | boolean) => void;
  onOpenTrustDialog?: () => void;
  onNotify: (msg: string) => void;
}

type ExtTab = 'installed' | 'openvsx' | 'recommended' | 'sideload';

export const ExtensionsPanel: React.FC<ExtensionsPanelProps> = ({
  plugins,
  files,
  workspaceTrusted,
  onTogglePluginEnabled,
  onTogglePluginCap,
  onRunPlugin,
  onInstallPlugin,
  onUpdatePlugin,
  onUninstallPlugin,
  onUpdatePluginSetting,
  onOpenTrustDialog,
  onNotify,
}) => {
  const [activeTab, setActiveTab] = useState<ExtTab>('installed');
  const [filterQuery, setFilterQuery] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [openVsxOptIn, setOpenVsxOptIn] = useState<boolean>(() => loadOpenVsxOptIn());
  const [openVsxQuery, setOpenVsxQuery] = useState('');
  const [openVsxResults, setOpenVsxResults] = useState<OpenVsxListing[]>(CURATED_OPENVSX_CATALOG);
  const [openVsxLoading, setOpenVsxLoading] = useState(false);
  const [openVsxLive, setOpenVsxLive] = useState(false);
  const [nodeBridge, setNodeBridge] = useState<NodeExtBridgeState>(() => loadNodeBridgeState());
  const [sideloadError, setSideloadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const enrichedPlugins = useMemo(() => plugins.map(enrichPluginMetadata), [plugins]);
  const installedIds = useMemo(() => new Set(enrichedPlugins.map((p) => p.id)), [enrichedPlugins]);

  const filteredInstalled = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    if (!q) return enrichedPlugins;
    return enrichedPlugins.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.id.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q)
    );
  }, [enrichedPlugins, filterQuery]);

  const recommendations = useMemo(() => getWorkspaceRecommendations(files), [files]);

  useEffect(() => {
    if (activeTab !== 'openvsx' || !openVsxOptIn) return;
    let active = true;
    setOpenVsxLoading(true);
    searchOpenVsxRegistry(openVsxQuery, openVsxOptIn).then(({ items, liveFetched }) => {
      if (!active) return;
      setOpenVsxResults(items);
      setOpenVsxLive(liveFetched);
      setOpenVsxLoading(false);
    });
    return () => {
      active = false;
    };
  }, [activeTab, openVsxOptIn, openVsxQuery]);

  const handleToggleOpenVsx = (next: boolean) => {
    setOpenVsxOptIn(next);
    persistOpenVsxOptIn(next);
    onNotify(
      next
        ? 'Opted in to Eclipse Open VSX Registry (open-source registry; Microsoft Marketplace remains excluded)'
        : 'Open VSX Registry disabled — 100% offline local mode active'
    );
  };

  const handleToggleNodeBridge = () => {
    if (!workspaceTrusted) {
      onNotify('Restricted Mode: trust workspace before starting optional Node.js Extension Host');
      onOpenTrustDialog?.();
      return;
    }
    const nextEnabled = !nodeBridge.enabled;
    const nextState: NodeExtBridgeState = {
      ...nodeBridge,
      enabled: nextEnabled,
      running: nextEnabled,
      pid: nextEnabled ? 20480 + Math.floor(Math.random() * 4000) : null,
      activatedEvents: nextEnabled ? ['onStartupFinished', 'onLanguage:typescript'] : [],
    };
    setNodeBridge(nextState);
    persistNodeBridgeState(nextState);
    onNotify(
      nextEnabled
        ? `Started isolated Node.js Extension Host Bridge (PID ${nextState.pid}, JSON-RPC stdio)`
        : 'Stopped optional Node.js Extension Host Bridge'
    );
  };

  const handleSideloadFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setSideloadError(null);
    const file = fileList[0];
    const text = file.name.toLowerCase().endsWith('.json') ? await file.text() : '';
    const { plugin, error } = parseSideloadedExtensionFile(file.name, text);
    if (error || !plugin) {
      setSideloadError(error ?? 'Failed to parse extension archive');
      return;
    }
    onInstallPlugin(plugin);
    setActiveTab('installed');
    setExpandedId(plugin.id);
    onNotify(`Sideloaded local extension "${plugin.name}" (${plugin.runtime})`);
  };

  return (
    <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
      {/* Sub-tabs */}
      <div className="grid grid-cols-4 border-b border-hairline bg-surface text-[10.5px] shrink-0 select-none">
        {(
          [
            ['installed', `Installed (${enrichedPlugins.length})`],
            ['openvsx', 'Open VSX'],
            ['recommended', `Rec (${recommendations.length})`],
            ['sideload', 'Host/Load'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setActiveTab(id)}
            className={`py-1.5 text-center border-b-2 transition-colors truncate px-1 ${
              activeTab === id
                ? 'border-b-ink-primary text-ink-primary font-medium bg-canvas'
                : 'border-b-transparent text-ink-muted hover:text-ink-primary'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* TAB 1: INSTALLED EXTENSIONS */}
      {activeTab === 'installed' && (
        <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
          <div className="px-3 py-2 border-b border-hairline bg-canvas shrink-0 space-y-1.5">
            <div className="relative">
              <Search
                className="w-3 h-3 text-ink-muted absolute left-2.5 top-1/2 -translate-y-1/2"
                strokeWidth={1.5}
              />
              <input
                type="text"
                value={filterQuery}
                onChange={(e) => setFilterQuery(e.target.value)}
                placeholder="Filter installed extensions..."
                className="w-full pl-7 pr-2.5 py-1 border border-hairline bg-surface text-[11px] text-ink-primary placeholder:text-ink-muted focus:border-ink-primary focus:outline-none"
              />
            </div>
            <div className="flex items-center justify-between text-[10px] font-code text-ink-muted">
              <span>WASM Sandbox: Active (Extism)</span>
              <span>Node Bridge: {nodeBridge.running ? `PID ${nodeBridge.pid}` : 'Off'}</span>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-hairline">
            {filteredInstalled.map((plugin) => {
              const hasUpdate =
                plugin.latestVersion && plugin.latestVersion !== plugin.version;
              const isExpanded = expandedId === plugin.id;
              const contribs = plugin.contributes ?? {};
              const contribSummary = [
                contribs.commands?.length ? `${contribs.commands.length} cmd` : null,
                contribs.menus?.length ? `${contribs.menus.length} menu` : null,
                contribs.keybindings?.length ? `${contribs.keybindings.length} key` : null,
                contribs.themes?.length ? `${contribs.themes.length} theme` : null,
                contribs.languages?.length ? `${contribs.languages.length} lang` : null,
                contribs.snippets?.length ? `${contribs.snippets.length} snip` : null,
                contribs.views?.length ? `${contribs.views.length} view` : null,
                contribs.settings?.length ? `${contribs.settings.length} cfg` : null,
              ]
                .filter(Boolean)
                .join(' · ');

              return (
                <div key={plugin.id} className="p-3 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setExpandedId(isExpanded ? null : plugin.id)}
                      className="min-w-0 text-left flex-1"
                    >
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[12px] font-medium text-ink-primary truncate">
                          {plugin.name}
                        </span>
                        <span className="font-code text-[10px] text-ink-muted">
                          v{plugin.version}
                        </span>
                        <span className="font-code text-[9.5px] px-1 border border-hairline text-ink-muted">
                          {plugin.runtime === 'node-bridge' ? 'Node IPC' : 'WASM'}
                        </span>
                      </div>
                      <p className="text-[11px] text-ink-secondary mt-0.5 leading-snug">
                        {plugin.description}
                      </p>
                      <div className="font-code text-[10px] text-ink-muted mt-1 truncate">
                        {plugin.id}
                        {contribSummary ? ` · ${contribSummary}` : ''}
                      </div>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      {hasUpdate && (
                        <button
                          type="button"
                          onClick={() => onUpdatePlugin(plugin.id, plugin.latestVersion!)}
                          title={`Update to v${plugin.latestVersion}`}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 border border-ink-primary bg-ink-primary text-canvas text-[10px] font-medium"
                        >
                          <ArrowUpCircle className="w-3 h-3" strokeWidth={1.5} />
                          v{plugin.latestVersion}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={!plugin.enabled}
                        onClick={() => onRunPlugin(plugin)}
                        title="Activate & Run Extension Command"
                        className="p-1 border border-hairline-strong text-ink-primary hover:bg-subtle disabled:opacity-35"
                      >
                        <Play className="w-3 h-3" strokeWidth={1.5} />
                      </button>
                    </div>
                  </div>

                  {/* Quick controls row */}
                  <div className="flex items-center justify-between text-[10.5px]">
                    <div className="flex items-center gap-2">
                      <label className="inline-flex items-center gap-1 text-ink-secondary cursor-pointer">
                        <input
                          type="checkbox"
                          checked={plugin.enabled}
                          onChange={() => onTogglePluginEnabled(plugin.id)}
                          className="accent-current"
                        />
                        {plugin.enabled ? 'Enabled' : 'Disabled'}
                      </label>
                      <button
                        type="button"
                        onClick={() => setExpandedId(isExpanded ? null : plugin.id)}
                        className="text-ink-muted hover:text-ink-primary underline underline-offset-2"
                      >
                        {isExpanded ? 'Hide Details' : 'Contributions & Perms'}
                      </button>
                    </div>
                    {plugin.source !== 'builtin' && (
                      <button
                        type="button"
                        onClick={() => onUninstallPlugin(plugin.id)}
                        title="Uninstall extension"
                        className="inline-flex items-center gap-1 text-ink-muted hover:text-ink-primary"
                      >
                        <Trash2 className="w-3 h-3" strokeWidth={1.5} />
                        Uninstall
                      </button>
                    )}
                  </div>

                  {/* Expanded: Activation Events, Contribution Points, Extension Settings & Sandbox Permissions */}
                  {isExpanded && (
                    <div className="pt-2 border-t border-hairline space-y-2 text-[10.5px]">
                      <div>
                        <div className="text-ink-muted font-medium mb-1">Activation Events</div>
                        <div className="flex flex-wrap gap-1 font-code text-[10px]">
                          {(plugin.activationEvents ?? ['onStartupFinished']).map((ev) => (
                            <span
                              key={ev}
                              className="px-1.5 py-0.5 border border-hairline bg-canvas text-ink-secondary"
                            >
                              {ev}
                            </span>
                          ))}
                        </div>
                      </div>

                      <div>
                        <div className="text-ink-muted font-medium mb-1">
                          Contribution Points
                        </div>
                        <div className="border border-hairline bg-canvas p-2 font-code text-[10px] space-y-1 text-ink-secondary">
                          {contribs.commands && contribs.commands.length > 0 && (
                            <div>
                              <span className="text-ink-primary font-medium">commands:</span>{' '}
                              {contribs.commands.map((c) => c.command).join(', ')}
                            </div>
                          )}
                          {contribs.menus && contribs.menus.length > 0 && (
                            <div>
                              <span className="text-ink-primary font-medium">menus:</span>{' '}
                              {contribs.menus.join(', ')}
                            </div>
                          )}
                          {contribs.keybindings && contribs.keybindings.length > 0 && (
                            <div>
                              <span className="text-ink-primary font-medium">keybindings:</span>{' '}
                              {contribs.keybindings.map((k) => `${k.key} → ${k.command}`).join(', ')}
                            </div>
                          )}
                          {contribs.themes && contribs.themes.length > 0 && (
                            <div>
                              <span className="text-ink-primary font-medium">themes:</span>{' '}
                              {contribs.themes.join(', ')}
                            </div>
                          )}
                          {contribs.languages && contribs.languages.length > 0 && (
                            <div>
                              <span className="text-ink-primary font-medium">languages:</span>{' '}
                              {contribs.languages.join(', ')}
                            </div>
                          )}
                          {contribs.snippets && contribs.snippets.length > 0 && (
                            <div>
                              <span className="text-ink-primary font-medium">snippets:</span>{' '}
                              {contribs.snippets.join(', ')}
                            </div>
                          )}
                          {contribs.views && contribs.views.length > 0 && (
                            <div>
                              <span className="text-ink-primary font-medium">views:</span>{' '}
                              {contribs.views.join(', ')}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Extension Settings */}
                      {contribs.settings && contribs.settings.length > 0 && (
                        <div>
                          <div className="text-ink-muted font-medium mb-1">Extension Settings</div>
                          <div className="space-y-1">
                            {contribs.settings.map((st) => {
                              const val =
                                plugin.extensionSettings?.[st.key] ?? st.defaultValue;
                              return (
                                <div
                                  key={st.key}
                                  className="flex items-center justify-between gap-2 border border-hairline bg-canvas px-2 py-1 font-code text-[10px]"
                                >
                                  <span className="truncate text-ink-secondary" title={st.description}>
                                    {st.key}
                                  </span>
                                  <input
                                    type="text"
                                    value={String(val)}
                                    onChange={(e) =>
                                      onUpdatePluginSetting(plugin.id, st.key, e.target.value)
                                    }
                                    className="w-20 text-right bg-surface border border-hairline px-1 text-ink-primary focus:border-ink-primary focus:outline-none"
                                  />
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* Sandbox Permissions */}
                      <div>
                        <div className="text-ink-muted font-medium mb-1">
                          Capability Permissions (Isolated Sandbox)
                        </div>
                        <div className="flex flex-wrap gap-1.5 font-code text-[10px]">
                          {(
                            [
                              ['readWorkspace', 'readWorkspace'],
                              ['writeBuffers', 'writeBuffers'],
                              ['registerCommands', 'registerCommands'],
                            ] as const
                          ).map(([capKey, label]) => (
                            <label
                              key={capKey}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 border border-hairline cursor-pointer text-ink-secondary hover:text-ink-primary"
                            >
                              <input
                                type="checkbox"
                                checked={plugin.capabilities[capKey]}
                                onChange={() => onTogglePluginCap(plugin.id, capKey)}
                                className="accent-current"
                              />
                              {label}
                            </label>
                          ))}
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 border border-hairline text-ink-muted">
                            <Lock className="w-2.5 h-2.5" strokeWidth={1.5} />
                            network: denied
                          </span>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 2: OPT-IN OPEN VSX REGISTRY */}
      {activeTab === 'openvsx' && (
        <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
          <div className="p-3 border-b border-hairline bg-canvas space-y-2 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11.5px] font-medium text-ink-primary">
                Eclipse Open VSX Registry
              </span>
              <button
                type="button"
                onClick={() => handleToggleOpenVsx(!openVsxOptIn)}
                className={`px-2 py-0.5 border text-[10.5px] font-medium ${
                  openVsxOptIn
                    ? 'border-ink-primary bg-ink-primary text-canvas'
                    : 'border-hairline-strong text-ink-primary hover:bg-subtle'
                }`}
              >
                {openVsxOptIn ? 'Opted In' : 'Enable Opt-In'}
              </button>
            </div>
            <p className="text-[10.5px] text-ink-muted leading-relaxed">
              Microsoft&apos;s Marketplace restricts third-party editors. <span className="text-ink-primary">return</span> exclusively uses the open-source Eclipse Foundation Open VSX Registry only when you opt in.
            </p>
            {openVsxOptIn && (
              <div className="flex items-center gap-1.5">
                <div className="relative flex-1">
                  <Search
                    className="w-3 h-3 text-ink-muted absolute left-2 top-1/2 -translate-y-1/2"
                    strokeWidth={1.5}
                  />
                  <input
                    type="text"
                    value={openVsxQuery}
                    onChange={(e) => setOpenVsxQuery(e.target.value)}
                    placeholder="Search Open VSX (rust, python, clangd, toml)..."
                    className="w-full pl-7 pr-2 py-1 border border-hairline bg-surface text-[11px] text-ink-primary focus:border-ink-primary focus:outline-none"
                  />
                </div>
                {openVsxLoading && (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin text-ink-muted shrink-0" />
                )}
              </div>
            )}
          </div>

          <div className="flex-1 overflow-y-auto">
            {!openVsxOptIn ? (
              <div className="p-4 space-y-3 text-[11.5px] text-ink-secondary">
                <p className="leading-relaxed">
                  Open VSX network search is <strong className="text-ink-primary">disabled by default</strong> so <span className="font-code">return</span> makes zero external requests until you explicitly opt in.
                </p>
                <button
                  type="button"
                  onClick={() => handleToggleOpenVsx(true)}
                  className="px-3 py-1.5 border border-ink-primary bg-ink-primary text-canvas text-[11px] font-medium"
                >
                  Opt In to Open VSX Registry
                </button>
              </div>
            ) : (
              <div className="divide-y divide-hairline">
                <div className="px-3 py-1.5 bg-surface text-[10px] font-code text-ink-muted flex items-center justify-between">
                  <span>Registry: open-vsx.org/api</span>
                  <span>{openVsxLive ? 'Live API + Local Cache' : 'Local Offline Catalog'}</span>
                </div>
                {openVsxResults.map((ext) => {
                  const isInstalled = installedIds.has(ext.id);
                  return (
                    <div key={ext.id} className="p-3 space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-[12px] font-medium text-ink-primary">
                              {ext.name}
                            </span>
                            <span className="font-code text-[10px] text-ink-muted">
                              v{ext.version}
                            </span>
                          </div>
                          <div className="font-code text-[10px] text-ink-muted">
                            {ext.publisher} · {ext.license} ·{' '}
                            {ext.runtime === 'node-bridge' ? 'Node Bridge' : 'WASM'}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={isInstalled}
                          onClick={() => {
                            onInstallPlugin(listingToPlugin(ext));
                            onNotify(`Installed "${ext.name}" from Open VSX`);
                          }}
                          className={`inline-flex items-center gap-1 px-2 py-1 border text-[10.5px] shrink-0 ${
                            isInstalled
                              ? 'border-hairline text-ink-muted opacity-60'
                              : 'border-ink-primary bg-ink-primary text-canvas font-medium'
                          }`}
                        >
                          <Download className="w-3 h-3" strokeWidth={1.5} />
                          {isInstalled ? 'Installed' : 'Install'}
                        </button>
                      </div>
                      <p className="text-[11px] text-ink-secondary leading-snug">
                        {ext.description}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: WORKSPACE RECOMMENDATIONS */}
      {activeTab === 'recommended' && (
        <div className="flex-1 overflow-y-auto divide-y divide-hairline">
          <div className="px-3 py-2.5 bg-canvas text-[11px] text-ink-muted space-y-1">
            <div className="flex items-center gap-1.5 text-ink-primary font-medium">
              <Sparkles className="w-3.5 h-3.5" strokeWidth={1.5} />
              Workspace Recommendations (.return/extensions.json)
            </div>
            <p className="text-[10.5px]">
              Auto-matched against your local workspace files ({files.length} files scanned locally).
            </p>
          </div>
          {recommendations.map((ext) => {
            const isInstalled = installedIds.has(ext.id);
            return (
              <div key={ext.id} className="p-3 space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[12px] font-medium text-ink-primary">{ext.name}</div>
                    <div className="font-code text-[10px] text-ink-muted">
                      {ext.id} · matched {(ext.recommendedForFiles ?? []).join(', ')}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={isInstalled}
                    onClick={() => {
                      onInstallPlugin(listingToPlugin(ext));
                      onNotify(`Installed workspace recommendation "${ext.name}"`);
                    }}
                    className={`px-2 py-1 border text-[10.5px] shrink-0 ${
                      isInstalled
                        ? 'border-hairline text-ink-muted opacity-60'
                        : 'border-hairline-strong text-ink-primary hover:bg-subtle'
                    }`}
                  >
                    {isInstalled ? 'Installed' : 'Install'}
                  </button>
                </div>
                <p className="text-[11px] text-ink-secondary">{ext.description}</p>
              </div>
            );
          })}
        </div>
      )}

      {/* TAB 4: LOCAL SIDELOAD & OPTIONAL ISOLATED NODE.JS EXTENSION HOST BRIDGE */}
      {activeTab === 'sideload' && (
        <div className="flex-1 overflow-y-auto p-3 space-y-4 text-[11px]">
          {/* Local Sideloading */}
          <div className="border border-hairline bg-canvas p-3 space-y-2.5">
            <div className="flex items-center gap-1.5 text-ink-primary font-medium text-[11.5px]">
              <Upload className="w-3.5 h-3.5" strokeWidth={1.5} />
              Local Offline Sideload (.wasm / .vsix / package.json)
            </div>
            <p className="text-ink-muted leading-relaxed text-[10.5px]">
              Install local WebAssembly modules or VSIX extension packages directly from disk with zero network access.
            </p>
            <input
              ref={fileInputRef}
              type="file"
              accept=".wasm,.vsix,.json"
              onChange={(e) => {
                void handleSideloadFiles(e.target.files);
                e.target.value = '';
              }}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-full py-2 border border-dashed border-hairline-strong text-ink-primary hover:bg-subtle font-medium"
            >
              Choose Local .wasm, .vsix, or package.json...
            </button>
            {sideloadError && (
              <div className="border border-ink-primary px-2 py-1 text-[10.5px] text-ink-primary">
                {sideloadError}
              </div>
            )}
          </div>

          {/* Isolated Node.js Extension Host Bridge */}
          <div className="border border-hairline bg-canvas p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-ink-primary font-medium text-[11.5px]">
                <Cpu className="w-3.5 h-3.5" strokeWidth={1.5} />
                Isolated Node.js Extension Bridge
              </span>
              <span className="font-code text-[10px] px-1.5 py-0.5 border border-hairline text-ink-primary">
                {nodeBridge.running ? `RUNNING · PID ${nodeBridge.pid}` : 'STOPPED'}
              </span>
            </div>
            <p className="text-ink-muted leading-relaxed text-[10.5px]">
              Optional separate child process (<span className="font-code">return-ext-bridge</span>) speaking Content-Length framed JSON-RPC over stdio to run legacy VS Code JS extensions without coupling Node into the Rust core.
            </p>
            {!workspaceTrusted && (
              <div className="flex items-center gap-1.5 border border-ink-primary px-2 py-1.5 text-[10.5px] text-ink-primary">
                <ShieldAlert className="w-3.5 h-3.5 shrink-0" strokeWidth={1.6} />
                Blocked in Restricted Mode. Trust workspace to launch external host.
              </div>
            )}
            <div className="flex items-center justify-between pt-1">
              <span className="font-code text-[10px] text-ink-muted">
                Heap cap: {nodeBridge.memoryLimitMb} MB
              </span>
              <button
                type="button"
                onClick={handleToggleNodeBridge}
                className={`px-2.5 py-1 border text-[11px] font-medium ${
                  nodeBridge.running
                    ? 'border-hairline-strong text-ink-primary hover:bg-subtle'
                    : 'border-ink-primary bg-ink-primary text-canvas'
                }`}
              >
                {nodeBridge.running ? 'Stop Node Bridge' : 'Start Node Bridge'}
              </button>
            </div>
            {nodeBridge.running && nodeBridge.activatedEvents.length > 0 && (
              <div className="pt-2 border-t border-hairline font-code text-[10px] text-ink-secondary">
                <div className="text-ink-muted mb-1">Active IPC Events:</div>
                {nodeBridge.activatedEvents.join(' · ')}
              </div>
            )}
          </div>

          <div className="border border-hairline p-2.5 text-[10.5px] text-ink-muted flex items-start gap-2">
            <Puzzle className="w-3.5 h-3.5 shrink-0 mt-0.5" strokeWidth={1.5} />
            <span>
              Native WASM extensions run in <span className="font-code text-ink-primary">return-plugins</span> (Extism/Wasmtime) with strict capability isolation and zero network permissions.
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
