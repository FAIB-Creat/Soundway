package com.sounway.app;

import android.Manifest;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.ServiceConnection;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.ConnectivityManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.Settings;
import android.util.Log;
import android.webkit.WebView;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.zip.GZIPInputStream;

@CapacitorPlugin(
    name = "MusicPlayback",
    permissions = {
        @Permission(
            alias = "notifications",
            strings = { Manifest.permission.POST_NOTIFICATIONS }
        )
    }
)
public class MusicPlaybackPlugin extends Plugin {

    private static final int REQUEST_POST_NOTIFICATIONS_CODE = 46601;
    private static final int HTTP_GET_TEXT_TIMEOUT_MS = 4500;
    private static final long BIND_TIMEOUT_MS = 2500L;
    private volatile boolean requestedNotificationPermission = false;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private volatile MusicPlaybackService boundService = null;
    private volatile boolean serviceBound = false;
    private volatile boolean bindingInProgress = false;
    private volatile Runnable pendingBindCommand = null;
    private volatile Runnable bindTimeoutRunnable = null;
    private volatile long bindStartedElapsedMs = 0L;
    private volatile String pendingBindTrackId = "";
    private volatile long pendingBindSessionId = 0L;
    private final ExecutorService httpFetchExecutor = Executors.newCachedThreadPool(r -> {
        Thread t = new Thread(r, "Soundway-LyricsHttp");
        t.setDaemon(true);
        return t;
    });

    private final ServiceConnection serviceConnection = new ServiceConnection() {
        @Override
        public void onServiceConnected(ComponentName name, IBinder binder) {
            cancelBindTimeout();
            bindingInProgress = false;
            serviceBound = true;
            if (binder instanceof MusicPlaybackService.NativeBinder) {
                boundService = ((MusicPlaybackService.NativeBinder) binder).getService();
            }
            long elapsedMs = bindStartedElapsedMs > 0L
                ? Math.max(0L, SystemClock.elapsedRealtime() - bindStartedElapsedMs)
                : 0L;
            Log.w("SoundwayAudio", "BIND_READY track=" + pendingBindTrackId + " elapsedMs=" + elapsedMs);
            Runnable queued = pendingBindCommand;
            pendingBindCommand = null;
            if (queued != null) {
                try {
                    queued.run();
                } catch (Throwable ignored) {}
            }
        }

        @Override
        public void onServiceDisconnected(ComponentName name) {
            boundService = null;
            serviceBound = false;
            bindingInProgress = false;
            cancelBindTimeout();
        }

        @Override
        public void onBindingDied(ComponentName name) {
            boundService = null;
            serviceBound = false;
            bindingInProgress = false;
            cancelBindTimeout();
        }
    };

    private final MusicPlaybackService.StateListener serviceStateListener =
        (sessionId, requestId, nativeSeq, trackId, stateName, isPlaying, isPrepared, isBuffering, positionMs, durationMs, emittedAtMs, playbackRate, audioMode, streamUrl, errorMsg) -> {
            try {
                JSObject payload = new JSObject();
                payload.put("sessionId", sessionId);
                payload.put("playSessionId", sessionId);
                payload.put("requestId", requestId);
                payload.put("clientRequestId", requestId);
                payload.put("nativeSeq", nativeSeq);
                payload.put("trackId", trackId != null ? trackId : "");
                payload.put("state", stateName);
                payload.put("isPlaying", isPlaying);
                payload.put("isPrepared", isPrepared);
                payload.put("isBuffering", isBuffering || "LOADING".equals(stateName));
                payload.put("positionMs", positionMs);
                payload.put("durationMs", durationMs);
                payload.put("durationSec", durationMs / 1000.0d);
                payload.put("emittedAtMs", emittedAtMs);
                payload.put("emittedAtElapsedMs", emittedAtMs);
                payload.put("playbackRate", playbackRate > 0.25f ? playbackRate : 1.0f);
                payload.put("audioMode", audioMode != null && !audioMode.isEmpty() ? audioMode : "original");
                payload.put("streamUrl", streamUrl != null ? streamUrl : "");
                if (errorMsg != null && !errorMsg.isEmpty()) {
                    payload.put("error", errorMsg);
                }
                notifyListeners("playbackStateChanged", payload);
                notifyListeners("playbackState", payload);
                notifyListeners("timeupdate", payload);
            } catch (Throwable ignored) {}
        };

    private final MusicPlaybackService.TrackChangedListener trackChangedListener =
        (sessionId, requestId, nativeSeq, trackId, title, artist, album, artworkUrl, positionMs, durationMs, isPlaying, isPrepared, isBuffering, emittedAtMs, playbackRate, audioMode, streamUrl, source, userExplicitlyPaused, trackJson, upNextQueueJson, playHistoryJson) -> {
            try {
                JSObject payload = new JSObject();
                payload.put("sessionId", sessionId);
                payload.put("playSessionId", sessionId);
                payload.put("requestId", requestId);
                payload.put("clientRequestId", requestId);
                payload.put("nativeSeq", nativeSeq);
                payload.put("trackId", trackId != null ? trackId : "");
                payload.put("title", title != null ? title : "Soundway");
                payload.put("artist", artist != null ? artist : "Pemutar Musik");
                payload.put("album", album != null ? album : "Soundway");
                payload.put("artworkUrl", artworkUrl != null ? artworkUrl : "");
                payload.put("positionMs", positionMs);
                payload.put("durationMs", durationMs);
                payload.put("durationSec", durationMs / 1000.0d);
                payload.put("isPlaying", isPlaying);
                payload.put("isPrepared", isPrepared);
                payload.put("isBuffering", isBuffering);
                payload.put("emittedAtMs", emittedAtMs);
                payload.put("emittedAtElapsedMs", emittedAtMs);
                payload.put("playbackRate", playbackRate > 0.25f ? playbackRate : 1.0f);
                payload.put("audioMode", audioMode != null && !audioMode.isEmpty() ? audioMode : "original");
                payload.put("streamUrl", streamUrl != null ? streamUrl : "");
                payload.put("source", source != null ? source : "js_bridge");
                payload.put("userExplicitlyPaused", userExplicitlyPaused);
                try {
                    if (trackJson != null && !trackJson.trim().isEmpty()) {
                        payload.put("track", new JSObject(trackJson));
                    }
                } catch (Throwable ignored) {}
                try {
                    payload.put("upNextQueue", new JSArray(upNextQueueJson != null && !upNextQueueJson.isEmpty() ? upNextQueueJson : "[]"));
                } catch (Throwable ignored) {
                    payload.put("upNextQueue", new JSArray());
                }
                try {
                    payload.put("playHistoryStack", new JSArray(playHistoryJson != null && !playHistoryJson.isEmpty() ? playHistoryJson : "[]"));
                } catch (Throwable ignored) {
                    payload.put("playHistoryStack", new JSArray());
                }
                notifyListeners("trackChanged", payload);
            } catch (Throwable ignored) {}
        };

    private final MusicPlaybackService.QueueRefillRequestListener queueRefillRequestListener =
        (sessionId, reason, remainingCount, activeTrackId) -> {
            try {
                JSObject payload = new JSObject();
                payload.put("sessionId", sessionId);
                payload.put("playSessionId", sessionId);
                payload.put("reason", reason != null ? reason : "low_queue");
                payload.put("remainingCount", remainingCount);
                payload.put("activeTrackId", activeTrackId != null ? activeTrackId : "");
                notifyListeners("requestQueueRefill", payload);
            } catch (Throwable ignored) {}
        };

    private final MusicPlaybackService.SeekCompletedListener seekCompletedListener =
        (sessionId, requestId, nativeSeq, trackId, positionMs, durationMs, isPlaying, isPrepared, isBuffering, emittedAtMs, playbackRate, audioMode, streamUrl) -> {
            try {
                JSObject payload = new JSObject();
                payload.put("sessionId", sessionId);
                payload.put("playSessionId", sessionId);
                payload.put("requestId", requestId);
                payload.put("clientRequestId", requestId);
                payload.put("nativeSeq", nativeSeq);
                payload.put("trackId", trackId != null ? trackId : "");
                payload.put("positionMs", positionMs);
                payload.put("durationMs", durationMs);
                payload.put("durationSec", durationMs / 1000.0d);
                payload.put("isPlaying", isPlaying);
                payload.put("isPrepared", isPrepared);
                payload.put("isBuffering", isBuffering);
                payload.put("emittedAtMs", emittedAtMs);
                payload.put("emittedAtElapsedMs", emittedAtMs);
                payload.put("playbackRate", playbackRate > 0.25f ? playbackRate : 1.0f);
                payload.put("audioMode", audioMode != null && !audioMode.isEmpty() ? audioMode : "original");
                payload.put("streamUrl", streamUrl != null ? streamUrl : "");
                notifyListeners("seekCompleted", payload);
            } catch (Throwable ignored) {}
        };

    private final MusicPlaybackService.TrackAdvancedListener trackAdvancedListener =
        (sessionId, trackId, title, artist, album, artworkUrl, durationMs, streamUrl, positionMs, isPlaying, isPrevious) -> {
            try {
                JSObject payload = new JSObject();
                payload.put("sessionId", sessionId);
                payload.put("playSessionId", sessionId);
                payload.put("trackId", trackId != null ? trackId : "");
                payload.put("title", title != null ? title : "Soundway");
                payload.put("artist", artist != null ? artist : "Pemutar Musik");
                payload.put("album", album != null ? album : "Soundway");
                payload.put("artworkUrl", artworkUrl != null ? artworkUrl : "");
                payload.put("durationMs", durationMs);
                payload.put("durationSec", durationMs / 1000.0d);
                payload.put("streamUrl", streamUrl != null ? streamUrl : "");
                payload.put("positionMs", positionMs);
                payload.put("isPlaying", isPlaying);
                payload.put("isPrepared", false);
                payload.put("isBuffering", true);
                payload.put("emittedAtMs", android.os.SystemClock.elapsedRealtime());
                payload.put("isPrevious", isPrevious);
                notifyListeners("nativeTrackAdvanced", payload);
            } catch (Throwable ignored) {}
        };

    private final MusicPlaybackService.ActionListener remoteActionListener = (action, seekPositionMs) -> {
        try {
            JSObject payload = new JSObject();
            payload.put("action", action);
            if ("seekTo".equals(action)) {
                payload.put("positionMs", seekPositionMs);
                payload.put("positionSec", seekPositionMs / 1000.0d);
            }
            notifyListeners("remoteControlAction", payload);
        } catch (Throwable ignored) {}
    };

    private final MusicPlaybackService.FreshStreamRequestListener freshStreamRequestListener =
        (sessionId, trackId, title, artist, streamUrl, resumePositionMs, reason) -> {
            try {
                JSObject payload = new JSObject();
                payload.put("sessionId", sessionId);
                payload.put("playSessionId", sessionId);
                payload.put("trackId", trackId != null ? trackId : "");
                payload.put("title", title != null ? title : "Soundway");
                payload.put("artist", artist != null ? artist : "Pemutar Musik");
                payload.put("streamUrl", streamUrl != null ? streamUrl : "");
                payload.put("resumePositionMs", Math.max(0L, resumePositionMs));
                payload.put("positionSec", Math.max(0L, resumePositionMs) / 1000.0d);
                payload.put("reason", reason != null ? reason : "recovery");
                notifyListeners("requestFreshStream", payload);
            } catch (Throwable ignored) {}
        };

    private final MusicPlaybackService.ScreenStateListener screenStateListener = isScreenOn -> {
        try {
            JSObject payload = new JSObject();
            payload.put("isScreenOn", isScreenOn);
            notifyListeners("screenStateChanged", payload);
        } catch (Throwable ignored) {}
    };

    @Override
    public void load() {
        try {
            super.load();
            MusicPlaybackService.setStateListener(serviceStateListener);
            MusicPlaybackService.setTrackChangedListener(trackChangedListener);
            MusicPlaybackService.setQueueRefillRequestListener(queueRefillRequestListener);
            MusicPlaybackService.setSeekCompletedListener(seekCompletedListener);
            MusicPlaybackService.setTrackAdvancedListener(trackAdvancedListener);
            MusicPlaybackService.setFreshStreamRequestListener(freshStreamRequestListener);
            MusicPlaybackService.setScreenStateListener(screenStateListener);
            MusicPlaybackService.addActionListener(remoteActionListener);
            Context context = getContext();
            if (context != null) {
                bindServiceSilently(context);
            }
        } catch (Throwable t) {
            Log.e("SoundwayPlugin", "Load guard", t);
        }
    }

    @Override
    protected void handleOnDestroy() {
        try {
            cancelBindTimeout();
            pendingBindCommand = null;
            unbindServiceSafely();
            MusicPlaybackService.setStateListener(null);
            MusicPlaybackService.setTrackChangedListener(null);
            MusicPlaybackService.setQueueRefillRequestListener(null);
            MusicPlaybackService.setSeekCompletedListener(null);
            MusicPlaybackService.setTrackAdvancedListener(null);
            MusicPlaybackService.setFreshStreamRequestListener(null);
            MusicPlaybackService.setScreenStateListener(null);
            MusicPlaybackService.removeActionListener(remoteActionListener);
        } catch (Throwable ignored) {}
        try {
            httpFetchExecutor.shutdownNow();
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
            String audioMode = call.getString("audioMode", "");
            if (audioMode != null && !audioMode.trim().isEmpty()) {
                intent.putExtra(MusicPlaybackService.EXTRA_AUDIO_MODE, sanitizeText(audioMode, "original", 48));
            }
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
            intent.putExtra(MusicPlaybackService.EXTRA_LANGUAGE_BUCKET, sanitizeText(call.getString("languageBucket", ""), "", 48));
            intent.putExtra(MusicPlaybackService.EXTRA_SUB_REGION, sanitizeText(call.getString("subRegion", ""), "", 48));
            intent.putExtra(MusicPlaybackService.EXTRA_SUB_GENRE, sanitizeText(call.getString("subGenre", ""), "", 64));
            intent.putExtra(MusicPlaybackService.EXTRA_FORMAT_MODE, sanitizeText(call.getString("formatMode", ""), "", 48));
            intent.putExtra(MusicPlaybackService.EXTRA_NEXT_LANGUAGE_BUCKET, sanitizeText(call.getString("nextLanguageBucket", ""), "", 48));
            intent.putExtra(MusicPlaybackService.EXTRA_NEXT_SUB_REGION, sanitizeText(call.getString("nextSubRegion", ""), "", 48));
            intent.putExtra(MusicPlaybackService.EXTRA_NEXT_SUB_GENRE, sanitizeText(call.getString("nextSubGenre", ""), "", 64));
            intent.putExtra(MusicPlaybackService.EXTRA_NEXT_FORMAT_MODE, sanitizeText(call.getString("nextFormatMode", ""), "", 48));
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
                startServiceSafely(context, intent);
            } else {
                sendIfServiceActive(context, intent);
            }
            call.resolve();
        } catch (Throwable e) {
            try {
                call.reject(e.getMessage() != null ? e.getMessage() : "Plugin error");
            } catch (Throwable ignored) {}
        }
    }

    @PluginMethod
    public void updateMetadata(PluginCall call) {
        try {
            Context context = getContext();
            if (context == null) {
                call.resolve();
                return;
            }
            Intent intent = new Intent(context, MusicPlaybackService.class);
            intent.setAction(MusicPlaybackService.ACTION_UPDATE_METADATA);
            intent.putExtra(MusicPlaybackService.EXTRA_TRACK_ID, sanitizeText(call.getString("trackId", ""), "", 200));
            intent.putExtra(MusicPlaybackService.EXTRA_TITLE, sanitizeText(call.getString("title", "Soundway"), "Soundway", 200));
            intent.putExtra(MusicPlaybackService.EXTRA_ARTIST, sanitizeText(call.getString("artist", "Pemutar Musik"), "Pemutar Musik", 200));
            intent.putExtra(MusicPlaybackService.EXTRA_ALBUM, sanitizeText(call.getString("album", "Soundway"), "Soundway", 200));
            intent.putExtra(MusicPlaybackService.EXTRA_ARTWORK_URL, sanitizeArtworkUrl(call.getString("artworkUrl", "")));
            boolean playing = Boolean.TRUE.equals(call.getBoolean("isPlaying", false));
            intent.putExtra(MusicPlaybackService.EXTRA_IS_PLAYING, playing);
            long durationMs = getLongArg(call, "durationMs", 0L);
            if (durationMs <= 0L) {
                Double durSec = call.getDouble("durationSec");
                if (durSec != null && durSec > 0 && !Double.isNaN(durSec) && !Double.isInfinite(durSec)) {
                    durationMs = Math.round(durSec * 1000.0d);
                }
            }
            intent.putExtra(MusicPlaybackService.EXTRA_DURATION_MS, durationMs);
            long sessionId = getLongArg(call, "sessionId", getLongArg(call, "playSessionId", 0L));
            intent.putExtra(MusicPlaybackService.EXTRA_SESSION_ID, sessionId);
            intent.putExtra(MusicPlaybackService.EXTRA_LANGUAGE_BUCKET, sanitizeText(call.getString("languageBucket", ""), "", 48));
            intent.putExtra(MusicPlaybackService.EXTRA_SUB_REGION, sanitizeText(call.getString("subRegion", ""), "", 48));
            intent.putExtra(MusicPlaybackService.EXTRA_SUB_GENRE, sanitizeText(call.getString("subGenre", ""), "", 64));
            intent.putExtra(MusicPlaybackService.EXTRA_FORMAT_MODE, sanitizeText(call.getString("formatMode", ""), "", 48));
            if (playing) {
                startServiceSafely(context, intent);
            } else {
                sendIfServiceActive(context, intent);
            }
            call.resolve();
        } catch (Throwable e) {
            try {
                call.reject(e.getMessage() != null ? e.getMessage() : "Plugin error");
            } catch (Throwable ignored) {}
        }
    }

    @PluginMethod
    public void setNextTrack(PluginCall call) {
        try {
            Context context = getContext();
            if (context == null) {
                call.resolve();
                return;
            }
            String streamUrl = call.getString("streamUrl", "");
            if (streamUrl == null || (!streamUrl.startsWith("https://") && !streamUrl.startsWith("http://"))) {
                call.resolve();
                return;
            }
            Intent intent = new Intent(context, MusicPlaybackService.class);
            intent.setAction(MusicPlaybackService.ACTION_SET_NEXT_TRACK);
            intent.putExtra(MusicPlaybackService.EXTRA_NEXT_TRACK_ID, sanitizeText(call.getString("trackId", ""), "", 200));
            intent.putExtra(MusicPlaybackService.EXTRA_NEXT_TITLE, sanitizeText(call.getString("title", "Soundway"), "Soundway", 200));
            intent.putExtra(MusicPlaybackService.EXTRA_NEXT_ARTIST, sanitizeText(call.getString("artist", "Pemutar Musik"), "Pemutar Musik", 200));
            intent.putExtra(MusicPlaybackService.EXTRA_NEXT_ALBUM, sanitizeText(call.getString("album", "Soundway"), "Soundway", 200));
            intent.putExtra(MusicPlaybackService.EXTRA_NEXT_ARTWORK_URL, sanitizeArtworkUrl(call.getString("artworkUrl", "")));
            intent.putExtra(MusicPlaybackService.EXTRA_NEXT_STREAM_URL, streamUrl);
            long durMs = getLongArg(call, "durationMs", 0L);
            if (durMs <= 0L) {
                Double durSec = call.getDouble("durationSec");
                if (durSec != null && durSec > 0 && !Double.isNaN(durSec) && !Double.isInfinite(durSec)) {
                    durMs = Math.round(durSec * 1000.0d);
                }
            }
            intent.putExtra(MusicPlaybackService.EXTRA_NEXT_DURATION_MS, durMs);
            intent.putExtra(MusicPlaybackService.EXTRA_NEXT_LANGUAGE_BUCKET, sanitizeText(call.getString("languageBucket", ""), "", 48));
            intent.putExtra(MusicPlaybackService.EXTRA_NEXT_SUB_REGION, sanitizeText(call.getString("subRegion", ""), "", 48));
            intent.putExtra(MusicPlaybackService.EXTRA_NEXT_SUB_GENRE, sanitizeText(call.getString("subGenre", ""), "", 64));
            intent.putExtra(MusicPlaybackService.EXTRA_NEXT_FORMAT_MODE, sanitizeText(call.getString("formatMode", ""), "", 48));
            JSObject headersObj = call.getObject("headers");
            if (headersObj != null) {
                String headersStr = headersObj.toString();
                if (headersStr.length() <= 4096) {
                    intent.putExtra(MusicPlaybackService.EXTRA_NEXT_HEADERS, headersStr);
                }
            }
            sendIfServiceActive(context, intent);
            call.resolve();
        } catch (Throwable e) {
            try {
                call.reject(e.getMessage() != null ? e.getMessage() : "Plugin error");
            } catch (Throwable ignored) {}
        }
    }

    @PluginMethod
    public void setUpNextQueue(PluginCall call) {
        try {
            Context context = getContext();
            if (context == null) {
                call.resolve();
                return;
            }
            JSArray tracksArr = call.getArray("tracks");
            Intent intent = new Intent(context, MusicPlaybackService.class);
            intent.setAction(MusicPlaybackService.ACTION_SET_UP_NEXT_QUEUE);
            intent.putExtra(MusicPlaybackService.EXTRA_UP_NEXT_QUEUE, tracksArr != null ? tracksArr.toString() : "[]");
            sendIfServiceActive(context, intent);
            call.resolve();
        } catch (Throwable e) {
            try {
                call.reject(e.getMessage() != null ? e.getMessage() : "Plugin error");
            } catch (Throwable ignored) {}
        }
    }

    @PluginMethod
    public void setHistoryStack(PluginCall call) {
        try {
            Context context = getContext();
            if (context == null) {
                call.resolve();
                return;
            }
            JSArray tracksArr = call.getArray("tracks");
            Intent intent = new Intent(context, MusicPlaybackService.class);
            intent.setAction(MusicPlaybackService.ACTION_SET_HISTORY_STACK);
            intent.putExtra(MusicPlaybackService.EXTRA_PLAY_HISTORY, tracksArr != null ? tracksArr.toString() : "[]");
            sendIfServiceActive(context, intent);
            call.resolve();
        } catch (Throwable e) {
            try {
                call.reject(e.getMessage() != null ? e.getMessage() : "Plugin error");
            } catch (Throwable ignored) {}
        }
    }

    @PluginMethod
    public void playNext(PluginCall call) {
        try {
            Context context = getContext();
            if (context != null) {
                maybeRequestPostNotificationPermission(context);
                Intent intent = new Intent(context, MusicPlaybackService.class);
                intent.setAction(MusicPlaybackService.ACTION_NEXT);
                intent.putExtra(MusicPlaybackService.EXTRA_SOURCE, sanitizeText(call.getString("source", "js_bridge"), "js_bridge", 64));
                sendIfServiceActive(context, intent);
            }
            call.resolve();
        } catch (Throwable e) {
            try {
                call.reject(e.getMessage() != null ? e.getMessage() : "Plugin error");
            } catch (Throwable ignored) {}
        }
    }

    @PluginMethod
    public void playPrevious(PluginCall call) {
        try {
            Context context = getContext();
            if (context != null) {
                maybeRequestPostNotificationPermission(context);
                Intent intent = new Intent(context, MusicPlaybackService.class);
                intent.setAction(MusicPlaybackService.ACTION_PREV);
                intent.putExtra(MusicPlaybackService.EXTRA_SOURCE, sanitizeText(call.getString("source", "js_bridge"), "js_bridge", 64));
                sendIfServiceActive(context, intent);
            }
            call.resolve();
        } catch (Throwable e) {
            try {
                call.reject(e.getMessage() != null ? e.getMessage() : "Plugin error");
            } catch (Throwable ignored) {}
        }
    }

    @PluginMethod
    public void play(PluginCall call) {
        try {
            Context context = getContext();
            if (context == null) {
                call.reject("Context Android tidak tersedia.");
                return;
            }
            String url = call.getString("url", "");
            if (url == null || (!url.startsWith("https://") && !url.startsWith("http://"))) {
                call.reject("URL audio tidak valid.");
                return;
            }
            maybeRequestPostNotificationPermission(context);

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
            intent.setAction(MusicPlaybackService.ACTION_PLAY_NATIVE);
            intent.putExtra(MusicPlaybackService.EXTRA_TRACK_ID, sanitizeText(call.getString("trackId", ""), "", 200));
            intent.putExtra(MusicPlaybackService.EXTRA_STREAM_URL, url);
            intent.putStringArrayListExtra(MusicPlaybackService.EXTRA_BACKUP_URLS, backupUrls);
            intent.putExtra(MusicPlaybackService.EXTRA_TITLE, sanitizeText(call.getString("title", "Soundway"), "Soundway", 200));
            intent.putExtra(MusicPlaybackService.EXTRA_ARTIST, sanitizeText(call.getString("artist", "Pemutar Musik"), "Pemutar Musik", 200));
            intent.putExtra(MusicPlaybackService.EXTRA_ALBUM, sanitizeText(call.getString("album", "Soundway"), "Soundway", 200));
            intent.putExtra(MusicPlaybackService.EXTRA_ARTWORK_URL, sanitizeArtworkUrl(call.getString("artworkUrl", "")));
            long durationMs = getLongArg(call, "durationMs", 0L);
            if (durationMs <= 0L) {
                Double durSec = call.getDouble("durationSec");
                if (durSec != null && durSec > 0 && !Double.isNaN(durSec) && !Double.isInfinite(durSec)) {
                    durationMs = Math.round(durSec * 1000.0d);
                }
            }
            intent.putExtra(MusicPlaybackService.EXTRA_DURATION_MS, durationMs);
            intent.putExtra(MusicPlaybackService.EXTRA_POSITION_MS, getLongArg(call, "positionMs", 0L));
            Float speedObj = call.getFloat("playbackSpeed", 1.0f);
            intent.putExtra(MusicPlaybackService.EXTRA_SPEED, speedObj != null ? speedObj : 1.0f);
            String audioMode = call.getString("audioMode", "original");
            intent.putExtra(MusicPlaybackService.EXTRA_AUDIO_MODE, sanitizeText(audioMode, "original", 48));
            Float volObj = call.getFloat("volume", 1.0f);
            intent.putExtra(MusicPlaybackService.EXTRA_VOLUME, volObj != null ? volObj : 1.0f);
            long playSessionId = getLongArg(call, "sessionId", getLongArg(call, "playSessionId", 0L));
            intent.putExtra(MusicPlaybackService.EXTRA_SESSION_ID, playSessionId);
            long requestId = getLongArg(call, "requestId", getLongArg(call, "clientRequestId", 0L));
            intent.putExtra(MusicPlaybackService.EXTRA_REQUEST_ID, requestId);
            intent.putExtra(MusicPlaybackService.EXTRA_ENGINE_MODE, "native");
            intent.putExtra(MusicPlaybackService.EXTRA_SOURCE, sanitizeText(call.getString("source", "js_bridge"), "js_bridge", 64));
            intent.putExtra(MusicPlaybackService.EXTRA_IS_PREVIOUS, Boolean.TRUE.equals(call.getBoolean("isPrevious", false)));
            intent.putExtra(MusicPlaybackService.EXTRA_NEXT_TRACK_ID, sanitizeText(call.getString("nextTrackId", ""), "", 200));
            intent.putExtra(MusicPlaybackService.EXTRA_NEXT_TITLE, sanitizeText(call.getString("nextTitle", ""), "", 200));
            intent.putExtra(MusicPlaybackService.EXTRA_NEXT_ARTIST, sanitizeText(call.getString("nextArtist", ""), "", 200));
            intent.putExtra(MusicPlaybackService.EXTRA_NEXT_ALBUM, sanitizeText(call.getString("nextAlbum", "Soundway"), "Soundway", 200));
            intent.putExtra(MusicPlaybackService.EXTRA_NEXT_ARTWORK_URL, sanitizeArtworkUrl(call.getString("nextArtworkUrl", "")));
            intent.putExtra(MusicPlaybackService.EXTRA_NEXT_STREAM_URL, call.getString("nextStreamUrl", ""));
            intent.putExtra(MusicPlaybackService.EXTRA_NEXT_DURATION_MS, getLongArg(call, "nextDurationMs", 0L));
            intent.putExtra(MusicPlaybackService.EXTRA_DEVICE_LABEL, sanitizeText(call.getString("deviceLabel", "Speaker Perangkat"), "Speaker Perangkat", 200));
            intent.putExtra(MusicPlaybackService.EXTRA_LANGUAGE_BUCKET, sanitizeText(call.getString("languageBucket", ""), "", 48));
            intent.putExtra(MusicPlaybackService.EXTRA_SUB_REGION, sanitizeText(call.getString("subRegion", ""), "", 48));
            intent.putExtra(MusicPlaybackService.EXTRA_SUB_GENRE, sanitizeText(call.getString("subGenre", ""), "", 64));
            intent.putExtra(MusicPlaybackService.EXTRA_FORMAT_MODE, sanitizeText(call.getString("formatMode", ""), "", 48));
            intent.putExtra(MusicPlaybackService.EXTRA_NEXT_LANGUAGE_BUCKET, sanitizeText(call.getString("nextLanguageBucket", ""), "", 48));
            intent.putExtra(MusicPlaybackService.EXTRA_NEXT_SUB_REGION, sanitizeText(call.getString("nextSubRegion", ""), "", 48));
            intent.putExtra(MusicPlaybackService.EXTRA_NEXT_SUB_GENRE, sanitizeText(call.getString("nextSubGenre", ""), "", 64));
            intent.putExtra(MusicPlaybackService.EXTRA_NEXT_FORMAT_MODE, sanitizeText(call.getString("nextFormatMode", ""), "", 48));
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
            String userAgent = call.getString("userAgent", "");
            if (userAgent != null && !userAgent.trim().isEmpty()) {
                intent.putExtra(MusicPlaybackService.EXTRA_USER_AGENT, sanitizeText(userAgent, "", 512));
            }
            intent.putExtra(MusicPlaybackService.EXTRA_TAP_RESOLVE_MS, getLongArg(call, "tapResolveMs", 0L));
            intent.putExtra(MusicPlaybackService.EXTRA_TAP_CACHE_HIT, Boolean.TRUE.equals(call.getBoolean("tapCacheHit", false)));
            intent.putExtra(MusicPlaybackService.EXTRA_TAP_PROVIDER, sanitizeText(call.getString("tapProvider", ""), "", 48));
            intent.putExtra(MusicPlaybackService.EXTRA_TAP_BRIDGE_MS, getLongArg(call, "tapBridgeMs", 0L));

            final String trackIdForBind = sanitizeText(call.getString("trackId", ""), "", 200);
            dispatchPlayWithBind(context, intent, trackIdForBind, playSessionId);
            call.resolve();
        } catch (Throwable e) {
            try {
                call.reject(e.getMessage() != null ? e.getMessage() : "Plugin error");
            } catch (Throwable ignored) {}
        }
    }

    @PluginMethod
    public void updateCandidateUrls(PluginCall call) {
        try {
            Context context = getContext();
            if (context != null) {
                String trackId = sanitizeText(call.getString("trackId", ""), "", 200);
                JSArray arr = call.getArray("backupUrls");
                ArrayList<String> backupUrls = new ArrayList<>();
                if (arr != null) {
                    int limit = Math.min(arr.length(), 8);
                    for (int i = 0; i < limit; i++) {
                        try {
                            String candidate = arr.getString(i);
                            if (candidate != null) {
                                String trimmed = candidate.trim();
                                if (trimmed.startsWith("https://") || trimmed.startsWith("http://")) {
                                    backupUrls.add(trimmed);
                                }
                            }
                        } catch (Throwable ignored) {}
                    }
                }
                if (!trackId.isEmpty() && !backupUrls.isEmpty()) {
                    Intent intent = new Intent(context, MusicPlaybackService.class);
                    intent.setAction(MusicPlaybackService.ACTION_UPDATE_CANDIDATES);
                    intent.putExtra(MusicPlaybackService.EXTRA_TRACK_ID, trackId);
                    intent.putStringArrayListExtra(MusicPlaybackService.EXTRA_BACKUP_URLS, backupUrls);
                    sendIfServiceActive(context, intent);
                }
            }
            call.resolve();
        } catch (Throwable e) {
            try {
                call.reject(e.getMessage() != null ? e.getMessage() : "Plugin error");
            } catch (Throwable ignored) {}
        }
    }

    @PluginMethod
    public void cancelPendingLoad(PluginCall call) {
        try {
            Context context = getContext();
            if (context != null) {
                Intent intent = new Intent(context, MusicPlaybackService.class);
                intent.setAction(MusicPlaybackService.ACTION_CANCEL_PENDING);
                long requestId = getLongArg(call, "requestId", getLongArg(call, "clientRequestId", 0L));
                intent.putExtra(MusicPlaybackService.EXTRA_REQUEST_ID, requestId);
                sendIfServiceActive(context, intent);
            }
            call.resolve();
        } catch (Throwable e) {
            try {
                call.reject(e.getMessage() != null ? e.getMessage() : "Plugin error");
            } catch (Throwable ignored) {}
        }
    }

    @PluginMethod
    public void pause(PluginCall call) {
        try {
            Context context = getContext();
            if (context != null) {
                Intent intent = new Intent(context, MusicPlaybackService.class);
                intent.setAction(MusicPlaybackService.ACTION_PAUSE);
                intent.putExtra(MusicPlaybackService.EXTRA_FROM_BRIDGE, true);
                sendIfServiceActive(context, intent);
            }
            call.resolve();
        } catch (Throwable e) {
            try {
                call.reject(e.getMessage() != null ? e.getMessage() : "Plugin error");
            } catch (Throwable ignored) {}
        }
    }

    @PluginMethod
    public void resume(PluginCall call) {
        try {
            Context context = getContext();
            if (context != null) {
                maybeRequestPostNotificationPermission(context);
                Intent intent = new Intent(context, MusicPlaybackService.class);
                intent.setAction(MusicPlaybackService.ACTION_PLAY);
                startServiceSafely(context, intent);
            }
            call.resolve();
        } catch (Throwable e) {
            try {
                call.reject(e.getMessage() != null ? e.getMessage() : "Plugin error");
            } catch (Throwable ignored) {}
        }
    }

    @PluginMethod
    public void seekTo(PluginCall call) {
        try {
            Context context = getContext();
            if (context != null) {
                Intent intent = new Intent(context, MusicPlaybackService.class);
                intent.setAction(MusicPlaybackService.ACTION_SEEK);
                intent.putExtra(MusicPlaybackService.EXTRA_POSITION_MS, getLongArg(call, "positionMs", 0L));
                intent.putExtra(MusicPlaybackService.EXTRA_FROM_BRIDGE, true);
                sendIfServiceActive(context, intent);
            }
            call.resolve();
        } catch (Throwable e) {
            try {
                call.reject(e.getMessage() != null ? e.getMessage() : "Plugin error");
            } catch (Throwable ignored) {}
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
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
    public void setVolume(PluginCall call) {
        try {
            Context context = getContext();
            if (context != null) {
                Float vol = call.getFloat("volume", 1.0f);
                Intent intent = new Intent(context, MusicPlaybackService.class);
                intent.setAction(MusicPlaybackService.ACTION_SET_VOLUME);
                intent.putExtra(MusicPlaybackService.EXTRA_VOLUME, vol != null ? vol : 1.0f);
                sendIfServiceActive(context, intent);
            }
            call.resolve();
        } catch (Throwable e) {
            try {
                call.reject(e.getMessage() != null ? e.getMessage() : "Plugin error");
            } catch (Throwable ignored) {}
        }
    }

    @PluginMethod
    public void setPlaybackSpeed(PluginCall call) {
        try {
            Context context = getContext();
            if (context != null) {
                Float speed = call.getFloat("speed", 1.0f);
                String audioMode = call.getString("audioMode", "");
                Intent intent = new Intent(context, MusicPlaybackService.class);
                intent.setAction(MusicPlaybackService.ACTION_SET_SPEED);
                intent.putExtra(MusicPlaybackService.EXTRA_SPEED, speed != null ? speed : 1.0f);
                if (audioMode != null && !audioMode.trim().isEmpty()) {
                    intent.putExtra(MusicPlaybackService.EXTRA_AUDIO_MODE, sanitizeText(audioMode, "original", 48));
                }
                sendIfServiceActive(context, intent);
            }
            call.resolve();
        } catch (Throwable e) {
            try {
                call.reject(e.getMessage() != null ? e.getMessage() : "Plugin error");
            } catch (Throwable ignored) {}
        }
    }

    @PluginMethod
    public void setLyricLine(PluginCall call) {
        try {
            Context context = getContext();
            if (context != null) {
                String lyric = sanitizeText(call.getString("lyric", ""), "", 200);
                String nextLyric = sanitizeText(call.getString("nextLyric", ""), "", 200);
                String lyricWord = sanitizeText(call.getString("lyricWord", ""), "", 200);
                Intent intent = new Intent(context, MusicPlaybackService.class);
                intent.setAction(MusicPlaybackService.ACTION_SET_LYRIC);
                intent.putExtra(MusicPlaybackService.EXTRA_LYRIC_LINE, lyric);
                intent.putExtra(MusicPlaybackService.EXTRA_NEXT_LYRIC_LINE, nextLyric);
                intent.putExtra(MusicPlaybackService.EXTRA_LYRIC_WORD, lyricWord);
                sendIfServiceActive(context, intent);
            }
            call.resolve();
        } catch (Throwable e) {
            try {
                call.reject(e.getMessage() != null ? e.getMessage() : "Plugin error");
            } catch (Throwable ignored) {}
        }
    }

    @PluginMethod
    public void setIslandOffsetY(PluginCall call) {
        try {
            Context ctx = getContext();
            if (ctx != null) {
                Double rawObj = call.getDouble("offsetDp", 0.0);
                int rawDp = rawObj != null ? (int) Math.round(rawObj) : 0;
                int clampedDp = Math.max(-12, Math.min(20, rawDp));
                SharedPreferences prefs = ctx.getSharedPreferences(
                    SoundwayBootReceiver.PREFS_NAME,
                    Context.MODE_PRIVATE
                );
                prefs.edit()
                    .putInt(SoundwayBootReceiver.KEY_ISLAND_FINE_OFFSET_DP, clampedDp)
                    .apply();
                Intent intent = new Intent(ctx, MusicPlaybackService.class);
                intent.setAction(MusicPlaybackService.ACTION_SET_ISLAND_OFFSET);
                intent.putExtra(MusicPlaybackService.EXTRA_ISLAND_OFFSET_DP, clampedDp);
                sendIfServiceActive(ctx, intent);
            }
            call.resolve();
        } catch (Throwable e) {
            try {
                call.reject(e.getMessage() != null ? e.getMessage() : "Plugin error");
            } catch (Throwable ignored) {}
        }
    }

    @PluginMethod
    public void setIslandBounds(PluginCall call) {
        try {
            Context ctx = getContext();
            if (ctx == null) {
                call.resolve();
                return;
            }
            Double wObj = call.getDouble("width", 176.0);
            Double hObj = call.getDouble("height", 34.0);
            Double topPxObj = call.getDouble("topPx", 0.0);
            Double widthPxObj = call.getDouble("widthPx", 0.0);
            Double heightPxObj = call.getDouble("heightPx", 0.0);
            int widthDp = Math.max(150, Math.min(210, wObj != null ? (int) Math.round(wObj) : 176));
            int heightDp = Math.max(28, Math.min(44, hObj != null ? (int) Math.round(hObj) : 34));
            int localTopPx = topPxObj != null ? Math.max(0, (int) Math.round(topPxObj)) : 0;
            int widthPx = widthPxObj != null ? Math.max(0, (int) Math.round(widthPxObj)) : 0;
            int heightPx = heightPxObj != null ? Math.max(0, (int) Math.round(heightPxObj)) : 0;

            Runnable dispatchBounds = () -> {
                try {
                    int webViewScreenTop = 0;
                    try {
                        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                        if (webView != null) {
                            int[] loc = new int[2];
                            webView.getLocationOnScreen(loc);
                            webViewScreenTop = Math.max(0, loc[1]);
                        }
                    } catch (Throwable ignored) {}

                    int screenTopPx = localTopPx > 0 ? webViewScreenTop + localTopPx : 0;
                    SharedPreferences prefs = ctx.getSharedPreferences(
                        SoundwayBootReceiver.PREFS_NAME,
                        Context.MODE_PRIVATE
                    );
                    prefs.edit()
                        .putInt("island_width_dp", widthDp)
                        .putInt("island_height_dp", heightDp)
                        .putInt(SoundwayBootReceiver.KEY_ISLAND_SYNCED_TOP_PX, screenTopPx)
                        .putInt(SoundwayBootReceiver.KEY_ISLAND_SYNCED_WIDTH_PX, widthPx)
                        .putInt(SoundwayBootReceiver.KEY_ISLAND_SYNCED_HEIGHT_PX, heightPx)
                        .apply();
                    Intent intent = new Intent(ctx, MusicPlaybackService.class);
                    intent.setAction(MusicPlaybackService.ACTION_SET_ISLAND_BOUNDS);
                    intent.putExtra(MusicPlaybackService.EXTRA_ISLAND_WIDTH_DP, widthDp);
                    intent.putExtra(MusicPlaybackService.EXTRA_ISLAND_HEIGHT_DP, heightDp);
                    intent.putExtra(MusicPlaybackService.EXTRA_ISLAND_TOP_PX, screenTopPx);
                    intent.putExtra(MusicPlaybackService.EXTRA_ISLAND_WIDTH_PX, widthPx);
                    intent.putExtra(MusicPlaybackService.EXTRA_ISLAND_HEIGHT_PX, heightPx);
                    sendIfServiceActive(ctx, intent);
                    call.resolve();
                } catch (Throwable e) {
                    try {
                        call.reject(e.getMessage() != null ? e.getMessage() : "Plugin error");
                    } catch (Throwable ignored) {}
                }
            };

            if (getActivity() != null) {
                getActivity().runOnUiThread(dispatchBounds);
            } else {
                dispatchBounds.run();
            }
        } catch (Throwable e) {
            try {
                call.reject(e.getMessage() != null ? e.getMessage() : "Plugin error");
            } catch (Throwable ignored) {}
        }
    }

    @PluginMethod
    public void getState(PluginCall call) {
        try {
            MusicPlaybackService.Snapshot snap = MusicPlaybackService.getSnapshot();
            JSObject res = buildSnapshotObject(snap);
            call.resolve(res);
        } catch (Throwable e) {
            try {
                call.reject(e.getMessage() != null ? e.getMessage() : "Plugin error");
            } catch (Throwable ignored) {}
        }
    }

    @PluginMethod
    public void getActiveTrackState(PluginCall call) {
        try {
            MusicPlaybackService.Snapshot snap = MusicPlaybackService.getSnapshot();
            JSObject res = buildSnapshotObject(snap);
            call.resolve(res);
        } catch (Throwable e) {
            try {
                call.reject(e.getMessage() != null ? e.getMessage() : "Plugin error");
            } catch (Throwable ignored) {}
        }
    }

    private static JSObject buildSnapshotObject(MusicPlaybackService.Snapshot snap) {
        JSObject res = new JSObject();
        res.put("sessionId", snap.sessionId);
        res.put("playSessionId", snap.sessionId);
        res.put("requestId", snap.requestId);
        res.put("clientRequestId", snap.requestId);
        res.put("nativeSeq", snap.nativeSeq);
        res.put("trackId", snap.trackId);
        res.put("state", snap.stateName);
        res.put("takeoverActive", snap.takeoverActive);
        res.put("isPlaying", snap.isPlaying);
        res.put("isPrepared", snap.isPrepared);
        res.put("isBuffering", snap.isBuffering);
        res.put("positionMs", snap.positionMs);
        res.put("durationMs", snap.durationMs);
        res.put("durationSec", snap.durationMs / 1000.0d);
        res.put("emittedAtMs", snap.emittedAtMs);
        res.put("emittedAtElapsedMs", snap.emittedAtMs);
        res.put("playbackRate", snap.playbackRate > 0.25f ? snap.playbackRate : 1.0f);
        res.put("audioMode", snap.audioMode != null && !snap.audioMode.isEmpty() ? snap.audioMode : "original");
        res.put("title", snap.title);
        res.put("artist", snap.artist);
        res.put("album", snap.album);
        res.put("artworkUrl", snap.artworkUrl);
        res.put("streamUrl", snap.streamUrl);
        res.put("lyricLine", snap.lyricLine);
        res.put("nextLyricLine", snap.nextLyricLine);
        res.put("lyricWord", snap.lyricWord);
        res.put("source", snap.source != null ? snap.source : "js_bridge");
        res.put("userExplicitlyPaused", snap.userExplicitlyPaused);
        try {
            if (snap.trackJson != null && !snap.trackJson.trim().isEmpty()) {
                res.put("track", new JSObject(snap.trackJson));
            }
        } catch (Throwable ignored) {}
        try {
            res.put("upNextQueue", new JSArray(snap.upNextQueueJson != null && !snap.upNextQueueJson.isEmpty() ? snap.upNextQueueJson : "[]"));
        } catch (Throwable ignored) {
            res.put("upNextQueue", new JSArray());
        }
        try {
            res.put("playHistoryStack", new JSArray(snap.playHistoryJson != null && !snap.playHistoryJson.isEmpty() ? snap.playHistoryJson : "[]"));
        } catch (Throwable ignored) {
            res.put("playHistoryStack", new JSArray());
        }
        return res;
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
    public void checkOverlayPermission(PluginCall call) {
        try {
            Context ctx = getActivity() != null ? getActivity() : getContext();
            boolean granted = DeviceIslandDetector.canDrawOverlay(ctx);
            JSObject ret = new JSObject();
            ret.put("granted", granted);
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
            checkOverlayPermission(call);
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
                JSObject ret = new JSObject();
                ret.put("granted", false);
                call.resolve(ret);
                return;
            }
            boolean alreadyGranted = DeviceIslandDetector.canDrawOverlay(ctx);
            if (!alreadyGranted) {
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
            JSObject ret = new JSObject();
            ret.put("granted", alreadyGranted);
            call.resolve(ret);
        } catch (Throwable e) {
            try {
                call.reject(e.getMessage() != null ? e.getMessage() : "Plugin error");
            } catch (Throwable ignored) {}
        }
    }

    @PluginMethod
    public void setCapsuleMode(PluginCall call) {
        try {
            Context ctx = getContext();
            if (ctx != null) {
                String mode = call.getString("mode", "auto");
                if (mode == null) mode = "auto";
                SharedPreferences prefs = ctx.getSharedPreferences(
                    SoundwayBootReceiver.PREFS_NAME,
                    Context.MODE_PRIVATE
                );
                prefs.edit()
                    .putString(SoundwayBootReceiver.KEY_CAPSULE_MODE, mode)
                    .putBoolean(SoundwayBootReceiver.KEY_ISLAND_ENABLED, !"notification_only".equals(mode))
                    .apply();
                Intent intent = new Intent(ctx, MusicPlaybackService.class);
                intent.setAction(MusicPlaybackService.ACTION_REFRESH_OVERLAY);
                sendIfServiceActive(ctx, intent);
            }
            call.resolve();
        } catch (Throwable e) {
            try {
                call.reject(e.getMessage() != null ? e.getMessage() : "Plugin error");
            } catch (Throwable ignored) {}
        }
    }

    @PluginMethod
    public void getDynamicIslandStatus(PluginCall call) {
        try {
            Context ctx = getActivity() != null ? getActivity() : getContext();
            MusicPlaybackService.NativeIslandInfo info = MusicPlaybackService.detectNativeSystemIsland(ctx);
            boolean canDrawOverlays = DeviceIslandDetector.canDrawOverlay(ctx);
            boolean userEnabled = false;
            boolean userExplicitlySet = false;
            boolean promptShown = false;
            if (ctx != null) {
                SharedPreferences uiPrefs = ctx.getSharedPreferences(
                    MusicPlaybackService.PREFS_SOUNDWAY_UI,
                    Context.MODE_PRIVATE
                );
                userEnabled = uiPrefs.getBoolean(MusicPlaybackService.KEY_DI_USER_ENABLED, false);
                userExplicitlySet = uiPrefs.getBoolean(MusicPlaybackService.KEY_DI_USER_EXPLICITLY_SET, false);
                promptShown = uiPrefs.getBoolean(MusicPlaybackService.KEY_DI_PROMPT_SHOWN, false);
            }
            boolean shouldPromptOverlay =
                !info.hasNativeIsland
                    && !canDrawOverlays
                    && !promptShown
                    && !userExplicitlySet;
            JSObject ret = new JSObject();
            ret.put("hasNativeSystemIsland", info.hasNativeIsland);
            ret.put("detectedSystemName", info.systemName);
            ret.put("canDrawOverlays", canDrawOverlays);
            ret.put("userEnabled", userEnabled);
            ret.put("userExplicitlySet", userExplicitlySet);
            ret.put("promptShown", promptShown);
            ret.put("shouldPromptOverlay", shouldPromptOverlay);
            call.resolve(ret);
        } catch (Exception e) {
            try {
                call.reject(e.getMessage() != null ? e.getMessage() : "Dynamic Island status error");
            } catch (Exception ignored) {}
        }
    }

    @PluginMethod
    public void setDynamicIslandEnabled(PluginCall call) {
        try {
            Context ctx = getContext() != null ? getContext() : getActivity();
            boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
            boolean canDrawOverlays = DeviceIslandDetector.canDrawOverlay(ctx);
            if (ctx != null) {
                SharedPreferences uiPrefs = ctx.getSharedPreferences(
                    MusicPlaybackService.PREFS_SOUNDWAY_UI,
                    Context.MODE_PRIVATE
                );
                uiPrefs.edit()
                    .putBoolean(MusicPlaybackService.KEY_DI_USER_ENABLED, enabled)
                    .putBoolean(MusicPlaybackService.KEY_DI_USER_EXPLICITLY_SET, true)
                    .apply();
                SharedPreferences bootPrefs = ctx.getSharedPreferences(
                    SoundwayBootReceiver.PREFS_NAME,
                    Context.MODE_PRIVATE
                );
                bootPrefs.edit()
                    .putBoolean(SoundwayBootReceiver.KEY_ISLAND_ENABLED, enabled)
                    .putString(SoundwayBootReceiver.KEY_CAPSULE_MODE, enabled ? "auto" : "notification_only")
                    .apply();
                Intent intent = new Intent(ctx, MusicPlaybackService.class);
                intent.setAction(MusicPlaybackService.ACTION_REFRESH_OVERLAY);
                sendIfServiceActive(ctx, intent);
            }
            JSObject ret = new JSObject();
            ret.put("enabled", enabled);
            ret.put("userExplicitlySet", true);
            ret.put("canDrawOverlays", canDrawOverlays);
            ret.put("needsPermission", enabled && !canDrawOverlays);
            call.resolve(ret);
        } catch (Exception e) {
            try {
                call.reject(e.getMessage() != null ? e.getMessage() : "Dynamic Island toggle error");
            } catch (Exception ignored) {}
        }
    }

    @PluginMethod
    public void markDynamicIslandPromptShown(PluginCall call) {
        try {
            Context ctx = getContext() != null ? getContext() : getActivity();
            if (ctx != null) {
                SharedPreferences uiPrefs = ctx.getSharedPreferences(
                    MusicPlaybackService.PREFS_SOUNDWAY_UI,
                    Context.MODE_PRIVATE
                );
                uiPrefs.edit()
                    .putBoolean(MusicPlaybackService.KEY_DI_PROMPT_SHOWN, true)
                    .apply();
            }
            JSObject ret = new JSObject();
            ret.put("ok", true);
            call.resolve(ret);
        } catch (Exception e) {
            try {
                call.reject(e.getMessage() != null ? e.getMessage() : "Prompt state error");
            } catch (Exception ignored) {}
        }
    }

    @PluginMethod
    public void openOverlayPermissionSettings(PluginCall call) {
        try {
            Context ctx = getActivity() != null ? getActivity() : getContext();
            if (ctx == null) {
                JSObject ret = new JSObject();
                ret.put("opened", false);
                ret.put("canDrawOverlays", false);
                call.resolve(ret);
                return;
            }
            SharedPreferences uiPrefs = ctx.getSharedPreferences(
                MusicPlaybackService.PREFS_SOUNDWAY_UI,
                Context.MODE_PRIVATE
            );
            uiPrefs.edit()
                .putBoolean(MusicPlaybackService.KEY_DI_PROMPT_SHOWN, true)
                .apply();
            boolean canDrawOverlays = DeviceIslandDetector.canDrawOverlay(ctx);
            if (!canDrawOverlays) {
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
                } catch (Exception ignored) {}
            }
            JSObject ret = new JSObject();
            ret.put("opened", true);
            ret.put("canDrawOverlays", canDrawOverlays);
            call.resolve(ret);
        } catch (Exception e) {
            try {
                call.reject(e.getMessage() != null ? e.getMessage() : "Overlay settings error");
            } catch (Exception ignored) {}
        }
    }

    @PluginMethod
    public void httpGetText(PluginCall call) {
        try {
            if (getActivity() == null
                    || getActivity().isFinishing()
                    || getActivity().isDestroyed()
                    || MusicPlaybackService.isServiceActivelyShuttingDown()) {
                call.reject("Foreground only");
                return;
            }
            final String urlStr = call.getString("url", "");
            if (urlStr == null || (!urlStr.startsWith("https://") && !urlStr.startsWith("http://"))) {
                call.reject("Invalid URL");
                return;
            }
            final JSObject customHeaders = call.getObject("headers");
            httpFetchExecutor.execute(() -> {
                HttpURLConnection conn = null;
                try {
                    if (getActivity() == null
                            || getActivity().isFinishing()
                            || getActivity().isDestroyed()
                            || MusicPlaybackService.isServiceActivelyShuttingDown()) {
                        call.reject("Foreground only");
                        return;
                    }
                    URL url = new URL(urlStr);
                    conn = (HttpURLConnection) url.openConnection();
                    conn.setRequestMethod("GET");
                    conn.setConnectTimeout(HTTP_GET_TEXT_TIMEOUT_MS);
                    conn.setReadTimeout(HTTP_GET_TEXT_TIMEOUT_MS);
                    conn.setInstanceFollowRedirects(true);
                    conn.setUseCaches(false);
                    conn.setRequestProperty("Accept", "application/json, text/plain, */*");
                    conn.setRequestProperty("Accept-Encoding", "gzip");
                    conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36");
                    if (customHeaders != null) {
                        Iterator<String> keys = customHeaders.keys();
                        while (keys.hasNext()) {
                            String key = keys.next();
                            if (key == null || key.trim().isEmpty()) continue;
                            String val = customHeaders.getString(key);
                            if (val != null) {
                                conn.setRequestProperty(key.trim(), val);
                            }
                        }
                    }

                    int status = conn.getResponseCode();
                    InputStream rawStream = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
                    StringBuilder sb = new StringBuilder();
                    if (rawStream != null) {
                        String contentEncoding = conn.getContentEncoding();
                        boolean isGzip = contentEncoding != null
                            && contentEncoding.toLowerCase(Locale.ROOT).contains("gzip");
                        try (InputStream stream = isGzip ? new GZIPInputStream(rawStream) : rawStream;
                             BufferedReader reader = new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8))) {
                            char[] buf = new char[4096];
                            int read;
                            int totalChars = 0;
                            while ((read = reader.read(buf)) != -1) {
                                totalChars += read;
                                if (totalChars > 1024 * 1024) {
                                    break;
                                }
                                sb.append(buf, 0, read);
                            }
                        }
                    }
                    String text = sb.toString();
                    JSObject res = new JSObject();
                    res.put("status", status);
                    res.put("text", text);
                    res.put("body", text);
                    call.resolve(res);
                } catch (Exception e) {
                    try {
                        call.reject(e.getMessage() != null ? e.getMessage() : "HTTP fetch failed");
                    } catch (Exception ignored) {}
                } finally {
                    if (conn != null) {
                        try {
                            conn.disconnect();
                        } catch (Exception ignored) {}
                    }
                }
            });
        } catch (Exception e) {
            try {
                call.reject(e.getMessage() != null ? e.getMessage() : "HTTP fetch failed");
            } catch (Exception ignored) {}
        }
    }

    @PluginMethod
    public void isMeteredNetwork(PluginCall call) {
        boolean metered = false;
        try {
            Context ctx = getContext() != null ? getContext() : getActivity();
            if (ctx != null) {
                ConnectivityManager cm = (ConnectivityManager) ctx.getApplicationContext()
                    .getSystemService(Context.CONNECTIVITY_SERVICE);
                if (cm != null) {
                    metered = cm.isActiveNetworkMetered();
                }
            }
        } catch (Throwable ignored) {
            metered = false;
        }
        try {
            JSObject ret = new JSObject();
            ret.put("metered", metered);
            call.resolve(ret);
        } catch (Throwable e) {
            try {
                call.reject(e.getMessage() != null ? e.getMessage() : "Plugin error");
            } catch (Throwable ignored) {}
        }
    }

    @PluginMethod
    public void isIgnoringBatteryOptimizations(PluginCall call) {
        boolean ignoring = true;
        try {
            Context ctx = getActivity() != null ? getActivity() : getContext();
            if (ctx != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                android.os.PowerManager pm = (android.os.PowerManager) ctx.getApplicationContext()
                    .getSystemService(Context.POWER_SERVICE);
                if (pm != null) {
                    ignoring = pm.isIgnoringBatteryOptimizations(ctx.getPackageName());
                }
            }
        } catch (Throwable ignored) {
            ignoring = false;
        }
        try {
            JSObject ret = new JSObject();
            ret.put("ignoring", ignoring);
            call.resolve(ret);
        } catch (Throwable e) {
            try {
                call.reject(e.getMessage() != null ? e.getMessage() : "Plugin error");
            } catch (Throwable ignored) {}
        }
    }

    @PluginMethod
    public void openBatteryOptimizationSettings(PluginCall call) {
        boolean opened = false;
        boolean ignoring = false;
        try {
            Context ctx = getActivity() != null ? getActivity() : getContext();
            if (ctx != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                android.os.PowerManager pm = (android.os.PowerManager) ctx.getApplicationContext()
                    .getSystemService(Context.POWER_SERVICE);
                if (pm != null) {
                    ignoring = pm.isIgnoringBatteryOptimizations(ctx.getPackageName());
                }
                if (!ignoring) {
                    Intent directIntent = new Intent(
                        Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                        Uri.parse("package:" + ctx.getPackageName())
                    );
                    try {
                        if (getActivity() != null) {
                            getActivity().startActivity(directIntent);
                        } else {
                            directIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                            ctx.startActivity(directIntent);
                        }
                        opened = true;
                    } catch (Throwable directErr) {
                        try {
                            Intent fallbackIntent = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                            if (getActivity() != null) {
                                getActivity().startActivity(fallbackIntent);
                            } else {
                                fallbackIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                                ctx.startActivity(fallbackIntent);
                            }
                            opened = true;
                        } catch (Throwable fallbackErr) {
                            opened = false;
                        }
                    }
                }
            } else {
                ignoring = true;
            }
        } catch (Throwable ignored) {
            opened = false;
        }
        try {
            JSObject ret = new JSObject();
            ret.put("opened", opened);
            ret.put("ignoring", ignoring);
            call.resolve(ret);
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

    private void cancelBindTimeout() {
        Runnable r = bindTimeoutRunnable;
        if (r != null) {
            mainHandler.removeCallbacks(r);
            bindTimeoutRunnable = null;
        }
    }

    private void bindServiceSilently(Context context) {
        if (serviceBound || bindingInProgress) return;
        try {
            Context appCtx = context.getApplicationContext();
            Intent bindIntent = new Intent(appCtx, MusicPlaybackService.class);
            bindStartedElapsedMs = SystemClock.elapsedRealtime();
            boolean ok = appCtx.bindService(bindIntent, serviceConnection, Context.BIND_AUTO_CREATE);
            if (ok) {
                bindingInProgress = true;
                Log.w("SoundwayAudio", "BIND_START mode=silent");
            }
        } catch (Throwable ignored) {
            bindingInProgress = false;
        }
    }

    private void unbindServiceSafely() {
        if (!serviceBound && !bindingInProgress) return;
        try {
            Context ctx = getContext();
            if (ctx != null) {
                ctx.getApplicationContext().unbindService(serviceConnection);
            }
        } catch (Throwable ignored) {}
        boundService = null;
        serviceBound = false;
        bindingInProgress = false;
    }

    private void emitBindTimeoutError(String trackId, long sessionId) {
        try {
            long elapsedMs = bindStartedElapsedMs > 0L
                ? Math.max(0L, SystemClock.elapsedRealtime() - bindStartedElapsedMs)
                : BIND_TIMEOUT_MS;
            Log.w("SoundwayAudio", "ERROR_CODE BIND_TIMEOUT track=" + trackId + " elapsedMs=" + elapsedMs);
            JSObject payload = new JSObject();
            payload.put("sessionId", sessionId);
            payload.put("playSessionId", sessionId);
            payload.put("trackId", trackId != null ? trackId : "");
            payload.put("state", "ERROR");
            payload.put("isPlaying", false);
            payload.put("isPrepared", false);
            payload.put("isBuffering", false);
            payload.put("positionMs", 0L);
            payload.put("durationMs", 0L);
            payload.put("durationSec", 0.0d);
            payload.put("emittedAtMs", SystemClock.elapsedRealtime());
            payload.put("emittedAtElapsedMs", SystemClock.elapsedRealtime());
            payload.put("error", "BIND_TIMEOUT");
            notifyListeners("playbackStateChanged", payload);
            notifyListeners("playbackState", payload);
        } catch (Throwable ignored) {}
    }

    private void dispatchPlayWithBind(Context context, Intent intent, String trackId, long sessionId) {
        pendingBindTrackId = trackId != null ? trackId : "";
        pendingBindSessionId = sessionId;
        if (serviceBound && boundService != null) {
            cancelBindTimeout();
            pendingBindCommand = null;
            startServiceSafely(context, intent);
            return;
        }
        final Context appCtx = context.getApplicationContext();
        pendingBindCommand = () -> startServiceSafely(appCtx, intent);
        if (!bindingInProgress) {
            try {
                Intent bindIntent = new Intent(appCtx, MusicPlaybackService.class);
                bindStartedElapsedMs = SystemClock.elapsedRealtime();
                boolean ok = appCtx.bindService(bindIntent, serviceConnection, Context.BIND_AUTO_CREATE);
                bindingInProgress = ok;
                Log.w("SoundwayAudio", "BIND_START track=" + pendingBindTrackId + " ok=" + ok);
                if (!ok) {
                    Runnable cmd = pendingBindCommand;
                    pendingBindCommand = null;
                    if (cmd != null) cmd.run();
                    return;
                }
            } catch (Throwable ignored) {
                bindingInProgress = false;
                Runnable cmd = pendingBindCommand;
                pendingBindCommand = null;
                if (cmd != null) cmd.run();
                return;
            }
        }
        cancelBindTimeout();
        final String timeoutTrack = pendingBindTrackId;
        final long timeoutSession = pendingBindSessionId;
        bindTimeoutRunnable = () -> {
            bindTimeoutRunnable = null;
            if (!serviceBound) {
                bindingInProgress = false;
                pendingBindCommand = null;
                emitBindTimeoutError(timeoutTrack, timeoutSession);
            }
        };
        mainHandler.postDelayed(bindTimeoutRunnable, BIND_TIMEOUT_MS);
    }

    private static void startServiceSafely(Context context, Intent intent) {
        try {
            ContextCompat.startForegroundService(context, intent);
        } catch (Throwable ignored) {
            try {
                context.startService(intent);
            } catch (Throwable ignored2) {}
        }
    }

    private static void sendIfServiceActive(Context context, Intent intent) {
        if (!MusicPlaybackService.isServiceRunningOrActive()) {
            return;
        }
        try {
            context.startService(intent);
        } catch (Throwable ignored) {}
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
