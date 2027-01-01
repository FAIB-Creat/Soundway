package com.sounway.app.extensions

import com.sounway.app.core.Track

data class ScrobbleEvent(
    val track: Track,
    val startedAtEpochSec: Long,
    val listenedMs: Long,
)

data class SyncPlaybackState(
    val trackId: String,
    val positionMs: Long,
    val isPlaying: Boolean,
    val updatedAtEpochMs: Long,
)

data class RecognitionMatch(
    val title: String,
    val artist: String,
    val confidence: Float,
)

interface ScrobblerPlugin {
    val id: String
    val displayName: String
    suspend fun onNowPlaying(track: Track): Result<Unit>
    suspend fun onScrobble(event: ScrobbleEvent): Result<Unit>
}

interface SyncSessionPlugin {
    val id: String
    val displayName: String
    suspend fun publishState(sessionId: String, state: SyncPlaybackState): Result<Unit>
    suspend fun leaveSession(sessionId: String): Result<Unit>
}

interface RecognitionPlugin {
    val id: String
    val displayName: String
    suspend fun identify(pcmSample: ByteArray, sampleRateHz: Int): Result<RecognitionMatch?>
}
