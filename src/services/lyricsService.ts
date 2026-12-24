import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { isAppIdlePaused, registerBackgroundAbortController } from './audioResolver';
import { fetchTextViaNativePlugin } from './nativePlaybackBridge';

export interface EnhancedSyllableTiming {
  text: string;
  startTime: number;
  endTime: number;
  charStartRatio: number;
  charEndRatio: number;
}

export interface EnhancedWordTimestamp {
  text: string;
  startTime: number;
  endTime: number;
  syllables?: EnhancedSyllableTiming[];
}

export interface SyncedLyricLine {
  time: number;
  text: string;
  estimatedEndSec?: number;
  words?: EnhancedWordTimestamp[];
}

export interface WordTimelineItem {
  word: string;
  start: number;
  end: number;
  lineIndex: number;
}

export type LyricsWordSource =
  | 'krc'
  | 'yrc'
  | 'ttml'
  | 'enhanced_lrc'
  | 'line_sync'
  | 'line_sync_weighted'
  | 'none';
export type LyricsSyncType =
  | 'enhanced_lrc'
  | 'yrc'
  | 'krc'
  | 'ttml'
  | 'line_sync'
  | 'plain'
  | 'none';

export type LyricsTimingSource = 'word_sync' | 'line_sync_weighted' | 'plain' | 'none';

export interface LyricWord {
  text: string;
  startMs: number;
  endMs: number;
  durationMs: number;
  isHeld?: boolean;
}

export interface LyricLine {
  text: string;
  startMs: number;
  endMs: number;
  words: LyricWord[];
  timingSource: LyricsTimingSource;
  isInstrumentalBreak?: boolean;
}

export interface LyricsResult {
  status?: 'synced' | 'plain' | 'none';
  syncedLines: SyncedLyricLine[];
  plainLyrics: string;
  trackName?: string;
  artistName?: string;
  instrumental?: boolean;
  matchedDuration?: number;
  sourceDurationSec?: number;
  syncType?: LyricsSyncType;
  timingSource?: LyricsTimingSource;
  provider?: string;
  fetchedAt?: number;
  wordTimeline?: WordTimelineItem[];
  wordLevelSource?: LyricsWordSource;
}

export interface LyricsTranslationResult {
  sourceLang: string;
  lines: string[];
}

export interface LrclibRecord {
  trackName?: string;
  artistName?: string;
  duration?: number;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
  instrumental?: boolean;
  hasWordSync?: boolean;
  lyricsfile?: string | null;
}

const LYRICS_CACHE_SCHEMA_VERSION = 6;
const MAX_LYRICS_CACHE = 100;
export const STORAGE_LYRICS_CACHE_KEY = 'sw_lyrics_cache_v5';
const LYRICS_FOUND_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const LYRICS_NEGATIVE_TTL_MS = 3 * 24 * 60 * 60 * 1000;
const MAX_TRANSLATION_CACHE = 25;
const STORAGE_TR_KEY = 'soundway_lyrics_tr_v1';

interface StoredLyricsEntry {
  v?: number;
  result: LyricsResult;
  expiresAt: number;
  lastAccess: number;
}

const lyricsCache = new Map<string, LyricsResult>();
const negativeLyricsCache = new Map<string, number>();
const translationCache = new Map<string, LyricsTranslationResult>();

let legacyCachesPurged = false;

export function purgeLegacyLyricsCaches(): void {
  if (legacyCachesPurged || typeof localStorage === 'undefined') return;
  legacyCachesPurged = true;
  try {
    const toRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || k === STORAGE_LYRICS_CACHE_KEY) continue;
      if (
        k.startsWith('soundway_lyrics_cache') ||
        k.startsWith('soundclub_lyrics_cache') ||
        k.startsWith('sw_lyrics_cache_v1') ||
        k.startsWith('sw_lyrics_cache_v2') ||
        k.startsWith('sw_lyrics_cache_v3') ||
        k.startsWith('sw_lyrics_cache_v4')
      ) {
        toRemove.push(k);
      }
    }
    for (const k of toRemove) {
      localStorage.removeItem(k);
    }
  } catch {
    // ignore storage access restrictions
  }
}

purgeLegacyLyricsCaches();

function setBoundedMap<K, V>(map: Map<K, V>, key: K, value: V, maxSize: number): void {
  if (map.has(key)) map.delete(key);
  map.set(key, value);
  if (map.size > maxSize) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
}

function hasAnyLyricsContent(res: LyricsResult | null | undefined): boolean {
  if (!res) return false;
  return (
    (Array.isArray(res.syncedLines) && res.syncedLines.length > 0) ||
    Boolean(res.plainLyrics && res.plainLyrics.trim()) ||
    Boolean(res.instrumental)
  );
}

function readPersistentLyricsCache(
  cacheKey: string
): { result: LyricsResult; isNegative: boolean } | null {
  const now = Date.now();
  const memPos = lyricsCache.get(cacheKey);
  if (memPos && hasAnyLyricsContent(memPos)) {
    setBoundedMap(lyricsCache, cacheKey, memPos, MAX_LYRICS_CACHE);
    return { result: memPos, isNegative: false };
  }
  const negExp = negativeLyricsCache.get(cacheKey);
  if (typeof negExp === 'number') {
    if (negExp > now) {
      return {
        result: { status: 'none', syncedLines: [], plainLyrics: '', wordTimeline: [], wordLevelSource: 'none', syncType: 'none', timingSource: 'none' },
        isNegative: true,
      };
    }
    negativeLyricsCache.delete(cacheKey);
  }
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(STORAGE_LYRICS_CACHE_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, StoredLyricsEntry>;
    const entry = map?.[cacheKey];
    if (
      !entry ||
      entry.v !== LYRICS_CACHE_SCHEMA_VERSION ||
      typeof entry.expiresAt !== 'number' ||
      entry.expiresAt <= now ||
      !entry.result
    ) {
      return null;
    }
    const isNeg = !hasAnyLyricsContent(entry.result);
    if (isNeg) {
      setBoundedMap(negativeLyricsCache, cacheKey, entry.expiresAt, MAX_LYRICS_CACHE);
      return {
        result: { status: 'none', syncedLines: [], plainLyrics: '', wordTimeline: [], wordLevelSource: 'none', syncType: 'none', timingSource: 'none' },
        isNegative: true,
      };
    }
    setBoundedMap(lyricsCache, cacheKey, entry.result, MAX_LYRICS_CACHE);
    return { result: entry.result, isNegative: false };
  } catch {
    return null;
  }
}

function writePersistentLyricsCache(cacheKey: string, value: LyricsResult): void {
  const now = Date.now();
  const isNeg = !hasAnyLyricsContent(value);
  const expiresAt = now + (isNeg ? LYRICS_NEGATIVE_TTL_MS : LYRICS_FOUND_TTL_MS);
  if (isNeg) {
    setBoundedMap(negativeLyricsCache, cacheKey, expiresAt, MAX_LYRICS_CACHE);
  } else {
    negativeLyricsCache.delete(cacheKey);
    setBoundedMap(lyricsCache, cacheKey, value, MAX_LYRICS_CACHE);
  }
  if (typeof localStorage === 'undefined') return;
  try {
    const raw = localStorage.getItem(STORAGE_LYRICS_CACHE_KEY);
    const map: Record<string, StoredLyricsEntry> = raw ? JSON.parse(raw) : {};
    for (const [k, v] of Object.entries(map)) {
      if (
        !v ||
        v.v !== LYRICS_CACHE_SCHEMA_VERSION ||
        typeof v.expiresAt !== 'number' ||
        v.expiresAt <= now ||
        !v.result
      ) {
        delete map[k];
      }
    }
    map[cacheKey] = {
      v: LYRICS_CACHE_SCHEMA_VERSION,
      result: value,
      expiresAt,
      lastAccess: now,
    };
    const keys = Object.keys(map);
    if (keys.length > MAX_LYRICS_CACHE) {
      keys
        .sort((a, b) => (map[a]?.lastAccess || 0) - (map[b]?.lastAccess || 0))
        .slice(0, keys.length - MAX_LYRICS_CACHE)
        .forEach((k) => delete map[k]);
    }
    try {
      localStorage.setItem(STORAGE_LYRICS_CACHE_KEY, JSON.stringify(map));
    } catch {
      const remaining = Object.keys(map).sort(
        (a, b) => (map[a]?.lastAccess || 0) - (map[b]?.lastAccess || 0)
      );
      for (const k of remaining.slice(0, Math.ceil(remaining.length / 2))) {
        if (k !== cacheKey) delete map[k];
      }
      localStorage.setItem(STORAGE_LYRICS_CACHE_KEY, JSON.stringify(map));
    }
  } catch {
    // ignore storage quota errors
  }
}

function loadStoredTranslation(cacheKey: string): LyricsTranslationResult | null {
  const mem = translationCache.get(cacheKey);
  if (mem) return mem;
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(STORAGE_TR_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, LyricsTranslationResult>;
    const entry = parsed?.[cacheKey];
    if (entry && Array.isArray(entry.lines)) {
      setBoundedMap(translationCache, cacheKey, entry, MAX_TRANSLATION_CACHE);
      return entry;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function persistTranslation(cacheKey: string, value: LyricsTranslationResult): void {
  setBoundedMap(translationCache, cacheKey, value, MAX_TRANSLATION_CACHE);
  if (typeof window === 'undefined') return;
  try {
    const raw = localStorage.getItem(STORAGE_TR_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, LyricsTranslationResult>) : {};
    const keys = Object.keys(parsed);
    if (keys.length >= 15) {
      delete parsed[keys[0]];
    }
    parsed[cacheKey] = value;
    localStorage.setItem(STORAGE_TR_KEY, JSON.stringify(parsed));
  } catch {
    // ignore quota errors
  }
}

function stripBracketsAndFeat(input: string): string {
  return (input || '')
    .replace(/\s*-\s*topic\b/gi, '')
    .replace(/\(.*?\)|\[.*?\]/g, ' ')
    .replace(/\b(official\s+(?:music\s+)?video|official\s+audio|lyric\s+video|music\s+video|audio\s+only|visualizer|mv|lirik)\b/gi, ' ')
    .replace(/\b(feat\.?|ft\.?|featuring)\b.*$/i, '')
    .replace(
      /\s*[-–—]\s*(single|ep|remix|live|acoustic|akustik|sped\s*up|speed\s*up|slowed(?:\s*\+\s*reverb)?|nightcore|koplo|dj\s+remix).*$/i,
      ''
    )
    .replace(/\s+/g, ' ')
    .trim();
}

export function isSpeedAlteredTrackOrMode(title?: string, audioMode?: string): boolean {
  const modeLower = (audioMode || '').trim().toLowerCase();
  if (modeLower === 'sped_up' || modeLower === 'slowed' || modeLower === 'nightcore') {
    return true;
  }
  const titleLower = (title || '').toLowerCase();
  return /\b(sped\s*up|speed\s*up|slowed|reverb|nightcore)\b/i.test(titleLower);
}

export function analyzeTrackTitleForLyrics(title: string): {
  coreTitle: string;
  isRemixOrDj: boolean;
  isLiveOrAcoustic: boolean;
  isSpedOrSlowed: boolean;
} {
  const raw = (title || '').trim();
  const isRemixOrDj = /\b(dj|remix|koplo|breakbeat|jedag\s*jedug|bootleg|mashup)\b/i.test(raw);
  const isLiveOrAcoustic = /\b(live|acoustic|akustik|unplugged|konser|concert)\b/i.test(raw);
  const isSpedOrSlowed = isSpeedAlteredTrackOrMode(raw);
  const coreTitle = stripBracketsAndFeat(raw) || raw;
  return { coreTitle, isRemixOrDj, isLiveOrAcoustic, isSpedOrSlowed };
}

function extractPrimaryArtist(artist: string): string {
  return artist
    .split(/,|&|\/|\bfeat\.?\b|\bft\.?\b|\bx\b/i)[0]
    .trim();
}

export const MANDARIN_CJK_RE = /[\u4e00-\u9fff]/;
export const ANY_CJK_METADATA_RE = /[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/;

export function hasCjkMetadata(title?: string, artist?: string): boolean {
  const combined = `${title || ''} ${artist || ''}`.trim();
  return combined.length > 0 && ANY_CJK_METADATA_RE.test(combined);
}

export function containsMandarinChars(text: string): boolean {
  return Boolean(text) && MANDARIN_CJK_RE.test(text);
}

export function filterMandarinLyricLines(
  lines: SyncedLyricLine[],
  title?: string,
  artist?: string
): SyncedLyricLine[] {
  if (!Array.isArray(lines) || lines.length === 0) return [];
  if (hasCjkMetadata(title, artist)) return lines;
  return lines.filter((line) => {
    if (MANDARIN_CJK_RE.test(line.text)) return false;
    if (line.words && line.words.some((w) => MANDARIN_CJK_RE.test(w.text))) return false;
    return true;
  });
}

export function filterMandarinPlainLyrics(
  plainLyrics: string,
  title?: string,
  artist?: string
): string {
  if (!plainLyrics) return '';
  if (hasCjkMetadata(title, artist)) return plainLyrics.trim();
  return plainLyrics
    .split(/\r?\n/)
    .filter((line) => !MANDARIN_CJK_RE.test(line))
    .join('\n')
    .trim();
}

export function sanitizeLyricsResultForLanguage(
  result: LyricsResult,
  title?: string,
  artist?: string
): LyricsResult {
  const effectiveTitle = title ?? result.trackName;
  const effectiveArtist = artist ?? result.artistName;

  const rawLinesInput = Array.isArray(result.syncedLines) ? result.syncedLines : [];
  const titleJoined = normalizeLyricPlain(stripBracketsAndFeat(effectiveTitle || '')).replace(/\s+/g, '');
  const artistJoined = normalizeLyricPlain(extractPrimaryArtist(effectiveArtist || '')).replace(/\s+/g, '');
  const rawLines = rawLinesInput.filter((line, idx) => {
    if (idx === 0 && line.time <= 2.0 && titleJoined && artistJoined) {
      const lineJoined = normalizeLyricPlain(line.text).replace(/\s+/g, '');
      if (
        lineJoined === `${titleJoined}${artistJoined}` ||
        lineJoined === `${artistJoined}${titleJoined}`
      ) {
        return false;
      }
    }
    return true;
  });

  if (hasCjkMetadata(effectiveTitle, effectiveArtist)) {
    if (rawLines.length === rawLinesInput.length) return result;
    const rebuilt = buildServerWordTimeline(rawLines, result.matchedDuration);
    return {
      ...result,
      syncedLines: rebuilt.syncedLines,
      plainLyrics: rebuilt.syncedLines.map((l) => l.text).join('\n'),
      wordTimeline: rebuilt.wordTimeline,
    };
  }

  const filteredLines = filterMandarinLyricLines(rawLines, effectiveTitle, effectiveArtist);
  const filteredPlain = filterMandarinPlainLyrics(
    result.plainLyrics || '',
    effectiveTitle,
    effectiveArtist
  );
  const removedAnyLines = filteredLines.length !== rawLinesInput.length;

  let nextWordTimeline = result.wordTimeline;
  if (removedAnyLines || (nextWordTimeline && nextWordTimeline.some((w) => MANDARIN_CJK_RE.test(w.word)))) {
    const rebuilt = buildServerWordTimeline(filteredLines, result.matchedDuration);
    nextWordTimeline = rebuilt.wordTimeline;
  }

  return {
    ...result,
    syncedLines: filteredLines,
    plainLyrics: filteredPlain,
    ...(nextWordTimeline ? { wordTimeline: nextWordTimeline } : {}),
    ...(filteredLines.length === 0 && !filteredPlain && !result.instrumental
      ? { wordLevelSource: 'none' as LyricsWordSource }
      : {}),
  };
}

export function detectTrackFormatMode(title?: string, explicitMode?: string): string {
  const explicit = (explicitMode || '').trim().toLowerCase();
  if (explicit && explicit !== 'original' && explicit !== 'studio') return explicit;
  const t = (title || '').toLowerCase();
  if (/\b(sped\s*up|speed\s*up|nightcore)\b/i.test(t)) return 'sped_up';
  if (/\b(slowed|reverb)\b/i.test(t)) return 'slowed';
  if (/\b(karaoke|instrumental)\b/i.test(t)) return 'instrumental';
  if (/\b(live|konser|concert)\b/i.test(t)) return 'live';
  if (/\b(acoustic|akustik|unplugged)\b/i.test(t)) return 'acoustic';
  if (/\b(cover)\b/i.test(t)) return 'cover';
  if (/\b(remix|koplo|breakbeat|jedag\s*jedug|bootleg|mashup|dj)\b/i.test(t)) return 'remix';
  return 'studio';
}

export function getLyricsCacheKey(
  title: string,
  artist: string,
  _trackId?: string,
  referenceDurationSec?: number,
  formatMode?: string
): string {
  const cleanTitle =
    normalizeLyricPlain(stripBracketsAndFeat(title) || title.trim()) ||
    title.trim().toLowerCase();
  const cleanArtist =
    normalizeLyricPlain(extractPrimaryArtist(artist) || artist.trim()) ||
    artist.trim().toLowerCase();
  const mode = detectTrackFormatMode(title, formatMode);
  const durBucket =
    typeof referenceDurationSec === 'number' &&
    Number.isFinite(referenceDurationSec) &&
    referenceDurationSec > 20
      ? Math.round(referenceDurationSec / 2)
      : 0;
  return `${cleanTitle}::${cleanArtist}::${mode}::${durBucket}`;
}

export function getCachedLyrics(
  title: string,
  artist: string,
  trackId?: string,
  referenceDurationSec?: number,
  formatMode?: string
): LyricsResult | null {
  const key = getLyricsCacheKey(title, artist, trackId, referenceDurationSec, formatMode);
  const hit = readPersistentLyricsCache(key);
  if (!hit || hit.isNegative) return null;
  const cached = hit.result;
  if (
    typeof referenceDurationSec === 'number' &&
    Number.isFinite(referenceDurationSec) &&
    referenceDurationSec > 20 &&
    typeof cached.matchedDuration === 'number' &&
    cached.matchedDuration > 20 &&
    Math.abs(cached.matchedDuration - referenceDurationSec) > 6
  ) {
    return null;
  }
  const hasPoison = cached.syncedLines.some((l) => isPoisonedLyricLine(l.text, title, artist));
  if (hasPoison) {
    lyricsCache.delete(key);
    return null;
  }
  return sanitizeLyricsResultForLanguage(cached, title, artist);
}

export function getCachedTranslation(title: string, artist: string): LyricsTranslationResult | null {
  return loadStoredTranslation(getLyricsCacheKey(title, artist));
}

function parseTimestampTag(minsRaw: string, secsRaw: string, fracRaw?: string): number {
  const mins = Number(minsRaw);
  const secs = Number(secsRaw);
  const cleanFrac = fracRaw || '0';
  const frac = Number(cleanFrac) / Math.pow(10, cleanFrac.length);
  const time = mins * 60 + secs + frac;
  return Number.isFinite(time) ? time : NaN;
}

const INLINE_WORD_TIME_TAG_RE = /[<\[](\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?[>\]]/g;
const LEADING_BRACKET_TAG_RE = /^\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]\s*/;

function parseEnhancedWordsSegment(
  body: string,
  lineStartTime: number
): { cleanText: string; words?: EnhancedWordTimestamp[] } {
  const tagMatches = Array.from(body.matchAll(INLINE_WORD_TIME_TAG_RE));
  if (tagMatches.length === 0) {
    return { cleanText: body.replace(/\s+/g, ' ').trim() };
  }

  interface RawPiece {
    startTime: number;
    rawText: string;
    hasLeadingSpace: boolean;
    hasTrailingSpace: boolean;
  }

  const pieces: RawPiece[] = [];
  let explicitLineEnd: number | null = null;

  const firstIdx = tagMatches[0].index ?? 0;
  const leadingSlice = body.slice(0, firstIdx);
  if (leadingSlice.trim().length > 0) {
    pieces.push({
      startTime: lineStartTime,
      rawText: leadingSlice.trim(),
      hasLeadingSpace: true,
      hasTrailingSpace: /\s$/.test(leadingSlice),
    });
  }

  for (let i = 0; i < tagMatches.length; i++) {
    const m = tagMatches[i];
    const tagTime = parseTimestampTag(m[1], m[2], m[3]);
    const segStart = (m.index ?? 0) + m[0].length;
    const segEnd = i + 1 < tagMatches.length ? tagMatches[i + 1].index ?? body.length : body.length;
    const rawSlice = body.slice(segStart, segEnd);
    const trimmedSeg = rawSlice.replace(/\s+/g, ' ').trim();

    if (!Number.isFinite(tagTime)) continue;

    if (!trimmedSeg) {
      if (i === tagMatches.length - 1) {
        explicitLineEnd = tagTime;
      }
      continue;
    }

    pieces.push({
      startTime: tagTime,
      rawText: trimmedSeg,
      hasLeadingSpace: /^\s/.test(rawSlice),
      hasTrailingSpace: /\s$/.test(rawSlice),
    });
  }

  if (pieces.length === 0) {
    return { cleanText: '' };
  }

  // Group contiguous syllable pieces (no whitespace gap between tags) into whole words
  // preserving only authentic per-word/syllable timestamps (zero math guessing).
  interface TimedWordChunk {
    parts: Array<{ text: string; startTime: number; endTime: number }>;
  }

  const wordChunks: TimedWordChunk[] = [];

  for (let i = 0; i < pieces.length; i++) {
    const piece = pieces[i];
    const nextStart =
      i + 1 < pieces.length
        ? pieces[i + 1].startTime
        : explicitLineEnd !== null && explicitLineEnd > piece.startTime
        ? explicitLineEnd
        : piece.startTime + 0.32;

    const cleanSegmentText = piece.rawText.replace(/\s+/g, ' ').trim();
    if (!cleanSegmentText) continue;

    const prevPiece = i > 0 ? pieces[i - 1] : null;
    const isSingleWord = !/\s/.test(cleanSegmentText);
    const joinedWithPrev =
      isSingleWord &&
      prevPiece !== null &&
      !prevPiece.hasTrailingSpace &&
      !piece.hasLeadingSpace &&
      wordChunks.length > 0;

    const part = {
      text: cleanSegmentText,
      startTime: piece.startTime,
      endTime: Math.max(piece.startTime + 0.05, nextStart),
    };

    if (joinedWithPrev) {
      wordChunks[wordChunks.length - 1].parts.push(part);
    } else {
      wordChunks.push({ parts: [part] });
    }
  }

  const expandedWords: EnhancedWordTimestamp[] = wordChunks.map((chunk) => {
    const fullText = chunk.parts.map((p) => p.text).join('');
    const firstPart = chunk.parts[0];
    const lastPart = chunk.parts[chunk.parts.length - 1];
    if (chunk.parts.length === 1) {
      return {
        text: fullText,
        startTime: firstPart.startTime,
        endTime: Math.max(firstPart.startTime + 0.05, lastPart.endTime),
      };
    }
    const totalChars = Math.max(1, fullText.length);
    let charCursor = 0;
    const syllables: EnhancedSyllableTiming[] = chunk.parts.map((part) => {
      const charStartRatio = charCursor / totalChars;
      charCursor += part.text.length;
      const charEndRatio = charCursor / totalChars;
      return {
        text: part.text,
        startTime: part.startTime,
        endTime: Math.max(part.startTime + 0.04, part.endTime),
        charStartRatio,
        charEndRatio,
      };
    });
    return {
      text: fullText,
      startTime: firstPart.startTime,
      endTime: Math.max(firstPart.startTime + 0.05, lastPart.endTime),
      syllables,
    };
  });

  const cleanText = expandedWords.map((w) => w.text).join(' ').trim();
  return {
    cleanText: cleanText || body.replace(INLINE_WORD_TIME_TAG_RE, '').replace(/\s+/g, ' ').trim(),
    words: expandedWords.length > 0 ? expandedWords : undefined,
  };
}

export function decodeHtmlEntities(input: string): string {
  if (!input || !input.includes('&')) return input;
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;|&#0*39;|&#x0*27;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d{1,6});/g, (_, dec) => {
      const cp = Number(dec);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    })
    .replace(/&#x([0-9a-f]{1,6});/gi, (_, hex) => {
      const cp = parseInt(hex, 16);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    });
}

const LYRIC_METADATA_TAG_RE =
  /\[(?:ar|ti|al|au|by|offset|length|re|ve|la|id|hash|sign|total|language|encoding):[^\]]*\]/gi;
const LYRIC_METADATA_LINE_RE =
  /^\[(?:ar|ti|al|au|by|offset|length|re|ve|la|id|hash|sign|total|language|encoding):[^\]]*\]$/i;
const LYRIC_CREDIT_OR_URL_RE =
  /^(?:(?:lyricist|lyrics?\s*by|composer|composed\s*by|arranger|arranged\s*by|producer|produced\s*by|mixed\s*by|mastered\s*by|recorded\s*by|vocal\s*by|written\s*by|publisher|copyright|sync(?:ed)?\s*by|lrc\s*by|watermark|cipt\.?|pencipta|lirik\s*oleh|komposer|arr\.?|prod\.?)\s*[:：]|(?:all\s*rights\s*reserved|provided\s*to\s*youtube|auto[- ]generated\s*by\s*youtube)|(?:作词|作曲|编曲|制作人|混音|母带|吉他|贝斯|鼓|和声|录音|监制|词|曲)\s*[:：]|https?:\/\/|www\.|[©℗])/i;
const LYRIC_WATERMARK_RE =
  /(?:https?:\/\/\S+|www\.\S+|\b[\w-]+\.(?:com|net|org|io|me|id|co)\b|@\w{2,}|(?:\b(?:musixmatch|lrclib|netease|kugou|qq\s*music)\b\s*(?:lyrics|lrc|sync|dot\s*com)?))/gi;
const LYRIC_GARBAGE_SYMBOLS_RE = /^[\s♪♫♩♬★☆•·*~_=+|\\/<>.,:;!?'"()[\]{}-]+$/;
const RAW_TUPLE_RE = /\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*\)|\b\d+\s*,\s*\d+\s*,\s*\d+\b/;
const LEFTOVER_TIMESTAMP_TOKEN_RE = /\b\d{1,2}:\d{2}\b/;
const BALANCED_ANGLE_TIME_TAG_RE = /<\d{1,3}:\d{2}(?:[.:]\d{1,3})?>/g;
const LEADING_TIME_TAGS_STRIP_RE = /^(?:\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]\s*)+/;

export function hasUnexpectedForeignScript(
  text: string,
  title?: string,
  artist?: string
): boolean {
  if (!text) return false;
  if (hasCjkMetadata(title, artist)) return false;
  return ANY_CJK_METADATA_RE.test(text);
}

export function isPoisonedLyricLine(
  text: string,
  title?: string,
  artist?: string
): boolean {
  if (!text) return false;
  if (/[{}\[\]<>]/.test(text)) return true;
  if (RAW_TUPLE_RE.test(text)) return true;
  if (LEFTOVER_TIMESTAMP_TOKEN_RE.test(text)) return true;
  if (hasUnexpectedForeignScript(text, title, artist)) return true;
  return false;
}

export function isPoisonedLyricsPayload(
  raw: string,
  title?: string,
  artist?: string
): boolean {
  if (!raw || typeof raw !== 'string') return false;
  const lines = raw.split(/\r?\n/);
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    if (LYRIC_METADATA_LINE_RE.test(trimmed)) continue;
    if (trimmed.includes('{') || trimmed.includes('}')) return true;
    if (RAW_TUPLE_RE.test(trimmed)) return true;
    const afterLeading = trimmed.replace(LEADING_TIME_TAGS_STRIP_RE, '');
    const afterBalancedInline = afterLeading.replace(BALANCED_ANGLE_TIME_TAG_RE, '');
    if (/[{}\[\]<>]/.test(afterBalancedInline)) return true;
    if (LEFTOVER_TIMESTAMP_TOKEN_RE.test(afterBalancedInline)) return true;
    if (hasUnexpectedForeignScript(afterBalancedInline, title, artist)) return true;
  }
  return false;
}

export function sanitizeLyricsLine(text: string): string {
  if (!text) return '';
  let cleaned = decodeHtmlEntities(text);
  if (typeof cleaned.normalize === 'function') {
    cleaned = cleaned.normalize('NFC');
  }
  const preCheck = cleaned
    .replace(LYRIC_METADATA_TAG_RE, '')
    .replace(/[\u0000-\u001F\u007F\uFFFD\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!preCheck || /(?:https?:\/\/|www\.)/i.test(preCheck) || LYRIC_CREDIT_OR_URL_RE.test(preCheck)) {
    return '';
  }
  cleaned = preCheck
    .replace(/\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*\)/g, '')
    .replace(/<[^>]*>/g, '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\{[^}]*\}/g, '')
    .replace(/[<>{}[\]]/g, '')
    .replace(LYRIC_WATERMARK_RE, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned || LYRIC_CREDIT_OR_URL_RE.test(cleaned) || LYRIC_GARBAGE_SYMBOLS_RE.test(cleaned)) {
    return '';
  }
  return cleaned;
}

export function sanitizeLyrics(lrc: string): string {
  if (!lrc) return '';
  return lrc
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => {
      if (!line) return false;
      if (/^\[(?:ar|ti|al|au|by|offset|length|re|ve|la|id|hash|sign|total|language|encoding):/i.test(line)) {
        return false;
      }
      const body = line.replace(/\[[^\]]*\]/g, '').trim();
      if (!body) return false;
      return sanitizeLyricsLine(body).length > 0;
    })
    .join('\n');
}

export function extractLrcOffsetMs(rawText: string): number {
  if (!rawText) return 0;
  const match = rawText.match(/\[offset\s*:\s*([+-]?\d+(?:\.\d+)?)\]/i);
  if (!match) return 0;
  const ms = Number(match[1]);
  return Number.isFinite(ms) ? Math.max(-30000, Math.min(30000, ms)) : 0;
}

function shiftLineWordsByOffset(
  words: EnhancedWordTimestamp[] | undefined,
  offsetSec: number
): EnhancedWordTimestamp[] | undefined {
  if (!words || words.length === 0 || Math.abs(offsetSec) < 0.001) return words;
  return words.map((w) => {
    const startTime = Number(Math.max(0, w.startTime + offsetSec).toFixed(3));
    const endTime = Number(Math.max(startTime + 0.04, w.endTime + offsetSec).toFixed(3));
    return {
      ...w,
      startTime,
      endTime,
      ...(Array.isArray(w.syllables)
        ? {
            syllables: w.syllables.map((s) => {
              const ss = Number(Math.max(0, s.startTime + offsetSec).toFixed(3));
              const se = Number(Math.max(ss + 0.02, s.endTime + offsetSec).toFixed(3));
              return { ...s, startTime: ss, endTime: se };
            }),
          }
        : {}),
    };
  });
}

export function normalizeSyncedLyricLines(
  lines: SyncedLyricLine[],
  trackDurationSec?: number
): SyncedLyricLine[] {
  if (!Array.isArray(lines) || lines.length === 0) return [];
  const maxRawTime = lines.reduce(
    (m, l) => (l && Number.isFinite(l.time) && l.time > m ? l.time : m),
    0
  );
  const isSub1000Track =
    typeof trackDurationSec !== 'number' ||
    !Number.isFinite(trackDurationSec) ||
    trackDurationSec <= 0 ||
    trackDurationSec < 1000;
  const shouldScaleMsToSec = maxRawTime > 1000 && isSub1000Track;

  const normalized: SyncedLyricLine[] = lines
    .filter((l) => Boolean(l && typeof l.text === 'string' && l.text.trim().length > 0))
    .map((l) => {
      const rawTime = Number.isFinite(l.time) ? Math.max(0, l.time) : 0;
      const time = Number((shouldScaleMsToSec ? rawTime / 1000 : rawTime).toFixed(3));
      const words = Array.isArray(l.words)
        ? l.words.map((w) => {
            const startTime = Number(
              (shouldScaleMsToSec ? w.startTime / 1000 : w.startTime).toFixed(3)
            );
            const endTime = Number(
              Math.max(
                startTime + 0.04,
                shouldScaleMsToSec ? w.endTime / 1000 : w.endTime
              ).toFixed(3)
            );
            return {
              ...w,
              startTime,
              endTime,
              ...(Array.isArray(w.syllables)
                ? {
                    syllables: w.syllables.map((s) => {
                      const ss = Number(
                        (shouldScaleMsToSec ? s.startTime / 1000 : s.startTime).toFixed(3)
                      );
                      const se = Number(
                        Math.max(
                          ss + 0.02,
                          shouldScaleMsToSec ? s.endTime / 1000 : s.endTime
                        ).toFixed(3)
                      );
                      return { ...s, startTime: ss, endTime: se };
                    }),
                  }
                : {}),
            };
          })
        : undefined;
      return {
        ...l,
        time,
        ...(words ? { words } : {}),
      };
    });

  normalized.sort((a, b) => a.time - b.time);

  for (let i = 1; i < normalized.length; i++) {
    if (normalized[i].time <= normalized[i - 1].time + 0.049) {
      const prevTime = normalized[i].time;
      const nextTime = Number((normalized[i - 1].time + 0.05).toFixed(3));
      const shiftDelta = nextTime - prevTime;
      normalized[i].time = nextTime;
      if (normalized[i].words && shiftDelta > 0) {
        normalized[i].words = shiftLineWordsByOffset(normalized[i].words, shiftDelta);
      }
    }
  }

  for (let i = 0; i < normalized.length; i++) {
    const line = normalized[i];
    const nextLine = normalized[i + 1];
    const words = line.words;
    let lastWordEnd = 0;
    if (words && words.length > 0) {
      const candidateEnd = words[words.length - 1].endTime;
      if (Number.isFinite(candidateEnd) && candidateEnd > line.time) {
        lastWordEnd = candidateEnd;
      }
    }
    const maxNextBound = nextLine
      ? Math.max(line.time + 0.05, nextLine.time - 0.05)
      : typeof trackDurationSec === 'number' && Number.isFinite(trackDurationSec) && trackDurationSec > line.time
      ? Math.min(trackDurationSec, line.time + 8.0)
      : line.time + 6.5;

    let rawEstimatedEnd: number;
    if (lastWordEnd > line.time) {
      rawEstimatedEnd = Math.min(maxNextBound, lastWordEnd);
    } else if (nextLine) {
      const gap = nextLine.time - line.time;
      if (gap > 5.0) {
        const estimatedVocalLen = Math.min(5.0, Math.max(2.2, line.text.length * 0.085));
        rawEstimatedEnd = Math.min(maxNextBound, line.time + estimatedVocalLen);
      } else {
        rawEstimatedEnd = maxNextBound;
      }
    } else {
      rawEstimatedEnd = maxNextBound;
    }

    line.estimatedEndSec = Number(Math.max(line.time + 0.05, rawEstimatedEnd).toFixed(3));
  }

  return normalized;
}

export function parseLrcLyrics(
  lrc: string,
  expectedDurationSec?: number,
  title?: string,
  artist?: string
): SyncedLyricLine[] {
  if (!lrc || typeof lrc !== 'string') return [];
  if (isPoisonedLyricsPayload(lrc, title, artist)) return [];
  const offsetSec = extractLrcOffsetMs(lrc) / 1000;
  const lines = lrc.split(/\r?\n/);
  const parsed: SyncedLyricLine[] = [];

  for (const rawLine of lines) {
    const trimmedRaw = rawLine.trim();
    if (!trimmedRaw) continue;
    if (/^\[(?:ar|ti|al|au|by|offset|length|re|ve|la|id|hash|sign|total|language|encoding):/i.test(trimmedRaw)) {
      continue;
    }

    const leadingTimes: number[] = [];
    let remaining = rawLine.trimStart();

    while (true) {
      const m = remaining.match(LEADING_BRACKET_TAG_RE);
      if (!m) break;
      const t = parseTimestampTag(m[1], m[2], m[3]);
      if (Number.isFinite(t)) {
        leadingTimes.push(t);
      }
      remaining = remaining.slice(m[0].length);
    }

    if (leadingTimes.length === 0) continue;
    const rawBody = remaining.trim();
    if (!rawBody) continue;

    const hasInlineWordTags = BALANCED_ANGLE_TIME_TAG_RE.test(rawBody);
    BALANCED_ANGLE_TIME_TAG_RE.lastIndex = 0;

    if (hasInlineWordTags) {
      const baseRawTime = leadingTimes[0];
      const { cleanText, words } = parseEnhancedWordsSegment(rawBody, baseRawTime);
      const sanitized = sanitizeLyricsLine(cleanText);
      if (!sanitized) continue;
      if (isPoisonedLyricLine(sanitized, title, artist)) return [];
      for (const rawLineTime of leadingTimes) {
        const lineTime = Number(Math.max(0, rawLineTime - offsetSec).toFixed(3));
        const wordDelta = rawLineTime - baseRawTime - offsetSec;
        const shiftedWords = shiftLineWordsByOffset(words, wordDelta)
          ?.map((w) => ({ ...w, text: sanitizeLyricsLine(w.text) }))
          .filter((w) => w.text.length > 0);
        if (shiftedWords?.some((w) => isPoisonedLyricLine(w.text, title, artist))) {
          return [];
        }
        parsed.push({
          time: lineTime,
          text: sanitized,
          ...(shiftedWords && shiftedWords.length > 0 ? { words: shiftedWords } : {}),
        });
      }
    } else {
      const cleanText = sanitizeLyricsLine(rawBody);
      if (!cleanText) continue;
      if (isPoisonedLyricLine(cleanText, title, artist)) return [];
      for (const rawTime of leadingTimes) {
        parsed.push({
          time: Number(Math.max(0, rawTime - offsetSec).toFixed(3)),
          text: cleanText,
        });
      }
    }
  }

  const sorted = normalizeSyncedLyricLines(parsed, expectedDurationSec);

  for (let i = 0; i < sorted.length - 1; i++) {
    const words = sorted[i].words;
    const nextTime = sorted[i + 1].time;
    if (words && words.length > 0) {
      const last = words[words.length - 1];
      if (last.endTime > nextTime) {
        last.endTime = Math.max(last.startTime + 0.06, nextTime - 0.03);
      }
      if (last.syllables && last.syllables.length > 0) {
        const lastSyl = last.syllables[last.syllables.length - 1];
        if (lastSyl.endTime > last.endTime) {
          lastSyl.endTime = Math.max(lastSyl.startTime + 0.04, last.endTime);
        }
      }
      sorted[i].estimatedEndSec = Number(
        Math.min(Math.max(sorted[i].time + 0.05, nextTime - 0.05), last.endTime).toFixed(3)
      );
    }
  }

  return sorted;
}

export function distributePlainLyricsAcrossDuration(
  plainLyrics: string,
  durationSec: number
): SyncedLyricLine[] {
  if (!plainLyrics || !plainLyrics.trim()) return [];
  const rawLines = plainLyrics
    .split(/\r?\n/)
    .map((line) => sanitizeLyricsLine(line))
    .filter((line) => line.length > 0);
  if (rawLines.length === 0) return [];

  const safeDur =
    typeof durationSec === 'number' && Number.isFinite(durationSec) && durationSec > 20
      ? durationSec
      : 210;
  const startSec = 5;
  const endSec = Math.max(25, safeDur * 0.90);
  const span = Math.max(20, endSec - startSec);
  const count = rawLines.length;

  const lineWeights = rawLines.map((line) => {
    const wordCount = Math.max(1, line.split(/\s+/).filter(Boolean).length);
    return Math.max(2.4, Math.min(6.5, 2.0 + wordCount * 0.45));
  });
  const totalWeight = lineWeights.reduce((acc, w) => acc + w, 0) || count;

  const result: SyncedLyricLine[] = [];
  let accWeight = 0;
  for (let i = 0; i < count; i++) {
    const rawTime = i === 0 ? startSec : startSec + (accWeight / totalWeight) * span;
    let time = Number(rawTime.toFixed(3));
    if (i > 0 && time <= result[i - 1].time + 0.35) {
      time = Number((result[i - 1].time + 0.45).toFixed(3));
    }
    result.push({
      time,
      text: rawLines[i],
    });
    accWeight += lineWeights[i];
  }
  return result;
}

const YRC_CREDIT_LINE_RE =
  /^\s*(?:作词|作曲|编曲|制作人|制作|混音|母带|吉他|贝斯|鼓|和声|录音|监制|词|曲|演唱|歌手|出品|发行|lyricist|lyric\s*by|lyrics?\s*by|composer|composed\s*by|arranger|arranged\s*by|producer|produced\s*by|co[-\s]?produced\s*by|executive\s+producer|mixed\s*by|mixing\s*by|mastered\s*by|mastering\s*by|recorded\s*by|recorded\s*at|mixed\s*at|mastered\s*at|engineered\s*by|assistant\s+engineered\s*by|recording\s+engineer|mixing\s+engineer|mastering\s+engineer|written\s*by|co[-\s]?written\s*by|released\s*by|distributed\s*by|published\s*by|photography(?:\s+and\s+design)?\s*by|artwork(?:\s+and\s+design)?\s*by|design\s*by|cover\s*by|vocals?\s*by|background\s+vocals?|backing\s+vocals?|publisher|label|copyright|op|sp|a&r|cipt\.?|pencipta|lirik\s*oleh|komposer)\s*[:：]/i;

function clampWordEndWithSyllables(word: EnhancedWordTimestamp, maxEndSec: number): void {
  const safeMax = Number(Math.max(word.startTime + 0.04, maxEndSec).toFixed(3));
  if (word.endTime > safeMax) {
    word.endTime = safeMax;
  }
  if (Array.isArray(word.syllables) && word.syllables.length > 0) {
    for (const syl of word.syllables) {
      if (syl.startTime > word.endTime - 0.02) {
        syl.startTime = Number(Math.max(word.startTime, word.endTime - 0.02).toFixed(3));
      }
      if (syl.endTime > word.endTime) {
        syl.endTime = Number(Math.max(syl.startTime + 0.02, word.endTime).toFixed(3));
      }
    }
  }
}

function clampIntraLineWordOverlaps(words: EnhancedWordTimestamp[]): void {
  for (let i = 0; i < words.length - 1; i++) {
    const curr = words[i];
    const next = words[i + 1];
    if (next.startTime > curr.startTime + 0.04 && curr.endTime > next.startTime) {
      clampWordEndWithSyllables(curr, next.startTime);
    }
  }
}
const YRC_LINE_RE = /^\[(\d+),(\d+)\](.*)$/;
const YRC_WORD_RE = /\((\d+),(\d+),(\d+)\)([\s\S]*?)(?=\(\d+,\d+,\d+\)|$)/g;

/**
 * Parses NetEase Music word-level YRC karaoke lyrics:
 * `[lineStartMs,lineDurMs](wordStartMs,wordDurMs,0)word(wordStartMs,wordDurMs,0)word...`
 * Merges contiguous syllable tags into whole words with exact syllable timing keyframes.
 */
export function parseYrcLyrics(yrcText: string): SyncedLyricLine[] {
  if (!yrcText) return [];
  const offsetSec = extractLrcOffsetMs(yrcText) / 1000;
  const rawLines = yrcText.split(/\r?\n/);
  const parsed: SyncedLyricLine[] = [];

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('{')) {
      try {
        const obj = JSON.parse(trimmed) as { t?: number; c?: Array<{ tx?: string }> };
        if (typeof obj?.t === 'number' && Array.isArray(obj.c)) {
          const joined = sanitizeLyricsLine(obj.c.map((p) => p?.tx || '').join(''));
          if (joined && !YRC_CREDIT_LINE_RE.test(joined)) {
            parsed.push({
              time: Number(Math.max(0, obj.t / 1000 - offsetSec).toFixed(3)),
              text: joined,
            });
          }
        }
      } catch {
        // ignore non-JSON braces
      }
      continue;
    }

    const lineMatch = trimmed.match(YRC_LINE_RE);
    if (!lineMatch) continue;

    const lineStartSec = Number(lineMatch[1]) / 1000;
    const lineDurSec = Math.max(0.2, Number(lineMatch[2]) / 1000);
    const body = lineMatch[3] || '';
    if (!Number.isFinite(lineStartSec) || !body.trim()) continue;

    const matches = Array.from(body.matchAll(YRC_WORD_RE));
    if (matches.length === 0) continue;

    interface YrcPiece {
      text: string;
      startTime: number;
      endTime: number;
      hasLeadingSpace: boolean;
      hasTrailingSpace: boolean;
    }

    const pieces: YrcPiece[] = [];
    for (const m of matches) {
      const wStart = Number(m[1]) / 1000;
      const wDur = Math.max(0.04, Number(m[2]) / 1000);
      const rawSlice = m[4] || '';
      const cleanSeg = rawSlice.replace(/\s+/g, ' ').trim();
      if (!Number.isFinite(wStart) || !cleanSeg) continue;
      pieces.push({
        text: cleanSeg,
        startTime: wStart,
        endTime: Math.max(wStart + 0.05, wStart + wDur),
        hasLeadingSpace: /^\s/.test(rawSlice),
        hasTrailingSpace: /\s$/.test(rawSlice),
      });
    }

    if (pieces.length === 0) continue;

    const wordChunks: Array<{ parts: YrcPiece[] }> = [];
    for (let i = 0; i < pieces.length; i++) {
      const p = pieces[i];
      const isSingleWord = !/\s/.test(p.text);
      const prev = i > 0 ? pieces[i - 1] : null;
      const joinWithPrev =
        isSingleWord &&
        prev !== null &&
        !prev.hasTrailingSpace &&
        !p.hasLeadingSpace &&
        wordChunks.length > 0;
      if (joinWithPrev) {
        wordChunks[wordChunks.length - 1].parts.push(p);
      } else {
        wordChunks.push({ parts: [p] });
      }
    }

    const words: EnhancedWordTimestamp[] = wordChunks.map((chunk) => {
      const fullText = chunk.parts.map((pt) => pt.text).join('');
      const first = chunk.parts[0];
      const last = chunk.parts[chunk.parts.length - 1];
      if (chunk.parts.length === 1) {
        return {
          text: fullText,
          startTime: first.startTime,
          endTime: Math.max(first.startTime + 0.04, last.endTime),
        };
      }
      const totalChars = Math.max(1, fullText.length);
      let charCursor = 0;
      const syllables: EnhancedSyllableTiming[] = chunk.parts.map((pt) => {
        const charStartRatio = charCursor / totalChars;
        charCursor += pt.text.length;
        const charEndRatio = charCursor / totalChars;
        return {
          text: pt.text,
          startTime: pt.startTime,
          endTime: Math.max(pt.startTime + 0.04, pt.endTime),
          charStartRatio,
          charEndRatio,
        };
      });
      return {
        text: fullText,
        startTime: first.startTime,
        endTime: Math.max(first.startTime + 0.04, last.endTime),
        syllables,
      };
    });

    const cleanLineText = sanitizeLyricsLine(words.map((w) => w.text).join(' ').trim());
    if (!cleanLineText || YRC_CREDIT_LINE_RE.test(cleanLineText)) continue;

    // Clamp intra-line overlaps and last word end cleanly within line duration (including syllables)
    clampIntraLineWordOverlaps(words);
    const lineMaxEnd = lineStartSec + lineDurSec;
    if (words.length > 0) {
      const last = words[words.length - 1];
      if (last.endTime > lineMaxEnd + 0.15) {
        clampWordEndWithSyllables(last, lineMaxEnd);
      }
    }

    const shiftedStart = Number(Math.max(0, lineStartSec - offsetSec).toFixed(3));
    const shiftedWords = shiftLineWordsByOffset(words, -offsetSec) || words;

    parsed.push({
      time: shiftedStart,
      text: cleanLineText,
      words: shiftedWords,
    });
  }

  const sorted = normalizeSyncedLyricLines(parsed);
  for (let i = 0; i < sorted.length - 1; i++) {
    const words = sorted[i].words;
    const nextTime = sorted[i + 1].time;
    if (words && words.length > 0) {
      const last = words[words.length - 1];
      if (last.endTime > nextTime) {
        clampWordEndWithSyllables(last, nextTime - 0.02);
      }
    }
  }

  return sorted;
}

const KRC_HEADER_RE = /^\[(?:id|ar|ti|al|by|hash|sign|total|offset|language):/i;
const KRC_LINE_RE = /^\[(\d+),(\d+)\](.*)$/;
const KRC_WORD_RE = /<(\d+),(\d+),(\d+)>([^<]*)/g;

/**
 * Parses KuGou syllable-level KRC karaoke lyrics:
 * `[lineStartMs,lineDurMs]<wordOffsetMs,wordDurMs,0>syllable<wordOffsetMs,wordDurMs,0>syllable...`
 * Converts relative millisecond offsets to exact seconds and merges contiguous syllables
 * into word objects with true syllable timing keyframes (zero mathematical guessing).
 */
export function parseKrcLyrics(krcText: string): SyncedLyricLine[] {
  if (!krcText) return [];
  const offsetSec = extractLrcOffsetMs(krcText) / 1000;
  const rawLines = krcText.split(/\r?\n/);
  const parsed: SyncedLyricLine[] = [];

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed || KRC_HEADER_RE.test(trimmed)) continue;

    const lineMatch = trimmed.match(KRC_LINE_RE);
    if (!lineMatch) continue;

    const lineStartMs = Number(lineMatch[1]);
    const lineDurMs = Number(lineMatch[2]);
    const body = lineMatch[3] || '';
    if (!Number.isFinite(lineStartMs) || !Number.isFinite(lineDurMs) || !body.trim()) continue;

    const matches = Array.from(body.matchAll(KRC_WORD_RE));
    if (matches.length === 0) continue;

    interface KrcPiece {
      text: string;
      startTime: number;
      endTime: number;
      hasLeadingSpace: boolean;
      hasTrailingSpace: boolean;
    }

    const pieces: KrcPiece[] = [];
    for (const m of matches) {
      const offsetMs = Number(m[1]);
      const durMs = Math.max(40, Number(m[2]));
      const rawSlice = m[4] || '';
      const cleanSeg = rawSlice.replace(/\s+/g, ' ').trim();
      if (!Number.isFinite(offsetMs) || !cleanSeg) continue;
      const startTime = (lineStartMs + offsetMs) / 1000;
      const endTime = Math.max(startTime + 0.04, startTime + durMs / 1000);
      pieces.push({
        text: cleanSeg,
        startTime,
        endTime,
        hasLeadingSpace: /^\s/.test(rawSlice),
        hasTrailingSpace: /\s$/.test(rawSlice),
      });
    }

    if (pieces.length === 0) continue;

    const wordChunks: Array<{ parts: KrcPiece[] }> = [];
    for (let i = 0; i < pieces.length; i++) {
      const p = pieces[i];
      const isSingleWord = !/\s/.test(p.text);
      const prev = i > 0 ? pieces[i - 1] : null;
      const joinWithPrev =
        isSingleWord &&
        prev !== null &&
        !prev.hasTrailingSpace &&
        !p.hasLeadingSpace &&
        wordChunks.length > 0;
      if (joinWithPrev) {
        wordChunks[wordChunks.length - 1].parts.push(p);
      } else {
        wordChunks.push({ parts: [p] });
      }
    }

    const words: EnhancedWordTimestamp[] = wordChunks.map((chunk) => {
      const fullText = chunk.parts.map((pt) => pt.text).join('');
      const first = chunk.parts[0];
      const last = chunk.parts[chunk.parts.length - 1];
      if (chunk.parts.length === 1) {
        return {
          text: fullText,
          startTime: Number(first.startTime.toFixed(3)),
          endTime: Number(Math.max(first.startTime + 0.04, last.endTime).toFixed(3)),
        };
      }
      const totalChars = Math.max(1, fullText.length);
      let charCursor = 0;
      const syllables: EnhancedSyllableTiming[] = chunk.parts.map((pt) => {
        const charStartRatio = charCursor / totalChars;
        charCursor += pt.text.length;
        const charEndRatio = charCursor / totalChars;
        return {
          text: pt.text,
          startTime: Number(pt.startTime.toFixed(3)),
          endTime: Number(Math.max(pt.startTime + 0.04, pt.endTime).toFixed(3)),
          charStartRatio,
          charEndRatio,
        };
      });
      return {
        text: fullText,
        startTime: Number(first.startTime.toFixed(3)),
        endTime: Number(Math.max(first.startTime + 0.04, last.endTime).toFixed(3)),
        syllables,
      };
    });

    const cleanLineText = sanitizeLyricsLine(words.map((w) => w.text).join(' ').trim());
    if (!cleanLineText || YRC_CREDIT_LINE_RE.test(cleanLineText)) continue;

    clampIntraLineWordOverlaps(words);
    const lineStartSec = lineStartMs / 1000;
    const lineMaxEnd = lineStartSec + Math.max(0.2, lineDurMs / 1000);
    if (words.length > 0) {
      const last = words[words.length - 1];
      if (last.endTime > lineMaxEnd + 0.15) {
        clampWordEndWithSyllables(last, lineMaxEnd);
      }
    }

    const shiftedStart = Number(Math.max(0, lineStartSec - offsetSec).toFixed(3));
    const shiftedWords = shiftLineWordsByOffset(words, -offsetSec) || words;

    parsed.push({
      time: shiftedStart,
      text: cleanLineText,
      words: shiftedWords,
    });
  }

  const sorted = normalizeSyncedLyricLines(parsed);
  for (let i = 0; i < sorted.length - 1; i++) {
    const words = sorted[i].words;
    const nextTime = sorted[i + 1].time;
    if (words && words.length > 0) {
      const last = words[words.length - 1];
      if (last.endTime > nextTime) {
        clampWordEndWithSyllables(last, nextTime - 0.02);
      }
    }
  }

  return sorted;
}

function parseTtmlTimestampSec(raw: string): number {
  const s = (raw || '').trim();
  if (!s) return NaN;
  const hms = s.match(/^(?:(\d+):)?(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/);
  if (hms) {
    const hours = hms[1] ? Number(hms[1]) : 0;
    return hours * 3600 + Number(hms[2]) * 60 + Number(hms[3]);
  }
  const suffix = s.match(/^(\d+(?:\.\d+)?)(ms|s|m|h)?$/i);
  if (suffix) {
    const v = Number(suffix[1]);
    const unit = (suffix[2] || 's').toLowerCase();
    if (unit === 'ms') return v / 1000;
    if (unit === 'm') return v * 60;
    if (unit === 'h') return v * 3600;
    return v;
  }
  return NaN;
}

export function parseTtmlLyrics(ttmlText: string, expectedDurationSec?: number): SyncedLyricLine[] {
  if (!ttmlText || !ttmlText.includes('<p')) return [];
  const parsed: SyncedLyricLine[] = [];
  const pRe = /<p\b([^>]*)>([\s\S]*?)<\/p>/gi;
  const spanRe = /<span\b([^>]*)>([\s\S]*?)<\/span>/gi;
  const getAttr = (attrs: string, name: string): string => {
    const m = attrs.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']+)["']`, 'i'));
    return m ? m[1] : '';
  };

  let pMatch: RegExpExecArray | null;
  while ((pMatch = pRe.exec(ttmlText)) !== null) {
    const pAttrs = pMatch[1] || '';
    const pInner = pMatch[2] || '';
    const pBegin = parseTtmlTimestampSec(getAttr(pAttrs, 'begin'));
    const pEndAttr = parseTtmlTimestampSec(getAttr(pAttrs, 'end'));
    if (!Number.isFinite(pBegin)) continue;

    const words: EnhancedWordTimestamp[] = [];
    let sMatch: RegExpExecArray | null;
    spanRe.lastIndex = 0;
    while ((sMatch = spanRe.exec(pInner)) !== null) {
      const sAttrs = sMatch[1] || '';
      const role = getAttr(sAttrs, 'ttm:role').toLowerCase();
      if (role === 'x-translation' || role === 'x-roman') continue;
      const wBegin = parseTtmlTimestampSec(getAttr(sAttrs, 'begin'));
      const wEnd = parseTtmlTimestampSec(getAttr(sAttrs, 'end'));
      const wText = sanitizeLyricsLine((sMatch[2] || '').replace(/<[^>]+>/g, ''));
      if (!wText || !Number.isFinite(wBegin)) continue;
      const safeStart = Number(Math.max(0, wBegin).toFixed(3));
      const safeEnd = Number(
        Math.max(safeStart + 0.04, Number.isFinite(wEnd) ? wEnd : safeStart + 0.25).toFixed(3)
      );
      words.push({ text: wText, startTime: safeStart, endTime: safeEnd });
    }

    const lineText =
      words.length > 0
        ? sanitizeLyricsLine(words.map((w) => w.text).join(' '))
        : sanitizeLyricsLine(pInner.replace(/<[^>]+>/g, ' '));
    if (!lineText) continue;

    const lineStart = Number(Math.max(0, pBegin).toFixed(3));
    const lineEnd =
      words.length > 0
        ? words[words.length - 1].endTime
        : Number.isFinite(pEndAttr) && pEndAttr > lineStart
        ? Number(pEndAttr.toFixed(3))
        : undefined;

    parsed.push({
      time: lineStart,
      text: lineText,
      ...(lineEnd ? { estimatedEndSec: lineEnd } : {}),
      ...(words.length > 0 ? { words } : {}),
    });
  }

  return normalizeSyncedLyricLines(parsed, expectedDurationSec);
}

export function parseLyricsPayload(
  raw: string,
  formatHint?: 'yrc' | 'krc' | 'ttml' | 'lrc' | 'enhanced_lrc' | 'yaml',
  expectedDurationSec?: number
): { lines: SyncedLyricLine[]; timingSource: LyricsTimingSource; syncType: LyricsSyncType } {
  const text = (raw || '').trim();
  if (!text) return { lines: [], timingSource: 'none', syncType: 'none' };

  const hint = formatHint;
  let lines: SyncedLyricLine[] = [];
  let syncType: LyricsSyncType = 'none';

  if (hint === 'ttml' || (!hint && /<tt\b|<p\b[^>]*begin=/i.test(text))) {
    lines = parseTtmlLyrics(text, expectedDurationSec);
    syncType = lines.some((l) => l.words && l.words.length > 0) ? 'ttml' : lines.length > 0 ? 'line_sync' : 'none';
  } else if (hint === 'krc' || (!hint && /^\[\d+,\d+\]<\d+,\d+,\d+>/m.test(text))) {
    lines = parseKrcLyrics(text);
    syncType = lines.some((l) => l.words && l.words.length > 0) ? 'krc' : lines.length > 0 ? 'line_sync' : 'none';
  } else if (hint === 'yrc' || (!hint && /^\[\d+,\d+\]\(\d+,\d+,\d+\)/m.test(text))) {
    lines = parseYrcLyrics(text);
    syncType = lines.some((l) => l.words && l.words.length > 0) ? 'yrc' : lines.length > 0 ? 'line_sync' : 'none';
  } else if (hint === 'yaml' || (!hint && text.includes('words:') && /-\s*word\s*:/i.test(text))) {
    lines = parseLyricsfileYamlWordSync(text);
    syncType = lines.some((l) => l.words && l.words.length > 0) ? 'enhanced_lrc' : lines.length > 0 ? 'line_sync' : 'none';
  } else {
    lines = parseLrcLyrics(text, expectedDurationSec);
    syncType = lines.some((l) => l.words && l.words.length > 0) ? 'enhanced_lrc' : lines.length > 0 ? 'line_sync' : 'none';
  }

  const hasExactWords = lines.some((l) => Array.isArray(l.words) && l.words.length > 0);
  const timingSource: LyricsTimingSource = hasExactWords
    ? 'word_sync'
    : lines.length > 0
    ? 'line_sync_weighted'
    : 'none';
  return { lines, timingSource, syncType };
}

/**
 * Preserves authentic syllable/word timestamps (`KRC` / `YRC` / `TTML` / `Enhanced LRC`) verbatim
 * and builds the flat `wordTimeline` ONLY for lines with true word-level timestamps.
 */
export function buildServerWordTimeline(
  syncedLines: SyncedLyricLine[],
  totalDuration?: number
): {
  syncedLines: SyncedLyricLine[];
  wordTimeline: WordTimelineItem[];
  hasEnhancedWords: boolean;
} {
  if (!Array.isArray(syncedLines) || syncedLines.length === 0) {
    return { syncedLines: [], wordTimeline: [], hasEnhancedWords: false };
  }

  let hasEnhancedWords = false;
  const wordTimeline: WordTimelineItem[] = [];

  const normalizedLines: SyncedLyricLine[] = syncedLines.map((line, lineIdx) => {
    const nextLineTime =
      lineIdx + 1 < syncedLines.length
        ? syncedLines[lineIdx + 1].time
        : typeof totalDuration === 'number' && totalDuration > line.time
        ? totalDuration
        : undefined;
    const meta = buildLineWordTimings(line.text, line.words, line.time, nextLineTime);
    if (!meta.hasEnhancedTimestamps || meta.words.length === 0) {
      return {
        time: line.time,
        text: line.text,
      };
    }

    hasEnhancedWords = true;
    const words: EnhancedWordTimestamp[] = meta.words.map((slot) => {
      const startTime = Number((slot.exactStartTime ?? line.time).toFixed(3));
      const endTime = Number(
        Math.max(startTime + 0.04, slot.exactEndTime ?? startTime + 0.25).toFixed(3)
      );
      wordTimeline.push({
        word: slot.text,
        start: startTime,
        end: endTime,
        lineIndex: lineIdx,
      });
      return {
        text: slot.text,
        startTime,
        endTime,
        ...(slot.exactSyllables ? { syllables: slot.exactSyllables } : {}),
      };
    });

    return {
      time: line.time,
      text: line.text,
      words,
    };
  });

  return {
    syncedLines: normalizedLines,
    wordTimeline,
    hasEnhancedWords,
  };
}

async function fetchJsonWithTimeout<T>(
  url: string,
  timeoutMs = 5000,
  signal?: AbortSignal,
  init?: RequestInit
): Promise<T | null> {
  if (signal?.aborted || isAppIdlePaused()) return null;
  const controller = new AbortController();
  const unregisterBg = registerBackgroundAbortController(controller);
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const res = await fetch(url, { ...(init || {}), signal: controller.signal });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    unregisterBg();
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

async function httpGetJsonClient<T>(
  url: string,
  timeoutMs = 4500,
  headers?: Record<string, string>,
  preferNativePlugin = false
): Promise<T | null> {
  if (isAppIdlePaused()) return null;
  const isNative = typeof Capacitor !== 'undefined' && Boolean(Capacitor.isNativePlatform?.());
  if (isNative && preferNativePlugin) {
    const nativeRes = await fetchTextViaNativePlugin(url, headers);
    if (nativeRes && nativeRes.status >= 200 && nativeRes.status < 300 && nativeRes.text) {
      try {
        return JSON.parse(nativeRes.text) as T;
      } catch {
        return null;
      }
    }
  }
  if (isNative) {
    try {
      const res = await CapacitorHttp.get({
        url,
        headers: headers || {},
        connectTimeout: timeoutMs,
        readTimeout: timeoutMs,
      });
      if (res.status < 200 || res.status >= 300) return null;
      if (typeof res.data === 'string') {
        return JSON.parse(res.data) as T;
      }
      return (res.data as T) ?? null;
    } catch {
      return null;
    }
  }
  return fetchJsonWithTimeout<T>(url, timeoutMs, undefined, headers ? { headers } : undefined);
}

const KRC_CLIENT_XOR_KEY = [
  64, 71, 97, 119, 94, 50, 116, 71, 81, 54, 49, 45, 206, 210, 110, 105,
];

function decodeBase64Bytes(base64Str: string): Uint8Array | null {
  try {
    const clean = base64Str.replace(/\s+/g, '');
    if (typeof atob === 'function') {
      const bin = atob(clean);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) {
        bytes[i] = bin.charCodeAt(i);
      }
      return bytes;
    }
    if (typeof Buffer !== 'undefined') {
      return new Uint8Array(Buffer.from(clean, 'base64'));
    }
    return null;
  } catch {
    return null;
  }
}

function decodeUtf8Base64Client(base64Str: string): string {
  const bytes = decodeBase64Bytes(base64Str);
  if (!bytes || bytes.length === 0) return '';
  try {
    return new TextDecoder('utf-8').decode(bytes);
  } catch {
    return '';
  }
}

async function decodeKrcBase64Client(base64Str: string): Promise<string> {
  const rawBytes = decodeBase64Bytes(base64Str);
  if (!rawBytes || rawBytes.length <= 4) return '';
  // Strip 4-byte "krc1" header and XOR with KuGou key
  const encrypted = rawBytes.subarray(4);
  const xored = new Uint8Array(encrypted.length);
  for (let i = 0; i < encrypted.length; i++) {
    xored[i] = encrypted[i] ^ KRC_CLIENT_XOR_KEY[i & 15];
  }

  if (typeof DecompressionStream !== 'undefined') {
    for (const fmt of ['deflate', 'deflate-raw'] as const) {
      try {
        const input = fmt === 'deflate-raw' && xored.length > 2 ? xored.subarray(2) : xored;
        const stream = new Blob([input]).stream().pipeThrough(new DecompressionStream(fmt));
        const buf = await new Response(stream).arrayBuffer();
        const text = new TextDecoder('utf-8').decode(buf);
        if (text && text.includes('[')) return text;
      } catch {
        // try next deflate mode
      }
    }
  }
  return '';
}

const LYRIC_FORBIDDEN_VARIANTS = [
  'live',
  'remix',
  'karaoke',
  'instrumental',
  'acoustic',
  'akustik',
  'slowed',
  'reverb',
  'sped up',
  'nightcore',
  'koplo',
  'cover',
] as const;

function hasUnrequestedLyricVariant(queryText: string, candidateText: string): boolean {
  const qLower = (queryText || '').toLowerCase();
  const cLower = (candidateText || '').toLowerCase();
  for (const kw of LYRIC_FORBIDDEN_VARIANTS) {
    const escaped = kw.replace(/\s+/g, '\\s+');
    const re = new RegExp(`\\b${escaped}\\b`, 'i');
    const qHas = re.test(qLower);
    const cHas = re.test(cLower);
    if (qHas !== cHas) {
      return true;
    }
  }
  return false;
}

export function computeLyricDurationScore(durDiffSec: number): number {
  if (!Number.isFinite(durDiffSec) || durDiffSec < 0) return 0;
  if (durDiffSec <= 1.5) return 40;
  if (durDiffSec <= 3.0) return 28;
  if (durDiffSec <= 6.0) return 12;
  return Number.NEGATIVE_INFINITY;
}

function scoreClientLyricCandidate(
  queryTitle: string,
  queryArtist: string,
  candTitle: string,
  candArtist: string,
  candDurationSec: number,
  expectedDuration?: number
): { ok: boolean; score: number; durDiff: number; inPrimaryTier: boolean } {
  const qTitle = normalizeLyricPlain(queryTitle);
  const rTitle = normalizeLyricPlain(candTitle);
  if (!qTitle || !rTitle) return { ok: false, score: -1, durDiff: 999, inPrimaryTier: false };
  if (hasUnrequestedLyricVariant(`${queryTitle} ${queryArtist}`, `${candTitle} ${candArtist}`)) {
    return { ok: false, score: -1, durDiff: 999, inPrimaryTier: false };
  }

  const titleKeywords = normalizeLyricMatchTokens(queryTitle);
  const exactTitle = rTitle === qTitle;
  const titleMatch =
    exactTitle ||
    rTitle.includes(qTitle) ||
    (qTitle.includes(rTitle) && rTitle.length >= 3) ||
    (titleKeywords.length > 0 && titleKeywords.every((kw) => rTitle.includes(kw)));
  if (!titleMatch) return { ok: false, score: -1, durDiff: 999, inPrimaryTier: false };

  const qArtist = normalizeLyricPlain(queryArtist);
  const rArtist = normalizeLyricPlain(candArtist);
  let artistScore = 0;
  if (qArtist) {
    if (!rArtist) return { ok: false, score: -1, durDiff: 999, inPrimaryTier: false };
    const artistKeywords = normalizeLyricMatchTokens(queryArtist);
    const exactArtist = rArtist === qArtist;
    const artistMatch =
      exactArtist ||
      rArtist.includes(qArtist) ||
      (qArtist.includes(rArtist) && rArtist.length >= 2) ||
      (artistKeywords.length > 0 && artistKeywords.every((kw) => rArtist.includes(kw)));
    if (!artistMatch) return { ok: false, score: -1, durDiff: 999, inPrimaryTier: false };
    artistScore = exactArtist ? 25 : 14;
  }

  const hasExpected =
    typeof expectedDuration === 'number' && Number.isFinite(expectedDuration) && expectedDuration > 20;
  let durDiff = 0;
  let inPrimaryTier = true;
  let durBonus = 0;
  if (hasExpected && candDurationSec > 20) {
    durDiff = Math.abs(candDurationSec - (expectedDuration as number));
    const ds = computeLyricDurationScore(durDiff);
    if (!Number.isFinite(ds)) {
      return { ok: false, score: -1, durDiff, inPrimaryTier: false };
    }
    durBonus = ds;
    inPrimaryTier = durDiff <= 3.0;
  } else if (hasExpected && candDurationSec > 0 && candDurationSec <= 20) {
    return { ok: false, score: -1, durDiff: 999, inPrimaryTier: false };
  }

  const titleScore = exactTitle ? 30 : 16;
  return { ok: true, score: titleScore + artistScore + durBonus, durDiff, inPrimaryTier };
}

async function fetchNetEaseYrcClient(
  rawTitle: string,
  rawArtist: string,
  cleanTitle: string,
  cleanArtist: string,
  expectedDuration?: number
): Promise<LyricsResult | null> {
  const query = `${cleanTitle} ${cleanArtist}`.trim();
  if (!query) return null;

  const neteaseHeaders = {
    Referer: 'https://music.163.com/',
    'Accept-Language': 'en-US,en;q=0.9,id;q=0.8',
  };

  // Plain-JSON /api/cloudsearch/pc (never /get/web which returns encrypted payloads)
  const searchData = await httpGetJsonClient<{
    result?: {
      songs?: Array<{
        id?: number;
        name?: string;
        dt?: number;
        duration?: number;
        ar?: Array<{ name?: string }>;
        artists?: Array<{ name?: string }>;
      }>;
    };
  }>(
    `https://music.163.com/api/cloudsearch/pc?s=${encodeURIComponent(query)}&type=1&limit=6`,
    3800,
    neteaseHeaders,
    true
  );

  const songs = searchData?.result?.songs;
  if (!Array.isArray(songs) || songs.length === 0) return null;

  const ranked = songs
    .filter((s) => typeof s.id === 'number' && s.id > 0 && typeof s.name === 'string')
    .map((s) => {
      const artistList = Array.isArray(s.ar) ? s.ar : Array.isArray(s.artists) ? s.artists : [];
      const songArtist = artistList.map((a) => a.name || '').filter(Boolean).join(', ');
      const rawDur =
        typeof s.dt === 'number' && s.dt > 0
          ? s.dt
          : typeof s.duration === 'number' && s.duration > 0
          ? s.duration
          : 0;
      const durSec = rawDur > 1000 ? rawDur / 1000 : rawDur;
      const evalRes = scoreClientLyricCandidate(
        cleanTitle,
        cleanArtist,
        s.name || '',
        songArtist,
        durSec,
        expectedDuration
      );
      return { song: s, songArtist, durSec, ...evalRes };
    })
    .filter((item) => item.ok)
    .sort(
      (a, b) =>
        Number(b.inPrimaryTier) - Number(a.inPrimaryTier) ||
        b.score - a.score ||
        a.durDiff - b.durDiff
    );

  for (const cand of ranked.slice(0, 2)) {
    const lyricData = await httpGetJsonClient<{
      yrc?: { lyric?: string };
      lrc?: { lyric?: string };
    }>(
      `https://music.163.com/api/song/lyric?id=${encodeURIComponent(
        String(cand.song.id)
      )}&lv=1&kv=1&tv=-1&yv=1`,
      3800,
      neteaseHeaders,
      true
    );

    const yrcRaw = lyricData?.yrc?.lyric || '';
    if (yrcRaw) {
      const yrcParsed = filterMandarinLyricLines(
        parseYrcLyrics(yrcRaw),
        rawTitle,
        rawArtist
      );
      if (yrcParsed.length > 0 && yrcParsed.some((l) => Boolean(l.words && l.words.length > 0))) {
        const timeline = buildServerWordTimeline(yrcParsed, cand.durSec || expectedDuration);
        const sourceDur = cand.durSec > 20 ? Math.round(cand.durSec) : undefined;
        return sanitizeLyricsResultForLanguage(
          {
            syncedLines: timeline.syncedLines,
            plainLyrics: timeline.syncedLines.map((l) => l.text).join('\n'),
            trackName: cand.song.name || cleanTitle,
            artistName: cand.songArtist || cleanArtist,
            ...(sourceDur ? { matchedDuration: sourceDur, sourceDurationSec: sourceDur } : {}),
            syncType: timeline.hasEnhancedWords ? 'yrc' : 'line_sync',
            timingSource: timeline.hasEnhancedWords ? 'word_sync' : 'line_sync_weighted',
            provider: 'netease',
            fetchedAt: Date.now(),
            wordTimeline: timeline.wordTimeline,
            wordLevelSource: timeline.hasEnhancedWords ? 'yrc' : 'line_sync_weighted',
          },
          rawTitle,
          rawArtist
        );
      }
    }

    const lrcRaw = lyricData?.lrc?.lyric || '';
    if (lrcRaw) {
      const lrcParsed = filterMandarinLyricLines(
        parseLrcLyrics(lrcRaw),
        rawTitle,
        rawArtist
      );
      if (lrcParsed.length > 0) {
        const timeline = buildServerWordTimeline(lrcParsed, cand.durSec || expectedDuration);
        const sourceDur = cand.durSec > 20 ? Math.round(cand.durSec) : undefined;
        return sanitizeLyricsResultForLanguage(
          {
            syncedLines: timeline.syncedLines,
            plainLyrics: timeline.syncedLines.map((l) => l.text).join('\n'),
            trackName: cand.song.name || cleanTitle,
            artistName: cand.songArtist || cleanArtist,
            ...(sourceDur ? { matchedDuration: sourceDur, sourceDurationSec: sourceDur } : {}),
            syncType: timeline.hasEnhancedWords ? 'enhanced_lrc' : 'line_sync',
            timingSource: timeline.hasEnhancedWords ? 'word_sync' : 'line_sync_weighted',
            provider: 'netease',
            fetchedAt: Date.now(),
            wordTimeline: timeline.wordTimeline,
            wordLevelSource: timeline.hasEnhancedWords ? 'enhanced_lrc' : 'line_sync_weighted',
          },
          rawTitle,
          rawArtist
        );
      }
    }
  }

  return null;
}

async function fetchKuGouKaraokeClient(
  rawTitle: string,
  rawArtist: string,
  cleanTitle: string,
  cleanArtist: string,
  expectedDuration?: number
): Promise<LyricsResult | null> {
  const keyword = cleanArtist ? `${cleanArtist} - ${cleanTitle}` : cleanTitle;
  if (!keyword) return null;

  const hasExpected =
    typeof expectedDuration === 'number' && Number.isFinite(expectedDuration) && expectedDuration > 20;
  const durationMs = hasExpected ? Math.round((expectedDuration as number) * 1000) : 0;
  const searchUrl = `https://lyrics.kugou.com/search?ver=1&man=yes&client=pc&keyword=${encodeURIComponent(
    keyword
  )}${durationMs > 0 ? `&duration=${durationMs}` : ''}`;

  const kugouHeaders = {
    Referer: 'https://lyrics.kugou.com/',
  };

  const searchData = await httpGetJsonClient<{
    candidates?: Array<{
      id?: string;
      accesskey?: string;
      duration?: number;
      song?: string;
      singer?: string;
    }>;
  }>(searchUrl, 3800, kugouHeaders);

  const candidates = Array.isArray(searchData?.candidates) ? searchData.candidates : [];
  if (candidates.length === 0) return null;

  const ranked = candidates
    .filter((c) => Boolean(c.id && c.accesskey))
    .map((c) => {
      const durSec =
        typeof c.duration === 'number' && c.duration > 0
          ? c.duration > 1000
            ? c.duration / 1000
            : c.duration
          : 0;
      const evalRes = scoreClientLyricCandidate(
        cleanTitle,
        cleanArtist,
        c.song || cleanTitle,
        c.singer || cleanArtist,
        durSec,
        expectedDuration
      );
      return { cand: c, durSec, ...evalRes };
    })
    .filter((item) => item.ok)
    .sort(
      (a, b) =>
        Number(b.inPrimaryTier) - Number(a.inPrimaryTier) ||
        b.score - a.score ||
        a.durDiff - b.durDiff
    );

  for (const item of ranked.slice(0, 2)) {
    const id = encodeURIComponent(String(item.cand.id));
    const accesskey = encodeURIComponent(String(item.cand.accesskey));

    // Try real syllable-level KRC first
    const krcDl = await httpGetJsonClient<{ content?: string }>(
      `https://lyrics.kugou.com/download?ver=1&client=pc&id=${id}&accesskey=${accesskey}&fmt=krc`,
      3800,
      kugouHeaders
    );
    if (krcDl?.content) {
      const decodedKrc = await decodeKrcBase64Client(krcDl.content);
      if (decodedKrc) {
        const krcLines = filterMandarinLyricLines(parseKrcLyrics(decodedKrc), rawTitle, rawArtist);
        if (krcLines.length > 0 && krcLines.some((l) => Boolean(l.words && l.words.length > 0))) {
          const timeline = buildServerWordTimeline(krcLines, item.durSec || expectedDuration);
          const sourceDur = item.durSec > 20 ? Math.round(item.durSec) : undefined;
          return sanitizeLyricsResultForLanguage(
            {
              syncedLines: timeline.syncedLines,
              plainLyrics: timeline.syncedLines.map((l) => l.text).join('\n'),
              trackName: item.cand.song || cleanTitle,
              artistName: item.cand.singer || cleanArtist,
              ...(sourceDur ? { matchedDuration: sourceDur, sourceDurationSec: sourceDur } : {}),
              syncType: timeline.hasEnhancedWords ? 'krc' : 'line_sync',
              timingSource: timeline.hasEnhancedWords ? 'word_sync' : 'line_sync_weighted',
              provider: 'kugou',
              fetchedAt: Date.now(),
              wordTimeline: timeline.wordTimeline,
              wordLevelSource: timeline.hasEnhancedWords ? 'krc' : 'line_sync_weighted',
            },
            rawTitle,
            rawArtist
          );
        }
      }
    }

    // Fallback to KuGou LRC download if KRC deflate unavailable or empty
    const lrcDl = await httpGetJsonClient<{ content?: string }>(
      `https://lyrics.kugou.com/download?ver=1&client=pc&id=${id}&accesskey=${accesskey}&fmt=lrc`,
      3600,
      kugouHeaders
    );
    if (lrcDl?.content) {
      const decodedLrc = decodeUtf8Base64Client(lrcDl.content);
      if (decodedLrc) {
        const lrcLines = filterMandarinLyricLines(parseLrcLyrics(decodedLrc), rawTitle, rawArtist);
        if (lrcLines.length > 0) {
          const timeline = buildServerWordTimeline(lrcLines, item.durSec || expectedDuration);
          const sourceDur = item.durSec > 20 ? Math.round(item.durSec) : undefined;
          return sanitizeLyricsResultForLanguage(
            {
              syncedLines: timeline.syncedLines,
              plainLyrics: timeline.syncedLines.map((l) => l.text).join('\n'),
              trackName: item.cand.song || cleanTitle,
              artistName: item.cand.singer || cleanArtist,
              ...(sourceDur ? { matchedDuration: sourceDur, sourceDurationSec: sourceDur } : {}),
              syncType: timeline.hasEnhancedWords ? 'enhanced_lrc' : 'line_sync',
              timingSource: timeline.hasEnhancedWords ? 'word_sync' : 'line_sync_weighted',
              provider: 'kugou',
              fetchedAt: Date.now(),
              wordTimeline: timeline.wordTimeline,
              wordLevelSource: timeline.hasEnhancedWords ? 'enhanced_lrc' : 'line_sync_weighted',
            },
            rawTitle,
            rawArtist
          );
        }
      }
    }
  }

  return null;
}

async function fetchLrclibClient(
  rawTitle: string,
  rawArtist: string,
  cleanTitle: string,
  cleanArtist: string,
  expectedDuration?: number
): Promise<LyricsResult | null> {
  const hasExpectedDuration =
    typeof expectedDuration === 'number' && Number.isFinite(expectedDuration) && expectedDuration > 20;

  // Step 1: LRCLIB Exact (/api/get)
  const getUrl =
    cleanTitle && cleanArtist
      ? `https://lrclib.net/api/get?artist_name=${encodeURIComponent(
          cleanArtist
        )}&track_name=${encodeURIComponent(cleanTitle)}${
          hasExpectedDuration ? `&duration=${Math.round(expectedDuration as number)}` : ''
        }`
      : '';

  const lrclibHeaders: Record<string, string> = {};

  let fallbackExact: LyricsResult | null = null;
  const exactRes = getUrl
    ? await httpGetJsonClient<LrclibRecord>(getUrl, 4000, lrclibHeaders)
    : null;
  if (exactRes && isStrictLyricRecordMatch(exactRes, rawTitle || cleanTitle, rawArtist || cleanArtist, expectedDuration, 6)) {
    const parsedExact = toLyricsResult(exactRes, rawTitle, rawArtist);
    if (parsedExact) {
      const timeline = buildServerWordTimeline(
        parsedExact.syncedLines,
        parsedExact.matchedDuration || expectedDuration
      );
      const status: 'synced' | 'plain' | 'none' =
        timeline.syncedLines.length > 0
          ? 'synced'
          : parsedExact.plainLyrics
          ? 'plain'
          : 'none';
      const syncType: LyricsSyncType = timeline.hasEnhancedWords
        ? 'enhanced_lrc'
        : timeline.syncedLines.length > 0
        ? 'line_sync'
        : parsedExact.plainLyrics
        ? 'plain'
        : 'none';
      const exactResult = sanitizeLyricsResultForLanguage(
        {
          ...parsedExact,
          status,
          syncedLines: timeline.syncedLines,
          wordTimeline: timeline.wordTimeline,
          wordLevelSource: timeline.hasEnhancedWords
            ? 'enhanced_lrc'
            : timeline.syncedLines.length > 0
            ? 'line_sync_weighted'
            : 'none',
          syncType,
          timingSource: timeline.hasEnhancedWords
            ? 'word_sync'
            : timeline.syncedLines.length > 0
            ? 'line_sync_weighted'
            : parsedExact.plainLyrics
            ? 'plain'
            : 'none',
          provider: 'lrclib',
          sourceDurationSec: parsedExact.matchedDuration,
          fetchedAt: Date.now(),
        },
        rawTitle,
        rawArtist
      );
      const exactDurDiff =
        hasExpectedDuration &&
        typeof exactResult.matchedDuration === 'number' &&
        exactResult.matchedDuration > 0
          ? Math.abs(exactResult.matchedDuration - (expectedDuration as number))
          : 0;
      if (exactResult.syncedLines.length > 0 && exactDurDiff <= 3) {
        return exactResult;
      }
      fallbackExact = exactResult;
    }
  }

  // Step 2: LRCLIB Search (/api/search)
  const searchParams = new URLSearchParams({ track_name: cleanTitle });
  if (cleanArtist) searchParams.set('artist_name', cleanArtist);

  const structuredList = await httpGetJsonClient<LrclibRecord[]>(
    `https://lrclib.net/api/search?${searchParams.toString()}`,
    4000,
    lrclibHeaders
  );

  const bestStructured = structuredList
    ? pickBestSearchMatch(structuredList, rawTitle || cleanTitle, rawArtist || cleanArtist, expectedDuration)
    : null;
  const parsedStructured = toLyricsResult(bestStructured, rawTitle, rawArtist);
  if (!parsedStructured) return fallbackExact;

  const timeline = buildServerWordTimeline(
    parsedStructured.syncedLines,
    parsedStructured.matchedDuration || expectedDuration
  );
  const status: 'synced' | 'plain' | 'none' =
    timeline.syncedLines.length > 0
      ? 'synced'
      : parsedStructured.plainLyrics
      ? 'plain'
      : 'none';
  const structSyncType: LyricsSyncType = timeline.hasEnhancedWords
    ? 'enhanced_lrc'
    : timeline.syncedLines.length > 0
    ? 'line_sync'
    : parsedStructured.plainLyrics
    ? 'plain'
    : 'none';
  const structuredResult = sanitizeLyricsResultForLanguage(
    {
      ...parsedStructured,
      status,
      syncedLines: timeline.syncedLines,
      wordTimeline: timeline.wordTimeline,
      wordLevelSource: timeline.hasEnhancedWords
        ? 'enhanced_lrc'
        : timeline.syncedLines.length > 0
        ? 'line_sync_weighted'
        : 'none',
      syncType: structSyncType,
      timingSource: timeline.hasEnhancedWords
        ? 'word_sync'
        : timeline.syncedLines.length > 0
        ? 'line_sync_weighted'
        : parsedStructured.plainLyrics
        ? 'plain'
        : 'none',
      provider: 'lrclib',
      sourceDurationSec: parsedStructured.matchedDuration,
      fetchedAt: Date.now(),
    },
    rawTitle,
    rawArtist
  );

  if (fallbackExact && fallbackExact.syncedLines.length > 0) {
    if (structuredResult.syncedLines.length === 0) {
      return fallbackExact;
    }
    const exactDiff =
      hasExpectedDuration && fallbackExact.matchedDuration
        ? Math.abs(fallbackExact.matchedDuration - (expectedDuration as number))
        : 999;
    const structDiff =
      hasExpectedDuration && structuredResult.matchedDuration
        ? Math.abs(structuredResult.matchedDuration - (expectedDuration as number))
        : 999;
    if (exactDiff <= structDiff) {
      return fallbackExact;
    }
  }
  return structuredResult;
}

function toLyricsResult(
  record: LrclibRecord | null,
  title?: string,
  artist?: string
): LyricsResult | null {
  if (!record) return null;
  const effTitle = title ?? record.trackName;
  const effArtist = artist ?? record.artistName;

  if (record.syncedLyrics && isPoisonedLyricsPayload(record.syncedLyrics, effTitle, effArtist)) {
    return null;
  }
  const rawSyncedLines = record.syncedLyrics
    ? parseLrcLyrics(record.syncedLyrics, record.duration, effTitle, effArtist)
    : [];
  const syncedLines = filterMandarinLyricLines(rawSyncedLines, effTitle, effArtist)
    .map((line) => ({ ...line, text: sanitizeLyricsLine(line.text) }))
    .filter((line) => line.text.length > 0 && !isPoisonedLyricLine(line.text, effTitle, effArtist));

  let plainLyrics = '';
  if (record.plainLyrics && !isPoisonedLyricsPayload(record.plainLyrics, effTitle, effArtist)) {
    const sanitizedPlainRaw = sanitizeLyrics(record.plainLyrics);
    plainLyrics = filterMandarinPlainLyrics(sanitizedPlainRaw, effTitle, effArtist);
  }
  if (syncedLines.length === 0 && !plainLyrics && !record.instrumental) {
    return null;
  }
  const status: 'synced' | 'plain' | 'none' =
    syncedLines.length > 0 ? 'synced' : plainLyrics ? 'plain' : 'none';
  return {
    status,
    syncedLines,
    plainLyrics,
    trackName: record.trackName,
    artistName: record.artistName,
    instrumental: Boolean(record.instrumental),
    ...(typeof record.duration === 'number' && record.duration > 0
      ? { matchedDuration: record.duration, sourceDurationSec: record.duration }
      : {}),
  };
}

function normalizeLyricMatchTokens(raw: string): string[] {
  const cleaned = stripBracketsAndFeat(raw)
    .toLowerCase()
    .replace(/[^a-z0-9\u00c0-\u024f\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return [];
  const words = cleaned.split(' ').filter(Boolean);
  const meaningful = words.filter((w) => w.length >= 2);
  return meaningful.length > 0 ? meaningful : words;
}

function normalizeLyricPlain(raw: string): string {
  return stripBracketsAndFeat(raw)
    .toLowerCase()
    .replace(/[^a-z0-9\u00c0-\u024f\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeArtists(raw: string): string[] {
  return (raw || '')
    .split(/,|&|\/|\bfeat\.?\b|\bft\.?\b|\bx\b/i)
    .map((part) => normalizeLyricPlain(part))
    .filter((part) => part.length >= 2);
}

function artistsMatchWithSwappedCollabs(queryArtist: string, candidateArtist: string): boolean {
  const qNorm = normalizeLyricPlain(queryArtist);
  const rNorm = normalizeLyricPlain(candidateArtist);
  if (!qNorm || !rNorm) return false;
  if (
    rNorm === qNorm ||
    rNorm.includes(qNorm) ||
    (qNorm.includes(rNorm) && rNorm.length >= 2)
  ) {
    return true;
  }
  const qParts = tokenizeArtists(queryArtist);
  const rParts = tokenizeArtists(candidateArtist);
  if (qParts.length > 0 && rParts.length > 0) {
    const anyPartMatch = qParts.some((qp) =>
      rParts.some(
        (rp) =>
          rp === qp ||
          (rp.length >= 3 && qp.includes(rp)) ||
          (qp.length >= 3 && rp.includes(qp))
      )
    );
    if (anyPartMatch) return true;
  }
  const artistKeywords = normalizeLyricMatchTokens(queryArtist);
  return artistKeywords.length > 0 && artistKeywords.every((kw) => rNorm.includes(kw));
}

export function isStrictLyricRecordMatch(
  record: LrclibRecord | null | undefined,
  cleanTitle: string,
  cleanArtist: string,
  expectedDuration?: number,
  maxDurationDeltaSec = 6
): boolean {
  if (!record) return false;
  if (!record.syncedLyrics && !record.plainLyrics && !record.instrumental) return false;
  if (
    hasUnrequestedLyricVariant(
      `${cleanTitle} ${cleanArtist}`,
      `${record.trackName || ''} ${record.artistName || ''}`
    )
  ) {
    return false;
  }

  const rTitle = normalizeLyricPlain(record.trackName || '');
  const qTitle = normalizeLyricPlain(cleanTitle || '');
  if (!rTitle || !qTitle) return false;

  const titleKeywords = normalizeLyricMatchTokens(cleanTitle);
  const titleMatch =
    rTitle === qTitle ||
    rTitle.includes(qTitle) ||
    (qTitle.includes(rTitle) && rTitle.length >= 3) ||
    (titleKeywords.length > 0 && titleKeywords.every((kw) => rTitle.includes(kw)));
  if (!titleMatch) return false;

  const qArtist = normalizeLyricPlain(cleanArtist || '');
  const rArtist = normalizeLyricPlain(record.artistName || '');
  // Require BOTH title and primaryArtist match — never match by title alone.
  if (!qArtist || !rArtist) return false;
  if (!artistsMatchWithSwappedCollabs(cleanArtist, record.artistName || '')) {
    return false;
  }

  const hasExpectedDuration =
    typeof expectedDuration === 'number' && Number.isFinite(expectedDuration) && expectedDuration > 20;
  if (hasExpectedDuration && typeof record.duration === 'number' && record.duration > 0) {
    if (Math.abs(record.duration - (expectedDuration as number)) > maxDurationDeltaSec) {
      return false;
    }
  }

  return true;
}

export function pickBestSearchMatch(
  records: LrclibRecord[],
  cleanTitle: string,
  cleanArtist: string,
  expectedDuration?: number
): LrclibRecord | null {
  if (!Array.isArray(records) || records.length === 0) return null;
  const titleLower = normalizeLyricPlain(cleanTitle);
  const artistLower = normalizeLyricPlain(cleanArtist);
  const hasExpectedDuration =
    typeof expectedDuration === 'number' && Number.isFinite(expectedDuration) && expectedDuration > 20;

  const scored = records
    .filter((r) => isStrictLyricRecordMatch(r, cleanTitle, cleanArtist, expectedDuration, 6))
    .filter((r) => Boolean(r.syncedLyrics || r.plainLyrics))
    .filter((r) => {
      if (r.syncedLyrics && isPoisonedLyricsPayload(r.syncedLyrics, cleanTitle, cleanArtist)) {
        return false;
      }
      if (!r.syncedLyrics && r.plainLyrics && isPoisonedLyricsPayload(r.plainLyrics, cleanTitle, cleanArtist)) {
        return false;
      }
      return true;
    })
    .map((r) => {
      const rTitle = normalizeLyricPlain(r.trackName || '');
      const rArtist = normalizeLyricPlain(r.artistName || '');

      const parsedSynced = r.syncedLyrics
        ? parseLrcLyrics(r.syncedLyrics, r.duration, cleanTitle, cleanArtist)
        : [];
      const parsedSyncedCount = parsedSynced.length;
      const hasValidSynced = parsedSyncedCount > 0;
      const claimedDur =
        hasExpectedDuration
          ? (expectedDuration as number)
          : typeof r.duration === 'number' && r.duration > 0
          ? r.duration
          : 0;
      if (parsedSyncedCount >= 3 && claimedDur > 90) {
        const lastLyricSec = parsedSynced[parsedSyncedCount - 1].time;
        if (claimedDur - lastLyricSec > 60 && lastLyricSec / claimedDur < 0.78) {
          return null;
        }
      }
      const hasAngleWordTags = /<\d{1,2}:\d{2}(?:[.:]\d{1,3})?>/.test(r.syncedLyrics || '');
      const isEnhanced = hasValidSynced && hasAngleWordTags;

      let durationDiff = Number.POSITIVE_INFINITY;
      let score = 0;
      if (hasExpectedDuration && typeof r.duration === 'number' && r.duration > 0) {
        durationDiff = Math.abs(r.duration - (expectedDuration as number));
        const durScore = computeLyricDurationScore(durationDiff);
        if (!Number.isFinite(durScore)) {
          return null;
        }
        score += durScore;
      }

      if (isEnhanced) {
        score += 20;
      } else if (hasValidSynced) {
        score += 15;
      } else if (r.plainLyrics) {
        score += 2;
      }

      if (rTitle === titleLower) score += 10;
      else if (rTitle.includes(titleLower) || titleLower.includes(rTitle)) score += 5;
      if (artistLower && (rArtist.includes(artistLower) || artistLower.includes(rArtist))) {
        score += 8;
      }

      return {
        record: r,
        score,
        durationDiff,
        syncedLineCount: parsedSyncedCount,
        hasValidSynced,
        isEnhanced,
        withinPrimary: !hasExpectedDuration || durationDiff <= 6,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  if (scored.length === 0) return null;

  const syncedPool = scored.filter((item) => item.hasValidSynced);
  const activePool = syncedPool.length > 0 ? syncedPool : scored;

  // Closest duration match wins first, then score, then line count.
  activePool.sort((a, b) => {
    if (hasExpectedDuration && Number.isFinite(a.durationDiff) && Number.isFinite(b.durationDiff)) {
      const diffDelta = a.durationDiff - b.durationDiff;
      if (Math.abs(diffDelta) > 0.5) return diffDelta;
    }
    if (Math.abs(b.score - a.score) > 0.5) return b.score - a.score;
    return b.syncedLineCount - a.syncedLineCount;
  });

  return activePool[0]?.record || null;
}

const inFlightLyricsRequests = new Map<string, Promise<LyricsResult>>();

export function shiftLyricsByIntroSkip(
  result: LyricsResult,
  skipIntroSec?: number
): LyricsResult {
  const offset =
    typeof skipIntroSec === 'number' && Number.isFinite(skipIntroSec) && skipIntroSec > 0.25 && skipIntroSec <= 45
      ? skipIntroSec
      : 0;
  if (offset <= 0 || !result) return result;
  return {
    ...result,
    syncedLines: Array.isArray(result.syncedLines)
      ? result.syncedLines.map((line) => ({
          ...line,
          time: Number((line.time + offset).toFixed(3)),
          ...(Array.isArray(line.words)
            ? {
                words: line.words.map((w) => ({
                  ...w,
                  startTime: Number((w.startTime + offset).toFixed(3)),
                  endTime: Number((w.endTime + offset).toFixed(3)),
                  ...(Array.isArray(w.syllables)
                    ? {
                        syllables: w.syllables.map((s) => ({
                          ...s,
                          startTime: Number((s.startTime + offset).toFixed(3)),
                          endTime: Number((s.endTime + offset).toFixed(3)),
                        })),
                      }
                    : {}),
                })),
              }
            : {}),
        }))
      : [],
    ...(Array.isArray(result.wordTimeline)
      ? {
          wordTimeline: result.wordTimeline.map((entry) => ({
            ...entry,
            start: Number((entry.start + offset).toFixed(3)),
            end: Number((entry.end + offset).toFixed(3)),
          })),
        }
      : {}),
  };
}

export function alignLyricsToAudioDuration(
  result: LyricsResult,
  _actualAudioDurationSec?: number
): LyricsResult {
  return result;
}

export async function fetchTrackLyrics(
  title: string,
  artist: string,
  signal?: AbortSignal,
  expectedDuration?: number,
  skipIntroSec?: number,
  options?: {
    trackId?: string;
    forceRefresh?: boolean;
    skipDurationCheckForSpeed?: boolean;
  }
): Promise<LyricsResult> {
  const analysis = analyzeTrackTitleForLyrics(title);
  const cleanTitle = analysis.coreTitle;
  const cleanArtist = extractPrimaryArtist(artist) || artist.trim();
  const effectiveExpectedDuration =
    options?.skipDurationCheckForSpeed || analysis.isSpedOrSlowed ? undefined : expectedDuration;
  const cacheKey = getLyricsCacheKey(title, artist, options?.trackId, expectedDuration);
  const hasExpectedDuration =
    typeof effectiveExpectedDuration === 'number' &&
    Number.isFinite(effectiveExpectedDuration) &&
    effectiveExpectedDuration > 20;

  const applyAlignmentAndIntro = (res: LyricsResult): LyricsResult => {
    const aligned = hasExpectedDuration
      ? alignLyricsToAudioDuration(res, effectiveExpectedDuration)
      : res;
    return skipIntroSec && skipIntroSec > 0.25
      ? shiftLyricsByIntroSkip(aligned, skipIntroSec)
      : aligned;
  };

  if (!options?.forceRefresh) {
    const cachedEntry = readPersistentLyricsCache(cacheKey);
    if (cachedEntry) {
      if (cachedEntry.isNegative) {
        return cachedEntry.result;
      }
      const cached = cachedEntry.result;
      if (
        !hasExpectedDuration ||
        !cached.matchedDuration ||
        Math.abs(cached.matchedDuration - (effectiveExpectedDuration as number)) <= 6
      ) {
        const sanitizedCached = sanitizeLyricsResultForLanguage(cached, title, artist);
        const poisoned =
          sanitizedCached.syncedLines.some((l) => isPoisonedLyricLine(l.text, title, artist)) ||
          (sanitizedCached.plainLyrics
            ? isPoisonedLyricsPayload(sanitizedCached.plainLyrics, title, artist)
            : false);
        if (!poisoned) {
          const status: 'synced' | 'plain' | 'none' =
            sanitizedCached.syncedLines.length > 0
              ? 'synced'
              : sanitizedCached.plainLyrics
              ? 'plain'
              : 'none';
          return applyAlignmentAndIntro({ ...sanitizedCached, status });
        }
      }
    }
  }

  if (signal?.aborted || isAppIdlePaused()) {
    return {
      status: 'none',
      syncedLines: [],
      plainLyrics: '',
      wordTimeline: [],
      wordLevelSource: 'none',
      syncType: 'none',
      timingSource: 'none',
    };
  }

  const requestKey = options?.forceRefresh ? `${cacheKey}::refresh` : cacheKey;
  let inFlight = inFlightLyricsRequests.get(requestKey);
  if (!inFlight) {
    inFlight = fetchTrackLyricsInternal(
      title,
      artist,
      cleanTitle,
      cleanArtist,
      cacheKey,
      effectiveExpectedDuration,
      signal
    )
      .catch(
        (): LyricsResult => ({
          status: 'none',
          syncedLines: [],
          plainLyrics: '',
          wordTimeline: [],
          wordLevelSource: 'none',
          syncType: 'none',
          timingSource: 'none',
        })
      )
      .finally(() => {
        if (inFlightLyricsRequests.get(requestKey) === inFlight) {
          inFlightLyricsRequests.delete(requestKey);
        }
      });
    inFlightLyricsRequests.set(requestKey, inFlight);
  }

  if (!signal) {
    return applyAlignmentAndIntro(await inFlight);
  }

  const rawResult = await new Promise<LyricsResult>((resolve) => {
    let settled = false;
    const onAbort = () => {
      if (settled) return;
      settled = true;
      resolve({
        status: 'none',
        syncedLines: [],
        plainLyrics: '',
        wordTimeline: [],
        wordLevelSource: 'none',
        syncType: 'none',
        timingSource: 'none',
      });
    };
    signal.addEventListener('abort', onAbort, { once: true });
    inFlight.then(
      (res) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', onAbort);
        resolve(res);
      },
      () => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', onAbort);
        resolve({
          status: 'none',
          syncedLines: [],
          plainLyrics: '',
          wordTimeline: [],
          wordLevelSource: 'none',
          syncType: 'none',
          timingSource: 'none',
        });
      }
    );
  });
  return applyAlignmentAndIntro(rawResult);
}

function hasWordLevelTimestamps(res: LyricsResult | null | undefined): boolean {
  if (!res || !Array.isArray(res.syncedLines) || res.syncedLines.length === 0) return false;
  return (
    res.wordLevelSource === 'krc' ||
    res.wordLevelSource === 'yrc' ||
    res.wordLevelSource === 'enhanced_lrc' ||
    res.syncedLines.some((l) => Array.isArray(l.words) && l.words.length > 0)
  );
}

export function rankLyricsResult(
  res: LyricsResult | null | undefined,
  expectedDuration?: number
): number {
  if (!res) return -1;
  const hasSynced = Array.isArray(res.syncedLines) && res.syncedLines.length > 0;
  const hasWordLevel = hasWordLevelTimestamps(res);

  if (!hasSynced && !res.plainLyrics && !res.instrumental) {
    return -1;
  }

  let score = 0;
  if (
    typeof expectedDuration === 'number' &&
    expectedDuration > 20 &&
    typeof res.matchedDuration === 'number' &&
    res.matchedDuration > 20
  ) {
    const diff = Math.abs(res.matchedDuration - expectedDuration);
    const durScore = computeLyricDurationScore(diff);
    if (!Number.isFinite(durScore)) {
      return -1;
    }
    score += durScore;
  }

  if (hasWordLevel) {
    score += 30;
    if (res.wordLevelSource === 'krc' || res.wordLevelSource === 'ttml') score += 3;
    else if (res.wordLevelSource === 'yrc') score += 2;
    else if (res.wordLevelSource === 'enhanced_lrc') score += 1;
  } else if (hasSynced) {
    score += 15;
  } else if (res.plainLyrics) {
    score += 2;
  } else if (res.instrumental) {
    score += 1;
  }

  return score;
}

async function fetchLyricsOvhPlainFallback(
  rawTitle: string,
  rawArtist: string,
  cleanTitle: string,
  cleanArtist: string
): Promise<LyricsResult | null> {
  if (!cleanTitle || !cleanArtist) return null;
  const url = `https://api.lyrics.ovh/v1/${encodeURIComponent(cleanArtist)}/${encodeURIComponent(
    cleanTitle
  )}`;
  const data = await httpGetJsonClient<{ lyrics?: string }>(url, 3800);
  const rawPlain = data?.lyrics ? sanitizeLyrics(data.lyrics) : '';
  const plainLyrics = filterMandarinPlainLyrics(rawPlain, rawTitle, rawArtist);
  if (!plainLyrics) return null;
  return {
    syncedLines: [],
    plainLyrics,
    trackName: cleanTitle,
    artistName: cleanArtist,
    syncType: 'plain',
    timingSource: 'plain',
    provider: 'lyrics.ovh',
    wordLevelSource: 'none',
    wordTimeline: [],
    fetchedAt: Date.now(),
  };
}

async function fetchServerLyricsSync(
  title: string,
  artist: string,
  expectedDuration?: number,
  signal?: AbortSignal
): Promise<LyricsResult | null> {
  if (typeof window === 'undefined' || signal?.aborted || isAppIdlePaused()) return null;
  const controller = new AbortController();
  const unregisterBg = registerBackgroundAbortController(controller);
  const timer = setTimeout(() => controller.abort(), 8500);
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const res = await fetch('/api/lyrics-sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title,
        artist,
        duration:
          typeof expectedDuration === 'number' &&
          Number.isFinite(expectedDuration) &&
          expectedDuration > 20
            ? Math.round(expectedDuration)
            : 0,
      }),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      syncedLines?: SyncedLyricLine[];
      wordTimeline?: WordTimelineItem[];
      plainLyrics?: string;
      trackName?: string;
      artistName?: string;
      matchedDuration?: number;
      instrumental?: boolean;
      wordLevelSource?: LyricsWordSource;
    };
    const syncedLines = Array.isArray(data?.syncedLines) ? data.syncedLines : [];
    const plainLyrics = typeof data?.plainLyrics === 'string' ? data.plainLyrics : '';
    const instrumental = Boolean(data?.instrumental);
    if (syncedLines.length === 0 && !plainLyrics && !instrumental) return null;

    const rawSource = data?.wordLevelSource || 'none';
    const hasExactWords =
      rawSource === 'krc' ||
      rawSource === 'yrc' ||
      rawSource === 'ttml' ||
      rawSource === 'enhanced_lrc' ||
      syncedLines.some((l) => Array.isArray(l.words) && l.words.length > 0);
    const syncType: LyricsSyncType =
      rawSource === 'krc' || rawSource === 'yrc' || rawSource === 'ttml' || rawSource === 'enhanced_lrc'
        ? rawSource
        : syncedLines.length > 0
        ? 'line_sync'
        : plainLyrics
        ? 'plain'
        : 'none';
    const status: 'synced' | 'plain' | 'none' =
      syncedLines.length > 0 ? 'synced' : plainLyrics ? 'plain' : 'none';
    const matchedDur =
      typeof data?.matchedDuration === 'number' && data.matchedDuration > 20
        ? data.matchedDuration
        : undefined;
    const provider: LyricsResult['provider'] =
      rawSource === 'krc' ? 'kugou' : rawSource === 'yrc' ? 'netease' : 'lrclib';

    return sanitizeLyricsResultForLanguage(
      {
        status,
        syncedLines,
        wordTimeline: Array.isArray(data?.wordTimeline) ? data.wordTimeline : [],
        plainLyrics,
        trackName: data?.trackName || title,
        artistName: data?.artistName || artist,
        ...(matchedDur ? { matchedDuration: matchedDur, sourceDurationSec: matchedDur } : {}),
        instrumental,
        wordLevelSource: hasExactWords
          ? rawSource
          : syncedLines.length > 0
          ? 'line_sync_weighted'
          : 'none',
        syncType,
        timingSource: hasExactWords
          ? 'word_sync'
          : syncedLines.length > 0
          ? 'line_sync_weighted'
          : plainLyrics
          ? 'plain'
          : 'none',
        provider,
        fetchedAt: Date.now(),
      },
      title,
      artist
    );
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    unregisterBg();
    signal?.removeEventListener('abort', onAbort);
  }
}

async function fetchTrackLyricsInternal(
  title: string,
  artist: string,
  cleanTitle: string,
  cleanArtist: string,
  cacheKey: string,
  expectedDuration?: number,
  signal?: AbortSignal
): Promise<LyricsResult> {
  const emptyResult = (): LyricsResult => ({
    status: 'none',
    syncedLines: [],
    plainLyrics: '',
    wordTimeline: [],
    wordLevelSource: 'none',
    syncType: 'none',
    timingSource: 'none',
    provider: 'lrclib',
    fetchedAt: Date.now(),
  });

  if (signal?.aborted || isAppIdlePaused()) {
    return emptyResult();
  }

  const isNative =
    typeof Capacitor !== 'undefined' && Boolean(Capacitor.isNativePlatform?.());

  try {
    let bestResult: LyricsResult | null = null;

    if (!isNative) {
      // Primary on Web: server /api/lyrics-sync (parallel KuGou hash KRC + NetEase cloudsearch YRC + LRCLIB verification)
      const serverRes = await fetchServerLyricsSync(title, artist, expectedDuration, signal);
      if (serverRes && (serverRes.syncedLines.length > 0 || serverRes.plainLyrics || serverRes.instrumental)) {
        bestResult = serverRes;
      }
    } else {
      // Primary on Native Android: CapacitorHttp bypasses CORS, race KuGou KRC + NetEase YRC + LRCLIB
      const [kgSettled, neSettled, lrcSettled] = await Promise.allSettled([
        fetchKuGouKaraokeClient(title, artist, cleanTitle, cleanArtist, expectedDuration),
        fetchNetEaseYrcClient(title, artist, cleanTitle, cleanArtist, expectedDuration),
        fetchLrclibClient(title, artist, cleanTitle, cleanArtist, expectedDuration),
      ]);
      const candidates = [
        kgSettled.status === 'fulfilled' ? kgSettled.value : null,
        neSettled.status === 'fulfilled' ? neSettled.value : null,
        lrcSettled.status === 'fulfilled' ? lrcSettled.value : null,
      ].filter((c): c is LyricsResult => Boolean(c));
      let bestScore = -1;
      for (const cand of candidates) {
        const sc = rankLyricsResult(cand, expectedDuration);
        if (sc > bestScore) {
          bestScore = sc;
          bestResult = cand;
        }
      }
    }

    // Fallback to direct LRCLIB if primary server endpoint returned nothing or failed
    if (!bestResult && !isNative) {
      bestResult = await fetchLrclibClient(
        title,
        artist,
        cleanTitle,
        cleanArtist,
        expectedDuration
      );
    }

    if (bestResult) {
      const hasSynced =
        Array.isArray(bestResult.syncedLines) && bestResult.syncedLines.length > 0;
      const hasPlain = Boolean(bestResult.plainLyrics && bestResult.plainLyrics.trim());

      if (hasSynced || bestResult.instrumental) {
        const finalized: LyricsResult = {
          ...bestResult,
          status: hasSynced ? 'synced' : 'none',
          provider: bestResult.provider || 'lrclib',
          timingSource: hasWordLevelTimestamps(bestResult)
            ? 'word_sync'
            : hasSynced
            ? 'line_sync_weighted'
            : 'none',
          sourceDurationSec: bestResult.sourceDurationSec ?? bestResult.matchedDuration,
          fetchedAt: bestResult.fetchedAt ?? Date.now(),
        };
        writePersistentLyricsCache(cacheKey, finalized);
        return finalized;
      }

      if (hasPlain) {
        const plainRes: LyricsResult = {
          ...bestResult,
          status: 'plain',
          provider: bestResult.provider || 'lrclib',
          syncType: 'plain',
          timingSource: 'plain',
          wordLevelSource: 'none',
          fetchedAt: Date.now(),
        };
        writePersistentLyricsCache(cacheKey, plainRes);
        return plainRes;
      }
    }
  } catch {
    // never throw on lyrics miss or network failure
  }

  const empty = emptyResult();
  if (!signal?.aborted && !isAppIdlePaused()) {
    writePersistentLyricsCache(cacheKey, empty);
  }
  return empty;
}

async function translateSingleLineViaGtxOrMyMemory(
  line: string,
  signal?: AbortSignal
): Promise<{ translated: string; sourceLang: string }> {
  const clean = line.trim();
  if (!clean) return { translated: '', sourceLang: '' };

  const gtxUrl = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=id&dt=t&q=${encodeURIComponent(
    clean
  )}`;
  const gtx = await fetchJsonWithTimeout<unknown[]>(gtxUrl, 4500, signal);
  if (Array.isArray(gtx) && Array.isArray(gtx[0])) {
    const text = (gtx[0] as unknown[][])
      .map((seg) => (typeof seg?.[0] === 'string' ? seg[0] : ''))
      .join('')
      .trim();
    const srcLang = typeof gtx[2] === 'string' ? gtx[2] : '';
    if (text) return { translated: text, sourceLang: srcLang };
  }

  const mmUrl = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(
    clean
  )}&langpair=en|id`;
  const mm = await fetchJsonWithTimeout<{ responseData?: { translatedText?: string } }>(
    mmUrl,
    4500,
    signal
  );
  const mmText = mm?.responseData?.translatedText?.trim() || '';
  return { translated: mmText, sourceLang: '' };
}

export async function translateLyricsToIndonesian(
  title: string,
  artist: string,
  sourceLines: string[],
  signal?: AbortSignal
): Promise<LyricsTranslationResult> {
  const cacheKey = getLyricsCacheKey(title, artist);
  const cached = loadStoredTranslation(cacheKey);
  if (cached && cached.lines.length === sourceLines.length) {
    return cached;
  }

  if (sourceLines.length === 0) {
    return { sourceLang: '', lines: [] };
  }

  const translatedLines = new Array<string>(sourceLines.length).fill('');
  let detectedLang = '';

  const nonEmptyIndices = sourceLines
    .map((txt, idx) => ({ txt: txt.trim(), idx }))
    .filter((entry) => Boolean(entry.txt) && !/^\[.*\]$/.test(entry.txt));

  const CHUNK_SIZE = 14;
  for (let start = 0; start < nonEmptyIndices.length; start += CHUNK_SIZE) {
    if (signal?.aborted) break;
    const chunk = nonEmptyIndices.slice(start, start + CHUNK_SIZE);
    const joinedQuery = chunk.map((c) => c.txt).join('\n§\n');
    const gtxUrl = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=id&dt=t&q=${encodeURIComponent(
      joinedQuery
    )}`;

    const gtx = await fetchJsonWithTimeout<unknown[]>(gtxUrl, 5500, signal);
    if (Array.isArray(gtx) && Array.isArray(gtx[0])) {
      if (!detectedLang && typeof gtx[2] === 'string') {
        detectedLang = gtx[2];
      }
      const joinedTranslated = (gtx[0] as unknown[][])
        .map((seg) => (typeof seg?.[0] === 'string' ? seg[0] : ''))
        .join('');
      const parts = joinedTranslated.split(/\s*§\s*/);
      if (parts.length === chunk.length) {
        chunk.forEach((item, pos) => {
          const t = (parts[pos] || '').trim();
          if (t && t.toLowerCase() !== item.txt.toLowerCase()) {
            translatedLines[item.idx] = t;
          }
        });
        continue;
      }
    }

    // Individual fallback if batch delimiter split mismatched or GTX throttled
    await Promise.all(
      chunk.map(async (item) => {
        if (signal?.aborted) return;
        const single = await translateSingleLineViaGtxOrMyMemory(item.txt, signal);
        if (!detectedLang && single.sourceLang) detectedLang = single.sourceLang;
        if (single.translated && single.translated.toLowerCase() !== item.txt.toLowerCase()) {
          translatedLines[item.idx] = single.translated;
        }
      })
    );
  }

  const result: LyricsTranslationResult = {
    sourceLang: detectedLang,
    lines: translatedLines,
  };
  if (!signal?.aborted && translatedLines.some(Boolean)) {
    persistTranslation(cacheKey, result);
  }
  return result;
}

export interface WordTimingSlot {
  tokenIndex: number;
  text: string;
  syllables: number;
  vocalWeight: number;
  pauseAfterSec: number;
  isAcceleratedTail?: boolean;
  startFrac: number;
  endFrac: number;
  vocalRatio?: number;
  exactStartTime?: number;
  exactEndTime?: number;
  exactSyllables?: EnhancedSyllableTiming[];
}

export interface LineWordTimingMeta {
  tokens: string[];
  words: WordTimingSlot[];
  totalSyllables: number;
  hasEnhancedTimestamps: boolean;
}

export interface ResolvedWordSchedule {
  startSec: number;
  endSec: number;
  hasExactTimestamp: boolean;
}

const UNSTRESSED_FUNCTION_WORDS = new Set([
  'di',
  'ke',
  'se',
  'yg',
  'yang',
  'dan',
  'ku',
  'mu',
  'the',
  'a',
  'an',
  'to',
  'of',
  'in',
  'on',
  'is',
  'it',
  'at',
  'by',
  'or',
  'as',
]);

const JP_SMALL_KANA_RE = /[ゃゅょぁぃぅぇぉャュョァィゥェォ]/;
const JP_KANA_RE = /[\u3040-\u30ff]/;
const JP_MORA_EXT_RE = /[ーっッんン]/;
const HANGUL_SYLLABLE_RE = /[\uac00-\ud7a3]/;
const CJK_IDEOGRAPH_RE = /[\u3400-\u9fff]/;

export function countPhoneticSyllables(word: string): {
  syllables: number;
  hasElongation: boolean;
  isFunctionWord: boolean;
  punctKind: 'none' | 'internal' | 'phrase_end' | 'strong_end';
} {
  const raw = (word || '').trim();
  const hasStrongEnd = /(?:[?!]+|…|\.{3,})["')\]]*$/.test(raw);
  const hasPhraseEnd = !hasStrongEnd && /[.]["')\]]*$/.test(raw);
  const hasInternalPunct = !hasStrongEnd && !hasPhraseEnd && /[,;:—–]["')\]]*$/.test(raw);
  const punctKind = hasStrongEnd
    ? 'strong_end'
    : hasPhraseEnd
    ? 'phrase_end'
    : hasInternalPunct
    ? 'internal'
    : 'none';

  const strippedLower = raw
    .toLowerCase()
    .replace(/^[^a-z0-9\u00c0-\u024f\u3040-\u30ff\u3400-\u9fff\uac00-\ud7a3]+|[^a-z0-9\u00c0-\u024f\u3040-\u30ff\u3400-\u9fff\uac00-\ud7a3]+$/g, '');

  const isFunctionWord = UNSTRESSED_FUNCTION_WORDS.has(strippedLower);
  const hasElongation = /([aeiouy\u00c0-\u024f])\1{1,}|ー{1,}/i.test(strippedLower);

  let scriptUnits = 0;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (HANGUL_SYLLABLE_RE.test(ch)) {
      scriptUnits += 1;
    } else if (CJK_IDEOGRAPH_RE.test(ch)) {
      scriptUnits += 1;
    } else if (JP_MORA_EXT_RE.test(ch)) {
      scriptUnits += 1;
    } else if (JP_KANA_RE.test(ch)) {
      if (!JP_SMALL_KANA_RE.test(ch)) {
        scriptUnits += 1;
      }
    }
  }

  const latinParts = raw
    .replace(/[^a-zA-Z\u00c0-\u024f'-]/g, ' ')
    .split(/[\s'-]+/)
    .filter(Boolean);

  let latinSyllables = 0;
  for (const part of latinParts) {
    const w = part.toLowerCase();
    // Preserve Indonesian diphthongs (ai, au, oi, ei) and common English vowel pairs as single nuclei
    const normalizedVowels = w.replace(/(?:ai|au|oi|ei|ea|ee|oo|ou|oa|ue|ui|ie)/gi, 'a');
    const groups = normalizedVowels.match(/[aeiouy\u00c0-\u024f]+/gi);
    let count = groups ? groups.length : 0;
    // English silent trailing 'e' (only when word has another syllable and isn't -le like "table")
    if (
      count > 1 &&
      w.length >= 4 &&
      w.endsWith('e') &&
      !/[^aeiouy]le$/.test(w) &&
      !/[aeiouy]e$/.test(w) &&
      !/[aeiouy][^aeiouy]{2}e$/.test(w)
    ) {
      count -= 1;
    }
    latinSyllables += Math.max(w.length > 0 ? 1 : 0, count);
  }

  const total = Math.max(1, scriptUnits + latinSyllables);
  return { syllables: total, hasElongation, isFunctionWord, punctKind };
}

export function computeWeightedWordTimings(
  lineText: string,
  lineStartMs: number,
  nextLineStartMs?: number
): { words: LyricWord[]; lineEndMs: number; isInstrumentalBreak: boolean } {
  const safeStartMs = Math.max(0, Math.round(Number.isFinite(lineStartMs) ? lineStartMs : 0));
  const rawWords = (lineText || '').trim().split(/\s+/).filter(Boolean);
  if (rawWords.length === 0) {
    return { words: [], lineEndMs: safeStartMs + 400, isInstrumentalBreak: false };
  }

  const metaList = rawWords.map((w, idx) => {
    const p = countPhoneticSyllables(w);
    const isLast = idx === rawWords.length - 1;
    let weight = p.syllables;
    if (p.hasElongation) weight *= 1.52;
    if (p.isFunctionWord && !isLast) weight *= 0.74;
    if (p.punctKind === 'internal' && !isLast) weight *= 1.25;
    if (isLast) {
      weight *= p.punctKind === 'strong_end' ? 1.55 : 1.4;
    }
    const microGapMs = !isLast && p.punctKind === 'internal' ? 130 : 0;
    return {
      text: w,
      syllables: p.syllables,
      weight: Math.max(0.45, weight),
      microGapMs,
    };
  });

  const totalSyllables = metaList.reduce((acc, m) => acc + m.syllables, 0);
  const totalMicroGapsMs = metaList.reduce((acc, m) => acc + m.microGapMs, 0);
  const estimatedSingMs = Math.max(
    650,
    Math.min(7200, Math.round(totalSyllables * 270 + rawWords.length * 105 + totalMicroGapsMs))
  );

  const hasNext =
    typeof nextLineStartMs === 'number' &&
    Number.isFinite(nextLineStartMs) &&
    nextLineStartMs > safeStartMs;
  const gapToNextLineMs = hasNext ? (nextLineStartMs as number) - safeStartMs : estimatedSingMs + 300;
  const breathGapMs = hasNext ? Math.min(110, Math.max(60, Math.round(gapToNextLineMs * 0.03))) : 0;
  const instrumentalCap = Math.max(4500, Math.round(estimatedSingMs * 1.45));
  const isInstrumentalBreak = hasNext && gapToNextLineMs - estimatedSingMs >= 5000;

  let lineEndMs: number;
  if (hasNext && gapToNextLineMs > instrumentalCap) {
    lineEndMs = safeStartMs + estimatedSingMs;
  } else if (hasNext) {
    lineEndMs = Math.max(safeStartMs + 280, (nextLineStartMs as number) - breathGapMs);
  } else {
    lineEndMs = safeStartMs + estimatedSingMs;
  }

  // Last word gets extra hold boost when line ends before a long pause (>= 2.2s)
  const silenceAfterMs = hasNext ? Math.max(0, (nextLineStartMs as number) - lineEndMs) : 0;
  if (silenceAfterMs >= 2200 && metaList.length > 0) {
    metaList[metaList.length - 1].weight *= 1.12;
  }

  const totalSpanMs = Math.max(250, lineEndMs - safeStartMs);
  const usableGapsMs = Math.min(totalMicroGapsMs, Math.round(totalSpanMs * 0.25));
  const gapScale = totalMicroGapsMs > 0 ? usableGapsMs / totalMicroGapsMs : 0;
  const singSpanMs = Math.max(220, totalSpanMs - usableGapsMs);
  const totalWeight = metaList.reduce((acc, m) => acc + m.weight, 0) || metaList.length;

  const words: LyricWord[] = [];
  let cursorMs = safeStartMs;
  for (let i = 0; i < metaList.length; i++) {
    const m = metaList[i];
    const isLast = i === metaList.length - 1;
    const rawDur = (m.weight / totalWeight) * singSpanMs;
    const durMs = isLast
      ? Math.max(60, lineEndMs - cursorMs)
      : Math.max(55, Math.round(rawDur));
    const startMs = Math.round(cursorMs);
    const endMs = isLast
      ? Math.max(startMs + 55, Math.round(lineEndMs))
      : Math.min(Math.round(lineEndMs) - (metaList.length - 1 - i) * 40, startMs + durMs);
    const safeEndMs = Math.max(startMs + 40, endMs);
    const finalDur = safeEndMs - startMs;
    words.push({
      text: m.text,
      startMs,
      endMs: safeEndMs,
      durationMs: finalDur,
      isHeld: finalDur >= 650,
    });
    cursorMs = safeEndMs + Math.round(m.microGapMs * gapScale);
  }

  return { words, lineEndMs: Math.round(lineEndMs), isInstrumentalBreak };
}

function countSyllableVowelGroups(word: string): { syllables: number; pauseFrac: number } {
  const p = countPhoneticSyllables(word);
  const pauseFrac =
    p.punctKind === 'strong_end'
      ? 0.42
      : p.punctKind === 'phrase_end'
      ? 0.3
      : p.punctKind === 'internal'
      ? 0.22
      : 0;
  return { syllables: p.syllables, pauseFrac };
}

export function buildLineWordTimings(
  text: string,
  enhancedWords?: EnhancedWordTimestamp[],
  lineStartSec?: number,
  nextLineStartSec?: number
): LineWordTimingMeta {
  if (enhancedWords && enhancedWords.length > 0) {
    const tokens: string[] = [];
    const words: WordTimingSlot[] = [];

    const lineStart = enhancedWords[0].startTime;
    const lineEnd = Math.max(
      lineStart + 0.2,
      enhancedWords[enhancedWords.length - 1].endTime
    );
    const totalSpan = Math.max(0.2, lineEnd - lineStart);

    enhancedWords.forEach((ew, idx) => {
      if (idx > 0) tokens.push(' ');
      const tokenIndex = tokens.length;
      tokens.push(ew.text);
      words.push({
        tokenIndex,
        text: ew.text,
        syllables: ew.syllables?.length || 1,
        vocalWeight: 1,
        pauseAfterSec: 0,
        startFrac: Math.max(0, Math.min(1, (ew.startTime - lineStart) / totalSpan)),
        endFrac: Math.max(0, Math.min(1, (ew.endTime - lineStart) / totalSpan)),
        vocalRatio: 1,
        exactStartTime: ew.startTime,
        exactEndTime: ew.endTime,
        ...(ew.syllables ? { exactSyllables: ew.syllables } : {}),
      });
    });

    return {
      tokens,
      words,
      totalSyllables: words.reduce((acc, w) => acc + w.syllables, 0),
      hasEnhancedTimestamps: true,
    };
  }

  const trimmed = (text || '').trim();
  if (!trimmed) {
    return {
      tokens: [],
      words: [],
      totalSyllables: 0,
      hasEnhancedTimestamps: false,
    };
  }

  const rawTokens = trimmed.split(/(\s+)/).filter((t) => t.length > 0);
  const nonEmptyTokenIndices: number[] = [];
  rawTokens.forEach((tok, tokenIndex) => {
    if (tok.trim().length > 0) nonEmptyTokenIndices.push(tokenIndex);
  });
  if (nonEmptyTokenIndices.length === 0) {
    return {
      tokens: [trimmed],
      words: [],
      totalSyllables: 0,
      hasEnhancedTimestamps: false,
    };
  }

  const baseStartSec =
    typeof lineStartSec === 'number' && Number.isFinite(lineStartSec)
      ? Math.max(0, lineStartSec)
      : 0;
  const nextStartMs =
    typeof nextLineStartSec === 'number' &&
    Number.isFinite(nextLineStartSec) &&
    nextLineStartSec > baseStartSec
      ? Math.round(nextLineStartSec * 1000)
      : undefined;

  const weighted = computeWeightedWordTimings(
    nonEmptyTokenIndices.map((idx) => rawTokens[idx]).join(' '),
    Math.round(baseStartSec * 1000),
    nextStartMs
  );

  const lineSpanMs = Math.max(200, weighted.lineEndMs - Math.round(baseStartSec * 1000));
  let totalSyllables = 0;

  const words: WordTimingSlot[] = weighted.words.map((lw, i) => {
    const tokenIndex = nonEmptyTokenIndices[i] ?? i;
    const syl = countPhoneticSyllables(lw.text).syllables;
    totalSyllables += syl;
    const startSec = lw.startMs / 1000;
    const endSec = lw.endMs / 1000;
    const nextStartSec =
      i + 1 < weighted.words.length ? weighted.words[i + 1].startMs / 1000 : endSec;
    return {
      tokenIndex,
      text: lw.text,
      syllables: syl,
      vocalWeight: Math.max(0.2, lw.durationMs / 1000),
      pauseAfterSec: Math.max(0, Number((nextStartSec - endSec).toFixed(3))),
      startFrac: Math.max(0, Math.min(1, (lw.startMs - Math.round(baseStartSec * 1000)) / lineSpanMs)),
      endFrac: Math.max(0, Math.min(1, (lw.endMs - Math.round(baseStartSec * 1000)) / lineSpanMs)),
      vocalRatio: 1,
      exactStartTime: Number(startSec.toFixed(3)),
      exactEndTime: Number(endSec.toFixed(3)),
    };
  });

  return {
    tokens: rawTokens,
    words,
    totalSyllables,
    hasEnhancedTimestamps: false,
  };
}

export function resolveLineWordSchedules(
  meta: LineWordTimingMeta,
  lineStartTime: number,
  singDuration: number
): ResolvedWordSchedule[] {
  const words = meta.words;
  if (words.length === 0) return [];

  if (meta.hasEnhancedTimestamps) {
    return words.map((w) => {
      const startSec =
        typeof w.exactStartTime === 'number' ? w.exactStartTime : lineStartTime;
      const endSec =
        typeof w.exactEndTime === 'number'
          ? Math.max(startSec + 0.04, w.exactEndTime)
          : startSec + 0.25;
      return { startSec, endSec, hasExactTimestamp: true };
    });
  }

  const safeDur = Math.max(0.25, singDuration);
  return words.map((w) => {
    const startSec =
      typeof w.exactStartTime === 'number'
        ? w.exactStartTime
        : lineStartTime + w.startFrac * safeDur;
    const endSec =
      typeof w.exactEndTime === 'number'
        ? Math.max(startSec + 0.04, w.exactEndTime)
        : Math.max(startSec + 0.04, lineStartTime + w.endFrac * safeDur);
    return { startSec, endSec, hasExactTimestamp: false };
  });
}

export interface VocalTimelineOptions {
  hasLiveVocalData?: boolean;
  isVocalActive?: boolean;
  isVocalSustaining?: boolean;
  vocalEnergy?: number;
  sustainThreshold?: number;
  vocalOnsetLocked?: boolean;
  inInterlude?: boolean;
}

export function computeDurationDeltaOffset(
  _audioDuration?: number,
  _lrcMatchedDuration?: number
): number {
  return 0;
}

export function computeExactEnhancedWordProgress(
  wInfo: WordTimingSlot,
  liveTime: number
): number {
  if (
    typeof wInfo.exactStartTime !== 'number' ||
    typeof wInfo.exactEndTime !== 'number'
  ) {
    return 0;
  }
  if (liveTime <= wInfo.exactStartTime) return 0;
  if (liveTime >= wInfo.exactEndTime) return 1;

  if (wInfo.exactSyllables && wInfo.exactSyllables.length > 0) {
    for (const syl of wInfo.exactSyllables) {
      if (liveTime <= syl.startTime) {
        return syl.charStartRatio;
      }
      if (liveTime < syl.endTime) {
        const sylSpan = Math.max(0.04, syl.endTime - syl.startTime);
        const localFrac = Math.max(0, Math.min(1, (liveTime - syl.startTime) / sylSpan));
        return syl.charStartRatio + localFrac * (syl.charEndRatio - syl.charStartRatio);
      }
    }
    return 1;
  }

  const spanSec = Math.max(0.04, wInfo.exactEndTime - wInfo.exactStartTime);
  const raw = (liveTime - wInfo.exactStartTime) / spanSec;
  if (!Number.isFinite(raw)) return 0;
  return Math.max(0, Math.min(1, raw));
}

export function computePrecisionWordProgress(
  wInfo: WordTimingSlot,
  _lineProgress: number,
  liveTime: number,
  _smoothedVocalEnergy: number,
  isBreak: boolean,
  _vocalHoldInitialWord = false,
  _isFirstWordInLine = false
): number {
  if (isBreak) return 1;
  if (
    typeof wInfo.exactStartTime !== 'number' ||
    typeof wInfo.exactEndTime !== 'number'
  ) {
    return 0;
  }
  return Math.max(0, Math.min(1, computeExactEnhancedWordProgress(wInfo, liveTime)));
}

export interface LyricsTimelineState {
  mode: 'intro_break' | 'line' | 'interlude_break';
  activeIndex: number;
  breakAfterIndex: number;
  lineProgress: number;
  breakProgress: number;
  singDuration: number;
  naturalLineEnd: number;
  nextLineStartTime: number | null;
}

export function evaluateLyricsTimeline(
  lines: SyncedLyricLine[],
  effectiveTime: number,
  totalDuration?: number,
  vocalOptions?: VocalTimelineOptions
): LyricsTimelineState {
  if (!lines || lines.length === 0) {
    return {
      mode: 'line',
      activeIndex: -1,
      breakAfterIndex: -1,
      lineProgress: 0,
      breakProgress: 0,
      singDuration: 0,
      naturalLineEnd: 0,
      nextLineStartTime: null,
    };
  }

  const normalizedLines = normalizeSyncedLyricLines(lines, totalDuration);
  if (normalizedLines.length === 0) {
    return {
      mode: 'line',
      activeIndex: -1,
      breakAfterIndex: -1,
      lineProgress: 0,
      breakProgress: 0,
      singDuration: 0,
      naturalLineEnd: 0,
      nextLineStartTime: null,
    };
  }

  const time = Number.isFinite(effectiveTime) ? Math.max(0, effectiveTime) : 0;
  const lookahead = time + 0.12;

  if (normalizedLines[0].time > 4 && lookahead < normalizedLines[0].time) {
    return {
      mode: 'intro_break',
      activeIndex: -1,
      breakAfterIndex: -1,
      lineProgress: 0,
      breakProgress: Math.max(0, Math.min(1, time / normalizedLines[0].time)),
      singDuration: 0,
      naturalLineEnd: normalizedLines[0].time,
      nextLineStartTime: normalizedLines[0].time,
    };
  }

  let resolvedIdx = -1;
  for (let i = normalizedLines.length - 1; i >= 0; i--) {
    if (normalizedLines[i].time <= lookahead) {
      resolvedIdx = i;
      break;
    }
  }
  if (resolvedIdx < 0) resolvedIdx = 0;

  const activeLine = normalizedLines[resolvedIdx];
  const nextLine = normalizedLines[resolvedIdx + 1];
  const { words, hasEnhancedTimestamps } = buildLineWordTimings(
    activeLine.text,
    activeLine.words
  );

  let lastExactWordEnd = activeLine.time + 3.5;
  if (hasEnhancedTimestamps && words.length > 0) {
    const lastExactEnd = words[words.length - 1].exactEndTime;
    if (typeof lastExactEnd === 'number' && lastExactEnd > activeLine.time) {
      lastExactWordEnd = lastExactEnd;
    }
  }

  const naturalLineEnd = nextLine
    ? Math.max(activeLine.time + 0.35, nextLine.time - 0.1)
    : totalDuration && totalDuration > activeLine.time
    ? Math.max(activeLine.time + 3.5, Math.min(totalDuration, activeLine.time + 12))
    : Math.max(activeLine.time + 4.0, lastExactWordEnd);

  const singDuration = Math.max(0.35, naturalLineEnd - activeLine.time);

  if (nextLine) {
    const rawGap = Math.max(0.35, nextLine.time - activeLine.time);
    const wordEndAnchor = hasEnhancedTimestamps
      ? Math.min(naturalLineEnd, lastExactWordEnd)
      : Math.min(naturalLineEnd, activeLine.time + 3.5);
    const silenceAfterWordEnd = nextLine.time - wordEndAnchor;
    const hasInstrumentalInterlude = rawGap > 4 || silenceAfterWordEnd > 4;

    const interludeBoundaryTime = hasEnhancedTimestamps
      ? Math.min(naturalLineEnd, lastExactWordEnd + 0.35)
      : Math.min(naturalLineEnd, activeLine.time + 4.8);

    if (
      hasInstrumentalInterlude &&
      time >= interludeBoundaryTime &&
      lookahead < nextLine.time
    ) {
      const prevIdx = resolvedIdx;
      const prevLine = normalizedLines[prevIdx];
      const breakLen = Math.max(0.5, nextLine.time - interludeBoundaryTime);
      return {
        mode: 'interlude_break',
        activeIndex: prevIdx,
        breakAfterIndex: prevIdx,
        lineProgress: 1,
        breakProgress: Math.max(0, Math.min(1, (time - prevLine.time) / Math.max(0.8, breakLen))),
        singDuration,
        naturalLineEnd,
        nextLineStartTime: nextLine.time,
      };
    }
  }

  const lineProgress = Math.max(0, Math.min(1, (time - activeLine.time) / Math.max(0.25, singDuration)));
  return {
    mode: 'line',
    activeIndex: resolvedIdx,
    breakAfterIndex: -1,
    lineProgress,
    breakProgress: 0,
    singDuration,
    naturalLineEnd,
    nextLineStartTime: nextLine ? nextLine.time : null,
  };
}

export interface LyricBoundaryTimes {
  firstLyricTime?: number;
  lastLyricTime?: number;
}

export function extractLyricBoundaryTimes(
  lyrics: LyricsResult | null | undefined
): LyricBoundaryTimes {
  if (!lyrics || !Array.isArray(lyrics.syncedLines) || lyrics.syncedLines.length === 0) {
    return {};
  }
  const firstLine = lyrics.syncedLines[0];
  const lastLine = lyrics.syncedLines[lyrics.syncedLines.length - 1];
  const firstLyricTime =
    typeof firstLine?.time === 'number' && Number.isFinite(firstLine.time)
      ? firstLine.time
      : undefined;

  let lastLyricTime: number | undefined;
  if (lastLine && typeof lastLine.time === 'number' && Number.isFinite(lastLine.time)) {
    const lastWordEnd =
      lastLine.words && lastLine.words.length > 0
        ? lastLine.words[lastLine.words.length - 1].endTime
        : undefined;
    lastLyricTime =
      typeof lastWordEnd === 'number' && Number.isFinite(lastWordEnd)
        ? Math.max(lastLine.time, lastWordEnd)
        : lastLine.time;
  }

  return { firstLyricTime, lastLyricTime };
}

export function computeSmartIntroTarget(
  firstLyricTime?: number,
  trackDuration?: number
): number | null {
  if (typeof firstLyricTime !== 'number' || !Number.isFinite(firstLyricTime)) {
    return null;
  }
  if (firstLyricTime <= 6) {
    return null;
  }
  const target = Math.max(0, firstLyricTime - 2.0);
  if (
    typeof trackDuration === 'number' &&
    Number.isFinite(trackDuration) &&
    trackDuration > 20 &&
    target >= trackDuration - 8
  ) {
    return null;
  }
  return target;
}

const INDONESIAN_STOPWORDS = new Set([
  'yang', 'dan', 'di', 'dari', 'ini', 'itu', 'untuk', 'dengan', 'tidak', 'aku', 'kamu', 'dia', 'kita', 'mereka',
  'ada', 'ke', 'pada', 'adalah', 'sebagai', 'oleh', 'karena', 'bisa', 'tak', 'ku', 'mu', 'nya', 'cinta', 'hati',
  'hidup', 'mati', 'satu', 'semua', 'sudah', 'belum', 'ingin', 'mau', 'saja', 'juga', 'kalau', 'bila', 'saat',
  'ketika', 'seperti', 'tersebut', 'lagi', 'tapi', 'namun', 'hanya', 'pun', 'terlalu', 'selalu', 'pernah', 'selamanya',
  'rindu', 'sayang', 'senyum', 'malam', 'pagi', 'hari', 'bulan', 'bintang', 'bumi', 'langit', 'air', 'api', 'angin'
]);

export function isIndonesianLyricsOrTrack(
  lines: string[] | SyncedLyricLine[],
  title?: string,
  artist?: string,
  detectedSourceLang?: string
): boolean {
  if (detectedSourceLang === 'id' || detectedSourceLang === 'ms') return true;
  const combinedMeta = `${title || ''} ${artist || ''}`.toLowerCase();
  if (/\b(indonesia|indo|dangdut|koplo|melayu)\b/i.test(combinedMeta)) return true;

  const textTokens: string[] = [];
  const lineArray = Array.isArray(lines) ? lines : [];
  for (const item of lineArray) {
    const rawText = typeof item === 'string' ? item : item.text;
    if (!rawText) continue;
    const words = rawText.toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(w => w.length >= 2);
    for (const w of words) {
      textTokens.push(w);
    }
  }

  if (textTokens.length === 0) return false;
  let indoMatches = 0;
  for (const t of textTokens) {
    if (INDONESIAN_STOPWORDS.has(t)) {
      indoMatches++;
    }
  }
  const ratio = indoMatches / textTokens.length;
  return (indoMatches >= 3 && ratio >= 0.12) || indoMatches >= 5;
}

export function detectChorusTimestampSec(
  lines: SyncedLyricLine[],
  durationSec?: number
): number {
  const validDur =
    typeof durationSec === 'number' && Number.isFinite(durationSec) && durationSec > 30
      ? durationSec
      : lines.length > 0
      ? Math.max(120, lines[lines.length - 1].time + 20)
      : 210;
  const fallbackChorus = Math.max(
    12,
    Math.min(Math.round(validDur * 0.32), Math.max(12, Math.round(validDur - 20)))
  );
  if (!Array.isArray(lines) || lines.length < 4) {
    return fallbackChorus;
  }

  const normalizeHookLine = (text: string): string =>
    text
      .toLowerCase()
      .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
      .replace(/[^a-z0-9\u00c0-\u024f\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const occurrences = new Map<string, number[]>();
  for (const line of lines) {
    const norm = normalizeHookLine(line.text);
    if (norm.length < 8) continue;
    const list = occurrences.get(norm);
    if (list) {
      list.push(line.time);
    } else {
      occurrences.set(norm, [line.time]);
    }
  }

  const minWindow = Math.max(15, validDur * 0.16);
  const maxWindow = validDur * 0.68;

  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].time;
    if (t < minWindow || t > maxWindow) continue;
    const norm = normalizeHookLine(lines[i].text);
    const times = occurrences.get(norm);
    if (!times || times.length < 2) continue;
    const hasLaterRepeat = times.some((otherTime) => otherTime - t >= 18);
    if (!hasLaterRepeat) continue;

    // Step backward up to 2 lines if the chorus block started cleanly just above
    let blockStartIdx = i;
    if (i > 0 && t - lines[i - 1].time <= 6.5) {
      const prevNorm = normalizeHookLine(lines[i - 1].text);
      const prevTimes = occurrences.get(prevNorm);
      if (prevTimes && prevTimes.some((ot) => ot - lines[i - 1].time >= 18) && lines[i - 1].time >= minWindow) {
        blockStartIdx = i - 1;
      }
    }
    return Math.max(10, Number(lines[blockStartIdx].time.toFixed(1)));
  }

  return fallbackChorus;
}

export function parseLyricsfileYamlWordSync(yaml: string): SyncedLyricLine[] {
  if (!yaml || typeof yaml !== 'string') return [];
  const rawLines = yaml.split(/\r?\n/);
  const result: SyncedLyricLine[] = [];
  let curLineText = '';
  let curLineTime: number | null = null;
  let curWords: EnhancedWordTimestamp[] = [];
  let pendingWordText = '';
  let pendingWordStart: number | null = null;
  let pendingWordEnd: number | null = null;

  const flushPendingWord = () => {
    if (pendingWordText && pendingWordStart !== null) {
      const start = Math.max(0, pendingWordStart);
      const end =
        pendingWordEnd !== null && pendingWordEnd > start
          ? pendingWordEnd
          : Number((start + 0.28).toFixed(3));
      curWords.push({
        text: pendingWordText,
        startTime: Number(start.toFixed(3)),
        endTime: Number(end.toFixed(3)),
      });
    }
    pendingWordText = '';
    pendingWordStart = null;
    pendingWordEnd = null;
  };

  const flushLine = () => {
    flushPendingWord();
    const text = curLineText.trim() || curWords.map((w) => w.text).join(' ').trim();
    if (!text) {
      curLineText = '';
      curLineTime = null;
      curWords = [];
      return;
    }
    const lineTime =
      curLineTime !== null
        ? curLineTime
        : curWords.length > 0
        ? curWords[0].startTime
        : 0;
    result.push({
      time: Number(Math.max(0, lineTime).toFixed(3)),
      text,
      ...(curWords.length > 0 ? { words: curWords } : {}),
    });
    curLineText = '';
    curLineTime = null;
    curWords = [];
  };

  const parseTimeSec = (raw: string, forceMs = false): number | null => {
    const clean = raw.trim().replace(/^["']|["']$/g, '');
    const mmss = clean.match(/^(\d{1,2}):(\d{2}(?:\.\d{1,3})?)$/);
    if (mmss) return Number(mmss[1]) * 60 + Number(mmss[2]);
    const isMsSuffix = /ms$/i.test(clean);
    const num = Number(clean.replace(/(?:ms|s)$/i, ''));
    if (!Number.isFinite(num)) return null;
    if (forceMs || isMsSuffix) return num / 1000;
    return num;
  };

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    if (/^-\s*text\s*:|^-\s*line\s*:/i.test(trimmed)) {
      if (curLineText || curWords.length > 0) flushLine();
      curLineText = trimmed.replace(/^-\s*(?:text|line)\s*:\s*/i, '').replace(/^["']|["']$/g, '');
      continue;
    }
    const lineTimeMatch = trimmed.match(/^(?:time|start|startSec|startMs)\s*:\s*(.+)$/i);
    if (lineTimeMatch && curWords.length === 0 && !pendingWordText) {
      const parsed = parseTimeSec(lineTimeMatch[1], /^startMs/i.test(trimmed));
      if (parsed !== null) {
        curLineTime = parsed;
      }
      continue;
    }
    const wordStartMatch = trimmed.match(/^-\s*word\s*:\s*(.+)$/i);
    if (wordStartMatch) {
      flushPendingWord();
      pendingWordText = wordStartMatch[1].trim().replace(/^["']|["']$/g, '');
      continue;
    }
    if (pendingWordText) {
      const wsMatch = trimmed.match(/^(?:start|startTime|startSec|startMs)\s*:\s*(.+)$/i);
      if (wsMatch) {
        const parsed = parseTimeSec(wsMatch[1], /^startMs/i.test(trimmed));
        if (parsed !== null) {
          pendingWordStart = parsed;
        }
        continue;
      }
      const weMatch = trimmed.match(/^(?:end|endTime|endSec|endMs)\s*:\s*(.+)$/i);
      if (weMatch) {
        const parsed = parseTimeSec(weMatch[1], /^endMs/i.test(trimmed));
        if (parsed !== null) {
          pendingWordEnd = parsed;
        }
      }
    }
  }
  if (curLineText || curWords.length > 0) flushLine();
  return normalizeSyncedLyricLines(result);
}

function estimateWordSyllableWeight(word: string, isLast = false): number {
  const p = countPhoneticSyllables(word);
  let w = p.syllables;
  if (p.hasElongation) w *= 1.52;
  if (p.isFunctionWord && !isLast) w *= 0.74;
  if (p.punctKind === 'internal' && !isLast) w *= 1.25;
  if (isLast) w *= p.punctKind === 'strong_end' ? 1.55 : 1.4;
  return Math.max(0.45, w);
}

export function computeWeightedWordProgress(
  words: string[],
  wordIndex: number,
  effectiveTimeSec: number,
  lineStartSec: number,
  lineEndSec: number
): number {
  if (!Array.isArray(words) || words.length === 0 || wordIndex < 0 || wordIndex >= words.length) {
    return 0;
  }
  const weighted = computeWeightedWordTimings(
    words.join(' '),
    Math.round(lineStartSec * 1000),
    Math.round(Math.max(lineStartSec + 0.3, lineEndSec) * 1000)
  );
  const slot = weighted.words[wordIndex];
  if (!slot) {
    const weights = words.map((w, i) => estimateWordSyllableWeight(w, i === words.length - 1));
    const total = weights.reduce((a, b) => a + b, 0) || words.length;
    let before = 0;
    for (let i = 0; i < wordIndex; i++) before += weights[i];
    const span = Math.max(0.3, lineEndSec - lineStartSec);
    const start = lineStartSec + (before / total) * span;
    const dur = Math.max(0.06, (weights[wordIndex] / total) * span);
    return Math.max(0, Math.min(1, (effectiveTimeSec - start) / dur));
  }
  const nowMs = effectiveTimeSec * 1000;
  if (nowMs <= slot.startMs) return 0;
  if (nowMs >= slot.endMs) return 1;
  return Math.max(0, Math.min(1, (nowMs - slot.startMs) / Math.max(40, slot.durationMs)));
}


