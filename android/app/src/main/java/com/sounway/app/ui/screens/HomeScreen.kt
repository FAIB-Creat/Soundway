package com.sounway.app.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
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
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.sounway.app.core.HomeFeedState
import com.sounway.app.core.MoodCategory
import com.sounway.app.core.Track
import com.sounway.app.core.ViralRegion
import com.sounway.app.ui.components.ArtworkImage
import com.sounway.app.ui.components.GpuSegmentedPill
import com.sounway.app.ui.components.LoadingDots
import com.sounway.app.ui.components.PlaybackUiTruth
import com.sounway.app.ui.components.SoundwayIcons
import com.sounway.app.ui.theme.OledColors

@Composable
fun HomeScreen(
    feed: HomeFeedState,
    recentHistory: List<Track>,
    currentTrackKey: String?,
    onSelectMood: (MoodCategory) -> Unit,
    onSelectViralRegion: (ViralRegion) -> Unit,
    onPlayTrack: (Track, List<Track>) -> Unit,
    onAddTrackToPlaylist: (Track) -> Unit,
    onOpenSettings: () -> Unit,
    onRefresh: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val activeMoodTracks = feed.moodTracks[feed.selectedMood].orEmpty()
    val quickGrid = activeMoodTracks.take(4)
    val heroTrack = activeMoodTracks.firstOrNull()
    val viralList = when (feed.selectedViralRegion) {
        ViralRegion.INDONESIA -> feed.viralIndonesia
        ViralRegion.GLOBAL -> feed.viralGlobal
    }

    LazyColumn(
        modifier = modifier
            .fillMaxSize()
            .background(OledColors.Black),
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 180.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Column {
                    Text(
                        text = "Soundway",
                        fontSize = 26.sp,
                        fontWeight = FontWeight.Bold,
                        color = OledColors.PrimaryText,
                        letterSpacing = (-0.5).sp,
                    )
                    Text(
                        text = "Beranda",
                        fontSize = 12.sp,
                        color = OledColors.SecondaryText,
                    )
                }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    if (feed.isLoading) {
                        LoadingDots(modifier = Modifier.padding(end = 10.dp))
                    } else {
                        Text(
                            text = "Segarkan",
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Medium,
                            color = OledColors.SecondaryText,
                            modifier = Modifier
                                .clip(CircleShape)
                                .background(OledColors.SurfaceHigh)
                                .clickable(onClick = onRefresh)
                                .padding(horizontal = 10.dp, vertical = 6.dp),
                        )
                        Spacer(Modifier.width(6.dp))
                    }
                    IconButton(
                        onClick = onOpenSettings,
                        modifier = Modifier
                            .size(38.dp)
                            .clip(CircleShape)
                            .background(OledColors.SurfaceHigh),
                    ) {
                        Icon(
                            imageVector = SoundwayIcons.Settings,
                            contentDescription = "Pengaturan",
                            tint = OledColors.PrimaryText,
                            modifier = Modifier.size(18.dp),
                        )
                    }
                }
            }
        }

        item {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                MoodCategory.entries.forEach { mood ->
                    val selected = feed.selectedMood == mood
                    Box(
                        modifier = Modifier
                            .clip(CircleShape)
                            .background(if (selected) OledColors.PrimaryText else OledColors.SurfaceHigh)
                            .border(
                                1.dp,
                                if (selected) OledColors.PrimaryText else OledColors.Border,
                                CircleShape,
                            )
                            .clickable { onSelectMood(mood) }
                            .padding(horizontal = 14.dp, vertical = 8.dp),
                    ) {
                        Text(
                            text = mood.label,
                            fontSize = 12.sp,
                            fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
                            color = if (selected) OledColors.Black else OledColors.PrimaryText,
                        )
                    }
                }
            }
        }

        if (quickGrid.isNotEmpty()) {
            item {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    quickGrid.chunked(2).forEach { pair ->
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            pair.forEach { track ->
                                val isActive = track.canonicalKey == currentTrackKey
                                Row(
                                    modifier = Modifier
                                        .weight(1f)
                                        .height(58.dp)
                                        .clip(RoundedCornerShape(14.dp))
                                        .background(if (isActive) OledColors.SurfacePill else OledColors.SurfaceHigh)
                                        .border(
                                            1.dp,
                                            if (isActive) OledColors.BorderStrong else OledColors.Border,
                                            RoundedCornerShape(14.dp),
                                        )
                                        .clickable { onPlayTrack(track, activeMoodTracks) }
                                        .padding(6.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    ArtworkImage(
                                        url = track.artworkUrl,
                                        contentDescription = track.title,
                                        maxPx = 140,
                                        shape = RoundedCornerShape(10.dp),
                                        modifier = Modifier.size(46.dp),
                                    )
                                    Spacer(Modifier.width(8.dp))
                                    Text(
                                        text = track.title,
                                        fontSize = 12.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        color = OledColors.PrimaryText,
                                        maxLines = 2,
                                        overflow = TextOverflow.Ellipsis,
                                        lineHeight = 15.sp,
                                        modifier = Modifier.weight(1f),
                                    )
                                }
                            }
                            if (pair.size == 1) Spacer(Modifier.weight(1f))
                        }
                    }
                }
            }
        }

        if (heroTrack != null) {
            item {
                Text(
                    text = "Pilihan Utama",
                    fontSize = 16.sp,
                    fontWeight = FontWeight.Bold,
                    color = OledColors.PrimaryText,
                )
                Spacer(Modifier.height(8.dp))
                val heroWash = PlaybackUiTruth.artworkWashColor(heroTrack.canonicalKey)
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(22.dp))
                        .background(
                            Brush.horizontalGradient(
                                colors = listOf(heroWash, OledColors.Surface),
                            ),
                        )
                        .border(1.dp, OledColors.BorderStrong, RoundedCornerShape(22.dp))
                        .clickable { onPlayTrack(heroTrack, activeMoodTracks) }
                        .padding(14.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    ArtworkImage(
                        url = heroTrack.artworkUrl,
                        contentDescription = heroTrack.title,
                        maxPx = 320,
                        shape = RoundedCornerShape(16.dp),
                        modifier = Modifier.size(92.dp),
                    )
                    Spacer(Modifier.width(14.dp))
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = feed.selectedMood.label,
                            fontSize = 11.sp,
                            color = OledColors.SecondaryText,
                        )
                        Spacer(Modifier.height(4.dp))
                        Text(
                            text = heroTrack.title,
                            fontSize = 18.sp,
                            fontWeight = FontWeight.Bold,
                            color = OledColors.PrimaryText,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Spacer(Modifier.height(3.dp))
                        Text(
                            text = heroTrack.artist,
                            fontSize = 13.sp,
                            color = OledColors.SecondaryText,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Spacer(Modifier.height(10.dp))
                        Box(
                            modifier = Modifier
                                .clip(CircleShape)
                                .background(OledColors.PrimaryText)
                                .padding(horizontal = 14.dp, vertical = 6.dp),
                        ) {
                            Text(
                                text = "Putar Sekarang",
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Bold,
                                color = OledColors.Black,
                            )
                        }
                    }
                }
            }
        }

        item {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(
                    text = "Sedang Viral di TikTok",
                    fontSize = 17.sp,
                    fontWeight = FontWeight.Bold,
                    color = OledColors.PrimaryText,
                )
                GpuSegmentedPill(
                    options = ViralRegion.entries.map { it.label },
                    selectedIndex = ViralRegion.entries.indexOf(feed.selectedViralRegion),
                    onSelected = { onSelectViralRegion(ViralRegion.entries[it]) },
                    height = 38.dp,
                )
            }
        }

        if (viralList.isEmpty()) {
            item {
                Text(
                    text = if (feed.isLoading) "Memuat tangga lagu viral..." else "Belum ada data tangga lagu.",
                    fontSize = 13.sp,
                    color = OledColors.SecondaryText,
                    modifier = Modifier.padding(vertical = 18.dp),
                )
            }
        } else {
            itemsIndexed(viralList, key = { idx, t -> "${feed.selectedViralRegion}_${t.id}_$idx" }) { idx, track ->
                TrackListRow(
                    track = track,
                    rank = idx + 1,
                    isActive = track.canonicalKey == currentTrackKey,
                    onClick = { onPlayTrack(track, viralList) },
                    onMoreClick = { onAddTrackToPlaylist(track) },
                )
            }
        }

        if (recentHistory.isNotEmpty()) {
            item {
                Spacer(Modifier.height(4.dp))
                Text(
                    text = "Baru Diputar",
                    fontSize = 16.sp,
                    fontWeight = FontWeight.Bold,
                    color = OledColors.PrimaryText,
                )
            }
            itemsIndexed(recentHistory.take(5), key = { idx, t -> "recent_${t.canonicalKey}_$idx" }) { _, track ->
                TrackListRow(
                    track = track,
                    isActive = track.canonicalKey == currentTrackKey,
                    onClick = { onPlayTrack(track, recentHistory) },
                    onMoreClick = { onAddTrackToPlaylist(track) },
                )
            }
        }
    }
}

@Composable
fun TrackListRow(
    track: Track,
    isActive: Boolean,
    onClick: () -> Unit,
    onMoreClick: (() -> Unit)? = null,
    rank: Int? = null,
    modifier: Modifier = Modifier,
) {
    Row(
        modifier = modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .background(if (isActive) OledColors.SurfacePill else OledColors.Surface)
            .border(
                1.dp,
                if (isActive) OledColors.BorderStrong else OledColors.Border,
                RoundedCornerShape(14.dp),
            )
            .clickable(onClick = onClick)
            .padding(horizontal = 10.dp, vertical = 9.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (rank != null) {
            Text(
                text = rank.toString().padStart(2, '0'),
                fontSize = 12.sp,
                fontWeight = FontWeight.Bold,
                color = if (rank <= 3) OledColors.PrimaryText else OledColors.TertiaryText,
                modifier = Modifier.width(26.dp),
            )
        }
        ArtworkImage(
            url = track.artworkUrl,
            contentDescription = track.title,
            maxPx = 180,
            shape = RoundedCornerShape(10.dp),
            modifier = Modifier.size(46.dp),
        )
        Spacer(Modifier.width(12.dp))
        Column(modifier = Modifier.weight(1f)) {
            Text(
                text = track.title,
                fontSize = 14.sp,
                fontWeight = FontWeight.SemiBold,
                color = OledColors.PrimaryText,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Spacer(Modifier.height(2.dp))
            Text(
                text = track.artist,
                fontSize = 12.sp,
                color = OledColors.SecondaryText,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        if (onMoreClick != null) {
            IconButton(
                onClick = onMoreClick,
                modifier = Modifier.size(34.dp),
            ) {
                Icon(
                    imageVector = SoundwayIcons.More,
                    contentDescription = "Tambah ke Playlist",
                    tint = OledColors.SecondaryText,
                    modifier = Modifier.size(18.dp),
                )
            }
        }
    }
}
