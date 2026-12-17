import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  AnimatePresence,
  motion,
  useMotionValue,
  useTransform,
  type PanInfo,
} from 'motion/react';
import { Disc3, Pause, Play, SkipBack, SkipForward } from 'lucide-react';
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

interface MiniPlayerProps {
  track: Track;
  isPlaying: boolean;
  isLoading: boolean;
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
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  useEffect(() => subscribeCoverBlobReady(() => setBlobTick((n) => n + 1)), []);

  const resolvedSrc = optimizeArtworkUrl(resolveCoverDisplayUrl(src), 256);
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

const RING_SIZE = 44;
const RING_STROKE = 2.4;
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
  glowColor,
}: {
  isPlaying: boolean;
  isLoading: boolean;
  effect: SoundEffectMode;
  glowColor: string;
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
  const eqAnimNames = ['eq-bar-1', 'eq-bar-2', 'eq-bar-3', 'eq-bar-4'];

  return (
    <span
      className="inline-flex items-end gap-[2px] h-3 shrink-0 pr-0.5"
      aria-hidden="true"
    >
      {[0, 1, 2, 3].map((idx) => (
        <span
          key={idx}
          className="w-[2px] h-full rounded-full origin-bottom transition-opacity duration-200"
          style={{
            background: `linear-gradient(to top, ${glowColor}, #F4F4F5)`,
            opacity: activeAnimating ? 0.95 : 0.36,
            willChange: 'transform',
            animationName: eqAnimNames[idx % eqAnimNames.length],
            animationDuration: speedClass,
            animationTimingFunction: 'ease-in-out',
            animationIterationCount: 'infinite',
            animationDelay: `${idx * 100}ms`,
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

function MiniPlayerProgressRing({
  progress,
}: {
  progress: number;
}) {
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
          fill="rgba(255,255,255,0.05)"
          stroke="rgba(255,255,255,0.14)"
          strokeWidth={RING_STROKE}
        />
        <circle
          data-testid="miniplayer-progress-ring-arc"
          cx={RING_SIZE / 2}
          cy={RING_SIZE / 2}
          r={RING_RADIUS}
          fill="none"
          stroke="#F4F4F5"
          strokeWidth={RING_STROKE}
          strokeLinecap="round"
          strokeDasharray={RING_CIRCUMFERENCE}
          strokeDashoffset={dashOffset}
          style={{
            transition: clampedProgress <= 0.001 ? 'none' : 'stroke-dashoffset 140ms linear',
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
          transition: 'transform 140ms linear, opacity 140ms ease',
        }}
      >
        <span
          className="absolute left-1/2 -translate-x-1/2 w-[5px] h-[5px] rounded-full bg-[#FFFFFF] shadow-[0_0_6px_rgba(255,255,255,0.85)]"
          style={{ top: `${(RING_STROKE - 2.5).toFixed(1)}px` }}
        />
      </span>
    </>
  );
}

export function MiniPlayer({
  track,
  isPlaying,
  isLoading,
  currentTime = 0,
  effect,
  eightDActive = false,
  progressPercent = 0,
  duration = 0,
  glowColor = '#E4E4E7',
  onExpand,
  onTogglePlay,
  onNext,
  onPrev,
}: MiniPlayerProps) {
  const prevTrackIdRef = useRef<string>(track.id);
  const isTrackTransitionFrame = prevTrackIdRef.current !== track.id;
  useLayoutEffect(() => {
    prevTrackIdRef.current = track.id;
  }, [track.id]);

  const showLoadingSpinner = isLoading && !isPlaying && currentTime < 0.05;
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

  // Synced lyrics hydration & live ticker alternation
  const [lyricsData, setLyricsData] = useState<LyricsResult | null>(() =>
    getCachedLyrics(track.title, track.artist)
  );
  const [activeLyricLine, setActiveLyricLine] = useState<string>('');
  const [showArtistSlice, setShowArtistSlice] = useState<boolean>(false);

  useEffect(() => {
    const cached = getCachedLyrics(track.title, track.artist);
    setLyricsData(cached);
    setActiveLyricLine('');
    setShowArtistSlice(false);

    if (cached || isAppIdlePaused()) return;
    if (typeof document !== 'undefined' && document.hidden && !isPlaying) return;

    const controller = new AbortController();
    fetchTrackLyrics(track.title, track.artist, controller.signal, track.duration)
      .then((res) => {
        if (!controller.signal.aborted) {
          setLyricsData(res);
        }
      })
      .catch(() => {});

    return () => controller.abort();
  }, [track.id, track.title, track.artist, track.duration, isPlaying]);

  useEffect(() => {
    const lines = lyricsData?.syncedLines;
    if (!lines || lines.length === 0 || !isPlaying || isLoading) {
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

      if (timeline.mode === 'line' && timeline.activeIndex >= 0) {
        const lineText = lines[timeline.activeIndex]?.text?.trim() || '';
        setActiveLyricLine((prev) => (prev === lineText ? prev : lineText));
      } else {
        setActiveLyricLine((prev) => (prev === '' ? prev : ''));
      }
    };

    updateActiveLine();
    return soundclubEngine.subscribeProgress(({ currentTime, duration: progDur }) => {
      updateActiveLine(currentTime, progDur);
    });
  }, [lyricsData, isPlaying, isLoading, duration, track.duration]);

  // Periodically alternate between Live Lyric Ticker and Artist · Sonic Mode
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

  // Horizontal swipe gestures (left = next, right = previous) with spring physics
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

  const displayingLyric = Boolean(isPlaying && !showLoadingSpinner && activeLyricLine && !showArtistSlice);
  const subtitleKey = showLoadingSpinner
    ? 'loading'
    : displayingLyric
    ? `lyric:${activeLyricLine}`
    : `meta:${track.id}:${modeLabel}`;

  return (
    <div className="relative">
      {/* Lightweight GPU CSS ambient underglow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-x-1 -bottom-2 top-1.5 rounded-full transition-[background,opacity,transform] duration-500"
        style={{
          background: `radial-gradient(62% 115% at 18% 60%, ${glowColor}5C 0%, ${glowColor}24 44%, rgba(10,10,12,0) 76%)`,
          opacity: isPlaying && !showLoadingSpinner ? 0.55 : 0.32,
          transform: isPlaying && !showLoadingSpinner ? 'scale(1.01)' : 'scale(0.985)',
        }}
      />

      {/* Swipe directional feedback behind capsule */}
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

      {/* Floating Sonic Pill Capsule */}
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
          border: '1px solid rgba(255,255,255,0.12)',
          backgroundColor: 'rgba(18, 18, 22, 0.94)',
          backgroundImage: `radial-gradient(circle at 12% 50%, ${glowColor}22 0%, transparent 56%)`,
        }}
        className={`relative rounded-full overflow-hidden touch-pan-y select-none cursor-grab active:cursor-grabbing transition-[opacity,transform] duration-240 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isDraggingCapsule ? 'will-change-transform' : ''
        }`}
      >
        {/* Subtle top inner glass specular highlight */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-white/25 to-transparent"
        />

        <div className="flex items-center justify-between gap-2.5 pl-2 pr-2 py-2">
          {/* Rotating Vinyl Disc + Title & Live Lyric/Equalizer Row */}
          <button
            type="button"
            onClick={handleExpandClick}
            aria-label={`Buka pemutar penuh untuk ${track.title}. Geser kiri untuk lagu berikutnya, kanan untuk sebelumnya.`}
            className="flex items-center gap-3 flex-1 min-w-0 text-left min-h-[44px] rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/35"
          >
            {/* Minimalist Rotating Vinyl Disc Thumbnail */}
            <div className="relative w-11 h-11 rounded-full shrink-0 p-[1.5px] bg-gradient-to-br from-white/25 via-white/8 to-transparent shadow-[0_4px_14px_rgba(0,0,0,0.65)]">
              <div
                className="relative w-full h-full rounded-full overflow-hidden bg-[#0A0A0C] animate-vinyl-spin"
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
                    transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                    className="w-full h-full"
                  >
                    <InstantCoverImage
                      src={track.artworkUrl}
                      alt={track.title}
                      className="w-full h-full rounded-full"
                      iconSize={16}
                    />
                  </motion.div>
                </AnimatePresence>

                {/* Subtle concentric vinyl grooves */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 rounded-full"
                  style={{
                    background:
                      'repeating-radial-gradient(circle at center, transparent 0px, transparent 3px, rgba(0,0,0,0.22) 3.5px, transparent 4px)',
                  }}
                />
              </div>

              {/* Center Vinyl Spindle */}
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 m-auto w-2.5 h-2.5 rounded-full bg-[#0A0A0C] ring-1 ring-white/40 shadow-[0_0_4px_rgba(0,0,0,0.9)]"
              />
            </div>

            {/* Track Title + 4-Bar Micro-Equalizer + Alternating Artist/Lyric Ticker */}
            <div className="min-w-0 flex-1 pr-1">
              <p className="text-[13.5px] font-semibold text-[#F4F4F5] truncate leading-tight tracking-tight">
                {track.title}
              </p>

              <div className="flex items-center gap-1.5 min-w-0 mt-0.5 h-4 overflow-hidden">
                <LiveMicroEqualizer
                  isPlaying={isPlaying}
                  isLoading={showLoadingSpinner}
                  effect={effect}
                  glowColor={glowColor}
                />

                <div className="min-w-0 flex-1 overflow-hidden">
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.p
                      key={subtitleKey}
                      initial={{ opacity: 0, y: 5 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -5 }}
                      transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                      className={`text-xs truncate leading-tight ${
                        displayingLyric
                          ? 'text-[#F4F4F5]/92 font-medium'
                          : 'text-[#A1A1AA]'
                      }`}
                    >
                      {showLoadingSpinner
                        ? 'Menyiapkan audio...'
                        : displayingLyric
                        ? activeLyricLine
                        : `${track.artist} · ${modeLabel}`}
                    </motion.p>
                  </AnimatePresence>
                </div>
              </div>
            </div>
          </button>

          {/* Interactive Circular SVG Progress Ring + Play/Pause Button */}
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={onTogglePlay}
            aria-label={showLoadingSpinner ? 'Menyiapkan audio' : isPlaying ? 'Jeda lagu' : 'Putar lagu'}
            className="relative w-11 h-11 rounded-full flex items-center justify-center text-[#F4F4F5] hover:bg-white/[0.06] active:scale-95 transition-transform shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
          >
            <MiniPlayerProgressRing progress={progress} />

            <span className="relative z-10 flex items-center justify-center">
              {showLoadingSpinner ? (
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
                <Pause size={16} fill="currentColor" strokeWidth={1.8} />
              ) : (
                <Play size={16} fill="currentColor" strokeWidth={1.8} className="ml-0.5" />
              )}
            </span>
          </button>
        </div>

        {/* Bottom Mini Progress Bar */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-6 bottom-0 h-[2px] rounded-full bg-white/[0.08] overflow-hidden"
        >
          <div
            data-testid="miniplayer-progress-bar"
            data-progress={progress.toFixed(4)}
            className="h-full w-full origin-left rounded-full"
            style={{
              backgroundColor: '#F4F4F5',
              transform: `scaleX(${progress})`,
              transition: progress <= 0.001 ? 'none' : 'transform 140ms linear',
            }}
          />
        </div>
      </motion.div>
    </div>
  );
}
