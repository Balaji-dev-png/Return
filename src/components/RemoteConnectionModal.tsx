import React, { useMemo, useState } from 'react';
import { ArrowRightLeft, HardDrive, Plus, Server, Terminal, Unplug, X } from 'lucide-react';
import { RemoteTargetState, SshHostConfigItem, WslDistroItem } from '../types/editor';
import { parseSshConfigText, translateWinWslPath } from '../engine/phase9Engine';

interface RemoteConnectionModalProps {
  open: boolean;
  activeTarget: RemoteTargetState;
  sshHosts: SshHostConfigItem[];
  wslDistros: WslDistroItem[];
  onClose: () => void;
  onConnectLocal: () => void;
  onConnectSsh: (host: SshHostConfigItem) => void;
  onConnectWsl: (distro: WslDistroItem) => void;
  onAddSshHosts: (hosts: SshHostConfigItem[]) => void;
  onRemoveSshHost: (alias: string) => void;
}

export const RemoteConnectionModal: React.FC<RemoteConnectionModalProps> = ({
  open,
  activeTarget,
  sshHosts,
  wslDistros,
  onClose,
  onConnectLocal,
  onConnectSsh,
  onConnectWsl,
  onAddSshHosts,
  onRemoveSshHost,
}) => {
  const [tab, setTab] = useState<'ssh' | 'wsl'>('ssh');
  const [sshConfigPaste, setSshConfigPaste] = useState('');
  const [alias, setAlias] = useState('');
  const [hostName, setHostName] = useState('');
  const [user, setUser] = useState('dev');
  const [port, setPort] = useState('22');
  const [remotePath, setRemotePath] = useState('/home/dev/workspace');
  const [pathInput, setPathInput] = useState('C:\\Users\\dev\\projects\\return\\src\\main.rs');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const translated = useMemo(() => translateWinWslPath(pathInput), [pathInput]);

  if (!open) return null;

  const handleAddHost = (e: React.FormEvent) => {
    e.preventDefault();
    if (!alias.trim() || !hostName.trim()) return;
    const parsedPort = Number.parseInt(port, 10);
    onAddSshHosts([
      {
        alias: alias.trim(),
        hostName: hostName.trim(),
        user: user.trim() || 'dev',
        port: Number.isNaN(parsedPort) ? 22 : parsedPort,
        remotePath: remotePath.trim() || '/home/dev/workspace',
      },
    ]);
    setAlias('');
    setHostName('');
    setStatusMessage(`Added SSH host "${alias.trim()}".`);
  };

  const handleImportSshConfig = () => {
    const parsed = parseSshConfigText(sshConfigPaste);
    if (parsed.length === 0) {
      setStatusMessage('No valid Host entries found in SSH config snippet.');
      return;
    }
    onAddSshHosts(parsed);
    setSshConfigPaste('');
    setStatusMessage(`Imported ${parsed.length} host(s) from ~/.ssh/config.`);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Remote SSH and Windows WSL Connection Manager"
    >
      <div className="w-full max-w-2xl max-h-[85vh] flex flex-col border border-neutral-400 dark:border-neutral-700 bg-white dark:bg-[#0A0A0A] text-neutral-900 dark:text-neutral-100">
        {/* Header */}
        <div className="px-4 py-3 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold tracking-tight">Remote Workspaces · SSH &amp; Windows WSL</h2>
            <p className="text-[11px] text-neutral-500">
              Active Target: <span className="font-mono text-neutral-900 dark:text-neutral-100">{activeTarget.label}</span> — {activeTarget.detail}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {activeTarget.kind !== 'local' && (
              <button
                type="button"
                onClick={onConnectLocal}
                className="px-2.5 py-1 border border-neutral-400 dark:border-neutral-700 text-[11px] flex items-center gap-1 hover:bg-neutral-100 dark:hover:bg-neutral-900"
              >
                <Unplug className="w-3 h-3" />
                Return to Local
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Remote Manager"
              className="p-1 border border-transparent hover:border-neutral-400 dark:hover:border-neutral-700"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Mode Tabs */}
        <div className="flex border-b border-neutral-200 dark:border-neutral-800 text-xs">
          <button
            type="button"
            onClick={() => setTab('ssh')}
            className={`px-4 py-2 border-r border-neutral-200 dark:border-neutral-800 flex items-center gap-1.5 ${
              tab === 'ssh'
                ? 'bg-neutral-900 dark:bg-neutral-100 text-white dark:text-black font-medium'
                : 'text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100'
            }`}
          >
            <Server className="w-3.5 h-3.5" />
            Remote SSH ({sshHosts.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('wsl')}
            className={`px-4 py-2 border-r border-neutral-200 dark:border-neutral-800 flex items-center gap-1.5 ${
              tab === 'wsl'
                ? 'bg-neutral-900 dark:bg-neutral-100 text-white dark:text-black font-medium'
                : 'text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100'
            }`}
          >
            <Terminal className="w-3.5 h-3.5" />
            Windows WSL ({wslDistros.length})
          </button>
          <button
            type="button"
            onClick={onConnectLocal}
            className={`px-4 py-2 flex items-center gap-1.5 ml-auto text-[11px] ${
              activeTarget.kind === 'local'
                ? 'font-semibold text-neutral-900 dark:text-neutral-100'
                : 'text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100'
            }`}
          >
            <HardDrive className="w-3.5 h-3.5" />
            Local Workspace
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {statusMessage && (
            <div className="px-3 py-1.5 border border-neutral-400 dark:border-neutral-700 text-[11px] font-mono bg-neutral-50 dark:bg-neutral-900">
              {statusMessage}
            </div>
          )}

          {tab === 'ssh' ? (
            <>
              <div className="space-y-2">
                <div className="text-[11px] uppercase tracking-wider text-neutral-500 font-medium">
                  Configured SSH Hosts (return-remote)
                </div>
                {sshHosts.map((host) => {
                  const isConnected = activeTarget.kind === 'ssh' && activeTarget.sshAlias === host.alias;
                  return (
                    <div
                      key={host.alias}
                      className="p-3 border border-neutral-300 dark:border-neutral-800 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold flex items-center gap-2">
                          <span>{host.alias}</span>
                          {isConnected && (
                            <span className="text-[10px] font-mono px-1.5 py-0.5 border border-neutral-900 dark:border-neutral-100 uppercase">
                              Connected
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] font-mono text-neutral-500 truncate">
                          ssh://{host.user}@{host.hostName}:{host.port}{host.remotePath}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onConnectSsh(host)}
                          className="px-2.5 py-1 border border-neutral-900 dark:border-neutral-100 text-[11px] hover:bg-neutral-900 hover:text-white dark:hover:bg-neutral-100 dark:hover:text-black transition-colors duration-100"
                        >
                          {isConnected ? 'Reconnect' : 'Connect'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveSshHost(host.alias)}
                          className="px-2 py-1 border border-neutral-300 dark:border-neutral-800 text-[11px] text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Add Host Form */}
              <form onSubmit={handleAddHost} className="p-3 border border-neutral-300 dark:border-neutral-800 space-y-2">
                <div className="text-[11px] uppercase tracking-wider text-neutral-500 font-medium flex items-center gap-1">
                  <Plus className="w-3 h-3" /> Add SSH Target
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  <input
                    value={alias}
                    onChange={(e) => setAlias(e.target.value)}
                    placeholder="Alias (e.g. prod)"
                    className="px-2 py-1 border border-neutral-300 dark:border-neutral-800 bg-transparent font-mono text-[11px]"
                  />
                  <input
                    value={hostName}
                    onChange={(e) => setHostName(e.target.value)}
                    placeholder="Host / IP"
                    className="px-2 py-1 border border-neutral-300 dark:border-neutral-800 bg-transparent font-mono text-[11px]"
                  />
                  <input
                    value={user}
                    onChange={(e) => setUser(e.target.value)}
                    placeholder="User"
                    className="px-2 py-1 border border-neutral-300 dark:border-neutral-800 bg-transparent font-mono text-[11px]"
                  />
                  <input
                    value={port}
                    onChange={(e) => setPort(e.target.value)}
                    placeholder="Port"
                    className="px-2 py-1 border border-neutral-300 dark:border-neutral-800 bg-transparent font-mono text-[11px]"
                  />
                </div>
                <div className="flex gap-2">
                  <input
                    value={remotePath}
                    onChange={(e) => setRemotePath(e.target.value)}
                    placeholder="Remote workspace path"
                    className="flex-1 px-2 py-1 border border-neutral-300 dark:border-neutral-800 bg-transparent font-mono text-[11px]"
                  />
                  <button
                    type="submit"
                    className="px-3 py-1 border border-neutral-900 dark:border-neutral-100 bg-neutral-900 dark:bg-neutral-100 text-white dark:text-black text-[11px]"
                  >
                    Save Host
                  </button>
                </div>
              </form>

              {/* Paste ~/.ssh/config */}
              <div className="p-3 border border-neutral-300 dark:border-neutral-800 space-y-2">
                <div className="text-[11px] uppercase tracking-wider text-neutral-500 font-medium">
                  Import from ~/.ssh/config
                </div>
                <textarea
                  value={sshConfigPaste}
                  onChange={(e) => setSshConfigPaste(e.target.value)}
                  rows={3}
                  placeholder={'Host staging\n  HostName 10.0.8.40\n  User ubuntu\n  Port 22'}
                  className="w-full p-2 border border-neutral-300 dark:border-neutral-800 bg-transparent font-mono text-[11px]"
                />
                <button
                  type="button"
                  onClick={handleImportSshConfig}
                  className="px-3 py-1 border border-neutral-400 dark:border-neutral-700 text-[11px] hover:bg-neutral-100 dark:hover:bg-neutral-900"
                >
                  Parse &amp; Import SSH Config
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="space-y-2">
                <div className="text-[11px] uppercase tracking-wider text-neutral-500 font-medium">
                  Detected Windows WSL Distributions (`wsl --list --verbose`)
                </div>
                {wslDistros.map((distro) => {
                  const isConnected = activeTarget.kind === 'wsl' && activeTarget.wslDistro === distro.name;
                  return (
                    <div
                      key={distro.name}
                      className="p-3 border border-neutral-300 dark:border-neutral-800 flex items-center justify-between gap-3"
                    >
                      <div>
                        <div className="text-xs font-semibold flex items-center gap-2">
                          <span>{distro.name}</span>
                          <span className="text-[10px] font-mono text-neutral-500">
                            WSL {distro.wslVersion} · {distro.state}
                          </span>
                          {distro.isDefault && (
                            <span className="text-[10px] font-mono px-1 border border-neutral-400 dark:border-neutral-700">
                              DEFAULT
                            </span>
                          )}
                          {isConnected && (
                            <span className="text-[10px] font-mono px-1.5 py-0.5 border border-neutral-900 dark:border-neutral-100 uppercase">
                              Connected
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] font-mono text-neutral-500">
                          wsl://{distro.name}{distro.defaultPath}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onConnectWsl(distro)}
                        className="px-2.5 py-1 border border-neutral-900 dark:border-neutral-100 text-[11px] hover:bg-neutral-900 hover:text-white dark:hover:bg-neutral-100 dark:hover:text-black transition-colors duration-100"
                      >
                        {isConnected ? 'Reconnect WSL' : 'Open WSL Folder'}
                      </button>
                    </div>
                  );
                })}
              </div>

              {/* Live Windows <-> WSL Path Translator */}
              <div className="p-3 border border-neutral-300 dark:border-neutral-800 space-y-2">
                <div className="text-[11px] uppercase tracking-wider text-neutral-500 font-medium flex items-center gap-1.5">
                  <ArrowRightLeft className="w-3 h-3" /> Windows ↔ WSL Path Translator (`return-remote`)
                </div>
                <input
                  value={pathInput}
                  onChange={(e) => setPathInput(e.target.value)}
                  placeholder="Enter C:\path or /mnt/c/path..."
                  className="w-full px-2.5 py-1.5 border border-neutral-300 dark:border-neutral-800 bg-transparent font-mono text-[11px]"
                />
                <div className="px-2.5 py-1.5 border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 font-mono text-[11px] flex items-center justify-between gap-2">
                  <span className="text-neutral-500 uppercase text-[10px]">{translated.direction}</span>
                  <span className="truncate">{translated.output}</span>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
