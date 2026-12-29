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
import { VaultService, type VaultHandle } from './services/vaultService';
import { loadSession, signOut, type HodoiSession } from './services/hodoiAuth';
import { clearActivityQueue, getPendingActivityCount } from './services/activitySync';
import { isTauri } from './services/runtime';

type AppView = 'onboarding' | 'vault_library' | 'vault_selector' | 'vault_panel' | 'vault_practice' | 'vault_listen' | 'account';

const getInitialView = (): AppView => {
  if (typeof window === 'undefined') return 'onboarding';
  const hasRecentVaults = VaultService.getRecentVaults().length > 0;
  if (!hasRecentVaults) return 'onboarding';
  return isTauri() ? 'vault_panel' : 'vault_library';
};

const App: React.FC = () => {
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
      setOnboardingError(error instanceof Error ? error.message : 'Failed to select parent folder.');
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
      setOnboardingError(error instanceof Error ? error.message : 'Failed to create vault.');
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
      onAccount={() => {
        setView('account');
      }}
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
              <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">Create Your First Vault</h1>
              <p className="text-brand-text-dim text-sm">
                Vaults are local folders that hold your audio/subtitle pairs and progress.
              </p>
            </div>

            {isTauri() ? (
              <>
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <label htmlFor="onboarding-vault-name" className="block text-sm font-medium text-brand-text">
                      Vault Name
                    </label>
                    <input
                      id="onboarding-vault-name"
                      type="text"
                      value={onboardingName}
                      onChange={(e) => setOnboardingName(e.target.value)}
                      placeholder="e.g. English Listening, BBC 6 Minute..."
                      className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/[0.08] text-white placeholder:text-brand-text-dim focus:outline-none focus:border-brand-accent/60 focus:ring-2 focus:ring-brand-accent/20"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <span className="block text-sm font-medium text-brand-text">Parent Folder</span>
                    <div className="flex items-center gap-2">
                      <div className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/[0.08] text-sm text-brand-text-dim font-mono truncate">
                        {onboardingParent || 'No folder selected'}
                      </div>
                      <button
                        type="button"
                        onClick={handleChooseParentFolder}
                        className="px-4 py-2.5 rounded-full bg-white/[0.06] border border-white/[0.08] hover:bg-white/[0.11] text-sm font-semibold text-white transition-colors shrink-0"
                      >
                        Choose Folder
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
                  {onboardingBusy ? 'Creating...' : 'Create Empty Vault'}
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
                    Open Existing Folder Instead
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
                  Open / Create Folder as Vault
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
            <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">Manage Vaults</h1>
            <p className="mt-1 text-sm text-brand-text-dim">Open, create, or remove vaults on your computer.</p>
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
            <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">Create New Vault</h1>
            <p className="mt-1 text-sm text-brand-text-dim">Select a folder to use as your practice vault.</p>
          </header>
          <VaultSelector onVaultSelected={handleVaultSelected} />
          <button
            onClick={() => {
              setView(hasRecentVaults ? 'vault_library' : 'onboarding');
              setHeatmapKey(prev => prev + 1);
            }}
            className="px-4 py-2 rounded-full bg-white/[0.06] border border-white/[0.08] hover:bg-white/[0.11] font-semibold transition-colors text-sm text-white"
          >
            ← Back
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
        <div className="text-center text-brand-text-dim py-12">Opening vault...</div>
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
