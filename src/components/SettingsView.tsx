import React from 'react';
import { useI18n, type TranslatePref } from '../i18n';
import type { AppLanguage, TranslationKey } from '../i18n/translations';
import {
  BookOpenIcon,
  CheckIcon,
  GlobeAltIcon,
  MoonIcon,
  SunIcon,
  VideoCameraIcon,
} from './icons';

interface SettingsViewProps {
  theme: 'dark' | 'light';
  onChangeTheme: (theme: 'dark' | 'light') => void;
  onOpenGuides?: () => void;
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

const SettingsView: React.FC<SettingsViewProps> = ({ theme, onChangeTheme, onOpenGuides }) => {
  const { t, lang, setLang, translatePref, setTranslatePref } = useI18n();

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
    </div>
  );
};

export default SettingsView;
