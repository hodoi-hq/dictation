import React, { useEffect, useState } from 'react';
import { useI18n, type TranslatePref } from '../i18n';
import type { AppLanguage, TranslationKey } from '../i18n/translations';
import { isTauri } from '../services/runtime';
import { VaultService, type StorageInfo } from '../services/vaultService';
import {
  BookOpenIcon,
  CheckIcon,
  FolderOpenIcon,
  GlobeAltIcon,
  MoonIcon,
  SunIcon,
  VideoCameraIcon,
} from './icons';

interface SettingsViewProps {
  theme: 'dark' | 'light';
  onChangeTheme: (theme: 'dark' | 'light') => void;
  onOpenGuides?: () => void;
  onStorageChanged: () => void | Promise<void>;
}

const LANGUAGES: { value: AppLanguage; labelKey: TranslationKey }[] = [
  { value: 'vi', labelKey: 'lang.vietnamese' },
  { value: 'en', labelKey: 'lang.english' },
  { value: 'zh', labelKey: 'lang.chinese' },
];

const TRANSLATE_OPTIONS: { value: TranslatePref; labelKey: TranslationKey }[] = [
  { value: 'follow', labelKey: 'settings.followAppLanguage' },
  { value: 'none', labelKey: 'youtubeImport.translatedNone' },
  { value: 'vi', labelKey: 'youtubeImport.translatedVi' },
  { value: 'en', labelKey: 'youtubeImport.translatedEn' },
  { value: 'zh', labelKey: 'youtubeImport.translatedZh' },
];

const SettingsView: React.FC<SettingsViewProps> = ({
  theme,
  onChangeTheme,
  onOpenGuides,
  onStorageChanged,
}) => {
  const { t, lang, setLang, translatePref, setTranslatePref } = useI18n();
  const [storageInfo, setStorageInfo] = useState<StorageInfo | null>(null);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [storageNotice, setStorageNotice] = useState<string | null>(null);
  const [pendingDir, setPendingDir] = useState<string | null>(null);
  const [moveError, setMoveError] = useState<string | null>(null);
  const [moving, setMoving] = useState(false);

  useEffect(() => {
    if (!isTauri()) return;
    let cancelled = false;
    VaultService.getStorageInfo()
      .then((info) => {
        if (cancelled) return;
        setStorageInfo(info);
        setStorageError(null);
      })
      .catch((error) => {
        if (!cancelled) {
          setStorageError(error instanceof Error ? error.message : t('settings.storageLoadFailed'));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [t]);

  const handleOpenStorageFolder = async () => {
    if (!storageInfo) return;
    setStorageError(null);
    try {
      await VaultService.openFolderInFileManager(storageInfo.vaults_dir);
    } catch (error) {
      setStorageError(error instanceof Error ? error.message : t('settings.openFolderFailed'));
    }
  };

  const handlePickStorageLocation = async () => {
    if (!storageInfo) return;
    setStorageError(null);
    setStorageNotice(null);
    try {
      const dir = await VaultService.pickParentFolder();
      if (!dir) return;
      const normalize = (value: string) => value.replace(/[\\/]+$/, '');
      if (normalize(dir) === normalize(storageInfo.vaults_dir)) return;
      setMoveError(null);
      setPendingDir(dir);
    } catch (error) {
      setStorageError(error instanceof Error ? error.message : t('settings.pickFolderFailed'));
    }
  };

  const handleApplyStorageChange = async (moveExisting: boolean) => {
    if (!pendingDir) return;
    setMoving(true);
    setMoveError(null);
    setStorageNotice(null);
    try {
      const updated = await VaultService.setVaultsDir(pendingDir, moveExisting);
      setStorageInfo(updated);
      setPendingDir(null);
      setStorageNotice(t('settings.storageChangedSuccess'));
      try {
        await onStorageChanged();
      } catch (error) {
        console.error('Error handling storage change:', error);
      }
    } catch (error) {
      setMoveError(error instanceof Error ? error.message : t('settings.storageChangeFailed'));
    } finally {
      setMoving(false);
    }
  };

  const cardClass = 'rounded-2xl border border-white/[0.08] bg-white/[0.03] p-5';

  const selectableClass = (active: boolean) =>
    `relative flex w-full items-center gap-3 rounded-xl border p-4 text-left transition-colors ${
      active
        ? 'border-brand-accent/70 bg-brand-accent/10'
        : 'border-white/[0.08] bg-white/[0.03] hover:border-white/[0.16] hover:bg-white/[0.06]'
    }`;

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <header className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">{t('settings.title')}</h1>
          <p className="mt-1 text-sm text-brand-text-dim">{t('settings.subtitle')}</p>
        </div>
        {onOpenGuides && (
          <button
            type="button"
            onClick={onOpenGuides}
            className="inline-flex shrink-0 items-center gap-2 rounded-full border border-white/[0.08] bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-brand-text-dim transition-colors hover:bg-white/[0.06] hover:text-white"
          >
            <BookOpenIcon className="h-4 w-4" />
            {t('nav.guides')}
          </button>
        )}
      </header>

      <section className={cardClass}>
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.05] text-white">
            <GlobeAltIcon className="h-4 w-4" />
          </span>
          <div>
            <h2 className="text-sm font-semibold text-white">{t('settings.languageTitle')}</h2>
            <p className="mt-0.5 text-xs leading-relaxed text-brand-text-dim">
              {t('settings.languageDesc')}
            </p>
          </div>
        </div>
        <div className="mt-4 grid gap-2.5 sm:grid-cols-3">
          {LANGUAGES.map((option) => {
            const active = lang === option.value;
            return (
              <button
                key={option.value}
                type="button"
                onClick={() => setLang(option.value)}
                aria-pressed={active}
                className={selectableClass(active)}
              >
                <span className="flex-1 text-sm font-semibold text-white">
                  {t(option.labelKey)}
                </span>
                {active && (
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-accent text-white">
                    <CheckIcon className="h-3 w-3" />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </section>

      <section className={cardClass}>
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.05] text-white">
            {theme === 'dark' ? <MoonIcon className="h-4 w-4" /> : <SunIcon className="h-4 w-4" />}
          </span>
          <div>
            <h2 className="text-sm font-semibold text-white">{t('settings.appearanceTitle')}</h2>
            <p className="mt-0.5 text-xs leading-relaxed text-brand-text-dim">
              {t('settings.appearanceDesc')}
            </p>
          </div>
        </div>
        <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
          {(['dark', 'light'] as const).map((option) => {
            const active = theme === option;
            return (
              <button
                key={option}
                type="button"
                onClick={() => onChangeTheme(option)}
                aria-pressed={active}
                className={selectableClass(active)}
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.05] text-white">
                  {option === 'dark' ? <MoonIcon className="h-4 w-4" /> : <SunIcon className="h-4 w-4" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-white">{t(`theme.${option}`)}</span>
                  <span className="mt-0.5 block text-xs text-brand-text-dim">
                    {t(option === 'dark' ? 'theme.darkDesc' : 'theme.lightDesc')}
                  </span>
                </span>
                {active && (
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-accent text-white">
                    <CheckIcon className="h-3 w-3" />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </section>

      {isTauri() && (
        <section className={cardClass}>
          <div className="flex items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.05] text-white">
              <FolderOpenIcon className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-sm font-semibold text-white">{t('settings.storageTitle')}</h2>
              <p className="mt-0.5 text-xs leading-relaxed text-brand-text-dim">
                {t('settings.storageDesc')}
              </p>
            </div>
          </div>
          {storageInfo ? (
            <div className="mt-4 space-y-3">
              <div className="rounded-xl border border-white/[0.08] bg-black/30 p-3">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs font-medium text-brand-text-dim">
                    {t('settings.dataFolder')}
                  </span>
                  <span className="shrink-0 rounded-full border border-white/[0.08] bg-white/[0.04] px-2.5 py-0.5 text-[11px] font-medium text-brand-text-dim">
                    {t('settings.storageVaultCount', { count: storageInfo.vault_count })}
                  </span>
                </div>
                <p className="mt-2 select-text break-all font-mono text-xs text-brand-text">
                  {storageInfo.vaults_dir}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleOpenStorageFolder}
                  className="inline-flex items-center gap-2 rounded-full border border-white/[0.08] bg-white/[0.06] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-white/[0.11]"
                >
                  <FolderOpenIcon className="h-4 w-4" />
                  {t('settings.openFolder')}
                </button>
                <button
                  type="button"
                  onClick={handlePickStorageLocation}
                  className="rounded-full border border-white/[0.08] bg-white/[0.04] px-4 py-2 text-sm font-medium text-brand-text-dim transition-colors hover:bg-white/[0.08] hover:text-white"
                >
                  {t('settings.changeLocation')}
                </button>
              </div>
            </div>
          ) : (
            !storageError && (
              <p className="mt-4 text-xs text-brand-text-dim">{t('settings.storageLoading')}</p>
            )
          )}
          {storageNotice && (
            <p className="mt-3 text-xs text-brand-success">{storageNotice}</p>
          )}
          {storageError && (
            <p className="mt-3 text-xs text-brand-error">{storageError}</p>
          )}
        </section>
      )}

      <section className={cardClass}>
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.05] text-white">
            <VideoCameraIcon className="h-4 w-4" />
          </span>
          <div>
            <h2 className="text-sm font-semibold text-white">{t('settings.youtubeTranslateTitle')}</h2>
            <p className="mt-0.5 text-xs leading-relaxed text-brand-text-dim">
              {t('settings.youtubeTranslateDesc')}
            </p>
          </div>
        </div>
        <div className="mt-4 space-y-2">
          <label
            htmlFor="youtube-translate-select"
            className="block text-xs font-medium text-brand-text-dim"
          >
            {t('youtubeImport.translatedLanguage')}
          </label>
          <select
            id="youtube-translate-select"
            value={translatePref}
            onChange={(event) => setTranslatePref(event.target.value as TranslatePref)}
            className="w-full rounded-xl border border-white/[0.08] bg-white/[0.04] px-3 py-2.5 text-sm text-white outline-none transition-colors focus:border-brand-accent sm:w-72"
          >
            {TRANSLATE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {t(option.labelKey)}
              </option>
            ))}
          </select>
          <p className="text-xs leading-relaxed text-brand-text-dim">
            {t('youtubeImport.translatedLanguageHint')}
          </p>
        </div>
      </section>

      {pendingDir && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label={t('settings.storageChangeTitle')}
        >
          <div className="w-full max-w-lg space-y-4 rounded-2xl border border-white/[0.08] bg-brand-elevated p-6 shadow-2xl">
            <h3 className="text-lg font-semibold text-white">{t('settings.storageChangeTitle')}</h3>
            <div className="space-y-3 text-xs">
              <div>
                <p className="text-brand-text-dim">{t('settings.currentPath')}</p>
                <p className="mt-1 select-text break-all rounded-xl border border-white/[0.08] bg-black/30 p-3 font-mono text-brand-text">
                  {storageInfo?.vaults_dir}
                </p>
              </div>
              <p className="text-center text-brand-text-dim">→</p>
              <div>
                <p className="text-brand-text-dim">{t('settings.newPath')}</p>
                <p className="mt-1 select-text break-all rounded-xl border border-brand-accent/30 bg-brand-accent/10 p-3 font-mono text-brand-text">
                  {pendingDir}
                </p>
              </div>
            </div>
            {moveError && (
              <div className="rounded-xl border border-rose-500/40 bg-rose-950/40 p-3 text-xs text-brand-error">
                {moveError}
              </div>
            )}
            <div className="flex flex-col gap-2 pt-1">
              <button
                type="button"
                onClick={() => handleApplyStorageChange(true)}
                disabled={moving}
                className="w-full rounded-full bg-white px-4 py-2.5 text-sm font-semibold text-black transition-colors hover:bg-neutral-200 disabled:opacity-50"
              >
                {moving ? t('settings.storageMoving') : t('settings.moveExisting')}
              </button>
              <button
                type="button"
                onClick={() => handleApplyStorageChange(false)}
                disabled={moving}
                className="w-full rounded-full border border-white/[0.08] bg-white/[0.06] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-white/[0.11] disabled:opacity-50"
              >
                {t('settings.switchFolderOnly')}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (moving) return;
                  setPendingDir(null);
                  setMoveError(null);
                }}
                disabled={moving}
                className="w-full rounded-full px-4 py-2 text-xs text-brand-text-dim transition-colors hover:text-white disabled:opacity-50"
              >
                {t('common.cancel')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default SettingsView;
