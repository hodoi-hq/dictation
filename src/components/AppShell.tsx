import React, { useEffect, useState } from 'react';
import type { VaultMetadata } from '../types';
import type { HodoiSession } from '../services/hodoiAuth';
import { VaultService } from '../services/vaultService';
import { useI18n } from '../i18n';
import {
  Bars3Icon,
  BookOpenIcon,
  Cog6ToothIcon,
  FolderOpenIcon,
  MoonIcon,
  PlusIcon,
  SunIcon,
  UserCircleIcon,
  XMarkIcon,
} from './icons';

export interface RecentVault {
  folderPath: string;
  displayName: string;
  lastUsed: string;
}

interface AppShellProps {
  session: HodoiSession | null;
  pendingCount: number;
  vaults: RecentVault[];
  activeMetadata: VaultMetadata | null;
  onSelectVault: (vault: RecentVault) => void;
  onOpenFolder: () => void;
  activeView: string;
  onManageVaults: () => void;
  onGuides: () => void;
  onSettings: () => void;
  onAccount: () => void;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  focusMode: boolean;
  onToggleFocusMode: () => void;
  children: React.ReactNode;
}

const AppShell: React.FC<AppShellProps> = ({
  session,
  pendingCount,
  vaults,
  activeMetadata,
  onSelectVault,
  onOpenFolder,
  activeView,
  onManageVaults,
  onGuides,
  onSettings,
  onAccount,
  theme,
  onToggleTheme,
  focusMode,
  onToggleFocusMode,
  children,
}) => {
  const { t } = useI18n();
  const [mobileOpen, setMobileOpen] = useState(false);

  const ThemeToggleButton = (
    <button
      type="button"
      onClick={onToggleTheme}
      className="p-1.5 rounded-full border border-white/[0.08] bg-white/[0.04] text-brand-text-dim hover:text-white hover:bg-white/[0.08] transition-colors shrink-0"
      title={theme === 'dark' ? t('theme.switchToLight') : t('theme.switchToDark')}
      aria-label={theme === 'dark' ? t('theme.switchToLight') : t('theme.switchToDark')}
    >
      {theme === 'dark' ? <SunIcon className="w-4 h-4" /> : <MoonIcon className="w-4 h-4" />}
    </button>
  );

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

  const navItemClass = (active: boolean) =>
    `w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm transition-colors ${
      active
        ? 'bg-white/[0.10] text-white font-semibold'
        : 'text-brand-text-dim hover:text-white hover:bg-white/[0.06]'
    }`;

  return (
    <div className="h-screen w-screen overflow-hidden flex bg-brand-primary text-brand-text">
      {mobileOpen && !focusMode && (
        <div
          className="fixed inset-0 z-40 bg-black/60 lg:hidden"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside className={`${asideClass} w-64 shrink-0 flex-col bg-[#050507] border-r border-white/[0.06] lg:static`}>
        <div className="flex items-center justify-between gap-2 px-4 py-5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-2xl bg-white text-black flex items-center justify-center font-black text-sm shrink-0">
              H
            </div>
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-base font-bold text-white tracking-tight">HODOI</span>
              <span className="rounded-full bg-white/[0.06] border border-white/[0.08] px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-brand-text-dim">
                Dictation
              </span>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {ThemeToggleButton}
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="lg:hidden p-1.5 rounded-full text-brand-text-dim hover:text-white hover:bg-white/[0.06]"
              aria-label={t('nav.closeNavigation')}
            >
              <XMarkIcon className="w-4 h-4" />
            </button>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 pb-3 space-y-5">
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => {
                onManageVaults();
                setMobileOpen(false);
              }}
              className={navItemClass(activeView === 'vault_library')}
            >
              <FolderOpenIcon className="w-4 h-4 shrink-0" />
              {t('nav.manageVaults')}
            </button>
            <button
              type="button"
              onClick={() => {
                onGuides();
                setMobileOpen(false);
              }}
              className={navItemClass(activeView === 'guides')}
            >
              <BookOpenIcon className="w-4 h-4 shrink-0" />
              {t('nav.guides')}
            </button>
            <button
              type="button"
              onClick={() => {
                onSettings();
                setMobileOpen(false);
              }}
              className={navItemClass(activeView === 'settings')}
            >
              <Cog6ToothIcon className="w-4 h-4 shrink-0" />
              {t('nav.settings')}
            </button>
            <button
              type="button"
              onClick={() => {
                onAccount();
                setMobileOpen(false);
              }}
              className={navItemClass(activeView === 'account')}
            >
              <UserCircleIcon className="w-4 h-4 shrink-0" />
              {t('nav.account')}
              <span className="ml-auto flex items-center">
                {pendingCount > 0 ? (
                  <span className="min-w-[1.25rem] rounded-full bg-brand-accent/20 px-1.5 py-0.5 text-center text-[10px] font-semibold text-brand-accent tabular-nums">
                    {pendingCount}
                  </span>
                ) : session ? (
                  <span className="w-1.5 h-1.5 rounded-full bg-brand-success" aria-label={t('nav.connected')} />
                ) : (
                  <span className="rounded-full bg-white/[0.06] px-1.5 py-0.5 text-[10px] font-medium text-brand-text-dim">
                    {t('nav.guest')}
                  </span>
                )}
              </span>
            </button>
          </div>

          <div className="border-t border-white/[0.06] pt-4">
            <div className="flex items-center justify-between px-2 mb-2">
              <h2 className="text-[10px] font-semibold uppercase tracking-[0.16em] text-brand-text-dim">
                {t('nav.yourVaults')}
              </h2>
              <span className="text-[10px] text-brand-text-dim tabular-nums">{vaults.length}</span>
            </div>
            <div className="space-y-1">
              {vaults.length === 0 && (
                <p className="px-2 py-2 text-xs text-brand-text-dim">{t('nav.noVaultsYet')}</p>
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
                    className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left text-sm transition-colors border ${
                      isActive
                        ? 'bg-white/[0.08] border-white/[0.08] text-white'
                        : 'border-transparent text-brand-text-dim hover:text-white hover:bg-white/[0.05]'
                    }`}
                  >
                    <span
                      className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                        isActive ? 'bg-white/[0.08] text-white' : 'bg-white/[0.04] text-brand-text-dim'
                      }`}
                    >
                      <FolderOpenIcon className="w-3.5 h-3.5" />
                    </span>
                    <span className="flex-1 min-w-0 flex items-center gap-1.5">
                      {isActive && <span className="w-1.5 h-1.5 rounded-full bg-brand-success shrink-0" />}
                      <span className="truncate text-[13px]">{vault.displayName}</span>
                    </span>
                    <span className="shrink-0 text-[10px] font-mono text-brand-text-dim tabular-nums">
                      {counts.completed}/{counts.total}
                    </span>
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => {
                onOpenFolder();
                setMobileOpen(false);
              }}
              className="mt-2 w-full flex items-center gap-2 px-2.5 py-2 rounded-xl border border-white/[0.08] bg-white/[0.03] text-xs text-brand-text-dim hover:text-white hover:bg-white/[0.06] transition-colors"
            >
              <PlusIcon className="w-3.5 h-3.5" />
              {t('nav.openFolder')}
            </button>
          </div>
        </nav>

        <div className="p-3 border-t border-white/[0.06]">
          <button
            type="button"
            onClick={() => {
              onAccount();
              setMobileOpen(false);
            }}
            className="w-full flex items-center gap-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.07] border border-white/[0.06] px-3 py-2.5 text-left transition-colors"
          >
            <span className="w-8 h-8 rounded-full bg-white/[0.08] border border-white/[0.08] flex items-center justify-center shrink-0 text-white">
              {session ? (
                <span className="text-xs font-bold">{session.displayName.slice(0, 1).toUpperCase()}</span>
              ) : (
                <UserCircleIcon className="w-4 h-4" />
              )}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold text-white">
                {session ? session.displayName : t('nav.localGuest')}
              </span>
              <span className="block truncate text-[11px] text-brand-text-dim">
                {session
                  ? session.mode === 'connect'
                    ? t('nav.connected')
                    : t('nav.localRehearsal')
                  : t('nav.linkHodoiAccount')}
              </span>
            </span>
          </button>
        </div>
      </aside>

      <div className="flex-1 min-w-0 h-full overflow-hidden flex flex-col">
        <div className="lg:hidden flex items-center gap-2 px-4 py-3 border-b border-white/[0.06] bg-[#050507] shrink-0">
          {!focusMode && (
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="p-1.5 rounded-full text-brand-text-dim hover:text-white hover:bg-white/[0.06]"
              aria-label={t('nav.openNavigation')}
            >
              <Bars3Icon className="w-5 h-5" />
            </button>
          )}
          <span className="text-sm font-semibold text-white tracking-tight">HODOI Dictation</span>
          <div className="ml-auto">{ThemeToggleButton}</div>
        </div>

        {focusMode && (
          <div className="hidden lg:flex items-center justify-between px-4 py-2 border-b border-white/[0.06] bg-[#050507]/70 shrink-0">
            <button
              type="button"
              onClick={onToggleFocusMode}
              className="px-3 py-1.5 rounded-full border border-white/[0.08] bg-white/[0.04] text-xs text-brand-text-dim hover:text-white hover:bg-white/[0.08] transition-colors"
            >
              {t('nav.showSidebar')}
            </button>
            {ThemeToggleButton}
          </div>
        )}

        <main className="flex-1 min-w-0 h-full overflow-y-auto studio-backdrop px-5 sm:px-7 lg:px-9 py-6">
          {children}
        </main>
      </div>
    </div>
  );
};

export default AppShell;
