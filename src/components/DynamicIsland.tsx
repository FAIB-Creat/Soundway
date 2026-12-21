import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronUp, Headphones, Pause, Play, RotateCw, SkipForward } from 'lucide-react';
import { soundclubEngine } from '../audio/soundclubEngine';
import {
  buildLineWordTimings,
  computeExactEnhancedWordProgress,
  evaluateLyricsTimeline,
  filterMandarinLyricLines,
  filterMandarinPlainLyrics,
  resolveLineWordSchedules,
  type SyncedLyricLine,
} from '../services/lyricsService';
import type { AudioDeviceStatus, SoundEffectMode, Track } from '../types/music';
import {
  CAPSULE_AUTO_SHRINK_MS,
  shouldDismissCapsuleOnSwipe,
} from '../utils/capsuleDisplay';
import { syncNativeIslandBounds } from '../services/nativePlaybackBridge';
import { TrackArtwork } from './TrackArtwork';
import type { PlaybackErrorState } from '../utils/playbackStatus';

interface DynamicIslandProps {
  currentTrack: Track | null;
  isPlaying: boolean;
  isLoading?: boolean;
  effect: SoundEffectMode;
  deviceStatus: AudioDeviceStatus;
  glowColor?: string;
  activeLyricText?: string;
  syncedLines?: SyncedLyricLine[];
  matchedLyricDuration?: number;
  trackDuration?: number;
  showActiveLyrics?: boolean;
  playbackError?: PlaybackErrorState | null;
  onRetry?: () => void;
  onDismissTemporary?: () => void;
  onTogglePlay: () => void;
  onNext: () => void;
  onToggleEightD: () => void;
}

function FluidSpectrumWaveform({
  isPlaying,
  isLoading,
  effect,
  barCount = 5,
}: {
  isPlaying: boolean;
  isLoading: boolean;
  effect: SoundEffectMode;
  barCount?: 3 | 5;
}) {
  const activeAnimating = isPlaying && !isLoading;
  const speedClass =
    effect === 'sped_up'
      ? '0.45s'
      : effect === 'slowed_reverb'
      ? '0.95s'
      : effect === 'bass_boost'
      ? '0.52s'
      : '0.66s';
  const eqAnimNames = ['eq-bar-1', 'eq-bar-2', 'eq-bar-3', 'eq-bar-4', 'eq-bar-5'];

  return (
    <span className="flex items-center gap-[2.5px] h-4 shrink-0 pl-0.5" aria-hidden="true">
      {Array.from({ length: barCount }, (_, idx) => (
        <span
          key={idx}
          className="w-[2.5px] h-full rounded-full origin-center transition-opacity duration-200"
          style={{
            backgroundColor: idx === Math.floor(barCount / 2) ? '#F4F4F5' : 'var(--accent)',
            opacity: activeAnimating ? 0.96 : 0.36,
            willChange: 'transform',
            animationName: eqAnimNames[idx % eqAnimNames.length],
            animationDuration: speedClass,
            animationTimingFunction: 'ease-in-out',
            animationIterationCount: 'infinite',
            animationDelay: `${idx * 90}ms`,
            animationPlayState: activeAnimating ? 'running' : 'paused',
          }}
        />
      ))}
    </span>
  );
}

export const DynamicIsland = memo(function DynamicIsland({
  currentTrack,
  isPlaying: rawIsPlaying,
  isLoading: rawIsLoading = false,
  effect,
  deviceStatus,
  activeLyricText = '',
  syncedLines = [],
  matchedLyricDuration: _matchedLyricDuration,
  trackDuration = 0,
  showActiveLyrics = false,
  playbackError = null,
  onRetry,
  onDismissTemporary,
  onTogglePlay,
  onNext,
  onToggleEightD,
}: DynamicIslandProps) {
  const hasPlaybackError = Boolean(
    playbackError && currentTrack && playbackError.trackId === currentTrack.id
  );
  const isLoading = Boolean(rawIsLoading) && !hasPlaybackError;
  const isPlaying = Boolean(rawIsPlaying) && !hasPlaybackError;
  const [expanded, setExpanded] = useState(false);
  const [isCompact, setIsCompact] = useState(false);
  const [twsBannerActive, setTwsBannerActive] = useState(false);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [dismissPreview, setDismissPreview] = useState(false);

  const [activeLineIdx, setActiveLineIdx] = useState(-1);
  const [isLineGap, setIsLineGap] = useState(false);
  const [liveCollapsedLyric, setLiveCollapsedLyric] = useState('');
  const [hasPlaybackAdvanced, setHasPlaybackAdvanced] = useState(false);

  const compactPillRef = useRef<HTMLDivElement | null>(null);
  const shrinkTimerRef = useRef<number | null>(null);
  const expandedCollapseTimerRef = useRef<number | null>(null);
  const activeWordSpansRef = useRef<Array<HTMLSpanElement | null>>([]);
  const activeLineIdxRef = useRef(-1);
  const isLineGapRef = useRef(false);
  const syncSweepRef = useRef<(() => void) | null>(null);
  const [liveCollapsedActiveWordIdx, setLiveCollapsedActiveWordIdx] = useState(-1);

  const pointerStateRef = useRef<{
    active: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    lastY: number;
    lastTime: number;
    vy: number;
    moved: boolean;
    startedOnButton: boolean;
  }>({
    active: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    lastY: 0,
    lastTime: 0,
    vy: 0,
    moved: false,
    startedOnButton: false,
  });

  const cleanSyncedLines = useMemo(
    () => filterMandarinLyricLines(syncedLines, currentTrack?.title, currentTrack?.artist),
    [syncedLines, currentTrack?.title, currentTrack?.artist]
  );

  useEffect(() => {
    setHasPlaybackAdvanced(false);
  }, [currentTrack?.id]);

  useEffect(() => {
    if (!currentTrack || !isPlaying || isLoading) {
      setHasPlaybackAdvanced(false);
      return;
    }
    const clock = soundclubEngine.getLiveLyricsClock();
    setHasPlaybackAdvanced(clock.time > 0.2);
    return soundclubEngine.subscribeProgress(({ currentTime }) => {
      const advanced = currentTime > 0.2;
      setHasPlaybackAdvanced((prev) => (prev === advanced ? prev : advanced));
    });
  }, [currentTrack, isPlaying, isLoading]);

  const canDisplayLyrics =
    Boolean(currentTrack) && isPlaying && !isLoading && hasPlaybackAdvanced;

  useEffect(() => {
    if (!currentTrack || !showActiveLyrics || !canDisplayLyrics || cleanSyncedLines.length === 0) {
      setLiveCollapsedLyric('');
      setLiveCollapsedActiveWordIdx(-1);
      return;
    }

    const updateCollapsedLyric = (timeSec: number, durSec: number) => {
      if (timeSec <= 0.2) {
        setLiveCollapsedLyric('');
        setLiveCollapsedActiveWordIdx(-1);
        return;
      }
      const totalDur = durSec > 20 ? durSec : trackDuration > 20 ? trackDuration : currentTrack.duration;
      const calibrated = Math.max(0, timeSec);
      const timeline = evaluateLyricsTimeline(cleanSyncedLines, calibrated, totalDur);
      const activeLineObj =
        timeline.mode === 'line' && timeline.activeIndex >= 0
          ? cleanSyncedLines[timeline.activeIndex]
          : undefined;
      const next = activeLineObj?.text?.trim() || '';
      let activeWordIdx = -1;
      if (activeLineObj) {
        const meta = buildLineWordTimings(activeLineObj.text, activeLineObj.words);
        if (meta.words.length > 0) {
          const schedules = resolveLineWordSchedules(meta, activeLineObj.time, timeline.singDuration);
          for (let i = 0; i < schedules.length; i++) {
            const sched = schedules[i];
            if (calibrated >= sched.startSec && calibrated <= sched.endSec + 0.08) {
              activeWordIdx = i;
              break;
            }
            if (calibrated > sched.endSec) {
              activeWordIdx = i;
            }
          }
        }
      }
      setLiveCollapsedLyric((prev) => (prev === next ? prev : next));
      setLiveCollapsedActiveWordIdx((prev) => (prev === activeWordIdx ? prev : activeWordIdx));
    };

    const clock = soundclubEngine.getLiveLyricsClock();
    updateCollapsedLyric(clock.time, trackDuration);

    return soundclubEngine.subscribeProgress(({ currentTime, duration }) => {
      updateCollapsedLyric(currentTime, duration);
    });
  }, [
    currentTrack,
    showActiveLyrics,
    canDisplayLyrics,
    cleanSyncedLines,
    trackDuration,
  ]);

  const effectiveCollapsedLyric = canDisplayLyrics ? liveCollapsedLyric || activeLyricText : '';

  const cleanFallbackLyric = useMemo(
    () =>
      canDisplayLyrics
        ? filterMandarinPlainLyrics(effectiveCollapsedLyric, currentTrack?.title, currentTrack?.artist)
        : '',
    [canDisplayLyrics, effectiveCollapsedLyric, currentTrack?.title, currentTrack?.artist]
  );

  const collapsedWordTokens = useMemo(() => {
    if (!cleanFallbackLyric || liveCollapsedActiveWordIdx < 0) return null;
    return cleanFallbackLyric.split(/(\s+)/);
  }, [cleanFallbackLyric, liveCollapsedActiveWordIdx]);

  const wordMetaPerLine = useMemo(
    () => cleanSyncedLines.map((line) => buildLineWordTimings(line.text, line.words)),
    [cleanSyncedLines]
  );

  const clearExpandedCollapseTimer = useCallback(() => {
    if (expandedCollapseTimerRef.current !== null) {
      window.clearTimeout(expandedCollapseTimerRef.current);
      expandedCollapseTimerRef.current = null;
    }
  }, []);

  const resetExpandedAutoCollapseTimer = useCallback(() => {
    clearExpandedCollapseTimer();
  }, [clearExpandedCollapseTimer]);

  const scheduleAutoShrink = useCallback(() => {
    if (shrinkTimerRef.current !== null) {
      window.clearTimeout(shrinkTimerRef.current);
      shrinkTimerRef.current = null;
    }
    if (expanded) return;
    shrinkTimerRef.current = window.setTimeout(() => {
      shrinkTimerRef.current = null;
      setIsCompact(true);
    }, CAPSULE_AUTO_SHRINK_MS);
  }, [expanded]);

  const wakeAndResetShrinkTimer = useCallback(() => {
    setIsCompact(false);
    scheduleAutoShrink();
  }, [scheduleAutoShrink]);

  useEffect(() => {
    activeLineIdxRef.current = -1;
    isLineGapRef.current = false;
    setLiveCollapsedLyric('');
    setLiveCollapsedActiveWordIdx(-1);
    setActiveLineIdx(-1);
    setIsLineGap(false);
    setHasPlaybackAdvanced(false);
    wakeAndResetShrinkTimer();
  }, [currentTrack?.id, currentTrack?.title, currentTrack?.artist, wakeAndResetShrinkTimer]);

  useEffect(() => {
    if (expanded) {
      setIsCompact(false);
      if (shrinkTimerRef.current !== null) {
        window.clearTimeout(shrinkTimerRef.current);
        shrinkTimerRef.current = null;
      }
      resetExpandedAutoCollapseTimer();
    } else {
      clearExpandedCollapseTimer();
      scheduleAutoShrink();
    }
  }, [expanded, scheduleAutoShrink, resetExpandedAutoCollapseTimer, clearExpandedCollapseTimer]);

  useEffect(() => {
    return () => {
      if (shrinkTimerRef.current !== null) {
        window.clearTimeout(shrinkTimerRef.current);
      }
      clearExpandedCollapseTimer();
    };
  }, [clearExpandedCollapseTimer]);

  useEffect(() => {
    if (deviceStatus.twsConnected) {
      setTwsBannerActive(true);
      setIsCompact(false);
      const timer = setTimeout(() => {
        setTwsBannerActive(false);
        scheduleAutoShrink();
      }, 4200);
      return () => clearTimeout(timer);
    } else {
      setTwsBannerActive(false);
    }
  }, [deviceStatus.twsConnected, deviceStatus.deviceLabel, scheduleAutoShrink]);

  useEffect(() => {
    if (!expanded || !currentTrack || !canDisplayLyrics || cleanSyncedLines.length === 0) {
      syncSweepRef.current = null;
      return;
    }

    let rafId = 0;
    let anchorRawTime = -1;
    let anchorPerfAt = performance.now();
    let lastDirectRawTime = -1;
    let lastLiveTime = 0;

    const resetWordSpans = () => {
      const spans = activeWordSpansRef.current;
      for (let i = 0; i < spans.length; i++) {
        const s = spans[i];
        if (!s) continue;
        s.style.color = 'rgba(255,255,255,0.45)';
      }
    };

    const runFrame = () => {
      const audioEl = soundclubEngine.getActiveAudioElement();
      const clock = soundclubEngine.getLiveLyricsClock();
      const now = performance.now();

      const frozen = !clock.isPlaying || clock.isBuffering;
      const directRawTime = clock.time;
      const jumpDelta =
        lastDirectRawTime >= 0 ? Math.abs(directRawTime - lastDirectRawTime) : 1;

      if (frozen || anchorRawTime < 0 || jumpDelta > 0.16) {
        anchorRawTime = directRawTime;
        anchorPerfAt = now;
        lastLiveTime = directRawTime;
      } else if (Math.abs(directRawTime - anchorRawTime) > 0.002) {
        anchorRawTime = directRawTime;
        anchorPerfAt = now;
      }
      lastDirectRawTime = directRawTime;

      const deltaSec = !frozen
        ? Math.min(0.06, Math.max(0, (now - anchorPerfAt) / 1000)) * clock.playbackRate
        : 0;
      const rawInterpolated = Math.max(0, anchorRawTime + deltaSec);
      const liveTime =
        frozen || jumpDelta > 0.16
          ? rawInterpolated
          : rawInterpolated < lastLiveTime && lastLiveTime - rawInterpolated < 0.045
          ? lastLiveTime
          : rawInterpolated;
      lastLiveTime = liveTime;

      const audioDur =
        audioEl && Number.isFinite(audioEl.duration) && audioEl.duration > 20
          ? audioEl.duration
          : 0;
      const measuredEngineDur = audioDur || (trackDuration > 20 ? trackDuration : 0);
      const totalDur = measuredEngineDur || currentTrack.duration;
      const calibratedTime = liveTime;

      const timeline = evaluateLyricsTimeline(cleanSyncedLines, calibratedTime, totalDur);

      if (timeline.activeIndex !== activeLineIdxRef.current) {
        activeLineIdxRef.current = timeline.activeIndex;
        setActiveLineIdx(timeline.activeIndex);
        resetWordSpans();
      }

      const nextIsGap = timeline.mode !== 'line';
      if (nextIsGap !== isLineGapRef.current) {
        isLineGapRef.current = nextIsGap;
        setIsLineGap(nextIsGap);
      }

      const meta =
        timeline.activeIndex >= 0 ? wordMetaPerLine[timeline.activeIndex] : undefined;
      if (meta && meta.hasEnhancedTimestamps && meta.words.length > 0 && timeline.mode === 'line') {
        const spans = activeWordSpansRef.current;
        const wordCount = meta.words.length;
        for (let wPos = 0; wPos < wordCount; wPos++) {
          const span = spans[wPos];
          if (!span) continue;
          const wordProg = computeExactEnhancedWordProgress(meta.words[wPos], calibratedTime);
          span.style.color = wordProg >= 0.08 ? '#FFFFFF' : 'rgba(255,255,255,0.45)';
        }
      }
    };

    syncSweepRef.current = runFrame;
    const tick = () => {
      if (document.hidden || !isPlaying || !expanded) {
        rafId = 0;
        return;
      }
      runFrame();
      rafId = requestAnimationFrame(tick);
    };
    const handleVisibility = () => {
      if (document.hidden || !isPlaying || !expanded) {
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else if (!rafId) {
        rafId = requestAnimationFrame(tick);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    if (!document.hidden && isPlaying && expanded) {
      rafId = requestAnimationFrame(tick);
    } else {
      runFrame();
    }
    return () => {
      syncSweepRef.current = null;
      document.removeEventListener('visibilitychange', handleVisibility);
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [
    expanded,
    isPlaying,
    canDisplayLyrics,
    currentTrack,
    cleanSyncedLines,
    wordMetaPerLine,
    trackDuration,
  ]);

  useLayoutEffect(() => {
    if (!expanded) return;
    syncSweepRef.current?.();
  }, [expanded, activeLineIdx, isLineGap, cleanSyncedLines]);

  useLayoutEffect(() => {
    if (expanded || !currentTrack) return;
    const el = compactPillRef.current;
    if (!el) return;

    const pushBounds = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width >= 120 && rect.height >= 26) {
        const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
        syncNativeIslandBounds({
          x: rect.left,
          y: rect.top,
          width: rect.width,
          height: rect.height,
          topPx: Math.round(rect.top * dpr),
          widthPx: Math.round(rect.width * dpr),
          heightPx: Math.round(rect.height * dpr),
        });
      }
    };

    pushBounds();
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => pushBounds());
      ro.observe(el);
    }
    return () => {
      ro?.disconnect();
    };
  }, [expanded, isCompact, currentTrack?.id]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const targetEl = e.target as HTMLElement | null;
    const startedOnButton = Boolean(targetEl?.closest('button'));

    if (expanded) {
      resetExpandedAutoCollapseTimer();
    }

    if (startedOnButton && expanded) {
      return;
    }

    const now = performance.now();
    pointerStateRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lastY: e.clientY,
      lastTime: now,
      vy: 0,
      moved: false,
      startedOnButton,
    };

    if (!expanded && shrinkTimerRef.current !== null) {
      window.clearTimeout(shrinkTimerRef.current);
      shrinkTimerRef.current = null;
    }
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore if capture unavailable
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = pointerStateRef.current;
    if (!st.active || st.pointerId !== e.pointerId) return;

    const dy = e.clientY - st.startY;
    const dx = e.clientX - st.startX;
    const now = performance.now();
    const dt = Math.max(8, now - st.lastTime);
    st.vy = (e.clientY - st.lastY) / dt;
    st.lastY = e.clientY;
    st.lastTime = now;

    if (!st.moved && Math.hypot(dx, dy) >= 8) {
      st.moved = true;
      setIsDragging(true);
    }

    if (st.moved) {
      const clampedDy = Math.max(-72, Math.min(18, dy));
      setDragOffsetY(clampedDy);
      setDismissPreview(shouldDismissCapsuleOnSwipe(dy, st.vy, 'top-center'));
    }
  };

  const finishPointerInteraction = (
    e: React.PointerEvent<HTMLDivElement>,
    cancelled = false
  ) => {
    const st = pointerStateRef.current;
    if (!st.active || st.pointerId !== e.pointerId) return;
    st.active = false;

    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }

    const dy = e.clientY - st.startY;
    const wasMoved = st.moved;
    const vy = st.vy;

    setIsDragging(false);
    setDragOffsetY(0);
    setDismissPreview(false);

    if (cancelled) {
      if (expanded) resetExpandedAutoCollapseTimer();
      else scheduleAutoShrink();
      return;
    }

    if (!wasMoved) {
      if (!expanded) {
        setIsCompact(false);
        setExpanded(true);
      } else {
        resetExpandedAutoCollapseTimer();
      }
      return;
    }

    if (shouldDismissCapsuleOnSwipe(dy, vy, 'top-center')) {
      if (expanded) {
        setExpanded(false);
      } else if (onDismissTemporary) {
        onDismissTemporary();
      }
      return;
    }

    if (expanded) {
      resetExpandedAutoCollapseTimer();
    } else {
      wakeAndResetShrinkTimer();
    }
  };

  const primaryLineIndex =
    activeLineIdx >= 0
      ? isLineGap
        ? Math.min(cleanSyncedLines.length - 1, activeLineIdx + 1)
        : activeLineIdx
      : 0;
  const secondaryLineIndex =
    cleanSyncedLines.length > primaryLineIndex + 1 ? primaryLineIndex + 1 : -1;

  const primaryLine =
    cleanSyncedLines.length > 0 ? cleanSyncedLines[primaryLineIndex] : undefined;
  const secondaryLine =
    secondaryLineIndex >= 0 ? cleanSyncedLines[secondaryLineIndex] : undefined;
  const primaryMeta =
    cleanSyncedLines.length > 0 ? wordMetaPerLine[primaryLineIndex] : undefined;

  const hasLiveLyricPreview =
    Boolean(showActiveLyrics) &&
    canDisplayLyrics &&
    Boolean(cleanFallbackLyric.trim()) &&
    Boolean(currentTrack) &&
    !twsBannerActive;

  const activeDeviceSummary = deviceStatus.twsConnected
    ? `${deviceStatus.deviceLabel || 'TWS Terhubung'} · 8D Ready`
    : 'Speaker Perangkat';

  if (!currentTrack) {
    return null;
  }

  return (
    <>
      {expanded && (
        <button
          type="button"
          aria-label="Ketuk area luar untuk menutup Dynamic Island"
          onClick={() => setExpanded(false)}
          className="fixed inset-0 z-[45] bg-black/50 cursor-default"
        />
      )}

      <div className="fixed top-[6px] left-1/2 -translate-x-1/2 z-50 flex justify-center w-[calc(100vw-24px)] max-w-[392px] pointer-events-none">
        <div
          ref={!expanded ? compactPillRef : undefined}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={(e) => finishPointerInteraction(e, false)}
          onPointerCancel={(e) => finishPointerInteraction(e, true)}
          style={{
            transformOrigin: 'top center',
            backgroundColor: expanded ? '#0B0B0F' : '#000000',
            transform: isDragging
              ? `translate3d(0px, ${dragOffsetY}px, 0) scale(${dismissPreview ? 0.94 : 1.01})`
              : 'translate3d(0px, 0px, 0) scale(1)',
            opacity: dismissPreview ? 0.55 : 1,
            touchAction: 'none',
            borderColor: expanded ? 'var(--accent-border)' : 'rgba(255, 255, 255, 0.14)',
          }}
          className={`pointer-events-auto border overflow-hidden select-none ${
            isDragging || expanded ? 'will-change-transform' : ''
          } transition-[transform,opacity,border-color] duration-240 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            expanded
              ? 'w-full rounded-[28px] p-4'
              : isCompact
              ? 'w-[176px] h-[34px] rounded-[17px] px-2 flex items-center cursor-pointer'
              : hasLiveLyricPreview
              ? 'w-fit max-w-[290px] sm:max-w-[330px] rounded-[22px] px-3 py-1.5 cursor-pointer'
              : 'w-[176px] h-[34px] rounded-[17px] px-2 flex items-center cursor-pointer'
          }`}
        >
          {!expanded ? (
            isCompact || !hasLiveLyricPreview ? (
              <div
                role="button"
                tabIndex={0}
                aria-label="Perluas Dynamic Island Soundway"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setIsCompact(false);
                    setExpanded(true);
                  }
                }}
                className="flex items-center justify-between w-full min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 rounded-full"
              >
                <span
                  className="w-[22px] h-[22px] rounded-full overflow-hidden shrink-0 ring-1 ring-white/20 animate-slow-spin"
                  style={{
                    animationPlayState: isPlaying && !isLoading ? 'running' : 'paused',
                  }}
                >
                  <TrackArtwork
                    src={currentTrack.artworkUrl}
                    alt={currentTrack.title}
                    className="w-full h-full"
                    iconSize={11}
                  />
                </span>

                <div className="min-w-0 flex-1 overflow-hidden mx-2">
                  <p
                    className={`text-[12px] font-semibold text-[#F4F4F5] tracking-[-0.02em] whitespace-nowrap ${
                      currentTrack.title.length > 14 ? 'soundway-marquee' : 'truncate'
                    }`}
                  >
                    {currentTrack.title}
                  </p>
                </div>

                <div className="w-[18px] flex items-center justify-end shrink-0">
                  {hasPlaybackError ? (
                    <RotateCw size={12} strokeWidth={2.2} className="text-[#F4F4F5] shrink-0" />
                  ) : isLoading ? (
                    <span className="flex items-center gap-0.5 shrink-0" aria-hidden="true">
                      <span
                        className="w-1 h-1 rounded-full bg-white/85 micro-wave-dot"
                        style={{ animationDelay: '0ms' }}
                      />
                      <span
                        className="w-1 h-1 rounded-full bg-white/85 micro-wave-dot"
                        style={{ animationDelay: '150ms' }}
                      />
                      <span
                        className="w-1 h-1 rounded-full bg-white/85 micro-wave-dot"
                        style={{ animationDelay: '300ms' }}
                      />
                    </span>
                  ) : (
                    <FluidSpectrumWaveform
                      isPlaying={isPlaying}
                      isLoading={isLoading}
                      effect={effect}
                      barCount={3}
                    />
                  )}
                </div>
              </div>
            ) : (
              <div
                role="button"
                tabIndex={0}
                aria-label="Buka panggung lirik live Dynamic Island Soundway"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setExpanded(true);
                  }
                }}
                className="flex items-center justify-center gap-2.5 text-left min-h-[24px] max-w-full min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 rounded-full"
              >
                {dismissPreview ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#F4F4F5] whitespace-nowrap px-1">
                    <ChevronUp size={14} className="shrink-0" aria-hidden="true" />
                    <span>Lepas untuk sembunyikan</span>
                  </span>
                ) : (
                  <div className="flex items-center justify-center gap-2.5 min-w-0 flex-1">
                    <span
                      className="w-5 h-5 rounded-full overflow-hidden shrink-0 ring-1 ring-white/20 animate-slow-spin"
                      style={{
                        animationPlayState: isPlaying && !isLoading ? 'running' : 'paused',
                      }}
                    >
                      <TrackArtwork
                        src={currentTrack.artworkUrl}
                        alt={currentTrack.title}
                        className="w-full h-full"
                        iconSize={11}
                      />
                    </span>

                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-[#F4F4F5] tracking-[-0.02em] whitespace-nowrap truncate max-w-[140px]">
                        {currentTrack.title}
                      </p>
                      {twsBannerActive ? (
                        <p className="text-[11px] text-[#D4D4D8] truncate max-w-[180px] leading-tight mt-0.5 flex items-center gap-1">
                          <Headphones size={10} className="shrink-0" aria-hidden="true" />
                          <span className="truncate">
                            {deviceStatus.deviceLabel}
                            {deviceStatus.eightDActive ? ' · 8D Ready' : ' Terhubung'}
                          </span>
                        </p>
                      ) : (
                        hasLiveLyricPreview && (
                          <p className="text-[11px] text-[#D4D4D8] truncate max-w-[215px] sm:max-w-[245px] leading-tight mt-0.5">
                            {collapsedWordTokens ? (
                              (() => {
                                let wSlot = 0;
                                return collapsedWordTokens.map((tok, i) => {
                                  if (!tok.trim()) return <span key={i}>{tok}</span>;
                                  const isActiveW = wSlot === liveCollapsedActiveWordIdx;
                                  const isSungW = wSlot < liveCollapsedActiveWordIdx;
                                  wSlot++;
                                  return (
                                    <span
                                      key={i}
                                      className={
                                        isActiveW
                                          ? 'text-white font-semibold'
                                          : isSungW
                                          ? 'text-white/85'
                                          : 'text-white/45'
                                      }
                                    >
                                      {tok}
                                    </span>
                                  );
                                });
                              })()
                            ) : (
                              cleanFallbackLyric
                            )}
                          </p>
                        )
                      )}
                    </div>

                    {hasPlaybackError ? (
                      <RotateCw size={14} strokeWidth={2.2} className="text-[#F4F4F5] shrink-0 mr-1" />
                    ) : isLoading ? (
                      <span className="flex items-center gap-1 pr-0.5 shrink-0" aria-hidden="true">
                        <span
                          className="w-1 h-1 rounded-full bg-white/85 micro-wave-dot"
                          style={{ animationDelay: '0ms' }}
                        />
                        <span
                          className="w-1 h-1 rounded-full bg-white/85 micro-wave-dot"
                          style={{ animationDelay: '150ms' }}
                        />
                        <span
                          className="w-1 h-1 rounded-full bg-white/85 micro-wave-dot"
                          style={{ animationDelay: '300ms' }}
                        />
                      </span>
                    ) : (
                      <FluidSpectrumWaveform
                        isPlaying={isPlaying}
                        isLoading={isLoading}
                        effect={effect}
                        barCount={5}
                      />
                    )}
                  </div>
                )}
              </div>
            )
          ) : (
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={currentTrack?.id || 'idle_expanded'}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                className="space-y-3"
              >
                <div className="flex items-center justify-between gap-3 min-w-0">
                  <div className="flex items-center gap-2.5 flex-1 min-w-0">
                    <div
                      className={`w-10 h-10 rounded-full overflow-hidden shrink-0 ring-1 ring-white/20 ${
                        currentTrack ? 'animate-slow-spin' : ''
                      }`}
                      style={{
                        animationPlayState:
                          currentTrack && isPlaying && !isLoading ? 'running' : 'paused',
                      }}
                    >
                      <TrackArtwork
                        src={currentTrack?.artworkUrl}
                        alt={currentTrack?.title || 'Soundway'}
                        className="w-full h-full"
                        iconSize={16}
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold tracking-[-0.02em] text-[#F4F4F5] truncate leading-tight">
                        {currentTrack ? currentTrack.title : 'Soundway'}
                      </p>
                      <p className="text-xs text-[#A1A1AA] truncate mt-0.5 leading-tight">
                        {currentTrack
                          ? currentTrack.artist
                          : deviceStatus.twsConnected
                          ? `${deviceStatus.deviceLabel} · 8D Ready`
                          : 'Pilih lagu untuk mulai memutar'}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center shrink-0 pl-1">
                    <FluidSpectrumWaveform
                      isPlaying={isPlaying && Boolean(currentTrack)}
                      isLoading={isLoading}
                      effect={effect}
                      barCount={5}
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 bg-[#121216] border border-white/[0.08] rounded-2xl px-3 py-2">
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <Headphones
                      size={13}
                      className={
                        deviceStatus.twsConnected
                          ? 'text-[#F4F4F5] shrink-0'
                          : 'text-[#A1A1AA] shrink-0'
                      }
                      aria-hidden="true"
                    />
                    <span className="text-[11px] font-medium text-[#E4E4E7] truncate">
                      {activeDeviceSummary}
                    </span>
                    {deviceStatus.twsConnected && (
                      <button
                        type="button"
                        onClick={() => {
                          resetExpandedAutoCollapseTimer();
                          onToggleEightD();
                        }}
                        aria-pressed={deviceStatus.eightDActive}
                        aria-label={deviceStatus.eightDActive ? 'Matikan 8D Audio' : 'Nyalakan 8D Audio'}
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold transition-colors shrink-0 inline-flex items-center gap-1 ${
                          deviceStatus.eightDActive
                            ? 'bg-[#F4F4F5] text-[#000000]'
                            : 'bg-[#1A1A22] text-[#D4D4D8] border border-white/[0.08]'
                        }`}
                      >
                        {deviceStatus.eightDActive ? '8D ON' : '8D Ready'}
                      </button>
                    )}
                  </div>

                  {currentTrack && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          resetExpandedAutoCollapseTimer();
                          if (hasPlaybackError && onRetry) {
                            onRetry();
                          } else {
                            onTogglePlay();
                          }
                        }}
                        aria-label={
                          hasPlaybackError
                            ? 'Coba lagi putar lagu'
                            : isPlaying
                            ? 'Jeda lagu'
                            : 'Putar lagu'
                        }
                        className="w-8 h-8 rounded-full bg-[#F4F4F5] text-[#000000] flex items-center justify-center active:scale-95 transition-transform"
                      >
                        {hasPlaybackError ? (
                          <RotateCw size={14} strokeWidth={2.2} />
                        ) : isLoading ? (
                          <span className="flex items-center justify-center gap-0.5" aria-hidden="true">
                            <span
                              className="w-1 h-1 rounded-full bg-[#000000] micro-wave-dot"
                              style={{ animationDelay: '0ms' }}
                            />
                            <span
                              className="w-1 h-1 rounded-full bg-[#000000] micro-wave-dot"
                              style={{ animationDelay: '150ms' }}
                            />
                            <span
                              className="w-1 h-1 rounded-full bg-[#000000] micro-wave-dot"
                              style={{ animationDelay: '300ms' }}
                            />
                          </span>
                        ) : isPlaying ? (
                          <Pause size={14} />
                        ) : (
                          <Play size={14} className="ml-0.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          resetExpandedAutoCollapseTimer();
                          onNext();
                        }}
                        aria-label="Lagu berikutnya"
                        className="w-8 h-8 rounded-full bg-[#1A1A22] border border-white/[0.08] text-[#F4F4F5] flex items-center justify-center active:scale-95 transition-transform"
                      >
                        <SkipForward size={14} />
                      </button>
                    </div>
                  )}
                </div>

                <div
                  aria-live="polite"
                  className="rounded-2xl bg-[#121216] border border-white/[0.08] px-3.5 py-2.5 min-h-[60px] flex flex-col justify-center gap-1"
                >
                  {hasPlaybackError && playbackError ? (
                    <div className="flex flex-col justify-center gap-0.5">
                      <p className="text-xs font-medium text-[#E4E4E7] leading-snug">
                        Gagal memuat · Coba Lagi
                      </p>
                      <p className="text-[11px] text-white/45 leading-snug truncate">
                        {playbackError.code}
                      </p>
                    </div>
                  ) : currentTrack && isLoading ? (
                    <div className="flex flex-col justify-center gap-0.5">
                      <p className="text-xs font-medium text-white/85 leading-snug">
                        Menyiapkan audio...
                      </p>
                      <p className="text-[11px] text-white/45 leading-snug truncate">
                        {currentTrack.artist}
                      </p>
                    </div>
                  ) : currentTrack && (!isPlaying || !hasPlaybackAdvanced) ? (
                    <div className="flex flex-col justify-center gap-0.5">
                      <p className="text-xs font-medium text-white/80 leading-snug truncate">
                        {currentTrack.artist}
                      </p>
                      <p className="text-[11px] text-white/40 leading-snug">
                        Ketuk Putar untuk melanjutkan
                      </p>
                    </div>
                  ) : canDisplayLyrics && currentTrack && primaryLine ? (
                    <>
                      <div
                        className={`text-[13.5px] font-semibold leading-snug transition-[transform,opacity] duration-240 ${
                          isLineGap ? 'text-white/55 scale-[0.99]' : 'text-white scale-100'
                        }`}
                      >
                        {primaryMeta && primaryMeta.words.length > 0 ? (
                          (() => {
                            let wSlot = 0;
                            return (
                              <span>
                                {primaryMeta.tokens.map((tok, tIdx) => {
                                  if (tok.trim().length === 0) {
                                    return <span key={tIdx}>{tok}</span>;
                                  }
                                  const wIdx = wSlot++;
                                  return (
                                    <span
                                      key={`${primaryLineIndex}_${tIdx}`}
                                      ref={(el) => {
                                        activeWordSpansRef.current[wIdx] = el;
                                      }}
                                      className="inline-block transition-colors duration-100"
                                      style={{
                                        color: isLineGap
                                          ? 'rgba(255,255,255,0.55)'
                                          : primaryMeta.hasEnhancedTimestamps
                                          ? 'rgba(255,255,255,0.45)'
                                          : '#FFFFFF',
                                      }}
                                    >
                                      {tok}
                                    </span>
                                  );
                                })}
                              </span>
                            );
                          })()
                        ) : (
                          <span className={isLineGap ? 'text-white/55' : 'text-white'}>
                            {primaryLine.text}
                          </span>
                        )}
                      </div>

                      {secondaryLine ? (
                        <p className="text-xs text-white/45 leading-snug truncate">
                          {secondaryLine.text}
                        </p>
                      ) : (
                        <p className="text-[11px] text-white/35 leading-snug truncate">
                          {isLineGap ? 'Menunggu bait berikutnya...' : 'Live Lyrics'}
                        </p>
                      )}
                    </>
                  ) : canDisplayLyrics && currentTrack && cleanFallbackLyric ? (
                    <p className="text-[13.5px] font-semibold text-white leading-snug line-clamp-2">
                      {cleanFallbackLyric}
                    </p>
                  ) : (
                    <div className="flex flex-col justify-center gap-0.5">
                      <p className="text-xs font-medium text-white/75 leading-snug">
                        {currentTrack
                          ? 'Lirik belum tersedia untuk lagu ini'
                          : 'Ketuk lagu untuk menampilkan lirik live'}
                      </p>
                      <p className="text-[11px] text-white/40 leading-snug">
                        Geser ke atas atau ketuk luar untuk memperkecil
                      </p>
                    </div>
                  )}
                </div>
              </motion.div>
            </AnimatePresence>
          )}
        </div>
      </div>
    </>
  );
});
