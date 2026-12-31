package com.sounway.app

import com.sounway.app.core.CandidateStream
import com.sounway.app.core.LanguageBucket
import com.sounway.app.core.Track
import com.sounway.app.data.remote.NetworkStateProvider
import com.sounway.app.data.remote.SoundCloudClient
import com.sounway.app.domain.resolver.AudioProviderSource
import com.sounway.app.domain.resolver.AudioResolver
import com.sounway.app.domain.resolver.CircuitBreaker
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import okhttp3.OkHttpClient
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class AudioResolverTest {

    private val onlineNetwork = object : NetworkStateProvider {
        override fun isOnline(): Boolean = true
        override fun isCellularOrMetered(): Boolean = false
    }

    @Test
    fun soundCloudSelectsProgressiveAndRejectsHlsAndPreviews() {
        val json = Json { ignoreUnknownKeys = true }
        val client = SoundCloudClient(OkHttpClient(), json)
        val transcodings = json.parseToJsonElement(
            """
            [
              {
                "url": "https://api-v2.soundcloud.com/media/1/stream/hls",
                "format": {"protocol": "hls", "mime_type": "audio/mpeg"}
              },
              {
                "url": "https://api-v2.soundcloud.com/media/2/preview/progressive",
                "format": {"protocol": "progressive", "mime_type": "audio/mpeg"}
              },
              {
                "url": "https://api-v2.soundcloud.com/media/3/stream/progressive",
                "format": {"protocol": "progressive", "mime_type": "audio/mpeg"}
              }
            ]
            """.trimIndent(),
        ).jsonArray

        val selected = client.selectProgressiveTranscodingUrl(transcodings)
        assertEquals("https://api-v2.soundcloud.com/media/3/stream/progressive", selected)
    }

    @Test
    fun parallelRaceReturnsFastWinnerImmediately() = runTest {
        val breaker = CircuitBreaker()
        val fastSource = object : AudioProviderSource {
            override val name = "fast"
            override suspend fun resolve(track: Track, preferLowBitrate: Boolean, excludeUrls: Set<String>): List<CandidateStream> {
                delay(20L)
                return listOf(
                    CandidateStream(
                        url = "https://aac.saavncdn.com/fast.m4a",
                        provider = "fast",
                        mirror = "fast",
                    ),
                )
            }
        }
        val slowSource = object : AudioProviderSource {
            override val name = "slow"
            override suspend fun resolve(track: Track, preferLowBitrate: Boolean, excludeUrls: Set<String>): List<CandidateStream> {
                delay(5000L)
                return listOf(
                    CandidateStream(
                        url = "https://aac.saavncdn.com/slow.m4a",
                        provider = "slow",
                        mirror = "slow",
                    ),
                )
            }
        }

        val resolver = AudioResolver(
            circuitBreaker = breaker,
            networkState = onlineNetwork,
            customSources = listOf(slowSource, fastSource),
            scope = this,
        )
        val track = Track(
            id = "r1",
            title = "Satu Bulan",
            artist = "Bernadya",
            durationSec = 200,
            languageBucket = LanguageBucket.INDO,
        )
        val resolved = resolver.resolve(track)
        assertNotNull(resolved)
        assertEquals("https://aac.saavncdn.com/fast.m4a", resolved?.primary?.url)
    }

    @Test
    fun circuitBreakerIgnoresCancellationAndResetsWhenAllOpen() {
        var now = 1000L
        val breaker = CircuitBreaker(failureThreshold = 3, cooldownMs = 60_000L, clockMs = { now })

        repeat(5) {
            breaker.recordFailure("p1", CancellationException("cancelled"))
        }
        assertTrue(breaker.isAvailable("p1"))

        repeat(3) { breaker.recordFailure("p1", RuntimeException("timeout")) }
        repeat(3) { breaker.recordFailure("p2", RuntimeException("502")) }
        val reset = breaker.ensureAtLeastOneAvailable(listOf("p1", "p2"))
        assertEquals(2, reset.size)
        assertTrue(breaker.isAvailable("p1"))
    }

    @Test
    fun failoverExcludesFailedUrlAndProvider() = runTest {
        val breaker = CircuitBreaker()
        val p1 = object : AudioProviderSource {
            override val name = "p1"
            override suspend fun resolve(track: Track, preferLowBitrate: Boolean, excludeUrls: Set<String>) = listOf(
                CandidateStream("https://aac.saavncdn.com/bad.m4a", "p1", "m1"),
            )
        }
        val p2 = object : AudioProviderSource {
            override val name = "p2"
            override suspend fun resolve(track: Track, preferLowBitrate: Boolean, excludeUrls: Set<String>) = listOf(
                CandidateStream("https://aac.saavncdn.com/good.m4a", "p2", "m2"),
            )
        }
        val resolver = AudioResolver(
            circuitBreaker = breaker,
            networkState = onlineNetwork,
            customSources = listOf(p1, p2),
            scope = this,
        )
        val track = Track("r2", "Lantas", "Juicy Luicy", durationSec = 234, languageBucket = LanguageBucket.INDO)
        val failover = resolver.resolve(
            track = track,
            excludeUrls = setOf("https://aac.saavncdn.com/bad.m4a"),
            excludeProviders = setOf("p1"),
            forceFresh = true,
        )
        assertNotNull(failover)
        assertEquals("https://aac.saavncdn.com/good.m4a", failover?.primary?.url)

        val exhausted = resolver.resolve(
            track = track,
            excludeUrls = setOf("https://aac.saavncdn.com/bad.m4a", "https://aac.saavncdn.com/good.m4a"),
            excludeProviders = setOf("p1", "p2"),
            forceFresh = true,
        )
        assertNull(exhausted)
    }
}
