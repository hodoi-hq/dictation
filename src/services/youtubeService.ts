/**
 * YouTube URL validation and utility functions
 */

export interface YouTubeValidationResult {
  isValid: boolean;
  videoId: string | null;
  error?: string;
}

export interface YouTubeUrlInfo {
  type: 'video' | 'playlist';
  id: string;
}

/**
 * Extract YouTube video ID or playlist ID from various URL formats
 */
export const getYoutubeVideoId = (url: string): string | null => {
  const info = getYouTubeUrlInfo(url);
  return info?.type === 'video' ? info.id : null;
};

const VIDEO_ID_RE = /^[a-zA-Z0-9_-]{11}$/;
const PLAYLIST_ID_RE = /^[a-zA-Z0-9_-]{2,}$/;

const isUnembeddableAutoList = (listId: string): boolean => {
  const upper = listId.toUpperCase();
  return upper.startsWith('RD') || upper === 'WL' || upper === 'LL' || upper === 'LM';
};

/**
 * Extract YouTube URL information (video or playlist)
 */
export const getYouTubeUrlInfo = (url: string): YouTubeUrlInfo | null => {
  const trimmed = url?.trim();
  if (!trimmed) return null;

  try {
    const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(candidate);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    const isYouTubeHost =
      host === 'youtube.com' ||
      host === 'm.youtube.com' ||
      host === 'music.youtube.com' ||
      host === 'youtube-nocookie.com';

    if (host === 'youtu.be') {
      const seg = parsed.pathname.split('/').filter(Boolean)[0];
      if (seg && VIDEO_ID_RE.test(seg)) {
        return { type: 'video', id: seg };
      }
      return null;
    }

    if (!isYouTubeHost) return null;

    const listParam = parsed.searchParams.get('list');
    const vParam = parsed.searchParams.get('v');
    const segments = parsed.pathname.split('/').filter(Boolean);

    // Explicit /playlist?list=... URL
    if (segments[0] === 'playlist' && listParam && PLAYLIST_ID_RE.test(listParam) && !isUnembeddableAutoList(listParam)) {
      return { type: 'playlist', id: listParam };
    }

    // /watch?v=... (with optional &list=...): prefer playlist only if it's an embeddable user playlist
    if (segments[0] === 'watch') {
      if (listParam && PLAYLIST_ID_RE.test(listParam) && !isUnembeddableAutoList(listParam) && !vParam) {
        return { type: 'playlist', id: listParam };
      }
      if (vParam && VIDEO_ID_RE.test(vParam)) {
        if (listParam && PLAYLIST_ID_RE.test(listParam) && !isUnembeddableAutoList(listParam)) {
          return { type: 'playlist', id: listParam };
        }
        return { type: 'video', id: vParam };
      }
    }

    // /embed/ID, /v/ID, /shorts/ID, /live/ID
    if (
      segments.length >= 2 &&
      (segments[0] === 'embed' || segments[0] === 'v' || segments[0] === 'shorts' || segments[0] === 'live') &&
      VIDEO_ID_RE.test(segments[1])
    ) {
      return { type: 'video', id: segments[1] };
    }

    return null;
  } catch {
    return null;
  }
};

/**
 * Validate YouTube URL and return detailed result
 */
export const validateYouTubeUrl = (
  url: string,
  options: { allowPlaylists?: boolean } = {}
): YouTubeValidationResult => {
  if (!url.trim()) {
    return {
      isValid: false,
      videoId: null,
      error: 'URL is required'
    };
  }

  const urlInfo = getYouTubeUrlInfo(url);

  if (!urlInfo) {
    return {
      isValid: false,
      videoId: null,
      error: 'Invalid YouTube URL format. Please use a valid YouTube video URL.'
    };
  }

  if (urlInfo.type === 'playlist' && !options.allowPlaylists) {
    return {
      isValid: false,
      videoId: null,
      error: 'Playlists are not supported here. Please use a single YouTube video URL.'
    };
  }

  return {
    isValid: true,
    videoId: urlInfo.type === 'video' ? urlInfo.id : null,
  };
};

/**
 * Format YouTube URL to standard watch format
 */
export const formatYouTubeUrl = (url: string): string | null => {
  const videoId = getYoutubeVideoId(url);
  return videoId ? `https://www.youtube.com/watch?v=${videoId}` : null;
};

/**
 * Get YouTube thumbnail URL
 */
export const getYouTubeThumbnail = (url: string, quality: 'default' | 'medium' | 'high' | 'maxres' = 'medium'): string | null => {
  const videoId = getYoutubeVideoId(url);
  if (!videoId) return null;

  const qualityMap = {
    'default': 'default',
    'medium': 'mqdefault',
    'high': 'hqdefault',
    'maxres': 'maxresdefault'
  };

  return `https://img.youtube.com/vi/${videoId}/${qualityMap[quality]}.jpg`;
};
