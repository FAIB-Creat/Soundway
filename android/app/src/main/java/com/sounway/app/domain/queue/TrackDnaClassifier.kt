package com.sounway.app.domain.queue

import com.sounway.app.core.ExplicitMode
import com.sounway.app.core.FormatMode
import com.sounway.app.core.LanguageBucket
import com.sounway.app.core.OriginHint
import com.sounway.app.core.SubRegion
import com.sounway.app.core.TextNormalizer
import com.sounway.app.core.Track
import java.util.Locale

data class DnaClassification(
    val bucket: LanguageBucket,
    val subRegion: SubRegion? = null,
    val originHint: OriginHint? = null,
    val formatMode: FormatMode = FormatMode.STUDIO,
    val confidence: Float,
    val energyLevel: Float = 0.5f,
)

object TrackDnaClassifier {

    private val INDO_ARTIST_ANCHORS = setOf(
        "hindia", "pamungkas", "reality club", "ardhito pramono", "bernadya", "sal priadi",
        "tulus", "juicy luicy", "adrian khalif", "feast", "mahalini", "lyodra", "tiara andini",
        "ziva magnolya", "rizky febian", "noah", "peterpan", "sheila on 7", "dewa 19", "slank",
        "kunto aji", "nadin amizah", "idgitaf", "yura yunita", "raisa", "isyana sarasvati",
        "afgan", "rossa", "kahitna", "glenn fredly", "yovie nuno", "hivi", "fiersa besari",
        "budi doremi", "virgoun", "andmesh", "judika", "raim laode", "for revenge",
        "lomba sihir", "perunggu", "the adams", "barasuara", "ghea indrawari", "anggi marito",
        "keisya levronka", "fabio asher", "last child", "payung teduh", "fourtwnty", "efek rumah kaca",
        "wali", "ungu", "armada", "dmasiv", "kotak", "padi", "nidji", "geisha", "kangen band",
        "setia band", "st12", "vierra", "vierratale", "maliq dessentials", "ran", "bcl",
        "bunga citra lestari", "marion jola", "brisia jodie", "stephanie poetri", "warren hue",
        "rich brian", "gangga", "dere", "febri putri", "febi putri", "hal",
        "batas senja", "soegi bornean", "danilla", "the changcuters", "naff", "kerispatih",
        "rizwan fadilah", "nyoman paul", "roni parulian", "salma salsabil", "nabila taqiyyah",
        "meiska", "aaliyah massaid", "tenxi", "naykilla", "jemsii", "suara kayu", "jaz",
    )

    private val DAERAH_JAWA_ANCHORS = setOf(
        "denny caknan", "happy asmara", "ndarboy genk", "didi kempot", "guyon waton", "aftershine",
        "gilga sahid", "gildcoustic", "masdddho", "niken salindry", "difarina indra", "lala widy",
        "vita alvia", "via vallen", "nella kharisma", "syahiba saufa", "sasya arkhisna",
        "evie tamala", "cindy gulla", "wawes", "ngatmombilung", "ndx aka", "losskita",
    )

    private val DAERAH_SUNDA_ANCHORS = setOf(
        "doel sumbang", "darso", "ade astrid", "yayan jatnika", "detty kurnia", "nining meida",
        "fanny sabila", "rita tila", "asep balon", "kalia siska", "aziq", "ucup",
    )

    private val DAERAH_MINANG_MELAYU_ANCHORS = setOf(
        "thomas arya", "ipank", "rayola", "fauzana", "david iztambul", "ovhi firsty", "elsaa pitaloka",
        "elsa pitaloka", "pinki prananda", "tri suaka", "zinidin zidan", "kangen band", "sultan",
        "yollanda", "arief", "pinky prananda", "nabila maharani", "rara", "siti nurhaliza",
    )

    private val DAERAH_TIMUR_ANCHORS = setOf(
        "toton caribo", "near", "dian sorowea", "glenn sebastian", "wizz baker", "fresco",
        "mace purba", "justy aldrin", "sanja", "vicky salamor", "doddie latuharhary", "ona hetharua",
        "mario g klau", "juan reza", "jacson zeran",
    )

    private val DAERAH_BATAK_ANCHORS = setOf(
        "judika sitohang", "vicky sianipar", "charles simbolon", "trio ambisi", "bunthora situmorang",
        "arghado trio", "omega trio", "century trio", "siantar rap foundation",
    )

    private val WESTERN_ARTIST_ANCHORS = setOf(
        "taylor swift", "billie eilish", "bruno mars", "lady gaga", "the weeknd", "weeknd",
        "ariana grande", "dua lipa", "ed sheeran", "drake", "kendrick lamar", "sza",
        "sabrina carpenter", "olivia rodrigo", "chappell roan", "gracie abrams", "justin bieber",
        "shawn mendes", "charlie puth", "post malone", "travis scott", "kanye west", "coldplay",
        "imagine dragons", "maroon 5", "onerepublic", "arctic monkeys", "radiohead", "oasis",
        "queen", "michael jackson", "frank ocean", "daniel caesar", "steve lacy", "lana del rey",
        "adele", "sam smith", "harry styles", "hozier", "benson boone", "teddy swims",
        "shaboozey", "tate mcrae", "doja cat", "nicki minaj", "rihanna", "beyonce", "katy perry",
        "selena gomez", "miley cyrus", "eminem", "21 savage", "metro boomin", "clairo",
        "cigarettes after sex", "the 1975", "lauv", "keshi", "joji", "conan gray",
    )

    private val KOREA_ARTIST_ANCHORS = setOf(
        "bts", "jungkook", "jung kook", "jimin", "v", "suga", "blackpink", "rose", "rosé", "jennie",
        "lisa", "jisoo", "newjeans", "ive", "aespa", "le sserafim", "illit", "babymonster",
        "stray kids", "seventeen", "twice", "itzy", "nmixx", "enhypen", "txt", "ateez", "exo",
        "red velvet", "iu", "taeyeon", "g idle", "kiss of life", "day6", "tws", "riize",
        "bigbang", "g dragon", "2ne1", "nct", "got7", "mamamoo", "hwasa", "zico", "dean",
    )

    private val JAPAN_ARTIST_ANCHORS = setOf(
        "yoasobi", "kenshi yonezu", "ado", "aimyon", "vaundy", "fujii kaze", "king gnu",
        "mrs green apple", "official hige dandism", "radwimps", "lisa", "aimer", "milet",
        "eve", "yorushika", "zutomayo", "creepy nuts", "one ok rock", "hikaru utada",
        "imase", "yuuri", "tuki", "back number", "kocchi no kento", "gen hoshino", "kana boon",
    )

    private val INDO_LEXICAL_TOKENS = setOf(
        "aku", "kamu", "cinta", "rindu", "hati", "hidup", "jalan", "malam", "pagi", "bintang",
        "matahari", "bulan", "hujan", "senja", "luka", "air", "mata", "pergilah", "bertahan",
        "pulang", "berjalan", "bertemu", "selamanya", "tentang", "dengan", "tidak", "jangan",
        "karena", "untuk", "yang", "dan", "tapi", "seperti", "sampai", "sialan", "untungnya",
        "satu", "dua", "lagu", "kita", "mereka", "sudah", "belum", "hanya", "masih", "pergi",
    )

    private val JAWA_TOKENS = setOf(
        "tresno", "kangen", "loro", "ati", "wong", "kowe", "aku", "ora", "dalan", "liyo",
        "kartonyono", "mendung", "tanpo", "udan", "iso", "pingin", "lungo", "wes", "ra", "opo",
        "cidro", "bojo", "galak", "gampil", "nemen", "lamunan", "kisinan", "wirang", "dumes",
    )

    private val SUNDA_TOKENS = setOf(
        "abdi", "anjeun", "bogoh", "hayang", "kumaha", "atuh", "teh", "pisan", "sunda", "runtah",
        "mojang", "priangan", "mangling", "saha", "nyaah", "deui", "heula", "ceurik",
    )

    private val MINANG_TOKENS = setOf(
        "cinto", "rindu", "denai", "adiak", "uda", "janji", "kito", "bukan", "tiado", "rantau",
        "nan", "jo", "ka", "alun", "tido", "basamo", "sabana", "manggia",
    )

    private val TIMUR_TOKENS = setOf(
        "ko", "sa", "su", "tra", "baku", "sayang", "beta", "ale", "katong", "nyong", "nona",
        "sio", "timur", "ambon", "papua", "flores", "kupang", "torang", "tara",
    )

    private val BATAK_TOKENS = setOf(
        "ho", "au", "ito", "holong", "roha", "sian", "marhasohotan", "didia", "tudos", "mangolu",
        "pasonang", "batak", "toba", "sipagabu",
    )

    private val ENGLISH_STOP_TOKENS = setOf(
        "the", "and", "you", "your", "love", "heart", "night", "with", "that", "this", "from",
        "have", "will", "never", "always", "alone", "smile", "die", "birds", "feather", "baby",
        "girl", "boy", "know", "want", "feel", "down", "back", "away", "just", "like", "dont",
    )

    fun classify(
        track: Track,
        learnedArtistBuckets: Map<String, LanguageBucket> = emptyMap(),
    ): Track {
        val dna = evaluate(
            title = track.title,
            artist = track.artist,
            genre = track.genre,
            sourceCountry = track.sourceCountry,
            existingFormat = track.formatMode,
            learnedArtistBuckets = learnedArtistBuckets,
        )
        return track.copy(
            languageBucket = dna.bucket,
            subRegion = dna.subRegion,
            originHint = dna.originHint,
            formatMode = dna.formatMode,
            bucketConfidence = dna.confidence,
            energyLevel = dna.energyLevel,
            isAiGenerated = track.isAiGenerated || isAiContentSuspected(track),
        )
    }

    private val AI_CONTENT_REGEX = Regex(
        """\b(?:ai\s*cover|ai\s*voice|ai\s*version|ai\s*generated|suno\s*ai|udio\s*ai|vocaloid\s*ai|made\s*with\s*ai)\b""",
        RegexOption.IGNORE_CASE,
    )

    fun isAiContentSuspected(track: Track): Boolean =
        track.isAiGenerated || AI_CONTENT_REGEX.containsMatchIn("${track.title} ${track.artist} ${track.album}")

    fun passesContentFilters(
        track: Track,
        skipAiContent: Boolean,
        explicitMode: ExplicitMode,
    ): Boolean {
        if (skipAiContent && isAiContentSuspected(track)) return false
        return when (explicitMode) {
            ExplicitMode.ALL -> true
            ExplicitMode.SFW_ONLY -> !track.isExplicit
            ExplicitMode.EXPLICIT_ONLY -> track.isExplicit
        }
    }

    fun evaluate(
        title: String,
        artist: String,
        genre: String = "",
        sourceCountry: String = "",
        existingFormat: FormatMode = FormatMode.STUDIO,
        learnedArtistBuckets: Map<String, LanguageBucket> = emptyMap(),
    ): DnaClassification {
        val combined = "$title $artist $genre"
        val detectedFormat = if (existingFormat != FormatMode.STUDIO) {
            existingFormat
        } else {
            TextNormalizer.detectFormatMode(title, artist)
        }

        val (primaryArtist, featuredArtists) = TextNormalizer.splitArtists(artist, title)
        val artistKeys = (listOf(primaryArtist) + featuredArtists)
            .map { TextNormalizer.normalizeKey(it) }
            .filter { it.isNotBlank() }

        if (detectedFormat == FormatMode.DJ_REMIX ||
            Regex("""\b(?:jedag\s*jedug|dj\b|funkot|breakbeat|edm|hardstyle|club\s*mix)\b""", RegexOption.IGNORE_CASE).containsMatchIn(combined)
        ) {
            val origin = inferOriginHint(artistKeys, title, sourceCountry)
            return DnaClassification(
                bucket = LanguageBucket.DJ_EDM_JJ,
                originHint = origin,
                formatMode = FormatMode.DJ_REMIX,
                confidence = 0.96f,
                energyLevel = 0.9f,
            )
        }

        if (TextNormalizer.hasJapaneseKana(combined)) {
            return DnaClassification(
                bucket = LanguageBucket.JAPAN,
                originHint = OriginHint.ASIA,
                formatMode = detectedFormat,
                confidence = 0.98f,
                energyLevel = 0.65f,
            )
        }
        if (TextNormalizer.hasHangul(combined)) {
            return DnaClassification(
                bucket = LanguageBucket.KOREA,
                originHint = OriginHint.ASIA,
                formatMode = detectedFormat,
                confidence = 0.98f,
                energyLevel = 0.7f,
            )
        }
        if (TextNormalizer.hasCjkIdeograph(combined)) {
            return DnaClassification(
                bucket = LanguageBucket.OTHER_INTL,
                originHint = OriginHint.ASIA,
                formatMode = detectedFormat,
                confidence = 0.85f,
                energyLevel = 0.55f,
            )
        }

        for (key in artistKeys) {
            when {
                key in DAERAH_JAWA_ANCHORS -> return DnaClassification(
                    bucket = LanguageBucket.DAERAH,
                    subRegion = SubRegion.JAWA,
                    originHint = OriginHint.DAERAH,
                    formatMode = detectedFormat,
                    confidence = 0.97f,
                    energyLevel = 0.68f,
                )
                key in DAERAH_SUNDA_ANCHORS -> return DnaClassification(
                    bucket = LanguageBucket.DAERAH,
                    subRegion = SubRegion.SUNDA,
                    originHint = OriginHint.DAERAH,
                    formatMode = detectedFormat,
                    confidence = 0.97f,
                    energyLevel = 0.58f,
                )
                key in DAERAH_TIMUR_ANCHORS -> return DnaClassification(
                    bucket = LanguageBucket.DAERAH,
                    subRegion = SubRegion.TIMUR,
                    originHint = OriginHint.DAERAH,
                    formatMode = detectedFormat,
                    confidence = 0.97f,
                    energyLevel = 0.65f,
                )
                key in DAERAH_BATAK_ANCHORS -> return DnaClassification(
                    bucket = LanguageBucket.DAERAH,
                    subRegion = SubRegion.BATAK,
                    originHint = OriginHint.DAERAH,
                    formatMode = detectedFormat,
                    confidence = 0.97f,
                    energyLevel = 0.55f,
                )
                key in DAERAH_MINANG_MELAYU_ANCHORS -> return DnaClassification(
                    bucket = LanguageBucket.DAERAH,
                    subRegion = SubRegion.MINANG_MELAYU,
                    originHint = OriginHint.DAERAH,
                    formatMode = detectedFormat,
                    confidence = 0.95f,
                    energyLevel = 0.52f,
                )
                key in INDO_ARTIST_ANCHORS -> return DnaClassification(
                    bucket = LanguageBucket.INDO,
                    originHint = OriginHint.INDO,
                    formatMode = detectedFormat,
                    confidence = 0.96f,
                    energyLevel = 0.52f,
                )
                key in KOREA_ARTIST_ANCHORS && key != "rose" && key != "lisa" -> return DnaClassification(
                    bucket = LanguageBucket.KOREA,
                    originHint = OriginHint.ASIA,
                    formatMode = detectedFormat,
                    confidence = 0.93f,
                    energyLevel = 0.72f,
                )
                key in JAPAN_ARTIST_ANCHORS && key != "lisa" -> return DnaClassification(
                    bucket = LanguageBucket.JAPAN,
                    originHint = OriginHint.ASIA,
                    formatMode = detectedFormat,
                    confidence = 0.93f,
                    energyLevel = 0.68f,
                )
                key in WESTERN_ARTIST_ANCHORS -> return DnaClassification(
                    bucket = LanguageBucket.WESTERN,
                    originHint = OriginHint.WESTERN,
                    formatMode = detectedFormat,
                    confidence = 0.95f,
                    energyLevel = 0.58f,
                )
            }
        }

        val combinedLower = TextNormalizer.normalizeKey(combined)
        if ("rosé" in artist.lowercase(Locale.ROOT) || ("rose" in artistKeys && "bruno mars" in artistKeys)) {
            return DnaClassification(LanguageBucket.KOREA, originHint = OriginHint.ASIA, formatMode = detectedFormat, confidence = 0.9f)
        }

        artistKeys.firstOrNull { it in learnedArtistBuckets }?.let { learnedKey ->
            val learned = learnedArtistBuckets[learnedKey]
            if (learned != null && learned != LanguageBucket.UNKNOWN) {
                return DnaClassification(
                    bucket = learned,
                    formatMode = detectedFormat,
                    confidence = 0.8f,
                )
            }
        }

        val tokens = TextNormalizer.tokens(combinedLower)
        val jawaHits = tokens.count { it in JAWA_TOKENS }
        val sundaHits = tokens.count { it in SUNDA_TOKENS }
        val minangHits = tokens.count { it in MINANG_TOKENS }
        val timurHits = tokens.count { it in TIMUR_TOKENS }
        val batakHits = tokens.count { it in BATAK_TOKENS }

        val regionalTop = listOf(
            SubRegion.JAWA to jawaHits,
            SubRegion.SUNDA to sundaHits,
            SubRegion.MINANG_MELAYU to minangHits,
            SubRegion.TIMUR to timurHits,
            SubRegion.BATAK to batakHits,
        ).maxByOrNull { it.second }

        if (regionalTop != null && regionalTop.second >= 2) {
            return DnaClassification(
                bucket = LanguageBucket.DAERAH,
                subRegion = regionalTop.first,
                originHint = OriginHint.DAERAH,
                formatMode = detectedFormat,
                confidence = (0.68f + regionalTop.second * 0.08f).coerceAtMost(0.92f),
            )
        }

        val indoHits = tokens.count { it in INDO_LEXICAL_TOKENS }
        val enHits = tokens.count { it in ENGLISH_STOP_TOKENS }
        if (indoHits >= 2 && indoHits > enHits) {
            return DnaClassification(
                bucket = LanguageBucket.INDO,
                originHint = OriginHint.INDO,
                formatMode = detectedFormat,
                confidence = (0.68f + indoHits * 0.06f).coerceAtMost(0.9f),
            )
        }

        if (enHits >= 2 && indoHits == 0) {
            val confidence = if (sourceCountry.equals("US", true) || sourceCountry.equals("GB", true)) 0.86f else 0.72f
            return DnaClassification(
                bucket = LanguageBucket.WESTERN,
                originHint = OriginHint.WESTERN,
                formatMode = detectedFormat,
                confidence = confidence,
            )
        }

        return when (sourceCountry.uppercase(Locale.ROOT)) {
            "JP" -> DnaClassification(LanguageBucket.JAPAN, originHint = OriginHint.ASIA, formatMode = detectedFormat, confidence = 0.72f)
            "KR" -> DnaClassification(LanguageBucket.KOREA, originHint = OriginHint.ASIA, formatMode = detectedFormat, confidence = 0.72f)
            "US", "GB" -> DnaClassification(LanguageBucket.WESTERN, originHint = OriginHint.WESTERN, formatMode = detectedFormat, confidence = 0.68f)
            else -> DnaClassification(LanguageBucket.UNKNOWN, formatMode = detectedFormat, confidence = 0.35f)
        }
    }

    private fun inferOriginHint(artistKeys: List<String>, title: String, sourceCountry: String): OriginHint {
        val tokens = TextNormalizer.tokens(title)
        return when {
            artistKeys.any { it in DAERAH_JAWA_ANCHORS || it in DAERAH_SUNDA_ANCHORS || it in DAERAH_TIMUR_ANCHORS || it in DAERAH_MINANG_MELAYU_ANCHORS || it in DAERAH_BATAK_ANCHORS } ||
                tokens.count { it in JAWA_TOKENS || it in SUNDA_TOKENS || it in MINANG_TOKENS } >= 1 -> OriginHint.DAERAH
            artistKeys.any { it in INDO_ARTIST_ANCHORS } || tokens.count { it in INDO_LEXICAL_TOKENS } >= 1 -> OriginHint.INDO
            artistKeys.any { it in JAPAN_ARTIST_ANCHORS || it in KOREA_ARTIST_ANCHORS } || TextNormalizer.hasEastAsianScript(title) -> OriginHint.ASIA
            sourceCountry.equals("US", true) || sourceCountry.equals("GB", true) || artistKeys.any { it in WESTERN_ARTIST_ANCHORS } -> OriginHint.WESTERN
            else -> OriginHint.INDO
        }
    }
}
