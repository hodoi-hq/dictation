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

/**
 * Extract YouTube URL information (video or playlist)
 */
export const getYouTubeUrlInfo = (url: string): YouTubeUrlInfo | null => {
  if (!url) return null;

  try {
    // Handle playlist URLs first
    const playlistPatterns = [
      /(?:https?:\/\/)?(?:www\.)?youtube\.com\/playlist\?list=([a-zA-Z0-9_-]+)/,
      /(?:https?:\/\/)?(?:www\.)?youtube\.com\/watch\?.*list=([a-zA-Z0-9_-]+)/
    ];

    for (const pattern of playlistPatterns) {
      const match = url.match(pattern);
      if (match) {
        return { type: 'playlist', id: match[1] };
      }
    }

    // Handle video URLs
    const videoPatterns = [
      /(?:https?:\/\/)?(?:www\.)?youtube\.com\/watch\?v=([a-zA-Z0-9_-]{11})/,
      /(?:https?:\/\/)?(?:www\.)?youtube\.com\/embed\/([a-zA-Z0-9_-]{11})/,
      /(?:https?:\/\/)?(?:www\.)?youtube\.com\/v\/([a-zA-Z0-9_-]{11})/,
      /(?:https?:\/\/)?youtu\.be\/([a-zA-Z0-9_-]{11})/,
      /(?:https?:\/\/)?(?:www\.)?youtube\.com\/shorts\/([a-zA-Z0-9_-]{11})/
    ];

    for (const pattern of videoPatterns) {
      const match = url.match(pattern);
      if (match) {
        return { type: 'video', id: match[1] };
      }
    }

    return null;
  } catch (error) {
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
