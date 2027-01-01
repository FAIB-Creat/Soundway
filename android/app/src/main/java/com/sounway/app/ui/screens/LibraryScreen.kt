package com.sounway.app.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.sounway.app.core.Playlist
import com.sounway.app.core.Track
import com.sounway.app.ui.components.ArtworkImage
import com.sounway.app.ui.components.GpuSegmentedPill
import com.sounway.app.ui.components.SoundwayIcons
import com.sounway.app.ui.theme.OledColors

@Composable
fun LibraryScreen(
    likedTracks: List<Track>,
    playlists: List<Playlist>,
    recentHistory: List<Track>,
    currentTrackKey: String?,
    onPlayTrack: (Track, List<Track>) -> Unit,
    onCreatePlaylist: (String) -> Unit,
    onRenamePlaylist: (Playlist, String) -> Unit,
    onDeletePlaylist: (Playlist) -> Unit,
    onRemoveFromPlaylist: (Playlist, Track) -> Unit,
    onReorderPlaylistTrack: (Playlist, Int, Int) -> Unit,
    onExportBackup: () -> Unit,
    onImportBackup: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    var selectedTab by remember { mutableIntStateOf(0) }
    var openedPlaylist by remember { mutableStateOf<Playlist?>(null) }
    var showCreateDialog by remember { mutableStateOf(false) }
    var renameTarget by remember { mutableStateOf<Playlist?>(null) }
    var showImportDialog by remember { mutableStateOf(false) }

    val syncedOpenPlaylist = openedPlaylist?.let { open ->
        playlists.firstOrNull { it.id == open.id }
    }

    Column(
        modifier = modifier
            .fillMaxSize()
            .background(OledColors.Black)
            .padding(horizontal = 16.dp),
    ) {
        Spacer(Modifier.height(12.dp))
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = syncedOpenPlaylist?.name ?: "Koleksi",
                fontSize = 26.sp,
                fontWeight = FontWeight.Bold,
                color = OledColors.PrimaryText,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
            if (syncedOpenPlaylist != null) {
                Text(
                    text = "Kembali",
                    fontSize = 12.sp,
                    color = OledColors.SecondaryText,
                    modifier = Modifier
                        .clip(CircleShape)
                        .background(OledColors.SurfaceHigh)
                        .clickable { openedPlaylist = null }
                        .padding(horizontal = 12.dp, vertical = 8.dp),
                )
            } else {
                IconButton(
                    onClick = { showCreateDialog = true },
                    modifier = Modifier
                        .size(40.dp)
                        .clip(CircleShape)
                        .background(OledColors.SurfaceHigh),
                ) {
                    Icon(SoundwayIcons.Plus, contentDescription = "Buat Playlist", tint = OledColors.PrimaryText, modifier = Modifier.size(18.dp))
                }
            }
        }
        Spacer(Modifier.height(12.dp))

        if (syncedOpenPlaylist != null) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(12.dp))
                        .background(OledColors.SurfaceHigh)
                        .clickable { renameTarget = syncedOpenPlaylist }
                        .padding(horizontal = 12.dp, vertical = 8.dp),
                ) {
                    Text("Ubah Nama", fontSize = 12.sp, color = OledColors.PrimaryText)
                }
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(12.dp))
                        .background(OledColors.ErrorRed.copy(alpha = 0.16f))
                        .clickable {
                            onDeletePlaylist(syncedOpenPlaylist)
                            openedPlaylist = null
                        }
                        .padding(horizontal = 12.dp, vertical = 8.dp),
                ) {
                    Text("Hapus Playlist", fontSize = 12.sp, color = OledColors.ErrorRed)
                }
            }
            Spacer(Modifier.height(12.dp))
            val plTracks = syncedOpenPlaylist.items.map { it.track }
            if (plTracks.isEmpty()) {
                Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    Text("Playlist masih kosong", fontSize = 13.sp, color = OledColors.SecondaryText)
                }
            } else {
                LazyColumn(
                    contentPadding = PaddingValues(bottom = 180.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    itemsIndexed(plTracks, key = { idx, t -> "${t.canonicalKey}_$idx" }) { index, track ->
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            TrackListRow(
                                track = track,
                                isActive = track.canonicalKey == currentTrackKey,
                                onClick = { onPlayTrack(track, plTracks) },
                                modifier = Modifier.weight(1f),
                            )
                            IconButton(
                                onClick = { onReorderPlaylistTrack(syncedOpenPlaylist, index, index - 1) },
                                enabled = index > 0,
                                modifier = Modifier.size(32.dp),
                            ) {
                                Icon(
                                    imageVector = SoundwayIcons.ArrowUp,
                                    contentDescription = "Naik",
                                    tint = if (index > 0) OledColors.PrimaryText else OledColors.TertiaryText,
                                    modifier = Modifier.size(16.dp),
                                )
                            }
                            IconButton(
                                onClick = { onReorderPlaylistTrack(syncedOpenPlaylist, index, index + 1) },
                                enabled = index < plTracks.lastIndex,
                                modifier = Modifier.size(32.dp),
                            ) {
                                Icon(
                                    imageVector = SoundwayIcons.ArrowDown,
                                    contentDescription = "Turun",
                                    tint = if (index < plTracks.lastIndex) OledColors.PrimaryText else OledColors.TertiaryText,
                                    modifier = Modifier.size(16.dp),
                                )
                            }
                            IconButton(
                                onClick = { onRemoveFromPlaylist(syncedOpenPlaylist, track) },
                                modifier = Modifier.size(32.dp),
                            ) {
                                Icon(SoundwayIcons.Trash, contentDescription = "Hapus", tint = OledColors.ErrorRed, modifier = Modifier.size(16.dp))
                            }
                        }
                    }
                }
            }
        } else {
            GpuSegmentedPill(
                options = listOf("Disukai", "Playlist", "Riwayat"),
                selectedIndex = selectedTab,
                onSelected = { selectedTab = it },
            )
            Spacer(Modifier.height(14.dp))

            when (selectedTab) {
                0 -> {
                    if (likedTracks.isEmpty()) {
                        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                            Text("Belum ada lagu disukai", fontSize = 13.sp, color = OledColors.SecondaryText)
                        }
                    } else {
                        LazyColumn(
                            contentPadding = PaddingValues(bottom = 180.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            items(likedTracks, key = { it.canonicalKey }) { track ->
                                TrackListRow(
                                    track = track,
                                    isActive = track.canonicalKey == currentTrackKey,
                                    onClick = { onPlayTrack(track, likedTracks) },
                                )
                            }
                        }
                    }
                }
                1 -> {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Box(
                            modifier = Modifier
                                .weight(1f)
                                .clip(RoundedCornerShape(14.dp))
                                .background(OledColors.SurfaceHigh)
                                .border(1.dp, OledColors.Border, RoundedCornerShape(14.dp))
                                .clickable(onClick = onExportBackup)
                                .padding(vertical = 10.dp),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text("Ekspor JSON", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = OledColors.PrimaryText)
                        }
                        Box(
                            modifier = Modifier
                                .weight(1f)
                                .clip(RoundedCornerShape(14.dp))
                                .background(OledColors.SurfaceHigh)
                                .border(1.dp, OledColors.Border, RoundedCornerShape(14.dp))
                                .clickable { showImportDialog = true }
                                .padding(vertical = 10.dp),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text("Impor JSON", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = OledColors.PrimaryText)
                        }
                    }
                    Spacer(Modifier.height(12.dp))
                    if (playlists.isEmpty()) {
                        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                            Text("Belum ada playlist. Tekan + untuk membuat.", fontSize = 13.sp, color = OledColors.SecondaryText)
                        }
                    } else {
                        LazyColumn(
                            contentPadding = PaddingValues(bottom = 180.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            items(playlists, key = { it.id }) { pl ->
                                val coverUrls = pl.items
                                    .map { it.track.artworkUrl }
                                    .filter { it.isNotBlank() }
                                    .distinct()
                                    .take(4)
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clip(RoundedCornerShape(16.dp))
                                        .background(OledColors.SurfaceHigh)
                                        .border(1.dp, OledColors.Border, RoundedCornerShape(16.dp))
                                        .clickable { openedPlaylist = pl }
                                        .padding(14.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    PlaylistMosaicCover(urls = coverUrls)
                                    Spacer(Modifier.width(12.dp))
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(pl.name, fontSize = 15.sp, fontWeight = FontWeight.SemiBold, color = OledColors.PrimaryText)
                                        Text("${pl.items.size} lagu", fontSize = 12.sp, color = OledColors.SecondaryText)
                                    }
                                }
                            }
                        }
                    }
                }
                else -> {
                    if (recentHistory.isEmpty()) {
                        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                            Text("Belum ada riwayat putar", fontSize = 13.sp, color = OledColors.SecondaryText)
                        }
                    } else {
                        LazyColumn(
                            contentPadding = PaddingValues(bottom = 180.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            items(recentHistory, key = { it.canonicalKey }) { track ->
                                TrackListRow(
                                    track = track,
                                    isActive = track.canonicalKey == currentTrackKey,
                                    onClick = { onPlayTrack(track, recentHistory) },
                                )
                            }
                        }
                    }
                }
            }
        }
    }

    if (showCreateDialog) {
        TextInputDialog(
            title = "Buat Playlist Baru",
            initialValue = "",
            placeholder = "Nama playlist",
            confirmLabel = "Buat",
            onDismiss = { showCreateDialog = false },
            onConfirm = {
                onCreatePlaylist(it)
                showCreateDialog = false
            },
        )
    }

    renameTarget?.let { target ->
        TextInputDialog(
            title = "Ubah Nama Playlist",
            initialValue = target.name,
            placeholder = "Nama baru",
            confirmLabel = "Simpan",
            onDismiss = { renameTarget = null },
            onConfirm = {
                onRenamePlaylist(target, it)
                renameTarget = null
            },
        )
    }

    if (showImportDialog) {
        TextInputDialog(
            title = "Impor Backup JSON",
            initialValue = "",
            placeholder = "Tempel teks JSON backup",
            confirmLabel = "Impor",
            onDismiss = { showImportDialog = false },
            onConfirm = {
                onImportBackup(it)
                showImportDialog = false
            },
        )
    }
}

@Composable
private fun PlaylistMosaicCover(urls: List<String>) {
    if (urls.isEmpty()) {
        Box(
            modifier = Modifier
                .size(48.dp)
                .clip(RoundedCornerShape(12.dp))
                .background(OledColors.SurfacePill),
            contentAlignment = Alignment.Center,
        ) {
            Icon(
                imageVector = SoundwayIcons.Library,
                contentDescription = null,
                tint = OledColors.PrimaryText,
                modifier = Modifier.size(20.dp),
            )
        }
        return
    }
    if (urls.size < 4) {
        ArtworkImage(
            url = urls.first(),
            contentDescription = null,
            maxPx = 140,
            shape = RoundedCornerShape(12.dp),
            modifier = Modifier.size(48.dp),
        )
        return
    }
    Column(
        modifier = Modifier
            .size(48.dp)
            .clip(RoundedCornerShape(12.dp)),
        verticalArrangement = Arrangement.spacedBy(1.dp),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f),
            horizontalArrangement = Arrangement.spacedBy(1.dp),
        ) {
            ArtworkImage(
                url = urls[0],
                contentDescription = null,
                maxPx = 96,
                shape = RoundedCornerShape(0.dp),
                modifier = Modifier
                    .weight(1f)
                    .fillMaxSize(),
            )
            ArtworkImage(
                url = urls[1],
                contentDescription = null,
                maxPx = 96,
                shape = RoundedCornerShape(0.dp),
                modifier = Modifier
                    .weight(1f)
                    .fillMaxSize(),
            )
        }
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f),
            horizontalArrangement = Arrangement.spacedBy(1.dp),
        ) {
            ArtworkImage(
                url = urls[2],
                contentDescription = null,
                maxPx = 96,
                shape = RoundedCornerShape(0.dp),
                modifier = Modifier
                    .weight(1f)
                    .fillMaxSize(),
            )
            ArtworkImage(
                url = urls[3],
                contentDescription = null,
                maxPx = 96,
                shape = RoundedCornerShape(0.dp),
                modifier = Modifier
                    .weight(1f)
                    .fillMaxSize(),
            )
        }
    }
}

@Composable
private fun TextInputDialog(
    title: String,
    initialValue: String,
    placeholder: String,
    confirmLabel: String,
    onDismiss: () -> Unit,
    onConfirm: (String) -> Unit,
) {
    var value by remember { mutableStateOf(initialValue) }
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = OledColors.SurfaceHigh,
        titleContentColor = OledColors.PrimaryText,
        title = { Text(title, fontWeight = FontWeight.Bold) },
        text = {
            OutlinedTextField(
                value = value,
                onValueChange = { value = it },
                placeholder = { Text(placeholder, color = OledColors.TertiaryText) },
                colors = OutlinedTextFieldDefaults.colors(
                    focusedTextColor = OledColors.PrimaryText,
                    unfocusedTextColor = OledColors.PrimaryText,
                    focusedBorderColor = OledColors.PrimaryText,
                    unfocusedBorderColor = OledColors.BorderStrong,
                ),
            )
        },
        confirmButton = {
            TextButton(onClick = { onConfirm(value) }) {
                Text(confirmLabel, color = OledColors.PrimaryText, fontWeight = FontWeight.Bold)
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text("Batal", color = OledColors.SecondaryText)
            }
        },
    )
}
