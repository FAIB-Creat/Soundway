import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ChevronDown,
  Disc3,
  Headphones,
  Heart,
  Languages,
  ListMusic,
  Loader2,
  Mic2,
  Moon,
  Pause,
  Play,
  Plus,
  Repeat,
  Repeat1,
  RotateCw,
  Settings,
  SkipBack,
  SkipForward,
  Zap,
} from 'lucide-react';
import { soundclubEngine } from '../audio/soundclubEngine';
import {
  isAppIdlePaused,
  optimizeArtworkUrl,
} from '../services/audioResolver';
import {
  computeFreshExtrapolatedPositionMs,
  getLastAdvancePerfMs,
} from '../services/nativePlaybackBridge';
import {
  buildLineWordTimings,
  computeExactEnhancedWordProgress,
  distributePlainLyricsAcrossDuration,
  fetchTrackLyrics,
  getCachedLyrics,
  getCachedTranslation,
  isIndonesianLyricsOrTrack,
  isSpeedAlteredTrackOrMode,
  normalizeSyncedLyricLines,
  translateLyricsToIndonesian,
  type LyricsResult,
  type LyricsTranslationResult,
} from '../services/lyricsService';
import { QueueSheet } from './QueueSheet';
import {
  getLocalMonotonicClockState,
  registerNativePlaybackStateListener,
} from '../services/nativePlaybackBridge';
import { resolveCoverDisplayUrl, subscribeCoverBlobReady } from '../services/musicCatalog';
import type {
  AudioDeviceStatus,
  LyricsTextSize,
  RepeatMode,
  SoundEffectMode,
  Track,
} from '../types/music';
import { formatDuration } from '../utils/musicHelpers';
import {
  resolvePlayerStatusPill,
  type PlaybackErrorState,
} from '../utils/playbackStatus';

function InstantCoverImage({
  src,
  alt,
  className = '',
  iconSize = 52,
}: {
  src?: string;
  alt: string;
  className?: string;
  iconSize?: number;
}) {
  const [, setBlobTick] = useState(0);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  useEffect(() => subscribeCoverBlobReady(() => setBlobTick((n) => n + 1)), []);

  const cachedOrRaw = resolveCoverDisplayUrl(src);
  const resolvedSrc = cachedOrRaw.startsWith('blob:')
    ? cachedOrRaw
    : optimizeArtworkUrl(cachedOrRaw, 480) || cachedOrRaw;
  const failed = Boolean(resolvedSrc && failedSrc === resolvedSrc);
  if (!resolvedSrc || failed) {
    return (
      <div
        className={`flex items-center justify-center bg-[#121216] text-[#71717A] select-none ${className}`}
      >
        <Disc3 size={iconSize} />
      </div>
    );
  }

  return (
    <img
      key={resolvedSrc}
      src={resolvedSrc}
      alt={alt}
      loading="eager"
      decoding="async"
      fetchPriority="high"
      onError={() => setFailedSrc(resolvedSrc)}
      className={`object-cover bg-[#121216] ${className}`}
    />
  );
}

interface FullPlayerProps {
  track: Track;
  transitionDirection?: 1 | -1;
  isPlaying: boolean;
  isLoading: boolean;
  isPrepared?: boolean;
  isBuffering?: boolean;
  currentTime?: number;
  duration: number;
  effect: SoundEffectMode;
  deviceStatus: AudioDeviceStatus;
  glowColor?: string;
  isLiked: boolean;
  repeatMode: RepeatMode;
  lyricsTextSize: LyricsTextSize;
  autoDjMixActive: boolean;
  smartHookActive: boolean;
  smartHookRemainingSec?: number | null;
  sleepTimerLabel: string | null;
  onToggleLike: (track: Track) => void;
  onToggleEightD: () => void;
  onCycleRepeat: () => void;
  onToggleAutoDjMix: () => void;
  onToggleSmartHook: () => void;
  onOpenSettings: (tab?: 'settings' | 'sleep') => void;
  onClose: () => void;
  onTogglePlay: () => void;
  onNext: () => void;
  onPrev: () => void;
  onSeek: (seconds: number) => void;
  onSelectEffect: (effect: SoundEffectMode) => void;
  onSaveToPlaylist: (track: Track) => void;
  queue?: Track[];
  onPlayQueueTrack?: (track: Track) => void;
  onRemoveQueueTrack?: (trackId: string) => void;
  onMoveQueueTrack?: (fromIndex: number, toIndex: number) => void;
  playbackError?: PlaybackErrorState | null;
  onRetry?: () => void;
}

const COVER_TRANSITION_VARIANTS = {
  enter: {
    opacity: 0.7,
    scale: 0.96,
  },
  center: {
    opacity: 1,
    scale: 1,
  },
  exit: {
    opacity: 0,
    scale: 0.96,
  },
};

const METADATA_TRANSITION_VARIANTS = {
  enter: {
    opacity: 0.6,
    scale: 0.98,
  },
  center: {
    opacity: 1,
    scale: 1,
  },
  exit: {
    opacity: 0,
    scale: 0.98,
  },
};

const EFFECT_CARDS: Array<{
  id: SoundEffectMode;
  label: string;
  caption: string;
}> = [
  { id: 'original', label: 'Original', caption: 'Audio Asli · Tanpa efek tambahan' },
  { id: 'sped_up', label: 'Sped Up', caption: '1.22x Viral Pitch · Punchy Drum Boost' },
  { id: 'slowed_reverb', label: 'Slowed', caption: '0.85x Slowed · Cathedral Reverb 2.2s' },
  { id: 'bass_boost', label: 'Bass Boost', caption: 'Sub-Bass 65Hz +7dB · Mode Jedag-Jedug' },
];

const EQ_BAR_COUNT = 13;
const EQ_ANIMS = ['eq-bar-1', 'eq-bar-2', 'eq-bar-3', 'eq-bar-4', 'eq-bar-5'];
const EQ_WEIGHTS = [0.42, 0.64, 0.82, 0.95, 0.72, 1.0, 0.88, 1.0, 0.74, 0.92, 0.78, 0.62, 0.44];

function OledEqualizerBars({
  isPlaying,
  isLoading,
  paused = false,
  hasError = false,
  effect,
}: {
  isPlaying: boolean;
  isLoading: boolean;
  paused?: boolean;
  hasError?: boolean;
  effect: SoundEffectMode;
}) {
  const [isDocHidden, setIsDocHidden] = useState(
    () => typeof document !== 'undefined' && document.hidden
  );

  useEffect(() => {
    const onVis = () => setIsDocHidden(document.hidden);
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  const activeAnimating = isPlaying && !isLoading && !paused && !hasError && !isDocHidden;
  const hideBars = hasError || (paused && !isLoading);
  const speedMultiplier =
    effect === 'sped_up'
      ? 0.72
      : effect === 'slowed_reverb'
      ? 1.35
      : effect === 'bass_boost'
      ? 0.82
      : 1;

  return (
    <div className="w-full min-h-[24px] mb-3 flex flex-col items-center justify-center gap-1 select-none shrink-0">
      {!hideBars && (
        <div
          className="flex items-end justify-center gap-[5px] h-6"
          aria-hidden="true"
        >
          {Array.from({ length: EQ_BAR_COUNT }, (_, idx) => {
            const isAccentBar = idx >= 4 && idx <= 8;
            const restScale = EQ_WEIGHTS[idx] * 0.28;
            return (
              <span
                key={idx}
                className="w-[3px] h-full rounded-full origin-bottom transition-opacity duration-200 soundway-eq-bar"
                style={{
                  backgroundColor: isAccentBar ? 'var(--accent)' : '#F4F4F5',
                  opacity: activeAnimating ? (isAccentBar ? 0.95 : 0.6) : 0.28,
                  transform: activeAnimating ? undefined : `scaleY(${restScale})`,
                  willChange: 'transform',
                  animationName: activeAnimating ? EQ_ANIMS[idx % EQ_ANIMS.length] : 'none',
                  animationDuration: `${(0.75 * speedMultiplier + (idx % 3) * 0.14).toFixed(2)}s`,
                  animationTimingFunction: 'ease-in-out',
                  animationIterationCount: 'infinite',
                  animationDelay: `${idx * 65}ms`,
                  animationPlayState: activeAnimating ? 'running' : 'paused',
                }}
              />
            );
          })}
        </div>
      )}
      {isLoading && !hasError && (
        <p className="text-[11px] font-medium tracking-wide text-[#A1A1AA]">
          Menyiapkan audio...
        </p>
      )}
    </div>
  );
}

function normalizeFullPlayerDurationSec(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) {
    return 0;
  }
  return raw > 10000 ? raw / 1000 : raw;
}

function FullPlayerScrubber({
  trackId,
  fallbackDuration,
  initialCurrentTime = 0,
  isLoading = false,
  onScrubbingChange,
  onSeek,
}: {
  trackId: string;
  fallbackDuration: number;
  initialCurrentTime?: number;
  isLoading?: boolean;
  onScrubbingChange?: (scrubbing: boolean) => void;
  onSeek: (seconds: number) => void;
}) {
  const scrubberTrackRef = useRef<HTMLDivElement | null>(null);
  const fillBarRef = useRef<HTMLDivElement | null>(null);
  const thumbRef = useRef<HTMLSpanElement | null>(null);
  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const elapsedTextRef = useRef<HTMLSpanElement | null>(null);
  const durationTextRef = useRef<HTMLSpanElement | null>(null);

  const prevTrackIdRenderRef = useRef(trackId);
  const nextFallbackDur = normalizeFullPlayerDurationSec(fallbackDuration) || 210;
  const isRenderTrackReset = prevTrackIdRenderRef.current !== trackId;

  const liveTimeRef = useRef(isLoading ? 0 : Math.max(0, initialCurrentTime || 0));
  const liveDurationRef = useRef(nextFallbackDur);
  const isScrubbingRef = useRef(false);
  const scrubPreviewRef = useRef<number | null>(null);
  const lastPaintAtRef = useRef(0);
  const postSeekTargetRef = useRef<number | null>(null);
  const postSeekHoldUntilRef = useRef(0);

  if (isRenderTrackReset) {
    prevTrackIdRenderRef.current = trackId;
    liveTimeRef.current = 0;
    liveDurationRef.current = nextFallbackDur;
    postSeekTargetRef.current = null;
    postSeekHoldUntilRef.current = 0;
    isScrubbingRef.current = false;
    scrubPreviewRef.current = null;
    lastPaintAtRef.current = 0;
  }

  const [isScrubbing, setIsScrubbing] = useState(false);
  const [isScrubHover, setIsScrubHover] = useState(false);

  const paintScrubberDom = useCallback((timeSec: number, durSec: number) => {
    const safeDur = durSec > 0 ? durSec : 210;
    const clampedTime = Math.max(0, Math.min(safeDur, timeSec));
    const ratio = Math.max(0, Math.min(1, clampedTime / safeDur));
    const pct = `${(ratio * 100).toFixed(3)}%`;
    const formattedTime = formatDuration(clampedTime);

    if (fillBarRef.current) {
      fillBarRef.current.style.transition = 'none';
      fillBarRef.current.style.transform = `scaleX(${ratio.toFixed(5)})`;
    }
    if (thumbRef.current) {
      thumbRef.current.style.transform = `translate3d(${pct}, 0, 0)`;
    }
    if (tooltipRef.current) {
      tooltipRef.current.style.transform = `translate3d(${pct}, 0, 0)`;
      const inner = tooltipRef.current.firstElementChild as HTMLElement | null;
      if (inner) inner.textContent = formattedTime;
    }
    if (elapsedTextRef.current) {
      elapsedTextRef.current.textContent = formattedTime;
    }
    if (durationTextRef.current) {
      durationTextRef.current.textContent = formatDuration(safeDur);
    }
    if (scrubberTrackRef.current) {
      scrubberTrackRef.current.setAttribute('aria-valuemax', String(Math.round(safeDur)));
      scrubberTrackRef.current.setAttribute('aria-valuenow', String(Math.round(clampedTime)));
    }
  }, []);

  useLayoutEffect(() => {
    postSeekTargetRef.current = null;
    postSeekHoldUntilRef.current = 0;
    isScrubbingRef.current = false;
    scrubPreviewRef.current = null;
    lastPaintAtRef.current = 0;
    onScrubbingChange?.(false);
    const nextDur = normalizeFullPlayerDurationSec(fallbackDuration) || 210;
    liveDurationRef.current = nextDur;
    const resetPos = isLoading
      ? 0
      : Math.max(0, Math.min(nextDur, Number.isFinite(initialCurrentTime) ? initialCurrentTime : 0));
    liveTimeRef.current = resetPos;
    paintScrubberDom(resetPos, nextDur);
  }, [trackId, paintScrubberDom, onScrubbingChange]);

  useLayoutEffect(() => {
    const nextDur = normalizeFullPlayerDurationSec(fallbackDuration) || 210;
    liveDurationRef.current = nextDur;
    paintScrubberDom(
      scrubPreviewRef.current !== null
        ? scrubPreviewRef.current
        : Math.min(nextDur, liveTimeRef.current),
      nextDur
    );
  }, [fallbackDuration, trackId, paintScrubberDom]);

  useLayoutEffect(() => {
    if (isScrubbingRef.current) return;
    const clampedPropTime = Math.max(
      0,
      Math.min(liveDurationRef.current > 0 ? liveDurationRef.current : 210, initialCurrentTime || 0)
    );
    const heldTarget = postSeekTargetRef.current;
    if (heldTarget !== null) {
      if (Date.now() < postSeekHoldUntilRef.current) {
        if (Math.abs(clampedPropTime - heldTarget) > 2.5) {
          return;
        }
        postSeekTargetRef.current = null;
      } else {
        postSeekTargetRef.current = null;
      }
    }
    const isInitialPaint = lastPaintAtRef.current === 0;
    if (!isInitialPaint && Math.abs(clampedPropTime - liveTimeRef.current) < 1.0) {
      return;
    }
    lastPaintAtRef.current = typeof performance !== 'undefined' ? performance.now() : Date.now();
    liveTimeRef.current = clampedPropTime;
    paintScrubberDom(clampedPropTime, liveDurationRef.current);
  }, [trackId, initialCurrentTime, paintScrubberDom]);

  useEffect(() => {
    return soundclubEngine.subscribeProgress((progress) => {
      const { currentTime, duration } = progress;
      const progTrackId = (progress as { trackId?: string }).trackId;
      if (progTrackId && progTrackId !== trackId) return;
      if (!progTrackId && currentTime === 0 && duration === 0 && liveTimeRef.current > 0.5) {
        return;
      }
      const normDur = normalizeFullPlayerDurationSec(duration);
      if (normDur > 0) liveDurationRef.current = normDur;
      if (isScrubbingRef.current) return;
      const activeDur = liveDurationRef.current > 0 ? liveDurationRef.current : 210;
      const clampedIncoming = Math.max(0, Math.min(activeDur, Number.isFinite(currentTime) ? currentTime : 0));
      const heldTarget = postSeekTargetRef.current;
      if (heldTarget !== null) {
        if (Date.now() < postSeekHoldUntilRef.current) {
          if (Math.abs(clampedIncoming - heldTarget) > 2.5) {
            return;
          }
          postSeekTargetRef.current = null;
        } else {
          postSeekTargetRef.current = null;
        }
      }
      const prevTime = liveTimeRef.current;
      liveTimeRef.current = clampedIncoming;
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const wholeSecondChanged = Math.floor(clampedIncoming) !== Math.floor(prevTime);
      if (
        wholeSecondChanged ||
        now - lastPaintAtRef.current >= 40 ||
        clampedIncoming <= 0.15 ||
        Math.abs(clampedIncoming - prevTime) > 0.25
      ) {
        lastPaintAtRef.current = now;
        paintScrubberDom(clampedIncoming, activeDur);
      }
    });
  }, [trackId, paintScrubberDom]);

  const safeDuration =
    liveDurationRef.current > 0 ? liveDurationRef.current : nextFallbackDur;
  const initialClamped = isRenderTrackReset
    ? 0
    : Math.max(0, Math.min(safeDuration, initialCurrentTime));
  const initialRatio = Math.max(0, Math.min(1, initialClamped / safeDuration));
  const initialPct = `${(initialRatio * 100).toFixed(3)}%`;

  return (
    <div className="space-y-1">
      <div
        ref={scrubberTrackRef}
        role="slider"
        tabIndex={0}
        aria-label="Geser posisi lagu"
        aria-valuemin={0}
        aria-valuemax={Math.round(safeDuration)}
        aria-valuenow={Math.round(initialClamped)}
        onPointerEnter={() => setIsScrubHover(true)}
        onPointerLeave={() => {
          if (!isScrubbingRef.current) setIsScrubHover(false);
        }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          const rect = e.currentTarget.getBoundingClientRect();
          const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
          const dur = liveDurationRef.current > 0 ? liveDurationRef.current : safeDuration;
          const maxSeek = dur > 1 ? dur - 0.5 : dur;
          const targetSec = Math.max(0, Math.min(maxSeek, frac * dur));
          isScrubbingRef.current = true;
          scrubPreviewRef.current = targetSec;
          setIsScrubbing(true);
          onScrubbingChange?.(true);
          paintScrubberDom(targetSec, dur);
        }}
        onPointerMove={(e) => {
          if (!isScrubbingRef.current) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
          const dur = liveDurationRef.current > 0 ? liveDurationRef.current : safeDuration;
          const maxSeek = dur > 1 ? dur - 0.5 : dur;
          const targetSec = Math.max(0, Math.min(maxSeek, frac * dur));
          scrubPreviewRef.current = targetSec;
          paintScrubberDom(targetSec, dur);
        }}
        onPointerUp={(e) => {
          if (!isScrubbingRef.current) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
          const dur = liveDurationRef.current > 0 ? liveDurationRef.current : safeDuration;
          const maxSeek = dur > 1 ? dur - 0.5 : dur;
          const targetSec = Math.max(0, Math.min(maxSeek, frac * dur));
          postSeekTargetRef.current = targetSec;
          postSeekHoldUntilRef.current = Date.now() + 800;
          isScrubbingRef.current = false;
          scrubPreviewRef.current = null;
          setIsScrubbing(false);
          onScrubbingChange?.(false);
          liveTimeRef.current = targetSec;
          paintScrubberDom(targetSec, dur);
          onSeek(targetSec);
        }}
        onPointerCancel={() => {
          isScrubbingRef.current = false;
          scrubPreviewRef.current = null;
          setIsScrubbing(false);
          onScrubbingChange?.(false);
          paintScrubberDom(liveTimeRef.current, liveDurationRef.current);
        }}
        onKeyDown={(e) => {
          const dur = liveDurationRef.current > 0 ? liveDurationRef.current : safeDuration;
          const maxSeek = dur > 1 ? dur - 0.5 : dur;
          if (e.key === 'ArrowRight') {
            e.preventDefault();
            const nextSec = Math.max(0, Math.min(maxSeek, liveTimeRef.current + 5));
            postSeekTargetRef.current = nextSec;
            postSeekHoldUntilRef.current = Date.now() + 800;
            liveTimeRef.current = nextSec;
            paintScrubberDom(nextSec, dur);
            onSeek(nextSec);
          } else if (e.key === 'ArrowLeft') {
            e.preventDefault();
            const nextSec = Math.max(0, liveTimeRef.current - 5);
            postSeekTargetRef.current = nextSec;
            postSeekHoldUntilRef.current = Date.now() + 800;
            liveTimeRef.current = nextSec;
            paintScrubberDom(nextSec, dur);
            onSeek(nextSec);
          }
        }}
        className="relative py-2.5 cursor-pointer touch-none select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 rounded-lg"
      >
        <div
          ref={tooltipRef}
          aria-hidden="true"
          style={{
            transform: `translate3d(${initialPct}, 0, 0)`,
            willChange: 'transform',
          }}
          className="pointer-events-none absolute -top-4 left-0 w-full h-0"
        >
          <span
            className={`inline-block -translate-x-1/2 -translate-y-full px-2 py-0.5 rounded-md bg-[#121216] border border-white/[0.12] text-[11px] font-mono tabular-nums text-[#F4F4F5] transition-[transform,opacity] duration-150 ${
              isScrubbing || isScrubHover
                ? 'opacity-100 scale-100'
                : 'opacity-0 scale-95'
            }`}
          >
            {formatDuration(initialClamped)}
          </span>
        </div>

        <div
          style={{
            transform: isScrubbing || isScrubHover ? 'scaleY(1.65)' : 'scaleY(1)',
          }}
          className="relative w-full h-[4px] rounded-full bg-white/[0.14] overflow-visible transition-transform duration-150 origin-center"
        >
          <div
            ref={fillBarRef}
            style={{
              backgroundColor: 'var(--accent)',
              transform: `scaleX(${initialRatio.toFixed(5)})`,
              transformOrigin: 'left center',
              willChange: 'transform',
              transition: 'none',
            }}
            className="w-full h-full rounded-full"
          />
          <span
            ref={thumbRef}
            aria-hidden="true"
            style={{
              transform: `translate3d(${initialPct}, 0, 0)`,
              willChange: 'transform',
            }}
            className="pointer-events-none absolute inset-0 w-full h-full"
          >
            <span
              style={{
                transform: `translate3d(-50%, -50%, 0) scale(${
                  isScrubbing ? 1.25 : isScrubHover ? 1.05 : 0.78
                })`,
              }}
              className="absolute top-1/2 left-0 w-3.5 h-3.5 rounded-full bg-[#F4F4F5] transition-transform duration-150"
            />
          </span>
        </div>
      </div>
      <div className="flex items-center justify-between text-[11px] text-[#71717A] font-mono tabular-nums">
        <span ref={elapsedTextRef} className="shrink-0 whitespace-nowrap">
          {formatDuration(initialClamped)}
        </span>
        <span ref={durationTextRef} className="shrink-0 whitespace-nowrap">
          {formatDuration(safeDuration)}
        </span>
      </div>
    </div>
  );
}

function SmartHookButton({
  smartHookActive,
  initialRemainingSec = null,
  onToggleSmartHook,
}: {
  smartHookActive: boolean;
  initialRemainingSec?: number | null;
  onToggleSmartHook: () => void;
}) {
  const [remainingSec, setRemainingSec] = useState<number | null>(initialRemainingSec);

  useEffect(() => {
    if (!smartHookActive) {
      setRemainingSec(null);
      return;
    }
    return soundclubEngine.subscribeProgress(({ smartHookRemainingSec }) => {
      setRemainingSec(smartHookRemainingSec);
    });
  }, [smartHookActive]);

  return (
    <button
      type="button"
      onClick={onToggleSmartHook}
      aria-pressed={smartHookActive}
      className={`h-[38px] px-3 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 transition-[transform,background-color,color] duration-150 ease-[cubic-bezier(0.34,1.56,0.64,1)] active:scale-[0.94] ${
        smartHookActive
          ? 'bg-[#F5F5F7] text-[#09090B]'
          : 'bg-[#15151C] text-[#E4E4E7] hover:bg-[#1D1D26]'
      }`}
    >
      <Zap size={13} aria-hidden="true" />
      <span className="whitespace-nowrap font-sans">
        {smartHookActive
          ? remainingSec !== null
            ? `Reff · ${remainingSec}d`
            : 'Reff · Aktif'
          : 'Putar Reff Saja'}
      </span>
    </button>
  );
}

export const FullPlayer = memo(function FullPlayer({
  track,
  isPlaying,
  isLoading,
  isPrepared,
  isBuffering,
  currentTime = 0,
  duration,
  effect,
  deviceStatus,
  isLiked,
  repeatMode,
  lyricsTextSize,
  autoDjMixActive,
  smartHookActive,
  smartHookRemainingSec = null,
  sleepTimerLabel,
  onToggleLike,
  onToggleEightD,
  onCycleRepeat,
  onToggleAutoDjMix,
  onToggleSmartHook,
  onOpenSettings,
  onClose,
  onTogglePlay,
  onNext,
  onPrev,
  onSeek,
  onSelectEffect,
  onSaveToPlaylist,
  queue = [],
  onPlayQueueTrack,
  onRemoveQueueTrack,
  onMoveQueueTrack,
  playbackError = null,
  onRetry,
}: FullPlayerProps) {
  const hasPlaybackError = Boolean(playbackError && playbackError.trackId === track.id);
  const showLoadingSpinner = !hasPlaybackError && (isLoading || (isPlaying && (!isPrepared || isBuffering)));
  const statusPill = resolvePlayerStatusPill({
    hasError: hasPlaybackError,
    isLoading,
    isBuffering,
    isPrepared,
    isPlaying,
    twsConnected: deviceStatus.twsConnected,
    eightDActive: deviceStatus.eightDActive,
    deviceLabel: deviceStatus.deviceLabel,
  });
  const normPropDuration = normalizeFullPlayerDurationSec(duration);
  const normTrackDuration =
    normalizeFullPlayerDurationSec((track as Track & { durationSec?: number }).durationSec) ||
    normalizeFullPlayerDurationSec(track.officialDuration) ||
    normalizeFullPlayerDurationSec(track.duration) ||
    210;
  const safeDuration = normPropDuration > 0 ? normPropDuration : normTrackDuration;
  const [isScrubbingClock, setIsScrubbingClock] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);
  const [tiltStyle, setTiltStyle] = useState({ rotateX: 0, rotateY: 0 });
  const coverPlayingScale = isPlaying ? 1 : 0.93;

  const [lyricsOpen, setLyricsOpen] = useState(false);

  useEffect(() => {
    soundclubEngine.setLyricsPanelOpen(lyricsOpen);
    return () => {
      soundclubEngine.setLyricsPanelOpen(false);
    };
  }, [lyricsOpen]);

  useEffect(() => {
    const onCloseLyrics = () => setLyricsOpen(false);
    window.addEventListener('soundway:close-lyrics', onCloseLyrics);
    return () => window.removeEventListener('soundway:close-lyrics', onCloseLyrics);
  }, []);

  const initialRefDur =
    normalizeFullPlayerDurationSec(track.officialDuration) ||
    normalizeFullPlayerDurationSec(track.duration) ||
    undefined;
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const [lyricsData, setLyricsData] = useState<LyricsResult | null>(() =>
    getCachedLyrics(track.title, track.artist, track.id, initialRefDur)
  );
  const [translateIdEnabled, setTranslateIdEnabled] = useState(() => {
    try {
      return localStorage.getItem('soundway_lyrics_tr_enabled') === 'true';
    } catch {
      return false;
    }
  });
  const [translationLoading, setTranslationLoading] = useState(false);
  const [translationData, setTranslationData] = useState<LyricsTranslationResult | null>(() =>
    getCachedTranslation(track.title, track.artist)
  );

  const lyricsScrollRef = useRef<HTMLDivElement | null>(null);
  const lyricLineRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const userScrollingUntilRef = useRef(0);
  const relockTimerRef = useRef<number | null>(null);
  const needsInstantJumpRef = useRef(true);
  const [lyricsFetchedOnce, setLyricsFetchedOnce] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem('soundway_lyrics_tr_enabled', String(translateIdEnabled));
    } catch {
      // ignore
    }
  }, [translateIdEnabled]);

  const [isDocHidden, setIsDocHidden] = useState(
    () => typeof document !== 'undefined' && document.hidden
  );
  useEffect(() => {
    const onVisibility = () => {
      setIsDocHidden(document.hidden);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  const resolveModePlaybackRate = useCallback((mode?: string, explicitRate?: number): number => {
    if (typeof explicitRate === 'number' && Number.isFinite(explicitRate) && explicitRate >= 0.5 && explicitRate <= 2.0) {
      return explicitRate;
    }
    if (mode === 'sped_up') return 1.22;
    if (mode === 'slowed_reverb' || mode === 'slowed') return 0.85;
    return 1.0;
  }, []);

  const expectedDurationRef = useRef<number>(duration > 20 ? duration : track.duration);
  const lyricSeekGuardRef = useRef<{ targetSec: number; expiresAt: number } | null>(null);
  const [activeLineIndexState, setActiveLineIndexState] = useState<number>(-1);
  const activeLineIndexRef = useRef<number>(-1);
  const [activeWordIndexState, setActiveWordIndexState] = useState<number>(-1);
  const activeWordIndexRef = useRef<number>(-1);
  const [inInstrumentalGap, setInInstrumentalGap] = useState<boolean>(false);
  const inInstrumentalGapRef = useRef<boolean>(false);
  const anchorRef = useRef<{
    posSec: number;
    clientMs: number;
    playbackRate: number;
    audioMode: string;
  }>({
    posSec: Math.max(0, currentTime || 0),
    clientMs: typeof performance !== 'undefined' ? performance.now() : Date.now(),
    playbackRate: resolveModePlaybackRate(effect),
    audioMode: effect,
  });
  const monotonicSecRef = useRef<number>(Math.max(0, currentTime || 0));
  const snapNextFrameRef = useRef(false);
  const prevTrackIdRef = useRef<string>(track.id);
  const prevEffectRef = useRef<SoundEffectMode>(effect);

  useEffect(() => {
    expectedDurationRef.current = duration > 20 ? duration : track.duration;
  }, [duration, track.duration]);

  const isTrackTransitionFrame = prevTrackIdRef.current !== track.id;
  const displayCurrentTime = isTrackTransitionFrame
    ? 0
    : safeDuration > 0
    ? Math.min(Math.max(0, currentTime || 0), safeDuration)
    : Math.max(0, currentTime || 0);

  useLayoutEffect(() => {
    const trackRefDur =
      normalizeFullPlayerDurationSec(track.officialDuration) ||
      normalizeFullPlayerDurationSec(track.duration) ||
      undefined;
    lyricLineRefs.current = [];
    userScrollingUntilRef.current = 0;
    needsInstantJumpRef.current = true;
    snapNextFrameRef.current = true;
    lyricSeekGuardRef.current = null;
    monotonicSecRef.current = 0;
    activeLineIndexRef.current = -1;
    activeWordIndexRef.current = -1;
    inInstrumentalGapRef.current = false;
    setActiveLineIndexState(-1);
    setActiveWordIndexState(-1);
    setInInstrumentalGap(false);
    anchorRef.current = {
      posSec: 0,
      clientMs: performance.now(),
      playbackRate: resolveModePlaybackRate(effect),
      audioMode: effect,
    };
    const cachedImmediate = getCachedLyrics(track.title, track.artist, track.id, trackRefDur);
    const validCached =
      cachedImmediate && cachedImmediate.status !== 'none' ? cachedImmediate : null;
    setLyricsLoading(false);
    setLyricsFetchedOnce(Boolean(validCached));
    setTranslationLoading(false);
    setLyricsData(validCached);
    setTranslationData(getCachedTranslation(track.title, track.artist));
    if (lyricsScrollRef.current) {
      lyricsScrollRef.current.scrollTop = 0;
    }
  }, [track.id, track.title, track.artist, track.officialDuration, track.duration, resolveModePlaybackRate]);

  const activeSyncedLines = useMemo(() => {
    if (!lyricsData || lyricsData.status === 'none') return [];
    if (Array.isArray(lyricsData.syncedLines) && lyricsData.syncedLines.length > 0) {
      return normalizeSyncedLyricLines(lyricsData.syncedLines, safeDuration);
    }
    if (lyricsData.plainLyrics) {
      return distributePlainLyricsAcrossDuration(lyricsData.plainLyrics, safeDuration);
    }
    return [];
  }, [lyricsData, safeDuration]);

  const autoTimelineScale = useMemo(() => {
    if (!isSpeedAlteredTrackOrMode(track.title, effect)) {
      return 1.0;
    }
    const sourceDur = lyricsData?.sourceDurationSec || lyricsData?.matchedDuration || 0;
    const actualAudioDur = safeDuration > 30 ? safeDuration : 0;
    if (sourceDur > 30 && actualAudioDur > 30) {
      const ratio = sourceDur / actualAudioDur;
      if (ratio >= 0.62 && ratio <= 1.48 && Math.abs(ratio - 1.0) >= 0.06) {
        return ratio;
      }
    }
    return 1.0;
  }, [track.title, effect, lyricsData?.sourceDurationSec, lyricsData?.matchedDuration, safeDuration]);

  const wordMetaPerLine = useMemo(() => {
    const totalDur = duration > 20 ? duration : track.duration;
    return activeSyncedLines.map((line, idx) => {
      const nextLineStartSec =
        idx + 1 < activeSyncedLines.length
          ? activeSyncedLines[idx + 1].time
          : totalDur && totalDur > line.time
          ? Math.min(totalDur, line.time + 8)
          : undefined;
      return buildLineWordTimings(line.text, line.words, line.time, nextLineStartSec);
    });
  }, [activeSyncedLines, duration, track.duration]);

  const paintLyricsAtTime = useCallback(
    (audioSec: number, _applyLead: boolean) => {
      const effectiveTime = Math.max(0, audioSec * autoTimelineScale);
      let nextIdx = -1;
      for (let i = activeSyncedLines.length - 1; i >= 0; i--) {
        if (activeSyncedLines[i].time <= effectiveTime + 0.02) {
          nextIdx = i;
          break;
        }
      }

      if (nextIdx !== activeLineIndexRef.current) {
        const prevIdx = activeLineIndexRef.current;
        if (prevIdx >= 0) {
          const prevLineEl = lyricLineRefs.current[prevIdx];
          const prevWordEls = prevLineEl?.querySelectorAll<HTMLElement>('[data-karaoke-word]');
          if (prevWordEls) {
            for (let pw = 0; pw < prevWordEls.length; pw++) {
              const pEl = prevWordEls[pw];
              pEl.style.backgroundImage = '';
              pEl.style.webkitBackgroundClip = '';
              pEl.style.backgroundClip = '';
              pEl.style.color = '';
              pEl.style.transform = '';
            }
          }
        }
        activeLineIndexRef.current = nextIdx;
        setActiveLineIndexState(nextIdx);
      }

      if (nextIdx >= 0 && nextIdx + 1 < activeSyncedLines.length) {
        const line = activeSyncedLines[nextIdx];
        const nextLineObj = activeSyncedLines[nextIdx + 1];
        const estEndSec =
          line && typeof line.estimatedEndSec === 'number' && Number.isFinite(line.estimatedEndSec)
            ? line.estimatedEndSec
            : (line?.time ?? 0) + 4.0;
        const showGap =
          Boolean(nextLineObj) &&
          nextLineObj.time - estEndSec >= 5.0 &&
          effectiveTime >= estEndSec &&
          effectiveTime < nextLineObj.time - 0.12;
        if (showGap !== inInstrumentalGapRef.current) {
          inInstrumentalGapRef.current = showGap;
          setInInstrumentalGap(showGap);
        }
      } else if (inInstrumentalGapRef.current) {
        inInstrumentalGapRef.current = false;
        setInInstrumentalGap(false);
      }

      let nextWordIdx = -1;
      if (nextIdx >= 0 && nextIdx < wordMetaPerLine.length) {
        const activeMeta = wordMetaPerLine[nextIdx];
        const activeLineEl = lyricLineRefs.current[nextIdx];
        const wordEls = activeLineEl
          ? activeLineEl.querySelectorAll<HTMLElement>('[data-karaoke-word]')
          : null;
        if (activeMeta && Array.isArray(activeMeta.words) && activeMeta.words.length > 0) {
          for (let w = 0; w < activeMeta.words.length; w++) {
            const wSlot = activeMeta.words[w];
            if (!wSlot) continue;
            const wp = computeExactEnhancedWordProgress(wSlot, effectiveTime);
            if (wp > 0.01) {
              nextWordIdx = w;
            }
            const wEl = wordEls?.[w];
            if (wEl) {
              const pct = Math.max(0, Math.min(100, wp * 100));
              if (pct <= 0.5) {
                wEl.style.backgroundImage = 'none';
                wEl.style.webkitBackgroundClip = 'border-box';
                wEl.style.backgroundClip = 'border-box';
                wEl.style.color = 'rgba(255,255,255,0.48)';
                wEl.style.transform = 'translate3d(0,0,0)';
              } else if (pct >= 99.5) {
                wEl.style.backgroundImage = 'none';
                wEl.style.webkitBackgroundClip = 'border-box';
                wEl.style.backgroundClip = 'border-box';
                wEl.style.color = '#FFFFFF';
                wEl.style.transform = 'translate3d(0,0,0)';
              } else {
                const softEdge = Math.min(100, pct + 14);
                const liftPx = (-1.6 * Math.sin(wp * Math.PI)).toFixed(2);
                wEl.style.backgroundImage = `linear-gradient(90deg, #FFFFFF 0%, #FFFFFF ${pct.toFixed(1)}%, rgba(255,255,255,0.48) ${softEdge.toFixed(1)}%, rgba(255,255,255,0.48) 100%)`;
                wEl.style.webkitBackgroundClip = 'text';
                wEl.style.backgroundClip = 'text';
                wEl.style.color = 'transparent';
                wEl.style.transform = `translate3d(0,${liftPx}px,0)`;
              }
            }
          }
        }
      }
      if (nextWordIdx !== activeWordIndexRef.current) {
        activeWordIndexRef.current = nextWordIdx;
        setActiveWordIndexState(nextWordIdx);
      }
    },
    [activeSyncedLines, wordMetaPerLine, autoTimelineScale]
  );

  useEffect(() => {
    if (prevEffectRef.current === effect) return;
    prevEffectRef.current = effect;
    const liveClock = soundclubEngine.getLiveLyricsClock();
    const nativeClock = getLocalMonotonicClockState();
    const rawPos = Math.max(0, liveClock.time || monotonicSecRef.current || nativeClock.positionMs / 1000);
    const clampedPos = safeDuration > 0 ? Math.min(rawPos, safeDuration) : rawPos;
    const nextRate = resolveModePlaybackRate(effect, liveClock.playbackRate);
    anchorRef.current = {
      posSec: clampedPos,
      clientMs: performance.now(),
      playbackRate: nextRate,
      audioMode: effect,
    };
    monotonicSecRef.current = clampedPos;
    snapNextFrameRef.current = true;
    paintLyricsAtTime(clampedPos, false);
  }, [effect, safeDuration, resolveModePlaybackRate, paintLyricsAtTime]);

  useEffect(() => {
    const onClockSnap = (ev: Event) => {
      const detail = (ev as CustomEvent<{
        posSec?: number;
        playbackRate?: number;
        audioMode?: string;
      }>).detail;
      const liveClock = soundclubEngine.getLiveLyricsClock();
      const rawPos =
        typeof detail?.posSec === 'number' && Number.isFinite(detail.posSec)
          ? Math.max(0, detail.posSec)
          : Math.max(0, liveClock.time || monotonicSecRef.current);
      const clampedPos = safeDuration > 0 ? Math.min(rawPos, safeDuration) : rawPos;
      const mode = detail?.audioMode || liveClock.audioMode || anchorRef.current.audioMode || effect;
      const rate = resolveModePlaybackRate(mode, detail?.playbackRate || liveClock.playbackRate);
      anchorRef.current = {
        posSec: clampedPos,
        clientMs: performance.now(),
        playbackRate: rate,
        audioMode: mode,
      };
      monotonicSecRef.current = clampedPos;
      snapNextFrameRef.current = true;
      userScrollingUntilRef.current = 0;
      needsInstantJumpRef.current = true;
      paintLyricsAtTime(clampedPos, false);
    };
    window.addEventListener('soundway:lyric-clock-snap', onClockSnap);
    const unsubNative = registerNativePlaybackStateListener((event) => {
      if (event.trackId && event.trackId !== track.id) return;
      const rawSec =
        typeof event.positionMs === 'number' && Number.isFinite(event.positionMs)
          ? Math.max(0, event.positionMs / 1000)
          : null;
      if (rawSec === null) return;
      const clampedSec = safeDuration > 0 ? Math.min(rawSec, safeDuration) : rawSec;
      const nextMode = event.audioMode || anchorRef.current.audioMode || effect;
      const nextRate = resolveModePlaybackRate(nextMode, event.playbackRate);
      const modeChanged = nextMode !== anchorRef.current.audioMode;
      const largeJump = Math.abs(clampedSec - monotonicSecRef.current) > 0.85;
      anchorRef.current = {
        posSec: clampedSec,
        clientMs: performance.now(),
        playbackRate: nextRate,
        audioMode: nextMode,
      };
      if (modeChanged || largeJump) {
        monotonicSecRef.current = clampedSec;
        snapNextFrameRef.current = true;
        paintLyricsAtTime(clampedSec, isPlaying && !isBuffering);
      }
    });
    return () => {
      window.removeEventListener('soundway:lyric-clock-snap', onClockSnap);
      unsubNative();
    };
  }, [track.id, effect, safeDuration, isPlaying, isBuffering, resolveModePlaybackRate, paintLyricsAtTime]);

  useLayoutEffect(() => {
    const rawPropTime = Number.isFinite(currentTime) ? Math.max(0, currentTime) : 0;
    const safePropTime = safeDuration > 0 ? Math.min(rawPropTime, safeDuration) : rawPropTime;
    if (prevTrackIdRef.current !== track.id) {
      prevTrackIdRef.current = track.id;
      monotonicSecRef.current = 0;
      snapNextFrameRef.current = true;
      lyricSeekGuardRef.current = null;
      anchorRef.current = {
        posSec: 0,
        clientMs: performance.now(),
        playbackRate: resolveModePlaybackRate(effect),
        audioMode: effect,
      };
      paintLyricsAtTime(0, false);
      return;
    }

    const guard = lyricSeekGuardRef.current;
    if (guard) {
      if (Date.now() < guard.expiresAt) {
        if (Math.abs(safePropTime - guard.targetSec) > 2.5) {
          return;
        }
        lyricSeekGuardRef.current = null;
      } else {
        lyricSeekGuardRef.current = null;
      }
    }

    const delta = safePropTime - monotonicSecRef.current;
    const isSeekJump = Math.abs(delta) > 1.2 || snapNextFrameRef.current;
    if (isSeekJump) {
      monotonicSecRef.current = safePropTime;
      snapNextFrameRef.current = false;
      userScrollingUntilRef.current = 0;
    } else if (delta < 0 && Math.abs(delta) < 0.025) {
      // suppress sub-25ms micro-jitter only so lyrics never latch ahead of the singer
    } else {
      monotonicSecRef.current = safePropTime;
    }

    const syncedSec =
      safeDuration > 0 ? Math.min(monotonicSecRef.current, safeDuration) : monotonicSecRef.current;
    monotonicSecRef.current = syncedSec;
    anchorRef.current = {
      posSec: syncedSec,
      clientMs: performance.now(),
      playbackRate: resolveModePlaybackRate(
        anchorRef.current.audioMode || effect,
        soundclubEngine.getLiveLyricsClock().playbackRate
      ),
      audioMode: anchorRef.current.audioMode || effect,
    };
    paintLyricsAtTime(syncedSec, isPlaying && !isBuffering);
  }, [currentTime, track.id, safeDuration, effect, isPlaying, isBuffering, resolveModePlaybackRate, paintLyricsAtTime]);

  const isClockActive =
    lyricsOpen &&
    isPlaying &&
    !isLoading &&
    isPrepared !== false &&
    !isBuffering &&
    !isScrubbingClock &&
    !isDocHidden;

  useEffect(() => {
    if (!lyricsOpen) return;
    const liveClock = soundclubEngine.getLiveLyricsClock();
    const initialPos = Math.max(0, liveClock.time || monotonicSecRef.current);
    const clampedPos = safeDuration > 0 ? Math.min(initialPos, safeDuration) : initialPos;
    const rate = resolveModePlaybackRate(liveClock.audioMode || effect, liveClock.playbackRate);
    anchorRef.current = {
      posSec: clampedPos,
      clientMs: performance.now(),
      playbackRate: rate,
      audioMode: liveClock.audioMode || effect,
    };
    monotonicSecRef.current = clampedPos;
    snapNextFrameRef.current = true;
    paintLyricsAtTime(clampedPos, isClockActive);
  }, [lyricsOpen, safeDuration, effect, isClockActive, resolveModePlaybackRate, paintLyricsAtTime]);

  useEffect(() => {
    if (!isClockActive) return;
    const initialLive = soundclubEngine.getLiveLyricsClock();
    const startSec =
      Number.isFinite(initialLive.time) && initialLive.time >= 0
        ? initialLive.time
        : monotonicSecRef.current;
    anchorRef.current = {
      posSec: safeDuration > 0 ? Math.min(startSec, safeDuration) : startSec,
      clientMs: performance.now(),
      playbackRate: resolveModePlaybackRate(
        initialLive.audioMode || anchorRef.current.audioMode || effect,
        initialLive.playbackRate
      ),
      audioMode: initialLive.audioMode || anchorRef.current.audioMode || effect,
    };
    let rafId = 0;
    const tick = () => {
      if (typeof document !== 'undefined' && document.hidden) {
        rafId = window.requestAnimationFrame(tick);
        return;
      }
      const nowPerf = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const liveClock = soundclubEngine.getLiveLyricsClock();
      let candidate: number;

      // Always drive word-by-word sync directly from the live speaker-compensated audio clock
      if (
        liveClock.isPlaying &&
        !liveClock.isBuffering &&
        Number.isFinite(liveClock.time) &&
        liveClock.time >= 0
      ) {
        candidate = liveClock.time;
        anchorRef.current = {
          posSec: candidate,
          clientMs: nowPerf,
          playbackRate: resolveModePlaybackRate(liveClock.audioMode || effect, liveClock.playbackRate),
          audioMode: liveClock.audioMode || effect,
        };
      } else if (liveClock.isBuffering) {
        candidate = monotonicSecRef.current;
      } else {
        const anchor = anchorRef.current;
        const liveMs = computeFreshExtrapolatedPositionMs({
          anchorPosMs: Math.round(anchor.posSec * 1000),
          anchorPerfMs: anchor.clientMs,
          lastAdvancePerfMs: getLastAdvancePerfMs(),
          nowPerfMs: nowPerf,
          playing: true,
          buffering: false,
          rate: anchor.playbackRate,
          durationMs: safeDuration > 0 ? Math.round(safeDuration * 1000) : undefined,
        });
        candidate = liveMs / 1000;
      }

      if (!snapNextFrameRef.current && candidate < monotonicSecRef.current) {
        const backwardDelta = monotonicSecRef.current - candidate;
        // Suppress only sub-25ms micro-jitter so real audio corrections snap back cleanly
        if (backwardDelta < 0.025) {
          candidate = monotonicSecRef.current;
        }
      } else if (snapNextFrameRef.current) {
        snapNextFrameRef.current = false;
      }

      const bounded = safeDuration > 0 ? Math.min(candidate, safeDuration) : candidate;
      monotonicSecRef.current = bounded;
      paintLyricsAtTime(bounded, false);
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isClockActive, effect, track.id, safeDuration, resolveModePlaybackRate, paintLyricsAtTime]);

  useEffect(() => {
    if (!lyricsOpen) return;
    userScrollingUntilRef.current = 0;
    needsInstantJumpRef.current = true;

    const audioEl = soundclubEngine.getActiveAudioElement();
    const audioDur =
      audioEl && Number.isFinite(audioEl.duration) && audioEl.duration > 20 ? audioEl.duration : 0;
    const refTrackDur =
      normalizeFullPlayerDurationSec(track.officialDuration) ||
      normalizeFullPlayerDurationSec(track.duration) ||
      0;
    const expectedDur = audioDur || expectedDurationRef.current || refTrackDur || 0;
    const cached = getCachedLyrics(
      track.title,
      track.artist,
      track.id,
      refTrackDur || (expectedDur > 20 ? expectedDur : undefined)
    );
    if (
      cached &&
      cached.status !== 'none' &&
      (!expectedDur ||
        expectedDur <= 20 ||
        !cached.matchedDuration ||
        Math.abs(cached.matchedDuration - expectedDur) <= 6)
    ) {
      setLyricsData(cached);
      setLyricsLoading(false);
      setLyricsFetchedOnce(true);
      return;
    }
    if (isAppIdlePaused()) {
      setLyricsLoading(false);
      return;
    }
    if (isLoading && isPrepared === false) {
      setLyricsLoading(true);
      return;
    }

    const controller = new AbortController();
    setLyricsLoading(true);

    fetchTrackLyrics(track.title, track.artist, controller.signal, expectedDur, 0, {
      trackId: track.id,
    })
      .then((res) => {
        if (!controller.signal.aborted) {
          setLyricsData(res);
          setLyricsFetchedOnce(true);
          needsInstantJumpRef.current = true;
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setLyricsData({ status: 'none', syncedLines: [], plainLyrics: '' });
          setLyricsFetchedOnce(true);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLyricsLoading(false);
        }
      });

    return () => controller.abort();
  }, [
    lyricsOpen,
    isLoading,
    isPrepared,
    track.id,
    track.title,
    track.artist,
    track.officialDuration,
    track.duration,
    track.skipSegments,
  ]);

  const lyricSourceLines = useMemo(() => {
    if (activeSyncedLines.length > 0) {
      return activeSyncedLines.map((l) => l.text);
    }
    return [];
  }, [activeSyncedLines]);

  useEffect(() => {
    if (!lyricsOpen || !translateIdEnabled || lyricSourceLines.length === 0 || isAppIdlePaused()) {
      setTranslationLoading(false);
      return;
    }
    const cachedTr = getCachedTranslation(track.title, track.artist);
    if (cachedTr && cachedTr.lines.length === lyricSourceLines.length) {
      setTranslationData(cachedTr);
      setTranslationLoading(false);
      return;
    }

    const controller = new AbortController();
    setTranslationLoading(true);
    translateLyricsToIndonesian(track.title, track.artist, lyricSourceLines, controller.signal)
      .then((tr) => {
        if (!controller.signal.aborted) {
          setTranslationData(tr);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!controller.signal.aborted) {
          setTranslationLoading(false);
        }
      });

    return () => controller.abort();
  }, [lyricsOpen, translateIdEnabled, lyricSourceLines, track.id, track.title, track.artist]);

  const activeLineIndex = isTrackTransitionFrame ? -1 : activeLineIndexState;

  const scrollToActiveLyric = useCallback(
    (behavior: 'auto' | 'smooth') => {
      if (!lyricsOpen) return;
      const container = lyricsScrollRef.current;
      const targetEl = activeLineIndex >= 0 ? lyricLineRefs.current[activeLineIndex] : null;
      if (!container || !targetEl) return;
      if (behavior === 'smooth' && Date.now() < userScrollingUntilRef.current) return;

      const cRect = container.getBoundingClientRect();
      const eRect = targetEl.getBoundingClientRect();
      if (cRect.height === 0) return;
      const targetTop = Math.max(
        0,
        container.scrollTop + (eRect.top - cRect.top) - container.clientHeight * 0.38 + eRect.height / 2
      );
      container.scrollTo({ top: targetTop, behavior });
    },
    [activeLineIndex, lyricsOpen]
  );

  const registerUserLyricScroll = useCallback(() => {
    userScrollingUntilRef.current = Date.now() + 3000;
    if (relockTimerRef.current !== null) {
      window.clearTimeout(relockTimerRef.current);
    }
    relockTimerRef.current = window.setTimeout(() => {
      relockTimerRef.current = null;
      userScrollingUntilRef.current = 0;
      scrollToActiveLyric('smooth');
    }, 3000);
  }, [scrollToActiveLyric]);

  useEffect(() => {
    return () => {
      if (relockTimerRef.current !== null) {
        window.clearTimeout(relockTimerRef.current);
      }
    };
  }, []);

  useLayoutEffect(() => {
    if (!lyricsOpen || lyricsLoading) return;
    if (activeSyncedLines.length === 0) return;
    if (!needsInstantJumpRef.current) return;
    if (activeLineIndex < 0) {
      needsInstantJumpRef.current = false;
      return;
    }
    const raf1 = requestAnimationFrame(() => {
      scrollToActiveLyric('auto');
      needsInstantJumpRef.current = false;
    });
    return () => cancelAnimationFrame(raf1);
  }, [lyricsOpen, lyricsLoading, activeSyncedLines.length, activeLineIndex, scrollToActiveLyric]);

  useEffect(() => {
    if (!lyricsOpen || lyricsLoading) return;
    if (activeLineIndex < 0) return;
    if (needsInstantJumpRef.current) return;
    if (Date.now() < userScrollingUntilRef.current) return;
    scrollToActiveLyric('smooth');
  }, [activeLineIndex, lyricsOpen, lyricsLoading, translationData, scrollToActiveLyric]);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left - rect.width / 2;
    const y = e.clientY - rect.top - rect.height / 2;
    setTiltStyle({
      rotateX: (-y / (rect.height / 2)) * 6,
      rotateY: (x / (rect.width / 2)) * 6,
    });
  };

  const handleMouseLeave = () => {
    setTiltStyle({ rotateX: 0, rotateY: 0 });
  };

  const primaryPillIndex =
    effect === 'original' ? 0 : effect === 'sped_up' ? 1 : effect === 'slowed_reverb' ? 2 : -1;

  return (
    <motion.div
      initial={{ transform: 'translate3d(0, 100%, 0)' }}
      animate={{ transform: 'translate3d(0, 0, 0)' }}
      exit={{ transform: 'translate3d(0, 100%, 0)' }}
      transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
      style={{
        willChange: 'transform',
        backfaceVisibility: 'hidden',
        WebkitBackfaceVisibility: 'hidden',
        backgroundColor: '#000000',
      }}
      className="fixed inset-0 z-50 h-[100dvh] flex flex-col overflow-hidden select-none"
      role="dialog"
      aria-label="Pemutar Lagu Penuh"
    >
      <div className="relative z-10 w-full max-w-lg mx-auto h-full flex flex-col justify-between px-5 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] gap-2 sm:gap-2.5 overflow-hidden">
        <div className="relative z-20 flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pemutar penuh"
            className="w-[38px] h-[38px] rounded-full bg-[#15151C] flex items-center justify-center text-[#F5F5F7] hover:bg-[#1D1D26] active:scale-[0.92] transition-[transform,background-color] duration-150 ease-[cubic-bezier(0.34,1.56,0.64,1)] shrink-0"
          >
            <ChevronDown size={20} />
          </button>

          <div className="text-center min-w-0 px-1 flex-1 flex flex-col items-center justify-center">
            <div className="inline-flex items-center justify-center gap-1.5 max-w-full px-2.5 py-1 rounded-full bg-[#15151C]/90">
              {statusPill.tone === 'playing' && deviceStatus.twsConnected ? (
                <Headphones size={11} className="text-[#F5F5F7] shrink-0" aria-hidden="true" />
              ) : (
                <span
                  aria-hidden="true"
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    statusPill.tone === 'error'
                      ? 'bg-[#EF4444]'
                      : statusPill.tone === 'loading'
                      ? 'bg-[#A1A1AA]'
                      : statusPill.tone === 'paused'
                      ? 'bg-[#71717A]'
                      : ''
                  }`}
                  style={statusPill.isActiveDot ? { backgroundColor: 'var(--accent)' } : undefined}
                />
              )}
              <p className="text-[11px] font-semibold tracking-tight text-white/85 whitespace-nowrap truncate max-w-[120px]">
                {statusPill.label}
              </p>
            </div>
            {sleepTimerLabel && (
              <button
                type="button"
                onClick={() => onOpenSettings('sleep')}
                aria-label="Sleep Timer aktif, ketuk untuk mengatur"
                className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#15151C] text-[10px] font-mono tabular-nums text-[#F5F5F7]"
              >
                <Moon size={10} aria-hidden="true" />
                <span>{sleepTimerLabel}</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setLyricsOpen((prev) => !prev)}
              aria-label={lyricsOpen ? 'Tutup lirik lagu' : 'Tampilkan lirik lagu'}
              aria-pressed={lyricsOpen}
              className={`w-[38px] h-[38px] rounded-full flex items-center justify-center transition-[transform,background-color,color] duration-150 ease-[cubic-bezier(0.34,1.56,0.64,1)] active:scale-[0.92] ${
                lyricsOpen
                  ? 'bg-[#F5F5F7] text-[#09090B]'
                  : 'bg-[#15151C] text-[#F5F5F7] hover:bg-[#1D1D26]'
              }`}
            >
              <Mic2 size={15} />
            </button>
            <button
              type="button"
              onClick={() => setQueueOpen(true)}
              aria-label="Buka antrean lagu"
              className="w-[38px] h-[38px] rounded-full bg-[#15151C] flex items-center justify-center text-[#F5F5F7] hover:bg-[#1D1D26] active:scale-[0.92] transition-[transform,background-color] duration-150 ease-[cubic-bezier(0.34,1.56,0.64,1)]"
            >
              <ListMusic size={15} />
            </button>
            <button
              type="button"
              onClick={() => onSaveToPlaylist(track)}
              aria-label="Simpan lagu ke playlist"
              className="w-[38px] h-[38px] rounded-full bg-[#15151C] flex items-center justify-center text-[#F5F5F7] hover:bg-[#1D1D26] active:scale-[0.92] transition-[transform,background-color] duration-150 ease-[cubic-bezier(0.34,1.56,0.64,1)]"
            >
              <Plus size={16} />
            </button>
            <button
              type="button"
              onClick={() => onOpenSettings('settings')}
              aria-label="Pengaturan pemutar dan timer tidur"
              className="w-[38px] h-[38px] rounded-full bg-[#15151C] flex items-center justify-center text-[#F5F5F7] hover:bg-[#1D1D26] active:scale-[0.92] transition-[transform,background-color] duration-150 ease-[cubic-bezier(0.34,1.56,0.64,1)]"
            >
              <Settings size={15} />
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 relative z-10 w-full flex items-center justify-center overflow-hidden">
          <div
            data-lyrics-panel={lyricsOpen ? 'open' : 'closed'}
            aria-hidden={!lyricsOpen}
            style={{
              opacity: lyricsOpen ? 1 : 0,
              pointerEvents: lyricsOpen ? 'auto' : 'none',
            }}
            className="absolute inset-0 w-full h-full bg-[#000000] flex flex-col overflow-hidden transition-opacity duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
          >
            <div className="flex items-center justify-between gap-2 px-1 py-2 border-b border-white/[0.06] shrink-0">
              <span className="text-xs font-semibold tracking-wide text-[#A1A1AA] truncate">
                Lirik Lagu
              </span>

              {!lyricsLoading &&
                lyricSourceLines.length > 0 &&
                !isIndonesianLyricsOrTrack(
                  lyricSourceLines,
                  track.title,
                  track.artist,
                  translationData?.sourceLang
                ) && (
                  <button
                    type="button"
                    onClick={() => setTranslateIdEnabled((prev) => !prev)}
                    aria-pressed={translateIdEnabled}
                    aria-label="Aktifkan atau matikan terjemahan lirik Bahasa Indonesia"
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors shrink-0 active:scale-[0.96] h-7 ${
                      translateIdEnabled
                        ? 'bg-[#FFFFFF] text-[#000000]'
                        : 'bg-[#141418] text-[#E4E4E7]'
                    }`}
                  >
                    {translationLoading ? (
                      <Loader2 size={12} className="animate-spin" />
                    ) : (
                      <Languages size={12} />
                    )}
                    <span className="whitespace-nowrap">Terjemahan ID</span>
                  </button>
                )}
            </div>

            <div
              ref={lyricsScrollRef}
              onWheel={registerUserLyricScroll}
              onTouchStart={registerUserLyricScroll}
              onTouchMove={registerUserLyricScroll}
              style={{
                maskImage:
                  'linear-gradient(to bottom, transparent 0%, black 12%, black 88%, transparent 100%)',
                WebkitMaskImage:
                  'linear-gradient(to bottom, transparent 0%, black 12%, black 88%, transparent 100%)',
              }}
              className="relative flex-1 overflow-y-auto px-5 py-4 no-scrollbar"
            >
              {lyricsLoading || (!lyricsFetchedOnce && activeSyncedLines.length === 0 && !lyricsData?.instrumental) ? (
                <div className="h-full flex flex-col items-center justify-center gap-2.5 text-[#A1A1AA]">
                  <Loader2 size={24} className="animate-spin text-[#F4F4F5]" />
                  <p className="text-xs font-medium">Mencari lirik sinkron...</p>
                </div>
              ) : (
                <AnimatePresence mode="wait" initial={false}>
                  {activeSyncedLines.length > 0 ? (
                    <motion.div
                      key={track.id}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6 }}
                      transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                      className="space-y-3.5 py-12"
                    >
                      {activeSyncedLines.map((line, idx) => {
                        const isLineActive = idx === activeLineIndex;
                        const trText =
                          translateIdEnabled &&
                          translationData?.sourceLang !== 'id' &&
                          translationData?.lines[idx]
                            ? translationData.lines[idx]
                            : '';
                        const meta = wordMetaPerLine[idx];
                        let wordSlotCounter = 0;

                        const activeSizeCls =
                          lyricsTextSize === 'small'
                            ? 'text-[19px] sm:text-[21px]'
                            : lyricsTextSize === 'large'
                            ? 'text-[24px] sm:text-[27px]'
                            : 'text-[22px] sm:text-[25px]';
                        const inactiveSizeCls =
                          lyricsTextSize === 'small'
                            ? 'text-[15px] sm:text-[17px]'
                            : lyricsTextSize === 'large'
                            ? 'text-[19px] sm:text-[21px]'
                            : 'text-[17px] sm:text-[19px]';
                        const trSizeCls =
                          lyricsTextSize === 'small'
                            ? 'text-xs'
                            : lyricsTextSize === 'large'
                            ? 'text-[15px]'
                            : 'text-sm';

                        const targetScale = isLineActive ? 1.02 : 1;
                        const lineBaseColor = isLineActive
                          ? '#FFFFFF'
                          : 'rgba(255,255,255,0.34)';

                        const showSilentGapDots = Boolean(isLineActive && inInstrumentalGap);

                        return (
                          <div key={`${line.time}_${idx}`} className="space-y-3">
                            <button
                              ref={(el) => {
                                lyricLineRefs.current[idx] = el;
                                if (el && isLineActive && needsInstantJumpRef.current) {
                                  requestAnimationFrame(() => {
                                    if (needsInstantJumpRef.current) {
                                      scrollToActiveLyric('auto');
                                      needsInstantJumpRef.current = false;
                                    }
                                  });
                                }
                              }}
                              type="button"
                              data-lyric-index={idx}
                              data-lyric-active={isLineActive ? 'true' : 'false'}
                              onClick={() => {
                                const maxSeek =
                                  safeDuration > 1 ? safeDuration - 0.5 : safeDuration || 10000;
                                const rawAudioTarget =
                                  autoTimelineScale > 0 && autoTimelineScale !== 1
                                    ? line.time / autoTimelineScale
                                    : line.time;
                                const targetSec = Math.max(0, Math.min(maxSeek, rawAudioTarget));
                                lyricSeekGuardRef.current = {
                                  targetSec,
                                  expiresAt: Date.now() + 950,
                                };
                                monotonicSecRef.current = targetSec;
                                snapNextFrameRef.current = true;
                                anchorRef.current = {
                                  posSec: targetSec,
                                  clientMs: performance.now(),
                                  playbackRate: resolveModePlaybackRate(
                                    anchorRef.current.audioMode || effect
                                  ),
                                  audioMode: anchorRef.current.audioMode || effect,
                                };
                                userScrollingUntilRef.current = 0;
                                paintLyricsAtTime(targetSec, false);
                                onSeek(targetSec);
                              }}
                              style={{
                                opacity: 1,
                                color: lineBaseColor,
                                transform: `translate3d(0, 0, 0) scale(${targetScale})`,
                                transitionProperty: 'transform, color',
                                transitionDuration: '200ms',
                                transitionTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)',
                                willChange: 'transform',
                                backfaceVisibility: 'hidden',
                                WebkitBackfaceVisibility: 'hidden',
                              }}
                              className={`block w-full text-left origin-left cursor-pointer tracking-[-0.02em] leading-snug ${
                                isLineActive
                                  ? `${activeSizeCls} font-bold`
                                  : `${inactiveSizeCls} font-medium`
                              }`}
                            >
                              {meta && Array.isArray(meta.words) && meta.words.length > 0 ? (
                                <span className="block leading-snug">
                                  {meta.tokens.map((tok, tIdx) => {
                                    if (tok.trim().length === 0) {
                                      return <span key={tIdx}>{tok}</span>;
                                    }
                                    const wIdx = wordSlotCounter++;
                                    const isWordActive = isLineActive && wIdx === activeWordIndexState;
                                    const isWordSung =
                                      isLineActive &&
                                      activeWordIndexState >= 0 &&
                                      wIdx < activeWordIndexState;
                                    const wordColor = !isLineActive
                                      ? 'rgba(255,255,255,0.34)'
                                      : isWordActive || isWordSung
                                      ? '#FFFFFF'
                                      : 'rgba(255,255,255,0.52)';
                                    return (
                                      <span
                                        key={tIdx}
                                        data-karaoke-word={wIdx}
                                        className="inline-block will-change-transform"
                                        style={{
                                          color: wordColor,
                                          fontWeight: isWordActive ? 700 : isLineActive ? 600 : 500,
                                          opacity: 1,
                                        }}
                                      >
                                        {tok}
                                      </span>
                                    );
                                  })}
                                </span>
                              ) : (
                                <span className="block leading-snug" style={{ color: lineBaseColor }}>
                                  {line.text}
                                </span>
                              )}
                              {trText && (
                                <span
                                  className={`block ${trSizeCls} text-white/60 italic mt-0.5 leading-snug font-normal`}
                                >
                                  {trText}
                                </span>
                              )}
                            </button>

                            {showSilentGapDots && (
                              <div
                                aria-hidden="true"
                                className="flex items-center justify-center py-1 text-white/55 tracking-[0.35em] text-sm font-semibold animate-pulse select-none"
                              >
                                •••
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </motion.div>
                  ) : (
                    <motion.div
                      key={`${track.id}_empty`}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                      className="h-full flex flex-col items-center justify-center text-center px-4 gap-2.5 text-[#A1A1AA]"
                    >
                      <Mic2 size={24} className="opacity-50" />
                      <p className="text-sm font-medium text-[#E4E4E7]">
                        {lyricsData?.instrumental
                          ? 'Track instrumental tanpa lirik'
                          : 'Lirik belum tersedia untuk lagu ini'}
                      </p>
                      <p className="text-xs text-[#71717A]">
                        Ketuk ikon mikrofon di atas untuk kembali ke sampul album
                      </p>
                    </motion.div>
                  )}
                </AnimatePresence>
              )}
            </div>
          </div>

          <div
            aria-hidden={lyricsOpen}
            style={{
              opacity: lyricsOpen ? 0 : 1,
              pointerEvents: lyricsOpen ? 'none' : 'auto',
              backgroundImage:
                'radial-gradient(64% 64% at 50% 45%, var(--accent-soft) 0%, transparent 72%)',
            }}
            className="w-full h-full flex flex-col items-center justify-center gap-2 overflow-hidden transition-opacity duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
          >
            <div className="flex-1 min-h-0 w-full flex items-center justify-center overflow-hidden py-1">
              <div
                onMouseMove={handleMouseMove}
                onMouseLeave={handleMouseLeave}
                className="relative h-full max-h-[268px] max-w-full aspect-square mx-auto rounded-[28px] overflow-hidden transition-transform duration-200 ease-[cubic-bezier(0.34,1.56,0.64,1)] cursor-pointer ring-1 ring-white/[0.06]"
                style={{
                  transform: `perspective(800px) rotateX(${tiltStyle.rotateX}deg) rotateY(${tiltStyle.rotateY}deg) scale(${coverPlayingScale})`,
                }}
              >
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={track.id}
                    variants={COVER_TRANSITION_VARIANTS}
                    initial="enter"
                    animate={{
                      opacity: 1,
                      scale: 1,
                      transition: { duration: 0.14, ease: [0.22, 1, 0.36, 1] },
                    }}
                    exit={{
                      opacity: 0,
                      scale: 0.98,
                      transition: { duration: 0.06, ease: [0.22, 1, 0.36, 1] },
                    }}
                    style={{ willChange: 'transform, opacity' }}
                    className="w-full h-full"
                  >
                    <InstantCoverImage
                      src={track.artworkUrl}
                      alt={track.title}
                      className="w-full h-full object-cover"
                      iconSize={48}
                    />
                  </motion.div>
                </AnimatePresence>
              </div>
            </div>

            <div className="shrink-0 w-full flex justify-center">
              <OledEqualizerBars
                isPlaying={Boolean(isPlaying && isPrepared && !isBuffering)}
                isLoading={Boolean(showLoadingSpinner)}
                paused={lyricsOpen || !isPlaying || showLoadingSpinner || isBuffering}
                hasError={Boolean(hasPlaybackError)}
                effect={effect}
              />
            </div>
          </div>
        </div>

        <div className="space-y-2 pt-1 shrink-0">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1 overflow-hidden">
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.div
                  key={track.id}
                  variants={METADATA_TRANSITION_VARIANTS}
                  initial="enter"
                  animate="center"
                  exit="exit"
                  transition={{
                    duration: 0.14,
                    ease: [0.22, 1, 0.36, 1],
                  }}
                  style={{ transformOrigin: 'left center', willChange: 'transform, opacity' }}
                >
                  <h2 className="text-[20px] sm:text-2xl font-bold tracking-[-0.025em] text-[#F4F4F5] truncate leading-tight">
                    {track.title}
                  </h2>
                  <p className="text-sm text-[#A1A1AA] truncate mt-0.5">{track.artist}</p>
                </motion.div>
              </AnimatePresence>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {deviceStatus.twsConnected && (
                <button
                  type="button"
                  onClick={onToggleEightD}
                  aria-pressed={deviceStatus.eightDActive}
                  aria-label={deviceStatus.eightDActive ? 'Matikan 8D Audio' : 'Nyalakan 8D Audio'}
                  className={`min-h-[38px] px-3 rounded-full inline-flex items-center gap-1.5 text-xs font-semibold transition-colors active:scale-[0.96] ${
                    deviceStatus.eightDActive
                      ? 'bg-[#FFFFFF] text-[#000000]'
                      : 'bg-[#141418] text-[#F4F4F5] hover:bg-[#1C1C22]'
                  }`}
                >
                  <Headphones size={13} aria-hidden="true" />
                  <span className="whitespace-nowrap">8D Audio</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onToggleLike(track)}
                aria-label={isLiked ? 'Hapus dari Lagu Disukai' : 'Sukai lagu ini'}
                className={`min-w-[42px] min-h-[42px] rounded-full flex items-center justify-center transition-[transform,color,background-color] duration-150 ease-[cubic-bezier(0.34,1.56,0.64,1)] active:scale-[1.2] ${
                  isLiked
                    ? 'text-rose-400 bg-[#1B1318]'
                    : 'text-[#A1A1AA] bg-[#15151C] hover:text-[#F5F5F7]'
                }`}
              >
                <Heart size={19} fill={isLiked ? 'currentColor' : 'none'} />
              </button>
            </div>
          </div>

          <FullPlayerScrubber
            trackId={track.id}
            fallbackDuration={safeDuration}
            initialCurrentTime={displayCurrentTime}
            isLoading={!hasPlaybackError && (isLoading || isPrepared === false)}
            onScrubbingChange={setIsScrubbingClock}
            onSeek={onSeek}
          />
          {hasPlaybackError && playbackError && (
            <div className="mt-1.5 flex items-center justify-between gap-2 rounded-xl bg-[#15151C] px-3 py-2 border border-white/[0.08]">
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-semibold text-[#F5F5F7] truncate">
                  Gagal memutar ({playbackError.code})
                </p>
              </div>
              {onRetry && (
                <button
                  type="button"
                  onClick={onRetry}
                  className="shrink-0 px-3 py-1 rounded-full bg-[#F5F5F7] text-[#09090B] text-[11px] font-semibold active:scale-[0.94] transition-transform"
                >
                  Coba Lagi
                </button>
              )}
            </div>
          )}
        </div>

        <div className="grid grid-cols-5 items-center justify-items-center max-w-[320px] w-full mx-auto shrink-0">
          <button
            type="button"
            onClick={onCycleRepeat}
            aria-label={
              repeatMode === 'one'
                ? 'Mode Repeat One aktif, ketuk untuk matikan'
                : repeatMode === 'all'
                ? 'Mode Repeat All aktif, ketuk untuk Repeat One'
                : 'Mode Repeat mati, ketuk untuk Repeat All'
            }
            className={`relative min-w-[42px] min-h-[42px] rounded-full flex items-center justify-center transition-colors active:scale-[0.96] ${
              repeatMode === 'off'
                ? 'text-[#71717A] hover:text-[#F4F4F5] hover:bg-[#141418]'
                : 'text-[#FFFFFF] bg-[#18181F]'
            }`}
          >
            {repeatMode === 'one' ? <Repeat1 size={19} /> : <Repeat size={19} />}
          </button>

          <button
            type="button"
            onClick={onPrev}
            aria-label="Lagu sebelumnya"
            className="min-w-[46px] min-h-[46px] rounded-full flex items-center justify-center text-[#F4F4F5] hover:bg-[#141418] active:scale-[0.96] transition-transform"
          >
            <SkipBack size={25} />
          </button>

          <button
            type="button"
            onClick={hasPlaybackError && onRetry ? onRetry : onTogglePlay}
            aria-label={
              hasPlaybackError
                ? 'Coba putar lagi'
                : showLoadingSpinner
                ? 'Batalkan memuat dan jeda'
                : isPlaying
                ? 'Jeda lagu'
                : 'Putar lagu'
            }
            className="w-[66px] h-[66px] rounded-full bg-[#F5F5F7] text-[#09090B] flex items-center justify-center hover:bg-white active:scale-[0.92] transition-transform duration-150 ease-[cubic-bezier(0.34,1.56,0.64,1)]"
          >
            {hasPlaybackError ? (
              <RotateCw size={24} strokeWidth={2.2} />
            ) : showLoadingSpinner ? (
              <span className="flex items-center justify-center gap-1.5" aria-hidden="true">
                <span
                  className="w-1.5 h-1.5 rounded-full bg-[#000000] micro-wave-dot"
                  style={{ animationDelay: '0ms' }}
                />
                <span
                  className="w-1.5 h-1.5 rounded-full bg-[#000000] micro-wave-dot"
                  style={{ animationDelay: '150ms' }}
                />
                <span
                  className="w-1.5 h-1.5 rounded-full bg-[#000000] micro-wave-dot"
                  style={{ animationDelay: '300ms' }}
                />
              </span>
            ) : isPlaying ? (
              <Pause size={26} fill="currentColor" />
            ) : (
              <Play size={26} fill="currentColor" className="ml-0.5" />
            )}
          </button>

          <button
            type="button"
            onClick={onNext}
            aria-label="Lagu berikutnya"
            className="min-w-[46px] min-h-[46px] rounded-full flex items-center justify-center text-[#F4F4F5] hover:bg-[#141418] active:scale-[0.96] transition-transform"
          >
            <SkipForward size={25} />
          </button>

          <button
            type="button"
            onClick={() => onOpenSettings('sleep')}
            aria-label={sleepTimerLabel ? `Timer tidur aktif (${sleepTimerLabel})` : 'Buka timer tidur'}
            className={`min-w-[42px] min-h-[42px] rounded-full flex items-center justify-center transition-colors active:scale-[0.96] ${
              sleepTimerLabel
                ? 'text-[#FFFFFF] bg-[#18181F]'
                : 'text-[#71717A] hover:text-[#F4F4F5] hover:bg-[#141418]'
            }`}
          >
            <Moon size={18} />
          </button>
        </div>

        <div className="space-y-2 shrink-0" role="group" aria-label="Kontrol dan pilihan efek suara">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onToggleAutoDjMix}
              aria-pressed={autoDjMixActive}
              className={`h-[38px] px-3 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 transition-[transform,background-color,color] duration-150 ease-[cubic-bezier(0.34,1.56,0.64,1)] active:scale-[0.94] ${
                autoDjMixActive
                  ? 'bg-[#F5F5F7] text-[#09090B]'
                  : 'bg-[#15151C] text-[#E4E4E7] hover:bg-[#1D1D26]'
              }`}
            >
              <Disc3
                size={13}
                className={autoDjMixActive && isPlaying ? 'animate-spin' : ''}
                style={autoDjMixActive && isPlaying ? { animationDuration: '4s' } : undefined}
                aria-hidden="true"
              />
              <span className="whitespace-nowrap">
                {autoDjMixActive ? 'Mix Lagu · Aktif' : 'Mix Lagu'}
              </span>
            </button>

            <SmartHookButton
              smartHookActive={smartHookActive}
              initialRemainingSec={smartHookRemainingSec}
              onToggleSmartHook={onToggleSmartHook}
            />
          </div>

          <div className="relative grid grid-cols-3 bg-[#15151C] rounded-full p-1 h-[40px]">
            <span
              aria-hidden="true"
              style={{
                transform: `translate3d(${Math.max(0, primaryPillIndex) * 100}%, 0, 0)`,
                opacity: primaryPillIndex >= 0 ? 1 : 0,
                willChange: 'transform',
              }}
              className="pointer-events-none absolute top-1 bottom-1 left-1 w-[calc(33.3333%-2.67px)] rounded-full bg-[#F5F5F7] transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
            />
            {(['original', 'sped_up', 'slowed_reverb'] as const).map((modeId) => {
              const card = EFFECT_CARDS.find((c) => c.id === modeId)!;
              const active = effect === modeId;
              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => onSelectEffect(card.id)}
                  className={`relative z-10 h-full rounded-full px-2 flex items-center justify-center text-xs tracking-tight transition-colors duration-200 ${
                    active
                      ? 'text-[#09090B] font-semibold'
                      : 'text-white/65 hover:text-white font-medium'
                  }`}
                >
                  <span className="whitespace-nowrap">{card.label}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => onSelectEffect(effect === 'bass_boost' ? 'original' : 'bass_boost')}
            aria-pressed={effect === 'bass_boost'}
            className={`w-full h-[34px] rounded-full px-3 flex items-center justify-center text-xs tracking-tight transition-[transform,background-color,color] duration-150 ease-[cubic-bezier(0.34,1.56,0.64,1)] active:scale-[0.95] ${
              effect === 'bass_boost'
                ? 'bg-[#F5F5F7] text-[#09090B] font-semibold'
                : 'bg-[#15151C] text-white/70 hover:text-white hover:bg-[#1D1D26] font-medium'
            }`}
          >
            <span className="whitespace-nowrap">
              {effect === 'bass_boost' ? 'Bass Boost · Aktif' : 'Bass Boost'}
            </span>
          </button>

          <p className="text-center text-[11px] text-[#71717A] tracking-tight truncate">
            {EFFECT_CARDS.find((p) => p.id === effect)?.caption}
          </p>
        </div>
      </div>

      <QueueSheet
        open={queueOpen}
        onClose={() => setQueueOpen(false)}
        currentTrack={track}
        queue={queue}
        onPlayTrack={(t) => {
          onPlayQueueTrack?.(t);
        }}
        onRemoveTrack={onRemoveQueueTrack}
        onMoveTrack={onMoveQueueTrack}
      />
    </motion.div>
  );
});
