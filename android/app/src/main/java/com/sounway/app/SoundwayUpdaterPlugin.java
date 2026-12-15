package com.sounway.app;

import android.app.DownloadManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "SoundwayUpdater")
public class SoundwayUpdaterPlugin extends Plugin {

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private volatile File pendingInstallApk = null;
    private volatile long activeDownloadId = -1L;

    @PluginMethod
    public void getInstalledVersion(PluginCall call) {
        try {
            Context context = getContext();
            if (context == null) {
                JSObject fallback = new JSObject();
                fallback.put("versionName", "4.6.6");
                fallback.put("versionCode", 466);
                call.resolve(fallback);
                return;
            }
            PackageInfo pkgInfo = context.getPackageManager().getPackageInfo(context.getPackageName(), 0);
            JSObject result = new JSObject();
            result.put("versionName", pkgInfo.versionName != null ? pkgInfo.versionName : "4.6.6");
            long verCode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? pkgInfo.getLongVersionCode()
                : pkgInfo.versionCode;
            result.put("versionCode", verCode);
            call.resolve(result);
        } catch (Throwable ex) {
            JSObject fallback = new JSObject();
            fallback.put("versionName", "4.6.6");
            fallback.put("versionCode", 466);
            call.resolve(fallback);
        }
    }

    @PluginMethod
    public void downloadAndInstallApk(PluginCall call) {
        try {
            String rawUrl = call.getString("url", "");
            String rawFileName = call.getString("fileName", "Soundway-update.apk");
            if (rawUrl == null || !rawUrl.startsWith("https://")) {
                call.reject("URL pembaruan tidak valid.");
                return;
            }
            final String safeFileName = sanitizeApkFileName(rawFileName);
            final Context context = getContext();
            if (context == null) {
                call.reject("Context Android tidak tersedia.");
                return;
            }

            executor.execute(() -> {
                try {
                    File updatesDir = context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                    if (updatesDir == null) {
                        updatesDir = new File(context.getCacheDir(), "updates");
                    }
                    if (!updatesDir.exists() && !updatesDir.mkdirs()) {
                        call.reject("Gagal menyiapkan direktori unduhan.");
                        return;
                    }

                    File[] existing = updatesDir.listFiles();
                    if (existing != null) {
                        for (File oldFile : existing) {
                            if (oldFile.isFile() && oldFile.getName().endsWith(".apk")) {
                                //noinspection ResultOfMethodCallIgnored
                                oldFile.delete();
                            }
                        }
                    }

                    File targetApk = new File(updatesDir, safeFileName);
                    DownloadManager dm = (DownloadManager) context.getSystemService(Context.DOWNLOAD_SERVICE);
                    if (dm == null) {
                        call.reject("DownloadManager tidak tersedia di perangkat.");
                        return;
                    }

                    DownloadManager.Request request = new DownloadManager.Request(Uri.parse(rawUrl));
                    request.setTitle("Pembaruan Soundway");
                    request.setDescription("Mengunduh paket pembaruan resmi Soundway...");
                    request.setMimeType("application/vnd.android.package-archive");
                    request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE);
                    request.setDestinationUri(Uri.fromFile(targetApk));
                    request.addRequestHeader("Accept", "application/octet-stream, application/vnd.android.package-archive");
                    request.addRequestHeader("User-Agent", "Soundway-Android-Updater/4.6.6");

                    long downloadId = dm.enqueue(request);
                    activeDownloadId = downloadId;
                    emitProgress(4);

                    int lastReportedPct = 4;
                    boolean completed = false;
                    while (!completed && activeDownloadId == downloadId) {
                        DownloadManager.Query query = new DownloadManager.Query().setFilterById(downloadId);
                        try (Cursor cursor = dm.query(query)) {
                            if (cursor == null || !cursor.moveToFirst()) {
                                call.reject("Unduhan APK dibatalkan oleh sistem.");
                                return;
                            }
                            int statusCol = cursor.getColumnIndex(DownloadManager.COLUMN_STATUS);
                            int downloadedCol = cursor.getColumnIndex(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR);
                            int totalCol = cursor.getColumnIndex(DownloadManager.COLUMN_TOTAL_SIZE_BYTES);
                            int reasonCol = cursor.getColumnIndex(DownloadManager.COLUMN_REASON);

                            int status = statusCol >= 0 ? cursor.getInt(statusCol) : DownloadManager.STATUS_RUNNING;
                            long downloaded = downloadedCol >= 0 ? cursor.getLong(downloadedCol) : 0L;
                            long total = totalCol >= 0 ? cursor.getLong(totalCol) : 0L;

                            if (status == DownloadManager.STATUS_SUCCESSFUL) {
                                completed = true;
                                emitProgress(100);
                                break;
                            } else if (status == DownloadManager.STATUS_FAILED) {
                                int reason = reasonCol >= 0 ? cursor.getInt(reasonCol) : -1;
                                call.reject("Unduhan APK gagal (kode " + reason + ").");
                                return;
                            } else if (total > 0) {
                                int pct = (int) Math.min(99, Math.max(5, (downloaded * 100L) / total));
                                if (pct >= lastReportedPct + 2 || pct == 99) {
                                    lastReportedPct = pct;
                                    emitProgress(pct);
                                }
                            } else if (downloaded > 0) {
                                int estPct = (int) Math.min(92, Math.max(8, 8 + (downloaded / 180000L)));
                                if (estPct >= lastReportedPct + 4) {
                                    lastReportedPct = estPct;
                                    emitProgress(estPct);
                                }
                            }
                        }
                        Thread.sleep(220L);
                    }

                    if (!targetApk.exists() || targetApk.length() < 1024) {
                        call.reject("Berkas APK hasil unduhan tidak lengkap.");
                        return;
                    }

                    if (getActivity() != null) {
                        getActivity().runOnUiThread(() -> {
                            try {
                                launchApkInstallerOrRequestPermission(targetApk, call);
                            } catch (Throwable ignored) {}
                        });
                    } else {
                        try {
                            call.reject("Activity tidak tersedia untuk memasang APK.");
                        } catch (Throwable ignored) {}
                    }
                } catch (Throwable ex) {
                    try {
                        call.reject("Unduhan APK gagal: " + (ex.getMessage() != null ? ex.getMessage() : "Kesalahan jaringan"));
                    } catch (Throwable ignored) {}
                }
            });
        } catch (Throwable e) {
            try {
                call.reject(e.getMessage() != null ? e.getMessage() : "Plugin error");
            } catch (Throwable ignored) {}
        }
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        try {
            File apk = pendingInstallApk;
            Context context = getContext();
            if (apk != null && apk.exists() && context != null) {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O
                        || context.getPackageManager().canRequestPackageInstalls()) {
                    pendingInstallApk = null;
                    startInstallerIntent(apk);
                }
            }
        } catch (Throwable ignored) {}
    }

    @Override
    protected void handleOnDestroy() {
        activeDownloadId = -1L;
        try {
            executor.shutdownNow();
        } catch (Throwable ignored) {}
        super.handleOnDestroy();
    }

    private void launchApkInstallerOrRequestPermission(File apkFile, PluginCall call) {
        try {
            Context context = getContext();
            if (context == null || getActivity() == null) {
                call.reject("Context Android tidak tersedia.");
                return;
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                    && !context.getPackageManager().canRequestPackageInstalls()) {
                pendingInstallApk = apkFile;
                Intent settingsIntent = new Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + context.getPackageName())
                );
                settingsIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getActivity().startActivity(settingsIntent);
                JSObject result = new JSObject();
                result.put("status", "permission_requested");
                result.put("filePath", apkFile.getAbsolutePath());
                call.resolve(result);
                return;
            }
            startInstallerIntent(apkFile);
            JSObject result = new JSObject();
            result.put("status", "installer_launched");
            result.put("filePath", apkFile.getAbsolutePath());
            call.resolve(result);
        } catch (Throwable ex) {
            try {
                call.reject("Tidak dapat membuka pemasang APK: " + (ex.getMessage() != null ? ex.getMessage() : "Unknown error"));
            } catch (Throwable ignored) {}
        }
    }

    private void startInstallerIntent(File apkFile) {
        try {
            Context context = getContext();
            if (context == null || getActivity() == null) return;
            String authority = context.getPackageName() + ".fileprovider";
            Uri apkUri = FileProvider.getUriForFile(context, authority, apkFile);
            Intent installIntent = new Intent(Intent.ACTION_VIEW);
            installIntent.setDataAndType(apkUri, "application/vnd.android.package-archive");
            installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            getActivity().startActivity(installIntent);
        } catch (Throwable ignored) {}
    }

    private void emitProgress(int percent) {
        try {
            JSObject payload = new JSObject();
            payload.put("percent", percent);
            notifyListeners("downloadProgress", payload);
        } catch (Throwable ignored) {}
    }

    private static String sanitizeApkFileName(String rawName) {
        String base = rawName == null ? "" : rawName.replaceAll("[^a-zA-Z0-9._-]", "");
        if (base.isEmpty()) base = "Soundway-update.apk";
        if (!base.toLowerCase().endsWith(".apk")) base = base + ".apk";
        return base;
    }
}
