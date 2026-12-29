import React, { useState, useCallback } from 'react';
import {
  VaultService,
  type ManagedVaultSummary,
  type VaultHandle,
} from '../services/vaultService';
import { isTauri } from '../services/runtime';
import { VaultMetadata } from '../types';
import { useI18n } from '../i18n';
import {
  ArrowDownTrayIcon,
  ArrowUpTrayIcon,
  FolderOpenIcon,
  PlusIcon,
  ClockIcon,
  ExclamationTriangleIcon,
  TrashIcon
} from './icons';

interface VaultLibraryProps {
  vaults: ManagedVaultSummary[];
  vaultsDir: string | null;
  activeVaultPath: string | null;
  onVaultSelected: (metadata: VaultMetadata, vaultHandle: VaultHandle) => void;
  onDeleteVault: (folderPath: string) => Promise<void>;
  onRefreshVaults: () => Promise<void>;
}

const VaultLibrary: React.FC<VaultLibraryProps> = ({
  vaults,
  vaultsDir,
  activeVaultPath,
  onVaultSelected,
  onDeleteVault,
  onRefreshVaults,
}) => {
  const { t } = useI18n();
  const [loadingVault, setLoadingVault] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [exportedPath, setExportedPath] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [exportingPath, setExportingPath] = useState<string | null>(null);
  const [vaultToDelete, setVaultToDelete] = useState<ManagedVaultSummary | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [createName, setCreateName] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const handleVaultClick = useCallback(async (vault: ManagedVaultSummary) => {
    if (!VaultService.isFileSystemAccessSupported()) {
      setError(t('vaultLibrary.browserUnsupported'));
      return;
    }

    try {
      setLoadingVault(vault.folder_path);
      setError(null);

      if (isTauri()) {
        const vaultHandle = VaultService.openFolderByPath(vault.folder_path);
        const updatedMetadata = await VaultService.rescanVault(vaultHandle);
        await onRefreshVaults();
        onVaultSelected(updatedMetadata, vaultHandle);
        return;
      }

      const cachedMetadata = VaultService.loadVaultMetadataFromStorage(vault.folder_path);
      if (!cachedMetadata) {
        setError(t('vaultLibrary.metadataNotFound'));
        return;
      }

      const shouldContinue = confirm(
        t('vaultLibrary.grantAccessPrompt', {
          name: vault.display_name,
          path: vault.folder_path,
        })
      );
      if (!shouldContinue) return;

      const vaultHandle = await VaultService.selectFolder();
      if (!vaultHandle) return;

      const scanResult = await VaultService.scanFolder(vaultHandle);
      const updatedMetadata = await VaultService.loadOrCreateVaultMetadata(vaultHandle, scanResult);
      updatedMetadata.folder_path = vaultHandle.name;
      if (updatedMetadata.folder_display_name === vault.folder_path) {
        updatedMetadata.folder_display_name = vault.display_name;
      }
      await VaultService.saveVaultMetadata(vaultHandle, updatedMetadata);
      VaultService.addToRecentVaults(updatedMetadata);
      onVaultSelected(updatedMetadata, vaultHandle);
    } catch (err) {
      console.error('Error opening vault:', err);
      setError(err instanceof Error ? err.message : t('vaultLibrary.failedOpen'));
    } finally {
      setLoadingVault(null);
    }
  }, [onVaultSelected, onRefreshVaults, t]);

  const handleImportVault = async () => {
    setImporting(true);
    setError(null);
    try {
      const imported = await VaultService.importVaultZip();
      if (!imported) return;
      await onRefreshVaults();
      onVaultSelected(imported.metadata, imported.handle);
    } catch (err) {
      console.error('Error importing vault:', err);
      setError(err instanceof Error ? err.message : t('vaultLibrary.importFailed'));
    } finally {
      setImporting(false);
    }
  };

  const handleOpenVaultFolder = async (folderPath: string) => {
    setError(null);
    try {
      await VaultService.openFolderInFileManager(folderPath);
    } catch (err) {
      console.error('Error opening vault folder:', err);
      setError(err instanceof Error ? err.message : t('settings.openFolderFailed'));
    }
  };

  const handleExportVault = async (vault: ManagedVaultSummary) => {
    setExportingPath(vault.folder_path);
    setError(null);
    setExportedPath(null);
    try {
      const savedPath = await VaultService.exportVaultZip(vault.folder_path, vault.display_name);
      if (savedPath) setExportedPath(savedPath);
    } catch (err) {
      console.error('Error exporting vault:', err);
      setError(err instanceof Error ? err.message : t('vaultLibrary.exportFailed'));
    } finally {
      setExportingPath(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!vaultToDelete || deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await onDeleteVault(vaultToDelete.folder_path);
      setVaultToDelete(null);
    } catch (err) {
      console.error('Error deleting vault:', err);
      setDeleteError(err instanceof Error ? err.message : t('vaultLibrary.deleteFailed'));
    } finally {
      setDeleting(false);
    }
  };

  const openCreateModal = () => {
    setCreateName('');
    setCreateError(null);
    setCreateModalOpen(true);
  };

  const handleCreateEmptyVault = async () => {
    const name = createName.trim();
    if (!name) return;
    setCreating(true);
    setCreateError(null);
    try {
      const { metadata, handle } = await VaultService.createManagedVault(name);
      setCreateModalOpen(false);
      await onRefreshVaults();
      onVaultSelected(metadata, handle);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : t('vaultLibrary.failedCreate'));
    } finally {
      setCreating(false);
    }
  };

  const formatLastUsed = (lastUsed: string) => {
    const date = new Date(lastUsed);
    const now = new Date();
    const diffTime = Math.abs(now.getTime() - date.getTime());
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

    if (diffDays === 1) return t('common.today');
    if (diffDays === 2) return t('common.yesterday');
    if (diffDays <= 7) return t('vaultLibrary.daysAgo', { count: diffDays - 1 });
    if (diffDays <= 30) return t('vaultLibrary.weeksAgo', { count: Math.ceil((diffDays - 1) / 7) });
    return date.toLocaleDateString();
  };

  return (
    <div className="space-y-5">
      {error && (
        <div className="p-4 bg-rose-950/40 border border-rose-500/40 rounded-2xl">
          <div className="flex items-start gap-3">
            <ExclamationTriangleIcon className="w-5 h-5 text-brand-error shrink-0 mt-0.5" />
            <div>
              <p className="text-rose-200 font-semibold text-sm">{t('common.error')}</p>
              <p className="text-rose-300/80 text-sm mt-1">{error}</p>
            </div>
          </div>
        </div>
      )}

      {exportedPath && (
        <div className="p-4 bg-emerald-950/40 border border-emerald-500/40 rounded-2xl text-sm text-emerald-200 break-all">
          {t('vaultLibrary.exportedTo', { path: exportedPath })}
        </div>
      )}

      <div className="space-y-5">
        <div className="flex flex-col sm:flex-row gap-3">
          <button
            type="button"
            onClick={openCreateModal}
            className="flex-1 flex items-center justify-center gap-2 px-4 py-3 rounded-full bg-white text-black font-semibold hover:bg-neutral-200 transition-colors"
          >
            <PlusIcon className="w-5 h-5" />
            {t('vaultLibrary.createEmptyVault')}
          </button>
          <button
            type="button"
            onClick={handleImportVault}
            disabled={importing}
            className="flex-1 flex items-center justify-center gap-2 px-4 py-3 rounded-full bg-white/[0.06] border border-white/[0.08] hover:bg-white/[0.11] text-white font-semibold disabled:opacity-60 transition-colors"
          >
            <ArrowUpTrayIcon className="w-5 h-5" />
            {importing ? t('vaultLibrary.importing') : t('vaultLibrary.importVaultZip')}
          </button>
          {vaultsDir && (
            <button
              type="button"
              onClick={() => {
                setError(null);
                VaultService.openFolderInFileManager(vaultsDir).catch((err) => {
                  setError(err instanceof Error ? err.message : t('vaultLibrary.openFolderFailed'));
                });
              }}
              className="flex items-center justify-center gap-2 px-4 py-3 rounded-full bg-white/[0.03] border border-white/[0.08] hover:bg-white/[0.07] text-sm text-brand-text-dim hover:text-white transition-colors"
            >
              <FolderOpenIcon className="w-4 h-4" />
              {t('vaultLibrary.openDataFolder')}
            </button>
          )}
        </div>

        {vaults.length > 0 && (
          <>
            <h3 className="text-base font-semibold text-white">{t('nav.yourVaults')}</h3>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {vaults.map((vault) => {
                const total = vault.total_items;
                const completed = vault.completed_items;
                const completionRate = total > 0 ? (completed / total) * 100 : 0;
                const isLoading = loadingVault === vault.folder_path;
                const isActive = vault.folder_path === activeVaultPath;
                const isExporting = exportingPath === vault.folder_path;

                return (
                  <div
                    key={vault.folder_path}
                    className={`rounded-2xl p-4 border transition-colors flex flex-col ${
                      isActive
                        ? 'border-brand-accent/40 bg-white/[0.07]'
                        : 'border-white/[0.06] bg-white/[0.035] hover:bg-white/[0.055] hover:border-white/[0.12]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3 mb-4">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 bg-emerald-500/15 border border-emerald-400/20 rounded-xl flex items-center justify-center shrink-0">
                          <FolderOpenIcon className="w-5 h-5 text-brand-success" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <h4 className="text-sm font-semibold text-white truncate">{vault.display_name}</h4>
                            {isActive && (
                              <span className="shrink-0 rounded-full bg-brand-success/15 border border-brand-success/30 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-brand-success">
                                {t('vaultLibrary.active')}
                              </span>
                            )}
                          </div>
                          <p className="text-brand-text-dim text-[11px] truncate font-mono" title={vault.folder_path}>
                            {vault.folder_path}
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 mb-3">
                      <div className="text-center p-2.5 bg-black/30 rounded-xl border border-white/[0.05]">
                        <div className="text-lg font-bold text-brand-accent tabular-nums">{total}</div>
                        <div className="text-[10px] uppercase tracking-wider text-brand-text-dim">{t('vaultLibrary.totalItems')}</div>
                      </div>
                      <div className="text-center p-2.5 bg-black/30 rounded-xl border border-white/[0.05]">
                        <div className="text-lg font-bold text-brand-success tabular-nums">{completed}</div>
                        <div className="text-[10px] uppercase tracking-wider text-brand-text-dim">{t('common.completed')}</div>
                      </div>
                    </div>

                    <div className="mb-3">
                      <div className="w-full bg-white/[0.06] rounded-full h-1.5 overflow-hidden">
                        <div
                          className="bg-brand-success h-full rounded-full transition-all duration-500 ease-out"
                          style={{ width: `${completionRate}%` }}
                        />
                      </div>
                      <div className="flex justify-between text-[11px] text-brand-text-dim mt-1">
                        <span>{t('vaultLibrary.percentComplete', { percent: completionRate.toFixed(0) })}</span>
                        <span className="tabular-nums">{completed}/{total}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 text-brand-text-dim text-xs mb-4">
                      <ClockIcon className="w-3.5 h-3.5" />
                      <span>{t('vaultLibrary.lastUsed', { when: formatLastUsed(vault.updated_at) })}</span>
                    </div>

                    <div className="flex items-center gap-2 mt-auto">
                      <button
                        type="button"
                        onClick={() => handleVaultClick(vault)}
                        disabled={isLoading}
                        className="flex-1 px-3 py-2 rounded-full bg-white text-black text-sm font-semibold hover:bg-neutral-200 disabled:opacity-60 transition-colors"
                      >
                        {isLoading ? t('vaultLibrary.opening') : t('vaultLibrary.openVault')}
                      </button>
                      {isTauri() && (
                        <button
                          type="button"
                          onClick={() => handleOpenVaultFolder(vault.folder_path)}
                          className="p-2 rounded-full bg-white/[0.06] border border-white/[0.08] hover:bg-white/[0.11] text-white transition-colors shrink-0"
                          title={t('settings.openFolder')}
                          aria-label={t('settings.openFolder')}
                        >
                          <FolderOpenIcon className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleExportVault(vault)}
                        disabled={isExporting}
                        className="flex items-center gap-1.5 px-3 py-2 rounded-full bg-white/[0.06] border border-white/[0.08] hover:bg-white/[0.11] text-sm font-semibold text-white disabled:opacity-60 transition-colors"
                        title={t('vaultLibrary.export')}
                      >
                        <ArrowDownTrayIcon className="w-4 h-4" />
                        {isExporting ? t('vaultLibrary.exporting') : t('vaultLibrary.export')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDeleteError(null);
                          setVaultToDelete(vault);
                        }}
                        className="flex items-center gap-1.5 px-3 py-2 rounded-full border border-rose-500/25 bg-rose-500/10 text-sm font-semibold text-rose-300 hover:bg-rose-500/20 transition-colors"
                      >
                        <TrashIcon className="w-4 h-4" />
                        {t('common.delete')}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}

        {vaults.length === 0 && (
          <div className="text-center py-10 text-brand-text-dim rounded-2xl border border-white/[0.07] bg-white/[0.03]">
            <FolderOpenIcon className="w-12 h-12 mx-auto mb-3 opacity-40" />
            <h3 className="text-base font-semibold text-white mb-1">{t('nav.noVaultsYet')}</h3>
            <p className="text-sm max-w-lg mx-auto">
              {t('vaultLibrary.emptyHint')}
            </p>
          </div>
        )}
      </div>

      {createModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={t('vaultLibrary.createEmptyVault')}
        >
          <div className="w-full max-w-md rounded-2xl border border-white/[0.08] bg-brand-elevated p-6 space-y-4 shadow-2xl">
            <h3 className="text-lg font-semibold text-white">{t('vaultLibrary.createEmptyVault')}</h3>
            <div className="space-y-1.5">
              <label htmlFor="vault-modal-name" className="block text-sm font-medium text-brand-text">
                {t('onboarding.vaultName')}
              </label>
              <input
                id="vault-modal-name"
                type="text"
                value={createName}
                onChange={(e) => setCreateName(e.target.value)}
                placeholder={t('onboarding.vaultNamePlaceholder')}
                className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/[0.08] text-white placeholder:text-brand-text-dim focus:outline-none focus:border-brand-accent/60 focus:ring-2 focus:ring-brand-accent/20"
              />
            </div>
            {createError && (
              <p className="text-sm text-brand-error">{createError}</p>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCreateModalOpen(false)}
                disabled={creating}
                className="px-4 py-2 rounded-full bg-white/[0.06] border border-white/[0.08] text-sm text-brand-text hover:bg-white/[0.11] disabled:opacity-60 transition-colors"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                onClick={handleCreateEmptyVault}
                disabled={creating || !createName.trim()}
                className="px-4 py-2 rounded-full bg-white text-black text-sm font-semibold hover:bg-neutral-200 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                {creating ? t('onboarding.creating') : t('vaultLibrary.createEmptyVault')}
              </button>
            </div>
          </div>
        </div>
      )}

      {vaultToDelete && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => {
            if (!deleting) {
              setVaultToDelete(null);
              setDeleteError(null);
            }
          }}
          role="dialog"
          aria-modal="true"
          aria-label={t('vaultLibrary.deleteConfirmTitle')}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-white/[0.08] bg-brand-elevated p-6 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg font-semibold text-white">{t('vaultLibrary.deleteConfirmTitle')}</h3>
            <p className="text-sm text-brand-text-dim">
              {t('vaultLibrary.deleteConfirmDesc')}
            </p>
            <p className="text-xs font-mono text-brand-text break-all">
              {vaultToDelete.display_name} · {vaultToDelete.folder_path}
            </p>
            {deleteError && (
              <div className="rounded-xl border border-rose-500/40 bg-rose-950/40 p-3 text-xs text-brand-error">
                {deleteError}
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setVaultToDelete(null);
                  setDeleteError(null);
                }}
                disabled={deleting}
                className="px-4 py-2 rounded-full bg-white/[0.06] border border-white/[0.08] text-sm text-brand-text hover:bg-white/[0.11] disabled:opacity-60 transition-colors"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={deleting}
                className="px-4 py-2 rounded-full bg-rose-500/20 border border-rose-500/40 text-sm font-semibold text-rose-200 hover:bg-rose-500/30 disabled:opacity-60 transition-colors"
              >
                {deleting ? t('vaultLibrary.deleting') : t('vaultLibrary.removeVault')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default VaultLibrary;
