import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { PracticeSet, VaultMetadata, VaultItem } from './types';
import VaultSelector from './components/VaultSelector';
import VaultLibrary from './components/VaultLibrary';
import VaultPanel from './components/VaultPanel';
import VaultPracticeView from './components/VaultPracticeView';
import CatHeatmap from './components/CatHeatmap';
import AppShell, { type RecentVault } from './components/AppShell';
import HodoiGate from './components/HodoiGate';
import { VaultService, type VaultHandle } from './services/vaultService';
import { loadSession, signOut, type HodoiSession } from './services/hodoiAuth';
import { clearActivityQueue, getPendingActivityCount } from './services/activitySync';
import { isTauri } from './services/runtime';

type AppView = 'onboarding' | 'vault_library' | 'vault_selector' | 'vault_panel' | 'vault_practice';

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
  const [focusMode, setFocusMode] = useState(false);
  const autoOpenedRef = useRef(false);

  const [vaultMetadata, setVaultMetadata] = useState<VaultMetadata | null>(null);
  const [vaultItem, setVaultItem] = useState<VaultItem | null>(null);
  const [vaultHandle, setVaultHandle] = useState<VaultHandle | null>(null);

  const [session, setSession] = useState<HodoiSession | null | undefined>(undefined);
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
  }, []);

  const revokeMediaUrl = useCallback(() => {
    if (mediaUrl && mediaUrl.startsWith('blob:')) {
      URL.revokeObjectURL(mediaUrl);
    }
  }, [mediaUrl]);

  useEffect(() => {
    if (!session || autoOpenedRef.current) return;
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
  }, [session]);

  const handleVaultPractice = (set: PracticeSet, url: string | null, item: VaultItem) => {
    setPracticeSet(set);
    setMediaUrl(url);
    setVaultItem(item);
    setYoutubeUrl(vaultMetadata?.motivational_youtube_url || '');
    setFocusMode(false);
    setView('vault_practice');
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

  const handleOpenDefaultVault = () => {
    VaultService.openOrCreateDefaultVault()
      .then(({ metadata, handle }) => handleVaultSelected(metadata, handle))
      .catch((error) => {
        console.error('Failed to open default vault:', error);
        setOnboardingError(error instanceof Error ? error.message : 'Failed to create default vault.');
      });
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

  const handleCreateDefaultVault = async () => {
    setOnboardingBusy(true);
    setOnboardingError(null);
    try {
      const { metadata, handle } = await VaultService.openOrCreateDefaultVault();
      handleVaultSelected(metadata, handle);
    } catch (error) {
      setOnboardingError(error instanceof Error ? error.message : 'Failed to create default vault.');
    } finally {
      setOnboardingBusy(false);
    }
  };

  const handleSignOut = useCallback(async () => {
    await signOut();
    clearActivityQueue();
    revokeMediaUrl();
    setPracticeSet(null);
    setMediaUrl(null);
    setVaultMetadata(null);
    setVaultItem(null);
    setVaultHandle(null);
    setFocusMode(false);
    setSession(null);
    setPendingCount(0);
    autoOpenedRef.current = false;
    setView(getInitialView());
  }, [revokeMediaUrl]);

  if (session === undefined) {
    return (
      <div className="min-h-screen bg-brand-primary text-brand-text-dim flex items-center justify-center">
        Loading...
      </div>
    );
  }

  if (session === null) {
    return <HodoiGate onSignedIn={handleSignedIn} />;
  }

  const recentVaults = VaultService.getRecentVaults();
  const hasRecentVaults = recentVaults.length > 0;
  const canOpenDefaultVault = isTauri() && !recentVaults.some((vault) => {
    const base = vault.folderPath.replace(/[\\/]+$/, '').split(/[\\/]/).pop();
    return base === 'default_vault' || vault.displayName === 'Default Vault';
  });

  return (
    <AppShell
      session={session}
      pendingCount={pendingCount}
      onSynced={refreshPendingCount}
      onSignOut={handleSignOut}
      vaults={recentVaults}
      activeMetadata={vaultMetadata}
      onSelectVault={handleSelectRecentVault}
      onOpenFolder={() => {
        setOnboardingError(null);
        setView('vault_selector');
        setHeatmapKey(prev => prev + 1);
      }}
      onOpenDefaultVault={handleOpenDefaultVault}
      canOpenDefaultVault={canOpenDefaultVault}
      focusMode={focusMode}
      onToggleFocusMode={() => setFocusMode(prev => !prev)}
    >
      {view === 'onboarding' && (
        <div className="min-h-full flex items-center justify-center py-8">
          <div className="w-full max-w-2xl rounded-2xl border border-white/10 bg-brand-secondary/70 p-8 text-center space-y-6 shadow-2xl">
            <div className="mx-auto w-12 h-12 rounded-xl bg-brand-accent/15 border border-brand-accent/30 flex items-center justify-center text-brand-accent font-black text-xl">
              H
            </div>
            <div className="space-y-2">
              <h1 className="text-2xl font-bold text-white tracking-tight">Start with a Vault</h1>
              <p className="text-brand-text-dim text-sm">
                Vaults are local folders that hold your audio/subtitle pairs and progress. Create the default vault, or open any existing folder.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-3 justify-center">
              {isTauri() && (
                <button
                  onClick={handleCreateDefaultVault}
                  disabled={onboardingBusy}
                  className="px-6 py-3 bg-brand-accent text-brand-primary font-bold rounded-lg hover:bg-sky-300 disabled:opacity-60 transition-colors"
                >
                  {onboardingBusy ? 'Creating...' : 'Create Default Vault (default_vault)'}
                </button>
              )}
              <button
                onClick={() => setView('vault_selector')}
                className="px-6 py-3 bg-brand-elevated border border-white/10 hover:border-brand-accent/40 text-white font-bold rounded-lg transition-colors"
              >
                Open Existing Folder
              </button>
            </div>
            {onboardingError && (
              <p className="text-sm text-brand-error">{onboardingError}</p>
            )}
            <div className="flex flex-wrap justify-center gap-2 pt-2">
              {['Local Vaults', 'YouTube Import', 'Synced Video'].map((feature) => (
                <span
                  key={feature}
                  className="rounded-full border border-white/10 bg-white/[0.03] px-3 py-1 text-xs text-brand-text-dim"
                >
                  {feature}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}

      {view === 'vault_library' && (
        <div className="space-y-6">
          <header>
            <h1 className="text-2xl font-bold text-white tracking-tight">Your Practice Vaults</h1>
            <p className="mt-1 text-sm text-brand-text-dim">Select a vault to continue practicing, or create a new one.</p>
          </header>
          <CatHeatmap key={heatmapKey} />
          <VaultLibrary
            onVaultSelected={handleVaultSelected}
            onCreateNewVault={() => setView('vault_selector')}
          />
        </div>
      )}

      {view === 'vault_selector' && (
        <div className="space-y-6">
          <header>
            <h1 className="text-2xl font-bold text-white tracking-tight">Create New Vault</h1>
            <p className="mt-1 text-sm text-brand-text-dim">Select a folder to use as your practice vault.</p>
          </header>
          <VaultSelector onVaultSelected={handleVaultSelected} />
          <button
            onClick={() => {
              setView(hasRecentVaults ? 'vault_library' : 'onboarding');
              setHeatmapKey(prev => prev + 1);
            }}
            className="px-4 py-2 bg-brand-elevated border border-white/10 hover:border-white/20 rounded-lg font-semibold transition-colors text-sm text-white"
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

      {view === 'vault_practice' && practiceSet && vaultMetadata && vaultItem && vaultHandle && (mediaUrl || vaultItem.youtube_video_id) && (
        <VaultPracticeView
          practiceSet={practiceSet}
          mediaUrl={mediaUrl}
          youtubeUrl={youtubeUrl}
          vaultMetadata={vaultMetadata}
          vaultItem={vaultItem}
          vaultHandle={vaultHandle}
          session={session}
          onActivityQueued={refreshPendingCount}
          onReset={resetToVaultPanel}
          onUpdateVaultMetadata={handleUpdateVaultMetadata}
          focusMode={focusMode}
          onToggleFocusMode={() => setFocusMode(prev => !prev)}
        />
      )}
    </AppShell>
  );
};

export default App;
