import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { PracticeSet, VaultMetadata, VaultItem } from './types';
import VaultSelector from './components/VaultSelector';
import VaultLibrary from './components/VaultLibrary';
import VaultPanel from './components/VaultPanel';
import VaultPracticeView from './components/VaultPracticeView';
import CatHeatmap from './components/CatHeatmap';
import HodoiGate, { HodoiAccountBar } from './components/HodoiGate';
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

  const handleVaultPractice = (set: PracticeSet, url: string, item: VaultItem) => {
    setPracticeSet(set);
    setMediaUrl(url);
    setVaultItem(item);
    setYoutubeUrl(vaultMetadata?.motivational_youtube_url || '');
    setView('vault_practice');
  };

  const handleVaultSelected = (metadata: VaultMetadata, handle: VaultHandle) => {
    setVaultMetadata(metadata);
    setVaultHandle(handle);
    setView('vault_panel');
    setHeatmapKey(prev => prev + 1);
  };

  const handleUpdateVaultMetadata = (updatedMetadata: VaultMetadata) => {
    setVaultMetadata(updatedMetadata);
  };

  const resetToVaultPanel = () => {
    revokeMediaUrl();
    setPracticeSet(null);
    setMediaUrl(null);
    setVaultItem(null);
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
    setSession(null);
    setPendingCount(0);
    autoOpenedRef.current = false;
    setView(getInitialView());
  }, [revokeMediaUrl]);

  const getHeaderText = () => {
    switch (view) {
      case 'onboarding':
        return {
          title: 'HODOI Dictation',
          subtitle: 'Create or open a local practice vault to get started.'
        };
      case 'vault_library':
        return {
          title: 'Your Practice Vaults',
          subtitle: 'Select a vault to continue practicing, or create a new one.'
        };
      case 'vault_selector':
        return {
          title: 'Create New Vault',
          subtitle: 'Select a folder to use as your practice vault.'
        };
      default:
        return { title: 'HODOI Dictation', subtitle: '' };
    }
  };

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

  const headerText = getHeaderText();
  const showGlobalHeader = view === 'onboarding' || view === 'vault_library' || view === 'vault_selector';
  const showHeatmap = showGlobalHeader;
  const hasRecentVaults = VaultService.getRecentVaults().length > 0;

  return (
    <div className="min-h-screen bg-brand-primary flex flex-col items-center p-4 sm:p-6 lg:p-8">
      <HodoiAccountBar
        session={session}
        pendingCount={pendingCount}
        onSynced={refreshPendingCount}
        onSignOut={handleSignOut}
      />

      {showGlobalHeader && (
        <header className="w-full max-w-7xl mb-4 text-center">
          <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
            {headerText.title}
          </h1>
          <p className="mt-1 text-sm text-brand-text-dim">
            {headerText.subtitle}
          </p>
        </header>
      )}

      <main className="w-full max-w-7xl bg-brand-secondary/50 rounded-lg shadow-2xl border border-gray-700 p-6 sm:p-8">
        {showHeatmap && (
          <div className="mb-6">
            <CatHeatmap key={heatmapKey} />
          </div>
        )}

        {view === 'onboarding' && (
          <div className="max-w-2xl mx-auto">
            <div className="bg-brand-secondary p-6 rounded-lg shadow-lg text-center space-y-5">
              <h2 className="text-xl font-bold text-white">Start with a Vault</h2>
              <p className="text-brand-text-dim text-sm">
                Vaults are local folders that hold your audio/subtitle pairs and progress. Create the default vault, or open any existing folder.
              </p>
              <div className="flex flex-col sm:flex-row gap-3 justify-center">
                {isTauri() && (
                  <button
                    onClick={handleCreateDefaultVault}
                    disabled={onboardingBusy}
                    className="px-6 py-3 bg-linear-to-r from-brand-accent to-sky-400 text-brand-primary font-bold rounded-md hover:from-sky-400 hover:to-brand-accent disabled:opacity-60 transition-all"
                  >
                    {onboardingBusy ? 'Creating...' : 'Create Default Vault (default_vault)'}
                  </button>
                )}
                <button
                  onClick={() => setView('vault_selector')}
                  className="px-6 py-3 bg-green-600 hover:bg-green-500 text-white font-bold rounded-md transition-colors"
                >
                  Open Existing Folder as Vault
                </button>
              </div>
              {onboardingError && (
                <p className="text-sm text-red-400">{onboardingError}</p>
              )}
            </div>
          </div>
        )}

        {view === 'vault_library' && (
          <VaultLibrary
            onVaultSelected={handleVaultSelected}
            onCreateNewVault={() => setView('vault_selector')}
          />
        )}

        {view === 'vault_selector' && (
          <VaultSelector onVaultSelected={handleVaultSelected} />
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
          <div className="text-center text-brand-text-dim py-12">Opening vault...</div>
        )}

        {view === 'vault_practice' && practiceSet && mediaUrl && vaultMetadata && vaultItem && vaultHandle && (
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
          />
        )}
      </main>

      {view === 'vault_selector' && (
        <div className="w-full max-w-7xl mt-6 text-center">
          <button
            onClick={() => {
              setView(hasRecentVaults ? 'vault_library' : 'onboarding');
              setHeatmapKey(prev => prev + 1);
            }}
            className="px-4 py-2 bg-gray-600 hover:bg-gray-500 rounded-md font-semibold transition-colors text-sm text-white"
          >
            ← Back
          </button>
        </div>
      )}

      <footer className="w-full max-w-7xl mt-8 text-center text-brand-text-dim text-sm">
        <p>Built for effective language practice. Create, listen, and master.</p>
      </footer>
    </div>
  );
};

export default App;
