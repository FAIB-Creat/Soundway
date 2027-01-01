package com.sounway.app.core

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.floatPreferencesKey
import androidx.datastore.preferences.core.intPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json

private val Context.soundwayDataStore: DataStore<Preferences> by preferencesDataStore(
    name = "soundway_settings",
)

class SettingsStore(
    private val context: Context,
    private val json: Json,
) {
    private object Keys {
        val SPEED_MODE = stringPreferencesKey("speed_mode")
        val LYRICS_SIZE = stringPreferencesKey("lyrics_size")
        val DYNAMIC_ISLAND_ENABLED = booleanPreferencesKey("dynamic_island_enabled")
        val DYNAMIC_ISLAND_PROMPT_DISMISSED = booleanPreferencesKey("dynamic_island_prompt_dismissed")
        val DATA_SAVER_ENABLED = booleanPreferencesKey("data_saver_enabled")
        val CACHE_CAP_MB = intPreferencesKey("cache_cap_mb")
        val BASS_BOOST_ENABLED = booleanPreferencesKey("bass_boost_enabled")
        val NIGHT_COMFORT_ENABLED = booleanPreferencesKey("night_comfort_enabled")
        val MIX_MODE_ENABLED = booleanPreferencesKey("mix_mode_enabled")
        val CHORUS_ONLY_ENABLED = booleanPreferencesKey("chorus_only_enabled")
        val VOLUME = floatPreferencesKey("volume")
        val SHUFFLE_ENABLED = booleanPreferencesKey("shuffle_enabled")
        val RECENT_SEARCHES = stringPreferencesKey("recent_searches_json")
        val PROVIDER_EWMA = stringPreferencesKey("provider_ewma_json")
        val LEARNED_ARTIST_BUCKETS = stringPreferencesKey("learned_artist_buckets_json")
        val TASTE_PROFILE = stringPreferencesKey("taste_profile_json")
        val SKIP_AI_CONTENT = booleanPreferencesKey("skip_ai_content")
        val EXPLICIT_MODE = stringPreferencesKey("explicit_mode")
        val WIFI_QUALITY = stringPreferencesKey("wifi_quality")
    }

    val settingsFlow: Flow<UserSettings> = context.soundwayDataStore.data.map { prefs ->
        UserSettings(
            speedMode = prefs[Keys.SPEED_MODE]?.let { runCatching { SpeedMode.valueOf(it) }.getOrNull() }
                ?: SpeedMode.ORIGINAL,
            lyricsTextSize = prefs[Keys.LYRICS_SIZE]?.let { runCatching { LyricsTextSize.valueOf(it) }.getOrNull() }
                ?: LyricsTextSize.MEDIUM,
            dynamicIslandEnabled = prefs[Keys.DYNAMIC_ISLAND_ENABLED] ?: true,
            dynamicIslandPromptDismissed = prefs[Keys.DYNAMIC_ISLAND_PROMPT_DISMISSED] ?: false,
            dataSaverEnabled = prefs[Keys.DATA_SAVER_ENABLED] ?: false,
            cacheCapMb = (prefs[Keys.CACHE_CAP_MB] ?: 150).coerceIn(50, 500),
            bassBoostEnabled = prefs[Keys.BASS_BOOST_ENABLED] ?: false,
            nightComfortEnabled = prefs[Keys.NIGHT_COMFORT_ENABLED] ?: false,
            mixModeEnabled = prefs[Keys.MIX_MODE_ENABLED] ?: false,
            chorusOnlyEnabled = prefs[Keys.CHORUS_ONLY_ENABLED] ?: false,
            volume = (prefs[Keys.VOLUME] ?: 1.0f).coerceIn(0f, 1f),
            shuffleEnabled = prefs[Keys.SHUFFLE_ENABLED] ?: false,
            recentSearches = decodeList(prefs[Keys.RECENT_SEARCHES]),
            providerEwmaMs = decodeMap(prefs[Keys.PROVIDER_EWMA]),
            learnedArtistBuckets = decodeBucketMap(prefs[Keys.LEARNED_ARTIST_BUCKETS]),
            skipAiContent = prefs[Keys.SKIP_AI_CONTENT] ?: false,
            explicitMode = prefs[Keys.EXPLICIT_MODE]?.let { runCatching { ExplicitMode.valueOf(it) }.getOrNull() }
                ?: ExplicitMode.ALL,
            wifiQuality = prefs[Keys.WIFI_QUALITY]?.let { runCatching { WifiQuality.valueOf(it) }.getOrNull() }
                ?: WifiQuality.HIGH,
        )
    }

    val tasteProfileFlow: Flow<TasteProfile> = context.soundwayDataStore.data.map { prefs ->
        val raw = prefs[Keys.TASTE_PROFILE] ?: return@map TasteProfile()
        runCatching { json.decodeFromString<TasteProfile>(raw) }.getOrDefault(TasteProfile())
    }

    suspend fun currentSettings(): UserSettings = settingsFlow.first()

    suspend fun setSpeedMode(mode: SpeedMode) = update { it[Keys.SPEED_MODE] = mode.name }
    suspend fun setLyricsTextSize(size: LyricsTextSize) = update { it[Keys.LYRICS_SIZE] = size.name }
    suspend fun setDynamicIslandEnabled(enabled: Boolean) = update { it[Keys.DYNAMIC_ISLAND_ENABLED] = enabled }
    suspend fun dismissDynamicIslandPrompt() = update { it[Keys.DYNAMIC_ISLAND_PROMPT_DISMISSED] = true }
    suspend fun setDataSaverEnabled(enabled: Boolean) = update { it[Keys.DATA_SAVER_ENABLED] = enabled }
    suspend fun setCacheCapMb(capMb: Int) = update { it[Keys.CACHE_CAP_MB] = capMb.coerceIn(50, 500) }
    suspend fun setBassBoostEnabled(enabled: Boolean) = update { it[Keys.BASS_BOOST_ENABLED] = enabled }
    suspend fun setNightComfortEnabled(enabled: Boolean) = update { it[Keys.NIGHT_COMFORT_ENABLED] = enabled }
    suspend fun setMixModeEnabled(enabled: Boolean) = update { it[Keys.MIX_MODE_ENABLED] = enabled }
    suspend fun setChorusOnlyEnabled(enabled: Boolean) = update { it[Keys.CHORUS_ONLY_ENABLED] = enabled }
    suspend fun setVolume(volume: Float) = update { it[Keys.VOLUME] = volume.coerceIn(0f, 1f) }
    suspend fun setShuffleEnabled(enabled: Boolean) = update { it[Keys.SHUFFLE_ENABLED] = enabled }
    suspend fun setSkipAiContent(enabled: Boolean) = update { it[Keys.SKIP_AI_CONTENT] = enabled }
    suspend fun setExplicitMode(mode: ExplicitMode) = update { it[Keys.EXPLICIT_MODE] = mode.name }
    suspend fun setWifiQuality(quality: WifiQuality) = update { it[Keys.WIFI_QUALITY] = quality.name }

    suspend fun addRecentSearch(query: String) {
        val clean = query.trim()
        if (clean.isEmpty()) return
        context.soundwayDataStore.edit { prefs ->
            val current = decodeList(prefs[Keys.RECENT_SEARCHES])
                .filterNot { it.equals(clean, ignoreCase = true) }
            val updated = (listOf(clean) + current).take(12)
            prefs[Keys.RECENT_SEARCHES] = json.encodeToString(updated)
        }
    }

    suspend fun clearRecentSearches() = update { it.remove(Keys.RECENT_SEARCHES) }

    suspend fun saveProviderEwma(ewma: Map<String, Long>) = update {
        it[Keys.PROVIDER_EWMA] = json.encodeToString(ewma)
    }

    suspend fun saveLearnedArtistBucket(artistKey: String, bucket: LanguageBucket) {
        if (artistKey.isBlank() || bucket == LanguageBucket.UNKNOWN) return
        context.soundwayDataStore.edit { prefs ->
            val existing = decodeBucketMap(prefs[Keys.LEARNED_ARTIST_BUCKETS]).toMutableMap()
            existing[artistKey] = bucket
            val bounded = if (existing.size > 400) {
                existing.entries.toList().takeLast(400).associate { it.key to it.value }
            } else {
                existing
            }
            prefs[Keys.LEARNED_ARTIST_BUCKETS] = json.encodeToString(bounded)
        }
    }

    suspend fun saveTasteProfile(profile: TasteProfile) = update {
        it[Keys.TASTE_PROFILE] = json.encodeToString(profile)
    }

    private suspend fun update(block: (androidx.datastore.preferences.core.MutablePreferences) -> Unit) {
        context.soundwayDataStore.edit { block(it) }
    }

    private fun decodeList(raw: String?): List<String> =
        if (raw.isNullOrBlank()) emptyList()
        else runCatching { json.decodeFromString<List<String>>(raw) }.getOrDefault(emptyList())

    private fun decodeMap(raw: String?): Map<String, Long> =
        if (raw.isNullOrBlank()) emptyMap()
        else runCatching { json.decodeFromString<Map<String, Long>>(raw) }.getOrDefault(emptyMap())

    private fun decodeBucketMap(raw: String?): Map<String, LanguageBucket> =
        if (raw.isNullOrBlank()) emptyMap()
        else runCatching { json.decodeFromString<Map<String, LanguageBucket>>(raw) }.getOrDefault(emptyMap())
}
