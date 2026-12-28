import React, { useState, useEffect, useCallback } from 'react';
import { VaultService, type VaultHandle } from '../services/vaultService';
import { isTauri } from '../services/runtime';
import { VaultMetadata } from '../types';
import { 
  FolderOpenIcon, 
  PlusIcon, 
  ClockIcon, 
  CheckCircleIcon,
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
    <div className="max-w-4xl mx-auto">
      <div className="text-center mb-6">
        {isTauri() ? (
          <div className="bg-blue-900/30 border border-blue-500/50 rounded-lg p-4 text-sm text-blue-200">
            <p>
              Recent vaults open directly from your computer with one click. Your progress is stored in the vault folder.
            </p>
          </div>
        ) : (
          <div className="bg-blue-900/30 border border-blue-500/50 rounded-lg p-4 text-sm text-blue-200">
            <p className="mb-2">
              <strong>📁 Folder Access Required:</strong> Due to browser security, you'll need to select your vault folder each time.
            </p>
            <p>
              Your progress is safely stored and will be preserved when you select the correct folder.
            </p>
          </div>
        )}
      </div>

      {/* Error Display */}
      {error && (
        <div className="mb-6 p-4 bg-red-900/50 border border-red-500 rounded-md">
          <div className="flex items-start gap-3">
            <ExclamationTriangleIcon className="w-6 h-6 text-red-400 shrink-0 mt-0.5" />
            <div>
              <p className="text-red-200 font-semibold">Error</p>
              <p className="text-red-300 text-sm mt-1">{error}</p>
            </div>
          </div>
        </div>
      )}

      <div className="space-y-6">
        {/* Create New Vault Button */}
        <div className="bg-brand-secondary p-6 rounded-lg shadow-lg border-2 border-dashed border-brand-accent/30 hover:border-brand-accent/60 transition-all">
          <div className="flex flex-col md:flex-row gap-4">
            <button
              onClick={onCreateNewVault}
              className="flex-1 flex items-center justify-center gap-4 p-4 text-brand-accent hover:text-white transition-colors group"
            >
              <div className="w-16 h-16 bg-brand-accent/20 group-hover:bg-brand-accent/30 rounded-full flex items-center justify-center transition-colors">
                <PlusIcon className="w-8 h-8" />
              </div>
              <div className="text-left">
                <h3 className="text-xl font-semibold">Create New Vault</h3>
                <p className="text-brand-text-dim text-sm mt-1">
                  Select any folder to open as a vault
                </p>
              </div>
              <ArrowRightIcon className="w-6 h-6 opacity-50 group-hover:opacity-100 transition-opacity" />
            </button>
            {isTauri() && (
              <button
                onClick={handleOpenDefaultVault}
                disabled={loadingVault === '__default__'}
                className="flex-1 flex items-center justify-center gap-4 p-4 text-green-400 hover:text-white transition-colors group disabled:opacity-60"
              >
                <div className="w-16 h-16 bg-green-500/20 group-hover:bg-green-500/30 rounded-full flex items-center justify-center transition-colors">
                  <FolderOpenIcon className="w-8 h-8" />
                </div>
                <div className="text-left">
                  <h3 className="text-xl font-semibold">
                    {loadingVault === '__default__' ? 'Opening...' : 'Open Default Vault'}
                  </h3>
                  <p className="text-brand-text-dim text-sm mt-1">
                    default_vault in app data
                  </p>
                </div>
                <ArrowRightIcon className="w-6 h-6 opacity-50 group-hover:opacity-100 transition-opacity" />
              </button>
            )}
          </div>
        </div>

        {/* Recent Vaults */}
        {recentVaults.length > 0 && (
          <>
            <div className="border-t border-brand-primary/50 pt-6">
              <h3 className="text-xl font-semibold text-white mb-4">Recent Vaults</h3>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {recentVaults.map((vault) => {
                const stats = getVaultStats(vault.folderPath);
                const completionRate = stats.total > 0 ? (stats.completed / stats.total) * 100 : 0;
                const isLoading = loadingVault === vault.folderPath;

                return (
                  <div
                    key={vault.folderPath}
                    className="bg-brand-secondary p-6 rounded-lg shadow-lg hover:shadow-xl transition-all cursor-pointer group border border-transparent hover:border-brand-accent/30"
                    onClick={() => handleVaultClick(vault)}
                  >
                    <div className="flex items-start justify-between mb-4">
                      <div className="flex items-center gap-3">
                        <div className="w-12 h-12 bg-green-500/20 rounded-lg flex items-center justify-center">
                          <FolderOpenIcon className="w-6 h-6 text-green-400" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <h4 className="text-lg font-semibold text-white truncate group-hover:text-brand-accent transition-colors">
                            {vault.displayName}
                          </h4>
                          <p className="text-brand-text-dim text-sm truncate">
                            {vault.folderPath}
                          </p>
                        </div>
                      </div>
                      
                      <button
                        onClick={(e) => handleRemoveVault(vault, e)}
                        className="opacity-0 group-hover:opacity-100 p-2 hover:bg-red-500/20 rounded-md transition-all text-red-400 hover:text-red-300"
                        title="Remove from recent vaults"
                      >
                        <TrashIcon className="w-4 h-4" />
                      </button>
                    </div>

                    {/* Stats */}
                    <div className="grid grid-cols-2 gap-4 mb-4">
                      <div className="text-center p-2 bg-brand-primary/50 rounded-md">
                        <div className="text-lg font-bold text-brand-accent">{stats.total}</div>
                        <div className="text-xs text-brand-text-dim">Total Items</div>
                      </div>
                      <div className="text-center p-2 bg-brand-primary/50 rounded-md">
                        <div className="text-lg font-bold text-green-400">{stats.completed}</div>
                        <div className="text-xs text-brand-text-dim">Completed</div>
                      </div>
                    </div>

                    {/* Progress Bar */}
                    {stats.total > 0 && (
                      <div className="mb-4">
                        <div className="w-full bg-brand-primary rounded-full h-2">
                          <div 
                            className="bg-linear-to-r from-green-500 to-green-400 h-2 rounded-full transition-all duration-500 ease-out" 
                            style={{width: `${completionRate}%`}}
                          />
                        </div>
                        <div className="flex justify-between text-xs text-brand-text-dim mt-1">
                          <span>{completionRate.toFixed(0)}% Complete</span>
                          <span>{stats.completed}/{stats.total}</span>
                        </div>
                      </div>
                    )}

                    {/* Last Used */}
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2 text-brand-text-dim text-sm">
                        <ClockIcon className="w-4 h-4" />
                        <span>{formatLastUsed(vault.lastUsed)}</span>
                      </div>
                      
                      {isLoading ? (
                        <div className="flex items-center gap-2 text-brand-accent">
                          <div className="w-4 h-4 border-2 border-brand-accent border-t-transparent rounded-full animate-spin"></div>
                          <span className="text-sm">Opening...</span>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2 text-brand-text-dim group-hover:text-brand-accent transition-colors">
                          <span className="text-sm">{isTauri() ? 'Open Vault' : 'Select Folder'}</span>
                          <ArrowRightIcon className="w-4 h-4" />
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}

        {/* Empty State */}
        {recentVaults.length === 0 && (
          <div className="text-center py-12 text-brand-text-dim">
            <FolderOpenIcon className="w-16 h-16 mx-auto mb-4 opacity-50" />
            <h3 className="text-lg font-semibold text-white mb-2">No Vaults Yet</h3>
            <p className="text-sm">
              Create your first vault by selecting a folder. Empty folders are supported — you can import YouTube videos or add audio/subtitle pairs later.
            </p>
          </div>
        )}
      </div>
    </div>
  );
};

export default VaultLibrary;
