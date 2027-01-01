package com.sounway.app.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.sounway.app.core.LyricsTextSize
import com.sounway.app.core.PlaybackUiState
import com.sounway.app.core.Playlist
import com.sounway.app.core.SleepTimerPreset
import com.sounway.app.core.SpeedMode
import com.sounway.app.core.Track
import com.sounway.app.ui.theme.OledColors

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun QueueBottomSheet(
    playback: PlaybackUiState,
    onDismiss: () -> Unit,
    onPlayTrack: (Track) -> Unit,
    onMoveUp: (Int) -> Unit,
    onMoveDown: (Int) -> Unit,
    onRemove: (Track) -> Unit,
) {
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        containerColor = OledColors.Surface,
        contentColor = OledColors.PrimaryText,
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 18.dp)
                .padding(bottom = 26.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = "Antrean Putar",
                    fontSize = 18.sp,
                    fontWeight = FontWeight.Bold,
                    color = OledColors.PrimaryText,
                )
                Text(
                    text = "${playback.queue.size} lagu",
                    fontSize = 12.sp,
                    color = OledColors.SecondaryText,
                    modifier = Modifier
                        .clip(CircleShape)
                        .background(OledColors.SurfaceHigh)
                        .padding(horizontal = 10.dp, vertical = 4.dp),
                )
            }

            playback.currentTrack?.let { current ->
                Spacer(Modifier.height(14.dp))
                Text("Sedang Diputar", fontSize = 11.sp, color = OledColors.TertiaryText)
                Spacer(Modifier.height(6.dp))
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(14.dp))
                        .background(OledColors.SurfaceHigh)
                        .border(1.dp, OledColors.BorderStrong, RoundedCornerShape(14.dp))
                        .padding(10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    ArtworkImage(current.artworkUrl, current.title, maxPx = 140, modifier = Modifier.size(44.dp))
                    Spacer(Modifier.width(12.dp))
                    Column(modifier = Modifier.weight(1f)) {
                        Text(current.title, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text(current.artist, fontSize = 12.sp, color = OledColors.SecondaryText, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                    EqualizerBars(active = true)
                }
            }

            Spacer(Modifier.height(16.dp))
            Text("Berikutnya", fontSize = 11.sp, color = OledColors.TertiaryText)
            Spacer(Modifier.height(6.dp))

            if (playback.queue.isEmpty()) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(120.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Text("Antrean kosong. Lagu baru akan dimuat otomatis.", fontSize = 13.sp, color = OledColors.SecondaryText)
                }
            } else {
                LazyColumn(
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(max = 360.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    itemsIndexed(playback.queue, key = { idx, item -> "${item.id}_$idx" }) { index, track ->
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(14.dp))
                                .background(OledColors.SurfaceHigh)
                                .clickable { onPlayTrack(track) }
                                .padding(horizontal = 10.dp, vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            ArtworkImage(track.artworkUrl, track.title, maxPx = 128, modifier = Modifier.size(40.dp))
                            Spacer(Modifier.width(10.dp))
                            Column(modifier = Modifier.weight(1f)) {
                                Text(track.title, fontSize = 13.sp, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                Text(track.artist, fontSize = 11.sp, color = OledColors.SecondaryText, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                            IconButton(
                                onClick = { onMoveUp(index) },
                                enabled = index > 0,
                                modifier = Modifier.size(30.dp),
                            ) {
                                Icon(SoundwayIcons.ArrowUp, contentDescription = "Naik", tint = if (index > 0) OledColors.PrimaryText else OledColors.TertiaryText, modifier = Modifier.size(16.dp))
                            }
                            IconButton(
                                onClick = { onMoveDown(index) },
                                enabled = index < playback.queue.lastIndex,
                                modifier = Modifier.size(30.dp),
                            ) {
                                Icon(SoundwayIcons.ArrowDown, contentDescription = "Turun", tint = if (index < playback.queue.lastIndex) OledColors.PrimaryText else OledColors.TertiaryText, modifier = Modifier.size(16.dp))
                            }
                            IconButton(
                                onClick = { onRemove(track) },
                                modifier = Modifier.size(30.dp),
                            ) {
                                Icon(SoundwayIcons.Trash, contentDescription = "Hapus", tint = OledColors.ErrorRed, modifier = Modifier.size(15.dp))
                            }
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PlayerSettingsBottomSheet(
    playback: PlaybackUiState,
    lyricsTextSize: LyricsTextSize,
    initialTab: Int = 0,
    onDismiss: () -> Unit,
    onSpeedModeChanged: (SpeedMode) -> Unit,
    onLyricsSizeChanged: (LyricsTextSize) -> Unit,
    onVolumeChanged: (Float) -> Unit,
    onBassBoostChanged: (Boolean) -> Unit,
    onNightComfortChanged: (Boolean) -> Unit,
    onSleepTimerChanged: (SleepTimerPreset) -> Unit,
) {
    var selectedTab by remember(initialTab) { mutableIntStateOf(initialTab.coerceIn(0, 1)) }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        containerColor = OledColors.Surface,
        contentColor = OledColors.PrimaryText,
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 20.dp)
                .padding(bottom = 28.dp),
        ) {
            Text(
                text = "Pengaturan Pemutar",
                fontSize = 18.sp,
                fontWeight = FontWeight.Bold,
                color = OledColors.PrimaryText,
            )
            Spacer(Modifier.height(14.dp))
            GpuSegmentedPill(
                options = listOf("Pengaturan", "Sleep Timer"),
                selectedIndex = selectedTab,
                onSelected = { selectedTab = it },
            )
            Spacer(Modifier.height(18.dp))

            if (selectedTab == 0) {
                Text("Ukuran Teks Lirik", fontSize = 12.sp, color = OledColors.SecondaryText)
                Spacer(Modifier.height(8.dp))
                GpuSegmentedPill(
                    options = LyricsTextSize.entries.map { it.label },
                    selectedIndex = LyricsTextSize.entries.indexOf(lyricsTextSize),
                    onSelected = { onLyricsSizeChanged(LyricsTextSize.entries[it]) },
                )

                Spacer(Modifier.height(16.dp))
                Text("Kecepatan Putar", fontSize = 12.sp, color = OledColors.SecondaryText)
                Spacer(Modifier.height(8.dp))
                GpuSegmentedPill(
                    options = SpeedMode.entries.map { it.label },
                    selectedIndex = SpeedMode.entries.indexOf(playback.speedMode),
                    onSelected = { onSpeedModeChanged(SpeedMode.entries[it]) },
                )

                Spacer(Modifier.height(16.dp))
                Text(
                    text = "Pengatur Volume Presisi (${(playback.volume * 100).toInt()}%)",
                    fontSize = 12.sp,
                    color = OledColors.SecondaryText,
                )
                Slider(
                    value = playback.volume,
                    onValueChange = onVolumeChanged,
                    colors = SliderDefaults.colors(
                        thumbColor = OledColors.PrimaryText,
                        activeTrackColor = OledColors.PrimaryText,
                        inactiveTrackColor = OledColors.BorderStrong,
                    ),
                )

                Spacer(Modifier.height(8.dp))
                SettingsToggleRow(
                    title = "Bass Boost",
                    subtitle = "Pertebal frekuensi rendah secara lembut",
                    checked = playback.bassBoostEnabled,
                    onCheckedChange = onBassBoostChanged,
                )
                Spacer(Modifier.height(8.dp))
                SettingsToggleRow(
                    title = "Night Comfort Mode",
                    subtitle = "Limiter halus agar volume lebih nyaman di malam hari",
                    checked = playback.nightComfortEnabled,
                    onCheckedChange = onNightComfortChanged,
                )
            } else {
                if (playback.sleepTimerPreset != SleepTimerPreset.OFF && playback.sleepTimerRemainingSec > 0) {
                    Text(
                        text = "Sisa waktu: ${formatTimeMs(playback.sleepTimerRemainingSec * 1000L)}",
                        fontSize = 13.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = OledColors.PrimaryText,
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(14.dp))
                            .background(OledColors.SurfaceHigh)
                            .padding(12.dp),
                    )
                    Spacer(Modifier.height(12.dp))
                }
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    SleepTimerPreset.entries.forEach { preset ->
                        val active = playback.sleepTimerPreset == preset
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(14.dp))
                                .background(if (active) OledColors.PrimaryText else OledColors.SurfaceHigh)
                                .clickable { onSleepTimerChanged(preset) }
                                .padding(horizontal = 16.dp, vertical = 13.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                text = preset.label,
                                fontSize = 14.sp,
                                fontWeight = if (active) FontWeight.Bold else FontWeight.Medium,
                                color = if (active) OledColors.Black else OledColors.PrimaryText,
                            )
                            if (active) {
                                Icon(SoundwayIcons.Check, contentDescription = null, tint = OledColors.Black, modifier = Modifier.size(18.dp))
                            }
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AddToPlaylistBottomSheet(
    track: Track,
    playlists: List<Playlist>,
    onDismiss: () -> Unit,
    onSelectPlaylist: (Playlist) -> Unit,
    onCreateNew: () -> Unit,
) {
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        containerColor = OledColors.Surface,
        contentColor = OledColors.PrimaryText,
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 20.dp)
                .padding(bottom = 26.dp),
        ) {
            Text("Tambahkan ke Playlist", fontSize = 17.sp, fontWeight = FontWeight.Bold)
            Spacer(Modifier.height(4.dp))
            Text(track.title, fontSize = 12.sp, color = OledColors.SecondaryText, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Spacer(Modifier.height(14.dp))

            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(14.dp))
                    .background(OledColors.PrimaryText)
                    .clickable(onClick = onCreateNew)
                    .padding(horizontal = 14.dp, vertical = 12.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(SoundwayIcons.Plus, contentDescription = null, tint = OledColors.Black, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(10.dp))
                Text("Buat Playlist Baru", fontSize = 14.sp, fontWeight = FontWeight.Bold, color = OledColors.Black)
            }

            Spacer(Modifier.height(10.dp))
            playlists.forEach { pl ->
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(vertical = 4.dp)
                        .clip(RoundedCornerShape(14.dp))
                        .background(OledColors.SurfaceHigh)
                        .clickable { onSelectPlaylist(pl) }
                        .padding(horizontal = 14.dp, vertical = 12.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(pl.name, fontSize = 14.sp, fontWeight = FontWeight.Medium)
                    Text("${pl.items.size} lagu", fontSize = 12.sp, color = OledColors.SecondaryText)
                }
            }
        }
    }
}

@Composable
fun SettingsToggleRow(
    title: String,
    subtitle: String,
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(OledColors.SurfaceHigh)
            .border(1.dp, OledColors.Border, RoundedCornerShape(16.dp))
            .clickable { onCheckedChange(!checked) }
            .padding(horizontal = 14.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(modifier = Modifier.weight(1f)) {
            Text(title, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = OledColors.PrimaryText)
            Spacer(Modifier.height(2.dp))
            Text(subtitle, fontSize = 12.sp, color = OledColors.SecondaryText)
        }
        Spacer(Modifier.width(10.dp))
        Switch(
            checked = checked,
            onCheckedChange = onCheckedChange,
            colors = SwitchDefaults.colors(
                checkedThumbColor = OledColors.Black,
                checkedTrackColor = OledColors.PrimaryText,
                uncheckedThumbColor = OledColors.SecondaryText,
                uncheckedTrackColor = OledColors.SurfacePill,
            ),
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ArtistDetailBottomSheet(
    artistName: String,
    tracks: List<Track>,
    isLoading: Boolean,
    currentTrackKey: String?,
    onDismiss: () -> Unit,
    onPlayTrack: (Track, List<Track>) -> Unit,
    onAddTrackToPlaylist: (Track) -> Unit,
) {
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        containerColor = OledColors.Surface,
        contentColor = OledColors.PrimaryText,
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 18.dp)
                .padding(bottom = 26.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = artistName,
                        fontSize = 20.sp,
                        fontWeight = FontWeight.Bold,
                        color = OledColors.PrimaryText,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Text(
                        text = if (isLoading) "Memuat lagu populer..." else "${tracks.size} lagu terkait",
                        fontSize = 12.sp,
                        color = OledColors.SecondaryText,
                    )
                }
                if (tracks.isNotEmpty()) {
                    Box(
                        modifier = Modifier
                            .clip(CircleShape)
                            .background(OledColors.PrimaryText)
                            .clickable { onPlayTrack(tracks.first(), tracks) }
                            .padding(horizontal = 14.dp, vertical = 8.dp),
                    ) {
                        Text(
                            text = "Putar Semua",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Bold,
                            color = OledColors.Black,
                        )
                    }
                }
            }
            Spacer(Modifier.height(14.dp))
            when {
                isLoading -> Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(160.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    LoadingDots()
                }
                tracks.isEmpty() -> Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(120.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        text = "Belum ada lagu ditemukan untuk artis ini.",
                        fontSize = 13.sp,
                        color = OledColors.SecondaryText,
                    )
                }
                else -> LazyColumn(
                    modifier = Modifier
                        .fillMaxWidth()
                        .heightIn(max = 380.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    itemsIndexed(tracks, key = { idx, t -> "artist_${t.id}_$idx" }) { _, track ->
                        val active = track.canonicalKey == currentTrackKey
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(14.dp))
                                .background(if (active) OledColors.SurfacePill else OledColors.SurfaceHigh)
                                .border(
                                    1.dp,
                                    if (active) OledColors.BorderStrong else OledColors.Border,
                                    RoundedCornerShape(14.dp),
                                )
                                .clickable { onPlayTrack(track, tracks) }
                                .padding(horizontal = 10.dp, vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            ArtworkImage(track.artworkUrl, track.title, maxPx = 140, modifier = Modifier.size(42.dp))
                            Spacer(Modifier.width(10.dp))
                            Column(modifier = Modifier.weight(1f)) {
                                Text(track.title, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                Text(track.artist, fontSize = 11.sp, color = OledColors.SecondaryText, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                            IconButton(onClick = { onAddTrackToPlaylist(track) }, modifier = Modifier.size(36.dp)) {
                                Icon(SoundwayIcons.More, contentDescription = "Tambah ke Playlist", tint = OledColors.SecondaryText, modifier = Modifier.size(16.dp))
                            }
                        }
                    }
                }
            }
        }
    }
}

