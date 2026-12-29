import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import {
  translations,
  type AppLanguage,
  type TranslateLangPref,
  type TranslationKey,
} from './translations';

export const UI_LANG_STORAGE_KEY = 'dictation-ui-lang';
export const TRANSLATE_LANG_STORAGE_KEY = 'dictation-youtube-translate-lang';

export type TranslatePref = 'follow' | TranslateLangPref;

const isAppLanguage = (value: string | null): value is AppLanguage =>
  value === 'en' || value === 'vi' || value === 'zh';

const isTranslatePref = (value: string | null): value is TranslatePref =>
  value === 'follow' || value === 'none' || value === 'vi' || value === 'en' || value === 'zh';

export function hasChosenInitialLanguage(): boolean {
  try {
    return isAppLanguage(localStorage.getItem(UI_LANG_STORAGE_KEY));
  } catch {
    return false;
  }
}

export function getStoredLanguage(): AppLanguage {
  try {
    const stored = localStorage.getItem(UI_LANG_STORAGE_KEY);
    if (isAppLanguage(stored)) return stored;
  } catch {
    // Ignore storage failures in restricted contexts.
  }
  return 'en';
}

export function getStoredTranslatePref(): TranslatePref {
  try {
    const stored = localStorage.getItem(TRANSLATE_LANG_STORAGE_KEY);
    if (isTranslatePref(stored)) return stored;
  } catch {
    // Ignore storage failures in restricted contexts.
  }
  return 'follow';
}

export function resolveTranslateLang(pref: TranslatePref, appLang: AppLanguage): TranslateLangPref {
  return pref === 'follow' ? appLang : pref;
}

export function translate(
  lang: AppLanguage,
  key: TranslationKey,
  vars?: Record<string, string | number>
): string {
  const dict = translations[lang] ?? translations.en;
  const raw = dict[key] ?? translations.en[key] ?? key;
  if (!vars) return raw;
  return raw.replace(/\{(\w+)\}/g, (match, name: string) =>
    vars[name] !== undefined ? String(vars[name]) : match
  );
}

interface I18nContextValue {
  lang: AppLanguage;
  setLang: (lang: AppLanguage) => void;
  hasSelectedLang: boolean;
  translatePref: TranslatePref;
  setTranslatePref: (pref: TranslatePref) => void;
  resolvedTranslateLang: TranslateLangPref;
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [lang, setLangState] = useState<AppLanguage>(getStoredLanguage);
  const [hasSelectedLang, setHasSelectedLang] = useState<boolean>(hasChosenInitialLanguage);
  const [translatePref, setTranslatePrefState] = useState<TranslatePref>(getStoredTranslatePref);

  const setLang = useCallback((next: AppLanguage) => {
    setLangState(next);
    setHasSelectedLang(true);
    try {
      localStorage.setItem(UI_LANG_STORAGE_KEY, next);
    } catch {
      // Ignore storage failures in restricted contexts.
    }
  }, []);

  const setTranslatePref = useCallback((next: TranslatePref) => {
    setTranslatePrefState(next);
    try {
      localStorage.setItem(TRANSLATE_LANG_STORAGE_KEY, next);
    } catch {
      // Ignore storage failures in restricted contexts.
    }
  }, []);

  const resolvedTranslateLang = resolveTranslateLang(translatePref, lang);

  const t = useCallback(
    (key: TranslationKey, vars?: Record<string, string | number>) => translate(lang, key, vars),
    [lang]
  );

  const value = useMemo<I18nContextValue>(
    () => ({
      lang,
      setLang,
      hasSelectedLang,
      translatePref,
      setTranslatePref,
      resolvedTranslateLang,
      t,
    }),
    [lang, setLang, hasSelectedLang, translatePref, setTranslatePref, resolvedTranslateLang, t]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export function useI18n(): I18nContextValue {
  const context = useContext(I18nContext);
  if (!context) throw new Error('useI18n must be used within a LanguageProvider');
  return context;
}
