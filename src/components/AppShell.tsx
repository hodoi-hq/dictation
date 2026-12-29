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
  SunIcon,
  UserCircleIcon,
  XMarkIcon,
} from './icons';

export interface RecentVault {
  folderPath: string;
  displayName: string;
  lastUsed: string;
  totalItems?: number;
  completedItems?: number;
}

interface AppShellProps {
  session: HodoiSession | null;
  pendingCount: number;
  vaults: RecentVault[];
  activeMetadata: VaultMetadata | null;
  onSelectVault: (vault: RecentVault) => void;
  activeView: string;
  onManageVaults: () => void;
  onGuides: () => void;
  onSettings: () => void;
  onAccount: () => void;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  focusMode: boolean;
  onToggleFocusMode: () => void;
  lockViewport?: boolean;
  children: React.ReactNode;
}

const BrandMark = () => (
  <svg
    className="w-5 h-5 text-brand-accent shrink-0"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.2"
    strokeLinecap="round"
    aria-hidden="true"
  >
    <line x1="12" y1="3" x2="12" y2="21" />
    <line x1="3" y1="12" x2="21" y2="12" />
    <line x1="5.6" y1="5.6" x2="18.4" y2="18.4" />
    <line x1="18.4" y1="5.6" x2="5.6" y2="18.4" />
  </svg>
);

const AppShell: React.FC<AppShellProps> = ({
  session,
  pendingCount,
  vaults,
  activeMetadata,
  onSelectVault,
  activeView,
  onManageVaults,
  onGuides,
  onSettings,
  onAccount,
  theme,
  onToggleTheme,
  focusMode,
  onToggleFocusMode,
  lockViewport = false,
  children,
}) => {
  const { t } = useI18n();
  const [mobileOpen, setMobileOpen] = useState(false);

  const ThemeToggleButton = (
    <button
      type="button"
      onClick={onToggleTheme}
      className="w-8 h-8 rounded-full glass-well flex items-center justify-center text-brand-text-dim hover:text-brand-text hover:scale-105 transition-all shrink-0"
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
    if (vault.totalItems !== undefined) {
      return { completed: vault.completedItems ?? 0, total: vault.totalItems };
    }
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
    `w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[13.5px] transition-all border ${
      active
        ? 'glass-pill text-brand-text font-semibold'
        : 'border-transparent text-brand-text-dim hover:text-brand-text hover:bg-white/[0.06]'
    }`;

  return (
    <div className="h-screen w-screen overflow-hidden flex bg-brand-primary text-brand-text studio-backdrop">
      {mobileOpen && !focusMode && (
        <div
          className="fixed inset-0 z-40 bg-black/45 backdrop-blur-xs lg:hidden"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside className={`${asideClass} w-64 shrink-0 flex-col glass-sidebar border-r lg:static`}>
        <div className="flex items-center justify-between gap-2 px-4 pt-5 pb-4">
          <div className="flex items-center gap-2 min-w-0">
            <BrandMark />
            <span className="text-[15px] font-bold text-brand-text tracking-tight">HODOI</span>
            <span className="rounded-full glass-well px-2 py-0.5 font-mono text-[9.5px] font-semibold uppercase tracking-wider text-brand-text-dim">
              Dictation
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {ThemeToggleButton}
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="lg:hidden p-1.5 rounded-full text-brand-text-dim hover:text-brand-text hover:bg-white/[0.06]"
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
                  <span className="min-w-[1.25rem] rounded-full bg-brand-accent/15 px-1.5 py-0.5 text-center text-[10px] font-semibold text-brand-accent tabular-nums">
                    {pendingCount}
                  </span>
                ) : session ? (
                  <span className="w-2 h-2 rounded-full bg-brand-success" aria-label={t('nav.connected')} />
                ) : (
                  <span className="rounded-full glass-well px-2 py-0.5 text-[10px] font-medium text-brand-text-dim">
                    {t('nav.guest')}
                  </span>
                )}
              </span>
            </button>
          </div>

          <div className="border-t border-white/[0.06] pt-4">
            <div className="flex items-center justify-between px-2.5 mb-2">
              <h2 className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-brand-text-dim">
                {t('nav.yourVaults')}
              </h2>
              <span className="text-[11px] font-mono text-brand-text-dim tabular-nums">{vaults.length}</span>
            </div>
            <div className="space-y-1">
              {vaults.length === 0 && (
                <p className="px-2.5 py-2 text-xs text-brand-text-dim">{t('nav.noVaultsYet')}</p>
              )}
              {vaults.map((vault) => {
                const counts = getCounts(vault);
                const isActive = activeView === 'vault_panel' && activeMetadata?.folder_path === vault.folderPath;
                return (
                  <button
                    key={vault.folderPath}
                    type="button"
                    onClick={() => {
                      onSelectVault(vault);
                      setMobileOpen(false);
                    }}
                    title={vault.folderPath}
                    className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left text-sm transition-all border ${
                      isActive
                        ? 'glass-pill text-brand-text font-semibold'
                        : 'border-transparent text-brand-text-dim hover:text-brand-text hover:bg-white/[0.06]'
                    }`}
                  >
                    <span
                      className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                        isActive ? 'bg-brand-accent/15 text-brand-accent' : 'glass-well text-brand-text-dim'
                      }`}
                    >
                      <FolderOpenIcon className="w-3.5 h-3.5" />
                    </span>
                    <span className="flex-1 min-w-0 flex items-center gap-1.5">
                      {activeMetadata?.folder_path === vault.folderPath && (
                        <span className="w-1.5 h-1.5 rounded-full bg-brand-success shrink-0" />
                      )}
                      <span className="truncate text-[13px]">{vault.displayName}</span>
                    </span>
                    <span className="shrink-0 text-[11px] font-mono text-brand-text-dim tabular-nums">
                      {counts.completed}/{counts.total}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </nav>

        <div className="p-3 border-t border-white/[0.06]">
          <button
            type="button"
            onClick={() => {
              onAccount();
              setMobileOpen(false);
            }}
            className="w-full flex items-center gap-2.5 rounded-xl glass-card glass-card-hover px-3 py-2.5 text-left"
          >
            <span className="w-8 h-8 rounded-full glass-well flex items-center justify-center shrink-0 text-brand-text">
              {session ? (
                <span className="text-xs font-bold">{session.displayName.slice(0, 1).toUpperCase()}</span>
              ) : (
                <UserCircleIcon className="w-4 h-4 text-brand-text-dim" />
              )}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-semibold text-brand-text">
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
        <div className="lg:hidden flex items-center gap-2 px-4 py-3 border-b glass-sidebar shrink-0">
          {!focusMode && (
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="p-1.5 rounded-full text-brand-text-dim hover:text-brand-text hover:bg-white/[0.06]"
              aria-label={t('nav.openNavigation')}
            >
              <Bars3Icon className="w-5 h-5" />
            </button>
          )}
          <BrandMark />
          <span className="text-sm font-semibold text-brand-text tracking-tight">HODOI Dictation</span>
          <div className="ml-auto">{ThemeToggleButton}</div>
        </div>

        {focusMode && (
          <div className="hidden lg:flex items-center justify-between px-5 py-2 border-b glass-sidebar shrink-0">
            <button
              type="button"
              onClick={onToggleFocusMode}
              className="px-3 py-1.5 rounded-xl glass-well text-xs font-medium text-brand-text-dim hover:text-brand-text transition-colors"
            >
              {t('nav.showSidebar')}
            </button>
            {ThemeToggleButton}
          </div>
        )}

        <main
          className={`flex-1 min-w-0 h-full px-5 sm:px-7 lg:px-8 ${
            lockViewport
              ? 'overflow-y-auto lg:overflow-hidden py-4'
              : 'overflow-y-auto py-6'
          }`}
        >
          {children}
        </main>
      </div>
    </div>
  );
};

export default AppShell;
