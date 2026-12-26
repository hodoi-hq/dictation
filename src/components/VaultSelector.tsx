import React, { useState, useCallback } from 'react';
import { VaultService, type VaultHandle } from '../services/vaultService';
import { VaultMetadata, VaultScanResult } from '../types';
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
        error: 'Your browser doesn\'t support the File System Access API. Please use Chrome, Edge, or another Chromium-based browser.'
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

      // Scan folder for audio/subtitle pairs
      const scanResult = await VaultService.scanFolder(vaultHandle);
      
      if (scanResult.pairs.length === 0) {
        setScanStatus({
          isScanning: false,
          error: 'No matching audio/subtitle pairs found in the selected folder. Make sure you have .mp3 and .srt files with matching names.',
          scanResult,
          vaultHandle
        });
        return;
      }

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
        error: error instanceof Error ? error.message : 'An unknown error occurred',
        scanResult: null,
        vaultHandle: null
      });
    }
  }, []);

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
        error: error instanceof Error ? error.message : 'Failed to create vault'
      }));
    }
  }, [scanStatus.vaultHandle, scanStatus.scanResult, onVaultSelected]);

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
        error: error instanceof Error ? error.message : 'Failed to load existing vault'
      }));
    }
  }, [scanStatus.vaultHandle, scanStatus.scanResult, onVaultSelected]);

  const renderScanResults = () => {
    if (!scanStatus.scanResult) return null;

    const { pairs, audioFiles, srtFiles, hasExistingVault } = scanStatus.scanResult;

    return (
      <div className="mt-6 p-4 bg-brand-secondary rounded-lg">
        <div className="flex items-center gap-3 mb-3">
          <h3 className="text-lg font-semibold text-white">Folder Scan Results</h3>
          {hasExistingVault && (
            <div className="flex items-center gap-1 px-2 py-1 bg-green-500/20 text-green-400 rounded-md text-sm">
              <CheckCircleIcon className="w-4 h-4" />
              <span>Existing Vault Found</span>
            </div>
          )}
        </div>
        
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
          <div className="text-center p-3 bg-brand-primary/50 rounded-md">
            <div className="text-2xl font-bold text-brand-accent">{audioFiles.length}</div>
            <div className="text-sm text-brand-text-dim">Audio Files</div>
          </div>
          <div className="text-center p-3 bg-brand-primary/50 rounded-md">
            <div className="text-2xl font-bold text-brand-accent">{srtFiles.length}</div>
            <div className="text-sm text-brand-text-dim">Subtitle Files</div>
          </div>
          <div className="text-center p-3 bg-brand-primary/50 rounded-md">
            <div className="text-2xl font-bold text-green-400">{pairs.length}</div>
            <div className="text-sm text-brand-text-dim">Matched Pairs</div>
          </div>
        </div>

        {pairs.length > 0 && (
          <div className="mb-4">
            <h4 className="text-md font-semibold text-white mb-2">Practice Items Found:</h4>
            <div className="max-h-40 overflow-y-auto space-y-1">
              {pairs.map((pair) => (
                <div key={pair.id} className="flex items-center gap-2 p-2 bg-brand-primary/30 rounded text-sm">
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
                className="w-full px-6 py-3 bg-linear-to-r from-green-500 to-green-600 text-white font-bold rounded-md hover:from-green-600 hover:to-green-700 disabled:from-gray-600 disabled:to-gray-600 disabled:cursor-not-allowed transition-all transform hover:scale-105 disabled:hover:scale-100"
              >
                {scanStatus.isScanning ? (
                  <span className="flex items-center justify-center gap-2">
                    <SpinnerIcon className="w-5 h-5" />
                    Loading Existing Vault...
                  </span>
                ) : (
                  <span className="flex items-center justify-center gap-2">
                    <CheckCircleIcon className="w-5 h-5" />
                    Open Existing Vault ({pairs.length} Items)
                  </span>
                )}
              </button>
              
              {/* Secondary action to recreate */}
              <button
                onClick={handleCreateVault}
                disabled={scanStatus.isScanning}
                className="w-full px-6 py-3 bg-linear-to-r from-yellow-500 to-orange-500 text-white font-bold rounded-md hover:from-yellow-600 hover:to-orange-600 disabled:from-gray-600 disabled:to-gray-600 disabled:cursor-not-allowed transition-all transform hover:scale-105 disabled:hover:scale-100"
              >
                {scanStatus.isScanning ? (
                  <span className="flex items-center justify-center gap-2">
                    <SpinnerIcon className="w-5 h-5" />
                    Recreating Vault...
                  </span>
                ) : (
                  <span className="flex items-center justify-center gap-2">
                    <ExclamationTriangleIcon className="w-5 h-5" />
                    Recreate Vault (Will Reset Progress)
                  </span>
                )}
              </button>
              
              <p className="text-xs text-brand-text-dim text-center">
                💡 "Open Existing Vault" will preserve your progress and add any new items found.
                <br />
                ⚠️ "Recreate Vault" will reset all progress and create a fresh vault.
              </p>
            </>
          ) : (
            <>
              {/* Create new vault */}
              <button
                onClick={handleCreateVault}
                disabled={scanStatus.isScanning}
                className="w-full px-6 py-3 bg-linear-to-r from-green-500 to-green-600 text-white font-bold rounded-md hover:from-green-600 hover:to-green-700 disabled:from-gray-600 disabled:to-gray-600 disabled:cursor-not-allowed transition-all transform hover:scale-105 disabled:hover:scale-100"
              >
                {scanStatus.isScanning ? (
                  <span className="flex items-center justify-center gap-2">
                    <SpinnerIcon className="w-5 h-5" />
                    Creating New Vault...
                  </span>
                ) : (
                  `Create New Vault with ${pairs.length} Items`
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
      <div className="text-center mb-8">
        <h2 className="text-3xl font-bold text-white mb-4">Select Your Practice Vault</h2>
        <p className="text-brand-text-dim text-lg">
          Choose a folder containing audio (.mp3) and subtitle (.srt) files with matching names.
        </p>
      </div>

      {/* Folder Selection */}
      <div className="bg-brand-secondary rounded-lg p-6 mb-6">
        <div className="text-center">
          <FolderOpenIcon className="w-16 h-16 text-brand-accent mx-auto mb-4" />
          
          {!VaultService.isFileSystemAccessSupported() ? (
            <div className="p-4 bg-red-900/50 border border-red-500 rounded-md">
              <ExclamationTriangleIcon className="w-8 h-8 text-red-400 mx-auto mb-2" />
              <p className="text-red-200 font-semibold">Browser Not Supported</p>
              <p className="text-red-300 text-sm mt-1">
                This feature requires the File System Access API. Please use Chrome, Edge, or another Chromium-based browser.
              </p>
            </div>
          ) : (
            <button
              onClick={handleSelectFolder}
              disabled={scanStatus.isScanning}
              className="px-8 py-4 bg-linear-to-r from-brand-accent to-sky-400 text-brand-primary font-bold rounded-md hover:from-sky-400 hover:to-brand-accent disabled:from-gray-600 disabled:to-gray-600 disabled:cursor-not-allowed transition-all transform hover:scale-105 disabled:hover:scale-100 text-lg"
            >
              {scanStatus.isScanning ? (
                <span className="flex items-center justify-center gap-3">
                  <SpinnerIcon className="w-6 h-6" />
                  Scanning Folder...
                </span>
              ) : (
                'Select Practice Folder'
              )}
            </button>
          )}
        </div>

        {/* Error Display */}
        {scanStatus.error && (
          <div className="mt-4 p-4 bg-red-900/50 border border-red-500 rounded-md">
            <div className="flex items-start gap-3">
              <ExclamationTriangleIcon className="w-6 h-6 text-red-400 shrink-0 mt-0.5" />
              <div>
                <p className="text-red-200 font-semibold">Error</p>
                <p className="text-red-300 text-sm mt-1">{scanStatus.error}</p>
              </div>
            </div>
          </div>
        )}

        {/* Scan Results */}
        {renderScanResults()}
      </div>

      {/* Instructions */}
      <div className="bg-brand-secondary/50 rounded-lg p-6">
        <h3 className="text-lg font-semibold text-white mb-3">How It Works</h3>
        <div className="space-y-3 text-brand-text-dim">
          <div className="flex items-start gap-3">
            <div className="w-6 h-6 bg-brand-accent text-brand-primary rounded-full flex items-center justify-center text-sm font-bold shrink-0 mt-0.5">1</div>
            <p>Select a folder containing audio files (.mp3, .wav, .m4a, .aac, .ogg) and subtitle files (.srt)</p>
          </div>
          <div className="flex items-start gap-3">
            <div className="w-6 h-6 bg-brand-accent text-brand-primary rounded-full flex items-center justify-center text-sm font-bold shrink-0 mt-0.5">2</div>
            <p>Files must have matching names (e.g., "01-1.mp3" and "01-1.srt")</p>
          </div>
          <div className="flex items-start gap-3">
            <div className="w-6 h-6 bg-brand-accent text-brand-primary rounded-full flex items-center justify-center text-sm font-bold shrink-0 mt-0.5">3</div>
            <p>The app will create a "meta_vault.json" file to track your progress</p>
          </div>
          <div className="flex items-start gap-3">
            <div className="w-6 h-6 bg-brand-accent text-brand-primary rounded-full flex items-center justify-center text-sm font-bold shrink-0 mt-0.5">4</div>
            <p>Practice items will be marked as completed when you reach 90% accuracy</p>
          </div>
        </div>
      </div>
    </div>
  );
};

export default VaultSelector;
