import express from 'express';
import { once } from 'events';
import path from 'path';
import { fileURLToPath } from 'url';
import { inflateSync } from 'zlib';
import { parseDurationLabel, upgradeItunesArtwork } from './src/utils/musicHelpers';
import {
  buildStudioStreamSearchQueries,
  HARD_MAX_DURATION_DIFF_SEC,
  isExcludedNonStudioStreamCandidate,
  isStrictVerifiedStreamDuration,
  isWithinStrictDurationTolerance,
  normalizeMatchText,
  scoreStrictTrackMatch,
  selectStudioAudioCandidates,
} from './src/utils/trackMatching';
import {
  buildServerWordTimeline,
  filterMandarinLyricLines,
  filterMandarinPlainLyrics,
  isStrictLyricRecordMatch,
  parseKrcLyrics,
  parseLrcLyrics,
  parseYrcLyrics,
  pickBestSearchMatch,
  type LrclibRecord,
  type LyricsWordSource,
  type SyncedLyricLine,
  type WordTimelineItem,
} from './src/services/lyricsService';
import {
  cleanViralTitleAndArtist,
  isReleaseWithinDays,
  normalizeViralConsensusKey,
  scoreAndRankViralCandidates,
  VIRAL_SPAM_BLOCK_RE,
  type ViralRawCandidate,
} from './src/utils/viralScoring';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = 3000;

const ALLOWED_AUDIO_HOST_SUFFIXES = [
  '.googlevideo.com',
  '.piped.video',
  '.piped.yt',
  '.kavin.rocks',
  '.tokhmi.xyz',
  '.moomoo.me',
  '.private.coffee',
  '.adminforge.de',
  '.fdn.fr',
  '.puffyan.us',
  '.nadeko.net',
  '.nerdvpn.de',
  '.yewtu.be',
  '.perennialte.ch',
  '.chocolatemoo53.com',
  '.tiekoetter.com',
  '.ggpht.com',
  '.googleusercontent.com',
  '.saavncdn.com',
  '.soundcloud.cloud',
  '.sndcdn.com',
  '.bilivideo.com',
  '.bilivideo.cn',
  '.biliapi.net',
  '.mirrorakam.akamaized.net',
  '.audius.co',
  '.kugou.com',
  '.music.126.net',
  '.126.net',
];

function isBilibiliAudioHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return (
    h === 'bilivideo.com' ||
    h.endsWith('.bilivideo.com') ||
    h === 'bilivideo.cn' ||
    h.endsWith('.bilivideo.cn') ||
    h === 'biliapi.net' ||
    h.endsWith('.biliapi.net') ||
    h.endsWith('.mirrorakam.akamaized.net')
  );
}

function getAudioUpstreamHeaders(target: URL, rangeHeader?: string): Record<string, string> {
  const host = target.hostname.toLowerCase();
  const headers: Record<string, string> = {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  };
  if (isBilibiliAudioHost(host)) {
    headers['Referer'] = 'https://www.bilibili.com/';
    headers['Origin'] = 'https://www.bilibili.com';
  } else if (
    host.includes('soundcloud.com') ||
    host.includes('soundcloud.cloud') ||
    host.includes('sndcdn.com')
  ) {
    headers['Referer'] = 'https://soundcloud.com/';
  } else if (host.includes('googlevideo.com')) {
    headers['Referer'] = 'https://www.youtube.com/';
  } else if (host.includes('saavncdn.com')) {
    headers['Referer'] = 'https://www.jiosaavn.com/';
  } else if (host.includes('kugou.com')) {
    headers['Referer'] = 'https://www.kugou.com/';
  } else if (host.includes('126.net') || host.includes('music.163.com')) {
    headers['Referer'] = 'https://music.163.com/';
  }
  if (rangeHeader && rangeHeader.trim()) {
    headers['Range'] = rangeHeader.trim();
  }
  return headers;
}

function isShortPreviewAudioUrl(rawUrl: string): boolean {
  const lower = rawUrl.toLowerCase();
  const isSoundCloudHost =
    lower.includes('soundcloud.com') ||
    lower.includes('soundcloud.cloud') ||
    lower.includes('sndcdn.com');
  const isBlockedSoundCloud =
    isSoundCloudHost &&
    (lower.includes('api-v2.soundcloud.com/media/') ||
      lower.includes('preview-media.sndcdn.com') ||
      lower.includes('cf-preview-media.sndcdn.com') ||
      lower.includes('/preview') ||
      lower.includes('/snip'));
  return (
    isBlockedSoundCloud ||
    lower.includes('itunes.apple.com') ||
    lower.includes('audio-ssl.itunes.apple.com') ||
    lower.includes('dzcdn.net') ||
    lower.includes('cdnt-preview') ||
    lower.includes('cdns-preview')
  );
}

function isAllowedExternalAudioUrl(rawUrl: string): URL | null {
  try {
    if (isShortPreviewAudioUrl(rawUrl)) return null;
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host === '[::1]' ||
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('169.254.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('fe80:') ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      return null;
    }
    const allowed = ALLOWED_AUDIO_HOST_SUFFIXES.some(
      (suffix) => host === suffix.slice(1) || host.endsWith(suffix)
    );
    return allowed ? parsed : null;
  } catch {
    return null;
  }
}

const CJK_SCRIPT_RE = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/;

function hasCjkScript(text: string): boolean {
  return CJK_SCRIPT_RE.test(text);
}

async function probeAudioStreamUrl(
  rawUrl: string,
  timeoutMs = 2200
): Promise<{ ok: boolean; status: number; contentLength: number }> {
  const initialTarget = isAllowedExternalAudioUrl(rawUrl);
  if (!initialTarget) {
    return { ok: false, status: 400, contentLength: 0 };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let currentTarget = initialTarget;
    let res: Response | null = null;
    for (let hop = 0; hop < 4; hop++) {
      const candidateRes = await fetch(currentTarget.toString(), {
        headers: getAudioUpstreamHeaders(currentTarget, 'bytes=0-1023'),
        signal: controller.signal,
        redirect: 'manual',
      });
      if (
        candidateRes.status >= 300 &&
        candidateRes.status < 400 &&
        candidateRes.headers.get('location')
      ) {
        const nextRaw = new URL(
          candidateRes.headers.get('location') as string,
          currentTarget
        ).toString();
        const validatedNext = isAllowedExternalAudioUrl(nextRaw);
        if (!validatedNext) {
          return { ok: false, status: 403, contentLength: 0 };
        }
        currentTarget = validatedNext;
        continue;
      }
      res = candidateRes;
      break;
    }

    if (!res) {
      return { ok: false, status: 502, contentLength: 0 };
    }
    if (!res.ok && res.status !== 206) {
      res.body?.cancel().catch(() => {});
      return { ok: false, status: res.status, contentLength: 0 };
    }

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    const isHlsPlaylist =
      contentType.includes('mpegurl') || currentTarget.pathname.toLowerCase().includes('.m3u8');
    if (
      contentType.includes('text/html') ||
      contentType.includes('application/json') ||
      contentType.includes('application/xml') ||
      (!isHlsPlaylist && contentType.includes('text/plain'))
    ) {
      res.body?.cancel().catch(() => {});
      return { ok: false, status: 502, contentLength: 0 };
    }

    if (isHlsPlaylist) {
      const playlistText = await res.text().catch(() => '');
      if (!playlistText || !playlistText.trimStart().startsWith('#EXTM3U')) {
        return { ok: false, status: 502, contentLength: 0 };
      }
      const extInfMatches = playlistText.matchAll(/#EXTINF:([0-9.]+)/g);
      let totalDurationSec = 0;
      let segCount = 0;
      for (const m of extInfMatches) {
        const d = Number(m[1]);
        if (Number.isFinite(d) && d > 0) {
          totalDurationSec += d;
          segCount += 1;
        }
      }
      if (segCount > 0 && totalDurationSec < 50) {
        return { ok: false, status: 422, contentLength: 0 };
      }
      return {
        ok: true,
        status: res.status,
        contentLength: playlistText.length,
      };
    }

    const lenHeader = Number(res.headers.get('content-length') || '0');
    const contentRange = res.headers.get('content-range') || '';
    const rangeTotalMatch = contentRange.match(/\/(\d+)$/);
    const totalBytes = rangeTotalMatch ? Number(rangeTotalMatch[1]) : lenHeader;

    if (Number.isFinite(lenHeader) && res.headers.has('content-length') && lenHeader <= 0) {
      res.body?.cancel().catch(() => {});
      return { ok: false, status: 502, contentLength: 0 };
    }
    if (Number.isFinite(totalBytes) && totalBytes > 0 && totalBytes < 4096) {
      res.body?.cancel().catch(() => {});
      return { ok: false, status: 502, contentLength: totalBytes };
    }
    // Reject short (~30s) progressive/DASH preview files (< 650 KB when total file size is known)
    if (
      (rangeTotalMatch || res.status === 200) &&
      Number.isFinite(totalBytes) &&
      totalBytes > 0 &&
      totalBytes < 650_000
    ) {
      res.body?.cancel().catch(() => {});
      return { ok: false, status: 422, contentLength: totalBytes };
    }

    // Verify at least 1 non-empty byte arrives so 0-byte stalled streams are rejected
    let firstChunkSize = 0;
    if (res.body) {
      const reader = res.body.getReader();
      try {
        const { done, value } = await reader.read();
        if (!done && value) {
          firstChunkSize = value.byteLength;
        }
      } finally {
        reader.cancel().catch(() => {});
      }
    }

    if (firstChunkSize <= 0) {
      return { ok: false, status: 502, contentLength: 0 };
    }

    return {
      ok: true,
      status: res.status,
      contentLength: Number.isFinite(totalBytes) && totalBytes > 0 ? totalBytes : firstChunkSize,
    };
  } catch {
    return { ok: false, status: 502, contentLength: 0 };
  } finally {
    clearTimeout(timer);
  }
}

const PIPED_INSTANCES = [
  'https://api.piped.private.coffee',
  'https://pipedapi.kavin.rocks',
  'https://pipedapi.adminforge.de',
  'https://api.piped.yt',
  'https://pipedapi.moomoo.me',
];

const INVIDIOUS_INSTANCES = [
  'https://invidious.fdn.fr',
  'https://vid.puffyan.us',
  'https://inv.nadeko.net',
  'https://invidious.nerdvpn.de',
  'https://yewtu.be',
];

const RACE_TIMEOUT_MS = 2500;
const PROXY_PROBE_TIMEOUT_MS = 1000;
const DEAD_PROXY_COOLDOWN_MS = 10 * 60 * 1000;
const SERVER_STREAM_CACHE_TTL_MS = 15 * 60 * 1000;
const deadProxyCooldown = new Map<string, number>();

function getHealthyProxyInstances(list: string[]): string[] {
  const now = Date.now();
  return list.filter((base) => {
    const until = deadProxyCooldown.get(base) || 0;
    if (until > now) return false;
    if (until > 0) deadProxyCooldown.delete(base);
    return true;
  });
}

async function fetchProxyJsonWithCooldown<T>(
  base: string,
  pathWithQuery: string,
  timeoutMs = PROXY_PROBE_TIMEOUT_MS
): Promise<T | null> {
  const data = await fetchJsonWithTimeout<T>(`${base}${pathWithQuery}`, timeoutMs);
  if (data === null) {
    deadProxyCooldown.set(base, Date.now() + DEAD_PROXY_COOLDOWN_MS);
  }
  return data;
}

async function fetchJsonWithTimeout<T>(
  url: string,
  timeoutMs = RACE_TIMEOUT_MS,
  extraHeaders?: Record<string, string>
): Promise<T | null> {
  try {
    const signal =
      typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
        ? AbortSignal.timeout(timeoutMs)
        : (() => {
            const c = new AbortController();
            setTimeout(() => c.abort(), timeoutMs);
            return c.signal;
          })();
    const res = await fetch(url, {
      signal,
      headers: { 'User-Agent': 'Soundway/1.0', ...(extraHeaders || {}) },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

async function postJsonWithTimeout<T>(
  url: string,
  payload: unknown,
  timeoutMs = RACE_TIMEOUT_MS,
  extraHeaders?: Record<string, string>
): Promise<T | null> {
  try {
    const signal =
      typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
        ? AbortSignal.timeout(timeoutMs)
        : (() => {
            const c = new AbortController();
            setTimeout(() => c.abort(), timeoutMs);
            return c.signal;
          })();
    const res = await fetch(url, {
      method: 'POST',
      signal,
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Soundway/1.0',
        ...(extraHeaders || {}),
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

async function fetchPipedFast<T>(endpoint: string): Promise<T | null> {
  try {
    return await Promise.any(
      PIPED_INSTANCES.map(async (base) => {
        const res = await fetchJsonWithTimeout<T>(`${base}${endpoint}`, RACE_TIMEOUT_MS);
        if (!res) throw new Error('Piped unavailable');
        return res;
      })
    );
  } catch {
    return null;
  }
}

interface ParsedPlaylistTrack {
  videoId: string;
  title: string;
  artist: string;
  duration: number;
  thumbnail: string;
}

const playlistTrackCache = new Map<
  string,
  { name: string; items: ParsedPlaylistTrack[]; expiresAt: number }
>();

function extractYoutubePlaylistId(rawUrlOrId: string): string {
  const trimmed = rawUrlOrId.trim();
  const match = trimmed.match(/[?&]list=([a-zA-Z0-9_-]{8,64})/);
  if (match) return match[1];
  if (/^[a-zA-Z0-9_-]{8,64}$/.test(trimmed)) return trimmed;
  return '';
}

function parseYouTubeDurationText(text: string): number {
  const clean = text.replace(/\./g, ':').trim();
  if (!clean) return 0;
  return parseDurationLabel(clean);
}

async function fetchYouTubePlaylistTracksDirect(
  playlistId: string
): Promise<{ name: string; items: ParsedPlaylistTrack[] }> {
  try {
    const signal =
      typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
        ? AbortSignal.timeout(4500)
        : (() => {
            const c = new AbortController();
            setTimeout(() => c.abort(), 4500);
            return c.signal;
          })();
    const res = await fetch(
      `https://www.youtube.com/playlist?list=${encodeURIComponent(playlistId)}`,
      {
        signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7',
        },
      }
    );
    if (!res.ok) return { name: '', items: [] };
    const html = await res.text();
    const marker = 'var ytInitialData = ';
    const startIdx = html.indexOf(marker);
    if (startIdx < 0) return { name: '', items: [] };
    const jsonStart = startIdx + marker.length;
    const endIdx = html.indexOf(';</script>', jsonStart);
    if (endIdx < 0) return { name: '', items: [] };

    const data = JSON.parse(html.slice(jsonStart, endIdx)) as Record<string, unknown>;
    const playlistName =
      ((data as { metadata?: { playlistMetadataRenderer?: { title?: string } } })?.metadata
        ?.playlistMetadataRenderer?.title || '').trim();

    const tabs =
      (
        data as {
          contents?: {
            twoColumnBrowseResultsRenderer?: {
              tabs?: Array<{
                tabRenderer?: {
                  content?: {
                    sectionListRenderer?: {
                      contents?: Array<{
                        itemSectionRenderer?: {
                          contents?: Array<Record<string, unknown>>;
                        };
                      }>;
                    };
                  };
                };
              }>;
            };
          };
        }
      )?.contents?.twoColumnBrowseResultsRenderer?.tabs || [];

    const sectionContents =
      tabs[0]?.tabRenderer?.content?.sectionListRenderer?.contents?.[0]?.itemSectionRenderer
        ?.contents || [];

    const items: ParsedPlaylistTrack[] = [];

    const pushItem = (rawList: Array<Record<string, unknown>>) => {
      for (const entry of rawList) {
        const lockup = entry.lockupViewModel as
          | {
              contentId?: string;
              metadata?: {
                lockupMetadataViewModel?: {
                  title?: { content?: string };
                  metadata?: {
                    contentMetadataViewModel?: {
                      metadataRows?: Array<{
                        metadataParts?: Array<{ text?: { content?: string } }>;
                      }>;
                    };
                  };
                };
              };
              contentImage?: {
                thumbnailViewModel?: {
                  overlays?: Array<{
                    thumbnailBottomOverlayViewModel?: {
                      badges?: Array<{ thumbnailBadgeViewModel?: { text?: string } }>;
                    };
                  }>;
                };
              };
            }
          | undefined;

        if (lockup?.contentId) {
          const title = (lockup.metadata?.lockupMetadataViewModel?.title?.content || '').trim();
          const artist = (
            lockup.metadata?.lockupMetadataViewModel?.metadata?.contentMetadataViewModel
              ?.metadataRows?.[0]?.metadataParts?.[0]?.text?.content || 'YouTube Music'
          ).trim();
          const durText =
            lockup.contentImage?.thumbnailViewModel?.overlays?.[0]
              ?.thumbnailBottomOverlayViewModel?.badges?.[0]?.thumbnailBadgeViewModel?.text || '';
          const duration = parseYouTubeDurationText(durText);
          if (title && /^[a-zA-Z0-9_-]{6,20}$/.test(lockup.contentId)) {
            items.push({
              videoId: lockup.contentId,
              title,
              artist,
              duration,
              thumbnail: `https://i.ytimg.com/vi/${encodeURIComponent(lockup.contentId)}/hqdefault.jpg`,
            });
          }
          continue;
        }

        const pv = entry.playlistVideoRenderer as
          | {
              videoId?: string;
              title?: { runs?: Array<{ text?: string }> };
              shortBylineText?: { runs?: Array<{ text?: string }> };
              lengthSeconds?: string;
              lengthText?: { simpleText?: string };
            }
          | undefined;
        if (pv?.videoId) {
          const title = (pv.title?.runs || []).map((r) => r.text || '').join('').trim();
          const artist = (pv.shortBylineText?.runs || [])
            .map((r) => r.text || '')
            .join('')
            .trim();
          const duration = pv.lengthSeconds
            ? Number(pv.lengthSeconds) || 0
            : parseYouTubeDurationText(pv.lengthText?.simpleText || '');
          if (title) {
            items.push({
              videoId: pv.videoId,
              title,
              artist: artist || 'YouTube Music',
              duration,
              thumbnail: `https://i.ytimg.com/vi/${encodeURIComponent(pv.videoId)}/hqdefault.jpg`,
            });
          }
          continue;
        }

        const pvl = entry.playlistVideoListRenderer as
          | { contents?: Array<Record<string, unknown>> }
          | undefined;
        if (Array.isArray(pvl?.contents)) {
          pushItem(pvl.contents);
        }
      }
    };

    pushItem(sectionContents);
    return { name: playlistName, items: items.slice(0, 35) };
  } catch {
    return { name: '', items: [] };
  }
}

async function fetchInvidiousSearchFast(query: string): Promise<
  Array<{ title?: string; author?: string; videoId?: string; lengthSeconds?: number }>
> {
  try {
    return await Promise.any(
      INVIDIOUS_INSTANCES.map(async (base) => {
        const res = await fetchJsonWithTimeout<
          Array<{ title?: string; author?: string; videoId?: string; lengthSeconds?: number }>
        >(`${base}/api/v1/search?q=${encodeURIComponent(query)}&type=video`, RACE_TIMEOUT_MS);
        if (!Array.isArray(res) || res.length === 0) throw new Error('Invidious unavailable');
        return res;
      })
    );
  } catch {
    return [];
  }
}

interface YouTubeSearchCandidate {
  videoId: string;
  title: string;
  author: string;
  duration: number;
}

let ytWebSearchCooldownUntil = 0;
let ytmSearchCooldownUntil = 0;
let kuGouPlayCooldownUntil = 0;
let gdStudioCooldownUntil = 0;
const YT_COOLDOWN_MS = 10 * 60 * 1000;
const PROVIDER_RATE_LIMIT_COOLDOWN_MS = 2 * 60 * 1000;

function collectInnertubeVideoRenderers(obj: unknown, out: YouTubeSearchCandidate[], seen: Set<string>): void {
  if (!obj || typeof obj !== 'object') return;
  if (Array.isArray(obj)) {
    for (const item of obj) collectInnertubeVideoRenderers(item, out, seen);
    return;
  }
  const rec = obj as Record<string, unknown>;
  const vr = rec.videoRenderer as
    | {
        videoId?: string;
        title?: { runs?: Array<{ text?: string }>; simpleText?: string };
        ownerText?: { runs?: Array<{ text?: string }> };
        longBylineText?: { runs?: Array<{ text?: string }> };
        lengthText?: { simpleText?: string; runs?: Array<{ text?: string }> };
      }
    | undefined;
  if (vr?.videoId && /^[a-zA-Z0-9_-]{11}$/.test(vr.videoId) && !seen.has(vr.videoId)) {
    const title = (
      (vr.title?.runs || []).map((r) => r.text || '').join('') ||
      vr.title?.simpleText ||
      ''
    ).trim();
    const author = (
      (vr.ownerText?.runs || []).map((r) => r.text || '').join('') ||
      (vr.longBylineText?.runs || []).map((r) => r.text || '').join('')
    ).trim();
    const durText =
      vr.lengthText?.simpleText ||
      (vr.lengthText?.runs || []).map((r) => r.text || '').join('');
    const duration = durText ? parseYouTubeDurationText(durText) : 0;
    if (title) {
      seen.add(vr.videoId);
      out.push({ videoId: vr.videoId, title, author, duration });
    }
    return;
  }
  for (const val of Object.values(rec)) {
    collectInnertubeVideoRenderers(val, out, seen);
  }
}

async function verifyYouTubeEmbeddableIds(ids: string[], timeoutMs = 1500): Promise<string[]> {
  const unique = Array.from(
    new Set(ids.filter((id) => /^[a-zA-Z0-9_-]{11}$/.test(id)))
  ).slice(0, 8);
  if (unique.length === 0) return [];
  const checks = await Promise.all(
    unique.map(async (id) => {
      try {
        const res = await fetch(
          `https://www.youtube.com/oembed?url=${encodeURIComponent(
            `https://www.youtube.com/watch?v=${id}`
          )}&format=json`,
          {
            signal:
              typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
                ? AbortSignal.timeout(timeoutMs)
                : undefined,
          }
        );
        return res.ok ? id : '';
      } catch {
        return '';
      }
    })
  );
  return checks.filter(Boolean);
}

async function fetchYouTubeSearchCandidates(query: string): Promise<YouTubeSearchCandidate[]> {
  if (Date.now() < ytWebSearchCooldownUntil) return [];
  // Primary: fast structured YouTube Innertube WEB search (~400-850ms)
  try {
    const res = await fetch('https://www.youtube.com/youtubei/v1/search?prettyPrint=false', {
      method: 'POST',
      signal:
        typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
          ? AbortSignal.timeout(2500)
          : undefined,
      headers: {
        'Content-Type': 'application/json',
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      },
      body: JSON.stringify({
        context: {
          client: { clientName: 'WEB', clientVersion: '2.20250301.00.00', hl: 'en', gl: 'ID' },
        },
        query,
      }),
    });
    if (res.ok) {
      const json = await res.json();
      const out: YouTubeSearchCandidate[] = [];
      collectInnertubeVideoRenderers(json, out, new Set<string>());
      if (out.length > 0) return out.slice(0, 20);
    }
  } catch {
    // fall through to HTML search fallback
  }
  try {
    const signal =
      typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
        ? AbortSignal.timeout(1500)
        : (() => {
            const c = new AbortController();
            setTimeout(() => c.abort(), 1500);
            return c.signal;
          })();
    const res = await fetch(
      `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&hl=en&gl=ID`,
      {
        signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7',
        },
      }
    );
    if (!res.ok) return [];
    const html = await res.text();
    const marker = 'var ytInitialData = ';
    const startIdx = html.indexOf(marker);
    if (startIdx < 0) return [];
    const jsonStart = startIdx + marker.length;
    const endIdx = html.indexOf(';</script>', jsonStart);
    if (endIdx < 0) return [];

    const data = JSON.parse(html.slice(jsonStart, endIdx)) as {
      contents?: {
        twoColumnSearchResultsRenderer?: {
          primaryContents?: {
            sectionListRenderer?: {
              contents?: Array<{
                itemSectionRenderer?: {
                  contents?: Array<{
                    videoRenderer?: {
                      videoId?: string;
                      title?: { runs?: Array<{ text?: string }> };
                      ownerText?: { runs?: Array<{ text?: string }> };
                      longBylineText?: { runs?: Array<{ text?: string }> };
                      lengthText?: { simpleText?: string };
                    };
                  }>;
                };
              }>;
            };
          };
        };
      };
    };

    const sections =
      data?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer
        ?.contents || [];
    const results: YouTubeSearchCandidate[] = [];

    for (const section of sections) {
      const items = section.itemSectionRenderer?.contents || [];
      for (const item of items) {
        const vr = item.videoRenderer;
        if (!vr?.videoId) continue;
        const title = (vr.title?.runs || []).map((r) => r.text || '').join('').trim();
        const author =
          (vr.ownerText?.runs || []).map((r) => r.text || '').join('').trim() ||
          (vr.longBylineText?.runs || []).map((r) => r.text || '').join('').trim();
        const duration = vr.lengthText?.simpleText
          ? parseYouTubeDurationText(vr.lengthText.simpleText)
          : 0;
        if (title) {
          results.push({ videoId: vr.videoId, title, author, duration });
        }
        if (results.length >= 16) break;
      }
      if (results.length >= 16) break;
    }

    return results;
  } catch {
    ytWebSearchCooldownUntil = Date.now() + YT_COOLDOWN_MS;
    return [];
  }
}

const MAX_SERVER_STREAM_CACHE = 200;
const resolvedStreamCache = new Map<
  string,
  { urls: string[]; videoIds: string[]; duration: number; officialDuration?: number; expiresAt: number }
>();
const inFlightStreamResolves = new Map<
  string,
  Promise<{ urls: string[]; videoIds: string[]; duration: number; officialDuration?: number }>
>();

function setServerStreamCache(
  key: string,
  value: { urls: string[]; videoIds: string[]; duration: number; officialDuration?: number; expiresAt: number }
): void {
  if (resolvedStreamCache.has(key)) resolvedStreamCache.delete(key);
  resolvedStreamCache.set(key, value);
  if (resolvedStreamCache.size > MAX_SERVER_STREAM_CACHE) {
    const oldest = resolvedStreamCache.keys().next().value;
    if (oldest !== undefined) resolvedStreamCache.delete(oldest);
  }
}

const MAX_OFFICIAL_DURATION_CACHE = 300;
const officialDurationCache = new Map<string, { duration: number; expiresAt: number }>();

function setOfficialDurationCache(key: string, duration: number): void {
  if (duration <= 20) return;
  if (officialDurationCache.has(key)) officialDurationCache.delete(key);
  officialDurationCache.set(key, {
    duration,
    expiresAt: Date.now() + 6 * 60 * 60 * 1000,
  });
  if (officialDurationCache.size > MAX_OFFICIAL_DURATION_CACHE) {
    const oldest = officialDurationCache.keys().next().value;
    if (oldest !== undefined) officialDurationCache.delete(oldest);
  }
}

function isKaraokeOrCoverSpam(
  title: string,
  artist: string,
  genre = '',
  query = ''
): boolean {
  const qLower = query.toLowerCase();
  if (
    qLower.includes('karaoke') ||
    qLower.includes('instrumental') ||
    qLower.includes('minus one') ||
    qLower.includes('backing')
  ) {
    return false;
  }
  const gLower = genre.trim().toLowerCase();
  if (gLower === 'karaoke') return true;
  const combined = `${title} ${artist}`.toLowerCase();
  return (
    /\b(?:karaoke|no\s*guide\s*melody|guide\s*melody|minus\s*one|originally\s*performed\s*by|made\s*famous\s*by|in\s*the\s*style\s*of|tribute\s*to|backing\s*business|uta-cha-oh|instrumental\s*version)\b/i.test(
      combined
    ) || /[+-]\d+\s*key\b/i.test(combined)
  );
}

async function resolveOfficialStudioDurationServer(
  title: string,
  artist: string,
  durationHint = 0,
  durationVerified = false
): Promise<number> {
  const cleanTitle = title.trim();
  const cleanArtist = artist.trim();
  if (durationVerified && Number.isFinite(durationHint) && durationHint > 45) {
    return Math.round(durationHint);
  }
  if (!cleanTitle) {
    return Number.isFinite(durationHint) && durationHint > 45 ? Math.round(durationHint) : 0;
  }

  const cacheKey = `${cleanTitle.toLowerCase()}::${cleanArtist.toLowerCase()}`;
  const cached = officialDurationCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.duration;
  }

  const term = `${cleanTitle} ${cleanArtist}`.trim();
  const [itunesIdRes, itunesUsRes, deezerRes, kugouRes, lrclibRes] = await Promise.allSettled([
    fetchJsonWithTimeout<{
      results?: Array<{
        trackName?: string;
        artistName?: string;
        trackTimeMillis?: number;
        primaryGenreName?: string;
      }>;
    }>(
      `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&country=ID&media=music&entity=song&limit=6&lang=en_us`,
      2200
    ),
    fetchJsonWithTimeout<{
      results?: Array<{
        trackName?: string;
        artistName?: string;
        trackTimeMillis?: number;
        primaryGenreName?: string;
      }>;
    }>(
      `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&country=US&media=music&entity=song&limit=6&lang=en_us`,
      2200
    ),
    fetchJsonWithTimeout<{
      data?: Array<{
        title?: string;
        duration?: number;
        artist?: { name?: string };
      }>;
    }>(`https://api.deezer.com/search?q=${encodeURIComponent(term)}&limit=6`, 2200),
    fetchJsonWithTimeout<{
      data?: {
        info?: Array<{
          songname?: string;
          singername?: string;
          duration?: number;
        }>;
      };
    }>(
      `http://mobilecdn.kugou.com/api/v3/search/song?format=json&keyword=${encodeURIComponent(
        term
      )}&page=1&pagesize=5`,
      2200
    ),
    fetchJsonWithTimeout<
      Array<{
        trackName?: string;
        artistName?: string;
        duration?: number;
      }>
    >(
      `https://lrclib.net/api/search?track_name=${encodeURIComponent(cleanTitle)}${
        cleanArtist ? `&artist_name=${encodeURIComponent(cleanArtist)}` : ''
      }`,
      2200
    ),
  ]);

  let bestScore = -1;
  let bestOfficialDuration = 0;

  for (const itunesSettled of [itunesIdRes, itunesUsRes]) {
    if (itunesSettled.status === 'fulfilled' && Array.isArray(itunesSettled.value?.results)) {
      for (const item of itunesSettled.value.results) {
        const cTitle = item.trackName?.trim() || '';
        const cArtist = item.artistName?.trim() || '';
        const dur =
          typeof item.trackTimeMillis === 'number' && item.trackTimeMillis > 45000
            ? Math.round(item.trackTimeMillis / 1000)
            : 0;
        if (!cTitle || dur <= 45) continue;
        if (isKaraokeOrCoverSpam(cTitle, cArtist, item.primaryGenreName || '', term)) continue;
        const sc = scoreStrictTrackMatch(cleanTitle, cleanArtist, cTitle, cArtist);
        if (sc >= 0 && sc + 15 > bestScore) {
          bestScore = sc + 15;
          bestOfficialDuration = dur;
        }
      }
    }
  }

  if (deezerRes.status === 'fulfilled' && Array.isArray(deezerRes.value?.data)) {
    for (const item of deezerRes.value.data) {
      const cTitle = item.title?.trim() || '';
      const cArtist = item.artist?.name?.trim() || '';
      const dur = typeof item.duration === 'number' && item.duration > 45 ? Math.round(item.duration) : 0;
      if (!cTitle || dur <= 45) continue;
      if (isKaraokeOrCoverSpam(cTitle, cArtist, '', term)) continue;
      const sc = scoreStrictTrackMatch(cleanTitle, cleanArtist, cTitle, cArtist);
      if (sc >= 0 && sc + 12 > bestScore) {
        bestScore = sc + 12;
        bestOfficialDuration = dur;
      }
    }
  }

  const hasReasonableHint = Number.isFinite(durationHint) && durationHint > 45;
  const maxHintDeviationSec = 45;

  // KuGou audio catalog provides accurate studio master duration even when iTunes/Deezer are blocked and LRCLIB has MV length
  if (bestOfficialDuration <= 45 && kugouRes.status === 'fulfilled' && Array.isArray(kugouRes.value?.data?.info)) {
    for (const item of kugouRes.value.data.info) {
      const cTitle = item.songname?.trim() || '';
      const cArtist = item.singername?.trim() || '';
      const dur = typeof item.duration === 'number' && item.duration > 45 ? Math.round(item.duration) : 0;
      if (!cTitle || dur <= 45) continue;
      if (hasReasonableHint && Math.abs(dur - durationHint) > maxHintDeviationSec) continue;
      if (isKaraokeOrCoverSpam(cTitle, cArtist, '', term)) continue;
      const sc = scoreStrictTrackMatch(cleanTitle, cleanArtist, cTitle, cArtist);
      if (sc >= 0 && sc + 10 > bestScore) {
        bestScore = sc + 10;
        bestOfficialDuration = dur;
      }
    }
  }

  if (bestOfficialDuration <= 45 && lrclibRes.status === 'fulfilled' && Array.isArray(lrclibRes.value)) {
    for (const item of lrclibRes.value) {
      const cTitle = item.trackName?.trim() || '';
      const cArtist = item.artistName?.trim() || '';
      const dur = typeof item.duration === 'number' && item.duration > 45 ? Math.round(item.duration) : 0;
      if (!cTitle || dur <= 45) continue;
      if (hasReasonableHint && Math.abs(dur - durationHint) > maxHintDeviationSec) continue;
      const sc = scoreStrictTrackMatch(cleanTitle, cleanArtist, cTitle, cArtist);
      if (sc >= 0 && sc > bestScore) {
        bestScore = sc;
        bestOfficialDuration = dur;
      }
    }
  }

  if (bestOfficialDuration > 45) {
    setOfficialDurationCache(cacheKey, bestOfficialDuration);
    return bestOfficialDuration;
  }

  return Number.isFinite(durationHint) && durationHint > 45 ? Math.round(durationHint) : 0;
}

let cachedServerScClientId: { id: string; expiresAt: number } | null = null;
let inFlightServerScClientId: Promise<string | null> | null = null;

async function resolveServerSoundCloudClientId(): Promise<string | null> {
  if (cachedServerScClientId && cachedServerScClientId.expiresAt > Date.now()) {
    return cachedServerScClientId.id;
  }
  if (inFlightServerScClientId) return inFlightServerScClientId;
  inFlightServerScClientId = (async () => {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 2800);
      let html = '';
      try {
        const res = await fetch('https://soundcloud.com', {
          headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
          signal: ctrl.signal,
        });
        if (res.ok) html = await res.text();
      } finally {
        clearTimeout(timer);
      }
      if (!html) return null;
      const scriptUrls = Array.from(
        html.matchAll(/https:\/\/a-v2\.sndcdn\.com\/assets\/[^"'\s>]+\.js/g)
      )
        .map((m) => m[0])
        .reverse()
        .slice(0, 6);
      for (let i = 0; i < scriptUrls.length; i += 3) {
        const batch = scriptUrls.slice(i, i + 3);
        try {
          const found = await Promise.any(
            batch.map(async (u) => {
              const c = new AbortController();
              const t = setTimeout(() => c.abort(), 2500);
              try {
                const r = await fetch(u, { signal: c.signal });
                if (!r.ok) throw new Error('SC JS fetch failed');
                const js = await r.text();
                const m = js.match(/client_id\s*[:=]\s*["']([a-zA-Z0-9]{24,40})["']/);
                if (!m?.[1]) throw new Error('No client_id');
                return m[1];
              } finally {
                clearTimeout(t);
              }
            })
          );
          if (found) {
            cachedServerScClientId = { id: found, expiresAt: Date.now() + 24 * 60 * 60 * 1000 };
            return found;
          }
        } catch {
          // try next batch
        }
      }
      return null;
    } catch {
      return null;
    } finally {
      inFlightServerScClientId = null;
    }
  })();
  return inFlightServerScClientId;
}

let cachedBiliCookie = '';
let cachedBiliCookieExpiresAt = 0;
let biliCookieInFlight: Promise<string> | null = null;

async function getBilibiliCookie(): Promise<string> {
  if (cachedBiliCookie && Date.now() < cachedBiliCookieExpiresAt) {
    return cachedBiliCookie;
  }
  if (biliCookieInFlight) return biliCookieInFlight;
  biliCookieInFlight = (async () => {
    try {
      const spi = await fetchJsonWithTimeout<{ data?: { b_3?: string; b_4?: string } }>(
        'https://api.bilibili.com/x/frontend/finger/spi',
        3000,
        {
          Referer: 'https://www.bilibili.com/',
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        }
      );
      const b3 = spi?.data?.b_3 || '';
      const b4 = spi?.data?.b_4 || '';
      if (b3) {
        cachedBiliCookie = `buvid3=${b3}; buvid4=${b4}`;
        cachedBiliCookieExpiresAt = Date.now() + 30 * 60 * 1000;
      }
      return cachedBiliCookie;
    } catch {
      return cachedBiliCookie;
    } finally {
      biliCookieInFlight = null;
    }
  })();
  return biliCookieInFlight;
}

function parseBiliDurationSec(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.round(raw);
  const parts = String(raw || '')
    .trim()
    .split(':')
    .map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

const BILI_BAD_TITLE_RE =
  /(鼓谱|琴谱|简谱|乐谱|曲谱|歌谱|五线谱|吉他|贝斯|架子鼓|钢琴|小提琴|萨克斯|二胡|古筝|笛子|纯音乐|伴奏|消音|人声|调教|鬼畜|二创|卡拉|教学|教唱|翻唱|翻跳|合唱|直拍|饭拍|打歌|舞台|安可|演唱会|音乐节|现场|舞力全开|串烧|合集|歌单|盘点|混剪|\bai\b|\bstage\b|\bfancam\b|\blive\b|\bconcert\b|\bcover\b|\bremix\b|\bslowed\b|\bsped\s*up\b|\bnightcore\b|\b8d\b|\breverb\b|\bkaraoke\b|\binstrumental\b|\bdrum\b|\bpiano\b|\bguitar\b|\btutorial\b|\breaction\b|\bdance\b|\bmashup\b|\bbootleg\b|\bloop\b|\b1\s*hour\b|\bhours\b|\bcircuit\b|\bremake\b|\bteaser\b|\bsnippet\b|\bpreview\b|\bringtone\b|\bscore\b|\bsheet\b|\bmidi\b|\bmusic\s*box\b|\bvocal\s*only\b|\bacapella\b|\bcounter\b|\bpov\b|\btiny\s*desk\b)/i;

async function resolveBilibiliStreamCandidate(
  expectedTitle: string,
  expectedArtist: string,
  officialDuration: number
): Promise<{ vid: string; urls: string[]; duration: number } | null> {
  if (!expectedTitle) return null;
  try {
    const cookie = await getBilibiliCookie();
    const normAlnum = (s: string) =>
      (s || '')
        .replace(/<[^>]+>/g, '')
        .replace(/&amp;/gi, '&')
        .replace(/&#x27;|&#39;/gi, "'")
        .replace(/&quot;/gi, '"')
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '');

    const cleanTitle = expectedTitle
      .replace(/\(.*?\)|\[.*?\]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const targetTitleNorm = normAlnum(cleanTitle || expectedTitle);
    if (!targetTitleNorm || targetTitleNorm.length < 2) return null;

    const artistParts = expectedArtist
      .split(/\s*(?:,|&|\bx\b|\bfeat\.?\b|\bft\.?\b|\band\b|\/)\s*/i)
      .map((p) => normAlnum(p))
      .filter((p) => p.length >= 2);

    const requestAllowsVariant = BILI_BAD_TITLE_RE.test(`${expectedTitle} ${expectedArtist}`);
    const ua =
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
    const headers: Record<string, string> = {
      'User-Agent': ua,
      Referer: 'https://www.bilibili.com/',
      ...(cookie ? { Cookie: cookie } : {}),
    };

    type BiliSearchItem = {
      bvid?: string;
      title?: string;
      author?: string;
      duration?: string | number;
      play?: number;
    };

    const queries = Array.from(
      new Set(
        [
          expectedArtist ? `${expectedArtist} ${cleanTitle}` : cleanTitle,
          expectedArtist ? `${expectedArtist} ${cleanTitle} official` : `${cleanTitle} official`,
        ].filter(Boolean)
      )
    );

    const seenBvid = new Set<string>();
    const rawItems: BiliSearchItem[] = [];
    const searchResults = await Promise.allSettled(
      queries.map((q) =>
        fetchJsonWithTimeout<{ data?: { result?: BiliSearchItem[] } }>(
          `https://api.bilibili.com/x/web-interface/search/type?search_type=video&keyword=${encodeURIComponent(
            q
          )}&page_size=20`,
          3800,
          headers
        )
      )
    );
    for (const sr of searchResults) {
      if (sr.status !== 'fulfilled') continue;
      const batch = Array.isArray(sr.value?.data?.result) ? sr.value.data.result : [];
      for (const it of batch) {
        if (it?.bvid && !seenBvid.has(it.bvid)) {
          seenBvid.add(it.bvid);
          rawItems.push(it);
        }
      }
    }

    if (rawItems.length === 0) return null;

    const scoreBili = (maxDurDiff: number) =>
      rawItems
        .map((it) => {
          const bvid = it.bvid || '';
          const titlePlain = (it.title || '').replace(/<[^>]+>/g, '').trim();
          const authorPlain = (it.author || '').trim();
          const durSec = parseBiliDurationSec(it.duration);
          if (!bvid || !titlePlain || durSec < 60 || durSec > 600) return null;
          if (!requestAllowsVariant && BILI_BAD_TITLE_RE.test(`${titlePlain} ${authorPlain}`)) {
            return null;
          }
          if (officialDuration >= 60 && Math.abs(durSec - officialDuration) > maxDurDiff) {
            return null;
          }
          const combinedNorm = normAlnum(`${titlePlain} ${authorPlain}`);
          if (!combinedNorm.includes(targetTitleNorm)) return null;
          if (artistParts.length > 0 && !artistParts.some((ap) => combinedNorm.includes(ap))) {
            return null;
          }
          const strictScore = scoreStrictTrackMatch(
            expectedTitle,
            expectedArtist,
            titlePlain,
            authorPlain
          );
          if (strictScore < 35) return null;
          const titleNorm = normAlnum(titlePlain);
          const artistHits = artistParts.filter((ap) => titleNorm.includes(ap)).length;
          const durPenalty = officialDuration >= 60 ? Math.abs(durSec - officialDuration) * 4 : 0;
          const hiResBonus = /hi-?res|flac|无损|官方|official/i.test(titlePlain) ? 18 : 0;
          const mvPenalty = /\bmv\b|音乐录影带/i.test(titlePlain) ? -4 : 0;
          const popBonus =
            typeof it.play === 'number' && it.play > 100
              ? Math.min(18, Math.log10(it.play) * 3)
              : 0;
          return {
            bvid,
            durSec,
            score: strictScore * 0.4 + artistHits * 15 + hiResBonus + mvPenalty + popBonus - durPenalty,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null)
        .sort((a, b) => b.score - a.score);

    const rankedTight = scoreBili(4);
    const tightIds = new Set(rankedTight.map((c) => c.bvid));
    const rankedWide = scoreBili(6).filter((c) => !tightIds.has(c.bvid));
    const ranked = [...rankedTight, ...rankedWide];

    for (const cand of ranked.slice(0, 6)) {
      const viewRes = await fetchJsonWithTimeout<{
        code?: number;
        data?: { cid?: number; duration?: number };
      }>(
        `https://api.bilibili.com/x/web-interface/view?bvid=${encodeURIComponent(cand.bvid)}`,
        3000,
        headers
      );
      const cid = viewRes?.data?.cid;
      const realDur = Number(viewRes?.data?.duration || cand.durSec || 0);
      if (!cid || realDur < 60) continue;
      if (officialDuration >= 60 && Math.abs(realDur - officialDuration) > 10) continue;

      const playRes = await fetchJsonWithTimeout<{
        code?: number;
        data?: {
          dash?: {
            audio?: Array<{
              baseUrl?: string;
              base_url?: string;
              backupUrl?: string[];
              backup_url?: string[];
              codecs?: string;
              bandwidth?: number;
            }>;
          };
        };
      }>(
        `https://api.bilibili.com/x/player/playurl?bvid=${encodeURIComponent(
          cand.bvid
        )}&cid=${cid}&fnval=16&fourk=0`,
        3200,
        headers
      );
      const audios = Array.isArray(playRes?.data?.dash?.audio) ? playRes.data.dash.audio : [];
      const aacAudios = audios
        .filter((a) => !a.codecs || a.codecs.toLowerCase().startsWith('mp4a'))
        .sort((a, b) => (b.bandwidth || 0) - (a.bandwidth || 0));
      const candidateUrls: string[] = [];
      for (const track of aacAudios.slice(0, 2)) {
        const primary = (track.baseUrl || track.base_url || '').replace(/^http:\/\//i, 'https://');
        if (primary.startsWith('https://') && isAllowedExternalAudioUrl(primary)) {
          candidateUrls.push(primary);
        }
        const backups = track.backupUrl || track.backup_url || [];
        for (const bu of backups.slice(0, 1)) {
          const clean = (bu || '').replace(/^http:\/\//i, 'https://');
          if (clean.startsWith('https://') && isAllowedExternalAudioUrl(clean)) {
            candidateUrls.push(clean);
          }
        }
      }
      const uniqueUrls = Array.from(new Set(candidateUrls)).slice(0, 3);
      if (uniqueUrls.length > 0) {
        try {
          const firstValid = await Promise.any(
            uniqueUrls.map(async (u) => {
              const probe = await probeAudioStreamUrl(u, 3500);
              if (!probe.ok) throw new Error('Probe failed');
              return u;
            })
          );
          const allUrls = [firstValid, ...uniqueUrls.filter((u) => u !== firstValid)];
          return {
            vid: `bili_${cand.bvid}`,
            urls: allUrls,
            duration: Math.round(realDur),
          };
        } catch {
          // try next candidate
        }
      }
    }
    return null;
  } catch {
    return null;
  }
}

async function resolveAudiusStreamCandidate(
  expectedTitle: string,
  expectedArtist: string,
  officialDuration: number
): Promise<{ vid: string; urls: string[]; duration: number } | null> {
  if (!expectedTitle) return null;
  try {
    const query = [expectedArtist, expectedTitle].filter(Boolean).join(' ').trim();
    const requestAllowsVariant =
      /\b(remix|rmx|dj|bootleg|flip|edit|cover|live|acoustic|slowed|sped\s*up|nightcore|karaoke|instrumental|8d|reverb)\b/i.test(
        `${expectedTitle} ${expectedArtist}`
      );
    const badRe =
      /\b(remix|rmx|dj|bootleg|flip|edit|rework|remake|mashup|medley|cover|covered|ai\s*cover|aicover|counter|malepov|femalepov|male\s*pov|female\s*pov|karaoke|instrumental|minus\s*one|no\s*vocals|slowed|sped\s*up|speed\s*up|nightcore|8d|reverb|live|tiny\s*desk|concert|unplugged|reaction|parody|tribute|teaser|snippet|preview|demo|ringtone|lofi|lo[\s-]?fi|acoustic|akustik|koplo|dangdut|jedag|vers\.?|piano|guitar|violin)\b/i;

    const data = await fetchJsonWithTimeout<{
      data?: Array<{
        id?: string;
        title?: string;
        duration?: number;
        user?: { name?: string };
      }>;
    }>(
      `https://api.audius.co/v1/tracks/search?query=${encodeURIComponent(query)}&app_name=soundway`,
      3200
    );
    const items = Array.isArray(data?.data) ? data.data : [];
    if (items.length === 0) return null;

    const norm = (s: string) =>
      (s || '')
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    const targetTitleNorm = norm(expectedTitle.replace(/\(.*?\)|\[.*?\]/g, ' '));
    const artistTokens = expectedArtist
      .split(/\s*(?:,|&|\bx\b|\bfeat\.?\b|\bft\.?\b|\/)\s*/i)
      .map((p) => norm(p))
      .filter((p) => p.length >= 2);

    const scoreItems = (maxDiff: number) =>
      items
        .map((it) => {
          const id = (it.id || '').trim();
          const title = (it.title || '').trim();
          const uploader = (it.user?.name || '').trim();
          const durSec = Math.round(Number(it.duration || 0));
          if (!id || !title || durSec < 60 || durSec > 600) return null;
          if (!requestAllowsVariant && badRe.test(`${title} ${uploader}`)) return null;
          if (officialDuration >= 60 && Math.abs(durSec - officialDuration) > maxDiff) return null;
          const combined = norm(`${title} ${uploader}`);
          if (targetTitleNorm && !combined.includes(targetTitleNorm)) return null;
          if (artistTokens.length > 0 && !artistTokens.some((tok) => combined.includes(tok))) {
            return null;
          }
          const strictScore = scoreStrictTrackMatch(
            expectedTitle,
            expectedArtist,
            title,
            uploader
          );
          if (strictScore < 35) return null;
          const durPenalty = officialDuration >= 60 ? Math.abs(durSec - officialDuration) * 4 : 0;
          const officialBonus = /official|lyric|audio|320/i.test(title) ? 10 : 0;
          return { id, durSec, score: strictScore + officialBonus - durPenalty };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null)
        .sort((a, b) => b.score - a.score);

    const tight = scoreItems(4);
    const tightIds = new Set(tight.map((c) => c.id));
    const ranked = [...tight, ...scoreItems(6).filter((c) => !tightIds.has(c.id))];

    for (const cand of ranked.slice(0, 3)) {
      const apiUrl = `https://api.audius.co/v1/tracks/${encodeURIComponent(cand.id)}/stream?app_name=soundway`;
      try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 3200);
        let resolvedUrl = '';
        try {
          const r = await fetch(apiUrl, { redirect: 'manual', signal: ctrl.signal });
          const loc = r.headers.get('location') || '';
          if (loc) {
            resolvedUrl = new URL(loc, apiUrl).toString().replace(/^http:\/\//i, 'https://');
          } else if (r.ok && (r.headers.get('content-type') || '').toLowerCase().includes('audio/')) {
            resolvedUrl = apiUrl;
          }
        } finally {
          clearTimeout(t);
        }
        if (!resolvedUrl || !isAllowedExternalAudioUrl(resolvedUrl)) continue;
        const probe = await probeAudioStreamUrl(resolvedUrl, 3200);
        if (!probe.ok) continue;
        return {
          vid: `audius_${cand.id}`,
          urls: [resolvedUrl],
          duration: cand.durSec,
        };
      } catch {
        // try next candidate
      }
    }
    return null;
  } catch {
    return null;
  }
}

async function resolveFullAudioStreams(
  query: string,
  titleHint: string,
  artistHint: string,
  videoIdHint?: string,
  durationHint = 0,
  durationVerified = false
): Promise<{ urls: string[]; videoIds: string[]; duration: number; officialDuration?: number }> {
  const expectedTitle = (titleHint || query).trim();
  const expectedArtist = artistHint.trim();
  const normalizedTitleKey = expectedTitle.toLowerCase().replace(/\s+/g, ' ');
  const normalizedArtistKey = expectedArtist.toLowerCase().replace(/\s+/g, ' ');
  const normalizedQueryKey = query.toLowerCase().replace(/\s+/g, ' ').trim();
  const hintDurationRounded =
    Number.isFinite(durationHint) && durationHint > 20 ? Math.round(durationHint) : 0;

  // 0. Instant 0ms 15-minute server cache check (by videoId, exact duration key, or normalized track key)
  const preCacheKeys = [
    hintDurationRounded > 0
      ? `${hintDurationRounded}::${normalizedTitleKey}::${normalizedArtistKey}::${normalizedQueryKey}`
      : '',
    `track::${normalizedTitleKey}::${normalizedArtistKey}`,
    videoIdHint ? `vid::${videoIdHint}` : '',
  ].filter(Boolean);

  const nowMs = Date.now();
  for (const key of preCacheKeys) {
    const cached = resolvedStreamCache.get(key);
    if (!cached || cached.expiresAt <= nowMs) continue;

    if (cached.urls.length > 0 && !cached.urls.some(isShortPreviewAudioUrl)) {
      if (
        key.startsWith('track::') &&
        durationVerified &&
        hintDurationRounded > 45 &&
        cached.duration > 45 &&
        Math.abs(cached.duration - hintDurationRounded) > 30
      ) {
        continue;
      }
      const cacheAgeMs = SERVER_STREAM_CACHE_TTL_MS - (cached.expiresAt - nowMs);
      if (cacheAgeMs < 3 * 60 * 1000) {
        return {
          urls: cached.urls,
          videoIds: cached.videoIds,
          duration: cached.duration,
          ...(cached.officialDuration ? { officialDuration: cached.officialDuration } : {}),
        };
      }
      const firstProbe = await probeAudioStreamUrl(cached.urls[0], 1500);
      if (firstProbe.ok) {
        return {
          urls: cached.urls,
          videoIds: cached.videoIds,
          duration: cached.duration,
          ...(cached.officialDuration ? { officialDuration: cached.officialDuration } : {}),
        };
      }
      resolvedStreamCache.delete(key);
      continue;
    }

    // Never return a cached empty urls:[] entry — allow fresh multi-provider retries
    if (cached.urls.length === 0) {
      resolvedStreamCache.delete(key);
      continue;
    }
  }

  const dedupeStreamKey =
    preCacheKeys[0] || `raw::${normalizedQueryKey}::${videoIdHint || ''}`;
  const existingInFlight = inFlightStreamResolves.get(dedupeStreamKey);
  if (existingInFlight) {
    return existingInFlight;
  }

  const runResolve = async (): Promise<{
    urls: string[];
    videoIds: string[];
    duration: number;
    officialDuration?: number;
  }> => {
  // Launch studio duration resolution IN PARALLEL with Tier 1 search queries so metadata never bottlenecks search
  const officialDurationPromise: Promise<number> = expectedTitle
    ? resolveOfficialStudioDurationServer(
        expectedTitle,
        expectedArtist,
        durationHint,
        durationVerified
      )
    : Promise.resolve(hintDurationRounded);

  type RawCandidate = {
    vid: string;
    title: string;
    uploader: string;
    rawDuration: number;
    fromMusicSongs?: boolean;
  };

  const collectRawPoolForQueries = async (
    queries: string[],
    excludedIds: Set<string>
  ): Promise<RawCandidate[]> => {
    const uniqueQueries = Array.from(new Set(queries.map((q) => q.trim()).filter(Boolean))).slice(0, 3);
    if (uniqueQueries.length === 0) return [];

    const rawPool: RawCandidate[] = [];
    const seenRawVids = new Set<string>();
    const pushRaw = (item: RawCandidate) => {
      if (!item.vid || !item.title || excludedIds.has(item.vid) || seenRawVids.has(item.vid)) return;
      seenRawVids.add(item.vid);
      rawPool.push(item);
    };

    const tasks: Array<Promise<void>> = [];
    const healthyPiped = getHealthyProxyInstances(PIPED_INSTANCES);
    const healthyInvidious = getHealthyProxyInstances(INVIDIOUS_INSTANCES);
    for (const qItem of uniqueQueries) {
      tasks.push(
        fetchYouTubeSearchCandidates(qItem)
          .then((items) => {
            for (const item of items) {
              pushRaw({
                vid: item.videoId,
                title: item.title,
                uploader: item.author,
                rawDuration: item.duration,
              });
            }
          })
          .catch(() => {})
      );

      if (healthyPiped.length > 0) {
        tasks.push(
          Promise.any(
            healthyPiped.map(async (base) => {
              const data = await fetchProxyJsonWithCooldown<{
                items?: Array<{ url?: string; title?: string; uploaderName?: string; duration?: number }>;
              }>(base, `/search?q=${encodeURIComponent(qItem)}&filter=music_songs`);
              const items = data?.items || [];
              if (items.length === 0) throw new Error('Empty Piped search');
              return items;
            })
          )
            .then((items) => {
              for (const item of items) {
                const m = item.url?.match(/[?&]v=([^&]+)/) || item.url?.match(/\/watch\/([^/?]+)/);
                if (m && item.title) {
                  pushRaw({
                    vid: m[1],
                    title: item.title,
                    uploader: item.uploaderName || '',
                    rawDuration: item.duration || 0,
                    fromMusicSongs: true,
                  });
                }
              }
            })
            .catch(() => {})
        );
      }

      if (healthyInvidious.length > 0) {
        tasks.push(
          Promise.any(
            healthyInvidious.map(async (base) => {
              const data = await fetchProxyJsonWithCooldown<
                Array<{ title?: string; author?: string; videoId?: string; lengthSeconds?: number }>
              >(base, `/api/v1/search?q=${encodeURIComponent(qItem)}&type=video`);
              if (!Array.isArray(data) || data.length === 0) throw new Error('Empty Invidious search');
              return data;
            })
          )
            .then((items) => {
              for (const item of items) {
                if (item.videoId && item.title) {
                  pushRaw({
                    vid: item.videoId,
                    title: item.title,
                    uploader: item.author || '',
                    rawDuration: item.lengthSeconds || 0,
                  });
                }
              }
            })
            .catch(() => {})
        );
      }
    }

    if (tasks.length === 0) return rawPool;
    // Wait briefly (450ms) so official YouTube Music (filter=music_songs) studio tracks can join the pool
    // before falling back to regular web YouTube results; finish early (60ms) once a music_songs item arrives.
    await new Promise<void>((resolve) => {
      let finished = 0;
      let earlyTimer: ReturnType<typeof setTimeout> | null = null;
      let earlyTimerIsFast = false;
      const done = () => {
        if (earlyTimer) {
          clearTimeout(earlyTimer);
          earlyTimer = null;
        }
        resolve();
      };
      for (const task of tasks) {
        task.finally(() => {
          finished += 1;
          if (finished >= tasks.length) {
            done();
            return;
          }
          const hasMusicSong = rawPool.some((item) => item.fromMusicSongs);
          if (hasMusicSong) {
            if (!earlyTimerIsFast) {
              if (earlyTimer) clearTimeout(earlyTimer);
              earlyTimerIsFast = true;
              earlyTimer = setTimeout(done, 60);
            }
          } else if (rawPool.length > 0 && !earlyTimer) {
            earlyTimer = setTimeout(done, healthyPiped.length > 0 ? 1200 : 60);
          }
        });
      }
    });
    return rawPool;
  };

  const rankRawPool = (
    rawPool: RawCandidate[],
    officialDur: number,
    maxDiffSec: number
  ): Array<{ videoId: string; duration: number; score: number }> => {
    const ytVariantRejectRe =
      /\b(tik\s*tok|tiktok|experience|remix|rmx|cover|covered|karaoke|instrumental|minus\s*one|no\s*vocals|slowed|sped\s*up|speed\s*up|slow\s*down|reverb|nightcore|8d|parody|tribute|pop\s*punk|punk|reggae|koplo|dangdut|acoustic|akustik|mashup|remake|flip|bootleg|radio\s+edit|male\s*ver|female\s*ver|response|balasan|reprise|live\s+at|live\s+from|live\s+session|tiny\s+desk|mtv\s+unplugged)\b/i;
    const expectedText = `${expectedTitle} ${expectedArtist}`;
    const wantsVariant = ytVariantRejectRe.test(expectedText);
    const filteredRawPool = wantsVariant
      ? rawPool
      : rawPool.filter((item) => !ytVariantRejectRe.test(item.title || ''));
    const poolToRank = filteredRawPool.length > 0 ? filteredRawPool : rawPool;

    const musicSongVids = new Set(
      poolToRank.filter((item) => item.fromMusicSongs).map((item) => item.vid)
    );

    const ranked = selectStudioAudioCandidates(
      poolToRank,
      expectedTitle,
      expectedArtist,
      officialDur,
      maxDiffSec
    ).map((entry) =>
      musicSongVids.has(entry.videoId)
        ? { ...entry, score: entry.score + 120 }
        : entry
    );

    if (officialDur > 20) {
      return ranked.sort((a, b) => {
        const aHasDur = a.duration > 20;
        const bHasDur = b.duration > 20;
        if (aHasDur && !bHasDur) return -1;
        if (!aHasDur && bHasDur) return 1;
        if (aHasDur && bHasDur) {
          const diffA = Math.abs(a.duration - officialDur);
          const diffB = Math.abs(b.duration - officialDur);
          if (Math.abs(diffA - diffB) > 2) {
            return diffA - diffB;
          }
          const aMusic = musicSongVids.has(a.videoId);
          const bMusic = musicSongVids.has(b.videoId);
          if (aMusic !== bMusic) {
            return aMusic ? -1 : 1;
          }
          if (Math.abs(diffA - diffB) > 0.5) {
            return diffA - diffB;
          }
        }
        return b.score - a.score;
      });
    }

    return ranked.sort((a, b) => b.score - a.score);
  };

  const VIDEO_ONLY_ITAG_RE =
    /(?:[?&]itag=)(133|134|135|136|137|138|160|242|243|244|245|246|247|248|271|278|298|299|302|303|308|313|315|394|395|396|397|398|399|400|401|402|571|694|695|696|697|698|699|700|701|702)(?:&|$)/i;

  const isAudibleServerStream = (
    mimeOrType?: string,
    url?: string,
    videoOnly?: boolean
  ): boolean => {
    if (videoOnly === true) return false;
    if (!url || !url.startsWith('https://')) return false;
    if (isShortPreviewAudioUrl(url)) return false;
    if (VIDEO_ONLY_ITAG_RE.test(url)) return false;
    const lowerUrl = url.toLowerCase();
    if (mimeOrType) {
      const m = mimeOrType.trim().toLowerCase();
      if (m.startsWith('audio/')) return true;
      if (m.startsWith('video/mp4') && (m.includes('mp4a') || m.includes('aac') || /[?&]itag=18(?:&|$)/i.test(lowerUrl))) {
        return true;
      }
      if (m.includes('mpegurl') || lowerUrl.includes('.m3u8')) return true;
      return false;
    }
    if (lowerUrl.includes('mime=video') && !lowerUrl.includes('itag=18') && !lowerUrl.includes('mp4a')) {
      return false;
    }
    return true;
  };

  const filterAndProbeStreamUrls = async (rawUrls: string[]): Promise<string[]> => {
    const allowed = Array.from(
      new Set(
        rawUrls.filter(
          (u) =>
            typeof u === 'string' &&
            u.startsWith('https://') &&
            isAudibleServerStream(undefined, u) &&
            isAllowedExternalAudioUrl(u) !== null
        )
      )
    ).slice(0, 3);
    if (allowed.length === 0) return [];
    const checks = await Promise.all(
      allowed.map(async (u) => ({ url: u, probe: await probeAudioStreamUrl(u, 3200) }))
    );
    return checks.filter((c) => c.probe.ok).map((c) => c.url);
  };

  const getServerAudioFormatRank = (mimeOrType?: string, url?: string): number => {
    const sig = `${mimeOrType || ''} ${url || ''}`.toLowerCase();
    if (sig.includes('audio/mp4') || sig.includes('mp4a') || sig.includes('.m4a') || sig.includes('mime=audio%2fmp4')) {
      return 3;
    }
    if (sig.includes('audio/mpeg') || sig.includes('audio/aac') || sig.includes('.mp3') || sig.includes('.aac')) {
      return 2;
    }
    if (sig.includes('webm') || sig.includes('opus')) {
      return 0;
    }
    return 1;
  };

  const resolveCandidateStream = async (
    vid: string,
    knownDuration = 0
  ): Promise<{ urls: string[]; duration: number; vid: string }> => {
    const healthyPiped = getHealthyProxyInstances(PIPED_INSTANCES);
    const healthyInvidious = getHealthyProxyInstances(INVIDIOUS_INSTANCES);
    if (healthyPiped.length === 0 && healthyInvidious.length === 0) {
      throw new Error('All proxy instances are in cooldown');
    }
    return Promise.any([
      ...healthyPiped.map(async (base) => {
        const data = await fetchProxyJsonWithCooldown<{
          duration?: number;
          audioStreams?: Array<{
            url?: string;
            bitrate?: number;
            mimeType?: string;
            format?: string;
            videoOnly?: boolean;
          }>;
        }>(base, `/streams/${encodeURIComponent(vid)}`);
        const rawDur =
          typeof data?.duration === 'number' && data.duration > 0
            ? Math.round(data.duration)
            : knownDuration;
        if (rawDur > 0 && rawDur < 50) {
          throw new Error('Reject short <50s Piped stream');
        }
        const rawUrls = (data?.audioStreams || [])
          .filter(
            (s) =>
              typeof s.url === 'string' &&
              s.url.startsWith('https://') &&
              isAudibleServerStream(s.mimeType || s.format, s.url, s.videoOnly) &&
              (!s.mimeType || s.mimeType.toLowerCase().startsWith('audio/'))
          )
          .sort((a, b) => {
            const rankDiff =
              getServerAudioFormatRank(b.mimeType || b.format, b.url) -
              getServerAudioFormatRank(a.mimeType || a.format, a.url);
            if (rankDiff !== 0) return rankDiff;
            return (b.bitrate || 0) - (a.bitrate || 0);
          })
          .map((s) => s.url as string);
        const verifiedUrls = await filterAndProbeStreamUrls(rawUrls);
        if (verifiedUrls.length === 0) {
          throw new Error('Piped stream URLs returned error or 0 bytes');
        }
        return {
          vid,
          urls: verifiedUrls,
          duration: rawDur,
        };
      }),
      ...healthyInvidious.map(async (base) => {
        const data = await fetchProxyJsonWithCooldown<{
          lengthSeconds?: number;
          adaptiveFormats?: Array<{ url?: string; type?: string; bitrate?: string }>;
        }>(base, `/api/v1/videos/${encodeURIComponent(vid)}`);
        const rawDur =
          typeof data?.lengthSeconds === 'number' && data.lengthSeconds > 0
            ? Math.round(data.lengthSeconds)
            : knownDuration;
        if (rawDur > 0 && rawDur < 50) {
          throw new Error('Reject short <50s Invidious stream');
        }
        const rawUrls = (data?.adaptiveFormats || [])
          .filter(
            (f) =>
              typeof f.url === 'string' &&
              f.url.startsWith('https://') &&
              typeof f.type === 'string' &&
              f.type.toLowerCase().startsWith('audio/') &&
              isAudibleServerStream(f.type, f.url)
          )
          .sort((a, b) => {
            const rankDiff =
              getServerAudioFormatRank(b.type, b.url) -
              getServerAudioFormatRank(a.type, a.url);
            if (rankDiff !== 0) return rankDiff;
            return Number(b.bitrate || 0) - Number(a.bitrate || 0);
          })
          .map((f) => f.url as string);
        const verifiedUrls = await filterAndProbeStreamUrls(rawUrls);
        if (verifiedUrls.length === 0) {
          throw new Error('Invidious stream URLs returned error or 0 bytes');
        }
        return {
          vid,
          urls: verifiedUrls,
          duration: rawDur,
        };
      }),
    ]);
  };

  const resolveJioSaavnStreamCandidate = async (
    durPromise: Promise<number>
  ): Promise<{ urls: string[]; duration: number; vid: string } | null> => {
    const cleanQuery = [expectedArtist, expectedTitle].filter(Boolean).join(' ').trim() || query;
    if (!cleanQuery) return null;
    const saavnEndpoints = [
      `https://saavn.sumit.co/api/search/songs?query=${encodeURIComponent(cleanQuery)}&limit=5`,
    ];
    try {
      const candidate = await Promise.any(
        saavnEndpoints.map(async (endpoint) => {
          const data = await fetchJsonWithTimeout<{
            data?: {
              results?: Array<{
                id?: string;
                name?: string;
                duration?: number | string;
                artists?: { primary?: Array<{ name?: string }> };
                primaryArtists?: string;
                downloadUrl?: Array<{ quality?: string; url?: string; link?: string }>;
              }>;
            };
          }>(endpoint, 3500);
          const officialDur = await durPromise;
          const list = Array.isArray(data?.data?.results) ? data.data.results : [];
          for (const item of list) {
            const songName = (item.name || '').trim();
            const artistName =
              item.artists?.primary?.map((a) => a.name).filter(Boolean).join(', ') ||
              item.primaryArtists ||
              '';
            const durSec = Math.round(Number(item.duration || 0));
            if (!songName || durSec < 50) continue;
            if (scoreStrictTrackMatch(expectedTitle, expectedArtist, songName, artistName) < 12) {
              continue;
            }
            if (!isStrictVerifiedStreamDuration(durSec, officialDur, HARD_MAX_DURATION_DIFF_SEC)) {
              continue;
            }
            const rawUrls = (item.downloadUrl || [])
              .map((d) => ({
                url: (d.url || d.link || '').replace(/^http:\/\//i, 'https://'),
                qScore: Number((d.quality || '').replace(/\D+/g, '')) || 0,
              }))
              .filter((d) => d.url.startsWith('https://'))
              .sort((a, b) => b.qScore - a.qScore)
              .map((d) => d.url);
            const verifiedUrls = await filterAndProbeStreamUrls(rawUrls);
            if (verifiedUrls.length > 0) {
              return {
                vid: `saavn_${item.id || 'stream'}`,
                urls: verifiedUrls,
                duration: durSec,
              };
            }
          }
          throw new Error('No strict JioSaavn stream match');
        })
      );
      return candidate;
    } catch {
      return null;
    }
  };

  const resolveKuGouDirectStreamCandidate = async (
    durPromise: Promise<number>
  ): Promise<{ urls: string[]; duration: number; vid: string } | null> => {
    if (Date.now() < kuGouPlayCooldownUntil) return null;
    const cleanT = expectedTitle.trim();
    if (!cleanT) return null;
    const isDjOrClub = /\b(dj|jedag|jedug|breakbeat|funkot|remix|rmx|bass|koplo|dangdut|viral)\b/i.test(
      `${expectedTitle} ${expectedArtist}`
    );
    const fullQuery =
      expectedArtist && expectedArtist.toLowerCase() !== 'dj'
        ? `${expectedArtist} ${cleanT}`.trim()
        : cleanT;
    type KuGouSearchItem = {
      hash?: string;
      songname?: string;
      singername?: string;
      duration?: number;
    };
    const fetchKuGouSearchItems = async (sq: string, timeoutMs: number) => {
      const sr = await fetchJsonWithTimeout<{ data?: { info?: KuGouSearchItem[] } }>(
        `http://mobilecdn.kugou.com/api/v3/search/song?format=json&keyword=${encodeURIComponent(
          sq
        )}&page=1&pagesize=8`,
        timeoutMs
      );
      const seenHashes = new Set<string>();
      const out: Array<{ hash: string; songname: string; singername: string; duration: number }> = [];
      for (const item of sr?.data?.info || []) {
        const h = (item.hash || '').trim();
        const name = (item.songname || '').trim();
        const dur = Math.round(Number(item.duration || 0));
        if (!h || !name || dur < 50 || seenHashes.has(h)) continue;
        seenHashes.add(h);
        out.push({
          hash: h,
          songname: name,
          singername: (item.singername || '').replace(/[、]+/g, ', ').trim(),
          duration: dur,
        });
      }
      return out;
    };
    const scoreKuGouItems = (
      rawItems: Array<{ hash: string; songname: string; singername: string; duration: number }>,
      targetDur: number
    ) => {
      const maxDiff = isDjOrClub ? 25 : 8;
      const titleNorm = expectedTitle.toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();
      return rawItems
        .map((item) => {
          const matchScore = scoreStrictTrackMatch(
            expectedTitle,
            expectedArtist,
            item.songname,
            item.singername
          );
          const durDiff = targetDur > 20 ? Math.abs(item.duration - targetDur) : 0;
          const withinDur = targetDur <= 20 || durDiff <= maxDiff;
          const candTitleNorm = item.songname.toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();
          const titleExact =
            titleNorm.length >= 6 &&
            (candTitleNorm === titleNorm || candTitleNorm.includes(titleNorm));
          const accepted = withinDur && (matchScore >= 0 || (isDjOrClub && titleExact));
          const normalLengthPenalty =
            targetDur <= 20 && (item.duration > 420 || item.duration < 90) ? 1 : 0;
          return {
            item,
            matchScore: matchScore >= 0 ? matchScore : titleExact ? 10 : -1,
            durDiff,
            normalLengthPenalty,
            accepted,
          };
        })
        .filter((e) => e.accepted)
        .sort(
          (a, b) =>
            a.normalLengthPenalty - b.normalLengthPenalty ||
            a.durDiff - b.durDiff ||
            b.matchScore - a.matchScore
        )
        .slice(0, 3);
    };
    try {
      const [primaryItems, officialDur] = await Promise.all([
        fetchKuGouSearchItems(fullQuery, 4200),
        Promise.race([
          durPromise,
          new Promise<number>((r) => setTimeout(() => r(hintDurationRounded), 1800)),
        ]),
      ]);
      const targetDur =
        officialDur > 20 ? officialDur : hintDurationRounded > 20 ? hintDurationRounded : 0;
      let scored = scoreKuGouItems(primaryItems, targetDur);
      if (scored.length === 0 && cleanT !== fullQuery) {
        const fallbackItems = await fetchKuGouSearchItems(cleanT, 3200);
        scored = scoreKuGouItems(fallbackItems, targetDur);
      }
      if (scored.length === 0) return null;

      return await Promise.any(
        scored.map(async (entry) => {
          const info = await fetchJsonWithTimeout<{
            url?: string;
            backup_url?: string[];
            timeLength?: number;
            error?: string;
            errcode?: number;
          }>(
            `http://m.kugou.com/app/i/getSongInfo.php?cmd=playInfo&hash=${encodeURIComponent(
              entry.item.hash
            )}`,
            3500,
            { Referer: 'https://www.kugou.com/' }
          );
          if (info?.errcode === 1002) {
            kuGouPlayCooldownUntil = Date.now() + PROVIDER_RATE_LIMIT_COOLDOWN_MS;
            throw new Error('KuGou rate limited');
          }
          const timeLen = Math.round(Number(info?.timeLength || entry.item.duration || 0));
          const candidates = [
            info?.url || '',
            ...(Array.isArray(info?.backup_url) ? info.backup_url : []),
          ]
            .map((u) => u.replace(/^http:\/\//i, 'https://').trim())
            .filter((u) => u.startsWith('https://'));
          if (candidates.length === 0 || (timeLen > 0 && timeLen < 50)) {
            throw new Error('KuGou playInfo empty or paid');
          }
          const verifiedUrls = await filterAndProbeStreamUrls(candidates);
          if (verifiedUrls.length === 0) {
            throw new Error('KuGou stream probe failed');
          }
          return {
            vid: `kg_${entry.item.hash.slice(0, 12)}`,
            urls: verifiedUrls,
            duration: timeLen || entry.item.duration,
          };
        })
      );
    } catch {
      return null;
    }
  };

  const resolveNetEaseFallbackStreamCandidate = async (
    targetDur: number
  ): Promise<{ urls: string[]; duration: number; vid: string } | null> => {
    if (Date.now() < gdStudioCooldownUntil) return null;
    const cleanT = expectedTitle.trim();
    if (!cleanT) return null;
    const isDjOrClub = /\b(dj|jedag|jedug|breakbeat|funkot|remix|rmx|bass|koplo|dangdut|viral)\b/i.test(
      `${expectedTitle} ${expectedArtist}`
    );
    const fullQuery =
      expectedArtist && expectedArtist.toLowerCase() !== 'dj'
        ? `${expectedArtist} ${cleanT}`.trim()
        : cleanT;
    type GdSearchItem = {
      id?: string;
      url_id?: string;
      name?: string;
      artist?: string[];
    };
    try {
      let list = await fetchJsonWithTimeout<GdSearchItem[]>(
        `https://music-api.gdstudio.xyz/api.php?types=search&source=netease&name=${encodeURIComponent(
          fullQuery
        )}&count=5`,
        4000
      );
      if (list === null) {
        gdStudioCooldownUntil = Date.now() + PROVIDER_RATE_LIMIT_COOLDOWN_MS;
        return null;
      }
      if ((!Array.isArray(list) || list.length === 0) && cleanT !== fullQuery) {
        list = await fetchJsonWithTimeout<GdSearchItem[]>(
          `https://music-api.gdstudio.xyz/api.php?types=search&source=netease&name=${encodeURIComponent(
            cleanT
          )}&count=5`,
          3200
        );
      }
      if (!Array.isArray(list) || list.length === 0) return null;

      const titleNorm = expectedTitle.toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();
      const matched = list
        .filter((item) => {
          const name = (item.name || '').trim();
          const artistStr = Array.isArray(item.artist) ? item.artist.join(', ') : '';
          if (!name || !(item.url_id || item.id)) return false;
          const sc = scoreStrictTrackMatch(expectedTitle, expectedArtist, name, artistStr);
          if (sc >= 0) return true;
          const candNorm = name.toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();
          return (
            isDjOrClub &&
            titleNorm.length >= 6 &&
            (candNorm === titleNorm || candNorm.includes(titleNorm))
          );
        })
        .slice(0, 3);

      if (matched.length === 0) return null;
      // Keep sequential to avoid GDStudio concurrent HTML rate-limit challenge
      for (const item of matched) {
        const uid = String(item.url_id || item.id || '').trim();
        if (!uid) continue;
        const resData = await fetchJsonWithTimeout<{
          url?: string;
          size?: number;
        }>(
          `https://music-api.gdstudio.xyz/api.php?types=url&source=netease&id=${encodeURIComponent(
            uid
          )}&br=320`,
          3200
        );
        const rawUrl = (resData?.url || '').replace(/^http:\/\//i, 'https://').trim();
        if (!rawUrl.startsWith('https://')) continue;
        if (typeof resData?.size === 'number' && resData.size > 0 && resData.size < 250_000) {
          continue;
        }
        const verifiedUrls = await filterAndProbeStreamUrls([rawUrl]);
        if (verifiedUrls.length > 0) {
          return {
            vid: `ne_${uid}`,
            urls: verifiedUrls,
            duration: targetDur > 45 ? targetDur : 0,
          };
        }
      }
      return null;
    } catch {
      return null;
    }
  };

  const resolveSoundCloudStreamCandidate = async (
    durPromise: Promise<number>
  ): Promise<{ urls: string[]; duration: number; vid: string } | null> => {
    const cleanQuery = [expectedArtist, expectedTitle].filter(Boolean).join(' ').trim() || query;
    if (!cleanQuery) return null;
    try {
      const clientId = await resolveServerSoundCloudClientId();
      if (!clientId) return null;

      const runScSearch = async (searchQ: string) =>
        fetchJsonWithTimeout<{
          collection?: Array<{
            id?: number;
            title?: string;
            duration?: number;
            policy?: string;
            genre?: string;
            tag_list?: string;
            description?: string;
            playback_count?: number;
            publisher_metadata?: { artist?: string };
            user?: { username?: string; verified?: boolean };
            media?: {
              transcodings?: Array<{
                url?: string;
                snipped?: boolean;
                preset?: string;
                format?: { protocol?: string; mime_type?: string };
              }>;
            };
          }>;
        }>(
          `https://api-v2.soundcloud.com/search/tracks?q=${encodeURIComponent(
            searchQ
          )}&client_id=${encodeURIComponent(clientId)}&limit=25`,
          3800
        );

      const data = await runScSearch(cleanQuery);
      const officialDur = await Promise.race([
        durPromise,
        new Promise<number>((r) => setTimeout(() => r(hintDurationRounded), 2500)),
      ]);
      const items = Array.isArray(data?.collection) ? data.collection : [];
      const norm = (s: string) =>
        s
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase()
          .replace(/[^a-z0-9\s]/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
      const targetTitleNorm = norm(expectedTitle);
      const expectedArtistGroups = expectedArtist
        .split(/,|&|\/|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b|\bx\b/i)
        .map((p) => norm(p))
        .filter((p) => p.length >= 2 && p !== 'various artists' && p !== 'unknown artist');

      const artistMatchesExpected = (candidateArtist: string): boolean => {
        const candNorm = norm(candidateArtist);
        if (!candNorm) return false;
        if (expectedArtistGroups.length === 0) return true;
        const candCompact = candNorm.replace(/\s+/g, '');
        const candTokens = new Set(candNorm.split(' ').filter(Boolean));
        return expectedArtistGroups.some((grp) => {
          const grpCompact = grp.replace(/\s+/g, '');
          const grpTokens = grp.split(' ').filter(Boolean);
          if (candNorm.includes(grp) || (grpCompact.length >= 4 && candCompact.includes(grpCompact))) {
            return true;
          }
          if (grpTokens.length > 0 && grpTokens.every((t) => candTokens.has(t))) {
            return true;
          }
          return false;
        });
      };

      const rejectRe =
        /\b(karaoke|instrumental|minus\s*one|no\s*vocals|backing\s*track|off\s*vocal|vocal\s*only|acapella|a\s*cappella|cover|covered|ai\s*cover|aicover|remake|rework|redrum|remix|rmx|flip|edit|bootleg|revision|mashup|sped\s*up|speed\s*up|slowed|slow\s*down|reverb|nightcore|8d|parody|tribute|pop\s*punk|punk|metal|reggae|ska|koplo|dangdut|acoustic|akustik|unplugged|stripped|demo|live|live\s*session|tiny\s*desk|npr|first\s*take|colors\s*show|bbc\s*radio|capital\s*fm|concert|festival|tiktok|tik\s*tok|amapiano|circuit|afro\s*house|hardstyle|techno|dubstep|future\s*bass|slap\s*house|tech\s*house|club\s*mix|house\s*mix|trap|phonk|edm|dub|rocksteady|medley|1\s*hour|full\s*album|jazzy|lofi|lo\s*fi|pitched|chipmunk|male\s*ver|female\s*ver|male\s*pov|female\s*pov|malepov|femalepov|counter|response|balasan|answer|download|freakout|anthem|dj\s+remix|jedag\s+jedug|version\s+by|sung\s+by|sang\s+by|piano|guitar|gitar|violin|biola|ukulele|flute|suling|saxophone|angklung|fingerstyle|drum\s+cover|band\s+ver|music\s*box|lullaby|ringtone|orchestra|vers\.?)\b/i;
      const rejectTagRe =
        /\b(cover|covered|ai\s*cover|aicover|remix|rmx|bootleg|mashup|flip|counter|malepov|femalepov|male\s*pov|female\s*pov|karaoke|instrumental|minus\s*one|slowed|sped\s*up|speed\s*up|nightcore|8d|tiny\s*desk|concert|live\s*session|trap|dubstep|future\s*bass|hardstyle|phonk|edm|parody|tribute|reggae|koplo|unplugged|acoustic|akustik)\b/i;
      const queryRequestsVariant =
        rejectRe.test(`${expectedTitle} ${expectedArtist}`) ||
        /\b(dj|jedag|jedug|breakbeat|funkot|bass|gacor|viral)\b/i.test(
          `${expectedTitle} ${expectedArtist}`
        );
      const parenByArtistRe = /(?:\(|\[)[^)\]]*\bby\.?\s+([^)\]]+)(?:\)|\])/i;
      const mashupPairRe = /\s-\s+.+\s+[x×]\s+.+\s-\s/i;
      const safeParenWordsRe =
        /\b(official|audio|lyric|lyrics|lirik|original|studio|full|mp3|hq|hd|music|video|ost|track|song|single|album|bonus|clean|explicit|radio|remaster|remastered|mv|from|movie|film|series|version|ver|feat|ft|featuring|pt|part|vol|side)\b/gi;

      const isSupportedTranscoding = (t: {
        url?: string;
        snipped?: boolean;
        format?: { protocol?: string; mime_type?: string };
      }) => {
        if (!t?.url || t.snipped === true) return false;
        const u = t.url.toLowerCase();
        if (u.includes('/preview') || u.includes('snip')) return false;
        const proto = (t.format?.protocol || '').toLowerCase();
        const mime = (t.format?.mime_type || '').toLowerCase();
        if (proto === 'progressive' && mime.includes('audio/mpeg')) return true;
        if (proto === 'hls' && (mime.includes('audio/mp4') || mime.includes('audio/mpeg'))) {
          return true;
        }
        return false;
      };

      const scoreTranscodingPriority = (t: {
        url?: string;
        preset?: string;
        format?: { protocol?: string; mime_type?: string };
      }) => {
        const proto = (t.format?.protocol || '').toLowerCase();
        const mime = (t.format?.mime_type || '').toLowerCase();
        const u = (t.url || '').toLowerCase();
        const preset = (t.preset || '').toLowerCase();
        if (proto === 'progressive' && mime.includes('audio/mpeg')) return 100;
        if (proto === 'hls' && mime.includes('audio/mp4')) {
          if (preset.includes('160') || u.includes('160')) return 90;
          if (preset.includes('96') || u.includes('96')) return 75;
          return 82;
        }
        if (proto === 'hls' && mime.includes('audio/mpeg')) return 70;
        return 10;
      };

      const scorePool = (pool: typeof items, allowCommunityUploads: boolean, maxDurDiffSec: number) =>
        pool
          .map((item) => {
            const title = (item.title || '').trim();
            const uploader = (item.user?.username || '').trim();
            const pubArtist = (item.publisher_metadata?.artist || '').trim();
            const genre = (item.genre || '').trim();
            const tagList = (item.tag_list || '').trim();
            const descSnippet = (item.description || '').slice(0, 240).trim();
            const durSec = Math.round(Number(item.duration || 0) / 1000);
            if (!title || item.policy === 'SNIP' || durSec < 55 || durSec > 900) return null;

            if (
              !queryRequestsVariant &&
              (rejectRe.test(`${title} ${uploader} ${pubArtist} ${genre}`) ||
                rejectTagRe.test(`${tagList} ${descSnippet}`) ||
                mashupPairRe.test(title))
            ) {
              return null;
            }

            const byMatch = title.match(parenByArtistRe);
            if (byMatch?.[1] && expectedArtistGroups.length > 0 && !artistMatchesExpected(byMatch[1])) {
              return null;
            }

            // Block foreign-singer titles like "Yerin Baek - Die With A Smile (Lady Gaga)" or "Yeji ITZY- Cruel Summer (by. Taylor Swift)"
            if (expectedArtistGroups.length > 0 && targetTitleNorm) {
              const hyphenIdx = title.search(/\s+-\s+|\s*-\s+/);
              if (hyphenIdx >= 2) {
                const leftPart = title.slice(0, hyphenIdx).replace(/\(.*?\)|\[.*?\]/g, ' ').trim();
                const leftNorm = norm(leftPart);
                const titleTokensAll = targetTitleNorm.split(' ').filter((w) => w.length >= 2);
                const leftMatchesTitle =
                  leftNorm.length >= 2 &&
                  (targetTitleNorm.includes(leftNorm) ||
                    leftNorm.includes(targetTitleNorm) ||
                    (titleTokensAll.length > 0 &&
                      titleTokensAll.filter((t) => leftNorm.includes(t)).length >=
                        Math.ceil(titleTokensAll.length * 0.6)));
                const leftMatchesArtist = leftNorm.length >= 2 && artistMatchesExpected(leftPart);
                if (!leftMatchesTitle && !leftMatchesArtist) {
                  return null;
                }
              }
            }

            // Block unexplained collaborator/remix parentheticals like "(Coopex & EBEN & Tim Moyo)"
            if (!queryRequestsVariant) {
              const parens = Array.from(title.matchAll(/[([]\s*([^)\]]+?)\s*[)\]]/g)).map((m) =>
                m[1].trim()
              );
              for (const inner of parens) {
                const innerNorm = norm(inner);
                if (!innerNorm) continue;
                const mentionsExpectedArtist = artistMatchesExpected(inner);
                const mentionsExpectedTitle =
                  targetTitleNorm.length >= 3 && innerNorm.includes(targetTitleNorm);
                if (mentionsExpectedArtist || mentionsExpectedTitle) continue;
                const leftover = innerNorm
                  .replace(safeParenWordsRe, ' ')
                  .replace(/\s+/g, ' ')
                  .trim();
                const leftoverWords = leftover.split(' ').filter((w) => w.length >= 2);
                const hasCollabMarker = /[&/+]|\b(?:x|vs|prod|by)\b/i.test(inner);
                if (hasCollabMarker || leftoverWords.length >= 2) {
                  return null;
                }
              }
            }

            const pubIsJustUploader =
              Boolean(pubArtist && uploader) && norm(pubArtist) === norm(uploader);
            if (
              pubArtist &&
              !(allowCommunityUploads && pubIsJustUploader) &&
              expectedArtistGroups.length > 0 &&
              !artistMatchesExpected(pubArtist)
            ) {
              return null;
            }

            const uploaderMatches = expectedArtistGroups.length > 0 && artistMatchesExpected(uploader);
            const pubMatches = Boolean(
              pubArtist && expectedArtistGroups.length > 0 && artistMatchesExpected(pubArtist)
            );
            const artistInTitle =
              expectedArtistGroups.length > 0 && artistMatchesExpected(title);
            const isOfficialIdentity =
              expectedArtistGroups.length === 0 ||
              pubMatches ||
              (Boolean(item.user?.verified) && uploaderMatches);
            const isCommunityMatch =
              allowCommunityUploads && (uploaderMatches || artistInTitle);

            if (!isOfficialIdentity && !isCommunityMatch) {
              return null;
            }

            if (officialDur >= 60 && Math.abs(durSec - officialDur) > maxDurDiffSec) {
              return null;
            }

            const combinedArtist = [pubArtist, uploader].filter(Boolean).join(' ');
            const strictScore = scoreStrictTrackMatch(
              expectedTitle,
              expectedArtist,
              title,
              combinedArtist
            );
            const minStrict = isOfficialIdentity ? 35 : 55;
            if (strictScore < minStrict) return null;

            const titleNorm = norm(title);
            if (targetTitleNorm && !titleNorm.includes(targetTitleNorm)) {
              const titleTokens = targetTitleNorm.split(' ').filter((w) => w.length >= 2);
              const hits = titleTokens.filter((w) => titleNorm.includes(w)).length;
              if (hits < titleTokens.length) return null;
            }

            const hasPlayable = Boolean(item.media?.transcodings?.some(isSupportedTranscoding));
            if (!hasPlayable) return null;

            const durPenalty = officialDur >= 60 ? Math.abs(durSec - officialDur) * 3 : 0;
            const officialTierBonus = isOfficialIdentity ? 40 : 0;
            const verifiedBonus = item.user?.verified ? 18 : 0;
            const pubMatchBonus = pubMatches ? 24 : 0;
            const uploaderMatchBonus = uploaderMatches ? 20 : 0;
            const progressiveBonus = item.media?.transcodings?.some(
              (t) =>
                t.snipped !== true &&
                t.format?.protocol === 'progressive' &&
                (t.format?.mime_type || '').toLowerCase().includes('audio/mpeg')
            )
              ? 12
              : 0;
            const pureTitleNoParens = norm(title.replace(/\(.*?\)|\[.*?\]/g, ' '));
            const exactTitleBonus =
              titleNorm === targetTitleNorm ||
              pureTitleNoParens === targetTitleNorm ||
              pureTitleNoParens === norm(`${expectedArtist} ${expectedTitle}`) ||
              pureTitleNoParens === norm(`${expectedTitle} ${expectedArtist}`)
                ? 24
                : 0;
            const popularityBonus =
              typeof item.playback_count === 'number' && item.playback_count > 1000
                ? Math.min(10, Math.log10(item.playback_count))
                : 0;
            return {
              item,
              durSec,
              score:
                strictScore +
                officialTierBonus +
                verifiedBonus +
                pubMatchBonus +
                uploaderMatchBonus +
                progressiveBonus +
                exactTitleBonus +
                popularityBonus -
                durPenalty,
            };
          })
          .filter((x): x is NonNullable<typeof x> => x !== null)
          .sort((a, b) => b.score - a.score);

      // Strictly prefer verified/official studio uploads (±5s, then ±8s); only allow tight (±4s) clean community uploads as last resort.
      let scored = scorePool(items, false, 5);
      if (scored.length === 0) {
        scored = scorePool(items, false, 8);
      }
      if (scored.length === 0) {
        scored = scorePool(items, true, 4);
      }
      if (scored.length === 0 && expectedTitle) {
        const altQuery = expectedArtist
          ? `${expectedTitle} ${expectedArtist}`
          : `${expectedTitle} official`;
        if (altQuery.toLowerCase() !== cleanQuery.toLowerCase()) {
          const altData = await runScSearch(altQuery);
          const altItems = Array.isArray(altData?.collection) ? altData.collection : [];
          if (altItems.length > 0) {
            scored = scorePool(altItems, false, 6);
            if (scored.length === 0) {
              scored = scorePool(altItems, true, 4);
            }
          }
        }
      }

      for (const cand of scored.slice(0, 3)) {
        const transcodings = (
          Array.isArray(cand.item.media?.transcodings) ? cand.item.media.transcodings : []
        )
          .filter(isSupportedTranscoding)
          .sort((a, b) => scoreTranscodingPriority(b) - scoreTranscodingPriority(a))
          .slice(0, 3);

        if (transcodings.length === 0) continue;
        // Resolve transcoding URLs in parallel and return fast as soon as the first verified stream succeeds
        const resolvedPromises = transcodings.map(async (tr) => {
          if (!tr?.url) throw new Error('No transcoding url');
          const sep = tr.url.includes('?') ? '&' : '?';
          const resolved = await fetchJsonWithTimeout<{ url?: string }>(
            `${tr.url}${sep}client_id=${encodeURIComponent(clientId)}`,
            2400
          );
          const finalUrl = (resolved?.url || '').replace(/^http:\/\//i, 'https://');
          if (!finalUrl.startsWith('https://')) throw new Error('Non-https');
          if (!isAllowedExternalAudioUrl(finalUrl)) throw new Error('Disallowed host');
          const probe = await probeAudioStreamUrl(finalUrl, 2400);
          if (!probe.ok) throw new Error('Probe failed');
          return { url: finalUrl, priority: scoreTranscodingPriority(tr) };
        });

        try {
          const winner = await Promise.any(resolvedPromises);
          const verifiedUrls: string[] = [winner.url];
          return {
            vid: `sc_${cand.item.id || 'stream'}`,
            urls: verifiedUrls,
            duration: cand.durSec,
          };
        } catch {
          // try next candidate
        }
      }
      return null;
    } catch {
      return null;
    }
  };

  const studioQueries = buildStudioStreamSearchQueries(expectedTitle, expectedArtist);
  const topicQuery = studioQueries[0] || query;
  const officialAudioQuery = studioQueries[2] || studioQueries[1] || topicQuery;
  const rejectedVideoIds = new Set<string>();
  const testedVideoIds = new Set<string>();
  const verifiedVideoIds: string[] = [];
  let bestVerifiedStream: { urls: string[]; duration: number; vid: string } | null = null;

  // Only spawn dead Piped/Invidious search when healthy proxies actually exist
  const hasHealthyProxiesAtStart =
    getHealthyProxyInstances(PIPED_INSTANCES).length > 0 ||
    getHealthyProxyInstances(INVIDIOUS_INSTANCES).length > 0;
  const soundCloudPromise = expectedTitle
    ? resolveSoundCloudStreamCandidate(officialDurationPromise)
    : Promise.resolve(null);
  const kuGouDirectPromise = expectedTitle
    ? resolveKuGouDirectStreamCandidate(officialDurationPromise)
    : Promise.resolve(null);
  const initialDurForParallel = durationVerified && hintDurationRounded > 20 ? hintDurationRounded : 0;
  const parallelBilibiliPromise =
    expectedTitle && initialDurForParallel > 20
      ? resolveBilibiliStreamCandidate(expectedTitle, expectedArtist, initialDurForParallel)
      : null;
  const parallelAudiusPromise =
    expectedTitle && initialDurForParallel > 20
      ? resolveAudiusStreamCandidate(expectedTitle, expectedArtist, initialDurForParallel)
      : null;
  const tier1RawPoolPromise =
    hasHealthyProxiesAtStart && (query || studioQueries.length > 0)
      ? collectRawPoolForQueries([topicQuery], rejectedVideoIds)
      : Promise.resolve([] as RawCandidate[]);
  // Always run fast YouTube Innertube search in parallel so embeddable videoIds are immediately ready if direct streams fail
  const ytSearchQuery = [expectedArtist, expectedTitle].filter(Boolean).join(' ').trim() || query;
  const ytSearchPoolPromise = ytSearchQuery
    ? fetchYouTubeSearchCandidates(ytSearchQuery).catch(() => [] as YouTubeSearchCandidate[])
    : Promise.resolve([] as YouTubeSearchCandidate[]);

  // Fast exit immediately once ANY verified studio stream wins — never block sequentially on slow providers
  let scResolvedEarly: { urls: string[]; duration: number; vid: string } | null = null;
  const scFastCheck = soundCloudPromise.then((res) => {
    if (res && res.urls.length > 0) scResolvedEarly = res;
    return res;
  });

  const parallelStreamRacers: Array<Promise<{ urls: string[]; duration: number; vid: string }>> = [
    scFastCheck.then((r) => {
      if (!r || r.urls.length === 0) throw new Error('No SoundCloud match');
      return r;
    }),
    kuGouDirectPromise.then((r) => {
      if (!r || r.urls.length === 0) throw new Error('No KuGou direct match');
      return r;
    }),
  ];
  if (parallelBilibiliPromise) {
    parallelStreamRacers.push(
      parallelBilibiliPromise.then((r) => {
        if (!r || r.urls.length === 0) throw new Error('No Bilibili match');
        return r;
      })
    );
  }
  if (parallelAudiusPromise) {
    parallelStreamRacers.push(
      parallelAudiusPromise.then((r) => {
        if (!r || r.urls.length === 0) throw new Error('No Audius match');
        return r;
      })
    );
  }

  const fastWinner = await Promise.race([
    Promise.any(parallelStreamRacers).catch(() => null),
    new Promise<null>((r) => setTimeout(() => r(null), 5000)),
  ]);
  const officialDuration = durationVerified && hintDurationRounded > 20
    ? hintDurationRounded
    : await Promise.race([
        officialDurationPromise,
        new Promise<number>((r) => setTimeout(() => r(hintDurationRounded), fastWinner ? 120 : 900)),
      ]);

  if (fastWinner || scResolvedEarly) {
    const winner = (fastWinner || scResolvedEarly) as { urls: string[]; duration: number; vid: string };
    const finalRes = {
      urls: winner.urls,
      videoIds: [winner.vid],
      duration: winner.duration,
      ...(officialDuration > 20 ? { officialDuration } : {}),
    };
    const cacheEntry = {
      ...finalRes,
      expiresAt: Date.now() + SERVER_STREAM_CACHE_TTL_MS,
    };
    const trackKeySafe =
      !hintDurationRounded ||
      winner.duration <= 0 ||
      Math.abs(winner.duration - hintDurationRounded) <= 30;
    for (const key of preCacheKeys) {
      if (key.startsWith('track::') && !trackKeySafe) continue;
      setServerStreamCache(key, cacheEntry);
    }
    return finalRes;
  }

  const tier1RawPool = hasHealthyProxiesAtStart ? await tier1RawPoolPromise : ([] as RawCandidate[]);

  const verifyBatchCandidatesFastRace = async (
    cands: Array<{ videoId: string; duration: number }>,
    tightToleranceSec: number
  ): Promise<{ urls: string[]; duration: number; vid: string } | null> => {
    const hasHealthyProxies =
      getHealthyProxyInstances(PIPED_INSTANCES).length > 0 ||
      getHealthyProxyInstances(INVIDIOUS_INSTANCES).length > 0;
    if (!hasHealthyProxies) {
      if (scResolvedEarly) return scResolvedEarly;
      return await Promise.race([
        soundCloudPromise,
        new Promise<null>((r) => setTimeout(() => r(null), 2000)),
      ]);
    }
    const queue = cands
      .filter((c) => !testedVideoIds.has(c.videoId) && !rejectedVideoIds.has(c.videoId))
      .slice(0, 3);
    if (queue.length === 0) {
      return scResolvedEarly;
    }

    queue.forEach((c) => testedVideoIds.add(c.videoId));

    const tasks: Array<Promise<{ urls: string[]; duration: number; vid: string }>> = queue.map(async (c) => {
      const streamRes = await resolveCandidateStream(c.videoId, c.duration);
      if (streamRes.duration > 0 && streamRes.duration < 50) {
        rejectedVideoIds.add(streamRes.vid);
        throw new Error('Reject short <50s preview stream');
      }
      const withinHardCeiling = isStrictVerifiedStreamDuration(
        streamRes.duration,
        officialDuration,
        HARD_MAX_DURATION_DIFF_SEC
      );
      if (!withinHardCeiling) {
        rejectedVideoIds.add(streamRes.vid);
        throw new Error('Duration outside ±4s studio ceiling');
      }
      if (!verifiedVideoIds.includes(streamRes.vid)) {
        verifiedVideoIds.push(streamRes.vid);
      }
      if (
        !bestVerifiedStream ||
        (officialDuration > 20 &&
          Math.abs(streamRes.duration - officialDuration) <
            Math.abs(bestVerifiedStream.duration - officialDuration))
      ) {
        bestVerifiedStream = streamRes;
      }
      if (!isStrictVerifiedStreamDuration(streamRes.duration, officialDuration, tightToleranceSec)) {
        throw new Error('Not within tight tolerance');
      }
      return streamRes;
    });

    tasks.push(
      soundCloudPromise.then((res) => {
        if (!res) throw new Error('No SoundCloud match');
        return res;
      })
    );

    try {
      return await Promise.any(tasks);
    } catch {
      return bestVerifiedStream;
    }
  };

  const tier1Candidates = rankRawPool(tier1RawPool, officialDuration, HARD_MAX_DURATION_DIFF_SEC);
  if (tier1Candidates.length === 0 && videoIdHint && !expectedArtist) {
    tier1Candidates.push({ videoId: videoIdHint, duration: officialDuration, score: 100 });
  }

  let matchedStream =
    (await verifyBatchCandidatesFastRace(tier1Candidates, HARD_MAX_DURATION_DIFF_SEC)) ||
    scResolvedEarly;
  let tier2Candidates: Array<{ videoId: string; duration: number; score: number }> = [];

  // Tier 2 fallback ONLY when Tier 1 search yielded zero valid ±4s studio candidates (or all stream checks rejected on duration)
  const hasTier1ValidVideoIds = tier1Candidates.some(
    (c) =>
      !rejectedVideoIds.has(c.videoId) &&
      (officialDuration <= 20 ||
        isStrictVerifiedStreamDuration(c.duration, officialDuration, HARD_MAX_DURATION_DIFF_SEC))
  );
  let tier2RawPool: RawCandidate[] = [];
  if (!matchedStream && !bestVerifiedStream && !hasTier1ValidVideoIds && (query || studioQueries.length > 0)) {
    const tier2Queries = Array.from(
      new Set(
        [
          expectedArtist ? `${expectedArtist} - ${expectedTitle} Topic` : `${expectedTitle} Topic`,
          expectedArtist
            ? `${expectedArtist} - ${expectedTitle} Official Audio`
            : `${expectedTitle} Official Audio`,
          ...studioQueries,
        ].filter(Boolean)
      )
    );
    tier2RawPool = await collectRawPoolForQueries(tier2Queries, rejectedVideoIds);
    tier2Candidates = rankRawPool(tier2RawPool, officialDuration, HARD_MAX_DURATION_DIFF_SEC);
    const tier2Matched = await verifyBatchCandidatesFastRace(
      tier2Candidates,
      HARD_MAX_DURATION_DIFF_SEC
    );
    if (tier2Matched) {
      matchedStream = tier2Matched;
    }
  }

  const urls: string[] = [];
  let duration = 0;
  const chosenStream = matchedStream || bestVerifiedStream;
  if (chosenStream && chosenStream.urls.length > 0) {
    urls.push(...chosenStream.urls);
    if (chosenStream.duration > 0) {
      duration = chosenStream.duration;
    }
  }

  // Fallback in parallel across in-flight KuGou/Audius/Bilibili + NetEase 320k + JioSaavn when primary race misses
  if (urls.length === 0 && expectedTitle) {
    try {
      const targetDurFallback = officialDuration || hintDurationRounded;
      const fallbackRacers: Array<Promise<{ urls: string[]; duration: number; vid: string }>> = [
        kuGouDirectPromise.then((r) => {
          if (!r || r.urls.length === 0) throw new Error('No in-flight KuGou match');
          return r;
        }),
        resolveNetEaseFallbackStreamCandidate(targetDurFallback).then((r) => {
          if (!r || r.urls.length === 0) throw new Error('No NetEase fallback match');
          return r;
        }),
        resolveJioSaavnStreamCandidate(Promise.resolve(targetDurFallback)).then((r) => {
          if (!r || r.urls.length === 0) throw new Error('No JioSaavn match');
          return r;
        }),
        (parallelAudiusPromise ||
          resolveAudiusStreamCandidate(expectedTitle, expectedArtist, targetDurFallback)
        ).then((r) => {
          if (!r || r.urls.length === 0) throw new Error('No Audius match');
          return r;
        }),
        (parallelBilibiliPromise ||
          resolveBilibiliStreamCandidate(expectedTitle, expectedArtist, targetDurFallback)
        ).then((r) => {
          if (!r || r.urls.length === 0) throw new Error('No Bilibili match');
          return r;
        }),
      ];
      const winner = await Promise.any(fallbackRacers);
      urls.push(...winner.urls);
      duration = winner.duration || targetDurFallback || 0;
      if (!verifiedVideoIds.includes(winner.vid)) {
        verifiedVideoIds.push(winner.vid);
      }
    } catch {
      // none of the fallback providers returned a clean full-length stream match
    }
  }

  // Second-pass fallback when KuGou/LRCLIB returned an extended MV/live duration that differs >20s from the client's real song duration hint
  if (
    urls.length === 0 &&
    expectedTitle &&
    hintDurationRounded >= 90 &&
    officialDuration >= 60 &&
    Math.abs(hintDurationRounded - officialDuration) > 20
  ) {
    try {
      const hintWinner = await Promise.any([
        resolveSoundCloudStreamCandidate(Promise.resolve(hintDurationRounded)).then((r) => {
          if (!r || r.urls.length === 0) throw new Error('No SC hint match');
          return r;
        }),
        resolveKuGouDirectStreamCandidate(Promise.resolve(hintDurationRounded)).then((r) => {
          if (!r || r.urls.length === 0) throw new Error('No KuGou hint match');
          return r;
        }),
        resolveNetEaseFallbackStreamCandidate(hintDurationRounded).then((r) => {
          if (!r || r.urls.length === 0) throw new Error('No NetEase hint match');
          return r;
        }),
        resolveAudiusStreamCandidate(expectedTitle, expectedArtist, hintDurationRounded).then((r) => {
          if (!r || r.urls.length === 0) throw new Error('No Audius hint match');
          return r;
        }),
        resolveBilibiliStreamCandidate(expectedTitle, expectedArtist, hintDurationRounded).then((r) => {
          if (!r || r.urls.length === 0) throw new Error('No Bilibili hint match');
          return r;
        }),
      ]);
      urls.push(...hintWinner.urls);
      duration = hintWinner.duration || hintDurationRounded;
      if (!verifiedVideoIds.includes(hintWinner.vid)) {
        verifiedVideoIds.push(hintWinner.vid);
      }
    } catch {
      // no clean match at client duration hint either
    }
  }

  const allSearchPool = [...tier1Candidates, ...tier2Candidates];
  const searchDurationVerifiedIds = allSearchPool
    .filter(
      (c) =>
        !rejectedVideoIds.has(c.videoId) &&
        !verifiedVideoIds.includes(c.videoId) &&
        (officialDuration <= 20 ||
          isStrictVerifiedStreamDuration(c.duration, officialDuration, HARD_MAX_DURATION_DIFF_SEC))
    )
    .map((c) => c.videoId);

  const finalVideoIds = Array.from(new Set([...verifiedVideoIds, ...searchDurationVerifiedIds]));

  // Append verified embeddable YouTube videoIds when direct audio streams are unavailable
  // so Soundway's built-in YouTube IFrame Player plays every track cleanly without TIMEOUT_RESOLVE.
  if (urls.length === 0 && finalVideoIds.length < 5) {
    const ytPool = await ytSearchPoolPromise;
    const isDjQuery = /\b(dj|jedag|jedug|breakbeat|funkot|remix|rmx|bass|koplo|dangdut|viral)\b/i.test(
      `${expectedTitle} ${expectedArtist}`
    );
    const titleNorm = expectedTitle
      .toLowerCase()
      .replace(/\(.*?\)|\[.*?\]/g, ' ')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const titleTokens = titleNorm.split(' ').filter((t) => t.length >= 2);
    const targetYtDur = officialDuration > 20 ? officialDuration : hintDurationRounded;
    const ytRejectRe =
      /\b(cover|covered|ai\s*cover|chord|kunci\s+gitar|tutorial|reaction|parody|tribute|karaoke|minus\s*one|instrumental|no\s*vocals|fingerstyle|piano|violin|biola|gitar|guitar|angklung|suling|male\s*ver|female\s*ver|cewe|cowo|reggae|ska|punk|metal|rock|bossa|jazz|lofi|lo[\s-]?fi|koplo|dangdut|remix|rmx|dj|sped\s*up|speed\s*up|slowed|reverb|nightcore|8d|mashup|medley|bootleg|flip|reprise)\b/i;
    const allowVariant = ytRejectRe.test(`${expectedTitle} ${expectedArtist}`);
    const combinedRaw: Array<{ vid: string; title: string; uploader: string; rawDuration: number }> = [
      ...ytPool.map((item) => ({
        vid: item.videoId,
        title: item.title,
        uploader: item.author,
        rawDuration: item.duration,
      })),
      ...tier1RawPool,
      ...tier2RawPool,
    ];
    const seenYt = new Set<string>();
    const dedupedYt = combinedRaw.filter((item) => {
      if (!item.vid || !/^[a-zA-Z0-9_-]{11}$/.test(item.vid) || seenYt.has(item.vid)) return false;
      seenYt.add(item.vid);
      return true;
    });

    const rankYt = (maxDurDiff: number, relaxedDjTitle: boolean) =>
      dedupedYt
        .filter((item) => {
          if (rejectedVideoIds.has(item.vid)) return false;
          if (item.rawDuration > 0 && (item.rawDuration < 60 || item.rawDuration > 660)) return false;
          if (targetYtDur > 20 && item.rawDuration > 0 && Math.abs(item.rawDuration - targetYtDur) > maxDurDiff) {
            return false;
          }
          if (!allowVariant && ytRejectRe.test(`${item.title} ${item.uploader}`)) {
            return false;
          }
          const s = scoreStrictTrackMatch(expectedTitle, expectedArtist, item.title, item.uploader);
          if (s >= 0) return true;
          if (!relaxedDjTitle) return false;
          const candNorm = `${item.title} ${item.uploader}`
            .toLowerCase()
            .replace(/[^a-z0-9\s]/g, ' ');
          const matchedTokens = titleTokens.filter((tok) => tok !== 'dj' && candNorm.includes(tok));
          const needed = Math.max(1, titleTokens.filter((tok) => tok !== 'dj').length);
          return matchedTokens.length >= needed;
        })
        .sort((a, b) => {
          const sa = scoreStrictTrackMatch(expectedTitle, expectedArtist, a.title, a.uploader);
          const sb = scoreStrictTrackMatch(expectedTitle, expectedArtist, b.title, b.uploader);
          const diffA = targetYtDur > 20 && a.rawDuration > 0 ? Math.abs(a.rawDuration - targetYtDur) : 0;
          const diffB = targetYtDur > 20 && b.rawDuration > 0 ? Math.abs(b.rawDuration - targetYtDur) : 0;
          return (
            diffA - diffB ||
            sb - sa
          );
        });

    let rankedYt = rankYt(isDjQuery ? 25 : 10, false);
    if (rankedYt.length === 0 && isDjQuery) {
      rankedYt = rankYt(35, true);
    }
    if (rankedYt.length === 0) {
      rankedYt = rankYt(45, true);
    }
    if (rankedYt.length === 0 && expectedTitle.trim()) {
      const nonDjTokens = titleTokens.filter((tok) => tok !== 'dj');
      const neededRelaxed = Math.max(1, Math.ceil(nonDjTokens.length * 0.6));
      let extraPool = dedupedYt;
      if (expectedArtist.trim()) {
        const titleOnlyYt = await fetchYouTubeSearchCandidates(expectedTitle.trim()).catch(
          () => [] as YouTubeSearchCandidate[]
        );
        const seenExtra = new Set(extraPool.map((i) => i.vid));
        extraPool = [
          ...extraPool,
          ...titleOnlyYt
            .filter((i) => /^[a-zA-Z0-9_-]{11}$/.test(i.videoId) && !seenExtra.has(i.videoId))
            .map((i) => ({
              vid: i.videoId,
              title: i.title,
              uploader: i.author,
              rawDuration: i.duration,
            })),
        ];
      }
      rankedYt = extraPool
        .filter((item) => {
          if (rejectedVideoIds.has(item.vid)) return false;
          if (item.rawDuration > 0 && (item.rawDuration < 60 || item.rawDuration > 660)) return false;
          if (!allowVariant && ytRejectRe.test(`${item.title} ${item.uploader}`)) return false;
          const candNorm = `${item.title} ${item.uploader}`
            .toLowerCase()
            .replace(/[^a-z0-9\s]/g, ' ');
          const hits = nonDjTokens.filter((tok) => candNorm.includes(tok)).length;
          return nonDjTokens.length === 0 || hits >= neededRelaxed;
        })
        .sort((a, b) => {
          const diffA = targetYtDur > 20 && a.rawDuration > 0 ? Math.abs(a.rawDuration - targetYtDur) : 0;
          const diffB = targetYtDur > 20 && b.rawDuration > 0 ? Math.abs(b.rawDuration - targetYtDur) : 0;
          return diffA - diffB;
        });
    }
    // Always keep exact-artist Topic upload as a last-resort backup even if longer
    const topicBackup = dedupedYt.filter((item) => {
      if (item.rawDuration < 60 || item.rawDuration > 900) return false;
      const sc = scoreStrictTrackMatch(expectedTitle, expectedArtist, item.title, item.uploader);
      return sc >= 40;
    });
    const candidateYtIds = Array.from(
      new Set([
        ...finalVideoIds.filter((id) => /^[a-zA-Z0-9_-]{11}$/.test(id)),
        ...rankedYt.map((i) => i.vid),
        ...topicBackup.map((i) => i.vid),
      ])
    ).slice(0, 8);

    const embeddableYtIds = await verifyYouTubeEmbeddableIds(candidateYtIds);
    const chosenYtIds = embeddableYtIds.length > 0 ? embeddableYtIds : candidateYtIds;
    finalVideoIds.length = 0;
    for (const id of chosenYtIds.slice(0, 6)) {
      finalVideoIds.push(id);
    }
  }

  if (urls.length > 0 || finalVideoIds.length > 0) {
    const cacheEntry = {
      urls,
      videoIds: finalVideoIds,
      duration: duration || officialDuration || 0,
      ...(officialDuration > 20 ? { officialDuration } : {}),
      expiresAt: Date.now() + SERVER_STREAM_CACHE_TTL_MS,
    };
    const exactKey = `${officialDuration}::${normalizedTitleKey}::${normalizedArtistKey}::${normalizedQueryKey}`;
    setServerStreamCache(exactKey, cacheEntry);
    const finalDur = duration || officialDuration || 0;
    const trackKeySafe =
      !hintDurationRounded || finalDur <= 0 || Math.abs(finalDur - hintDurationRounded) <= 30;
    if (normalizedTitleKey && trackKeySafe) {
      setServerStreamCache(`track::${normalizedTitleKey}::${normalizedArtistKey}`, cacheEntry);
    }
    if (videoIdHint && !expectedArtist) {
      setServerStreamCache(`vid::${videoIdHint}`, cacheEntry);
    }
  }

  return {
    urls,
    videoIds: finalVideoIds,
    duration: duration || officialDuration || 0,
    ...(officialDuration > 20 ? { officialDuration } : {}),
  };
  };

  const resolvePromise = runResolve().finally(() => {
    if (inFlightStreamResolves.get(dedupeStreamKey) === resolvePromise) {
      inFlightStreamResolves.delete(dedupeStreamKey);
    }
  });
  inFlightStreamResolves.set(dedupeStreamKey, resolvePromise);
  return resolvePromise;
}

const CHART_SOURCE_TIMEOUT_MS = 3000;
const SERVER_CHART_CACHE_TTL_MS = 15 * 60 * 1000;

interface ServerChartItem {
  title: string;
  artist: string;
  duration: number;
  videoId?: string;
  thumbnail?: string;
  rank: number;
  listeners?: number;
  releaseDate?: string;
}

const serverChartCache = new Map<
  string,
  { items: ServerChartItem[]; expiresAt: number }
>();

function getCachedServerChart(key: string): ServerChartItem[] | null {
  const cached = serverChartCache.get(key);
  if (cached && cached.expiresAt > Date.now() && cached.items.length > 0) {
    return cached.items;
  }
  return null;
}

function setCachedServerChart(key: string, items: ServerChartItem[]): void {
  if (items.length === 0) return;
  serverChartCache.set(key, {
    items,
    expiresAt: Date.now() + SERVER_CHART_CACHE_TTL_MS,
  });
}

function extractVideoIdFromPathOrUrl(rawUrl?: string): string {
  if (!rawUrl) return '';
  const m = rawUrl.match(/[?&]v=([^&]+)/) || rawUrl.match(/\/watch\/([^/?]+)/);
  return m?.[1] || '';
}

const VIRAL_TIKTOK_CACHE_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours server cache
const VIRAL_SOURCE_TIMEOUT_MS = 3500;

interface ViralTikTokTrackResponse {
  id: string;
  title: string;
  artist: string;
  artworkUrl: string;
  streamUrl: string;
  searchQuery: string;
  source: 'itunes';
  duration: number;
  mood: 'Viral TikTok';
  genre?: string;
  releaseDate?: string;
  pipedVideoId?: string;
}

function parseShazamChartItems(
  rawJson: unknown,
  sourceKey: 'shazam_id' | 'shazam_world'
): ViralRawCandidate[] {
  if (!rawJson || typeof rawJson !== 'object') return [];
  const root = rawJson as Record<string, unknown>;
  const list = Array.isArray(rawJson)
    ? rawJson
    : Array.isArray(root.chart)
      ? root.chart
      : Array.isArray(root.tracks)
        ? root.tracks
        : Array.isArray(root.data)
          ? root.data
          : [];

  const out: ViralRawCandidate[] = [];
  list.forEach((entry, idx) => {
    if (!entry || typeof entry !== 'object') return;
    const item = entry as Record<string, unknown>;
    const heading =
      item.heading && typeof item.heading === 'object'
        ? (item.heading as Record<string, unknown>)
        : null;
    const attrs =
      item.attributes && typeof item.attributes === 'object'
        ? (item.attributes as Record<string, unknown>)
        : null;
    const images =
      item.images && typeof item.images === 'object'
        ? (item.images as Record<string, unknown>)
        : null;

    const rawTitle =
      (typeof heading?.title === 'string' && heading.title) ||
      (typeof item.title === 'string' && item.title) ||
      (typeof attrs?.name === 'string' && attrs.name) ||
      '';
    const rawArtist =
      (typeof heading?.subtitle === 'string' && heading.subtitle) ||
      (typeof item.subtitle === 'string' && item.subtitle) ||
      (typeof attrs?.artistName === 'string' && attrs.artistName) ||
      '';
    if (!rawTitle || !rawArtist) return;

    const cleaned = cleanViralTitleAndArtist(rawTitle, rawArtist);
    if (!cleaned.title || !cleaned.artist) return;

    let artworkUrl = '';
    if (typeof images?.coverart === 'string') artworkUrl = images.coverart;
    else if (typeof images?.default === 'string') artworkUrl = images.default;

    out.push({
      sourceKey,
      title: cleaned.title,
      artist: cleaned.artist,
      duration: 0,
      rank: idx + 1,
      artworkUrl: artworkUrl.startsWith('https://') ? artworkUrl : undefined,
    });
  });
  return out;
}

async function fetchDynamicPipedPlaylistTracks(
  query: string,
  currentYear: number,
  sourceKey: 'piped_viral_tiktok' | 'piped_top50_id',
  maxTracks = 20
): Promise<ViralRawCandidate[]> {
  try {
    const playlists = await Promise.any(
      PIPED_INSTANCES.map(async (base) => {
        const data = await fetchJsonWithTimeout<{
          items?: Array<{ url?: string; name?: string; videos?: number }>;
        }>(
          `${base}/search?q=${encodeURIComponent(query)}&filter=playlists`,
          VIRAL_SOURCE_TIMEOUT_MS
        );
        const list = Array.isArray(data?.items) ? data.items : [];
        const normalized = list
          .map((item) => {
            const id = extractYoutubePlaylistId(item.url || '');
            const name = (item.name || '').trim();
            const videos = typeof item.videos === 'number' ? item.videos : 0;
            if (!id || !name) return null;
            if (VIRAL_SPAM_BLOCK_RE.test(name)) return null;

            let relevance = 0;
            const lower = name.toLowerCase();
            if (lower.includes(String(currentYear))) relevance += 45;
            if (lower.includes('tiktok') || lower.includes('fyp')) relevance += 20;
            if (lower.includes('viral')) relevance += 18;
            if (lower.includes('indonesia') || lower.includes('indo')) relevance += 16;
            if (lower.includes('top 50') || lower.includes('hits') || lower.includes('terbaru')) {
              relevance += 14;
            }
            if (videos >= 15 && videos <= 250) relevance += 12;

            return { id, name, videos, relevance };
          })
          .filter((x): x is NonNullable<typeof x> => x !== null)
          .sort((a, b) => b.relevance - a.relevance);

        if (normalized.length === 0) throw new Error('No relevant playlists');
        return normalized;
      })
    );

    const selected = playlists.slice(0, 2);
    const trackLists = await Promise.allSettled(
      selected.map(async (pl) => {
        try {
          const pipedItems = await Promise.any(
            PIPED_INSTANCES.map(async (base) => {
              const data = await fetchJsonWithTimeout<{
                relatedStreams?: Array<{
                  url?: string;
                  title?: string;
                  uploaderName?: string;
                  duration?: number;
                  thumbnail?: string;
                }>;
              }>(`${base}/playlists/${encodeURIComponent(pl.id)}`, VIRAL_SOURCE_TIMEOUT_MS);
              const streams = Array.isArray(data?.relatedStreams) ? data.relatedStreams : [];
              const mapped: ParsedPlaylistTrack[] = streams
                .map((s) => {
                  const vid = extractVideoIdFromPathOrUrl(s.url);
                  if (!vid || !s.title) return null;
                  return {
                    videoId: vid,
                    title: s.title.trim(),
                    artist: (s.uploaderName || 'YouTube Music').trim(),
                    duration: typeof s.duration === 'number' ? Math.round(s.duration) : 0,
                    thumbnail:
                      typeof s.thumbnail === 'string' && s.thumbnail.startsWith('https://')
                        ? s.thumbnail
                        : `https://i.ytimg.com/vi/${encodeURIComponent(vid)}/hqdefault.jpg`,
                  };
                })
                .filter((x): x is ParsedPlaylistTrack => x !== null);
              if (mapped.length === 0) throw new Error('Empty Piped playlist');
              return mapped;
            })
          );
          if (pipedItems.length > 0) return pipedItems;
        } catch {
          // Fallback to direct playlist extraction if Piped instance returns empty relatedStreams
        }
        const direct = await fetchYouTubePlaylistTracksDirect(pl.id);
        return direct.items;
      })
    );

    const candidates: ViralRawCandidate[] = [];
    for (const res of trackLists) {
      if (res.status !== 'fulfilled') continue;
      res.value.slice(0, maxTracks).forEach((it, idx) => {
        if (!it.title || (it.duration > 0 && it.duration <= 90)) return;
        const cleaned = cleanViralTitleAndArtist(it.title, it.artist || '');
        if (!cleaned.title || !cleaned.artist) return;
        candidates.push({
          sourceKey,
          title: cleaned.title,
          artist: cleaned.artist,
          duration: it.duration,
          rank: idx + 1,
          videoId: it.videoId,
          artworkUrl: it.thumbnail,
        });
      });
      if (candidates.length >= maxTracks) break;
    }

    return candidates.slice(0, maxTracks);
  } catch {
    return [];
  }
}

const SERVER_HOME_VIRAL_BLOCK_RE =
  /\b(original\s+motion\s+picture|soundtrack|film\s+score|movie\s+score|original\s+score|main\s+title|end\s+title|theme\s+from|ost|symphony|orchestra|philharmonic|overture|instrumental|karaoke|minus\s+one|tribute|ringtone|lullaby|sleep\s+music|rain\s+sounds|white\s+noise|meditation|workout\s+mix|nonstop|full\s+album|1\s+jam|trailer|teaser|snippet|preview|demo|unreleased|music\s+box|piano\s+version|christmas|xmas|natal|all\s+i\s+want\s+for\s+christmas|last\s+christmas|jingle\s+bells|santa\s+claus|silent\s+night|feliz\s+navidad|mistletoe|snowman|holiday\s+mix|white\s+christmas|archive\s+room|soul\s+archive|lofi\s+beats|study\s+music|relaxing\s+piano|sound\s+effects|various\s+artists|cover\s+band|acoustic\s+cover|piano\s+cover|ambient\s+collective|kids\s+songs|nursery|naoki\s+sato|hans\s+zimmer|john\s+williams|howard\s+shore|ramin\s+djawadi|alan\s+silvestri|ludwig\s+goransson|hiroyuki\s+sawano|podcast|audiobook|ceramah|komedi|interview)\b/i;

const SERVER_YTM_HEADERS: Record<string, string> = {
  'X-YouTube-Client-Name': '67',
  'X-YouTube-Client-Version': '1.20241127.01.00',
  Origin: 'https://music.youtube.com',
  Referer: 'https://music.youtube.com/',
};

function extractServerYtmText(field: unknown): string {
  if (!field || typeof field !== 'object') return '';
  const rec = field as { simpleText?: string; runs?: Array<{ text?: string }> };
  if (typeof rec.simpleText === 'string') return rec.simpleText;
  if (Array.isArray(rec.runs)) return rec.runs.map((r) => r?.text || '').join('');
  return '';
}

function parseServerYtmDuration(raw?: string): number {
  if (!raw) return 0;
  const parts = raw.trim().split(':').map((p) => Number(p));
  if (parts.length < 2 || parts.length > 3 || parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] * 3600 + parts[1] * 60 + parts[2];
}

interface ServerHomeViralCandidate {
  platform: 'apple_most_played' | 'ytm_id_chart' | 'ytm_id_viral' | 'deezer_id_playlist' | 'apple_id_rss';
  title: string;
  artist: string;
  duration?: number;
  rank: number;
  deezerRank?: number;
  playlistFollowers?: number;
  releaseDate?: string;
  artworkUrl?: string;
  videoId?: string;
  genre?: string;
  album?: string;
}

function parseServerYtmBrowseTracks(
  root: unknown,
  platform: 'ytm_id_chart' | 'ytm_id_viral',
  maxItems = 45
): ServerHomeViralCandidate[] {
  const out: ServerHomeViralCandidate[] = [];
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
        const title = extractServerYtmText(flexColumns[0]?.musicResponsiveListItemFlexColumnRenderer?.text).trim();
        const col1Runs = flexColumns[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
        const col2Text = extractServerYtmText(flexColumns[2]?.musicResponsiveListItemFlexColumnRenderer?.text);
        const col1Text = col1Runs.map((r) => r?.text || '').join('');
        const allBullets = `${col1Text} • ${col2Text}`.split('•').map((s) => s.trim()).filter(Boolean);
        const durPart = allBullets.find((b) => /^\d{1,2}:\d{2}(?::\d{2})?$/.test(b));
        const duration = parseServerYtmDuration(durPart);
        const artistBullets = allBullets.filter(
          (b) =>
            !/^(song|lagu|video|single|ep|album|artist|artis)$/i.test(b) &&
            !/^\d{1,2}:\d{2}(?::\d{2})?$/.test(b) &&
            !/\b(?:plays?|views?|ditonton|diputar)\b/i.test(b)
        );
        const artist = (artistBullets[0] || '').trim() || 'YouTube Music';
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
        const title = extractServerYtmText(twoRow.title).trim();
        const sub = extractServerYtmText(twoRow.subtitle);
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

function extractServerYtmPlaylistIds(root: unknown, currentYear: number, maxIds = 3): string[] {
  const results: Array<{ id: string; score: number }> = [];
  const seen = new Set<string>();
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
        extractServerYtmText(renderer.title).trim() ||
        extractServerYtmText(flexCols[0]?.musicResponsiveListItemFlexColumnRenderer?.text).trim();
      const rawId = (browseEndpoint?.browseId || '').trim();
      const browseId = rawId.startsWith('VL') ? rawId : rawId.startsWith('PL') ? `VL${rawId}` : '';
      if (browseId && title && !seen.has(browseId) && !SERVER_HOME_VIRAL_BLOCK_RE.test(title) && !VIRAL_SPAM_BLOCK_RE.test(title)) {
        seen.add(browseId);
        const lower = title.toLowerCase();
        let score = 0;
        if (lower.includes(String(currentYear))) score += 45;
        if (lower.includes('tiktok') || lower.includes('fyp')) score += 30;
        if (lower.includes('indonesia') || lower.includes('indo')) score += 25;
        if (lower.includes('viral') || lower.includes('top 50') || lower.includes('hits')) score += 20;
        results.push({ id: browseId, score });
      }
      return;
    }
    for (const val of Object.values(rec)) walk(val);
  };
  walk(root);
  return results.sort((a, b) => b.score - a.score).slice(0, maxIds).map((r) => r.id);
}

let homeViralIdCache: { candidates: ServerHomeViralCandidate[]; expiresAt: number } | null = null;
let inFlightHomeViralId: Promise<ServerHomeViralCandidate[]> | null = null;

async function fetchServerHomeViralIdCandidates(): Promise<ServerHomeViralCandidate[]> {
  const currentYear = new Date().getFullYear();
  const TIMEOUT_MS = 4500;

  const appleMostPlayedReq = fetchJsonWithTimeout<{
    feed?: {
      results?: Array<{
        name?: string;
        artistName?: string;
        artworkUrl100?: string;
        releaseDate?: string;
        genres?: Array<{ name?: string }>;
      }>;
    };
  }>('https://rss.marketingtools.apple.com/api/v2/id/music/most-played/50/songs.json', TIMEOUT_MS);

  const appleIdRssReq = fetchJsonWithTimeout<{
    feed?: {
      entry?: Array<{
        ['im:name']?: { label?: string };
        ['im:artist']?: { label?: string };
        ['im:image']?: Array<{ label?: string }>;
        ['im:releaseDate']?: { label?: string };
        category?: { attributes?: { label?: string } };
      }>;
    };
  }>('https://itunes.apple.com/id/rss/topsongs/limit=40/json', TIMEOUT_MS);

  const ytmReq = (async (): Promise<ServerHomeViralCandidate[]> => {
    const [chartRes, officialPlRes, searchPlRes] = await Promise.allSettled([
      postJsonWithTimeout<Record<string, unknown>>(
        'https://music.youtube.com/youtubei/v1/browse?prettyPrint=false',
        {
          context: {
            client: { clientName: 'WEB_REMIX', clientVersion: '1.20241127.01.00', hl: 'id', gl: 'ID' },
          },
          browseId: 'FEmusic_charts',
          params: 'ggMGCgJJRg%3D%3D',
        },
        TIMEOUT_MS,
        SERVER_YTM_HEADERS
      ),
      postJsonWithTimeout<Record<string, unknown>>(
        'https://music.youtube.com/youtubei/v1/browse?prettyPrint=false',
        {
          context: {
            client: { clientName: 'WEB_REMIX', clientVersion: '1.20241127.01.00', hl: 'id', gl: 'ID' },
          },
          browseId: 'VLPL4fGSI1pDJn5ObxTlEPlkkornHXUiKX1z',
        },
        TIMEOUT_MS,
        SERVER_YTM_HEADERS
      ),
      Promise.allSettled(
        [
          `top viral tiktok indonesia ${currentYear}`,
          `fyp tiktok indonesia ${currentYear}`,
          `top 50 indonesia ${currentYear}`,
        ].map((q) =>
          postJsonWithTimeout<Record<string, unknown>>(
            'https://music.youtube.com/youtubei/v1/search?prettyPrint=false',
            {
              context: {
                client: { clientName: 'WEB_REMIX', clientVersion: '1.20241127.01.00', hl: 'id', gl: 'ID' },
              },
              query: q,
              params: 'EgeKAQQoAEABagQQARAQ',
            },
            TIMEOUT_MS,
            SERVER_YTM_HEADERS
          )
        )
      ),
    ]);

    const out: ServerHomeViralCandidate[] = [];
    if (chartRes.status === 'fulfilled' && chartRes.value) {
      out.push(...parseServerYtmBrowseTracks(chartRes.value, 'ytm_id_chart', 45));
    }
    if (officialPlRes.status === 'fulfilled' && officialPlRes.value) {
      out.push(...parseServerYtmBrowseTracks(officialPlRes.value, 'ytm_id_chart', 40));
    }
    if (searchPlRes.status === 'fulfilled') {
      const ids: string[] = [];
      const seenIds = new Set<string>(['VLPL4fGSI1pDJn5ObxTlEPlkkornHXUiKX1z']);
      for (const s of searchPlRes.value) {
        if (s.status !== 'fulfilled' || !s.value) continue;
        for (const id of extractServerYtmPlaylistIds(s.value, currentYear, 2)) {
          if (!seenIds.has(id)) {
            seenIds.add(id);
            ids.push(id);
          }
        }
      }
      const plTracks = await Promise.allSettled(
        ids.slice(0, 3).map((browseId) =>
          postJsonWithTimeout<Record<string, unknown>>(
            'https://music.youtube.com/youtubei/v1/browse?prettyPrint=false',
            {
              context: {
                client: { clientName: 'WEB_REMIX', clientVersion: '1.20241127.01.00', hl: 'id', gl: 'ID' },
              },
              browseId,
            },
            TIMEOUT_MS,
            SERVER_YTM_HEADERS
          )
        )
      );
      for (const b of plTracks) {
        if (b.status === 'fulfilled' && b.value) {
          out.push(...parseServerYtmBrowseTracks(b.value, 'ytm_id_viral', 25));
        }
      }
    }
    return out;
  })();

  const deezerPlaylistsReq = (async (): Promise<ServerHomeViralCandidate[]> => {
    const queries = [
      'top 50 indonesia',
      'viral tiktok indonesia',
      'hits indonesia',
      'lagu viral indonesia',
      'pop indonesia',
    ];
    const searchRes = await Promise.allSettled(
      queries.map((q) =>
        fetchJsonWithTimeout<{
          data?: Array<{ id?: number; title?: string; nb_tracks?: number; user?: { name?: string } }>;
        }>(`https://api.deezer.com/search/playlist?q=${encodeURIComponent(q)}&limit=8`, TIMEOUT_MS)
      )
    );
    const plMap = new Map<number, { id: number; score: number }>();
    for (const sr of searchRes) {
      if (sr.status !== 'fulfilled' || !Array.isArray(sr.value?.data)) continue;
      for (const pl of sr.value.data) {
        if (!pl.id || !pl.title || (pl.nb_tracks ?? 0) < 15) continue;
        if (SERVER_HOME_VIRAL_BLOCK_RE.test(pl.title)) continue;
        const lower = pl.title.toLowerCase();
        let score = Math.min(20, Math.round((pl.nb_tracks || 15) / 5));
        if (lower.includes('indonesia') || lower.includes('indo')) score += 45;
        if (lower.includes('tiktok') || lower.includes('fyp') || lower.includes('viral')) score += 35;
        if (lower.includes('top 50') || lower.includes('top 100') || lower.includes('hits')) score += 25;
        if ((pl.user?.name || '').toLowerCase().includes('deezer')) score += 30;
        const prev = plMap.get(pl.id);
        if (!prev || score > prev.score) plMap.set(pl.id, { id: pl.id, score });
      }
    }
    const topIds = Array.from(plMap.values()).sort((a, b) => b.score - a.score).slice(0, 5).map((p) => p.id);
    if (topIds.length === 0) return [];
    const payloads = await Promise.allSettled(
      topIds.map((id) =>
        fetchJsonWithTimeout<{
          fans?: number;
          tracks?: {
            data?: Array<{
              title?: string;
              duration?: number;
              rank?: number;
              artist?: { name?: string };
              album?: { title?: string; cover_xl?: string; cover_big?: string };
            }>;
          };
        }>(`https://api.deezer.com/playlist/${id}`, TIMEOUT_MS)
      )
    );
    const out: ServerHomeViralCandidate[] = [];
    for (const p of payloads) {
      if (p.status !== 'fulfilled' || !p.value) continue;
      const fans = typeof p.value.fans === 'number' ? p.value.fans : 0;
      const tracks = Array.isArray(p.value.tracks?.data) ? p.value.tracks.data : [];
      tracks.slice(0, 40).forEach((it, idx) => {
        const title = it.title?.trim() || '';
        const artist = it.artist?.name?.trim() || '';
        const duration = typeof it.duration === 'number' ? Math.round(it.duration) : 0;
        if (!title || !artist) return;
        if (duration > 0 && (duration < 95 || duration > 360)) return;
        out.push({
          platform: 'deezer_id_playlist',
          title,
          artist,
          duration,
          rank: idx + 1,
          deezerRank: typeof it.rank === 'number' ? Math.round(it.rank) : 0,
          playlistFollowers: fans,
          album: it.album?.title,
          artworkUrl: it.album?.cover_xl || it.album?.cover_big || '',
        });
      });
    }
    return out;
  })();

  const [appleMostSettled, appleRssSettled, ytmSettled, deezerSettled] = await Promise.allSettled([
    appleMostPlayedReq,
    appleIdRssReq,
    ytmReq,
    deezerPlaylistsReq,
  ]);

  const candidates: ServerHomeViralCandidate[] = [];
  if (appleMostSettled.status === 'fulfilled' && Array.isArray(appleMostSettled.value?.feed?.results)) {
    appleMostSettled.value.feed.results.forEach((item, idx) => {
      const title = item.name?.trim() || '';
      const artist = item.artistName?.trim() || '';
      if (!title || !artist) return;
      candidates.push({
        platform: 'apple_most_played',
        title,
        artist,
        rank: idx + 1,
        artworkUrl: item.artworkUrl100 ? upgradeItunesArtwork(item.artworkUrl100) : '',
        releaseDate: item.releaseDate,
        genre: item.genres?.[0]?.name,
      });
    });
  }
  if (appleRssSettled.status === 'fulfilled' && Array.isArray(appleRssSettled.value?.feed?.entry)) {
    appleRssSettled.value.feed.entry.forEach((entry, idx) => {
      const title = entry['im:name']?.label?.trim() || '';
      const artist = entry['im:artist']?.label?.trim() || '';
      if (!title || !artist) return;
      const imgs = Array.isArray(entry['im:image']) ? entry['im:image'] : [];
      const rawThumb = imgs[imgs.length - 1]?.label || '';
      candidates.push({
        platform: 'apple_id_rss',
        title,
        artist,
        rank: idx + 1,
        artworkUrl: rawThumb ? upgradeItunesArtwork(rawThumb) : '',
        releaseDate: entry['im:releaseDate']?.label,
        genre: entry.category?.attributes?.label,
      });
    });
  }
  if (ytmSettled.status === 'fulfilled') candidates.push(...ytmSettled.value);
  if (deezerSettled.status === 'fulfilled') candidates.push(...deezerSettled.value);
  return candidates;
}

interface ViralTikTokPayload {
  tracks: ViralTikTokTrackResponse[];
  updatedAt: number;
  expiresAt: number;
  dataVersion: string;
}

let viralTikTokCache: ViralTikTokPayload | null = null;
let inFlightViralTikTok: Promise<ViralTikTokPayload> | null = null;

async function fetchLiveViralTikTokAggregated(): Promise<ViralTikTokPayload> {
  const currentYear = new Date().getFullYear();
  const viralPlaylistQuery = 'Viral TikTok Indonesia Terbaru ' + currentYear;
  const topHitsPlaylistQuery = 'Top 50 Indonesia Hits ' + currentYear;

  const shazamHeaders = {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
    Accept: 'application/json',
  };

  const [
    appleRssRes,
    appleMostPlayedRes,
    shazamIdRes,
    pipedViralRes,
    pipedTop50Res,
  ] = await Promise.allSettled([
    fetchJsonWithTimeout<{
      feed?: {
        entry?: Array<{
          ['im:name']?: { label?: string };
          ['im:artist']?: { label?: string };
          ['im:image']?: Array<{ label?: string }>;
          ['im:releaseDate']?: { label?: string };
        }>;
      };
    }>('https://itunes.apple.com/id/rss/topsongs/limit=35/json', VIRAL_SOURCE_TIMEOUT_MS),
    fetchJsonWithTimeout<{
      feed?: {
        results?: Array<{
          id?: string;
          name?: string;
          artistName?: string;
          artworkUrl100?: string;
          releaseDate?: string;
        }>;
      };
    }>(
      'https://rss.marketingtools.apple.com/api/v2/id/music/most-played/50/songs.json',
      VIRAL_SOURCE_TIMEOUT_MS
    ),
    fetchJsonWithTimeout<unknown>(
      'https://www.shazam.com/services/charts/locations/country/id/tracks',
      VIRAL_SOURCE_TIMEOUT_MS,
      shazamHeaders
    ),
    fetchDynamicPipedPlaylistTracks(viralPlaylistQuery, currentYear, 'piped_viral_tiktok', 20),
    fetchDynamicPipedPlaylistTracks(topHitsPlaylistQuery, currentYear, 'piped_top50_id', 20),
  ]);

  const rawCandidates: ViralRawCandidate[] = [];

  if (appleRssRes.status === 'fulfilled') {
    const entries = Array.isArray(appleRssRes.value?.feed?.entry)
      ? appleRssRes.value.feed.entry
      : [];
    entries.forEach((entry, idx) => {
      const rawTitle = entry['im:name']?.label?.trim() || '';
      const rawArtist = entry['im:artist']?.label?.trim() || '';
      if (!rawTitle || !rawArtist) return;
      const cleaned = cleanViralTitleAndArtist(rawTitle, rawArtist);
      if (SERVER_HOME_VIRAL_BLOCK_RE.test(`${cleaned.title} ${cleaned.artist}`)) return;
      const imgs = Array.isArray(entry['im:image']) ? entry['im:image'] : [];
      const rawThumb = imgs[imgs.length - 1]?.label || '';
      rawCandidates.push({
        sourceKey: 'apple_id_rss',
        title: cleaned.title,
        artist: cleaned.artist,
        duration: 0,
        rank: idx + 1,
        artworkUrl: rawThumb ? upgradeItunesArtwork(rawThumb) : undefined,
        releaseDate: entry['im:releaseDate']?.label,
      });
    });
  }

  if (appleMostPlayedRes.status === 'fulfilled') {
    const results = Array.isArray(appleMostPlayedRes.value?.feed?.results)
      ? appleMostPlayedRes.value.feed.results
      : [];
    results.forEach((entry, idx) => {
      const rawTitle = entry.name?.trim() || '';
      const rawArtist = entry.artistName?.trim() || '';
      if (!rawTitle || !rawArtist) return;
      const cleaned = cleanViralTitleAndArtist(rawTitle, rawArtist);
      if (SERVER_HOME_VIRAL_BLOCK_RE.test(`${cleaned.title} ${cleaned.artist}`)) return;
      rawCandidates.push({
        sourceKey: 'apple_id_most_played',
        title: cleaned.title,
        artist: cleaned.artist,
        duration: 0,
        rank: idx + 1,
        artworkUrl: entry.artworkUrl100 ? upgradeItunesArtwork(entry.artworkUrl100) : undefined,
        releaseDate: entry.releaseDate,
      });
    });
  }

  if (shazamIdRes.status === 'fulfilled' && shazamIdRes.value) {
    rawCandidates.push(
      ...parseShazamChartItems(shazamIdRes.value, 'shazam_id').filter(
        (c) => !SERVER_HOME_VIRAL_BLOCK_RE.test(`${c.title} ${c.artist}`)
      )
    );
  }

  if (pipedViralRes.status === 'fulfilled' && pipedViralRes.value.length > 0) {
    rawCandidates.push(
      ...pipedViralRes.value.filter(
        (c) => !SERVER_HOME_VIRAL_BLOCK_RE.test(`${c.title} ${c.artist}`)
      )
    );
  }

  if (pipedTop50Res.status === 'fulfilled' && pipedTop50Res.value.length > 0) {
    rawCandidates.push(
      ...pipedTop50Res.value.filter(
        (c) => !SERVER_HOME_VIRAL_BLOCK_RE.test(`${c.title} ${c.artist}`)
      )
    );
  }

  const nowMs = Date.now();
  const scoredCandidates = scoreAndRankViralCandidates(rawCandidates, nowMs)
    .filter((c) => c.sources.size >= 2 || c.sources.has('apple_id_most_played'))
    .slice(0, 32);

  // Enrich every track via iTunes Search API (country=ID) for sharp 600x600bb artwork, clean artist, and true duration (>95s)
  const enriched: Array<ViralTikTokTrackResponse & { _score: number }> = [];
  const seenItunesIds = new Set<string>();
  const BATCH_SIZE = 6;

  for (let i = 0; i < scoredCandidates.length; i += BATCH_SIZE) {
    const batch = scoredCandidates.slice(i, i + BATCH_SIZE);
    const results = await Promise.allSettled(
      batch.map(async (cand) => {
        const searchTerm = `${cand.title} ${cand.artist}`.trim();
        const itunesRes = await fetchJsonWithTimeout<{
          results?: Array<{
            trackId?: number;
            trackName?: string;
            artistName?: string;
            collectionName?: string;
            artworkUrl100?: string;
            trackTimeMillis?: number;
            primaryGenreName?: string;
            releaseDate?: string;
          }>;
        }>(
          `https://itunes.apple.com/search?term=${encodeURIComponent(
            searchTerm
          )}&country=ID&entity=song&limit=3&lang=en_us`,
          2800
        );

        const list = Array.isArray(itunesRes?.results) ? itunesRes.results : [];
        const matched = list
          .filter((it) => {
            if (!it.trackId || !it.trackName || !it.artworkUrl100) return false;
            const durSec =
              typeof it.trackTimeMillis === 'number' ? Math.round(it.trackTimeMillis / 1000) : 0;
            if (durSec < 95 || durSec > 360) return false;
            const sig = `${it.trackName} ${it.artistName || ''} ${it.collectionName || ''} ${it.primaryGenreName || ''}`;
            if (VIRAL_SPAM_BLOCK_RE.test(sig) || SERVER_HOME_VIRAL_BLOCK_RE.test(sig)) return false;
            return true;
          })
          .map((it) => ({
            it,
            matchScore: scoreStrictTrackMatch(
              cand.title,
              cand.artist,
              it.trackName || '',
              it.artistName || ''
            ),
          }))
          .filter((x) => x.matchScore >= 0)
          .sort((a, b) => b.matchScore - a.matchScore)[0]?.it;

        if (!matched || !matched.trackId || !matched.trackName || !matched.artworkUrl100) {
          return null;
        }

        const durationSec = Math.round((matched.trackTimeMillis || 0) / 1000);
        if (durationSec < 95 || durationSec > 360) return null;

        const cleanTitle = matched.trackName.trim();
        const cleanArtist = (matched.artistName || cand.artist).trim();
        const artworkUrl = upgradeItunesArtwork(matched.artworkUrl100);
        if (!artworkUrl.includes('600x600bb')) return null;

        // Apply +25 recent 90-day release boost if newly revealed by iTunes Search API
        const releaseDate = matched.releaseDate || cand.releaseDate;
        const postEnrichRecentBonus =
          !cand.hasRecentOrSurgeBoost && isReleaseWithinDays(releaseDate, 90, nowMs) ? 25 : 0;

        return {
          id: `itunes_${matched.trackId}`,
          title: cleanTitle,
          artist: cleanArtist,
          artworkUrl,
          streamUrl: '',
          searchQuery: `${cleanTitle} ${cleanArtist}`.trim(),
          source: 'itunes' as const,
          duration: durationSec,
          mood: 'Viral TikTok' as const,
          ...(matched.primaryGenreName ? { genre: matched.primaryGenreName } : {}),
          ...(releaseDate ? { releaseDate } : {}),
          _score: cand.finalScore + postEnrichRecentBonus,
        };
      })
    );

    for (const r of results) {
      if (r.status === 'fulfilled' && r.value) {
        if (!seenItunesIds.has(r.value.id)) {
          seenItunesIds.add(r.value.id);
          enriched.push(r.value);
        }
      }
    }

    if (enriched.length >= 24) break;
  }

  enriched.sort((a, b) => b._score - a._score);

  const dedupedTracks: ViralTikTokTrackResponse[] = [];
  const seenTitles = new Set<string>();
  for (const item of enriched) {
    const titleKey = normalizeViralConsensusKey(item.title);
    if (!titleKey || seenTitles.has(titleKey)) continue;
    seenTitles.add(titleKey);
    const { _score: _omit, ...track } = item;
    dedupedTracks.push(track);
    if (dedupedTracks.length >= 24) break;
  }

  const now = Date.now();
  return {
    tracks: dedupedTracks,
    updatedAt: now,
    expiresAt: now + VIRAL_TIKTOK_CACHE_TTL_MS,
    dataVersion: `v${currentYear}_${now}`,
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  const refreshHomeViralIdInBg = () => {
    if (inFlightHomeViralId) return inFlightHomeViralId;
    inFlightHomeViralId = fetchServerHomeViralIdCandidates()
      .then((candidates) => {
        if (candidates.length > 0) {
          homeViralIdCache = {
            candidates,
            expiresAt: Date.now() + 20 * 60 * 1000,
          };
        }
        return candidates;
      })
      .finally(() => {
        inFlightHomeViralId = null;
      });
    return inFlightHomeViralId;
  };

  const refreshViralTikTokInBg = () => {
    if (inFlightViralTikTok) return inFlightViralTikTok;
    inFlightViralTikTok = fetchLiveViralTikTokAggregated()
      .then((fresh) => {
        if (fresh.tracks.length > 0) {
          viralTikTokCache = fresh;
        }
        return fresh;
      })
      .finally(() => {
        inFlightViralTikTok = null;
      });
    return inFlightViralTikTok;
  };

  app.get('/api/home-viral-id', async (req, res) => {
    const forceRefresh = req.query.refresh === '1';
    const now = Date.now();
    // Stale-While-Revalidate: return cached list instantaneously (<10ms) and refresh silently in background
    if (homeViralIdCache && homeViralIdCache.candidates.length > 0) {
      if (forceRefresh || homeViralIdCache.expiresAt <= now) {
        void refreshHomeViralIdInBg().catch(() => {});
      }
      res.setHeader('Cache-Control', 'public, max-age=300, stale-while-revalidate=1800');
      res.json({ candidates: homeViralIdCache.candidates, cached: true });
      return;
    }
    try {
      const candidates = await refreshHomeViralIdInBg();
      res.setHeader('Cache-Control', 'public, max-age=300, stale-while-revalidate=1800');
      res.json({ candidates: candidates.length > 0 ? candidates : homeViralIdCache?.candidates || [], cached: false });
    } catch {
      res.json({ candidates: homeViralIdCache?.candidates || [], cached: Boolean(homeViralIdCache) });
    }
  });

  app.get('/api/viral-tiktok', async (req, res) => {
    const forceRefresh = req.query.refresh === '1';
    const now = Date.now();
    // Stale-While-Revalidate: never block Home refresh for 5.5s when cached viral songs exist
    if (viralTikTokCache && viralTikTokCache.tracks.length > 0) {
      if (forceRefresh || viralTikTokCache.expiresAt <= now) {
        void refreshViralTikTokInBg().catch(() => {});
      }
      res.setHeader('Cache-Control', 'public, max-age=300, stale-while-revalidate=1800');
      res.json({
        tracks: viralTikTokCache.tracks,
        updatedAt: viralTikTokCache.updatedAt,
        expiresAt: viralTikTokCache.expiresAt,
        dataVersion: viralTikTokCache.dataVersion,
        cached: true,
      });
      return;
    }

    try {
      const fresh = await refreshViralTikTokInBg();
      if (fresh.tracks.length > 0) {
        res.setHeader('Cache-Control', 'public, max-age=300, stale-while-revalidate=1800');
        res.json({ ...fresh, cached: false });
        return;
      }
      res.json({
        tracks: [],
        updatedAt: Date.now(),
        expiresAt: Date.now(),
        dataVersion: '',
        cached: false,
      });
    } catch {
      res.status(502).json({
        tracks: [],
        updatedAt: Date.now(),
        expiresAt: Date.now(),
        dataVersion: '',
        cached: false,
      });
    }
  });

  app.get('/api/piped-trending', async (req, res) => {
    const rawRegion = typeof req.query.region === 'string' ? req.query.region.trim().toUpperCase() : 'ID';
    const region = /^[A-Z]{2}$/.test(rawRegion) ? rawRegion : 'ID';
    const cacheKey = `yt_trending_${region}`;
    const cached = getCachedServerChart(cacheKey);
    if (cached) {
      res.json({ items: cached });
      return;
    }

    const fetchTrendingFeed = async (): Promise<ServerChartItem[]> => {
      try {
        return await Promise.any([
          ...PIPED_INSTANCES.map(async (base) => {
            const list = await fetchJsonWithTimeout<
              Array<{
                url?: string;
                title?: string;
                uploaderName?: string;
                duration?: number;
                thumbnail?: string;
                type?: string;
              }>
            >(`${base}/trending?region=${encodeURIComponent(region)}`, CHART_SOURCE_TIMEOUT_MS);
            if (!Array.isArray(list) || list.length === 0) throw new Error('Empty piped trending');
            const items = list
              .map((it, idx): ServerChartItem | null => {
                const vid = extractVideoIdFromPathOrUrl(it.url);
                const dur = typeof it.duration === 'number' ? Math.round(it.duration) : 0;
                if (!vid || !it.title) return null;
                if (dur > 0 && (dur < 110 || dur > 420)) return null;
                return {
                  videoId: vid,
                  title: it.title.trim(),
                  artist: (it.uploaderName || 'YouTube Music').trim(),
                  duration: dur,
                  thumbnail:
                    typeof it.thumbnail === 'string' && it.thumbnail.startsWith('https://')
                      ? it.thumbnail
                      : `https://i.ytimg.com/vi/${encodeURIComponent(vid)}/hqdefault.jpg`,
                  rank: idx + 1,
                };
              })
              .filter((x): x is ServerChartItem => x !== null);
            if (items.length === 0) throw new Error('No music items in piped trending');
            return items;
          }),
          ...INVIDIOUS_INSTANCES.map(async (base) => {
            const list = await fetchJsonWithTimeout<
              Array<{
                videoId?: string;
                title?: string;
                author?: string;
                lengthSeconds?: number;
              }>
            >(
              `${base}/api/v1/trending?type=music&region=${encodeURIComponent(region)}`,
              CHART_SOURCE_TIMEOUT_MS
            );
            if (!Array.isArray(list) || list.length === 0) throw new Error('Empty invidious trending');
            const items = list
              .map((it, idx): ServerChartItem | null => {
                const dur = typeof it.lengthSeconds === 'number' ? Math.round(it.lengthSeconds) : 0;
                if (!it.videoId || !it.title) return null;
                if (dur > 0 && (dur < 110 || dur > 420)) return null;
                return {
                  videoId: it.videoId,
                  title: it.title.trim(),
                  artist: (it.author || 'YouTube Music').trim(),
                  duration: dur,
                  thumbnail: `https://i.ytimg.com/vi/${encodeURIComponent(it.videoId)}/hqdefault.jpg`,
                  rank: idx + 1,
                };
              })
              .filter((x): x is ServerChartItem => x !== null);
            if (items.length === 0) throw new Error('No music items in invidious trending');
            return items;
          }),
        ]);
      } catch {
        return [];
      }
    };

    const fetchOfficialTopPlaylists = async (): Promise<ServerChartItem[]> => {
      try {
        const playlistIds: string[] = ['PL4fGSI1pDJn5ObxTlEPlkkornHXUiKX1z'];
        const searchQueries = [
          'Top 100 Music Videos Indonesia',
          'Trending Music Indonesia',
        ];
        const searched = await Promise.allSettled(
          searchQueries.map((q) =>
            Promise.any(
              PIPED_INSTANCES.map(async (base) => {
                const data = await fetchJsonWithTimeout<{
                  items?: Array<{ url?: string; name?: string; videos?: number }>;
                }>(`${base}/search?q=${encodeURIComponent(q)}&filter=playlists`, CHART_SOURCE_TIMEOUT_MS);
                const list = Array.isArray(data?.items) ? data.items : [];
                if (list.length === 0) throw new Error('No playlists');
                return list;
              })
            )
          )
        );
        for (const r of searched) {
          if (r.status !== 'fulfilled') continue;
          for (const pl of r.value.slice(0, 2)) {
            const id = extractYoutubePlaylistId(pl.url || '');
            if (id && !playlistIds.includes(id)) {
              playlistIds.push(id);
            }
          }
        }

        const plResults = await Promise.allSettled(
          playlistIds.slice(0, 2).map(async (id) => {
            const direct = await fetchYouTubePlaylistTracksDirect(id);
            if (direct.items.length > 0) return direct.items;
            const piped = await fetchPipedFast<{
              relatedStreams?: Array<{
                url?: string;
                title?: string;
                uploaderName?: string;
                duration?: number;
                thumbnail?: string;
              }>;
            }>(`/playlists/${encodeURIComponent(id)}`);
            return (piped?.relatedStreams || [])
              .map((s) => {
                const vid = extractVideoIdFromPathOrUrl(s.url);
                if (!vid || !s.title) return null;
                return {
                  videoId: vid,
                  title: s.title.trim(),
                  artist: (s.uploaderName || 'YouTube Music').trim(),
                  duration: typeof s.duration === 'number' ? Math.round(s.duration) : 0,
                  thumbnail:
                    typeof s.thumbnail === 'string' && s.thumbnail.startsWith('https://')
                      ? s.thumbnail
                      : `https://i.ytimg.com/vi/${encodeURIComponent(vid)}/hqdefault.jpg`,
                };
              })
              .filter((x): x is ParsedPlaylistTrack => x !== null);
          })
        );

        const out: ServerChartItem[] = [];
        for (const resItem of plResults) {
          if (resItem.status !== 'fulfilled') continue;
          resItem.value.forEach((it, idx) => {
            if (it.duration > 0 && (it.duration < 110 || it.duration > 420)) return;
            out.push({
              ...it,
              rank: idx + 1,
            });
          });
        }
        return out;
      } catch {
        return [];
      }
    };

    const [playlistRes, trendingRes] = await Promise.allSettled([
      fetchOfficialTopPlaylists(),
      region === 'ID' ? Promise.resolve([] as ServerChartItem[]) : fetchTrendingFeed(),
    ]);

    const merged: ServerChartItem[] = [];
    const seenVids = new Set<string>();
    const pushAll = (list: ServerChartItem[]) => {
      for (const item of list) {
        if (SERVER_HOME_VIRAL_BLOCK_RE.test(`${item.title} ${item.artist}`)) continue;
        if (item.videoId && seenVids.has(item.videoId)) continue;
        if (item.videoId) seenVids.add(item.videoId);
        merged.push(item);
      }
    };
    if (playlistRes.status === 'fulfilled') pushAll(playlistRes.value);
    if (trendingRes.status === 'fulfilled') pushAll(trendingRes.value);

    const limited = merged.slice(0, 40);
    setCachedServerChart(cacheKey, limited);
    res.json({ items: limited });
  });

  app.get('/api/deezer-chart', async (_req, res) => {
    const cached = getCachedServerChart('deezer_chart_id_v2');
    if (cached && cached.length > 0) {
      res.setHeader('Cache-Control', 'public, max-age=300, stale-while-revalidate=1800');
      res.json({ items: cached });
      return;
    }
    const candidates =
      homeViralIdCache && homeViralIdCache.candidates.length > 0
        ? (() => {
            if (homeViralIdCache.expiresAt <= Date.now()) {
              void refreshHomeViralIdInBg().catch(() => {});
            }
            return homeViralIdCache.candidates;
          })()
        : await refreshHomeViralIdInBg().catch(() => []);
    const dzItems: ServerChartItem[] = candidates
      .filter((c) => c.platform === 'deezer_id_playlist' && !SERVER_HOME_VIRAL_BLOCK_RE.test(`${c.title} ${c.artist}`))
      .slice(0, 30)
      .map((c, idx) => ({
        title: c.title,
        artist: c.artist,
        duration: c.duration || 0,
        thumbnail: c.artworkUrl || '',
        rank: c.rank > 0 ? c.rank : idx + 1,
      }));

    if (dzItems.length > 0) {
      setCachedServerChart('deezer_chart_id_v2', dzItems);
    }
    res.setHeader('Cache-Control', 'public, max-age=300, stale-while-revalidate=1800');
    res.json({ items: dzItems });
  });

  app.get('/api/itunes-topsongs', async (_req, res) => {
    const cached = getCachedServerChart('itunes_topsongs_id');
    if (cached) {
      res.json({ items: cached });
      return;
    }
    const json = await fetchJsonWithTimeout<{
      feed?: {
        entry?: Array<{
          ['im:name']?: { label?: string };
          ['im:artist']?: { label?: string };
          ['im:image']?: Array<{ label?: string }>;
          ['im:releaseDate']?: { label?: string };
        }>;
      };
    }>('https://itunes.apple.com/id/rss/topsongs/limit=30/json', CHART_SOURCE_TIMEOUT_MS);

    const rawEntries = Array.isArray(json?.feed?.entry) ? json.feed.entry : [];
    const items: ServerChartItem[] = rawEntries
      .map((entry, idx): ServerChartItem | null => {
        const title = entry['im:name']?.label?.trim() || '';
        const artist = entry['im:artist']?.label?.trim() || '';
        if (!title || !artist) return null;
        const imgs = Array.isArray(entry['im:image']) ? entry['im:image'] : [];
        const rawThumb = imgs[imgs.length - 1]?.label || '';
        const thumbnail = rawThumb
          ? rawThumb.replace(/\d+x\d+bb\.(jpg|png|webp)/i, '600x600bb.jpg')
          : '';
        return {
          title,
          artist,
          duration: 0,
          thumbnail,
          rank: idx + 1,
          releaseDate: entry['im:releaseDate']?.label || undefined,
        };
      })
      .filter((x): x is ServerChartItem => x !== null);

    setCachedServerChart('itunes_topsongs_id', items);
    res.json({ items });
  });

  app.get('/api/lastfm-charts', async (_req, res) => {
    const cached = getCachedServerChart('lastfm_id_global');
    if (cached) {
      res.json({ items: cached });
      return;
    }
    const apiKey = (process.env.LASTFM_API_KEY || '').trim();
    if (!apiKey) {
      res.json({ items: [] });
      return;
    }
    const [geoRes, globalRes] = await Promise.allSettled([
      fetchJsonWithTimeout<{
        tracks?: {
          track?: Array<{
            name?: string;
            duration?: string | number;
            listeners?: string | number;
            artist?: { name?: string };
          }>;
        };
      }>(
        `https://ws.audioscrobbler.com/2.0/?method=geo.gettoptracks&country=indonesia&api_key=${encodeURIComponent(
          apiKey
        )}&format=json&limit=25`,
        CHART_SOURCE_TIMEOUT_MS
      ),
      fetchJsonWithTimeout<{
        tracks?: {
          track?: Array<{
            name?: string;
            duration?: string | number;
            listeners?: string | number;
            artist?: { name?: string };
          }>;
        };
      }>(
        `https://ws.audioscrobbler.com/2.0/?method=chart.gettoptracks&api_key=${encodeURIComponent(
          apiKey
        )}&format=json&limit=25`,
        CHART_SOURCE_TIMEOUT_MS
      ),
    ]);

    const collect = (
      list: Array<{
        name?: string;
        duration?: string | number;
        listeners?: string | number;
        artist?: { name?: string };
      }>
    ): ServerChartItem[] =>
      list
        .map((it, idx): ServerChartItem | null => {
          const title = it.name?.trim() || '';
          const artist = it.artist?.name?.trim() || '';
          const dur = Number(it.duration || 0);
          const listeners = Number(it.listeners || 0);
          if (!title || !artist) return null;
          if (Number.isFinite(dur) && dur > 0 && (dur < 110 || dur > 420)) return null;
          return {
            title,
            artist,
            duration: Number.isFinite(dur) && dur > 0 ? Math.round(dur) : 0,
            listeners: Number.isFinite(listeners) && listeners > 0 ? listeners : 0,
            rank: idx + 1,
          };
        })
        .filter((x): x is ServerChartItem => x !== null);

    const items: ServerChartItem[] = [
      ...(geoRes.status === 'fulfilled' && Array.isArray(geoRes.value?.tracks?.track)
        ? collect(geoRes.value.tracks.track)
        : []),
      ...(globalRes.status === 'fulfilled' && Array.isArray(globalRes.value?.tracks?.track)
        ? collect(globalRes.value.tracks.track)
        : []),
    ];

    setCachedServerChart('lastfm_id_global', items);
    res.json({ items });
  });

  const SERVER_SEARCH_CACHE_TTL_MS = 5 * 60 * 1000;
  const MAX_SERVER_SEARCH_CACHE = 200;
  const serverSearchCache = new Map<string, { items: unknown[]; expiresAt: number }>();
  const inFlightServerSearches = new Map<string, Promise<unknown[]>>();

  const setServerSearchCache = (key: string, items: unknown[]) => {
    if (serverSearchCache.has(key)) serverSearchCache.delete(key);
    serverSearchCache.set(key, { items, expiresAt: Date.now() + SERVER_SEARCH_CACHE_TTL_MS });
    if (serverSearchCache.size > MAX_SERVER_SEARCH_CACHE) {
      const oldest = serverSearchCache.keys().next().value;
      if (oldest !== undefined) serverSearchCache.delete(oldest);
    }
  };

  app.get('/api/search', async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 120) : '';
    if (!q) {
      res.json({ items: [] });
      return;
    }

    const searchCacheKey = normalizeMatchText(q) || q.toLowerCase();
    const cachedSearch = serverSearchCache.get(searchCacheKey);
    if (cachedSearch && cachedSearch.expiresAt > Date.now()) {
      res.json({ items: cachedSearch.items });
      return;
    }
    const existingSearchInFlight = inFlightServerSearches.get(searchCacheKey);
    if (existingSearchInFlight) {
      const sharedItems = await existingSearchInFlight;
      res.json({ items: sharedItems });
      return;
    }

    const qLower = q.toLowerCase();
    const wantsShortClip = /\b(intro|interlude|skit|outro|short|cuplikan)\b/i.test(qLower);
    const minSearchDurSec = wantsShortClip ? 25 : 65;
    const wantsRegionalId =
      /\b(dangdut|koplo|campursari|jawa|sunda|pop sunda|lagu sunda|lagu jawa|minang|batak|lagu timur|denny caknan|happy asmara|ndarboy|guyon waton|didi kempot)\b/i.test(
        qLower
      );
    const wantsCover = /\b(cover|covers|dinyanyikan ulang)\b/i.test(qLower);
    const wantsRingtone = /\bringtone\b/i.test(qLower);
    const wantsEightBit = /\b8[\s-]?bit\b/i.test(qLower);
    const wantsSpedOrSlowed = /\b(sped[\s-]?up|speed[\s-]?up|nightcore|slowed|reverb|8d)\b/i.test(
      qLower
    );

    const decodePlain = (raw?: string): string =>
      (raw || '')
        .replace(/&amp;/gi, '&')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;/gi, "'")
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/\s+/g, ' ')
        .trim();

    type ItunesRawItem = {
      trackId?: number;
      trackName?: string;
      artistName?: string;
      artworkUrl100?: string;
      trackTimeMillis?: number;
      primaryGenreName?: string;
      releaseDate?: string;
    };

    type DeezerRawItem = {
      id?: number;
      title?: string;
      title_short?: string;
      duration?: number;
      rank?: number;
      artist?: { name?: string };
      contributors?: Array<{ name?: string; role?: string }>;
      album?: { cover_xl?: string; cover_big?: string; cover_medium?: string };
    };

    type SearchApiItem = {
      id: string;
      title: string;
      artist: string;
      artworkUrl: string;
      streamUrl: string;
      searchQuery: string;
      source: 'itunes' | 'deezer' | 'piped';
      duration: number;
      officialDuration?: number;
      genre?: string;
      releaseDate?: string;
      pipedVideoId?: string;
      candidateVideoIds?: string[];
      jiosaavnId?: string;
      deezerRank?: number;
      deezerTopPosition?: number;
      lyricMatch?: boolean;
      storefront: 'ID' | 'US' | 'DEEZER' | 'YTMUSIC' | 'JIOSAAVN';
    };

    const isSearchSpam = (title: string, artist: string, genre = ''): boolean => {
      if (isKaraokeOrCoverSpam(title, artist, genre, q)) return true;
      const combined = `${title} ${artist}`.toLowerCase();
      if (!wantsRingtone && /\bringtone\b/i.test(combined)) return true;
      if (!wantsEightBit && /\b8[\s-]?bit\b/i.test(combined)) return true;
      if (
        !wantsCover &&
        (/\bcover\s+by\b/i.test(combined) ||
          /\(\s*cover(?:\s+version)?\s*\)/i.test(combined) ||
          /\bcover\s+version\b/i.test(combined))
      ) {
        return true;
      }
      if (!wantsSpedOrSlowed && /\b(music\s+box|lullaby(?:\s+version)?)\b/i.test(combined)) {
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
    };

    const fetchDeezerArtistTop = async (): Promise<SearchApiItem[]> => {
      const cleanNorm = normalizeMatchText(q);
      if (!cleanNorm || cleanNorm.length < 2) return [];
      if (cleanNorm.split(' ').length > 4) return [];
      const artistJson = await fetchJsonWithTimeout<{
        data?: Array<{ id?: number; name?: string; nb_fan?: number }>;
      }>(`https://api.deezer.com/search/artist?q=${encodeURIComponent(q)}&limit=5`, 900, {
        'Accept-Language': 'en-US,en;q=0.9',
      });
      const artists = Array.isArray(artistJson?.data) ? artistJson.data : [];
      if (artists.length === 0) return [];
      const queryTokens = cleanNorm
        .split(' ')
        .filter((w) => w.length >= 2 && !['lagu', 'hits', 'terbaru', 'music', 'song'].includes(w));
      if (queryTokens.length === 0) return [];
      const matched = artists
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
            (artWords.length > 0 && artWords.every((w) => queryTokens.includes(w))) ||
            (queryTokens.every((qt) => artWords.includes(qt)) &&
              artWords.length <= queryTokens.length + 1)
          );
        })
        .sort((a, b) => {
          const aExact = normalizeMatchText(a.name || '') === cleanNorm ? 1 : 0;
          const bExact = normalizeMatchText(b.name || '') === cleanNorm ? 1 : 0;
          if (aExact !== bExact) return bExact - aExact;
          return (b.nb_fan || 0) - (a.nb_fan || 0);
        })[0];
      if (!matched?.id) return [];

      const topJson = await fetchJsonWithTimeout<{ data?: DeezerRawItem[] }>(
        `https://api.deezer.com/artist/${matched.id}/top?limit=35`,
        950,
        { 'Accept-Language': 'en-US,en;q=0.9' }
      );
      return (Array.isArray(topJson?.data) ? topJson.data : [])
        .map((it, idx) => normalizeDeezerItem(it, idx + 1))
        .filter((x): x is SearchApiItem => x !== null);
    };

    const normalizeItunesItem = (
      item: ItunesRawItem,
      storefront: 'ID' | 'US'
    ): SearchApiItem | null => {
      const title = decodePlain(item.trackName);
      const artist = decodePlain(item.artistName);
      const dur =
        typeof item.trackTimeMillis === 'number' && item.trackTimeMillis > minSearchDurSec * 1000
          ? Math.round(item.trackTimeMillis / 1000)
          : 0;
      const art = item.artworkUrl100 ? upgradeItunesArtwork(item.artworkUrl100) : '';
      if (!item.trackId || !title || !art || dur < minSearchDurSec || dur > 480) return null;
      if (isSearchSpam(title, artist || '', item.primaryGenreName || '')) return null;
      return {
        id: `itunes_${item.trackId}`,
        title,
        artist: artist || 'Artis Tidak Diketahui',
        artworkUrl: art,
        streamUrl: '',
        searchQuery: `${title} ${artist}`.trim(),
        source: 'itunes',
        duration: dur,
        officialDuration: dur,
        ...(item.primaryGenreName ? { genre: item.primaryGenreName.trim() } : {}),
        ...(item.releaseDate ? { releaseDate: item.releaseDate } : {}),
        storefront,
      };
    };

    const normalizeDeezerItem = (
      it: DeezerRawItem,
      topPosition?: number
    ): SearchApiItem | null => {
      const title = decodePlain(it.title || it.title_short || '');
      const mainArtist = decodePlain(it.artist?.name || '');
      const contributors = Array.isArray(it.contributors)
        ? it.contributors.map((c) => decodePlain(c?.name || '')).filter(Boolean)
        : [];
      const joinedArtists: string[] = [];
      for (const name of [mainArtist, ...contributors]) {
        if (name && !joinedArtists.some((u) => normalizeMatchText(u) === normalizeMatchText(name))) {
          joinedArtists.push(name);
        }
      }
      const artist = joinedArtists.join(' & ') || mainArtist;
      const dur =
        typeof it.duration === 'number' && it.duration >= minSearchDurSec && it.duration <= 480
          ? Math.round(it.duration)
          : 0;
      const art = it.album?.cover_xl || it.album?.cover_big || it.album?.cover_medium || '';
      if (!it.id || !title || !artist || !art.startsWith('https://') || dur <= 0) {
        return null;
      }
      if (isSearchSpam(title, artist, '')) return null;
      return {
        id: `deezer_${it.id}`,
        title,
        artist,
        artworkUrl: art,
        streamUrl: '',
        searchQuery: `${title} ${artist}`.trim(),
        source: 'deezer',
        duration: dur,
        officialDuration: dur,
        ...(typeof it.rank === 'number' && it.rank > 0 ? { deezerRank: Math.round(it.rank) } : {}),
        ...(typeof topPosition === 'number' && topPosition > 0
          ? { deezerTopPosition: topPosition }
          : {}),
        storefront: 'DEEZER',
      };
    };

    const fetchYtmSongs = async (): Promise<SearchApiItem[]> => {
      if (Date.now() < ytmSearchCooldownUntil) return [];
      const data = await postJsonWithTimeout<Record<string, unknown>>(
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
          params: 'EgWKAQIIAWoKEAMQBBAJEAoQBQ%3D%3D',
        },
        850,
        {
          'X-YouTube-Client-Name': '67',
          'X-YouTube-Client-Version': '1.20241127.01.00',
          Origin: 'https://music.youtube.com',
          Referer: 'https://music.youtube.com/',
        }
      );
      if (!data) {
        ytmSearchCooldownUntil = Date.now() + YT_COOLDOWN_MS;
        return [];
      }

      const out: SearchApiItem[] = [];
      const seenIds = new Set<string>();
      const visited = new Set<unknown>();

      const extractField = (field: unknown): string => {
        if (!field || typeof field !== 'object') return '';
        const rec = field as { simpleText?: string; runs?: Array<{ text?: string }> };
        if (typeof rec.simpleText === 'string') return rec.simpleText;
        if (Array.isArray(rec.runs)) return rec.runs.map((r) => r?.text || '').join('');
        return '';
      };

      const walk = (node: unknown) => {
        if (!node || typeof node !== 'object' || out.length >= 30) return;
        if (visited.has(node)) return;
        visited.add(node);
        if (Array.isArray(node)) {
          for (const item of node) {
            walk(item);
            if (out.length >= 30) break;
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
            const title = decodePlain(
              extractField(flexColumns[0]?.musicResponsiveListItemFlexColumnRenderer?.text)
            );
            const col1Runs =
              flexColumns[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
            const col2Text = extractField(
              flexColumns[2]?.musicResponsiveListItemFlexColumnRenderer?.text
            );
            const col1Text = col1Runs.map((r) => r?.text || '').join('');
            const allBullets = `${col1Text} • ${col2Text}`
              .split('•')
              .map((s) => s.trim())
              .filter(Boolean);
            const durPart = allBullets.find((b) => /^\d{1,2}:\d{2}(?::\d{2})?$/.test(b));
            const duration = durPart ? parseDurationLabel(durPart) : 0;
            const artistBullets = allBullets.filter(
              (b) =>
                !/^(song|lagu|video|single|ep|album|artist|artis)$/i.test(b) &&
                !/^\d{1,2}:\d{2}(?::\d{2})?$/.test(b) &&
                !/\b(?:plays?|views?|ditonton|diputar)\b/i.test(b)
            );
            const artist = decodePlain(artistBullets[0] || '');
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

            if (
              title &&
              artist &&
              !isSearchSpam(title, artist, '') &&
              (duration === 0 || (duration >= minSearchDurSec && duration <= 480))
            ) {
              seenIds.add(vid);
              out.push({
                id: `ytm_${vid}`,
                title,
                artist,
                artworkUrl,
                streamUrl: '',
                pipedVideoId: vid,
                candidateVideoIds: [vid],
                searchQuery: `${title} ${artist}`.trim(),
                source: 'piped',
                duration: duration || 200,
                ...(duration > 0 ? { officialDuration: duration } : {}),
                storefront: 'YTMUSIC',
              });
            }
          }
        }
        for (const val of Object.values(rec)) {
          if (val && typeof val === 'object') {
            walk(val);
            if (out.length >= 30) break;
          }
        }
      };

      walk(data);
      return out;
    };

    const fetchJioSaavnSongs = async (): Promise<SearchApiItem[]> => {
      const json = await fetchJsonWithTimeout<{
        data?: {
          results?: Array<{
            id?: string;
            name?: string;
            title?: string;
            duration?: number | string;
            year?: string;
            artists?: {
              primary?: Array<{ name?: string }>;
              featured?: Array<{ name?: string }>;
            };
            primaryArtists?: string;
            image?: Array<{ quality?: string; url?: string; link?: string }>;
          }>;
        };
      }>(`https://saavn.sumit.co/api/search/songs?query=${encodeURIComponent(q)}&limit=20`, 1000);
      const rows = Array.isArray(json?.data?.results) ? json.data.results : [];
      const out: SearchApiItem[] = [];
      for (const item of rows) {
        const id = (item.id || '').trim();
        const title = decodePlain(item.name || item.title || '');
        const primaryList = (item.artists?.primary || [])
          .map((a) => decodePlain(a.name || ''))
          .filter(Boolean);
        const featuredList = (item.artists?.featured || [])
          .map((a) => decodePlain(a.name || ''))
          .filter(Boolean);
        const allArtists: string[] = [];
        for (const name of [...primaryList, ...featuredList]) {
          if (!allArtists.some((u) => normalizeMatchText(u) === normalizeMatchText(name))) {
            allArtists.push(name);
          }
        }
        const artist = allArtists.join(' & ') || decodePlain(item.primaryArtists || '');
        const duration = Math.round(Number(item.duration || 0));
        const imgs = Array.isArray(item.image) ? item.image : [];
        const rawArt = (imgs[imgs.length - 1]?.url || imgs[imgs.length - 1]?.link || '')
          .trim()
          .replace(/^http:\/\//i, 'https://');
        if (!id || !title || !artist || !rawArt.startsWith('https://')) continue;
        if (duration < minSearchDurSec || duration > 480) continue;
        if (isSearchSpam(title, artist, '')) continue;
        out.push({
          id: `saavn_${id}`,
          jiosaavnId: id,
          title,
          artist,
          artworkUrl: rawArt,
          streamUrl: '',
          searchQuery: `${title} ${artist}`.trim(),
          source: 'itunes',
          duration,
          officialDuration: duration,
          ...(item.year && /^\d{4}$/.test(item.year) ? { releaseDate: `${item.year}-01-01` } : {}),
          storefront: 'JIOSAAVN',
        });
      }
      return out;
    };

    const fetchLrclibLyricSongs = async (): Promise<SearchApiItem[]> => {
      try {
        const qNorm = normalizeMatchText(q);
        const qWords = qNorm.split(' ').filter((w) => w.length >= 2);
        if (!qNorm || qNorm.length < 3) return [];
        const lrcUrl = new URL('/api/search', 'https://lrclib.net');
        lrcUrl.searchParams.set('q', q);
        const rows = await fetchJsonWithTimeout<
          Array<{
            trackName?: string;
            artistName?: string;
            duration?: number;
            instrumental?: boolean;
            plainLyrics?: string;
            syncedLyrics?: string;
          }>
        >(lrcUrl.toString(), 1000, { 'User-Agent': 'Soundway/1.0' });
        if (!Array.isArray(rows) || rows.length === 0) return [];
        const seen = new Set<string>();
        const hits: Array<{ title: string; artist: string; dur: number; confirmed: boolean }> = [];
        for (const row of rows) {
          const title = decodePlain(row.trackName);
          const artist = decodePlain(row.artistName);
          const dur = typeof row.duration === 'number' ? Math.round(row.duration) : 0;
          if (!title || !artist || (dur > 0 && dur < minSearchDurSec)) continue;
          if (row.instrumental && !/\binstrumental\b/i.test(qLower)) continue;
          if (isSearchSpam(title, artist, '')) continue;
          const key = `${normalizeMatchText(title)}::${normalizeMatchText(artist)}`;
          if (!key || seen.has(key)) continue;
          seen.add(key);
          const lyricBlob = normalizeMatchText(`${row.plainLyrics || ''} ${row.syncedLyrics || ''}`);
          const confirmed =
            (lyricBlob.length > 0 && lyricBlob.includes(qNorm)) ||
            (qWords.length >= 3 &&
              qWords.filter((w) => lyricBlob.includes(w)).length >= Math.ceil(qWords.length * 0.75)) ||
            normalizeMatchText(title) === qNorm;
          hits.push({ title, artist, dur, confirmed });
          if (hits.length >= 6) break;
        }
        hits.sort((a, b) => Number(b.confirmed) - Number(a.confirmed));
        const topHits = hits.slice(0, 4);
        const enriched = await Promise.allSettled(
          topHits.map(async (h) => {
            const itRes = await fetchJsonWithTimeout<{ results?: ItunesRawItem[] }>(
              `https://itunes.apple.com/search?term=${encodeURIComponent(
                `${h.title} ${h.artist}`
              )}&country=ID&media=music&entity=song&limit=3&lang=en_us`,
              850
            );
            const list = Array.isArray(itRes?.results) ? itRes.results : [];
            const mapped = list
              .map((it) => normalizeItunesItem(it, 'ID'))
              .filter((x): x is SearchApiItem => x !== null);
            const best =
              mapped.find(
                (m) => scoreStrictTrackMatch(h.title, h.artist, m.title, m.artist) >= 0
              ) || mapped[0];
            if (!best) return null;
            return { ...best, lyricMatch: h.confirmed };
          })
        );
        const out: SearchApiItem[] = [];
        for (const r of enriched) {
          if (r.status === 'fulfilled' && r.value) {
            out.push(r.value);
          }
        }
        return out;
      } catch {
        return [];
      }
    };

    const executeSearchPipeline = async (): Promise<SearchApiItem[]> => {
    const itunesIdPromise = fetchJsonWithTimeout<{ results?: ItunesRawItem[] }>(
      `https://itunes.apple.com/search?term=${encodeURIComponent(
        q
      )}&country=ID&media=music&entity=song&limit=60&lang=en_us`,
      1400
    );
    const itunesUsPromise = !wantsRegionalId
      ? fetchJsonWithTimeout<{ results?: ItunesRawItem[] }>(
          `https://itunes.apple.com/search?term=${encodeURIComponent(
            q
          )}&country=US&media=music&entity=song&limit=60&lang=en_us`,
          1400
        )
      : Promise.resolve(null);
    const deezerPromise = fetchJsonWithTimeout<{ data?: DeezerRawItem[] }>(
      `https://api.deezer.com/search/track?q=${encodeURIComponent(q)}&limit=40&order=RANKING`,
      1200,
      { 'Accept-Language': 'en-US,en;q=0.9' }
    );
    const deezerTopPromise = fetchDeezerArtistTop();
    const ytmPromise = fetchYtmSongs();
    const saavnPromise = fetchJioSaavnSongs();
    const lrclibPromise = fetchLrclibLyricSongs();

    const optionalResults: {
      deezerTop: SearchApiItem[];
      ytm: SearchApiItem[];
      saavn: SearchApiItem[];
      lrclib: SearchApiItem[];
    } = { deezerTop: [], ytm: [], saavn: [], lrclib: [] };

    const optionalTrackers = [
      deezerTopPromise.then((v) => { optionalResults.deezerTop = v; }).catch(() => {}),
      ytmPromise.then((v) => { optionalResults.ytm = v; }).catch(() => {}),
      saavnPromise.then((v) => { optionalResults.saavn = v; }).catch(() => {}),
      lrclibPromise.then((v) => { optionalResults.lrclib = v; }).catch(() => {}),
    ];

    const [itunesIdRes, itunesUsRes, deezerRes] = await Promise.allSettled([
      itunesIdPromise,
      itunesUsPromise,
      deezerPromise,
    ]);

    // Give optional enrichment a tiny grace window (120ms) after core catalogs return so fast hits join without stalling
    await Promise.race([
      Promise.allSettled(optionalTrackers),
      new Promise<void>((r) => setTimeout(r, 120)),
    ]);

    const idItems: SearchApiItem[] =
      itunesIdRes.status === 'fulfilled' && Array.isArray(itunesIdRes.value?.results)
        ? itunesIdRes.value.results
            .map((it) => normalizeItunesItem(it, 'ID'))
            .filter((x): x is SearchApiItem => x !== null)
        : [];

    let usItems: SearchApiItem[] =
      itunesUsRes.status === 'fulfilled' && Array.isArray(itunesUsRes.value?.results)
        ? itunesUsRes.value.results
            .map((it) => normalizeItunesItem(it, 'US'))
            .filter((x): x is SearchApiItem => x !== null)
        : [];

    if (wantsRegionalId && idItems.length < 25) {
      const usFallback = await fetchJsonWithTimeout<{ results?: ItunesRawItem[] }>(
        `https://itunes.apple.com/search?term=${encodeURIComponent(
          q
        )}&country=US&media=music&entity=song&limit=60&lang=en_us`,
        1600
      );
      if (Array.isArray(usFallback?.results)) {
        usItems = usFallback.results
          .map((it) => normalizeItunesItem(it, 'US'))
          .filter((x): x is SearchApiItem => x !== null);
      }
    }

    const deezerSearchItems: SearchApiItem[] =
      deezerRes.status === 'fulfilled' && Array.isArray(deezerRes.value?.data)
        ? deezerRes.value.data
            .map((it) => normalizeDeezerItem(it))
            .filter((x): x is SearchApiItem => x !== null)
        : [];

    const deezerTopItems: SearchApiItem[] = optionalResults.deezerTop;
    const ytmItems: SearchApiItem[] = optionalResults.ytm;
    const saavnItems: SearchApiItem[] = optionalResults.saavn;
    const lrclibItems: SearchApiItem[] = optionalResults.lrclib;

    const deezerById = new Map<string, SearchApiItem>();
    for (const item of [...deezerTopItems, ...deezerSearchItems]) {
      const existing = deezerById.get(item.id);
      if (!existing) {
        deezerById.set(item.id, item);
      } else {
        deezerById.set(item.id, {
          ...existing,
          ...item,
          deezerTopPosition: existing.deezerTopPosition ?? item.deezerTopPosition,
          deezerRank: Math.max(existing.deezerRank || 0, item.deezerRank || 0) || undefined,
        });
      }
    }
    const deezerItems = Array.from(deezerById.values());

    const latinPool = [...lrclibItems, ...deezerItems, ...usItems, ...idItems].filter(
      (item) => !hasCjkScript(item.title) && !hasCjkScript(item.artist)
    );

    const queryIsLatin = !hasCjkScript(q);
    const cleanedItems = [
      ...lrclibItems,
      ...deezerItems,
      ...idItems,
      ...usItems,
      ...ytmItems,
      ...saavnItems,
    ].map((item) => {
      if (!queryIsLatin) return item;
      if (!hasCjkScript(item.title) && !hasCjkScript(item.artist)) return item;
      const latinCounterpart = latinPool.find(
        (lat) =>
          lat.id === item.id ||
          (Math.abs(lat.duration - item.duration) <= 3 &&
            scoreStrictTrackMatch(lat.title, lat.artist, item.title, item.artist) >= 0)
      );
      if (latinCounterpart) {
        return {
          ...item,
          title: latinCounterpart.title,
          artist: latinCounterpart.artist,
          searchQuery: `${latinCounterpart.title} ${latinCounterpart.artist}`.trim(),
        };
      }
      return item;
    });

    const seenStorefrontIds = new Set<string>();
    const deduped = cleanedItems.filter((item) => {
      const key = `${item.storefront}::${item.id}`;
      if (seenStorefrontIds.has(key)) return false;
      seenStorefrontIds.add(key);
      return true;
    });

    if (deduped.length > 0) {
      setServerSearchCache(searchCacheKey, deduped);
    }
    return deduped;
    };

    const searchPromise = executeSearchPipeline().finally(() => {
      if (inFlightServerSearches.get(searchCacheKey) === searchPromise) {
        inFlightServerSearches.delete(searchCacheKey);
      }
    });
    inFlightServerSearches.set(searchCacheKey, searchPromise);
    const deduped = await searchPromise;
    res.json({ items: deduped });
  });

  app.get('/api/piped-search', async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (!q) {
      res.json({ items: [] });
      return;
    }
    try {
      const fastestItems = await Promise.any([
        ...PIPED_INSTANCES.map(async (base) => {
          const data = await fetchJsonWithTimeout<{ items?: unknown[] }>(
            `${base}/search?q=${encodeURIComponent(q)}&filter=music_songs`,
            RACE_TIMEOUT_MS
          );
          if (!data || !Array.isArray(data.items) || data.items.length === 0) {
            throw new Error('No piped results');
          }
          return data.items;
        }),
        ...INVIDIOUS_INSTANCES.map(async (base) => {
          const invItems = await fetchJsonWithTimeout<
            Array<{ title?: string; author?: string; videoId?: string; lengthSeconds?: number }>
          >(`${base}/api/v1/search?q=${encodeURIComponent(q)}&type=video`, RACE_TIMEOUT_MS);
          if (!Array.isArray(invItems) || invItems.length === 0) {
            throw new Error('No invidious results');
          }
          return invItems
            .filter((item) => item.videoId && item.title)
            .map((item) => ({
              url: `/watch?v=${item.videoId}`,
              title: item.title,
              uploaderName: item.author || 'YouTube Music',
              duration: item.lengthSeconds || 180,
              thumbnail: `https://i.ytimg.com/vi/${encodeURIComponent(item.videoId!)}/hqdefault.jpg`,
            }));
        }),
        (async () => {
          const ytItems = await fetchYouTubeSearchCandidates(q);
          if (ytItems.length === 0) throw new Error('No YT results');
          return ytItems.map((item) => ({
            url: `/watch?v=${item.videoId}`,
            title: item.title,
            uploaderName: item.author || 'YouTube Music',
            duration: item.duration || 180,
            thumbnail: `https://i.ytimg.com/vi/${encodeURIComponent(item.videoId)}/hqdefault.jpg`,
          }));
        })(),
      ]);
      res.json({ items: fastestItems });
    } catch {
      res.json({ items: [] });
    }
  });

  app.get('/api/piped-playlists', async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 120) : '';
    if (!q) {
      res.json({ items: [] });
      return;
    }

    try {
      const winner = await Promise.any(
        PIPED_INSTANCES.map(async (base) => {
          const data = await fetchJsonWithTimeout<{
            items?: Array<{
              url?: string;
              name?: string;
              videos?: number;
              thumbnail?: string;
            }>;
          }>(`${base}/search?q=${encodeURIComponent(q)}&filter=playlists`, 3500);
          const list = Array.isArray(data?.items) ? data.items : [];
          const normalized = list
            .map((item) => {
              const id = extractYoutubePlaylistId(item.url || '');
              return id && item.name
                ? {
                    id,
                    name: item.name.trim(),
                    videos: typeof item.videos === 'number' ? item.videos : 0,
                    url: `/playlist?list=${id}`,
                  }
                : null;
            })
            .filter((x): x is NonNullable<typeof x> => x !== null);
          if (normalized.length === 0) throw new Error('No piped playlists');
          return normalized;
        })
      );
      res.json({ items: winner });
    } catch {
      res.json({ items: [] });
    }
  });

  app.get('/api/piped-playlist/:playlistId', async (req, res) => {
    const rawId = typeof req.params.playlistId === 'string' ? req.params.playlistId.trim() : '';
    const playlistId = extractYoutubePlaylistId(rawId);
    if (!playlistId) {
      res.status(400).json({ name: '', items: [] });
      return;
    }

    const cached = playlistTrackCache.get(playlistId);
    if (cached && cached.expiresAt > Date.now() && cached.items.length > 0) {
      res.json({ name: cached.name, items: cached.items });
      return;
    }

    // 1. Try active Piped instances first
    try {
      const pipedRes = await Promise.any(
        PIPED_INSTANCES.map(async (base) => {
          const data = await fetchJsonWithTimeout<{
            name?: string;
            relatedStreams?: Array<{
              url?: string;
              title?: string;
              uploaderName?: string;
              duration?: number;
              thumbnail?: string;
            }>;
          }>(`${base}/playlists/${encodeURIComponent(playlistId)}`, 3200);
          const streams = Array.isArray(data?.relatedStreams) ? data.relatedStreams : [];
          const mapped: ParsedPlaylistTrack[] = streams
            .map((s) => {
              const m = s.url?.match(/[?&]v=([^&]+)/) || s.url?.match(/\/watch\/([^/?]+)/);
              const vid = m?.[1] || '';
              if (!vid || !s.title) return null;
              return {
                videoId: vid,
                title: s.title.trim(),
                artist: (s.uploaderName || 'YouTube Music').trim(),
                duration: typeof s.duration === 'number' ? Math.round(s.duration) : 0,
                thumbnail:
                  typeof s.thumbnail === 'string' && s.thumbnail.startsWith('https://')
                    ? s.thumbnail
                    : `https://i.ytimg.com/vi/${encodeURIComponent(vid)}/hqdefault.jpg`,
              };
            })
            .filter((x): x is ParsedPlaylistTrack => x !== null);
          if (mapped.length === 0) throw new Error('Empty Piped playlist streams');
          return { name: data?.name || '', items: mapped.slice(0, 35) };
        })
      );
      playlistTrackCache.set(playlistId, {
        ...pipedRes,
        expiresAt: Date.now() + 15 * 60 * 1000,
      });
      res.json(pipedRes);
      return;
    } catch {
      // Piped instances returned empty relatedStreams (modern YouTube lockupViewModel) -> direct YouTube playlist parse
    }

    const ytRes = await fetchYouTubePlaylistTracksDirect(playlistId);
    if (ytRes.items.length > 0) {
      playlistTrackCache.set(playlistId, {
        ...ytRes,
        expiresAt: Date.now() + 15 * 60 * 1000,
      });
    }
    res.json(ytRes);
  });

  app.get('/api/piped-streams', async (req, res) => {
    const id = typeof req.query.id === 'string' ? req.query.id.trim() : '';
    if (!id || !/^[a-zA-Z0-9_\-]{4,32}$/.test(id)) {
      res.status(400).json({ audioStreams: [] });
      return;
    }
    const result = await resolveFullAudioStreams('', '', '', id);
    res.json({
      audioStreams: result.urls.map((url) => ({ url, bitrate: 128000 })),
      videoIds: result.videoIds,
      duration: result.duration,
    });
  });

  async function handleFastStreamResolve(req: express.Request, res: express.Response): Promise<void> {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const title = typeof req.query.title === 'string' ? req.query.title.trim() : q;
    const artist = typeof req.query.artist === 'string' ? req.query.artist.trim() : '';
    const videoId = typeof req.query.videoId === 'string' ? req.query.videoId.trim() : '';
    const duration = Number(req.query.duration || 0);
    const verified = req.query.verified === '1';
    if (!q && !title && !videoId) {
      res.status(400).json({ urls: [], videoIds: [], duration: 0 });
      return;
    }
    const result = await resolveFullAudioStreams(
      q || `${artist} ${title}`.trim(),
      title,
      artist,
      videoId,
      Number.isFinite(duration) && duration > 0 ? duration : 0,
      verified
    );
    res.json(result);
  }

  app.get('/api/stream', handleFastStreamResolve);
  app.get('/api/full-stream', handleFastStreamResolve);

  interface LyricsSyncPayload {
    syncedLines: SyncedLyricLine[];
    wordTimeline: WordTimelineItem[];
    plainLyrics: string;
    trackName: string;
    artistName: string;
    matchedDuration?: number;
    instrumental: boolean;
    wordLevelSource: LyricsWordSource;
  }

  const MAX_LYRICS_SYNC_CACHE = 200;
  const LYRICS_SYNC_TTL_MS = 30 * 60 * 1000;
  const lyricsSyncCache = new Map<string, LyricsSyncPayload & { expiresAt: number }>();

  function setLyricsSyncCache(key: string, payload: LyricsSyncPayload): void {
    if (lyricsSyncCache.has(key)) lyricsSyncCache.delete(key);
    lyricsSyncCache.set(key, { ...payload, expiresAt: Date.now() + LYRICS_SYNC_TTL_MS });
    if (lyricsSyncCache.size > MAX_LYRICS_SYNC_CACHE) {
      const oldest = lyricsSyncCache.keys().next().value;
      if (oldest !== undefined) lyricsSyncCache.delete(oldest);
    }
  }

  function cleanLyricQueryParam(raw: unknown, maxLen = 160): string {
    if (typeof raw !== 'string') return '';
    return raw
      .replace(/[\r\n\t]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, maxLen);
  }

  function stripLyricNoise(raw: string): string {
    return raw
      .replace(/\(.*?\)|\[.*?\]/g, ' ')
      .replace(/\b(feat\.?|ft\.?|featuring)\b.*$/i, '')
      .replace(/\s*[-–—]\s*(single|ep|remix|live|acoustic|akustik|sped up|slowed).*$/i, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  const KRC_XOR_KEY = Buffer.from([
    64, 71, 97, 119, 94, 50, 116, 71, 81, 54, 49, 45, 206, 210, 110, 105,
  ]);

  function decodeKrcBase64Content(base64Content: string): string {
    if (!base64Content) return '';
    try {
      const rawBuf = Buffer.from(base64Content.trim(), 'base64');
      if (rawBuf.length <= 4) return '';
      // Strip 4-byte "krc1" signature before XOR + zlib inflate
      const encrypted = rawBuf.subarray(4);
      const xored = Buffer.allocUnsafe(encrypted.length);
      for (let i = 0; i < encrypted.length; i++) {
        xored[i] = encrypted[i] ^ KRC_XOR_KEY[i & 15];
      }
      const inflated = inflateSync(xored);
      return inflated.toString('utf8');
    } catch {
      return '';
    }
  }

  function normalizeKuGouDurationSec(raw: unknown): number {
    const n = typeof raw === 'number' ? raw : Number(raw);
    if (!Number.isFinite(n) || n <= 0) return 0;
    // KuGou sometimes returns duration in seconds (e.g. 288 for Dan...) instead of milliseconds
    return n > 1000 ? n / 1000 : n;
  }

  function normalizeArtistForLyricQuery(raw: string): string {
    return raw
      .replace(/\(.*?\)|\[.*?\]/g, ' ')
      .replace(/\b(feat\.?|ft\.?|featuring)\b/gi, ' ')
      .replace(/[、,&/]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function normalizeArtistForMatch(raw: string): string {
    return raw.replace(/[、]+/g, ', ').replace(/\s+/g, ' ').trim();
  }

  function countNonCreditWordLines(lines: SyncedLyricLine[]): number {
    let count = 0;
    for (const l of lines) {
      if (l.words && l.words.length > 0 && !LYRIC_CREDIT_LINE_RE_SERVER.test(l.text.trim())) {
        count += 1;
      }
    }
    return count;
  }

  const LYRIC_CREDIT_LINE_RE_SERVER =
    /^\s*(?:title|song|artist|singer|composer|composed\s+by|lyricist|lyric\s+by|lyrics?\s+by|music\s+by|written\s+by|co[-\s]?written\s+by|produced\s+by|co[-\s]?produced\s+by|prod\.?\s*by|executive\s+producer|arranged\s+by|arranger|mixed\s+by|mixing\s+by|mastered\s+by|mastering\s+by|recorded\s+by|recorded\s+at|mixed\s+at|mastered\s+at|engineered\s+by|assistant\s+engineered\s+by|recording\s+engineer|mixing\s+engineer|mastering\s+engineer|released\s+by|distributed\s+by|published\s+by|photography(?:\s+and\s+design)?\s+by|artwork(?:\s+and\s+design)?\s+by|design\s+by|cover\s+by|vocals?\s+by|background\s+vocals?|backing\s+vocals?|publisher|label|copyright|op|sp|a&r|作词|作曲|编曲|制作|制作人|词|曲|演唱|歌手|监制|混音|母带|录音|吉他|贝斯|鼓|和声|出品|发行)\s*[:：\-]/i;

  async function fetchKuGouKrcLyrics(
    cleanTitle: string,
    cleanArtist: string,
    officialDuration: number,
    rawArtist = ''
  ): Promise<{
    syncedLines: SyncedLyricLine[];
    plainLyrics: string;
    matchedDuration?: number;
    trackName?: string;
    artistName?: string;
  } | null> {
    const primaryKeyword = cleanArtist ? `${cleanArtist} - ${cleanTitle}` : cleanTitle;
    if (!primaryKeyword) return null;

    const fullArtistNorm = normalizeArtistForLyricQuery(rawArtist || cleanArtist);
    const mobileKeyword = fullArtistNorm ? `${fullArtistNorm} ${cleanTitle}` : cleanTitle;
    const durationMs = officialDuration > 20 ? Math.round(officialDuration * 1000) : 0;

    type KuGouCand = {
      id?: string;
      accesskey?: string;
      duration?: number;
      song?: string;
      singer?: string;
      score?: number;
    };

    const searchByKeywordPromise = fetchJsonWithTimeout<{ candidates?: KuGouCand[] }>(
      `http://lyrics.kugou.com/search?ver=1&man=yes&client=pc&keyword=${encodeURIComponent(
        primaryKeyword
      )}${durationMs > 0 ? `&duration=${durationMs}` : ''}`,
      2600,
      { Referer: 'http://lyrics.kugou.com/' }
    );

    // Exact studio-file hash search via mobilecdn (crucial for duets like "Die With A Smile")
    const searchByHashPromise = (async (): Promise<KuGouCand[]> => {
      const songData = await fetchJsonWithTimeout<{
        data?: {
          info?: Array<{
            hash?: string;
            songname?: string;
            singername?: string;
            duration?: number;
          }>;
        };
      }>(
        `http://mobilecdn.kugou.com/api/v3/search/song?format=json&keyword=${encodeURIComponent(
          mobileKeyword
        )}&page=1&pagesize=5`,
        4200
      );
      const infos = Array.isArray(songData?.data?.info) ? songData.data.info : [];
      if (infos.length === 0) return [];
      const bestSongs = infos
        .filter((s) => Boolean(s.hash && s.songname))
        .map((s) => {
          const songDurSec = normalizeKuGouDurationSec(s.duration);
          const matchScore = scoreStrictTrackMatch(
            cleanTitle,
            cleanArtist,
            s.songname || '',
            normalizeArtistForMatch(s.singername || '')
          );
          const durDiff =
            officialDuration > 20 && songDurSec > 20
              ? Math.abs(songDurSec - officialDuration)
              : 0;
          const withinStrict =
            officialDuration <= 20 ||
            songDurSec <= 20 ||
            isWithinStrictDurationTolerance(songDurSec, officialDuration, 6);
          return { s, songDurSec, matchScore, durDiff, withinStrict };
        })
        .filter((e) => e.withinStrict && e.matchScore >= 0)
        .sort((a, b) => b.matchScore - a.matchScore || a.durDiff - b.durDiff)
        .slice(0, 2);

      if (bestSongs.length === 0) return [];
      const hashLists = await Promise.all(
        bestSongs.map(async (e) => {
          const dMs = e.songDurSec > 20 ? Math.round(e.songDurSec * 1000) : durationMs;
          const r = await fetchJsonWithTimeout<{ candidates?: KuGouCand[] }>(
            `http://lyrics.kugou.com/search?ver=1&man=yes&client=pc&hash=${encodeURIComponent(
              e.s.hash || ''
            )}${dMs > 0 ? `&duration=${dMs}` : ''}`,
            2400,
            { Referer: 'http://lyrics.kugou.com/' }
          );
          return (Array.isArray(r?.candidates) ? r.candidates : []).map((c) => ({
            ...c,
            duration: c.duration ?? (e.songDurSec > 20 ? Math.round(e.songDurSec * 1000) : undefined),
            song: c.song || e.s.songname,
            singer: c.singer || e.s.singername,
          }));
        })
      );
      return hashLists.flat();
    })();

    const [kwRes, hashCands] = await Promise.all([searchByKeywordPromise, searchByHashPromise]);
    const kwCands = Array.isArray(kwRes?.candidates) ? kwRes.candidates : [];

    // Deduplicate candidates by id+accesskey while prioritizing exact hash matches
    const seenKeys = new Set<string>();
    const combined: Array<KuGouCand & { fromHash: boolean }> = [];
    for (const c of hashCands) {
      if (!c.id || !c.accesskey) continue;
      const k = `${c.id}:${c.accesskey}`;
      if (seenKeys.has(k)) continue;
      seenKeys.add(k);
      combined.push({ ...c, fromHash: true });
    }
    for (const c of kwCands) {
      if (!c.id || !c.accesskey) continue;
      const k = `${c.id}:${c.accesskey}`;
      if (seenKeys.has(k)) continue;
      seenKeys.add(k);
      combined.push({ ...c, fromHash: false });
    }
    if (combined.length === 0) return null;

    const scoredCandidates = combined
      .map((c) => {
        const candDurSec = normalizeKuGouDurationSec(c.duration);
        const matchScore = scoreStrictTrackMatch(
          cleanTitle,
          cleanArtist,
          c.song || cleanTitle,
          normalizeArtistForMatch(c.singer || cleanArtist)
        );
        const durDiff =
          officialDuration > 20 && candDurSec > 20 ? Math.abs(candDurSec - officialDuration) : 0;
        const withinStrict =
          officialDuration <= 20 ||
          candDurSec <= 20 ||
          isWithinStrictDurationTolerance(candDurSec, officialDuration, 6);
        return { cand: c, candDurSec, matchScore, durDiff, withinStrict };
      })
      .filter((entry) => entry.withinStrict && entry.matchScore >= 0)
      .sort(
        (a, b) =>
          Number(b.cand.fromHash) - Number(a.cand.fromHash) ||
          a.durDiff - b.durDiff ||
          b.matchScore - a.matchScore
      );

    let bestResult: {
      syncedLines: SyncedLyricLine[];
      plainLyrics: string;
      matchedDuration?: number;
      trackName?: string;
      artistName?: string;
      wordLineCount: number;
      durDiff: number;
    } | null = null;

    for (const entry of scoredCandidates.slice(0, 3)) {
      const cand = entry.cand;
      if (!cand.id || !cand.accesskey) continue;
      const dlUrl = `http://lyrics.kugou.com/download?ver=1&client=pc&id=${encodeURIComponent(
        cand.id
      )}&accesskey=${encodeURIComponent(cand.accesskey)}&fmt=krc`;
      const dlData = await fetchJsonWithTimeout<{ content?: string; fmt?: string }>(dlUrl, 2600, {
        Referer: 'http://lyrics.kugou.com/',
      });
      const decodedKrc = dlData?.content ? decodeKrcBase64Content(dlData.content) : '';
      if (!decodedKrc) continue;
      const rawKrcLines = parseKrcLyrics(decodedKrc);
      const krcLines = filterMandarinLyricLines(rawKrcLines, cleanTitle, cleanArtist).filter(
        (l) => !LYRIC_CREDIT_LINE_RE_SERVER.test(l.text.trim())
      );
      const wordLineCount = countNonCreditWordLines(krcLines);
      if (krcLines.length >= 3 && wordLineCount >= 2) {
        const current = {
          syncedLines: krcLines,
          plainLyrics: filterMandarinPlainLyrics(
            krcLines.map((l) => l.text).join('\n'),
            cleanTitle,
            cleanArtist
          ),
          matchedDuration: entry.candDurSec > 20 ? Math.round(entry.candDurSec) : undefined,
          trackName: cand.song || cleanTitle,
          artistName: normalizeArtistForMatch(cand.singer || cleanArtist),
          wordLineCount,
          durDiff: entry.durDiff,
        };
        if (
          !bestResult ||
          (current.durDiff < bestResult.durDiff - 1.5 && current.wordLineCount >= 4) ||
          (Math.abs(current.durDiff - bestResult.durDiff) <= 1.5 &&
            current.wordLineCount > bestResult.wordLineCount)
        ) {
          bestResult = current;
        }
        // Fast exit when we already got a strong hash-matched word-synced KRC
        if (entry.cand.fromHash && wordLineCount >= 8 && entry.durDiff <= 2.5) {
          break;
        }
      }
    }

    if (!bestResult) return null;
    return {
      syncedLines: bestResult.syncedLines,
      plainLyrics: bestResult.plainLyrics,
      matchedDuration: bestResult.matchedDuration,
      trackName: bestResult.trackName,
      artistName: bestResult.artistName,
    };
  }

  async function fetchNetEaseYrcLyrics(
    cleanTitle: string,
    cleanArtist: string,
    officialDuration: number,
    rawArtist = ''
  ): Promise<{
    syncedLines: SyncedLyricLine[];
    plainLyrics: string;
    matchedDuration?: number;
    trackName?: string;
    artistName?: string;
    source: 'yrc' | 'lrc';
  } | null> {
    const artistPart = normalizeArtistForLyricQuery(rawArtist || cleanArtist) || cleanArtist;
    const query = `${artistPart} ${cleanTitle}`.trim();
    if (!query) return null;

    // Use /api/cloudsearch/pc (returns plain JSON; /api/search/get/web returns encrypted hex)
    const searchData = await fetchJsonWithTimeout<{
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
      2800,
      {
        Referer: 'https://music.163.com/',
        'Accept-Language': 'en-US,en;q=0.9,id;q=0.8',
      }
    );

    const songs = searchData?.result?.songs;
    if (!Array.isArray(songs) || songs.length === 0) return null;

    const scoredSongs = songs
      .filter((s) => typeof s.id === 'number' && s.id > 0 && typeof s.name === 'string')
      .map((s) => {
        const artistArr = Array.isArray(s.ar) ? s.ar : Array.isArray(s.artists) ? s.artists : [];
        const songArtist = artistArr.map((a) => a.name || '').filter(Boolean).join(', ');
        const rawDurMs = typeof s.dt === 'number' && s.dt > 0 ? s.dt : typeof s.duration === 'number' ? s.duration : 0;
        const songDurSec = rawDurMs > 1000 ? rawDurMs / 1000 : rawDurMs;
        const matchScore = scoreStrictTrackMatch(
          cleanTitle,
          cleanArtist,
          s.name || '',
          songArtist
        );
        const durDiff =
          officialDuration > 20 && songDurSec > 20
            ? Math.abs(songDurSec - officialDuration)
            : 0;
        const withinStrict =
          officialDuration <= 20 ||
          songDurSec <= 20 ||
          isWithinStrictDurationTolerance(songDurSec, officialDuration, 6);
        return { song: s, songArtist, songDurSec, matchScore, durDiff, withinStrict };
      })
      .filter((entry) => entry.matchScore >= 0 && entry.withinStrict)
      .sort((a, b) => a.durDiff - b.durDiff || b.matchScore - a.matchScore);

    let lrcFallback: {
      syncedLines: SyncedLyricLine[];
      plainLyrics: string;
      matchedDuration?: number;
      trackName?: string;
      artistName?: string;
      source: 'lrc';
    } | null = null;

    for (const best of scoredSongs.slice(0, 2)) {
      if (!best?.song?.id) continue;
      const lyricData = await fetchJsonWithTimeout<{
        yrc?: { lyric?: string };
        lrc?: { lyric?: string };
      }>(
        `https://music.163.com/api/song/lyric?id=${encodeURIComponent(String(best.song.id))}&lv=1&yv=1`,
        2600,
        {
          Referer: 'https://music.163.com/',
          'Accept-Language': 'en-US,en;q=0.9,id;q=0.8',
        }
      );

      // Strictly use original-language lyric fields (yrc.lyric / lrc.lyric) and NEVER tlyric / ytlrc
      const yrcRaw = lyricData?.yrc?.lyric || '';
      if (yrcRaw) {
        const yrcLines = filterMandarinLyricLines(
          parseYrcLyrics(yrcRaw),
          cleanTitle,
          cleanArtist
        ).filter((l) => !LYRIC_CREDIT_LINE_RE_SERVER.test(l.text.trim()));
        if (yrcLines.length >= 3 && countNonCreditWordLines(yrcLines) >= 2) {
          return {
            syncedLines: yrcLines,
            plainLyrics: filterMandarinPlainLyrics(
              yrcLines.map((l) => l.text).join('\n'),
              cleanTitle,
              cleanArtist
            ),
            matchedDuration: best.songDurSec > 20 ? Math.round(best.songDurSec) : undefined,
            trackName: best.song.name || cleanTitle,
            artistName: best.songArtist || cleanArtist,
            source: 'yrc',
          };
        }
      }

      if (!lrcFallback) {
        const lrcRaw = lyricData?.lrc?.lyric || '';
        if (lrcRaw) {
          const lrcLines = filterMandarinLyricLines(
            parseLrcLyrics(lrcRaw),
            cleanTitle,
            cleanArtist
          ).filter((l) => !LYRIC_CREDIT_LINE_RE_SERVER.test(l.text.trim()));
          if (lrcLines.length >= 3) {
            const lrcHasEnhanced = countNonCreditWordLines(lrcLines) >= 2;
            if (lrcHasEnhanced) {
              return {
                syncedLines: lrcLines,
                plainLyrics: filterMandarinPlainLyrics(
                  lrcLines.map((l) => l.text).join('\n'),
                  cleanTitle,
                  cleanArtist
                ),
                matchedDuration: best.songDurSec > 20 ? Math.round(best.songDurSec) : undefined,
                trackName: best.song.name || cleanTitle,
                artistName: best.songArtist || cleanArtist,
                source: 'yrc',
              };
            }
            lrcFallback = {
              syncedLines: lrcLines,
              plainLyrics: filterMandarinPlainLyrics(
                lrcLines.map((l) => l.text).join('\n'),
                cleanTitle,
                cleanArtist
              ),
              matchedDuration: best.songDurSec > 20 ? Math.round(best.songDurSec) : undefined,
              trackName: best.song.name || cleanTitle,
              artistName: best.songArtist || cleanArtist,
              source: 'lrc',
            };
          }
        }
      }
    }

    return lrcFallback;
  }

  async function fetchLrclibLyricsServer(
    cleanTitle: string,
    cleanArtist: string,
    officialDuration: number
  ): Promise<LrclibRecord | null> {
    const getUrl =
      cleanTitle && cleanArtist
        ? `https://lrclib.net/api/get?artist_name=${encodeURIComponent(
            cleanArtist
          )}&track_name=${encodeURIComponent(cleanTitle)}${
            officialDuration > 20 ? `&duration=${Math.round(officialDuration)}` : ''
          }`
        : '';

    let exactRes = getUrl ? await fetchJsonWithTimeout<LrclibRecord>(getUrl, 4500) : null;
    if (!exactRes && getUrl) {
      exactRes = await fetchJsonWithTimeout<LrclibRecord>(getUrl, 3500);
    }
    if (exactRes && isStrictLyricRecordMatch(exactRes, cleanTitle, cleanArtist, officialDuration)) {
      const exactParsed = exactRes.syncedLyrics ? parseLrcLyrics(exactRes.syncedLyrics) : [];
      const exactRefDur = officialDuration > 20 ? officialDuration : exactRes.duration || 0;
      const exactLastTime = exactParsed.length > 0 ? exactParsed[exactParsed.length - 1].time : 0;
      const exactDeadTail =
        exactParsed.length >= 3 &&
        exactRefDur > 90 &&
        exactRefDur - exactLastTime > 60 &&
        exactLastTime / exactRefDur < 0.78;
      if (!exactDeadTail) {
        return exactRes;
      }
    }

    const searchParams = new URLSearchParams({ track_name: cleanTitle });
    if (cleanArtist) searchParams.set('artist_name', cleanArtist);

    const searchRes = await fetchJsonWithTimeout<LrclibRecord[]>(
      `https://lrclib.net/api/search?${searchParams.toString()}`,
      4500
    );

    const pool = Array.isArray(searchRes) ? searchRes : [];
    return pickBestSearchMatch(pool, cleanTitle, cleanArtist, officialDuration);
  }

  async function handleLyricsSync(req: express.Request, res: express.Response): Promise<void> {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
      string,
      unknown
    >;
    const rawTitle = cleanLyricQueryParam(body.title ?? req.query.title);
    const rawArtist = cleanLyricQueryParam(body.artist ?? req.query.artist);
    const parsedDur = Number(body.duration ?? req.query.duration ?? 0);
    const officialDuration =
      Number.isFinite(parsedDur) && parsedDur > 20 && parsedDur <= 3600
        ? Math.round(parsedDur)
        : 0;

    if (!rawTitle) {
      res.status(400).json({
        syncedLines: [],
        wordTimeline: [],
        plainLyrics: '',
        trackName: '',
        artistName: '',
        instrumental: false,
        wordLevelSource: 'none',
      });
      return;
    }

    const cleanTitle = stripLyricNoise(rawTitle) || rawTitle;
    const cleanArtist =
      stripLyricNoise(rawArtist.split(/,|&|\/|、|\bfeat\.?\b|\bft\.?\b|\bx\b/i)[0] || rawArtist) ||
      rawArtist;
    const cacheKey = `v2::${cleanTitle.toLowerCase()}::${cleanArtist.toLowerCase()}::${officialDuration}`;

    const cached = lyricsSyncCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      const { expiresAt: _exp, ...payload } = cached;
      res.json(payload);
      return;
    }

    const [krcSettled, yrcSettled, lrclibSettled] = await Promise.allSettled([
      fetchKuGouKrcLyrics(cleanTitle, cleanArtist, officialDuration, rawArtist),
      fetchNetEaseYrcLyrics(cleanTitle, cleanArtist, officialDuration, rawArtist),
      fetchLrclibLyricsServer(cleanTitle, cleanArtist, officialDuration),
    ]);

    const krcRes = krcSettled.status === 'fulfilled' ? krcSettled.value : null;
    const neteaseRes = yrcSettled.status === 'fulfilled' ? yrcSettled.value : null;
    const lrclibRecord = lrclibSettled.status === 'fulfilled' ? lrclibSettled.value : null;
    const compactLyricNorm = (s: string): string =>
      s
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '');

    const lyricTokenSet = (s: string): Set<string> =>
      new Set(
        s
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase()
          .replace(/[^a-z0-9\s]/g, ' ')
          .split(/\s+/)
          .filter((tok) => tok.length >= 2)
      );

    const tokenJaccard = (a: string, b: string): number => {
      const sa = lyricTokenSet(a);
      const sb = lyricTokenSet(b);
      if (sa.size < 2 || sb.size < 2) return 0;
      let inter = 0;
      for (const t of sa) {
        if (sb.has(t)) inter += 1;
      }
      return inter / Math.max(1, sa.size + sb.size - inter);
    };

    const titleCompact = compactLyricNorm(cleanTitle);
    const rawTitleCompact = compactLyricNorm(stripLyricNoise(rawTitle) || rawTitle);
    const artistCompact = compactLyricNorm(cleanArtist);
    const fullArtistCompact = compactLyricNorm(rawArtist);

    const isTitleArtistCreditLine = (text: string): boolean => {
      const trimmed = (text || '').trim();
      if (!trimmed) return true;
      if (LYRIC_CREDIT_LINE_RE_SERVER.test(trimmed)) return true;
      const lineCompact = compactLyricNorm(trimmed);
      if (!lineCompact) return true;
      const candidates = new Set<string>();
      for (const t of [titleCompact, rawTitleCompact]) {
        if (!t) continue;
        for (const a of [artistCompact, fullArtistCompact]) {
          if (!a) continue;
          candidates.add(`${t}${a}`);
          candidates.add(`${a}${t}`);
        }
      }
      if (candidates.has(lineCompact)) return true;
      if (
        (trimmed.includes('-') || trimmed.includes('–') || trimmed.includes('—')) &&
        titleCompact.length >= 2 &&
        artistCompact.length >= 2 &&
        lineCompact.includes(titleCompact) &&
        lineCompact.includes(artistCompact) &&
        lineCompact.length <= titleCompact.length + artistCompact.length + 18
      ) {
        return true;
      }
      return false;
    };

    const stripLeadingTitleCreditLines = (lines: SyncedLyricLine[]): SyncedLyricLine[] => {
      if (lines.length <= 1) return lines;
      let startIdx = 0;
      while (
        startIdx < Math.min(18, lines.length - 1) &&
        (LYRIC_CREDIT_LINE_RE_SERVER.test(lines[startIdx].text.trim()) ||
          (lines[startIdx].time <= 25.0 && isTitleArtistCreditLine(lines[startIdx].text)))
      ) {
        startIdx += 1;
      }
      return startIdx > 0 ? lines.slice(startIdx) : lines;
    };

    const stripLeadingPlainCreditLines = (plain: string): string => {
      if (!plain) return '';
      const rawLines = plain.split(/\r?\n/);
      let startIdx = 0;
      while (
        startIdx < Math.min(18, rawLines.length - 1) &&
        isTitleArtistCreditLine(rawLines[startIdx])
      ) {
        startIdx += 1;
      }
      return startIdx > 0 ? rawLines.slice(startIdx).join('\n').trim() : plain;
    };

    const shiftSyncedLines = (lines: SyncedLyricLine[], deltaSec: number): SyncedLyricLine[] =>
      lines.map((line) => ({
        ...line,
        time: Math.max(0, Number((line.time + deltaSec).toFixed(3))),
        ...(line.words && line.words.length > 0
          ? {
              words: line.words.map((w) => {
                const startTime = Math.max(0, Number((w.startTime + deltaSec).toFixed(3)));
                const endTime = Math.max(
                  startTime + 0.04,
                  Number((w.endTime + deltaSec).toFixed(3))
                );
                return {
                  ...w,
                  startTime,
                  endTime,
                  ...(Array.isArray(w.syllables) && w.syllables.length > 0
                    ? {
                        syllables: w.syllables.map((s) => {
                          const ss = Math.max(0, Number((s.startTime + deltaSec).toFixed(3)));
                          const se = Math.max(
                            ss + 0.02,
                            Number((s.endTime + deltaSec).toFixed(3))
                          );
                          return {
                            ...s,
                            startTime: ss,
                            endTime: Math.min(endTime, se),
                          };
                        }),
                      }
                    : {}),
                };
              }),
            }
          : {}),
      }));

    const medianOf = (arr: number[]): number => {
      const s = [...arr].sort((a, b) => a - b);
      const mid = Math.floor(s.length / 2);
      return s.length % 2 === 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
    };

    const computeOffsetVsReference = (
      candLines: SyncedLyricLine[],
      refLines: SyncedLyricLine[]
    ): {
      matchedPairs: number;
      medianSignedOffset: number;
      medianAbsOffset: number;
      medianAbsResidual: number;
      halfDrift: number;
    } | null => {
      const diffs: number[] = [];
      let lastRefIdx = 0;
      for (const cand of candLines) {
        const cn = compactLyricNorm(cand.text);
        if (cn.length < 6) continue;
        const maxRefIdx = Math.min(refLines.length - 1, lastRefIdx + 8);
        for (let ri = lastRefIdx; ri <= maxRefIdx; ri++) {
          const refText = refLines[ri].text;
          const rn = compactLyricNorm(refText);
          if (rn.length < 6) continue;
          const isMatch =
            cn === rn ||
            (cn.length >= 10 &&
              rn.length >= 10 &&
              (cn.includes(rn) || rn.includes(cn)) &&
              Math.min(cn.length, rn.length) / Math.max(cn.length, rn.length) >= 0.78) ||
            tokenJaccard(cand.text, refText) >= 0.72;
          if (isMatch) {
            diffs.push(cand.time - refLines[ri].time);
            lastRefIdx = ri + 1;
            break;
          }
        }
        if (diffs.length >= 18) break;
      }
      if (diffs.length === 0) return null;
      const medianSignedOffset = medianOf(diffs);
      const medianAbsOffset = medianOf(diffs.map((d) => Math.abs(d)));
      const medianAbsResidual = medianOf(diffs.map((d) => Math.abs(d - medianSignedOffset)));
      let halfDrift = 0;
      if (diffs.length >= 6) {
        const split = Math.floor(diffs.length / 2);
        halfDrift = Math.abs(medianOf(diffs.slice(0, split)) - medianOf(diffs.slice(split)));
      }
      return {
        matchedPairs: diffs.length,
        medianSignedOffset,
        medianAbsOffset,
        medianAbsResidual,
        halfDrift,
      };
    };

    const krcLinesRaw = krcRes
      ? stripLeadingTitleCreditLines(filterMandarinLyricLines(krcRes.syncedLines, rawTitle, rawArtist))
      : [];
    const neteaseLinesRaw = neteaseRes
      ? stripLeadingTitleCreditLines(
          filterMandarinLyricLines(neteaseRes.syncedLines, rawTitle, rawArtist)
        )
      : [];
    const lrclibLines = lrclibRecord?.syncedLyrics
      ? stripLeadingTitleCreditLines(
          filterMandarinLyricLines(parseLrcLyrics(lrclibRecord.syncedLyrics), rawTitle, rawArtist)
        )
      : [];
    const lrclibPlainClean = stripLeadingPlainCreditLines(
      filterMandarinPlainLyrics(lrclibRecord?.plainLyrics || '', rawTitle, rawArtist)
    );
    const lrclibHasEnhanced = lrclibLines.some((l) => Boolean(l.words && l.words.length > 0));
    const hasDeadTailMismatch = (lines: SyncedLyricLine[], claimedDur: number): boolean => {
      if (lines.length < 3 || !Number.isFinite(claimedDur) || claimedDur <= 90) return false;
      const lastTime = lines[lines.length - 1].time;
      return claimedDur - lastTime > 60 && lastTime / claimedDur < 0.78;
    };
    const lrclibClaimedDur =
      officialDuration > 20
        ? officialDuration
        : typeof lrclibRecord?.duration === 'number' && lrclibRecord.duration > 20
        ? lrclibRecord.duration
        : 0;
    const lrclibDeadTail = hasDeadTailMismatch(lrclibLines, lrclibClaimedDur);
    const lrclibDurValid =
      !lrclibDeadTail &&
      (officialDuration <= 20 ||
        !lrclibRecord?.duration ||
        lrclibRecord.duration <= 20 ||
        isWithinStrictDurationTolerance(lrclibRecord.duration, officialDuration, 4));
    const hasTrustedLrclibRef = lrclibDurValid && lrclibLines.length >= 3;

    const reconcileWithLrclib = (
      candLines: SyncedLyricLine[]
    ): { accepted: true; lines: SyncedLyricLine[] } | { accepted: false } => {
      if (candLines.length === 0) return { accepted: false };
      if (!hasTrustedLrclibRef) return { accepted: true, lines: candLines };
      const cmp = computeOffsetVsReference(candLines, lrclibLines);
      if (cmp && cmp.matchedPairs >= 2) {
        // Reject songs with noticeable mid-song tempo/edit drift (wrong version / live / remix)
        if (cmp.matchedPairs >= 6 && cmp.halfDrift > 1.0) {
          return { accepted: false };
        }
        // Within 0.6s of crowdsourced LRCLIB -> keep curated KRC/YRC millisecond word timing untouched
        if (cmp.medianAbsOffset <= 0.6 && cmp.medianAbsResidual <= 0.75) {
          return { accepted: true, lines: candLines };
        }
        // Consistent constant intro/padding offset -> shift whole track + all syllables accurately
        const isConsistentConstantShift =
          cmp.matchedPairs >= 4 &&
          cmp.medianAbsOffset <= 12 &&
          cmp.medianAbsResidual <= 0.55 &&
          cmp.halfDrift <= 0.85;
        if (isConsistentConstantShift) {
          return { accepted: true, lines: shiftSyncedLines(candLines, -cmp.medianSignedOffset) };
        }
        if (cmp.medianAbsOffset > 1.5) {
          return { accepted: false };
        }
        return { accepted: true, lines: candLines };
      }
      // If we couldn't match at least 2 lines and the first lyric time differs dramatically, prefer LRCLIB
      if (Math.abs(candLines[0].time - lrclibLines[0].time) > 3.0) {
        return { accepted: false };
      }
      return { accepted: true, lines: candLines };
    };

    const krcReconciled = krcLinesRaw.length > 0 ? reconcileWithLrclib(krcLinesRaw) : null;
    const neteaseYrcReconciled =
      neteaseRes && neteaseRes.source === 'yrc' && neteaseLinesRaw.length > 0
        ? reconcileWithLrclib(neteaseLinesRaw)
        : null;

    let chosenLines: SyncedLyricLine[] = [];
    let chosenPlain = '';
    let chosenMatchedDur: number | undefined;
    let chosenSource: LyricsWordSource = 'none';
    let trackName = cleanTitle;
    let artistName = cleanArtist;
    const instrumental = Boolean(lrclibRecord?.instrumental);

    // Source 1A: KuGou KRC real syllable timestamps (verified & aligned against LRCLIB studio timing)
    if (krcRes && krcReconciled?.accepted && krcReconciled.lines.length > 0) {
      chosenLines = krcReconciled.lines;
      chosenPlain = stripLeadingPlainCreditLines(
        filterMandarinPlainLyrics(lrclibPlainClean || krcRes.plainLyrics, rawTitle, rawArtist)
      );
      chosenMatchedDur =
        krcRes.matchedDuration ??
        (typeof lrclibRecord?.duration === 'number' && lrclibRecord.duration > 20
          ? lrclibRecord.duration
          : undefined);
      chosenSource = 'krc';
      trackName = krcRes.trackName || lrclibRecord?.trackName || cleanTitle;
      artistName = krcRes.artistName || lrclibRecord?.artistName || cleanArtist;
    }
    // Source 1B: NetEase YRC real syllable/word timestamps (verified & aligned against LRCLIB studio timing)
    else if (
      neteaseRes &&
      neteaseRes.source === 'yrc' &&
      neteaseYrcReconciled?.accepted &&
      neteaseYrcReconciled.lines.length > 0
    ) {
      chosenLines = neteaseYrcReconciled.lines;
      chosenPlain = stripLeadingPlainCreditLines(
        filterMandarinPlainLyrics(lrclibPlainClean || neteaseRes.plainLyrics, rawTitle, rawArtist)
      );
      chosenMatchedDur =
        neteaseRes.matchedDuration ??
        (typeof lrclibRecord?.duration === 'number' && lrclibRecord.duration > 20
          ? lrclibRecord.duration
          : undefined);
      chosenSource = 'yrc';
      trackName = lrclibRecord?.trackName || neteaseRes.trackName || cleanTitle;
      artistName = lrclibRecord?.artistName || neteaseRes.artistName || cleanArtist;
    }
    // Source 2: LRCLIB Enhanced LRC (<mm:ss.xx>) within strict duration tolerance
    else if (lrclibHasEnhanced && lrclibDurValid && lrclibLines.length > 0) {
      chosenLines = lrclibLines;
      chosenPlain = lrclibPlainClean;
      chosenMatchedDur =
        typeof lrclibRecord?.duration === 'number' && lrclibRecord.duration > 20
          ? lrclibRecord.duration
          : undefined;
      chosenSource = 'enhanced_lrc';
      trackName = lrclibRecord?.trackName || cleanTitle;
      artistName = lrclibRecord?.artistName || cleanArtist;
    }
    // Source 3: LRCLIB exact studio Line-Only LRC (strictly whole lines, ZERO guessed per-word timestamps)
    else if (lrclibLines.length > 0 && !lrclibDeadTail) {
      chosenLines = lrclibLines.map((l) => ({ time: l.time, text: l.text }));
      chosenPlain = lrclibPlainClean;
      chosenMatchedDur =
        typeof lrclibRecord?.duration === 'number' && lrclibRecord.duration > 20
          ? lrclibRecord.duration
          : undefined;
      chosenSource = 'line_sync';
      trackName = lrclibRecord?.trackName || cleanTitle;
      artistName = lrclibRecord?.artistName || cleanArtist;
    } else if (neteaseRes && neteaseLinesRaw.length > 0) {
      chosenLines = neteaseLinesRaw.map((l) => ({ time: l.time, text: l.text }));
      chosenPlain = stripLeadingPlainCreditLines(
        filterMandarinPlainLyrics(neteaseRes.plainLyrics, rawTitle, rawArtist)
      );
      chosenMatchedDur = neteaseRes.matchedDuration;
      chosenSource = 'line_sync';
      trackName = neteaseRes.trackName || cleanTitle;
      artistName = neteaseRes.artistName || cleanArtist;
    } else if (lrclibPlainClean) {
      chosenPlain = lrclibPlainClean;
      chosenMatchedDur =
        typeof lrclibRecord?.duration === 'number' && lrclibRecord.duration > 20
          ? lrclibRecord.duration
          : undefined;
      trackName = lrclibRecord?.trackName || cleanTitle;
      artistName = lrclibRecord?.artistName || cleanArtist;
    }

    const timeline = buildServerWordTimeline(
      chosenLines,
      chosenMatchedDur || (officialDuration > 20 ? officialDuration : undefined)
    );

    const payload: LyricsSyncPayload = {
      syncedLines: timeline.syncedLines,
      wordTimeline: timeline.wordTimeline,
      plainLyrics: chosenPlain,
      trackName,
      artistName,
      ...(chosenMatchedDur ? { matchedDuration: chosenMatchedDur } : {}),
      instrumental,
      wordLevelSource:
        timeline.syncedLines.length > 0
          ? chosenSource !== 'none'
            ? chosenSource
            : timeline.hasEnhancedWords
            ? 'enhanced_lrc'
            : 'line_sync'
          : 'none',
    };

    if (payload.syncedLines.length > 0 || payload.plainLyrics || payload.instrumental) {
      setLyricsSyncCache(cacheKey, payload);
    }

    res.json(payload);
  }

  app.post('/api/lyrics-sync', handleLyricsSync);
  app.get('/api/lyrics-sync', handleLyricsSync);

  // Audio stream proxy with strict host/redirect validation, HTTP Range (206) & backpressure support
  app.options('/api/audio-proxy', (_req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Range, Content-Type');
    res.status(204).end();
  });

  app.get('/api/audio-proxy', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    const initialTarget = isAllowedExternalAudioUrl(rawUrl);
    if (!initialTarget) {
      res.status(400).json({ error: 'Invalid or unsupported audio URL' });
      return;
    }

    res.setTimeout(0);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20000);
    let clientClosed = false;
    req.on('close', () => {
      clientClosed = true;
      controller.abort();
    });

    try {
      const rangeHdr =
        typeof req.headers.range === 'string' && req.headers.range.trim()
          ? req.headers.range.trim()
          : undefined;
      const headers = getAudioUpstreamHeaders(initialTarget, rangeHdr);

      let currentTarget: URL = initialTarget;
      let upstream: Response | null = null;
      for (let hop = 0; hop < 4; hop++) {
        const candidateRes = await fetch(currentTarget.toString(), {
          headers,
          signal: controller.signal,
          redirect: 'manual',
        });
        if (
          candidateRes.status >= 300 &&
          candidateRes.status < 400 &&
          candidateRes.headers.get('location')
        ) {
          const nextRaw = new URL(
            candidateRes.headers.get('location') as string,
            currentTarget
          ).toString();
          const validatedNext = isAllowedExternalAudioUrl(nextRaw);
          if (!validatedNext) {
            clearTimeout(timeout);
            res.status(400).json({ error: 'Blocked redirect audio host' });
            return;
          }
          currentTarget = validatedNext;
          continue;
        }
        upstream = candidateRes;
        break;
      }
      clearTimeout(timeout);

      if (!upstream) {
        res.status(502).json({ error: 'Upstream stream redirect limit exceeded' });
        return;
      }

      if (!upstream.ok && upstream.status !== 206) {
        upstream.body?.cancel().catch(() => {});
        res.status(upstream.status).end();
        return;
      }

      const rawContentType = upstream.headers.get('content-type') || 'audio/mp4';
      const lowerCt = rawContentType.toLowerCase();
      const isHlsPlaylist =
        lowerCt.includes('mpegurl') || currentTarget.pathname.toLowerCase().includes('.m3u8');

      if (
        lowerCt.includes('text/html') ||
        lowerCt.includes('application/json') ||
        lowerCt.includes('application/xml')
      ) {
        upstream.body?.cancel().catch(() => {});
        res.status(502).json({ error: 'Upstream returned non-audio payload' });
        return;
      }

      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges');

      // Rewrite HLS .m3u8 playlists so init.mp4, keys, and every segment also flow through /api/audio-proxy with CORS headers
      if (isHlsPlaylist) {
        const playlistText = await upstream.text();
        if (!playlistText || !playlistText.trimStart().startsWith('#EXTM3U')) {
          res.status(502).json({ error: 'Invalid HLS playlist payload' });
          return;
        }
        const wrapHlsUrl = (rawRef: string): string => {
          try {
            const abs = new URL(rawRef.trim(), currentTarget).toString();
            if (!isAllowedExternalAudioUrl(abs)) return '';
            return `/api/audio-proxy?url=${encodeURIComponent(abs)}`;
          } catch {
            return '';
          }
        };
        const rewritten = playlistText
          .split(/\r?\n/)
          .map((line) => {
            const trimmed = line.trim();
            if (!trimmed) return line;
            if (trimmed.startsWith('#')) {
              return line.replace(/URI="([^"]+)"/g, (_match, ref: string) => {
                const proxied = wrapHlsUrl(ref);
                return proxied ? `URI="${proxied}"` : _match;
              });
            }
            const proxiedSeg = wrapHlsUrl(trimmed);
            return proxiedSeg || line;
          })
          .join('\n');

        res.setHeader('Cache-Control', 'private, max-age=120');
        res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
        res.status(200).send(rewritten);
        return;
      }

      const contentLength = upstream.headers.get('content-length');
      const contentRange = upstream.headers.get('content-range');
      if (contentLength !== null && Number(contentLength) === 0) {
        upstream.body?.cancel().catch(() => {});
        res.status(502).json({ error: 'Upstream returned empty 0-byte audio stream' });
        return;
      }

      const responseContentType =
        isBilibiliAudioHost(currentTarget.hostname) && lowerCt.startsWith('video/mp4')
          ? 'audio/mp4'
          : rawContentType;
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.setHeader('Content-Type', responseContentType);
      res.setHeader('Accept-Ranges', 'bytes');
      if (contentLength) res.setHeader('Content-Length', contentLength);
      if (contentRange) res.setHeader('Content-Range', contentRange);

      const responseStatus = contentRange && upstream.status === 200 ? 206 : upstream.status;
      res.status(responseStatus);
      if (!upstream.body) {
        res.end();
        return;
      }

      const reader = upstream.body.getReader();
      const cancelReader = () => {
        reader.cancel().catch(() => {});
      };
      req.on('close', cancelReader);

      try {
        while (!clientClosed) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value && value.byteLength > 0 && !clientClosed) {
            const canContinue = res.write(Buffer.from(value));
            if (!canContinue && !clientClosed) {
              await once(res, 'drain', { signal: controller.signal });
            }
          }
        }
      } finally {
        req.off('close', cancelReader);
      }

      if (!clientClosed && !res.writableEnded) {
        res.end();
      }
    } catch {
      clearTimeout(timeout);
      if (!clientClosed) {
        if (!res.headersSent) {
          res.status(502).json({ error: 'Upstream stream unavailable' });
        } else if (!res.writableEnded) {
          res.end();
        }
      }
    }
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Soundway server listening on http://0.0.0.0:${PORT}`);
    // Pre-warm SoundCloud client_id, Bilibili cookie, and Home charts in the background so taps & refresh are instant
    void resolveServerSoundCloudClientId().catch(() => {});
    void getBilibiliCookie().catch(() => {});
    setTimeout(() => {
      void refreshHomeViralIdInBg().catch(() => {});
      void refreshViralTikTokInBg().catch(() => {});
    }, 1500);
  });
}

process.on('unhandledRejection', (reason) => {
  console.error('[server] Unhandled promise rejection:', reason);
});

startServer().catch((err) => {
  console.error('[server] Failed to start:', err);
  process.exit(1);
});
