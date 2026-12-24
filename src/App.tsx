import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Headphones, Home, Library, Search } from 'lucide-react';
import { STARTER_TRACKS_BY_MOOD } from './data/starterTracks';
import { APP_VERSION } from './version';
import { soundclubEngine, type EngineSnapshot } from './audio/soundclubEngine';
import { useAudioOutputDevice } from './hooks/useAudioOutputDevice';
import {
  appendRecommendationsToQueueTail,
  ARTWORK_CACHE_STORAGE_KEY,
  buildPersonalizedHomeShelves,
  deduplicateTracksByTitle,
  evictCatalogStreamCacheUrl,
  fetchExploreEraOrGenre,
  fetchLiveHomeSnapshot,
  fetchPersonalizedRecommendations,
  fetchSmartAutoDjExpansion,
  filterUnplayedTracks,
  getCachedPlayableTrack,
  HOME_SNAPSHOT_STORAGE_KEY,
  isBlacklistedForViralHome,
  isCleanQualityTrack,
  LATIN_CATALOG_VERSION_KEY,
  LIVE_HOME_FOREGROUND_STALE_MS,
  LIVE_HOME_INTERVAL_MS,
  LIVE_HOME_REFRESH_COOLDOWN_MS,
  LIVE_HOME_RESUME_STALE_MS,
  LIVE_HOME_STORAGE_KEY,
  normalizeTitleDedupeKey,
  prewarmNextTrackMetadataOnly,
  prewarmTopCoverArt,
  purgeLegacyStreamCaches,
  purgeStaleSearchCatalogCaches,
  readHomeSnapshotFromStorage,
  readLiveHomeSnapshot,
  resolveFreshBackupStreams,
  resolveNextQueueStep,
  resolvePrevQueueStep,
  resolveTrackPlayable,
  saveHomeSnapshotToStorage,
  searchAllCatalogs,
  toNotificationThumbnailUrl,
  validateHomeFeedHealth,
  VIRAL_DATA_VERSION_STORAGE_KEY,
  withGuaranteedTrackArtworks,
  type HomeEraId,
  type LiveHomeSnapshot,
  type PersonalizedHomeShelves,
} from './services/musicCatalog';
import {
  preconnectPrimaryAudioOrigins,
  prewarmStreamMetadataBatch,
} from './services/audioResolver';
import { registerPriorityLoadingGuard } from './utils/pointerPrewarm';
import {
  areTracksSameSong,
  buildCohesiveSmartQueue,
  buildTrackFingerprints,
  classifyTrackDNA,
  countCohesiveUnplayedTracks,
  extractCoreTitle,
  fetchCohesiveSmartNextCandidates,
  flushDiscoveryStateForBucketPivot,
  getDiscoveryReservePool,
  getSessionPlayedKeySnapshot,
  getUpcomingLookaheadTracks,
  isHitQualityRadioTrack,
  isTrackInSessionCooldown,
  isTrackSessionBanned,
  loadPlayHistoryStack,
  normalizeArtistKey,
  PLAY_HISTORY_STORAGE_KEY,
  pickSmartNextTrack,
  popPlayHistoryTrack,
  pushPlayHistoryTrack,
  recordSessionEngagement,
  recordSessionPlayedTrack,
  recordSessionSkipPenalty,
  resetSessionVibe,
  savePlayHistoryStack,
  scoreSmartNextCandidateDetailed,
  selectNextRadioSeedTrack,
} from './services/smartQueueService';
import {
  readTasteProfile,
  recordTastePartialListen,
  recordTasteTrackCompletion,
  recordTasteTrackEarlySkip,
  recordTasteTrackLike,
  recordTasteTrackStart,
  flushRecentPlayedHistoryWrites,
  flushTasteProfileWrites,
  scoreCandidateTaste,
  TASTE_PROFILE_STORAGE_KEY,
  type TasteProfileState,
} from './services/tasteProfileService';
import {
  detectChorusTimestampSec,
  evaluateLyricsTimeline,
  extractLyricBoundaryTimes,
  fetchTrackLyrics,
  getCachedLyrics,
  type SyncedLyricLine,
} from './services/lyricsService';
import {
  getRelatedGenreArtistsAndQueries,
  getTopPreferencesSummary,
  readUserTasteProfile,
  recordTrackCompletionOrLike,
  recordTrackQuickSkip,
  type UserTasteProfile,
} from './services/preferences';
import {
  isDocumentPipSupported,
  registerMediaSessionHandlers,
  syncMediaSessionMetadata,
  syncMediaSessionPlaybackState,
  syncMediaSessionPosition,
  type DocumentPipWindowApi,
} from './services/mediaSessionService';
import {
  canDrawOverlayPermission,
  cancelPendingNativeLoad,
  computeFreshExtrapolatedPositionMs,
  getActiveTrackState,
  getDynamicIslandStatus,
  getLastAdvancePerfMs,
  getNativeIslandCapability,
  hotSwapNativeActiveTrackStream,
  isNativeAndroidPlatform,
  markDynamicIslandPromptShown,
  markNativeTransitionDirection,
  markUserToggleAction,
  moveNativeAppToBackground,
  openOverlayPermissionSettings,
  publishPlaybackProgress,
  refreshMeteredNetworkStatus,
  registerAuthoritativePositionProvider,
  registerNativeAppActiveListener,
  registerNativeFreshStreamRequestListener,
  registerNativeMediaActionHandlers,
  registerNativePlaybackStateListener,
  registerNativeQueueRefillRequestListener,
  registerNativeScreenStateListener,
  registerNativeTrackChangedListener,
  setDynamicIslandEnabled,
  setNativePlaybackSpeed,
  setNextTrack,
  setUpNextQueue,
  stampLocalMonotonicClock,
  stopNativePlaybackImmediateForSwitch,
  stopNativePlaybackService,
  syncNativeCapsuleMode,
  syncNativeHistoryStack,
  syncNativeIslandOffsetY,
  syncNativeLyricLine,
  syncNativePlaybackState,
  updateNativeMetadata,
  type DynamicIslandStatus,
  type NativeIslandCapability,
  type NativeQueueRefillEvent,
  type NativeRequestFreshStreamEvent,
  type NativeTakeoverSnapshot,
  type NativeTrackAdvancedEvent,
  type NativeTrackChangedEvent,
  type NativeUpNextQueueItem,
} from './services/nativePlaybackBridge';
import {
  abortAllBackgroundNetworkRequests,
  DEFAULT_STREAM_MAX_AGE_MS,
  evictStreamCacheUrl,
  inferAudioProviderFromUrl,
  isAppIdlePaused,
  isResolvedStreamStale,
  isVerifiedFullLengthVocalTrack,
  optimizeArtworkUrl,
  purgeLegacyAudioResolverCaches,
  resolveAudioStream,
  setAppPlaybackNetworkState,
} from './services/audioResolver';
import {
  classifyPlaybackErrorCode,
  startSafetyWatchdogTimers,
  type PlaybackErrorState,
  type SafetyWatchdogHandle,
} from './utils/playbackStatus';
import type {
  ActiveTab,
  CapsuleCornerPosition,
  CapsuleDisplayMode,
  LyricsTextSize,
  MoodCategory,
  Playlist,
  RepeatMode,
  SleepTimerPreset,
  SoundEffectMode,
  Track,
} from './types/music';
import {
  CAPSULE_CORNER_STORAGE_KEY,
  CAPSULE_MODE_STORAGE_KEY,
  CAPSULE_OFFSET_Y_STORAGE_KEY,
  detectSystemCapsuleCapability,
  persistCapsuleCorner,
  persistCapsuleMode,
  persistCapsuleOffsetY,
  readStoredCapsuleCorner,
  readStoredCapsuleMode,
  readStoredCapsuleOffsetY,
  resolveEffectiveCapsuleMode,
} from './utils/capsuleDisplay';
import {
  addSearchHistoryItem,
  addTrackToPlaylist,
  computeSleepTimerVolumeFactor,
  createPlaylistEntry,
  deduplicateTracks,
  deletePlaylistById,
  mergePlaylists,
  removeSearchHistoryItem,
  removeTrackFromPlaylist,
  renamePlaylistById,
  sortTracksForAutoDjMix,
} from './utils/musicHelpers';
import { ErrorBoundary } from './components/ErrorBoundary';
import { DynamicIsland } from './components/DynamicIsland';
import { HomeView } from './components/HomeView';
import { SearchView } from './components/SearchView';
import { LibraryView } from './components/LibraryView';
import { MiniPlayer } from './components/MiniPlayer';
import { FullPlayer } from './components/FullPlayer';
import { AmbientMeshGlow } from './components/AmbientMeshGlow';
import { applyRootAccentTokens, useAdaptiveGlowColor } from './components/TrackArtwork';
import {
  SPLASH_SEEN_SESSION_KEY,
  StudioSplashScreen,
  shouldShowStudioSplashThisSession,
} from './components/StudioSplashScreen';
import { checkAppUpdate, type AppReleaseInfo } from './services/appUpdateService';

const EffectsModal = lazy(() =>
  import('./components/EffectsModal').then((m) => ({ default: m.EffectsModal }))
);

const AddToPlaylistModal = lazy(() =>
  import('./components/AddToPlaylistModal').then((m) => ({ default: m.AddToPlaylistModal }))
);
const PlayerSettingsSheet = lazy(() =>
  import('./components/PlayerSettingsSheet').then((m) => ({ default: m.PlayerSettingsSheet }))
);
const ReleaseUpdateSheet = lazy(() =>
  import('./components/ReleaseUpdateSheet').then((m) => ({ default: m.ReleaseUpdateSheet }))
);

const STORAGE_PLAYLISTS_KEY = 'soundway_playlists_v1';
const STORAGE_HISTORY_KEY = 'soundway_search_history_v1';
const STORAGE_LIKED_KEY = 'soundway_liked_v1';
const STORAGE_TASTE_KEY = 'soundway_user_taste';
const STORAGE_REPEAT_KEY = 'soundway_repeat_mode_v1';
const STORAGE_LYRICS_SIZE_KEY = 'soundway_lyrics_size_v1';
const STORAGE_VOLUME_KEY = 'soundway_volume';
const STORAGE_LAST_PLAYBACK_KEY = 'soundway_last_playback_v1';
const LAST_PLAYBACK_TTL_MS = 3 * 24 * 60 * 60 * 1000;
const DEFAULT_MASTER_VOLUME = 0.8;

interface StoredLastPlayback {
  track: Track;
  positionSec: number;
  durationSec: number;
  effect: SoundEffectMode;
  queue: Track[];
  queueIndex: number;
  isCustomPlaylist: boolean;
  savedAt: number;
}

function sanitizeTrackForStorage(track: Track): Track {
  const {
    streamUrl: _su,
    fallbackUrls: _fu,
    streamHeaders: _sh,
    headersByUrl: _hbu,
    candidateVideoIds: _cvi,
    ...rest
  } = track as Track & {
    streamUrl?: string;
    fallbackUrls?: string[];
    streamHeaders?: Record<string, string>;
    headersByUrl?: Record<string, Record<string, string>>;
    candidateVideoIds?: string[];
  };
  return rest as Track;
}

function readStoredLastPlayback(): StoredLastPlayback | null {
  try {
    const raw = localStorage.getItem(STORAGE_LAST_PLAYBACK_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredLastPlayback>;
    if (
      !parsed ||
      !parsed.track ||
      typeof parsed.track.id !== 'string' ||
      !parsed.track.id.trim() ||
      typeof parsed.track.title !== 'string' ||
      !parsed.track.title.trim() ||
      typeof parsed.savedAt !== 'number' ||
      !Number.isFinite(parsed.savedAt)
    ) {
      localStorage.removeItem(STORAGE_LAST_PLAYBACK_KEY);
      return null;
    }
    if (Date.now() - parsed.savedAt > LAST_PLAYBACK_TTL_MS) {
      localStorage.removeItem(STORAGE_LAST_PLAYBACK_KEY);
      return null;
    }
    const rawDur =
      typeof parsed.durationSec === 'number' &&
      Number.isFinite(parsed.durationSec) &&
      parsed.durationSec > 0
        ? parsed.durationSec
        : parsed.track.officialDuration || parsed.track.duration || 0;
    const rawPos =
      typeof parsed.positionSec === 'number' &&
      Number.isFinite(parsed.positionSec) &&
      parsed.positionSec > 0
        ? parsed.positionSec
        : 0;
    const clampedPos =
      rawDur > 5 && rawPos >= rawDur - 2 ? 0 : rawDur > 0 ? Math.min(rawPos, rawDur) : rawPos;
    const validEffect: SoundEffectMode =
      parsed.effect === 'sped_up' ||
      parsed.effect === 'slowed_reverb' ||
      parsed.effect === 'bass_boost'
        ? parsed.effect
        : 'original';
    const rawQueue = Array.isArray(parsed.queue)
      ? parsed.queue.filter(
          (t): t is Track =>
            Boolean(t && typeof t.id === 'string' && t.id.trim() && typeof t.title === 'string')
        )
      : [];
    const safeQueue = rawQueue.length > 0 ? rawQueue : [parsed.track];
    const safeIdx =
      typeof parsed.queueIndex === 'number' &&
      parsed.queueIndex >= 0 &&
      parsed.queueIndex < safeQueue.length
        ? parsed.queueIndex
        : Math.max(
            0,
            safeQueue.findIndex((t) => t.id === parsed.track!.id)
          );
    return {
      track: parsed.track,
      positionSec: clampedPos,
      durationSec: rawDur,
      effect: validEffect,
      queue: safeQueue,
      queueIndex: safeIdx,
      isCustomPlaylist: Boolean(parsed.isCustomPlaylist),
      savedAt: parsed.savedAt,
    };
  } catch {
    return null;
  }
}

function writeStoredLastPlayback(payload: StoredLastPlayback): void {
  try {
    const idx = Math.max(0, payload.queueIndex);
    const sliceStart = Math.max(0, idx - 5);
    const slicedQueue = payload.queue
      .slice(sliceStart, sliceStart + 30)
      .map(sanitizeTrackForStorage);
    const adjustedIdx = Math.max(0, Math.min(slicedQueue.length - 1, idx - sliceStart));
    const safeDuration =
      Number.isFinite(payload.durationSec) && payload.durationSec > 0 ? payload.durationSec : 0;
    const rawPos =
      Number.isFinite(payload.positionSec) && payload.positionSec > 0 ? payload.positionSec : 0;
    const clampedPos =
      safeDuration > 5 && rawPos >= safeDuration - 2
        ? 0
        : safeDuration > 0
        ? Math.min(rawPos, safeDuration)
        : rawPos;
    const compact: StoredLastPlayback = {
      track: sanitizeTrackForStorage(payload.track),
      positionSec: clampedPos,
      durationSec: safeDuration,
      effect: payload.effect,
      queue: slicedQueue.length > 0 ? slicedQueue : [sanitizeTrackForStorage(payload.track)],
      queueIndex: slicedQueue.length > 0 ? adjustedIdx : 0,
      isCustomPlaylist: Boolean(payload.isCustomPlaylist),
      savedAt: Date.now(),
    };
    localStorage.setItem(STORAGE_LAST_PLAYBACK_KEY, JSON.stringify(compact));
  } catch {
    // ignore storage quota errors
  }
}

const LEGACY_USER_KEY_MIGRATIONS: Array<[string, string]> = [
  ['soundclub_playlists_v1', STORAGE_PLAYLISTS_KEY],
  ['soundclub_search_history_v1', STORAGE_HISTORY_KEY],
  ['soundclub_liked_v1', STORAGE_LIKED_KEY],
  ['soundclub_user_taste_profile_v1', STORAGE_TASTE_KEY],
  ['soundway_user_taste_profile_v1', STORAGE_TASTE_KEY],
  ['soundclub_repeat_mode_v1', STORAGE_REPEAT_KEY],
  ['soundclub_lyrics_size_v1', STORAGE_LYRICS_SIZE_KEY],
  ['soundclub_lyrics_tr_enabled', 'soundway_lyrics_tr_enabled'],
  ['soundclub_lyrics_tr_v1', 'soundway_lyrics_tr_v1'],
  ['soundclub_8d_enabled', 'soundway_8d_enabled'],
  ['soundclub_master_volume', STORAGE_VOLUME_KEY],
  ['soundway_master_volume', STORAGE_VOLUME_KEY],
  ['soundclub_night_comfort', 'soundway_night_comfort'],
  ['soundclub_auto_skip', 'soundway_auto_skip'],
];

function readWithLegacyFallback(newKey: string, legacyKey: string): string | null {
  try {
    const current = localStorage.getItem(newKey);
    if (current !== null) return current;
    const legacy = localStorage.getItem(legacyKey);
    if (legacy !== null) {
      try {
        localStorage.setItem(newKey, legacy);
      } catch {
        // ignore quota errors during legacy key migration
      }
      return legacy;
    }
  } catch {
    return null;
  }
  return null;
}

function readStoredMasterVolume(): number {
  try {
    const raw =
      readWithLegacyFallback(STORAGE_VOLUME_KEY, 'soundway_master_volume') ??
      readWithLegacyFallback(STORAGE_VOLUME_KEY, 'soundclub_master_volume');
    if (raw !== null) {
      const parsed = Number(raw);
      if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 1) return parsed;
    }
  } catch {
    // ignore
  }
  return DEFAULT_MASTER_VOLUME;
}

function readStoredRepeatMode(): RepeatMode {
  try {
    const raw = readWithLegacyFallback(STORAGE_REPEAT_KEY, 'soundclub_repeat_mode_v1');
    if (raw === 'off' || raw === 'all' || raw === 'one') return raw;
  } catch {
    // ignore
  }
  return 'off';
}

function readStoredLyricsSize(): LyricsTextSize {
  try {
    const raw = readWithLegacyFallback(STORAGE_LYRICS_SIZE_KEY, 'soundclub_lyrics_size_v1');
    if (raw === 'small' || raw === 'medium' || raw === 'large') return raw;
  } catch {
    // ignore
  }
  return 'medium';
}

function isLegacyOrBlockedTrack(track: unknown): boolean {
  if (!track || typeof track !== 'object') return true;
  const t = track as Partial<Track>;
  if (!t.id || !t.title) return true;
  if ((t.source as string) === 'audius' || String(t.id).startsWith('audius_')) return true;
  if (t.source !== 'local' && !isCleanQualityTrack(t as Track)) return true;
  return false;
}

function readStoredPlaylists(): Playlist[] {
  try {
    const raw = readWithLegacyFallback(STORAGE_PLAYLISTS_KEY, 'soundclub_playlists_v1');
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((pl: Playlist) => ({
      ...pl,
      tracks: Array.isArray(pl.tracks)
        ? pl.tracks.filter((item) => !isLegacyOrBlockedTrack(item?.track))
        : [],
    }));
  } catch {
    return [];
  }
}

function readStoredHistory(): string[] {
  try {
    const raw = readWithLegacyFallback(STORAGE_HISTORY_KEY, 'soundclub_search_history_v1');
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function readStoredLiked(): Track[] {
  try {
    const raw = readWithLegacyFallback(STORAGE_LIKED_KEY, 'soundclub_liked_v1');
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((t) => !isLegacyOrBlockedTrack(t))
      : [];
  } catch {
    return [];
  }
}

const CURATED_TOP_HITS: Track[] = withGuaranteedTrackArtworks(
  deduplicateTracksByTitle([
    ...(STARTER_TRACKS_BY_MOOD['Viral TikTok'] || []),
    ...(STARTER_TRACKS_BY_MOOD['Senang'] || []),
    ...(STARTER_TRACKS_BY_MOOD['Bersantai'] || []),
    ...(STARTER_TRACKS_BY_MOOD['Jedag-Jedug'] || []),
  ]).slice(0, 10)
);

const INITIAL_HOME_SNAPSHOT = readHomeSnapshotFromStorage();
const INITIAL_LIVE_HOME_SNAPSHOT = readLiveHomeSnapshot();

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('beranda');
  const [selectedMood, setSelectedMood] = useState<MoodCategory>(
    () => INITIAL_HOME_SNAPSHOT?.selectedMood || 'Viral TikTok'
  );
  const selectedMoodRef = useRef<MoodCategory>(selectedMood);
  useEffect(() => {
    selectedMoodRef.current = selectedMood;
  }, [selectedMood]);

  const liveHomeSnapshotRef = useRef<LiveHomeSnapshot | null>(INITIAL_LIVE_HOME_SNAPSHOT);
  const lastLiveHomeSigRef = useRef<string>(INITIAL_LIVE_HOME_SNAPSHOT?.chartSignature || '');
  const lastManualHomeRefreshAtRef = useRef<number>(0);

  const [homeTracks, setHomeTracks] = useState<Track[]>(() => {
    const moodKey = INITIAL_HOME_SNAPSHOT?.selectedMood || 'Viral TikTok';
    const liveMood = INITIAL_LIVE_HOME_SNAPSHOT?.moodTracks?.[moodKey];
    if (liveMood && liveMood.length > 0) {
      return liveMood;
    }
    const cleanSnapshotHome = (INITIAL_HOME_SNAPSHOT?.homeTracks || []).filter(
      (t) => !isBlacklistedForViralHome(t, moodKey)
    );
    if (
      cleanSnapshotHome.length >= 15 &&
      (moodKey !== 'Viral TikTok' || validateHomeFeedHealth({ viralTracks: cleanSnapshotHome }))
    ) {
      return cleanSnapshotHome;
    }
    return withGuaranteedTrackArtworks(
      STARTER_TRACKS_BY_MOOD[moodKey] || STARTER_TRACKS_BY_MOOD['Viral TikTok'] || []
    );
  });
  const [isHomeLoading] = useState(false);
  const [isRefreshingHome, setIsRefreshingHome] = useState(false);

  const [youtubeTrendingTracks, setYoutubeTrendingTracks] = useState<Track[]>(() =>
    INITIAL_LIVE_HOME_SNAPSHOT?.youtubeTrending &&
    INITIAL_LIVE_HOME_SNAPSHOT.youtubeTrending.length > 0
      ? INITIAL_LIVE_HOME_SNAPSHOT.youtubeTrending
      : withGuaranteedTrackArtworks(STARTER_TRACKS_BY_MOOD['Viral TikTok'] || [])
  );
  const [crossPlatformHitTracks, setCrossPlatformHitTracks] = useState<Track[]>(() =>
    INITIAL_LIVE_HOME_SNAPSHOT?.crossPlatformHits &&
    INITIAL_LIVE_HOME_SNAPSHOT.crossPlatformHits.length > 0
      ? INITIAL_LIVE_HOME_SNAPSHOT.crossPlatformHits
      : CURATED_TOP_HITS
  );

  const [userTaste, setUserTaste] = useState<UserTasteProfile>(() => readUserTasteProfile());
  const userTasteRef = useRef<UserTasteProfile>(userTaste);
  useEffect(() => {
    userTasteRef.current = userTaste;
  }, [userTaste]);

  const [tasteProfile, setTasteProfile] = useState<TasteProfileState>(() => readTasteProfile());
  const tasteProfileRef = useRef<TasteProfileState>(tasteProfile);
  useEffect(() => {
    tasteProfileRef.current = tasteProfile;
  }, [tasteProfile]);

  const [personalizedTracks, setPersonalizedTracks] = useState<Track[]>(
    () => INITIAL_HOME_SNAPSHOT?.personalizedTracks || []
  );
  const [isPersonalizedLoading, setIsPersonalizedLoading] = useState(false);

  const [selectedEra, setSelectedEra] = useState<HomeEraId>(
    () => INITIAL_HOME_SNAPSHOT?.selectedEra || 'terkini_2026'
  );
  const [eraTracks, setEraTracks] = useState<Track[]>(
    () => INITIAL_HOME_SNAPSHOT?.eraTracks || []
  );
  const [isEraLoading, setIsEraLoading] = useState(false);

  const [initialLastPlayback] = useState<StoredLastPlayback | null>(() => readStoredLastPlayback());
  const restoredSessionTrackIdRef = useRef<string | null>(initialLastPlayback?.track.id || null);
  const pendingResumeSeekRef = useRef<{
    trackId: string;
    sec: number;
    expiresAt: number;
  } | null>(null);
  const preserveQueueOnRestoreRef = useRef(false);
  const lastPlaybackPersistAtRef = useRef(0);

  const [queue, setQueue] = useState<Track[]>(() => initialLastPlayback?.queue || []);
  const queueRef = useRef<Track[]>(initialLastPlayback?.queue || []);
  const currentQueueIndexRef = useRef<number>(initialLastPlayback?.queueIndex ?? 0);
  const queueContextIdRef = useRef<number>(0);
  const queueTopUpInFlightRef = useRef<{ contextId: number; promise: Promise<void> } | null>(null);

  const syncQueue = useCallback((nextQueue: Track[]) => {
    queueRef.current = nextQueue;
    setQueue(nextQueue);
  }, []);

  const [currentTrack, setCurrentTrack] = useState<Track | null>(
    () => initialLastPlayback?.track || null
  );
  const currentTrackRef = useRef<Track | null>(initialLastPlayback?.track || null);
  useEffect(() => {
    currentTrackRef.current = currentTrack;
  }, [currentTrack]);

  // Keep refs of Home/Viral/CrossPlatform/Personalized pools for synchronous Smart Auto-DJ enrichment
  const homeTracksRef = useRef<Track[]>(homeTracks);
  const viralTracksRef = useRef<Track[]>(youtubeTrendingTracks);
  const personalizedTracksRef = useRef<Track[]>(personalizedTracks);
  useEffect(() => {
    homeTracksRef.current = homeTracks;
  }, [homeTracks]);
  useEffect(() => {
    viralTracksRef.current = deduplicateTracks([
      ...youtubeTrendingTracks,
      ...crossPlatformHitTracks,
    ]);
  }, [youtubeTrendingTracks, crossPlatformHitTracks]);
  useEffect(() => {
    personalizedTracksRef.current = personalizedTracks;
  }, [personalizedTracks]);

  const queueIsCustomPlaylistRef = useRef(Boolean(initialLastPlayback?.isCustomPlaylist));
  const historyStackRef = useRef<Track[]>(loadPlayHistoryStack());
  const persistAndSyncPlayHistory = useCallback((stack: Track[]) => {
    savePlayHistoryStack(stack);
    syncNativeHistoryStack(stack);
  }, []);
  const upNextReturnStackRef = useRef<Track[]>([]);
  const lastPrevTapAtRef = useRef<number>(0);
  const seekGuardRef = useRef<{ targetSec: number; expiresAt: number } | null>(null);
  const playedTrackIdsRef = useRef<Set<string>>(new Set());
  const playedNormalizedTitlesRef = useRef<Set<string>>(new Set());
  const recentTrackIdsRef = useRef<string[]>([]);
  const recentCoreTitlesRef = useRef<string[]>([]);
  const recentArtistHistoryRef = useRef<string[]>([]);
  const pushRecentTrackId = useCallback((trackId: string, title?: string, artist?: string) => {
    if (trackId) {
      recentTrackIdsRef.current = [
        ...recentTrackIdsRef.current.filter((id) => id !== trackId),
        trackId,
      ].slice(-250);
    }
    if (title) {
      const core = extractCoreTitle(title);
      if (core) {
        recentCoreTitlesRef.current = [
          ...recentCoreTitlesRef.current.filter((t) => t !== core),
          core,
        ].slice(-250);
      }
    }
    if (artist) {
      const artistKey = normalizeArtistKey(artist);
      if (artistKey) {
        recentArtistHistoryRef.current = [
          ...recentArtistHistoryRef.current,
          artistKey,
        ].slice(-12);
      }
    }
  }, []);
  const playSessionRef = useRef<{
    trackId: string;
    maxSec: number;
    duration: number;
    started: boolean;
    completed65: boolean;
    completed75: boolean;
    credited: boolean;
    penalized: boolean;
    earlySkipPenalized: boolean;
    ready: boolean;
  }>({
    trackId: '',
    maxSec: 0,
    duration: 0,
    started: false,
    completed65: false,
    completed75: false,
    credited: false,
    penalized: false,
    earlySkipPenalized: false,
    ready: false,
  });

  // Migrate user data to soundway_ keys and purge all legacy soundclub_ & stale soundway_ caches on startup
  useEffect(() => {
    try {
      purgeStaleSearchCatalogCaches();
      purgeLegacyStreamCaches();
      purgeLegacyAudioResolverCaches();
      localStorage.removeItem('soundway_live_home_v1');
      localStorage.removeItem('soundway_multi_charts_v1');

      for (const [legacyKey, nextKey] of LEGACY_USER_KEY_MIGRATIONS) {
        if (localStorage.getItem(nextKey) === null) {
          const val = localStorage.getItem(legacyKey);
          if (val !== null) {
            localStorage.setItem(nextKey, val);
          }
        }
      }

      const preservedUserKeys = new Set([
        STORAGE_PLAYLISTS_KEY,
        STORAGE_HISTORY_KEY,
        STORAGE_LIKED_KEY,
        STORAGE_TASTE_KEY,
        TASTE_PROFILE_STORAGE_KEY,
        STORAGE_REPEAT_KEY,
        STORAGE_LYRICS_SIZE_KEY,
        STORAGE_VOLUME_KEY,
        PLAY_HISTORY_STORAGE_KEY,
        'soundway_lyrics_tr_enabled',
        'soundway_8d_enabled',
        'soundway_night_comfort',
        'soundway_auto_skip',
        CAPSULE_MODE_STORAGE_KEY,
        CAPSULE_CORNER_STORAGE_KEY,
        CAPSULE_OFFSET_Y_STORAGE_KEY,
        'soundway_di_prompt_shown_v1',
        'soundway_di_user_enabled_v1',
        'soundway_di_user_explicit_v1',
        'sw_lyrics_cache_v4',
        VIRAL_DATA_VERSION_STORAGE_KEY,
        LATIN_CATALOG_VERSION_KEY,
        ARTWORK_CACHE_STORAGE_KEY,
        HOME_SNAPSHOT_STORAGE_KEY,
        LIVE_HOME_STORAGE_KEY,
        'soundway_stream_cache_v466_complete',
        'soundway_audio_resolver_cache_v466',
      ]);
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (
          key &&
          (key.startsWith('soundclub_') ||
            (key.startsWith('soundway_stream_cache') &&
              key !== 'soundway_stream_cache_v466_complete') ||
            key.startsWith('soundway_home_tracks_cache') ||
            key.startsWith('soundway_home_mood_cache') ||
            key.startsWith('soundway_multi_charts') ||
            (key.startsWith('soundway_') &&
              !preservedUserKeys.has(key) &&
              !key.startsWith('soundway_user_taste') &&
              !key.startsWith('soundway_taste_profile') &&
              !key.startsWith('soundway_lyrics_')))
        ) {
          keysToRemove.push(key);
        }
      }
      for (const k of keysToRemove) {
        localStorage.removeItem(k);
      }

      if (typeof sessionStorage !== 'undefined') {
        const sessionKeysToRemove: string[] = [];
        for (let i = 0; i < sessionStorage.length; i++) {
          const key = sessionStorage.key(i);
          if (
            key &&
            key !== SPLASH_SEEN_SESSION_KEY &&
            (key.startsWith('soundclub_') || key.startsWith('soundway_'))
          ) {
            sessionKeysToRemove.push(key);
          }
        }
        for (const k of sessionKeysToRemove) {
          sessionStorage.removeItem(k);
        }
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    const liveMoodList = liveHomeSnapshotRef.current?.moodTracks?.[selectedMood];
    const resolvedForMood =
      liveMoodList && liveMoodList.length > 0
        ? liveMoodList
        : withGuaranteedTrackArtworks(
            STARTER_TRACKS_BY_MOOD[selectedMood] || STARTER_TRACKS_BY_MOOD['Viral TikTok'] || []
          );
    setHomeTracks(resolvedForMood);
    prewarmTopCoverArt(resolvedForMood, 24);
    if (!currentTrackRef.current && queueRef.current.length === 0 && resolvedForMood.length > 0) {
      currentQueueIndexRef.current = 0;
      syncQueue(resolvedForMood);
    }
  }, [selectedMood, syncQueue]);

  const applyLiveHomeSnapshot = useCallback(
    (snapshot: LiveHomeSnapshot | null) => {
      if (!snapshot) return;
      if (
        !validateHomeFeedHealth({
          viralTracks: snapshot.moodTracks['Viral TikTok'],
          moodTracks: snapshot.moodTracks,
        })
      ) {
        return;
      }
      if (
        snapshot.isFallback &&
        liveHomeSnapshotRef.current &&
        !liveHomeSnapshotRef.current.isFallback
      ) {
        return;
      }
      liveHomeSnapshotRef.current = snapshot;
      if (snapshot.chartSignature && snapshot.chartSignature === lastLiveHomeSigRef.current) {
        return;
      }
      lastLiveHomeSigRef.current = snapshot.chartSignature;
      const nextMoodList =
        snapshot.moodTracks[selectedMoodRef.current] ||
        snapshot.moodTracks['Viral TikTok'] ||
        [];
      if (nextMoodList.length > 0) {
        setHomeTracks(nextMoodList);
        if (!currentTrackRef.current && queueRef.current.length === 0) {
          currentQueueIndexRef.current = 0;
          syncQueue(nextMoodList);
        }
      }
      if (snapshot.youtubeTrending.length > 0) {
        setYoutubeTrendingTracks(snapshot.youtubeTrending);
      }
      if (snapshot.crossPlatformHits.length > 0) {
        setCrossPlatformHitTracks(snapshot.crossPlatformHits);
      }
    },
    [syncQueue]
  );

  const refreshLiveHomeCharts = useCallback(
    async (reason: 'launch' | 'resume' | 'interval' | 'manual') => {
      const now = Date.now();
      const existing = liveHomeSnapshotRef.current ?? readLiveHomeSnapshot();
      if (reason === 'manual') {
        if (now - lastManualHomeRefreshAtRef.current < LIVE_HOME_REFRESH_COOLDOWN_MS) {
          return;
        }
        lastManualHomeRefreshAtRef.current = now;
        setIsRefreshingHome(true);
      } else {
        if (typeof document !== 'undefined' && document.hidden) {
          return;
        }
        if (isPriorityAudioLoadingRef.current) {
          return;
        }
        const staleMs =
          reason === 'resume' ? LIVE_HOME_RESUME_STALE_MS : LIVE_HOME_FOREGROUND_STALE_MS;
        if (existing && now - existing.fetchedAt < staleMs) {
          return;
        }
      }
      try {
        const snapshot = await fetchLiveHomeSnapshot({
          forceRefresh: reason === 'manual' || reason === 'interval',
        });
        applyLiveHomeSnapshot(snapshot);
      } catch {
        // retain existing cached snapshot
      } finally {
        if (reason === 'manual') {
          setIsRefreshingHome(false);
        }
      }
    },
    [applyLiveHomeSnapshot]
  );

  useEffect(() => {
    const launchTimer = window.setTimeout(() => {
      void refreshLiveHomeCharts('launch');
    }, 350);

    let intervalId: number | null = null;
    const startForegroundInterval = () => {
      if (intervalId !== null || (typeof document !== 'undefined' && document.hidden)) return;
      intervalId = window.setInterval(() => {
        void refreshLiveHomeCharts('interval');
      }, LIVE_HOME_INTERVAL_MS);
    };
    const stopForegroundInterval = () => {
      if (intervalId !== null) {
        window.clearInterval(intervalId);
        intervalId = null;
      }
    };
    const onVisibility = () => {
      if (document.hidden) {
        stopForegroundInterval();
      } else {
        startForegroundInterval();
        void refreshLiveHomeCharts('resume');
      }
    };
    const onResume = () => {
      startForegroundInterval();
      void refreshLiveHomeCharts('resume');
    };

    startForegroundInterval();
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('soundway:resume', onResume);
    return () => {
      window.clearTimeout(launchTimer);
      stopForegroundInterval();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('soundway:resume', onResume);
    };
  }, [refreshLiveHomeCharts]);

  // Personalized recommendations driven by real-time UserTasteProfile (+5 / -3 scoring)
  const prefSummary = useMemo(() => getTopPreferencesSummary(userTaste), [userTaste]);
  const prefKey = `${prefSummary.topArtists.join(',')}::${prefSummary.topGenre}::${prefSummary.preferredRegion}`;

  useEffect(() => {
    let active = true;
    setIsPersonalizedLoading(true);
    const excludeIds = new Set(homeTracks.slice(0, 9).map((t) => t.id));
    fetchPersonalizedRecommendations(
      prefSummary.topArtists,
      prefSummary.topGenre,
      excludeIds,
      prefSummary.preferredRegion
    )
      .then((tracks) => {
        if (active && tracks.length > 0) {
          setPersonalizedTracks(tracks);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setIsPersonalizedLoading(false);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefKey]);

  const personalizedSubtitle = useMemo(() => {
    if (!prefSummary.hasHistory) {
      return 'Pilihan populer Indonesia & global untukmu';
    }
    const artistText = prefSummary.topArtists.slice(0, 2).join(', ');
    return `Berdasarkan ${artistText} · ${prefSummary.topGenre}`;
  }, [prefSummary]);

  // Explore Era & Genre section loader
  useEffect(() => {
    let active = true;
    setIsEraLoading(true);
    fetchExploreEraOrGenre(selectedEra)
      .then((tracks) => {
        if (active && tracks.length > 0) {
          setEraTracks(tracks);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setIsEraLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedEra]);

  const [fullPlayerOpen, setFullPlayerOpen] = useState(false);
  const fullPlayerOpenRef = useRef(fullPlayerOpen);
  useEffect(() => {
    fullPlayerOpenRef.current = fullPlayerOpen;
  }, [fullPlayerOpen]);
  const [trackTransitionDir, setTrackTransitionDir] = useState<1 | -1>(1);

  const masterVolumeRef = useRef<number>(readStoredMasterVolume());
  const [masterVolume, setMasterVolume] = useState<number>(() => masterVolumeRef.current);

  const [engineState, setEngineState] = useState<EngineSnapshot>({
    isPlaying: false,
    isLoading: false,
    currentTime: 0,
    duration: initialLastPlayback?.durationSec || 0,
    effect: initialLastPlayback?.effect || 'original',
    deviceStatus: {
      twsConnected: false,
      deviceLabel: 'Speaker Perangkat',
      eightDActive: false,
    },
    usingFallbackSynth: false,
    masterVolume: masterVolumeRef.current,
    nightComfortActive: false,
    autoSkipIntroOutro: false,
    autoDjMixActive: false,
    smartHookActive: false,
    smartHookRemainingSec: null,
  });
  const [nativePlaybackFlags, setNativePlaybackFlags] = useState<{
    isPrepared: boolean;
    isBuffering: boolean;
  }>({ isPrepared: true, isBuffering: false });

  // Search state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Track[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [searchHistory, setSearchHistory] = useState<string[]>(readStoredHistory);

  // Playlists, Liked Songs & Modals
  const [playlists, setPlaylists] = useState<Playlist[]>(readStoredPlaylists);
  const [likedTracks, setLikedTracks] = useState<Track[]>(readStoredLiked);
  const likedTracksRef = useRef<Track[]>(likedTracks);
  useEffect(() => {
    likedTracksRef.current = likedTracks;
  }, [likedTracks]);
  const [showStudioSplash, setShowStudioSplash] = useState<boolean>(() =>
    shouldShowStudioSplashThisSession()
  );
  const [trackToSave, setTrackToSave] = useState<Track | null>(null);
  const [effectsOpen, setEffectsOpen] = useState(false);
  const [playerSettingsOpen, setPlayerSettingsOpen] = useState(false);
  const [playerSettingsTab, setPlayerSettingsTab] = useState<'settings' | 'sleep'>('settings');
  const [updateSheetOpen, setUpdateSheetOpen] = useState(false);
  const [updateSheetMode, setUpdateSheetMode] = useState<'update' | 'whats_new'>('whats_new');
  const [availableRelease, setAvailableRelease] = useState<AppReleaseInfo | null>(null);
  const [isCheckingUpdates, setIsCheckingUpdates] = useState(false);
  const [updateCheckStatus, setUpdateCheckStatus] = useState<
    'idle' | 'checking' | 'up_to_date' | 'update_available' | 'error'
  >('idle');
  const deferredUpdateTagRef = useRef<string | null>(null);

  const runAppUpdateCheck = useCallback(
    async (source: 'background' | 'manual', signal?: AbortSignal) => {
      if (source === 'manual') {
        setIsCheckingUpdates(true);
        setUpdateCheckStatus('checking');
      }
      const res = await checkAppUpdate({ signal });
      if (signal?.aborted) return;

      if (res.status === 'update_available' && res.release) {
        setAvailableRelease(res.release);
        setUpdateCheckStatus('update_available');
        if (source === 'manual' || deferredUpdateTagRef.current !== res.release.tagName) {
          setUpdateSheetMode('update');
          setUpdateSheetOpen(true);
        }
      } else {
        setUpdateCheckStatus(res.status === 'error' ? 'error' : 'up_to_date');
      }

      if (source === 'manual') {
        setIsCheckingUpdates(false);
      }
    },
    []
  );

  // Silent background release check 2s after app startup (shows dialog only if outdated)
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      if (isAppIdlePaused()) return;
      void runAppUpdateCheck('background', controller.signal);
    }, 2000);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [runAppUpdateCheck]);

  const handleDeferUpdate = useCallback(() => {
    if (availableRelease) {
      deferredUpdateTagRef.current = availableRelease.tagName;
    }
    setUpdateSheetOpen(false);
  }, [availableRelease]);

  // Repeat, Lyric Size & Sleep Timer state
  const [repeatMode, setRepeatMode] = useState<RepeatMode>(readStoredRepeatMode);
  const repeatModeRef = useRef<RepeatMode>(repeatMode);
  useEffect(() => {
    repeatModeRef.current = repeatMode;
    try {
      localStorage.setItem(STORAGE_REPEAT_KEY, repeatMode);
    } catch {
      // ignore
    }
  }, [repeatMode]);

  const [lyricsTextSize, setLyricsTextSize] = useState<LyricsTextSize>(readStoredLyricsSize);
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_LYRICS_SIZE_KEY, lyricsTextSize);
    } catch {
      // ignore
    }
  }, [lyricsTextSize]);

  // Adaptive Capsule & Lock Screen display settings
  const [capsuleDisplayMode, setCapsuleDisplayMode] = useState<CapsuleDisplayMode>(
    readStoredCapsuleMode
  );
  const [capsuleCorner, setCapsuleCorner] = useState<CapsuleCornerPosition>(
    readStoredCapsuleCorner
  );
  const [islandOffsetDp, setIslandOffsetDp] = useState<number>(readStoredCapsuleOffsetY);
  const [capsuleDismissedTemp, setCapsuleDismissedTemp] = useState(false);

  const isNativeAndroid = useMemo(() => isNativeAndroidPlatform(), []);
  const [nativeIslandCap, setNativeIslandCap] = useState<NativeIslandCapability | null>(null);
  const [dynamicIslandStatus, setDynamicIslandStatus] = useState<DynamicIslandStatus | null>(null);
  const [overlayPermissionGranted, setOverlayPermissionGranted] = useState(false);
  const [overlayPromptOpen, setOverlayPromptOpen] = useState(false);
  const overlayPromptShownRef = useRef(false);

  const lastBackHandledAtRef = useRef(0);

  useEffect(() => {
    const handleBack = (ev: Event) => {
      if (ev.defaultPrevented) return;
      const now = Date.now();
      if (now - lastBackHandledAtRef.current < 280) {
        return;
      }
      lastBackHandledAtRef.current = now;

      if (overlayPromptOpen) {
        overlayPromptShownRef.current = true;
        void markDynamicIslandPromptShown();
        setOverlayPromptOpen(false);
        return;
      }
      if (trackToSave) {
        setTrackToSave(null);
        return;
      }
      if (effectsOpen) {
        setEffectsOpen(false);
        return;
      }
      if (playerSettingsOpen) {
        setPlayerSettingsOpen(false);
        return;
      }
      if (updateSheetOpen) {
        setUpdateSheetOpen(false);
        return;
      }
      if (fullPlayerOpen) {
        const lyricsEl = document.querySelector('[data-lyrics-panel="open"]');
        if (lyricsEl) {
          window.dispatchEvent(new CustomEvent('soundway:close-lyrics'));
          return;
        }
        setFullPlayerOpen(false);
        return;
      }
      if (activeTab !== 'beranda') {
        setActiveTab('beranda');
        return;
      }
      moveNativeAppToBackground();
    };
    window.addEventListener('soundway:back', handleBack);
    return () => window.removeEventListener('soundway:back', handleBack);
  }, [
    overlayPromptOpen,
    trackToSave,
    effectsOpen,
    playerSettingsOpen,
    updateSheetOpen,
    fullPlayerOpen,
    activeTab,
  ]);
  const [activeTrackLyrics, setActiveTrackLyrics] = useState<SyncedLyricLine[]>(() => {
    if (!initialLastPlayback?.track) return [];
    const dur =
      initialLastPlayback.durationSec > 20
        ? initialLastPlayback.durationSec
        : initialLastPlayback.track.officialDuration || initialLastPlayback.track.duration;
    const cached = getCachedLyrics(
      initialLastPlayback.track.title,
      initialLastPlayback.track.artist,
      initialLastPlayback.track.id,
      dur
    );
    return cached?.syncedLines || [];
  });
  const [activeMatchedLyricDuration, setActiveMatchedLyricDuration] = useState<number | undefined>(
    undefined
  );
  const activeTrackLyricsRef = useRef<SyncedLyricLine[]>(activeTrackLyrics);
  const activeMatchedLyricDurationRef = useRef<number | undefined>(activeMatchedLyricDuration);
  useEffect(() => {
    activeTrackLyricsRef.current = activeTrackLyrics;
    activeMatchedLyricDurationRef.current = activeMatchedLyricDuration;
    if (activeTrackLyrics.length === 0 && currentTrackRef.current) {
      syncNativeLyricLine('', '');
    }
  }, [activeTrackLyrics, activeMatchedLyricDuration]);

  const pipWindowRef = useRef<Window | null>(null);

  const refreshOverlayCapability = useCallback(
    async (allowOneTimePrompt = false) => {
      if (!isNativeAndroid) return;
      try {
        const [cap, status, overlayGranted] = await Promise.all([
          getNativeIslandCapability().catch(() => null),
          getDynamicIslandStatus().catch(() => null),
          canDrawOverlayPermission().catch(() => false),
        ]);
        if (cap) {
          setNativeIslandCap(cap);
        }
        if (status) {
          setDynamicIslandStatus(status);
          const effectiveGranted = Boolean(status.canDrawOverlays || overlayGranted);
          setOverlayPermissionGranted(effectiveGranted);
          if (effectiveGranted || status.hasNativeSystemIsland || !status.shouldPromptOverlay) {
            if (effectiveGranted || status.hasNativeSystemIsland) {
              setOverlayPromptOpen(false);
            }
          } else if (allowOneTimePrompt && !overlayPromptShownRef.current) {
            overlayPromptShownRef.current = true;
            setOverlayPromptOpen(true);
            void markDynamicIslandPromptShown();
          }
        } else {
          setOverlayPermissionGranted(Boolean(cap?.canDrawOverlay || overlayGranted));
        }
      } catch {
        // ignore bridge errors
      }
    },
    [isNativeAndroid]
  );

  useEffect(() => {
    void refreshOverlayCapability(true);
    const handleResumeRefresh = () => {
      void refreshOverlayCapability(false);
    };
    const handleVis = () => {
      if (document.visibilityState === 'visible') {
        void refreshOverlayCapability(false);
      }
    };
    document.addEventListener('visibilitychange', handleVis);
    window.addEventListener('soundway:resume', handleResumeRefresh);
    const unsubAppActive = registerNativeAppActiveListener(handleResumeRefresh);
    return () => {
      document.removeEventListener('visibilitychange', handleVis);
      window.removeEventListener('soundway:resume', handleResumeRefresh);
      unsubAppActive();
    };
  }, [refreshOverlayCapability]);

  const baseCapsuleCapability = useMemo(() => detectSystemCapsuleCapability(), []);
  const capsuleCapability = useMemo(() => {
    if (!nativeIslandCap && !dynamicIslandStatus) return baseCapsuleCapability;
    return {
      ...baseCapsuleCapability,
      hasNativeSystemCapsule: Boolean(dynamicIslandStatus?.hasNativeSystemIsland),
    };
  }, [baseCapsuleCapability, nativeIslandCap, dynamicIslandStatus]);
  const documentPipSupported = useMemo(() => isDocumentPipSupported(), []);
  const effectiveCapsule = useMemo(
    () => resolveEffectiveCapsuleMode(capsuleDisplayMode, capsuleCapability),
    [capsuleDisplayMode, capsuleCapability]
  );

  useEffect(() => {
    persistCapsuleMode(capsuleDisplayMode);
    syncNativeCapsuleMode(capsuleDisplayMode);
  }, [capsuleDisplayMode]);

  useEffect(() => {
    persistCapsuleCorner(capsuleCorner);
  }, [capsuleCorner]);

  useEffect(() => {
    persistCapsuleOffsetY(islandOffsetDp);
    syncNativeIslandOffsetY(islandOffsetDp);
  }, [islandOffsetDp]);

  const [sleepTimerState, setSleepTimerState] = useState<{
    preset: SleepTimerPreset;
    totalMs: number;
    endsAtMs: number;
    remainingMs: number;
  } | null>(null);
  const sleepTimerRef = useRef(sleepTimerState);
  useEffect(() => {
    sleepTimerRef.current = sleepTimerState;
  }, [sleepTimerState]);

  const engineDurationRef = useRef(initialLastPlayback?.durationSec || 0);
  const engineEffectRef = useRef<SoundEffectMode>(engineState.effect);
  const engineIsLoadingRef = useRef(engineState.isLoading);
  const engineIsPlayingRef = useRef(engineState.isPlaying);
  const engineDeviceLabelRef = useRef(engineState.deviceStatus.deviceLabel);
  useEffect(() => {
    engineDurationRef.current = engineState.duration;
    engineEffectRef.current = engineState.effect;
    engineIsLoadingRef.current = engineState.isLoading;
    engineIsPlayingRef.current = engineState.isPlaying;
    engineDeviceLabelRef.current = engineState.deviceStatus.deviceLabel;
    setAppPlaybackNetworkState({
      isPlaying: engineState.isPlaying,
      hidden: typeof document !== 'undefined' ? document.hidden : false,
    });
  }, [
    engineState.duration,
    engineState.effect,
    engineState.isLoading,
    engineState.isPlaying,
    engineState.deviceStatus.deviceLabel,
  ]);

  const [backupMessage, setBackupMessage] = useState<string | null>(null);
  const [audioToast, setAudioToast] = useState<string | null>(null);
  const audioToastTimerRef = useRef<number | null>(null);
  const audioOutputDevice = useAudioOutputDevice();

  const showAudioToast = useCallback((message: string, durationMs = 3800) => {
    setAudioToast(message);
    if (audioToastTimerRef.current !== null) {
      window.clearTimeout(audioToastTimerRef.current);
    }
    audioToastTimerRef.current = window.setTimeout(() => {
      audioToastTimerRef.current = null;
      setAudioToast(null);
    }, durationMs);
  }, []);

  const handleToggleEightD = useCallback(() => {
    const res = soundclubEngine.toggleEightD();
    if (res.blockedByNoTws) {
      showAudioToast(
        'Hubungkan TWS atau headset terlebih dahulu untuk menikmati efek 8D Audio.'
      );
    }
  }, [showAudioToast]);

  const handleCycleRepeat = useCallback(() => {
    setRepeatMode((prev) => {
      const next: RepeatMode = prev === 'off' ? 'all' : prev === 'all' ? 'one' : 'off';
      if (next === 'all') showAudioToast('Repeat All · Putar antrean berulang');
      else if (next === 'one') showAudioToast('Repeat One · Ulangi lagu ini');
      else showAudioToast('Repeat dimatikan');
      return next;
    });
  }, [showAudioToast]);

  const dispatchLyricClockSnap = useCallback((posSec: number, eff: SoundEffectMode) => {
    const rate = eff === 'sped_up' ? 1.22 : eff === 'slowed_reverb' ? 0.85 : 1.0;
    window.dispatchEvent(
      new CustomEvent('soundway:lyric-clock-snap', {
        detail: {
          posSec: Math.max(0, Number.isFinite(posSec) ? posSec : 0),
          playbackRate: rate,
          audioMode: eff,
        },
      })
    );
  }, []);

  const handleSelectEffect = useCallback(
    (eff: SoundEffectMode) => {
      engineEffectRef.current = eff;
      soundclubEngine.setEffect(eff);
      const targetRate = eff === 'sped_up' ? 1.22 : eff === 'slowed_reverb' ? 0.85 : 1.0;
      setNativePlaybackSpeed(targetRate, eff);
      const audioEl = soundclubEngine.getActiveAudioElement();
      if (audioEl) {
        try {
          audioEl.playbackRate = targetRate;
        } catch {
          // ignore audio element rate errors
        }
      }
      dispatchLyricClockSnap(soundclubEngine.getLiveLyricsClock().time, eff);
    },
    [dispatchLyricClockSnap]
  );

  const handleSelectSleepTimer = useCallback(
    (preset: SleepTimerPreset) => {
      soundclubEngine.setSleepFadeFactor(1);
      if (preset === 'end_of_track') {
        const curDur =
          engineDurationRef.current > 0
            ? engineDurationRef.current
            : currentTrackRef.current?.duration || 210;
        const curTime = soundclubEngine.getLiveLyricsClock().time;
        const remMs = Math.max(5000, (curDur - curTime) * 1000);
        setSleepTimerState({
          preset: 'end_of_track',
          totalMs: remMs,
          endsAtMs: 0,
          remainingMs: remMs,
        });
        showAudioToast('Sleep Timer · Berhenti di akhir lagu ini');
        return;
      }
      const totalMs = preset * 60 * 1000;
      setSleepTimerState({
        preset,
        totalMs,
        endsAtMs: Date.now() + totalMs,
        remainingMs: totalMs,
      });
      showAudioToast(`Sleep Timer diatur ke ${preset} menit`);
    },
    [showAudioToast]
  );

  const handleCancelSleepTimer = useCallback(() => {
    setSleepTimerState(null);
    soundclubEngine.setSleepFadeFactor(1);
    showAudioToast('Sleep Timer dimatikan');
  }, [showAudioToast]);

  // 250ms Sleep Timer ticker + smooth 15-second gentle fade-out
  useEffect(() => {
    if (!sleepTimerState) {
      soundclubEngine.setSleepFadeFactor(1);
      return;
    }

    const tickSleep = () => {
      const active = sleepTimerRef.current;
      if (!active) return;

      if (active.preset === 'end_of_track') {
        const curDur =
          engineDurationRef.current > 0
            ? engineDurationRef.current
            : currentTrackRef.current?.duration || 210;
        const curTime = soundclubEngine.getLiveLyricsClock().time;
        const remMs = Math.max(0, (curDur - curTime) * 1000);
        soundclubEngine.setSleepFadeFactor(computeSleepTimerVolumeFactor(remMs, 15000));
        setSleepTimerState((prev) => {
          if (!prev || prev.preset !== 'end_of_track') return prev;
          const nextTotal = Math.max(prev.totalMs, remMs);
          if (Math.ceil(prev.remainingMs / 1000) === Math.ceil(remMs / 1000) && prev.totalMs === nextTotal) {
            return prev;
          }
          return { ...prev, remainingMs: remMs, totalMs: nextTotal };
        });
        return;
      }

      const remMs = Math.max(0, active.endsAtMs - Date.now());
      if (remMs <= 0) {
        lastUserActionAtRef.current = Date.now();
        userActionIntentRef.current = false;
        markUserToggleAction(false);
        userIntentPlayRef.current = false;
        shouldAutoPlayRef.current = false;
        soundclubEngine.setUserIntentPlay(false);
        soundclubEngine.pausePlayback();
        soundclubEngine.setSleepFadeFactor(1);
        setSleepTimerState(null);
        showAudioToast('Sleep Timer selesai · Musik dijeda');
        return;
      }
      soundclubEngine.setSleepFadeFactor(computeSleepTimerVolumeFactor(remMs, 15000));
      setSleepTimerState((prev) => {
        if (!prev || prev.preset === 'end_of_track') return prev;
        if (Math.ceil(prev.remainingMs / 1000) === Math.ceil(remMs / 1000)) {
          return prev;
        }
        return { ...prev, remainingMs: remMs };
      });
    };

    let timerId: number | null = null;
    const startInterval = () => {
      if (timerId !== null || document.hidden) return;
      timerId = window.setInterval(tickSleep, 250);
    };
    const stopInterval = () => {
      if (timerId !== null) {
        window.clearInterval(timerId);
        timerId = null;
      }
    };
    const onVisibilityChange = () => {
      if (document.hidden) {
        stopInterval();
      } else {
        tickSleep();
        startInterval();
      }
    };

    tickSleep();
    startInterval();
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      stopInterval();
    };
  }, [Boolean(sleepTimerState), showAudioToast]);

  const sleepTimerLabel = useMemo(() => {
    if (!sleepTimerState) return null;
    if (sleepTimerState.preset === 'end_of_track') return 'Akhir Lagu';
    const totalSec = Math.max(0, Math.ceil(sleepTimerState.remainingMs / 1000));
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }, [sleepTimerState]);

  const playSessionIdRef = useRef<number>(Date.now());
  const playGenerationRef = useRef<number>(0);
  const clientRequestIdRef = useRef<number>(0);
  const userIntentPlayRef = useRef(false);
  const shouldAutoPlayRef = useRef(false);
  const clockAnchorRef = useRef<{
    trackId: string;
    posSec: number;
    atMs: number;
    durationSec: number;
    isPlaying: boolean;
    isAudioFlowing: boolean;
    playbackRate: number;
  }>({
    trackId: initialLastPlayback?.track.id || '',
    posSec: 0,
    atMs: typeof performance !== 'undefined' ? performance.now() : Date.now(),
    durationSec: initialLastPlayback?.durationSec || 0,
    isPlaying: false,
    isAudioFlowing: false,
    playbackRate: 1,
  });
  const [displayTimeSec, setDisplayTimeSec] = useState(0);
  const updateClockAnchor = useCallback(
    (patch: Partial<{
      trackId: string;
      posSec: number;
      durationSec: number;
      isPlaying: boolean;
      isAudioFlowing: boolean;
      playbackRate: number;
    }>) => {
      const nowPerf = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const prev = clockAnchorRef.current;
      const nextPos =
        typeof patch.posSec === 'number' && Number.isFinite(patch.posSec)
          ? Math.max(0, patch.posSec)
          : prev.posSec;
      const nextDur =
        typeof patch.durationSec === 'number' && Number.isFinite(patch.durationSec) && patch.durationSec > 0
          ? patch.durationSec
          : prev.durationSec;
      const clampedPos = nextDur > 0 ? Math.min(nextPos, nextDur) : nextPos;
      clockAnchorRef.current = {
        trackId: patch.trackId ?? prev.trackId,
        posSec: clampedPos,
        atMs: nowPerf,
        durationSec: nextDur,
        isPlaying: patch.isPlaying ?? prev.isPlaying,
        isAudioFlowing: patch.isAudioFlowing ?? prev.isAudioFlowing,
        playbackRate: patch.playbackRate ?? prev.playbackRate,
      };
      setDisplayTimeSec((cur) => (Math.abs(cur - clampedPos) < 0.02 ? cur : clampedPos));
    },
    []
  );
  const playAbortControllerRef = useRef<AbortController | null>(null);
  const lyricsAbortControllerRef = useRef<AbortController | null>(null);
  const searchAbortControllerRef = useRef<AbortController | null>(null);
  const searchDebounceTimerRef = useRef<number | null>(null);
  const lastExecutedSearchKeyRef = useRef<string>('');
  const homeSnapshotTimerRef = useRef<number | null>(null);
  const pendingHomeSnapshotRef = useRef<Parameters<typeof saveHomeSnapshotToStorage>[0] | null>(
    null
  );
  const skipDebounceTimerRef = useRef<number | null>(null);
  const lyricsDebounceTimerRef = useRef<number | null>(null);
  const queueDebounceTimerRef = useRef<number | null>(null);
  const priorityAudioSafetyTimerRef = useRef<number | null>(null);
  const priorityAudioConfirmTimerRef = useRef<number | null>(null);
  const isPriorityAudioLoadingRef = useRef<boolean>(false);
  const [isPriorityAudioLoading, setIsPriorityAudioLoading] = useState<boolean>(false);
  const [playbackError, setPlaybackError] = useState<PlaybackErrorState | null>(null);
  const playbackErrorRef = useRef<PlaybackErrorState | null>(null);
  const safetyWatchdogRef = useRef<SafetyWatchdogHandle | null>(null);
  const failedUrlsForTrackRef = useRef<{
    trackId: string;
    urls: Set<string>;
    providers: Set<string>;
  }>({
    trackId: '',
    urls: new Set<string>(),
    providers: new Set<string>(),
  });
  const startLockedTrackPlaybackRef = useRef<
    | ((
        track: Track,
        effectOverride?: SoundEffectMode,
        debounceMs?: number,
        options?: {
          transitionMode?: 'manual' | 'auto_crossfade';
          direction?: 1 | -1;
          bypassCache?: boolean;
          bypassCircuitBreaker?: boolean;
          skipPrewarm?: boolean;
          excludeUrls?: string[];
          excludeProviders?: string[];
          isWatchdogRetry?: boolean;
        }
      ) => void)
    | null
  >(null);
  const lastTrackDispatchAtRef = useRef(0);
  const lastAutoEndedRef = useRef<{ trackId: string; at: number }>({ trackId: '', at: 0 });
  const prewarmedVisibleIdsRef = useRef<Set<string>>(new Set());
  const reconcileNativeTrackRef = useRef<
    | ((
        explicitEvent?:
          | NativeTrackAdvancedEvent
          | NativeTrackChangedEvent
          | NativeTakeoverSnapshot
          | null
      ) => Promise<void>)
    | null
  >(null);
  const lastNativeMismatchReconcileRef = useRef<{ trackId: string; at: number }>({
    trackId: '',
    at: 0,
  });

  const clearSafetyWatchdog = useCallback(() => {
    if (safetyWatchdogRef.current) {
      safetyWatchdogRef.current.cancel();
      safetyWatchdogRef.current = null;
    }
  }, []);

  const updatePlaybackError = useCallback((next: PlaybackErrorState | null) => {
    playbackErrorRef.current = next;
    setPlaybackError(next);
  }, []);

  const beginPriorityAudioLoading = useCallback(() => {
    abortAllBackgroundNetworkRequests();
    isPriorityAudioLoadingRef.current = true;
    setIsPriorityAudioLoading(true);
    if (priorityAudioConfirmTimerRef.current !== null) {
      window.clearTimeout(priorityAudioConfirmTimerRef.current);
      priorityAudioConfirmTimerRef.current = null;
    }
    if (priorityAudioSafetyTimerRef.current !== null) {
      window.clearTimeout(priorityAudioSafetyTimerRef.current);
    }
    priorityAudioSafetyTimerRef.current = window.setTimeout(() => {
      priorityAudioSafetyTimerRef.current = null;
      isPriorityAudioLoadingRef.current = false;
      setIsPriorityAudioLoading(false);
    }, 3500);
  }, []);

  const endPriorityAudioLoading = useCallback(() => {
    if (priorityAudioSafetyTimerRef.current !== null) {
      window.clearTimeout(priorityAudioSafetyTimerRef.current);
      priorityAudioSafetyTimerRef.current = null;
    }
    if (priorityAudioConfirmTimerRef.current !== null) {
      window.clearTimeout(priorityAudioConfirmTimerRef.current);
      priorityAudioConfirmTimerRef.current = null;
    }
    if (isPriorityAudioLoadingRef.current) {
      isPriorityAudioLoadingRef.current = false;
      setIsPriorityAudioLoading(false);
    }
  }, []);
  const streamResolvedAtRef = useRef<Map<string, number>>(new Map());
  const freshStreamRecoveryInFlightRef = useRef<string | null>(null);
  const mainScrollRef = useRef<HTMLElement | null>(null);
  const playlistsRef = useRef<Playlist[]>(playlists);
  useEffect(() => {
    playlistsRef.current = playlists;
  }, [playlists]);

  const flushHomeSnapshotWrite = useCallback(() => {
    if (homeSnapshotTimerRef.current !== null) {
      window.clearTimeout(homeSnapshotTimerRef.current);
      homeSnapshotTimerRef.current = null;
    }
    const pending = pendingHomeSnapshotRef.current;
    if (pending) {
      pendingHomeSnapshotRef.current = null;
      saveHomeSnapshotToStorage(pending);
    }
  }, []);

  useEffect(() => {
    return () => {
      if (skipDebounceTimerRef.current !== null) {
        window.clearTimeout(skipDebounceTimerRef.current);
      }
      if (lyricsDebounceTimerRef.current !== null) {
        window.clearTimeout(lyricsDebounceTimerRef.current);
      }
      if (queueDebounceTimerRef.current !== null) {
        window.clearTimeout(queueDebounceTimerRef.current);
      }
      if (priorityAudioSafetyTimerRef.current !== null) {
        window.clearTimeout(priorityAudioSafetyTimerRef.current);
      }
      if (priorityAudioConfirmTimerRef.current !== null) {
        window.clearTimeout(priorityAudioConfirmTimerRef.current);
      }
      if (audioToastTimerRef.current !== null) {
        window.clearTimeout(audioToastTimerRef.current);
      }
      if (searchDebounceTimerRef.current !== null) {
        window.clearTimeout(searchDebounceTimerRef.current);
      }
      flushHomeSnapshotWrite();
      flushTasteProfileWrites();
      flushRecentPlayedHistoryWrites();
      playAbortControllerRef.current?.abort();
      lyricsAbortControllerRef.current?.abort();
      searchAbortControllerRef.current?.abort();
    };
  }, [flushHomeSnapshotWrite]);

  useEffect(() => {
    mainScrollRef.current?.scrollTo({ top: 0 });
  }, [activeTab]);

  const lastUserActionAtRef = useRef<number>(0);
  const userActionIntentRef = useRef<boolean | null>(null);

  useEffect(() => {
    registerAuthoritativePositionProvider(() => soundclubEngine.getLiveLyricsClock().time * 1000);
    return () => registerAuthoritativePositionProvider(null);
  }, []);

  const applySeekGuard = useCallback((reportedSec: number): number => {
    const safeReported = Number.isFinite(reportedSec) ? Math.max(0, reportedSec) : 0;
    const guard = seekGuardRef.current;
    if (!guard) return safeReported;
    if (Date.now() >= guard.expiresAt) {
      seekGuardRef.current = null;
      return safeReported;
    }
    if (Math.abs(safeReported - guard.targetSec) <= 2.5) {
      seekGuardRef.current = null;
      return safeReported;
    }
    return guard.targetSec;
  }, []);

  const syncUiIfEngineAdvancedTrack = useCallback(
    (engineTrackId?: string | null, engineSessionId?: number, isPlayingHint?: boolean) => {
      if (!engineTrackId) return false;
      const curId = currentTrackRef.current?.id || '';
      if (engineTrackId === curId) return false;
      const engSession = typeof engineSessionId === 'number' ? engineSessionId : 0;
      if (engSession <= 0 || engSession < playSessionIdRef.current) return false;
      const engineTrack = soundclubEngine.getActiveTrack();
      if (!engineTrack || engineTrack.id !== engineTrackId) return false;

      if (engSession > playSessionIdRef.current) {
        playSessionIdRef.current = engSession;
      }
      const nextTrackDur =
        (engineTrack as Track & { durationSec?: number }).durationSec ||
        engineTrack.officialDuration ||
        engineTrack.duration ||
        0;
      currentTrackRef.current = engineTrack;
      setCurrentTrack(engineTrack);
      if (nextTrackDur > 0) {
        engineDurationRef.current = nextTrackDur;
      }
      lastEngineTimePushAtRef.current = Date.now();
      lastEngineTimePushValRef.current = 0;
      seekGuardRef.current = null;
      if (playbackErrorRef.current && playbackErrorRef.current.trackId !== engineTrack.id) {
        updatePlaybackError(null);
      }
      const cached = getCachedLyrics(
        engineTrack.title,
        engineTrack.artist,
        engineTrack.id,
        nextTrackDur > 20 ? nextTrackDur : undefined
      );
      const lines = cached?.syncedLines || [];
      activeTrackLyricsRef.current = lines;
      activeMatchedLyricDurationRef.current = cached?.matchedDuration;
      setActiveTrackLyrics(lines);
      setActiveMatchedLyricDuration(cached?.matchedDuration);
      syncMediaSessionMetadata(engineTrack, Boolean(isPlayingHint));
      return true;
    },
    [updatePlaybackError]
  );

  const persistLastPlaybackNow = useCallback(
    (overridePosSec?: number, overrideTrack?: Track | null) => {
      const targetTrack = overrideTrack ?? currentTrackRef.current;
      if (!targetTrack) return;
      const pos =
        typeof overridePosSec === 'number' && Number.isFinite(overridePosSec)
          ? Math.max(0, overridePosSec)
          : Math.max(
              0,
              soundclubEngine.getActiveTrackId() === targetTrack.id
                ? soundclubEngine.getLiveLyricsClock().time
                : clockAnchorRef.current.posSec || 0
            );
      const dur =
        engineDurationRef.current > 0
          ? engineDurationRef.current
          : (targetTrack as Track & { durationSec?: number }).durationSec ||
            targetTrack.officialDuration ||
            targetTrack.duration ||
            0;
      lastPlaybackPersistAtRef.current = Date.now();
      writeStoredLastPlayback({
        track: targetTrack,
        positionSec: pos,
        durationSec: dur,
        effect: engineEffectRef.current,
        queue: queueRef.current.length > 0 ? queueRef.current : [targetTrack],
        queueIndex: currentQueueIndexRef.current,
        isCustomPlaylist: queueIsCustomPlaylistRef.current,
        savedAt: Date.now(),
      });
    },
    []
  );

  const applyPendingResumeSeekIfNeeded = useCallback(
    (trackId: string, liveTimeSec?: number) => {
      const pending = pendingResumeSeekRef.current;
      if (!pending || pending.trackId !== trackId || pending.sec <= 2) return;
      if (pending.expiresAt > 0 && Date.now() > pending.expiresAt) {
        pendingResumeSeekRef.current = null;
        return;
      }
      if (typeof liveTimeSec === 'number' && Math.abs(liveTimeSec - pending.sec) <= 3.5) {
        pendingResumeSeekRef.current = null;
        return;
      }
      const targetSec =
        engineDurationRef.current > 5
          ? Math.min(pending.sec, engineDurationRef.current - 1)
          : pending.sec;
      if (targetSec <= 1.5) {
        pendingResumeSeekRef.current = null;
        return;
      }
      pending.expiresAt = Date.now() + 4500;
      seekGuardRef.current = {
        targetSec,
        expiresAt: Date.now() + 2600,
      };
      updateClockAnchor({
        trackId,
        posSec: targetSec,
        durationSec: engineDurationRef.current,
      });
      setEngineState((prev) => ({
        ...prev,
        currentTime: targetSec,
      }));
      soundclubEngine.seekTo(targetSec);
      dispatchLyricClockSnap(targetSec, engineEffectRef.current);
      if (typeof liveTimeSec === 'number' && liveTimeSec >= targetSec - 3.5) {
        pendingResumeSeekRef.current = null;
      }
    },
    [dispatchLyricClockSnap, updateClockAnchor]
  );

  useEffect(() => {
    const handlePersistOnLeave = () => {
      if (
        !currentTrackRef.current ||
        restoredSessionTrackIdRef.current === currentTrackRef.current.id
      ) {
        return;
      }
      persistLastPlaybackNow();
    };
    const handleVisibilityPersist = () => {
      if (document.hidden) handlePersistOnLeave();
    };
    window.addEventListener('pagehide', handlePersistOnLeave);
    window.addEventListener('beforeunload', handlePersistOnLeave);
    document.addEventListener('visibilitychange', handleVisibilityPersist);
    return () => {
      window.removeEventListener('pagehide', handlePersistOnLeave);
      window.removeEventListener('beforeunload', handlePersistOnLeave);
      document.removeEventListener('visibilitychange', handleVisibilityPersist);
    };
  }, [persistLastPlaybackNow]);

  // Subscribe to Web Audio Engine, Backup Stream Reconnect & TWS auto-disable notifications
  useEffect(() => {
    soundclubEngine.setBackupStreamResolver(resolveFreshBackupStreams);
    const unsubEngine = soundclubEngine.subscribe((snap) => {
      masterVolumeRef.current = snap.masterVolume;
      setMasterVolume(snap.masterVolume);
      if (snap.activeTrackId) {
        syncUiIfEngineAdvancedTrack(snap.activeTrackId, snap.activeSessionId, snap.isPlaying);
      } else if (
        !snap.isPlaying &&
        !snap.isLoading &&
        restoredSessionTrackIdRef.current &&
        currentTrackRef.current?.id === restoredSessionTrackIdRef.current
      ) {
        return;
      }
      const now = Date.now();
      const guardedTime = applySeekGuard(snap.currentTime);
      if (
        snap.isPlaying &&
        currentTrackRef.current &&
        pendingResumeSeekRef.current?.trackId === currentTrackRef.current.id
      ) {
        applyPendingResumeSeekIfNeeded(currentTrackRef.current.id, guardedTime);
      }
      const audioAdvancing = guardedTime > 0.05 && (snap.isPlaying || userIntentPlayRef.current);
      const effectiveLoading = audioAdvancing ? false : snap.isLoading;
      const withinUserActionLock =
        now - lastUserActionAtRef.current < 800 && userActionIntentRef.current !== null;
      const effRate =
        snap.effect === 'sped_up' ? 1.22 : snap.effect === 'slowed_reverb' ? 0.85 : 1;
      const nextDur = snap.duration > 0 ? snap.duration : engineDurationRef.current;
      if (withinUserActionLock) {
        const lockedPlaying = Boolean(userActionIntentRef.current);
        updateClockAnchor({
          trackId: currentTrackRef.current?.id || '',
          posSec: guardedTime,
          durationSec: nextDur,
          isPlaying: lockedPlaying,
          isAudioFlowing: audioAdvancing || (!effectiveLoading && lockedPlaying),
          playbackRate: effRate,
        });
        setEngineState({
          ...snap,
          currentTime: guardedTime,
          isLoading: audioAdvancing ? false : effectiveLoading,
          isPlaying: lockedPlaying,
        });
        return;
      }
      if (effectiveLoading && userIntentPlayRef.current && !snap.isPlaying) {
        updateClockAnchor({
          trackId: currentTrackRef.current?.id || '',
          posSec: guardedTime,
          durationSec: nextDur,
          isPlaying: true,
          isAudioFlowing: audioAdvancing,
          playbackRate: effRate,
        });
        setEngineState({
          ...snap,
          currentTime: guardedTime,
          isLoading: effectiveLoading,
          isPlaying: true,
        });
        return;
      }
      if (
        !snap.isPlaying &&
        userIntentPlayRef.current &&
        shouldAutoPlayRef.current &&
        now - lastTrackDispatchAtRef.current < 4500 &&
        guardedTime <= 0.15
      ) {
        updateClockAnchor({
          trackId: currentTrackRef.current?.id || '',
          posSec: guardedTime,
          durationSec: nextDur,
          isPlaying: true,
          isAudioFlowing: false,
          playbackRate: effRate,
        });
        setEngineState({
          ...snap,
          currentTime: guardedTime,
          isLoading: effectiveLoading,
          isPlaying: true,
        });
        return;
      }
      const isConfirmedPlaying =
        (snap.isPlaying && !snap.isLoading) ||
        (audioAdvancing && !snap.isLoading);
      if (isConfirmedPlaying) {
        clearSafetyWatchdog();
        endPriorityAudioLoading();
        engineIsLoadingRef.current = false;
        engineIsPlayingRef.current = true;
        if (!isNativeAndroidPlatform()) {
          setNativePlaybackFlags({ isPrepared: true, isBuffering: false });
        }
        if (
          playbackErrorRef.current &&
          currentTrackRef.current &&
          playbackErrorRef.current.trackId === currentTrackRef.current.id
        ) {
          updatePlaybackError(null);
        }
      } else {
        engineIsLoadingRef.current = effectiveLoading;
        engineIsPlayingRef.current = snap.isPlaying;
      }
      updateClockAnchor({
        trackId: currentTrackRef.current?.id || '',
        posSec: guardedTime,
        durationSec: nextDur,
        isPlaying: snap.isPlaying,
        isAudioFlowing: audioAdvancing || (!effectiveLoading && snap.isPlaying),
        playbackRate: effRate,
      });
      setEngineState({
        ...snap,
        currentTime: guardedTime,
        isLoading: effectiveLoading,
      });
    });
    const unsubNativeState = registerNativePlaybackStateListener((event) => {
      const evtReqId =
        typeof event.clientRequestId === 'number' && event.clientRequestId > 0
          ? event.clientRequestId
          : typeof event.requestId === 'number' && event.requestId > 0
          ? event.requestId
          : 0;
      if (evtReqId > 0 && clientRequestIdRef.current > 0 && evtReqId < clientRequestIdRef.current) {
        return;
      }
      const activeTrackId = currentTrackRef.current?.id;
      if (event.trackId && activeTrackId && event.trackId !== activeTrackId) {
        const nowMismatch = Date.now();
        const prevMismatch = lastNativeMismatchReconcileRef.current;
        if (
          prevMismatch.trackId !== event.trackId ||
          nowMismatch - prevMismatch.at >= 800
        ) {
          lastNativeMismatchReconcileRef.current = {
            trackId: event.trackId,
            at: nowMismatch,
          };
          void reconcileNativeTrackRef.current?.(null);
        }
        return;
      }
      const rawPosSec = Math.max(0, (event.positionMs || 0) / 1000);
      const rawDurSec =
        typeof event.durationSec === 'number' && event.durationSec > 0
          ? event.durationSec > 10000
            ? event.durationSec / 1000
            : event.durationSec
          : typeof event.durationMs === 'number' && event.durationMs > 1000
          ? event.durationMs / 1000
          : 0;
      const evtDurSec = rawDurSec > 1 ? rawDurSec : 0;
      if (evtDurSec > 0) {
        engineDurationRef.current = evtDurSec;
      }
      const effRate =
        engineEffectRef.current === 'sped_up'
          ? 1.22
          : engineEffectRef.current === 'slowed_reverb'
          ? 0.85
          : 1;

      if (event.state === 'ERROR') {
        clearSafetyWatchdog();
        endPriorityAudioLoading();
        userIntentPlayRef.current = false;
        shouldAutoPlayRef.current = false;
        userActionIntentRef.current = null;
        engineIsLoadingRef.current = false;
        engineIsPlayingRef.current = false;
        setNativePlaybackFlags({ isPrepared: false, isBuffering: false });
        updateClockAnchor({
          trackId: activeTrackId || '',
          posSec: 0,
          durationSec: evtDurSec > 0 ? evtDurSec : engineDurationRef.current,
          isPlaying: false,
          isAudioFlowing: false,
          playbackRate: effRate,
        });
        setEngineState((prev) => ({
          ...prev,
          isLoading: false,
          isPlaying: false,
          ...(evtDurSec > 0 ? { duration: evtDurSec } : {}),
        }));
        const rawErr = (event as { error?: string }).error || 'TIMEOUT_PREPARE';
        const code = classifyPlaybackErrorCode(rawErr);
        const errTrack = currentTrackRef.current;
        if (isNativeAndroidPlatform() && errTrack) {
          cancelPendingNativeLoad(clientRequestIdRef.current);
          syncNativePlaybackState(errTrack, {
            isPlaying: false,
            streamUrl: '',
            positionSec: 0,
            durationSec: evtDurSec > 0 ? evtDurSec : engineDurationRef.current,
            lyricLine: '',
            nextLyricLine: '',
            lyricWord: '',
            deviceLabel: engineDeviceLabelRef.current,
            playSessionId: playSessionIdRef.current,
            nextTrack: null,
            nextStreamUrl: '',
            force: true,
          });
        }
        if (activeTrackId) {
          updatePlaybackError({
            trackId: activeTrackId,
            code,
            message: rawErr,
          });
        }
        return;
      }

      const isBufferingEvt = event.state === 'BUFFERING' || event.isBuffering === true;
      if (event.state === 'LOADING' || event.isPrepared === false) {
        if (rawPosSec <= 0.1) {
          seekGuardRef.current = null;
        }
        engineIsLoadingRef.current = true;
        engineIsPlayingRef.current = event.isPlaying !== false;
        setNativePlaybackFlags({
          isPrepared: false,
          isBuffering: true,
        });
        lastEngineTimePushAtRef.current = Date.now();
        lastEngineTimePushValRef.current = 0;
        updateClockAnchor({
          trackId: activeTrackId || '',
          posSec: 0,
          durationSec: evtDurSec > 0 ? evtDurSec : engineDurationRef.current,
          isPlaying: event.isPlaying !== false,
          isAudioFlowing: false,
          playbackRate: effRate,
        });
        setEngineState((prev) => ({
          ...prev,
          isLoading: true,
          isPlaying: event.isPlaying !== false,
          currentTime: 0,
          ...(evtDurSec > 0 ? { duration: evtDurSec } : {}),
        }));
        return;
      }

      if (isBufferingEvt) {
        engineIsLoadingRef.current = true;
        engineIsPlayingRef.current = event.isPlaying !== false;
        setNativePlaybackFlags({
          isPrepared: true,
          isBuffering: true,
        });
        const holdPos = rawPosSec > 0 ? rawPosSec : lastEngineTimePushValRef.current;
        updateClockAnchor({
          trackId: activeTrackId || '',
          posSec: holdPos,
          durationSec: evtDurSec > 0 ? evtDurSec : engineDurationRef.current,
          isPlaying: event.isPlaying !== false,
          isAudioFlowing: false,
          playbackRate: effRate,
        });
        setEngineState((prev) => ({
          ...prev,
          isLoading: true,
          isPlaying: event.isPlaying !== false,
          ...(evtDurSec > 0 ? { duration: evtDurSec } : {}),
        }));
        return;
      }

      const guard = seekGuardRef.current;
      const guardLocked = Boolean(
        guard && Date.now() < guard.expiresAt && Math.abs(rawPosSec - guard.targetSec) > 2.5
      );
      if (guard && !guardLocked) {
        seekGuardRef.current = null;
      }
      const posSec = guardLocked && guard ? guard.targetSec : rawPosSec;
      const isPlayingReady =
        event.state === 'PLAYING' &&
        event.isPlaying === true &&
        event.isBuffering !== true;

      if (isPlayingReady) {
        clearSafetyWatchdog();
        if (playbackErrorRef.current) {
          updatePlaybackError(null);
        }
        engineIsLoadingRef.current = false;
        engineIsPlayingRef.current = true;
        const posDidAdvance = posSec > lastEngineTimePushValRef.current + 0.02 || Boolean(guardLocked);
        setNativePlaybackFlags({
          isPrepared: true,
          isBuffering: false,
        });
        updateClockAnchor({
          trackId: activeTrackId || '',
          posSec,
          durationSec: evtDurSec > 0 ? evtDurSec : engineDurationRef.current,
          isPlaying: true,
          isAudioFlowing: posDidAdvance,
          playbackRate: effRate,
        });
        setEngineState((prev) => {
          const nextDur = evtDurSec > 0 ? evtDurSec : prev.duration;
          const clampedPos = nextDur > 0 ? Math.min(posSec, nextDur) : posSec;
          lastEngineTimePushAtRef.current = Date.now();
          lastEngineTimePushValRef.current = clampedPos;
          if (
            !prev.isLoading &&
            prev.isPlaying &&
            Math.abs(prev.currentTime - clampedPos) < 0.05 &&
            prev.duration === nextDur
          ) {
            return prev;
          }
          return {
            ...prev,
            isLoading: false,
            isPlaying: true,
            currentTime: clampedPos,
            ...(nextDur > 0 ? { duration: nextDur } : {}),
          };
        });
      } else if (event.state === 'PAUSED') {
        clearSafetyWatchdog();
        engineIsLoadingRef.current = false;
        engineIsPlayingRef.current = false;
        setNativePlaybackFlags({ isPrepared: true, isBuffering: false });
        updateClockAnchor({
          trackId: activeTrackId || '',
          posSec,
          durationSec: evtDurSec > 0 ? evtDurSec : engineDurationRef.current,
          isPlaying: false,
          isAudioFlowing: false,
          playbackRate: effRate,
        });
        setEngineState((prev) => {
          const nextDur = evtDurSec > 0 ? evtDurSec : prev.duration;
          const clampedPos = nextDur > 0 ? Math.min(posSec, nextDur) : posSec;
          lastEngineTimePushAtRef.current = Date.now();
          lastEngineTimePushValRef.current = clampedPos;
          return {
            ...prev,
            isLoading: false,
            isPlaying: false,
            currentTime: clampedPos,
            ...(nextDur > 0 ? { duration: nextDur } : {}),
          };
        });
      }
    });
    const unsubAutoDisable = soundclubEngine.subscribeEightDAutoDisable((msg) => {
      showAudioToast(msg);
    });
    const unsubPlaybackError = soundclubEngine.subscribePlaybackError((msg) => {
      clearSafetyWatchdog();
      endPriorityAudioLoading();
      userIntentPlayRef.current = false;
      shouldAutoPlayRef.current = false;
      userActionIntentRef.current = null;
      engineIsLoadingRef.current = false;
      engineIsPlayingRef.current = false;
      setEngineState((prev) => ({
        ...prev,
        isLoading: false,
        isPlaying: false,
      }));
      const activeId = currentTrackRef.current?.id;
      if (activeId) {
        updatePlaybackError({
          trackId: activeId,
          code: classifyPlaybackErrorCode(msg),
          message: msg,
        });
      }
      showAudioToast(msg, 5200);
    });
    return () => {
      clearSafetyWatchdog();
      soundclubEngine.setBackupStreamResolver(null);
      unsubEngine();
      unsubNativeState();
      unsubAutoDisable();
      unsubPlaybackError();
    };
  }, [applyPendingResumeSeekIfNeeded, applySeekGuard, clearSafetyWatchdog, endPriorityAudioLoading, showAudioToast, syncUiIfEngineAdvancedTrack, updateClockAnchor, updatePlaybackError]);

  useEffect(() => {
    const isHidden = typeof document !== 'undefined' && document.hidden;
    if (!engineState.isPlaying || isHidden) {
      return;
    }
    let rafId = 0;
    const projectTick = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      const anchor = clockAnchorRef.current;
      if (anchor.trackId && anchor.isPlaying && anchor.isAudioFlowing) {
        const nowPerf = typeof performance !== 'undefined' ? performance.now() : Date.now();
        const nativeAdv = getLastAdvancePerfMs();
        const lastAdv = nativeAdv > 0 ? Math.max(nativeAdv, anchor.atMs) : anchor.atMs;
        const liveMs = computeFreshExtrapolatedPositionMs({
          anchorPosMs: Math.round(anchor.posSec * 1000),
          anchorPerfMs: anchor.atMs,
          lastAdvancePerfMs: lastAdv,
          nowPerfMs: nowPerf,
          playing: anchor.isPlaying,
          buffering: !anchor.isAudioFlowing,
          rate: anchor.playbackRate,
          durationMs: anchor.durationSec > 0 ? Math.round(anchor.durationSec * 1000) : undefined,
        });
        const projected = liveMs / 1000;
        setDisplayTimeSec((cur) => (Math.abs(cur - projected) < 0.025 ? cur : projected));
      }
      rafId = window.requestAnimationFrame(projectTick);
    };
    rafId = window.requestAnimationFrame(projectTick);
    const onVisibility = () => {
      if (!document.hidden) {
        const anchor = clockAnchorRef.current;
        if (anchor.trackId && anchor.posSec >= 0) {
          setDisplayTimeSec((cur) => (Math.abs(cur - anchor.posSec) < 0.02 ? cur : anchor.posSec));
        }
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.cancelAnimationFrame(rafId);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [engineState.isPlaying]);

  const handleChangeMasterVolume = useCallback((vol: number) => {
    const clamped = Math.max(
      0,
      Math.min(1, Number.isFinite(vol) ? vol : masterVolumeRef.current)
    );
    masterVolumeRef.current = clamped;
    setMasterVolume(clamped);
    try {
      localStorage.setItem(STORAGE_VOLUME_KEY, String(clamped));
    } catch {
      // ignore
    }
    soundclubEngine.setMasterVolume(clamped);
  }, []);

  // Sync real-time useAudioOutputDevice status with soundclubEngine
  useEffect(() => {
    soundclubEngine.syncDetectedAudioDevice({
      isHeadsetConnected: audioOutputDevice.isHeadsetConnected,
      deviceLabel: audioOutputDevice.deviceLabel,
      outputCount: audioOutputDevice.outputCount,
      hasHiddenLabels: audioOutputDevice.hasHiddenLabels,
    });
  }, [
    audioOutputDevice.isHeadsetConnected,
    audioOutputDevice.deviceLabel,
    audioOutputDevice.outputCount,
    audioOutputDevice.hasHiddenLabels,
  ]);

  // Persist playlists, liked songs, & search history in localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_PLAYLISTS_KEY, JSON.stringify(playlists));
    } catch {
      // ignore storage quota errors
    }
  }, [playlists]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_LIKED_KEY, JSON.stringify(likedTracks));
    } catch {
      // ignore
    }
  }, [likedTracks]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_HISTORY_KEY, JSON.stringify(searchHistory));
    } catch {
      // ignore
    }
  }, [searchHistory]);

  const likedTrackIds = useMemo(
    () => new Set(likedTracks.map((t) => t.id)),
    [likedTracks]
  );

  // Real-time >70% completion detector & 1s MediaSession position sync via isolated progress listener (zero App re-renders)
  const lastMediaPosSyncRef = useRef(0);
  const lastEngineTimePushAtRef = useRef(0);
  const lastEngineTimePushValRef = useRef(-1);

  const handleSeekTo = useCallback(
    (rawTargetSec: number) => {
      const curTrack = currentTrackRef.current;
      const dur =
        engineDurationRef.current > 1
          ? engineDurationRef.current
          : curTrack?.officialDuration && curTrack.officialDuration > 1
          ? curTrack.officialDuration
          : curTrack?.duration && curTrack.duration > 1
          ? curTrack.duration
          : 0;
      const safeRaw = Number.isFinite(rawTargetSec) ? Math.max(0, rawTargetSec) : 0;
      const targetSec = dur > 1 ? Math.max(0, Math.min(dur - 0.5, safeRaw)) : safeRaw;

      seekGuardRef.current = {
        targetSec,
        expiresAt: Date.now() + 1000,
      };
      lastEngineTimePushAtRef.current = Date.now();
      lastEngineTimePushValRef.current = targetSec;
      const effRate =
        engineEffectRef.current === 'sped_up'
          ? 1.22
          : engineEffectRef.current === 'slowed_reverb'
          ? 0.85
          : 1;
      updateClockAnchor({
        trackId: curTrack?.id || '',
        posSec: targetSec,
        durationSec: dur,
        playbackRate: effRate,
      });
      if (curTrack && playSessionRef.current.trackId === curTrack.id) {
        playSessionRef.current.maxSec = Math.max(playSessionRef.current.maxSec, targetSec);
      }
      setEngineState((prev) => ({
        ...prev,
        currentTime: targetSec,
      }));
      if (
        curTrack &&
        restoredSessionTrackIdRef.current === curTrack.id &&
        !soundclubEngine.hasActiveSourceForTrack(curTrack.id)
      ) {
        pendingResumeSeekRef.current = {
          trackId: curTrack.id,
          sec: targetSec,
          expiresAt: 0,
        };
      }
      soundclubEngine.seekTo(targetSec);
      persistLastPlaybackNow(targetSec, curTrack);
      dispatchLyricClockSnap(targetSec, engineEffectRef.current);
      if (dur > 0) {
        const effectiveRate =
          engineEffectRef.current === 'sped_up'
            ? 1.22
            : engineEffectRef.current === 'slowed_reverb'
            ? 0.85
            : 1;
        syncMediaSessionPosition(dur, targetSec, effectiveRate);
      }
    },
    [dispatchLyricClockSnap]
  );

  const handleToggleSmartHook = useCallback(() => {
    const next = !engineState.smartHookActive;
    soundclubEngine.setSmartHookEnabled(next);
    if (next) {
      const dur =
        engineDurationRef.current > 20
          ? engineDurationRef.current
          : currentTrackRef.current?.duration || 210;
      const chorusSec = detectChorusTimestampSec(activeTrackLyricsRef.current, dur);
      handleSeekTo(chorusSec);
      const mins = Math.floor(chorusSec / 60);
      const secs = Math.floor(chorusSec % 60);
      showAudioToast(
        `Putar Reff Saja · Lompat ke reff (${mins}:${String(secs).padStart(2, '0')})`
      );
      return;
    }
    dispatchLyricClockSnap(soundclubEngine.getLiveLyricsClock().time, engineEffectRef.current);
    showAudioToast('Mode Putar Reff Saja dimatikan');
  }, [dispatchLyricClockSnap, engineState.smartHookActive, handleSeekTo, showAudioToast]);

  useEffect(() => {
    return soundclubEngine.subscribeProgress((progress) => {
      const { currentTime, duration } = progress;
      const progTrackId = progress.trackId;
      if (
        !progTrackId &&
        restoredSessionTrackIdRef.current &&
        currentTrackRef.current?.id === restoredSessionTrackIdRef.current
      ) {
        return;
      }
      if (progTrackId && currentTrackRef.current?.id && progTrackId !== currentTrackRef.current.id) {
        const synced = syncUiIfEngineAdvancedTrack(
          progTrackId,
          soundclubEngine.getActiveSessionId(),
          soundclubEngine.getSnapshot().isPlaying
        );
        if (!synced) {
          return;
        }
      }
      if (duration > 0) {
        engineDurationRef.current = duration;
      }
      const guard = seekGuardRef.current;
      if (guard) {
        if (Date.now() >= guard.expiresAt) {
          seekGuardRef.current = null;
        } else if (Math.abs(currentTime - guard.targetSec) > 2.5) {
          return;
        } else {
          seekGuardRef.current = null;
        }
      }
      const nowMs = Date.now();
      const activeTrackMeta = currentTrackRef.current as
        | (Track & { durationSec?: number })
        | null;
      const fallbackTrackDur =
        activeTrackMeta?.durationSec ||
        activeTrackMeta?.officialDuration ||
        activeTrackMeta?.duration ||
        0;
      const resolvedProgressDuration = duration > 0 ? duration : fallbackTrackDur;
      if (resolvedProgressDuration > 0 && engineDurationRef.current <= 0) {
        engineDurationRef.current = resolvedProgressDuration;
      }
      const clampedCurrentTime =
        resolvedProgressDuration > 0
          ? Math.min(Math.max(0, currentTime), resolvedProgressDuration)
          : Math.max(0, currentTime);
      if (
        currentTrackRef.current &&
        restoredSessionTrackIdRef.current !== currentTrackRef.current.id &&
        (engineIsPlayingRef.current || clampedCurrentTime > 0.5) &&
        nowMs - lastPlaybackPersistAtRef.current >= 2500
      ) {
        persistLastPlaybackNow(clampedCurrentTime, currentTrackRef.current);
      }
      const shouldPushLoadingTransition =
        clampedCurrentTime > 0.05 && engineIsLoadingRef.current && userIntentPlayRef.current !== false;
      const minPushIntervalMs = fullPlayerOpenRef.current ? 80 : 120;
      const minPushDeltaSec = fullPlayerOpenRef.current ? 0.15 : 0.25;
      const shouldPushLiveTime =
        nowMs - lastEngineTimePushAtRef.current >= minPushIntervalMs ||
        Math.abs(clampedCurrentTime - lastEngineTimePushValRef.current) >= minPushDeltaSec;

      const liveSnapForProg = soundclubEngine.getSnapshot();
      const shouldRecoverFromStaleError =
        clampedCurrentTime > 0.15 &&
        liveSnapForProg.isPlaying &&
        Boolean(
          playbackErrorRef.current &&
            currentTrackRef.current &&
            playbackErrorRef.current.trackId === currentTrackRef.current.id
        );
      if (shouldPushLoadingTransition || shouldRecoverFromStaleError) {
        clearSafetyWatchdog();
        endPriorityAudioLoading();
        if (
          playbackErrorRef.current &&
          currentTrackRef.current &&
          playbackErrorRef.current.trackId === currentTrackRef.current.id
        ) {
          updatePlaybackError(null);
        }
        if (!isNativeAndroidPlatform()) {
          setNativePlaybackFlags({ isPrepared: true, isBuffering: false });
        }
        engineIsLoadingRef.current = false;
        engineIsPlayingRef.current = true;
        lastEngineTimePushAtRef.current = nowMs;
        lastEngineTimePushValRef.current = clampedCurrentTime;
        const effRate =
          engineEffectRef.current === 'sped_up'
            ? 1.22
            : engineEffectRef.current === 'slowed_reverb'
            ? 0.85
            : 1;
        updateClockAnchor({
          trackId: currentTrackRef.current?.id || '',
          posSec: clampedCurrentTime,
          durationSec: resolvedProgressDuration,
          isPlaying: true,
          isAudioFlowing: true,
          playbackRate: effRate,
        });
        setEngineState((prev) => ({
          ...prev,
          isLoading: false,
          isPlaying: true,
          currentTime: clampedCurrentTime,
          ...(resolvedProgressDuration > 0 ? { duration: resolvedProgressDuration } : {}),
        }));
      } else if (shouldPushLiveTime) {
        lastEngineTimePushAtRef.current = nowMs;
        lastEngineTimePushValRef.current = clampedCurrentTime;
        const effRate =
          engineEffectRef.current === 'sped_up'
            ? 1.22
            : engineEffectRef.current === 'slowed_reverb'
            ? 0.85
            : 1;
        updateClockAnchor({
          trackId: currentTrackRef.current?.id || '',
          posSec: clampedCurrentTime,
          durationSec: resolvedProgressDuration,
          isPlaying: engineIsPlayingRef.current,
          isAudioFlowing:
            (engineIsPlayingRef.current && !engineIsLoadingRef.current) ||
            (clampedCurrentTime > 0.05 && engineIsPlayingRef.current),
          playbackRate: effRate,
        });
        setEngineState((prev) => {
          const nextDur =
            duration > 0
              ? duration
              : prev.duration > 0
              ? prev.duration
              : fallbackTrackDur;
          const nextTime = nextDur > 0 ? Math.min(clampedCurrentTime, nextDur) : clampedCurrentTime;
          if (Math.abs(prev.currentTime - nextTime) < 0.05 && prev.duration === nextDur) {
            return prev;
          }
          return {
            ...prev,
            currentTime: nextTime,
            ...(nextDur > 0 ? { duration: nextDur } : {}),
          };
        });
      }
      const track = currentTrackRef.current;
      if (!track) return;

      const session = playSessionRef.current;
      const effectiveDur =
        duration > 10
          ? duration
          : engineDurationRef.current > 10
          ? engineDurationRef.current
          : track.duration || 210;

      if (session.trackId === track.id) {
        session.maxSec = Math.max(session.maxSec, currentTime || 0);
        session.duration = effectiveDur;
        if (!engineIsLoadingRef.current && (engineIsPlayingRef.current || currentTime > 0.3)) {
          session.ready = true;
        }
        if (!session.started && session.maxSec > 3) {
          session.started = true;
          const nextProfile = recordTasteTrackStart(track, tasteProfileRef.current);
          tasteProfileRef.current = nextProfile;
          setTasteProfile(nextProfile);
        }
        if (!session.completed65 && effectiveDur > 20 && session.maxSec / effectiveDur >= 0.65) {
          session.completed65 = true;
          const nextProfile = recordTasteTrackCompletion(track, tasteProfileRef.current);
          tasteProfileRef.current = nextProfile;
          setTasteProfile(nextProfile);
        }
        if (!session.completed75 && effectiveDur > 20 && session.maxSec / effectiveDur >= 0.75) {
          session.completed75 = true;
          recordSessionEngagement(track, 'complete');
        }
        if (!session.credited && effectiveDur > 20 && session.maxSec / effectiveDur > 0.7) {
          session.credited = true;
          setUserTaste(recordTrackCompletionOrLike(track, engineEffectRef.current, null));
        }
      }

      const lines = activeTrackLyricsRef.current;
      const canShowLyricsNow =
        engineIsPlayingRef.current &&
        !engineIsLoadingRef.current &&
        currentTime > 0.2;
      let activeLyricLine = '';
      let nextLyricLine = '';
      let activeLyricWord = '';
      if (canShowLyricsNow && lines.length > 0) {
        const timeline = evaluateLyricsTimeline(lines, currentTime, effectiveDur);
        if (timeline.mode === 'line' && timeline.activeIndex >= 0) {
          const activeLineObj = lines[timeline.activeIndex];
          activeLyricLine = activeLineObj?.text?.trim() || '';
          nextLyricLine = lines[timeline.activeIndex + 1]?.text?.trim() || '';
          if (activeLineObj?.words && activeLineObj.words.length > 0) {
            const matchedWord = activeLineObj.words.find(
              (w) => currentTime >= w.startTime && currentTime <= w.endTime
            );
            if (matchedWord) {
              activeLyricWord = matchedWord.text.trim();
            } else {
              for (let wi = activeLineObj.words.length - 1; wi >= 0; wi--) {
                if (currentTime >= activeLineObj.words[wi].startTime) {
                  activeLyricWord = activeLineObj.words[wi].text.trim();
                  break;
                }
              }
            }
          }
        } else {
          const upcomingIdx = Math.max(0, timeline.activeIndex + 1);
          nextLyricLine = lines[upcomingIdx]?.text?.trim() || '';
        }
        syncNativeLyricLine(activeLyricLine, nextLyricLine, activeLyricWord);
      } else {
        syncNativeLyricLine('', '', '');
      }

      if (effectiveDur > 0) {
        const now = Date.now();
        if (now - lastMediaPosSyncRef.current >= 900) {
          lastMediaPosSyncRef.current = now;
          const clock = soundclubEngine.getLiveLyricsClock();
          const effectiveRate =
            engineEffectRef.current === 'sped_up'
              ? 1.22
              : engineEffectRef.current === 'slowed_reverb'
              ? 0.85
              : clock.playbackRate || 1;
          const isActivePlayingNow = engineIsPlayingRef.current || clock.isPlaying;
          syncMediaSessionPlaybackState(isActivePlayingNow);
          syncMediaSessionPosition(effectiveDur, currentTime, effectiveRate, isActivePlayingNow);
          const idx = queueRef.current.findIndex((t) => t.id === track.id);
          const suppressNativeNext =
            repeatModeRef.current === 'one' || sleepTimerRef.current?.preset === 'end_of_track';
          const nextItem =
            suppressNativeNext
              ? null
              : idx >= 0 && queueRef.current[idx + 1]
              ? queueRef.current[idx + 1]
              : queueRef.current[0] || null;
          const nextTrack = nextItem && nextItem.id !== track.id ? nextItem : null;
          const nextCached = nextTrack ? getCachedPlayableTrack(nextTrack) : null;
          syncNativePlaybackState(track, {
            isPlaying: isActivePlayingNow,
            streamUrl: soundclubEngine.getActiveStreamUrl() || track.streamUrl || '',
            backupUrls: track.fallbackUrls || [],
            ...(track.streamHeaders ? { headers: track.streamHeaders } : {}),
            positionSec: currentTime,
            durationSec: effectiveDur,
            playbackSpeed: effectiveRate,
            lyricLine: canShowLyricsNow ? activeLyricLine : '',
            nextLyricLine: canShowLyricsNow ? nextLyricLine : '',
            lyricWord: canShowLyricsNow ? activeLyricWord : '',
            deviceLabel: engineDeviceLabelRef.current,
            playSessionId: playSessionIdRef.current,
            nextTrack,
            nextStreamUrl: nextCached?.streamUrl || '',
            nextHeaders: nextCached?.streamHeaders,
          });
        }
      }
    });
  }, []);

  const handleToggleLike = useCallback(
    (track: Track) => {
      const wasLiked = likedTracks.some((t) => t.id === track.id);
      setLikedTracks((prev) => {
        const exists = prev.some((t) => t.id === track.id);
        if (exists) {
          return prev.filter((t) => t.id !== track.id);
        }
        return [track, ...prev];
      });
      const nextProfile = recordTasteTrackLike(track, !wasLiked, tasteProfileRef.current);
      tasteProfileRef.current = nextProfile;
      setTasteProfile(nextProfile);
      if (!wasLiked) {
        recordSessionEngagement(track, 'like');
        setUserTaste(recordTrackCompletionOrLike(track, engineState.effect, null));
      }
    },
    [likedTracks, engineState.effect]
  );

  const [personalizedShelves, setPersonalizedShelves] = useState<PersonalizedHomeShelves>(() =>
    buildPersonalizedHomeShelves(tasteProfileRef.current, likedTracksRef.current)
  );

  useEffect(() => {
    setPersonalizedShelves(buildPersonalizedHomeShelves(tasteProfile, likedTracks));
  }, [tasteProfile, likedTracks]);

  useEffect(() => {
    pendingHomeSnapshotRef.current = {
      selectedMood,
      homeTracks,
      personalizedTracks,
      selectedEra,
      eraTracks,
      personalizedShelves,
    };
    if (homeSnapshotTimerRef.current !== null) {
      window.clearTimeout(homeSnapshotTimerRef.current);
    }
    homeSnapshotTimerRef.current = window.setTimeout(() => {
      flushHomeSnapshotWrite();
    }, 8500);

    if (typeof document === 'undefined' || !document.hidden) {
      prewarmTopCoverArt(
        [
          ...(personalizedShelves.topShelfTracks || []),
          ...homeTracks,
          ...personalizedTracks,
          ...eraTracks,
        ],
        24
      );
    }
  }, [
    selectedMood,
    homeTracks,
    personalizedTracks,
    selectedEra,
    eraTracks,
    personalizedShelves,
    flushHomeSnapshotWrite,
  ]);

  const topUpQueueTailInBackground = useCallback(
    (seedTrack: Track, contextId: number, allowWhenHidden = false): Promise<void> => {
      if (queueIsCustomPlaylistRef.current) {
        return Promise.resolve();
      }
      if (
        queueTopUpInFlightRef.current &&
        queueTopUpInFlightRef.current.contextId === contextId
      ) {
        return queueTopUpInFlightRef.current.promise;
      }
      if (!allowWhenHidden && typeof document !== 'undefined' && document.hidden) {
        return Promise.resolve();
      }
      if (!allowWhenHidden && isPriorityAudioLoadingRef.current) {
        return Promise.resolve();
      }

      const chainedSeed =
        selectNextRadioSeedTrack(seedTrack, [
          ...queueRef.current,
          ...viralTracksRef.current,
          ...personalizedTracksRef.current,
        ]) || seedTrack;

      const inflightPromise = Promise.allSettled([
        fetchCohesiveSmartNextCandidates(
          chainedSeed,
          recentTrackIdsRef.current,
          recentCoreTitlesRef.current,
          tasteProfileRef.current,
          undefined,
          allowWhenHidden ? { allowWhileHiddenPlayback: true } : undefined
        ),
        fetchSmartAutoDjExpansion(chainedSeed, userTasteRef.current, queueRef.current, {
          playedTrackIds: playedTrackIdsRef.current,
          playedNormalizedTitles: playedNormalizedTitlesRef.current,
          likedTracks: likedTracksRef.current,
        }),
      ])
        .then(([smartRes, djRes]) => {
          if (contextId !== queueContextIdRef.current) return;
          const seedBucket = classifyTrackDNA(seedTrack).languageBucket;
          const smartCandidates = smartRes.status === 'fulfilled' ? smartRes.value : [];
          const djExpanded = djRes.status === 'fulfilled' ? djRes.value.slice(1) : [];
          const curIdx = currentQueueIndexRef.current;
          const curUpcoming = queueRef.current
            .slice(Math.max(1, curIdx + 1))
            .filter(
              (t) =>
                !isTrackSessionBanned(t) &&
                !areTracksSameSong(t, seedTrack) &&
                (seedBucket === 'unknown' || classifyTrackDNA(t).languageBucket === seedBucket)
            );
          const combinedCandidates = deduplicateTracks([...smartCandidates, ...djExpanded]);
          const strictMerged = combinedCandidates.filter(
            (t) =>
              !isTrackSessionBanned(t) &&
              !areTracksSameSong(t, seedTrack) &&
              (seedBucket === 'unknown' || classifyTrackDNA(t).languageBucket === seedBucket) &&
              isHitQualityRadioTrack(t, seedTrack)
          );
          const mergedPool =
            strictMerged.length > 0
              ? strictMerged
              : combinedCandidates.filter(
                  (t) => !isTrackSessionBanned(t) && !areTracksSameSong(t, seedTrack)
                );
          if (mergedPool.length === 0) return;

          const cohesiveUnplayedCount = countCohesiveUnplayedTracks(
            seedTrack,
            curUpcoming,
            recentTrackIdsRef.current,
            recentCoreTitlesRef.current
          );

          const cohesiveOrdered = buildCohesiveSmartQueue(
            seedTrack,
            [...curUpcoming, ...mergedPool],
            recentTrackIdsRef.current,
            18,
            recentCoreTitlesRef.current,
            tasteProfileRef.current
          ).slice(1);

          if (
            currentTrackRef.current?.id === seedTrack.id &&
            cohesiveUnplayedCount < 12 &&
            cohesiveOrdered.length > 0
          ) {
            const upcomingList = engineState.autoDjMixActive
              ? sortTracksForAutoDjMix(seedTrack, cohesiveOrdered)
              : cohesiveOrdered;
            const prefix = queueRef.current.slice(0, Math.max(0, curIdx) + 1);
            const basePrefix = prefix.length > 0 ? prefix : [seedTrack];
            syncQueue([...basePrefix, ...upcomingList]);
            return;
          }

          const appendedQueue = appendRecommendationsToQueueTail(
            queueRef.current,
            buildCohesiveSmartQueue(
              seedTrack,
              mergedPool,
              recentTrackIdsRef.current,
              14,
              recentCoreTitlesRef.current,
              tasteProfileRef.current
            ).slice(1),
            {
              playedTrackIds: playedTrackIdsRef.current,
              playedNormalizedTitles: playedNormalizedTitlesRef.current,
            }
          );
          if (appendedQueue !== queueRef.current) {
            syncQueue(appendedQueue);
          }
        })
        .catch(() => {})
        .finally(() => {
          if (queueTopUpInFlightRef.current?.promise === inflightPromise) {
            queueTopUpInFlightRef.current = null;
          }
        });
      queueTopUpInFlightRef.current = { contextId, promise: inflightPromise };
      return inflightPromise;
    },
    [engineState.autoDjMixActive, syncQueue]
  );

  const scheduleQueueHydrationDebounced = useCallback(
    (seedTrack: Track, contextId: number) => {
      if (queueIsCustomPlaylistRef.current) return;
      if (queueDebounceTimerRef.current !== null) {
        window.clearTimeout(queueDebounceTimerRef.current);
        queueDebounceTimerRef.current = null;
      }
      queueDebounceTimerRef.current = window.setTimeout(() => {
        queueDebounceTimerRef.current = null;
        if (contextId !== queueContextIdRef.current) return;
        if (currentTrackRef.current?.id !== seedTrack.id) return;
        topUpQueueTailInBackground(seedTrack, contextId);
      }, 350);
    },
    [topUpQueueTailInBackground]
  );

  const refreshUpcomingQueueStreamsRef = useRef<
    | ((
        anchorTrack?: Track | null,
        activeList?: Track[],
        signal?: AbortSignal,
        forceWhileHidden?: boolean
      ) => Promise<void>)
    | null
  >(null);

  const startLockedTrackPlayback = useCallback(
    (
      track: Track,
      effectOverride?: SoundEffectMode,
      debounceMs = 0,
      options?: {
        transitionMode?: 'manual' | 'auto_crossfade';
        direction?: 1 | -1;
        bypassCache?: boolean;
        bypassCircuitBreaker?: boolean;
        skipPrewarm?: boolean;
        excludeUrls?: string[];
        excludeProviders?: string[];
        isWatchdogRetry?: boolean;
      }
    ) => {
      // Evaluate early-skip penalty (<20s elapsed) and legacy quick-skip (<15s) only if track started playing
      const prevTrack = currentTrackRef.current;
      const prevSession = playSessionRef.current;
      if (
        prevTrack &&
        prevTrack.id !== track.id &&
        prevSession.trackId === prevTrack.id &&
        prevSession.ready &&
        prevSession.maxSec >= 0.4
      ) {
        const prevEffectiveDur = prevSession.duration > 10 ? prevSession.duration : prevTrack.duration || 210;
        const listenRatio = prevEffectiveDur > 0 ? prevSession.maxSec / prevEffectiveDur : 0;
        if (!prevSession.completed65 && listenRatio >= 0.6) {
          const partialProfile = recordTastePartialListen(
            prevTrack,
            listenRatio,
            tasteProfileRef.current
          );
          tasteProfileRef.current = partialProfile;
          setTasteProfile(partialProfile);
        }
        if (!prevSession.completed65 && !prevSession.earlySkipPenalized && prevSession.maxSec < 20) {
          prevSession.earlySkipPenalized = true;
          const nextProfile = recordTasteTrackEarlySkip(prevTrack, tasteProfileRef.current);
          tasteProfileRef.current = nextProfile;
          setTasteProfile(nextProfile);
        }
        if (!prevSession.credited && !prevSession.penalized && prevSession.maxSec < 12) {
          prevSession.penalized = true;
          recordSessionPlayedTrack(prevTrack, true);
          const skipResult = recordSessionSkipPenalty(prevTrack, prevSession.maxSec);
          setUserTaste(recordTrackQuickSkip(prevTrack, null));
          const isBurstSkip = Date.now() - lastTrackDispatchAtRef.current < 350;
          if (!isBurstSkip && !queueIsCustomPlaylistRef.current && queueRef.current.length > 1) {
            const cooldownActive =
              skipResult.artistCooldownTriggered ||
              skipResult.subGenreCooldownTriggered ||
              skipResult.shouldRerankQueue ||
              skipResult.shouldPivotSiblingSubGenre;
            const nextBucket = classifyTrackDNA(track).languageBucket;
            const remainingPool = queueRef.current.filter(
              (t) =>
                t.id !== track.id &&
                classifyTrackDNA(t).languageBucket === nextBucket &&
                isHitQualityRadioTrack(t, track) &&
                !(
                  (skipResult.artistCooldownTriggered || skipResult.subGenreCooldownTriggered) &&
                  isTrackInSessionCooldown(t)
                )
            );
            const reranked = buildCohesiveSmartQueue(
              track,
              remainingPool,
              recentTrackIdsRef.current,
              15,
              recentCoreTitlesRef.current,
              tasteProfileRef.current
            );
            currentQueueIndexRef.current = 0;
            syncQueue(reranked);
            void setUpNextQueue([]);
            void refreshUpcomingQueueStreamsRef.current?.(track, reranked);
            if (skipResult.shouldPivotSiblingSubGenre || cooldownActive || reranked.length - 1 < 6) {
              const pivotCtxId = queueContextIdRef.current;
              void fetchCohesiveSmartNextCandidates(
                track,
                recentTrackIdsRef.current,
                recentCoreTitlesRef.current,
                tasteProfileRef.current,
                skipResult.adjacentSubGenres
              )
                .then((freshCands) => {
                  if (pivotCtxId !== queueContextIdRef.current) return;
                  if (currentTrackRef.current?.id !== track.id) return;
                  if (freshCands.length === 0) return;
                  const curIdx = currentQueueIndexRef.current;
                  const curUpcoming = queueRef.current.slice(Math.max(1, curIdx + 1));
                  const nonCooldownUpcoming = curUpcoming.filter(
                    (t) =>
                      classifyTrackDNA(t).languageBucket === nextBucket &&
                      isHitQualityRadioTrack(t, track) &&
                      !isTrackInSessionCooldown(t)
                  );
                  const filteredFresh = freshCands.filter(
                    (t) =>
                      classifyTrackDNA(t).languageBucket === nextBucket &&
                      isHitQualityRadioTrack(t, track)
                  );
                  const merged = buildCohesiveSmartQueue(
                    track,
                    [...nonCooldownUpcoming, ...filteredFresh],
                    recentTrackIdsRef.current,
                    15,
                    recentCoreTitlesRef.current,
                    tasteProfileRef.current
                  ).slice(1);
                  if (merged.length > 0) {
                    const updatedQueue = [track, ...merged];
                    syncQueue(updatedQueue);
                    void refreshUpcomingQueueStreamsRef.current?.(track, updatedQueue);
                  }
                })
                .catch(() => {});
            }
          }
        }
      }

      if (prevTrack && prevTrack.id !== track.id) {
        if ((options?.direction ?? 1) === 1) {
          historyStackRef.current = pushPlayHistoryTrack(historyStackRef.current, prevTrack);
          persistAndSyncPlayHistory(historyStackRef.current);
        }
        recordSessionPlayedTrack(prevTrack, true);
        playedTrackIdsRef.current.add(prevTrack.id);
        const prevTitleKey = normalizeTitleDedupeKey(prevTrack.title, prevTrack.artist);
        if (prevTitleKey) playedNormalizedTitlesRef.current.add(prevTitleKey);
      }

      seekGuardRef.current = null;
      markNativeTransitionDirection((options?.direction ?? 1) === -1 ? -1 : 1);

      recordSessionPlayedTrack(track, true);
      playedTrackIdsRef.current.add(track.id);
      pushRecentTrackId(track.id, track.title, track.artist);
      const currentTitleKey = normalizeTitleDedupeKey(track.title, track.artist);
      if (currentTitleKey) {
        playedNormalizedTitlesRef.current.add(currentTitleKey);
      }
      if (!queueIsCustomPlaylistRef.current && queueRef.current.length > 1) {
        const curIdx = Math.max(0, currentQueueIndexRef.current);
        const prefix = queueRef.current.slice(0, curIdx + 1);
        const filteredTail = queueRef.current
          .slice(curIdx + 1)
          .filter(
            (item) =>
              !areTracksSameSong(item, track) &&
              !(prevTrack && areTracksSameSong(item, prevTrack))
          );
        if (filteredTail.length !== queueRef.current.length - (curIdx + 1)) {
          syncQueue([...prefix, ...filteredTail]);
        }
      }

      if (skipDebounceTimerRef.current !== null) {
        window.clearTimeout(skipDebounceTimerRef.current);
        skipDebounceTimerRef.current = null;
      }
      if (lyricsDebounceTimerRef.current !== null) {
        window.clearTimeout(lyricsDebounceTimerRef.current);
        lyricsDebounceTimerRef.current = null;
      }
      if (!options?.isWatchdogRetry) {
        clearSafetyWatchdog();
      }
      updatePlaybackError(null);
      if (!options?.isWatchdogRetry) {
        failedUrlsForTrackRef.current = {
          trackId: track.id,
          urls: new Set<string>(options?.excludeUrls || []),
          providers: new Set<string>(options?.excludeProviders || []),
        };
      } else if (options?.excludeUrls?.length || options?.excludeProviders?.length) {
        if (failedUrlsForTrackRef.current.trackId !== track.id) {
          failedUrlsForTrackRef.current = {
            trackId: track.id,
            urls: new Set<string>(),
            providers: new Set<string>(),
          };
        }
        options?.excludeUrls?.forEach((u) => {
          if (u) failedUrlsForTrackRef.current.urls.add(u);
        });
        options?.excludeProviders?.forEach((p) => {
          if (p) failedUrlsForTrackRef.current.providers.add(p);
        });
      }
      beginPriorityAudioLoading();
      const prevClientReqId = clientRequestIdRef.current;
      const clientReqId = ++clientRequestIdRef.current;
      if (isNativeAndroidPlatform() && prevTrack && prevTrack.id !== track.id) {
        cancelPendingNativeLoad(prevClientReqId);
      }
      const requestGen = ++playGenerationRef.current;
      const sessionId = ++playSessionIdRef.current;
      playAbortControllerRef.current?.abort();
      lyricsAbortControllerRef.current?.abort();
      const controller = new AbortController();
      playAbortControllerRef.current = controller;
      const lyricsController = new AbortController();
      lyricsAbortControllerRef.current = lyricsController;

      if (!options?.isWatchdogRetry) {
        const watchedSessionRoot = sessionId;
        const watchedGenRoot = requestGen;
        safetyWatchdogRef.current = startSafetyWatchdogTimers({
          isCurrent: () => {
            if (currentTrackRef.current?.id !== track.id || !userIntentPlayRef.current) {
              return false;
            }
            const liveSnap = soundclubEngine.getSnapshot();
            if ((liveSnap.isPlaying && !liveSnap.isLoading) || liveSnap.currentTime > 0.25) {
              return false;
            }
            return (
              (engineIsLoadingRef.current || isPriorityAudioLoadingRef.current) &&
              (playSessionIdRef.current === watchedSessionRoot ||
                playGenerationRef.current === watchedGenRoot + 1)
            );
          },
          onFirstTimeout: () => {
            const liveSnap = soundclubEngine.getSnapshot();
            if ((liveSnap.isPlaying && !liveSnap.isLoading) || liveSnap.currentTime > 0.25) {
              clearSafetyWatchdog();
              endPriorityAudioLoading();
              updatePlaybackError(null);
              return;
            }
            const badUrl = (currentTrackRef.current?.streamUrl || '').trim();
            if (failedUrlsForTrackRef.current.trackId !== track.id) {
              failedUrlsForTrackRef.current = {
                trackId: track.id,
                urls: new Set<string>(),
                providers: new Set<string>(),
              };
            }
            if (badUrl) {
              failedUrlsForTrackRef.current.urls.add(badUrl);
              const inferredProvider = inferAudioProviderFromUrl(badUrl);
              if (inferredProvider) {
                failedUrlsForTrackRef.current.providers.add(inferredProvider);
              }
              evictStreamCacheUrl(badUrl, track);
              evictCatalogStreamCacheUrl(badUrl, track);
            }
            const excludeUrls = Array.from(failedUrlsForTrackRef.current.urls);
            const excludeProviders = Array.from(failedUrlsForTrackRef.current.providers);
            if (isNativeAndroidPlatform()) {
              cancelPendingNativeLoad(clientRequestIdRef.current);
            }
            startLockedTrackPlaybackRef.current?.(track, effectOverride, 0, {
              transitionMode: options?.transitionMode ?? 'manual',
              direction: options?.direction ?? 1,
              bypassCache: true,
              bypassCircuitBreaker: true,
              skipPrewarm: true,
              excludeUrls,
              excludeProviders,
              isWatchdogRetry: true,
            });
          },
          onFinalTimeout: () => {
            const liveSnap = soundclubEngine.getSnapshot();
            if ((liveSnap.isPlaying && !liveSnap.isLoading) || liveSnap.currentTime > 0.25) {
              clearSafetyWatchdog();
              endPriorityAudioLoading();
              engineIsLoadingRef.current = false;
              engineIsPlayingRef.current = true;
              if (!isNativeAndroidPlatform()) {
                setNativePlaybackFlags({ isPrepared: true, isBuffering: false });
              }
              updatePlaybackError(null);
              setEngineState((prev) => ({
                ...prev,
                isLoading: false,
                isPlaying: true,
              }));
              return;
            }
            const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
            const code = isOffline
              ? 'OFFLINE'
              : currentTrackRef.current?.streamUrl ||
                (!isNativeAndroidPlatform() &&
                  (currentTrackRef.current?.candidateVideoIds?.length ||
                    currentTrackRef.current?.pipedVideoId))
              ? 'TIMEOUT_PREPARE'
              : 'TIMEOUT_RESOLVE';
            playGenerationRef.current += 1;
            playAbortControllerRef.current?.abort();
            soundclubEngine.pausePlayback();
            if (isNativeAndroidPlatform()) {
              cancelPendingNativeLoad(clientRequestIdRef.current);
              syncNativePlaybackState(track, {
                isPlaying: false,
                streamUrl: '',
                positionSec: 0,
                durationSec: engineDurationRef.current,
                lyricLine: '',
                nextLyricLine: '',
                lyricWord: '',
                deviceLabel: engineDeviceLabelRef.current,
                playSessionId: playSessionIdRef.current,
                nextTrack: null,
                nextStreamUrl: '',
                force: true,
              });
            }
            endPriorityAudioLoading();
            userIntentPlayRef.current = false;
            shouldAutoPlayRef.current = false;
            userActionIntentRef.current = null;
            soundclubEngine.setUserIntentPlay(false);
            engineIsLoadingRef.current = false;
            engineIsPlayingRef.current = false;
            setNativePlaybackFlags({ isPrepared: false, isBuffering: false });
            setEngineState((prev) => ({
              ...prev,
              isLoading: false,
              isPlaying: false,
            }));
            updatePlaybackError({
              trackId: track.id,
              code,
              message: `Gagal memutar "${track.title}" (${code})`,
            });
          },
        });
      }

      const resolvedEffect = effectOverride ?? track.preferredEffect;
      playSessionRef.current = {
        trackId: track.id,
        maxSec: 0,
        duration: track.duration || 210,
        started: false,
        completed65: false,
        completed75: false,
        credited: false,
        penalized: false,
        earlySkipPenalized: false,
        ready: false,
      };

      const trackWithOptDur = track as Track & { durationSec?: number };
      const optimisticDur =
        trackWithOptDur.durationSec || track.officialDuration || track.duration || 0;
      const initialIntroSkipSec = 0;

      lastUserActionAtRef.current = Date.now();
      lastEngineTimePushAtRef.current = Date.now();
      lastEngineTimePushValRef.current = 0;
      userActionIntentRef.current = true;
      userIntentPlayRef.current = true;
      shouldAutoPlayRef.current = true;
      soundclubEngine.setUserIntentPlay(true);
      markUserToggleAction(true);
      setTrackTransitionDir(options?.direction ?? 1);
      restoredSessionTrackIdRef.current = null;
      pendingResumeSeekRef.current = null;
      if (playbackErrorRef.current && playbackErrorRef.current.trackId !== track.id) {
        updatePlaybackError(null);
      }
      currentTrackRef.current = track;
      setCurrentTrack(track);
      persistLastPlaybackNow(0, track);
      engineDurationRef.current = optimisticDur;
      engineIsLoadingRef.current = true;
      engineIsPlayingRef.current = true;
      setNativePlaybackFlags({ isPrepared: false, isBuffering: true });
      updateClockAnchor({
        trackId: track.id,
        posSec: 0,
        durationSec: optimisticDur,
        isPlaying: true,
        isAudioFlowing: false,
        playbackRate:
          resolvedEffect === 'sped_up' ? 1.22 : resolvedEffect === 'slowed_reverb' ? 0.85 : 1,
      });
      setEngineState((prev) => ({
        ...prev,
        currentTime: 0,
        duration: optimisticDur,
        isLoading: true,
        isPlaying: true,
      }));
      const rawImmediateLyrics = getCachedLyrics(
        track.title,
        track.artist,
        track.id,
        track.officialDuration || track.duration
      );
      const immediateCachedLyrics = rawImmediateLyrics;
      const immediateLines = immediateCachedLyrics?.syncedLines || [];
      let appliedIntroShift = 0;
      activeTrackLyricsRef.current = immediateLines;
      activeMatchedLyricDurationRef.current = immediateCachedLyrics?.matchedDuration;
      setActiveTrackLyrics(immediateLines);
      setActiveMatchedLyricDuration(immediateCachedLyrics?.matchedDuration);

      soundclubEngine.lockMasterVolume(masterVolumeRef.current);
      if (options?.transitionMode === 'auto_crossfade') {
        soundclubEngine.prepareAutoCrossfade(track, sessionId, resolvedEffect);
      } else {
        soundclubEngine.prepareUiForPendingTrack(track, sessionId, resolvedEffect);
      }
      syncMediaSessionMetadata(track, true);
      syncMediaSessionPosition(optimisticDur, 0, 1);
      if (isNativeAndroidPlatform()) {
        updateNativeMetadata({
          track,
          isPlaying: true,
          durationSec: optimisticDur,
          playSessionId: sessionId,
        });
        syncNativeLyricLine('', '', '');
        syncNativePlaybackState(track, {
          isPlaying: true,
          streamUrl: '',
          positionSec: 0,
          durationSec: optimisticDur,
          lyricLine: '',
          nextLyricLine: '',
          lyricWord: '',
          deviceLabel: engineDeviceLabelRef.current,
          playSessionId: sessionId,
          nextTrack: null,
          nextStreamUrl: '',
          force: true,
        });
      }

      const executeResolveAndPlay = async () => {
        if (
          requestGen !== playGenerationRef.current ||
          controller.signal.aborted ||
          sessionId !== playSessionIdRef.current
        ) {
          return;
        }

        const rawCachedLyrics = getCachedLyrics(
          track.title,
          track.artist,
          track.id,
          track.officialDuration || track.duration
        );
        const cachedLyrics = immediateCachedLyrics || rawCachedLyrics;
        let lockedLyricDuration =
          cachedLyrics?.matchedDuration && cachedLyrics.matchedDuration > 45
            ? cachedLyrics.matchedDuration
            : 0;
        let lyricsReadyPromise: Promise<number> | null = null;
        if (cachedLyrics && cachedLyrics.syncedLines.length > 0) {
          appliedIntroShift = 0;
          soundclubEngine.setTrackLyricBounds(
            track.id,
            extractLyricBoundaryTimes(cachedLyrics),
            sessionId,
            cachedLyrics.syncedLines,
            lockedLyricDuration || track.officialDuration
          );
        } else {
          lyricsReadyPromise = new Promise<number>((resolveLyrics) => {
            const scheduleLyricsAttempt = (delayMs: number) => {
              if (lyricsDebounceTimerRef.current !== null) {
                window.clearTimeout(lyricsDebounceTimerRef.current);
              }
              lyricsDebounceTimerRef.current = window.setTimeout(() => {
                lyricsDebounceTimerRef.current = null;
                if (
                  requestGen !== playGenerationRef.current ||
                  lyricsController.signal.aborted ||
                  controller.signal.aborted ||
                  sessionId !== playSessionIdRef.current ||
                  currentTrackRef.current?.id !== track.id
                ) {
                  resolveLyrics(0);
                  return;
                }
                if (isPriorityAudioLoadingRef.current) {
                  scheduleLyricsAttempt(200);
                  return;
                }
                void fetchTrackLyrics(
                  track.title,
                  track.artist,
                  lyricsController.signal,
                  track.officialDuration || track.duration,
                  initialIntroSkipSec,
                  { trackId: track.id }
                )
                  .then((res) => {
                    if (
                      requestGen === playGenerationRef.current &&
                      !lyricsController.signal.aborted &&
                      !controller.signal.aborted &&
                      sessionId === playSessionIdRef.current &&
                      currentTrackRef.current?.id === track.id
                    ) {
                      const finalRes = res;
                      appliedIntroShift = 0;
                      activeTrackLyricsRef.current = finalRes.syncedLines || [];
                      setActiveTrackLyrics(finalRes.syncedLines || []);
                      setActiveMatchedLyricDuration(finalRes.matchedDuration);
                      const resolvedOfficialDur =
                        track.officialDuration && track.officialDuration > 45
                          ? track.officialDuration
                          : finalRes.matchedDuration && finalRes.matchedDuration > 45
                          ? finalRes.matchedDuration
                          : undefined;
                      soundclubEngine.setTrackLyricBounds(
                        track.id,
                        extractLyricBoundaryTimes(finalRes),
                        sessionId,
                        finalRes.syncedLines,
                        resolvedOfficialDur
                      );
                      if (finalRes.matchedDuration && finalRes.matchedDuration > 45) {
                        lockedLyricDuration = finalRes.matchedDuration;
                        resolveLyrics(finalRes.matchedDuration);
                        return;
                      }
                    }
                    resolveLyrics(0);
                  })
                  .catch(() => resolveLyrics(0));
              }, delayMs);
            };
            scheduleLyricsAttempt(250);
          });
        }

        const applyPostStreamIntroShiftIfNeeded = (_resolvedTrack: Track) => {
          void appliedIntroShift;
          void initialIntroSkipSec;
        };

        try {
          const effectiveOfficialInitial =
            lockedLyricDuration > 45
              ? lockedLyricDuration
              : track.officialDuration && track.officialDuration > 45
              ? track.officialDuration
              : undefined;
          const durationLockedInitial: Track = effectiveOfficialInitial
            ? { ...track, duration: effectiveOfficialInitial, officialDuration: effectiveOfficialInitial }
            : track;
          const cachedReady = options?.bypassCache ? null : getCachedPlayableTrack(durationLockedInitial);
          if (cachedReady) {
            if (
              requestGen !== playGenerationRef.current ||
              controller.signal.aborted ||
              sessionId !== playSessionIdRef.current
            ) {
              return;
            }
            const cappedReady: Track = effectiveOfficialInitial
              ? {
                  ...cachedReady,
                  duration: cachedReady.officialDuration || effectiveOfficialInitial,
                  officialDuration: cachedReady.officialDuration || effectiveOfficialInitial,
                }
              : cachedReady;
            currentTrackRef.current = cappedReady;
            setCurrentTrack(cappedReady);
            streamResolvedAtRef.current.set(cappedReady.id, Date.now());
            applyPostStreamIntroShiftIfNeeded(cappedReady);
            if (cappedReady.officialDuration && cappedReady.officialDuration > 45) {
              soundclubEngine.setTrackOfficialDuration(
                cappedReady.id,
                cappedReady.officialDuration,
                sessionId
              );
            }
            soundclubEngine.lockMasterVolume(masterVolumeRef.current);
            if (
              requestGen !== playGenerationRef.current ||
              controller.signal.aborted ||
              sessionId !== playSessionIdRef.current
            ) {
              return;
            }
            await soundclubEngine.playTrack(cappedReady, resolvedEffect, sessionId, clientReqId);
            applyPendingResumeSeekIfNeeded(cappedReady.id);
            return;
          }

          const effectiveOfficialDur =
            track.officialDuration && track.officialDuration > 45
              ? track.officialDuration
              : lockedLyricDuration > 45
              ? lockedLyricDuration
              : undefined;
          const durationLockedTrack: Track = effectiveOfficialDur
            ? { ...track, duration: effectiveOfficialDur, officialDuration: effectiveOfficialDur }
            : track;
          const resolved = await resolveTrackPlayable(durationLockedTrack, controller.signal, {
            bypassCache: options?.bypassCache,
            bypassCircuitBreaker: options?.bypassCircuitBreaker,
            skipPrewarm: options?.skipPrewarm,
            excludeUrls: options?.excludeUrls,
            excludeProviders: options?.excludeProviders,
          });
          if (
            requestGen !== playGenerationRef.current ||
            controller.signal.aborted ||
            sessionId !== playSessionIdRef.current
          ) {
            return;
          }
          const resolvedStreamUrl = (resolved.streamUrl || '').trim();
          const hasValidFallback =
            Array.isArray(resolved.fallbackUrls) &&
            resolved.fallbackUrls.some((u) => /^https?:\/\//i.test(u));
          const hasValidVideoId =
            !isNativeAndroidPlatform() &&
            ((Array.isArray(resolved.candidateVideoIds) &&
              resolved.candidateVideoIds.some(
                (v) => typeof v === 'string' && v.trim().length > 0
              )) ||
              Boolean((resolved.pipedVideoId || '').trim()));
          if (!resolvedStreamUrl && !hasValidFallback && !hasValidVideoId) {
            throw new Error(`Stream audio tidak ditemukan untuk "${track.title}"`);
          }
          const finalOfficialDur =
            (resolved.officialDuration && resolved.officialDuration > 45 ? resolved.officialDuration : undefined) ||
            effectiveOfficialDur ||
            (lockedLyricDuration > 45 ? lockedLyricDuration : undefined);
          const finalTrack: Track = finalOfficialDur
            ? {
                ...resolved,
                duration: finalOfficialDur,
                officialDuration: finalOfficialDur,
              }
            : resolved;
          currentTrackRef.current = finalTrack;
          setCurrentTrack(finalTrack);
          streamResolvedAtRef.current.set(finalTrack.id, Date.now());
          applyPostStreamIntroShiftIfNeeded(finalTrack);
          if (finalOfficialDur && finalOfficialDur > 45) {
            soundclubEngine.setTrackOfficialDuration(finalTrack.id, finalOfficialDur, sessionId);
          }
          soundclubEngine.lockMasterVolume(masterVolumeRef.current);
          if (
            requestGen !== playGenerationRef.current ||
            controller.signal.aborted ||
            sessionId !== playSessionIdRef.current
          ) {
            return;
          }
          await soundclubEngine.playTrack(finalTrack, resolvedEffect, sessionId, clientReqId);
          applyPendingResumeSeekIfNeeded(finalTrack.id);
        } catch (err) {
          endPriorityAudioLoading();
          if (
            requestGen !== playGenerationRef.current ||
            controller.signal.aborted ||
            sessionId !== playSessionIdRef.current ||
            (err instanceof DOMException && err.name === 'AbortError')
          ) {
            return;
          }
          let finalError: unknown = err;
          const fallbackUrl = (track.streamUrl || '').trim();
          const isUsableTrackUrl =
            /^https?:\/\//i.test(fallbackUrl) &&
            !fallbackUrl.includes('itunes.apple.com') &&
            !fallbackUrl.includes('dzcdn.net') &&
            !(options?.excludeUrls || []).includes(fallbackUrl);
          if (isUsableTrackUrl) {
            try {
              soundclubEngine.lockMasterVolume(masterVolumeRef.current);
              if (
                requestGen !== playGenerationRef.current ||
                controller.signal.aborted ||
                sessionId !== playSessionIdRef.current
              ) {
                return;
              }
              await soundclubEngine.playTrack(track, resolvedEffect, sessionId, clientReqId);
              applyPendingResumeSeekIfNeeded(track.id);
              return;
            } catch (playErr) {
              endPriorityAudioLoading();
              if (
                requestGen !== playGenerationRef.current ||
                controller.signal.aborted ||
                sessionId !== playSessionIdRef.current ||
                (playErr instanceof DOMException && playErr.name === 'AbortError')
              ) {
                return;
              }
              finalError = playErr;
            }
          }
          if (
            requestGen !== playGenerationRef.current ||
            controller.signal.aborted ||
            sessionId !== playSessionIdRef.current
          ) {
            return;
          }
          clearSafetyWatchdog();
          userIntentPlayRef.current = false;
          shouldAutoPlayRef.current = false;
          userActionIntentRef.current = null;
          soundclubEngine.setUserIntentPlay(false);
          engineIsLoadingRef.current = false;
          engineIsPlayingRef.current = false;
          setNativePlaybackFlags({ isPrepared: false, isBuffering: false });
          setEngineState((prev) => ({
            ...prev,
            isLoading: false,
            isPlaying: false,
            currentTime: 0,
          }));
          if (isNativeAndroidPlatform()) {
            cancelPendingNativeLoad(clientRequestIdRef.current);
            syncNativePlaybackState(track, {
              isPlaying: false,
              streamUrl: '',
              positionSec: 0,
              durationSec: engineDurationRef.current,
              lyricLine: '',
              nextLyricLine: '',
              lyricWord: '',
              deviceLabel: engineDeviceLabelRef.current,
              playSessionId: playSessionIdRef.current,
              nextTrack: null,
              nextStreamUrl: '',
              force: true,
            });
          }
          const reason =
            finalError instanceof Error
              ? finalError.message
              : String(finalError || `Gagal memutar "${track.title}"`);
          const code = classifyPlaybackErrorCode(reason);
          updatePlaybackError({
            trackId: track.id,
            code,
            message: reason,
          });
          showAudioToast(reason, 5200);
        }
      };

      const hasImmediateCache = !options?.bypassCache && Boolean(getCachedPlayableTrack(track));
      const effectiveDebounceMs = hasImmediateCache ? 0 : debounceMs;
      if (effectiveDebounceMs > 0) {
        skipDebounceTimerRef.current = window.setTimeout(() => {
          skipDebounceTimerRef.current = null;
          void executeResolveAndPlay();
        }, effectiveDebounceMs);
      } else {
        void executeResolveAndPlay();
      }
    },
    [beginPriorityAudioLoading, clearSafetyWatchdog, endPriorityAudioLoading, showAudioToast, updateClockAnchor, updatePlaybackError]
  );

  startLockedTrackPlaybackRef.current = startLockedTrackPlayback;

  const handleRetryCurrentTrack = useCallback(() => {
    const target = currentTrackRef.current;
    if (!target) return;
    const failedUrls =
      failedUrlsForTrackRef.current.trackId === target.id
        ? Array.from(failedUrlsForTrackRef.current.urls)
        : [];
    const failedProviders =
      failedUrlsForTrackRef.current.trackId === target.id
        ? Array.from(failedUrlsForTrackRef.current.providers)
        : [];
    startLockedTrackPlayback(target, target.preferredEffect, 0, {
      transitionMode: 'manual',
      direction: 1,
      bypassCache: true,
      bypassCircuitBreaker: true,
      skipPrewarm: true,
      excludeUrls: failedUrls,
      excludeProviders: failedProviders,
    });
  }, [startLockedTrackPlayback]);

  const handlePlayTrack = useCallback(
    async (
      track: Track,
      nextQueue?: Track[],
      effectOverride?: SoundEffectMode,
      isCustomPlaylist = false
    ) => {
      if (currentTrackRef.current?.id === track.id && !soundclubEngine.hasErrorForTrack(track.id)) {
        const hasActiveSource = soundclubEngine.hasActiveSourceForTrack(track.id);
        if (
          skipDebounceTimerRef.current === null &&
          soundclubEngine.isTrackLoading(track.id) &&
          !hasActiveSource
        ) {
          playGenerationRef.current += 1;
          playAbortControllerRef.current?.abort();
          clearSafetyWatchdog();
          endPriorityAudioLoading();
          lastUserActionAtRef.current = Date.now();
          userActionIntentRef.current = false;
          markUserToggleAction(false);
          userIntentPlayRef.current = false;
          shouldAutoPlayRef.current = false;
          soundclubEngine.setUserIntentPlay(false);
          engineIsLoadingRef.current = false;
          engineIsPlayingRef.current = false;
          setNativePlaybackFlags({ isPrepared: false, isBuffering: false });
          setEngineState((prev) => ({
            ...prev,
            isLoading: false,
            isPlaying: false,
          }));
          if (isNativeAndroidPlatform()) {
            cancelPendingNativeLoad(clientRequestIdRef.current);
          }
          soundclubEngine.pausePlayback();
          return;
        }
        if (hasActiveSource) {
          const isCurrentlyPlaying = soundclubEngine.getLiveLyricsClock().isPlaying;
          const nextPlaying = !isCurrentlyPlaying;
          lastUserActionAtRef.current = Date.now();
          userActionIntentRef.current = nextPlaying;
          markUserToggleAction(nextPlaying);
          if (isCurrentlyPlaying) {
            userIntentPlayRef.current = false;
            shouldAutoPlayRef.current = false;
            soundclubEngine.setUserIntentPlay(false);
          } else {
            userIntentPlayRef.current = true;
            shouldAutoPlayRef.current = true;
            soundclubEngine.setUserIntentPlay(true);
            soundclubEngine.unlockAudioForUserGesture();
          }
          if (effectOverride) {
            soundclubEngine.setEffect(effectOverride);
          }
          soundclubEngine.togglePlayPause();
          return;
        }
      }

      playGenerationRef.current += 1;
      playAbortControllerRef.current?.abort();
      lastUserActionAtRef.current = Date.now();
      userActionIntentRef.current = true;
      markUserToggleAction(true);
      userIntentPlayRef.current = true;
      shouldAutoPlayRef.current = true;
      soundclubEngine.setUserIntentPlay(true);
      soundclubEngine.unlockAudioForUserGesture();

      const now = Date.now();
      const isRapidTap = now - lastTrackDispatchAtRef.current < 160;
      lastTrackDispatchAtRef.current = now;

      upNextReturnStackRef.current = [];
      lastPrevTapAtRef.current = 0;
      queueContextIdRef.current += 1;
      queueTopUpInFlightRef.current = null;
      queueIsCustomPlaylistRef.current = Boolean(isCustomPlaylist);
      void setUpNextQueue([]);

      if (preserveQueueOnRestoreRef.current) {
        preserveQueueOnRestoreRef.current = false;
      } else if (isCustomPlaylist) {
        const playlistQueue = deduplicateTracks(
          nextQueue && nextQueue.length > 0 ? nextQueue : [track]
        );
        const startIdx = playlistQueue.findIndex((t) => t.id === track.id);
        currentQueueIndexRef.current = startIdx >= 0 ? startIdx : 0;
        syncQueue(playlistQueue);
      } else {
        const prevTrackForPivot = currentTrackRef.current;
        if (prevTrackForPivot) {
          const prevDna = classifyTrackDNA(prevTrackForPivot);
          const nextDna = classifyTrackDNA(track);
          if (
            prevDna.languageBucket !== nextDna.languageBucket ||
            prevDna.formatMode !== nextDna.formatMode ||
            (prevDna.languageBucket === 'daerah' && prevDna.subRegion !== nextDna.subRegion) ||
            (prevDna.languageBucket === 'dj_edm_jj' && prevDna.originHint !== nextDna.originHint)
          ) {
            flushDiscoveryStateForBucketPivot(true);
          }
        }
        resetSessionVibe(track);
        const seedBucket = classifyTrackDNA(track).languageBucket;
        const starterPool = Object.values(STARTER_TRACKS_BY_MOOD).flat();
        const combinedPool = [
          ...(nextQueue && nextQueue.length > 0 ? nextQueue : []),
          ...personalizedTracksRef.current,
          ...viralTracksRef.current,
          ...homeTracksRef.current,
          ...likedTracksRef.current,
          ...starterPool,
        ];
        const strictPool =
          seedBucket !== 'unknown'
            ? combinedPool.filter((t) => {
                const d = classifyTrackDNA(t);
                return (
                  d.languageBucket === seedBucket &&
                  d.confidence >= 0.65 &&
                  isHitQualityRadioTrack(t, track)
                );
              })
            : [];
        const rawPool =
          strictPool.length > 0
            ? strictPool
            : combinedPool.filter(
                (t) => !areTracksSameSong(t, track) && isHitQualityRadioTrack(t, track)
              );
        const smartQueueRaw = buildCohesiveSmartQueue(
          track,
          rawPool.length > 0 ? rawPool : combinedPool.filter((t) => !areTracksSameSong(t, track)),
          recentTrackIdsRef.current,
          15,
          recentCoreTitlesRef.current,
          tasteProfileRef.current
        );
        const smartQueue = engineState.autoDjMixActive
          ? [track, ...sortTracksForAutoDjMix(track, smartQueueRaw.slice(1))]
          : smartQueueRaw;
        currentQueueIndexRef.current = 0;
        syncQueue(smartQueue);

        const cohesiveLocalCount = countCohesiveUnplayedTracks(
          track,
          smartQueue.slice(1),
          recentTrackIdsRef.current,
          recentCoreTitlesRef.current
        );

        if (smartQueue.length - 1 < 10 || cohesiveLocalCount < 10) {
          scheduleQueueHydrationDebounced(track, queueContextIdRef.current);
        }
      }

      startLockedTrackPlayback(track, effectOverride, 0, {
        transitionMode: 'manual',
        direction: 1,
        bypassCache: true,
        bypassCircuitBreaker: true,
        skipPrewarm: true,
      });
    },
    [
      clearSafetyWatchdog,
      endPriorityAudioLoading,
      engineState.autoDjMixActive,
      scheduleQueueHydrationDebounced,
      startLockedTrackPlayback,
      syncQueue,
    ]
  );

  const refreshUpcomingQueueStreams = useCallback(
    async (
      anchorTrack?: Track | null,
      activeList?: Track[],
      signal?: AbortSignal,
      forceWhileHidden = false
    ) => {
      const baseTrack = anchorTrack ?? currentTrackRef.current;
      const list = activeList ?? queueRef.current;
      if (!baseTrack || (!forceWhileHidden && isAppIdlePaused())) return;

      const currentBucket = classifyTrackDNA(baseTrack).languageBucket;
      const maxLookahead = isNativeAndroidPlatform() ? 12 : 6;
      const rawUpcoming = getUpcomingLookaheadTracks(baseTrack, list, 16);
      const filteredUpcoming = queueIsCustomPlaylistRef.current
        ? rawUpcoming
        : rawUpcoming.filter(
            (t) =>
              !isTrackSessionBanned(t) &&
              !areTracksSameSong(t, baseTrack) &&
              classifyTrackDNA(t).languageBucket === currentBucket &&
              isHitQualityRadioTrack(t, baseTrack)
          );
      const effectiveUpcoming =
        filteredUpcoming.length > 0
          ? filteredUpcoming
          : rawUpcoming.filter(
              (t) => !isTrackSessionBanned(t) && !areTracksSameSong(t, baseTrack)
            );
      const upcomingTracks = effectiveUpcoming.slice(0, maxLookahead);
      if (upcomingTracks.length === 0) {
        if (!forceWhileHidden && !engineIsPlayingRef.current && !userIntentPlayRef.current) {
          void setUpNextQueue([], getSessionPlayedKeySnapshot());
        }
        return;
      }

      const firstNext = upcomingTracks[0];
      if (
        firstNext &&
        !getCachedLyrics(
          firstNext.title,
          firstNext.artist,
          firstNext.id,
          firstNext.officialDuration || firstNext.duration
        )
      ) {
        void fetchTrackLyrics(
          firstNext.title,
          firstNext.artist,
          signal,
          firstNext.officialDuration || firstNext.duration,
          0,
          { trackId: firstNext.id }
        ).catch(() => {});
      }

      const resolvedUpNext: Array<{
        track: Track;
        streamUrl: string;
        headers?: Record<string, string>;
        mood?: string;
        energyLevel?: number;
        smartScore?: number;
        era?: string;
        bucketConfidence?: number;
      }> = [];
      const results: Array<{
        track: Track;
        streamUrl: string;
        headers?: Record<string, string>;
        mood?: string;
        energyLevel?: number;
        smartScore?: number;
        era?: string;
        bucketConfidence?: number;
      } | null> = new Array(upcomingTracks.length).fill(null);
      let cursor = 0;
      const workerCount = Math.min(2, upcomingTracks.length);

      const worker = async () => {
        while (cursor < upcomingTracks.length) {
          if (signal?.aborted) return;
          const idx = cursor++;
          const cand = upcomingTracks[idx];
          if (!cand) continue;
          try {
            const cached = getCachedPlayableTrack(cand);
            const resolvedAt = streamResolvedAtRef.current.get(cand.id);
            const staleOrMissing =
              !cached?.streamUrl || isResolvedStreamStale(resolvedAt, DEFAULT_STREAM_MAX_AGE_MS);
            if (staleOrMissing && cached?.streamUrl) {
              evictCatalogStreamCacheUrl('', cand);
              evictStreamCacheUrl('', cand);
            }
            const resolved = !staleOrMissing && cached?.streamUrl
              ? cached
              : await prewarmNextTrackMetadataOnly(cand, signal);
            if (
              signal?.aborted ||
              !resolved?.streamUrl ||
              !/^https?:\/\//i.test(resolved.streamUrl) ||
              (typeof resolved.duration === 'number' &&
                resolved.duration > 0 &&
                resolved.duration < 60)
            ) {
              continue;
            }
            if (staleOrMissing) {
              streamResolvedAtRef.current.set(resolved.id, Date.now());
            }
            const dna = classifyTrackDNA(resolved);
            const scoreBreakdown = scoreSmartNextCandidateDetailed(
              baseTrack,
              resolved,
              recentTrackIdsRef.current,
              0,
              recentCoreTitlesRef.current,
              tasteProfileRef.current
            );
            results[idx] = {
              track: resolved,
              streamUrl: resolved.streamUrl,
              headers: resolved.streamHeaders,
              mood: dna.mood,
              energyLevel: dna.energyLevel,
              smartScore: scoreBreakdown.total >= 0 ? scoreBreakdown.total : undefined,
              era: dna.era || undefined,
              bucketConfidence: dna.confidence,
            };
          } catch {
            // silently discard unresolvable track
          }
        }
      };

      await Promise.all(Array.from({ length: workerCount }, () => worker()));
      if (signal?.aborted) return;

      for (const entry of results) {
        if (entry) resolvedUpNext.push(entry);
      }

      if (resolvedUpNext.length > 0) {
        const first = resolvedUpNext[0];
        void setNextTrack({
          url: first.streamUrl,
          title: first.track.title,
          artist: first.track.artist,
          album: first.track.album,
          artworkUrl: first.track.artworkUrl,
          headers: first.headers,
          durationSec: first.track.officialDuration || first.track.duration,
          trackId: first.track.id,
        });
        void setUpNextQueue(resolvedUpNext, getSessionPlayedKeySnapshot());
      } else if (!forceWhileHidden && !engineIsPlayingRef.current && !userIntentPlayRef.current) {
        void setUpNextQueue([], getSessionPlayedKeySnapshot());
      }
    },
    []
  );
  useEffect(() => {
    refreshUpcomingQueueStreamsRef.current = refreshUpcomingQueueStreams;
  }, [refreshUpcomingQueueStreams]);

  // Release startup priority audio gate 600ms after PLAYING is confirmed advancing
  useEffect(() => {
    if (!isPriorityAudioLoading) return;
    if (!engineState.isPlaying || engineState.isLoading) {
      if (priorityAudioConfirmTimerRef.current !== null) {
        window.clearTimeout(priorityAudioConfirmTimerRef.current);
        priorityAudioConfirmTimerRef.current = null;
      }
      return;
    }
    if (priorityAudioConfirmTimerRef.current === null) {
      priorityAudioConfirmTimerRef.current = window.setTimeout(() => {
        priorityAudioConfirmTimerRef.current = null;
        endPriorityAudioLoading();
      }, 600);
    }
  }, [engineState.isPlaying, engineState.isLoading, isPriorityAudioLoading, endPriorityAudioLoading]);

  useEffect(() => {
    registerPriorityLoadingGuard(() => isPriorityAudioLoadingRef.current);
    preconnectPrimaryAudioOrigins();
  }, []);

  // Idle zero-byte metadata URL pre-warming for top 6 Beranda / top 4 Cari & Koleksi tracks (JSON only, concurrency=2, Data Saver aware)
  useEffect(() => {
    if (isPriorityAudioLoading) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    if (typeof navigator !== 'undefined') {
      if (navigator.onLine === false) return;
      const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
      if (conn?.saveData === true) return;
    }
    const maxCount = activeTab === 'beranda' ? 6 : 4;
    const visibleSource =
      activeTab === 'cari' && searchResults.length > 0
        ? searchResults
        : activeTab === 'koleksi'
        ? likedTracks
        : [
            ...(personalizedShelves.topShelfTracks || []),
            ...homeTracks,
            ...youtubeTrendingTracks,
          ];
    const topCandidates = deduplicateTracks(visibleSource)
      .filter((t) => t && t.source !== 'local' && !prewarmedVisibleIdsRef.current.has(t.id) && !getCachedPlayableTrack(t))
      .slice(0, maxCount);
    if (topCandidates.length === 0) return;

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      if (controller.signal.aborted || isPriorityAudioLoadingRef.current) return;
      preconnectPrimaryAudioOrigins();
      void prewarmStreamMetadataBatch(topCandidates, {
        maxTracks: maxCount,
        concurrency: 2,
        isPlaying: engineState.isPlaying,
        shouldPause: () => isPriorityAudioLoadingRef.current,
        signal: controller.signal,
        onResolved: (t) => {
          if (t?.id) prewarmedVisibleIdsRef.current.add(t.id);
        },
      });
    }, 300);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [
    activeTab,
    searchResults,
    likedTracks,
    homeTracks,
    youtubeTrendingTracks,
    personalizedShelves.topShelfTracks,
    engineState.isPlaying,
    isPriorityAudioLoading,
  ]);

  // Pre-resolve up to 6 upcoming tracks sequentially (metadata-only, 0 audio bytes downloaded)
  // so background auto-advance survives long screen-off listening without WebView timers
  useEffect(() => {
    if (!currentTrack || !engineState.isPlaying || engineState.isLoading || isPriorityAudioLoading) {
      return;
    }
    if (typeof document !== 'undefined' && document.hidden) return;

    const controller = new AbortController();
    let idleHandle: number | null = null;
    let fallbackTimer: number | null = null;

    const startTimer = window.setTimeout(() => {
      if (controller.signal.aborted || isPriorityAudioLoadingRef.current) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      const runPrewarm = () => {
        if (controller.signal.aborted || isAppIdlePaused() || isPriorityAudioLoadingRef.current) return;
        void refreshUpcomingQueueStreams(currentTrack, queueRef.current, controller.signal);
      };

      const win = window as Window & {
        requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number;
        cancelIdleCallback?: (id: number) => void;
      };
      if (typeof win.requestIdleCallback === 'function') {
        idleHandle = win.requestIdleCallback(runPrewarm, { timeout: 2000 });
      } else {
        fallbackTimer = window.setTimeout(runPrewarm, 0);
      }
    }, 1500);

    return () => {
      controller.abort();
      window.clearTimeout(startTimer);
      if (fallbackTimer !== null) {
        window.clearTimeout(fallbackTimer);
      }
      if (idleHandle !== null) {
        const win = window as Window & {
          cancelIdleCallback?: (id: number) => void;
        };
        win.cancelIdleCallback?.(idleHandle);
      }
    };
  }, [
    currentTrack?.id,
    engineState.isPlaying,
    engineState.isLoading,
    isPriorityAudioLoading,
    refreshUpcomingQueueStreams,
  ]);

  const handleTogglePlay = useCallback(() => {
    const activeTrack = currentTrackRef.current;
    if (activeTrack && soundclubEngine.hasErrorForTrack(activeTrack.id)) {
      handleRetryCurrentTrack();
      return;
    }
    const hasActiveSource = soundclubEngine.hasActiveSourceForTrack(activeTrack?.id);
    if (skipDebounceTimerRef.current !== null || (soundclubEngine.isTrackLoading() && !hasActiveSource)) {
      if (skipDebounceTimerRef.current !== null) {
        window.clearTimeout(skipDebounceTimerRef.current);
        skipDebounceTimerRef.current = null;
      }
      playGenerationRef.current += 1;
      playAbortControllerRef.current?.abort();
      clearSafetyWatchdog();
      endPriorityAudioLoading();
      lastUserActionAtRef.current = Date.now();
      userActionIntentRef.current = false;
      markUserToggleAction(false);
      userIntentPlayRef.current = false;
      shouldAutoPlayRef.current = false;
      soundclubEngine.setUserIntentPlay(false);
      engineIsLoadingRef.current = false;
      engineIsPlayingRef.current = false;
      setNativePlaybackFlags({ isPrepared: false, isBuffering: false });
      setEngineState((prev) => ({
        ...prev,
        isLoading: false,
        isPlaying: false,
      }));
      if (isNativeAndroidPlatform()) {
        cancelPendingNativeLoad(clientRequestIdRef.current);
      }
      soundclubEngine.pausePlayback();
      return;
    }
    if (hasActiveSource) {
      const liveClock = soundclubEngine.getLiveLyricsClock();
      const isCurrentlyPlaying = liveClock.isPlaying;
      const nextPlaying = !isCurrentlyPlaying;
      lastUserActionAtRef.current = Date.now();
      userActionIntentRef.current = nextPlaying;
      markUserToggleAction(nextPlaying);
      if (isCurrentlyPlaying) {
        userIntentPlayRef.current = false;
        shouldAutoPlayRef.current = false;
        soundclubEngine.setUserIntentPlay(false);
        persistLastPlaybackNow(undefined, activeTrack);
      } else {
        userIntentPlayRef.current = true;
        shouldAutoPlayRef.current = true;
        soundclubEngine.setUserIntentPlay(true);
        soundclubEngine.unlockAudioForUserGesture();
      }
      soundclubEngine.togglePlayPause();
      syncMediaSessionMetadata(activeTrack, nextPlaying);
      syncMediaSessionPlaybackState(nextPlaying);
      return;
    }
    if (activeTrack) {
      const isRestoredTrack = restoredSessionTrackIdRef.current === activeTrack.id;
      if (isRestoredTrack) {
        preserveQueueOnRestoreRef.current = true;
        restoredSessionTrackIdRef.current = null;
      }
      lastUserActionAtRef.current = Date.now();
      userActionIntentRef.current = true;
      markUserToggleAction(true);
      userIntentPlayRef.current = true;
      shouldAutoPlayRef.current = true;
      soundclubEngine.unlockAudioForUserGesture();
      void handlePlayTrack(
        activeTrack,
        queueRef.current,
        isRestoredTrack ? engineEffectRef.current : undefined,
        queueIsCustomPlaylistRef.current
      );
    }
  }, [clearSafetyWatchdog, endPriorityAudioLoading, handlePlayTrack, handleRetryCurrentTrack, persistLastPlaybackNow]);

  const handleToggleAutoDjMix = useCallback(() => {
    const next = !engineState.autoDjMixActive;
    soundclubEngine.setAutoDjMixEnabled(next);
    if (next && currentTrackRef.current) {
      const current = currentTrackRef.current;
      const activeQueue = queueRef.current;
      const curIdx = currentQueueIndexRef.current;
      const upcoming = curIdx >= 0 ? activeQueue.slice(curIdx + 1) : activeQueue;
      const currentBucket = classifyTrackDNA(current).languageBucket;
      const candidatePool = filterUnplayedTracks(
        current,
        [
          ...upcoming,
          ...personalizedTracksRef.current,
          ...viralTracksRef.current,
          ...homeTracksRef.current,
          ...likedTracksRef.current,
        ].filter(
          (t) =>
            classifyTrackDNA(t).languageBucket === currentBucket &&
            isHitQualityRadioTrack(t, current)
        ),
        playedTrackIdsRef.current,
        playedNormalizedTitlesRef.current
      );
      const cohesiveMix = buildCohesiveSmartQueue(
        current,
        candidatePool,
        recentTrackIdsRef.current,
        16,
        recentCoreTitlesRef.current,
        tasteProfileRef.current
      ).slice(1);
      const sortedUpcoming = sortTracksForAutoDjMix(current, cohesiveMix).slice(0, 15);
      queueIsCustomPlaylistRef.current = false;
      currentQueueIndexRef.current = 0;
      if (sortedUpcoming.length > 0) {
        syncQueue([current, ...sortedUpcoming]);
      } else {
        syncQueue([current]);
      }
      if (sortedUpcoming.length < 15) {
        topUpQueueTailInBackground(current, queueContextIdRef.current);
      }
    }
    dispatchLyricClockSnap(soundclubEngine.getLiveLyricsClock().time, engineEffectRef.current);
    showAudioToast(
      next
        ? 'Mix Lagu aktif · 15 lagu seirama disiapkan'
        : 'Mode Mix Lagu dimatikan'
    );
  }, [
    dispatchLyricClockSnap,
    engineState.autoDjMixActive,
    showAudioToast,
    syncQueue,
    topUpQueueTailInBackground,
  ]);

  const handleNextTrack = useCallback(
    (fromAutoEnded = false) => {
      if (!fromAutoEnded) {
        if (lyricsDebounceTimerRef.current !== null) {
          window.clearTimeout(lyricsDebounceTimerRef.current);
          lyricsDebounceTimerRef.current = null;
        }
        playGenerationRef.current += 1;
        playAbortControllerRef.current?.abort();
        lyricsAbortControllerRef.current?.abort();
        lastUserActionAtRef.current = Date.now();
        userActionIntentRef.current = true;
        markUserToggleAction(true);
        userIntentPlayRef.current = true;
        shouldAutoPlayRef.current = true;
        soundclubEngine.setUserIntentPlay(true);
        if (isNativeAndroidPlatform()) {
          cancelPendingNativeLoad(clientRequestIdRef.current);
          stopNativePlaybackImmediateForSwitch();
        }
        soundclubEngine.unlockAudioForUserGesture();
      }

      if (fromAutoEnded) {
        const curId = currentTrackRef.current?.id || '';
        const nowEnded = Date.now();
        if (
          curId &&
          lastAutoEndedRef.current.trackId === curId &&
          nowEnded - lastAutoEndedRef.current.at < 1800
        ) {
          return;
        }
      }

      if (fromAutoEnded && sleepTimerRef.current?.preset === 'end_of_track') {
        lastAutoEndedRef.current = { trackId: currentTrackRef.current?.id || '', at: Date.now() };
        userIntentPlayRef.current = false;
        shouldAutoPlayRef.current = false;
        soundclubEngine.setUserIntentPlay(false);
        soundclubEngine.pausePlayback();
        soundclubEngine.setSleepFadeFactor(1);
        setSleepTimerState(null);
        showAudioToast('Sleep Timer selesai · Musik dijeda');
        return;
      }

      if (fromAutoEnded && repeatModeRef.current === 'one') {
        lastAutoEndedRef.current = { trackId: currentTrackRef.current?.id || '', at: Date.now() };
        userIntentPlayRef.current = true;
        shouldAutoPlayRef.current = true;
        soundclubEngine.setUserIntentPlay(true);
        soundclubEngine.restartCurrentTrack();
        return;
      }

      if (fromAutoEnded) {
        userIntentPlayRef.current = true;
        shouldAutoPlayRef.current = true;
        soundclubEngine.setUserIntentPlay(true);
      }

      const activeQueue = queueRef.current;
      const seedTrack = currentTrackRef.current;
      const starterPool = Object.values(STARTER_TRACKS_BY_MOOD).flat();
      const rawFallbackPool = [
        ...personalizedTracksRef.current,
        ...viralTracksRef.current,
        ...homeTracksRef.current,
        ...likedTracksRef.current,
        ...starterPool,
      ];
      const seedBucket = seedTrack ? classifyTrackDNA(seedTrack).languageBucket : null;
      const strictFallbackPool =
        !queueIsCustomPlaylistRef.current && seedTrack && seedBucket && seedBucket !== 'unknown'
          ? rawFallbackPool.filter(
              (t) =>
                classifyTrackDNA(t).languageBucket === seedBucket &&
                isHitQualityRadioTrack(t, seedTrack)
            )
          : rawFallbackPool;
      const fallbackPool = strictFallbackPool.length > 0 ? strictFallbackPool : rawFallbackPool;

      let chosenTrack: Track | null = null;
      let nextIndex = 0;
      let shouldTopUpTail = false;

      if (!fromAutoEnded && upNextReturnStackRef.current.length > 0) {
        const returnedTrack = upNextReturnStackRef.current.shift() || null;
        if (returnedTrack && returnedTrack.id !== seedTrack?.id) {
          chosenTrack = returnedTrack;
          const idxInQ = activeQueue.findIndex((t) => t.id === returnedTrack.id);
          if (idxInQ >= 0) {
            nextIndex = idxInQ;
          } else {
            const curIdx = Math.max(0, currentQueueIndexRef.current);
            const updatedQ = [
              ...activeQueue.slice(0, curIdx + 1),
              returnedTrack,
              ...activeQueue.slice(curIdx + 1).filter((t) => t.id !== returnedTrack.id),
            ];
            syncQueue(updatedQ);
            nextIndex = curIdx + 1;
          }
          shouldTopUpTail = false;
        }
      }

      if (!chosenTrack && (queueIsCustomPlaylistRef.current || !seedTrack)) {
        if (activeQueue.length === 0) return;
        const step = resolveNextQueueStep({
          queue: activeQueue,
          currentTrack: seedTrack,
          currentIndex: currentQueueIndexRef.current,
          isCustomPlaylist: queueIsCustomPlaylistRef.current,
          fallbackPool,
          playedTrackIds: playedTrackIdsRef.current,
          playedNormalizedTitles: playedNormalizedTitlesRef.current,
        });
        if (!step) return;
        if (step.appendedFallbackTracks && step.appendedFallbackTracks.length > 0) {
          syncQueue([...activeQueue, ...step.appendedFallbackTracks]);
        }
        if (step.didWrapReset && seedTrack) {
          playedTrackIdsRef.current = new Set([seedTrack.id]);
          const curKey = normalizeTitleDedupeKey(seedTrack.title, seedTrack.artist);
          playedNormalizedTitlesRef.current = curKey ? new Set([curKey]) : new Set();
        }
        chosenTrack = step.nextTrack;
        nextIndex = step.nextIndex;
        shouldTopUpTail = step.shouldTopUpTail;
      } else if (!chosenTrack && seedTrack) {
        recordSessionPlayedTrack(seedTrack, true);
        const curIdx = currentQueueIndexRef.current;
        const outgoingFp = buildTrackFingerprints(seedTrack);
        const sequentialQueueSlice = activeQueue.slice(Math.max(0, curIdx + 1));
        const shouldUseAutoDjPick = Boolean(engineState.autoDjMixActive);
        if (!shouldUseAutoDjPick && sequentialQueueSlice.length > 0) {
          // Follow exact user-visible queue order (including mixed languages, search list, and manual reorders)
          const nextSequential = sequentialQueueSlice.find(
            (t) => !isTrackSessionBanned(t) && !areTracksSameSong(t, seedTrack)
          );
          if (nextSequential) {
            const foundIdx = activeQueue.findIndex(
              (t, i) => i > curIdx && t.id === nextSequential.id
            );
            chosenTrack = nextSequential;
            nextIndex = foundIdx >= 0 ? foundIdx : curIdx + 1;
            shouldTopUpTail = activeQueue.length - 1 - nextIndex <= 3;
          }
        }
        const upcomingInQueue = !chosenTrack
          ? sequentialQueueSlice.filter(
              (t) =>
                !isTrackSessionBanned(t) &&
                !areTracksSameSong(t, seedTrack) &&
                classifyTrackDNA(t).languageBucket === seedBucket &&
                isHitQualityRadioTrack(t, seedTrack)
            )
          : [];
        const pickedFromUpcoming = !chosenTrack
          ? pickSmartNextTrack(
              seedTrack,
              upcomingInQueue,
              recentTrackIdsRef.current,
              recentCoreTitlesRef.current,
              tasteProfileRef.current,
              undefined,
              undefined,
              recentArtistHistoryRef.current
            )
          : null;
        if (chosenTrack) {
          // already selected sequentially from the user's queue
        } else if (pickedFromUpcoming) {
          const foundIdx = activeQueue.findIndex(
            (t, i) => i > curIdx && t.id === pickedFromUpcoming.id
          );
          chosenTrack = pickedFromUpcoming;
          nextIndex = foundIdx >= 0 ? foundIdx : curIdx + 1;
          const remainingAfterPick = activeQueue
            .slice(nextIndex + 1)
            .filter(
              (t) =>
                !isTrackSessionBanned(t) &&
                !areTracksSameSong(t, seedTrack) &&
                !areTracksSameSong(t, pickedFromUpcoming) &&
                buildTrackFingerprints(t).canonicalKey !== outgoingFp.canonicalKey
            );
          const cohesiveRemaining = countCohesiveUnplayedTracks(
            chosenTrack,
            remainingAfterPick,
            recentTrackIdsRef.current,
            recentCoreTitlesRef.current
          );
          shouldTopUpTail = cohesiveRemaining <= 5;
        } else {
          const cleanFallbackPool = fallbackPool.filter(
            (t) => !isTrackSessionBanned(t) && !areTracksSameSong(t, seedTrack)
          );
          const pickedFromPool = pickSmartNextTrack(
            seedTrack,
            cleanFallbackPool,
            recentTrackIdsRef.current,
            recentCoreTitlesRef.current,
            tasteProfileRef.current,
            undefined,
            undefined,
            recentArtistHistoryRef.current
          );
          if (pickedFromPool) {
            const expandedQueue = buildCohesiveSmartQueue(
              pickedFromPool,
              cleanFallbackPool,
              recentTrackIdsRef.current,
              18,
              recentCoreTitlesRef.current,
              tasteProfileRef.current
            );
            const prefix = activeQueue.slice(0, Math.max(0, curIdx) + 1);
            const nextQueue = [...prefix, ...expandedQueue];
            syncQueue(nextQueue);
            chosenTrack = pickedFromPool;
            nextIndex = prefix.length;
            shouldTopUpTail =
              countCohesiveUnplayedTracks(
                chosenTrack,
                expandedQueue.slice(1),
                recentTrackIdsRef.current,
                recentCoreTitlesRef.current
              ) <= 5;
          } else {
            const reservePool = getDiscoveryReservePool(classifyTrackDNA(seedTrack)).filter(
              (t) =>
                !isTrackSessionBanned(t) &&
                !areTracksSameSong(t, seedTrack) &&
                classifyTrackDNA(t).languageBucket === seedBucket
            );
            const pickedFromReserve = pickSmartNextTrack(
              seedTrack,
              reservePool,
              recentTrackIdsRef.current,
              recentCoreTitlesRef.current,
              tasteProfileRef.current,
              undefined,
              undefined,
              recentArtistHistoryRef.current
            );
            if (pickedFromReserve) {
              const expandedReserveQueue = buildCohesiveSmartQueue(
                pickedFromReserve,
                reservePool,
                recentTrackIdsRef.current,
                18,
                recentCoreTitlesRef.current,
                tasteProfileRef.current
              );
              const prefix = activeQueue.slice(0, Math.max(0, curIdx) + 1);
              syncQueue([...prefix, ...expandedReserveQueue]);
              chosenTrack = pickedFromReserve;
              nextIndex = prefix.length;
              shouldTopUpTail = true;
            } else {
              const ctxId = queueContextIdRef.current;
              const chainedSeed =
                selectNextRadioSeedTrack(seedTrack, [
                  ...activeQueue,
                  ...viralTracksRef.current,
                  ...personalizedTracksRef.current,
                ]) || seedTrack;
              void fetchCohesiveSmartNextCandidates(
                chainedSeed,
                recentTrackIdsRef.current,
                recentCoreTitlesRef.current,
                tasteProfileRef.current,
                undefined,
                fromAutoEnded ? { allowWhileHiddenPlayback: true } : undefined
              ).then((liveCands) => {
                if (ctxId !== queueContextIdRef.current) return;
                const strictFresh = liveCands.filter(
                  (t) =>
                    !isTrackSessionBanned(t) &&
                    !areTracksSameSong(t, seedTrack) &&
                    classifyTrackDNA(t).languageBucket === seedBucket
                );
                const freshUnplayed =
                  strictFresh.length > 0
                    ? strictFresh
                    : liveCands.filter(
                        (t) => !isTrackSessionBanned(t) && !areTracksSameSong(t, seedTrack)
                      );
                if (freshUnplayed.length === 0) return;
                const firstLive = freshUnplayed[0];
                const newQueue = [seedTrack, ...freshUnplayed];
                syncQueue(newQueue);
                currentQueueIndexRef.current = 1;
                startLockedTrackPlayback(firstLive, firstLive.preferredEffect, 0, {
                  transitionMode: fromAutoEnded ? 'auto_crossfade' : 'manual',
                  direction: 1,
                });
              });
              return;
            }
          }
        }
      }

      if (!chosenTrack && activeQueue.length > 0) {
        const curIdx = Math.max(-1, currentQueueIndexRef.current);
        const afterIdx = activeQueue.findIndex(
          (t, i) => i > curIdx && !isTrackSessionBanned(t) && (!seedTrack || !areTracksSameSong(t, seedTrack))
        );
        const wrapIdx =
          afterIdx >= 0
            ? afterIdx
            : activeQueue.findIndex(
                (t) => !isTrackSessionBanned(t) && (!seedTrack || !areTracksSameSong(t, seedTrack))
              );
        if (wrapIdx >= 0) {
          chosenTrack = activeQueue[wrapIdx];
          nextIndex = wrapIdx;
          shouldTopUpTail = activeQueue.length - 1 - nextIndex <= 3;
        }
      }

      if (!chosenTrack && rawFallbackPool.length > 0) {
        const eligibleAltPool = deduplicateTracks([
          ...activeQueue,
          ...rawFallbackPool,
        ]).filter(
          (t) => !isTrackSessionBanned(t) && (!seedTrack || !areTracksSameSong(t, seedTrack))
        );
        const searchPool =
          eligibleAltPool.length > 0
            ? eligibleAltPool
            : deduplicateTracks([...activeQueue, ...rawFallbackPool]).filter(
                (t) => !seedTrack || !areTracksSameSong(t, seedTrack)
              );

        let smartAlt: Track | null = seedTrack
          ? pickSmartNextTrack(
              seedTrack,
              searchPool,
              recentTrackIdsRef.current,
              recentCoreTitlesRef.current,
              tasteProfileRef.current,
              undefined,
              undefined,
              recentArtistHistoryRef.current
            )
          : null;

        if (!smartAlt && seedTrack && searchPool.length > 0) {
          const seedDna = classifyTrackDNA(seedTrack);
          let bestScore = -1e9;
          for (const cand of searchPool) {
            const candDna = classifyTrackDNA(cand);
            let score = 0;
            if (seedDna.languageBucket !== 'unknown' && candDna.languageBucket === seedDna.languageBucket) {
              score += 60;
            } else if (seedDna.languageBucket === candDna.languageBucket) {
              score += 25;
            } else if (candDna.languageBucket === 'dj_edm_jj' && seedDna.languageBucket !== 'dj_edm_jj') {
              score -= 60;
            }
            if (candDna.subGenre === seedDna.subGenre) score += 35;
            if (candDna.mood === seedDna.mood) score += 28;
            if (candDna.tempoFeel === seedDna.tempoFeel) score += 12;
            score -= Math.abs(candDna.energyLevel - seedDna.energyLevel) * 14;
            if (candDna.formatMode === seedDna.formatMode) score += 10;
            const tasteScore = scoreCandidateTaste(cand, tasteProfileRef.current).total;
            score += Math.max(-20, Math.min(30, tasteScore / 3));
            if (score > bestScore) {
              bestScore = score;
              smartAlt = cand;
            }
          }
        }

        if (smartAlt) {
          const smartRest = seedTrack
            ? buildCohesiveSmartQueue(
                seedTrack,
                searchPool.filter((t) => t.id !== smartAlt!.id),
                recentTrackIdsRef.current,
                14,
                recentCoreTitlesRef.current,
                tasteProfileRef.current
              ).slice(1)
            : [];
          const baseList = seedTrack ? [seedTrack, smartAlt] : [smartAlt];
          syncQueue([...baseList, ...smartRest]);
          chosenTrack = smartAlt;
          nextIndex = seedTrack ? 1 : 0;
          shouldTopUpTail = true;
        }
      }

      if (!chosenTrack) return;

      const now = Date.now();
      if (fromAutoEnded) {
        lastAutoEndedRef.current = { trackId: currentTrackRef.current?.id || '', at: now };
      }
      const isRapidSkip = !fromAutoEnded && now - lastTrackDispatchAtRef.current < 280;
      currentQueueIndexRef.current = nextIndex;
      lastTrackDispatchAtRef.current = now;
      startLockedTrackPlayback(
        chosenTrack,
        chosenTrack.preferredEffect,
        isRapidSkip ? 200 : 0,
        {
          transitionMode: fromAutoEnded ? 'auto_crossfade' : 'manual',
          direction: 1,
        }
      );

      if (shouldTopUpTail) {
        scheduleQueueHydrationDebounced(chosenTrack, queueContextIdRef.current);
      }
    },
    [engineState.autoDjMixActive, scheduleQueueHydrationDebounced, showAudioToast, startLockedTrackPlayback, syncQueue]
  );

  const handlePrevTrack = useCallback(() => {
    lastUserActionAtRef.current = Date.now();
    userActionIntentRef.current = true;
    markUserToggleAction(true);
    userIntentPlayRef.current = true;
    shouldAutoPlayRef.current = true;
    soundclubEngine.setUserIntentPlay(true);
    soundclubEngine.unlockAudioForUserGesture();

    const cur = currentTrackRef.current;
    const activeQueue = queueRef.current;
    if (!cur && activeQueue.length === 0 && historyStackRef.current.length === 0) return;

    const nowMs = Date.now();
    const curPosSec = soundclubEngine.getLiveLyricsClock().time;
    if (
      skipDebounceTimerRef.current === null &&
      cur &&
      curPosSec > 4.0 &&
      nowMs - lastPrevTapAtRef.current > 2000
    ) {
      lastPrevTapAtRef.current = nowMs;
      handleSeekTo(0);
      return;
    }
    lastPrevTapAtRef.current = 0;

    if (lyricsDebounceTimerRef.current !== null) {
      window.clearTimeout(lyricsDebounceTimerRef.current);
      lyricsDebounceTimerRef.current = null;
    }
    playGenerationRef.current += 1;
    playAbortControllerRef.current?.abort();
    lyricsAbortControllerRef.current?.abort();
    lastUserActionAtRef.current = Date.now();
    userActionIntentRef.current = true;
    userIntentPlayRef.current = true;
    shouldAutoPlayRef.current = true;
    soundclubEngine.setUserIntentPlay(true);
    markUserToggleAction(true);
    if (isNativeAndroidPlatform()) {
      cancelPendingNativeLoad(clientRequestIdRef.current);
      stopNativePlaybackImmediateForSwitch();
    }
    const isRapidSkip = nowMs - lastTrackDispatchAtRef.current < 280;
    const debounceMs = isRapidSkip ? 200 : 0;

    let poppedPrev: Track | null = null;
    let remainingHistory = historyStackRef.current;
    while (remainingHistory.length > 0) {
      const popped = popPlayHistoryTrack(remainingHistory);
      remainingHistory = popped.nextStack;
      if (popped.prevTrack && popped.prevTrack.id !== cur?.id) {
        poppedPrev = popped.prevTrack;
        break;
      }
    }

    if (poppedPrev) {
      historyStackRef.current = remainingHistory;
      persistAndSyncPlayHistory(remainingHistory);

      if (cur && cur.id !== poppedPrev.id) {
        if (upNextReturnStackRef.current[0]?.id !== cur.id) {
          upNextReturnStackRef.current = [cur, ...upNextReturnStackRef.current].slice(0, 50);
        }
      }

      if (queueIsCustomPlaylistRef.current && activeQueue.length > 0) {
        const idxInQ = activeQueue.findIndex((t) => t.id === poppedPrev!.id);
        if (idxInQ >= 0) {
          currentQueueIndexRef.current = idxInQ;
        } else {
          const rest = activeQueue.filter((t) => t.id !== poppedPrev!.id);
          syncQueue([poppedPrev, ...rest]);
          currentQueueIndexRef.current = 0;
        }
      } else {
        const excludedIds = new Set<string>([
          poppedPrev.id,
          ...upNextReturnStackRef.current.map((t) => t.id),
        ]);
        const restQueue = activeQueue.filter((t) => !excludedIds.has(t.id));
        const nextQueue = [poppedPrev, ...upNextReturnStackRef.current, ...restQueue];
        syncQueue(nextQueue);
        currentQueueIndexRef.current = 0;
      }

      lastTrackDispatchAtRef.current = nowMs;
      startLockedTrackPlayback(poppedPrev, poppedPrev.preferredEffect, debounceMs, {
        transitionMode: 'manual',
        direction: -1,
      });
      return;
    }

    historyStackRef.current = remainingHistory;
    persistAndSyncPlayHistory(remainingHistory);

    const step = resolvePrevQueueStep({
      queue: activeQueue,
      currentTrack: cur,
      currentIndex: currentQueueIndexRef.current,
    });
    if (step && !step.wasAtStart && step.prevTrack.id !== cur?.id) {
      if (cur) {
        if (upNextReturnStackRef.current[0]?.id !== cur.id) {
          upNextReturnStackRef.current = [cur, ...upNextReturnStackRef.current].slice(0, 50);
        }
      }
      currentQueueIndexRef.current = step.prevIndex;
      lastTrackDispatchAtRef.current = nowMs;
      startLockedTrackPlayback(step.prevTrack, step.prevTrack.preferredEffect, debounceMs, {
        transitionMode: 'manual',
        direction: -1,
      });
      return;
    }

    handleSeekTo(0);
  }, [handleSeekTo, startLockedTrackPlayback, syncQueue]);

  useEffect(() => {
    soundclubEngine.setOnEnded(() => handleNextTrack(true));
    return () => soundclubEngine.setOnEnded(null);
  }, [handleNextTrack]);

  const reconcileNativeAdvancedTrack = useCallback(
    async (
      explicitEvent?:
        | NativeTrackAdvancedEvent
        | NativeTrackChangedEvent
        | NativeTakeoverSnapshot
        | null
    ) => {
      if (!isNativeAndroidPlatform()) return;
      const snapshot = explicitEvent ?? (await getActiveTrackState());
      if (!snapshot) return;
      if ('takeoverActive' in snapshot && !snapshot.takeoverActive && !explicitEvent) {
        return;
      }

      const nativeEvent = snapshot as Partial<NativeTrackChangedEvent>;
      const eventTrackMeta = nativeEvent.track;
      const evtSource = (nativeEvent.source || '').trim();
      const isNativeInitiatedSource =
        evtSource === 'notification' ||
        evtSource === 'dynamic_island' ||
        evtSource === 'media_session' ||
        evtSource === 'auto_next' ||
        evtSource === 'skip_recovery';

      const cur = currentTrackRef.current;
      const snapTrackId = (
        snapshot.trackId ||
        eventTrackMeta?.id ||
        eventTrackMeta?.trackId ||
        ''
      ).trim();
      const snapTitle = (snapshot.title || eventTrackMeta?.title || '').trim();
      const snapArtist = (snapshot.artist || eventTrackMeta?.artist || '').trim();
      const snapTitleLower = snapTitle.toLowerCase();
      const snapSessionId = Number(snapshot.sessionId || snapshot.playSessionId || 0);

      const isSameAsCurrent =
        Boolean(cur) &&
        ((snapTrackId && cur?.id === snapTrackId) ||
          (!snapTrackId &&
            Boolean(snapTitleLower) &&
            snapTitleLower === cur!.title.trim().toLowerCase()));

      if (!snapTrackId && (!snapTitleLower || snapTitleLower === 'soundway')) {
        return;
      }
      if (isSameAsCurrent) {
        if (snapSessionId > playSessionIdRef.current) {
          playSessionIdRef.current = snapSessionId;
        }
        const snapDurFromMs =
          typeof snapshot.durationMs === 'number' && snapshot.durationMs > 1000
            ? snapshot.durationMs / 1000
            : 0;
        const snapDurFromSec =
          typeof snapshot.durationSec === 'number' && snapshot.durationSec > 0
            ? snapshot.durationSec > 10000
              ? snapshot.durationSec / 1000
              : snapshot.durationSec
            : 0;
        const sameDurSec = snapDurFromSec || snapDurFromMs || engineDurationRef.current || 0;
        const snapState = 'state' in snapshot ? snapshot.state : undefined;
        const snapPrepared = snapshot.isPrepared !== false && snapState !== 'LOADING';
        const snapBuffering = Boolean(snapshot.isBuffering ?? !snapPrepared);
        const samePosRaw = !snapPrepared ? 0 : Math.max(0, (snapshot.positionMs || 0) / 1000);
        const samePosSec = sameDurSec > 0 ? Math.min(samePosRaw, sameDurSec) : samePosRaw;
        const explicitlyPaused = nativeEvent.userExplicitlyPaused === true;
        const samePlaying =
          typeof snapshot.isPlaying === 'boolean'
            ? snapshot.isPlaying
            : nativeEvent.userExplicitlyPaused === false
            ? true
            : explicitlyPaused
            ? false
            : engineIsPlayingRef.current;

        if (typeof nativeEvent.userExplicitlyPaused === 'boolean') {
          userIntentPlayRef.current = !nativeEvent.userExplicitlyPaused;
          shouldAutoPlayRef.current = !nativeEvent.userExplicitlyPaused;
          markUserToggleAction(!nativeEvent.userExplicitlyPaused);
        }

        if (sameDurSec > 0) {
          engineDurationRef.current = sameDurSec;
        }
        engineIsLoadingRef.current = !snapPrepared;
        engineIsPlayingRef.current = samePlaying;
        setNativePlaybackFlags({ isPrepared: snapPrepared, isBuffering: snapBuffering });
        lastEngineTimePushAtRef.current = Date.now();
        lastEngineTimePushValRef.current = samePosSec;
        setEngineState((prev) => ({
          ...prev,
          isLoading: !snapPrepared,
          isPlaying: samePlaying,
          currentTime: samePosSec,
          ...(sameDurSec > 0 ? { duration: sameDurSec } : {}),
        }));
        stampLocalMonotonicClock(
          Math.round(samePosSec * 1000),
          samePlaying,
          1,
          !snapPrepared
        );
        publishPlaybackProgress(samePosSec, sameDurSec, cur?.id);
        soundclubEngine.syncExternalNativeTrack({
          track: cur!,
          sessionId: snapSessionId > 0 ? snapSessionId : playSessionIdRef.current,
          positionSec: samePosSec,
          durationSec: sameDurSec,
          isPlaying: samePlaying,
          isLoading: !snapPrepared,
        });
        return;
      }
      if (
        !isNativeInitiatedSource &&
        snapSessionId > 0 &&
        snapSessionId < playSessionIdRef.current &&
        Date.now() - lastTrackDispatchAtRef.current < 1500
      ) {
        return;
      }
      if (snapSessionId > 0 && snapSessionId < playSessionIdRef.current && cur) {
        return;
      }

      const activeQueue = queueRef.current;
      const mapNativeItemToTrack = (item: NativeUpNextQueueItem): Track => {
        const existing =
          activeQueue.find((t) => t.id === item.trackId) ||
          historyStackRef.current.find((t) => t.id === item.trackId) ||
          (cur && cur.id === item.trackId ? cur : undefined);
        const itemDurSec =
          typeof item.durationSec === 'number' && item.durationSec > 0
            ? Math.round(item.durationSec)
            : typeof item.durationMs === 'number' && item.durationMs > 1000
            ? Math.round(item.durationMs / 1000)
            : existing?.officialDuration || existing?.duration || 180;
        return {
          ...(existing || {}),
          id: item.trackId || existing?.id || `native_q_${Date.now()}`,
          title: (item.title || existing?.title || 'Soundway').trim(),
          artist: (item.artist || existing?.artist || 'Pemutar Musik').trim(),
          album: (item.album || existing?.album || 'Soundway').trim(),
          artworkUrl: item.artworkUrl || existing?.artworkUrl || '',
          streamUrl: item.streamUrl || existing?.streamUrl || '',
          ...(item.backupUrls?.length ? { fallbackUrls: item.backupUrls } : {}),
          ...(item.headers ? { streamHeaders: item.headers } : {}),
          duration: itemDurSec,
          officialDuration: itemDurSec > 45 ? itemDurSec : existing?.officialDuration,
          source: existing?.source || cur?.source || 'itunes',
        };
      };

      let matchedIndex = -1;
      if (snapTrackId) {
        matchedIndex = activeQueue.findIndex((t) => t.id === snapTrackId);
      }
      if (matchedIndex < 0 && snapTitleLower) {
        const snapArtistLower = snapArtist.toLowerCase();
        matchedIndex = activeQueue.findIndex(
          (t) =>
            t.title.trim().toLowerCase() === snapTitleLower &&
            (!snapArtistLower || t.artist.trim().toLowerCase() === snapArtistLower)
        );
      }
      if (matchedIndex < 0 && snapTitleLower) {
        matchedIndex = activeQueue.findIndex(
          (t) => t.title.trim().toLowerCase() === snapTitleLower
        );
      }

      const durFromMs =
        typeof snapshot.durationMs === 'number' && snapshot.durationMs > 1000
          ? Math.round(snapshot.durationMs / 1000)
          : typeof eventTrackMeta?.durationMs === 'number' && eventTrackMeta.durationMs > 1000
          ? Math.round(eventTrackMeta.durationMs / 1000)
          : 0;
      const durFromSec =
        typeof snapshot.durationSec === 'number' && snapshot.durationSec > 0
          ? Math.round(
              snapshot.durationSec > 10000 ? snapshot.durationSec / 1000 : snapshot.durationSec
            )
          : typeof eventTrackMeta?.duration === 'number' && eventTrackMeta.duration > 0
          ? Math.round(eventTrackMeta.duration)
          : 0;

      const baseTrack: Track =
        matchedIndex >= 0
          ? activeQueue[matchedIndex]
          : {
              id: snapTrackId || `native_adv_${Date.now()}`,
              title: snapTitle || 'Soundway',
              artist: snapArtist || 'Pemutar Musik',
              album: (snapshot.album || eventTrackMeta?.album || 'Soundway').trim() || 'Soundway',
              artworkUrl:
                snapshot.artworkUrl ||
                eventTrackMeta?.artworkUrl ||
                eventTrackMeta?.artwork ||
                '',
              streamUrl: snapshot.streamUrl || eventTrackMeta?.streamUrl || '',
              duration: durFromSec || durFromMs || 180,
              officialDuration: durFromSec || durFromMs || undefined,
              source: eventTrackMeta?.source || cur?.source || 'itunes',
            };

      const durSec =
        durFromSec ||
        durFromMs ||
        baseTrack.officialDuration ||
        baseTrack.duration ||
        0;
      const resolvedArt =
        baseTrack.artworkUrl ||
        snapshot.artworkUrl ||
        eventTrackMeta?.artworkUrl ||
        eventTrackMeta?.artwork ||
        '';
      const resolvedStream = snapshot.streamUrl || eventTrackMeta?.streamUrl || baseTrack.streamUrl;
      const hydratedTrack: Track = {
        ...baseTrack,
        ...(resolvedArt ? { artworkUrl: resolvedArt } : {}),
        ...(resolvedStream ? { streamUrl: resolvedStream } : {}),
        ...(durSec > 45 ? { duration: durSec, officialDuration: durSec } : {}),
      };

      const isNativePrevAdvance = Boolean(
        (explicitEvent && 'isPrevious' in explicitEvent && explicitEvent.isPrevious) ||
          nativeEvent.isPrevious
      );
      if (isNativeInitiatedSource && Array.isArray(nativeEvent.playHistoryStack)) {
        const mappedHistory = nativeEvent.playHistoryStack
          .filter((item) => item && (item.trackId || item.title))
          .map(mapNativeItemToTrack);
        if (mappedHistory.length > 0 || isNativePrevAdvance) {
          historyStackRef.current = mappedHistory.slice(-50);
          savePlayHistoryStack(historyStackRef.current);
        }
      } else if (cur && cur.id !== hydratedTrack.id) {
        if (isNativePrevAdvance) {
          const stackTop = historyStackRef.current[historyStackRef.current.length - 1];
          if (stackTop && stackTop.id === hydratedTrack.id) {
            const popped = popPlayHistoryTrack(historyStackRef.current);
            historyStackRef.current = popped.nextStack;
            savePlayHistoryStack(historyStackRef.current);
          }
          if (upNextReturnStackRef.current[0]?.id !== cur.id) {
            upNextReturnStackRef.current = [cur, ...upNextReturnStackRef.current].slice(0, 50);
          }
        } else {
          if (upNextReturnStackRef.current[0]?.id === hydratedTrack.id) {
            upNextReturnStackRef.current.shift();
          }
          historyStackRef.current = pushPlayHistoryTrack(historyStackRef.current, cur);
          savePlayHistoryStack(historyStackRef.current);
        }
      }

      if (cur && cur.id !== hydratedTrack.id) {
        recordSessionPlayedTrack(cur, true);
        playedTrackIdsRef.current.add(cur.id);
        const prevKey = normalizeTitleDedupeKey(cur.title, cur.artist);
        if (prevKey) playedNormalizedTitlesRef.current.add(prevKey);
      }
      recordSessionPlayedTrack(hydratedTrack, true);
      playedTrackIdsRef.current.add(hydratedTrack.id);
      pushRecentTrackId(hydratedTrack.id, hydratedTrack.title, hydratedTrack.artist);
      const curKey = normalizeTitleDedupeKey(hydratedTrack.title, hydratedTrack.artist);
      if (curKey) playedNormalizedTitlesRef.current.add(curKey);

      if (isNativeInitiatedSource && Array.isArray(nativeEvent.upNextQueue) && nativeEvent.upNextQueue.length > 0) {
        const nativeUpcoming = nativeEvent.upNextQueue
          .filter((item) => item && item.trackId && item.trackId !== hydratedTrack.id)
          .map(mapNativeItemToTrack);
        const nativeUpcomingIds = new Set<string>([
          hydratedTrack.id,
          ...nativeUpcoming.map((t) => t.id),
        ]);
        const tailLocal = activeQueue.filter((t) => !nativeUpcomingIds.has(t.id));
        const nextQueue = [hydratedTrack, ...nativeUpcoming, ...tailLocal];
        currentQueueIndexRef.current = 0;
        syncQueue(nextQueue);
      } else if (isNativePrevAdvance && !queueIsCustomPlaylistRef.current) {
        const excludedIds = new Set<string>([
          hydratedTrack.id,
          ...upNextReturnStackRef.current.map((t) => t.id),
        ]);
        const restQueue = activeQueue.filter((t) => !excludedIds.has(t.id));
        const nextQueue = [hydratedTrack, ...upNextReturnStackRef.current, ...restQueue];
        currentQueueIndexRef.current = 0;
        syncQueue(nextQueue);
      } else if (matchedIndex >= 0) {
        currentQueueIndexRef.current = matchedIndex;
      } else {
        const nextQueue = [hydratedTrack, ...activeQueue.filter((t) => t.id !== hydratedTrack.id)];
        currentQueueIndexRef.current = 0;
        syncQueue(nextQueue);
      }

      const newSessionId =
        snapSessionId > 0
          ? Math.max(playSessionIdRef.current + 1, snapSessionId)
          : ++playSessionIdRef.current;
      playGenerationRef.current += 1;
      playSessionIdRef.current = newSessionId;
      playAbortControllerRef.current?.abort();
      lyricsAbortControllerRef.current?.abort();
      lastTrackDispatchAtRef.current = Date.now();

      const explicitlyPaused = nativeEvent.userExplicitlyPaused === true;
      const resolvedPlaying =
        typeof snapshot.isPlaying === 'boolean'
          ? snapshot.isPlaying
          : nativeEvent.userExplicitlyPaused === false
          ? true
          : !explicitlyPaused;
      if (typeof nativeEvent.userExplicitlyPaused === 'boolean') {
        userIntentPlayRef.current = !nativeEvent.userExplicitlyPaused;
        shouldAutoPlayRef.current = !nativeEvent.userExplicitlyPaused;
        markUserToggleAction(!nativeEvent.userExplicitlyPaused);
      } else if (resolvedPlaying) {
        userIntentPlayRef.current = true;
        shouldAutoPlayRef.current = true;
        markUserToggleAction(true);
      }

      const snapState = 'state' in snapshot ? snapshot.state : undefined;
      const snapPrepared = snapshot.isPrepared !== false && snapState !== 'LOADING';
      const snapBuffering = Boolean(snapshot.isBuffering ?? !snapPrepared);
      const rawResolvedPos = !snapPrepared
        ? 0
        : isNativeInitiatedSource
        ? Math.max(0, (snapshot.positionMs || 0) / 1000)
        : explicitEvent && 'positionMs' in explicitEvent && !('takeoverActive' in explicitEvent)
        ? 0
        : Math.max(0, (snapshot.positionMs || 0) / 1000);
      const resolvedPosSec = durSec > 0 ? Math.min(rawResolvedPos, durSec) : rawResolvedPos;

      seekGuardRef.current = null;
      lastEngineTimePushAtRef.current = Date.now();
      lastEngineTimePushValRef.current = resolvedPosSec;

      playSessionRef.current = {
        trackId: hydratedTrack.id,
        maxSec: resolvedPosSec,
        duration: durSec || 210,
        started: resolvedPosSec > 3,
        completed65: false,
        completed75: false,
        credited: false,
        penalized: false,
        earlySkipPenalized: false,
        ready: snapPrepared,
      };

      setTrackTransitionDir(isNativePrevAdvance ? -1 : 1);
      if (playbackErrorRef.current && playbackErrorRef.current.trackId !== hydratedTrack.id) {
        updatePlaybackError(null);
      }
      currentTrackRef.current = hydratedTrack;
      setCurrentTrack(hydratedTrack);
      engineDurationRef.current = durSec;
      engineIsLoadingRef.current = !snapPrepared;
      engineIsPlayingRef.current = resolvedPlaying;
      setNativePlaybackFlags({ isPrepared: snapPrepared, isBuffering: snapBuffering });
      setEngineState((prev) => ({
        ...prev,
        isLoading: !snapPrepared,
        isPlaying: resolvedPlaying,
        currentTime: resolvedPosSec,
        duration: durSec || (hydratedTrack as Track & { durationSec?: number }).durationSec || hydratedTrack.officialDuration || hydratedTrack.duration || 0,
      }));
      stampLocalMonotonicClock(
        Math.round(resolvedPosSec * 1000),
        resolvedPlaying,
        1,
        !snapPrepared
      );
      publishPlaybackProgress(resolvedPosSec, durSec, hydratedTrack.id);
      soundclubEngine.syncExternalNativeTrack({
        track: hydratedTrack,
        sessionId: newSessionId,
        positionSec: resolvedPosSec,
        durationSec: durSec,
        isPlaying: resolvedPlaying,
        isLoading: !snapPrepared,
      });
      syncMediaSessionMetadata(hydratedTrack, resolvedPlaying);
      syncMediaSessionPosition(durSec, resolvedPosSec, 1);

      activeTrackLyricsRef.current = [];
      activeMatchedLyricDurationRef.current = undefined;
      setActiveTrackLyrics([]);
      setActiveMatchedLyricDuration(undefined);
      const cachedLyric = getCachedLyrics(
        hydratedTrack.title,
        hydratedTrack.artist,
        hydratedTrack.id,
        durSec > 20 ? durSec : hydratedTrack.officialDuration || hydratedTrack.duration
      );
      if (cachedLyric) {
        activeTrackLyricsRef.current = cachedLyric.syncedLines;
        activeMatchedLyricDurationRef.current = cachedLyric.matchedDuration;
        setActiveTrackLyrics(cachedLyric.syncedLines);
        setActiveMatchedLyricDuration(cachedLyric.matchedDuration);
        soundclubEngine.setTrackLyricBounds(
          hydratedTrack.id,
          extractLyricBoundaryTimes(cachedLyric),
          newSessionId,
          cachedLyric.syncedLines,
          durSec > 45 ? durSec : undefined
        );
      } else {
        const lyricsController = new AbortController();
        lyricsAbortControllerRef.current = lyricsController;
        void fetchTrackLyrics(
          hydratedTrack.title,
          hydratedTrack.artist,
          lyricsController.signal,
          durSec > 20 ? durSec : hydratedTrack.officialDuration || hydratedTrack.duration,
          0,
          { trackId: hydratedTrack.id }
        )
          .then((res) => {
            if (
              !lyricsController.signal.aborted &&
              currentTrackRef.current?.id === hydratedTrack.id &&
              playSessionIdRef.current === newSessionId
            ) {
              activeTrackLyricsRef.current = res.syncedLines || [];
              setActiveTrackLyrics(res.syncedLines || []);
              setActiveMatchedLyricDuration(res.matchedDuration);
              soundclubEngine.setTrackLyricBounds(
                hydratedTrack.id,
                extractLyricBoundaryTimes(res),
                newSessionId,
                res.syncedLines,
                durSec > 45 ? durSec : res.matchedDuration
              );
            }
          })
          .catch(() => {});
      }

      const nextUpcoming = getUpcomingLookaheadTracks(hydratedTrack, queueRef.current, 1)[0];
      if (nextUpcoming) {
        const cachedUpNext = getCachedPlayableTrack(nextUpcoming);
        if (cachedUpNext?.streamUrl) {
          void setNextTrack({
            url: cachedUpNext.streamUrl,
            title: cachedUpNext.title,
            artist: cachedUpNext.artist,
            album: cachedUpNext.album,
            artworkUrl: cachedUpNext.artworkUrl,
            headers: cachedUpNext.streamHeaders,
            durationSec: cachedUpNext.officialDuration || cachedUpNext.duration,
            trackId: cachedUpNext.id,
          });
        } else {
          void prewarmNextTrackMetadataOnly(nextUpcoming)
            .then((resolvedUpNext) => {
              if (currentTrackRef.current?.id !== hydratedTrack.id || !resolvedUpNext?.streamUrl) return;
              void setNextTrack({
                url: resolvedUpNext.streamUrl,
                title: resolvedUpNext.title,
                artist: resolvedUpNext.artist,
                album: resolvedUpNext.album,
                artworkUrl: resolvedUpNext.artworkUrl,
                headers: resolvedUpNext.streamHeaders,
                durationSec: resolvedUpNext.officialDuration || resolvedUpNext.duration,
                trackId: resolvedUpNext.id,
              });
            })
            .catch(() => {});
        }
      }

      if (
        (matchedIndex < 0 ||
          countCohesiveUnplayedTracks(
            hydratedTrack,
            queueRef.current.slice(Math.max(0, currentQueueIndexRef.current + 1)),
            recentTrackIdsRef.current,
            recentCoreTitlesRef.current
          ) < 6) &&
        !queueIsCustomPlaylistRef.current
      ) {
        void topUpQueueTailInBackground(hydratedTrack, queueContextIdRef.current, true);
      }
    },
    [pushRecentTrackId, syncQueue, topUpQueueTailInBackground, updatePlaybackError]
  );

  useEffect(() => {
    reconcileNativeTrackRef.current = reconcileNativeAdvancedTrack;
  }, [reconcileNativeAdvancedTrack]);

  // Native MediaSession + Android Foreground MusicPlaybackService integration for Lock Screen, Notification & Background Survival
  useEffect(() => {
    const handlers = {
      onPlay: () => {
        lastUserActionAtRef.current = Date.now();
        userActionIntentRef.current = true;
        markUserToggleAction(true);
        userIntentPlayRef.current = true;
        shouldAutoPlayRef.current = true;
        if (currentTrackRef.current) {
          syncMediaSessionMetadata(currentTrackRef.current, true);
        }
        if (soundclubEngine.isNativeAndroidBackend()) {
          soundclubEngine.applyExternalNativeState(true);
          return;
        }
        soundclubEngine.unlockAudioForUserGesture();
        if (!soundclubEngine.getLiveLyricsClock().isPlaying) handleTogglePlay();
      },
      onPause: () => {
        lastUserActionAtRef.current = Date.now();
        userActionIntentRef.current = false;
        markUserToggleAction(false);
        userIntentPlayRef.current = false;
        shouldAutoPlayRef.current = false;
        if (currentTrackRef.current) {
          syncMediaSessionMetadata(currentTrackRef.current, false);
        }
        if (soundclubEngine.isNativeAndroidBackend()) {
          soundclubEngine.applyExternalNativeState(false);
          return;
        }
        soundclubEngine.setUserIntentPlay(false);
        if (soundclubEngine.getLiveLyricsClock().isPlaying) soundclubEngine.pausePlayback();
      },
      onNext: () => handleNextTrack(false),
      onPrev: () => handlePrevTrack(),
      onSeekTo: (timeSec: number) => handleSeekTo(timeSec),
      onSeekBy: (deltaSec: number) => {
        const cur = soundclubEngine.getLiveLyricsClock().time;
        handleSeekTo(Math.max(0, cur + deltaSec));
      },
      onStop: () => {
        userIntentPlayRef.current = false;
        shouldAutoPlayRef.current = false;
        soundclubEngine.setUserIntentPlay(false);
        soundclubEngine.pausePlayback();
        stopNativePlaybackService();
      },
      onEnded: () => handleNextTrack(true),
      onNativeTrackAdvanced: (event?: NativeTrackAdvancedEvent) => {
        void reconcileNativeAdvancedTrack(event);
      },
    };
    const unsubWebMedia = registerMediaSessionHandlers(handlers);
    const unsubNativeMedia = registerNativeMediaActionHandlers(handlers);
    return () => {
      unsubWebMedia();
      unsubNativeMedia();
    };
  }, [handleTogglePlay, handleNextTrack, handlePrevTrack, handleSeekTo, reconcileNativeAdvancedTrack]);

  useEffect(() => {
    const targetRate =
      engineState.effect === 'sped_up'
        ? 1.22
        : engineState.effect === 'slowed_reverb'
        ? 0.85
        : 1.0;
    setNativePlaybackSpeed(targetRate);
    const audioEl = soundclubEngine.getActiveAudioElement();
    if (audioEl && Math.abs((audioEl.playbackRate || 1) - targetRate) > 0.01) {
      try {
        audioEl.playbackRate = targetRate;
      } catch {
        // ignore audio element rate errors
      }
    }
  }, [engineState.effect, currentTrack?.id, engineState.isPlaying]);

  useEffect(() => {
    const effectivePlaying =
      engineState.isPlaying || (engineState.isLoading && userIntentPlayRef.current);
    syncMediaSessionMetadata(currentTrack, effectivePlaying);
    const clock = soundclubEngine.getLiveLyricsClock();
    const effectiveRate =
      engineState.effect === 'sped_up'
        ? 1.22
        : engineState.effect === 'slowed_reverb'
        ? 0.85
        : clock.playbackRate || 1;
    const resolvedDur = engineState.duration > 0 ? engineState.duration : currentTrack?.duration || 0;
    if (currentTrack && resolvedDur > 0) {
      syncMediaSessionPosition(resolvedDur, clock.time, effectiveRate, effectivePlaying);
    }
    const idx = currentTrack ? queueRef.current.findIndex((t) => t.id === currentTrack.id) : -1;
    const suppressNativeNext =
      repeatMode === 'one' || sleepTimerState?.preset === 'end_of_track';
    const nextItem = suppressNativeNext || !currentTrack
      ? null
      : queueIsCustomPlaylistRef.current
      ? (idx >= 0 && queueRef.current[idx + 1] ? queueRef.current[idx + 1] : queueRef.current[0] || null)
      : (() => {
          const lookahead = getUpcomingLookaheadTracks(currentTrack, queueRef.current, 6);
          const curBucket = classifyTrackDNA(currentTrack).languageBucket;
          return (
            lookahead.find(
              (t) =>
                !isTrackSessionBanned(t) &&
                !areTracksSameSong(t, currentTrack) &&
                classifyTrackDNA(t).languageBucket === curBucket &&
                isHitQualityRadioTrack(t, currentTrack)
            ) ||
            lookahead.find(
              (t) => !isTrackSessionBanned(t) && !areTracksSameSong(t, currentTrack)
            ) ||
            (idx >= 0 && queueRef.current[idx + 1]
              ? queueRef.current[idx + 1]
              : queueRef.current.find((t) => t.id !== currentTrack.id) || null)
          );
        })();
    const nextTrack = nextItem && nextItem.id !== currentTrack?.id ? nextItem : null;
    const nextCached = nextTrack ? getCachedPlayableTrack(nextTrack) : null;
    syncNativePlaybackState(currentTrack, {
      isPlaying: effectivePlaying,
      streamUrl: soundclubEngine.getActiveStreamUrl() || currentTrack?.streamUrl || '',
      ...(currentTrack?.streamHeaders ? { headers: currentTrack.streamHeaders } : {}),
      positionSec: clock.time,
      durationSec: resolvedDur,
      playbackSpeed: effectiveRate,
      deviceLabel: engineState.deviceStatus.deviceLabel,
      playSessionId: playSessionIdRef.current,
      nextTrack,
      nextStreamUrl: nextCached?.streamUrl || '',
      nextHeaders: nextCached?.streamHeaders,
      force: true,
    });
  }, [
    currentTrack,
    engineState.isPlaying,
    engineState.isLoading,
    engineState.duration,
    engineState.effect,
    engineState.deviceStatus.deviceLabel,
    effectiveCapsule.showActiveLyricsInCapsule,
    repeatMode,
    sleepTimerState?.preset,
  ]);

  useEffect(() => {
    const syncBackgroundMediaSession = () => {
      const hidden = typeof document !== 'undefined' ? document.hidden : false;
      setAppPlaybackNetworkState({
        isPlaying: engineIsPlayingRef.current || userIntentPlayRef.current,
        hidden,
      });

      if (hidden && !engineIsPlayingRef.current && !userIntentPlayRef.current) {
        flushHomeSnapshotWrite();
        flushTasteProfileWrites();
        flushRecentPlayedHistoryWrites();
        if (queueDebounceTimerRef.current !== null) {
          window.clearTimeout(queueDebounceTimerRef.current);
          queueDebounceTimerRef.current = null;
        }
        if (skipDebounceTimerRef.current !== null) {
          window.clearTimeout(skipDebounceTimerRef.current);
          skipDebounceTimerRef.current = null;
        }
        playAbortControllerRef.current?.abort();
        searchAbortControllerRef.current?.abort();
      }

      soundclubEngine.ensureBackgroundAudioKeepAlive();
      const track = currentTrackRef.current;
      if (!track) {
        if (document.visibilityState === 'visible') {
          void refreshMeteredNetworkStatus();
        }
        return;
      }
      const clock = soundclubEngine.getLiveLyricsClock();
      const effectiveRate =
        engineEffectRef.current === 'sped_up'
          ? 1.22
          : engineEffectRef.current === 'slowed_reverb'
          ? 0.85
          : clock.playbackRate || 1;
      const dur = engineState.duration > 0 ? engineState.duration : track.duration || 0;
      const idx = queueRef.current.findIndex((t) => t.id === track.id);
      const suppressNativeNext =
        repeatModeRef.current === 'one' || sleepTimerRef.current?.preset === 'end_of_track';
      const nextItem = suppressNativeNext
        ? null
        : queueIsCustomPlaylistRef.current
        ? (idx >= 0 && queueRef.current[idx + 1] ? queueRef.current[idx + 1] : queueRef.current[0] || null)
        : (() => {
            const lookahead = getUpcomingLookaheadTracks(track, queueRef.current, 6);
            const curBucket = classifyTrackDNA(track).languageBucket;
            return (
              lookahead.find(
                (t) =>
                  !isTrackSessionBanned(t) &&
                  !areTracksSameSong(t, track) &&
                  classifyTrackDNA(t).languageBucket === curBucket &&
                  isHitQualityRadioTrack(t, track)
              ) ||
              lookahead.find(
                (t) => !isTrackSessionBanned(t) && !areTracksSameSong(t, track)
              ) ||
              (idx >= 0 && queueRef.current[idx + 1]
                ? queueRef.current[idx + 1]
                : queueRef.current.find((t) => t.id !== track.id) || null)
            );
          })();
      const nextTrack = nextItem && nextItem.id !== track.id ? nextItem : null;
      const nextCached = nextTrack ? getCachedPlayableTrack(nextTrack) : null;
      const isNativeActiveOrTransitioning =
        clock.isPlaying ||
        (soundclubEngine.isNativeAndroidBackend() &&
          userIntentPlayRef.current &&
          (engineIsPlayingRef.current || engineIsLoadingRef.current));
      if (isNativeActiveOrTransitioning) {
        syncMediaSessionMetadata(track, true);
        syncMediaSessionPosition(dur, clock.time, effectiveRate);
        syncNativePlaybackState(track, {
          isPlaying: true,
          streamUrl: soundclubEngine.getActiveStreamUrl() || track.streamUrl || '',
          ...(track.streamHeaders ? { headers: track.streamHeaders } : {}),
          positionSec: clock.time,
          durationSec: dur,
          playbackSpeed: effectiveRate,
          deviceLabel: engineDeviceLabelRef.current,
          playSessionId: playSessionIdRef.current,
          nextTrack,
          nextStreamUrl: nextCached?.streamUrl || '',
          nextHeaders: nextCached?.streamHeaders,
          force: true,
        });
      }
      if (document.visibilityState === 'visible') {
        void refreshMeteredNetworkStatus();
        void reconcileNativeAdvancedTrack().then(() => {
          if (currentTrackRef.current && (engineIsPlayingRef.current || userIntentPlayRef.current)) {
            void refreshUpcomingQueueStreams(currentTrackRef.current, queueRef.current);
          }
        });
      }
    };
    const handleNativeResume = () => {
      setAppPlaybackNetworkState({
        isPlaying: engineIsPlayingRef.current || userIntentPlayRef.current,
        hidden: typeof document !== 'undefined' ? document.hidden : false,
      });
      void refreshMeteredNetworkStatus();
      void reconcileNativeAdvancedTrack().then(() => {
        if (currentTrackRef.current && (engineIsPlayingRef.current || userIntentPlayRef.current)) {
          void refreshUpcomingQueueStreams(currentTrackRef.current, queueRef.current);
        }
      });
    };
    const handlePageHide = () => {
      flushHomeSnapshotWrite();
      flushTasteProfileWrites();
      flushRecentPlayedHistoryWrites();
      setAppPlaybackNetworkState({
        isPlaying: engineIsPlayingRef.current || userIntentPlayRef.current,
        hidden: true,
      });
      if (!engineIsPlayingRef.current && !userIntentPlayRef.current) {
        playAbortControllerRef.current?.abort();
        searchAbortControllerRef.current?.abort();
      }
    };
    const handleFreshStreamRequest = async (event: NativeRequestFreshStreamEvent) => {
      const evtTrackId = (event.trackId || '').trim();
      const evtTitle = (event.title || '').trim();
      const evtArtist = (event.artist || '').trim();
      const evtStreamUrl = (event.streamUrl || '').trim();
      const evtReason = (event.reason || 'exhausted').trim();
      const requestKey = `${evtTrackId || evtTitle}|${evtReason}|${evtStreamUrl}`;
      if (freshStreamRecoveryInFlightRef.current === requestKey) {
        return;
      }
      freshStreamRecoveryInFlightRef.current = requestKey;
      try {
        const candidatesPool = [
          ...(currentTrackRef.current ? [currentTrackRef.current] : []),
          ...queueRef.current,
        ];
        let targetTrack: Track | undefined;
        if (evtTrackId) {
          targetTrack = candidatesPool.find((t) => t.id === evtTrackId);
        }
        if (!targetTrack && evtTitle) {
          const titleLower = evtTitle.toLowerCase();
          const artistLower = evtArtist.toLowerCase();
          targetTrack =
            candidatesPool.find(
              (t) =>
                t.title.trim().toLowerCase() === titleLower &&
                (!artistLower || t.artist.trim().toLowerCase() === artistLower)
            ) || candidatesPool.find((t) => t.title.trim().toLowerCase() === titleLower);
        }
        if (!targetTrack && (evtTrackId || evtTitle)) {
          targetTrack = {
            id: evtTrackId || `native_rec_${Date.now()}`,
            title: evtTitle || 'Soundway',
            artist: evtArtist || 'Pemutar Musik',
            album: 'Soundway',
            artworkUrl: currentTrackRef.current?.artworkUrl || '',
            streamUrl: '',
            duration: currentTrackRef.current?.duration || 210,
            source: currentTrackRef.current?.source || 'itunes',
          };
        }
        if (!targetTrack) return;

        if (failedUrlsForTrackRef.current.trackId !== targetTrack.id) {
          failedUrlsForTrackRef.current = {
            trackId: targetTrack.id,
            urls: new Set<string>(),
            providers: new Set<string>(),
          };
        }
        if (evtStreamUrl) {
          failedUrlsForTrackRef.current.urls.add(evtStreamUrl);
          const inferredProvider = inferAudioProviderFromUrl(evtStreamUrl);
          if (inferredProvider) {
            failedUrlsForTrackRef.current.providers.add(inferredProvider);
          }
        }
        const explicitFailedProvider = (event.failedProvider || event.provider || '').trim().toLowerCase();
        if (explicitFailedProvider) {
          failedUrlsForTrackRef.current.providers.add(explicitFailedProvider);
        }
        evictStreamCacheUrl(evtStreamUrl, targetTrack);
        evictCatalogStreamCacheUrl(evtStreamUrl, targetTrack);

        const resolvedFresh = await resolveAudioStream(targetTrack, {
          bypassCache: true,
          bypassCircuitBreaker: true,
          excludeUrls: Array.from(failedUrlsForTrackRef.current.urls),
          excludeProviders: Array.from(failedUrlsForTrackRef.current.providers),
          allowWhileHiddenPlayback: true,
        });
        const freshUrl = (resolvedFresh?.primaryUrl || resolvedFresh?.url || '').trim();
        const activeSnap = await getActiveTrackState();
        if (freshUrl) {
          const snapTrackId = (activeSnap?.trackId || '').trim();
          const snapTitleLower = (activeSnap?.title || '').trim().toLowerCase();
          const matchesRequestedTrack =
            !activeSnap ||
            (evtTrackId && snapTrackId === evtTrackId) ||
            (!snapTrackId && Boolean(evtTitle) && snapTitleLower === evtTitle.toLowerCase());

          if (matchesRequestedTrack) {
            const snapPosMs = Math.max(0, activeSnap?.positionMs || 0);
            const eventPosMs = Math.max(0, event.resumePositionMs || 0);
            const resumePosMs = Math.max(snapPosMs, eventPosMs);
            const shouldHotSwap =
              !activeSnap ||
              !activeSnap.isPlaying ||
              activeSnap.state === 'LOADING' ||
              activeSnap.state === 'ERROR' ||
              evtReason === 'truncated_stream' ||
              evtReason === 'network_available' ||
              evtReason === 'stall' ||
              Math.abs(snapPosMs - eventPosMs) < 4000;

            if (shouldHotSwap) {
              const updatedTrack: Track = {
                ...targetTrack,
                streamUrl: freshUrl,
                fallbackUrls: resolvedFresh?.backupUrls || [],
                ...(resolvedFresh?.headers ? { streamHeaders: resolvedFresh.headers } : {}),
                ...(resolvedFresh?.headersByUrl
                  ? { streamHeadersByUrl: resolvedFresh.headersByUrl }
                  : {}),
              };
              streamResolvedAtRef.current.set(updatedTrack.id, Date.now());
              if (currentTrackRef.current?.id === updatedTrack.id) {
                currentTrackRef.current = updatedTrack;
                setCurrentTrack(updatedTrack);
              }
              await hotSwapNativeActiveTrackStream({
                track: updatedTrack,
                url: freshUrl,
                backupUrls: resolvedFresh?.backupUrls || [],
                headers: resolvedFresh?.headers,
                headersByUrl: resolvedFresh?.headersByUrl,
                resumePositionMs: resumePosMs,
                durationSec:
                  resolvedFresh?.durationSec ||
                  updatedTrack.officialDuration ||
                  updatedTrack.duration,
                playSessionId:
                  typeof event.playSessionId === 'number' && event.playSessionId > 0
                    ? event.playSessionId
                    : playSessionIdRef.current,
              });
            }
          } else if (activeSnap) {
            void reconcileNativeAdvancedTrack(activeSnap);
          }
        }
        if (currentTrackRef.current && (engineIsPlayingRef.current || userIntentPlayRef.current)) {
          void refreshUpcomingQueueStreams(currentTrackRef.current, queueRef.current);
        }
      } catch {
        // ignore native fresh-stream recovery errors
      } finally {
        if (freshStreamRecoveryInFlightRef.current === requestKey) {
          freshStreamRecoveryInFlightRef.current = null;
        }
      }
    };
    const handleQueueRefillRequest = async (_event: NativeQueueRefillEvent) => {
      const seed = currentTrackRef.current;
      if (!seed) return;
      try {
        if (!queueIsCustomPlaylistRef.current) {
          const curIdx = currentQueueIndexRef.current;
          const remaining = queueRef.current.slice(Math.max(0, curIdx + 1));
          if (remaining.length <= 5) {
            await topUpQueueTailInBackground(seed, queueContextIdRef.current, true);
          }
        }
        await refreshUpcomingQueueStreams(currentTrackRef.current || seed, queueRef.current, undefined, true);
      } catch {
        // ignore background refill errors
      }
    };
    syncNativeHistoryStack(historyStackRef.current);
    void reconcileNativeAdvancedTrack();
    document.addEventListener('visibilitychange', syncBackgroundMediaSession);
    window.addEventListener('blur', syncBackgroundMediaSession);
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('soundway:resume', handleNativeResume);
    const unsubAppActive = registerNativeAppActiveListener(handleNativeResume);
    const unsubFreshStream = registerNativeFreshStreamRequestListener((event) => {
      void handleFreshStreamRequest(event);
    });
    const unsubNativeTrackChanged = registerNativeTrackChangedListener((event) => {
      const src = (event.source || '').trim();
      const isNativeDriven =
        src === 'notification' ||
        src === 'dynamic_island' ||
        src === 'media_session' ||
        src === 'auto_next' ||
        src === 'skip_recovery';
      const activeId = currentTrackRef.current?.id || '';
      const evtId = (event.trackId || '').trim();
      if (isNativeDriven || (evtId && evtId !== activeId)) {
        void reconcileNativeAdvancedTrack(event);
      }
    });
    const unsubQueueRefill = registerNativeQueueRefillRequestListener((event) => {
      void handleQueueRefillRequest(event);
    });
    const unsubScreenState = registerNativeScreenStateListener((event) => {
      if (event.isScreenOn) {
        void reconcileNativeAdvancedTrack().then(() => {
          if (currentTrackRef.current && (engineIsPlayingRef.current || userIntentPlayRef.current)) {
            void refreshUpcomingQueueStreams(currentTrackRef.current, queueRef.current);
          }
        });
      }
    });
    return () => {
      document.removeEventListener('visibilitychange', syncBackgroundMediaSession);
      window.removeEventListener('blur', syncBackgroundMediaSession);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('soundway:resume', handleNativeResume);
      unsubAppActive();
      unsubFreshStream();
      unsubNativeTrackChanged();
      unsubQueueRefill();
      unsubScreenState();
    };
  }, [
    engineState.duration,
    flushHomeSnapshotWrite,
    reconcileNativeAdvancedTrack,
    refreshUpcomingQueueStreams,
    topUpQueueTailInBackground,
  ]);

  const renderPipWindowContent = useCallback(
    (pipWin: Window) => {
      if (!pipWin || pipWin.closed) return;
      const doc = pipWin.document;
      const root = doc.getElementById('soundway-pip-root');
      if (!root) return;
      const titleEl = doc.getElementById('soundway-pip-title');
      const subEl = doc.getElementById('soundway-pip-sub');
      const lyricEl = doc.getElementById('soundway-pip-lyric');
      const playBtn = doc.getElementById('soundway-pip-play');
      const artEl = doc.getElementById('soundway-pip-art') as HTMLImageElement | null;

      if (titleEl) titleEl.textContent = currentTrack?.title || 'Soundway';
      if (subEl) subEl.textContent = currentTrack?.artist || 'Pemutar Musik';
      if (lyricEl) {
        let pipLyric = '';
        if (effectiveCapsule.showActiveLyricsInCapsule && currentTrack && activeTrackLyrics.length > 0) {
          const dur = engineDurationRef.current > 0 ? engineDurationRef.current : currentTrack.duration;
          const liveClockTime = soundclubEngine.getLiveLyricsClock().time;
          const state = evaluateLyricsTimeline(activeTrackLyrics, liveClockTime, dur);
          if (state.mode === 'line' && state.activeIndex >= 0) {
            pipLyric = activeTrackLyrics[state.activeIndex]?.text || '';
          }
        }
        const showLyric = effectiveCapsule.showActiveLyricsInCapsule && Boolean(pipLyric);
        lyricEl.textContent = showLyric ? pipLyric : '';
        lyricEl.style.display = showLyric ? 'block' : 'none';
      }
      if (playBtn) {
        playBtn.textContent = engineState.isPlaying ? 'Jeda' : 'Putar';
      }
      if (artEl) {
        if (currentTrack?.artworkUrl) {
          artEl.src = optimizeArtworkUrl(toNotificationThumbnailUrl(currentTrack.artworkUrl), 128);
          artEl.style.display = 'block';
        } else {
          artEl.style.display = 'none';
        }
      }
    },
    [
      currentTrack,
      engineState.isPlaying,
      effectiveCapsule.showActiveLyricsInCapsule,
      activeTrackLyrics,
    ]
  );

  useEffect(() => {
    if (pipWindowRef.current && !pipWindowRef.current.closed) {
      if (capsuleDisplayMode === 'notification_only') {
        pipWindowRef.current.close();
        pipWindowRef.current = null;
      } else {
        renderPipWindowContent(pipWindowRef.current);
      }
    }
  }, [capsuleDisplayMode, renderPipWindowContent]);

  const handleOpenDocumentPip = useCallback(async () => {
    const pipApi = (window as unknown as DocumentPipWindowApi).documentPictureInPicture;
    if (!pipApi) return;
    try {
      if (pipWindowRef.current && !pipWindowRef.current.closed) {
        pipWindowRef.current.focus();
        return;
      }
      const pipWin = await pipApi.requestWindow({ width: 340, height: 136 });
      pipWindowRef.current = pipWin;
      const doc = pipWin.document;
      doc.body.style.margin = '0';
      doc.body.style.padding = '12px';
      doc.body.style.background = '#0A0A0C';
      doc.body.style.color = '#F4F4F5';
      doc.body.style.fontFamily = 'system-ui, -apple-system, sans-serif';

      const card = doc.createElement('div');
      card.id = 'soundway-pip-root';
      card.style.display = 'flex';
      card.style.flexDirection = 'column';
      card.style.gap = '8px';

      const row = doc.createElement('div');
      row.style.display = 'flex';
      row.style.alignItems = 'center';
      row.style.gap = '10px';

      const img = doc.createElement('img');
      img.id = 'soundway-pip-art';
      img.style.width = '40px';
      img.style.height = '40px';
      img.style.borderRadius = '9999px';
      img.style.objectFit = 'cover';
      img.style.flexShrink = '0';
      img.referrerPolicy = 'no-referrer';

      const meta = doc.createElement('div');
      meta.style.minWidth = '0';
      meta.style.flex = '1';

      const title = doc.createElement('div');
      title.id = 'soundway-pip-title';
      title.style.fontSize = '13px';
      title.style.fontWeight = '600';
      title.style.whiteSpace = 'nowrap';
      title.style.overflow = 'hidden';
      title.style.textOverflow = 'ellipsis';

      const sub = doc.createElement('div');
      sub.id = 'soundway-pip-sub';
      sub.style.fontSize = '11px';
      sub.style.color = '#A1A1AA';
      sub.style.whiteSpace = 'nowrap';
      sub.style.overflow = 'hidden';
      sub.style.textOverflow = 'ellipsis';

      meta.appendChild(title);
      meta.appendChild(sub);

      const controls = doc.createElement('div');
      controls.style.display = 'flex';
      controls.style.gap = '6px';
      controls.style.flexShrink = '0';

      const playBtn = doc.createElement('button');
      playBtn.id = 'soundway-pip-play';
      playBtn.type = 'button';
      playBtn.style.padding = '6px 10px';
      playBtn.style.borderRadius = '9999px';
      playBtn.style.border = 'none';
      playBtn.style.background = '#F4F4F5';
      playBtn.style.color = '#0A0A0C';
      playBtn.style.fontSize = '11px';
      playBtn.style.fontWeight = '600';
      playBtn.style.cursor = 'pointer';
      playBtn.onclick = () => handleTogglePlay();

      const nextBtn = doc.createElement('button');
      nextBtn.type = 'button';
      nextBtn.textContent = 'Next';
      nextBtn.style.padding = '6px 10px';
      nextBtn.style.borderRadius = '9999px';
      nextBtn.style.border = '1px solid rgba(255,255,255,0.16)';
      nextBtn.style.background = 'rgba(255,255,255,0.08)';
      nextBtn.style.color = '#F4F4F5';
      nextBtn.style.fontSize = '11px';
      nextBtn.style.fontWeight = '600';
      nextBtn.style.cursor = 'pointer';
      nextBtn.onclick = () => handleNextTrack(false);

      controls.appendChild(playBtn);
      controls.appendChild(nextBtn);
      row.appendChild(img);
      row.appendChild(meta);
      row.appendChild(controls);

      const lyric = doc.createElement('div');
      lyric.id = 'soundway-pip-lyric';
      lyric.style.fontSize = '12px';
      lyric.style.color = '#E4E4E7';
      lyric.style.whiteSpace = 'nowrap';
      lyric.style.overflow = 'hidden';
      lyric.style.textOverflow = 'ellipsis';

      card.appendChild(row);
      card.appendChild(lyric);
      doc.body.appendChild(card);

      pipWin.addEventListener('pagehide', () => {
        if (pipWindowRef.current === pipWin) {
          pipWindowRef.current = null;
        }
      });

      renderPipWindowContent(pipWin);
    } catch {
      showAudioToast('Browser tidak mengizinkan jendela Picture-in-Picture saat ini.');
    }
  }, [handleNextTrack, handleTogglePlay, renderPipWindowContent, showAudioToast]);

  const handleChangeCapsuleDisplayMode = useCallback(
    (mode: CapsuleDisplayMode) => {
      setCapsuleDisplayMode(mode);
      setCapsuleDismissedTemp(false);
      const nextResolved = resolveEffectiveCapsuleMode(mode, capsuleCapability);
      if (mode === 'notification_only') {
        showAudioToast('Mode bersih aktif · Hanya Panel Notifikasi & Lock Screen');
      } else if (mode === 'always_mini') {
        showAudioToast('Kapsul Mini Soundway aktif beserta lirik');
      } else {
        showAudioToast(nextResolved.reasonLabel);
      }
    },
    [capsuleCapability, showAudioToast]
  );

  const handleDismissCapsuleTemporary = useCallback(() => {
    setCapsuleDismissedTemp(true);
    showAudioToast('Kapsul disembunyikan sementara · Lagu tetap berputar');
  }, [showAudioToast]);

  const executeCatalogSearch = useCallback(
    async (term: string, options?: { recordHistory?: boolean; force?: boolean }) => {
      const clean = term.trim();
      if (!clean) return;
      const normalizedKey = clean.toLowerCase();
      if (options?.recordHistory) {
        setSearchHistory((prev) => addSearchHistoryItem(prev, clean));
      }
      if (!options?.force && lastExecutedSearchKeyRef.current === normalizedKey) {
        return;
      }

      searchAbortControllerRef.current?.abort();
      const controller = new AbortController();
      searchAbortControllerRef.current = controller;
      lastExecutedSearchKeyRef.current = normalizedKey;

      setIsSearching(true);
      setHasSearched(true);
      try {
        const tracks = await searchAllCatalogs(clean, { signal: controller.signal });
        if (!controller.signal.aborted) {
          setSearchResults(tracks);
        }
      } catch (err) {
        const isAbort = err instanceof DOMException && err.name === 'AbortError';
        if (lastExecutedSearchKeyRef.current === normalizedKey) {
          lastExecutedSearchKeyRef.current = '';
        }
        if (!isAbort && !controller.signal.aborted) {
          setSearchResults([]);
        }
      } finally {
        if (searchAbortControllerRef.current === controller) {
          setIsSearching(false);
        }
      }
    },
    []
  );

  const handleSearchSubmit = useCallback(
    async (term: string) => {
      if (searchDebounceTimerRef.current !== null) {
        window.clearTimeout(searchDebounceTimerRef.current);
        searchDebounceTimerRef.current = null;
      }
      await executeCatalogSearch(term, { recordHistory: true, force: true });
    },
    [executeCatalogSearch]
  );

  const handleClearSearch = useCallback(() => {
    if (searchDebounceTimerRef.current !== null) {
      window.clearTimeout(searchDebounceTimerRef.current);
      searchDebounceTimerRef.current = null;
    }
    searchAbortControllerRef.current?.abort();
    searchAbortControllerRef.current = null;
    lastExecutedSearchKeyRef.current = '';
    setSearchQuery('');
    setSearchResults([]);
    setHasSearched(false);
    setIsSearching(false);
  }, []);

  useEffect(() => {
    if (searchDebounceTimerRef.current !== null) {
      window.clearTimeout(searchDebounceTimerRef.current);
      searchDebounceTimerRef.current = null;
    }
    if (activeTab !== 'cari') return;
    const clean = searchQuery.trim();
    if (clean.length < 2) return;
    if (lastExecutedSearchKeyRef.current === clean.toLowerCase()) return;

    searchDebounceTimerRef.current = window.setTimeout(() => {
      searchDebounceTimerRef.current = null;
      void executeCatalogSearch(clean, { recordHistory: false });
    }, 120);

    return () => {
      if (searchDebounceTimerRef.current !== null) {
        window.clearTimeout(searchDebounceTimerRef.current);
        searchDebounceTimerRef.current = null;
      }
    };
  }, [activeTab, executeCatalogSearch, searchQuery]);

  const handleCreatePlaylist = useCallback((name: string) => {
    const created = createPlaylistEntry(name);
    setPlaylists((prev) => [created, ...prev]);
  }, []);

  const handleDeletePlaylist = useCallback((playlistId: string) => {
    setPlaylists((prev) => deletePlaylistById(prev, playlistId));
  }, []);

  const handleRenamePlaylist = useCallback((playlistId: string, newName: string) => {
    setPlaylists((prev) => renamePlaylistById(prev, playlistId, newName));
  }, []);

  const handleRemoveQueueTrack = useCallback(
    (trackId: string) => {
      const current = queueRef.current;
      const idx = current.findIndex((t) => t.id === trackId);
      if (idx < 0) return;
      const next = current.filter((t) => t.id !== trackId);
      if (idx < currentQueueIndexRef.current) {
        currentQueueIndexRef.current = Math.max(0, currentQueueIndexRef.current - 1);
      }
      queueIsCustomPlaylistRef.current = true;
      syncQueue(next);
    },
    [syncQueue]
  );

  const handleMoveQueueTrack = useCallback(
    (fromIndex: number, toIndex: number) => {
      const current = queueRef.current;
      if (
        fromIndex === toIndex ||
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= current.length ||
        toIndex >= current.length
      ) {
        return;
      }
      const next = [...current];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      const activeIdx = currentQueueIndexRef.current;
      if (activeIdx === fromIndex) {
        currentQueueIndexRef.current = toIndex;
      } else if (fromIndex < activeIdx && toIndex >= activeIdx) {
        currentQueueIndexRef.current = activeIdx - 1;
      } else if (fromIndex > activeIdx && toIndex <= activeIdx) {
        currentQueueIndexRef.current = activeIdx + 1;
      }
      queueIsCustomPlaylistRef.current = true;
      syncQueue(next);
    },
    [syncQueue]
  );

  const handleClearAppCache = useCallback(() => {
    const transientCacheKeys = [
      'soundway_stream_cache_v466_complete',
      'soundway_audio_resolver_cache_v466',
      'soundway_invidious_health_pool_v1',
      'soundway_multi_charts_v2',
      'soundway_multi_charts_v1',
      'soundway_artwork_cache_v1',
      'soundway_home_snapshot_v1',
      'soundway_live_home_v2',
      'soundway_live_home_v1',
      'soundway_search_catalog_lru_v3',
      'soundway_smart_radio_cache_v1',
      'sw_lyrics_cache_v4',
      'soundway_lyrics_tr_v1',
    ];
    try {
      for (const key of transientCacheKeys) {
        localStorage.removeItem(key);
      }
    } catch {
      // ignore storage restrictions
    }
    void refreshLiveHomeCharts('manual');
  }, [refreshLiveHomeCharts]);

  const handleAddTrackToPlaylist = useCallback(
    (playlistId: string, track: Track, effect: SoundEffectMode) => {
      setPlaylists((prev) => addTrackToPlaylist(prev, playlistId, track, effect));
    },
    []
  );

  const handleCreateAndAdd = useCallback(
    (playlistName: string, track: Track, effect: SoundEffectMode) => {
      const created = createPlaylistEntry(playlistName);
      setPlaylists((prev) => addTrackToPlaylist([created, ...prev], created.id, track, effect));
    },
    []
  );

  const handleRemoveTrackFromPlaylist = useCallback(
    (playlistId: string, trackId: string) => {
      setPlaylists((prev) => removeTrackFromPlaylist(prev, playlistId, trackId));
    },
    []
  );



  const handleClosePlayerSettings = useCallback(() => {
    setPlayerSettingsOpen(false);
  }, []);

  const handleToggleNightComfort = useCallback((enabled: boolean) => {
    soundclubEngine.setNightComfortMode(enabled);
  }, []);

  const handleToggleAutoSkipIntroOutro = useCallback((enabled: boolean) => {
    soundclubEngine.setAutoSkipIntroOutroEnabled(enabled);
  }, []);

  const handleRestoreCapsule = useCallback(() => {
    setCapsuleDismissedTemp(false);
  }, []);

  const handleRequestOverlayPermission = useCallback(() => {
    void openOverlayPermissionSettings().then(() => refreshOverlayCapability(false));
  }, [refreshOverlayCapability]);

  const handleDynamicIslandStatusChange = useCallback((st: DynamicIslandStatus) => {
    setDynamicIslandStatus(st);
    setOverlayPermissionGranted(st.canDrawOverlays);
    if (st.canDrawOverlays || st.hasNativeSystemIsland) {
      setOverlayPromptOpen(false);
    }
  }, []);

  const settingsSleepTimerProp = useMemo(
    () =>
      sleepTimerState
        ? {
            preset: sleepTimerState.preset,
            totalMs: sleepTimerState.totalMs,
            remainingMs: sleepTimerState.remainingMs,
          }
        : null,
    [sleepTimerState]
  );

  const [settledGlowTrack, setSettledGlowTrack] = useState<{
    id?: string;
    artworkUrl?: string;
    fallbackColor: string;
  }>(() => ({
    id: currentTrack?.id,
    artworkUrl: currentTrack?.artworkUrl,
    fallbackColor: currentTrack?.fallbackColor || '#F3EFE6',
  }));

  useEffect(() => {
    if (isPriorityAudioLoading) return;
    const nextTimer = window.setTimeout(() => {
      setSettledGlowTrack({
        id: currentTrack?.id,
        artworkUrl: currentTrack?.artworkUrl,
        fallbackColor: currentTrack?.fallbackColor || '#F3EFE6',
      });
    }, 250);
    return () => window.clearTimeout(nextTimer);
  }, [currentTrack?.id, currentTrack?.artworkUrl, currentTrack?.fallbackColor, isPriorityAudioLoading]);

  const activeGlowColor = useAdaptiveGlowColor(
    settledGlowTrack.artworkUrl,
    settledGlowTrack.fallbackColor,
    settledGlowTrack.id
  );

  useEffect(() => {
    applyRootAccentTokens(activeGlowColor);
  }, [activeGlowColor]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.classList.toggle('soundway-paused', !engineState.isPlaying);
  }, [engineState.isPlaying]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const syncVisibility = () => {
      document.documentElement.classList.toggle('soundway-hidden', document.hidden);
    };
    syncVisibility();
    document.addEventListener('visibilitychange', syncVisibility);
    return () => document.removeEventListener('visibilitychange', syncVisibility);
  }, []);

  const hasActivePlaybackError = Boolean(
    playbackError && currentTrack && playbackError.trackId === currentTrack.id
  );
  const uiIsLoading = hasActivePlaybackError ? false : engineState.isLoading;
  const uiIsPlaying = hasActivePlaybackError ? false : engineState.isPlaying;

  return (
    <ErrorBoundary>
      <div className="relative h-[100dvh] w-full bg-[#000000] text-[#F4F4F5] flex flex-col overflow-hidden">
        {/* Dynamic Album Mesh Gradient breathing softly with 40-140Hz low bass */}
        <AmbientMeshGlow
          glowColor={currentTrack ? activeGlowColor : '#64748B'}
          isPlaying={uiIsPlaying}
          isLoading={uiIsLoading}
          variant="hero"
        />
        {/* Center-Locked Top Dynamic Island with Live Lyrics (shown only when a track is active) */}
        <ErrorBoundary silent>
          {effectiveCapsule.showFloatingCapsule && !capsuleDismissedTemp && currentTrack && (
            <DynamicIsland
              currentTrack={currentTrack}
              isPlaying={uiIsPlaying}
              isLoading={uiIsLoading}
              effect={engineState.effect}
              deviceStatus={engineState.deviceStatus}
              glowColor={activeGlowColor}
              syncedLines={activeTrackLyrics}
              matchedLyricDuration={activeMatchedLyricDuration}
              trackDuration={engineState.duration}
              showActiveLyrics={effectiveCapsule.showActiveLyricsInCapsule}
              playbackError={playbackError}
              onRetry={handleRetryCurrentTrack}
              onDismissTemporary={handleDismissCapsuleTemporary}
              onTogglePlay={handleTogglePlay}
              onNext={() => handleNextTrack(false)}
              onToggleEightD={handleToggleEightD}
            />
          )}
        </ErrorBoundary>

        {/* Main Scrollable Content Area */}
        <main
          ref={mainScrollRef}
          className="flex-1 min-h-0 w-full overflow-y-auto overflow-x-hidden no-scrollbar touch-pan-y overscroll-y-contain"
        >
          <div
            className={`relative z-10 w-full max-w-5xl mx-auto px-4 sm:px-6 ${
              activeTab === 'cari'
                ? 'pt-0'
                : effectiveCapsule.showFloatingCapsule && !capsuleDismissedTemp && currentTrack
                ? 'pt-14'
                : 'pt-4 sm:pt-5'
            } ${
              activeTab === 'beranda'
                ? currentTrack
                  ? 'pb-12'
                  : 'pb-0'
                : currentTrack
                ? 'pb-40'
                : 'pb-28'
            }`}
          >
            <AnimatePresence mode="wait" initial={false}>
              {activeTab === 'beranda' && (
                <motion.div
                  key="tab-beranda"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                >
                  <HomeView
                    selectedMood={selectedMood}
                    onSelectMood={setSelectedMood}
                    tracks={homeTracks}
                    youtubeTrendingTracks={youtubeTrendingTracks}
                    crossPlatformHitTracks={crossPlatformHitTracks}
                    personalizedTracks={personalizedTracks}
                    personalizedSubtitle={personalizedSubtitle}
                    personalizedShelves={personalizedShelves}
                    isPersonalizedLoading={isPersonalizedLoading}
                    selectedEra={selectedEra}
                    onSelectEra={setSelectedEra}
                    eraTracks={eraTracks}
                    isEraLoading={isEraLoading}
                    currentTrack={currentTrack}
                    isPlaying={uiIsPlaying}
                    isLoading={uiIsLoading}
                    playbackError={playbackError}
                    isHomeLoading={isHomeLoading}
                    isRefreshingHome={isRefreshingHome}
                    onRefreshHome={() => void refreshLiveHomeCharts('manual')}
                    effect={engineState.effect}
                    deviceStatus={engineState.deviceStatus}
                    onPlayTrack={(track, list) => void handlePlayTrack(track, list)}
                    onTogglePlay={handleTogglePlay}
                    onOpenEffects={() => setEffectsOpen(true)}
                    onOpenSettings={() => {
                      setPlayerSettingsTab('settings');
                      setPlayerSettingsOpen(true);
                    }}
                    onOpenFullPlayer={() => setFullPlayerOpen(true)}
                  />
                </motion.div>
              )}

              {activeTab === 'cari' && (
                <motion.div
                  key="tab-cari"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                >
                  <SearchView
                    query={searchQuery}
                    onQueryChange={setSearchQuery}
                    onSearchSubmit={(q) => void handleSearchSubmit(q)}
                    onClearSearch={handleClearSearch}
                    results={searchResults}
                    viralTracks={youtubeTrendingTracks}
                    isSearching={isSearching}
                    hasSearched={hasSearched}
                    history={searchHistory}
                    onRemoveHistory={(term) =>
                      setSearchHistory((prev) => removeSearchHistoryItem(prev, term))
                    }
                    onClearHistory={() => setSearchHistory([])}
                    currentTrack={currentTrack}
                    isPlaying={uiIsPlaying}
                    isLoading={uiIsLoading}
                    likedTrackIds={likedTrackIds}
                    onToggleLike={handleToggleLike}
                    onPlayTrack={(track, list) => void handlePlayTrack(track, list)}
                    onTogglePlay={handleTogglePlay}
                    onOpenFullPlayer={() => setFullPlayerOpen(true)}
                    onSaveTrackToPlaylist={(track) => setTrackToSave(track)}
                    hasTopCapsule={Boolean(
                      effectiveCapsule.showFloatingCapsule && !capsuleDismissedTemp && currentTrack
                    )}
                  />
                </motion.div>
              )}

              {activeTab === 'koleksi' && (
                <motion.div
                  key="tab-koleksi"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                >
                  <LibraryView
                    playlists={playlists}
                    likedTracks={likedTracks}
                    currentTrack={currentTrack}
                    isPlaying={uiIsPlaying}
                    isLoading={uiIsLoading}
                    onCreatePlaylist={handleCreatePlaylist}
                    onRenamePlaylist={handleRenamePlaylist}
                    onDeletePlaylist={handleDeletePlaylist}
                    onRemoveTrack={handleRemoveTrackFromPlaylist}
                    onToggleLike={handleToggleLike}
                    onTogglePlay={handleTogglePlay}
                    onOpenFullPlayer={() => setFullPlayerOpen(true)}
                    onPlayTrackWithEffect={(track, savedEffect, list, isCustomPlaylist) =>
                      void handlePlayTrack(track, list, savedEffect, Boolean(isCustomPlaylist))
                    }
                  />
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </main>

        {/* Bottom Persistent Floating Sonic Pill + 3-Tab Navigation Bar */}
        <div className="fixed bottom-0 left-0 right-0 z-40 pointer-events-none">
          <AnimatePresence>
            {currentTrack && (
              <motion.div
                key="floating-sonic-pill"
                initial={{ opacity: 0, y: 18, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 16, scale: 0.96 }}
                transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                className="max-w-lg mx-auto px-3.5 pb-2 pointer-events-auto"
              >
                <MiniPlayer
                  track={currentTrack}
                  isPlaying={uiIsPlaying}
                  isLoading={uiIsLoading}
                  isPrepared={
                    hasActivePlaybackError
                      ? false
                      : isNativeAndroid
                      ? nativePlaybackFlags.isPrepared
                      : !uiIsLoading
                  }
                  isBuffering={
                    hasActivePlaybackError
                      ? false
                      : isNativeAndroid
                      ? nativePlaybackFlags.isBuffering
                      : uiIsLoading
                  }
                  currentTime={displayTimeSec}
                  effect={engineState.effect}
                  eightDActive={
                    engineState.deviceStatus.eightDActive &&
                    engineState.deviceStatus.twsConnected
                  }
                  duration={
                    engineState.duration > 0
                      ? engineState.duration
                      : ((currentTrack as Track & { durationSec?: number }).durationSec ||
                          currentTrack.officialDuration ||
                          currentTrack.duration ||
                          0)
                  }
                  glowColor={activeGlowColor}
                  onExpand={() => setFullPlayerOpen(true)}
                  onTogglePlay={handleTogglePlay}
                  onNext={() => handleNextTrack(false)}
                  onPrev={handlePrevTrack}
                  playbackError={playbackError}
                  onRetry={handleRetryCurrentTrack}
                />
              </motion.div>
            )}
          </AnimatePresence>

          <nav
            aria-label="Navigasi utama"
            className="pointer-events-auto bg-[#000000] border-t border-white/[0.08] pb-[env(safe-area-inset-bottom)]"
          >
            <div className="relative max-w-lg mx-auto grid grid-cols-3 h-14">
              <span
                aria-hidden="true"
                className="pointer-events-none absolute bottom-1 left-0 w-1/3 flex justify-center transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
                style={{
                  transform: `translate3d(${
                    activeTab === 'koleksi' ? 200 : activeTab === 'cari' ? 100 : 0
                  }%, 0, 0)`,
                  willChange: 'transform',
                }}
              >
                <span
                  style={{ backgroundColor: 'var(--accent)' }}
                  className="w-4 h-[2.5px] rounded-full"
                />
              </span>
              {(
                [
                  { id: 'beranda', label: 'Beranda', icon: Home },
                  { id: 'cari', label: 'Cari', icon: Search },
                  { id: 'koleksi', label: 'Koleksi', icon: Library },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    aria-current={active ? 'page' : undefined}
                    className={`relative flex flex-col items-center justify-center gap-0.5 transition-[transform,color] duration-150 ease-[cubic-bezier(0.34,1.56,0.64,1)] active:scale-[0.92] ${
                      active ? 'text-[#FFFFFF]' : 'text-[#6B6B76] hover:text-[#A1A1AA]'
                    }`}
                  >
                    <Icon
                      size={19}
                      strokeWidth={active ? 2.25 : 1.7}
                      fill={active && tab.id === 'beranda' ? 'currentColor' : 'none'}
                    />
                    <span
                      className={`text-[11px] tracking-tight ${
                        active ? 'font-semibold text-[#FFFFFF]' : 'font-medium'
                      }`}
                    >
                      {tab.label}
                    </span>
                    <span className="h-[3px]" aria-hidden="true" />
                  </button>
                );
              })}
            </div>
          </nav>
        </div>

        {/* Full Player Overlay */}
        <ErrorBoundary silent>
          <AnimatePresence>
            {fullPlayerOpen && currentTrack && (
              <FullPlayer
                track={currentTrack}
                transitionDirection={trackTransitionDir}
                isPlaying={engineState.isPlaying}
                isLoading={engineState.isLoading}
                isPrepared={isNativeAndroid ? nativePlaybackFlags.isPrepared : !engineState.isLoading}
                isBuffering={isNativeAndroid ? nativePlaybackFlags.isBuffering : engineState.isLoading}
                currentTime={displayTimeSec}
                duration={
                  engineState.duration > 0
                    ? engineState.duration
                    : ((currentTrack as Track & { durationSec?: number }).durationSec ||
                        currentTrack.officialDuration ||
                        currentTrack.duration ||
                        0)
                }
                effect={engineState.effect}
                deviceStatus={engineState.deviceStatus}
                glowColor={activeGlowColor}
                isLiked={likedTrackIds.has(currentTrack.id)}
                repeatMode={repeatMode}
                lyricsTextSize={lyricsTextSize}
                autoDjMixActive={engineState.autoDjMixActive}
                smartHookActive={engineState.smartHookActive}
                sleepTimerLabel={sleepTimerLabel}
                onToggleLike={handleToggleLike}
                onToggleEightD={handleToggleEightD}
                onCycleRepeat={handleCycleRepeat}
                onToggleAutoDjMix={handleToggleAutoDjMix}
                onToggleSmartHook={handleToggleSmartHook}
                onOpenSettings={(tab = 'settings') => {
                  setPlayerSettingsTab(tab);
                  setPlayerSettingsOpen(true);
                }}
                onClose={() => setFullPlayerOpen(false)}
                onTogglePlay={handleTogglePlay}
                onNext={() => handleNextTrack(false)}
                onPrev={handlePrevTrack}
                onSeek={handleSeekTo}
                onSelectEffect={handleSelectEffect}
                onSaveToPlaylist={(track) => setTrackToSave(track)}
                queue={queue}
                onPlayQueueTrack={(track) =>
                  void handlePlayTrack(track, queueRef.current, undefined, true)
                }
                onRemoveQueueTrack={handleRemoveQueueTrack}
                onMoveQueueTrack={handleMoveQueueTrack}
                playbackError={playbackError}
                onRetry={handleRetryCurrentTrack}
              />
            )}
          </AnimatePresence>
        </ErrorBoundary>

        {/* Lazy-loaded Secondary Modals for smaller APK/initial JS bundle */}
        <ErrorBoundary silent>
          <Suspense fallback={null}>
          {playerSettingsOpen && (
            <PlayerSettingsSheet
              open={playerSettingsOpen}
              initialTab={playerSettingsTab}
              onClose={handleClosePlayerSettings}
              track={currentTrack}
              duration={engineState.duration}
              onClearCache={handleClearAppCache}
              masterVolume={masterVolume}
              onChangeMasterVolume={handleChangeMasterVolume}
              lyricsTextSize={lyricsTextSize}
              onChangeLyricsTextSize={setLyricsTextSize}
              nightComfortActive={engineState.nightComfortActive}
              onToggleNightComfort={handleToggleNightComfort}
              autoSkipIntroOutro={engineState.autoSkipIntroOutro}
              onToggleAutoSkipIntroOutro={handleToggleAutoSkipIntroOutro}
              capsuleDisplayMode={capsuleDisplayMode}
              onChangeCapsuleDisplayMode={handleChangeCapsuleDisplayMode}
              capsuleCapability={capsuleCapability}
              capsuleDismissedTemp={
                effectiveCapsule.showFloatingCapsule && capsuleDismissedTemp
              }
              onRestoreCapsule={handleRestoreCapsule}
              isNativeAndroid={isNativeAndroid}
              overlayPermissionGranted={overlayPermissionGranted}
              onRequestOverlayPermission={handleRequestOverlayPermission}
              dynamicIslandStatus={dynamicIslandStatus}
              onDynamicIslandStatusChange={handleDynamicIslandStatusChange}
              islandOffsetDp={islandOffsetDp}
              onChangeIslandOffsetDp={setIslandOffsetDp}
              sleepTimer={settingsSleepTimerProp}
              onSelectSleepTimer={handleSelectSleepTimer}
              onCancelSleepTimer={handleCancelSleepTimer}
            />
          )}

          {effectsOpen && (
            <EffectsModal
              open={effectsOpen}
              onClose={() => setEffectsOpen(false)}
              effect={engineState.effect}
              onSelectEffect={handleSelectEffect}
              deviceStatus={engineState.deviceStatus}
              onToggleEightD={handleToggleEightD}
              onToggleTwsDemo={(connected) => soundclubEngine.simulateTwsConnection(connected)}
            />
          )}



          {trackToSave && (
            <AddToPlaylistModal
              track={trackToSave}
              activeEffect={engineState.effect}
              playlists={playlists}
              onClose={() => setTrackToSave(null)}
              onAddTrack={handleAddTrackToPlaylist}
              onCreateAndAdd={handleCreateAndAdd}
            />
          )}

          {updateSheetOpen && (
            <ReleaseUpdateSheet
              open={updateSheetOpen}
              mode={updateSheetMode}
              availableRelease={availableRelease}
              isChecking={isCheckingUpdates}
              checkStatus={updateCheckStatus}
              onDeferUpdate={handleDeferUpdate}
              onClose={() => setUpdateSheetOpen(false)}
              onRetryCheck={() => void runAppUpdateCheck('manual')}
            />
          )}
          </Suspense>
        </ErrorBoundary>

        {/* Organic Studio Splash Screen (once per browser session, 1.6s) */}
        <AnimatePresence>
          {showStudioSplash && (
            <StudioSplashScreen onComplete={() => setShowStudioSplash(false)} />
          )}
        </AnimatePresence>

        {/* Android Dynamic Island Overlay Permission Prompt */}
        <AnimatePresence>
          {overlayPromptOpen &&
            !overlayPermissionGranted &&
            !dynamicIslandStatus?.hasNativeSystemIsland && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              onClick={() => {
                overlayPromptShownRef.current = true;
                void markDynamicIslandPromptShown();
                setOverlayPromptOpen(false);
              }}
              className="fixed inset-0 z-[85] bg-black/75 flex items-end sm:items-center justify-center p-4"
              role="dialog"
              aria-modal="true"
              aria-label="Aktifkan Dynamic Island"
            >
              <motion.div
                initial={{ transform: 'translate3d(0, 100%, 0)', opacity: 0.9 }}
                animate={{ transform: 'translate3d(0, 0, 0)', opacity: 1 }}
                exit={{ transform: 'translate3d(0, 100%, 0)', opacity: 0.9 }}
                transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-sm rounded-t-[28px] sm:rounded-[28px] bg-[#0D0D12] border border-white/[0.08] p-5 pt-3 space-y-4"
              >
                <div className="flex justify-center">
                  <span className="w-10 h-1 rounded-full bg-white/25" aria-hidden="true" />
                </div>
                <div className="space-y-1.5">
                  <h3 className="text-base font-semibold tracking-[-0.02em] text-[#F4F4F5]">
                    Aktifkan Dynamic Island
                  </h3>
                  <p className="text-xs text-[#A1A1AA] leading-relaxed">
                    Izinkan Soundway tampil di atas aplikasi lain agar Dynamic Island dan lirik langsung tetap muncul di sekitar kamera depan saat kamu membuka aplikasi lain.
                  </p>
                </div>

                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      overlayPromptShownRef.current = true;
                      void markDynamicIslandPromptShown();
                      setOverlayPromptOpen(false);
                    }}
                    className="min-h-[42px] px-4 rounded-xl bg-[#121216] border border-white/[0.08] text-xs font-semibold text-[#D4D4D8] hover:bg-[#1A1A22] active:scale-[0.97] transition-[transform,background-color]"
                  >
                    Nanti
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      overlayPromptShownRef.current = true;
                      setOverlayPromptOpen(false);
                      void markDynamicIslandPromptShown();
                      void setDynamicIslandEnabled(true).then(() =>
                        openOverlayPermissionSettings()
                      );
                    }}
                    className="min-h-[42px] px-4 rounded-xl bg-[#F4F4F5] text-xs font-semibold text-[#000000] hover:bg-white active:scale-[0.97] transition-transform"
                  >
                    Aktifkan Dynamic Island
                  </button>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Floating Audio Device / 8D Gate Toast */}
        <AnimatePresence>
          {audioToast && (
            <motion.div
              key={audioToast}
              initial={{ opacity: 0, y: -14, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -10, scale: 0.96 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              role="status"
              aria-live="polite"
              className="fixed top-16 left-0 right-0 z-[80] flex justify-center px-4 pointer-events-none"
            >
              <div className="pointer-events-auto max-w-sm w-auto rounded-2xl bg-[#121216] border border-[var(--accent-border)] px-4 py-2.5 flex items-center gap-2.5 text-xs font-medium text-[#F4F4F5]">
                <Headphones size={15} className="text-[#E4E4E7] shrink-0" aria-hidden="true" />
                <span className="leading-snug">{audioToast}</span>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </ErrorBoundary>
  );
}
