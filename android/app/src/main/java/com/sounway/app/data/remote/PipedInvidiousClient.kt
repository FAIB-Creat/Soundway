package com.sounway.app.data.remote

import com.sounway.app.core.CandidateStream
import com.sounway.app.core.Track
import com.sounway.app.domain.resolver.CircuitBreaker
import com.sounway.app.domain.resolver.IdentityMatcher
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.OkHttpClient
import java.net.URLEncoder
import java.nio.charset.StandardCharsets

class PipedInvidiousClient(
    private val http: OkHttpClient,
    private val json: Json,
    private val circuitBreaker: CircuitBreaker,
) {
    private val pipedMirrors = listOf(
        "https://api.piped.private.coffee",
        "https://pipedapi.kavin.rocks",
        "https://pipedapi.adminforge.de",
    )

    private val invidiousMirrors = listOf(
        "https://invidious.fdn.fr",
        "https://inv.nadeko.net",
        "https://yewtu.be",
    )

    suspend fun resolveFallback(
        videoId: String?,
        expected: Track,
        excludeUrls: Set<String> = emptySet(),
    ): List<CandidateStream> {
        val targetId = videoId ?: searchVideoId(expected) ?: return emptyList()
        val orderedPiped = circuitBreaker.ensureAtLeastOneAvailable(pipedMirrors)
        for (mirror in orderedPiped) {
            val started = System.currentTimeMillis()
            try {
                val raw = http.getString("$mirror/streams/$targetId", timeoutMs = 3500L)
                if (raw.isNullOrBlank()) {
                    circuitBreaker.recordFailure(mirror)
                    continue
                }
                val root = json.parseToJsonElement(raw).jsonObject
                val title = root["title"]?.jsonPrimitive?.contentOrNull.orEmpty()
                val uploader = root["uploader"]?.jsonPrimitive?.contentOrNull.orEmpty()
                val duration = root["duration"]?.jsonPrimitive?.intOrNull ?: 0
                val match = IdentityMatcher.evaluate(expected, title, uploader, duration)
                if (!match.accepted) return emptyList()

                val streams = root["audioStreams"]?.jsonArray.orEmpty()
                val candidates = streams.mapNotNull { elem ->
                    val obj = elem.jsonObject
                    val url = obj["url"]?.jsonPrimitive?.contentOrNull?.takeIf { it.startsWith("https://") }
                        ?: return@mapNotNull null
                    if (url in excludeUrls) return@mapNotNull null
                    if (!IdentityMatcher.isSignedGoogleVideoUrlValid(url)) return@mapNotNull null
                    val mime = obj["mimeType"]?.jsonPrimitive?.contentOrNull.orEmpty()
                    val bitrate = (obj["bitrate"]?.jsonPrimitive?.intOrNull ?: 128_000) / 1000
                    CandidateStream(
                        url = url,
                        provider = "piped",
                        mirror = mirror,
                        bitrateKbps = bitrate.coerceIn(48, 192),
                        mimeType = if (mime.contains("mp4")) "audio/mp4" else "audio/webm",
                        durationSec = duration,
                        matchedTitle = title,
                        matchedArtist = uploader,
                        headers = HttpClients.headersForAudioHost(url),
                        latencyMs = System.currentTimeMillis() - started,
                    )
                }.sortedByDescending { if (it.mimeType == "audio/mp4") it.bitrateKbps + 50 else it.bitrateKbps }

                if (candidates.isNotEmpty()) {
                    circuitBreaker.recordSuccess(mirror, System.currentTimeMillis() - started)
                    return candidates
                }
                circuitBreaker.recordFailure(mirror)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                circuitBreaker.recordFailure(mirror, e)
            }
        }

        val orderedInvidious = circuitBreaker.ensureAtLeastOneAvailable(invidiousMirrors)
        for (mirror in orderedInvidious) {
            val started = System.currentTimeMillis()
            try {
                val raw = http.getString("$mirror/api/v1/videos/$targetId", timeoutMs = 3500L)
                if (raw.isNullOrBlank()) {
                    circuitBreaker.recordFailure(mirror)
                    continue
                }
                val root = json.parseToJsonElement(raw).jsonObject
                val title = root["title"]?.jsonPrimitive?.contentOrNull.orEmpty()
                val author = root["author"]?.jsonPrimitive?.contentOrNull.orEmpty()
                val duration = root["lengthSeconds"]?.jsonPrimitive?.intOrNull ?: 0
                val match = IdentityMatcher.evaluate(expected, title, author, duration)
                if (!match.accepted) return emptyList()

                val formats = root["adaptiveFormats"]?.jsonArray.orEmpty()
                val candidates = formats.mapNotNull { elem ->
                    val obj = elem.jsonObject
                    val type = obj["type"]?.jsonPrimitive?.contentOrNull.orEmpty()
                    if (!type.startsWith("audio/")) return@mapNotNull null
                    val url = obj["url"]?.jsonPrimitive?.contentOrNull?.takeIf { it.startsWith("https://") }
                        ?: return@mapNotNull null
                    if (url in excludeUrls) return@mapNotNull null
                    if (!IdentityMatcher.isSignedGoogleVideoUrlValid(url)) return@mapNotNull null
                    val bitrate = (obj["bitrate"]?.jsonPrimitive?.contentOrNull?.toIntOrNull() ?: 128_000) / 1000
                    CandidateStream(
                        url = url,
                        provider = "invidious",
                        mirror = mirror,
                        bitrateKbps = bitrate.coerceIn(48, 192),
                        mimeType = if (type.contains("mp4")) "audio/mp4" else "audio/webm",
                        durationSec = duration,
                        matchedTitle = title,
                        matchedArtist = author,
                        headers = HttpClients.headersForAudioHost(url),
                        latencyMs = System.currentTimeMillis() - started,
                    )
                }.sortedByDescending { if (it.mimeType == "audio/mp4") it.bitrateKbps + 50 else it.bitrateKbps }

                if (candidates.isNotEmpty()) {
                    circuitBreaker.recordSuccess(mirror, System.currentTimeMillis() - started)
                    return candidates
                }
                circuitBreaker.recordFailure(mirror)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                circuitBreaker.recordFailure(mirror, e)
            }
        }
        return emptyList()
    }

    private suspend fun searchVideoId(expected: Track): String? {
        val q = URLEncoder.encode("${expected.artist} ${expected.title}", StandardCharsets.UTF_8.name())
        val mirror = circuitBreaker.ensureAtLeastOneAvailable(pipedMirrors).firstOrNull() ?: return null
        return try {
            val raw = http.getString("$mirror/search?q=$q&filter=music_songs", timeoutMs = 3000L) ?: return null
            val items = json.parseToJsonElement(raw).jsonObject["items"]?.jsonArray ?: return null
            items.mapNotNull { elem ->
                val obj = elem.jsonObject
                val title = obj["title"]?.jsonPrimitive?.contentOrNull.orEmpty()
                val uploader = obj["uploaderName"]?.jsonPrimitive?.contentOrNull.orEmpty()
                val duration = obj["duration"]?.jsonPrimitive?.intOrNull ?: 0
                val url = obj["url"]?.jsonPrimitive?.contentOrNull.orEmpty()
                val vid = Regex("""[?&]v=([a-zA-Z0-9_-]{11})""").find(url)?.groupValues?.getOrNull(1)
                    ?: return@mapNotNull null
                val res = IdentityMatcher.evaluate(expected, title, uploader, duration)
                if (!res.accepted) null else vid to res.score
            }.maxByOrNull { it.second }?.first
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            null
        }
    }
}
