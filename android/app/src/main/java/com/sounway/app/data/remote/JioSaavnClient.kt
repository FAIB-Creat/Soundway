package com.sounway.app.data.remote

import com.sounway.app.core.CandidateStream
import com.sounway.app.core.TextNormalizer
import com.sounway.app.core.Track
import com.sounway.app.domain.resolver.IdentityMatcher
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.OkHttpClient
import java.net.URLEncoder
import java.nio.charset.StandardCharsets

class JioSaavnClient(
    private val http: OkHttpClient,
    private val json: Json,
) {
    private val baseUrl = "https://saavn.sumit.co/api"

    suspend fun searchTracks(query: String, limit: Int = 20): List<Track> = try {
        val encoded = URLEncoder.encode(query.trim(), StandardCharsets.UTF_8.name())
        val raw = http.getString("$baseUrl/search/songs?query=$encoded&limit=$limit", timeoutMs = 4500L)
            ?: return emptyList()
        val root = json.parseToJsonElement(raw).jsonObject
        val results = root["data"]?.jsonObject?.get("results")?.jsonArray ?: return emptyList()
        results.mapNotNull { parseTrack(it.jsonObject) }
    } catch (e: CancellationException) {
        throw e
    } catch (_: Exception) {
        emptyList()
    }

    suspend fun resolveById(
        songId: String,
        expected: Track,
        preferLowBitrate: Boolean,
    ): CandidateStream? {
        val started = System.currentTimeMillis()
        return try {
            val encoded = URLEncoder.encode(songId.trim(), StandardCharsets.UTF_8.name())
            val raw = http.getString("$baseUrl/songs/$encoded", timeoutMs = 3800L) ?: return null
            val root = json.parseToJsonElement(raw).jsonObject
            val arr = root["data"]?.jsonArray ?: return null
            val obj = arr.firstOrNull()?.jsonObject ?: return null
            buildCandidate(obj, expected, preferLowBitrate, System.currentTimeMillis() - started)
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            null
        }
    }

    suspend fun resolveTrack(
        expected: Track,
        preferLowBitrate: Boolean,
        excludeUrls: Set<String> = emptySet(),
    ): List<CandidateStream> {
        val started = System.currentTimeMillis()
        return try {
            val coreTitle = TextNormalizer.extractCoreTitle(expected.title)
            val (primaryArtist, _) = TextNormalizer.splitArtists(expected.artist, expected.title)
            val query = "$coreTitle $primaryArtist".trim()
            val encoded = URLEncoder.encode(query, StandardCharsets.UTF_8.name())
            val raw = http.getString("$baseUrl/search/songs?query=$encoded&limit=8", timeoutMs = 4200L)
                ?: return emptyList()
            val root = json.parseToJsonElement(raw).jsonObject
            val results = root["data"]?.jsonObject?.get("results")?.jsonArray ?: return emptyList()
            val elapsed = System.currentTimeMillis() - started
            results.mapNotNull { elem ->
                val obj = elem.jsonObject
                buildCandidate(obj, expected, preferLowBitrate, elapsed)
            }
                .filterNot { it.url in excludeUrls }
                .sortedByDescending { it.bitrateKbps }
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            emptyList()
        }
    }

    private fun buildCandidate(
        obj: JsonObject,
        expected: Track,
        preferLowBitrate: Boolean,
        latencyMs: Long,
    ): CandidateStream? {
        val title = decodeHtml(obj["name"]?.jsonPrimitive?.contentOrNull.orEmpty())
        val artist = decodeHtml(extractArtists(obj))
        val duration = obj["duration"]?.jsonPrimitive?.intOrNull ?: 0
        val downloadUrls = obj["downloadUrl"]?.jsonArray ?: return null
        val (url, bitrate) = pickDownloadUrl(downloadUrls, preferLowBitrate) ?: return null
        val match = IdentityMatcher.evaluate(expected, title, artist, duration, url)
        if (!match.accepted) return null
        return CandidateStream(
            url = url,
            provider = "jiosaavn",
            mirror = "saavn.sumit.co",
            bitrateKbps = bitrate,
            mimeType = "audio/mp4",
            durationSec = duration,
            matchedTitle = title,
            matchedArtist = artist,
            headers = HttpClients.headersForAudioHost(url),
            latencyMs = latencyMs,
        )
    }

    private fun pickDownloadUrl(urls: JsonArray, preferLowBitrate: Boolean): Pair<String, Int>? {
        val options = urls.mapNotNull { elem ->
            val obj = elem.jsonObject
            val url = obj["url"]?.jsonPrimitive?.contentOrNull?.takeIf { it.startsWith("https://") }
                ?: return@mapNotNull null
            val qualityRaw = obj["quality"]?.jsonPrimitive?.contentOrNull.orEmpty()
            val kbps = Regex("""(\d+)""").find(qualityRaw)?.groupValues?.getOrNull(1)?.toIntOrNull() ?: 96
            url to kbps
        }
        if (options.isEmpty()) return null
        return if (preferLowBitrate) {
            options.firstOrNull { it.second in 64..100 }
                ?: options.minByOrNull { it.second }
        } else {
            options.firstOrNull { it.second in 140..192 }
                ?: options.firstOrNull { it.second >= 128 }
                ?: options.maxByOrNull { it.second }
        }
    }

    private fun parseTrack(obj: JsonObject): Track? {
        val id = obj["id"]?.jsonPrimitive?.contentOrNull ?: return null
        val title = decodeHtml(obj["name"]?.jsonPrimitive?.contentOrNull.orEmpty())
        val artist = decodeHtml(extractArtists(obj))
        if (title.isBlank() || artist.isBlank()) return null
        val duration = obj["duration"]?.jsonPrimitive?.intOrNull ?: 0
        if (duration in 1..59) return null
        val album = decodeHtml(obj["album"]?.jsonObject?.get("name")?.jsonPrimitive?.contentOrNull.orEmpty())
        val artwork = obj["image"]?.jsonArray?.lastOrNull()?.jsonObject?.get("url")?.jsonPrimitive?.contentOrNull.orEmpty()
        val year = obj["year"]?.jsonPrimitive?.intOrNull ?: 0
        val (primary, featured) = TextNormalizer.splitArtists(artist, title)
        return Track(
            id = "saavn_$id",
            title = title,
            artist = artist,
            artworkUrl = artwork,
            album = album,
            durationSec = duration,
            source = "jiosaavn",
            jiosaavnId = id,
            releaseYear = year,
            primaryArtist = primary,
            featuredArtists = featured,
        )
    }

    private fun extractArtists(obj: JsonObject): String {
        val primaryList = obj["artists"]?.jsonObject?.get("primary")?.jsonArray
        if (primaryList != null && primaryList.isNotEmpty()) {
            val joined = primaryList.mapNotNull { it.jsonObject["name"]?.jsonPrimitive?.contentOrNull }
                .joinToString(", ")
            if (joined.isNotBlank()) return joined
        }
        return obj["primaryArtists"]?.jsonPrimitive?.contentOrNull.orEmpty()
    }

    private fun decodeHtml(raw: String): String =
        raw.replace("&amp;", "&")
            .replace("&quot;", "\"")
            .replace("&#039;", "'")
            .replace("&#x27;", "'")
            .replace("&lt;", "<")
            .replace("&gt;", ">")
            .trim()
}
