package com.sounway.app.data.remote

import com.sounway.app.core.TextNormalizer
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import okhttp3.OkHttpClient
import java.net.URLEncoder
import java.nio.charset.StandardCharsets

@Serializable
data class LrclibRecord(
    val id: Long = 0L,
    val trackName: String? = null,
    val artistName: String? = null,
    val albumName: String? = null,
    val duration: Double? = null,
    val instrumental: Boolean = false,
    val plainLyrics: String? = null,
    val syncedLyrics: String? = null,
)

class LrclibClient(
    private val http: OkHttpClient,
    private val json: Json,
) {
    private val baseUrl = "https://lrclib.net/api"

    suspend fun getExact(
        title: String,
        artist: String,
        durationSec: Int,
    ): LrclibRecord? = try {
        val coreTitle = TextNormalizer.extractCoreTitle(title)
        val (primaryArtist, _) = TextNormalizer.splitArtists(artist, title)
        val qTitle = URLEncoder.encode(coreTitle, StandardCharsets.UTF_8.name())
        val qArtist = URLEncoder.encode(primaryArtist.ifBlank { artist }, StandardCharsets.UTF_8.name())
        val durQuery = if (durationSec >= 45) "&duration=$durationSec" else ""
        val raw = http.getString(
            "$baseUrl/get?track_name=$qTitle&artist_name=$qArtist$durQuery",
            headers = mapOf("User-Agent" to "Soundway/5.0.0 (Android)"),
            timeoutMs = 4000L,
        ) ?: return null
        json.decodeFromString<LrclibRecord>(raw)
    } catch (e: CancellationException) {
        throw e
    } catch (_: Exception) {
        null
    }

    suspend fun search(
        title: String,
        artist: String,
    ): List<LrclibRecord> = try {
        val coreTitle = TextNormalizer.extractCoreTitle(title)
        val (primaryArtist, _) = TextNormalizer.splitArtists(artist, title)
        val qTitle = URLEncoder.encode(coreTitle, StandardCharsets.UTF_8.name())
        val qArtist = URLEncoder.encode(primaryArtist.ifBlank { artist }, StandardCharsets.UTF_8.name())
        val raw = http.getString(
            "$baseUrl/search?track_name=$qTitle&artist_name=$qArtist",
            headers = mapOf("User-Agent" to "Soundway/5.0.0 (Android)"),
            timeoutMs = 4000L,
        ) ?: return emptyList()
        json.decodeFromString<List<LrclibRecord>>(raw)
    } catch (e: CancellationException) {
        throw e
    } catch (_: Exception) {
        emptyList()
    }
}
