import type { Playlist, SoundEffectMode, Track } from '../types/music';

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function formatTrackCardDuration(seconds?: number): string {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) {
    return '';
  }
  return formatDuration(seconds);
}

export function getEffectLabel(effect: SoundEffectMode): string {
  switch (effect) {
    case 'sped_up':
      return 'Sped Up';
    case 'slowed_reverb':
      return 'Slowed + Reverb';
    case 'bass_boost':
      return 'Bass Boost';
    case 'original':
    default:
      return 'Original';
  }
}

export function getPlaybackRateForEffect(effect: SoundEffectMode): number {
  switch (effect) {
    case 'sped_up':
      return 1.18;
    case 'slowed_reverb':
      return 0.85;
    case 'bass_boost':
    case 'original':
    default:
      return 1.0;
  }
}

export function upgradeItunesArtwork(url?: string): string {
  if (!url) return '';
  return url.replace(/\d+x\d+bb\.(jpg|png|webp)/i, '600x600bb.jpg');
}

export function normalizeItunesTrack(item: Record<string, unknown>): Track | null {
  const trackId = item.trackId;
  const title = typeof item.trackName === 'string' ? item.trackName.trim() : '';
  const artist = typeof item.artistName === 'string' ? item.artistName.trim() : '';
  const artworkRaw = typeof item.artworkUrl100 === 'string' ? item.artworkUrl100 : '';

  if (!trackId || !title || !artworkRaw) return null;

  const releaseDate = typeof item.releaseDate === 'string' ? item.releaseDate : undefined;
  const genre = typeof item.primaryGenreName === 'string' ? item.primaryGenreName.trim() : undefined;

  const durationSec =
    typeof item.trackTimeMillis === 'number' ? Math.round(item.trackTimeMillis / 1000) : 210;
  const officialDuration =
    typeof item.trackTimeMillis === 'number' && item.trackTimeMillis > 20000
      ? Math.round(item.trackTimeMillis / 1000)
      : undefined;
  return {
    id: `itunes_${trackId}`,
    title,
    artist: artist || 'Artis Tidak Diketahui',
    artworkUrl: upgradeItunesArtwork(artworkRaw),
    streamUrl: '',
    searchQuery: `${title} ${artist}`.trim(),
    source: 'itunes',
    duration: durationSec,
    ...(officialDuration ? { officialDuration } : {}),
    ...(genre ? { genre } : {}),
    ...(releaseDate ? { releaseDate } : {}),
  };
}

const STRICT_NON_MUSIC_RE =
  /\b(siaran\s*ulang|siaran\s*langsung|podcast|full\s*album|mixtape|kompilasi|compilation|reaction|karaoke|1\s*jam|nonstop|kumpulan\s*lagu|parodi|parody|ringtone|tribute\s*to|in\s*the\s*style\s*of|medley)\b/i;

export function normalizeTitle(title: string, artist?: string): string {
  let cleaned = title
    .toLowerCase()
    .replace(/\(.*?\)|\[.*?\]|\{.*?\}/g, ' ')
    .replace(/\|.*$|\/\/.*$|•.*$/g, ' ')
    .replace(
      /\b(?:official\s*(?:music\s*|lyric\s*)?(?:video|audio|mv)|lyric\s*video|video\s*lirik|lirik\s*(?:lagu|video)?|lyrics?|aransemen\s*baru|new\s*arrangement|re[\s-]?upload|versi\s*(?:baru|asli|akustik|koplo|live)|live\s*(?:session|performance|version)?|cover(?:\s*by)?|acoustic|akustik|sped\s*up|slowed(?:\s*\+\s*reverb)?|reverb|remix|visualizer|full\s*version|hd|hq|4k)\b/gi,
      ' '
    )
    .replace(/\b(?:feat\.?|ft\.?|featuring)\s+.+$/i, ' ')
    .replace(/\s*[-–—]\s*(?:single|ep|remix|live|acoustic|akustik|sped\s*up|slowed|cover|lirik|lyrics|aransemen\s*baru|official\s*(?:video|audio)).*$/i, ' ');

  if (artist && artist.trim().length >= 2) {
    const artistTokens = artist
      .toLowerCase()
      .split(/,|&|\/|\bfeat\.?\b|\bft\.?\b|\bx\b/i)
      .map((a) => a.replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim())
      .filter((a) => a.length >= 2);
    for (const art of artistTokens) {
      const escaped = art.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      cleaned = cleaned
        .replace(new RegExp(`^${escaped}\\s*[-–—:|]+\\s*`, 'i'), '')
        .replace(new RegExp(`\\s*[-–—:|]+\\s*${escaped}$`, 'i'), '');
    }
  }

  const normalized = cleaned
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return normalized || title.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
}

function extractTitleVariants(title: string, artist?: string): string[] {
  const variants = new Set<string>();
  const primary = normalizeTitle(title, artist);
  if (primary) variants.add(primary);

  // Also extract right-hand segment of "Artist - Song Title ..." even if uploader channel differs
  const preBracket = title.replace(/\(.*?\)|\[.*?\]|\{.*?\}/g, ' ').replace(/\|.*$/g, ' ').trim();
  const dashSplit = preBracket.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (dashSplit && dashSplit[2]) {
    const rhs = normalizeTitle(dashSplit[2], artist);
    if (rhs && rhs.length >= 3) variants.add(rhs);
  }
  return Array.from(variants);
}

function diceBigramsSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const compactA = a.replace(/\s+/g, '');
  const compactB = b.replace(/\s+/g, '');
  if (compactA === compactB) return 1;
  if (compactA.length < 2 || compactB.length < 2) {
    return compactA === compactB ? 1 : 0;
  }

  const bigramsA = new Map<string, number>();
  for (let i = 0; i < compactA.length - 1; i++) {
    const bg = compactA.slice(i, i + 2);
    bigramsA.set(bg, (bigramsA.get(bg) || 0) + 1);
  }

  let intersections = 0;
  for (let i = 0; i < compactB.length - 1; i++) {
    const bg = compactB.slice(i, i + 2);
    const count = bigramsA.get(bg) || 0;
    if (count > 0) {
      bigramsA.set(bg, count - 1);
      intersections++;
    }
  }

  return (2 * intersections) / (compactA.length - 1 + (compactB.length - 1));
}

function tokenJaccardSimilarity(a: string, b: string): number {
  const tokA = a.split(' ').filter(Boolean);
  const tokB = b.split(' ').filter(Boolean);
  if (tokA.length === 0 || tokB.length === 0) return 0;
  const setA = new Set(tokA);
  const setB = new Set(tokB);
  let common = 0;
  for (const t of setA) {
    if (setB.has(t)) common++;
  }
  const union = new Set([...setA, ...setB]).size;
  return union > 0 ? common / union : 0;
}

export function computeTitleSimilarity(
  titleA: string,
  titleB: string,
  artistA?: string,
  artistB?: string
): number {
  const varsA = extractTitleVariants(titleA, artistA);
  const varsB = extractTitleVariants(titleB, artistB);
  let best = 0;

  for (const a of varsA) {
    for (const b of varsB) {
      if (a === b) return 1;
      const dice = diceBigramsSimilarity(a, b);
      const jaccard = tokenJaccardSimilarity(a, b);
      const sim = Math.max(dice, jaccard);
      if (sim > best) best = sim;
    }
  }
  return best;
}

export function areTitlesSimilar(
  titleA: string,
  titleB: string,
  threshold = 0.8,
  artistA?: string,
  artistB?: string
): boolean {
  return computeTitleSimilarity(titleA, titleB, artistA, artistB) > threshold;
}

const MASHUP_OR_VARIANT_RE =
  /\b(mash\s*up|medley|megamix|cover(?:\s*by)?|originally\s+performed\s+by|live\s+(?:at|in|session|performance|version)|re[\s-]?upload|sped\s*up|slowed(?:\s*\+\s*reverb)?|jedag\s*jedug)\b/i;

export function isMashupOrVariantTitle(title: string, allowRemix = false): boolean {
  const clean = title.trim();
  if (!clean) return false;
  if (MASHUP_OR_VARIANT_RE.test(clean)) return true;
  if (!allowRemix && /\bremix\b/i.test(clean)) return true;

  // Detect mashup titles formatted like "Song A x Song B" (ignoring parenthetical feat. credits)
  const withoutParens = clean.replace(/\(.*?\)|\[.*?\]|\{.*?\}/g, ' ').trim();
  const mashupMatch = withoutParens.match(/^(.+?)\s+x\s+(.+)$/i);
  if (mashupMatch) {
    const left = mashupMatch[1].replace(/[^\p{L}\p{N}]/gu, '');
    const right = mashupMatch[2].replace(/[^\p{L}\p{N}]/gu, '');
    if (left.length >= 2 && right.length >= 2) {
      return true;
    }
  }
  return false;
}

export function extractMashupTitleParts(title: string, artist?: string): string[] {
  const withoutParens = title.replace(/\(.*?\)|\[.*?\]|\{.*?\}/g, ' ').trim();
  if (!/\s+x\s+|\s*\+\s*|\s*\/\s*|\bmash\s*up\b/i.test(withoutParens)) {
    return [];
  }
  const parts = withoutParens
    .split(/\s+x\s+|\s*\+\s*|\s*\/\s*|\bmash\s*up\b/i)
    .map((part) => normalizeTitle(part, artist))
    .filter((norm) => norm.length >= 3);
  return Array.from(new Set(parts));
}

export function normalizePipedTrack(item: Record<string, unknown>): Track | null {
  const rawUrl = typeof item.url === 'string' ? item.url : '';
  const title = typeof item.title === 'string' ? item.title.trim() : '';
  const artist =
    typeof item.uploaderName === 'string' && item.uploaderName.trim()
      ? item.uploaderName.trim()
      : 'Artis Tidak Diketahui';
  const rawThumbnail = typeof item.thumbnail === 'string' ? item.thumbnail : '';

  const match = rawUrl.match(/[?&]v=([^&]+)/) || rawUrl.match(/\/watch\/([^/?]+)/);
  const videoId = match ? match[1] : '';
  if (!videoId || !title) return null;
  if (STRICT_NON_MUSIC_RE.test(`${title} ${artist}`)) return null;

  const duration = typeof item.duration === 'number' && item.duration > 0 ? Math.round(item.duration) : 180;
  if (duration < 75 || duration > 480) return null;

  const artworkUrl = rawThumbnail
    ? rawThumbnail.replace(/=w\d+-h\d+/g, '=w600-h600')
    : `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/hqdefault.jpg`;

  return {
    id: `piped_${videoId}`,
    title,
    artist,
    artworkUrl,
    streamUrl: '',
    pipedVideoId: videoId,
    candidateVideoIds: [videoId],
    source: 'piped',
    duration,
  };
}

export function parseDurationLabel(label: string): number {
  const clean = label.trim();
  if (!clean || !/^\d+(?::\d{1,2}){1,2}$/.test(clean)) return 0;
  const parts = clean.split(':').map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

export function deduplicateTracks(tracks: Track[]): Track[] {
  const seen = new Set<string>();
  const result: Track[] = [];

  for (const track of tracks) {
    const key = `${track.title.toLowerCase().replace(/\s+/g, ' ').trim()}::${track.artist
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(track);
  }
  return result;
}

export function addSearchHistoryItem(history: string[], term: string, maxItems = 8): string[] {
  const clean = term.trim();
  if (!clean) return history;
  const filtered = history.filter((item) => item.toLowerCase() !== clean.toLowerCase());
  return [clean, ...filtered].slice(0, maxItems);
}

export function removeSearchHistoryItem(history: string[], term: string): string[] {
  return history.filter((item) => item !== term);
}

export function createPlaylistEntry(name: string, id?: string): Playlist {
  const cleanName = name.trim().slice(0, 80) || 'Playlist Baru';
  const generatedId =
    id || `pl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  return {
    id: generatedId,
    name: cleanName,
    tracks: [],
    createdAt: Date.now(),
  };
}

export function addTrackToPlaylist(
  playlists: Playlist[],
  playlistId: string,
  track: Track,
  effect: SoundEffectMode
): Playlist[] {
  return playlists.map((pl) => {
    if (pl.id !== playlistId) return pl;
    const existsIndex = pl.tracks.findIndex((item) => item.track.id === track.id);
    if (existsIndex >= 0) {
      const updatedTracks = [...pl.tracks];
      updatedTracks[existsIndex] = {
        ...updatedTracks[existsIndex],
        savedEffect: effect,
      };
      return { ...pl, tracks: updatedTracks };
    }
    return {
      ...pl,
      tracks: [
        {
          track,
          savedEffect: effect,
          addedAt: Date.now(),
        },
        ...pl.tracks,
      ].slice(0, 50),
    };
  });
}

export function removeTrackFromPlaylist(
  playlists: Playlist[],
  playlistId: string,
  trackId: string
): Playlist[] {
  return playlists.map((pl) => {
    if (pl.id !== playlistId) return pl;
    return {
      ...pl,
      tracks: pl.tracks.filter((item) => item.track.id !== trackId),
    };
  });
}

export function deletePlaylistById(playlists: Playlist[], playlistId: string): Playlist[] {
  return playlists.filter((pl) => pl.id !== playlistId);
}

export function renamePlaylistById(
  playlists: Playlist[],
  playlistId: string,
  newName: string
): Playlist[] {
  const cleanName = newName.trim().slice(0, 80);
  if (!cleanName) return playlists;
  return playlists.map((pl) => (pl.id === playlistId ? { ...pl, name: cleanName } : pl));
}

export function isHeadsetDeviceLabel(label: string): boolean {
  if (!label) return false;
  const lower = label.toLowerCase();
  if (lower.includes('speaker') && !lower.includes('bluetooth') && !lower.includes('head')) {
    return false;
  }
  const keywords = [
    'headphone',
    'headset',
    'earphone',
    'earbud',
    'earpods',
    'airpods',
    'pods',
    'tws',
    'buds',
    'bluetooth',
    'a2dp',
    'beats',
    'wh-1000',
    'wf-1000',
    'jbl',
    'bose',
    'sony',
    'sennheiser',
    'soundcore',
    'anker',
    'redmi',
    'xiaomi',
    'realme',
    'oppo',
    'galaxy buds',
    'freebuds',
    'marshall',
    'audio-technica',
    'shokz',
    'wired',
    'hands-free',
    'handsfree',
    'usb audio',
    'dac',
  ];
  return keywords.some((kw) => lower.includes(kw));
}

export function isInternalSpeakerLabel(label: string): boolean {
  if (!label) return false;
  if (isHeadsetDeviceLabel(label)) return false;
  const lower = label.toLowerCase();
  return [
    'speaker',
    'built-in',
    'internal',
    'macbook',
    'imac',
    'iphone',
    'ipad',
    'android',
    'realtek',
    'earpiece',
    'receiver',
    'hdmi',
    'displayport',
  ].some((kw) => lower.includes(kw));
}

export interface AudioDeviceDescriptor {
  kind: string;
  label?: string;
  deviceId?: string;
}

export interface DetectedAudioOutputState {
  isHeadsetConnected: boolean;
  deviceLabel: string;
  outputCount: number;
  hasHiddenLabels: boolean;
}

export function detectAudioOutputFromDevices(
  devices: AudioDeviceDescriptor[]
): DetectedAudioOutputState {
  const outputDevices = devices.filter((d) => d.kind === 'audiooutput');
  const inputDevices = devices.filter((d) => d.kind === 'audioinput');
  const hasHiddenLabels = outputDevices.some((d) => !(d.label || '').trim());

  // 1. Check audiooutput label or deviceId for TWS / headset keywords
  const headsetOutput = outputDevices.find(
    (d) => isHeadsetDeviceLabel(d.label || '') || isHeadsetDeviceLabel(d.deviceId || '')
  );

  // 2. Fallback: check audioinput (Bluetooth Hands-Free profile often exposes label before audiooutput)
  const headsetInput = !headsetOutput
    ? inputDevices.find(
        (d) => isHeadsetDeviceLabel(d.label || '') || isHeadsetDeviceLabel(d.deviceId || '')
      )
    : undefined;

  // 3. Check external non-default/non-communications audiooutput deviceId (excluding internal speakers)
  const externalIdOutput =
    !headsetOutput && !headsetInput
      ? outputDevices.find((d) => {
          const id = (d.deviceId || '').trim().toLowerCase();
          if (!id || id === 'default' || id === 'communications') return false;
          const lbl = (d.label || '').trim();
          if (!lbl) return false;
          return !isInternalSpeakerLabel(lbl);
        })
      : undefined;

  // 4. Browser privacy fallback: when label === "", multiple audiooutput entries indicate external output
  const multiOutputHiddenLabel =
    !headsetOutput && !headsetInput && !externalIdOutput && hasHiddenLabels && outputDevices.length > 1;

  const matchedDevice = headsetOutput || headsetInput || externalIdOutput;
  const isHeadsetConnected = Boolean(matchedDevice || multiOutputHiddenLabel);

  const rawLabel = matchedDevice?.label?.trim() || '';
  const deviceLabel = isHeadsetConnected
    ? rawLabel
      ? formatAudioDeviceLabel(rawLabel)
      : 'TWS / Headset'
    : 'Speaker Perangkat';

  return {
    isHeadsetConnected,
    deviceLabel,
    outputCount: outputDevices.length,
    hasHiddenLabels,
  };
}

export function formatAudioDeviceLabel(rawLabel: string): string {
  const cleaned = rawLabel
    .replace(/^(default|communications|standard)\s*[-–:]\s*/i, '')
    .replace(/\s*\((bluetooth|hands-free ag audio|hands-free|stereo|a2dp|usb audio)\)\s*/gi, ' ')
    .replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)\s*/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return 'TWS / Headset';

  const lower = cleaned.toLowerCase();
  // Clean generic Realtek/Windows wired jack names into a crisp user-friendly label
  if (
    /^headphones?\s*\((realtek|high definition|intel|amd|conexant|synaptics)/i.test(cleaned) ||
    lower === 'headphones' ||
    lower === 'headset'
  ) {
    return 'Wired Headset';
  }
  if (/^bluetooth\s*(audio|headset|headphones)?$/i.test(cleaned)) {
    return 'TWS Bluetooth';
  }

  // Unwrap e.g. "Headphones (AirPods Pro)" -> "AirPods Pro"
  const parenMatch = cleaned.match(/^(?:headphones?|headset|earphones?)\s*\((.+)\)$/i);
  if (parenMatch && parenMatch[1]) {
    return parenMatch[1].trim();
  }

  return cleaned;
}

export function mergePlaylists(localPlaylists: Playlist[], cloudPlaylists: Playlist[]): Playlist[] {
  const map = new Map<string, Playlist>();
  for (const pl of cloudPlaylists) {
    map.set(pl.id, pl);
  }
  for (const pl of localPlaylists) {
    const existing = map.get(pl.id);
    if (!existing || pl.tracks.length >= existing.tracks.length) {
      map.set(pl.id, pl);
    }
  }
  return Array.from(map.values()).sort((a, b) => b.createdAt - a.createdAt);
}

export function estimateTrackBpm(track: Track): number {
  if (typeof track.bpm === 'number' && Number.isFinite(track.bpm) && track.bpm >= 55 && track.bpm <= 195) {
    return Math.round(track.bpm);
  }

  let base = 108;
  const text = `${track.title} ${track.genre || ''} ${track.mood || ''}`.toLowerCase();
  if (
    track.mood === 'Jedag-Jedug' ||
    /\b(dj|remix|jedag|edm|dance|house|club|electronic|funkot|phonk)\b/.test(text)
  ) {
    base = 128;
  } else if (
    track.mood === 'Bersantai' ||
    /\b(acoustic|akustik|ballad|galau|indie|chill|folk|jazz|lofi|sleep|piano)\b/.test(text)
  ) {
    base = 84;
  } else if (track.mood === 'Senang' || /\b(happy|pop|upbeat|disco|funk|r&b)\b/.test(text)) {
    base = 114;
  } else if (track.mood === 'Viral TikTok') {
    base = 110;
  }

  if (track.preferredEffect === 'sped_up') base += 12;
  if (track.preferredEffect === 'slowed_reverb') base -= 12;

  const seedStr = `${track.title}::${track.artist}`;
  let hash = 0;
  for (let i = 0; i < seedStr.length; i++) {
    hash = (hash * 31 + seedStr.charCodeAt(i)) | 0;
  }
  const jitter = (Math.abs(hash) % 13) - 6; // -6..+6 BPM
  return Math.max(72, Math.min(148, base + jitter));
}

export function computeTempoMatchPlaybackRate(outgoingBpm: number, incomingBpm: number): number {
  if (!Number.isFinite(outgoingBpm) || !Number.isFinite(incomingBpm) || incomingBpm <= 0) {
    return 1.0;
  }
  const raw = outgoingBpm / incomingBpm;
  // Subtle +/- 5% tempo lock so beatmatching sounds natural without chipmunk/sludge distortion
  return Math.max(0.95, Math.min(1.05, Number(raw.toFixed(3))));
}

export function sortTracksForAutoDjMix(currentTrack: Track, candidates: Track[]): Track[] {
  const currentBpm = estimateTrackBpm(currentTrack);
  const currentMood = currentTrack.mood || '';
  const currentGenre = (currentTrack.genre || '').toLowerCase();
  const currentNormTitle = currentTrack.title.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

  const deduped: Track[] = [];
  const seen = new Set<string>([currentTrack.id]);

  for (const item of candidates) {
    if (!item || seen.has(item.id)) continue;
    const norm = item.title.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    if (norm && norm === currentNormTitle) continue;
    seen.add(item.id);
    deduped.push(item);
  }

  return deduped.sort((a, b) => {
    const bpmA = estimateTrackBpm(a);
    const bpmB = estimateTrackBpm(b);
    const diffA = Math.abs(bpmA - currentBpm);
    const diffB = Math.abs(bpmB - currentBpm);

    const vibeBonusA =
      (currentMood && a.mood === currentMood ? 14 : 0) +
      (currentGenre && (a.genre || '').toLowerCase() === currentGenre ? 10 : 0);
    const vibeBonusB =
      (currentMood && b.mood === currentMood ? 14 : 0) +
      (currentGenre && (b.genre || '').toLowerCase() === currentGenre ? 10 : 0);

    const scoreA = 100 - diffA * 2 + vibeBonusA;
    const scoreB = 100 - diffB * 2 + vibeBonusB;
    return scoreB - scoreA;
  });
}

export interface SmartHookWindow {
  startTime: number;
  endTime: number;
  durationSec: number;
}

export function computeSmartHookWindow(
  durationSec: number,
  lyricLines?: Array<{ time: number; text: string }>
): SmartHookWindow {
  const safeDur = Number.isFinite(durationSec) && durationSec > 45 ? durationSec : 210;
  const hookLength = Math.min(35, Math.max(15, safeDur * 0.3));
  const minStart = Math.max(12, safeDur * 0.28);
  const maxStart = Math.max(minStart, Math.min(safeDur * 0.65, safeDur - hookLength - 1.5));

  // Default golden chorus entry (~36% into track, squarely inside 35%-65%)
  let startTime = Math.min(maxStart, Math.max(minStart, safeDur * 0.36));

  if (lyricLines && lyricLines.length >= 6) {
    const freqMap = new Map<string, number>();
    for (const line of lyricLines) {
      const key = line.text.toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();
      if (key.length >= 8) {
        freqMap.set(key, (freqMap.get(key) || 0) + 1);
      }
    }
    const repeatedChorusLine = lyricLines.find((line) => {
      if (line.time < safeDur * 0.32 || line.time > maxStart) return false;
      const key = line.text.toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();
      return (freqMap.get(key) || 0) >= 2;
    });
    if (repeatedChorusLine) {
      startTime = Math.max(0, repeatedChorusLine.time - 0.6);
    }
  }

  startTime = Number(Math.max(0, Math.min(maxStart, startTime)).toFixed(2));
  const endTime = Number(Math.min(safeDur - 1.5, startTime + hookLength).toFixed(2));
  return {
    startTime,
    endTime,
    durationSec: Number(Math.max(5, endTime - startTime).toFixed(2)),
  };
}

export function computeSleepTimerVolumeFactor(
  remainingMs: number,
  fadeWindowMs = 15000
): number {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) return 0;
  if (remainingMs >= fadeWindowMs) return 1;
  const ratio = Math.max(0, Math.min(1, remainingMs / Math.max(1, fadeWindowMs)));
  // Smooth cosine fade-out so ear perceives an ultra-gentle sleep drift
  return Number((0.5 - 0.5 * Math.cos(Math.PI * ratio)).toFixed(4));
}

