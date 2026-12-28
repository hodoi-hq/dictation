import React, { useState, useEffect, useCallback } from 'react';
import { VaultService, type VaultHandle } from '../services/vaultService';
import { isTauri } from '../services/runtime';
import { VaultMetadata } from '../types';
import {
  FolderOpenIcon,
  PlusIcon,
  ClockIcon,
  ExclamationTriangleIcon,
  TrashIcon
} from './icons';

interface VaultLibraryProps {
  activeVaultPath: string | null;
  onVaultSelected: (metadata: VaultMetadata, vaultHandle: VaultHandle) => void;
  onCreateNewVault: () => void;
  onDeleteVault: (folderPath: string) => void;
}

interface RecentVault {
  folderPath: string;
  displayName: string;
  lastUsed: string;
}

const VaultLibrary: React.FC<VaultLibraryProps> = ({
  activeVaultPath,
  onVaultSelected,
  onCreateNewVault,
  onDeleteVault,
}) => {
  const [recentVaults, setRecentVaults] = useState<RecentVault[]>([]);
  const [loadingVault, setLoadingVault] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [vaultToDelete, setVaultToDelete] = useState<RecentVault | null>(null);

  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [createName, setCreateName] = useState('');
  const [createParent, setCreateParent] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  useEffect(() => {
    setRecentVaults(VaultService.getRecentVaults());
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

  const handleConfirmDelete = () => {
    if (!vaultToDelete) return;
    onDeleteVault(vaultToDelete.folderPath);
    setRecentVaults(VaultService.getRecentVaults());
    setVaultToDelete(null);
  };

  const openCreateModal = () => {
    setCreateName('');
    setCreateParent('');
    setCreateError(null);
    setCreateModalOpen(true);
  };

  const handlePickParent = async () => {
    try {
      const folder = await VaultService.pickParentFolder();
      if (folder) setCreateParent(folder);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Failed to select parent folder');
    }
  };

  const handleCreateEmptyVault = async () => {
    const name = createName.trim();
    if (!name || !createParent) return;
    setCreating(true);
    setCreateError(null);
    try {
      const { metadata, handle } = await VaultService.createEmptyVault(createParent, name);
      setRecentVaults(VaultService.getRecentVaults());
      setCreateModalOpen(false);
      onVaultSelected(metadata, handle);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Failed to create vault');
    } finally {
      setCreating(false);
    }
  };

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
        <div className="flex flex-col sm:flex-row gap-3">
          {isTauri() && (
            <button
              type="button"
              onClick={openCreateModal}
              className="flex-1 flex items-center justify-center gap-2 px-4 py-3 rounded-lg bg-brand-accent text-brand-primary font-bold hover:bg-sky-300 transition-colors"
            >
              <PlusIcon className="w-5 h-5" />
              Create Empty Vault
            </button>
          )}
          <button
            type="button"
            onClick={onCreateNewVault}
            className="flex-1 flex items-center justify-center gap-2 px-4 py-3 rounded-lg bg-brand-elevated border border-white/10 hover:border-brand-accent/40 text-white font-bold transition-colors"
          >
            <FolderOpenIcon className="w-5 h-5" />
            Open Existing Folder
          </button>
        </div>

        {recentVaults.length > 0 && (
          <>
            <h3 className="text-base font-semibold text-white">Your Vaults</h3>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {recentVaults.map((vault) => {
                const stats = getVaultStats(vault.folderPath);
                const completionRate = stats.total > 0 ? (stats.completed / stats.total) * 100 : 0;
                const isLoading = loadingVault === vault.folderPath;
                const isActive = vault.folderPath === activeVaultPath;

                return (
                  <div
                    key={vault.folderPath}
                    className={`bg-brand-secondary p-4 rounded-xl border transition-colors flex flex-col ${
                      isActive ? 'border-brand-accent/50' : 'border-white/10 hover:border-brand-accent/40'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3 mb-4">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 bg-brand-success/15 rounded-lg flex items-center justify-center shrink-0">
                          <FolderOpenIcon className="w-5 h-5 text-brand-success" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <h4 className="text-sm font-semibold text-white truncate">{vault.displayName}</h4>
                            {isActive && (
                              <span className="shrink-0 rounded-full bg-brand-accent/15 border border-brand-accent/30 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-brand-accent">
                                Active
                              </span>
                            )}
                          </div>
                          <p className="text-brand-text-dim text-[11px] truncate font-mono" title={vault.folderPath}>
                            {vault.folderPath}
                          </p>
                        </div>
                      </div>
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

                    <div className="flex items-center gap-1.5 text-brand-text-dim text-xs mb-4">
                      <ClockIcon className="w-3.5 h-3.5" />
                      <span>Last used {formatLastUsed(vault.lastUsed)}</span>
                    </div>

                    <div className="flex items-center gap-2 mt-auto">
                      <button
                        type="button"
                        onClick={() => handleVaultClick(vault)}
                        disabled={isLoading}
                        className="flex-1 px-3 py-2 rounded-lg bg-brand-accent text-brand-primary text-sm font-bold hover:bg-sky-300 disabled:opacity-60 transition-colors"
                      >
                        {isLoading ? 'Opening...' : 'Open Vault'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setVaultToDelete(vault)}
                        className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-rose-500/30 bg-rose-500/10 text-sm font-semibold text-rose-300 hover:bg-rose-500/20 transition-colors"
                      >
                        <TrashIcon className="w-4 h-4" />
                        Delete
                      </button>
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
              Create an empty vault, or open any existing folder. Empty folders are supported — you can import YouTube videos or add audio/subtitle pairs later.
            </p>
          </div>
        )}
      </div>

      {createModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Create Empty Vault"
        >
          <div className="w-full max-w-md rounded-2xl border border-white/10 bg-brand-secondary p-6 space-y-4 shadow-2xl">
            <h3 className="text-lg font-semibold text-white">Create Empty Vault</h3>
            <div className="space-y-1.5">
              <label htmlFor="vault-modal-name" className="block text-sm font-medium text-brand-text">
                Vault Name
              </label>
              <input
                id="vault-modal-name"
                type="text"
                value={createName}
                onChange={(e) => setCreateName(e.target.value)}
                placeholder="e.g. English Listening, BBC 6 Minute..."
                className="w-full px-3 py-2 rounded-lg bg-brand-primary border border-white/10 text-white placeholder:text-brand-text-dim focus:outline-none focus:border-brand-accent"
              />
            </div>
            <div className="space-y-1.5">
              <span className="block text-sm font-medium text-brand-text">Parent Folder</span>
              <div className="flex items-center gap-2">
                <div className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-brand-primary border border-white/10 text-sm text-brand-text-dim font-mono truncate">
                  {createParent || 'No folder selected'}
                </div>
                <button
                  type="button"
                  onClick={handlePickParent}
                  className="px-3 py-2 rounded-lg bg-brand-elevated border border-white/10 hover:border-brand-accent/40 text-sm font-semibold text-white transition-colors shrink-0"
                >
                  Choose Folder
                </button>
              </div>
            </div>
            {createError && (
              <p className="text-sm text-brand-error">{createError}</p>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCreateModalOpen(false)}
                disabled={creating}
                className="px-4 py-2 rounded-lg border border-white/10 text-sm text-brand-text hover:border-white/20 disabled:opacity-60 transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleCreateEmptyVault}
                disabled={creating || !createName.trim() || !createParent}
                className="px-4 py-2 rounded-lg bg-brand-accent text-brand-primary text-sm font-bold hover:bg-sky-300 disabled:opacity-50 transition-colors"
              >
                {creating ? 'Creating...' : 'Create Empty Vault'}
              </button>
            </div>
          </div>
        </div>
      )}

      {vaultToDelete && (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Remove Vault"
        >
          <div className="w-full max-w-md rounded-2xl border border-white/10 bg-brand-secondary p-6 space-y-4 shadow-2xl">
            <h3 className="text-lg font-semibold text-white">Remove Vault</h3>
            <p className="text-sm text-brand-text-dim">
              Remove &quot;{vaultToDelete.displayName}&quot; from HODOI Dictation? Your audio, subtitles, and files in &quot;{vaultToDelete.folderPath}&quot; will stay safely on your computer.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setVaultToDelete(null)}
                className="px-4 py-2 rounded-lg border border-white/10 text-sm text-brand-text hover:border-white/20 transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-lg bg-rose-500/20 border border-rose-500/40 text-sm font-bold text-rose-200 hover:bg-rose-500/30 transition-colors"
              >
                Remove Vault
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default VaultLibrary;
