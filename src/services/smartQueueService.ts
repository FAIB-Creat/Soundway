import { Capacitor, CapacitorHttp } from '@capacitor/core';
import type { Track } from '../types/music';

export type SmartQueueGenre =
  | 'indo_ballad'
  | 'classic_pop'
  | 'indo_pop'
  | 'jedag_jedug'
  | 'rnb_chill'
  | 'global_pop';

export type SmartQueueEnergy = 'slow' | 'mid' | 'high';
export type SmartQueueLanguage = 'id_my' | 'en' | 'kr';

export type SmartLanguageRegion = 'jawa_daerah' | 'indo' | 'western' | 'asian';
export type SmartQueueSubGenre =
  | 'jawa_daerah'
  | 'indo_pop_ballad'
  | 'indo_upbeat'
  | 'western_ballad'
  | 'western_upbeat'
  | 'asian_pop';
export type SmartMoodTempo = 'slow' | 'mid' | 'upbeat';

export interface TrackMusicalProfile {
  genre: SmartQueueGenre;
  energy: SmartQueueEnergy;
  language: SmartQueueLanguage;
  languageRegion: SmartLanguageRegion;
  subGenre: SmartQueueSubGenre;
  moodTempo: SmartMoodTempo;
  artistKey: string;
}

const SUBGENRE_QUERIES: Record<SmartQueueSubGenre, string> = {
  jawa_daerah: 'lagu jawa koplo populer',
  indo_pop_ballad: 'pop ballad indonesia galau hits',
  indo_upbeat: 'indonesian pop upbeat hits',
  western_ballad: 'pop ballad slow rnb hits',
  western_upbeat: 'top pop upbeat hits',
  asian_pop: 'kpop jpop hits',
};

const JAWA_DAERAH_ARTISTS = [
  'denny caknan',
  'happy asmara',
  'guyon waton',
  'ndarboy genk',
  'didi kempot',
  'didikempot',
  'aftershine',
  'gilga sahid',
  'masdddho',
  'gildcoustic',
  'sasya arkhisna',
  'woro widowati',
  'lavora',
  'ndx a.k.a',
  'ndx aka',
  'damara de',
  'om adella',
  'new pallapa',
  'vita alvia',
  'syahiba saufa',
  'esa risty',
  'difarina indra',
  'ngatmombilung',
  'pendhoza',
  'caknan',
  'anggis devaki',
];

const JAWA_DAERAH_RE =
  /\b(koplo|jawa|ambyar|tresno|rondo|ati|loro|mendung|satru|nemen|kalih welasku|kartonyono|rungkad|cundamani|kisinan|dumes|pamer bojo|wirang|klebus|sanes|bojo|wes tatas|sigar|lamunan|tanpo tresnamu|sampek tuwek|widodari|lintang ati|pingal|menungso ora toto|madiun ngawi|cidro|sewu kutho|layang kangen|banyu langit|dangdut|campursari|daerah|minang|batak|sunda)\b/i;

const ASIAN_ARTISTS = [
  'blackpink',
  'bts',
  'newjeans',
  'aespa',
  'ive',
  'le sserafim',
  'seventeen',
  'twice',
  'stray kids',
  'exo',
  'nct',
  'jungkook',
  'taeyeon',
  'jennie',
  'lisa',
  'rose',
  'illit',
  'babymonster',
  'kiss of life',
  'itzy',
  'enhypen',
  'txt',
  'red velvet',
  'mamamoo',
  'g-dragon',
  'bigbang',
  '2ne1',
  'iu',
  'bibi',
  '(g)i-dle',
  'gidle',
  'yoasobi',
  'fujii kaze',
  'ado',
  'imase',
  'kenshi yonezu',
  'official hige dandism',
  'radwimps',
  'king gnu',
  'jay chou',
];

const ID_MY_ARTISTS = [
  'siti nurhaliza',
  'bernadya',
  'mahalini',
  'raim laode',
  'tiara andini',
  'lyodra',
  'fabio asher',
  'tulus',
  'hindia',
  'pamungkas',
  'rizky febian',
  'juicy luicy',
  'rossa',
  'krisdayanti',
  'sheila on 7',
  'dewa 19',
  'peterpan',
  'noah',
  'padi',
  'ungu',
  'armada',
  'wali',
  'nadin amizah',
  'sal priadi',
  'for revenge',
  'yovie',
  'nike ardilla',
  'chrisye',
  'kangen band',
  'st12',
  'exist',
  'slam',
  'ukays',
  'iklim',
  'raisa',
  'isyana',
  'afgan',
  'judika',
  'cakra khan',
  'virgoun',
  'budi doremi',
  'fiersa besari',
  'ardhito pramono',
  'payung teduh',
  'andmesh',
  'keisya levronka',
  'ziva magnolya',
  'anggi marito',
  'aruma',
  'aziz hedra',
  'nyoman paul',
  'nadif basalamah',
  'hivi',
  'gangga',
  'fourtwnty',
  'last child',
  'virzha',
  'sammy simorangkir',
  'kerispatih',
  'ada band',
  'd masiv',
  'nidji',
  'geisha',
  'vierratale',
  'letto',
  'slank',
  'kotak',
  'jamrud',
  'gigi',
  'maliq & d essentials',
  'ran',
  'diskoria',
  'weird genius',
];

const CLASSIC_ARTISTS = [
  'siti nurhaliza',
  'sheila on 7',
  'dewa 19',
  'peterpan',
  'padi',
  'chrisye',
  'nike ardilla',
  'rossa',
  'krisdayanti',
  'exist',
  'slam',
  'ukays',
  'iklim',
  'kerispatih',
  'ada band',
  'ungu',
  'westlife',
  'backstreet boys',
  'michael learns to rock',
  'mltr',
  'air supply',
  'brian mcknight',
  'celine dion',
  'whitney houston',
  'mariah carey',
  'simple plan',
  'linkin park',
  'green day',
  'oasis',
  'radiohead',
  'bon jovi',
  'scorpions',
  'queen',
  'bruno mars',
];

const INDO_BALLAD_ARTISTS = [
  'bernadya',
  'mahalini',
  'raim laode',
  'tiara andini',
  'lyodra',
  'fabio asher',
  'andmesh',
  'keisya levronka',
  'ziva magnolya',
  'anggi marito',
  'virgoun',
  'cakra khan',
  'judika',
  'afgan',
  'nadin amizah',
  'sal priadi',
  'for revenge',
  'yovie',
  'aruma',
  'aziz hedra',
  'nyoman paul',
  'nadif basalamah',
  'juicy luicy',
  'tulus',
  'raisa',
];

const WESTERN_BALLAD_ARTISTS = [
  'adele',
  'sam smith',
  'lewis capaldi',
  'john legend',
  'james arthur',
  'calum scott',
  'lana del rey',
  'billie eilish',
  'celine dion',
  'whitney houston',
  'mariah carey',
  'air supply',
  'westlife',
  'michael learns to rock',
  'mltr',
  'brian mcknight',
  'laufey',
  'ruth b',
  'joji',
  'keshi',
  'frank ocean',
  'daniel caesar',
  'giveon',
  'lany',
  'wave to earth',
];

const RNB_CHILL_ARTISTS = [
  'lany',
  'keshi',
  'joji',
  'niki',
  'rich brian',
  'frank ocean',
  'sza',
  'daniel caesar',
  'giveon',
  'the weeknd',
  'khalid',
  'lauv',
  'pamungkas',
  'ardhito pramono',
  'payung teduh',
  'reality club',
  'gangga',
  'ruth b',
  'laufey',
  'wave to earth',
];

const JEDAG_JEDUG_RE =
  /\b(jedag|jedug|dj|remix|koplo|funkot|breakbeat|slow bass|full bass|bass betot|jj|goyang|plat kt|mangu|steacu|velocity|sped up|nightcore)\b/i;

const CLASSIC_KEYWORD_RE =
  /\b(nostalgia|90s|2000s|classic|lawas|kenangan|gold|padamu|sejati|isabella|cindai|purnama|bukan cinta biasa|mungkin nanti|separuh aku|kangen|dan|sheila)\b/i;

const BALLAD_KEYWORD_RE =
  /\b(galau|sedih|ballad|melow|mellow|cinta|rindu|luka|sisa rasa|satu bulan|sial|komang|tak ingin|untungnya|kata mereka|penjaga hati|sempurna|hampa|separuh|kekasih|terlalu|menyesal|serana|bertaut|pesen|monolog|hati-hati|interaksi|terima kasih|bohongi|tertawan|pesan terakhir|die with a smile|when i was your man|someone like you|easy on me|all of me|say you won t let go|you are the reason|birds of a feather|vampire|drivers license)\b/i;

const HIGH_ENERGY_RE =
  /\b(dance|club|party|phonk|hyper|rock|punk|metal|upbeat|hype|remix|dj|bass|trap|hiphop|hip hop|rap|edm|disco|funk|blinding lights|starboy|levitating|espresso|cruel summer|uptown funk|shake it off|bad guy)\b/i;

const RNB_KEYWORD_RE =
  /\b(r&b|rnb|chill|lofi|lo-fi|soul|jazz|acoustic|akustik|midnight|sunset|lately|glue song|supernatural)\b/i;

const ID_MY_LEXICON_RE =
  /\b(aku|kamu|kau|cinta|rindu|hati|padamu|kekasih|setia|luka|hampa|takdir|mungkin|terlalu|bukan|sisa|seperti|menyesal|selamat|tak ingin|satu bulan|komang|sial|penjaga|tertawan|rayuan|separuh|bintang|mengapa|kenangan|pulang|serana|bertaut|kangen|untukmu|tanpa|malam|senja|pagi|hujan)\b/i;

export function normalizeArtistKey(artist: string): string {
  return (artist || '')
    .toLowerCase()
    .replace(/\b(feat|ft|featuring|with|x|&)\b.*$/i, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractCoreTitle(title: string): string {
  return (title || '')
    .toLowerCase()
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/\b(feat|ft|featuring)\.?\s+.*$/i, ' ')
    .replace(
      /\s*[-–—|]\s*(live|remix|acoustic|akustik|slowed|reverb|sped up|remaster(?:ed)?|radio edit|version|versi|cover|instrumental|karaoke|official|video|audio|lyric|lyrics|hd|4k).*$/i,
      ' '
    )
    .replace(/[^a-z0-9\uac00-\ud7af\u3040-\u30ff\u4e00-\u9faf\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeTrackIdentityKey(title: string, artist: string): string {
  const cleanTitle = extractCoreTitle(title);
  return `${cleanTitle}::${normalizeArtistKey(artist)}`;
}

export function classifyTrackMusicalProfile(track: Track): TrackMusicalProfile {
  const title = (track.title || '').trim();
  const artist = (track.artist || '').trim();
  const album = (track.album || '').trim();
  const extraCategory = (track as Track & { category?: string }).category;
  const cat = (track.mood || extraCategory || '').trim();
  const combined = `${title} ${artist} ${album} ${cat}`.toLowerCase();
  const artistLower = artist.toLowerCase();
  const artistKey = normalizeArtistKey(artist);

  const isJawaDaerah =
    JAWA_DAERAH_ARTISTS.some((a) => artistLower.includes(a)) ||
    JAWA_DAERAH_RE.test(combined);

  const isAsian =
    !isJawaDaerah &&
    (/[\uac00-\ud7af\u3040-\u30ff\u4e00-\u9faf]/.test(combined) ||
      ASIAN_ARTISTS.some((a) => artistLower.includes(a)) ||
      /\b(k-pop|kpop|j-pop|jpop|c-pop|cpop)\b/i.test(combined));

  const isIndo =
    isJawaDaerah ||
    (!isAsian &&
      (ID_MY_ARTISTS.some((a) => artistLower.includes(a)) ||
        ID_MY_LEXICON_RE.test(`${title} ${album}`) ||
        /\b(pop indo|indo|galau|malaysia|melayu|jedag)\b/i.test(cat)));

  let language: SmartQueueLanguage = 'en';
  let languageRegion: SmartLanguageRegion = 'western';
  if (isJawaDaerah) {
    language = 'id_my';
    languageRegion = 'jawa_daerah';
  } else if (isAsian) {
    language = 'kr';
    languageRegion = 'asian';
  } else if (isIndo) {
    language = 'id_my';
    languageRegion = 'indo';
  }

  let genre: SmartQueueGenre = 'global_pop';
  let energy: SmartQueueEnergy = 'mid';
  let subGenre: SmartQueueSubGenre = 'western_upbeat';
  let moodTempo: SmartMoodTempo = 'mid';

  if (languageRegion === 'jawa_daerah') {
    const isJawaSlow =
      BALLAD_KEYWORD_RE.test(combined) ||
      /\b(sanes|klebus|kalih welasku|cundamani|kisinan|wirang|tanpo tresnamu|layang kangen|cidro|sewu kutho)\b/i.test(
        combined
      );
    const isJawaUpbeat =
      /\b(koplo|rungkad|pamer bojo|bojo|dj|remix|dangdut|adella|pallapa|goyang)\b/i.test(
        combined
      ) || JEDAG_JEDUG_RE.test(combined);
    subGenre = 'jawa_daerah';
    if (isJawaUpbeat && !isJawaSlow) {
      genre = 'jedag_jedug';
      energy = 'high';
      moodTempo = 'upbeat';
    } else if (isJawaSlow) {
      genre = 'indo_ballad';
      energy = 'slow';
      moodTempo = 'slow';
    } else {
      genre = 'indo_pop';
      energy = 'mid';
      moodTempo = 'mid';
    }
  } else if (languageRegion === 'asian') {
    subGenre = 'asian_pop';
    genre = 'global_pop';
    if (BALLAD_KEYWORD_RE.test(combined) || /\b(ballad|slow|ost)\b/i.test(combined)) {
      energy = 'slow';
      moodTempo = 'slow';
    } else if (HIGH_ENERGY_RE.test(combined) || /\b(k-pop|kpop)\b/i.test(combined)) {
      energy = 'high';
      moodTempo = 'upbeat';
    } else {
      energy = 'mid';
      moodTempo = 'mid';
    }
  } else if (languageRegion === 'indo') {
    if (JEDAG_JEDUG_RE.test(combined) || cat.toLowerCase().includes('dj_remix')) {
      genre = 'jedag_jedug';
      energy = 'high';
      subGenre = 'indo_upbeat';
      moodTempo = 'upbeat';
    } else if (
      INDO_BALLAD_ARTISTS.some((a) => artistLower.includes(a)) ||
      BALLAD_KEYWORD_RE.test(combined) ||
      /\b(galau|sedih|ballad|slow)\b/i.test(combined)
    ) {
      genre = CLASSIC_ARTISTS.some((a) => artistLower.includes(a)) ? 'classic_pop' : 'indo_ballad';
      energy = 'slow';
      subGenre = 'indo_pop_ballad';
      moodTempo = 'slow';
    } else if (
      CLASSIC_ARTISTS.some((a) => artistLower.includes(a)) ||
      CLASSIC_KEYWORD_RE.test(combined) ||
      cat.toLowerCase().includes('nostalgia')
    ) {
      genre = 'classic_pop';
      energy = HIGH_ENERGY_RE.test(combined) ? 'high' : 'mid';
      subGenre = energy === 'high' ? 'indo_upbeat' : 'indo_pop_ballad';
      moodTempo = energy === 'high' ? 'upbeat' : 'mid';
    } else if (
      RNB_CHILL_ARTISTS.some((a) => artistLower.includes(a)) ||
      RNB_KEYWORD_RE.test(combined)
    ) {
      genre = 'rnb_chill';
      energy = 'slow';
      subGenre = 'indo_pop_ballad';
      moodTempo = 'slow';
    } else {
      genre = 'indo_pop';
      energy = HIGH_ENERGY_RE.test(combined) ? 'high' : 'mid';
      subGenre = 'indo_upbeat';
      moodTempo = energy === 'high' ? 'upbeat' : 'mid';
    }
  } else {
    const isWesternSlow =
      WESTERN_BALLAD_ARTISTS.some((a) => artistLower.includes(a)) ||
      BALLAD_KEYWORD_RE.test(combined) ||
      /\b(ballad|slow|sad|acoustic)\b/i.test(combined);
    const isRnbChill =
      RNB_CHILL_ARTISTS.some((a) => artistLower.includes(a)) ||
      RNB_KEYWORD_RE.test(combined);
    const isClassic =
      CLASSIC_ARTISTS.some((a) => artistLower.includes(a)) ||
      CLASSIC_KEYWORD_RE.test(combined);

    if (HIGH_ENERGY_RE.test(combined) || JEDAG_JEDUG_RE.test(combined)) {
      genre = JEDAG_JEDUG_RE.test(combined) ? 'jedag_jedug' : 'global_pop';
      energy = 'high';
      subGenre = 'western_upbeat';
      moodTempo = 'upbeat';
    } else if (isWesternSlow) {
      genre = isRnbChill ? 'rnb_chill' : isClassic ? 'classic_pop' : 'global_pop';
      energy = 'slow';
      subGenre = 'western_ballad';
      moodTempo = 'slow';
    } else if (isRnbChill) {
      genre = 'rnb_chill';
      energy = 'mid';
      subGenre = 'western_ballad';
      moodTempo = 'mid';
    } else {
      genre = isClassic ? 'classic_pop' : 'global_pop';
      energy = 'mid';
      subGenre = 'western_upbeat';
      moodTempo = 'mid';
    }
  }

  return {
    genre,
    energy,
    language,
    languageRegion,
    subGenre,
    moodTempo,
    artistKey,
  };
}

function toIdSet(recentTrackIds: ReadonlySet<string> | string[]): ReadonlySet<string> {
  if (Array.isArray(recentTrackIds)) {
    return new Set(recentTrackIds.slice(-30));
  }
  return recentTrackIds;
}

function toCoreTitleSet(recentCoreTitles?: ReadonlySet<string> | string[]): ReadonlySet<string> {
  if (!recentCoreTitles) return new Set<string>();
  const items = Array.isArray(recentCoreTitles)
    ? recentCoreTitles.slice(-30)
    : Array.from(recentCoreTitles).slice(-30);
  const out = new Set<string>();
  for (const raw of items) {
    const core = extractCoreTitle(raw);
    if (core) out.add(core);
  }
  return out;
}

export function scoreSmartNextCandidate(
  seed: Track,
  candidate: Track,
  recentTrackIds: ReadonlySet<string> | string[],
  sameArtistCountInQueue = 0,
  recentCoreTitles?: ReadonlySet<string> | string[]
): number {
  if (!candidate || !candidate.id) return -9999;
  if (candidate.id === seed.id) return -9999;

  const seedCore = extractCoreTitle(seed.title);
  const candCore = extractCoreTitle(candidate.title);
  if (seedCore && candCore && seedCore === candCore) {
    return -9999;
  }

  if (
    normalizeTrackIdentityKey(seed.title, seed.artist) ===
    normalizeTrackIdentityKey(candidate.title, candidate.artist)
  ) {
    return -9999;
  }

  const recentCoreSet = toCoreTitleSet(recentCoreTitles);
  if (candCore && recentCoreSet.has(candCore)) {
    return -9999;
  }

  const recentSet = toIdSet(recentTrackIds);
  if (recentSet.has(candidate.id)) {
    return -9999;
  }

  const seedProf = classifyTrackMusicalProfile(seed);
  const candProf = classifyTrackMusicalProfile(candidate);

  if (seedProf.languageRegion !== candProf.languageRegion) {
    return -900;
  }

  let score = 0;

  if (seedProf.subGenre === candProf.subGenre && seedProf.moodTempo === candProf.moodTempo) {
    score += 260;
  } else if (seedProf.subGenre === candProf.subGenre) {
    score += 190;
  } else if (seedProf.genre === candProf.genre && seedProf.energy === candProf.energy) {
    score += 150;
  } else {
    score += 45;
  }

  if (seedProf.moodTempo === candProf.moodTempo) {
    score += 65;
  } else if (
    (seedProf.moodTempo === 'slow' && candProf.moodTempo === 'upbeat') ||
    (seedProf.moodTempo === 'upbeat' && candProf.moodTempo === 'slow')
  ) {
    score -= 260;
  } else {
    score += 15;
  }

  if (
    (seedProf.genre === 'jedag_jedug' && candProf.moodTempo === 'slow') ||
    (candProf.genre === 'jedag_jedug' && seedProf.moodTempo === 'slow')
  ) {
    score -= 400;
  }

  if (
    seedProf.subGenre === candProf.subGenre &&
    seedProf.artistKey &&
    candProf.artistKey &&
    seedProf.artistKey !== candProf.artistKey
  ) {
    score += 40;
  }

  if (sameArtistCountInQueue > 0) {
    score -= sameArtistCountInQueue * 35;
  }

  return score;
}

export function pickSmartNextTrack(
  seed: Track,
  pool: Track[],
  recentTrackIds: ReadonlySet<string> | string[],
  recentCoreTitles?: ReadonlySet<string> | string[]
): Track | null {
  const recentSet = toIdSet(recentTrackIds);
  const recentCoreSet = toCoreTitleSet(recentCoreTitles);
  const seedKey = normalizeTrackIdentityKey(seed.title, seed.artist);
  const seedCore = extractCoreTitle(seed.title);
  let best: Track | null = null;
  let bestScore = -Infinity;

  for (const cand of pool) {
    if (!cand || !cand.id || cand.id === seed.id) continue;
    const candCore = extractCoreTitle(cand.title);
    if (seedCore && candCore && candCore === seedCore) continue;
    if (candCore && recentCoreSet.has(candCore)) continue;
    if (normalizeTrackIdentityKey(cand.title, cand.artist) === seedKey) continue;

    const score = scoreSmartNextCandidate(seed, cand, recentSet, 0, recentCoreSet);
    if (score > bestScore && score > -150) {
      bestScore = score;
      best = cand;
    }
  }
  return best;
}

export function buildCohesiveSmartQueue(
  seed: Track,
  pool: Track[],
  recentTrackIds: ReadonlySet<string> | string[],
  maxUpcoming = 15,
  recentCoreTitles?: ReadonlySet<string> | string[]
): Track[] {
  const recentSet = toIdSet(recentTrackIds);
  const recentCoreSet = toCoreTitleSet(recentCoreTitles);
  const seedKey = normalizeTrackIdentityKey(seed.title, seed.artist);
  const seedCore = extractCoreTitle(seed.title);
  const seenKeys = new Set<string>([seedKey]);
  const seenCores = new Set<string>(seedCore ? [seedCore] : []);
  const seenIds = new Set<string>([seed.id]);
  const uniquePool: Track[] = [];

  for (const cand of pool) {
    if (!cand || !cand.id || seenIds.has(cand.id) || recentSet.has(cand.id)) continue;
    const candCore = extractCoreTitle(cand.title);
    if (candCore && (seenCores.has(candCore) || recentCoreSet.has(candCore))) continue;
    const key = normalizeTrackIdentityKey(cand.title, cand.artist);
    if (seenKeys.has(key)) continue;
    seenIds.add(cand.id);
    seenKeys.add(key);
    if (candCore) seenCores.add(candCore);
    uniquePool.push(cand);
  }

  const remaining = [...uniquePool];
  const ordered: Track[] = [];
  const artistCounts = new Map<string, number>();

  while (ordered.length < maxUpcoming && remaining.length > 0) {
    const prevArtist =
      ordered.length > 0
        ? normalizeArtistKey(ordered[ordered.length - 1].artist)
        : normalizeArtistKey(seed.artist);
    let bestIdx = 0;
    let bestScore = -Infinity;

    for (let i = 0; i < remaining.length; i++) {
      const cand = remaining[i];
      const artKey = normalizeArtistKey(cand.artist);
      let s = scoreSmartNextCandidate(
        seed,
        cand,
        recentSet,
        artistCounts.get(artKey) || 0,
        recentCoreSet
      );
      if (artKey && artKey === prevArtist) {
        s -= 55;
      }
      if (s > bestScore) {
        bestScore = s;
        bestIdx = i;
      }
    }

    const picked = remaining.splice(bestIdx, 1)[0];
    if (!picked || bestScore <= -150) {
      break;
    }
    ordered.push(picked);
    const pKey = normalizeArtistKey(picked.artist);
    if (pKey) {
      artistCounts.set(pKey, (artistCounts.get(pKey) || 0) + 1);
    }
  }

  return [seed, ...ordered];
}

async function fetchJsonSmart(
  url: string,
  timeoutMs = 2800,
  init?: RequestInit
): Promise<unknown> {
  if (typeof Capacitor !== 'undefined' && Capacitor.isNativePlatform?.() && CapacitorHttp) {
    try {
      const method = (init?.method || 'GET').toUpperCase();
      const res =
        method === 'POST'
          ? await CapacitorHttp.post({
              url,
              headers: (init?.headers as Record<string, string>) || {},
              data: typeof init?.body === 'string' ? JSON.parse(init.body) : {},
              connectTimeout: timeoutMs,
              readTimeout: timeoutMs,
            })
          : await CapacitorHttp.get({
              url,
              headers: (init?.headers as Record<string, string>) || {},
              connectTimeout: timeoutMs,
              readTimeout: timeoutMs,
            });
      if (res.status >= 200 && res.status < 300) {
        return typeof res.data === 'string' ? JSON.parse(res.data) : res.data;
      }
    } catch {
      // fall through to fetch
    }
  }

  if (typeof fetch !== 'function') return null;
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  try {
    const res = await fetch(url, {
      ...init,
      ...(ctrl ? { signal: ctrl.signal } : {}),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function queryItunesDynamicTracks(query: string, country = 'ID'): Promise<Track[]> {
  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(
    query
  )}&country=${country}&media=music&entity=song&limit=15`;
  const data = (await fetchJsonSmart(url, 3000)) as {
    results?: Array<{
      trackId?: number;
      trackName?: string;
      artistName?: string;
      collectionName?: string;
      artworkUrl100?: string;
      trackTimeMillis?: number;
    }>;
  } | null;
  if (!Array.isArray(data?.results)) return [];

  const tracks: Track[] = [];
  for (const item of data.results) {
    const title = (item.trackName || '').trim();
    const artist = (item.artistName || '').trim();
    const durSec = Math.round((item.trackTimeMillis || 0) / 1000);
    if (!title || !artist || durSec < 70 || durSec > 480) continue;
    const art = (item.artworkUrl100 || '').replace('100x100bb', '600x600bb');
    tracks.push({
      id: `smart_it_${item.trackId || Math.abs(title.length * 997)}`,
      title,
      artist,
      album: item.collectionName || 'Rekomendasi Cerdas',
      artworkUrl: art,
      streamUrl: '',
      duration: durSec,
      officialDuration: durSec,
      source: 'itunes',
    });
  }
  return tracks;
}

async function queryYtMusicDynamicTracks(query: string): Promise<Track[]> {
  const payload = await fetchJsonSmart('https://music.youtube.com/youtubei/v1/search?prettyPrint=false', 3000, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: 'https://music.youtube.com',
      Referer: 'https://music.youtube.com/',
    },
    body: JSON.stringify({
      context: {
        client: {
          clientName: 'WEB_REMIX',
          clientVersion: '1.20241127.01.00',
          hl: 'id',
          gl: 'ID',
        },
      },
      params: 'EgWKAQIIAWoMEAMQBBAJEAoQBRAV',
      query,
    }),
  });
  if (!payload || typeof payload !== 'object') return [];

  const results: Track[] = [];
  const seenVid = new Set<string>();
  const compilationRe = /\b(kumpulan|playlist|nonstop|full album|medley|compilation|bersama|top \d+|hits terbaik)\b/i;
  const walk = (node: unknown) => {
    if (!node || typeof node !== 'object' || results.length >= 15) return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    const rec = node as Record<string, unknown>;
    const renderer = rec.musicResponsiveListItemRenderer as Record<string, unknown> | undefined;
    if (renderer) {
      const playlistItemData = renderer.playlistItemData as { videoId?: string } | undefined;
      const vid = (playlistItemData?.videoId || '').trim();
      if (/^[a-zA-Z0-9_-]{11}$/.test(vid) && !seenVid.has(vid)) {
        const cols = Array.isArray(renderer.flexColumns) ? renderer.flexColumns : [];
        const extractTxt = (colIdx: number): string => {
          const textObj = (
            cols[colIdx] as {
              musicResponsiveListItemFlexColumnRenderer?: {
                text?: { runs?: Array<{ text?: string }> };
              };
            }
          )?.musicResponsiveListItemFlexColumnRenderer?.text;
          return Array.isArray(textObj?.runs)
            ? textObj.runs.map((r) => r.text || '').join('').trim()
            : '';
        };
        const title = extractTxt(0);
        const subParts = extractTxt(1)
          .split('•')
          .map((s) => s.trim())
          .filter(Boolean)
          .filter((p) => !/^(song|lagu|video|single|ep|album|artist|artis)$/i.test(p));
        const artist = subParts[0] || '';
        const durStr = subParts.find((p) => /^\d{1,2}:\d{2}$/.test(p));
        let durSec = 200;
        if (durStr) {
          const [m, s] = durStr.split(':').map(Number);
          durSec = m * 60 + s;
        }
        if (title && artist && !compilationRe.test(title) && durSec >= 70 && durSec <= 480) {
          seenVid.add(vid);
          results.push({
            id: `smart_yt_${vid}`,
            title,
            artist,
            album: 'Soundway Radio',
            artworkUrl: `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
            streamUrl: '',
            duration: durSec,
            officialDuration: durSec,
            pipedVideoId: vid,
            searchQuery: `${title} ${artist}`,
            source: 'piped',
          });
        }
      }
    }
    for (const val of Object.values(rec)) {
      if (val && typeof val === 'object') walk(val);
    }
  };
  walk(payload);
  return results;
}

export async function fetchCohesiveSmartNextCandidates(
  seed: Track,
  recentTrackIds: ReadonlySet<string> | string[],
  recentCoreTitles?: ReadonlySet<string> | string[]
): Promise<Track[]> {
  const profile = classifyTrackMusicalProfile(seed);
  const subGenreLabel = SUBGENRE_QUERIES[profile.subGenre];
  const cleanArtist = (seed.artist || '').trim();
  const artistQuery = cleanArtist ? `${cleanArtist} ${subGenreLabel}`.trim() : subGenreLabel;
  const discoveryQuery = subGenreLabel;
  const country = profile.languageRegion === 'western' ? 'US' : 'ID';

  const settled = await Promise.allSettled([
    queryItunesDynamicTracks(artistQuery, country),
    queryYtMusicDynamicTracks(artistQuery),
    queryItunesDynamicTracks(discoveryQuery, country),
    queryYtMusicDynamicTracks(discoveryQuery),
  ]);

  const raw: Track[] = [];
  for (const item of settled) {
    if (item.status === 'fulfilled' && Array.isArray(item.value)) {
      raw.push(...item.value);
    }
  }

  return buildCohesiveSmartQueue(seed, raw, recentTrackIds, 12, recentCoreTitles).slice(1);
}

export function getUpcomingLookaheadTracks(
  currentTrack: Track | null,
  queue: Track[],
  count = 3
): Track[] {
  if (!currentTrack || !Array.isArray(queue) || queue.length === 0 || count <= 0) {
    return [];
  }
  const idx = queue.findIndex((t) => t && t.id === currentTrack.id);
  const orderedCandidates =
    idx >= 0 ? [...queue.slice(idx + 1), ...queue.slice(0, idx)] : queue;

  const picked: Track[] = [];
  const seenIds = new Set<string>([currentTrack.id]);
  const seenKeys = new Set<string>([
    normalizeTrackIdentityKey(currentTrack.title, currentTrack.artist),
  ]);

  for (const cand of orderedCandidates) {
    if (!cand || !cand.id || seenIds.has(cand.id)) continue;
    const key = normalizeTrackIdentityKey(cand.title, cand.artist);
    if (seenKeys.has(key)) continue;
    seenIds.add(cand.id);
    seenKeys.add(key);
    picked.push(cand);
    if (picked.length >= count) break;
  }

  return picked;
}

