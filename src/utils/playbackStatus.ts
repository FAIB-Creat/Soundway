export interface PlaybackErrorState {
  trackId: string;
  code: string;
  message: string;
}

export type PlayerStatusTone = 'error' | 'loading' | 'playing' | 'paused';

export interface PlayerStatusPillState {
  label: string;
  tone: PlayerStatusTone;
  isActiveDot: boolean;
}

export const JS_SAFETY_WATCHDOG_FIRST_MS = 13000;
export const JS_SAFETY_WATCHDOG_RETRY_MS = 11500;

export function classifyPlaybackErrorCode(
  rawError: unknown,
  isOffline = typeof navigator !== 'undefined' && navigator.onLine === false
): string {
  if (isOffline) return 'OFFLINE';
  const msg = (
    rawError instanceof Error
      ? rawError.message
      : typeof rawError === 'string'
      ? rawError
      : ''
  )
    .trim()
    .toUpperCase();
  if (!msg) return 'TIMEOUT_PREPARE';
  if (msg.includes('OFFLINE') || msg.includes('NETWORK_UNAVAILABLE') || msg.includes('NO INTERNET')) {
    return 'OFFLINE';
  }
  if (msg.includes('BIND_TIMEOUT')) return 'BIND_TIMEOUT';
  if (msg.includes('403') || msg.includes('FORBIDDEN')) return 'HTTP_403';
  if (msg.includes('NO_AUDIO_TRACK') || msg.includes('NO AUDIO TRACK') || msg.includes('SILENT STREAM')) {
    return 'NO_AUDIO_TRACK';
  }
  if (msg.includes('TIMEOUT_PREPARE') || msg.includes('PREPARE TIMEOUT') || msg.includes('STALLED')) {
    return 'TIMEOUT_PREPARE';
  }
  if (
    msg.includes('TIMEOUT_RESOLVE') ||
    msg.includes('TIDAK DITEMUKAN') ||
    msg.includes('TIMEOUT') ||
    msg.includes('RESOLVE')
  ) {
    return 'TIMEOUT_RESOLVE';
  }
  return 'TIMEOUT_PREPARE';
}

export function resolvePlayerStatusPill(input: {
  hasError?: boolean;
  isLoading: boolean;
  isBuffering?: boolean;
  isPrepared?: boolean;
  isPlaying: boolean;
  twsConnected?: boolean;
  eightDActive?: boolean;
  deviceLabel?: string;
}): PlayerStatusPillState {
  if (input.hasError) {
    return { label: 'Gagal', tone: 'error', isActiveDot: false };
  }
  if (input.isLoading || input.isBuffering || input.isPrepared === false) {
    return { label: 'Menyiapkan', tone: 'loading', isActiveDot: false };
  }
  if (input.isPlaying) {
    const label = input.twsConnected
      ? input.eightDActive
        ? '8D Audio'
        : input.deviceLabel || 'Diputar'
      : 'Diputar';
    return { label, tone: 'playing', isActiveDot: true };
  }
  return { label: 'Dijeda', tone: 'paused', isActiveDot: false };
}

export interface SafetyWatchdogHandle {
  cancel: () => void;
  getPhase: () => 'idle' | 'first' | 'retry' | 'expired';
}

export function startSafetyWatchdogTimers(params: {
  firstDelayMs?: number;
  retryDelayMs?: number;
  isCurrent: () => boolean;
  onFirstTimeout: () => void;
  onFinalTimeout: () => void;
}): SafetyWatchdogHandle {
  const firstMs = params.firstDelayMs ?? JS_SAFETY_WATCHDOG_FIRST_MS;
  const retryMs = params.retryDelayMs ?? JS_SAFETY_WATCHDOG_RETRY_MS;
  let phase: 'idle' | 'first' | 'retry' | 'expired' = 'first';
  let cancelled = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const cancel = () => {
    cancelled = true;
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    phase = 'idle';
  };

  timer = setTimeout(() => {
    timer = null;
    if (cancelled || !params.isCurrent()) {
      phase = 'idle';
      return;
    }
    phase = 'retry';
    params.onFirstTimeout();
    if (cancelled) {
      phase = 'idle';
      return;
    }
    timer = setTimeout(() => {
      timer = null;
      if (cancelled || !params.isCurrent()) {
        phase = 'idle';
        return;
      }
      phase = 'expired';
      params.onFinalTimeout();
    }, retryMs);
  }, firstMs);

  return {
    cancel,
    getPhase: () => phase,
  };
}
