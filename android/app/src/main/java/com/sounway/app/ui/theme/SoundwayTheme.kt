package com.sounway.app.ui.theme

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

object OledColors {
    val Black = Color(0xFF000000)
    val Surface = Color(0xFF0E0E12)
    val SurfaceHigh = Color(0xFF16161C)
    val SurfacePill = Color(0xFF1D1D25)
    val Border = Color(0x1FFFFFFF)
    val BorderStrong = Color(0x33FFFFFF)
    val PrimaryText = Color(0xFFFFFFFF)
    val SecondaryText = Color(0x9EFFFFFF)
    val TertiaryText = Color(0x57FFFFFF)
    val LyricUpcoming = Color(0x85FFFFFF)
    val LyricInactive = Color(0x57FFFFFF)
    val LiveDot = Color(0xFFFFFFFF)
    val ErrorRed = Color(0xFFFF6B6B)
}

private val SoundwayDarkScheme = darkColorScheme(
    primary = OledColors.PrimaryText,
    onPrimary = OledColors.Black,
    secondary = OledColors.SecondaryText,
    onSecondary = OledColors.Black,
    background = OledColors.Black,
    onBackground = OledColors.PrimaryText,
    surface = OledColors.Surface,
    onSurface = OledColors.PrimaryText,
    surfaceVariant = OledColors.SurfaceHigh,
    onSurfaceVariant = OledColors.SecondaryText,
    outline = OledColors.Border,
    error = OledColors.ErrorRed,
    onError = OledColors.Black,
)

private val SoundwayShapes = Shapes(
    small = RoundedCornerShape(12.dp),
    medium = RoundedCornerShape(16.dp),
    large = RoundedCornerShape(20.dp),
    extraLarge = RoundedCornerShape(24.dp),
)

private val SoundwayTypography = Typography(
    headlineSmall = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Bold,
        fontSize = 24.sp,
        lineHeight = 30.sp,
        letterSpacing = (-0.4).sp,
        color = OledColors.PrimaryText,
    ),
    titleLarge = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.SemiBold,
        fontSize = 19.sp,
        lineHeight = 24.sp,
        letterSpacing = (-0.2).sp,
        color = OledColors.PrimaryText,
    ),
    titleMedium = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.SemiBold,
        fontSize = 15.sp,
        lineHeight = 20.sp,
        color = OledColors.PrimaryText,
    ),
    bodyMedium = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Normal,
        fontSize = 13.sp,
        lineHeight = 18.sp,
        color = OledColors.SecondaryText,
    ),
    labelMedium = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Medium,
        fontSize = 12.sp,
        lineHeight = 16.sp,
        color = OledColors.SecondaryText,
    ),
    labelSmall = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Medium,
        fontSize = 11.sp,
        lineHeight = 14.sp,
        color = OledColors.TertiaryText,
    ),
)

@Composable
fun SoundwayTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = SoundwayDarkScheme,
        typography = SoundwayTypography,
        shapes = SoundwayShapes,
        content = content,
    )
}
