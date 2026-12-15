package com.sounway.app;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import java.util.ArrayList;
import java.util.Locale;

@CapacitorPlugin(
    name = "SoundwayBackground",
    permissions = {
        @Permission(
            alias = "notifications",
            strings = { Manifest.permission.POST_NOTIFICATIONS }
        )
    }
)
public class SoundwayBackgroundPlugin extends Plugin {

    private static final int REQUEST_POST_NOTIFICATIONS_CODE = 46301;
    private volatile boolean requestedNotificationPermission = false;

    private final MusicPlaybackService.ActionListener serviceActionListener = (action, seekPositionMs) -> {
        try {
            JSObject payload = new JSObject();
            payload.put("action", action);
            if ("seekTo".equals(action)) {
                payload.put("positionSec", seekPositionMs / 1000.0d);
            }
            notifyListeners("mediaAction", payload);
        } catch (Throwable ignored) {}
    };

    @Override
    public void load() {
        try {
            super.load();
            MusicPlaybackService.addActionListener(serviceActionListener);
        } catch (Throwable t) {
            android.util.Log.e("SoundwayPlugin", "Load guard", t);
        }
    }

    @Override
    protected void handleOnDestroy() {
        try {
            MusicPlaybackService.removeActionListener(serviceActionListener);
        } catch (Throwable ignored) {}
        super.handleOnDestroy();
    }

    @PluginMethod
    public void syncPlaybackState(PluginCall call) {
        try {
            Context context = getContext();
            if (context == null) {
                call.resolve();
                return;
            }
            boolean isPlaying = Boolean.TRUE.equals(call.getBoolean("isPlaying", false));
            if (isPlaying) {
                maybeRequestPostNotificationPermission(context);
            }

            ArrayList<String> backupUrls = new ArrayList<>();
            JSArray backupsArr = call.getArray("backupUrls");
            if (backupsArr != null) {
                for (int i = 0; i < backupsArr.length() && backupUrls.size() < 8; i++) {
                    try {
                        String candidate = backupsArr.getString(i);
                        if (candidate != null && (candidate.startsWith("https://") || candidate.startsWith("http://"))) {
                            backupUrls.add(candidate);
                        }
                    } catch (Throwable ignored) {}
                }
            }

            Intent intent = new Intent(context, MusicPlaybackService.class);
            intent.setAction(MusicPlaybackService.ACTION_SYNC);
            intent.putExtra(MusicPlaybackService.EXTRA_TRACK_ID, sanitizeText(call.getString("trackId", ""), "", 200));
            intent.putExtra(MusicPlaybackService.EXTRA_TITLE, sanitizeText(call.getString("title", "Soundway"), "Soundway", 200));
            intent.putExtra(MusicPlaybackService.EXTRA_ARTIST, sanitizeText(call.getString("artist", "Pemutar Musik"), "Pemutar Musik", 200));
            intent.putExtra(MusicPlaybackService.EXTRA_ALBUM, sanitizeText(call.getString("album", "Soundway"), "Soundway", 200));
            intent.putExtra(MusicPlaybackService.EXTRA_ARTWORK_URL, sanitizeArtworkUrl(call.getString("artworkUrl", "")));
            intent.putExtra(MusicPlaybackService.EXTRA_STREAM_URL, call.getString("streamUrl", ""));
            intent.putStringArrayListExtra(MusicPlaybackService.EXTRA_BACKUP_URLS, backupUrls);
            intent.putExtra(MusicPlaybackService.EXTRA_IS_PLAYING, isPlaying);
            intent.putExtra(MusicPlaybackService.EXTRA_POSITION_MS, getLongArg(call, "positionMs", 0L));
            intent.putExtra(MusicPlaybackService.EXTRA_DURATION_MS, getLongArg(call, "durationMs", 0L));
            Float speedObj = call.getFloat("playbackSpeed", 1.0f);
            intent.putExtra(MusicPlaybackService.EXTRA_SPEED, speedObj != null ? speedObj : 1.0f);
            intent.putExtra(MusicPlaybackService.EXTRA_LYRIC_LINE, sanitizeText(call.getString("lyricLine", ""), "", 200));
            intent.putExtra(MusicPlaybackService.EXTRA_NEXT_LYRIC_LINE, sanitizeText(call.getString("nextLyricLine", ""), "", 200));
            intent.putExtra(MusicPlaybackService.EXTRA_LYRIC_WORD, sanitizeText(call.getString("lyricWord", ""), "", 200));
            intent.putExtra(MusicPlaybackService.EXTRA_DEVICE_LABEL, sanitizeText(call.getString("deviceLabel", "Speaker Perangkat"), "Speaker Perangkat", 200));
            intent.putExtra(MusicPlaybackService.EXTRA_ENGINE_MODE, call.getString("engineMode", "native"));
            long syncSessionId = getLongArg(call, "sessionId", getLongArg(call, "playSessionId", 0L));
            intent.putExtra(MusicPlaybackService.EXTRA_SESSION_ID, syncSessionId);
            intent.putExtra(MusicPlaybackService.EXTRA_NEXT_TRACK_ID, sanitizeText(call.getString("nextTrackId", ""), "", 200));
            intent.putExtra(MusicPlaybackService.EXTRA_NEXT_TITLE, sanitizeText(call.getString("nextTitle", ""), "", 200));
            intent.putExtra(MusicPlaybackService.EXTRA_NEXT_ARTIST, sanitizeText(call.getString("nextArtist", ""), "", 200));
            intent.putExtra(MusicPlaybackService.EXTRA_NEXT_ALBUM, sanitizeText(call.getString("nextAlbum", "Soundway"), "Soundway", 200));
            intent.putExtra(MusicPlaybackService.EXTRA_NEXT_ARTWORK_URL, sanitizeArtworkUrl(call.getString("nextArtworkUrl", "")));
            intent.putExtra(MusicPlaybackService.EXTRA_NEXT_STREAM_URL, call.getString("nextStreamUrl", ""));
            intent.putExtra(MusicPlaybackService.EXTRA_NEXT_DURATION_MS, getLongArg(call, "nextDurationMs", 0L));
            JSObject headersObj = call.getObject("headers");
            if (headersObj != null) {
                String headersStr = headersObj.toString();
                if (headersStr.length() <= 4096) {
                    intent.putExtra(MusicPlaybackService.EXTRA_HEADERS, headersStr);
                }
            }
            JSObject nextHeadersObj = call.getObject("nextHeaders");
            if (nextHeadersObj != null) {
                String nextHeadersStr = nextHeadersObj.toString();
                if (nextHeadersStr.length() <= 4096) {
                    intent.putExtra(MusicPlaybackService.EXTRA_NEXT_HEADERS, nextHeadersStr);
                }
            }

            if (isPlaying) {
                try {
                    ContextCompat.startForegroundService(context, intent);
                } catch (Throwable ignored) {
                    try {
                        context.startService(intent);
                    } catch (Throwable ignored2) {}
                }
            } else if (MusicPlaybackService.isServiceRunningOrActive()) {
                try {
                    context.startService(intent);
                } catch (Throwable ignored) {}
            }
            call.resolve();
        } catch (Throwable e) {
            try {
                call.reject(e.getMessage() != null ? e.getMessage() : "Plugin error");
            } catch (Throwable ignored) {}
        }
    }

    @PluginMethod
    public void stopPlaybackService(PluginCall call) {
        try {
            Context context = getContext();
            if (context != null) {
                try {
                    context.stopService(new Intent(context, MusicPlaybackService.class));
                } catch (Throwable ignored) {}
            }
            call.resolve();
        } catch (Throwable e) {
            try {
                call.reject(e.getMessage() != null ? e.getMessage() : "Plugin error");
            } catch (Throwable ignored) {}
        }
    }

    @PluginMethod
    public void getNativePlaybackSnapshot(PluginCall call) {
        try {
            MusicPlaybackService.Snapshot snap = MusicPlaybackService.getSnapshot();
            JSObject res = new JSObject();
            res.put("sessionId", snap.sessionId);
            res.put("playSessionId", snap.sessionId);
            res.put("trackId", snap.trackId);
            res.put("state", snap.stateName);
            res.put("takeoverActive", snap.takeoverActive);
            res.put("isPlaying", snap.isPlaying);
            res.put("positionMs", snap.positionMs);
            res.put("durationMs", snap.durationMs);
            res.put("durationSec", snap.durationMs / 1000.0d);
            res.put("title", snap.title);
            res.put("artist", snap.artist);
            res.put("album", snap.album);
            res.put("artworkUrl", snap.artworkUrl);
            res.put("streamUrl", snap.streamUrl);
            res.put("lyricLine", snap.lyricLine);
            res.put("nextLyricLine", snap.nextLyricLine);
            res.put("lyricWord", snap.lyricWord);
            call.resolve(res);
        } catch (Throwable e) {
            try {
                call.reject(e.getMessage() != null ? e.getMessage() : "Plugin error");
            } catch (Throwable ignored) {}
        }
    }

    private void maybeRequestPostNotificationPermission(Context context) {
        if (requestedNotificationPermission) return;
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return;
        try {
            if (ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS)
                    == PackageManager.PERMISSION_GRANTED) {
                requestedNotificationPermission = true;
                return;
            }
            if (getActivity() != null) {
                requestedNotificationPermission = true;
                ActivityCompat.requestPermissions(
                    getActivity(),
                    new String[] { Manifest.permission.POST_NOTIFICATIONS },
                    REQUEST_POST_NOTIFICATIONS_CODE
                );
            }
        } catch (Throwable ignored) {}
    }

    @PluginMethod
    public void getIslandCapability(PluginCall call) {
        try {
            Context ctx = getActivity() != null ? getActivity() : getContext();
            JSObject ret = new JSObject();
            ret.put("hasNativeIsland", DeviceIslandDetector.hasNativeSystemIsland(ctx));
            ret.put("hasDisplayCutout", DeviceIslandDetector.hasDisplayCutout(ctx));
            ret.put("canDrawOverlay", DeviceIslandDetector.canDrawOverlay(ctx));
            call.resolve(ret);
        } catch (Throwable e) {
            try {
                call.reject(e.getMessage() != null ? e.getMessage() : "Plugin error");
            } catch (Throwable ignored) {}
        }
    }

    @PluginMethod
    public void canDrawOverlays(PluginCall call) {
        try {
            Context ctx = getActivity() != null ? getActivity() : getContext();
            JSObject ret = new JSObject();
            ret.put("granted", DeviceIslandDetector.canDrawOverlay(ctx));
            call.resolve(ret);
        } catch (Throwable e) {
            try {
                call.reject(e.getMessage() != null ? e.getMessage() : "Plugin error");
            } catch (Throwable ignored) {}
        }
    }

    @PluginMethod
    public void requestOverlayPermission(PluginCall call) {
        try {
            Context ctx = getActivity() != null ? getActivity() : getContext();
            if (ctx == null) {
                call.resolve();
                return;
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !DeviceIslandDetector.canDrawOverlay(ctx)) {
                try {
                    Intent intent = new Intent(
                        Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                        Uri.parse("package:" + ctx.getPackageName())
                    );
                    if (getActivity() != null) {
                        getActivity().startActivity(intent);
                    } else {
                        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        ctx.startActivity(intent);
                    }
                } catch (Throwable ignored) {}
            }
            call.resolve();
        } catch (Throwable e) {
            try {
                call.reject(e.getMessage() != null ? e.getMessage() : "Plugin error");
            } catch (Throwable ignored) {}
        }
    }

    @PluginMethod
    public void moveToBackground(PluginCall call) {
        try {
            if (getActivity() != null) {
                getActivity().runOnUiThread(() -> {
                    try {
                        if (getActivity() != null) {
                            getActivity().moveTaskToBack(true);
                        }
                    } catch (Throwable ignored) {}
                });
            }
            call.resolve();
        } catch (Throwable e) {
            try {
                call.reject(e.getMessage() != null ? e.getMessage() : "Plugin error");
            } catch (Throwable ignored) {}
        }
    }

    private static String sanitizeText(String value, String fallback, int maxLen) {
        if (value == null) return fallback;
        String trimmed = value.trim();
        if (trimmed.isEmpty()) return fallback;
        return trimmed.length() > maxLen ? trimmed.substring(0, maxLen) : trimmed;
    }

    private static String sanitizeArtworkUrl(String value) {
        if (value == null) return "";
        String trimmed = value.trim();
        if (trimmed.isEmpty() || trimmed.length() > 2048) return "";
        String lower = trimmed.toLowerCase(Locale.ROOT);
        if (lower.startsWith("data:")) return "";
        return (lower.startsWith("https://") || lower.startsWith("http://")) ? trimmed : "";
    }

    private static long getLongArg(PluginCall call, String key, long fallback) {
        try {
            Double val = call.getDouble(key);
            if (val == null || Double.isNaN(val) || Double.isInfinite(val)) {
                return fallback;
            }
            return Math.max(0L, Math.round(val));
        } catch (Throwable ignored) {
            return fallback;
        }
    }
}
