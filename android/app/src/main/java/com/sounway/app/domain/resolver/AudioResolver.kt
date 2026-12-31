package com.sounway.app.domain.resolver

import com.sounway.app.core.CandidateStream
import com.sounway.app.core.LanguageBucket
import com.sounway.app.core.ResolvedAudio
import com.sounway.app.core.Track
import com.sounway.app.data.remote.JioSaavnClient
import com.sounway.app.data.remote.NetworkStateProvider
import com.sounway.app.data.remote.PipedInvidiousClient
import com.sounway.app.data.remote.SoundCloudClient
import com.sounway.app.data.remote.YouTubeMusicClient
import com.sounway.app.domain.queue.TrackDnaClassifier
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.launch
import java.util.concurrent.ConcurrentHashMap

interface AudioProviderSource {
    val name: String
    suspend fun resolve(
        track: Track,
        preferLowBitrate: Boolean,
        excludeUrls: Set<String>,
    ): List<CandidateStream>
}

class AudioResolver(
    private val circuitBreaker: CircuitBreaker,
    private val networkState: NetworkStateProvider,
    private val jioSaavnClient: JioSaavnClient? = null,
    private val youTubeMusicClient: YouTubeMusicClient? = null,
    private val soundCloudClient: SoundCloudClient? = null,
    private val pipedInvidiousClient: PipedInvidiousClient? = null,
    private val customSources: List<AudioProviderSource>? = null,
    private val scope: CoroutineScope = CoroutineScope(SupervisorJob()),
) {
    private val cache = ConcurrentHashMap<String, ResolvedAudio>()

    suspend fun resolve(
        track: Track,
        dataSaverEnabled: Boolean = false,
        excludeUrls: Set<String> = emptySet(),
        excludeProviders: Set<String> = emptySet(),
        forceFresh: Boolean = false,
        onBackupsReady: ((List<CandidateStream>) -> Unit)? = null,
    ): ResolvedAudio? {
        val cacheKey = track.cacheKey
        if (!forceFresh && excludeUrls.isEmpty() && excludeProviders.isEmpty()) {
            cache[cacheKey]?.let { cached ->
                if (IdentityMatcher.isSignedGoogleVideoUrlValid(cached.primary.url) &&
                    !IdentityMatcher.isPreviewOrBlockedStreamUrl(cached.primary.url)
                ) {
                    return cached
                } else {
                    cache.remove(cacheKey)
                }
            }
        }

        val preferLowBitrate = dataSaverEnabled || networkState.isCellularOrMetered()
        val classified = if (track.languageBucket == LanguageBucket.UNKNOWN) {
            TrackDnaClassifier.classify(track)
        } else {
            track
        }

        val providers = buildProvidersForBucket(classified, excludeProviders)
        if (providers.isEmpty()) return null

        val availableNames = circuitBreaker.ensureAtLeastOneAvailable(providers.map { it.name })
        val orderedProviders = availableNames.mapNotNull { name -> providers.firstOrNull { it.name == name } }

        val winner = raceFirstWinner(
            track = classified,
            providers = orderedProviders,
            preferLowBitrate = preferLowBitrate,
            excludeUrls = excludeUrls,
            onBackupsReady = onBackupsReady,
        )

        if (winner != null) {
            val resolved = ResolvedAudio(
                trackCacheKey = cacheKey,
                primary = winner,
                backups = emptyList(),
            )
            cache[cacheKey] = resolved
            return resolved
        }

        if (customSources == null && pipedInvidiousClient != null && "piped" !in excludeProviders) {
            val fallbackStarted = System.currentTimeMillis()
            val piped = pipedInvidiousClient.resolveFallback(
                videoId = classified.youtubeVideoId,
                expected = classified,
                excludeUrls = excludeUrls,
            )
            val best = piped.firstOrNull { IdentityMatcher.isSignedGoogleVideoUrlValid(it.url) }
            if (best != null) {
                circuitBreaker.recordSuccess("piped", System.currentTimeMillis() - fallbackStarted)
                val resolved = ResolvedAudio(
                    trackCacheKey = cacheKey,
                    primary = best,
                    backups = piped.drop(1).take(3),
                )
                cache[cacheKey] = resolved
                return resolved
            }
        }

        if (customSources == null && youTubeMusicClient != null && "youtube_muxed" !in excludeProviders) {
            val muxed = youTubeMusicClient.resolveTrack(
                expected = classified,
                allowMuxedFallback = true,
                excludeUrls = excludeUrls,
            ).firstOrNull { IdentityMatcher.isSignedGoogleVideoUrlValid(it.url) }
            if (muxed != null) {
                val resolved = ResolvedAudio(
                    trackCacheKey = cacheKey,
                    primary = muxed,
                    backups = emptyList(),
                )
                cache[cacheKey] = resolved
                return resolved
            }
        }

        return null
    }

    fun evictCached(track: Track) {
        cache.remove(track.cacheKey)
    }

    fun evictUrl(url: String) {
        cache.entries.removeIf { it.value.primary.url == url }
    }

    private suspend fun raceFirstWinner(
        track: Track,
        providers: List<AudioProviderSource>,
        preferLowBitrate: Boolean,
        excludeUrls: Set<String>,
        onBackupsReady: ((List<CandidateStream>) -> Unit)?,
    ): CandidateStream? {
        val resultChannel = Channel<Pair<AudioProviderSource, List<CandidateStream>>>(providers.size)

        val jobs = providers.map { source ->
            scope.launch {
                val started = System.currentTimeMillis()
                try {
                    val candidates = source.resolve(track, preferLowBitrate, excludeUrls)
                        .filter {
                            !IdentityMatcher.isPreviewOrBlockedStreamUrl(it.url) &&
                                IdentityMatcher.isSignedGoogleVideoUrlValid(it.url) &&
                                it.url !in excludeUrls
                        }
                    if (candidates.isNotEmpty()) {
                        circuitBreaker.recordSuccess(source.name, System.currentTimeMillis() - started)
                        resultChannel.trySend(source to candidates)
                    } else {
                        circuitBreaker.recordFailure(source.name)
                        resultChannel.trySend(source to emptyList())
                    }
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    circuitBreaker.recordFailure(source.name, e)
                    resultChannel.trySend(source to emptyList())
                }
            }
        }

        var winner: CandidateStream? = null
        val collectedBackups = mutableListOf<CandidateStream>()
        var remaining = providers.size

        try {
            while (remaining > 0) {
                val (_, list) = resultChannel.receive()
                remaining--
                if (list.isNotEmpty()) {
                    winner = list.first()
                    collectedBackups.addAll(list.drop(1))
                    break
                }
            }
        } catch (e: CancellationException) {
            jobs.forEach { it.cancel() }
            resultChannel.close()
            throw e
        }

        if (winner != null) {
            if (onBackupsReady != null) {
                val left = remaining
                val primaryUrl = winner.url
                scope.launch {
                    val backups = collectedBackups.toMutableList()
                    repeat(left) {
                        val extra = resultChannel.receiveCatching().getOrNull()?.second.orEmpty()
                        backups.addAll(extra)
                    }
                    resultChannel.close()
                    val distinctBackups = backups
                        .filterNot { it.url == primaryUrl }
                        .distinctBy { it.url }
                        .take(3)
                    cache[track.cacheKey]?.let { existing ->
                        cache[track.cacheKey] = existing.copy(backups = distinctBackups)
                    }
                    if (distinctBackups.isNotEmpty()) {
                        onBackupsReady(distinctBackups)
                    }
                }
            } else {
                jobs.forEach { it.cancel() }
                resultChannel.close()
            }
        } else {
            jobs.forEach { it.cancel() }
            resultChannel.close()
        }

        return winner
    }

    private fun buildProvidersForBucket(
        track: Track,
        excludeProviders: Set<String>,
    ): List<AudioProviderSource> {
        if (customSources != null) {
            return customSources.filterNot { it.name in excludeProviders }
        }

        val sources = mutableListOf<AudioProviderSource>()
        val ytm = youTubeMusicClient
        val saavn = jioSaavnClient
        val sc = soundCloudClient

        val vid = track.youtubeVideoId?.takeIf { it.isNotBlank() }
        if (vid != null && ytm != null && "youtube_id" !in excludeProviders) {
            sources.add(object : AudioProviderSource {
                override val name = "youtube_id"
                override suspend fun resolve(
                    track: Track,
                    preferLowBitrate: Boolean,
                    excludeUrls: Set<String>,
                ) = ytm.resolveByVideoId(vid, track, allowMuxedFallback = false, excludeUrls = excludeUrls)
            })
        }

        val sid = track.jiosaavnId?.takeIf { it.isNotBlank() }
        if (sid != null && saavn != null && "jiosaavn_id" !in excludeProviders) {
            sources.add(object : AudioProviderSource {
                override val name = "jiosaavn_id"
                override suspend fun resolve(
                    track: Track,
                    preferLowBitrate: Boolean,
                    excludeUrls: Set<String>,
                ) = listOfNotNull(saavn.resolveById(sid, track, preferLowBitrate))
            })
        }

        val isWestern = track.languageBucket == LanguageBucket.WESTERN
        if (isWestern) {
            if (saavn != null && "jiosaavn" !in excludeProviders) {
                sources.add(object : AudioProviderSource {
                    override val name = "jiosaavn"
                    override suspend fun resolve(
                        track: Track,
                        preferLowBitrate: Boolean,
                        excludeUrls: Set<String>,
                    ) = saavn.resolveTrack(track, preferLowBitrate, excludeUrls)
                })
            }
            if (ytm != null && "youtube" !in excludeProviders) {
                sources.add(object : AudioProviderSource {
                    override val name = "youtube"
                    override suspend fun resolve(
                        track: Track,
                        preferLowBitrate: Boolean,
                        excludeUrls: Set<String>,
                    ) = ytm.resolveTrack(track, allowMuxedFallback = false, excludeUrls = excludeUrls)
                })
            }
        } else {
            if (ytm != null && "youtube" !in excludeProviders) {
                sources.add(object : AudioProviderSource {
                    override val name = "youtube"
                    override suspend fun resolve(
                        track: Track,
                        preferLowBitrate: Boolean,
                        excludeUrls: Set<String>,
                    ) = ytm.resolveTrack(track, allowMuxedFallback = false, excludeUrls = excludeUrls)
                })
            }
            if (saavn != null && "jiosaavn" !in excludeProviders) {
                sources.add(object : AudioProviderSource {
                    override val name = "jiosaavn"
                    override suspend fun resolve(
                        track: Track,
                        preferLowBitrate: Boolean,
                        excludeUrls: Set<String>,
                    ) = saavn.resolveTrack(track, preferLowBitrate, excludeUrls)
                })
            }
            if (sc != null && "soundcloud" !in excludeProviders) {
                sources.add(object : AudioProviderSource {
                    override val name = "soundcloud"
                    override suspend fun resolve(
                        track: Track,
                        preferLowBitrate: Boolean,
                        excludeUrls: Set<String>,
                    ) = sc.resolveTrack(track, excludeUrls)
                })
            }
        }

        return sources
    }
}
