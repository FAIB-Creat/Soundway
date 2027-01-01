package com.soundway.features

import android.app.Activity
import android.content.Context
import android.os.Build
import android.provider.Settings
import java.util.Locale

data class CutoutInfo(
    val hasCutout: Boolean,
    val safeInsetTopPx: Int,
    val cutoutCenterXPx: Int,
    val cutoutBottomPx: Int,
)

/**
 * Detects native OEM Dynamic Island / Live Capsule implementations
 * (Xiaomi HyperOS, Realme Mini Capsule, OPPO Fluid Cloud, Samsung Now Bar,
 * vivo/iQOO Atomic Island, OnePlus Live Alerts) and DisplayCutout metrics.
 */
object DeviceIslandDetector {

    fun getNativeIslandLabel(context: Context? = null): String {
        val manufacturer = (Build.MANUFACTURER ?: "").lowercase(Locale.ROOT)
        val brand = (Build.BRAND ?: "").lowercase(Locale.ROOT)
        val sdk = Build.VERSION.SDK_INT

        return when {
            (manufacturer.contains("xiaomi") || brand.contains("redmi") || brand.contains("poco")) && sdk >= 34 ->
                "Xiaomi HyperOS Dynamic Notch"
            (manufacturer.contains("realme") || brand.contains("realme")) && sdk >= 33 ->
                "Realme Mini Capsule"
            (manufacturer.contains("oppo") || brand.contains("oppo")) && sdk >= 34 ->
                "OPPO Fluid Cloud"
            manufacturer.contains("samsung") && sdk >= 35 ->
                "Samsung Now Bar"
            (manufacturer.contains("vivo") || brand.contains("iqoo")) && sdk >= 34 ->
                "vivo/iQOO Atomic Island"
            (manufacturer.contains("oneplus") || brand.contains("oneplus")) && sdk >= 34 ->
                "OnePlus Live Alerts"
            else -> ""
        }
    }

    fun hasNativeSystemIsland(context: Context? = null): Boolean =
        getNativeIslandLabel(context).isNotEmpty()

    fun getCutoutInfo(activity: Activity?): CutoutInfo {
        val fallbackTop = getStatusBarHeightPx(activity)
        if (activity == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.P) {
            return CutoutInfo(false, fallbackTop, 0, fallbackTop)
        }
        return try {
            val insets = activity.window?.decorView?.rootWindowInsets
            val cutout = insets?.displayCutout ?: return CutoutInfo(false, fallbackTop, 0, fallbackTop)
            val safeTop = maxOf(cutout.safeInsetTop, fallbackTop)
            val topRect = cutout.boundingRects.firstOrNull()
            CutoutInfo(
                hasCutout = true,
                safeInsetTopPx = safeTop,
                cutoutCenterXPx = topRect?.centerX() ?: 0,
                cutoutBottomPx = maxOf(safeTop, topRect?.bottom ?: safeTop),
            )
        } catch (_: Exception) {
            CutoutInfo(false, fallbackTop, 0, fallbackTop)
        }
    }

    fun canDrawOverlay(context: Context): Boolean =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            Settings.canDrawOverlays(context)
        } else {
            true
        }

    private fun getStatusBarHeightPx(context: Context?): Int {
        if (context == null) return 0
        return try {
            val resId = context.resources.getIdentifier("status_bar_height", "dimen", "android")
            if (resId > 0) context.resources.getDimensionPixelSize(resId) else 0
        } catch (_: Exception) {
            0
        }
    }
}
