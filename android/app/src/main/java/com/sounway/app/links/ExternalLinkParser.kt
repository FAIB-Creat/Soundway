package com.sounway.app.links

import java.net.URI
import java.net.URLDecoder
import java.nio.charset.StandardCharsets
import java.util.Locale

enum class ExternalLinkPlatform(val label: String) {
    SPOTIFY("Spotify"),
    APPLE_MUSIC("Apple Music"),
    YOUTUBE_MUSIC("YouTube Music"),
}

enum class ExternalLinkKind {
    TRACK,
    PLAYLIST,
    ALBUM,
    ARTIST,
}

data class ParsedExternalLink(
    val platform: ExternalLinkPlatform,
    val kind: ExternalLinkKind,
    val id: String,
    val searchQuery: String,
    val rawUrl: String,
)

object ExternalLinkParser {

    private val URL_REGEX = Regex("""https?://[^\s]+""", RegexOption.IGNORE_CASE)
    private val YOUTUBE_ID_REGEX = Regex("""^[a-zA-Z0-9_-]{11}$""")
    private val PLAYLIST_ID_REGEX = Regex("""^[a-zA-Z0-9_-]{10,64}$""")

    fun parse(rawInput: String): ParsedExternalLink? {
        val candidate = URL_REGEX.find(rawInput.trim())?.value ?: return null
        val cleanedUrl = candidate.trimEnd('.', ',', ')', ']', ';')
        val uri = runCatching { URI(cleanedUrl) }.getOrNull() ?: return null
        val host = uri.host?.lowercase(Locale.ROOT)?.removePrefix("www.") ?: return null
        val pathSegments = uri.path.orEmpty()
            .split("/")
            .map { decode(it).trim() }
            .filter { it.isNotEmpty() }
        val queryParams = parseQueryParams(uri.rawQuery.orEmpty())

        return when {
            host == "open.spotify.com" -> parseSpotify(pathSegments, cleanedUrl)
            host == "music.apple.com" -> parseAppleMusic(pathSegments, queryParams, cleanedUrl)
            host == "music.youtube.com" || host == "youtube.com" || host == "m.youtube.com" ->
                parseYouTube(pathSegments, queryParams, cleanedUrl)
            host == "youtu.be" -> parseYoutuBe(pathSegments, queryParams, cleanedUrl)
            else -> null
        }
    }

    private fun parseSpotify(segments: List<String>, rawUrl: String): ParsedExternalLink? {
        val normalized = if (segments.firstOrNull()?.startsWith("intl-") == true) {
            segments.drop(1)
        } else {
            segments
        }
        val type = normalized.getOrNull(0)?.lowercase(Locale.ROOT) ?: return null
        val id = normalized.getOrNull(1)?.takeIf { it.isNotBlank() } ?: return null
        val kind = when (type) {
            "track" -> ExternalLinkKind.TRACK
            "playlist" -> ExternalLinkKind.PLAYLIST
            "album" -> ExternalLinkKind.ALBUM
            "artist" -> ExternalLinkKind.ARTIST
            else -> return null
        }
        return ParsedExternalLink(
            platform = ExternalLinkPlatform.SPOTIFY,
            kind = kind,
            id = id,
            searchQuery = "spotify $type $id",
            rawUrl = rawUrl,
        )
    }

    private fun parseAppleMusic(
        segments: List<String>,
        query: Map<String, String>,
        rawUrl: String,
    ): ParsedExternalLink? {
        if (segments.size < 2) return null
        val offset = if (segments[0].length == 2) 1 else 0
        val type = segments.getOrNull(offset)?.lowercase(Locale.ROOT) ?: return null
        val slug = segments.getOrNull(offset + 1).orEmpty()
        val id = query["i"]?.takeIf { it.isNotBlank() }
            ?: segments.getOrNull(offset + 2)?.takeIf { it.isNotBlank() }
            ?: slug
        if (id.isBlank()) return null

        val kind = when (type) {
            "song" -> ExternalLinkKind.TRACK
            "playlist" -> ExternalLinkKind.PLAYLIST
            "album" -> if (query["i"] != null) ExternalLinkKind.TRACK else ExternalLinkKind.ALBUM
            "artist" -> ExternalLinkKind.ARTIST
            else -> return null
        }
        val readableSlug = slug
            .replace("-", " ")
            .replace("_", " ")
            .trim()
        val searchQuery = if (readableSlug.isNotBlank() && readableSlug != id) {
            readableSlug
        } else {
            "apple music $type $id"
        }
        return ParsedExternalLink(
            platform = ExternalLinkPlatform.APPLE_MUSIC,
            kind = kind,
            id = id,
            searchQuery = searchQuery,
            rawUrl = rawUrl,
        )
    }

    private fun parseYouTube(
        segments: List<String>,
        query: Map<String, String>,
        rawUrl: String,
    ): ParsedExternalLink? {
        val videoId = query["v"]?.takeIf { YOUTUBE_ID_REGEX.matches(it) }
        val playlistId = query["list"]?.takeIf { PLAYLIST_ID_REGEX.matches(it) }
        val firstSegment = segments.firstOrNull()?.lowercase(Locale.ROOT).orEmpty()

        return when {
            videoId != null -> ParsedExternalLink(
                platform = ExternalLinkPlatform.YOUTUBE_MUSIC,
                kind = ExternalLinkKind.TRACK,
                id = videoId,
                searchQuery = videoId,
                rawUrl = rawUrl,
            )
            playlistId != null -> ParsedExternalLink(
                platform = ExternalLinkPlatform.YOUTUBE_MUSIC,
                kind = ExternalLinkKind.PLAYLIST,
                id = playlistId,
                searchQuery = "playlist $playlistId",
                rawUrl = rawUrl,
            )
            firstSegment == "shorts" && segments.getOrNull(1)?.let { YOUTUBE_ID_REGEX.matches(it) } == true -> {
                val id = segments[1]
                ParsedExternalLink(
                    platform = ExternalLinkPlatform.YOUTUBE_MUSIC,
                    kind = ExternalLinkKind.TRACK,
                    id = id,
                    searchQuery = id,
                    rawUrl = rawUrl,
                )
            }
            else -> null
        }
    }

    private fun parseYoutuBe(
        segments: List<String>,
        query: Map<String, String>,
        rawUrl: String,
    ): ParsedExternalLink? {
        val id = segments.firstOrNull()?.takeIf { YOUTUBE_ID_REGEX.matches(it) }
        if (id != null) {
            return ParsedExternalLink(
                platform = ExternalLinkPlatform.YOUTUBE_MUSIC,
                kind = ExternalLinkKind.TRACK,
                id = id,
                searchQuery = id,
                rawUrl = rawUrl,
            )
        }
        val listId = query["list"]?.takeIf { PLAYLIST_ID_REGEX.matches(it) } ?: return null
        return ParsedExternalLink(
            platform = ExternalLinkPlatform.YOUTUBE_MUSIC,
            kind = ExternalLinkKind.PLAYLIST,
            id = listId,
            searchQuery = "playlist $listId",
            rawUrl = rawUrl,
        )
    }

    private fun parseQueryParams(rawQuery: String): Map<String, String> {
        if (rawQuery.isBlank()) return emptyMap()
        return rawQuery.split("&")
            .mapNotNull { pair ->
                val idx = pair.indexOf('=')
                if (idx <= 0) null
                else decode(pair.substring(0, idx)) to decode(pair.substring(idx + 1))
            }
            .toMap()
    }

    private fun decode(raw: String): String = runCatching {
        URLDecoder.decode(raw, StandardCharsets.UTF_8.name())
    }.getOrDefault(raw)
}
