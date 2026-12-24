import { Capacitor, CapacitorHttp } from '@capacitor/core';

export type ResolvedAudioSource =
  | 'jiosaavn'
  | 'audius'
  | 'soundcloud'
  | 'netease'
  | 'youtube_innertube'
  | 'piped'
  | 'invidious';

export interface SkipSegment {
  start: number;
  end: number;
}

export interface ResolvedAudioStream {
  primaryUrl: string;
  url: string;
  backupUrls: string[];
  candidateUrls: string[];
  source: ResolvedAudioSource;
  durationSec?: number;
  headers?: Record<string, string>;
  headersByUrl?: Record<string, Record<string, string>>;
  skipSegments?: SkipSegment[];
  resolvedAt?: number;
  fetchedAt?: number;
  resolvedForTrackId?: string;
  resolvedTitle?: string;
  resolvedArtist?: string;
  matchedDurationSec?: number;
  formatMode?: string;
  verifiedAt?: number;
  expireSec?: number;
  resolveMs?: number;
  cacheHit?: boolean;
}

export interface ResolveAudioOptions {
  trackId?: string;
  jiosaavnId?: string;
  languageBucket?: string;
  expectedTitle?: string;
  expectedArtist?: string;
  expectedDurationSec?: number | null;
  category?: string;
  formatMode?: string;
  signal?: AbortSignal;
  metadataOnly?: boolean;
  bypassCache?: boolean;
  bypassCircuitBreaker?: boolean;
  skipPrewarm?: boolean;
  excludeUrls?: string[];
  excludeProviders?: string[];
  maxAgeMs?: number;
  allowWhileHiddenPlayback?: boolean;
}

export type NetworkRequestKind =
  | 'user_action'
  | 'active_playback_recovery'
  | 'background_prefetch'
  | 'lyrics_background'
  | 'radio_prefetch'
  | 'telemetry';

let gateIsPlaying = false;
let gateAppHidden = false;
let meteredNetworkMode = false;
let hiddenPlaybackResolveDepth = 0;
const activeBgControllers = new Set<AbortController>();
const pendingBgTimers = new Set<ReturnType<typeof setTimeout>>();

export function setMeteredNetworkHint(isMetered: boolean): void {
  meteredNetworkMode = Boolean(isMetered);
}

export function isMeteredNetworkMode(): boolean {
  return meteredNetworkMode;
}

export function isDataSaverActive(): boolean {
  try {
    if (typeof navigator === 'undefined') return false;
    const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    return conn?.saveData === true;
  } catch {
    return false;
  }
}

export function isSlowOrMeteredConnection(): boolean {
  if (meteredNetworkMode) return true;
  try {
    if (typeof navigator === 'undefined') return false;
    const conn = (
      navigator as Navigator & {
        connection?: { saveData?: boolean; effectiveType?: string; type?: string };
      }
    ).connection;
    if (!conn) return false;
    if (conn.saveData === true) return true;
    const eff = (conn.effectiveType || '').toLowerCase();
    if (eff === 'slow-2g' || eff === '2g' || eff === '3g') return true;
    const t = (conn.type || '').toLowerCase();
    if (t === 'cellular') return true;
  } catch {
    // ignore
  }
  return false;
}

export function isConfirmedFastWifi(): boolean {
  if (meteredNetworkMode) return false;
  try {
    if (typeof navigator === 'undefined') return false;
    const conn = (
      navigator as Navigator & {
        connection?: { saveData?: boolean; effectiveType?: string; type?: string };
      }
    ).connection;
    if (!conn || conn.saveData === true) return false;
    const t = (conn.type || '').toLowerCase();
    const eff = (conn.effectiveType || '').toLowerCase();
    return (t === 'wifi' || t === 'ethernet') && (eff === '' || eff === '4g');
  } catch {
    return false;
  }
}

export function getAdaptiveHttpTimeoutMs(): number {
  return isConfirmedFastWifi() ? 5000 : 6000;
}

let preconnectWarmedAt = 0;
export function preconnectPrimaryAudioOrigins(): void {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return;
  if (typeof document !== 'undefined' && document.hidden) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  if (isDataSaverActive()) return;
  const now = Date.now();
  if (now - preconnectWarmedAt < 5 * 60 * 1000) return;
  preconnectWarmedAt = now;
  const origins = [
    'https://saavn.sumit.co',
    'https://www.youtube.com',
    'https://api-v2.soundcloud.com',
  ];
  for (const origin of origins) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => {
        try {
          ctrl.abort();
        } catch {
          // ignore
        }
      }, 900);
      fetch(origin, { method: 'HEAD', mode: 'no-cors', signal: ctrl.signal })
        .catch(() => {})
        .finally(() => clearTimeout(t));
    } catch {
      // ignore
    }
  }
}

export function registerBackgroundAbortController(ctrl: AbortController): () => void {
  activeBgControllers.add(ctrl);
  return () => {
    activeBgControllers.delete(ctrl);
  };
}

export function registerBackgroundTimer(timer: ReturnType<typeof setTimeout>): () => void {
  pendingBgTimers.add(timer);
  return () => {
    pendingBgTimers.delete(timer);
  };
}

export function abortAllBackgroundNetworkRequests(): void {
  for (const timer of pendingBgTimers) {
    try {
      clearTimeout(timer);
    } catch {
      // ignore
    }
  }
  pendingBgTimers.clear();
  for (const ctrl of activeBgControllers) {
    try {
      ctrl.abort();
    } catch {
      // ignore
    }
  }
  activeBgControllers.clear();
}

export function setAppPlaybackNetworkState(state: {
  isPlaying?: boolean;
  hidden?: boolean;
}): void {
  if (typeof state.isPlaying === 'boolean') {
    gateIsPlaying = state.isPlaying;
  }
  if (typeof state.hidden === 'boolean') {
    gateAppHidden = state.hidden;
  }
  if (isAppIdlePaused()) {
    abortAllBackgroundNetworkRequests();
  }
}

export function isAppIdlePaused(): boolean {
  if (hiddenPlaybackResolveDepth > 0) return false;
  const hiddenNow =
    gateAppHidden || (typeof document !== 'undefined' && Boolean(document.hidden));
  return hiddenNow && !gateIsPlaying;
}

export function canPerformNetworkRequest(kind: NetworkRequestKind = 'user_action'): boolean {
  if (isAppIdlePaused()) {
    return false;
  }
  const hiddenNow =
    gateAppHidden || (typeof document !== 'undefined' && Boolean(document.hidden));
  if (
    hiddenNow &&
    (kind === 'background_prefetch' ||
      kind === 'lyrics_background' ||
      kind === 'radio_prefetch' ||
      kind === 'telemetry')
  ) {
    return false;
  }
  return true;
}

export function optimizeArtworkUrl(url?: string | null, sizePx = 250): string {
  if (typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (!trimmed) return '';
  if (/^data:/i.test(trimmed) || trimmed.startsWith('/')) {
    return trimmed.length <= 2048 ? trimmed : '';
  }
  if (trimmed.length > 2048 || !/^https?:\/\//i.test(trimmed)) return '';
  const target = Math.max(64, Math.min(600, Math.round(sizePx || 250)));

  if (trimmed.includes('mzstatic.com')) {
    return trimmed.replace(/\/\d{2,4}x\d{2,4}bb([./?#]|$)/i, `/${target}x${target}bb$1`);
  }
  if (trimmed.includes('googleusercontent.com') || trimmed.includes('ggpht.com')) {
    if (/=[ws]\d+(?:-h\d+)?[^/?#&]*/i.test(trimmed)) {
      return trimmed.replace(
        /=[ws]\d+(?:-h\d+)?[^/?#&]*/i,
        `=w${target}-h${target}-l80-rj`
      );
    }
    return trimmed.includes('?') || trimmed.includes('=')
      ? trimmed
      : `${trimmed}=w${target}-h${target}-l80-rj`;
  }
  if (trimmed.includes('dzcdn.net')) {
    const dzSize = target <= 256 ? 250 : 500;
    return trimmed.replace(/\/\d{2,4}x\d{2,4}-/i, `/${dzSize}x${dzSize}-`);
  }
  if (trimmed.includes('i.ytimg.com') && target <= 360) {
    return trimmed.replace(/\/(?:maxresdefault|sddefault)\.(jpg|webp)/i, '/hqdefault.$1');
  }
  return trimmed;
}

export const DEFAULT_STREAM_MAX_AGE_MS = 10 * 60 * 1000;

export function isResolvedStreamStale(
  resolvedAt?: number,
  maxAgeMs = DEFAULT_STREAM_MAX_AGE_MS
): boolean {
  if (typeof resolvedAt !== 'number' || !Number.isFinite(resolvedAt) || resolvedAt <= 0) {
    return true;
  }
  return Date.now() - resolvedAt >= maxAgeMs;
}

const STEP_B_TIMEOUT_MS = 5500;
const YOUTUBE_SEARCH_TIMEOUT_MS = 5500;
const YOUTUBE_PLAYER_TIMEOUT_MS = 5500;
const PATH_STEP_TIMEOUT_MS = 5500;
const RANGE_VERIFY_TIMEOUT_MS = 3200;
const SPONSORBLOCK_TIMEOUT_MS = 350;
const STREAM_CACHE_STORAGE_KEY = 'sw_stream_cache_v4';
const LEGACY_SHARED_STREAM_CACHE_KEY = 'soundway_stream_cache_v4';
const STREAM_CACHE_TTL_MS = 4 * 60 * 60 * 1000;
const YOUTUBE_SIGNED_URL_TTL_MS = 45 * 60 * 1000;
const STREAM_CACHE_MAX_ENTRIES = 80;
const INVIDIOUS_HEALTH_CACHE_KEY = 'soundway_invidious_health_pool_v1';
const INVIDIOUS_HEALTH_TTL_MS = 6 * 60 * 60 * 1000;
const MIN_FULL_TRACK_DURATION_MS = 60_000;
const MIN_FULL_TRACK_DURATION_SEC = 60;
const MAX_FULL_TRACK_DURATION_SEC = 540;
const MAX_FULL_TRACK_DURATION_MS = 540_000;
const MAX_DURATION_DELTA_SEC = 10;
const MAX_MV_PASS2_DURATION_DELTA_SEC = 20;
const TRANSIENT_FAILURE_MEMO_TTL_MS = 5_000;

export type CanonicalFormatMode =
  | 'dj_remix'
  | 'sped_up'
  | 'slowed'
  | 'live'
  | 'acoustic'
  | 'cover'
  | 'studio';

export interface TrackVersionIntent {
  isDjOrRemix: boolean;
  isSpedOrSlowed: boolean;
  isAcousticOrLive: boolean;
  isCover: boolean;
}

export function detectTrackVersionIntent(
  title?: string,
  artist?: string,
  category?: string
): TrackVersionIntent {
  const sig = `${title || ''} ${artist || ''} ${category || ''}`.toLowerCase();
  const isDjOrRemix =
    /\b(dj|jedag[\s-]?jedug|jedag|jj|breakbeat|funkot|dugem|remix|rmx|bass\s*horeg|horeg|koplo|club\s*mix|party\s*mix|bootleg|slowbass|dj_edm_jj|dj_remix)\b/i.test(
      sig
    );
  const isSpedOrSlowed =
    /\b(sped[\s-]?up|speed[\s-]?up|nightcore|slowed|reverb|8d(?:\s+audio)?)\b/i.test(sig);
  const isAcousticOrLive =
    /\b(acoustic|akustik|unplugged|live(?:\s+(?:session|performance|version|at|in))?)\b/i.test(
      sig
    );
  const isCover = /\b(cover|covered|reggae\s+version)\b/i.test(sig);
  return { isDjOrRemix, isSpedOrSlowed, isAcousticOrLive, isCover };
}

export function getCanonicalFormatMode(
  title?: string,
  artist?: string,
  category?: string
): CanonicalFormatMode {
  const sig = `${title || ''} ${artist || ''} ${category || ''}`.toLowerCase();
  const intent = detectTrackVersionIntent(title, artist, category);
  if (intent.isDjOrRemix) return 'dj_remix';
  if (/\b(sped[\s-]?up|speed[\s-]?up|nightcore)\b/i.test(sig)) return 'sped_up';
  if (/\b(slowed|reverb|8d(?:\s+audio)?)\b/i.test(sig)) return 'slowed';
  if (/\b(acoustic|akustik|unplugged)\b/i.test(sig)) return 'acoustic';
  if (/\b(live(?:\s+(?:session|performance|version|at|in))?)\b/i.test(sig)) return 'live';
  if (intent.isCover) return 'cover';
  return 'studio';
}

const HARD_FORBIDDEN_NON_MUSIC_KEYWORDS = [
  'ai cover',
  'karaoke',
  'instrumental',
  'instrumen',
  'minus one',
  'minus-one',
  'no vocal',
  'no vocals',
  'without vocals',
  'vocal removed',
  'no voice',
  'tanpa vokal',
  'backing track',
  'off vocal',
  'acapella',
  'a cappella',
  'piano version',
  'piano cover',
  'guitar cover',
  'violin cover',
  'guitar version',
  'parody',
  'tribute',
  '8d audio',
  'music box',
  'lullaby',
  'ringtone',
  'bgm',
  'type beat',
  'concert fancam',
  'fancam',
  'reaction',
  'mashup',
  'medley',
  '1 hour',
  'full album',
  'top 10',
] as const;

const COVER_VARIANT_KEYWORDS = ['cover', 'covered', 'voice'] as const;
const SPEED_VARIANT_KEYWORDS = ['slowed', 'reverb', 'sped up', 'nightcore', 'pitched', 'chipmunk', '8d', '8d audio'] as const;
const ACOUSTIC_LIVE_KEYWORDS = ['acoustic', 'akustik', 'live'] as const;
const DJ_REMIX_KEYWORDS = ['remix', 'koplo', 'jedag', 'breakbeat', 'funkot'] as const;
const VERSION_LABEL_KEYWORDS = ['versi', 'version'] as const;

const OFFICIAL_LABEL_KEYWORDS = [
  'juni records',
  'hits records',
  'musica studios',
  'musica studio',
  'trinity optima',
  'sony music',
  'universal music',
  'warner music',
  'tuluscompany',
  'tulus company',
  'sun eater',
  'suneater',
  'aquarius musikindo',
  'nagaswara',
  'ascada musik',
  'emotion entertainment',
  '88rising',
  'republic records',
  'atlantic records',
  'columbia records',
  'interscope',
  'yg entertainment',
  'theblacklabel',
  'vevo',
  'suria records',
  'suria records sdn bhd',
  'life records',
  'universal music malaysia',
  'warner music malaysia',
  'sony music malaysia',
  'sony music indonesia',
] as const;

const VIDEO_ONLY_ITAG_RE =
  /(?:[?&]itag=)(133|134|135|136|137|138|160|242|243|244|245|246|247|248|271|278|298|299|302|303|308|313|315|394|395|396|397|398|399|400|401|402|571|694|695|696|697|698|699|700|701|702)(?:&|$)/i;

const INVIDIOUS_PROXIED_INSTANCES = [
  'https://inv.nadeko.net',
  'https://invidious.nerdvpn.de',
];

let memInvidiousPool: { instances: string[]; expiresAt: number } | null = null;
let invidiousPoolInFlight: Promise<string[]> | null = null;

const PIPED_INSTANCES = [
  'https://api.piped.private.coffee',
  'https://pipedapi.kavin.rocks',
];

const ANDROID_VR_CLIENT = {
  clientName: 'ANDROID_VR',
  clientVersion: '1.60.19',
  deviceMake: 'Oculus',
  deviceModel: 'Quest 3',
  osName: 'Android',
  osVersion: '12L',
  hl: 'id',
  gl: 'ID',
};

const ANDROID_VR_USER_AGENT =
  'com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) Cronet/122.0.6261.105';

const IOS_CLIENT = {
  clientName: 'IOS',
  clientVersion: '19.45.4',
  deviceMake: 'Apple',
  deviceModel: 'iPhone16,2',
  osName: 'iPhone',
  osVersion: '18.1.0.22B83',
  hl: 'id',
  gl: 'ID',
};

const IOS_USER_AGENT =
  'com.google.ios.youtube/19.45.4 (iPhone16,2; U; CPU iPhone OS 18_1_0 like Mac OS X)';

const TV_EMBEDDED_CLIENT = {
  clientName: 'TVHTML5_SIMPLY_EMBEDDED_PLAYER',
  clientVersion: '2.0',
  hl: 'id',
  gl: 'ID',
};

const TV_EMBEDDED_USER_AGENT =
  'Mozilla/5.0 (ChromiumStylePlatform) Cobalt/Version';

const WEB_CLIENT = {
  clientName: 'WEB',
  clientVersion: '2.20250212.01.00',
  hl: 'id',
  gl: 'ID',
};

const WEB_REMIX_CLIENT = {
  clientName: 'WEB_REMIX',
  clientVersion: '1.20250212.01.00',
  hl: 'id',
  gl: 'ID',
};

const WEB_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const WEB_REMIX_USER_AGENT = WEB_USER_AGENT;

const SC_CLIENT_ID_STORAGE_KEY = 'soundway_sc_client_id_v1';
const SC_CLIENT_ID_TTL_MS = 24 * 60 * 60 * 1000;
let memScClientId: { id: string; expiresAt: number } | null = null;

interface CachedStreamRecord {
  stream: ResolvedAudioStream;
  expiresAt: number;
  resolvedAt?: number;
}

const RESOLVER_TOTAL_CEILING_MS = 12500;
const FAST_TIER_HTTP_TIMEOUT_MS = 5500;

const memStreamCache = new Map<string, CachedStreamRecord>();
const inFlightStreamRequests = new Map<string, Promise<ResolvedAudioStream | null>>();

export function purgeLegacyAudioResolverCaches(): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const toRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key) continue;
      if (
        (key.startsWith('soundway_stream_cache') &&
          key !== STREAM_CACHE_STORAGE_KEY &&
          key !== LEGACY_SHARED_STREAM_CACHE_KEY) ||
        (key.startsWith('sw_stream_cache') && key !== STREAM_CACHE_STORAGE_KEY) ||
        key.startsWith('soundway_audio_resolver_cache') ||
        key.startsWith('soundclub_stream_cache')
      ) {
        toRemove.push(key);
      }
    }
    for (const k of toRemove) {
      localStorage.removeItem(k);
    }
  } catch {
    // ignore storage errors
  }
}

purgeLegacyAudioResolverCaches();

const transientFailureMemo = new Map<string, number>();

export function buildCanonicalTrackCacheKey(input: {
  trackId?: string;
  title?: string;
  artist?: string;
  category?: string;
  formatMode?: string;
}): string {
  const idPart = (input.trackId || '').trim().toLowerCase();
  const titlePart = normalizeMatchPlain(
    stripFeaturingForQuery(input.title) || input.title || ''
  );
  const artistPart = normalizeMatchPlain(
    extractPrimaryArtist(input.artist) || input.artist || ''
  );
  const fmtPart =
    (input.formatMode || '').trim().toLowerCase() ||
    getCanonicalFormatMode(input.title, input.artist, input.category);
  return `${idPart}::${titlePart}::${artistPart}::${fmtPart}`;
}

function buildStreamCacheKey(
  query: string,
  preferredVideoId?: string,
  options?: ResolveAudioOptions
): string {
  const canonical = buildCanonicalTrackCacheKey({
    trackId: options?.trackId,
    title: options?.expectedTitle || query,
    artist: options?.expectedArtist,
    category: options?.category,
    formatMode: options?.formatMode,
  });
  const durPart =
    typeof options?.expectedDurationSec === 'number' &&
    Number.isFinite(options.expectedDurationSec) &&
    options.expectedDurationSec >= MIN_FULL_TRACK_DURATION_SEC
      ? Math.round(options.expectedDurationSec)
      : 0;
  const vidPart = (preferredVideoId || '').trim();
  const netTier = isConfirmedFastWifi() ? 'w' : 'm';
  return `${canonical}::${durPart}::${vidPart}::${netTier}`;
}

export interface VerifyIdentityExpected {
  trackId?: string;
  expectedTitle?: string;
  expectedArtist?: string;
  expectedDurationSec?: number | null;
  category?: string;
  formatMode?: string;
}

export interface VerifyIdentityCandidate {
  trackId?: string;
  title?: string;
  artist?: string;
  durationSec?: number | null;
  formatMode?: string;
  url?: string;
}

export function verifyResolvedTrackIdentity(
  expected: VerifyIdentityExpected | null | undefined,
  candidate: VerifyIdentityCandidate | null | undefined,
  options?: {
    allowOfficialMvFallback?: boolean;
    requireCandidateMeta?: boolean;
    allowArtistInTitleFallback?: boolean;
  }
): boolean {
  if (!expected || !candidate) return Boolean(!expected);
  const expId = (expected.trackId || '').trim().toLowerCase();
  const candId = (candidate.trackId || '').trim().toLowerCase();
  if (expId && candId && expId !== candId) {
    return false;
  }
  if (candidate.url && isPreviewAudioHostOrUrl(candidate.url)) {
    return false;
  }

  const candTitleRaw = (candidate.title || '').trim();
  const candArtistRaw = (candidate.artist || '').trim();
  const expTitleRaw = (expected.expectedTitle || '').trim();
  const expArtistRaw = (expected.expectedArtist || '').trim();

  if (options?.requireCandidateMeta) {
    if (expTitleRaw && !candTitleRaw) return false;
    if (expArtistRaw && !candArtistRaw && !options?.allowArtistInTitleFallback) return false;
  }

  if (expected.formatMode && candidate.formatMode) {
    const expFmt = expected.formatMode.trim().toLowerCase();
    const candFmt = candidate.formatMode.trim().toLowerCase();
    if (expFmt && candFmt && expFmt !== candFmt) {
      return false;
    }
  }

  const candDur =
    typeof candidate.durationSec === 'number' && Number.isFinite(candidate.durationSec)
      ? Math.round(candidate.durationSec)
      : 0;
  const expDur =
    typeof expected.expectedDurationSec === 'number' &&
    Number.isFinite(expected.expectedDurationSec)
      ? Math.round(expected.expectedDurationSec)
      : 0;
  const intent = detectTrackVersionIntent(expTitleRaw, expArtistRaw, expected.category);

  if (candDur > 0) {
    if (candDur < MIN_FULL_TRACK_DURATION_SEC) return false;
    if (candDur > MAX_FULL_TRACK_DURATION_SEC && expDur <= MAX_FULL_TRACK_DURATION_SEC) {
      return false;
    }
    if (expDur >= MIN_FULL_TRACK_DURATION_SEC) {
      const maxDelta = intent.isDjOrRemix
        ? Math.max(45, Math.min(90, Math.round(expDur * 0.4)))
        : options?.allowOfficialMvFallback
        ? MAX_MV_PASS2_DURATION_DELTA_SEC
        : MAX_DURATION_DELTA_SEC;
      if (Math.abs(candDur - expDur) > maxDelta) {
        return false;
      }
    }
  }

  if (expTitleRaw && candTitleRaw) {
    const score = evaluateOfficialArtistAndCover(
      candTitleRaw,
      candArtistRaw,
      expTitleRaw,
      expArtistRaw,
      expected.category,
      Boolean(options?.allowArtistInTitleFallback),
      Boolean(options?.allowOfficialMvFallback)
    );
    if (score < 0) return false;
  } else if (expArtistRaw && candArtistRaw) {
    const expGroups = extractArtistGroupsNormalized(expArtistRaw);
    const candGroups = extractArtistGroupsNormalized(candArtistRaw.replace(/\s*-\s*topic$/i, ''));
    if (expGroups.length > 0 && candGroups.length > 0) {
      const matched = expGroups.some((eg) => {
        const egJoined = eg.join('');
        return candGroups.some((cg) => {
          const cgJoined = cg.join('');
          return (
            (egJoined && cgJoined && egJoined === cgJoined) ||
            eg.every((tok) => cg.includes(tok))
          );
        });
      });
      if (!matched) return false;
    }
  }

  return true;
}

export function doesResolvedStreamMatchIdentity(
  stream: ResolvedAudioStream | null | undefined,
  expected?: {
    trackId?: string;
    expectedTitle?: string;
    expectedArtist?: string;
    expectedDurationSec?: number | null;
    category?: string;
    formatMode?: string;
  }
): boolean {
  if (!stream || !expected) return true;
  const hasRealMeta = Boolean(stream.resolvedTitle || stream.resolvedArtist);
  return verifyResolvedTrackIdentity(
    expected,
    {
      trackId: stream.resolvedForTrackId,
      title: stream.resolvedTitle,
      artist: stream.resolvedArtist,
      durationSec: stream.matchedDurationSec ?? stream.durationSec,
      formatMode: stream.formatMode,
      url: stream.primaryUrl || stream.url,
    },
    {
      allowOfficialMvFallback: true,
      requireCandidateMeta: hasRealMeta,
      allowArtistInTitleFallback: stream.source === 'soundcloud' || stream.source === 'audius',
    }
  );
}

export const SIGNED_URL_EXPIRY_SAFETY_BUFFER_SEC = 90;

export function isSignedStreamUrlExpired(
  rawUrl: string,
  nowSec = Math.floor(Date.now() / 1000),
  safetyBufferSec = SIGNED_URL_EXPIRY_SAFETY_BUFFER_SEC
): boolean {
  const clean = (rawUrl || '').trim();
  if (!clean) return true;
  const lower = clean.toLowerCase();
  const isGoogleVideo =
    lower.includes('googlevideo.com') || lower.includes('youtube.com/videoplayback');
  const expireMatch = clean.match(/[?&]expire=([^&#]+)/i);
  if (expireMatch) {
    const parsedExpire = Number(decodeURIComponent(expireMatch[1] || ''));
    if (!Number.isFinite(parsedExpire) || parsedExpire <= 0) {
      return true;
    }
    return parsedExpire <= nowSec + safetyBufferSec;
  }
  if (isGoogleVideo) {
    return true;
  }
  return false;
}

function isCacheableResolvedStream(stream: ResolvedAudioStream | null | undefined): boolean {
  if (!stream) return false;
  const urls = stream.candidateUrls?.length ? stream.candidateUrls : [stream.primaryUrl || stream.url];
  if (!urls || urls.length === 0 || !urls[0]) return false;
  if (urls.some((u) => !u || isPreviewAudioHostOrUrl(u))) return false;
  if (isSignedStreamUrlExpired(urls[0])) return false;
  if (typeof stream.durationSec === 'number' && stream.durationSec > 0 && stream.durationSec < MIN_FULL_TRACK_DURATION_SEC) {
    return false;
  }
  return true;
}

function readCachedResolvedStream(cacheKey: string, maxAgeMs?: number): ResolvedAudioStream | null {
  const now = Date.now();
  const mem = memStreamCache.get(cacheKey);
  if (mem) {
    const resolvedAt = mem.resolvedAt ?? mem.stream.resolvedAt;
    const staleByMaxAge =
      typeof maxAgeMs === 'number' && maxAgeMs > 0 && isResolvedStreamStale(resolvedAt, maxAgeMs);
    if (mem.expiresAt > now && !staleByMaxAge && isCacheableResolvedStream(mem.stream)) {
      return resolvedAt && !mem.stream.resolvedAt ? { ...mem.stream, resolvedAt } : mem.stream;
    }
    memStreamCache.delete(cacheKey);
  }
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(STREAM_CACHE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, CachedStreamRecord>;
    const entry = parsed?.[cacheKey];
    if (!entry || typeof entry.expiresAt !== 'number' || entry.expiresAt <= now) {
      return null;
    }
    const resolvedAt = entry.resolvedAt ?? entry.stream?.resolvedAt;
    if (typeof maxAgeMs === 'number' && maxAgeMs > 0 && isResolvedStreamStale(resolvedAt, maxAgeMs)) {
      return null;
    }
    if (!isCacheableResolvedStream(entry.stream)) {
      delete parsed[cacheKey];
      localStorage.setItem(STREAM_CACHE_STORAGE_KEY, JSON.stringify(parsed));
      return null;
    }
    memStreamCache.set(cacheKey, entry);
    return resolvedAt && !entry.stream.resolvedAt ? { ...entry.stream, resolvedAt } : entry.stream;
  } catch {
    return null;
  }
}

function resolveStreamCacheTtlMs(stream: ResolvedAudioStream): number {
  const url = (stream?.url || '').toLowerCase();
  if (url.includes('googlevideo.com') || url.includes('youtube.com')) {
    return YOUTUBE_SIGNED_URL_TTL_MS;
  }
  return STREAM_CACHE_TTL_MS;
}

function writeCachedResolvedStream(cacheKey: string, stream: ResolvedAudioStream): void {
  if (!isCacheableResolvedStream(stream)) return;
  const now = Date.now();
  const resolvedAt = stream.resolvedAt ?? now;
  const ttlMs = resolveStreamCacheTtlMs(stream);
  const stampedStream: ResolvedAudioStream = {
    ...stream,
    resolvedAt,
  };
  const record: CachedStreamRecord = {
    stream: stampedStream,
    expiresAt: now + ttlMs,
    resolvedAt,
  };
  if (memStreamCache.has(cacheKey)) memStreamCache.delete(cacheKey);
  memStreamCache.set(cacheKey, record);
  while (memStreamCache.size > STREAM_CACHE_MAX_ENTRIES) {
    const oldest = memStreamCache.keys().next().value;
    if (oldest !== undefined) memStreamCache.delete(oldest);
    else break;
  }
  try {
    if (typeof localStorage === 'undefined') return;
    const raw = localStorage.getItem(STREAM_CACHE_STORAGE_KEY);
    const map: Record<string, CachedStreamRecord> = raw ? JSON.parse(raw) : {};
    for (const [k, v] of Object.entries(map)) {
      if (!v || typeof v.expiresAt !== 'number' || v.expiresAt <= now || !isCacheableResolvedStream(v.stream)) {
        delete map[k];
      }
    }
    map[cacheKey] = record;
    const keys = Object.keys(map);
    if (keys.length > STREAM_CACHE_MAX_ENTRIES) {
      keys
        .sort((a, b) => (map[a]?.expiresAt || 0) - (map[b]?.expiresAt || 0))
        .slice(0, keys.length - STREAM_CACHE_MAX_ENTRIES)
        .forEach((k) => delete map[k]);
    }
    localStorage.setItem(STREAM_CACHE_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore quota errors
  }
}

export function evictStreamCacheUrl(
  badUrl: string,
  trackHint?: { title?: string; artist?: string }
): void {
  const cleanBad = (badUrl || '').trim();
  const hintTitle = trackHint?.title ? normalizeMatchPlain(trackHint.title) : '';
  const hintArtist = trackHint?.artist ? normalizeMatchPlain(trackHint.artist) : '';

  const pruneRecord = (rec: CachedStreamRecord): CachedStreamRecord | null => {
    const urls = (
      rec.stream.candidateUrls?.length
        ? rec.stream.candidateUrls
        : [rec.stream.primaryUrl || rec.stream.url, ...(rec.stream.backupUrls || [])]
    ).filter((u) => Boolean(u) && (!cleanBad || u.trim() !== cleanBad));

    if (urls.length === 0) return null;
    const primary = urls[0];
    const nextHeadersByUrl = rec.stream.headersByUrl ? { ...rec.stream.headersByUrl } : undefined;
    if (nextHeadersByUrl && cleanBad) {
      delete nextHeadersByUrl[cleanBad];
    }
    return {
      ...rec,
      stream: {
        ...rec.stream,
        primaryUrl: primary,
        url: primary,
        backupUrls: urls.slice(1),
        candidateUrls: urls,
        headers: nextHeadersByUrl?.[primary] || rec.stream.headers,
        ...(nextHeadersByUrl ? { headersByUrl: nextHeadersByUrl } : {}),
      },
    };
  };

  const matchesHint = (key: string): boolean => {
    if (!hintTitle) return false;
    const keyTitle = key.split('::')[0] || '';
    if (keyTitle !== hintTitle) return false;
    if (!hintArtist) return true;
    const keyArtist = key.split('::')[1] || '';
    return !keyArtist || keyArtist === hintArtist;
  };

  for (const [k, rec] of Array.from(memStreamCache.entries())) {
    const recUrls = rec.stream.candidateUrls?.length
      ? rec.stream.candidateUrls
      : [rec.stream.primaryUrl || rec.stream.url, ...(rec.stream.backupUrls || [])];
    const containsBad = Boolean(cleanBad) && recUrls.some((u) => u && u.trim() === cleanBad);
    if (!containsBad && !(matchesHint(k) && !cleanBad)) continue;
    const pruned = cleanBad ? pruneRecord(rec) : null;
    if (!pruned) {
      memStreamCache.delete(k);
    } else {
      memStreamCache.set(k, pruned);
    }
  }

  try {
    if (typeof localStorage === 'undefined') return;
    const raw = localStorage.getItem(STREAM_CACHE_STORAGE_KEY);
    if (!raw) return;
    const map = JSON.parse(raw) as Record<string, CachedStreamRecord>;
    if (!map || typeof map !== 'object') return;
    let changed = false;
    for (const [k, rec] of Object.entries(map)) {
      if (!rec?.stream) {
        delete map[k];
        changed = true;
        continue;
      }
      const recUrls = rec.stream.candidateUrls?.length
        ? rec.stream.candidateUrls
        : [rec.stream.primaryUrl || rec.stream.url, ...(rec.stream.backupUrls || [])];
      const containsBad = Boolean(cleanBad) && recUrls.some((u) => u && u.trim() === cleanBad);
      if (!containsBad && !(matchesHint(k) && !cleanBad)) continue;
      changed = true;
      const pruned = cleanBad ? pruneRecord(rec) : null;
      if (!pruned) {
        delete map[k];
      } else {
        map[k] = pruned;
      }
    }
    if (changed) {
      localStorage.setItem(STREAM_CACHE_STORAGE_KEY, JSON.stringify(map));
    }

    const legacyRaw = localStorage.getItem(LEGACY_SHARED_STREAM_CACHE_KEY);
    if (legacyRaw) {
      const legacyMap = JSON.parse(legacyRaw) as Record<string, unknown>;
      if (legacyMap && typeof legacyMap === 'object') {
        let legacyChanged = false;
        for (const [k, rec] of Object.entries(legacyMap)) {
          const item = rec as {
            streamUrl?: string;
            fallbackUrls?: string[];
            title?: string;
            artist?: string;
            stream?: CachedStreamRecord['stream'];
          } | null;
          if (!item) {
            delete legacyMap[k];
            legacyChanged = true;
            continue;
          }
          const urls = [
            item.streamUrl,
            ...(Array.isArray(item.fallbackUrls) ? item.fallbackUrls : []),
            item.stream?.primaryUrl,
            item.stream?.url,
            ...(Array.isArray(item.stream?.candidateUrls) ? item.stream.candidateUrls : []),
          ].filter((u): u is string => typeof u === 'string' && u.trim().length > 0);
          const containsBad = Boolean(cleanBad) && urls.some((u) => u.trim() === cleanBad);
          const keyTitle = normalizeMatchPlain(item.title || k.split('::')[0] || '');
          const keyArtist = normalizeMatchPlain(item.artist || k.split('::')[1] || '');
          const keyMatchesHint =
            Boolean(hintTitle) &&
            keyTitle === hintTitle &&
            (!hintArtist || !keyArtist || keyArtist === hintArtist);
          if (containsBad || (!cleanBad && keyMatchesHint)) {
            delete legacyMap[k];
            legacyChanged = true;
          }
        }
        if (legacyChanged) {
          localStorage.setItem(LEGACY_SHARED_STREAM_CACHE_KEY, JSON.stringify(legacyMap));
        }
      }
    }
  } catch {
    // ignore storage errors
  }
}

function isNativeCapacitor(): boolean {
  try {
    return Boolean(Capacitor?.isNativePlatform?.());
  } catch {
    return false;
  }
}

function isNodeRuntime(): boolean {
  return typeof window === 'undefined' && !isNativeCapacitor();
}

function filterBrowserSafeHeaders(headers: Record<string, string>): Record<string, string> {
  if (isNativeCapacitor() || isNodeRuntime()) {
    return headers;
  }
  const safe: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) {
    const lower = k.toLowerCase();
    if (
      lower === 'user-agent' ||
      lower === 'referer' ||
      lower === 'origin' ||
      lower === 'cookie'
    ) {
      continue;
    }
    safe[k] = v;
  }
  return safe;
}

export class HardTimeoutError extends Error {
  public readonly timeoutMs: number;
  public readonly isTimeout = true;

  constructor(timeoutMs: number) {
    super(`TIMEOUT_RESOLVE after ${timeoutMs}ms`);
    this.name = 'TimeoutError';
    this.timeoutMs = timeoutMs;
  }
}

export function isTimeoutError(err: unknown): boolean {
  if (!err) return false;
  if (err instanceof HardTimeoutError) return true;
  if (typeof err === 'object') {
    const rec = err as { name?: unknown; message?: unknown; isTimeout?: unknown };
    if (rec.isTimeout === true || rec.name === 'TimeoutError') return true;
    const msg = typeof rec.message === 'string' ? rec.message.toLowerCase() : '';
    return msg.includes('timeout after') || msg.includes('timeout_resolve');
  }
  if (typeof err === 'string') {
    const msg = err.toLowerCase();
    return msg.includes('timeout after') || msg.includes('timeout_resolve');
  }
  return false;
}

export function withHardTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  onTimeout?: () => void,
  signal?: AbortSignal
): Promise<T> {
  if (signal?.aborted) {
    return Promise.reject(new DOMException('Aborted', 'AbortError'));
  }
  const safeTimeoutMs = Math.max(50, Math.round(timeoutMs));
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    };
    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new DOMException('Aborted', 'AbortError'));
    };
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', onAbort);
      try {
        onTimeout?.();
      } catch {
        // ignore timeout callback errors
      }
      reject(new HardTimeoutError(safeTimeoutMs));
    }, safeTimeoutMs);
    signal?.addEventListener('abort', onAbort, { once: true });
    Promise.resolve(promise).then(
      (val) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(val);
      },
      (err) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(err);
      }
    );
  });
}

function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs = STEP_B_TIMEOUT_MS,
  signal?: AbortSignal,
  onTimeout?: () => void
): Promise<T> {
  return withHardTimeout(promise, timeoutMs, onTimeout, signal);
}

/**
 * Dual-method GET JSON:
 * Try CapacitorHttp.get when running on native Capacitor, with automatic fallback to fetch().
 * Wrapped in isolated try/catch blocks so a transport failure never throws unhandled errors.
 */
async function httpGetJson<T>(
  url: string,
  timeoutMs = PATH_STEP_TIMEOUT_MS,
  headers: Record<string, string> = {},
  signal?: AbortSignal
): Promise<T | null> {
  if (signal?.aborted || isAppIdlePaused()) return null;
  const effectiveTimeoutMs = Math.max(200, Math.min(timeoutMs, getAdaptiveHttpTimeoutMs()));
  if (isNativeCapacitor() && typeof CapacitorHttp?.get === 'function') {
    let nativeTimedOut = false;
    try {
      const res = await withHardTimeout(
        CapacitorHttp.get({
          url,
          headers: {
            'User-Agent': WEB_USER_AGENT,
            Accept: 'application/json',
            ...headers,
          },
          connectTimeout: effectiveTimeoutMs,
          readTimeout: effectiveTimeoutMs,
        }),
        effectiveTimeoutMs,
        () => {
          nativeTimedOut = true;
        },
        signal
      );
      if (res && res.status >= 200 && res.status < 300 && res.data !== undefined && res.data !== null) {
        if (typeof res.data === 'string') {
          try {
            return JSON.parse(res.data) as T;
          } catch {
            return null;
          }
        } else {
          return res.data as T;
        }
      }
      if (res && (res.status === 403 || res.status === 429 || res.status >= 500)) {
        return null;
      }
    } catch (err) {
      if (signal?.aborted || isAppIdlePaused()) return null;
      if (nativeTimedOut || isTimeoutError(err)) {
        throw err instanceof HardTimeoutError ? err : new HardTimeoutError(effectiveTimeoutMs);
      }
    }
  }

  if (typeof fetch !== 'function' || signal?.aborted || isAppIdlePaused()) return null;

  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const unregisterBg = ctrl ? registerBackgroundAbortController(ctrl) : null;
  const onOuterAbort = () => ctrl?.abort();
  signal?.addEventListener('abort', onOuterAbort, { once: true });
  try {
    const reqHeaders = filterBrowserSafeHeaders({
      'User-Agent': WEB_USER_AGENT,
      Accept: 'application/json',
      ...headers,
    });
    const res = await withHardTimeout(
      fetch(url, {
        ...(ctrl ? { signal: ctrl.signal } : {}),
        headers: reqHeaders,
        redirect: 'follow',
      }),
      effectiveTimeoutMs,
      () => ctrl?.abort(),
      signal
    );
    if (!res.ok) return null;
    return (await withHardTimeout(res.json() as Promise<T>, effectiveTimeoutMs, () => ctrl?.abort(), signal));
  } catch (err) {
    if (isTimeoutError(err) && !signal?.aborted) {
      throw err;
    }
    return null;
  } finally {
    unregisterBg?.();
    signal?.removeEventListener('abort', onOuterAbort);
  }
}

async function httpGetText(
  url: string,
  timeoutMs = PATH_STEP_TIMEOUT_MS,
  headers: Record<string, string> = {},
  signal?: AbortSignal
): Promise<string | null> {
  if (signal?.aborted || isAppIdlePaused()) return null;
  const effectiveTimeoutMs = Math.max(200, Math.min(timeoutMs, getAdaptiveHttpTimeoutMs()));
  if (isNativeCapacitor() && typeof CapacitorHttp?.get === 'function') {
    let nativeTimedOut = false;
    try {
      const res = await withHardTimeout(
        CapacitorHttp.get({
          url,
          headers: {
            'User-Agent': WEB_USER_AGENT,
            Accept: 'text/html,application/javascript,text/plain,*/*',
            ...headers,
          },
          connectTimeout: effectiveTimeoutMs,
          readTimeout: effectiveTimeoutMs,
          responseType: 'text',
        }),
        effectiveTimeoutMs,
        () => {
          nativeTimedOut = true;
        },
        signal
      );
      if (res && res.status >= 200 && res.status < 300 && typeof res.data === 'string') {
        return res.data;
      }
      if (res && (res.status === 403 || res.status === 429 || res.status >= 500)) {
        return null;
      }
    } catch (err) {
      if (signal?.aborted || isAppIdlePaused()) return null;
      if (nativeTimedOut || isTimeoutError(err)) {
        throw err instanceof HardTimeoutError ? err : new HardTimeoutError(effectiveTimeoutMs);
      }
    }
  }

  if (typeof fetch !== 'function' || signal?.aborted || isAppIdlePaused()) return null;

  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const unregisterBg = ctrl ? registerBackgroundAbortController(ctrl) : null;
  const onOuterAbort = () => ctrl?.abort();
  signal?.addEventListener('abort', onOuterAbort, { once: true });
  try {
    const reqHeaders = filterBrowserSafeHeaders({
      'User-Agent': WEB_USER_AGENT,
      Accept: 'text/html,application/javascript,text/plain,*/*',
      ...headers,
    });
    const res = await withHardTimeout(
      fetch(url, {
        ...(ctrl ? { signal: ctrl.signal } : {}),
        headers: reqHeaders,
        redirect: 'follow',
      }),
      effectiveTimeoutMs,
      () => ctrl?.abort(),
      signal
    );
    if (!res.ok) return null;
    return await withHardTimeout(res.text(), effectiveTimeoutMs, () => ctrl?.abort(), signal);
  } catch (err) {
    if (isTimeoutError(err) && !signal?.aborted) {
      throw err;
    }
    return null;
  } finally {
    unregisterBg?.();
    signal?.removeEventListener('abort', onOuterAbort);
  }
}

async function httpPostJson<T>(
  url: string,
  body: Record<string, unknown>,
  headers: Record<string, string>,
  timeoutMs = PATH_STEP_TIMEOUT_MS,
  signal?: AbortSignal
): Promise<T | null> {
  if (signal?.aborted || isAppIdlePaused()) return null;
  const effectiveTimeoutMs = Math.max(200, Math.min(timeoutMs, getAdaptiveHttpTimeoutMs()));
  if (isNativeCapacitor() && typeof CapacitorHttp?.post === 'function') {
    let nativeTimedOut = false;
    try {
      const res = await withHardTimeout(
        CapacitorHttp.post({
          url,
          data: body,
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            ...headers,
          },
          connectTimeout: effectiveTimeoutMs,
          readTimeout: effectiveTimeoutMs,
        }),
        effectiveTimeoutMs,
        () => {
          nativeTimedOut = true;
        },
        signal
      );
      if (res && res.status >= 200 && res.status < 300 && res.data !== undefined && res.data !== null) {
        if (typeof res.data === 'string') {
          try {
            return JSON.parse(res.data) as T;
          } catch {
            return null;
          }
        } else {
          return res.data as T;
        }
      }
      if (res && (res.status === 403 || res.status === 429 || res.status >= 500)) {
        return null;
      }
    } catch (err) {
      if (signal?.aborted || isAppIdlePaused()) return null;
      if (nativeTimedOut || isTimeoutError(err)) {
        throw err instanceof HardTimeoutError ? err : new HardTimeoutError(effectiveTimeoutMs);
      }
    }
  }

  if (typeof fetch !== 'function' || signal?.aborted || isAppIdlePaused()) return null;

  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const unregisterBg = ctrl ? registerBackgroundAbortController(ctrl) : null;
  const onOuterAbort = () => ctrl?.abort();
  signal?.addEventListener('abort', onOuterAbort, { once: true });
  try {
    const reqHeaders = filterBrowserSafeHeaders({
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...headers,
    });
    const res = await withHardTimeout(
      fetch(url, {
        method: 'POST',
        ...(ctrl ? { signal: ctrl.signal } : {}),
        headers: reqHeaders,
        body: JSON.stringify(body),
      }),
      effectiveTimeoutMs,
      () => ctrl?.abort(),
      signal
    );
    if (!res.ok) return null;
    return (await withHardTimeout(res.json() as Promise<T>, effectiveTimeoutMs, () => ctrl?.abort(), signal));
  } catch (err) {
    if (isTimeoutError(err) && !signal?.aborted) {
      throw err;
    }
    return null;
  } finally {
    unregisterBg?.();
    signal?.removeEventListener('abort', onOuterAbort);
  }
}

function getHeaderCaseInsensitive(
  headers: Record<string, string> | undefined,
  name: string
): string {
  if (!headers) return '';
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target && typeof v === 'string') {
      return v;
    }
  }
  return '';
}

function isPreviewAudioHostOrUrl(rawUrl: string): boolean {
  const lower = (rawUrl || '').toLowerCase();
  return (
    lower.includes('itunes.apple.com') ||
    lower.includes('audio-ssl.itunes.apple.com') ||
    lower.includes('dzcdn.net') ||
    lower.includes('cdnt-preview') ||
    lower.includes('cdns-preview') ||
    lower.includes('preview-media.sndcdn.com') ||
    lower.includes('cf-preview-media.sndcdn.com') ||
    lower.includes('p.scdn.co') ||
    lower.includes('/mp3-preview/') ||
    lower.includes('/preview/') ||
    lower.includes('/snip')
  );
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeMatchPlain(input: string): string {
  return (input || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractArtistGroupsNormalized(artist?: string): string[][] {
  if (!artist) return [];
  return artist
    .split(/,|&|\/|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b|\bx\b/gi)
    .map((part) =>
      normalizeMatchPlain(part)
        .split(' ')
        .filter((t) => t && t !== 'official' && t !== 'topic' && t !== 'vevo' && t !== 'remix')
    )
    .filter((tokens) => tokens.length > 0);
}

function extractPrimaryArtist(artist?: string): string {
  const raw = (artist || '').trim();
  if (!raw) return '';
  const first = raw
    .split(/,|&|\/|;|\+|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b|\bx\b|\bdan\b/i)[0]
    ?.trim();
  return first || raw;
}

function stripFeaturingForQuery(title?: string): string {
  return (title || '')
    .replace(/\((?:feat\.?|ft\.?|featuring)[^)]*\)/gi, ' ')
    .replace(/\[(?:feat\.?|ft\.?|featuring)[^\]]*\]/gi, ' ')
    .replace(/\b(?:feat\.?|ft\.?|featuring)\b.*$/i, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildPrimarySearchQuery(
  title?: string,
  artist?: string,
  fallbackQuery = ''
): string {
  const cleanTitle = stripFeaturingForQuery(title);
  const primaryArtist = extractPrimaryArtist(artist);
  const combined = [cleanTitle, primaryArtist].filter(Boolean).join(' ').trim();
  return combined || (fallbackQuery || '').trim();
}

/**
 * Evaluates a candidate upload by BOTH title and channelName/author:
 * - Hard-rejects cover/voice/altered uploads (including when keyword appears in channelName)
 * - Rejects unrelated third-party singers when channelName is known & does not match artist/label
 * - Scores official artist / "- Topic" / "Official" / "VEVO" / official record label channels +100
 * Returns `-1` if rejected, or `>= 0` priority score.
 */
export function evaluateOfficialArtistAndCover(
  candidateTitle: string,
  channelName: string,
  requestedTitle: string,
  requestedArtist?: string,
  category?: string,
  allowArtistInTitleFallback = false,
  allowOfficialMvFallback = false
): number {
  const candTitle = candidateTitle || '';
  const candChannel = channelName || '';
  const candLower = candTitle.toLowerCase();
  const chanLower = candChannel.toLowerCase();
  const combinedLower = `${candLower} ${chanLower}`;
  const reqTitleLower = (requestedTitle || '').toLowerCase();
  const reqArtistLower = (requestedArtist || '').toLowerCase();
  const catLower = (category || '').toLowerCase();
  const intent = detectTrackVersionIntent(requestedTitle, requestedArtist, category);

  for (const kw of HARD_FORBIDDEN_NON_MUSIC_KEYWORDS) {
    const re = new RegExp(`\\b${escapeRegExp(kw)}\\b`, 'i');
    if (re.test(combinedLower) && !re.test(reqTitleLower) && !re.test(reqArtistLower)) {
      return -1;
    }
  }

  for (const kw of COVER_VARIANT_KEYWORDS) {
    const re = new RegExp(`\\b${escapeRegExp(kw)}\\b`, 'i');
    if (
      re.test(combinedLower) &&
      !intent.isCover &&
      !re.test(reqTitleLower) &&
      !re.test(reqArtistLower)
    ) {
      return -1;
    }
  }

  for (const kw of SPEED_VARIANT_KEYWORDS) {
    const re = new RegExp(`\\b${escapeRegExp(kw)}\\b`, 'i');
    if (
      re.test(combinedLower) &&
      !intent.isSpedOrSlowed &&
      !re.test(reqTitleLower) &&
      !re.test(reqArtistLower)
    ) {
      return -1;
    }
  }

  for (const kw of ACOUSTIC_LIVE_KEYWORDS) {
    const re = new RegExp(`\\b${escapeRegExp(kw)}\\b`, 'i');
    if (
      re.test(combinedLower) &&
      !intent.isAcousticOrLive &&
      !re.test(reqTitleLower) &&
      !re.test(reqArtistLower) &&
      !(Boolean(catLower) && re.test(catLower))
    ) {
      return -1;
    }
  }

  for (const kw of DJ_REMIX_KEYWORDS) {
    const re = new RegExp(`\\b${escapeRegExp(kw)}\\b`, 'i');
    if (
      re.test(combinedLower) &&
      !intent.isDjOrRemix &&
      !re.test(reqTitleLower) &&
      !re.test(reqArtistLower) &&
      !(Boolean(catLower) && re.test(catLower))
    ) {
      return -1;
    }
  }

  for (const kw of VERSION_LABEL_KEYWORDS) {
    const re = new RegExp(`\\b${escapeRegExp(kw)}\\b`, 'i');
    if (
      re.test(combinedLower) &&
      !intent.isDjOrRemix &&
      !intent.isAcousticOrLive &&
      !intent.isSpedOrSlowed &&
      !re.test(reqTitleLower) &&
      !re.test(reqArtistLower)
    ) {
      return -1;
    }
  }

  const requestedVideo = /\b(music video|official video|video klip|mv|teaser)\b/i.test(reqTitleLower);
  const isOfficialMvCandidate =
    /\b(official music video|music video|official video|video klip)\b/i.test(candLower) ||
    /\bmv\b/i.test(candTitle) ||
    /\bm\s*\/\s*v\b/i.test(candTitle);
  const isHardTeaserOrFilm = /\b(short film|teaser|trailer)\b/i.test(candLower);
  if (!requestedVideo && (isHardTeaserOrFilm || (isOfficialMvCandidate && !allowOfficialMvFallback))) {
    return -1;
  }

  const reqTitleForTokens = stripFeaturingForQuery(requestedTitle) || requestedTitle;
  const reqTitleNorm = normalizeMatchPlain(reqTitleForTokens);
  const candTitleNorm = normalizeMatchPlain(candTitle);
  let strongTitleTokenHits = 0;
  let totalReqTokens = 0;
  if (reqTitleNorm) {
    const reqTokens = reqTitleNorm
      .split(' ')
      .filter(
        (t) =>
          (t.length >= 2 || /[^\x00-\x7F]/.test(t)) &&
          !['official', 'audio', 'video', 'lyric', 'lyrics', 'music', 'ft', 'feat'].includes(t)
      );
    totalReqTokens = reqTokens.length;
    if (reqTokens.length > 0) {
      const candWords = new Set(candTitleNorm.split(' ').filter(Boolean));
      const candJoined = candTitleNorm.replace(/\s+/g, '');
      let hits = 0;
      for (const tok of reqTokens) {
        if (candWords.has(tok) || ((tok.length >= 3 || /[^\x00-\x7F]/.test(tok)) && candJoined.includes(tok))) {
          hits += 1;
        }
      }
      strongTitleTokenHits = hits;
      const requiredHits =
        reqTokens.length <= 3 ? reqTokens.length : Math.ceil(reqTokens.length * 0.7);
      if (hits < requiredHits) {
        return -1;
      }
    }
  }

  const artistGroups = extractArtistGroupsNormalized(requestedArtist);
  const chanNorm = normalizeMatchPlain(candChannel);
  const chanWords = new Set(chanNorm.split(' ').filter(Boolean));
  const chanJoined = chanNorm.replace(/\s+/g, '');
  const titleNorm = candTitleNorm;
  const titleWords = new Set(titleNorm.split(' ').filter(Boolean));
  const titleJoined = titleNorm.replace(/\s+/g, '');

  const isTopicChannel = /\s*-\s*topic\b/i.test(chanLower) || chanLower.endsWith('- topic');
  const isVevoChannel = chanLower.includes('vevo');
  const isOfficialLabel = OFFICIAL_LABEL_KEYWORDS.some((lbl) => chanLower.includes(lbl));

  let artistMatchesChannel = false;
  let artistMatchesTitle = false;

  if (artistGroups.length > 0) {
    for (const grp of artistGroups) {
      const grpJoined = grp.join('');
      if (
        grp.every((tok) => chanWords.has(tok)) ||
        (grpJoined.length >= 3 && chanJoined.includes(grpJoined))
      ) {
        artistMatchesChannel = true;
      }
      if (
        grp.every((tok) => titleWords.has(tok)) ||
        (grpJoined.length >= 3 && titleJoined.includes(grpJoined))
      ) {
        artistMatchesTitle = true;
      }
    }

    const djTitleMatchesEnough =
      intent.isDjOrRemix &&
      totalReqTokens >= 2 &&
      strongTitleTokenHits >= Math.min(totalReqTokens, 3);

    if (candChannel.trim()) {
      const officialChannelMatch =
        artistMatchesChannel ||
        ((isVevoChannel || isOfficialLabel) && artistMatchesTitle) ||
        (isTopicChannel &&
          (artistMatchesTitle || (chanLower.includes('various artists') && artistGroups.length >= 2)));
      if (
        !officialChannelMatch &&
        !(allowArtistInTitleFallback && artistMatchesTitle) &&
        !(djTitleMatchesEnough && (artistMatchesTitle || /\b(dj|remix|breakbeat|koplo|jedag|funkot)\b/i.test(combinedLower)))
      ) {
        return -1;
      }
    } else if (!artistMatchesTitle && !djTitleMatchesEnough) {
      return -1;
    }
    if (allowOfficialMvFallback && isOfficialMvCandidate && !requestedVideo) {
      if (!artistMatchesChannel && !artistMatchesTitle) {
        return -1;
      }
    }
  }

  let score = 20;
  if (artistMatchesChannel || isTopicChannel || isVevoChannel || isOfficialLabel) {
    score += 220;
  }
  if (artistMatchesTitle) score += 150;
  if (isTopicChannel && artistMatchesChannel) score += 45;
  if (chanLower.includes('official') && artistMatchesChannel) score += 25;
  if (candLower.includes('official audio')) score += 30;
  if (reqTitleNorm && candTitleNorm === reqTitleNorm) score += 20;
  if (/\b(lyric|lyrics|lirik|re-?upload|fan\s*made)\b/i.test(candLower) && !isTopicChannel && !isVevoChannel) {
    score -= 35;
  }

  return score;
}

export function isValidStudioMatch(
  candidateTitle: string,
  candidateDurationSec: number | null | undefined,
  requestedTitle: string,
  expectedDurationSec?: number | null,
  category?: string,
  channelName = '',
  requestedArtist?: string,
  allowArtistInTitleFallback = false,
  allowOfficialMvFallback = false
): boolean {
  const dur =
    typeof candidateDurationSec === 'number' && Number.isFinite(candidateDurationSec)
      ? Math.round(candidateDurationSec)
      : 0;
  const intent = detectTrackVersionIntent(requestedTitle, requestedArtist, category);
  const expDur =
    typeof expectedDurationSec === 'number' && Number.isFinite(expectedDurationSec)
      ? Math.round(expectedDurationSec)
      : 0;

  if (dur > 0 && (dur < MIN_FULL_TRACK_DURATION_SEC || (dur > MAX_FULL_TRACK_DURATION_SEC && expDur <= MAX_FULL_TRACK_DURATION_SEC))) {
    return false;
  }

  if (dur > 0 && expDur >= MIN_FULL_TRACK_DURATION_SEC) {
    const maxAllowedDelta = intent.isDjOrRemix
      ? Math.max(45, Math.min(90, Math.round(expDur * 0.4)))
      : allowOfficialMvFallback
      ? MAX_MV_PASS2_DURATION_DELTA_SEC
      : MAX_DURATION_DELTA_SEC;
    if (Math.abs(dur - expDur) > maxAllowedDelta) {
      return false;
    }
  }

  return (
    evaluateOfficialArtistAndCover(
      candidateTitle,
      channelName,
      requestedTitle,
      requestedArtist,
      category,
      allowArtistInTitleFallback,
      allowOfficialMvFallback
    ) >= 0
  );
}

function isHlsPlaylistUrl(rawUrl: string): boolean {
  const lower = (rawUrl || '').toLowerCase();
  return (
    lower.includes('.m3u8') ||
    lower.includes('/playlist/') ||
    lower.includes('/stream/hls') ||
    lower.includes('hls_playlist') ||
    lower.includes('media-streaming.soundcloud.cloud') ||
    lower.includes('manifest.googlevideo.com/api/manifest/hls')
  );
}

export function inferAudioProviderFromUrl(rawUrl?: string): ResolvedAudioSource | undefined {
  const lower = (rawUrl || '').trim().toLowerCase();
  if (!lower) return undefined;
  if (lower.includes('sndcdn.com') || lower.includes('soundcloud.com') || lower.includes('soundcloud.cloud')) {
    return 'soundcloud';
  }
  if (lower.includes('saavncdn.com') || lower.includes('jiosaavn') || lower.includes('saavn.')) {
    return 'jiosaavn';
  }
  if (lower.includes('googlevideo.com') || lower.includes('youtube.com/videoplayback')) {
    return 'youtube_innertube';
  }
  if (lower.includes('piped')) {
    return 'piped';
  }
  if (lower.includes('invidious') || lower.includes('yewtu.be') || lower.includes('nadeko.net') || lower.includes('puffyan.us')) {
    return 'invidious';
  }
  if (lower.includes('audius.co')) {
    return 'audius';
  }
  if (lower.includes('music.163.com') || lower.includes('music.126.net')) {
    return 'netease';
  }
  return undefined;
}

export function isAudibleStreamCandidate(
  mimeType?: string,
  url?: string,
  videoOnly?: boolean
): boolean {
  if (videoOnly === true) return false;
  const cleanUrl = (url || '').trim();
  if (!cleanUrl || !/^https?:\/\//i.test(cleanUrl)) return false;
  if (isPreviewAudioHostOrUrl(cleanUrl)) return false;
  if (VIDEO_ONLY_ITAG_RE.test(cleanUrl)) return false;

  const lowerUrl = cleanUrl.toLowerCase();
  if (
    lowerUrl.includes('api-v2.soundcloud.com/media/') ||
    lowerUrl.includes('preview-media.sndcdn.com') ||
    lowerUrl.includes('cf-preview-media.sndcdn.com')
  ) {
    return false;
  }
  if (
    (lowerUrl.includes('soundcloud') || lowerUrl.includes('sndcdn.com')) &&
    (lowerUrl.includes('/preview/') || lowerUrl.includes('/preview') || lowerUrl.includes('/snip'))
  ) {
    return false;
  }
  const isHls = isHlsPlaylistUrl(cleanUrl);
  const isMuxedItag18 = /[?&]itag=18(?:&|$)/i.test(lowerUrl);
  const mime = (mimeType || '').trim().toLowerCase();

  if (mime) {
    if (mime.startsWith('audio/')) return true;
    if (mime.startsWith('video/')) {
      if (!mime.startsWith('video/mp4') || !isMuxedItag18) return false;
      const codecsMatch = mime.match(/codecs\s*=\s*["']?([^"';]+)/i);
      if (codecsMatch?.[1]) {
        const codecsVal = codecsMatch[1].toLowerCase();
        if (
          !codecsVal.includes('mp4a') &&
          !codecsVal.includes('aac') &&
          !codecsVal.includes('opus')
        ) {
          return false;
        }
      }
      return true;
    }
    if (
      isHls ||
      mime.includes('vnd.apple.mpegurl') ||
      mime.includes('x-mpegurl') ||
      mime.includes('mpegurl')
    ) {
      return true;
    }
    return false;
  }

  if (/mime=video(?:%2f|\/)/i.test(lowerUrl) && !isMuxedItag18) {
    return false;
  }
  return true;
}

const ULTRA_LOW_BITRATE_ITAG_RE = /(?:[?&]itag=)(139|599|600)(?:&|$)/i;
const METERED_SAVING_ITAG_RE = /(?:[?&]itag=)(249|250)(?:&|$)/i;

function isLowBitrateAudioFormat(
  url?: string,
  bitrate?: number,
  itag?: number
): boolean {
  if (itag === 139 || itag === 599 || itag === 600) {
    return true;
  }
  const cleanUrl = (url || '').trim();
  if (cleanUrl && ULTRA_LOW_BITRATE_ITAG_RE.test(cleanUrl)) {
    return true;
  }
  const isMeteredOpus =
    itag === 249 ||
    itag === 250 ||
    (cleanUrl ? METERED_SAVING_ITAG_RE.test(cleanUrl) : false);
  if (isMeteredOpus) {
    return itag === 249 && !meteredNetworkMode;
  }
  if (typeof bitrate === 'number' && Number.isFinite(bitrate) && bitrate > 0) {
    const bps = bitrate <= 1000 ? bitrate * 1000 : bitrate;
    const isStandardHighItag =
      itag === 140 ||
      itag === 251 ||
      /[?&]itag=(?:140|251)(?:&|$)/i.test(cleanUrl);
    if (isStandardHighItag) {
      return bps < 110_000;
    }
    return bps < 48_000;
  }
  return false;
}

function isMediaContentType(contentTypeRaw: string, url = ''): boolean {
  const ct = contentTypeRaw.trim().toLowerCase();
  if (!ct) return false;
  if (ct.includes('text/html') || ct.includes('application/json')) {
    return false;
  }
  if (
    ct.includes('vnd.apple.mpegurl') ||
    ct.includes('x-mpegurl') ||
    ct.includes('mpegurl')
  ) {
    return true;
  }
  if (ct.includes('text/plain')) {
    return isHlsPlaylistUrl(url);
  }
  if (ct.startsWith('audio/')) {
    return true;
  }
  if (ct.startsWith('video/mp4')) {
    return !VIDEO_ONLY_ITAG_RE.test(url);
  }
  return ct.includes('application/octet-stream') || ct.includes('binary/octet-stream');
}

async function verifyStreamReachable(
  url: string,
  headers: Record<string, string> = {}
): Promise<boolean> {
  if (!isAudibleStreamCandidate(undefined, url)) {
    return false;
  }

  const isHls = isHlsPlaylistUrl(url);
  const reqHeaders: Record<string, string> = isHls
    ? {
        'User-Agent': WEB_USER_AGENT,
        Accept: 'application/vnd.apple.mpegurl,application/x-mpegurl,text/plain,*/*',
        ...headers,
      }
    : {
        Range: 'bytes=0-1024',
        'User-Agent': WEB_USER_AGENT,
        ...headers,
      };
  if (isHls) {
    delete reqHeaders.Range;
    delete reqHeaders.range;
  }

  const isAudioCapableHlsBody = (body: string): boolean => {
    if (!body.includes('#EXTM3U')) return false;
    if (
      /#EXT-X-STREAM-INF/i.test(body) &&
      !/#EXT-X-MEDIA:TYPE=AUDIO/i.test(body) &&
      /CODECS="[^"]+"/i.test(body) &&
      !/mp4a|aac|opus|mp3|vorbis/i.test(body)
    ) {
      return false;
    }
    return true;
  };

  if (isNativeCapacitor() && typeof CapacitorHttp?.get === 'function') {
    try {
      const res = await withTimeout(
        CapacitorHttp.get({
          url,
          headers: reqHeaders,
          connectTimeout: RANGE_VERIFY_TIMEOUT_MS,
          readTimeout: RANGE_VERIFY_TIMEOUT_MS,
          ...(isHls ? { responseType: 'text' as const } : {}),
        }),
        RANGE_VERIFY_TIMEOUT_MS
      );
      if (isHls) {
        if (res.status !== 200) return false;
        const ct = getHeaderCaseInsensitive(res.headers as Record<string, string>, 'content-type');
        const body = typeof res.data === 'string' ? res.data : '';
        if (body) return isAudioCapableHlsBody(body);
        return !ct.toLowerCase().includes('text/html') && isMediaContentType(ct, url);
      }
      if (res.status !== 200 && res.status !== 206) return false;
      const ct = getHeaderCaseInsensitive(res.headers as Record<string, string>, 'content-type');
      return isMediaContentType(ct, url);
    } catch {
      return false;
    }
  }

  if (isNodeRuntime() && typeof fetch === 'function') {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), RANGE_VERIFY_TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        method: 'GET',
        headers: reqHeaders,
        redirect: 'follow',
        signal: ctrl.signal,
      });
      const ct = res.headers.get('content-type') || '';
      const finalUrl = res.url || url;
      if (!isAudibleStreamCandidate(ct.split(';')[0], finalUrl)) {
        try {
          await res.body?.cancel();
        } catch {}
        return false;
      }
      if (isHls) {
        if (res.status !== 200) {
          try {
            await res.body?.cancel();
          } catch {}
          return false;
        }
        const body = await res.text().catch(() => '');
        if (body) return isAudioCapableHlsBody(body);
        return !ct.toLowerCase().includes('text/html') && isMediaContentType(ct, finalUrl);
      }
      try {
        await res.body?.cancel();
      } catch {
        // ignore cancel errors
      }
      if (res.status !== 200 && res.status !== 206) return false;
      if (!isMediaContentType(ct, finalUrl)) return false;
      return true;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  return true;
}

function parseClockLengthSeconds(raw?: string | number): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw > 0 ? Math.round(raw) : null;
  }
  if (!raw || typeof raw !== 'string') return null;
  const parts = raw
    .trim()
    .split(':')
    .map((p) => Number(p.replace(/\D+/g, '')));
  if (parts.some((n) => !Number.isFinite(n))) return null;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return null;
}

function normalizeQueryTokens(text: string): string[] {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 || /[^\x00-\x7F]/.test(w));
}

export function extractIntroSkipSec(skipSegments?: SkipSegment[]): number {
  if (!Array.isArray(skipSegments) || skipSegments.length === 0) return 0;
  let introEnd = 0;
  for (const seg of skipSegments) {
    if (!seg || !Number.isFinite(seg.start) || !Number.isFinite(seg.end)) continue;
    if (seg.start <= 2.5 && seg.end > 0.5 && seg.end <= 45) {
      introEnd = Math.max(introEnd, seg.end);
    }
  }
  return introEnd;
}

export function getAudioCodecPriority(url: string): number {
  const lower = (url || '').toLowerCase();
  if (
    lower.includes('.m4a') ||
    lower.includes('mime=audio/mp4') ||
    lower.includes('mime=audio%2fmp4') ||
    /[?&]itag=140(?:&|$)/.test(lower) ||
    lower.includes('saavncdn.com') ||
    lower.includes('.mp3') ||
    lower.includes('audio/mpeg') ||
    lower.includes('api.audius.co/v1/tracks/')
  ) {
    return 1;
  }
  if (
    lower.includes('.webm') ||
    lower.includes('mime=audio/webm') ||
    lower.includes('mime=audio%2fwebm') ||
    lower.includes('opus') ||
    /[?&]itag=(?:249|250|251)(?:&|$)/.test(lower)
  ) {
    return 2;
  }
  if (lower.includes('.m3u8') || lower.includes('media-streaming.soundcloud.cloud')) {
    return 3;
  }
  if (/[?&]itag=18(?:&|$)/.test(lower) || lower.includes('.mp4')) {
    return 4;
  }
  return 2;
}

function extractUrlExpireSec(rawUrl: string): number | undefined {
  const m = (rawUrl || '').match(/[?&]expire=([^&#]+)/i);
  if (!m) return undefined;
  const parsed = Number(decodeURIComponent(m[1] || ''));
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : undefined;
}

function buildResolvedStream(
  urls: string[],
  source: ResolvedAudioSource,
  durationSec?: number,
  headers?: Record<string, string>,
  headersByUrl?: Record<string, Record<string, string>>,
  skipSegments?: SkipSegment[],
  meta?: {
    resolvedTitle?: string;
    resolvedArtist?: string;
    formatMode?: string;
    verifiedAt?: number;
    expireSec?: number;
    resolvedForTrackId?: string;
  }
): ResolvedAudioStream {
  const uniqueUrls: string[] = [];
  for (const raw of urls) {
    const u = (raw || '').trim();
    if (u && /^https?:\/\//i.test(u) && !isPreviewAudioHostOrUrl(u) && !uniqueUrls.includes(u)) {
      uniqueUrls.push(u);
    }
  }
  uniqueUrls.sort((a, b) => getAudioCodecPriority(a) - getAudioCodecPriority(b));
  const resolvedHeadersByUrl: Record<string, Record<string, string>> = headersByUrl
    ? { ...headersByUrl }
    : {};
  if (headers) {
    for (const u of uniqueUrls) {
      if (!resolvedHeadersByUrl[u]) {
        resolvedHeadersByUrl[u] = headers;
      }
    }
  }
  const primaryUrl = uniqueUrls[0] || '';
  const backupUrls = uniqueUrls.slice(1);
  const now = Date.now();
  const expireSec = meta?.expireSec ?? extractUrlExpireSec(primaryUrl);
  return {
    primaryUrl,
    url: primaryUrl,
    backupUrls,
    candidateUrls: uniqueUrls,
    source,
    resolvedAt: now,
    ...(durationSec && durationSec > 0 ? { durationSec, matchedDurationSec: durationSec } : {}),
    ...(headers ? { headers } : {}),
    ...(Object.keys(resolvedHeadersByUrl).length > 0 ? { headersByUrl: resolvedHeadersByUrl } : {}),
    ...(skipSegments && skipSegments.length > 0 ? { skipSegments } : {}),
    ...(meta?.resolvedForTrackId ? { resolvedForTrackId: meta.resolvedForTrackId } : {}),
    ...(meta?.resolvedTitle ? { resolvedTitle: meta.resolvedTitle } : {}),
    ...(meta?.resolvedArtist ? { resolvedArtist: meta.resolvedArtist } : {}),
    ...(meta?.formatMode ? { formatMode: meta.formatMode } : {}),
    ...(meta?.verifiedAt ? { verifiedAt: meta.verifiedAt } : { verifiedAt: now }),
    ...(expireSec ? { expireSec } : {}),
  };
}

/**
 * Lightweight SponsorBlock `music_offtopic` lookup to skip MV intros/outros without Web Audio FFT.
 */
export async function fetchSponsorBlockSegments(videoId?: string): Promise<SkipSegment[]> {
  if (isAppIdlePaused()) return [];
  const cleanId = (videoId || '').trim();
  if (!/^[a-zA-Z0-9_-]{11}$/.test(cleanId)) return [];
  try {
    const url = `https://sponsor.ajay.app/api/skipSegments?videoID=${encodeURIComponent(
      cleanId
    )}&category=music_offtopic`;
    const rows = await httpGetJson<Array<{ segment?: [number, number] }>>(
      url,
      SPONSORBLOCK_TIMEOUT_MS
    );
    if (!Array.isArray(rows)) return [];
    const out: SkipSegment[] = [];
    for (const row of rows) {
      const seg = row?.segment;
      if (
        Array.isArray(seg) &&
        seg.length >= 2 &&
        typeof seg[0] === 'number' &&
        typeof seg[1] === 'number' &&
        Number.isFinite(seg[0]) &&
        Number.isFinite(seg[1]) &&
        seg[1] > seg[0] + 0.5
      ) {
        out.push({ start: Math.max(0, seg[0]), end: Math.max(0, seg[1]) });
      }
    }
    return out.sort((a, b) => a.start - b.start);
  } catch {
    return [];
  }
}

function readCachedInvidiousPool(): string[] | null {
  if (memInvidiousPool && memInvidiousPool.expiresAt > Date.now() && memInvidiousPool.instances.length > 0) {
    return memInvidiousPool.instances;
  }
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(INVIDIOUS_HEALTH_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { instances?: string[]; expiresAt?: number };
        if (
          Array.isArray(parsed?.instances) &&
          parsed.instances.length > 0 &&
          typeof parsed.expiresAt === 'number' &&
          parsed.expiresAt > Date.now()
        ) {
          memInvidiousPool = { instances: parsed.instances, expiresAt: parsed.expiresAt };
          return parsed.instances;
        }
      }
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

async function getHealthyInvidiousInstances(signal?: AbortSignal): Promise<string[]> {
  const cached = readCachedInvidiousPool();
  if (cached) {
    return Array.from(new Set([...INVIDIOUS_PROXIED_INSTANCES, ...cached]));
  }

  if (!invidiousPoolInFlight) {
    invidiousPoolInFlight = (async () => {
      try {
        const raw = await httpGetJson<
          Array<
            [
              string,
              {
                api?: boolean;
                type?: string;
                uri?: string;
                monitor?: { uptime?: number; dailyRatios?: Array<{ ratio?: string }> };
              }
            ]
          >
        >('https://api.invidious.io/instances.json?sort_by=health', 1800, {}, signal);

        if (Array.isArray(raw)) {
          const picked: string[] = [...INVIDIOUS_PROXIED_INSTANCES];
          for (const entry of raw) {
            if (!Array.isArray(entry) || entry.length < 2) continue;
            const [domain, meta] = entry;
            if (!meta || meta.api !== true || meta.type !== 'https') continue;
            const candidate = (meta.uri || `https://${domain}`).replace(/\/+$/, '');
            if (candidate.startsWith('https://') && !picked.includes(candidate)) {
              picked.push(candidate);
            }
            if (picked.length >= 4) break;
          }
          if (picked.length > 0) {
            const payload = { instances: picked, expiresAt: Date.now() + INVIDIOUS_HEALTH_TTL_MS };
            memInvidiousPool = payload;
            try {
              if (typeof localStorage !== 'undefined') {
                localStorage.setItem(INVIDIOUS_HEALTH_CACHE_KEY, JSON.stringify(payload));
              }
            } catch {
              // ignore quota errors
            }
            return picked;
          }
        }
      } catch {
        // fallback to static instances
      } finally {
        invidiousPoolInFlight = null;
      }
      return INVIDIOUS_PROXIED_INSTANCES;
    })();
  }

  return await invidiousPoolInFlight;
}

/**
 * Full-Track Source:
 * Live Health-Checked Invidious Pool (`local=true` itag=18 / itag=140).
 */
async function resolveFromSingleInvidiousProxied(
  instance: string,
  query: string,
  preferredVideoId?: string,
  opts?: ResolveAudioOptions
): Promise<ResolvedAudioStream> {
  try {
    let targetVideoId =
      preferredVideoId && /^[a-zA-Z0-9_-]{11}$/.test(preferredVideoId.trim())
        ? preferredVideoId.trim()
        : null;
    let lengthSec = 0;
    let matchedTitle = '';
    let matchedArtist = '';

    if (targetVideoId) {
      const videoMeta = await httpGetJson<{
        title?: string;
        author?: string;
        lengthSeconds?: number;
      }>(
        `${instance}/api/v1/videos/${encodeURIComponent(targetVideoId)}`,
        1600,
        {},
        opts?.signal
      ).catch(() => null);
      if (
        videoMeta &&
        isValidStudioMatch(
          videoMeta.title || '',
          videoMeta.lengthSeconds,
          opts?.expectedTitle || query,
          opts?.expectedDurationSec,
          opts?.category,
          videoMeta.author || '',
          opts?.expectedArtist,
          false,
          true
        )
      ) {
        lengthSec = Math.round(Number(videoMeta.lengthSeconds || 0));
        matchedTitle = (videoMeta.title || '').trim();
        matchedArtist = (videoMeta.author || '').trim();
      } else {
        targetVideoId = null;
      }
    }

    if (!targetVideoId) {
      const results = await httpGetJson<
        Array<{ videoId?: string; title?: string; author?: string; lengthSeconds?: number }>
      >(
        `${instance}/api/v1/search?q=${encodeURIComponent(query)}&type=video`,
        PATH_STEP_TIMEOUT_MS,
        {},
        opts?.signal
      );
      const list = Array.isArray(results) ? results : [];
      const requestedTitle = opts?.expectedTitle || query;
      const pickBest = (allowMv: boolean) =>
        list
          .map((item) => {
            if (
              !item?.videoId ||
              !/^[a-zA-Z0-9_-]{11}$/.test(item.videoId) ||
              typeof item.lengthSeconds !== 'number' ||
              item.lengthSeconds < MIN_FULL_TRACK_DURATION_SEC ||
              (item.lengthSeconds > MAX_FULL_TRACK_DURATION_SEC &&
                (opts?.expectedDurationSec || 0) <= MAX_FULL_TRACK_DURATION_SEC)
            ) {
              return null;
            }
            if (
              !isValidStudioMatch(
                item.title || '',
                item.lengthSeconds,
                requestedTitle,
                opts?.expectedDurationSec,
                opts?.category,
                item.author || '',
                opts?.expectedArtist,
                false,
                allowMv
              )
            ) {
              return null;
            }
            const score = evaluateOfficialArtistAndCover(
              item.title || '',
              item.author || '',
              requestedTitle,
              opts?.expectedArtist,
              opts?.category,
              false,
              allowMv
            );
            if (score < 0) return null;
            return {
              videoId: item.videoId,
              lengthSec: Math.round(item.lengthSeconds),
              title: (item.title || '').trim(),
              author: (item.author || '').trim(),
              score,
            };
          })
          .filter(
            (
              x
            ): x is {
              videoId: string;
              lengthSec: number;
              title: string;
              author: string;
              score: number;
            } => Boolean(x)
          )
          .sort((a, b) => b.score - a.score);

      let ranked = pickBest(false);
      if (ranked.length === 0) ranked = pickBest(true);

      if (ranked[0]?.videoId) {
        targetVideoId = ranked[0].videoId;
        lengthSec = ranked[0].lengthSec;
        matchedTitle = ranked[0].title;
        matchedArtist = ranked[0].author;
      }
    }

    if (!targetVideoId) {
      throw new Error(`No studio Invidious hit on ${instance}`);
    }

    const proxied140 = `${instance}/latest_version?id=${encodeURIComponent(
      targetVideoId
    )}&itag=140&local=true`;
    const proxied18 = `${instance}/latest_version?id=${encodeURIComponent(
      targetVideoId
    )}&itag=18&local=true`;

    const skipPromise = fetchSponsorBlockSegments(targetVideoId).catch(() => []);
    const candidates = [proxied140, proxied18];

    const stream = buildResolvedStream(
      candidates,
      'invidious',
      lengthSec >= MIN_FULL_TRACK_DURATION_SEC ? lengthSec : undefined,
      { 'User-Agent': WEB_USER_AGENT },
      undefined,
      [],
      {
        resolvedTitle: matchedTitle,
        resolvedArtist: matchedArtist,
        formatMode: getCanonicalFormatMode(matchedTitle, matchedArtist, opts?.category),
      }
    );
    void skipPromise.then((segs) => {
      if (segs.length > 0) stream.skipSegments = segs;
    });
    return stream;
  } catch (err) {
    throw err instanceof Error ? err : new Error(String(err));
  }
}

async function resolveFromInvidiousProxiedPool(
  query: string,
  preferredVideoId?: string,
  opts?: ResolveAudioOptions
): Promise<ResolvedAudioStream | null> {
  try {
    const instances = await Promise.race([
      getHealthyInvidiousInstances(opts?.signal),
      new Promise<string[]>((resolve) =>
        setTimeout(() => resolve(INVIDIOUS_PROXIED_INSTANCES), 900)
      ),
    ]);
    const poolIds = instances.map((url) => `inv:${url}`);
    if (opts?.bypassCircuitBreaker || poolIds.every((id) => isProviderCircuitOpen(id))) {
      poolIds.forEach((id) => providerCircuitState.delete(id.toLowerCase()));
    }
    const ordered = rankProvidersByEwma(
      instances.map((url) => ({ id: `inv:${url}`, url }))
    ).slice(0, 4);
    return await Promise.any(
      ordered.map(async (item) => {
        const startedAt = Date.now();
        try {
          const res = await resolveFromSingleInvidiousProxied(
            item.url,
            query,
            preferredVideoId,
            opts
          );
          recordProviderLatency(item.id, Date.now() - startedAt);
          recordProviderSuccess(item.id);
          return res;
        } catch (err) {
          if (!isAbortLikeError(err, opts?.signal)) {
            recordProviderFailure(item.id, Date.now(), opts?.signal);
          }
          throw err;
        }
      })
    );
  } catch {
    return null;
  }
}

/**
 * Full-Track Source 3:
 * YouTube IOS HLS Manifest (`hlsManifestUrl` bypasses poToken & n-throttle) + itag=18 MP4.
 */
function extractInnerTubeText(field: unknown): string {
  if (!field || typeof field !== 'object') return '';
  const rec = field as { simpleText?: string; runs?: Array<{ text?: string }> };
  if (typeof rec.simpleText === 'string') return rec.simpleText;
  if (Array.isArray(rec.runs)) {
    return rec.runs.map((r) => r?.text || '').join('');
  }
  return '';
}

function extractVideoIdsFromInnerTubeSearch(
  payload: unknown,
  requestedTitle: string,
  requestedArtist?: string,
  expectedDurationSec?: number | null,
  category?: string,
  limit = 6,
  allowOfficialMvFallback = false
): string[] {
  const candidates: Array<{ videoId: string; score: number }> = [];
  const seen = new Set<string>();
  const visited = new Set<unknown>();

  const inspectRenderer = (renderer: Record<string, unknown> | undefined) => {
    if (!renderer || typeof renderer.videoId !== 'string') return;
    const vid = renderer.videoId.trim();
    if (!/^[a-zA-Z0-9_-]{11}$/.test(vid) || seen.has(vid)) return;

    const candTitle =
      extractInnerTubeText(renderer.title) || extractInnerTubeText(renderer.headline);
    const channelName =
      extractInnerTubeText(renderer.ownerText) ||
      extractInnerTubeText(renderer.shortBylineText) ||
      extractInnerTubeText(renderer.longBylineText) ||
      (typeof renderer.ownerChannelName === 'string' ? renderer.ownerChannelName : '');
    const parsedLen = parseClockLengthSeconds(extractInnerTubeText(renderer.lengthText));

    if (
      !isValidStudioMatch(
        candTitle,
        parsedLen,
        requestedTitle,
        expectedDurationSec,
        category,
        channelName,
        requestedArtist,
        false,
        allowOfficialMvFallback
      )
    ) {
      return;
    }

    const score = evaluateOfficialArtistAndCover(
      candTitle,
      channelName,
      requestedTitle,
      requestedArtist,
      category,
      false,
      allowOfficialMvFallback
    );
    if (score >= 0) {
      seen.add(vid);
      candidates.push({ videoId: vid, score });
    }
  };

  const walk = (node: unknown) => {
    if (!node || typeof node !== 'object' || candidates.length >= 24) return;
    if (visited.has(node)) return;
    visited.add(node);

    if (Array.isArray(node)) {
      for (const item of node) {
        walk(item);
        if (candidates.length >= 24) break;
      }
      return;
    }

    const inspectMusicItemRenderer = (renderer: Record<string, unknown> | undefined) => {
      if (!renderer) return;
      const playlistItemData = renderer.playlistItemData as { videoId?: string } | undefined;
      const flexColumns = Array.isArray(renderer.flexColumns)
        ? (renderer.flexColumns as Array<{
            musicResponsiveListItemFlexColumnRenderer?: {
              text?: {
                runs?: Array<{
                  text?: string;
                  navigationEndpoint?: { watchEndpoint?: { videoId?: string } };
                }>;
              };
            };
          }>)
        : [];
      const firstRunNavVid =
        flexColumns[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs?.[0]?.navigationEndpoint
          ?.watchEndpoint?.videoId;
      const vid = (playlistItemData?.videoId || firstRunNavVid || '').trim();
      if (!/^[a-zA-Z0-9_-]{11}$/.test(vid) || seen.has(vid)) return;

      const candTitle = extractInnerTubeText(
        flexColumns[0]?.musicResponsiveListItemFlexColumnRenderer?.text
      );
      const subText = extractInnerTubeText(
        flexColumns[1]?.musicResponsiveListItemFlexColumnRenderer?.text
      );
      const thirdText = extractInnerTubeText(
        flexColumns[2]?.musicResponsiveListItemFlexColumnRenderer?.text
      );
      const subParts = `${subText} • ${thirdText}`
        .split('•')
        .map((s) => s.trim())
        .filter(Boolean);
      const filteredChannelParts = subParts.filter(
        (p) =>
          !/^(song|lagu|video|single|ep|album|artist|artis)$/i.test(p) &&
          !/^\d{1,2}:\d{2}(?::\d{2})?$/.test(p)
      );
      const channelName = filteredChannelParts.slice(0, 2).join(' ') || subParts[0] || subText;
      const durPart = subParts.find((p) => /^\d{1,2}:\d{2}(?::\d{2})?$/.test(p));
      const parsedLen = parseClockLengthSeconds(durPart);

      if (
        !isValidStudioMatch(
          candTitle,
          parsedLen,
          requestedTitle,
          expectedDurationSec,
          category,
          channelName,
          requestedArtist
        )
      ) {
        return;
      }

      const score = evaluateOfficialArtistAndCover(
        candTitle,
        channelName,
        requestedTitle,
        requestedArtist,
        category
      );
      if (score >= 0) {
        seen.add(vid);
        candidates.push({ videoId: vid, score: score + 10 });
      }
    };

    const record = node as Record<string, unknown>;
    inspectRenderer(record.videoRenderer as Record<string, unknown> | undefined);
    inspectRenderer(record.compactVideoRenderer as Record<string, unknown> | undefined);
    inspectRenderer(record.videoWithContextRenderer as Record<string, unknown> | undefined);
    inspectMusicItemRenderer(
      record.musicResponsiveListItemRenderer as Record<string, unknown> | undefined
    );

    for (const val of Object.values(record)) {
      if (val && typeof val === 'object') {
        walk(val);
        if (candidates.length >= 24) break;
      }
    }
  };

  walk(payload);
  return candidates
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((c) => c.videoId);
}

interface InnerTubeFormat {
  itag?: number;
  url?: string;
  mimeType?: string;
  bitrate?: number;
  approxDurationMs?: string | number;
  signatureCipher?: string;
  cipher?: string;
}

interface InnerTubePlayerResponse {
  playabilityStatus?: {
    status?: string;
  };
  videoDetails?: {
    title?: string;
    author?: string;
    lengthSeconds?: string;
    videoId?: string;
  };
  streamingData?: {
    hlsManifestUrl?: string;
    adaptiveFormats?: InnerTubeFormat[];
    formats?: InnerTubeFormat[];
  };
}

type InnerTubeClientMode = 'IOS' | 'ANDROID_VR' | 'TVHTML5_SIMPLY_EMBEDDED_PLAYER';

function extractMuxedOrAudioUrlsFromPlayer(
  data: InnerTubePlayerResponse | null,
  clientMode: InnerTubeClientMode,
  requestedTitle: string,
  requestedArtist?: string,
  expectedDurationSec?: number | null,
  category?: string
): {
  urls: string[];
  durationSec?: number;
  videoTitle?: string;
  videoAuthor?: string;
} | null {
  if (!data?.streamingData) return null;
  if (data.playabilityStatus?.status && data.playabilityStatus.status !== 'OK') {
    return null;
  }

  const videoDurSec = Number(data.videoDetails?.lengthSeconds);
  const hasVideoDur = Number.isFinite(videoDurSec) && videoDurSec > 0;
  const videoTitle = data.videoDetails?.title || '';
  const videoAuthor = data.videoDetails?.author || '';

  const allowMvPass2 =
    !isValidStudioMatch(
      videoTitle,
      hasVideoDur ? videoDurSec : undefined,
      requestedTitle,
      expectedDurationSec,
      category,
      videoAuthor,
      requestedArtist,
      false,
      false
    ) &&
    isValidStudioMatch(
      videoTitle,
      hasVideoDur ? videoDurSec : undefined,
      requestedTitle,
      expectedDurationSec,
      category,
      videoAuthor,
      requestedArtist,
      false,
      true
    );

  if (
    !allowMvPass2 &&
    !isValidStudioMatch(
      videoTitle,
      hasVideoDur ? videoDurSec : undefined,
      requestedTitle,
      expectedDurationSec,
      category,
      videoAuthor,
      requestedArtist,
      false,
      false
    )
  ) {
    return null;
  }
  if (hasVideoDur && videoDurSec < MIN_FULL_TRACK_DURATION_SEC) {
    return null;
  }

  const formats = Array.isArray(data.streamingData.formats) ? data.streamingData.formats : [];
  const adaptive = Array.isArray(data.streamingData.adaptiveFormats)
    ? data.streamingData.adaptiveFormats
    : [];

  const isFullTrackFormat = (fmt: InnerTubeFormat): boolean => {
    const approxMs = Number(fmt.approxDurationMs);
    if (Number.isFinite(approxMs) && approxMs > 0) {
      return (
        approxMs >= MIN_FULL_TRACK_DURATION_MS &&
        (approxMs <= MAX_FULL_TRACK_DURATION_MS ||
          (expectedDurationSec || 0) > MAX_FULL_TRACK_DURATION_SEC) &&
        isValidStudioMatch(
          videoTitle,
          Math.round(approxMs / 1000),
          requestedTitle,
          expectedDurationSec,
          category,
          videoAuthor,
          requestedArtist,
          false,
          allowMvPass2
        )
      );
    }
    return hasVideoDur ? videoDurSec >= MIN_FULL_TRACK_DURATION_SEC : false;
  };

  const validMuxed = formats
    .filter((f) => {
      if (!f || typeof f.url !== 'string' || !f.url.startsWith('http')) return false;
      if (f.signatureCipher || f.cipher) return false;
      const mime = (f.mimeType || '').toLowerCase();
      const isMuxed18 =
        f.itag === 18 ||
        (mime.startsWith('video/mp4') && /[?&]itag=18(?:&|$)/i.test(f.url));
      if (!isMuxed18) return false;
      if (!isAudibleStreamCandidate(f.mimeType, f.url)) return false;
      return isFullTrackFormat(f);
    })
    .sort((a, b) =>
      a.itag === 18 ? -1 : b.itag === 18 ? 1 : (b.bitrate || 0) - (a.bitrate || 0)
    );

  const preferFastLowData = !isConfirmedFastWifi();
  const validAdaptiveAudio = adaptive
    .filter((f) => {
      if (!f || typeof f.url !== 'string' || !f.url.startsWith('http')) return false;
      if (f.signatureCipher || f.cipher) return false;
      const mime = (f.mimeType || '').toLowerCase();
      if (mime.startsWith('video/')) return false;
      const isAudioTarget =
        mime.startsWith('audio/') ||
        f.itag === 140 ||
        f.itag === 139 ||
        f.itag === 251 ||
        f.itag === 250 ||
        f.itag === 249;
      if (!isAudioTarget) return false;
      if (!isAudibleStreamCandidate(f.mimeType, f.url)) return false;
      if (f.itag !== 139 && isLowBitrateAudioFormat(f.url, f.bitrate, f.itag)) return false;
      return isFullTrackFormat(f);
    })
    .sort((a, b) => {
      const rank = (fmt: InnerTubeFormat): number => {
        const mime = (fmt.mimeType || '').toLowerCase();
        if (preferFastLowData) {
          if (fmt.itag === 140) return 112;
          if (fmt.itag === 139) return 110;
          if (mime.startsWith('audio/mp4') || mime.includes('mp4a')) return 104;
          if (mime.includes('audio/mpeg') || mime.includes('mp3')) return 96;
          if (fmt.itag === 250) return 80;
          if (fmt.itag === 249) return 76;
          if (fmt.itag === 251) return 72;
          if (mime.startsWith('audio/webm') || mime.includes('opus')) return 65;
          return 30;
        }
        if (fmt.itag === 140) return 115;
        if (mime.startsWith('audio/mp4') || mime.includes('mp4a')) return 106;
        if (mime.includes('audio/mpeg') || mime.includes('mp3')) return 98;
        if (fmt.itag === 139) return 88;
        if (fmt.itag === 251) return 80;
        if (fmt.itag === 250) return 74;
        if (mime.startsWith('audio/webm') || mime.includes('opus')) return 65;
        return 30;
      };
      const diff = rank(b) - rank(a);
      if (diff !== 0) return diff;
      return preferFastLowData
        ? (a.bitrate || 0) - (b.bitrate || 0)
        : (b.bitrate || 0) - (a.bitrate || 0);
    });

  const urls: string[] = [];
  const hlsUrl = (data.streamingData.hlsManifestUrl || '').trim();
  const hlsAllowed =
    hlsUrl &&
    /^https?:\/\//i.test(hlsUrl) &&
    isAudibleStreamCandidate('application/vnd.apple.mpegurl', hlsUrl) &&
    hasVideoDur &&
    videoDurSec >= MIN_FULL_TRACK_DURATION_SEC;

  for (const f of [...validAdaptiveAudio, ...validMuxed]) {
    if (f.url && !urls.includes(f.url)) {
      urls.push(f.url);
    }
  }
  if (hlsAllowed && !urls.includes(hlsUrl)) {
    urls.push(hlsUrl);
  }

  if (urls.length === 0) return null;

  const firstFmt = validAdaptiveAudio[0] || validMuxed[0];
  const approxFromFirst = Number(firstFmt?.approxDurationMs);
  const durationSec = hasVideoDur
    ? Math.round(videoDurSec)
    : Number.isFinite(approxFromFirst) && approxFromFirst >= MIN_FULL_TRACK_DURATION_MS
    ? Math.round(approxFromFirst / 1000)
    : undefined;

  return { urls, durationSec, videoTitle, videoAuthor };
}

async function queryInnerTubePlayerClient(
  videoId: string,
  clientMode: InnerTubeClientMode,
  opts?: ResolveAudioOptions,
  queryFallback = '',
  visitorData?: string
): Promise<ResolvedAudioStream> {
  const context: Record<string, unknown> =
    clientMode === 'ANDROID_VR'
      ? { client: { ...ANDROID_VR_CLIENT, ...(visitorData ? { visitorData } : {}) } }
      : clientMode === 'TVHTML5_SIMPLY_EMBEDDED_PLAYER'
      ? {
          client: { ...TV_EMBEDDED_CLIENT, ...(visitorData ? { visitorData } : {}) },
          thirdParty: { embedUrl: 'https://www.youtube.com/' },
        }
      : { client: { ...IOS_CLIENT, ...(visitorData ? { visitorData } : {}) } };

  const apiHeaders: Record<string, string> =
    clientMode === 'ANDROID_VR'
      ? {
          'User-Agent': ANDROID_VR_USER_AGENT,
          'X-YouTube-Client-Name': '28',
          'X-YouTube-Client-Version': ANDROID_VR_CLIENT.clientVersion,
          'Content-Type': 'application/json',
          ...(visitorData ? { 'X-Goog-Visitor-Id': visitorData } : {}),
        }
      : clientMode === 'TVHTML5_SIMPLY_EMBEDDED_PLAYER'
      ? {
          'User-Agent': TV_EMBEDDED_USER_AGENT,
          'X-YouTube-Client-Name': '85',
          'X-YouTube-Client-Version': TV_EMBEDDED_CLIENT.clientVersion,
          'Content-Type': 'application/json',
          ...(visitorData ? { 'X-Goog-Visitor-Id': visitorData } : {}),
        }
      : {
          'User-Agent': IOS_USER_AGENT,
          'X-YouTube-Client-Name': '5',
          'X-YouTube-Client-Version': IOS_CLIENT.clientVersion,
          'Content-Type': 'application/json',
          ...(visitorData ? { 'X-Goog-Visitor-Id': visitorData } : {}),
        };

  const streamUserAgent =
    clientMode === 'ANDROID_VR'
      ? ANDROID_VR_USER_AGENT
      : clientMode === 'TVHTML5_SIMPLY_EMBEDDED_PLAYER'
      ? TV_EMBEDDED_USER_AGENT
      : IOS_USER_AGENT;
  const streamHeaders: Record<string, string> = {
    'User-Agent': streamUserAgent,
    Referer: 'https://www.youtube.com/',
  };

  const skipPromise = fetchSponsorBlockSegments(videoId).catch(() => []);
  const playerData = await httpPostJson<InnerTubePlayerResponse>(
    'https://www.youtube.com/youtubei/v1/player?prettyPrint=false',
    {
      context,
      videoId,
      contentCheckOk: true,
      racyCheckOk: true,
    },
    apiHeaders,
    YOUTUBE_PLAYER_TIMEOUT_MS,
    opts?.signal
  );

  const extracted = extractMuxedOrAudioUrlsFromPlayer(
    playerData,
    clientMode,
    opts?.expectedTitle || queryFallback,
    opts?.expectedArtist,
    opts?.expectedDurationSec,
    opts?.category
  );
  if (!extracted || extracted.urls.length === 0) {
    throw new Error(`InnerTube ${clientMode} returned no studio full-track stream`);
  }

  const stream = buildResolvedStream(
    extracted.urls.slice(0, 5),
    'youtube_innertube',
    extracted.durationSec,
    streamHeaders,
    undefined,
    [],
    {
      resolvedTitle: extracted.videoTitle || '',
      resolvedArtist: extracted.videoAuthor || '',
      formatMode: getCanonicalFormatMode(
        extracted.videoTitle || '',
        extracted.videoAuthor || '',
        opts?.category
      ),
    }
  );
  void skipPromise.then((segs) => {
    if (segs.length > 0) stream.skipSegments = segs;
  });
  return stream;
}

async function resolveVideoIdViaInnerTubeClients(
  videoId: string,
  opts?: ResolveAudioOptions,
  queryFallback = '',
  visitorData?: string
): Promise<ResolvedAudioStream> {
  const orderedClients = rankProvidersByEwma<{ id: InnerTubeClientMode }>([
    { id: 'IOS' },
    { id: 'ANDROID_VR' },
    { id: 'TVHTML5_SIMPLY_EMBEDDED_PLAYER' },
  ]);
  return await Promise.any(
    orderedClients.map((entry) => {
      const t0 = Date.now();
      return queryInnerTubePlayerClient(videoId, entry.id, opts, queryFallback, visitorData).then(
        (res) => {
          recordProviderLatency(`it:${entry.id.toLowerCase()}`, Date.now() - t0);
          return res;
        }
      );
    })
  );
}

async function searchYouTubeInnerTubeVideoIds(
  query: string,
  opts?: ResolveAudioOptions
): Promise<{ videoIds: string[]; visitorData?: string }> {
  const intent = detectTrackVersionIntent(
    opts?.expectedTitle || query,
    opts?.expectedArtist,
    opts?.category
  );
  const searchQuery =
    intent.isDjOrRemix || intent.isSpedOrSlowed || intent.isAcousticOrLive || /official audio/i.test(query)
      ? query
      : `${query} official audio`;
  const requestedTitle = opts?.expectedTitle || query;

  const runSearchClient = async (
    client: Record<string, unknown>,
    headers: Record<string, string>,
    endpoint = 'https://www.youtube.com/youtubei/v1/search?prettyPrint=false',
    useCleanQuery = false
  ): Promise<{ videoIds: string[]; visitorData?: string }> => {
    const payload = await httpPostJson<{
      responseContext?: { visitorData?: string };
      [k: string]: unknown;
    }>(
      endpoint,
      {
        context: { client },
        query: useCleanQuery ? query : searchQuery,
      },
      headers,
      YOUTUBE_SEARCH_TIMEOUT_MS,
      opts?.signal
    );
    if (!payload) throw new Error('Empty InnerTube search payload');
    let videoIds = extractVideoIdsFromInnerTubeSearch(
      payload,
      requestedTitle,
      opts?.expectedArtist,
      opts?.expectedDurationSec,
      opts?.category,
      6,
      false
    );
    if (videoIds.length === 0) {
      videoIds = extractVideoIdsFromInnerTubeSearch(
        payload,
        requestedTitle,
        opts?.expectedArtist,
        opts?.expectedDurationSec,
        opts?.category,
        6,
        true
      );
    }
    if (videoIds.length === 0) throw new Error('No matching studio videoIds');
    const visitorData =
      typeof payload.responseContext?.visitorData === 'string'
        ? payload.responseContext.visitorData
        : undefined;
    return { videoIds, visitorData };
  };

  try {
    return await Promise.any([
      runSearchClient(
        { ...WEB_REMIX_CLIENT },
        {
          'User-Agent': WEB_REMIX_USER_AGENT,
          'X-YouTube-Client-Name': '67',
          'X-YouTube-Client-Version': WEB_REMIX_CLIENT.clientVersion,
          'Origin': 'https://music.youtube.com',
          'Referer': 'https://music.youtube.com/',
          'Content-Type': 'application/json',
        },
        'https://music.youtube.com/youtubei/v1/search?prettyPrint=false',
        true
      ),
      runSearchClient(
        { ...ANDROID_VR_CLIENT },
        {
          'User-Agent': ANDROID_VR_USER_AGENT,
          'X-YouTube-Client-Name': '28',
          'X-YouTube-Client-Version': ANDROID_VR_CLIENT.clientVersion,
          'Content-Type': 'application/json',
        }
      ),
      runSearchClient(
        { ...WEB_CLIENT },
        {
          'User-Agent': WEB_USER_AGENT,
          'X-YouTube-Client-Name': '1',
          'X-YouTube-Client-Version': WEB_CLIENT.clientVersion,
          'Content-Type': 'application/json',
        }
      ),
      runSearchClient(
        { ...IOS_CLIENT },
        {
          'User-Agent': IOS_USER_AGENT,
          'X-YouTube-Client-Name': '5',
          'X-YouTube-Client-Version': IOS_CLIENT.clientVersion,
          'Content-Type': 'application/json',
        }
      ),
    ]);
  } catch {
    return { videoIds: [] };
  }
}

async function resolveFromYouTubeInnerTube(
  query: string,
  preferredVideoId?: string,
  opts?: ResolveAudioOptions
): Promise<ResolvedAudioStream | null> {
  try {
    const cleanPreferred =
      preferredVideoId && /^[a-zA-Z0-9_-]{11}$/.test(preferredVideoId.trim())
        ? preferredVideoId.trim()
        : '';

    const runSearchRace = async (): Promise<ResolvedAudioStream | null> => {
      const { videoIds, visitorData } = await searchYouTubeInnerTubeVideoIds(query, opts);
      if (videoIds.length === 0) return null;
      const topIds = videoIds.filter((vid) => vid !== cleanPreferred).slice(0, 3);
      if (topIds.length === 0) return null;
      return await Promise.any(
        topIds.map((vid) => resolveVideoIdViaInnerTubeClients(vid, opts, query, visitorData))
      );
    };

    if (cleanPreferred) {
      return await Promise.any([
        resolveVideoIdViaInnerTubeClients(cleanPreferred, opts, query),
        runSearchRace().then((res) => {
          if (!res) throw new Error('InnerTube search returned null');
          return res;
        }),
      ]).catch(() => null);
    }

    return await runSearchRace().catch(() => null);
  } catch {
    return null;
  }
}

/**
 * Full-Track Source:
 * SoundCloud Public v2 API (progressive MP3 OR hls .m3u8 full track).
 */
function readCachedSoundCloudClientId(): string | null {
  if (memScClientId && memScClientId.expiresAt > Date.now()) {
    return memScClientId.id;
  }
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(SC_CLIENT_ID_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { id?: string; expiresAt?: number };
    if (parsed?.id && typeof parsed.expiresAt === 'number' && parsed.expiresAt > Date.now()) {
      memScClientId = { id: parsed.id, expiresAt: parsed.expiresAt };
      return parsed.id;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function writeCachedSoundCloudClientId(id: string): void {
  const expiresAt = Date.now() + SC_CLIENT_ID_TTL_MS;
  memScClientId = { id, expiresAt };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(SC_CLIENT_ID_STORAGE_KEY, JSON.stringify(memScClientId));
    }
  } catch {
    // ignore storage errors
  }
}

function clearCachedSoundCloudClientId(): void {
  memScClientId = null;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(SC_CLIENT_ID_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

async function resolveSoundCloudClientId(signal?: AbortSignal, forceRefresh = false): Promise<string | null> {
  try {
    if (forceRefresh) {
      clearCachedSoundCloudClientId();
    } else {
      const cached = readCachedSoundCloudClientId();
      if (cached) return cached;
    }

    const reqTimeout = getAdaptiveHttpTimeoutMs();
    const html = await httpGetText('https://soundcloud.com', reqTimeout, {}, signal);
    if (!html) return null;
    const scriptMatches = Array.from(
      html.matchAll(/https:\/\/a-v2\.sndcdn\.com\/assets\/[^"'\s>]+\.js/g)
    )
      .map((m) => m[0])
      .reverse()
      .slice(0, 6);

    for (let i = 0; i < scriptMatches.length; i += 3) {
      if (signal?.aborted) return null;
      const batch = scriptMatches.slice(i, i + 3);
      try {
        const foundId = await Promise.any(
          batch.map(async (scriptUrl) => {
            const js = await httpGetText(scriptUrl, reqTimeout, {}, signal);
            if (!js) throw new Error('Empty SoundCloud bundle');
            const match = js.match(/client_id\s*[:=]\s*["']([a-zA-Z0-9]{24,40})["']/);
            if (!match?.[1]) throw new Error('No client_id in bundle');
            return match[1];
          })
        );
        if (foundId) {
          writeCachedSoundCloudClientId(foundId);
          return foundId;
        }
      } catch {
        // try next batch
      }
    }
  } catch {
    // ignore
  }
  return null;
}

async function resolveFromSoundCloud(
  query: string,
  opts?: ResolveAudioOptions
): Promise<ResolvedAudioStream | null> {
  try {
    let activeClientId = await resolveSoundCloudClientId(opts?.signal);
    if (!activeClientId || opts?.signal?.aborted) return null;

    const requestedTitle = opts?.expectedTitle || query;
    const searchTerm = buildPrimarySearchQuery(opts?.expectedTitle, opts?.expectedArtist, query);
    const scHeaders = {
      'User-Agent': WEB_USER_AGENT,
      Referer: 'https://soundcloud.com/',
    };

    type ScSearchPayload = {
      collection?: Array<{
        title?: string;
        duration?: number;
        policy?: string;
        genre?: string;
        playback_count?: number;
        publisher_metadata?: { artist?: string };
        user?: { username?: string; verified?: boolean };
        media?: {
          transcodings?: Array<{
            url?: string;
            snipped?: boolean;
            format?: { protocol?: string; mime_type?: string };
          }>;
        };
      }>;
    };

    let searchRes = await httpGetJson<ScSearchPayload>(
      `https://api-v2.soundcloud.com/search/tracks?q=${encodeURIComponent(
        searchTerm
      )}&client_id=${encodeURIComponent(activeClientId)}&limit=25`,
      PATH_STEP_TIMEOUT_MS,
      scHeaders,
      opts?.signal
    );

    // If cached client_id was rotated (401/403 returns null), refresh client_id once and retry
    if (!searchRes && !opts?.signal?.aborted) {
      const refreshedClientId = await resolveSoundCloudClientId(opts?.signal, true);
      if (refreshedClientId && refreshedClientId !== activeClientId) {
        activeClientId = refreshedClientId;
        searchRes = await httpGetJson<ScSearchPayload>(
          `https://api-v2.soundcloud.com/search/tracks?q=${encodeURIComponent(
            searchTerm
          )}&client_id=${encodeURIComponent(activeClientId)}&limit=25`,
          PATH_STEP_TIMEOUT_MS,
          scHeaders,
          opts?.signal
        );
      }
    }
    const clientId = activeClientId;

    const items = Array.isArray(searchRes?.collection) ? searchRes.collection : [];
    const queryTokens = normalizeQueryTokens(searchTerm);
    const normSc = (s: string) =>
      s
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    const expectedArtistGroups = (opts?.expectedArtist || '')
      .split(/,|&|\/|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b|\bx\b/i)
      .map((p) => normSc(p))
      .filter((p) => p.length >= 2 && p !== 'various artists' && p !== 'unknown artist');
    const artistMatchesSc = (cand: string): boolean => {
      const c = normSc(cand);
      if (!c) return false;
      if (expectedArtistGroups.length === 0) return true;
      const cCompact = c.replace(/\s+/g, '');
      const cTokens = new Set(c.split(' ').filter(Boolean));
      return expectedArtistGroups.some((grp) => {
        const grpCompact = grp.replace(/\s+/g, '');
        const grpTokens = grp.split(' ').filter(Boolean);
        return (
          c.includes(grp) ||
          (grpCompact.length >= 4 && cCompact.includes(grpCompact)) ||
          (grpTokens.length > 0 && grpTokens.every((t) => cTokens.has(t)))
        );
      });
    };
    const scRejectRe =
      /\b(karaoke|instrumental|minus\s*one|no\s*vocals|cover|covered|remake|remix|rmx|flip|edit|bootleg|revision|mashup|sped\s*up|speed\s*up|slowed|slow\s*down|reverb|nightcore|8d|parody|tribute|pop\s*punk|punk|rock|metal|reggae|ska|koplo|dangdut|acoustic|akustik|live|tiktok|tik\s*tok|amapiano|circuit|afro\s*house|hardstyle|techno|dub|rocksteady|medley|1\s*hour|full\s*album|jazzy|lofi|lo\s*fi|pitched|chipmunk|male\s*ver|female\s*ver|response|balasan|answer|download|freakout|anthem|dj\s+remix|jedag\s+jedug|version\s+by|sung\s+by|piano\s+ver|guitar\s+ver|violin\s+ver|drum\s+cover)\b/i;
    const scQueryWantsVariant = scRejectRe.test(`${requestedTitle} ${opts?.expectedArtist || ''}`);
    const scParenByRe = /(?:\(|\[)[^)\]]*\bby\s+([^)\]]+)(?:\)|\])/i;

    const buildScoredCandidates = (allowCommunity: boolean, maxDurDiffSec: number) =>
      items
        .map((item) => {
          const durMs = Number(item.duration || 0);
          const durSec = Math.round(durMs / 1000);
          const channelName = item.user?.username || '';
          const pubArtist = (item.publisher_metadata?.artist || '').trim();
          const genre = (item.genre || '').trim();
          const combinedArtist = [pubArtist, channelName].filter(Boolean).join(' ');
          const titleStr = (item.title || '').trim();
          const meta = `${titleStr} ${combinedArtist}`.toLowerCase();
          const rejectedByVariant =
            !scQueryWantsVariant &&
            scRejectRe.test(`${titleStr} ${channelName} ${pubArtist} ${genre}`);
          const byMatch = titleStr.match(scParenByRe);
          const rejectedByParenCredit = Boolean(
            byMatch?.[1] && expectedArtistGroups.length > 0 && !artistMatchesSc(byMatch[1])
          );
          const rejectedByPublisher = Boolean(
            !allowCommunity &&
              pubArtist &&
              expectedArtistGroups.length > 0 &&
              !artistMatchesSc(pubArtist)
          );
          const uploaderMatches = expectedArtistGroups.length > 0 && artistMatchesSc(channelName);
          const pubMatches = Boolean(
            pubArtist && expectedArtistGroups.length > 0 && artistMatchesSc(pubArtist)
          );
          const artistInTitle =
            expectedArtistGroups.length > 0 && artistMatchesSc(titleStr);
          const isOfficialIdentity =
            expectedArtistGroups.length === 0 ||
            pubMatches ||
            (Boolean(item.user?.verified) && uploaderMatches);
          const isCommunityMatch =
            allowCommunity && (uploaderMatches || artistInTitle);
          const rejectedByUnverified = !isOfficialIdentity && !isCommunityMatch;
          const expectedDur =
            typeof opts?.expectedDurationSec === 'number' && opts.expectedDurationSec >= 60
              ? Math.round(opts.expectedDurationSec)
              : 0;
          const rejectedByDur = expectedDur >= 60 && Math.abs(durSec - expectedDur) > maxDurDiffSec;
          let matchedTokens = 0;
          for (const tok of queryTokens) {
            if (meta.includes(tok)) matchedTokens += 1;
          }
          const officialScore = evaluateOfficialArtistAndCover(
            titleStr,
            combinedArtist,
            requestedTitle,
            opts?.expectedArtist,
            opts?.category,
            true,
            false
          );
          const hasSupportedStream = Boolean(
            item.media?.transcodings?.some((t) => {
              if (!t?.url || t.snipped) return false;
              const proto = (t.format?.protocol || '').toLowerCase();
              const mime = (t.format?.mime_type || '').toLowerCase();
              const u = t.url.toLowerCase();
              if (u.includes('/preview') || u.includes('snip')) return false;
              if (proto === 'progressive' && mime.includes('audio/mpeg')) return true;
              if (proto === 'hls' && (mime.includes('audio/mp4') || mime.includes('audio/mpeg'))) {
                return true;
              }
              return false;
            })
          );
          const hasProgressive = Boolean(
            item.media?.transcodings?.some(
              (t) =>
                t?.url &&
                !t.snipped &&
                t.format?.protocol === 'progressive' &&
                (t.format?.mime_type || '').toLowerCase().includes('audio/mpeg') &&
                !t.url.toLowerCase().includes('/preview') &&
                !t.url.toLowerCase().includes('snip') &&
                !t.url.toLowerCase().includes('hls')
            )
          );
          const durBonus =
            expectedDur >= 60 && durSec >= MIN_FULL_TRACK_DURATION_SEC
              ? Math.max(0, 20 - Math.abs(durSec - expectedDur) * 3)
              : 0;
          const officialTierBonus = isOfficialIdentity ? 40 : 0;
          const pubBonus = pubMatches ? 24 : 0;
          const verifiedBonus = item.user?.verified ? 14 : 0;
          const popularityBonus =
            typeof item.playback_count === 'number' && item.playback_count > 1000
              ? Math.min(10, Math.log10(item.playback_count))
              : 0;
          return {
            item,
            durMs,
            durSec,
            hasSupportedStream,
            hasProgressive,
            rejectedByVariant,
            rejectedByParenCredit,
            rejectedByPublisher,
            rejectedByUnverified,
            rejectedByDur,
            matchedTokens,
            officialScore,
            score:
              officialScore +
              matchedTokens * 10 +
              (hasProgressive ? 25 : 0) +
              officialTierBonus +
              pubBonus +
              verifiedBonus +
              durBonus +
              popularityBonus,
          };
        })
        .filter(
          (c) =>
            c.hasSupportedStream &&
            !c.rejectedByVariant &&
            !c.rejectedByParenCredit &&
            !c.rejectedByPublisher &&
            !c.rejectedByUnverified &&
            !c.rejectedByDur &&
            c.item.policy !== 'SNIP' &&
            c.durMs >= MIN_FULL_TRACK_DURATION_MS &&
            c.officialScore >= 0 &&
            c.durSec >= MIN_FULL_TRACK_DURATION_SEC &&
            verifyResolvedTrackIdentity(
              {
                trackId: opts?.trackId,
                expectedTitle: requestedTitle,
                expectedArtist: opts?.expectedArtist,
                expectedDurationSec: opts?.expectedDurationSec,
                category: opts?.category,
                formatMode: opts?.formatMode,
              },
              {
                title: c.item.title || '',
                artist: (c.item.publisher_metadata?.artist || c.item.user?.username || '').trim(),
                durationSec: c.durSec,
                formatMode: getCanonicalFormatMode(
                  c.item.title || '',
                  c.item.user?.username || '',
                  opts?.category
                ),
              },
              {
                allowOfficialMvFallback: false,
                requireCandidateMeta: true,
                allowArtistInTitleFallback: allowCommunity,
              }
            )
        )
        .sort((a, b) => b.score - a.score);

    let candidates = buildScoredCandidates(false, 5);
    if (candidates.length === 0) {
      candidates = buildScoredCandidates(false, 8);
    }
    if (candidates.length === 0) {
      candidates = buildScoredCandidates(true, 4);
    }

    const collectedProgressiveUrls: string[] = [];
    let bestCand: (typeof candidates)[number] | null = null;

    for (const cand of candidates.slice(0, 4)) {
      if (opts?.signal?.aborted) break;
      const transcodings = Array.isArray(cand.item.media?.transcodings)
        ? cand.item.media.transcodings
        : [];
      const seenTrans = new Set<string>();
      const uniqueSupportedTranscodings = transcodings
        .filter((t) => {
          if (!t?.url || t.snipped === true || seenTrans.has(t.url)) return false;
          const proto = (t.format?.protocol || '').toLowerCase();
          const mimeLower = (t.format?.mime_type || '').toLowerCase();
          const isProg = proto === 'progressive' && mimeLower.includes('audio/mpeg');
          const isHlsAudio =
            proto === 'hls' && (mimeLower.includes('audio/mp4') || mimeLower.includes('audio/mpeg'));
          if (!isProg && !isHlsAudio) return false;
          const tUrlLower = t.url.toLowerCase();
          if (tUrlLower.includes('/preview') || tUrlLower.includes('snip')) {
            return false;
          }
          seenTrans.add(t.url);
          return true;
        })
        .sort((a, b) => {
          const ap = (a.format?.protocol || '').toLowerCase() === 'progressive' ? 1 : 0;
          const bp = (b.format?.protocol || '').toLowerCase() === 'progressive' ? 1 : 0;
          if (ap !== bp) return bp - ap;
          const am = (a.format?.mime_type || '').toLowerCase().includes('audio/mp4') ? 1 : 0;
          const bm = (b.format?.mime_type || '').toLowerCase().includes('audio/mp4') ? 1 : 0;
          return bm - am;
        });

      for (const transcoding of uniqueSupportedTranscodings.slice(0, 2)) {
        if (!transcoding?.url || opts?.signal?.aborted) continue;
        const sep = transcoding.url.includes('?') ? '&' : '?';
        const resolved = await httpGetJson<{ url?: string }>(
          `${transcoding.url}${sep}client_id=${encodeURIComponent(clientId)}`,
          getAdaptiveHttpTimeoutMs(),
          scHeaders,
          opts?.signal
        );
        const streamUrl = (resolved?.url || '').trim();
        const streamLower = streamUrl.toLowerCase();
        if (
          !streamUrl.startsWith('https://') ||
          streamLower.includes('api-v2.soundcloud.com/media/') ||
          (streamLower.includes('/media/') && streamLower.includes('soundcloud.com')) ||
          streamLower.includes('/preview/') ||
          streamLower.includes('preview-media.sndcdn.com') ||
          streamLower.includes('cf-preview-media.sndcdn.com') ||
          streamLower.includes('snip') ||
          !isAudibleStreamCandidate(transcoding.format?.mime_type, streamUrl)
        ) {
          continue;
        }
        if (!collectedProgressiveUrls.includes(streamUrl)) {
          collectedProgressiveUrls.push(streamUrl);
          if (!bestCand) bestCand = cand;
        }
        if (collectedProgressiveUrls.length >= 3) break;
      }
      if (collectedProgressiveUrls.length >= 3) break;
    }

    if (collectedProgressiveUrls.length > 0 && bestCand) {
      return buildResolvedStream(
        collectedProgressiveUrls,
        'soundcloud',
        bestCand.durSec,
        scHeaders,
        undefined,
        undefined,
        {
          resolvedTitle: (bestCand.item.title || '').trim(),
          resolvedArtist: (bestCand.item.user?.username || '').trim(),
          formatMode: getCanonicalFormatMode(
            bestCand.item.title || '',
            bestCand.item.user?.username || '',
            opts?.category
          ),
        }
      );
    }

    return null;
  } catch {
    return null;
  }
}

/**
 * Full-Track Source:
 * Audius Open Audio API (direct HTTPS MP3 full track, no API key, Android MediaPlayer friendly).
 */
async function resolveFromAudius(
  query: string,
  opts?: ResolveAudioOptions
): Promise<ResolvedAudioStream | null> {
  try {
    const requestedTitle = (opts?.expectedTitle || query || '').trim();
    const expectedArtist = (opts?.expectedArtist || '').trim();
    const searchTerm = buildPrimarySearchQuery(opts?.expectedTitle, opts?.expectedArtist, query);
    if (!searchTerm || opts?.signal?.aborted) return null;

    const audiusHeaders = {
      'User-Agent': WEB_USER_AGENT,
      Accept: 'application/json',
    };
    type AudiusTrack = {
      id?: string;
      title?: string;
      duration?: number;
      is_streamable?: boolean;
      genre?: string;
      play_count?: number;
      user?: { name?: string; handle?: string; is_verified?: boolean };
    };
    const data = await httpGetJson<{ data?: AudiusTrack[] }>(
      `https://api.audius.co/v1/tracks/search?query=${encodeURIComponent(
        searchTerm
      )}&app_name=soundway`,
      PATH_STEP_TIMEOUT_MS,
      audiusHeaders,
      opts?.signal
    );
    const items = Array.isArray(data?.data) ? data.data : [];
    if (items.length === 0) return null;

    const norm = (s: string) =>
      s
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    const expectedTitleNorm = norm(requestedTitle);
    const expectedTitleTokens = expectedTitleNorm.split(' ').filter((t) => t.length >= 2);
    const expectedArtistGroups = expectedArtist
      .split(/,|&|\/|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b|\bx\b/i)
      .map((p) => norm(p))
      .filter((p) => p.length >= 2 && p !== 'various artists' && p !== 'unknown artist');
    const variantRejectRe =
      /\b(karaoke|instrumental|minus\s*one|no\s*vocals|cover|covered|remake|remix|rmx|flip|edit|bootleg|mashup|sped\s*up|speed\s*up|slowed|reverb|nightcore|8d|parody|tribute|koplo|dangdut|acoustic|akustik|live|lofi|lo\s*fi|piano\s*ver|guitar\s*ver|violin\s*ver|bachata|techno|hardstyle|jedag\s+jedug)\b/i;
    const queryWantsVariant = variantRejectRe.test(`${requestedTitle} ${expectedArtist}`);
    const expectedDur =
      typeof opts?.expectedDurationSec === 'number' && opts.expectedDurationSec >= 60
        ? Math.round(opts.expectedDurationSec)
        : 0;

    const pickCandidates = (maxDurDiffSec: number) =>
      items
        .map((item) => {
          const id = (item.id || '').trim();
          const titleStr = (item.title || '').trim();
          const artistStr = (item.user?.name || item.user?.handle || '').trim();
          const durSec = Math.round(Number(item.duration || 0));
          if (!id || !titleStr || item.is_streamable === false) return null;
          if (durSec < MIN_FULL_TRACK_DURATION_SEC || durSec > MAX_FULL_TRACK_DURATION_SEC) {
            return null;
          }
          if (expectedDur >= 60 && Math.abs(durSec - expectedDur) > maxDurDiffSec) {
            return null;
          }
          if (!queryWantsVariant && variantRejectRe.test(`${titleStr} ${artistStr}`)) {
            return null;
          }
          const titleNorm = norm(titleStr);
          const combinedNorm = norm(`${titleStr} ${artistStr}`);
          const titleHitCount = expectedTitleTokens.filter((t) => titleNorm.includes(t)).length;
          if (
            expectedTitleTokens.length > 0 &&
            titleHitCount < Math.max(1, Math.ceil(expectedTitleTokens.length * 0.7))
          ) {
            return null;
          }
          const artistMatched =
            expectedArtistGroups.length === 0 ||
            expectedArtistGroups.some((grp) => {
              const tokens = grp.split(' ').filter(Boolean);
              return (
                combinedNorm.includes(grp) ||
                (tokens.length > 0 && tokens.every((t) => combinedNorm.includes(t)))
              );
            });
          if (!artistMatched) return null;
          const durBonus = expectedDur >= 60 ? Math.max(0, 20 - Math.abs(durSec - expectedDur) * 3) : 0;
          const exactTitleBonus = titleNorm.includes(expectedTitleNorm) ? 20 : 0;
          const verifiedBonus = item.user?.is_verified ? 10 : 0;
          return {
            id,
            title: titleStr,
            artist: artistStr,
            durSec,
            score: exactTitleBonus + titleHitCount * 10 + durBonus + verifiedBonus,
          };
        })
        .filter((x): x is { id: string; title: string; artist: string; durSec: number; score: number } => Boolean(x))
        .sort((a, b) => b.score - a.score);

    let candidates = pickCandidates(5);
    if (candidates.length === 0) {
      candidates = pickCandidates(10);
    }
    if (candidates.length === 0) return null;

    const streamHeaders = {
      'User-Agent': WEB_USER_AGENT,
    };
    for (const cand of candidates.slice(0, 3)) {
      if (opts?.signal?.aborted) return null;
      const streamUrl = `https://api.audius.co/v1/tracks/${encodeURIComponent(cand.id)}/stream?app_name=soundway`;
      const reachable = await verifyStreamReachable(streamUrl, streamHeaders);
      if (reachable) {
        return buildResolvedStream(
          [streamUrl],
          'audius',
          cand.durSec,
          streamHeaders,
          undefined,
          undefined,
          {
            resolvedTitle: cand.title,
            resolvedArtist: cand.artist,
            formatMode: getCanonicalFormatMode(cand.title, cand.artist, opts?.category),
          }
        );
      }
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Full-Track Source:
 * Piped Open Proxy Pool (75s..480s).
 */
function extractVideoIdFromPipedUrl(rawUrl?: string): string | null {
  if (!rawUrl) return null;
  const match = rawUrl.match(/(?:v=|\/)([a-zA-Z0-9_-]{11})(?:[&?#]|$)/);
  return match?.[1] || null;
}

async function resolveFromSinglePipedInstance(
  baseUrl: string,
  query: string,
  preferredVideoId?: string,
  opts?: ResolveAudioOptions
): Promise<ResolvedAudioStream> {
  try {
    const requestedTitle = opts?.expectedTitle || query;
    let targetVideoId =
      preferredVideoId && /^[a-zA-Z0-9_-]{11}$/.test(preferredVideoId.trim())
        ? preferredVideoId.trim()
        : null;

    if (!targetVideoId) {
      const searchData = await httpGetJson<{
        items?: Array<{ url?: string; title?: string; uploaderName?: string; duration?: number }>;
      }>(
        `${baseUrl}/search?q=${encodeURIComponent(query)}&filter=music_songs`,
        PATH_STEP_TIMEOUT_MS,
        {},
        opts?.signal
      );
      const items = Array.isArray(searchData?.items) ? searchData.items : [];
      const ranked = items
        .map((item) => {
          const vid = extractVideoIdFromPipedUrl(item.url);
          if (!vid || typeof item.duration !== 'number') return null;
          if (
            !isValidStudioMatch(
              item.title || '',
              item.duration,
              requestedTitle,
              opts?.expectedDurationSec,
              opts?.category,
              item.uploaderName || '',
              opts?.expectedArtist
            )
          ) {
            return null;
          }
          const score = evaluateOfficialArtistAndCover(
            item.title || '',
            item.uploaderName || '',
            requestedTitle,
            opts?.expectedArtist,
            opts?.category
          );
          if (score < 0) return null;
          return { vid, score };
        })
        .filter((x): x is { vid: string; score: number } => Boolean(x))
        .sort((a, b) => b.score - a.score);
      targetVideoId = ranked[0]?.vid || null;
    }

    if (!targetVideoId) {
      throw new Error(`No studio Piped hit on ${baseUrl}`);
    }

    const skipPromise = fetchSponsorBlockSegments(targetVideoId).catch(() => []);
    const streamData = await httpGetJson<{
      title?: string;
      uploader?: string;
      duration?: number;
      audioStreams?: Array<{ url?: string; mimeType?: string; bitrate?: number; videoOnly?: boolean }>;
    }>(
      `${baseUrl}/streams/${encodeURIComponent(targetVideoId)}`,
      PATH_STEP_TIMEOUT_MS,
      {},
      opts?.signal
    );

    const durationSec = Number(streamData?.duration || 0);
    if (
      !Number.isFinite(durationSec) ||
      !isValidStudioMatch(
        streamData?.title || '',
        durationSec,
        requestedTitle,
        opts?.expectedDurationSec,
        opts?.category,
        streamData?.uploader || '',
        opts?.expectedArtist
      )
    ) {
      throw new Error(`Piped stream failed studio & official artist check on ${baseUrl}`);
    }

    const audioStreams = Array.isArray(streamData?.audioStreams)
      ? streamData.audioStreams
          .filter(
            (s) =>
              s &&
              typeof s.url === 'string' &&
              s.url.startsWith('http') &&
              isAudibleStreamCandidate(s.mimeType, s.url, s.videoOnly) &&
              Boolean(s.mimeType && s.mimeType.toLowerCase().startsWith('audio/')) &&
              !isLowBitrateAudioFormat(s.url, s.bitrate)
          )
          .sort((a, b) => {
            const rankMime = (mime?: string, url?: string, bitrate?: number): number => {
              const sig = `${mime || ''} ${url || ''}`.toLowerCase();
              const bps = bitrate ? (bitrate <= 1000 ? bitrate * 1000 : bitrate) : 0;
              if (sig.includes('audio/mp4') || sig.includes('mp4a') || sig.includes('itag=140')) {
                return meteredNetworkMode ? (bps > 0 && bps <= 145_000 ? 6 : 5) : 5;
              }
              if (sig.includes('audio/mpeg') || sig.includes('mp3')) return 4.5;
              if (meteredNetworkMode) {
                if (sig.includes('itag=250') || (bps >= 60_000 && bps <= 90_000)) return 4;
                if (sig.includes('itag=249')) return 3.5;
                if (sig.includes('audio/webm') || sig.includes('opus') || sig.includes('itag=251')) return 3;
                return 1;
              }
              if (sig.includes('audio/webm') || sig.includes('opus') || sig.includes('itag=251')) return 3;
              if (sig.includes('itag=250')) return 2.5;
              return 1;
            };
            const diff = rankMime(b.mimeType, b.url, b.bitrate) - rankMime(a.mimeType, a.url, a.bitrate);
            if (diff !== 0) return diff;
            return meteredNetworkMode
              ? (a.bitrate || 0) - (b.bitrate || 0)
              : (b.bitrate || 0) - (a.bitrate || 0);
          })
      : [];

    if (audioStreams.length === 0) {
      throw new Error(`No Piped audioStreams on ${baseUrl}`);
    }

    const headers = { 'User-Agent': WEB_USER_AGENT };
    const urls = audioStreams.map((s) => s.url as string).slice(0, 3);

    const stream = buildResolvedStream(
      urls,
      'piped',
      Math.round(durationSec),
      headers,
      undefined,
      [],
      {
        resolvedTitle: (streamData?.title || '').trim(),
        resolvedArtist: (streamData?.uploader || '').trim(),
        formatMode: getCanonicalFormatMode(
          streamData?.title || '',
          streamData?.uploader || '',
          opts?.category
        ),
      }
    );
    void skipPromise.then((segs) => {
      if (segs.length > 0) stream.skipSegments = segs;
    });
    return stream;
  } catch (err) {
    throw err instanceof Error ? err : new Error(String(err));
  }
}

async function resolveFromPipedPool(
  query: string,
  preferredVideoId?: string,
  opts?: ResolveAudioOptions
): Promise<ResolvedAudioStream | null> {
  try {
    const pipedIds = PIPED_INSTANCES.map((url) => `piped:${url}`);
    if (opts?.bypassCircuitBreaker || pipedIds.every((id) => isProviderCircuitOpen(id))) {
      pipedIds.forEach((id) => providerCircuitState.delete(id.toLowerCase()));
    }
    const ordered = rankProvidersByEwma(
      PIPED_INSTANCES.map((url) => ({ id: `piped:${url}`, url }))
    );
    return await Promise.any(
      ordered.map(async (item) => {
        const startedAt = Date.now();
        try {
          const res = await resolveFromSinglePipedInstance(
            item.url,
            query,
            preferredVideoId,
            opts
          );
          recordProviderLatency(item.id, Date.now() - startedAt);
          recordProviderSuccess(item.id);
          return res;
        } catch (err) {
          if (!isAbortLikeError(err, opts?.signal)) {
            recordProviderFailure(item.id, Date.now(), opts?.signal);
          }
          throw err;
        }
      })
    );
  } catch {
    return null;
  }
}

/**
 * Full-Track Source:
 * JioSaavn Direct Full-Track API (unencrypted .mp4 / .m4a HTTP 200).
 */
async function resolveFromJioSaavn(
  query: string,
  opts?: ResolveAudioOptions
): Promise<ResolvedAudioStream | null> {
  try {
    const requestedTitle = opts?.expectedTitle || query;
    const searchQuery = buildPrimarySearchQuery(opts?.expectedTitle, opts?.expectedArtist, query);
    if (!searchQuery || opts?.signal?.aborted) return null;

    const cleanJioId = (opts?.jiosaavnId || '').trim();
    const searchEndpoints = [
      `https://saavn.sumit.co/api/search/songs?query=${encodeURIComponent(searchQuery)}&limit=5`,
    ];

    type SaavnSongItem = {
      name?: string;
      title?: string;
      label?: string;
      duration?: number | string;
      artists?: { primary?: Array<{ name?: string }> };
      primaryArtists?: string;
      downloadUrl?: Array<{ quality?: string; url?: string; link?: string }>;
    };
    type SaavnResponse = {
      data?: SaavnSongItem[] | { results?: SaavnSongItem[] };
      results?: SaavnSongItem[];
    };

    const saavnSpamLabelRe =
      /\b(karaoke|cover|tribute|piano|lullaby|nightcore|sped\s*up|slowed|8d|lofi|lo[\s-]?fi|ringtone|instrumental|made\s+famous|glowave|soundalike)\b/i;

    const parseSaavnBest = (payload: SaavnResponse | null): ResolvedAudioStream | null => {
      if (!payload) return null;
      const list = Array.isArray(payload.data)
        ? payload.data
        : Array.isArray(payload.data?.results)
        ? payload.data.results
        : Array.isArray(payload.results)
        ? payload.results
        : [];
      const localEntries: Array<{ urls: string[]; durSec: number; score: number; title: string; artist: string }> = [];
      for (const item of list) {
        const songName = (item.name || item.title || '').trim();
        const labelName = (item.label || '').trim();
        const artistName =
          item.artists?.primary?.map((a) => a.name).filter(Boolean).join(', ') ||
          item.primaryArtists ||
          '';
        const durSec = Math.round(Number(item.duration || 0));
        if (!songName || durSec < MIN_FULL_TRACK_DURATION_SEC || (durSec > MAX_FULL_TRACK_DURATION_SEC && (opts?.expectedDurationSec || 0) <= MAX_FULL_TRACK_DURATION_SEC)) {
          continue;
        }
        if (
          labelName &&
          saavnSpamLabelRe.test(labelName) &&
          !saavnSpamLabelRe.test(`${requestedTitle} ${opts?.expectedArtist || ''}`)
        ) {
          continue;
        }
        if (
          !isValidStudioMatch(
            songName,
            durSec,
            requestedTitle,
            opts?.expectedDurationSec,
            opts?.category,
            artistName,
            opts?.expectedArtist
          )
        ) {
          continue;
        }
        const officialScore = evaluateOfficialArtistAndCover(
          songName,
          artistName,
          requestedTitle,
          opts?.expectedArtist,
          opts?.category
        );
        if (officialScore < 0) continue;
        const preferFastLowData = !isConfirmedFastWifi();
        const minSaavnKbps = preferFastLowData ? 96 : 128;
        const rankSaavnKbps = (qNum: number): number => {
          if (preferFastLowData) {
            if (qNum === 96) return 420;
            if (qNum === 128) return 320;
            if (qNum === 160) return 260;
            if (qNum === 320) return 100;
            return 200;
          }
          if (qNum === 160) return 360;
          if (qNum === 128) return 280;
          if (qNum === 320) return 220;
          return 150;
        };
        const urls = Array.from(
          new Set(
            (item.downloadUrl || [])
              .map((d) => ({
                url: (d?.url || d?.link || '').trim().replace(/^http:\/\//i, 'https://'),
                qNum: Number((d?.quality || '').replace(/\D+/g, '')) || 0,
              }))
              .filter(
                (d) =>
                  d.url.startsWith('https://') &&
                  (d.qNum === 0 || d.qNum >= minSaavnKbps) &&
                  isAudibleStreamCandidate(undefined, d.url)
              )
              .sort((a, b) => rankSaavnKbps(b.qNum) - rankSaavnKbps(a.qNum))
              .map((d) => d.url)
          )
        ).slice(0, 4);
        if (urls.length > 0) {
          localEntries.push({ urls, durSec, score: officialScore, title: songName, artist: artistName });
        }
      }
      localEntries.sort((a, b) => b.score - a.score);
      const best = localEntries[0];
      if (best && best.urls.length > 0) {
        return buildResolvedStream(best.urls, 'jiosaavn', best.durSec, { 'User-Agent': WEB_USER_AGENT }, undefined, undefined, {
          resolvedTitle: best.title,
          resolvedArtist: best.artist,
          formatMode: getCanonicalFormatMode(best.title, best.artist, opts?.category),
        });
      }
      return null;
    };

    const saavnRacers: Array<Promise<ResolvedAudioStream>> = [];
    const saavnTimeoutMs = getAdaptiveHttpTimeoutMs();
    if (cleanJioId) {
      saavnRacers.push(
        httpGetJson<SaavnResponse>(
          `https://saavn.sumit.co/api/songs/${encodeURIComponent(cleanJioId)}`,
          saavnTimeoutMs,
          {},
          opts?.signal
        ).then((payload) => {
          const w = parseSaavnBest(payload);
          if (!w) throw new Error('Direct JioSaavn ID returned no match');
          return w;
        })
      );
    }
    for (const ep of searchEndpoints) {
      saavnRacers.push(
        httpGetJson<SaavnResponse>(ep, saavnTimeoutMs, {}, opts?.signal).then((payload) => {
          const w = parseSaavnBest(payload);
          if (!w) throw new Error('JioSaavn search returned no match');
          return w;
        })
      );
    }

    const fastestWinner = await Promise.any(saavnRacers).catch(() => null);
    if (fastestWinner) return fastestWinner;
    return null;
  } catch {
    return null;
  }
}

/**
 * Full-Track Source:
 * NetEase Cloud Music Public Search + Outer MP3 Stream (with /404 redirect guard).
 */
async function verifyNetEaseMp3Reachable(
  url: string,
  headers: Record<string, string>
): Promise<boolean> {
  const reqHeaders = {
    Range: 'bytes=0-1024',
    'User-Agent': WEB_USER_AGENT,
    Referer: 'https://music.163.com/',
    ...headers,
  };

  if (isNativeCapacitor() && typeof CapacitorHttp?.get === 'function') {
    try {
      const res = await withTimeout(
        CapacitorHttp.get({
          url,
          headers: reqHeaders,
          connectTimeout: RANGE_VERIFY_TIMEOUT_MS,
          readTimeout: RANGE_VERIFY_TIMEOUT_MS,
        }),
        RANGE_VERIFY_TIMEOUT_MS
      );
      const finalUrl = String((res as { url?: string })?.url || url).toLowerCase();
      if (finalUrl.includes('/404')) return false;
      if (res.status !== 200 && res.status !== 206) return false;
      const ct = getHeaderCaseInsensitive(res.headers as Record<string, string>, 'content-type');
      return isMediaContentType(ct, finalUrl);
    } catch {
      return false;
    }
  }

  if (typeof fetch === 'function') {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), RANGE_VERIFY_TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        method: 'GET',
        headers: filterBrowserSafeHeaders(reqHeaders),
        redirect: 'follow',
        signal: ctrl.signal,
      });
      const finalUrl = (res.url || url).toLowerCase();
      const ct = res.headers.get('content-type') || '';
      try {
        await res.body?.cancel();
      } catch {
        // ignore cancel errors
      }
      if (finalUrl.includes('/404')) return false;
      if (res.status !== 200 && res.status !== 206) return false;
      return isMediaContentType(ct, finalUrl);
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  return false;
}

async function resolveFromNetEase(
  query: string,
  opts?: ResolveAudioOptions
): Promise<ResolvedAudioStream | null> {
  if (opts?.metadataOnly) return null;
  try {
    const requestedTitle = opts?.expectedTitle || query;
    const searchQuery = buildPrimarySearchQuery(opts?.expectedTitle, opts?.expectedArtist, query);
    if (!searchQuery || opts?.signal?.aborted) return null;

    const neHeaders = {
      'User-Agent': WEB_USER_AGENT,
      Referer: 'https://music.163.com/',
      Cookie: 'os=pc',
    };

    type NetEaseSearchResponse = {
      result?: {
        songs?: Array<{
          id?: number;
          name?: string;
          duration?: number;
          artists?: Array<{ name?: string }>;
        }>;
      };
    };

    let data: NetEaseSearchResponse | null = null;
    const searchEndpoint = `https://music.163.com/api/search/get?s=${encodeURIComponent(
      searchQuery
    )}&type=1&limit=8`;
    data = await httpPostJson<NetEaseSearchResponse>(
      searchEndpoint,
      {},
      neHeaders,
      PATH_STEP_TIMEOUT_MS,
      opts?.signal
    );
    if (!Array.isArray(data?.result?.songs)) {
      data = await httpGetJson<NetEaseSearchResponse>(
        `https://music.163.com/api/search/get/web?s=${encodeURIComponent(
          searchQuery
        )}&type=1&limit=8`,
        PATH_STEP_TIMEOUT_MS,
        neHeaders,
        opts?.signal
      );
    }

    const songs = Array.isArray(data?.result?.songs) ? data.result.songs : [];
    const ranked = songs
      .map((song) => {
        const id = Number(song?.id || 0);
        const durMs = Number(song?.duration || 0);
        const durSec = Math.round(durMs / 1000);
        const artistName = (song?.artists || [])
          .map((a) => a?.name)
          .filter(Boolean)
          .join(', ');
        if (!id || durMs < MIN_FULL_TRACK_DURATION_MS || durMs > MAX_FULL_TRACK_DURATION_MS) {
          return null;
        }
        if (
          !isValidStudioMatch(
            song.name || '',
            durSec,
            requestedTitle,
            opts?.expectedDurationSec,
            opts?.category,
            artistName,
            opts?.expectedArtist
          )
        ) {
          return null;
        }
        const score = evaluateOfficialArtistAndCover(
          song.name || '',
          artistName,
          requestedTitle,
          opts?.expectedArtist,
          opts?.category
        );
        if (score < 0) return null;
        return {
          url: `https://music.163.com/song/media/outer/url?id=${id}.mp3`,
          durSec,
          score,
          title: (song.name || '').trim(),
          artist: artistName,
        };
      })
      .filter((x): x is { url: string; durSec: number; score: number; title: string; artist: string } => Boolean(x))
      .sort((a, b) => b.score - a.score);

    const streamHeaders = {
      'User-Agent': WEB_USER_AGENT,
      Referer: 'https://music.163.com/',
    };
    for (const cand of ranked.slice(0, 3)) {
      const ok = await verifyNetEaseMp3Reachable(cand.url, streamHeaders);
      if (ok) {
        return buildResolvedStream([cand.url], 'netease', cand.durSec, streamHeaders, undefined, undefined, {
          resolvedTitle: cand.title,
          resolvedArtist: cand.artist,
          formatMode: getCanonicalFormatMode(cand.title, cand.artist, opts?.category),
        });
      }
    }
    return null;
  } catch {
    return null;
  }
}

const SOURCE_PRIORITY: Record<ResolvedAudioSource, number> = {
  jiosaavn: 1,
  audius: 2,
  soundcloud: 3,
  youtube_innertube: 4,
  piped: 5,
  invidious: 6,
  netease: 7,
};

const PHASE_1_RACE_TIMEOUT_MS = 4500;
const PHASE_2_RACE_TIMEOUT_MS = 4500;
export const PROVIDER_CIRCUIT_COOLDOWN_MS = 45 * 1000;
const PROVIDER_CIRCUIT_FAILURE_THRESHOLD = 3;
const PROVIDER_EWMA_STORAGE_KEY = 'sw_provider_ewma_v1';

const providerCircuitState = new Map<string, { failures: number; openUntilMs: number }>();
const providerEwmaLatencyMs = new Map<string, number>();
let providerEwmaLoaded = false;

function loadProviderEwmaFromStorage(): void {
  if (providerEwmaLoaded) return;
  providerEwmaLoaded = true;
  try {
    if (typeof localStorage === 'undefined') return;
    const raw = localStorage.getItem(PROVIDER_EWMA_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return;
    for (const [k, v] of Object.entries(parsed).slice(0, 48)) {
      if (typeof v === 'number' && Number.isFinite(v) && v >= 20 && v <= 10000) {
        providerEwmaLatencyMs.set(k.toLowerCase(), Math.round(v));
      }
    }
  } catch {
    // ignore storage errors
  }
}

let providerEwmaSaveTimer: ReturnType<typeof setTimeout> | null = null;
function scheduleProviderEwmaSave(): void {
  if (typeof localStorage === 'undefined' || providerEwmaSaveTimer !== null) return;
  providerEwmaSaveTimer = setTimeout(() => {
    providerEwmaSaveTimer = null;
    try {
      const obj: Record<string, number> = {};
      let count = 0;
      for (const [k, v] of providerEwmaLatencyMs.entries()) {
        obj[k] = v;
        count += 1;
        if (count >= 48) break;
      }
      localStorage.setItem(PROVIDER_EWMA_STORAGE_KEY, JSON.stringify(obj));
    } catch {
      // ignore storage errors
    }
  }, 400);
}

export function reloadProviderEwmaFromStorageForTest(): void {
  providerEwmaLatencyMs.clear();
  providerEwmaLoaded = false;
  loadProviderEwmaFromStorage();
}

export function recordProviderLatency(provider: string, durationMs: number): void {
  loadProviderEwmaFromStorage();
  const key = (provider || '').trim().toLowerCase();
  if (!key || !Number.isFinite(durationMs) || durationMs <= 0) return;
  const clamped = Math.max(20, Math.min(10000, durationMs));
  const prev = providerEwmaLatencyMs.get(key);
  const next = prev === undefined ? clamped : Math.round(prev * 0.7 + clamped * 0.3);
  providerEwmaLatencyMs.set(key, next);
  scheduleProviderEwmaSave();
}

export function getProviderEwmaLatencyMs(provider: string): number {
  loadProviderEwmaFromStorage();
  const key = (provider || '').trim().toLowerCase();
  return (key && providerEwmaLatencyMs.get(key)) || 1200;
}

export function rankProvidersByEwma<T extends { id: string }>(items: T[]): T[] {
  loadProviderEwmaFromStorage();
  return [...items].sort((a, b) => {
    const aOpen = isProviderCircuitOpen(a.id) ? 1 : 0;
    const bOpen = isProviderCircuitOpen(b.id) ? 1 : 0;
    if (aOpen !== bOpen) return aOpen - bOpen;
    return getProviderEwmaLatencyMs(a.id) - getProviderEwmaLatencyMs(b.id);
  });
}

export function getOrderedPhase1Providers(
  _languageBucket?: string,
  _isDjOrRemix = false
): Array<'youtube_innertube' | 'audius' | 'soundcloud' | 'jiosaavn'> {
  // Race direct HTTPS MP3 (Audius/JioSaavn) alongside SoundCloud & YouTube Innertube for fast reliable mobile playback.
  return ['youtube_innertube', 'audius', 'soundcloud', 'jiosaavn'];
}

export function isProviderCircuitOpen(provider: string, nowMs = Date.now()): boolean {
  const key = (provider || '').trim().toLowerCase();
  if (!key) return false;
  const entry = providerCircuitState.get(key);
  if (!entry) return false;
  if (entry.openUntilMs > 0 && nowMs < entry.openUntilMs) {
    return true;
  }
  if (entry.openUntilMs > 0 && nowMs >= entry.openUntilMs) {
    providerCircuitState.delete(key);
  }
  return false;
}

export function isAbortLikeError(err: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  if (!err) return false;
  if (typeof DOMException !== 'undefined' && err instanceof DOMException && err.name === 'AbortError') {
    return true;
  }
  if (typeof err === 'object') {
    const rec = err as { name?: unknown; message?: unknown };
    if (rec.name === 'AbortError') return true;
    const msg = typeof rec.message === 'string' ? rec.message.toLowerCase() : '';
    if (
      msg.includes('aborted') ||
      msg.includes('canceled') ||
      msg.includes('cancelled') ||
      msg.includes('superseded')
    ) {
      return true;
    }
  } else if (typeof err === 'string') {
    const msg = err.toLowerCase();
    if (
      msg.includes('aborted') ||
      msg.includes('canceled') ||
      msg.includes('cancelled') ||
      msg.includes('superseded')
    ) {
      return true;
    }
  }
  return false;
}

export function getProviderCircuitState(
  provider: string
): { failures: number; openUntilMs: number } {
  const key = (provider || '').trim().toLowerCase();
  const entry = key ? providerCircuitState.get(key) : undefined;
  return entry ? { failures: entry.failures, openUntilMs: entry.openUntilMs } : { failures: 0, openUntilMs: 0 };
}

export function recordProviderFailure(
  provider: string,
  nowMs = Date.now(),
  callerSignal?: AbortSignal,
  options?: {
    isTimeout?: boolean;
    hardTimeout?: boolean;
    hasHealthyAlternative?: boolean;
  }
): boolean {
  const isInternalTimeout = Boolean(options?.isTimeout || options?.hardTimeout);
  if (!isInternalTimeout && callerSignal?.aborted) return false;
  const key = (provider || '').trim().toLowerCase();
  if (!key) return false;
  const prev = providerCircuitState.get(key);
  const failures = (prev && prev.openUntilMs <= nowMs ? prev.failures : 0) + 1;
  const openUntilMs =
    failures >= PROVIDER_CIRCUIT_FAILURE_THRESHOLD
      ? nowMs + PROVIDER_CIRCUIT_COOLDOWN_MS
      : 0;
  providerCircuitState.set(key, { failures, openUntilMs });
  return openUntilMs > nowMs;
}

export function recordProviderSuccess(provider: string): void {
  const key = (provider || '').trim().toLowerCase();
  if (!key) return;
  providerCircuitState.delete(key);
}

export function resetProviderCircuitBreakers(): void {
  providerCircuitState.clear();
}

export async function resolveAudioStreamMultiSource(
  query: string,
  preferredVideoId?: string,
  options?: ResolveAudioOptions
): Promise<ResolvedAudioStream | null> {
  const enteredHiddenOverride = Boolean(options?.allowWhileHiddenPlayback);
  if (enteredHiddenOverride) hiddenPlaybackResolveDepth += 1;
  try {
    const trimmed = (query || '').trim();
    if (!trimmed || options?.signal?.aborted) return null;
    if (!options?.allowWhileHiddenPlayback && isAppIdlePaused()) return null;

    const resolveStartedAt = Date.now();
    const cacheKey = buildStreamCacheKey(trimmed, preferredVideoId, options);
    const stampIdentity = (
      stream: ResolvedAudioStream,
      cacheHitFlag = false
    ): ResolvedAudioStream => {
      const now = stream.resolvedAt ?? Date.now();
      return {
        ...stream,
        resolvedAt: now,
        fetchedAt: stream.fetchedAt ?? now,
        verifiedAt: stream.verifiedAt ?? now,
        resolveMs: Math.max(0, Date.now() - resolveStartedAt),
        cacheHit: cacheHitFlag,
        ...(options?.trackId ? { resolvedForTrackId: options.trackId } : {}),
        ...(stream.formatMode
          ? { formatMode: stream.formatMode }
          : options?.formatMode
          ? { formatMode: options.formatMode }
          : {}),
      };
    };

    const excludedUrlSet = new Set(
      (options?.excludeUrls || []).map((u) => (u || '').trim()).filter(Boolean)
    );
    const excludedProviderSet = new Set(
      (options?.excludeProviders || []).map((p) => (p || '').trim().toLowerCase()).filter(Boolean)
    );
    const isProviderExcluded = (provider?: string): boolean => {
      const norm = (provider || '').trim().toLowerCase();
      return Boolean(norm && excludedProviderSet.has(norm));
    };
    const filterExcluded = (urls: string[]): string[] =>
      urls.filter((u) => {
        const clean = (u || '').trim();
        if (!clean || excludedUrlSet.has(clean)) return false;
        if (!isAudibleStreamCandidate(undefined, clean)) return false;
        if (isSignedStreamUrlExpired(clean)) return false;
        if (excludedProviderSet.size > 0) {
          const inferred = inferAudioProviderFromUrl(clean);
          if (inferred && excludedProviderSet.has(inferred)) return false;
        }
        return true;
      });

    if (!options?.bypassCache) {
      const failUntil = transientFailureMemo.get(cacheKey);
      if (failUntil && Date.now() < failUntil) {
        return null;
      }
      if (failUntil) transientFailureMemo.delete(cacheKey);
      const cached = readCachedResolvedStream(cacheKey, options?.maxAgeMs);
      if (
        cached &&
        !isProviderExcluded(cached.source) &&
        doesResolvedStreamMatchIdentity(cached, options)
      ) {
        const rawUrls = cached.candidateUrls?.length
          ? cached.candidateUrls
          : [cached.primaryUrl || cached.url, ...(cached.backupUrls || [])];
        const kept = filterExcluded(rawUrls);
        if (kept.length > 0) {
          return stampIdentity(
            kept.length === rawUrls.length
              ? cached
              : {
                  ...cached,
                  primaryUrl: kept[0],
                  url: kept[0],
                  backupUrls: kept.slice(1),
                  candidateUrls: kept,
                  headers: cached.headersByUrl?.[kept[0]] || cached.headers,
                },
            true
          );
        }
      }
    } else {
      transientFailureMemo.delete(cacheKey);
    }

    if (options?.bypassCircuitBreaker) {
      resetProviderCircuitBreakers();
    }

    const dedupKey = cacheKey;
    const bypassInFlight = Boolean(
      options?.bypassCache ||
        options?.bypassCircuitBreaker ||
        options?.skipPrewarm ||
        excludedProviderSet.size > 0
    );

    const existingPromise = !bypassInFlight ? inFlightStreamRequests.get(dedupKey) : undefined;
    if (existingPromise) {
      const shared = await existingPromise.catch(() => null);
      if (options?.signal?.aborted) return null;
      if (
        shared &&
        !isProviderExcluded(shared.source) &&
        doesResolvedStreamMatchIdentity(shared, options)
      ) {
        const rawSharedUrls = shared.candidateUrls?.length
          ? shared.candidateUrls
          : [shared.primaryUrl || shared.url, ...(shared.backupUrls || [])];
        const keptShared = filterExcluded(rawSharedUrls);
        if (keptShared.length > 0) {
          return keptShared.length === rawSharedUrls.length
            ? shared
            : {
                ...shared,
                primaryUrl: keptShared[0],
                url: keptShared[0],
                backupUrls: keptShared.slice(1),
                candidateUrls: keptShared,
                headers: shared.headersByUrl?.[keptShared[0]] || shared.headers,
              };
        }
      }
    }

    const sharedCtrl = new AbortController();
    const callerSignal = options?.signal;
    const onCallerAbortShared = () => sharedCtrl.abort();
    callerSignal?.addEventListener('abort', onCallerAbortShared, { once: true });

    const runSharedResolution = async (): Promise<ResolvedAudioStream | null> => {
      const deadlineAt = Date.now() + RESOLVER_TOTAL_CEILING_MS;

      const requireWinner = async (
        fn: (localSignal: AbortSignal) => Promise<ResolvedAudioStream | null>,
        label: string,
        phaseSignal: AbortSignal,
        peerLabels: string[],
        timeoutMs: number
      ): Promise<ResolvedAudioStream> => {
        if (phaseSignal.aborted || sharedCtrl.signal.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
        if (isProviderCircuitOpen(label)) {
          throw new Error(`${label} circuit open`);
        }
        const hasHealthyAlternative = peerLabels.some(
          (peer) => peer !== label && !isProviderCircuitOpen(peer)
        );
        const providerCtrl = new AbortController();
        const onPhaseAbort = () => providerCtrl.abort();
        phaseSignal.addEventListener('abort', onPhaseAbort, { once: true });
        let timedOut = false;
        const reqStartedAt = Date.now();
        let res: ResolvedAudioStream | null = null;
        try {
          res = await withHardTimeout(
            fn(providerCtrl.signal),
            timeoutMs,
            () => {
              timedOut = true;
              providerCtrl.abort();
            },
            phaseSignal
          );
        } catch (err) {
          const isInternalTimeout = timedOut || isTimeoutError(err);
          if (isInternalTimeout) {
            recordProviderFailure(label, Date.now(), callerSignal, {
              isTimeout: true,
              hardTimeout: timeoutMs >= FAST_TIER_HTTP_TIMEOUT_MS,
              hasHealthyAlternative,
            });
            throw err;
          }
          if (callerSignal?.aborted || isAbortLikeError(err, phaseSignal) || isAbortLikeError(err, sharedCtrl.signal)) {
            throw err;
          }
          recordProviderFailure(label, Date.now(), callerSignal, {
            isTimeout: false,
            hasHealthyAlternative,
          });
          throw err;
        } finally {
          phaseSignal.removeEventListener('abort', onPhaseAbort);
        }
        if (phaseSignal.aborted || sharedCtrl.signal.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
        if (!res) {
          recordProviderFailure(label, Date.now(), callerSignal, {
            isTimeout: false,
            hasHealthyAlternative,
          });
          throw new Error(`${label} returned null`);
        }
        const urls =
          res.candidateUrls && res.candidateUrls.length > 0
            ? res.candidateUrls
            : [res.primaryUrl || res.url, ...(res.backupUrls || [])];
        const cleanUrls = filterExcluded(
          urls.filter((u) => Boolean(u) && isAudibleStreamCandidate(undefined, u))
        );
        if (cleanUrls.length === 0) {
          recordProviderFailure(label, Date.now(), callerSignal, {
            isTimeout: false,
            hasHealthyAlternative,
          });
          throw new Error(`${label} had no audible URLs`);
        }
        if (
          typeof res.durationSec === 'number' &&
          res.durationSec > 0 &&
          res.durationSec < MIN_FULL_TRACK_DURATION_SEC
        ) {
          throw new Error(`${label} stream shorter than ${MIN_FULL_TRACK_DURATION_SEC}s`);
        }
        if (!doesResolvedStreamMatchIdentity(res, options)) {
          throw new Error(`${label} stream failed identity verification`);
        }
        recordProviderLatency(label, Date.now() - reqStartedAt);
        recordProviderSuccess(label);
        return stampIdentity(
          buildResolvedStream(
            cleanUrls,
            res.source,
            res.durationSec,
            res.headersByUrl?.[cleanUrls[0]] || res.headers,
            res.headersByUrl,
            res.skipSegments,
            {
              resolvedTitle: res.resolvedTitle,
              resolvedArtist: res.resolvedArtist,
              formatMode: res.formatMode,
              verifiedAt: res.verifiedAt,
              expireSec: res.expireSec,
              resolvedForTrackId: options?.trackId ?? res.resolvedForTrackId,
            }
          )
        );
      };

      const searchQuery = buildPrimarySearchQuery(
        options?.expectedTitle,
        options?.expectedArtist,
        trimmed
      );

      const intent = detectTrackVersionIntent(
        options?.expectedTitle || searchQuery,
        options?.expectedArtist,
        options?.category
      );

      const phase1Ctrl = new AbortController();
      const onSharedAbortPhase1 = () => phase1Ctrl.abort();
      if (sharedCtrl.signal.aborted) {
        return null;
      }
      sharedCtrl.signal.addEventListener('abort', onSharedAbortPhase1, { once: true });
      const unregisterPhase1 = registerBackgroundAbortController(phase1Ctrl);
      let winner: ResolvedAudioStream | null = null;
      const adaptiveProviderTimeoutMs = getAdaptiveHttpTimeoutMs();
      const phase1BudgetMs = Math.min(adaptiveProviderTimeoutMs, Math.max(500, deadlineAt - Date.now()));
      try {
        const phase1Ids = getOrderedPhase1Providers(options?.languageBucket, intent.isDjOrRemix).filter(
          (id) => !isProviderExcluded(id)
        );
        if (phase1Ids.length > 0) {
          if (options?.bypassCircuitBreaker || phase1Ids.every((id) => isProviderCircuitOpen(id))) {
            phase1Ids.forEach((id) => providerCircuitState.delete(id.toLowerCase()));
          }
          const phase1Racers = phase1Ids.map((id) => {
            if (id === 'youtube_innertube') {
              return requireWinner(
                (sig) => resolveFromYouTubeInnerTube(searchQuery, preferredVideoId, { ...options, signal: sig }),
                'youtube_innertube',
                phase1Ctrl.signal,
                phase1Ids,
                phase1BudgetMs
              );
            }
            if (id === 'audius') {
              return requireWinner(
                (sig) => resolveFromAudius(searchQuery, { ...options, signal: sig }),
                'audius',
                phase1Ctrl.signal,
                phase1Ids,
                phase1BudgetMs
              );
            }
            if (id === 'soundcloud') {
              return requireWinner(
                (sig) => resolveFromSoundCloud(searchQuery, { ...options, signal: sig }),
                'soundcloud',
                phase1Ctrl.signal,
                phase1Ids,
                phase1BudgetMs
              );
            }
            return requireWinner(
              (sig) => resolveFromJioSaavn(searchQuery, { ...options, signal: sig }),
              'jiosaavn',
              phase1Ctrl.signal,
              phase1Ids,
              phase1BudgetMs
            );
          });
          winner = await withHardTimeout(
            Promise.any(phase1Racers),
            phase1BudgetMs,
            undefined,
            phase1Ctrl.signal
          );
        }
      } catch {
        winner = null;
      } finally {
        sharedCtrl.signal.removeEventListener('abort', onSharedAbortPhase1);
        unregisterPhase1();
        phase1Ctrl.abort();
      }

      if (sharedCtrl.signal.aborted) {
        return null;
      }

      if (winner) {
        const stampedWinner = stampIdentity(winner);
        if (doesResolvedStreamMatchIdentity(stampedWinner, options)) {
          writeCachedResolvedStream(cacheKey, stampedWinner);
          return stampedWinner;
        }
      }

      if (!options?.allowWhileHiddenPlayback && isAppIdlePaused()) {
        return null;
      }

      const remainingMs = deadlineAt - Date.now();
      if (remainingMs <= 150) {
        transientFailureMemo.set(cacheKey, Date.now() + TRANSIENT_FAILURE_MEMO_TTL_MS);
        return null;
      }

      const phase2BudgetMs = Math.min(Math.max(PHASE_2_RACE_TIMEOUT_MS, adaptiveProviderTimeoutMs), remainingMs);
      const phase2Ctrl = new AbortController();
      const onSharedAbortPhase2 = () => phase2Ctrl.abort();
      if (sharedCtrl.signal.aborted) {
        return null;
      }
      sharedCtrl.signal.addEventListener('abort', onSharedAbortPhase2, { once: true });
      const unregisterPhase2 = registerBackgroundAbortController(phase2Ctrl);
      const phase2Ids = (['soundcloud', 'netease', 'piped', 'invidious'] as const).filter(
        (id) => !isProviderExcluded(id)
      );
      if (phase2Ids.length === 0) {
        sharedCtrl.signal.removeEventListener('abort', onSharedAbortPhase2);
        unregisterPhase2();
        phase2Ctrl.abort();
        transientFailureMemo.set(cacheKey, Date.now() + TRANSIENT_FAILURE_MEMO_TTL_MS);
        return null;
      }
      if (options?.bypassCircuitBreaker || phase2Ids.every((id) => isProviderCircuitOpen(id))) {
        phase2Ids.forEach((id) => providerCircuitState.delete(id.toLowerCase()));
      }
      const phase2Racers = phase2Ids.map((id) => {
        if (id === 'soundcloud') {
          return requireWinner(
            (sig) => resolveFromSoundCloud(searchQuery, { ...options, signal: sig }),
            'soundcloud',
            phase2Ctrl.signal,
            [...phase2Ids],
            phase2BudgetMs
          );
        }
        if (id === 'netease') {
          return requireWinner(
            (sig) => resolveFromNetEase(searchQuery, { ...options, signal: sig }),
            'netease',
            phase2Ctrl.signal,
            [...phase2Ids],
            phase2BudgetMs
          );
        }
        if (id === 'piped') {
          return requireWinner(
            (sig) => resolveFromPipedPool(searchQuery, preferredVideoId, { ...options, signal: sig }),
            'piped',
            phase2Ctrl.signal,
            [...phase2Ids],
            phase2BudgetMs
          );
        }
        return requireWinner(
          (sig) => resolveFromInvidiousProxiedPool(searchQuery, preferredVideoId, { ...options, signal: sig }),
          'invidious',
          phase2Ctrl.signal,
          [...phase2Ids],
          phase2BudgetMs
        );
      });
      try {
        winner = await withHardTimeout(
          Promise.any(phase2Racers),
          phase2BudgetMs,
          undefined,
          phase2Ctrl.signal
        );
      } catch {
        winner = null;
      } finally {
        sharedCtrl.signal.removeEventListener('abort', onSharedAbortPhase2);
        unregisterPhase2();
        phase2Ctrl.abort();
      }

      if (sharedCtrl.signal.aborted) {
        return null;
      }
      if (!winner) {
        transientFailureMemo.set(cacheKey, Date.now() + TRANSIENT_FAILURE_MEMO_TTL_MS);
        return null;
      }

      const stampedWinner = stampIdentity(winner);
      if (!doesResolvedStreamMatchIdentity(stampedWinner, options)) {
        return null;
      }
      transientFailureMemo.delete(cacheKey);
      writeCachedResolvedStream(cacheKey, stampedWinner);
      return stampedWinner;
    };

    const resolutionPromise: Promise<ResolvedAudioStream | null> = withHardTimeout(
      runSharedResolution(),
      RESOLVER_TOTAL_CEILING_MS,
      () => sharedCtrl.abort(),
      sharedCtrl.signal
    )
      .catch(() => null)
      .finally(() => {
        callerSignal?.removeEventListener('abort', onCallerAbortShared);
        if (inFlightStreamRequests.get(dedupKey) === resolutionPromise) {
          inFlightStreamRequests.delete(dedupKey);
        }
      });
    inFlightStreamRequests.set(dedupKey, resolutionPromise);
    return await resolutionPromise;
  } catch {
    return null;
  } finally {
    if (enteredHiddenOverride) {
      hiddenPlaybackResolveDepth = Math.max(0, hiddenPlaybackResolveDepth - 1);
    }
  }
}

export interface ResolveTrackInput {
  id?: string;
  jiosaavnId?: string;
  title?: string;
  artist?: string;
  source?: string;
  youtubeVideoId?: string;
  officialDuration?: number;
  duration?: number;
  category?: string;
  languageBucket?: string;
  formatMode?: string;
}

export async function resolveAudioStream(
  track: ResolveTrackInput,
  options?: {
    bypassCache?: boolean;
    bypassCircuitBreaker?: boolean;
    skipPrewarm?: boolean;
    excludeUrls?: string[];
    excludeProviders?: string[];
    signal?: AbortSignal;
    metadataOnly?: boolean;
    allowWhileHiddenPlayback?: boolean;
  }
): Promise<ResolvedAudioStream | null>;
export async function resolveAudioStream(
  title: string,
  artist: string,
  preferredVideoId?: string,
  expectedDurationSec?: number | null,
  options?: {
    bypassCache?: boolean;
    bypassCircuitBreaker?: boolean;
    skipPrewarm?: boolean;
    excludeUrls?: string[];
    excludeProviders?: string[];
    signal?: AbortSignal;
    metadataOnly?: boolean;
    allowWhileHiddenPlayback?: boolean;
  }
): Promise<ResolvedAudioStream | null>;
export async function resolveAudioStream(
  titleOrTrack: string | ResolveTrackInput,
  artistOrOptions?:
    | string
    | {
        bypassCache?: boolean;
        bypassCircuitBreaker?: boolean;
        skipPrewarm?: boolean;
        excludeUrls?: string[];
        excludeProviders?: string[];
        signal?: AbortSignal;
        metadataOnly?: boolean;
        allowWhileHiddenPlayback?: boolean;
      },
  preferredVideoId?: string,
  expectedDurationSec?: number | null,
  extraOptions?: {
    bypassCache?: boolean;
    bypassCircuitBreaker?: boolean;
    skipPrewarm?: boolean;
    excludeUrls?: string[];
    excludeProviders?: string[];
    signal?: AbortSignal;
    metadataOnly?: boolean;
    allowWhileHiddenPlayback?: boolean;
  }
): Promise<ResolvedAudioStream | null> {
  try {
    if (typeof titleOrTrack === 'object' && titleOrTrack !== null) {
      const optsObj = typeof artistOrOptions === 'object' ? artistOrOptions : undefined;
      const title = (titleOrTrack.title || '').trim();
      const artist = (titleOrTrack.artist || '').trim();
      const query = buildPrimarySearchQuery(title, artist);
      const dur = titleOrTrack.officialDuration || titleOrTrack.duration || null;
      return await resolveAudioStreamMultiSource(query, titleOrTrack.youtubeVideoId, {
        trackId: titleOrTrack.id,
        ...(titleOrTrack.jiosaavnId ? { jiosaavnId: titleOrTrack.jiosaavnId } : {}),
        ...(titleOrTrack.languageBucket ? { languageBucket: titleOrTrack.languageBucket } : {}),
        expectedTitle: title,
        expectedArtist: artist,
        expectedDurationSec: dur,
        category: titleOrTrack.category,
        formatMode:
          titleOrTrack.formatMode || getCanonicalFormatMode(title, artist, titleOrTrack.category),
        bypassCache: optsObj?.bypassCache,
        bypassCircuitBreaker: optsObj?.bypassCircuitBreaker,
        skipPrewarm: optsObj?.skipPrewarm,
        excludeUrls: optsObj?.excludeUrls,
        excludeProviders: optsObj?.excludeProviders,
        metadataOnly: optsObj?.metadataOnly,
        signal: optsObj?.signal,
        allowWhileHiddenPlayback: optsObj?.allowWhileHiddenPlayback,
      });
    }

    const title = titleOrTrack || '';
    const artist = typeof artistOrOptions === 'string' ? artistOrOptions : '';
    const query = buildPrimarySearchQuery(title, artist);
    return await resolveAudioStreamMultiSource(query, preferredVideoId, {
      expectedTitle: title,
      expectedArtist: artist,
      expectedDurationSec,
      bypassCache: extraOptions?.bypassCache,
      bypassCircuitBreaker: extraOptions?.bypassCircuitBreaker,
      skipPrewarm: extraOptions?.skipPrewarm,
      excludeUrls: extraOptions?.excludeUrls,
      excludeProviders: extraOptions?.excludeProviders,
      signal: extraOptions?.signal,
      allowWhileHiddenPlayback: extraOptions?.allowWhileHiddenPlayback,
    });
  } catch {
    return null;
  }
}

export function isVerifiedFullLengthVocalTrack(track: {
  title?: string;
  artist?: string;
  streamUrl?: string;
  duration?: number;
  officialDuration?: number;
  category?: string;
}): boolean {
  const url = (track.streamUrl || '').trim();
  if (!url || !/^https?:\/\//i.test(url)) return false;
  if (isPreviewAudioHostOrUrl(url)) return false;
  if (!isAudibleStreamCandidate(undefined, url)) return false;

  const durSec = Math.round(track.officialDuration || track.duration || 0);
  if (durSec > 0 && (durSec < MIN_FULL_TRACK_DURATION_SEC || durSec > MAX_FULL_TRACK_DURATION_SEC)) {
    return false;
  }

  if (
    track.title &&
    /\b(karaoke|instrumental|instrumen|minus\s*one|no\s*vocals?|without\s*vocals|off\s*vocal|backing\s*track|tribute\s+to|originally\s+performed\s+by|mashup|medley|1\s*hour|full\s*album|top\s*10)\b/i.test(
      `${track.title} ${track.artist || ''}`
    )
  ) {
    return false;
  }

  if (track.title) {
    const score = evaluateOfficialArtistAndCover(
      track.title,
      track.artist || '',
      track.title,
      track.artist,
      track.category,
      true
    );
    if (score < 0) return false;
  }

  return true;
}

let activePointerWarmController: AbortController | null = null;
let activePointerWarmTrackId = '';

export function cancelWarmTrackStream(): void {
  if (activePointerWarmController) {
    try {
      activePointerWarmController.abort();
    } catch {
      // ignore
    }
    activePointerWarmController = null;
  }
  activePointerWarmTrackId = '';
}

export async function warmTrackStream(
  _track: ResolveTrackInput,
  _externalSignal?: AbortSignal
): Promise<ResolvedAudioStream | null> {
  return null;
}

export async function resolveBackupCandidateUrlsAsync(
  track: ResolveTrackInput,
  primaryUrl: string,
  signal?: AbortSignal
): Promise<string[]> {
  if (!track || !track.title || !primaryUrl || signal?.aborted) return [];
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return [];
  try {
    const query = buildPrimarySearchQuery(track.title, track.artist, track.title);
    const opts: ResolveAudioOptions = {
      trackId: track.id,
      jiosaavnId: track.jiosaavnId,
      languageBucket: track.languageBucket,
      expectedTitle: track.title,
      expectedArtist: track.artist,
      expectedDurationSec: track.officialDuration || track.duration || null,
      category: track.category,
      formatMode: track.formatMode,
      signal,
    };
    const results = await Promise.allSettled([
      resolveFromJioSaavn(query, opts),
      resolveFromSoundCloud(query, opts),
    ]);
    const extras: string[] = [];
    for (const r of results) {
      if (r.status !== 'fulfilled' || !r.value) continue;
      if (!doesResolvedStreamMatchIdentity(r.value, opts)) continue;
      const list = r.value.candidateUrls?.length ? r.value.candidateUrls : [r.value.url];
      for (const u of list) {
        if (
          u &&
          u !== primaryUrl &&
          !extras.includes(u) &&
          isAudibleStreamCandidate(undefined, u) &&
          !isPreviewAudioHostOrUrl(u)
        ) {
          extras.push(u);
        }
        if (extras.length >= 4) return extras;
      }
    }
    return extras;
  } catch {
    return [];
  }
}

export async function prewarmStreamMetadataBatch(
  tracks: ResolveTrackInput[],
  options?: {
    maxTracks?: number;
    concurrency?: number;
    isPlaying?: boolean;
    shouldPause?: () => boolean;
    signal?: AbortSignal;
    onResolved?: (track: ResolveTrackInput, stream: ResolvedAudioStream) => void;
  }
): Promise<number> {
  if (!Array.isArray(tracks) || tracks.length === 0) return 0;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 0;
  if (isDataSaverActive()) return 0;
  if (options?.shouldPause?.()) return 0;
  if (
    typeof document !== 'undefined' &&
    document.hidden &&
    options?.isPlaying === false
  ) {
    return 0;
  }
  const maxTracks = Math.max(1, Math.min(6, Math.floor(options?.maxTracks ?? 6)));
  const concurrency = Math.max(1, Math.min(2, Math.floor(options?.concurrency ?? 2)));
  const queue = tracks.slice(0, maxTracks);
  let cursor = 0;
  let resolvedCount = 0;

  const worker = async () => {
    while (cursor < queue.length) {
      if (options?.signal?.aborted) return;
      if (options?.shouldPause?.()) return;
      if (
        typeof document !== 'undefined' &&
        document.hidden &&
        options?.isPlaying === false
      ) {
        return;
      }
      const idx = cursor;
      cursor += 1;
      const track = queue[idx];
      if (!track || !track.title) continue;
      try {
        const res = await resolveAudioStream(track, {
          signal: options?.signal,
          metadataOnly: true,
          allowWhileHiddenPlayback: options?.isPlaying === true,
        });
        if (res && res.url && !options?.signal?.aborted) {
          resolvedCount += 1;
          options?.onResolved?.(track, res);
        }
      } catch {
        // ignore prewarm failure
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, () => worker()));
  return resolvedCount;
}


