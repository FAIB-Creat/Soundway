package com.sounway.app

import com.sounway.app.core.FormatMode
import com.sounway.app.core.Track
import com.sounway.app.domain.resolver.IdentityMatcher
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class IdentityMatcherTest {

    @Test
    fun rejectsTitleOnlyDecoyFromWrongArtist() {
        val target = Track(
            id = "t1",
            title = "Satu Bulan",
            artist = "Bernadya",
            durationSec = 200,
        )
        val result = IdentityMatcher.evaluate(
            expected = target,
            candidateTitle = "Satu Bulan",
            candidateArtist = "Penyanyi Tidak Dikenal",
            candidateDurationSec = 200,
        )
        assertFalse(result.accepted)
    }

    @Test
    fun acceptsSwappedCollaborations() {
        val target = Track(
            id = "t2",
            title = "Die With A Smile",
            artist = "Lady Gaga & Bruno Mars",
            durationSec = 252,
        )
        val result = IdentityMatcher.evaluate(
            expected = target,
            candidateTitle = "Die With A Smile (Official Audio)",
            candidateArtist = "Bruno Mars, Lady Gaga",
            candidateDurationSec = 251,
        )
        assertTrue(result.accepted)
    }

    @Test
    fun rejectsFormatMismatchRemixAndKaraokeAndLive() {
        val target = Track(
            id = "t3",
            title = "Sialan",
            artist = "Adrian Khalif & Juicy Luicy",
            durationSec = 241,
            formatMode = FormatMode.STUDIO,
        )
        assertFalse(IdentityMatcher.evaluate(target, "Sialan DJ Remix Jedag Jedug", "DJ Viral", 240).accepted)
        assertFalse(IdentityMatcher.evaluate(target, "Sialan Karaoke Minus One", "Adrian Khalif & Juicy Luicy", 241).accepted)
        assertFalse(IdentityMatcher.evaluate(target, "Sialan (Live at Jakarta)", "Adrian Khalif & Juicy Luicy", 241).accepted)
        assertFalse(IdentityMatcher.evaluate(target, "Sialan (Sped Up)", "Adrian Khalif & Juicy Luicy", 200).accepted)
        assertFalse(IdentityMatcher.evaluate(target, "Sialan (Slowed Reverb)", "Adrian Khalif & Juicy Luicy", 280).accepted)
    }

    @Test
    fun acceptsUnicodeJapaneseAndKoreanTitles() {
        val jp = Track(id = "jp1", title = "アイドル", artist = "YOASOBI", durationSec = 213)
        assertTrue(IdentityMatcher.evaluate(jp, "アイドル (Official Music Video)", "YOASOBI", 215).accepted)

        val kr = Track(id = "kr1", title = "밤양갱", artist = "비비", durationSec = 146)
        assertTrue(IdentityMatcher.evaluate(kr, "밤양갱", "비비 - Topic", 146).accepted)
    }

    @Test
    fun rejectsMismatchedPreAttachedVideoMetadata() {
        val expected = Track(
            id = "t4",
            title = "Nina",
            artist = ".Feast",
            durationSec = 278,
            youtubeVideoId = "wrong123456",
        )
        val result = IdentityMatcher.evaluate(
            expected = expected,
            candidateTitle = "Lagu Random Beda Total",
            candidateArtist = "Random Channel",
            candidateDurationSec = 210,
        )
        assertFalse(result.accepted)
    }

    @Test
    fun validatesDurationGateAndOfficialMvFallback() {
        val target = Track(id = "t5", title = "Monokrom", artist = "Tulus", durationSec = 214)
        assertFalse(IdentityMatcher.evaluate(target, "Monokrom", "Tulus", 250).accepted)
        assertTrue(IdentityMatcher.evaluate(target, "Monokrom (Official Music Video)", "Tulus", 238).accepted)
        assertFalse(IdentityMatcher.evaluate(target, "Monokrom (Official Music Video)", "Tulus", 250).accepted)
    }

    @Test
    fun validatesSignedGoogleVideoExpiry() {
        val now = 1_700_000_000L
        val validUrl = "https://rr3---sn.googlevideo.com/videoplayback?expire=${now + 300}&itag=140"
        val expiringSoonUrl = "https://rr3---sn.googlevideo.com/videoplayback?expire=${now + 30}&itag=140"
        val expiredUrl = "https://rr3---sn.googlevideo.com/videoplayback?expire=${now - 10}&itag=140"

        assertTrue(IdentityMatcher.isSignedGoogleVideoUrlValid(validUrl, nowEpochSec = now))
        assertFalse(IdentityMatcher.isSignedGoogleVideoUrlValid(expiringSoonUrl, nowEpochSec = now))
        assertFalse(IdentityMatcher.isSignedGoogleVideoUrlValid(expiredUrl, nowEpochSec = now))
    }
}
