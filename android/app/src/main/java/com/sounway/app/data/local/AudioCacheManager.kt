package com.sounway.app.data.local

import android.content.Context
import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import androidx.media3.database.StandaloneDatabaseProvider
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.cache.CacheDataSource
import androidx.media3.datasource.cache.LeastRecentlyUsedCacheEvictor
import androidx.media3.datasource.cache.SimpleCache
import java.io.File

@OptIn(UnstableApi::class)
class AudioCacheManager(
    context: Context,
    cacheCapMb: Int = DEFAULT_CACHE_CAP_MB,
) {
    private val cacheDir: File = File(context.cacheDir, "soundway_audio_cache").apply {
        if (!exists()) mkdirs()
    }
    private val databaseProvider = StandaloneDatabaseProvider(context)
    private val evictor = LeastRecentlyUsedCacheEvictor(cacheCapMb.coerceIn(50, 500) * 1024L * 1024L)
    val simpleCache: SimpleCache = SimpleCache(cacheDir, evictor, databaseProvider)

    fun buildCacheDataSourceFactory(upstreamFactory: DataSource.Factory): CacheDataSource.Factory =
        CacheDataSource.Factory()
            .setCache(simpleCache)
            .setUpstreamDataSourceFactory(upstreamFactory)
            .setFlags(CacheDataSource.FLAG_IGNORE_CACHE_ON_ERROR)

    fun usedBytes(): Long = runCatching { simpleCache.cacheSpace }.getOrDefault(0L)

    fun isCached(cacheKey: String, minBytes: Long = 128 * 1024L): Boolean = runCatching {
        simpleCache.getCachedBytes(cacheKey, 0L, minBytes) >= minBytes
    }.getOrDefault(false)

    fun clearCache() {
        runCatching {
            simpleCache.keys.toList().forEach { key ->
                simpleCache.removeResource(key)
            }
        }
    }

    fun release() {
        runCatching { simpleCache.release() }
    }

    companion object {
        const val DEFAULT_CACHE_CAP_MB = 150
    }
}
