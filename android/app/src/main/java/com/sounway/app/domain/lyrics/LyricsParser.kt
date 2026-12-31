package com.sounway.app.domain.lyrics

import com.sounway.app.core.LanguageBucket
import com.sounway.app.core.LyricLine
import com.sounway.app.core.LyricWord
import com.sounway.app.core.LyricsDocument
import com.sounway.app.core.TextNormalizer
import com.sounway.app.core.Track
import com.sounway.app.data.remote.LrclibRecord
import com.sounway.app.domain.resolver.IdentityMatcher
import java.util.Locale
import kotlin.math.abs

object LyricsParser {

    const val MAX_DURATION_DIFF_SEC = 6
    const val INSTRUMENTAL_GAP_CAP_MS = 5000L

    private val TIMESTAMP_REGEX = Regex("""\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?]""")
    private val OFFSET_REGEX = Regex("""\[offset:\s*([+-]?\d+)\s*]""", RegexOption.IGNORE_CASE)
    private val METADATA_TAG_REGEX = Regex("""^\[[a-zA-Z]{2,10}:.*]$""")
    private val HTML_TAG_REGEX = Regex("""<[^>]+>""")
    private val URL_REGEX = Regex("""https?://\S+|www\.\S+""", RegexOption.IGNORE_CASE)
    private val NUMERIC_TUPLE_REGEX = Regex("""\d+\s*,\s*\d+\s*,\s*\d+""")
    private val CREDIT_LINE_REGEX = Regex(
        """^(?:composed|written|lyrics|music|arranged|produced|mixed|mastered|vocals|performed|recorded|lirik|ciptaan|penyanyi|musik)\s*(?:by|oleh)?\s*:""",
        RegexOption.IGNORE_CASE,
    )

    private val SHORT_FUNCTION_WORDS = setOf(
        "a", "an", "the", "to", "of", "in", "on", "at", "is", "it", "be", "my", "me", "we", "he",
        "di", "ke", "ya", "ku", "mu", "dan", "ini", "itu", "tak", "kau", "aku", "or", "by",
        "for", "and", "but", "you", "i", "so", "no", "oh", "ah", "uh",
    )

    fun isRecordAcceptable(track: Track, record: LrclibRecord, audioDurationSec: Int = track.durationSec): Boolean {
        if (record.instrumental) return false
        val candTitle = record.trackName?.trim().orEmpty()
        val candArtist = record.artistName?.trim().orEmpty()
        val candDur = record.duration?.toInt() ?: 0
        if (candTitle.isBlank() || candArtist.isBlank()) return false

        if (audioDurationSec >= 45 && candDur >= 45) {
            if (abs(candDur - audioDurationSec) > MAX_DURATION_DIFF_SEC) return false
        }

        val match = IdentityMatcher.evaluate(
            expected = track.copy(durationSec = 0),
            candidateTitle = candTitle,
            candidateArtist = candArtist,
            candidateDurationSec = 0,
        )
        return match.accepted
    }

    fun parseLrc(
        rawLrc: String,
        track: Track,
        durationSec: Int = track.durationSec,
    ): LyricsDocument? {
        if (rawLrc.isBlank()) return null
        if (containsCorruption(rawLrc)) return null
        if (hasUnexpectedForeignScript(rawLrc, track.languageBucket)) return null

        val offsetMs = OFFSET_REGEX.find(rawLrc)?.groupValues?.getOrNull(1)?.toLongOrNull() ?: 0L
        val entries = mutableListOf<Pair<Long, String>>()

        for (rawLine in rawLrc.lineSequence()) {
            val trimmed = rawLine.trim()
            if (trimmed.isEmpty()) continue
            if (OFFSET_REGEX.matches(trimmed)) continue

            val matches = TIMESTAMP_REGEX.findAll(trimmed).toList()
            if (matches.isEmpty()) {
                if (METADATA_TAG_REGEX.matches(trimmed)) continue
                continue
            }

            val textPart = TIMESTAMP_REGEX.replace(trimmed, "").let(::sanitizeLineText)
            if (textPart.isEmpty()) continue
            if (containsCorruption(textPart)) return null

            for (m in matches) {
                val min = m.groupValues[1].toLongOrNull() ?: continue
                val sec = m.groupValues[2].toLongOrNull() ?: continue
                val fracRaw = m.groupValues[3]
                val ms = parseFractionToMs(fracRaw)
                val rawTimeMs = min * 60_000L + sec * 1000L + ms
                val adjustedMs = (rawTimeMs - offsetMs).coerceAtLeast(0L)
                entries.add(adjustedMs to textPart)
            }
        }

        if (entries.isEmpty()) return null

        val sorted = entries.sortedBy { it.first }
        val durationLimitMs = if (durationSec > 0) durationSec * 1000L else sorted.last().first + 5000L

        val lines = sorted.mapIndexed { idx, (startMs, text) ->
            val nextStartMs = sorted.getOrNull(idx + 1)?.first
            val rawEndMs = when {
                nextStartMs != null && nextStartMs - startMs > INSTRUMENTAL_GAP_CAP_MS ->
                    minOf(nextStartMs - 100L, startMs + estimateNaturalLineDurationMs(text))
                nextStartMs != null -> maxOf(startMs + 600L, nextStartMs - 40L)
                else -> minOf(durationLimitMs, startMs + estimateNaturalLineDurationMs(text))
            }.coerceAtLeast(startMs + 450L)

            val words = buildSyllableWeightedWords(text, startMs, rawEndMs)
            LyricLine(
                text = text,
                startMs = startMs,
                endMs = rawEndMs,
                words = words,
            )
        }

        return LyricsDocument(
            trackKey = track.canonicalKey,
            lines = lines,
            synced = true,
            durationSec = durationSec,
            source = "lrclib",
        )
    }

    fun parsePlain(
        rawPlain: String,
        track: Track,
        durationSec: Int = track.durationSec,
    ): LyricsDocument? {
        if (rawPlain.isBlank()) return null
        if (containsCorruption(rawPlain)) return null
        if (hasUnexpectedForeignScript(rawPlain, track.languageBucket)) return null

        val lines = rawPlain.lineSequence()
            .map { sanitizeLineText(it) }
            .filter { it.isNotBlank() }
            .map { LyricLine(text = it, startMs = 0L, endMs = 0L, words = emptyList()) }
            .toList()

        if (lines.isEmpty()) return null
        return LyricsDocument(
            trackKey = track.canonicalKey,
            lines = lines,
            synced = false,
            durationSec = durationSec,
            source = "lrclib_plain",
        )
    }

    fun parseFractionToMs(rawFraction: String): Long {
        if (rawFraction.isBlank()) return 0L
        val normalized = rawFraction.take(3).padEnd(3, '0')
        return normalized.toLongOrNull() ?: 0L
    }

    fun findActiveLineIndex(lines: List<LyricLine>, positionMs: Long): Int {
        if (lines.isEmpty()) return -1
        var lo = 0
        var hi = lines.lastIndex
        var ans = -1
        while (lo <= hi) {
            val mid = (lo + hi) ushr 1
            if (lines[mid].startMs <= positionMs) {
                ans = mid
                lo = mid + 1
            } else {
                hi = mid - 1
            }
        }
        return ans
    }

    fun buildSyllableWeightedWords(text: String, lineStartMs: Long, lineEndMs: Long): List<LyricWord> {
        val rawWords = text.split(Regex("""\s+""")).filter { it.isNotBlank() }
        if (rawWords.isEmpty()) return emptyList()
        val totalDurationMs = (lineEndMs - lineStartMs).coerceAtLeast(rawWords.size * 80L)

        val weights = rawWords.mapIndexed { idx, word ->
            val clean = word.lowercase(Locale.ROOT).replace(Regex("""[^\p{L}\p{N}]"""), "")
            val syllables = estimateSyllables(clean).toFloat()
            var weight = syllables.coerceAtLeast(0.7f)
            if (clean in SHORT_FUNCTION_WORDS) weight *= 0.65f
            if (word.endsWith(",") || word.endsWith(";") || word.endsWith(":")) weight *= 1.35f
            if (idx == rawWords.lastIndex) weight *= 1.45f
            weight.coerceAtLeast(0.35f)
        }

        val totalWeight = weights.sum().coerceAtLeast(1f)
        var cursor = lineStartMs
        return rawWords.mapIndexed { idx, word ->
            val sliceMs = if (idx == rawWords.lastIndex) {
                (lineEndMs - cursor).coerceAtLeast(40L)
            } else {
                ((weights[idx] / totalWeight) * totalDurationMs).toLong().coerceAtLeast(40L)
            }
            val start = cursor
            val end = (start + sliceMs).coerceAtMost(lineEndMs.coerceAtLeast(start + 40L))
            cursor = end
            LyricWord(text = word, startMs = start, endMs = end)
        }
    }

    private fun estimateSyllables(word: String): Int {
        if (word.isBlank()) return 1
        val vowelGroups = Regex("""[aiueoy]+""").findAll(word).count()
        return vowelGroups.coerceAtLeast(1)
    }

    private fun estimateNaturalLineDurationMs(text: String): Long {
        val wordCount = text.split(Regex("""\s+""")).count { it.isNotBlank() }.coerceAtLeast(1)
        return (wordCount * 420L + 1100L).coerceIn(1800L, INSTRUMENTAL_GAP_CAP_MS)
    }

    private fun sanitizeLineText(raw: String): String {
        val cleaned = raw
            .replace(HTML_TAG_REGEX, "")
            .replace(URL_REGEX, "")
            .replace(Regex("""\s+"""), " ")
            .trim()
        if (cleaned.isEmpty()) return ""
        if (CREDIT_LINE_REGEX.containsMatchIn(cleaned)) return ""
        if (TIMESTAMP_REGEX.containsMatchIn(cleaned)) return ""
        if (cleaned.startsWith("{") || cleaned.startsWith("}")) return ""
        if (cleaned.equals("instrumental", ignoreCase = true)) return ""
        return cleaned
    }

    private fun containsCorruption(text: String): Boolean {
        if (text.contains('{') || text.contains('}')) return true
        if (NUMERIC_TUPLE_REGEX.containsMatchIn(text)) return true
        return false
    }

    private fun hasUnexpectedForeignScript(text: String, bucket: LanguageBucket): Boolean {
        val isLatinBucket = bucket == LanguageBucket.INDO ||
            bucket == LanguageBucket.WESTERN ||
            bucket == LanguageBucket.DAERAH
        if (!isLatinBucket) return false
        return TextNormalizer.hasJapaneseKana(text) ||
            TextNormalizer.hasHangul(text) ||
            TextNormalizer.hasCjkIdeograph(text)
    }
}
