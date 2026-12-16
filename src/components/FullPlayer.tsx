import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ChevronDown,
  Disc3,
  Headphones,
  Heart,
  Languages,
  Loader2,
  Mic2,
  Moon,
  Pause,
  Play,
  Plus,
  Repeat,
  Repeat1,
  Settings,
  SkipBack,
  SkipForward,
  Zap,
} from 'lucide-react';
import { soundclubEngine } from '../audio/soundclubEngine';
import { extractIntroSkipSec } from '../services/audioResolver';
import {
  LYRIC_SYNC_OFFSET_EVENT,
  alignLyricsToAudioDuration,
  buildLineWordTimings,
  computeExactEnhancedWordProgress,
  distributePlainLyricsAcrossDuration,
  evaluateLyricsTimeline,
  fetchTrackLyrics,
  getCachedLyrics,
  getCachedTranslation,
  isIndonesianLyricsOrTrack,
  readLyricSyncOffsetSec,
  shiftLyricsByIntroSkip,
  translateLyricsToIndonesian,
  type LyricsResult,
  type LyricsTranslationResult,
} from '../services/lyricsService';
import {
  getAuthoritativePositionMs,
  getLocalMonotonicClockState,
  isNativeAndroidPlatform,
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
import { AmbientMeshGlow } from './AmbientMeshGlow';
import { useAdaptiveGlowColor } from './TrackArtwork';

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
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  useEffect(() => subscribeCoverBlobReady(() => setBlobTick((n) => n + 1)), []);

  const resolvedSrc = resolveCoverDisplayUrl(src);
  if (failed) {
    return (
      <div
        className={`flex items-center justify-center bg-gradient-to-br from-[#232329] to-[#121216] text-zinc-400 select-none ${className}`}
      >
        <Disc3 size={iconSize} />
      </div>
    );
  }

  return (
    <img
      src={resolvedSrc}
      alt={alt}
      loading="eager"
      decoding="async"
      fetchPriority="high"
      onError={() => setFailed(true)}
      className={`object-cover bg-[#141418] ${className}`}
    />
  );
}

interface FullPlayerProps {
  track: Track;
  transitionDirection?: 1 | -1;
  isPlaying: boolean;
  isLoading: boolean;
  currentTime?: number;
  duration: number;
  effect: SoundEffectMode;
  deviceStatus: AudioDeviceStatus;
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
}

const COVER_TRANSITION_VARIANTS = {
  enter: {
    opacity: 1,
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

const EFFECT_CARDS: Array<{
  id: SoundEffectMode;
  label: string;
  caption: string;
}> = [
  { id: 'original', label: 'Original', caption: 'Studio Master • Multi-band Clarity EQ & Limiter' },
  { id: 'sped_up', label: 'Sped Up', caption: '1.22x Viral Pitch • Punchy Drum Boost' },
  { id: 'slowed_reverb', label: 'Slowed + Reverb', caption: '0.85x Slowed • Cathedral Reverb 2.2s' },
  { id: 'bass_boost', label: 'Bass Boost', caption: 'Sub-Bass 65Hz +7dB • Mode Jedag-Jedug' },
];

function SmoothLiquidAuroraWave({
  trackId,
  isPlaying,
  isLoading,
  paused = false,
  effect,
  glowColor,
}: {
  trackId: string;
  isPlaying: boolean;
  isLoading: boolean;
  paused?: boolean;
  effect: SoundEffectMode;
  glowColor: string;
}) {
  const [isDocHidden, setIsDocHidden] = useState(
    () => typeof document !== 'undefined' && document.hidden
  );

  useEffect(() => {
    const onVis = () => setIsDocHidden(document.hidden);
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  const activeAnimating = isPlaying && !isLoading && !paused && !isDocHidden;
  const speedMultiplier =
    effect === 'sped_up'
      ? 0.72
      : effect === 'slowed_reverb'
      ? 1.35
      : effect === 'bass_boost'
      ? 0.82
      : 1;
  const playState = activeAnimating ? 'running' : 'paused';

  const triggerHapticTap = () => {
    if (typeof window !== 'undefined' && navigator.vibrate) {
      try {
        navigator.vibrate(12);
      } catch {
        // ignore unsupported vibrate environments
      }
    }
  };

  return (
    <div className="w-full flex flex-col items-center justify-center py-0.5 select-none">
      <div
        key={trackId}
        role="button"
        tabIndex={0}
        aria-label="Smooth Liquid Aurora Character"
        onClick={triggerHapticTap}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            triggerHapticTap();
          }
        }}
        className="relative w-full max-w-[340px] h-[74px] mx-auto px-4 flex items-center justify-center overflow-hidden cursor-pointer active:scale-[0.98] transition-transform duration-150"
      >
        {/* 3 Layered Translucent Aurora Wave Ribbons (pure GPU transform animations) */}
        <svg
          aria-hidden="true"
          viewBox="0 0 360 72"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-0 w-full h-full overflow-visible"
        >
          <path
            d="M-24 44 C 46 20, 124 62, 180 38 C 238 14, 314 58, 384 36 L 384 74 L -24 74 Z"
            fill={glowColor}
            fillOpacity={activeAnimating ? 0.18 : 0.08}
            className="aurora-wave-1"
            style={{
              animationDuration: `${(3.4 * speedMultiplier).toFixed(2)}s`,
              animationPlayState: playState,
            }}
          />
          <path
            d="M-24 48 C 58 64, 118 22, 182 42 C 250 62, 310 24, 384 44 L 384 74 L -24 74 Z"
            fill="#FFFFFF"
            fillOpacity={activeAnimating ? 0.14 : 0.06}
            className="aurora-wave-2"
            style={{
              animationDuration: `${(4.1 * speedMultiplier).toFixed(2)}s`,
              animationPlayState: playState,
            }}
          />
          <path
            d="M-24 52 C 62 32, 128 56, 180 45 C 234 34, 304 54, 384 46 L 384 74 L -24 74 Z"
            fill={glowColor}
            fillOpacity={activeAnimating ? 0.24 : 0.1}
            className="aurora-wave-3"
            style={{
              animationDuration: `${(4.8 * speedMultiplier).toFixed(2)}s`,
              animationPlayState: playState,
            }}
          />
        </svg>

        {/* Centered 54px Translucent Glowing Orb Character with Blinking Eyes */}
        <div
          className="relative z-10 w-[54px] h-[54px] rounded-full flex items-center justify-center orb-bob"
          style={{
            background: `radial-gradient(circle at 32% 28%, rgba(255,255,255,0.46), ${glowColor}88 58%, rgba(18,18,22,0.72) 100%)`,
            border: '1px solid rgba(255, 255, 255, 0.34)',
            boxShadow: activeAnimating
              ? `0 0 22px ${glowColor}80, inset 0 2px 6px rgba(255,255,255,0.42)`
              : `0 0 10px ${glowColor}35, inset 0 1px 4px rgba(255,255,255,0.22)`,
            animationDuration: `${(2.1 * speedMultiplier).toFixed(2)}s`,
            animationPlayState: playState,
          }}
        >
          <div
            className="orb-blink flex items-center justify-center gap-[9px]"
            style={{ animationPlayState: activeAnimating ? 'running' : 'paused' }}
          >
            {activeAnimating ? (
              <>
                <svg width="11" height="8" viewBox="0 0 11 8" fill="none" aria-hidden="true">
                  <path
                    d="M1.5 6.2C3 2.2 8 2.2 9.5 6.2"
                    stroke="#FFFFFF"
                    strokeWidth="2.1"
                    strokeLinecap="round"
                  />
                </svg>
                <svg width="11" height="8" viewBox="0 0 11 8" fill="none" aria-hidden="true">
                  <path
                    d="M1.5 6.2C3 2.2 8 2.2 9.5 6.2"
                    stroke="#FFFFFF"
                    strokeWidth="2.1"
                    strokeLinecap="round"
                  />
                </svg>
              </>
            ) : (
              <>
                <span className="w-[5.5px] h-[5.5px] rounded-full bg-white/90 shadow-[0_0_6px_rgba(255,255,255,0.65)]" />
                <span className="w-[5.5px] h-[5.5px] rounded-full bg-white/90 shadow-[0_0_6px_rgba(255,255,255,0.65)]" />
              </>
            )}
          </div>
        </div>
      </div>
      <div className="h-4 flex items-center justify-center">
        <AnimatePresence>
          {isLoading && (
            <motion.p
              key="audio-prep-status"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
              className="text-[11px] font-medium tracking-wide text-white/65"
            >
              Menyiapkan audio...
            </motion.p>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

function FullPlayerScrubber({
  trackId,
  fallbackDuration,
  initialCurrentTime = 0,
  onSeek,
}: {
  trackId: string;
  fallbackDuration: number;
  initialCurrentTime?: number;
  onSeek: (seconds: number) => void;
}) {
  const scrubberTrackRef = useRef<HTMLDivElement | null>(null);
  const fillBarRef = useRef<HTMLDivElement | null>(null);
  const thumbRef = useRef<HTMLSpanElement | null>(null);
  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const elapsedTextRef = useRef<HTMLSpanElement | null>(null);
  const durationTextRef = useRef<HTMLSpanElement | null>(null);

  const liveTimeRef = useRef(initialCurrentTime);
  const liveDurationRef = useRef(fallbackDuration > 0 ? fallbackDuration : 210);
  const isScrubbingRef = useRef(false);
  const scrubPreviewRef = useRef<number | null>(null);
  const lastPaintAtRef = useRef(0);
  const postSeekTargetRef = useRef<number | null>(null);
  const postSeekHoldUntilRef = useRef(0);

  const [isScrubbing, setIsScrubbing] = useState(false);
  const [isScrubHover, setIsScrubHover] = useState(false);

  const paintScrubberDom = useCallback((timeSec: number, durSec: number) => {
    const safeDur = durSec > 0 ? durSec : 210;
    const clampedTime = Math.max(0, Math.min(safeDur, timeSec));
    const ratio = Math.max(0, Math.min(1, clampedTime / safeDur));
    const pct = `${(ratio * 100).toFixed(3)}%`;
    const formattedTime = formatDuration(clampedTime);

    if (fillBarRef.current) {
      fillBarRef.current.style.transform = `scaleX(${ratio.toFixed(5)})`;
    }
    if (thumbRef.current) {
      thumbRef.current.style.left = pct;
    }
    if (tooltipRef.current) {
      tooltipRef.current.style.left = pct;
      tooltipRef.current.textContent = formattedTime;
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

  useEffect(() => {
    postSeekTargetRef.current = null;
    postSeekHoldUntilRef.current = 0;
  }, [trackId]);

  useEffect(() => {
    const nextDur = fallbackDuration > 0 ? fallbackDuration : 210;
    liveDurationRef.current = nextDur;
    paintScrubberDom(
      scrubPreviewRef.current !== null ? scrubPreviewRef.current : liveTimeRef.current,
      nextDur
    );
  }, [fallbackDuration, trackId, paintScrubberDom]);

  useEffect(() => {
    if (isScrubbingRef.current) return;
    const heldTarget = postSeekTargetRef.current;
    if (heldTarget !== null) {
      if (Date.now() < postSeekHoldUntilRef.current) {
        if (Math.abs(initialCurrentTime - heldTarget) > 2.5) {
          return;
        }
        postSeekTargetRef.current = null;
      } else {
        postSeekTargetRef.current = null;
      }
    }
    lastPaintAtRef.current = 0;
    liveTimeRef.current = initialCurrentTime;
    paintScrubberDom(initialCurrentTime, liveDurationRef.current);
  }, [trackId, initialCurrentTime, paintScrubberDom]);

  useEffect(() => {
    return soundclubEngine.subscribeProgress(({ currentTime, duration }) => {
      if (duration > 0) liveDurationRef.current = duration;
      if (isScrubbingRef.current) return;
      const heldTarget = postSeekTargetRef.current;
      if (heldTarget !== null) {
        if (Date.now() < postSeekHoldUntilRef.current) {
          if (Math.abs(currentTime - heldTarget) > 2.5) {
            return;
          }
          postSeekTargetRef.current = null;
        } else {
          postSeekTargetRef.current = null;
        }
      }
      const prevTime = liveTimeRef.current;
      liveTimeRef.current = currentTime;
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (
        now - lastPaintAtRef.current >= 240 ||
        currentTime <= 0.15 ||
        Math.abs(currentTime - prevTime) > 1.0
      ) {
        lastPaintAtRef.current = now;
        paintScrubberDom(currentTime, liveDurationRef.current);
      }
    });
  }, [trackId, paintScrubberDom]);

  const safeDuration =
    liveDurationRef.current > 0
      ? liveDurationRef.current
      : fallbackDuration > 0
      ? fallbackDuration
      : 210;
  const initialClamped = Math.max(0, Math.min(safeDuration, initialCurrentTime));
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
          postSeekHoldUntilRef.current = Date.now() + 950;
          isScrubbingRef.current = false;
          scrubPreviewRef.current = null;
          setIsScrubbing(false);
          liveTimeRef.current = targetSec;
          paintScrubberDom(targetSec, dur);
          onSeek(targetSec);
        }}
        onPointerCancel={() => {
          isScrubbingRef.current = false;
          scrubPreviewRef.current = null;
          setIsScrubbing(false);
          paintScrubberDom(liveTimeRef.current, liveDurationRef.current);
        }}
        onKeyDown={(e) => {
          const dur = liveDurationRef.current > 0 ? liveDurationRef.current : safeDuration;
          const maxSeek = dur > 1 ? dur - 0.5 : dur;
          if (e.key === 'ArrowRight') {
            e.preventDefault();
            const nextSec = Math.max(0, Math.min(maxSeek, liveTimeRef.current + 5));
            postSeekTargetRef.current = nextSec;
            postSeekHoldUntilRef.current = Date.now() + 950;
            liveTimeRef.current = nextSec;
            paintScrubberDom(nextSec, dur);
            onSeek(nextSec);
          } else if (e.key === 'ArrowLeft') {
            e.preventDefault();
            const nextSec = Math.max(0, liveTimeRef.current - 5);
            postSeekTargetRef.current = nextSec;
            postSeekHoldUntilRef.current = Date.now() + 950;
            liveTimeRef.current = nextSec;
            paintScrubberDom(nextSec, dur);
            onSeek(nextSec);
          }
        }}
        className="relative py-3 cursor-pointer touch-none select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 rounded-lg"
      >
        <div
          ref={tooltipRef}
          aria-hidden="true"
          style={{ left: initialPct }}
          className={`pointer-events-none absolute -top-4 -translate-x-1/2 px-2 py-0.5 rounded-md bg-[#18181E]/95 ring-1 ring-white/15 text-[11px] font-mono tabular-nums text-[#F4F4F5] shadow-md transition-opacity duration-150 ${
            isScrubbing || isScrubHover
              ? 'opacity-100 translate-y-0 scale-100'
              : 'opacity-0 translate-y-1 scale-95'
          }`}
        >
          {formatDuration(initialClamped)}
        </div>

        <div
          className={`relative w-full rounded-full bg-white/[0.14] overflow-visible transition-[height] duration-150 ${
            isScrubbing || isScrubHover ? 'h-2' : 'h-1'
          }`}
        >
          <div
            ref={fillBarRef}
            style={{
              transform: `scaleX(${initialRatio.toFixed(5)})`,
              transformOrigin: 'left center',
              willChange: 'transform',
              transition: isScrubbing ? 'none' : 'transform 240ms linear',
            }}
            className="w-full h-full rounded-full bg-[#F4F4F5]"
          />
          <span
            ref={thumbRef}
            aria-hidden="true"
            style={{
              left: initialPct,
              transition: isScrubbing
                ? 'width 150ms, height 150ms, opacity 150ms'
                : 'left 240ms linear, width 150ms, height 150ms, opacity 150ms',
            }}
            className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#F4F4F5] shadow-sm ${
              isScrubbing
                ? 'w-4 h-4 ring-4 ring-white/25'
                : isScrubHover
                ? 'w-3.5 h-3.5 ring-2 ring-white/20'
                : 'w-2.5 h-2.5 opacity-90'
            }`}
          />
        </div>
      </div>
      <div className="flex items-center justify-between text-xs text-[#A1A1AA] font-mono tabular-nums">
        <span ref={elapsedTextRef}>{formatDuration(initialClamped)}</span>
        <span ref={durationTextRef}>{formatDuration(safeDuration)}</span>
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
      className={`min-h-[42px] px-3 rounded-2xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-all active:scale-[0.98] ${
        smartHookActive
          ? 'bg-[#F4F4F5] text-[#0A0A0C] border-white shadow-[0_0_20px_rgba(255,255,255,0.22)]'
          : 'bg-white/[0.04] text-[#E4E4E7] border-white/10 hover:bg-white/[0.09]'
      }`}
    >
      <Zap size={14} aria-hidden="true" />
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

export function FullPlayer({
  track,
  transitionDirection = 1,
  isPlaying,
  isLoading,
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
}: FullPlayerProps) {
  const showLoadingSpinner = isLoading && !isPlaying && currentTime < 0.05;
  const glowColor = useAdaptiveGlowColor(track.artworkUrl, track.fallbackColor || '#71717A');
  const safeDuration = duration > 0 ? duration : track.duration > 0 ? track.duration : 210;
  const [coverScale] = useState(1);
  const [tiltStyle, setTiltStyle] = useState({ rotateX: 0, rotateY: 0 });

  // Interactive Lyrics + Bilingual ID state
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
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const [lyricsData, setLyricsData] = useState<LyricsResult | null>(() =>
    getCachedLyrics(track.title, track.artist)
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
  const lineWordSpanRefs = useRef<Array<Array<HTMLSpanElement | null>>>([]);
  const lineWholeSpanRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const userScrollingUntilRef = useRef(0);
  const relockTimerRef = useRef<number | null>(null);
  const needsInstantJumpRef = useRef(true);
  const prevPaintedLineRef = useRef<number>(-1);

  const [activeLyricIndex, setActiveLyricIndex] = useState<number>(-1);
  const activeLyricIndexRef = useRef<number>(-1);
  const [isLyricGap, setIsLyricGap] = useState<boolean>(false);
  const isLyricGapRef = useRef<boolean>(false);

  useEffect(() => {
    try {
      localStorage.setItem('soundway_lyrics_tr_enabled', String(translateIdEnabled));
    } catch {
      // ignore
    }
  }, [translateIdEnabled]);

  const expectedDurationRef = useRef<number>(duration > 20 ? duration : track.duration);
  const latestCurrentTimeRef = useRef(currentTime);
  const lastTimeSyncAtRef = useRef<number>(Date.now());
  const lyricSeekGuardRef = useRef<{ targetSec: number; expiresAt: number } | null>(null);
  const [liveTimeSec, setLiveTimeSec] = useState<number>(() => Math.max(0, currentTime || 0));
  const [lyricOffsetSec, setLyricOffsetSec] = useState<number>(() =>
    readLyricSyncOffsetSec(track)
  );

  {
    const guard = lyricSeekGuardRef.current;
    if (guard && Date.now() < guard.expiresAt) {
      if (Math.abs(currentTime - guard.targetSec) <= 2.5) {
        lyricSeekGuardRef.current = null;
        if (Math.abs(currentTime - latestCurrentTimeRef.current) > 0.001) {
          latestCurrentTimeRef.current = currentTime;
          lastTimeSyncAtRef.current = Date.now();
        }
      }
    } else {
      lyricSeekGuardRef.current = null;
      if (Math.abs(currentTime - latestCurrentTimeRef.current) > 0.001) {
        latestCurrentTimeRef.current = currentTime;
        lastTimeSyncAtRef.current = Date.now();
      }
    }
  }

  useEffect(() => {
    setLyricOffsetSec(readLyricSyncOffsetSec(track));
    const onOffsetChange = () => {
      setLyricOffsetSec(readLyricSyncOffsetSec(track));
    };
    window.addEventListener(LYRIC_SYNC_OFFSET_EVENT, onOffsetChange);
    return () => window.removeEventListener(LYRIC_SYNC_OFFSET_EVENT, onOffsetChange);
  }, [track.title, track.artist]);

  useEffect(() => {
    expectedDurationRef.current = duration > 20 ? duration : track.duration;
  }, [duration, track.duration]);

  useEffect(() => {
    lyricLineRefs.current = [];
    lineWordSpanRefs.current = [];
    lineWholeSpanRefs.current = [];
    userScrollingUntilRef.current = 0;
    needsInstantJumpRef.current = true;
    prevPaintedLineRef.current = -1;
    activeLyricIndexRef.current = -1;
    isLyricGapRef.current = false;
    lyricSeekGuardRef.current = null;
    latestCurrentTimeRef.current = Math.max(0, currentTime || 0);
    lastTimeSyncAtRef.current = Date.now();
    setLiveTimeSec(Math.max(0, currentTime || 0));
    setActiveLyricIndex(-1);
    setIsLyricGap(false);
    setLyricsLoading(false);
    setTranslationLoading(false);
    setLyricsData(getCachedLyrics(track.title, track.artist));
    setTranslationData(getCachedTranslation(track.title, track.artist));
    if (lyricsScrollRef.current) {
      lyricsScrollRef.current.scrollTop = 0;
    }
  }, [track.id, track.title, track.artist]);

  useEffect(() => {
    const guard = lyricSeekGuardRef.current;
    if (guard && Date.now() < guard.expiresAt) {
      if (Math.abs(currentTime - guard.targetSec) > 2.5) {
        return;
      }
      lyricSeekGuardRef.current = null;
    } else {
      lyricSeekGuardRef.current = null;
    }
    setLiveTimeSec(Math.max(0, currentTime || 0));
  }, [currentTime]);

  const syncWordSweepRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!lyricsOpen) return;
    userScrollingUntilRef.current = 0;
    needsInstantJumpRef.current = true;

    const audioEl = soundclubEngine.getActiveAudioElement();
    const audioDur =
      audioEl && Number.isFinite(audioEl.duration) && audioEl.duration > 20 ? audioEl.duration : 0;
    const expectedDur = audioDur || expectedDurationRef.current || 0;
    const skipIntroSec = extractIntroSkipSec(track.skipSegments);
    const cached = getCachedLyrics(track.title, track.artist);
    if (
      cached &&
      (!expectedDur ||
        expectedDur <= 20 ||
        !cached.matchedDuration ||
        Math.abs(cached.matchedDuration - expectedDur) <= 3)
    ) {
      const aligned =
        expectedDur > 20 ? alignLyricsToAudioDuration(cached, expectedDur) : cached;
      setLyricsData(skipIntroSec > 0.25 ? shiftLyricsByIntroSkip(aligned, skipIntroSec) : aligned);
      setLyricsLoading(false);
      return;
    }

    const controller = new AbortController();
    setLyricsLoading(true);

    fetchTrackLyrics(track.title, track.artist, controller.signal, expectedDur, skipIntroSec)
      .then((res) => {
        if (!controller.signal.aborted) {
          setLyricsData(res);
          needsInstantJumpRef.current = true;
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setLyricsData({ syncedLines: [], plainLyrics: '' });
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLyricsLoading(false);
        }
      });

    return () => controller.abort();
  }, [lyricsOpen, track.id, track.title, track.artist, track.skipSegments]);

  const activeSyncedLines = useMemo(() => {
    if (lyricsData?.syncedLines && lyricsData.syncedLines.length > 0) {
      return lyricsData.syncedLines;
    }
    if (lyricsData?.plainLyrics) {
      return distributePlainLyricsAcrossDuration(lyricsData.plainLyrics, safeDuration);
    }
    return [];
  }, [lyricsData?.syncedLines, lyricsData?.plainLyrics, safeDuration]);

  const lyricSourceLines = useMemo(() => {
    if (activeSyncedLines.length > 0) {
      return activeSyncedLines.map((l) => l.text);
    }
    return [];
  }, [activeSyncedLines]);

  useEffect(() => {
    if (!lyricsOpen || !translateIdEnabled || lyricSourceLines.length === 0) {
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

  const effectiveTimeSec = Math.max(0, liveTimeSec + lyricOffsetSec);
  const liveTimeline = useMemo(
    () =>
      activeSyncedLines.length > 0
        ? evaluateLyricsTimeline(activeSyncedLines, effectiveTimeSec, safeDuration)
        : { mode: 'line' as const, activeIndex: -1 },
    [activeSyncedLines, effectiveTimeSec, safeDuration]
  );
  const currentActiveLineIndex = liveTimeline.activeIndex;
  const currentIsLyricGap = liveTimeline.mode !== 'line';

  // 60fps Hardware Clock Sync & Direct DOM --p Sweep
  useEffect(() => {
    const lines = activeSyncedLines;
    if (!lyricsOpen || lines.length === 0) {
      syncWordSweepRef.current = null;
      return;
    }

    let rafId = 0;
    let anchorRawTime = -1;
    let anchorPerfAt = performance.now();
    let lastDirectRawTime = -1;
    let lastLiveTime = 0;
    let lastReactTimePushAt = 0;

    const clearLineSpans = (lineIdx: number) => {
      if (lineIdx < 0) return;
      const spans = lineWordSpanRefs.current[lineIdx];
      if (spans) {
        for (let i = 0; i < spans.length; i++) {
          const s = spans[i];
          if (!s) continue;
          if (s.dataset.p !== '0%') {
            s.style.setProperty('--p', '0%');
            s.dataset.p = '0%';
          }
        }
      }
      const wholeEl = lineWholeSpanRefs.current[lineIdx];
      if (wholeEl && wholeEl.style.textShadow) {
        wholeEl.style.textShadow = '';
      }
    };

    const isNativeAndroid = isNativeAndroidPlatform();

    const runFrame = () => {
      if (document.visibilityState === 'hidden') return;
      const audioEl = soundclubEngine.getActiveAudioElement();
      const clock = soundclubEngine.getLiveLyricsClock();
      const nativeClock = getLocalMonotonicClockState();
      const hardwareLatency = isNativeAndroid ? 0 : soundclubEngine.getHardwareOutputLatency();
      const now = performance.now();

      const htmlPausedOrBuffering = Boolean(audioEl && (audioEl.paused || audioEl.readyState < 3));
      const frozen =
        !isPlaying ||
        (!isNativeAndroid && (!clock.isPlaying || clock.isBuffering || htmlPausedOrBuffering));

      const authMs = isNativeAndroid ? nativeClock.positionMs : getAuthoritativePositionMs();
      const propTime = Number.isFinite(latestCurrentTimeRef.current)
        ? Math.max(0, latestCurrentTimeRef.current)
        : 0;
      const elapsedSincePropSync = isPlaying
        ? Math.min(0.30, Math.max(0, (Date.now() - lastTimeSyncAtRef.current) / 1000))
        : 0;
      const propInterpolated = propTime + elapsedSincePropSync;

      let directRawTime: number;
      if (isNativeAndroid) {
        const nativeSec = authMs > 0 ? Math.max(0, authMs / 1000) : 0;
        const clockSec = clock.time > 0 ? Math.max(0, clock.time) : 0;
        if (nativeSec > 0) {
          directRawTime =
            Math.abs(propInterpolated - nativeSec) <= 0.4
              ? Math.max(nativeSec, propInterpolated)
              : nativeSec;
        } else if (clockSec > 0) {
          directRawTime = clockSec;
        } else {
          directRawTime = propInterpolated;
        }
      } else {
        const elTime =
          audioEl && Number.isFinite(audioEl.currentTime)
            ? Math.max(0, audioEl.currentTime - hardwareLatency)
            : 0;
        directRawTime =
          elTime > 0
            ? elTime
            : Math.max(0, authMs > 0 ? authMs / 1000 : clock.time || propInterpolated);
      }

      const jumpDelta =
        lastDirectRawTime >= 0 ? Math.abs(directRawTime - lastDirectRawTime) : 1;

      if (frozen || anchorRawTime < 0 || jumpDelta > 0.25) {
        anchorRawTime = directRawTime;
        anchorPerfAt = now;
        lastLiveTime = directRawTime;
      } else if (Math.abs(directRawTime - anchorRawTime) > 0.002) {
        anchorRawTime = directRawTime;
        anchorPerfAt = now;
      }
      lastDirectRawTime = directRawTime;

      const rate = isNativeAndroid
        ? nativeClock.speed || clock.playbackRate || 1
        : clock.playbackRate || 1;
      const deltaSec = !frozen
        ? Math.min(0.15, Math.max(0, (now - anchorPerfAt) / 1000)) * rate
        : 0;
      const rawInterpolated = Math.max(0, anchorRawTime + deltaSec);
      const liveTime =
        frozen || jumpDelta > 0.25
          ? rawInterpolated
          : rawInterpolated < lastLiveTime && lastLiveTime - rawInterpolated < 0.045
          ? lastLiveTime
          : rawInterpolated;
      lastLiveTime = liveTime;

      if (now - lastReactTimePushAt >= 48) {
        lastReactTimePushAt = now;
        setLiveTimeSec(liveTime);
      }

      const audioDur =
        audioEl && Number.isFinite(audioEl.duration) && audioEl.duration > 20 ? audioEl.duration : 0;
      const measuredEngineDur = audioDur || (duration > 20 ? duration : 0);
      const totalDur = measuredEngineDur || track.duration;
      const calibratedTime = Math.max(0, liveTime + lyricOffsetSec);

      const timeline = evaluateLyricsTimeline(lines, calibratedTime, totalDur);

      if (timeline.activeIndex !== activeLyricIndexRef.current) {
        activeLyricIndexRef.current = timeline.activeIndex;
        setActiveLyricIndex(timeline.activeIndex);
      }

      const nextIsGap = timeline.mode !== 'line';
      if (nextIsGap !== isLyricGapRef.current) {
        isLyricGapRef.current = nextIsGap;
        setIsLyricGap(nextIsGap);
      }

      if (
        prevPaintedLineRef.current >= 0 &&
        prevPaintedLineRef.current !== timeline.activeIndex
      ) {
        clearLineSpans(prevPaintedLineRef.current);
      }

      const meta = timeline.activeIndex >= 0 ? wordMetaPerLine[timeline.activeIndex] : undefined;
      if (meta && meta.words.length > 0 && timeline.mode === 'line') {
        prevPaintedLineRef.current = timeline.activeIndex;
        const activeSpans = lineWordSpanRefs.current[timeline.activeIndex];
        if (activeSpans) {
          const wordCount = meta.words.length;
          const activeLineObj = lines[timeline.activeIndex];
          const nextLineObj = lines[timeline.activeIndex + 1];
          const lineStartSec = activeLineObj ? activeLineObj.time : 0;
          const lineEndSec = nextLineObj
            ? Math.max(lineStartSec + 0.35, nextLineObj.time)
            : Math.max(lineStartSec + 0.35, totalDur > lineStartSec ? totalDur : lineStartSec + 4);
          const fallbackLineProg = Math.max(
            0,
            Math.min(1, (calibratedTime - lineStartSec) / Math.max(0.35, lineEndSec - lineStartSec))
          );

          for (let wPos = 0; wPos < wordCount; wPos++) {
            const span = activeSpans[wPos];
            if (!span) continue;
            const wSlot = meta.words[wPos];
            let wordProg =
              typeof wSlot.exactStartTime === 'number' && typeof wSlot.exactEndTime === 'number'
                ? computeExactEnhancedWordProgress(wSlot, calibratedTime)
                : Math.max(0, Math.min(1, fallbackLineProg * wordCount - wPos));
            if (!Number.isFinite(wordProg)) wordProg = 0;
            const pctStr = `${(Math.max(0, Math.min(1, wordProg)) * 100).toFixed(1)}%`;
            if (span.dataset.p !== pctStr) {
              span.style.setProperty('--p', pctStr);
              span.dataset.p = pctStr;
            }
          }
        }
      } else if (timeline.activeIndex >= 0 && timeline.mode === 'line') {
        prevPaintedLineRef.current = timeline.activeIndex;
        const wholeEl = lineWholeSpanRefs.current[timeline.activeIndex];
        if (wholeEl && !wholeEl.style.textShadow) {
          wholeEl.style.textShadow = '0 0 10px rgba(255,255,255,0.22)';
        }
      } else if (timeline.mode !== 'line' && timeline.activeIndex >= 0) {
        const wholeEl = lineWholeSpanRefs.current[timeline.activeIndex];
        if (wholeEl && wholeEl.style.textShadow) {
          wholeEl.style.textShadow = '';
        }
      } else if (timeline.mode !== 'line') {
        prevPaintedLineRef.current = -1;
      }
    };

    syncWordSweepRef.current = runFrame;

    const tick = () => {
      try {
        runFrame();
      } catch {
        // keep loop alive across transient DOM errors
      }
      if (document.visibilityState !== 'hidden' && isPlaying && lyricsOpen) {
        rafId = requestAnimationFrame(tick);
      } else {
        rafId = 0;
      }
    };

    const handleVis = () => {
      if (document.visibilityState !== 'hidden' && isPlaying && lyricsOpen && !rafId) {
        rafId = requestAnimationFrame(tick);
      } else if ((document.visibilityState === 'hidden' || !isPlaying || !lyricsOpen) && rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const unsubProgress = soundclubEngine.subscribeProgress(({ currentTime: nextTime }) => {
      if (Number.isFinite(nextTime) && nextTime >= 0) {
        latestCurrentTimeRef.current = nextTime;
        lastTimeSyncAtRef.current = Date.now();
        setLiveTimeSec(nextTime);
      }
      try {
        runFrame();
      } catch {
        // ignore transient errors
      }
    });

    const intervalId =
      isPlaying && lyricsOpen
        ? window.setInterval(() => {
            if (document.visibilityState === 'hidden') return;
            try {
              runFrame();
            } catch {
              // ignore transient errors
            }
          }, 50)
        : null;

    document.addEventListener('visibilitychange', handleVis);
    if (document.visibilityState !== 'hidden' && isPlaying && lyricsOpen) {
      rafId = requestAnimationFrame(tick);
    } else {
      runFrame();
    }
    return () => {
      syncWordSweepRef.current = null;
      document.removeEventListener('visibilitychange', handleVis);
      unsubProgress();
      if (intervalId !== null) window.clearInterval(intervalId);
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [
    lyricsOpen,
    isPlaying,
    activeSyncedLines,
    lyricsData?.matchedDuration,
    lyricsData?.wordTimeline,
    wordMetaPerLine,
    lyricOffsetSec,
    duration,
    track.id,
    track.duration,
  ]);

  useLayoutEffect(() => {
    if (!lyricsOpen) return;
    syncWordSweepRef.current?.();
  }, [currentActiveLineIndex, currentIsLyricGap, lyricsOpen, activeSyncedLines]);

  const scrollToActiveLyric = useCallback(
    (behavior: 'auto' | 'smooth') => {
      if (!lyricsOpen) return;
      const container = lyricsScrollRef.current;
      const targetIdx = currentActiveLineIndex >= 0 ? currentActiveLineIndex : activeLyricIndex;
      const targetEl = targetIdx >= 0 ? lyricLineRefs.current[targetIdx] : null;
      if (!container || !targetEl) return;
      if (behavior === 'smooth' && Date.now() < userScrollingUntilRef.current) return;

      const cRect = container.getBoundingClientRect();
      const eRect = targetEl.getBoundingClientRect();
      if (cRect.height === 0) return;
      const targetTop = Math.max(
        0,
        container.scrollTop + (eRect.top - cRect.top) - container.clientHeight / 2 + eRect.height / 2
      );
      container.scrollTo({ top: targetTop, behavior });
    },
    [currentActiveLineIndex, activeLyricIndex, lyricsOpen]
  );

  const registerUserLyricScroll = useCallback(() => {
    userScrollingUntilRef.current = Date.now() + 2000;
    if (relockTimerRef.current !== null) {
      window.clearTimeout(relockTimerRef.current);
    }
    relockTimerRef.current = window.setTimeout(() => {
      relockTimerRef.current = null;
      if (Date.now() >= userScrollingUntilRef.current) {
        scrollToActiveLyric('smooth');
      }
    }, 2050);
  }, [scrollToActiveLyric]);

  useEffect(() => {
    return () => {
      if (relockTimerRef.current !== null) {
        window.clearTimeout(relockTimerRef.current);
      }
    };
  }, []);

  // Instant jump right after mount / reopen / lyrics loaded
  useLayoutEffect(() => {
    if (!lyricsOpen || lyricsLoading) return;
    const effectiveIdx = currentActiveLineIndex >= 0 ? currentActiveLineIndex : activeLyricIndex;
    if (effectiveIdx < 0) return;
    if (!needsInstantJumpRef.current) return;
    const raf1 = requestAnimationFrame(() => {
      const raf2 = requestAnimationFrame(() => {
        scrollToActiveLyric('auto');
        needsInstantJumpRef.current = false;
      });
      return () => cancelAnimationFrame(raf2);
    });
    return () => cancelAnimationFrame(raf1);
  }, [lyricsOpen, lyricsLoading, activeSyncedLines, currentActiveLineIndex, activeLyricIndex, scrollToActiveLyric]);

  // Smooth native auto-scroll on lyric line progression
  useEffect(() => {
    if (!lyricsOpen || lyricsLoading) return;
    const effectiveIdx = currentActiveLineIndex >= 0 ? currentActiveLineIndex : activeLyricIndex;
    if (effectiveIdx < 0) return;
    if (needsInstantJumpRef.current) return;
    if (Date.now() < userScrollingUntilRef.current) return;
    scrollToActiveLyric('smooth');
  }, [currentActiveLineIndex, activeLyricIndex, lyricsOpen, lyricsLoading, translationData, scrollToActiveLyric]);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left - rect.width / 2;
    const y = e.clientY - rect.top - rect.height / 2;
    setTiltStyle({
      rotateX: (-y / (rect.height / 2)) * 8,
      rotateY: (x / (rect.width / 2)) * 8,
    });
  };

  const handleMouseLeave = () => {
    setTiltStyle({ rotateX: 0, rotateY: 0 });
  };

  return (
    <motion.div
      initial={{ transform: 'translate3d(0, 100%, 0)' }}
      animate={{ transform: 'translate3d(0, 0, 0)' }}
      exit={{ transform: 'translate3d(0, 100%, 0)' }}
      transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
      style={{
        willChange: 'transform',
        backfaceVisibility: 'hidden',
        WebkitBackfaceVisibility: 'hidden',
        backgroundColor: 'rgba(18, 18, 22, 0.94)',
      }}
      className="fixed inset-0 z-50 flex flex-col overflow-y-auto no-scrollbar touch-pan-y overscroll-y-contain"
      role="dialog"
      aria-label="Pemutar Lagu Penuh"
    >
      {/* Dynamic Album Mesh Gradient (blur 80px, opacity 0.22, 1.8s color shift + 40-140Hz bass breathing) */}
      <AmbientMeshGlow
        glowColor={glowColor}
        isPlaying={isPlaying}
        isLoading={isLoading}
        variant="fullscreen"
      />

      <div className="relative z-10 w-full max-w-lg mx-auto flex-1 flex flex-col justify-between px-6 pt-8 pb-7 gap-3 min-h-[680px]">
        {/* Top bar with Real-Time Audio Device Name, Sleep Timer indicator & Settings */}
        <div className="flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pemutar penuh"
            className="min-w-[44px] min-h-[44px] rounded-full bg-[#18181D]/95 border border-white/12 flex items-center justify-center text-[#F4F4F5] hover:bg-white/16 transition-colors shadow-sm shrink-0"
          >
            <ChevronDown size={22} />
          </button>

          <div className="text-center min-w-0 px-1.5 flex-1 flex flex-col items-center justify-center">
            <div className="flex items-center justify-center gap-1.5 max-w-full">
              {deviceStatus.twsConnected && (
                <Headphones size={13} className="text-[#F4F4F5] shrink-0" aria-hidden="true" />
              )}
              <p className="text-xs font-medium text-[#E4E4E7] truncate">
                {deviceStatus.twsConnected
                  ? `${deviceStatus.deviceLabel}${deviceStatus.eightDActive ? ' · 8D Audio' : ' · Siap 8D'}`
                  : 'Pemutar Soundway'}
              </p>
            </div>
            {sleepTimerLabel && (
              <button
                type="button"
                onClick={() => onOpenSettings('sleep')}
                aria-label="Sleep Timer aktif, ketuk untuk mengatur"
                className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/10 border border-white/15 text-[10px] font-mono tabular-nums text-[#F4F4F5] hover:bg-white/18 transition-colors"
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
              className={`min-w-[44px] min-h-[44px] rounded-full border flex items-center justify-center transition-all shadow-sm active:scale-95 ${
                lyricsOpen
                  ? 'bg-white text-black border-white shadow-[0_0_20px_rgba(255,255,255,0.3)]'
                  : 'bg-[#18181D]/95 border-white/12 text-[#F4F4F5] hover:bg-white/16'
              }`}
            >
              <Mic2 size={18} />
            </button>
            <button
              type="button"
              onClick={() => onSaveToPlaylist(track)}
              aria-label="Simpan lagu ke playlist"
              className="min-w-[44px] min-h-[44px] rounded-full bg-[#18181D]/95 border border-white/12 flex items-center justify-center text-[#F4F4F5] hover:bg-white/16 transition-colors shadow-sm"
            >
              <Plus size={19} />
            </button>
            <button
              type="button"
              onClick={() => onOpenSettings('settings')}
              aria-label="Pengaturan pemutar dan timer tidur"
              className="min-w-[44px] min-h-[44px] rounded-full bg-[#18181D]/95 border border-white/12 flex items-center justify-center text-[#F4F4F5] hover:bg-white/16 transition-colors shadow-sm"
            >
              <Settings size={18} />
            </button>
          </div>
        </div>

        {/* Cover Art + Aurora Wave & Lyrics Panel rendered simultaneously (opacity + visibility 200ms, zero black flash) */}
        <div className="shrink-0 relative w-full h-[356px] sm:h-[398px] flex items-center justify-center">
          <div
            data-lyrics-panel={lyricsOpen ? 'open' : 'closed'}
            aria-hidden={!lyricsOpen}
            style={{
              opacity: lyricsOpen ? 1 : 0,
              visibility: lyricsOpen ? 'visible' : 'hidden',
              pointerEvents: lyricsOpen ? 'auto' : 'none',
            }}
            className="absolute inset-0 w-full h-full rounded-3xl bg-[#121215]/95 ring-1 ring-white/[0.06] shadow-xl flex flex-col overflow-hidden transition-[opacity,visibility] duration-200 ease-out"
          >
                <div className="flex items-center justify-between gap-2 px-4 sm:px-5 py-2.5 border-b border-white/10 shrink-0">
                  <span className="text-xs font-semibold tracking-wide text-white/95 truncate">
                    Lirik Lagu
                  </span>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {(!lyricsLoading && lyricSourceLines.length > 0 && !isIndonesianLyricsOrTrack(lyricSourceLines, track.title, track.artist, translationData?.sourceLang)) && (
                      <button
                        type="button"
                        onClick={() => setTranslateIdEnabled((prev) => !prev)}
                        aria-pressed={translateIdEnabled}
                        aria-label="Aktifkan atau matikan terjemahan lirik Bahasa Indonesia"
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] sm:text-xs font-medium transition-all shrink-0 active:scale-95 h-7 ${
                          translateIdEnabled
                            ? 'bg-white text-black shadow-sm'
                            : 'bg-white/10 text-white/85 hover:bg-white/18 border border-white/12'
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
                  className="relative flex-1 overflow-y-auto px-5 py-5 no-scrollbar"
                >
                  {lyricsLoading ? (
                    <div className="h-full flex flex-col items-center justify-center gap-2.5 text-white/70">
                      <Loader2 size={24} className="animate-spin text-white" />
                      <p className="text-xs font-medium">Memuat lirik lagu...</p>
                    </div>
                  ) : (
                    <AnimatePresence mode="wait" initial={false}>
                      {activeSyncedLines.length > 0 ? (
                        <motion.div
                          key={track.id}
                          initial={{ opacity: 0, y: 8 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -8 }}
                          transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                          className="space-y-3.5 py-14"
                        >
                      {activeSyncedLines.map((line, idx) => {
                        const effectiveIdx = currentActiveLineIndex >= 0 ? currentActiveLineIndex : activeLyricIndex;
                        const effectiveGap = currentActiveLineIndex >= 0 ? currentIsLyricGap : isLyricGap;
                        const isLineActive = idx === effectiveIdx;
                        const isSingingLine = isLineActive && !effectiveGap;
                        if (!lineWordSpanRefs.current[idx]) {
                          lineWordSpanRefs.current[idx] = [];
                        }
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
                            ? 'text-base sm:text-lg'
                            : lyricsTextSize === 'large'
                            ? 'text-2xl sm:text-[26px]'
                            : 'text-xl sm:text-[22px]';
                        const inactiveSizeCls =
                          lyricsTextSize === 'small'
                            ? 'text-sm sm:text-base'
                            : lyricsTextSize === 'large'
                            ? 'text-lg sm:text-xl'
                            : 'text-base sm:text-lg';
                        const trSizeCls =
                          lyricsTextSize === 'small'
                            ? 'text-xs'
                            : lyricsTextSize === 'large'
                            ? 'text-[15px]'
                            : 'text-sm';

                        const distance =
                          effectiveIdx >= 0 ? Math.abs(idx - effectiveIdx) : 99;
                        const targetScale = isSingingLine
                          ? 1.03
                          : isLineActive && effectiveGap
                          ? 0.98
                          : distance === 1
                          ? 0.985
                          : distance === 2
                          ? 0.97
                          : 0.96;
                        const dofCls = isSingingLine
                          ? `${activeSizeCls} font-bold text-white opacity-100 leading-snug`
                          : isLineActive && effectiveGap
                          ? `${inactiveSizeCls} font-semibold text-white/45 leading-snug`
                          : distance === 1
                          ? `${inactiveSizeCls} font-medium text-white/42 hover:text-white/85`
                          : distance === 2
                          ? `${inactiveSizeCls} font-medium text-white/24 hover:text-white/85`
                          : `${inactiveSizeCls} font-medium text-white/14 hover:text-white/85`;

                        const nextLineObj = activeSyncedLines[idx + 1];
                        const lineEndSec = nextLineObj
                          ? Math.max(line.time + 0.35, nextLineObj.time)
                          : Math.max(line.time + 0.35, safeDuration > line.time ? safeDuration : line.time + 4);
                        const liveLineProg = Math.max(
                          0,
                          Math.min(1, (effectiveTimeSec - line.time) / Math.max(0.35, lineEndSec - line.time))
                        );

                        return (
                          <button
                            key={`${line.time}_${idx}`}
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
                            onClick={() => {
                              const maxSeek = safeDuration > 1 ? safeDuration - 0.5 : safeDuration || 10000;
                              const targetSec = Math.max(0, Math.min(maxSeek, line.time));
                              lyricSeekGuardRef.current = {
                                targetSec,
                                expiresAt: Date.now() + 950,
                              };
                              latestCurrentTimeRef.current = targetSec;
                              lastTimeSyncAtRef.current = Date.now();
                              userScrollingUntilRef.current = 0;
                              setLiveTimeSec(targetSec);
                              onSeek(targetSec);
                            }}
                            style={{
                              transform: `translate3d(0, 0, 0) scale(${targetScale})`,
                              transitionProperty: 'transform, opacity',
                              transitionDuration: '280ms',
                              transitionTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)',
                              willChange: 'transform, opacity',
                              backfaceVisibility: 'hidden',
                              WebkitBackfaceVisibility: 'hidden',
                            }}
                            className={`block w-full text-left origin-left cursor-pointer ${dofCls}`}
                          >
                            {meta && meta.words.length > 0 ? (
                              <span
                                style={{ transitionProperty: 'opacity', transitionDuration: '280ms' }}
                                className={`block leading-snug ${
                                  isLineActive && effectiveGap ? 'opacity-45' : 'opacity-100'
                                }`}
                              >
                                {meta.tokens.map((tok, tIdx) => {
                                  if (tok.trim().length === 0) {
                                    return <span key={tIdx}>{tok}</span>;
                                  }
                                  const wIdx = wordSlotCounter++;
                                  const wSlot = meta.words[wIdx];
                                  let initialWordProg = 0;
                                  if (isSingingLine && wSlot) {
                                    initialWordProg =
                                      typeof wSlot.exactStartTime === 'number' && typeof wSlot.exactEndTime === 'number'
                                        ? computeExactEnhancedWordProgress(wSlot, effectiveTimeSec)
                                        : Math.max(0, Math.min(1, liveLineProg * meta.words.length - wIdx));
                                  } else if (effectiveIdx > idx) {
                                    initialWordProg = 1;
                                  }
                                  const initialPct = `${(Math.max(0, Math.min(1, initialWordProg)) * 100).toFixed(1)}%`;
                                  return (
                                    <span
                                      key={tIdx}
                                      ref={(el) => {
                                        if (!lineWordSpanRefs.current[idx]) {
                                          lineWordSpanRefs.current[idx] = [];
                                        }
                                        lineWordSpanRefs.current[idx][wIdx] = el;
                                      }}
                                      className="inline-block"
                                      style={{
                                        ['--p' as string]: initialPct,
                                        backgroundImage:
                                          'linear-gradient(90deg, #FFFFFF var(--p, 0%), rgba(255,255,255,0.42) var(--p, 0%))',
                                        WebkitBackgroundClip: 'text',
                                        backgroundClip: 'text',
                                        color: 'transparent',
                                        WebkitTextFillColor: 'transparent',
                                      }}
                                    >
                                      {tok}
                                    </span>
                                  );
                                })}
                              </span>
                            ) : (
                              <span
                                ref={(el) => {
                                  lineWholeSpanRefs.current[idx] = el;
                                }}
                                className="block leading-snug"
                              >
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
                        );
                      })}
                        </motion.div>
                      ) : (
                        <motion.div
                          key={`${track.id}_empty`}
                          initial={{ opacity: 0 }}
                          animate={{ opacity: 1 }}
                          exit={{ opacity: 0 }}
                          transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                          className="h-full flex flex-col items-center justify-center text-center px-4 gap-2.5 text-white/55"
                        >
                          <Mic2 size={26} className="opacity-45" />
                          <p className="text-sm font-medium text-white/75">
                            {lyricsData?.instrumental
                              ? 'Track instrumental tanpa lirik'
                              : 'Lirik belum tersedia untuk lagu ini'}
                          </p>
                          <p className="text-xs text-white/45">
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
                  visibility: lyricsOpen ? 'hidden' : 'visible',
                  pointerEvents: lyricsOpen ? 'none' : 'auto',
                }}
                className="w-full h-full space-y-2 flex flex-col items-center justify-center transition-[opacity,visibility] duration-200 ease-out"
              >
                <div
                  onMouseMove={handleMouseMove}
                  onMouseLeave={handleMouseLeave}
                  className="relative w-full max-w-[244px] sm:max-w-[288px] aspect-square rounded-3xl overflow-hidden ring-1 ring-white/20 transition-transform duration-200 cursor-pointer perspective-1000"
                  style={{
                    transform: `perspective(800px) rotateX(${tiltStyle.rotateX}deg) rotateY(${tiltStyle.rotateY}deg) scale(${coverScale})`,
                    boxShadow: `0 18px 40px -12px ${glowColor}55`,
                  }}
                >
                  <AnimatePresence mode="popLayout" initial={false}>
                    <motion.div
                      key={track.id}
                      variants={COVER_TRANSITION_VARIANTS}
                      initial="enter"
                      animate="center"
                      exit="exit"
                      transition={{
                        duration: 0.26,
                        ease: [0.22, 1, 0.36, 1],
                      }}
                      style={{ willChange: 'transform, opacity' }}
                      className="w-full h-full"
                    >
                      <InstantCoverImage
                        src={track.artworkUrl}
                        alt={track.title}
                        className="w-full h-full object-cover"
                        iconSize={52}
                      />
                    </motion.div>
                  </AnimatePresence>
                </div>

                <SmoothLiquidAuroraWave
                  trackId={track.id}
                  isPlaying={isPlaying}
                  isLoading={showLoadingSpinner}
                  paused={lyricsOpen || (!isPlaying && !showLoadingSpinner)}
                  effect={effect}
                  glowColor={glowColor}
                />
              </div>
        </div>

        {/* Title, Artist, Active TWS 8D Toggle, Like & Progress Scrubber */}
        <div className="space-y-3 shrink-0">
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
                    duration: 0.26,
                    ease: [0.22, 1, 0.36, 1],
                  }}
                  style={{ transformOrigin: 'left center', willChange: 'transform, opacity' }}
                >
                  <h2 className="text-xl sm:text-2xl font-bold text-[#F4F4F5] truncate">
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
                  className={`min-h-[40px] px-3 rounded-full inline-flex items-center gap-1.5 text-xs font-semibold border transition-all active:scale-95 ${
                    deviceStatus.eightDActive
                      ? 'bg-white text-black border-white shadow-[0_0_18px_rgba(255,255,255,0.3)]'
                      : 'bg-white/10 text-[#F4F4F5] border-white/15 hover:bg-white/16'
                  }`}
                >
                  <Headphones size={14} aria-hidden="true" />
                  <span className="whitespace-nowrap">8D Audio</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onToggleLike(track)}
                aria-label={isLiked ? 'Hapus dari Lagu Disukai' : 'Sukai lagu ini'}
                className={`min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center transition-all active:scale-[0.96] shadow-sm ${
                  isLiked
                    ? 'text-rose-400 bg-rose-500/20 border border-rose-500/30'
                    : 'text-[#A1A1AA] bg-white/8 border border-white/10 hover:text-[#F4F4F5]'
                }`}
              >
                <Heart size={20} fill={isLiked ? 'currentColor' : 'none'} />
              </button>
            </div>
          </div>

          {/* Isolated Elastic Timeline Scrubber subscribed directly to progress ticks */}
          <FullPlayerScrubber
            trackId={track.id}
            fallbackDuration={safeDuration}
            initialCurrentTime={currentTime}
            onSeek={onSeek}
          />
        </div>

        {/* Playback Controls with Repeat (Off / All / One) & Sleep Timer Quick Access */}
        <div className="grid grid-cols-5 items-center justify-items-center max-w-[330px] w-full mx-auto shrink-0">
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
            className={`relative min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center transition-all active:scale-95 ${
              repeatMode === 'off'
                ? 'text-[#71717A] hover:text-[#F4F4F5] hover:bg-white/10'
                : 'text-[#F4F4F5] bg-white/12 border border-white/18 shadow-sm'
            }`}
          >
            {repeatMode === 'one' ? <Repeat1 size={20} /> : <Repeat size={20} />}
            {repeatMode === 'all' && (
              <span
                className="absolute -bottom-0.5 w-1.5 h-1.5 rounded-full bg-[#F4F4F5]"
                aria-hidden="true"
              />
            )}
          </button>

          <button
            type="button"
            onClick={onPrev}
            aria-label="Lagu sebelumnya"
            className="min-w-[48px] min-h-[48px] rounded-full flex items-center justify-center text-[#F4F4F5] hover:bg-white/10 active:scale-95 transition-all"
          >
            <SkipBack size={26} />
          </button>

          <div className="relative flex items-center justify-center">
            {showLoadingSpinner && (
              <>
                <span
                  aria-hidden="true"
                  className="sonar-ring-1 pointer-events-none absolute w-18 h-18 rounded-full border-2"
                  style={{
                    borderColor: glowColor,
                    boxShadow: `0 0 22px ${glowColor}88`,
                  }}
                />
                <span
                  aria-hidden="true"
                  className="sonar-ring-2 pointer-events-none absolute w-18 h-18 rounded-full border"
                  style={{
                    borderColor: 'rgba(255,255,255,0.65)',
                    boxShadow: `0 0 16px ${glowColor}66`,
                  }}
                />
              </>
            )}

            <button
              type="button"
              onClick={onTogglePlay}
              aria-label={showLoadingSpinner ? 'Menyiapkan audio' : isPlaying ? 'Jeda lagu' : 'Putar lagu'}
              className="relative z-10 w-18 h-18 rounded-full bg-[#F4F4F5] text-[#0A0A0C] flex items-center justify-center hover:bg-white active:scale-95 transition-all"
              style={{
                boxShadow: `0 0 38px ${glowColor}70, 0 10px 30px rgba(0, 0, 0, 0.55)`,
              }}
            >
              {showLoadingSpinner ? (
                <span className="flex items-center justify-center gap-1.5" aria-hidden="true">
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-[#0A0A0C] micro-wave-dot"
                    style={{ animationDelay: '0ms' }}
                  />
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-[#0A0A0C] micro-wave-dot"
                    style={{ animationDelay: '150ms' }}
                  />
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-[#0A0A0C] micro-wave-dot"
                    style={{ animationDelay: '300ms' }}
                  />
                </span>
              ) : isPlaying ? (
                <Pause size={28} />
              ) : (
                <Play size={28} className="ml-1" />
              )}
            </button>
          </div>

          <button
            type="button"
            onClick={onNext}
            aria-label="Lagu berikutnya"
            className="min-w-[48px] min-h-[48px] rounded-full flex items-center justify-center text-[#F4F4F5] hover:bg-white/10 active:scale-95 transition-all"
          >
            <SkipForward size={26} />
          </button>

          <button
            type="button"
            onClick={() => onOpenSettings('sleep')}
            aria-label={sleepTimerLabel ? `Timer tidur aktif (${sleepTimerLabel})` : 'Buka timer tidur'}
            className={`min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center transition-all active:scale-95 ${
              sleepTimerLabel
                ? 'text-[#F4F4F5] bg-white/12 border border-white/18 shadow-sm'
                : 'text-[#71717A] hover:text-[#F4F4F5] hover:bg-white/10'
            }`}
          >
            <Moon size={19} />
          </button>
        </div>

        {/* Auto-DJ Mix Lagu & Putar Reff Saja (Smart Hook) Obsidian Strip */}
        <div className="grid grid-cols-2 gap-2 shrink-0">
          <button
            type="button"
            onClick={onToggleAutoDjMix}
            aria-pressed={autoDjMixActive}
            className={`min-h-[42px] px-3 rounded-2xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-all active:scale-[0.98] ${
              autoDjMixActive
                ? 'bg-[#F4F4F5] text-[#0A0A0C] border-white shadow-[0_0_20px_rgba(255,255,255,0.22)]'
                : 'bg-white/[0.04] text-[#E4E4E7] border-white/10 hover:bg-white/[0.09]'
            }`}
          >
            <Disc3
              size={14}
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

        {/* Clean 2x2 Segmented Effect Selector */}
        <div className="space-y-2 shrink-0 pb-2" role="group" aria-label="Pilihan efek suara">
          <div className="grid grid-cols-2 gap-1.5 bg-white/[0.04] border border-white/10 rounded-2xl p-1.5">
            {EFFECT_CARDS.map((card) => {
              const active = effect === card.id;
              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => onSelectEffect(card.id)}
                  className={`h-11 rounded-xl px-3 flex items-center justify-center text-xs sm:text-[13px] tracking-tight transition-all duration-200 active:scale-[0.98] ${
                    active
                      ? 'bg-white text-black font-semibold shadow-sm'
                      : 'text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-white/[0.04] font-medium'
                  }`}
                >
                  <span className="whitespace-nowrap">{card.label}</span>
                </button>
              );
            })}
          </div>
          <p className="text-center text-[11px] text-[#A1A1AA] tracking-tight">
            {EFFECT_CARDS.find((p) => p.id === effect)?.caption}
          </p>
        </div>
      </div>
    </motion.div>
  );
}
