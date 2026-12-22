import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import Hls from 'hls.js';
import type { Track } from '../types/music';
import { syncMediaSessionMetadata, syncMediaSessionPosition } from './mediaSessionService';
import {
  evictStreamCacheUrl,
  inferAudioProviderFromUrl,
  isAudibleStreamCandidate,
  optimizeArtworkUrl,
  resolveAudioStream,
  setMeteredNetworkHint,
} from './audioResolver';
import { evictCatalogStreamCacheUrl, resolveFreshBackupStreams } from './musicCatalog';
import { classifyTrackDNA } from './smartQueueService';

export interface NativeMediaActionEvent {
  action: 'play' | 'pause' | 'next' | 'prev' | 'seekTo' | 'stop' | 'ended' | 'nativeTrackAdvanced';
  positionSec?: number;
  positionMs?: number;
}

export interface NativePlaybackStateEvent {
  state: 'IDLE' | 'LOADING' | 'BUFFERING' | 'PLAYING' | 'PAUSED' | 'ENDED' | 'ERROR';
  isPlaying?: boolean;
  isPrepared?: boolean;
  isBuffering?: boolean;
  positionMs: number;
  durationMs: number;
  durationSec?: number;
  streamUrl?: string;
  trackId?: string;
  playSessionId?: number;
  sessionId?: number;
  requestId?: number;
  clientRequestId?: number;
  nativeSeq?: number;
  emittedAtMs?: number;
  emittedAtElapsedMs?: number;
  playbackRate?: number;
  audioMode?: string;
  error?: string;
}

export interface NativeTrackAdvancedEvent {
  sessionId?: number;
  playSessionId?: number;
  trackId?: string;
  title?: string;
  artist?: string;
  album?: string;
  artworkUrl?: string;
  durationMs?: number;
  durationSec?: number;
  streamUrl?: string;
  positionMs?: number;
  isPlaying?: boolean;
  isPrepared?: boolean;
  isBuffering?: boolean;
  emittedAtMs?: number;
  isPrevious?: boolean;
  source?: string;
  userExplicitlyPaused?: boolean;
  track?: Partial<Track> & { trackId?: string; artwork?: string; durationMs?: number };
  upNextQueue?: NativeUpNextQueueItem[];
  playHistoryStack?: NativeUpNextQueueItem[];
}

export interface NativeTrackChangedEvent extends NativePlaybackStateEvent {
  title?: string;
  artist?: string;
  album?: string;
  artworkUrl?: string;
  source?: 'js_bridge' | 'notification' | 'dynamic_island' | 'media_session' | 'auto_next' | 'skip_recovery' | string;
  userExplicitlyPaused?: boolean;
  isPrevious?: boolean;
  track?: Partial<Track> & { trackId?: string; artwork?: string; durationMs?: number };
  upNextQueue?: NativeUpNextQueueItem[];
  playHistoryStack?: NativeUpNextQueueItem[];
}

export interface NativeQueueRefillEvent {
  sessionId?: number;
  playSessionId?: number;
  reason?: string;
  remainingCount?: number;
  activeTrackId?: string;
}

export interface NativeRequestFreshStreamEvent {
  sessionId?: number;
  playSessionId?: number;
  trackId?: string;
  title?: string;
  artist?: string;
  streamUrl?: string;
  provider?: string;
  failedProvider?: string;
  resumePositionMs?: number;
  positionSec?: number;
  reason?: string;
}

export interface NativeScreenStateEvent {
  isScreenOn: boolean;
}

export interface NativeUpNextQueueItem {
  trackId: string;
  title: string;
  artist: string;
  album?: string;
  artworkUrl?: string;
  durationSec?: number;
  durationMs?: number;
  streamUrl: string;
  backupUrls?: string[];
  userAgent?: string;
  headers?: Record<string, string>;
  languageBucket?: string;
  subRegion?: string;
  subGenre?: string;
  formatMode?: string;
  mood?: string;
  energyLevel?: number;
  smartScore?: number;
  era?: string;
  bucketConfidence?: number;
}

export interface NativePlaybackSyncPayload {
  trackId?: string;
  title: string;
  artist: string;
  album: string;
  artworkUrl: string;
  streamUrl: string;
  backupUrls?: string[];
  headers?: Record<string, string>;
  languageBucket?: string;
  subRegion?: string;
  subGenre?: string;
  formatMode?: string;
  isPlaying: boolean;
  positionMs: number;
  durationMs: number;
  playbackSpeed: number;
  audioMode?: string;
  lyricLine?: string;
  nextLyricLine?: string;
  lyricWord?: string;
  deviceLabel?: string;
  engineMode?: 'native' | 'html5';
  playSessionId?: number;
  sessionId?: number;
  nextTrackId?: string;
  nextTitle?: string;
  nextArtist?: string;
  nextAlbum?: string;
  nextArtworkUrl?: string;
  nextStreamUrl?: string;
  nextDurationMs?: number;
  nextHeaders?: Record<string, string>;
  nextLanguageBucket?: string;
  nextSubRegion?: string;
  nextSubGenre?: string;
  nextFormatMode?: string;
}

export interface NativeTakeoverSnapshot {
  sessionId?: number;
  playSessionId?: number;
  requestId?: number;
  clientRequestId?: number;
  nativeSeq?: number;
  trackId?: string;
  state?: 'IDLE' | 'LOADING' | 'PLAYING' | 'PAUSED' | 'ENDED' | 'ERROR';
  takeoverActive: boolean;
  isPlaying: boolean;
  isPrepared?: boolean;
  isBuffering?: boolean;
  emittedAtMs?: number;
  emittedAtElapsedMs?: number;
  playbackRate?: number;
  audioMode?: string;
  positionMs: number;
  durationMs: number;
  durationSec?: number;
  title?: string;
  artist?: string;
  album?: string;
  artworkUrl?: string;
  streamUrl?: string;
  lyricLine?: string;
  nextLyricLine?: string;
  lyricWord?: string;
  source?: string;
  userExplicitlyPaused?: boolean;
  track?: Partial<Track> & { trackId?: string; artwork?: string; durationMs?: number };
  upNextQueue?: NativeUpNextQueueItem[];
  playHistoryStack?: NativeUpNextQueueItem[];
}

export interface NativeIslandCapability {
  hasNativeIsland: boolean;
  hasDisplayCutout?: boolean;
  canDrawOverlay: boolean;
}

export interface DynamicIslandStatus {
  hasNativeSystemIsland: boolean;
  detectedSystemName: string;
  canDrawOverlays: boolean;
  userEnabled: boolean;
  userExplicitlySet: boolean;
  promptShown: boolean;
  shouldPromptOverlay: boolean;
}

interface MusicPlaybackPluginInterface {
  syncPlaybackState(options: NativePlaybackSyncPayload): Promise<void>;
  updateMetadata(options: {
    trackId?: string;
    title: string;
    artist: string;
    album: string;
    artworkUrl: string;
    languageBucket?: string;
    subRegion?: string;
    subGenre?: string;
    formatMode?: string;
    isPlaying: boolean;
    durationMs: number;
    durationSec?: number;
    playSessionId?: number;
    sessionId?: number;
  }): Promise<void>;
  setNextTrack(options: {
    trackId?: string;
    title: string;
    artist: string;
    album?: string;
    artworkUrl?: string;
    streamUrl: string;
    url?: string;
    durationSec?: number;
    durationMs?: number;
    headers?: Record<string, string>;
    languageBucket?: string;
    subRegion?: string;
    subGenre?: string;
    formatMode?: string;
  }): Promise<void>;
  setUpNextQueue(options: { tracks: NativeUpNextQueueItem[]; playedKeys?: string[] }): Promise<void>;
  setHistoryStack(options: { tracks: NativeUpNextQueueItem[] }): Promise<void>;
  playNext(options?: { source?: string }): Promise<void>;
  playPrevious(options?: { source?: string }): Promise<void>;
  play(options: {
    trackId?: string;
    url: string;
    backupUrls?: string[];
    headers?: Record<string, string>;
    userAgent?: string;
    title: string;
    artist: string;
    album: string;
    artworkUrl: string;
    languageBucket?: string;
    subRegion?: string;
    subGenre?: string;
    formatMode?: string;
    positionMs?: number;
    durationMs?: number;
    durationSec?: number;
    playbackSpeed?: number;
    audioMode?: string;
    volume?: number;
    playSessionId?: number;
    sessionId?: number;
    requestId?: number;
    clientRequestId?: number;
    nextTrackId?: string;
    nextTitle?: string;
    nextArtist?: string;
    nextAlbum?: string;
    nextArtworkUrl?: string;
    nextStreamUrl?: string;
    nextDurationMs?: number;
    nextHeaders?: Record<string, string>;
    nextLanguageBucket?: string;
    nextSubRegion?: string;
    nextSubGenre?: string;
    nextFormatMode?: string;
    isPrevious?: boolean;
    source?: string;
    tapResolveMs?: number;
    tapCacheHit?: boolean;
    tapProvider?: string;
    tapBridgeMs?: number;
  }): Promise<void>;
  updateCandidateUrls?: (options: { trackId: string; backupUrls: string[] }) => Promise<void>;
  cancelPendingLoad?: (options?: { requestId?: number; clientRequestId?: number }) => Promise<void>;
  pause(): Promise<void>;
  resume(): Promise<void>;
  seekTo(options: { positionMs: number }): Promise<void>;
  stop(): Promise<void>;
  setVolume(options: { volume: number }): Promise<void>;
  setPlaybackSpeed(options: { speed: number; audioMode?: string }): Promise<void>;
  setLyricLine(options: { lyric: string; nextLyric?: string; lyricWord?: string }): Promise<void>;
  setIslandOffsetY(options: { offsetDp: number }): Promise<void>;
  setIslandBounds(options: {
    x: number;
    y: number;
    width: number;
    height: number;
    topPx?: number;
    widthPx?: number;
    heightPx?: number;
  }): Promise<void>;
  getState(): Promise<NativeTakeoverSnapshot>;
  getActiveTrackState(): Promise<NativeTakeoverSnapshot>;
  getIslandCapability(): Promise<NativeIslandCapability>;
  checkOverlayPermission(): Promise<{ granted: boolean }>;
  canDrawOverlays(): Promise<{ granted: boolean }>;
  requestOverlayPermission(): Promise<{ granted?: boolean } | void>;
  setCapsuleMode(options: { mode: string }): Promise<void>;
  getDynamicIslandStatus(): Promise<DynamicIslandStatus>;
  setDynamicIslandEnabled(options: { enabled: boolean }): Promise<{
    enabled: boolean;
    userExplicitlySet: boolean;
    canDrawOverlays: boolean;
    needsPermission: boolean;
  }>;
  markDynamicIslandPromptShown(): Promise<{ ok: boolean }>;
  openOverlayPermissionSettings(): Promise<{ opened: boolean; canDrawOverlays: boolean }>;
  httpGetText(options: { url: string; headers?: Record<string, string> }): Promise<{
    status: number;
    text?: string;
    body?: string;
  }>;
  moveToBackground(): Promise<void>;
  isMeteredNetwork(): Promise<{ metered: boolean }>;
  isIgnoringBatteryOptimizations?: () => Promise<{ ignoring: boolean }>;
  openBatteryOptimizationSettings?: () => Promise<{ opened: boolean; ignoring: boolean }>;
  addListener(
    eventName: 'playbackState' | 'playbackStateChanged' | 'timeupdate' | 'seekCompleted',
    listenerFunc: (event: NativePlaybackStateEvent) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'trackChanged',
    listenerFunc: (event: NativeTrackChangedEvent) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'nativeTrackAdvanced',
    listenerFunc: (event: NativeTrackAdvancedEvent) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'remoteControlAction',
    listenerFunc: (event: NativeMediaActionEvent) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'requestFreshStream',
    listenerFunc: (event: NativeRequestFreshStreamEvent) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'requestQueueRefill',
    listenerFunc: (event: NativeQueueRefillEvent) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'screenStateChanged',
    listenerFunc: (event: NativeScreenStateEvent) => void
  ): Promise<PluginListenerHandle>;
}

interface SoundwayBackgroundPluginInterface {
  syncPlaybackState(options: NativePlaybackSyncPayload): Promise<void>;
  stopPlaybackService(): Promise<void>;
  getNativePlaybackSnapshot(): Promise<NativeTakeoverSnapshot>;
  getIslandCapability(): Promise<NativeIslandCapability>;
  canDrawOverlays(): Promise<{ granted: boolean }>;
  requestOverlayPermission(): Promise<void>;
  moveToBackground(): Promise<void>;
  addListener(
    eventName: 'mediaAction',
    listenerFunc: (event: NativeMediaActionEvent) => void
  ): Promise<PluginListenerHandle>;
}

interface CapacitorAppPluginInterface {
  addListener(
    eventName: 'appStateChange',
    listenerFunc: (state: { isActive: boolean }) => void
  ): Promise<PluginListenerHandle>;
}

const MusicPlayback = registerPlugin<MusicPlaybackPluginInterface>('MusicPlayback');
const SoundwayBackground = registerPlugin<SoundwayBackgroundPluginInterface>('SoundwayBackground');
const CapacitorAppPlugin = Capacitor.isPluginAvailable('App')
  ? registerPlugin<CapacitorAppPluginInterface>('App')
  : null;

const NATIVE_FAILOVER_WATCHDOG_MS = 7500;
const HTML5_LOAD_TIMEOUT_MS = 6500;
const HTML5_STALL_WATCHDOG_MS = 2500;
const USER_TOGGLE_GUARD_MS = 800;
const OUTGOING_FADE_MS = 0;
const INCOMING_RAMP_MS = 0;
const INCOMING_RAMP_START_FACTOR = 1.0;
const SILENT_UNLOCK_WAV =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

export function isNativeAndroidPlatform(): boolean {
  try {
    return Boolean(Capacitor?.isNativePlatform?.() && Capacitor.getPlatform() === 'android');
  } catch {
    return false;
  }
}

function sanitizeBridgeText(value: unknown, fallback = '', maxLen = 200): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  if (trimmed.length === 0) return fallback;
  return trimmed.length > maxLen ? trimmed.slice(0, maxLen) : trimmed;
}

function sanitizeBridgeUrl(value: unknown): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  return /^https?:\/\//i.test(trimmed) ? trimmed : '';
}

function sanitizeBridgeArtworkUrl(value: unknown): string {
  if (typeof value !== 'string') return '';
  return optimizeArtworkUrl(value, 250);
}

function sanitizeBridgeInt(value: unknown, fallback = 0): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num) || num < 0) return fallback;
  return Math.round(num);
}

function sanitizeBridgeSpeed(value: unknown): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num) || num <= 0) return 1;
  return Math.max(0.25, Math.min(3, num));
}

function sanitizeBridgeVolume(value: unknown): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return 1;
  return Math.max(0, Math.min(1, num));
}

function sanitizeBridgeHeaders(headers: unknown): Record<string, string> | undefined {
  if (!headers || typeof headers !== 'object') return undefined;
  const out: Record<string, string> = {};
  let hasEntries = false;
  for (const [k, v] of Object.entries(headers as Record<string, unknown>)) {
    if (typeof k === 'string' && typeof v === 'string') {
      const ck = k.trim();
      const cv = v.trim();
      if (ck && cv) {
        out[ck] = cv;
        hasEntries = true;
      }
    }
  }
  return hasEntries ? out : undefined;
}

function sanitizeBridgeBackupUrls(urls: unknown): string[] {
  if (!Array.isArray(urls)) return [];
  const out: string[] = [];
  for (const u of urls) {
    const clean = sanitizeBridgeUrl(u);
    if (clean && !out.includes(clean)) {
      out.push(clean);
    }
  }
  return out;
}

function resolveBridgeTrackDna(track?: Track | null): {
  languageBucket: string;
  subRegion: string;
  subGenre: string;
  formatMode: string;
  era: string;
  bucketConfidence: number;
} {
  if (!track) {
    return { languageBucket: '', subRegion: '', subGenre: '', formatMode: '', era: '', bucketConfidence: 0 };
  }
  const dna = classifyTrackDNA(track);
  return {
    languageBucket: sanitizeBridgeText(track.languageBucket || dna.languageBucket, '', 48),
    subRegion: sanitizeBridgeText(track.subRegion || dna.subRegion || '', '', 48),
    subGenre: sanitizeBridgeText(track.subGenre || dna.subGenre, '', 64),
    formatMode: sanitizeBridgeText(track.formatMode || dna.formatMode, '', 48),
    era: sanitizeBridgeText(track.era || dna.era || '', '', 32),
    bucketConfidence:
      typeof track.bucketConfidence === 'number' && Number.isFinite(track.bucketConfidence)
        ? Math.max(0, Math.min(1, track.bucketConfidence))
        : dna.confidence,
  };
}

let lastSyncSig = '';
let lastPosSyncAt = 0;
let hasSyncedTrackInSession = false;
let lastLyricSent = '';
let lastUserToggleAt = 0;
let lastUserIntendedPlaying: boolean | null = null;
let pendingNativeTransitionDirection: 1 | -1 = 1;
let sessionIsPrevious = false;
let sessionTapResolveMs = 0;
let sessionTapCacheHit = false;
let sessionTapProvider = '';
let sessionBridgeDispatchStartMs = 0;
let pendingHtmlSeekSec: number | null = null;
let bridgeSeekGuard: { targetPosMs: number; expiresAt: number } | null = null;

export function markNativeTransitionDirection(direction: 1 | -1): void {
  pendingNativeTransitionDirection = direction === -1 ? -1 : 1;
}

export function markUserToggleAction(intendedPlaying?: boolean): void {
  lastUserToggleAt = Date.now();
  if (typeof intendedPlaying === 'boolean') {
    lastUserIntendedPlaying = intendedPlaying;
  }
}

type BridgeEngineMode = 'native' | 'html5';

let bridgeSessionSeq = 0;
let activeSessionId = 0;
let sessionPlaySessionId = 0;
let lastAppliedNativeSessionId = 0;
let activeClientRequestId = 0;
let lastNativeSeq = 0;
let awaitingNewTrackSession = false;
let activeEngine: BridgeEngineMode = 'native';
let lockedEngine: BridgeEngineMode | null = null;
let nativeConfirmedPlaying = false;
let nativeLoadingClearedForSession = false;
let nativeBaselinePosMs = 0;
let lastLiveTimeUpdateEmitAt = 0;
let freshReResolveAttempted = false;
const failedSessionUrls = new Set<string>();
const failedSessionProviders = new Set<string>();

export interface NativeEventFenceState {
  activeTrackId: string;
  activeRequestId: number;
  lastNativeSeq: number;
}

export function shouldAcceptNativeEvent(
  event: {
    trackId?: string;
    requestId?: number;
    clientRequestId?: number;
    nativeSeq?: number;
    source?: string;
  },
  state: NativeEventFenceState
): boolean {
  const evtSource = sanitizeBridgeText(event.source, 'js_bridge', 64);
  const isNativeOriginated =
    evtSource === 'notification' ||
    evtSource === 'dynamic_island' ||
    evtSource === 'media_session' ||
    evtSource === 'auto_next' ||
    evtSource === 'skip_recovery';
  const evtNativeSeq =
    typeof event.nativeSeq === 'number' && Number.isFinite(event.nativeSeq) && event.nativeSeq > 0
      ? event.nativeSeq
      : 0;
  if (evtNativeSeq > 0 && state.lastNativeSeq > 0 && evtNativeSeq < state.lastNativeSeq) {
    return false;
  }
  const evtReqId =
    typeof event.requestId === 'number' && event.requestId > 0
      ? event.requestId
      : typeof event.clientRequestId === 'number' && event.clientRequestId > 0
      ? event.clientRequestId
      : 0;
  if (isNativeOriginated || (evtReqId === 0 && evtNativeSeq > state.lastNativeSeq)) {
    return true;
  }
  const evtTrackId = sanitizeBridgeText(event.trackId, '', 200);
  const activeTrackId = sanitizeBridgeText(state.activeTrackId, '', 200);
  if (activeTrackId && evtTrackId && evtTrackId !== activeTrackId) {
    return false;
  }
  if (evtReqId > 0 && state.activeRequestId > 0 && evtReqId < state.activeRequestId) {
    return false;
  }
  return true;
}

export function cancelPendingNativeLoad(requestId?: number): void {
  if (!isNativeAndroidPlatform()) return;
  try {
    const req =
      typeof requestId === 'number' && Number.isFinite(requestId) && requestId > 0
        ? Math.floor(requestId)
        : activeClientRequestId;
    void MusicPlayback.cancelPendingLoad?.({ requestId: req, clientRequestId: req })?.catch(() => {});
  } catch {
    // ignore cancel errors
  }
}

function normalizeBridgeDurationSec(
  durationSec: unknown,
  durationMs: unknown,
  fallbackSec = 0
): number {
  if (typeof durationSec === 'number' && Number.isFinite(durationSec) && durationSec > 0) {
    return durationSec > 10000 ? durationSec / 1000 : durationSec;
  }
  if (typeof durationMs === 'number' && Number.isFinite(durationMs) && durationMs > 0) {
    return durationMs / 1000;
  }
  if (typeof fallbackSec === 'number' && Number.isFinite(fallbackSec) && fallbackSec > 0) {
    return fallbackSec > 10000 ? fallbackSec / 1000 : fallbackSec;
  }
  return 0;
}
let failoverWatchdogTimer: number | null = null;
let htmlLoadTimeoutTimer: number | null = null;
let htmlStallWatchdogTimer: number | null = null;
let htmlProgressTimer: number | null = null;
const MAX_CLOCK_EXTRAPOLATION_MS = 250;
const CLOCK_ADVANCE_FRESHNESS_MS = 450;
let candidateUrls: string[] = [];
let candidateIndex = 0;
let diagnosticReasons: string[] = [];
let sessionHeadersByUrl: Record<string, Record<string, string>> = {};
let sessionDefaultHeaders: Record<string, string> | undefined;
let sessionTrack: Track | null = null;
let sessionDurationSec = 0;
let sessionPositionSec = 0;
let sessionVolume = 1.0;
let sessionPlaybackSpeed = 1;
let sessionAudioMode = 'original';
let fallbackAudioEl: HTMLAudioElement | null = null;
let fallbackHlsInstance: Hls | null = null;
let htmlAudioUnlocked = false;
let nativeBridgeListenerAttached = false;
let anchorPositionMs = 0;
let anchorPerfMs = 0;
let lastAdvancePerfMs = 0;
let lastAdvancePositionMs = -1;
let lastAuthoritativeNativePlaying = false;
let lastAuthoritativeNativeBuffering = false;
let lastAuthoritativeNativeSpeed = 1;
let lastAuthoritativeAudioMode = 'original';
let externalAuthoritativePositionProviderMs: (() => number) | null = null;

export function stampLocalMonotonicClock(
  posMs: number,
  playing: boolean,
  speed?: number,
  buffering = false,
  audioMode?: string
): void {
  const perfNow = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const nextPosMs = Math.max(0, Math.round(posMs || 0));
  const wasPlaying = lastAuthoritativeNativePlaying && !lastAuthoritativeNativeBuffering;
  if (!playing || buffering) {
    lastAdvancePerfMs = 0;
  } else if (
    !wasPlaying ||
    lastAdvancePositionMs < 0 ||
    nextPosMs < lastAdvancePositionMs - 250 ||
    nextPosMs > lastAdvancePositionMs + 20
  ) {
    lastAdvancePerfMs = perfNow;
  }
  lastAdvancePositionMs = nextPosMs;
  anchorPositionMs = nextPosMs;
  anchorPerfMs = perfNow;
  lastAuthoritativeNativePlaying = playing;
  lastAuthoritativeNativeBuffering = buffering;
  if (typeof speed === 'number' && Number.isFinite(speed) && speed > 0) {
    lastAuthoritativeNativeSpeed = speed;
  }
  if (typeof audioMode === 'string' && audioMode.trim()) {
    lastAuthoritativeAudioMode = audioMode.trim();
  }
}

export function getLastAdvancePerfMs(): number {
  return lastAdvancePerfMs;
}

export function getLocalMonotonicClockState(): {
  positionMs: number;
  isPlaying: boolean;
  isBuffering: boolean;
  speed: number;
  audioMode: string;
  lastAdvancePerfMs: number;
} {
  const positionMs = getAuthoritativePositionMs();
  return {
    positionMs,
    isPlaying: lastAuthoritativeNativePlaying,
    isBuffering: lastAuthoritativeNativeBuffering,
    speed: lastAuthoritativeNativeSpeed || sessionPlaybackSpeed || 1,
    audioMode: lastAuthoritativeAudioMode || sessionAudioMode || 'original',
    lastAdvancePerfMs,
  };
}

export function registerAuthoritativePositionProvider(provider: (() => number) | null): void {
  externalAuthoritativePositionProviderMs = provider;
}

export function computeFreshExtrapolatedPositionMs(input: {
  anchorPosMs: number;
  anchorPerfMs: number;
  lastAdvancePerfMs: number;
  nowPerfMs: number;
  playing: boolean;
  buffering: boolean;
  rate?: number;
  durationMs?: number;
}): number {
  const base = Math.max(0, input.anchorPosMs || 0);
  if (!input.playing || input.buffering || input.anchorPerfMs <= 0 || input.lastAdvancePerfMs <= 0) {
    return input.durationMs && input.durationMs > 0 ? Math.min(input.durationMs, Math.round(base)) : Math.round(base);
  }
  const sinceAdvance = Math.max(0, input.nowPerfMs - input.lastAdvancePerfMs);
  if (sinceAdvance > CLOCK_ADVANCE_FRESHNESS_MS) {
    return input.durationMs && input.durationMs > 0 ? Math.min(input.durationMs, Math.round(base)) : Math.round(base);
  }
  const rate = typeof input.rate === 'number' && Number.isFinite(input.rate) && input.rate > 0 ? input.rate : 1;
  const extrapolated = Math.min(
    MAX_CLOCK_EXTRAPOLATION_MS,
    Math.max(0, input.nowPerfMs - input.anchorPerfMs) * rate
  );
  const next = Math.max(0, Math.round(base + extrapolated));
  return input.durationMs && input.durationMs > 0 ? Math.min(input.durationMs, next) : next;
}

export function getAuthoritativePositionMs(): number {
  if (activeEngine === 'html5' && fallbackAudioEl && Number.isFinite(fallbackAudioEl.currentTime)) {
    const posMs = Math.max(0, Math.round(fallbackAudioEl.currentTime * 1000));
    return posMs;
  }
  if (isNativeAndroidPlatform() && (nativeConfirmedPlaying || anchorPositionMs > 0)) {
    const perfNow = typeof performance !== 'undefined' ? performance.now() : Date.now();
    return computeFreshExtrapolatedPositionMs({
      anchorPosMs: anchorPositionMs,
      anchorPerfMs,
      lastAdvancePerfMs,
      nowPerfMs: perfNow,
      playing: lastAuthoritativeNativePlaying,
      buffering: lastAuthoritativeNativeBuffering,
      rate: lastAuthoritativeNativeSpeed || sessionPlaybackSpeed || 1,
    });
  }
  if (externalAuthoritativePositionProviderMs) {
    try {
      const externalMs = externalAuthoritativePositionProviderMs();
      if (typeof externalMs === 'number' && Number.isFinite(externalMs) && externalMs >= 0) {
        return Math.round(externalMs);
      }
    } catch {
      // ignore provider errors
    }
  }
  if (anchorPerfMs > 0) {
    const perfNow = typeof performance !== 'undefined' ? performance.now() : Date.now();
    return computeFreshExtrapolatedPositionMs({
      anchorPosMs: anchorPositionMs,
      anchorPerfMs,
      lastAdvancePerfMs,
      nowPerfMs: perfNow,
      playing: lastAuthoritativeNativePlaying,
      buffering: lastAuthoritativeNativeBuffering,
      rate: lastAuthoritativeNativeSpeed || sessionPlaybackSpeed || 1,
    });
  }
  return Math.max(0, Math.round((latestBridgeProgress.currentTime || sessionPositionSec || 0) * 1000));
}

export function syncRemotePlayPauseToFallbackHtml5(playing: boolean): boolean {
  if (activeEngine !== 'html5' || !fallbackAudioEl) {
    return false;
  }
  const src = fallbackAudioEl.getAttribute('src') || '';
  if (!src || src.startsWith('data:')) {
    return false;
  }
  try {
    if (playing) {
      if (fallbackAudioEl.paused) {
        void fallbackAudioEl.play().catch(() => {});
      }
    } else if (!fallbackAudioEl.paused) {
      fallbackAudioEl.pause();
    }
    return true;
  } catch {
    return false;
  }
}

function isPreviewStreamUrl(url: string): boolean {
  const lower = url.toLowerCase();
  return (
    lower.includes('itunes.apple.com') ||
    lower.includes('audio-ssl.itunes.apple.com') ||
    lower.includes('dzcdn.net') ||
    lower.includes('cdnt-preview') ||
    lower.includes('cdns-preview') ||
    lower.includes('preview-media.sndcdn.com') ||
    lower.includes('cf-preview-media.sndcdn.com') ||
    lower.includes('/preview/') ||
    lower.includes('/snip') ||
    lower.includes('akamaized.net') ||
    lower.includes('api.audius.co') ||
    lower.includes('audius.co')
  );
}

function isHlsStreamUrl(url: string): boolean {
  const lower = url.toLowerCase();
  return (
    lower.includes('.m3u8') ||
    lower.includes('/playlist/') ||
    lower.includes('/stream/hls') ||
    lower.includes('hls_playlist') ||
    lower.includes('media-streaming.soundcloud.cloud') ||
    lower.includes('manifest/hls')
  );
}

function isAudiblePlaybackUrl(url: string): boolean {
  if (!url || !/^https?:\/\//i.test(url)) return false;
  if (isPreviewStreamUrl(url)) return false;
  return isAudibleStreamCandidate(undefined, url);
}

function formatUrlHost(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname || 'stream';
  } catch {
    return 'stream';
  }
}

function evictBadCandidateUrl(badUrl: string, purgeTrack = false): void {
  if (!badUrl && !purgeTrack) return;
  if (purgeTrack && sessionTrack) {
    try {
      evictStreamCacheUrl('', sessionTrack);
    } catch {
      // ignore cache eviction errors
    }
    try {
      evictCatalogStreamCacheUrl('', sessionTrack);
    } catch {
      // ignore cache eviction errors
    }
  }
  if (!badUrl) return;
  try {
    evictStreamCacheUrl(badUrl, sessionTrack || undefined);
  } catch {
    // ignore cache eviction errors
  }
  try {
    evictCatalogStreamCacheUrl(badUrl, sessionTrack || undefined);
  } catch {
    // ignore cache eviction errors
  }
}

function recordCandidateDiagnostic(
  idx: number,
  url: string,
  phase: BridgeEngineMode,
  reason: string
): void {
  const clean = (reason || 'unknown error').replace(/\s+/g, ' ').trim().slice(0, 110);
  const entry = `#${idx + 1}[${phase}:${formatUrlHost(url)}] ${clean}`;
  if (diagnosticReasons[diagnosticReasons.length - 1] !== entry) {
    diagnosticReasons.push(entry);
  }
}

const playbackStateSubscribers = new Set<(event: NativePlaybackStateEvent) => void>();
const trackChangedSubscribers = new Set<(event: NativeTrackChangedEvent) => void>();
const queueRefillSubscribers = new Set<(event: NativeQueueRefillEvent) => void>();

export interface BridgeProgressSnapshot {
  currentTime: number;
  duration: number;
  trackId?: string;
}

const bridgeProgressSubscribers = new Set<(progress: BridgeProgressSnapshot) => void>();
let latestBridgeProgress: BridgeProgressSnapshot = { currentTime: 0, duration: 0 };

export function publishPlaybackProgress(
  currentTime: number,
  duration: number,
  trackId?: string
): void {
  const cleanTrackId =
    typeof trackId === 'string'
      ? sanitizeBridgeText(trackId, '', 200)
      : sanitizeBridgeText(sessionTrack?.id, '', 200);
  latestBridgeProgress = {
    currentTime: Number.isFinite(currentTime) ? Math.max(0, currentTime) : 0,
    duration: Number.isFinite(duration) ? Math.max(0, duration) : 0,
    ...(cleanTrackId ? { trackId: cleanTrackId } : {}),
  };
  bridgeProgressSubscribers.forEach((cb) => {
    try {
      cb(latestBridgeProgress);
    } catch {
      // ignore subscriber errors
    }
  });
}

export function subscribePlaybackProgress(
  listener: (progress: BridgeProgressSnapshot) => void
): () => void {
  bridgeProgressSubscribers.add(listener);
  return () => {
    bridgeProgressSubscribers.delete(listener);
  };
}

export function getPlaybackProgressSnapshot(): BridgeProgressSnapshot {
  return latestBridgeProgress;
}

function emitPlaybackStateEvent(event: NativePlaybackStateEvent): void {
  const activeTrackId = sanitizeBridgeText(sessionTrack?.id, '', 200);
  const withSession: NativePlaybackStateEvent = {
    ...event,
    ...(typeof event.playSessionId === 'number' && event.playSessionId > 0
      ? {}
      : { playSessionId: sessionPlaySessionId }),
    ...(typeof event.sessionId === 'number' && event.sessionId > 0
      ? {}
      : { sessionId: sessionPlaySessionId }),
    ...(event.trackId ? {} : activeTrackId ? { trackId: activeTrackId } : {}),
  };
  playbackStateSubscribers.forEach((cb) => {
    try {
      cb(withSession);
    } catch {
      // ignore subscriber errors
    }
  });
}

function clearFailoverWatchdog(): void {
  if (failoverWatchdogTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(failoverWatchdogTimer);
    failoverWatchdogTimer = null;
  }
}

function clearHtmlLoadTimeout(): void {
  if (htmlLoadTimeoutTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(htmlLoadTimeoutTimer);
    htmlLoadTimeoutTimer = null;
  }
}

function clearHtmlStallWatchdog(): void {
  if (htmlStallWatchdogTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(htmlStallWatchdogTimer);
    htmlStallWatchdogTimer = null;
  }
}

function clearHtmlProgressTicker(): void {
  if (htmlProgressTimer !== null && typeof window !== 'undefined') {
    window.clearInterval(htmlProgressTimer);
    htmlProgressTimer = null;
  }
}

function destroyFallbackHls(): void {
  if (fallbackHlsInstance) {
    try {
      fallbackHlsInstance.destroy();
    } catch {
      // ignore destroy errors
    }
    fallbackHlsInstance = null;
  }
}

let htmlVolumeRampCancel: (() => void) | null = null;

function cancelHtmlVolumeRamp(): void {
  if (htmlVolumeRampCancel) {
    htmlVolumeRampCancel();
    htmlVolumeRampCancel = null;
  }
}

function rampHtmlAudioVolume(
  audio: HTMLAudioElement,
  fromVol: number,
  toVol: number,
  durationMs: number,
  easing: 'linear' | 'cubicOut',
  onComplete?: () => void
): () => void {
  const safeFrom = Math.max(0, Math.min(1, fromVol));
  const safeTo = Math.max(0, Math.min(1, toVol));
  try {
    audio.volume = safeFrom;
  } catch {
    // ignore
  }
  if (durationMs <= 0 || Math.abs(safeTo - safeFrom) < 0.005) {
    try {
      audio.volume = safeTo;
    } catch {
      // ignore
    }
    onComplete?.();
    return () => {};
  }

  let cancelled = false;
  let rafId: number | null = null;
  let timerId: number | null = null;
  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();

  const step = () => {
    if (cancelled) return;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const rawT = Math.max(0, Math.min(1, (now - startedAt) / durationMs));
    const easedT = easing === 'cubicOut' ? 1 - Math.pow(1 - rawT, 3) : rawT;
    const nextVol = safeFrom + (safeTo - safeFrom) * easedT;
    try {
      audio.volume = Math.max(0, Math.min(1, nextVol));
    } catch {
      // ignore
    }
    if (rawT >= 1) {
      onComplete?.();
      return;
    }
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      rafId = window.requestAnimationFrame(step);
    } else if (typeof window !== 'undefined') {
      timerId = window.setTimeout(step, 16);
    }
  };

  if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
    rafId = window.requestAnimationFrame(step);
  } else if (typeof window !== 'undefined') {
    timerId = window.setTimeout(step, 16);
  } else {
    try {
      audio.volume = safeTo;
    } catch {
      // ignore
    }
    onComplete?.();
  }

  return () => {
    cancelled = true;
    if (typeof window !== 'undefined') {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (timerId !== null) window.clearTimeout(timerId);
    }
  };
}

function stopFallbackHtmlAudio(_fadeOutMs = 0): void {
  clearHtmlLoadTimeout();
  clearHtmlStallWatchdog();
  clearHtmlProgressTicker();
  cancelHtmlVolumeRamp();
  destroyFallbackHls();
  if (!fallbackAudioEl) return;
  const audio = fallbackAudioEl;
  try {
    audio.onloadedmetadata = null;
    audio.onplaying = null;
    audio.ontimeupdate = null;
    audio.onwaiting = null;
    audio.onstalled = null;
    audio.oncanplay = null;
    audio.onpause = null;
    audio.onended = null;
    audio.onerror = null;
    const currentSrc = audio.getAttribute('src') || '';
    if (currentSrc.startsWith('data:') && lockedEngine !== 'native' && !isNativeAndroidPlatform()) {
      return;
    }
    audio.pause();
    audio.muted = true;
    audio.volume = 0;
    audio.removeAttribute('src');
    audio.load();
    if (lockedEngine !== 'native' && !isNativeAndroidPlatform()) {
      audio.volume = sessionVolume > 0.01 ? Math.min(1, sessionVolume) : 1.0;
    }
  } catch {
    // ignore cleanup errors
  }
}

function ensureFallbackHtmlAudio(): HTMLAudioElement | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
  if (!fallbackAudioEl) {
    const audio = new Audio();
    audio.preload = 'auto';
    audio.muted = false;
    audio.volume = 1.0;
    audio.removeAttribute('crossorigin');
    fallbackAudioEl = audio;
  }
  return fallbackAudioEl;
}

/**
 * MUST be invoked synchronously inside the user's tap handler (before any await)
 * so Android WebView permanently unlocks audio playback for async streams resolved later.
 */
export function unlockNativeFailoverHtmlAudio(): void {
  const audio = ensureFallbackHtmlAudio();
  if (!audio) return;
  if (
    activeEngine === 'html5' &&
    audio.getAttribute('src') &&
    !audio.getAttribute('src')?.startsWith('data:') &&
    !audio.paused
  ) {
    return;
  }
  try {
    audio.muted = false;
    audio.volume = 1.0;
    if (!htmlAudioUnlocked || !audio.getAttribute('src')) {
      audio.src = SILENT_UNLOCK_WAV;
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {});
      }
      htmlAudioUnlocked = true;
    }
  } catch {
    // ignore WebView unlock edge errors
  }
}

/**
 * Synchronously halts any currently playing native or failover HTML5 track and resets
 * bridge failover state before switching to a new track (< 1ms).
 */
export function stopNativePlaybackImmediateForSwitch(): void {
  bridgeSessionSeq += 1;
  activeSessionId += 1;
  sessionPlaySessionId = Math.max(sessionPlaySessionId + 1, activeSessionId);
  awaitingNewTrackSession = true;
  clearFailoverWatchdog();
  clearHtmlLoadTimeout();
  clearHtmlStallWatchdog();
  stopFallbackHtmlAudio(activeEngine === 'html5' ? OUTGOING_FADE_MS : 0);
  activeEngine = 'native';
  lockedEngine = null;
  nativeConfirmedPlaying = false;
  nativeLoadingClearedForSession = false;
  lastLiveTimeUpdateEmitAt = 0;
  pendingHtmlSeekSec = null;
  bridgeSeekGuard = null;
  sessionTrack = null;
  sessionDurationSec = 0;
  sessionPositionSec = 0;
  nativeBaselinePosMs = 0;
  anchorPositionMs = 0;
  anchorPerfMs = 0;
  lastAuthoritativeNativePlaying = false;
  lastAuthoritativeNativeBuffering = true;
  sessionNextMeta = {
    trackId: '',
    title: '',
    artist: '',
    album: 'Soundway',
    artworkUrl: '',
    streamUrl: '',
    durationMs: 0,
    headers: undefined,
    languageBucket: '',
    subRegion: '',
    subGenre: '',
    formatMode: '',
  };
  stampLocalMonotonicClock(0, false, sessionPlaybackSpeed, true);
  publishPlaybackProgress(0, 0, '');
  unlockNativeFailoverHtmlAudio();
}

function ensureNativeListenerAttached(): void {
  if (nativeBridgeListenerAttached || !isNativeAndroidPlatform()) return;
  nativeBridgeListenerAttached = true;

  const handleNativeEvent = (event: NativePlaybackStateEvent, isTimeUpdateOnly: boolean) => {
    if (!event) return;
    if (activeEngine !== 'native' || lockedEngine === 'html5' || awaitingNewTrackSession) {
      return;
    }
    const evtTrackId = sanitizeBridgeText(event.trackId, '', 200);
    const activeTrackId = sanitizeBridgeText(sessionTrack?.id, '', 200);
    const evtReqId =
      typeof event.requestId === 'number' && event.requestId > 0
        ? event.requestId
        : typeof event.clientRequestId === 'number' && event.clientRequestId > 0
        ? event.clientRequestId
        : 0;
    const evtNativeSeq =
      typeof event.nativeSeq === 'number' && event.nativeSeq > 0 ? event.nativeSeq : 0;
    const evtSource = sanitizeBridgeText(
      (event as Partial<NativeTrackChangedEvent>).source,
      'js_bridge',
      64
    );
    const accepted = shouldAcceptNativeEvent(
      {
        trackId: evtTrackId,
        requestId: evtReqId,
        nativeSeq: evtNativeSeq,
        source: evtSource,
      },
      {
        activeTrackId,
        activeRequestId: activeClientRequestId,
        lastNativeSeq,
      }
    );
    if (!accepted) {
      return;
    }
    if (evtNativeSeq > lastNativeSeq) {
      lastNativeSeq = evtNativeSeq;
    }
    const evtSessionId =
      typeof event.sessionId === 'number' && event.sessionId > 0
        ? event.sessionId
        : typeof event.playSessionId === 'number' && event.playSessionId > 0
        ? event.playSessionId
        : 0;
    if (evtSessionId > 0) {
      lastAppliedNativeSessionId = Math.max(lastAppliedNativeSessionId, evtSessionId);
      if (activeTrackId && evtTrackId === activeTrackId) {
        sessionPlaySessionId = Math.max(sessionPlaySessionId, evtSessionId);
      }
    }

    const withinUserActionLock = Date.now() - lastUserToggleAt < USER_TOGGLE_GUARD_MS;
    if (withinUserActionLock) {
      if (lastUserIntendedPlaying === true && event.state === 'PAUSED' && !event.isPlaying) {
        return;
      }
      if (
        lastUserIntendedPlaying === false &&
        (event.state === 'PLAYING' || event.isPlaying === true)
      ) {
        return;
      }
    }

    const rawPosMs =
      typeof event.positionMs === 'number' && Number.isFinite(event.positionMs) && event.positionMs > 0
        ? event.positionMs
        : 0;
    const durSec = normalizeBridgeDurationSec(event.durationSec, event.durationMs, sessionDurationSec);
    const durMs = Math.round(durSec * 1000);
    const eventRate =
      typeof event.playbackRate === 'number' && Number.isFinite(event.playbackRate) && event.playbackRate > 0.25
        ? event.playbackRate
        : sessionPlaybackSpeed;
    const eventAudioMode =
      typeof event.audioMode === 'string' && event.audioMode.trim()
        ? event.audioMode.trim()
        : sessionAudioMode;
    sessionPlaybackSpeed = eventRate;
    sessionAudioMode = eventAudioMode;
    const resolvedPrepared = event.isPrepared;

    let posMs = rawPosMs;
    if (bridgeSeekGuard && event.state !== 'ENDED' && event.state !== 'ERROR') {
      if (Date.now() < bridgeSeekGuard.expiresAt) {
        if (Math.abs(rawPosMs - bridgeSeekGuard.targetPosMs) <= 2500) {
          bridgeSeekGuard = null;
        } else {
          if (isTimeUpdateOnly) {
            return;
          }
          posMs = bridgeSeekGuard.targetPosMs;
        }
      } else {
        bridgeSeekGuard = null;
      }
    }

    if (event.state === 'ENDED') {
      bridgeSeekGuard = null;
      stampLocalMonotonicClock(posMs, false, sessionPlaybackSpeed, false);
      clearFailoverWatchdog();
      if (!isTimeUpdateOnly) {
        emitPlaybackStateEvent({
          ...event,
          isPrepared: true,
          isBuffering: false,
          positionMs: posMs,
          durationMs: durMs,
          durationSec: durSec,
        });
      }
      return;
    }

    if (event.state === 'ERROR') {
      bridgeSeekGuard = null;
      clearFailoverWatchdog();
      const seq = bridgeSessionSeq;
      const idx = candidateIndex;
      const failedUrl = candidateUrls[idx] || event.streamUrl || '';
      evictBadCandidateUrl(failedUrl, true);
      recordCandidateDiagnostic(
        idx,
        failedUrl,
        'native',
        event.error || 'Native MediaPlayer error'
      );
      const nextNativeIdx = findNextNativeCandidateIndex(idx + 1);
      if (nextNativeIdx !== -1) {
        void startNativeCandidateAt(seq, nextNativeIdx);
        return;
      }
      if (lockedEngine !== 'native' && candidateUrls.length > 0 && idx < candidateUrls.length) {
        const nextHlsIdx = candidateUrls.findIndex(
          (u, i) => i > idx && isAudiblePlaybackUrl(u) && isHlsStreamUrl(u)
        );
        activateHtml5ForCurrentCandidate(seq, nextHlsIdx !== -1 ? nextHlsIdx : idx);
        return;
      }
      if (sessionTrack && !freshReResolveAttempted) {
        void reResolveAndRetrySession(seq);
        return;
      }
      emitPlaybackStateEvent({
        ...event,
        error: diagnosticReasons.slice(-2).join(' | ') || event.error || 'Playback error',
      });
      return;
    }

    if (resolvedPrepared === false && posMs <= 50) {
      nativeConfirmedPlaying = false;
      nativeLoadingClearedForSession = false;
      const safePrepPosMs = event.state === 'LOADING' ? 0 : posMs;
      const keepPlaying = lastUserIntendedPlaying !== false;
      sessionPositionSec = safePrepPosMs / 1000;
      if (durSec > 1) {
        sessionDurationSec = durSec;
      }
      stampLocalMonotonicClock(safePrepPosMs, keepPlaying, sessionPlaybackSpeed, true);
      publishPlaybackProgress(safePrepPosMs / 1000, durSec, evtTrackId || activeTrackId);
      if (!isTimeUpdateOnly) {
        emitPlaybackStateEvent({
          ...event,
          state: 'LOADING',
          isPrepared: false,
          isBuffering: true,
          isPlaying: keepPlaying,
          positionMs: safePrepPosMs,
          durationMs: durMs,
          durationSec: durSec,
        });
      }
      return;
    }

    if (event.state === 'BUFFERING') {
      nativeLoadingClearedForSession = false;
      const keepPlaying = lastUserIntendedPlaying !== false;
      sessionPositionSec = posMs / 1000;
      if (durSec > 1) {
        sessionDurationSec = durSec;
      }
      stampLocalMonotonicClock(posMs, keepPlaying, sessionPlaybackSpeed, true);
      publishPlaybackProgress(posMs / 1000, durSec, evtTrackId || activeTrackId);
      if (!isTimeUpdateOnly) {
        emitPlaybackStateEvent({
          ...event,
          state: 'BUFFERING',
          positionMs: posMs,
          durationMs: durMs,
          durationSec: durSec,
          isPlaying: keepPlaying,
          isPrepared: resolvedPrepared !== false,
          isBuffering: true,
        });
      }
      return;
    }

    const isActivelyPlayingOrAdvancing =
      event.state === 'PLAYING' &&
      event.isBuffering !== true &&
      event.isPlaying === true &&
      resolvedPrepared !== false;

    if (isActivelyPlayingOrAdvancing) {
      const idx = candidateIndex;
      if (durMs > 0 && durMs < 70_000) {
        clearFailoverWatchdog();
        const seq = bridgeSessionSeq;
        const failedUrl = candidateUrls[idx] || event.streamUrl || '';
        evictBadCandidateUrl(failedUrl, true);
        recordCandidateDiagnostic(
          idx,
          failedUrl,
          'native',
          `Rejected <70s preview stream (${Math.round(durMs / 1000)}s)`
        );
        const nextNativeIdx = findNextNativeCandidateIndex(idx + 1);
        if (nextNativeIdx !== -1) {
          void startNativeCandidateAt(seq, nextNativeIdx);
        } else if (sessionTrack && !freshReResolveAttempted) {
          void reResolveAndRetrySession(seq);
        } else if (lockedEngine !== 'native' && idx + 1 < candidateUrls.length) {
          activateHtml5ForCurrentCandidate(seq, idx + 1);
        } else {
          emitExhaustedError();
        }
        return;
      }

      clearFailoverWatchdog();
      stopFallbackHtmlAudio(0);
      sessionPositionSec = posMs / 1000;
      if (durSec > 1) {
        sessionDurationSec = durSec;
      }
      if (posMs > nativeBaselinePosMs + 200 || (event.isPlaying === true && !event.isBuffering)) {
        nativeConfirmedPlaying = true;
        lockedEngine = 'native';
      }
      stampLocalMonotonicClock(posMs, true, sessionPlaybackSpeed, false, sessionAudioMode);
      publishPlaybackProgress(posMs / 1000, durSec, evtTrackId || activeTrackId);

      const nowMs = Date.now();
      const shouldEmitLiveTick =
        !isTimeUpdateOnly ||
        !nativeLoadingClearedForSession ||
        (!event.isBuffering && nowMs - lastLiveTimeUpdateEmitAt >= 85);

      if (shouldEmitLiveTick) {
        nativeLoadingClearedForSession = true;
        lastLiveTimeUpdateEmitAt = nowMs;
        emitPlaybackStateEvent({
          ...event,
          state: 'PLAYING',
          isPlaying: true,
          isPrepared: true,
          isBuffering: false,
          positionMs: posMs,
          durationMs: durMs,
          durationSec: durSec,
          playbackRate: sessionPlaybackSpeed,
          audioMode: sessionAudioMode,
        });
      }
      return;
    }

    if (event.state === 'LOADING') {
      nativeLoadingClearedForSession = false;
      const keepPlaying = lastUserIntendedPlaying !== false;
      stampLocalMonotonicClock(posMs, keepPlaying, sessionPlaybackSpeed, true);
      publishPlaybackProgress(posMs / 1000, durSec, evtTrackId || activeTrackId);
      if (!isTimeUpdateOnly) {
        emitPlaybackStateEvent({
          ...event,
          positionMs: posMs,
          durationMs: durMs,
          durationSec: durSec,
          isPlaying: keepPlaying,
          isPrepared: false,
          isBuffering: true,
        });
      }
      return;
    }

    if (event.state === 'PAUSED') {
      if (!nativeConfirmedPlaying && lastUserIntendedPlaying !== false) {
        return;
      }
      sessionPositionSec = posMs / 1000;
      stampLocalMonotonicClock(posMs, false, sessionPlaybackSpeed, false);
      publishPlaybackProgress(posMs / 1000, durSec, evtTrackId || activeTrackId);
      clearFailoverWatchdog();
      if (!isTimeUpdateOnly) {
        emitPlaybackStateEvent({
          ...event,
          isPrepared: true,
          positionMs: posMs,
          durationMs: durMs,
          durationSec: durSec,
        });
      }
      return;
    }

    if (!isTimeUpdateOnly) {
      emitPlaybackStateEvent({
        ...event,
        positionMs: posMs,
        durationMs: durMs,
        durationSec: durSec,
      });
    }
  };

  const handleTrackChangedEvent = (event: NativeTrackChangedEvent) => {
    if (!event) {
      return;
    }
    const evtSessionId =
      typeof event.sessionId === 'number' && event.sessionId > 0
        ? event.sessionId
        : typeof event.playSessionId === 'number' && event.playSessionId > 0
        ? event.playSessionId
        : 0;
    const evtSource = sanitizeBridgeText(event.source, 'js_bridge', 64);
    const isNativeInitiatedSource =
      evtSource === 'notification' ||
      evtSource === 'dynamic_island' ||
      evtSource === 'media_session' ||
      evtSource === 'auto_next' ||
      evtSource === 'skip_recovery';
    const evtTrackId = sanitizeBridgeText(event.trackId || event.track?.id || event.track?.trackId, '', 200);
    const activeTrackId = sanitizeBridgeText(sessionTrack?.id, '', 200);
    const evtReqId =
      typeof event.requestId === 'number' && event.requestId > 0
        ? event.requestId
        : typeof event.clientRequestId === 'number' && event.clientRequestId > 0
        ? event.clientRequestId
        : 0;
    const evtNativeSeq =
      typeof event.nativeSeq === 'number' && event.nativeSeq > 0 ? event.nativeSeq : 0;

    if (isNativeInitiatedSource) {
      if (evtNativeSeq > 0 && lastNativeSeq > 0 && evtNativeSeq < lastNativeSeq) {
        return;
      }
    } else if (evtSessionId > 0 && evtSessionId < lastAppliedNativeSessionId && evtReqId < activeClientRequestId) {
      return;
    }

    const isForeignTrackSwitch =
      isNativeInitiatedSource ||
      (evtSessionId > sessionPlaySessionId && Boolean(evtTrackId) && evtTrackId !== activeTrackId);

    if (!isForeignTrackSwitch) {
      if (activeEngine !== 'native' || lockedEngine === 'html5' || awaitingNewTrackSession) {
        return;
      }
      if (
        !shouldAcceptNativeEvent(
          { trackId: evtTrackId, requestId: evtReqId, nativeSeq: evtNativeSeq, source: evtSource },
          { activeTrackId, activeRequestId: activeClientRequestId, lastNativeSeq }
        )
      ) {
        return;
      }
    } else {
      clearFailoverWatchdog();
      stopFallbackHtmlAudio(0);
      activeEngine = 'native';
      lockedEngine = 'native';
      awaitingNewTrackSession = false;
      hasSyncedTrackInSession = true;
      lastLyricSent = '';
      if (evtSessionId > 0) {
        sessionPlaySessionId = Math.max(sessionPlaySessionId, evtSessionId);
        activeSessionId = sessionPlaySessionId;
      }
    }

    if (evtNativeSeq > lastNativeSeq) {
      lastNativeSeq = evtNativeSeq;
    }
    if (evtSessionId > 0) {
      lastAppliedNativeSessionId = Math.max(lastAppliedNativeSessionId, evtSessionId);
    }

    bridgeSeekGuard = null;
    pendingHtmlSeekSec = null;
    lastLiveTimeUpdateEmitAt = 0;

    const posMs =
      typeof event.positionMs === 'number' && Number.isFinite(event.positionMs) && event.positionMs > 0
        ? event.positionMs
        : 0;
    const durSec = normalizeBridgeDurationSec(
      event.durationSec ?? event.track?.officialDuration ?? event.track?.duration,
      event.durationMs ?? event.track?.durationMs,
      isForeignTrackSwitch ? 0 : sessionDurationSec
    );
    const durMs = Math.round(durSec * 1000);
    const prepared = event.isPrepared === true;
    const buffering = event.isBuffering !== undefined ? Boolean(event.isBuffering) : !prepared;
    const explicitlyPaused = event.userExplicitlyPaused === true;
    const playing =
      typeof event.isPlaying === 'boolean'
        ? event.isPlaying
        : event.userExplicitlyPaused === false
        ? true
        : explicitlyPaused
        ? false
        : lastUserIntendedPlaying !== false;

    if (typeof event.userExplicitlyPaused === 'boolean') {
      markUserToggleAction(!event.userExplicitlyPaused);
    } else if (isNativeInitiatedSource) {
      markUserToggleAction(playing);
    }

    if (isForeignTrackSwitch || !sessionTrack || (evtTrackId && evtTrackId === sessionTrack.id)) {
      const eventTrackMeta = event.track;
      const resolvedTitle = sanitizeBridgeText(
        eventTrackMeta?.title || event.title || sessionTrack?.title,
        'Soundway',
        200
      );
      const resolvedArtist = sanitizeBridgeText(
        eventTrackMeta?.artist || event.artist || sessionTrack?.artist,
        'Pemutar Musik',
        200
      );
      const resolvedAlbum = sanitizeBridgeText(
        eventTrackMeta?.album || event.album || sessionTrack?.album,
        'Soundway',
        200
      );
      const resolvedArt = sanitizeBridgeArtworkUrl(
        eventTrackMeta?.artworkUrl || eventTrackMeta?.artwork || event.artworkUrl || sessionTrack?.artworkUrl
      );
      const resolvedStream = sanitizeBridgeUrl(
        eventTrackMeta?.streamUrl || event.streamUrl || sessionTrack?.streamUrl
      );
      const rawMetaDna = eventTrackMeta as Partial<Track> & {
        languageBucket?: string;
        subRegion?: string;
        subGenre?: string;
        formatMode?: string;
      };
      sessionTrack = {
        ...(sessionTrack && sessionTrack.id === evtTrackId ? sessionTrack : {}),
        ...(eventTrackMeta || {}),
        id: evtTrackId || sessionTrack?.id || `native_${Date.now()}`,
        title: resolvedTitle,
        artist: resolvedArtist,
        album: resolvedAlbum,
        artworkUrl: resolvedArt,
        streamUrl: resolvedStream,
        duration: durSec > 0 ? Math.round(durSec) : eventTrackMeta?.duration || sessionTrack?.duration || 180,
        officialDuration: durSec > 0 ? durSec : eventTrackMeta?.officialDuration || sessionTrack?.officialDuration,
        source: eventTrackMeta?.source || sessionTrack?.source || 'itunes',
        ...(rawMetaDna?.languageBucket ? { languageBucket: rawMetaDna.languageBucket } : {}),
        ...(rawMetaDna?.subRegion ? { subRegion: rawMetaDna.subRegion } : {}),
        ...(rawMetaDna?.subGenre ? { subGenre: rawMetaDna.subGenre } : {}),
        ...(rawMetaDna?.formatMode ? { formatMode: rawMetaDna.formatMode } : {}),
      };
    }

    nativeConfirmedPlaying = prepared && playing && !buffering;
    nativeLoadingClearedForSession = prepared && !buffering;
    nativeBaselinePosMs = posMs;
    sessionPositionSec = posMs / 1000;
    if (durSec > 1) {
      sessionDurationSec = durSec;
    } else if (isForeignTrackSwitch) {
      sessionDurationSec = 0;
    }

    stampLocalMonotonicClock(posMs, playing, sessionPlaybackSpeed, buffering);
    publishPlaybackProgress(posMs / 1000, durSec, evtTrackId || sessionTrack?.id || activeTrackId);

    const enrichedEvent: NativeTrackChangedEvent = {
      ...event,
      trackId: evtTrackId || sessionTrack?.id,
      sessionId: evtSessionId || sessionPlaySessionId,
      playSessionId: evtSessionId || sessionPlaySessionId,
      state: prepared ? (playing ? 'PLAYING' : 'PAUSED') : 'LOADING',
      isPlaying: playing,
      isPrepared: prepared,
      isBuffering: buffering,
      positionMs: posMs,
      durationMs: durMs,
      durationSec: durSec,
    };

    trackChangedSubscribers.forEach((cb) => {
      try {
        cb(enrichedEvent);
      } catch {
        // ignore subscriber errors
      }
    });

    emitPlaybackStateEvent(enrichedEvent);
  };

  const handleSeekCompletedEvent = (event: NativePlaybackStateEvent) => {
    if (!event || activeEngine !== 'native' || lockedEngine === 'html5' || awaitingNewTrackSession) {
      return;
    }
    const evtSessionId =
      typeof event.sessionId === 'number' && event.sessionId > 0
        ? event.sessionId
        : typeof event.playSessionId === 'number' && event.playSessionId > 0
        ? event.playSessionId
        : 0;
    const evtTrackId = sanitizeBridgeText(event.trackId, '', 200);
    const activeTrackId = sanitizeBridgeText(sessionTrack?.id, '', 200);
    const evtReqId =
      typeof event.requestId === 'number' && event.requestId > 0
        ? event.requestId
        : typeof event.clientRequestId === 'number' && event.clientRequestId > 0
        ? event.clientRequestId
        : 0;
    const evtNativeSeq =
      typeof event.nativeSeq === 'number' && event.nativeSeq > 0 ? event.nativeSeq : 0;
    if (
      !shouldAcceptNativeEvent(
        { trackId: evtTrackId, requestId: evtReqId, nativeSeq: evtNativeSeq },
        { activeTrackId, activeRequestId: activeClientRequestId, lastNativeSeq }
      )
    ) {
      return;
    }
    if (evtNativeSeq > lastNativeSeq) {
      lastNativeSeq = evtNativeSeq;
    }
    bridgeSeekGuard = null;
    pendingHtmlSeekSec = null;
    const posMs =
      typeof event.positionMs === 'number' && Number.isFinite(event.positionMs) && event.positionMs > 0
        ? event.positionMs
        : 0;
    const durSec = normalizeBridgeDurationSec(event.durationSec, event.durationMs, sessionDurationSec);
    const durMs = Math.round(durSec * 1000);
    const playing = typeof event.isPlaying === 'boolean' ? event.isPlaying : lastAuthoritativeNativePlaying;
    const buffering = Boolean(event.isBuffering);
    const eventRate =
      typeof event.playbackRate === 'number' && Number.isFinite(event.playbackRate) && event.playbackRate > 0.25
        ? event.playbackRate
        : sessionPlaybackSpeed;
    const eventAudioMode =
      typeof event.audioMode === 'string' && event.audioMode.trim()
        ? event.audioMode.trim()
        : sessionAudioMode;
    sessionPlaybackSpeed = eventRate;
    sessionAudioMode = eventAudioMode;
    sessionPositionSec = posMs / 1000;
    nativeBaselinePosMs = posMs;
    stampLocalMonotonicClock(posMs, playing, sessionPlaybackSpeed, buffering, sessionAudioMode);
    publishPlaybackProgress(posMs / 1000, durSec, evtTrackId || activeTrackId);
    emitPlaybackStateEvent({
      ...event,
      state: playing ? 'PLAYING' : 'PAUSED',
      isPlaying: playing,
      isPrepared: event.isPrepared !== false,
      isBuffering: buffering,
      positionMs: posMs,
      durationMs: durMs,
      durationSec: durSec,
      playbackRate: sessionPlaybackSpeed,
      audioMode: sessionAudioMode,
    });
  };

  void MusicPlayback.addListener('playbackStateChanged', (event) => {
    handleNativeEvent(event, false);
  }).catch(() => {
    nativeBridgeListenerAttached = false;
  });

  void MusicPlayback.addListener('timeupdate', (event) => {
    handleNativeEvent(event, true);
  }).catch(() => {});

  void MusicPlayback.addListener('trackChanged', (event) => {
    handleTrackChangedEvent(event);
  }).catch(() => {});

  void MusicPlayback.addListener('seekCompleted', (event) => {
    handleSeekCompletedEvent(event);
  }).catch(() => {});

  void MusicPlayback.addListener('requestQueueRefill', (event) => {
    if (!event) return;
    queueRefillSubscribers.forEach((cb) => {
      try {
        cb(event);
      } catch {
        // ignore subscriber errors
      }
    });
  }).catch(() => {});
}

async function reResolveAndRetrySession(seq: number): Promise<void> {
  const expectedActiveSession = activeSessionId;
  if (seq !== bridgeSessionSeq || expectedActiveSession !== activeSessionId || !sessionTrack || freshReResolveAttempted) {
    if (seq === bridgeSessionSeq && expectedActiveSession === activeSessionId) {
      emitExhaustedError();
    }
    return;
  }
  freshReResolveAttempted = true;
  const track = sessionTrack;
  const failingUrl = (candidateUrls[candidateIndex] || '').trim();
  if (failingUrl) {
    failedSessionUrls.add(failingUrl);
    const inferred = inferAudioProviderFromUrl(failingUrl);
    if (inferred) {
      failedSessionProviders.add(inferred);
    }
    evictBadCandidateUrl(failingUrl, true);
  } else {
    evictBadCandidateUrl('', true);
  }
  const excludeUrls = Array.from(failedSessionUrls);
  const excludeProviders = Array.from(failedSessionProviders);
  try {
    const resolvedUncached = await resolveAudioStream(track, {
      bypassCache: true,
      bypassCircuitBreaker: true,
      excludeUrls,
      excludeProviders,
    });
    if (seq !== bridgeSessionSeq || expectedActiveSession !== activeSessionId) return;

    let freshUrls: string[] = [];
    let nextHeadersByUrl: Record<string, Record<string, string>> | undefined;
    let nextDefaultHeaders: Record<string, string> | undefined;

    if (resolvedUncached) {
      const rawUrls =
        resolvedUncached.candidateUrls && resolvedUncached.candidateUrls.length > 0
          ? resolvedUncached.candidateUrls
          : [resolvedUncached.primaryUrl || resolvedUncached.url, ...(resolvedUncached.backupUrls || [])];
      freshUrls = rawUrls.filter((u) => isAudiblePlaybackUrl(u) && !failedSessionUrls.has(u));
      nextHeadersByUrl = resolvedUncached.headersByUrl;
      nextDefaultHeaders = resolvedUncached.headers;
    }

    if (freshUrls.length === 0) {
      const freshBackup = await resolveFreshBackupStreams(track, {
        excludeUrls,
        excludeProviders,
        bypassCache: true,
        bypassCircuitBreaker: true,
      });
      if (seq !== bridgeSessionSeq || expectedActiveSession !== activeSessionId) return;
      freshUrls = (freshBackup?.urls || []).filter(
        (u) => isAudiblePlaybackUrl(u) && !failedSessionUrls.has(u)
      );
      nextHeadersByUrl = freshBackup?.headersByUrl;
      nextDefaultHeaders = freshBackup?.headers;
    }

    if (freshUrls.length === 0) {
      emitExhaustedError();
      return;
    }
    candidateUrls = freshUrls;
    candidateIndex = 0;
    if (nextHeadersByUrl) {
      sessionHeadersByUrl = nextHeadersByUrl;
    }
    if (nextDefaultHeaders) {
      sessionDefaultHeaders = nextDefaultHeaders;
    }
    if (lockedEngine === 'html5') {
      tryHtml5CandidateOnCurrentUrl(seq, 0);
    } else {
      activeEngine = 'native';
      lockedEngine = null;
      stopFallbackHtmlAudio(0);
      await startNativeCandidateAt(seq, 0);
    }
  } catch {
    if (seq === bridgeSessionSeq) {
      emitExhaustedError();
    }
  }
}

function emitExhaustedError(): void {
  clearFailoverWatchdog();
  clearHtmlLoadTimeout();
  clearHtmlStallWatchdog();
  clearHtmlProgressTicker();
  stampLocalMonotonicClock(anchorPositionMs, false, sessionPlaybackSpeed, false);
  const detail =
    diagnosticReasons.filter(Boolean).slice(-2).join(' | ') ||
    'Semua URL audio gagal diputar';
  emitPlaybackStateEvent({
    state: 'ERROR',
    positionMs: 0,
    durationMs: Math.round(sessionDurationSec * 1000),
    error: detail,
  });
}

function tryHtml5CandidateOnCurrentUrl(seq: number, idx: number): void {
  if (seq !== bridgeSessionSeq || activeEngine !== 'html5') return;
  clearHtmlLoadTimeout();
  clearHtmlStallWatchdog();
  clearHtmlProgressTicker();

  if (idx >= candidateUrls.length) {
    if (sessionTrack && !freshReResolveAttempted) {
      void reResolveAndRetrySession(seq);
      return;
    }
    emitExhaustedError();
    return;
  }

  const targetUrl = candidateUrls[idx];
  if (!isAudiblePlaybackUrl(targetUrl)) {
    evictBadCandidateUrl(targetUrl, true);
    recordCandidateDiagnostic(idx, targetUrl, 'html5', 'Rejected non-audio stream candidate');
    if (lockedEngine === 'html5') {
      tryHtml5CandidateOnCurrentUrl(seq, idx + 1);
    } else {
      void startNativeCandidateAt(seq, idx + 1);
    }
    return;
  }

  if (isNativeAndroidPlatform()) {
    void MusicPlayback.pause().catch(() => {});
  }

  const audio = ensureFallbackHtmlAudio();
  if (!audio) {
    evictBadCandidateUrl(targetUrl, true);
    recordCandidateDiagnostic(idx, targetUrl, 'html5', 'HTMLAudioElement unavailable');
    void startNativeCandidateAt(seq, idx + 1);
    return;
  }

  candidateIndex = idx;
  let failedForThisIdx = false;
  let playingFired = false;
  let html5ConfirmedPlaying = false;
  let baselineTimeSec = sessionPositionSec > 0.5 ? sessionPositionSec : 0;

  const enforceAudibleHtmlVolume = () => {
    const targetVol = sessionVolume > 0.01 ? Math.min(1, sessionVolume) : 1.0;
    try {
      audio.muted = false;
      audio.volume = targetVol;
    } catch {
      // ignore volume assignment errors
    }
  };

  const armHtmlStallWatchdog = () => {
    if (htmlStallWatchdogTimer !== null || html5ConfirmedPlaying || typeof window === 'undefined') {
      return;
    }
    htmlStallWatchdogTimer = window.setTimeout(() => {
      htmlStallWatchdogTimer = null;
      if (seq !== bridgeSessionSeq || activeEngine !== 'html5' || candidateIndex !== idx) return;
      if (audio.ended || html5ConfirmedPlaying) return;
      if ((audio.currentTime || 0) < baselineTimeSec + 0.25) {
        handleFailure(`HTMLAudio stalled ${HTML5_STALL_WATCHDOG_MS}ms without advancing`);
      }
    }, HTML5_STALL_WATCHDOG_MS);
  };

  const handleFailure = (reason: string) => {
    if (
      failedForThisIdx ||
      seq !== bridgeSessionSeq ||
      activeEngine !== 'html5' ||
      candidateIndex !== idx
    ) {
      return;
    }
    failedForThisIdx = true;
    clearHtmlLoadTimeout();
    clearHtmlStallWatchdog();
    clearHtmlProgressTicker();
    cancelHtmlVolumeRamp();
    audio.ontimeupdate = null;
    audio.onwaiting = null;
    audio.onstalled = null;
    audio.oncanplay = null;
    const mediaErrDetail = audio.error
      ? `MediaError(${audio.error.code}${audio.error.message ? ': ' + audio.error.message : ''})`
      : reason;
    evictBadCandidateUrl(targetUrl, true);
    recordCandidateDiagnostic(idx, targetUrl, 'html5', mediaErrDetail);
    if (lockedEngine === 'html5') {
      tryHtml5CandidateOnCurrentUrl(seq, idx + 1);
    } else {
      void startNativeCandidateAt(seq, idx + 1);
    }
  };

  audio.onloadedmetadata = () => {
    if (seq !== bridgeSessionSeq || activeEngine !== 'html5' || candidateIndex !== idx) return;
    if (Number.isFinite(audio.duration) && audio.duration > 0 && audio.duration < 70) {
      handleFailure(`Rejected <70s preview stream (${Math.round(audio.duration)}s)`);
      return;
    }
    if (Number.isFinite(audio.duration) && audio.duration > 1) {
      sessionDurationSec = audio.duration;
    }
    const desiredSeekSec =
      pendingHtmlSeekSec !== null && pendingHtmlSeekSec >= 0 ? pendingHtmlSeekSec : sessionPositionSec;
    const seekLimit = Number.isFinite(audio.duration) && audio.duration > 1 ? audio.duration - 0.5 : Infinity;
    if (desiredSeekSec > 0.2 && desiredSeekSec < seekLimit) {
      try {
        audio.currentTime = desiredSeekSec;
        if (pendingHtmlSeekSec !== null) pendingHtmlSeekSec = null;
      } catch {
        // ignore seek before ready
      }
    }
    baselineTimeSec = audio.currentTime || 0;
    armHtmlStallWatchdog();
  };

  audio.ontimeupdate = () => {
    if (
      seq !== bridgeSessionSeq ||
      activeEngine !== 'html5' ||
      candidateIndex !== idx ||
      lockedEngine === 'native'
    ) {
      return;
    }
    if (Number.isFinite(audio.duration) && audio.duration > 0 && audio.duration < 70) {
      handleFailure(`Rejected <70s preview stream (${Math.round(audio.duration)}s)`);
      return;
    }
    enforceAudibleHtmlVolume();
    const curSec = audio.currentTime || 0;
    const durSec =
      Number.isFinite(audio.duration) && audio.duration > 1 ? audio.duration : sessionDurationSec;
    if (!html5ConfirmedPlaying && !audio.paused && (curSec > 0.05 || curSec >= baselineTimeSec + 0.05 || playingFired)) {
      playingFired = true;
      if (curSec > 0.05 || curSec >= baselineTimeSec + 0.05) {
        html5ConfirmedPlaying = true;
        lockedEngine = 'html5';
        clearHtmlStallWatchdog();
      }
      clearHtmlLoadTimeout();
      const durMs = Math.round(durSec * 1000);
      const posMs = Math.round(curSec * 1000);
      stampLocalMonotonicClock(posMs, true, sessionPlaybackSpeed, false);
      if (sessionTrack) {
        syncMediaSessionMetadata(sessionTrack, true);
        syncMediaSessionPosition(durMs / 1000, posMs / 1000, sessionPlaybackSpeed);
      }
      emitPlaybackStateEvent({
        state: 'PLAYING',
        isPlaying: true,
        isBuffering: false,
        positionMs: posMs,
        durationMs: durMs,
        streamUrl: targetUrl,
      });
    }
    if (!audio.paused && (html5ConfirmedPlaying || curSec > 0)) {
      stampLocalMonotonicClock(Math.round(curSec * 1000), true, sessionPlaybackSpeed, false);
      publishPlaybackProgress(curSec, durSec);
    }
  };

  const startHtmlProgressTicker = () => {
    clearHtmlProgressTicker();
    if (typeof window === 'undefined') return;
    htmlProgressTimer = window.setInterval(() => {
      if (
        seq !== bridgeSessionSeq ||
        activeEngine !== 'html5' ||
        candidateIndex !== idx ||
        lockedEngine === 'native'
      ) {
        clearHtmlProgressTicker();
        return;
      }
      if (typeof document !== 'undefined' && document.hidden) {
        return;
      }
      if (!audio.paused && !audio.ended && (html5ConfirmedPlaying || playingFired)) {
        const curSec = audio.currentTime || 0;
        const durSec =
          Number.isFinite(audio.duration) && audio.duration > 1 ? audio.duration : sessionDurationSec;
        const isBuf = audio.readyState < 3;
        stampLocalMonotonicClock(Math.round(curSec * 1000), true, sessionPlaybackSpeed, isBuf);
        if (!isBuf) {
          publishPlaybackProgress(curSec, durSec);
        }
      }
    }, 100);
  };

  audio.onwaiting = () => {
    if (seq !== bridgeSessionSeq || activeEngine !== 'html5' || candidateIndex !== idx) return;
    const posMs = Math.round((audio.currentTime || 0) * 1000);
    const keepPlaying = !audio.paused || lastUserIntendedPlaying !== false;
    stampLocalMonotonicClock(posMs, keepPlaying, sessionPlaybackSpeed, true);
  };

  audio.onstalled = () => {
    if (seq !== bridgeSessionSeq || activeEngine !== 'html5' || candidateIndex !== idx) return;
    const posMs = Math.round((audio.currentTime || 0) * 1000);
    const keepPlaying = !audio.paused || lastUserIntendedPlaying !== false;
    stampLocalMonotonicClock(posMs, keepPlaying, sessionPlaybackSpeed, audio.readyState < 3);
  };

  audio.oncanplay = () => {
    if (seq !== bridgeSessionSeq || activeEngine !== 'html5' || candidateIndex !== idx) return;
    if (pendingHtmlSeekSec !== null && pendingHtmlSeekSec >= 0 && audio.readyState >= 1) {
      const durLimit =
        Number.isFinite(audio.duration) && audio.duration > 1 ? audio.duration - 0.5 : Infinity;
      const clampedSeek = Math.max(0, Math.min(durLimit, pendingHtmlSeekSec));
      try {
        audio.currentTime = clampedSeek;
        sessionPositionSec = clampedSeek;
        pendingHtmlSeekSec = null;
      } catch {
        // ignore deferred seek error
      }
    }
    const posMs = Math.round((audio.currentTime || 0) * 1000);
    const keepPlaying = !audio.paused || lastUserIntendedPlaying !== false;
    stampLocalMonotonicClock(posMs, keepPlaying, sessionPlaybackSpeed, false);
    armHtmlStallWatchdog();
  };

  audio.onplaying = () => {
    if (
      seq !== bridgeSessionSeq ||
      activeEngine !== 'html5' ||
      candidateIndex !== idx ||
      lockedEngine === 'native'
    ) {
      return;
    }
    playingFired = true;
    clearHtmlLoadTimeout();
    cancelHtmlVolumeRamp();
    enforceAudibleHtmlVolume();
    const curSec = audio.currentTime || 0;
    const durMs = Math.round(
      (Number.isFinite(audio.duration) && audio.duration > 1 ? audio.duration : sessionDurationSec) *
        1000
    );

    if (html5ConfirmedPlaying || curSec > 0.05 || curSec >= baselineTimeSec + 0.05) {
      clearHtmlStallWatchdog();
      html5ConfirmedPlaying = true;
      lockedEngine = 'html5';
    } else {
      baselineTimeSec = curSec;
      armHtmlStallWatchdog();
    }
    const posMs = Math.round(curSec * 1000);
    stampLocalMonotonicClock(posMs, true, sessionPlaybackSpeed, false);
    startHtmlProgressTicker();
    if (sessionTrack) {
      syncMediaSessionMetadata(sessionTrack, true);
      syncMediaSessionPosition(durMs / 1000, posMs / 1000, sessionPlaybackSpeed);
    }
    emitPlaybackStateEvent({
      state: 'PLAYING',
      isPlaying: true,
      isBuffering: false,
      positionMs: posMs,
      durationMs: durMs,
      streamUrl: targetUrl,
    });
  };

  audio.onpause = () => {
    if (seq !== bridgeSessionSeq || activeEngine !== 'html5' || candidateIndex !== idx) return;
    clearHtmlStallWatchdog();
    clearHtmlProgressTicker();
    if (audio.ended || failedForThisIdx) return;
    if (!html5ConfirmedPlaying && lastUserIntendedPlaying !== false) return;
    if (
      Date.now() - lastUserToggleAt < USER_TOGGLE_GUARD_MS &&
      lastUserIntendedPlaying === true
    ) {
      return;
    }
    const durMs = Math.round(
      (Number.isFinite(audio.duration) && audio.duration > 1 ? audio.duration : sessionDurationSec) *
        1000
    );
    const posMs = Math.round((audio.currentTime || 0) * 1000);
    stampLocalMonotonicClock(posMs, false, sessionPlaybackSpeed, false);
    if (sessionTrack) {
      syncMediaSessionMetadata(sessionTrack, false);
      syncMediaSessionPosition(durMs / 1000, posMs / 1000, sessionPlaybackSpeed);
    }
    emitPlaybackStateEvent({
      state: 'PAUSED',
      isPlaying: false,
      positionMs: posMs,
      durationMs: durMs,
      streamUrl: targetUrl,
    });
  };

  audio.onended = () => {
    if (seq !== bridgeSessionSeq || activeEngine !== 'html5' || candidateIndex !== idx) return;
    clearHtmlLoadTimeout();
    clearHtmlStallWatchdog();
    clearHtmlProgressTicker();
    cancelHtmlVolumeRamp();
    audio.ontimeupdate = null;
    audio.onwaiting = null;
    audio.onstalled = null;
    audio.oncanplay = null;
    const durMs = Math.round(
      (Number.isFinite(audio.duration) && audio.duration > 1 ? audio.duration : sessionDurationSec) *
        1000
    );
    stampLocalMonotonicClock(durMs, false, sessionPlaybackSpeed, false);
    emitPlaybackStateEvent({
      state: 'ENDED',
      isPlaying: false,
      positionMs: durMs,
      durationMs: durMs,
      streamUrl: targetUrl,
    });
  };

  audio.onerror = () => handleFailure('HTMLAudio element error');

  try {
    destroyFallbackHls();
    cancelHtmlVolumeRamp();
    audio.pause();
    enforceAudibleHtmlVolume();
    audio.playbackRate = sessionPlaybackSpeed > 0 ? sessionPlaybackSpeed : 1;

    const triggerHtml5Play = () => {
      enforceAudibleHtmlVolume();
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch((err: unknown) => {
          const msg = err instanceof Error ? err.message : String(err || 'HTMLAudio play rejected');
          if (audio.error || (err instanceof Error && err.name !== 'AbortError')) {
            handleFailure(msg);
          }
        });
      }
    };

    htmlLoadTimeoutTimer = window.setTimeout(
      () => handleFailure(`HTMLAudio timeout ${HTML5_LOAD_TIMEOUT_MS}ms`),
      HTML5_LOAD_TIMEOUT_MS
    );

    if (
      isHlsStreamUrl(targetUrl) &&
      !audio.canPlayType('application/vnd.apple.mpegurl') &&
      Hls.isSupported()
    ) {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
        startFragPrefetch: true,
        maxBufferLength: 18,
        maxMaxBufferLength: 45,
      });
      let networkRetryCount = 0;
      let mediaRetryCount = 0;
      fallbackHlsInstance = hls;
      hls.on(Hls.Events.ERROR, (_evt, data) => {
        if (!data?.fatal || seq !== bridgeSessionSeq || activeEngine !== 'html5' || candidateIndex !== idx) {
          return;
        }
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR && networkRetryCount < 1) {
          networkRetryCount += 1;
          hls.startLoad();
          return;
        }
        if (data.type === Hls.ErrorTypes.MEDIA_ERROR && mediaRetryCount < 1) {
          mediaRetryCount += 1;
          hls.recoverMediaError();
          return;
        }
        destroyFallbackHls();
        handleFailure(`HLS fatal error: ${data.type || 'network'}`);
      });
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        if (seq !== bridgeSessionSeq || activeEngine !== 'html5' || candidateIndex !== idx) return;
        triggerHtml5Play();
      });
      hls.loadSource(targetUrl);
      hls.attachMedia(audio);
    } else {
      audio.src = targetUrl;
      audio.load();
      triggerHtml5Play();
    }
  } catch (err) {
    handleFailure(err instanceof Error ? err.message : 'HTMLAudio exception');
  }
}

function activateHtml5ForCurrentCandidate(seq: number, idx: number): void {
  if (seq !== bridgeSessionSeq || lockedEngine === 'native') return;
  if (activeEngine === 'html5' && candidateIndex === idx) return;
  clearFailoverWatchdog();
  activeEngine = 'html5';
  candidateIndex = idx;
  if (isNativeAndroidPlatform()) {
    void MusicPlayback.pause().catch(() => {});
    if (sessionTrack) {
      syncNativePlaybackState(sessionTrack, {
        isPlaying: lastUserIntendedPlaying !== false,
        streamUrl: candidateUrls[idx] || sessionTrack.streamUrl || '',
        positionSec: Math.max(0, getAuthoritativePositionMs() / 1000),
        durationSec: sessionDurationSec || sessionTrack.duration || 0,
        playbackSpeed: sessionPlaybackSpeed,
        engineMode: 'html5',
        playSessionId: sessionPlaySessionId,
        force: true,
      });
    }
  }
  if (sessionTrack) {
    syncMediaSessionMetadata(sessionTrack, true);
  }
  tryHtml5CandidateOnCurrentUrl(seq, idx);
}

function findNextNativeCandidateIndex(startIdx: number): number {
  for (let i = Math.max(0, startIdx); i < candidateUrls.length; i += 1) {
    const url = candidateUrls[i];
    if (isAudiblePlaybackUrl(url) && !isHlsStreamUrl(url)) {
      return i;
    }
  }
  return -1;
}

async function startNativeCandidateAt(seq: number, idx: number): Promise<void> {
  const expectedActiveSession = activeSessionId;
  if (seq !== bridgeSessionSeq || expectedActiveSession !== activeSessionId) return;
  if (lockedEngine === 'html5') {
    tryHtml5CandidateOnCurrentUrl(seq, idx);
    return;
  }
  clearFailoverWatchdog();
  stopFallbackHtmlAudio(0);

  if (idx >= candidateUrls.length) {
    if (sessionTrack && !freshReResolveAttempted) {
      void reResolveAndRetrySession(seq);
      return;
    }
    emitExhaustedError();
    return;
  }

  activeEngine = 'native';
  nativeConfirmedPlaying = false;
  nativeLoadingClearedForSession = false;
  candidateIndex = idx;

  const targetUrl = candidateUrls[idx];
  if (!isAudiblePlaybackUrl(targetUrl)) {
    evictBadCandidateUrl(targetUrl, true);
    recordCandidateDiagnostic(idx, targetUrl, 'native', 'Rejected non-audio stream candidate');
    void startNativeCandidateAt(seq, idx + 1);
    return;
  }
  if (isHlsStreamUrl(targetUrl)) {
    recordCandidateDiagnostic(idx, targetUrl, 'native', 'Routing HLS manifest to HTML5 hls.js');
    activateHtml5ForCurrentCandidate(seq, idx);
    return;
  }
  const targetHeaders = sessionHeadersByUrl[targetUrl] || sessionDefaultHeaders;
  const track = sessionTrack;
  if (!track) {
    recordCandidateDiagnostic(idx, targetUrl, 'native', 'Missing session track');
    emitExhaustedError();
    return;
  }

  if (typeof window !== 'undefined') {
    const armNativeFailoverWatchdog = (delayMs: number, graceAlreadyExtended: boolean) => {
      failoverWatchdogTimer = window.setTimeout(() => {
        void (async () => {
          if (
            seq !== bridgeSessionSeq ||
            expectedActiveSession !== activeSessionId ||
            nativeConfirmedPlaying ||
            activeEngine !== 'native' ||
            candidateIndex !== idx
          ) {
            return;
          }
          try {
            const snap = await MusicPlayback.getState();
            if (
              seq !== bridgeSessionSeq ||
              expectedActiveSession !== activeSessionId ||
              activeEngine !== 'native' ||
              candidateIndex !== idx
            ) {
              return;
            }
            const realPosMs = typeof snap?.positionMs === 'number' ? snap.positionMs : 0;
            if (snap?.takeoverActive && realPosMs > nativeBaselinePosMs + 200) {
              nativeConfirmedPlaying = true;
              nativeLoadingClearedForSession = true;
              lockedEngine = 'native';
              stopFallbackHtmlAudio(0);
              const durSec =
                typeof snap.durationSec === 'number' && snap.durationSec > 1
                  ? snap.durationSec
                  : sessionDurationSec;
              stampLocalMonotonicClock(realPosMs, true, sessionPlaybackSpeed, false);
              publishPlaybackProgress(realPosMs / 1000, durSec);
              emitPlaybackStateEvent({
                state: 'PLAYING',
                isPlaying: true,
                isBuffering: false,
                positionMs: realPosMs,
                durationMs: Math.round(durSec * 1000),
                streamUrl: targetUrl,
                sessionId: sessionPlaySessionId,
                playSessionId: sessionPlaySessionId,
                trackId: snap.trackId || sessionTrack?.id,
              });
              return;
            }
            const matchesActiveTrack = !snap?.trackId || snap.trackId === sessionTrack?.id;
            if (
              !graceAlreadyExtended &&
              snap?.takeoverActive &&
              matchesActiveTrack &&
              (snap.isBuffering || snap.state === 'LOADING')
            ) {
              armNativeFailoverWatchdog(1500, true);
              return;
            }
          } catch {
            // continue to failover
          }
          evictBadCandidateUrl(targetUrl, true);
          recordCandidateDiagnostic(
            idx,
            targetUrl,
            'native',
            `Native timeout ${NATIVE_FAILOVER_WATCHDOG_MS}ms`
          );
          const nextNativeIdx = findNextNativeCandidateIndex(idx + 1);
          if (nextNativeIdx !== -1) {
            void startNativeCandidateAt(seq, nextNativeIdx);
            return;
          }
          if (lockedEngine !== 'native') {
            activateHtml5ForCurrentCandidate(seq, idx);
            return;
          }
          if (sessionTrack && !freshReResolveAttempted) {
            void reResolveAndRetrySession(seq);
            return;
          }
          emitExhaustedError();
        })();
      }, delayMs);
    };
    armNativeFailoverWatchdog(NATIVE_FAILOVER_WATCHDOG_MS, false);
  }

  const expectedSessionId = sessionPlaySessionId;
  const expectedTrackId = sanitizeBridgeText(track.id, '', 200);
  const cleanHeaders = sanitizeBridgeHeaders(targetHeaders);
  const targetUserAgent = sanitizeBridgeText(
    cleanHeaders?.['User-Agent'] || cleanHeaders?.['user-agent'],
    '',
    512
  );
  const safeTargetUrl = sanitizeBridgeUrl(targetUrl);
  if (!safeTargetUrl) {
    recordCandidateDiagnostic(idx, String(targetUrl || ''), 'native', 'Invalid native stream URL');
    activateHtml5ForCurrentCandidate(seq, idx);
    return;
  }

  if (
    seq !== bridgeSessionSeq ||
    expectedActiveSession !== activeSessionId ||
    sessionPlaySessionId !== expectedSessionId ||
    sanitizeBridgeText(sessionTrack?.id, '', 200) !== expectedTrackId
  ) {
    return;
  }

  const remainingNativeBackups = candidateUrls
    .slice(idx + 1)
    .filter((u) => isAudiblePlaybackUrl(u) && !isHlsStreamUrl(u))
    .map((u) => sanitizeBridgeUrl(u))
    .filter((u) => Boolean(u) && u !== safeTargetUrl);

  const trackDna = resolveBridgeTrackDna(track);
  try {
    await MusicPlayback.play({
      trackId: expectedTrackId,
      url: safeTargetUrl,
      backupUrls: remainingNativeBackups,
      ...(cleanHeaders ? { headers: cleanHeaders } : {}),
      ...(targetUserAgent ? { userAgent: targetUserAgent } : {}),
      title: sanitizeBridgeText(track.title, 'Soundway', 200),
      artist: sanitizeBridgeText(track.artist, 'Pemutar Musik', 200),
      album: sanitizeBridgeText(track.album, 'Soundway', 200),
      artworkUrl: sanitizeBridgeArtworkUrl(track.artworkUrl),
      languageBucket: trackDna.languageBucket,
      subRegion: trackDna.subRegion,
      subGenre: trackDna.subGenre,
      formatMode: trackDna.formatMode,
      positionMs: sanitizeBridgeInt(nativeBaselinePosMs, 0),
      durationMs: sanitizeBridgeInt(sessionDurationSec * 1000, 0),
      durationSec: sessionDurationSec,
      playbackSpeed: sanitizeBridgeSpeed(sessionPlaybackSpeed),
      audioMode: sessionAudioMode || 'original',
      volume: sanitizeBridgeVolume(sessionVolume),
      playSessionId: sanitizeBridgeInt(expectedSessionId, 0),
      sessionId: sanitizeBridgeInt(expectedSessionId, 0),
      requestId: sanitizeBridgeInt(activeClientRequestId, 0),
      clientRequestId: sanitizeBridgeInt(activeClientRequestId, 0),
      nextTrackId: sanitizeBridgeText(sessionNextMeta.trackId, '', 200),
      nextTitle: sanitizeBridgeText(sessionNextMeta.title, '', 200),
      nextArtist: sanitizeBridgeText(sessionNextMeta.artist, '', 200),
      nextAlbum: sanitizeBridgeText(sessionNextMeta.album, 'Soundway', 200),
      nextArtworkUrl: sanitizeBridgeArtworkUrl(sessionNextMeta.artworkUrl),
      nextStreamUrl: sanitizeBridgeUrl(sessionNextMeta.streamUrl),
      nextDurationMs: sanitizeBridgeInt(sessionNextMeta.durationMs, 0),
      nextLanguageBucket: sessionNextMeta.languageBucket,
      nextSubRegion: sessionNextMeta.subRegion,
      nextSubGenre: sessionNextMeta.subGenre,
      nextFormatMode: sessionNextMeta.formatMode,
      isPrevious: sessionIsPrevious,
      source: 'js_bridge',
      tapResolveMs: sanitizeBridgeInt(sessionTapResolveMs, 0),
      tapCacheHit: sessionTapCacheHit,
      tapProvider: sanitizeBridgeText(sessionTapProvider, '', 48),
      tapBridgeMs: sanitizeBridgeInt(
        sessionBridgeDispatchStartMs > 0
          ? Math.max(0, Date.now() - sessionBridgeDispatchStartMs)
          : 0,
        0
      ),
      ...(sessionNextMeta.headers ? { nextHeaders: sessionNextMeta.headers } : {}),
    });
    if (seq !== bridgeSessionSeq || expectedActiveSession !== activeSessionId) {
      return;
    }
  } catch (err) {
    if (
      seq === bridgeSessionSeq &&
      expectedActiveSession === activeSessionId &&
      sessionPlaySessionId === expectedSessionId &&
      activeEngine === 'native' &&
      candidateIndex === idx
    ) {
      clearFailoverWatchdog();
      evictBadCandidateUrl(targetUrl, true);
      recordCandidateDiagnostic(
        idx,
        targetUrl,
        'native',
        err instanceof Error ? err.message : String(err || 'MusicPlayback.play rejected')
      );
      const nextNativeIdx = findNextNativeCandidateIndex(idx + 1);
      if (nextNativeIdx !== -1) {
        void startNativeCandidateAt(seq, nextNativeIdx);
      } else if (lockedEngine !== 'native') {
        activateHtml5ForCurrentCandidate(seq, idx);
      } else if (sessionTrack && !freshReResolveAttempted) {
        void reResolveAndRetrySession(seq);
      } else {
        emitExhaustedError();
      }
    }
  }
}

let sessionNextMeta: {
  trackId: string;
  title: string;
  artist: string;
  album: string;
  artworkUrl: string;
  streamUrl: string;
  durationMs: number;
  headers?: Record<string, string>;
  languageBucket: string;
  subRegion: string;
  subGenre: string;
  formatMode: string;
} = {
  trackId: '',
  title: '',
  artist: '',
  album: 'Soundway',
  artworkUrl: '',
  streamUrl: '',
  durationMs: 0,
  headers: undefined,
  languageBucket: '',
  subRegion: '',
  subGenre: '',
  formatMode: '',
};

export async function setNextTrack(options: {
  url: string;
  title: string;
  artist: string;
  album?: string;
  artworkUrl?: string;
  headers?: Record<string, string>;
  durationSec?: number;
  trackId?: string;
  languageBucket?: string;
  subRegion?: string;
  subGenre?: string;
  formatMode?: string;
}): Promise<void> {
  const cleanUrl = sanitizeBridgeUrl(options.url);
  if (!cleanUrl || isPreviewStreamUrl(cleanUrl)) return;

  const durationMs = sanitizeBridgeInt(
    typeof options.durationSec === 'number' ? options.durationSec * 1000 : 0,
    0
  );
  const cleanHeaders = sanitizeBridgeHeaders(options.headers);
  const cleanTrackId = sanitizeBridgeText(options.trackId, '', 200);
  const fallbackDna = resolveBridgeTrackDna({
    id: cleanTrackId || 'next',
    title: options.title,
    artist: options.artist,
    album: options.album || '',
    artworkUrl: options.artworkUrl || '',
    streamUrl: cleanUrl,
    duration: typeof options.durationSec === 'number' ? options.durationSec : 180,
    source: 'itunes',
  });
  const languageBucket = sanitizeBridgeText(options.languageBucket || fallbackDna.languageBucket, '', 48);
  const subRegion = sanitizeBridgeText(options.subRegion || fallbackDna.subRegion, '', 48);
  const subGenre = sanitizeBridgeText(options.subGenre || fallbackDna.subGenre, '', 64);
  const formatMode = sanitizeBridgeText(options.formatMode || fallbackDna.formatMode, '', 48);

  sessionNextMeta = {
    trackId: cleanTrackId,
    title: sanitizeBridgeText(options.title, '', 200),
    artist: sanitizeBridgeText(options.artist, '', 200),
    album: sanitizeBridgeText(options.album, 'Soundway', 200),
    artworkUrl: sanitizeBridgeArtworkUrl(options.artworkUrl),
    streamUrl: cleanUrl,
    durationMs,
    headers: cleanHeaders,
    languageBucket,
    subRegion,
    subGenre,
    formatMode,
  };

  if (!isNativeAndroidPlatform() || !hasSyncedTrackInSession) return;

  try {
    await MusicPlayback.setNextTrack({
      ...(cleanTrackId ? { trackId: cleanTrackId } : {}),
      title: sessionNextMeta.title,
      artist: sessionNextMeta.artist,
      album: sessionNextMeta.album,
      artworkUrl: sessionNextMeta.artworkUrl,
      streamUrl: cleanUrl,
      url: cleanUrl,
      durationMs,
      ...(typeof options.durationSec === 'number' && options.durationSec > 0
        ? { durationSec: options.durationSec }
        : {}),
      ...(cleanHeaders ? { headers: cleanHeaders } : {}),
      languageBucket,
      subRegion,
      subGenre,
      formatMode,
    });
    return;
  } catch {
    // Fallback to syncPlaybackState below if plugin method unavailable
  }

  if (sessionTrack && candidateUrls[candidateIndex]) {
    const curPosSec = Math.max(0, getAuthoritativePositionMs() / 1000);
    syncNativePlaybackState(sessionTrack, {
      isPlaying: lastAuthoritativeNativePlaying || lastUserIntendedPlaying !== false,
      streamUrl: candidateUrls[candidateIndex],
      backupUrls: candidateUrls.slice(candidateIndex + 1),
      headers: sessionHeadersByUrl[candidateUrls[candidateIndex]] || sessionDefaultHeaders,
      positionSec: curPosSec,
      durationSec: sessionDurationSec || sessionTrack.duration || 0,
      playbackSpeed: sessionPlaybackSpeed,
      playSessionId: sessionPlaySessionId,
      nextTrack: {
        id: cleanTrackId || `next_${Date.now()}`,
        title: sessionNextMeta.title,
        artist: sessionNextMeta.artist,
        album: sessionNextMeta.album,
        artworkUrl: sessionNextMeta.artworkUrl,
        streamUrl: cleanUrl,
        source: sessionTrack?.source || 'itunes',
        duration: durationMs > 0 ? Math.round(durationMs / 1000) : 180,
        languageBucket: languageBucket as Track['languageBucket'],
        subRegion: (subRegion || undefined) as Track['subRegion'],
        subGenre,
        formatMode: (formatMode || undefined) as Track['formatMode'],
      },
      nextStreamUrl: cleanUrl,
      nextHeaders: options.headers,
      force: true,
    });
  }
}

export async function setUpNextQueue(
  entries: Array<{
    track: Track;
    streamUrl: string;
    headers?: Record<string, string>;
    mood?: string;
    energyLevel?: number;
    smartScore?: number;
    era?: string;
    bucketConfidence?: number;
  }>,
  playedKeys?: string[]
): Promise<void> {
  if (!isNativeAndroidPlatform() || !hasSyncedTrackInSession || !Array.isArray(entries)) return;
  const items: NativeUpNextQueueItem[] = [];
  for (const entry of entries) {
    if (!entry?.track) continue;
    const cleanUrl = sanitizeBridgeUrl(entry.streamUrl);
    if (!cleanUrl || isPreviewStreamUrl(cleanUrl)) continue;
    const durSec = entry.track.officialDuration || entry.track.duration || 0;
    const cleanHeaders = sanitizeBridgeHeaders(entry.headers);
    const cleanBackups = sanitizeBridgeBackupUrls(entry.track.fallbackUrls).filter(
      (u) => isAudiblePlaybackUrl(u) && !isHlsStreamUrl(u) && u !== cleanUrl
    );
    const ua = sanitizeBridgeText(
      cleanHeaders?.['User-Agent'] || cleanHeaders?.['user-agent'],
      '',
      512
    );
    const dna = resolveBridgeTrackDna(entry.track);
    const safeConf =
      typeof entry.bucketConfidence === 'number' && Number.isFinite(entry.bucketConfidence)
        ? Math.max(0, Math.min(1, entry.bucketConfidence))
        : dna.bucketConfidence;
    items.push({
      trackId: sanitizeBridgeText(entry.track.id, '', 200),
      title: sanitizeBridgeText(entry.track.title, 'Soundway', 200),
      artist: sanitizeBridgeText(entry.track.artist, 'Pemutar Musik', 200),
      album: sanitizeBridgeText(entry.track.album, 'Soundway', 200),
      artworkUrl: sanitizeBridgeArtworkUrl(entry.track.artworkUrl),
      durationSec: durSec,
      durationMs: sanitizeBridgeInt(durSec * 1000, 0),
      streamUrl: cleanUrl,
      ...(cleanBackups.length > 0 ? { backupUrls: cleanBackups } : {}),
      ...(ua ? { userAgent: ua } : {}),
      ...(cleanHeaders ? { headers: cleanHeaders } : {}),
      languageBucket: dna.languageBucket,
      subRegion: dna.subRegion,
      subGenre: dna.subGenre,
      formatMode: dna.formatMode,
      ...(entry.mood ? { mood: sanitizeBridgeText(entry.mood, '', 32) } : {}),
      ...(typeof entry.energyLevel === 'number' && Number.isFinite(entry.energyLevel)
        ? { energyLevel: Math.max(0, Math.min(5, Math.round(entry.energyLevel))) }
        : {}),
      ...(typeof entry.smartScore === 'number' && Number.isFinite(entry.smartScore)
        ? { smartScore: Math.max(0, Math.min(100, entry.smartScore)) }
        : {}),
      ...((entry.era || dna.era) ? { era: sanitizeBridgeText(entry.era || dna.era, '', 32) } : {}),
      ...(safeConf > 0 ? { bucketConfidence: safeConf } : {}),
    });
    if (items.length >= 12) break;
  }
  const cleanPlayedKeys = Array.isArray(playedKeys)
    ? playedKeys
        .map((k) => sanitizeBridgeText(k, '', 240))
        .filter((k) => k.length > 0)
        .slice(-400)
    : [];
  try {
    await MusicPlayback.setUpNextQueue({
      tracks: items,
      ...(cleanPlayedKeys.length > 0 ? { playedKeys: cleanPlayedKeys } : {}),
    });
  } catch {
    // ignore plugin queue sync errors
  }
}

export function syncNativeHistoryStack(tracks: Track[]): void {
  if (!isNativeAndroidPlatform() || !Array.isArray(tracks)) return;
  const items: NativeUpNextQueueItem[] = [];
  const start = Math.max(0, tracks.length - 50);
  for (let i = start; i < tracks.length; i += 1) {
    const track = tracks[i];
    if (!track || !track.id) continue;
    const durSec = track.officialDuration || track.duration || 0;
    const cleanHeaders = sanitizeBridgeHeaders(track.streamHeaders);
    const cleanUrl = sanitizeBridgeUrl(track.streamUrl);
    const cleanBackups = sanitizeBridgeBackupUrls(track.fallbackUrls).filter(
      (u) => isAudiblePlaybackUrl(u) && !isHlsStreamUrl(u) && u !== cleanUrl
    );
    const ua = sanitizeBridgeText(
      cleanHeaders?.['User-Agent'] || cleanHeaders?.['user-agent'],
      '',
      512
    );
    const dna = resolveBridgeTrackDna(track);
    items.push({
      trackId: sanitizeBridgeText(track.id, '', 200),
      title: sanitizeBridgeText(track.title, 'Soundway', 200),
      artist: sanitizeBridgeText(track.artist, 'Pemutar Musik', 200),
      album: sanitizeBridgeText(track.album, 'Soundway', 200),
      artworkUrl: sanitizeBridgeArtworkUrl(track.artworkUrl),
      durationSec: durSec,
      durationMs: sanitizeBridgeInt(durSec * 1000, 0),
      streamUrl: cleanUrl,
      ...(cleanBackups.length > 0 ? { backupUrls: cleanBackups } : {}),
      ...(ua ? { userAgent: ua } : {}),
      ...(cleanHeaders ? { headers: cleanHeaders } : {}),
      languageBucket: dna.languageBucket,
      subRegion: dna.subRegion,
      subGenre: dna.subGenre,
      formatMode: dna.formatMode,
    });
  }
  void MusicPlayback.setHistoryStack({ tracks: items }).catch(() => {});
}

export function skipNativeNext(source = 'js_bridge'): void {
  if (!isNativeAndroidPlatform()) return;
  ensureNativeListenerAttached();
  void MusicPlayback.playNext({ source }).catch(() => {});
}

export function skipNativePrevious(source = 'js_bridge'): void {
  if (!isNativeAndroidPlatform()) return;
  ensureNativeListenerAttached();
  void MusicPlayback.playPrevious({ source }).catch(() => {});
}

export async function playNativeStream(options: {
  url: string;
  backupUrls?: string[];
  headers?: Record<string, string>;
  headersByUrl?: Record<string, Record<string, string>>;
  track: Track;
  positionSec?: number;
  durationSec?: number;
  playbackSpeed?: number;
  audioMode?: string;
  volume?: number;
  playSessionId?: number;
  clientRequestId?: number;
  nextTrack?: Track | null;
  nextStreamUrl?: string;
  nextHeaders?: Record<string, string>;
  tapResolveMs?: number;
  tapCacheHit?: boolean;
  tapProvider?: string;
}): Promise<void> {
  if (!isNativeAndroidPlatform()) return;
  ensureNativeListenerAttached();

  const mySeq = ++bridgeSessionSeq;
  activeClientRequestId =
    typeof options.clientRequestId === 'number' && options.clientRequestId > 0
      ? Math.max(activeClientRequestId, Math.floor(options.clientRequestId))
      : Math.max(activeClientRequestId + 1, mySeq);
  sessionPlaySessionId =
    typeof options.playSessionId === 'number' && options.playSessionId > 0
      ? options.playSessionId
      : mySeq;
  activeSessionId = sessionPlaySessionId;
  lastAppliedNativeSessionId = Math.max(lastAppliedNativeSessionId, sessionPlaySessionId);
  awaitingNewTrackSession = false;
  clearFailoverWatchdog();
  stopFallbackHtmlAudio(0);

  activeEngine = 'native';
  lockedEngine = null;
  nativeConfirmedPlaying = false;
  nativeLoadingClearedForSession = false;
  lastLiveTimeUpdateEmitAt = 0;
  freshReResolveAttempted = false;
  failedSessionUrls.clear();
  failedSessionProviders.clear();
  sessionIsPrevious = pendingNativeTransitionDirection === -1;
  pendingNativeTransitionDirection = 1;
  pendingHtmlSeekSec = null;
  bridgeSeekGuard = null;
  sessionTapResolveMs = Math.max(0, Math.round(options.tapResolveMs || 0));
  sessionTapCacheHit = Boolean(options.tapCacheHit);
  sessionTapProvider = sanitizeBridgeText(options.tapProvider, '', 48);
  sessionBridgeDispatchStartMs = Date.now();
  markUserToggleAction(true);
  diagnosticReasons = [];
  hasSyncedTrackInSession = true;
  lastLyricSent = '';

  const { track } = options;
  sessionTrack = track;
  sessionDurationSec = sanitizeBridgeInt((options.durationSec || track.duration || 0) * 1000, 0) / 1000;
  sessionPositionSec = sanitizeBridgeInt((options.positionSec || 0) * 1000, 0) / 1000;
  nativeBaselinePosMs = sanitizeBridgeInt(sessionPositionSec * 1000, 0);
  sessionPlaybackSpeed = sanitizeBridgeSpeed(options.playbackSpeed);
  sessionAudioMode =
    typeof options.audioMode === 'string' && options.audioMode.trim()
      ? options.audioMode.trim()
      : 'original';
  sessionVolume = sanitizeBridgeVolume(options.volume);
  sessionDefaultHeaders = sanitizeBridgeHeaders(options.headers);
  sessionHeadersByUrl = options.headersByUrl || {};
  const nextDna = resolveBridgeTrackDna(options.nextTrack);
  sessionNextMeta = {
    trackId: sanitizeBridgeText(options.nextTrack?.id, '', 200),
    title: sanitizeBridgeText(options.nextTrack?.title, '', 200),
    artist: sanitizeBridgeText(options.nextTrack?.artist, '', 200),
    album: sanitizeBridgeText(options.nextTrack?.album, 'Soundway', 200),
    artworkUrl: sanitizeBridgeArtworkUrl(options.nextTrack?.artworkUrl),
    streamUrl: sanitizeBridgeUrl(options.nextStreamUrl),
    durationMs: sanitizeBridgeInt((options.nextTrack?.duration || 0) * 1000, 0),
    headers: sanitizeBridgeHeaders(options.nextHeaders),
    languageBucket: nextDna.languageBucket,
    subRegion: nextDna.subRegion,
    subGenre: nextDna.subGenre,
    formatMode: nextDna.formatMode,
  };
  stampLocalMonotonicClock(nativeBaselinePosMs, true, sessionPlaybackSpeed, true);
  publishPlaybackProgress(sessionPositionSec, sessionDurationSec, track.id);

  const uniqueCandidates: string[] = [];
  for (const u of [options.url, ...(options.backupUrls || [])]) {
    if (isAudiblePlaybackUrl(u) && !uniqueCandidates.includes(u)) {
      uniqueCandidates.push(u);
    }
  }
  candidateUrls = uniqueCandidates;
  candidateIndex = 0;

  if (candidateUrls.length === 0) {
    diagnosticReasons.push('No valid audible HTTP(S) candidate URLs provided');
    emitExhaustedError();
    return;
  }

  await startNativeCandidateAt(mySeq, 0);
}

export function updateNativeCandidateUrls(trackId: string, extraUrls: string[]): void {
  if (!isNativeAndroidPlatform() || !trackId || !Array.isArray(extraUrls) || extraUrls.length === 0) {
    return;
  }
  if (!sessionTrack || sessionTrack.id !== trackId) return;
  const appended: string[] = [];
  for (const u of extraUrls) {
    if (
      isAudiblePlaybackUrl(u) &&
      !isHlsStreamUrl(u) &&
      !candidateUrls.includes(u) &&
      candidateUrls.length < 8
    ) {
      candidateUrls.push(u);
      appended.push(u);
    }
  }
  if (appended.length > 0 && typeof MusicPlayback.updateCandidateUrls === 'function') {
    void MusicPlayback.updateCandidateUrls({ trackId, backupUrls: appended }).catch(() => {});
  }
}

export function pauseNativeStream(): void {
  if (!isNativeAndroidPlatform()) return;
  markUserToggleAction(false);
  stampLocalMonotonicClock(getAuthoritativePositionMs(), false, sessionPlaybackSpeed, false);
  clearFailoverWatchdog();
  if (activeEngine === 'html5' && fallbackAudioEl) {
    const audio = fallbackAudioEl;
    cancelHtmlVolumeRamp();
    try {
      audio.pause();
      audio.muted = false;
      audio.volume = sessionVolume > 0.01 ? Math.min(1, sessionVolume) : 1.0;
    } catch {
      // ignore
    }
    return;
  }
  stopFallbackHtmlAudio(0);
  void MusicPlayback.pause().catch(() => {});
}

export function resumeNativeStream(): void {
  if (!isNativeAndroidPlatform()) return;
  markUserToggleAction(true);
  stampLocalMonotonicClock(
    getAuthoritativePositionMs(),
    true,
    sessionPlaybackSpeed,
    activeEngine === 'native' && !nativeConfirmedPlaying
  );
  if (activeEngine === 'html5' && fallbackAudioEl) {
    void MusicPlayback.pause().catch(() => {});
    const audio = fallbackAudioEl;
    cancelHtmlVolumeRamp();
    const targetVol = sessionVolume > 0.01 ? Math.min(1, sessionVolume) : 1.0;
    try {
      audio.muted = false;
      audio.volume = targetVol;
    } catch {
      // ignore
    }
    void audio.play().then(() => {
      cancelHtmlVolumeRamp();
      try {
        audio.muted = false;
        audio.volume = targetVol;
      } catch {
        // ignore
      }
    }).catch(() => {});
    return;
  }
  stopFallbackHtmlAudio(0);
  void MusicPlayback.resume().catch(() => {});
}

export function seekNativeStream(positionSec: number): void {
  const htmlDur =
    activeEngine === 'html5' &&
    fallbackAudioEl &&
    Number.isFinite(fallbackAudioEl.duration) &&
    fallbackAudioEl.duration > 1
      ? fallbackAudioEl.duration
      : 0;
  const effectiveDur = htmlDur || sessionDurationSec || 0;
  const rawPos = Number.isFinite(positionSec) ? Math.max(0, positionSec) : 0;
  const clamped = effectiveDur > 1 ? Math.min(effectiveDur - 0.5, rawPos) : rawPos;
  const posMs = sanitizeBridgeInt(clamped * 1000, 0);
  sessionPositionSec = clamped;
  nativeBaselinePosMs = posMs;
  bridgeSeekGuard = {
    targetPosMs: posMs,
    expiresAt: Date.now() + 1100,
  };
  stampLocalMonotonicClock(
    posMs,
    lastAuthoritativeNativePlaying,
    sessionPlaybackSpeed,
    lastAuthoritativeNativeBuffering
  );
  publishPlaybackProgress(clamped, effectiveDur || sessionDurationSec);
  if (sessionTrack) {
    syncMediaSessionPosition(effectiveDur || sessionDurationSec, clamped, sessionPlaybackSpeed);
  }
  if (activeEngine === 'html5' && fallbackAudioEl) {
    try {
      if (fallbackAudioEl.readyState >= 1) {
        fallbackAudioEl.currentTime = clamped;
        pendingHtmlSeekSec = null;
      } else {
        pendingHtmlSeekSec = clamped;
      }
    } catch {
      pendingHtmlSeekSec = clamped;
    }
    return;
  }
  if (!isNativeAndroidPlatform()) return;
  void MusicPlayback.seekTo({ positionMs: posMs }).catch(() => {});
}

export function setNativeVolume(volume: number): void {
  if (!isNativeAndroidPlatform()) return;
  sessionVolume = sanitizeBridgeVolume(volume);
  if (activeEngine === 'html5' && fallbackAudioEl) {
    cancelHtmlVolumeRamp();
    try {
      fallbackAudioEl.volume = sessionVolume;
    } catch {
      // ignore
    }
    return;
  }
  void MusicPlayback.setVolume({ volume: sessionVolume }).catch(() => {});
}

export function setNativePlaybackSpeed(speed: number, audioMode?: string): void {
  sessionPlaybackSpeed = sanitizeBridgeSpeed(speed);
  if (typeof audioMode === 'string' && audioMode.trim()) {
    sessionAudioMode = audioMode.trim();
  }
  stampLocalMonotonicClock(
    getAuthoritativePositionMs(),
    lastAuthoritativeNativePlaying,
    sessionPlaybackSpeed,
    lastAuthoritativeNativeBuffering,
    sessionAudioMode
  );
  if (activeEngine === 'html5' && fallbackAudioEl) {
    try {
      fallbackAudioEl.playbackRate = sessionPlaybackSpeed;
    } catch {
      // ignore
    }
    if (!isNativeAndroidPlatform()) return;
  }
  if (!isNativeAndroidPlatform()) return;
  void MusicPlayback.setPlaybackSpeed({
    speed: sessionPlaybackSpeed,
    audioMode: sessionAudioMode,
  }).catch(() => {});
}

export function syncNativeLyricLine(lyric: string, nextLyric = '', lyricWord = ''): void {
  if (!isNativeAndroidPlatform() || !hasSyncedTrackInSession) return;
  const clean = sanitizeBridgeText(lyric, '');
  const cleanNext = sanitizeBridgeText(nextLyric, '');
  const cleanWord = sanitizeBridgeText(lyricWord, '');
  const sig = `${clean}\n${cleanNext}\n${cleanWord}`;
  if (sig === lastLyricSent) return;
  lastLyricSent = sig;
  void MusicPlayback.setLyricLine({
    lyric: clean,
    nextLyric: cleanNext,
    lyricWord: cleanWord,
  }).catch(() => {});
}

let lastIslandBoundsSig = '';

export function syncNativeIslandOffsetY(offsetDp: number): void {
  if (!isNativeAndroidPlatform()) return;
  const clamped = Math.max(-12, Math.min(20, Math.round(Number.isFinite(offsetDp) ? offsetDp : 0)));
  void MusicPlayback.setIslandOffsetY({ offsetDp: clamped }).catch(() => {});
}

export function syncNativeIslandBounds(bounds: {
  x: number;
  y: number;
  width: number;
  height: number;
  topPx?: number;
  widthPx?: number;
  heightPx?: number;
}): void {
  if (!isNativeAndroidPlatform()) return;
  const width = Math.max(150, Math.min(210, Math.round(bounds.width || 176)));
  const height = Math.max(28, Math.min(44, Math.round(bounds.height || 34)));
  const x = Math.round(bounds.x || 0);
  const y = Math.round(bounds.y || 6);
  const topPx = typeof bounds.topPx === 'number' && Number.isFinite(bounds.topPx) ? Math.round(bounds.topPx) : 0;
  const widthPx =
    typeof bounds.widthPx === 'number' && Number.isFinite(bounds.widthPx) ? Math.round(bounds.widthPx) : 0;
  const heightPx =
    typeof bounds.heightPx === 'number' && Number.isFinite(bounds.heightPx) ? Math.round(bounds.heightPx) : 0;
  const sig = `${x}|${y}|${width}|${height}|${topPx}|${widthPx}|${heightPx}`;
  if (sig === lastIslandBoundsSig) return;
  lastIslandBoundsSig = sig;
  void MusicPlayback.setIslandBounds({
    x,
    y,
    width,
    height,
    topPx,
    widthPx,
    heightPx,
  }).catch(() => {});
}

export async function getNativeIslandCapability(): Promise<NativeIslandCapability | null> {
  if (!isNativeAndroidPlatform()) return null;
  try {
    return await MusicPlayback.getIslandCapability();
  } catch {
    try {
      return await SoundwayBackground.getIslandCapability();
    } catch {
      return null;
    }
  }
}

export async function canDrawOverlayPermission(): Promise<boolean> {
  if (!isNativeAndroidPlatform()) return false;
  try {
    const res = await MusicPlayback.checkOverlayPermission();
    return Boolean(res?.granted);
  } catch {
    try {
      const res = await MusicPlayback.canDrawOverlays();
      return Boolean(res?.granted);
    } catch {
      try {
        const res = await SoundwayBackground.canDrawOverlays();
        return Boolean(res?.granted);
      } catch {
        return false;
      }
    }
  }
}

export async function requestOverlayPermission(): Promise<void> {
  if (!isNativeAndroidPlatform()) return;
  try {
    await MusicPlayback.requestOverlayPermission();
  } catch {
    try {
      await SoundwayBackground.requestOverlayPermission();
    } catch {
      // ignore
    }
  }
}

export function syncNativeCapsuleMode(mode: string): void {
  if (!isNativeAndroidPlatform()) return;
  void MusicPlayback.setCapsuleMode({ mode: sanitizeBridgeText(mode, 'auto') }).catch(() => {});
}

const LOCAL_DI_PROMPT_SHOWN_KEY = 'soundway_di_prompt_shown_v1';
const LOCAL_DI_USER_ENABLED_KEY = 'soundway_di_user_enabled_v1';
const LOCAL_DI_USER_EXPLICIT_KEY = 'soundway_di_user_explicit_v1';

export function evaluateShouldPromptDynamicIsland(status: {
  hasNativeSystemIsland: boolean;
  canDrawOverlays: boolean;
  promptShown: boolean;
  userExplicitlySet: boolean;
}): boolean {
  return (
    !status.hasNativeSystemIsland &&
    !status.canDrawOverlays &&
    !status.promptShown &&
    !status.userExplicitlySet
  );
}

export async function getDynamicIslandStatus(): Promise<DynamicIslandStatus> {
  if (isNativeAndroidPlatform()) {
    try {
      const res = await MusicPlayback.getDynamicIslandStatus();
      return {
        hasNativeSystemIsland: Boolean(res?.hasNativeSystemIsland),
        detectedSystemName: sanitizeBridgeText(res?.detectedSystemName, '', 80),
        canDrawOverlays: Boolean(res?.canDrawOverlays),
        userEnabled: Boolean(res?.userEnabled),
        userExplicitlySet: Boolean(res?.userExplicitlySet),
        promptShown: Boolean(res?.promptShown),
        shouldPromptOverlay: evaluateShouldPromptDynamicIsland({
          hasNativeSystemIsland: Boolean(res?.hasNativeSystemIsland),
          canDrawOverlays: Boolean(res?.canDrawOverlays),
          promptShown: Boolean(res?.promptShown),
          userExplicitlySet: Boolean(res?.userExplicitlySet),
        }),
      };
    } catch {
      // fall through to local mirror
    }
  }
  let userEnabled = false;
  let userExplicitlySet = false;
  let promptShown = false;
  try {
    userEnabled = localStorage.getItem(LOCAL_DI_USER_ENABLED_KEY) === 'true';
    userExplicitlySet = localStorage.getItem(LOCAL_DI_USER_EXPLICIT_KEY) === 'true';
    promptShown = localStorage.getItem(LOCAL_DI_PROMPT_SHOWN_KEY) === 'true';
  } catch {
    // ignore storage errors
  }
  return {
    hasNativeSystemIsland: false,
    detectedSystemName: '',
    canDrawOverlays: false,
    userEnabled,
    userExplicitlySet,
    promptShown,
    shouldPromptOverlay: false,
  };
}

export async function setDynamicIslandEnabled(enabled: boolean): Promise<{
  enabled: boolean;
  userExplicitlySet: boolean;
  canDrawOverlays: boolean;
  needsPermission: boolean;
}> {
  try {
    localStorage.setItem(LOCAL_DI_USER_ENABLED_KEY, enabled ? 'true' : 'false');
    localStorage.setItem(LOCAL_DI_USER_EXPLICIT_KEY, 'true');
  } catch {
    // ignore storage errors
  }
  if (isNativeAndroidPlatform()) {
    try {
      const res = await MusicPlayback.setDynamicIslandEnabled({ enabled });
      return {
        enabled: Boolean(res?.enabled ?? enabled),
        userExplicitlySet: true,
        canDrawOverlays: Boolean(res?.canDrawOverlays),
        needsPermission: Boolean(res?.needsPermission),
      };
    } catch {
      // fallback
    }
  }
  return {
    enabled,
    userExplicitlySet: true,
    canDrawOverlays: false,
    needsPermission: false,
  };
}

export async function markDynamicIslandPromptShown(): Promise<void> {
  try {
    localStorage.setItem(LOCAL_DI_PROMPT_SHOWN_KEY, 'true');
  } catch {
    // ignore
  }
  if (!isNativeAndroidPlatform()) return;
  try {
    await MusicPlayback.markDynamicIslandPromptShown();
  } catch {
    // ignore
  }
}

export async function openOverlayPermissionSettings(): Promise<{
  opened: boolean;
  canDrawOverlays: boolean;
}> {
  try {
    localStorage.setItem(LOCAL_DI_PROMPT_SHOWN_KEY, 'true');
  } catch {
    // ignore
  }
  if (!isNativeAndroidPlatform()) {
    return { opened: false, canDrawOverlays: false };
  }
  try {
    const res = await MusicPlayback.openOverlayPermissionSettings();
    return {
      opened: Boolean(res?.opened ?? true),
      canDrawOverlays: Boolean(res?.canDrawOverlays),
    };
  } catch {
    try {
      await MusicPlayback.requestOverlayPermission();
      return { opened: true, canDrawOverlays: false };
    } catch {
      return { opened: false, canDrawOverlays: false };
    }
  }
}

export async function fetchTextViaNativePlugin(
  url: string,
  headers?: Record<string, string>
): Promise<{ status: number; text: string } | null> {
  if (!isNativeAndroidPlatform()) return null;
  if (!url || !/^https?:\/\//i.test(url)) return null;
  if (typeof document !== 'undefined' && document.hidden) return null;
  try {
    const res = await MusicPlayback.httpGetText({
      url,
      ...(headers ? { headers } : {}),
    });
    const text = typeof res?.text === 'string' ? res.text : typeof res?.body === 'string' ? res.body : '';
    const status = typeof res?.status === 'number' ? res.status : text ? 200 : 0;
    return { status, text };
  } catch {
    return null;
  }
}

export function moveNativeAppToBackground(): void {
  if (!isNativeAndroidPlatform()) return;
  void MusicPlayback.moveToBackground().catch(() => {
    void SoundwayBackground.moveToBackground().catch(() => {});
  });
}

export function updateNativeMetadata(options: {
  track: Track;
  isPlaying?: boolean;
  durationSec?: number;
  playSessionId?: number;
}): void {
  if (!options?.track) return;
  lastLyricSent = '';
  lastSyncSig = '';
  awaitingNewTrackSession = false;
  bridgeSeekGuard = null;
  pendingHtmlSeekSec = null;
  nativeBaselinePosMs = 0;
  sessionTrack = options.track;
  sessionNextMeta = {
    trackId: '',
    title: '',
    artist: '',
    album: 'Soundway',
    artworkUrl: '',
    streamUrl: '',
    durationMs: 0,
    headers: undefined,
    languageBucket: '',
    subRegion: '',
    subGenre: '',
    formatMode: '',
  };
  const rawDurSec = options.durationSec || options.track.officialDuration || options.track.duration || 0;
  sessionDurationSec = sanitizeBridgeInt(rawDurSec * 1000, 0) / 1000;
  sessionPositionSec = 0;
  if (typeof options.playSessionId === 'number' && Number.isFinite(options.playSessionId) && options.playSessionId > 0) {
    sessionPlaySessionId = Math.round(options.playSessionId);
  }
  stampLocalMonotonicClock(0, Boolean(options.isPlaying), sessionPlaybackSpeed, !options.isPlaying);
  publishPlaybackProgress(0, sessionDurationSec, options.track.id);
  syncMediaSessionMetadata(options.track, Boolean(options.isPlaying));
  if (!isNativeAndroidPlatform()) return;
  hasSyncedTrackInSession = true;
  const trackDna = resolveBridgeTrackDna(options.track);
  void MusicPlayback.updateMetadata({
    trackId: sanitizeBridgeText(options.track.id, '', 200),
    title: sanitizeBridgeText(options.track.title, 'Soundway', 200),
    artist: sanitizeBridgeText(options.track.artist, 'Pemutar Musik', 200),
    album: sanitizeBridgeText(options.track.album, 'Soundway', 200),
    artworkUrl: sanitizeBridgeArtworkUrl(options.track.artworkUrl),
    languageBucket: trackDna.languageBucket,
    subRegion: trackDna.subRegion,
    subGenre: trackDna.subGenre,
    formatMode: trackDna.formatMode,
    isPlaying: Boolean(options.isPlaying),
    durationMs: sanitizeBridgeInt(sessionDurationSec * 1000, 0),
    durationSec: sessionDurationSec,
    playSessionId: sanitizeBridgeInt(sessionPlaySessionId, 0),
    sessionId: sanitizeBridgeInt(sessionPlaySessionId, 0),
  }).catch(() => {});
}

export function syncNativePlaybackState(
  track: Track | null,
  options: {
    isPlaying: boolean;
    streamUrl: string;
    backupUrls?: string[];
    headers?: Record<string, string>;
    positionSec: number;
    durationSec: number;
    playbackSpeed?: number;
    lyricLine?: string;
    nextLyricLine?: string;
    lyricWord?: string;
    deviceLabel?: string;
    engineMode?: 'native' | 'html5';
    playSessionId?: number;
    nextTrack?: Track | null;
    nextStreamUrl?: string;
    nextHeaders?: Record<string, string>;
    force?: boolean;
  }
): void {
  if (!isNativeAndroidPlatform()) return;
  if (!track) {
    lastSyncSig = '';
    lastLyricSent = '';
    if (hasSyncedTrackInSession) {
      hasSyncedTrackInSession = false;
      void SoundwayBackground.stopPlaybackService().catch(() => {});
    }
    return;
  }

  hasSyncedTrackInSession = true;
  const suppressNext = options.nextTrack === null;
  const nextDna = suppressNext
    ? { languageBucket: '', subRegion: '', subGenre: '', formatMode: '' }
    : options.nextTrack
    ? resolveBridgeTrackDna(options.nextTrack)
    : {
        languageBucket: sessionNextMeta.languageBucket,
        subRegion: sessionNextMeta.subRegion,
        subGenre: sessionNextMeta.subGenre,
        formatMode: sessionNextMeta.formatMode,
      };
  const resolvedNextTrackId = suppressNext
    ? ''
    : sanitizeBridgeText(options.nextTrack?.id ?? sessionNextMeta.trackId, '', 200);
  const resolvedNextTitle = suppressNext
    ? ''
    : sanitizeBridgeText(options.nextTrack?.title ?? sessionNextMeta.title, '', 200);
  const resolvedNextArtist = suppressNext
    ? ''
    : sanitizeBridgeText(options.nextTrack?.artist ?? sessionNextMeta.artist, '', 200);
  const resolvedNextAlbum = suppressNext
    ? 'Soundway'
    : sanitizeBridgeText(options.nextTrack?.album ?? sessionNextMeta.album, 'Soundway', 200);
  const resolvedNextArtwork = suppressNext
    ? ''
    : sanitizeBridgeArtworkUrl(options.nextTrack?.artworkUrl ?? sessionNextMeta.artworkUrl);
  const resolvedNextStreamUrl = suppressNext
    ? ''
    : sanitizeBridgeUrl(options.nextStreamUrl || sessionNextMeta.streamUrl);
  const resolvedNextDurMs = suppressNext
    ? 0
    : sanitizeBridgeInt(
        options.nextTrack?.duration ? options.nextTrack.duration * 1000 : sessionNextMeta.durationMs,
        0
      );
  const resolvedNextHeaders = suppressNext
    ? undefined
    : sanitizeBridgeHeaders(options.nextHeaders || sessionNextMeta.headers);

  const now = Date.now();
  const posMs = sanitizeBridgeInt((options.positionSec || 0) * 1000, 0);
  const durMs = sanitizeBridgeInt((options.durationSec || track.duration || 0) * 1000, 0);
  const speed = sanitizeBridgeSpeed(options.playbackSpeed);
  const engineMode: 'native' | 'html5' =
    options.engineMode || (activeEngine === 'html5' ? 'html5' : 'native');
  const resolvedSessionId = sanitizeBridgeInt(
    typeof options.playSessionId === 'number' && options.playSessionId > 0
      ? options.playSessionId
      : sessionPlaySessionId,
    0
  );
  const trackDna = resolveBridgeTrackDna(track);
  const cleanTrackId = sanitizeBridgeText(track.id, '', 200);
  const cleanStreamUrl = sanitizeBridgeUrl(options.streamUrl);
  const cleanBackups = sanitizeBridgeBackupUrls(options.backupUrls);
  const cleanHeaders = sanitizeBridgeHeaders(options.headers);
  const cleanLyric = sanitizeBridgeText(options.lyricLine, '', 200);
  const cleanNextLyric = sanitizeBridgeText(options.nextLyricLine, '', 200);
  const cleanLyricWord = sanitizeBridgeText(options.lyricWord, '', 200);
  const cleanDeviceLabel = sanitizeBridgeText(options.deviceLabel, '', 200);

  const coreSig = `${sanitizeBridgeText(track.id, 'track')}|${options.isPlaying ? 1 : 0}|${engineMode}|${cleanStreamUrl}|${durMs}|${speed}|${cleanLyric}|${cleanNextLyric}|${cleanLyricWord}|${cleanDeviceLabel}|${resolvedNextTrackId}|${resolvedNextStreamUrl}`;

  if (!options.force && coreSig === lastSyncSig && now - lastPosSyncAt < 900) {
    return;
  }
  lastSyncSig = coreSig;
  lastPosSyncAt = now;

  const payload: NativePlaybackSyncPayload = {
    trackId: cleanTrackId,
    title: sanitizeBridgeText(track.title, 'Soundway', 200),
    artist: sanitizeBridgeText(track.artist, 'Pemutar Musik', 200),
    album: sanitizeBridgeText(track.album, 'Soundway', 200),
    artworkUrl: sanitizeBridgeArtworkUrl(track.artworkUrl),
    streamUrl: cleanStreamUrl,
    backupUrls: cleanBackups,
    ...(cleanHeaders ? { headers: cleanHeaders } : {}),
    languageBucket: trackDna.languageBucket,
    subRegion: trackDna.subRegion,
    subGenre: trackDna.subGenre,
    formatMode: trackDna.formatMode,
    isPlaying: Boolean(options.isPlaying),
    positionMs: posMs,
    durationMs: durMs,
    playbackSpeed: speed,
    audioMode: sessionAudioMode || 'original',
    ...(options.lyricLine !== undefined ? { lyricLine: cleanLyric } : {}),
    ...(options.nextLyricLine !== undefined ? { nextLyricLine: cleanNextLyric } : {}),
    ...(options.lyricWord !== undefined ? { lyricWord: cleanLyricWord } : {}),
    ...(cleanDeviceLabel ? { deviceLabel: cleanDeviceLabel } : {}),
    engineMode,
    playSessionId: resolvedSessionId,
    sessionId: resolvedSessionId,
    nextTrackId: resolvedNextTrackId,
    nextTitle: resolvedNextTitle,
    nextArtist: resolvedNextArtist,
    nextAlbum: resolvedNextAlbum,
    nextArtworkUrl: resolvedNextArtwork,
    nextStreamUrl: resolvedNextStreamUrl,
    nextDurationMs: resolvedNextDurMs,
    nextLanguageBucket: nextDna.languageBucket,
    nextSubRegion: nextDna.subRegion,
    nextSubGenre: nextDna.subGenre,
    nextFormatMode: nextDna.formatMode,
    ...(resolvedNextHeaders ? { nextHeaders: resolvedNextHeaders } : {}),
  };

  void MusicPlayback.syncPlaybackState(payload).catch(() => {
    void SoundwayBackground.syncPlaybackState(payload).catch(() => {});
  });
}

export function stopNativePlaybackService(): void {
  if (!isNativeAndroidPlatform()) return;
  bridgeSessionSeq += 1;
  activeSessionId += 1;
  sessionPlaySessionId = Math.max(sessionPlaySessionId + 1, activeSessionId);
  awaitingNewTrackSession = true;
  clearFailoverWatchdog();
  stopFallbackHtmlAudio(activeEngine === 'html5' ? OUTGOING_FADE_MS : 0);
  activeEngine = 'native';
  lockedEngine = null;
  nativeConfirmedPlaying = false;
  pendingHtmlSeekSec = null;
  bridgeSeekGuard = null;
  pendingNativeTransitionDirection = 1;
  sessionIsPrevious = false;
  sessionTrack = null;
  sessionDurationSec = 0;
  sessionPositionSec = 0;
  nativeBaselinePosMs = 0;
  stampLocalMonotonicClock(0, false, sessionPlaybackSpeed, false);
  publishPlaybackProgress(0, 0, '');
  lastSyncSig = '';
  lastLyricSent = '';
  hasSyncedTrackInSession = false;
  void MusicPlayback.stop().catch(() => {});
  void SoundwayBackground.stopPlaybackService().catch(() => {});
}

export async function getNativeTakeoverSnapshot(): Promise<NativeTakeoverSnapshot | null> {
  if (!isNativeAndroidPlatform()) return null;
  if (activeEngine === 'html5' && fallbackAudioEl) {
    return {
      sessionId: sessionPlaySessionId,
      playSessionId: sessionPlaySessionId,
      trackId: sessionTrack?.id,
      state: fallbackAudioEl.paused ? 'PAUSED' : 'PLAYING',
      takeoverActive: true,
      isPlaying: !fallbackAudioEl.paused,
      positionMs: Math.round((fallbackAudioEl.currentTime || 0) * 1000),
      durationMs: Math.round(
        (Number.isFinite(fallbackAudioEl.duration) && fallbackAudioEl.duration > 1
          ? fallbackAudioEl.duration
          : sessionDurationSec) * 1000
      ),
      durationSec:
        Number.isFinite(fallbackAudioEl.duration) && fallbackAudioEl.duration > 1
          ? fallbackAudioEl.duration
          : sessionDurationSec,
      title: sessionTrack?.title,
      artist: sessionTrack?.artist,
      album: sessionTrack?.album,
      artworkUrl: sessionTrack?.artworkUrl,
    };
  }
  try {
    return await MusicPlayback.getState();
  } catch {
    try {
      return await SoundwayBackground.getNativePlaybackSnapshot();
    } catch {
      return null;
    }
  }
}

export async function getActiveTrackState(): Promise<NativeTakeoverSnapshot | null> {
  if (!isNativeAndroidPlatform()) return null;
  try {
    return await MusicPlayback.getActiveTrackState();
  } catch {
    return await getNativeTakeoverSnapshot();
  }
}

export function registerNativeAppActiveListener(onActive: () => void): () => void {
  if (!isNativeAndroidPlatform() || !CapacitorAppPlugin) {
    return () => {};
  }
  let disposed = false;
  let handle: PluginListenerHandle | null = null;
  void CapacitorAppPlugin.addListener('appStateChange', (state) => {
    if (!disposed && state?.isActive) {
      onActive();
    }
  })
    .then((listenerHandle) => {
      if (disposed) {
        void listenerHandle.remove().catch(() => {});
      } else {
        handle = listenerHandle;
      }
    })
    .catch(() => {});
  return () => {
    disposed = true;
    if (handle) {
      void handle.remove().catch(() => {});
      handle = null;
    }
  };
}

export function registerNativePlaybackStateListener(
  onState: (event: NativePlaybackStateEvent) => void
): () => void {
  if (!isNativeAndroidPlatform()) return () => {};
  ensureNativeListenerAttached();
  playbackStateSubscribers.add(onState);
  return () => {
    playbackStateSubscribers.delete(onState);
  };
}

export function registerNativeMediaActionHandlers(handlers: {
  onPlay: () => void;
  onPause: () => void;
  onNext: () => void;
  onPrev: () => void;
  onSeekTo: (timeSec: number) => void;
  onStop?: () => void;
  onEnded?: () => void;
  onNativeTrackAdvanced?: (event?: NativeTrackAdvancedEvent) => void;
}): () => void {
  if (!isNativeAndroidPlatform()) {
    return () => {};
  }

  let disposed = false;
  let bgHandle: PluginListenerHandle | null = null;
  let remoteHandle: PluginListenerHandle | null = null;
  let advancedHandle: PluginListenerHandle | null = null;
  let lastActionSig = '';
  let lastActionAt = 0;
  let lastAdvancedSig = '';
  let lastAdvancedAt = 0;

  const dispatchNativeTrackAdvanced = (advEvent?: NativeTrackAdvancedEvent) => {
    if (disposed) return;
    const advSession = Number(advEvent?.sessionId || advEvent?.playSessionId || 0);
    const advTrackId = sanitizeBridgeText(advEvent?.trackId, '', 200);
    const advTitle = sanitizeBridgeText(advEvent?.title, '', 200);
    const sig = advTrackId || advTitle ? `${advSession}|${advTrackId}|${advTitle}` : 'action';
    const now = Date.now();
    if (sig === lastAdvancedSig && now - lastAdvancedAt < 250) {
      return;
    }
    if (sig === 'action' && now - lastAdvancedAt < 350) {
      return;
    }
    lastAdvancedSig = sig;
    lastAdvancedAt = now;

    if (advEvent && (advTrackId || advTitle)) {
      if (advSession > 0) {
        sessionPlaySessionId = Math.round(advSession);
      } else {
        sessionPlaySessionId += 1;
      }
      awaitingNewTrackSession = false;
      bridgeSeekGuard = null;
      pendingHtmlSeekSec = null;
      nativeBaselinePosMs = 0;
      const durSec = normalizeBridgeDurationSec(advEvent.durationSec, advEvent.durationMs, 0);
      const prevMeta = sessionTrack;
      sessionTrack = {
        id: advTrackId || prevMeta?.id || `native_${Date.now()}`,
        title: advTitle || 'Soundway',
        artist: sanitizeBridgeText(advEvent.artist, 'Pemutar Musik', 200),
        album: sanitizeBridgeText(advEvent.album, 'Soundway', 200),
        artworkUrl: sanitizeBridgeArtworkUrl(advEvent.artworkUrl) || '',
        streamUrl: sanitizeBridgeUrl(advEvent.streamUrl) || '',
        duration: durSec > 0 ? Math.round(durSec) : 180,
        officialDuration: durSec > 0 ? durSec : undefined,
        source: prevMeta?.source || 'itunes',
      };
      sessionDurationSec = durSec;
      sessionPositionSec = 0;
      activeEngine = 'native';
      lockedEngine = 'native';
      const isAdvPrepared = advEvent.isPrepared !== false;
      const isAdvBuffering = advEvent.isBuffering !== undefined ? Boolean(advEvent.isBuffering) : !isAdvPrepared;
      nativeConfirmedPlaying = isAdvPrepared && Boolean(advEvent.isPlaying ?? true);
      nativeLoadingClearedForSession = isAdvPrepared && !isAdvBuffering;
      lastLiveTimeUpdateEmitAt = 0;
      stampLocalMonotonicClock(0, Boolean(advEvent.isPlaying ?? true), sessionPlaybackSpeed, isAdvBuffering);
      publishPlaybackProgress(0, durSec, sessionTrack.id);
    }

    handlers.onNativeTrackAdvanced?.(advEvent);
  };

  const dispatchAction = (event?: NativeMediaActionEvent | null) => {
    if (disposed || !event || !event.action) return;
    const resolvedSeekSec =
      typeof event.positionSec === 'number' && Number.isFinite(event.positionSec)
        ? Math.max(0, event.positionSec)
        : typeof event.positionMs === 'number' && Number.isFinite(event.positionMs)
        ? Math.max(0, event.positionMs / 1000)
        : 0;
    const sig = `${event.action}:${event.action === 'seekTo' ? Math.round(resolvedSeekSec) : ''}`;
    const now = Date.now();
    if (sig === lastActionSig && now - lastActionAt < 140) {
      return;
    }
    lastActionSig = sig;
    lastActionAt = now;

    switch (event.action) {
      case 'play':
        markUserToggleAction(true);
        handlers.onPlay();
        break;
      case 'pause':
        markUserToggleAction(false);
        handlers.onPause();
        break;
      case 'next':
        handlers.onNext();
        break;
      case 'prev':
        handlers.onPrev();
        break;
      case 'seekTo':
        handlers.onSeekTo(resolvedSeekSec);
        break;
      case 'stop':
        if (handlers.onStop) {
          handlers.onStop();
        } else {
          handlers.onPause();
        }
        break;
      case 'ended':
        handlers.onEnded?.();
        break;
      case 'nativeTrackAdvanced':
        dispatchNativeTrackAdvanced();
        break;
    }
  };

  void MusicPlayback.addListener('nativeTrackAdvanced', (advEvent) => {
    dispatchNativeTrackAdvanced(advEvent);
  })
    .then((listenerHandle) => {
      if (disposed) {
        void listenerHandle.remove().catch(() => {});
      } else {
        advancedHandle = listenerHandle;
      }
    })
    .catch(() => {});

  void MusicPlayback.addListener('remoteControlAction', dispatchAction)
    .then((listenerHandle) => {
      if (disposed) {
        void listenerHandle.remove().catch(() => {});
      } else {
        remoteHandle = listenerHandle;
      }
    })
    .catch(() => {});

  void SoundwayBackground.addListener('mediaAction', dispatchAction)
    .then((listenerHandle) => {
      if (disposed) {
        void listenerHandle.remove().catch(() => {});
      } else {
        bgHandle = listenerHandle;
      }
    })
    .catch(() => {});

  return () => {
    disposed = true;
    if (advancedHandle) {
      void advancedHandle.remove().catch(() => {});
      advancedHandle = null;
    }
    if (remoteHandle) {
      void remoteHandle.remove().catch(() => {});
      remoteHandle = null;
    }
    if (bgHandle) {
      void bgHandle.remove().catch(() => {});
      bgHandle = null;
    }
  };
}

export function registerNativeFreshStreamRequestListener(
  onRequest: (event: NativeRequestFreshStreamEvent) => void
): () => void {
  if (!isNativeAndroidPlatform()) return () => {};
  let disposed = false;
  let handle: PluginListenerHandle | null = null;
  void MusicPlayback.addListener('requestFreshStream', (event) => {
    if (!disposed && event) {
      onRequest(event);
    }
  })
    .then((listenerHandle) => {
      if (disposed) {
        void listenerHandle.remove().catch(() => {});
      } else {
        handle = listenerHandle;
      }
    })
    .catch(() => {});

  return () => {
    disposed = true;
    if (handle) {
      void handle.remove().catch(() => {});
      handle = null;
    }
  };
}

export function registerNativeTrackChangedListener(
  onChanged: (event: NativeTrackChangedEvent) => void
): () => void {
  if (isNativeAndroidPlatform()) {
    ensureNativeListenerAttached();
  }
  trackChangedSubscribers.add(onChanged);
  return () => {
    trackChangedSubscribers.delete(onChanged);
  };
}

export function registerNativeQueueRefillRequestListener(
  onRefill: (event: NativeQueueRefillEvent) => void
): () => void {
  if (isNativeAndroidPlatform()) {
    ensureNativeListenerAttached();
  }
  queueRefillSubscribers.add(onRefill);
  return () => {
    queueRefillSubscribers.delete(onRefill);
  };
}

export function registerNativeScreenStateListener(
  onScreenChange: (event: NativeScreenStateEvent) => void
): () => void {
  if (!isNativeAndroidPlatform()) return () => {};
  let disposed = false;
  let handle: PluginListenerHandle | null = null;
  void MusicPlayback.addListener('screenStateChanged', (event) => {
    if (!disposed && event && typeof event.isScreenOn === 'boolean') {
      onScreenChange(event);
    }
  })
    .then((listenerHandle) => {
      if (disposed) {
        void listenerHandle.remove().catch(() => {});
      } else {
        handle = listenerHandle;
      }
    })
    .catch(() => {});

  return () => {
    disposed = true;
    if (handle) {
      void handle.remove().catch(() => {});
      handle = null;
    }
  };
}

export async function hotSwapNativeActiveTrackStream(options: {
  track: Track;
  url: string;
  backupUrls?: string[];
  headers?: Record<string, string>;
  headersByUrl?: Record<string, Record<string, string>>;
  resumePositionMs?: number;
  durationSec?: number;
  playSessionId?: number;
}): Promise<boolean> {
  if (!isNativeAndroidPlatform()) return false;
  ensureNativeListenerAttached();

  const candidateList: string[] = [];
  for (const u of [options.url, ...(options.backupUrls || [])]) {
    if (isAudiblePlaybackUrl(u) && !isHlsStreamUrl(u) && !candidateList.includes(u)) {
      candidateList.push(u);
    }
  }
  const primaryUrl = sanitizeBridgeUrl(candidateList[0]);
  if (!primaryUrl) return false;

  const mySeq = ++bridgeSessionSeq;
  const resolvedSessionId =
    typeof options.playSessionId === 'number' && options.playSessionId > 0
      ? options.playSessionId
      : sessionPlaySessionId > 0
      ? sessionPlaySessionId
      : mySeq;
  sessionPlaySessionId = resolvedSessionId;
  activeSessionId = resolvedSessionId;
  awaitingNewTrackSession = false;

  clearFailoverWatchdog();
  stopFallbackHtmlAudio(0);

  activeEngine = 'native';
  lockedEngine = 'native';
  nativeConfirmedPlaying = false;
  nativeLoadingClearedForSession = false;
  freshReResolveAttempted = true;
  hasSyncedTrackInSession = true;
  markUserToggleAction(true);

  const resumePosMs = Math.max(0, sanitizeBridgeInt(options.resumePositionMs, 0));
  const durSec =
    typeof options.durationSec === 'number' && options.durationSec > 1
      ? options.durationSec
      : options.track.officialDuration || options.track.duration || sessionDurationSec || 0;

  sessionTrack = options.track;
  sessionDurationSec = durSec;
  sessionPositionSec = resumePosMs / 1000;
  nativeBaselinePosMs = resumePosMs;
  sessionDefaultHeaders = sanitizeBridgeHeaders(options.headers);
  sessionHeadersByUrl = options.headersByUrl || {};
  candidateUrls = candidateList;
  candidateIndex = 0;

  stampLocalMonotonicClock(resumePosMs, true, sessionPlaybackSpeed, true);

  const cleanHeaders = sanitizeBridgeHeaders(
    sessionHeadersByUrl[primaryUrl] || sessionDefaultHeaders
  );
  const targetUserAgent = sanitizeBridgeText(
    cleanHeaders?.['User-Agent'] || cleanHeaders?.['user-agent'],
    '',
    512
  );
  const backupUrls = candidateList
    .slice(1)
    .map((u) => sanitizeBridgeUrl(u))
    .filter((u) => Boolean(u) && u !== primaryUrl);

  const trackDna = resolveBridgeTrackDna(options.track);
  try {
    await MusicPlayback.play({
      trackId: sanitizeBridgeText(options.track.id, '', 200),
      url: primaryUrl,
      backupUrls,
      ...(cleanHeaders ? { headers: cleanHeaders } : {}),
      ...(targetUserAgent ? { userAgent: targetUserAgent } : {}),
      title: sanitizeBridgeText(options.track.title, 'Soundway', 200),
      artist: sanitizeBridgeText(options.track.artist, 'Pemutar Musik', 200),
      album: sanitizeBridgeText(options.track.album, 'Soundway', 200),
      artworkUrl: sanitizeBridgeArtworkUrl(options.track.artworkUrl),
      languageBucket: trackDna.languageBucket,
      subRegion: trackDna.subRegion,
      subGenre: trackDna.subGenre,
      formatMode: trackDna.formatMode,
      positionMs: resumePosMs,
      durationMs: sanitizeBridgeInt(durSec * 1000, 0),
      durationSec: durSec,
      playbackSpeed: sanitizeBridgeSpeed(sessionPlaybackSpeed),
      volume: sanitizeBridgeVolume(sessionVolume),
      playSessionId: sanitizeBridgeInt(resolvedSessionId, 0),
      sessionId: sanitizeBridgeInt(resolvedSessionId, 0),
      requestId: sanitizeBridgeInt(activeClientRequestId, 0),
      clientRequestId: sanitizeBridgeInt(activeClientRequestId, 0),
      nextTrackId: sanitizeBridgeText(sessionNextMeta.trackId, '', 200),
      nextTitle: sanitizeBridgeText(sessionNextMeta.title, '', 200),
      nextArtist: sanitizeBridgeText(sessionNextMeta.artist, '', 200),
      nextAlbum: sanitizeBridgeText(sessionNextMeta.album, 'Soundway', 200),
      nextArtworkUrl: sanitizeBridgeArtworkUrl(sessionNextMeta.artworkUrl),
      nextStreamUrl: sanitizeBridgeUrl(sessionNextMeta.streamUrl),
      nextDurationMs: sanitizeBridgeInt(sessionNextMeta.durationMs, 0),
      nextLanguageBucket: sessionNextMeta.languageBucket,
      nextSubRegion: sessionNextMeta.subRegion,
      nextSubGenre: sessionNextMeta.subGenre,
      nextFormatMode: sessionNextMeta.formatMode,
      source: 'js_bridge',
      ...(sessionNextMeta.headers ? { nextHeaders: sessionNextMeta.headers } : {}),
    });
    return true;
  } catch {
    return false;
  }
}

let cachedMeteredNetwork = false;
let meteredCheckAt = 0;

export function isMeteredNetworkCached(): boolean {
  return cachedMeteredNetwork;
}

export async function refreshMeteredNetworkStatus(force = false): Promise<boolean> {
  const now = Date.now();
  if (!force && meteredCheckAt > 0 && now - meteredCheckAt < 15_000) {
    return cachedMeteredNetwork;
  }
  meteredCheckAt = now;
  try {
    if (isNativeAndroidPlatform()) {
      const res = await MusicPlayback.isMeteredNetwork();
      cachedMeteredNetwork = Boolean(res?.metered);
    } else if (typeof navigator !== 'undefined') {
      const nav = navigator as Navigator & {
        connection?: { saveData?: boolean; type?: string; effectiveType?: string };
      };
      const conn = nav.connection;
      cachedMeteredNetwork = Boolean(
        conn?.saveData ||
          conn?.type === 'cellular' ||
          conn?.effectiveType === '2g' ||
          conn?.effectiveType === '3g'
      );
    }
  } catch {
    // retain previous metered hint
  }
  setMeteredNetworkHint(cachedMeteredNetwork);
  return cachedMeteredNetwork;
}

export async function getBatteryOptimizationStatus(): Promise<{ ignoring: boolean }> {
  if (!isNativeAndroidPlatform()) {
    return { ignoring: true };
  }
  try {
    const res = await MusicPlayback.isIgnoringBatteryOptimizations?.();
    return { ignoring: Boolean(res?.ignoring) };
  } catch {
    return { ignoring: false };
  }
}

export async function openBatteryOptimizationSettings(): Promise<{
  opened: boolean;
  ignoring: boolean;
}> {
  if (!isNativeAndroidPlatform()) {
    return { opened: false, ignoring: true };
  }
  try {
    const res = await MusicPlayback.openBatteryOptimizationSettings?.();
    return {
      opened: Boolean(res?.opened),
      ignoring: Boolean(res?.ignoring),
    };
  } catch {
    return { opened: false, ignoring: false };
  }
}

if (typeof window !== 'undefined') {
  void refreshMeteredNetworkStatus(true);
  window.addEventListener('online', () => {
    void refreshMeteredNetworkStatus(true);
  });
}

