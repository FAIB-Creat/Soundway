package com.sounway.app

import com.sounway.app.core.LanguageBucket
import com.sounway.app.core.OriginHint
import com.sounway.app.core.SubRegion
import com.sounway.app.core.Track
import com.sounway.app.domain.queue.SmartQueueEngine
import com.sounway.app.domain.queue.TrackDnaClassifier
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class SmartQueueAndDnaTest {

    @Test
    fun englishTitledIndoArtistsRemainLockedToIndo() {
        val hindia = TrackDnaClassifier.classify(Track("1", "everything u are", "Hindia"))
        val pamungkas = TrackDnaClassifier.classify(Track("2", "To the Bone", "Pamungkas"))
        val realityClub = TrackDnaClassifier.classify(Track("3", "Alexandra", "Reality Club"))
        val ardhito = TrackDnaClassifier.classify(Track("4", "Already Over", "Ardhito Pramono"))

        assertEquals(LanguageBucket.INDO, hindia.languageBucket)
        assertEquals(LanguageBucket.INDO, pamungkas.languageBucket)
        assertEquals(LanguageBucket.INDO, realityClub.languageBucket)
        assertEquals(LanguageBucket.INDO, ardhito.languageBucket)
    }

    @Test
    fun classifiesDaerahSubRegionsDjJapanKoreaAndQuarantinesUnknown() {
        val jawa = TrackDnaClassifier.classify(Track("j1", "Kartonyono Medot Janji", "Denny Caknan"))
        assertEquals(LanguageBucket.DAERAH, jawa.languageBucket)
        assertEquals(SubRegion.JAWA, jawa.subRegion)

        val sunda = TrackDnaClassifier.classify(Track("s1", "Runtah", "Doel Sumbang"))
        assertEquals(LanguageBucket.DAERAH, sunda.languageBucket)
        assertEquals(SubRegion.SUNDA, sunda.subRegion)

        val dj = TrackDnaClassifier.classify(Track("d1", "DJ Satu Bulan Jedag Jedug", "DJ Viral"))
        assertEquals(LanguageBucket.DJ_EDM_JJ, dj.languageBucket)
        assertEquals(OriginHint.INDO, dj.originHint)

        val jp = TrackDnaClassifier.classify(Track("jp1", "夜に駆ける", "YOASOBI"))
        assertEquals(LanguageBucket.JAPAN, jp.languageBucket)

        val kr = TrackDnaClassifier.classify(Track("kr1", "Supernova", "aespa"))
        assertEquals(LanguageBucket.KOREA, kr.languageBucket)

        val unknown = TrackDnaClassifier.classify(Track("u1", "Xyzzy 1234", "Unknownzz"))
        assertEquals(LanguageBucket.UNKNOWN, unknown.languageBucket)
        assertTrue(unknown.bucketConfidence < SmartQueueEngine.MIN_BUCKET_CONFIDENCE)
    }

    @Test
    fun enforcesZeroRepeatsFourArtistGapAndBucketLock() {
        val engine = SmartQueueEngine()
        val anchor = TrackDnaClassifier.classify(Track("a0", "Satu Bulan", "Bernadya"))
        engine.onManualTrackPlay(anchor, emptyList())

        val candidates = listOf(
            TrackDnaClassifier.classify(Track("c1", "Untungnya", "Bernadya")),
            TrackDnaClassifier.classify(Track("c2", "Gala Bunga Matahari", "Sal Priadi")),
            TrackDnaClassifier.classify(Track("c3", "Lantas", "Juicy Luicy")),
            TrackDnaClassifier.classify(Track("c4", "Hati-Hati di Jalan", "Tulus")),
            TrackDnaClassifier.classify(Track("c5", "Nina", ".Feast")),
            TrackDnaClassifier.classify(Track("c6", "Evaluasi", "Hindia")),
            TrackDnaClassifier.classify(Track("w1", "Birds of a Feather", "Billie Eilish")),
            TrackDnaClassifier.classify(Track("u1", "Random Track", "Nobodyy")),
            TrackDnaClassifier.classify(Track("dup", "Satu Bulan", "Bernadya")),
        )

        val queue = engine.rankAndAddToQueue(anchor, candidates, emptyList(), desiredUpcoming = 10)
        assertTrue(queue.none { it.languageBucket == LanguageBucket.WESTERN })
        assertTrue(queue.none { it.languageBucket == LanguageBucket.UNKNOWN })
        assertTrue(queue.none { it.canonicalKey == anchor.canonicalKey })
        assertEquals(queue.size, queue.distinctBy { it.canonicalKey }.size)

        val artists = queue.map { it.artist }
        assertEquals(artists.size, artists.distinct().size)
    }

    @Test
    fun manualPivotFlushesQueueButPreservesPlayedKeysAndSkipStreakStaysInBucket() {
        val engine = SmartQueueEngine()
        val indoAnchor = TrackDnaClassifier.classify(Track("i1", "Satu Bulan", "Bernadya"))
        val indoNext = TrackDnaClassifier.classify(Track("i2", "Lantas", "Juicy Luicy"))
        engine.onManualTrackPlay(indoAnchor, emptyList())
        val initialQueue = listOf(indoNext)

        val westernAnchor = TrackDnaClassifier.classify(Track("w1", "Die With A Smile", "Lady Gaga & Bruno Mars"))
        val afterPivot = engine.onManualTrackPlay(westernAnchor, initialQueue)

        assertTrue(afterPivot.isEmpty())
        assertEquals(LanguageBucket.WESTERN, engine.getActiveBucket())
        assertTrue(indoAnchor.canonicalKey in engine.getPlayedKeysSnapshot())

        val pivot1 = engine.onTrackSkippedQuickly(TrackDnaClassifier.classify(Track("w2", "Track A", "Taylor Swift")))
        val pivot2 = engine.onTrackSkippedQuickly(TrackDnaClassifier.classify(Track("w3", "Track B", "Drake")))
        val pivot3 = engine.onTrackSkippedQuickly(TrackDnaClassifier.classify(Track("w4", "Track C", "SZA")))
        assertEquals(false, pivot1)
        assertEquals(false, pivot2)
        assertEquals(true, pivot3)
        assertEquals(LanguageBucket.WESTERN, engine.getActiveBucket())
    }

    @Test
    fun enforcesSkipAiAndExplicitModeContentFilters() {
        val engine = SmartQueueEngine()
        val anchor = TrackDnaClassifier.classify(Track("a0", "Satu Bulan", "Bernadya"))
        engine.onManualTrackPlay(anchor, emptyList())

        val cleanTrack = TrackDnaClassifier.classify(Track("c1", "Lantas", "Juicy Luicy", isExplicit = false))
        val explicitTrack = TrackDnaClassifier.classify(Track("c2", "Tak Segampang Itu", "Anggi Marito", isExplicit = true))
        val aiTrack = TrackDnaClassifier.classify(Track("c3", "Rindu Malam Hujan (AI Version)", "Suno AI", isExplicit = false))
        val candidates = listOf(cleanTrack, explicitTrack, aiTrack)

        engine.updateContentFilters(skipAi = true, explicit = com.sounway.app.core.ExplicitMode.SFW_ONLY)
        val sfwNoAi = engine.rankAndAddToQueue(anchor, candidates, emptyList(), desiredUpcoming = 10)
        assertEquals(listOf("c1"), sfwNoAi.map { it.id })

        engine.updateContentFilters(skipAi = true, explicit = com.sounway.app.core.ExplicitMode.EXPLICIT_ONLY)
        val explicitOnly = engine.rankAndAddToQueue(anchor, candidates, emptyList(), desiredUpcoming = 10)
        assertEquals(listOf("c2"), explicitOnly.map { it.id })

        engine.updateContentFilters(skipAi = false, explicit = com.sounway.app.core.ExplicitMode.ALL)
        val allAllowed = engine.rankAndAddToQueue(anchor, candidates, emptyList(), desiredUpcoming = 10)
        assertEquals(3, allAllowed.size)
    }
}
