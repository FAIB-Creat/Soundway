package com.sounway.app.ui.components

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.path
import androidx.compose.ui.unit.dp

object SoundwayIcons {

    private fun outlineIcon(name: String, block: ImageVector.Builder.() -> Unit): ImageVector =
        ImageVector.Builder(
            name = name,
            defaultWidth = 24.dp,
            defaultHeight = 24.dp,
            viewportWidth = 24f,
            viewportHeight = 24f,
        ).apply(block).build()

    val Home: ImageVector by lazy {
        outlineIcon("Home") {
            path(stroke = SolidColor(Color.White), strokeLineWidth = 2f, strokeLineCap = StrokeCap.Round, strokeLineJoin = StrokeJoin.Round) {
                moveTo(3f, 10f)
                lineTo(12f, 3f)
                lineTo(21f, 10f)
                verticalLineTo(20f)
                curveTo(21f, 20.55f, 20.55f, 21f, 20f, 21f)
                horizontalLineTo(4f)
                curveTo(3.45f, 21f, 3f, 20.55f, 3f, 20f)
                close()
                moveTo(9f, 21f)
                verticalLineTo(12f)
                horizontalLineTo(15f)
                verticalLineTo(21f)
            }
        }
    }

    val Search: ImageVector by lazy {
        outlineIcon("Search") {
            path(stroke = SolidColor(Color.White), strokeLineWidth = 2f, strokeLineCap = StrokeCap.Round) {
                moveTo(11f, 4f)
                arcTo(7f, 7f, 0f, true, true, 10.99f, 4f)
                moveTo(21f, 21f)
                lineTo(16.65f, 16.65f)
            }
        }
    }

    val Library: ImageVector by lazy {
        outlineIcon("Library") {
            path(stroke = SolidColor(Color.White), strokeLineWidth = 2f, strokeLineCap = StrokeCap.Round, strokeLineJoin = StrokeJoin.Round) {
                moveTo(4f, 6f); verticalLineTo(19f)
                moveTo(8f, 6f); verticalLineTo(19f)
                moveTo(12f, 6f); verticalLineTo(19f)
                moveTo(16f, 6f); lineTo(20f, 19f)
            }
        }
    }

    val PlayFeed: ImageVector by lazy {
        outlineIcon("PlayFeed") {
            path(stroke = SolidColor(Color.White), strokeLineWidth = 2f, strokeLineCap = StrokeCap.Round, strokeLineJoin = StrokeJoin.Round) {
                moveTo(5f, 4f); horizontalLineTo(19f); verticalLineTo(20f); horizontalLineTo(5f); close()
                moveTo(10f, 9f); lineTo(15f, 12f); lineTo(10f, 15f); close()
            }
        }
    }

    val Settings: ImageVector by lazy {
        outlineIcon("Settings") {
            path(stroke = SolidColor(Color.White), strokeLineWidth = 2f, strokeLineCap = StrokeCap.Round) {
                moveTo(12f, 8.5f)
                arcTo(3.5f, 3.5f, 0f, true, true, 11.99f, 8.5f)
                moveTo(12f, 2f); verticalLineTo(4.5f)
                moveTo(12f, 19.5f); verticalLineTo(22f)
                moveTo(4.93f, 4.93f); lineTo(6.7f, 6.7f)
                moveTo(17.3f, 17.3f); lineTo(19.07f, 19.07f)
                moveTo(2f, 12f); horizontalLineTo(4.5f)
                moveTo(19.5f, 12f); horizontalLineTo(22f)
                moveTo(4.93f, 19.07f); lineTo(6.7f, 17.3f)
                moveTo(17.3f, 6.7f); lineTo(19.07f, 4.93f)
            }
        }
    }

    val Play: ImageVector by lazy {
        outlineIcon("Play") {
            path(fill = SolidColor(Color.White)) {
                moveTo(7f, 5f)
                lineTo(19f, 12f)
                lineTo(7f, 19f)
                close()
            }
        }
    }

    val Pause: ImageVector by lazy {
        outlineIcon("Pause") {
            path(fill = SolidColor(Color.White)) {
                moveTo(6f, 5f); horizontalLineTo(10f); verticalLineTo(19f); horizontalLineTo(6f); close()
                moveTo(14f, 5f); horizontalLineTo(18f); verticalLineTo(19f); horizontalLineTo(14f); close()
            }
        }
    }

    val Next: ImageVector by lazy {
        outlineIcon("Next") {
            path(fill = SolidColor(Color.White)) {
                moveTo(5f, 5f); lineTo(15f, 12f); lineTo(5f, 19f); close()
                moveTo(17f, 5f); horizontalLineTo(19.5f); verticalLineTo(19f); horizontalLineTo(17f); close()
            }
        }
    }

    val Previous: ImageVector by lazy {
        outlineIcon("Previous") {
            path(fill = SolidColor(Color.White)) {
                moveTo(19f, 5f); lineTo(9f, 12f); lineTo(19f, 19f); close()
                moveTo(4.5f, 5f); horizontalLineTo(7f); verticalLineTo(19f); horizontalLineTo(4.5f); close()
            }
        }
    }

    val Retry: ImageVector by lazy {
        outlineIcon("Retry") {
            path(stroke = SolidColor(Color.White), strokeLineWidth = 2f, strokeLineCap = StrokeCap.Round, strokeLineJoin = StrokeJoin.Round) {
                moveTo(20f, 12f)
                arcTo(8f, 8f, 0f, true, true, 17.6f, 6.3f)
                moveTo(20f, 4f); verticalLineTo(9f); horizontalLineTo(15f)
            }
        }
    }

    val HeartFilled: ImageVector by lazy {
        outlineIcon("HeartFilled") {
            path(fill = SolidColor(Color.White)) {
                moveTo(12f, 20.5f)
                lineTo(10.55f, 19.2f)
                curveTo(5.4f, 14.55f, 2f, 11.45f, 2f, 7.65f)
                curveTo(2f, 4.6f, 4.4f, 2.2f, 7.5f, 2.2f)
                curveTo(9.25f, 2.2f, 10.9f, 3f, 12f, 4.3f)
                curveTo(13.1f, 3f, 14.75f, 2.2f, 16.5f, 2.2f)
                curveTo(19.6f, 2.2f, 22f, 4.6f, 22f, 7.65f)
                curveTo(22f, 11.45f, 18.6f, 14.55f, 13.45f, 19.2f)
                close()
            }
        }
    }

    val HeartOutline: ImageVector by lazy {
        outlineIcon("HeartOutline") {
            path(stroke = SolidColor(Color.White), strokeLineWidth = 2f, strokeLineJoin = StrokeJoin.Round) {
                moveTo(12f, 20f)
                lineTo(10.55f, 18.7f)
                curveTo(5.4f, 14.1f, 2.5f, 11.2f, 2.5f, 7.65f)
                curveTo(2.5f, 4.9f, 4.6f, 2.8f, 7.3f, 2.8f)
                curveTo(9.1f, 2.8f, 10.8f, 3.7f, 12f, 5.1f)
                curveTo(13.2f, 3.7f, 14.9f, 2.8f, 16.7f, 2.8f)
                curveTo(19.4f, 2.8f, 21.5f, 4.9f, 21.5f, 7.65f)
                curveTo(21.5f, 11.2f, 18.6f, 14.1f, 13.45f, 18.7f)
                close()
            }
        }
    }

    val Shuffle: ImageVector by lazy {
        outlineIcon("Shuffle") {
            path(stroke = SolidColor(Color.White), strokeLineWidth = 2f, strokeLineCap = StrokeCap.Round, strokeLineJoin = StrokeJoin.Round) {
                moveTo(16f, 3f); horizontalLineTo(21f); verticalLineTo(8f)
                moveTo(4f, 20f); lineTo(21f, 3f)
                moveTo(21f, 16f); verticalLineTo(21f); horizontalLineTo(16f)
                moveTo(15f, 15f); lineTo(21f, 21f)
                moveTo(4f, 4f); lineTo(9f, 9f)
            }
        }
    }

    val Queue: ImageVector by lazy {
        outlineIcon("Queue") {
            path(stroke = SolidColor(Color.White), strokeLineWidth = 2f, strokeLineCap = StrokeCap.Round) {
                moveTo(3f, 6f); horizontalLineTo(21f)
                moveTo(3f, 12f); horizontalLineTo(15f)
                moveTo(3f, 18f); horizontalLineTo(15f)
                moveTo(19f, 12f); verticalLineTo(18f)
                moveTo(16f, 15f); horizontalLineTo(22f)
            }
        }
    }

    val ChevronDown: ImageVector by lazy {
        outlineIcon("ChevronDown") {
            path(stroke = SolidColor(Color.White), strokeLineWidth = 2.2f, strokeLineCap = StrokeCap.Round, strokeLineJoin = StrokeJoin.Round) {
                moveTo(6f, 9f); lineTo(12f, 15f); lineTo(18f, 9f)
            }
        }
    }

    val Close: ImageVector by lazy {
        outlineIcon("Close") {
            path(stroke = SolidColor(Color.White), strokeLineWidth = 2f, strokeLineCap = StrokeCap.Round) {
                moveTo(6f, 6f); lineTo(18f, 18f)
                moveTo(18f, 6f); lineTo(6f, 18f)
            }
        }
    }

    val Timer: ImageVector by lazy {
        outlineIcon("Timer") {
            path(stroke = SolidColor(Color.White), strokeLineWidth = 2f, strokeLineCap = StrokeCap.Round) {
                moveTo(12f, 5f)
                arcTo(8f, 8f, 0f, true, true, 11.99f, 5f)
                moveTo(12f, 9f); verticalLineTo(13f); lineTo(15f, 15f)
                moveTo(9f, 2f); horizontalLineTo(15f)
            }
        }
    }

    val ArrowUp: ImageVector by lazy {
        outlineIcon("ArrowUp") {
            path(stroke = SolidColor(Color.White), strokeLineWidth = 2f, strokeLineCap = StrokeCap.Round, strokeLineJoin = StrokeJoin.Round) {
                moveTo(12f, 19f); verticalLineTo(5f)
                moveTo(6f, 11f); lineTo(12f, 5f); lineTo(18f, 11f)
            }
        }
    }

    val ArrowDown: ImageVector by lazy {
        outlineIcon("ArrowDown") {
            path(stroke = SolidColor(Color.White), strokeLineWidth = 2f, strokeLineCap = StrokeCap.Round, strokeLineJoin = StrokeJoin.Round) {
                moveTo(12f, 5f); verticalLineTo(19f)
                moveTo(6f, 13f); lineTo(12f, 19f); lineTo(18f, 13f)
            }
        }
    }

    val Trash: ImageVector by lazy {
        outlineIcon("Trash") {
            path(stroke = SolidColor(Color.White), strokeLineWidth = 2f, strokeLineCap = StrokeCap.Round, strokeLineJoin = StrokeJoin.Round) {
                moveTo(4f, 7f); horizontalLineTo(20f)
                moveTo(9f, 7f); verticalLineTo(4f); horizontalLineTo(15f); verticalLineTo(7f)
                moveTo(6f, 7f); lineTo(7f, 20f); horizontalLineTo(17f); lineTo(18f, 7f)
            }
        }
    }

    val Plus: ImageVector by lazy {
        outlineIcon("Plus") {
            path(stroke = SolidColor(Color.White), strokeLineWidth = 2f, strokeLineCap = StrokeCap.Round) {
                moveTo(12f, 5f); verticalLineTo(19f)
                moveTo(5f, 12f); horizontalLineTo(19f)
            }
        }
    }

    val More: ImageVector by lazy {
        outlineIcon("More") {
            path(fill = SolidColor(Color.White)) {
                moveTo(12f, 5f); arcTo(1.5f, 1.5f, 0f, true, true, 11.99f, 5f)
                moveTo(12f, 10.5f); arcTo(1.5f, 1.5f, 0f, true, true, 11.99f, 10.5f)
                moveTo(12f, 16f); arcTo(1.5f, 1.5f, 0f, true, true, 11.99f, 16f)
            }
        }
    }

    val Sliders: ImageVector by lazy {
        outlineIcon("Sliders") {
            path(stroke = SolidColor(Color.White), strokeLineWidth = 2f, strokeLineCap = StrokeCap.Round) {
                moveTo(4f, 6f); horizontalLineTo(20f)
                moveTo(4f, 12f); horizontalLineTo(20f)
                moveTo(4f, 18f); horizontalLineTo(20f)
                moveTo(9f, 4f); verticalLineTo(8f)
                moveTo(15f, 10f); verticalLineTo(14f)
                moveTo(11f, 16f); verticalLineTo(20f)
            }
        }
    }

    val Lyrics: ImageVector by lazy {
        outlineIcon("Lyrics") {
            path(stroke = SolidColor(Color.White), strokeLineWidth = 2f, strokeLineCap = StrokeCap.Round) {
                moveTo(4f, 6f); horizontalLineTo(20f)
                moveTo(4f, 11f); horizontalLineTo(17f)
                moveTo(4f, 16f); horizontalLineTo(13f)
            }
        }
    }

    val Check: ImageVector by lazy {
        outlineIcon("Check") {
            path(stroke = SolidColor(Color.White), strokeLineWidth = 2.2f, strokeLineCap = StrokeCap.Round, strokeLineJoin = StrokeJoin.Round) {
                moveTo(5f, 12.5f); lineTo(10f, 17.5f); lineTo(19f, 7f)
            }
        }
    }

    val MusicNote: ImageVector by lazy {
        outlineIcon("MusicNote") {
            path(stroke = SolidColor(Color.White), strokeLineWidth = 2f, strokeLineCap = StrokeCap.Round, strokeLineJoin = StrokeJoin.Round) {
                moveTo(9f, 18f); verticalLineTo(5f); lineTo(20f, 3f); verticalLineTo(16f)
                moveTo(6f, 18f); arcTo(2.5f, 2.5f, 0f, true, true, 5.99f, 18f)
                moveTo(17f, 16f); arcTo(2.5f, 2.5f, 0f, true, true, 16.99f, 16f)
            }
        }
    }
}
