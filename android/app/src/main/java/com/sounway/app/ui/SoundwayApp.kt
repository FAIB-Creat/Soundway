package com.sounway.app.ui

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.displayCutout
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.sounway.app.core.AppContainer
import com.sounway.app.core.HomeFeedState
import com.sounway.app.core.MoodCategory
import com.sounway.app.core.Track
import com.sounway.app.core.UserSettings
import com.sounway.app.core.ViralRegion
import com.sounway.app.data.remote.StarterCatalog
import com.sounway.app.links.ExternalLinkParser
import com.sounway.app.ui.components.AddToPlaylistBottomSheet
import com.sounway.app.ui.components.ArtistDetailBottomSheet
import com.sounway.app.ui.components.DynamicIslandPill
import com.sounway.app.ui.components.FullPlayerOverlay
import com.sounway.app.ui.components.MiniPlayer
import com.sounway.app.ui.components.PlayerSettingsBottomSheet
import com.sounway.app.ui.components.QueueBottomSheet
import com.sounway.app.ui.components.SoundwayIcons
import com.sounway.app.ui.screens.FypScreen
import com.sounway.app.ui.screens.GlobalSettingsScreen
import com.sounway.app.ui.screens.HomeScreen
import com.sounway.app.ui.screens.LibraryScreen
import com.sounway.app.ui.screens.SearchScreen
import com.sounway.app.ui.theme.OledColors
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

private enum class AppTab(val label: String) {
    HOME("Beranda"),
    SEARCH("Cari"),
    LIBRARY("Koleksi"),
    FYP("FYP"),
}

@Composable
fun SoundwayApp(container: AppContainer) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val snackbarHostState = remember { SnackbarHostState() }

    val playback by container.playerController.state.collectAsState()
    val settings by container.settingsStore.settingsFlow.collectAsState(initial = UserSettings())
    val likedTracks by container.libraryRepository.likedTracksFlow.collectAsState(initial = emptyList())
    val likedKeys by container.libraryRepository.likedKeysFlow.collectAsState(initial = emptySet())
    val playlists by container.libraryRepository.playlistsFlow.collectAsState(initial = emptyList())
    val recentHistory by container.libraryRepository.recentHistoryFlow.collectAsState(initial = emptyList())

    var activeTab by remember { mutableStateOf(AppTab.HOME) }
    var showGlobalSettings by remember { mutableStateOf(false) }
    var showFullPlayer by remember { mutableStateOf(false) }
    var showQueueSheet by remember { mutableStateOf(false) }
    var showPlayerSettingsSheet by remember { mutableStateOf(false) }
    var playerSettingsInitialTab by remember { mutableIntStateOf(0) }
    var playlistPickerTrack by remember { mutableStateOf<Track?>(null) }
    var artistDetailName by remember { mutableStateOf<String?>(null) }
    var artistDetailTracks by remember { mutableStateOf<List<Track>>(emptyList()) }
    var artistDetailLoading by remember { mutableStateOf(false) }

    var homeFeed by remember {
        mutableStateOf(
            HomeFeedState(
                moodTracks = StarterCatalog.tracksByMood,
                viralIndonesia = StarterCatalog.tracksByMood[MoodCategory.VIRAL_TIKTOK].orEmpty(),
            ),
        )
    }

    var searchQuery by remember { mutableStateOf("") }
    var isSearching by remember { mutableStateOf(false) }
    var searchResults by remember { mutableStateOf<List<Track>>(emptyList()) }
    var searchJob by remember { mutableStateOf<Job?>(null) }

    var fypTracks by remember { mutableStateOf<List<Track>>(emptyList()) }
    var fypLoaded by remember { mutableStateOf(false) }

    val density = LocalDensity.current
    val hasCutout = WindowInsets.displayCutout.getTop(density) > 0
    val showIslandOnboarding = hasCutout && !settings.dynamicIslandPromptDismissed

    fun showToast(msg: String) {
        scope.launch {
            snackbarHostState.showSnackbar(msg)
        }
    }

    fun refreshHome() {
        scope.launch {
            homeFeed = homeFeed.copy(isLoading = true, errorMessage = null)
            val idDeferred = async(Dispatchers.IO) { container.catalogClient.fetchViralIndonesia(25) }
            val globalDeferred = async(Dispatchers.IO) { container.catalogClient.fetchViralGlobal(25) }
            val moodDeferred = async(Dispatchers.IO) {
                container.catalogClient.fetchMoodTracks(homeFeed.selectedMood, 16)
            }
            val idList = idDeferred.await()
            val globalList = globalDeferred.await()
            val moodList = moodDeferred.await()

            val updatedMoods = homeFeed.moodTracks.toMutableMap()
            if (moodList.isNotEmpty()) {
                updatedMoods[homeFeed.selectedMood] = moodList
            }
            homeFeed = homeFeed.copy(
                isLoading = false,
                moodTracks = updatedMoods,
                viralIndonesia = if (idList.isNotEmpty()) idList else homeFeed.viralIndonesia,
                viralGlobal = if (globalList.isNotEmpty()) globalList else homeFeed.viralGlobal,
            )
        }
    }

    LaunchedEffect(Unit) {
        delay(400L)
        refreshHome()
    }

    val pendingExternalLink by container.pendingExternalLink.collectAsState()

    fun runSearch(query: String, saveHistory: Boolean) {
        searchJob?.cancel()
        val clean = query.trim()
        if (clean.isEmpty()) {
            searchResults = emptyList()
            isSearching = false
            return
        }
        val parsed = ExternalLinkParser.parse(clean)
        val effectiveQuery = parsed?.searchQuery ?: clean
        searchJob = scope.launch {
            if (!saveHistory) delay(320L)
            isSearching = true
            if (saveHistory) {
                container.settingsStore.addRecentSearch(effectiveQuery)
            }
            val found = withContext(Dispatchers.IO) {
                container.catalogClient.searchAllSources(
                    query = effectiveQuery,
                    skipAiContent = settings.skipAiContent,
                    explicitMode = settings.explicitMode,
                )
            }
            searchResults = found
            isSearching = false
        }
    }

    fun openExternalLink(rawText: String): Boolean {
        val parsed = ExternalLinkParser.parse(rawText) ?: return false
        showGlobalSettings = false
        showFullPlayer = false
        activeTab = AppTab.SEARCH
        searchQuery = parsed.searchQuery
        runSearch(parsed.searchQuery, saveHistory = true)
        showToast("Membuka tautan ${parsed.platform.label}")
        return true
    }

    fun openArtistDetail(name: String) {
        val clean = name.trim()
        if (clean.isEmpty()) return
        artistDetailName = clean
        artistDetailTracks = emptyList()
        artistDetailLoading = true
        scope.launch {
            val found = withContext(Dispatchers.IO) {
                container.catalogClient.fetchArtistTopTracks(clean, limit = 18)
            }
            if (artistDetailName == clean) {
                artistDetailTracks = found
                artistDetailLoading = false
            }
        }
    }

    LaunchedEffect(pendingExternalLink) {
        val incoming = pendingExternalLink ?: return@LaunchedEffect
        container.pendingExternalLink.value = null
        if (!openExternalLink(incoming)) {
            showGlobalSettings = false
            activeTab = AppTab.SEARCH
            searchQuery = incoming.trim()
            runSearch(incoming.trim(), saveHistory = true)
        }
    }

    BackHandler(
        enabled = artistDetailName != null ||
            playlistPickerTrack != null ||
            showPlayerSettingsSheet ||
            showQueueSheet ||
            showFullPlayer ||
            showGlobalSettings,
    ) {
        when {
            artistDetailName != null -> artistDetailName = null
            playlistPickerTrack != null -> playlistPickerTrack = null
            showPlayerSettingsSheet -> showPlayerSettingsSheet = false
            showQueueSheet -> showQueueSheet = false
            showFullPlayer -> showFullPlayer = false
            showGlobalSettings -> showGlobalSettings = false
        }
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(OledColors.Black),
    ) {
        Scaffold(
            containerColor = OledColors.Black,
            snackbarHost = {
                SnackbarHost(
                    hostState = snackbarHostState,
                    modifier = Modifier.padding(bottom = 148.dp),
                )
            },
            bottomBar = {
                if (!showFullPlayer) {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .background(OledColors.Black)
                            .navigationBarsPadding(),
                    ) {
                        if (playback.currentTrack != null) {
                            val currentLiked = playback.currentTrack?.canonicalKey in likedKeys
                            MiniPlayer(
                                playback = playback,
                                isLiked = currentLiked,
                                onOpenFullPlayer = { showFullPlayer = true },
                                onTogglePlayPause = { container.playerController.togglePlayPause() },
                                onToggleLike = {
                                    playback.currentTrack?.let { t ->
                                        scope.launch { container.libraryRepository.toggleLike(t) }
                                    }
                                },
                                onNext = { container.playerController.skipNext() },
                                onPrevious = { container.playerController.skipPrevious() },
                                modifier = Modifier.padding(bottom = 8.dp),
                            )
                        }
                        BottomNavBar(
                            activeTab = activeTab,
                            onSelectTab = {
                                showGlobalSettings = false
                                activeTab = it
                            },
                        )
                    }
                }
            },
        ) { innerPadding ->
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .statusBarsPadding()
                    .padding(bottom = innerPadding.calculateBottomPadding()),
            ) {
                if (showGlobalSettings) {
                    val diagnostics = remember(
                        playback.activeProvider,
                        playback.cachedPlayback,
                        settings.cacheCapMb,
                        settings.providerEwmaMs,
                    ) {
                        container.buildDiagnosticsSnapshot(settings.cacheCapMb)
                    }
                    GlobalSettingsScreen(
                        settings = settings,
                        diagnostics = diagnostics,
                        onBack = { showGlobalSettings = false },
                        onDynamicIslandChanged = { scope.launch { container.settingsStore.setDynamicIslandEnabled(it) } },
                        onDataSaverChanged = { scope.launch { container.settingsStore.setDataSaverEnabled(it) } },
                        onWifiQualityChanged = { scope.launch { container.settingsStore.setWifiQuality(it) } },
                        onSkipAiContentChanged = { scope.launch { container.settingsStore.setSkipAiContent(it) } },
                        onExplicitModeChanged = { scope.launch { container.settingsStore.setExplicitMode(it) } },
                        onCacheCapChanged = { cap ->
                            scope.launch {
                                container.settingsStore.setCacheCapMb(cap)
                                showToast("Batas cache diperbarui ke $cap MB")
                            }
                        },
                        onClearCache = {
                            container.audioCacheManager.clearCache()
                            showToast("Cache audio dibersihkan")
                            container.audioCacheManager.usedBytes()
                        },
                        onExportBackup = {
                            scope.launch {
                                val raw = withContext(Dispatchers.IO) {
                                    container.libraryRepository.exportBackupJson()
                                }
                                val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                                clipboard?.setPrimaryClip(ClipData.newPlainText("Soundway Backup", raw))
                                showToast("Backup JSON disalin ke clipboard")
                            }
                        },
                    )
                } else {
                    when (activeTab) {
                        AppTab.HOME -> HomeScreen(
                            feed = homeFeed,
                            recentHistory = recentHistory,
                            currentTrackKey = playback.currentTrack?.canonicalKey,
                            onSelectMood = { mood ->
                                homeFeed = homeFeed.copy(selectedMood = mood)
                                scope.launch {
                                    if (homeFeed.moodTracks[mood].isNullOrEmpty()) {
                                        val list = withContext(Dispatchers.IO) {
                                            container.catalogClient.fetchMoodTracks(mood, 16)
                                        }
                                        if (list.isNotEmpty()) {
                                            homeFeed = homeFeed.copy(moodTracks = homeFeed.moodTracks + (mood to list))
                                        }
                                    }
                                }
                            },
                            onSelectViralRegion = { region ->
                                homeFeed = homeFeed.copy(selectedViralRegion = region)
                                if (region == ViralRegion.GLOBAL && homeFeed.viralGlobal.isEmpty()) {
                                    refreshHome()
                                }
                            },
                            onPlayTrack = { track, list ->
                                container.playerController.playTrack(track, newQueue = list, isManual = true)
                            },
                            onAddTrackToPlaylist = { playlistPickerTrack = it },
                            onOpenSettings = { showGlobalSettings = true },
                            onRefresh = ::refreshHome,
                        )
                        AppTab.SEARCH -> SearchScreen(
                            query = searchQuery,
                            isSearching = isSearching,
                            results = searchResults,
                            recentSearches = settings.recentSearches,
                            currentTrackKey = playback.currentTrack?.canonicalKey,
                            onQueryChange = {
                                searchQuery = it
                                runSearch(it, saveHistory = false)
                            },
                            onSubmitQuery = { runSearch(it, saveHistory = true) },
                            onPasteLink = {
                                val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                                val text = clipboard?.primaryClip?.getItemAt(0)?.coerceToText(context)?.toString().orEmpty()
                                if (text.isBlank()) {
                                    showToast("Clipboard kosong")
                                } else if (!openExternalLink(text)) {
                                    searchQuery = text.trim()
                                    runSearch(searchQuery, saveHistory = true)
                                }
                            },
                            onSelectMood = { mood ->
                                activeTab = AppTab.HOME
                                homeFeed = homeFeed.copy(selectedMood = mood)
                                scope.launch {
                                    if (homeFeed.moodTracks[mood].isNullOrEmpty()) {
                                        val list = withContext(Dispatchers.IO) {
                                            container.catalogClient.fetchMoodTracks(mood, 16)
                                        }
                                        if (list.isNotEmpty()) {
                                            homeFeed = homeFeed.copy(moodTracks = homeFeed.moodTracks + (mood to list))
                                        }
                                    }
                                }
                            },
                            onClearHistory = { scope.launch { container.settingsStore.clearRecentSearches() } },
                            onPlayTrack = { track, list ->
                                container.playerController.playTrack(track, newQueue = list, isManual = true)
                            },
                            onAddTrackToPlaylist = { playlistPickerTrack = it },
                        )
                        AppTab.LIBRARY -> LibraryScreen(
                            likedTracks = likedTracks,
                            playlists = playlists,
                            recentHistory = recentHistory,
                            currentTrackKey = playback.currentTrack?.canonicalKey,
                            onPlayTrack = { track, list ->
                                container.playerController.playTrack(track, newQueue = list, isManual = true)
                            },
                            onCreatePlaylist = { name ->
                                scope.launch {
                                    container.libraryRepository.createPlaylist(name)
                                    showToast("Playlist dibuat")
                                }
                            },
                            onRenamePlaylist = { pl, name ->
                                scope.launch { container.libraryRepository.renamePlaylist(pl.id, name) }
                            },
                            onDeletePlaylist = { pl ->
                                scope.launch {
                                    container.libraryRepository.deletePlaylist(pl.id)
                                    showToast("Playlist dihapus")
                                }
                            },
                            onRemoveFromPlaylist = { pl, track ->
                                scope.launch { container.libraryRepository.removeTrackFromPlaylist(pl.id, track) }
                            },
                            onReorderPlaylistTrack = { pl, from, to ->
                                scope.launch { container.libraryRepository.reorderPlaylistTrack(pl.id, from, to) }
                            },
                            onExportBackup = {
                                scope.launch {
                                    val raw = withContext(Dispatchers.IO) {
                                        container.libraryRepository.exportBackupJson()
                                    }
                                    val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                                    clipboard?.setPrimaryClip(ClipData.newPlainText("Soundway Backup", raw))
                                    showToast("Backup JSON disalin ke clipboard")
                                }
                            },
                            onImportBackup = { raw ->
                                scope.launch {
                                    val res = withContext(Dispatchers.IO) {
                                        container.libraryRepository.importBackupJson(raw)
                                    }
                                    res.onSuccess { count -> showToast("Berhasil impor $count item") }
                                        .onFailure { showToast("Format JSON tidak valid") }
                                }
                            },
                        )
                        AppTab.FYP -> FypScreen(
                            tracks = fypTracks,
                            playback = playback,
                            likedKeys = likedKeys,
                            onLoadFeedIfNeeded = {
                                if (!fypLoaded) {
                                    fypLoaded = true
                                    fypTracks = (homeFeed.viralIndonesia + StarterCatalog.fypSeeds)
                                        .distinctBy { it.canonicalKey }
                                        .shuffled()
                                }
                            },
                            onPlayPreview = { track ->
                                container.playerController.setChorusOnlyEnabledIfNeeded()
                                container.playerController.playTrack(track, isManual = true)
                            },
                            onToggleLike = { track ->
                                scope.launch { container.libraryRepository.toggleLike(track) }
                            },
                            onOpenFullPlayer = { showFullPlayer = true },
                        )
                    }
                }
            }
        }

        if (settings.dynamicIslandEnabled && playback.currentTrack != null && !showFullPlayer) {
            DynamicIslandPill(
                playback = playback,
                hasCutout = hasCutout,
                onClick = { showFullPlayer = true },
                modifier = Modifier
                    .align(Alignment.TopCenter)
                    .statusBarsPadding()
                    .padding(top = 6.dp),
            )
        }

        AnimatedVisibility(
            visible = showFullPlayer && playback.currentTrack != null,
            enter = slideInVertically(initialOffsetY = { it }),
            exit = slideOutVertically(targetOffsetY = { it }),
        ) {
            val isLiked = playback.currentTrack?.canonicalKey in likedKeys
            FullPlayerOverlay(
                playback = playback,
                isLiked = isLiked,
                lyricsTextSize = settings.lyricsTextSize,
                onDismiss = { showFullPlayer = false },
                onTogglePlayPause = { container.playerController.togglePlayPause() },
                onRetry = { container.playerController.retryCurrent() },
                onNext = { container.playerController.skipNext() },
                onPrevious = { container.playerController.skipPrevious() },
                onSeek = { container.playerController.seekTo(it) },
                onToggleLike = {
                    playback.currentTrack?.let { t ->
                        scope.launch { container.libraryRepository.toggleLike(t) }
                    }
                },
                onToggleShuffle = { container.playerController.toggleShuffle() },
                onToggleMixMode = { container.playerController.toggleMixMode() },
                onToggleChorusOnly = { container.playerController.toggleChorusOnly() },
                onSpeedModeChanged = { container.playerController.setSpeedMode(it) },
                onToggleBassBoost = { container.playerController.setBassBoost(!playback.bassBoostEnabled) },
                onLyricsSizeChanged = { scope.launch { container.settingsStore.setLyricsTextSize(it) } },
                onOpenQueue = { showQueueSheet = true },
                onOpenSettings = {
                    playerSettingsInitialTab = 0
                    showPlayerSettingsSheet = true
                },
                onOpenSleepTimer = {
                    playerSettingsInitialTab = 1
                    showPlayerSettingsSheet = true
                },
                onOpenArtist = { artist ->
                    openArtistDetail(artist)
                },
            )
        }

        if (showQueueSheet) {
            QueueBottomSheet(
                playback = playback,
                onDismiss = { showQueueSheet = false },
                onPlayTrack = { track ->
                    container.playerController.playTrack(track, isManual = true)
                    showQueueSheet = false
                },
                onMoveUp = { idx -> container.playerController.moveQueueItem(idx, idx - 1) },
                onMoveDown = { idx -> container.playerController.moveQueueItem(idx, idx + 1) },
                onRemove = { track -> container.playerController.removeQueueItem(track) },
            )
        }

        if (showPlayerSettingsSheet) {
            PlayerSettingsBottomSheet(
                playback = playback,
                lyricsTextSize = settings.lyricsTextSize,
                initialTab = playerSettingsInitialTab,
                onDismiss = { showPlayerSettingsSheet = false },
                onSpeedModeChanged = { container.playerController.setSpeedMode(it) },
                onLyricsSizeChanged = { scope.launch { container.settingsStore.setLyricsTextSize(it) } },
                onVolumeChanged = { container.playerController.setVolume(it) },
                onBassBoostChanged = { container.playerController.setBassBoost(it) },
                onNightComfortChanged = { container.playerController.setNightComfort(it) },
                onSleepTimerChanged = { container.playerController.setSleepTimer(it) },
            )
        }

        playlistPickerTrack?.let { pickerTrack ->
            AddToPlaylistBottomSheet(
                track = pickerTrack,
                playlists = playlists,
                onDismiss = { playlistPickerTrack = null },
                onSelectPlaylist = { pl ->
                    scope.launch {
                        container.libraryRepository.addTrackToPlaylist(pl.id, pickerTrack)
                        showToast("Ditambahkan ke ${pl.name}")
                    }
                    playlistPickerTrack = null
                },
                onCreateNew = {
                    scope.launch {
                        val created = container.libraryRepository.createPlaylist("Playlist Baru")
                        container.libraryRepository.addTrackToPlaylist(created.id, pickerTrack)
                        showToast("Ditambahkan ke ${created.name}")
                    }
                    playlistPickerTrack = null
                },
            )
        }

        artistDetailName?.let { artist ->
            ArtistDetailBottomSheet(
                artistName = artist,
                tracks = artistDetailTracks,
                isLoading = artistDetailLoading,
                currentTrackKey = playback.currentTrack?.canonicalKey,
                onDismiss = { artistDetailName = null },
                onPlayTrack = { track, list ->
                    container.playerController.playTrack(track, newQueue = list, isManual = true)
                    artistDetailName = null
                },
                onAddTrackToPlaylist = { playlistPickerTrack = it },
            )
        }

        if (showIslandOnboarding) {
            AlertDialog(
                onDismissRequest = { scope.launch { container.settingsStore.dismissDynamicIslandPrompt() } },
                containerColor = OledColors.SurfaceHigh,
                titleContentColor = OledColors.PrimaryText,
                title = { Text("Aktifkan Dynamic Island?", fontWeight = FontWeight.Bold) },
                text = {
                    Text(
                        "Perangkat ini memiliki cutout kamera depan. Tampilkan kapsul mini status lagu di area atas layar?",
                        color = OledColors.SecondaryText,
                    )
                },
                confirmButton = {
                    TextButton(onClick = {
                        scope.launch {
                            container.settingsStore.setDynamicIslandEnabled(true)
                            container.settingsStore.dismissDynamicIslandPrompt()
                        }
                    }) {
                        Text("Aktifkan", color = OledColors.PrimaryText, fontWeight = FontWeight.Bold)
                    }
                },
                dismissButton = {
                    TextButton(onClick = {
                        scope.launch {
                            container.settingsStore.setDynamicIslandEnabled(false)
                            container.settingsStore.dismissDynamicIslandPrompt()
                        }
                    }) {
                        Text("Nanti", color = OledColors.SecondaryText)
                    }
                },
            )
        }
    }
}

@Composable
private fun BottomNavBar(
    activeTab: AppTab,
    onSelectTab: (AppTab) -> Unit,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 12.dp, vertical = 6.dp)
            .height(60.dp)
            .clip(RoundedCornerShape(20.dp))
            .background(OledColors.Surface)
            .border(1.dp, OledColors.Border, RoundedCornerShape(20.dp)),
        horizontalArrangement = Arrangement.SpaceEvenly,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        AppTab.entries.forEach { tab ->
            val selected = tab == activeTab
            val icon = when (tab) {
                AppTab.HOME -> SoundwayIcons.Home
                AppTab.SEARCH -> SoundwayIcons.Search
                AppTab.LIBRARY -> SoundwayIcons.Library
                AppTab.FYP -> SoundwayIcons.PlayFeed
            }
            Column(
                modifier = Modifier
                    .weight(1f)
                    .height(52.dp)
                    .clip(RoundedCornerShape(14.dp))
                    .clickable { onSelectTab(tab) },
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.Center,
            ) {
                Icon(
                    imageVector = icon,
                    contentDescription = tab.label,
                    tint = if (selected) OledColors.PrimaryText else OledColors.TertiaryText,
                    modifier = Modifier.size(20.dp),
                )
                Text(
                    text = tab.label,
                    fontSize = 10.sp,
                    fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
                    color = if (selected) OledColors.PrimaryText else OledColors.TertiaryText,
                )
            }
        }
    }
}

private fun com.sounway.app.playback.SoundwayPlayerController.setChorusOnlyEnabledIfNeeded() {
    if (!state.value.chorusOnlyEnabled) {
        toggleChorusOnly()
    }
}
