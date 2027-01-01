package com.soundway.features

import android.app.AppOpsManager
import android.app.usage.UsageStatsManager
import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.os.Build
import android.os.Process
import android.provider.Settings
import java.util.Locale

/**
 * Lightweight detector for foreground games so floating Dynamic Island overlays
 * can auto-hide during gameplay while Media3 audio keeps playing uninterrupted.
 */
object GameModeDetector {

    private val knownGameHints = listOf(
        "mobile.legends",
        "com.tencent.ig",
        "com.pubg.",
        "com.dts.freefire",
        "com.mihoyo.",
        "com.hoyoverse.",
        "com.activision.callofduty",
        "com.roblox.",
        "com.mojang.minecraft",
        "com.supercell.",
        "com.riotgames.",
        "jp.konami.pesam",
        "com.ea.gp.fifamobile",
        "com.epicgames.fortnite",
        "com.garena.game",
        "com.gameloft.",
        "com.netease.",
    )

    fun hasUsageStatsPermission(context: Context): Boolean {
        return try {
            val appOps = context.getSystemService(Context.APP_OPS_SERVICE) as? AppOpsManager
                ?: return false
            val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                appOps.unsafeCheckOpNoThrow(
                    AppOpsManager.OPSTR_GET_USAGE_STATS,
                    Process.myUid(),
                    context.packageName,
                )
            } else {
                @Suppress("DEPRECATION")
                appOps.checkOpNoThrow(
                    AppOpsManager.OPSTR_GET_USAGE_STATS,
                    Process.myUid(),
                    context.packageName,
                )
            }
            mode == AppOpsManager.MODE_ALLOWED
        } catch (_: Exception) {
            false
        }
    }

    fun isGameInForeground(context: Context): Boolean {
        if (!hasUsageStatsPermission(context)) return false
        return try {
            val usm = context.getSystemService(Context.USAGE_STATS_SERVICE) as? UsageStatsManager
                ?: return false
            val end = System.currentTimeMillis()
            val stats = usm.queryUsageStats(UsageStatsManager.INTERVAL_DAILY, end - 12_000L, end)
            val recent = stats?.maxByOrNull { it.lastTimeUsed } ?: return false
            val pkg = recent.packageName ?: return false
            if (pkg == context.packageName) return false
            isGamePackage(context, pkg)
        } catch (_: Exception) {
            false
        }
    }

    fun isGamePackage(context: Context, packageName: String): Boolean {
        val lower = packageName.lowercase(Locale.ROOT)
        if (knownGameHints.any { lower.contains(it) }) return true
        return try {
            val info = context.packageManager.getApplicationInfo(packageName, 0)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                info.category == ApplicationInfo.CATEGORY_GAME
            } else {
                false
            }
        } catch (_: Exception) {
            false
        }
    }

    fun openUsageAccessSettings(context: Context) {
        try {
            val intent = Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
        } catch (_: Exception) {
            // Ignore if device restricts settings screen
        }
    }
}
