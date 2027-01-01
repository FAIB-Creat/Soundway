package com.sounway.app.data.remote

import com.sounway.app.core.LanguageBucket
import com.sounway.app.core.MoodCategory
import com.sounway.app.core.TextNormalizer
import com.sounway.app.core.Track
import com.sounway.app.domain.queue.TrackDnaClassifier
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.OkHttpClient
import java.net.URLEncoder
import java.nio.charset.StandardCharsets

class CatalogClient(
    private val http: OkHttpClient,
    private val json: Json,
    private val jioSaavnClient: JioSaavnClient,
    private val youTubeMusicClient: YouTubeMusicClient,
) {
    suspend fun searchAllSources(
        query: String,
        skipAiContent: Boolean = false,
        explicitMode: com.sounway.app.core.ExplicitMode = com.sounway.app.core.ExplicitMode.ALL,
    ): List<Track> = coroutineScope {
        val clean = query.trim()
        if (clean.isEmpty()) return@coroutineScope emptyList()

        val deezer = async { searchDeezer(clean, limit = 25) }
        val itunesId = async { searchItunes(clean, country = "ID", limit = 20) }
        val itunesUs = async { searchItunes(clean, country = "US", limit = 15) }
        val ytm = async { youTubeMusicClient.searchTracks(clean, limit = 20) }
        val saavn = async { jioSaavnClient.searchTracks(clean, limit = 15) }

        val merged = mutableListOf<Track>()
        merged.addAll(deezer.await())
        merged.addAll(itunesId.await())
        merged.addAll(itunesUs.await())
        merged.addAll(ytm.await())
        merged.addAll(saavn.await())

        deduplicateAndEnrich(merged)
            .filter { TrackDnaClassifier.passesContentFilters(it, skipAiContent, explicitMode) }
    }

    suspend fun fetchViralIndonesia(limit: Int = 25): List<Track> = coroutineScope {
        val itunesId = async { fetchItunesTopSongs("ID", limit = 30) }
        val deezer = async { searchDeezer("lagu viral tiktok indonesia", limit = 20) }
        val ytm = async { youTubeMusicClient.searchTracks("lagu hits indonesia terbaru", limit = 20) }

        val candidates = mutableListOf<Track>()
        candidates.addAll(itunesId.await())
        candidates.addAll(deezer.await())
        candidates.addAll(ytm.await())

        deduplicateAndEnrich(candidates)
            .filter { !isSpamTrack(it) }
            .sortedByDescending { it.viralScore + it.sourceCount * 10f }
            .take(limit)
    }

    suspend fun fetchViralGlobal(limit: Int = 25): List<Track> = coroutineScope {
        val deezerChart = async { fetchDeezerChart(limit = 30) }
        val itunesUs = async { fetchItunesTopSongs("US", limit = 25) }

        val candidates = mutableListOf<Track>()
        candidates.addAll(deezerChart.await())
        candidates.addAll(itunesUs.await())

        deduplicateAndEnrich(candidates)
            .filter { !isSpamTrack(it) }
            .sortedByDescending { it.viralScore + it.sourceCount * 10f }
            .take(limit)
    }

    suspend fun fetchMoodTracks(mood: MoodCategory, limit: Int = 16): List<Track> {
        val query = when (mood) {
            MoodCategory.SEMUA -> "lagu hits indonesia terbaik"
            MoodCategory.VIRAL_TIKTOK -> "viral tiktok indonesia"
            MoodCategory.SENANG -> "lagu pop upbeat bahagia"
            MoodCategory.BERSANTAI -> "lagu santai akustik chill"
            MoodCategory.JEDAG_JEDUG -> "dj jedag jedug viral tiktok"
            MoodCategory.GALAU -> "lagu galau indonesia sedih"
            MoodCategory.FOKUS -> "musik fokus belajar instrumental chill"
        }
        val results = searchAllSources(query)
        return results
            .filter { !isSpamTrack(it) }
            .map { it.copy(mood = mood) }
            .take(limit)
    }

    suspend fun fetchArtistTopTracks(artistName: String, limit: Int = 18): List<Track> {
        val clean = artistName.trim()
        if (clean.isEmpty()) return emptyList()
        return searchAllSources(clean)
            .filter { !isSpamTrack(it) }
            .sortedByDescending {
                val primaryMatch = it.primaryArtist.equals(clean, ignoreCase = true) ||
                    it.artist.contains(clean, ignoreCase = true)
                (if (primaryMatch) 100f else 0f) + it.viralScore + it.sourceCount * 8f
            }
            .take(limit)
    }

    suspend fun fetchDeezerRelatedTopTracks(artistName: String, limit: Int = 15): List<Track> = try {
        val encoded = URLEncoder.encode(artistName.trim(), StandardCharsets.UTF_8.name())
        val searchRaw = http.getString(
            "https://api.deezer.com/search/artist?q=$encoded&limit=3",
            timeoutMs = 3800L,
        ) ?: return emptyList()
        val artistId = json.parseToJsonElement(searchRaw).jsonObject["data"]?.jsonArray
            ?.firstOrNull()?.jsonObject?.get("id")?.jsonPrimitive?.intOrNull ?: return emptyList()

        val relRaw = http.getString(
            "https://api.deezer.com/artist/$artistId/related?limit=6",
            timeoutMs = 3800L,
        ) ?: return emptyList()
        val relatedIds = json.parseToJsonElement(relRaw).jsonObject["data"]?.jsonArray
            ?.mapNotNull { it.jsonObject["id"]?.jsonPrimitive?.intOrNull }
            ?.take(4)
            .orEmpty()

        val tracks = mutableListOf<Track>()
        for (relId in relatedIds) {
            val topRaw = http.getString(
                "https://api.deezer.com/artist/$relId/top?limit=5",
                timeoutMs = 3500L,
            ) ?: continue
            val data = json.parseToJsonElement(topRaw).jsonObject["data"]?.jsonArray ?: continue
            data.forEach { elem ->
                parseDeezerTrack(elem.jsonObject)?.let { tracks.add(it) }
            }
            if (tracks.size >= limit) break
        }
        deduplicateAndEnrich(tracks).take(limit)
    } catch (e: CancellationException) {
        throw e
    } catch (_: Exception) {
        emptyList()
    }

    suspend fun fetchItunesByCountry(
        query: String,
        country: String,
        limit: Int = 20,
    ): List<Track> = searchItunes(query, country, limit)

    suspend fun fetchTopByCountry(country: String, limit: Int = 20): List<Track> =
        fetchItunesTopSongs(country, limit)

    suspend fun fetchDiscoveryForBucket(
        seed: Track,
        bucket: LanguageBucket,
        limit: Int = 20,
    ): List<Track> = coroutineScope {
        val radioTask = async {
            val vid = seed.youtubeVideoId
            if (!vid.isNullOrBlank()) youTubeMusicClient.fetchRadioNextTracks(vid, limit = 18)
            else emptyList()
        }
        val deezerTask = async {
            fetchDeezerRelatedTopTracks(seed.primaryArtist.ifBlank { seed.artist }, limit = 12)
        }
        val itunesTask = async {
            when (bucket) {
                LanguageBucket.WESTERN -> fetchItunesTopSongs("US", limit = 15)
                LanguageBucket.INDO -> fetchItunesTopSongs("ID", limit = 15)
                LanguageBucket.JAPAN -> fetchItunesTopSongs("JP", limit = 15)
                LanguageBucket.KOREA -> fetchItunesTopSongs("KR", limit = 15)
                LanguageBucket.DAERAH -> searchItunes(seed.subRegion?.name?.lowercase().orEmpty().ifBlank { "lagu jawa" }, "ID", 15)
                LanguageBucket.DJ_EDM_JJ -> searchDeezer("dj jedag jedug remix", limit = 15)
                else -> emptyList()
            }
        }
        val combined = radioTask.await() + deezerTask.await() + itunesTask.await()
        deduplicateAndEnrich(combined).filter { !isSpamTrack(it) }.take(limit)
    }

    private suspend fun searchDeezer(query: String, limit: Int): List<Track> = try {
        val encoded = URLEncoder.encode(query, StandardCharsets.UTF_8.name())
        val raw = http.getString("https://api.deezer.com/search?q=$encoded&limit=$limit", timeoutMs = 4500L)
            ?: return emptyList()
        val data = json.parseToJsonElement(raw).jsonObject["data"]?.jsonArray ?: return emptyList()
        data.mapNotNull { parseDeezerTrack(it.jsonObject) }
    } catch (e: CancellationException) {
        throw e
    } catch (_: Exception) {
        emptyList()
    }

    private suspend fun fetchDeezerChart(limit: Int): List<Track> = try {
        val raw = http.getString("https://api.deezer.com/chart/0/tracks?limit=$limit", timeoutMs = 4500L)
            ?: return emptyList()
        val data = json.parseToJsonElement(raw).jsonObject["data"]?.jsonArray ?: return emptyList()
        data.mapIndexedNotNull { idx, elem ->
            parseDeezerTrack(elem.jsonObject)?.copy(viralScore = (limit - idx).toFloat())
        }
    } catch (e: CancellationException) {
        throw e
    } catch (_: Exception) {
        emptyList()
    }

    private fun parseDeezerTrack(obj: kotlinx.serialization.json.JsonObject): Track? {
        val id = obj["id"]?.jsonPrimitive?.contentOrNull ?: return null
        val title = obj["title"]?.jsonPrimitive?.contentOrNull?.trim().orEmpty()
        val artist = obj["artist"]?.jsonObject?.get("name")?.jsonPrimitive?.contentOrNull?.trim().orEmpty()
        if (title.isBlank() || artist.isBlank()) return null
        val duration = obj["duration"]?.jsonPrimitive?.intOrNull ?: 0
        if (duration in 1..59) return null
        val albumObj = obj["album"]?.jsonObject
        val album = albumObj?.get("title")?.jsonPrimitive?.contentOrNull.orEmpty()
        val cover = albumObj?.get("cover_big")?.jsonPrimitive?.contentOrNull
            ?: albumObj?.get("cover_medium")?.jsonPrimitive?.contentOrNull
            ?: ""
        val rank = obj["rank"]?.jsonPrimitive?.intOrNull ?: 0
        val explicit = obj["explicit_lyrics"]?.jsonPrimitive?.contentOrNull?.equals("true", ignoreCase = true) == true
        val (primary, featured) = TextNormalizer.splitArtists(artist, title)
        return Track(
            id = "dz_$id",
            title = title,
            artist = artist,
            artworkUrl = cover,
            album = album,
            durationSec = duration,
            source = "deezer",
            deezerRank = rank,
            primaryArtist = primary,
            featuredArtists = featured,
            viralScore = (rank / 100_000f).coerceIn(0f, 10f),
            isExplicit = explicit,
        )
    }

    private suspend fun searchItunes(query: String, country: String, limit: Int): List<Track> = try {
        val encoded = URLEncoder.encode(query, StandardCharsets.UTF_8.name())
        val raw = http.getString(
            "https://itunes.apple.com/search?term=$encoded&country=$country&media=music&entity=song&limit=$limit",
            timeoutMs = 4500L,
        ) ?: return emptyList()
        val results = json.parseToJsonElement(raw).jsonObject["results"]?.jsonArray ?: return emptyList()
        results.mapNotNull { elem ->
            val obj = elem.jsonObject
            val id = obj["trackId"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
            val title = obj["trackName"]?.jsonPrimitive?.contentOrNull?.trim().orEmpty()
            val artist = obj["artistName"]?.jsonPrimitive?.contentOrNull?.trim().orEmpty()
            if (title.isBlank() || artist.isBlank()) return@mapNotNull null
            val durSec = (obj["trackTimeMillis"]?.jsonPrimitive?.intOrNull ?: 0) / 1000
            if (durSec in 1..59) return@mapNotNull null
            val artwork = obj["artworkUrl100"]?.jsonPrimitive?.contentOrNull.orEmpty()
                .replace("100x100bb", "500x500bb")
            val album = obj["collectionName"]?.jsonPrimitive?.contentOrNull.orEmpty()
            val genre = obj["primaryGenreName"]?.jsonPrimitive?.contentOrNull.orEmpty()
            if (genre.equals("Karaoke", ignoreCase = true)) return@mapNotNull null
            val year = obj["releaseDate"]?.jsonPrimitive?.contentOrNull?.take(4)?.toIntOrNull() ?: 0
            val explicit = obj["trackExplicitness"]?.jsonPrimitive?.contentOrNull?.equals("explicit", ignoreCase = true) == true
            val (primary, featured) = TextNormalizer.splitArtists(artist, title)
            Track(
                id = "itunes_${country}_$id",
                title = title,
                artist = artist,
                artworkUrl = artwork,
                album = album,
                durationSec = durSec,
                genre = genre,
                source = "itunes",
                sourceCountry = country,
                releaseYear = year,
                primaryArtist = primary,
                featuredArtists = featured,
                isExplicit = explicit,
            )
        }
    } catch (e: CancellationException) {
        throw e
    } catch (_: Exception) {
        emptyList()
    }

    private suspend fun fetchItunesTopSongs(country: String, limit: Int): List<Track> = try {
        val raw = http.getString(
            "https://itunes.apple.com/$country/rss/topsongs/limit=$limit/json",
            timeoutMs = 4500L,
        ) ?: return emptyList()
        val entries = json.parseToJsonElement(raw).jsonObject["feed"]?.jsonObject?.get("entry")?.jsonArray
            ?: return emptyList()
        entries.mapIndexedNotNull { idx, elem ->
            val obj = elem.jsonObject
            val id = obj["id"]?.jsonObject?.get("attributes")?.jsonObject?.get("im:id")?.jsonPrimitive?.contentOrNull
                ?: return@mapIndexedNotNull null
            val title = obj["im:name"]?.jsonObject?.get("label")?.jsonPrimitive?.contentOrNull?.trim().orEmpty()
            val artist = obj["im:artist"]?.jsonObject?.get("label")?.jsonPrimitive?.contentOrNull?.trim().orEmpty()
            if (title.isBlank() || artist.isBlank()) return@mapIndexedNotNull null
            val artwork = obj["im:image"]?.jsonArray?.lastOrNull()?.jsonObject?.get("label")?.jsonPrimitive?.contentOrNull
                .orEmpty().replace(Regex("""\d+x\d+bb"""), "500x500bb")
            val album = obj["im:collection"]?.jsonObject?.get("im:name")?.jsonObject?.get("label")?.jsonPrimitive?.contentOrNull.orEmpty()
            val genre = obj["category"]?.jsonObject?.get("attributes")?.jsonObject?.get("label")?.jsonPrimitive?.contentOrNull.orEmpty()
            val (primary, featured) = TextNormalizer.splitArtists(artist, title)
            Track(
                id = "itunes_rss_${country}_$id",
                title = title,
                artist = artist,
                artworkUrl = artwork,
                album = album,
                genre = genre,
                source = "itunes_rss",
                sourceCountry = country,
                primaryArtist = primary,
                featuredArtists = featured,
                viralScore = (limit - idx).toFloat(),
            )
        }
    } catch (e: CancellationException) {
        throw e
    } catch (_: Exception) {
        emptyList()
    }

    private fun deduplicateAndEnrich(raw: List<Track>): List<Track> {
        val grouped = linkedMapOf<String, Track>()
        for (track in raw) {
            val classified = TrackDnaClassifier.classify(track)
            val key = classified.canonicalKey
            val existing = grouped[key]
            if (existing == null) {
                grouped[key] = classified
            } else {
                grouped[key] = existing.copy(
                    artworkUrl = existing.artworkUrl.ifBlank { classified.artworkUrl },
                    durationSec = if (existing.durationSec >= 60) existing.durationSec else classified.durationSec,
                    youtubeVideoId = existing.youtubeVideoId ?: classified.youtubeVideoId,
                    jiosaavnId = existing.jiosaavnId ?: classified.jiosaavnId,
                    deezerRank = maxOf(existing.deezerRank, classified.deezerRank),
                    sourceCount = existing.sourceCount + 1,
                    viralScore = maxOf(existing.viralScore, classified.viralScore),
                )
            }
        }
        return grouped.values.toList()
    }

    private fun isSpamTrack(track: Track): Boolean {
        val text = "${track.title} ${track.artist}".lowercase()
        return SPAM_REGEX.containsMatchIn(text)
    }

    companion object {
        private val SPAM_REGEX = Regex(
            """\b(?:karaoke|minus\s*one|tribute\s*to|originally\s*performed|made\s*famous\s*by|in\s*the\s*style\s*of|lullaby|ringtone|fancam|1\s*hour|full\s*album|reaction)\b""",
            RegexOption.IGNORE_CASE,
        )
    }
}
