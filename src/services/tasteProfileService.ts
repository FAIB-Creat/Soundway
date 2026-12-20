import type { Track } from '../types/music';
import {
  buildTrackFingerprints,
  classifyTrackMusicalProfile,
  extractCoreTitle,
  normalizeArtistKey,
  normalizeTrackIdentityKey,
  type SmartLanguageRegion,
  type SmartMoodTempo,
  type SmartQueueSubGenre,
  type TrackFingerprints,
} from './smartQueueService';

export const TASTE_PROFILE_STORAGE_KEY = 'soundway_taste_profile_v1';

export type TasteLanguageRegion = SmartQueueSubGenre;

export interface SongTasteMetric {
  track: Track;
  playCount: number;
  completedCount: number;
  earlySkipCount: number;
  isLiked: boolean;
  lastPlayedAt: number;
}

export interface TasteProfileState {
  version: 1;
  totalPlays: number;
  songs: Record<string, SongTasteMetric>;
  artist: Record<string, number>;
  artistDisplayNames: Record<string, string>;
  languageRegion: Record<TasteLanguageRegion, number>;
  subGenre: Record<SmartQueueSubGenre, number>;
  moodTempo: Record<SmartMoodTempo, number>;
  updatedAt: number;
}

export interface CandidateTasteBreakdown {
  total: number;
  artistAffinity: number;
  subGenreAffinity: number;
  moodAffinity: number;
  earlySkipPenalty: number;
}

const SUBGENRE_LABELS: Record<SmartQueueSubGenre, string> = {
  indo_galau: 'Pop Indo Galau',
  indo_pop_upbeat: 'Pop Indo Hits',
  indo_indie_chill: 'Indie & Chill Indo',
  indo_rock_2000s: 'Band & Rock Indo 2000an',
  indo_hiphop_rnb: 'Indo R&B & Hip-Hop',
  jawa_koplo: 'Jawa & Koplo',
  timur_pop: 'Pop Timur Hits',
  jedag_jedug_edm: 'Jedag-Jedug & EDM',
  western_pop: 'Barat Pop Hits',
  western_rnb_soul: 'Barat R&B & Soul',
  western_indie_alt: 'Barat Indie & Alt',
  western_hiphop: 'Barat Hip-Hop & Rap',
  western_rock: 'Barat Rock & Band',
  western_ballad: 'Barat Ballad Slow',
  kpop: 'K-Pop Hits',
  jpop: 'J-Pop & Anime',
};

const SUBGENRE_GENRE_KEYWORDS: Record<SmartQueueSubGenre, string[]> = {
  indo_galau: ['Bernadya', 'Mahalini', 'Tulus', 'Juicy Luicy'],
  indo_pop_upbeat: ['Rizky Febian', 'Hivi', 'RAN', 'Maliq & D Essentials'],
  indo_indie_chill: ['Hindia', 'Nadin Amizah', 'Sal Priadi', 'Fourtwnty'],
  indo_rock_2000s: ['Sheila On 7', 'Dewa 19', 'Noah', 'Ungu'],
  indo_hiphop_rnb: ['Rizky Febian', 'Afgan', 'Marion Jola', 'Agnez Mo'],
  jawa_koplo: ['Denny Caknan', 'Guyon Waton', 'Happy Asmara', 'Ndarboy Genk'],
  timur_pop: ['Wizz Baker', 'Justy Aldrin', 'Fresly Nikijuluw', 'Toton Caribo'],
  jedag_jedug_edm: ['Weird Genius', 'Diskoria', 'Alan Walker', 'DJ Remix'],
  western_pop: ['Bruno Mars', 'Sabrina Carpenter', 'Dua Lipa', 'The Weeknd'],
  western_rnb_soul: ['SZA', 'Daniel Caesar', 'Frank Ocean', 'Giveon'],
  western_indie_alt: ['LANY', 'Keshi', 'NIKI', 'Laufey'],
  western_hiphop: ['Kendrick Lamar', 'Drake', 'Travis Scott', 'Post Malone'],
  western_rock: ['Coldplay', 'Linkin Park', 'Arctic Monkeys', 'Oasis'],
  western_ballad: ['Adele', 'Lewis Capaldi', 'Billie Eilish', 'Sam Smith'],
  kpop: ['NewJeans', 'BLACKPINK', 'BTS', 'aespa'],
  jpop: ['YOASOBI', 'Fujii Kaze', 'Ado', 'Kenshi Yonezu'],
};

const TASTE_WRITE_DEBOUNCE_MS = 8500;
let memoryFallbackProfile: TasteProfileState | null = null;
let pendingTasteWriteProfile: TasteProfileState | null = null;
let pendingTasteWriteTimer: ReturnType<typeof setTimeout> | null = null;

function createEmptyLanguageRegionMap(): Record<TasteLanguageRegion, number> {
  return {
    indo_galau: 0,
    indo_pop_upbeat: 0,
    indo_indie_chill: 0,
    indo_rock_2000s: 0,
    indo_hiphop_rnb: 0,
    jawa_koplo: 0,
    timur_pop: 0,
    jedag_jedug_edm: 0,
    western_pop: 0,
    western_rnb_soul: 0,
    western_indie_alt: 0,
    western_hiphop: 0,
    western_rock: 0,
    western_ballad: 0,
    kpop: 0,
    jpop: 0,
  };
}

const LEGACY_SUBGENRE_MIGRATION: Record<string, SmartQueueSubGenre> = {
  indo_pop_ballad: 'indo_galau',
  indo_upbeat: 'indo_pop_upbeat',
  western_upbeat: 'western_pop',
  jawa_daerah: 'jawa_koplo',
  asian_pop: 'kpop',
};

function migrateSubGenreScores(rawMap: unknown): Record<SmartQueueSubGenre, number> {
  const out = createEmptyLanguageRegionMap();
  if (!rawMap || typeof rawMap !== 'object') return out;
  for (const [key, val] of Object.entries(rawMap as Record<string, unknown>)) {
    if (typeof val !== 'number' || !Number.isFinite(val) || val === 0) continue;
    const mappedKey = (LEGACY_SUBGENRE_MIGRATION[key] || key) as SmartQueueSubGenre;
    if (mappedKey in out) {
      out[mappedKey] = roundWeight((out[mappedKey] || 0) + val);
    }
  }
  return out;
}

function createEmptyMoodTempoMap(): Record<SmartMoodTempo, number> {
  return {
    slow: 0,
    mid: 0,
    upbeat: 0,
  };
}

export function createEmptyTasteProfile(): TasteProfileState {
  return {
    version: 1,
    totalPlays: 0,
    songs: {},
    artist: {},
    artistDisplayNames: {},
    languageRegion: createEmptyLanguageRegionMap(),
    subGenre: createEmptyLanguageRegionMap(),
    moodTempo: createEmptyMoodTempoMap(),
    updatedAt: Date.now(),
  };
}

function isLocalStorageAvailable(): boolean {
  try {
    return typeof localStorage !== 'undefined' && typeof localStorage.getItem === 'function';
  } catch {
    return false;
  }
}

function cloneTrackCompact(track: Track): Track {
  return {
    id: track.id,
    title: track.title,
    artist: track.artist,
    ...(track.album ? { album: track.album } : {}),
    artworkUrl: track.artworkUrl || '',
    streamUrl: track.streamUrl || '',
    duration: Number.isFinite(track.duration) ? track.duration : 180,
    ...(track.officialDuration ? { officialDuration: track.officialDuration } : {}),
    ...(track.mood ? { mood: track.mood } : {}),
    ...(track.genre ? { genre: track.genre } : {}),
    source: track.source || 'itunes',
    ...(track.pipedVideoId ? { pipedVideoId: track.pipedVideoId } : {}),
    ...(track.searchQuery ? { searchQuery: track.searchQuery } : {}),
    ...(track.releaseDate ? { releaseDate: track.releaseDate } : {}),
    ...(track.fallbackColor ? { fallbackColor: track.fallbackColor } : {}),
  };
}

function pruneSongsMap(songs: Record<string, SongTasteMetric>): Record<string, SongTasteMetric> {
  const entries = Object.entries(songs);
  if (entries.length <= 160) return songs;
  entries.sort(([, a], [, b]) => {
    const scoreA =
      (a.isLiked ? 1000 : 0) + a.completedCount * 10 + a.playCount * 2 + a.lastPlayedAt / 1e12;
    const scoreB =
      (b.isLiked ? 1000 : 0) + b.completedCount * 10 + b.playCount * 2 + b.lastPlayedAt / 1e12;
    return scoreB - scoreA;
  });
  return Object.fromEntries(entries.slice(0, 140));
}

function hydrateProfile(raw: unknown): TasteProfileState {
  const base = createEmptyTasteProfile();
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Partial<TasteProfileState>;
  const songs: Record<string, SongTasteMetric> = {};
  if (obj.songs && typeof obj.songs === 'object') {
    for (const [k, v] of Object.entries(obj.songs)) {
      if (!v || typeof v !== 'object' || !v.track || !v.track.id || !v.track.title) continue;
      songs[k] = {
        track: cloneTrackCompact(v.track),
        playCount: Number.isFinite(v.playCount) ? Math.max(0, v.playCount) : 0,
        completedCount: Number.isFinite(v.completedCount) ? Math.max(0, v.completedCount) : 0,
        earlySkipCount: Number.isFinite(v.earlySkipCount) ? Math.max(0, v.earlySkipCount) : 0,
        isLiked: Boolean(v.isLiked),
        lastPlayedAt: Number.isFinite(v.lastPlayedAt) ? v.lastPlayedAt : 0,
      };
    }
  }

  return {
    version: 1,
    totalPlays: Number.isFinite(obj.totalPlays) ? Math.max(0, Number(obj.totalPlays)) : 0,
    songs: pruneSongsMap(songs),
    artist: obj.artist && typeof obj.artist === 'object' ? { ...obj.artist } : {},
    artistDisplayNames:
      obj.artistDisplayNames && typeof obj.artistDisplayNames === 'object'
        ? { ...obj.artistDisplayNames }
        : {},
    languageRegion: migrateSubGenreScores(obj.languageRegion),
    subGenre: migrateSubGenreScores(obj.subGenre),
    moodTempo: {
      ...createEmptyMoodTempoMap(),
      ...(obj.moodTempo && typeof obj.moodTempo === 'object' ? obj.moodTempo : {}),
    },
    updatedAt: Number.isFinite(obj.updatedAt) ? Number(obj.updatedAt) : Date.now(),
  };
}

export function readTasteProfile(): TasteProfileState {
  if (isLocalStorageAvailable()) {
    try {
      const raw = localStorage.getItem(TASTE_PROFILE_STORAGE_KEY);
      if (raw) {
        const parsed = hydrateProfile(JSON.parse(raw));
        memoryFallbackProfile = parsed;
        return parsed;
      }
    } catch {
      // fall through to memory fallback
    }
  }
  if (!memoryFallbackProfile) {
    memoryFallbackProfile = createEmptyTasteProfile();
  }
  return memoryFallbackProfile;
}

export function flushTasteProfileWrites(): void {
  if (pendingTasteWriteTimer !== null) {
    clearTimeout(pendingTasteWriteTimer);
    pendingTasteWriteTimer = null;
  }
  const toFlush = pendingTasteWriteProfile;
  pendingTasteWriteProfile = null;
  if (!toFlush || !isLocalStorageAvailable()) return;
  try {
    localStorage.setItem(TASTE_PROFILE_STORAGE_KEY, JSON.stringify(toFlush));
  } catch {
    // ignore storage quota errors
  }
}

export function writeTasteProfile(profile: TasteProfileState): TasteProfileState {
  const next: TasteProfileState = {
    ...profile,
    songs: pruneSongsMap(profile.songs),
    updatedAt: Date.now(),
  };
  memoryFallbackProfile = next;
  pendingTasteWriteProfile = next;
  if (pendingTasteWriteTimer === null && isLocalStorageAvailable()) {
    pendingTasteWriteTimer = setTimeout(() => {
      flushTasteProfileWrites();
    }, TASTE_WRITE_DEBOUNCE_MS);
  }
  return next;
}

export function clearTasteProfile(): TasteProfileState {
  if (pendingTasteWriteTimer !== null) {
    clearTimeout(pendingTasteWriteTimer);
    pendingTasteWriteTimer = null;
  }
  pendingTasteWriteProfile = null;
  const empty = createEmptyTasteProfile();
  memoryFallbackProfile = empty;
  if (isLocalStorageAvailable()) {
    try {
      localStorage.removeItem(TASTE_PROFILE_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
  return empty;
}

function resolveSongKey(track: Track, songs: Record<string, SongTasteMetric>): string {
  if (songs[track.id]) return track.id;
  const targetIdentity = normalizeTrackIdentityKey(track.title, track.artist);
  if (targetIdentity && targetIdentity !== '::') {
    for (const [k, m] of Object.entries(songs)) {
      if (normalizeTrackIdentityKey(m.track.title, m.track.artist) === targetIdentity) {
        return k;
      }
    }
  }
  return track.id;
}

function getOrCreateSongMetric(
  profile: TasteProfileState,
  track: Track
): { key: string; metric: SongTasteMetric } {
  const key = resolveSongKey(track, profile.songs);
  const existing = profile.songs[key];
  if (existing) {
    return {
      key,
      metric: {
        ...existing,
        track: cloneTrackCompact({ ...existing.track, ...track, artworkUrl: track.artworkUrl || existing.track.artworkUrl }),
      },
    };
  }
  return {
    key,
    metric: {
      track: cloneTrackCompact(track),
      playCount: 0,
      completedCount: 0,
      earlySkipCount: 0,
      isLiked: false,
      lastPlayedAt: Date.now(),
    },
  };
}

function roundWeight(val: number): number {
  return Math.round(val * 100) / 100;
}

function extractPrimaryArtistDisplay(artist: string): string {
  return (artist || '')
    .split(/\s*(?:,|&|\/|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b|\bx\b)\s*/i)[0]
    .trim();
}

function applyAffinityDelta(
  profile: TasteProfileState,
  track: Track,
  weights: {
    artist?: number;
    languageRegion?: number;
    subGenre?: number;
    moodTempo?: number;
  }
): TasteProfileState {
  const classified = classifyTrackMusicalProfile(track);
  const artistKey = classified.artistKey || normalizeArtistKey(track.artist);
  const primaryDisplay = extractPrimaryArtistDisplay(track.artist) || track.artist.trim();

  const nextArtist = { ...profile.artist };
  const nextArtistNames = { ...profile.artistDisplayNames };
  if (artistKey && weights.artist) {
    nextArtist[artistKey] = roundWeight((nextArtist[artistKey] || 0) + weights.artist);
    if (primaryDisplay && !nextArtistNames[artistKey]) {
      nextArtistNames[artistKey] = primaryDisplay;
    }
  }

  const nextLanguageRegion = { ...profile.languageRegion };
  if (weights.languageRegion) {
    nextLanguageRegion[classified.subGenre] = roundWeight(
      (nextLanguageRegion[classified.subGenre] || 0) + weights.languageRegion
    );
  }

  const nextSubGenre = { ...profile.subGenre };
  if (weights.subGenre) {
    nextSubGenre[classified.subGenre] = roundWeight(
      (nextSubGenre[classified.subGenre] || 0) + weights.subGenre
    );
  }

  const nextMoodTempo = { ...profile.moodTempo };
  if (weights.moodTempo) {
    nextMoodTempo[classified.moodTempo] = roundWeight(
      (nextMoodTempo[classified.moodTempo] || 0) + weights.moodTempo
    );
  }

  return {
    ...profile,
    artist: nextArtist,
    artistDisplayNames: nextArtistNames,
    languageRegion: nextLanguageRegion,
    subGenre: nextSubGenre,
    moodTempo: nextMoodTempo,
  };
}

export function recordTasteTrackStart(
  track: Track,
  currentProfile?: TasteProfileState
): TasteProfileState {
  if (!track || !track.id || !track.title) return currentProfile || readTasteProfile();
  const base = currentProfile ? hydrateProfile(currentProfile) : readTasteProfile();
  const { key, metric } = getOrCreateSongMetric(base, track);
  const updatedMetric: SongTasteMetric = {
    ...metric,
    playCount: metric.playCount + 1,
    lastPlayedAt: Date.now(),
  };
  const withSongs: TasteProfileState = {
    ...base,
    totalPlays: base.totalPlays + 1,
    songs: {
      ...base.songs,
      [key]: updatedMetric,
    },
  };
  const updated = applyAffinityDelta(withSongs, track, {
    artist: 1.5,
    languageRegion: 1.5,
    subGenre: 1.5,
    moodTempo: 1.5,
  });
  return writeTasteProfile(updated);
}

export function recordTasteTrackCompletion(
  track: Track,
  currentProfile?: TasteProfileState
): TasteProfileState {
  if (!track || !track.id || !track.title) return currentProfile || readTasteProfile();
  const base = currentProfile ? hydrateProfile(currentProfile) : readTasteProfile();
  const { key, metric } = getOrCreateSongMetric(base, track);
  const updatedMetric: SongTasteMetric = {
    ...metric,
    completedCount: metric.completedCount + 1,
    lastPlayedAt: Date.now(),
  };
  const withSongs: TasteProfileState = {
    ...base,
    songs: {
      ...base.songs,
      [key]: updatedMetric,
    },
  };
  const updated = applyAffinityDelta(withSongs, track, {
    artist: 3.5,
    languageRegion: 3.5,
    subGenre: 3.5,
    moodTempo: 3.5,
  });
  return writeTasteProfile(updated);
}

export const TASTE_DECAY_HALF_LIFE_DAYS = 14;

export function computeTasteDecayFactor(
  lastTimestampMs: number | undefined,
  nowMs = Date.now()
): number {
  if (!lastTimestampMs || !Number.isFinite(lastTimestampMs) || lastTimestampMs <= 0) {
    return 1;
  }
  const ageDays = Math.max(0, (nowMs - lastTimestampMs) / (24 * 60 * 60 * 1000));
  return Math.exp(-(ageDays * Math.LN2) / TASTE_DECAY_HALF_LIFE_DAYS);
}

export function getHourOfDayMoodBonus(
  mood: string,
  languageBucket?: string,
  hour = new Date().getHours()
): number {
  if (languageBucket === 'dj_edm_jj' || mood === 'party' || mood === 'intense') {
    return 0;
  }
  const isLateNight = hour >= 21 || hour < 4;
  if (isLateNight) {
    if (mood === 'chill' || mood === 'galau' || mood === 'romantic') {
      return 3;
    }
  }
  return 0;
}

export function recordTastePartialListen(
  track: Track,
  listenRatio: number,
  currentProfile?: TasteProfileState
): TasteProfileState {
  if (!track || !track.id || !track.title || !Number.isFinite(listenRatio) || listenRatio < 0.6) {
    return currentProfile || readTasteProfile();
  }
  if (listenRatio >= 0.9) {
    return recordTasteTrackCompletion(track, currentProfile);
  }
  const base = currentProfile ? hydrateProfile(currentProfile) : readTasteProfile();
  const { key, metric } = getOrCreateSongMetric(base, track);
  const updatedMetric: SongTasteMetric = {
    ...metric,
    completedCount: metric.completedCount + 1,
    lastPlayedAt: Date.now(),
  };
  const withSongs: TasteProfileState = {
    ...base,
    songs: {
      ...base.songs,
      [key]: updatedMetric,
    },
  };
  const updated = applyAffinityDelta(withSongs, track, {
    artist: 2.5,
    languageRegion: 2.5,
    subGenre: 2.5,
    moodTempo: 2.5,
  });
  return writeTasteProfile(updated);
}

export function recordTasteTrackLike(
  track: Track,
  isLiked: boolean,
  currentProfile?: TasteProfileState
): TasteProfileState {
  if (!track || !track.id || !track.title) return currentProfile || readTasteProfile();
  const base = currentProfile ? hydrateProfile(currentProfile) : readTasteProfile();
  const { key, metric } = getOrCreateSongMetric(base, track);
  const delta = isLiked ? 5.0 : -4.0;
  const updatedMetric: SongTasteMetric = {
    ...metric,
    isLiked,
    lastPlayedAt: Date.now(),
  };
  const withSongs: TasteProfileState = {
    ...base,
    songs: {
      ...base.songs,
      [key]: updatedMetric,
    },
  };
  const updated = applyAffinityDelta(withSongs, track, {
    artist: delta,
    languageRegion: delta,
    subGenre: delta,
    moodTempo: delta,
  });
  return writeTasteProfile(updated);
}

export function recordTasteTrackEarlySkip(
  track: Track,
  currentProfile?: TasteProfileState
): TasteProfileState {
  if (!track || !track.id || !track.title) return currentProfile || readTasteProfile();
  const base = currentProfile ? hydrateProfile(currentProfile) : readTasteProfile();
  const { key, metric } = getOrCreateSongMetric(base, track);
  const updatedMetric: SongTasteMetric = {
    ...metric,
    earlySkipCount: metric.earlySkipCount + 1,
    lastPlayedAt: Date.now(),
  };
  const withSongs: TasteProfileState = {
    ...base,
    songs: {
      ...base.songs,
      [key]: updatedMetric,
    },
  };
  const updated = applyAffinityDelta(withSongs, track, {
    subGenre: -0.8,
    moodTempo: -0.8,
  });
  return writeTasteProfile(updated);
}

export function findSongTasteMetric(
  track: Track,
  profile: TasteProfileState
): SongTasteMetric | null {
  if (profile.songs[track.id]) return profile.songs[track.id];
  const targetIdentity = normalizeTrackIdentityKey(track.title, track.artist);
  if (targetIdentity && targetIdentity !== '::') {
    for (const metric of Object.values(profile.songs)) {
      if (normalizeTrackIdentityKey(metric.track.title, metric.track.artist) === targetIdentity) {
        return metric;
      }
    }
  }
  const core = extractCoreTitle(track.title);
  const artistKey = normalizeArtistKey(track.artist);
  if (core && artistKey) {
    for (const metric of Object.values(profile.songs)) {
      if (
        extractCoreTitle(metric.track.title) === core &&
        normalizeArtistKey(metric.track.artist) === artistKey
      ) {
        return metric;
      }
    }
  }
  return null;
}

export function scoreCandidateTaste(
  track: Track,
  profile?: TasteProfileState,
  expectedRegion?: SmartLanguageRegion
): CandidateTasteBreakdown {
  const activeProfile = profile || readTasteProfile();
  const prof = classifyTrackMusicalProfile(track);
  if (expectedRegion && prof.languageRegion !== expectedRegion) {
    return {
      total: 0,
      artistAffinity: 0,
      subGenreAffinity: 0,
      moodAffinity: 0,
      earlySkipPenalty: 0,
    };
  }
  const artistKey = prof.artistKey || normalizeArtistKey(track.artist);
  const artistAffinity = artistKey ? activeProfile.artist[artistKey] || 0 : 0;
  const subGenreAffinity =
    (activeProfile.subGenre[prof.subGenre] || 0) +
    (activeProfile.languageRegion[prof.subGenre] || 0) * 0.35;
  const moodAffinity = activeProfile.moodTempo[prof.moodTempo] || 0;
  const songMetric = findSongTasteMetric(track, activeProfile);
  const decayFactor = songMetric
    ? computeTasteDecayFactor(songMetric.lastPlayedAt)
    : computeTasteDecayFactor(activeProfile.updatedAt);
  const decayedArtistAffinity = artistAffinity * (0.45 + 0.55 * decayFactor);
  const decayedSubGenreAffinity = subGenreAffinity * (0.5 + 0.5 * decayFactor);
  const decayedMoodAffinity = moodAffinity * (0.5 + 0.5 * decayFactor);
  const earlySkipPenalty = songMetric ? songMetric.earlySkipCount * 2.5 * (0.4 + 0.6 * decayFactor) : 0;

  const rawTotal =
    decayedArtistAffinity + decayedSubGenreAffinity + decayedMoodAffinity - earlySkipPenalty;
  const total = Math.max(-120, Math.min(180, roundWeight(rawTotal)));

  return {
    total,
    artistAffinity: roundWeight(artistAffinity),
    subGenreAffinity: roundWeight(subGenreAffinity),
    moodAffinity: roundWeight(moodAffinity),
    earlySkipPenalty: roundWeight(earlySkipPenalty),
  };
}

export interface TopArtistEntry {
  artistKey: string;
  artistName: string;
  score: number;
}

export function getTopTasteArtists(
  profile?: TasteProfileState,
  limit = 2,
  likedTracks: Track[] = []
): TopArtistEntry[] {
  const active = profile || readTasteProfile();
  const scores = new Map<string, number>();
  const names = new Map<string, string>();

  for (const [key, val] of Object.entries(active.artist)) {
    if (val > 0) {
      scores.set(key, val);
      names.set(key, active.artistDisplayNames[key] || key);
    }
  }

  for (const metric of Object.values(active.songs)) {
    const key = normalizeArtistKey(metric.track.artist);
    if (!key) continue;
    const display =
      active.artistDisplayNames[key] ||
      extractPrimaryArtistDisplay(metric.track.artist) ||
      metric.track.artist;
    if (display && !names.has(key)) names.set(key, display);
    if (!scores.has(key)) {
      const derived =
        metric.completedCount * 3.5 +
        metric.playCount * 1.5 +
        (metric.isLiked ? 5 : 0) -
        metric.earlySkipCount * 1.0;
      if (derived > 0) scores.set(key, derived);
    }
  }

  for (const liked of likedTracks) {
    const key = normalizeArtistKey(liked.artist);
    if (!key) continue;
    if (!names.has(key)) {
      names.set(key, extractPrimaryArtistDisplay(liked.artist) || liked.artist);
    }
    if (!scores.has(key)) {
      scores.set(key, 5);
    }
  }

  return Array.from(scores.entries())
    .filter(([, score]) => score > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([artistKey, score]) => ({
      artistKey,
      artistName: names.get(artistKey) || artistKey,
      score: roundWeight(score),
    }));
}

export interface DominantGenreSummary {
  subGenre: SmartQueueSubGenre;
  languageRegion: SmartLanguageRegion;
  moodTempo: SmartMoodTempo;
  label: string;
  keywords: string[];
}

export function subGenreToLanguageRegion(subGenre: SmartQueueSubGenre): SmartLanguageRegion {
  if (subGenre === 'jawa_koplo') return 'jawa_daerah';
  if (
    subGenre === 'indo_galau' ||
    subGenre === 'indo_pop_upbeat' ||
    subGenre === 'indo_indie_chill' ||
    subGenre === 'indo_rock_2000s' ||
    subGenre === 'indo_hiphop_rnb' ||
    subGenre === 'timur_pop' ||
    subGenre === 'jedag_jedug_edm'
  ) {
    return 'indo';
  }
  if (subGenre === 'kpop' || subGenre === 'jpop') return 'asian';
  return 'western';
}

export function getSubGenreLabel(subGenre: SmartQueueSubGenre): string {
  return SUBGENRE_LABELS[subGenre] || 'Musik Pilihan';
}

export function getDominantTasteSummary(
  profile?: TasteProfileState,
  likedTracks: Track[] = []
): DominantGenreSummary {
  const active = profile || readTasteProfile();
  const subGenreScores: Record<SmartQueueSubGenre, number> = {
    ...createEmptyLanguageRegionMap(),
  };

  for (const key of Object.keys(subGenreScores) as SmartQueueSubGenre[]) {
    subGenreScores[key] =
      (active.subGenre[key] || 0) + (active.languageRegion[key] || 0) * 0.5;
  }

  for (const liked of likedTracks) {
    const prof = classifyTrackMusicalProfile(liked);
    subGenreScores[prof.subGenre] = (subGenreScores[prof.subGenre] || 0) + 2;
  }

  const bestSubGenre = (Object.entries(subGenreScores) as Array<[SmartQueueSubGenre, number]>)
    .sort((a, b) => b[1] - a[1])[0]?.[0] || 'indo_galau';

  const bestMood = (Object.entries(active.moodTempo) as Array<[SmartMoodTempo, number]>)
    .sort((a, b) => b[1] - a[1])[0]?.[0] || 'mid';

  return {
    subGenre: bestSubGenre,
    languageRegion: subGenreToLanguageRegion(bestSubGenre),
    moodTempo: bestMood,
    label: getSubGenreLabel(bestSubGenre),
    keywords: SUBGENRE_GENRE_KEYWORDS[bestSubGenre] || SUBGENRE_GENRE_KEYWORDS.indo_galau,
  };
}

export function isSongQualifiedForForYou(
  metric: SongTasteMetric,
  likedIdSet?: Set<string>,
  likedIdentitySet?: Set<string>
): boolean {
  if (!metric || !metric.track || !metric.track.id || !metric.track.title) return false;
  const identity = normalizeTrackIdentityKey(metric.track.title, metric.track.artist);
  const liked = Boolean(
    metric.isLiked ||
      likedIdSet?.has(metric.track.id) ||
      (identity && identity !== '::' && likedIdentitySet?.has(identity))
  );
  if (metric.earlySkipCount > 0 && metric.completedCount === 0 && !liked) {
    return false;
  }
  return metric.completedCount >= 2 || metric.playCount >= 3 || liked;
}

export function getQualifiedForYouTracks(
  profile?: TasteProfileState,
  likedTracks: Track[] = [],
  limit = 6
): Track[] {
  const active = profile || readTasteProfile();
  const likedIdSet = new Set(likedTracks.map((t) => t.id).filter(Boolean));
  const likedIdentitySet = new Set(
    likedTracks
      .map((t) => normalizeTrackIdentityKey(t.title, t.artist))
      .filter((k) => Boolean(k && k !== '::'))
  );

  const scored: Array<{ track: Track; score: number }> = [];
  const seenKeys = new Set<string>();

  for (const metric of Object.values(active.songs)) {
    if (!isSongQualifiedForForYou(metric, likedIdSet, likedIdentitySet)) continue;
    const t = metric.track;
    const identity = normalizeTrackIdentityKey(t.title, t.artist);
    const liked = Boolean(
      metric.isLiked ||
        likedIdSet.has(t.id) ||
        (identity && identity !== '::' && likedIdentitySet.has(identity))
    );
    const score =
      (liked ? 24 : 0) +
      metric.completedCount * 14 +
      metric.playCount * 7 -
      metric.earlySkipCount * 6 +
      metric.lastPlayedAt / 1e12;
    scored.push({ track: t, score });
    seenKeys.add(t.id);
    if (identity && identity !== '::') seenKeys.add(identity);
  }

  for (const liked of likedTracks) {
    if (!liked || !liked.id || !liked.title) continue;
    const identity = normalizeTrackIdentityKey(liked.title, liked.artist);
    if (seenKeys.has(liked.id) || (identity && identity !== '::' && seenKeys.has(identity))) {
      continue;
    }
    scored.push({ track: liked, score: 24 });
    seenKeys.add(liked.id);
    if (identity && identity !== '::') seenKeys.add(identity);
  }

  scored.sort((a, b) => b.score - a.score);

  const out: Track[] = [];
  const outIds = new Set<string>();
  const outCores = new Set<string>();
  for (const entry of scored) {
    const t = entry.track;
    if (outIds.has(t.id)) continue;
    const core = extractCoreTitle(t.title);
    if (core && outCores.has(core)) continue;
    outIds.add(t.id);
    if (core) outCores.add(core);
    out.push(t);
    if (out.length >= limit) break;
  }
  return out;
}

export function isHomePersonalizationEligible(
  profile?: TasteProfileState,
  likedTracks: Track[] = []
): boolean {
  return getQualifiedForYouTracks(profile, likedTracks, 1).length > 0;
}

export const RECENT_PLAYED_HISTORY_STORAGE_KEY = 'soundway_recent_played_history_v1';
const MAX_RECENT_PLAYED_HISTORY = 200;
const RECENT_HISTORY_WRITE_DEBOUNCE_MS = 2500;
const HARD_BAN_WINDOW_MS = 24 * 60 * 60 * 1000;
const SOFT_PENALTY_WINDOW_MS = 72 * 60 * 60 * 1000;
const PLAYED_14D_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;

export interface RecentPlayedHistoryEntry {
  idKey: string;
  idKeys: string[];
  canonicalKey: string;
  collabSortedKey: string;
  coreTitleKey: string;
  isSpecificCoreTitle: boolean;
  title: string;
  artist: string;
  playedAt: number;
}

export interface CrossSessionBanSets {
  hardBan24h: Set<string>;
  softPenalty72h: Set<string>;
  played14d: Set<string>;
}

let memoryRecentPlayedHistory: RecentPlayedHistoryEntry[] | null = null;
let pendingRecentHistoryTimer: ReturnType<typeof setTimeout> | null = null;
let pendingRecentHistoryDirty = false;

function hydrateRecentPlayedHistory(raw: unknown): RecentPlayedHistoryEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: RecentPlayedHistoryEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Partial<RecentPlayedHistoryEntry>;
    const playedAt = typeof obj.playedAt === 'number' && Number.isFinite(obj.playedAt) ? obj.playedAt : 0;
    const idKey = typeof obj.idKey === 'string' ? obj.idKey.trim() : '';
    const canonicalKey = typeof obj.canonicalKey === 'string' ? obj.canonicalKey.trim() : '';
    const collabSortedKey = typeof obj.collabSortedKey === 'string' ? obj.collabSortedKey.trim() : '';
    const coreTitleKey = typeof obj.coreTitleKey === 'string' ? obj.coreTitleKey.trim() : '';
    const idKeys = Array.isArray(obj.idKeys)
      ? obj.idKeys.filter((k): k is string => typeof k === 'string' && k.length > 0)
      : idKey
        ? [idKey]
        : [];
    if (!idKey && !canonicalKey && !collabSortedKey) continue;
    out.push({
      idKey,
      idKeys,
      canonicalKey,
      collabSortedKey,
      coreTitleKey,
      isSpecificCoreTitle: Boolean(obj.isSpecificCoreTitle && coreTitleKey),
      title: typeof obj.title === 'string' ? obj.title : '',
      artist: typeof obj.artist === 'string' ? obj.artist : '',
      playedAt,
    });
  }
  if (out.length > MAX_RECENT_PLAYED_HISTORY) {
    out.sort((a, b) => a.playedAt - b.playedAt);
    return out.slice(-MAX_RECENT_PLAYED_HISTORY);
  }
  return out;
}

export function readRecentPlayedHistory(): RecentPlayedHistoryEntry[] {
  if (memoryRecentPlayedHistory !== null) {
    return memoryRecentPlayedHistory;
  }
  if (isLocalStorageAvailable()) {
    try {
      const raw = localStorage.getItem(RECENT_PLAYED_HISTORY_STORAGE_KEY);
      if (raw) {
        memoryRecentPlayedHistory = hydrateRecentPlayedHistory(JSON.parse(raw));
        return memoryRecentPlayedHistory;
      }
    } catch {
      // fall through to empty list
    }
  }
  memoryRecentPlayedHistory = [];
  return memoryRecentPlayedHistory;
}

export function flushRecentPlayedHistoryWrites(): void {
  if (pendingRecentHistoryTimer !== null) {
    clearTimeout(pendingRecentHistoryTimer);
    pendingRecentHistoryTimer = null;
  }
  if (!pendingRecentHistoryDirty || memoryRecentPlayedHistory === null) return;
  pendingRecentHistoryDirty = false;
  if (!isLocalStorageAvailable()) return;
  try {
    localStorage.setItem(
      RECENT_PLAYED_HISTORY_STORAGE_KEY,
      JSON.stringify(memoryRecentPlayedHistory.slice(-MAX_RECENT_PLAYED_HISTORY))
    );
  } catch {
    // ignore storage quota errors
  }
}

function scheduleRecentPlayedHistoryWrite(): void {
  pendingRecentHistoryDirty = true;
  if (pendingRecentHistoryTimer !== null) return;
  pendingRecentHistoryTimer = setTimeout(() => {
    pendingRecentHistoryTimer = null;
    flushRecentPlayedHistoryWrites();
  }, RECENT_HISTORY_WRITE_DEBOUNCE_MS);
}

function entryMatchesFingerprint(entry: RecentPlayedHistoryEntry, fp: TrackFingerprints): boolean {
  if (entry.canonicalKey && fp.canonicalKey && entry.canonicalKey === fp.canonicalKey) return true;
  if (entry.collabSortedKey && fp.collabSortedKey && entry.collabSortedKey === fp.collabSortedKey) {
    return true;
  }
  if (entry.isSpecificCoreTitle && fp.isSpecificCoreTitle && entry.coreTitleKey === fp.coreTitleKey) {
    return true;
  }
  for (const id of fp.idKeys) {
    if (entry.idKeys.includes(id)) return true;
  }
  return false;
}

export function recordRecentPlayedHistory(
  track: Track | null | undefined,
  existingFp?: TrackFingerprints,
  nowMs = Date.now()
): void {
  if (!track || (!track.id && !track.title)) return;
  const fp = existingFp || buildTrackFingerprints(track);
  if (!fp.idKey && !fp.canonicalKey && !fp.collabSortedKey) return;
  const list = readRecentPlayedHistory();
  const nextEntry: RecentPlayedHistoryEntry = {
    idKey: fp.idKey,
    idKeys: fp.idKeys.slice(0, 12),
    canonicalKey: fp.canonicalKey,
    collabSortedKey: fp.collabSortedKey,
    coreTitleKey: fp.coreTitleKey,
    isSpecificCoreTitle: fp.isSpecificCoreTitle,
    title: track.title || '',
    artist: track.artist || '',
    playedAt: nowMs,
  };
  const filtered = list.filter((item) => !entryMatchesFingerprint(item, fp));
  filtered.push(nextEntry);
  memoryRecentPlayedHistory =
    filtered.length > MAX_RECENT_PLAYED_HISTORY
      ? filtered.slice(-MAX_RECENT_PLAYED_HISTORY)
      : filtered;
  scheduleRecentPlayedHistoryWrite();
}

function addHistoryEntryKeysToSet(entry: RecentPlayedHistoryEntry, target: Set<string>): void {
  for (const id of entry.idKeys) {
    if (id) target.add(`id:${id}`);
  }
  if (entry.idKey) target.add(`id:${entry.idKey}`);
  if (entry.canonicalKey) target.add(`can:${entry.canonicalKey}`);
  if (entry.collabSortedKey) target.add(`col:${entry.collabSortedKey}`);
  if (entry.isSpecificCoreTitle && entry.coreTitleKey) target.add(`core:${entry.coreTitleKey}`);
}

export function getCrossSessionBanSets(nowMs = Date.now()): CrossSessionBanSets {
  const hardBan24h = new Set<string>();
  const softPenalty72h = new Set<string>();
  const played14d = new Set<string>();
  const list = readRecentPlayedHistory();
  for (const entry of list) {
    if (!entry || entry.playedAt <= 0) continue;
    const ageMs = nowMs - entry.playedAt;
    if (ageMs < 0) continue;
    if (ageMs <= PLAYED_14D_WINDOW_MS) {
      addHistoryEntryKeysToSet(entry, played14d);
    }
    if (ageMs <= SOFT_PENALTY_WINDOW_MS) {
      addHistoryEntryKeysToSet(entry, softPenalty72h);
    }
    if (ageMs <= HARD_BAN_WINDOW_MS) {
      addHistoryEntryKeysToSet(entry, hardBan24h);
    }
  }
  return { hardBan24h, softPenalty72h, played14d };
}

export function clearRecentPlayedHistoryForTest(): void {
  if (pendingRecentHistoryTimer !== null) {
    clearTimeout(pendingRecentHistoryTimer);
    pendingRecentHistoryTimer = null;
  }
  pendingRecentHistoryDirty = false;
  memoryRecentPlayedHistory = [];
  if (isLocalStorageAvailable()) {
    try {
      localStorage.removeItem(RECENT_PLAYED_HISTORY_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
  }
}
