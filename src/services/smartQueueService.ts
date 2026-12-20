import { Capacitor, CapacitorHttp } from '@capacitor/core';
import type {
  SmartFormatMode,
  SmartLanguageBucket,
  SmartSubRegion,
  Track,
} from '../types/music';
import {
  getCrossSessionBanSets,
  getDominantTasteSummary,
  readTasteProfile,
  recordRecentPlayedHistory,
  scoreCandidateTaste,
  type TasteProfileState,
} from './tasteProfileService';
import {
  canPerformNetworkRequest,
  isAppIdlePaused,
  optimizeArtworkUrl,
  registerBackgroundAbortController,
} from './audioResolver';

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
  | 'indo_galau'
  | 'indo_pop_upbeat'
  | 'indo_indie_chill'
  | 'indo_rock_2000s'
  | 'indo_hiphop_rnb'
  | 'jawa_koplo'
  | 'timur_pop'
  | 'jedag_jedug_edm'
  | 'western_pop'
  | 'western_rnb_soul'
  | 'western_indie_alt'
  | 'western_hiphop'
  | 'western_rock'
  | 'western_ballad'
  | 'kpop'
  | 'jpop';
export type SmartMoodTempo = 'slow' | 'mid' | 'upbeat';
export type SmartEnergyLevel = 1 | 2 | 3 | 4 | 5;
export type SmartMoodDNA = 'galau' | 'chill' | 'upbeat' | 'party' | 'intense';

export interface TrackMusicalProfile {
  genre: SmartQueueGenre;
  energy: SmartQueueEnergy;
  language: SmartQueueLanguage;
  languageRegion: SmartLanguageRegion;
  subGenre: SmartQueueSubGenre;
  moodTempo: SmartMoodTempo;
  artistKey: string;
}

export interface TrackDNA {
  languageBucket: SmartLanguageBucket;
  subRegion?: SmartSubRegion;
  subGenre: SmartQueueSubGenre;
  formatMode: SmartFormatMode;
  energyLevel: SmartEnergyLevel;
  mood: SmartMoodDNA;
  era: SmartEraBucket | null;
  artistKey: string;
}

const SUBGENRE_QUERIES: Record<SmartQueueSubGenre, string> = {
  indo_galau: 'pop ballad indonesia galau hits',
  indo_pop_upbeat: 'indonesian pop hits',
  indo_indie_chill: 'indie akustik chill indonesia',
  indo_rock_2000s: 'band rock pop indonesia 2000an hits',
  indo_hiphop_rnb: 'r&b hip hop indonesia hits',
  jawa_koplo: 'lagu jawa koplo populer',
  timur_pop: 'lagu timur indonesia viral hits',
  jedag_jedug_edm: 'dj remix jedag jedug viral tiktok indonesia',
  western_pop: 'top global english pop hits',
  western_rnb_soul: 'english r&b soul slow jam hits',
  western_indie_alt: 'western indie chill alternative hits',
  western_hiphop: 'top hip hop rap hits',
  western_rock: 'alternative rock classic hits',
  western_ballad: 'top english pop ballad hits',
  kpop: 'kpop hits popular',
  jpop: 'jpop japanese anime city pop hits',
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
  'om pallapa',
  'new pallapa',
  'vita alvia',
  'syahiba saufa',
  'esa risty',
  'difarina indra',
  'ngatmombilung',
  'pendhoza',
  'caknan',
  'anggis devaki',
  'via vallen',
  'nella kharisma',
  'tasya rosmala',
  'soimah',
  'omwawes',
  'wawes',
];

const JAWA_DAERAH_RE =
  /\b(koplo|jawa|ambyar|tresno|rondo|ati|loro|mendung|satru|nemen|kalih welasku|kartonyono|rungkad|cundamani|kisinan|dumes|pamer bojo|wirang|klebus|sanes|bojo|wes tatas|sigar|lamunan|tanpo tresnamu|sampek tuwek|widodari|lintang ati|pingal|menungso ora toto|madiun ngawi|cidro|sewu kutho|layang kangen|banyu langit|campursari|tampar|dadi siji|rasa bali)\b/i;

const DAERAH_SUNDA_ARTISTS = [
  'doel sumbang',
  'darso',
  'ade astrid',
  'yayan jatnika',
  'rita tila',
  'nining meida',
  'asep balon',
];

const DAERAH_SUNDA_RE =
  /\b(sunda|runtah|mojang|talak tilu|manuk dadali|bubuy bulan|es lilin|kalangkang|emut bae|curug cinulang|pangandaran|jang)\b/i;

const DAERAH_TIMUR_RE =
  /\b(timur|ambon|maluku|papua|tabola bale|kaka main salah|sa su|ko pu|pace|nona timur|su sayang|jang ganggu|parcuma|beta berjuang|nyong)\b/i;

const DAERAH_MINANG_MELAYU_BATAK_ARTISTS = [
  'thomas arya',
  'fauzana',
  'elsa pitaloka',
  'ipank',
  'andra respati',
  'rayola',
  'arief',
  'yollanda',
  'maulana wijaya',
  'ovhi firsty',
  'david iztambul',
  'vicky koga',
  'trio lamtama',
  'style voice',
  'nainggolan',
  'exist',
  'slam',
  'iklim',
  'ukays',
  'spoon',
];

const DAERAH_MINANG_MELAYU_BATAK_RE =
  /\b(minang|padang|cinto|denai|bananti|mananti|babaliak|rancak|batak|holong|tapanuli|toba|boruku|hasian|roha|mardua|isabella|suci dalam debu|mencari alasan|gerimis mengundang|rindu serindu rindunya)\b/i;

const DJ_EDM_ARTISTS = [
  'weird genius',
  'whisnu santika',
  'feel koplo',
  'alan walker',
  'marshmello',
  'martin garrix',
  'calvin harris',
  'david guetta',
  'dj snake',
  'tiesto',
  'zedd',
  'alesso',
  'avicii',
  'the chainsmokers',
  'illenium',
  'kygo',
  'saixse',
  'muslih fvnky',
  'dj opus',
  'dj komang',
];

const KPOP_ONLY_ARTISTS = [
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
  'nct 127',
  'nct dream',
  'jungkook',
  'jung kook',
  'jimin',
  'suga',
  'taeyeon',
  'jennie',
  'rose',
  'rosé',
  'illit',
  'babymonster',
  'kiss of life',
  'itzy',
  'enhypen',
  'txt',
  'tomorrow x together',
  'red velvet',
  'mamamoo',
  'g dragon',
  'bigbang',
  '2ne1',
  'iu',
  'bibi',
  'g i dle',
  'gidle',
  'riize',
  'boynextdoor',
  'zerobaseone',
  'ateez',
  'monsta x',
  'got7',
  'treasure',
  'day6',
  'katseye',
  'zico',
  'dean',
  'crush',
  'psy',
  'heize',
  'baekhyun',
  'hwasa',
];

const OTHER_INTL_ARTISTS = [
  'bad bunny',
  'karol g',
  'j balvin',
  'maluma',
  'shakira',
  'enrique iglesias',
  'luis fonsi',
  'daddy yankee',
  'peso pluma',
  'feid',
  'rauw alejandro',
  'arijit singh',
  'shreya ghoshal',
  'atif aslam',
  'pritam',
  'neha kakkar',
  'jubin nautiyal',
  'maher zain',
  'amr diab',
  'nancy ajram',
  'jeff satur',
  'jay chou',
  'eason chan',
];

const ASIAN_ARTISTS = [
  ...KPOP_ONLY_ARTISTS,
  'yoasobi',
  'fujii kaze',
  'ado',
  'imase',
  'kenshi yonezu',
  'official hige dandism',
  'radwimps',
  'king gnu',
  'vaundy',
  'aimer',
  'eve',
  'yuuri',
  'hikaru utada',
  'mrs green apple',
  'perfume',
  'arashi',
  'one ok rock',
  'creepy nuts',
  'tatsuya kitani',
  'yorushika',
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
  'jason ranti',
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

const JPOP_ARTISTS = [
  'yoasobi',
  'fujii kaze',
  'ado',
  'imase',
  'kenshi yonezu',
  'official hige dandism',
  'radwimps',
  'king gnu',
  'vaundy',
  'aimer',
  'eve',
  'yuuri',
  'hikaru utada',
  'mrs green apple',
  'perfume',
  'arashi',
  'one ok rock',
  'babymetal',
  'atarashii gakko',
  'creepy nuts',
  'tatsuya kitani',
  'yorushika',
  'zutomayo',
  'sekai no owari',
  'back number',
  'miki matsubara',
  'mariya takeuchi',
  'anri',
];

const TIMUR_POP_ARTISTS = [
  'wizz baker',
  'justy aldrin',
  'vicky salamor',
  'toton caribo',
  'fresly nikijuluw',
  'mario g klau',
  'near',
  'doddie latuharhary',
  'glenn sebastian',
  'jacson zeran',
  'ona hetharua',
  'shine of black',
  'mace purba',
  'juan reza',
];

const INDO_INDIE_ARTISTS = [
  'hindia',
  'feast',
  'baskara putra',
  'lomba sihir',
  'reality club',
  'pamungkas',
  'nadin amizah',
  'sal priadi',
  'fourtwnty',
  'payung teduh',
  'ardhito pramono',
  'soegi bornean',
  'kunto aji',
  'danilla',
  'jason ranti',
  'coldiac',
  'barasuara',
  'efek rumah kaca',
  'perunggu',
  'rumah sakit',
  'dere',
  'febinda putranda',
  'idgitaf',
];

const INDO_ROCK_2000S_ARTISTS = [
  'sheila on 7',
  'dewa 19',
  'peterpan',
  'noah',
  'padi',
  'ungu',
  'slank',
  'kotak',
  'jamrud',
  'gigi',
  'nidji',
  'd masiv',
  'kerispatih',
  'ada band',
  'letto',
  'armada',
  'wali',
  'kangen band',
  'st12',
  'setia band',
  'hijau daun',
  'papinka',
  'd bagindas',
  'bagindas',
  'last child',
  'virzha',
  'geisha',
  'vierratale',
  'vierra',
];

const INDO_HIPHOP_RNB_ARTISTS = [
  'ramengvrl',
  'saykoji',
  'tuan tigabelas',
  'basboi',
  'agnez mo',
  'marion jola',
  'gangga',
  'adriana',
  'teza sumendra',
  'gac',
  'kaleb j',
];

const WESTERN_HIPHOP_ARTISTS = [
  'drake',
  'kendrick lamar',
  'travis scott',
  'kanye west',
  'eminem',
  'post malone',
  'rich brian',
  '50 cent',
  'playboi carti',
  'future',
  'metro boomin',
  'j cole',
  'tyler the creator',
  'doja cat',
  'nicki minaj',
];

const WESTERN_ROCK_ARTISTS = [
  'linkin park',
  'green day',
  'simple plan',
  'oasis',
  'radiohead',
  'bon jovi',
  'scorpions',
  'queen',
  'arctic monkeys',
  'blink 182',
  'my chemical romance',
  'coldplay',
  'imagine dragons',
  'onerepublic',
  'paramore',
  'nirvana',
  'foo fighters',
];

const WESTERN_INDIE_ALT_ARTISTS = [
  'lany',
  'keshi',
  'joji',
  'niki',
  'laufey',
  'clairo',
  'beabadoobee',
  'cigarettes after sex',
  'wave to earth',
  'the neighbourhood',
  'chase atlantic',
  'jeremy zucker',
  'lauv',
  'conan gray',
  'd4vd',
  'billie eilish',
  'lana del rey',
];

const WESTERN_RNB_SOUL_ARTISTS = [
  'sza',
  'daniel caesar',
  'frank ocean',
  'giveon',
  'khalid',
  'usher',
  'chris brown',
  'ne yo',
  'alicia keys',
  'brian mcknight',
  'bruno major',
  'silk sonic',
  'beyonce',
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
  indo_galau: [
    'Bernadya',
    'Mahalini',
    'Tulus',
    'Juicy Luicy',
    'Lyodra',
    'Tiara Andini',
    'Fabio Asher',
    'Raim Laode',
  ],
  indo_pop_upbeat: [
    'Rizky Febian',
    'Hivi',
    'RAN',
    'Maliq & D Essentials',
    'Raisa',
    'Tulus',
    'Afgan',
    'Isyana Sarasvati',
  ],
  indo_indie_chill: [
    'Hindia',
    '.Feast',
    'Lomba Sihir',
    'Nadin Amizah',
    'Sal Priadi',
    'Pamungkas',
    'Fourtwnty',
    'Reality Club',
  ],
  indo_rock_2000s: [
    'Sheila On 7',
    'Dewa 19',
    'NOAH',
    'Peterpan',
    'Ungu',
    'Padi',
    'Nidji',
    'D Masiv',
  ],
  indo_hiphop_rnb: [
    'Rizky Febian',
    'Teza Sumendra',
    'Marion Jola',
    'Kaleb J',
    'Agnez Mo',
    'Gangga',
    'Afgan',
    'Ramengvrl',
  ],
  jawa_koplo: [
    'Denny Caknan',
    'Happy Asmara',
    'Guyon Waton',
    'Ndarboy Genk',
    'Gilga Sahid',
    'Masdddho',
    'Aftershine',
    'Woro Widowati',
  ],
  timur_pop: [
    'Wizz Baker',
    'Justy Aldrin',
    'Fresly Nikijuluw',
    'Toton Caribo',
    'Vicky Salamor',
    'Mario G Klau',
    'Near',
    'Shine Of Black',
  ],
  jedag_jedug_edm: [
    'Weird Genius',
    'Diskoria',
    'Alan Walker',
    'DJ Remix',
    'NDX A.K.A.',
    'Whisnu Santika',
    'Feel Koplo',
    'The Chainsmokers',
  ],
  western_pop: [
    'Bruno Mars',
    'The Weeknd',
    'Dua Lipa',
    'Sabrina Carpenter',
    'Justin Bieber',
    'Charlie Puth',
    'Ariana Grande',
    'Taylor Swift',
  ],
  western_rnb_soul: [
    'SZA',
    'Daniel Caesar',
    'Frank Ocean',
    'Giveon',
    'Khalid',
    'Usher',
    'Silk Sonic',
    'Alicia Keys',
  ],
  western_indie_alt: [
    'LANY',
    'Keshi',
    'NIKI',
    'Joji',
    'Billie Eilish',
    'Laufey',
    'Wave to Earth',
    'Cigarettes After Sex',
  ],
  western_hiphop: [
    'Kendrick Lamar',
    'Drake',
    'Post Malone',
    'Travis Scott',
    'Kanye West',
    'Eminem',
    'Doja Cat',
    'Metro Boomin',
  ],
  western_rock: [
    'Coldplay',
    'Linkin Park',
    'Arctic Monkeys',
    'Oasis',
    'Green Day',
    'Simple Plan',
    'OneRepublic',
    'Imagine Dragons',
  ],
  western_ballad: [
    'Adele',
    'Sam Smith',
    'Lewis Capaldi',
    'James Arthur',
    'Calum Scott',
    'John Legend',
    'Ed Sheeran',
    'Ruth B.',
  ],
  kpop: [
    'NewJeans',
    'BLACKPINK',
    'BTS',
    'Jung Kook',
    'aespa',
    'IVE',
    'LE SSERAFIM',
    'SEVENTEEN',
  ],
  jpop: [
    'YOASOBI',
    'Fujii Kaze',
    'Ado',
    'Kenshi Yonezu',
    'Official HIGE DANdism',
    'RADWIMPS',
    'imase',
    'King Gnu',
  ],
};

const JEDAG_JEDUG_RE =
  /\b(jedag|jedug|dj\s+\w+|dj$|remix|rmx|funkot|breakbeat|dugem|slow\s*bass|full\s*bass|bass\s*betot|bass\s*horeg|club\s*mix|party\s*mix|fvnky|edm|phonk)\b/i;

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
  /\b(cover(?:\s+by)?|karaoke|tribute(?:\s+to)?|in\s+the\s+style\s+of|parody|parodi|mashup|medley|megamix|1\s*jam|1\s*hour|nonstop|full\s*album|reaction|siaran|instrumental|ringtone|8[\s-]?bit)\b/i;

const LIVE_VERSION_RE =
  /\b(live(?:\s+(?:at|from|in|session|version|recording|tour|unplugged|acoustic))?|mtv\s+unplugged)\b|\((?:live|live\s+at[^)]*)\)|\[(?:live|live\s+at[^\]]*)\]/i;

const REMIX_VARIANT_RE =
  /\b(remix|rmx|jedag|jedug|funkot|breakbeat|dugem|slow\s*bass|full\s*bass|bass\s*horeg|dj\s+\w+|dj$)\b/i;

const SPED_UP_RE = /\b(sped\s*up|speed\s*up|nightcore)\b/i;
const SLOWED_REVERB_RE = /\b(slowed|reverb)\b/i;
const ACOUSTIC_VARIANT_RE = /\b(acoustic|akustik|unplugged)\b/i;
const KOPLO_VARIANT_RE = /\b(koplo|jandhut|campursari|om\s+adella|new\s+pallapa)\b/i;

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
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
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

export const MAX_SESSION_BAN_TRACKS = 250;
export const MAX_DISCOVERY_RESERVE_PER_BUCKET = 60;

const GENERIC_SINGLE_WORD_TITLES = new Set([
  'cinta',
  'stay',
  'love',
  'home',
  'time',
  'rain',
  'hati',
  'rindu',
  'kamu',
  'aku',
  'malam',
  'senja',
  'hujan',
  'bintang',
  'luka',
  'pergi',
  'pulang',
  'maaf',
  'sakit',
  'diam',
  'mimpi',
  'janji',
  'bahagia',
  'selalu',
  'alone',
  'baby',
  'back',
  'blue',
  'cold',
  'crazy',
  'dance',
  'done',
  'down',
  'dream',
  'eyes',
  'fade',
  'fall',
  'feel',
  'fire',
  'free',
  'ghost',
  'girl',
  'gold',
  'gone',
  'good',
  'happy',
  'heart',
  'heaven',
  'hello',
  'hero',
  'high',
  'hold',
  'hope',
  'hurt',
  'kiss',
  'late',
  'life',
  'light',
  'lost',
  'mind',
  'mine',
  'miss',
  'moon',
  'more',
  'move',
  'need',
  'never',
  'night',
  'open',
  'pain',
  'play',
  'real',
  'rise',
  'save',
  'slow',
  'smile',
  'song',
  'soon',
  'soul',
  'star',
  'stop',
  'sure',
  'take',
  'talk',
  'true',
  'wait',
  'walk',
  'want',
  'wild',
  'wish',
  'work',
  'yeah',
  'your',
]);

function stripLatinDiacritics(input: string): string {
  let out = '';
  for (const ch of input) {
    const code = ch.charCodeAt(0);
    if ((code >= 0x00c0 && code <= 0x024f) || (code >= 0x1e00 && code <= 0x1eff)) {
      out += ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    } else {
      out += ch;
    }
  }
  return out;
}

const NOISE_PARENS_RE =
  /\s*[\(\[]\s*(?:official\s*(?:music\s*)?(?:video|audio|lyric(?:s)?\s*video|visualizer|mv|m\/v|hd|4k)|lyric(?:s)?\s*video|lyrics?|music\s*video|audio\s*only|mv|m\/v|4k|hd|hq|live(?:\s+[^)\]]*)?|acoustic|akustik|unplugged|remaster(?:ed)?(?:\s+\d{4})?|deluxe(?:\s+edition)?|expanded(?:\s+edition)?|anniversary(?:\s+edition)?|radio\s*edit|single\s*version|album\s*version|explicit|clean|sped\s*up|speed\s*up|slowed(?:\s*\+?\s*reverb)?|reverb|nightcore|feat\.?\s+[^)\]]*|ft\.?\s+[^)\]]*|featuring\s+[^)\]]*|prod\.?\s+[^)\]]*|topic|original\s*mix|extended\s*mix|club\s*mix|bonus\s*track)\s*[\)\]]/gi;

const NOISE_SUFFIX_RE =
  /\s*[-–—|•]\s*(?:official\s*(?:music\s*)?(?:video|audio|lyric(?:s)?\s*video|visualizer|mv|hd|4k)|lyric(?:s)?\s*video|lyrics?|music\s*video|live(?:\s+.*)?|acoustic|akustik|unplugged|remaster(?:ed)?(?:\s+\d{4})?|deluxe(?:\s+edition)?|radio\s*edit|single|ep|sped\s*up|speed\s*up|slowed(?:\s*\+?\s*reverb)?|reverb|nightcore|topic|version|versi|cover|instrumental|karaoke|hd|4k).*$/i;

export function normalizeCoreTitle(title: string): string {
  const base = stripLatinDiacritics((title || '').normalize('NFKC'))
    .toLowerCase()
    .replace(NOISE_PARENS_RE, ' ')
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/\b(?:feat|ft|featuring)\.?\s+.*$/i, ' ')
    .replace(NOISE_SUFFIX_RE, ' ')
    .replace(/\s*[-–—]\s*single\b.*$/i, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return base;
}

export function normalizePrimaryArtist(artist: string): string {
  const cleaned = stripLatinDiacritics((artist || '').normalize('NFKC'))
    .toLowerCase()
    .replace(/\s*-\s*topic\b/gi, ' ')
    .replace(/\s*\((?:official|vevo|topic|music)\)\s*/gi, ' ')
    .replace(/\s*\[(?:official|vevo|topic|music)\]\s*/gi, ' ')
    .replace(/\b(?:official|vevo)\b/gi, ' ');
  const first = cleaned
    .split(/\s*(?:,|&|\/|;|\+|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b|\bwith\b|\bx\b)\s*/i)[0] || cleaned;
  return first
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractSortedArtistTokens(artist: string): string[] {
  const cleaned = stripLatinDiacritics((artist || '').normalize('NFKC'))
    .toLowerCase()
    .replace(/\s*-\s*topic\b/gi, ' ')
    .replace(/\b(?:official|vevo)\b/gi, ' ');
  const parts = cleaned
    .split(/\s*(?:,|&|\/|;|\+|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b|\bwith\b|\bx\b)\s*/i)
    .map((p) => p.replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  return Array.from(new Set(parts)).sort();
}

export function isSpecificCoreTitle(coreTitle: string): boolean {
  if (!coreTitle || coreTitle.length < 4) return false;
  if (GENERIC_SINGLE_WORD_TITLES.has(coreTitle)) return false;
  return true;
}

export interface TrackFingerprints {
  idKey: string;
  idKeys: string[];
  canonicalKey: string;
  collabSortedKey: string;
  coreTitleKey: string;
  isSpecificCoreTitle: boolean;
}

function addNormalizedCatalogIdVariants(raw: string | undefined | null, out: Set<string>): void {
  if (!raw) return;
  const trimmed = String(raw).trim();
  if (!trimmed) return;
  out.add(trimmed);
  const stripped = trimmed.replace(/^(?:smart_)?(?:ytm?|dz|it|saavn|sc)_/i, '');
  if (stripped && stripped !== trimmed && stripped.length >= 4) {
    out.add(`cid:${stripped.toLowerCase()}`);
  }
}

export function buildTrackFingerprints(
  track: Pick<Track, 'id' | 'title' | 'artist'> & {
    pipedVideoId?: string;
    youtubeVideoId?: string;
    deezerId?: string | number;
    jiosaavnId?: string;
    candidateVideoIds?: string[];
  }
): TrackFingerprints {
  const idKey = (track?.id || '').trim();
  const idSet = new Set<string>();
  addNormalizedCatalogIdVariants(idKey, idSet);
  addNormalizedCatalogIdVariants(track?.pipedVideoId, idSet);
  addNormalizedCatalogIdVariants(track?.youtubeVideoId, idSet);
  if (track?.deezerId !== undefined && track.deezerId !== null) {
    addNormalizedCatalogIdVariants(`dz_${track.deezerId}`, idSet);
  }
  addNormalizedCatalogIdVariants(track?.jiosaavnId, idSet);
  if (Array.isArray(track?.candidateVideoIds) && track.candidateVideoIds.length > 0) {
    addNormalizedCatalogIdVariants(`yt_${track.candidateVideoIds[0]}`, idSet);
  }

  const coreTitleKey = normalizeCoreTitle(track?.title || '');
  const primaryArtist = normalizePrimaryArtist(track?.artist || '');
  const sortedArtists = extractSortedArtistTokens(track?.artist || '');
  const canonicalKey = coreTitleKey && primaryArtist ? `${coreTitleKey}::${primaryArtist}` : '';
  const collabSortedKey =
    coreTitleKey && sortedArtists.length >= 2 ? `${coreTitleKey}::${sortedArtists.join('|')}` : '';

  return {
    idKey,
    idKeys: Array.from(idSet),
    canonicalKey,
    collabSortedKey,
    coreTitleKey,
    isSpecificCoreTitle: isSpecificCoreTitle(coreTitleKey),
  };
}

function getAllFingerprintKeys(fp: TrackFingerprints): string[] {
  const out: string[] = [];
  for (const id of fp.idKeys) out.push(`id:${id}`);
  if (fp.canonicalKey) out.push(`can:${fp.canonicalKey}`);
  if (fp.collabSortedKey) out.push(`col:${fp.collabSortedKey}`);
  if (fp.isSpecificCoreTitle) out.push(`core:${fp.coreTitleKey}`);
  return out;
}

export function matchesTrackFingerprintSet(
  track: Track,
  keySet: ReadonlySet<string>
): boolean {
  if (!track || keySet.size === 0) return false;
  const fp = buildTrackFingerprints(track);
  for (const id of fp.idKeys) {
    if (keySet.has(id) || keySet.has(`id:${id}`)) return true;
  }
  if (fp.canonicalKey && (keySet.has(fp.canonicalKey) || keySet.has(`can:${fp.canonicalKey}`))) {
    return true;
  }
  if (fp.collabSortedKey && (keySet.has(fp.collabSortedKey) || keySet.has(`col:${fp.collabSortedKey}`))) {
    return true;
  }
  if (fp.isSpecificCoreTitle && (keySet.has(fp.coreTitleKey) || keySet.has(`core:${fp.coreTitleKey}`))) {
    return true;
  }
  return false;
}

export function areTracksSameSong(a: Track, b: Track): boolean {
  if (!a || !b) return false;
  const fpA = buildTrackFingerprints(a);
  const fpB = buildTrackFingerprints(b);
  for (const id of fpA.idKeys) {
    if (fpB.idKeys.includes(id)) return true;
  }
  if (fpA.canonicalKey && fpB.canonicalKey && fpA.canonicalKey === fpB.canonicalKey) {
    return true;
  }
  if (fpA.collabSortedKey && fpB.collabSortedKey && fpA.collabSortedKey === fpB.collabSortedKey) {
    return true;
  }
  if (
    fpA.isSpecificCoreTitle &&
    fpB.isSpecificCoreTitle &&
    fpA.coreTitleKey === fpB.coreTitleKey
  ) {
    return true;
  }
  return false;
}

const sessionPlayedTrackOrder = new Map<string, string[]>();
const sessionPlayedKeys = new Set<string>();

function rebuildSessionPlayedKeySet(): void {
  sessionPlayedKeys.clear();
  for (const keys of sessionPlayedTrackOrder.values()) {
    for (const k of keys) {
      sessionPlayedKeys.add(k);
    }
  }
}

export function recordSessionPlayedTrack(track: Track | null | undefined, persistCrossSession = true): void {
  if (!track || (!track.id && !track.title)) return;
  const fp = buildTrackFingerprints(track);
  const entryKey = fp.canonicalKey || fp.collabSortedKey || fp.idKey;
  if (!entryKey) return;
  const allKeys = getAllFingerprintKeys(fp);
  if (sessionPlayedTrackOrder.has(entryKey)) {
    sessionPlayedTrackOrder.delete(entryKey);
  }
  sessionPlayedTrackOrder.set(entryKey, allKeys);
  for (const k of allKeys) {
    sessionPlayedKeys.add(k);
  }
  let evicted = false;
  while (sessionPlayedTrackOrder.size > MAX_SESSION_BAN_TRACKS) {
    const oldest = sessionPlayedTrackOrder.keys().next().value;
    if (oldest !== undefined) {
      sessionPlayedTrackOrder.delete(oldest);
      evicted = true;
    } else {
      break;
    }
  }
  if (evicted) {
    rebuildSessionPlayedKeySet();
  }
  if (persistCrossSession) {
    recordRecentPlayedHistory(track, fp);
  }
}

export function isTrackSessionBanned(
  track: Track | null | undefined,
  extraBanSet?: ReadonlySet<string>
): boolean {
  if (!track) return false;
  if (matchesTrackFingerprintSet(track, sessionPlayedKeys)) return true;
  if (extraBanSet && extraBanSet.size > 0 && matchesTrackFingerprintSet(track, extraBanSet)) {
    return true;
  }
  return false;
}

export function getSessionPlayedKeySet(): ReadonlySet<string> {
  return sessionPlayedKeys;
}

export function getSessionPlayedKeySnapshot(maxEntries = 200): string[] {
  const entries = Array.from(sessionPlayedTrackOrder.values()).slice(-maxEntries);
  const out = new Set<string>();
  for (const keys of entries) {
    for (const k of keys) {
      if (k.startsWith('can:') || k.startsWith('col:') || k.startsWith('id:') || k.startsWith('core:')) {
        out.add(k);
      }
    }
  }
  return Array.from(out).slice(-600);
}

export function clearSessionPlayedKeysForTest(): void {
  sessionPlayedTrackOrder.clear();
  sessionPlayedKeys.clear();
}

export function normalizeArtistKey(artist: string): string {
  return normalizePrimaryArtist(artist);
}

export function extractCoreTitle(title: string): string {
  return normalizeCoreTitle(title);
}

export function normalizeTrackIdentityKey(title: string, artist: string): string {
  const cleanTitle = normalizeCoreTitle(title);
  return `${cleanTitle}::${normalizePrimaryArtist(artist)}`;
}

export function detectTrackFormatMode(track: Track): SmartFormatMode {
  if (track.formatMode) return track.formatMode;
  const title = (track.title || '').trim();
  const artist = (track.artist || '').trim();
  const cat = ((track as Track & { category?: string }).category || track.mood || '').trim();
  const titleArtist = `${title} ${artist}`.toLowerCase();
  const combined = `${titleArtist} ${cat}`.toLowerCase();

  if (KOPLO_VARIANT_RE.test(titleArtist) && !JEDAG_JEDUG_RE.test(titleArtist)) {
    return 'koplo';
  }
  if (
    JEDAG_JEDUG_RE.test(titleArtist) ||
    cat.toLowerCase().includes('dj_remix') ||
    cat.toLowerCase().includes('dj_edm_jj')
  ) {
    return 'dj_remix';
  }
  if (SPED_UP_RE.test(combined)) return 'sped_up';
  if (SLOWED_REVERB_RE.test(combined)) return 'slowed';
  if (ACOUSTIC_VARIANT_RE.test(titleArtist)) return 'acoustic';
  if (LIVE_VERSION_RE.test(titleArtist)) return 'live';
  return 'studio';
}

function detectDaerahSubRegion(
  title: string,
  artist: string,
  combined: string
): SmartSubRegion | null {
  if (matchesArtistList(artist, DAERAH_SUNDA_ARTISTS) || DAERAH_SUNDA_RE.test(combined)) {
    return 'sunda';
  }
  if (matchesArtistList(artist, TIMUR_POP_ARTISTS) || DAERAH_TIMUR_RE.test(combined)) {
    return 'timur';
  }
  if (
    matchesArtistList(artist, DAERAH_MINANG_MELAYU_BATAK_ARTISTS) ||
    DAERAH_MINANG_MELAYU_BATAK_RE.test(combined)
  ) {
    return 'minang_melayu_batak';
  }
  if (matchesArtistList(artist, JAWA_DAERAH_ARTISTS) || JAWA_DAERAH_RE.test(combined)) {
    return 'jawa';
  }
  if (/\b(dangdut|koplo|daerah)\b/i.test(title + ' ' + artist)) {
    return 'jawa';
  }
  return null;
}

const MAX_DNA_CACHE_SIZE = 300;
const trackDnaLruCache = new Map<string, TrackDNA>();

function buildTrackDnaCacheKey(track: Track): string {
  const extraCategory = (track as Track & { category?: string }).category || '';
  return [
    track.id || '',
    track.title || '',
    track.artist || '',
    track.album || '',
    track.mood || '',
    extraCategory,
    track.languageBucket || '',
    track.subRegion || '',
    track.releaseDate || '',
  ].join('|');
}

export function classifyTrackDNA(track: Track): TrackDNA {
  const cacheKey = buildTrackDnaCacheKey(track);
  const cached = trackDnaLruCache.get(cacheKey);
  if (cached) {
    trackDnaLruCache.delete(cacheKey);
    trackDnaLruCache.set(cacheKey, cached);
    return cached;
  }
  const title = (track.title || '').trim();
  const artist = (track.artist || '').trim();
  const album = (track.album || '').trim();
  const extraCategory = (track as Track & { category?: string }).category;
  const cat = (track.mood || extraCategory || '').trim();
  const catLower = cat.toLowerCase();
  const combined = `${title} ${artist} ${album} ${cat}`.toLowerCase();
  const titleArtistCombined = `${title} ${artist}`.toLowerCase();
  const artistKey = normalizeArtistKey(artist);
  const formatMode = detectTrackFormatMode(track);

  let languageBucket: SmartLanguageBucket;
  let subRegion: SmartSubRegion | undefined = track.subRegion;

  const isExplicitDjOrEdm =
    JEDAG_JEDUG_RE.test(titleArtistCombined) ||
    matchesArtistList(artist, DJ_EDM_ARTISTS) ||
    /\b(dubstep|techno|trance|house\s*music|hardstyle|bass\s*boosted|electronic\s*dance)\b/i.test(
      titleArtistCombined
    ) ||
    catLower.includes('dj_remix') ||
    catLower.includes('dj_edm_jj');

  const detectedDaerah = detectDaerahSubRegion(title, artist, combined);

  const hasJapaneseKana = /[\u3040-\u30ff]/.test(`${title} ${artist}`);
  const hasHangul = /[\uac00-\ud7af]/.test(`${title} ${artist}`);
  const isLisaArtist = artistKey === 'lisa';
  const isLisaJapan =
    isLisaArtist &&
    (hasJapaneseKana ||
      /\b(gurenge|homura|crossing field|oath sign|炎|紅蓮華|akeboshi|adamass?)\b/i.test(title));
  const isLisaKorea =
    isLisaArtist &&
    !isLisaJapan &&
    (hasHangul || /\b(lalisa|money|rockstar|new woman|moonlit floor|blackpink)\b/i.test(title));

  const isJapanArtist = !isLisaArtist && matchesArtistList(artist, JPOP_ARTISTS);
  const isKoreaArtist = !isLisaArtist && matchesArtistList(artist, KPOP_ONLY_ARTISTS);
  const hasJpopTag = /\b(j-?pop|jpop|japanese|anime|city\s*pop)\b/i.test(combined);
  const hasKpopTag = /\b(k-?pop|kpop|korean)\b/i.test(combined);

  const hasNonIndoIntlScript =
    /[\u0600-\u06ff\u0900-\u097f\u0e00-\u0e7f\u0400-\u04ff]/.test(`${title} ${artist}`) ||
    (/[\u4e00-\u9faf]/.test(`${title} ${artist}`) && !hasJapaneseKana && !isJapanArtist && !hasJpopTag);

  if (track.languageBucket) {
    languageBucket = track.languageBucket;
  } else if (isExplicitDjOrEdm) {
    languageBucket = 'dj_edm_jj';
  } else if (hasJapaneseKana || isLisaJapan || isJapanArtist || hasJpopTag) {
    languageBucket = 'japan';
  } else if (hasHangul || isLisaKorea || isKoreaArtist || hasKpopTag) {
    languageBucket = 'korea';
  } else if (detectedDaerah) {
    languageBucket = 'daerah';
    subRegion = detectedDaerah;
  } else if (
    catLower === 'jedag-jedug' &&
    !matchesArtistList(artist, ID_MY_ARTISTS) &&
    !matchesArtistList(artist, WESTERN_ARTISTS)
  ) {
    languageBucket = 'dj_edm_jj';
  } else if (hasNonIndoIntlScript || matchesArtistList(artist, OTHER_INTL_ARTISTS)) {
    languageBucket = 'other_intl';
  } else {
    const isKnownWesternArtist = matchesArtistList(artist, WESTERN_ARTISTS);
    const isKnownIndoArtist = matchesArtistList(artist, ID_MY_ARTISTS);
    const textForLang = `${title} ${album}`;
    const idMatches = (textForLang.match(ID_MY_LEXICON_RE) || []).length;
    const enMatches = (textForLang.match(EN_TITLE_LEXICON_RE) || []).length;
    const hasIndoCat = /\b(pop indo|indo|galau|malaysia|melayu|senja)\b/i.test(cat);
    const hasBaratCat = /\b(barat|western|english|global pop)\b/i.test(cat);

    if (isKnownWesternArtist && !isKnownIndoArtist) {
      languageBucket = 'western';
    } else if (isKnownIndoArtist && !isKnownWesternArtist) {
      languageBucket = 'indo';
    } else if (isKnownWesternArtist && isKnownIndoArtist) {
      languageBucket = idMatches > enMatches ? 'indo' : 'western';
    } else if (hasBaratCat && idMatches === 0) {
      languageBucket = 'western';
    } else if (hasIndoCat && enMatches <= idMatches) {
      languageBucket = 'indo';
    } else if (idMatches > enMatches || (idMatches > 0 && enMatches === 0)) {
      languageBucket = 'indo';
    } else {
      languageBucket = 'western';
    }
  }

  let subGenre: SmartQueueSubGenre = (track.subGenre as SmartQueueSubGenre) || 'western_pop';
  if (languageBucket === 'dj_edm_jj') {
    subGenre = 'jedag_jedug_edm';
  } else if (languageBucket === 'japan') {
    subGenre = 'jpop';
  } else if (languageBucket === 'korea') {
    subGenre = 'kpop';
  } else if (languageBucket === 'daerah') {
    subGenre = subRegion === 'timur' ? 'timur_pop' : 'jawa_koplo';
  } else if (languageBucket === 'indo') {
    if (
      matchesArtistList(artist, INDO_HIPHOP_RNB_ARTISTS) ||
      /\b(hip[\s-]?hop|rap|trap|drill|r&b indonesia|rnb indo)\b/i.test(combined)
    ) {
      subGenre = 'indo_hiphop_rnb';
    } else if (
      matchesArtistList(artist, INDO_INDIE_ARTISTS) ||
      /\b(indie|folk|akustik|bedroom|senja)\b/i.test(combined)
    ) {
      subGenre = 'indo_indie_chill';
    } else if (
      matchesArtistList(artist, INDO_ROCK_2000S_ARTISTS) ||
      CLASSIC_KEYWORD_RE.test(combined) ||
      catLower.includes('nostalgia') ||
      /\b(band|rock|2000s|90s)\b/i.test(combined)
    ) {
      subGenre = 'indo_rock_2000s';
    } else if (
      matchesArtistList(artist, INDO_BALLAD_ARTISTS) ||
      BALLAD_KEYWORD_RE.test(combined) ||
      /\b(galau|sedih|ballad|slow)\b/i.test(combined)
    ) {
      subGenre = 'indo_galau';
    } else if (matchesArtistList(artist, RNB_CHILL_ARTISTS) || RNB_KEYWORD_RE.test(combined)) {
      subGenre = 'indo_hiphop_rnb';
    } else {
      subGenre = 'indo_pop_upbeat';
    }
  } else {
    if (
      matchesArtistList(artist, WESTERN_HIPHOP_ARTISTS) ||
      /\b(hip[\s-]?hop|rap|trap|drill|boom\s*bap|freestyle)\b/i.test(combined)
    ) {
      subGenre = 'western_hiphop';
    } else if (
      matchesArtistList(artist, WESTERN_ROCK_ARTISTS) ||
      /\b(rock|metal|punk|grunge|alt[\s-]?rock|pop[\s-]?punk|emo)\b/i.test(combined)
    ) {
      subGenre = 'western_rock';
    } else if (
      matchesArtistList(artist, WESTERN_INDIE_ALT_ARTISTS) ||
      /\b(indie|bedroom\s*pop|dream\s*pop|lo[\s-]?fi|alternative)\b/i.test(combined)
    ) {
      subGenre = 'western_indie_alt';
    } else if (matchesArtistList(artist, WESTERN_RNB_SOUL_ARTISTS) || RNB_KEYWORD_RE.test(combined)) {
      subGenre = 'western_rnb_soul';
    } else if (
      matchesArtistList(artist, WESTERN_BALLAD_ARTISTS) ||
      BALLAD_KEYWORD_RE.test(combined) ||
      /\b(ballad|slow|sad|acoustic)\b/i.test(combined)
    ) {
      subGenre = 'western_ballad';
    } else {
      subGenre = 'western_pop';
    }
  }

  let energyLevel: SmartEnergyLevel = 3;
  if (
    languageBucket === 'dj_edm_jj' ||
    formatMode === 'dj_remix' ||
    formatMode === 'sped_up' ||
    /\b(phonk|jedag|jedug|breakbeat|funkot|edm|club|party|dubstep|electro|bass\s*betot)\b/i.test(combined)
  ) {
    energyLevel = 5;
  } else if (
    subGenre === 'western_hiphop' ||
    subGenre === 'western_rock' ||
    subGenre === 'kpop' ||
    formatMode === 'koplo' ||
    HIGH_ENERGY_RE.test(combined)
  ) {
    energyLevel = 4;
  } else if (
    subGenre === 'indo_galau' ||
    subGenre === 'western_ballad' ||
    formatMode === 'slowed' ||
    BALLAD_KEYWORD_RE.test(combined)
  ) {
    energyLevel = 1;
  } else if (
    subGenre === 'indo_indie_chill' ||
    subGenre === 'western_indie_alt' ||
    subGenre === 'western_rnb_soul' ||
    formatMode === 'acoustic' ||
    RNB_KEYWORD_RE.test(combined)
  ) {
    energyLevel = 2;
  }

  let mood: SmartMoodDNA = 'upbeat';
  if (languageBucket === 'dj_edm_jj' || formatMode === 'dj_remix') {
    mood = 'party';
  } else if (energyLevel === 1) {
    mood = 'galau';
  } else if (energyLevel === 2) {
    mood = 'chill';
  } else if (energyLevel >= 4 && (subGenre === 'western_rock' || subGenre === 'western_hiphop')) {
    mood = 'intense';
  }

  const dnaResult: TrackDNA = {
    languageBucket,
    ...(subRegion ? { subRegion } : {}),
    subGenre,
    formatMode,
    energyLevel,
    mood,
    era: classifyTrackEraBucket(track),
    artistKey,
  };
  if (trackDnaLruCache.size >= MAX_DNA_CACHE_SIZE) {
    const oldestKey = trackDnaLruCache.keys().next().value;
    if (oldestKey !== undefined) trackDnaLruCache.delete(oldestKey);
  }
  trackDnaLruCache.set(cacheKey, dnaResult);
  return dnaResult;
}

export function detectLanguageRegion(track: Track): SmartLanguageRegion {
  const dna = classifyTrackDNA(track);
  if (dna.languageBucket === 'daerah') return 'jawa_daerah';
  if (dna.languageBucket === 'japan' || dna.languageBucket === 'korea') return 'asian';
  if (dna.languageBucket === 'indo' || dna.languageBucket === 'dj_edm_jj') return 'indo';
  return 'western';
}

export function classifyTrackMusicalProfile(track: Track): TrackMusicalProfile {
  const dna = classifyTrackDNA(track);
  const languageRegion = detectLanguageRegion(track);
  let language: SmartQueueLanguage = 'en';
  if (dna.languageBucket === 'daerah' || dna.languageBucket === 'indo' || dna.languageBucket === 'dj_edm_jj') {
    language = 'id_my';
  } else if (dna.languageBucket === 'japan' || dna.languageBucket === 'korea') {
    language = 'kr';
  }

  let genre: SmartQueueGenre = 'global_pop';
  if (dna.languageBucket === 'dj_edm_jj' || dna.subGenre === 'jedag_jedug_edm') {
    genre = 'jedag_jedug';
  } else if (dna.subGenre === 'indo_galau') {
    genre = 'indo_ballad';
  } else if (
    dna.subGenre === 'indo_hiphop_rnb' ||
    dna.subGenre === 'indo_indie_chill' ||
    dna.subGenre === 'western_rnb_soul' ||
    dna.subGenre === 'western_indie_alt'
  ) {
    genre = 'rnb_chill';
  } else if (dna.era === 'classic_90s_2000s' || dna.subGenre === 'indo_rock_2000s') {
    genre = 'classic_pop';
  } else if (dna.languageBucket === 'indo' || dna.languageBucket === 'daerah') {
    genre = 'indo_pop';
  }

  const energy: SmartQueueEnergy =
    dna.energyLevel >= 4 ? 'high' : dna.energyLevel <= 2 ? 'slow' : 'mid';
  const moodTempo: SmartMoodTempo =
    dna.energyLevel >= 4 ? 'upbeat' : dna.energyLevel <= 2 ? 'slow' : 'mid';

  return {
    genre,
    energy,
    language,
    languageRegion,
    subGenre: dna.subGenre,
    moodTempo,
    artistKey: dna.artistKey,
  };
}

function toIdSet(recentTrackIds: ReadonlySet<string> | string[]): ReadonlySet<string> {
  if (Array.isArray(recentTrackIds)) {
    return new Set(recentTrackIds.slice(-MAX_SESSION_BAN_TRACKS));
  }
  return recentTrackIds;
}

function toCoreTitleSet(recentCoreTitles?: ReadonlySet<string> | string[]): ReadonlySet<string> {
  if (!recentCoreTitles) return new Set<string>();
  const items = Array.isArray(recentCoreTitles)
    ? recentCoreTitles.slice(-MAX_RECENT_CORE_DEDUPE)
    : Array.from(recentCoreTitles).slice(-MAX_RECENT_CORE_DEDUPE);
  const out = new Set<string>();
  for (const raw of items) {
    const core = extractCoreTitle(raw);
    if (isSpecificCoreTitle(core)) out.add(core);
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

const SKIP_COOLDOWN_MS = 30 * 60 * 1000;
const FAST_SKIP_THRESHOLD_SEC = 12;
const MAX_SESSION_ACTION_LOG = 5;
const MAX_RECENT_CORE_DEDUPE = 250;
const NON_SONG_JUNK_RE =
  /\b(soundtrack|ost\.?|motion\s+picture|original\s+score|film\s+score|christmas|xmas|natal|jingle\s+bells|holiday\s+mix|stock\s+music|royalty[\s-]?free|no\s+copyright|background\s+music|bgm|minus\s*one|karaoke|instrumental|instrumen|off\s*vocal|backing\s*track|compilation|best\s+of\s+the|top\s+\d+\s+songs|full\s+album|non[\s-]?stop\s+album|1\s*hour|3\s*hours?|podcast|interview|reaction|reacts\s+to|news\s+update|breaking\s+news|talk\s*show|audiobook|ceramah|kajian|episode\s*\d+|tutorial)\b/i;

export interface SessionActionEntry {
  trackId: string;
  artistKey: string;
  languageBucket: SmartLanguageBucket;
  subGenre: SmartQueueSubGenre;
  energyLevel: SmartEnergyLevel;
  mood: SmartMoodDNA;
  kind: 'engage' | 'skip' | 'like';
  atMs: number;
}

const sessionSkipArtistPenalties = new Map<string, number>();
const sessionSkipSubGenrePenalties = new Map<SmartQueueSubGenre, number>();
const sessionCooldownArtists = new Map<string, number>();
const sessionCooldownSubGenres = new Map<SmartQueueSubGenre, number>();

interface SessionVibeState {
  anchorSeed: Track | null;
  recentEngaged: Track[];
  sessionActionLog: SessionActionEntry[];
  consecutiveFastSkips: number;
  pivotActive: boolean;
  pivotSubGenres: SmartQueueSubGenre[];
  pivotLanguageBucket: SmartLanguageBucket | null;
  lastUpdatedAt: number;
}

const sessionVibeState: SessionVibeState = {
  anchorSeed: null,
  recentEngaged: [],
  sessionActionLog: [],
  consecutiveFastSkips: 0,
  pivotActive: false,
  pivotSubGenres: [],
  pivotLanguageBucket: null,
  lastUpdatedAt: 0,
};

const ADJACENT_SUBGENRES_MAP: Record<SmartQueueSubGenre, SmartQueueSubGenre[]> = {
  indo_galau: ['indo_indie_chill', 'indo_pop_upbeat', 'indo_rock_2000s'],
  indo_pop_upbeat: ['indo_hiphop_rnb', 'indo_galau', 'indo_rock_2000s'],
  indo_indie_chill: ['indo_galau', 'indo_pop_upbeat', 'indo_hiphop_rnb'],
  indo_rock_2000s: ['indo_pop_upbeat', 'indo_galau', 'indo_indie_chill'],
  indo_hiphop_rnb: ['indo_pop_upbeat', 'indo_indie_chill', 'jedag_jedug_edm'],
  jawa_koplo: ['jawa_koplo'],
  timur_pop: ['indo_pop_upbeat', 'indo_galau', 'jedag_jedug_edm'],
  jedag_jedug_edm: ['indo_pop_upbeat', 'indo_hiphop_rnb', 'timur_pop'],
  western_pop: ['western_rnb_soul', 'western_indie_alt', 'western_rock'],
  western_rnb_soul: ['western_indie_alt', 'western_ballad', 'western_pop'],
  western_indie_alt: ['western_rnb_soul', 'western_ballad', 'western_pop'],
  western_hiphop: ['western_rnb_soul', 'western_pop', 'western_rock'],
  western_rock: ['western_pop', 'western_indie_alt', 'western_ballad'],
  western_ballad: ['western_rnb_soul', 'western_indie_alt', 'western_pop'],
  kpop: ['jpop', 'kpop'],
  jpop: ['kpop', 'jpop'],
};

export function getAdjacentSubGenres(subGenre: SmartQueueSubGenre): SmartQueueSubGenre[] {
  return ADJACENT_SUBGENRES_MAP[subGenre] || [];
}

export function resetSessionVibe(seedTrack: Track | null): void {
  sessionVibeState.anchorSeed = seedTrack ? { ...seedTrack } : null;
  sessionVibeState.recentEngaged = [];
  sessionVibeState.sessionActionLog = [];
  sessionVibeState.consecutiveFastSkips = 0;
  sessionVibeState.pivotActive = false;
  sessionVibeState.pivotSubGenres = [];
  sessionVibeState.pivotLanguageBucket = seedTrack ? classifyTrackDNA(seedTrack).languageBucket : null;
  sessionVibeState.lastUpdatedAt = Date.now();
}

export function recordSessionEngagement(
  track: Track,
  type: 'complete' | 'like' = 'complete'
): void {
  if (!track || !track.id || !track.title) return;
  const dna = classifyTrackDNA(track);
  const deduped = sessionVibeState.recentEngaged.filter(
    (t) =>
      t.id !== track.id &&
      normalizeTrackIdentityKey(t.title, t.artist) !==
        normalizeTrackIdentityKey(track.title, track.artist)
  );
  deduped.push({ ...track });
  sessionVibeState.recentEngaged = deduped.slice(-5);
  sessionVibeState.sessionActionLog = [
    ...sessionVibeState.sessionActionLog,
    {
      trackId: track.id,
      artistKey: dna.artistKey,
      languageBucket: dna.languageBucket,
      subGenre: dna.subGenre,
      energyLevel: dna.energyLevel,
      mood: dna.mood,
      kind: (type === 'like' ? 'like' : 'engage') as SessionActionEntry['kind'],
      atMs: Date.now(),
    },
  ].slice(-MAX_SESSION_ACTION_LOG);
  sessionVibeState.consecutiveFastSkips = 0;
  sessionVibeState.pivotActive = false;
  sessionVibeState.pivotSubGenres = [];
  sessionVibeState.pivotLanguageBucket = dna.languageBucket;
  sessionVibeState.lastUpdatedAt = Date.now();
}

export function getSessionVibeState(): SessionVibeState {
  return sessionVibeState;
}

export function getCurrentSkipStreak(): number {
  return sessionVibeState.consecutiveFastSkips;
}

export function isArtistInSessionCooldown(artistKey: string, now = Date.now()): boolean {
  if (!artistKey) return false;
  const exp = sessionCooldownArtists.get(artistKey);
  if (!exp) return false;
  if (now >= exp) {
    sessionCooldownArtists.delete(artistKey);
    return false;
  }
  return true;
}

export function isSubGenreInSessionCooldown(
  subGenre: SmartQueueSubGenre,
  now = Date.now()
): boolean {
  const exp = sessionCooldownSubGenres.get(subGenre);
  if (!exp) return false;
  if (now >= exp) {
    sessionCooldownSubGenres.delete(subGenre);
    return false;
  }
  return true;
}

export function isTrackInSessionCooldown(track: Track, now = Date.now()): boolean {
  if (!track || !track.title) return false;
  const prof = classifyTrackMusicalProfile(track);
  return (
    isArtistInSessionCooldown(prof.artistKey, now) ||
    isSubGenreInSessionCooldown(prof.subGenre, now)
  );
}

function getSameBucketSiblingSubGenres(
  bucket: SmartLanguageBucket,
  currentSubGenre: SmartQueueSubGenre
): SmartQueueSubGenre[] {
  const raw = getAdjacentSubGenres(currentSubGenre);
  const bucketFilter = (sg: SmartQueueSubGenre): boolean => {
    if (bucket === 'dj_edm_jj') return sg === 'jedag_jedug_edm';
    if (bucket === 'daerah') return sg === 'jawa_koplo' || sg === 'timur_pop';
    if (bucket === 'indo') {
      return (
        sg === 'indo_galau' ||
        sg === 'indo_pop_upbeat' ||
        sg === 'indo_indie_chill' ||
        sg === 'indo_rock_2000s' ||
        sg === 'indo_hiphop_rnb' ||
        sg === 'timur_pop'
      );
    }
    if (bucket === 'western') {
      return (
        sg === 'western_pop' ||
        sg === 'western_rnb_soul' ||
        sg === 'western_indie_alt' ||
        sg === 'western_hiphop' ||
        sg === 'western_rock' ||
        sg === 'western_ballad'
      );
    }
    if (bucket === 'korea') return sg === 'kpop';
    if (bucket === 'japan') return sg === 'jpop';
    return true;
  };
  const filtered = raw.filter((sg) => sg !== currentSubGenre && bucketFilter(sg));
  if (filtered.length > 0) return filtered;
  return raw.filter(bucketFilter);
}

export function recordSessionSkipPenalty(
  track: Track,
  skipPositionSec?: number
): {
  artistCooldownTriggered: boolean;
  subGenreCooldownTriggered: boolean;
  shouldRerankQueue: boolean;
  shouldPivotSiblingSubGenre: boolean;
  skipStreak: number;
  adjacentSubGenres: SmartQueueSubGenre[];
} {
  if (!track || !track.title) {
    return {
      artistCooldownTriggered: false,
      subGenreCooldownTriggered: false,
      shouldRerankQueue: false,
      shouldPivotSiblingSubGenre: false,
      skipStreak: sessionVibeState.consecutiveFastSkips,
      adjacentSubGenres: [],
    };
  }
  const dna = classifyTrackDNA(track);
  const isFastSkip = typeof skipPositionSec !== 'number' || skipPositionSec < FAST_SKIP_THRESHOLD_SEC;
  const isEarlySkip = typeof skipPositionSec !== 'number' || skipPositionSec < 15;
  let artistCooldownTriggered = false;
  let subGenreCooldownTriggered = false;
  let shouldRerankQueue = false;
  let shouldPivotSiblingSubGenre = false;
  const siblingSubGenres = getSameBucketSiblingSubGenres(dna.languageBucket, dna.subGenre);

  if (isFastSkip) {
    recordSessionPlayedTrack(track, true);
  }

  if (isEarlySkip) {
    sessionVibeState.sessionActionLog = [
      ...sessionVibeState.sessionActionLog,
      {
        trackId: track.id,
        artistKey: dna.artistKey,
        languageBucket: dna.languageBucket,
        subGenre: dna.subGenre,
        energyLevel: dna.energyLevel,
        mood: dna.mood,
        kind: 'skip' as const,
        atMs: Date.now(),
      },
    ].slice(-MAX_SESSION_ACTION_LOG);

    if (dna.artistKey) {
      const nextCount = (sessionSkipArtistPenalties.get(dna.artistKey) || 0) + 1;
      sessionSkipArtistPenalties.set(dna.artistKey, nextCount);
      if (nextCount >= 2) {
        sessionCooldownArtists.set(dna.artistKey, Date.now() + SKIP_COOLDOWN_MS);
        artistCooldownTriggered = true;
      }
    }
    if (isFastSkip) {
      sessionVibeState.consecutiveFastSkips += 1;
      const streak = sessionVibeState.consecutiveFastSkips;
      if (dna.artistKey && streak >= 2) {
        sessionCooldownArtists.set(dna.artistKey, Date.now() + SKIP_COOLDOWN_MS);
        artistCooldownTriggered = true;
        shouldRerankQueue = true;
      }
      if (dna.subGenre && streak >= 2) {
        const nextSubCount = (sessionSkipSubGenrePenalties.get(dna.subGenre) || 0) + 1;
        sessionSkipSubGenrePenalties.set(dna.subGenre, nextSubCount);
        if (nextSubCount >= 2) {
          sessionCooldownSubGenres.set(dna.subGenre, Date.now() + SKIP_COOLDOWN_MS);
          subGenreCooldownTriggered = true;
        }
      }
      if (streak >= 3) {
        shouldPivotSiblingSubGenre = true;
        shouldRerankQueue = true;
        sessionVibeState.pivotActive = true;
        sessionVibeState.pivotLanguageBucket = dna.languageBucket;
        sessionVibeState.pivotSubGenres = siblingSubGenres;
      }
    } else if (dna.subGenre) {
      const nextSubCount = (sessionSkipSubGenrePenalties.get(dna.subGenre) || 0) + 1;
      sessionSkipSubGenrePenalties.set(dna.subGenre, nextSubCount);
      if (nextSubCount >= 2) {
        sessionCooldownSubGenres.set(dna.subGenre, Date.now() + SKIP_COOLDOWN_MS);
        subGenreCooldownTriggered = true;
      }
    }
    sessionVibeState.lastUpdatedAt = Date.now();
  }

  return {
    artistCooldownTriggered,
    subGenreCooldownTriggered,
    shouldRerankQueue,
    shouldPivotSiblingSubGenre,
    skipStreak: sessionVibeState.consecutiveFastSkips,
    adjacentSubGenres: siblingSubGenres,
  };
}

export function clearSessionSkipPenalties(): void {
  sessionSkipArtistPenalties.clear();
  sessionSkipSubGenrePenalties.clear();
  sessionCooldownArtists.clear();
  sessionCooldownSubGenres.clear();
  sessionVibeState.consecutiveFastSkips = 0;
  sessionVibeState.pivotActive = false;
  sessionVibeState.pivotSubGenres = [];
}

export function classifyTrackEnergyLevel(
  track: Track,
  profile?: TrackMusicalProfile
): SmartEnergyLevel {
  const prof = profile || classifyTrackMusicalProfile(track);
  const sig = `${track.title || ''} ${track.artist || ''} ${track.genre || ''} ${track.mood || ''}`.toLowerCase();

  if (
    prof.subGenre === 'jedag_jedug_edm' ||
    (prof.subGenre === 'jawa_koplo' && prof.moodTempo === 'upbeat') ||
    /\b(phonk|jedag|jedug|breakbeat|funkot|edm|club|party|dubstep|electro|bass\s*betot)\b/i.test(sig)
  ) {
    return 5;
  }
  if (
    prof.subGenre === 'western_hiphop' ||
    prof.subGenre === 'western_rock' ||
    prof.subGenre === 'kpop' ||
    prof.subGenre === 'jawa_koplo' ||
    (prof.moodTempo === 'upbeat' && prof.energy === 'high') ||
    /\b(rock|metal|punk|hip[\s-]?hop|rap|trap|drill|upbeat|hype)\b/i.test(sig)
  ) {
    return 4;
  }
  if (
    prof.subGenre === 'indo_galau' ||
    prof.subGenre === 'western_ballad' ||
    (prof.moodTempo === 'slow' &&
      /\b(acoustic|akustik|sad|galau|ballad|melow|mellow|heartbreak|piano|sleep|lullaby)\b/i.test(sig))
  ) {
    return 1;
  }
  if (
    prof.subGenre === 'indo_indie_chill' ||
    prof.subGenre === 'western_indie_alt' ||
    prof.subGenre === 'western_rnb_soul' ||
    prof.moodTempo === 'slow' ||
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
  topK = 8,
  discoveryRatio = 0.3
): T | null {
  if (candidates.length === 0) return null;
  const sorted = [...candidates].sort((a, b) => b.score - a.score).slice(0, topK);
  if (sorted.length === 1) return sorted[0];

  const primaryCount = discoveryRatio >= 0.45 ? 4 : 3;
  const primaryPool = sorted.slice(0, primaryCount);
  const discoveryPool = sorted.slice(primaryCount, topK);
  const bucket =
    discoveryPool.length > 0 && Math.random() < discoveryRatio ? discoveryPool : primaryPool;
  if (bucket.length === 1) return bucket[0];

  const minScore = bucket[bucket.length - 1].score;
  const weights = bucket.map((item) => Math.max(1, item.score - minScore + 12));
  const totalWeight = weights.reduce((sum, w) => sum + w, 0);
  if (!Number.isFinite(totalWeight) || totalWeight <= 0) return bucket[0];

  let r = Math.random() * totalWeight;
  for (let i = 0; i < bucket.length; i++) {
    r -= weights[i];
    if (r <= 0) return bucket[i];
  }
  return bucket[0];
}

function getTimeOfDayMoodBias(
  candDna: TrackDNA,
  seedDna: TrackDNA,
  hour = new Date().getHours()
): number {
  if (candDna.languageBucket !== seedDna.languageBucket) return 0;
  if (seedDna.languageBucket === 'dj_edm_jj' || seedDna.mood === 'party' || seedDna.mood === 'intense') {
    return 0;
  }
  if (hour >= 21 || hour < 4) {
    if (candDna.mood === 'chill' || candDna.mood === 'galau' || candDna.energyLevel <= 2) {
      return 3;
    }
  }
  return 0;
}

function isHighEnergyEdmOrJedag(prof: TrackMusicalProfile, track: Track): boolean {
  if (prof.genre === 'jedag_jedug' || prof.subGenre === 'jedag_jedug_edm') return true;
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
  if (NON_SONG_JUNK_RE.test(`${text} ${candidate.album || ''}`)) {
    return false;
  }
  if (UNAUTHORIZED_COVER_OR_REMIX_RE.test(text)) {
    return false;
  }
  const durSec = Math.round(candidate.officialDuration || candidate.duration || 0);
  if (durSec > 0 && (durSec < 90 || durSec > 420)) {
    return false;
  }

  const seedDna = classifyTrackDNA(seed);
  const candDna = classifyTrackDNA(candidate);

  if (seedDna.languageBucket !== candDna.languageBucket) {
    return false;
  }

  if (seedDna.formatMode === 'studio') {
    if (
      candDna.formatMode === 'dj_remix' ||
      candDna.formatMode === 'sped_up' ||
      candDna.formatMode === 'slowed' ||
      candDna.formatMode === 'live'
    ) {
      return false;
    }
    if (REMIX_VARIANT_RE.test(titleTrimmed) || SPED_UP_RE.test(titleTrimmed) || SLOWED_REVERB_RE.test(titleTrimmed)) {
      return false;
    }
  } else if (seedDna.formatMode === 'live' && candDna.formatMode !== 'live' && candDna.formatMode !== 'studio') {
    return false;
  } else if (seedDna.formatMode === 'sped_up' && candDna.formatMode === 'dj_remix') {
    return false;
  } else if (seedDna.formatMode === 'slowed' && candDna.formatMode === 'dj_remix') {
    return false;
  } else if (seedDna.formatMode === 'acoustic' && (candDna.formatMode === 'dj_remix' || candDna.formatMode === 'sped_up')) {
    return false;
  }

  return true;
}

export function isAuthorizedCohesiveTrack(candidate: Track, seed: Track): boolean {
  return isHitQualityRadioTrack(candidate, seed);
}

export interface SmartNextScoreBreakdown {
  total: number;
  rejected: boolean;
  reason?: string;
  subGenreRegionFit: number;
  moodTempoEnergy: number;
  consensusPopularity: number;
  personalSessionTaste: number;
  formatSimilarity: number;
  penalties: number;
}

function clampCoreTitleSet(recentCoreTitles?: ReadonlySet<string> | string[]): ReadonlySet<string> {
  if (!recentCoreTitles) return new Set();
  if (Array.isArray(recentCoreTitles)) {
    return toCoreTitleSet(recentCoreTitles.slice(-MAX_RECENT_CORE_DEDUPE));
  }
  return toCoreTitleSet(recentCoreTitles);
}

export function scoreSmartNextCandidateDetailed(
  seed: Track,
  candidate: Track,
  recentTrackIds: ReadonlySet<string> | string[],
  sameArtistCountInQueue = 0,
  recentCoreTitles?: ReadonlySet<string> | string[],
  tasteProfile?: TasteProfileState,
  popularityBoostMap?: ReadonlyMap<string, number>,
  consensusCountMap?: ReadonlyMap<string, number>,
  violatesArtistSpacing = false
): SmartNextScoreBreakdown {
  const reject = (reason: string): SmartNextScoreBreakdown => ({
    total: -1,
    rejected: true,
    reason,
    subGenreRegionFit: 0,
    moodTempoEnergy: 0,
    consensusPopularity: 0,
    personalSessionTaste: 0,
    formatSimilarity: 0,
    penalties: 0,
  });

  if (!candidate || !candidate.id) return reject('missing_id');
  if (candidate.id === seed.id) return reject('same_id');
  if (areTracksSameSong(seed, candidate)) {
    return reject('duplicate_seed_fingerprint');
  }

  if (isTrackSessionBanned(candidate)) {
    return reject('session_played_ban');
  }

  const candFp = buildTrackFingerprints(candidate);
  const recentCoreSet = clampCoreTitleSet(recentCoreTitles);
  if (candFp.isSpecificCoreTitle && recentCoreSet.has(candFp.coreTitleKey)) {
    return reject('duplicate_recent_core_title');
  }

  const recentSet = toIdSet(recentTrackIds);
  if (matchesTrackFingerprintSet(candidate, recentSet)) {
    return reject('duplicate_recent_id');
  }

  const seedDna = classifyTrackDNA(seed);
  const candDna = classifyTrackDNA(candidate);
  if (seedDna.languageBucket !== candDna.languageBucket) {
    return reject('cross_bucket_leak');
  }
  if (!isHitQualityRadioTrack(candidate, seed)) {
    return reject('quality_or_junk_gate');
  }

  const nowMs = Date.now();
  if (candDna.artistKey && isArtistInSessionCooldown(candDna.artistKey, nowMs)) {
    return reject('artist_cooldown');
  }

  const engagedBucketTracks = sessionVibeState.recentEngaged.filter(
    (t) => classifyTrackDNA(t).languageBucket === seedDna.languageBucket
  );
  const avgEngagedEnergy =
    engagedBucketTracks.length > 0
      ? engagedBucketTracks.reduce((sum, t) => sum + classifyTrackDNA(t).energyLevel, 0) /
        engagedBucketTracks.length
      : seedDna.energyLevel;
  const targetEnergy =
    engagedBucketTracks.length > 0
      ? Math.round(seedDna.energyLevel * 0.55 + avgEngagedEnergy * 0.45)
      : seedDna.energyLevel;

  const energyDiff = Math.abs(targetEnergy - candDna.energyLevel);
  if (energyDiff >= 3) {
    return reject('energy_jump_too_large');
  }

  const seedProf = classifyTrackMusicalProfile(seed);
  const candProf = classifyTrackMusicalProfile(candidate);
  const pivotActiveForBucket =
    sessionVibeState.pivotActive &&
    sessionVibeState.pivotLanguageBucket === seedDna.languageBucket &&
    sessionVibeState.pivotSubGenres.length > 0;
  const isPivotTargetSubGenre =
    pivotActiveForBucket && sessionVibeState.pivotSubGenres.includes(candDna.subGenre);

  // 1. Sub-Genre & Sub-Region Fit (0-24)
  let subGenreRegionFit = 0;
  if (pivotActiveForBucket) {
    if (isPivotTargetSubGenre) {
      subGenreRegionFit += 18;
    } else if (candDna.subGenre === seedDna.subGenre) {
      subGenreRegionFit += 5;
    } else {
      subGenreRegionFit += 9;
    }
  } else if (seedDna.subGenre === candDna.subGenre) {
    subGenreRegionFit += 16;
  } else if (getAdjacentSubGenres(seedDna.subGenre).includes(candDna.subGenre)) {
    subGenreRegionFit += 11;
  } else if (seedProf.genre === candProf.genre) {
    subGenreRegionFit += 7;
  }
  if (seedDna.languageBucket === 'daerah' && seedDna.subRegion) {
    if (candDna.subRegion === seedDna.subRegion) {
      subGenreRegionFit += 8;
    }
  } else {
    subGenreRegionFit += 8;
  }
  subGenreRegionFit = Math.max(0, Math.min(24, subGenreRegionFit));

  // 2. Mood / Tempo / Energy Smoothness (0-22)
  let moodTempoEnergy = 0;
  if (energyDiff === 0) moodTempoEnergy += 11;
  else if (energyDiff === 1) moodTempoEnergy += 7;
  else moodTempoEnergy += 2;
  if (seedDna.mood === candDna.mood) moodTempoEnergy += 6;
  else if (
    (seedDna.mood === 'galau' && candDna.mood === 'chill') ||
    (seedDna.mood === 'chill' && candDna.mood === 'galau') ||
    (seedDna.mood === 'upbeat' && candDna.mood === 'party') ||
    (seedDna.mood === 'party' && candDna.mood === 'upbeat')
  ) {
    moodTempoEnergy += 3;
  }
  if (seedProf.moodTempo === candProf.moodTempo) moodTempoEnergy += 5;
  else if (seedProf.moodTempo === 'mid' || candProf.moodTempo === 'mid') moodTempoEnergy += 2;
  moodTempoEnergy = Math.max(0, Math.min(22, moodTempoEnergy));

  // 3. Cross-Source Consensus & Popularity (0-20)
  let consensusPopularity = 6;
  if (consensusCountMap) {
    const candIdentity = normalizeTrackIdentityKey(candidate.title, candidate.artist);
    const consensusSources =
      (candIdentity ? consensusCountMap.get(candIdentity) : undefined) ??
      consensusCountMap.get(candidate.id) ??
      0;
    if (consensusSources >= 3) consensusPopularity += 10;
    else if (consensusSources === 2) consensusPopularity += 6;
    else if (consensusSources === 1) consensusPopularity += 2;
  }
  const popBoost = lookupPopularityBoost(candidate, popularityBoostMap);
  if (popBoost > 0) {
    consensusPopularity += Math.min(6, Math.round(popBoost / 45));
  }
  if (pivotActiveForBucket && consensusPopularity >= 12) {
    consensusPopularity += 2;
  }
  consensusPopularity = Math.max(0, Math.min(20, consensusPopularity));

  // 4. Personal & Session Taste Affinity (0-18)
  const activeProfile = tasteProfile || readTasteProfile();
  const tasteBreakdown = scoreCandidateTaste(candidate, activeProfile, seedProf.languageRegion);
  let personalSessionTaste = Math.max(0, Math.min(10, Math.round(5 + tasteBreakdown.total / 25)));
  if (engagedBucketTracks.length > 0) {
    let sessionFit = 0;
    for (const et of engagedBucketTracks) {
      const eDna = classifyTrackDNA(et);
      if (eDna.subGenre === candDna.subGenre) sessionFit += 2.5;
      if (eDna.mood === candDna.mood) sessionFit += 1.5;
      if (eDna.formatMode === candDna.formatMode) sessionFit += 1;
    }
    personalSessionTaste += Math.min(5, Math.round(sessionFit / engagedBucketTracks.length));
  }
  personalSessionTaste += getTimeOfDayMoodBias(candDna, seedDna);
  personalSessionTaste = Math.max(0, Math.min(18, personalSessionTaste));

  // 5. Format Continuity & Artist/Era Similarity (0-16)
  let formatSimilarity = 0;
  if (seedDna.formatMode === candDna.formatMode) {
    formatSimilarity += 8;
  } else if (
    (seedDna.formatMode === 'acoustic' && candDna.formatMode === 'studio') ||
    (seedDna.formatMode === 'koplo' && candDna.formatMode === 'studio' && candDna.languageBucket === 'daerah')
  ) {
    formatSimilarity += 4;
  }
  const relatedGraph = RELATED_HITMAKERS_BY_ARTIST[seedDna.artistKey] || [];
  const isRelatedHitmaker =
    relatedGraph.length > 0 &&
    relatedGraph.some((rel) => normalizeArtistKey(rel) === candDna.artistKey);
  if (seedDna.artistKey && candDna.artistKey && seedDna.artistKey !== candDna.artistKey) {
    formatSimilarity += isRelatedHitmaker ? 5 : 2;
  }
  if (seedDna.era && candDna.era) {
    if (seedDna.era === candDna.era) formatSimilarity += 3;
    else if (
      !(
        (seedDna.era === 'classic_90s_2000s' && candDna.era === 'modern_2020s') ||
        (seedDna.era === 'modern_2020s' && candDna.era === 'classic_90s_2000s')
      )
    ) {
      formatSimilarity += 1;
    }
  } else {
    formatSimilarity += 1;
  }
  formatSimilarity = Math.max(0, Math.min(16, formatSimilarity));

  // Penalties
  let penalties = 0;
  if (candDna.artistKey) {
    const artistSkips = sessionSkipArtistPenalties.get(candDna.artistKey) || 0;
    if (artistSkips === 1) penalties += 25;
    else if (artistSkips >= 2) penalties += 35;
  }
  if (candDna.subGenre) {
    const subSkips = sessionSkipSubGenrePenalties.get(candDna.subGenre) || 0;
    if (subSkips === 1) penalties += 18;
    else if (subSkips >= 2) penalties += 20;
    if (isSubGenreInSessionCooldown(candDna.subGenre, nowMs)) {
      penalties += 20;
    }
  }
  if (violatesArtistSpacing || (seedDna.artistKey && candDna.artistKey && seedDna.artistKey === candDna.artistKey)) {
    penalties += 45;
  } else if (sameArtistCountInQueue > 0) {
    penalties += Math.min(30, sameArtistCountInQueue * 12);
  }
  if (seedDna.languageBucket === 'daerah' && seedDna.subRegion && candDna.subRegion && seedDna.subRegion !== candDna.subRegion) {
    penalties += 25;
  }
  if (
    seedDna.subGenre !== candDna.subGenre &&
    !getAdjacentSubGenres(seedDna.subGenre).includes(candDna.subGenre) &&
    seedProf.genre !== candProf.genre &&
    !isPivotTargetSubGenre
  ) {
    penalties += 25;
  }

  // Cross-session freshness bonus / soft 72h penalty
  const crossBans = getCrossSessionBanSets(nowMs);
  let freshnessBonus = 0;
  if (matchesTrackFingerprintSet(candidate, crossBans.softPenalty72h)) {
    penalties += 18;
  } else if (!matchesTrackFingerprintSet(candidate, crossBans.played14d)) {
    freshnessBonus = 6;
  }

  const rawTotal =
    subGenreRegionFit +
    moodTempoEnergy +
    consensusPopularity +
    personalSessionTaste +
    formatSimilarity +
    freshnessBonus -
    penalties;
  const total = Math.max(0, Math.min(100, Math.round(rawTotal)));

  return {
    total,
    rejected: false,
    subGenreRegionFit,
    moodTempoEnergy,
    consensusPopularity,
    personalSessionTaste,
    formatSimilarity,
    penalties,
  };
}

export function scoreSmartNextCandidate(
  seed: Track,
  candidate: Track,
  recentTrackIds: ReadonlySet<string> | string[],
  sameArtistCountInQueue = 0,
  recentCoreTitles?: ReadonlySet<string> | string[],
  tasteProfile?: TasteProfileState,
  popularityBoostMap?: ReadonlyMap<string, number>,
  consensusCountMap?: ReadonlyMap<string, number>
): number {
  return scoreSmartNextCandidateDetailed(
    seed,
    candidate,
    recentTrackIds,
    sameArtistCountInQueue,
    recentCoreTitles,
    tasteProfile,
    popularityBoostMap,
    consensusCountMap,
    false
  ).total;
}

export function pickSmartNextTrack(
  seed: Track,
  pool: Track[],
  recentTrackIds: ReadonlySet<string> | string[],
  recentCoreTitles?: ReadonlySet<string> | string[],
  tasteProfile?: TasteProfileState,
  popularityBoostMap?: ReadonlyMap<string, number>,
  consensusCountMap?: ReadonlyMap<string, number>,
  recentArtistHistory?: readonly string[]
): Track | null {
  const recentSet = toIdSet(recentTrackIds);
  const recentCoreSet = clampCoreTitleSet(recentCoreTitles);
  const seedDna = classifyTrackDNA(seed);
  const activeProfile = tasteProfile || readTasteProfile();
  const discoveryRatio = sessionVibeState.consecutiveFastSkips >= 3 ? 0.5 : 0.3;
  const crossBans = getCrossSessionBanSets();

  const artistWindow12 = (recentArtistHistory || []).slice(-12);
  const distinctArtistsInPool = new Set<string>();
  for (const cand of pool) {
    if (!cand || !cand.id || isTrackSessionBanned(cand)) continue;
    const key = classifyTrackDNA(cand).artistKey || normalizeArtistKey(cand.artist);
    if (key) distinctArtistsInPool.add(key);
  }
  const requiredArtistGap = distinctArtistsInPool.size < 5 ? 2 : 4;
  const artistGapWindow = artistWindow12.slice(-requiredArtistGap);
  if (seedDna.artistKey && !artistGapWindow.includes(seedDna.artistKey)) {
    artistGapWindow.push(seedDna.artistKey);
  }

  const spacedFreshNonCooldown: Array<{ track: Track; score: number }> = [];
  const spacedNonCooldown: Array<{ track: Track; score: number }> = [];
  const spacedCandidates: Array<{ track: Track; score: number }> = [];
  const diffArtistCandidates: Array<{ track: Track; score: number }> = [];
  const allCandidates: Array<{ track: Track; score: number }> = [];

  for (const cand of pool) {
    if (!cand || !cand.id || cand.id === seed.id) continue;
    const candDna = classifyTrackDNA(cand);
    const artKey = candDna.artistKey || normalizeArtistKey(cand.artist);
    const violatesGap = Boolean(artKey && artistGapWindow.includes(artKey));
    const countIn12 = artKey ? artistWindow12.filter((k) => k === artKey).length : 0;
    const exceeds12Cap = Boolean(artKey && countIn12 >= 2);
    const inCross24hBan = matchesTrackFingerprintSet(cand, crossBans.hardBan24h);

    const detail = scoreSmartNextCandidateDetailed(
      seed,
      cand,
      recentSet,
      countIn12,
      recentCoreSet,
      activeProfile,
      popularityBoostMap,
      consensusCountMap,
      violatesGap
    );
    if (detail.rejected || detail.total < 0) continue;

    const isDifferentArtist =
      !seedDna.artistKey || !candDna.artistKey || candDna.artistKey !== seedDna.artistKey;
    const inSubCooldown = isSubGenreInSessionCooldown(candDna.subGenre);
    if (!violatesGap && !exceeds12Cap) {
      if (!inSubCooldown && !inCross24hBan) {
        spacedFreshNonCooldown.push({ track: cand, score: detail.total });
      }
      if (!inSubCooldown) {
        spacedNonCooldown.push({ track: cand, score: detail.total });
      }
      spacedCandidates.push({ track: cand, score: detail.total });
    }
    if (isDifferentArtist) {
      diffArtistCandidates.push({ track: cand, score: detail.total });
    }
    allCandidates.push({ track: cand, score: detail.total });
  }

  const chosen =
    pickWeightedFromTopCandidates(spacedFreshNonCooldown, 8, discoveryRatio) ||
    pickWeightedFromTopCandidates(spacedNonCooldown, 8, discoveryRatio) ||
    pickWeightedFromTopCandidates(spacedCandidates, 8, discoveryRatio) ||
    pickWeightedFromTopCandidates(diffArtistCandidates, 8, discoveryRatio) ||
    pickWeightedFromTopCandidates(allCandidates, 8, discoveryRatio);
  return chosen ? chosen.track : null;
}

export function buildCohesiveSmartQueue(
  seed: Track,
  pool: Track[],
  recentTrackIds: ReadonlySet<string> | string[],
  maxUpcoming = 15,
  recentCoreTitles?: ReadonlySet<string> | string[],
  tasteProfile?: TasteProfileState,
  popularityBoostMap?: ReadonlyMap<string, number>,
  consensusCountMap?: ReadonlyMap<string, number>
): Track[] {
  const recentSet = toIdSet(recentTrackIds);
  const recentCoreSet = clampCoreTitleSet(recentCoreTitles);
  const activeProfile = tasteProfile || readTasteProfile();
  const seedDna = classifyTrackDNA(seed);
  const crossBans = getCrossSessionBanSets();
  const seenKeys = new Set<string>(getAllFingerprintKeys(buildTrackFingerprints(seed)));
  const uniquePool: Track[] = [];
  const discoveryRatio = sessionVibeState.consecutiveFastSkips >= 3 ? 0.5 : 0.3;

  for (const cand of pool) {
    if (!cand || !cand.id) continue;
    if (isTrackSessionBanned(cand)) continue;
    if (matchesTrackFingerprintSet(cand, recentSet)) continue;
    if (matchesTrackFingerprintSet(cand, seenKeys)) continue;
    const candFp = buildTrackFingerprints(cand);
    if (candFp.isSpecificCoreTitle && recentCoreSet.has(candFp.coreTitleKey)) continue;
    if (classifyTrackDNA(cand).languageBucket !== seedDna.languageBucket) continue;
    if (!isHitQualityRadioTrack(cand, seed)) continue;
    for (const k of getAllFingerprintKeys(candFp)) {
      seenKeys.add(k);
    }
    uniquePool.push(cand);
  }

  const remaining = [...uniquePool];
  const ordered: Track[] = [];
  const artistCounts = new Map<string, number>();
  const recentArtistWindow: string[] = seedDna.artistKey ? [seedDna.artistKey] : [];
  const twelveTrackWindow: string[] = seedDna.artistKey ? [seedDna.artistKey] : [];

  while (ordered.length < maxUpcoming && remaining.length > 0) {
    const distinctRemainingArtists = new Set<string>();
    for (const r of remaining) {
      const k = classifyTrackDNA(r).artistKey || normalizeArtistKey(r.artist);
      if (k) distinctRemainingArtists.add(k);
    }
    const artistGapLimit = distinctRemainingArtists.size < 5 ? 2 : 4;
    const activeGapSlice = recentArtistWindow.slice(-artistGapLimit);

    const spacedFreshNonCooldown: Array<{ idx: number; score: number }> = [];
    const spacedNonCooldown: Array<{ idx: number; score: number }> = [];
    const spacedCandidates: Array<{ idx: number; score: number }> = [];
    const fallbackCandidates: Array<{ idx: number; score: number }> = [];

    for (let i = 0; i < remaining.length; i++) {
      const cand = remaining[i];
      const candDna = classifyTrackDNA(cand);
      const artKey = candDna.artistKey || normalizeArtistKey(cand.artist);
      const violatesGap = Boolean(artKey && activeGapSlice.includes(artKey));
      const countIn12Window = artKey
        ? twelveTrackWindow.filter((k) => k === artKey).length
        : 0;
      const exceeds12WindowCap = Boolean(artKey && countIn12Window >= 2);
      const inCross24hBan = matchesTrackFingerprintSet(cand, crossBans.hardBan24h);
      const detail = scoreSmartNextCandidateDetailed(
        seed,
        cand,
        recentSet,
        artistCounts.get(artKey) || 0,
        recentCoreSet,
        activeProfile,
        popularityBoostMap,
        consensusCountMap,
        violatesGap
      );
      if (detail.rejected || detail.total < 0) continue;

      if (!violatesGap && !exceeds12WindowCap) {
        if (!isSubGenreInSessionCooldown(candDna.subGenre) && !inCross24hBan) {
          spacedFreshNonCooldown.push({ idx: i, score: detail.total });
        }
        if (!isSubGenreInSessionCooldown(candDna.subGenre)) {
          spacedNonCooldown.push({ idx: i, score: detail.total });
        }
        spacedCandidates.push({ idx: i, score: detail.total });
      }
      fallbackCandidates.push({ idx: i, score: detail.total });
    }

    const chosen =
      pickWeightedFromTopCandidates(spacedFreshNonCooldown, 8, discoveryRatio) ||
      pickWeightedFromTopCandidates(spacedNonCooldown, 8, discoveryRatio) ||
      pickWeightedFromTopCandidates(spacedCandidates, 8, discoveryRatio) ||
      pickWeightedFromTopCandidates(fallbackCandidates, 8, discoveryRatio);
    if (!chosen) {
      break;
    }

    const picked = remaining.splice(chosen.idx, 1)[0];
    ordered.push(picked);
    const pKey = classifyTrackDNA(picked).artistKey || normalizeArtistKey(picked.artist);
    if (pKey) {
      artistCounts.set(pKey, (artistCounts.get(pKey) || 0) + 1);
      recentArtistWindow.push(pKey);
      if (recentArtistWindow.length > 4) {
        recentArtistWindow.shift();
      }
      twelveTrackWindow.push(pKey);
      if (twelveTrackWindow.length > 12) {
        twelveTrackWindow.shift();
      }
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
  const recentCoreSet = clampCoreTitleSet(recentCoreTitles);
  const seedDna = classifyTrackDNA(seed);
  const seenKeys = new Set<string>(getAllFingerprintKeys(buildTrackFingerprints(seed)));
  let count = 0;

  for (const cand of candidates) {
    if (!cand || !cand.id) continue;
    if (isTrackSessionBanned(cand)) continue;
    if (matchesTrackFingerprintSet(cand, recentSet)) continue;
    if (matchesTrackFingerprintSet(cand, seenKeys)) continue;
    const candFp = buildTrackFingerprints(cand);
    if (candFp.isSpecificCoreTitle && recentCoreSet.has(candFp.coreTitleKey)) continue;
    if (!isHitQualityRadioTrack(cand, seed)) continue;
    const candDna = classifyTrackDNA(cand);
    if (candDna.languageBucket !== seedDna.languageBucket) continue;
    if (isTrackInSessionCooldown(cand)) continue;
    for (const k of getAllFingerprintKeys(candFp)) {
      seenKeys.add(k);
    }
    count += 1;
  }

  return count;
}

async function fetchJsonSmart(
  url: string,
  timeoutMs = 2800,
  init?: RequestInit
): Promise<unknown> {
  if (isAppIdlePaused()) return null;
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
      if (isAppIdlePaused()) return null;
      // fall through to fetch
    }
  }

  if (typeof fetch !== 'function' || isAppIdlePaused()) return null;
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const unregisterBg = ctrl ? registerBackgroundAbortController(ctrl) : null;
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
    unregisterBg?.();
    if (timer) clearTimeout(timer);
  }
}

async function queryItunesDynamicTracks(
  query: string,
  country = 'ID',
  limit = 25,
  popularityBoostMap?: Map<string, number>,
  offset = 0
): Promise<Track[]> {
  const safeOffset = Math.max(0, Math.min(100, Math.round(offset)));
  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(
    query
  )}&country=${country}&media=music&entity=song&limit=${limit}${safeOffset > 0 ? `&offset=${safeOffset}` : ''}`;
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
    if (!title || !artist || durSec < 75 || durSec > 480) continue;
    const art = optimizeArtworkUrl(item.artworkUrl100 || '', 256);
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
        if (title && artist && !compilationRe.test(title) && durSec >= 75 && durSec <= 480) {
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
        const artwork = optimizeArtworkUrl(
          (Array.isArray(thumbs) && thumbs.length > 0
            ? thumbs[thumbs.length - 1]?.url
            : '') || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
          256
        );

        if (title && artist && durSec >= 75 && durSec <= 480) {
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
  const dna = classifyTrackDNA(seed);
  const byArtist = RELATED_HITMAKERS_BY_ARTIST[dna.artistKey];
  let bySubGenre = DEFAULT_HITMAKERS_BY_SUBGENRE[profile.subGenre] || [];
  if (dna.languageBucket === 'daerah') {
    if (dna.subRegion === 'sunda') {
      bySubGenre = ['Doel Sumbang', 'Darso', 'Ade Astrid', 'Yayan Jatnika'];
    } else if (dna.subRegion === 'minang_melayu_batak') {
      bySubGenre = ['Thomas Arya', 'Fauzana', 'Arief', 'Ipank', 'Andra Respati'];
    } else if (dna.subRegion === 'timur') {
      bySubGenre = DEFAULT_HITMAKERS_BY_SUBGENRE['timur_pop'];
    }
  }
  const merged: string[] = [];
  const seen = new Set<string>([dna.artistKey]);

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
  rank?: number;
  artist?: { id?: number; name?: string };
  album?: { title?: string; cover_xl?: string; cover_big?: string; cover_medium?: string };
  release_date?: string;
}

const usedSeedIds = new Set<string>();
const exploredArtistIds = new Set<string>();
const discoveryReservePool = new Map<string, Track[]>();
const discoveryQueryPageByBucket = new Map<string, number>();

function buildBucketPoolKey(dna: TrackDNA): string {
  return `${dna.languageBucket}::${dna.languageBucket === 'daerah' ? dna.subRegion || 'jawa' : 'all'}`;
}

export function markSeedUsed(track: Track | null | undefined): void {
  if (!track) return;
  const fp = buildTrackFingerprints(track);
  if (fp.idKey) usedSeedIds.add(fp.idKey);
  if (fp.canonicalKey) usedSeedIds.add(`can:${fp.canonicalKey}`);
}

export function isSeedAlreadyUsed(track: Track | null | undefined): boolean {
  if (!track) return false;
  const fp = buildTrackFingerprints(track);
  if (fp.idKey && usedSeedIds.has(fp.idKey)) return true;
  if (fp.canonicalKey && usedSeedIds.has(`can:${fp.canonicalKey}`)) return true;
  return false;
}

export function flushDiscoveryStateForBucketPivot(keepSessionPlayed = true): void {
  usedSeedIds.clear();
  exploredArtistIds.clear();
  discoveryReservePool.clear();
  discoveryQueryPageByBucket.clear();
  if (!keepSessionPlayed) {
    sessionPlayedTrackOrder.clear();
    sessionPlayedKeys.clear();
  }
}

export function getDiscoveryReservePool(dna: TrackDNA): Track[] {
  const key = buildBucketPoolKey(dna);
  const existing = discoveryReservePool.get(key) || [];
  return existing.filter((t) => !isTrackSessionBanned(t));
}

function appendToDiscoveryReservePool(dna: TrackDNA, tracks: Track[]): void {
  if (!tracks || tracks.length === 0) return;
  const key = buildBucketPoolKey(dna);
  const current = discoveryReservePool.get(key) || [];
  const seenKeys = new Set<string>();
  const next: Track[] = [];
  for (const item of [...current, ...tracks]) {
    if (!item || !item.id || isTrackSessionBanned(item)) continue;
    if (matchesTrackFingerprintSet(item, seenKeys)) continue;
    if (classifyTrackDNA(item).languageBucket !== dna.languageBucket) continue;
    for (const k of getAllFingerprintKeys(buildTrackFingerprints(item))) {
      seenKeys.add(k);
    }
    next.push(item);
    if (next.length >= MAX_DISCOVERY_RESERVE_PER_BUCKET) break;
  }
  discoveryReservePool.set(key, next);
}

export function selectNextRadioSeedTrack(currentSeed: Track, pool: Track[]): Track | null {
  const seedDna = classifyTrackDNA(currentSeed);
  const reserve = getDiscoveryReservePool(seedDna);
  const engagedSameBucket = [...sessionVibeState.recentEngaged]
    .reverse()
    .filter((t) => classifyTrackDNA(t).languageBucket === seedDna.languageBucket);
  const combined = [...engagedSameBucket, ...pool, ...reserve];
  const seedArtist = seedDna.artistKey;
  let fallbackSameArtist: Track | null = null;
  for (const cand of combined) {
    if (!cand || !cand.id) continue;
    if (isSeedAlreadyUsed(cand)) continue;
    const candDna = classifyTrackDNA(cand);
    if (candDna.languageBucket !== seedDna.languageBucket) continue;
    if (seedDna.languageBucket === 'daerah' && seedDna.subRegion && candDna.subRegion && candDna.subRegion !== seedDna.subRegion) {
      continue;
    }
    if (candDna.artistKey && seedArtist && candDna.artistKey !== seedArtist) {
      return cand;
    }
    if (!fallbackSameArtist) {
      fallbackSameArtist = cand;
    }
  }
  return fallbackSameArtist;
}

export function getDiscoveryDebugSnapshot(): {
  usedSeedCount: number;
  exploredArtistCount: number;
  sessionBannedTracks: number;
  reserveCounts: Record<string, number>;
} {
  const reserveCounts: Record<string, number> = {};
  for (const [k, list] of discoveryReservePool.entries()) {
    reserveCounts[k] = list.length;
  }
  return {
    usedSeedCount: usedSeedIds.size,
    exploredArtistCount: exploredArtistIds.size,
    sessionBannedTracks: sessionPlayedTrackOrder.size,
    reserveCounts,
  };
}

function normalizeDeezerRadioTrack(item: DeezerApiTrackItem): Track | null {
  const title = (item.title || '').trim();
  const artist = (item.artist?.name || '').trim();
  const dur = typeof item.duration === 'number' ? Math.round(item.duration) : 0;
  const art = optimizeArtworkUrl(
    item.album?.cover_xl || item.album?.cover_big || item.album?.cover_medium || '',
    256
  );
  if (!item.id || !title || !artist || dur < 75 || dur > 480) return null;
  if (typeof item.rank === 'number' && item.rank > 0 && item.rank < 12000) return null;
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

async function queryDeezerDynamicTracks(
  query: string,
  limit = 25,
  indexOffset = 0,
  popularityBoostMap?: Map<string, number>
): Promise<Track[]> {
  const url = `https://api.deezer.com/search?q=${encodeURIComponent(query)}&limit=${limit}&index=${Math.max(0, Math.round(indexOffset))}`;
  const res = (await fetchJsonSmart(url, 3200)) as { data?: DeezerApiTrackItem[] } | null;
  if (!Array.isArray(res?.data)) return [];
  const out: Track[] = [];
  res.data.forEach((raw, idx) => {
    const track = normalizeDeezerRadioTrack(raw);
    if (!track) return;
    const rankBonus =
      typeof raw.rank === 'number' && raw.rank > 0
        ? Math.min(40, Math.round(raw.rank / 20000))
        : 0;
    const boost = Math.max(35, 110 - idx * 2 + rankBonus);
    recordPopularityBoost(track, boost);
    if (popularityBoostMap) {
      popularityBoostMap.set(track.id, boost);
      const idKey = normalizeTrackIdentityKey(track.title, track.artist);
      if (idKey && idKey !== '::') popularityBoostMap.set(idKey, boost);
    }
    out.push(track);
  });
  return out;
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

  const artistIdStr = String(artistId);
  const seedArtistAlreadyExplored = exploredArtistIds.has(artistIdStr);
  exploredArtistIds.add(artistIdStr);

  const [radioRes, relatedRes] = await Promise.all([
    seedArtistAlreadyExplored
      ? Promise.resolve(null)
      : (fetchJsonSmart(`https://api.deezer.com/artist/${artistId}/radio?limit=25`, 3200) as Promise<{
          data?: DeezerApiTrackItem[];
        } | null>),
    fetchJsonSmart(`https://api.deezer.com/artist/${artistId}/related?limit=15`, 3000) as Promise<{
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

  const unexploredRelatedIds = (relatedRes?.data || [])
    .map((r) => r.id)
    .filter((id): id is number => typeof id === 'number' && id > 0 && !exploredArtistIds.has(String(id)))
    .slice(0, 4);

  if (unexploredRelatedIds.length > 0) {
    unexploredRelatedIds.forEach((id) => exploredArtistIds.add(String(id)));
    const topSettled = await Promise.allSettled(
      unexploredRelatedIds.map(
        (relId) =>
          fetchJsonSmart(`https://api.deezer.com/artist/${relId}/top?limit=15`, 2800) as Promise<{
            data?: DeezerApiTrackItem[];
          } | null>
      )
    );
    for (const s of topSettled) {
      if (s.status === 'fulfilled') {
        pushItems(s.value?.data, 100);
      }
    }
  }

  return out;
}

const SMART_RADIO_CACHE_KEY = 'soundway_smart_radio_cache_v1';
const SMART_RADIO_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_SMART_RADIO_CACHE_SEEDS = 60;

interface CachedRadioGraphEntry {
  tracks: Track[];
  consensusCounts: Record<string, number>;
  boosts: Record<string, number>;
  expiresAt: number;
}

const memSmartRadioCache = new Map<string, CachedRadioGraphEntry>();
const inFlightRadioRequests = new Map<string, Promise<Track[]>>();

function readSmartRadioCache(seedKey: string): CachedRadioGraphEntry | null {
  const now = Date.now();
  const mem = memSmartRadioCache.get(seedKey);
  if (mem && mem.expiresAt > now && Array.isArray(mem.tracks) && mem.tracks.length > 0) {
    return mem;
  }
  memSmartRadioCache.delete(seedKey);
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(SMART_RADIO_CACHE_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, CachedRadioGraphEntry>;
    const entry = map?.[seedKey];
    if (!entry || typeof entry.expiresAt !== 'number' || entry.expiresAt <= now) {
      return null;
    }
    if (!Array.isArray(entry.tracks) || entry.tracks.length === 0) {
      return null;
    }
    memSmartRadioCache.set(seedKey, entry);
    return entry;
  } catch {
    return null;
  }
}

function writeSmartRadioCache(
  seedKey: string,
  tracks: Track[],
  consensusMap: Map<string, number>,
  popularityMap: Map<string, number>
): void {
  if (!tracks || tracks.length === 0) return;
  const now = Date.now();
  const compactTracks: Track[] = tracks.slice(0, 45).map((t) => ({
    ...t,
    streamUrl: '',
    artworkUrl: optimizeArtworkUrl(t.artworkUrl, 256),
  }));
  const entry: CachedRadioGraphEntry = {
    tracks: compactTracks,
    consensusCounts: Object.fromEntries(consensusMap.entries()),
    boosts: Object.fromEntries(popularityMap.entries()),
    expiresAt: now + SMART_RADIO_CACHE_TTL_MS,
  };
  if (memSmartRadioCache.has(seedKey)) memSmartRadioCache.delete(seedKey);
  memSmartRadioCache.set(seedKey, entry);
  while (memSmartRadioCache.size > MAX_SMART_RADIO_CACHE_SEEDS) {
    const oldest = memSmartRadioCache.keys().next().value;
    if (oldest !== undefined) memSmartRadioCache.delete(oldest);
    else break;
  }
  try {
    if (typeof localStorage === 'undefined') return;
    const raw = localStorage.getItem(SMART_RADIO_CACHE_KEY);
    const map: Record<string, CachedRadioGraphEntry> = raw ? JSON.parse(raw) : {};
    for (const [k, v] of Object.entries(map)) {
      if (!v || typeof v.expiresAt !== 'number' || v.expiresAt <= now) {
        delete map[k];
      }
    }
    map[seedKey] = entry;
    const keys = Object.keys(map);
    if (keys.length > MAX_SMART_RADIO_CACHE_SEEDS) {
      keys
        .sort((a, b) => (map[a]?.expiresAt || 0) - (map[b]?.expiresAt || 0))
        .slice(0, keys.length - MAX_SMART_RADIO_CACHE_SEEDS)
        .forEach((k) => delete map[k]);
    }
    localStorage.setItem(SMART_RADIO_CACHE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

function rotateArray<T>(items: T[], cycle: number): T[] {
  if (items.length <= 1) return items;
  const shift = ((cycle % items.length) + items.length) % items.length;
  return [...items.slice(shift), ...items.slice(0, shift)];
}

function buildBucketDiscoveryQueries(
  seedDna: TrackDNA,
  subGenreQuery: string,
  cycle = 0
): {
  country: string;
  queries: string[];
  ytmQueries: string[];
} {
  if (seedDna.languageBucket === 'dj_edm_jj') {
    const q = rotateArray(
      [
        'dj remix viral tiktok indonesia',
        'jedag jedug breakbeat bass horeg',
        'funkot dj remix terbaru',
        'dj slow bass viral indonesia',
        'soundclub remix indonesia hits',
        'dj full bass nonstop terbaru',
      ],
      cycle
    );
    const yq = rotateArray(
      ['dj remix jedag jedug viral indonesia', 'breakbeat funkot full bass', 'dj tiktok viral indonesia'],
      cycle
    );
    return { country: 'ID', queries: q, ytmQueries: yq };
  }
  if (seedDna.languageBucket === 'japan') {
    const q = rotateArray(
      [
        'jpop hits japan',
        'yoasobi kenshi yonezu ado fujii kaze',
        'anime hits japanese',
        'city pop japan classic',
        'jpop viral 2024 2025',
        'japanese indie rock hits',
      ],
      cycle
    );
    const yq = rotateArray(['jpop trending japan', 'japanese pop hits', 'anime song popular japan'], cycle);
    return { country: 'JP', queries: q, ytmQueries: yq };
  }
  if (seedDna.languageBucket === 'korea') {
    const q = rotateArray(
      [
        'kpop top hits',
        'newjeans aespa bts blackpink ive',
        'korean pop trending',
        'kpop viral 2024 2025',
        'korean rnb ballad ost hits',
        'seventeen le sserafim stray kids hits',
      ],
      cycle
    );
    const yq = rotateArray(['kpop hits korea', 'korean pop trending', 'kpop viral hits'], cycle);
    return { country: 'KR', queries: q, ytmQueries: yq };
  }
  if (seedDna.languageBucket === 'daerah') {
    if (seedDna.subRegion === 'sunda') {
      return {
        country: 'ID',
        queries: rotateArray(
          ['lagu sunda populer', 'doel sumbang ade astrid darso', 'pop sunda viral', subGenreQuery],
          cycle
        ),
        ytmQueries: rotateArray(['lagu sunda viral populer', 'pop sunda terbaik'], cycle),
      };
    }
    if (seedDna.subRegion === 'timur') {
      return {
        country: 'ID',
        queries: rotateArray(
          ['lagu timur viral', 'wizz baker justy aldrin fresly nikijuluw', 'lagu ambon papua hits', 'pop timur indonesia terbaru'],
          cycle
        ),
        ytmQueries: rotateArray(['lagu timur indonesia viral hits', 'lagu ambon papua populer'], cycle),
      };
    }
    if (seedDna.subRegion === 'minang_melayu_batak') {
      return {
        country: 'ID',
        queries: rotateArray(
          ['lagu minang populer', 'thomas arya fauzana arief ipank', 'lagu batak melayu hits', 'pop minang terbaru viral'],
          cycle
        ),
        ytmQueries: rotateArray(['lagu minang melayu batak populer', 'lagu minang viral hits'], cycle),
      };
    }
    return {
      country: 'ID',
      queries: rotateArray(
        [
          'lagu jawa koplo populer',
          'denny caknan happy asmara guyon waton',
          'ndarboy genk gilga sahid masdddho',
          'ambyar campursari jawa hits',
          'pop jawa viral terbaru',
        ],
        cycle
      ),
      ytmQueries: rotateArray(['lagu jawa koplo viral populer', 'lagu jawa ambyar hits'], cycle),
    };
  }
  if (seedDna.languageBucket === 'indo') {
    return {
      country: 'ID',
      queries: rotateArray(
        [
          subGenreQuery,
          'top pop indonesia hits',
          'bernadya tulus hindia mahalini juicy luicy',
          'lagu galau indonesia terpopuler',
          'indie indonesia terbaru viral',
          'band indonesia 2000an hits',
        ],
        cycle
      ),
      ytmQueries: rotateArray(['pop indonesia hits populer', 'lagu indonesia viral terbaru', 'indie indonesia hits'], cycle),
    };
  }
  return {
    country: 'US',
    queries: rotateArray(
      [
        subGenreQuery,
        'top global english pop hits',
        'billboard hot pop hits',
        'english rnb chill hits',
        'indie pop alternative english hits',
        '2010s pop throwback hits',
      ],
      cycle
    ),
    ytmQueries: rotateArray(['english pop hits', 'top global pop songs', 'western pop trending'], cycle),
  };
}

export async function fetchCohesiveSmartNextCandidates(
  seed: Track,
  recentTrackIds: ReadonlySet<string> | string[],
  recentCoreTitles?: ReadonlySet<string> | string[],
  tasteProfile?: TasteProfileState,
  overrideSubGenres?: SmartQueueSubGenre[]
): Promise<Track[]> {
  if (!canPerformNetworkRequest('radio_prefetch')) {
    return [];
  }
  const activeProfile = tasteProfile || readTasteProfile();
  const initialSeedDna = classifyTrackDNA(seed);
  const effectiveSeed = isSeedAlreadyUsed(seed)
    ? selectNextRadioSeedTrack(seed, getDiscoveryReservePool(initialSeedDna)) || seed
    : seed;
  markSeedUsed(effectiveSeed);

  const seedDna = classifyTrackDNA(effectiveSeed);
  const profile = classifyTrackMusicalProfile(effectiveSeed);
  const dominantSummary = getDominantTasteSummary(activeProfile);
  const effectiveSubGenre =
    overrideSubGenres && overrideSubGenres.length > 0
      ? overrideSubGenres[0]
      : isSubGenreInSessionCooldown(seedDna.subGenre)
      ? getAdjacentSubGenres(seedDna.subGenre)[0] || seedDna.subGenre
      : seedDna.subGenre;

  const bucketPoolKey = buildBucketPoolKey(seedDna);
  const cycle = discoveryQueryPageByBucket.get(bucketPoolKey) || 0;
  discoveryQueryPageByBucket.set(bucketPoolKey, cycle + 1);
  const pageOffset = (cycle % 4) * 25;

  const seedIdKey = normalizeTrackIdentityKey(effectiveSeed.title, effectiveSeed.artist) || effectiveSeed.id;
  const radioCacheKey = `${seedIdKey}::${seedDna.languageBucket}::${seedDna.subRegion || 'none'}::${seedDna.formatMode}::${effectiveSubGenre}::c${cycle % 4}`;

  const filterAndRankCandidates = (
    pool: Track[],
    popularityMap: Map<string, number>,
    consensusMap: Map<string, number>
  ): Track[] => {
    const recentSet = toIdSet(recentTrackIds);
    const recentCoreSet = clampCoreTitleSet(recentCoreTitles);
    const filtered: Track[] = [];
    for (const cand of pool) {
      if (!cand || !cand.id) continue;
      if (isTrackSessionBanned(cand)) continue;
      if (matchesTrackFingerprintSet(cand, recentSet)) continue;
      const candFp = buildTrackFingerprints(cand);
      if (candFp.isSpecificCoreTitle && recentCoreSet.has(candFp.coreTitleKey)) continue;
      if (areTracksSameSong(effectiveSeed, cand) || areTracksSameSong(seed, cand)) continue;
      if (classifyTrackDNA(cand).languageBucket !== seedDna.languageBucket) continue;
      if (!isHitQualityRadioTrack(cand, effectiveSeed)) continue;
      filtered.push(cand);
    }
    return buildCohesiveSmartQueue(
      seed,
      filtered,
      recentTrackIds,
      15,
      recentCoreTitles,
      activeProfile,
      popularityMap,
      consensusMap
    ).slice(1);
  };

  const cachedEntry = cycle === 0 ? readSmartRadioCache(radioCacheKey) : null;
  if (cachedEntry) {
    const popMap = new Map<string, number>(Object.entries(cachedEntry.boosts || {}));
    const consMap = new Map<string, number>(Object.entries(cachedEntry.consensusCounts || {}));
    appendToDiscoveryReservePool(seedDna, cachedEntry.tracks);
    const rankedCached = filterAndRankCandidates(
      [...cachedEntry.tracks, ...getDiscoveryReservePool(seedDna)],
      popMap,
      consMap
    );
    if (rankedCached.length >= 10) {
      return rankedCached;
    }
  }

  const existingInFlight = inFlightRadioRequests.get(radioCacheKey);
  if (existingInFlight) {
    return await existingInFlight;
  }

  const runFetch = async (): Promise<Track[]> => {
    const subGenreQuery =
      SUBGENRE_QUERIES[effectiveSubGenre] || buildDynamicSubGenreQuery(effectiveSeed, profile);
    const dominantGenreQuery =
      dominantSummary.languageRegion === profile.languageRegion &&
      !isSubGenreInSessionCooldown(dominantSummary.subGenre)
        ? SUBGENRE_QUERIES[dominantSummary.subGenre] || subGenreQuery
        : subGenreQuery;
    const seedArtist = (effectiveSeed.artist || '')
      .split(/\s*(?:,|&|\/|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b)\s*/i)[0]
      .trim();

    const popularityMap = new Map<string, number>();
    const relatedHitmakers = rotateArray(
      getRelatedHitmakerQueries(effectiveSeed, profile).filter(
        (name) => !isArtistInSessionCooldown(normalizeArtistKey(name))
      ),
      cycle
    );
    const bucketPlan = buildBucketDiscoveryQueries(seedDna, subGenreQuery, cycle);

    const taggedRequests: Array<{ source: 'ytm' | 'deezer' | 'itunes'; promise: Promise<Track[]> }> = [
      // Branch A: Chained YTM Radio
      { source: 'ytm', promise: fetchYoutubeMusicUpNextRadio(effectiveSeed, popularityMap) },
      // Branch B: Deezer Related-Artist Graph Walk
      { source: 'deezer', promise: fetchDeezerArtistRadio(effectiveSeed, popularityMap) },
    ];

    if (seedArtist && !isArtistInSessionCooldown(normalizeArtistKey(seedArtist)) && cycle === 0) {
      taggedRequests.push({
        source: 'itunes',
        promise: queryItunesDynamicTracks(seedArtist, bucketPlan.country, 25, popularityMap, pageOffset),
      });
    }
    for (const hitmaker of relatedHitmakers.slice(0, 3)) {
      taggedRequests.push({
        source: 'itunes',
        promise: queryItunesDynamicTracks(hitmaker, bucketPlan.country, 25, popularityMap, pageOffset),
      });
    }
    // Branch C: Rotating Sub-Genre / Era / Popularity Queries with pagination offsets
    for (const bq of bucketPlan.queries.slice(0, 3)) {
      taggedRequests.push({
        source: 'itunes',
        promise: queryItunesDynamicTracks(bq, bucketPlan.country, 25, popularityMap, pageOffset),
      });
      taggedRequests.push({
        source: 'deezer',
        promise: queryDeezerDynamicTracks(bq, 25, pageOffset, popularityMap),
      });
    }
    for (const ytq of bucketPlan.ytmQueries.slice(0, 2)) {
      taggedRequests.push({
        source: 'ytm',
        promise: queryYtMusicDynamicTracks(ytq),
      });
    }
    if (dominantGenreQuery && dominantGenreQuery !== subGenreQuery) {
      taggedRequests.push({
        source: 'itunes',
        promise: queryItunesDynamicTracks(dominantGenreQuery, bucketPlan.country, 25, popularityMap, pageOffset),
      });
    }

    const settled = await Promise.allSettled(taggedRequests.map((r) => r.promise));

    const recentSet = toIdSet(recentTrackIds);
    const recentCoreSet = clampCoreTitleSet(recentCoreTitles);

    const sourceCoverageByIdentity = new Map<string, Set<string>>();
    const allValidatedForCache: Track[] = [];
    const freshUnplayed: Track[] = [];
    for (let i = 0; i < settled.length; i++) {
      const item = settled[i];
      const providerTag = taggedRequests[i].source;
      if (item.status !== 'fulfilled' || !Array.isArray(item.value)) continue;
      for (const cand of item.value) {
        if (!cand || !cand.id) continue;
        if (classifyTrackDNA(cand).languageBucket !== seedDna.languageBucket) continue;
        if (!isHitQualityRadioTrack(cand, effectiveSeed)) continue;
        const idKey = normalizeTrackIdentityKey(cand.title, cand.artist) || cand.id;
        let srcSet = sourceCoverageByIdentity.get(idKey);
        if (!srcSet) {
          srcSet = new Set<string>();
          sourceCoverageByIdentity.set(idKey, srcSet);
        }
        srcSet.add(providerTag);
        allValidatedForCache.push(cand);
        if (isTrackSessionBanned(cand)) continue;
        if (matchesTrackFingerprintSet(cand, recentSet)) continue;
        const candFp = buildTrackFingerprints(cand);
        if (candFp.isSpecificCoreTitle && recentCoreSet.has(candFp.coreTitleKey)) continue;
        if (areTracksSameSong(effectiveSeed, cand) || areTracksSameSong(seed, cand)) continue;
        freshUnplayed.push(cand);
      }
    }

    const consensusCountMap = new Map<string, number>();
    for (const [key, srcSet] of sourceCoverageByIdentity.entries()) {
      consensusCountMap.set(key, srcSet.size);
    }

    if (allValidatedForCache.length > 0 && cycle === 0) {
      writeSmartRadioCache(radioCacheKey, allValidatedForCache, consensusCountMap, popularityMap);
    }

    appendToDiscoveryReservePool(seedDna, freshUnplayed);
    const combinedPool = [...freshUnplayed, ...getDiscoveryReservePool(seedDna)];

    return buildCohesiveSmartQueue(
      seed,
      combinedPool,
      recentTrackIds,
      15,
      recentCoreTitles,
      activeProfile,
      popularityMap,
      consensusCountMap
    ).slice(1);
  };

  const sharedPromise = runFetch().finally(() => {
    if (inFlightRadioRequests.get(radioCacheKey) === sharedPromise) {
      inFlightRadioRequests.delete(radioCacheKey);
    }
  });
  inFlightRadioRequests.set(radioCacheKey, sharedPromise);
  return await sharedPromise;
}

export function getUpcomingLookaheadTracks(
  currentTrack: Track | null,
  queue: Track[],
  count = 12
): Track[] {
  if (!currentTrack || !Array.isArray(queue) || queue.length === 0 || count <= 0) {
    return [];
  }
  const idx = queue.findIndex((t) => t && t.id === currentTrack.id);
  const orderedCandidates = idx >= 0 ? queue.slice(idx + 1) : queue;

  const picked: Track[] = [];
  const seenKeys = new Set<string>(getAllFingerprintKeys(buildTrackFingerprints(currentTrack)));

  for (const cand of orderedCandidates) {
    if (!cand || !cand.id) continue;
    if (isTrackSessionBanned(cand)) continue;
    if (matchesTrackFingerprintSet(cand, seenKeys)) continue;
    for (const k of getAllFingerprintKeys(buildTrackFingerprints(cand))) {
      seenKeys.add(k);
    }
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
