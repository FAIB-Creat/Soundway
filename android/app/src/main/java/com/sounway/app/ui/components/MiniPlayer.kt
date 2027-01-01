package com.sounway.app.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.sounway.app.core.PlaybackStatus
import com.sounway.app.core.PlaybackUiState
import com.sounway.app.ui.theme.OledColors

@Composable
fun MiniPlayer(
    playback: PlaybackUiState,
    isLiked: Boolean,
    onOpenFullPlayer: () -> Unit,
    onTogglePlayPause: () -> Unit,
    onToggleLike: () -> Unit,
    onNext: () -> Unit,
    onPrevious: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val track = playback.currentTrack ?: return
    val actionKind = PlaybackUiTruth.primaryActionFor(playback.status)
    val isError = playback.status == PlaybackStatus.ERROR
    val progress = if (playback.durationMs > 0L) {
        (playback.positionMs.toFloat() / playback.durationMs.toFloat()).coerceIn(0f, 1f)
    } else {
        0f
    }
    val subtitle = PlaybackUiTruth.miniPlayerSubtitle(playback)

    var dragAccum by remember { mutableFloatStateOf(0f) }

    Column(
        modifier = modifier
            .fillMaxWidth()
            .padding(horizontal = 12.dp)
            .clip(RoundedCornerShape(18.dp))
            .background(OledColors.SurfaceHigh)
            .border(
                width = 1.dp,
                color = if (isError) OledColors.ErrorRed.copy(alpha = 0.45f) else OledColors.Border,
                shape = RoundedCornerShape(18.dp),
            )
            .pointerInput(track.id) {
                detectHorizontalDragGestures(
                    onDragStart = { dragAccum = 0f },
                    onHorizontalDrag = { _, delta -> dragAccum += delta },
                    onDragEnd = {
                        when {
                            dragAccum < -90f -> onNext()
                            dragAccum > 90f -> onPrevious()
                        }
                        dragAccum = 0f
                    },
                )
            }
            .clickable(onClick = onOpenFullPlayer),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 10.dp, vertical = 9.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            ArtworkImage(
                url = track.artworkUrl,
                contentDescription = track.title,
                maxPx = 180,
                shape = RoundedCornerShape(10.dp),
                modifier = Modifier.size(44.dp),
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
                    text = subtitle,
                    fontSize = 12.sp,
                    color = if (isError) OledColors.ErrorRed else OledColors.SecondaryText,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            IconButton(
                onClick = onToggleLike,
                modifier = Modifier.size(40.dp),
            ) {
                Icon(
                    imageVector = if (isLiked) SoundwayIcons.HeartFilled else SoundwayIcons.HeartOutline,
                    contentDescription = if (isLiked) "Hapus dari Disukai" else "Sukai Lagu",
                    tint = if (isLiked) OledColors.PrimaryText else OledColors.SecondaryText,
                    modifier = Modifier.size(18.dp),
                )
            }
            Spacer(Modifier.width(2.dp))
            IconButton(
                onClick = onTogglePlayPause,
                modifier = Modifier
                    .size(42.dp)
                    .clip(CircleShape)
                    .background(if (isError) OledColors.ErrorRed.copy(alpha = 0.16f) else OledColors.SurfacePill),
            ) {
                when (actionKind) {
                    PrimaryActionKind.LOADING -> LoadingDots()
                    PrimaryActionKind.RETRY -> Icon(
                        imageVector = SoundwayIcons.Retry,
                        contentDescription = "Coba Lagi",
                        tint = OledColors.ErrorRed,
                        modifier = Modifier.size(18.dp),
                    )
                    PrimaryActionKind.PAUSE -> Icon(
                        imageVector = SoundwayIcons.Pause,
                        contentDescription = "Jeda",
                        tint = OledColors.PrimaryText,
                        modifier = Modifier.size(18.dp),
                    )
                    PrimaryActionKind.PLAY -> Icon(
                        imageVector = SoundwayIcons.Play,
                        contentDescription = "Putar",
                        tint = OledColors.PrimaryText,
                        modifier = Modifier.size(18.dp),
                    )
                }
            }
        }
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(2.dp)
                .background(OledColors.Border),
        ) {
            Box(
                modifier = Modifier
                    .fillMaxWidth(progress)
                    .height(2.dp)
                    .background(if (isError) OledColors.ErrorRed else OledColors.PrimaryText),
            )
        }
    }
}
