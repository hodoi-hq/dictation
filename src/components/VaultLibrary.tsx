import React, { useState, useEffect, useCallback } from 'react';
import { VaultService, type VaultHandle } from '../services/vaultService';
import { isTauri } from '../services/runtime';
import { VaultMetadata } from '../types';
import {
  FolderOpenIcon,
  PlusIcon,
  ClockIcon,
  ExclamationTriangleIcon,
  TrashIcon,
  ArrowRightIcon
} from './icons';

interface VaultLibraryProps {
  onVaultSelected: (metadata: VaultMetadata, vaultHandle: VaultHandle) => void;
  onCreateNewVault: () => void;
}

interface RecentVault {
  folderPath: string;
  displayName: string;
  lastUsed: string;
}

const VaultLibrary: React.FC<VaultLibraryProps> = ({ onVaultSelected, onCreateNewVault }) => {
  const [recentVaults, setRecentVaults] = useState<RecentVault[]>([]);
  const [loadingVault, setLoadingVault] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const vaults = VaultService.getRecentVaults();
    setRecentVaults(vaults);
  }, []);

  const handleVaultClick = useCallback(async (vault: RecentVault) => {
    if (!VaultService.isFileSystemAccessSupported()) {
      setError('Your browser doesn\'t support the File System Access API. Please use Chrome, Edge, or another Chromium-based browser.');
      return;
    }

    try {
      setLoadingVault(vault.folderPath);
      setError(null);

      if (isTauri()) {
        const vaultHandle = VaultService.openFolderByPath(vault.folderPath);
        const scanResult = await VaultService.scanFolder(vaultHandle);
        const updatedMetadata = await VaultService.loadOrCreateVaultMetadata(vaultHandle, scanResult);
        updatedMetadata.folder_path = vaultHandle.path;
        if (!updatedMetadata.folder_display_name || updatedMetadata.folder_display_name === vault.folderPath) {
          updatedMetadata.folder_display_name = vault.displayName;
        }

        await VaultService.saveVaultMetadata(vaultHandle, updatedMetadata);
        VaultService.addToRecentVaults(updatedMetadata);
        onVaultSelected(updatedMetadata, vaultHandle);
        return;
      }

      // Try to load the vault metadata from localStorage first
      const cachedMetadata = VaultService.loadVaultMetadataFromStorage(vault.folderPath);
      if (cachedMetadata) {
        // Show a more user-friendly confirmation
        const shouldContinue = confirm(
          `🔓 Grant Folder Access\n\n` +
          `Vault: "${vault.displayName}"\n` +
          `Folder: ${vault.folderPath}\n\n` +
          `Due to browser security, please select your vault folder to continue.\n\n` +
          `✅ Your progress will be preserved\n` +
          `📁 Select the same folder you used before\n\n` +
          `Click OK to select folder, or Cancel to abort.`
        );
        
        if (!shouldContinue) {
          setLoadingVault(null);
          return;
        }
        
        const vaultHandle = await VaultService.selectFolder();
        if (!vaultHandle) {
          setLoadingVault(null);
          return; // User cancelled
        }

        // Verify this is likely the correct folder by checking for vault metadata or similar structure
        const scanResult = await VaultService.scanFolder(vaultHandle);
        
        // Update metadata with any new items found
        const updatedMetadata = await VaultService.loadOrCreateVaultMetadata(vaultHandle, scanResult);
        
        // Update the folder path and display name if they've changed
        updatedMetadata.folder_path = vaultHandle.name;
        if (updatedMetadata.folder_display_name === vault.folderPath) {
          updatedMetadata.folder_display_name = vault.displayName;
        }
        
        await VaultService.saveVaultMetadata(vaultHandle, updatedMetadata);
        VaultService.addToRecentVaults(updatedMetadata);
        onVaultSelected(updatedMetadata, vaultHandle);
      } else {
        // No cached metadata, treat as new vault creation
        setError(`Vault metadata not found. Please use "Create New Vault" to set up this folder again.`);
        setLoadingVault(null);
      }
    } catch (error) {
      console.error('Error opening vault:', error);
      setError(error instanceof Error ? error.message : 'Failed to open vault');
    } finally {
      setLoadingVault(null);
    }
  }, [onVaultSelected]);

  const handleOpenDefaultVault = useCallback(async () => {
    if (!isTauri()) return;
    try {
      setLoadingVault('__default__');
      setError(null);
      const { metadata, handle } = await VaultService.openOrCreateDefaultVault();
      onVaultSelected(metadata, handle);
    } catch (error) {
      console.error('Error opening default vault:', error);
      setError(error instanceof Error ? error.message : 'Failed to open default vault');
    } finally {
      setLoadingVault(null);
    }
  }, [onVaultSelected]);

  const handleRemoveVault = useCallback((vaultToRemove: RecentVault, event: React.MouseEvent) => {
    event.stopPropagation(); // Prevent vault click
    
    const updatedVaults = recentVaults.filter(v => v.folderPath !== vaultToRemove.folderPath);
    setRecentVaults(updatedVaults);
    localStorage.setItem('recent_vaults', JSON.stringify(updatedVaults));
  }, [recentVaults]);

  const formatLastUsed = (lastUsed: string) => {
    const date = new Date(lastUsed);
    const now = new Date();
    const diffTime = Math.abs(now.getTime() - date.getTime());
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

    if (diffDays === 1) return 'Today';
    if (diffDays === 2) return 'Yesterday';
    if (diffDays <= 7) return `${diffDays - 1} days ago`;
    if (diffDays <= 30) return `${Math.ceil((diffDays - 1) / 7)} weeks ago`;
    return date.toLocaleDateString();
  };

  const getVaultStats = (folderPath: string) => {
    const metadata = VaultService.loadVaultMetadataFromStorage(folderPath);
    if (!metadata) return { total: 0, completed: 0 };
    
    return {
      total: metadata.items.length,
      completed: metadata.items.filter(item => item.status === 'completed').length
    };
  };

  return (
    <div className="space-y-5">
      {isTauri() ? (
        <div className="rounded-xl border border-brand-accent/20 bg-brand-accent/[0.06] p-3.5 text-sm text-brand-text-dim">
          Recent vaults open directly from your computer with one click. Your progress is stored in the vault folder.
        </div>
      ) : (
        <div className="rounded-xl border border-brand-accent/20 bg-brand-accent/[0.06] p-3.5 text-sm text-brand-text-dim space-y-1">
          <p>
            <strong className="text-brand-text">Folder Access Required:</strong> Due to browser security, you'll need to select your vault folder each time.
          </p>
          <p>
            Your progress is safely stored and will be preserved when you select the correct folder.
          </p>
        </div>
      )}

      {error && (
        <div className="p-4 bg-rose-950/40 border border-rose-500/40 rounded-xl">
          <div className="flex items-start gap-3">
            <ExclamationTriangleIcon className="w-5 h-5 text-brand-error shrink-0 mt-0.5" />
            <div>
              <p className="text-rose-200 font-semibold text-sm">Error</p>
              <p className="text-rose-300/80 text-sm mt-1">{error}</p>
            </div>
          </div>
        </div>
      )}

      <div className="space-y-5">
        <div className="rounded-xl border border-dashed border-brand-accent/25 bg-brand-secondary p-4 hover:border-brand-accent/50 transition-colors">
          <div className="flex flex-col md:flex-row gap-3">
            <button
              onClick={onCreateNewVault}
              className="flex-1 flex items-center gap-3.5 p-3 rounded-lg text-brand-accent hover:bg-white/[0.03] hover:text-white transition-colors group text-left"
            >
              <div className="w-11 h-11 bg-brand-accent/15 group-hover:bg-brand-accent/25 rounded-lg flex items-center justify-center transition-colors shrink-0">
                <PlusIcon className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-base font-semibold">Create New Vault</h3>
                <p className="text-brand-text-dim text-xs mt-0.5">Select any folder to open as a vault</p>
              </div>
              <ArrowRightIcon className="w-5 h-5 opacity-50 group-hover:opacity-100 transition-opacity shrink-0" />
            </button>
            {isTauri() && (
              <button
                onClick={handleOpenDefaultVault}
                disabled={loadingVault === '__default__'}
                className="flex-1 flex items-center gap-3.5 p-3 rounded-lg text-brand-success hover:bg-white/[0.03] hover:text-white transition-colors group disabled:opacity-60 text-left"
              >
                <div className="w-11 h-11 bg-brand-success/15 group-hover:bg-brand-success/25 rounded-lg flex items-center justify-center transition-colors shrink-0">
                  <FolderOpenIcon className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="text-base font-semibold">
                    {loadingVault === '__default__' ? 'Opening...' : 'Open Default Vault'}
                  </h3>
                  <p className="text-brand-text-dim text-xs mt-0.5">default_vault in app data</p>
                </div>
                <ArrowRightIcon className="w-5 h-5 opacity-50 group-hover:opacity-100 transition-opacity shrink-0" />
              </button>
            )}
          </div>
        </div>

        {recentVaults.length > 0 && (
          <>
            <h3 className="text-base font-semibold text-white">Recent Vaults</h3>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {recentVaults.map((vault) => {
                const stats = getVaultStats(vault.folderPath);
                const completionRate = stats.total > 0 ? (stats.completed / stats.total) * 100 : 0;
                const isLoading = loadingVault === vault.folderPath;

                return (
                  <div
                    key={vault.folderPath}
                    className="bg-brand-secondary p-4 rounded-xl border border-white/10 hover:border-brand-accent/40 transition-colors cursor-pointer group flex flex-col"
                    onClick={() => handleVaultClick(vault)}
                  >
                    <div className="flex items-start justify-between gap-3 mb-4">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 bg-brand-success/15 rounded-lg flex items-center justify-center shrink-0">
                          <FolderOpenIcon className="w-5 h-5 text-brand-success" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <h4 className="text-sm font-semibold text-white truncate group-hover:text-brand-accent transition-colors">
                            {vault.displayName}
                          </h4>
                          <p className="text-brand-text-dim text-[11px] truncate font-mono">
                            {vault.folderPath}
                          </p>
                        </div>
                      </div>

                      <button
                        onClick={(e) => handleRemoveVault(vault, e)}
                        className="opacity-0 group-hover:opacity-100 p-1.5 hover:bg-rose-500/15 rounded-md transition-all text-brand-text-dim hover:text-brand-error shrink-0"
                        title="Remove from recent vaults"
                      >
                        <TrashIcon className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-2 mb-3">
                      <div className="text-center p-2 bg-brand-primary/60 rounded-lg border border-white/5">
                        <div className="text-lg font-bold text-brand-accent tabular-nums">{stats.total}</div>
                        <div className="text-[10px] uppercase tracking-wider text-brand-text-dim">Total Items</div>
                      </div>
                      <div className="text-center p-2 bg-brand-primary/60 rounded-lg border border-white/5">
                        <div className="text-lg font-bold text-brand-success tabular-nums">{stats.completed}</div>
                        <div className="text-[10px] uppercase tracking-wider text-brand-text-dim">Completed</div>
                      </div>
                    </div>

                    {stats.total > 0 && (
                      <div className="mb-3">
                        <div className="w-full bg-brand-primary rounded-full h-1.5 overflow-hidden">
                          <div
                            className="bg-brand-success h-full rounded-full transition-all duration-500 ease-out"
                            style={{ width: `${completionRate}%` }}
                          />
                        </div>
                        <div className="flex justify-between text-[11px] text-brand-text-dim mt-1">
                          <span>{completionRate.toFixed(0)}% Complete</span>
                          <span className="tabular-nums">{stats.completed}/{stats.total}</span>
                        </div>
                      </div>
                    )}

                    <div className="flex items-center justify-between mt-auto pt-1">
                      <div className="flex items-center gap-1.5 text-brand-text-dim text-xs">
                        <ClockIcon className="w-3.5 h-3.5" />
                        <span>{formatLastUsed(vault.lastUsed)}</span>
                      </div>

                      {isLoading ? (
                        <div className="flex items-center gap-2 text-brand-accent">
                          <div className="w-3.5 h-3.5 border-2 border-brand-accent border-t-transparent rounded-full animate-spin"></div>
                          <span className="text-xs">Opening...</span>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5 text-brand-text-dim group-hover:text-brand-accent transition-colors">
                          <span className="text-xs">{isTauri() ? 'Open Vault' : 'Select Folder'}</span>
                          <ArrowRightIcon className="w-3.5 h-3.5" />
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}

        {recentVaults.length === 0 && (
          <div className="text-center py-10 text-brand-text-dim rounded-xl border border-white/10 bg-brand-secondary/40">
            <FolderOpenIcon className="w-12 h-12 mx-auto mb-3 opacity-40" />
            <h3 className="text-base font-semibold text-white mb-1">No Vaults Yet</h3>
            <p className="text-sm max-w-lg mx-auto">
              Create your first vault by selecting a folder. Empty folders are supported — you can import YouTube videos or add audio/subtitle pairs later.
            </p>
          </div>
        )}
      </div>
    </div>
  );
};

export default VaultLibrary;
