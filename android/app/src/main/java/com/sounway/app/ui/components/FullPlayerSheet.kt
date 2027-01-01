package com.sounway.app.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.sounway.app.core.LyricsTextSize
import com.sounway.app.core.PlaybackStatus
import com.sounway.app.core.PlaybackUiState
import com.sounway.app.core.SleepTimerPreset
import com.sounway.app.core.SpeedMode
import com.sounway.app.ui.theme.OledColors
import kotlinx.coroutines.delay

@Composable
fun FullPlayerOverlay(
    playback: PlaybackUiState,
    isLiked: Boolean,
    lyricsTextSize: LyricsTextSize,
    onDismiss: () -> Unit,
    onTogglePlayPause: () -> Unit,
    onRetry: () -> Unit,
    onNext: () -> Unit,
    onPrevious: () -> Unit,
    onSeek: (Long) -> Unit,
    onToggleLike: () -> Unit,
    onToggleShuffle: () -> Unit,
    onToggleMixMode: () -> Unit,
    onToggleChorusOnly: () -> Unit,
    onSpeedModeChanged: (SpeedMode) -> Unit,
    onToggleBassBoost: () -> Unit,
    onLyricsSizeChanged: (LyricsTextSize) -> Unit,
    onOpenQueue: () -> Unit,
    onOpenSettings: () -> Unit,
    onOpenSleepTimer: () -> Unit,
    onOpenArtist: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    val track = playback.currentTrack ?: return
    var showLyrics by remember { mutableStateOf(false) }
    var isSeeking by remember { mutableStateOf(false) }
    var seekFraction by remember { mutableFloatStateOf(0f) }
    var coverDragAccum by remember { mutableFloatStateOf(0f) }

    val statusLabel = PlaybackUiTruth.statusPillLabel(playback.status)
    val actionKind = PlaybackUiTruth.primaryActionFor(playback.status)
    val washColor = PlaybackUiTruth.artworkWashColor(track.canonicalKey)
    val isPlaying = playback.status == PlaybackStatus.PLAYING
    val isLoading = playback.status == PlaybackStatus.LOADING || playback.status == PlaybackStatus.BUFFERING
    val isError = playback.status == PlaybackStatus.ERROR

    val displayFraction = if (isSeeking) {
        seekFraction
    } else if (playback.durationMs > 0L) {
        (playback.positionMs.toFloat() / playback.durationMs.toFloat()).coerceIn(0f, 1f)
    } else {
        0f
    }
    val displayPositionMs = if (isSeeking && playback.durationMs > 0L) {
        (seekFraction * playback.durationMs).toLong()
    } else {
        playback.positionMs
    }

    Column(
        modifier = modifier
            .fillMaxSize()
            .background(
                Brush.verticalGradient(
                    colors = listOf(washColor, OledColors.Black, OledColors.Black),
                ),
            )
            .statusBarsPadding()
            .navigationBarsPadding()
            .padding(horizontal = 20.dp),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(top = 8.dp, bottom = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            IconButton(onClick = onDismiss, modifier = Modifier.size(40.dp)) {
                Icon(
                    imageVector = SoundwayIcons.ChevronDown,
                    contentDescription = "Tutup Pemutar",
                    tint = OledColors.PrimaryText,
                    modifier = Modifier.size(24.dp),
                )
            }

            Row(
                modifier = Modifier
                    .clip(CircleShape)
                    .background(OledColors.SurfaceHigh)
                    .border(
                        1.dp,
                        if (isError) OledColors.ErrorRed.copy(alpha = 0.45f) else OledColors.Border,
                        CircleShape,
                    )
                    .padding(horizontal = 12.dp, vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                if (isPlaying) {
                    Box(
                        modifier = Modifier
                            .size(6.dp)
                            .clip(CircleShape)
                            .background(OledColors.LiveDot),
                    )
                } else if (isLoading) {
                    LoadingDots()
                }
                Text(
                    text = statusLabel,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = if (isError) OledColors.ErrorRed else OledColors.PrimaryText,
                )
            }

            IconButton(onClick = onOpenSettings, modifier = Modifier.size(40.dp)) {
                Icon(
                    imageVector = SoundwayIcons.Sliders,
                    contentDescription = "Pengaturan Pemutar",
                    tint = OledColors.PrimaryText,
                    modifier = Modifier.size(20.dp),
                )
            }
        }

        if (showLyrics) {
            LyricsExpandedPanel(
                playback = playback,
                textSize = lyricsTextSize,
                onTextSizeChanged = onLyricsSizeChanged,
                onSeek = onSeek,
                onCloseLyrics = { showLyrics = false },
                modifier = Modifier.weight(1f),
            )
        } else {
            Column(
                modifier = Modifier
                    .weight(1f)
                    .verticalScroll(rememberScrollState()),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Spacer(Modifier.height(6.dp))
                ArtworkImage(
                    url = track.artworkUrl,
                    contentDescription = track.title,
                    maxPx = 500,
                    shape = RoundedCornerShape(24.dp),
                    modifier = Modifier
                        .fillMaxWidth(0.86f)
                        .aspectRatio(1f)
                        .pointerInput(track.id) {
                            detectHorizontalDragGestures(
                                onDragStart = { coverDragAccum = 0f },
                                onHorizontalDrag = { _, delta -> coverDragAccum += delta },
                                onDragEnd = {
                                    when {
                                        coverDragAccum < -100f -> onNext()
                                        coverDragAccum > 100f -> onPrevious()
                                    }
                                    coverDragAccum = 0f
                                },
                            )
                        },
                )

                Spacer(Modifier.height(16.dp))

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    EqualizerBars(active = isPlaying)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        if (playback.cachedPlayback) {
                            Text(
                                text = "Cache",
                                fontSize = 10.sp,
                                color = OledColors.SecondaryText,
                                modifier = Modifier
                                    .clip(CircleShape)
                                    .background(OledColors.SurfaceHigh)
                                    .padding(horizontal = 8.dp, vertical = 3.dp),
                            )
                        }
                        if (playback.activeProvider.isNotBlank()) {
                            Text(
                                text = playback.activeProvider.uppercase(),
                                fontSize = 10.sp,
                                color = OledColors.TertiaryText,
                                modifier = Modifier
                                    .clip(CircleShape)
                                    .background(OledColors.Surface)
                                    .padding(horizontal = 8.dp, vertical = 3.dp),
                            )
                        }
                    }
                }

                Spacer(Modifier.height(14.dp))

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = track.title,
                            fontSize = 21.sp,
                            fontWeight = FontWeight.Bold,
                            color = OledColors.PrimaryText,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Spacer(Modifier.height(4.dp))
                        Text(
                            text = track.artist,
                            fontSize = 14.sp,
                            color = OledColors.SecondaryText,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier
                                .clip(RoundedCornerShape(6.dp))
                                .clickable { onOpenArtist(track.primaryArtist.ifBlank { track.artist }) }
                                .padding(vertical = 2.dp),
                        )
                    }
                    IconButton(onClick = onToggleLike) {
                        Icon(
                            imageVector = if (isLiked) SoundwayIcons.HeartFilled else SoundwayIcons.HeartOutline,
                            contentDescription = if (isLiked) "Hapus dari Disukai" else "Sukai Lagu",
                            tint = OledColors.PrimaryText,
                            modifier = Modifier.size(24.dp),
                        )
                    }
                }

                if (isError && playback.error != null) {
                    Spacer(Modifier.height(10.dp))
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(14.dp))
                            .background(OledColors.ErrorRed.copy(alpha = 0.14f))
                            .border(1.dp, OledColors.ErrorRed.copy(alpha = 0.35f), RoundedCornerShape(14.dp))
                            .padding(horizontal = 12.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = playback.error.code.label,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Bold,
                                color = OledColors.ErrorRed,
                            )
                            Text(
                                text = playback.error.message,
                                fontSize = 12.sp,
                                color = OledColors.PrimaryText,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                        Spacer(Modifier.width(8.dp))
                        Text(
                            text = "Coba Lagi",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Bold,
                            color = OledColors.Black,
                            modifier = Modifier
                                .clip(RoundedCornerShape(12.dp))
                                .background(OledColors.ErrorRed)
                                .clickable(onClick = onRetry)
                                .padding(horizontal = 12.dp, vertical = 6.dp),
                        )
                    }
                }

                Spacer(Modifier.height(14.dp))

                Slider(
                    value = displayFraction,
                    onValueChange = {
                        isSeeking = true
                        seekFraction = it
                    },
                    onValueChangeFinished = {
                        val target = (seekFraction * playback.durationMs).toLong()
                        onSeek(target)
                        isSeeking = false
                    },
                    colors = SliderDefaults.colors(
                        thumbColor = OledColors.PrimaryText,
                        activeTrackColor = OledColors.PrimaryText,
                        inactiveTrackColor = OledColors.BorderStrong,
                    ),
                    modifier = Modifier.fillMaxWidth(),
                )
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Text(
                        text = formatTimeMs(displayPositionMs),
                        style = TextStyle(fontSize = 11.sp, color = OledColors.SecondaryText, fontFeatureSettings = "tnum"),
                    )
                    Text(
                        text = formatTimeMs(playback.durationMs),
                        style = TextStyle(fontSize = 11.sp, color = OledColors.SecondaryText, fontFeatureSettings = "tnum"),
                    )
                }

                Spacer(Modifier.height(10.dp))

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    IconButton(onClick = onToggleShuffle) {
                        Icon(
                            imageVector = SoundwayIcons.Shuffle,
                            contentDescription = "Acak",
                            tint = if (playback.shuffleEnabled) OledColors.PrimaryText else OledColors.TertiaryText,
                            modifier = Modifier.size(22.dp),
                        )
                    }
                    IconButton(onClick = onPrevious, modifier = Modifier.size(48.dp)) {
                        Icon(
                            imageVector = SoundwayIcons.Previous,
                            contentDescription = "Sebelumnya",
                            tint = OledColors.PrimaryText,
                            modifier = Modifier.size(28.dp),
                        )
                    }
                    Box(
                        modifier = Modifier
                            .size(66.dp)
                            .clip(CircleShape)
                            .background(if (isError) OledColors.ErrorRed else OledColors.PrimaryText)
                            .clickable(onClick = onTogglePlayPause),
                        contentAlignment = Alignment.Center,
                    ) {
                        when (actionKind) {
                            PrimaryActionKind.LOADING -> LoadingDots(dotColor = OledColors.Black)
                            PrimaryActionKind.RETRY -> Icon(
                                imageVector = SoundwayIcons.Retry,
                                contentDescription = "Coba Lagi",
                                tint = OledColors.Black,
                                modifier = Modifier.size(26.dp),
                            )
                            PrimaryActionKind.PAUSE -> Icon(
                                imageVector = SoundwayIcons.Pause,
                                contentDescription = "Jeda",
                                tint = OledColors.Black,
                                modifier = Modifier.size(28.dp),
                            )
                            PrimaryActionKind.PLAY -> Icon(
                                imageVector = SoundwayIcons.Play,
                                contentDescription = "Putar",
                                tint = OledColors.Black,
                                modifier = Modifier.size(28.dp),
                            )
                        }
                    }
                    IconButton(onClick = onNext, modifier = Modifier.size(48.dp)) {
                        Icon(
                            imageVector = SoundwayIcons.Next,
                            contentDescription = "Berikutnya",
                            tint = OledColors.PrimaryText,
                            modifier = Modifier.size(28.dp),
                        )
                    }
                    IconButton(onClick = onOpenSleepTimer) {
                        Icon(
                            imageVector = SoundwayIcons.Timer,
                            contentDescription = "Sleep Timer",
                            tint = if (playback.sleepTimerPreset != SleepTimerPreset.OFF) OledColors.PrimaryText else OledColors.TertiaryText,
                            modifier = Modifier.size(22.dp),
                        )
                    }
                }

                Spacer(Modifier.height(16.dp))

                GpuSegmentedPill(
                    options = SpeedMode.entries.map { it.label },
                    selectedIndex = SpeedMode.entries.indexOf(playback.speedMode),
                    onSelected = { idx -> onSpeedModeChanged(SpeedMode.entries[idx]) },
                )

                Spacer(Modifier.height(12.dp))

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    CompactToggleChip(
                        label = "Mix Lagu",
                        active = playback.mixModeEnabled,
                        onClick = onToggleMixMode,
                        modifier = Modifier.weight(1f),
                    )
                    CompactToggleChip(
                        label = "Putar Reff Saja",
                        active = playback.chorusOnlyEnabled,
                        onClick = onToggleChorusOnly,
                        modifier = Modifier.weight(1f),
                    )
                    CompactToggleChip(
                        label = "Bass Boost",
                        active = playback.bassBoostEnabled,
                        onClick = onToggleBassBoost,
                        modifier = Modifier.weight(1f),
                    )
                }

                Spacer(Modifier.height(14.dp))

                val previewLine = playback.activeLyricLineText.ifBlank {
                    playback.lyrics?.lines?.firstOrNull()?.text.orEmpty()
                }
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(18.dp))
                        .background(OledColors.Surface)
                        .border(1.dp, OledColors.Border, RoundedCornerShape(18.dp))
                        .clickable { showLyrics = true }
                        .padding(horizontal = 14.dp, vertical = 12.dp),
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = "Pratinjau Lirik",
                            fontSize = 11.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = OledColors.SecondaryText,
                        )
                        Text(
                            text = "Buka",
                            fontSize = 11.sp,
                            color = OledColors.TertiaryText,
                        )
                    }
                    Spacer(Modifier.height(6.dp))
                    Text(
                        text = when {
                            playback.lyricsLoading -> "Memuat lirik..."
                            previewLine.isNotBlank() -> previewLine
                            else -> "Ketuk untuk melihat lirik lagu"
                        },
                        fontSize = 14.sp,
                        fontWeight = if (previewLine.isNotBlank()) FontWeight.SemiBold else FontWeight.Normal,
                        color = if (previewLine.isNotBlank()) OledColors.PrimaryText else OledColors.TertiaryText,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                    )
                }

                Spacer(Modifier.height(12.dp))
            }
        }

        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(vertical = 10.dp),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Row(
                modifier = Modifier
                    .weight(1f)
                    .height(44.dp)
                    .clip(RoundedCornerShape(16.dp))
                    .background(if (showLyrics) OledColors.PrimaryText else OledColors.SurfaceHigh)
                    .clickable { showLyrics = !showLyrics },
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.Center,
            ) {
                Icon(
                    imageVector = SoundwayIcons.Lyrics,
                    contentDescription = null,
                    tint = if (showLyrics) OledColors.Black else OledColors.PrimaryText,
                    modifier = Modifier.size(16.dp),
                )
                Spacer(Modifier.width(6.dp))
                Text(
                    text = "Lirik",
                    fontSize = 13.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = if (showLyrics) OledColors.Black else OledColors.PrimaryText,
                )
            }
            Row(
                modifier = Modifier
                    .weight(1f)
                    .height(44.dp)
                    .clip(RoundedCornerShape(16.dp))
                    .background(OledColors.SurfaceHigh)
                    .clickable(onClick = onOpenQueue),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.Center,
            ) {
                Icon(
                    imageVector = SoundwayIcons.Queue,
                    contentDescription = null,
                    tint = OledColors.PrimaryText,
                    modifier = Modifier.size(16.dp),
                )
                Spacer(Modifier.width(6.dp))
                Text(
                    text = "Antrean (${playback.queue.size})",
                    fontSize = 13.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = OledColors.PrimaryText,
                )
            }
        }
    }
}

@Composable
private fun CompactToggleChip(
    label: String,
    active: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Box(
        modifier = modifier
            .height(38.dp)
            .clip(RoundedCornerShape(14.dp))
            .background(if (active) OledColors.PrimaryText else OledColors.SurfaceHigh)
            .border(1.dp, if (active) OledColors.PrimaryText else OledColors.Border, RoundedCornerShape(14.dp))
            .clickable(onClick = onClick)
            .padding(horizontal = 8.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            text = label,
            fontSize = 11.sp,
            fontWeight = FontWeight.SemiBold,
            color = if (active) OledColors.Black else OledColors.SecondaryText,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@Composable
private fun LyricsExpandedPanel(
    playback: PlaybackUiState,
    textSize: LyricsTextSize,
    onTextSizeChanged: (LyricsTextSize) -> Unit,
    onSeek: (Long) -> Unit,
    onCloseLyrics: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val doc = playback.lyrics
    val listState = rememberLazyListState()
    var lastManualScrollMs by remember { mutableLongStateOf(0L) }

    LaunchedEffect(listState.isScrollInProgress) {
        if (listState.isScrollInProgress) {
            lastManualScrollMs = System.currentTimeMillis()
        }
    }

    LaunchedEffect(playback.activeLyricIndex) {
        val idx = playback.activeLyricIndex
        if (doc?.synced == true && idx >= 0 && idx < doc.lines.size) {
            val paused = System.currentTimeMillis() - lastManualScrollMs < 3000L
            if (!paused) {
                delay(80L)
                listState.animateScrollToItem((idx - 2).coerceAtLeast(0))
            }
        }
    }

    Column(
        modifier = modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(22.dp))
            .background(OledColors.Surface)
            .border(1.dp, OledColors.Border, RoundedCornerShape(22.dp))
            .padding(16.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Text(
                text = "Lirik Lagu",
                fontSize = 15.sp,
                fontWeight = FontWeight.Bold,
                color = OledColors.PrimaryText,
            )
            Text(
                text = "Tutup",
                fontSize = 12.sp,
                color = OledColors.SecondaryText,
                modifier = Modifier
                    .clip(RoundedCornerShape(10.dp))
                    .clickable(onClick = onCloseLyrics)
                    .padding(horizontal = 8.dp, vertical = 4.dp),
            )
        }
        Spacer(Modifier.height(10.dp))
        GpuSegmentedPill(
            options = LyricsTextSize.entries.map { it.label },
            selectedIndex = LyricsTextSize.entries.indexOf(textSize),
            onSelected = { onTextSizeChanged(LyricsTextSize.entries[it]) },
            height = 34.dp,
        )
        Spacer(Modifier.height(14.dp))

        when {
            playback.lyricsLoading -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                LoadingDots()
            }
            doc == null || doc.lines.isEmpty() -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Text(
                    text = "Lirik belum tersedia",
                    fontSize = 14.sp,
                    color = OledColors.SecondaryText,
                )
            }
            else -> LazyColumn(
                state = listState,
                contentPadding = PaddingValues(vertical = 18.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp),
                modifier = Modifier.fillMaxSize(),
            ) {
                itemsIndexed(doc.lines) { index, line ->
                    val isActive = doc.synced && index == playback.activeLyricIndex
                    val displayText = if (isActive && line.words.isNotEmpty()) {
                        buildAnnotatedString {
                            line.words.forEachIndexed { wIdx, word ->
                                val sung = playback.positionMs >= word.startMs
                                withStyle(
                                    SpanStyle(
                                        color = if (sung) OledColors.PrimaryText else OledColors.LyricUpcoming,
                                        fontWeight = FontWeight.Bold,
                                    ),
                                ) {
                                    append(word.text)
                                }
                                if (wIdx < line.words.lastIndex) append(" ")
                            }
                        }
                    } else {
                        buildAnnotatedString {
                            withStyle(
                                SpanStyle(
                                    color = if (isActive || !doc.synced) OledColors.PrimaryText else OledColors.LyricInactive,
                                    fontWeight = if (isActive) FontWeight.Bold else FontWeight.Medium,
                                ),
                            ) {
                                append(line.text)
                            }
                        }
                    }

                    Text(
                        text = displayText,
                        fontSize = if (isActive) (textSize.sp + 2f).sp else textSize.sp.sp,
                        lineHeight = (textSize.sp * 1.42f).sp,
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(10.dp))
                            .clickable(enabled = doc.synced) { onSeek(line.startMs) }
                            .padding(vertical = 2.dp),
                    )
                }
            }
        }
    }
}
