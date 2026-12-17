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
import { isValidStudioMatch, resolveAudioStreamMultiSource } from './audioResolver';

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

const PARALLEL_RACE_TIMEOUT_MS = 3500;

export const CLIENT_STREAM_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const STREAM_CACHE_STORAGE_KEY = 'soundway_stream_cache_v466_complete';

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
  trackHint?: Pick<Track, 'id' | 'title' | 'artist'>
): void {
  hydrateStreamCacheFromStorage();
  const cleanBad = (badUrl || '').trim();
  const hintKey = trackHint ? getTrackCacheKey(trackHint) : '';
  let changed = false;

  for (const [key, entry] of Array.from(streamCache.entries())) {
    const matchesTrack =
      Boolean(trackHint) && (key === trackHint?.id || (Boolean(hintKey) && key === hintKey));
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

function getValidCachedStreamEntry(track: Pick<Track, 'id' | 'title' | 'artist'>): CachedStreamEntry | null {
  hydrateStreamCacheFromStorage();
  const now = Date.now();
  const byId = streamCache.get(track.id);
  if (byId) {
    if (byId.expiresAt > now && !isNonAudioStreamCandidate(undefined, byId.streamUrl)) return byId;
    deleteStreamCacheKey(track.id);
  }
  const keyByTitle = getTrackCacheKey(track);
  const byTitle = streamCache.get(keyByTitle);
  if (byTitle) {
    if (byTitle.expiresAt > now && !isNonAudioStreamCandidate(undefined, byTitle.streamUrl)) {
      return byTitle;
    }
    deleteStreamCacheKey(keyByTitle);
  }
  return null;
}

function getTrackCacheKey(track: Pick<Track, 'title' | 'artist'>): string {
  return `${track.title.toLowerCase().replace(/\s+/g, ' ').trim()}::${track.artist
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()}`;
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
    lower.includes('akamaized.net') ||
    lower.includes('api.audius.co') ||
    lower.includes('audius.co')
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
interface InFlightTrackResolution {
  promise: Promise<Track>;
  controller: AbortController;
  waiters: number;
}
const inFlightResolutions = new Map<string, InFlightTrackResolution>();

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
  externalSignal?: AbortSignal
): Promise<Response> {
  if (externalSignal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }
  const signal = createTimeoutAbortSignal(timeoutMs, externalSignal);
  return await fetch(url, { signal });
}

async function fetchJsonWithTimeout<T>(
  url: string,
  timeoutMs = 4500,
  externalSignal?: AbortSignal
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

      return {
        ok: res.status >= 200 && res.status < 300,
        status: res.status,
        data: parsed,
      };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
      // Fall through to standard fetchWithTimeout if CapacitorHttp plugin call fails
    }
  }

  const res = await fetchWithTimeout(url, timeoutMs, externalSignal);
  if (!res.ok) {
    return { ok: false, status: res.status, data: null };
  }
  const data = (await res.json()) as T;
  return { ok: true, status: res.status, data };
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
  limit = 15,
  country: 'ID' | 'US' = 'ID'
): Promise<Track[]> {
  try {
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(
      term
    )}&country=${country}&media=music&entity=song&limit=${limit}&lang=en_us`;
    const res = await fetchJsonWithTimeout<{ results?: Record<string, unknown>[] }>(url, 5500);
    if (!res.ok || !res.data) return [];
    const results = Array.isArray(res.data.results) ? res.data.results : [];
    return withGuaranteedTrackArtworks(
      results
        .map(normalizeItunesTrack)
        .filter((t): t is Track => t !== null)
    );
  } catch {
    return [];
  }
}

export async function searchDeezerTracks(
  term: string,
  limit = 25
): Promise<Track[]> {
  try {
    const url = `https://api.deezer.com/search?q=${encodeURIComponent(term)}&limit=${limit}`;
    const res = await fetchJsonWithTimeout<{
      data?: Array<{
        id?: number;
        title?: string;
        title_short?: string;
        duration?: number;
        artist?: { name?: string };
        album?: { cover_xl?: string; cover_big?: string; cover_medium?: string };
      }>;
    }>(url, 4500);
    if (!res.ok || !res.data) return [];
    const items = Array.isArray(res.data.data) ? res.data.data : [];
    return withGuaranteedTrackArtworks(
      items
        .map((item): Track | null => {
          const title = (item.title || item.title_short || '').trim();
          const artist = (item.artist?.name || '').trim();
          const dur = typeof item.duration === 'number' ? Math.round(item.duration) : 0;
          const art =
            item.album?.cover_xl || item.album?.cover_big || item.album?.cover_medium || '';
          if (!item.id || !title || !artist || !art.startsWith('https://') || dur <= 45) {
            return null;
          }
          return {
            id: `deezer_${item.id}`,
            title,
            artist,
            artworkUrl: art,
            streamUrl: '',
            searchQuery: `${title} ${artist}`.trim(),
            source: 'deezer',
            duration: dur,
            officialDuration: dur,
          };
        })
        .filter((t): t is Track => t !== null)
    );
  } catch {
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
  /\b(siaran\s*ulang|siaran\s*langsung|podcast|full\s*album|mixtape|kompilasi|compilation|reaction|karaoke|replay)\b/i;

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

export type ChartPlatform = 'youtube' | 'deezer' | 'apple' | 'lastfm';

export const MULTI_CHART_STORAGE_KEY = 'soundway_multi_charts_v1';
export const MULTI_CHART_CACHE_TTL_MS = 4 * 60 * 60 * 1000; // 4 jam
const CHART_SOURCE_TIMEOUT_MS = 3000;

export interface MultiPlatformRawCandidate {
  platform: ChartPlatform;
  title: string;
  artist: string;
  duration?: number;
  rank: number;
  listeners?: number;
  releaseDate?: string;
  artworkUrl?: string;
  videoId?: string;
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
  /\b(podcast|full\s*album|kompilasi|compilation|kumpulan\s*lagu|1\s*jam|nonstop|megamix|mixtape|medley|parodi|parody|karaoke|ringtone|fancam|concert\s*cam|live\s*at|live\s*in|live\s*session|rekaman|reaction|unboxing|vlog|tutorial|episode|ep\.?\s*\d+|angel\s*bite|flower\s*in\s*a\s*hurri|giii\s*rip|puting\s*beliung|prankstar|seruni\s*vela|akustik\s*minimal|dj\s*kane|in\s*the\s*style\s*of|tribute\s*to)\b/i;

export function isCleanMultiChartCandidate(
  cand: Pick<MultiPlatformRawCandidate, 'title' | 'artist' | 'duration'>
): boolean {
  const combined = `${cand.title} ${cand.artist}`.trim();
  if (!cand.title.trim() || !cand.artist.trim()) return false;
  if (MULTI_CHART_ANTI_SPAM_RE.test(combined)) return false;
  if (typeof cand.duration === 'number' && cand.duration > 0) {
    if (cand.duration < 75 || cand.duration > 480) return false;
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
    listeners: number;
    bestRank: number;
    rankSum: number;
    platforms: Set<ChartPlatform>;
  }

  const buckets = new Map<string, AggregatedEntry[]>();

  for (const raw of candidates) {
    const cleaned =
      raw.platform === 'youtube'
        ? cleanPlaylistTrackTitleAndArtist(raw.title, raw.artist)
        : { title: raw.title.trim(), artist: raw.artist.trim() };

    if (
      !isCleanMultiChartCandidate({
        title: cleaned.title,
        artist: cleaned.artist,
        duration: raw.duration,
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

    const safeRank = raw.rank > 0 ? raw.rank : 30;
    const safeDur =
      typeof raw.duration === 'number' && raw.duration >= 75 && raw.duration <= 480
        ? Math.round(raw.duration)
        : 0;
    const safeArt =
      raw.artworkUrl && raw.artworkUrl.startsWith('https://')
        ? upgradeItunesArtwork(raw.artworkUrl)
        : '';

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
        listeners: raw.listeners && raw.listeners > 0 ? raw.listeners : 0,
        bestRank: safeRank,
        rankSum: safeRank,
        platforms: new Set<ChartPlatform>([raw.platform]),
      };
      list.push(matched);
      buckets.set(titleKey, list);
    } else {
      matched.platforms.add(raw.platform);
      matched.bestRank = Math.min(matched.bestRank, safeRank);
      matched.rankSum += safeRank;
      if (safeDur > 0 && matched.duration === 0) matched.duration = safeDur;
      if (raw.videoId && !matched.videoId) matched.videoId = raw.videoId;
      if (raw.releaseDate && !matched.releaseDate) matched.releaseDate = raw.releaseDate;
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
      if (raw.platform === 'apple' || raw.platform === 'deezer') {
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
      const isRecent = isRecentReleaseWithin6Months(entry.releaseDate, nowMs);

      let score = Math.max(1, 35 - entry.bestRank);
      if (entry.platforms.size > 1) {
        score += 50 + (entry.platforms.size - 2) * 14;
      }
      if (entry.bestRank <= 15) {
        score += 25;
      }
      if (isRecent) {
        score += 15;
      }
      if (entry.listeners > 0) {
        score += Math.min(18, Math.log10(entry.listeners + 1) * 2.5);
      }

      const rawIdKey = `${entry.titleKey}::${entry.primaryArtistKey}`;
      const asciiSlug = rawIdKey.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
      const idBase = `${asciiSlug.slice(0, 32) || 'u'}_${stableTrackHash(rawIdKey)}`;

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
        ...(entry.listeners > 0 ? { listeners: entry.listeners } : {}),
      };

      scored.push({
        track,
        score,
        platforms: platformList,
        bestRank: entry.bestRank,
        isRecent,
      });
    }
  }

  return scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.bestRank - b.bestRank;
  });
}

export function readStoredMultiCharts(
  nowMs = Date.now()
): { data: MultiPlatformChartsResult; isExpired: boolean } | null {
  if (typeof localStorage === 'undefined') return null;
  try {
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
    const data: MultiPlatformChartsResult = {
      consensusTop9: parsed.consensusTop9,
      youtubeTrending: Array.isArray(parsed.youtubeTrending) ? parsed.youtubeTrending : [],
      crossPlatformHits: Array.isArray(parsed.crossPlatformHits) ? parsed.crossPlatformHits : [],
      allRankedTracks: Array.isArray(parsed.allRankedTracks)
        ? parsed.allRankedTracks
        : parsed.consensusTop9,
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

async function fetchYoutubeMusicTrendingIndonesia(): Promise<MultiPlatformRawCandidate[]> {
  if (isWebServerOrigin()) {
    try {
      const res = await fetchWithTimeout('/api/piped-trending?region=ID', CHART_SOURCE_TIMEOUT_MS);
      if (res.ok) {
        const json = (await res.json()) as {
          items?: Array<{
            title?: string;
            artist?: string;
            duration?: number;
            videoId?: string;
            thumbnail?: string;
            rank?: number;
          }>;
        };
        return (Array.isArray(json.items) ? json.items : [])
          .filter((it) => it.title)
          .map((it, idx) => ({
            platform: 'youtube' as const,
            title: it.title || '',
            artist: it.artist || 'YouTube Music',
            duration: typeof it.duration === 'number' ? it.duration : 0,
            rank: typeof it.rank === 'number' && it.rank > 0 ? it.rank : idx + 1,
            videoId: it.videoId,
            artworkUrl: it.thumbnail,
          }));
      }
    } catch {
      return [];
    }
    return [];
  }

  const fetchDirectTrending = async (): Promise<MultiPlatformRawCandidate[]> => {
    try {
      return await Promise.any(
        PIPED_INSTANCES.map(async (base) => {
          const res = await fetchJsonWithTimeout<
            Array<{
              url?: string;
              title?: string;
              uploaderName?: string;
              duration?: number;
              thumbnail?: string;
            }>
          >(`${base}/trending?region=ID`, CHART_SOURCE_TIMEOUT_MS);
          if (!res.ok || !Array.isArray(res.data)) throw new Error('Piped trending failed');
          const items = res.data
            .map((it, idx): MultiPlatformRawCandidate | null => {
              const m = it.url?.match(/[?&]v=([^&]+)/) || it.url?.match(/\/watch\/([^/?]+)/);
              const vid = m?.[1];
              const dur = typeof it.duration === 'number' ? Math.round(it.duration) : 0;
              if (!vid || !it.title) return null;
              if (dur > 0 && (dur < 75 || dur > 480)) return null;
              return {
                platform: 'youtube',
                title: it.title,
                artist: it.uploaderName || 'YouTube Music',
                duration: dur,
                rank: idx + 1,
                videoId: vid,
                artworkUrl: it.thumbnail,
              };
            })
            .filter((x): x is MultiPlatformRawCandidate => x !== null);
          if (items.length === 0) throw new Error('Empty trending');
          return items;
        })
      );
    } catch {
      return [];
    }
  };

  const [trendingRes, playlistItems] = await Promise.allSettled([
    fetchDirectTrending(),
    fetchPipedChartPlaylistTracks(
      ['Top 100 Music Videos Indonesia', 'Trending Music Indonesia'],
      [YOUTUBE_TOP_100_INDONESIA_PLAYLIST_ID]
    ),
  ]);

  const out: MultiPlatformRawCandidate[] = [];
  if (trendingRes.status === 'fulfilled') out.push(...trendingRes.value);
  if (playlistItems.status === 'fulfilled') {
    playlistItems.value.forEach((it, idx) => {
      out.push({
        platform: 'youtube',
        title: it.title,
        artist: it.artist,
        duration: it.duration,
        rank: idx + 1,
        videoId: it.videoId,
        artworkUrl: it.thumbnail,
      });
    });
  }
  return out;
}

async function fetchDeezerTopChart(): Promise<MultiPlatformRawCandidate[]> {
  if (isWebServerOrigin()) {
    try {
      const res = await fetchWithTimeout('/api/deezer-chart', CHART_SOURCE_TIMEOUT_MS);
      if (res.ok) {
        const json = (await res.json()) as {
          items?: Array<{
            title?: string;
            artist?: string;
            duration?: number;
            thumbnail?: string;
            rank?: number;
          }>;
        };
        return (Array.isArray(json.items) ? json.items : [])
          .filter((it) => it.title && it.artist)
          .map((it, idx) => ({
            platform: 'deezer' as const,
            title: it.title || '',
            artist: it.artist || '',
            duration: typeof it.duration === 'number' ? it.duration : 0,
            rank: typeof it.rank === 'number' && it.rank > 0 ? it.rank : idx + 1,
            artworkUrl: it.thumbnail,
          }));
      }
    } catch {
      return [];
    }
    return [];
  }

  try {
    const res = await fetchJsonWithTimeout<{
      data?: Array<{
        title?: string;
        duration?: number;
        position?: number;
        artist?: { name?: string };
        album?: { cover_xl?: string; cover_big?: string };
      }>;
    }>('https://api.deezer.com/chart/0/tracks?limit=30', CHART_SOURCE_TIMEOUT_MS);
    if (!res.ok || !res.data) return [];
    return (Array.isArray(res.data.data) ? res.data.data : [])
      .map((it, idx): MultiPlatformRawCandidate | null => {
        const title = it.title?.trim() || '';
        const artist = it.artist?.name?.trim() || '';
        if (!title || !artist) return null;
        return {
          platform: 'deezer',
          title,
          artist,
          duration: typeof it.duration === 'number' ? Math.round(it.duration) : 0,
          rank: typeof it.position === 'number' && it.position > 0 ? it.position : idx + 1,
          artworkUrl: it.album?.cover_xl || it.album?.cover_big || '',
        };
      })
      .filter((x): x is MultiPlatformRawCandidate => x !== null);
  } catch {
    return [];
  }
}

async function fetchAppleItunesTop30Indonesia(limit: 15 | 30 = 30): Promise<MultiPlatformRawCandidate[]> {
  if (isWebServerOrigin() && limit === 30) {
    try {
      const res = await fetchWithTimeout('/api/itunes-topsongs', CHART_SOURCE_TIMEOUT_MS);
      if (res.ok) {
        const json = (await res.json()) as {
          items?: Array<{
            title?: string;
            artist?: string;
            thumbnail?: string;
            rank?: number;
            releaseDate?: string;
          }>;
        };
        const items = (Array.isArray(json.items) ? json.items : [])
          .filter((it) => it.title && it.artist)
          .map((it, idx) => ({
            platform: 'apple' as const,
            title: it.title || '',
            artist: it.artist || '',
            rank: typeof it.rank === 'number' && it.rank > 0 ? it.rank : idx + 1,
            artworkUrl: it.thumbnail,
            releaseDate: it.releaseDate,
          }));
        if (items.length > 0) return items;
      }
    } catch {
      // fall through to public CORS-friendly iTunes RSS URL
    }
  }

  try {
    const res = await fetchJsonWithTimeout<{
      feed?: {
        entry?: Array<{
          ['im:name']?: { label?: string };
          ['im:artist']?: { label?: string };
          ['im:image']?: Array<{ label?: string }>;
          ['im:releaseDate']?: { label?: string };
        }>;
      };
    }>(`https://itunes.apple.com/id/rss/topsongs/limit=${limit}/json`, 4500);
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
          platform: 'apple',
          title,
          artist,
          rank: idx + 1,
          artworkUrl: rawThumb ? upgradeItunesArtwork(rawThumb) : '',
          releaseDate: entry['im:releaseDate']?.label,
        };
      })
      .filter((x): x is MultiPlatformRawCandidate => x !== null);
  } catch {
    return [];
  }
}

async function fetchLastFmMultiPlatformCharts(): Promise<MultiPlatformRawCandidate[]> {
  if (isWebServerOrigin()) {
    try {
      const res = await fetchWithTimeout('/api/lastfm-charts', CHART_SOURCE_TIMEOUT_MS);
      if (res.ok) {
        const json = (await res.json()) as {
          items?: Array<{
            title?: string;
            artist?: string;
            duration?: number;
            listeners?: number;
            rank?: number;
          }>;
        };
        return (Array.isArray(json.items) ? json.items : [])
          .filter((it) => it.title && it.artist)
          .map((it, idx) => ({
            platform: 'lastfm' as const,
            title: it.title || '',
            artist: it.artist || '',
            duration: typeof it.duration === 'number' ? it.duration : 0,
            listeners: typeof it.listeners === 'number' ? it.listeners : 0,
            rank: typeof it.rank === 'number' && it.rank > 0 ? it.rank : idx + 1,
          }));
      }
    } catch {
      return [];
    }
    return [];
  }

  type LastFmGeoPayload = {
    tracks?: {
      track?: Array<{
        name?: string;
        duration?: string | number;
        listeners?: string | number;
        artist?: { name?: string };
      }>;
    };
  };

  const [geoRes, globalRes] = await Promise.allSettled([
    fetchJsonWithTimeout<LastFmGeoPayload>(
      'https://ws.audioscrobbler.com/2.0/?method=geo.gettoptracks&country=indonesia&api_key=b25b959554ed76058ac220b7b2e0a026&format=json&limit=25',
      CHART_SOURCE_TIMEOUT_MS
    ),
    fetchJsonWithTimeout<LastFmGeoPayload>(
      'https://ws.audioscrobbler.com/2.0/?method=chart.gettoptracks&api_key=b25b959554ed76058ac220b7b2e0a026&format=json&limit=25',
      CHART_SOURCE_TIMEOUT_MS
    ),
  ]);

  const parseTracks = (
    settled: PromiseSettledResult<{ ok: boolean; status: number; data: LastFmGeoPayload | null }>
  ): MultiPlatformRawCandidate[] => {
    if (settled.status !== 'fulfilled' || !settled.value.ok || !settled.value.data) return [];
    const items = Array.isArray(settled.value.data?.tracks?.track)
      ? settled.value.data.tracks.track
      : [];
    return items
      .map((it, idx): MultiPlatformRawCandidate | null => {
        const title = it.name?.trim() || '';
        const artist = it.artist?.name?.trim() || '';
        const dur = Number(it.duration || 0);
        const listeners = Number(it.listeners || 0);
        if (!title || !artist) return null;
        return {
          platform: 'lastfm',
          title,
          artist,
          duration: Number.isFinite(dur) && dur > 0 ? Math.round(dur) : 0,
          listeners: Number.isFinite(listeners) && listeners > 0 ? listeners : 0,
          rank: idx + 1,
        };
      })
      .filter((x): x is MultiPlatformRawCandidate => x !== null);
  };

  return [...parseTracks(geoRes), ...parseTracks(globalRes)];
}

async function enrichTracksWithItunesHdMetadata(
  entries: ScoredConsensusEntry[],
  maxCount = 26
): Promise<ScoredConsensusEntry[]> {
  const head = entries.slice(0, maxCount);
  const settled = await Promise.allSettled(
    head.map(async (entry): Promise<ScoredConsensusEntry | null> => {
      const t = entry.track;
      const alreadyHd =
        t.artworkUrl.includes('mzstatic.com') &&
        t.artworkUrl.includes('600x600bb') &&
        Boolean(t.releaseDate) &&
        t.duration >= 75;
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
          return t.artworkUrl.startsWith('https://') && (t.duration === 0 || isCleanQualityTrack(t))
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
            bestMatch.duration >= 75 && bestMatch.duration <= 480
              ? bestMatch.duration
              : t.duration;
          if (finalDuration > 0 && (finalDuration < 75 || finalDuration > 480)) return null;

          const mergedTrack: Track = {
            ...bestMatch,
            artworkUrl: upgradeItunesArtwork(bestMatch.artworkUrl),
            duration: finalDuration,
            ...(finalDuration > 0 ? { officialDuration: finalDuration } : {}),
            mood: 'Viral TikTok',
            ...(t.listeners ? { listeners: t.listeners } : {}),
          };

          const recentBonus =
            !entry.isRecent && isRecentReleaseWithin6Months(mergedTrack.releaseDate) ? 15 : 0;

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
        (t.duration === 0 || (t.duration >= 75 && t.duration <= 480 && isCleanQualityTrack(t)))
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
      if (b.score !== a.score) return b.score - a.score;
      return a.bestRank - b.bestRank;
    });
}

export const VIRAL_DATA_VERSION_STORAGE_KEY = 'soundway_viral_data_version_v1';
export const LATIN_CATALOG_VERSION_KEY = 'soundway_latin_catalog_v2';
export const ARTWORK_CACHE_STORAGE_KEY = 'soundway_artwork_cache_v1';
export const HOME_SNAPSHOT_STORAGE_KEY = 'soundway_home_snapshot_v1';
export const LIVE_HOME_STORAGE_KEY = 'soundway_live_home_v1';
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
        key === MULTI_CHART_STORAGE_KEY ||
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
    const raw = localStorage.getItem(LIVE_HOME_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LiveHomeSnapshot>;
    if (!parsed || typeof parsed.fetchedAt !== 'number' || !parsed.moodTracks) {
      return null;
    }
    const sanitizeList = (list: unknown): Track[] =>
      Array.isArray(list) ? withGuaranteedTrackArtworks(list as Track[]) : [];
    const moodTracks: Record<MoodCategory, Track[]> = {
      'Viral TikTok': sanitizeList(parsed.moodTracks['Viral TikTok']),
      Senang: sanitizeList(parsed.moodTracks['Senang']),
      Bersantai: sanitizeList(parsed.moodTracks['Bersantai']),
      'Jedag-Jedug': sanitizeList(parsed.moodTracks['Jedag-Jedug']),
    };
    if (moodTracks['Viral TikTok'].length === 0) {
      return null;
    }
    const youtubeTrending = sanitizeList(parsed.youtubeTrending);
    const crossPlatformHits = sanitizeList(parsed.crossPlatformHits);
    const allRankedTracks = sanitizeList(parsed.allRankedTracks);
    return {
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
  } catch {
    return null;
  }
}

export function saveLiveHomeSnapshot(snapshot: LiveHomeSnapshot): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(LIVE_HOME_STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // ignore storage quota errors
  }
}

function getCuratedViralFallbackTracks(): Track[] {
  return withGuaranteedTrackArtworks(STARTER_TRACKS_BY_MOOD['Viral TikTok'] || []);
}

function getCuratedTopHitsTracks(): Track[] {
  return withGuaranteedTrackArtworks(
    deduplicateTracksByTitle([
      ...(STARTER_TRACKS_BY_MOOD['Viral TikTok'] || []),
      ...(STARTER_TRACKS_BY_MOOD['Senang'] || []),
      ...(STARTER_TRACKS_BY_MOOD['Bersantai'] || []),
      ...(STARTER_TRACKS_BY_MOOD['Jedag-Jedug'] || []),
    ]).slice(0, 12)
  );
}

async function fetchAppleMusicMostPlayedIndonesia(): Promise<MultiPlatformRawCandidate[]> {
  try {
    const res = await fetchJsonWithTimeout<{
      feed?: {
        results?: Array<{
          name?: string;
          artistName?: string;
          artworkUrl100?: string;
          releaseDate?: string;
        }>;
      };
    }>('https://rss.marketingtools.apple.com/api/v2/id/music/most-played/25/songs.json', 4500);
    if (!res.ok || !res.data?.feed?.results) return [];
    return res.data.feed.results
      .map((item, idx): MultiPlatformRawCandidate | null => {
        const title = item.name?.trim() || '';
        const artist = item.artistName?.trim() || '';
        if (!title || !artist) return null;
        return {
          platform: 'apple',
          title,
          artist,
          rank: idx + 1,
          artworkUrl: item.artworkUrl100 ? upgradeItunesArtwork(item.artworkUrl100) : '',
          releaseDate: item.releaseDate,
        };
      })
      .filter((x): x is MultiPlatformRawCandidate => x !== null);
  } catch {
    return [];
  }
}

async function fetchItunesUsTopSongs(limit = 20): Promise<MultiPlatformRawCandidate[]> {
  try {
    const res = await fetchJsonWithTimeout<{
      feed?: {
        entry?: Array<{
          ['im:name']?: { label?: string };
          ['im:artist']?: { label?: string };
          ['im:image']?: Array<{ label?: string }>;
          ['im:releaseDate']?: { label?: string };
        }>;
      };
    }>(`https://itunes.apple.com/us/rss/topsongs/limit=${limit}/json`, 4500);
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
          platform: 'apple',
          title,
          artist,
          rank: idx + 10,
          artworkUrl: rawThumb ? upgradeItunesArtwork(rawThumb) : '',
          releaseDate: entry['im:releaseDate']?.label,
        };
      })
      .filter((x): x is MultiPlatformRawCandidate => x !== null);
  } catch {
    return [];
  }
}

async function fetchDeezerViralIndonesiaSearch(): Promise<MultiPlatformRawCandidate[]> {
  try {
    const yearNow = new Date().getFullYear();
    const tracks = await searchDeezerTracks(`viral tiktok indonesia ${yearNow}`, 20);
    return tracks.map((t, idx) => ({
      platform: 'deezer',
      title: t.title,
      artist: t.artist,
      duration: t.duration,
      rank: idx + 1,
      artworkUrl: t.artworkUrl,
    }));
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
      const [
        appleIdRes,
        appleMostRes,
        appleUsRes,
        deezerChartRes,
        deezerViralRes,
        ytRes,
        lastFmRes,
      ] = await Promise.allSettled([
        fetchAppleItunesTop30Indonesia(30),
        fetchAppleMusicMostPlayedIndonesia(),
        fetchItunesUsTopSongs(20),
        fetchDeezerTopChart(),
        fetchDeezerViralIndonesiaSearch(),
        fetchYoutubeMusicTrendingIndonesia(),
        fetchLastFmMultiPlatformCharts(),
      ]);

      const rawCandidates: MultiPlatformRawCandidate[] = [
        ...(appleIdRes.status === 'fulfilled' ? appleIdRes.value : []),
        ...(appleMostRes.status === 'fulfilled' ? appleMostRes.value : []),
        ...(appleUsRes.status === 'fulfilled' ? appleUsRes.value : []),
        ...(deezerChartRes.status === 'fulfilled' ? deezerChartRes.value : []),
        ...(deezerViralRes.status === 'fulfilled' ? deezerViralRes.value : []),
        ...(ytRes.status === 'fulfilled' ? ytRes.value : []),
        ...(lastFmRes.status === 'fulfilled' ? lastFmRes.value : []),
      ];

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
      const enriched = await enrichTracksWithItunesHdMetadata(scored, 28);
      const liveRanked = withGuaranteedTrackArtworks(
        deduplicateTracksByTitle(enriched.map((e) => e.track))
      );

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

      const ytOnly = withGuaranteedTrackArtworks(
        deduplicateTracksByTitle(
          enriched.filter((e) => e.platforms.includes('youtube')).map((e) => e.track)
        )
      );
      const multiPlat = withGuaranteedTrackArtworks(
        deduplicateTracksByTitle(
          enriched.filter((e) => e.platforms.length >= 2).map((e) => e.track)
        )
      );

      const seenViral = new Set<string>();
      const seenCoreViral = new Set<string>();
      const consensusTop9 = filterDistinctHomeTracks(liveRanked, seenViral, seenCoreViral, 9);
      const youtubeTrending = ytOnly.length >= 4 ? ytOnly.slice(0, 15) : liveRanked.slice(0, 15);
      const crossPlatformHits = filterDistinctHomeTracks(
        multiPlat.length >= 6 ? multiPlat : liveRanked,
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
      saveStoredMultiCharts(result);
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
    return withGuaranteedTrackArtworks(tracks.map((t) => ({ ...t, mood: 'Viral TikTok' }))).slice(0, 15);
  }

  let queryTerms: string[];
  let allowYearMin = 2016;
  if (mood === 'Senang') {
    queryTerms = [
      `pop upbeat indonesia hits ${yearNow}`,
      'top pop hits feel good upbeat',
      'lagu indonesia ceria populer',
    ];
  } else if (mood === 'Bersantai') {
    queryTerms = [
      `indie akustik santai indonesia ${yearNow}`,
      'lagu galau chill indonesia populer',
      'chill acoustic r&b pop hits',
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
    Promise.allSettled(queryTerms.map((q) => searchItunesMetadata(q, 10, 'ID'))),
    searchDeezerTracks(queryTerms[0], 15).catch(() => [] as Track[]),
    mood === 'Jedag-Jedug' ? searchPiped(queryTerms[0], 8).catch(() => [] as Track[]) : Promise.resolve([] as Track[]),
  ]);

  const lists: Track[][] = [];
  for (const r of itSettled) {
    if (r.status === 'fulfilled' && r.value.length > 0) {
      lists.push(filterCleanIndonesianTracks(r.value, allowYearMin));
    }
  }
  if (dzRes.length > 0) {
    lists.push(dzRes.filter((t) => isCleanQualityTrack(t)));
  }
  if (pipedRes.length > 0) {
    lists.push(pipedRes.filter((t) => isCleanQualityTrack(t)));
  }

  const ranked = deduplicateTracksByTitle(rankTracksByRecencyAndPopularity(lists, mood)).slice(0, 15);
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

      const viralTracks = withGuaranteedTrackArtworks(
        (charts.allRankedTracks.length > 0 ? charts.allRankedTracks : charts.consensusTop9).map((t) => ({
          ...t,
          mood: 'Viral TikTok' as MoodCategory,
        }))
      );

      if (viralTracks.length < 4 && existing) {
        return existing;
      }

      const safeMood = (live: Track[], m: MoodCategory): Track[] => {
        if (live.length >= 4) return live;
        if (existing?.moodTracks[m]?.length) return existing.moodTracks[m];
        return withGuaranteedTrackArtworks(STARTER_TRACKS_BY_MOOD[m] || []);
      };

      const moodTracks: Record<MoodCategory, Track[]> = {
        'Viral TikTok': viralTracks.length >= 4 ? viralTracks : existing?.moodTracks['Viral TikTok'] || getCuratedViralFallbackTracks(),
        Senang: safeMood(senang, 'Senang'),
        Bersantai: safeMood(bersantai, 'Bersantai'),
        'Jedag-Jedug': safeMood(jj, 'Jedag-Jedug'),
      };

      const youtubeTrending = withGuaranteedTrackArtworks(charts.youtubeTrending);
      const crossPlatformHits = withGuaranteedTrackArtworks(charts.crossPlatformHits);
      const signature = computeHomeChartSignature([
        ...moodTracks['Viral TikTok'],
        ...youtubeTrending,
        ...crossPlatformHits,
      ]);

      const snapshot: LiveHomeSnapshot = {
        fetchedAt: Date.now(),
        chartSignature: signature,
        moodTracks,
        youtubeTrending,
        crossPlatformHits,
        allRankedTracks: moodTracks['Viral TikTok'],
      };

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
        [...moodTracks['Viral TikTok'], ...youtubeTrending, ...crossPlatformHits],
        20
      );
      return snapshot;
    } catch {
      return existing;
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
  limit?: number
): Track[] {
  const out: Track[] = [];
  for (const track of tracks) {
    if (!track || !track.id || !track.title) continue;
    if (seenIds.has(track.id)) continue;
    const core = extractCoreTitle(track.title);
    const norm = normalizeTitle(track.title, track.artist);
    if (core && seenCoreTitles.has(core)) continue;
    if (norm && seenCoreTitles.has(norm)) continue;
    seenIds.add(track.id);
    if (core) seenCoreTitles.add(core);
    if (norm) seenCoreTitles.add(norm);
    out.push(track);
    if (typeof limit === 'number' && out.length >= limit) break;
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
    (t) => t.source === 'local' || isCleanQualityTrack(t)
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
  const pa = extractPrimaryArtistKey(a);
  const pb = extractPrimaryArtistKey(b);
  if (!pa || !pb) return false;
  return pa === pb || pa.includes(pb) || pb.includes(pa);
}

const DEMOTED_VERSION_RULES: Array<{ label: string; queryRe: RegExp; trackRe: RegExp }> = [
  {
    label: 'cover',
    queryRe: /\b(cover|covers|dinyanyikan ulang)\b/i,
    trackRe: /\b(cover|cover by|originally performed by|lullaby version)\b/i,
  },
  {
    label: 'karaoke',
    queryRe: /\bkaraoke\b/i,
    trackRe: /\bkaraoke\b/i,
  },
  {
    label: 'tribute',
    queryRe: /\btribute\b/i,
    trackRe: /\b(tribute|tribute to|in the style of)\b/i,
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
  /\b(acoustic|akustik|live|remix|rmx|dj|sped\s*up|speed\s*up|slowed|reverb|nightcore|8d audio|music box|lullaby|demo|mashup|medley|edit|koplo|jedag|jedug|breakbeat|funkot)\b/i;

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
    // Prevent covers/acoustic/remix variants from inheriting the studio master's listener count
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
}

export function rankSearchResults(
  tracks: Track[],
  rawQuery: string,
  options?: SearchRankingOptions
): Track[] {
  const queryNorm = normalizeMatchText(rawQuery);
  const queryWords = queryNorm.split(' ').filter(Boolean);
  const queryHasSecondaryModifier = SECONDARY_MODIFIER_RE.test(rawQuery);
  const queryHasMashup = MASHUP_OR_MEDLEY_TITLE_RE.test(rawQuery);
  const lastFmMatches = options?.lastFmMatches || [];
  const idRanks = options?.idRanks;
  const usRanks = options?.usRanks;
  const lyricMatchKeys = options?.lyricMatchKeys;

  const byTitleArtist = new Map<
    string,
    { track: Track; score: number; demoted: boolean }
  >();

  tracks.forEach((track, idx) => {
    const titleNorm = normalizeMatchText(track.title);
    const titleBaseNorm = normalizeMatchText(
      track.title.replace(/\(.*?\)|\[.*?\]/g, ' ')
    );
    const artistKey = extractPrimaryArtistKey(track.artist);
    const fullArtistNorm = normalizeMatchText(track.artist);
    const dedupeKey = `${titleBaseNorm || titleNorm}::${artistKey}`;

    const isDemoted = isDemotedNonOriginalTrack(track, rawQuery);
    const hasSecondaryModifier =
      !queryHasSecondaryModifier &&
      SECONDARY_MODIFIER_RE.test(`${track.title} ${track.artist}`);
    const isUnwantedMashup =
      !queryHasMashup && MASHUP_OR_MEDLEY_TITLE_RE.test(track.title);
    const isCleanStudio = !isDemoted && !hasSecondaryModifier && !isUnwantedMashup;

    let score = 0;

    // 1. Exact Title & Artist / Lyric Snippet Relevance Match
    const titleWordTokens = (titleBaseNorm || titleNorm).split(' ').filter(Boolean);
    const allTitleWordsInQuery =
      titleWordTokens.length > 0 &&
      titleWordTokens.every((w) => queryWords.includes(w));
    const artistInQuery =
      Boolean(artistKey) &&
      (queryNorm.includes(artistKey) ||
        artistKey.split(' ').some((aw) => aw.length >= 3 && queryWords.includes(aw)));

    const isConfirmedLyricHit = Boolean(lyricMatchKeys?.has(dedupeKey));
    const isExactStudioMatch =
      titleBaseNorm === queryNorm ||
      titleNorm === queryNorm ||
      (queryWords.length >= 2 && allTitleWordsInQuery && artistInQuery);

    if (isConfirmedLyricHit && isCleanStudio) {
      score += 250;
    }

    if (isExactStudioMatch && isCleanStudio) {
      score += 250;
      if (titleNorm === queryNorm) {
        score += 24;
      }
    } else if (titleBaseNorm === queryNorm || titleNorm === queryNorm) {
      score += 120;
    } else if (titleBaseNorm.startsWith(queryNorm) || titleNorm.startsWith(queryNorm)) {
      score += 75;
    } else {
      const meaningfulQueryWords = queryWords.filter((w) => w.length >= 3);
      const titleHitCount = meaningfulQueryWords.filter((w) => titleNorm.includes(w)).length;
      const artistHitCount = meaningfulQueryWords.filter((w) => fullArtistNorm.includes(w)).length;
      const hitCount = queryWords.filter(
        (w) => titleNorm.includes(w) || fullArtistNorm.includes(w)
      ).length;
      score += hitCount * 22;

      if (
        !isConfirmedLyricHit &&
        meaningfulQueryWords.length >= 2 &&
        titleHitCount === 0 &&
        artistHitCount <= 1
      ) {
        score -= 350;
      }
    }

    // 2. Curated Popular Catalog Boost (original studio tracks)
    if (isCleanStudio && CURATED_POPULAR_TRACK_KEYS.has(dedupeKey)) {
      score += 150;
    }

    // 3. Last.fm Listener Popularity Score
    const listeners = findLastFmListenerCount(
      track,
      lastFmMatches,
      !isCleanStudio
    );
    if (listeners > 0) {
      score += Math.log10(listeners + 1) * 16;
      if (listeners >= 500000) score += 16;
      else if (listeners >= 100000) score += 8;
    }

    // 4. Official iTunes Search Relevance Order (Indonesia + Global/US)
    const idRank = idRanks?.get(dedupeKey) ?? idRanks?.get(track.id);
    const usRank = usRanks?.get(dedupeKey) ?? usRanks?.get(track.id);
    if (typeof idRank === 'number') {
      score += Math.max(8, 48 - idRank * 2.0);
    }
    if (typeof usRank === 'number') {
      score += Math.max(8, 44 - usRank * 2.0);
    }
    if (typeof idRank === 'number' && typeof usRank === 'number') {
      score += 18;
    } else if (idRank === undefined && usRank === undefined) {
      if (track.source === 'itunes' || track.source === 'deezer') {
        score += Math.max(10, 44 - idx * 2.0);
      } else if (track.source === 'piped') {
        score += Math.max(0, 20 - idx * 1.6);
      } else {
        score += Math.max(0, 10 - idx * 1.2);
      }
    }

    // 5. Heavy penalty (-350) for mashups (" x "), covers, and unrequested variants
    if (!isCleanStudio) {
      score -= 350;
    }
    if (!hasCjkScript(rawQuery) && (hasCjkScript(track.title) || hasCjkScript(track.artist))) {
      score -= 140;
    }

    // 6. Prefer tracks with valid HD artwork
    if (track.artworkUrl && track.artworkUrl.startsWith('https://')) {
      score += 8;
    }

    const enrichedTrack =
      listeners > 0 && listeners !== track.listeners
        ? { ...track, listeners }
        : track;

    const existing = byTitleArtist.get(dedupeKey);
    const effectiveDemoted = isDemoted || isUnwantedMashup || hasSecondaryModifier;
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

interface ServerSearchTrack extends Track {
  storefront?: 'ID' | 'US' | 'DEEZER';
}

async function fetchServerCatalogSearch(term: string): Promise<{
  idTracks: Track[];
  usTracks: Track[];
  deezerTracks: Track[];
} | null> {
  if (!isWebServerOrigin()) return null;
  try {
    const res = await fetchWithTimeout(`/api/search?q=${encodeURIComponent(term)}`, 5000);
    if (!res.ok) return null;
    const json = (await res.json()) as { items?: ServerSearchTrack[] };
    const items = Array.isArray(json.items) ? json.items : [];
    if (items.length === 0) return null;

    const idTracks: Track[] = [];
    const usTracks: Track[] = [];
    const deezerTracks: Track[] = [];

    for (const item of items) {
      if (!item.id || !item.title || !item.artworkUrl) continue;
      const cleanTrack: Track = {
        id: item.id,
        title: item.title,
        artist: item.artist,
        artworkUrl: item.artworkUrl,
        streamUrl: '',
        searchQuery: item.searchQuery || `${item.title} ${item.artist}`.trim(),
        source: item.source === 'deezer' ? 'deezer' : 'itunes',
        duration: item.duration,
        ...(item.officialDuration ? { officialDuration: item.officialDuration } : {}),
        ...(item.genre ? { genre: item.genre } : {}),
        ...(item.releaseDate ? { releaseDate: item.releaseDate } : {}),
      };
      if (item.storefront === 'DEEZER' || item.source === 'deezer') {
        deezerTracks.push(cleanTrack);
      } else if (item.storefront === 'US') {
        usTracks.push(cleanTrack);
      } else {
        idTracks.push(cleanTrack);
      }
    }

    return { idTracks, usTracks, deezerTracks };
  } catch {
    return null;
  }
}

export async function searchAllCatalogs(term: string): Promise<Track[]> {
  const clean = term.trim();
  if (!clean) return [];

  const [serverSearchRes, lrclibRes, neteaseRes, lastFmRes, pipedRes] = await Promise.allSettled([
    fetchServerCatalogSearch(clean),
    searchLrclibTracksAndSnippets(clean),
    searchNetEaseTracks(clean),
    searchLastFmTracks(clean, 25),
    searchPiped(clean, 10),
  ]);

  let itunesIdTracks: Track[] = [];
  let itunesUsTracks: Track[] = [];
  let deezerTracks: Track[] = [];

  if (serverSearchRes.status === 'fulfilled' && serverSearchRes.value) {
    itunesIdTracks = serverSearchRes.value.idTracks;
    itunesUsTracks = serverSearchRes.value.usTracks;
    deezerTracks = serverSearchRes.value.deezerTracks;
  } else {
    const [idDirectRes, usDirectRes, dzDirectRes] = await Promise.allSettled([
      searchItunesMetadata(clean, 15, 'ID'),
      searchItunesMetadata(clean, 15, 'US'),
      searchDeezerTracks(clean, 20),
    ]);
    itunesIdTracks = idDirectRes.status === 'fulfilled' ? idDirectRes.value : [];
    itunesUsTracks = usDirectRes.status === 'fulfilled' ? usDirectRes.value : [];
    deezerTracks = dzDirectRes.status === 'fulfilled' ? dzDirectRes.value : [];
  }

  const lrclibHits = lrclibRes.status === 'fulfilled' ? lrclibRes.value : [];
  const neteaseHits = neteaseRes.status === 'fulfilled' ? neteaseRes.value : [];
  const lastFmMatches = lastFmRes.status === 'fulfilled' ? lastFmRes.value : [];
  const pipedTracks = pipedRes.status === 'fulfilled' ? pipedRes.value : [];

  const lyricMatchKeys = new Set<string>();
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

  if (hitsNeedingItunesEnrichment.length > 0) {
    const enrichedIdResults = await Promise.allSettled(
      hitsNeedingItunesEnrichment.map(async (hit) => {
        const candidates = await searchItunesMetadata(`${hit.title} ${hit.artist}`, 5, 'ID');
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

  let combined = deduplicateTracks([
    ...itunesIdTracks,
    ...itunesUsTracks,
    ...deezerTracks,
    ...pipedTracks,
  ]);

  if (combined.length < 6) {
    const expansionQueries = [`${clean} official audio`, `${clean} song`];
    const expansionResults = await Promise.allSettled(
      expansionQueries.map((eq) => searchPiped(eq, 6))
    );
    for (const res of expansionResults) {
      if (res.status === 'fulfilled' && res.value.length > 0) {
        combined = deduplicateTracks([...combined, ...res.value]);
      }
    }
  }

  const queryIsLatin = !hasCjkScript(clean);
  const latinStudioPool = allStudioTracks.filter(
    (t) => !hasCjkScript(t.title) && !hasCjkScript(t.artist)
  );

  const cleanCandidates = combined.filter((t) => isCleanQualityTrack(t));

  const enriched = cleanCandidates
    .map((t): Track | null => {
      if (t.source === 'itunes' || t.source === 'deezer') {
        if (queryIsLatin && (hasCjkScript(t.title) || hasCjkScript(t.artist))) {
          const latinMatch = latinStudioPool.find(
            (lat) =>
              lat.id === t.id ||
              (Math.abs(lat.duration - t.duration) <= 3 &&
                scoreStrictTrackMatch(lat.title, lat.artist, t.title, t.artist) >= 0)
          );
          if (latinMatch) {
            return {
              ...t,
              title: latinMatch.title,
              artist: latinMatch.artist,
              searchQuery: `${latinMatch.title} ${latinMatch.artist}`.trim(),
            };
          }
          if (latinStudioPool.length > 0) return null;
        }
        return t;
      }

      const parsed = cleanPlaylistTrackTitleAndArtist(t.title, t.artist);
      const cleanedTrack: Track = {
        ...t,
        title: parsed.title || t.title,
        artist: parsed.artist || t.artist,
      };
      if (queryIsLatin && (hasCjkScript(cleanedTrack.title) || hasCjkScript(cleanedTrack.artist))) {
        const latinMatch = latinStudioPool.find(
          (lat) =>
            Math.abs(lat.duration - cleanedTrack.duration) <= 3 &&
            scoreStrictTrackMatch(lat.title, lat.artist, cleanedTrack.title, cleanedTrack.artist) >= 0
        );
        if (latinMatch) {
          return {
            ...cleanedTrack,
            title: latinMatch.title,
            artist: latinMatch.artist,
            artworkUrl: latinMatch.artworkUrl || cleanedTrack.artworkUrl,
            officialDuration: latinMatch.officialDuration || latinMatch.duration,
          };
        }
        if (latinStudioPool.length > 0) return null;
      }

      const tTitleNorm = normalizeTitleDedupeKey(cleanedTrack.title, cleanedTrack.artist);
      const matchingStudio = allStudioTracks.find(
        (it) =>
          it.artworkUrl &&
          normalizeTitleDedupeKey(it.title, it.artist) === tTitleNorm &&
          artistsOverlap(cleanedTrack.artist, it.artist)
      );
      if (matchingStudio?.artworkUrl) {
        return {
          ...cleanedTrack,
          artworkUrl: matchingStudio.artworkUrl,
          ...(matchingStudio.officialDuration
            ? { officialDuration: matchingStudio.officialDuration }
            : {}),
        };
      }
      return cleanedTrack;
    })
    .filter((t): t is Track => t !== null);

  const ranked = rankSearchResults(enriched, clean, {
    lastFmMatches,
    idRanks,
    usRanks,
    lyricMatchKeys,
  });

  return withGuaranteedTrackArtworks(deduplicateBestStudioByTitle(ranked));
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
  options?: { metadataOnly?: boolean }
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
      const res = await fetchWithTimeout(`/api/stream?${params.toString()}`, 5500, signal);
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
            if (candidate.duration > 0 && (candidate.duration < 70 || candidate.duration > 480)) {
              throw new Error('Duration outside 70-480s full-track window');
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
        `https://jiosaavn-api-privatecvc2.vercel.app/search/songs?query=${encodeURIComponent(cleanQuery)}`,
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
              if (!songName || durSec < 70 || durSec > 480) continue;
              if (!isValidStudioMatch(songName, durSec, track.title, targetDuration, track.mood)) {
                continue;
              }
              if (scoreStrictTrackMatch(track.title, track.artist, songName, artistName, track.mood) < 12) {
                continue;
              }
              if (
                !isStrictVerifiedStreamDuration(
                  durSec,
                  targetDuration,
                  HARD_MAX_DURATION_DIFF_SEC
                )
              ) {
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
                return { urls, duration: durSec };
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
    const raceTimer = setTimeout(() => raceCtrl.abort(), PARALLEL_RACE_TIMEOUT_MS);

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
          expectedTitle: track.title,
          expectedArtist: track.artist,
          expectedDurationSec: targetDuration,
          category: track.mood,
          signal: raceCtrl.signal,
          metadataOnly: Boolean(options?.metadataOnly),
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
      if (collectedUrls.length > 0) {
        resolvedStreamHeaders =
          resolvedStreamHeadersByUrl?.[collectedUrls[0]] || chosenMeta.headers;
      }
    }
  }

  // 2.5 Guaranteed CapacitorHttp multi-source fallback if still unresolved (full-track >= 70s only)
  if (collectedUrls.length === 0 && !signal?.aborted) {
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
          expectedTitle: track.title,
          expectedArtist: track.artist,
          expectedDurationSec: targetDurForFallback,
          category: track.mood,
          signal,
          metadataOnly: Boolean(options?.metadataOnly),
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
        resolvedStreamHeaders =
          resolvedStreamHeadersByUrl?.[collectedUrls[0]] ||
          (fallbackResolved?.headers && fallbackPrimary === collectedUrls[0]
            ? fallbackResolved.headers
            : undefined);
        if (!resolvedDuration && fallbackResolved?.durationSec && fallbackResolved.durationSec >= 70) {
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

  const keyByTitle = getTrackCacheKey(track);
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
      expiresAt: Date.now() + CLIENT_STREAM_CACHE_TTL_MS,
    };
    setStreamCache(track.id, entry);
    setStreamCache(keyByTitle, entry);
    return {
      ...track,
      streamUrl: entry.streamUrl,
      fallbackUrls: entry.fallbackUrls,
      ...(resolvedStreamHeaders ? { streamHeaders: resolvedStreamHeaders } : {}),
      ...(resolvedStreamHeadersByUrl ? { streamHeadersByUrl: resolvedStreamHeadersByUrl } : {}),
      ...(resolvedSkipSegments?.length ? { skipSegments: resolvedSkipSegments } : {}),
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
  track: Track
): Promise<{
  urls: string[];
  headers?: Record<string, string>;
  headersByUrl?: Record<string, Record<string, string>>;
  videoIds: string[];
  duration: number;
} | null> {
  if (track.source === 'local') return null;

  const keyByTitle = getTrackCacheKey(track);
  deleteStreamCacheKey(track.id);
  deleteStreamCacheKey(keyByTitle);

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
      expectedTitle: track.title,
      expectedArtist: track.artist,
      expectedDurationSec: officialDuration || (track.duration > 20 ? Math.round(track.duration) : 0),
      category: track.mood,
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
          if (meta.duration > 0 && (meta.duration < 70 || meta.duration > 480)) {
            throw new Error('Duration outside 70-480s window');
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
        if (u && !isNonAudioStreamCandidate(undefined, u) && !collectedUrls.includes(u)) {
          collectedUrls.push(u);
        }
      }
      if (winner.meta.duration >= 70 && !resolvedDuration) {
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
      if (u && !isNonAudioStreamCandidate(undefined, u) && !collectedUrls.includes(u)) {
        collectedUrls.push(u);
      }
    }
    if (multiBackup.durationSec && multiBackup.durationSec >= 70 && !resolvedDuration) {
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
    expiresAt: Date.now() + CLIENT_STREAM_CACHE_TTL_MS,
  };
  setStreamCache(track.id, entry);
  setStreamCache(keyByTitle, entry);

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
  options?: { metadataOnly?: boolean }
): Promise<Track> {
  if (track.source === 'local') return track;
  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  const keyByTitle = getTrackCacheKey(track);
  const cached = getValidCachedStreamEntry(track);
  if (cached && !isNonAudioStreamCandidate(undefined, cached.streamUrl)) {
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

  let entry = inFlightResolutions.get(track.id) || inFlightResolutions.get(keyByTitle);
  if (!entry) {
    const controller = new AbortController();
    const promise = resolveTrackInternal(track, controller.signal, options).finally(() => {
      if (inFlightResolutions.get(track.id) === entry) {
        inFlightResolutions.delete(track.id);
      }
      if (inFlightResolutions.get(keyByTitle) === entry) {
        inFlightResolutions.delete(keyByTitle);
      }
    });
    entry = { promise, controller, waiters: 0 };
    inFlightResolutions.set(track.id, entry);
    inFlightResolutions.set(keyByTitle, entry);
  }

  entry.waiters += 1;

  if (!signal) {
    return entry.promise.finally(() => {
      entry.waiters = Math.max(0, entry.waiters - 1);
    });
  }

  return await new Promise<Track>((resolve, reject) => {
    let settled = false;
    const cleanupWaiter = () => {
      entry.waiters = Math.max(0, entry.waiters - 1);
      if (entry.waiters === 0) {
        entry.controller.abort();
        if (inFlightResolutions.get(track.id) === entry) {
          inFlightResolutions.delete(track.id);
        }
        if (inFlightResolutions.get(keyByTitle) === entry) {
          inFlightResolutions.delete(keyByTitle);
        }
      }
    };
    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanupWaiter();
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
    entry.promise.then(
      (res) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', onAbort);
        entry.waiters = Math.max(0, entry.waiters - 1);
        resolve(res);
      },
      (err) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', onAbort);
        entry.waiters = Math.max(0, entry.waiters - 1);
        reject(err);
      }
    );
  });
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
