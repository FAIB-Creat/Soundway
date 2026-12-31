package com.sounway.app.data.remote

import com.sounway.app.core.CandidateStream
import com.sounway.app.core.TextNormalizer
import com.sounway.app.core.Track
import com.sounway.app.domain.resolver.IdentityMatcher
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonObject
import okhttp3.OkHttpClient

class YouTubeMusicClient(
    private val http: OkHttpClient,
    private val json: Json,
) {
    private val ytmSearchUrl = "https://music.youtube.com/youtubei/v1/search?prettyPrint=false"
    private val ytmNextUrl = "https://music.youtube.com/youtubei/v1/next?prettyPrint=false"
    private val ytPlayerUrl = "https://www.youtube.com/youtubei/v1/player?prettyPrint=false"

    private data class InnertubeClientConfig(
        val clientName: String,
        val clientVersion: String,
        val userAgent: String,
        val androidSdkVersion: Int? = null,
    )

    private val playerClients = listOf(
        InnertubeClientConfig(
            clientName = "ANDROID_VR",
            clientVersion = "1.61.48",
            userAgent = "com.google.android.apps.youtube.vr.oculus/1.61.48 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip",
            androidSdkVersion = 32,
        ),
        InnertubeClientConfig(
            clientName = "IOS",
            clientVersion = "20.10.4",
            userAgent = "com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)",
        ),
        InnertubeClientConfig(
            clientName = "ANDROID",
            clientVersion = "20.10.38",
            userAgent = "com.google.android.youtube/20.10.38 (Linux; U; Android 14) gzip",
            androidSdkVersion = 34,
        ),
    )

    suspend fun searchTracks(query: String, limit: Int = 20): List<Track> = try {
        val body = buildJsonObject {
            putJsonObject("context") {
                putJsonObject("client") {
                    put("clientName", "WEB_REMIX")
                    put("clientVersion", "1.20250303.01.00")
                    put("hl", "id")
                    put("gl", "ID")
                }
            }
            put("query", query.trim())
            put("params", "EgWKAQIIAWoMEAMQBBAJEAoQBRAV")
        }.toString()

        val raw = http.postJson(
            ytmSearchUrl,
            body,
            headers = mapOf(
                "Origin" to "https://music.youtube.com",
                "Referer" to "https://music.youtube.com/",
            ),
            timeoutMs = 5000L,
        ) ?: return emptyList()

        val parsed = mutableListOf<Track>()
        val seenIds = mutableSetOf<String>()
        collectMusicItems(json.parseToJsonElement(raw), parsed, seenIds, limit)
        parsed
    } catch (e: CancellationException) {
        throw e
    } catch (_: Exception) {
        emptyList()
    }

    suspend fun fetchRadioNextTracks(videoId: String, limit: Int = 20): List<Track> {
        return try {
            val cleanId = videoId.trim()
            if (!VIDEO_ID_REGEX.matches(cleanId)) return emptyList()
            val body = buildJsonObject {
                putJsonObject("context") {
                    putJsonObject("client") {
                        put("clientName", "WEB_REMIX")
                        put("clientVersion", "1.20250303.01.00")
                        put("hl", "id")
                        put("gl", "ID")
                    }
                }
                put("videoId", cleanId)
                put("playlistId", "RDAMVM$cleanId")
                put("isAudioOnly", true)
            }.toString()

            val raw = http.postJson(
                ytmNextUrl,
                body,
                headers = mapOf(
                    "Origin" to "https://music.youtube.com",
                    "Referer" to "https://music.youtube.com/",
                ),
                timeoutMs = 5000L,
            ) ?: return emptyList()

            val results = mutableListOf<Track>()
            val seen = mutableSetOf(cleanId)
            collectPlaylistPanelItems(json.parseToJsonElement(raw), results, seen, limit)
            results
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            emptyList()
        }
    }

    suspend fun resolveByVideoId(
        videoId: String,
        expected: Track,
        allowMuxedFallback: Boolean = false,
        excludeUrls: Set<String> = emptySet(),
    ): List<CandidateStream> {
        val cleanId = videoId.trim()
        if (!VIDEO_ID_REGEX.matches(cleanId)) return emptyList()
        val started = System.currentTimeMillis()
        for (client in playerClients) {
            try {
                val body = buildJsonObject {
                    putJsonObject("context") {
                        putJsonObject("client") {
                            put("clientName", client.clientName)
                            put("clientVersion", client.clientVersion)
                            put("hl", "en")
                            put("gl", "ID")
                            client.androidSdkVersion?.let { put("androidSdkVersion", it) }
                        }
                    }
                    put("videoId", cleanId)
                    put("contentCheckOk", true)
                    put("racyCheckOk", true)
                }.toString()

                val raw = http.postJson(
                    ytPlayerUrl,
                    body,
                    headers = mapOf("User-Agent" to client.userAgent),
                    timeoutMs = 4500L,
                ) ?: continue

                val root = json.parseToJsonElement(raw).jsonObject
                val status = root["playabilityStatus"]?.jsonObject?.get("status")?.jsonPrimitive?.contentOrNull
                if (status != "OK") continue

                val details = root["videoDetails"]?.jsonObject ?: continue
                val vidTitle = details["title"]?.jsonPrimitive?.contentOrNull.orEmpty()
                val vidAuthor = details["author"]?.jsonPrimitive?.contentOrNull.orEmpty()
                val vidDurSec = details["lengthSeconds"]?.jsonPrimitive?.contentOrNull?.toIntOrNull() ?: 0

                val match = IdentityMatcher.evaluate(expected, vidTitle, vidAuthor, vidDurSec)
                if (!match.accepted) return emptyList()

                val streamingData = root["streamingData"]?.jsonObject ?: continue
                val adaptive = streamingData["adaptiveFormats"]?.jsonArray ?: JsonArray(emptyList())
                val formats = streamingData["formats"]?.jsonArray ?: JsonArray(emptyList())

                val elapsed = System.currentTimeMillis() - started
                val candidates = extractAudioCandidates(
                    adaptiveFormats = adaptive,
                    muxedFormats = formats,
                    matchedTitle = vidTitle,
                    matchedArtist = vidAuthor,
                    durationSec = vidDurSec,
                    mirror = "ytm_${client.clientName.lowercase()}",
                    latencyMs = elapsed,
                    allowMuxedFallback = allowMuxedFallback,
                ).filterNot { it.url in excludeUrls }
                    .filter { IdentityMatcher.isSignedGoogleVideoUrlValid(it.url) }

                if (candidates.isNotEmpty()) return candidates
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                continue
            }
        }
        return emptyList()
    }

    suspend fun resolveTrack(
        expected: Track,
        allowMuxedFallback: Boolean = false,
        excludeUrls: Set<String> = emptySet(),
    ): List<CandidateStream> {
        val coreTitle = TextNormalizer.extractCoreTitle(expected.title)
        val (primaryArtist, _) = TextNormalizer.splitArtists(expected.artist, expected.title)
        val query = "$primaryArtist $coreTitle".trim()
        val searchHits = searchTracks(query, limit = 8)
        val ranked = searchHits.mapNotNull { hit ->
            val vid = hit.youtubeVideoId ?: return@mapNotNull null
            val res = IdentityMatcher.evaluate(expected, hit.title, hit.artist, hit.durationSec)
            if (!res.accepted) null else vid to res.score
        }.sortedByDescending { it.second }

        for ((vid, _) in ranked.take(3)) {
            val streams = resolveByVideoId(vid, expected, allowMuxedFallback, excludeUrls)
            if (streams.isNotEmpty()) return streams
        }
        return emptyList()
    }

    private fun extractAudioCandidates(
        adaptiveFormats: JsonArray,
        muxedFormats: JsonArray,
        matchedTitle: String,
        matchedArtist: String,
        durationSec: Int,
        mirror: String,
        latencyMs: Long,
        allowMuxedFallback: Boolean,
    ): List<CandidateStream> {
        val m4a = mutableListOf<CandidateStream>()
        val opus = mutableListOf<CandidateStream>()
        val muxed = mutableListOf<CandidateStream>()

        adaptiveFormats.forEach { elem ->
            val obj = elem.jsonObject
            val itag = obj["itag"]?.jsonPrimitive?.intOrNull ?: return@forEach
            val url = obj["url"]?.jsonPrimitive?.contentOrNull?.takeIf { it.startsWith("https://") }
                ?: return@forEach
            val bitrate = (obj["bitrate"]?.jsonPrimitive?.intOrNull ?: 128_000) / 1000
            when (itag) {
                140 -> m4a.add(
                    CandidateStream(
                        url = url,
                        provider = "youtube",
                        mirror = mirror,
                        bitrateKbps = bitrate.coerceIn(64, 192),
                        mimeType = "audio/mp4",
                        durationSec = durationSec,
                        matchedTitle = matchedTitle,
                        matchedArtist = matchedArtist,
                        headers = HttpClients.headersForAudioHost(url),
                        latencyMs = latencyMs,
                    ),
                )
                250, 251 -> opus.add(
                    CandidateStream(
                        url = url,
                        provider = "youtube",
                        mirror = mirror,
                        bitrateKbps = bitrate.coerceIn(48, 192),
                        mimeType = "audio/webm",
                        durationSec = durationSec,
                        matchedTitle = matchedTitle,
                        matchedArtist = matchedArtist,
                        headers = HttpClients.headersForAudioHost(url),
                        latencyMs = latencyMs,
                    ),
                )
            }
        }

        if (allowMuxedFallback && m4a.isEmpty() && opus.isEmpty()) {
            muxedFormats.forEach { elem ->
                val obj = elem.jsonObject
                val itag = obj["itag"]?.jsonPrimitive?.intOrNull ?: return@forEach
                val url = obj["url"]?.jsonPrimitive?.contentOrNull?.takeIf { it.startsWith("https://") }
                    ?: return@forEach
                if (itag == 18) {
                    muxed.add(
                        CandidateStream(
                            url = url,
                            provider = "youtube",
                            mirror = mirror,
                            bitrateKbps = 96,
                            mimeType = "video/mp4",
                            durationSec = durationSec,
                            matchedTitle = matchedTitle,
                            matchedArtist = matchedArtist,
                            headers = HttpClients.headersForAudioHost(url),
                            latencyMs = latencyMs,
                            isMuxedFallback = true,
                        ),
                    )
                }
            }
        }

        return m4a + opus.sortedByDescending { it.bitrateKbps } + muxed
    }

    private fun collectMusicItems(
        element: JsonElement,
        out: MutableList<Track>,
        seen: MutableSet<String>,
        limit: Int,
    ) {
        if (out.size >= limit) return
        when (element) {
            is JsonArray -> element.forEach { collectMusicItems(it, out, seen, limit) }
            is JsonObject -> {
                val renderer = element["musicResponsiveListItemRenderer"]?.jsonObject
                if (renderer != null) {
                    val vid = renderer["playlistItemData"]?.jsonObject
                        ?.get("videoId")?.jsonPrimitive?.contentOrNull
                        ?: renderer["overlay"]?.jsonObject
                            ?.get("musicItemThumbnailOverlayRenderer")?.jsonObject
                            ?.get("content")?.jsonObject
                            ?.get("musicPlayButtonRenderer")?.jsonObject
                            ?.get("playNavigationEndpoint")?.jsonObject
                            ?.get("watchEndpoint")?.jsonObject
                            ?.get("videoId")?.jsonPrimitive?.contentOrNull
                    if (vid != null && VIDEO_ID_REGEX.matches(vid) && seen.add(vid)) {
                        val flexCols = renderer["flexColumns"]?.jsonArray
                        val title = extractRunsText(
                            flexCols?.getOrNull(0)?.jsonObject
                                ?.get("musicResponsiveListItemFlexColumnRenderer")?.jsonObject
                                ?.get("text")?.jsonObject,
                        )
                        val metaRuns = flexCols?.getOrNull(1)?.jsonObject
                            ?.get("musicResponsiveListItemFlexColumnRenderer")?.jsonObject
                            ?.get("text")?.jsonObject
                            ?.get("runs")?.jsonArray
                        val metaText = metaRuns?.mapNotNull { it.jsonObject["text"]?.jsonPrimitive?.contentOrNull }
                            ?.joinToString("").orEmpty()
                        val parts = metaText.split("•").map { it.trim() }.filter { it.isNotEmpty() }
                        val artist = parts.firstOrNull {
                            !it.equals("Song", ignoreCase = true) &&
                                !it.equals("Video", ignoreCase = true) &&
                                !it.equals("Lagu", ignoreCase = true)
                        }.orEmpty().ifBlank { "YouTube Music" }
                        val durPart = parts.lastOrNull { DURATION_REGEX.matches(it) }.orEmpty()
                        val durSec = parseDuration(durPart)
                        if (title.isNotBlank() && (durSec == 0 || durSec >= 60)) {
                            val (primary, featured) = TextNormalizer.splitArtists(artist, title)
                            out.add(
                                Track(
                                    id = "ytm_$vid",
                                    title = title,
                                    artist = artist,
                                    artworkUrl = "https://i.ytimg.com/vi/$vid/hqdefault.jpg",
                                    durationSec = durSec,
                                    source = "youtube",
                                    youtubeVideoId = vid,
                                    primaryArtist = primary,
                                    featuredArtists = featured,
                                ),
                            )
                        }
                    }
                    return
                }
                element.values.forEach { collectMusicItems(it, out, seen, limit) }
            }
            else -> Unit
        }
    }

    private fun collectPlaylistPanelItems(
        element: JsonElement,
        out: MutableList<Track>,
        seen: MutableSet<String>,
        limit: Int,
    ) {
        if (out.size >= limit) return
        when (element) {
            is JsonArray -> element.forEach { collectPlaylistPanelItems(it, out, seen, limit) }
            is JsonObject -> {
                val renderer = element["playlistPanelVideoRenderer"]?.jsonObject
                if (renderer != null) {
                    val vid = renderer["videoId"]?.jsonPrimitive?.contentOrNull
                    if (vid != null && VIDEO_ID_REGEX.matches(vid) && seen.add(vid)) {
                        val title = extractRunsText(renderer["title"]?.jsonObject)
                        val artist = extractRunsText(renderer["shortBylineText"]?.jsonObject)
                            .split("•").firstOrNull()?.trim().orEmpty()
                        val durText = extractRunsText(renderer["lengthText"]?.jsonObject)
                        val durSec = parseDuration(durText)
                        if (title.isNotBlank() && artist.isNotBlank() && (durSec == 0 || durSec >= 60)) {
                            val (primary, featured) = TextNormalizer.splitArtists(artist, title)
                            out.add(
                                Track(
                                    id = "ytm_$vid",
                                    title = title,
                                    artist = artist,
                                    artworkUrl = "https://i.ytimg.com/vi/$vid/hqdefault.jpg",
                                    durationSec = durSec,
                                    source = "youtube",
                                    youtubeVideoId = vid,
                                    primaryArtist = primary,
                                    featuredArtists = featured,
                                ),
                            )
                        }
                    }
                    return
                }
                element.values.forEach { collectPlaylistPanelItems(it, out, seen, limit) }
            }
            else -> Unit
        }
    }

    private fun extractRunsText(obj: JsonObject?): String =
        obj?.get("runs")?.jsonArray
            ?.mapNotNull { it.jsonObject["text"]?.jsonPrimitive?.contentOrNull }
            ?.joinToString("")
            ?.trim()
            .orEmpty()

    private fun parseDuration(raw: String): Int {
        val parts = raw.trim().split(":").mapNotNull { it.toIntOrNull() }
        return when (parts.size) {
            2 -> parts[0] * 60 + parts[1]
            3 -> parts[0] * 3600 + parts[1] * 60 + parts[2]
            else -> 0
        }
    }

    companion object {
        private val VIDEO_ID_REGEX = Regex("""^[a-zA-Z0-9_-]{11}$""")
        private val DURATION_REGEX = Regex("""^\d{1,2}:\d{2}(?::\d{2})?$""")
    }
}
