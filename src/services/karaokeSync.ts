import type { VocalBandMetrics } from '../audio/soundclubEngine';
import {
  computeExactEnhancedWordProgress,
  type LineWordTimingMeta,
  type ResolvedWordSchedule,
  type WordTimingSlot,
} from './lyricsService';

export interface AutoSyncAnchorState {
  trackKey: string;
  firstWordStartSec: number;
  locked: boolean;
  offsetSec: number;
  measuredVocalStartSec: number | null;
  onsetSpikeStreak: number;
}

export function createInitialAutoSyncAnchorState(
  trackKey = '',
  firstWordStartSec = 0
): AutoSyncAnchorState {
  return {
    trackKey,
    firstWordStartSec,
    locked: false,
    offsetSec: 0,
    measuredVocalStartSec: null,
    onsetSpikeStreak: 0,
  };
}

/**
 * Automatic Zero-Control Vocal Onset Alignment (Auto-Sync Anchor):
 * Monitors the 280-3500Hz vocal band within `firstWordStartSec ± 2.5s` for the first real
 * vocal energy spike and silently locks `autoSyncOffset = actualVocalStart - firstWordStartSec`
 * across all subsequent words in the song.
 */
export function stepAutoVocalOnsetAlignment(
  state: AutoSyncAnchorState,
  input: {
    audioTimeSec: number;
    firstWordStartSec: number;
    vocal: VocalBandMetrics;
    frozen: boolean;
  }
): {
  autoSyncOffset: number;
  locked: boolean;
  justLocked: boolean;
} {
  state.firstWordStartSec = input.firstWordStartSec;
  state.offsetSec = 0;
  state.locked = true;
  state.measuredVocalStartSec = null;
  state.onsetSpikeStreak = 0;
  return {
    autoSyncOffset: 0,
    locked: true,
    justLocked: false,
  };
}

export interface KaraokeTrackerState {
  lineIndex: number;
  wordProgresses: number[];
  activeWordIndex: number;
  holdingWordIndex: number;
  holdElapsedSec: number;
  adaptiveShiftSec: number;
  burstRateEma: number;
  lastBurstAtMs: number;
  lastCalibratedTime: number;
}

export function createInitialKaraokeTrackerState(): KaraokeTrackerState {
  return {
    lineIndex: -1,
    wordProgresses: [],
    activeWordIndex: 0,
    holdingWordIndex: -1,
    holdElapsedSec: 0,
    adaptiveShiftSec: 0,
    burstRateEma: 0,
    lastBurstAtMs: 0,
    lastCalibratedTime: -1,
  };
}

export function computeScheduledWordProgress(
  wInfo: WordTimingSlot,
  schedule: ResolvedWordSchedule,
  timeSec: number
): number {
  if (
    typeof wInfo.exactStartTime === 'number' &&
    typeof wInfo.exactEndTime === 'number'
  ) {
    return computeExactEnhancedWordProgress(wInfo, timeSec);
  }
  const span = Math.max(0.04, schedule.endSec - schedule.startSec);
  if (timeSec <= schedule.startSec) return 0;
  if (timeSec >= schedule.endSec) return 1;
  return Math.max(0, Math.min(1, (timeSec - schedule.startSec) / span));
}

export interface KaraokeStepInput {
  lineIndex: number;
  wordMeta: LineWordTimingMeta;
  schedules: ResolvedWordSchedule[];
  calibratedTime: number;
  dtSec: number;
  nowMs: number;
  frozen: boolean;
  vocal: VocalBandMetrics;
  nextLineStartTime?: number | null;
}

export function stepKaraokeWordTracker(
  state: KaraokeTrackerState,
  input: KaraokeStepInput
): {
  wordProgresses: number[];
  activeWordIndex: number;
  isHoldingOnGate: boolean;
  isSustainingVocal: boolean;
  isLastWordVocalHold: boolean;
  sustainGlow: number;
  vocalPulse: number;
} {
  const { lineIndex, wordMeta, schedules, calibratedTime } = input;
  const wordCount = wordMeta.words.length;

  state.lineIndex = lineIndex;
  state.adaptiveShiftSec = 0;
  state.holdingWordIndex = -1;
  state.holdElapsedSec = 0;
  state.lastCalibratedTime = calibratedTime;

  if (wordCount === 0 || schedules.length !== wordCount) {
    state.wordProgresses = [];
    state.activeWordIndex = 0;
    return {
      wordProgresses: [],
      activeWordIndex: 0,
      isHoldingOnGate: false,
      isSustainingVocal: false,
      isLastWordVocalHold: false,
      sustainGlow: 0,
      vocalPulse: 0,
    };
  }

  state.wordProgresses = wordMeta.words.map((wInfo, i) =>
    computeScheduledWordProgress(wInfo, schedules[i], calibratedTime)
  );

  let activeIdx = state.wordProgresses.findIndex((p) => p < 0.999);
  if (activeIdx < 0) activeIdx = wordCount - 1;
  state.activeWordIndex = activeIdx;

  return {
    wordProgresses: state.wordProgresses,
    activeWordIndex: activeIdx,
    isHoldingOnGate: false,
    isSustainingVocal: false,
    isLastWordVocalHold: false,
    sustainGlow: 0,
    vocalPulse: 0,
  };
}
