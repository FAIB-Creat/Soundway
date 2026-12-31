package com.sounway.app.ui.components

import android.graphics.Bitmap
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import coil.request.ImageRequest
import com.sounway.app.core.PlaybackStatus
import com.sounway.app.core.PlaybackUiState
import com.sounway.app.ui.theme.OledColors
import java.util.Locale

@Composable
fun ArtworkImage(
    url: String,
    contentDescription: String?,
    modifier: Modifier = Modifier,
    maxPx: Int = 250,
    shape: Shape = RoundedCornerShape(14.dp),
) {
    val context = LocalContext.current
    Box(
        modifier = modifier
            .clip(shape)
            .background(OledColors.SurfaceHigh),
        contentAlignment = Alignment.Center,
    ) {
        Icon(
            imageVector = SoundwayIcons.MusicNote,
            contentDescription = null,
            tint = OledColors.TertiaryText,
            modifier = Modifier.size(20.dp),
        )
        if (url.isNotBlank()) {
            val boundedPx = maxPx.coerceIn(64, 500)
            AsyncImage(
                model = ImageRequest.Builder(context)
                    .data(url)
                    .size(boundedPx, boundedPx)
                    .bitmapConfig(Bitmap.Config.RGB_565)
                    .crossfade(false)
                    .build(),
                contentDescription = contentDescription,
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize(),
            )
        }
    }
}

@Composable
fun GpuSegmentedPill(
    options: List<String>,
    selectedIndex: Int,
    onSelected: (Int) -> Unit,
    modifier: Modifier = Modifier,
    height: Dp = 40.dp,
) {
    if (options.isEmpty()) return
    val clampedIndex = selectedIndex.coerceIn(0, options.lastIndex)
    val animatedIndex by animateFloatAsState(
        targetValue = clampedIndex.toFloat(),
        animationSpec = spring(
            dampingRatio = Spring.DampingRatioLowBouncy,
            stiffness = Spring.StiffnessMediumLow,
        ),
        label = "pill_slide",
    )

    BoxWithConstraints(
        modifier = modifier
            .fillMaxWidth()
            .height(height)
            .clip(RoundedCornerShape(18.dp))
            .background(OledColors.SurfaceHigh)
            .border(1.dp, OledColors.Border, RoundedCornerShape(18.dp))
            .padding(3.dp),
    ) {
        val segmentWidth = maxWidth / options.size
        val segmentWidthPx = with(LocalDensity.current) { segmentWidth.toPx() }

        Box(
            modifier = Modifier
                .width(segmentWidth)
                .fillMaxHeight()
                .graphicsLayer {
                    translationX = animatedIndex * segmentWidthPx
                }
                .clip(RoundedCornerShape(15.dp))
                .background(OledColors.PrimaryText),
        )

        Row(modifier = Modifier.fillMaxSize()) {
            options.forEachIndexed { idx, label ->
                val active = idx == clampedIndex
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .fillMaxHeight()
                        .clip(RoundedCornerShape(15.dp))
                        .clickable { onSelected(idx) },
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        text = label,
                        fontSize = 12.sp,
                        fontWeight = if (active) FontWeight.Bold else FontWeight.Medium,
                        color = if (active) OledColors.Black else OledColors.SecondaryText,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
        }
    }
}

@Composable
fun EqualizerBars(
    active: Boolean,
    modifier: Modifier = Modifier,
    barColor: Color = OledColors.PrimaryText,
) {
    if (!active) {
        Row(
            modifier = modifier.height(14.dp),
            horizontalArrangement = Arrangement.spacedBy(3.dp),
            verticalAlignment = Alignment.Bottom,
        ) {
            listOf(0.32f, 0.55f, 0.38f, 0.45f).forEach { h ->
                Box(
                    modifier = Modifier
                        .width(3.dp)
                        .fillMaxHeight(h)
                        .clip(RoundedCornerShape(2.dp))
                        .background(barColor.copy(alpha = 0.45f)),
                )
            }
        }
        return
    }
    val infinite = rememberInfiniteTransition(label = "eq")
    val bars = listOf(
        infinite.animateFloat(0.25f, 1.0f, infiniteRepeatable(tween(420, easing = LinearEasing), RepeatMode.Reverse), label = "b1"),
        infinite.animateFloat(0.95f, 0.25f, infiniteRepeatable(tween(510, easing = LinearEasing), RepeatMode.Reverse), label = "b2"),
        infinite.animateFloat(0.35f, 0.85f, infiniteRepeatable(tween(370, easing = LinearEasing), RepeatMode.Reverse), label = "b3"),
        infinite.animateFloat(0.80f, 0.30f, infiniteRepeatable(tween(460, easing = LinearEasing), RepeatMode.Reverse), label = "b4"),
    )
    Row(
        modifier = modifier.height(14.dp),
        horizontalArrangement = Arrangement.spacedBy(3.dp),
        verticalAlignment = Alignment.Bottom,
    ) {
        bars.forEach { frac ->
            Box(
                modifier = Modifier
                    .width(3.dp)
                    .fillMaxHeight(frac.value)
                    .clip(RoundedCornerShape(2.dp))
                    .background(barColor),
            )
        }
    }
}

@Composable
fun LoadingDots(
    modifier: Modifier = Modifier,
    dotColor: Color = OledColors.PrimaryText,
) {
    val infinite = rememberInfiniteTransition(label = "dots")
    val d1 by infinite.animateFloat(0.3f, 1f, infiniteRepeatable(tween(450), RepeatMode.Reverse), label = "d1")
    val d2 by infinite.animateFloat(1f, 0.3f, infiniteRepeatable(tween(450), RepeatMode.Reverse), label = "d2")
    val d3 by infinite.animateFloat(0.4f, 1f, infiniteRepeatable(tween(520), RepeatMode.Reverse), label = "d3")

    Row(
        modifier = modifier,
        horizontalArrangement = Arrangement.spacedBy(3.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        listOf(d1, d2, d3).forEach { alpha ->
            Box(
                modifier = Modifier
                    .size(4.dp)
                    .clip(CircleShape)
                    .background(dotColor.copy(alpha = alpha)),
            )
        }
    }
}

@Composable
fun DynamicIslandPill(
    playback: PlaybackUiState,
    hasCutout: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val track = playback.currentTrack ?: return
    val isLoading = playback.status == PlaybackStatus.LOADING || playback.status == PlaybackStatus.BUFFERING
    val isPlaying = playback.status == PlaybackStatus.PLAYING
    val isError = playback.status == PlaybackStatus.ERROR

    Row(
        modifier = modifier
            .widthIn(min = 148.dp, max = 250.dp)
            .height(if (hasCutout) 34.dp else 38.dp)
            .clip(CircleShape)
            .background(Color(0xFF0A0A0D))
            .border(1.dp, if (isError) OledColors.ErrorRed.copy(alpha = 0.55f) else OledColors.BorderStrong, CircleShape)
            .clickable(onClick = onClick)
            .padding(horizontal = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        ArtworkImage(
            url = track.artworkUrl,
            contentDescription = track.title,
            maxPx = 128,
            shape = CircleShape,
            modifier = Modifier.size(22.dp),
        )
        Spacer(Modifier.width(8.dp))
        Text(
            text = if (isError) "Gagal memuat" else track.title,
            fontSize = 11.sp,
            fontWeight = FontWeight.SemiBold,
            color = if (isError) OledColors.ErrorRed else OledColors.PrimaryText,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f),
        )
        Spacer(Modifier.width(8.dp))
        when {
            isLoading -> LoadingDots()
            isPlaying -> EqualizerBars(active = true, modifier = Modifier.height(10.dp))
            isError -> Box(
                modifier = Modifier
                    .size(7.dp)
                    .clip(CircleShape)
                    .background(OledColors.ErrorRed),
            )
            else -> Box(
                modifier = Modifier
                    .size(6.dp)
                    .clip(CircleShape)
                    .background(OledColors.SecondaryText),
            )
        }
    }
}

fun formatTimeMs(ms: Long): String {
    val totalSec = (ms.coerceAtLeast(0L) / 1000L).toInt()
    val min = totalSec / 60
    val sec = totalSec % 60
    return String.format(Locale.US, "%d:%02d", min, sec)
}
