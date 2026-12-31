package com.sounway.app

import com.sounway.app.core.LanguageBucket
import com.sounway.app.core.Track
import com.sounway.app.data.remote.LrclibRecord
import com.sounway.app.domain.lyrics.LyricsParser
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class LyricsParserTest {

    private val indoTrack = Track(
        id = "l1",
        title = "Satu Bulan",
        artist = "Bernadya",
        durationSec = 200,
        languageBucket = LanguageBucket.INDO,
    )

    @Test
    fun parsesFractionalMillisecondsAccurately() {
        assertEquals(500L, LyricsParser.parseFractionToMs("5"))
        assertEquals(50L, LyricsParser.parseFractionToMs("05"))
        assertEquals(123L, LyricsParser.parseFractionToMs("123"))
        assertEquals(0L, LyricsParser.parseFractionToMs(""))
    }

    @Test
    fun expandsMultiTimestampLinesAndAppliesOffsetClamped() {
        val raw = """
            [ar:Bernadya]
            [ti:Satu Bulan]
            [offset:500]
            [00:00.20]Awal lagu
            [00:10.50][01:02.05]Baris ulang
        """.trimIndent()

        val doc = LyricsParser.parseLrc(raw, indoTrack, durationSec = 200)
        assertNotNull(doc)
        assertEquals(3, doc!!.lines.size)
        assertEquals(0L, doc.lines[0].startMs)
        assertEquals(10_000L, doc.lines[1].startMs)
        assertEquals(61_550L, doc.lines[2].startMs)
        assertEquals("Baris ulang", doc.lines[1].text)
        assertEquals("Baris ulang", doc.lines[2].text)
    }

    @Test
    fun rejectsCorruptedJsonTuplesAndUnexpectedForeignScripts() {
        assertNull(LyricsParser.parseLrc("""[00:10.00]{"word":"halo"}""", indoTrack))
        assertNull(LyricsParser.parseLrc("[00:10.00]100,200,300 baris", indoTrack))
        assertNull(LyricsParser.parseLrc("[00:10.00]こんにちは世界", indoTrack))
    }

    @Test
    fun enforcesSixSecondDurationCap() {
        val good = LrclibRecord(trackName = "Satu Bulan", artistName = "Bernadya", duration = 205.0, syncedLyrics = "[00:01.00]Tes")
        val bad = LrclibRecord(trackName = "Satu Bulan", artistName = "Bernadya", duration = 208.0, syncedLyrics = "[00:01.00]Tes")
        assertTrue(LyricsParser.isRecordAcceptable(indoTrack, good, 200))
        assertFalse(LyricsParser.isRecordAcceptable(indoTrack, bad, 200))
    }

    @Test
    fun buildsSyllableWeightedWordsAndCapsInstrumentalGaps() {
        val raw = """
            [00:10.00]Aku dan kamu berjalan pulang
            [00:30.00]Setelah jeda panjang
        """.trimIndent()
        val doc = LyricsParser.parseLrc(raw, indoTrack, durationSec = 200)!!
        val firstLine = doc.lines[0]
        assertTrue(firstLine.endMs - firstLine.startMs <= LyricsParser.INSTRUMENTAL_GAP_CAP_MS)
        assertEquals(5, firstLine.words.size)

        val shortFuncDur = firstLine.words[1].endMs - firstLine.words[1].startMs
        val finalWordDur = firstLine.words[4].endMs - firstLine.words[4].startMs
        assertTrue(finalWordDur > shortFuncDur)
    }
}
