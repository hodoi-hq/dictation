import React, { useState } from 'react';
import { useI18n } from '../i18n';
import type { TranslationKey } from '../i18n/translations';
import {
  BookOpenIcon,
  CheckCircleIcon,
  FolderOpenIcon,
  GlobeAltIcon,
  HeadphonesIcon,
  PencilIcon,
  SparklesIcon,
} from './icons';

type GuideTab = 'quickStart' | 'vaults' | 'srt' | 'shortcuts' | 'account';

const TABS: { id: GuideTab; labelKey: TranslationKey }[] = [
  { id: 'quickStart', labelKey: 'guides.tabQuickStart' },
  { id: 'vaults', labelKey: 'guides.tabVaults' },
  { id: 'srt', labelKey: 'guides.tabSrt' },
  { id: 'shortcuts', labelKey: 'guides.tabShortcuts' },
  { id: 'account', labelKey: 'guides.tabAccount' },
];

const Card: React.FC<{ children: React.ReactNode; className?: string }> = ({
  children,
  className = '',
}) => (
  <section
    className={`rounded-2xl border border-white/[0.08] bg-white/[0.03] p-5 ${className}`}
  >
    {children}
  </section>
);

const NumberBadge: React.FC<{ value: number | string }> = ({ value }) => (
  <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/[0.06] border border-white/[0.08] text-sm font-bold text-white tabular-nums">
    {value}
  </span>
);

const GuidesView: React.FC<{ onGoToVaults?: () => void }> = ({ onGoToVaults }) => {
  const { t } = useI18n();
  const [activeTab, setActiveTab] = useState<GuideTab>('quickStart');

  const quickSteps: { n: number; titleKey: TranslationKey; descKey: TranslationKey }[] = [
    { n: 1, titleKey: 'guides.quickStep1Title', descKey: 'guides.quickStep1Desc' },
    { n: 2, titleKey: 'guides.quickStep2Title', descKey: 'guides.quickStep2Desc' },
    { n: 3, titleKey: 'guides.quickStep3Title', descKey: 'guides.quickStep3Desc' },
  ];

  const shortcuts: { labelKey: TranslationKey; descKey: TranslationKey }[] = [
    { labelKey: 'guides.shortcutEnterLabel', descKey: 'guides.shortcutEnterDesc' },
    { labelKey: 'guides.shortcutAltRLabel', descKey: 'guides.shortcutAltRDesc' },
    { labelKey: 'guides.shortcutAltArrowsLabel', descKey: 'guides.shortcutAltArrowsDesc' },
    { labelKey: 'guides.shortcutAltSlashLabel', descKey: 'guides.shortcutAltSlashDesc' },
    { labelKey: 'guides.shortcutSpaceLabel', descKey: 'guides.shortcutSpaceDesc' },
    { labelKey: 'guides.shortcutArrowsLabel', descKey: 'guides.shortcutArrowsDesc' },
  ];

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header className="flex items-start gap-3">
        <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-white/[0.08] bg-white/[0.04] text-white">
          <BookOpenIcon className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-white">{t('guides.title')}</h1>
          <p className="mt-1 text-sm text-brand-text-dim">{t('guides.subtitle')}</p>
        </div>
      </header>

      <div
        className="flex items-center gap-1.5 overflow-x-auto pb-1"
        role="tablist"
        aria-label={t('guides.title')}
      >
        {TABS.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              className={`shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors ${
                active
                  ? 'border-white/[0.12] bg-white/[0.10] text-white'
                  : 'border-transparent text-brand-text-dim hover:bg-white/[0.05] hover:text-white'
              }`}
            >
              {t(tab.labelKey)}
            </button>
          );
        })}
      </div>

      {activeTab === 'quickStart' && (
        <div role="tabpanel" className="space-y-4">
          <p className="text-sm text-brand-text-dim">{t('guides.quickStartIntro')}</p>
          <div className="grid gap-4 md:grid-cols-3">
            {quickSteps.map((step) => (
              <Card key={step.n} className="flex flex-col gap-3">
                <NumberBadge value={step.n} />
                <h2 className="text-sm font-semibold text-white">{t(step.titleKey)}</h2>
                <p className="text-sm leading-relaxed text-brand-text-dim">
                  {t(step.descKey)}
                </p>
              </Card>
            ))}
          </div>
          {onGoToVaults && (
            <button
              type="button"
              onClick={onGoToVaults}
              className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-semibold text-black transition-colors hover:bg-white/90"
            >
              <FolderOpenIcon className="h-4 w-4" />
              {t('guides.quickCta')}
            </button>
          )}
        </div>
      )}

      {activeTab === 'vaults' && (
        <div role="tabpanel" className="space-y-4">
          <p className="text-sm text-brand-text-dim">{t('guides.vaultsIntro')}</p>
          <div className="grid gap-4 md:grid-cols-3">
            <Card className="space-y-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/[0.05] border border-white/[0.08] text-white">
                <FolderOpenIcon className="h-4 w-4" />
              </span>
              <h2 className="text-sm font-semibold text-white">{t('guides.vaultCard1Title')}</h2>
              <p className="text-sm leading-relaxed text-brand-text-dim">{t('guides.vaultCard1Desc')}</p>
            </Card>
            <Card className="space-y-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/[0.05] border border-white/[0.08] text-white">
                <CheckCircleIcon className="h-4 w-4" />
              </span>
              <h2 className="text-sm font-semibold text-white">{t('guides.vaultCard2Title')}</h2>
              <p className="text-sm leading-relaxed text-brand-text-dim">{t('guides.vaultCard2Desc')}</p>
            </Card>
            <Card className="space-y-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/[0.05] border border-white/[0.08] text-white">
                <HeadphonesIcon className="h-4 w-4" />
              </span>
              <h2 className="text-sm font-semibold text-white">{t('guides.vaultCard3Title')}</h2>
              <p className="text-sm leading-relaxed text-brand-text-dim">{t('guides.vaultCard3Desc')}</p>
            </Card>
          </div>
          <div className="rounded-2xl border border-brand-accent/25 bg-brand-accent/10 px-4 py-3 text-sm text-brand-text">
            {t('guides.vaultTip')}
          </div>
        </div>
      )}

      {activeTab === 'srt' && (
        <div role="tabpanel" className="space-y-4">
          <p className="text-sm text-brand-text-dim">{t('guides.srtIntro')}</p>
          <div className="grid gap-4 md:grid-cols-2">
            <Card className="space-y-3">
              <div>
                <h2 className="text-sm font-semibold text-white">{t('guides.srtEnglishTitle')}</h2>
                <p className="mt-1 text-xs leading-relaxed text-brand-text-dim">
                  {t('guides.srtEnglishDesc')}
                </p>
              </div>
              <pre className="overflow-x-auto whitespace-pre-wrap rounded-xl border border-white/[0.08] bg-black/30 p-4 font-mono text-xs leading-relaxed text-brand-text">
                {t('guides.srtEnglishExample')}
              </pre>
            </Card>
            <Card className="space-y-3">
              <div>
                <h2 className="text-sm font-semibold text-white">{t('guides.srtChineseTitle')}</h2>
                <p className="mt-1 text-xs leading-relaxed text-brand-text-dim">
                  {t('guides.srtChineseDesc')}
                </p>
              </div>
              <pre className="overflow-x-auto whitespace-pre-wrap rounded-xl border border-white/[0.08] bg-black/30 p-4 font-mono text-xs leading-relaxed text-brand-text">
                {t('guides.srtChineseExample')}
              </pre>
            </Card>
          </div>
          <Card className="space-y-3">
            <div className="flex items-center gap-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/[0.05] border border-white/[0.08] text-white">
                <SparklesIcon className="h-4 w-4" />
              </span>
              <h2 className="text-sm font-semibold text-white">{t('guides.youtubeAiTitle')}</h2>
            </div>
            <ol className="list-decimal space-y-2 pl-5 text-sm leading-relaxed text-brand-text-dim">
              <li>{t('guides.youtubeAiStep1')}</li>
              <li>{t('guides.youtubeAiStep2')}</li>
              <li>{t('guides.youtubeAiStep3')}</li>
            </ol>
          </Card>
          <div className="flex items-start gap-3 rounded-2xl border border-brand-success/25 bg-brand-success/10 p-4">
            <CheckCircleIcon className="mt-0.5 h-5 w-5 shrink-0 text-brand-success" />
            <div>
              <h2 className="text-sm font-semibold text-white">{t('guides.srtNoteTitle')}</h2>
              <p className="mt-1 text-sm leading-relaxed text-brand-text-dim">
                {t('guides.srtNoteDesc')}
              </p>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'shortcuts' && (
        <div role="tabpanel" className="space-y-4">
          <p className="text-sm text-brand-text-dim">{t('guides.shortcutsIntro')}</p>
          <div className="grid gap-4 md:grid-cols-2">
            <Card className="space-y-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/[0.05] border border-white/[0.08] text-white">
                <PencilIcon className="h-4 w-4" />
              </span>
              <h2 className="text-sm font-semibold text-white">{t('guides.modeDictationTitle')}</h2>
              <p className="text-sm leading-relaxed text-brand-text-dim">
                {t('guides.modeDictationDesc')}
              </p>
            </Card>
            <Card className="space-y-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/[0.05] border border-white/[0.08] text-white">
                <HeadphonesIcon className="h-4 w-4" />
              </span>
              <h2 className="text-sm font-semibold text-white">{t('guides.modeListenTitle')}</h2>
              <p className="text-sm leading-relaxed text-brand-text-dim">
                {t('guides.modeListenDesc')}
              </p>
            </Card>
          </div>
          <Card className="space-y-3">
            <h2 className="text-sm font-semibold text-white">{t('guides.shortcutsTitle')}</h2>
            <div className="divide-y divide-white/[0.06]">
              {shortcuts.map((shortcut) => (
                <div
                  key={shortcut.labelKey}
                  className="flex flex-col gap-1.5 py-2.5 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
                >
                  <kbd className="inline-flex w-fit min-w-7 items-center justify-center rounded-lg border border-white/[0.12] bg-white/[0.06] px-2 py-1 font-mono text-[11px] font-semibold text-white">
                    {t(shortcut.labelKey)}
                  </kbd>
                  <span className="text-sm text-brand-text-dim sm:text-right">
                    {t(shortcut.descKey)}
                  </span>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}

      {activeTab === 'account' && (
        <div role="tabpanel" className="space-y-4">
          <p className="text-sm text-brand-text-dim">{t('guides.accountIntro')}</p>
          <div className="grid gap-4 md:grid-cols-3">
            <Card className="space-y-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/[0.05] border border-white/[0.08] text-white">
                <FolderOpenIcon className="h-4 w-4" />
              </span>
              <h2 className="text-sm font-semibold text-white">{t('guides.accountCard1Title')}</h2>
              <p className="text-sm leading-relaxed text-brand-text-dim">
                {t('guides.accountCard1Desc')}
              </p>
            </Card>
            <Card className="space-y-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/[0.05] border border-white/[0.08] text-white">
                <GlobeAltIcon className="h-4 w-4" />
              </span>
              <h2 className="text-sm font-semibold text-white">{t('guides.accountCard2Title')}</h2>
              <p className="text-sm leading-relaxed text-brand-text-dim">
                {t('guides.accountCard2Desc')}
              </p>
            </Card>
            <Card className="space-y-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/[0.05] border border-white/[0.08] text-white">
                <CheckCircleIcon className="h-4 w-4" />
              </span>
              <h2 className="text-sm font-semibold text-white">{t('guides.accountCard3Title')}</h2>
              <p className="text-sm leading-relaxed text-brand-text-dim">
                {t('guides.accountCard3Desc')}
              </p>
            </Card>
          </div>
          <div className="rounded-2xl border border-brand-accent/25 bg-brand-accent/10 px-4 py-3 text-sm text-brand-text">
            {t('guides.accountTip')}
          </div>
        </div>
      )}
    </div>
  );
};

export default GuidesView;
