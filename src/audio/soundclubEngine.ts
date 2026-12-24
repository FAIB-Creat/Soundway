import { Capacitor } from '@capacitor/core';
import Hls from 'hls.js';
import type { AudioDeviceStatus, SoundEffectMode, Track } from '../types/music';
import {
  type LyricBoundaryTimes,
} from '../services/lyricsService';
import { reinforceActiveMediaSession } from '../services/mediaSessionService';
import {
  getNativeTakeoverSnapshot,
  isNativeAndroidPlatform,
  markUserToggleAction,
  pauseNativeStream,
  playNativeStream,
  publishPlaybackProgress,
  registerNativePlaybackStateListener,
  resumeNativeStream,
  seekNativeStream,
  setNativePlaybackSpeed,
  setNativeVolume,
  stopNativePlaybackImmediateForSwitch,
  syncRemotePlayPauseToFallbackHtml5,
  unlockNativeFailoverHtmlAudio,
  updateNativeCandidateUrls,
  type NativePlaybackStateEvent,
} from '../services/nativePlaybackBridge';
import {
  evictStreamCacheUrl,
  inferAudioProviderFromUrl,
  resolveBackupCandidateUrlsAsync,
} from '../services/audioResolver';
import {
  computeSmartHookWindow,
  computeTempoMatchPlaybackRate,
  detectAudioOutputFromDevices,
  estimateTrackBpm,
  getPlaybackRateForEffect,
  type DetectedAudioOutputState,
} from '../utils/musicHelpers';

function isPreviewAudioUrl(url: string): boolean {
  if (!url) return false;
  const lower = url.toLowerCase();
  return (
    lower.includes('itunes.apple.com') ||
    lower.includes('audio-ssl.itunes.apple.com') ||
    lower.includes('dzcdn.net') ||
    lower.includes('cdnt-preview') ||
    lower.includes('cdns-preview')
  );
}

function isHlsStreamUrl(url: string): boolean {
  if (!url) return false;
  let target = url;
  if (target.includes('/api/audio-proxy') && target.includes('url=')) {
    try {
      const idx = target.indexOf('url=');
      const rawParam = target.slice(idx + 4).split('&')[0];
      target = decodeURIComponent(rawParam);
    } catch {
      // keep raw url
    }
  }
  const lower = target.toLowerCase();
  return (
    lower.includes('.m3u8') ||
    lower.includes('manifest/hls') ||
    lower.includes('hls_playlist') ||
    lower.includes('/stream/hls') ||
    lower.includes('media-streaming.soundcloud.cloud') ||
    (lower.includes('sndcdn.com') && lower.includes('hls'))
  );
}

function isAppleIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return (
    /iPad|iPhone|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1)
  );
}

const STORAGE_8D_KEY = 'soundway_8d_enabled';
const STORAGE_VOLUME_KEY = 'soundway_volume';
const STORAGE_NIGHT_COMFORT_KEY = 'soundway_night_comfort';
const STORAGE_AUTO_SKIP_KEY = 'soundway_auto_skip';
const AUTO_CROSSFADE_MS = 1500;
export const AUTO_CROSSFADE_IN_MS = 1200;
export const AUTO_CROSSFADE_LEAD_SEC = 1.5;
export const OUTRO_END_ADVANCE_SEC = 0.8;
export const AUTO_DJ_MIX_CROSSFADE_MS = 4000;
export const BACKGROUND_KEEP_ALIVE_INTERVAL_MS = 2000;
const MANUAL_MICRO_FADEOUT_MS = 180;
const MANUAL_ATTACK_FADEIN_MS = 250;
const DEFAULT_MASTER_VOLUME = 0.8;

const LEGACY_ENGINE_KEY_MAP: Record<string, string> = {
  [STORAGE_8D_KEY]: 'soundclub_8d_enabled',
  [STORAGE_VOLUME_KEY]: 'soundclub_master_volume',
  [STORAGE_NIGHT_COMFORT_KEY]: 'soundclub_night_comfort',
  [STORAGE_AUTO_SKIP_KEY]: 'soundclub_auto_skip',
};

function readStoredVolume(): number {
  if (typeof window === 'undefined') return DEFAULT_MASTER_VOLUME;
  try {
    let rawStr = localStorage.getItem(STORAGE_VOLUME_KEY);
    if (rawStr === null) {
      const legacySoundway = localStorage.getItem('soundway_master_volume');
      const legacyOld = localStorage.getItem(LEGACY_ENGINE_KEY_MAP[STORAGE_VOLUME_KEY]);
      const migrated = legacySoundway ?? legacyOld;
      if (migrated !== null) {
        localStorage.setItem(STORAGE_VOLUME_KEY, migrated);
        rawStr = migrated;
      }
    }
    if (rawStr !== null) {
      const raw = Number(rawStr);
      if (Number.isFinite(raw) && raw >= 0 && raw <= 1) return raw;
    }
  } catch {
    // ignore
  }
  return DEFAULT_MASTER_VOLUME;
}

function readStoredFlag(key: string, fallback: boolean): boolean {
  if (typeof window === 'undefined') return fallback;
  try {
    let val = localStorage.getItem(key);
    if (val === null && LEGACY_ENGINE_KEY_MAP[key]) {
      const legacy = localStorage.getItem(LEGACY_ENGINE_KEY_MAP[key]);
      if (legacy !== null) {
        localStorage.setItem(key, legacy);
        val = legacy;
      }
    }
    if (val === 'true') return true;
    if (val === 'false') return false;
  } catch {
    // ignore
  }
  return fallback;
}

export const EIGHT_D_ORBIT_HZ = 0.065; // ~15.38s per full revolution (14-16s anti-dizziness range)
export const EIGHT_D_MAX_PAN = 0.65; // Max 65% panning width -> guarantees >= 35% cross-ear bleed
export const EIGHT_D_BYPASS_FADE_SEC = 0.4; // 400ms zero-pop crossfade
export const EIGHT_D_FRONT_LP_HZ = 14000;
export const EIGHT_D_BACK_LP_HZ = 5500;
export const EIGHT_D_BACK_ATTENUATION = 0.12; // -12% volume behind head
export const EIGHT_D_ORBIT_BASE_GAIN = 0.54;
export const EIGHT_D_CROSS_BLEED_GAIN = 0.22;
export const EIGHT_D_VOCAL_ANCHOR_GAIN = 0.45;
export const EIGHT_D_REVERB_WET_GAIN = 0.18;
export const EIGHT_D_REVERB_HIGHCUT_HZ = 4500;
export const EIGHT_D_WARM_LOWSHELF_HZ = 90;
export const EIGHT_D_WARM_LOWSHELF_DB = 2.5;

export interface Spatial8DOrbitState {
  pan: number;
  backFactor: number;
  airLowpassHz: number;
  orbitGainScale: number;
  orbitGain: number;
}

export function computeSpatial8DOrbitState(phaseRad: number): Spatial8DOrbitState {
  const rawPan = Math.sin(phaseRad) * EIGHT_D_MAX_PAN;
  const pan = Math.max(-EIGHT_D_MAX_PAN, Math.min(EIGHT_D_MAX_PAN, rawPan));
  // phase = 0 -> front (cos = 1 -> backFactor = 0); phase = PI -> back (cos = -1 -> backFactor = 1)
  const backFactor = Math.max(0, Math.min(1, (1 - Math.cos(phaseRad)) * 0.5));
  const airLowpassHz =
    EIGHT_D_FRONT_LP_HZ - backFactor * (EIGHT_D_FRONT_LP_HZ - EIGHT_D_BACK_LP_HZ);
  const orbitGainScale = 1 - backFactor * EIGHT_D_BACK_ATTENUATION;
  return {
    pan,
    backFactor,
    airLowpassHz,
    orbitGainScale,
    orbitGain: EIGHT_D_ORBIT_BASE_GAIN * orbitGainScale,
  };
}

export const INTRO_LRC_THRESHOLD_SEC = 6;
export const INTRO_LEAD_IN_SEC = 2.0;
export const INTRO_RMS_SILENCE_THRESHOLD = 0.015;
export const INTRO_VOCAL_ENERGY_THRESHOLD = 0.06;
export const INTRO_SILENCE_MIN_MS = 650;
export const INTRO_SCAN_MAX_SEC = 10;
export const INTRO_STEP_ADVANCE_SEC = 1.5;

export const OUTRO_MIN_ELAPSED_SEC = 15;
export const OUTRO_REMAINING_TRIGGER_SEC = OUTRO_END_ADVANCE_SEC;

export interface IntroSilenceStepInput {
  currentTime: number;
  duration: number;
  rms: number;
  vocalEnergy?: number;
  hasLiveSpectrum?: boolean;
  hasSignalObservation: boolean;
  introSilenceMs: number;
  dtMs: number;
  introHandled: boolean;
  musicDetected: boolean;
  cooldownActive: boolean;
}

export interface IntroSilenceStepResult {
  musicDetected: boolean;
  nextSilenceMs: number;
  shouldAdvance: boolean;
  seekTarget: number | null;
}

export function evaluateIntroSilenceStep(
  input: IntroSilenceStepInput
): IntroSilenceStepResult {
  if (input.introHandled || input.musicDetected || input.currentTime >= INTRO_SCAN_MAX_SEC) {
    return {
      musicDetected: input.musicDetected,
      nextSilenceMs: 0,
      shouldAdvance: false,
      seekTarget: null,
    };
  }
  if (!input.hasSignalObservation) {
    return {
      musicDetected: false,
      nextSilenceMs: 0,
      shouldAdvance: false,
      seekTarget: null,
    };
  }

  const hasClearMusicOrVocal =
    input.hasLiveSpectrum && typeof input.vocalEnergy === 'number'
      ? input.rms >= INTRO_RMS_SILENCE_THRESHOLD &&
        (input.vocalEnergy >= INTRO_VOCAL_ENERGY_THRESHOLD || input.rms >= 0.14)
      : input.rms >= INTRO_RMS_SILENCE_THRESHOLD;

  if (hasClearMusicOrVocal) {
    return {
      musicDetected: true,
      nextSilenceMs: 0,
      shouldAdvance: false,
      seekTarget: null,
    };
  }

  const nextSilenceMs = input.introSilenceMs + Math.max(0, input.dtMs);
  if (nextSilenceMs >= INTRO_SILENCE_MIN_MS && !input.cooldownActive) {
    const maxAllowed =
      input.duration > 20
        ? Math.min(INTRO_SCAN_MAX_SEC, input.duration - 10)
        : INTRO_SCAN_MAX_SEC;
    const seekTarget = Math.min(maxAllowed, input.currentTime + INTRO_STEP_ADVANCE_SEC);
    if (seekTarget > input.currentTime + 0.2) {
      return {
        musicDetected: false,
        nextSilenceMs: 0,
        shouldAdvance: true,
        seekTarget,
      };
    }
  }

  return {
    musicDetected: false,
    nextSilenceMs,
    shouldAdvance: false,
    seekTarget: null,
  };
}

export interface OutroMonitorInput {
  currentTime: number;
  duration: number;
  officialDuration?: number;
  lastLyricTime?: number;
  rms: number;
  hasSignalObservation: boolean;
  outroSilenceMs: number;
  dtMs: number;
  alreadyTriggered: boolean;
  triggerLeadSec?: number;
}

export interface OutroMonitorDecision {
  inOutroWindow: boolean;
  nextSilenceMs: number;
  shouldTrigger: boolean;
  reason: 'none' | 'remaining_time';
}

export function evaluateOutroCrossfadeTrigger(
  input: OutroMonitorInput
): OutroMonitorDecision {
  const actualDuration = input.duration;
  const triggerLead =
    typeof input.triggerLeadSec === 'number' &&
    Number.isFinite(input.triggerLeadSec) &&
    input.triggerLeadSec > 0
      ? input.triggerLeadSec
      : OUTRO_END_ADVANCE_SEC;

  // Strictly wait until the audio file truly reaches its final <= 0.8s (after >15s played).
  // Never cut early based on lyric completion, quiet outro RMS silence, or metadata caps.
  if (
    input.alreadyTriggered ||
    !Number.isFinite(actualDuration) ||
    actualDuration <= OUTRO_MIN_ELAPSED_SEC ||
    input.currentTime <= OUTRO_MIN_ELAPSED_SEC
  ) {
    return {
      inOutroWindow: false,
      nextSilenceMs: 0,
      shouldTrigger: false,
      reason: 'none',
    };
  }

  const remaining = Math.max(0, actualDuration - input.currentTime);
  if (remaining <= triggerLead) {
    return {
      inOutroWindow: true,
      nextSilenceMs: 0,
      shouldTrigger: true,
      reason: 'remaining_time',
    };
  }

  return {
    inOutroWindow: remaining <= AUTO_CROSSFADE_LEAD_SEC,
    nextSilenceMs: 0,
    shouldTrigger: false,
    reason: 'none',
  };
}

export type PlaybackTransitionMode = 'manual' | 'auto_crossfade';

export interface EngineSnapshot {
  isPlaying: boolean;
  isLoading: boolean;
  currentTime: number;
  duration: number;
  effect: SoundEffectMode;
  deviceStatus: AudioDeviceStatus;
  usingFallbackSynth: boolean;
  masterVolume: number;
  nightComfortActive: boolean;
  autoSkipIntroOutro: boolean;
  autoDjMixActive: boolean;
  smartHookActive: boolean;
  smartHookRemainingSec: number | null;
  activeTrackId?: string | null;
  activeSessionId?: number;
}

export interface VocalBandMetrics {
  energy: number;
  peak: number;
  bassEnergy: number;
  vocalDelta: number;
  spectralFlux: number;
  ambientFloor: number;
  isVocalActive: boolean;
  isVocalBurst: boolean;
  sustainedIntensity: number;
  hasLiveAudioData: boolean;
}

export interface EngineProgressSnapshot {
  currentTime: number;
  duration: number;
  smartHookRemainingSec: number | null;
  trackId?: string | null;
}

type Listener = (snapshot: EngineSnapshot) => void;
type ProgressListener = (progress: EngineProgressSnapshot) => void;
type ActiveBackend = 'html_audio' | 'youtube_iframe' | 'native_android';
type ChannelId = 'A' | 'B' | 'PLAIN';

interface AudioChannelSlot {
  id: ChannelId;
  el: HTMLAudioElement;
  hls: Hls | null;
  sourceNode: MediaElementAudioSourceNode | null;
  gainNode: GainNode | null;
  loadedStreamUrl: string | null;
  activeToken: number;
  currentGain: number;
  volRafId: number | null;
  cleanupTimer: number | null;
  awaitingMetadataIntroCheck: boolean;
  resumeAtSec: number;
}

interface YTPlayerInstance {
  loadVideoById: (opts: { videoId: string; startSeconds?: number } | string) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  stopVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  setPlaybackRate: (suggestedRate: number) => void;
  setVolume?: (volume: number) => void;
  getVolume?: () => number;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  destroy: () => void;
}

interface YTGlobal {
  Player: new (
    elementId: string | HTMLElement,
    options: {
      width?: string | number;
      height?: string | number;
      videoId?: string;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (event: { target: YTPlayerInstance }) => void;
        onStateChange?: (event: { data: number; target: YTPlayerInstance }) => void;
        onError?: (event: { data: number; target: YTPlayerInstance }) => void;
      };
    }
  ) => YTPlayerInstance;
  PlayerState?: {
    UNSTARTED: number;
    ENDED: number;
    PLAYING: number;
    PAUSED: number;
    BUFFERING: number;
    CUED: number;
  };
}

declare global {
  interface Window {
    YT?: YTGlobal;
    onYouTubeIframeAPIReady?: () => void;
  }
}

class SoundclubAudioEngine {
  private channels: Partial<Record<ChannelId, AudioChannelSlot>> = {};
  private activeChannelId: ChannelId = 'A';
  private outgoingChannelId: ChannelId | null = null;
  private outgoingBackend: ActiveBackend | null = null;

  private ctx: AudioContext | null = null;
  private compressorNode: DynamicsCompressorNode | null = null;
  private eqLowNode: BiquadFilterNode | null = null;
  private eqClarityNode: BiquadFilterNode | null = null;
  private eqHighNode: BiquadFilterNode | null = null;
  private dryGain: GainNode | null = null;
  private wetGain: GainNode | null = null;
  private convolverNode: ConvolverNode | null = null;
  private originalBusGain: GainNode | null = null;
  private spatialBusGain: GainNode | null = null;
  private spatialWarmLowNode: BiquadFilterNode | null = null;
  private spatialVocalAnchorFilter: BiquadFilterNode | null = null;
  private spatialVocalAnchorGain: GainNode | null = null;
  private spatialOrbitFilter: BiquadFilterNode | null = null;
  private spatialOrbitDepthGain: GainNode | null = null;
  private spatialOrbitPanner: StereoPannerNode | null = null;
  private spatialCrossBleedGain: GainNode | null = null;
  private spatialReverbHighCut: BiquadFilterNode | null = null;
  private spatialConvolverNode: ConvolverNode | null = null;
  private spatialReverbWetGain: GainNode | null = null;
  private nightComfortFilterNode: BiquadFilterNode | null = null;
  private masterGain: GainNode | null = null;
  private vocalAmbientFloor = 0.06;
  private readonly emptyVocalMetrics: VocalBandMetrics = {
    energy: 0,
    peak: 0,
    bassEnergy: 0,
    vocalDelta: 0,
    spectralFlux: 0,
    ambientFloor: 0.06,
    isVocalActive: false,
    isVocalBurst: false,
    sustainedIntensity: 0,
    hasLiveAudioData: false,
  };

  private panTimerId: number | null = null;
  private panPhase = 0;
  private lastPanPerfAt = 0;
  private eightDFadeOutTimer: number | null = null;
  private trimMonitorTimerId: number | null = null;
  private lastTrimMonitorAt = 0;
  private skippedSegmentKeys = new Set<string>();
  private isLyricsPanelOpen = false;

  // Dual backend state: Dual HTMLAudio (Channel A & B) + Web Audio DSP OR Hidden 1x1px YouTube IFrame Engine
  private activeBackend: ActiveBackend = 'html_audio';
  private ytApiPromise: Promise<boolean> | null = null;
  private ytPlayer: YTPlayerInstance | null = null;
  private ytPlayerReady = false;
  private ytPlayerPromise: Promise<YTPlayerInstance | null> | null = null;
  private ytProgressTimer: number | null = null;
  private ytStallTimer: number | null = null;
  private ytStopCleanupTimer: number | null = null;
  private ytCandidateIds: string[] = [];
  private ytCandidateIndex = 0;

  private currentUrls: string[] = [];
  private urlIndex = 0;
  private loadedTrackId: string | null = null;
  private currentTrackMeta: Track | null = null;
  private activePlaybackToken = 0;
  private ytActiveToken = -1;
  private wantsPlay = false;
  private userIntentPlay = false;
  private internalSrcSwapCount = 0;
  private audioElementUnlocked = false;
  private reconnectAttempts = 0;
  private reconnectInFlight = false;
  private forcePlainUrl: string | null = null;
  private stallWatchdogTimer: number | null = null;
  private keepAliveTimer: number | null = null;
  private lastStreamErrorReason = '';
  private failedUrlsForTrack = new Set<string>();
  private failedProvidersForTrack = new Set<string>();
  private failoverTotalStartMs = 0;
  private ownedBlobUrls = new Set<string>();
  private backupStreamResolver:
    | ((
        track: Track,
        options?: {
          excludeUrls?: string[];
          excludeProviders?: string[];
          bypassCache?: boolean;
          bypassCircuitBreaker?: boolean;
        }
      ) => Promise<{
        urls: string[];
        headers?: Record<string, string>;
        headersByUrl?: Record<string, Record<string, string>>;
        videoIds?: string[];
        duration?: number;
      } | null>)
    | null = null;
  private listeners = new Set<Listener>();
  private progressListeners = new Set<ProgressListener>();
  private eightDAutoDisableListeners = new Set<(message: string) => void>();
  private playbackErrorListeners = new Set<(message: string) => void>();
  private onEndedCallback: (() => void) | null = null;
  private manualTwsOverride: boolean | null = null;
  private hardwareTwsConnected = false;
  private hardwareDeviceLabel = 'Speaker Perangkat';
  private isFadingOutForEnd = false;
  private lastNativeEndedAt = 0;
  private lastCrossfadeEndAt = 0;
  private transitionMode: PlaybackTransitionMode = 'manual';
  private needsFadeIn = false;
  private fadeInDurationMs = MANUAL_ATTACK_FADEIN_MS;
  private fadeInCurve: 'linear' | 'exponential' = 'exponential';
  private ytVolumeRafId: number | null = null;
  private silentKeepAliveEl: HTMLAudioElement | null = null;
  private ytAutoResumeTimer: number | null = null;
  private ytResumeWatchdogTimer: number | null = null;
  private pausedAtSec = 0;

  // Master Volume, Sleep Fade, Night Comfort, Auto-DJ Mix & Smart Hook (Reff Only) state
  private userMasterVolume = readStoredVolume();
  private sleepFadeFactor = 1.0;
  private outgoingTrackBpm: number | null = null;
  private activeTrackBpm = 108;
  private tempoBlendFactor = 1.0;
  private tempoBlendRafId: number | null = null;
  private trackLyricLines: Array<{ time: number; text: string }> = [];
  private smartHookStartTime: number | null = null;
  private smartHookEndTime: number | null = null;
  private smartHookHandledForTrack = false;
  private lastHookTickEmitAt = 0;

  // Smart Intro-Skip & True-End Dual-Deck Crossfade state
  private officialDurationSec = 0;
  private lyricBounds: LyricBoundaryTimes = {};
  private introTrimApplied = false;
  private introSeekResolvedForToken = false;
  private hasStartedPlaybackForToken = false;
  private introMusicDetected = false;
  private userSeekedManually = false;
  private introSilenceMs = 0;
  private lastIntroSeekAt = 0;
  private outroSilenceMs = 0;
  private preEndFadeStarted = false;
  private hasObservedWebAudioSignal = false;

  private activePlaySessionId = 0;
  private activeClientRequestId = 0;
  private nativeAudioActive = false;
  private nativeActiveUrl = '';
  private nativeLastTickPerfMs = 0;
  private nativeAnchorPosSec = 0;
  private nativeProgressTimer: number | null = null;
  private htmlProgressTimer: number | null = null;
  private nativeUnsubscribe: (() => void) | null = null;

  private state: EngineSnapshot = {
    isPlaying: false,
    isLoading: false,
    currentTime: 0,
    duration: 0,
    effect: 'original',
    deviceStatus: {
      twsConnected: false,
      deviceLabel: 'Speaker Perangkat',
      eightDActive: false,
    },
    usingFallbackSynth: false,
    masterVolume: readStoredVolume(),
    nightComfortActive: readStoredFlag(STORAGE_NIGHT_COMFORT_KEY, false),
    autoSkipIntroOutro: readStoredFlag(STORAGE_AUTO_SKIP_KEY, false),
    autoDjMixActive: false,
    smartHookActive: false,
    smartHookRemainingSec: null,
  };

  constructor() {
    if (typeof window !== 'undefined') {
      this.setupDeviceDetection();
      this.setupBackgroundKeepAliveListeners();
      if (isNativeAndroidPlatform()) {
        this.nativeUnsubscribe = registerNativePlaybackStateListener((event) => {
          this.handleNativePlaybackEvent(event);
        });
      } else {
        window.setTimeout(() => {
          void this.ensureYouTubePlayer();
        }, 120);
      }
    }
  }

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getSnapshot(): EngineSnapshot {
    return {
      ...this.state,
      deviceStatus: { ...this.state.deviceStatus },
      activeTrackId: this.getActiveTrackId(),
      activeSessionId: this.activePlaySessionId,
    };
  }

  public getActiveTrack(): Track | null {
    return this.currentTrackMeta ? { ...this.currentTrackMeta } : null;
  }

  public getActiveTrackId(): string | null {
    return this.loadedTrackId || this.currentTrackMeta?.id || null;
  }

  public getActiveSessionId(): number {
    return this.activePlaySessionId;
  }

  public subscribeProgress(listener: ProgressListener): () => void {
    this.progressListeners.add(listener);
    listener({
      currentTime: this.state.currentTime,
      duration: this.state.duration,
      smartHookRemainingSec: this.state.smartHookRemainingSec,
      trackId: this.getActiveTrackId(),
    });
    return () => {
      this.progressListeners.delete(listener);
    };
  }

  public subscribeEightDAutoDisable(cb: (message: string) => void): () => void {
    this.eightDAutoDisableListeners.add(cb);
    return () => {
      this.eightDAutoDisableListeners.delete(cb);
    };
  }

  public subscribePlaybackError(cb: (message: string) => void): () => void {
    this.playbackErrorListeners.add(cb);
    return () => {
      this.playbackErrorListeners.delete(cb);
    };
  }

  private emitPlaybackError(message: string): void {
    this.playbackErrorListeners.forEach((cb) => cb(message));
  }

  public setOnEnded(cb: (() => void) | null): void {
    this.onEndedCallback = cb;
  }

  public setBackupStreamResolver(
    resolver:
      | ((
          track: Track,
          options?: {
            excludeUrls?: string[];
            excludeProviders?: string[];
            bypassCache?: boolean;
            bypassCircuitBreaker?: boolean;
          }
        ) => Promise<{
          urls: string[];
          headers?: Record<string, string>;
          headersByUrl?: Record<string, Record<string, string>>;
          videoIds?: string[];
          duration?: number;
        } | null>)
      | null
  ): void {
    this.backupStreamResolver = resolver;
  }

  private recordFailedStreamCandidate(badUrl?: string): void {
    const clean = (badUrl || '').trim();
    if (!clean) return;
    this.failedUrlsForTrack.add(clean);
    const inferred = inferAudioProviderFromUrl(clean);
    if (inferred) {
      this.failedProvidersForTrack.add(inferred);
    }
    try {
      evictStreamCacheUrl(clean, this.currentTrackMeta || undefined);
    } catch {
      // ignore eviction errors
    }
  }

  public setUserIntentPlay(intent: boolean): void {
    this.userIntentPlay = intent;
    this.wantsPlay = intent;
  }

  public getUserIntentPlay(): boolean {
    return this.userIntentPlay;
  }

  public unlockAudioForUserGesture(): void {
    this.userIntentPlay = true;
    this.wantsPlay = true;
    this.startBackgroundKeepAlive();
    unlockNativeFailoverHtmlAudio();
    if (isNativeAndroidPlatform()) {
      return;
    }
    this.ensureAudioContext();
    if (this.ctx) {
      const ctxState = this.ctx.state as string;
      if (ctxState === 'suspended' || ctxState === 'interrupted') {
        this.ctx.resume().catch(() => {});
      }
    }

    // Synchronous HTMLAudioElement unlock inside user gesture BEFORE async fetch(...) runs.
    // On web/mobile, playback routes through the 'PLAIN' slot, so unlock BOTH 'PLAIN' and idle slot.
    if (!this.audioElementUnlocked) {
      const silentWav =
        'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';
      const plainSlot = this.ensureChannelSlot('PLAIN');
      if (plainSlot && !plainSlot.el.getAttribute('src')) {
        try {
          plainSlot.activeToken = -1;
          plainSlot.el.muted = false;
          plainSlot.el.volume = this.getMasterVolumeScale();
          plainSlot.el.src = silentWav;
          plainSlot.el.play().catch(() => {});
          this.audioElementUnlocked = true;
        } catch {
          // ignore unlock edge errors
        }
      }
      const idleChannelId: ChannelId = this.activeChannelId === 'A' ? 'B' : 'A';
      const idleSlot = this.ensureChannelSlot(idleChannelId);
      if (idleSlot && !idleSlot.el.getAttribute('src')) {
        try {
          idleSlot.activeToken = -1;
          idleSlot.el.muted = false;
          idleSlot.el.volume = this.getMasterVolumeScale();
          idleSlot.el.src = silentWav;
          idleSlot.el.play().catch(() => {});
          this.audioElementUnlocked = true;
        } catch {
          // ignore unlock edge errors
        }
      }
    }
  }

  private emitProgress(): void {
    const activeTrackId = this.getActiveTrackId();
    publishPlaybackProgress(this.state.currentTime, this.state.duration, activeTrackId || undefined);
    if (this.progressListeners.size === 0) return;
    const progress: EngineProgressSnapshot = {
      currentTime: this.state.currentTime,
      duration: this.state.duration,
      smartHookRemainingSec: this.state.smartHookRemainingSec,
      trackId: activeTrackId,
    };
    this.progressListeners.forEach((cb) => cb(progress));
  }

  private emit(): void {
    const snap = this.getSnapshot();
    this.listeners.forEach((cb) => cb(snap));
    this.emitProgress();
  }

  private getMasterVolumeScale(): number {
    return Math.max(0, Math.min(1, this.userMasterVolume * this.sleepFadeFactor));
  }

  private enforceSlotVolumeLock(slot: AudioChannelSlot): void {
    const targetMaster = this.getMasterVolumeScale();
    const isFading =
      this.needsFadeIn ||
      this.preEndFadeStarted ||
      slot.volRafId !== null ||
      slot.cleanupTimer !== null;
    if (isFading) {
      if (this.ctx && slot.gainNode) {
        slot.el.volume = targetMaster;
      } else {
        slot.el.volume = Math.min(slot.el.volume, targetMaster);
      }
    } else {
      slot.currentGain = targetMaster;
      slot.el.volume = targetMaster;
      if (this.ctx && slot.gainNode) {
        try {
          const now = this.ctx.currentTime;
          slot.gainNode.gain.cancelScheduledValues(now);
          slot.gainNode.gain.setValueAtTime(targetMaster, now);
        } catch {
          // ignore
        }
      }
    }
    if (this.ctx && this.masterGain) {
      try {
        const now = this.ctx.currentTime;
        this.masterGain.gain.cancelScheduledValues(now);
        this.masterGain.gain.setValueAtTime(
          this.getEffectiveBaseMasterGain() * targetMaster,
          now
        );
      } catch {
        // ignore
      }
    }
  }

  private createChannelSlot(id: ChannelId): AudioChannelSlot {
    const initialScale = this.getMasterVolumeScale();
    const el = new Audio();
    el.preload = 'auto';
    if (id !== 'PLAIN' && isNativeAndroidPlatform()) {
      el.crossOrigin = 'anonymous';
    }
    el.muted = false;
    el.volume = initialScale;
    (
      el as HTMLAudioElement & { preservesPitch?: boolean; webkitPreservesPitch?: boolean }
    ).preservesPitch = true;

    const slot: AudioChannelSlot = {
      id,
      el,
      hls: null,
      sourceNode: null,
      gainNode: null,
      loadedStreamUrl: null,
      activeToken: -1,
      currentGain: initialScale,
      volRafId: null,
      cleanupTimer: null,
      awaitingMetadataIntroCheck: false,
      resumeAtSec: 0,
    };

    const isSlotCurrent = () =>
      this.activeBackend === 'html_audio' &&
      this.activeChannelId === id &&
      slot.activeToken === this.activePlaybackToken &&
      Boolean(slot.loadedStreamUrl || el.getAttribute('src'));

    el.addEventListener('loadstart', () => {
      if (!isSlotCurrent()) return;
      this.enforceSlotVolumeLock(slot);
    });

    el.addEventListener('timeupdate', () => {
      if (!isSlotCurrent()) {
        if (slot.activeToken !== this.activePlaybackToken && !el.paused) {
          el.pause();
        }
        return;
      }
      const cur = el.currentTime || 0;
      const rawDur =
        Number.isFinite(el.duration) && el.duration > 0 ? el.duration : this.state.duration;
      const dur = this.getEffectiveTrackDuration(rawDur);
      if (
        Number.isFinite(el.duration) &&
        el.duration > 0 &&
        (el.duration <= 60 ||
          (this.officialDurationSec >= 90 && el.duration < this.officialDurationSec * 0.6))
      ) {
        this.lastStreamErrorReason = `Stream preview ditolak (${Math.round(el.duration)}s)`;
        this.handleStreamError(slot.activeToken, slot.resumeAtSec);
        return;
      }
      if (
        !el.paused &&
        (this.wantsPlay || this.userIntentPlay) &&
        !this.hasStartedPlaybackForToken &&
        cur > 0
      ) {
        this.hasStartedPlaybackForToken = true;
        this.introSeekResolvedForToken = true;
        this.state.isLoading = false;
        this.state.isPlaying = true;
        this.clearStallWatchdog();
        this.startTrimAndOutroMonitor();
        this.startHtmlProgressTicker();
        this.emit();
      }
      if (!el.paused && this.htmlProgressTimer === null) {
        this.startHtmlProgressTicker();
      }
      const isActuallyPlaying = !el.paused && !this.state.isLoading && this.state.isPlaying;
      if (isActuallyPlaying && cur > 0.5) {
        slot.resumeAtSec = cur;
        this.clearStallWatchdog();
      }
      const prevDur = this.state.duration;
      if (isActuallyPlaying || (!el.paused && cur > 0)) {
        this.state.currentTime = cur;
      }
      this.state.duration = dur;
      if (
        !el.paused &&
        this.userIntentPlay &&
        this.wantsPlay &&
        this.state.isPlaying &&
        !this.state.smartHookActive &&
        !this.isFadingOutForEnd &&
        cur > OUTRO_MIN_ELAPSED_SEC &&
        rawDur > OUTRO_MIN_ELAPSED_SEC &&
        (this.officialDurationSec <= 45 || rawDur >= Math.max(45, this.officialDurationSec - 15))
      ) {
        const remaining = Math.max(0, rawDur - cur);
        if (!this.preEndFadeStarted && remaining <= AUTO_CROSSFADE_LEAD_SEC) {
          this.startPreEndOutgoingFade(slot);
        }
        const decision = evaluateOutroCrossfadeTrigger({
          currentTime: cur,
          duration: rawDur,
          rms: 1,
          hasSignalObservation: false,
          outroSilenceMs: 0,
          dtMs: 0,
          alreadyTriggered: this.isFadingOutForEnd,
          triggerLeadSec: OUTRO_END_ADVANCE_SEC,
        });
        if (decision.shouldTrigger) {
          this.crossfadeToNextTrack();
        }
      }
      if (Math.abs(dur - prevDur) >= 1) {
        this.emit();
      } else {
        this.emitProgress();
      }
    });

    el.addEventListener('loadedmetadata', () => {
      if (!isSlotCurrent()) {
        slot.awaitingMetadataIntroCheck = false;
        return;
      }
      if (
        Number.isFinite(el.duration) &&
        el.duration > 0 &&
        (el.duration <= 60 ||
          (this.officialDurationSec >= 90 && el.duration < this.officialDurationSec * 0.6))
      ) {
        slot.awaitingMetadataIntroCheck = false;
        this.lastStreamErrorReason = `Stream preview ditolak (${Math.round(el.duration)}s)`;
        this.handleStreamError(slot.activeToken, slot.resumeAtSec);
        return;
      }
      this.enforceSlotVolumeLock(slot);
      if (Number.isFinite(el.duration) && el.duration > 0) {
        this.state.duration = this.getEffectiveTrackDuration(el.duration);
      }
      this.applyPlaybackRateToSlot(slot);
      if (slot.resumeAtSec >= 0.25 && Number.isFinite(el.duration) && el.duration > slot.resumeAtSec + 0.4) {
        try {
          el.currentTime = slot.resumeAtSec;
          this.state.currentTime = slot.resumeAtSec;
          this.introSeekResolvedForToken = true;
          this.introTrimApplied = true;
        } catch {
          // ignore seek error
        }
      } else if (!this.hasStartedPlaybackForToken && !this.introSeekResolvedForToken) {
        if (!this.userSeekedManually && !this.state.smartHookActive && el.currentTime > 0.25) {
          try {
            el.currentTime = 0;
            this.state.currentTime = 0;
          } catch {
            // ignore seek error
          }
        }
        this.tryApplyLrcIntroSkipForActiveTrack();
        this.introSeekResolvedForToken = true;
      }
      slot.awaitingMetadataIntroCheck = false;
      this.emit();
    });

    el.addEventListener('durationchange', () => {
      if (!isSlotCurrent()) return;
      if (Number.isFinite(el.duration) && el.duration > 1) {
        this.state.duration = this.getEffectiveTrackDuration(el.duration);
        this.emitProgress();
      }
    });

    // Instant First-Byte Playback + Auto-Resume on canplay if userIntentPlay is active
    el.addEventListener('canplay', () => {
      if (!isSlotCurrent()) {
        if (slot.activeToken !== this.activePlaybackToken && !el.paused) {
          el.pause();
        }
        return;
      }
      if (this.hasStartedPlaybackForToken) {
        this.clearStallWatchdog();
        this.state.isLoading = false;
      }
      if ((this.userIntentPlay || this.wantsPlay) && el.paused && !el.ended && !slot.awaitingMetadataIntroCheck) {
        el.play()
          .then(() => {
            if (!isSlotCurrent()) return;
            if (!el.paused) {
              this.hasStartedPlaybackForToken = true;
              this.state.isPlaying = true;
              this.state.isLoading = false;
              this.clearStallWatchdog();
              this.emit();
            } else {
              this.scheduleStallReconnectWatchdog(slot.activeToken, el.currentTime || slot.resumeAtSec, 4500);
            }
          })
          .catch((err) => {
            if (!isSlotCurrent()) return;
            if (err instanceof DOMException && err.name === 'AbortError') return;
            if (err instanceof DOMException && err.name === 'NotAllowedError') {
              this.state.isLoading = false;
              this.state.isPlaying = false;
              this.emit();
              this.emitPlaybackError('Ketuk tombol Putar untuk memulai audio di perangkat ini.');
            }
          });
      }
      this.emit();
    });

    const handleBufferingEvent = (timeoutMs: number) => {
      if (!isSlotCurrent() || (!this.wantsPlay && !this.userIntentPlay)) {
        return;
      }
      this.state.isLoading = true;
      this.emit();
      this.scheduleStallReconnectWatchdog(slot.activeToken, el.currentTime || slot.resumeAtSec, timeoutMs);
    };
    el.addEventListener('waiting', () => handleBufferingEvent(4500));
    el.addEventListener('stalled', () => handleBufferingEvent(4500));

    el.addEventListener('play', () => {
      if (!isSlotCurrent()) {
        if (slot.activeToken !== this.activePlaybackToken && !el.paused) {
          el.pause();
        }
        return;
      }
      el.muted = false;
      this.enforceSlotVolumeLock(slot);
      this.hasStartedPlaybackForToken = true;
      this.state.isPlaying = true;
      this.state.isLoading = false;
      this.clearStallWatchdog();
      this.emit();
    });

    el.addEventListener('playing', () => {
      if (!isSlotCurrent()) {
        if (slot.activeToken !== this.activePlaybackToken && !el.paused) {
          el.pause();
        }
        return;
      }
      this.reconnectAttempts = 0;
      this.failoverTotalStartMs = 0;
      this.lastStreamErrorReason = '';
      this.isFadingOutForEnd = false;
      el.muted = false;
      if (this.needsFadeIn) {
        this.needsFadeIn = false;
        this.completeCrossfadeToIncoming(this.fadeInDurationMs, this.fadeInCurve);
      } else {
        this.enforceSlotVolumeLock(slot);
      }
      this.clearStallWatchdog();
      this.hasStartedPlaybackForToken = true;
      this.introSeekResolvedForToken = true;
      this.state.isPlaying = true;
      this.state.isLoading = false;
      this.startTrimAndOutroMonitor();
      this.startHtmlProgressTicker();
      this.emit();
    });

    el.addEventListener('pause', () => {
      if (this.internalSrcSwapCount > 0) {
        return;
      }
      if (
        this.activeBackend !== 'html_audio' ||
        this.activeChannelId !== id ||
        slot.activeToken !== this.activePlaybackToken
      ) {
        return;
      }
      // Anti Auto-Pause Guard: if userIntentPlay is true and song has NOT ended,
      // never flip isPlaying to false — resume cleanly only once audio is buffered (or wait for canplay).
      if (this.userIntentPlay && this.wantsPlay && !el.ended && Boolean(slot.loadedStreamUrl || el.getAttribute('src'))) {
        if (!slot.awaitingMetadataIntroCheck && !this.isFadingOutForEnd) {
          if (el.readyState < 3) {
            const pausedToken = slot.activeToken;
            this.state.isLoading = true;
            this.emit();
            const onReadyToResume = () => {
              el.removeEventListener('canplay', onReadyToResume);
              if (
                slot.activeToken !== pausedToken ||
                this.activePlaybackToken !== pausedToken ||
                this.activeBackend !== 'html_audio' ||
                this.activeChannelId !== id ||
                !this.userIntentPlay ||
                !this.wantsPlay ||
                this.isFadingOutForEnd ||
                el.ended
              ) {
                return;
              }
              if (this.ctx && (this.ctx.state === 'suspended' || (this.ctx.state as string) === 'interrupted')) {
                this.ctx.resume().catch(() => {});
              }
              el.play().catch(() => {});
            };
            el.addEventListener('canplay', onReadyToResume, { once: true });
            return;
          }
          if (this.ctx && (this.ctx.state === 'suspended' || (this.ctx.state as string) === 'interrupted')) {
            this.ctx.resume().catch(() => {});
          }
          el.play().catch(() => {});
        }
        return;
      }
      this.stopHtmlProgressTicker();
      this.clearStallWatchdog();
      this.state.isPlaying = false;
      this.emit();
    });

    el.addEventListener('ended', () => {
      if (!isSlotCurrent()) {
        return;
      }
      this.stopHtmlProgressTicker();
      this.clearStallWatchdog();
      const cur = Number.isFinite(el.currentTime) ? el.currentTime : this.state.currentTime;
      const rawDur =
        Number.isFinite(el.duration) && el.duration > 0 ? el.duration : this.state.duration;
      const effectiveDur = this.getEffectiveTrackDuration(rawDur);
      const isPrematureEnd =
        !this.state.smartHookActive &&
        effectiveDur > 45 &&
        cur < effectiveDur - 12;

      if (isPrematureEnd) {
        const resumeSec = Math.max(cur, slot.resumeAtSec || 0, this.pausedAtSec || 0);
        this.pausedAtSec = resumeSec;
        if (!this.userIntentPlay || !this.wantsPlay) {
          this.state.isPlaying = false;
          this.state.isLoading = false;
          this.emit();
          return;
        }
        // Stream cut off / expired early (common after long pause) -> reconnect instead of skipping song
        this.failoverTotalStartMs = Date.now();
        this.reconnectAttempts = 0;
        this.state.isLoading = true;
        this.emit();
        void this.reconnectStreamAtPosition(slot.activeToken, resumeSec);
        return;
      }

      if (!this.userIntentPlay && !this.wantsPlay && !this.isFadingOutForEnd) {
        this.state.isPlaying = false;
        this.state.isLoading = false;
        this.emit();
        return;
      }

      const alreadyTriggered = this.isFadingOutForEnd;
      const nowEnded = Date.now();
      this.isFadingOutForEnd = false;
      this.state.isPlaying = false;
      this.emit();
      if (!alreadyTriggered || nowEnded - this.lastCrossfadeEndAt >= 1000) {
        this.lastCrossfadeEndAt = nowEnded;
        this.onEndedCallback?.();
      }
    });

    el.addEventListener('error', () => {
      if (!isSlotCurrent()) {
        return;
      }
      this.clearStallWatchdog();
      this.lastStreamErrorReason = el.error
        ? `HTMLMediaError(${el.error.code}${el.error.message ? ': ' + el.error.message : ''})`
        : 'HTMLAudio error event';
      const resumeSec = Math.max(el.currentTime || 0, slot.resumeAtSec || 0);
      this.handleStreamError(slot.activeToken, resumeSec);
    });

    this.channels[id] = slot;
    return slot;
  }

  private ensureChannelSlot(id: ChannelId): AudioChannelSlot | null {
    if (typeof window === 'undefined') return null;
    return this.channels[id] || this.createChannelSlot(id);
  }

  private getActiveSlot(): AudioChannelSlot | null {
    return this.ensureChannelSlot(this.activeChannelId);
  }

  private createImpulseResponse(ctx: AudioContext, seconds = 2.2, decay = 2.4): AudioBuffer {
    const rate = ctx.sampleRate;
    const length = Math.floor(rate * seconds);
    const impulse = ctx.createBuffer(2, length, rate);
    for (let ch = 0; ch < 2; ch++) {
      const channelData = impulse.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        lp = lp * 0.72 + white * 0.28;
        const env = Math.pow(1 - i / length, decay);
        channelData[i] = lp * env * 0.26;
      }
    }
    return impulse;
  }

  private createWarmRoomImpulseResponse(
    ctx: AudioContext,
    seconds = 1.55,
    decay = 3.1
  ): AudioBuffer {
    const rate = ctx.sampleRate;
    const length = Math.floor(rate * seconds);
    const impulse = ctx.createBuffer(2, length, rate);
    const preDelaySamples = Math.floor(rate * 0.014);
    for (let ch = 0; ch < 2; ch++) {
      const channelData = impulse.getChannelData(ch);
      let lp1 = 0;
      let lp2 = 0;
      for (let i = 0; i < length; i++) {
        if (i < preDelaySamples) {
          channelData[i] = 0;
          continue;
        }
        const t = (i - preDelaySamples) / Math.max(1, length - preDelaySamples);
        const white = Math.random() * 2 - 1;
        lp1 = lp1 * 0.8 + white * 0.2;
        lp2 = lp2 * 0.65 + lp1 * 0.35;
        const attack = Math.min(1, (i - preDelaySamples) / Math.max(1, rate * 0.025));
        const env = Math.pow(1 - t, decay) * attack;
        channelData[i] = lp2 * env * 0.24;
      }
    }
    return impulse;
  }

  private connectSlotToGraph(slot: AudioChannelSlot): void {
    if (slot.id === 'PLAIN') return;
    if (!this.ctx || !this.eqLowNode) return;
    if (slot.sourceNode && slot.gainNode) return;
    try {
      const sourceNode = this.ctx.createMediaElementSource(slot.el);
      const gainNode = this.ctx.createGain();
      const targetMaster = this.getMasterVolumeScale();
      gainNode.gain.value =
        slot.id === this.activeChannelId ? Math.min(slot.currentGain, targetMaster) : 0;
      sourceNode.connect(gainNode);
      gainNode.connect(this.eqLowNode);
      slot.sourceNode = sourceNode;
      slot.gainNode = gainNode;
    } catch {
      // Safe fallback to native HTMLAudioElement volume
    }
  }

  public ensureAudioContext(): void {
    if (typeof window === 'undefined') return;
    if (isNativeAndroidPlatform() && this.activeBackend === 'native_android') {
      return;
    }
    const slotA = this.ensureChannelSlot('A');
    const slotB = this.ensureChannelSlot('B');
    if (!slotA || !slotB) return;

    void this.ensureYouTubePlayer();

    try {
      if (!this.ctx) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;

        const ctx = new AudioCtx();
        this.ctx = ctx;
        ctx.addEventListener?.('statechange', () => {
          const stateStr = ctx.state as string;
          if (
            this.wantsPlay &&
            !this.isFadingOutForEnd &&
            (stateStr === 'suspended' || stateStr === 'interrupted')
          ) {
            ctx.resume().catch(() => {});
          }
        });

        this.compressorNode = ctx.createDynamicsCompressor();
        this.compressorNode.threshold.value = 0;
        this.compressorNode.knee.value = 0;
        this.compressorNode.ratio.value = 1;
        this.compressorNode.attack.value = 0.004;
        this.compressorNode.release.value = 0.16;

        this.eqLowNode = ctx.createBiquadFilter();
        this.eqLowNode.type = 'lowshelf';
        this.eqLowNode.frequency.value = 75;
        this.eqLowNode.gain.value = 0;

        this.eqClarityNode = ctx.createBiquadFilter();
        this.eqClarityNode.type = 'highshelf';
        this.eqClarityNode.frequency.value = 8000;
        this.eqClarityNode.gain.value = 0;

        this.eqHighNode = ctx.createBiquadFilter();
        this.eqHighNode.type = 'lowpass';
        this.eqHighNode.frequency.value = 20000;
        this.eqHighNode.Q.value = 0.7;

        this.convolverNode = ctx.createConvolver();
        this.convolverNode.normalize = true;
        this.convolverNode.buffer = this.createImpulseResponse(ctx, 2.2, 2.4);

        this.dryGain = ctx.createGain();
        this.dryGain.gain.value = 1;

        this.wetGain = ctx.createGain();
        this.wetGain.gain.value = 0;

        // Parallel Original vs Psychoacoustic 8D Warm Spatial Engine buses (400ms zero-pop crossfade)
        const initialEightD = this.state.deviceStatus.eightDActive;
        this.originalBusGain = ctx.createGain();
        this.originalBusGain.gain.value = initialEightD ? 0 : 1;

        this.spatialBusGain = ctx.createGain();
        this.spatialBusGain.gain.value = initialEightD ? 1 : 0;

        // 8D Warm Bass Low-Shelf (+2.5 dB @ 90 Hz)
        this.spatialWarmLowNode = ctx.createBiquadFilter();
        this.spatialWarmLowNode.type = 'lowshelf';
        this.spatialWarmLowNode.frequency.value = EIGHT_D_WARM_LOWSHELF_HZ;
        this.spatialWarmLowNode.gain.value = EIGHT_D_WARM_LOWSHELF_DB;

        // Center-Vocal Anchor (Dry Center Vocal Bus: gentle 1.5kHz-3kHz peaking @ 0.45 gain, centered)
        this.spatialVocalAnchorFilter = ctx.createBiquadFilter();
        this.spatialVocalAnchorFilter.type = 'peaking';
        this.spatialVocalAnchorFilter.frequency.value = 2200;
        this.spatialVocalAnchorFilter.Q.value = 0.85;
        this.spatialVocalAnchorFilter.gain.value = 4.2;

        this.spatialVocalAnchorGain = ctx.createGain();
        this.spatialVocalAnchorGain.gain.value = EIGHT_D_VOCAL_ANCHOR_GAIN;

        // Air Absorption Lowpass (14,000 Hz front <-> 5,500 Hz behind head) & Orbit Depth (-12% behind)
        this.spatialOrbitFilter = ctx.createBiquadFilter();
        this.spatialOrbitFilter.type = 'lowpass';
        this.spatialOrbitFilter.frequency.value = EIGHT_D_FRONT_LP_HZ;
        this.spatialOrbitFilter.Q.value = 0.7;

        this.spatialOrbitDepthGain = ctx.createGain();
        this.spatialOrbitDepthGain.gain.value = EIGHT_D_ORBIT_BASE_GAIN;

        this.spatialOrbitPanner = ctx.createStereoPanner();
        this.spatialOrbitPanner.pan.value = 0;

        // Cross-Ear Bleed centered bed (>= 35% opposite-ear signal even at max +/-0.65 pan)
        this.spatialCrossBleedGain = ctx.createGain();
        this.spatialCrossBleedGain.gain.value = EIGHT_D_CROSS_BLEED_GAIN;

        // Warm Acoustic Room Reverb (high-cut 4,500 Hz + smooth studio impulse + wet gain 0.18)
        this.spatialReverbHighCut = ctx.createBiquadFilter();
        this.spatialReverbHighCut.type = 'lowpass';
        this.spatialReverbHighCut.frequency.value = EIGHT_D_REVERB_HIGHCUT_HZ;
        this.spatialReverbHighCut.Q.value = 0.7;

        this.spatialConvolverNode = ctx.createConvolver();
        this.spatialConvolverNode.normalize = true;
        this.spatialConvolverNode.buffer = this.createWarmRoomImpulseResponse(ctx, 1.55, 3.1);

        this.spatialReverbWetGain = ctx.createGain();
        this.spatialReverbWetGain.gain.value = EIGHT_D_REVERB_WET_GAIN;

        this.nightComfortFilterNode = ctx.createBiquadFilter();
        this.nightComfortFilterNode.type = 'lowpass';
        this.nightComfortFilterNode.frequency.value = this.state.nightComfortActive ? 4800 : 20000;
        this.nightComfortFilterNode.Q.value = 0.55;

        this.masterGain = ctx.createGain();
        this.masterGain.gain.value = 1.0 * this.userMasterVolume * this.sleepFadeFactor;

        // Pre-EQ chain
        this.eqLowNode.connect(this.eqClarityNode);
        this.eqClarityNode.connect(this.eqHighNode);

        // Original Bus (Dry + Slowed/Effect Reverb)
        this.eqHighNode.connect(this.dryGain);
        this.dryGain.connect(this.originalBusGain);
        this.eqHighNode.connect(this.convolverNode);
        this.convolverNode.connect(this.wetGain);
        this.wetGain.connect(this.originalBusGain);
        this.originalBusGain.connect(this.compressorNode);

        // 8D Psychoacoustic Warm Spatial Bus
        this.eqHighNode.connect(this.spatialWarmLowNode);

        // Path A: Center-Vocal Anchor (stays crystal-clear & centered)
        this.spatialWarmLowNode.connect(this.spatialVocalAnchorFilter);
        this.spatialVocalAnchorFilter.connect(this.spatialVocalAnchorGain);
        this.spatialVocalAnchorGain.connect(this.spatialBusGain);

        // Path B: Slow Orbiting Instruments + Front/Back Air Absorption + Cross-Ear Bleed
        this.spatialWarmLowNode.connect(this.spatialOrbitFilter);
        this.spatialOrbitFilter.connect(this.spatialOrbitDepthGain);
        this.spatialOrbitDepthGain.connect(this.spatialOrbitPanner);
        this.spatialOrbitPanner.connect(this.spatialBusGain);

        this.spatialOrbitFilter.connect(this.spatialCrossBleedGain);
        this.spatialCrossBleedGain.connect(this.spatialBusGain);

        // Path C: Warm Acoustic Room Reverb (4,500 Hz high-cut, 0.18 wet)
        this.spatialOrbitFilter.connect(this.spatialReverbHighCut);
        this.spatialReverbHighCut.connect(this.spatialConvolverNode);
        this.spatialConvolverNode.connect(this.spatialReverbWetGain);
        this.spatialReverbWetGain.connect(this.spatialBusGain);

        this.spatialBusGain.connect(this.compressorNode);

        // Shared Smooth Limiting, Night Comfort Filter & Direct Output (zero AnalyserNode FFT CPU cost)
        this.compressorNode.connect(this.nightComfortFilterNode);
        this.nightComfortFilterNode.connect(this.masterGain);
        this.masterGain.connect(ctx.destination);

        this.connectSlotToGraph(slotA);
        this.connectSlotToGraph(slotB);

        this.applyEffectGraph();
        this.update8DLoop();
      } else {
        this.connectSlotToGraph(slotA);
        this.connectSlotToGraph(slotB);
      }

      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    } catch {
      // Safe fail: native HTMLAudioElement playback still works without Web Audio graph
    }
  }

  private applyPlaybackRateToSlot(slot: AudioChannelSlot): void {
    const effectiveTempoBlend =
      this.state.effect === 'original' && !this.state.autoDjMixActive
        ? 1.0
        : this.tempoBlendFactor;
    const rate = getPlaybackRateForEffect(this.state.effect) * effectiveTempoBlend;
    const preservesPitch =
      this.state.effect === 'original' || this.state.effect === 'bass_boost';
    try {
      slot.el.playbackRate = Math.max(0.65, Math.min(1.5, rate));
      const anyEl = slot.el as HTMLAudioElement & {
        preservesPitch?: boolean;
        mozPreservesPitch?: boolean;
        webkitPreservesPitch?: boolean;
      };
      anyEl.preservesPitch = preservesPitch;
      anyEl.mozPreservesPitch = preservesPitch;
      anyEl.webkitPreservesPitch = preservesPitch;
    } catch {
      // ignore
    }
  }

  private applyPlaybackRateToElement(): void {
    const effectiveTempoBlend =
      this.state.effect === 'original' && !this.state.autoDjMixActive
        ? 1.0
        : this.tempoBlendFactor;
    if (this.activeBackend === 'native_android') {
      setNativePlaybackSpeed(
        getPlaybackRateForEffect(this.state.effect) * effectiveTempoBlend,
        this.state.effect
      );
      return;
    }
    const slotA = this.channels.A;
    const slotB = this.channels.B;
    const slotPlain = this.channels.PLAIN;
    if (slotA) this.applyPlaybackRateToSlot(slotA);
    if (slotB) this.applyPlaybackRateToSlot(slotB);
    if (slotPlain) this.applyPlaybackRateToSlot(slotPlain);

    if (this.activeBackend === 'youtube_iframe' && this.ytPlayer && this.ytPlayerReady) {
      try {
        this.ytPlayer.setPlaybackRate(getPlaybackRateForEffect(this.state.effect));
      } catch {
        // ignore unsupported rate error
      }
    }
  }

  private animateChannelGain(
    slot: AudioChannelSlot,
    fromGain: number,
    toGain: number,
    durationMs: number,
    onDone?: () => void,
    curve: 'linear' | 'exponential' = 'exponential'
  ): void {
    if (slot.volRafId !== null) {
      cancelAnimationFrame(slot.volRafId);
      slot.volRafId = null;
    }
    if (slot.cleanupTimer !== null) {
      window.clearTimeout(slot.cleanupTimer);
      slot.cleanupTimer = null;
    }

    const startGain = Math.max(0, Math.min(1, fromGain));
    const requestedEndGain = Math.max(0, Math.min(1, toGain));
    const isFadingIn = requestedEndGain > startGain;
    const endGain = isFadingIn
      ? Math.min(requestedEndGain, this.getMasterVolumeScale())
      : requestedEndGain;
    slot.currentGain = endGain;

    if (this.ctx && slot.gainNode) {
      try {
        const now = this.ctx.currentTime;
        const rampSec = Math.max(0.01, durationMs / 1000);
        slot.gainNode.gain.cancelScheduledValues(now);
        if (curve === 'exponential') {
          const safeStart = Math.max(0.001, startGain);
          const safeEnd = Math.max(0.001, endGain);
          slot.gainNode.gain.setValueAtTime(safeStart, now);
          slot.gainNode.gain.exponentialRampToValueAtTime(safeEnd, now + rampSec);
        } else {
          const safeLinearStart = startGain <= 0.001 ? 0.001 : startGain;
          slot.gainNode.gain.setValueAtTime(safeLinearStart, now);
          slot.gainNode.gain.linearRampToValueAtTime(endGain, now + rampSec);
        }
        if (isFadingIn) {
          slot.el.volume = this.getMasterVolumeScale();
        }
        slot.cleanupTimer = window.setTimeout(() => {
          slot.cleanupTimer = null;
          if (this.ctx && slot.gainNode && endGain <= 0.001) {
            try {
              slot.gainNode.gain.setValueAtTime(0, this.ctx.currentTime);
            } catch {
              // ignore
            }
          }
          onDone?.();
        }, durationMs + 30);
        return;
      } catch {
        // fall through to HTMLAudioElement.volume animation
      }
    }

    const start = performance.now();
    slot.el.volume = isFadingIn ? Math.min(startGain, this.getMasterVolumeScale()) : startGain;
    const step = (now: number) => {
      const progress = Math.min(1, (now - start) / Math.max(1, durationMs));
      const masterCap = this.getMasterVolumeScale();
      const effectiveEnd = isFadingIn ? Math.min(endGain, masterCap) : endGain;
      let val: number;
      if (curve === 'exponential') {
        const safeStart = Math.max(0.001, startGain);
        const safeEnd = Math.max(0.001, effectiveEnd);
        const expVal = safeStart * Math.pow(safeEnd / safeStart, progress);
        val = effectiveEnd <= 0.001 && progress >= 0.99 ? 0 : expVal;
      } else {
        const eased = 1 - Math.pow(1 - progress, 2.2);
        val = startGain + (effectiveEnd - startGain) * eased;
      }
      const clampedVal = isFadingIn
        ? Math.max(0, Math.min(masterCap, val))
        : Math.max(0, Math.min(1, val));
      slot.currentGain = clampedVal;
      slot.el.volume = clampedVal;
      if (progress < 1) {
        slot.volRafId = requestAnimationFrame(step);
      } else {
        slot.volRafId = null;
        onDone?.();
      }
    };
    slot.volRafId = requestAnimationFrame(step);
  }

  private destroySlotHls(slot: AudioChannelSlot): void {
    if (slot.hls) {
      try {
        slot.hls.destroy();
      } catch {
        // ignore HLS teardown error
      }
      slot.hls = null;
    }
  }

  private stopAndResetSlot(slot: AudioChannelSlot): void {
    const previousUrl = slot.loadedStreamUrl;
    slot.activeToken = -1;
    slot.awaitingMetadataIntroCheck = false;
    slot.resumeAtSec = 0;
    if (slot.volRafId !== null) {
      cancelAnimationFrame(slot.volRafId);
      slot.volRafId = null;
    }
    if (slot.cleanupTimer !== null) {
      window.clearTimeout(slot.cleanupTimer);
      slot.cleanupTimer = null;
    }
    this.destroySlotHls(slot);
    try {
      slot.el.pause();
      slot.el.currentTime = 0;
      slot.el.src = '';
      if (slot.el.hasAttribute('src')) {
        slot.el.removeAttribute('src');
      }
      slot.el.load();
      slot.loadedStreamUrl = null;
      slot.currentGain = 0;
      slot.el.volume = 0;
      if (this.ctx && slot.gainNode) {
        const now = this.ctx.currentTime;
        slot.gainNode.gain.cancelScheduledValues(now);
        slot.gainNode.gain.setValueAtTime(0.0001, now);
      }
    } catch {
      // ignore
    }
    if (previousUrl && previousUrl.startsWith('blob:')) {
      const otherIds = (['A', 'B', 'PLAIN'] as const).filter((cid) => cid !== slot.id);
      const usedElsewhere = otherIds.some(
        (cid) => this.channels[cid]?.loadedStreamUrl === previousUrl
      );
      const incomingTrackUrl = this.currentTrackMeta?.streamUrl;
      if (!usedElsewhere && previousUrl !== incomingTrackUrl) {
        this.revokeBlobUrlSafely(previousUrl);
      }
    }
  }

  private animateYouTubeVolume(
    fromVol: number,
    toVol: number,
    durationMs = AUTO_CROSSFADE_MS
  ): void {
    if (this.ytVolumeRafId !== null) {
      cancelAnimationFrame(this.ytVolumeRafId);
      this.ytVolumeRafId = null;
    }
    const player = this.ytPlayer;
    if (!player || !this.ytPlayerReady || typeof player.setVolume !== 'function') return;

    const isFadingIn = toVol > fromVol;
    const start = performance.now();
    const step = (now: number) => {
      const progress = Math.min(1, (now - start) / Math.max(1, durationMs));
      const eased = 1 - Math.pow(1 - progress, 2.4);
      const maxTarget = Math.round(this.getMasterVolumeScale() * 100);
      const effectiveTo = isFadingIn ? Math.min(toVol, maxTarget) : toVol;
      const vol = Math.round(fromVol + (effectiveTo - fromVol) * eased);
      try {
        player.setVolume?.(Math.max(0, Math.min(100, vol)));
      } catch {
        // ignore
      }
      if (progress < 1) {
        this.ytVolumeRafId = requestAnimationFrame(step);
      } else {
        this.ytVolumeRafId = null;
      }
    };
    this.ytVolumeRafId = requestAnimationFrame(step);
  }

  private startPreEndOutgoingFade(slot: AudioChannelSlot): void {
    if (this.preEndFadeStarted) return;
    this.preEndFadeStarted = true;
    const fromGain = slot.gainNode ? slot.gainNode.gain.value : slot.el.volume;
    this.animateChannelGain(
      slot,
      fromGain,
      0.001,
      AUTO_CROSSFADE_MS,
      undefined,
      'exponential'
    );
  }

  private fadeOutOutgoing(
    durationMs = AUTO_CROSSFADE_MS,
    curve: 'linear' | 'exponential' = 'exponential'
  ): void {
    if (this.outgoingChannelId) {
      const outSlot = this.channels[this.outgoingChannelId];
      const capturedOutId = this.outgoingChannelId;
      this.outgoingChannelId = null;
      if (outSlot && outSlot.el.getAttribute('src') && !outSlot.el.paused) {
        const fromGain = outSlot.gainNode ? outSlot.gainNode.gain.value : outSlot.el.volume;
        this.animateChannelGain(
          outSlot,
          fromGain,
          0.001,
          durationMs,
          () => {
            if (this.activeChannelId !== capturedOutId && outSlot.activeToken === -1) {
              this.stopAndResetSlot(outSlot);
            }
          },
          curve
        );
      } else if (outSlot) {
        this.stopAndResetSlot(outSlot);
      }
    }

    if (this.outgoingBackend === 'youtube_iframe') {
      this.outgoingBackend = null;
      if (this.ytPlayer && this.ytPlayerReady) {
        const fallbackVol = Math.round(this.getMasterVolumeScale() * 100);
        const startVol = (() => {
          try {
            return this.ytPlayer?.getVolume?.() ?? fallbackVol;
          } catch {
            return fallbackVol;
          }
        })();
        this.animateYouTubeVolume(startVol, 0, durationMs);
        if (this.ytStopCleanupTimer !== null) {
          window.clearTimeout(this.ytStopCleanupTimer);
        }
        this.ytStopCleanupTimer = window.setTimeout(() => {
          this.ytStopCleanupTimer = null;
          if (this.activeBackend !== 'youtube_iframe') {
            this.stopYouTubePlayer();
          }
        }, durationMs + 40);
      }
    }
  }

  private completeCrossfadeToIncoming(
    durationMs = AUTO_CROSSFADE_IN_MS,
    curve: 'linear' | 'exponential' = 'linear'
  ): void {
    if (this.transitionMode === 'auto_crossfade') {
      // Finish or run outgoing 1.5s exponential fade-out if not already triggered at remaining <= 1.5s
      this.fadeOutOutgoing(
        this.state.autoDjMixActive ? AUTO_DJ_MIX_CROSSFADE_MS : AUTO_CROSSFADE_MS,
        'exponential'
      );
    } else {
      this.outgoingChannelId = null;
      this.outgoingBackend = null;
    }

    const targetMaster = this.getMasterVolumeScale();
    if (this.activeBackend === 'youtube_iframe') {
      try {
        this.ytPlayer?.setVolume?.(0);
      } catch {
        // ignore
      }
      this.animateYouTubeVolume(0, Math.round(targetMaster * 100), durationMs);
      return;
    }

    const activeSlot = this.getActiveSlot();
    if (activeSlot) {
      activeSlot.el.volume = targetMaster;
      this.animateChannelGain(activeSlot, 0.001, targetMaster, durationMs, undefined, curve);
    }
  }

  public async fadeOutCurrent(durationMs = AUTO_CROSSFADE_MS): Promise<void> {
    if (!this.state.isPlaying) return;
    if (this.activeBackend === 'youtube_iframe') {
      const startVol = Math.round(this.getMasterVolumeScale() * 100);
      this.animateYouTubeVolume(startVol, 0, durationMs);
      await new Promise((r) => setTimeout(r, durationMs));
      return;
    }
    const slot = this.getActiveSlot();
    if (slot) {
      const fromGain = slot.gainNode ? slot.gainNode.gain.value : slot.el.volume;
      this.animateChannelGain(slot, fromGain, 0.001, durationMs, undefined, 'exponential');
      await new Promise((r) => setTimeout(r, durationMs));
    }
  }

  private getEffectiveBaseMasterGain(): number {
    if (this.state.effect === 'slowed_reverb') return 0.86;
    if (this.state.effect === 'bass_boost') return 0.82;
    return 0.88;
  }

  private syncMasterOutputVolume(): void {
    const combinedScale = this.getMasterVolumeScale();
    if (this.activeBackend === 'native_android') {
      setNativeVolume(combinedScale);
    }
    if (this.ctx && this.masterGain) {
      try {
        const now = this.ctx.currentTime;
        const target = this.getEffectiveBaseMasterGain() * combinedScale;
        this.masterGain.gain.cancelScheduledValues(now);
        this.masterGain.gain.setValueAtTime(target, now);
      } catch {
        // ignore
      }
    }

    const activeSlot = this.channels[this.activeChannelId];
    if (activeSlot) {
      if (activeSlot.volRafId === null && !this.needsFadeIn) {
        activeSlot.currentGain = combinedScale;
        if (this.ctx && activeSlot.gainNode) {
          try {
            const now = this.ctx.currentTime;
            activeSlot.gainNode.gain.cancelScheduledValues(now);
            activeSlot.gainNode.gain.setValueAtTime(combinedScale, now);
          } catch {
            // ignore
          }
        }
      }
      activeSlot.el.volume =
        activeSlot.volRafId !== null
          ? Math.min(activeSlot.el.volume, combinedScale)
          : combinedScale;
    }

    if (this.activeBackend === 'youtube_iframe' && this.ytPlayer && this.ytPlayerReady) {
      try {
        if (this.ytVolumeRafId === null && !this.needsFadeIn) {
          this.ytPlayer.setVolume?.(Math.round(combinedScale * 100));
        }
      } catch {
        // ignore
      }
    }
  }

  private applyEffectGraph(): void {
    this.applyPlaybackRateToElement();
    if (
      !this.ctx ||
      !this.dryGain ||
      !this.wetGain ||
      !this.eqHighNode ||
      !this.eqLowNode ||
      !this.eqClarityNode ||
      !this.compressorNode ||
      !this.masterGain
    ) {
      return;
    }

    const now = this.ctx.currentTime;
    const tau = 0.05;
    const nightMode = this.state.nightComfortActive;
    const volScale = Math.max(0, Math.min(1, this.userMasterVolume * this.sleepFadeFactor));
    try {
      if (this.nightComfortFilterNode) {
        this.nightComfortFilterNode.frequency.setTargetAtTime(nightMode ? 4800 : 20000, now, tau);
        this.nightComfortFilterNode.Q.setTargetAtTime(nightMode ? 0.55 : 0.7, now, tau);
      }

      if (this.state.effect === 'slowed_reverb') {
        this.eqLowNode.frequency.setTargetAtTime(75, now, tau);
        this.eqLowNode.gain.setTargetAtTime(2.8, now, tau);
        this.eqClarityNode.gain.setTargetAtTime(nightMode ? -2.2 : -1.5, now, tau);
        this.eqHighNode.frequency.setTargetAtTime(6200, now, tau);
        this.dryGain.gain.setTargetAtTime(0.82, now, tau);
        this.wetGain.gain.setTargetAtTime(0.36, now, tau);
        this.compressorNode.threshold.setTargetAtTime(nightMode ? -22 : -14, now, tau);
        this.compressorNode.ratio.setTargetAtTime(nightMode ? 5.5 : 4, now, tau);
        this.compressorNode.knee.setTargetAtTime(nightMode ? 24 : 12, now, tau);
        this.masterGain.gain.setTargetAtTime((nightMode ? 0.74 : 0.86) * volScale, now, tau);
      } else if (this.state.effect === 'sped_up') {
        this.eqLowNode.frequency.setTargetAtTime(85, now, tau);
        this.eqLowNode.gain.setTargetAtTime(3.2, now, tau);
        this.eqClarityNode.gain.setTargetAtTime(nightMode ? -1.0 : 1.2, now, tau);
        this.eqHighNode.frequency.setTargetAtTime(19000, now, tau);
        this.dryGain.gain.setTargetAtTime(0.98, now, tau);
        this.wetGain.gain.setTargetAtTime(0.04, now, tau);
        this.compressorNode.threshold.setTargetAtTime(nightMode ? -22 : -15, now, tau);
        this.compressorNode.ratio.setTargetAtTime(nightMode ? 5.5 : 4.5, now, tau);
        this.compressorNode.knee.setTargetAtTime(nightMode ? 24 : 12, now, tau);
        this.masterGain.gain.setTargetAtTime((nightMode ? 0.76 : 0.88) * volScale, now, tau);
      } else if (this.state.effect === 'bass_boost') {
        this.eqLowNode.frequency.setTargetAtTime(65, now, tau);
        this.eqLowNode.gain.setTargetAtTime(nightMode ? 4.5 : 7.0, now, tau);
        this.eqClarityNode.gain.setTargetAtTime(nightMode ? -0.5 : 1.8, now, tau);
        this.eqHighNode.frequency.setTargetAtTime(18000, now, tau);
        this.dryGain.gain.setTargetAtTime(0.98, now, tau);
        this.wetGain.gain.setTargetAtTime(0.02, now, tau);
        this.compressorNode.threshold.setTargetAtTime(nightMode ? -24 : -18, now, tau);
        this.compressorNode.ratio.setTargetAtTime(nightMode ? 6.5 : 6.5, now, tau);
        this.compressorNode.knee.setTargetAtTime(nightMode ? 24 : 12, now, tau);
        this.masterGain.gain.setTargetAtTime((nightMode ? 0.72 : 0.82) * volScale, now, tau);
      } else {
        // Pure faithful original master when Night Comfort is off (flat EQ, transparent dynamics, unity gain).
        this.eqLowNode.frequency.setTargetAtTime(75, now, tau);
        this.eqLowNode.gain.setTargetAtTime(0, now, tau);
        this.eqClarityNode.gain.setTargetAtTime(nightMode ? -1.5 : 0, now, tau);
        this.eqHighNode.frequency.setTargetAtTime(nightMode ? 12000 : 20000, now, tau);
        this.dryGain.gain.setTargetAtTime(1.0, now, tau);
        this.wetGain.gain.setTargetAtTime(0, now, tau);
        this.compressorNode.threshold.setTargetAtTime(nightMode ? -20 : 0, now, tau);
        this.compressorNode.ratio.setTargetAtTime(nightMode ? 4 : 1, now, tau);
        this.compressorNode.knee.setTargetAtTime(nightMode ? 20 : 0, now, tau);
        this.masterGain.gain.setTargetAtTime((nightMode ? 0.8 : 1.0) * volScale, now, tau);
      }
    } catch {
      // ignore
    }
  }

  public setLyricsPanelOpen(open: boolean): void {
    this.isLyricsPanelOpen = Boolean(open);
  }

  public getIsLyricsPanelOpen(): boolean {
    return this.isLyricsPanelOpen;
  }

  public getSpectrumLevels(_barCount = 24): number[] {
    return [];
  }

  public getLowBassLevel(): { level: number; hasLiveAudioData: boolean } {
    return { level: 0, hasLiveAudioData: false };
  }

  private resetVocalOnsetMetrics(): void {
    // AnalyserNode FFT processing removed for battery efficiency.
  }

  public getVocalBandMetrics(): VocalBandMetrics {
    return { ...this.emptyVocalMetrics, ambientFloor: this.vocalAmbientFloor };
  }

  public getVocalBandEnergy(): number {
    return 0;
  }

  public getMusicEnergy(): number {
    return 0;
  }

  public getRmsAmplitude(): number {
    return 0;
  }

  private hasSignalObservationForSlot(slot: AudioChannelSlot | null | undefined): boolean {
    if (this.hasObservedWebAudioSignal) return true;
    const url = slot?.loadedStreamUrl || '';
    return (
      url.startsWith('/api/audio-proxy') ||
      url.startsWith('blob:') ||
      url.startsWith('data:')
    );
  }

  private resolveInitialSkipIntroSec(_track: Track | null): number {
    // Always start newly loaded tracks from 0:00 so playback never jumps ahead unexpectedly
    return 0;
  }

  private checkSponsorBlockSkip(_curSec: number): boolean {
    // Do not auto-jump mid-track via SponsorBlock segments
    return false;
  }

  private resetIntroOutroTrimState(): void {
    this.stopTrimAndOutroMonitor();
    this.resetVocalOnsetMetrics();
    this.skippedSegmentKeys.clear();
    this.lyricBounds = {};
    this.trackLyricLines = [];
    this.introTrimApplied = false;
    this.introSeekResolvedForToken = false;
    this.hasStartedPlaybackForToken = false;
    this.introMusicDetected = false;
    this.userSeekedManually = false;
    this.introSilenceMs = 0;
    this.lastIntroSeekAt = 0;
    this.outroSilenceMs = 0;
    this.preEndFadeStarted = false;
    this.smartHookStartTime = null;
    this.smartHookEndTime = null;
    this.smartHookHandledForTrack = false;
    this.lastHookTickEmitAt = 0;
    this.state.smartHookRemainingSec = null;
    this.hasObservedWebAudioSignal = false;
    this.lastTrimMonitorAt = 0;
    this.pausedAtSec = 0;
  }

  public crossfadeToNextTrack(): void {
    const now = Date.now();
    if (this.isFadingOutForEnd) return;
    if (now - this.lastCrossfadeEndAt < 1200) return;
    this.lastCrossfadeEndAt = now;
    const tokenBefore = this.activePlaybackToken;
    const trackBefore = this.loadedTrackId;
    this.isFadingOutForEnd = true;
    this.stopTrimAndOutroMonitor();
    this.onEndedCallback?.();
    if (this.activePlaybackToken === tokenBefore && this.loadedTrackId === trackBefore) {
      this.isFadingOutForEnd = false;
    }
  }

  private tryApplySmartHookForActiveTrack(): boolean {
    if (!this.state.smartHookActive || this.smartHookHandledForTrack || this.userSeekedManually) {
      return false;
    }

    if (this.activeBackend === 'youtube_iframe' && this.ytPlayer && this.ytPlayerReady) {
      try {
        const dur = this.getEffectiveTrackDuration(this.ytPlayer.getDuration() || this.state.duration);
        const win = computeSmartHookWindow(dur, this.trackLyricLines);
        this.smartHookStartTime = win.startTime;
        this.smartHookEndTime = win.endTime;
        this.smartHookHandledForTrack = true;
        const cur = this.ytPlayer.getCurrentTime();
        if (Math.abs(cur - win.startTime) > 1.2) {
          this.ytPlayer.seekTo(win.startTime, true);
          this.state.currentTime = win.startTime;
        }
        this.state.smartHookRemainingSec = Math.ceil(Math.max(0, win.endTime - win.startTime));
        this.emit();
        return true;
      } catch {
        return false;
      }
    }

    const slot = this.getActiveSlot();
    if (!slot || !slot.el.getAttribute('src') || slot.el.readyState < 1) return false;
    const dur = this.getEffectiveTrackDuration(
      Number.isFinite(slot.el.duration) && slot.el.duration > 0
        ? slot.el.duration
        : this.state.duration
    );
    const win = computeSmartHookWindow(dur, this.trackLyricLines);
    this.smartHookStartTime = win.startTime;
    this.smartHookEndTime = win.endTime;
    this.smartHookHandledForTrack = true;
    try {
      if (Math.abs((slot.el.currentTime || 0) - win.startTime) > 1.2) {
        slot.el.currentTime = win.startTime;
        this.state.currentTime = win.startTime;
      }
      this.state.smartHookRemainingSec = Math.ceil(
        Math.max(0, win.endTime - (slot.el.currentTime || win.startTime))
      );
      this.emit();
      return true;
    } catch {
      return false;
    }
  }

  private tryApplyLrcIntroSkipForActiveTrack(): void {
    if (this.hasStartedPlaybackForToken || this.introSeekResolvedForToken) {
      return;
    }
    if (this.state.smartHookActive) {
      if (this.tryApplySmartHookForActiveTrack()) {
        this.introSeekResolvedForToken = true;
        return;
      }
    }
    // Always play from 0:00 unless the user explicitly enabled "Putar Reff Saja" (Smart Hook)
    this.introTrimApplied = true;
    this.introSeekResolvedForToken = true;
  }

  private syncOfficialDurationFromTrack(track: Track): void {
    const verified =
      typeof track.officialDuration === 'number' &&
      Number.isFinite(track.officialDuration) &&
      track.officialDuration > 45
        ? Math.round(track.officialDuration)
        : track.source !== 'piped' &&
          Number.isFinite(track.duration) &&
          track.duration > 45
        ? Math.round(track.duration)
        : 0;
    this.officialDurationSec = verified;
  }

  private getEffectiveTrackDuration(rawStreamDuration: number): number {
    if (this.officialDurationSec > 45) {
      if (
        !Number.isFinite(rawStreamDuration) ||
        rawStreamDuration <= 0 ||
        rawStreamDuration < Math.max(45, this.officialDurationSec - 15)
      ) {
        return this.officialDurationSec;
      }
      return rawStreamDuration;
    }
    if (Number.isFinite(rawStreamDuration) && rawStreamDuration > 0) {
      return rawStreamDuration;
    }
    return this.state.duration > 0 ? this.state.duration : this.officialDurationSec;
  }

  public setTrackOfficialDuration(
    trackId: string,
    officialDurationSec: number,
    expectedToken?: number
  ): void {
    if (this.loadedTrackId !== trackId) return;
    if (typeof expectedToken === 'number' && expectedToken !== this.activePlaybackToken) return;
    if (!Number.isFinite(officialDurationSec) || officialDurationSec <= 45) return;
    this.officialDurationSec = Math.round(officialDurationSec);
    if (
      this.state.duration <= 0 ||
      this.state.duration < Math.max(45, this.officialDurationSec - 15)
    ) {
      this.state.duration = this.officialDurationSec;
      this.emit();
    }
  }

  public setTrackLyricBounds(
    trackId: string,
    bounds: LyricBoundaryTimes,
    expectedToken?: number,
    lyricLines?: Array<{ time: number; text: string }>,
    officialDurationSec?: number
  ): void {
    if (this.loadedTrackId !== trackId) return;
    if (typeof expectedToken === 'number' && expectedToken !== this.activePlaybackToken) return;
    this.lyricBounds = { ...bounds };
    if (lyricLines && lyricLines.length > 0) {
      this.trackLyricLines = lyricLines;
    }
    if (
      typeof officialDurationSec === 'number' &&
      Number.isFinite(officialDurationSec) &&
      officialDurationSec > 45
    ) {
      this.officialDurationSec = Math.round(officialDurationSec);
      if (
        this.state.duration <= 0 ||
        this.state.duration < Math.max(45, this.officialDurationSec - 15)
      ) {
        this.state.duration = this.officialDurationSec;
        this.emit();
      }
    }
    if (
      !this.hasStartedPlaybackForToken &&
      !this.introSeekResolvedForToken &&
      !this.state.isPlaying &&
      this.state.currentTime < 0.8
    ) {
      this.tryApplyLrcIntroSkipForActiveTrack();
    }
  }

  private stopTrimAndOutroMonitor(): void {
    if (this.trimMonitorTimerId !== null && typeof window !== 'undefined') {
      window.clearInterval(this.trimMonitorTimerId);
      this.trimMonitorTimerId = null;
    }
    this.lastTrimMonitorAt = 0;
  }

  private startTrimAndOutroMonitor(): void {
    if (typeof window === 'undefined' || this.trimMonitorTimerId !== null) return;
    this.lastTrimMonitorAt = performance.now();

    const step = () => {
      if (
        this.activeBackend !== 'html_audio' ||
        !this.userIntentPlay ||
        !this.wantsPlay ||
        !this.state.isPlaying ||
        this.state.isLoading ||
        this.isFadingOutForEnd
      ) {
        this.stopTrimAndOutroMonitor();
        return;
      }

      const slot = this.channels[this.activeChannelId];
      if (
        !slot ||
        slot.activeToken !== this.activePlaybackToken ||
        !(slot.loadedStreamUrl || slot.el.getAttribute('src')) ||
        slot.el.paused
      ) {
        this.stopTrimAndOutroMonitor();
        return;
      }

      const now = performance.now();
      const dtMs = Math.min(350, Math.max(0, now - (this.lastTrimMonitorAt || now)));
      this.lastTrimMonitorAt = now;

      const cur = slot.el.currentTime || 0;
      if (this.checkSponsorBlockSkip(cur)) {
        return;
      }

      const rawDur =
        Number.isFinite(slot.el.duration) && slot.el.duration > 0
          ? slot.el.duration
          : this.state.duration;

      // Smart Hook Mode ("Putar Reff Saja"): 35-second climax window then smooth crossfade to next song's Reff
      if (this.state.smartHookActive) {
        if (!this.smartHookHandledForTrack && !this.userSeekedManually) {
          this.tryApplySmartHookForActiveTrack();
        }
        if (typeof this.smartHookEndTime === 'number') {
          const remaining = Math.max(0, this.smartHookEndTime - cur);
          const ceilRem = Math.ceil(remaining);
          if (
            ceilRem !== this.state.smartHookRemainingSec &&
            now - this.lastHookTickEmitAt >= 200
          ) {
            this.lastHookTickEmitAt = now;
            this.state.smartHookRemainingSec = ceilRem;
            this.emitProgress();
          }
          if (cur >= this.smartHookEndTime) {
            this.state.smartHookRemainingSec = 0;
            this.crossfadeToNextTrack();
            return;
          }
        }
        return;
      }

      // Layer 3: True Dual-Deck Crossfade Pre-Fade (1.5s before end) + Strict End Advance (<= 0.8s or onended)
      if (
        cur > OUTRO_MIN_ELAPSED_SEC &&
        rawDur > OUTRO_MIN_ELAPSED_SEC &&
        (this.officialDurationSec <= 45 || rawDur >= Math.max(45, this.officialDurationSec - 15))
      ) {
        const remaining = Math.max(0, rawDur - cur);
        if (!this.preEndFadeStarted && remaining <= AUTO_CROSSFADE_LEAD_SEC) {
          this.startPreEndOutgoingFade(slot);
        }
        const outroDecision = evaluateOutroCrossfadeTrigger({
          currentTime: cur,
          duration: rawDur,
          rms: 1,
          hasSignalObservation: false,
          outroSilenceMs: 0,
          dtMs,
          alreadyTriggered: this.isFadingOutForEnd,
          triggerLeadSec: OUTRO_END_ADVANCE_SEC,
        });
        if (outroDecision.shouldTrigger) {
          this.crossfadeToNextTrack();
        }
      }
    };

    // Lightweight 4Hz (250ms) monitor eliminates continuous 60fps background polling overhead
    this.trimMonitorTimerId = window.setInterval(step, 250);
  }

  public getActiveAudioElement(): HTMLAudioElement | null {
    if (this.activeBackend !== 'html_audio') return null;
    const slot = this.channels[this.activeChannelId];
    if (!slot || !slot.el.getAttribute('src')) return null;
    return slot.el;
  }

  public getActiveStreamUrl(): string {
    if (this.activeBackend === 'native_android') {
      return this.nativeActiveUrl || this.currentUrls.find((u) => /^https?:\/\//i.test(u)) || '';
    }
    if (this.activeBackend === 'html_audio') {
      const slot = this.channels[this.activeChannelId];
      const loaded = slot?.loadedStreamUrl || slot?.el.getAttribute('src') || '';
      if (loaded && /^https?:\/\//i.test(loaded)) {
        return loaded;
      }
    }
    const candidate = this.currentUrls.find((u) => /^https?:\/\//i.test(u));
    return candidate || '';
  }

  public getHardwareOutputLatency(): number {
    const ctxWithLatency = this.ctx as
      | (AudioContext & {
          outputLatency?: number;
          getOutputTimestamp?: () => { contextTime?: number; performanceTime?: number };
        })
      | null;
    if (!ctxWithLatency) return 0;

    let rawLatency = ctxWithLatency.outputLatency || ctxWithLatency.baseLatency || 0;
    if (typeof ctxWithLatency.getOutputTimestamp === 'function') {
      try {
        const ts = ctxWithLatency.getOutputTimestamp();
        if (
          ts &&
          typeof ts.contextTime === 'number' &&
          Number.isFinite(ts.contextTime) &&
          ts.contextTime > 0 &&
          Number.isFinite(ctxWithLatency.currentTime)
        ) {
          const hwDelta = ctxWithLatency.currentTime - ts.contextTime;
          if (Number.isFinite(hwDelta) && hwDelta >= 0 && hwDelta < 0.6) {
            rawLatency = Math.max(rawLatency, hwDelta);
          }
        }
      } catch {
        // fallback to outputLatency / baseLatency
      }
    }
    return Math.max(0, Math.min(0.6, Number.isFinite(rawLatency) ? rawLatency : 0));
  }

  public getLiveLyricsClock(): {
    time: number;
    playbackRate: number;
    audioMode: SoundEffectMode;
    isPlaying: boolean;
    isBuffering: boolean;
    outputLatency: number;
  } {
    const rate = getPlaybackRateForEffect(this.state.effect);
    const outputLatency = this.getHardwareOutputLatency();

    if (this.activeBackend === 'html_audio') {
      const slot = this.channels[this.activeChannelId];
      if (slot && slot.el.getAttribute('src')) {
        const rawTime = Number.isFinite(slot.el.currentTime)
          ? slot.el.currentTime
          : this.state.currentTime;
        // Compensate hardware output delay only when audio genuinely flows through Web Audio graph
        const isWebAudioRouted = Boolean(
          slot.sourceNode && this.ctx && this.ctx.state === 'running'
        );
        const appliedLatency = isWebAudioRouted ? Math.min(0.25, outputLatency) : 0;
        const compensatedTime = Math.max(0, rawTime - appliedLatency);
        const isBuffering =
          slot.el.seeking ||
          slot.el.readyState < 2 ||
          (slot.el.paused && this.state.isLoading);
        const isPlaying = !slot.el.paused && !slot.el.seeking && slot.el.readyState >= 2;
        return {
          time: compensatedTime,
          playbackRate: slot.el.playbackRate || rate,
          audioMode: this.state.effect,
          isPlaying,
          isBuffering,
          outputLatency: appliedLatency,
        };
      }
    }
    if (this.activeBackend === 'youtube_iframe' && this.ytPlayer && this.ytPlayerReady) {
      try {
        const t = this.ytPlayer.getCurrentTime();
        const ytState = this.ytPlayer.getPlayerState();
        const BUFFERING = window.YT?.PlayerState?.BUFFERING ?? 3;
        const isBuffering = ytState === BUFFERING || this.state.isLoading;
        return {
          time: Math.max(0, (Number.isFinite(t) && t >= 0 ? t : this.state.currentTime) - outputLatency),
          playbackRate: rate,
          audioMode: this.state.effect,
          isPlaying: this.state.isPlaying && !isBuffering,
          isBuffering,
          outputLatency,
        };
      } catch {
        // fallback to snapshot
      }
    }
    if (this.activeBackend === 'native_android') {
      const isPlaying = this.state.isPlaying && !this.state.isLoading;
      let liveTime = this.state.currentTime;
      if (isPlaying && this.nativeLastTickPerfMs > 0 && typeof performance !== 'undefined') {
        const elapsedSec = Math.max(0, Math.min(1.5, (performance.now() - this.nativeLastTickPerfMs) / 1000));
        liveTime += elapsedSec * rate;
        if (this.state.duration > 0) {
          liveTime = Math.min(this.state.duration, liveTime);
        }
      }
      return {
        time: Math.max(0, liveTime),
        playbackRate: rate,
        audioMode: this.state.effect,
        isPlaying,
        isBuffering: this.state.isLoading,
        outputLatency: 0,
      };
    }
    return {
      time: Math.max(0, this.state.currentTime - outputLatency),
      playbackRate: rate,
      audioMode: this.state.effect,
      isPlaying: this.state.isPlaying && !this.state.isLoading,
      isBuffering: this.state.isLoading,
      outputLatency,
    };
  }

  private crossfadeSpatialBypass(enabled: boolean, fadeSec = EIGHT_D_BYPASS_FADE_SEC): void {
    if (!this.ctx || !this.originalBusGain || !this.spatialBusGain) return;
    try {
      const now = this.ctx.currentTime;
      const targetOriginal = enabled ? 0 : 1;
      const targetSpatial = enabled ? 1 : 0;

      const origParam = this.originalBusGain.gain;
      origParam.cancelScheduledValues(now);
      origParam.setValueAtTime(origParam.value, now);
      origParam.linearRampToValueAtTime(targetOriginal, now + fadeSec);

      const spatialParam = this.spatialBusGain.gain;
      spatialParam.cancelScheduledValues(now);
      spatialParam.setValueAtTime(spatialParam.value, now);
      spatialParam.linearRampToValueAtTime(targetSpatial, now + fadeSec);
    } catch {
      // ignore Web Audio automation edge errors
    }
  }

  private parkSpatialOrbitCenter(): void {
    this.panPhase = 0;
    this.lastPanPerfAt = 0;
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    try {
      if (this.spatialOrbitPanner) {
        this.spatialOrbitPanner.pan.cancelScheduledValues(now);
        this.spatialOrbitPanner.pan.setValueAtTime(0, now);
      }
      if (this.spatialOrbitFilter) {
        this.spatialOrbitFilter.frequency.setTargetAtTime(EIGHT_D_FRONT_LP_HZ, now, 0.05);
      }
      if (this.spatialOrbitDepthGain) {
        this.spatialOrbitDepthGain.gain.setTargetAtTime(EIGHT_D_ORBIT_BASE_GAIN, now, 0.05);
      }
    } catch {
      // ignore
    }
  }

  private update8DLoop(): void {
    if (typeof window === 'undefined') {
      if (!this.state.deviceStatus.eightDActive) {
        this.parkSpatialOrbitCenter();
      }
      return;
    }

    if (this.eightDFadeOutTimer !== null) {
      window.clearTimeout(this.eightDFadeOutTimer);
      this.eightDFadeOutTimer = null;
    }

    if (!this.state.deviceStatus.eightDActive) {
      this.eightDFadeOutTimer = window.setTimeout(() => {
        this.eightDFadeOutTimer = null;
        if (this.state.deviceStatus.eightDActive) return;
        if (this.panTimerId !== null) {
          window.clearInterval(this.panTimerId);
          this.panTimerId = null;
        }
        this.parkSpatialOrbitCenter();
      }, Math.round(EIGHT_D_BYPASS_FADE_SEC * 1000) + 40);
      return;
    }

    if (this.panTimerId !== null) {
      return;
    }

    this.lastPanPerfAt = performance.now();

    this.panTimerId = window.setInterval(() => {
      if (!this.state.deviceStatus.eightDActive && this.eightDFadeOutTimer === null) {
        if (this.panTimerId !== null) {
          window.clearInterval(this.panTimerId);
          this.panTimerId = null;
        }
        return;
      }
      if (typeof document !== 'undefined' && document.hidden) return;
      const nowMs = performance.now();
      const dtSec =
        this.lastPanPerfAt > 0
          ? Math.min(0.15, Math.max(0.01, (nowMs - this.lastPanPerfAt) / 1000))
          : 0.06;
      this.lastPanPerfAt = nowMs;

      if (
        this.activeBackend === 'html_audio' &&
        this.state.isPlaying &&
        this.spatialOrbitPanner &&
        this.ctx
      ) {
        this.panPhase =
          (this.panPhase + 2 * Math.PI * EIGHT_D_ORBIT_HZ * dtSec) % (Math.PI * 2);
        const orbit = computeSpatial8DOrbitState(this.panPhase);
        const now = this.ctx.currentTime;
        try {
          this.spatialOrbitPanner.pan.setValueAtTime(orbit.pan, now);
          if (this.spatialOrbitFilter) {
            this.spatialOrbitFilter.frequency.setValueAtTime(orbit.airLowpassHz, now);
          }
          if (this.spatialOrbitDepthGain) {
            this.spatialOrbitDepthGain.gain.setValueAtTime(orbit.orbitGain, now);
          }
        } catch {
          // ignore
        }
      }
    }, 60);
  }

  private isWebProxyOrigin(): boolean {
    if (typeof window === 'undefined') return false;
    try {
      if (typeof Capacitor?.isNativePlatform === 'function' && Capacitor.isNativePlatform()) {
        return false;
      }
    } catch {
      // ignore outside Capacitor runtime
    }
    return (
      (window.location.protocol === 'http:' || window.location.protocol === 'https:') &&
      !window.location.origin.includes('capacitor://') &&
      !window.location.origin.includes('ionic://')
    );
  }

  private buildCandidateUrls(track: Track): string[] {
    const rawList = [track.streamUrl, ...(track.fallbackUrls || [])].filter(
      (u): u is string => Boolean(u) && !isPreviewAudioUrl(u)
    );

    const uniqueRaw = Array.from(new Set(rawList));
    const urls: string[] = [];
    const canProxy = this.isWebProxyOrigin();

    for (const raw of uniqueRaw) {
      if (raw.startsWith('blob:') || raw.startsWith('data:') || raw.startsWith('/api/audio-proxy')) {
        urls.push(raw);
        continue;
      }
      const lowerRaw = raw.toLowerCase();
      const preferProxyFirst =
        canProxy &&
        raw.startsWith('https://') &&
        (lowerRaw.includes('media-streaming.soundcloud.cloud') ||
          lowerRaw.includes('sndcdn.com') ||
          lowerRaw.includes('bilivideo.com') ||
          lowerRaw.includes('bilivideo.cn') ||
          lowerRaw.includes('biliapi.net') ||
          lowerRaw.includes('mirrorakam.akamaized.net') ||
          lowerRaw.includes('.m3u8'));
      const proxiedUrl =
        canProxy && raw.startsWith('https://')
          ? `/api/audio-proxy?url=${encodeURIComponent(raw)}`
          : null;

      if (preferProxyFirst && proxiedUrl) {
        urls.push(proxiedUrl);
        urls.push(raw);
      } else {
        urls.push(raw);
        if (proxiedUrl) {
          urls.push(proxiedUrl);
        }
      }
    }

    return Array.from(new Set(urls));
  }

  private loadYouTubeIframeApi(): Promise<boolean> {
    if (typeof window === 'undefined') return Promise.resolve(false);
    if (window.YT?.Player) return Promise.resolve(true);
    if (this.ytApiPromise) return this.ytApiPromise;

    this.ytApiPromise = new Promise<boolean>((resolve) => {
      let done = false;
      const finish = (ok: boolean) => {
        if (done) return;
        done = true;
        resolve(ok);
      };

      const timeout = window.setTimeout(() => finish(Boolean(window.YT?.Player)), 6500);

      const prevReady = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        try {
          prevReady?.();
        } catch {
          // ignore
        }
        window.clearTimeout(timeout);
        finish(true);
      };

      const existing = document.querySelector('script[data-soundway-yt-api="1"]');
      if (!existing) {
        const script = document.createElement('script');
        script.src = 'https://www.youtube.com/iframe_api';
        script.async = true;
        script.dataset.soundwayYtApi = '1';
        script.onerror = () => {
          window.clearTimeout(timeout);
          finish(false);
        };
        document.head.appendChild(script);
      }
    });

    return this.ytApiPromise;
  }

  private ensureHiddenYouTubeHost(): HTMLElement | null {
    if (typeof document === 'undefined') return null;
    let host = document.getElementById('soundway-yt-engine-host');
    if (!host) {
      host = document.createElement('div');
      host.id = 'soundway-yt-engine-host';
      host.setAttribute('aria-hidden', 'true');
      host.style.cssText =
        'position:fixed;bottom:0;left:0;width:1px;height:1px;opacity:0.001;pointer-events:none;overflow:hidden;z-index:-1;';
      document.body.appendChild(host);
    }

    let target = document.getElementById('soundway-yt-player-frame');
    if (!target) {
      target = document.createElement('div');
      target.id = 'soundway-yt-player-frame';
      host.appendChild(target);
    }
    return target;
  }

  private ensureYouTubePlayer(): Promise<YTPlayerInstance | null> {
    if (this.ytPlayer && this.ytPlayerReady) {
      return Promise.resolve(this.ytPlayer);
    }
    if (this.ytPlayerPromise) return this.ytPlayerPromise;

    this.ytPlayerPromise = (async () => {
      const apiLoaded = await this.loadYouTubeIframeApi();
      const YT = window.YT;
      if (!apiLoaded || !YT?.Player) {
        this.ytPlayerPromise = null;
        return null;
      }

      const mountEl = this.ensureHiddenYouTubeHost();
      if (!mountEl) {
        this.ytPlayerPromise = null;
        return null;
      }

      return await new Promise<YTPlayerInstance | null>((resolve) => {
        let settled = false;
        const finish = (player: YTPlayerInstance | null) => {
          if (settled) return;
          settled = true;
          resolve(player);
        };

        const initTimer = window.setTimeout(() => {
          if (!this.ytPlayerReady) {
            this.ytPlayerPromise = null;
            finish(null);
          }
        }, 7000);

        try {
          this.ytPlayer = new YT.Player(mountEl, {
            width: 1,
            height: 1,
            playerVars: {
              autoplay: 1,
              controls: 0,
              disablekb: 1,
              fs: 0,
              iv_load_policy: 3,
              modestbranding: 1,
              playsinline: 1,
              rel: 0,
              enablejsapi: 1,
              origin: window.location.origin,
            },
            events: {
              onReady: (ev) => {
                window.clearTimeout(initTimer);
                this.ytPlayerReady = true;
                const iframe = document.querySelector(
                  '#soundway-yt-engine-host iframe'
                ) as HTMLIFrameElement | null;
                if (iframe) {
                  iframe.tabIndex = -1;
                  iframe.allow = 'autoplay; encrypted-media';
                  iframe.setAttribute('aria-hidden', 'true');
                  iframe.style.pointerEvents = 'none';
                }
                finish(ev.target);
              },
              onStateChange: (ev) => {
                this.handleYouTubeStateChange(ev.data, ev.target);
              },
              onError: (ev) => {
                this.handleYouTubeError(ev?.data);
              },
            },
          });
        } catch {
          window.clearTimeout(initTimer);
          this.ytPlayerPromise = null;
          finish(null);
        }
      });
    })();

    return this.ytPlayerPromise;
  }

  private clearYouTubeTimers(): void {
    if (this.ytProgressTimer !== null) {
      window.clearInterval(this.ytProgressTimer);
      this.ytProgressTimer = null;
    }
    if (this.ytStallTimer !== null) {
      window.clearTimeout(this.ytStallTimer);
      this.ytStallTimer = null;
    }
    if (this.ytResumeWatchdogTimer !== null) {
      window.clearTimeout(this.ytResumeWatchdogTimer);
      this.ytResumeWatchdogTimer = null;
    }
  }

  private stopYouTubePlayer(): void {
    this.clearYouTubeTimers();
    if (this.ytAutoResumeTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.ytAutoResumeTimer);
      this.ytAutoResumeTimer = null;
    }
    this.stopSilentKeepAliveAudio();
    if (this.ytPlayer && this.ytPlayerReady) {
      try {
        this.ytPlayer.stopVideo();
      } catch {
        try {
          this.ytPlayer.pauseVideo();
        } catch {
          // ignore
        }
      }
    }
  }

  private startYouTubeProgressLoop(): void {
    this.clearYouTubeTimers();
    this.ytProgressTimer = window.setInterval(() => {
      if (this.activeBackend !== 'youtube_iframe' || !this.ytPlayer || !this.ytPlayerReady) {
        return;
      }
      try {
        const cur = this.ytPlayer.getCurrentTime();
        const rawDur = this.ytPlayer.getDuration();
        if (Number.isFinite(cur) && cur >= 0) {
          if (cur > 0.25 && this.state.isPlaying) {
            this.pausedAtSec = cur;
          }
          this.state.currentTime = cur;
          if (
            cur > 0.15 &&
            this.userIntentPlay &&
            this.wantsPlay &&
            (!this.state.isPlaying || this.state.isLoading || this.lastStreamErrorReason)
          ) {
            this.lastStreamErrorReason = '';
            this.failoverTotalStartMs = 0;
            this.reconnectAttempts = 0;
            this.hasStartedPlaybackForToken = true;
            this.state.isPlaying = true;
            this.state.isLoading = false;
            this.emit();
          }
        }
        const prevDur = this.state.duration;
        const effectiveDur = this.getEffectiveTrackDuration(rawDur);
        if (Number.isFinite(effectiveDur) && effectiveDur > 0) {
          this.state.duration = effectiveDur;
        }
        if (
          this.userIntentPlay &&
          this.wantsPlay &&
          effectiveDur > OUTRO_MIN_ELAPSED_SEC &&
          cur > OUTRO_MIN_ELAPSED_SEC &&
          this.state.isPlaying &&
          !this.isFadingOutForEnd &&
          effectiveDur - cur <= OUTRO_END_ADVANCE_SEC
        ) {
          this.crossfadeToNextTrack();
        }
        if (Math.abs(this.state.duration - prevDur) >= 1) {
          this.emit();
        } else {
          this.emitProgress();
        }
      } catch {
        // ignore
      }
    }, 100);
  }

  private handleYouTubeStateChange(ytState: number, player: YTPlayerInstance): void {
    const PS = window.YT?.PlayerState;
    const PLAYING = PS?.PLAYING ?? 1;
    const PAUSED = PS?.PAUSED ?? 2;
    const BUFFERING = PS?.BUFFERING ?? 3;
    const CUED = PS?.CUED ?? 5;
    const ENDED = PS?.ENDED ?? 0;

    if (
      this.activeBackend !== 'youtube_iframe' ||
      this.ytActiveToken !== this.activePlaybackToken
    ) {
      if (ytState === PLAYING || ytState === CUED) {
        this.stopYouTubePlayer();
      }
      return;
    }

    if (ytState === CUED) {
      if (!this.userIntentPlay || !this.wantsPlay) {
        this.state.isLoading = false;
        this.state.isPlaying = false;
        this.emit();
        return;
      }
      try {
        player.setPlaybackRate(getPlaybackRateForEffect(this.state.effect));
        player.playVideo();
      } catch {
        // ignore
      }
      return;
    }

    if (ytState === PLAYING) {
      if (this.ytStallTimer !== null) {
        window.clearTimeout(this.ytStallTimer);
        this.ytStallTimer = null;
      }
      if (this.ytResumeWatchdogTimer !== null) {
        window.clearTimeout(this.ytResumeWatchdogTimer);
        this.ytResumeWatchdogTimer = null;
      }
      this.isFadingOutForEnd = false;
      this.failoverTotalStartMs = 0;
      this.reconnectAttempts = 0;
      if (this.needsFadeIn) {
        this.needsFadeIn = false;
        this.completeCrossfadeToIncoming(this.fadeInDurationMs, this.fadeInCurve);
      } else {
        try {
          player.setVolume?.(Math.round(this.getMasterVolumeScale() * 100));
        } catch {
          // ignore
        }
      }
      try {
        player.setPlaybackRate(getPlaybackRateForEffect(this.state.effect));
        const dur = player.getDuration();
        if (Number.isFinite(dur) && dur > 0) {
          const trackTitleLower = (this.currentTrackMeta?.title || '').toLowerCase();
          const allowsExtended =
            /\b(official\s+(music\s+)?video|music\s+video|video\s+klip|mv|live|concert|extended|medley|mix|mashup|slowed|sped|nightcore)\b/i.test(
              trackTitleLower
            );
          if (
            !this.hasStartedPlaybackForToken &&
            !allowsExtended &&
            this.officialDurationSec > 45 &&
            dur > 45 &&
            Math.abs(dur - this.officialDurationSec) > 35 &&
            this.ytCandidateIndex + 1 < this.ytCandidateIds.length
          ) {
            void this.tryYouTubeFallback(this.ytCandidateIndex + 1, this.ytActiveToken);
            return;
          }
          this.state.duration = this.getEffectiveTrackDuration(dur);
        }
      } catch {
        // ignore
      }
      this.hasStartedPlaybackForToken = true;
      this.lastStreamErrorReason = '';
      this.state.isPlaying = true;
      this.state.isLoading = false;
      this.startSilentKeepAliveAudio();
      if (this.ytAutoResumeTimer !== null && typeof window !== 'undefined') {
        window.clearTimeout(this.ytAutoResumeTimer);
        this.ytAutoResumeTimer = null;
      }
      this.tryApplyLrcIntroSkipForActiveTrack();
      this.startYouTubeProgressLoop();
      this.emit();
    } else if (ytState === PAUSED) {
      try {
        const curYt = player.getCurrentTime();
        if (Number.isFinite(curYt) && curYt > 0.25) {
          this.pausedAtSec = curYt;
          this.state.currentTime = curYt;
        }
      } catch {
        // ignore
      }
      if (this.userIntentPlay && this.wantsPlay) {
        try {
          player.playVideo();
        } catch {
          // ignore
        }
        this.startSilentKeepAliveAudio();
        if (this.ytAutoResumeTimer === null && typeof window !== 'undefined') {
          this.ytAutoResumeTimer = window.setTimeout(() => {
            this.ytAutoResumeTimer = null;
            if (
              this.userIntentPlay &&
              this.wantsPlay &&
              this.activeBackend === 'youtube_iframe' &&
              this.ytPlayer &&
              this.ytPlayerReady
            ) {
              try {
                const st = this.ytPlayer.getPlayerState();
                if (st === (window.YT?.PlayerState?.PAUSED ?? 2)) {
                  this.ytPlayer.playVideo();
                }
              } catch {
                // ignore
              }
            }
          }, 350);
        }
        return;
      }
      if (this.ytResumeWatchdogTimer !== null) {
        window.clearTimeout(this.ytResumeWatchdogTimer);
        this.ytResumeWatchdogTimer = null;
      }
      this.stopSilentKeepAliveAudio();
      this.state.isPlaying = false;
      this.state.isLoading = false;
      this.emit();
    } else if (ytState === BUFFERING) {
      if (!this.userIntentPlay || !this.wantsPlay) {
        this.state.isLoading = false;
        this.state.isPlaying = false;
        this.emit();
        return;
      }
      this.state.isLoading = true;
      this.emit();
    } else if (ytState === ENDED) {
      this.clearYouTubeTimers();
      let cur = this.state.currentTime;
      let rawDur = this.state.duration;
      try {
        const ytCur = player.getCurrentTime();
        const ytDur = player.getDuration();
        if (Number.isFinite(ytCur) && ytCur >= 0) cur = ytCur;
        if (Number.isFinite(ytDur) && ytDur > 0) rawDur = ytDur;
      } catch {
        // ignore
      }
      const effectiveDur = this.getEffectiveTrackDuration(rawDur);
      const isPrematureEnd =
        !this.state.smartHookActive &&
        effectiveDur > 45 &&
        cur < effectiveDur - 15;

      if (!this.userIntentPlay || !this.wantsPlay) {
        this.isFadingOutForEnd = false;
        this.state.isPlaying = false;
        this.state.isLoading = false;
        if (cur > 0.25 && isPrematureEnd) {
          this.pausedAtSec = cur;
        }
        this.emit();
        return;
      }

      if (isPrematureEnd && this.ytCandidateIds.length > 0) {
        // Spurious YouTube session-expiry ENDED after long pause -> reload same song at saved position!
        const resumeSec = Math.max(cur, this.pausedAtSec, this.state.currentTime);
        this.pausedAtSec = resumeSec;
        this.failoverTotalStartMs = Date.now();
        this.reconnectAttempts = 0;
        this.state.isLoading = true;
        this.emit();
        const videoId = this.ytCandidateIds[this.ytCandidateIndex] || this.ytCandidateIds[0];
        if (videoId) {
          try {
            player.loadVideoById({
              videoId,
              startSeconds: Math.floor(Math.max(0, resumeSec)),
            });
            player.setPlaybackRate(getPlaybackRateForEffect(this.state.effect));
            player.playVideo();
            this.scheduleYouTubeResumeWatchdog(this.ytActiveToken, resumeSec);
            return;
          } catch {
            void this.tryYouTubeFallback(this.ytCandidateIndex + 1, this.ytActiveToken, resumeSec);
            return;
          }
        }
      }

      this.isFadingOutForEnd = false;
      this.state.isPlaying = false;
      this.state.isLoading = false;
      this.emit();
      this.onEndedCallback?.();
    }
  }

  private scheduleYouTubeResumeWatchdog(token: number, resumeSec: number): void {
    if (this.ytResumeWatchdogTimer !== null) {
      window.clearTimeout(this.ytResumeWatchdogTimer);
      this.ytResumeWatchdogTimer = null;
    }
    this.ytResumeWatchdogTimer = window.setTimeout(() => {
      this.ytResumeWatchdogTimer = null;
      if (
        token !== this.activePlaybackToken ||
        this.activeBackend !== 'youtube_iframe' ||
        !this.userIntentPlay ||
        !this.wantsPlay ||
        !this.ytPlayer ||
        !this.ytPlayerReady
      ) {
        return;
      }
      const PLAYING = window.YT?.PlayerState?.PLAYING ?? 1;
      try {
        const st = this.ytPlayer.getPlayerState();
        if (st === PLAYING) {
          this.state.isPlaying = true;
          this.state.isLoading = false;
          this.startYouTubeProgressLoop();
          this.emit();
          return;
        }
        const videoId = this.ytCandidateIds[this.ytCandidateIndex] || this.ytCandidateIds[0];
        if (videoId) {
          this.ytPlayer.loadVideoById({
            videoId,
            startSeconds: Math.floor(Math.max(0, resumeSec)),
          });
          this.ytPlayer.setPlaybackRate(getPlaybackRateForEffect(this.state.effect));
          this.ytPlayer.playVideo();
          this.ytStallTimer = window.setTimeout(() => {
            if (
              token === this.activePlaybackToken &&
              this.activeBackend === 'youtube_iframe' &&
              this.userIntentPlay &&
              this.wantsPlay &&
              !this.state.isPlaying
            ) {
              void this.tryYouTubeFallback(this.ytCandidateIndex + 1, token, resumeSec);
            }
          }, 5500);
        } else {
          void this.tryYouTubeFallback(0, token, resumeSec);
        }
      } catch {
        void this.tryYouTubeFallback(this.ytCandidateIndex + 1, token, resumeSec);
      }
    }, 2600);
  }

  private handleYouTubeError(errorCode?: number): void {
    if (
      this.activeBackend !== 'youtube_iframe' ||
      this.ytActiveToken !== this.activePlaybackToken
    ) {
      return;
    }
    if (typeof errorCode === 'number' && !this.lastStreamErrorReason) {
      this.lastStreamErrorReason = `YT_ERROR_${errorCode}`;
    }
    if (!this.userIntentPlay || !this.wantsPlay) {
      this.state.isLoading = false;
      this.state.isPlaying = false;
      this.emit();
      return;
    }
    const resumeSec = Math.max(this.pausedAtSec, this.state.currentTime);
    const nextIdx = this.ytCandidateIndex + 1;
    void this.tryYouTubeFallback(nextIdx, this.ytActiveToken, resumeSec);
  }

  private async tryYouTubeFallback(
    index: number,
    token: number,
    resumeAtSec = 0
  ): Promise<void> {
    if (token !== this.activePlaybackToken) return;
    if (index >= this.ytCandidateIds.length) {
      if (this.reconnectAttempts < 1 && this.backupStreamResolver && this.currentTrackMeta) {
        this.reconnectAttempts += 1;
        this.state.isLoading = true;
        this.emit();
        const backup = await this.backupStreamResolver(this.currentTrackMeta, {
          excludeUrls: Array.from(this.failedUrlsForTrack),
          excludeProviders: Array.from(this.failedProvidersForTrack),
          bypassCache: true,
          bypassCircuitBreaker: true,
        }).catch(() => null);
        if (token !== this.activePlaybackToken) return;
        if (backup) {
          const freshVids = (backup.videoIds || []).filter(
            (v) => v && !this.ytCandidateIds.includes(v)
          );
          if (freshVids.length > 0) {
            const resumeIdx = this.ytCandidateIds.length;
            this.ytCandidateIds.push(...freshVids);
            await this.tryYouTubeFallback(resumeIdx, token, resumeAtSec);
            return;
          }
          const freshUrls = (backup.urls || []).filter(
            (u) => u && !this.currentUrls.includes(u) && !this.failedUrlsForTrack.has(u)
          );
          if (freshUrls.length > 0) {
            const nextUrlIdx = this.currentUrls.length;
            this.currentUrls.push(...freshUrls);
            await this.tryLoadUrlAtIndex(nextUrlIdx, token, resumeAtSec);
            return;
          }
        }
      }
      this.handleNoPlayableStream(
        token,
        this.lastStreamErrorReason || 'Semua sumber audio & cadangan gagal'
      );
      return;
    }

    if (this.ytStopCleanupTimer !== null) {
      window.clearTimeout(this.ytStopCleanupTimer);
      this.ytStopCleanupTimer = null;
    }
    this.activeBackend = 'youtube_iframe';
    this.ytActiveToken = token;
    this.ytCandidateIndex = index;
    const videoId = this.ytCandidateIds[index];

    const player = await this.ensureYouTubePlayer();
    if (token !== this.activePlaybackToken) {
      this.stopYouTubePlayer();
      return;
    }
    if (!player) {
      this.handleNoPlayableStream(
        token,
        this.lastStreamErrorReason || 'YouTube IFrame player unavailable'
      );
      return;
    }

    this.clearYouTubeTimers();
    const hasMoreCandidates = index + 1 < this.ytCandidateIds.length;
    this.ytStallTimer = window.setTimeout(() => {
      if (
        token === this.activePlaybackToken &&
        this.activeBackend === 'youtube_iframe' &&
        !this.state.isPlaying &&
        this.state.currentTime <= 0.15
      ) {
        void this.tryYouTubeFallback(index + 1, token, resumeAtSec);
      }
    }, hasMoreCandidates ? 5500 : 8000);

    try {
      if (token !== this.activePlaybackToken) return;
      // Only resume past 0s when recovering an already-playing stream mid-track
      const startSeconds =
        this.hasStartedPlaybackForToken && resumeAtSec > 1 ? Math.floor(resumeAtSec) : 0;
      this.introTrimApplied = true;
      player.setVolume?.(
        this.needsFadeIn ? 0 : Math.round(this.getMasterVolumeScale() * 100)
      );
      player.loadVideoById({
        videoId,
        startSeconds,
      });
      player.setPlaybackRate(getPlaybackRateForEffect(this.state.effect));
      player.playVideo();
    } catch {
      void this.tryYouTubeFallback(index + 1, token, resumeAtSec);
    }
  }

  public hasErrorForTrack(trackId?: string): boolean {
    if (trackId && this.loadedTrackId !== trackId) return false;
    return Boolean(this.lastStreamErrorReason && this.lastStreamErrorReason.trim());
  }

  public hasActiveSourceForTrack(trackId?: string): boolean {
    if (trackId && this.loadedTrackId !== trackId) return false;
    if (this.lastStreamErrorReason && this.lastStreamErrorReason.trim()) return false;
    if (this.activeBackend === 'native_android') {
      return this.nativeAudioActive;
    }
    if (this.activeBackend === 'youtube_iframe') {
      return this.ytPlayerReady && this.ytCandidateIds.length > 0;
    }
    const slot = this.channels[this.activeChannelId];
    return Boolean(slot?.el.getAttribute('src'));
  }

  public isTrackLoading(trackId?: string): boolean {
    if (!this.state.isLoading) return false;
    if (trackId && this.loadedTrackId !== trackId) return false;
    return true;
  }

  private revokeBlobUrlSafely(url: string): void {
    this.ownedBlobUrls.delete(url);
    if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // ignore invalid/already-revoked object URL
      }
    }
  }

  private refreshAnalyserNode(): void {
    // AnalyserNode FFT processing disabled for battery savings.
  }

  private cleanupTrackResourcesOnSwitch(incomingTrack?: Track | null): void {
    this.stopTrimAndOutroMonitor();

    if (this.tempoBlendRafId !== null && typeof cancelAnimationFrame !== 'undefined') {
      cancelAnimationFrame(this.tempoBlendRafId);
      this.tempoBlendRafId = null;
    }

    if (
      this.outgoingBackend !== 'youtube_iframe' &&
      this.ytVolumeRafId !== null &&
      typeof cancelAnimationFrame !== 'undefined'
    ) {
      cancelAnimationFrame(this.ytVolumeRafId);
      this.ytVolumeRafId = null;
    }

    const preserveUrls = new Set<string>();
    if (incomingTrack?.streamUrl) preserveUrls.add(incomingTrack.streamUrl);
    for (const u of incomingTrack?.fallbackUrls || []) {
      if (u) preserveUrls.add(u);
    }
    for (const channelId of ['A', 'B', 'PLAIN'] as const) {
      const slot = this.channels[channelId];
      if (slot?.loadedStreamUrl && (slot.activeToken !== -1 || channelId === this.outgoingChannelId)) {
        preserveUrls.add(slot.loadedStreamUrl);
      }
    }

    for (const blobUrl of Array.from(this.ownedBlobUrls)) {
      if (!preserveUrls.has(blobUrl)) {
        this.revokeBlobUrlSafely(blobUrl);
      }
    }

    this.refreshAnalyserNode();
  }

  public stopAllChannelsImmediate(nextToken?: number): number {
    const token =
      typeof nextToken === 'number' ? nextToken : ++this.activePlaybackToken;
    this.activePlaybackToken = token;
    this.ytActiveToken = -1;

    if (this.ytStopCleanupTimer !== null) {
      window.clearTimeout(this.ytStopCleanupTimer);
      this.ytStopCleanupTimer = null;
    }
    if (this.ytVolumeRafId !== null) {
      cancelAnimationFrame(this.ytVolumeRafId);
      this.ytVolumeRafId = null;
    }
    this.clearYouTubeTimers();
    this.stopYouTubePlayer();

    for (const channelId of ['A', 'B', 'PLAIN'] as const) {
      const slot = this.channels[channelId];
      if (slot) {
        this.stopAndResetSlot(slot);
      }
    }
    if (this.activeChannelId === 'PLAIN') {
      this.activeChannelId = 'A';
    }
    this.forcePlainUrl = null;

    this.clearStallWatchdog();
    this.stopBackgroundKeepAlive();
    this.stopNativeProgressTicker();
    if (isNativeAndroidPlatform()) {
      stopNativePlaybackImmediateForSwitch();
    }
    this.nativeAudioActive = false;
    this.nativeActiveUrl = '';
    this.nativeLastTickPerfMs = 0;
    this.outgoingChannelId = null;
    this.outgoingBackend = null;
    this.isFadingOutForEnd = false;
    this.officialDurationSec = 0;
    this.resetIntroOutroTrimState();
    this.cleanupTrackResourcesOnSwitch(null);
    this.transitionMode = 'manual';
    this.needsFadeIn = false;
    this.fadeInDurationMs = MANUAL_ATTACK_FADEIN_MS;
    this.fadeInCurve = 'linear';
    this.wantsPlay = false;
    this.userIntentPlay = false;
    this.reconnectAttempts = 0;
    this.reconnectInFlight = false;
    this.currentUrls = [];
    this.urlIndex = 0;
    this.ytCandidateIds = [];
    this.ytCandidateIndex = 0;
    this.activeBackend = isNativeAndroidPlatform() ? 'native_android' : 'html_audio';

    this.state.isPlaying = false;
    this.state.currentTime = 0;
    this.state.usingFallbackSynth = false;
    this.emit();
    return token;
  }

  private stopAllChannelsWithMicroFade(nextToken: number): void {
    this.activePlaybackToken = nextToken;
    this.ytActiveToken = -1;
    this.clearStallWatchdog();
    this.stopNativeProgressTicker();
    if (isNativeAndroidPlatform()) {
      stopNativePlaybackImmediateForSwitch();
    }
    this.nativeAudioActive = false;
    this.nativeActiveUrl = '';
    this.nativeLastTickPerfMs = 0;
    this.reconnectAttempts = 0;
    this.reconnectInFlight = false;
    this.resetIntroOutroTrimState();

    if (this.ytStopCleanupTimer !== null) {
      window.clearTimeout(this.ytStopCleanupTimer);
      this.ytStopCleanupTimer = null;
    }
    if (this.ytVolumeRafId !== null) {
      cancelAnimationFrame(this.ytVolumeRafId);
      this.ytVolumeRafId = null;
    }
    this.clearYouTubeTimers();
    this.stopYouTubePlayer();

    for (const channelId of ['A', 'B', 'PLAIN'] as const) {
      const slot = this.channels[channelId];
      if (!slot) continue;
      // Stop previous HTML5 audio synchronously on manual switch for instant <300ms feel
      slot.activeToken = -1;
      this.stopAndResetSlot(slot);
    }

    if (this.activeChannelId === 'PLAIN') {
      this.activeChannelId = 'A';
    }
    this.forcePlainUrl = null;

    this.outgoingChannelId = null;
    this.outgoingBackend = null;
    this.isFadingOutForEnd = false;
    this.transitionMode = 'manual';
    this.needsFadeIn = true;
    this.fadeInDurationMs = MANUAL_ATTACK_FADEIN_MS;
    this.fadeInCurve = 'linear';
    this.userIntentPlay = true;
    this.wantsPlay = true;
    this.currentUrls = [];
    this.urlIndex = 0;
    this.ytCandidateIds = [];
    this.ytCandidateIndex = 0;
    this.activeBackend = isNativeAndroidPlatform() ? 'native_android' : 'html_audio';

    this.state.isPlaying = false;
    this.state.currentTime = 0;
    this.state.usingFallbackSynth = false;
    this.emit();
  }

  private startAutoDjTempoMatchGlide(
    outgoingBpm: number,
    incomingBpm: number,
    glideDurationMs = AUTO_DJ_MIX_CROSSFADE_MS
  ): void {
    if (this.tempoBlendRafId !== null && typeof cancelAnimationFrame !== 'undefined') {
      cancelAnimationFrame(this.tempoBlendRafId);
      this.tempoBlendRafId = null;
    }
    const startRate = computeTempoMatchPlaybackRate(outgoingBpm, incomingBpm);
    if (Math.abs(startRate - 1) < 0.004 || typeof performance === 'undefined') {
      this.tempoBlendFactor = 1.0;
      return;
    }
    this.tempoBlendFactor = startRate;
    this.applyPlaybackRateToElement();

    const startPerf = performance.now();
    const glide = (now: number) => {
      const progress = Math.min(1, (now - startPerf) / Math.max(500, glideDurationMs));
      const eased = 1 - Math.pow(1 - progress, 2);
      this.tempoBlendFactor = startRate + (1.0 - startRate) * eased;
      this.applyPlaybackRateToElement();
      if (progress < 1) {
        this.tempoBlendRafId = requestAnimationFrame(glide);
      } else {
        this.tempoBlendFactor = 1.0;
        this.tempoBlendRafId = null;
        this.applyPlaybackRateToElement();
      }
    };
    if (typeof requestAnimationFrame !== 'undefined') {
      this.tempoBlendRafId = requestAnimationFrame(glide);
    } else {
      this.tempoBlendFactor = 1.0;
    }
  }

  public prepareUiForPendingTrack(
    track: Track,
    token: number,
    effectOverride?: SoundEffectMode
  ): void {
    this.ensureAudioContext();
    this.activePlaySessionId = token;
    this.stopAllChannelsWithMicroFade(token);
    this.tempoBlendFactor = 1.0;
    this.activeTrackBpm = estimateTrackBpm(track);
    if (effectOverride) {
      this.state.effect = effectOverride;
      this.applyEffectGraph();
    }
    this.currentTrackMeta = track;
    this.loadedTrackId = track.id;
    this.cleanupTrackResourcesOnSwitch(track);
    this.syncOfficialDurationFromTrack(track);
    this.userIntentPlay = true;
    this.wantsPlay = true;
    this.startBackgroundKeepAlive();
    this.transitionMode = 'manual';
    this.needsFadeIn = true;
    this.fadeInDurationMs = MANUAL_ATTACK_FADEIN_MS;
    this.fadeInCurve = 'linear';
    this.state.isPlaying = false;
    this.state.isLoading = true;
    this.state.currentTime = 0;
    this.state.duration = this.officialDurationSec || track.duration || 210;
    this.emit();
  }

  public prepareAutoCrossfade(
    track: Track,
    token: number,
    effectOverride?: SoundEffectMode
  ): void {
    this.ensureAudioContext();
    this.activePlaybackToken = token;
    this.activePlaySessionId = token;
    this.ytActiveToken = -1;
    this.outgoingTrackBpm = this.activeTrackBpm;
    this.activeTrackBpm = estimateTrackBpm(track);

    if (this.ytStopCleanupTimer !== null) {
      window.clearTimeout(this.ytStopCleanupTimer);
      this.ytStopCleanupTimer = null;
    }

    const preEndFadeAlreadyRunning = this.preEndFadeStarted;
    let preEndOutSlot: AudioChannelSlot | null = null;

    if (this.activeBackend === 'html_audio') {
      const curSlot = this.channels[this.activeChannelId];
      if (curSlot && curSlot.el.getAttribute('src') && !curSlot.el.paused) {
        curSlot.activeToken = -1;
        this.outgoingChannelId = this.activeChannelId;
        this.outgoingBackend = 'html_audio';
        preEndOutSlot = curSlot;
        this.activeChannelId = this.activeChannelId === 'A' ? 'B' : 'A';
        const nextSlot = this.channels[this.activeChannelId];
        if (nextSlot) {
          this.stopAndResetSlot(nextSlot);
        }
      } else {
        this.outgoingChannelId = null;
        this.outgoingBackend = null;
        if (this.activeChannelId === 'PLAIN') {
          this.activeChannelId = 'A';
        }
      }
    } else if (this.activeBackend === 'youtube_iframe') {
      this.outgoingChannelId = null;
      this.outgoingBackend = 'youtube_iframe';
    }
    this.forcePlainUrl = null;

    if (effectOverride) {
      this.state.effect = effectOverride;
      this.applyEffectGraph();
    }

    this.currentTrackMeta = track;
    this.loadedTrackId = track.id;
    this.cleanupTrackResourcesOnSwitch(track);

    const outMixMs = this.state.autoDjMixActive ? AUTO_DJ_MIX_CROSSFADE_MS : AUTO_CROSSFADE_MS;
    const inMixMs = this.state.autoDjMixActive ? AUTO_DJ_MIX_CROSSFADE_MS : AUTO_CROSSFADE_IN_MS;
    if (this.state.autoDjMixActive && this.outgoingTrackBpm) {
      this.startAutoDjTempoMatchGlide(this.outgoingTrackBpm, this.activeTrackBpm, outMixMs);
    } else {
      this.tempoBlendFactor = 1.0;
    }

    if (preEndFadeAlreadyRunning && preEndOutSlot) {
      // Preserve the active 1.5s exponential ramp-down started at remaining <= 1.5s, and clean up slot safely after tail finishes
      const capturedOutId = preEndOutSlot.id;
      const outSlotRef = preEndOutSlot;
      this.outgoingChannelId = null;
      window.setTimeout(() => {
        if (
          this.activePlaybackToken === token &&
          this.activeChannelId !== capturedOutId &&
          outSlotRef.activeToken === -1
        ) {
          this.stopAndResetSlot(outSlotRef);
        }
      }, AUTO_CROSSFADE_MS + 120);
    } else {
      // Immediately ramp outgoing deck down smoothly while incoming deck starts resolving & buffering
      this.fadeOutOutgoing(outMixMs, 'exponential');
    }

    this.userIntentPlay = true;
    this.wantsPlay = true;
    this.startBackgroundKeepAlive();
    this.reconnectAttempts = 0;
    this.reconnectInFlight = false;
    this.clearStallWatchdog();
    this.transitionMode = 'auto_crossfade';
    this.needsFadeIn = true;
    this.fadeInDurationMs = inMixMs;
    this.fadeInCurve = 'linear';
    this.isFadingOutForEnd = false;
    this.resetIntroOutroTrimState();
    this.syncOfficialDurationFromTrack(track);
    this.currentUrls = [];
    this.urlIndex = 0;
    this.ytCandidateIds = [];
    this.ytCandidateIndex = 0;
    this.state.isPlaying = false;
    this.state.isLoading = true;
    this.state.currentTime = 0;
    this.state.duration = this.officialDurationSec || track.duration || 210;
    this.state.usingFallbackSynth = false;
    this.emit();
  }

  public prepareNewTrack(
    track: Track,
    effectOverride?: SoundEffectMode,
    forcedToken?: number
  ): number {
    this.ensureAudioContext();
    const isSameTrackWithActiveSource =
      this.loadedTrackId === track.id && this.hasActiveSourceForTrack(track.id);

    if (effectOverride) {
      this.state.effect = effectOverride;
      this.applyEffectGraph();
    }

    if (isSameTrackWithActiveSource && typeof forcedToken !== 'number') {
      return this.activePlaybackToken;
    }

    const token =
      typeof forcedToken === 'number' ? forcedToken : ++this.activePlaybackToken;
    this.activePlaySessionId = token;
    this.stopAllChannelsImmediate(token);
    this.currentTrackMeta = track;
    this.loadedTrackId = track.id;
    this.cleanupTrackResourcesOnSwitch(track);
    this.syncOfficialDurationFromTrack(track);
    this.userIntentPlay = true;
    this.wantsPlay = true;
    this.startBackgroundKeepAlive();
    this.state.isPlaying = false;
    this.state.isLoading = true;
    this.state.currentTime = 0;
    this.state.duration = this.officialDurationSec || track.duration || 210;
    this.state.usingFallbackSynth = false;
    this.emit();

    return token;
  }

  private stopNativeProgressTicker(): void {
    if (this.nativeProgressTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.nativeProgressTimer);
      this.nativeProgressTimer = null;
    }
  }

  private stopHtmlProgressTicker(): void {
    if (this.htmlProgressTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.htmlProgressTimer);
      this.htmlProgressTimer = null;
    }
  }

  private startHtmlProgressTicker(): void {
    if (typeof window === 'undefined') return;
    if (this.htmlProgressTimer !== null) return;
    this.htmlProgressTimer = window.setInterval(() => {
      if (this.activeBackend !== 'html_audio') {
        this.stopHtmlProgressTicker();
        return;
      }
      const slot = this.channels[this.activeChannelId];
      if (!slot || slot.activeToken !== this.activePlaybackToken) {
        this.stopHtmlProgressTicker();
        return;
      }
      if (slot.el.ended) {
        this.stopHtmlProgressTicker();
        return;
      }
      if (slot.el.paused) {
        return;
      }
      const rawTime = Number.isFinite(slot.el.currentTime) ? slot.el.currentTime : 0;
      const rawDur =
        Number.isFinite(slot.el.duration) && slot.el.duration > 0
          ? slot.el.duration
          : this.state.duration;
      const dur = this.getEffectiveTrackDuration(rawDur);
      if (rawTime >= 0) {
        this.state.currentTime = dur > 0 ? Math.min(dur, rawTime) : rawTime;
      }
      if (dur > 0) {
        this.state.duration = dur;
      }
      if (rawTime > 0.05 && this.state.isLoading && (this.wantsPlay || this.userIntentPlay)) {
        this.hasStartedPlaybackForToken = true;
        this.state.isLoading = false;
        this.state.isPlaying = true;
        this.clearStallWatchdog();
      }
      this.checkSponsorBlockSkip(this.state.currentTime);
      this.emitProgress();
    }, 80);
  }

  private startNativeProgressTicker(): void {
    if (typeof window === 'undefined') return;
    if (this.nativeProgressTimer !== null) return;
    this.nativeProgressTimer = window.setInterval(() => {
      if (
        this.activeBackend !== 'native_android' ||
        !this.state.isPlaying ||
        this.state.isLoading
      ) {
        this.stopNativeProgressTicker();
        return;
      }
      if (this.nativeLastTickPerfMs <= 0) return;
      const nowPerf = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const sinceLastNativeMs = nowPerf - this.nativeLastTickPerfMs;
      if (sinceLastNativeMs < 0) return;
      const rate = getPlaybackRateForEffect(this.state.effect) * this.tempoBlendFactor;
      const dtSec = Math.min(1.5, sinceLastNativeMs / 1000);
      const nextTime = this.nativeAnchorPosSec + dtSec * rate;
      this.state.currentTime =
        this.state.duration > 0 ? Math.min(this.state.duration, nextTime) : nextTime;
      this.checkSponsorBlockSkip(this.state.currentTime);
      this.emitProgress();
    }, 80);
  }

  private stopAndClearAllHtml5Audio(): void {
    this.stopHtmlProgressTicker();
    this.clearStallWatchdog();
    this.stopYouTubePlayer();
    for (const channelId of ['A', 'B', 'PLAIN'] as const) {
      const slot = this.channels[channelId];
      if (slot) {
        this.stopAndResetSlot(slot);
      }
    }
  }

  public isNativeAndroidBackend(): boolean {
    return this.activeBackend === 'native_android';
  }

  public applyExternalNativeState(playing: boolean): void {
    if (this.activeBackend !== 'native_android') return;
    syncRemotePlayPauseToFallbackHtml5(playing);
    this.userIntentPlay = playing;
    this.wantsPlay = playing;
    this.state.isLoading = false;
    this.state.isPlaying = playing;
    if (playing) {
      this.startBackgroundKeepAlive();
      this.nativeAnchorPosSec = this.state.currentTime;
      this.nativeLastTickPerfMs =
        typeof performance !== 'undefined' ? performance.now() : Date.now();
      this.startNativeProgressTicker();
    } else {
      this.stopBackgroundKeepAlive();
      this.stopNativeProgressTicker();
      this.nativeLastTickPerfMs = 0;
    }
    this.emit();
  }

  public syncExternalNativeTrack(options: {
    track: Track;
    sessionId?: number;
    positionSec?: number;
    durationSec?: number;
    isPlaying: boolean;
    isLoading?: boolean;
  }): void {
    if (!isNativeAndroidPlatform()) return;
    this.activeBackend = 'native_android';
    this.stopAndClearAllHtml5Audio();
    const { track } = options;
    this.currentTrackMeta = track;
    this.loadedTrackId = track.id;
    if (typeof options.sessionId === 'number' && options.sessionId > 0) {
      this.activePlaySessionId = options.sessionId;
    }
    this.isFadingOutForEnd = false;
    this.reconnectAttempts = 0;
    this.reconnectInFlight = false;
    this.syncOfficialDurationFromTrack(track);
    if (typeof options.durationSec === 'number' && options.durationSec > 1) {
      this.officialDurationSec = options.durationSec;
    }
    const nextPos =
      typeof options.positionSec === 'number' && Number.isFinite(options.positionSec)
        ? Math.max(0, options.positionSec)
        : 0;
    const nextDur =
      typeof options.durationSec === 'number' && options.durationSec > 0
        ? options.durationSec
        : this.officialDurationSec || track.duration || 0;
    const loading = Boolean(options.isLoading);
    const playing = Boolean(options.isPlaying);
    this.userIntentPlay = playing;
    this.wantsPlay = playing;
    this.hasStartedPlaybackForToken = !loading && playing;
    this.state.isLoading = loading;
    this.state.isPlaying = playing;
    this.state.currentTime = nextPos;
    this.state.duration = nextDur;
    if (playing && !loading) {
      this.startBackgroundKeepAlive();
      this.nativeAnchorPosSec = nextPos;
      this.nativeLastTickPerfMs =
        typeof performance !== 'undefined' ? performance.now() : Date.now();
      this.startNativeProgressTicker();
    } else if (!playing) {
      this.stopBackgroundKeepAlive();
      this.stopNativeProgressTicker();
      this.nativeLastTickPerfMs = 0;
    } else {
      this.startBackgroundKeepAlive();
      this.stopNativeProgressTicker();
      this.nativeLastTickPerfMs = 0;
    }
    this.emit();
    this.emitProgress();
  }

  public async syncFromNativeSnapshot(): Promise<void> {
    if (!isNativeAndroidPlatform() || this.activeBackend !== 'native_android') return;
    const snap = await getNativeTakeoverSnapshot().catch(() => null);
    if (!snap || !snap.takeoverActive) return;

    const nextPlaying = Boolean(snap.isPlaying);
    const nextLoading = snap.state === 'LOADING';
    const nextPos = Math.max(0, (snap.positionMs || 0) / 1000);
    const nextDur =
      snap.durationMs > 1000
        ? snap.durationMs / 1000
        : this.officialDurationSec || this.currentTrackMeta?.duration || this.state.duration || 210;

    this.userIntentPlay = nextPlaying;
    this.wantsPlay = nextPlaying;
    this.state.isPlaying = nextPlaying;
    this.state.isLoading = nextLoading;
    this.state.currentTime = nextPos;
    this.state.duration = nextDur;
    if (nextPlaying && !nextLoading) {
      this.hasStartedPlaybackForToken = true;
      this.nativeAnchorPosSec = nextPos;
      this.nativeLastTickPerfMs =
        typeof performance !== 'undefined' ? performance.now() : Date.now();
      this.startNativeProgressTicker();
    } else {
      this.stopNativeProgressTicker();
      this.nativeLastTickPerfMs = 0;
    }
    this.emit();
    this.emitProgress();
  }

  private handleNativePlaybackEvent(event: NativePlaybackStateEvent): void {
    if (this.activeBackend !== 'native_android') return;
    if (
      event.trackId &&
      this.currentTrackMeta?.id &&
      event.trackId !== this.currentTrackMeta.id
    ) {
      return;
    }
    const evtReqId =
      typeof event.clientRequestId === 'number' && event.clientRequestId > 0
        ? event.clientRequestId
        : typeof event.requestId === 'number' && event.requestId > 0
        ? event.requestId
        : 0;
    if (evtReqId > 0 && this.activeClientRequestId > 0 && evtReqId < this.activeClientRequestId) {
      return;
    }
    const durSec =
      event.durationMs > 1000
        ? event.durationMs / 1000
        : this.officialDurationSec || this.currentTrackMeta?.duration || this.state.duration || 210;
    const posSec = Math.max(0, (event.positionMs || 0) / 1000);
    if (event.streamUrl) {
      this.nativeActiveUrl = event.streamUrl;
    }

    switch (event.state) {
      case 'LOADING':
      case 'BUFFERING': {
        this.stopNativeProgressTicker();
        this.nativeLastTickPerfMs = 0;
        const keepIntent = typeof event.isPlaying === 'boolean' ? event.isPlaying : this.userIntentPlay;
        this.state.isLoading = true;
        this.state.isPlaying = keepIntent;
        if (event.state === 'LOADING' && posSec <= 0.1) {
          this.state.currentTime = 0;
        } else if (posSec >= 0) {
          this.state.currentTime = posSec;
        }
        this.state.duration = durSec;
        this.emit();
        break;
      }
      case 'PLAYING': {
        if (event.durationMs > 1000 && event.durationMs <= 60_000) {
          this.stopNativeProgressTicker();
          this.nativeLastTickPerfMs = 0;
          this.state.isLoading = true;
          this.state.isPlaying = false;
          this.emit();
          break;
        }
        const nextPlaying = typeof event.isPlaying === 'boolean' ? event.isPlaying : true;
        const wasPlaying = this.state.isPlaying;
        const wasLoading = this.state.isLoading;
        const prevDur = this.state.duration;
        this.hasStartedPlaybackForToken = true;
        this.introSeekResolvedForToken = true;
        if (nextPlaying) {
          this.isFadingOutForEnd = false;
          this.lastNativeEndedAt = 0;
        }
        this.state.isLoading = false;
        this.state.isPlaying = nextPlaying;
        this.userIntentPlay = nextPlaying;
        this.wantsPlay = nextPlaying;
        this.state.currentTime = posSec;
        this.state.duration = durSec;
        if (nextPlaying) {
          this.nativeAnchorPosSec = posSec;
          this.nativeLastTickPerfMs =
            typeof performance !== 'undefined' ? performance.now() : Date.now();
          this.startNativeProgressTicker();
        } else {
          this.stopNativeProgressTicker();
          this.nativeLastTickPerfMs = 0;
        }
        if (wasPlaying !== nextPlaying || wasLoading || Math.abs(durSec - prevDur) >= 0.5) {
          this.emit();
        } else {
          this.emitProgress();
        }
        break;
      }
      case 'PAUSED': {
        const nextPlaying = typeof event.isPlaying === 'boolean' ? event.isPlaying : false;
        this.stopNativeProgressTicker();
        this.nativeLastTickPerfMs = 0;
        this.state.isLoading = false;
        this.state.isPlaying = nextPlaying;
        this.userIntentPlay = nextPlaying;
        this.wantsPlay = nextPlaying;
        this.state.currentTime = posSec;
        this.state.duration = durSec;
        this.emit();
        break;
      }
      case 'ENDED': {
        this.stopNativeProgressTicker();
        this.nativeLastTickPerfMs = 0;
        this.state.isLoading = false;
        this.state.isPlaying = false;
        const nowEnded = Date.now();
        if (nowEnded - this.lastNativeEndedAt >= 1200) {
          this.lastNativeEndedAt = nowEnded;
          this.isFadingOutForEnd = false;
          this.emit();
          this.onEndedCallback?.();
        }
        break;
      }
      case 'ERROR': {
        this.stopNativeProgressTicker();
        this.nativeLastTickPerfMs = 0;
        const token = this.activePlaybackToken;
        const errMsg = (event.error || '').trim();
        if (errMsg) {
          this.lastStreamErrorReason = errMsg;
        }
        if (this.nativeActiveUrl) {
          this.recordFailedStreamCandidate(this.nativeActiveUrl);
        }
        if (this.reconnectAttempts < 1 && this.backupStreamResolver && this.currentTrackMeta) {
          this.reconnectAttempts += 1;
          const track = this.currentTrackMeta;
          void this.backupStreamResolver(track, {
            excludeUrls: Array.from(this.failedUrlsForTrack),
            excludeProviders: Array.from(this.failedProvidersForTrack),
            bypassCache: true,
            bypassCircuitBreaker: true,
          })
            .then((backup) => {
              if (token !== this.activePlaybackToken || !backup?.urls?.length) {
                this.handleNoPlayableStream(token, errMsg || this.lastStreamErrorReason);
                return;
              }
              const freshUrls = backup.urls.filter(
                (u) => /^https?:\/\//i.test(u) && !this.failedUrlsForTrack.has(u)
              );
              if (freshUrls.length === 0) {
                this.handleNoPlayableStream(token, errMsg || this.lastStreamErrorReason);
                return;
              }
              this.nativeActiveUrl = freshUrls[0];
              void playNativeStream({
                url: freshUrls[0],
                backupUrls: freshUrls.slice(1),
                headers: backup.headers || track.streamHeaders,
                headersByUrl: backup.headersByUrl || track.streamHeadersByUrl,
                track,
                positionSec: 0,
                durationSec: this.state.duration,
                playbackSpeed: getPlaybackRateForEffect(this.state.effect),
                audioMode: this.state.effect,
                volume: this.getMasterVolumeScale(),
              }).catch((playErr: unknown) => {
                const playErrMsg =
                  playErr instanceof Error ? playErr.message : String(playErr || '');
                this.handleNoPlayableStream(token, playErrMsg || errMsg || this.lastStreamErrorReason);
              });
            })
            .catch((resErr: unknown) => {
              const resErrMsg = resErr instanceof Error ? resErr.message : String(resErr || '');
              this.handleNoPlayableStream(token, resErrMsg || errMsg || this.lastStreamErrorReason);
            });
          return;
        }
        this.handleNoPlayableStream(token, errMsg || this.lastStreamErrorReason);
        break;
      }
      default:
        break;
    }
  }

  public async playTrack(
    track: Track,
    effectOverride?: SoundEffectMode,
    expectedToken?: number,
    clientRequestId?: number
  ): Promise<void> {
    if (typeof expectedToken === 'number' && expectedToken !== this.activePlaybackToken) {
      return;
    }
    if (typeof clientRequestId === 'number' && clientRequestId > 0) {
      this.activeClientRequestId = Math.max(this.activeClientRequestId, Math.floor(clientRequestId));
    }

    // Synchronous WebView HTMLAudio unlock BEFORE any await so async stream URLs never play muted
    unlockNativeFailoverHtmlAudio();

    if (
      typeof expectedToken !== 'number' &&
      this.loadedTrackId === track.id &&
      this.hasActiveSourceForTrack(track.id)
    ) {
      if (effectOverride) {
        this.state.effect = effectOverride;
        this.applyEffectGraph();
      }
      if (!this.state.isLoading && !this.state.isPlaying) {
        this.resumeActiveSource();
      }
      return;
    }

    const token =
      typeof expectedToken === 'number'
        ? expectedToken
        : this.prepareNewTrack(track, effectOverride);

    if (token !== this.activePlaybackToken) return;

    this.currentTrackMeta = track;
    this.loadedTrackId = track.id;
    this.syncOfficialDurationFromTrack(track);
    this.userIntentPlay = true;
    this.wantsPlay = true;
    this.isFadingOutForEnd = false;
    this.lastNativeEndedAt = 0;
    this.lastCrossfadeEndAt = 0;
    this.startBackgroundKeepAlive();
    this.reconnectAttempts = 0;
    this.reconnectInFlight = false;
    this.lastStreamErrorReason = '';
    this.failedUrlsForTrack.clear();
    this.failedProvidersForTrack.clear();
    this.failoverTotalStartMs = Date.now();
    this.clearStallWatchdog();
    this.currentUrls = this.buildCandidateUrls(track);
    this.urlIndex = 0;
    this.ytCandidateIds = Array.from(
      new Set(
        [...(track.candidateVideoIds || []), track.pipedVideoId].filter(
          (v): v is string => typeof v === 'string' && /^[a-zA-Z0-9_-]{11}$/.test(v.trim())
        )
      )
    );
    this.ytCandidateIndex = 0;

    if (isNativeAndroidPlatform()) {
      const nativeUrls = Array.from(
        new Set(
          [track.streamUrl, ...(track.fallbackUrls || [])].filter(
            (u): u is string => Boolean(u) && /^https?:\/\//i.test(u) && !isPreviewAudioUrl(u)
          )
        )
      );
      let resolvedNativeHeaders = track.streamHeaders;
      let resolvedNativeHeadersByUrl = track.streamHeadersByUrl;
      if (nativeUrls.length === 0 && this.backupStreamResolver) {
        const backup = await this.backupStreamResolver(track, {
          excludeUrls: Array.from(this.failedUrlsForTrack),
          excludeProviders: Array.from(this.failedProvidersForTrack),
          bypassCache: true,
          bypassCircuitBreaker: true,
        }).catch((err: unknown) => {
          this.lastStreamErrorReason = err instanceof Error ? err.message : String(err || '');
          return null;
        });
        if (token !== this.activePlaybackToken) return;
        if (backup?.urls?.length) {
          resolvedNativeHeaders = backup.headers || resolvedNativeHeaders;
          resolvedNativeHeadersByUrl = backup.headersByUrl || resolvedNativeHeadersByUrl;
          for (const u of backup.urls) {
            if (u && /^https?:\/\//i.test(u) && !nativeUrls.includes(u)) {
              nativeUrls.push(u);
            }
          }
        }
      }
      if (token !== this.activePlaybackToken) return;
      if (nativeUrls.length > 0) {
        const initialIntroSkipSec = this.resolveInitialSkipIntroSec(track);
        this.introSeekResolvedForToken = true;
        this.introTrimApplied = true;
        this.activeBackend = 'native_android';
        this.stopAndClearAllHtml5Audio();
        this.nativeAudioActive = true;
        this.nativeActiveUrl = nativeUrls[0];
        this.nativeLastTickPerfMs = 0;
        this.state.currentTime = initialIntroSkipSec;
        this.state.duration = this.officialDurationSec || track.duration || 210;
        this.state.isLoading = true;
        this.state.isPlaying = false;
        this.emit();
        try {
          await playNativeStream({
            url: nativeUrls[0],
            backupUrls: nativeUrls.slice(1),
            headers: resolvedNativeHeaders,
            headersByUrl: resolvedNativeHeadersByUrl,
            track,
            positionSec: initialIntroSkipSec,
            durationSec: this.state.duration,
            playbackSpeed: getPlaybackRateForEffect(this.state.effect) * this.tempoBlendFactor,
            audioMode: this.state.effect,
            volume: this.getMasterVolumeScale(),
            playSessionId: this.activePlaySessionId || token,
            clientRequestId: this.activeClientRequestId || undefined,
            tapResolveMs: track.resolveMs,
            tapCacheHit: track.cacheHit,
            tapProvider: track.resolvedProvider,
          });
          if (nativeUrls.length < 2 && token === this.activePlaybackToken) {
            const enrichTrack = track;
            const primaryUrl = nativeUrls[0];
            void resolveBackupCandidateUrlsAsync(enrichTrack, primaryUrl)
              .then((extras) => {
                if (extras.length > 0 && token === this.activePlaybackToken) {
                  updateNativeCandidateUrls(enrichTrack.id, extras);
                }
              })
              .catch(() => {});
          }
        } catch (err) {
          if (token === this.activePlaybackToken) {
            this.handleNoPlayableStream(
              token,
              err instanceof Error ? err.message : String(err || 'playNativeStream gagal')
            );
          }
        }
        return;
      }
    }

    this.ensureAudioContext();
    if (token !== this.activePlaybackToken) return;

    const slot = this.getActiveSlot();
    if (!slot) return;

    if (this.currentUrls.length > 0) {
      const initialIntroSkipSec = this.resolveInitialSkipIntroSec(track);
      await this.tryLoadUrlAtIndex(0, token, initialIntroSkipSec);
      return;
    }

    if (this.ytCandidateIds.length > 0) {
      await this.tryYouTubeFallback(0, token);
      return;
    }

    this.handleNoPlayableStream(
      token,
      this.lastStreamErrorReason || 'Tidak ada URL stream audio yang ditemukan'
    );
  }

  private resumeActiveSource(): void {
    this.userIntentPlay = true;
    this.wantsPlay = true;
    this.startBackgroundKeepAlive();
    if (this.activeBackend === 'native_android') {
      markUserToggleAction();
      this.stopAndClearAllHtml5Audio();
      this.state.isPlaying = true;
      this.nativeLastTickPerfMs =
        typeof performance !== 'undefined' ? performance.now() : Date.now();
      this.startNativeProgressTicker();
      resumeNativeStream();
      this.emit();
      return;
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (this.activeBackend === 'youtube_iframe' && this.ytPlayer && this.ytPlayerReady) {
      try {
        this.ytPlayer.playVideo();
      } catch {
        // ignore
      }
      return;
    }

    const slot = this.getActiveSlot();
    if (slot && slot.el.getAttribute('src') && slot.el.paused) {
      slot.el.play().catch(() => {});
    }
  }

  private clearStallWatchdog(): void {
    if (this.stallWatchdogTimer !== null) {
      window.clearTimeout(this.stallWatchdogTimer);
      this.stallWatchdogTimer = null;
    }
  }

  private scheduleStallReconnectWatchdog(
    token: number,
    timeAtStall: number,
    delayMs = 2500
  ): void {
    this.clearStallWatchdog();
    const isHidden = typeof document !== 'undefined' && document.hidden;
    const effectiveDelay = isHidden ? Math.max(delayMs, 9500) : delayMs;
    this.stallWatchdogTimer = window.setTimeout(() => {
      this.stallWatchdogTimer = null;
      if (token !== this.activePlaybackToken || (!this.wantsPlay && !this.userIntentPlay)) return;
      if (this.activeBackend !== 'html_audio') return;
      const slot = this.getActiveSlot();
      if (!slot || slot.activeToken !== token) return;
      const curNow = slot.el.currentTime || 0;
      if (Math.abs(curNow - timeAtStall) < 0.15 || slot.el.readyState < 3) {
        const resumeSec = Math.max(curNow, slot.resumeAtSec || 0, timeAtStall);
        void this.reconnectStreamAtPosition(token, resumeSec);
      }
    }, effectiveDelay);
  }

  private async reconnectStreamAtPosition(token: number, resumeSec: number): Promise<void> {
    if (token !== this.activePlaybackToken || this.reconnectInFlight) return;
    this.reconnectInFlight = true;
    try {
      const currentRawUrl = this.currentUrls[this.urlIndex] || '';
      if (currentRawUrl && !currentRawUrl.startsWith('/api/audio-proxy')) {
        this.recordFailedStreamCandidate(currentRawUrl);
      }
      if (!this.lastStreamErrorReason) {
        this.lastStreamErrorReason = 'TIMEOUT_PREPARE';
      }

      if (this.failoverTotalStartMs > 0 && Date.now() - this.failoverTotalStartMs >= 12000) {
        this.handleNoPlayableStream(token, 'TIMEOUT_PREPARE');
        return;
      }

      for (let i = this.urlIndex + 1; i < this.currentUrls.length; i += 1) {
        const nextCand = this.currentUrls[i];
        if (nextCand && !this.failedUrlsForTrack.has(nextCand)) {
          await this.tryLoadUrlAtIndex(i, token, resumeSec);
          return;
        }
      }

      if (this.backupStreamResolver && this.currentTrackMeta && this.reconnectAttempts < 1) {
        this.reconnectAttempts += 1;
        this.state.isLoading = true;
        this.emit();
        const backup = await this.backupStreamResolver(this.currentTrackMeta, {
          excludeUrls: Array.from(this.failedUrlsForTrack),
          excludeProviders: Array.from(this.failedProvidersForTrack),
          bypassCache: true,
          bypassCircuitBreaker: true,
        }).catch(() => null);
        if (token !== this.activePlaybackToken) return;
        if (backup) {
          if (Array.isArray(backup.videoIds)) {
            for (const vid of backup.videoIds) {
              if (vid && !this.ytCandidateIds.includes(vid)) {
                this.ytCandidateIds.push(vid);
              }
            }
          }
          const freshUrls = (backup.urls || []).filter(
            (u) => u && !this.currentUrls.includes(u) && !this.failedUrlsForTrack.has(u)
          );
          if (freshUrls.length > 0) {
            const nextIdx = this.currentUrls.length;
            this.currentUrls.push(...freshUrls);
            await this.tryLoadUrlAtIndex(nextIdx, token, resumeSec);
            return;
          }
        }
      }

      if (this.ytCandidateIds.length > 0) {
        await this.tryYouTubeFallback(0, token, resumeSec);
        return;
      }

      this.handleNoPlayableStream(token, this.lastStreamErrorReason || 'TIMEOUT_PREPARE');
    } finally {
      this.reconnectInFlight = false;
    }
  }

  private async tryLoadUrlAtIndex(
    index: number,
    token: number,
    resumeAtSec = 0
  ): Promise<void> {
    if (token !== this.activePlaybackToken) return;

    if (index >= this.currentUrls.length) {
      if (this.reconnectAttempts < 1 && this.backupStreamResolver && this.currentTrackMeta) {
        await this.reconnectStreamAtPosition(token, resumeAtSec);
        return;
      }
      if (this.ytCandidateIds.length > 0) {
        await this.tryYouTubeFallback(0, token, resumeAtSec);
      } else {
        this.handleNoPlayableStream(token, this.lastStreamErrorReason || 'TIMEOUT_PREPARE');
      }
      return;
    }

    this.activeBackend = 'html_audio';
    this.urlIndex = index;
    const url = this.currentUrls[index];

    const usePlainSlot =
      !isNativeAndroidPlatform() || this.forcePlainUrl === url || isHlsStreamUrl(url);

    if (usePlainSlot) {
      if (this.activeChannelId !== 'PLAIN') {
        const prevSlot = this.channels[this.activeChannelId];
        if (prevSlot && prevSlot.cleanupTimer === null) {
          this.stopAndResetSlot(prevSlot);
        }
      }
      this.activeChannelId = 'PLAIN';
    } else if (this.activeChannelId === 'PLAIN') {
      const plainSlot = this.channels.PLAIN;
      if (plainSlot) {
        this.stopAndResetSlot(plainSlot);
      }
      this.activeChannelId = 'A';
    }

    const slot = this.getActiveSlot();
    if (!slot) return;

    if (token !== this.activePlaybackToken) return;

    try {
      const el = slot.el;
      if (slot.volRafId !== null) {
        cancelAnimationFrame(slot.volRafId);
        slot.volRafId = null;
      }
      if (slot.cleanupTimer !== null) {
        window.clearTimeout(slot.cleanupTimer);
        slot.cleanupTimer = null;
      }
      slot.activeToken = token;
      slot.resumeAtSec = resumeAtSec >= 0.25 ? resumeAtSec : 0;
      el.muted = false;
      if (slot.loadedStreamUrl !== url || (!slot.hls && el.getAttribute('src') !== url)) {
        this.internalSrcSwapCount += 1;
        try {
          this.destroySlotHls(slot);
          el.pause();
          el.preload = 'auto';
          if (slot.id === 'PLAIN' || !isNativeAndroidPlatform()) {
            el.removeAttribute('crossorigin');
          } else {
            el.crossOrigin = 'anonymous';
          }
          slot.awaitingMetadataIntroCheck = false;
          if (url.startsWith('blob:')) {
            this.ownedBlobUrls.add(url);
          }
          if (
            isHlsStreamUrl(url) &&
            Hls.isSupported() &&
            (!el.canPlayType('application/vnd.apple.mpegurl') || !isAppleIosDevice())
          ) {
            const hls = new Hls({
              enableWorker: true,
              lowLatencyMode: false,
              startFragPrefetch: true,
              startLevel: -1,
              abrEwmaDefaultEstimate: 600000,
              maxBufferHole: 0.5,
              backBufferLength: 15,
              maxBufferLength: 30,
              maxMaxBufferLength: 90,
              manifestLoadingMaxRetry: 3,
              levelLoadingMaxRetry: 3,
              fragLoadingMaxRetry: 4,
              manifestLoadingRetryDelay: 350,
              levelLoadingRetryDelay: 350,
              fragLoadingRetryDelay: 350,
              manifestLoadingTimeOut: 12000,
              levelLoadingTimeOut: 12000,
              fragLoadingTimeOut: 15000,
            });
            let networkRecoveryAttempts = 0;
            let mediaRecoveryAttempts = 0;
            slot.hls = hls;
            hls.on(Hls.Events.MANIFEST_PARSED, (_evt, data) => {
              if (slot.activeToken !== token || this.activePlaybackToken !== token) return;
              const levelDur = (data as { totalduration?: number })?.totalduration;
              if (typeof levelDur === 'number' && Number.isFinite(levelDur) && levelDur > 1) {
                this.state.duration = this.getEffectiveTrackDuration(levelDur);
                this.emitProgress();
              }
              if ((this.wantsPlay || this.userIntentPlay) && el.paused && !el.ended) {
                el.play().then(() => {
                  if (slot.activeToken !== token || this.activePlaybackToken !== token) return;
                  if (!el.paused) {
                    this.hasStartedPlaybackForToken = true;
                    this.state.isPlaying = true;
                    this.state.isLoading = false;
                    this.clearStallWatchdog();
                    this.emit();
                  }
                }).catch((playErr: unknown) => {
                  if (slot.activeToken !== token || this.activePlaybackToken !== token) return;
                  if (playErr instanceof DOMException && playErr.name === 'NotAllowedError') {
                    this.state.isLoading = false;
                    this.state.isPlaying = false;
                    this.emit();
                    this.emitPlaybackError('Ketuk tombol Putar untuk memulai pemutaran audio.');
                  }
                });
              }
            });
            hls.on(Hls.Events.ERROR, (_evt, data) => {
              if (!data?.fatal || slot.activeToken !== token) return;
              if (data.type === Hls.ErrorTypes.NETWORK_ERROR && networkRecoveryAttempts < 3) {
                networkRecoveryAttempts += 1;
                hls.startLoad();
                return;
              }
              if (data.type === Hls.ErrorTypes.MEDIA_ERROR && mediaRecoveryAttempts < 2) {
                mediaRecoveryAttempts += 1;
                hls.recoverMediaError();
                return;
              }
              this.destroySlotHls(slot);
              this.lastStreamErrorReason = `HLS fatal: ${data.type || 'network'}`;
              this.handleStreamError(token, slot.resumeAtSec);
            });
            hls.loadSource(url);
            hls.attachMedia(el);
          } else {
            if (el.getAttribute('src')) {
              el.removeAttribute('src');
              el.load();
            }
            el.src = url;
          }
          slot.loadedStreamUrl = url;
        } finally {
          this.internalSrcSwapCount = Math.max(0, this.internalSrcSwapCount - 1);
        }
      } else if (el.readyState >= 1) {
        if (slot.resumeAtSec >= 0.25 && Number.isFinite(el.duration) && el.duration > slot.resumeAtSec + 0.4) {
          el.currentTime = slot.resumeAtSec;
        } else {
          if (!this.hasStartedPlaybackForToken && !this.userSeekedManually && !this.state.smartHookActive && el.currentTime > 0.25) {
            el.currentTime = 0;
            this.state.currentTime = 0;
          }
          this.tryApplyLrcIntroSkipForActiveTrack();
        }
        slot.awaitingMetadataIntroCheck = false;
      }
      this.applyPlaybackRateToSlot(slot);

      const targetMaster = this.getMasterVolumeScale();
      if (this.needsFadeIn) {
        slot.currentGain = 0;
        el.volume = targetMaster > 0 && this.ctx && slot.gainNode ? targetMaster : 0;
        if (this.ctx && slot.gainNode) {
          const now = this.ctx.currentTime;
          slot.gainNode.gain.cancelScheduledValues(now);
          slot.gainNode.gain.setValueAtTime(
            this.fadeInCurve === 'exponential' ? 0.0001 : 0,
            now
          );
        }
      } else {
        slot.currentGain = targetMaster;
        el.volume = targetMaster;
        if (this.ctx && slot.gainNode) {
          const now = this.ctx.currentTime;
          slot.gainNode.gain.cancelScheduledValues(now);
          slot.gainNode.gain.setValueAtTime(targetMaster, now);
        }
      }
      if (this.ctx && this.masterGain) {
        const now = this.ctx.currentTime;
        this.masterGain.gain.cancelScheduledValues(now);
        this.masterGain.gain.setValueAtTime(
          this.getEffectiveBaseMasterGain() * targetMaster,
          now
        );
      }

      if (token !== this.activePlaybackToken) {
        this.stopAndResetSlot(slot);
        return;
      }

      slot.awaitingMetadataIntroCheck = false;
      if (token !== this.activePlaybackToken) {
        this.stopAndResetSlot(slot);
        return;
      }
      if (el.readyState >= 1) {
        if (slot.resumeAtSec >= 0.25 && Number.isFinite(el.duration) && el.duration > slot.resumeAtSec + 0.4) {
          try {
            el.currentTime = slot.resumeAtSec;
            this.state.currentTime = slot.resumeAtSec;
          } catch {
            // ignore
          }
        } else {
          if (!this.hasStartedPlaybackForToken && !this.userSeekedManually && !this.state.smartHookActive && el.currentTime > 0.25) {
            try {
              el.currentTime = 0;
              this.state.currentTime = 0;
            } catch {
              // ignore
            }
          }
          this.tryApplyLrcIntroSkipForActiveTrack();
        }
      }

      // Call play() immediately for progressive audio; for Hls.js, wait for MANIFEST_PARSED so MSE doesn't throw NotSupportedError
      this.state.isLoading = true;
      this.scheduleStallReconnectWatchdog(token, slot.resumeAtSec, slot.hls ? 7500 : 5500);
      this.emit();
      if (slot.hls && el.readyState === 0) {
        return;
      }
      await el.play();
      if (token !== this.activePlaybackToken) {
        this.stopAndResetSlot(slot);
        return;
      }
      if (!el.paused) {
        this.hasStartedPlaybackForToken = true;
        this.state.isPlaying = true;
        this.state.isLoading = false;
        this.clearStallWatchdog();
      }
      this.emit();
    } catch (err) {
      if (token !== this.activePlaybackToken) return;
      if (err instanceof DOMException && err.name === 'AbortError' && !slot.el.error) {
        this.state.isLoading = true;
        this.scheduleStallReconnectWatchdog(token, slot.resumeAtSec, 5500);
        this.emit();
        return;
      }
      if (err instanceof DOMException && err.name === 'NotAllowedError') {
        this.state.isLoading = false;
        this.state.isPlaying = false;
        this.emit();
        this.emitPlaybackError('Ketuk tombol Putar untuk memulai pemutaran audio.');
        return;
      }
      const mediaErrCode = slot.el.error?.code;
      this.recordFailedStreamCandidate(url);
      this.lastStreamErrorReason =
        mediaErrCode === 4
          ? 'MEDIA_ERR_SRC_NOT_SUPPORTED'
          : mediaErrCode === 2
          ? 'MEDIA_ERR_NETWORK'
          : err instanceof Error
          ? err.message
          : String(err || 'HTMLAudio playback error');
      await this.tryLoadUrlAtIndex(index + 1, token, resumeAtSec);
    }
  }

  private handleStreamError(token: number, resumeAtSec = 0): void {
    if (this.activeBackend !== 'html_audio' || token !== this.activePlaybackToken) return;
    const failedUrl = this.currentUrls[this.urlIndex] || '';
    // On native Capacitor WebView (or direct external HTTPS), retry same URL once on PLAIN (no crossOrigin)
    if (
      this.activeChannelId !== 'PLAIN' &&
      failedUrl &&
      failedUrl.startsWith('http') &&
      this.forcePlainUrl !== failedUrl
    ) {
      this.forcePlainUrl = failedUrl;
      void this.tryLoadUrlAtIndex(this.urlIndex, token, resumeAtSec);
      return;
    }
    this.forcePlainUrl = null;
    if (failedUrl) {
      this.recordFailedStreamCandidate(failedUrl);
    }
    if (this.failoverTotalStartMs > 0 && Date.now() - this.failoverTotalStartMs >= 12000) {
      this.handleNoPlayableStream(token, this.lastStreamErrorReason || 'TIMEOUT_PREPARE');
      return;
    }
    if (this.urlIndex + 1 < this.currentUrls.length) {
      void this.tryLoadUrlAtIndex(this.urlIndex + 1, token, resumeAtSec);
    } else if (this.backupStreamResolver && this.currentTrackMeta && this.reconnectAttempts < 1) {
      void this.reconnectStreamAtPosition(token, resumeAtSec);
    } else if (this.ytCandidateIds.length > 0) {
      void this.tryYouTubeFallback(0, token, resumeAtSec);
    } else if (this.state.isLoading || this.state.isPlaying) {
      this.handleNoPlayableStream(token, this.lastStreamErrorReason || 'TIMEOUT_PREPARE');
    }
  }

  private handleNoPlayableStream(token: number, reason?: string): void {
    if (token !== this.activePlaybackToken) return;
    this.userIntentPlay = false;
    this.wantsPlay = false;
    this.forcePlainUrl = null;
    this.stopBackgroundKeepAlive();
    this.stopNativeProgressTicker();
    this.nativeAudioActive = false;
    this.nativeActiveUrl = '';
    this.nativeLastTickPerfMs = 0;
    this.fadeOutOutgoing(300);
    this.stopYouTubePlayer();
    const slot = this.getActiveSlot();
    if (slot) {
      slot.activeToken = -1;
      slot.loadedStreamUrl = null;
    }
    this.state.usingFallbackSynth = false;
    this.state.isLoading = false;
    this.state.isPlaying = false;
    this.emit();
    const detail = (reason || this.lastStreamErrorReason || '').trim();
    this.emitPlaybackError(detail || 'Semua sumber audio gagal diputar');
  }

  public togglePlayPause(): void {
    // Only ignore taps while a brand-new track is still performing its initial load;
    // if a track already started playing before and got stuck buffering after pause, let user toggle!
    if (this.state.isLoading && !this.hasStartedPlaybackForToken) {
      return;
    }

    if (this.activeBackend === 'native_android') {
      markUserToggleAction();
      this.stopAndClearAllHtml5Audio();
      if (this.state.isPlaying) {
        this.userIntentPlay = false;
        this.wantsPlay = false;
        this.pausedAtSec = Math.max(0, this.state.currentTime);
        this.stopBackgroundKeepAlive();
        this.stopNativeProgressTicker();
        this.state.isLoading = false;
        this.state.isPlaying = false;
        pauseNativeStream();
        this.emit();
      } else {
        this.failoverTotalStartMs = Date.now();
        this.reconnectAttempts = 0;
        this.lastStreamErrorReason = '';
        this.userIntentPlay = true;
        this.wantsPlay = true;
        this.startBackgroundKeepAlive();
        this.state.isLoading = false;
        this.state.isPlaying = true;
        this.nativeAnchorPosSec = Math.max(this.pausedAtSec, this.state.currentTime);
        this.nativeLastTickPerfMs =
          typeof performance !== 'undefined' ? performance.now() : Date.now();
        this.startNativeProgressTicker();
        resumeNativeStream();
        this.emit();
      }
      return;
    }

    this.ensureAudioContext();
    if (this.activeBackend === 'youtube_iframe' && this.ytPlayer && this.ytPlayerReady) {
      try {
        const ytState = this.ytPlayer.getPlayerState();
        const PLAYING = window.YT?.PlayerState?.PLAYING ?? 1;
        const UNSTARTED = window.YT?.PlayerState?.UNSTARTED ?? -1;
        const ENDED = window.YT?.PlayerState?.ENDED ?? 0;
        const CUED = window.YT?.PlayerState?.CUED ?? 5;
        let curYt = 0;
        try {
          const rawYt = this.ytPlayer.getCurrentTime();
          if (Number.isFinite(rawYt) && rawYt > 0) curYt = rawYt;
        } catch {
          // ignore
        }

        if (this.state.isPlaying || (ytState === PLAYING && this.userIntentPlay)) {
          this.userIntentPlay = false;
          this.wantsPlay = false;
          if (curYt > 0.25) {
            this.pausedAtSec = curYt;
            this.state.currentTime = curYt;
          } else if (this.state.currentTime > 0.25) {
            this.pausedAtSec = this.state.currentTime;
          }
          if (this.ytAutoResumeTimer !== null && typeof window !== 'undefined') {
            window.clearTimeout(this.ytAutoResumeTimer);
            this.ytAutoResumeTimer = null;
          }
          this.clearYouTubeTimers();
          this.stopSilentKeepAliveAudio();
          this.stopBackgroundKeepAlive();
          this.state.isLoading = false;
          this.state.isPlaying = false;
          this.ytPlayer.pauseVideo();
          this.emit();
        } else {
          const resumeSec = Math.max(this.pausedAtSec, this.state.currentTime, curYt);
          this.pausedAtSec = resumeSec;
          this.failoverTotalStartMs = Date.now();
          this.reconnectAttempts = 0;
          this.lastStreamErrorReason = '';
          this.userIntentPlay = true;
          this.wantsPlay = true;
          this.startBackgroundKeepAlive();
          this.startSilentKeepAliveAudio();
          this.state.isLoading = true;
          this.emit();

          const currentVid = this.ytCandidateIds[this.ytCandidateIndex] || this.ytCandidateIds[0];
          if ((ytState === UNSTARTED || ytState === ENDED || ytState === CUED) && currentVid) {
            // YouTube unloaded the paused iframe session -> reload exact same video at saved paused timestamp
            this.ytPlayer.loadVideoById({
              videoId: currentVid,
              startSeconds: Math.floor(Math.max(0, resumeSec)),
            });
            this.ytPlayer.setPlaybackRate(getPlaybackRateForEffect(this.state.effect));
            this.ytPlayer.playVideo();
          } else {
            this.ytPlayer.setPlaybackRate(getPlaybackRateForEffect(this.state.effect));
            this.ytPlayer.playVideo();
          }
          this.scheduleYouTubeResumeWatchdog(this.ytActiveToken, resumeSec);
        }
      } catch {
        const resumeSec = Math.max(this.pausedAtSec, this.state.currentTime);
        void this.tryYouTubeFallback(this.ytCandidateIndex, this.activePlaybackToken, resumeSec);
      }
      return;
    }

    const slot = this.getActiveSlot();
    if (!slot || !slot.el.getAttribute('src')) return;
    if (slot.el.paused || !this.state.isPlaying) {
      const resumeSec = Math.max(
        this.pausedAtSec,
        Number.isFinite(slot.el.currentTime) ? slot.el.currentTime : 0,
        slot.resumeAtSec || 0,
        this.state.currentTime || 0
      );
      this.pausedAtSec = resumeSec;
      slot.resumeAtSec = resumeSec;
      this.failoverTotalStartMs = Date.now();
      this.reconnectAttempts = 0;
      this.lastStreamErrorReason = '';
      this.userIntentPlay = true;
      this.wantsPlay = true;
      this.startBackgroundKeepAlive();
      if (this.ctx && (this.ctx.state === 'suspended' || (this.ctx.state as string) === 'interrupted')) {
        this.ctx.resume().catch(() => {});
      }
      const token = slot.activeToken > 0 ? slot.activeToken : this.activePlaybackToken;
      slot.activeToken = token;

      // If the paused stream URL died, errored, or ended early, reconnect immediately at saved position
      if (slot.el.error || slot.el.ended || slot.el.networkState === 3) {
        this.state.isLoading = true;
        this.emit();
        void this.reconnectStreamAtPosition(token, resumeSec);
        return;
      }

      this.state.isLoading = slot.el.readyState < 3;
      this.emit();
      this.scheduleStallReconnectWatchdog(token, resumeSec, slot.el.readyState >= 3 ? 3000 : 3500);
      slot.el
        .play()
        .then(() => {
          if (token !== this.activePlaybackToken || !this.userIntentPlay) return;
          if (!slot.el.paused) {
            this.hasStartedPlaybackForToken = true;
            this.state.isPlaying = true;
            this.state.isLoading = false;
            this.clearStallWatchdog();
            this.startTrimAndOutroMonitor();
            this.startHtmlProgressTicker();
            this.emit();
          }
        })
        .catch((err) => {
          if (token !== this.activePlaybackToken || !this.userIntentPlay) return;
          if (err instanceof DOMException && err.name === 'NotAllowedError') {
            this.clearStallWatchdog();
            this.state.isLoading = false;
            this.state.isPlaying = false;
            this.emit();
            this.emitPlaybackError('Ketuk tombol Putar untuk memulai pemutaran audio.');
            return;
          }
          if (err instanceof DOMException && err.name === 'AbortError' && !slot.el.error) {
            this.scheduleStallReconnectWatchdog(token, resumeSec, 3500);
            return;
          }
          void this.reconnectStreamAtPosition(token, resumeSec);
        });
    } else {
      this.userIntentPlay = false;
      this.wantsPlay = false;
      if (Number.isFinite(slot.el.currentTime) && slot.el.currentTime > 0.25) {
        this.pausedAtSec = slot.el.currentTime;
        slot.resumeAtSec = slot.el.currentTime;
        this.state.currentTime = slot.el.currentTime;
      } else if (this.state.currentTime > 0.25) {
        this.pausedAtSec = this.state.currentTime;
      }
      this.clearStallWatchdog();
      this.stopHtmlProgressTicker();
      this.stopTrimAndOutroMonitor();
      this.stopSilentKeepAliveAudio();
      this.stopBackgroundKeepAlive();
      this.state.isLoading = false;
      this.state.isPlaying = false;
      slot.el.pause();
      this.emit();
    }
  }

  public seekTo(seconds: number): void {
    const clamped = Math.max(0, Math.min(seconds, this.state.duration || 0));
    this.userSeekedManually = true;
    this.pausedAtSec = clamped;
    this.outroSilenceMs = 0;
    this.preEndFadeStarted = false;
    this.isFadingOutForEnd = false;

    if (this.activeBackend === 'native_android') {
      this.state.currentTime = clamped;
      this.nativeAnchorPosSec = clamped;
      this.nativeLastTickPerfMs =
        typeof performance !== 'undefined' ? performance.now() : Date.now();
      seekNativeStream(clamped);
      this.emitProgress();
      return;
    }

    if (this.activeBackend === 'youtube_iframe' && this.ytPlayer && this.ytPlayerReady) {
      try {
        this.ytPlayer.seekTo(clamped, true);
        this.state.currentTime = clamped;
        this.emitProgress();
      } catch {
        // ignore
      }
      return;
    }

    const slot = this.getActiveSlot();
    if (!slot || !slot.el.getAttribute('src')) return;
    if (slot.volRafId !== null) {
      cancelAnimationFrame(slot.volRafId);
      slot.volRafId = null;
    }
    if (slot.cleanupTimer !== null) {
      window.clearTimeout(slot.cleanupTimer);
      slot.cleanupTimer = null;
    }
    this.enforceSlotVolumeLock(slot);
    try {
      slot.el.currentTime = clamped;
      slot.resumeAtSec = clamped;
      this.state.currentTime = clamped;
      this.emitProgress();
    } catch {
      // ignore
    }
  }

  public pausePlayback(): void {
    this.userIntentPlay = false;
    this.wantsPlay = false;
    if (this.ytAutoResumeTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.ytAutoResumeTimer);
      this.ytAutoResumeTimer = null;
    }
    this.clearYouTubeTimers();
    this.clearStallWatchdog();
    this.stopHtmlProgressTicker();
    this.stopTrimAndOutroMonitor();
    this.stopSilentKeepAliveAudio();
    this.stopBackgroundKeepAlive();
    if (this.activeBackend === 'native_android') {
      markUserToggleAction();
      this.stopAndClearAllHtml5Audio();
      this.stopNativeProgressTicker();
      this.nativeLastTickPerfMs = 0;
      if (this.state.currentTime > 0.25) {
        this.pausedAtSec = this.state.currentTime;
      }
      pauseNativeStream();
      this.state.isLoading = false;
      this.state.isPlaying = false;
      this.emit();
      return;
    }
    if (this.activeBackend === 'youtube_iframe' && this.ytPlayer && this.ytPlayerReady) {
      try {
        const curYt = this.ytPlayer.getCurrentTime();
        if (Number.isFinite(curYt) && curYt > 0.25) {
          this.pausedAtSec = curYt;
          this.state.currentTime = curYt;
        } else if (this.state.currentTime > 0.25) {
          this.pausedAtSec = this.state.currentTime;
        }
        this.ytPlayer.pauseVideo();
      } catch {
        // ignore
      }
    }
    const slot = this.getActiveSlot();
    if (slot) {
      if (Number.isFinite(slot.el.currentTime) && slot.el.currentTime > 0.25) {
        this.pausedAtSec = slot.el.currentTime;
        slot.resumeAtSec = slot.el.currentTime;
        this.state.currentTime = slot.el.currentTime;
      }
      if (!slot.el.paused) {
        try {
          slot.el.pause();
        } catch {
          // ignore
        }
      }
    }
    this.state.isLoading = false;
    this.state.isPlaying = false;
    this.emit();
  }

  public restartCurrentTrack(): void {
    this.isFadingOutForEnd = false;
    this.preEndFadeStarted = false;
    this.outroSilenceMs = 0;
    this.userSeekedManually = false;
    this.smartHookHandledForTrack = false;
    this.seekTo(0);
    if (this.state.smartHookActive) {
      this.tryApplySmartHookForActiveTrack();
    }
    this.resumeActiveSource();
    this.startTrimAndOutroMonitor();
  }

  public setMasterVolume(volume: number): void {
    const clamped = Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : DEFAULT_MASTER_VOLUME));
    this.userMasterVolume = clamped;
    this.state.masterVolume = clamped;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(STORAGE_VOLUME_KEY, String(clamped));
      }
    } catch {
      // ignore
    }
    this.syncMasterOutputVolume();
    this.emit();
  }

  public lockMasterVolume(volume?: number): void {
    if (typeof volume === 'number' && Number.isFinite(volume)) {
      const clamped = Math.max(0, Math.min(1, volume));
      if (clamped !== this.userMasterVolume) {
        this.userMasterVolume = clamped;
        this.state.masterVolume = clamped;
        try {
          if (typeof localStorage !== 'undefined') {
            localStorage.setItem(STORAGE_VOLUME_KEY, String(clamped));
          }
        } catch {
          // ignore
        }
      }
    }
    this.syncMasterOutputVolume();
  }

  public setSleepFadeFactor(factor: number): void {
    const clamped = Math.max(0, Math.min(1, Number.isFinite(factor) ? factor : 1));
    this.sleepFadeFactor = clamped;
    this.syncMasterOutputVolume();
  }

  public setNightComfortMode(enabled: boolean): void {
    this.ensureAudioContext();
    this.state.nightComfortActive = enabled;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(STORAGE_NIGHT_COMFORT_KEY, String(enabled));
      }
    } catch {
      // ignore
    }
    this.applyEffectGraph();
    this.emit();
  }

  public setAutoSkipIntroOutroEnabled(enabled: boolean): void {
    this.state.autoSkipIntroOutro = enabled;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(STORAGE_AUTO_SKIP_KEY, String(enabled));
      }
    } catch {
      // ignore
    }
    this.emit();
  }

  public setAutoDjMixEnabled(enabled: boolean): void {
    this.state.autoDjMixActive = enabled;
    if (!enabled) {
      this.tempoBlendFactor = 1.0;
      this.applyPlaybackRateToElement();
    }
    this.emit();
  }

  public setSmartHookEnabled(enabled: boolean): void {
    this.state.smartHookActive = enabled;
    this.smartHookHandledForTrack = false;
    if (enabled) {
      this.userSeekedManually = false;
      this.tryApplySmartHookForActiveTrack();
      this.startTrimAndOutroMonitor();
    } else {
      this.smartHookStartTime = null;
      this.smartHookEndTime = null;
      this.state.smartHookRemainingSec = null;
    }
    this.emit();
  }

  public setEffect(effect: SoundEffectMode): void {
    this.ensureAudioContext();
    this.state.effect = effect;
    this.applyEffectGraph();
    this.emit();
  }

  private applyEffectiveDeviceStatus(effectiveConnected: boolean, label: string): void {
    const wasEightDActive = this.state.deviceStatus.eightDActive;
    const shouldAutoDisable = !effectiveConnected && wasEightDActive;
    const nextEightDActive = effectiveConnected ? wasEightDActive : false;

    if (shouldAutoDisable) {
      try {
        localStorage.setItem(STORAGE_8D_KEY, 'false');
      } catch {
        // ignore storage errors
      }
      this.crossfadeSpatialBypass(false, EIGHT_D_BYPASS_FADE_SEC);
    }

    this.state.deviceStatus = {
      twsConnected: effectiveConnected,
      deviceLabel: label,
      eightDActive: nextEightDActive,
    };

    this.update8DLoop();
    this.emit();

    if (shouldAutoDisable) {
      const msg = 'TWS terputus · Mode 8D dinonaktifkan';
      this.eightDAutoDisableListeners.forEach((cb) => cb(msg));
    }
  }

  public syncDetectedAudioDevice(detected: DetectedAudioOutputState): void {
    if (detected.isHeadsetConnected !== this.hardwareTwsConnected) {
      this.hardwareTwsConnected = detected.isHeadsetConnected;
      this.manualTwsOverride = null;
    }
    this.hardwareDeviceLabel = detected.deviceLabel;

    const effectiveConnected =
      this.manualTwsOverride !== null ? this.manualTwsOverride : detected.isHeadsetConnected;
    const label = effectiveConnected
      ? detected.isHeadsetConnected
        ? detected.deviceLabel
        : 'TWS Bluetooth'
      : 'Speaker Perangkat';

    if (
      this.state.deviceStatus.twsConnected === effectiveConnected &&
      this.state.deviceStatus.deviceLabel === label &&
      (!this.state.deviceStatus.eightDActive || effectiveConnected)
    ) {
      return;
    }
    this.applyEffectiveDeviceStatus(effectiveConnected, label);
  }

  public ensureBackgroundAudioKeepAlive(): void {
    if (!this.userIntentPlay || !this.wantsPlay || this.isFadingOutForEnd) return;
    if (this.activeBackend === 'native_android') {
      return;
    }

    if (this.ctx) {
      const ctxState = this.ctx.state as string;
      if (ctxState === 'suspended' || ctxState === 'interrupted') {
        this.ctx.resume().catch(() => {});
      }
    }

    let currentTimeSec = this.state.currentTime;
    let durationSec = this.state.duration;

    if (this.activeBackend === 'html_audio') {
      const slot = this.channels[this.activeChannelId];
      const isDocHidden = typeof document !== 'undefined' && document.hidden;
      if (
        !isNativeAndroidPlatform() &&
        (isDocHidden || this.state.isLoading || !slot || slot.el.paused)
      ) {
        this.startSilentKeepAliveAudio();
      }
      if (
        slot &&
        slot.activeToken === this.activePlaybackToken &&
        Boolean(slot.loadedStreamUrl || slot.el.getAttribute('src'))
      ) {
        if (
          this.userIntentPlay &&
          this.wantsPlay &&
          !slot.el.error &&
          slot.el.paused &&
          !slot.el.ended &&
          !slot.awaitingMetadataIntroCheck &&
          slot.el.readyState >= 2
        ) {
          slot.el.play().catch(() => {});
        }
        if (Number.isFinite(slot.el.currentTime) && slot.el.currentTime >= 0) {
          currentTimeSec = slot.el.currentTime;
          this.state.currentTime = currentTimeSec;
        }
        if (Number.isFinite(slot.el.duration) && slot.el.duration > 0) {
          durationSec = this.getEffectiveTrackDuration(slot.el.duration);
          this.state.duration = durationSec;
        }
      }
    } else if (
      this.activeBackend === 'youtube_iframe' &&
      this.ytPlayer &&
      this.ytPlayerReady
    ) {
      this.startSilentKeepAliveAudio();
      try {
        const PAUSED = window.YT?.PlayerState?.PAUSED ?? 2;
        if (this.ytPlayer.getPlayerState() === PAUSED && this.userIntentPlay && this.wantsPlay) {
          this.ytPlayer.playVideo();
        }
        const t = this.ytPlayer.getCurrentTime();
        if (Number.isFinite(t) && t >= 0) {
          currentTimeSec = t;
        }
      } catch {
        // ignore
      }
    }

    if (this.currentTrackMeta) {
      const rate = getPlaybackRateForEffect(this.state.effect);
      reinforceActiveMediaSession(
        this.currentTrackMeta,
        true,
        durationSec > 0 ? durationSec : this.currentTrackMeta.duration || 0,
        currentTimeSec,
        undefined,
        rate
      );
    }
  }

  private startSilentKeepAliveAudio(): void {
    if (typeof window === 'undefined' || typeof Audio === 'undefined') return;
    if (isNativeAndroidPlatform()) return;
    try {
      if (!this.silentKeepAliveEl) {
        const sampleRate = 8000;
        const numSamples = sampleRate; // 1.0s of pure silence to avoid loop churn on mobile lock screen
        const buffer = new ArrayBuffer(44 + numSamples);
        const view = new DataView(buffer);
        const writeStr = (offset: number, str: string) => {
          for (let i = 0; i < str.length; i += 1) view.setUint8(offset + i, str.charCodeAt(i));
        };
        writeStr(0, 'RIFF');
        view.setUint32(4, 36 + numSamples, true);
        writeStr(8, 'WAVE');
        writeStr(12, 'fmt ');
        view.setUint32(16, 16, true);
        view.setUint16(20, 1, true); // PCM
        view.setUint16(22, 1, true); // Mono
        view.setUint32(24, sampleRate, true);
        view.setUint32(28, sampleRate, true);
        view.setUint16(32, 1, true);
        view.setUint16(34, 8, true);
        writeStr(36, 'data');
        view.setUint32(40, numSamples, true);
        new Uint8Array(buffer, 44).fill(128); // 8-bit unsigned silence = 128
        const blobUrl = URL.createObjectURL(new Blob([buffer], { type: 'audio/wav' }));
        this.ownedBlobUrls.add(blobUrl);

        const el = new Audio(blobUrl);
        el.loop = true;
        el.volume = 0.01;
        el.setAttribute('playsinline', 'true');
        el.setAttribute('aria-hidden', 'true');
        el.preload = 'auto';
        this.silentKeepAliveEl = el;
      }
      if (this.silentKeepAliveEl.paused && this.wantsPlay) {
        this.silentKeepAliveEl.play().catch(() => {});
      }
    } catch {
      // ignore autoplay restrictions safely
    }
  }

  private stopSilentKeepAliveAudio(): void {
    if (!this.silentKeepAliveEl) return;
    try {
      this.silentKeepAliveEl.pause();
    } catch {
      // ignore
    }
  }

  private startBackgroundKeepAlive(): void {
    if (typeof window === 'undefined') return;
    if (this.keepAliveTimer !== null) return;
    this.keepAliveTimer = window.setInterval(() => {
      if (!this.wantsPlay) {
        this.stopBackgroundKeepAlive();
        return;
      }
      this.ensureBackgroundAudioKeepAlive();
    }, BACKGROUND_KEEP_ALIVE_INTERVAL_MS);
  }

  private stopBackgroundKeepAlive(): void {
    if (this.keepAliveTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.keepAliveTimer);
      this.keepAliveTimer = null;
    }
  }

  private setupBackgroundKeepAliveListeners(): void {
    const keepAliveHandler = () => {
      if (this.wantsPlay && !this.isFadingOutForEnd) {
        this.ensureBackgroundAudioKeepAlive();
      }
    };
    document.addEventListener('visibilitychange', keepAliveHandler);
    window.addEventListener('blur', keepAliveHandler);
    window.addEventListener('focus', keepAliveHandler);
    window.addEventListener('pageshow', keepAliveHandler);
  }

  private setupDeviceDetection(): void {
    const checkDevices = async () => {
      try {
        if (!navigator.mediaDevices?.enumerateDevices) return;
        const devices = await navigator.mediaDevices.enumerateDevices();
        const detected = detectAudioOutputFromDevices(devices);
        this.syncDetectedAudioDevice(detected);
      } catch {
        // ignore permission/device errors safely
      }
    };

    void checkDevices();
    navigator.mediaDevices?.addEventListener?.('devicechange', checkDevices);
    window.addEventListener('focus', () => {
      void checkDevices();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        void checkDevices();
      }
    });
  }

  public setEightDEnabled(enabled: boolean): boolean {
    if (enabled && !this.state.deviceStatus.twsConnected) {
      if (this.state.deviceStatus.eightDActive) {
        this.applyEffectiveDeviceStatus(false, this.state.deviceStatus.deviceLabel);
      }
      return false;
    }

    this.ensureAudioContext();
    try {
      localStorage.setItem(STORAGE_8D_KEY, String(enabled));
    } catch {
      // ignore storage errors
    }
    this.state.deviceStatus = {
      ...this.state.deviceStatus,
      eightDActive: enabled,
    };
    this.crossfadeSpatialBypass(enabled, EIGHT_D_BYPASS_FADE_SEC);
    this.update8DLoop();
    this.emit();
    return true;
  }

  public toggleEightD(): { toggled: boolean; active: boolean; blockedByNoTws: boolean } {
    if (!this.state.deviceStatus.twsConnected) {
      if (this.state.deviceStatus.eightDActive) {
        this.setEightDEnabled(false);
      }
      return { toggled: false, active: false, blockedByNoTws: true };
    }
    const next = !this.state.deviceStatus.eightDActive;
    const ok = this.setEightDEnabled(next);
    return {
      toggled: ok,
      active: this.state.deviceStatus.eightDActive,
      blockedByNoTws: !ok,
    };
  }

  public simulateTwsConnection(connected: boolean): void {
    this.manualTwsOverride = connected;
    const label = connected
      ? this.hardwareTwsConnected
        ? this.hardwareDeviceLabel
        : 'TWS Bluetooth'
      : 'Speaker Perangkat';
    this.applyEffectiveDeviceStatus(connected, label);
  }
}

export const soundclubEngine = new SoundclubAudioEngine();
