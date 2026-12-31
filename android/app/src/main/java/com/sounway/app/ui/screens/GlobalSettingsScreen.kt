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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.sounway.app.BuildConfig
import com.sounway.app.core.UserSettings
import com.sounway.app.ui.components.SettingsToggleRow
import com.sounway.app.ui.components.SoundwayIcons
import com.sounway.app.ui.theme.OledColors
import java.util.Locale

@Composable
fun GlobalSettingsScreen(
    settings: UserSettings,
    cacheUsedBytes: Long,
    onBack: () -> Unit,
    onDynamicIslandChanged: (Boolean) -> Unit,
    onDataSaverChanged: (Boolean) -> Unit,
    onClearCache: () -> Long,
    onExportBackup: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    val powerManager = remember { context.getSystemService(PowerManager::class.java) }
    var ignoringBattery by remember {
        mutableStateOf(powerManager?.isIgnoringBatteryOptimizations(context.packageName) ?: false)
    }
    var usedBytes by remember(cacheUsedBytes) { mutableLongStateOf(cacheUsedBytes) }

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
                    .size(38.dp)
                    .clip(CircleShape)
                    .background(OledColors.SurfaceHigh),
            ) {
                Icon(SoundwayIcons.ChevronDown, contentDescription = "Kembali", tint = OledColors.PrimaryText, modifier = Modifier.size(20.dp))
            }
            Spacer(Modifier.width(12.dp))
            Text("Pengaturan Global", fontSize = 22.sp, fontWeight = FontWeight.Bold)
        }

        Spacer(Modifier.height(20.dp))
        SettingsToggleRow(
            title = "Dynamic Island Pill",
            subtitle = "Tampilkan kapsul lagu di sekitar kamera depan / cutout layar",
            checked = settings.dynamicIslandEnabled,
            onCheckedChange = onDynamicIslandChanged,
        )
        Spacer(Modifier.height(10.dp))
        SettingsToggleRow(
            title = "Data Saver",
            subtitle = "Kunci aliran seluler ke 96kbps agar hemat kuota",
            checked = settings.dataSaverEnabled,
            onCheckedChange = onDataSaverChanged,
        )

        Spacer(Modifier.height(16.dp))
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(16.dp))
                .background(OledColors.SurfaceHigh)
                .border(1.dp, OledColors.Border, RoundedCornerShape(16.dp))
                .padding(14.dp),
        ) {
            Text("Cache Audio Offline", fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
            Spacer(Modifier.height(4.dp))
            val mb = usedBytes / (1024f * 1024f)
            Text(
                text = String.format(Locale.US, "Terpakai %.1f MB dari batas %d MB", mb, settings.cacheCapMb),
                fontSize = 12.sp,
                color = OledColors.SecondaryText,
            )
            Spacer(Modifier.height(10.dp))
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(12.dp))
                    .background(OledColors.PrimaryText)
                    .clickable { usedBytes = onClearCache() }
                    .padding(horizontal = 14.dp, vertical = 8.dp),
            ) {
                Text("Bersihkan Cache", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = OledColors.Black)
            }
        }

        Spacer(Modifier.height(16.dp))
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(16.dp))
                .background(OledColors.SurfaceHigh)
                .border(1.dp, OledColors.Border, RoundedCornerShape(16.dp))
                .padding(14.dp),
        ) {
            Text("Keandalan Latar Belakang", fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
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
                    .padding(horizontal = 14.dp, vertical = 8.dp),
            ) {
                Text("Atur Pengecualian Baterai", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = OledColors.Black)
            }
        }

        Spacer(Modifier.height(16.dp))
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
                Text("Backup Playlist", fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
                Text("Salin data koleksi dalam format JSON", fontSize = 12.sp, color = OledColors.SecondaryText)
            }
            Text("Salin", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = OledColors.PrimaryText)
        }

        Spacer(Modifier.height(20.dp))
        Text(
            text = "Soundway v${BuildConfig.VERSION_NAME} (Native Kotlin + Media3)",
            fontSize = 12.sp,
            color = OledColors.TertiaryText,
        )
    }
}
