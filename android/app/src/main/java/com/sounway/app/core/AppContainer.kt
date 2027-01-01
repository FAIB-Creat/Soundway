package com.sounway.app.core

import android.content.Context
import coil.ImageLoader
import coil.disk.DiskCache
import coil.memory.MemoryCache
import com.sounway.app.data.local.AudioCacheManager
import com.sounway.app.data.local.LibraryRepository
import com.sounway.app.data.local.SoundwayDatabase
import com.sounway.app.data.remote.AndroidNetworkStateProvider
import com.sounway.app.data.remote.CatalogClient
import com.sounway.app.data.remote.HttpClients
import com.sounway.app.data.remote.JioSaavnClient
import com.sounway.app.data.remote.LrclibClient
import com.sounway.app.data.remote.PipedInvidiousClient
import com.sounway.app.data.remote.SoundCloudClient
import com.sounway.app.data.remote.YouTubeMusicClient
import com.sounway.app.domain.lyrics.LrclibLyricsProvider
import com.sounway.app.domain.lyrics.LyricsRepository
import com.sounway.app.domain.queue.SmartQueueEngine
import com.sounway.app.domain.resolver.AudioResolver
import com.sounway.app.domain.resolver.CircuitBreaker
import com.sounway.app.playback.SoundwayPlayerController
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch
import kotlinx.serialization.json.Json
import java.io.File

class AppContainer(context: Context) {
    private val appContext = context.applicationContext
    private val appScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    val json: Json = Json {
        ignoreUnknownKeys = true
        isLenient = true
        encodeDefaults = true
    }

    val httpClient = HttpClients.createSharedClient()
    val networkState = AndroidNetworkStateProvider(appContext)
    val settingsStore = SettingsStore(appContext, json)
    val database = SoundwayDatabase.build(appContext)
    val libraryRepository = LibraryRepository(database, json)
    val audioCacheManager = AudioCacheManager(appContext, AudioCacheManager.DEFAULT_CACHE_CAP_MB)

    val imageLoader: ImageLoader = ImageLoader.Builder(appContext)
        .okHttpClient(httpClient)
        .allowRgb565(true)
        .crossfade(false)
        .memoryCache {
            MemoryCache.Builder(appContext)
                .maxSizePercent(0.15)
                .build()
        }
        .diskCache {
            DiskCache.Builder()
                .directory(File(appContext.cacheDir, "soundway_image_cache"))
                .maxSizeBytes(40L * 1024L * 1024L)
                .build()
        }
        .build()

    val circuitBreaker = CircuitBreaker(
        onEwmaUpdated = { snapshot ->
            appScope.launch {
                settingsStore.saveProviderEwma(snapshot)
            }
        },
    )

    val jioSaavnClient = JioSaavnClient(httpClient, json)
    val youTubeMusicClient = YouTubeMusicClient(httpClient, json)
    val soundCloudClient = SoundCloudClient(httpClient, json)
    val pipedInvidiousClient = PipedInvidiousClient(httpClient, json, circuitBreaker)
    val lrclibClient = LrclibClient(httpClient, json)

    val catalogClient = CatalogClient(httpClient, json, jioSaavnClient, youTubeMusicClient)
    val lyricsProvider = LrclibLyricsProvider(lrclibClient)
    val lyricsRepository = LyricsRepository(lyricsProvider, database.lyricsCacheDao(), json)
    val smartQueueEngine = SmartQueueEngine()
    val pendingExternalLink = MutableStateFlow<String?>(null)

    val audioResolver = AudioResolver(
        circuitBreaker = circuitBreaker,
        networkState = networkState,
        jioSaavnClient = jioSaavnClient,
        youTubeMusicClient = youTubeMusicClient,
        soundCloudClient = soundCloudClient,
        pipedInvidiousClient = pipedInvidiousClient,
        scope = appScope,
    )

    val playerController = SoundwayPlayerController(
        context = appContext,
        settingsStore = settingsStore,
        libraryRepository = libraryRepository,
        audioCacheManager = audioCacheManager,
        networkState = networkState,
        audioResolver = audioResolver,
        lyricsRepository = lyricsRepository,
        catalogClient = catalogClient,
        smartQueueEngine = smartQueueEngine,
    )

    init {
        appScope.launch {
            val saved = settingsStore.currentSettings()
            circuitBreaker.seedEwma(saved.providerEwmaMs)
            smartQueueEngine.updateContentFilters(saved.skipAiContent, saved.explicitMode)
        }
    }

    fun buildDiagnosticsSnapshot(cacheCapMb: Int): DiagnosticsSnapshot {
        val pb = playerController.state.value
        return DiagnosticsSnapshot(
            isOnline = networkState.isOnline(),
            isMetered = networkState.isCellularOrMetered(),
            cacheUsedBytes = audioCacheManager.usedBytes(),
            cacheCapMb = cacheCapMb,
            providerEwmaMs = circuitBreaker.snapshotEwma(),
            activeBucket = smartQueueEngine.getActiveBucket(),
            playedKeysCount = smartQueueEngine.getPlayedKeysSnapshot().size,
            activeProvider = pb.activeProvider,
            cachedPlayback = pb.cachedPlayback,
        )
    }
}
