import React, { useMemo, useState } from 'react';
import { getYouTubeUrlInfo } from '../services/youtubeService';
import { useI18n } from '../i18n';
import { ChevronDownIcon, VideoCameraIcon } from './icons';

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
        <div className="rounded-xl glass-well p-3 text-center">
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

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-medium text-brand-text-dim">
          <VideoCameraIcon className="w-3.5 h-3.5 text-brand-accent" />
          <span>{t('motivational.iframeTitle')}</span>
        </div>
        <button
          type="button"
          onClick={() => setCollapsed((prev) => !prev)}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg glass-well text-[11px] font-medium text-brand-text-dim hover:text-brand-text transition-colors"
        >
          <span>{collapsed ? t('practice.showVideo') : t('practice.hideVideo')}</span>
          <ChevronDownIcon className={`w-3 h-3 transition-transform ${collapsed ? '-rotate-90' : ''}`} />
        </button>
      </div>

      {!collapsed && (
        <div className={`w-full mx-auto aspect-video transition-all duration-300 ${isSmall ? 'max-w-sm' : 'max-w-md'}`}>
          <iframe
            src={src}
            title={t('motivational.iframeTitle')}
            loading="lazy"
            allow="autoplay; encrypted-media; picture-in-picture"
            referrerPolicy="strict-origin-when-cross-origin"
            allowFullScreen
            className="w-full h-full rounded-xl bg-black shadow-lg ring-1 ring-white/10"
          />
        </div>
      )}
    </div>
  );
};

export default YoutubeEmbed;
