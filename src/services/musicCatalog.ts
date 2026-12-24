import { Capacitor, CapacitorHttp } from '@capacitor/core';
import type { MoodCategory, Track } from '../types/music';
import { STARTER_TRACKS_BY_MOOD } from '../data/starterTracks';
import {
  areTitlesSimilar,
  deduplicateTracks,
  estimateTrackBpm,
  extractMashupTitleParts,
  isMashupOrVariantTitle,
  normalizeItunesTrack,
  normalizePipedTrack,
  normalizeTitle,
  upgradeItunesArtwork,
} from '../utils/musicHelpers';
import {
  buildStudioStreamSearchQueries,
  HARD_MAX_DURATION_DIFF_SEC,
  isStrictVerifiedStreamDuration,
  normalizeMatchText,
  scoreStrictTrackMatch,
  selectStudioAudioCandidates,
} from '../utils/trackMatching';
import {
  getRelatedGenreArtistsAndQueries,
  inferTrackGenreBucket,
  inferTrackRegion,
  inferTrackSubVibe,
  splitCleanArtists,
  type UserTasteProfile,
} from './preferences';
import {
  classifyTrackDNA,
  classifyTrackMusicalProfile,
  detectLanguageRegion,
  extractCoreTitle,
  isHitQualityRadioTrack,
  normalizeArtistKey,
} from './smartQueueService';
import {
  getQualifiedForYouTracks,
  isHomePersonalizationEligible,
  type TasteProfileState,
} from './tasteProfileService';
import {
  buildCanonicalTrackCacheKey,
  getCanonicalFormatMode,
  inferAudioProviderFromUrl,
  isSignedStreamUrlExpired,
  isValidStudioMatch,
  resolveAudioStreamMultiSource,
  verifyResolvedTrackIdentity,
} from './audioResolver';

export type HomeEraId =
  | 'terkini_2026'
  | 'pop_indo'
  | 'barat_populer'
  | 'nostalgia_90_2000'
  | 'dj_remix';

export interface HomeEraOption {
  id: HomeEraId;
  label: string;
  subtitle: string;
}

const CURRENT_YEAR = new Date().getFullYear();

export const HOME_ERA_OPTIONS: HomeEraOption[] = [
  { id: 'terkini_2026', label: `Terkini ${CURRENT_YEAR}`, subtitle: 'Chart rilis terbaru & viral saat ini' },
  { id: 'pop_indo', label: 'Pop Indo Hits', subtitle: 'Bernadya, Tulus, Hindia, Mahalini' },
  { id: 'barat_populer', label: 'Barat Populer', subtitle: 'Ed Sheeran, Coldplay, Bruno Mars, Billie' },
  { id: 'nostalgia_90_2000', label: '90s–2000s Nostalgia', subtitle: 'Sheila On 7, Dewa 19, Simple Plan, Westlife' },
  { id: 'dj_remix', label: 'DJ Remix', subtitle: 'Full bass viral TikTok & klub' },
];

const PIPED_INSTANCES = [
  'https://pipedapi.kavin.rocks',
  'https://api.piped.private.coffee',
  'https://pipedapi.adminforge.de',
];

const INVIDIOUS_INSTANCES = [
  'https://inv.nadeko.net',
  'https://invidious.nerdvpn.de',
  'https://yewtu.be',
];

const PARALLEL_RACE_TIMEOUT_MS = 2200;
const MOBILE_NATIVE_RACE_TIMEOUT_MS = 8500;

export const CLIENT_STREAM_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const STREAM_CACHE_STORAGE_KEY = 'soundway_stream_cache_v4';

const VIDEO_ONLY_ITAG_RE =
  /(?:[?&]itag=)(133|134|135|136|137|138|160|242|243|244|245|246|247|248|271|278|298|299|302|303|308|313|315|394|395|396|397|398|399|400|401|402|571|694|695|696|697|698|699|700|701|702)(?:&|$)/i;

function isNonAudioStreamCandidate(
  mimeOrType?: string,
  url?: string,
  videoOnly?: boolean
): boolean {
  if (videoOnly === true) return true;
  const sig = `${mimeOrType || ''} ${url || ''}`.toLowerCase();
  if (!url) return true;
  if (isPreviewAudioUrl(url)) return true;
  if (VIDEO_ONLY_ITAG_RE.test(url)) return true;
  if (sig.includes('mime=video') && !sig.includes('itag=18') && !sig.includes('mp4a')) {
    return true;
  }
  if (mimeOrType) {
    const m = mimeOrType.toLowerCase().trim();
    if (
      m.startsWith('video/') &&
      !m.includes('mp4a') &&
      !m.includes('aac') &&
      !sig.includes('itag=18')
    ) {
      return true;
    }
  }
  return false;
}

interface CachedStreamEntry {
  streamUrl: string;
  fallbackUrls?: string[];
  streamHeaders?: Record<string, string>;
  streamHeadersByUrl?: Record<string, Record<string, string>>;
  candidateVideoIds?: string[];
  skipSegments?: Array<{ start: number; end: number }>;
  artworkUrl?: string;
  duration?: number;
  officialDuration?: number;
  matchedTitle?: string;
  matchedArtist?: string;
  matchedDurationSec?: number;
  formatMode?: string;
  verifiedAt?: number;
  expiresAt: number;
}
const MAX_STREAM_CACHE = 80;
const streamCache = new Map<string, CachedStreamEntry>();
let streamCacheHydrated = false;

function persistStreamCacheToStorage(): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  try {
    const now = Date.now();
    const entries: Array<[string, CachedStreamEntry]> = [];
    for (const [k, v] of streamCache.entries()) {
      if (v && v.expiresAt > now && v.streamUrl && !isNonAudioStreamCandidate(undefined, v.streamUrl)) {
        entries.push([k, v]);
      }
    }
    localStorage.setItem(STREAM_CACHE_STORAGE_KEY, JSON.stringify(entries.slice(-MAX_STREAM_CACHE)));
  } catch {
    // ignore storage quota errors
  }
}

export function purgeLegacyStreamCaches(): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      if (
        (k.startsWith('soundway_stream_cache') && k !== STREAM_CACHE_STORAGE_KEY) ||
        (k.startsWith('sw_stream_cache') && k !== 'sw_stream_cache_v4') ||
        k.startsWith('soundway_audio_resolver_cache') ||
        k.startsWith('soundclub_stream_cache')
      ) {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      localStorage.removeItem(k);
    }
  } catch {
    // ignore storage access errors
  }
}

function hydrateStreamCacheFromStorage(): void {
  if (streamCacheHydrated) return;
  streamCacheHydrated = true;
  purgeLegacyStreamCaches();
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  try {
    const raw = localStorage.getItem(STREAM_CACHE_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Array<[string, CachedStreamEntry]>;
    if (!Array.isArray(parsed)) return;
    const now = Date.now();
    for (const pair of parsed) {
      if (!Array.isArray(pair) || pair.length !== 2) continue;
      const [key, entry] = pair;
      if (
        typeof key !== 'string' ||
        !entry ||
        typeof entry.streamUrl !== 'string' ||
        !entry.streamUrl ||
        isNonAudioStreamCandidate(undefined, entry.streamUrl) ||
        typeof entry.expiresAt !== 'number' ||
        entry.expiresAt <= now
      ) {
        continue;
      }
      if (typeof entry.duration === 'number' && entry.duration > 0 && entry.duration < 70) {
        continue;
      }
      const cleanFallbacks = Array.isArray(entry.fallbackUrls)
        ? entry.fallbackUrls.filter((u) => Boolean(u) && !isNonAudioStreamCandidate(undefined, u))
        : undefined;
      streamCache.set(key, {
        ...entry,
        ...(cleanFallbacks && cleanFallbacks.length > 0 ? { fallbackUrls: cleanFallbacks } : {}),
      });
    }
  } catch {
    // ignore corrupt cache
  }
}

function setStreamCache(key: string, entry: Omit<CachedStreamEntry, 'expiresAt'> & { expiresAt?: number }): void {
  hydrateStreamCacheFromStorage();
  if (!entry.streamUrl || isNonAudioStreamCandidate(undefined, entry.streamUrl)) return;
  if (streamCache.has(key)) streamCache.delete(key);
  streamCache.set(key, {
    ...entry,
    fallbackUrls: (entry.fallbackUrls || []).filter(
      (u) => Boolean(u) && !isNonAudioStreamCandidate(undefined, u)
    ),
    expiresAt: entry.expiresAt ?? Date.now() + CLIENT_STREAM_CACHE_TTL_MS,
  });
  if (streamCache.size > MAX_STREAM_CACHE) {
    const oldest = streamCache.keys().next().value;
    if (oldest !== undefined) streamCache.delete(oldest);
  }
  persistStreamCacheToStorage();
}

function deleteStreamCacheKey(key: string): void {
  hydrateStreamCacheFromStorage();
  if (streamCache.delete(key)) {
    persistStreamCacheToStorage();
  }
}

export function evictCatalogStreamCacheUrl(
  badUrl: string,
  trackHint?: Pick<Track, 'id' | 'title' | 'artist'> & { mood?: string }
): void {
  hydrateStreamCacheFromStorage();
  const cleanBad = (badUrl || '').trim();
  const hintKey = trackHint ? getTrackCacheKey(trackHint) : '';
  let changed = false;

  for (const [key, entry] of Array.from(streamCache.entries())) {
    const matchesTrack = Boolean(hintKey) && key === hintKey;
    const matchesUrl =
      Boolean(cleanBad) &&
      (entry.streamUrl === cleanBad || (entry.fallbackUrls || []).includes(cleanBad));
    if (!matchesUrl && !(matchesTrack && !cleanBad)) continue;

    changed = true;
    if (!cleanBad) {
      streamCache.delete(key);
      continue;
    }

    const remaining = [entry.streamUrl, ...(entry.fallbackUrls || [])].filter(
      (u) => Boolean(u) && u.trim() !== cleanBad && !isNonAudioStreamCandidate(undefined, u)
    );
    if (remaining.length === 0) {
      streamCache.delete(key);
    } else {
      const nextPrimary = remaining[0];
      const nextHeadersByUrl = entry.streamHeadersByUrl
        ? { ...entry.streamHeadersByUrl }
        : undefined;
      if (nextHeadersByUrl) {
        delete nextHeadersByUrl[cleanBad];
      }
      streamCache.set(key, {
        ...entry,
        streamUrl: nextPrimary,
        fallbackUrls: remaining.slice(1),
        streamHeaders: nextHeadersByUrl?.[nextPrimary] || entry.streamHeaders,
        ...(nextHeadersByUrl ? { streamHeadersByUrl: nextHeadersByUrl } : {}),
      });
    }
  }

  if (changed) {
    persistStreamCacheToStorage();
  }
}

function getValidCachedStreamEntry(
  track: Pick<Track, 'id' | 'title' | 'artist'> & { mood?: string; officialDuration?: number; duration?: number }
): CachedStreamEntry | null {
  hydrateStreamCacheFromStorage();
  const now = Date.now();
  const canonicalKey = getTrackCacheKey(track);
  const entry = streamCache.get(canonicalKey);
  if (!entry) return null;
  if (
    entry.expiresAt <= now ||
    isNonAudioStreamCandidate(undefined, entry.streamUrl) ||
    isSignedStreamUrlExpired(entry.streamUrl)
  ) {
    deleteStreamCacheKey(canonicalKey);
    return null;
  }
  const hasRealMeta = Boolean(entry.matchedTitle || entry.matchedArtist);
  const expectedFmt = getCanonicalFormatMode(track.title, track.artist, track.mood);
  if (
    !verifyResolvedTrackIdentity(
      {
        trackId: track.id,
        expectedTitle: track.title,
        expectedArtist: track.artist,
        expectedDurationSec: track.officialDuration || track.duration || null,
        category: track.mood,
        formatMode: expectedFmt,
      },
      {
        title: entry.matchedTitle,
        artist: entry.matchedArtist,
        durationSec: entry.matchedDurationSec ?? entry.duration,
        formatMode: entry.formatMode,
        url: entry.streamUrl,
      },
      { allowOfficialMvFallback: true, requireCandidateMeta: hasRealMeta }
    )
  ) {
    deleteStreamCacheKey(canonicalKey);
    return null;
  }
  return entry;
}

function getTrackCacheKey(
  track: Pick<Track, 'title' | 'artist'> & { id?: string; mood?: string }
): string {
  return buildCanonicalTrackCacheKey({
    trackId: track.id,
    title: track.title,
    artist: track.artist,
    category: track.mood,
  });
}

export function normalizeTitleDedupeKey(title: string, artist?: string): string {
  return normalizeTitle(title, artist);
}

function extractPrimaryArtistKey(artist: string): string {
  const first = artist
    .split(/,|&|\/|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b|\bx\b/i)[0]
    .trim();
  return normalizeMatchText(first) || normalizeMatchText(artist);
}

function isSimilarToAnyTitle(
  cand: Pick<Track, 'title' | 'artist'>,
  existingEntries: Array<{ title: string; artist: string; key: string }>,
  threshold = 0.8
): boolean {
  const candKey = normalizeTitleDedupeKey(cand.title, cand.artist);
  if (!candKey) return true;
  for (const ex of existingEntries) {
    if (ex.key === candKey) return true;
    if (areTitlesSimilar(ex.title, cand.title, threshold, ex.artist, cand.artist)) {
      return true;
    }
  }
  return false;
}

export function deduplicateTracksByTitle(tracks: Track[]): Track[] {
  const accepted: Array<{ title: string; artist: string; key: string }> = [];
  const out: Track[] = [];
  for (const track of tracks) {
    const key = normalizeTitleDedupeKey(track.title, track.artist);
    if (!key) continue;
    if (isSimilarToAnyTitle(track, accepted, 0.8)) continue;
    accepted.push({ title: track.title, artist: track.artist, key });
    out.push(track);
  }
  return out;
}

const NON_STUDIO_VARIANT_RE =
  /\b(cover|cover by|live|aransemen(?:\s+baru)?|lirik|lyrics?|karaoke|remix|sped up|slowed|reverb|acoustic|akustik|tribute|instrumental|mashup|medley|nightcore)\b/i;

const MASHUP_OR_MEDLEY_TITLE_RE = /(?:\s+x\s+|\b(?:mashup|medley|megamix)\b)/i;

const CJK_SCRIPT_RE = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/;

function hasCjkScript(text: string): boolean {
  return CJK_SCRIPT_RE.test(text);
}

function isPreviewAudioUrl(rawUrl: string): boolean {
  const lower = rawUrl.toLowerCase();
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

function scoreStudioVersionPriority(track: Track): number {
  let score = 0;
  if (track.source === 'itunes' || track.source === 'deezer' || track.source === 'local') {
    score += 60;
  } else {
    score += 10;
  }
  if (!hasCjkScript(track.title) && !hasCjkScript(track.artist)) {
    score += 24;
  }
  if (NON_STUDIO_VARIANT_RE.test(track.title)) {
    score -= 80;
  }
  if (MASHUP_OR_MEDLEY_TITLE_RE.test(track.title)) {
    score -= 120;
  }
  if (/\b(cover|lirik|lyrics|karaoke)\b/i.test(track.artist)) {
    score -= 35;
  }
  if (/\btopic\b/i.test(track.artist) || /\bofficial audio\b/i.test(track.title)) {
    score += 15;
  }
  if (track.artworkUrl && track.artworkUrl.startsWith('https://')) {
    score += 8;
    if (track.artworkUrl.includes('mzstatic.com')) score += 8;
  }
  if (track.listeners && track.listeners > 0) {
    score += Math.min(20, Math.log10(track.listeners + 1) * 3);
  }
  return score;
}

/**
 * Groups tracks by normalized/fuzzy (>80%) song title and keeps only the single
 * best official studio master per title group, preserving order.
 */
export function deduplicateBestStudioByTitle(rankedTracks: Track[]): Track[] {
  const clusters: Array<{
    rep: Track;
    repKey: string;
    best: Track;
    bestScore: number;
    firstIndex: number;
  }> = [];

  rankedTracks.forEach((track, idx) => {
    const key = normalizeTitleDedupeKey(track.title, track.artist);
    if (!key) return;
    const score = scoreStudioVersionPriority(track);

    const existingCluster = clusters.find(
      (c) =>
        c.repKey === key ||
        areTitlesSimilar(c.rep.title, track.title, 0.8, c.rep.artist, track.artist)
    );

    if (!existingCluster) {
      clusters.push({
        rep: track,
        repKey: key,
        best: track,
        bestScore: score,
        firstIndex: idx,
      });
    } else if (score > existingCluster.bestScore) {
      existingCluster.best = track;
      existingCluster.bestScore = score;
    }
  });

  return clusters
    .sort((a, b) => a.firstIndex - b.firstIndex)
    .map((c) => c.best);
}

const RACE_TIMEOUT_MS = 2000;
const inFlightResolutions = new Map<string, Promise<Track>>();

function rankAudioStreamFormat(mimeOrType?: string, url?: string): number {
  const sig = `${mimeOrType || ''} ${url || ''}`.toLowerCase();
  if (
    /[?&]itag=18(?:&|$)/i.test(sig) ||
    sig.includes('mime=video') ||
    sig.startsWith('video/') ||
    sig.includes(' video/')
  ) {
    return 0;
  }
  if (
    sig.includes('audio/mp4') ||
    sig.includes('mp4a') ||
    sig.includes('.m4a') ||
    sig.includes('mime=audio%2fmp4') ||
    /[?&]itag=140(?:&|$)/i.test(sig)
  ) {
    return 4;
  }
  if (
    sig.includes('audio/mpeg') ||
    sig.includes('audio/aac') ||
    sig.includes('.mp3') ||
    sig.includes('.aac')
  ) {
    return 3;
  }
  if (sig.includes('webm') || sig.includes('opus') || /[?&]itag=251(?:&|$)/i.test(sig)) {
    return 2;
  }
  return 1;
}

const LOW_BITRATE_CATALOG_ITAG_RE = /(?:[?&]itag=)(139|249|250|599|600)(?:&|$)/i;

function isLowBitrateCatalogStream(url?: string, bitrateRaw?: number | string): boolean {
  const cleanUrl = (url || '').trim();
  if (cleanUrl && LOW_BITRATE_CATALOG_ITAG_RE.test(cleanUrl)) {
    return true;
  }
  const num = Number(bitrateRaw || 0);
  if (Number.isFinite(num) && num > 0) {
    const bps = num <= 1000 ? num * 1000 : num;
    if (/[?&]itag=(?:140|251)(?:&|$)/i.test(cleanUrl)) {
      return bps < 110_000;
    }
    return bps < 128_000;
  }
  return false;
}

export function toNotificationThumbnailUrl(rawUrl?: string): string {
  const clean = (rawUrl || '').trim();
  if (!clean) return '';
  if (clean.includes('mzstatic.com')) {
    return clean.replace(/\/\d{3,4}x\d{3,4}bb([./?#]|$)/i, '/300x300bb$1');
  }
  return clean;
}

async function raceParallelEndpoints<T>(
  runners: Array<(signal: AbortSignal) => Promise<T>>,
  timeoutMs = PARALLEL_RACE_TIMEOUT_MS,
  externalSignal?: AbortSignal
): Promise<T> {
  const batch = runners.slice(0, 3);
  if (batch.length === 0) {
    throw new Error('No endpoints to race');
  }
  if (externalSignal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  const raceController = new AbortController();
  const timer = setTimeout(() => raceController.abort(), timeoutMs);
  const onExternalAbort = () => raceController.abort();
  externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

  try {
    return await Promise.any(batch.map((run) => run(raceController.signal)));
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onExternalAbort);
    raceController.abort();
  }
}

function createTimeoutAbortSignal(timeoutMs: number, externalSignal?: AbortSignal): AbortSignal {
  const hasNativeTimeout =
    typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function';
  if (!externalSignal) {
    if (hasNativeTimeout) return AbortSignal.timeout(timeoutMs);
    const c = new AbortController();
    setTimeout(() => c.abort(), timeoutMs);
    return c.signal;
  }

  const hasNativeAny =
    typeof AbortSignal !== 'undefined' && typeof AbortSignal.any === 'function';
  if (hasNativeTimeout && hasNativeAny) {
    return AbortSignal.any([externalSignal, AbortSignal.timeout(timeoutMs)]);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = () => {
    clearTimeout(timer);
    controller.abort();
  };
  externalSignal.addEventListener('abort', onAbort, { once: true });
  controller.signal.addEventListener(
    'abort',
    () => {
      clearTimeout(timer);
      externalSignal.removeEventListener('abort', onAbort);
    },
    { once: true }
  );
  return controller.signal;
}

function isNativeCapacitorPlatform(): boolean {
  try {
    return Boolean(Capacitor?.isNativePlatform?.());
  } catch {
    return false;
  }
}

async function fetchWithTimeout(
  url: string,
  timeoutMs = 4500,
  externalSignal?: AbortSignal,
  extraHeaders?: Record<string, string>
): Promise<Response> {
  if (externalSignal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }
  const signal = createTimeoutAbortSignal(timeoutMs, externalSignal);
  return await fetch(url, {
    signal,
    ...(extraHeaders ? { headers: extraHeaders } : {}),
  });
}

async function fetchJsonWithTimeout<T>(
  url: string,
  timeoutMs = 4500,
  externalSignal?: AbortSignal,
  extraHeaders?: Record<string, string>
): Promise<{ ok: boolean; status: number; data: T | null }> {
  if (externalSignal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  if (isNativeCapacitorPlatform() && typeof CapacitorHttp?.get === 'function') {
    try {
      const httpPromise = CapacitorHttp.get({
        url,
        connectTimeout: timeoutMs,
        readTimeout: timeoutMs,
        headers: {
          Accept: 'application/json',
          ...(extraHeaders || {}),
        },
      });

      const res = await new Promise<{ status: number; data: unknown }>((resolve, reject) => {
        let settled = false;
        const onAbort = () => {
          if (settled) return;
          settled = true;
          reject(new DOMException('Aborted', 'AbortError'));
        };
        const timer = setTimeout(() => {
          if (settled) return;
          settled = true;
          reject(new Error('CapacitorHttp timeout'));
        }, timeoutMs + 250);

        externalSignal?.addEventListener('abort', onAbort, { once: true });
        httpPromise.then(
          (r) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            externalSignal?.removeEventListener('abort', onAbort);
            resolve(r);
          },
          (err) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            externalSignal?.removeEventListener('abort', onAbort);
            reject(err);
          }
        );
      });

      let parsed: T | null = null;
      if (typeof res.data === 'string') {
        try {
          parsed = JSON.parse(res.data) as T;
        } catch {
          parsed = null;
        }
      } else if (res.data !== undefined && res.data !== null) {
        parsed = res.data as T;
      }

      if (res.status >= 200 && res.status < 300 && parsed !== null) {
        return {
          ok: true,
          status: res.status,
          data: parsed,
        };
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
      // Fall through to native plugin / fetch fallback
    }

    if (!externalSignal?.aborted && (typeof document === 'undefined' || !document.hidden)) {
      try {
        const { fetchTextViaNativePlugin } = await import('./nativePlaybackBridge');
        const nativeRes = await Promise.race([
          fetchTextViaNativePlugin(url, extraHeaders),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs)),
        ]);
        if (nativeRes && nativeRes.status >= 200 && nativeRes.status < 300 && nativeRes.text) {
          const parsed = JSON.parse(nativeRes.text) as T;
          return { ok: true, status: nativeRes.status, data: parsed };
        }
      } catch {
        // Fall through to standard fetchWithTimeout
      }
    }
  }

  const res = await fetchWithTimeout(url, timeoutMs, externalSignal, extraHeaders);
  if (!res.ok) {
    return { ok: false, status: res.status, data: null };
  }
  const data = (await res.json()) as T;
  return { ok: true, status: res.status, data };
}

async function postJsonWithTimeout<T>(
  url: string,
  body: Record<string, unknown>,
  timeoutMs = 4500,
  externalSignal?: AbortSignal,
  headers: Record<string, string> = {}
): Promise<{ ok: boolean; status: number; data: T | null }> {
  if (externalSignal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  if (isNativeCapacitorPlatform() && typeof CapacitorHttp?.post === 'function') {
    try {
      const httpPromise = CapacitorHttp.post({
        url,
        data: body,
        connectTimeout: timeoutMs,
        readTimeout: timeoutMs,
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          ...headers,
        },
      });
      const res = await new Promise<{ status: number; data: unknown }>((resolve, reject) => {
        let settled = false;
        const onAbort = () => {
          if (settled) return;
          settled = true;
          reject(new DOMException('Aborted', 'AbortError'));
        };
        const timer = setTimeout(() => {
          if (settled) return;
          settled = true;
          reject(new Error('CapacitorHttp post timeout'));
        }, timeoutMs + 250);
        externalSignal?.addEventListener('abort', onAbort, { once: true });
        httpPromise.then(
          (r) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            externalSignal?.removeEventListener('abort', onAbort);
            resolve(r);
          },
          (err) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            externalSignal?.removeEventListener('abort', onAbort);
            reject(err);
          }
        );
      });
      let parsed: T | null = null;
      if (typeof res.data === 'string') {
        try {
          parsed = JSON.parse(res.data) as T;
        } catch {
          parsed = null;
        }
      } else if (res.data !== undefined && res.data !== null) {
        parsed = res.data as T;
      }
      if (res.status >= 200 && res.status < 300 && parsed !== null) {
        return { ok: true, status: res.status, data: parsed };
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
    }
  }

  if (externalSignal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }
  const signal = createTimeoutAbortSignal(timeoutMs, externalSignal);
  const safeHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  for (const [k, v] of Object.entries(headers)) {
    const low = k.toLowerCase();
    if (low === 'user-agent' || low === 'origin' || low === 'referer' || low === 'cookie') {
      continue;
    }
    safeHeaders[k] = v;
  }
  const res = await fetch(url, {
    method: 'POST',
    signal,
    headers: safeHeaders,
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    return { ok: false, status: res.status, data: null };
  }
  const data = (await res.json()) as T;
  return { ok: true, status: res.status, data };
}

function decodeHtmlEntitiesPlain(input: string): string {
  return (input || '')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#039;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitArtistCredits(artist?: string): string[] {
  if (!artist) return [];
  return decodeHtmlEntitiesPlain(artist)
    .split(/\s*(?:,|&|\/|;|\+|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b|\bwith\b|\bx\b)\s*/i)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

function buildArtistCreditFields(artist: string): {
  artist: string;
  primaryArtist?: string;
  featuredArtists?: string[];
} {
  const parts = splitArtistCredits(artist);
  if (parts.length === 0) return { artist };
  return {
    artist,
    primaryArtist: parts[0],
    ...(parts.length > 1 ? { featuredArtists: parts.slice(1) } : {}),
  };
}

function isWebServerOrigin(): boolean {
  if (typeof window === 'undefined') return false;
  if (isNativeCapacitorPlatform()) return false;
  const { protocol, origin } = window.location;
  if (protocol !== 'http:' && protocol !== 'https:') return false;
  if (origin.includes('capacitor://') || origin.includes('ionic://')) return false;
  return true;
}

export async function searchItunesMetadata(
  term: string,
  limit = 100,
  country: 'ID' | 'US' = 'ID',
  externalSignal?: AbortSignal
): Promise<Track[]> {
  try {
    const safeLimit = Math.max(1, Math.min(200, Math.round(limit)));
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(
      term
    )}&country=${country}&media=music&entity=song&limit=${safeLimit}&lang=en_us`;
    const res = await fetchJsonWithTimeout<{ results?: Record<string, unknown>[] }>(
      url,
      4500,
      externalSignal
    );
    if (!res.ok || !res.data) return [];
    const results = Array.isArray(res.data.results) ? res.data.results : [];
    return withGuaranteedTrackArtworks(
      results
        .map(normalizeItunesTrack)
        .filter((t): t is Track => t !== null)
        .map((t) => {
          const credits = buildArtistCreditFields(t.artist);
          return {
            ...t,
            streamUrl: '',
            ...credits,
          };
        })
    );
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    return [];
  }
}

interface DeezerTrackRaw {
  id?: number;
  title?: string;
  title_short?: string;
  duration?: number;
  rank?: number;
  artist?: { id?: number; name?: string };
  contributors?: Array<{ id?: number; name?: string }>;
  album?: { cover_xl?: string; cover_big?: string; cover_medium?: string };
}

function mapDeezerRawTrack(
  item: DeezerTrackRaw,
  topPosition?: number
): Track | null {
  const title = decodeHtmlEntitiesPlain(item.title || item.title_short || '');
  const contributorNames = Array.isArray(item.contributors)
    ? item.contributors.map((c) => decodeHtmlEntitiesPlain(c.name || '')).filter(Boolean)
    : [];
  const mainArtist = decodeHtmlEntitiesPlain(item.artist?.name || '');
  const uniqueNames: string[] = [];
  for (const name of [mainArtist, ...contributorNames]) {
    if (!name) continue;
    if (!uniqueNames.some((u) => normalizeMatchText(u) === normalizeMatchText(name))) {
      uniqueNames.push(name);
    }
  }
  const artist =
    uniqueNames.length > 1
      ? uniqueNames.join(' & ')
      : mainArtist || uniqueNames[0] || '';
  const dur = typeof item.duration === 'number' ? Math.round(item.duration) : 0;
  const art =
    item.album?.cover_xl || item.album?.cover_big || item.album?.cover_medium || '';
  if (!item.id || !title || !artist || !art.startsWith('https://') || dur <= 45) {
    return null;
  }
  const deezerRank =
    typeof item.rank === 'number' && Number.isFinite(item.rank) && item.rank > 0
      ? Math.round(item.rank)
      : undefined;
  const credits = buildArtistCreditFields(artist);
  return {
    id: `deezer_${item.id}`,
    title,
    ...credits,
    artworkUrl: art,
    streamUrl: '',
    searchQuery: `${title} ${artist}`.trim(),
    source: 'deezer',
    duration: dur,
    officialDuration: dur,
    ...(deezerRank ? { deezerRank } : {}),
    ...(typeof topPosition === 'number' && topPosition > 0
      ? { deezerTopPosition: topPosition }
      : {}),
  };
}

export async function searchDeezerTracks(
  term: string,
  limit = 50,
  index = 0,
  externalSignal?: AbortSignal
): Promise<Track[]> {
  try {
    const safeLimit = Math.max(1, Math.min(100, Math.round(limit)));
    const safeIndex = Math.max(0, Math.round(index));
    const url = `https://api.deezer.com/search/track?q=${encodeURIComponent(
      term
    )}&limit=${safeLimit}&index=${safeIndex}&order=RANKING`;
    const res = await fetchJsonWithTimeout<{ data?: DeezerTrackRaw[] }>(
      url,
      4500,
      externalSignal,
      { 'Accept-Language': 'en-US,en;q=0.9' }
    );
    if (!res.ok || !res.data) return [];
    const items = Array.isArray(res.data.data) ? res.data.data : [];
    return withGuaranteedTrackArtworks(
      items
        .map((item) => mapDeezerRawTrack(item))
        .filter((t): t is Track => t !== null)
    );
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    return [];
  }
}

export async function fetchDeezerMatchedArtistTopTracks(
  term: string,
  externalSignal?: AbortSignal
): Promise<Track[]> {
  const cleanNorm = normalizeMatchText(term);
  if (!cleanNorm || cleanNorm.length < 2) return [];
  try {
    const artistRes = await fetchJsonWithTimeout<{
      data?: Array<{ id?: number; name?: string; nb_fan?: number }>;
    }>(
      `https://api.deezer.com/search/artist?q=${encodeURIComponent(term)}&limit=5`,
      4500,
      externalSignal,
      { 'Accept-Language': 'en-US,en;q=0.9' }
    );
    if (!artistRes.ok || !Array.isArray(artistRes.data?.data)) return [];

    const queryTokens = cleanNorm
      .split(' ')
      .filter((w) => w.length >= 2 && !['lagu', 'hits', 'terbaru', 'music', 'song'].includes(w));
    if (queryTokens.length === 0) return [];

    const matchedArtist = artistRes.data.data
      .filter((a) => {
        if (!a.id || !a.name) return false;
        const artNorm = normalizeMatchText(a.name);
        if (!artNorm) return false;
        if (/\b(karaoke|tribute|piano|lullaby|made famous|ringtone)\b/i.test(artNorm)) {
          return false;
        }
        if (artNorm === cleanNorm) return true;
        const artWords = artNorm.split(' ').filter(Boolean);
        return (
          artWords.length > 0 &&
          artWords.every((w) => queryTokens.includes(w))
        ) || (
          queryTokens.every((qt) => artWords.includes(qt)) &&
          artWords.length <= queryTokens.length + 1
        );
      })
      .sort((a, b) => {
        const aExact = normalizeMatchText(a.name || '') === cleanNorm ? 1 : 0;
        const bExact = normalizeMatchText(b.name || '') === cleanNorm ? 1 : 0;
        if (aExact !== bExact) return bExact - aExact;
        return (b.nb_fan || 0) - (a.nb_fan || 0);
      })[0];

    if (!matchedArtist?.id) return [];

    const topRes = await fetchJsonWithTimeout<{ data?: DeezerTrackRaw[] }>(
      `https://api.deezer.com/artist/${matchedArtist.id}/top?limit=50`,
      4500,
      externalSignal,
      { 'Accept-Language': 'en-US,en;q=0.9' }
    );
    if (!topRes.ok || !Array.isArray(topRes.data?.data)) return [];

    return withGuaranteedTrackArtworks(
      topRes.data.data
        .map((item, idx) => mapDeezerRawTrack(item, idx + 1))
        .filter((t): t is Track => t !== null)
    );
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    return [];
  }
}

function parseYtmDurationClock(raw?: string): number {
  if (!raw) return 0;
  const parts = raw.trim().split(':').map((p) => Number(p));
  if (parts.length < 2 || parts.length > 3 || parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] * 3600 + parts[1] * 60 + parts[2];
}

function extractYtmTextField(field: unknown): string {
  if (!field || typeof field !== 'object') return '';
  const rec = field as { simpleText?: string; runs?: Array<{ text?: string }> };
  if (typeof rec.simpleText === 'string') return rec.simpleText;
  if (Array.isArray(rec.runs)) return rec.runs.map((r) => r?.text || '').join('');
  return '';
}

export async function searchYoutubeMusicCatalog(
  term: string,
  limit = 30,
  externalSignal?: AbortSignal
): Promise<Track[]> {
  try {
    const res = await postJsonWithTimeout<Record<string, unknown>>(
      'https://music.youtube.com/youtubei/v1/search?prettyPrint=false',
      {
        context: {
          client: {
            clientName: 'WEB_REMIX',
            clientVersion: '1.20241127.01.00',
            hl: 'id',
            gl: 'ID',
          },
        },
        query: term,
        params: 'EgWKAQIIAWoKEAMQBBAJEAoQBQ%3D%3D',
      },
      4500,
      externalSignal,
      {
        'X-YouTube-Client-Name': '67',
        'X-YouTube-Client-Version': '1.20241127.01.00',
        Origin: 'https://music.youtube.com',
        Referer: 'https://music.youtube.com/',
      }
    );
    if (!res.ok || !res.data) return [];

    const out: Track[] = [];
    const seenIds = new Set<string>();
    const visited = new Set<unknown>();

    const walk = (node: unknown) => {
      if (!node || typeof node !== 'object' || out.length >= limit) return;
      if (visited.has(node)) return;
      visited.add(node);

      if (Array.isArray(node)) {
        for (const item of node) {
          walk(item);
          if (out.length >= limit) break;
        }
        return;
      }

      const rec = node as Record<string, unknown>;
      const renderer = rec.musicResponsiveListItemRenderer as Record<string, unknown> | undefined;
      if (renderer) {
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
        const navVid =
          flexColumns[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs?.[0]
            ?.navigationEndpoint?.watchEndpoint?.videoId;
        const vid = (playlistItemData?.videoId || navVid || '').trim();
        if (/^[a-zA-Z0-9_-]{11}$/.test(vid) && !seenIds.has(vid)) {
          const title = decodeHtmlEntitiesPlain(
            extractYtmTextField(flexColumns[0]?.musicResponsiveListItemFlexColumnRenderer?.text)
          );
          const col1Runs =
            flexColumns[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
          const col2Text = extractYtmTextField(
            flexColumns[2]?.musicResponsiveListItemFlexColumnRenderer?.text
          );
          const col1Text = col1Runs.map((r) => r?.text || '').join('');
          const allBullets = `${col1Text} • ${col2Text}`
            .split('•')
            .map((s) => s.trim())
            .filter(Boolean);
          const durPart = allBullets.find((b) => /^\d{1,2}:\d{2}(?::\d{2})?$/.test(b));
          const duration = parseYtmDurationClock(durPart);
          const artistBullets = allBullets.filter(
            (b) =>
              !/^(song|lagu|video|single|ep|album|artist|artis)$/i.test(b) &&
              !/^\d{1,2}:\d{2}(?::\d{2})?$/.test(b) &&
              !/\b(?:plays?|views?|ditonton|diputar)\b/i.test(b)
          );
          const rawArtist = decodeHtmlEntitiesPlain(artistBullets[0] || '');

          const thumbObj = renderer.thumbnail as
            | {
                musicThumbnailRenderer?: {
                  thumbnail?: { thumbnails?: Array<{ url?: string }> };
                };
              }
            | undefined;
          const thumbs = thumbObj?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
          const bestThumb = (thumbs[thumbs.length - 1]?.url || '').trim();
          const artworkUrl = bestThumb
            ? bestThumb.replace(/=[ws]\d+(?:-h\d+)?[^/?#&]*/i, '=w544-h544-l90-rj')
            : `https://i.ytimg.com/vi/${encodeURIComponent(vid)}/hqdefault.jpg`;

          if (title && rawArtist && (duration === 0 || (duration >= 65 && duration <= 480))) {
            seenIds.add(vid);
            const credits = buildArtistCreditFields(rawArtist);
            out.push({
              id: `ytm_${vid}`,
              title,
              ...credits,
              artworkUrl,
              streamUrl: '',
              pipedVideoId: vid,
              candidateVideoIds: [vid],
              searchQuery: `${title} ${rawArtist}`.trim(),
              source: 'piped',
              duration: duration || 200,
              ...(duration > 0 ? { officialDuration: duration } : {}),
            });
          }
        }
      }

      for (const val of Object.values(rec)) {
        if (val && typeof val === 'object') {
          walk(val);
          if (out.length >= limit) break;
        }
      }
    };

    walk(res.data);
    return withGuaranteedTrackArtworks(out);
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    return [];
  }
}

export async function searchJioSaavnCatalog(
  term: string,
  limit = 25,
  externalSignal?: AbortSignal
): Promise<Track[]> {
  try {
    const safeLimit = Math.max(1, Math.min(40, Math.round(limit)));
    const url = `https://saavn.sumit.co/api/search/songs?query=${encodeURIComponent(
      term
    )}&limit=${safeLimit}`;
    const res = await fetchJsonWithTimeout<{
      data?: {
        results?: Array<{
          id?: string;
          name?: string;
          title?: string;
          duration?: number | string;
          year?: string;
          language?: string;
          artists?: {
            primary?: Array<{ name?: string }>;
            featured?: Array<{ name?: string }>;
          };
          primaryArtists?: string;
          image?: Array<{ quality?: string; url?: string; link?: string }>;
        }>;
      };
    }>(url, 4500, externalSignal);

    if (!res.ok || !Array.isArray(res.data?.data?.results)) return [];

    const out: Track[] = [];
    for (const item of res.data.data.results) {
      const id = (item.id || '').trim();
      const title = decodeHtmlEntitiesPlain(item.name || item.title || '');
      const primaryList = (item.artists?.primary || [])
        .map((a) => decodeHtmlEntitiesPlain(a.name || ''))
        .filter(Boolean);
      const featuredList = (item.artists?.featured || [])
        .map((a) => decodeHtmlEntitiesPlain(a.name || ''))
        .filter(Boolean);
      const fallbackArtist = decodeHtmlEntitiesPlain(item.primaryArtists || '');
      const allArtists: string[] = [];
      for (const name of [...primaryList, ...featuredList]) {
        if (!allArtists.some((u) => normalizeMatchText(u) === normalizeMatchText(name))) {
          allArtists.push(name);
        }
      }
      const artist =
        allArtists.length > 0
          ? allArtists.join(' & ')
          : fallbackArtist;
      const duration = Math.round(Number(item.duration || 0));
      const imgs = Array.isArray(item.image) ? item.image : [];
      const rawArt = (imgs[imgs.length - 1]?.url || imgs[imgs.length - 1]?.link || '')
        .trim()
        .replace(/^http:\/\//i, 'https://');
      if (!id || !title || !artist || !rawArt.startsWith('https://')) continue;
      if (duration <= 45 || duration > 480) continue;

      const credits = buildArtistCreditFields(artist);
      out.push({
        id: `saavn_${id}`,
        jiosaavnId: id,
        title,
        ...credits,
        artworkUrl: rawArt,
        streamUrl: '',
        searchQuery: `${title} ${artist}`.trim(),
        source: 'itunes',
        duration,
        officialDuration: duration,
        ...(item.year && /^\d{4}$/.test(item.year) ? { releaseDate: `${item.year}-01-01` } : {}),
      });
    }
    return withGuaranteedTrackArtworks(out);
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    return [];
  }
}

export interface LastFmTrackMatch {
  title: string;
  artist: string;
  listeners: number;
  titleNorm: string;
  artistNorm: string;
}

export async function searchLastFmTracks(
  term: string,
  limit = 25
): Promise<LastFmTrackMatch[]> {
  try {
    const url = `https://ws.audioscrobbler.com/2.0/?method=track.search&track=${encodeURIComponent(
      term
    )}&api_key=b25b959554ed76058ac220b7b2e0a026&format=json&limit=${limit}`;
    const res = await fetchJsonWithTimeout<{
      results?: {
        trackmatches?: {
          track?:
            | Array<{ name?: string; artist?: string; listeners?: string | number }>
            | { name?: string; artist?: string; listeners?: string | number };
        };
      };
    }>(url, 4500);
    if (!res.ok || !res.data) return [];
    const rawTracks = res.data?.results?.trackmatches?.track;
    const list = Array.isArray(rawTracks)
      ? rawTracks
      : rawTracks
      ? [rawTracks]
      : [];

    return list
      .map((item): LastFmTrackMatch | null => {
        const title = item.name?.trim() || '';
        const artist = item.artist?.trim() || '';
        const listeners = Number(item.listeners || 0);
        if (!title || !artist) return null;
        return {
          title,
          artist,
          listeners: Number.isFinite(listeners) && listeners > 0 ? listeners : 0,
          titleNorm: normalizeMatchText(title),
          artistNorm: extractPrimaryArtistKey(artist),
        };
      })
      .filter((x): x is LastFmTrackMatch => x !== null);
  } catch {
    return [];
  }
}

export interface LyricSnippetTrackHit {
  title: string;
  artist: string;
  duration?: number;
  source: 'lrclib' | 'netease';
  isConfirmedLyricMatch: boolean;
  dedupeKey: string;
}

function buildTrackDedupeKey(title: string, artist: string): string {
  const titleNorm = normalizeMatchText(title);
  const titleBaseNorm = normalizeMatchText(title.replace(/\(.*?\)|\[.*?\]/g, ' '));
  const artistKey = extractPrimaryArtistKey(artist);
  return `${titleBaseNorm || titleNorm}::${artistKey}`;
}

const CURATED_POPULAR_TRACK_KEYS: Set<string> = (() => {
  const keys = new Set<string>();
  for (const list of Object.values(STARTER_TRACKS_BY_MOOD)) {
    for (const track of list) {
      const key = buildTrackDedupeKey(track.title, track.artist);
      if (key && key !== '::') keys.add(key);
    }
  }
  return keys;
})();

function countLyricQueryOverlap(lyricsText: string, queryNorm: string, queryWords: string[]): boolean {
  if (!lyricsText || !queryNorm) return false;
  const cleanLyrics = normalizeMatchText(lyricsText.replace(/\[\d{1,2}:\d{2}(?:\.\d{1,3})?\]/g, ' '));
  if (!cleanLyrics) return false;
  if (cleanLyrics.includes(queryNorm)) return true;
  if (queryWords.length < 3) return false;
  const matchedWords = queryWords.filter((w) => w.length >= 2 && cleanLyrics.includes(w));
  return matchedWords.length >= Math.ceil(queryWords.length * 0.75);
}

export async function searchLrclibTracksAndSnippets(
  term: string,
  externalSignal?: AbortSignal
): Promise<LyricSnippetTrackHit[]> {
  const clean = term.trim();
  if (!clean) return [];
  const queryNorm = normalizeMatchText(clean);
  const queryWords = queryNorm.split(' ').filter(Boolean);
  const queryHasModifier = SECONDARY_MODIFIER_RE.test(clean) || MASHUP_OR_MEDLEY_TITLE_RE.test(clean);
  const queryHasCjk = hasCjkScript(clean);

  try {
    const url = `https://lrclib.net/api/search?q=${encodeURIComponent(clean)}`;
    const res = await fetchJsonWithTimeout<
      Array<{
        id?: number;
        trackName?: string;
        artistName?: string;
        duration?: number;
        instrumental?: boolean;
        plainLyrics?: string;
        syncedLyrics?: string;
      }>
    >(url, 4500, externalSignal);

    if (!res.ok || !Array.isArray(res.data)) return [];

    const seen = new Set<string>();
    const hits: LyricSnippetTrackHit[] = [];

    for (const item of res.data) {
      const title = (item.trackName || '').trim();
      const artist = (item.artistName || '').trim();
      const duration = typeof item.duration === 'number' ? Math.round(item.duration) : 0;
      if (!title || !artist) continue;
      if (duration > 0 && duration < 70) continue;
      if (item.instrumental && !/\binstrumental\b/i.test(clean)) continue;
      if (!queryHasCjk && (hasCjkScript(title) || hasCjkScript(artist))) continue;
      if (
        !queryHasModifier &&
        (NON_STUDIO_VARIANT_RE.test(`${title} ${artist}`) || MASHUP_OR_MEDLEY_TITLE_RE.test(title))
      ) {
        continue;
      }

      const dedupeKey = buildTrackDedupeKey(title, artist);
      if (!dedupeKey || seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);

      const lyricBlob = `${item.plainLyrics || ''} ${item.syncedLyrics || ''}`;
      const isConfirmedLyricMatch =
        countLyricQueryOverlap(lyricBlob, queryNorm, queryWords) ||
        normalizeMatchText(title) === queryNorm;

      hits.push({
        title,
        artist,
        duration: duration > 0 ? duration : undefined,
        source: 'lrclib',
        isConfirmedLyricMatch,
        dedupeKey,
      });

      if (hits.length >= 8) break;
    }

    hits.sort((a, b) => Number(b.isConfirmedLyricMatch) - Number(a.isConfirmedLyricMatch));
    return hits;
  } catch {
    return [];
  }
}

export async function searchNetEaseTracks(
  term: string,
  externalSignal?: AbortSignal
): Promise<LyricSnippetTrackHit[]> {
  const clean = term.trim();
  if (!clean) return [];
  const queryHasModifier = SECONDARY_MODIFIER_RE.test(clean) || MASHUP_OR_MEDLEY_TITLE_RE.test(clean);
  const queryHasCjk = hasCjkScript(clean);

  const endpoints = [
    `https://music.163.com/api/search/get/web?s=${encodeURIComponent(clean)}&type=1&limit=10`,
    `https://music.163.com/api/search/get?s=${encodeURIComponent(clean)}&type=1&limit=10`,
  ];

  for (const url of endpoints) {
    try {
      const res = await fetchJsonWithTimeout<{
        result?: {
          songs?: Array<{
            id?: number;
            name?: string;
            duration?: number;
            artists?: Array<{ name?: string }>;
          }>;
        };
      }>(url, 4000, externalSignal);

      const songs = res.ok && res.data?.result?.songs;
      if (!Array.isArray(songs) || songs.length === 0) continue;

      const seen = new Set<string>();
      const hits: LyricSnippetTrackHit[] = [];
      for (const song of songs) {
        const title = (song.name || '').trim();
        const artist = (song.artists || [])
          .map((a) => a.name?.trim())
          .filter(Boolean)
          .join(', ');
        const duration =
          typeof song.duration === 'number' ? Math.round(song.duration / 1000) : 0;

        if (!title || !artist) continue;
        if (duration > 0 && duration < 70) continue;
        if (!queryHasCjk && (hasCjkScript(title) || hasCjkScript(artist))) continue;
        if (
          !queryHasModifier &&
          (NON_STUDIO_VARIANT_RE.test(`${title} ${artist}`) || MASHUP_OR_MEDLEY_TITLE_RE.test(title))
        ) {
          continue;
        }

        const dedupeKey = buildTrackDedupeKey(title, artist);
        if (!dedupeKey || seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);

        hits.push({
          title,
          artist,
          duration: duration > 0 ? duration : undefined,
          source: 'netease',
          isConfirmedLyricMatch: hits.length === 0,
          dedupeKey,
        });

        if (hits.length >= 6) break;
      }

      if (hits.length > 0) return hits;
    } catch {
      continue;
    }
  }

  return [];
}

export interface RawChartCandidate {
  title: string;
  artist: string;
  duration?: number;
  videoId?: string;
  thumbnail?: string;
}

const CHART_MIX_BLOCKLIST_RE =
  /\b(1\s*jam|full\s*album|nonstop|kumpulan|campuran|megamix|mixtape|medley|karaoke|instrumental|parodi|parody|cover)\b/i;

export function cleanPlaylistTrackTitleAndArtist(
  rawTitle: string,
  rawUploader: string
): { title: string; artist: string } {
  const stripped = rawTitle
    .replace(
      /\((?:official\s*(?:music\s*)?video|official\s*(?:lyric\s*video|lyrics?|lirik|audio)|lyrics?|lyric\s*video|video\s*lirik|lirik\s*(?:video|lagu)?|audio|mv|music\s*video|visualizer|live\s*session|live)[^)]*\)/gi,
      ''
    )
    .replace(/\[(?:official|lyrics?|lyric|lirik|audio|mv|music\s*video|visualizer)[^\]]*\]/gi, '')
    .replace(/\b(?:official\s*)?(?:music\s*|lyric\s*)?(?:video|lirik)\b\s*$/gi, '')
    .replace(/#shorts\b/gi, '')
    .replace(/\|.*$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  const uploaderClean = rawUploader
    .replace(/\s*-\s*topic$/i, '')
    .replace(/\b(official|music|vevo)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  const stripFeaturingSuffix = (text: string): string =>
    text
      .replace(/\s*\((?:ft\.?|feat\.?|featuring)\s+[^)]*\)/gi, '')
      .replace(/\s+(?:ft\.?|feat\.?|featuring)\s+.+$/i, '')
      .replace(/\s+/g, ' ')
      .trim();

  const splitMatch = stripped.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (splitMatch) {
    const cleanArtist = stripFeaturingSuffix(splitMatch[1].trim()) || splitMatch[1].trim();
    const cleanTitle = stripFeaturingSuffix(splitMatch[2].trim()) || splitMatch[2].trim();
    if (cleanArtist.length >= 2 && cleanTitle.length >= 2) {
      return { artist: cleanArtist, title: cleanTitle };
    }
  }

  const finalTitle = stripFeaturingSuffix(stripped || rawTitle.trim()) || stripped || rawTitle.trim();
  const finalArtist = stripFeaturingSuffix(uploaderClean) || uploaderClean;

  return {
    artist: finalArtist || 'Artis Indonesia',
    title: finalTitle,
  };
}

async function searchPipedPlaylists(
  query: string
): Promise<Array<{ id: string; name: string; videos: number }>> {
  if (isWebServerOrigin()) {
    try {
      const res = await fetchWithTimeout(
        `/api/piped-playlists?q=${encodeURIComponent(query)}`,
        4500
      );
      if (res.ok) {
        const json = (await res.json()) as {
          items?: Array<{ id?: string; name?: string; videos?: number }>;
        };
        return (Array.isArray(json.items) ? json.items : []).filter(
          (p): p is { id: string; name: string; videos: number } =>
            Boolean(p.id && p.name)
        );
      }
    } catch {
      return [];
    }
    return [];
  }

  try {
    return await raceParallelEndpoints(
      PIPED_INSTANCES.slice(0, 3).map((instance) => async (signal) => {
        const res = await fetchJsonWithTimeout<{
          items?: Array<{ url?: string; name?: string; videos?: number }>;
        }>(
          `${instance}/search?q=${encodeURIComponent(query)}&filter=playlists`,
          PARALLEL_RACE_TIMEOUT_MS,
          signal
        );
        if (!res.ok || !res.data) throw new Error('Piped playlist search failed');
        const items = (Array.isArray(res.data.items) ? res.data.items : [])
          .map((item) => {
            const m = item.url?.match(/[?&]list=([a-zA-Z0-9_-]{8,64})/);
            return m?.[1] && item.name
              ? {
                  id: m[1],
                  name: item.name.trim(),
                  videos: typeof item.videos === 'number' ? item.videos : 0,
                }
              : null;
          })
          .filter((x): x is { id: string; name: string; videos: number } => x !== null);
        if (items.length === 0) throw new Error('No playlists');
        return items;
      }),
      PARALLEL_RACE_TIMEOUT_MS
    );
  } catch {
    return [];
  }
}

async function fetchPipedPlaylistItems(playlistId: string): Promise<RawChartCandidate[]> {
  if (!playlistId) return [];

  if (isWebServerOrigin()) {
    try {
      const res = await fetchWithTimeout(
        `/api/piped-playlist/${encodeURIComponent(playlistId)}`,
        5500
      );
      if (res.ok) {
        const json = (await res.json()) as {
          items?: Array<{
            videoId?: string;
            title?: string;
            artist?: string;
            duration?: number;
            thumbnail?: string;
          }>;
        };
        return (Array.isArray(json.items) ? json.items : [])
          .filter((it) => it.title)
          .map((it) => {
            const parsed = cleanPlaylistTrackTitleAndArtist(
              it.title || '',
              it.artist || ''
            );
            return {
              title: parsed.title,
              artist: parsed.artist,
              duration: typeof it.duration === 'number' ? it.duration : 0,
              videoId: it.videoId,
              thumbnail: it.thumbnail,
            };
          });
      }
    } catch {
      return [];
    }
    return [];
  }

  try {
    return await raceParallelEndpoints(
      PIPED_INSTANCES.slice(0, 3).map((instance) => async (signal) => {
        const res = await fetchJsonWithTimeout<{
          relatedStreams?: Array<{
            url?: string;
            title?: string;
            uploaderName?: string;
            duration?: number;
            thumbnail?: string;
          }>;
        }>(
          `${instance}/playlists/${encodeURIComponent(playlistId)}`,
          PARALLEL_RACE_TIMEOUT_MS,
          signal
        );
        if (!res.ok || !res.data) throw new Error('Piped playlist fetch failed');
        const streams = Array.isArray(res.data.relatedStreams) ? res.data.relatedStreams : [];
        const items: RawChartCandidate[] = streams
          .filter((s) => s.title)
          .map((s) => {
            const m = s.url?.match(/[?&]v=([^&]+)/) || s.url?.match(/\/watch\/([^/?]+)/);
            const parsed = cleanPlaylistTrackTitleAndArtist(
              s.title || '',
              s.uploaderName || ''
            );
            return {
              title: parsed.title,
              artist: parsed.artist,
              duration: typeof s.duration === 'number' ? Math.round(s.duration) : 0,
              videoId: m?.[1],
              thumbnail: s.thumbnail,
            };
          });
        if (items.length === 0) throw new Error('Empty playlist');
        return items;
      })
    );
  } catch {
    return [];
  }
}

export async function fetchLastFmTopTracksIndonesia(
  limit = 20
): Promise<RawChartCandidate[]> {
  try {
    const url = `https://ws.audioscrobbler.com/2.0/?method=geo.gettoptracks&country=indonesia&api_key=b25b959554ed76058ac220b7b2e0a026&format=json&limit=${limit}`;
    const res = await fetchJsonWithTimeout<{
      tracks?: {
        track?: Array<{
          name?: string;
          duration?: string | number;
          artist?: { name?: string };
        }>;
      };
    }>(url, 4000);
    if (!res.ok || !res.data) return [];
    const items = Array.isArray(res.data?.tracks?.track) ? res.data.tracks.track : [];
    return items
      .map((item): RawChartCandidate | null => {
        const title = item.name?.trim() || '';
        const artist = item.artist?.name?.trim() || '';
        const rawDur = Number(item.duration || 0);
        if (!title || !artist) return null;
        return {
          title,
          artist,
          duration: Number.isFinite(rawDur) && rawDur > 0 ? Math.round(rawDur) : 0,
        };
      })
      .filter((x): x is RawChartCandidate => x !== null);
  } catch {
    return [];
  }
}

async function fetchPipedChartPlaylistTracks(
  playlistQueries: string[],
  knownPlaylistIds: string[] = []
): Promise<RawChartCandidate[]> {
  const searchedLists = await Promise.allSettled(
    playlistQueries.map((q) => searchPipedPlaylists(q))
  );

  const selectedIds: string[] = [...knownPlaylistIds];
  for (const res of searchedLists) {
    if (res.status !== 'fulfilled') continue;
    const preferred = res.value.filter(
      (p) => (p.videos === 0 || p.videos >= 10) && !CHART_MIX_BLOCKLIST_RE.test(p.name)
    );
    const pool = preferred.length > 0 ? preferred : res.value;
    for (const p of pool.slice(0, 2)) {
      if (!selectedIds.includes(p.id)) {
        selectedIds.push(p.id);
      }
    }
  }

  if (selectedIds.length === 0) return [];

  const fetched = await Promise.allSettled(
    selectedIds.slice(0, 3).map((id) => fetchPipedPlaylistItems(id))
  );

  const out: RawChartCandidate[] = [];
  for (const r of fetched) {
    if (r.status !== 'fulfilled') continue;
    for (const item of r.value) {
      if (CHART_MIX_BLOCKLIST_RE.test(`${item.title} ${item.artist}`)) continue;
      if (typeof item.duration === 'number' && item.duration > 0) {
        if (item.duration < 75 || item.duration > 600) continue;
      }
      out.push(item);
    }
  }
  return out;
}

async function enrichChartCandidatesWithItunesCovers(
  candidates: RawChartCandidate[],
  mood?: MoodCategory,
  options?: { allowPipedFallback?: boolean; preferredEffect?: Track['preferredEffect'] }
): Promise<Track[]> {
  const seenKeys = new Set<string>();
  const uniqueCandidates: RawChartCandidate[] = [];

  for (const cand of candidates) {
    const key = normalizeTitleDedupeKey(cand.title);
    if (!key || seenKeys.has(key)) continue;
    if (CHART_MIX_BLOCKLIST_RE.test(`${cand.title} ${cand.artist}`)) continue;
    if (BLOCKED_SPAM_KEYWORDS.some((kw) => `${cand.title} ${cand.artist}`.toLowerCase().includes(kw))) {
      continue;
    }
    seenKeys.add(key);
    uniqueCandidates.push(cand);
    if (uniqueCandidates.length >= 22) break;
  }

  const enriched: Track[] = [];
  const batchSize = 6;

  for (let i = 0; i < uniqueCandidates.length; i += batchSize) {
    const batch = uniqueCandidates.slice(i, i + batchSize);
    const results = await Promise.allSettled(
      batch.map(async (cand): Promise<Track | null> => {
        const term = `${cand.title} ${cand.artist}`.trim();
        const itunesMatches = await searchItunesMetadata(term, 3);
        const bestMatch = itunesMatches
          .map((it) => ({
            it,
            score: scoreStrictTrackMatch(cand.title, cand.artist, it.title, it.artist, mood),
          }))
          .filter((entry) => entry.score >= 0 && isCleanQualityTrack(entry.it))
          .sort((a, b) => b.score - a.score)[0]?.it;

        if (bestMatch) {
          const finalDuration =
            bestMatch.duration >= 75
              ? bestMatch.duration
              : cand.duration && cand.duration >= 75 && cand.duration <= 600
              ? cand.duration
              : bestMatch.duration;
          const track: Track = {
            ...bestMatch,
            artworkUrl: upgradeItunesArtwork(bestMatch.artworkUrl),
            duration: finalDuration,
            mood: mood ?? bestMatch.mood,
            preferredEffect: options?.preferredEffect ?? bestMatch.preferredEffect,
          };
          return isCleanQualityTrack(track) ? track : null;
        }

        if (
          options?.allowPipedFallback &&
          cand.videoId &&
          cand.thumbnail &&
          typeof cand.duration === 'number' &&
          cand.duration >= 75 &&
          cand.duration <= 600
        ) {
          const fallbackTrack: Track = {
            id: `piped_${cand.videoId}`,
            title: cand.title,
            artist: cand.artist,
            artworkUrl: cand.thumbnail,
            streamUrl: '',
            pipedVideoId: cand.videoId,
            searchQuery: `${cand.title} ${cand.artist}`,
            source: 'piped',
            duration: cand.duration,
            mood,
            preferredEffect: options.preferredEffect,
          };
          return isCleanQualityTrack(fallbackTrack) ? fallbackTrack : null;
        }

        return null;
      })
    );

    for (const r of results) {
      if (r.status === 'fulfilled' && r.value) {
        enriched.push(r.value);
      }
    }

    if (enriched.length >= 16) break;
  }

  return deduplicateTracksByTitle(enriched).slice(0, 18);
}

async function queryPipedSearchInstance(
  instance: string,
  term: string,
  limit: number,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<Track[]> {
  const url = `${instance}/search?q=${encodeURIComponent(term)}&filter=music_songs`;
  const res = await fetchJsonWithTimeout<{ items?: Record<string, unknown>[] }>(
    url,
    timeoutMs,
    signal
  );
  if (!res.ok || !res.data) throw new Error('Piped search failed');
  const items = Array.isArray(res.data.items) ? res.data.items.slice(0, limit) : [];
  const tracks = items.map(normalizePipedTrack).filter((t): t is Track => t !== null);
  if (tracks.length === 0) throw new Error('Empty piped tracks');
  return tracks;
}

async function queryInvidiousSearchInstance(
  instance: string,
  term: string,
  limit: number,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<Track[]> {
  const url = `${instance}/api/v1/search?q=${encodeURIComponent(term)}&type=video`;
  const res = await fetchJsonWithTimeout<
    Array<{
      videoId?: string;
      title?: string;
      author?: string;
      lengthSeconds?: number;
    }>
  >(url, timeoutMs, signal);
  if (!res.ok || !Array.isArray(res.data)) throw new Error('Invidious search failed');
  const tracks = res.data
    .slice(0, limit)
    .map((item) =>
      normalizePipedTrack({
        url: item.videoId ? `/watch?v=${item.videoId}` : '',
        title: item.title,
        uploaderName: item.author || 'YouTube Music',
        duration: item.lengthSeconds || 180,
        thumbnail: item.videoId
          ? `https://i.ytimg.com/vi/${encodeURIComponent(item.videoId)}/hqdefault.jpg`
          : '',
      })
    )
    .filter((t): t is Track => t !== null);
  if (tracks.length === 0) throw new Error('Empty invidious tracks');
  return tracks;
}

export async function searchPiped(
  term: string,
  limit = 12,
  signal?: AbortSignal
): Promise<Track[]> {
  if (isWebServerOrigin()) {
    try {
      const res = await fetchWithTimeout(
        `/api/piped-search?q=${encodeURIComponent(term)}`,
        RACE_TIMEOUT_MS + 400,
        signal
      );
      if (res.ok) {
        const json = (await res.json()) as { items?: Record<string, unknown>[] };
        const items = Array.isArray(json.items) ? json.items.slice(0, limit) : [];
        return items.map(normalizePipedTrack).filter((t): t is Track => t !== null);
      }
    } catch {
      // ignore
    }
    return [];
  }

  // Race top 3 endpoints in parallel (Promise.any + 2500ms AbortController); abort losers on first hit
  const tier1Runners = [
    (sig: AbortSignal) =>
      queryPipedSearchInstance(PIPED_INSTANCES[0], term, limit, RACE_TIMEOUT_MS, sig),
    (sig: AbortSignal) =>
      queryPipedSearchInstance(PIPED_INSTANCES[1], term, limit, RACE_TIMEOUT_MS, sig),
    (sig: AbortSignal) =>
      queryInvidiousSearchInstance(INVIDIOUS_INSTANCES[0], term, limit, RACE_TIMEOUT_MS, sig),
  ];

  try {
    return await raceParallelEndpoints(tier1Runners, RACE_TIMEOUT_MS, signal);
  } catch (err) {
    if (signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
      return [];
    }
  }

  const tier2Runners = [
    (sig: AbortSignal) =>
      queryPipedSearchInstance(PIPED_INSTANCES[2], term, limit, RACE_TIMEOUT_MS, sig),
    (sig: AbortSignal) =>
      queryInvidiousSearchInstance(INVIDIOUS_INSTANCES[1], term, limit, RACE_TIMEOUT_MS, sig),
    (sig: AbortSignal) =>
      queryInvidiousSearchInstance(INVIDIOUS_INSTANCES[2], term, limit, RACE_TIMEOUT_MS, sig),
  ];

  try {
    return await raceParallelEndpoints(tier2Runners, RACE_TIMEOUT_MS, signal);
  } catch {
    return [];
  }
}

async function queryPipedStreamInstance(
  instance: string,
  videoId: string,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<{ urls: string[]; duration: number }> {
  const res = await fetchJsonWithTimeout<{
    duration?: number;
    audioStreams?: Array<{
      url?: string;
      bitrate?: number;
      mimeType?: string;
      format?: string;
      videoOnly?: boolean;
    }>;
  }>(`${instance}/streams/${encodeURIComponent(videoId)}`, timeoutMs, signal);
  if (!res.ok || !res.data) throw new Error('Piped stream failed');
  const streams = Array.isArray(res.data.audioStreams) ? res.data.audioStreams : [];
  const sorted = streams
    .filter(
      (s) =>
        typeof s.url === 'string' &&
        /^https?:\/\//i.test(s.url) &&
        !isNonAudioStreamCandidate(s.mimeType || s.format, s.url, s.videoOnly) &&
        (!s.mimeType || s.mimeType.toLowerCase().startsWith('audio/')) &&
        !isLowBitrateCatalogStream(s.url, s.bitrate)
    )
    .sort((a, b) => {
      const formatDiff =
        rankAudioStreamFormat(b.mimeType || b.format, b.url) -
        rankAudioStreamFormat(a.mimeType || a.format, a.url);
      if (formatDiff !== 0) return formatDiff;
      return (b.bitrate || 0) - (a.bitrate || 0);
    });
  if (sorted.length === 0) throw new Error('No audio streams');
  return {
    urls: sorted.map((s) => s.url as string).slice(0, 3),
    duration: typeof res.data.duration === 'number' ? Math.round(res.data.duration) : 0,
  };
}

async function queryInvidiousStreamInstance(
  instance: string,
  videoId: string,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<{ urls: string[]; duration: number }> {
  const res = await fetchJsonWithTimeout<{
    lengthSeconds?: number;
    adaptiveFormats?: Array<{ url?: string; type?: string; bitrate?: string }>;
  }>(`${instance}/api/v1/videos/${encodeURIComponent(videoId)}`, timeoutMs, signal);
  if (!res.ok || !res.data) throw new Error('Invidious stream failed');
  const streams = Array.isArray(res.data.adaptiveFormats) ? res.data.adaptiveFormats : [];
  const sorted = streams
    .filter(
      (s) =>
        typeof s.url === 'string' &&
        /^https?:\/\//i.test(s.url) &&
        typeof s.type === 'string' &&
        s.type.toLowerCase().startsWith('audio/') &&
        !isNonAudioStreamCandidate(s.type, s.url) &&
        !isLowBitrateCatalogStream(s.url, s.bitrate)
    )
    .sort((a, b) => {
      const formatDiff =
        rankAudioStreamFormat(b.type, b.url) - rankAudioStreamFormat(a.type, a.url);
      if (formatDiff !== 0) return formatDiff;
      return Number(b.bitrate || 0) - Number(a.bitrate || 0);
    });
  if (sorted.length === 0) throw new Error('No audio formats');
  return {
    urls: sorted.map((s) => s.url as string).slice(0, 3),
    duration: typeof res.data.lengthSeconds === 'number' ? Math.round(res.data.lengthSeconds) : 0,
  };
}

export async function resolvePipedStreamWithMeta(
  videoId: string,
  signal?: AbortSignal
): Promise<{ urls: string[]; duration: number }> {
  if (isWebServerOrigin()) {
    try {
      const res = await fetchWithTimeout(
        `/api/piped-streams?id=${encodeURIComponent(videoId)}`,
        RACE_TIMEOUT_MS + 600,
        signal
      );
      if (res.ok) {
        const json = (await res.json()) as {
          duration?: number;
          audioStreams?: Array<{
            url?: string;
            bitrate?: number;
            mimeType?: string;
            format?: string;
            videoOnly?: boolean;
          }>;
        };
        const streams = Array.isArray(json.audioStreams) ? json.audioStreams : [];
        const sorted = streams
          .filter(
            (s) =>
              typeof s.url === 'string' &&
              s.url.startsWith('https://') &&
              !isNonAudioStreamCandidate(s.mimeType || s.format, s.url, s.videoOnly) &&
              (!s.mimeType || s.mimeType.toLowerCase().startsWith('audio/')) &&
              !isLowBitrateCatalogStream(s.url, s.bitrate)
          )
          .sort((a, b) => {
            const formatDiff =
              rankAudioStreamFormat(b.mimeType || b.format, b.url) -
              rankAudioStreamFormat(a.mimeType || a.format, a.url);
            if (formatDiff !== 0) return formatDiff;
            return (b.bitrate || 0) - (a.bitrate || 0);
          });
        if (sorted.length > 0) {
          return {
            urls: sorted.map((s) => s.url as string).slice(0, 3),
            duration: typeof json.duration === 'number' ? Math.round(json.duration) : 0,
          };
        }
      }
    } catch {
      // ignore
    }
    return { urls: [], duration: 0 };
  }

  // Parallel Promise.any across max 3 mirrors (2500ms AbortController timeout); abort slower mirrors on first hit
  const tier1Runners = [
    (sig: AbortSignal) =>
      queryPipedStreamInstance(PIPED_INSTANCES[0], videoId, RACE_TIMEOUT_MS, sig),
    (sig: AbortSignal) =>
      queryPipedStreamInstance(PIPED_INSTANCES[1], videoId, RACE_TIMEOUT_MS, sig),
    (sig: AbortSignal) =>
      queryInvidiousStreamInstance(INVIDIOUS_INSTANCES[0], videoId, RACE_TIMEOUT_MS, sig),
  ];

  try {
    return await raceParallelEndpoints(tier1Runners, RACE_TIMEOUT_MS, signal);
  } catch (err) {
    if (signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
      return { urls: [], duration: 0 };
    }
  }

  const tier2Runners = [
    (sig: AbortSignal) =>
      queryPipedStreamInstance(PIPED_INSTANCES[2], videoId, RACE_TIMEOUT_MS, sig),
    (sig: AbortSignal) =>
      queryInvidiousStreamInstance(INVIDIOUS_INSTANCES[1], videoId, RACE_TIMEOUT_MS, sig),
    (sig: AbortSignal) =>
      queryInvidiousStreamInstance(INVIDIOUS_INSTANCES[2], videoId, RACE_TIMEOUT_MS, sig),
  ];

  try {
    return await raceParallelEndpoints(tier2Runners, RACE_TIMEOUT_MS, signal);
  } catch {
    return { urls: [], duration: 0 };
  }
}

export async function resolvePipedStream(
  videoId: string,
  signal?: AbortSignal
): Promise<string[]> {
  const res = await resolvePipedStreamWithMeta(videoId, signal);
  return res.urls;
}

const CHART_CACHE_TTL_MS = 5 * 60 * 1000;
const moodChartCache = new Map<MoodCategory, { tracks: Track[]; expiresAt: number }>();
const eraChartCache = new Map<HomeEraId, { tracks: Track[]; expiresAt: number }>();

const BLOCKED_SPAM_KEYWORDS = [
  'angel bite',
  'flower in a hurri',
  'giii rip',
  'parodi',
  'parody',
  'puting beliung',
  'prankstar',
  'ringtone',
  'karaoke',
  'siaran ulang',
  'siaran langsung',
  'podcast',
  'mixtape',
  'kompilasi',
  'compilation',
  'reaction',
  'live streaming',
  'kumpulan lagu',
  'seruni vela',
  'akustik minimal',
  'dj kane',
  'instrumental)',
  'in the style of',
  'tribute to',
  '1 jam',
  'nonstop',
  'full album',
  'medley',
];

const BLOCKED_NON_MUSIC_WORD_RE =
  /\b(siaran\s*ulang|siaran\s*langsung|podcast|audiobook|ceramah|komedi|interview|full\s*album|mixtape|kompilasi|compilation|reaction|karaoke|replay|unboxing|vlog|tutorial)\b/i;

const VIRAL_HOME_SCORE_OST_RE =
  /\b(original\s+motion\s+picture|soundtrack|film\s+score|movie\s+score|original\s+score|main\s+title|end\s+title|theme\s+from|from\s+(?:the\s+)?["“']?(?:avengers|godzilla|oppenheimer|interstellar|dune|joker|batman|spider-man|star\s+wars|marvel|disney|pixar)|ost|score|symphony|orchestra|philharmonic|suite|overture|instrumental|karaoke|minus\s+one|tribute|ringtone|lullaby|sleep\s+music|rain\s+sounds|white\s+noise|meditation|workout\s+mix|nonstop|full\s+album|1\s+jam|trailer|teaser|snippet|preview|demo|unreleased|music\s+box|piano\s+version|in\s+the\s+style\s+of|made\s+famous\s+by)\b/i;

const VIRAL_HOME_COMPOSER_RE =
  /\b(naoki\s+sato|hans\s+zimmer|john\s+williams|howard\s+shore|ramin\s+djawadi|alan\s+silvestri|ludwig\s+goransson|hiroyuki\s+sawano|joe\s+hisaishi|michael\s+giacchino|thomas\s+newman|danny\s+elfman|james\s+horner|ennio\s+morricone|max\s+richter|alexandre\s+desplat)\b/i;

const VIRAL_HOME_LONG_SCORE_TITLE_RE =
  /\b(godzilla|eclipse|prelude|requiem|concerto|sonata|ouverture|prolog|epilog)\b/i;

const VIRAL_HOME_HOLIDAY_RE =
  /\b(christmas|xmas|natal|all\s+i\s+want\s+for\s+christmas|last\s+christmas|jingle\s+bells|santa\s+claus|silent\s+night|feliz\s+navidad|mistletoe|snowman|holiday\s+mix|white\s+christmas|merry\s+christmas|winter\s+wonderland|carol)\b/i;

const VIRAL_HOME_STOCK_FARM_RE =
  /\b(archive\s+room|soul\s+archive|lofi\s+beats|study\s+music|relaxing\s+piano|sound\s+effects|various\s+artists|cover\s+band|acoustic\s+cover|piano\s+cover|meditation|sleep\s+sounds|ambient\s+collective|kids\s+songs|nursery|chill\s+beats\s+collective|bgm\s+channel)\b/i;

const NON_LATIN_SCRIPT_RE =
  /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af\u0600-\u06ff\u0400-\u04ff]/;

export function isBlacklistedForViralHome(
  track: Pick<Track, 'title' | 'artist' | 'duration' | 'genre' | 'album' | 'source' | 'sourceCount' | 'isGoldViralTier' | 'tierSource'>,
  tab?: MoodCategory,
  options?: { multiSourceConfirmed?: boolean; allowAuthoritativeChartCjk?: boolean }
): boolean {
  const title = (track.title || '').trim();
  const artist = (track.artist || '').trim();
  if (!title || !artist) return true;

  const combined = `${title} ${artist} ${track.genre || ''} ${track.album || ''}`.toLowerCase();
  if (
    BLOCKED_SPAM_KEYWORDS.some((kw) => combined.includes(kw)) ||
    BLOCKED_NON_MUSIC_WORD_RE.test(combined)
  ) {
    return true;
  }

  if (VIRAL_HOME_SCORE_OST_RE.test(combined)) return true;
  if (VIRAL_HOME_COMPOSER_RE.test(combined)) return true;
  if (VIRAL_HOME_HOLIDAY_RE.test(combined)) return true;
  if (VIRAL_HOME_STOCK_FARM_RE.test(combined)) return true;

  const dur = typeof track.duration === 'number' && Number.isFinite(track.duration) ? track.duration : 0;
  if (dur > 300 && VIRAL_HOME_LONG_SCORE_TITLE_RE.test(title)) {
    return true;
  }

  const isMultiSourceConfirmed =
    options?.multiSourceConfirmed === true ||
    (typeof track.sourceCount === 'number' && track.sourceCount >= 2);
  if (dur > 0) {
    if (dur < 95) return true;
    if (dur > 360 && !isMultiSourceConfirmed) return true;
    if (dur > 450) return true;
  }

  if (NON_LATIN_SCRIPT_RE.test(`${title} ${artist}`)) {
    const authoritativeCjk =
      options?.allowAuthoritativeChartCjk === true ||
      track.source === 'curated' ||
      track.tierSource === 'apple_most_played_top25' ||
      isMultiSourceConfirmed;
    if (!authoritativeCjk) {
      return true;
    }
  }

  if (tab === 'Jedag-Jedug' && track.source !== 'curated') {
    const dna = classifyTrackDNA(track as Track);
    if (dna.languageBucket !== 'dj_edm_jj') {
      return true;
    }
  }

  return false;
}

export function isCleanQualityTrack(track: Track): boolean {
  const combined = `${track.title} ${track.artist}`.toLowerCase();
  if (
    BLOCKED_SPAM_KEYWORDS.some((kw) => combined.includes(kw)) ||
    BLOCKED_NON_MUSIC_WORD_RE.test(combined)
  ) {
    return false;
  }
  if (typeof track.duration !== 'number' || track.duration < 75 || track.duration > 480) {
    return false;
  }
  if (!track.artworkUrl || !track.artworkUrl.startsWith('https://')) {
    return false;
  }
  if (track.artworkUrl.includes('mzstatic.com') && !track.artworkUrl.includes('600x600bb')) {
    return false;
  }
  return true;
}

export function filterCleanIndonesianTracks(tracks: Track[], minYear = 2018): Track[] {
  return tracks.filter((t) => {
    if (!isCleanQualityTrack(t)) return false;
    if (minYear > 0 && t.releaseDate) {
      const yr = Number(t.releaseDate.slice(0, 4));
      if (Number.isFinite(yr) && yr > 0 && yr < minYear) {
        return false;
      }
    }
    return true;
  });
}

function rankTracksByRecencyAndPopularity(
  lists: Track[][],
  mood?: MoodCategory,
  freshnessJitter = 0
): Track[] {
  const scored = new Map<string, { track: Track; score: number }>();
  const msPerYear = 1000 * 60 * 60 * 24 * 365;

  for (const list of lists) {
    list.forEach((track, rankIndex) => {
      if (!isCleanQualityTrack(track)) return;
      const key = normalizeTitleDedupeKey(track.title);
      if (!key) return;
      const releaseMs = track.releaseDate ? Date.parse(track.releaseDate) : NaN;
      const yearScore = Number.isFinite(releaseMs) ? (releaseMs / msPerYear) * 2.2 : 112;
      const popularityScore = -rankIndex * 0.45;
      const jitter = freshnessJitter > 0 ? (Math.random() - 0.5) * freshnessJitter : 0;
      const score = yearScore + popularityScore + jitter;

      const existing = scored.get(key);
      if (!existing || score > existing.score) {
        scored.set(key, {
          track: mood ? { ...track, mood } : track,
          score,
        });
      }
    });
  }

  return Array.from(scored.values())
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.track);
}

const YOUTUBE_TOP_100_INDONESIA_PLAYLIST_ID = 'PL4fGSI1pDJn5ObxTlEPlkkornHXUiKX1z';

export type ChartPlatform =
  | 'apple_most_played'
  | 'ytm_id_chart'
  | 'ytm_id_viral'
  | 'deezer_id_playlist'
  | 'apple_id_rss'
  | 'youtube'
  | 'deezer'
  | 'apple'
  | 'lastfm';

export const MULTI_CHART_STORAGE_KEY = 'soundway_multi_charts_v2';
export const MULTI_CHART_CACHE_TTL_MS = 4 * 60 * 60 * 1000; // 4 jam
const CHART_SOURCE_TIMEOUT_MS = 4500;

export interface MultiPlatformRawCandidate {
  platform: ChartPlatform;
  title: string;
  artist: string;
  duration?: number;
  rank: number;
  listeners?: number;
  deezerRank?: number;
  playlistFollowers?: number;
  releaseDate?: string;
  artworkUrl?: string;
  videoId?: string;
  genre?: string;
  album?: string;
}

export interface MultiPlatformChartsResult {
  consensusTop9: Track[];
  youtubeTrending: Track[];
  crossPlatformHits: Track[];
  allRankedTracks: Track[];
  updatedAt: number;
  expiresAt: number;
}

const MULTI_CHART_ANTI_SPAM_RE =
  /\b(podcast|audiobook|ceramah|komedi|full\s*album|kompilasi|compilation|kumpulan\s*lagu|1\s*jam|nonstop|megamix|mixtape|medley|parodi|parody|karaoke|ringtone|fancam|concert\s*cam|live\s*at|live\s*in|live\s*session|rekaman|reaction|unboxing|vlog|tutorial|episode|ep\.?\s*\d+|angel\s*bite|flower\s*in\s*a\s*hurri|giii\s*rip|puting\s*beliung|prankstar|seruni\s*vela|akustik\s*minimal|dj\s*kane|in\s+the\s+style\s+of|tribute\s+to|snippet|teaser|trailer)\b/i;

export function isCleanMultiChartCandidate(
  cand: Pick<MultiPlatformRawCandidate, 'title' | 'artist' | 'duration' | 'genre' | 'album'>
): boolean {
  const combined = `${cand.title} ${cand.artist} ${cand.genre || ''} ${cand.album || ''}`.trim();
  if (!cand.title.trim() || !cand.artist.trim()) return false;
  if (MULTI_CHART_ANTI_SPAM_RE.test(combined)) return false;
  if (
    VIRAL_HOME_SCORE_OST_RE.test(combined) ||
    VIRAL_HOME_COMPOSER_RE.test(combined) ||
    VIRAL_HOME_HOLIDAY_RE.test(combined) ||
    VIRAL_HOME_STOCK_FARM_RE.test(combined)
  ) {
    return false;
  }
  if (typeof cand.duration === 'number' && cand.duration > 0) {
    if (cand.duration < 95 || cand.duration > 420) return false;
    if (cand.duration > 300 && VIRAL_HOME_LONG_SCORE_TITLE_RE.test(cand.title)) return false;
  }
  return true;
}

export function isRecentReleaseWithin6Months(
  releaseDate?: string,
  nowMs = Date.now()
): boolean {
  if (!releaseDate) return false;
  const ms = Date.parse(releaseDate);
  if (!Number.isFinite(ms)) return false;
  const sixMonthsMs = 183 * 24 * 60 * 60 * 1000;
  return ms <= nowMs + 7 * 24 * 60 * 60 * 1000 && nowMs - ms <= sixMonthsMs;
}

export interface ScoredConsensusEntry {
  track: Track;
  score: number;
  platforms: ChartPlatform[];
  bestRank: number;
  isRecent: boolean;
  tier: 'gold' | 'silver';
}

function getCanonicalChartEcosystem(platform: ChartPlatform): 'apple_stream' | 'apple_rss' | 'ytm' | 'deezer' | 'other' {
  if (platform === 'apple_most_played' || platform === 'apple') return 'apple_stream';
  if (platform === 'apple_id_rss') return 'apple_rss';
  if (platform === 'ytm_id_chart' || platform === 'ytm_id_viral' || platform === 'youtube') return 'ytm';
  if (platform === 'deezer_id_playlist' || platform === 'deezer') return 'deezer';
  return 'other';
}

export function applyViralChartVarietyCaps(tracks: Track[], maxTop15PerArtist = 2): Track[] {
  const top15: Track[] = [];
  const overflow: Track[] = [];
  const artistCounts = new Map<string, number>();

  for (const track of tracks) {
    if (top15.length < 15) {
      const artistKey = extractPrimaryArtistKey(track.artist);
      const prev = artistCounts.get(artistKey) || 0;
      if (!artistKey || prev < maxTop15PerArtist) {
        if (artistKey) artistCounts.set(artistKey, prev + 1);
        top15.push(track);
      } else {
        overflow.push(track);
      }
    } else {
      overflow.push(track);
    }
  }

  return [...top15, ...overflow];
}

export function mergeAndScoreMultiPlatformCharts(
  candidates: MultiPlatformRawCandidate[],
  nowMs = Date.now()
): ScoredConsensusEntry[] {
  interface AggregatedEntry {
    titleKey: string;
    primaryArtistKey: string;
    title: string;
    artist: string;
    duration: number;
    artworkUrl: string;
    videoId?: string;
    releaseDate?: string;
    genre?: string;
    album?: string;
    listeners: number;
    deezerRank: number;
    bestRank: number;
    bestAppleStreamRank: number;
    bestYtmChartRank: number;
    bestYtmViralRank: number;
    bestDeezerRankInList: number;
    bestAppleRssRank: number;
    platforms: Set<ChartPlatform>;
    ecosystems: Set<'apple_stream' | 'apple_rss' | 'ytm' | 'deezer' | 'other'>;
  }

  const buckets = new Map<string, AggregatedEntry[]>();

  for (const raw of candidates) {
    const isYtPlatform =
      raw.platform === 'youtube' ||
      raw.platform === 'ytm_id_chart' ||
      raw.platform === 'ytm_id_viral';
    const cleaned = isYtPlatform
      ? cleanPlaylistTrackTitleAndArtist(raw.title, raw.artist)
      : { title: raw.title.trim(), artist: raw.artist.trim() };

    if (
      !isCleanMultiChartCandidate({
        title: cleaned.title,
        artist: cleaned.artist,
        duration: raw.duration,
        genre: raw.genre,
        album: raw.album,
      })
    ) {
      continue;
    }

    const titleKey = normalizeTitleDedupeKey(cleaned.title);
    const primaryArtistKey = extractPrimaryArtistKey(cleaned.artist);
    if (!titleKey || !primaryArtistKey) continue;

    const list = buckets.get(titleKey) || [];
    let matched = list.find(
      (entry) =>
        entry.primaryArtistKey === primaryArtistKey ||
        artistsOverlap(entry.artist, cleaned.artist)
    );

    const safeRank = raw.rank > 0 ? raw.rank : 35;
    const safeDur =
      typeof raw.duration === 'number' && raw.duration >= 95 && raw.duration <= 450
        ? Math.round(raw.duration)
        : 0;
    const safeArt =
      raw.artworkUrl && raw.artworkUrl.startsWith('https://')
        ? upgradeItunesArtwork(raw.artworkUrl)
        : '';
    const ecosystem = getCanonicalChartEcosystem(raw.platform);
    const safeDeezerRank =
      typeof raw.deezerRank === 'number' && Number.isFinite(raw.deezerRank) && raw.deezerRank > 0
        ? Math.round(raw.deezerRank)
        : 0;

    if (!matched) {
      matched = {
        titleKey,
        primaryArtistKey,
        title: cleaned.title,
        artist: cleaned.artist,
        duration: safeDur,
        artworkUrl: safeArt,
        videoId: raw.videoId,
        releaseDate: raw.releaseDate,
        genre: raw.genre,
        album: raw.album,
        listeners: raw.listeners && raw.listeners > 0 ? raw.listeners : 0,
        deezerRank: safeDeezerRank,
        bestRank: safeRank,
        bestAppleStreamRank: ecosystem === 'apple_stream' ? safeRank : 999,
        bestYtmChartRank:
          raw.platform === 'ytm_id_chart' || raw.platform === 'youtube' ? safeRank : 999,
        bestYtmViralRank: raw.platform === 'ytm_id_viral' ? safeRank : 999,
        bestDeezerRankInList: ecosystem === 'deezer' ? safeRank : 999,
        bestAppleRssRank: ecosystem === 'apple_rss' ? safeRank : 999,
        platforms: new Set<ChartPlatform>([raw.platform]),
        ecosystems: new Set([ecosystem]),
      };
      list.push(matched);
      buckets.set(titleKey, list);
    } else {
      matched.platforms.add(raw.platform);
      matched.ecosystems.add(ecosystem);
      matched.bestRank = Math.min(matched.bestRank, safeRank);
      if (ecosystem === 'apple_stream') {
        matched.bestAppleStreamRank = Math.min(matched.bestAppleStreamRank, safeRank);
      }
      if (raw.platform === 'ytm_id_chart' || raw.platform === 'youtube') {
        matched.bestYtmChartRank = Math.min(matched.bestYtmChartRank, safeRank);
      }
      if (raw.platform === 'ytm_id_viral') {
        matched.bestYtmViralRank = Math.min(matched.bestYtmViralRank, safeRank);
      }
      if (ecosystem === 'deezer') {
        matched.bestDeezerRankInList = Math.min(matched.bestDeezerRankInList, safeRank);
      }
      if (ecosystem === 'apple_rss') {
        matched.bestAppleRssRank = Math.min(matched.bestAppleRssRank, safeRank);
      }
      if (safeDur > 0 && matched.duration === 0) matched.duration = safeDur;
      if (raw.videoId && !matched.videoId) matched.videoId = raw.videoId;
      if (raw.releaseDate && !matched.releaseDate) matched.releaseDate = raw.releaseDate;
      if (raw.genre && !matched.genre) matched.genre = raw.genre;
      if (raw.album && !matched.album) matched.album = raw.album;
      if (safeDeezerRank > matched.deezerRank) matched.deezerRank = safeDeezerRank;
      if (raw.listeners && raw.listeners > matched.listeners) {
        matched.listeners = raw.listeners;
      }
      if (
        safeArt &&
        (!matched.artworkUrl ||
          (safeArt.includes('600x600bb') && !matched.artworkUrl.includes('600x600bb')))
      ) {
        matched.artworkUrl = safeArt;
      }
      if (
        raw.platform === 'apple_most_played' ||
        raw.platform === 'apple' ||
        raw.platform === 'deezer' ||
        raw.platform === 'deezer_id_playlist'
      ) {
        matched.title = cleaned.title;
        matched.artist = cleaned.artist;
      }
    }
  }

  const stableTrackHash = (raw: string): string => {
    let h = 2166136261;
    for (let i = 0; i < raw.length; i++) {
      h ^= raw.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(36);
  };

  const scored: ScoredConsensusEntry[] = [];
  for (const entries of buckets.values()) {
    for (const entry of entries) {
      const platformList = Array.from(entry.platforms);
      const nonRssEcosystems = Array.from(entry.ecosystems).filter(
        (e) => e !== 'apple_rss' && e !== 'other'
      );
      const hasAppleStream = entry.ecosystems.has('apple_stream');
      const hasYtm = entry.ecosystems.has('ytm');
      const hasDeezer = entry.ecosystems.has('deezer');
      const hasAppleRss = entry.ecosystems.has('apple_rss');
      const isRssOnly = hasAppleRss && nonRssEcosystems.length === 0;

      // Never allow raw iTunes RSS-only tracks into Beranda charts (prevents purchase/holiday/US spikes)
      if (isRssOnly || nonRssEcosystems.length === 0) {
        continue;
      }

      // Popularity sanity check for single-source Deezer playlist items with low Deezer global rank
      if (
        nonRssEcosystems.length === 1 &&
        hasDeezer &&
        !hasAppleRss &&
        entry.deezerRank > 0 &&
        entry.deezerRank < 120_000
      ) {
        continue;
      }

      const distinctSourceCount =
        nonRssEcosystems.length + (hasAppleRss && !hasAppleStream ? 1 : 0);

      const isTopAppleStream25 = entry.bestAppleStreamRank <= 25;
      const isGoldByConsensus =
        nonRssEcosystems.length >= 2 ||
        (nonRssEcosystems.length === 1 && hasAppleRss && !hasAppleStream);
      const isGoldByTopChart =
        entry.bestAppleStreamRank <= 20 || entry.bestYtmChartRank <= 20;

      let tier: 'gold' | 'silver' = isGoldByConsensus || isGoldByTopChart ? 'gold' : 'silver';
      if (
        tier === 'gold' &&
        nonRssEcosystems.length === 1 &&
        hasDeezer &&
        !hasAppleRss &&
        entry.deezerRank > 0 &&
        entry.deezerRank < 250_000
      ) {
        tier = 'silver';
      }

      const rawIdKey = `${entry.titleKey}::${entry.primaryArtistKey}`;
      const asciiSlug = rawIdKey.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
      const idBase = `${asciiSlug.slice(0, 32) || 'u'}_${stableTrackHash(rawIdKey)}`;

      const isRecent = isRecentReleaseWithin6Months(entry.releaseDate, nowMs);

      const track: Track = {
        id: entry.videoId ? `chart_yt_${entry.videoId}` : `chart_${idBase}`,
        title: entry.title,
        artist: entry.artist,
        artworkUrl: entry.artworkUrl,
        streamUrl: '',
        source: entry.videoId ? 'piped' : 'itunes',
        duration: entry.duration,
        ...(entry.duration > 0 ? { officialDuration: entry.duration } : {}),
        mood: 'Viral TikTok',
        searchQuery: `${entry.title} ${entry.artist}`.trim(),
        ...(entry.videoId ? { pipedVideoId: entry.videoId } : {}),
        ...(entry.releaseDate ? { releaseDate: entry.releaseDate } : {}),
        ...(entry.genre ? { genre: entry.genre } : {}),
        ...(entry.album ? { album: entry.album } : {}),
        ...(entry.listeners > 0 ? { listeners: entry.listeners } : {}),
        ...(entry.deezerRank > 0 ? { deezerRank: entry.deezerRank } : {}),
        sourceCount: distinctSourceCount,
        isGoldViralTier: tier === 'gold',
        ...(isTopAppleStream25 ? { tierSource: 'apple_most_played_top25' } : {}),
      };

      if (
        isBlacklistedForViralHome(track, 'Viral TikTok', {
          multiSourceConfirmed: nonRssEcosystems.length >= 2,
          allowAuthoritativeChartCjk:
            isTopAppleStream25 ||
            nonRssEcosystems.length >= 2 ||
            entry.bestYtmChartRank <= 25 ||
            entry.bestYtmViralRank <= 25,
        })
      ) {
        continue;
      }

      let score = Math.max(1, 35 - entry.bestRank);

      // Multi-source Indonesia consensus bonus
      if (distinctSourceCount >= 3) {
        score += 420;
      } else if (distinctSourceCount === 2) {
        score += 280;
      } else if (hasAppleRss && hasAppleStream) {
        score += 95;
      }

      // Apple Music Indonesia Most-Played chart weight
      if (hasAppleStream && entry.bestAppleStreamRank < 999) {
        score += Math.max(25, 285 - entry.bestAppleStreamRank * 5.2);
      }

      // YouTube Music Indonesia Charts & Viral playlists weight
      if (hasYtm) {
        const bestYt = Math.min(entry.bestYtmChartRank, entry.bestYtmViralRank);
        score += bestYt < 999 ? Math.max(20, 265 - bestYt * 5.0) : 110;
      }

      // Deezer Viral Indonesia playlist + Deezer track rank weight
      if (hasDeezer) {
        score += 160;
        if (entry.deezerRank > 0) {
          score += Math.min(180, Math.round((entry.deezerRank / 1_000_000) * 180));
        }
      }

      // Track DNA cultural weighting for Beranda Indonesia
      const dna = classifyTrackDNA(track);
      if (dna.languageBucket === 'indo' || dna.languageBucket === 'daerah') {
        score += 190;
      } else if (
        dna.languageBucket === 'western' ||
        dna.languageBucket === 'korea' ||
        dna.languageBucket === 'japan'
      ) {
        score += 90;
      }

      if (entry.bestRank <= 15) {
        score += 25;
      }
      if (isRecent) {
        score += 45;
      }
      if (entry.listeners > 0) {
        score += Math.min(18, Math.log10(entry.listeners + 1) * 2.5);
      }

      scored.push({
        track,
        score,
        platforms: platformList,
        bestRank: entry.bestRank,
        isRecent,
        tier,
      });
    }
  }

  return scored.sort((a, b) => {
    if (a.tier !== b.tier) return a.tier === 'gold' ? -1 : 1;
    if (b.score !== a.score) return b.score - a.score;
    return a.bestRank - b.bestRank;
  });
}

export function readStoredMultiCharts(
  nowMs = Date.now()
): { data: MultiPlatformChartsResult; isExpired: boolean } | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    localStorage.removeItem('soundway_multi_charts_v1');
    const raw = localStorage.getItem(MULTI_CHART_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<MultiPlatformChartsResult>;
    if (
      !parsed ||
      !Array.isArray(parsed.consensusTop9) ||
      parsed.consensusTop9.length === 0 ||
      typeof parsed.expiresAt !== 'number'
    ) {
      return null;
    }
    const cleanList = (arr: unknown): Track[] =>
      Array.isArray(arr)
        ? (arr as Track[]).filter((t) => !isBlacklistedForViralHome(t, 'Viral TikTok'))
        : [];
    const consensusTop9 = cleanList(parsed.consensusTop9);
    const youtubeTrending = cleanList(parsed.youtubeTrending);
    const crossPlatformHits = cleanList(parsed.crossPlatformHits);
    const allRankedTracks = cleanList(parsed.allRankedTracks);
    if (consensusTop9.length === 0) return null;
    const data: MultiPlatformChartsResult = {
      consensusTop9,
      youtubeTrending,
      crossPlatformHits,
      allRankedTracks: allRankedTracks.length > 0 ? allRankedTracks : consensusTop9,
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : nowMs,
      expiresAt: parsed.expiresAt,
    };
    return {
      data,
      isExpired: nowMs >= parsed.expiresAt,
    };
  } catch {
    return null;
  }
}

export function saveStoredMultiCharts(data: MultiPlatformChartsResult): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(MULTI_CHART_STORAGE_KEY, JSON.stringify(data));
  } catch {
    // ignore quota errors
  }
}

const YTM_WEB_REMIX_HEADERS: Record<string, string> = {
  'X-YouTube-Client-Name': '67',
  'X-YouTube-Client-Version': '1.20241127.01.00',
  Origin: 'https://music.youtube.com',
  Referer: 'https://music.youtube.com/',
};

function parseYtmBrowseTrackItems(
  root: unknown,
  platform: 'ytm_id_chart' | 'ytm_id_viral',
  maxItems = 50
): MultiPlatformRawCandidate[] {
  const out: MultiPlatformRawCandidate[] = [];
  const seenVids = new Set<string>();
  const visited = new Set<unknown>();

  const walk = (node: unknown) => {
    if (!node || typeof node !== 'object' || out.length >= maxItems) return;
    if (visited.has(node)) return;
    visited.add(node);

    if (Array.isArray(node)) {
      for (const item of node) {
        walk(item);
        if (out.length >= maxItems) break;
      }
      return;
    }

    const rec = node as Record<string, unknown>;
    const listRenderer = rec.musicResponsiveListItemRenderer as Record<string, unknown> | undefined;
    if (listRenderer) {
      const playlistItemData = listRenderer.playlistItemData as { videoId?: string } | undefined;
      const flexColumns = Array.isArray(listRenderer.flexColumns)
        ? (listRenderer.flexColumns as Array<{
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
      const navVid =
        flexColumns[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs?.[0]
          ?.navigationEndpoint?.watchEndpoint?.videoId;
      const vid = (playlistItemData?.videoId || navVid || '').trim();
      if (/^[a-zA-Z0-9_-]{11}$/.test(vid) && !seenVids.has(vid)) {
        const title = decodeHtmlEntitiesPlain(
          extractYtmTextField(flexColumns[0]?.musicResponsiveListItemFlexColumnRenderer?.text)
        );
        const col1Runs =
          flexColumns[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
        const col2Text = extractYtmTextField(
          flexColumns[2]?.musicResponsiveListItemFlexColumnRenderer?.text
        );
        const col1Text = col1Runs.map((r) => r?.text || '').join('');
        const allBullets = `${col1Text} • ${col2Text}`
          .split('•')
          .map((s) => s.trim())
          .filter(Boolean);
        const durPart = allBullets.find((b) => /^\d{1,2}:\d{2}(?::\d{2})?$/.test(b));
        const duration = parseYtmDurationClock(durPart);
        const artistBullets = allBullets.filter(
          (b) =>
            !/^(song|lagu|video|single|ep|album|artist|artis)$/i.test(b) &&
            !/^\d{1,2}:\d{2}(?::\d{2})?$/.test(b) &&
            !/\b(?:plays?|views?|ditonton|diputar)\b/i.test(b)
        );
        const artist = decodeHtmlEntitiesPlain(artistBullets[0] || '') || 'YouTube Music';
        const thumbObj = listRenderer.thumbnail as
          | { musicThumbnailRenderer?: { thumbnail?: { thumbnails?: Array<{ url?: string }> } } }
          | undefined;
        const thumbs = thumbObj?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
        const thumbUrl = thumbs[thumbs.length - 1]?.url || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;

        if (title && (duration === 0 || (duration >= 95 && duration <= 360))) {
          seenVids.add(vid);
          out.push({
            platform,
            title,
            artist,
            duration,
            rank: out.length + 1,
            videoId: vid,
            artworkUrl: thumbUrl,
          });
        }
      }
      return;
    }

    const twoRow = rec.musicTwoRowItemRenderer as Record<string, unknown> | undefined;
    if (twoRow) {
      const watchEndpoint = (twoRow.navigationEndpoint as { watchEndpoint?: { videoId?: string } } | undefined)
        ?.watchEndpoint;
      const vid = (watchEndpoint?.videoId || '').trim();
      if (/^[a-zA-Z0-9_-]{11}$/.test(vid) && !seenVids.has(vid)) {
        const title = decodeHtmlEntitiesPlain(extractYtmTextField(twoRow.title));
        const sub = decodeHtmlEntitiesPlain(extractYtmTextField(twoRow.subtitle));
        const subParts = sub
          .split('•')
          .map((s) => s.trim())
          .filter((s) => s && !/^(song|lagu|video)$/i.test(s) && !/\b(?:views?|plays?|ditonton)\b/i.test(s));
        const artist = subParts[0] || 'YouTube Music';
        const thumbObj = twoRow.thumbnailRenderer as
          | { musicThumbnailRenderer?: { thumbnail?: { thumbnails?: Array<{ url?: string }> } } }
          | undefined;
        const thumbs = thumbObj?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
        const thumbUrl = thumbs[thumbs.length - 1]?.url || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;
        if (title) {
          seenVids.add(vid);
          out.push({
            platform,
            title,
            artist,
            duration: 0,
            rank: out.length + 1,
            videoId: vid,
            artworkUrl: thumbUrl,
          });
        }
      }
      return;
    }

    for (const val of Object.values(rec)) {
      walk(val);
      if (out.length >= maxItems) break;
    }
  };

  walk(root);
  return out;
}

function extractYtmPlaylistIdsFromSearch(root: unknown, maxIds = 4): string[] {
  const results: Array<{ id: string; title: string; score: number }> = [];
  const seenIds = new Set<string>();
  const visited = new Set<unknown>();

  const walk = (node: unknown) => {
    if (!node || typeof node !== 'object') return;
    if (visited.has(node)) return;
    visited.add(node);

    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }

    const rec = node as Record<string, unknown>;
    const renderer = (rec.musicResponsiveListItemRenderer ||
      rec.musicTwoRowItemRenderer) as Record<string, unknown> | undefined;
    if (renderer) {
      const browseEndpoint = (
        renderer.navigationEndpoint as { browseEndpoint?: { browseId?: string } } | undefined
      )?.browseEndpoint;
      const flexCols = Array.isArray(renderer.flexColumns)
        ? (renderer.flexColumns as Array<{ musicResponsiveListItemFlexColumnRenderer?: { text?: unknown } }>)
        : [];
      const title =
        decodeHtmlEntitiesPlain(extractYtmTextField(renderer.title)) ||
        decodeHtmlEntitiesPlain(
          extractYtmTextField(flexCols[0]?.musicResponsiveListItemFlexColumnRenderer?.text)
        );
      const rawId = (browseEndpoint?.browseId || '').trim();
      const browseId = rawId.startsWith('VL') ? rawId : rawId.startsWith('PL') ? `VL${rawId}` : '';

      if (browseId && title && !seenIds.has(browseId)) {
        if (!CHART_MIX_BLOCKLIST_RE.test(title) && !VIRAL_HOME_HOLIDAY_RE.test(title) && !VIRAL_HOME_SCORE_OST_RE.test(title)) {
          seenIds.add(browseId);
          const lower = title.toLowerCase();
          let score = 0;
          if (lower.includes(String(CURRENT_YEAR))) score += 45;
          if (lower.includes('tiktok') || lower.includes('fyp')) score += 30;
          if (lower.includes('indonesia') || lower.includes('indo')) score += 25;
          if (lower.includes('viral') || lower.includes('top 50') || lower.includes('hits')) score += 20;
          results.push({ id: browseId, title, score });
        }
      }
      return;
    }

    for (const val of Object.values(rec)) walk(val);
  };

  walk(root);
  return results
    .sort((a, b) => b.score - a.score)
    .slice(0, maxIds)
    .map((r) => r.id);
}

async function fetchYoutubeMusicIndonesiaChartsAndViral(): Promise<MultiPlatformRawCandidate[]> {
  if (typeof document !== 'undefined' && document.hidden) return [];

  const browseChartReq = postJsonWithTimeout<Record<string, unknown>>(
    'https://music.youtube.com/youtubei/v1/browse?prettyPrint=false',
    {
      context: {
        client: {
          clientName: 'WEB_REMIX',
          clientVersion: '1.20241127.01.00',
          hl: 'id',
          gl: 'ID',
        },
      },
      browseId: 'FEmusic_charts',
      params: 'ggMGCgJJRg%3D%3D',
    },
    CHART_SOURCE_TIMEOUT_MS,
    undefined,
    YTM_WEB_REMIX_HEADERS
  );

  const browseOfficialPlaylistReq = postJsonWithTimeout<Record<string, unknown>>(
    'https://music.youtube.com/youtubei/v1/browse?prettyPrint=false',
    {
      context: {
        client: {
          clientName: 'WEB_REMIX',
          clientVersion: '1.20241127.01.00',
          hl: 'id',
          gl: 'ID',
        },
      },
      browseId: `VL${YOUTUBE_TOP_100_INDONESIA_PLAYLIST_ID}`,
    },
    CHART_SOURCE_TIMEOUT_MS,
    undefined,
    YTM_WEB_REMIX_HEADERS
  );

  const playlistQueries = [
    `top viral tiktok indonesia ${CURRENT_YEAR}`,
    `fyp tiktok indonesia ${CURRENT_YEAR}`,
    `top 50 indonesia ${CURRENT_YEAR}`,
  ];

  const searchPlaylistsPromise = Promise.allSettled(
    playlistQueries.map((q) =>
      postJsonWithTimeout<Record<string, unknown>>(
        'https://music.youtube.com/youtubei/v1/search?prettyPrint=false',
        {
          context: {
            client: {
              clientName: 'WEB_REMIX',
              clientVersion: '1.20241127.01.00',
              hl: 'id',
              gl: 'ID',
            },
          },
          query: q,
          params: 'EgeKAQQoAEABagQQARAQ',
        },
        CHART_SOURCE_TIMEOUT_MS,
        undefined,
        YTM_WEB_REMIX_HEADERS
      )
    )
  ).then(async (settledSearches) => {
    const browseIds: string[] = [];
    const seenPl = new Set<string>([`VL${YOUTUBE_TOP_100_INDONESIA_PLAYLIST_ID}`]);
    for (const s of settledSearches) {
      if (s.status !== 'fulfilled' || !s.value.ok || !s.value.data) continue;
      for (const bid of extractYtmPlaylistIdsFromSearch(s.value.data, 2)) {
        if (!seenPl.has(bid)) {
          seenPl.add(bid);
          browseIds.push(bid);
        }
      }
    }
    const browseSettled = await Promise.allSettled(
      browseIds.slice(0, 3).map((browseId) =>
        postJsonWithTimeout<Record<string, unknown>>(
          'https://music.youtube.com/youtubei/v1/browse?prettyPrint=false',
          {
            context: {
              client: {
                clientName: 'WEB_REMIX',
                clientVersion: '1.20241127.01.00',
                hl: 'id',
                gl: 'ID',
              },
            },
            browseId,
          },
          CHART_SOURCE_TIMEOUT_MS,
          undefined,
          YTM_WEB_REMIX_HEADERS
        )
      )
    );
    const viralTracks: MultiPlatformRawCandidate[] = [];
    for (const b of browseSettled) {
      if (b.status !== 'fulfilled' || !b.value.ok || !b.value.data) continue;
      viralTracks.push(...parseYtmBrowseTrackItems(b.value.data, 'ytm_id_viral', 25));
    }
    return viralTracks;
  });

  const [chartsRes, officialPlRes, viralRes] = await Promise.allSettled([
    browseChartReq,
    browseOfficialPlaylistReq,
    searchPlaylistsPromise,
  ]);

  const out: MultiPlatformRawCandidate[] = [];
  if (chartsRes.status === 'fulfilled' && chartsRes.value.ok && chartsRes.value.data) {
    out.push(...parseYtmBrowseTrackItems(chartsRes.value.data, 'ytm_id_chart', 45));
  }
  if (officialPlRes.status === 'fulfilled' && officialPlRes.value.ok && officialPlRes.value.data) {
    out.push(...parseYtmBrowseTrackItems(officialPlRes.value.data, 'ytm_id_chart', 40));
  }
  if (viralRes.status === 'fulfilled') {
    out.push(...viralRes.value);
  }
  return out;
}

const DEEZER_PLAYLIST_BLOCK_RE =
  /\b(christmas|xmas|natal|soundtrack|ost|score|classical|orchestra|karaoke|lullaby|sleep|lofi|study|meditation|workout|nursery|kids|tribute|piano\s*cover|acoustic\s*cover)\b/i;

async function fetchDeezerIndonesiaViralPlaylists(): Promise<MultiPlatformRawCandidate[]> {
  if (typeof document !== 'undefined' && document.hidden) return [];

  const queries = [
    'top 50 indonesia',
    'viral tiktok indonesia',
    'hits indonesia',
    'lagu viral indonesia',
    'pop indonesia',
  ];

  const searchResults = await Promise.allSettled(
    queries.map((q) =>
      fetchJsonWithTimeout<{
        data?: Array<{
          id?: number;
          title?: string;
          nb_tracks?: number;
          user?: { name?: string };
        }>;
      }>(`https://api.deezer.com/search/playlist?q=${encodeURIComponent(q)}&limit=8`, CHART_SOURCE_TIMEOUT_MS)
    )
  );

  const candidatePlaylists = new Map<number, { id: number; title: string; score: number }>();
  for (const res of searchResults) {
    if (res.status !== 'fulfilled' || !res.value.ok || !Array.isArray(res.value.data?.data)) continue;
    for (const pl of res.value.data.data) {
      if (!pl.id || !pl.title) continue;
      if ((pl.nb_tracks ?? 0) < 15) continue;
      if (DEEZER_PLAYLIST_BLOCK_RE.test(pl.title)) continue;
      const lower = pl.title.toLowerCase();
      let score = Math.min(20, Math.round((pl.nb_tracks || 15) / 5));
      if (lower.includes('indonesia') || lower.includes('indo')) score += 45;
      if (lower.includes('tiktok') || lower.includes('fyp') || lower.includes('viral')) score += 35;
      if (lower.includes('top 50') || lower.includes('top 100') || lower.includes('hits')) score += 25;
      if ((pl.user?.name || '').toLowerCase().includes('deezer')) score += 30;
      const prev = candidatePlaylists.get(pl.id);
      if (!prev || score > prev.score) {
        candidatePlaylists.set(pl.id, { id: pl.id, title: pl.title, score });
      }
    }
  }

  const topPlaylistIds = Array.from(candidatePlaylists.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, 5)
    .map((p) => p.id);

  if (topPlaylistIds.length === 0) return [];

  const playlistPayloads = await Promise.allSettled(
    topPlaylistIds.map((id) =>
      fetchJsonWithTimeout<{
        fans?: number;
        tracks?: {
          data?: Array<{
            id?: number;
            title?: string;
            duration?: number;
            rank?: number;
            artist?: { name?: string };
            album?: { title?: string; cover_xl?: string; cover_big?: string };
          }>;
        };
      }>(`https://api.deezer.com/playlist/${id}`, CHART_SOURCE_TIMEOUT_MS)
    )
  );

  const out: MultiPlatformRawCandidate[] = [];
  for (const plRes of playlistPayloads) {
    if (plRes.status !== 'fulfilled' || !plRes.value.ok || !plRes.value.data) continue;
    const fans = typeof plRes.value.data.fans === 'number' ? plRes.value.data.fans : 0;
    const tracks = Array.isArray(plRes.value.data.tracks?.data) ? plRes.value.data.tracks.data : [];
    tracks.slice(0, 40).forEach((it, idx) => {
      const title = it.title?.trim() || '';
      const artist = it.artist?.name?.trim() || '';
      const duration = typeof it.duration === 'number' ? Math.round(it.duration) : 0;
      if (!title || !artist) return;
      if (duration > 0 && (duration < 95 || duration > 360)) return;
      const deezerRank = typeof it.rank === 'number' && Number.isFinite(it.rank) ? Math.round(it.rank) : 0;
      out.push({
        platform: 'deezer_id_playlist',
        title,
        artist,
        duration,
        rank: idx + 1,
        deezerRank,
        playlistFollowers: fans,
        album: it.album?.title,
        artworkUrl: it.album?.cover_xl || it.album?.cover_big || '',
      });
    });
  }
  return out;
}

async function fetchAppleItunesTop40IndonesiaRss(limit: 15 | 40 = 40): Promise<MultiPlatformRawCandidate[]> {
  if (typeof document !== 'undefined' && document.hidden) return [];

  try {
    const res = await fetchJsonWithTimeout<{
      feed?: {
        entry?: Array<{
          ['im:name']?: { label?: string };
          ['im:artist']?: { label?: string };
          ['im:image']?: Array<{ label?: string }>;
          ['im:releaseDate']?: { label?: string };
          category?: { attributes?: { label?: string } };
        }>;
      };
    }>(`https://itunes.apple.com/id/rss/topsongs/limit=${limit}/json`, CHART_SOURCE_TIMEOUT_MS);
    if (!res.ok || !res.data) return [];
    const entries = Array.isArray(res.data?.feed?.entry) ? res.data.feed.entry : [];
    return entries
      .map((entry, idx): MultiPlatformRawCandidate | null => {
        const title = entry['im:name']?.label?.trim() || '';
        const artist = entry['im:artist']?.label?.trim() || '';
        if (!title || !artist) return null;
        const imgs = Array.isArray(entry['im:image']) ? entry['im:image'] : [];
        const rawThumb = imgs[imgs.length - 1]?.label || '';
        return {
          platform: 'apple_id_rss',
          title,
          artist,
          rank: idx + 1,
          artworkUrl: rawThumb ? upgradeItunesArtwork(rawThumb) : '',
          releaseDate: entry['im:releaseDate']?.label,
          genre: entry.category?.attributes?.label,
        };
      })
      .filter((x): x is MultiPlatformRawCandidate => x !== null);
  } catch {
    return [];
  }
}

async function fetchHomeViralIdProxyCandidates(): Promise<MultiPlatformRawCandidate[]> {
  if (!isWebServerOrigin()) return [];
  try {
    const res = await fetchWithTimeout('/api/home-viral-id', CHART_SOURCE_TIMEOUT_MS + 1000);
    if (!res.ok) return [];
    const json = (await res.json()) as {
      candidates?: MultiPlatformRawCandidate[];
    };
    return Array.isArray(json.candidates) ? json.candidates : [];
  } catch {
    return [];
  }
}

async function enrichTracksWithItunesHdMetadata(
  entries: ScoredConsensusEntry[],
  maxCount = 26
): Promise<ScoredConsensusEntry[]> {
  const head = entries.slice(0, maxCount);
  const settled = await Promise.allSettled(
    head.map(async (entry): Promise<ScoredConsensusEntry | null> => {
      const t = entry.track;
      const isMulti = (t.sourceCount ?? 0) >= 2;
      if (isBlacklistedForViralHome(t, 'Viral TikTok', { multiSourceConfirmed: isMulti, allowAuthoritativeChartCjk: t.tierSource === 'apple_most_played_top25' || isMulti })) {
        return null;
      }

      const alreadyHd =
        t.artworkUrl.includes('mzstatic.com') &&
        t.artworkUrl.includes('600x600bb') &&
        Boolean(t.releaseDate) &&
        t.duration >= 95;
      if (alreadyHd) return entry;

      try {
        const url = `https://itunes.apple.com/search?term=${encodeURIComponent(
          `${t.title} ${t.artist}`.trim()
        )}&country=ID&media=music&entity=song&limit=3&lang=en_us`;
        const res = await fetchJsonWithTimeout<{ results?: Record<string, unknown>[] }>(
          url,
          CHART_SOURCE_TIMEOUT_MS
        );
        if (!res.ok || !res.data) {
          return t.artworkUrl.startsWith('https://') &&
            (t.duration === 0 || (t.duration >= 95 && (t.duration <= 360 || isMulti)))
            ? entry
            : null;
        }
        const itunesTracks = (Array.isArray(res.data.results) ? res.data.results : [])
          .map(normalizeItunesTrack)
          .filter((x): x is Track => x !== null);

        const bestMatch = itunesTracks
          .map((it) => ({
            it,
            score: scoreStrictTrackMatch(t.title, t.artist, it.title, it.artist),
          }))
          .filter((x) => x.score >= 0)
          .sort((a, b) => b.score - a.score)[0]?.it;

        if (bestMatch) {
          const finalDuration =
            bestMatch.duration >= 95 && bestMatch.duration <= 450
              ? bestMatch.duration
              : t.duration;

          const mergedTrack: Track = {
            ...bestMatch,
            artworkUrl: upgradeItunesArtwork(bestMatch.artworkUrl),
            duration: finalDuration,
            ...(finalDuration > 0 ? { officialDuration: finalDuration } : {}),
            mood: 'Viral TikTok',
            ...(t.listeners ? { listeners: t.listeners } : {}),
            ...(t.deezerRank ? { deezerRank: t.deezerRank } : {}),
            ...(t.sourceCount ? { sourceCount: t.sourceCount } : {}),
            ...(typeof t.isGoldViralTier === 'boolean'
              ? { isGoldViralTier: t.isGoldViralTier }
              : {}),
            ...(t.tierSource ? { tierSource: t.tierSource } : {}),
            ...(t.pipedVideoId ? { pipedVideoId: t.pipedVideoId } : {}),
          };

          if (
            isBlacklistedForViralHome(mergedTrack, 'Viral TikTok', {
              multiSourceConfirmed: isMulti,
              allowAuthoritativeChartCjk:
                t.tierSource === 'apple_most_played_top25' || isMulti,
            })
          ) {
            return null;
          }

          const recentBonus =
            !entry.isRecent && isRecentReleaseWithin6Months(mergedTrack.releaseDate) ? 25 : 0;

          return {
            ...entry,
            track: mergedTrack,
            score: entry.score + recentBonus,
            isRecent: entry.isRecent || recentBonus > 0,
          };
        }
      } catch {
        // fall through cleanly
      }

      if (
        t.artworkUrl.startsWith('https://') &&
        !isBlacklistedForViralHome(t, 'Viral TikTok', {
          multiSourceConfirmed: isMulti,
          allowAuthoritativeChartCjk: t.tierSource === 'apple_most_played_top25' || isMulti,
        })
      ) {
        return entry;
      }
      return null;
    })
  );

  return settled
    .filter(
      (r): r is PromiseFulfilledResult<ScoredConsensusEntry | null> =>
        r.status === 'fulfilled' && r.value !== null
    )
    .map((r) => r.value as ScoredConsensusEntry)
    .sort((a, b) => {
      if (a.tier !== b.tier) return a.tier === 'gold' ? -1 : 1;
      if (b.score !== a.score) return b.score - a.score;
      return a.bestRank - b.bestRank;
    });
}

export const VIRAL_DATA_VERSION_STORAGE_KEY = 'soundway_viral_data_version_v1';
export const LATIN_CATALOG_VERSION_KEY = 'soundway_latin_catalog_v2';
export const ARTWORK_CACHE_STORAGE_KEY = 'soundway_artwork_cache_v1';
export const HOME_SNAPSHOT_STORAGE_KEY = 'soundway_home_snapshot_v1';
export const LIVE_HOME_STORAGE_KEY = 'soundway_live_home_v2';
export const LIVE_HOME_FOREGROUND_STALE_MS = 20 * 60 * 1000;
export const LIVE_HOME_RESUME_STALE_MS = 30 * 60 * 1000;
export const LIVE_HOME_INTERVAL_MS = 45 * 60 * 1000;
export const LIVE_HOME_REFRESH_COOLDOWN_MS = 60 * 1000;
const COVER_CACHE_API_NAME = 'soundway-covers-v1';
const FALLBACK_TRACK_ARTWORK_URL = '/icon-192.png';

const PRESERVED_USER_STORAGE_KEYS = new Set([
  'soundway_playlists_v1',
  'soundway_search_history_v1',
  'soundway_liked_v1',
  'soundway_user_taste_profile_v1',
  'soundway_taste_profile_v1',
  'soundway_repeat_mode_v1',
  'soundway_lyrics_size_v1',
  'soundway_lyrics_tr_enabled',
  'soundway_8d_enabled',
  'soundway_volume',
  'soundway_night_comfort',
  'soundway_auto_skip',
  STREAM_CACHE_STORAGE_KEY,
  VIRAL_DATA_VERSION_STORAGE_KEY,
  LATIN_CATALOG_VERSION_KEY,
  ARTWORK_CACHE_STORAGE_KEY,
  HOME_SNAPSHOT_STORAGE_KEY,
  LIVE_HOME_STORAGE_KEY,
]);

export function purgeStaleSearchCatalogCaches(): boolean {
  purgeLegacyStreamCaches();
  if (typeof localStorage === 'undefined') return false;
  try {
    // Always purge poisoned v1 home/multi-chart caches
    localStorage.removeItem('soundway_live_home_v1');
    localStorage.removeItem('soundway_multi_charts_v1');

    const marker = localStorage.getItem(LATIN_CATALOG_VERSION_KEY);
    if (marker === '2') return false;

    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key) continue;
      if (
        key.startsWith('soundclub_') ||
        key.startsWith('soundway_search_cache') ||
        key.startsWith('soundway_catalog_') ||
        key === 'soundway_multi_charts_v1' ||
        key === 'soundway_live_home_v1' ||
        (key.startsWith('soundway_') &&
          !PRESERVED_USER_STORAGE_KEYS.has(key) &&
          !key.startsWith('soundway_user_taste') &&
          !key.startsWith('soundway_taste_profile') &&
          !key.startsWith('soundway_lyrics_'))
      ) {
        keysToRemove.push(key);
      }
    }
    for (const k of keysToRemove) {
      localStorage.removeItem(k);
    }

    streamCache.clear();
    moodChartCache.clear();
    eraChartCache.clear();
    localStorage.setItem(LATIN_CATALOG_VERSION_KEY, '2');
    return true;
  } catch {
    return false;
  }
}

let inFlightMultiCharts: Promise<MultiPlatformChartsResult> | null = null;
let inFlightViralTikTok: Promise<Track[]> | null = null;
let lastViralCacheMeta: { updatedAt: number; expiresAt: number; dataVersion: string } | null = null;

export function getLastViralCacheMeta(): {
  updatedAt: number;
  expiresAt: number;
  dataVersion: string;
} | null {
  return lastViralCacheMeta;
}

export function syncBrowserViralCacheVersion(dataVersion?: string): boolean {
  if (!dataVersion || typeof localStorage === 'undefined') return false;
  try {
    const prevVersion = localStorage.getItem(VIRAL_DATA_VERSION_STORAGE_KEY);
    if (prevVersion === dataVersion) return false;

    const keysToDelete: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (
        key &&
        (key.startsWith('soundclub_') ||
          (key.startsWith('soundway_') &&
            !PRESERVED_USER_STORAGE_KEYS.has(key) &&
            !key.startsWith('soundway_taste_profile') &&
            !key.startsWith('soundway_lyrics_')))
      ) {
        keysToDelete.push(key);
      }
    }
    for (const k of keysToDelete) {
      localStorage.removeItem(k);
    }

    if (typeof sessionStorage !== 'undefined') {
      const sessionKeysToDelete: string[] = [];
      for (let i = 0; i < sessionStorage.length; i++) {
        const key = sessionStorage.key(i);
        if (key && (key.startsWith('soundclub_') || key.startsWith('soundway_'))) {
          sessionKeysToDelete.push(key);
        }
      }
      for (const k of sessionKeysToDelete) {
        sessionStorage.removeItem(k);
      }
    }

    moodChartCache.clear();
    eraChartCache.clear();
    localStorage.setItem(VIRAL_DATA_VERSION_STORAGE_KEY, dataVersion);
    return true;
  } catch {
    return false;
  }
}

export interface LiveHomeSnapshot {
  fetchedAt: number;
  chartSignature: string;
  moodTracks: Record<MoodCategory, Track[]>;
  youtubeTrending: Track[];
  crossPlatformHits: Track[];
  allRankedTracks: Track[];
  isFallback?: boolean;
}

export function validateHomeFeedHealth(feed: {
  viralTracks?: Track[];
  pilihanUtama?: Track | null;
  quickLaunch?: Track[];
  moodTracks?: Record<MoodCategory, Track[]>;
}): boolean {
  const viralTracks =
    feed.viralTracks && feed.viralTracks.length > 0
      ? feed.viralTracks
      : feed.moodTracks?.['Viral TikTok'] || [];

  if (viralTracks.length < 15) return false;

  const quickLaunch =
    feed.quickLaunch && feed.quickLaunch.length > 0
      ? feed.quickLaunch
      : filterDistinctHomeTracks(viralTracks, new Set<string>(), new Set<string>(), 4, {
          preferUniquePrimaryArtist: true,
          strictUniquePrimaryArtist: true,
        });

  if (quickLaunch.length < 4) return false;

  const quickArtists = new Set<string>();
  for (const qt of quickLaunch.slice(0, 4)) {
    const k = extractPrimaryArtistKey(qt.artist);
    if (!k || quickArtists.has(k)) return false;
    quickArtists.add(k);
  }

  let pilihanUtama = feed.pilihanUtama ?? null;
  if (!pilihanUtama) {
    const qlIds = new Set(quickLaunch.map((t) => t.id));
    pilihanUtama = viralTracks.find((t) => !qlIds.has(t.id)) || viralTracks[0] || null;
  }
  if (!pilihanUtama) return false;

  const combinedToCheck = [...viralTracks, ...quickLaunch, pilihanUtama];
  for (const t of combinedToCheck) {
    if (isBlacklistedForViralHome(t, 'Viral TikTok')) {
      return false;
    }
  }

  const isGoldTrack = (t: Track): boolean =>
    t.isGoldViralTier === true ||
    t.source === 'curated' ||
    t.tierSource === 'apple_most_played_top25' ||
    (typeof t.sourceCount === 'number' && t.sourceCount >= 2);

  if (!isGoldTrack(pilihanUtama)) return false;

  const top15 = viralTracks.slice(0, 15);
  let indoDaerahCount = 0;
  let goldCount = 0;
  for (const t of top15) {
    const dna = classifyTrackDNA(t);
    if (dna.languageBucket === 'indo' || dna.languageBucket === 'daerah') {
      indoDaerahCount += 1;
    }
    if (isGoldTrack(t)) {
      goldCount += 1;
    }
  }

  const minIndoRequired = Math.ceil(top15.length * 0.45);
  if (indoDaerahCount < minIndoRequired) return false;
  if (goldCount < 6) return false;

  return true;
}

export function computeHomeChartSignature(tracks: Track[]): string {
  const sigInput = tracks
    .slice(0, 30)
    .map((t) => `${t.id}:${normalizeMatchText(t.title)}:${extractPrimaryArtistKey(t.artist)}`)
    .join('|');
  let h = 2166136261;
  for (let i = 0; i < sigInput.length; i++) {
    h ^= sigInput.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `live_${(h >>> 0).toString(36)}_${tracks.length}`;
}

export function readLiveHomeSnapshot(): LiveHomeSnapshot | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    // Migrate: discard legacy poisoned v1 cache on read
    localStorage.removeItem('soundway_live_home_v1');
    const raw = localStorage.getItem(LIVE_HOME_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LiveHomeSnapshot>;
    if (!parsed || typeof parsed.fetchedAt !== 'number' || !parsed.moodTracks) {
      return null;
    }
    const sanitizeList = (list: unknown, tab?: MoodCategory): Track[] =>
      Array.isArray(list)
        ? withGuaranteedTrackArtworks(
            (list as Track[]).filter((t) => !isBlacklistedForViralHome(t, tab))
          )
        : [];
    const moodTracks: Record<MoodCategory, Track[]> = {
      'Viral TikTok': sanitizeList(parsed.moodTracks['Viral TikTok'], 'Viral TikTok'),
      Senang: sanitizeList(parsed.moodTracks['Senang'], 'Senang'),
      Bersantai: sanitizeList(parsed.moodTracks['Bersantai'], 'Bersantai'),
      'Jedag-Jedug': sanitizeList(parsed.moodTracks['Jedag-Jedug'], 'Jedag-Jedug'),
    };
    if (moodTracks['Viral TikTok'].length === 0) {
      localStorage.removeItem(LIVE_HOME_STORAGE_KEY);
      return null;
    }
    const youtubeTrending = sanitizeList(parsed.youtubeTrending, 'Viral TikTok');
    const crossPlatformHits = sanitizeList(parsed.crossPlatformHits, 'Viral TikTok');
    const allRankedTracks = sanitizeList(parsed.allRankedTracks, 'Viral TikTok');
    const candidate: LiveHomeSnapshot = {
      fetchedAt: parsed.fetchedAt,
      chartSignature:
        typeof parsed.chartSignature === 'string' && parsed.chartSignature
          ? parsed.chartSignature
          : computeHomeChartSignature([...moodTracks['Viral TikTok'], ...crossPlatformHits]),
      moodTracks,
      youtubeTrending,
      crossPlatformHits,
      allRankedTracks: allRankedTracks.length > 0 ? allRankedTracks : moodTracks['Viral TikTok'],
    };
    if (!validateHomeFeedHealth({ viralTracks: candidate.moodTracks['Viral TikTok'], moodTracks: candidate.moodTracks })) {
      localStorage.removeItem(LIVE_HOME_STORAGE_KEY);
      return null;
    }
    return candidate;
  } catch {
    return null;
  }
}

export function saveLiveHomeSnapshot(snapshot: LiveHomeSnapshot): void {
  if (typeof localStorage === 'undefined' || snapshot.isFallback) return;
  if (!validateHomeFeedHealth({ viralTracks: snapshot.moodTracks['Viral TikTok'], moodTracks: snapshot.moodTracks })) {
    return;
  }
  try {
    localStorage.setItem(LIVE_HOME_STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // ignore storage quota errors
  }
}

function getCuratedViralFallbackTracks(): Track[] {
  return withGuaranteedTrackArtworks(
    (STARTER_TRACKS_BY_MOOD['Viral TikTok'] || []).map((t) => ({
      ...t,
      isGoldViralTier: true,
    }))
  );
}

function getCuratedTopHitsTracks(): Track[] {
  return withGuaranteedTrackArtworks(
    deduplicateTracksByTitle([
      ...(STARTER_TRACKS_BY_MOOD['Viral TikTok'] || []),
      ...(STARTER_TRACKS_BY_MOOD['Senang'] || []),
      ...(STARTER_TRACKS_BY_MOOD['Bersantai'] || []),
      ...(STARTER_TRACKS_BY_MOOD['Jedag-Jedug'] || []),
    ])
      .slice(0, 12)
      .map((t) => ({ ...t, isGoldViralTier: true }))
  );
}

function buildCuratedFallbackHomeSnapshot(): LiveHomeSnapshot {
  const markFallback = (list: Track[] = []) =>
    withGuaranteedTrackArtworks(list.map((t) => ({ ...t, isGoldViralTier: true })));
  const viralTracks = markFallback(STARTER_TRACKS_BY_MOOD['Viral TikTok']);
  const moodTracks: Record<MoodCategory, Track[]> = {
    'Viral TikTok': viralTracks,
    Senang: markFallback(STARTER_TRACKS_BY_MOOD['Senang']),
    Bersantai: markFallback(STARTER_TRACKS_BY_MOOD['Bersantai']),
    'Jedag-Jedug': markFallback(STARTER_TRACKS_BY_MOOD['Jedag-Jedug']),
  };
  const crossPlatformHits = getCuratedTopHitsTracks();
  return {
    fetchedAt: Date.now(),
    chartSignature: computeHomeChartSignature([...viralTracks, ...crossPlatformHits]),
    moodTracks,
    youtubeTrending: viralTracks.slice(0, 15),
    crossPlatformHits,
    allRankedTracks: viralTracks,
    isFallback: true,
  };
}

async function fetchAppleMusicMostPlayedIndonesia(): Promise<MultiPlatformRawCandidate[]> {
  if (typeof document !== 'undefined' && document.hidden) return [];

  try {
    const res = await fetchJsonWithTimeout<{
      feed?: {
        results?: Array<{
          name?: string;
          artistName?: string;
          artworkUrl100?: string;
          releaseDate?: string;
          genres?: Array<{ name?: string }>;
        }>;
      };
    }>('https://rss.marketingtools.apple.com/api/v2/id/music/most-played/50/songs.json', CHART_SOURCE_TIMEOUT_MS);
    if (!res.ok || !res.data?.feed?.results) return [];
    return res.data.feed.results
      .map((item, idx): MultiPlatformRawCandidate | null => {
        const title = item.name?.trim() || '';
        const artist = item.artistName?.trim() || '';
        if (!title || !artist) return null;
        return {
          platform: 'apple_most_played',
          title,
          artist,
          rank: idx + 1,
          artworkUrl: item.artworkUrl100 ? upgradeItunesArtwork(item.artworkUrl100) : '',
          releaseDate: item.releaseDate,
          genre: item.genres?.[0]?.name,
        };
      })
      .filter((x): x is MultiPlatformRawCandidate => x !== null);
  } catch {
    return [];
  }
}

export async function fetchMultiPlatformCharts(options?: {
  forceRefresh?: boolean;
  onBackgroundUpdate?: (fresh: MultiPlatformChartsResult) => void;
}): Promise<MultiPlatformChartsResult> {
  const stored = readStoredMultiCharts();
  if (!options?.forceRefresh && stored && !stored.isExpired) {
    return stored.data;
  }

  if (options?.forceRefresh || !stored) {
    if (inFlightMultiCharts) {
      return await inFlightMultiCharts;
    }
    inFlightMultiCharts = (async (): Promise<MultiPlatformChartsResult> => {
      let rawCandidates: MultiPlatformRawCandidate[] = [];

      if (isWebServerOrigin()) {
        rawCandidates = await fetchHomeViralIdProxyCandidates();
      } else {
        const [appleMostRes, ytmRes, deezerRes, appleRssRes] = await Promise.allSettled([
          fetchAppleMusicMostPlayedIndonesia(),
          fetchYoutubeMusicIndonesiaChartsAndViral(),
          fetchDeezerIndonesiaViralPlaylists(),
          fetchAppleItunesTop40IndonesiaRss(40),
        ]);
        rawCandidates = [
          ...(appleMostRes.status === 'fulfilled' ? appleMostRes.value : []),
          ...(ytmRes.status === 'fulfilled' ? ytmRes.value : []),
          ...(deezerRes.status === 'fulfilled' ? deezerRes.value : []),
          ...(appleRssRes.status === 'fulfilled' ? appleRssRes.value : []),
        ];
      }

      if (rawCandidates.length === 0) {
        if (stored?.data) return stored.data;
        const viralFallback = getCuratedViralFallbackTracks();
        const topFallback = getCuratedTopHitsTracks();
        const now = Date.now();
        return {
          consensusTop9: viralFallback.slice(0, 9),
          youtubeTrending: viralFallback,
          crossPlatformHits: topFallback,
          allRankedTracks: viralFallback,
          updatedAt: now,
          expiresAt: now + 5 * 60 * 1000,
        };
      }

      const scored = mergeAndScoreMultiPlatformCharts(rawCandidates);
      const enriched = await enrichTracksWithItunesHdMetadata(scored, 36);
      const dedupedTracks = withGuaranteedTrackArtworks(
        deduplicateTracksByTitle(enriched.map((e) => e.track)).filter(
          (t) => !isBlacklistedForViralHome(t, 'Viral TikTok')
        )
      );
      const liveRanked = applyViralChartVarietyCaps(dedupedTracks, 2);

      if (liveRanked.length < 4) {
        if (stored?.data) return stored.data;
        const viralFallback = getCuratedViralFallbackTracks();
        const topFallback = getCuratedTopHitsTracks();
        const now = Date.now();
        return {
          consensusTop9: viralFallback.slice(0, 9),
          youtubeTrending: viralFallback,
          crossPlatformHits: topFallback,
          allRankedTracks: viralFallback,
          updatedAt: now,
          expiresAt: now + 5 * 60 * 1000,
        };
      }

      const ytmConsensusTracks = withGuaranteedTrackArtworks(
        applyViralChartVarietyCaps(
          deduplicateTracksByTitle(
            enriched
              .filter(
                (e) =>
                  (e.tier === 'gold' || liveRanked.length < 15) &&
                  e.platforms.some(
                    (p) => p === 'ytm_id_chart' || p === 'ytm_id_viral' || p === 'youtube'
                  )
              )
              .map((e) => e.track)
          ).filter((t) => !isBlacklistedForViralHome(t, 'Viral TikTok')),
          2
        )
      );

      const goldPool = liveRanked.filter((t) => t.isGoldViralTier === true);
      const multiPlat = goldPool.length >= 6 ? goldPool : liveRanked;

      const seenViral = new Set<string>();
      const seenCoreViral = new Set<string>();
      const consensusTop9 = filterDistinctHomeTracks(liveRanked, seenViral, seenCoreViral, 9);
      const youtubeTrending = applyViralChartVarietyCaps(
        deduplicateTracksByTitle([...ytmConsensusTracks, ...liveRanked]),
        2
      ).slice(0, 15);
      const crossPlatformHits = filterDistinctHomeTracks(
        multiPlat,
        new Set<string>(),
        new Set<string>(),
        15
      );

      const now = Date.now();
      const result: MultiPlatformChartsResult = {
        consensusTop9,
        youtubeTrending,
        crossPlatformHits: crossPlatformHits.length > 0 ? crossPlatformHits : liveRanked.slice(0, 12),
        allRankedTracks: liveRanked,
        updatedAt: now,
        expiresAt: now + MULTI_CHART_CACHE_TTL_MS,
      };
      if (
        validateHomeFeedHealth({
          viralTracks: liveRanked,
        })
      ) {
        saveStoredMultiCharts(result);
      }
      lastViralCacheMeta = {
        updatedAt: now,
        expiresAt: result.expiresAt,
        dataVersion: computeHomeChartSignature(liveRanked),
      };
      prewarmTopCoverArt(liveRanked, 16);
      return result;
    })().finally(() => {
      inFlightMultiCharts = null;
    });
    return await inFlightMultiCharts;
  }

  // Stale-while-revalidate when expired cache is returned immediately
  void fetchMultiPlatformCharts({ forceRefresh: true }).then((fresh) => {
    options?.onBackgroundUpdate?.(fresh);
  });
  return stored.data;
}

export async function fetchBackendViralTikTok(forceRefresh = false): Promise<Track[]> {
  if (!forceRefresh && inFlightViralTikTok) {
    return await inFlightViralTikTok;
  }
  const task = fetchMultiPlatformCharts({ forceRefresh }).then((res) =>
    res.allRankedTracks.length > 0 ? res.allRankedTracks : res.consensusTop9
  );
  inFlightViralTikTok = task.finally(() => {
    if (inFlightViralTikTok === task) inFlightViralTikTok = null;
  });
  return await task;
}

async function fetchLiveMoodCategoryTracks(
  mood: MoodCategory,
  chartsResult?: MultiPlatformChartsResult
): Promise<Track[]> {
  const yearNow = new Date().getFullYear();
  if (mood === 'Viral TikTok') {
    const charts = chartsResult || (await fetchMultiPlatformCharts());
    const tracks = charts.allRankedTracks.length > 0 ? charts.allRankedTracks : charts.consensusTop9;
    return withGuaranteedTrackArtworks(
      tracks
        .filter((t) => !isBlacklistedForViralHome(t, 'Viral TikTok'))
        .map((t) => ({ ...t, mood: 'Viral TikTok' as MoodCategory }))
    ).slice(0, 15);
  }

  let queryTerms: string[];
  let allowYearMin = 2016;
  if (mood === 'Senang') {
    queryTerms = [
      `pop upbeat indonesia hits ${yearNow}`,
      'top pop hits feel good upbeat indonesia',
      'lagu indonesia ceria populer',
    ];
  } else if (mood === 'Bersantai') {
    queryTerms = [
      `indie akustik santai indonesia ${yearNow}`,
      'lagu galau chill indonesia populer',
      'chill acoustic r&b pop indonesia',
    ];
  } else {
    allowYearMin = 2018;
    queryTerms = [
      `dj remix viral tiktok ${yearNow}`,
      'jedag jedug breakbeat bass horeg',
      'funkot dj remix indonesia',
    ];
  }

  const [itSettled, dzRes, pipedRes] = await Promise.all([
    Promise.allSettled(queryTerms.map((q) => searchItunesMetadata(q, 12, 'ID'))),
    searchDeezerTracks(queryTerms[0], 18).catch(() => [] as Track[]),
    mood === 'Jedag-Jedug' ? searchPiped(queryTerms[0], 10).catch(() => [] as Track[]) : Promise.resolve([] as Track[]),
  ]);

  const lists: Track[][] = [];
  for (const r of itSettled) {
    if (r.status === 'fulfilled' && r.value.length > 0) {
      lists.push(
        filterCleanIndonesianTracks(r.value, allowYearMin).filter(
          (t) => !isBlacklistedForViralHome(t, mood)
        )
      );
    }
  }
  if (dzRes.length > 0) {
    lists.push(dzRes.filter((t) => isCleanQualityTrack(t) && !isBlacklistedForViralHome(t, mood)));
  }
  if (pipedRes.length > 0) {
    lists.push(pipedRes.filter((t) => isCleanQualityTrack(t) && !isBlacklistedForViralHome(t, mood)));
  }

  const ranked = deduplicateTracksByTitle(rankTracksByRecencyAndPopularity(lists, mood))
    .filter((t) => !isBlacklistedForViralHome(t, mood))
    .slice(0, 15);
  if (ranked.length >= 4) {
    return withGuaranteedTrackArtworks(ranked);
  }
  return [];
}

export async function fetchLiveViralCharts(
  mood: MoodCategory = 'Viral TikTok',
  forceRefresh = false
): Promise<Track[]> {
  if (!forceRefresh) {
    const cachedMood = moodChartCache.get(mood);
    if (cachedMood && cachedMood.expiresAt > Date.now() && cachedMood.tracks.length >= 4) {
      return cachedMood.tracks;
    }
    const snap = readLiveHomeSnapshot();
    if (
      snap &&
      Date.now() - snap.fetchedAt < LIVE_HOME_FOREGROUND_STALE_MS &&
      snap.moodTracks[mood]?.length >= 4
    ) {
      return snap.moodTracks[mood];
    }
  }

  const live = await fetchLiveMoodCategoryTracks(mood);
  if (live.length >= 4) {
    moodChartCache.set(mood, { tracks: live, expiresAt: Date.now() + CHART_CACHE_TTL_MS });
    return live;
  }

  const snap = readLiveHomeSnapshot();
  if (snap && snap.moodTracks[mood]?.length > 0) {
    return snap.moodTracks[mood];
  }
  return withGuaranteedTrackArtworks(
    STARTER_TRACKS_BY_MOOD[mood] || STARTER_TRACKS_BY_MOOD['Viral TikTok'] || []
  );
}

let inFlightLiveHomeFetch: Promise<LiveHomeSnapshot | null> | null = null;

export async function fetchLiveHomeSnapshot(options?: {
  forceRefresh?: boolean;
}): Promise<LiveHomeSnapshot | null> {
  const existing = readLiveHomeSnapshot();
  if (
    !options?.forceRefresh &&
    existing &&
    Date.now() - existing.fetchedAt < LIVE_HOME_FOREGROUND_STALE_MS
  ) {
    return existing;
  }

  if (inFlightLiveHomeFetch) {
    return await inFlightLiveHomeFetch;
  }

  inFlightLiveHomeFetch = (async (): Promise<LiveHomeSnapshot | null> => {
    try {
      const charts = await fetchMultiPlatformCharts({ forceRefresh: options?.forceRefresh });
      const [senang, bersantai, jj] = await Promise.all([
        fetchLiveMoodCategoryTracks('Senang', charts),
        fetchLiveMoodCategoryTracks('Bersantai', charts),
        fetchLiveMoodCategoryTracks('Jedag-Jedug', charts),
      ]);

      const rawViralTracks = withGuaranteedTrackArtworks(
        (charts.allRankedTracks.length > 0 ? charts.allRankedTracks : charts.consensusTop9)
          .filter((t) => !isBlacklistedForViralHome(t, 'Viral TikTok'))
          .map((t) => ({
            ...t,
            mood: 'Viral TikTok' as MoodCategory,
          }))
      );
      const viralTracks = applyViralChartVarietyCaps(rawViralTracks, 2);

      if (!validateHomeFeedHealth({ viralTracks })) {
        return existing || buildCuratedFallbackHomeSnapshot();
      }

      const safeMood = (live: Track[], m: MoodCategory): Track[] => {
        if (live.length >= 4) return live;
        if (existing?.moodTracks[m]?.length) return existing.moodTracks[m];
        return withGuaranteedTrackArtworks(STARTER_TRACKS_BY_MOOD[m] || []);
      };

      const moodTracks: Record<MoodCategory, Track[]> = {
        'Viral TikTok': viralTracks,
        Senang: safeMood(senang, 'Senang'),
        Bersantai: safeMood(bersantai, 'Bersantai'),
        'Jedag-Jedug': safeMood(jj, 'Jedag-Jedug'),
      };

      const youtubeTrending = withGuaranteedTrackArtworks(
        charts.youtubeTrending.filter((t) => !isBlacklistedForViralHome(t, 'Viral TikTok'))
      );
      const crossPlatformHits = withGuaranteedTrackArtworks(
        charts.crossPlatformHits.filter((t) => !isBlacklistedForViralHome(t, 'Viral TikTok'))
      );
      const signature = computeHomeChartSignature([
        ...moodTracks['Viral TikTok'],
        ...youtubeTrending,
        ...crossPlatformHits,
      ]);

      const snapshot: LiveHomeSnapshot = {
        fetchedAt: Date.now(),
        chartSignature: signature,
        moodTracks,
        youtubeTrending: youtubeTrending.length >= 6 ? youtubeTrending : viralTracks.slice(0, 15),
        crossPlatformHits: crossPlatformHits.length >= 6 ? crossPlatformHits : viralTracks.slice(0, 15),
        allRankedTracks: moodTracks['Viral TikTok'],
      };

      if (!validateHomeFeedHealth({ viralTracks: snapshot.moodTracks['Viral TikTok'], moodTracks: snapshot.moodTracks })) {
        return existing || buildCuratedFallbackHomeSnapshot();
      }

      saveLiveHomeSnapshot(snapshot);
      Object.entries(moodTracks).forEach(([m, list]) => {
        if (list.length > 0) {
          moodChartCache.set(m as MoodCategory, {
            tracks: list,
            expiresAt: Date.now() + CHART_CACHE_TTL_MS,
          });
        }
      });
      prewarmTopCoverArt(
        [...moodTracks['Viral TikTok'], ...snapshot.youtubeTrending, ...snapshot.crossPlatformHits],
        20
      );
      return snapshot;
    } catch {
      return existing || buildCuratedFallbackHomeSnapshot();
    } finally {
      inFlightLiveHomeFetch = null;
    }
  })();

  return await inFlightLiveHomeFetch;
}

export async function fetchExploreEraOrGenre(eraId: HomeEraId): Promise<Track[]> {
  const cached = eraChartCache.get(eraId);
  if (cached && cached.expiresAt > Date.now() && cached.tracks.length > 0) {
    return cached.tracks;
  }

  let tracks: Track[] = [];
  if (eraId === 'terkini_2026') {
    const yearNow = new Date().getFullYear();
    const [lastFmRes, pipedChartRes] = await Promise.allSettled([
      fetchLastFmTopTracksIndonesia(15),
      fetchPipedChartPlaylistTracks(
        [`Viral TikTok Indonesia Terbaru ${yearNow}`, `Top 50 Indonesia Hits ${yearNow}`],
        [YOUTUBE_TOP_100_INDONESIA_PLAYLIST_ID]
      ),
    ]);
    const combinedRaw = [
      ...(lastFmRes.status === 'fulfilled' ? lastFmRes.value : []),
      ...(pipedChartRes.status === 'fulfilled' ? pipedChartRes.value : []),
    ];
    tracks = (await enrichChartCandidatesWithItunesCovers(combinedRaw)).slice(0, 10);
  } else if (eraId === 'pop_indo') {
    const results = await Promise.allSettled([
      searchItunesMetadata('bernadya', 5),
      searchItunesMetadata('mahalini', 5),
      searchItunesMetadata('tulus', 5),
      searchItunesMetadata('juicy luicy', 5),
    ]);
    const lists = results
      .filter((r): r is PromiseFulfilledResult<Track[]> => r.status === 'fulfilled')
      .map((r) => filterCleanIndonesianTracks(r.value, 2016).slice(0, 4));
    tracks = deduplicateTracksByTitle(rankTracksByRecencyAndPopularity(lists)).slice(0, 10);
  } else if (eraId === 'barat_populer') {
    const results = await Promise.allSettled([
      searchItunesMetadata('ed sheeran', 5),
      searchItunesMetadata('coldplay', 5),
      searchItunesMetadata('bruno mars', 5),
      searchItunesMetadata('billie eilish', 5),
    ]);
    const lists = results
      .filter((r): r is PromiseFulfilledResult<Track[]> => r.status === 'fulfilled')
      .map((r) => filterCleanIndonesianTracks(r.value, 2015).slice(0, 4));
    tracks = deduplicateTracksByTitle(lists.flat()).slice(0, 10);
  } else if (eraId === 'nostalgia_90_2000') {
    const results = await Promise.allSettled([
      searchItunesMetadata('sheila on 7', 5),
      searchItunesMetadata('dewa 19', 5),
      searchItunesMetadata('peterpan', 5),
      searchItunesMetadata('simple plan', 4),
      searchItunesMetadata('westlife', 4),
    ]);
    const lists = results
      .filter((r): r is PromiseFulfilledResult<Track[]> => r.status === 'fulfilled')
      .map((r) => filterCleanIndonesianTracks(r.value, 0).slice(0, 3));
    tracks = deduplicateTracksByTitle(lists.flat()).slice(0, 10);
  } else if (eraId === 'dj_remix') {
    const [pipedRes, itunesRes] = await Promise.allSettled([
      searchPiped('dj remix viral tiktok indonesia', 8),
      searchItunesMetadata('dj remix viral', 8),
    ]);
    const p =
      pipedRes.status === 'fulfilled' ? filterCleanIndonesianTracks(pipedRes.value, 0) : [];
    const it =
      itunesRes.status === 'fulfilled' ? filterCleanIndonesianTracks(itunesRes.value, 2018) : [];
    tracks = deduplicateTracksByTitle([...p, ...it]).slice(0, 10);
  }

  const finalizedEraTracks = withGuaranteedTrackArtworks(tracks);
  if (finalizedEraTracks.length > 0) {
    eraChartCache.set(eraId, {
      tracks: finalizedEraTracks,
      expiresAt: Date.now() + CHART_CACHE_TTL_MS,
    });
    prewarmTopCoverArt(finalizedEraTracks, 10);
  }
  return finalizedEraTracks;
}

export async function fetchPersonalizedRecommendations(
  topArtists: string[],
  topGenre: string,
  excludeIds: Set<string>,
  preferredRegion: 'id' | 'global' = 'id'
): Promise<Track[]> {
  const defaultQueries =
    preferredRegion === 'global'
      ? ['Sabrina Carpenter', 'Billie Eilish', 'Ed Sheeran', 'Coldplay']
      : ['Bernadya', 'Tulus', 'Juicy Luicy', 'Sal Priadi'];

  const queries =
    topArtists.length > 0
      ? [
          ...topArtists.slice(0, 5),
          topGenre !== 'Pop & Barat Terpopuler' ? topGenre : '',
        ].filter(Boolean)
      : defaultQueries;

  const settled = await Promise.allSettled(
    queries.map((q) => searchItunesMetadata(q, 6))
  );

  const gathered = settled
    .filter((r): r is PromiseFulfilledResult<Track[]> => r.status === 'fulfilled')
    .flatMap((r) => filterCleanIndonesianTracks(r.value, 2005).slice(0, 4));

  const deduped = withGuaranteedTrackArtworks(
    deduplicateTracksByTitle(gathered).filter((t) => !excludeIds.has(t.id))
  );
  const finalTracks = deduped.slice(0, 10);
  if (finalTracks.length > 0) {
    prewarmTopCoverArt(finalTracks, 10);
  }
  return finalTracks;
}

export interface PersonalizedArtistShelf {
  artistKey: string;
  artistName: string;
  title: string;
  subtitle: string;
  tracks: Track[];
}

export interface PersonalizedHomeShelves {
  enabled: boolean;
  topShelfTitle: string;
  topShelfSubtitle: string;
  topShelfTracks: Track[];
  artistShelves: PersonalizedArtistShelf[];
  vibeShelfTitle: string;
  vibeShelfSubtitle: string;
  vibeShelfTracks: Track[];
}

export function filterDistinctHomeTracks(
  tracks: Track[],
  seenIds: Set<string>,
  seenCoreTitles: Set<string>,
  limit?: number,
  options?: {
    preferUniquePrimaryArtist?: boolean;
    strictUniquePrimaryArtist?: boolean;
    excludeBlacklistedHome?: boolean;
    moodTab?: MoodCategory;
  }
): Track[] {
  const out: Track[] = [];
  const seenArtists = new Set<string>();
  const preferUniqueArtist = options?.preferUniquePrimaryArtist === true;
  const strictUniqueArtist = options?.strictUniquePrimaryArtist === true;
  const excludeBlacklisted = options?.excludeBlacklistedHome !== false;

  const tryAccept = (track: Track, enforceUniqueArtist: boolean): boolean => {
    if (!track || !track.id || !track.title) return false;
    if (excludeBlacklisted && track.source !== 'local' && isBlacklistedForViralHome(track, options?.moodTab)) {
      return false;
    }
    if (seenIds.has(track.id)) return false;
    const core = extractCoreTitle(track.title);
    const norm = normalizeTitle(track.title, track.artist);
    if (core && seenCoreTitles.has(core)) return false;
    if (norm && seenCoreTitles.has(norm)) return false;

    const artistKey = extractPrimaryArtistKey(track.artist);
    if (enforceUniqueArtist && artistKey && seenArtists.has(artistKey)) {
      return false;
    }

    seenIds.add(track.id);
    if (core) seenCoreTitles.add(core);
    if (norm) seenCoreTitles.add(norm);
    if (artistKey) seenArtists.add(artistKey);
    out.push(track);
    return true;
  };

  for (const track of tracks) {
    tryAccept(track, preferUniqueArtist || strictUniqueArtist);
    if (typeof limit === 'number' && out.length >= limit) break;
  }

  if (preferUniqueArtist && !strictUniqueArtist && typeof limit === 'number' && out.length < limit) {
    for (const track of tracks) {
      tryAccept(track, false);
      if (out.length >= limit) break;
    }
  }

  return out;
}

export function buildPersonalizedHomeShelves(
  tasteProfile: TasteProfileState,
  likedTracks: Track[] = []
): PersonalizedHomeShelves {
  const emptyShelves: PersonalizedHomeShelves = {
    enabled: false,
    topShelfTitle: 'Untuk Kamu',
    topShelfSubtitle: '',
    topShelfTracks: [],
    artistShelves: [],
    vibeShelfTitle: '',
    vibeShelfSubtitle: '',
    vibeShelfTracks: [],
  };

  if (!isHomePersonalizationEligible(tasteProfile, likedTracks)) {
    return emptyShelves;
  }

  const qualified = getQualifiedForYouTracks(tasteProfile, likedTracks, 12).filter(
    (t) =>
      t.source === 'local' ||
      (isCleanQualityTrack(t) && !isBlacklistedForViralHome(t, 'Viral TikTok'))
  );
  const topShelfTracks = filterDistinctHomeTracks(
    qualified,
    new Set<string>(),
    new Set<string>(),
    6
  );

  if (topShelfTracks.length === 0) {
    return emptyShelves;
  }

  return {
    enabled: true,
    topShelfTitle: 'Untuk Kamu',
    topShelfSubtitle: 'Lagu yang sering kamu putar & sukai',
    topShelfTracks: withGuaranteedTrackArtworks(topShelfTracks),
    artistShelves: [],
    vibeShelfTitle: '',
    vibeShelfSubtitle: '',
    vibeShelfTracks: [],
  };
}

export async function enrichPersonalizedHomeShelves(
  tasteProfile: TasteProfileState,
  likedTracks: Track[] = []
): Promise<PersonalizedHomeShelves> {
  return buildPersonalizedHomeShelves(tasteProfile, likedTracks);
}

/**
 * Filter out any track sharing the same or >80% similar normalized base title as `currentTrack`.
 * Used for Search / Home Auto-DJ Next transitions (never inside user-created playlists).
 */
export function filterOutSameTitleTracks(currentTrack: Track, candidates: Track[]): Track[] {
  const currentKey = normalizeTitleDedupeKey(currentTrack.title, currentTrack.artist);
  return candidates.filter((cand) => {
    if (cand.id === currentTrack.id) return false;
    const candKey = normalizeTitleDedupeKey(cand.title, cand.artist);
    if (!candKey || candKey === currentKey) return false;
    if (areTitlesSimilar(currentTrack.title, cand.title, 0.8, currentTrack.artist, cand.artist)) {
      return false;
    }
    return true;
  });
}

function matchesPlayedTitle(
  cand: Pick<Track, 'title' | 'artist'>,
  playedNormalizedTitles?: Set<string>
): boolean {
  if (!playedNormalizedTitles || playedNormalizedTitles.size === 0) return false;
  const candKey = normalizeTitleDedupeKey(cand.title, cand.artist);
  if (!candKey) return true;
  if (playedNormalizedTitles.has(candKey)) return true;

  const mashupParts = extractMashupTitleParts(cand.title, cand.artist);
  for (const part of mashupParts) {
    if (playedNormalizedTitles.has(part)) return true;
  }

  for (const playedKey of playedNormalizedTitles) {
    if (areTitlesSimilar(playedKey, cand.title, 0.8, undefined, cand.artist)) {
      return true;
    }
    for (const part of mashupParts) {
      if (areTitlesSimilar(playedKey, part, 0.8)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Strictly excludes 100% of already-played track IDs AND already-played/similar (>80%) titles
 * (plus the currently playing track and mashup sub-parts) to eliminate 2-song loops and same-title re-uploads across Next transitions.
 */
export function filterUnplayedTracks(
  currentTrack: Track,
  candidates: Track[],
  playedTrackIds?: Set<string>,
  playedNormalizedTitles?: Set<string>
): Track[] {
  const currentKey = normalizeTitleDedupeKey(currentTrack.title, currentTrack.artist);
  return candidates.filter((cand) => {
    if (cand.id === currentTrack.id) return false;
    if (playedTrackIds && playedTrackIds.has(cand.id)) return false;
    const candKey = normalizeTitleDedupeKey(cand.title, cand.artist);
    if (!candKey || candKey === currentKey) return false;
    if (areTitlesSimilar(currentTrack.title, cand.title, 0.8, currentTrack.artist, cand.artist)) {
      return false;
    }
    const mashupParts = extractMashupTitleParts(cand.title, cand.artist);
    for (const part of mashupParts) {
      if (part === currentKey || areTitlesSimilar(currentTrack.title, part, 0.8)) {
        return false;
      }
    }
    if (matchesPlayedTitle(cand, playedNormalizedTitles)) return false;
    return true;
  });
}

function diversifyVibeOrder(tracks: Track[]): Track[] {
  if (tracks.length <= 2) return tracks;
  const remaining = [...tracks];
  const ordered: Track[] = [];
  let lastArtistKey = '';

  while (remaining.length > 0) {
    let pickIdx = remaining.findIndex(
      (t) => extractPrimaryArtistKey(t.artist) !== lastArtistKey
    );
    if (pickIdx < 0) pickIdx = 0;
    const [picked] = remaining.splice(pickIdx, 1);
    ordered.push(picked);
    lastArtistKey = extractPrimaryArtistKey(picked.artist);
  }
  return ordered;
}

/**
 * Smart Auto-DJ Queue Builder (1 + 4 Mix, up to 15 upcoming unplayed tracks):
 * - For user playlists (`isCustomPlaylist = true`), preserves playlist order faithfully.
 * - For Search / Beranda (`isCustomPlaylist = false`), excludes 100% of played IDs & >80% similar titles,
 *   incorporates user's Liked Tracks matching the same genre/vibe,
 *   then mixes 1 unplayed track from current/favorite artist + 4 unplayed tracks from varied artists in the same genre/vibe,
 *   repeating up to `maxUpcoming` (15) tracks.
 */
export function buildSmartAutoDjQueue(
  currentTrack: Track,
  rawCandidates: Track[],
  tasteProfile: UserTasteProfile,
  options?: {
    isCustomPlaylist?: boolean;
    playedTrackIds?: Set<string>;
    playedNormalizedTitles?: Set<string>;
    likedTracks?: Track[];
    maxUpcoming?: number;
  }
): Track[] {
  if (options?.isCustomPlaylist) {
    return deduplicateTracks([
      currentTrack,
      ...rawCandidates.filter((t) => t.id !== currentTrack.id),
    ]);
  }

  const maxUpcoming = options?.maxUpcoming ?? 15;
  const currentGenre = inferTrackGenreBucket(currentTrack);
  const currentSubVibe = inferTrackSubVibe(currentTrack);
  const currentRegion = inferTrackRegion(currentTrack);
  const likedTracks = options?.likedTracks || [];
  const likedIdSet = new Set(likedTracks.map((t) => t.id));

  const mergedPool = [...rawCandidates, ...likedTracks];
  const unplayedCandidates = filterUnplayedTracks(
    currentTrack,
    mergedPool,
    options?.playedTrackIds,
    options?.playedNormalizedTitles
  );
  const uniqueByTitle = deduplicateTracksByTitle(
    unplayedCandidates.filter((t) => isCleanQualityTrack(t))
  );

  const topFavoriteArtists = new Set(
    Object.entries(tasteProfile.artistScores)
      .filter(([, sc]) => sc > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([name]) => name)
  );

  const scored = uniqueByTitle.map((cand) => {
    const isSameArtist = artistsOverlap(currentTrack.artist, cand.artist);
    const isFavArtist = splitCleanArtists(cand.artist).some((a) =>
      topFavoriteArtists.has(a)
    );
    const candGenre = inferTrackGenreBucket(cand);
    const candSubVibe = inferTrackSubVibe(cand);
    const candRegion = inferTrackRegion(cand);

    let vibeScore = 0;
    if (candSubVibe === currentSubVibe) vibeScore += 42;
    if (candGenre === currentGenre) vibeScore += 28;
    if (candRegion === currentRegion) vibeScore += 18;
    if (likedIdSet.has(cand.id)) {
      vibeScore += candSubVibe === currentSubVibe || candGenre === currentGenre ? 28 : 10;
    }

    for (const artist of splitCleanArtists(cand.artist)) {
      const aScore = tasteProfile.artistScores[artist] || 0;
      vibeScore += Math.max(-25, Math.min(45, aScore * 1.4));
    }
    const gScore = tasteProfile.genreScores[candGenre] || 0;
    vibeScore += Math.max(-20, Math.min(35, gScore * 0.9));
    vibeScore += Math.min(18, (tasteProfile.regionScores[candRegion] || 0) * 0.25);

    return {
      track: cand,
      isArtistPool: isSameArtist || isFavArtist,
      isSameArtist,
      vibeScore,
    };
  });

  // Partition into 1) current/favorite artist pool and 2) different-artist same-vibe pool
  const artistPool = scored
    .filter((s) => s.isArtistPool)
    .sort((a, b) => {
      if (a.isSameArtist !== b.isSameArtist) return a.isSameArtist ? -1 : 1;
      return b.vibeScore - a.vibeScore;
    })
    .map((s) => s.track);

  const rawVibePool = scored
    .filter((s) => !s.isSameArtist)
    .sort((a, b) => b.vibeScore - a.vibeScore)
    .map((s) => s.track);

  const artistIds = new Set(artistPool.map((t) => t.id));
  const vibePool = diversifyVibeOrder(
    rawVibePool.filter((t) => !artistIds.has(t.id))
  );

  // Interleave strictly: 1 from artistPool + 4 from vibePool per cycle, up to 15 upcoming tracks
  const upcoming: Track[] = [];
  const usedEntries: Array<{ title: string; artist: string; key: string }> = [
    {
      title: currentTrack.title,
      artist: currentTrack.artist,
      key: normalizeTitleDedupeKey(currentTrack.title, currentTrack.artist),
    },
  ];
  let aIdx = 0;
  let vIdx = 0;

  const pushIfUnused = (cand: Track | undefined): boolean => {
    if (!cand) return false;
    const key = normalizeTitleDedupeKey(cand.title, cand.artist);
    if (!key) return false;
    if (isSimilarToAnyTitle(cand, usedEntries, 0.8)) return false;
    usedEntries.push({ title: cand.title, artist: cand.artist, key });
    upcoming.push(cand);
    return true;
  };

  while (upcoming.length < maxUpcoming && (aIdx < artistPool.length || vIdx < vibePool.length)) {
    let addedInCycle = false;

    // 1 track from current/favorite artist
    while (aIdx < artistPool.length && upcoming.length < maxUpcoming) {
      if (pushIfUnused(artistPool[aIdx++])) {
        addedInCycle = true;
        break;
      }
    }

    // 4 tracks from varied artists in the same genre/vibe
    let vibeTaken = 0;
    while (vIdx < vibePool.length && vibeTaken < 4 && upcoming.length < maxUpcoming) {
      if (pushIfUnused(vibePool[vIdx++])) {
        vibeTaken++;
        addedInCycle = true;
      }
    }

    if (!addedInCycle) break;
  }

  return [currentTrack, ...upcoming.slice(0, maxUpcoming)];
}

/**
 * Personalized Soundway Radio Queue Builder (60% Same-Genre Diverse Artists / 40% User Taste Match):
 * - Custom playlists (`isCustomPlaylist = true`) preserve user playlist order faithfully.
 * - Radio mode strictly filters out played IDs, played/similar (>80%) titles, mashups ("x"), covers, live variants, and re-uploads.
 * - Guarantees NO two consecutive tracks share the same primary artist.
 */
export function buildPersonalizedRadioQueue(
  currentTrack: Track,
  rawCandidates: Track[],
  tasteProfile: UserTasteProfile,
  options?: {
    isCustomPlaylist?: boolean;
    playedTrackIds?: Set<string>;
    playedNormalizedTitles?: Set<string>;
    likedTracks?: Track[];
    maxUpcoming?: number;
  }
): Track[] {
  if (options?.isCustomPlaylist) {
    return deduplicateTracks([
      currentTrack,
      ...rawCandidates.filter((t) => t.id !== currentTrack.id),
    ]);
  }

  const maxUpcoming = options?.maxUpcoming ?? 15;
  const currentGenre = inferTrackGenreBucket(currentTrack);
  const currentSubVibe = inferTrackSubVibe(currentTrack);
  const currentRegion = inferTrackRegion(currentTrack);
  const seedDna = classifyTrackDNA(currentTrack);
  const currentBpm = estimateTrackBpm(currentTrack);
  const allowRemix =
    seedDna.languageBucket === 'dj_edm_jj' ||
    seedDna.formatMode === 'dj_remix' ||
    currentSubVibe === 'dj_remix';
  const likedTracks = options?.likedTracks || [];
  const likedIdSet = new Set(likedTracks.map((t) => t.id));
  const recentTasteIds = new Set((tasteProfile.recentTracks || []).map((t) => t.id));

  const mergedPool = [...rawCandidates, ...likedTracks, ...(tasteProfile.recentTracks || [])];
  const unplayedCandidates = filterUnplayedTracks(
    currentTrack,
    mergedPool,
    options?.playedTrackIds,
    options?.playedNormalizedTitles
  ).filter(
    (t) =>
      classifyTrackDNA(t).languageBucket === seedDna.languageBucket &&
      isHitQualityRadioTrack(t, currentTrack) &&
      isCleanQualityTrack(t) &&
      !isMashupOrVariantTitle(t.title, allowRemix)
  );

  const uniqueByTitle = deduplicateTracksByTitle(unplayedCandidates);

  const topTasteArtists = new Set(
    Object.entries(tasteProfile.artistScores)
      .filter(([, sc]) => sc > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([name]) => name.toLowerCase())
  );
  const dominantGenre =
    tasteProfile.dominantGenre ||
    Object.entries(tasteProfile.genreScores)
      .filter(([, sc]) => sc > 0)
      .sort((a, b) => b[1] - a[1])[0]?.[0] ||
    '';

  const scored = uniqueByTitle.map((cand) => {
    const candGenre = inferTrackGenreBucket(cand);
    const candSubVibe = inferTrackSubVibe(cand);
    const candRegion = inferTrackRegion(cand);
    const candBpm = estimateTrackBpm(cand);
    const bpmDiff = Math.abs(candBpm - currentBpm);
    const candArtists = splitCleanArtists(cand.artist).map((a) => a.toLowerCase());
    const isSameArtistAsCurrent = artistsOverlap(currentTrack.artist, cand.artist);

    const sameGenreMatch =
      candSubVibe === currentSubVibe ||
      candGenre === currentGenre ||
      (candRegion === currentRegion && bpmDiff <= 25);

    let artistTasteScore = 0;
    for (const art of splitCleanArtists(cand.artist)) {
      artistTasteScore += tasteProfile.artistScores[art] || 0;
    }

    const isFavArtist = candArtists.some((a) => topTasteArtists.has(a)) || artistTasteScore > 0;
    const isUserTasteCandidate =
      likedIdSet.has(cand.id) ||
      recentTasteIds.has(cand.id) ||
      isFavArtist ||
      (Boolean(dominantGenre) && candGenre === dominantGenre && bpmDiff <= 22);

    let genreScore = 0;
    if (candSubVibe === currentSubVibe) genreScore += 55;
    if (candGenre === currentGenre) genreScore += 32;
    if (candRegion === currentRegion) genreScore += 16;
    genreScore += Math.max(0, 24 - bpmDiff);
    if (isSameArtistAsCurrent) genreScore -= 18; // Strongly prefer varied artists in same genre

    let tasteScore = 0;
    if (likedIdSet.has(cand.id)) tasteScore += 48;
    if (recentTasteIds.has(cand.id)) tasteScore += 28;
    tasteScore += Math.max(-25, Math.min(55, artistTasteScore * 1.5));
    if (dominantGenre && candGenre === dominantGenre) tasteScore += 22;
    if (candSubVibe === currentSubVibe || candGenre === currentGenre) tasteScore += 18;
    tasteScore += Math.max(0, 20 - bpmDiff);
    if (isSameArtistAsCurrent) tasteScore -= 10;

    return {
      track: cand,
      sameGenreMatch,
      isUserTasteCandidate,
      genreScore,
      tasteScore,
    };
  });

  // 60% pool: same genre/sub-vibe varied artists (exclude strict user-taste-only items first, fallback to all)
  const genrePool = diversifyVibeOrder(
    scored
      .filter((s) => s.sameGenreMatch || !s.isUserTasteCandidate)
      .sort((a, b) => b.genreScore - a.genreScore)
      .map((s) => s.track)
  );

  // 40% pool: user taste match (liked, recent completed, top artists, dominant genre + tempo fit)
  const tastePool = diversifyVibeOrder(
    scored
      .filter((s) => s.isUserTasteCandidate)
      .sort((a, b) => b.tasteScore - a.tasteScore)
      .map((s) => s.track)
  );

  const upcoming: Track[] = [];
  const usedIds = new Set<string>([currentTrack.id]);
  const usedEntries: Array<{ title: string; artist: string; key: string }> = [
    {
      title: currentTrack.title,
      artist: currentTrack.artist,
      key: normalizeTitleDedupeKey(currentTrack.title, currentTrack.artist),
    },
  ];
  let lastArtistKey = extractPrimaryArtistKey(currentTrack.artist);

  const takeNextFromPool = (pool: Track[], requireDifferentArtist: boolean): Track | null => {
    for (let i = 0; i < pool.length; i++) {
      const cand = pool[i];
      if (!cand || usedIds.has(cand.id)) continue;
      const candArtistKey = extractPrimaryArtistKey(cand.artist);
      if (requireDifferentArtist && lastArtistKey && candArtistKey === lastArtistKey) {
        continue;
      }
      const key = normalizeTitleDedupeKey(cand.title, cand.artist);
      if (!key || isSimilarToAnyTitle(cand, usedEntries, 0.8)) continue;
      const mashupParts = extractMashupTitleParts(cand.title, cand.artist);
      if (
        mashupParts.some((part) =>
          usedEntries.some((ex) => ex.key === part || areTitlesSimilar(ex.title, part, 0.8))
        )
      ) {
        continue;
      }
      usedIds.add(cand.id);
      usedEntries.push({ title: cand.title, artist: cand.artist, key });
      lastArtistKey = candArtistKey;
      return cand;
    }
    return null;
  };

  // Strict 3:2 interleaving (60% Same-Genre Diverse : 40% User Taste Match)
  const fallbackAllPool = scored
    .sort((a, b) => Math.max(b.genreScore, b.tasteScore) - Math.max(a.genreScore, a.tasteScore))
    .map((s) => s.track);

  while (upcoming.length < maxUpcoming) {
    let addedInCycle = false;

    // 3 tracks from Same-Genre Diverse Pool (60%)
    for (let g = 0; g < 3 && upcoming.length < maxUpcoming; g++) {
      const picked =
        takeNextFromPool(genrePool, true) ||
        takeNextFromPool(tastePool, true) ||
        takeNextFromPool(fallbackAllPool, true);
      if (picked) {
        upcoming.push(picked);
        addedInCycle = true;
      }
    }

    // 2 tracks from User Taste Match Pool (40%)
    for (let u = 0; u < 2 && upcoming.length < maxUpcoming; u++) {
      const picked =
        takeNextFromPool(tastePool, true) ||
        takeNextFromPool(genrePool, true) ||
        takeNextFromPool(fallbackAllPool, true);
      if (picked) {
        upcoming.push(picked);
        addedInCycle = true;
      }
    }

    if (!addedInCycle) {
      // Final safety pass if remaining candidate all shares one artist
      const lastResort =
        takeNextFromPool(genrePool, false) ||
        takeNextFromPool(tastePool, false) ||
        takeNextFromPool(fallbackAllPool, false);
      if (!lastResort) break;
      upcoming.push(lastResort);
    }
  }

  return [currentTrack, ...upcoming.slice(0, maxUpcoming)];
}

/**
 * Fetches fresh Smart Radio candidates from iTunes Related Artists / Genre Top Tracks
 * AND Piped Music Mix matching the current song's exact sub-vibe (different unplayed song titles!) + user's liked taste.
 */
export async function fetchSmartAutoDjExpansion(
  currentTrack: Track,
  tasteProfile: UserTasteProfile,
  existingQueue: Track[],
  options?: {
    playedTrackIds?: Set<string>;
    playedNormalizedTitles?: Set<string>;
    likedTracks?: Track[];
  }
): Promise<Track[]> {
  const likedTracks = options?.likedTracks || [];
  const queries = getRelatedGenreArtistsAndQueries(currentTrack, tasteProfile, likedTracks).slice(
    0,
    6
  );

  if (queries.length === 0) return [];

  const primaryArtist = splitCleanArtists(currentTrack.artist)[0] || currentTrack.artist.trim();
  const mixQuery = primaryArtist ? `${primaryArtist} lagu mix` : '';

  const seedDna = classifyTrackDNA(currentTrack);
  const searchCountry =
    seedDna.languageBucket === 'japan'
      ? 'JP'
      : seedDna.languageBucket === 'korea'
      ? 'KR'
      : seedDna.languageBucket === 'western'
      ? 'US'
      : 'ID';

  const [itunesSettled, pipedMixRes] = await Promise.all([
    Promise.allSettled(queries.map((q) => searchItunesMetadata(q, 10, searchCountry === 'US' ? 'US' : 'ID'))),
    mixQuery ? searchPiped(mixQuery, 8).catch(() => [] as Track[]) : Promise.resolve([] as Track[]),
  ]);

  const itunesTracks = itunesSettled
    .filter((r): r is PromiseFulfilledResult<Track[]> => r.status === 'fulfilled')
    .flatMap((r) => r.value.filter((t) => isCleanQualityTrack(t)))
    .filter(
      (t) =>
        classifyTrackDNA(t).languageBucket === seedDna.languageBucket &&
        isHitQualityRadioTrack(t, currentTrack)
    );

  const cleanedPipedMix = pipedMixRes
    .map((t) => {
      const parsed = cleanPlaylistTrackTitleAndArtist(t.title, t.artist);
      return { ...t, title: parsed.title, artist: parsed.artist };
    })
    .filter(
      (t) =>
        isCleanQualityTrack(t) &&
        classifyTrackDNA(t).languageBucket === seedDna.languageBucket &&
        isHitQualityRadioTrack(t, currentTrack)
    );

  return buildPersonalizedRadioQueue(
    currentTrack,
    [...existingQueue, ...itunesTracks, ...cleanedPipedMix],
    tasteProfile,
    {
      isCustomPlaylist: false,
      playedTrackIds: options?.playedTrackIds,
      playedNormalizedTitles: options?.playedNormalizedTitles,
      likedTracks,
      maxUpcoming: 15,
    }
  );
}

export interface QueueNavigationResult {
  nextIndex: number;
  nextTrack: Track;
  shouldTopUpTail: boolean;
  appendedFallbackTracks?: Track[];
  didWrapReset?: boolean;
}

export function resolveNextQueueStep(params: {
  queue: Track[];
  currentTrack: Track | null;
  currentIndex: number;
  isCustomPlaylist: boolean;
  fallbackPool?: Track[];
  playedTrackIds?: Set<string>;
  playedNormalizedTitles?: Set<string>;
}): QueueNavigationResult | null {
  const {
    queue,
    currentTrack,
    currentIndex,
    isCustomPlaylist,
    fallbackPool = [],
    playedTrackIds,
    playedNormalizedTitles,
  } = params;
  if (queue.length === 0) return null;

  if (!currentTrack) {
    const first = queue[0];
    return {
      nextIndex: 0,
      nextTrack: first,
      shouldTopUpTail: !isCustomPlaylist && queue.length - 1 < 3,
    };
  }

  let resolvedCurIdx = currentIndex;
  if (
    resolvedCurIdx < 0 ||
    resolvedCurIdx >= queue.length ||
    queue[resolvedCurIdx]?.id !== currentTrack.id
  ) {
    resolvedCurIdx = queue.findIndex((t) => t.id === currentTrack.id);
  }

  const candidateStartIdx = resolvedCurIdx >= 0 ? resolvedCurIdx + 1 : 0;

  if (isCustomPlaylist) {
    if (candidateStartIdx < queue.length) {
      return {
        nextIndex: candidateStartIdx,
        nextTrack: queue[candidateStartIdx],
        shouldTopUpTail: false,
      };
    }
    return {
      nextIndex: 0,
      nextTrack: queue[0],
      shouldTopUpTail: false,
    };
  }

  const seedDna = classifyTrackDNA(currentTrack);
  for (let i = candidateStartIdx; i < queue.length; i++) {
    const cand = queue[i];
    if (!cand || cand.id === currentTrack.id) continue;
    if (classifyTrackDNA(cand).languageBucket !== seedDna.languageBucket) continue;
    if (!isHitQualityRadioTrack(cand, currentTrack)) continue;
    if (playedTrackIds && playedTrackIds.has(cand.id)) continue;
    if (areTitlesSimilar(currentTrack.title, cand.title, 0.8, currentTrack.artist, cand.artist)) {
      continue;
    }
    if (matchesPlayedTitle(cand, playedNormalizedTitles)) continue;

    const remainingUpcoming = queue.length - 1 - i;
    return {
      nextIndex: i,
      nextTrack: cand,
      shouldTopUpTail: remainingUpcoming < 3,
    };
  }

  const existingIds = new Set(queue.map((t) => t.id));
  const existingEntries = queue.map((t) => ({
    title: t.title,
    artist: t.artist,
    key: normalizeTitleDedupeKey(t.title, t.artist),
  }));
  const freshFallback = filterUnplayedTracks(
    currentTrack,
    fallbackPool,
    playedTrackIds,
    playedNormalizedTitles
  ).filter((cand) => {
    if (existingIds.has(cand.id)) return false;
    if (classifyTrackDNA(cand).languageBucket !== seedDna.languageBucket) return false;
    if (!isHitQualityRadioTrack(cand, currentTrack)) return false;
    return !isSimilarToAnyTitle(cand, existingEntries, 0.8);
  });

  if (freshFallback.length > 0) {
    const appended = deduplicateTracksByTitle(freshFallback).slice(0, 10);
    const nextTrack = appended[0];
    const remainingUpcoming = appended.length - 1;
    return {
      nextIndex: queue.length,
      nextTrack,
      shouldTopUpTail: remainingUpcoming < 3,
      appendedFallbackTracks: appended,
    };
  }

  const nonSameTitleFallback = queue.find(
    (t) =>
      t.id !== currentTrack.id &&
      classifyTrackDNA(t).languageBucket === seedDna.languageBucket &&
      isHitQualityRadioTrack(t, currentTrack) &&
      !areTitlesSimilar(currentTrack.title, t.title, 0.8, currentTrack.artist, t.artist)
  );
  const sameRegionQueueTrack =
    nonSameTitleFallback ||
    queue.find((t) => t.id !== currentTrack.id && classifyTrackDNA(t).languageBucket === seedDna.languageBucket);
  if (!sameRegionQueueTrack) {
    return null;
  }
  const resetIdx = queue.findIndex((t) => t.id === sameRegionQueueTrack.id);

  return {
    nextIndex: resetIdx >= 0 ? resetIdx : 0,
    nextTrack: sameRegionQueueTrack,
    shouldTopUpTail: true,
    didWrapReset: true,
  };
}

export function resolvePrevQueueStep(params: {
  queue: Track[];
  currentTrack: Track | null;
  currentIndex: number;
}): { prevIndex: number; prevTrack: Track; wasAtStart: boolean } | null {
  const { queue, currentTrack, currentIndex } = params;
  if (queue.length === 0) return null;

  if (!currentTrack) {
    return { prevIndex: 0, prevTrack: queue[0], wasAtStart: true };
  }

  let resolvedCurIdx = currentIndex;
  if (
    resolvedCurIdx < 0 ||
    resolvedCurIdx >= queue.length ||
    queue[resolvedCurIdx]?.id !== currentTrack.id
  ) {
    resolvedCurIdx = queue.findIndex((t) => t.id === currentTrack.id);
  }

  if (resolvedCurIdx > 0) {
    const prevIndex = resolvedCurIdx - 1;
    return { prevIndex, prevTrack: queue[prevIndex], wasAtStart: false };
  }

  const wrapIdx = queue.length - 1;
  return { prevIndex: wrapIdx, prevTrack: queue[wrapIdx], wasAtStart: true };
}

export function appendRecommendationsToQueueTail(
  currentQueue: Track[],
  recommendations: Track[],
  options?: {
    playedTrackIds?: Set<string>;
    playedNormalizedTitles?: Set<string>;
    maxTotalLength?: number;
  }
): Track[] {
  const maxTotal = options?.maxTotalLength ?? 30;
  if (currentQueue.length >= maxTotal || recommendations.length === 0) {
    return currentQueue;
  }

  const existingIds = new Set(currentQueue.map((t) => t.id));
  const existingEntries = currentQueue.map((t) => ({
    title: t.title,
    artist: t.artist,
    key: normalizeTitleDedupeKey(t.title, t.artist),
  }));

  const additions: Track[] = [];
  for (const cand of recommendations) {
    if (currentQueue.length + additions.length >= maxTotal) break;
    if (existingIds.has(cand.id)) continue;
    if (options?.playedTrackIds?.has(cand.id)) continue;
    if (matchesPlayedTitle(cand, options?.playedNormalizedTitles)) continue;
    const titleKey = normalizeTitleDedupeKey(cand.title, cand.artist);
    if (!titleKey) continue;
    if (isSimilarToAnyTitle(cand, existingEntries, 0.8)) continue;
    existingIds.add(cand.id);
    existingEntries.push({ title: cand.title, artist: cand.artist, key: titleKey });
    additions.push(cand);
  }

  return additions.length > 0 ? [...currentQueue, ...additions] : currentQueue;
}

function artistsOverlap(a: string, b: string): boolean {
  const partsA = splitArtistCredits(a).map((p) => normalizeMatchText(p)).filter(Boolean);
  const partsB = splitArtistCredits(b).map((p) => normalizeMatchText(p)).filter(Boolean);
  if (partsA.length === 0 || partsB.length === 0) return false;
  return partsA.some((pa) =>
    partsB.some((pb) => pa === pb || (pa.length >= 3 && pb.includes(pa)) || (pb.length >= 3 && pa.includes(pb)))
  );
}

const DEMOTED_VERSION_RULES: Array<{ label: string; queryRe: RegExp; trackRe: RegExp }> = [
  {
    label: 'cover',
    queryRe: /\b(cover|covers|dinyanyikan ulang|postmodern jukebox|vitamin string|boyce avenue|kidz bop|acoustic guitar version)\b/i,
    trackRe: /\b(cover|cover by|originally performed by|lullaby version|postmodern jukebox|vitamin string quartet|kidz bop|sing2piano|made famous by)\b/i,
  },
  {
    label: 'karaoke',
    queryRe: /\bkaraoke\b/i,
    trackRe: /\bkaraoke\b/i,
  },
  {
    label: 'tribute',
    queryRe: /\btribute\b/i,
    trackRe: /\b(tribute|tribute to|in the style of|made famous by)\b/i,
  },
  {
    label: 'instrumental',
    queryRe: /\binstrumental\b/i,
    trackRe: /\binstrumental\b/i,
  },
  {
    label: 'ringtone',
    queryRe: /\bringtone\b/i,
    trackRe: /\bringtone\b/i,
  },
  {
    label: '8-bit',
    queryRe: /\b8[\s-]?bit\b/i,
    trackRe: /\b8[\s-]?bit\b/i,
  },
];

const SECONDARY_MODIFIER_RE =
  /\b(acoustic|akustik|unplugged|live|remix|rmx|dj|sped\s*up|speed\s*up|slowed|reverb|nightcore|8d audio|music box|lullaby|demo|mashup|medley|edit|koplo|jedag|jedug|breakbeat|funkot)\b/i;

const HARD_GARBAGE_SEARCH_RE =
  /\b(karaoke|minus[\s-]*one|no[\s-]*vocals?|without[\s-]*vocals?|off[\s-]*vocal|backing[\s-]*track|ringtone|lullaby|music[\s-]*box|8[\s-]*bit|piano[\s-]*tribute|tribute[\s-]*to|in[\s-]*the[\s-]*style[\s-]*of|made[\s-]*famous[\s-]*by|originally[\s-]*performed[\s-]*by|sing2piano|kidz\s*bop|rockabye\s*baby)\b/i;

const REGIONAL_OR_WESTERN_DISCOVERY_RE =
  /\b(dangdut|koplo|campursari|jawa|sunda|pop sunda|lagu sunda|lagu jawa|minang|batak|lagu timur|denny caknan|happy asmara|ndarboy|guyon waton|didi kempot)\b/i;

interface SearchQueryIntent {
  wantsRemixOrDj: boolean;
  wantsSpedOrSlowed: boolean;
  wantsAcousticOrLive: boolean;
  wantsKaraoke: boolean;
  wantsInstrumental: boolean;
  wantsCover: boolean;
  wantsTribute: boolean;
  wantsRingtone: boolean;
  wantsEightBit: boolean;
  wantsShortClip: boolean;
  wantsIndonesianRegional: boolean;
}

function detectSearchQueryIntent(rawQuery: string): SearchQueryIntent {
  const q = (rawQuery || '').toLowerCase();
  return {
    wantsRemixOrDj:
      /\b(dj|jedag[\s-]?jedug|jedag|jj|breakbeat|funkot|dugem|remix|rmx|koplo|bootleg|club\s*mix|party\s*mix|bass\s*horeg|horeg|slowbass)\b/i.test(
        q
      ),
    wantsSpedOrSlowed: /\b(sped[\s-]?up|speed[\s-]?up|nightcore|slowed|reverb|8d)\b/i.test(q),
    wantsAcousticOrLive:
      /\b(acoustic|akustik|unplugged|live(?:\s+(?:session|performance|version|at|in))?)\b/i.test(q),
    wantsKaraoke: /\bkaraoke\b/i.test(q),
    wantsInstrumental: /\binstrumental\b/i.test(q),
    wantsCover: /\b(cover|covers|dinyanyikan ulang)\b/i.test(q),
    wantsTribute: /\btribute\b/i.test(q),
    wantsRingtone: /\bringtone\b/i.test(q),
    wantsEightBit: /\b8[\s-]?bit\b/i.test(q),
    wantsShortClip: /\b(intro|interlude|skit|outro|short|cuplikan)\b/i.test(q),
    wantsIndonesianRegional: REGIONAL_OR_WESTERN_DISCOVERY_RE.test(q),
  };
}

function isSearchGarbageTrack(
  track: Pick<Track, 'title' | 'artist' | 'duration' | 'artworkUrl'>,
  rawQuery: string
): boolean {
  const combined = `${track.title} ${track.artist}`;
  const intent = detectSearchQueryIntent(rawQuery);
  const minDur = intent.wantsShortClip ? 25 : 65;
  if (typeof track.duration === 'number' && track.duration > 0 && (track.duration < minDur || track.duration > 480)) {
    return true;
  }
  if (!intent.wantsKaraoke && /\bkaraoke\b/i.test(combined)) return true;
  if (!intent.wantsInstrumental && /\b(instrumental|instrumen|minus[\s-]*one|no[\s-]*vocals?|without[\s-]*vocals?|off[\s-]*vocal|backing[\s-]*track)\b/i.test(combined)) {
    return true;
  }
  if (!intent.wantsRingtone && /\bringtone\b/i.test(combined)) return true;
  if (!intent.wantsEightBit && /\b8[\s-]?bit\b/i.test(combined)) return true;
  if (!intent.wantsTribute && /\b(tribute\s+to|piano\s+tribute|in\s+the\s+style\s+of|made\s+famous\s+by|originally\s+performed\s+by|sing2piano|kidz\s*bop|rockabye\s*baby)\b/i.test(combined)) {
    return true;
  }
  if (!intent.wantsCover && (/\bcover\s+by\b/i.test(combined) || /\(\s*cover(?:\s+version)?\s*\)/i.test(combined) || /\b(?:cover\s+version)\b/i.test(combined))) {
    return true;
  }
  if (!intent.wantsSpedOrSlowed && /\b(music\s+box|lullaby(?:\s+version)?)\b/i.test(combined)) {
    return true;
  }
  if (
    HARD_GARBAGE_SEARCH_RE.test(combined) &&
    !intent.wantsKaraoke &&
    !intent.wantsInstrumental &&
    !intent.wantsTribute &&
    !intent.wantsCover &&
    !intent.wantsRingtone &&
    !intent.wantsEightBit
  ) {
    return true;
  }
  if (
    /\b(siaran\s*ulang|siaran\s*langsung|podcast|full\s*album|mixtape|kompilasi|compilation|reaction|1\s*jam|nonstop|kumpulan\s*lagu|parodi|parody)\b/i.test(
      combined
    )
  ) {
    return true;
  }
  return false;
}

function extractSearchTitleCoreAndVersion(rawTitle: string): {
  coreTitle: string;
  versionTag: string;
} {
  let clean = decodeHtmlEntitiesPlain(rawTitle);
  const versionTags: string[] = [];
  if (/\b(remix|rmx|jedag[\s-]?jedug|breakbeat|funkot|koplo|club\s*mix|bootleg)\b/i.test(clean)) {
    versionTags.push('remix');
  }
  if (/\b(sped[\s-]?up|speed[\s-]?up|nightcore)\b/i.test(clean)) versionTags.push('sped_up');
  if (/\b(slowed|reverb)\b/i.test(clean)) versionTags.push('slowed');
  if (/\b(acoustic|akustik|unplugged)\b/i.test(clean)) versionTags.push('acoustic');
  if (/\blive(?:\s+(?:session|performance|version|at|in))?\b/i.test(clean)) versionTags.push('live');
  if (/\bkaraoke\b/i.test(clean)) versionTags.push('karaoke');
  if (/\binstrumental\b/i.test(clean)) versionTags.push('instrumental');
  if (/\bcover\b/i.test(clean)) versionTags.push('cover');

  clean = clean
    .replace(/\((?:feat\.?|ft\.?|featuring|with)\s+[^)]*\)/gi, ' ')
    .replace(/\[(?:feat\.?|ft\.?|featuring|with)\s+[^\]]*\]/gi, ' ')
    .replace(/\((?:remastered(?:\s*\d{4})?|deluxe(?:\s*(?:edition|version))?|expanded(?:\s*(?:edition|version))?|special(?:\s*(?:edition|version))?|bonus\s*track(?:\s*version)?|radio\s*edit|single\s*version|album\s*version|clean|explicit|official\s*(?:music\s*)?(?:video|audio|lyric\s*video)|lyrics?|audio|mv|visualizer|original\s*motion\s*picture\s*soundtrack|from\s*"[^"]+")[^)]*\)/gi, ' ')
    .replace(/\[(?:remastered(?:\s*\d{4})?|deluxe(?:\s*(?:edition|version))?|explicit|clean|official\s*(?:audio|video|mv)?|lyrics?)\]/gi, ' ')
    .replace(/\s+[-–—]\s+(?:single|ep|remaster(?:ed)?(?:\s*\d{4})?|radio\s*edit|official\s*(?:audio|video)).*$/i, ' ')
    .replace(/\b(?:feat\.?|ft\.?|featuring)\s+.+$/i, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const coreTitle =
    normalizeMatchText(clean.replace(/\(.*?\)|\[.*?\]/g, ' ')) ||
    normalizeMatchText(clean);
  return {
    coreTitle: coreTitle || normalizeMatchText(rawTitle),
    versionTag: versionTags.length > 0 ? versionTags.join('+') : 'studio',
  };
}

function getSearchArtistIdentitySets(track: Pick<Track, 'title' | 'artist'>): {
  primary: string;
  sortedKey: string;
  tokens: string[];
} {
  const fromArtist = splitArtistCredits(track.artist)
    .map((p) => normalizeMatchText(p))
    .filter(Boolean);
  const featMatches = Array.from(
    track.title.matchAll(/(?:feat\.?|ft\.?|featuring|with)\s+([^)\]]+)/gi)
  ).flatMap((m) =>
    splitArtistCredits(m[1]).map((p) => normalizeMatchText(p)).filter(Boolean)
  );
  const unique = Array.from(new Set([...fromArtist, ...featMatches]));
  const primary = fromArtist[0] || unique[0] || normalizeMatchText(track.artist);
  const sortedKey = [...unique].sort().join('|');
  return { primary, sortedKey, tokens: unique };
}

function mergeTwoSearchTracks(existing: Track, incoming: Track): Track {
  const scoreMeta = (t: Track): number => {
    let s = 0;
    if (t.source === 'itunes') s += 40;
    else if (t.source === 'deezer') s += 38;
    else s += 15;
    if (t.artworkUrl?.includes('mzstatic.com')) s += 20;
    else if (t.artworkUrl?.includes('dzcdn.net')) s += 18;
    else if (t.artworkUrl?.startsWith('https://')) s += 10;
    if ((t.featuredArtists?.length || 0) > 0 || /&|,/.test(t.artist)) s += 12;
    if (t.officialDuration && t.officialDuration >= 65) s += 8;
    return s;
  };

  const primaryTrack = scoreMeta(incoming) > scoreMeta(existing) ? incoming : existing;
  const secondaryTrack = primaryTrack === existing ? incoming : existing;

  const mergedVideoIds: string[] = [];
  for (const id of [
    ...(existing.candidateVideoIds || []),
    ...(existing.pipedVideoId ? [existing.pipedVideoId] : []),
    ...(incoming.candidateVideoIds || []),
    ...(incoming.pipedVideoId ? [incoming.pipedVideoId] : []),
  ]) {
    if (id && !mergedVideoIds.includes(id)) mergedVideoIds.push(id);
  }

  const bestArtwork =
    [existing.artworkUrl, incoming.artworkUrl].find((u) => u && u.includes('mzstatic.com')) ||
    [existing.artworkUrl, incoming.artworkUrl].find((u) => u && u.includes('dzcdn.net')) ||
    primaryTrack.artworkUrl ||
    secondaryTrack.artworkUrl;

  const bestArtistCredit =
    splitArtistCredits(incoming.artist).length > splitArtistCredits(existing.artist).length
      ? incoming.artist
      : primaryTrack.artist;
  const credits = buildArtistCreditFields(bestArtistCredit);

  const maxDeezerRank = Math.max(existing.deezerRank || 0, incoming.deezerRank || 0) || undefined;
  const bestDeezerTop =
    existing.deezerTopPosition && incoming.deezerTopPosition
      ? Math.min(existing.deezerTopPosition, incoming.deezerTopPosition)
      : existing.deezerTopPosition || incoming.deezerTopPosition;
  const maxListeners = Math.max(existing.listeners || 0, incoming.listeners || 0) || undefined;
  const bestDur =
    primaryTrack.officialDuration ||
    primaryTrack.duration ||
    secondaryTrack.officialDuration ||
    secondaryTrack.duration ||
    200;

  const primaryIsStudio = primaryTrack.source !== 'piped';
  const secondaryIsPiped = secondaryTrack.source === 'piped';
  const secondaryDurMismatch =
    primaryIsStudio &&
    secondaryIsPiped &&
    bestDur > 45 &&
    secondaryTrack.duration > 45 &&
    Math.abs(secondaryTrack.duration - bestDur) > 20;

  const filteredMergedVideoIds = secondaryDurMismatch
    ? mergedVideoIds.filter((id) => id !== secondaryTrack.pipedVideoId)
    : mergedVideoIds;

  return {
    ...primaryTrack,
    ...credits,
    artworkUrl: bestArtwork,
    streamUrl: '',
    duration: bestDur,
    officialDuration: primaryTrack.officialDuration || secondaryTrack.officialDuration || bestDur,
    ...(filteredMergedVideoIds.length > 0
      ? {
          pipedVideoId:
            primaryTrack.pipedVideoId ||
            (!secondaryDurMismatch ? secondaryTrack.pipedVideoId : undefined) ||
            filteredMergedVideoIds[0],
          candidateVideoIds: filteredMergedVideoIds,
        }
      : {}),
    ...(existing.jiosaavnId || incoming.jiosaavnId
      ? { jiosaavnId: existing.jiosaavnId || incoming.jiosaavnId }
      : {}),
    ...(maxDeezerRank ? { deezerRank: maxDeezerRank } : {}),
    ...(bestDeezerTop ? { deezerTopPosition: bestDeezerTop } : {}),
    ...(maxListeners ? { listeners: maxListeners } : {}),
    ...(primaryTrack.releaseDate || secondaryTrack.releaseDate
      ? { releaseDate: primaryTrack.releaseDate || secondaryTrack.releaseDate }
      : {}),
    ...(primaryTrack.genre || secondaryTrack.genre
      ? { genre: primaryTrack.genre || secondaryTrack.genre }
      : {}),
  };
}

function mergeSearchCandidatesWithConsensus(
  taggedCandidates: Array<{ track: Track; origin: 'itunes_id' | 'itunes_us' | 'deezer' | 'ytmusic' | 'jiosaavn' | 'piped' | 'server' }>
): Array<{ track: Track; sourceCount: number }> {
  interface Cluster {
    coreTitle: string;
    versionTag: string;
    primaryArtist: string;
    sortedArtists: string;
    artistTokens: string[];
    track: Track;
    origins: Set<string>;
  }

  const byCoreTitle = new Map<string, Cluster[]>();
  const allClusters: Cluster[] = [];

  for (const { track, origin } of taggedCandidates) {
    if (!track.title || !track.artist) continue;
    const { coreTitle, versionTag } = extractSearchTitleCoreAndVersion(track.title);
    if (!coreTitle) continue;
    const artistMeta = getSearchArtistIdentitySets(track);
    if (!artistMeta.primary) continue;

    const bucketKey = `${coreTitle}::${versionTag}`;
    const existingList = byCoreTitle.get(bucketKey) || [];
    const matched = existingList.find((c) => {
      const durDiff =
        c.track.duration > 0 && track.duration > 0
          ? Math.abs(c.track.duration - track.duration)
          : 0;
      if (durDiff > 15) return false;
      if (c.sortedArtists === artistMeta.sortedKey) return true;
      if (c.primaryArtist === artistMeta.primary) {
        return (
          c.artistTokens.some((t) => artistMeta.tokens.includes(t)) ||
          durDiff <= 6
        );
      }
      const overlapCount = c.artistTokens.filter((t) => artistMeta.tokens.includes(t)).length;
      return overlapCount >= 1 && (c.artistTokens.length === artistMeta.tokens.length || durDiff <= 4);
    });

    if (!matched) {
      const created: Cluster = {
        coreTitle,
        versionTag,
        primaryArtist: artistMeta.primary,
        sortedArtists: artistMeta.sortedKey,
        artistTokens: artistMeta.tokens,
        track: { ...track, streamUrl: '' },
        origins: new Set([origin === 'server' ? track.source : origin]),
      };
      existingList.push(created);
      byCoreTitle.set(bucketKey, existingList);
      allClusters.push(created);
    } else {
      matched.track = mergeTwoSearchTracks(matched.track, track);
      matched.origins.add(origin === 'server' ? track.source : origin);
      const updatedArtistMeta = getSearchArtistIdentitySets(matched.track);
      matched.artistTokens = updatedArtistMeta.tokens;
      matched.sortedArtists = updatedArtistMeta.sortedKey;
    }
  }

  return allClusters.map((c) => ({
    track: {
      ...c.track,
      sourceCount: Math.max(c.track.sourceCount || 0, c.origins.size),
    },
    sourceCount: Math.max(c.track.sourceCount || 0, c.origins.size),
  }));
}

function getCachedViralRankLookup(): Map<string, number> {
  const rankMap = new Map<string, number>();
  const registerList = (list?: Track[], baseOffset = 0) => {
    if (!Array.isArray(list)) return;
    list.forEach((t, idx) => {
      const rank = baseOffset + idx + 1;
      const key = buildTrackDedupeKey(t.title, t.artist);
      if (key && (!rankMap.has(key) || rank < (rankMap.get(key) || 999))) {
        rankMap.set(key, rank);
      }
      const coreKey = `${extractSearchTitleCoreAndVersion(t.title).coreTitle}::${extractPrimaryArtistKey(t.artist)}`;
      if (coreKey && (!rankMap.has(coreKey) || rank < (rankMap.get(coreKey) || 999))) {
        rankMap.set(coreKey, rank);
      }
    });
  };

  try {
    const memViral = moodChartCache.get('Viral TikTok')?.tracks;
    registerList(memViral, 0);
    const snap = readLiveHomeSnapshot();
    if (snap) {
      registerList(snap.allRankedTracks, 0);
      registerList(snap.moodTracks?.['Viral TikTok'], 0);
      registerList(snap.youtubeTrending, 5);
      registerList(snap.crossPlatformHits, 5);
    }
    const storedMulti = readStoredMultiCharts();
    if (storedMulti?.data) {
      registerList(storedMulti.data.allRankedTracks, 0);
      registerList(storedMulti.data.consensusTop9, 0);
      registerList(storedMulti.data.crossPlatformHits, 5);
    }
  } catch {
    // ignore storage lookup errors cleanly
  }
  return rankMap;
}

export function isDemotedNonOriginalTrack(
  track: Pick<Track, 'title' | 'artist'>,
  rawQuery: string
): boolean {
  const combined = `${track.title} ${track.artist}`;
  return DEMOTED_VERSION_RULES.some(
    (rule) => !rule.queryRe.test(rawQuery) && rule.trackRe.test(combined)
  );
}

function findLastFmListenerCount(
  track: Track,
  lastFmMatches: LastFmTrackMatch[],
  isModifiedOrDemoted: boolean
): number {
  let maxListeners = track.listeners && track.listeners > 0 ? track.listeners : 0;
  if (lastFmMatches.length === 0) return maxListeners;

  const titleNorm = normalizeMatchText(track.title);
  const titleBaseNorm = normalizeMatchText(
    track.title.replace(/\(.*?\)|\[.*?\]/g, ' ')
  );
  const artistKey = extractPrimaryArtistKey(track.artist);
  const fullArtistNorm = normalizeMatchText(track.artist);

  for (const match of lastFmMatches) {
    const exactTitleMatch = match.titleNorm === titleNorm;
    const baseTitleMatch = Boolean(titleBaseNorm) && match.titleNorm === titleBaseNorm;
    if (!exactTitleMatch && !baseTitleMatch) continue;
    if (!exactTitleMatch && isModifiedOrDemoted) continue;

    const artistMatches =
      artistsOverlap(track.artist, match.artist) ||
      match.artistNorm === artistKey ||
      (match.artistNorm.length >= 3 && fullArtistNorm.includes(match.artistNorm)) ||
      (artistKey.length >= 3 && match.artistNorm.includes(artistKey));
    if (artistMatches && match.listeners > maxListeners) {
      maxListeners = match.listeners;
    }
  }

  return maxListeners;
}

export interface SearchRankingOptions {
  lastFmMatches?: LastFmTrackMatch[];
  idRanks?: Map<string, number>;
  usRanks?: Map<string, number>;
  lyricMatchKeys?: Set<string>;
  viralRanks?: Map<string, number>;
}

export function rankSearchResults(
  tracks: Track[],
  rawQuery: string,
  options?: SearchRankingOptions
): Track[] {
  const queryNorm = normalizeMatchText(rawQuery);
  const queryWords = queryNorm.split(' ').filter(Boolean);
  const queryIntent = detectSearchQueryIntent(rawQuery);
  const queryHasSecondaryModifier = SECONDARY_MODIFIER_RE.test(rawQuery);
  const queryHasMashup = MASHUP_OR_MEDLEY_TITLE_RE.test(rawQuery);
  const lastFmMatches = options?.lastFmMatches || [];
  const idRanks = options?.idRanks;
  const usRanks = options?.usRanks;
  const lyricMatchKeys = options?.lyricMatchKeys;
  const viralRanks = options?.viralRanks ?? getCachedViralRankLookup();
  const hasMatchedArtistCatalog =
    tracks.filter((t) => typeof t.deezerTopPosition === 'number' && t.deezerTopPosition > 0).length >= 5;

  const byTitleArtist = new Map<
    string,
    { track: Track; score: number; demoted: boolean }
  >();

  tracks.forEach((track, idx) => {
    const { coreTitle, versionTag } = extractSearchTitleCoreAndVersion(track.title);
    const titleNorm = normalizeMatchText(track.title);
    const titleBaseNorm = coreTitle || normalizeMatchText(track.title.replace(/\(.*?\)|\[.*?\]/g, ' '));
    const artistMeta = getSearchArtistIdentitySets(track);
    const artistKey = artistMeta.primary || extractPrimaryArtistKey(track.artist);
    const fullArtistNorm = normalizeMatchText(track.artist);
    const dedupeKey = `${titleBaseNorm}::${versionTag}::${artistMeta.sortedKey || artistKey}`;
    const viralLookupKey = buildTrackDedupeKey(track.title, track.artist);
    const coreViralLookupKey = `${titleBaseNorm}::${artistKey}`;

    const isDemoted = isDemotedNonOriginalTrack(track, rawQuery);
    const trackCombined = `${track.title} ${track.artist}`;
    const hasSecondaryModifier =
      !queryHasSecondaryModifier &&
      SECONDARY_MODIFIER_RE.test(trackCombined);
    const isUnwantedMashup =
      !queryHasMashup && MASHUP_OR_MEDLEY_TITLE_RE.test(track.title);
    const isCleanStudio = !isDemoted && !hasSecondaryModifier && !isUnwantedMashup;

    const trackMatchesRequestedModifier =
      (queryIntent.wantsRemixOrDj && /\b(dj|jedag|jedug|breakbeat|funkot|remix|rmx|koplo|club\s*mix)\b/i.test(trackCombined)) ||
      (queryIntent.wantsSpedOrSlowed && /\b(sped[\s-]?up|speed[\s-]?up|slowed|reverb|nightcore|8d)\b/i.test(trackCombined)) ||
      (queryIntent.wantsAcousticOrLive && /\b(acoustic|akustik|unplugged|live)\b/i.test(trackCombined)) ||
      (queryIntent.wantsKaraoke && /\bkaraoke\b/i.test(trackCombined)) ||
      (queryIntent.wantsCover && /\bcover\b/i.test(trackCombined)) ||
      (queryIntent.wantsInstrumental && /\binstrumental\b/i.test(trackCombined));

    let score = 0;

    // 1. Live Cached Viral Chart Boost (0 extra network bytes)
    const liveViralRank = viralRanks.get(viralLookupKey) ?? viralRanks.get(coreViralLookupKey);
    if (typeof liveViralRank === 'number' && !isDemoted) {
      if (liveViralRank <= 10) score += 420;
      else if (liveViralRank <= 30) score += 260;
      else if (liveViralRank <= 60) score += 150;
    }

    // 2. Official Deezer Popularity (Artist /top rank + global track rank)
    if (typeof track.deezerTopPosition === 'number' && track.deezerTopPosition > 0 && !isDemoted) {
      const pos = track.deezerTopPosition;
      const topBoost =
        pos === 1
          ? 320
          : pos <= 5
          ? 295 - (pos - 2) * 15
          : pos <= 15
          ? 225 - (pos - 6) * 8
          : Math.max(15, 130 - (pos - 16) * 3.5);
      score += topBoost;
    }
    if (typeof track.deezerRank === 'number' && track.deezerRank > 0 && !isDemoted) {
      const clamped = Math.min(track.deezerRank, 1_000_000);
      const megahitBonus = clamped >= 940_000 ? 75 : clamped >= 880_000 ? 35 : 0;
      const rankBoost =
        Math.min(330, Math.round((clamped / 1_000_000) * 240 + Math.log10(clamped + 1) * 15)) +
        megahitBonus;
      score += rankBoost;
    }

    // 3. Cross-Source Consensus
    const sourceCount = track.sourceCount || 1;
    if (sourceCount >= 3) score += 210;
    else if (sourceCount === 2) score += 130;

    // 4. Exact Title / Artist / Collab / Lyric Query Relevance
    const titleWordTokens = titleBaseNorm.split(' ').filter(Boolean);
    const allTitleWordsInQuery =
      titleWordTokens.length > 0 &&
      titleWordTokens.every((w) => queryWords.includes(w));
    const meaningfulQueryWords = queryWords.filter((w) => w.length >= 2);
    const primaryWords = artistMeta.primary.split(' ').filter(Boolean);
    const primaryArtistExact =
      Boolean(artistMeta.primary) &&
      (artistMeta.primary === queryNorm ||
        (meaningfulQueryWords.length > 0 &&
          meaningfulQueryWords.every((w) => primaryWords.includes(w)) &&
          primaryWords.length <= meaningfulQueryWords.length + 2) ||
        (queryWords.length >= 2 &&
          allTitleWordsInQuery &&
          (queryNorm.includes(artistMeta.primary) ||
            primaryWords.some((aw) => aw.length >= 3 && queryWords.includes(aw)))));
    const featuredOrCollabMatch =
      !primaryArtistExact &&
      artistMeta.tokens.slice(1).some((featArt) => {
        const featWords = featArt.split(' ').filter(Boolean);
        return (
          featArt === queryNorm ||
          (meaningfulQueryWords.length > 0 &&
            meaningfulQueryWords.every((w) => featWords.includes(w)) &&
            featWords.length <= meaningfulQueryWords.length + 2)
        );
      });
    const queryWordsAllInFullArtist =
      meaningfulQueryWords.length > 0 &&
      meaningfulQueryWords.every((w) => fullArtistNorm.includes(w));

    const isConfirmedLyricHit = Boolean(lyricMatchKeys?.has(viralLookupKey) || lyricMatchKeys?.has(coreViralLookupKey));
    const isExactTitleMatch =
      titleBaseNorm === queryNorm ||
      titleNorm === queryNorm ||
      (queryWords.length >= 2 &&
        allTitleWordsInQuery &&
        (primaryArtistExact || featuredOrCollabMatch || queryWordsAllInFullArtist));

    const isArtistNamesakeTitle =
      hasMatchedArtistCatalog &&
      !primaryArtistExact &&
      !featuredOrCollabMatch &&
      !queryWordsAllInFullArtist &&
      isExactTitleMatch;

    if (isConfirmedLyricHit && (isCleanStudio || trackMatchesRequestedModifier)) {
      score += 240;
    }

    if (isArtistNamesakeTitle) {
      score += 120;
    } else if (isExactTitleMatch && (isCleanStudio || trackMatchesRequestedModifier)) {
      score += 500;
      if (titleNorm === queryNorm) score += 85;
      else if (titleBaseNorm === queryNorm) score += 35;
    } else if (isExactTitleMatch) {
      score += 180;
    } else if (titleBaseNorm.startsWith(queryNorm) || titleNorm.startsWith(queryNorm)) {
      score += 110;
    } else {
      const titleHitCount = meaningfulQueryWords.filter((w) => titleNorm.includes(w)).length;
      const artistHitCount = meaningfulQueryWords.filter((w) => fullArtistNorm.includes(w)).length;
      score += (titleHitCount + artistHitCount) * 24;

      if (
        !isConfirmedLyricHit &&
        !primaryArtistExact &&
        !featuredOrCollabMatch &&
        meaningfulQueryWords.length >= 2 &&
        titleHitCount === 0 &&
        artistHitCount === 0
      ) {
        score -= 600;
      }
    }

    if (primaryArtistExact) {
      score += 220;
    } else if (featuredOrCollabMatch) {
      score += 190;
    } else if (queryWordsAllInFullArtist) {
      score += 140;
    } else if (!isExactTitleMatch && !isConfirmedLyricHit) {
      const significantTokens = queryWords.filter((w) => w.length >= 3);
      const anyTitleHit = significantTokens.some((w) => titleNorm.includes(w));
      const anyArtistHit = significantTokens.some((w) => fullArtistNorm.includes(w));
      if (significantTokens.length > 0 && !anyArtistHit && anyTitleHit && !titleBaseNorm.startsWith(queryNorm)) {
        // Query artist only mentioned inside a subtitle/tribute/cover title rather than real performer
        score -= 320;
      }
    }

    // 5. Curated Popular Catalog Boost + Last.fm Listeners + Storefront Rank
    if (isCleanStudio && (CURATED_POPULAR_TRACK_KEYS.has(viralLookupKey) || CURATED_POPULAR_TRACK_KEYS.has(coreViralLookupKey))) {
      score += 95;
    }

    const listeners = findLastFmListenerCount(track, lastFmMatches, !isCleanStudio);
    if (listeners > 0) {
      score += Math.min(115, Math.log10(listeners + 1) * 15);
    }

    const idRank = idRanks?.get(viralLookupKey) ?? idRanks?.get(coreViralLookupKey) ?? idRanks?.get(track.id);
    const usRank = usRanks?.get(viralLookupKey) ?? usRanks?.get(coreViralLookupKey) ?? usRanks?.get(track.id);
    if (typeof idRank === 'number') {
      score += Math.max(4, 42 - idRank * 0.55);
    }
    if (typeof usRank === 'number') {
      score += Math.max(4, 38 - usRank * 0.5);
    }
    if (idRank === undefined && usRank === undefined && typeof track.deezerTopPosition !== 'number') {
      if (track.source === 'itunes' || track.source === 'deezer') {
        score += Math.max(2, 26 - idx * 0.45);
      } else {
        score += Math.max(0, 14 - idx * 0.35);
      }
    }

    // 6. Version Alignment
    if (trackMatchesRequestedModifier) {
      score += 260;
    } else if (isDemoted || isUnwantedMashup) {
      score -= 600;
    } else if (hasSecondaryModifier) {
      score -= 240;
    }

    if (track.artworkUrl && track.artworkUrl.startsWith('https://')) {
      score += 6;
    }
    if (!hasCjkScript(rawQuery) && !hasCjkScript(track.title) && !hasCjkScript(track.artist)) {
      const dna = classifyTrackDNA(track);
      if (dna.languageBucket !== 'japan' && dna.languageBucket !== 'korea') {
        score += 36;
      }
    }

    const enrichedTrack =
      listeners > 0 && listeners !== track.listeners
        ? { ...track, listeners }
        : track;

    const existing = byTitleArtist.get(dedupeKey);
    const effectiveDemoted =
      !trackMatchesRequestedModifier && (isDemoted || isUnwantedMashup);
    if (!existing) {
      byTitleArtist.set(dedupeKey, {
        track: enrichedTrack,
        score,
        demoted: effectiveDemoted,
      });
    } else if (existing.demoted !== effectiveDemoted) {
      if (!effectiveDemoted) {
        byTitleArtist.set(dedupeKey, {
          track: enrichedTrack,
          score,
          demoted: false,
        });
      }
    } else if (score > existing.score) {
      byTitleArtist.set(dedupeKey, {
        track: enrichedTrack,
        score,
        demoted: effectiveDemoted,
      });
    }
  });

  return Array.from(byTitleArtist.values())
    .sort((a, b) => {
      if (a.demoted !== b.demoted) return a.demoted ? 1 : -1;
      return b.score - a.score;
    })
    .map((entry) => entry.track);
}

function buildTrackRankMap(tracks: Track[]): Map<string, number> {
  const rankMap = new Map<string, number>();
  tracks.forEach((track, idx) => {
    const titleBaseNorm = normalizeMatchText(
      track.title.replace(/\(.*?\)|\[.*?\]/g, ' ')
    );
    const titleNorm = normalizeMatchText(track.title);
    const artistKey = extractPrimaryArtistKey(track.artist);
    const dedupeKey = `${titleBaseNorm || titleNorm}::${artistKey}`;
    if (!rankMap.has(dedupeKey)) {
      rankMap.set(dedupeKey, idx);
    }
    if (!rankMap.has(track.id)) {
      rankMap.set(track.id, idx);
    }
  });
  return rankMap;
}

const SEARCH_CATALOG_CACHE_KEY = 'soundway_search_catalog_lru_v3';
const SEARCH_CATALOG_CACHE_TTL_MS = 30 * 60 * 1000;
const SEARCH_CATALOG_CACHE_MAX_ENTRIES = 36;

interface SearchCacheRecord {
  tracks: Track[];
  cachedAt: number;
}

const searchCatalogMemCache = new Map<string, SearchCacheRecord>();
const inFlightCatalogSearchMap = new Map<string, Promise<Track[]>>();
let searchCacheHydrated = false;

function hydrateSearchCatalogCache(): void {
  if (searchCacheHydrated) return;
  searchCacheHydrated = true;
  if (typeof localStorage === 'undefined') return;
  try {
    const raw = localStorage.getItem(SEARCH_CATALOG_CACHE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Array<[string, SearchCacheRecord]>;
    if (!Array.isArray(parsed)) return;
    const now = Date.now();
    for (const pair of parsed) {
      if (!Array.isArray(pair) || pair.length !== 2) continue;
      const [key, rec] = pair;
      if (
        typeof key !== 'string' ||
        !rec ||
        typeof rec.cachedAt !== 'number' ||
        now - rec.cachedAt >= SEARCH_CATALOG_CACHE_TTL_MS ||
        !Array.isArray(rec.tracks)
      ) {
        continue;
      }
      searchCatalogMemCache.set(key, {
        cachedAt: rec.cachedAt,
        tracks: withGuaranteedTrackArtworks(rec.tracks),
      });
    }
  } catch {
    // ignore corrupt cache
  }
}

function persistSearchCatalogCache(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const now = Date.now();
    const entries: Array<[string, SearchCacheRecord]> = [];
    for (const [k, v] of searchCatalogMemCache.entries()) {
      if (now - v.cachedAt < SEARCH_CATALOG_CACHE_TTL_MS && v.tracks.length > 0) {
        entries.push([k, v]);
      }
    }
    localStorage.setItem(
      SEARCH_CATALOG_CACHE_KEY,
      JSON.stringify(entries.slice(-SEARCH_CATALOG_CACHE_MAX_ENTRIES))
    );
  } catch {
    // ignore storage quota errors
  }
}

function readCachedSearchResults(cacheKey: string): Track[] | null {
  hydrateSearchCatalogCache();
  const entry = searchCatalogMemCache.get(cacheKey);
  if (!entry) return null;
  if (Date.now() - entry.cachedAt >= SEARCH_CATALOG_CACHE_TTL_MS) {
    searchCatalogMemCache.delete(cacheKey);
    return null;
  }
  searchCatalogMemCache.delete(cacheKey);
  searchCatalogMemCache.set(cacheKey, entry);
  return entry.tracks;
}

function writeCachedSearchResults(cacheKey: string, tracks: Track[]): void {
  if (!cacheKey || tracks.length === 0) return;
  hydrateSearchCatalogCache();
  if (searchCatalogMemCache.has(cacheKey)) searchCatalogMemCache.delete(cacheKey);
  searchCatalogMemCache.set(cacheKey, {
    tracks,
    cachedAt: Date.now(),
  });
  while (searchCatalogMemCache.size > SEARCH_CATALOG_CACHE_MAX_ENTRIES) {
    const oldest = searchCatalogMemCache.keys().next().value;
    if (oldest !== undefined) searchCatalogMemCache.delete(oldest);
    else break;
  }
  persistSearchCatalogCache();
}

interface ServerSearchTrack extends Track {
  storefront?: 'ID' | 'US' | 'DEEZER' | 'YTMUSIC' | 'JIOSAAVN';
  lyricMatch?: boolean;
}

async function fetchServerCatalogSearch(
  term: string,
  externalSignal?: AbortSignal
): Promise<{
  idTracks: Track[];
  usTracks: Track[];
  deezerTracks: Track[];
  ytMusicTracks: Track[];
  jiosaavnTracks: Track[];
  lyricMatchKeys: string[];
} | null> {
  if (!isWebServerOrigin()) return null;
  try {
    const res = await fetchWithTimeout(`/api/search?q=${encodeURIComponent(term)}`, 4000, externalSignal);
    if (!res.ok) return null;
    const json = (await res.json()) as { items?: ServerSearchTrack[] };
    const items = Array.isArray(json.items) ? json.items : [];
    if (items.length === 0) return null;

    const idTracks: Track[] = [];
    const usTracks: Track[] = [];
    const deezerTracks: Track[] = [];
    const ytMusicTracks: Track[] = [];
    const jiosaavnTracks: Track[] = [];
    const lyricMatchKeys: string[] = [];

    for (const item of items) {
      if (!item.id || !item.title || !item.artworkUrl) continue;
      const credits = buildArtistCreditFields(item.artist);
      const cleanTrack: Track = {
        id: item.id,
        title: item.title,
        ...credits,
        artworkUrl: item.artworkUrl,
        streamUrl: '',
        searchQuery: item.searchQuery || `${item.title} ${item.artist}`.trim(),
        source:
          item.source === 'deezer'
            ? 'deezer'
            : item.source === 'piped'
            ? 'piped'
            : 'itunes',
        duration: item.duration,
        ...(item.officialDuration ? { officialDuration: item.officialDuration } : {}),
        ...(item.genre ? { genre: item.genre } : {}),
        ...(item.releaseDate ? { releaseDate: item.releaseDate } : {}),
        ...(item.pipedVideoId ? { pipedVideoId: item.pipedVideoId } : {}),
        ...(Array.isArray(item.candidateVideoIds) && item.candidateVideoIds.length > 0
          ? { candidateVideoIds: item.candidateVideoIds }
          : {}),
        ...(item.jiosaavnId ? { jiosaavnId: item.jiosaavnId } : {}),
        ...(typeof item.deezerRank === 'number' ? { deezerRank: item.deezerRank } : {}),
        ...(typeof item.deezerTopPosition === 'number'
          ? { deezerTopPosition: item.deezerTopPosition }
          : {}),
        ...(typeof item.sourceCount === 'number' ? { sourceCount: item.sourceCount } : {}),
      };
      if (item.lyricMatch) {
        const dk = buildTrackDedupeKey(cleanTrack.title, cleanTrack.artist);
        if (dk) lyricMatchKeys.push(dk);
      }
      if (item.storefront === 'DEEZER' || item.source === 'deezer') {
        deezerTracks.push(cleanTrack);
      } else if (item.storefront === 'YTMUSIC' || item.source === 'piped') {
        ytMusicTracks.push(cleanTrack);
      } else if (item.storefront === 'JIOSAAVN' || item.jiosaavnId) {
        jiosaavnTracks.push(cleanTrack);
      } else if (item.storefront === 'US') {
        usTracks.push(cleanTrack);
      } else {
        idTracks.push(cleanTrack);
      }
    }

    return { idTracks, usTracks, deezerTracks, ytMusicTracks, jiosaavnTracks, lyricMatchKeys };
  } catch (err) {
    // Only rethrow when the caller cancelled this search; internal timeouts must fall back gracefully
    if (externalSignal?.aborted) throw err;
    return null;
  }
}

export interface SearchCatalogOptions {
  signal?: AbortSignal;
  bypassCache?: boolean;
}

function racePromiseWithSignal<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(new DOMException('Aborted', 'AbortError'));
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new DOMException('Aborted', 'AbortError'));
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (val) => {
        signal.removeEventListener('abort', onAbort);
        resolve(val);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });
}

export async function searchAllCatalogs(
  term: string,
  options?: SearchCatalogOptions
): Promise<Track[]> {
  const clean = term.trim();
  if (!clean) return [];
  if (options?.signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  const cacheKey = normalizeMatchText(clean) || clean.toLowerCase();
  if (!options?.bypassCache) {
    const cached = readCachedSearchResults(cacheKey);
    if (cached && cached.length > 0) {
      return cached;
    }
    const existingInFlight = inFlightCatalogSearchMap.get(cacheKey);
    if (existingInFlight) {
      return await racePromiseWithSignal(existingInFlight, options?.signal);
    }
  }

  const signal = options?.signal;
  const queryIntent = detectSearchQueryIntent(clean);

  const runSearch = async (): Promise<Track[]> => {
    const useServerProxy = isWebServerOrigin();

    let serverSearchValue: Awaited<ReturnType<typeof fetchServerCatalogSearch>> = null;
    let lrclibHits: LyricSnippetTrackHit[] = [];
    let neteaseHits: LyricSnippetTrackHit[] = [];
    let lastFmMatches: Awaited<ReturnType<typeof searchLastFmTracks>> = [];
    let ytMusicTracks: Track[] = [];
    let jiosaavnTracks: Track[] = [];

    if (useServerProxy) {
      serverSearchValue = await fetchServerCatalogSearch(clean, signal);
      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      const serverTrackCount = serverSearchValue
        ? serverSearchValue.idTracks.length +
          serverSearchValue.usTracks.length +
          serverSearchValue.deezerTracks.length +
          serverSearchValue.ytMusicTracks.length +
          serverSearchValue.jiosaavnTracks.length
        : 0;
      if (serverTrackCount < 4) {
        const [lrclibRes, neteaseRes, lastFmRes] = await Promise.allSettled([
          searchLrclibTracksAndSnippets(clean, signal),
          searchNetEaseTracks(clean, signal),
          searchLastFmTracks(clean, 20),
        ]);
        lrclibHits = lrclibRes.status === 'fulfilled' ? lrclibRes.value : [];
        neteaseHits = neteaseRes.status === 'fulfilled' ? neteaseRes.value : [];
        lastFmMatches = lastFmRes.status === 'fulfilled' ? lastFmRes.value : [];
      }
    } else {
      const [lrclibRes, neteaseRes, lastFmRes, ytmRes, saavnRes] = await Promise.allSettled([
        searchLrclibTracksAndSnippets(clean, signal),
        searchNetEaseTracks(clean, signal),
        searchLastFmTracks(clean, 30),
        searchYoutubeMusicCatalog(clean, 30, signal),
        searchJioSaavnCatalog(clean, 25, signal),
      ]);
      lrclibHits = lrclibRes.status === 'fulfilled' ? lrclibRes.value : [];
      neteaseHits = neteaseRes.status === 'fulfilled' ? neteaseRes.value : [];
      lastFmMatches = lastFmRes.status === 'fulfilled' ? lastFmRes.value : [];
      ytMusicTracks = ytmRes.status === 'fulfilled' ? ytmRes.value : [];
      jiosaavnTracks = saavnRes.status === 'fulfilled' ? saavnRes.value : [];
    }

    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    let itunesIdTracks: Track[] = [];
    let itunesUsTracks: Track[] = [];
    let deezerTracks: Track[] = [];

    if (serverSearchValue) {
      itunesIdTracks = serverSearchValue.idTracks;
      itunesUsTracks = serverSearchValue.usTracks;
      deezerTracks = serverSearchValue.deezerTracks;
      if (serverSearchValue.ytMusicTracks.length > 0) {
        ytMusicTracks = serverSearchValue.ytMusicTracks;
      }
      if (serverSearchValue.jiosaavnTracks.length > 0) {
        jiosaavnTracks = serverSearchValue.jiosaavnTracks;
      }
    } else {
      const fetchUsInitially = !queryIntent.wantsIndonesianRegional;
      const [idDirectRes, usDirectRes, dzSearchRes, dzArtistTopRes] = await Promise.allSettled([
        searchItunesMetadata(clean, 100, 'ID', signal),
        fetchUsInitially ? searchItunesMetadata(clean, 100, 'US', signal) : Promise.resolve([] as Track[]),
        searchDeezerTracks(clean, 50, 0, signal),
        fetchDeezerMatchedArtistTopTracks(clean, signal),
      ]);

      itunesIdTracks = idDirectRes.status === 'fulfilled' ? idDirectRes.value : [];
      itunesUsTracks = usDirectRes.status === 'fulfilled' ? usDirectRes.value : [];
      const dzSearch = dzSearchRes.status === 'fulfilled' ? dzSearchRes.value : [];
      const dzTop = dzArtistTopRes.status === 'fulfilled' ? dzArtistTopRes.value : [];
      deezerTracks = [...dzTop, ...dzSearch];

      if (!fetchUsInitially && itunesIdTracks.length < 25 && !signal?.aborted) {
        itunesUsTracks = await searchItunesMetadata(clean, 100, 'US', signal).catch(() => []);
      }
    }

    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    const totalStudioTracks =
      itunesIdTracks.length + itunesUsTracks.length + deezerTracks.length + jiosaavnTracks.length;
    let pipedTracks: Track[] = [];
    if (totalStudioTracks < 6 || queryIntent.wantsRemixOrDj) {
      pipedTracks = await searchPiped(clean, 18, signal).catch(() => []);
    }

    const lyricMatchKeys = new Set<string>(
      serverSearchValue ? serverSearchValue.lyricMatchKeys : []
    );
    const combinedLyricHits: LyricSnippetTrackHit[] = [];
    const seenLyricKeys = new Set<string>();
    for (const hit of [...lrclibHits, ...neteaseHits]) {
      if (!hit.dedupeKey || seenLyricKeys.has(hit.dedupeKey)) continue;
      seenLyricKeys.add(hit.dedupeKey);
      if (hit.isConfirmedLyricMatch) {
        lyricMatchKeys.add(hit.dedupeKey);
      }
      combinedLyricHits.push(hit);
    }

    const existingIdKeys = new Set(
      itunesIdTracks.map((t) => buildTrackDedupeKey(t.title, t.artist))
    );

    const hitsNeedingItunesEnrichment = combinedLyricHits
      .filter((hit) => !existingIdKeys.has(hit.dedupeKey))
      .slice(0, 6);

    if (hitsNeedingItunesEnrichment.length > 0 && !signal?.aborted) {
      const enrichedIdResults = await Promise.allSettled(
        hitsNeedingItunesEnrichment.map(async (hit) => {
          const candidates = await searchItunesMetadata(
            `${hit.title} ${hit.artist}`,
            5,
            'ID',
            signal
          );
          const matched = candidates.filter((cand) => {
            const candKey = buildTrackDedupeKey(cand.title, cand.artist);
            return (
              candKey === hit.dedupeKey ||
              (areTitlesSimilar(cand.title, hit.title, 0.78, cand.artist, hit.artist) &&
                artistsOverlap(cand.artist, hit.artist))
            );
          });
          return { hit, matched: matched.length > 0 ? matched : candidates.slice(0, 1) };
        })
      );

      const addedFromLyrics: Track[] = [];
      for (const res of enrichedIdResults) {
        if (res.status !== 'fulfilled') continue;
        for (const track of res.value.matched) {
          addedFromLyrics.push(track);
          const resolvedKey = buildTrackDedupeKey(track.title, track.artist);
          if (res.value.hit.isConfirmedLyricMatch && resolvedKey) {
            lyricMatchKeys.add(resolvedKey);
          }
        }
      }
      if (addedFromLyrics.length > 0) {
        itunesIdTracks = deduplicateTracks([...addedFromLyrics, ...itunesIdTracks]);
      }
    }

    const idRanks = buildTrackRankMap(itunesIdTracks);
    const usRanks = buildTrackRankMap([...itunesUsTracks, ...deezerTracks]);
    const allStudioTracks = [...itunesIdTracks, ...itunesUsTracks, ...deezerTracks];

    const taggedCandidates: Array<{
      track: Track;
      origin: 'itunes_id' | 'itunes_us' | 'deezer' | 'ytmusic' | 'jiosaavn' | 'piped';
    }> = [
      ...deezerTracks.map((track) => ({ track, origin: 'deezer' as const })),
      ...itunesIdTracks.map((track) => ({ track, origin: 'itunes_id' as const })),
      ...itunesUsTracks.map((track) => ({ track, origin: 'itunes_us' as const })),
      ...ytMusicTracks.map((track) => ({ track, origin: 'ytmusic' as const })),
      ...jiosaavnTracks.map((track) => ({ track, origin: 'jiosaavn' as const })),
      ...pipedTracks.map((track) => ({ track, origin: 'piped' as const })),
    ];

    if (taggedCandidates.length < 6 && !signal?.aborted) {
      const expansionQueries = [`${clean} official audio`, `${clean} song`];
      const expansionResults = await Promise.allSettled(
        expansionQueries.map((eq) => searchPiped(eq, 8, signal))
      );
      for (const res of expansionResults) {
        if (res.status === 'fulfilled' && res.value.length > 0) {
          for (const track of res.value) {
            taggedCandidates.push({ track, origin: 'piped' });
          }
        }
      }
    }

    const queryIsLatin = !hasCjkScript(clean);
    const latinStudioPool = allStudioTracks.filter(
      (t) => !hasCjkScript(t.title) && !hasCjkScript(t.artist)
    );

    const normalizedCandidates = taggedCandidates
      .map(({ track, origin }) => {
        if (origin === 'piped') {
          const parsed = cleanPlaylistTrackTitleAndArtist(track.title, track.artist);
          const cleanedTrack: Track = {
            ...track,
            title: parsed.title || track.title,
            artist: parsed.artist || track.artist,
            streamUrl: '',
          };
          const tTitleNorm = normalizeTitleDedupeKey(cleanedTrack.title, cleanedTrack.artist);
          const matchingStudio = allStudioTracks.find(
            (it) =>
              it.artworkUrl &&
              normalizeTitleDedupeKey(it.title, it.artist) === tTitleNorm &&
              artistsOverlap(cleanedTrack.artist, it.artist)
          );
          return {
            track: matchingStudio?.artworkUrl
              ? {
                  ...cleanedTrack,
                  artworkUrl: matchingStudio.artworkUrl,
                  ...(matchingStudio.officialDuration
                    ? { officialDuration: matchingStudio.officialDuration }
                    : {}),
                }
              : cleanedTrack,
            origin,
          };
        }

        if (queryIsLatin && (hasCjkScript(track.title) || hasCjkScript(track.artist))) {
          const latinMatch = latinStudioPool.find(
            (lat) =>
              lat.id === track.id ||
              (Math.abs(lat.duration - track.duration) <= 3 &&
                scoreStrictTrackMatch(lat.title, lat.artist, track.title, track.artist) >= 0)
          );
          if (latinMatch) {
            return {
              track: {
                ...track,
                title: latinMatch.title,
                artist: latinMatch.artist,
                searchQuery: `${latinMatch.title} ${latinMatch.artist}`.trim(),
                streamUrl: '',
              },
              origin,
            };
          }
        }

        return {
          track: { ...track, streamUrl: '' },
          origin,
        };
      })
      .filter(({ track }) => !isSearchGarbageTrack(track, clean));

    const mergedPool = mergeSearchCandidatesWithConsensus(normalizedCandidates).map(
      (entry) => entry.track
    );

    const viralRanks = getCachedViralRankLookup();
    const ranked = rankSearchResults(mergedPool, clean, {
      lastFmMatches,
      idRanks,
      usRanks,
      lyricMatchKeys,
      viralRanks,
    }).map((track) => {
      const dna = classifyTrackDNA(track);
      return {
        ...track,
        streamUrl: '',
        languageBucket: track.languageBucket || dna.languageBucket,
        ...(dna.subRegion && !track.subRegion ? { subRegion: dna.subRegion } : {}),
        ...(dna.subGenre && !track.subGenre ? { subGenre: dna.subGenre } : {}),
        formatMode: track.formatMode || dna.formatMode,
        energyLevel: track.energyLevel ?? dna.energyLevel,
        ...(track.moodTag || dna.mood ? { moodTag: track.moodTag || dna.mood } : {}),
      };
    });

    const finalResults = withGuaranteedTrackArtworks(ranked);
    if (finalResults.length > 0) {
      writeCachedSearchResults(cacheKey, finalResults);
    }
    return finalResults;
  };

  const sharedPromise = runSearch().finally(() => {
    if (inFlightCatalogSearchMap.get(cacheKey) === sharedPromise) {
      inFlightCatalogSearchMap.delete(cacheKey);
    }
  });
  inFlightCatalogSearchMap.set(cacheKey, sharedPromise);
  return await racePromiseWithSignal(sharedPromise, options?.signal);
}

function mergeVideoIds(...lists: Array<Array<string | undefined> | undefined>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const list of lists) {
    if (!list) continue;
    for (const id of list) {
      if (id && !seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    }
  }
  return out;
}

async function resolveOfficialStudioDurationClient(track: Track): Promise<number> {
  if (typeof track.officialDuration === 'number' && track.officialDuration > 45) {
    return Math.round(track.officialDuration);
  }
  if ((track.source === 'itunes' || track.source === 'deezer') && track.duration > 45) {
    return Math.round(track.duration);
  }

  const term = `${track.title} ${track.artist}`.trim();
  if (!term) return 0;

  try {
    const [idRes, usRes, dzRes] = await Promise.allSettled([
      searchItunesMetadata(term, 5, 'ID'),
      searchItunesMetadata(term, 5, 'US'),
      searchDeezerTracks(term, 5),
    ]);
    const pool = [
      ...(idRes.status === 'fulfilled' ? idRes.value : []),
      ...(usRes.status === 'fulfilled' ? usRes.value : []),
      ...(dzRes.status === 'fulfilled' ? dzRes.value : []),
    ];
    let bestScore = -1;
    let bestDur = 0;
    for (const m of pool) {
      if (!m.duration || m.duration <= 45) continue;
      const sc = scoreStrictTrackMatch(track.title, track.artist, m.title, m.artist);
      if (sc >= 0 && sc > bestScore) {
        bestScore = sc;
        bestDur = Math.round(m.duration);
      }
    }
    if (bestDur > 45) return bestDur;
  } catch {
    // ignore metadata lookup errors
  }

  return 0;
}


async function resolveTrackInternal(
  track: Track,
  signal?: AbortSignal,
  options?: {
    metadataOnly?: boolean;
    bypassCache?: boolean;
    bypassCircuitBreaker?: boolean;
    skipPrewarm?: boolean;
    excludeUrls?: string[];
    excludeProviders?: string[];
  }
): Promise<Track> {
  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }
  const studioQueries = buildStudioStreamSearchQueries(track.title, track.artist);
  const query =
    studioQueries[0] ||
    `${track.artist} - ${track.title} Topic`.trim() ||
    track.searchQuery ||
    track.title;
  const collectedUrls: string[] = [];
  const serverVideoIds: string[] = [];
  let officialDuration =
    typeof track.officialDuration === 'number' && track.officialDuration > 45
      ? Math.round(track.officialDuration)
      : (track.source === 'itunes' || track.source === 'deezer') && track.duration > 45
      ? Math.round(track.duration)
      : 0;
  let resolvedDuration = officialDuration || track.duration;

  // 1. Server Fast-Race (/api/stream runs parallel Promise.any across instances with 2.5s timeout, URL probing & <=4s duration lock)
  if (isWebServerOrigin()) {
    try {
      const params = new URLSearchParams({
        q: query,
        title: track.title,
        artist: track.artist,
      });
      if (officialDuration > 45) {
        params.set('duration', String(officialDuration));
        params.set('verified', '1');
      } else if (track.duration > 45) {
        params.set('duration', String(Math.round(track.duration)));
      }
      if (track.source === 'piped' && !track.artist && track.pipedVideoId) {
        params.set('videoId', track.pipedVideoId);
      }
      const res = await fetchWithTimeout(`/api/stream?${params.toString()}`, 11500, signal);
      if (res.ok) {
        const json = (await res.json()) as {
          urls?: string[];
          videoIds?: string[];
          duration?: number;
          officialDuration?: number;
        };
        if (typeof json.officialDuration === 'number' && json.officialDuration > 45) {
          officialDuration = Math.round(json.officialDuration);
        }
        if (Array.isArray(json.urls)) {
          for (const u of json.urls) {
            if (u && !isNonAudioStreamCandidate(undefined, u) && !collectedUrls.includes(u)) {
              collectedUrls.push(u);
            }
          }
        }
        if (Array.isArray(json.videoIds)) {
          for (const vid of json.videoIds) {
            if (vid && !serverVideoIds.includes(vid)) {
              serverVideoIds.push(vid);
            }
          }
        }
        if (typeof json.duration === 'number' && json.duration >= 50) {
          resolvedDuration = json.duration;
        }
      }
    } catch (err) {
      if (signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
        throw new DOMException('Aborted', 'AbortError');
      }
      // fall through to client-side race
    }
  }

  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  const collectedVideoIds: string[] = mergeVideoIds(
    serverVideoIds,
    officialDuration > 20 && collectedUrls.length > 0 ? undefined : track.candidateVideoIds,
    serverVideoIds.length === 0 && officialDuration <= 20 && track.source === 'piped'
      ? [track.pipedVideoId]
      : undefined
  );

  // 2. Client-side Multi-Source First-Winner Parallel Race (YouTube ANDROID_VR/IOS, SoundCloud v2, Healthy Invidious/Piped)
  let resolvedStreamHeaders: Record<string, string> | undefined;
  let resolvedStreamHeadersByUrl: Record<string, Record<string, string>> | undefined;
  let resolvedSkipSegments: Array<{ start: number; end: number }> | undefined;
  let resolvedMatchedTitle: string | undefined;
  let resolvedMatchedArtist: string | undefined;
  let resolvedMatchedDurationSec: number | undefined;
  let resolvedFormatMode: string | undefined;
  let resolvedVerifiedAt: number | undefined;

  if (collectedUrls.length === 0 && !isWebServerOrigin()) {
    if (officialDuration <= 20 && track.duration <= 45) {
      officialDuration = await resolveOfficialStudioDurationClient(track);
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    }
    const targetDuration =
      officialDuration > 20
        ? officialDuration
        : track.duration > 45
        ? Math.round(track.duration)
        : track.source !== 'piped' && track.duration > 20
        ? Math.round(track.duration)
        : 0;
    if (officialDuration > 20) {
      resolvedDuration = officialDuration;
    }

    interface ClientRaceWinner {
      urls: string[];
      duration: number;
      headers?: Record<string, string>;
      headersByUrl?: Record<string, Record<string, string>>;
      skipSegments?: Array<{ start: number; end: number }>;
      matchedTitle?: string;
      matchedArtist?: string;
      matchedDurationSec?: number;
      formatMode?: string;
      verifiedAt?: number;
    }

    const runClientSearchTier = async (
      queries: string[],
      maxDiffSec: number,
      tierSig?: AbortSignal
    ): Promise<string[]> => {
      const settled = await Promise.allSettled(
        queries.filter(Boolean).slice(0, 2).map((q) => searchPiped(q, 8, tierSig))
      );
      if (tierSig?.aborted || signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      const pooled = deduplicateTracks(
        settled.flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
      );
      const ranked = selectStudioAudioCandidates(
        pooled
          .filter((cand) => Boolean(cand.pipedVideoId))
          .map((cand) => ({
            vid: cand.pipedVideoId as string,
            title: cand.title,
            uploader: cand.artist,
            rawDuration: cand.duration,
          })),
        track.title,
        track.artist,
        targetDuration,
        maxDiffSec,
        track.mood
      );
      const ids: string[] = [];
      for (const entry of ranked.slice(0, 4)) {
        if (!ids.includes(entry.videoId)) ids.push(entry.videoId);
      }
      return ids;
    };

    const verifyClientCandidateStreams = async (
      vids: string[],
      tightToleranceSec: number,
      verifySig?: AbortSignal
    ): Promise<ClientRaceWinner | null> => {
      const batch = vids.slice(0, 3);
      if (batch.length === 0) return null;
      let bestWithinCeiling: ClientRaceWinner | null = null;
      const batchCtrl = new AbortController();
      const onOuterAbort = () => batchCtrl.abort();
      verifySig?.addEventListener('abort', onOuterAbort, { once: true });
      try {
        return await Promise.any(
          batch.map(async (vid) => {
            const candidate = await resolvePipedStreamWithMeta(vid, batchCtrl.signal);
            if (candidate.urls.length === 0) throw new Error('Empty streams');
            if (candidate.duration > 0 && (candidate.duration < 60 || (candidate.duration > 540 && targetDuration <= 540))) {
              throw new Error('Duration outside 60-540s full-track window');
            }
            if (
              !isStrictVerifiedStreamDuration(
                candidate.duration,
                targetDuration,
                HARD_MAX_DURATION_DIFF_SEC
              )
            ) {
              throw new Error('Duration outside ±35s ceiling');
            }
            if (
              !bestWithinCeiling ||
              (targetDuration > 20 &&
                Math.abs(candidate.duration - targetDuration) <
                  Math.abs(bestWithinCeiling.duration - targetDuration))
            ) {
              bestWithinCeiling = candidate;
            }
            if (
              !isStrictVerifiedStreamDuration(
                candidate.duration,
                targetDuration,
                tightToleranceSec
              )
            ) {
              throw new Error('Outside tight tolerance');
            }
            return candidate;
          })
        );
      } catch {
        if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
        return bestWithinCeiling;
      } finally {
        verifySig?.removeEventListener('abort', onOuterAbort);
        batchCtrl.abort();
      }
    };

    const resolveJioSaavnStreamClient = async (
      raceSig?: AbortSignal
    ): Promise<ClientRaceWinner | null> => {
      const cleanQuery = [track.artist, track.title].filter(Boolean).join(' ').trim() || query;
      if (!cleanQuery || raceSig?.aborted || signal?.aborted) return null;
      const saavnEndpoints = [
        `https://saavn.sumit.co/api/search/songs?query=${encodeURIComponent(cleanQuery)}&limit=5`,
      ];
      try {
        return await raceParallelEndpoints(
          saavnEndpoints.map((endpoint) => async (epSig) => {
            const res = await fetchJsonWithTimeout<{
              data?: {
                results?: Array<{
                  name?: string;
                  title?: string;
                  duration?: number | string;
                  artists?: { primary?: Array<{ name?: string }> };
                  primaryArtists?: string;
                  downloadUrl?: Array<{ quality?: string; url?: string; link?: string }>;
                }>;
              };
              results?: Array<{
                name?: string;
                title?: string;
                duration?: number | string;
                artists?: { primary?: Array<{ name?: string }> };
                primaryArtists?: string;
                downloadUrl?: Array<{ quality?: string; url?: string; link?: string }>;
              }>;
            }>(endpoint, PARALLEL_RACE_TIMEOUT_MS, epSig);
            if (!res.ok || !res.data) throw new Error('JioSaavn unavailable');
            const list = Array.isArray(res.data.data?.results)
              ? res.data.data.results
              : Array.isArray(res.data.results)
              ? res.data.results
              : [];
            for (const item of list) {
              const songName = (item.name || item.title || '').trim();
              const artistName =
                item.artists?.primary?.map((a) => a.name).filter(Boolean).join(', ') ||
                item.primaryArtists ||
                '';
              const durSec = Math.round(Number(item.duration || 0));
              if (!songName || durSec < 60 || (durSec > 540 && targetDuration <= 540)) continue;
              if (
                !isValidStudioMatch(
                  songName,
                  durSec,
                  track.title,
                  targetDuration,
                  track.mood,
                  artistName,
                  track.artist
                )
              ) {
                continue;
              }
              if (
                !verifyResolvedTrackIdentity(
                  {
                    trackId: track.id,
                    expectedTitle: track.title,
                    expectedArtist: track.artist,
                    expectedDurationSec: targetDuration || null,
                    category: track.mood,
                    formatMode: getCanonicalFormatMode(track.title, track.artist, track.mood),
                  },
                  {
                    title: songName,
                    artist: artistName,
                    durationSec: durSec,
                    formatMode: getCanonicalFormatMode(songName, artistName, track.mood),
                  },
                  { allowOfficialMvFallback: false, requireCandidateMeta: true }
                )
              ) {
                continue;
              }
              if (scoreStrictTrackMatch(track.title, track.artist, songName, artistName, track.mood) < 12) {
                continue;
              }
              const urls = (item.downloadUrl || [])
                .map((d) => ({
                  url: (d.url || d.link || '').replace(/^http:\/\//i, 'https://'),
                  qScore: Number((d.quality || '').replace(/\D+/g, '')) || 0,
                }))
                .filter((d) => d.url.startsWith('https://') && (d.qScore === 0 || d.qScore >= 128))
                .sort((a, b) => {
                  const fmtDiff = rankAudioStreamFormat(undefined, b.url) - rankAudioStreamFormat(undefined, a.url);
                  return fmtDiff !== 0 ? fmtDiff : b.qScore - a.qScore;
                })
                .map((d) => d.url)
                .slice(0, 3);
              if (urls.length > 0) {
                return {
                  urls,
                  duration: durSec,
                  matchedTitle: songName,
                  matchedArtist: artistName,
                  matchedDurationSec: durSec,
                  formatMode: getCanonicalFormatMode(songName, artistName, track.mood),
                  verifiedAt: Date.now(),
                };
              }
            }
            throw new Error('No JioSaavn stream match');
          }),
          PARALLEL_RACE_TIMEOUT_MS,
          raceSig
        );
      } catch (err) {
        if (signal?.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
        return null;
      }
    };

    const raceCtrl = new AbortController();
    const onOuterAbort = () => raceCtrl.abort();
    signal?.addEventListener('abort', onOuterAbort, { once: true });
    const raceTimer = setTimeout(() => raceCtrl.abort(), MOBILE_NATIVE_RACE_TIMEOUT_MS);

    let tierIds: string[] = collectedVideoIds.length > 0 ? [...collectedVideoIds] : [];
    const tier1PipedTask = (async (): Promise<ClientRaceWinner> => {
      if (tierIds.length === 0) {
        tierIds = await runClientSearchTier(
          [studioQueries[0] || query, studioQueries[1] || ''],
          12,
          raceCtrl.signal
        );
      }
      if (raceCtrl.signal.aborted || signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      if (tierIds.length === 0) throw new Error('No tier1 video candidates');
      const res = await verifyClientCandidateStreams(tierIds, 8, raceCtrl.signal);
      if (!res || res.urls.length === 0) throw new Error('No tier1 Piped/Invidious stream');
      return res;
    })();

    const multiSourceTask = (async (): Promise<ClientRaceWinner> => {
      const res = await resolveAudioStreamMultiSource(
        `${track.title} ${track.artist}`.trim(),
        collectedVideoIds[0] || (track.source === 'piped' ? track.pipedVideoId : undefined),
        {
          trackId: track.id,
          ...(track.jiosaavnId ? { jiosaavnId: track.jiosaavnId } : {}),
          languageBucket: classifyTrackDNA(track).languageBucket,
          expectedTitle: track.title,
          expectedArtist: track.artist,
          expectedDurationSec: targetDuration,
          category: track.mood,
          formatMode: getCanonicalFormatMode(track.title, track.artist, track.mood),
          signal: raceCtrl.signal,
          allowWhileHiddenPlayback: true,
          metadataOnly: Boolean(options?.metadataOnly),
          ...(options?.bypassCache ? { bypassCache: true } : {}),
          ...(options?.bypassCircuitBreaker ? { bypassCircuitBreaker: true } : {}),
          ...(options?.skipPrewarm ? { skipPrewarm: true } : {}),
          ...(options?.excludeUrls?.length ? { excludeUrls: options.excludeUrls } : {}),
          ...(options?.excludeProviders?.length
            ? { excludeProviders: options.excludeProviders }
            : {}),
        }
      );
      const primary = res?.primaryUrl || res?.url || '';
      if (!primary || isNonAudioStreamCandidate(undefined, primary)) {
        throw new Error('No full-track multiSource stream');
      }
      const rawList =
        res?.candidateUrls && res.candidateUrls.length > 0
          ? res.candidateUrls
          : [primary, ...(res?.backupUrls || [])];
      const cleanUrls = rawList.filter((u) => Boolean(u) && !isNonAudioStreamCandidate(undefined, u));
      if (cleanUrls.length === 0) throw new Error('Empty multiSource URLs');
      return {
        urls: cleanUrls,
        duration: res?.durationSec || officialDuration || track.duration,
        ...(res?.headers ? { headers: res.headers } : {}),
        ...(res?.headersByUrl ? { headersByUrl: res.headersByUrl } : {}),
        ...(res?.skipSegments?.length ? { skipSegments: res.skipSegments } : {}),
        ...(res?.resolvedTitle ? { matchedTitle: res.resolvedTitle } : {}),
        ...(res?.resolvedArtist ? { matchedArtist: res.resolvedArtist } : {}),
        ...(res?.matchedDurationSec ? { matchedDurationSec: res.matchedDurationSec } : {}),
        ...(res?.formatMode ? { formatMode: res.formatMode } : {}),
        ...(res?.verifiedAt ? { verifiedAt: res.verifiedAt } : {}),
      };
    })();

    const jioSaavnTask = (async (): Promise<ClientRaceWinner> => {
      const res = await resolveJioSaavnStreamClient(raceCtrl.signal);
      if (!res || res.urls.length === 0) throw new Error('No JioSaavn stream');
      return res;
    })();

    const validateWinner = async (task: Promise<ClientRaceWinner>): Promise<ClientRaceWinner> => {
      const w = await task;
      if (!w || !w.urls || w.urls.length === 0) {
        throw new Error('Empty stream winner');
      }
      const cleanUrls = w.urls.filter((u) => Boolean(u) && !isNonAudioStreamCandidate(undefined, u));
      if (cleanUrls.length === 0) {
        throw new Error('No audible URLs');
      }
      return {
        ...w,
        urls: cleanUrls,
      };
    };

    let chosenMeta: ClientRaceWinner | null = null;
    try {
      chosenMeta = await Promise.race([
        Promise.any([
          validateWinner(multiSourceTask),
          validateWinner(jioSaavnTask),
          validateWinner(tier1PipedTask),
        ]),
        new Promise<never>((_, reject) => {
          raceCtrl.signal.addEventListener(
            'abort',
            () => reject(new Error('Parallel race timed out or aborted')),
            { once: true }
          );
        }),
      ]);
    } catch {
      chosenMeta = null;
    } finally {
      clearTimeout(raceTimer);
      signal?.removeEventListener('abort', onOuterAbort);
      raceCtrl.abort();
    }

    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');

    // Tier 2: fallback parallel search only if all Tier 1 full-track paths failed
    if (!chosenMeta && !signal?.aborted) {
      const tier2Ids = await runClientSearchTier(
        [studioQueries[2] || studioQueries[0] || '', studioQueries[3] || ''],
        HARD_MAX_DURATION_DIFF_SEC,
        signal
      );
      for (const vid of tier2Ids) {
        if (!collectedVideoIds.includes(vid)) collectedVideoIds.push(vid);
      }
      if (tier2Ids.length > 0) {
        chosenMeta = await verifyClientCandidateStreams(tier2Ids, HARD_MAX_DURATION_DIFF_SEC, signal);
      }
    } else {
      for (const vid of tierIds) {
        if (!collectedVideoIds.includes(vid)) collectedVideoIds.push(vid);
      }
    }

    if (chosenMeta && chosenMeta.urls.length > 0) {
      for (const u of chosenMeta.urls) {
        if (u && !isPreviewAudioUrl(u) && !collectedUrls.includes(u)) {
          collectedUrls.push(u);
        }
      }
      if (chosenMeta.duration >= 70) {
        resolvedDuration = chosenMeta.duration;
      }
      if (chosenMeta.headersByUrl) {
        resolvedStreamHeadersByUrl = { ...chosenMeta.headersByUrl };
      }
      if (chosenMeta.skipSegments?.length) {
        resolvedSkipSegments = chosenMeta.skipSegments;
      }
      if (chosenMeta.matchedTitle) resolvedMatchedTitle = chosenMeta.matchedTitle;
      if (chosenMeta.matchedArtist) resolvedMatchedArtist = chosenMeta.matchedArtist;
      if (chosenMeta.matchedDurationSec) resolvedMatchedDurationSec = chosenMeta.matchedDurationSec;
      if (chosenMeta.formatMode) resolvedFormatMode = chosenMeta.formatMode;
      if (chosenMeta.verifiedAt) resolvedVerifiedAt = chosenMeta.verifiedAt;
      if (collectedUrls.length > 0) {
        resolvedStreamHeaders =
          resolvedStreamHeadersByUrl?.[collectedUrls[0]] || chosenMeta.headers;
      }
    }
  }

  // 2.5 Guaranteed CapacitorHttp multi-source fallback if still unresolved (full-track >= 60s only)
  if (
    collectedUrls.length === 0 &&
    !(isWebServerOrigin() && collectedVideoIds.length > 0) &&
    !signal?.aborted
  ) {
    try {
      const targetDurForFallback =
        officialDuration > 20
          ? officialDuration
          : track.source !== 'piped' && track.duration > 20
          ? Math.round(track.duration)
          : 0;
      const fallbackResolved = await resolveAudioStreamMultiSource(
        `${track.title} ${track.artist}`.trim(),
        collectedVideoIds[0] || (track.source === 'piped' ? track.pipedVideoId : undefined),
        {
          trackId: track.id,
          ...(track.jiosaavnId ? { jiosaavnId: track.jiosaavnId } : {}),
          languageBucket: classifyTrackDNA(track).languageBucket,
          expectedTitle: track.title,
          expectedArtist: track.artist,
          expectedDurationSec: targetDurForFallback,
          category: track.mood,
          formatMode: getCanonicalFormatMode(track.title, track.artist, track.mood),
          signal,
          allowWhileHiddenPlayback: true,
          metadataOnly: Boolean(options?.metadataOnly),
          ...(options?.bypassCache ? { bypassCache: true } : {}),
          ...(options?.bypassCircuitBreaker ? { bypassCircuitBreaker: true } : {}),
          ...(options?.skipPrewarm ? { skipPrewarm: true } : {}),
          ...(options?.excludeUrls?.length ? { excludeUrls: options.excludeUrls } : {}),
          ...(options?.excludeProviders?.length
            ? { excludeProviders: options.excludeProviders }
            : {}),
        }
      );
      const fallbackPrimary = fallbackResolved?.primaryUrl || fallbackResolved?.url || '';
      if (fallbackPrimary) {
        const list =
          fallbackResolved?.candidateUrls?.length
            ? fallbackResolved.candidateUrls
            : [fallbackPrimary, ...(fallbackResolved?.backupUrls || [])];
        for (const u of list) {
          if (u && !isNonAudioStreamCandidate(undefined, u) && !collectedUrls.includes(u)) {
            collectedUrls.push(u);
          }
        }
        if (fallbackResolved?.headersByUrl) {
          resolvedStreamHeadersByUrl = { ...fallbackResolved.headersByUrl };
        }
        if (fallbackResolved?.skipSegments?.length && !resolvedSkipSegments?.length) {
          resolvedSkipSegments = fallbackResolved.skipSegments;
        }
        if (fallbackResolved?.resolvedTitle) resolvedMatchedTitle = fallbackResolved.resolvedTitle;
        if (fallbackResolved?.resolvedArtist) resolvedMatchedArtist = fallbackResolved.resolvedArtist;
        if (fallbackResolved?.matchedDurationSec) resolvedMatchedDurationSec = fallbackResolved.matchedDurationSec;
        if (fallbackResolved?.formatMode) resolvedFormatMode = fallbackResolved.formatMode;
        if (fallbackResolved?.verifiedAt) resolvedVerifiedAt = fallbackResolved.verifiedAt;
        resolvedStreamHeaders =
          resolvedStreamHeadersByUrl?.[collectedUrls[0]] ||
          (fallbackResolved?.headers && fallbackPrimary === collectedUrls[0]
            ? fallbackResolved.headers
            : undefined);
        if (!resolvedDuration && fallbackResolved?.durationSec && fallbackResolved.durationSec >= 60) {
          resolvedDuration = fallbackResolved.durationSec;
        }
      }
    } catch {
      // ignore
    }
  }

  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  const canonicalKey = getTrackCacheKey(track);
  const finalOfficialDuration =
    officialDuration > 20 ? officialDuration : track.officialDuration;
  const finalDuration =
    finalOfficialDuration && finalOfficialDuration > 20
      ? finalOfficialDuration
      : resolvedDuration || track.duration;

  if (collectedUrls.length > 0) {
    const entry: CachedStreamEntry = {
      streamUrl: collectedUrls[0],
      fallbackUrls: collectedUrls.slice(1),
      ...(resolvedStreamHeaders ? { streamHeaders: resolvedStreamHeaders } : {}),
      ...(resolvedStreamHeadersByUrl ? { streamHeadersByUrl: resolvedStreamHeadersByUrl } : {}),
      ...(resolvedSkipSegments?.length ? { skipSegments: resolvedSkipSegments } : {}),
      candidateVideoIds: collectedVideoIds,
      artworkUrl: track.artworkUrl,
      duration: finalDuration,
      ...(finalOfficialDuration ? { officialDuration: finalOfficialDuration } : {}),
      ...(resolvedMatchedTitle ? { matchedTitle: resolvedMatchedTitle } : {}),
      ...(resolvedMatchedArtist ? { matchedArtist: resolvedMatchedArtist } : {}),
      ...(resolvedMatchedDurationSec ? { matchedDurationSec: resolvedMatchedDurationSec } : {}),
      formatMode: resolvedFormatMode || getCanonicalFormatMode(track.title, track.artist, track.mood),
      verifiedAt: resolvedVerifiedAt || Date.now(),
      expiresAt: Date.now() + CLIENT_STREAM_CACHE_TTL_MS,
    };
    setStreamCache(canonicalKey, entry);
    return {
      ...track,
      streamUrl: entry.streamUrl,
      fallbackUrls: entry.fallbackUrls,
      ...(resolvedStreamHeaders ? { streamHeaders: resolvedStreamHeaders } : {}),
      ...(resolvedStreamHeadersByUrl ? { streamHeadersByUrl: resolvedStreamHeadersByUrl } : {}),
      ...(resolvedSkipSegments?.length ? { skipSegments: resolvedSkipSegments } : {}),
      ...(collectedVideoIds.length > 0 ? { pipedVideoId: collectedVideoIds[0] } : {}),
      candidateVideoIds: collectedVideoIds,
      duration: finalDuration,
      ...(finalOfficialDuration ? { officialDuration: finalOfficialDuration } : {}),
    };
  }


  if (collectedVideoIds.length > 0) {
    return {
      ...track,
      streamUrl: '',
      fallbackUrls: [],
      pipedVideoId: collectedVideoIds[0],
      candidateVideoIds: collectedVideoIds,
      duration: finalDuration,
      ...(finalOfficialDuration ? { officialDuration: finalOfficialDuration } : {}),
    };
  }

  return finalOfficialDuration
    ? { ...track, duration: finalDuration, officialDuration: finalOfficialDuration }
    : track;
}

export function hasCachedStream(track: Pick<Track, 'id' | 'title' | 'artist' | 'source' | 'streamUrl'>): boolean {
  if (track.source === 'local') return true;
  return Boolean(getValidCachedStreamEntry(track));
}

export function getCachedPlayableTrack(track: Track): Track | null {
  if (track.source === 'local') return track;
  const cached = getValidCachedStreamEntry(track);
  if (!cached || !cached.streamUrl || isNonAudioStreamCandidate(undefined, cached.streamUrl)) {
    return null;
  }
  const officialDuration = track.officialDuration ?? cached.officialDuration;
  return withGuaranteedTrackArtwork({
    ...track,
    streamUrl: cached.streamUrl,
    fallbackUrls: (cached.fallbackUrls || []).filter(
      (u) => Boolean(u) && !isNonAudioStreamCandidate(undefined, u)
    ),
    ...(cached.streamHeaders ? { streamHeaders: cached.streamHeaders } : {}),
    ...(cached.streamHeadersByUrl ? { streamHeadersByUrl: cached.streamHeadersByUrl } : {}),
    ...(cached.skipSegments?.length ? { skipSegments: cached.skipSegments } : {}),
    ...(cached.candidateVideoIds?.length ? { pipedVideoId: cached.candidateVideoIds[0] } : {}),
    candidateVideoIds: mergeVideoIds(
      cached.candidateVideoIds,
      track.candidateVideoIds,
      !cached.candidateVideoIds?.length && track.source === 'piped'
        ? [track.pipedVideoId]
        : undefined
    ),
    artworkUrl: track.artworkUrl || cached.artworkUrl || '',
    duration: officialDuration || cached.duration || track.duration,
    ...(officialDuration ? { officialDuration } : {}),
  });
}

export async function resolveFreshBackupStreams(
  track: Track,
  options?: {
    excludeUrls?: string[];
    excludeProviders?: string[];
    bypassCache?: boolean;
    bypassCircuitBreaker?: boolean;
  }
): Promise<{
  urls: string[];
  headers?: Record<string, string>;
  headersByUrl?: Record<string, Record<string, string>>;
  videoIds: string[];
  duration: number;
} | null> {
  if (track.source === 'local') return null;

  const excludedUrlSet = new Set(
    (options?.excludeUrls || []).map((u) => (u || '').trim()).filter(Boolean)
  );
  const excludedProviderSet = new Set(
    (options?.excludeProviders || []).map((p) => (p || '').trim().toLowerCase()).filter(Boolean)
  );
  const isCandidateAllowed = (u: string): boolean => {
    const clean = (u || '').trim();
    if (!clean || excludedUrlSet.has(clean)) return false;
    if (isNonAudioStreamCandidate(undefined, clean)) return false;
    if (isSignedStreamUrlExpired(clean)) return false;
    if (excludedProviderSet.size > 0) {
      const inferred = inferAudioProviderFromUrl(clean);
      if (inferred && excludedProviderSet.has(inferred)) return false;
    }
    return true;
  };

  const canonicalKey = getTrackCacheKey(track);
  deleteStreamCacheKey(canonicalKey);

  const officialDuration =
    typeof track.officialDuration === 'number' && track.officialDuration > 20
      ? Math.round(track.officialDuration)
      : (track.source === 'itunes' || track.source === 'deezer') && track.duration > 20
      ? Math.round(track.duration)
      : 0;

  const candidateVideoIds = mergeVideoIds(
    track.candidateVideoIds,
    track.source === 'piped' ? [track.pipedVideoId] : undefined
  );
  const collectedUrls: string[] = [];
  const verifiedVideoIds: string[] = [];
  let resolvedDuration = officialDuration || track.duration;

  const multiSourcePromise = resolveAudioStreamMultiSource(
    `${track.title} ${track.artist}`.trim(),
    candidateVideoIds[0],
    {
      trackId: track.id,
      ...(track.jiosaavnId ? { jiosaavnId: track.jiosaavnId } : {}),
      languageBucket: classifyTrackDNA(track).languageBucket,
      expectedTitle: track.title,
      expectedArtist: track.artist,
      expectedDurationSec: officialDuration || (track.duration > 20 ? Math.round(track.duration) : 0),
      category: track.mood,
      formatMode: getCanonicalFormatMode(track.title, track.artist, track.mood),
      bypassCache: options?.bypassCache ?? true,
      bypassCircuitBreaker: options?.bypassCircuitBreaker ?? true,
      ...(options?.excludeUrls?.length ? { excludeUrls: options.excludeUrls } : {}),
      ...(options?.excludeProviders?.length ? { excludeProviders: options.excludeProviders } : {}),
    }
  ).catch(() => null);

  if (candidateVideoIds.length > 0) {
    const backupCtrl = new AbortController();
    const timer = setTimeout(() => backupCtrl.abort(), PARALLEL_RACE_TIMEOUT_MS);
    try {
      const winner = await Promise.any(
        candidateVideoIds.slice(0, 3).map(async (vid) => {
          const meta = await resolvePipedStreamWithMeta(vid, backupCtrl.signal);
          if (meta.urls.length === 0) throw new Error('Empty backup stream');
          if (meta.duration > 0 && (meta.duration < 60 || (meta.duration > 540 && officialDuration <= 540))) {
            throw new Error('Duration outside 60-540s window');
          }
          if (
            officialDuration > 20 &&
            !isStrictVerifiedStreamDuration(meta.duration, officialDuration, HARD_MAX_DURATION_DIFF_SEC)
          ) {
            throw new Error('Duration mismatch');
          }
          return { vid, meta };
        })
      );
      verifiedVideoIds.push(winner.vid);
      for (const u of winner.meta.urls) {
        if (isCandidateAllowed(u) && !collectedUrls.includes(u)) {
          collectedUrls.push(u);
        }
      }
      if (winner.meta.duration >= 60 && !resolvedDuration) {
        resolvedDuration = winner.meta.duration;
      }
    } catch {
      // ignore backup resolution errors
    } finally {
      clearTimeout(timer);
      backupCtrl.abort();
    }
  }

  const multiBackup = await multiSourcePromise;
  const multiBackupPrimary = multiBackup?.primaryUrl || multiBackup?.url || '';
  if (multiBackup && multiBackupPrimary) {
    const backupList =
      multiBackup.candidateUrls?.length > 0
        ? multiBackup.candidateUrls
        : [multiBackupPrimary, ...(multiBackup.backupUrls || [])];
    for (const u of backupList) {
      if (isCandidateAllowed(u) && !collectedUrls.includes(u)) {
        collectedUrls.push(u);
      }
    }
    if (multiBackup.durationSec && multiBackup.durationSec >= 60 && !resolvedDuration) {
      resolvedDuration = multiBackup.durationSec;
    }
  }

  if (collectedUrls.length === 0) {
    return null;
  }

  const resolvedHeadersByUrl = multiBackup?.headersByUrl;
  const resolvedHeaders =
    resolvedHeadersByUrl?.[collectedUrls[0]] ||
    (multiBackup?.headers && multiBackup.url === collectedUrls[0]
      ? multiBackup.headers
      : undefined);

  const entry: CachedStreamEntry = {
    streamUrl: collectedUrls[0],
    fallbackUrls: collectedUrls.slice(1),
    ...(resolvedHeaders ? { streamHeaders: resolvedHeaders } : {}),
    ...(resolvedHeadersByUrl ? { streamHeadersByUrl: resolvedHeadersByUrl } : {}),
    ...(multiBackup?.skipSegments?.length ? { skipSegments: multiBackup.skipSegments } : {}),
    candidateVideoIds: verifiedVideoIds.length > 0 ? verifiedVideoIds : candidateVideoIds,
    artworkUrl: track.artworkUrl,
    duration: resolvedDuration,
    ...(officialDuration > 20 ? { officialDuration } : {}),
    ...(multiBackup?.resolvedTitle ? { matchedTitle: multiBackup.resolvedTitle } : {}),
    ...(multiBackup?.resolvedArtist ? { matchedArtist: multiBackup.resolvedArtist } : {}),
    ...(multiBackup?.matchedDurationSec ? { matchedDurationSec: multiBackup.matchedDurationSec } : {}),
    formatMode: multiBackup?.formatMode || getCanonicalFormatMode(track.title, track.artist, track.mood),
    verifiedAt: multiBackup?.verifiedAt || Date.now(),
    expiresAt: Date.now() + CLIENT_STREAM_CACHE_TTL_MS,
  };
  setStreamCache(canonicalKey, entry);

  return {
    urls: collectedUrls,
    ...(resolvedHeaders ? { headers: resolvedHeaders } : {}),
    ...(resolvedHeadersByUrl ? { headersByUrl: resolvedHeadersByUrl } : {}),
    videoIds: entry.candidateVideoIds || candidateVideoIds,
    duration: resolvedDuration,
  };
}

export async function resolveTrackPlayable(
  track: Track,
  signal?: AbortSignal,
  options?: {
    metadataOnly?: boolean;
    bypassCache?: boolean;
    bypassCircuitBreaker?: boolean;
    skipPrewarm?: boolean;
    excludeUrls?: string[];
    excludeProviders?: string[];
  }
): Promise<Track> {
  if (track.source === 'local') return track;
  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }
  const resolveStartedAt = Date.now();
  const isPrewarmCall = Boolean(options?.metadataOnly);
  const excludeSet =
    options?.excludeUrls && options.excludeUrls.length > 0
      ? new Set(options.excludeUrls.map((u) => u.trim()).filter(Boolean))
      : null;
  const excludeProviderSet =
    options?.excludeProviders && options.excludeProviders.length > 0
      ? new Set(options.excludeProviders.map((p) => p.trim().toLowerCase()).filter(Boolean))
      : null;
  const isCachedUrlAllowed = (u: string): boolean => {
    if (!u || isNonAudioStreamCandidate(undefined, u)) return false;
    if (excludeSet && excludeSet.has(u)) return false;
    if (excludeProviderSet) {
      const inferred = inferAudioProviderFromUrl(u);
      if (inferred && excludeProviderSet.has(inferred)) return false;
    }
    return true;
  };

  if (!options?.bypassCache) {
    const cached = getValidCachedStreamEntry(track);
    if (cached && isCachedUrlAllowed(cached.streamUrl)) {
      const officialDuration = track.officialDuration ?? cached.officialDuration;
      return withGuaranteedTrackArtwork({
        ...track,
        streamUrl: cached.streamUrl,
        fallbackUrls: (cached.fallbackUrls || []).filter((u) => isCachedUrlAllowed(u)),
        ...(cached.streamHeaders ? { streamHeaders: cached.streamHeaders } : {}),
        ...(cached.streamHeadersByUrl ? { streamHeadersByUrl: cached.streamHeadersByUrl } : {}),
        ...(cached.skipSegments?.length ? { skipSegments: cached.skipSegments } : {}),
        candidateVideoIds: mergeVideoIds(
          cached.candidateVideoIds,
          track.candidateVideoIds,
          !cached.candidateVideoIds?.length && track.source === 'piped'
            ? [track.pipedVideoId]
            : undefined
        ),
        artworkUrl: track.artworkUrl || cached.artworkUrl || '',
        duration: officialDuration || cached.duration || track.duration,
        ...(officialDuration ? { officialDuration } : {}),
        resolveMs: Math.max(0, Date.now() - resolveStartedAt),
        cacheHit: true,
        resolvedProvider: 'cache',
      });
    }
  }

  const canonicalKey = getTrackCacheKey(track);
  const bypassInFlight = Boolean(options?.bypassCache || options?.skipPrewarm);
  const existingPromise = !bypassInFlight ? inFlightResolutions.get(canonicalKey) : undefined;
  if (existingPromise) {
    return await racePromiseWithSignal(existingPromise, signal);
  }

  const controller = new AbortController();
  const resolutionPromise = resolveTrackInternal(track, controller.signal, options)
    .then((res) => ({
      ...res,
      resolveMs: Math.max(0, Date.now() - resolveStartedAt),
      cacheHit: false,
    }))
    .finally(() => {
      if (inFlightResolutions.get(canonicalKey) === resolutionPromise) {
        inFlightResolutions.delete(canonicalKey);
      }
    });
  inFlightResolutions.set(canonicalKey, resolutionPromise);
  return await racePromiseWithSignal(resolutionPromise, signal);
}

export async function prewarmNextTrackMetadataOnly(
  track: Track | null | undefined,
  signal?: AbortSignal
): Promise<Track | null> {
  if (!track || track.source === 'local' || signal?.aborted) return null;
  const cached = getCachedPlayableTrack(track);
  if (cached?.streamUrl) return cached;
  try {
    return await resolveTrackPlayable(track, signal, { metadataOnly: true });
  } catch {
    return null;
  }
}

export async function prewarmTracksConcurrency(
  tracks: Array<Track | null | undefined>,
  _concurrency = 1,
  signal?: AbortSignal
): Promise<void> {
  if (signal?.aborted) return;
  const singleNext = tracks.find(
    (t): t is Track => Boolean(t && t.source !== 'local' && !getValidCachedStreamEntry(t))
  );
  if (!singleNext) return;
  await prewarmNextTrackMetadataOnly(singleNext, signal);
}

export function prefetchTracksInBackground(_tracks: Track[]): void {
  // Disabled intentionally to eliminate background cellular/radio drain on startup.
}

export async function hydrateTrackArtworks(tracks: Track[]): Promise<Track[]> {
  const updated = await Promise.all(
    tracks.map(async (track) => {
      if (track.artworkUrl && track.artworkUrl.startsWith('https://')) {
        return withGuaranteedTrackArtwork(track);
      }
      const matches = await searchItunesMetadata(
        track.searchQuery || `${track.title} ${track.artist}`,
        1
      );
      if (matches[0]?.artworkUrl) {
        return withGuaranteedTrackArtwork({
          ...track,
          artworkUrl: matches[0].artworkUrl,
          duration: track.duration || matches[0].duration,
        });
      }
      return withGuaranteedTrackArtwork(track);
    })
  );
  return updated;
}

const MAX_ARTWORK_CACHE_ENTRIES = 420;
const artworkUrlCache = new Map<string, string>();
let artworkCacheHydrated = false;
let artworkCachePersistTimer: ReturnType<typeof setTimeout> | null = null;

const coverBlobUrlMap = new Map<string, string>();
const inFlightCoverWarmMap = new Map<string, Promise<void>>();
const coverBlobListeners = new Set<() => void>();

function isValidArtworkSrc(url?: string | null): url is string {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  return (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('/')
  );
}

function getArtworkLookupKey(track: Pick<Track, 'title' | 'artist'>): string {
  const t = normalizeTitle(track.title || '');
  const a = normalizeArtistKey(track.artist || '');
  return t && a ? `${t}::${a}` : t || '';
}

function hydrateArtworkUrlCache(): void {
  if (artworkCacheHydrated) return;
  artworkCacheHydrated = true;
  if (typeof localStorage === 'undefined') return;
  try {
    const raw = localStorage.getItem(ARTWORK_CACHE_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, string>;
    if (!parsed || typeof parsed !== 'object') return;
    for (const [k, v] of Object.entries(parsed)) {
      if (k && isValidArtworkSrc(v) && v !== FALLBACK_TRACK_ARTWORK_URL) {
        artworkUrlCache.set(k, v.includes('mzstatic.com') ? upgradeItunesArtwork(v) : v);
      }
    }
  } catch {
    // ignore storage errors
  }
}

function scheduleArtworkUrlCachePersist(): void {
  if (typeof localStorage === 'undefined') return;
  if (artworkCachePersistTimer !== null) return;
  artworkCachePersistTimer = setTimeout(() => {
    artworkCachePersistTimer = null;
    try {
      while (artworkUrlCache.size > MAX_ARTWORK_CACHE_ENTRIES) {
        const oldest = artworkUrlCache.keys().next().value;
        if (!oldest) break;
        artworkUrlCache.delete(oldest);
      }
      localStorage.setItem(
        ARTWORK_CACHE_STORAGE_KEY,
        JSON.stringify(Object.fromEntries(artworkUrlCache.entries()))
      );
    } catch {
      // ignore storage errors
    }
  }, 200);
}

export function cacheResolvedTrackArtwork(track: Track | null | undefined): void {
  if (!track) return;
  hydrateArtworkUrlCache();
  const rawArt = (track.artworkUrl || '').trim();
  if (!rawArt.startsWith('https://')) return;
  const upgraded = rawArt.includes('mzstatic.com') ? upgradeItunesArtwork(rawArt) : rawArt;
  let dirty = false;
  if (track.id && artworkUrlCache.get(track.id) !== upgraded) {
    artworkUrlCache.set(track.id, upgraded);
    dirty = true;
  }
  const titleKey = getArtworkLookupKey(track);
  if (titleKey && artworkUrlCache.get(titleKey) !== upgraded) {
    artworkUrlCache.set(titleKey, upgraded);
    dirty = true;
  }
  if (dirty) {
    scheduleArtworkUrlCachePersist();
  }
}

function resolveStarterFallbackArtwork(track: Pick<Track, 'id' | 'title' | 'artist'>): string {
  const targetKey = getArtworkLookupKey(track);
  for (const list of Object.values(STARTER_TRACKS_BY_MOOD)) {
    for (const item of list) {
      if (
        (track.id && item.id === track.id) ||
        (targetKey && getArtworkLookupKey(item) === targetKey)
      ) {
        if (isValidArtworkSrc(item.artworkUrl)) {
          return item.artworkUrl;
        }
      }
    }
  }
  return '';
}

export function withGuaranteedTrackArtwork(track: Track): Track {
  hydrateArtworkUrlCache();
  const direct = (track.artworkUrl || '').trim();
  if (isValidArtworkSrc(direct) && direct !== FALLBACK_TRACK_ARTWORK_URL) {
    const normalized = direct.includes('mzstatic.com') ? upgradeItunesArtwork(direct) : direct;
    cacheResolvedTrackArtwork(
      normalized === direct ? track : { ...track, artworkUrl: normalized }
    );
    return normalized === track.artworkUrl ? track : { ...track, artworkUrl: normalized };
  }

  const byId = track.id ? artworkUrlCache.get(track.id) : undefined;
  const byTitle = artworkUrlCache.get(getArtworkLookupKey(track));
  const starterArt = resolveStarterFallbackArtwork(track);
  const resolved = byId || byTitle || starterArt || FALLBACK_TRACK_ARTWORK_URL;
  return {
    ...track,
    artworkUrl: resolved,
  };
}

export function withGuaranteedTrackArtworks(tracks: Track[]): Track[] {
  return tracks.map(withGuaranteedTrackArtwork);
}

export function subscribeCoverBlobReady(listener: () => void): () => void {
  coverBlobListeners.add(listener);
  return () => {
    coverBlobListeners.delete(listener);
  };
}

function notifyCoverBlobListeners(): void {
  coverBlobListeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // ignore subscriber errors
    }
  });
}

export function resolveCoverDisplayUrl(rawUrl?: string | null): string {
  const clean = (rawUrl || '').trim();
  if (!isValidArtworkSrc(clean)) {
    return FALLBACK_TRACK_ARTWORK_URL;
  }
  const normalized = clean.includes('mzstatic.com') ? upgradeItunesArtwork(clean) : clean;
  const blobUrl = coverBlobUrlMap.get(normalized) || coverBlobUrlMap.get(clean);
  return blobUrl || normalized;
}

async function warmSingleCoverInCacheApi(rawUrl: string): Promise<void> {
  const clean = rawUrl.trim();
  if (!clean.startsWith('https://')) return;
  const normalized = clean.includes('mzstatic.com') ? upgradeItunesArtwork(clean) : clean;
  if (coverBlobUrlMap.has(normalized)) return;

  const existing = inFlightCoverWarmMap.get(normalized);
  if (existing) return existing;

  const task = (async () => {
    try {
      if (typeof Image !== 'undefined') {
        const preloadImg = new Image();
        preloadImg.decoding = 'async';
        preloadImg.src = normalized;
      }
      if (typeof caches === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) {
        return;
      }
      const cache = await caches.open(COVER_CACHE_API_NAME);
      let response = await cache.match(normalized);
      if (!response) {
        const fetched = await fetch(normalized, { mode: 'cors', credentials: 'omit' });
        if (fetched.ok) {
          await cache.put(normalized, fetched.clone());
          response = fetched;
        }
      }
      if (response) {
        const blob = await response.blob();
        if (blob && blob.size > 0) {
          const objectUrl = URL.createObjectURL(blob);
          coverBlobUrlMap.set(normalized, objectUrl);
          if (clean !== normalized) {
            coverBlobUrlMap.set(clean, objectUrl);
          }
          notifyCoverBlobListeners();
        }
      }
    } catch {
      // keep standard HTTP/HTTPS image decoding when CORS Cache API isn't permitted
    } finally {
      inFlightCoverWarmMap.delete(normalized);
    }
  })();

  inFlightCoverWarmMap.set(normalized, task);
  return task;
}

export function prewarmTopCoverArt(tracks: Track[], limit = 24): void {
  if (typeof window === 'undefined' || !Array.isArray(tracks) || tracks.length === 0) return;
  const seenUrls = new Set<string>();
  const targets: string[] = [];
  for (const track of tracks) {
    const guaranteed = withGuaranteedTrackArtwork(track);
    const url = (guaranteed.artworkUrl || '').trim();
    if (!url.startsWith('https://') || seenUrls.has(url)) continue;
    seenUrls.add(url);
    targets.push(url);
    if (targets.length >= limit) break;
  }
  if (targets.length === 0) return;
  for (const url of targets) {
    void warmSingleCoverInCacheApi(url);
  }
}

export interface HomeFeedSnapshot {
  selectedMood?: MoodCategory;
  homeTracks?: Track[];
  personalizedTracks?: Track[];
  selectedEra?: HomeEraId;
  eraTracks?: Track[];
  personalizedShelves?: PersonalizedHomeShelves;
  updatedAt?: number;
}

export function readHomeSnapshotFromStorage(): HomeFeedSnapshot | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(HOME_SNAPSHOT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as HomeFeedSnapshot;
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      ...parsed,
      homeTracks: Array.isArray(parsed.homeTracks)
        ? withGuaranteedTrackArtworks(parsed.homeTracks)
        : undefined,
      personalizedTracks: Array.isArray(parsed.personalizedTracks)
        ? withGuaranteedTrackArtworks(parsed.personalizedTracks)
        : undefined,
      eraTracks: Array.isArray(parsed.eraTracks)
        ? withGuaranteedTrackArtworks(parsed.eraTracks)
        : undefined,
      personalizedShelves: parsed.personalizedShelves
        ? {
            ...parsed.personalizedShelves,
            topShelfTitle: 'Untuk Kamu',
            topShelfTracks: withGuaranteedTrackArtworks(
              (parsed.personalizedShelves.topShelfTracks || []).slice(0, 6)
            ),
            artistShelves: [],
            vibeShelfTitle: '',
            vibeShelfSubtitle: '',
            vibeShelfTracks: [],
          }
        : undefined,
    };
  } catch {
    return null;
  }
}

export function saveHomeSnapshotToStorage(snapshot: HomeFeedSnapshot): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const payload: HomeFeedSnapshot = {
      ...snapshot,
      homeTracks: snapshot.homeTracks ? withGuaranteedTrackArtworks(snapshot.homeTracks) : undefined,
      personalizedTracks: snapshot.personalizedTracks
        ? withGuaranteedTrackArtworks(snapshot.personalizedTracks)
        : undefined,
      eraTracks: snapshot.eraTracks ? withGuaranteedTrackArtworks(snapshot.eraTracks) : undefined,
      personalizedShelves: snapshot.personalizedShelves
        ? {
            ...snapshot.personalizedShelves,
            topShelfTitle: 'Untuk Kamu',
            topShelfTracks: withGuaranteedTrackArtworks(
              (snapshot.personalizedShelves.topShelfTracks || []).slice(0, 6)
            ),
            artistShelves: [],
            vibeShelfTitle: '',
            vibeShelfSubtitle: '',
            vibeShelfTracks: [],
          }
        : undefined,
      updatedAt: Date.now(),
    };
    localStorage.setItem(HOME_SNAPSHOT_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage quota errors
  }
}

if (typeof window !== 'undefined') {
  hydrateArtworkUrlCache();
  const bootStarterPool = deduplicateTracks([
    ...(STARTER_TRACKS_BY_MOOD['Viral TikTok'] || []),
    ...(STARTER_TRACKS_BY_MOOD['Senang'] || []),
    ...(STARTER_TRACKS_BY_MOOD['Bersantai'] || []),
    ...(STARTER_TRACKS_BY_MOOD['Jedag-Jedug'] || []),
  ]);
  const snapshot = readHomeSnapshotFromStorage();
  const bootTargets = deduplicateTracks([
    ...(snapshot?.homeTracks || []),
    ...(snapshot?.personalizedShelves?.topShelfTracks || []),
    ...(snapshot?.personalizedTracks || []),
    ...bootStarterPool,
  ]);
  prewarmTopCoverArt(bootTargets, 24);
}
