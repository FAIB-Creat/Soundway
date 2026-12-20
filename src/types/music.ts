export type SoundEffectMode = 'original' | 'sped_up' | 'slowed_reverb' | 'bass_boost';

export type MoodCategory = 'Viral TikTok' | 'Senang' | 'Bersantai' | 'Jedag-Jedug';

export type TrackSource = 'curated' | 'itunes' | 'deezer' | 'piped' | 'local';

export type RepeatMode = 'off' | 'all' | 'one';

export type LyricsTextSize = 'small' | 'medium' | 'large';

export type SleepTimerPreset = 5 | 15 | 30 | 45 | 60 | 'end_of_track';

export type CapsuleDisplayMode = 'auto' | 'always_mini' | 'notification_only';

export type CapsuleCornerPosition = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

export type SmartLanguageBucket =
  | 'dj_edm_jj'
  | 'japan'
  | 'korea'
  | 'daerah'
  | 'indo'
  | 'western'
  | 'other_intl'
  | 'unknown';

export type SmartOriginHint = 'indo' | 'daerah' | 'western' | 'asia';

export type SmartSubRegion = 'jawa' | 'sunda' | 'timur' | 'minang_melayu_batak';

export type SmartFormatMode =
  | 'dj_remix'
  | 'koplo'
  | 'live'
  | 'acoustic'
  | 'sped_up'
  | 'slowed'
  | 'studio';

export interface Track {
  id: string;
  title: string;
  artist: string;
  artworkUrl: string;
  fallbackColor?: string;
  streamUrl: string;
  fallbackUrls?: string[];
  source: TrackSource;
  duration: number;
  officialDuration?: number;
  mood?: MoodCategory;
  genre?: string;
  album?: string;
  bpm?: number;
  preferredEffect?: SoundEffectMode;
  releaseDate?: string;
  searchQuery?: string;
  pipedVideoId?: string;
  candidateVideoIds?: string[];
  listeners?: number;
  streamHeaders?: Record<string, string>;
  streamHeadersByUrl?: Record<string, Record<string, string>>;
  skipSegments?: Array<{ start: number; end: number }>;
  languageBucket?: SmartLanguageBucket;
  subRegion?: SmartSubRegion;
  originHint?: SmartOriginHint;
  subGenre?: string;
  formatMode?: SmartFormatMode;
  energyLevel?: number;
  moodTag?: string;
  era?: string;
  bucketConfidence?: number;
  sourceCountry?: string;
  jiosaavnId?: string;
  deezerRank?: number;
  deezerTopPosition?: number;
  sourceCount?: number;
  primaryArtist?: string;
  featuredArtists?: string[];
  isGoldViralTier?: boolean;
  resolveMs?: number;
  cacheHit?: boolean;
  resolvedProvider?: string;
  tierSource?: string;
}

export interface PlaylistTrackItem {
  track: Track;
  savedEffect: SoundEffectMode;
  addedAt: number;
}

export interface Playlist {
  id: string;
  name: string;
  tracks: PlaylistTrackItem[];
  createdAt: number;
  synced?: boolean;
}

export type ActiveTab = 'beranda' | 'cari' | 'koleksi';

export interface AudioDeviceStatus {
  twsConnected: boolean;
  deviceLabel: string;
  eightDActive: boolean;
}
