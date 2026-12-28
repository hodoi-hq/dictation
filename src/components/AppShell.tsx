import React, { useEffect, useState } from 'react';
import type { VaultMetadata } from '../types';
import type { HodoiSession } from '../services/hodoiAuth';
import { VaultService } from '../services/vaultService';
import { HodoiAccountBar } from './HodoiGate';
import { Bars3Icon, FolderOpenIcon, PlusIcon, XMarkIcon } from './icons';

export interface RecentVault {
  folderPath: string;
  displayName: string;
  lastUsed: string;
}

interface AppShellProps {
  session: HodoiSession;
  pendingCount: number;
  onSynced: () => void;
  onSignOut: () => void;
  vaults: RecentVault[];
  activeMetadata: VaultMetadata | null;
  onSelectVault: (vault: RecentVault) => void;
  onOpenFolder: () => void;
  activeView: string;
  onManageVaults: () => void;
  focusMode: boolean;
  onToggleFocusMode: () => void;
  children: React.ReactNode;
}

const AppShell: React.FC<AppShellProps> = ({
  session,
  pendingCount,
  onSynced,
  onSignOut,
  vaults,
  activeMetadata,
  onSelectVault,
  onOpenFolder,
  activeView,
  onManageVaults,
  focusMode,
  onToggleFocusMode,
  children,
}) => {
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    if (focusMode) setMobileOpen(false);
  }, [focusMode]);

  const getCounts = (vault: RecentVault) => {
    const metadata = activeMetadata?.folder_path === vault.folderPath
      ? activeMetadata
      : VaultService.loadVaultMetadataFromStorage(vault.folderPath);
    if (!metadata) return { completed: 0, total: 0 };
    return {
      completed: metadata.items.filter(item => item.status === 'completed').length,
      total: metadata.items.length,
    };
  };

  const asideClass = focusMode
    ? 'hidden'
    : mobileOpen
      ? 'fixed inset-y-0 left-0 z-50 flex'
      : 'hidden lg:flex';

  return (
    <div className="h-screen w-screen overflow-hidden flex bg-brand-primary text-brand-text">
      {mobileOpen && !focusMode && (
        <div
          className="fixed inset-0 z-40 bg-black/60 lg:hidden"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside className={`${asideClass} w-64 shrink-0 flex-col border-r border-white/10 bg-[#0D1424] lg:static`}>
        <div className="flex items-center justify-between gap-2 px-4 py-4 border-b border-white/10">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-brand-accent/15 border border-brand-accent/30 flex items-center justify-center text-brand-accent font-black shrink-0">
              H
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-white tracking-tight truncate">HODOI Dictation</p>
              <p className="text-[10px] text-brand-text-dim uppercase tracking-wider">Local studio</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="lg:hidden p-1.5 rounded-lg text-brand-text-dim hover:text-white hover:bg-white/5"
            aria-label="Close navigation"
          >
            <XMarkIcon className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto p-3 space-y-4">
          <div>
            <div className="flex items-center justify-between px-1 mb-2">
              <h2 className="text-[11px] font-semibold uppercase tracking-wider text-brand-text-dim">Vaults</h2>
              <span className="text-[10px] text-brand-text-dim tabular-nums">{vaults.length}</span>
            </div>
            <div className="space-y-1">
              {vaults.length === 0 && (
                <p className="px-2 py-2 text-xs text-brand-text-dim">No vaults yet</p>
              )}
              {vaults.map((vault) => {
                const counts = getCounts(vault);
                const isActive = activeMetadata?.folder_path === vault.folderPath;
                return (
                  <button
                    key={vault.folderPath}
                    type="button"
                    onClick={() => {
                      onSelectVault(vault);
                      setMobileOpen(false);
                    }}
                    title={vault.folderPath}
                    className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-left text-sm transition-colors border ${
                      isActive
                        ? 'bg-brand-accent/10 border-brand-accent/30 text-white'
                        : 'border-transparent text-brand-text-dim hover:text-white hover:bg-white/5'
                    }`}
                  >
                    <FolderOpenIcon className={`w-4 h-4 shrink-0 ${isActive ? 'text-brand-accent' : ''}`} />
                    <span className="truncate flex-1 text-[13px]">{vault.displayName}</span>
                    <span className="shrink-0 text-[10px] font-mono text-brand-text-dim tabular-nums">
                      {counts.completed}/{counts.total}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1">
            <button
              type="button"
              onClick={() => {
                onOpenFolder();
                setMobileOpen(false);
              }}
              className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg border border-white/10 bg-white/[0.03] text-sm text-brand-text hover:border-brand-accent/40 hover:text-brand-accent transition-colors"
            >
              <PlusIcon className="w-4 h-4" />
              Open Folder
            </button>
            <button
              type="button"
              onClick={() => {
                onManageVaults();
                setMobileOpen(false);
              }}
              className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-lg border text-sm transition-colors ${
                activeView === 'vault_library'
                  ? 'bg-brand-accent/10 border-brand-accent/30 text-white'
                  : 'border-transparent text-brand-text-dim hover:text-white hover:bg-white/5'
              }`}
            >
              <FolderOpenIcon className={`w-4 h-4 ${activeView === 'vault_library' ? 'text-brand-accent' : ''}`} />
              Manage Vaults
            </button>
          </div>
        </nav>

        <div className="p-3 border-t border-white/10">
          <HodoiAccountBar
            session={session}
            pendingCount={pendingCount}
            onSynced={onSynced}
            onSignOut={onSignOut}
          />
        </div>
      </aside>

      <div className="flex-1 min-w-0 h-full overflow-hidden flex flex-col">
        <div className="lg:hidden flex items-center gap-2 px-4 py-3 border-b border-white/10 bg-[#0D1424] shrink-0">
          {!focusMode && (
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="p-1.5 rounded-lg text-brand-text-dim hover:text-white hover:bg-white/5"
              aria-label="Open navigation"
            >
              <Bars3Icon className="w-5 h-5" />
            </button>
          )}
          <span className="text-sm font-semibold text-white tracking-tight">HODOI Dictation</span>
        </div>

        {focusMode && (
          <div className="hidden lg:flex items-center px-4 py-2 border-b border-white/10 bg-[#0D1424]/60 shrink-0">
            <button
              type="button"
              onClick={onToggleFocusMode}
              className="px-2.5 py-1 rounded-lg border border-white/10 text-xs text-brand-text-dim hover:text-white hover:border-white/20 transition-colors"
            >
              Show Sidebar
            </button>
          </div>
        )}

        <main className="flex-1 min-w-0 h-full overflow-y-auto px-4 sm:px-6 lg:px-8 py-5">
          {children}
        </main>
      </div>
    </div>
  );
};

export default AppShell;
