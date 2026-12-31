package com.sounway.app.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.pager.VerticalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.sounway.app.core.PlaybackStatus
import com.sounway.app.core.PlaybackUiState
import com.sounway.app.core.Track
import com.sounway.app.ui.components.ArtworkImage
import com.sounway.app.ui.components.EqualizerBars
import com.sounway.app.ui.components.SoundwayIcons
import com.sounway.app.ui.theme.OledColors

@Composable
fun FypScreen(
    tracks: List<Track>,
    playback: PlaybackUiState,
    likedKeys: Set<String>,
    onLoadFeedIfNeeded: () -> Unit,
    onPlayPreview: (Track) -> Unit,
    onToggleLike: (Track) -> Unit,
    onOpenFullPlayer: () -> Unit,
    modifier: Modifier = Modifier,
) {
    LaunchedEffect(Unit) {
        onLoadFeedIfNeeded()
    }

    if (tracks.isEmpty()) {
        Box(
            modifier = modifier
                .fillMaxSize()
                .background(OledColors.Black),
            contentAlignment = Alignment.Center,
        ) {
            Text("Memuat feed FYP...", color = OledColors.SecondaryText, fontSize = 14.sp)
        }
        return
    }

    val pagerState = rememberPagerState(pageCount = { tracks.size })

    VerticalPager(
        state = pagerState,
        modifier = modifier
            .fillMaxSize()
            .background(OledColors.Black),
    ) { page ->
        val track = tracks[page]
        val isCurrent = playback.currentTrack?.canonicalKey == track.canonicalKey
        val isPlaying = isCurrent && playback.status == PlaybackStatus.PLAYING
        val isLiked = track.canonicalKey in likedKeys

        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(horizontal = 24.dp, vertical = 18.dp)
                .padding(bottom = 120.dp),
            verticalArrangement = Arrangement.Center,
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Text(
                text = "FYP • Geser untuk lagu berikutnya",
                fontSize = 11.sp,
                color = OledColors.TertiaryText,
            )
            Spacer(Modifier.height(18.dp))
            ArtworkImage(
                url = track.artworkUrl,
                contentDescription = track.title,
                maxPx = 460,
                shape = RoundedCornerShape(26.dp),
                modifier = Modifier
                    .fillMaxWidth(0.82f)
                    .aspectRatio(1f)
                    .clickable {
                        onPlayPreview(track)
                        onOpenFullPlayer()
                    },
            )
            Spacer(Modifier.height(22.dp))
            if (isPlaying) {
                EqualizerBars(active = true)
                Spacer(Modifier.height(12.dp))
            }
            Text(
                text = track.title,
                fontSize = 22.sp,
                fontWeight = FontWeight.Bold,
                color = OledColors.PrimaryText,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
            Spacer(Modifier.height(4.dp))
            Text(
                text = track.artist,
                fontSize = 14.sp,
                color = OledColors.SecondaryText,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Spacer(Modifier.height(22.dp))
            Row(
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Row(
                    modifier = Modifier
                        .clip(CircleShape)
                        .background(OledColors.PrimaryText)
                        .clickable { onPlayPreview(track) }
                        .padding(horizontal = 22.dp, vertical = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Icon(
                        imageVector = if (isPlaying) SoundwayIcons.Pause else SoundwayIcons.Play,
                        contentDescription = null,
                        tint = OledColors.Black,
                        modifier = Modifier.size(16.dp),
                    )
                    Spacer(Modifier.width(8.dp))
                    Text(
                        text = if (isPlaying) "Sedang Diputar" else "Putar Reff",
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Bold,
                        color = OledColors.Black,
                    )
                }
                Box(
                    modifier = Modifier
                        .size(44.dp)
                        .clip(CircleShape)
                        .background(OledColors.SurfaceHigh)
                        .border(1.dp, OledColors.BorderStrong, CircleShape)
                        .clickable { onToggleLike(track) },
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        imageVector = if (isLiked) SoundwayIcons.HeartFilled else SoundwayIcons.HeartOutline,
                        contentDescription = "Sukai",
                        tint = OledColors.PrimaryText,
                        modifier = Modifier.size(20.dp),
                    )
                }
            }
        }
    }
}
