package com.sounway.app.core

import java.text.Normalizer
import java.util.Locale

object TextNormalizer {

    private val NOISE_PARENS_REGEX = Regex(
        """[\(\[]\s*(?:official\s*(?:music\s*)?(?:video|audio|lyric(?:s)?(?:\s*video)?|mv|visualizer|hd|4k)|lyric(?:s)?(?:\s*video)?|music\s*video|m/v|mv|audio|visualizer|hd|4k|hq|full\s*audio|original\s*mix|explicit|clean|remaster(?:ed)?(?:\s*\d{4})?|prod\.?[^\)\]]*|video\s*musik|lirik(?:\s*lagu)?)\s*[\)\]]""",
        RegexOption.IGNORE_CASE,
    )

    private val FEAT_SUFFIX_REGEX = Regex(
        """\s*(?:[\(\[]\s*)?(?:feat\.?|ft\.?|featuring|with)\s+([^\)\]]+)(?:[\)\]])?""",
        RegexOption.IGNORE_CASE,
    )

    private val TOPIC_SUFFIX_REGEX = Regex("""\s*-\s*topic\s*$""", RegexOption.IGNORE_CASE)
    private val VEVO_SUFFIX_REGEX = Regex("""vevo\s*$""", RegexOption.IGNORE_CASE)
    private val EXTRA_DASH_NOISE = Regex(
        """\s*[-–|]\s*(?:official\s*(?:music\s*)?(?:video|audio|lyric(?:s)?)|music\s*video|mv|lyric(?:s)?\s*video|video\s*klip|lirik)\b.*$""",
        RegexOption.IGNORE_CASE,
    )

    private val ARTIST_SPLIT_REGEX = Regex(
        """\s*(?:,|&|\bx\b|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b|\bwith\b|\bdan\b|/)\s*""",
        RegexOption.IGNORE_CASE,
    )

    private val DIACRITICS_REGEX = Regex("""\p{InCombiningDiacriticalMarks}+""")
    private val KEEP_UNICODE_ALNUM = Regex("""[^\p{L}\p{N}\s]""")
    private val MULTI_SPACE = Regex("""\s+""")

    fun stripNoiseAnnotations(raw: String): String {
        if (raw.isBlank()) return ""
        var cleaned = raw
            .replace(NOISE_PARENS_REGEX, " ")
            .replace(EXTRA_DASH_NOISE, " ")
            .replace(TOPIC_SUFFIX_REGEX, " ")
        cleaned = cleaned.replace(Regex("""\s*[\(\[]\s*[\)\]]"""), " ")
        return MULTI_SPACE.replace(cleaned, " ").trim()
    }

    fun extractCoreTitle(rawTitle: String): String {
        val noNoise = stripNoiseAnnotations(rawTitle)
        val withoutFeat = noNoise.replace(FEAT_SUFFIX_REGEX, " ")
        val withoutEmptyBrackets = withoutFeat
            .replace(Regex("""\s*[\(\[]\s*[\)\]]"""), " ")
            .trim()
        return MULTI_SPACE.replace(withoutEmptyBrackets, " ").trim().ifBlank { rawTitle.trim() }
    }

    fun cleanArtist(rawArtist: String): String {
        if (rawArtist.isBlank()) return ""
        var cleaned = rawArtist.replace(TOPIC_SUFFIX_REGEX, "").trim()
        if (cleaned.length > 6 && VEVO_SUFFIX_REGEX.containsMatchIn(cleaned)) {
            cleaned = cleaned.replace(VEVO_SUFFIX_REGEX, "").trim()
        }
        return MULTI_SPACE.replace(cleaned, " ").trim()
    }

    fun splitArtists(rawArtist: String, rawTitle: String = ""): Pair<String, List<String>> {
        val cleanedArtist = cleanArtist(rawArtist)
        val fromArtist = cleanedArtist
            .split(ARTIST_SPLIT_REGEX)
            .map { it.trim() }
            .filter { it.isNotEmpty() }

        val fromTitle = FEAT_SUFFIX_REGEX.findAll(rawTitle)
            .flatMap { match ->
                match.groupValues.getOrNull(1).orEmpty()
                    .split(ARTIST_SPLIT_REGEX)
                    .map { it.trim() }
            }
            .filter { it.isNotEmpty() }
            .toList()

        val all = (fromArtist + fromTitle).distinctBy { normalizeKey(it) }
        val primary = all.firstOrNull().orEmpty()
        val featured = if (all.size > 1) all.drop(1) else emptyList()
        return primary to featured
    }

    fun normalizeKey(raw: String): String {
        if (raw.isBlank()) return ""
        val hasCjkOrHangul = hasEastAsianScript(raw)
        val lowered = raw.lowercase(Locale.ROOT)
        val stripped = if (hasCjkOrHangul) {
            lowered
        } else {
            val nfd = Normalizer.normalize(lowered, Normalizer.Form.NFD)
            DIACRITICS_REGEX.replace(nfd, "")
        }
        val alnum = KEEP_UNICODE_ALNUM.replace(stripped, " ")
        return MULTI_SPACE.replace(alnum, " ").trim()
    }

    fun compactKey(raw: String): String = normalizeKey(raw).replace(" ", "")

    fun tokens(raw: String): Set<String> =
        normalizeKey(raw)
            .split(" ")
            .filter { it.isNotBlank() }
            .toSet()

    fun hasEastAsianScript(text: String): Boolean = text.any { ch ->
        val block = Character.UnicodeBlock.of(ch)
        block == Character.UnicodeBlock.HIRAGANA ||
            block == Character.UnicodeBlock.KATAKANA ||
            block == Character.UnicodeBlock.KATAKANA_PHONETIC_EXTENSIONS ||
            block == Character.UnicodeBlock.CJK_UNIFIED_IDEOGRAPHS ||
            block == Character.UnicodeBlock.CJK_UNIFIED_IDEOGRAPHS_EXTENSION_A ||
            block == Character.UnicodeBlock.HANGUL_SYLLABLES ||
            block == Character.UnicodeBlock.HANGUL_JAMO ||
            block == Character.UnicodeBlock.HANGUL_COMPATIBILITY_JAMO
    }

    fun hasJapaneseKana(text: String): Boolean = text.any { ch ->
        val block = Character.UnicodeBlock.of(ch)
        block == Character.UnicodeBlock.HIRAGANA ||
            block == Character.UnicodeBlock.KATAKANA ||
            block == Character.UnicodeBlock.KATAKANA_PHONETIC_EXTENSIONS
    }

    fun hasHangul(text: String): Boolean = text.any { ch ->
        val block = Character.UnicodeBlock.of(ch)
        block == Character.UnicodeBlock.HANGUL_SYLLABLES ||
            block == Character.UnicodeBlock.HANGUL_JAMO ||
            block == Character.UnicodeBlock.HANGUL_COMPATIBILITY_JAMO
    }

    fun hasCjkIdeograph(text: String): Boolean = text.any { ch ->
        val block = Character.UnicodeBlock.of(ch)
        block == Character.UnicodeBlock.CJK_UNIFIED_IDEOGRAPHS ||
            block == Character.UnicodeBlock.CJK_UNIFIED_IDEOGRAPHS_EXTENSION_A
    }

    fun canonicalTrackKey(title: String, artist: String, formatMode: FormatMode = FormatMode.STUDIO): String {
        val coreTitle = normalizeKey(extractCoreTitle(title))
        val (primary, _) = splitArtists(artist, title)
        val normArtist = normalizeKey(primary.ifBlank { artist })
        return "$coreTitle::$normArtist::${formatMode.name.lowercase(Locale.ROOT)}"
    }

    fun cacheKeyForTrack(
        id: String,
        title: String,
        artist: String,
        formatMode: FormatMode = FormatMode.STUDIO,
    ): String {
        val normId = id.trim().ifBlank { "noid" }
        val normTitle = normalizeKey(extractCoreTitle(title))
        val normArtist = normalizeKey(cleanArtist(artist))
        return "$normId::$normTitle::$normArtist::${formatMode.name.lowercase(Locale.ROOT)}"
    }

    fun detectFormatMode(title: String, artist: String = ""): FormatMode {
        val combined = "$title $artist".lowercase(Locale.ROOT)
        return when {
            Regex("""\b(?:dj|jedag\s*jedug|jj\b|breakbeat|funkot|mashup|bootleg|club\s*mix|remix|rmx)\b""").containsMatchIn(combined) ->
                FormatMode.DJ_REMIX
            Regex("""\b(?:koplo|dangdut\s*koplo|campursari\s*koplo)\b""").containsMatchIn(combined) ->
                FormatMode.KOPLO
            Regex("""\b(?:sped\s*up|speed\s*up|nightcore)\b""").containsMatchIn(combined) ->
                FormatMode.SPED_UP
            Regex("""\b(?:slowed|reverb|slow\s*version)\b""").containsMatchIn(combined) ->
                FormatMode.SLOWED
            Regex("""\b(?:live\s*(?:at|from|in|version|session|concert|performance)?|fancam|tiny\s*desk|konser)\b""").containsMatchIn(combined) ->
                FormatMode.LIVE
            Regex("""\b(?:acoustic|akustik|unplugged)\b""").containsMatchIn(combined) ->
                FormatMode.ACOUSTIC
            Regex("""\b(?:cover|karaoke|minus\s*one|instrumental|tribute|lullaby)\b""").containsMatchIn(combined) ->
                FormatMode.COVER
            else -> FormatMode.STUDIO
        }
    }
}
