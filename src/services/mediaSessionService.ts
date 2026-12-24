import type { Track } from '../types/music';

interface MediaSessionHandlers {
  onPlay: () => void;
  onPause: () => void;
  onNext: () => void;
  onPrev: () => void;
  onSeekTo: (timeSec: number) => void;
  onSeekBy: (deltaSec: number) => void;
}

/**
 * Keeps navigator.mediaSession synchronized with Soundway playback so iOS Dynamic Island,
 * Android Live Alerts / Notification Panel, and Lock Screen controls work natively.
 */
export function registerMediaSessionHandlers(handlers: MediaSessionHandlers): () => void {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) {
    return () => {};
  }

  const ms = navigator.mediaSession;
  const safeSet = (
    action: MediaSessionAction,
    handler: MediaSessionActionHandler | null
  ) => {
    try {
      ms.setActionHandler(action, handler);
    } catch {
      // Unsupported action in current browser/webview
    }
  };

  safeSet('play', () => handlers.onPlay());
  safeSet('pause', () => handlers.onPause());
  safeSet('nexttrack', () => handlers.onNext());
  safeSet('previoustrack', () => handlers.onPrev());
  safeSet('seekto', (details) => {
    if (typeof details.seekTime === 'number' && Number.isFinite(details.seekTime)) {
      handlers.onSeekTo(Math.max(0, details.seekTime));
    }
  });
  safeSet('seekbackward', (details) => {
    const offset = details.seekOffset || 10;
    handlers.onSeekBy(-Math.abs(offset));
  });
  safeSet('seekforward', (details) => {
    const offset = details.seekOffset || 10;
    handlers.onSeekBy(Math.abs(offset));
  });

  return () => {
    safeSet('play', null);
    safeSet('pause', null);
    safeSet('nexttrack', null);
    safeSet('previoustrack', null);
    safeSet('seekto', null);
    safeSet('seekbackward', null);
    safeSet('seekforward', null);
  };
}

let lastSyncedMetadataSignature = '';

export function syncMediaSessionPlaybackState(isPlaying: boolean): void {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
  const ms = navigator.mediaSession;
  const target: MediaSessionPlaybackState = isPlaying ? 'playing' : 'paused';
  try {
    if (ms.playbackState !== target) {
      ms.playbackState = target;
    }
  } catch {
    // ignore
  }
}

export function syncMediaSessionMetadata(
  track: Track | null,
  isPlaying: boolean,
  activeLyricLine?: string
): void {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
  const ms = navigator.mediaSession;

  if (!track) {
    lastSyncedMetadataSignature = '';
    try {
      ms.playbackState = 'none';
      ms.metadata = null;
    } catch {
      // ignore
    }
    return;
  }

  try {
    const targetState: MediaSessionPlaybackState = isPlaying ? 'playing' : 'paused';
    if (ms.playbackState !== targetState) {
      ms.playbackState = targetState;
    }
    if (typeof MediaMetadata !== 'undefined') {
      const albumLabel = activeLyricLine?.trim() || track.album || 'Soundway';
      const sig = `${track.id}|${track.title}|${track.artist}|${albumLabel}|${track.artworkUrl || ''}`;
      if (sig !== lastSyncedMetadataSignature || !ms.metadata) {
        lastSyncedMetadataSignature = sig;
        const artwork: MediaImage[] = track.artworkUrl
          ? [
              { src: track.artworkUrl, sizes: '192x192', type: 'image/jpeg' },
              { src: track.artworkUrl, sizes: '512x512', type: 'image/jpeg' },
            ]
          : [];
        ms.metadata = new MediaMetadata({
          title: track.title,
          artist: track.artist,
          album: albumLabel,
          artwork,
        });
      }
    }
  } catch {
    // ignore metadata errors
  }
}

export function syncMediaSessionPosition(
  durationSec: number,
  currentTimeSec: number,
  playbackRate = 1,
  isPlaying?: boolean
): void {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
  const ms = navigator.mediaSession;
  if (typeof ms.setPositionState !== 'function') return;
  if (!Number.isFinite(durationSec) || durationSec <= 0) return;

  try {
    const safePos = Math.max(0, Math.min(durationSec, currentTimeSec || 0));
    const safeRate =
      isPlaying === false
        ? 0
        : Number.isFinite(playbackRate) && playbackRate > 0
        ? playbackRate
        : 1;
    ms.setPositionState({
      duration: durationSec,
      playbackRate: safeRate,
      position: safePos,
    });
  } catch {
    // ignore unsupported position errors
  }
}

export function reinforceActiveMediaSession(
  track: Track | null,
  isPlaying: boolean,
  durationSec: number,
  currentTimeSec: number,
  activeLyricLine?: string,
  playbackRate = 1
): void {
  syncMediaSessionMetadata(track, isPlaying, activeLyricLine);
  if (track && durationSec > 0) {
    syncMediaSessionPosition(durationSec, currentTimeSec, playbackRate);
  }
}

export interface DocumentPipWindowApi {
  documentPictureInPicture?: {
    requestWindow: (opts?: { width?: number; height?: number }) => Promise<Window>;
    window: Window | null;
  };
}

export function isDocumentPipSupported(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean((window as unknown as DocumentPipWindowApi).documentPictureInPicture);
}
