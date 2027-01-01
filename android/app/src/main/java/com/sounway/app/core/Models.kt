package com.sounway.app.core

import kotlinx.serialization.Serializable

@Serializable
enum class MoodCategory(val label: String) {
    SEMUA("Semua"),
    VIRAL_TIKTOK("Viral TikTok"),
    SENANG("Senang"),
    BERSANTAI("Bersantai"),
    JEDAG_JEDUG("Jedag-Jedug"),
    GALAU("Galau"),
    FOKUS("Fokus"),
}

@Serializable
enum class ExplicitMode(val label: String) {
    ALL("Semua"),
    SFW_ONLY("Hanya Aman"),
    EXPLICIT_ONLY("Eksplisit"),
}

@Serializable
enum class WifiQuality(val label: String, val targetKbps: Int) {
    STANDARD("128 kbps", 128),
    HIGH("160 kbps", 160),
}

@Serializable
enum class LanguageBucket {
    WESTERN,
    INDO,
    DAERAH,
    DJ_EDM_JJ,
    JAPAN,
    KOREA,
    OTHER_INTL,
    UNKNOWN,
}

@Serializable
enum class SubRegion {
    JAWA,
    SUNDA,
    MINANG_MELAYU,
    TIMUR,
    BATAK,
}

@Serializable
enum class OriginHint {
    INDO,
    DAERAH,
    WESTERN,
    ASIA,
}

@Serializable
enum class FormatMode {
    STUDIO,
    DJ_REMIX,
    SPED_UP,
    SLOWED,
    LIVE,
    ACOUSTIC,
    COVER,
    KOPLO,
}

@Serializable
enum class SpeedMode(val label: String, val speed: Float, val pitch: Float) {
    ORIGINAL("Original", 1.0f, 1.0f),
    SPED_UP("Sped Up", 1.25f, 1.12f),
    SLOWED("Slowed", 0.85f, 0.92f),
}

@Serializable
enum class LyricsTextSize(val label: String, val sp: Float) {
    SMALL("Kecil", 15f),
    MEDIUM("Sedang", 18f),
    LARGE("Besar", 22f),
}

@Serializable
enum class SleepTimerPreset(val label: String, val minutes: Int?) {
    OFF("Mati", null),
    MIN_5("5 mnt", 5),
    MIN_15("15 mnt", 15),
    MIN_30("30 mnt", 30),
    MIN_45("45 mnt", 45),
    MIN_60("60 mnt", 60),
    END_OF_TRACK("Akhir Lagu", -1),
}

@Serializable
enum class PlaybackStatus {
    IDLE,
    LOADING,
    BUFFERING,
    PLAYING,
    PAUSED,
    ERROR,
}

@Serializable
enum class ViralRegion(val label: String) {
    INDONESIA("Indonesia"),
    GLOBAL("Global"),
}

@Serializable
data class Track(
    val id: String,
    val title: String,
    val artist: String,
    val artworkUrl: String = "",
    val album: String = "",
    val durationSec: Int = 0,
    val mood: MoodCategory? = null,
    val genre: String = "",
    val source: String = "catalog",
    val sourceCountry: String = "",
    val youtubeVideoId: String? = null,
    val jiosaavnId: String? = null,
    val deezerRank: Int = 0,
    val sourceCount: Int = 1,
    val releaseYear: Int = 0,
    val languageBucket: LanguageBucket = LanguageBucket.UNKNOWN,
    val subRegion: SubRegion? = null,
    val originHint: OriginHint? = null,
    val formatMode: FormatMode = FormatMode.STUDIO,
    val energyLevel: Float = 0.5f,
    val bpm: Int = 0,
    val bucketConfidence: Float = 0f,
    val primaryArtist: String = "",
    val featuredArtists: List<String> = emptyList(),
    val viralScore: Float = 0f,
    val isExplicit: Boolean = false,
    val isAiGenerated: Boolean = false,
) {
    val canonicalKey: String
        get() = TextNormalizer.canonicalTrackKey(title, artist, formatMode)

    val cacheKey: String
        get() = TextNormalizer.cacheKeyForTrack(id, title, artist, formatMode)
}

@Serializable
data class CandidateStream(
    val url: String,
    val provider: String,
    val mirror: String,
    val bitrateKbps: Int = 128,
    val mimeType: String = "audio/mp4",
    val durationSec: Int = 0,
    val matchedTitle: String = "",
    val matchedArtist: String = "",
    val headers: Map<String, String> = emptyMap(),
    val latencyMs: Long = 0L,
    val isMuxedFallback: Boolean = false,
)

@Serializable
data class ResolvedAudio(
    val trackCacheKey: String,
    val primary: CandidateStream,
    val backups: List<CandidateStream> = emptyList(),
    val resolvedAtMs: Long = System.currentTimeMillis(),
)

@Serializable
data class LyricWord(
    val text: String,
    val startMs: Long,
    val endMs: Long,
)

@Serializable
data class LyricLine(
    val text: String,
    val startMs: Long,
    val endMs: Long,
    val words: List<LyricWord> = emptyList(),
)

@Serializable
data class LyricsDocument(
    val trackKey: String,
    val lines: List<LyricLine>,
    val synced: Boolean,
    val durationSec: Int,
    val source: String = "lrclib",
)

@Serializable
data class PlaylistItem(
    val track: Track,
    val addedAtMs: Long = System.currentTimeMillis(),
)

@Serializable
data class Playlist(
    val id: String,
    val name: String,
    val items: List<PlaylistItem> = emptyList(),
    val createdAtMs: Long = System.currentTimeMillis(),
    val updatedAtMs: Long = System.currentTimeMillis(),
)

@Serializable
data class PlaylistBackup(
    val version: Int = 1,
    val exportedAtMs: Long = System.currentTimeMillis(),
    val likedTracks: List<Track> = emptyList(),
    val playlists: List<Playlist> = emptyList(),
)

@Serializable
data class UserSettings(
    val speedMode: SpeedMode = SpeedMode.ORIGINAL,
    val lyricsTextSize: LyricsTextSize = LyricsTextSize.MEDIUM,
    val dynamicIslandEnabled: Boolean = true,
    val dynamicIslandPromptDismissed: Boolean = false,
    val dataSaverEnabled: Boolean = false,
    val cacheCapMb: Int = 150,
    val bassBoostEnabled: Boolean = false,
    val nightComfortEnabled: Boolean = false,
    val mixModeEnabled: Boolean = false,
    val chorusOnlyEnabled: Boolean = false,
    val volume: Float = 1.0f,
    val shuffleEnabled: Boolean = false,
    val recentSearches: List<String> = emptyList(),
    val providerEwmaMs: Map<String, Long> = emptyMap(),
    val learnedArtistBuckets: Map<String, LanguageBucket> = emptyMap(),
    val skipAiContent: Boolean = false,
    val explicitMode: ExplicitMode = ExplicitMode.ALL,
    val wifiQuality: WifiQuality = WifiQuality.HIGH,
)

data class DiagnosticsSnapshot(
    val isOnline: Boolean,
    val isMetered: Boolean,
    val cacheUsedBytes: Long,
    val cacheCapMb: Int,
    val providerEwmaMs: Map<String, Long>,
    val activeBucket: LanguageBucket,
    val playedKeysCount: Int,
    val activeProvider: String,
    val cachedPlayback: Boolean,
)

@Serializable
data class TasteProfile(
    val artistAffinity: Map<String, Float> = emptyMap(),
    val bucketAffinity: Map<String, Float> = emptyMap(),
    val subGenreAffinity: Map<String, Float> = emptyMap(),
    val artistSkipPenalty: Map<String, Float> = emptyMap(),
    val lastUpdatedMs: Long = System.currentTimeMillis(),
)

data class PlaybackUiState(
    val status: PlaybackStatus = PlaybackStatus.IDLE,
    val currentTrack: Track? = null,
    val queue: List<Track> = emptyList(),
    val history: List<Track> = emptyList(),
    val positionMs: Long = 0L,
    val durationMs: Long = 0L,
    val bufferedMs: Long = 0L,
    val speedMode: SpeedMode = SpeedMode.ORIGINAL,
    val shuffleEnabled: Boolean = false,
    val mixModeEnabled: Boolean = false,
    val chorusOnlyEnabled: Boolean = false,
    val bassBoostEnabled: Boolean = false,
    val nightComfortEnabled: Boolean = false,
    val volume: Float = 1.0f,
    val sleepTimerPreset: SleepTimerPreset = SleepTimerPreset.OFF,
    val sleepTimerRemainingSec: Int = 0,
    val lyrics: LyricsDocument? = null,
    val lyricsLoading: Boolean = false,
    val activeLyricIndex: Int = -1,
    val activeLyricLineText: String = "",
    val error: SoundwayError? = null,
    val activeProvider: String = "",
    val cachedPlayback: Boolean = false,
)

data class HomeFeedState(
    val isLoading: Boolean = false,
    val selectedMood: MoodCategory = MoodCategory.VIRAL_TIKTOK,
    val selectedViralRegion: ViralRegion = ViralRegion.INDONESIA,
    val moodTracks: Map<MoodCategory, List<Track>> = emptyMap(),
    val viralIndonesia: List<Track> = emptyList(),
    val viralGlobal: List<Track> = emptyList(),
    val errorMessage: String? = null,
)
