package com.sounway.app.data.remote

import com.sounway.app.core.CandidateStream
import com.sounway.app.core.TextNormalizer
import com.sounway.app.core.Track
import com.sounway.app.domain.resolver.IdentityMatcher
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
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

class SoundCloudClient(
    private val http: OkHttpClient,
    private val json: Json,
) {
    private val mutex = Mutex()
    private var cachedClientId: String? = null
    private var clientIdExpiresAtMs: Long = 0L

    suspend fun resolveTrack(
        expected: Track,
        excludeUrls: Set<String> = emptySet(),
    ): List<CandidateStream> {
        val started = System.currentTimeMillis()
        return try {
            val clientId = getClientId() ?: return emptyList()
            val coreTitle = TextNormalizer.extractCoreTitle(expected.title)
            val (primaryArtist, _) = TextNormalizer.splitArtists(expected.artist, expected.title)
            val query = "$primaryArtist $coreTitle".trim()
            val encoded = URLEncoder.encode(query, StandardCharsets.UTF_8.name())
            val raw = http.getString(
                "https://api-v2.soundcloud.com/search/tracks?q=$encoded&client_id=$clientId&limit=10",
                headers = mapOf("Referer" to "https://soundcloud.com/"),
                timeoutMs = 4500L,
            ) ?: return emptyList()

            val collection = json.parseToJsonElement(raw).jsonObject["collection"]?.jsonArray
                ?: return emptyList()
            val elapsed = System.currentTimeMillis() - started
            val results = mutableListOf<CandidateStream>()

            for (elem in collection) {
                val obj = elem.jsonObject
                val candidate = unwrapProgressiveCandidate(obj, clientId, expected, elapsed)
                if (candidate != null && candidate.url !in excludeUrls) {
                    results.add(candidate)
                    if (results.size >= 2) break
                }
            }
            results
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            emptyList()
        }
    }

    internal fun selectProgressiveTranscodingUrl(transcodings: JsonArray): String? {
        for (item in transcodings) {
            val obj = item.jsonObject
            val format = obj["format"]?.jsonObject ?: continue
            val protocol = format["protocol"]?.jsonPrimitive?.contentOrNull?.lowercase().orEmpty()
            val mimeType = format["mime_type"]?.jsonPrimitive?.contentOrNull?.lowercase().orEmpty()
            val transcodingUrl = obj["url"]?.jsonPrimitive?.contentOrNull.orEmpty()
            if (protocol != "progressive") continue
            if (!mimeType.contains("mpeg")) continue
            if (transcodingUrl.contains("/preview", ignoreCase = true) ||
                transcodingUrl.contains(".m3u8", ignoreCase = true)
            ) {
                continue
            }
            if (transcodingUrl.startsWith("https://")) {
                return transcodingUrl
            }
        }
        return null
    }

    private suspend fun unwrapProgressiveCandidate(
        obj: JsonObject,
        clientId: String,
        expected: Track,
        latencyMs: Long,
    ): CandidateStream? {
        val policy = obj["policy"]?.jsonPrimitive?.contentOrNull.orEmpty()
        if (policy.equals("SNIP", ignoreCase = true) || policy.equals("BLOCK", ignoreCase = true)) {
            return null
        }
        val title = obj["title"]?.jsonPrimitive?.contentOrNull.orEmpty()
        val artist = obj["user"]?.jsonObject?.get("username")?.jsonPrimitive?.contentOrNull.orEmpty()
        val durationMs = obj["duration"]?.jsonPrimitive?.intOrNull ?: 0
        val fullDurationMs = obj["full_duration"]?.jsonPrimitive?.intOrNull ?: durationMs
        val durationSec = durationMs / 1000
        if (fullDurationMs > 60_000 && durationMs < 55_000) return null

        val precheck = IdentityMatcher.evaluate(expected, title, artist, durationSec)
        if (!precheck.accepted) return null

        val transcodings = obj["media"]?.jsonObject?.get("transcodings")?.jsonArray ?: return null
        val progressiveEndpoint = selectProgressiveTranscodingUrl(transcodings) ?: return null

        val authParam = obj["track_authorization"]?.jsonPrimitive?.contentOrNull.orEmpty()
        val sep = if (progressiveEndpoint.contains("?")) "&" else "?"
        val resolveUrl = buildString {
            append(progressiveEndpoint)
            append(sep)
            append("client_id=")
            append(URLEncoder.encode(clientId, StandardCharsets.UTF_8.name()))
            if (authParam.isNotBlank()) {
                append("&track_authorization=")
                append(URLEncoder.encode(authParam, StandardCharsets.UTF_8.name()))
            }
        }

        val unwrappedRaw = http.getString(
            resolveUrl,
            headers = mapOf("Referer" to "https://soundcloud.com/"),
            timeoutMs = 3500L,
        ) ?: return null

        val finalUrl = json.parseToJsonElement(unwrappedRaw).jsonObject["url"]?.jsonPrimitive?.contentOrNull
            ?: return null
        if (!finalUrl.startsWith("https://")) return null
        if (IdentityMatcher.isPreviewOrBlockedStreamUrl(finalUrl)) return null

        return CandidateStream(
            url = finalUrl,
            provider = "soundcloud",
            mirror = "api-v2.soundcloud.com",
            bitrateKbps = 128,
            mimeType = "audio/mpeg",
            durationSec = durationSec,
            matchedTitle = title,
            matchedArtist = artist,
            headers = HttpClients.headersForAudioHost(finalUrl),
            latencyMs = latencyMs,
        )
    }

    private suspend fun getClientId(): String? = mutex.withLock {
        val now = System.currentTimeMillis()
        if (!cachedClientId.isNullOrBlank() && now < clientIdExpiresAtMs) {
            return cachedClientId
        }
        try {
            val html = http.getString("https://soundcloud.com", timeoutMs = 4000L) ?: return null
            val scripts = Regex("""https://a-v2\.sndcdn\.com/assets/[^"'\s>]+\.js""")
                .findAll(html)
                .map { it.value }
                .toList()
                .asReversed()
                .take(5)
            val idRegex = Regex("""client_id\s*[:=]\s*["']([a-zA-Z0-9]{24,40})["']""")
            for (scriptUrl in scripts) {
                val js = http.getString(scriptUrl, timeoutMs = 3500L) ?: continue
                val match = idRegex.find(js)?.groupValues?.getOrNull(1)
                if (!match.isNullOrBlank()) {
                    cachedClientId = match
                    clientIdExpiresAtMs = now + 12 * 60 * 60 * 1000L
                    return match
                }
            }
            null
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            null
        }
    }
}
