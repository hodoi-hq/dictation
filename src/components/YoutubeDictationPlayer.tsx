import React, { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';

export interface YoutubeDictationPlayerHandle {
  play: () => void;
  playSegment: (startTime: number, endTime: number) => void;
  pause: () => void;
  seekTo: (seconds: number) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  setPlaybackRate: (rate: number) => void;
  setVolume: (volume01: number, muted: boolean) => void;
}

interface YoutubeDictationPlayerProps {
  videoId: string;
  playbackRate: number;
  volume: number;
  muted: boolean;
  onReady?: () => void;
  onPlayingChange?: (playing: boolean) => void;
  onError?: (message: string) => void;
}

declare global {
  interface Window {
    YT?: any;
    onYouTubeIframeAPIReady?: () => void;
  }
}

const IFRAME_API_SRC = 'https://www.youtube.com/iframe_api';
let ytApiPromise: Promise<any> | null = null;

const loadYouTubeIframeApi = (): Promise<any> => {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise((resolve, reject) => {
    const previousReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (typeof previousReady === 'function') previousReady();
      if (window.YT?.Player) resolve(window.YT);
      else reject(new Error('YouTube IFrame Player API loaded without YT.Player.'));
    };

    const existing = document.querySelector<HTMLScriptElement>(`script[src="${IFRAME_API_SRC}"]`);
    if (existing) return;

    const script = document.createElement('script');
    script.src = IFRAME_API_SRC;
    script.async = true;
    script.onerror = () => {
      ytApiPromise = null;
      script.remove();
      reject(new Error('Failed to load the YouTube IFrame Player API. Check your internet connection.'));
    };
    document.head.appendChild(script);
  });

  return ytApiPromise;
};

const YOUTUBE_ERROR_MESSAGES: Record<number, string> = {
  2: 'Invalid YouTube video ID or player parameters.',
  5: 'This video cannot be played in the embedded HTML5 player.',
  100: 'This YouTube video is unavailable (removed or private).',
  101: 'The owner of this YouTube video does not allow embedded playback.',
  150: 'The owner of this YouTube video does not allow embedded playback.',
  153: 'YouTube rejected the embed request (missing client identity).',
};

const YoutubeDictationPlayer = forwardRef<YoutubeDictationPlayerHandle, YoutubeDictationPlayerProps>(
  ({ videoId, playbackRate, volume, muted, onReady, onPlayingChange, onError }, ref) => {
    const wrapperRef = useRef<HTMLDivElement>(null);
    const playerRef = useRef<any>(null);
    const stateRef = useRef({ playbackRate, volume, muted, onReady, onPlayingChange, onError });

    stateRef.current = { playbackRate, volume, muted, onReady, onPlayingChange, onError };

    useImperativeHandle(ref, () => ({
      play: () => {
        playerRef.current?.playVideo();
      },
      playSegment: (startTime) => {
        const player = playerRef.current;
        if (!player) return;
        player.seekTo(startTime, true);
        player.playVideo();
      },
      pause: () => {
        playerRef.current?.pauseVideo();
      },
      seekTo: (seconds) => {
        playerRef.current?.seekTo(seconds, true);
      },
      getCurrentTime: () => {
        const player = playerRef.current;
        return player?.getCurrentTime ? Number(player.getCurrentTime()) || 0 : 0;
      },
      getDuration: () => {
        const player = playerRef.current;
        return player?.getDuration ? Number(player.getDuration()) || 0 : 0;
      },
      setPlaybackRate: (rate) => {
        playerRef.current?.setPlaybackRate?.(rate);
      },
      setVolume: (volume01, isMuted) => {
        const player = playerRef.current;
        if (!player) return;
        player.setVolume?.(Math.round(Math.max(0, Math.min(1, volume01)) * 100));
        if (isMuted) player.mute?.();
        else player.unMute?.();
      },
    }), []);

    useEffect(() => {
      let disposed = false;
      let mountNode: HTMLDivElement | null = null;

      loadYouTubeIframeApi()
        .then((YT) => {
          if (disposed || !wrapperRef.current) return;
          mountNode = document.createElement('div');
          mountNode.className = 'w-full h-full';
          wrapperRef.current.appendChild(mountNode);

          const latest = stateRef.current;
          playerRef.current = new YT.Player(mountNode, {
            videoId,
            width: '100%',
            height: '100%',
            playerVars: {
              rel: 0,
              modestbranding: 1,
              playsinline: 1,
              iv_load_policy: 3,
              cc_load_policy: 0,
              controls: 1,
              ...(window.location.protocol.startsWith('http') ? { origin: window.location.origin } : {}),
            },
            events: {
              onReady: () => {
                if (disposed) return;
                const current = stateRef.current;
                playerRef.current?.setPlaybackRate?.(current.playbackRate);
                playerRef.current?.setVolume?.(Math.round(Math.max(0, Math.min(1, current.volume)) * 100));
                if (current.muted) playerRef.current?.mute?.();
                else playerRef.current?.unMute?.();
                current.onReady?.();
              },
              onStateChange: (event: { data: number }) => {
                if (disposed) return;
                if (event.data === 1) stateRef.current.onPlayingChange?.(true);
                else if (event.data === 2 || event.data === 0) stateRef.current.onPlayingChange?.(false);
              },
              onError: (event: { data: number }) => {
                if (disposed) return;
                const message = YOUTUBE_ERROR_MESSAGES[event.data]
                  || `YouTube player error (code ${event.data}).`;
                stateRef.current.onError?.(message);
              },
            },
          });
        })
        .catch((error) => {
          if (disposed) return;
          stateRef.current.onError?.(
            error instanceof Error ? error.message : 'Failed to load the YouTube player.'
          );
        });

      return () => {
        disposed = true;
        try {
          playerRef.current?.destroy?.();
        } catch {
          // Player may already be torn down by the iframe.
        }
        playerRef.current = null;
        mountNode?.remove();
      };
    }, [videoId]);

    useEffect(() => {
      const player = playerRef.current;
      if (!player?.setPlaybackRate) return;
      player.setPlaybackRate(playbackRate);
    }, [playbackRate]);

    useEffect(() => {
      const player = playerRef.current;
      if (!player?.setVolume) return;
      player.setVolume(Math.round(Math.max(0, Math.min(1, volume)) * 100));
      if (muted) player.mute?.();
      else player.unMute?.();
    }, [volume, muted]);

    return <div ref={wrapperRef} className="aspect-video w-full overflow-hidden bg-black" />;
  }
);

YoutubeDictationPlayer.displayName = 'YoutubeDictationPlayer';

export default YoutubeDictationPlayer;
