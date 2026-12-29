import React, { useMemo } from 'react';
import { getYouTubeUrlInfo } from '../services/youtubeService';
import { useI18n } from '../i18n';

interface YoutubeEmbedProps {
  youtubeUrl: string;
  isSmall: boolean;
  onError?: (error: string) => void;
}

const YoutubeEmbed: React.FC<YoutubeEmbedProps> = ({ youtubeUrl, isSmall }) => {
  const { t } = useI18n();
  const urlInfo = useMemo(() => getYouTubeUrlInfo(youtubeUrl), [youtubeUrl]);

  if (!urlInfo) {
    if (youtubeUrl) {
      return (
        <div className="bg-black/40 p-3 rounded-xl text-center">
          <p className="text-brand-error text-sm">{t('motivational.invalidUrl')}</p>
        </div>
      );
    }
    return null;
  }

  const params = new URLSearchParams({
    autoplay: '1',
    mute: '1',
    controls: '0',
    rel: '0',
    modestbranding: '1',
    loop: '1',
    playlist: urlInfo.id,
  });
  const src = urlInfo.type === 'playlist'
    ? `https://www.youtube.com/embed/videoseries?list=${encodeURIComponent(urlInfo.id)}&${params.toString()}`
    : `https://www.youtube.com/embed/${encodeURIComponent(urlInfo.id)}?${params.toString()}`;

  const containerClasses = isSmall
    ? 'w-full max-w-sm mx-auto aspect-video'
    : 'w-full aspect-video max-w-2xl mx-auto';

  return (
    <div className={`transition-all duration-500 ease-in-out ${containerClasses}`}>
      <iframe
        src={src}
        title={t('motivational.iframeTitle')}
        loading="lazy"
        allow="autoplay; encrypted-media; picture-in-picture"
        referrerPolicy="strict-origin-when-cross-origin"
        allowFullScreen
        className="w-full h-full rounded-xl shadow-lg border border-white/[0.08]"
      />
    </div>
  );
};

export default YoutubeEmbed;
