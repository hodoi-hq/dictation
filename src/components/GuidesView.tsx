import React, { useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  BookOpenIcon,
  FolderOpenIcon,
  HeadphonesIcon,
  PencilIcon,
  SparklesIcon,
} from './icons';

const GuidesView: React.FC<{ onGoToVaults?: () => void }> = ({ onGoToVaults }) => {
  const { t } = useI18n();
  const [slideIndex, setSlideIndex] = useState(0);

  const slides = [
    {
      topic: t('guides.tabQuickStart'),
      title: t('guides.quickStartIntro'),
      desc: `${t('guides.quickStep1Desc')} ${t('guides.quickStep3Desc')}`,
      bullets: [
        { title: t('guides.quickStep1Title'), desc: t('guides.quickStep1Desc') },
        { title: t('guides.quickStep2Title'), desc: t('guides.quickStep2Desc') },
      ],
      visual: (
        <div className="w-full max-w-2xl rounded-2xl glass-card p-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {[
              { n: '01', title: t('guides.quickStep1Title'), desc: t('guides.quickStep1Desc') },
              { n: '02', title: t('guides.quickStep2Title'), desc: t('guides.quickStep2Desc') },
              { n: '03', title: t('guides.quickStep3Title'), desc: t('guides.quickStep3Desc') },
            ].map((step) => (
              <div key={step.n} className="rounded-xl glass-well p-3.5 text-center space-y-1.5">
                <div className="inline-flex items-center justify-center rounded-full bg-brand-accent/12 px-2.5 py-0.5 font-mono text-xs font-semibold text-brand-accent tabular-nums">{step.n}</div>
                <div className="text-xs font-semibold text-brand-text">{step.title}</div>
                <div className="text-[11px] text-brand-text-dim leading-snug">{step.desc}</div>
              </div>
            ))}
          </div>
        </div>
      ),
    },
    {
      topic: t('guides.tabVaults'),
      title: t('guides.vaultCard1Title'),
      desc: t('guides.vaultsIntro'),
      bullets: [
        { title: t('guides.vaultCard2Title'), desc: t('guides.vaultCard2Desc') },
        { title: t('guides.vaultCard3Title'), desc: t('guides.vaultCard3Desc') },
      ],
      visual: (
        <div className="w-full max-w-2xl rounded-2xl glass-card p-5 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="rounded-xl glass-well p-4 font-mono text-xs leading-7 text-brand-text">
            <div className="text-[10px] font-sans font-semibold uppercase tracking-wider text-brand-text-dim mb-1.5">
              vaults_data
            </div>
            <div>📁 HSK-1/</div>
            <div className="pl-4 text-brand-text-dim">🎵 01-01.mp3</div>
            <div className="pl-4 text-brand-text-dim">📄 01-01.srt</div>
            <div className="pl-4 text-brand-text-dim">🎵 01-02.mp3</div>
            <div className="pl-4 text-brand-text-dim">📄 01-02.srt</div>
          </div>
          <div className="rounded-xl glass-well p-4 flex flex-col justify-center gap-2.5">
            <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-brand-success/12 border border-brand-success/25 px-2.5 py-0.5 text-[11px] font-semibold text-brand-success">
              <FolderOpenIcon className="w-3.5 h-3.5" />
              {t('guides.vaultCard3Title')}
            </span>
            <p className="text-xs text-brand-text-dim leading-relaxed">{t('guides.vaultTip')}</p>
          </div>
        </div>
      ),
    },
    {
      topic: t('guides.tabShortcuts'),
      title: t('guides.shortcutsTitle'),
      desc: t('guides.shortcutsIntro'),
      bullets: [
        { title: t('guides.modeDictationTitle'), desc: t('guides.modeDictationDesc') },
        { title: t('guides.modeListenTitle'), desc: t('guides.modeListenDesc') },
      ],
      visual: (
        <div className="w-full max-w-2xl rounded-2xl glass-card p-5 grid grid-cols-1 sm:grid-cols-3 gap-3">
          {[
            { kbd: t('guides.shortcutAltRLabel'), desc: t('guides.shortcutAltRDesc') },
            { kbd: t('guides.shortcutEnterLabel'), desc: t('guides.shortcutEnterDesc') },
            { kbd: t('guides.shortcutAltArrowsLabel'), desc: t('guides.shortcutAltArrowsDesc') },
          ].map((item) => (
            <div key={item.kbd} className="rounded-xl glass-well p-4 text-center space-y-2">
              <div>
                <kbd className="kbd-cap">{item.kbd}</kbd>
              </div>
              <p className="text-xs text-brand-text-dim leading-snug">{item.desc}</p>
            </div>
          ))}
        </div>
      ),
    },
    {
      topic: t('guides.modeListenTitle'),
      title: t('guides.youtubeAiTitle'),
      desc: t('guides.youtubeAiStep2'),
      bullets: [
        { title: t('guides.modeListenTitle'), desc: `${t('guides.shortcutSpaceLabel')} · ${t('guides.shortcutArrowsLabel')} — ${t('guides.shortcutArrowsDesc')}` },
        { title: t('guides.youtubeAiTitle'), desc: t('guides.youtubeAiStep1') },
      ],
      visual: (
        <div className="w-full max-w-2xl rounded-2xl glass-card p-5 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-text">
              <HeadphonesIcon className="w-4 h-4 text-brand-accent" />
              {t('guides.modeListenTitle')}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-brand-accent/12 px-2.5 py-0.5 text-[11px] font-semibold text-brand-accent">
              <SparklesIcon className="w-3 h-3" />
              AI
            </span>
          </div>
          <div className="rounded-xl glass-well p-3 opacity-55 text-xs text-brand-text">
            Hello. This is 6 Minute English from BBC Learning English.
          </div>
          <div className="rounded-xl glass-pill p-3.5 space-y-0.5">
            <div className="font-mono text-[10px] font-semibold text-brand-accent">0:04</div>
            <div className="text-sm font-semibold text-brand-text">I&apos;m Neil and I&apos;m Georgie.</div>
            <div className="text-xs text-brand-text-dim">Tôi là Neil và tôi là Georgie.</div>
          </div>
        </div>
      ),
    },
    {
      topic: t('guides.tabSrt'),
      title: t('guides.srtNoteTitle'),
      desc: t('guides.srtIntro'),
      bullets: [
        { title: t('guides.srtEnglishTitle'), desc: t('guides.srtEnglishDesc') },
        { title: t('guides.srtChineseTitle'), desc: t('guides.srtChineseDesc') },
      ],
      visual: (
        <div className="w-full max-w-2xl rounded-2xl glass-card p-5 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1.5">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-brand-text-dim">
              {t('guides.srtEnglishTitle')}
            </div>
            <pre className="rounded-xl glass-well p-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-brand-text">
              {t('guides.srtEnglishExample')}
            </pre>
          </div>
          <div className="space-y-1.5">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-brand-text-dim">
              {t('guides.srtChineseTitle')}
            </div>
            <pre className="rounded-xl glass-well p-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-brand-text">
              {t('guides.srtChineseExample')}
            </pre>
          </div>
        </div>
      ),
    },
    {
      topic: t('guides.tabAccount'),
      title: t('guides.accountCard1Title'),
      desc: t('guides.accountIntro'),
      bullets: [
        { title: t('guides.accountCard2Title'), desc: t('guides.accountCard2Desc') },
        { title: t('guides.accountCard3Title'), desc: t('guides.accountCard3Desc') },
      ],
      visual: (
        <div className="w-full max-w-2xl rounded-2xl glass-card p-5 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="rounded-xl glass-well p-4 space-y-1.5">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-success">
              <PencilIcon className="w-3.5 h-3.5" />
              {t('guides.accountCard1Title')}
            </span>
            <p className="text-xs text-brand-text-dim leading-relaxed">{t('guides.accountCard1Desc')}</p>
          </div>
          <div className="rounded-xl glass-well p-4 flex flex-col justify-center">
            <p className="text-xs font-medium text-brand-text leading-relaxed">{t('guides.accountTip')}</p>
          </div>
        </div>
      ),
    },
  ];

  const totalSlides = slides.length;
  const activeSlide = slides[slideIndex];

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const tag = (document.activeElement as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (event.key === 'ArrowRight') {
        setSlideIndex((prev) => Math.min(totalSlides - 1, prev + 1));
      } else if (event.key === 'ArrowLeft') {
        setSlideIndex((prev) => Math.max(0, prev - 1));
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [totalSlides]);

  const handleNext = () => {
    if (slideIndex === totalSlides - 1) {
      onGoToVaults?.();
      return;
    }
    setSlideIndex((prev) => Math.min(totalSlides - 1, prev + 1));
  };

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl glass-card text-brand-accent">
            <BookOpenIcon className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <h1 className="text-2xl font-bold tracking-tight text-brand-text">{t('guides.title')}</h1>
            <p className="mt-1 text-sm text-brand-text-dim">{t('guides.subtitle')}</p>
          </div>
        </div>
        {onGoToVaults && (
          <button
            type="button"
            onClick={onGoToVaults}
            className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2 text-xs sm:text-sm font-semibold text-black transition-all hover:opacity-90"
          >
            <FolderOpenIcon className="h-4 w-4" />
            {t('guides.quickCta')}
          </button>
        )}
      </header>

      <div className="flex items-center gap-1.5 overflow-x-auto pb-1" role="tablist" aria-label={t('guides.title')}>
        {slides.map((slide, index) => {
          const active = index === slideIndex;
          return (
            <button
              key={slide.topic}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSlideIndex(index)}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium transition-all border ${
                active
                  ? 'glass-pill text-brand-text font-semibold'
                  : 'border-transparent text-brand-text-dim hover:bg-white/[0.06] hover:text-brand-text'
              }`}
            >
              {index + 1}. {slide.topic}
            </button>
          );
        })}
      </div>

      <section className="rounded-2xl glass-card overflow-hidden" role="tabpanel">
        <div className="relative min-h-[260px] px-5 sm:px-8 py-7 border-b border-white/[0.06] flex items-center justify-center bg-brand-accent/[0.035]">
          <span className="absolute top-3.5 right-4 font-mono text-xs font-semibold text-brand-text-dim glass-pill rounded-full px-3 py-1 tabular-nums">
            {String(slideIndex + 1).padStart(2, '0')} / {String(totalSlides).padStart(2, '0')}
          </span>
          {activeSlide.visual}
        </div>

        <div className="p-6 sm:p-7 space-y-4">
          <div>
            <h2 className="text-lg sm:text-xl font-semibold tracking-tight text-brand-text">
              {activeSlide.title}
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-brand-text-dim">
              {activeSlide.desc}
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {activeSlide.bullets.map((bullet) => (
              <div key={bullet.title} className="rounded-xl glass-well p-3.5 space-y-1">
                <div className="text-xs sm:text-sm font-semibold text-brand-text">{bullet.title}</div>
                <p className="text-xs leading-relaxed text-brand-text-dim">{bullet.desc}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="px-6 sm:px-7 py-4 border-t border-white/[0.06] flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setSlideIndex((prev) => Math.max(0, prev - 1))}
            disabled={slideIndex === 0}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl glass-well text-xs sm:text-sm font-medium text-brand-text disabled:opacity-40 disabled:cursor-not-allowed transition-all"
          >
            <ArrowLeftIcon className="w-4 h-4" />
            {t('common.back')}
          </button>

          <div className="flex items-center gap-2">
            {slides.map((slide, index) => (
              <button
                key={slide.topic}
                type="button"
                onClick={() => setSlideIndex(index)}
                aria-label={`${index + 1}. ${slide.topic}`}
                className={`h-2 rounded-full transition-all duration-200 ${
                  index === slideIndex ? 'w-6 bg-brand-accent' : 'w-2 bg-brand-text-dim/30 hover:bg-brand-text-dim/55'
                }`}
              />
            ))}
          </div>

          <button
            type="button"
            onClick={handleNext}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white text-black text-xs sm:text-sm font-semibold hover:opacity-90 transition-all"
          >
            <span>{slideIndex === totalSlides - 1 ? t('guides.quickCta') : t('common.next')}</span>
            <ArrowRightIcon className="w-4 h-4" />
          </button>
        </div>
      </section>
    </div>
  );
};

export default GuidesView;
