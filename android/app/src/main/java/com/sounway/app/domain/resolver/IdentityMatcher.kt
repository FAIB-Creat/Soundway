package com.sounway.app.domain.resolver

import com.sounway.app.core.FormatMode
import com.sounway.app.core.TextNormalizer
import com.sounway.app.core.Track
import java.net.URI
import java.net.URLDecoder
import java.nio.charset.StandardCharsets
import java.util.Locale

data class MatchResult(
    val accepted: Boolean,
    val score: Int,
    val reason: String,
)

object IdentityMatcher {

    const val DEFAULT_MAX_DURATION_DIFF_SEC = 18
    const val OFFICIAL_MV_MAX_DURATION_DIFF_SEC = 28
    const val MIN_FULL_TRACK_DURATION_SEC = 60
    const val MIN_GOOGLEVIDEO_TTL_SEC = 90L

    private val BLOCKED_FORMAT_PATTERNS = listOf(
        FormatMode.DJ_REMIX to Regex("""\b(?:dj|jedag\s*jedug|breakbeat|funkot|remix|rmx|mashup|bootleg|club\s*mix)\b"""),
        FormatMode.SPED_UP to Regex("""\b(?:sped\s*up|speed\s*up|nightcore)\b"""),
        FormatMode.SLOWED to Regex("""\b(?:slowed|reverb|slow\s*version)\b"""),
        FormatMode.LIVE to Regex("""\b(?:live\s*(?:at|from|in|session|concert|performance|version)?|fancam|tiny\s*desk|konser)\b"""),
        FormatMode.ACOUSTIC to Regex("""\b(?:acoustic|akustik|unplugged)\b"""),
        FormatMode.COVER to Regex("""\b(?:cover|karaoke|minus\s*one|instrumental|tribute|lullaby|piano\s*version|guitar\s*version)\b"""),
        FormatMode.KOPLO to Regex("""\b(?:koplo|dangdut\s*koplo)\b"""),
    )

    private val ALWAYS_BLOCKED_REGEX = Regex(
        """\b(?:karaoke|minus\s*one|tribute|lullaby|1\s*hour|1\s*jam|full\s*album|mixtape|reaction|tutorial|teaser|snippet|preview|ringtone|8d\s*audio)\b|no\s*guide\s*melody""",
        RegexOption.IGNORE_CASE,
    )

    private val OFFICIAL_MV_HINT = Regex(
        """\b(?:official\s*(?:music\s*)?video|music\s*video|\bmv\b|m/v|video\s*klip)\b""",
        RegexOption.IGNORE_CASE,
    )

    fun evaluate(
        expected: Track,
        candidateTitle: String,
        candidateArtist: String,
        candidateDurationSec: Int,
        streamUrl: String = "",
    ): MatchResult {
        if (candidateTitle.isBlank()) {
            return MatchResult(false, -1, "empty_title")
        }

        if (streamUrl.isNotBlank() && isPreviewOrBlockedStreamUrl(streamUrl)) {
            return MatchResult(false, -1, "preview_url")
        }

        if (candidateDurationSec in 1 until MIN_FULL_TRACK_DURATION_SEC) {
            return MatchResult(false, -1, "duration_preview")
        }

        val expectedTitleLower = expected.title.lowercase(Locale.ROOT)
        val expectedArtistLower = expected.artist.lowercase(Locale.ROOT)
        val expectedCombined = "$expectedTitleLower $expectedArtistLower"
        val candidateCombined = "$candidateTitle $candidateArtist".lowercase(Locale.ROOT)

        if (ALWAYS_BLOCKED_REGEX.containsMatchIn(candidateCombined) &&
            !ALWAYS_BLOCKED_REGEX.containsMatchIn(expectedCombined)
        ) {
            return MatchResult(false, -1, "always_blocked_spam")
        }

        val expectedFormat = if (expected.formatMode != FormatMode.STUDIO) {
            expected.formatMode
        } else {
            TextNormalizer.detectFormatMode(expected.title, expected.artist)
        }

        for ((blockedFormat, pattern) in BLOCKED_FORMAT_PATTERNS) {
            val expectedHas = expectedFormat == blockedFormat || pattern.containsMatchIn(expectedCombined)
            if (!expectedHas && pattern.containsMatchIn(candidateCombined)) {
                return MatchResult(false, -1, "format_mismatch_${blockedFormat.name.lowercase(Locale.ROOT)}")
            }
        }

        if (expected.durationSec >= MIN_FULL_TRACK_DURATION_SEC && candidateDurationSec >= MIN_FULL_TRACK_DURATION_SEC) {
            val diff = kotlin.math.abs(candidateDurationSec - expected.durationSec)
            val isOfficialMv = OFFICIAL_MV_HINT.containsMatchIn(candidateTitle)
            val maxAllowed = if (isOfficialMv) OFFICIAL_MV_MAX_DURATION_DIFF_SEC else DEFAULT_MAX_DURATION_DIFF_SEC
            if (diff > maxAllowed) {
                return MatchResult(false, -1, "duration_mismatch_$diff")
            }
        }

        val expCoreTitle = TextNormalizer.extractCoreTitle(expected.title)
        val candCoreTitle = TextNormalizer.extractCoreTitle(candidateTitle)

        val expTitleNorm = TextNormalizer.normalizeKey(expCoreTitle)
        val candTitleNorm = TextNormalizer.normalizeKey(candCoreTitle)
        val candFullNorm = TextNormalizer.normalizeKey(candidateTitle)

        val titleScore = scoreTitleMatch(expTitleNorm, candTitleNorm, candFullNorm)
        if (titleScore <= 0) {
            return MatchResult(false, -1, "title_mismatch")
        }

        val (expPrimary, expFeatured) = TextNormalizer.splitArtists(expected.artist, expected.title)
        val expArtists = (listOf(expPrimary) + expFeatured)
            .map { TextNormalizer.normalizeKey(it) }
            .filter { it.isNotBlank() }
            .distinct()

        val (candPrimary, candFeatured) = TextNormalizer.splitArtists(candidateArtist, candidateTitle)
        val candArtists = (listOf(candPrimary) + candFeatured)
            .map { TextNormalizer.normalizeKey(it) }
            .filter { it.isNotBlank() }
            .distinct()

        val candArtistHaystack = TextNormalizer.normalizeKey("$candidateArtist $candidateTitle")

        val artistScore = scoreArtistMatch(expArtists, candArtists, candArtistHaystack)
        if (artistScore <= 0) {
            return MatchResult(false, -1, "artist_mismatch")
        }

        val durPenalty = if (expected.durationSec >= MIN_FULL_TRACK_DURATION_SEC && candidateDurationSec >= MIN_FULL_TRACK_DURATION_SEC) {
            kotlin.math.abs(candidateDurationSec - expected.durationSec) * 2
        } else {
            0
        }

        val officialBonus = when {
            candidateArtist.contains("- Topic", ignoreCase = true) -> 18
            Regex("""\bofficial\s*audio\b""", RegexOption.IGNORE_CASE).containsMatchIn(candidateTitle) -> 14
            else -> 0
        }

        val finalScore = titleScore + artistScore + officialBonus - durPenalty
        return MatchResult(
            accepted = finalScore >= 60,
            score = finalScore,
            reason = if (finalScore >= 60) "ok" else "low_score",
        )
    }

    private fun scoreTitleMatch(
        expNorm: String,
        candCoreNorm: String,
        candFullNorm: String,
    ): Int {
        if (expNorm.isBlank() || candCoreNorm.isBlank()) return 0
        val expCompact = expNorm.replace(" ", "")
        val candCompact = candCoreNorm.replace(" ", "")
        val candFullCompact = candFullNorm.replace(" ", "")

        if (expCompact == candCompact) return 60
        if (candCoreNorm.contains(expNorm) && expNorm.length >= 3) {
            val ratio = expCompact.length.toFloat() / candCompact.length.coerceAtLeast(1)
            return if (ratio >= 0.45f) 52 else 42
        }
        if (candFullCompact.contains(expCompact) && expCompact.length >= 4) {
            val ratio = expCompact.length.toFloat() / candFullCompact.length.coerceAtLeast(1)
            return if (ratio >= 0.35f) 44 else 36
        }

        val expTokens = expNorm.split(" ").filter { it.isNotBlank() }.toSet()
        val candTokens = candFullNorm.split(" ").filter { it.isNotBlank() }.toSet()
        if (expTokens.isEmpty() || candTokens.isEmpty()) return 0
        val overlap = expTokens.count { it in candTokens }
        val recall = overlap.toFloat() / expTokens.size
        return when {
            recall >= 0.99f -> 46
            recall >= 0.75f && expTokens.size >= 3 -> 34
            else -> 0
        }
    }

    private fun scoreArtistMatch(
        expArtists: List<String>,
        candArtists: List<String>,
        candHaystack: String,
    ): Int {
        if (expArtists.isEmpty()) return 0
        val haystackCompact = candHaystack.replace(" ", "")
        val matchedCount = expArtists.count { exp ->
            val expCompact = exp.replace(" ", "")
            candArtists.any { cand ->
                val candCompact = cand.replace(" ", "")
                cand == exp ||
                    candCompact == expCompact ||
                    (expCompact.length >= 4 && (candCompact.contains(expCompact) || expCompact.contains(candCompact)))
            } || (expCompact.length >= 3 && haystackCompact.contains(expCompact))
        }
        if (matchedCount == 0) return 0
        val primary = expArtists.first()
        val primaryMatched = candArtists.any { cand ->
            cand == primary ||
                cand.replace(" ", "") == primary.replace(" ", "") ||
                (primary.length >= 4 && cand.contains(primary))
        } || (primary.replace(" ", "").length >= 3 && haystackCompact.contains(primary.replace(" ", "")))

        return when {
            matchedCount == expArtists.size && expArtists.size >= 2 -> 50
            primaryMatched -> 40 + (matchedCount - 1).coerceAtLeast(0) * 8
            matchedCount >= 1 -> 28
            else -> 0
        }
    }

    fun isPreviewOrBlockedStreamUrl(rawUrl: String): Boolean {
        val lower = rawUrl.lowercase(Locale.ROOT)
        return lower.contains(".m3u8") ||
            lower.contains("audio-ssl.itunes.apple.com") ||
            lower.contains("itunes.apple.com/preview") ||
            lower.contains("dzcdn.net") ||
            lower.contains("cdnt-preview") ||
            lower.contains("cdns-preview") ||
            lower.contains("preview-media.sndcdn.com") ||
            lower.contains("cf-preview-media.sndcdn.com") ||
            lower.contains("/preview") ||
            lower.contains("/snip")
    }

    fun isSignedGoogleVideoUrlValid(
        rawUrl: String,
        nowEpochSec: Long = System.currentTimeMillis() / 1000L,
        minRemainingSec: Long = MIN_GOOGLEVIDEO_TTL_SEC,
    ): Boolean {
        val lower = rawUrl.lowercase(Locale.ROOT)
        if (!lower.contains("googlevideo.com")) return true
        val expire = extractQueryParam(rawUrl, "expire")?.toLongOrNull() ?: return true
        return expire > (nowEpochSec + minRemainingSec)
    }

    private fun extractQueryParam(url: String, param: String): String? = runCatching {
        val query = URI(url).rawQuery ?: return@runCatching null
        query.split("&")
            .firstOrNull { it.startsWith("$param=") }
            ?.substringAfter("=")
            ?.let { URLDecoder.decode(it, StandardCharsets.UTF_8.name()) }
    }.getOrNull()
}
