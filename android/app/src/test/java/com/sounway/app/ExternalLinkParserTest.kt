package com.sounway.app

import com.sounway.app.links.ExternalLinkKind
import com.sounway.app.links.ExternalLinkParser
import com.sounway.app.links.ExternalLinkPlatform
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

class ExternalLinkParserTest {

    @Test
    fun parsesSpotifyTrackPlaylistAndIntlLinks() {
        val track = ExternalLinkParser.parse("https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC?si=abc123")
        assertNotNull(track)
        assertEquals(ExternalLinkPlatform.SPOTIFY, track!!.platform)
        assertEquals(ExternalLinkKind.TRACK, track.kind)
        assertEquals("4uLU6hMCjMI75M1A2tKUQC", track.id)

        val playlist = ExternalLinkParser.parse("https://open.spotify.com/intl-id/playlist/37i9dQZF1DXcBWIGoYBM5M")
        assertNotNull(playlist)
        assertEquals(ExternalLinkPlatform.SPOTIFY, playlist!!.platform)
        assertEquals(ExternalLinkKind.PLAYLIST, playlist.kind)
        assertEquals("37i9dQZF1DXcBWIGoYBM5M", playlist.id)
    }

    @Test
    fun parsesAppleMusicSongAlbumItemAndPlaylistLinks() {
        val song = ExternalLinkParser.parse("https://music.apple.com/id/song/satu-bulan/1751234567")
        assertNotNull(song)
        assertEquals(ExternalLinkPlatform.APPLE_MUSIC, song!!.platform)
        assertEquals(ExternalLinkKind.TRACK, song.kind)
        assertEquals("1751234567", song.id)
        assertEquals("satu bulan", song.searchQuery)

        val albumItem = ExternalLinkParser.parse("https://music.apple.com/us/album/sialan-single/1678901234?i=1678901235")
        assertNotNull(albumItem)
        assertEquals(ExternalLinkPlatform.APPLE_MUSIC, albumItem!!.platform)
        assertEquals(ExternalLinkKind.TRACK, albumItem.kind)
        assertEquals("1678901235", albumItem.id)
        assertEquals("sialan single", albumItem.searchQuery)

        val playlist = ExternalLinkParser.parse("https://music.apple.com/id/playlist/top-hits-indonesia/pl.u-12345")
        assertNotNull(playlist)
        assertEquals(ExternalLinkKind.PLAYLIST, playlist!!.kind)
    }

    @Test
    fun parsesYouTubeMusicWatchShortsYoutuBeAndPlaylistLinks() {
        val watch = ExternalLinkParser.parse("https://music.youtube.com/watch?v=dQw4w9WgXcQ&feature=share")
        assertNotNull(watch)
        assertEquals(ExternalLinkPlatform.YOUTUBE_MUSIC, watch!!.platform)
        assertEquals(ExternalLinkKind.TRACK, watch.kind)
        assertEquals("dQw4w9WgXcQ", watch.id)
        assertEquals("dQw4w9WgXcQ", watch.searchQuery)

        val shortUrl = ExternalLinkParser.parse("https://youtu.be/dQw4w9WgXcQ?t=42")
        assertNotNull(shortUrl)
        assertEquals(ExternalLinkKind.TRACK, shortUrl!!.kind)
        assertEquals("dQw4w9WgXcQ", shortUrl.id)

        val shorts = ExternalLinkParser.parse("https://www.youtube.com/shorts/abcDEF12345")
        assertNotNull(shorts)
        assertEquals(ExternalLinkKind.TRACK, shorts!!.kind)
        assertEquals("abcDEF12345", shorts.id)

        val playlist = ExternalLinkParser.parse("https://music.youtube.com/playlist?list=PL1234567890abcdef")
        assertNotNull(playlist)
        assertEquals(ExternalLinkKind.PLAYLIST, playlist!!.kind)
        assertEquals("PL1234567890abcdef", playlist.id)
    }

    @Test
    fun extractsUrlFromSharedTextAndRejectsUnsupportedOrPlainText() {
        val shared = ExternalLinkParser.parse("Dengarkan ini di Spotify https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC.")
        assertNotNull(shared)
        assertEquals("4uLU6hMCjMI75M1A2tKUQC", shared!!.id)

        assertNull(ExternalLinkParser.parse("Bernadya Satu Bulan"))
        assertNull(ExternalLinkParser.parse("https://example.com/music/123"))
        assertNull(ExternalLinkParser.parse(""))
    }
}
