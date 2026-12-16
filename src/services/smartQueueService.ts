import { Capacitor, CapacitorHttp } from '@capacitor/core';
import type { Track } from '../types/music';
import {
  getDominantTasteSummary,
  readTasteProfile,
  scoreCandidateTaste,
  type TasteProfileState,
} from './tasteProfileService';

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
  indo_upbeat: 'indonesian pop hits',
  western_ballad: 'top english pop ballad hits',
  western_upbeat: 'top global pop hits',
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
  'ndx a k a',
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
  'g dragon',
  'bigbang',
  '2ne1',
  'iu',
  'bibi',
  'g i dle',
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

const WESTERN_ARTISTS = [
  'bruno mars',
  'silk sonic',
  'the weeknd',
  'justin bieber',
  'ariana grande',
  'ed sheeran',
  'taylor swift',
  'sza',
  'billie eilish',
  'charlie puth',
  'shawn mendes',
  'dua lipa',
  'coldplay',
  'maroon 5',
  'post malone',
  'drake',
  'rihanna',
  'adele',
  'sam smith',
  'sabrina carpenter',
  'olivia rodrigo',
  'kendrick lamar',
  'harry styles',
  'lauv',
  'keshi',
  'jeremy zucker',
  'daniel caesar',
  'frank ocean',
  'niki',
  'rich brian',
  'joji',
  'lany',
  'lana del rey',
  'lewis capaldi',
  'john legend',
  'james arthur',
  'calum scott',
  'laufey',
  'ruth b',
  'giveon',
  'khalid',
  'wave to earth',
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
  'imagine dragons',
  'onerepublic',
  'the chainsmokers',
  'calvin harris',
  'david guetta',
  'katy perry',
  'lady gaga',
  'bruno major',
  'conan gray',
  'tate mcrae',
  'gracie abrams',
  'chappell roan',
  'benson boone',
  'teddy swims',
  'hozier',
  'stephen sanchez',
  'jvke',
  'd4vd',
  'cigarettes after sex',
  'arctic monkeys',
  'the neighbourhood',
  'chase atlantic',
  'beabadoobee',
  'clairo',
  'beyonce',
  'usher',
  'chris brown',
  'ne yo',
  'alicia keys',
  'john mayer',
  'jason mraz',
  'kodaline',
  'the script',
  '5 seconds of summer',
  'one direction',
  'zayn',
  'dan shay',
  'doja cat',
  'travis scott',
  'kanye west',
  'eminem',
  'miley cyrus',
  'selena gomez',
  'camila cabello',
  'ellie goulding',
  'halsey',
  'sia',
  'troye sivan',
  'mark ronson',
  'pharrell williams',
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
  'feast',
  'baskara putra',
  'lomba sihir',
  'reality club',
  'barasuara',
  'efek rumah kaca',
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
  'yovie nuno',
  'kahitna',
  'nike ardilla',
  'chrisye',
  'kangen band',
  'st12',
  'setia band',
  'exist',
  'slam',
  'ukays',
  'iklim',
  'raisa',
  'isyana',
  'isyana sarasvati',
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
  'vierra',
  'letto',
  'slank',
  'kotak',
  'jamrud',
  'gigi',
  'maliq d essentials',
  'ran',
  'diskoria',
  'weird genius',
  'soegi bornean',
  'kunto aji',
  'danilla',
  'coldiac',
  'glenn fredly',
  'marcell',
  'andien',
  'bunga citra lestari',
  'maudy ayunda',
  'ghea indrawari',
  'salma salsabil',
  'rony parulian',
  'nabilla taqiyyah',
  'idgitaf',
  'febinda putranda',
  'meiska',
  'perunggu',
  'rumah sakit',
  'masdo',
  'kugiran masdo',
  'insomniacks',
  'naim daniel',
  'hael husaini',
  'aisha retno',
  'papinka',
  'hijau daun',
  'd bagindas',
  'bagindas',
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
  'idgitaf',
  'meiska',
  'ghea indrawari',
  'salma salsabil',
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
  'cigarettes after sex',
  'stephen sanchez',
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

const RELATED_HITMAKERS_BY_ARTIST: Record<string, string[]> = {
  'bruno mars': [
    'The Weeknd',
    'Charlie Puth',
    'Maroon 5',
    'Justin Bieber',
    'Ed Sheeran',
    'Dua Lipa',
    'Ariana Grande',
  ],
  'the weeknd': [
    'Bruno Mars',
    'Ariana Grande',
    'Dua Lipa',
    'Post Malone',
    'Justin Bieber',
    'SZA',
    'Charlie Puth',
  ],
  'justin bieber': [
    'Shawn Mendes',
    'Charlie Puth',
    'Ed Sheeran',
    'Bruno Mars',
    'Ariana Grande',
    'The Weeknd',
    'Maroon 5',
  ],
  'ariana grande': [
    'SZA',
    'Dua Lipa',
    'Sabrina Carpenter',
    'Taylor Swift',
    'The Weeknd',
    'Olivia Rodrigo',
    'Rihanna',
  ],
  'ed sheeran': [
    'Shawn Mendes',
    'Charlie Puth',
    'Bruno Mars',
    'Lewis Capaldi',
    'James Arthur',
    'Sam Smith',
    'Coldplay',
  ],
  'taylor swift': [
    'Sabrina Carpenter',
    'Olivia Rodrigo',
    'Dua Lipa',
    'Ariana Grande',
    'Billie Eilish',
    'Harry Styles',
    'Gracie Abrams',
  ],
  'charlie puth': [
    'Bruno Mars',
    'Shawn Mendes',
    'Justin Bieber',
    'Maroon 5',
    'Ed Sheeran',
    'Dua Lipa',
    'Lauv',
  ],
  'dua lipa': [
    'The Weeknd',
    'Bruno Mars',
    'Ariana Grande',
    'Sabrina Carpenter',
    'Taylor Swift',
    'Lady Gaga',
    'Rihanna',
  ],
  'maroon 5': [
    'Bruno Mars',
    'Charlie Puth',
    'Coldplay',
    'OneRepublic',
    'Justin Bieber',
    'Ed Sheeran',
    'Shawn Mendes',
  ],
  coldplay: [
    'OneRepublic',
    'Maroon 5',
    'Ed Sheeran',
    'Imagine Dragons',
    'Harry Styles',
    'Bruno Mars',
    'Adele',
  ],
  adele: [
    'Sam Smith',
    'Lewis Capaldi',
    'John Legend',
    'James Arthur',
    'Calum Scott',
    'Bruno Mars',
    'Ed Sheeran',
  ],
  sza: [
    'Daniel Caesar',
    'Frank Ocean',
    'NIKI',
    'Keshi',
    'Ariana Grande',
    'The Weeknd',
    'Justin Bieber',
  ],
  keshi: ['NIKI', 'Joji', 'Daniel Caesar', 'Jeremy Zucker', 'Lauv', 'LANY', 'Frank Ocean'],
  niki: ['Keshi', 'Joji', 'SZA', 'Daniel Caesar', 'Lauv', 'LANY', 'Jeremy Zucker'],
  'sabrina carpenter': [
    'Taylor Swift',
    'Olivia Rodrigo',
    'Ariana Grande',
    'Dua Lipa',
    'Gracie Abrams',
    'Chappell Roan',
    'Tate McRae',
  ],
  'billie eilish': [
    'Olivia Rodrigo',
    'Lana Del Rey',
    'Taylor Swift',
    'SZA',
    'Ariana Grande',
    'Gracie Abrams',
    'Sabrina Carpenter',
  ],
  bernadya: [
    'Mahalini',
    'Rizky Febian',
    'Nadin Amizah',
    'Sal Priadi',
    'Juicy Luicy',
    'Lyodra',
    'Tiara Andini',
  ],
  tulus: [
    'Bernadya',
    'Mahalini',
    'Rizky Febian',
    'Nadin Amizah',
    'Sal Priadi',
    'Juicy Luicy',
    'Yovie & Nuno',
  ],
  mahalini: [
    'Bernadya',
    'Tiara Andini',
    'Lyodra',
    'Rizky Febian',
    'Ziva Magnolya',
    'Fabio Asher',
    'Anggi Marito',
  ],
  feast: [
    'Hindia',
    'Lomba Sihir',
    'Sal Priadi',
    'Nadin Amizah',
    'Juicy Luicy',
    'Reality Club',
    'Fourtwnty',
  ],
  hindia: [
    '.Feast',
    'Lomba Sihir',
    'Sal Priadi',
    'Nadin Amizah',
    'Pamungkas',
    'Fourtwnty',
    'Reality Club',
  ],
  'denny caknan': [
    'Happy Asmara',
    'Guyon Waton',
    'Ndarboy Genk',
    'Gilga Sahid',
    'Masdddho',
    'Aftershine',
    'Woro Widowati',
  ],
};

const DEFAULT_HITMAKERS_BY_SUBGENRE: Record<SmartQueueSubGenre, string[]> = {
  western_upbeat: [
    'Bruno Mars',
    'The Weeknd',
    'Dua Lipa',
    'Justin Bieber',
    'Charlie Puth',
    'Ariana Grande',
    'Maroon 5',
    'Ed Sheeran',
  ],
  western_ballad: [
    'Adele',
    'Sam Smith',
    'Lewis Capaldi',
    'Billie Eilish',
    'Keshi',
    'NIKI',
    'Daniel Caesar',
    'LANY',
  ],
  indo_pop_ballad: [
    'Bernadya',
    'Mahalini',
    'Tulus',
    'Nadin Amizah',
    'Sal Priadi',
    'Juicy Luicy',
    'Lyodra',
    'Tiara Andini',
  ],
  indo_upbeat: [
    'Rizky Febian',
    'Tulus',
    'Sheila On 7',
    'Hivi',
    '.Feast',
    'Hindia',
    'Maliq & D Essentials',
    'RAN',
  ],
  jawa_daerah: [
    'Denny Caknan',
    'Happy Asmara',
    'Guyon Waton',
    'Ndarboy Genk',
    'Gilga Sahid',
    'Masdddho',
    'Aftershine',
    'Woro Widowati',
  ],
  asian_pop: [
    'NewJeans',
    'BLACKPINK',
    'BTS',
    'Jung Kook',
    'aespa',
    'IVE',
    'Fujii Kaze',
    'YOASOBI',
  ],
};

const JEDAG_JEDUG_RE =
  /\b(jedag|jedug|dj|remix|koplo|funkot|breakbeat|slow bass|full bass|bass betot|jj|goyang|plat kt|mangu|steacu|velocity|sped up|nightcore)\b/i;

const CLASSIC_KEYWORD_RE =
  /\b(nostalgia|90s|2000s|classic|lawas|kenangan|gold|padamu|sejati|isabella|cindai|purnama|bukan cinta biasa|mungkin nanti|separuh aku|kangen)\b/i;

const BALLAD_KEYWORD_RE =
  /\b(galau|sedih|ballad|melow|mellow|cinta|rindu|luka|sisa rasa|satu bulan|sial|komang|tak ingin|untungnya|kata mereka|penjaga hati|sempurna|hampa|separuh|kekasih|terlalu|menyesal|serana|bertaut|pesen|monolog|hati-hati|interaksi|terima kasih|bohongi|tertawan|pesan terakhir|die with a smile|when i was your man|someone like you|easy on me|all of me|say you won t let go|you are the reason|birds of a feather|vampire|drivers license)\b/i;

const HIGH_ENERGY_RE =
  /\b(dance|club|party|phonk|hyper|rock|punk|metal|upbeat|hype|remix|dj|bass|trap|hiphop|hip hop|rap|edm|disco|funk|blinding lights|starboy|levitating|espresso|cruel summer|uptown funk|shake it off|bad guy|24k magic|locked out of heaven|treasure)\b/i;

const RNB_KEYWORD_RE =
  /\b(r&b|rnb|chill|lofi|lo-fi|soul|jazz|acoustic|akustik|midnight|sunset|lately|glue song|supernatural|versace on the floor)\b/i;

const ID_MY_LEXICON_RE =
  /\b(aku|kamu|kau|cinta|rindu|hati|padamu|padaku|kekasih|setia|luka|hampa|takdir|mungkin|terlalu|bukan|sisa|seperti|menyesal|selamat|tak ingin|satu bulan|komang|sial|penjaga|tertawan|rayuan|separuh|bintang|mengapa|kenangan|pulang|serana|bertaut|kangen|untukmu|tanpa|malam|senja|pagi|hujan|yang|dengan|untuk|tidak|jangan|selalu|semua|pernah|sampai|karena|sudah|belum|masih|saja|tentang|bersama|tarot|nina|evaluasi)\b/gi;

const EN_TITLE_LEXICON_RE =
  /\b(the|you|me|my|your|we|our|love|heart|night|baby|time|never|always|want|need|know|feel|away|with|from|that|this|what|when|where|just|like|back|down|out|all|for|girl|boy|world|life|mind|eyes|tears|smile|die|kiss|touch|fall|stay|dream|lonely|tonight|forever|beautiful|without|heaven|angel|fire|stars|moon|light|shadow|ghost|broken|dancing|calling|waiting|holding|missing|running|leaving|grenade|treasure|magic|uptown|funk|save|blinding|starboy|attention|perfect|shape|water|sugar|memories|payphone|believer|someone|easy|happy|sorry|peaches|levitating|espresso)\b/gi;

const SKIT_OR_FILLER_RE =
  /\b(skit|interlude|voice\s*memo|commentary|spoken\s*word|prologue|epilogue|a\s*cappella|acapella)\b/i;

const INTRO_OUTRO_TAG_RE =
  /^(?:intro|outro)\b|\((?:intro|outro)\b[^)]*\)|\[(?:intro|outro)\b[^\]]*\]|\b(?:album\s+intro|album\s+outro)\b/i;

const UNAUTHORIZED_COVER_OR_REMIX_RE =
  /\b(cover(?:\s+by)?|karaoke|tribute(?:\s+to)?|in\s+the\s+style\s+of|parody|parodi|nightcore|sped\s*up|slowed|reverb|mashup|medley|megamix|1\s*jam|nonstop|full\s*album|reaction|siaran|instrumental|ringtone|8[\s-]?bit)\b/i;

const LIVE_VERSION_RE =
  /\b(live(?:\s+(?:at|from|in|session|version|recording|tour|unplugged|acoustic))?|mtv\s+unplugged)\b|\((?:live|live\s+at[^)]*)\)|\[(?:live|live\s+at[^\]]*)\]/i;

const REMIX_VARIANT_RE =
  /\b(remix|jedag|jedug|funkot|breakbeat|slow\s*bass|full\s*bass|dj)\b/i;

const popularityBoostById = new Map<string, number>();
const popularityBoostByIdentity = new Map<string, number>();

function recordPopularityBoost(track: Track, boost: number): void {
  if (!track || boost <= 0) return;
  if (track.id) {
    const prevIdBoost = popularityBoostById.get(track.id) || 0;
    if (boost > prevIdBoost) popularityBoostById.set(track.id, boost);
  }
  const idKey = normalizeTrackIdentityKey(track.title, track.artist);
  if (idKey && idKey !== '::') {
    const prevIdentityBoost = popularityBoostByIdentity.get(idKey) || 0;
    if (boost > prevIdentityBoost) popularityBoostByIdentity.set(idKey, boost);
  }
  if (popularityBoostById.size > 600) {
    const firstKey = popularityBoostById.keys().next().value;
    if (firstKey) popularityBoostById.delete(firstKey);
  }
  if (popularityBoostByIdentity.size > 600) {
    const firstKey = popularityBoostByIdentity.keys().next().value;
    if (firstKey) popularityBoostByIdentity.delete(firstKey);
  }
}

function lookupPopularityBoost(
  track: Track,
  explicitBoostMap?: ReadonlyMap<string, number>
): number {
  const idKey = normalizeTrackIdentityKey(track.title, track.artist);
  if (explicitBoostMap) {
    const fromExplicit =
      (track.id ? explicitBoostMap.get(track.id) : undefined) ??
      (idKey ? explicitBoostMap.get(idKey) : undefined);
    if (typeof fromExplicit === 'number' && fromExplicit > 0) {
      return fromExplicit;
    }
  }
  const byId = track.id ? popularityBoostById.get(track.id) || 0 : 0;
  const byIdentity = idKey ? popularityBoostByIdentity.get(idKey) || 0 : 0;
  return Math.max(byId, byIdentity);
}

function cleanArtistTokenText(raw: string): string {
  return (raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitArtistTokens(artist: string): string[] {
  const full = cleanArtistTokenText(artist);
  const parts = (artist || '')
    .split(/\s*(?:,|&|\/|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b|\bwith\b|\bx\b)\s*/i)
    .map(cleanArtistTokenText)
    .filter(Boolean);
  if (full && !parts.includes(full)) {
    parts.unshift(full);
  }
  return parts;
}

function matchesArtistList(artist: string, list: readonly string[]): boolean {
  const tokens = splitArtistTokens(artist);
  if (tokens.length === 0) return false;
  for (const token of tokens) {
    for (const known of list) {
      if (token === known) return true;
      if (known.length >= 5) {
        const re = new RegExp(`(?:^|\\s)${known.replace(/\s+/g, '\\s+')}(?:$|\\s)`);
        if (re.test(token)) return true;
      }
    }
  }
  return false;
}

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

export function detectLanguageRegion(track: Track): SmartLanguageRegion {
  const title = (track.title || '').trim();
  const artist = (track.artist || '').trim();
  const album = (track.album || '').trim();
  const extraCategory = (track as Track & { category?: string }).category;
  const cat = (track.mood || extraCategory || '').trim();
  const combined = `${title} ${artist} ${album} ${cat}`.toLowerCase();

  if (matchesArtistList(artist, JAWA_DAERAH_ARTISTS) || JAWA_DAERAH_RE.test(combined)) {
    return 'jawa_daerah';
  }

  if (
    /[\uac00-\ud7af\u3040-\u30ff\u4e00-\u9faf]/.test(combined) ||
    matchesArtistList(artist, ASIAN_ARTISTS) ||
    /\b(k-pop|kpop|j-pop|jpop|c-pop|cpop)\b/i.test(combined)
  ) {
    return 'asian';
  }

  const isKnownWesternArtist = matchesArtistList(artist, WESTERN_ARTISTS);
  const isKnownIndoArtist = matchesArtistList(artist, ID_MY_ARTISTS);

  if (isKnownWesternArtist && !isKnownIndoArtist) {
    return 'western';
  }
  if (isKnownIndoArtist && !isKnownWesternArtist) {
    return 'indo';
  }

  const textForLang = `${title} ${album}`;
  const idMatches = (textForLang.match(ID_MY_LEXICON_RE) || []).length;
  const enMatches = (textForLang.match(EN_TITLE_LEXICON_RE) || []).length;
  const hasIndoCat = /\b(pop indo|indo|galau|malaysia|melayu|jedag)\b/i.test(cat);
  const hasBaratCat = /\b(barat|western|english|global pop|r&b|rnb)\b/i.test(cat);

  if (isKnownWesternArtist && isKnownIndoArtist) {
    return idMatches > enMatches ? 'indo' : 'western';
  }
  if (hasBaratCat && idMatches === 0) return 'western';
  if (hasIndoCat && enMatches <= idMatches) return 'indo';
  if (idMatches > enMatches) return 'indo';
  if (idMatches > 0 && enMatches === 0) return 'indo';
  return 'western';
}

export function classifyTrackMusicalProfile(track: Track): TrackMusicalProfile {
  const title = (track.title || '').trim();
  const artist = (track.artist || '').trim();
  const album = (track.album || '').trim();
  const extraCategory = (track as Track & { category?: string }).category;
  const cat = (track.mood || extraCategory || '').trim();
  const combined = `${title} ${artist} ${album} ${cat}`.toLowerCase();
  const artistKey = normalizeArtistKey(artist);

  const languageRegion = detectLanguageRegion(track);
  let language: SmartQueueLanguage = 'en';
  if (languageRegion === 'jawa_daerah' || languageRegion === 'indo') {
    language = 'id_my';
  } else if (languageRegion === 'asian') {
    language = 'kr';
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
      matchesArtistList(artist, INDO_BALLAD_ARTISTS) ||
      BALLAD_KEYWORD_RE.test(combined) ||
      /\b(galau|sedih|ballad|slow)\b/i.test(combined)
    ) {
      genre = matchesArtistList(artist, CLASSIC_ARTISTS) ? 'classic_pop' : 'indo_ballad';
      energy = 'slow';
      subGenre = 'indo_pop_ballad';
      moodTempo = 'slow';
    } else if (
      matchesArtistList(artist, CLASSIC_ARTISTS) ||
      CLASSIC_KEYWORD_RE.test(combined) ||
      cat.toLowerCase().includes('nostalgia')
    ) {
      genre = 'classic_pop';
      energy = HIGH_ENERGY_RE.test(combined) ? 'high' : 'mid';
      subGenre = energy === 'high' ? 'indo_upbeat' : 'indo_pop_ballad';
      moodTempo = energy === 'high' ? 'upbeat' : 'mid';
    } else if (
      matchesArtistList(artist, RNB_CHILL_ARTISTS) ||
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
      matchesArtistList(artist, WESTERN_BALLAD_ARTISTS) ||
      BALLAD_KEYWORD_RE.test(combined) ||
      /\b(ballad|slow|sad|acoustic)\b/i.test(combined);
    const isRnbChill =
      matchesArtistList(artist, RNB_CHILL_ARTISTS) ||
      RNB_KEYWORD_RE.test(combined);
    const isClassic =
      matchesArtistList(artist, CLASSIC_ARTISTS) ||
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
    return new Set(recentTrackIds.slice(-40));
  }
  return recentTrackIds;
}

function toCoreTitleSet(recentCoreTitles?: ReadonlySet<string> | string[]): ReadonlySet<string> {
  if (!recentCoreTitles) return new Set<string>();
  const items = Array.isArray(recentCoreTitles)
    ? recentCoreTitles.slice(-40)
    : Array.from(recentCoreTitles).slice(-40);
  const out = new Set<string>();
  for (const raw of items) {
    const core = extractCoreTitle(raw);
    if (core) out.add(core);
  }
  return out;
}

function buildDynamicSubGenreQuery(seed: Track, profile: TrackMusicalProfile): string {
  const sig = `${seed.title || ''} ${seed.artist || ''} ${seed.genre || ''} ${seed.mood || ''}`.toLowerCase();
  if (/\b(phonk|drift|brazilian\s+phonk|funk\s+ot|jedag|jedug|breakbeat|edm|house|techno|trance|dubstep|club)\b/i.test(sig)) {
    return 'phonk edm bass boosted hits';
  }
  if (/\b(r&b|rnb|soul|neo[\s-]?soul|quiet\s+storm|slow\s+jam)\b/i.test(sig)) {
    return profile.languageRegion === 'western' ? 'english r&b soul hits' : 'r&b indonesia hits';
  }
  if (/\b(hip[\s-]?hop|rap|trap|drill|boom\s*bap)\b/i.test(sig)) {
    return profile.languageRegion === 'western' ? 'top hip hop rap hits' : 'hip hop indonesia hits';
  }
  if (/\b(rock|metal|punk|grunge|alternative|alt[\s-]?rock|pop[\s-]?punk|emo)\b/i.test(sig)) {
    return profile.languageRegion === 'western' ? 'alternative rock hits' : 'band rock indonesia populer';
  }
  if (/\b(acoustic|akustik|indie|folk|bedroom\s+pop|lo[\s-]?fi)\b/i.test(sig)) {
    return profile.languageRegion === 'western' ? 'indie acoustic chill hits' : 'indie akustik indonesia';
  }
  return SUBGENRE_QUERIES[profile.subGenre];
}

export type SmartEraBucket = 'classic_90s_2000s' | '2010s' | 'modern_2020s';

const CLASSIC_90S_2000S_ARTIST_RE =
  /\b(sheila on 7|dewa 19|peterpan|noah|padi|ungu|slank|st12|d'?masiv|nidji|samson|kerispatih|let?to|kangen band|radja|jamrud|ari lasso|rossa|krisdayanti|glenn fredly|chrisye|westlife|backstreet boys|simple plan|linkin park|green day|blink[\s-]?182|my chemical romance|avril lavigne|coldplay|usher|alicia keys|ne-?yo|akon|eminem|50 cent|maroon 5|britney spears|beyonce|rihanna|maria(h)? carey|whitney houston|boyz ii men|aaliyah|destiny'?s child|lauryn hill|craig david)\b/i;

const sessionSkipArtistPenalties = new Map<string, number>();
const sessionSkipSubGenrePenalties = new Map<SmartQueueSubGenre, number>();

export function recordSessionSkipPenalty(track: Track): void {
  if (!track || !track.title) return;
  const prof = classifyTrackMusicalProfile(track);
  if (prof.artistKey) {
    sessionSkipArtistPenalties.set(
      prof.artistKey,
      (sessionSkipArtistPenalties.get(prof.artistKey) || 0) + 1
    );
  }
  if (prof.subGenre) {
    sessionSkipSubGenrePenalties.set(
      prof.subGenre,
      (sessionSkipSubGenrePenalties.get(prof.subGenre) || 0) + 1
    );
  }
}

export function clearSessionSkipPenalties(): void {
  sessionSkipArtistPenalties.clear();
  sessionSkipSubGenrePenalties.clear();
}

export function classifyTrackEnergyLevel(
  track: Track,
  profile?: TrackMusicalProfile
): 1 | 2 | 3 | 4 {
  const prof = profile || classifyTrackMusicalProfile(track);
  const sig = `${track.title || ''} ${track.artist || ''} ${track.genre || ''} ${track.mood || ''}`.toLowerCase();

  if (
    isHighEnergyEdmOrJedag(prof, track) ||
    prof.subGenre === 'jawa_daerah' ||
    /\b(rock|metal|punk|hip[\s-]?hop|rap|trap|drill|edm|phonk|koplo|dangdut|jedag|jedug|breakbeat|funkot|club|party|dubstep|electro)\b/i.test(sig)
  ) {
    return 4;
  }
  if (
    prof.moodTempo === 'slow' ||
    /\b(acoustic|akustik|sad|galau|ballad|melow|mellow|heartbreak|piano|sleep|lullaby)\b/i.test(sig)
  ) {
    return 1;
  }
  if (
    prof.moodTempo === 'mid' ||
    /\b(r&b|rnb|soul|neo[\s-]?soul|chill|santai|lo[\s-]?fi|indie|jazz|slow jam)\b/i.test(sig)
  ) {
    return 2;
  }
  return 3;
}

export function classifyTrackEraBucket(track: Track): SmartEraBucket | null {
  const rawDate = (track.releaseDate || '').trim();
  const yearMatch = rawDate.match(/\b(19\d{2}|20\d{2})\b/);
  if (yearMatch) {
    const year = Number(yearMatch[1]);
    if (year >= 1980 && year <= 2009) return 'classic_90s_2000s';
    if (year >= 2010 && year <= 2019) return '2010s';
    if (year >= 2020 && year <= 2030) return 'modern_2020s';
  }
  const combined = `${track.title || ''} ${track.artist || ''} ${track.album || ''}`.toLowerCase();
  if (/\b(199\d|200\d|90s|2000s|nostalgia|classic|jadul|lawas)\b/i.test(combined)) {
    return 'classic_90s_2000s';
  }
  if (CLASSIC_90S_2000S_ARTIST_RE.test(combined)) {
    return 'classic_90s_2000s';
  }
  return null;
}

function pickWeightedFromTopCandidates<T extends { score: number }>(
  candidates: T[],
  topK = 6
): T | null {
  if (candidates.length === 0) return null;
  const sorted = [...candidates].sort((a, b) => b.score - a.score).slice(0, topK);
  if (sorted.length === 1) return sorted[0];

  const minScore = sorted[sorted.length - 1].score;
  const weights = sorted.map((item) => Math.max(1, item.score - minScore + 25));
  const totalWeight = weights.reduce((sum, w) => sum + w, 0);
  if (!Number.isFinite(totalWeight) || totalWeight <= 0) return sorted[0];

  let r = Math.random() * totalWeight;
  for (let i = 0; i < sorted.length; i++) {
    r -= weights[i];
    if (r <= 0) return sorted[i];
  }
  return sorted[0];
}

function isSlowBalladProfile(prof: TrackMusicalProfile): boolean {
  return (
    prof.moodTempo === 'slow' ||
    prof.genre === 'indo_ballad' ||
    prof.subGenre === 'indo_pop_ballad' ||
    prof.subGenre === 'western_ballad'
  );
}

function isHighEnergyEdmOrJedag(prof: TrackMusicalProfile, track: Track): boolean {
  if (prof.genre === 'jedag_jedug') return true;
  if (prof.energy === 'high' && prof.moodTempo === 'upbeat') {
    const combined = `${track.title} ${track.artist} ${track.mood || ''}`.toLowerCase();
    return (
      JEDAG_JEDUG_RE.test(combined) ||
      /\b(edm|club|party|phonk|hyper|dance|breakbeat|funkot|bass|electro)\b/i.test(combined)
    );
  }
  return false;
}

export function isHitQualityRadioTrack(candidate: Track, seed: Track): boolean {
  if (!candidate || !candidate.title || !candidate.artist) return false;
  const titleTrimmed = candidate.title.trim();
  const text = `${titleTrimmed} ${candidate.artist}`.trim();
  if (SKIT_OR_FILLER_RE.test(titleTrimmed) || INTRO_OUTRO_TAG_RE.test(titleTrimmed)) {
    return false;
  }
  if (UNAUTHORIZED_COVER_OR_REMIX_RE.test(text)) {
    return false;
  }
  const seedIsLive = LIVE_VERSION_RE.test(seed?.title || '');
  if (!seedIsLive && LIVE_VERSION_RE.test(titleTrimmed)) {
    return false;
  }
  const durSec = Math.round(candidate.officialDuration || candidate.duration || 0);
  if (durSec > 0 && (durSec < 95 || durSec > 420)) {
    return false;
  }
  const seedProf = classifyTrackMusicalProfile(seed);
  const seedIsRemixOrJedag =
    seedProf.genre === 'jedag_jedug' ||
    seedProf.subGenre === 'jawa_daerah' ||
    REMIX_VARIANT_RE.test(`${seed.title} ${seed.artist} ${seed.mood || ''}`);
  if (!seedIsRemixOrJedag && REMIX_VARIANT_RE.test(titleTrimmed)) {
    return false;
  }
  return true;
}

export function isAuthorizedCohesiveTrack(candidate: Track, seed: Track): boolean {
  return isHitQualityRadioTrack(candidate, seed);
}

export function scoreSmartNextCandidate(
  seed: Track,
  candidate: Track,
  recentTrackIds: ReadonlySet<string> | string[],
  sameArtistCountInQueue = 0,
  recentCoreTitles?: ReadonlySet<string> | string[],
  tasteProfile?: TasteProfileState,
  popularityBoostMap?: ReadonlyMap<string, number>
): number {
  if (!candidate || !candidate.id) return -9999;
  if (candidate.id === seed.id) return -9999;
  if (!isHitQualityRadioTrack(candidate, seed)) return -9999;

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
    return -9999;
  }

  let score = 0;

  const seedEnergy = classifyTrackEnergyLevel(seed, seedProf);
  const candEnergy = classifyTrackEnergyLevel(candidate, candProf);
  const energyDiff = Math.abs(seedEnergy - candEnergy);

  if (energyDiff === 0) {
    score += 220;
  } else if (energyDiff === 1) {
    score += 110;
  } else {
    score -= 500;
  }

  if (seedProf.subGenre === candProf.subGenre) {
    score += 140;
  } else if (seedProf.genre === candProf.genre) {
    score += 70;
  }

  const seedEra = classifyTrackEraBucket(seed);
  const candEra = classifyTrackEraBucket(candidate);
  if (seedEra && candEra) {
    if (seedEra === candEra) {
      score += 95;
    } else if (
      (seedEra === 'classic_90s_2000s' && candEra === 'modern_2020s') ||
      (seedEra === 'modern_2020s' && candEra === 'classic_90s_2000s')
    ) {
      score -= 45;
    }
  }

  const relatedGraph = RELATED_HITMAKERS_BY_ARTIST[seedProf.artistKey] || [];
  const isRelatedHitmaker =
    relatedGraph.length > 0 &&
    relatedGraph.some((rel) => normalizeArtistKey(rel) === candProf.artistKey);

  if (seedProf.artistKey && candProf.artistKey) {
    if (seedProf.artistKey === candProf.artistKey) {
      score -= 80;
    } else if (isRelatedHitmaker) {
      score += 85;
    } else if (seedProf.subGenre === candProf.subGenre && energyDiff <= 1) {
      score += 45;
    }
  }

  if (sameArtistCountInQueue > 0) {
    score -= sameArtistCountInQueue * 45;
  }

  if (candProf.artistKey) {
    const artistSkips = sessionSkipArtistPenalties.get(candProf.artistKey) || 0;
    if (artistSkips > 0) score -= Math.min(360, artistSkips * 120);
  }
  if (candProf.subGenre) {
    const subGenreSkips = sessionSkipSubGenrePenalties.get(candProf.subGenre) || 0;
    if (subGenreSkips > 0) score -= Math.min(200, subGenreSkips * 65);
  }

  const popBoost = lookupPopularityBoost(candidate, popularityBoostMap);
  if (popBoost > 0) {
    score += popBoost;
  }

  const activeProfile = tasteProfile || readTasteProfile();
  const tasteBreakdown = scoreCandidateTaste(candidate, activeProfile, seedProf.languageRegion);
  score += tasteBreakdown.total;

  return score;
}

export function pickSmartNextTrack(
  seed: Track,
  pool: Track[],
  recentTrackIds: ReadonlySet<string> | string[],
  recentCoreTitles?: ReadonlySet<string> | string[],
  tasteProfile?: TasteProfileState
): Track | null {
  const recentSet = toIdSet(recentTrackIds);
  const recentCoreSet = toCoreTitleSet(recentCoreTitles);
  const seedKey = normalizeTrackIdentityKey(seed.title, seed.artist);
  const seedCore = extractCoreTitle(seed.title);
  const seedProf = classifyTrackMusicalProfile(seed);
  const activeProfile = tasteProfile || readTasteProfile();

  const diffArtistCandidates: Array<{ track: Track; score: number }> = [];
  const allCandidates: Array<{ track: Track; score: number }> = [];

  for (const cand of pool) {
    if (!cand || !cand.id || cand.id === seed.id) continue;
    const candCore = extractCoreTitle(cand.title);
    if (seedCore && candCore && candCore === seedCore) continue;
    if (candCore && recentCoreSet.has(candCore)) continue;
    if (normalizeTrackIdentityKey(cand.title, cand.artist) === seedKey) continue;

    const candProf = classifyTrackMusicalProfile(cand);
    if (candProf.languageRegion !== seedProf.languageRegion) continue;
    if (!isHitQualityRadioTrack(cand, seed)) continue;

    const score = scoreSmartNextCandidate(seed, cand, recentSet, 0, recentCoreSet, activeProfile);
    if (score <= -150) continue;

    const isDifferentArtist =
      !seedProf.artistKey || !candProf.artistKey || candProf.artistKey !== seedProf.artistKey;
    if (isDifferentArtist) {
      diffArtistCandidates.push({ track: cand, score });
    }
    allCandidates.push({ track: cand, score });
  }

  const chosen =
    pickWeightedFromTopCandidates(diffArtistCandidates, 6) ||
    pickWeightedFromTopCandidates(allCandidates, 6);
  return chosen ? chosen.track : null;
}

export function buildCohesiveSmartQueue(
  seed: Track,
  pool: Track[],
  recentTrackIds: ReadonlySet<string> | string[],
  maxUpcoming = 15,
  recentCoreTitles?: ReadonlySet<string> | string[],
  tasteProfile?: TasteProfileState,
  popularityBoostMap?: ReadonlyMap<string, number>
): Track[] {
  const recentSet = toIdSet(recentTrackIds);
  const recentCoreSet = toCoreTitleSet(recentCoreTitles);
  const activeProfile = tasteProfile || readTasteProfile();
  const seedProf = classifyTrackMusicalProfile(seed);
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
    if (detectLanguageRegion(cand) !== seedProf.languageRegion) continue;
    if (!isHitQualityRadioTrack(cand, seed)) continue;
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

    const diffCandidates: Array<{ idx: number; score: number }> = [];
    const anyCandidates: Array<{ idx: number; score: number }> = [];

    for (let i = 0; i < remaining.length; i++) {
      const cand = remaining[i];
      const artKey = normalizeArtistKey(cand.artist);
      const isSameAsPrev = Boolean(artKey && prevArtist && artKey === prevArtist);
      let s = scoreSmartNextCandidate(
        seed,
        cand,
        recentSet,
        artistCounts.get(artKey) || 0,
        recentCoreSet,
        activeProfile,
        popularityBoostMap
      );
      if (isSameAsPrev) {
        s -= 260;
      }
      if (s <= -150) continue;
      if (!isSameAsPrev) {
        diffCandidates.push({ idx: i, score: s });
      }
      anyCandidates.push({ idx: i, score: s });
    }

    const chosen =
      pickWeightedFromTopCandidates(diffCandidates, 6) ||
      pickWeightedFromTopCandidates(anyCandidates, 6);
    if (!chosen) {
      break;
    }

    const picked = remaining.splice(chosen.idx, 1)[0];
    ordered.push(picked);
    const pKey = normalizeArtistKey(picked.artist);
    if (pKey) {
      artistCounts.set(pKey, (artistCounts.get(pKey) || 0) + 1);
    }
  }

  return [seed, ...ordered];
}

export function countCohesiveUnplayedTracks(
  seed: Track,
  candidates: Track[],
  recentTrackIds: ReadonlySet<string> | string[],
  recentCoreTitles?: ReadonlySet<string> | string[]
): number {
  const recentSet = toIdSet(recentTrackIds);
  const recentCoreSet = toCoreTitleSet(recentCoreTitles);
  const seedProf = classifyTrackMusicalProfile(seed);
  const seedCore = extractCoreTitle(seed.title);
  const seenCores = new Set<string>(seedCore ? [seedCore] : []);
  let count = 0;

  for (const cand of candidates) {
    if (!cand || !cand.id || cand.id === seed.id || recentSet.has(cand.id)) continue;
    const candCore = extractCoreTitle(cand.title);
    if (candCore && (recentCoreSet.has(candCore) || seenCores.has(candCore))) continue;
    if (!isHitQualityRadioTrack(cand, seed)) continue;
    const candProf = classifyTrackMusicalProfile(cand);
    if (candProf.languageRegion !== seedProf.languageRegion) continue;
    if (candCore) seenCores.add(candCore);
    count += 1;
  }

  return count;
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

async function queryItunesDynamicTracks(
  query: string,
  country = 'ID',
  limit = 25,
  popularityBoostMap?: Map<string, number>
): Promise<Track[]> {
  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(
    query
  )}&country=${country}&media=music&entity=song&limit=${limit}`;
  const data = (await fetchJsonSmart(url, 3200)) as {
    results?: Array<{
      trackId?: number;
      trackName?: string;
      artistName?: string;
      collectionName?: string;
      artworkUrl100?: string;
      trackTimeMillis?: number;
      releaseDate?: string;
    }>;
  } | null;
  if (!Array.isArray(data?.results)) return [];

  const tracks: Track[] = [];
  let rank = 0;
  for (const item of data.results) {
    const title = (item.trackName || '').trim();
    const artist = (item.artistName || '').trim();
    const durSec = Math.round((item.trackTimeMillis || 0) / 1000);
    if (!title || !artist || durSec < 125 || durSec > 360) continue;
    const art = (item.artworkUrl100 || '').replace('100x100bb', '600x600bb');
    const track: Track = {
      id: `smart_it_${item.trackId || Math.abs(title.length * 997)}`,
      title,
      artist,
      album: item.collectionName || 'Rekomendasi Cerdas',
      artworkUrl: art,
      streamUrl: '',
      duration: durSec,
      officialDuration: durSec,
      ...(item.releaseDate ? { releaseDate: item.releaseDate } : {}),
      source: 'itunes',
    };
    const boost = rank < 5 ? 120 - rank * 8 : rank < 10 ? 60 : 25;
    recordPopularityBoost(track, boost);
    if (popularityBoostMap) {
      popularityBoostMap.set(track.id, boost);
      const idKey = normalizeTrackIdentityKey(track.title, track.artist);
      if (idKey && idKey !== '::') popularityBoostMap.set(idKey, boost);
    }
    rank += 1;
    tracks.push(track);
  }
  return tracks;
}

function extractRunsText(node: unknown): string {
  if (!node || typeof node !== 'object') return '';
  const rec = node as { simpleText?: string; runs?: Array<{ text?: string }> };
  if (typeof rec.simpleText === 'string') return rec.simpleText.trim();
  if (Array.isArray(rec.runs)) {
    return rec.runs.map((r) => r?.text || '').join('').trim();
  }
  return '';
}

function parseDurationLabelSec(label: string): number {
  const m = (label || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return 200;
  return Number(m[1]) * 60 + Number(m[2]);
}

async function queryYtMusicDynamicTracks(query: string): Promise<Track[]> {
  const payload = await fetchJsonSmart(
    'https://music.youtube.com/youtubei/v1/search?prettyPrint=false',
    3000,
    {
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
    }
  );
  if (!payload || typeof payload !== 'object') return [];

  const results: Track[] = [];
  const seenVid = new Set<string>();
  const compilationRe =
    /\b(kumpulan|playlist|nonstop|full album|medley|compilation|bersama|top \d+|hits terbaik)\b/i;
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
          return extractRunsText(textObj);
        };
        const title = extractTxt(0);
        const subParts = extractTxt(1)
          .split('•')
          .map((s) => s.trim())
          .filter(Boolean)
          .filter((p) => !/^(song|lagu|video|single|ep|album|artist|artis)$/i.test(p));
        const artist = (subParts[0] || '').replace(/\s*-\s*topic$/i, '').trim();
        const durStr = subParts.find((p) => /^\d{1,2}:\d{2}$/.test(p));
        const durSec = durStr ? parseDurationLabelSec(durStr) : 200;
        if (title && artist && !compilationRe.test(title) && durSec >= 95 && durSec <= 420) {
          seenVid.add(vid);
          const track: Track = {
            id: `smart_yt_${vid}`,
            title,
            artist,
            album: 'YouTube Music',
            artworkUrl: `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
            streamUrl: '',
            duration: durSec,
            officialDuration: durSec,
            pipedVideoId: vid,
            searchQuery: `${title} ${artist}`,
            source: 'piped',
          };
          const boost = results.length < 5 ? 110 - results.length * 6 : 60;
          recordPopularityBoost(track, boost);
          results.push(track);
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

async function resolveSeedVideoId(seed: Track): Promise<string> {
  const direct = (seed.pipedVideoId || seed.candidateVideoIds?.[0] || '').trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(direct)) return direct;

  const query = `${seed.title} ${seed.artist}`.trim();
  if (!query) return '';
  const searchResults = await queryYtMusicDynamicTracks(query);
  return searchResults[0]?.pipedVideoId || '';
}

export async function fetchYoutubeMusicUpNextRadio(
  seed: Track,
  popularityBoostMap?: Map<string, number>
): Promise<Track[]> {
  const videoId = await resolveSeedVideoId(seed);
  if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) return [];

  const payload = await fetchJsonSmart(
    'https://music.youtube.com/youtubei/v1/next?prettyPrint=false',
    3400,
    {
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
        videoId,
        playlistId: `RDAMVM${videoId}`,
        isAudioOnly: true,
      }),
    }
  );
  if (!payload || typeof payload !== 'object') return [];

  const radioTracks: Track[] = [];
  const seenVid = new Set<string>([videoId]);
  const walk = (node: unknown) => {
    if (!node || typeof node !== 'object' || radioTracks.length >= 20) return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    const rec = node as Record<string, unknown>;
    const panel = rec.playlistPanelVideoRenderer as Record<string, unknown> | undefined;
    if (panel) {
      const vid = String(panel.videoId || '').trim();
      if (/^[a-zA-Z0-9_-]{11}$/.test(vid) && !seenVid.has(vid)) {
        const title = extractRunsText(panel.title);
        const byline = extractRunsText(panel.longBylineText) || extractRunsText(panel.shortBylineText);
        const bylineParts = byline
          .split('•')
          .map((p) => p.trim())
          .filter(Boolean)
          .filter((p) => !/^(song|lagu|video|views|tayangan)$/i.test(p));
        const artist = (bylineParts[0] || '').replace(/\s*-\s*topic$/i, '').trim();
        const durLabel = extractRunsText(panel.lengthText);
        const durSec = durLabel ? parseDurationLabelSec(durLabel) : 200;
        const thumbs = (panel.thumbnail as { thumbnails?: Array<{ url?: string }> } | undefined)
          ?.thumbnails;
        const artwork =
          (Array.isArray(thumbs) && thumbs.length > 0
            ? thumbs[thumbs.length - 1]?.url
            : '') || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;

        if (title && artist && durSec >= 95 && durSec <= 420) {
          seenVid.add(vid);
          const track: Track = {
            id: `smart_ytm_${vid}`,
            title,
            artist,
            album: 'YouTube Music Radio',
            artworkUrl: artwork,
            streamUrl: '',
            duration: durSec,
            officialDuration: durSec,
            pipedVideoId: vid,
            searchQuery: `${title} ${artist}`,
            source: 'piped',
          };
          const boost = radioTracks.length < 8 ? 120 - radioTracks.length * 4 : 85;
          recordPopularityBoost(track, boost);
          if (popularityBoostMap) {
            popularityBoostMap.set(track.id, boost);
            const idKey = normalizeTrackIdentityKey(track.title, track.artist);
            if (idKey && idKey !== '::') popularityBoostMap.set(idKey, boost);
          }
          radioTracks.push(track);
        }
      }
    }
    for (const val of Object.values(rec)) {
      if (val && typeof val === 'object') walk(val);
    }
  };
  walk(payload);

  return radioTracks;
}

function getRelatedHitmakerQueries(seed: Track, profile: TrackMusicalProfile): string[] {
  const byArtist = RELATED_HITMAKERS_BY_ARTIST[profile.artistKey];
  const bySubGenre = DEFAULT_HITMAKERS_BY_SUBGENRE[profile.subGenre] || [];
  const merged: string[] = [];
  const seen = new Set<string>([profile.artistKey]);

  for (const name of [...(byArtist || []), ...bySubGenre]) {
    const key = normalizeArtistKey(name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    merged.push(name);
    if (merged.length >= 4) break;
  }
  return merged;
}

interface DeezerApiTrackItem {
  id?: number;
  title?: string;
  duration?: number;
  artist?: { id?: number; name?: string };
  album?: { title?: string; cover_xl?: string; cover_big?: string; cover_medium?: string };
  release_date?: string;
}

function normalizeDeezerRadioTrack(item: DeezerApiTrackItem): Track | null {
  const title = (item.title || '').trim();
  const artist = (item.artist?.name || '').trim();
  const dur = typeof item.duration === 'number' ? Math.round(item.duration) : 0;
  const art = item.album?.cover_xl || item.album?.cover_big || item.album?.cover_medium || '';
  if (!item.id || !title || !artist || dur < 95 || dur > 420) return null;
  return {
    id: `smart_dz_${item.id}`,
    title,
    artist,
    album: item.album?.title || 'Deezer Radio',
    artworkUrl: art.startsWith('https://') ? art : '',
    streamUrl: '',
    searchQuery: `${title} ${artist}`.trim(),
    source: 'deezer',
    duration: dur,
    officialDuration: dur,
    ...(item.release_date ? { releaseDate: item.release_date } : {}),
  };
}

export async function fetchDeezerArtistRadio(
  seed: Track,
  popularityBoostMap?: Map<string, number>
): Promise<Track[]> {
  const seedArtist = (seed.artist || '')
    .split(/\s*(?:,|&|\/|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b)\s*/i)[0]
    .trim();
  if (!seedArtist) return [];

  const searchQuery = `artist:"${seedArtist}" track:"${seed.title || ''}"`;
  const searchUrl = `https://api.deezer.com/search?q=${encodeURIComponent(searchQuery)}&limit=3`;
  const searchRes = (await fetchJsonSmart(searchUrl, 3000)) as {
    data?: DeezerApiTrackItem[];
  } | null;

  let artistId = searchRes?.data?.[0]?.artist?.id || 0;
  if (!artistId) {
    const fallbackUrl = `https://api.deezer.com/search/artist?q=${encodeURIComponent(seedArtist)}&limit=1`;
    const fallbackRes = (await fetchJsonSmart(fallbackUrl, 2500)) as {
      data?: Array<{ id?: number }>;
    } | null;
    artistId = fallbackRes?.data?.[0]?.id || 0;
  }
  if (!artistId) return [];

  const [radioRes, relatedRes] = await Promise.all([
    fetchJsonSmart(`https://api.deezer.com/artist/${artistId}/radio?limit=25`, 3200) as Promise<{
      data?: DeezerApiTrackItem[];
    } | null>,
    fetchJsonSmart(`https://api.deezer.com/artist/${artistId}/related?limit=10`, 3000) as Promise<{
      data?: Array<{ id?: number; name?: string }>;
    } | null>,
  ]);

  const out: Track[] = [];
  const seenIds = new Set<string>();

  const pushItems = (items: DeezerApiTrackItem[] | undefined, baseBoost: number) => {
    if (!Array.isArray(items)) return;
    items.forEach((raw, idx) => {
      const track = normalizeDeezerRadioTrack(raw);
      if (!track || seenIds.has(track.id)) return;
      seenIds.add(track.id);
      const boost = Math.max(40, baseBoost - idx * 2);
      recordPopularityBoost(track, boost);
      if (popularityBoostMap) {
        popularityBoostMap.set(track.id, boost);
        const idKey = normalizeTrackIdentityKey(track.title, track.artist);
        if (idKey && idKey !== '::') popularityBoostMap.set(idKey, boost);
      }
      out.push(track);
    });
  };

  pushItems(radioRes?.data, 115);

  const relatedIds = (relatedRes?.data || [])
    .map((r) => r.id)
    .filter((id): id is number => typeof id === 'number' && id > 0)
    .slice(0, 4);

  if (relatedIds.length > 0) {
    const topSettled = await Promise.allSettled(
      relatedIds.map(
        (relId) =>
          fetchJsonSmart(`https://api.deezer.com/artist/${relId}/top?limit=5`, 2600) as Promise<{
            data?: DeezerApiTrackItem[];
          } | null>
      )
    );
    for (const s of topSettled) {
      if (s.status === 'fulfilled') {
        pushItems(s.value?.data, 95);
      }
    }
  }

  return out;
}

export async function fetchCohesiveSmartNextCandidates(
  seed: Track,
  recentTrackIds: ReadonlySet<string> | string[],
  recentCoreTitles?: ReadonlySet<string> | string[],
  tasteProfile?: TasteProfileState
): Promise<Track[]> {
  if (typeof document !== 'undefined' && document.hidden) {
    return [];
  }
  const activeProfile = tasteProfile || readTasteProfile();
  const profile = classifyTrackMusicalProfile(seed);
  const dominantSummary = getDominantTasteSummary(activeProfile);
  const subGenreQuery = buildDynamicSubGenreQuery(seed, profile);
  const dominantGenreQuery =
    dominantSummary.languageRegion === profile.languageRegion
      ? SUBGENRE_QUERIES[dominantSummary.subGenre] || subGenreQuery
      : subGenreQuery;
  const seedArtist = (seed.artist || '')
    .split(/\s*(?:,|&|\/|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b)\s*/i)[0]
    .trim();

  const popularityMap = new Map<string, number>();
  const relatedHitmakers = getRelatedHitmakerQueries(seed, profile);
  const isWestern = profile.languageRegion === 'western';

  const requests: Array<Promise<Track[]>> = [
    fetchYoutubeMusicUpNextRadio(seed, popularityMap),
    fetchDeezerArtistRadio(seed, popularityMap),
  ];

  if (seedArtist) {
    requests.push(queryItunesDynamicTracks(seedArtist, 'ID', 25, popularityMap));
    if (isWestern) {
      requests.push(queryItunesDynamicTracks(seedArtist, 'US', 25, popularityMap));
    }
  }
  for (const hitmaker of relatedHitmakers) {
    requests.push(queryItunesDynamicTracks(hitmaker, isWestern ? 'US' : 'ID', 25, popularityMap));
  }
  requests.push(queryItunesDynamicTracks(subGenreQuery, 'ID', 25, popularityMap));
  if (isWestern) {
    requests.push(queryItunesDynamicTracks(subGenreQuery, 'US', 25, popularityMap));
  }
  if (dominantGenreQuery && dominantGenreQuery !== subGenreQuery) {
    requests.push(queryItunesDynamicTracks(dominantGenreQuery, isWestern ? 'US' : 'ID', 25, popularityMap));
  }

  const settled = await Promise.allSettled(requests);

  const recentSet = toIdSet(recentTrackIds);
  const recentCoreSet = toCoreTitleSet(recentCoreTitles);
  const seedCore = extractCoreTitle(seed.title);

  const raw: Track[] = [];
  for (const item of settled) {
    if (item.status !== 'fulfilled' || !Array.isArray(item.value)) continue;
    for (const cand of item.value) {
      if (!cand || !cand.id || recentSet.has(cand.id)) continue;
      const candCore = extractCoreTitle(cand.title);
      if (candCore && (candCore === seedCore || recentCoreSet.has(candCore))) continue;
      if (!isHitQualityRadioTrack(cand, seed)) continue;
      if (detectLanguageRegion(cand) !== profile.languageRegion) continue;
      raw.push(cand);
    }
  }

  return buildCohesiveSmartQueue(
    seed,
    raw,
    recentTrackIds,
    15,
    recentCoreTitles,
    activeProfile,
    popularityMap
  ).slice(1);
}

export function getUpcomingLookaheadTracks(
  currentTrack: Track | null,
  queue: Track[],
  count = 10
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

export const PLAY_HISTORY_STORAGE_KEY = 'soundway_play_history_v1';
export const MAX_PLAY_HISTORY_ITEMS = 50;

export function loadPlayHistoryStack(): Track[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(PLAY_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid: Track[] = [];
    for (const item of parsed) {
      if (item && typeof item === 'object' && typeof item.id === 'string' && typeof item.title === 'string') {
        valid.push(item as Track);
      }
    }
    return valid.slice(-MAX_PLAY_HISTORY_ITEMS);
  } catch {
    return [];
  }
}

export function savePlayHistoryStack(stack: Track[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(
      PLAY_HISTORY_STORAGE_KEY,
      JSON.stringify(stack.slice(-MAX_PLAY_HISTORY_ITEMS))
    );
  } catch {
    // ignore storage quota errors
  }
}

export function pushPlayHistoryTrack(
  stack: Track[],
  outgoingTrack: Track | null | undefined
): Track[] {
  if (!outgoingTrack || !outgoingTrack.id) return stack;
  const top = stack[stack.length - 1];
  if (top && top.id === outgoingTrack.id) {
    return stack;
  }
  const next = [...stack, outgoingTrack];
  return next.length > MAX_PLAY_HISTORY_ITEMS
    ? next.slice(next.length - MAX_PLAY_HISTORY_ITEMS)
    : next;
}

export function popPlayHistoryTrack(stack: Track[]): {
  prevTrack: Track | null;
  nextStack: Track[];
} {
  if (!Array.isArray(stack) || stack.length === 0) {
    return { prevTrack: null, nextStack: [] };
  }
  const copy = [...stack];
  while (copy.length > 0) {
    const popped = copy.pop();
    if (popped && popped.id) {
      return { prevTrack: popped, nextStack: copy };
    }
  }
  return { prevTrack: null, nextStack: [] };
}
