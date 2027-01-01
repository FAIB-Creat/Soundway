package com.sounway.app.ui.screens

import android.content.Intent
import android.net.Uri
import android.os.PowerManager
import android.provider.Settings
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.sounway.app.BuildConfig
import com.sounway.app.core.DeviceIslandDetector
import com.sounway.app.core.DiagnosticsSnapshot
import com.sounway.app.core.ExplicitMode
import com.sounway.app.core.GameModeDetector
import com.sounway.app.core.UserSettings
import com.sounway.app.core.WifiQuality
import com.sounway.app.ui.components.GpuSegmentedPill
import com.sounway.app.ui.components.SettingsToggleRow
import com.sounway.app.ui.components.SoundwayIcons
import com.sounway.app.ui.theme.OledColors
import java.util.Locale

@Composable
fun GlobalSettingsScreen(
    settings: UserSettings,
    diagnostics: DiagnosticsSnapshot,
    onBack: () -> Unit,
    onDynamicIslandChanged: (Boolean) -> Unit,
    onDataSaverChanged: (Boolean) -> Unit,
    onWifiQualityChanged: (WifiQuality) -> Unit,
    onSkipAiContentChanged: (Boolean) -> Unit,
    onExplicitModeChanged: (ExplicitMode) -> Unit,
    onCacheCapChanged: (Int) -> Unit,
    onClearCache: () -> Long,
    onExportBackup: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    val powerManager = remember { context.getSystemService(PowerManager::class.java) }
    val nativeIslandLabel = remember { DeviceIslandDetector.getNativeIslandLabel(context) }
    val hasGameAccess = remember { GameModeDetector.hasUsageStatsPermission(context) }
    var ignoringBattery by remember {
        mutableStateOf(powerManager?.isIgnoringBatteryOptimizations(context.packageName) ?: false)
    }
    var usedBytes by remember(diagnostics.cacheUsedBytes) { mutableLongStateOf(diagnostics.cacheUsedBytes) }
    val cacheCapOptions = listOf(50, 100, 150, 250)
    val selectedCapIndex = cacheCapOptions.indexOf(settings.cacheCapMb).let { if (it >= 0) it else 2 }

    Column(
        modifier = modifier
            .fillMaxSize()
            .background(OledColors.Black)
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 16.dp)
            .padding(bottom = 180.dp),
    ) {
        Spacer(Modifier.height(12.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(
                onClick = onBack,
                modifier = Modifier
                    .size(40.dp)
                    .clip(CircleShape)
                    .background(OledColors.SurfaceHigh),
            ) {
                Icon(SoundwayIcons.ChevronDown, contentDescription = "Kembali", tint = OledColors.PrimaryText, modifier = Modifier.size(20.dp))
            }
            Spacer(Modifier.width(12.dp))
            Text("Pengaturan Global", fontSize = 22.sp, fontWeight = FontWeight.Bold, color = OledColors.PrimaryText)
        }

        Spacer(Modifier.height(20.dp))
        SettingsToggleRow(
            title = "Dynamic Island Pill",
            subtitle = if (nativeIslandLabel.isNotEmpty()) {
                "Terdeteksi $nativeIslandLabel bawaan HP · Tidak perlu overlay ganda"
            } else {
                "Tampilkan kapsul lagu di sekitar kamera depan / cutout layar"
            },
            checked = settings.dynamicIslandEnabled && nativeIslandLabel.isEmpty(),
            onCheckedChange = onDynamicIslandChanged,
        )
        Spacer(Modifier.height(10.dp))
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(16.dp))
                .background(OledColors.SurfaceHigh)
                .border(1.dp, OledColors.Border, RoundedCornerShape(16.dp))
                .clickable { GameModeDetector.openUsageAccessSettings(context) }
                .padding(14.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    "Auto-Hide Dynamic Island di Game",
                    fontSize = 14.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = OledColors.PrimaryText,
                )
                Spacer(Modifier.height(2.dp))
                Text(
                    if (hasGameAccess) {
                        "Aktif · Kapsul otomatis sembunyi saat game dibuka"
                    } else {
                        "Ketuk untuk izinkan Akses Penggunaan agar sembunyi otomatis di game"
                    },
                    fontSize = 12.sp,
                    color = OledColors.SecondaryText,
                )
            }
        }
        Spacer(Modifier.height(10.dp))
        SettingsToggleRow(
            title = "Data Saver",
            subtitle = "Kunci aliran seluler ke 96kbps agar hemat kuota",
            checked = settings.dataSaverEnabled,
            onCheckedChange = onDataSaverChanged,
        )

        Spacer(Modifier.height(14.dp))
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(16.dp))
                .background(OledColors.SurfaceHigh)
                .border(1.dp, OledColors.Border, RoundedCornerShape(16.dp))
                .padding(14.dp),
        ) {
            Text("Kualitas Audio Wi-Fi", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = OledColors.PrimaryText)
            Spacer(Modifier.height(4.dp))
            Text("Pilih target bitrate saat tersambung ke Wi-Fi", fontSize = 12.sp, color = OledColors.SecondaryText)
            Spacer(Modifier.height(10.dp))
            GpuSegmentedPill(
                options = WifiQuality.entries.map { it.label },
                selectedIndex = WifiQuality.entries.indexOf(settings.wifiQuality),
                onSelected = { idx -> onWifiQualityChanged(WifiQuality.entries[idx]) },
            )
        }

        Spacer(Modifier.height(14.dp))
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(16.dp))
                .background(OledColors.SurfaceHigh)
                .border(1.dp, OledColors.Border, RoundedCornerShape(16.dp))
                .padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Text("Filter Konten", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = OledColors.PrimaryText)
            SettingsToggleRow(
                title = "Filter Konten AI",
                subtitle = "Sembunyikan lagu yang terindikasi buatan AI dari pencarian dan antrean",
                checked = settings.skipAiContent,
                onCheckedChange = onSkipAiContentChanged,
            )
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("Mode Eksplisit", fontSize = 12.sp, color = OledColors.SecondaryText)
                GpuSegmentedPill(
                    options = ExplicitMode.entries.map { it.label },
                    selectedIndex = ExplicitMode.entries.indexOf(settings.explicitMode),
                    onSelected = { idx -> onExplicitModeChanged(ExplicitMode.entries[idx]) },
                )
            }
        }

        Spacer(Modifier.height(14.dp))
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(16.dp))
                .background(OledColors.SurfaceHigh)
                .border(1.dp, OledColors.Border, RoundedCornerShape(16.dp))
                .padding(14.dp),
        ) {
            Text("Cache Audio Offline", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = OledColors.PrimaryText)
            Spacer(Modifier.height(4.dp))
            val mb = usedBytes / (1024f * 1024f)
            Text(
                text = String.format(Locale.US, "Terpakai %.1f MB dari batas %d MB", mb, settings.cacheCapMb),
                style = TextStyle(fontSize = 12.sp, color = OledColors.SecondaryText, fontFeatureSettings = "tnum"),
            )
            Spacer(Modifier.height(10.dp))
            GpuSegmentedPill(
                options = cacheCapOptions.map { "$it MB" },
                selectedIndex = selectedCapIndex,
                onSelected = { idx -> onCacheCapChanged(cacheCapOptions[idx]) },
                height = 36.dp,
            )
            Spacer(Modifier.height(10.dp))
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(12.dp))
                    .background(OledColors.PrimaryText)
                    .clickable { usedBytes = onClearCache() }
                    .padding(horizontal = 14.dp, vertical = 9.dp),
            ) {
                Text("Bersihkan Cache", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = OledColors.Black)
            }
        }

        Spacer(Modifier.height(14.dp))
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(16.dp))
                .background(OledColors.SurfaceHigh)
                .border(1.dp, OledColors.Border, RoundedCornerShape(16.dp))
                .padding(14.dp),
        ) {
            Text("Keandalan Latar Belakang", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = OledColors.PrimaryText)
            Spacer(Modifier.height(4.dp))
            Text(
                text = if (ignoringBattery) {
                    "Status: Diizinkan berjalan tanpa pembatasan baterai"
                } else {
                    "Status: Masih dibatasi penghemat baterai sistem"
                },
                fontSize = 12.sp,
                color = if (ignoringBattery) OledColors.PrimaryText else OledColors.SecondaryText,
            )
            Spacer(Modifier.height(10.dp))
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(12.dp))
                    .background(OledColors.PrimaryText)
                    .clickable {
                        val opened = runCatching {
                            context.startActivity(
                                Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
                                    data = Uri.parse("package:${context.packageName}")
                                },
                            )
                        }.isSuccess
                        if (!opened) {
                            runCatching {
                                context.startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
                            }
                        }
                        ignoringBattery = powerManager?.isIgnoringBatteryOptimizations(context.packageName) ?: ignoringBattery
                    }
                    .padding(horizontal = 14.dp, vertical = 9.dp),
            ) {
                Text("Atur Pengecualian Baterai", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = OledColors.Black)
            }
        }

        Spacer(Modifier.height(14.dp))
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(16.dp))
                .background(OledColors.SurfaceHigh)
                .border(1.dp, OledColors.Border, RoundedCornerShape(16.dp))
                .clickable(onClick = onExportBackup)
                .padding(14.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column {
                Text("Backup Playlist", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = OledColors.PrimaryText)
                Text("Salin data koleksi dalam format JSON", fontSize = 12.sp, color = OledColors.SecondaryText)
            }
            Text("Salin", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = OledColors.PrimaryText)
        }

        Spacer(Modifier.height(14.dp))
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(16.dp))
                .background(OledColors.Surface)
                .border(1.dp, OledColors.Border, RoundedCornerShape(16.dp))
                .padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Text("Diagnostik", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = OledColors.PrimaryText)
            DiagnosticsRow(
                label = "Jaringan",
                value = when {
                    !diagnostics.isOnline -> "Offline"
                    diagnostics.isMetered -> "Seluler / Terukur"
                    else -> "Wi-Fi / Tidak Terukur"
                },
            )
            DiagnosticsRow(
                label = "Sumber Aktif",
                value = diagnostics.activeProvider.ifBlank { "-" }.uppercase(Locale.ROOT) +
                    if (diagnostics.cachedPlayback) " (Cache)" else "",
            )
            val usedMb = usedBytes / (1024f * 1024f)
            DiagnosticsRow(
                label = "Cache",
                value = String.format(Locale.US, "%.1f / %d MB", usedMb, diagnostics.cacheCapMb),
            )
            DiagnosticsRow(
                label = "Bucket Aktif",
                value = diagnostics.activeBucket.name,
            )
            DiagnosticsRow(
                label = "Riwayat Anti-Ulang",
                value = "${diagnostics.playedKeysCount} lagu",
            )
            if (diagnostics.providerEwmaMs.isNotEmpty()) {
                Spacer(Modifier.height(2.dp))
                Text("Latensi EWMA Sumber", fontSize = 11.sp, fontWeight = FontWeight.Medium, color = OledColors.TertiaryText)
                diagnostics.providerEwmaMs.entries.sortedBy { it.value }.forEach { (provider, ms) ->
                    DiagnosticsRow(label = provider, value = "$ms ms")
                }
            }
        }

        Spacer(Modifier.height(14.dp))
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(16.dp))
                .background(OledColors.Surface)
                .border(1.dp, OledColors.Border, RoundedCornerShape(16.dp))
                .padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Text("Versi & Catatan Hukum", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = OledColors.PrimaryText)
            Text(
                text = "Soundway v${BuildConfig.VERSION_NAME} (Native Kotlin + Media3)",
                fontSize = 12.sp,
                color = OledColors.SecondaryText,
            )
            Text(
                text = "Soundway adalah pemutar musik independen dan tidak berafiliasi dengan, didukung oleh, atau disponsori oleh YouTube, Spotify, maupun Apple Music. Semua merek dagang adalah milik pemegang haknya masing-masing.",
                fontSize = 11.sp,
                color = OledColors.TertiaryText,
                lineHeight = 16.sp,
            )
        }
    }
}

@Composable
private fun DiagnosticsRow(
    label: String,
    value: String,
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(text = label, fontSize = 12.sp, color = OledColors.SecondaryText)
        Text(
            text = value,
            style = TextStyle(
                fontSize = 12.sp,
                fontWeight = FontWeight.Medium,
                color = OledColors.PrimaryText,
                fontFeatureSettings = "tnum",
            ),
        )
    }
}
