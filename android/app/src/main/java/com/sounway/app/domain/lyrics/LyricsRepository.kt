package com.sounway.app.domain.lyrics

import com.sounway.app.core.LyricsDocument
import com.sounway.app.core.Track
import com.sounway.app.data.local.LyricsCacheDao
import com.sounway.app.data.local.LyricsCacheEntity
import com.sounway.app.data.remote.LrclibClient
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json

class LyricsRepository(
    private val lrclibClient: LrclibClient,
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
        try {
            val exact = lrclibClient.getExact(track.title, track.artist, targetDuration)
            if (exact != null && LyricsParser.isRecordAcceptable(track, exact, targetDuration)) {
                val parsed = exact.syncedLyrics?.let { LyricsParser.parseLrc(it, track, targetDuration) }
                    ?: exact.plainLyrics?.let { LyricsParser.parsePlain(it, track, targetDuration) }
                if (parsed != null) {
                    saveToCache(cacheKey, parsed, now)
                    return parsed
                }
            }

            val candidates = lrclibClient.search(track.title, track.artist)
            val bestSynced = candidates
                .filter { !it.syncedLyrics.isNullOrBlank() && LyricsParser.isRecordAcceptable(track, it, targetDuration) }
                .minByOrNull { record ->
                    val rDur = record.duration?.toInt() ?: targetDuration
                    kotlin.math.abs(rDur - targetDuration)
                }

            val parsedBest = bestSynced?.syncedLyrics?.let { LyricsParser.parseLrc(it, track, targetDuration) }
                ?: candidates
                    .firstOrNull { !it.plainLyrics.isNullOrBlank() && LyricsParser.isRecordAcceptable(track, it, targetDuration) }
                    ?.plainLyrics
                    ?.let { LyricsParser.parsePlain(it, track, targetDuration) }

            if (parsedBest != null) {
                saveToCache(cacheKey, parsedBest, now)
            }
            return parsedBest
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            return null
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
