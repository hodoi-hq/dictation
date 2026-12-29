import React, { useState, useCallback } from 'react';
import { VaultService, type VaultHandle } from '../services/vaultService';
import { VaultMetadata, VaultScanResult } from '../types';
import { useI18n } from '../i18n';
import { FolderOpenIcon, ExclamationTriangleIcon, CheckCircleIcon, SpinnerIcon } from './icons';

interface VaultSelectorProps {
  onVaultSelected: (metadata: VaultMetadata, vaultHandle: VaultHandle) => void;
}

interface ScanStatus {
  isScanning: boolean;
  error: string | null;
  scanResult: (VaultScanResult & { hasExistingVault: boolean }) | null;
  vaultHandle: VaultHandle | null;
}

const VaultSelector: React.FC<VaultSelectorProps> = ({ onVaultSelected }) => {
  const { t } = useI18n();
  const [scanStatus, setScanStatus] = useState<ScanStatus>({
    isScanning: false,
    error: null,
    scanResult: null,
    vaultHandle: null
  });

  const handleSelectFolder = useCallback(async () => {
    if (!VaultService.isFileSystemAccessSupported()) {
      setScanStatus(prev => ({
        ...prev,
        error: t('vaultSelector.browserUnsupportedError')
      }));
      return;
    }

    try {
      setScanStatus({
        isScanning: true,
        error: null,
        scanResult: null,
        vaultHandle: null
      });

      // Select folder
      const vaultHandle = await VaultService.selectFolder();
      if (!vaultHandle) {
        setScanStatus({
          isScanning: false,
          error: null,
          scanResult: null,
          vaultHandle: null
        });
        return; // User cancelled
      }

      // Scan folder for audio/subtitle pairs (empty folders are valid vaults)
      const scanResult = await VaultService.scanFolder(vaultHandle);

      setScanStatus({
        isScanning: false,
        error: null,
        scanResult,
        vaultHandle
      });

    } catch (error) {
      console.error('Error selecting folder:', error);
      setScanStatus({
        isScanning: false,
        error: error instanceof Error ? error.message : t('vaultSelector.selectFolderError'),
        scanResult: null,
        vaultHandle: null
      });
    }
  }, [t]);

  const handleCreateVault = useCallback(async () => {
    if (!scanStatus.vaultHandle || !scanStatus.scanResult) return;

    try {
      setScanStatus(prev => ({ ...prev, isScanning: true, error: null }));

      // Load or create vault metadata
      const metadata = await VaultService.loadOrCreateVaultMetadata(
        scanStatus.vaultHandle,
        scanStatus.scanResult
      );

      // Save metadata (this will now write to the actual folder)
      await VaultService.saveVaultMetadata(scanStatus.vaultHandle, metadata);

      // Add to recent vaults
      VaultService.addToRecentVaults(metadata);

      // Notify parent component
      onVaultSelected(metadata, scanStatus.vaultHandle);

    } catch (error) {
      console.error('Error creating vault:', error);
      setScanStatus(prev => ({
        ...prev,
        isScanning: false,
        error: error instanceof Error ? error.message : t('vaultSelector.createVaultError')
      }));
    }
  }, [scanStatus.vaultHandle, scanStatus.scanResult, onVaultSelected, t]);

  const handleLoadExistingVault = useCallback(async () => {
    if (!scanStatus.vaultHandle || !scanStatus.scanResult) return;

    try {
      setScanStatus(prev => ({ ...prev, isScanning: true, error: null }));

      // Load existing vault metadata and update with any new items
      const metadata = await VaultService.loadOrCreateVaultMetadata(
        scanStatus.vaultHandle,
        scanStatus.scanResult
      );

      // Save updated metadata back to the folder
      await VaultService.saveVaultMetadata(scanStatus.vaultHandle, metadata);

      // Add to recent vaults
      VaultService.addToRecentVaults(metadata);

      // Notify parent component
      onVaultSelected(metadata, scanStatus.vaultHandle);

    } catch (error) {
      console.error('Error loading existing vault:', error);
      setScanStatus(prev => ({
        ...prev,
        isScanning: false,
        error: error instanceof Error ? error.message : t('vaultSelector.loadVaultError')
      }));
    }
  }, [scanStatus.vaultHandle, scanStatus.scanResult, onVaultSelected, t]);

  const renderScanResults = () => {
    if (!scanStatus.scanResult) return null;

    const { pairs, audioFiles, srtFiles, hasExistingVault } = scanStatus.scanResult;

    return (
      <div className="mt-6 p-5 bg-black/30 rounded-2xl border border-white/[0.06]">
        <div className="flex items-center gap-3 mb-3">
          <h3 className="text-lg font-semibold text-white">{t('vaultSelector.folderScanResults')}</h3>
          {hasExistingVault && (
            <div className="flex items-center gap-1 px-2.5 py-1 bg-brand-success/15 text-brand-success border border-brand-success/30 rounded-full text-sm">
              <CheckCircleIcon className="w-4 h-4" />
              <span>{t('vaultSelector.existingVaultFound')}</span>
            </div>
          )}
        </div>
        
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
          <div className="text-center p-3 bg-white/[0.03] rounded-xl border border-white/[0.05]">
            <div className="text-2xl font-bold text-brand-accent">{audioFiles.length}</div>
            <div className="text-sm text-brand-text-dim">{t('vaultSelector.audioFiles')}</div>
          </div>
          <div className="text-center p-3 bg-white/[0.03] rounded-xl border border-white/[0.05]">
            <div className="text-2xl font-bold text-brand-accent">{srtFiles.length}</div>
            <div className="text-sm text-brand-text-dim">{t('vaultSelector.subtitleFiles')}</div>
          </div>
          <div className="text-center p-3 bg-white/[0.03] rounded-xl border border-white/[0.05]">
            <div className="text-2xl font-bold text-green-400">{pairs.length}</div>
            <div className="text-sm text-brand-text-dim">{t('vaultSelector.matchedPairs')}</div>
          </div>
        </div>

        {pairs.length > 0 && (
          <div className="mb-4">
            <h4 className="text-md font-semibold text-white mb-2">{t('vaultSelector.practiceItemsFound')}</h4>
            <div className="max-h-40 overflow-y-auto space-y-1">
              {pairs.map((pair) => (
                <div key={pair.id} className="flex items-center gap-2 p-2 bg-white/[0.03] rounded-lg text-sm">
                  <CheckCircleIcon className="w-4 h-4 text-green-400 shrink-0" />
                  <span className="text-brand-text font-mono">{pair.id}</span>
                  <span className="text-brand-text-dim">→</span>
                  <span className="text-brand-text-dim text-xs">{pair.audioFile} + {pair.srtFile}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Action Buttons */}
        <div className="space-y-3">
          {hasExistingVault ? (
            <>
              {/* Primary action for existing vault */}
              <button
                onClick={handleLoadExistingVault}
                disabled={scanStatus.isScanning}
                className="w-full px-6 py-3 bg-white text-black font-semibold rounded-full hover:bg-neutral-200 disabled:bg-white/10 disabled:text-white/35 disabled:cursor-not-allowed transition-colors"
              >
                {scanStatus.isScanning ? (
                  <span className="flex items-center justify-center gap-2">
                    <SpinnerIcon className="w-5 h-5" />
                    {t('vaultSelector.loadingExistingVault')}
                  </span>
                ) : (
                  <span className="flex items-center justify-center gap-2">
                    <CheckCircleIcon className="w-5 h-5" />
                    {t('vaultSelector.openExistingVaultItems', { count: pairs.length })}
                  </span>
                )}
              </button>
              
              {/* Secondary action to recreate */}
              <button
                onClick={handleCreateVault}
                disabled={scanStatus.isScanning}
                className="w-full px-6 py-3 bg-rose-500/10 border border-rose-500/30 text-rose-200 font-semibold rounded-full hover:bg-rose-500/20 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                {scanStatus.isScanning ? (
                  <span className="flex items-center justify-center gap-2">
                    <SpinnerIcon className="w-5 h-5" />
                    {t('vaultSelector.recreatingVault')}
                  </span>
                ) : (
                  <span className="flex items-center justify-center gap-2">
                    <ExclamationTriangleIcon className="w-5 h-5" />
                    {t('vaultSelector.recreateVault')}
                  </span>
                )}
              </button>
              
              <p className="text-xs text-brand-text-dim text-center">
                💡 {t('vaultSelector.openPreservesNote')}
                <br />
                ⚠️ {t('vaultSelector.recreateResetsNote')}
              </p>
            </>
          ) : (
            <>
              {/* Create new vault */}
              <button
                onClick={handleCreateVault}
                disabled={scanStatus.isScanning}
                className="w-full px-6 py-3 bg-white text-black font-semibold rounded-full hover:bg-neutral-200 disabled:bg-white/10 disabled:text-white/35 disabled:cursor-not-allowed transition-colors"
              >
                {scanStatus.isScanning ? (
                  <span className="flex items-center justify-center gap-2">
                    <SpinnerIcon className="w-5 h-5" />
                    {t('vaultSelector.creatingNewVault')}
                  </span>
                ) : (
                  t('vaultSelector.createNewVaultItems', { count: pairs.length })
                )}
              </button>
            </>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="max-w-4xl mx-auto">
      <div className="text-center mb-6">
        <p className="text-brand-text-dim text-sm">
          {t('vaultSelector.folderHint')}
        </p>
      </div>

      {/* Folder Selection */}
      <div className="bg-white/[0.035] border border-white/[0.07] rounded-2xl p-6 mb-6">
        <div className="text-center">
          <FolderOpenIcon className="w-16 h-16 text-brand-accent mx-auto mb-4" />
          
          {!VaultService.isFileSystemAccessSupported() ? (
            <div className="p-4 bg-rose-950/40 border border-rose-500/40 rounded-xl">
              <ExclamationTriangleIcon className="w-8 h-8 text-red-400 mx-auto mb-2" />
              <p className="text-red-200 font-semibold">{t('vaultSelector.browserNotSupported')}</p>
              <p className="text-red-300 text-sm mt-1">
                {t('vaultSelector.browserNotSupportedDesc')}
              </p>
            </div>
          ) : (
            <button
              onClick={handleSelectFolder}
              disabled={scanStatus.isScanning}
              className="px-8 py-4 bg-white text-black font-semibold rounded-full hover:bg-neutral-200 disabled:bg-white/10 disabled:text-white/35 disabled:cursor-not-allowed transition-colors text-lg"
            >
              {scanStatus.isScanning ? (
                <span className="flex items-center justify-center gap-3">
                  <SpinnerIcon className="w-6 h-6" />
                  {t('vaultSelector.scanningFolder')}
                </span>
              ) : (
                t('vaultSelector.selectPracticeFolder')
              )}
            </button>
          )}
        </div>

        {/* Error Display */}
        {scanStatus.error && (
          <div className="mt-4 p-4 bg-rose-950/40 border border-rose-500/40 rounded-xl">
            <div className="flex items-start gap-3">
              <ExclamationTriangleIcon className="w-6 h-6 text-red-400 shrink-0 mt-0.5" />
              <div>
                <p className="text-red-200 font-semibold">{t('vaultSelector.error')}</p>
                <p className="text-red-300 text-sm mt-1">{scanStatus.error}</p>
              </div>
            </div>
          </div>
        )}

        {/* Scan Results */}
        {renderScanResults()}
      </div>

      {/* Instructions */}
      <div className="bg-white/[0.025] border border-white/[0.06] rounded-2xl p-6">
        <h3 className="text-lg font-semibold text-white mb-3">{t('vaultSelector.howItWorks')}</h3>
        <div className="space-y-3 text-brand-text-dim">
          <div className="flex items-start gap-3">
            <div className="w-6 h-6 bg-brand-accent/15 border border-brand-accent/30 text-brand-accent rounded-full flex items-center justify-center text-sm font-bold shrink-0 mt-0.5">1</div>
            <p>{t('vaultSelector.step1')}</p>
          </div>
          <div className="flex items-start gap-3">
            <div className="w-6 h-6 bg-brand-accent/15 border border-brand-accent/30 text-brand-accent rounded-full flex items-center justify-center text-sm font-bold shrink-0 mt-0.5">2</div>
            <p>{t('vaultSelector.step2')}</p>
          </div>
          <div className="flex items-start gap-3">
            <div className="w-6 h-6 bg-brand-accent/15 border border-brand-accent/30 text-brand-accent rounded-full flex items-center justify-center text-sm font-bold shrink-0 mt-0.5">3</div>
            <p>{t('vaultSelector.step3')}</p>
          </div>
          <div className="flex items-start gap-3">
            <div className="w-6 h-6 bg-brand-accent/15 border border-brand-accent/30 text-brand-accent rounded-full flex items-center justify-center text-sm font-bold shrink-0 mt-0.5">4</div>
            <p>{t('vaultSelector.step4')}</p>
          </div>
        </div>
      </div>
    </div>
  );
};

export default VaultSelector;
