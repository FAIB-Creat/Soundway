package com.sounway.app.domain.lyrics

import com.sounway.app.core.LyricsDocument
import com.sounway.app.core.Track
import com.sounway.app.data.remote.LrclibClient
import kotlin.math.abs

interface LyricsProvider {
    val name: String
    suspend fun fetch(track: Track, audioDurationSec: Int): LyricsDocument?
}

class LrclibLyricsProvider(
    private val lrclibClient: LrclibClient,
) : LyricsProvider {
    override val name: String = "lrclib"

    override suspend fun fetch(track: Track, audioDurationSec: Int): LyricsDocument? {
        val targetDuration = if (audioDurationSec >= 45) audioDurationSec else track.durationSec
        val exact = lrclibClient.getExact(track.title, track.artist, targetDuration)
        if (exact != null && LyricsParser.isRecordAcceptable(track, exact, targetDuration)) {
            val parsed = exact.syncedLyrics?.let { LyricsParser.parseLrc(it, track, targetDuration) }
                ?: exact.plainLyrics?.let { LyricsParser.parsePlain(it, track, targetDuration) }
            if (parsed != null) return parsed
        }

        val candidates = lrclibClient.search(track.title, track.artist)
        val bestSynced = candidates
            .filter { !it.syncedLyrics.isNullOrBlank() && LyricsParser.isRecordAcceptable(track, it, targetDuration) }
            .minByOrNull { record ->
                val rDur = record.duration?.toInt() ?: targetDuration
                abs(rDur - targetDuration)
            }

        return bestSynced?.syncedLyrics?.let { LyricsParser.parseLrc(it, track, targetDuration) }
            ?: candidates
                .firstOrNull { !it.plainLyrics.isNullOrBlank() && LyricsParser.isRecordAcceptable(track, it, targetDuration) }
                ?.plainLyrics
                ?.let { LyricsParser.parsePlain(it, track, targetDuration) }
    }
}
