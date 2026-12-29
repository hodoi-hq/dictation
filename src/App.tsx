import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { PracticeSet, VaultMetadata, VaultItem } from './types';
import VaultSelector from './components/VaultSelector';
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
import { useI18n } from './i18n';

type AppView = 'onboarding' | 'vault_library' | 'vault_selector' | 'vault_panel' | 'vault_practice' | 'vault_listen' | 'guides' | 'settings' | 'account';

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
      return localStorage.getItem('dictation-theme') === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });
  const [view, setView] = useState<AppView>(getInitialView);
  const [practiceSet, setPracticeSet] = useState<PracticeSet | null>(null);
  const [mediaUrl, setMediaUrl] = useState<string | null>(null);
  const [youtubeUrl, setYoutubeUrl] = useState<string>('');
  const [heatmapKey, setHeatmapKey] = useState(0);
  const [onboardingBusy, setOnboardingBusy] = useState(false);
  const [onboardingError, setOnboardingError] = useState<string | null>(null);
  const [onboardingName, setOnboardingName] = useState('');
  const [onboardingParent, setOnboardingParent] = useState('');
  const [focusMode, setFocusMode] = useState(false);
  const [practiceStartFresh, setPracticeStartFresh] = useState(false);
  const autoOpenedRef = useRef(false);

  const [vaultMetadata, setVaultMetadata] = useState<VaultMetadata | null>(null);
  const [vaultItem, setVaultItem] = useState<VaultItem | null>(null);
  const [vaultHandle, setVaultHandle] = useState<VaultHandle | null>(null);

  const [session, setSession] = useState<HodoiSession | null>(null);
  const [pendingCount, setPendingCount] = useState(0);

  const refreshPendingCount = useCallback(() => {
    setPendingCount(getPendingActivityCount());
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
    if (mediaUrl && mediaUrl.startsWith('blob:')) {
      URL.revokeObjectURL(mediaUrl);
    }
  }, [mediaUrl]);

  useEffect(() => {
    if (autoOpenedRef.current) return;
    autoOpenedRef.current = true;
    const recentVaults = VaultService.getRecentVaults();
    if (recentVaults.length === 0) {
      setView('onboarding');
      return;
    }
    if (!isTauri()) {
      setView('vault_library');
      return;
    }

    const handle = VaultService.openFolderByPath(recentVaults[0].folderPath);
    VaultService.rescanVault(handle)
      .then((metadata) => {
        setVaultMetadata(metadata);
        setVaultHandle(handle);
        setView('vault_panel');
        setHeatmapKey(prev => prev + 1);
      })
      .catch((error) => {
        console.error('Failed to auto-open recent vault:', error);
        setView('vault_library');
      });
  }, []);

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
    setFocusMode(false);
    setView(mode === 'listen' ? 'vault_listen' : 'vault_practice');
  };

  const handleVaultSelected = (metadata: VaultMetadata, handle: VaultHandle) => {
    revokeMediaUrl();
    setPracticeSet(null);
    setMediaUrl(null);
    setVaultItem(null);
    setFocusMode(false);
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
    const handle = VaultService.openFolderByPath(vault.folderPath);
    VaultService.rescanVault(handle)
      .then((metadata) => handleVaultSelected(metadata, handle))
      .catch((error) => console.error('Failed to open vault:', error));
  };

  const handleUpdateVaultMetadata = (updatedMetadata: VaultMetadata) => {
    setVaultMetadata(updatedMetadata);
  };

  const resetToVaultPanel = () => {
    revokeMediaUrl();
    setPracticeSet(null);
    setMediaUrl(null);
    setVaultItem(null);
    setFocusMode(false);
    setView('vault_panel');
    setHeatmapKey(prev => prev + 1);
  };

  const handleChooseParentFolder = async () => {
    try {
      const folder = await VaultService.pickParentFolder();
      if (folder) setOnboardingParent(folder);
    } catch (error) {
      console.error('Failed to pick parent folder:', error);
      setOnboardingError(error instanceof Error ? error.message : t('onboarding.selectParentFailed'));
    }
  };

  const handleCreateFirstVault = async () => {
    const name = onboardingName.trim();
    if (!name || !onboardingParent) return;
    setOnboardingBusy(true);
    setOnboardingError(null);
    try {
      const { metadata, handle } = await VaultService.createEmptyVault(onboardingParent, name);
      setOnboardingName('');
      setOnboardingParent('');
      handleVaultSelected(metadata, handle);
    } catch (error) {
      setOnboardingError(error instanceof Error ? error.message : t('onboarding.createFailed'));
    } finally {
      setOnboardingBusy(false);
    }
  };

  const handleDeleteVault = (folderPath: string) => {
    const updatedVaults = VaultService.removeRecentVault(folderPath);
    if (vaultMetadata?.folder_path === folderPath) {
      revokeMediaUrl();
      setVaultMetadata(null);
      setVaultHandle(null);
      setPracticeSet(null);
      setMediaUrl(null);
      setVaultItem(null);
    }
    setView(updatedVaults.length === 0 ? 'onboarding' : 'vault_library');
    setHeatmapKey(prev => prev + 1);
  };

  const handleSignOut = useCallback(async () => {
    await signOut();
    clearActivityQueue();
    setSession(null);
    setPendingCount(0);
  }, []);

  const recentVaults = VaultService.getRecentVaults();
  const hasRecentVaults = recentVaults.length > 0;
  const activeVaultItem = (vaultItem && vaultMetadata?.items.find((entry) => entry.id === vaultItem.id)) || vaultItem;

  if (!hasSelectedLang) {
    return (
      <div className="h-screen w-screen overflow-hidden bg-brand-primary text-brand-text studio-backdrop flex items-center justify-center p-6">
        <div className="w-full max-w-2xl rounded-2xl border border-white/[0.07] bg-white/[0.035] p-8 space-y-6 shadow-2xl">
          <div className="text-center space-y-3">
            <div className="mx-auto w-12 h-12 rounded-2xl bg-white text-black flex items-center justify-center font-black text-xl">
              H
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">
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
                  className={`rounded-2xl border p-5 text-center transition-colors ${
                    active
                      ? 'border-brand-accent/70 bg-brand-accent/10'
                      : 'border-white/[0.08] bg-white/[0.03] hover:border-white/[0.18] hover:bg-white/[0.07]'
                  }`}
                >
                  <span className="block text-lg font-bold text-white">{t(choice.labelKey)}</span>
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
      vaults={recentVaults}
      activeMetadata={vaultMetadata}
      onSelectVault={handleSelectRecentVault}
      onOpenFolder={() => {
        setOnboardingError(null);
        setView('vault_selector');
        setHeatmapKey(prev => prev + 1);
      }}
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
      focusMode={focusMode}
      onToggleFocusMode={() => setFocusMode(prev => !prev)}
    >
      {view === 'onboarding' && (
        <div className="min-h-full flex items-center justify-center py-8">
          <div className="w-full max-w-2xl rounded-2xl border border-white/[0.07] bg-white/[0.035] p-8 space-y-6 shadow-2xl">
            <div className="text-center space-y-3">
              <div className="mx-auto w-12 h-12 rounded-2xl bg-white text-black flex items-center justify-center font-black text-xl">
                H
              </div>
              <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">{t('onboarding.createFirstVault')}</h1>
              <p className="text-brand-text-dim text-sm">{t('onboarding.subtitle')}</p>
            </div>

            {isTauri() ? (
              <>
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <label htmlFor="onboarding-vault-name" className="block text-sm font-medium text-brand-text">
                      {t('onboarding.vaultName')}
                    </label>
                    <input
                      id="onboarding-vault-name"
                      type="text"
                      value={onboardingName}
                      onChange={(e) => setOnboardingName(e.target.value)}
                      placeholder={t('onboarding.vaultNamePlaceholder')}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/[0.08] text-white placeholder:text-brand-text-dim focus:outline-none focus:border-brand-accent/60 focus:ring-2 focus:ring-brand-accent/20"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <span className="block text-sm font-medium text-brand-text">{t('onboarding.parentFolder')}</span>
                    <div className="flex items-center gap-2">
                      <div className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/[0.08] text-sm text-brand-text-dim font-mono truncate">
                        {onboardingParent || t('onboarding.noFolderSelected')}
                      </div>
                      <button
                        type="button"
                        onClick={handleChooseParentFolder}
                        className="px-4 py-2.5 rounded-full bg-white/[0.06] border border-white/[0.08] hover:bg-white/[0.11] text-sm font-semibold text-white transition-colors shrink-0"
                      >
                        {t('onboarding.chooseFolder')}
                      </button>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleCreateFirstVault}
                  disabled={onboardingBusy || !onboardingName.trim() || !onboardingParent}
                  className="w-full px-6 py-3 bg-white text-black font-semibold rounded-full hover:bg-neutral-200 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  {onboardingBusy ? t('onboarding.creating') : t('onboarding.createEmptyVault')}
                </button>
                {onboardingError && (
                  <p className="text-sm text-brand-error">{onboardingError}</p>
                )}
                <div className="border-t border-white/[0.07] pt-4">
                  <button
                    type="button"
                    onClick={() => setView('vault_selector')}
                    className="w-full px-6 py-3 bg-white/[0.06] border border-white/[0.08] hover:bg-white/[0.11] text-white font-semibold rounded-full transition-colors"
                  >
                    {t('onboarding.openExistingInstead')}
                  </button>
                </div>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setView('vault_selector')}
                  className="w-full px-6 py-3 bg-white text-black font-semibold rounded-full hover:bg-neutral-200 transition-colors"
                >
                  {t('onboarding.openCreateFolder')}
                </button>
                {onboardingError && (
                  <p className="text-sm text-brand-error">{onboardingError}</p>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {view === 'vault_library' && (
        <div className="space-y-6">
          <header>
            <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">{t('nav.manageVaults')}</h1>
            <p className="mt-1 text-sm text-brand-text-dim">{t('vaultLibrary.subtitle')}</p>
          </header>
          <CatHeatmap key={heatmapKey} />
          <VaultLibrary
            activeVaultPath={vaultMetadata?.folder_path ?? null}
            onVaultSelected={handleVaultSelected}
            onCreateNewVault={() => setView('vault_selector')}
            onDeleteVault={handleDeleteVault}
          />
        </div>
      )}

      {view === 'vault_selector' && (
        <div className="space-y-6">
          <header>
            <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">{t('vaultSelector.title')}</h1>
            <p className="mt-1 text-sm text-brand-text-dim">{t('vaultSelector.subtitle')}</p>
          </header>
          <VaultSelector onVaultSelected={handleVaultSelected} />
          <button
            onClick={() => {
              setView(hasRecentVaults ? 'vault_library' : 'onboarding');
              setHeatmapKey(prev => prev + 1);
            }}
            className="px-4 py-2 rounded-full bg-white/[0.06] border border-white/[0.08] hover:bg-white/[0.11] font-semibold transition-colors text-sm text-white"
          >
            ← {t('common.back')}
          </button>
        </div>
      )}

      {view === 'vault_panel' && vaultMetadata && vaultHandle && (
        <VaultPanel
          metadata={vaultMetadata}
          vaultHandle={vaultHandle}
          onStartPractice={handleVaultPractice}
          onBackToVaultSelector={() => {
            setFocusMode(false);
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
          focusMode={focusMode}
          onToggleFocusMode={() => setFocusMode(prev => !prev)}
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
          focusMode={focusMode}
          onToggleFocusMode={() => setFocusMode(prev => !prev)}
        />
      )}
    </AppShell>
  );
};

export default App;
