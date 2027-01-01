package com.sounway.app.ui.components

import androidx.compose.ui.graphics.Color
import com.sounway.app.core.PlaybackStatus
import com.sounway.app.core.PlaybackUiState
import kotlin.math.abs

enum class PrimaryActionKind {
    LOADING,
    RETRY,
    PAUSE,
    PLAY,
}

object PlaybackUiTruth {

    fun statusPillLabel(status: PlaybackStatus): String = when (status) {
        PlaybackStatus.LOADING, PlaybackStatus.BUFFERING -> "Menyiapkan"
        PlaybackStatus.PLAYING -> "Diputar"
        PlaybackStatus.PAUSED -> "Dijeda"
        PlaybackStatus.ERROR -> "Gagal"
        PlaybackStatus.IDLE -> "Siap"
    }

    fun primaryActionFor(status: PlaybackStatus): PrimaryActionKind = when (status) {
        PlaybackStatus.LOADING, PlaybackStatus.BUFFERING -> PrimaryActionKind.LOADING
        PlaybackStatus.ERROR -> PrimaryActionKind.RETRY
        PlaybackStatus.PLAYING -> PrimaryActionKind.PAUSE
        PlaybackStatus.PAUSED, PlaybackStatus.IDLE -> PrimaryActionKind.PLAY
    }

    fun miniPlayerSubtitle(playback: PlaybackUiState): String {
        val track = playback.currentTrack ?: return ""
        return when (playback.status) {
            PlaybackStatus.ERROR -> playback.error?.message ?: "Gagal memuat audio"
            PlaybackStatus.LOADING, PlaybackStatus.BUFFERING -> "Menyiapkan audio..."
            else -> playback.activeLyricLineText.ifBlank { track.artist }
        }
    }

    fun artworkWashColor(seedKey: String): Color {
        if (seedKey.isBlank()) return Color(0xFF1A1A24)
        val palette = listOf(
            Color(0xFF282032),
            Color(0xFF1B2630),
            Color(0xFF2C231D),
            Color(0xFF1D2A24),
            Color(0xFF2C1E26),
            Color(0xFF222230),
        )
        return palette[abs(seedKey.hashCode()) % palette.size]
    }
}
