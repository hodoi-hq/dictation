import React, { useCallback, useEffect, useState } from 'react';
import type { PracticeSet, PracticeSubMode, VaultMetadata, VaultItem } from './types';
import AuthorView from './components/AuthorView';
import PracticeView from './components/PracticeView';
import VaultSelector from './components/VaultSelector';
import VaultLibrary from './components/VaultLibrary';
import VaultPanel from './components/VaultPanel';
import VaultPracticeView from './components/VaultPracticeView';
import CatHeatmap from './components/CatHeatmap';
import HodoiGate, { HodoiAccountBar } from './components/HodoiGate';
import type { VaultHandle } from './services/vaultService';
import { loadSession, signOut, type HodoiSession } from './services/hodoiAuth';
import { clearActivityQueue, getPendingActivityCount } from './services/activitySync';

type AppView = 'mode_selection' | 'setup' | 'vault_library' | 'vault_selector' | 'vault_panel' | 'practice' | 'vault_practice';
export type PracticeMode = 'audio' | 'video';

const App: React.FC = () => {
  const [view, setView] = useState<AppView>('mode_selection');
  const [practiceSet, setPracticeSet] = useState<PracticeSet | null>(null);
  const [mediaUrl, setMediaUrl] = useState<string | null>(null);
  const [practiceMode, setPracticeMode] = useState<PracticeMode>('audio');
  const [practiceSubMode, setPracticeSubMode] = useState<PracticeSubMode>('dictation');
  const [youtubeUrl, setYoutubeUrl] = useState<string>('');
  const [heatmapKey, setHeatmapKey] = useState(0); // Key to force heatmap refresh

  // Vault-related state
  const [vaultMetadata, setVaultMetadata] = useState<VaultMetadata | null>(null);
  const [vaultItem, setVaultItem] = useState<VaultItem | null>(null);
  const [vaultHandle, setVaultHandle] = useState<VaultHandle | null>(null);

  // HODOI account and local activity sync queue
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

  const handleStartPractice = (set: PracticeSet, url: string, mode: PracticeMode, subMode: PracticeSubMode, ytUrl: string) => {
    setPracticeSet(set);
    setMediaUrl(url);
    setPracticeMode(mode);
    setPracticeSubMode(subMode);
    setYoutubeUrl(ytUrl);
    setView('practice');
  };

  const handleVaultPractice = (set: PracticeSet, url: string, item: VaultItem) => {
    setPracticeSet(set);
    setMediaUrl(url);
    setVaultItem(item);
    setPracticeMode('audio');
    setPracticeSubMode('dictation');

    const ytUrl = vaultMetadata?.motivational_youtube_url || '';
    setYoutubeUrl(ytUrl);

    setView('vault_practice');
  };

  const handleVaultSelected = (metadata: VaultMetadata, handle: VaultHandle) => {
    setVaultMetadata(metadata);
    setVaultHandle(handle);
    setView('vault_panel');
  };

  const handleUpdateVaultMetadata = (updatedMetadata: VaultMetadata) => {
    setVaultMetadata(updatedMetadata);
  };

  const resetToSetup = () => {
    revokeMediaUrl();
    setPracticeSet(null);
    setMediaUrl(null);
    setView('setup');
    setHeatmapKey(prev => prev + 1);
  };

  const resetToModeSelection = () => {
    revokeMediaUrl();
    setPracticeSet(null);
    setMediaUrl(null);
    setVaultMetadata(null);
    setVaultItem(null);
    setVaultHandle(null);
    setView('mode_selection');
    setHeatmapKey(prev => prev + 1);
  };

  const resetToVaultPanel = () => {
    revokeMediaUrl();
    setPracticeSet(null);
    setMediaUrl(null);
    setVaultItem(null);
    setView('vault_panel');
    setHeatmapKey(prev => prev + 1);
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
    setView('mode_selection');
  }, [revokeMediaUrl]);

  const getHeaderText = () => {
    switch (view) {
      case 'mode_selection':
        return {
          title: 'HODOI Dictation',
          subtitle: 'Choose your practice mode to get started.'
        };
      case 'setup':
        return {
          title: 'HODOI Dictation',
          subtitle: 'Create a new dictation session from your own audio or video.'
        };
      case 'vault_library':
        return {
          title: 'Your Practice Vaults',
          subtitle: 'Select a vault to continue practicing, or create a new one.'
        };
      case 'vault_selector':
        return {
          title: 'Create New Vault',
          subtitle: 'Select a folder to create your practice vault.'
        };
      case 'vault_panel':
        return {
          title: vaultMetadata?.folder_display_name || 'Vault Practice',
          subtitle: 'Choose an item to practice from your vault.'
        };
      case 'practice':
      case 'vault_practice':
        return {
          title: 'Practice Session',
          subtitle: 'Listen carefully and transcribe what you hear or see.'
        };
      default:
        return {
          title: 'HODOI Dictation',
          subtitle: 'Built for effective language practice.'
        };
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

  return (
    <div className="min-h-screen bg-brand-primary flex flex-col items-center p-4 sm:p-6 lg:p-8">
      <HodoiAccountBar
        session={session}
        pendingCount={pendingCount}
        onSynced={refreshPendingCount}
        onSignOut={handleSignOut}
      />

      <header className="w-full max-w-7xl mb-6 text-center">
        <h1 className="text-3xl sm:text-4xl font-extrabold text-white tracking-tight">
          {headerText.title}
        </h1>
        <p className="mt-2 text-brand-text-dim">
          {headerText.subtitle}
        </p>
      </header>
      
      <main className="w-full max-w-7xl bg-brand-secondary/50 rounded-lg shadow-2xl border border-gray-700 p-6 sm:p-8">
        {view === 'mode_selection' && (
          <div className="text-center space-y-8">
            <div className="space-y-4">
              <h2 className="text-2xl font-bold text-white">Select Practice Mode</h2>
              <p className="text-brand-text-dim">
                Choose how you'd like to practice your dictation skills.
              </p>
            </div>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 max-w-4xl mx-auto">
              {/* File Upload Mode */}
              <div className="bg-brand-secondary p-6 rounded-lg shadow-lg hover:shadow-xl transition-shadow">
                <div className="space-y-4">
                  <div className="w-16 h-16 bg-brand-accent/20 rounded-full flex items-center justify-center mx-auto">
                    <svg className="w-8 h-8 text-brand-accent" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
                    </svg>
                  </div>
                  <h3 className="text-xl font-semibold text-white">File Upload Mode</h3>
                  <p className="text-brand-text-dim text-sm">
                    Upload individual audio/video files and subtitles for one-time practice sessions.
                  </p>
                  <button
                    onClick={() => {
                      setView('setup');
                      setHeatmapKey(prev => prev + 1);
                    }}
                    className="w-full px-6 py-3 bg-linear-to-r from-brand-accent to-sky-400 text-brand-primary font-bold rounded-md hover:from-sky-400 hover:to-brand-accent transition-all transform hover:scale-105"
                  >
                    Upload Files
                  </button>
                </div>
              </div>

              {/* Vault Mode */}
              <div className="bg-brand-secondary p-6 rounded-lg shadow-lg hover:shadow-xl transition-shadow">
                <div className="space-y-4">
                  <div className="w-16 h-16 bg-green-500/20 rounded-full flex items-center justify-center mx-auto">
                    <svg className="w-8 h-8 text-green-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2H5a2 2 0 00-2-2z" />
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 1v6m8-6v6" />
                    </svg>
                  </div>
                  <h3 className="text-xl font-semibold text-white">Vault Mode</h3>
                  <p className="text-brand-text-dim text-sm">
                    Use local folders as practice vaults with automatic progress tracking and completion rules.
                  </p>
                  <button
                    onClick={() => {
                      setView('vault_library');
                      setHeatmapKey(prev => prev + 1);
                    }}
                    className="w-full px-6 py-3 bg-linear-to-r from-green-500 to-green-600 text-white font-bold rounded-md hover:from-green-600 hover:to-green-700 transition-all transform hover:scale-105"
                  >
                    Open Vaults
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Cat Heatmap - shown on mode selection and setup screens */}
        {(view === 'mode_selection' || view === 'setup' || view === 'vault_library' || view === 'vault_selector') && (
          <div className="mb-6">
            <CatHeatmap key={heatmapKey} />
          </div>
        )}

        {view === 'setup' && 
          <AuthorView key={heatmapKey} onStartPractice={handleStartPractice} />
        }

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
            onBackToVaultSelector={() => setView('vault_library')}
            onUpdateMetadata={handleUpdateVaultMetadata}
          />
        )}

        {view === 'practice' && practiceSet && mediaUrl &&
          <PracticeView 
              practiceSet={practiceSet} 
              mediaUrl={mediaUrl}
              mode={practiceMode}
              subMode={practiceSubMode}
              youtubeUrl={youtubeUrl}
              session={session}
              onActivityQueued={refreshPendingCount}
              onReset={resetToSetup}
          />
        }

        {view === 'vault_practice' && practiceSet && mediaUrl && vaultMetadata && vaultItem && vaultHandle &&
          <VaultPracticeView 
              practiceSet={practiceSet} 
              mediaUrl={mediaUrl}
              mode={practiceMode}
              subMode={practiceSubMode}
              youtubeUrl={youtubeUrl}
              vaultMetadata={vaultMetadata}
              vaultItem={vaultItem}
              vaultHandle={vaultHandle}
              session={session}
              onActivityQueued={refreshPendingCount}
              onReset={resetToVaultPanel}
              onUpdateVaultMetadata={handleUpdateVaultMetadata}
          />
        }
      </main>

      {view !== 'practice' && view !== 'vault_practice' && (
        <div className="w-full max-w-7xl mt-6 text-center">
          {view !== 'mode_selection' && (
            <button
              onClick={resetToModeSelection}
              className="px-4 py-2 bg-gray-600 hover:bg-gray-500 rounded-md font-semibold transition-colors text-sm text-white"
            >
              ← Back to Mode Selection
            </button>
          )}
        </div>
      )}

      <footer className="w-full max-w-7xl mt-8 text-center text-brand-text-dim text-sm">
        <p>Built for effective language practice. Create, listen, and master.</p>
      </footer>
    </div>
  );
};

export default App;
