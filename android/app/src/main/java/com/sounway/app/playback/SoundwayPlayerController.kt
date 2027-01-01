package com.sounway.app.playback

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.SystemClock
import androidx.core.content.ContextCompat
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.PlaybackException
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import com.sounway.app.core.CandidateStream
import com.sounway.app.core.ErrorCode
import com.sounway.app.core.PlaybackStatus
import com.sounway.app.core.PlaybackUiState
import com.sounway.app.core.SettingsStore
import com.sounway.app.core.SleepTimerPreset
import com.sounway.app.core.SoundwayError
import com.sounway.app.core.SpeedMode
import com.sounway.app.core.Track
import com.sounway.app.core.WifiQuality
import com.sounway.app.data.local.AudioCacheManager
import com.sounway.app.data.local.LibraryRepository
import com.sounway.app.data.remote.CatalogClient
import com.sounway.app.data.remote.NetworkStateProvider
import com.sounway.app.domain.lyrics.LyricsParser
import com.sounway.app.domain.lyrics.LyricsRepository
import com.sounway.app.domain.queue.SmartQueueEngine
import com.sounway.app.domain.queue.TrackDnaClassifier
import com.sounway.app.domain.resolver.AudioResolver
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class SoundwayPlayerController(
    private val context: Context,
    private val settingsStore: SettingsStore,
    private val libraryRepository: LibraryRepository,
    private val audioCacheManager: AudioCacheManager,
    private val networkState: NetworkStateProvider,
    private val audioResolver: AudioResolver,
    private val lyricsRepository: LyricsRepository,
    private val catalogClient: CatalogClient,
    private val smartQueueEngine: SmartQueueEngine,
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val effectsController = AudioEffectsController()

    private val _state = MutableStateFlow(PlaybackUiState())
    val state: StateFlow<PlaybackUiState> = _state.asStateFlow()

    private var player: ExoPlayer? = null
    private var appVisible: Boolean = true
    private var pendingPreparedMedia: Pair<Track, CandidateStream>? = null

    private var activeResolveJob: Job? = null
    private var progressJob: Job? = null
    private var lyricsJob: Job? = null
    private var refillJob: Job? = null
    private var sleepTimerJob: Job? = null
    private var prepareWatchdogJob: Job? = null
    private var deferredStartupJob: Job? = null

    private var currentCandidates: MutableList<CandidateStream> = mutableListOf()
    private val failedUrlsForTrack = mutableSetOf<String>()
    private val failedProvidersForTrack = mutableSetOf<String>()
    private var didAttemptFreshFailover = false
    private var currentStreamUrl: String = ""
    private var lastTapElapsedMs: Long = 0L
    private var pendingSeekTargetMs: Long = -1L
    private var pendingSeekExpiresMs: Long = 0L
    private var trackStartedAtMs: Long = 0L
    private var playGeneration: Long = 0L

    private val playerListener = object : Player.Listener {
        override fun onAudioSessionIdChanged(audioSessionId: Int) {
            effectsController.bindAudioSession(audioSessionId)
        }

        override fun onIsPlayingChanged(isPlaying: Boolean) {
            val p = player ?: return
            if (_state.value.status == PlaybackStatus.ERROR) return
            if (isPlaying) {
                prepareWatchdogJob?.cancel()
                _state.update {
                    it.copy(
                        status = PlaybackStatus.PLAYING,
                        durationMs = p.duration.coerceAtLeast(0L),
                        error = null,
                    )
                }
                startProgressLoop()
                onAudioActivelyAdvancing()
            } else {
                if (p.playbackState == Player.STATE_READY) {
                    _state.update { it.copy(status = PlaybackStatus.PAUSED) }
                    stopProgressLoop()
                }
            }
        }

        override fun onPlaybackStateChanged(playbackState: Int) {
            val p = player ?: return
            when (playbackState) {
                Player.STATE_BUFFERING -> {
                    if (_state.value.currentTrack != null && _state.value.status != PlaybackStatus.ERROR) {
                        _state.update { it.copy(status = PlaybackStatus.BUFFERING) }
                    }
                }
                Player.STATE_READY -> {
                    prepareWatchdogJob?.cancel()
                    val dur = p.duration.coerceAtLeast(0L)
                    _state.update {
                        it.copy(
                            status = if (p.playWhenReady) PlaybackStatus.PLAYING else PlaybackStatus.PAUSED,
                            durationMs = dur,
                            error = null,
                        )
                    }
                    if (_state.value.chorusOnlyEnabled && p.currentPosition < 5000L && dur >= 90_000L) {
                        val jumpMs = (dur * 0.28).toLong()
                        p.seekTo(jumpMs)
                    }
                    if (p.playWhenReady && appVisible) {
                        startProgressLoop()
                    }
                }
                Player.STATE_ENDED -> {
                    prepareWatchdogJob?.cancel()
                    stopProgressLoop()
                    if (_state.value.sleepTimerPreset == SleepTimerPreset.END_OF_TRACK) {
                        cancelSleepTimer()
                        _state.update { it.copy(status = PlaybackStatus.PAUSED, positionMs = it.durationMs) }
                    } else {
                        val ended = _state.value.currentTrack
                        if (ended != null) {
                            smartQueueEngine.onTrackCompleted(ended)
                            scope.launch(Dispatchers.IO) {
                                settingsStore.saveTasteProfile(smartQueueEngine.getCurrentTasteProfile())
                            }
                        }
                        skipNext(fromAutoAdvance = true)
                    }
                }
                Player.STATE_IDLE -> Unit
            }
        }

        override fun onPlayerError(error: PlaybackException) {
            prepareWatchdogJob?.cancel()
            stopProgressLoop()
            val code = classifyPlaybackException(error)
            handleStreamFailure(code)
        }
    }

    init {
        scope.launch {
            val settings = settingsStore.currentSettings()
            _state.update {
                it.copy(
                    speedMode = settings.speedMode,
                    shuffleEnabled = settings.shuffleEnabled,
                    mixModeEnabled = settings.mixModeEnabled,
                    chorusOnlyEnabled = settings.chorusOnlyEnabled,
                    bassBoostEnabled = settings.bassBoostEnabled,
                    nightComfortEnabled = settings.nightComfortEnabled,
                    volume = settings.volume,
                )
            }
            effectsController.setBassBoost(settings.bassBoostEnabled)
            effectsController.setNightComfort(settings.nightComfortEnabled)
        }
        scope.launch(Dispatchers.IO) {
            val played = libraryRepository.loadPlayedKeys()
            smartQueueEngine.seedPlayedKeys(played)
        }
        scope.launch {
            settingsStore.tasteProfileFlow.collect { smartQueueEngine.updateTasteProfile(it) }
        }
        scope.launch {
            settingsStore.settingsFlow.collect { s ->
                smartQueueEngine.updateLearnedBuckets(s.learnedArtistBuckets)
                smartQueueEngine.updateContentFilters(s.skipAiContent, s.explicitMode)
            }
        }
    }

    fun attachServicePlayer(exoPlayer: ExoPlayer) {
        player?.removeListener(playerListener)
        player = exoPlayer
        exoPlayer.addListener(playerListener)
        exoPlayer.volume = _state.value.volume
        exoPlayer.playbackParameters = PlaybackParameters(
            _state.value.speedMode.speed,
            _state.value.speedMode.pitch,
        )
        if (exoPlayer.audioSessionId > 0) {
            effectsController.bindAudioSession(exoPlayer.audioSessionId)
        }
        pendingPreparedMedia?.let { (track, stream) ->
            pendingPreparedMedia = null
            loadCandidateIntoPlayer(track, stream, playGeneration)
        }
    }

    fun detachServicePlayer() {
        stopProgressLoop()
        prepareWatchdogJob?.cancel()
        player?.removeListener(playerListener)
        player = null
        effectsController.release()
    }

    fun setAppVisible(visible: Boolean) {
        appVisible = visible
        if (visible && _state.value.status == PlaybackStatus.PLAYING) {
            startProgressLoop()
        } else if (!visible) {
            stopProgressLoop()
        }
    }

    fun playTrack(track: Track, newQueue: List<Track>? = null, isManual: Boolean = true) {
        ensureServiceStarted()
        val now = SystemClock.elapsedRealtime()
        val isRapidBurst = (now - lastTapElapsedMs) < BURST_TAP_THRESHOLD_MS
        lastTapElapsedMs = now

        val classified = TrackDnaClassifier.classify(track)
        val prevTrack = _state.value.currentTrack
        if (prevTrack != null && prevTrack.canonicalKey != classified.canonicalKey) {
            val listenedMs = if (trackStartedAtMs > 0L) System.currentTimeMillis() - trackStartedAtMs else 0L
            if (!isManual && listenedMs in 1_000L..12_000L) {
                smartQueueEngine.onTrackSkippedQuickly(prevTrack)
            }
        }

        val updatedQueue = if (newQueue != null) {
            val filtered = newQueue.filterNot { it.canonicalKey == classified.canonicalKey }
            if (isManual) {
                smartQueueEngine.onManualTrackPlay(classified, filtered)
            }
            filtered
        } else if (isManual) {
            smartQueueEngine.onManualTrackPlay(classified, _state.value.queue)
        } else {
            smartQueueEngine.recordPlayed(classified)
            _state.value.queue.filterNot { it.canonicalKey == classified.canonicalKey }
        }

        val updatedHistory = if (prevTrack != null && prevTrack.canonicalKey != classified.canonicalKey) {
            (listOf(prevTrack) + _state.value.history.filterNot { it.canonicalKey == prevTrack.canonicalKey }).take(40)
        } else {
            _state.value.history
        }

        activeResolveJob?.cancel()
        lyricsJob?.cancel()
        prepareWatchdogJob?.cancel()
        deferredStartupJob?.cancel()
        stopProgressLoop()

        player?.stop()
        player?.clearMediaItems()

        currentCandidates.clear()
        failedUrlsForTrack.clear()
        failedProvidersForTrack.clear()
        didAttemptFreshFailover = false
        currentStreamUrl = ""
        pendingSeekTargetMs = -1L
        trackStartedAtMs = System.currentTimeMillis()
        val generation = ++playGeneration

        _state.update {
            it.copy(
                status = PlaybackStatus.LOADING,
                currentTrack = classified,
                queue = updatedQueue,
                history = updatedHistory,
                positionMs = 0L,
                durationMs = (classified.durationSec * 1000L).coerceAtLeast(0L),
                bufferedMs = 0L,
                lyrics = null,
                lyricsLoading = false,
                activeLyricIndex = -1,
                activeLyricLineText = "",
                error = null,
                activeProvider = "",
                cachedPlayback = false,
            )
        }

        scope.launch(Dispatchers.IO) {
            libraryRepository.recordPlayed(classified)
        }

        val debounceMs = if (isRapidBurst) BURST_COALESCE_MS else 0L
        activeResolveJob = scope.launch {
            if (debounceMs > 0L) delay(debounceMs)
            resolveAndPlay(classified, generation)
        }

        deferredStartupJob = scope.launch {
            delay(STARTUP_DEFER_TIMEOUT_MS)
            if (playGeneration == generation) {
                onAudioActivelyAdvancing()
            }
        }
    }

    fun togglePlayPause() {
        val current = _state.value
        val track = current.currentTrack ?: return
        if (current.status == PlaybackStatus.ERROR) {
            retryCurrent()
            return
        }
        val p = player
        if (p == null) {
            playTrack(track, isManual = false)
            return
        }
        if (p.playbackState == Player.STATE_IDLE) {
            retryCurrent()
            return
        }
        if (p.isPlaying) {
            p.pause()
            _state.update { it.copy(status = PlaybackStatus.PAUSED) }
            stopProgressLoop()
        } else {
            p.play()
            if (p.playbackState == Player.STATE_READY) {
                _state.update { it.copy(status = PlaybackStatus.PLAYING) }
                startProgressLoop()
            } else {
                _state.update { it.copy(status = PlaybackStatus.BUFFERING) }
            }
        }
    }

    fun retryCurrent() {
        val track = _state.value.currentTrack ?: return
        audioResolver.evictCached(track)
        failedUrlsForTrack.clear()
        failedProvidersForTrack.clear()
        didAttemptFreshFailover = false
        playTrack(track, isManual = false)
    }

    fun skipNext(fromAutoAdvance: Boolean = false) {
        val current = _state.value.currentTrack
        val queue = _state.value.queue
        if (!fromAutoAdvance && current != null) {
            val listenedMs = if (trackStartedAtMs > 0L) System.currentTimeMillis() - trackStartedAtMs else 0L
            if (listenedMs in 0L..15_000L) {
                val pivoted = smartQueueEngine.onTrackSkippedQuickly(current)
                if (pivoted) {
                    refillQueueAsync(forcePivot = true)
                }
            }
        }

        val next = when {
            queue.isNotEmpty() && _state.value.shuffleEnabled -> queue.random()
            queue.isNotEmpty() -> queue.first()
            current != null -> smartQueueEngine.pullNextFromReserve(current)
            else -> null
        }

        if (next != null) {
            val remaining = queue.filterNot { it.canonicalKey == next.canonicalKey }
            playTrack(next, newQueue = remaining, isManual = false)
        } else if (current != null) {
            _state.update { it.copy(status = PlaybackStatus.LOADING) }
            scope.launch {
                val refilled = fetchAndPopulateQueue(current)
                val first = refilled.firstOrNull()
                if (first != null) {
                    playTrack(first, newQueue = refilled.drop(1), isManual = false)
                } else {
                    _state.update {
                        it.copy(
                            status = PlaybackStatus.ERROR,
                            error = SoundwayError.fromCode(ErrorCode.NO_MATCH, "Antrean lagu habis"),
                        )
                    }
                }
            }
        }
    }

    fun skipPrevious() {
        val p = player
        if (p != null && p.currentPosition > 4_000L) {
            seekTo(0L)
            return
        }
        val prev = _state.value.history.firstOrNull() ?: run {
            seekTo(0L)
            return
        }
        val current = _state.value.currentTrack
        val newQueue = if (current != null) {
            listOf(current) + _state.value.queue.filterNot { it.canonicalKey == current.canonicalKey }
        } else {
            _state.value.queue
        }
        _state.update { it.copy(history = it.history.drop(1)) }
        playTrack(prev, newQueue = newQueue, isManual = false)
    }

    fun seekTo(positionMs: Long) {
        val target = positionMs.coerceAtLeast(0L)
        pendingSeekTargetMs = target
        pendingSeekExpiresMs = SystemClock.elapsedRealtime() + 800L
        player?.seekTo(target)
        updateActiveLyric(target)
        _state.update { it.copy(positionMs = target) }
    }

    fun setSpeedMode(mode: SpeedMode) {
        player?.playbackParameters = PlaybackParameters(mode.speed, mode.pitch)
        _state.update { it.copy(speedMode = mode) }
        scope.launch { settingsStore.setSpeedMode(mode) }
    }

    fun toggleShuffle() {
        val next = !_state.value.shuffleEnabled
        _state.update { it.copy(shuffleEnabled = next) }
        scope.launch { settingsStore.setShuffleEnabled(next) }
    }

    fun toggleMixMode() {
        val next = !_state.value.mixModeEnabled
        _state.update { it.copy(mixModeEnabled = next) }
        scope.launch { settingsStore.setMixModeEnabled(next) }
        if (next) {
            refillQueueAsync(forcePivot = true)
        }
    }

    fun toggleChorusOnly() {
        val next = !_state.value.chorusOnlyEnabled
        _state.update { it.copy(chorusOnlyEnabled = next) }
        scope.launch { settingsStore.setChorusOnlyEnabled(next) }
        val p = player
        if (next && p != null && p.duration >= 90_000L && p.currentPosition < 10_000L) {
            seekTo((p.duration * 0.28).toLong())
        }
    }

    fun setBassBoost(enabled: Boolean) {
        effectsController.setBassBoost(enabled)
        _state.update { it.copy(bassBoostEnabled = enabled) }
        scope.launch { settingsStore.setBassBoostEnabled(enabled) }
    }

    fun setNightComfort(enabled: Boolean) {
        effectsController.setNightComfort(enabled)
        _state.update { it.copy(nightComfortEnabled = enabled) }
        scope.launch { settingsStore.setNightComfortEnabled(enabled) }
    }

    fun setVolume(volume: Float) {
        val clamped = volume.coerceIn(0f, 1f)
        player?.volume = clamped
        _state.update { it.copy(volume = clamped) }
        scope.launch { settingsStore.setVolume(clamped) }
    }

    fun setSleepTimer(preset: SleepTimerPreset) {
        sleepTimerJob?.cancel()
        if (preset == SleepTimerPreset.OFF) {
            _state.update { it.copy(sleepTimerPreset = SleepTimerPreset.OFF, sleepTimerRemainingSec = 0) }
            return
        }
        if (preset == SleepTimerPreset.END_OF_TRACK) {
            _state.update { it.copy(sleepTimerPreset = preset, sleepTimerRemainingSec = 0) }
            return
        }
        val totalSec = (preset.minutes ?: 0) * 60
        _state.update { it.copy(sleepTimerPreset = preset, sleepTimerRemainingSec = totalSec) }
        sleepTimerJob = scope.launch {
            var remaining = totalSec
            while (remaining > 0) {
                delay(1000L)
                remaining--
                _state.update { it.copy(sleepTimerRemainingSec = remaining) }
            }
            player?.pause()
            _state.update {
                it.copy(
                    sleepTimerPreset = SleepTimerPreset.OFF,
                    sleepTimerRemainingSec = 0,
                    status = PlaybackStatus.PAUSED,
                )
            }
        }
    }

    fun cancelSleepTimer() = setSleepTimer(SleepTimerPreset.OFF)

    fun moveQueueItem(fromIndex: Int, toIndex: Int) {
        _state.update { current ->
            val list = current.queue.toMutableList()
            if (fromIndex !in list.indices || toIndex !in list.indices) return@update current
            val item = list.removeAt(fromIndex)
            list.add(toIndex, item)
            current.copy(queue = list)
        }
    }

    fun removeQueueItem(track: Track) {
        _state.update { current ->
            current.copy(queue = current.queue.filterNot { it.canonicalKey == track.canonicalKey })
        }
    }

    fun addTrackToQueueEnd(track: Track) {
        _state.update { current ->
            if (current.queue.any { it.canonicalKey == track.canonicalKey }) current
            else current.copy(queue = current.queue + TrackDnaClassifier.classify(track))
        }
    }

    private suspend fun resolveAndPlay(track: Track, generation: Long) {
        if (!networkState.isOnline() && !audioCacheManager.isCached(track.cacheKey)) {
            if (playGeneration == generation) {
                _state.update {
                    it.copy(
                        status = PlaybackStatus.ERROR,
                        error = SoundwayError.fromCode(ErrorCode.OFFLINE),
                    )
                }
            }
            return
        }

        val settings = withContext(Dispatchers.IO) { settingsStore.currentSettings() }
        try {
            val resolved = withContext(Dispatchers.IO) {
                audioResolver.resolve(
                    track = track,
                    dataSaverEnabled = settings.dataSaverEnabled || settings.wifiQuality == WifiQuality.STANDARD,
                    excludeUrls = failedUrlsForTrack.toSet(),
                    excludeProviders = failedProvidersForTrack.toSet(),
                    forceFresh = didAttemptFreshFailover,
                    onBackupsReady = { backups ->
                        if (playGeneration == generation) {
                            currentCandidates.addAll(backups.filterNot { b -> currentCandidates.any { it.url == b.url } })
                        }
                    },
                )
            }

            if (playGeneration != generation) return

            if (resolved == null) {
                _state.update {
                    it.copy(
                        status = PlaybackStatus.ERROR,
                        error = SoundwayError.fromCode(ErrorCode.NO_MATCH),
                    )
                }
                return
            }

            currentCandidates = mutableListOf(resolved.primary).apply { addAll(resolved.backups) }
            val chosen = currentCandidates.removeAt(0)
            loadCandidateIntoPlayer(track, chosen, generation)
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            if (playGeneration == generation) {
                _state.update {
                    it.copy(
                        status = PlaybackStatus.ERROR,
                        error = SoundwayError.fromCode(ErrorCode.NETWORK_TIMEOUT),
                    )
                }
            }
        }
    }

    private fun loadCandidateIntoPlayer(track: Track, stream: CandidateStream, generation: Long) {
        if (playGeneration != generation) return
        currentStreamUrl = stream.url
        val cachedHit = audioCacheManager.isCached(track.cacheKey)
        _state.update {
            it.copy(
                activeProvider = stream.provider,
                cachedPlayback = cachedHit,
            )
        }

        val p = player
        if (p == null) {
            pendingPreparedMedia = track to stream
            ensureServiceStarted()
            return
        }

        val metadata = MediaMetadata.Builder()
            .setTitle(track.title)
            .setArtist(track.artist)
            .setAlbumTitle(track.album)
            .apply {
                if (track.artworkUrl.isNotBlank()) {
                    setArtworkUri(Uri.parse(track.artworkUrl))
                }
            }
            .build()

        val mediaItem = MediaItem.Builder()
            .setMediaId(track.id)
            .setUri(stream.url)
            .setCustomCacheKey(track.cacheKey)
            .setMediaMetadata(metadata)
            .build()

        p.setMediaItem(mediaItem)
        p.playbackParameters = PlaybackParameters(_state.value.speedMode.speed, _state.value.speedMode.pitch)
        p.volume = _state.value.volume
        p.prepare()
        p.play()

        prepareWatchdogJob?.cancel()
        prepareWatchdogJob = scope.launch {
            delay(PREPARE_TIMEOUT_MS)
            if (playGeneration == generation &&
                _state.value.status in setOf(PlaybackStatus.LOADING, PlaybackStatus.BUFFERING)
            ) {
                handleStreamFailure(ErrorCode.TIMEOUT_PREPARE)
            }
        }
    }

    private fun handleStreamFailure(code: ErrorCode) {
        val track = _state.value.currentTrack ?: return
        val generation = playGeneration
        if (currentStreamUrl.isNotBlank()) {
            failedUrlsForTrack.add(currentStreamUrl)
            audioResolver.evictUrl(currentStreamUrl)
        }
        val provider = _state.value.activeProvider
        if (provider.isNotBlank() && code == ErrorCode.HTTP_403) {
            failedProvidersForTrack.add(provider)
        }

        if (currentCandidates.isNotEmpty()) {
            val nextCandidate = currentCandidates.removeAt(0)
            loadCandidateIntoPlayer(track, nextCandidate, generation)
            return
        }

        if (!didAttemptFreshFailover) {
            didAttemptFreshFailover = true
            _state.update { it.copy(status = PlaybackStatus.LOADING) }
            activeResolveJob?.cancel()
            activeResolveJob = scope.launch {
                resolveAndPlay(track, generation)
            }
            return
        }

        _state.update {
            it.copy(
                status = PlaybackStatus.ERROR,
                error = SoundwayError.fromCode(code),
            )
        }
    }

    private fun onAudioActivelyAdvancing() {
        val track = _state.value.currentTrack ?: return
        val generation = playGeneration
        if (_state.value.lyrics == null && !_state.value.lyricsLoading && lyricsJob?.isActive != true) {
            _state.update { it.copy(lyricsLoading = true) }
            lyricsJob = scope.launch {
                val durSec = (_state.value.durationMs / 1000L).toInt().takeIf { it >= 45 } ?: track.durationSec
                val doc = withContext(Dispatchers.IO) {
                    lyricsRepository.fetchLyrics(track, durSec)
                }
                if (playGeneration == generation) {
                    _state.update { it.copy(lyrics = doc, lyricsLoading = false) }
                    updateActiveLyric(_state.value.positionMs)
                }
            }
        }
        if (smartQueueEngine.needsRefill(_state.value.queue.size)) {
            refillQueueAsync(forcePivot = false)
        }
    }

    private fun refillQueueAsync(forcePivot: Boolean) {
        if (refillJob?.isActive == true) return
        val anchor = _state.value.currentTrack ?: return
        if (!forcePivot && !smartQueueEngine.needsRefill(_state.value.queue.size)) return
        refillJob = scope.launch {
            fetchAndPopulateQueue(anchor)
        }
    }

    private suspend fun fetchAndPopulateQueue(anchor: Track): List<Track> {
        val bucket = smartQueueEngine.getActiveBucket().takeIf { it != com.sounway.app.core.LanguageBucket.UNKNOWN }
            ?: anchor.languageBucket
        val candidates = withContext(Dispatchers.IO) {
            catalogClient.fetchDiscoveryForBucket(anchor, bucket, limit = 24)
        }
        val currentQueue = _state.value.queue
        val updated = smartQueueEngine.rankAndAddToQueue(
            anchor = anchor,
            candidates = candidates,
            existingQueue = currentQueue,
            desiredUpcoming = 12,
        )
        _state.update { it.copy(queue = updated) }
        return updated
    }

    private fun startProgressLoop() {
        if (progressJob?.isActive == true) return
        progressJob = scope.launch {
            while (appVisible && _state.value.status == PlaybackStatus.PLAYING) {
                val p = player ?: break
                val nowElapsed = SystemClock.elapsedRealtime()
                val rawPos = p.currentPosition.coerceAtLeast(0L)
                val pos = if (pendingSeekTargetMs >= 0L && nowElapsed < pendingSeekExpiresMs) {
                    pendingSeekTargetMs
                } else {
                    pendingSeekTargetMs = -1L
                    rawPos
                }
                val dur = p.duration.coerceAtLeast(_state.value.durationMs)
                val buffered = p.bufferedPosition.coerceAtLeast(0L)
                _state.update { it.copy(positionMs = pos, durationMs = dur, bufferedMs = buffered) }
                updateActiveLyric(pos)
                delay(220L)
            }
        }
    }

    private fun stopProgressLoop() {
        progressJob?.cancel()
        progressJob = null
    }

    private fun updateActiveLyric(positionMs: Long) {
        val doc = _state.value.lyrics ?: return
        if (!doc.synced || doc.lines.isEmpty()) return
        val idx = LyricsParser.findActiveLineIndex(doc.lines, positionMs)
        if (idx != _state.value.activeLyricIndex) {
            val lineText = doc.lines.getOrNull(idx)?.text.orEmpty()
            _state.update { it.copy(activeLyricIndex = idx, activeLyricLineText = lineText) }
        }
    }

    private fun classifyPlaybackException(error: PlaybackException): ErrorCode {
        val msg = error.message.orEmpty().lowercase()
        return when {
            msg.contains("403") || msg.contains("forbidden") -> ErrorCode.HTTP_403
            error.errorCode == PlaybackException.ERROR_CODE_IO_BAD_HTTP_STATUS -> ErrorCode.HTTP_403
            error.errorCode == PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED ||
                error.errorCode == PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT -> ErrorCode.IO_ERROR
            error.errorCode == PlaybackException.ERROR_CODE_DECODING_FORMAT_UNSUPPORTED ||
                error.errorCode == PlaybackException.ERROR_CODE_PARSING_CONTAINER_UNSUPPORTED -> ErrorCode.FORMAT_UNSUPPORTED
            else -> ErrorCode.IO_ERROR
        }
    }

    private fun ensureServiceStarted() {
        val intent = Intent(context, SoundwayPlaybackService::class.java)
        runCatching {
            context.startService(intent)
        }.onFailure {
            runCatching {
                ContextCompat.startForegroundService(context, intent)
            }
        }
    }

    companion object {
        const val BURST_TAP_THRESHOLD_MS = 280L
        const val BURST_COALESCE_MS = 180L
        const val PREPARE_TIMEOUT_MS = 7_500L
        const val STARTUP_DEFER_TIMEOUT_MS = 3_500L
    }
}
