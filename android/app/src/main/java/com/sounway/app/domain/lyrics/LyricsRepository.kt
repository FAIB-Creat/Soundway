package com.sounway.app.domain.lyrics

import com.sounway.app.core.LyricsDocument
import com.sounway.app.core.Track
import com.sounway.app.data.local.LyricsCacheDao
import com.sounway.app.data.local.LyricsCacheEntity
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json

class LyricsRepository(
    private val provider: LyricsProvider,
    private val cacheDao: LyricsCacheDao,
    private val json: Json,
) {
    suspend fun fetchLyrics(track: Track, audioDurationSec: Int = track.durationSec): LyricsDocument? {
        val cacheKey = track.canonicalKey
        val now = System.currentTimeMillis()
        cacheDao.get(cacheKey)?.let { cached ->
            val decoded = runCatching { json.decodeFromString<LyricsDocument>(cached.lyricsJson) }.getOrNull()
            if (decoded != null) {
                cacheDao.touch(cacheKey, now)
                return decoded
            }
        }

        val targetDuration = if (audioDurationSec >= 45) audioDurationSec else track.durationSec
        return try {
            val fetched = provider.fetch(track, targetDuration)
            if (fetched != null) {
                saveToCache(cacheKey, fetched, now)
            }
            fetched
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            null
        }
    }

    private suspend fun saveToCache(key: String, doc: LyricsDocument, nowMs: Long) {
        runCatching {
            cacheDao.upsert(
                LyricsCacheEntity(
                    trackKey = key,
                    lyricsJson = json.encodeToString(doc),
                    lastAccessedMs = nowMs,
                ),
            )
            cacheDao.trimToLimit(100)
        }
    }
}
