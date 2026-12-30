import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { PracticeSet, VaultMetadata, VaultItem } from './types';
import VaultLibrary from './components/VaultLibrary';
import VaultPanel from './components/VaultPanel';
import VaultPracticeView from './components/VaultPracticeView';
import VaultListenView from './components/VaultListenView';
import CatHeatmap from './components/CatHeatmap';
import AppShell, { type RecentVault } from './components/AppShell';
import AccountView from './components/AccountView';
import GuidesView from './components/GuidesView';
import SettingsView from './components/SettingsView';
import { VaultService, type VaultHandle } from './services/vaultService';
import { loadSession, signOut, type HodoiSession } from './services/hodoiAuth';
import { clearActivityQueue, getPendingActivityCount } from './services/activitySync';
import { isTauri } from './services/runtime';
import {
  checkForAppUpdate,
  getDesktopAppVersion,
  type AppUpdateHandle,
  type UpdateDownloadProgress,
} from './services/updaterService';
import { useI18n } from './i18n';
import { ArrowDownTrayIcon, ArrowUpTrayIcon, SpinnerIcon, XMarkIcon } from './components/icons';

type AppView = 'onboarding' | 'vault_library' | 'vault_panel' | 'vault_practice' | 'vault_listen' | 'guides' | 'settings' | 'account';

const LANGUAGE_CHOICES = [
  { value: 'vi' as const, labelKey: 'lang.vietnamese' as const, subtitleKey: 'lang.vietnameseSubtitle' as const },
  { value: 'en' as const, labelKey: 'lang.english' as const, subtitleKey: 'lang.englishSubtitle' as const },
  { value: 'zh' as const, labelKey: 'lang.chinese' as const, subtitleKey: 'lang.chineseSubtitle' as const },
];

const getInitialView = (): AppView => {
  if (typeof window === 'undefined') return 'onboarding';
  const hasRecentVaults = VaultService.getRecentVaults().length > 0;
  if (!hasRecentVaults) return 'onboarding';
  return isTauri() ? 'vault_panel' : 'vault_library';
};

const App: React.FC = () => {
  const { hasSelectedLang, lang, setLang, t } = useI18n();
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      return localStorage.getItem('dictation-theme') === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });
  const [view, setView] = useState<AppView>(getInitialView);
  const [practiceSet, setPracticeSet] = useState<PracticeSet | null>(null);
  const [mediaUrl, setMediaUrl] = useState<string | null>(null);
  const [youtubeUrl, setYoutubeUrl] = useState<string>('');
  const [heatmapKey, setHeatmapKey] = useState(0);
  const [onboardingBusy, setOnboardingBusy] = useState(false);
  const [onboardingImporting, setOnboardingImporting] = useState(false);
  const [onboardingError, setOnboardingError] = useState<string | null>(null);
  const [onboardingName, setOnboardingName] = useState('');
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('dictation-sidebarCollapsed') === 'true';
    } catch {
      return false;
    }
  });
  const toggleSidebar = useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('dictation-sidebarCollapsed', String(next));
      } catch {
        // Ignore storage failures.
      }
      return next;
    });
  }, []);
  const [practiceStartFresh, setPracticeStartFresh] = useState(false);
  const autoOpenedRef = useRef(false);

  const [managedVaults, setManagedVaults] = useState<RecentVault[]>([]);
  const [vaultsDir, setVaultsDir] = useState<string | null>(null);
  const [vaultMetadata, setVaultMetadata] = useState<VaultMetadata | null>(null);
  const [vaultItem, setVaultItem] = useState<VaultItem | null>(null);
  const [vaultHandle, setVaultHandle] = useState<VaultHandle | null>(null);
  const mediaUrlRef = useRef<string | null>(null);
  const vaultSelectReqRef = useRef(0);

  mediaUrlRef.current = mediaUrl;

  const [session, setSession] = useState<HodoiSession | null>(null);
  const [pendingCount, setPendingCount] = useState(0);
  const [appVersion, setAppVersion] = useState<string | null>(null);
  const [availableUpdate, setAvailableUpdate] = useState<AppUpdateHandle | null>(null);
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const [updateProgress, setUpdateProgress] = useState<UpdateDownloadProgress | null>(null);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [updateCheckMessage, setUpdateCheckMessage] = useState<{ tone: 'neutral' | 'success' | 'error'; text: string } | null>(null);
  const availableUpdateRef = useRef<AppUpdateHandle | null>(null);
  availableUpdateRef.current = availableUpdate;

  const replaceAvailableUpdate = useCallback((next: AppUpdateHandle | null) => {
    const prev = availableUpdateRef.current;
    if (prev && prev !== next) {
      void prev.close();
    }
    setAvailableUpdate(next);
  }, []);

  useEffect(() => {
    if (!isTauri()) return;
    let cancelled = false;
    getDesktopAppVersion().then((ver) => {
      if (!cancelled) setAppVersion(ver);
    });
    // Silent single startup update check in production builds only (no background polling).
    let timer: number | null = null;
    if (!import.meta.env.DEV) {
      timer = window.setTimeout(() => {
        checkForAppUpdate()
          .then((found) => {
            if (cancelled) {
              void found?.close();
              return;
            }
            if (found) {
              replaceAvailableUpdate(found);
            }
          })
          .catch(() => {
            // Silently ignore offline/network errors during startup check.
          });
      }, 2500);
    }
    return () => {
      cancelled = true;
      if (timer !== null) window.clearTimeout(timer);
      if (availableUpdateRef.current) {
        void availableUpdateRef.current.close();
        availableUpdateRef.current = null;
      }
    };
  }, [replaceAvailableUpdate]);

  const handleManualCheckForUpdates = useCallback(async () => {
    if (!isTauri() || checkingUpdate) return;
    setCheckingUpdate(true);
    setUpdateCheckMessage(null);
    setUpdateError(null);
    try {
      const found = await checkForAppUpdate();
      if (found) {
        replaceAvailableUpdate(found);
        setUpdateCheckMessage({
          tone: 'success',
          text: t('settings.updateAvailable', { version: found.version }),
        });
      } else {
        replaceAvailableUpdate(null);
        setUpdateCheckMessage({
          tone: 'neutral',
          text: t('settings.upToDate'),
        });
      }
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      setUpdateCheckMessage({
        tone: 'error',
        text: t('settings.checkFailed', { reason }),
      });
    } finally {
      setCheckingUpdate(false);
    }
  }, [checkingUpdate, replaceAvailableUpdate, t]);

  const handleInstallUpdate = useCallback(async () => {
    if (!availableUpdate || installingUpdate) return;
    setInstallingUpdate(true);
    setUpdateError(null);
    setUpdateProgress({ downloadedBytes: 0, totalBytes: null, percent: 0, stage: 'downloading' });
    try {
      await availableUpdate.installAndRelaunch((progress) => {
        setUpdateProgress(progress);
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      setUpdateError(t('updater.installFailed', { reason }));
      setInstallingUpdate(false);
    }
  }, [availableUpdate, installingUpdate, t]);

  const refreshPendingCount = useCallback(() => {
    setPendingCount(getPendingActivityCount());
  }, []);

  const refreshManagedVaults = useCallback(async (): Promise<RecentVault[]> => {
    if (isTauri()) {
      const [summaries, storage] = await Promise.all([
        VaultService.listManagedVaults(),
        VaultService.getStorageInfo(),
      ]);
      const mapped: RecentVault[] = summaries.map((summary) => ({
        folderPath: summary.folder_path,
        displayName: summary.display_name,
        lastUsed: summary.updated_at,
        totalItems: summary.total_items,
        completedItems: summary.completed_items,
      }));
      setVaultsDir(storage.vaults_dir);
      setManagedVaults(mapped);
      try {
        localStorage.setItem('recent_vaults', JSON.stringify(mapped));
      } catch {
        // Ignore storage failures in restricted contexts.
      }
      return mapped;
    }
    const recent = VaultService.getRecentVaults();
    setVaultsDir(null);
    setManagedVaults(recent);
    return recent;
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem('dictation-theme', theme);
    } catch {
      // Ignore storage failures in restricted contexts.
    }
  }, [theme]);

  useEffect(() => {
    let cancelled = false;
    loadSession()
      .then((restored) => {
        if (cancelled) return;
        setSession(restored);
        setPendingCount(getPendingActivityCount());
      })
      .catch(() => {
        if (!cancelled) setSession(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSignedIn = useCallback((newSession: HodoiSession) => {
    setSession(newSession);
    setPendingCount(getPendingActivityCount());
    setView('account');
  }, []);

  const revokeMediaUrl = useCallback(() => {
    const current = mediaUrlRef.current;
    if (current && current.startsWith('blob:')) {
      URL.revokeObjectURL(current);
      mediaUrlRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      const current = mediaUrlRef.current;
      if (current && current.startsWith('blob:')) {
        URL.revokeObjectURL(current);
        mediaUrlRef.current = null;
      }
    };
  }, []);

  const syncManagedVaultSummary = useCallback((metadata: VaultMetadata) => {
    const completedItems = metadata.items.filter((item) => item.status === 'completed').length;
    setManagedVaults((prev) => {
      let matched = false;
      const next = prev.map((entry) => {
        if (entry.folderPath !== metadata.folder_path) return entry;
        matched = true;
        if (
          entry.displayName === metadata.folder_display_name &&
          entry.totalItems === metadata.items.length &&
          entry.completedItems === completedItems &&
          entry.lastUsed === metadata.updated_at
        ) {
          return entry;
        }
        return {
          ...entry,
          displayName: metadata.folder_display_name,
          totalItems: metadata.items.length,
          completedItems,
          lastUsed: metadata.updated_at,
        };
      });
      return matched ? next : prev;
    });
  }, []);

  useEffect(() => {
    if (autoOpenedRef.current) return;
    autoOpenedRef.current = true;
    refreshManagedVaults()
      .then((vaults) => {
        if (vaults.length === 0) {
          setView('onboarding');
          return;
        }
        if (!isTauri()) {
          setView('vault_library');
          return;
        }

        const handle = VaultService.openFolderByPath(vaults[0].folderPath);
        return VaultService.rescanVault(handle).then((metadata) => {
          setVaultMetadata(metadata);
          setVaultHandle(handle);
          setView('vault_panel');
          setHeatmapKey(prev => prev + 1);
        });
      })
      .catch((error) => {
        console.error('Failed to load managed vaults:', error);
        setView('vault_library');
      });
  }, [refreshManagedVaults]);

  const handleVaultPractice = (
    set: PracticeSet,
    url: string | null,
    item: VaultItem,
    mode: 'dictation' | 'listen' = 'dictation',
    startFresh = false
  ) => {
    setPracticeSet(set);
    setMediaUrl(url);
    setVaultItem(item);
    setYoutubeUrl(vaultMetadata?.motivational_youtube_url || '');
    setPracticeStartFresh(startFresh);
    setView(mode === 'listen' ? 'vault_listen' : 'vault_practice');
  };

  const handleVaultSelected = (metadata: VaultMetadata, handle: VaultHandle) => {
    revokeMediaUrl();
    setPracticeSet(null);
    setMediaUrl(null);
    setVaultItem(null);
    setVaultMetadata(metadata);
    setVaultHandle(handle);
    setView('vault_panel');
    setHeatmapKey(prev => prev + 1);
  };

  const handleSelectRecentVault = (vault: RecentVault) => {
    if (!isTauri()) {
      setView('vault_library');
      return;
    }
    const reqId = ++vaultSelectReqRef.current;
    const handle = VaultService.openFolderByPath(vault.folderPath);
    VaultService.rescanVault(handle)
      .then((metadata) => {
        if (vaultSelectReqRef.current !== reqId) return;
        handleVaultSelected(metadata, handle);
        syncManagedVaultSummary(metadata);
      })
      .catch((error) => console.error('Failed to open vault:', error));
  };

  const handleUpdateVaultMetadata = useCallback((updatedMetadata: VaultMetadata) => {
    setVaultMetadata(updatedMetadata);
    syncManagedVaultSummary(updatedMetadata);
  }, [syncManagedVaultSummary]);

  const resetToVaultPanel = () => {
    revokeMediaUrl();
    setPracticeSet(null);
    setMediaUrl(null);
    setVaultItem(null);
    setView('vault_panel');
    setHeatmapKey(prev => prev + 1);
  };

  const handleCreateFirstVault = async () => {
    const name = onboardingName.trim();
    if (!name) return;
    setOnboardingBusy(true);
    setOnboardingError(null);
    try {
      const { metadata, handle } = await VaultService.createManagedVault(name);
      setOnboardingName('');
      await refreshManagedVaults();
      handleVaultSelected(metadata, handle);
    } catch (error) {
      setOnboardingError(error instanceof Error ? error.message : t('onboarding.createFailed'));
    } finally {
      setOnboardingBusy(false);
    }
  };

  const handleImportFirstVault = async () => {
    setOnboardingImporting(true);
    setOnboardingError(null);
    try {
      const imported = await VaultService.importVaultZip();
      if (!imported) return;
      await refreshManagedVaults();
      handleVaultSelected(imported.metadata, imported.handle);
    } catch (error) {
      setOnboardingError(error instanceof Error ? error.message : t('onboarding.importFailed'));
    } finally {
      setOnboardingImporting(false);
    }
  };

  const handleDeleteVault = async (folderPath: string) => {
    if (isTauri()) {
      await VaultService.deleteManagedVault(folderPath);
    } else {
      VaultService.removeRecentVault(folderPath);
    }
    if (vaultMetadata?.folder_path === folderPath) {
      revokeMediaUrl();
      setVaultMetadata(null);
      setVaultHandle(null);
      setPracticeSet(null);
      setMediaUrl(null);
      setVaultItem(null);
    }
    const updatedVaults = await refreshManagedVaults();
    setView(updatedVaults.length === 0 ? 'onboarding' : 'vault_library');
    setHeatmapKey(prev => prev + 1);
  };

  const handleStorageChanged = async () => {
    const updatedVaults = await refreshManagedVaults();
    if (
      vaultMetadata &&
      !updatedVaults.some((vault) => vault.folderPath === vaultMetadata.folder_path)
    ) {
      revokeMediaUrl();
      setVaultMetadata(null);
      setVaultHandle(null);
      setPracticeSet(null);
      setMediaUrl(null);
      setVaultItem(null);
    }
  };

  const handleSignOut = useCallback(async () => {
    await signOut();
    clearActivityQueue();
    setSession(null);
    setPendingCount(0);
  }, []);

  const hasRecentVaults = managedVaults.length > 0;
  const vaultLibraryVaults = managedVaults.map((vault) => ({
    folder_path: vault.folderPath,
    folder_name:
      vault.folderPath.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || vault.folderPath,
    display_name: vault.displayName,
    total_items: vault.totalItems ?? 0,
    completed_items: vault.completedItems ?? 0,
    updated_at: vault.lastUsed,
  }));
  const activeVaultItem = (vaultItem && vaultMetadata?.items.find((entry) => entry.id === vaultItem.id)) || vaultItem;

  if (!hasSelectedLang) {
    return (
      <div className="h-screen w-screen overflow-hidden bg-brand-primary text-brand-text studio-backdrop flex items-center justify-center p-6">
        <div className="w-full max-w-2xl rounded-2xl glass-card p-8 space-y-6">
          <div className="text-center space-y-3">
            <div className="mx-auto w-12 h-12 rounded-2xl glass-well flex items-center justify-center text-brand-accent">
              <svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                <line x1="12" y1="3" x2="12" y2="21" />
                <line x1="3" y1="12" x2="21" y2="12" />
                <line x1="5.6" y1="5.6" x2="18.4" y2="18.4" />
                <line x1="18.4" y1="5.6" x2="5.6" y2="18.4" />
              </svg>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold text-brand-text tracking-tight">
              {t('lang.chooseLanguageTitle')}
            </h1>
            <p className="text-sm text-brand-text-dim">{t('lang.chooseLanguageSubtitle')}</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            {LANGUAGE_CHOICES.map((choice) => {
              const active = lang === choice.value;
              return (
                <button
                  key={choice.value}
                  type="button"
                  onClick={() => setLang(choice.value)}
                  className={`rounded-2xl border p-5 text-center transition-all ${
                    active
                      ? 'border-brand-accent bg-brand-accent/10 shadow-sm'
                      : 'glass-well hover:border-brand-accent/40'
                  }`}
                >
                  <span className="block text-lg font-bold text-brand-text">{t(choice.labelKey)}</span>
                  <span className="mt-1 block text-xs text-brand-text-dim">{t(choice.subtitleKey)}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  return (
    <AppShell
      session={session}
      pendingCount={pendingCount}
      vaults={managedVaults}
      activeMetadata={vaultMetadata}
      onSelectVault={handleSelectRecentVault}
      activeView={view}
      onManageVaults={() => {
        setView(hasRecentVaults ? 'vault_library' : 'onboarding');
        setHeatmapKey(prev => prev + 1);
      }}
      onGuides={() => {
        setView('guides');
      }}
      onSettings={() => {
        setView('settings');
      }}
      onAccount={() => {
        setView('account');
      }}
      theme={theme}
      onToggleTheme={() => setTheme(prev => (prev === 'dark' ? 'light' : 'dark'))}
      sidebarCollapsed={sidebarCollapsed}
      onToggleSidebar={toggleSidebar}
      availableUpdateVersion={availableUpdate?.version ?? null}
      onOpenUpdateModal={() => {
        setUpdateError(null);
        setUpdateModalOpen(true);
      }}
      lockViewport={view === 'vault_practice' || view === 'vault_listen'}
    >
      {view === 'onboarding' && (
        <div className="min-h-full flex items-center justify-center py-8">
          <div className="w-full max-w-2xl rounded-2xl glass-card p-8 space-y-6">
            <div className="text-center space-y-3">
              <div className="mx-auto w-12 h-12 rounded-2xl glass-well flex items-center justify-center text-brand-accent">
                <svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                  <line x1="12" y1="3" x2="12" y2="21" />
                  <line x1="3" y1="12" x2="21" y2="12" />
                  <line x1="5.6" y1="5.6" x2="18.4" y2="18.4" />
                  <line x1="18.4" y1="5.6" x2="5.6" y2="18.4" />
                </svg>
              </div>
              <h1 className="text-2xl sm:text-3xl font-bold text-brand-text tracking-tight">{t('onboarding.createFirstVault')}</h1>
              <p className="text-brand-text-dim text-sm">{t('onboarding.subtitle')}</p>
            </div>

            <div className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="onboarding-vault-name" className="block text-sm font-medium text-brand-text">
                  {t('onboarding.vaultName')}
                </label>
                <input
                  id="onboarding-vault-name"
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  value={onboardingName}
                  onChange={(e) => setOnboardingName(e.target.value)}
                  placeholder={t('onboarding.vaultNamePlaceholder')}
                  className="w-full px-3.5 py-2.5 rounded-xl glass-input placeholder:text-brand-text-dim focus:outline-none focus:border-brand-accent focus:ring-2 focus:ring-brand-accent/20"
                />
              </div>
              <button
                type="button"
                onClick={handleCreateFirstVault}
                disabled={onboardingBusy || onboardingImporting || !onboardingName.trim()}
                className="w-full px-6 py-3 bg-white text-black font-semibold rounded-xl hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed transition-all"
              >
                {onboardingBusy ? t('onboarding.creating') : t('onboarding.createEmptyVault')}
              </button>
              {onboardingError && (
                <p className="text-sm text-brand-error">{onboardingError}</p>
              )}
              <div className="border-t border-white/[0.07] pt-4">
                <button
                  type="button"
                  onClick={handleImportFirstVault}
                  disabled={onboardingBusy || onboardingImporting}
                  className="w-full flex items-center justify-center gap-2 px-6 py-3 glass-well hover:border-brand-accent/40 text-brand-text font-semibold rounded-xl disabled:opacity-60 transition-all"
                >
                  <ArrowUpTrayIcon className="w-5 h-5" />
                  {onboardingImporting ? t('onboarding.importing') : t('onboarding.importVaultZip')}
                </button>
              </div>
              <p className="text-center text-xs text-brand-text-dim">
                {t('onboarding.storageCaption', { path: vaultsDir ?? 'vaults_data' })}
              </p>
            </div>
          </div>
        </div>
      )}

      {view === 'vault_library' && (
        <div className="space-y-6 max-w-[1260px] mx-auto">
          <header>
            <h1 className="text-2xl sm:text-3xl font-bold text-brand-text tracking-tight">{t('nav.manageVaults')}</h1>
            <p className="mt-1 text-sm text-brand-text-dim">{t('vaultLibrary.subtitle')}</p>
          </header>
          <CatHeatmap key={heatmapKey} weeks={52} />
          <VaultLibrary
            vaults={vaultLibraryVaults}
            vaultsDir={vaultsDir}
            activeVaultPath={vaultMetadata?.folder_path ?? null}
            onVaultSelected={handleVaultSelected}
            onDeleteVault={handleDeleteVault}
            onRefreshVaults={async () => {
              await refreshManagedVaults();
            }}
          />
        </div>
      )}

      {view === 'vault_panel' && vaultMetadata && vaultHandle && (
        <VaultPanel
          metadata={vaultMetadata}
          vaultHandle={vaultHandle}
          onStartPractice={handleVaultPractice}
          onBackToVaultSelector={() => {
            setView('vault_library');
            setHeatmapKey(prev => prev + 1);
          }}
          onUpdateMetadata={handleUpdateVaultMetadata}
        />
      )}

      {view === 'vault_panel' && (!vaultMetadata || !vaultHandle) && (
        <div className="text-center text-brand-text-dim py-12">{t('vaultLibrary.openingVault')}</div>
      )}

      {view === 'guides' && (
        <GuidesView onGoToVaults={() => setView(hasRecentVaults ? 'vault_library' : 'onboarding')} />
      )}

      {view === 'settings' && (
        <SettingsView
          theme={theme}
          onChangeTheme={setTheme}
          onOpenGuides={() => setView('guides')}
          onStorageChanged={handleStorageChanged}
          appVersion={appVersion}
          availableUpdateVersion={availableUpdate?.version ?? null}
          checkingUpdate={checkingUpdate}
          updateCheckMessage={updateCheckMessage}
          onCheckForUpdates={handleManualCheckForUpdates}
          onOpenUpdateModal={() => {
            setUpdateError(null);
            setUpdateModalOpen(true);
          }}
        />
      )}

      {view === 'account' && (
        <AccountView
          session={session}
          pendingCount={pendingCount}
          onSignedIn={handleSignedIn}
          onSynced={refreshPendingCount}
          onSignOut={handleSignOut}
        />
      )}

      {view === 'vault_practice' && practiceSet && vaultMetadata && activeVaultItem && vaultHandle && (mediaUrl || activeVaultItem.youtube_video_id) && (
        <VaultPracticeView
          practiceSet={practiceSet}
          mediaUrl={mediaUrl}
          youtubeUrl={youtubeUrl}
          vaultMetadata={vaultMetadata}
          vaultItem={activeVaultItem}
          vaultHandle={vaultHandle}
          session={session}
          onActivityQueued={refreshPendingCount}
          onReset={resetToVaultPanel}
          onUpdateVaultMetadata={handleUpdateVaultMetadata}
          onSwitchToListen={() => setView('vault_listen')}
          startFresh={practiceStartFresh}
        />
      )}

      {view === 'vault_listen' && practiceSet && vaultMetadata && activeVaultItem && (mediaUrl || activeVaultItem.youtube_video_id) && (
        <VaultListenView
          practiceSet={practiceSet}
          mediaUrl={mediaUrl}
          vaultMetadata={vaultMetadata}
          vaultItem={activeVaultItem}
          onReset={resetToVaultPanel}
          onSwitchToDictation={() => {
            setPracticeStartFresh(false);
            setView('vault_practice');
          }}
        />
      )}

      {updateModalOpen && availableUpdate && (
        <div
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-md flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={t('updater.modalTitle')}
          onClick={() => {
            if (!installingUpdate) setUpdateModalOpen(false);
          }}
        >
          <div
            className="w-full max-w-md rounded-2xl glass-modal p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="w-10 h-10 rounded-xl bg-brand-accent/15 text-brand-accent flex items-center justify-center shrink-0">
                  <ArrowDownTrayIcon className="w-5 h-5" />
                </span>
                <div>
                  <h3 className="text-base font-semibold text-white">{t('updater.modalTitle')}</h3>
                  <p className="mt-0.5 font-mono text-xs text-brand-text-dim tabular-nums">
                    v{availableUpdate.currentVersion} → <span className="text-brand-accent font-semibold">v{availableUpdate.version}</span>
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={installingUpdate}
                onClick={() => setUpdateModalOpen(false)}
                className="p-1.5 rounded-full text-brand-text-dim hover:text-white hover:bg-white/[0.06] disabled:opacity-40"
                aria-label={t('common.close')}
              >
                <XMarkIcon className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs leading-relaxed text-brand-text-dim rounded-xl glass-well px-3.5 py-2.5">
              {t('updater.dataSafeNote')}
            </p>

            {availableUpdate.body && (
              <div className="space-y-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-brand-text-dim">
                  {t('updater.releaseNotes')}
                </p>
                <div className="max-h-36 overflow-y-auto rounded-xl glass-well p-3 text-xs leading-relaxed text-brand-text whitespace-pre-wrap select-text">
                  {availableUpdate.body}
                </div>
              </div>
            )}

            {installingUpdate && updateProgress && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs text-brand-text-dim">
                  <span className="inline-flex items-center gap-1.5">
                    <SpinnerIcon className="w-3.5 h-3.5 text-brand-accent" />
                    {updateProgress.stage === 'installing'
                      ? t('updater.installing')
                      : updateProgress.percent !== null
                        ? t('updater.downloading', { percent: updateProgress.percent })
                        : t('updater.downloadingUnknown')}
                  </span>
                  {updateProgress.percent !== null && (
                    <span className="font-mono tabular-nums">{updateProgress.percent}%</span>
                  )}
                </div>
                <div className="w-full h-1.5 rounded-full hm-empty overflow-hidden">
                  <div
                    className="h-full bg-brand-accent rounded-full transition-all duration-200"
                    style={{ width: `${updateProgress.percent ?? 35}%` }}
                  />
                </div>
              </div>
            )}

            {updateError && (
              <div className="rounded-xl border border-rose-500/40 bg-rose-950/40 p-3 text-xs text-brand-error">
                {updateError}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={installingUpdate}
                onClick={() => setUpdateModalOpen(false)}
                className="px-4 py-2 rounded-full bg-white/[0.06] border border-white/[0.08] hover:bg-white/[0.11] text-sm text-white disabled:opacity-40 transition-colors"
              >
                {t('updater.later')}
              </button>
              <button
                type="button"
                disabled={installingUpdate}
                onClick={() => void handleInstallUpdate()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-brand-accent text-white font-semibold text-sm shadow-[0_8px_20px_-8px_rgba(235,84,50,0.65)] hover:opacity-95 disabled:opacity-50 transition-all"
              >
                {installingUpdate && <SpinnerIcon className="w-4 h-4" />}
                {t('updater.installAndRestart')}
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
};

export default App;
