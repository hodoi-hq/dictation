import React, { useEffect, useState } from 'react';
import { useI18n, type TranslatePref } from '../i18n';
import type { AppLanguage, TranslationKey } from '../i18n/translations';
import { isTauri } from '../services/runtime';
import { VaultService, type StorageInfo } from '../services/vaultService';
import {
  AI_PROVIDER_DEFAULTS,
  getAiTranslationConfig,
  saveAiTranslationConfig,
  testAiTranslationConfig,
  type AiProviderId,
  type AiTranslationConfigView,
  type AiTranslationTestResult,
  type SaveAiTranslationInput,
} from '../services/aiTranslationService';
import {
  ArrowDownTrayIcon,
  BookOpenIcon,
  CheckIcon,
  FolderOpenIcon,
  GlobeAltIcon,
  MoonIcon,
  SparklesIcon,
  SpinnerIcon,
  SunIcon,
  VideoCameraIcon,
} from './icons';

interface SettingsViewProps {
  theme: 'dark' | 'light';
  onChangeTheme: (theme: 'dark' | 'light') => void;
  onOpenGuides?: () => void;
  onStorageChanged: () => void | Promise<void>;
  appVersion?: string | null;
  availableUpdateVersion?: string | null;
  checkingUpdate?: boolean;
  updateCheckMessage?: { tone: 'neutral' | 'success' | 'error'; text: string } | null;
  onCheckForUpdates?: () => void | Promise<void>;
  onOpenUpdateModal?: () => void;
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

const AI_PROVIDERS = Object.keys(AI_PROVIDER_DEFAULTS) as AiProviderId[];

const AI_PROVIDER_LABEL_KEYS: Record<AiProviderId, TranslationKey> = {
  none: 'settings.aiProviderNone',
  kilo: 'settings.aiProviderKilo',
  gemini: 'settings.aiProviderGemini',
  openai: 'settings.aiProviderOpenai',
  openrouter: 'settings.aiProviderOpenrouter',
  deepseek: 'settings.aiProviderDeepseek',
  custom: 'settings.aiProviderCustom',
};

const getErrorText = (error: unknown, fallback: string) =>
  error instanceof Error ? error.message : typeof error === 'string' && error ? error : fallback;

const SettingsView: React.FC<SettingsViewProps> = ({
  theme,
  onChangeTheme,
  onOpenGuides,
  onStorageChanged,
  appVersion = null,
  availableUpdateVersion = null,
  checkingUpdate = false,
  updateCheckMessage = null,
  onCheckForUpdates,
  onOpenUpdateModal,
}) => {
  const { t, lang, setLang, translatePref, setTranslatePref } = useI18n();
  const [storageInfo, setStorageInfo] = useState<StorageInfo | null>(null);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [storageNotice, setStorageNotice] = useState<string | null>(null);
  const [pendingDir, setPendingDir] = useState<string | null>(null);
  const [moveError, setMoveError] = useState<string | null>(null);
  const [moving, setMoving] = useState(false);
  const [aiConfig, setAiConfig] = useState<AiTranslationConfigView | null>(null);
  const [aiEnabled, setAiEnabled] = useState(false);
  const [aiProvider, setAiProvider] = useState<AiProviderId>('none');
  const [aiKeyInput, setAiKeyInput] = useState('');
  const [aiKeyTouched, setAiKeyTouched] = useState(false);
  const [aiModel, setAiModel] = useState('');
  const [aiBaseUrl, setAiBaseUrl] = useState('');
  const [aiDirty, setAiDirty] = useState(false);
  const [aiLoading, setAiLoading] = useState(true);
  const [aiSaving, setAiSaving] = useState(false);
  const [aiTesting, setAiTesting] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiNotice, setAiNotice] = useState<string | null>(null);
  const [aiTestResult, setAiTestResult] = useState<AiTranslationTestResult | null>(null);

  const applyAiConfig = (config: AiTranslationConfigView) => {
    setAiConfig(config);
    setAiEnabled(config.enabled);
    setAiProvider(config.provider);
    setAiModel(config.model);
    setAiBaseUrl(config.base_url);
    setAiKeyInput('');
    setAiKeyTouched(false);
    setAiDirty(false);
  };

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

  useEffect(() => {
    if (!isTauri()) return;
    let cancelled = false;
    getAiTranslationConfig()
      .then((config) => {
        if (cancelled) return;
        applyAiConfig(config);
        setAiError(null);
      })
      .catch((error) => {
        if (!cancelled) setAiError(getErrorText(error, t('settings.aiLoadFailed')));
      })
      .finally(() => {
        if (!cancelled) setAiLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [t]);

  const buildAiInput = (): SaveAiTranslationInput => ({
    enabled: aiEnabled,
    provider: aiProvider,
    api_key: aiKeyTouched && aiProvider !== 'none' && aiProvider !== 'kilo' ? aiKeyInput.trim() : null,
    model: aiProvider === 'kilo' ? AI_PROVIDER_DEFAULTS.kilo.defaultModel : aiModel.trim(),
    base_url: aiBaseUrl.trim(),
  });

  const handleAiProviderChange = (next: AiProviderId) => {
    setAiProvider(next);
    if (next !== 'custom') {
      setAiModel(AI_PROVIDER_DEFAULTS[next].defaultModel);
    }
    setAiDirty(true);
    setAiError(null);
    setAiNotice(null);
    setAiTestResult(null);
  };

  const handleSaveAi = async () => {
    setAiSaving(true);
    setAiError(null);
    setAiNotice(null);
    setAiTestResult(null);
    try {
      const saved = await saveAiTranslationConfig(buildAiInput());
      applyAiConfig(saved);
      setAiNotice(t('settings.aiSaved'));
    } catch (error) {
      setAiError(getErrorText(error, t('settings.aiSaveFailed')));
    } finally {
      setAiSaving(false);
    }
  };

  const handleTestAi = async () => {
    setAiTesting(true);
    setAiError(null);
    setAiNotice(null);
    setAiTestResult(null);
    try {
      if (aiDirty || aiKeyTouched) {
        const saved = await saveAiTranslationConfig(buildAiInput());
        applyAiConfig(saved);
      }
      const result = await testAiTranslationConfig();
      setAiConfig(result.config);
      if (result.ok) {
        setAiTestResult(result);
      } else {
        setAiError(result.sample_output || t('common.unknownError'));
      }
    } catch (error) {
      setAiError(getErrorText(error, t('common.unknownError')));
    } finally {
      setAiTesting(false);
    }
  };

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

  const cardClass = 'rounded-2xl glass-card p-5';
  const fieldClass =
    'rounded-xl glass-input px-3 py-2.5 text-sm text-brand-text outline-none transition-colors placeholder-brand-text-dim focus:border-brand-accent disabled:opacity-60';
  const aiStatus =
    aiConfig?.enabled && aiConfig.verified
      ? {
          label: t('settings.aiStatusVerified'),
          className: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300',
        }
      : aiConfig?.enabled && aiConfig.provider !== 'none'
        ? {
            label: t('settings.aiStatusNotVerified'),
            className: 'border-amber-500/30 bg-amber-500/15 text-amber-300',
          }
        : {
            label: t('settings.aiStatusDisabled'),
            className: 'border-white/[0.08] bg-white/[0.04] text-brand-text-dim',
          };

  const selectableClass = (active: boolean) =>
    `relative flex w-full items-center gap-3 rounded-xl border p-4 text-left transition-all ${
      active
        ? 'glass-pill border-brand-accent/70 ring-2 ring-brand-accent/15'
        : 'glass-well hover:border-brand-accent/35'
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

      {isTauri() && (
        <section className={cardClass}>
          <div className="flex items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.05] text-white">
              <SparklesIcon className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold text-white">{t('settings.aiTitle')}</h2>
                {!aiLoading && aiConfig && (
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${aiStatus.className}`}
                  >
                    {aiStatus.label}
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs leading-relaxed text-brand-text-dim">
                {t('settings.aiSubtitle')}
              </p>
            </div>
          </div>
          {aiLoading ? (
            <p className="mt-4 text-xs text-brand-text-dim">{t('common.loading')}</p>
          ) : (
            <div className="mt-4 space-y-3">
              <label className="flex items-center gap-2.5 text-sm text-white">
                <input
                  type="checkbox"
                  checked={aiEnabled}
                  onChange={(event) => {
                    setAiEnabled(event.target.checked);
                    setAiDirty(true);
                    setAiNotice(null);
                  }}
                  className="h-4 w-4 rounded border-white/20 bg-black/30 accent-brand-accent"
                />
                {t('settings.aiEnable')}
              </label>

              <div>
                <label
                  htmlFor="ai-provider"
                  className="mb-1 block text-xs font-medium text-brand-text-dim"
                >
                  {t('settings.aiProvider')}
                </label>
                <select
                  id="ai-provider"
                  value={aiProvider}
                  onChange={(event) => handleAiProviderChange(event.target.value as AiProviderId)}
                  className={`${fieldClass} w-full`}
                >
                  {AI_PROVIDERS.map((provider) => (
                    <option key={provider} value={provider}>
                      {t(AI_PROVIDER_LABEL_KEYS[provider])}
                    </option>
                  ))}
                </select>
              </div>

              {aiProvider !== 'none' && aiProvider !== 'kilo' && (
                <div>
                  <label
                    htmlFor="ai-api-key"
                    className="mb-1 block text-xs font-medium text-brand-text-dim"
                  >
                    {t('settings.aiApiKey')}
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      id="ai-api-key"
                      type="password"
                      value={aiKeyInput}
                      onChange={(event) => {
                        setAiKeyInput(event.target.value);
                        setAiKeyTouched(true);
                        setAiDirty(true);
                        setAiNotice(null);
                      }}
                      placeholder={
                        aiConfig?.has_api_key && aiConfig.api_key_masked
                          ? aiConfig.api_key_masked
                          : t('settings.aiApiKeyPlaceholder')
                      }
                      autoComplete="new-password"
                      spellCheck={false}
                      className={`${fieldClass} min-w-0 flex-1`}
                    />
                    {aiConfig?.has_api_key && (
                      <button
                        type="button"
                        onClick={() => {
                          setAiKeyInput('');
                          setAiKeyTouched(true);
                          setAiDirty(true);
                          setAiNotice(null);
                        }}
                        className="rounded-full border border-white/[0.08] bg-white/[0.04] px-3 py-2 text-xs font-medium text-brand-text-dim transition-colors hover:bg-white/[0.08] hover:text-white"
                      >
                        {t('settings.aiClearKey')}
                      </button>
                    )}
                  </div>
                </div>
              )}

              <div>
                <label
                  htmlFor="ai-model"
                  className="mb-1 block text-xs font-medium text-brand-text-dim"
                >
                  {t('settings.aiModel')}
                </label>
                <input
                  id="ai-model"
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  value={aiProvider === 'kilo' ? AI_PROVIDER_DEFAULTS.kilo.defaultModel : aiModel}
                  onChange={(event) => {
                    setAiModel(event.target.value);
                    setAiDirty(true);
                    setAiNotice(null);
                  }}
                  disabled={aiProvider === 'kilo'}
                  className={`${fieldClass} w-full`}
                />
              </div>

              {aiProvider === 'custom' && (
                <div>
                  <label
                    htmlFor="ai-base-url"
                    className="mb-1 block text-xs font-medium text-brand-text-dim"
                  >
                    {t('settings.aiBaseUrl')}
                  </label>
                  <input
                    id="ai-base-url"
                    type="text"
                    inputMode="url"
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    value={aiBaseUrl}
                    onChange={(event) => {
                      setAiBaseUrl(event.target.value);
                      setAiDirty(true);
                      setAiNotice(null);
                    }}
                    placeholder="https://api.example.com/v1"
                    className={`${fieldClass} w-full`}
                  />
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleSaveAi}
                  disabled={aiSaving || aiTesting}
                  className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-semibold text-black transition-colors hover:bg-neutral-200 disabled:opacity-50"
                >
                  {t('settings.aiSave')}
                </button>
                <button
                  type="button"
                  onClick={handleTestAi}
                  disabled={aiSaving || aiTesting}
                  className="inline-flex items-center gap-2 rounded-full border border-white/[0.08] bg-white/[0.06] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-white/[0.11] disabled:opacity-50"
                >
                  {aiTesting ? (
                    <>
                      <SpinnerIcon className="h-4 w-4" />
                      {t('settings.aiTesting')}
                    </>
                  ) : (
                    t('settings.aiTestConnection')
                  )}
                </button>
                {aiNotice && <span className="text-xs text-brand-success">{aiNotice}</span>}
              </div>

              {aiTestResult?.ok && (
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-200">
                  {t('settings.aiTestSample', { output: aiTestResult.sample_output })}
                </div>
              )}
              {aiError && (
                <div className="rounded-xl border border-rose-500/40 bg-rose-950/40 p-3 text-xs text-brand-error">
                  {aiError}
                </div>
              )}

              {aiProvider === 'kilo' && (
                <div className="text-xs leading-relaxed text-amber-300/90">
                  <p>{t('settings.aiKiloNote')}</p>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {isTauri() && onCheckForUpdates && (
        <section className={cardClass}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-accent/15 text-brand-accent">
                <ArrowDownTrayIcon className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-white">{t('settings.updatesTitle')}</h2>
                <p className="mt-1 text-xs text-brand-text-dim">{t('settings.updatesDesc')}</p>
              </div>
            </div>
            {appVersion && (
              <span className="rounded-full glass-well px-3 py-1 font-mono text-xs font-semibold text-brand-text-dim tabular-nums">
                v{appVersion}
              </span>
            )}
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2.5">
            {availableUpdateVersion && onOpenUpdateModal ? (
              <button
                type="button"
                onClick={onOpenUpdateModal}
                className="inline-flex items-center gap-2 rounded-full bg-brand-accent px-4 py-2 text-sm font-semibold text-white shadow-[0_8px_20px_-8px_rgba(235,84,50,0.65)] hover:opacity-95 transition-all"
              >
                <ArrowDownTrayIcon className="h-4 w-4" />
                {t('settings.updateNow')} (v{availableUpdateVersion})
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => void onCheckForUpdates()}
              disabled={checkingUpdate}
              className="inline-flex items-center gap-2 rounded-full border border-white/[0.08] bg-white/[0.06] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-white/[0.11] disabled:opacity-50"
            >
              {checkingUpdate ? (
                <>
                  <SpinnerIcon className="h-4 w-4" />
                  {t('settings.checkingUpdates')}
                </>
              ) : (
                t('settings.checkUpdates')
              )}
            </button>
            {updateCheckMessage && (
              <span
                className={`text-xs ${
                  updateCheckMessage.tone === 'error'
                    ? 'text-brand-error'
                    : updateCheckMessage.tone === 'success'
                      ? 'text-brand-success'
                      : 'text-brand-text-dim'
                }`}
              >
                {updateCheckMessage.text}
              </span>
            )}
          </div>
        </section>
      )}

      {pendingDir && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-md"
          role="dialog"
          aria-modal="true"
          aria-label={t('settings.storageChangeTitle')}
        >
          <div className="w-full max-w-lg space-y-4 rounded-2xl glass-modal p-6">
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
