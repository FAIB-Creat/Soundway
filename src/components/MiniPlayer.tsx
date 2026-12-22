import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  AnimatePresence,
  motion,
  useMotionValue,
  useTransform,
  type PanInfo,
} from 'motion/react';
import { Disc3, Pause, Play, RotateCw, SkipBack, SkipForward } from 'lucide-react';
import { soundclubEngine } from '../audio/soundclubEngine';
import { isAppIdlePaused, optimizeArtworkUrl } from '../services/audioResolver';
import {
  evaluateLyricsTimeline,
  fetchTrackLyrics,
  getCachedLyrics,
  type LyricsResult,
} from '../services/lyricsService';
import { resolveCoverDisplayUrl, subscribeCoverBlobReady } from '../services/musicCatalog';
import type { SoundEffectMode, Track } from '../types/music';
import { getEffectLabel } from '../utils/musicHelpers';
import type { PlaybackErrorState } from '../utils/playbackStatus';

interface MiniPlayerProps {
  track: Track;
  isPlaying: boolean;
  isLoading: boolean;
  isPrepared?: boolean;
  isBuffering?: boolean;
  currentTime?: number;
  effect: SoundEffectMode;
  eightDActive?: boolean;
  progressPercent?: number;
  duration?: number;
  glowColor?: string;
  onExpand: () => void;
  onTogglePlay: () => void;
  onNext: () => void;
  onPrev: () => void;
  playbackError?: PlaybackErrorState | null;
  onRetry?: () => void;
}

function InstantCoverImage({
  src,
  alt,
  className = '',
  iconSize = 16,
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
    : optimizeArtworkUrl(cachedOrRaw, 250) || cachedOrRaw;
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

const RING_SIZE = 42;
const RING_STROKE = 2.2;
const RING_RADIUS = (RING_SIZE - RING_STROKE * 2) / 2;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

function getSonicModeLabel(effect: SoundEffectMode, eightDActive: boolean): string {
  if (eightDActive) return '8D Spatial';
  if (effect === 'original') return 'Studio';
  return getEffectLabel(effect);
}

function LiveMicroEqualizer({
  isPlaying,
  isLoading,
  effect,
}: {
  isPlaying: boolean;
  isLoading: boolean;
  effect: SoundEffectMode;
}) {
  const activeAnimating = isPlaying && !isLoading;
  const speedClass =
    effect === 'sped_up'
      ? '0.45s'
      : effect === 'slowed_reverb'
      ? '0.95s'
      : effect === 'bass_boost'
      ? '0.52s'
      : '0.68s';
  const eqAnimNames = ['eq-bar-1', 'eq-bar-2', 'eq-bar-3'];

  return (
    <span className="inline-flex items-end gap-[2px] h-3 shrink-0 pr-0.5" aria-hidden="true">
      {[0, 1, 2].map((idx) => (
        <span
          key={idx}
          className="w-[2px] h-full rounded-full origin-bottom transition-opacity duration-200"
          style={{
            backgroundColor: 'var(--accent)',
            opacity: activeAnimating ? 0.95 : 0.35,
            willChange: 'transform',
            animationName: eqAnimNames[idx],
            animationDuration: speedClass,
            animationTimingFunction: 'ease-in-out',
            animationIterationCount: 'infinite',
            animationDelay: `${idx * 110}ms`,
            animationPlayState: activeAnimating ? 'running' : 'paused',
          }}
        />
      ))}
    </span>
  );
}

function normalizeDurationCandidateSec(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) {
    return 0;
  }
  return raw > 10000 ? raw / 1000 : raw;
}

function resolveEffectiveDurationSec(
  durationProp: number | undefined,
  track: Track | undefined,
  currentTimeSec: number
): number {
  const trackWithOptionalSec = track as (Track & { durationSec?: number }) | undefined;
  const candidates = [
    durationProp,
    trackWithOptionalSec?.durationSec,
    track?.officialDuration,
    track?.duration,
  ];
  for (const candidate of candidates) {
    const normalized = normalizeDurationCandidateSec(candidate);
    if (normalized > 0) {
      return normalized;
    }
  }
  return currentTimeSec > 0 ? 180 : 0;
}

function MiniPlayerProgressRing({ progress }: { progress: number }) {
  const clampedProgress = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0));
  const dashOffset = RING_CIRCUMFERENCE * (1 - clampedProgress);
  const dotAngleDeg = clampedProgress * 360;

  return (
    <>
      <svg
        width={RING_SIZE}
        height={RING_SIZE}
        viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
        aria-hidden="true"
        data-testid="miniplayer-progress-ring"
        data-progress={clampedProgress.toFixed(4)}
        className="absolute inset-0 -rotate-90 pointer-events-none"
      >
        <circle
          cx={RING_SIZE / 2}
          cy={RING_SIZE / 2}
          r={RING_RADIUS}
          fill="#1A1A22"
          stroke="rgba(255,255,255,0.12)"
          strokeWidth={RING_STROKE}
        />
        <circle
          data-testid="miniplayer-progress-ring-arc"
          cx={RING_SIZE / 2}
          cy={RING_SIZE / 2}
          r={RING_RADIUS}
          fill="none"
          stroke="var(--accent)"
          strokeWidth={RING_STROKE}
          strokeLinecap="round"
          strokeDasharray={RING_CIRCUMFERENCE}
          strokeDashoffset={dashOffset}
          style={{
            transition: 'none',
          }}
        />
      </svg>
      <span
        aria-hidden="true"
        data-testid="miniplayer-progress-dot"
        data-dot-angle={dotAngleDeg.toFixed(2)}
        className="pointer-events-none absolute inset-0"
        style={{
          transform: `rotate(${dotAngleDeg.toFixed(2)}deg)`,
          opacity: clampedProgress > 0.005 ? 1 : 0,
          transition: 'opacity 140ms ease',
        }}
      >
        <span
          className="absolute left-1/2 -translate-x-1/2 w-[4.5px] h-[4.5px] rounded-full bg-[#F4F4F5]"
          style={{ top: `${(RING_STROKE - 2.25).toFixed(1)}px` }}
        />
      </span>
    </>
  );
}

export const MiniPlayer = memo(function MiniPlayer({
  track,
  isPlaying,
  isLoading,
  isPrepared,
  isBuffering,
  currentTime = 0,
  effect,
  eightDActive = false,
  progressPercent = 0,
  duration = 0,
  onExpand,
  onTogglePlay,
  onNext,
  onPrev,
  playbackError = null,
  onRetry,
}: MiniPlayerProps) {
  const prevTrackIdRef = useRef<string>(track.id);
  const isTrackTransitionFrame = prevTrackIdRef.current !== track.id;
  useLayoutEffect(() => {
    prevTrackIdRef.current = track.id;
  }, [track.id]);

  const hasPlaybackError = Boolean(playbackError && playbackError.trackId === track.id);
  const showLoadingSpinner =
    !hasPlaybackError && (isLoading || (isPlaying && (isPrepared === false || Boolean(isBuffering))));
  const modeLabel = getSonicModeLabel(effect, eightDActive);
  const rawSafeCurrentTime =
    typeof currentTime === 'number' && Number.isFinite(currentTime) && currentTime > 0
      ? currentTime
      : 0;
  const safeCurrentTime = isTrackTransitionFrame ? 0 : rawSafeCurrentTime;
  const effectiveDurationSec = resolveEffectiveDurationSec(duration, track, safeCurrentTime);
  const displayTimeSec =
    effectiveDurationSec > 0 ? Math.min(safeCurrentTime, effectiveDurationSec) : safeCurrentTime;
  const computedProgress =
    effectiveDurationSec > 0
      ? Math.max(0, Math.min(1, displayTimeSec / effectiveDurationSec))
      : 0;
  const fallbackProgress =
    !isTrackTransitionFrame &&
    typeof progressPercent === 'number' &&
    Number.isFinite(progressPercent) &&
    progressPercent > 0
      ? Math.max(0, Math.min(1, progressPercent / 100))
      : 0;
  const progress = isTrackTransitionFrame
    ? 0
    : safeCurrentTime > 0 || effectiveDurationSec > 0
    ? computedProgress
    : fallbackProgress;

  const lyricsRefDuration = track.officialDuration || track.duration || undefined;
  const [lyricsData, setLyricsData] = useState<LyricsResult | null>(() =>
    getCachedLyrics(track.title, track.artist, track.id, lyricsRefDuration)
  );
  const [activeLyricLine, setActiveLyricLine] = useState<string>('');
  const [showArtistSlice, setShowArtistSlice] = useState<boolean>(false);

  useEffect(() => {
    const cached = getCachedLyrics(track.title, track.artist, track.id, lyricsRefDuration);
    const validCached = cached && cached.status !== 'none' ? cached : null;
    setLyricsData(validCached);
    setActiveLyricLine('');
    setShowArtistSlice(false);

    if (validCached || isAppIdlePaused() || isLoading) return;
    if (typeof document !== 'undefined' && document.hidden && !isPlaying) return;

    const controller = new AbortController();
    fetchTrackLyrics(track.title, track.artist, controller.signal, lyricsRefDuration, undefined, {
      trackId: track.id,
    })
      .then((res) => {
        if (!controller.signal.aborted) {
          setLyricsData(res && res.status !== 'none' ? res : null);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setLyricsData(null);
        }
      });

    return () => controller.abort();
  }, [track.id, track.title, track.artist, lyricsRefDuration, isPlaying, isLoading]);

  useEffect(() => {
    const lines =
      lyricsData && lyricsData.status !== 'none' && Array.isArray(lyricsData.syncedLines)
        ? lyricsData.syncedLines
        : [];
    if (lines.length === 0 || !isPlaying || isLoading) {
      setActiveLyricLine('');
      return;
    }

    const updateActiveLine = (progTime?: number, progDur?: number) => {
      const clock = soundclubEngine.getLiveLyricsClock();
      const timeSec = progTime !== undefined ? progTime : clock.time;
      const effDur = progDur && progDur > 20 ? progDur : duration;
      const totalDur = effDur > 20 ? effDur : track.duration;
      const calibratedTime = Math.max(0, timeSec);
      const timeline = evaluateLyricsTimeline(lines, calibratedTime, totalDur);

      if (
        timeline.mode === 'line' &&
        timeline.activeIndex >= 0 &&
        timeline.activeIndex < lines.length
      ) {
        const lineText = lines[timeline.activeIndex]?.text?.trim() || '';
        setActiveLyricLine((prev) => (prev === lineText ? prev : lineText));
      } else {
        setActiveLyricLine((prev) => (prev === '' ? prev : ''));
      }
    };

    updateActiveLine();
    return soundclubEngine.subscribeProgress(({ currentTime, duration: progDur, trackId: progTrackId }) => {
      if (progTrackId && progTrackId !== track.id) return;
      updateActiveLine(currentTime, progDur);
    });
  }, [lyricsData, isPlaying, isLoading, duration, track.duration, track.id]);

  useEffect(() => {
    if (!activeLyricLine || !isPlaying || isLoading) {
      setShowArtistSlice(false);
      return;
    }

    let timeoutId = 0;
    const cycle = (showArtistNext: boolean) => {
      setShowArtistSlice(showArtistNext);
      timeoutId = window.setTimeout(
        () => cycle(!showArtistNext),
        showArtistNext ? 2500 : 7600
      );
    };

    timeoutId = window.setTimeout(() => cycle(true), 7600);
    return () => window.clearTimeout(timeoutId);
  }, [Boolean(activeLyricLine), isPlaying, isLoading, track.id]);

  const dragX = useMotionValue(0);
  const prevHintOpacity = useTransform(dragX, [14, 56], [0, 1]);
  const nextHintOpacity = useTransform(dragX, [-56, -14], [1, 0]);
  const isDraggingRef = useRef(false);
  const [isDraggingCapsule, setIsDraggingCapsule] = useState(false);

  const handleDragStart = () => {
    isDraggingRef.current = true;
    setIsDraggingCapsule(true);
  };

  const handleDragEnd = (_event: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    setIsDraggingCapsule(false);
    if (info.offset.x <= -54 || info.velocity.x <= -360) {
      onNext();
    } else if (info.offset.x >= 54 || info.velocity.x >= 360) {
      onPrev();
    }
    window.setTimeout(() => {
      isDraggingRef.current = false;
    }, 120);
  };

  const handleExpandClick = () => {
    if (isDraggingRef.current) return;
    onExpand();
  };

  const displayingLyric = Boolean(
    isPlaying && !showLoadingSpinner && activeLyricLine && !showArtistSlice
  );
  const subtitleKey = showLoadingSpinner
    ? 'loading'
    : displayingLyric
    ? `lyric:${activeLyricLine}`
    : `meta:${track.id}:${modeLabel}`;

  return (
    <div className="relative">
      <motion.div
        aria-hidden="true"
        style={{ opacity: prevHintOpacity }}
        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 flex items-center gap-1 text-[11px] font-medium text-[#E4E4F5]"
      >
        <SkipBack size={13} />
        <span>Prev</span>
      </motion.div>
      <motion.div
        aria-hidden="true"
        style={{ opacity: nextHintOpacity }}
        className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-1 text-[11px] font-medium text-[#E4E4F5]"
      >
        <span>Next</span>
        <SkipForward size={13} />
      </motion.div>

      <motion.div
        drag="x"
        dragConstraints={{ left: 0, right: 0 }}
        dragElastic={0.34}
        dragMomentum={false}
        dragSnapToOrigin
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
        whileDrag={{ scale: 0.985 }}
        transition={{ type: 'spring', stiffness: 420, damping: 28, mass: 0.75 }}
        style={{
          x: dragX,
          border: '1px solid var(--accent-border)',
          backgroundColor: '#14141B',
        }}
        className={`relative rounded-[22px] overflow-hidden touch-pan-y select-none cursor-grab active:cursor-grabbing transition-[opacity,transform] duration-220 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isDraggingCapsule ? 'will-change-transform' : ''
        }`}
      >
        <div className="flex items-center justify-between gap-2.5 pl-2 pr-2 py-1.5">
          <button
            type="button"
            onClick={handleExpandClick}
            aria-label={`Buka pemutar penuh untuk ${track.title}. Geser kiri untuk lagu berikutnya, kanan untuk sebelumnya.`}
            className="flex items-center gap-2.5 flex-1 min-w-0 text-left min-h-[44px] rounded-[16px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/35 active:scale-[0.98] transition-transform duration-150"
          >
            <div className="relative w-[42px] h-[42px] rounded-full shrink-0 border border-white/[0.12] overflow-hidden bg-[#000000]">
              <div
                className="relative w-full h-full rounded-full overflow-hidden animate-vinyl-spin"
                style={{
                  animationPlayState:
                    isPlaying && !showLoadingSpinner && (typeof document === 'undefined' || !document.hidden)
                      ? 'running'
                      : 'paused',
                }}
              >
                <AnimatePresence mode="popLayout" initial={false}>
                  <motion.div
                    key={track.id}
                    initial={false}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.12, ease: [0.22, 1, 0.36, 1] }}
                    className="w-full h-full"
                  >
                    <InstantCoverImage
                      src={track.artworkUrl}
                      alt={track.title}
                      className="w-full h-full rounded-full object-cover"
                      iconSize={16}
                    />
                  </motion.div>
                </AnimatePresence>
              </div>
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 m-auto w-2 h-2 rounded-full bg-[#000000] ring-1 ring-white/35"
              />
            </div>

            <div className="min-w-0 flex-1 pr-1">
              <p className="text-[13.5px] font-semibold text-[#F4F4F5] truncate leading-tight tracking-[-0.02em]">
                {track.title}
              </p>

              <div className="flex items-center gap-1.5 min-w-0 mt-0.5 h-4 overflow-hidden">
                <LiveMicroEqualizer
                  isPlaying={!hasPlaybackError && isPlaying}
                  isLoading={showLoadingSpinner}
                  effect={effect}
                />

                <div className="min-w-0 flex-1 overflow-hidden">
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.p
                      key={subtitleKey}
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                      className={`text-xs truncate leading-tight ${
                        displayingLyric ? 'text-[#F4F4F5] font-medium' : 'text-[#A1A1AA]'
                      }`}
                    >
                      {hasPlaybackError && playbackError ? (
                        <span className="inline-flex items-center gap-1.5 min-w-0">
                          <span className="truncate text-[#E4E4E7]">Gagal memuat · Coba Lagi</span>
                          <span className="text-[9px] font-medium tracking-[0.02em] text-[#71717A] shrink-0">
                            {playbackError.code}
                          </span>
                        </span>
                      ) : showLoadingSpinner ? (
                        'Menyiapkan audio...'
                      ) : displayingLyric ? (
                        activeLyricLine
                      ) : (
                        `${track.artist} · ${modeLabel}`
                      )}
                    </motion.p>
                  </AnimatePresence>
                </div>
              </div>
            </div>
          </button>

          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={hasPlaybackError && onRetry ? onRetry : onTogglePlay}
            aria-label={
              hasPlaybackError
                ? 'Coba lagi putar lagu'
                : showLoadingSpinner
                ? 'Menyiapkan audio'
                : isPlaying
                ? 'Jeda lagu'
                : 'Putar lagu'
            }
            className="relative w-[42px] h-[42px] rounded-full flex items-center justify-center text-[#F4F4F5] hover:bg-[#1A1A22] active:scale-[0.95] transition-transform shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
          >
            <MiniPlayerProgressRing progress={progress} />

            <span className="relative z-10 flex items-center justify-center">
              {hasPlaybackError ? (
                <RotateCw size={15} strokeWidth={2.2} />
              ) : showLoadingSpinner ? (
                <span className="flex items-center justify-center gap-0.5" aria-hidden="true">
                  <span
                    className="w-1 h-1 rounded-full bg-[#F4F4F5] micro-wave-dot"
                    style={{ animationDelay: '0ms' }}
                  />
                  <span
                    className="w-1 h-1 rounded-full bg-[#F4F4F5] micro-wave-dot"
                    style={{ animationDelay: '150ms' }}
                  />
                  <span
                    className="w-1 h-1 rounded-full bg-[#F4F4F5] micro-wave-dot"
                    style={{ animationDelay: '300ms' }}
                  />
                </span>
              ) : isPlaying ? (
                <Pause size={15} fill="currentColor" strokeWidth={1.8} />
              ) : (
                <Play size={15} fill="currentColor" strokeWidth={1.8} className="ml-0.5" />
              )}
            </span>
          </button>
        </div>

        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-7 bottom-0 h-[2px] rounded-full bg-white/[0.08] overflow-hidden"
        >
          <div
            data-testid="miniplayer-progress-bar"
            data-progress={progress.toFixed(4)}
            className="h-full w-full origin-left rounded-full"
            style={{
              backgroundColor: 'var(--accent)',
              transform: `scaleX(${progress})`,
              transition: 'none',
            }}
          />
        </div>
      </motion.div>
    </div>
  );
});
