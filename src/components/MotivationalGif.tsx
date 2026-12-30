import React, { useMemo, useState } from 'react';
import { getYouTubeUrlInfo } from '../services/youtubeService';
import { useI18n } from '../i18n';
import { EyeSlashIcon, VideoCameraIcon } from './icons';

interface YoutubeEmbedProps {
  youtubeUrl: string;
  isSmall?: boolean;
  onError?: (error: string) => void;
}

const YoutubeEmbed: React.FC<YoutubeEmbedProps> = ({ youtubeUrl, isSmall = false }) => {
  const { t } = useI18n();
  const [collapsed, setCollapsed] = useState(false);
  const urlInfo = useMemo(() => getYouTubeUrlInfo(youtubeUrl), [youtubeUrl]);

  if (!urlInfo) {
    if (youtubeUrl) {
      return (
        <div className="rounded-xl glass-well px-3.5 py-2 text-center">
          <p className="text-brand-error text-xs">{t('motivational.invalidUrl')}</p>
        </div>
      );
    }
    return null;
  }

  const params = new URLSearchParams({
    autoplay: '1',
    mute: '1',
    controls: '1',
    rel: '0',
    modestbranding: '1',
    playsinline: '1',
    iv_load_policy: '3',
    loop: '1',
  });
  if (typeof window !== 'undefined' && window.location.protocol.startsWith('http')) {
    params.set('origin', window.location.origin);
  }

  let src: string;
  if (urlInfo.type === 'playlist') {
    params.set('list', urlInfo.id);
    src = `https://www.youtube.com/embed/videoseries?${params.toString()}`;
  } else {
    params.set('playlist', urlInfo.id);
    src = `https://www.youtube.com/embed/${encodeURIComponent(urlInfo.id)}?${params.toString()}`;
  }

  if (collapsed) {
    return (
      <div className="flex justify-center">
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full glass-well text-xs font-medium text-brand-text-dim hover:text-brand-text transition-colors"
        >
          <VideoCameraIcon className="w-3.5 h-3.5 text-brand-accent" />
          <span>{t('practice.showVideo')}</span>
        </button>
      </div>
    );
  }

  return (
    <div
      className="group relative w-full mx-auto aspect-video rounded-2xl overflow-hidden bg-black shadow-[0_18px_42px_-16px_rgba(15,13,11,0.55)] ring-1 ring-white/10 transition-all duration-300"
      style={{
        maxWidth: isSmall
          ? 'min(28rem, calc(24vh * 16 / 9))'
          : 'min(36rem, calc(29vh * 16 / 9))',
      }}
    >
      <iframe
        src={src}
        title={t('motivational.iframeTitle')}
        loading="lazy"
        allow="autoplay; encrypted-media; picture-in-picture"
        referrerPolicy="strict-origin-when-cross-origin"
        allowFullScreen
        className="w-full h-full"
      />
      <button
        type="button"
        onClick={() => setCollapsed(true)}
        aria-label={t('practice.hideVideo')}
        title={t('practice.hideVideo')}
        className="absolute top-2.5 right-2.5 z-10 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-black/55 hover:bg-black/80 text-white text-[11px] font-medium backdrop-blur-md border border-white/10 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity"
      >
        <EyeSlashIcon className="w-3.5 h-3.5" />
        <span>{t('practice.hideVideo')}</span>
      </button>
    </div>
  );
};

export default YoutubeEmbed;
