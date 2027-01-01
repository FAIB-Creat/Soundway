package com.sounway.app.domain.queue

import com.sounway.app.core.ExplicitMode
import com.sounway.app.core.LanguageBucket
import com.sounway.app.core.SubRegion
import com.sounway.app.core.TasteProfile
import com.sounway.app.core.TextNormalizer
import com.sounway.app.core.Track
import kotlin.math.abs

class SmartQueueEngine(
    initialPlayedKeys: Set<String> = emptySet(),
) {
    private val sessionPlayedKeys = linkedSetOf<String>().apply { addAll(initialPlayedKeys) }
    private val recentArtistKeys = ArrayDeque<String>()
    private val usedSeedIds = linkedSetOf<String>()
    private val discoveryReservePool = mutableListOf<Track>()

    private var activeBucket: LanguageBucket = LanguageBucket.UNKNOWN
    private var activeSubRegion: SubRegion? = null
    private var skipStreak: Int = 0
    private var preferredSubGenrePivot: Boolean = false
    private var tasteProfile: TasteProfile = TasteProfile()
    private var learnedArtistBuckets: Map<String, LanguageBucket> = emptyMap()
    private var skipAiContent: Boolean = false
    private var explicitMode: ExplicitMode = ExplicitMode.ALL

    fun updateTasteProfile(profile: TasteProfile) {
        tasteProfile = profile
    }

    fun updateLearnedBuckets(learned: Map<String, LanguageBucket>) {
        learnedArtistBuckets = learned
    }

    fun updateContentFilters(skipAi: Boolean, explicit: ExplicitMode) {
        skipAiContent = skipAi
        explicitMode = explicit
    }

    fun seedPlayedKeys(keys: Set<String>) {
        sessionPlayedKeys.addAll(keys)
    }

    fun getPlayedKeysSnapshot(): Set<String> = sessionPlayedKeys.toSet()
    fun getActiveBucket(): LanguageBucket = activeBucket
    fun getSkipStreak(): Int = skipStreak
    fun getReservePoolSize(): Int = discoveryReservePool.size
    fun needsRefill(upcomingQueueSize: Int): Boolean = upcomingQueueSize <= REFILL_THRESHOLD

    fun onManualTrackPlay(track: Track, currentQueue: List<Track>): List<Track> {
        val classified = classifyIfNeeded(track)
        val newBucket = classified.languageBucket
        val bucketChanged = activeBucket != LanguageBucket.UNKNOWN &&
            newBucket != LanguageBucket.UNKNOWN &&
            newBucket != activeBucket

        recordPlayed(classified)
        skipStreak = 0
        preferredSubGenrePivot = false

        if (bucketChanged) {
            usedSeedIds.clear()
            discoveryReservePool.clear()
            activeBucket = newBucket
            activeSubRegion = classified.subRegion
            return emptyList()
        }

        if (activeBucket == LanguageBucket.UNKNOWN && newBucket != LanguageBucket.UNKNOWN) {
            activeBucket = newBucket
            activeSubRegion = classified.subRegion
        }
        return currentQueue.filterNot { it.canonicalKey in sessionPlayedKeys }
    }

    fun onTrackSkippedQuickly(skippedTrack: Track): Boolean {
        val artistKey = artistKeyOf(skippedTrack)
        val penalties = tasteProfile.artistSkipPenalty.toMutableMap()
        penalties[artistKey] = ((penalties[artistKey] ?: 0f) + 1.5f).coerceAtMost(12f)
        tasteProfile = tasteProfile.copy(artistSkipPenalty = penalties)
        skipStreak++
        if (skipStreak >= SKIP_STREAK_PIVOT_THRESHOLD) {
            preferredSubGenrePivot = true
            return true
        }
        return false
    }

    fun onTrackCompleted(track: Track) {
        skipStreak = 0
        val artistKey = artistKeyOf(track)
        val affinity = tasteProfile.artistAffinity.toMutableMap()
        affinity[artistKey] = ((affinity[artistKey] ?: 0f) + 1.2f).coerceAtMost(15f)
        val bucketKey = track.languageBucket.name
        val bAffinity = tasteProfile.bucketAffinity.toMutableMap()
        bAffinity[bucketKey] = ((bAffinity[bucketKey] ?: 0f) + 0.8f).coerceAtMost(15f)
        tasteProfile = tasteProfile.copy(
            artistAffinity = affinity,
            bucketAffinity = bAffinity,
            lastUpdatedMs = System.currentTimeMillis(),
        )
    }

    fun recordPlayed(track: Track) {
        sessionPlayedKeys.add(track.canonicalKey)
        val artistKey = artistKeyOf(track)
        if (artistKey.isNotBlank()) {
            recentArtistKeys.addLast(artistKey)
            while (recentArtistKeys.size > MAX_RECENT_ARTIST_MEMORY) {
                recentArtistKeys.removeFirst()
            }
        }
        usedSeedIds.add(track.id)
    }

    fun isSeedUsed(seedId: String): Boolean = seedId in usedSeedIds

    fun markSeedUsed(seedId: String) {
        usedSeedIds.add(seedId)
    }

    fun filterEligibleCandidates(
        anchor: Track,
        rawCandidates: List<Track>,
    ): List<Track> {
        val classifiedAnchor = classifyIfNeeded(anchor)
        val targetBucket = if (activeBucket != LanguageBucket.UNKNOWN) activeBucket else classifiedAnchor.languageBucket
        if (targetBucket == LanguageBucket.UNKNOWN || classifiedAnchor.bucketConfidence < MIN_BUCKET_CONFIDENCE) {
            return emptyList()
        }

        val strict = rawCandidates
            .map { classifyIfNeeded(it) }
            .filter { cand ->
                cand.canonicalKey !in sessionPlayedKeys &&
                    cand.bucketConfidence >= MIN_BUCKET_CONFIDENCE &&
                    cand.languageBucket == targetBucket &&
                    TrackDnaClassifier.passesContentFilters(cand, skipAiContent, explicitMode) &&
                    !isArtistInGap(cand)
            }

        if (targetBucket == LanguageBucket.DAERAH && classifiedAnchor.subRegion != null) {
            val targetSubRegion = activeSubRegion ?: classifiedAnchor.subRegion
            val sameSubRegion = strict.filter { it.subRegion == targetSubRegion }
            if (sameSubRegion.size >= MIN_DAERAH_SUBREGION_COUNT) {
                return sameSubRegion
            }
            return strict
        }

        if (targetBucket == LanguageBucket.DJ_EDM_JJ && classifiedAnchor.originHint != null) {
            val sameOrigin = strict.filter { it.originHint == null || it.originHint == classifiedAnchor.originHint }
            if (sameOrigin.isNotEmpty()) return sameOrigin
        }

        return strict
    }

    fun scoreCandidate(anchor: Track, candidate: Track, nowMs: Long = System.currentTimeMillis()): Float {
        var score = 40f

        val ageDays = ((nowMs - tasteProfile.lastUpdatedMs).coerceAtLeast(0L)) / (1000f * 60f * 60f * 24f)
        val decay = (1f - (ageDays / 14f)).coerceIn(0.15f, 1.0f)

        val artistKey = artistKeyOf(candidate)
        val artistAffinity = (tasteProfile.artistAffinity[artistKey] ?: 0f) * decay
        score += (artistAffinity * 1.4f).coerceAtMost(14f)

        val skipPenalty = tasteProfile.artistSkipPenalty[artistKey] ?: 0f
        score -= (skipPenalty * 4.5f).coerceAtMost(35f)

        val bucketAffinity = (tasteProfile.bucketAffinity[candidate.languageBucket.name] ?: 0f) * decay
        score += (bucketAffinity * 0.8f).coerceAtMost(8f)

        val energyDiff = abs(anchor.energyLevel - candidate.energyLevel)
        score += (1f - energyDiff.coerceIn(0f, 1f)) * 12f

        if (anchor.formatMode == candidate.formatMode) score += 8f

        if (anchor.releaseYear > 0 && candidate.releaseYear > 0) {
            val yearDiff = abs(anchor.releaseYear - candidate.releaseYear)
            score += (1f - (yearDiff / 20f).coerceIn(0f, 1f)) * 8f
        }

        if (candidate.deezerRank > 0) {
            score += (candidate.deezerRank / 200_000f).coerceIn(0f, 10f)
        }
        score += ((candidate.sourceCount - 1) * 4f).coerceAtMost(10f)
        score += candidate.viralScore.coerceIn(0f, 8f)

        if (preferredSubGenrePivot && candidate.genre.isNotBlank() &&
            !candidate.genre.equals(anchor.genre, ignoreCase = true)
        ) {
            score += 9f
        }

        if (candidate.primaryArtist.equals(anchor.primaryArtist, ignoreCase = true)) {
            score -= 18f
        }

        return score.coerceIn(0f, 100f)
    }

    fun rankAndAddToQueue(
        anchor: Track,
        candidates: List<Track>,
        existingQueue: List<Track>,
        desiredUpcoming: Int = 10,
    ): List<Track> {
        val eligible = filterEligibleCandidates(anchor, candidates)
        val combinedPool = (discoveryReservePool + eligible)
            .distinctBy { it.canonicalKey }
            .filterNot { it.canonicalKey in sessionPlayedKeys }

        val ranked = combinedPool
            .sortedByDescending { scoreCandidate(anchor, it) }

        val queueKeys = existingQueue.map { it.canonicalKey }.toMutableSet()
        val chosen = existingQueue.toMutableList()
        val remainingArtistWindow = recentArtistKeys.toMutableList().apply {
            existingQueue.forEach { add(artistKeyOf(it)) }
        }

        for (cand in ranked) {
            if (chosen.size >= desiredUpcoming) break
            if (cand.canonicalKey in queueKeys) continue
            val candArtist = artistKeyOf(cand)
            val tailWindow = remainingArtistWindow.takeLast(MIN_ARTIST_GAP)
            if (candArtist.isNotBlank() && candArtist in tailWindow) continue
            chosen.add(cand)
            queueKeys.add(cand.canonicalKey)
            remainingArtistWindow.add(candArtist)
        }

        discoveryReservePool.clear()
        val usedNow = queueKeys + sessionPlayedKeys
        discoveryReservePool.addAll(
            ranked.filterNot { it.canonicalKey in usedNow }.take(MAX_RESERVE_POOL_SIZE),
        )
        return chosen
    }

    fun pullNextFromReserve(anchor: Track): Track? {
        val eligible = discoveryReservePool
            .filterNot { it.canonicalKey in sessionPlayedKeys }
            .filter {
                TrackDnaClassifier.passesContentFilters(it, skipAiContent, explicitMode) &&
                    (activeBucket == LanguageBucket.UNKNOWN ||
                        (it.languageBucket == activeBucket && it.bucketConfidence >= MIN_BUCKET_CONFIDENCE))
            }
            .sortedByDescending { scoreCandidate(anchor, it) }

        val picked = eligible.firstOrNull { !isArtistInGap(it) } ?: eligible.firstOrNull()
        if (picked != null) {
            discoveryReservePool.removeAll { it.canonicalKey == picked.canonicalKey }
        }
        return picked
    }

    fun getCurrentTasteProfile(): TasteProfile = tasteProfile

    private fun isArtistInGap(track: Track): Boolean {
        val key = artistKeyOf(track)
        if (key.isBlank()) return false
        return recentArtistKeys.takeLast(MIN_ARTIST_GAP).contains(key)
    }

    private fun classifyIfNeeded(track: Track): Track =
        if (track.languageBucket == LanguageBucket.UNKNOWN || track.bucketConfidence < MIN_BUCKET_CONFIDENCE) {
            TrackDnaClassifier.classify(track, learnedArtistBuckets)
        } else {
            track
        }

    private fun artistKeyOf(track: Track): String {
        val primary = track.primaryArtist.ifBlank {
            TextNormalizer.splitArtists(track.artist, track.title).first
        }
        return TextNormalizer.normalizeKey(primary.ifBlank { track.artist })
    }

    companion object {
        const val MIN_ARTIST_GAP = 4
        const val MAX_RECENT_ARTIST_MEMORY = 16
        const val REFILL_THRESHOLD = 5
        const val MIN_RESERVE_POOL_SIZE = 12
        const val MAX_RESERVE_POOL_SIZE = 24
        const val SKIP_STREAK_PIVOT_THRESHOLD = 3
        const val MIN_DAERAH_SUBREGION_COUNT = 5
        const val MIN_BUCKET_CONFIDENCE = 0.65f
    }
}
