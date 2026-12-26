import React, { useMemo } from 'react';
import { getYouTubeUrlInfo } from '../services/youtubeService';

interface YoutubeEmbedProps {
  youtubeUrl: string;
  isSmall: boolean;
  onError?: (error: string) => void;
}

const YoutubeEmbed: React.FC<YoutubeEmbedProps> = ({ youtubeUrl, isSmall }) => {
  const urlInfo = useMemo(() => getYouTubeUrlInfo(youtubeUrl), [youtubeUrl]);

  if (!urlInfo) {
    if (youtubeUrl) {
      return (
        <div className="bg-brand-primary p-3 rounded-md text-center">
          <p className="text-brand-error text-sm">Invalid YouTube URL provided. Please check the link.</p>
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
        title="Motivational video"
        allow="autoplay; encrypted-media; picture-in-picture"
        allowFullScreen
        className="w-full h-full rounded-md shadow-lg border-2 border-brand-primary"
      />
    </div>
  );
};

export default YoutubeEmbed;
