package com.sounway.app

import androidx.compose.ui.graphics.Color
import com.sounway.app.core.PlaybackStatus
import com.sounway.app.core.PlaybackUiState
import com.sounway.app.core.SoundwayError
import com.sounway.app.core.SoundwayErrorCode
import com.sounway.app.core.Track
import com.sounway.app.ui.components.PlaybackUiTruth
import com.sounway.app.ui.components.PrimaryActionKind
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Test

class PlaybackUiTruthTableTest {

    private val sampleTrack = Track(
        id = "p1",
        title = "Satu Bulan",
        artist = "Bernadya",
        durationSec = 200,
    )

    @Test
    fun mapsAllPlaybackStatusesToAccurateLabelsAndPrimaryActions() {
        assertEquals("Menyiapkan", PlaybackUiTruth.statusPillLabel(PlaybackStatus.LOADING))
        assertEquals("Menyiapkan", PlaybackUiTruth.statusPillLabel(PlaybackStatus.BUFFERING))
        assertEquals("Diputar", PlaybackUiTruth.statusPillLabel(PlaybackStatus.PLAYING))
        assertEquals("Dijeda", PlaybackUiTruth.statusPillLabel(PlaybackStatus.PAUSED))
        assertEquals("Gagal", PlaybackUiTruth.statusPillLabel(PlaybackStatus.ERROR))
        assertEquals("Siap", PlaybackUiTruth.statusPillLabel(PlaybackStatus.IDLE))

        assertEquals(PrimaryActionKind.LOADING, PlaybackUiTruth.primaryActionFor(PlaybackStatus.LOADING))
        assertEquals(PrimaryActionKind.LOADING, PlaybackUiTruth.primaryActionFor(PlaybackStatus.BUFFERING))
        assertEquals(PrimaryActionKind.RETRY, PlaybackUiTruth.primaryActionFor(PlaybackStatus.ERROR))
        assertEquals(PrimaryActionKind.PAUSE, PlaybackUiTruth.primaryActionFor(PlaybackStatus.PLAYING))
        assertEquals(PrimaryActionKind.PLAY, PlaybackUiTruth.primaryActionFor(PlaybackStatus.PAUSED))
        assertEquals(PrimaryActionKind.PLAY, PlaybackUiTruth.primaryActionFor(PlaybackStatus.IDLE))
    }

    @Test
    fun buildsAccurateMiniPlayerSubtitleAcrossStates() {
        val emptyState = PlaybackUiState(status = PlaybackStatus.IDLE, currentTrack = null)
        assertEquals("", PlaybackUiTruth.miniPlayerSubtitle(emptyState))

        val loading = PlaybackUiState(status = PlaybackStatus.LOADING, currentTrack = sampleTrack)
        assertEquals("Menyiapkan audio...", PlaybackUiTruth.miniPlayerSubtitle(loading))

        val buffering = PlaybackUiState(status = PlaybackStatus.BUFFERING, currentTrack = sampleTrack)
        assertEquals("Menyiapkan audio...", PlaybackUiTruth.miniPlayerSubtitle(buffering))

        val errorWithMsg = PlaybackUiState(
            status = PlaybackStatus.ERROR,
            currentTrack = sampleTrack,
            error = SoundwayError(SoundwayErrorCode.NETWORK_TIMEOUT, "Koneksi habis waktu"),
        )
        assertEquals("Koneksi habis waktu", PlaybackUiTruth.miniPlayerSubtitle(errorWithMsg))

        val errorNoMsg = PlaybackUiState(status = PlaybackStatus.ERROR, currentTrack = sampleTrack, error = null)
        assertEquals("Gagal memuat audio", PlaybackUiTruth.miniPlayerSubtitle(errorNoMsg))

        val playingWithLyric = PlaybackUiState(
            status = PlaybackStatus.PLAYING,
            currentTrack = sampleTrack,
            activeLyricLineText = "Belum ada yang menggantikan",
        )
        assertEquals("Belum ada yang menggantikan", PlaybackUiTruth.miniPlayerSubtitle(playingWithLyric))

        val playingNoLyric = PlaybackUiState(status = PlaybackStatus.PLAYING, currentTrack = sampleTrack)
        assertEquals("Bernadya", PlaybackUiTruth.miniPlayerSubtitle(playingNoLyric))
    }

    @Test
    fun producesDeterministicNonBlackArtworkWashColors() {
        val c1 = PlaybackUiTruth.artworkWashColor("satu_bulan_bernadya")
        val c2 = PlaybackUiTruth.artworkWashColor("satu_bulan_bernadya")
        val blank = PlaybackUiTruth.artworkWashColor("")
        assertEquals(c1, c2)
        assertNotEquals(Color.Black, c1)
        assertNotEquals(Color.Black, blank)
    }
}
