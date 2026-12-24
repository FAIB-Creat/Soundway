package com.sounway.app;

import android.animation.Animator;
import android.animation.AnimatorListenerAdapter;
import android.animation.ValueAnimator;
import android.app.AppOpsManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.app.usage.UsageEvents;
import android.app.usage.UsageStats;
import android.app.usage.UsageStatsManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.ColorFilter;
import android.graphics.Outline;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PixelFormat;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.media.PlaybackParams;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.net.Uri;
import android.net.wifi.WifiManager;
import android.os.Binder;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.Process;
import android.os.SystemClock;
import android.provider.Settings;
import android.support.v4.media.MediaMetadataCompat;
import android.support.v4.media.session.MediaSessionCompat;
import android.support.v4.media.session.PlaybackStateCompat;
import android.text.SpannableString;
import android.text.Spanned;
import android.text.TextUtils;
import android.text.style.ForegroundColorSpan;
import android.util.Log;
import android.util.LruCache;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewOutlineProvider;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.view.WindowMetrics;
import android.view.animation.AccelerateDecelerateInterpolator;
import android.view.animation.Interpolator;
import android.view.animation.PathInterpolator;
import android.widget.FrameLayout;
import android.widget.ImageButton;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;
import androidx.interpolator.view.animation.FastOutSlowInInterpolator;
import androidx.media.session.MediaButtonReceiver;
import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ThreadFactory;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicReference;
import org.json.JSONArray;
import org.json.JSONObject;

public class MusicPlaybackService extends Service {

    public static final String CHANNEL_ID = "soundway_playback_channel";
    public static final int NOTIFICATION_ID = 4631;

    public static final String ACTION_SYNC = "com.sounway.app.action.SYNC";
    public static final String ACTION_UPDATE_METADATA = "com.sounway.app.action.UPDATE_METADATA";
    public static final String ACTION_RESTORE = "com.sounway.app.action.RESTORE";
    public static final String ACTION_PLAY_NATIVE = "com.sounway.app.action.PLAY_NATIVE";
    public static final String ACTION_PLAY = "com.sounway.app.action.PLAY";
    public static final String ACTION_PAUSE = "com.sounway.app.action.PAUSE";
    public static final String ACTION_TOGGLE_PLAY_PAUSE = "com.sounway.app.action.TOGGLE_PLAY_PAUSE";
    public static final String ACTION_NEXT = "com.sounway.app.action.NEXT";
    public static final String ACTION_PREV = "com.sounway.app.action.PREV";
    public static final String ACTION_SEEK = "com.sounway.app.action.SEEK";
    public static final String ACTION_SET_VOLUME = "com.sounway.app.action.SET_VOLUME";
    public static final String ACTION_SET_SPEED = "com.sounway.app.action.SET_SPEED";
    public static final String ACTION_SET_LYRIC = "com.sounway.app.action.SET_LYRIC";
    public static final String ACTION_SET_ISLAND_OFFSET = "com.sounway.app.action.SET_ISLAND_OFFSET";
    public static final String ACTION_SET_ISLAND_BOUNDS = "com.sounway.app.action.SET_ISLAND_BOUNDS";
    public static final String ACTION_APP_FOREGROUND = "com.sounway.app.action.APP_FOREGROUND";
    public static final String ACTION_APP_FOREGROUNDED = "com.sounway.app.action.APP_FOREGROUNDED";
    public static final String ACTION_APP_BACKGROUNDED = "com.sounway.app.action.APP_BACKGROUNDED";
    public static final String ACTION_REFRESH_OVERLAY = "com.sounway.app.action.REFRESH_OVERLAY";
    public static final String ACTION_SET_NEXT_TRACK = "com.sounway.app.action.SET_NEXT_TRACK";
    public static final String ACTION_SET_UP_NEXT_QUEUE = "com.sounway.app.action.SET_UP_NEXT_QUEUE";
    public static final String ACTION_SET_HISTORY_STACK = "com.sounway.app.action.SET_HISTORY_STACK";
    public static final String ACTION_CANCEL_PENDING = "com.sounway.app.action.CANCEL_PENDING";
    public static final String ACTION_UPDATE_CANDIDATES = "com.sounway.app.action.UPDATE_CANDIDATES";
    public static final String ACTION_STOP = "com.sounway.app.action.STOP";

    public static final String EXTRA_TRACK_ID = "trackId";
    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_ARTIST = "artist";
    public static final String EXTRA_ALBUM = "album";
    public static final String EXTRA_ARTWORK_URL = "artworkUrl";
    public static final String EXTRA_STREAM_URL = "streamUrl";
    public static final String EXTRA_BACKUP_URLS = "backupUrls";
    public static final String EXTRA_HEADERS = "streamHeaders";
    public static final String EXTRA_USER_AGENT = "userAgent";
    public static final String EXTRA_IS_PLAYING = "isPlaying";
    public static final String EXTRA_POSITION_MS = "positionMs";
    public static final String EXTRA_DURATION_MS = "durationMs";
    public static final String EXTRA_SPEED = "playbackSpeed";
    public static final String EXTRA_AUDIO_MODE = "audioMode";
    public static final String EXTRA_VOLUME = "volume";
    public static final String EXTRA_LYRIC_LINE = "lyricLine";
    public static final String EXTRA_NEXT_LYRIC_LINE = "nextLyricLine";
    public static final String EXTRA_LYRIC_WORD = "lyricWord";
    public static final String EXTRA_DEVICE_LABEL = "deviceLabel";
    public static final String EXTRA_ENGINE_MODE = "engineMode";
    public static final String EXTRA_SESSION_ID = "playSessionId";
    public static final String EXTRA_NATIVE_SESSION_ID = "sessionId";
    public static final String EXTRA_ISLAND_OFFSET_DP = "islandOffsetDp";
    public static final String EXTRA_ISLAND_WIDTH_DP = "islandWidthDp";
    public static final String EXTRA_ISLAND_HEIGHT_DP = "islandHeightDp";
    public static final String EXTRA_ISLAND_TOP_PX = "islandTopPx";
    public static final String EXTRA_ISLAND_WIDTH_PX = "islandWidthPx";
    public static final String EXTRA_ISLAND_HEIGHT_PX = "islandHeightPx";
    public static final String EXTRA_APP_FOREGROUND = "appForeground";
    public static final String EXTRA_NEXT_TRACK_ID = "nextTrackId";
    public static final String EXTRA_NEXT_TITLE = "nextTitle";
    public static final String EXTRA_NEXT_ARTIST = "nextArtist";
    public static final String EXTRA_NEXT_ALBUM = "nextAlbum";
    public static final String EXTRA_NEXT_ARTWORK_URL = "nextArtworkUrl";
    public static final String EXTRA_NEXT_STREAM_URL = "nextStreamUrl";
    public static final String EXTRA_NEXT_DURATION_MS = "nextDurationMs";
    public static final String EXTRA_NEXT_HEADERS = "nextHeaders";
    public static final String EXTRA_UP_NEXT_QUEUE = "upNextQueue";
    public static final String EXTRA_PLAY_HISTORY = "playHistoryStack";
    public static final String EXTRA_PLAYED_KEYS = "playedKeys";
    public static final String EXTRA_SOURCE = "source";
    public static final String EXTRA_FROM_BRIDGE = "fromBridge";
    public static final String EXTRA_IS_PREVIOUS = "isPrevious";
    public static final String EXTRA_LANGUAGE_BUCKET = "languageBucket";
    public static final String EXTRA_SUB_REGION = "subRegion";
    public static final String EXTRA_SUB_GENRE = "subGenre";
    public static final String EXTRA_FORMAT_MODE = "formatMode";
    public static final String EXTRA_NEXT_LANGUAGE_BUCKET = "nextLanguageBucket";
    public static final String EXTRA_NEXT_SUB_REGION = "nextSubRegion";
    public static final String EXTRA_NEXT_SUB_GENRE = "nextSubGenre";
    public static final String EXTRA_NEXT_FORMAT_MODE = "nextFormatMode";
    public static final String EXTRA_REQUEST_ID = "requestId";
    public static final String EXTRA_MOOD = "mood";
    public static final String EXTRA_ENERGY_LEVEL = "energyLevel";
    public static final String EXTRA_SMART_SCORE = "smartScore";
    public static final String EXTRA_TAP_RESOLVE_MS = "tapResolveMs";
    public static final String EXTRA_TAP_CACHE_HIT = "tapCacheHit";
    public static final String EXTRA_TAP_PROVIDER = "tapProvider";
    public static final String EXTRA_TAP_BRIDGE_MS = "tapBridgeMs";

    private static final int DEFAULT_ISLAND_OFFSET_DP = 0;
    private static final int MIN_ISLAND_OFFSET_DP = -12;
    private static final int MAX_ISLAND_OFFSET_DP = 20;
    private static final int DEFAULT_ISLAND_WIDTH_DP = 176;
    private static final int DEFAULT_ISLAND_HEIGHT_DP = 34;
    private static final String KEY_ISLAND_WIDTH_DP = "island_width_dp";
    private static final String KEY_ISLAND_HEIGHT_DP = "island_height_dp";

    public static final String PREFS_SOUNDWAY_UI = "soundway_prefs";
    public static final String KEY_DI_PROMPT_SHOWN = "dynamic_island_prompt_shown";
    public static final String KEY_DI_USER_ENABLED = "dynamic_island_user_enabled";
    public static final String KEY_DI_USER_EXPLICITLY_SET = "dynamic_island_user_explicitly_set";

    public static final class NativeIslandInfo {
        public final boolean hasNativeIsland;
        public final String systemName;

        public NativeIslandInfo(boolean hasNativeIsland, String systemName) {
            this.hasNativeIsland = hasNativeIsland;
            this.systemName = systemName != null ? systemName : "";
        }
    }

    private static volatile NativeIslandInfo cachedNativeIslandInfo;

    public static NativeIslandInfo detectNativeSystemIsland(@Nullable Context context) {
        NativeIslandInfo cached = cachedNativeIslandInfo;
        if (cached != null) {
            return cached;
        }
        NativeIslandInfo detected = computeNativeSystemIsland(context);
        cachedNativeIslandInfo = detected;
        return detected;
    }

    private static NativeIslandInfo computeNativeSystemIsland(@Nullable Context context) {
        try {
            if (Build.VERSION.SDK_INT >= 36) {
                return new NativeIslandInfo(true, "Live Updates Android");
            }
            String manufacturer = Build.MANUFACTURER != null ? Build.MANUFACTURER.toLowerCase(Locale.ROOT) : "";
            String brand = Build.BRAND != null ? Build.BRAND.toLowerCase(Locale.ROOT) : "";

            if (manufacturer.contains("xiaomi") || brand.contains("xiaomi") || brand.contains("redmi") || brand.contains("poco")) {
                String osName = readSystemProperty("ro.mi.os.version.name");
                int osCode = parseLeadingInt(readSystemProperty("ro.mi.os.version.code"));
                int islandSetting = readSystemIntSetting(context, "miui_island_enable", 0);
                int hyperIslandSetting = readSystemIntSetting(context, "hyper_island_enable", 0);
                if (osCode >= 1
                        || osName.toUpperCase(Locale.ROOT).startsWith("OS")
                        || islandSetting == 1
                        || hyperIslandSetting == 1) {
                    return new NativeIslandInfo(true, "HyperOS Island");
                }
            }

            if (manufacturer.contains("oppo")
                    || manufacturer.contains("oneplus")
                    || manufacturer.contains("realme")
                    || brand.contains("oppo")
                    || brand.contains("oneplus")
                    || brand.contains("realme")) {
                int oplusVer = parseLeadingInt(readSystemProperty("ro.build.version.oplusrom"));
                int oppoVer = parseLeadingInt(readSystemProperty("ro.build.version.opporom"));
                int fluidCloud = readSystemIntSetting(context, "oplus_fluid_cloud", 0);
                int miniCapsule = readSystemIntSetting(context, "mini_capsule_switch", 0);
                int fluidSwitch = readSystemIntSetting(context, "fluid_cloud_switch", 0);
                if (oplusVer >= 14 || oppoVer >= 14 || fluidCloud == 1 || miniCapsule == 1 || fluidSwitch == 1) {
                    return new NativeIslandInfo(true, "Fluid Cloud / Mini Capsule");
                }
            }

            if (manufacturer.contains("vivo") || brand.contains("vivo") || brand.contains("iqoo")) {
                String osVer = readSystemProperty("ro.vivo.os.version");
                String prodVer = readSystemProperty("ro.vivo.product.version");
                int osNum = parseLeadingInt(osVer);
                int prodNum = parseLeadingInt(prodVer);
                int originSetting = readSystemIntSetting(context, "origin_island_enable", 0);
                String combined = (osVer + " " + prodVer).toLowerCase(Locale.ROOT);
                boolean isOriginOs4Plus = combined.contains("origin") && (osNum >= 4 || prodNum >= 4);
                boolean isFuntouch15Plus = Build.VERSION.SDK_INT >= 35 && (osNum >= 15 || prodNum >= 15);
                if (originSetting == 1 || isOriginOs4Plus || isFuntouch15Plus) {
                    return new NativeIslandInfo(true, "Origin / Atomic Island");
                }
            }

            if (manufacturer.contains("honor") || brand.contains("honor")) {
                int magicVer = parseLeadingInt(readSystemProperty("ro.build.version.magic"));
                if (magicVer >= 8) {
                    return new NativeIslandInfo(true, "Magic Capsule");
                }
            }

            if (manufacturer.contains("huawei") || brand.contains("huawei")) {
                int harmonyVer = parseLeadingInt(readSystemProperty("hw_sc.build.platform.version"));
                if (harmonyVer >= 4) {
                    return new NativeIslandInfo(true, "Live View");
                }
            }

            if (manufacturer.contains("samsung")) {
                int oneUiVer = parseLeadingInt(readSystemProperty("ro.build.version.oneui"));
                if (oneUiVer >= 70000 || Build.VERSION.SDK_INT >= 35) {
                    return new NativeIslandInfo(true, "One UI Now Bar");
                }
            }

            if (manufacturer.contains("infinix")
                    || manufacturer.contains("tecno")
                    || manufacturer.contains("itel")
                    || manufacturer.contains("transsion")
                    || brand.contains("infinix")
                    || brand.contains("tecno")
                    || brand.contains("itel")) {
                if (readSystemIntSetting(context, "dynamic_bar", 0) == 1
                        || readSystemIntSetting(context, "dynamic_port", 0) == 1
                        || readSystemIntSetting(context, "tran_dynamic_bar", 0) == 1
                        || readSystemIntSetting(context, "dynamic_bar_switch", 0) == 1
                        || readSystemIntSetting(context, "dynamic_port_switch", 0) == 1) {
                    return new NativeIslandInfo(true, "Dynamic Bar");
                }
            }
        } catch (Exception ignored) {
        }
        return new NativeIslandInfo(false, "");
    }

    private static String readSystemProperty(String key) {
        try {
            Class<?> spClass = Class.forName("android.os.SystemProperties");
            Object result = spClass.getMethod("get", String.class, String.class).invoke(null, key, "");
            return result != null ? String.valueOf(result).trim() : "";
        } catch (Exception e) {
            return "";
        }
    }

    private static int readSystemIntSetting(@Nullable Context context, String key, int fallback) {
        if (context == null) return fallback;
        try {
            return Settings.Global.getInt(context.getContentResolver(), key);
        } catch (Exception ignored) {
        }
        try {
            return Settings.System.getInt(context.getContentResolver(), key);
        } catch (Exception ignored) {
        }
        try {
            return Settings.Secure.getInt(context.getContentResolver(), key);
        } catch (Exception ignored) {
        }
        return fallback;
    }

    private static int parseLeadingInt(@Nullable String raw) {
        if (raw == null || raw.isEmpty()) return 0;
        try {
            StringBuilder digits = new StringBuilder();
            boolean started = false;
            for (int i = 0; i < raw.length(); i++) {
                char ch = raw.charAt(i);
                if (ch >= '0' && ch <= '9') {
                    digits.append(ch);
                    started = true;
                } else if (started) {
                    break;
                }
            }
            if (digits.length() == 0) return 0;
            return Integer.parseInt(digits.toString());
        } catch (Exception e) {
            return 0;
        }
    }

    public static boolean isServiceActivelyShuttingDown() {
        MusicPlaybackService svc = activeInstance;
        return svc != null && svc.isShuttingDown;
    }

    public interface ActionListener {
        void onMediaAction(String action, long seekPositionMs);
    }

    public interface StateListener {
        void onPlaybackStateChanged(
            long sessionId,
            long requestId,
            long nativeSeq,
            String trackId,
            String stateName,
            boolean isPlaying,
            boolean isPrepared,
            boolean isBuffering,
            long positionMs,
            long durationMs,
            long emittedAtMs,
            float playbackRate,
            String audioMode,
            String streamUrl,
            @Nullable String errorMessage
        );
    }

    public interface TrackChangedListener {
        void onTrackChanged(
            long sessionId,
            long requestId,
            long nativeSeq,
            String trackId,
            String title,
            String artist,
            String album,
            String artworkUrl,
            long positionMs,
            long durationMs,
            boolean isPlaying,
            boolean isPrepared,
            boolean isBuffering,
            long emittedAtMs,
            float playbackRate,
            String audioMode,
            String streamUrl,
            String source,
            boolean userExplicitlyPaused,
            String trackJson,
            String upNextQueueJson,
            String playHistoryJson
        );
    }

    public interface QueueRefillRequestListener {
        void onQueueRefillRequested(
            long sessionId,
            String reason,
            int remainingCount,
            String activeTrackId
        );
    }

    public interface SeekCompletedListener {
        void onSeekCompleted(
            long sessionId,
            long requestId,
            long nativeSeq,
            String trackId,
            long positionMs,
            long durationMs,
            boolean isPlaying,
            boolean isPrepared,
            boolean isBuffering,
            long emittedAtMs,
            float playbackRate,
            String audioMode,
            String streamUrl
        );
    }

    public interface TrackAdvancedListener {
        void onTrackAdvanced(
            long sessionId,
            String trackId,
            String title,
            String artist,
            String album,
            String artworkUrl,
            long durationMs,
            String streamUrl,
            long positionMs,
            boolean isPlaying,
            boolean isPrevious
        );
    }

    public interface FreshStreamRequestListener {
        void onFreshStreamRequested(
            long sessionId,
            String trackId,
            String title,
            String artist,
            String streamUrl,
            long resumePositionMs,
            String reason
        );
    }

    public interface ScreenStateListener {
        void onScreenStateChanged(boolean isScreenOn);
    }

    public static final class Snapshot {
        public final String stateName;
        public final boolean takeoverActive;
        public final boolean isPlaying;
        public final boolean isPrepared;
        public final boolean isBuffering;
        public final long positionMs;
        public final long durationMs;
        public final long emittedAtMs;
        public final float playbackRate;
        public final String audioMode;
        public final long sessionId;
        public final long requestId;
        public final long nativeSeq;
        public final String trackId;
        public final String title;
        public final String artist;
        public final String album;
        public final String artworkUrl;
        public final String streamUrl;
        public final String lyricLine;
        public final String nextLyricLine;
        public final String lyricWord;
        public final String source;
        public final boolean userExplicitlyPaused;
        public final String trackJson;
        public final String upNextQueueJson;
        public final String playHistoryJson;

        public Snapshot(
            String stateName,
            boolean takeoverActive,
            boolean isPlaying,
            boolean isPrepared,
            boolean isBuffering,
            long positionMs,
            long durationMs,
            long emittedAtMs,
            float playbackRate,
            String audioMode,
            long sessionId,
            long requestId,
            long nativeSeq,
            String trackId,
            String title,
            String artist,
            String album,
            String artworkUrl,
            String streamUrl,
            String lyricLine,
            String nextLyricLine,
            String lyricWord,
            String source,
            boolean userExplicitlyPaused,
            String trackJson,
            String upNextQueueJson,
            String playHistoryJson
        ) {
            this.stateName = stateName;
            this.takeoverActive = takeoverActive;
            this.isPlaying = isPlaying;
            this.isPrepared = isPrepared;
            this.isBuffering = isBuffering;
            this.positionMs = positionMs;
            this.durationMs = durationMs;
            this.emittedAtMs = emittedAtMs;
            this.playbackRate = playbackRate;
            this.audioMode = audioMode;
            this.sessionId = sessionId;
            this.requestId = requestId;
            this.nativeSeq = nativeSeq;
            this.trackId = trackId;
            this.title = title;
            this.artist = artist;
            this.album = album;
            this.artworkUrl = artworkUrl;
            this.streamUrl = streamUrl;
            this.lyricLine = lyricLine;
            this.nextLyricLine = nextLyricLine;
            this.lyricWord = lyricWord;
            this.source = source;
            this.userExplicitlyPaused = userExplicitlyPaused;
            this.trackJson = trackJson;
            this.upNextQueueJson = upNextQueueJson;
            this.playHistoryJson = playHistoryJson;
        }
    }

    private static final CopyOnWriteArrayList<ActionListener> actionListeners = new CopyOnWriteArrayList<>();
    private static volatile StateListener stateListener;
    private static volatile TrackChangedListener trackChangedListener;
    private static volatile QueueRefillRequestListener queueRefillRequestListener;
    private static volatile SeekCompletedListener seekCompletedListener;
    private static volatile TrackAdvancedListener trackAdvancedListener;
    private static volatile FreshStreamRequestListener freshStreamRequestListener;
    private static volatile ScreenStateListener screenStateListener;
    private static volatile MusicPlaybackService activeInstance;

    public static void addActionListener(@Nullable ActionListener listener) {
        if (listener != null && !actionListeners.contains(listener)) {
            actionListeners.add(listener);
        }
    }

    public static void removeActionListener(@Nullable ActionListener listener) {
        if (listener != null) {
            actionListeners.remove(listener);
        }
    }

    public static void setActionListener(@Nullable ActionListener listener) {
        actionListeners.clear();
        if (listener != null) {
            actionListeners.add(listener);
        }
    }

    private static boolean hasActiveActionListeners() {
        return !actionListeners.isEmpty();
    }

    private static void dispatchMediaAction(String action, long seekPositionMs) {
        for (ActionListener listener : actionListeners) {
            try {
                listener.onMediaAction(action, seekPositionMs);
            } catch (Throwable ignored) {}
        }
    }

    public static void setStateListener(@Nullable StateListener listener) {
        stateListener = listener;
    }

    public static void setTrackChangedListener(@Nullable TrackChangedListener listener) {
        trackChangedListener = listener;
    }

    public static void setQueueRefillRequestListener(@Nullable QueueRefillRequestListener listener) {
        queueRefillRequestListener = listener;
    }

    public static void setSeekCompletedListener(@Nullable SeekCompletedListener listener) {
        seekCompletedListener = listener;
    }

    public static void setTrackAdvancedListener(@Nullable TrackAdvancedListener listener) {
        trackAdvancedListener = listener;
    }

    public static void setFreshStreamRequestListener(@Nullable FreshStreamRequestListener listener) {
        freshStreamRequestListener = listener;
    }

    public static void setScreenStateListener(@Nullable ScreenStateListener listener) {
        screenStateListener = listener;
    }

    public static boolean isServiceRunningOrActive() {
        MusicPlaybackService svc = activeInstance;
        return svc != null && svc.hasActivePlaybackSession();
    }

    private boolean hasActivePlaybackSession() {
        return foregroundStarted
            || takeoverActive
            || isPlaying
            || playbackWanted
            || waitingForNetwork
            || isTransitioning
            || (!userExplicitlyPaused && activeTrack != null)
            || !"Soundway".equals(currentTitle);
    }

    public static Snapshot getSnapshot() {
        MusicPlaybackService svc = activeInstance;
        if (svc == null) {
            return new Snapshot("IDLE", false, false, false, false, 0L, 0L, SystemClock.elapsedRealtime(), 1.0f, "original", 0L, 0L, 0L, "", "", "", "", "", "", "", "", "", "js_bridge", false, "", "[]", "[]");
        }
        return svc.buildSnapshot();
    }

    private MediaSessionCompat mediaSession;
    private NotificationManager notificationManager;
    private AudioManager audioManager;
    private AudioFocusRequest audioFocusRequest;
    private PowerManager.WakeLock wakeLock;
    private WifiManager.WifiLock wifiLock;
    private WindowManager windowManager;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final ExecutorService artworkExecutor = Executors.newFixedThreadPool(2, new ThreadFactory() {
        private int count = 0;
        @Override
        public Thread newThread(Runnable r) {
            Thread t = new Thread(r, "Soundway-Artwork-" + (++count));
            t.setDaemon(true);
            t.setPriority(Thread.MIN_PRIORITY + 1);
            return t;
        }
    });
    private final ExecutorService playbackExecutor = Executors.newSingleThreadExecutor(new ThreadFactory() {
        @Override
        public Thread newThread(Runnable r) {
            Thread t = new Thread(r, "Soundway-Playback");
            t.setDaemon(true);
            return t;
        }
    });
    private final ExecutorService audioProxyExecutor = Executors.newCachedThreadPool(new ThreadFactory() {
        private int count = 0;
        @Override
        public Thread newThread(Runnable r) {
            Thread t = new Thread(r, "Soundway-AudioProxy-" + (++count));
            t.setDaemon(true);
            return t;
        }
    });
    private final ExecutorService socketKillerExecutor = Executors.newSingleThreadExecutor(new ThreadFactory() {
        @Override
        public Thread newThread(Runnable r) {
            Thread t = new Thread(r, "Soundway-SocketKiller");
            t.setDaemon(true);
            t.setPriority(Thread.MIN_PRIORITY + 2);
            return t;
        }
    });
    private final ExecutorService releaseExecutor = Executors.newFixedThreadPool(2, new ThreadFactory() {
        private final AtomicInteger idx = new AtomicInteger(0);
        @Override
        public Thread newThread(final Runnable r) {
            Thread t = new Thread(() -> {
                try {
                    Process.setThreadPriority(Process.THREAD_PRIORITY_BACKGROUND);
                } catch (Throwable ignored) {}
                r.run();
            }, "Soundway-Release-" + idx.incrementAndGet());
            t.setDaemon(true);
            t.setPriority(Thread.MIN_PRIORITY + 1);
            return t;
        }
    });

    private static final int MAX_LIVE_MEDIA_PLAYERS = 4;
    private static final long MEDIA_PLAYER_SLOT_WAIT_MS = 400L;
    private static final long NATIVE_SKIP_BURST_WINDOW_MS = 280L;
    private static final long NATIVE_SKIP_COALESCE_DELAY_MS = 200L;
    private final AtomicInteger liveMediaPlayerCount = new AtomicInteger(0);
    private final Object mediaPlayerSlotLock = new Object();

    private static final String AUDIO_CACHE_DIR = "audio_cache";
    private static final String ART_CACHE_DIR = "art_cache";
    private static final long AUDIO_CACHE_MAX_BYTES = 150L * 1024L * 1024L;
    private static final long AUDIO_CACHE_MAX_FILE_BYTES = 25L * 1024L * 1024L;
    private static final long AUDIO_CACHE_MIN_COMPLETE_BYTES = 150L * 1024L;
    private static final long ART_CACHE_MAX_BYTES = 20L * 1024L * 1024L;
    private static final int HTTP_CONNECT_TIMEOUT_MS = 4500;
    private static final int HTTP_READ_TIMEOUT_MS = 8000;

    private volatile boolean isShuttingDown = false;
    private final Set<HttpURLConnection> activeHttpConnections =
        Collections.newSetFromMap(new ConcurrentHashMap<HttpURLConnection, Boolean>());
    private final Set<Socket> activeProxyClientSockets =
        Collections.newSetFromMap(new ConcurrentHashMap<Socket, Boolean>());
    @Nullable
    private volatile HttpURLConnection activePrepareConn;
    @Nullable
    private volatile Socket activeProxySocket;
    @Nullable
    private volatile ServerSocket activeProxyServerSocket;
    private final Object audioCacheWriteLock = new Object();
    private final Object artCacheWriteLock = new Object();

    private static final long PREPARE_TIMEOUT_MS = 12000L;
    private static final long PREPARE_TIMEOUT_FIRST_CANDIDATE_MS = 8500L;
    private static final long PREPARE_TIMEOUT_FINAL_CANDIDATE_MS = 13000L;
    private static final long ADVANCE_TIMEOUT_MS = 3500L;
    private static final long STALL_RECOVERY_TIMEOUT_MS = 7500L;
    private static final long EMPTY_QUEUE_HOLD_TIMEOUT_MS = 12000L;
    private static final long WAKE_LOCK_TIMEOUT_MS = 60L * 60L * 1000L;
    private static final int MAX_CONSECUTIVE_ERROR_SKIPS = 3;
    private static final long USER_TOGGLE_LOCK_MS = 800L;
    private static final long OUTGOING_FADE_MS = 140L;
    private static final long INCOMING_RAMP_MS = 320L;
    private static final float INCOMING_RAMP_START_FACTOR = 0.15f;

    private static final class PendingPlayCommand {
        final String streamUrl;
        final long startPositionMs;
        final long expectedSessionId;
        final String trackGuard;
        final boolean bypassCacheAndProxy;
        final long currentGen;
        final long seq;
        final long clientRequestId;
        final String titleSnapshot;
        final String artistSnapshot;
        final String userAgentSnapshot;
        final Map<String, String> headersSnapshot;
        final int candidateIdxSnapshot;
        final boolean cleanHeadersOnly;

        PendingPlayCommand(
            String streamUrl,
            long startPositionMs,
            long expectedSessionId,
            String trackGuard,
            boolean bypassCacheAndProxy,
            long currentGen,
            long seq,
            long clientRequestId,
            String titleSnapshot,
            String artistSnapshot,
            String userAgentSnapshot,
            Map<String, String> headersSnapshot,
            int candidateIdxSnapshot,
            boolean cleanHeadersOnly
        ) {
            this.streamUrl = streamUrl;
            this.startPositionMs = startPositionMs;
            this.expectedSessionId = expectedSessionId;
            this.trackGuard = trackGuard;
            this.bypassCacheAndProxy = bypassCacheAndProxy;
            this.currentGen = currentGen;
            this.seq = seq;
            this.clientRequestId = clientRequestId;
            this.titleSnapshot = titleSnapshot;
            this.artistSnapshot = artistSnapshot;
            this.userAgentSnapshot = userAgentSnapshot;
            this.headersSnapshot = headersSnapshot;
            this.candidateIdxSnapshot = candidateIdxSnapshot;
            this.cleanHeadersOnly = cleanHeadersOnly;
        }
    }

    private final AtomicReference<PendingPlayCommand> pendingPlaySlot = new AtomicReference<>(null);
    private final AtomicBoolean pendingPlayDraining = new AtomicBoolean(false);
    private final AtomicLong pendingPlayDrainerEpoch = new AtomicLong(0L);
    private final AtomicBoolean activeDrainerBlockedInPrepare = new AtomicBoolean(false);
    private final IBinder nativeBinder = new NativeBinder();

    public final class NativeBinder extends Binder {
        public MusicPlaybackService getService() {
            return MusicPlaybackService.this;
        }
    }
    private final AtomicLong nativeEventSeq = new AtomicLong(0L);
    private volatile long activeClientRequestId = 0L;
    private volatile boolean retriedCleanHeadersForActiveUrl = false;
    private volatile long lastNativeSkipTapElapsedMs = 0L;
    private final AtomicReference<QueuedTrackMeta> pendingNativeSkipTarget = new AtomicReference<>(null);
    private volatile boolean pendingNativeSkipIsPrevious = false;
    @Nullable
    private Runnable nativeSkipDebounceRunnable;

    private final AtomicLong nativePlayGeneration = new AtomicLong(0L);
    private final Object playerLock = new Object();
    private MediaPlayer nativePlayer;
    private volatile boolean nativePlayerPrepared = false;
    private MediaPlayer nextPrePreparedPlayer;
    private volatile boolean nextPrePreparedReady = false;
    private volatile boolean nextPrePreparedPreparing = false;
    private volatile String nextPrePreparedTrackId = "";
    private volatile String nextPrePreparedStreamUrl = "";
    private volatile String nextPrePreparedCanonicalKey = "";
    private volatile long nextPrePreparedDurationMs = 0L;
    private volatile long nextPrePreparedGen = 0L;
    private final AtomicLong prePrepareToken = new AtomicLong(0L);

    private enum PlaybackState {
        IDLE,
        LOADING,
        BUFFERING,
        PLAYING,
        PAUSED,
        ERROR
    }

    private volatile PlaybackState playbackState = PlaybackState.IDLE;
    private volatile boolean isBuffering = false;
    private volatile boolean isTransitioning = false;
    private final AtomicLong resettingDepth = new AtomicLong(0L);
    private volatile boolean pendingAutoAdvanceOnRefill = false;
    private volatile String activeActionSource = "js_bridge";
    private volatile boolean takeoverActive = false;
    private volatile long nativePlayerSeq = 0L;
    private volatile long activeNativeSessionId = 0L;
    private volatile boolean nativeAdvanceConfirmed = false;
    private volatile long playbackBaselinePosMs = 0L;
    private volatile long lastTickPosMs = -1L;
    private volatile long lastObservedAudioPosMs = -1L;
    private volatile long playbackStartedAtElapsed = 0L;
    private volatile boolean isDucked = false;
    private volatile long volumeRampToken = 0L;
    private volatile long lastNativeUserToggleElapsed = 0L;
    private volatile boolean userExplicitlyPaused = false;
    private volatile boolean waitingForNetwork = false;
    private volatile long lastKnownPositionMs = 0L;

    private static String extractAudioHost(@Nullable String url) {
        if (url == null || url.isEmpty()) return "none";
        try {
            String host = Uri.parse(url).getHost();
            return host != null && !host.isEmpty() ? host : "unknown";
        } catch (Throwable ignored) {
            return "unknown";
        }
    }

    private static String guessAudioMimeHint(@Nullable String url) {
        if (url == null || url.isEmpty()) return "unknown";
        String lower = url.toLowerCase(Locale.ROOT);
        if (lower.contains(".m4a") || lower.contains("mime=audio/mp4") || lower.contains("mime=audio%2fmp4") || lower.contains("itag=140") || lower.contains("itag=139") || lower.contains("saavncdn.com")) {
            return "audio/mp4";
        }
        if (lower.contains(".mp3") || lower.contains("audio/mpeg")) return "audio/mpeg";
        if (lower.contains(".webm") || lower.contains("mime=audio/webm") || lower.contains("itag=251") || lower.contains("itag=250") || lower.contains("itag=249")) {
            return "audio/webm";
        }
        if (lower.contains("itag=18") || lower.contains(".mp4")) return "video/mp4";
        if (lower.contains(".m3u8")) return "application/x-mpegURL";
        return "audio/unknown";
    }

    private void logAudioDiag(String tag, String trackId, @Nullable String url, String extra) {
        try {
            int sessionId = 0;
            MediaPlayer mp = nativePlayer;
            if (mp != null && nativePlayerPrepared && resettingDepth.get() == 0L) {
                try {
                    sessionId = mp.getAudioSessionId();
                } catch (Throwable ignored) {}
            }
            Log.w(
                "SoundwayAudio",
                tag
                    + " track=" + (trackId != null ? trackId : "")
                    + " host=" + extractAudioHost(url)
                    + " mime=" + guessAudioMimeHint(url)
                    + " state=" + playbackState.name()
                    + " sid=" + sessionId
                    + " posMs=" + Math.max(0L, lastKnownPositionMs)
                    + (extra != null && !extra.isEmpty() ? " " + extra : "")
            );
        } catch (Throwable ignored) {}
    }

    private float computeAudibleVolume() {
        if (isDucked) return 0.25f;
        return 1.0f;
    }
    private volatile long pendingSeekMs = 0L;
    private volatile String pendingSeekTrackId = "";
    private volatile long lastPrevTapElapsedMs = 0L;
    private volatile long lastNativeSeekTargetMs = -1L;
    private volatile long lastNativeSeekAtElapsed = 0L;
    private volatile int consecutiveErrorSkips = 0;
    private volatile long stalledDurationMs = 0L;
    private volatile long lastTickElapsedMs = 0L;
    private volatile int activeTrackStallRetries = 0;
    private volatile long prepareStartedElapsedMs = 0L;
    private volatile long activeTapResolveMs = 0L;
    private volatile boolean activeTapCacheHit = false;
    private volatile String activeTapProvider = "";
    private volatile long activeTapBridgeMs = 0L;
    private volatile boolean transientFocusPaused = false;
    @Nullable
    private MediaPlayer warmIdlePlayer;
    private final AtomicBoolean warmIdleAllocating = new AtomicBoolean(false);
    @Nullable
    private ConnectivityManager connectivityManager;
    @Nullable
    private ConnectivityManager.NetworkCallback networkCallback;
    @Nullable
    private volatile Network lastActiveNetwork;
    @Nullable
    private ValueAnimator volumeRampAnimator;
    @Nullable
    private Runnable prepareTimeoutRunnable;
    @Nullable
    private Runnable advanceTimeoutRunnable;
    @Nullable
    private Runnable startVerifyRunnable;
    @Nullable
    private Runnable emptyQueueHoldTimeoutRunnable;

    private static final class TrackPayload {
        final String trackId;
        final String title;
        final String artist;
        final String album;
        final String artworkUrl;
        final String streamUrl;
        final List<String> backupUrls;
        final long durationMs;
        final Map<String, String> headers;
        final String userAgent;
        final String languageBucket;
        final String subRegion;
        final String subGenre;
        final String formatMode;

        TrackPayload(
            String trackId,
            String title,
            String artist,
            String album,
            String artworkUrl,
            String streamUrl,
            @Nullable List<String> backupUrls,
            long durationMs,
            @Nullable Map<String, String> headers,
            @Nullable String userAgent
        ) {
            this(
                trackId,
                title,
                artist,
                album,
                artworkUrl,
                streamUrl,
                backupUrls,
                durationMs,
                headers,
                userAgent,
                "",
                "",
                "",
                ""
            );
        }

        TrackPayload(
            String trackId,
            String title,
            String artist,
            String album,
            String artworkUrl,
            String streamUrl,
            @Nullable List<String> backupUrls,
            long durationMs,
            @Nullable Map<String, String> headers,
            @Nullable String userAgent,
            @Nullable String languageBucket,
            @Nullable String subRegion,
            @Nullable String subGenre,
            @Nullable String formatMode
        ) {
            this.trackId = trackId;
            this.title = title;
            this.artist = artist;
            this.album = album;
            this.artworkUrl = artworkUrl;
            this.streamUrl = streamUrl;
            this.backupUrls = backupUrls != null ? new ArrayList<>(backupUrls) : new ArrayList<>();
            this.durationMs = durationMs;
            this.headers = headers != null ? new HashMap<>(headers) : new HashMap<>();
            this.userAgent = userAgent != null ? userAgent : "";
            this.languageBucket = languageBucket != null ? languageBucket : "";
            this.subRegion = subRegion != null ? subRegion : "";
            this.subGenre = subGenre != null ? subGenre : "";
            this.formatMode = formatMode != null ? formatMode : "";
        }
    }

    @Nullable
    private volatile TrackPayload activeTrack;

    private static final class QueuedTrackMeta {
        final String trackId;
        final String title;
        final String artist;
        final String album;
        final String artworkUrl;
        final String streamUrl;
        final long durationMs;
        final Map<String, String> headers;
        final List<String> backupUrls;
        final String userAgent;
        final String languageBucket;
        final String subRegion;
        final String subGenre;
        final String formatMode;
        final String mood;
        final int energyLevel;
        final double smartScore;
        final String era;
        final double bucketConfidence;

        QueuedTrackMeta(
            String trackId,
            String title,
            String artist,
            String album,
            String artworkUrl,
            String streamUrl,
            long durationMs,
            @Nullable Map<String, String> headers
        ) {
            this(trackId, title, artist, album, artworkUrl, streamUrl, durationMs, headers, null, "", "", "", "", "", "", 0, 0d, "", 0d);
        }

        QueuedTrackMeta(
            String trackId,
            String title,
            String artist,
            String album,
            String artworkUrl,
            String streamUrl,
            long durationMs,
            @Nullable Map<String, String> headers,
            @Nullable List<String> backupUrls,
            @Nullable String userAgent
        ) {
            this(trackId, title, artist, album, artworkUrl, streamUrl, durationMs, headers, backupUrls, userAgent, "", "", "", "", "", 0, 0d, "", 0d);
        }

        QueuedTrackMeta(
            String trackId,
            String title,
            String artist,
            String album,
            String artworkUrl,
            String streamUrl,
            long durationMs,
            @Nullable Map<String, String> headers,
            @Nullable List<String> backupUrls,
            @Nullable String userAgent,
            @Nullable String languageBucket,
            @Nullable String subRegion,
            @Nullable String subGenre,
            @Nullable String formatMode
        ) {
            this(trackId, title, artist, album, artworkUrl, streamUrl, durationMs, headers, backupUrls, userAgent, languageBucket, subRegion, subGenre, formatMode, "", 0, 0d, "", 0d);
        }

        QueuedTrackMeta(
            String trackId,
            String title,
            String artist,
            String album,
            String artworkUrl,
            String streamUrl,
            long durationMs,
            @Nullable Map<String, String> headers,
            @Nullable List<String> backupUrls,
            @Nullable String userAgent,
            @Nullable String languageBucket,
            @Nullable String subRegion,
            @Nullable String subGenre,
            @Nullable String formatMode,
            @Nullable String mood,
            int energyLevel,
            double smartScore
        ) {
            this(trackId, title, artist, album, artworkUrl, streamUrl, durationMs, headers, backupUrls, userAgent, languageBucket, subRegion, subGenre, formatMode, mood, energyLevel, smartScore, "", 0d);
        }

        QueuedTrackMeta(
            String trackId,
            String title,
            String artist,
            String album,
            String artworkUrl,
            String streamUrl,
            long durationMs,
            @Nullable Map<String, String> headers,
            @Nullable List<String> backupUrls,
            @Nullable String userAgent,
            @Nullable String languageBucket,
            @Nullable String subRegion,
            @Nullable String subGenre,
            @Nullable String formatMode,
            @Nullable String mood,
            int energyLevel,
            double smartScore,
            @Nullable String era,
            double bucketConfidence
        ) {
            this.trackId = trackId;
            this.title = title;
            this.artist = artist;
            this.album = album;
            this.artworkUrl = artworkUrl;
            this.streamUrl = streamUrl;
            this.durationMs = durationMs;
            this.headers = headers != null ? new HashMap<>(headers) : new HashMap<>();
            this.backupUrls = backupUrls != null ? new ArrayList<>(backupUrls) : new ArrayList<>();
            this.userAgent = userAgent != null ? userAgent : "";
            this.languageBucket = languageBucket != null ? languageBucket : "";
            this.subRegion = subRegion != null ? subRegion : "";
            this.subGenre = subGenre != null ? subGenre : "";
            this.formatMode = formatMode != null ? formatMode : "";
            this.mood = mood != null ? mood : "";
            this.energyLevel = energyLevel;
            this.smartScore = smartScore;
            this.era = era != null ? era : "";
            this.bucketConfidence = bucketConfidence;
        }
    }

    private volatile String activeTrackId = "";
    private String currentTitle = "Soundway";
    private String currentArtist = "Pemutar Musik";
    private String currentAlbum = "Soundway";
    private String currentArtworkUrl = "";
    private String currentStreamUrl = "";
    private final List<String> streamCandidates = new ArrayList<>();
    private final Map<String, String> currentStreamHeaders = new HashMap<>();
    private String currentStreamUserAgent = "";
    private String currentLanguageBucket = "";
    private String currentSubRegion = "";
    private String currentSubGenre = "";
    private String currentFormatMode = "";
    private int currentCandidateIndex = 0;

    private String currentLyricLine = "";
    private String nextLyricLine = "";
    private String currentLyricWord = "";
    private String currentDeviceLabel = "Speaker Perangkat";
    private volatile String currentEngineMode = "native";
    private volatile long activePlaySessionId = 0L;
    private int islandOffsetDp = DEFAULT_ISLAND_OFFSET_DP;
    private int islandWidthDp = DEFAULT_ISLAND_WIDTH_DP;
    private int islandHeightDp = DEFAULT_ISLAND_HEIGHT_DP;
    private int islandSyncedTopPx = 0;
    private int islandSyncedWidthPx = 0;
    private int islandSyncedHeightPx = 0;
    private volatile boolean isPlaying = false;
    private volatile boolean isLoading = false;
    private volatile boolean playbackWanted = false;
    private volatile boolean appInForeground = true;
    private volatile boolean isScreenOff = false;
    private volatile boolean isPowerSaveMode = false;
    private volatile int lastBufferedPercent = 0;
    private static final Interpolator ISLAND_EASE_INTERPOLATOR = new PathInterpolator(0.22f, 1f, 0.36f, 1f);
    @Nullable
    private BroadcastReceiver screenStateReceiver;
    private long lastPositionMs = 0L;
    private long lastPositionSyncedAtElapsed = 0L;
    private long currentDurationMs = 0L;
    private float currentSpeed = 1.0f;
    private volatile String currentAudioMode = "original";
    private float currentVolume = 1.0f;

    private String nextTrackId = "";
    private String nextTitle = "";
    private String nextArtist = "";
    private String nextAlbum = "Soundway";
    private String nextArtworkUrl = "";
    private String nextStreamUrl = "";
    private long nextDurationMs = 0L;
    private String nextLanguageBucket = "";
    private String nextSubRegion = "";
    private String nextSubGenre = "";
    private String nextFormatMode = "";
    private final Map<String, String> nextStreamHeaders = new HashMap<>();
    private final List<QueuedTrackMeta> upNextQueue = new ArrayList<>();
    private final List<QueuedTrackMeta> prevTrackHistory = new ArrayList<>();
    private static final int MAX_HISTORY_ITEMS = 50;
    private static final int MAX_RECENT_POOL = 30;
    private final List<QueuedTrackMeta> nativeRecentPool = new ArrayList<>();
    private final List<String> recentNativeArtistKeys = new ArrayList<>();
    private static final int MAX_RECENT_ARTIST_KEYS = 12;
    private static final int MAX_NATIVE_PLAYED_KEYS = 200;
    private final LinkedHashSet<String> nativePlayedCanonicalKeys = new LinkedHashSet<>();
    private final LinkedHashMap<String, Long> nativePlayedOrder = new LinkedHashMap<>();
    private long nativePlaySeqCounter = 0L;
    private static final Set<String> NATIVE_GENERIC_SINGLE_TITLES = new HashSet<>(Arrays.asList(
        "cinta", "stay", "love", "home", "baby", "rindu", "kamu", "aku",
        "dia", "maaf", "hujan", "senja", "malam", "pagi", "janji", "luka",
        "sepi", "pergi", "pulang", "alone", "hello", "sorry", "smile",
        "dream", "dreams", "money", "power", "angel", "ghost", "light",
        "night", "today", "never", "forever", "always", "again", "crazy",
        "happy", "hurt", "pain", "tears", "time", "wait", "waiting", "run",
        "fire", "rain", "star", "stars", "eyes", "heart", "soul", "mind",
        "life", "you", "me", "us", "we", "one", "two", "yes", "no"
    ));

    private static final int ARTWORK_CACHE_MAX_KB = 4 * 1024;
    private final LruCache<String, Bitmap> artworkCache = new LruCache<String, Bitmap>(ARTWORK_CACHE_MAX_KB) {
        @Override
        protected int sizeOf(String key, Bitmap value) {
            if (value == null || value.isRecycled()) return 0;
            return Math.max(1, value.getAllocationByteCount() / 1024);
        }
    };

    private String loadedArtworkUrl = "";
    private Bitmap cachedArtworkBitmap = null;
    private Bitmap defaultLauncherBitmap = null;
    private boolean foregroundStarted = false;

    // Unified single-window hardware-layer Dynamic Island container hosting compact pill & expanded card
    private FrameLayout islandRootContainer;
    private WindowManager.LayoutParams islandRootLp;
    private boolean overlayAttached = false;
    private boolean isIslandExpanded = false;

    // Compact pill child views
    private LinearLayout overlayPillView;
    private ImageView overlayArtView;
    @Nullable
    private IslandRingProgressView overlayProgressRing;
    private TextView overlayLineView;
    private BarEqualizerView overlayEqView;

    // Expanded card child views
    private LinearLayout expandedCardView;
    private ImageView expandedArtView;
    private TextView expandedTitleView;
    private TextView expandedArtistView;
    private BarEqualizerView expandedEqView;
    @Nullable
    private IslandLinearProgressView expandedProgressView;
    private TextView expandedDeviceView;
    private ImageButton expandedPlayBtn;
    private ImageButton expandedNextBtn;
    private TextView expandedCurrentLyricView;
    private TextView expandedNextLyricView;
    @Nullable
    private GradientDrawable expandedCardBg;
    @Nullable
    private ValueAnimator islandAnim;
    private boolean isCollapsingIsland = false;
    private boolean expandedAttached = false;

    private static final long ISLAND_AUTO_COLLAPSE_IDLE_MS = 4000L;
    private final Handler autoCollapseHandler = new Handler(Looper.getMainLooper());
    private final Runnable autoCollapseRunnable = new Runnable() {
        @Override
        public void run() {
            try {
                if (isIslandExpanded && !isCollapsingIsland) {
                    collapseOutsideAppOverlay();
                }
            } catch (Throwable ignored) {}
        }
    };

    private static final long GAME_WATCHDOG_INTERVAL_MS = 6000L;
    private boolean gameWatchdogRunning = false;
    private boolean overlayHiddenForGame = false;
    private long lastForegroundPkgPollMs = 0L;
    private String cachedForegroundPkg = "";
    private final Map<String, Boolean> packageIsGameCache = new HashMap<>();

    private final Runnable gameWatchdogRunnable = new Runnable() {
        @Override
        public void run() {
            try {
                if (appInForeground || isScreenOff || !isPlaying || "Soundway".equals(currentTitle)) {
                    gameWatchdogRunning = false;
                    return;
                }
                updateOutsideAppOverlay();
                if (gameWatchdogRunning) {
                    mainHandler.postDelayed(this, GAME_WATCHDOG_INTERVAL_MS);
                }
            } catch (Throwable ignored) {
                gameWatchdogRunning = false;
            }
        }
    };

    private final Runnable positionTicker = new Runnable() {
        @Override
        public void run() {
            try {
                if (isShuttingDown
                        || !takeoverActive
                        || !playbackWanted
                        || userExplicitlyPaused
                        || waitingForNetwork) {
                    return;
                }
                final long tickGen = nativePlayGeneration.get();
                final long tickSessionId = activeNativeSessionId;
                final String tickTrackId = activeTrackId;
                final long nowElapsed = SystemClock.elapsedRealtime();
                final long elapsedDelta = lastTickElapsedMs > 0L
                    ? Math.max(0L, Math.min(2000L, nowElapsed - lastTickElapsedMs))
                    : 0L;
                lastTickElapsedMs = nowElapsed;

                boolean mpPlaying = false;
                boolean mpPresent = false;
                boolean mpPrepared = false;
                long safePosMs = 0L;
                long dur = currentDurationMs;
                synchronized (playerLock) {
                    if (!takeoverActive
                            || !playbackWanted
                            || userExplicitlyPaused
                            || waitingForNetwork
                            || tickGen != nativePlayGeneration.get()
                            || tickSessionId != activeNativeSessionId
                            || !TextUtils.equals(tickTrackId, activeTrackId)) {
                        return;
                    }
                    mpPresent = nativePlayer != null;
                    mpPrepared = nativePlayerPrepared;
                    if (mpPresent && resettingDepth.get() == 0L) {
                        try {
                            mpPlaying = nativePlayer.isPlaying();
                        } catch (Throwable ignored) {}
                        if (mpPrepared) {
                            try {
                                safePosMs = Math.max(0L, nativePlayer.getCurrentPosition());
                            } catch (Throwable ignored) {
                                safePosMs = Math.max(0L, lastPositionMs);
                            }
                            try {
                                long mpDur = Math.max(0L, nativePlayer.getDuration());
                                if (mpDur > 10_000L && !(currentDurationMs > 90_000L && mpDur < 45_000L)) {
                                    dur = mpDur;
                                }
                            } catch (Throwable ignored) {}
                        }
                    }
                }

                if (!mpPresent || !mpPrepared) {
                    mainHandler.postDelayed(this, isScreenOff ? 1000L : 120L);
                    return;
                }

                boolean rawPosAdvanced = safePosMs > lastTickPosMs + 25L;
                boolean stuckPlayingBuffer = mpPlaying
                    && (isLoading || isBuffering || playbackState == PlaybackState.BUFFERING || playbackState == PlaybackState.LOADING)
                    && (playbackStartedAtElapsed > 0L && (nowElapsed - playbackStartedAtElapsed) >= 400L);
                if (mpPlaying && (rawPosAdvanced || stuckPlayingBuffer || !isBuffering)) {
                    if (stuckPlayingBuffer) {
                        isLoading = false;
                        isBuffering = false;
                        isTransitioning = false;
                        isPlaying = true;
                        playbackState = PlaybackState.PLAYING;
                        if (!isScreenOff) {
                            emitStateToBridge("PLAYING", null);
                        }
                        updateMediaSessionAndNotification();
                        updateOutsideAppOverlay();
                    }
                    if (dur > 0L) currentDurationMs = dur;

                    long pos = safePosMs;
                    long seekGuard = lastNativeSeekTargetMs;
                    boolean holdingSeekGuard = false;
                    if (seekGuard >= 0L) {
                        if ((nowElapsed - lastNativeSeekAtElapsed) < 800L) {
                            if (Math.abs(pos - seekGuard) <= 2500L) {
                                lastNativeSeekTargetMs = -1L;
                            } else {
                                pos = seekGuard;
                                holdingSeekGuard = true;
                            }
                        } else {
                            lastNativeSeekTargetMs = -1L;
                        }
                    }

                    boolean posAdvanced = !holdingSeekGuard && (pos > lastTickPosMs + 25L);
                    if (holdingSeekGuard) {
                        stalledDurationMs = 0L;
                    } else if (posAdvanced) {
                        lastTickPosMs = pos;
                        if (pos > lastObservedAudioPosMs) {
                            lastObservedAudioPosMs = pos;
                        }
                        stalledDurationMs = 0L;
                        activeTrackStallRetries = 0;
                        nativePlayerPrepared = true;
                        playbackState = PlaybackState.PLAYING;
                        isLoading = false;
                        isBuffering = false;
                        isTransitioning = false;
                        isPlaying = true;
                        lastPositionMs = pos;
                        lastKnownPositionMs = Math.max(lastKnownPositionMs, pos);
                        lastPositionSyncedAtElapsed = nowElapsed;
                        if (pos > playbackBaselinePosMs + 500L) {
                            consecutiveErrorSkips = 0;
                        }
                    } else {
                        stalledDurationMs += elapsedDelta;
                    }

                    long effectiveDurationMs = resolveEffectiveDurationMs();
                    if (effectiveDurationMs > 0L && posAdvanced && !isScreenOff && !overlayHiddenForGame) {
                        updateDynamicIslandProgressViews();
                    }

                    if (!nativeAdvanceConfirmed
                            && (pos > playbackBaselinePosMs + 200L || (posAdvanced && pos > 200L))
                            && (currentDurationMs <= 0L || currentDurationMs >= 60_000L)) {
                        nativeAdvanceConfirmed = true;
                        if (pos > playbackBaselinePosMs + 500L) {
                            consecutiveErrorSkips = 0;
                        }
                        cancelAdvanceTimeout();
                        acquireLocks();
                        updateMediaSessionAndNotification();
                        updateOutsideAppOverlay();
                    }
                    if (playbackWanted && !userExplicitlyPaused) {
                        if (wakeLock != null && !wakeLock.isHeld()) {
                            acquireLocks();
                        } else if (isScreenOff && wifiLock != null && isWifiNetworkActive() && !wifiLock.isHeld()) {
                            acquireLocks();
                        }
                    }
                    if (posAdvanced) {
                        if (isScreenOff) {
                            if (playbackWanted && !userExplicitlyPaused) {
                                acquireLocks();
                            }
                            if (mediaSession != null) {
                                try {
                                    PlaybackStateCompat.Builder sb = new PlaybackStateCompat.Builder()
                                        .setActions(
                                            PlaybackStateCompat.ACTION_PLAY
                                                | PlaybackStateCompat.ACTION_PAUSE
                                                | PlaybackStateCompat.ACTION_PLAY_PAUSE
                                                | PlaybackStateCompat.ACTION_SKIP_TO_NEXT
                                                | PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS
                                                | PlaybackStateCompat.ACTION_SEEK_TO
                                                | PlaybackStateCompat.ACTION_STOP
                                        )
                                        .setState(
                                            PlaybackStateCompat.STATE_PLAYING,
                                            pos,
                                            currentSpeed > 0f ? currentSpeed : 1.0f,
                                            nowElapsed
                                        );
                                    mediaSession.setPlaybackState(sb.build());
                                } catch (Throwable ignored) {}
                            }
                        } else {
                            emitStateToBridge("PLAYING", null);
                        }
                    }
                    if (lastBufferedPercent >= 85 && !nextPrePreparedReady && !nextPrePreparedPreparing) {
                        maybePrePrepareNextTrack();
                    }
                } else {
                    stalledDurationMs += elapsedDelta;
                }

                long stallLimitMs = isScreenOff ? 18000L : STALL_RECOVERY_TIMEOUT_MS;
                if (stalledDurationMs >= stallLimitMs) {
                    stalledDurationMs = 0L;
                    playbackState = PlaybackState.BUFFERING;
                    isBuffering = true;
                    logAudioDiag("STALL_RECOVERY", activeTrackId, currentStreamUrl, "stalled=true");
                    emitStateToBridge("BUFFERING", null);
                    handleMidSongStallRecovery();
                    return;
                }
                mainHandler.postDelayed(this, isScreenOff ? 1000L : 120L);
            } catch (Throwable ignored) {}
        }
    };

    private final AudioManager.OnAudioFocusChangeListener audioFocusChangeListener = focusChange -> {
        try {
            logAudioDiag("FOCUS_CHANGE", activeTrackId, currentStreamUrl, "focus=" + focusChange);
            if (!takeoverActive || userExplicitlyPaused) {
                return;
            }
            if (focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK) {
                try {
                    isDucked = true;
                    cancelVolumeRamp();
                    float duckVol = 0.2f;
                    synchronized (playerLock) {
                        if (nativePlayer != null) {
                            nativePlayer.setVolume(duckVol, duckVol);
                        }
                    }
                } catch (Exception ignored) {}
            } else if (focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
                try {
                    cancelVolumeRamp();
                    boolean wasActive = isPlaying || playbackWanted;
                    if (wasActive) {
                        transientFocusPaused = true;
                    }
                    synchronized (playerLock) {
                        if (nativePlayer != null && nativePlayerPrepared && nativePlayer.isPlaying()) {
                            lastPositionMs = safeGetNativePosition();
                            lastKnownPositionMs = Math.max(lastKnownPositionMs, lastPositionMs);
                            lastPositionSyncedAtElapsed = SystemClock.elapsedRealtime();
                            nativePlayer.pause();
                        }
                    }
                    if (wasActive) {
                        playbackState = PlaybackState.PAUSED;
                        isPlaying = false;
                        isLoading = false;
                        isBuffering = false;
                        stopPositionTicker();
                        updateMediaSessionAndNotification();
                        updateOutsideAppOverlay();
                        emitStateToBridge("PAUSED", null);
                    }
                } catch (Exception ignored) {}
            } else if (focusChange == AudioManager.AUDIOFOCUS_LOSS) {
                transientFocusPaused = false;
                pauseNativeTakeoverPlayback();
            } else if (focusChange == AudioManager.AUDIOFOCUS_GAIN) {
                try {
                    isDucked = false;
                    boolean shouldResumeTransient = transientFocusPaused;
                    transientFocusPaused = false;
                    cancelVolumeRamp();
                    float targetVol = computeAudibleVolume();
                    currentVolume = targetVol;
                    boolean restarted = false;
                    synchronized (playerLock) {
                        if (nativePlayer != null && nativePlayerPrepared) {
                            nativePlayer.setVolume(targetVol, targetVol);
                            if (!isTransitioning && (shouldResumeTransient || playbackWanted) && !nativePlayer.isPlaying()) {
                                nativePlayer.start();
                                playbackStartedAtElapsed = SystemClock.elapsedRealtime();
                                restarted = true;
                            }
                        }
                    }
                    if (restarted) {
                        playbackWanted = true;
                        playbackState = PlaybackState.PLAYING;
                        isPlaying = true;
                        isLoading = false;
                        isBuffering = false;
                        acquireLocks();
                        startPositionTicker();
                        updateMediaSessionAndNotification();
                        updateOutsideAppOverlay();
                        emitStateToBridge("PLAYING", null);
                    }
                } catch (Exception ignored) {}
            }
        } catch (Throwable ignored) {}
    };

    @Override
    public void onCreate() {
        super.onCreate();
        isShuttingDown = false;
        activeInstance = this;
        try {
            notificationManager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        } catch (Throwable ignored) {}
        try {
            audioManager = (AudioManager) getApplicationContext().getSystemService(Context.AUDIO_SERVICE);
        } catch (Throwable ignored) {}
        try {
            windowManager = (WindowManager) getSystemService(Context.WINDOW_SERVICE);
        } catch (Throwable ignored) {}
        createNotificationChannel();
        try {
            defaultLauncherBitmap = BitmapFactory.decodeResource(getResources(), R.mipmap.ic_launcher);
        } catch (Throwable ignored) {
            defaultLauncherBitmap = null;
        }
        cachedArtworkBitmap = defaultLauncherBitmap;
        try {
            SharedPreferences prefs = getSharedPreferences(
                SoundwayBootReceiver.PREFS_NAME,
                Context.MODE_PRIVATE
            );
            islandOffsetDp = clampIslandOffsetDp(
                prefs.getInt(SoundwayBootReceiver.KEY_ISLAND_FINE_OFFSET_DP, DEFAULT_ISLAND_OFFSET_DP)
            );
            islandWidthDp = clampIslandWidthDp(prefs.getInt(KEY_ISLAND_WIDTH_DP, DEFAULT_ISLAND_WIDTH_DP));
            islandHeightDp = clampIslandHeightDp(prefs.getInt(KEY_ISLAND_HEIGHT_DP, DEFAULT_ISLAND_HEIGHT_DP));
            islandSyncedTopPx = Math.max(0, prefs.getInt(SoundwayBootReceiver.KEY_ISLAND_SYNCED_TOP_PX, 0));
            islandSyncedWidthPx = Math.max(0, prefs.getInt(SoundwayBootReceiver.KEY_ISLAND_SYNCED_WIDTH_PX, 0));
            islandSyncedHeightPx = Math.max(0, prefs.getInt(SoundwayBootReceiver.KEY_ISLAND_SYNCED_HEIGHT_PX, 0));
        } catch (Throwable ignored) {}
        initPowerLocks();
        initMediaSession();
        registerScreenStateReceiver();
        registerNetworkCallbackSafely();
        ensureWarmIdlePlayerAsync();
        preconnectPrimaryAudioHostsAsync();
    }

    private void registerNetworkCallbackSafely() {
        if (networkCallback != null) return;
        try {
            connectivityManager = (ConnectivityManager) getApplicationContext().getSystemService(Context.CONNECTIVITY_SERVICE);
            if (connectivityManager == null) return;
            ConnectivityManager.NetworkCallback cb = new ConnectivityManager.NetworkCallback() {
                @Override
                public void onAvailable(Network network) {
                    lastActiveNetwork = network;
                    mainHandler.post(() -> handleNetworkAvailable());
                }

                @Override
                public void onLost(Network network) {
                    if (lastActiveNetwork != null && lastActiveNetwork.equals(network)) {
                        lastActiveNetwork = null;
                    }
                }
            };
            networkCallback = cb;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                connectivityManager.registerDefaultNetworkCallback(cb);
            } else {
                NetworkRequest req = new NetworkRequest.Builder()
                    .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                    .build();
                connectivityManager.registerNetworkCallback(req, cb);
            }
        } catch (SecurityException ignored) {
            networkCallback = null;
        } catch (Exception ignored) {
            networkCallback = null;
        }
    }

    private void unregisterNetworkCallbackSafely() {
        if (connectivityManager != null && networkCallback != null) {
            try {
                connectivityManager.unregisterNetworkCallback(networkCallback);
            } catch (Exception ignored) {}
        }
        networkCallback = null;
    }

    private void registerScreenStateReceiver() {
        if (screenStateReceiver != null) return;
        try {
            PowerManager pm = (PowerManager) getApplicationContext().getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                isScreenOff = !pm.isInteractive();
                isPowerSaveMode = pm.isPowerSaveMode();
            }
        } catch (Throwable ignored) {}
        screenStateReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                try {
                    if (intent == null || intent.getAction() == null) return;
                    String act = intent.getAction();
                    if (Intent.ACTION_SCREEN_OFF.equals(act)) {
                        isScreenOff = true;
                        cancelAutoCollapseTimer();
                        stopGameWatchdog();
                        removeOutsideAppOverlay();
                        if ((playbackWanted || isPlaying || isLoading || isTransitioning || waitingForNetwork) && !userExplicitlyPaused) {
                            acquireLocks();
                            if (!foregroundStarted) {
                                ensureForegroundStarted();
                            }
                            mainHandler.removeCallbacks(positionTicker);
                            mainHandler.postDelayed(positionTicker, 1000L);
                        } else if (!playbackWanted && !isLoading && !isTransitioning && !waitingForNetwork && lastBufferedPercent >= 85) {
                            releaseWifiLockOnly();
                        }
                        emitScreenStateChanged(false);
                    } else if (Intent.ACTION_SCREEN_ON.equals(act)) {
                        isScreenOff = false;
                        if (waitingForNetwork) {
                            emitStateToBridge("LOADING", null);
                        } else if (playbackWanted && isPlaying) {
                            startPositionTicker();
                            emitStateToBridge("PLAYING", null);
                        } else if (takeoverActive && userExplicitlyPaused) {
                            emitStateToBridge("PAUSED", null);
                        } else if (takeoverActive) {
                            emitStateToBridge("LOADING", null);
                        }
                        updateOutsideAppOverlay();
                        emitScreenStateChanged(true);
                    } else if (PowerManager.ACTION_POWER_SAVE_MODE_CHANGED.equals(act)) {
                        PowerManager pm = (PowerManager) getApplicationContext().getSystemService(Context.POWER_SERVICE);
                        if (pm != null) {
                            isPowerSaveMode = pm.isPowerSaveMode();
                        }
                        if (isPowerSaveMode && islandAnim != null) {
                            try {
                                islandAnim.cancel();
                            } catch (Throwable ignored2) {}
                            islandAnim = null;
                        }
                    }
                } catch (Throwable ignored) {}
            }
        };
        try {
            IntentFilter filter = new IntentFilter();
            filter.addAction(Intent.ACTION_SCREEN_OFF);
            filter.addAction(Intent.ACTION_SCREEN_ON);
            filter.addAction(PowerManager.ACTION_POWER_SAVE_MODE_CHANGED);
            ContextCompat.registerReceiver(
                this,
                screenStateReceiver,
                filter,
                ContextCompat.RECEIVER_EXPORTED
            );
        } catch (Throwable ignored) {}
    }

    private void unregisterScreenStateReceiver() {
        if (screenStateReceiver != null) {
            try {
                unregisterReceiver(screenStateReceiver);
            } catch (Throwable ignored) {}
            screenStateReceiver = null;
        }
    }

    private void initPowerLocks() {
        try {
            PowerManager pm = (PowerManager) getApplicationContext().getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Soundway::PlaybackWakeLock");
                wakeLock.setReferenceCounted(false);
            }
        } catch (Throwable ignored) {}

        try {
            WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            if (wm != null) {
                // Use WIFI_MODE_FULL_HIGH_PERF because WIFI_MODE_FULL_LOW_LATENCY is ignored by Android when screen is off.
                @SuppressWarnings("deprecation")
                int wifiMode = WifiManager.WIFI_MODE_FULL_HIGH_PERF;
                wifiLock = wm.createWifiLock(wifiMode, "Soundway::PlaybackWifiLock");
                wifiLock.setReferenceCounted(false);
            }
        } catch (Throwable ignored) {}
    }

    private void initMediaSession() {
        try {
            mediaSession = new MediaSessionCompat(this, "SoundwayMediaSession");
            mediaSession.setFlags(
                MediaSessionCompat.FLAG_HANDLES_MEDIA_BUTTONS
                    | MediaSessionCompat.FLAG_HANDLES_TRANSPORT_CONTROLS
            );
            mediaSession.setCallback(new MediaSessionCompat.Callback() {
                @Override
                public void onPlay() {
                    try {
                        handleUserPlayAction();
                    } catch (Throwable ignored) {}
                }

                @Override
                public void onPause() {
                    try {
                        handleUserPauseAction();
                    } catch (Throwable ignored) {}
                }

                @Override
                public void onSkipToNext() {
                    try {
                        skipNext("media_session");
                    } catch (Throwable ignored) {}
                }

                @Override
                public void onSkipToPrevious() {
                    try {
                        skipPrevious("media_session");
                    } catch (Throwable ignored) {}
                }

                @Override
                public void onSeekTo(long pos) {
                    try {
                        handleUserSeekAction(Math.max(0L, pos));
                    } catch (Throwable ignored) {}
                }

                @Override
                public void onStop() {
                    try {
                        handleUserStopAction();
                    } catch (Throwable ignored) {}
                }
            });
            mediaSession.setActive(false);
        } catch (Throwable ignored) {}
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (isShuttingDown) {
            if (!foregroundStarted) {
                ensureForegroundStarted();
            }
            stopSelf();
            return START_NOT_STICKY;
        }
        if (intent == null) {
            if (!hasActivePlaybackSession()) {
                if (!foregroundStarted) {
                    ensureForegroundStarted();
                }
                stopSelf();
            } else {
                acquireLocks();
                if (!foregroundStarted) {
                    ensureForegroundStarted();
                }
            }
            return (!isShuttingDown && hasActivePlaybackSession() && !userExplicitlyPaused)
                ? START_STICKY
                : START_NOT_STICKY;
        }
        try {
            if (mediaSession != null && Intent.ACTION_MEDIA_BUTTON.equals(intent.getAction())) {
                MediaButtonReceiver.handleIntent(mediaSession, intent);
            }
            String action = intent.getAction();
            if (ACTION_PLAY_NATIVE.equals(action)) {
                applyPlayNativeIntent(intent);
            } else if (ACTION_UPDATE_METADATA.equals(action)) {
                applyUpdateMetadataIntent(intent);
            } else if (ACTION_SYNC.equals(action)) {
                applySyncIntent(intent);
            } else if (ACTION_RESTORE.equals(action)) {
                applyRestoreIntent(intent);
            } else if (ACTION_PLAY.equals(action)) {
                if (!foregroundStarted) ensureForegroundStarted();
                handleUserPlayAction();
            } else if (ACTION_PAUSE.equals(action)) {
                if (!foregroundStarted) ensureForegroundStarted();
                if (intent.getBooleanExtra(EXTRA_FROM_BRIDGE, false)) {
                    pauseNativeFromBridge();
                } else {
                    handleUserPauseAction();
                }
                if (!hasActivePlaybackSession()) {
                    stopSelf();
                }
            } else if (ACTION_TOGGLE_PLAY_PAUSE.equals(action)) {
                if (!foregroundStarted) ensureForegroundStarted();
                togglePlayPause();
                if (!hasActivePlaybackSession()) {
                    stopSelf();
                }
            } else if (ACTION_NEXT.equals(action)) {
                if (!foregroundStarted) ensureForegroundStarted();
                String src = sanitizeServiceText(intent.getStringExtra(EXTRA_SOURCE), "notification", 64);
                skipNext(src);
                if (!hasActivePlaybackSession()) {
                    stopSelf();
                }
            } else if (ACTION_PREV.equals(action)) {
                if (!foregroundStarted) ensureForegroundStarted();
                String src = sanitizeServiceText(intent.getStringExtra(EXTRA_SOURCE), "notification", 64);
                skipPrevious(src);
                if (!hasActivePlaybackSession()) {
                    stopSelf();
                }
            } else if (ACTION_SEEK.equals(action)) {
                if (hasActivePlaybackSession()) {
                    if (!foregroundStarted) ensureForegroundStarted();
                    handleUserSeekAction(
                        Math.max(0L, intent.getLongExtra(EXTRA_POSITION_MS, 0L)),
                        intent.getBooleanExtra(EXTRA_FROM_BRIDGE, false)
                    );
                } else {
                    if (!foregroundStarted) ensureForegroundStarted();
                    stopSelf();
                }
            } else if (ACTION_SET_VOLUME.equals(action)) {
                float vol = intent.getFloatExtra(EXTRA_VOLUME, currentVolume);
                applyVolume(vol);
                if (!hasActivePlaybackSession()) {
                    stopSelf();
                }
            } else if (ACTION_SET_SPEED.equals(action)) {
                float speed = intent.getFloatExtra(EXTRA_SPEED, currentSpeed);
                String modeExtra = intent.getStringExtra(EXTRA_AUDIO_MODE);
                if (modeExtra != null && !modeExtra.trim().isEmpty()) {
                    currentAudioMode = sanitizeServiceText(modeExtra, "original", 48);
                }
                applySpeed(speed);
                emitStateToBridge(isPlaying ? "PLAYING" : (isLoading ? "LOADING" : "PAUSED"), null);
                if (!hasActivePlaybackSession()) {
                    stopSelf();
                }
            } else if (ACTION_SET_LYRIC.equals(action)) {
                if (hasActivePlaybackSession()) {
                    String lyric = intent.getStringExtra(EXTRA_LYRIC_LINE);
                    String nextLyric = intent.getStringExtra(EXTRA_NEXT_LYRIC_LINE);
                    String lyricWord = intent.getStringExtra(EXTRA_LYRIC_WORD);
                    applyLyricLine(
                        lyric != null ? lyric : "",
                        nextLyric != null ? nextLyric : "",
                        lyricWord != null ? lyricWord : ""
                    );
                } else {
                    stopSelf();
                }
            } else if (ACTION_SET_ISLAND_OFFSET.equals(action)) {
                int offsetDp = intent.getIntExtra(EXTRA_ISLAND_OFFSET_DP, DEFAULT_ISLAND_OFFSET_DP);
                applyIslandOffsetDp(offsetDp);
                if (!hasActivePlaybackSession()) {
                    stopSelf();
                }
            } else if (ACTION_SET_ISLAND_BOUNDS.equals(action)) {
                int wDp = intent.getIntExtra(EXTRA_ISLAND_WIDTH_DP, DEFAULT_ISLAND_WIDTH_DP);
                int hDp = intent.getIntExtra(EXTRA_ISLAND_HEIGHT_DP, DEFAULT_ISLAND_HEIGHT_DP);
                int topPx = intent.getIntExtra(EXTRA_ISLAND_TOP_PX, 0);
                int wPx = intent.getIntExtra(EXTRA_ISLAND_WIDTH_PX, 0);
                int hPx = intent.getIntExtra(EXTRA_ISLAND_HEIGHT_PX, 0);
                applyIslandBounds(wDp, hDp, topPx, wPx, hPx);
                if (!hasActivePlaybackSession()) {
                    stopSelf();
                }
            } else if (ACTION_APP_FOREGROUNDED.equals(action)) {
                appInForeground = true;
                updateOutsideAppOverlay();
                if (!hasActivePlaybackSession()) {
                    stopSelf();
                }
            } else if (ACTION_APP_BACKGROUNDED.equals(action)) {
                appInForeground = false;
                updateOutsideAppOverlay();
                if (!hasActivePlaybackSession()) {
                    stopSelf();
                }
            } else if (ACTION_APP_FOREGROUND.equals(action)) {
                appInForeground = intent.getBooleanExtra(EXTRA_APP_FOREGROUND, true);
                updateOutsideAppOverlay();
                if (!hasActivePlaybackSession()) {
                    stopSelf();
                }
            } else if (ACTION_REFRESH_OVERLAY.equals(action)) {
                updateOutsideAppOverlay();
                if (!hasActivePlaybackSession()) {
                    stopSelf();
                }
            } else if (ACTION_SET_NEXT_TRACK.equals(action)) {
                if (hasActivePlaybackSession()) {
                    applySetNextTrackIntent(intent);
                } else {
                    stopSelf();
                }
            } else if (ACTION_SET_UP_NEXT_QUEUE.equals(action)) {
                if (hasActivePlaybackSession()) {
                    applySetUpNextQueueIntent(intent);
                } else {
                    stopSelf();
                }
            } else if (ACTION_SET_HISTORY_STACK.equals(action)) {
                if (hasActivePlaybackSession()) {
                    applySetHistoryStackIntent(intent);
                } else {
                    stopSelf();
                }
            } else if (ACTION_CANCEL_PENDING.equals(action)) {
                long cancelReqId = intent.getLongExtra(EXTRA_REQUEST_ID, 0L);
                cancelPendingLoadFromBridge(cancelReqId);
                if (!hasActivePlaybackSession()) {
                    stopSelf();
                }
            } else if (ACTION_UPDATE_CANDIDATES.equals(action)) {
                applyUpdateCandidatesIntent(intent);
            } else if (ACTION_STOP.equals(action)) {
                if (!foregroundStarted) ensureForegroundStarted();
                handleUserStopAction();
            } else if (!hasActivePlaybackSession()) {
                if (!foregroundStarted) ensureForegroundStarted();
                stopSelf();
            }
        } catch (Throwable ignored) {}
        return (!isShuttingDown && hasActivePlaybackSession() && playbackWanted && !userExplicitlyPaused)
            ? START_STICKY
            : START_NOT_STICKY;
    }

    private void applyStreamHeadersJson(@Nullable String headersJson) {
        currentStreamHeaders.clear();
        if (headersJson == null || headersJson.trim().isEmpty()) return;
        try {
            JSONObject obj = new JSONObject(headersJson);
            Iterator<String> keys = obj.keys();
            while (keys.hasNext()) {
                String k = keys.next();
                String v = obj.optString(k, "");
                if (k != null && !k.trim().isEmpty() && v != null && !v.trim().isEmpty()) {
                    currentStreamHeaders.put(k.trim(), v.trim());
                }
            }
        } catch (Exception ignored) {}
    }

    private void applyNextStreamHeadersJson(@Nullable String headersJson) {
        nextStreamHeaders.clear();
        if (headersJson == null || headersJson.trim().isEmpty()) return;
        try {
            JSONObject obj = new JSONObject(headersJson);
            Iterator<String> keys = obj.keys();
            while (keys.hasNext()) {
                String k = keys.next();
                String v = obj.optString(k, "");
                if (k != null && !k.trim().isEmpty() && v != null && !v.trim().isEmpty()) {
                    nextStreamHeaders.put(k.trim(), v.trim());
                }
            }
        } catch (Exception ignored) {}
    }

    private void applySetNextTrackIntent(Intent intent) {
        String nStream = intent.getStringExtra(EXTRA_NEXT_STREAM_URL);
        if (!isValidStreamUrl(nStream)) {
            nStream = intent.getStringExtra(EXTRA_STREAM_URL);
        }
        if (!isValidStreamUrl(nStream)) return;

        String nTrackId = intent.getStringExtra(EXTRA_NEXT_TRACK_ID);
        if (nTrackId == null || nTrackId.trim().isEmpty()) {
            nTrackId = intent.getStringExtra(EXTRA_TRACK_ID);
        }
        String nTitle = intent.getStringExtra(EXTRA_NEXT_TITLE);
        if (nTitle == null || nTitle.isEmpty()) nTitle = intent.getStringExtra(EXTRA_TITLE);
        String nArtist = intent.getStringExtra(EXTRA_NEXT_ARTIST);
        if (nArtist == null || nArtist.isEmpty()) nArtist = intent.getStringExtra(EXTRA_ARTIST);
        String nAlbum = intent.getStringExtra(EXTRA_NEXT_ALBUM);
        if (nAlbum == null || nAlbum.isEmpty()) nAlbum = intent.getStringExtra(EXTRA_ALBUM);
        String nArtwork = intent.getStringExtra(EXTRA_NEXT_ARTWORK_URL);
        if (nArtwork == null || nArtwork.isEmpty()) nArtwork = intent.getStringExtra(EXTRA_ARTWORK_URL);
        long nDur = Math.max(
            0L,
            intent.getLongExtra(EXTRA_NEXT_DURATION_MS, intent.getLongExtra(EXTRA_DURATION_MS, 0L))
        );
        String nHeaders = intent.getStringExtra(EXTRA_NEXT_HEADERS);
        if (nHeaders == null || nHeaders.trim().isEmpty()) {
            nHeaders = intent.getStringExtra(EXTRA_HEADERS);
        }
        String nBucket = intent.getStringExtra(EXTRA_NEXT_LANGUAGE_BUCKET);
        if (nBucket == null || nBucket.trim().isEmpty()) nBucket = intent.getStringExtra(EXTRA_LANGUAGE_BUCKET);
        String nSubRegion = intent.getStringExtra(EXTRA_NEXT_SUB_REGION);
        if (nSubRegion == null || nSubRegion.trim().isEmpty()) nSubRegion = intent.getStringExtra(EXTRA_SUB_REGION);
        String nSubGenre = intent.getStringExtra(EXTRA_NEXT_SUB_GENRE);
        if (nSubGenre == null || nSubGenre.trim().isEmpty()) nSubGenre = intent.getStringExtra(EXTRA_SUB_GENRE);
        String nFormatMode = intent.getStringExtra(EXTRA_NEXT_FORMAT_MODE);
        if (nFormatMode == null || nFormatMode.trim().isEmpty()) nFormatMode = intent.getStringExtra(EXTRA_FORMAT_MODE);

        nextTrackId = sanitizeServiceText(nTrackId, "", 200);
        nextTitle = sanitizeServiceText(nTitle, "", 200);
        nextArtist = sanitizeServiceText(nArtist, "", 200);
        nextAlbum = sanitizeServiceText(nAlbum, "Soundway", 200);
        nextArtworkUrl = sanitizeServiceArtworkUrl(nArtwork);
        nextStreamUrl = nStream.trim();
        nextDurationMs = nDur;
        nextLanguageBucket = sanitizeServiceText(nBucket, "", 48);
        nextSubRegion = sanitizeServiceText(nSubRegion, "", 48);
        nextSubGenre = sanitizeServiceText(nSubGenre, "", 64);
        nextFormatMode = sanitizeServiceText(nFormatMode, "", 48);
        applyNextStreamHeadersJson(nHeaders);
        addToNativeRecentPool(
            nextTrackId,
            nextTitle,
            nextArtist,
            nextAlbum,
            nextArtworkUrl,
            nextStreamUrl,
            nextDurationMs,
            nextStreamHeaders,
            nextLanguageBucket,
            nextSubRegion,
            nextSubGenre,
            nextFormatMode
        );
        persistCurrentTrackState();
        if (pendingAutoAdvanceOnRefill && !userExplicitlyPaused && isValidStreamUrl(nextStreamUrl)) {
            pendingAutoAdvanceOnRefill = false;
            cancelEmptyQueueHoldTimeout();
            activeActionSource = "auto_next";
            advanceToNextTrackNatively();
        }
    }

    private void applySetUpNextQueueIntent(Intent intent) {
        String queueJson = intent.getStringExtra(EXTRA_UP_NEXT_QUEUE);
        ingestExternalPlayedKeys(intent);
        String previousHeadTrackId = !upNextQueue.isEmpty() && upNextQueue.get(0) != null ? upNextQueue.get(0).trackId : "";
        String previousHeadUrl = !upNextQueue.isEmpty() && upNextQueue.get(0) != null ? upNextQueue.get(0).streamUrl : "";
        if (queueJson == null || queueJson.trim().isEmpty()) {
            boolean keepCurrentNext =
                (isPlaying || isLoading || isTransitioning || pendingAutoAdvanceOnRefill)
                    && isValidStreamUrl(nextStreamUrl)
                    && !isSameNativeTrack(nextTrackId, nextTitle, nextArtist, activeTrackId, currentTitle, currentArtist);
            if (!keepCurrentNext) {
                upNextQueue.clear();
                releasePrePreparedPlayerAsync();
            }
            return;
        }
        upNextQueue.clear();
        try {
            JSONArray arr = new JSONArray(queueJson);
            List<QueuedTrackMeta> fallbackNonIdentical = new ArrayList<>();
            for (int i = 0; i < arr.length() && (upNextQueue.size() < 20 || fallbackNonIdentical.size() < 20); i++) {
                QueuedTrackMeta meta = parseQueuedTrackMetaFromJson(arr.optJSONObject(i));
                if (meta == null) continue;
                addToNativeRecentPool(
                    meta.trackId,
                    meta.title,
                    meta.artist,
                    meta.album,
                    meta.artworkUrl,
                    meta.streamUrl,
                    meta.durationMs,
                    meta.headers,
                    meta.languageBucket,
                    meta.subRegion,
                    meta.subGenre,
                    meta.formatMode,
                    meta.mood,
                    meta.energyLevel,
                    meta.smartScore,
                    meta.era,
                    meta.bucketConfidence
                );
                if (isSameNativeTrack(meta.trackId, meta.title, meta.artist, activeTrackId, currentTitle, currentArtist)) {
                    continue;
                }
                if (isNativeTrackPlayed(meta.trackId, meta.title, meta.artist)) {
                    if (fallbackNonIdentical.size() < 20) {
                        fallbackNonIdentical.add(meta);
                    }
                    continue;
                }
                if (upNextQueue.size() < 20) {
                    upNextQueue.add(meta);
                }
            }
            if (upNextQueue.isEmpty() && !fallbackNonIdentical.isEmpty()) {
                upNextQueue.addAll(fallbackNonIdentical);
            }
            if (!upNextQueue.isEmpty()) {
                QueuedTrackMeta head = upNextQueue.get(0);
                boolean headChanged =
                    !TextUtils.equals(previousHeadTrackId, head.trackId)
                        || !TextUtils.equals(previousHeadUrl, head.streamUrl);
                if (headChanged) {
                    releasePrePreparedPlayerAsync();
                }
                nextTrackId = head.trackId;
                nextTitle = head.title;
                nextArtist = head.artist;
                nextAlbum = head.album;
                nextArtworkUrl = head.artworkUrl;
                nextStreamUrl = head.streamUrl;
                nextDurationMs = head.durationMs;
                nextLanguageBucket = head.languageBucket;
                nextSubRegion = head.subRegion;
                nextSubGenre = head.subGenre;
                nextFormatMode = head.formatMode;
                nextStreamHeaders.clear();
                nextStreamHeaders.putAll(head.headers);
                if (pendingAutoAdvanceOnRefill && !userExplicitlyPaused) {
                    pendingAutoAdvanceOnRefill = false;
                    cancelEmptyQueueHoldTimeout();
                    activeActionSource = "auto_next";
                    promoteNextFromUpNextQueue();
                    if (isValidStreamUrl(nextStreamUrl)) {
                        advanceToNextTrackNatively();
                    }
                } else if (headChanged && nativePlayerPrepared && isPlaying && lastBufferedPercent >= 80) {
                    maybePrePrepareNextTrack();
                }
            } else {
                boolean keepCurrentNext =
                    (isPlaying || isLoading || isTransitioning || pendingAutoAdvanceOnRefill)
                        && isValidStreamUrl(nextStreamUrl)
                        && !isSameNativeTrack(nextTrackId, nextTitle, nextArtist, activeTrackId, currentTitle, currentArtist);
                if (!keepCurrentNext) {
                    nextStreamUrl = "";
                    releasePrePreparedPlayerAsync();
                }
            }
        } catch (Throwable ignored) {}
    }

    private void applySetHistoryStackIntent(Intent intent) {
        String historyJson = intent.getStringExtra(EXTRA_PLAY_HISTORY);
        prevTrackHistory.clear();
        if (historyJson == null || historyJson.trim().isEmpty()) {
            return;
        }
        try {
            JSONArray arr = new JSONArray(historyJson);
            int startIdx = Math.max(0, arr.length() - MAX_HISTORY_ITEMS);
            for (int i = startIdx; i < arr.length(); i++) {
                QueuedTrackMeta meta = parseQueuedTrackMetaFromJson(arr.optJSONObject(i));
                if (meta != null) {
                    prevTrackHistory.add(meta);
                    recordNativePlayedTrack(meta.trackId, meta.title, meta.artist);
                }
            }
        } catch (Throwable ignored) {}
    }

    @Nullable
    private QueuedTrackMeta parseQueuedTrackMetaFromJson(@Nullable JSONObject obj) {
        if (obj == null) return null;
        String sUrl = obj.optString("streamUrl", "");
        if (!isValidStreamUrl(sUrl)) return null;
        String tId = sanitizeServiceText(obj.optString("trackId", ""), "", 200);
        String tTitle = sanitizeServiceText(obj.optString("title", ""), "Soundway", 200);
        String tArtist = sanitizeServiceText(obj.optString("artist", ""), "Pemutar Musik", 200);
        String tAlbum = sanitizeServiceText(obj.optString("album", ""), "Soundway", 200);
        String tArt = sanitizeServiceArtworkUrl(obj.optString("artworkUrl", ""));
        long tDurMs = Math.max(0L, obj.optLong("durationMs", 0L));
        if (tDurMs <= 0L) {
            long tDurSec = Math.max(0L, obj.optLong("durationSec", 0L));
            if (tDurSec > 0L) tDurMs = tDurSec * 1000L;
        }
        Map<String, String> tHeaders = new HashMap<>();
        JSONObject hObj = obj.optJSONObject("headers");
        if (hObj != null) {
            Iterator<String> keys = hObj.keys();
            while (keys.hasNext()) {
                String k = keys.next();
                String v = hObj.optString(k, "");
                if (k != null && !k.trim().isEmpty() && v != null && !v.trim().isEmpty()) {
                    tHeaders.put(k.trim(), v.trim());
                }
            }
        }
        List<String> backups = new ArrayList<>();
        JSONArray bArr = obj.optJSONArray("backupUrls");
        if (bArr != null) {
            for (int b = 0; b < bArr.length() && backups.size() < 8; b++) {
                String bu = bArr.optString(b, "");
                if (isValidStreamUrl(bu) && !TextUtils.equals(bu.trim(), sUrl.trim())) {
                    backups.add(bu.trim());
                }
            }
        }
        String ua = sanitizeServiceText(obj.optString("userAgent", ""), "", 512);
        String lBucket = sanitizeServiceText(obj.optString("languageBucket", ""), "", 48);
        String sRegion = sanitizeServiceText(obj.optString("subRegion", ""), "", 48);
        String sGenre = sanitizeServiceText(obj.optString("subGenre", ""), "", 64);
        String fMode = sanitizeServiceText(obj.optString("formatMode", ""), "", 48);
        String mood = sanitizeServiceText(obj.optString("mood", ""), "", 32);
        int energyLevel = Math.max(0, Math.min(5, obj.optInt("energyLevel", 0)));
        double smartScore = obj.optDouble("smartScore", 0d);
        if (Double.isNaN(smartScore) || Double.isInfinite(smartScore)) {
            smartScore = 0d;
        }
        String era = sanitizeServiceText(obj.optString("era", ""), "", 32);
        double bucketConfidence = obj.optDouble("bucketConfidence", 0d);
        if (Double.isNaN(bucketConfidence) || Double.isInfinite(bucketConfidence)) {
            bucketConfidence = 0d;
        }
        return new QueuedTrackMeta(
            tId,
            tTitle,
            tArtist,
            tAlbum,
            tArt,
            sUrl.trim(),
            tDurMs,
            tHeaders,
            backups,
            ua,
            lBucket,
            sRegion,
            sGenre,
            fMode,
            mood,
            energyLevel,
            smartScore,
            era,
            Math.max(0d, Math.min(1d, bucketConfidence))
        );
    }

    private long extractSessionIdFromIntent(Intent intent) {
        long explicitId = intent.getLongExtra(EXTRA_NATIVE_SESSION_ID, 0L);
        if (explicitId > 0L) {
            return explicitId;
        }
        return intent.getLongExtra(EXTRA_SESSION_ID, 0L);
    }

    private void applyPlayNativeIntent(Intent intent) {
        long sessionId = extractSessionIdFromIntent(intent);
        if (sessionId > 0L && activePlaySessionId > 0L && sessionId < activePlaySessionId) {
            return;
        }
        boolean isPrevious = intent.getBooleanExtra(EXTRA_IS_PREVIOUS, false);
        String incomingTrackId = sanitizeServiceText(intent.getStringExtra(EXTRA_TRACK_ID), "", 200);
        String incomingTitle = sanitizeServiceText(intent.getStringExtra(EXTRA_TITLE), "Soundway", 200);
        String incomingArtist = sanitizeServiceText(intent.getStringExtra(EXTRA_ARTIST), "Pemutar Musik", 200);
        String incomingStreamUrl = intent.getStringExtra(EXTRA_STREAM_URL);
        String trimmedIncomingStream = incomingStreamUrl != null ? incomingStreamUrl.trim() : "";

        String trackId = intent.getStringExtra(EXTRA_TRACK_ID);
        String title = intent.getStringExtra(EXTRA_TITLE);
        String artist = intent.getStringExtra(EXTRA_ARTIST);
        String album = intent.getStringExtra(EXTRA_ALBUM);
        String artworkUrl = intent.getStringExtra(EXTRA_ARTWORK_URL);
        String streamUrl = intent.getStringExtra(EXTRA_STREAM_URL);
        ArrayList<String> backupUrls = intent.getStringArrayListExtra(EXTRA_BACKUP_URLS);
        String headersJson = intent.getStringExtra(EXTRA_HEADERS);
        String explicitUa = intent.getStringExtra(EXTRA_USER_AGENT);
        long positionMs = Math.max(0L, intent.getLongExtra(EXTRA_POSITION_MS, 0L));
        long durationMs = Math.max(0L, intent.getLongExtra(EXTRA_DURATION_MS, 0L));
        float speed = intent.getFloatExtra(EXTRA_SPEED, 1.0f);
        String audioModeExtra = intent.getStringExtra(EXTRA_AUDIO_MODE);
        float vol = intent.getFloatExtra(EXTRA_VOLUME, currentVolume);
        String devLabel = intent.getStringExtra(EXTRA_DEVICE_LABEL);

        String nTrackId = intent.getStringExtra(EXTRA_NEXT_TRACK_ID);
        String nTitle = intent.getStringExtra(EXTRA_NEXT_TITLE);
        String nArtist = intent.getStringExtra(EXTRA_NEXT_ARTIST);
        String nAlbum = intent.getStringExtra(EXTRA_NEXT_ALBUM);
        String nArtwork = intent.getStringExtra(EXTRA_NEXT_ARTWORK_URL);
        String nStream = intent.getStringExtra(EXTRA_NEXT_STREAM_URL);
        long nDur = Math.max(0L, intent.getLongExtra(EXTRA_NEXT_DURATION_MS, 0L));
        String nHeaders = intent.getStringExtra(EXTRA_NEXT_HEADERS);
        String langBucket = intent.getStringExtra(EXTRA_LANGUAGE_BUCKET);
        String subReg = intent.getStringExtra(EXTRA_SUB_REGION);
        String subGen = intent.getStringExtra(EXTRA_SUB_GENRE);
        String fmtMode = intent.getStringExtra(EXTRA_FORMAT_MODE);
        String nLangBucket = intent.getStringExtra(EXTRA_NEXT_LANGUAGE_BUCKET);
        String nSubReg = intent.getStringExtra(EXTRA_NEXT_SUB_REGION);
        String nSubGen = intent.getStringExtra(EXTRA_NEXT_SUB_GENRE);
        String nFmtMode = intent.getStringExtra(EXTRA_NEXT_FORMAT_MODE);
        activeTapResolveMs = Math.max(0L, intent.getLongExtra(EXTRA_TAP_RESOLVE_MS, 0L));
        activeTapCacheHit = intent.getBooleanExtra(EXTRA_TAP_CACHE_HIT, false);
        activeTapProvider = sanitizeServiceText(intent.getStringExtra(EXTRA_TAP_PROVIDER), "", 48);
        activeTapBridgeMs = Math.max(0L, intent.getLongExtra(EXTRA_TAP_BRIDGE_MS, 0L));

        long requestId = Math.max(0L, intent.getLongExtra(EXTRA_REQUEST_ID, 0L));
        if (requestId > 0L && activeClientRequestId > 0L && requestId < activeClientRequestId) {
            return;
        }
        if (requestId > 0L) {
            activeClientRequestId = requestId;
        }

        stopPositionTicker();
        cancelEmptyQueueHoldTimeout();
        pendingAutoAdvanceOnRefill = false;
        activeActionSource = sanitizeServiceText(intent.getStringExtra(EXTRA_SOURCE), "js_bridge", 64);
        isTransitioning = true;
        nativePlayGeneration.incrementAndGet();
        pendingPlaySlot.set(null);
        detachAndReleasePlayerAsync();
        synchronized (playerLock) {
            isBuffering = true;
            lastObservedAudioPosMs = -1L;
            boolean hasOutgoingTrack =
                isValidStreamUrl(currentStreamUrl)
                    && (!activeTrackId.isEmpty() || !"Soundway".equals(currentTitle));
            boolean trackChangedFromOutgoing =
                hasOutgoingTrack
                    && ((!incomingTrackId.isEmpty() && !activeTrackId.isEmpty() && !TextUtils.equals(activeTrackId, incomingTrackId))
                        || ((incomingTrackId.isEmpty() || activeTrackId.isEmpty())
                            && (!TextUtils.equals(currentTitle, incomingTitle)
                                || (!trimmedIncomingStream.isEmpty() && !TextUtils.equals(currentStreamUrl, trimmedIncomingStream)))));
            if (trackChangedFromOutgoing) {
                if (isPrevious) {
                    popMatchingPrevHistoryEntry(incomingTrackId, trimmedIncomingStream);
                    pushOutgoingToFrontOfUpNextQueue();
                } else {
                    pushNativePrevHistory();
                }
                String incomingCanonicalKey = buildNativeCanonicalKey(incomingTrackId, incomingTitle, incomingArtist, fmtMode);
                if (!incomingTrackId.equals(nextPrePreparedTrackId) || !incomingCanonicalKey.equals(nextPrePreparedCanonicalKey)) {
                    releasePrePreparedPlayerAsync();
                }
            }
            lastPrevTapElapsedMs = 0L;
            lastNativeSeekTargetMs = -1L;
            lastNativeSeekAtElapsed = 0L;

            if (sessionId > 0L) {
                activePlaySessionId = sessionId;
                activeNativeSessionId = sessionId;
            } else {
                activePlaySessionId = Math.max(activePlaySessionId + 1L, ++nativePlayerSeq);
                activeNativeSessionId = activePlaySessionId;
            }
            currentEngineMode = "native";
            takeoverActive = true;
            playbackWanted = true;
            playbackState = PlaybackState.LOADING;
            transientFocusPaused = false;
            isPlaying = true;
            isLoading = true;
            isBuffering = true;
            nativeAdvanceConfirmed = false;

            applyStreamHeadersJson(headersJson);
            currentStreamUserAgent = explicitUa != null ? explicitUa.trim() : "";

            activeTrackId = sanitizeServiceText(trackId, "", 200);
            if (!TextUtils.equals(pendingSeekTrackId, activeTrackId)) {
                pendingSeekMs = 0L;
                pendingSeekTrackId = "";
            }
            currentTitle = sanitizeServiceText(title, "Soundway", 200);
            currentArtist = sanitizeServiceText(artist, "Pemutar Musik", 200);
            currentAlbum = sanitizeServiceText(album, "Soundway", 200);
            currentArtworkUrl = sanitizeServiceArtworkUrl(artworkUrl);
            currentLanguageBucket = sanitizeServiceText(langBucket, "", 48);
            currentSubRegion = sanitizeServiceText(subReg, "", 48);
            currentSubGenre = sanitizeServiceText(subGen, "", 64);
            currentFormatMode = sanitizeServiceText(fmtMode, "", 48);
            if (!isPrevious) {
                recordNativePlayedTrack(activeTrackId, currentTitle, currentArtist);
            }
            cachedArtworkBitmap = defaultLauncherBitmap;
            loadedArtworkUrl = "";
            currentLyricLine = "";
            nextLyricLine = "";
            currentLyricWord = "";
            if (devLabel != null && !devLabel.trim().isEmpty()) {
                currentDeviceLabel = sanitizeServiceText(devLabel, "Speaker Perangkat", 200);
            }
            currentDurationMs = durationMs;
            currentSpeed = speed > 0f ? speed : 1.0f;
            currentAudioMode = (audioModeExtra != null && !audioModeExtra.trim().isEmpty())
                ? sanitizeServiceText(audioModeExtra, "original", 48)
                : "original";
            currentVolume = vol > 0.01f ? Math.min(1f, vol) : 1.0f;
            isDucked = false;
            long initialPosMs = positionMs > 0L ? positionMs : pendingSeekMs;
            lastPositionMs = initialPosMs;
            lastKnownPositionMs = initialPosMs;
            playbackBaselinePosMs = initialPosMs;
            lastTickPosMs = initialPosMs > 0L ? initialPosMs - 1L : -1L;
            lastPositionSyncedAtElapsed = SystemClock.elapsedRealtime();
            userExplicitlyPaused = false;
            waitingForNetwork = false;
            stalledDurationMs = 0L;
            activeTrackStallRetries = 0;
            lastBufferedPercent = 0;

            nextTrackId = sanitizeServiceText(nTrackId, "", 200);
            nextTitle = sanitizeServiceText(nTitle, "", 200);
            nextArtist = sanitizeServiceText(nArtist, "", 200);
            nextAlbum = sanitizeServiceText(nAlbum, "Soundway", 200);
            nextArtworkUrl = sanitizeServiceArtworkUrl(nArtwork);
            nextStreamUrl = nStream != null ? nStream : "";
            nextDurationMs = nDur;
            nextLanguageBucket = sanitizeServiceText(nLangBucket, "", 48);
            nextSubRegion = sanitizeServiceText(nSubReg, "", 48);
            nextSubGenre = sanitizeServiceText(nSubGen, "", 64);
            nextFormatMode = sanitizeServiceText(nFmtMode, "", 48);
            applyNextStreamHeadersJson(nHeaders);

            streamCandidates.clear();
            if (isValidStreamUrl(streamUrl)) {
                streamCandidates.add(streamUrl.trim());
            }
            if (backupUrls != null) {
                for (String b : backupUrls) {
                    if (isValidStreamUrl(b) && !streamCandidates.contains(b.trim())) {
                        streamCandidates.add(b.trim());
                    }
                }
            }
            currentCandidateIndex = 0;
            currentStreamUrl = !streamCandidates.isEmpty() ? streamCandidates.get(0) : "";
            activeTrack = !streamCandidates.isEmpty()
                ? new TrackPayload(
                    activeTrackId,
                    currentTitle,
                    currentArtist,
                    currentAlbum,
                    currentArtworkUrl,
                    currentStreamUrl,
                    streamCandidates.subList(1, streamCandidates.size()),
                    currentDurationMs,
                    currentStreamHeaders,
                    currentStreamUserAgent,
                    currentLanguageBucket,
                    currentSubRegion,
                    currentSubGenre,
                    currentFormatMode
                )
                : null;
        }

        ensureForegroundStarted();
        acquireLocks();
        updateMediaSessionAndNotification();
        updateOutsideAppOverlay();
        if (!streamCandidates.isEmpty()) {
            startNativeTakeoverPlayer(currentStreamUrl, positionMs, activePlaySessionId, activeTrackId);
        } else {
            emitStateToBridge("LOADING", null);
        }
        emitTrackChangedToBridge();
        persistCurrentTrackState();
        if (!streamCandidates.isEmpty()) {
            addToNativeRecentPool(
                activeTrackId,
                currentTitle,
                currentArtist,
                currentAlbum,
                currentArtworkUrl,
                currentStreamUrl,
                currentDurationMs,
                currentStreamHeaders,
                currentLanguageBucket,
                currentSubRegion,
                currentSubGenre,
                currentFormatMode
            );
        }
        loadArtworkAsyncIfNeeded(currentArtworkUrl);
    }

    private void applyRestoreIntent(Intent intent) {
        String title = intent.getStringExtra(EXTRA_TITLE);
        String artist = intent.getStringExtra(EXTRA_ARTIST);
        String album = intent.getStringExtra(EXTRA_ALBUM);
        String artworkUrl = intent.getStringExtra(EXTRA_ARTWORK_URL);
        String streamUrl = intent.getStringExtra(EXTRA_STREAM_URL);
        long durationMs = Math.max(0L, intent.getLongExtra(EXTRA_DURATION_MS, 0L));

        currentTitle = sanitizeServiceText(title, "Soundway", 200);
        currentArtist = sanitizeServiceText(artist, "Pemutar Musik", 200);
        currentAlbum = sanitizeServiceText(album, "Soundway", 200);
        currentArtworkUrl = sanitizeServiceArtworkUrl(artworkUrl);
        currentStreamUrl = streamUrl != null ? streamUrl : "";
        currentDurationMs = durationMs;
        isPlaying = false;
        isLoading = false;
        playbackWanted = false;
        userExplicitlyPaused = true;
        waitingForNetwork = false;
        appInForeground = false;
        lastPositionMs = 0L;
        lastKnownPositionMs = 0L;
        lastPositionSyncedAtElapsed = SystemClock.elapsedRealtime();

        ensureForegroundStarted();
        updateMediaSessionAndNotification();
        loadArtworkAsyncIfNeeded(currentArtworkUrl);
        updateOutsideAppOverlay();
    }

    private void applyUpdateMetadataIntent(Intent intent) {
        long sessionId = extractSessionIdFromIntent(intent);
        if (sessionId > 0L && activePlaySessionId > 0L && sessionId < activePlaySessionId) {
            return;
        }
        if (sessionId > 0L) {
            activePlaySessionId = sessionId;
            activeNativeSessionId = sessionId;
        } else {
            activePlaySessionId = Math.max(activePlaySessionId + 1L, ++nativePlayerSeq);
            activeNativeSessionId = activePlaySessionId;
        }
        if (takeoverActive || nativePlayer != null) {
            stopNativeTakeoverPlayer();
        }
        String trackId = intent.getStringExtra(EXTRA_TRACK_ID);
        String title = intent.getStringExtra(EXTRA_TITLE);
        String artist = intent.getStringExtra(EXTRA_ARTIST);
        String album = intent.getStringExtra(EXTRA_ALBUM);
        String artworkUrl = intent.getStringExtra(EXTRA_ARTWORK_URL);
        boolean playing = intent.getBooleanExtra(EXTRA_IS_PLAYING, false);
        long durationMs = Math.max(0L, intent.getLongExtra(EXTRA_DURATION_MS, 0L));

        activeTrackId = sanitizeServiceText(trackId, "", 200);
        currentTitle = sanitizeServiceText(title, "Soundway", 200);
        currentArtist = sanitizeServiceText(artist, "Pemutar Musik", 200);
        currentAlbum = sanitizeServiceText(album, "Soundway", 200);
        currentArtworkUrl = sanitizeServiceArtworkUrl(artworkUrl);
        currentLanguageBucket = sanitizeServiceText(intent.getStringExtra(EXTRA_LANGUAGE_BUCKET), "", 48);
        currentSubRegion = sanitizeServiceText(intent.getStringExtra(EXTRA_SUB_REGION), "", 48);
        currentSubGenre = sanitizeServiceText(intent.getStringExtra(EXTRA_SUB_GENRE), "", 64);
        currentFormatMode = sanitizeServiceText(intent.getStringExtra(EXTRA_FORMAT_MODE), "", 48);
        cachedArtworkBitmap = defaultLauncherBitmap;
        loadedArtworkUrl = "";
        currentStreamUrl = "";
        streamCandidates.clear();
        currentCandidateIndex = 0;
        currentDurationMs = durationMs;
        if (playing) {
            userExplicitlyPaused = false;
            playbackState = PlaybackState.LOADING;
            isPlaying = true;
            isLoading = true;
            playbackWanted = true;
        }
        waitingForNetwork = false;
        activeTrack = null;
        pendingSeekMs = 0L;
        pendingSeekTrackId = "";
        lastNativeSeekTargetMs = -1L;
        lastNativeSeekAtElapsed = 0L;
        lastPrevTapElapsedMs = 0L;
        lastPositionMs = 0L;
        lastKnownPositionMs = 0L;
        stalledDurationMs = 0L;
        activeTrackStallRetries = 0;
        consecutiveErrorSkips = 0;
        lastPositionSyncedAtElapsed = SystemClock.elapsedRealtime();
        currentLyricLine = "";
        nextLyricLine = "";
        currentLyricWord = "";
        nextTrackId = "";
        nextTitle = "";
        nextArtist = "";
        nextAlbum = "Soundway";
        nextArtworkUrl = "";
        nextStreamUrl = "";
        nextDurationMs = 0L;
        nextLanguageBucket = "";
        nextSubRegion = "";
        nextSubGenre = "";
        nextFormatMode = "";
        nextStreamHeaders.clear();
        upNextQueue.clear();
        releasePrePreparedPlayerAsync();

        if (!isPlaying) {
            releaseLocks();
        } else {
            acquireLocks();
        }
        persistCurrentTrackState();
        if (!foregroundStarted && (playing || !activeTrackId.isEmpty() || !"Soundway".equals(currentTitle))) {
            ensureForegroundStarted();
        }
        loadArtworkAsyncIfNeeded(currentArtworkUrl);
        updateMediaSessionAndNotification();
        updateOutsideAppOverlay();
    }

    private void applySyncIntent(Intent intent) {
        long sessionId = extractSessionIdFromIntent(intent);
        if (sessionId > 0L && activePlaySessionId > 0L && sessionId < activePlaySessionId) {
            return;
        }
        String incomingTrackId = sanitizeServiceText(intent.getStringExtra(EXTRA_TRACK_ID), "", 200);
        if ((takeoverActive || isTransitioning) && !incomingTrackId.isEmpty() && !activeTrackId.isEmpty() && !incomingTrackId.equals(activeTrackId)) {
            return;
        }
        if (sessionId > 0L) {
            activePlaySessionId = sessionId;
            if (!takeoverActive && !isTransitioning) {
                activeNativeSessionId = sessionId;
            }
        }
        String engineMode = intent.getStringExtra(EXTRA_ENGINE_MODE);
        if (engineMode != null && ("html5".equals(engineMode) || "native".equals(engineMode))) {
            boolean protectNativeTakeover =
                (takeoverActive || isTransitioning)
                    && "html5".equals(engineMode)
                    && (playbackWanted || isPlaying || waitingForNetwork)
                    && !userExplicitlyPaused;
            if (!protectNativeTakeover) {
                currentEngineMode = engineMode;
                if ("html5".equals(engineMode) && (takeoverActive || nativePlayer != null)) {
                    stopNativeTakeoverPlayer();
                }
                if ("html5".equals(engineMode) && !takeoverActive && nativePlayer == null && isTransitioning) {
                    isTransitioning = false;
                }
            }
        }

        String title = intent.getStringExtra(EXTRA_TITLE);
        String artist = intent.getStringExtra(EXTRA_ARTIST);
        String album = intent.getStringExtra(EXTRA_ALBUM);
        String artworkUrl = intent.getStringExtra(EXTRA_ARTWORK_URL);
        String streamUrl = intent.getStringExtra(EXTRA_STREAM_URL);
        ArrayList<String> backupUrls = intent.getStringArrayListExtra(EXTRA_BACKUP_URLS);
        String headersJson = intent.getStringExtra(EXTRA_HEADERS);
        if (headersJson != null && !headersJson.trim().isEmpty() && !takeoverActive) {
            applyStreamHeadersJson(headersJson);
        }
        boolean playing = intent.getBooleanExtra(EXTRA_IS_PLAYING, false);
        long positionMs = Math.max(0L, intent.getLongExtra(EXTRA_POSITION_MS, 0L));
        long durationMs = Math.max(0L, intent.getLongExtra(EXTRA_DURATION_MS, 0L));
        float speed = intent.getFloatExtra(EXTRA_SPEED, 1.0f);
        if (speed <= 0f) speed = 1.0f;
        String audioModeExtra = intent.getStringExtra(EXTRA_AUDIO_MODE);
        String lyricLine = intent.getStringExtra(EXTRA_LYRIC_LINE);
        String nextLyric = intent.getStringExtra(EXTRA_NEXT_LYRIC_LINE);
        String lyricWord = intent.getStringExtra(EXTRA_LYRIC_WORD);
        String deviceLabel = intent.getStringExtra(EXTRA_DEVICE_LABEL);

        String nTrackId = intent.getStringExtra(EXTRA_NEXT_TRACK_ID);
        String nTitle = intent.getStringExtra(EXTRA_NEXT_TITLE);
        String nArtist = intent.getStringExtra(EXTRA_NEXT_ARTIST);
        String nAlbum = intent.getStringExtra(EXTRA_NEXT_ALBUM);
        String nArtwork = intent.getStringExtra(EXTRA_NEXT_ARTWORK_URL);
        String nStream = intent.getStringExtra(EXTRA_NEXT_STREAM_URL);
        long nDur = Math.max(0L, intent.getLongExtra(EXTRA_NEXT_DURATION_MS, 0L));
        String langBucket = intent.getStringExtra(EXTRA_LANGUAGE_BUCKET);
        String subReg = intent.getStringExtra(EXTRA_SUB_REGION);
        String subGen = intent.getStringExtra(EXTRA_SUB_GENRE);
        String fmtMode = intent.getStringExtra(EXTRA_FORMAT_MODE);
        String nLangBucket = intent.getStringExtra(EXTRA_NEXT_LANGUAGE_BUCKET);
        String nSubReg = intent.getStringExtra(EXTRA_NEXT_SUB_REGION);
        String nSubGen = intent.getStringExtra(EXTRA_NEXT_SUB_GENRE);
        String nFmtMode = intent.getStringExtra(EXTRA_NEXT_FORMAT_MODE);

        String nextSafeTitle = sanitizeServiceText(title, "Soundway", 200);
        String nextSafeArtist = sanitizeServiceText(artist, "Pemutar Musik", 200);
        String nextSafeAlbum = sanitizeServiceText(album, "Soundway", 200);
        String nextSafeArt = sanitizeServiceArtworkUrl(artworkUrl);
        String nextSafeStream = streamUrl != null ? streamUrl : "";

        boolean trackChanged =
            (!incomingTrackId.isEmpty() && !incomingTrackId.equals(activeTrackId))
                || !nextSafeTitle.equals(currentTitle)
                || !nextSafeArtist.equals(currentArtist)
                || !nextSafeArt.equals(currentArtworkUrl);
        boolean stateChanged = !(takeoverActive || isTransitioning) && (playing != isPlaying);
        boolean lineChanged =
            (lyricLine != null && !lyricLine.equals(currentLyricLine))
                || (nextLyric != null && !nextLyric.equals(nextLyricLine));

        if (!incomingTrackId.isEmpty()) {
            activeTrackId = incomingTrackId;
        }
        currentTitle = nextSafeTitle;
        currentArtist = nextSafeArtist;
        currentAlbum = nextSafeAlbum;
        currentArtworkUrl = nextSafeArt;
        if (langBucket != null && !langBucket.trim().isEmpty()) {
            currentLanguageBucket = sanitizeServiceText(langBucket, "", 48);
        }
        if (subReg != null && !subReg.trim().isEmpty()) {
            currentSubRegion = sanitizeServiceText(subReg, "", 48);
        } else if (langBucket != null && !langBucket.trim().isEmpty() && !"daerah".equals(currentLanguageBucket)) {
            currentSubRegion = "";
        }
        if (subGen != null && !subGen.trim().isEmpty()) {
            currentSubGenre = sanitizeServiceText(subGen, "", 64);
        }
        if (fmtMode != null && !fmtMode.trim().isEmpty()) {
            currentFormatMode = sanitizeServiceText(fmtMode, "", 48);
        }
        if (deviceLabel != null && !deviceLabel.trim().isEmpty()) {
            currentDeviceLabel = sanitizeServiceText(deviceLabel, "Speaker Perangkat", 200);
        }
        if (!(takeoverActive || isTransitioning) && isValidStreamUrl(nextSafeStream)) {
            currentStreamUrl = nextSafeStream;
            if (backupUrls != null && !backupUrls.isEmpty()) {
                streamCandidates.clear();
                streamCandidates.add(nextSafeStream.trim());
                for (String b : backupUrls) {
                    if (isValidStreamUrl(b) && !streamCandidates.contains(b.trim())) {
                        streamCandidates.add(b.trim());
                    }
                }
            }
        }
        if (lyricLine != null) {
            currentLyricLine = sanitizeServiceText(lyricLine, "", 200);
        }
        if (nextLyric != null) {
            nextLyricLine = sanitizeServiceText(nextLyric, "", 200);
        }
        if (lyricWord != null) {
            currentLyricWord = sanitizeServiceText(lyricWord, "", 200);
        }
        if (!(takeoverActive || isTransitioning) && nativePlayer == null) {
            lastPositionMs = positionMs;
            lastKnownPositionMs = positionMs;
            lastPositionSyncedAtElapsed = SystemClock.elapsedRealtime();
            if (durationMs > 0L) {
                currentDurationMs = durationMs;
            }
            currentSpeed = speed;
            if (audioModeExtra != null && !audioModeExtra.trim().isEmpty()) {
                currentAudioMode = sanitizeServiceText(audioModeExtra, "original", 48);
            }
        }
        if (isValidStreamUrl(nStream)) {
            nextTrackId = sanitizeServiceText(nTrackId, "", 200);
            nextTitle = sanitizeServiceText(nTitle, "", 200);
            nextArtist = sanitizeServiceText(nArtist, "", 200);
            nextAlbum = sanitizeServiceText(nAlbum, "Soundway", 200);
            nextArtworkUrl = sanitizeServiceArtworkUrl(nArtwork);
            nextStreamUrl = nStream.trim();
            nextDurationMs = nDur;
            nextLanguageBucket = sanitizeServiceText(nLangBucket, "", 48);
            nextSubRegion = sanitizeServiceText(nSubReg, "", 48);
            nextSubGenre = sanitizeServiceText(nSubGen, "", 64);
            nextFormatMode = sanitizeServiceText(nFmtMode, "", 48);
            String nHeaders = intent.getStringExtra(EXTRA_NEXT_HEADERS);
            if (nHeaders != null && !nHeaders.trim().isEmpty()) {
                applyNextStreamHeadersJson(nHeaders);
            }
            addToNativeRecentPool(
                nextTrackId,
                nextTitle,
                nextArtist,
                nextAlbum,
                nextArtworkUrl,
                nextStreamUrl,
                nextDurationMs,
                nextStreamHeaders,
                nextLanguageBucket,
                nextSubRegion,
                nextSubGenre,
                nextFormatMode
            );
        } else if (!(takeoverActive || isTransitioning)
                && intent.hasExtra(EXTRA_NEXT_STREAM_URL)
                && (nStream == null || nStream.trim().isEmpty())
                && (nTrackId == null || nTrackId.trim().isEmpty())
                && (nTitle == null || nTitle.trim().isEmpty())
                && upNextQueue.isEmpty()) {
            nextTrackId = "";
            nextTitle = "";
            nextArtist = "";
            nextAlbum = "Soundway";
            nextArtworkUrl = "";
            nextStreamUrl = "";
            nextDurationMs = 0L;
            nextLanguageBucket = "";
            nextSubRegion = "";
            nextSubGenre = "";
            nextFormatMode = "";
            nextStreamHeaders.clear();
        } else if (nTitle != null && !nTitle.isEmpty() && !isValidStreamUrl(nextStreamUrl)) {
            nextTrackId = sanitizeServiceText(nTrackId, "", 200);
            nextTitle = sanitizeServiceText(nTitle, "", 200);
            nextArtist = sanitizeServiceText(nArtist, "", 200);
            nextAlbum = sanitizeServiceText(nAlbum, "Soundway", 200);
            nextArtworkUrl = sanitizeServiceArtworkUrl(nArtwork);
            nextDurationMs = nDur;
            if (nLangBucket != null && !nLangBucket.trim().isEmpty()) {
                nextLanguageBucket = sanitizeServiceText(nLangBucket, "", 48);
            }
            if (nSubReg != null && !nSubReg.trim().isEmpty()) {
                nextSubRegion = sanitizeServiceText(nSubReg, "", 48);
            }
            if (nSubGen != null && !nSubGen.trim().isEmpty()) {
                nextSubGenre = sanitizeServiceText(nSubGen, "", 64);
            }
            if (nFmtMode != null && !nFmtMode.trim().isEmpty()) {
                nextFormatMode = sanitizeServiceText(nFmtMode, "", 48);
            }
        }

        persistCurrentTrackState();

        boolean loadingChanged = false;
        boolean pauseFlagChanged = false;
        if (!(takeoverActive || isTransitioning)) {
            boolean wasLoading = isLoading;
            boolean wasUserPaused = userExplicitlyPaused;
            isPlaying = playing;
            if (isPlaying) {
                userExplicitlyPaused = false;
                playbackWanted = true;
                waitingForNetwork = false;
                if (isValidStreamUrl(nextSafeStream) || positionMs > 0L) {
                    isLoading = false;
                    playbackState = PlaybackState.PLAYING;
                }
                acquireLocks();
                requestAudioFocus();
            } else if (!waitingForNetwork) {
                isLoading = false;
                playbackWanted = false;
                userExplicitlyPaused = true;
                playbackState = PlaybackState.PAUSED;
                releaseLocks();
                stopGameWatchdog();
                cancelAutoCollapseTimer();
            }
            loadingChanged = wasLoading != isLoading;
            pauseFlagChanged = wasUserPaused != userExplicitlyPaused;
        }

        if (!foregroundStarted && (isPlaying || playbackWanted || takeoverActive || isTransitioning || isValidStreamUrl(nextSafeStream))) {
            ensureForegroundStarted();
        } else if (!foregroundStarted && !isPlaying && !playbackWanted && !takeoverActive && !isTransitioning && "Soundway".equals(currentTitle)) {
            stopSelf();
            return;
        }

        boolean shouldRebuildNotification = trackChanged || stateChanged || lineChanged || loadingChanged || pauseFlagChanged;
        updateMediaSession(shouldRebuildNotification);
        if (shouldRebuildNotification && foregroundStarted && notificationManager != null) {
            try {
                Notification notif = buildNotification();
                if (notif != null) {
                    notificationManager.notify(NOTIFICATION_ID, notif);
                }
            } catch (Throwable ignored) {}
        }
        loadArtworkAsyncIfNeeded(currentArtworkUrl);
        updateOutsideAppOverlay();
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        super.onTaskRemoved(rootIntent);
        // Keep music playing in background when user locks screen or OEM ROM trims the activity task
        boolean shouldKeepAlive =
            !isShuttingDown
                && !userExplicitlyPaused
                && (hasActivePlaybackSession()
                    || playbackWanted
                    || isPlaying
                    || isLoading
                    || isTransitioning
                    || waitingForNetwork);
        if (shouldKeepAlive) {
            try {
                acquireLocks();
                if (!foregroundStarted) {
                    ensureForegroundStarted();
                }
                updateMediaSessionAndNotification();
            } catch (Throwable ignored) {}
            return;
        }
        try {
            isShuttingDown = true;
            playbackWanted = false;
            userExplicitlyPaused = true;
            waitingForNetwork = false;
            activeTrack = null;
            takeoverActive = false;
            isPlaying = false;
            isLoading = false;
            activeTrackId = "";
            currentTitle = "Soundway";
            currentLyricLine = "";
            nextLyricLine = "";
            currentLyricWord = "";
            currentLanguageBucket = "";
            currentSubRegion = "";
            currentSubGenre = "";
            currentFormatMode = "";
            nextTrackId = "";
            nextStreamUrl = "";
            nextLanguageBucket = "";
            nextSubRegion = "";
            nextSubGenre = "";
            nextFormatMode = "";
            upNextQueue.clear();
            prevTrackHistory.clear();
            nativeRecentPool.clear();
            recentNativeArtistKeys.clear();
            pendingPlaySlot.set(null);
            releaseWarmIdlePlayerAsync();
            releasePrePreparedPlayerAsync();
            cancelPrepareTimeout();
            cancelAdvanceTimeout();
            cancelVolumeRamp();
            cancelAutoCollapseTimer();
            autoCollapseHandler.removeCallbacksAndMessages(null);
            if (islandAnim != null) {
                try {
                    islandAnim.cancel();
                } catch (Throwable ignored) {}
                islandAnim = null;
            }
            stopPositionTicker();
            stopGameWatchdog();
            unregisterScreenStateReceiver();
            unregisterNetworkCallbackSafely();
            abortAllNetworkOperations();
            stopNativeTakeoverPlayer();
            removeOutsideAppOverlay();
            releaseLocks();
            abandonAudioFocus();
            if (mediaSession != null) {
                try {
                    mediaSession.setActive(false);
                    mediaSession.release();
                } catch (Throwable ignored) {}
                mediaSession = null;
            }
            if (notificationManager != null) {
                try {
                    notificationManager.cancel(NOTIFICATION_ID);
                } catch (Throwable ignored) {}
            }
            try {
                ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
            } catch (Throwable ignored) {
                try {
                    stopForeground(true);
                } catch (Throwable ignored2) {}
            }
            foregroundStarted = false;
            mainHandler.removeCallbacksAndMessages(null);
            try {
                artworkExecutor.shutdownNow();
            } catch (Throwable ignored) {}
            try {
                playbackExecutor.shutdownNow();
            } catch (Throwable ignored) {}
            try {
                audioProxyExecutor.shutdownNow();
            } catch (Throwable ignored) {}
            try {
                socketKillerExecutor.shutdownNow();
            } catch (Throwable ignored) {}
            try {
                releaseExecutor.shutdownNow();
            } catch (Throwable ignored) {}
            stopSelf();
        } catch (Throwable ignored) {}
    }

    private void cancelNativeSkipDebounce() {
        if (nativeSkipDebounceRunnable != null) {
            mainHandler.removeCallbacks(nativeSkipDebounceRunnable);
            nativeSkipDebounceRunnable = null;
        }
        pendingNativeSkipTarget.set(null);
    }

    private void applyFrameZeroMetadataForNativeSkip(QueuedTrackMeta target, boolean isPrevious) {
        if (target == null) return;
        synchronized (playerLock) {
            isTransitioning = true;
            isLoading = true;
            isBuffering = true;
            isPlaying = true;
            playbackWanted = true;
            userExplicitlyPaused = false;
            waitingForNetwork = false;
            nativeAdvanceConfirmed = false;
            lastKnownPositionMs = 0L;
            lastPositionMs = 0L;
            pendingSeekMs = 0L;
            pendingSeekTrackId = "";
            playbackBaselinePosMs = 0L;
            lastTickPosMs = -1L;
            lastNativeSeekTargetMs = -1L;
            lastNativeSeekAtElapsed = 0L;
            consecutiveErrorSkips = 0;
            stalledDurationMs = 0L;
            activeTrackStallRetries = 0;
            if (isPrevious) {
                pushOutgoingToFrontOfUpNextQueue();
            } else {
                recordNativePlayedTrack(activeTrackId, currentTitle, currentArtist);
                pushNativePrevHistory();
            }
            activePlaySessionId = Math.max(activePlaySessionId + 1L, ++nativePlayerSeq);
            activeNativeSessionId = activePlaySessionId;
            activeTrackId = sanitizeServiceText(target.trackId, "", 200);
            currentTitle = sanitizeServiceText(target.title, "Soundway", 200);
            currentArtist = sanitizeServiceText(target.artist, "Pemutar Musik", 200);
            currentAlbum = sanitizeServiceText(target.album, "Soundway", 200);
            currentArtworkUrl = sanitizeServiceArtworkUrl(target.artworkUrl);
            currentLanguageBucket = sanitizeServiceText(target.languageBucket, "", 48);
            currentSubRegion = sanitizeServiceText(target.subRegion, "", 48);
            currentSubGenre = sanitizeServiceText(target.subGenre, "", 64);
            currentFormatMode = sanitizeServiceText(target.formatMode, "", 48);
            if (!isPrevious) {
                recordNativePlayedTrack(activeTrackId, currentTitle, currentArtist);
            }
            cachedArtworkBitmap = defaultLauncherBitmap;
            loadedArtworkUrl = "";
            currentStreamUrl = target.streamUrl != null ? target.streamUrl.trim() : "";
            currentDurationMs = Math.max(0L, target.durationMs);
            currentLyricLine = "";
            nextLyricLine = "";
            currentLyricWord = "";
            lastPositionSyncedAtElapsed = SystemClock.elapsedRealtime();
            playbackState = PlaybackState.LOADING;
        }
        updateMediaSessionAndNotification();
        updateOutsideAppOverlay();
        emitTrackChangedToBridge();
        emitTrackAdvancedToBridge(isPrevious);
        emitStateToBridge("LOADING", null);
    }

    @Nullable
    private QueuedTrackMeta popNextTrackMetaForNativeSkip() {
        nextStreamUrl = "";
        if (!upNextQueue.isEmpty()) {
            promoteNextFromUpNextQueue();
        }
        if (!isValidStreamUrl(nextStreamUrl)) {
            promoteNextFromRecentPool();
        }
        if (!isValidStreamUrl(nextStreamUrl)) {
            return null;
        }
        QueuedTrackMeta target = new QueuedTrackMeta(
            nextTrackId,
            nextTitle,
            nextArtist,
            nextAlbum,
            nextArtworkUrl,
            nextStreamUrl,
            nextDurationMs,
            nextStreamHeaders,
            null,
            "",
            nextLanguageBucket,
            nextSubRegion,
            nextSubGenre,
            nextFormatMode
        );
        nextTrackId = "";
        nextTitle = "";
        nextArtist = "";
        nextAlbum = "Soundway";
        nextArtworkUrl = "";
        nextStreamUrl = "";
        nextDurationMs = 0L;
        nextLanguageBucket = "";
        nextSubRegion = "";
        nextSubGenre = "";
        nextFormatMode = "";
        nextStreamHeaders.clear();
        if (!upNextQueue.isEmpty()) {
            QueuedTrackMeta head = upNextQueue.get(0);
            if (head != null
                    && ((!target.trackId.isEmpty() && TextUtils.equals(head.trackId, target.trackId))
                        || TextUtils.equals(head.streamUrl, target.streamUrl))) {
                upNextQueue.remove(0);
                target = new QueuedTrackMeta(
                    target.trackId,
                    target.title,
                    target.artist,
                    target.album,
                    target.artworkUrl,
                    target.streamUrl,
                    target.durationMs,
                    target.headers,
                    head.backupUrls != null ? head.backupUrls : target.backupUrls,
                    head.userAgent != null ? head.userAgent : target.userAgent,
                    !target.languageBucket.isEmpty() ? target.languageBucket : head.languageBucket,
                    !target.subRegion.isEmpty() ? target.subRegion : head.subRegion,
                    !target.subGenre.isEmpty() ? target.subGenre : head.subGenre,
                    !target.formatMode.isEmpty() ? target.formatMode : head.formatMode
                );
            }
        }
        return target;
    }

    private void scheduleCoalescedNativeSkip(QueuedTrackMeta target, boolean isPrevious) {
        pendingNativeSkipTarget.set(target);
        pendingNativeSkipIsPrevious = isPrevious;
        if (nativeSkipDebounceRunnable != null) {
            mainHandler.removeCallbacks(nativeSkipDebounceRunnable);
        }
        final long expectedGen = nativePlayGeneration.get();
        nativeSkipDebounceRunnable = () -> {
            nativeSkipDebounceRunnable = null;
            if (isShuttingDown || expectedGen != nativePlayGeneration.get() || userExplicitlyPaused) {
                return;
            }
            QueuedTrackMeta finalTarget = pendingNativeSkipTarget.getAndSet(null);
            if (finalTarget == null || !isValidStreamUrl(finalTarget.streamUrl)) {
                return;
            }
            boolean finalIsPrev = pendingNativeSkipIsPrevious;
            acquireLocks();
            ensureForegroundStarted();
            persistCurrentTrackState();
            addToNativeRecentPool(
                activeTrackId,
                currentTitle,
                currentArtist,
                currentAlbum,
                currentArtworkUrl,
                finalTarget.streamUrl,
                currentDurationMs,
                finalTarget.headers,
                currentLanguageBucket,
                currentSubRegion,
                currentSubGenre,
                currentFormatMode,
                finalTarget.mood,
                finalTarget.energyLevel,
                finalTarget.smartScore
            );
            recordRecentNativeArtist(currentArtist);
            synchronized (playerLock) {
                currentStreamHeaders.clear();
                if (!finalTarget.headers.isEmpty()) {
                    currentStreamHeaders.putAll(finalTarget.headers);
                }
                currentStreamUserAgent = finalTarget.userAgent != null ? finalTarget.userAgent : "";
                streamCandidates.clear();
                streamCandidates.add(finalTarget.streamUrl.trim());
                if (finalTarget.backupUrls != null) {
                    for (String backup : finalTarget.backupUrls) {
                        if (isValidStreamUrl(backup) && !streamCandidates.contains(backup.trim())) {
                            streamCandidates.add(backup.trim());
                        }
                    }
                }
                currentCandidateIndex = 0;
            }
            startNativeTakeoverPlayer(finalTarget.streamUrl.trim(), 0L, activePlaySessionId, activeTrackId);
            loadArtworkAsyncIfNeeded(currentArtworkUrl);
            if (!finalIsPrev && upNextQueue.size() < 4) {
                emitQueueRefillRequest("low_queue");
            }
            if (!finalIsPrev && !upNextQueue.isEmpty()) {
                promoteNextFromUpNextQueue();
            }
        };
        mainHandler.postDelayed(nativeSkipDebounceRunnable, NATIVE_SKIP_COALESCE_DELAY_MS);
    }

    private void togglePlayPause() {
        if ((isPlaying || isTransitioning) && !userExplicitlyPaused) {
            handleUserPauseAction();
        } else {
            handleUserPlayAction();
        }
    }

    private void skipNext(String source) {
        String safeSource = sanitizeServiceText(source, "notification", 64);
        long nowElapsed = SystemClock.elapsedRealtime();
        boolean isBurstTap = (nowElapsed - lastNativeSkipTapElapsedMs) < NATIVE_SKIP_BURST_WINDOW_MS;
        lastNativeSkipTapElapsedMs = nowElapsed;

        activeActionSource = safeSource;
        cancelEmptyQueueHoldTimeout();
        cancelPrepareTimeout();
        cancelAdvanceTimeout();
        cancelStartVerification();
        pendingAutoAdvanceOnRefill = false;
        stopPositionTicker();
        pendingPlaySlot.set(null);
        nativePlayGeneration.incrementAndGet();
        if (isBurstTap) {
            releasePrePreparedPlayerAsync();
        }
        detachAndReleasePlayerAsync();
        acquireLocks();
        ensureForegroundStarted();
        recordNativePlayedTrack(activeTrackId, currentTitle, currentArtist);

        QueuedTrackMeta target = popNextTrackMetaForNativeSkip();
        if (target != null) {
            if (isBurstTap) {
                applyFrameZeroMetadataForNativeSkip(target, false);
                scheduleCoalescedNativeSkip(target, false);
                return;
            }
            cancelNativeSkipDebounce();
            advanceToTrackNatively(target, false);
            if (!upNextQueue.isEmpty()) {
                promoteNextFromUpNextQueue();
            }
            if (upNextQueue.size() < 4) {
                emitQueueRefillRequest("low_queue");
            }
            return;
        }
        cancelNativeSkipDebounce();
        synchronized (playerLock) {
            isTransitioning = true;
            isLoading = true;
            isBuffering = true;
            isPlaying = true;
            playbackWanted = true;
            userExplicitlyPaused = false;
            waitingForNetwork = false;
            nativeAdvanceConfirmed = false;
            lastKnownPositionMs = 0L;
            lastPositionMs = 0L;
            pendingSeekMs = 0L;
            pendingSeekTrackId = "";
            playbackBaselinePosMs = 0L;
            lastTickPosMs = -1L;
            lastNativeSeekTargetMs = -1L;
            lastNativeSeekAtElapsed = 0L;
            consecutiveErrorSkips = 0;
            stalledDurationMs = 0L;
            activeTrackStallRetries = 0;
            playbackState = PlaybackState.LOADING;
        }
        updateMediaSessionAndNotification();
        updateOutsideAppOverlay();
        emitStateToBridge("LOADING", null);
        emitQueueRefillRequest("queue_empty");
        if (hasActiveActionListeners()) {
            dispatchMediaAction("next", 0L);
        }
    }

    private void skipPrevious(String source) {
        String safeSource = sanitizeServiceText(source, "notification", 64);
        long nowElapsed = SystemClock.elapsedRealtime();
        boolean isBurstTap = (nowElapsed - lastNativeSkipTapElapsedMs) < NATIVE_SKIP_BURST_WINDOW_MS;
        lastNativeSkipTapElapsedMs = nowElapsed;
        long curPosMs = Math.max(0L, estimatedPositionMs());
        if (!isBurstTap && curPosMs > 4000L && (nowElapsed - lastPrevTapElapsedMs) > 2000L) {
            lastPrevTapElapsedMs = nowElapsed;
            if (takeoverActive && nativePlayer != null) {
                handleUserSeekAction(0L, false);
                return;
            }
            if (hasActiveActionListeners()) {
                dispatchMediaAction("prev", 0L);
                return;
            }
        }
        lastPrevTapElapsedMs = 0L;

        QueuedTrackMeta prev = null;
        while (!prevTrackHistory.isEmpty()) {
            QueuedTrackMeta candidate = prevTrackHistory.remove(prevTrackHistory.size() - 1);
            if (candidate == null || !isValidStreamUrl(candidate.streamUrl)) {
                continue;
            }
            if (!activeTrackId.isEmpty() && TextUtils.equals(candidate.trackId, activeTrackId)) {
                continue;
            }
            if (activeTrackId.isEmpty() && !currentStreamUrl.isEmpty() && TextUtils.equals(candidate.streamUrl, currentStreamUrl)) {
                continue;
            }
            prev = candidate;
            break;
        }
        if (prev != null) {
            activeActionSource = safeSource;
            cancelEmptyQueueHoldTimeout();
            cancelPrepareTimeout();
            cancelAdvanceTimeout();
            cancelStartVerification();
            pendingAutoAdvanceOnRefill = false;
            stopPositionTicker();
            pendingPlaySlot.set(null);
            nativePlayGeneration.incrementAndGet();
            if (isBurstTap) {
                releasePrePreparedPlayerAsync();
            }
            detachAndReleasePlayerAsync();
            acquireLocks();
            ensureForegroundStarted();
            if (isBurstTap) {
                applyFrameZeroMetadataForNativeSkip(prev, true);
                scheduleCoalescedNativeSkip(prev, true);
                return;
            }
            cancelNativeSkipDebounce();
            advanceToTrackNatively(prev, true);
            return;
        }
        cancelNativeSkipDebounce();
        if (takeoverActive && nativePlayer != null && nativePlayerPrepared && !hasActiveActionListeners()) {
            handleUserSeekAction(0L, false);
            return;
        }
        if (hasActiveActionListeners()) {
            activeActionSource = safeSource;
            stopPositionTicker();
            pendingPlaySlot.set(null);
            nativePlayGeneration.incrementAndGet();
            detachAndReleasePlayerAsync();
            synchronized (playerLock) {
                isTransitioning = true;
                isLoading = true;
                isBuffering = true;
                isPlaying = true;
                playbackWanted = true;
                userExplicitlyPaused = false;
                nativeAdvanceConfirmed = false;
                lastKnownPositionMs = 0L;
                lastPositionMs = 0L;
                playbackBaselinePosMs = 0L;
                lastTickPosMs = -1L;
                playbackState = PlaybackState.LOADING;
            }
            updateMediaSessionAndNotification();
            updateOutsideAppOverlay();
            emitStateToBridge("LOADING", null);
            dispatchMediaAction("prev", 0L);
        }
    }

    private void handleUserPlayAction() {
        lastNativeUserToggleElapsed = SystemClock.elapsedRealtime();
        userExplicitlyPaused = false;
        waitingForNetwork = false;
        stalledDurationMs = 0L;
        consecutiveErrorSkips = 0;
        playbackWanted = true;
        isDucked = false;
        acquireLocks();
        MediaPlayer mpSnapshot;
        boolean preparedSnapshot;
        synchronized (playerLock) {
            mpSnapshot = nativePlayer;
            preparedSnapshot = nativePlayerPrepared;
        }
        if (takeoverActive && mpSnapshot != null && preparedSnapshot) {
            requestAudioFocus();
            try {
                cancelVolumeRamp();
                float audibleVol = currentVolume > 0.01f ? Math.min(1.0f, currentVolume) : 1.0f;
                currentVolume = audibleVol;
                mpSnapshot.setVolume(audibleVol, audibleVol);
                if (!mpSnapshot.isPlaying()) {
                    mpSnapshot.start();
                }
                mpSnapshot.setVolume(audibleVol, audibleVol);
                playbackStartedAtElapsed = SystemClock.elapsedRealtime();
                isTransitioning = false;
                isBuffering = false;
                if (nativeAdvanceConfirmed) {
                    isPlaying = true;
                    isLoading = false;
                    lastPositionSyncedAtElapsed = SystemClock.elapsedRealtime();
                    acquireLocks();
                    updateMediaSessionAndNotification();
                    updateOutsideAppOverlay();
                    emitStateToBridge("PLAYING", null);
                    startPositionTicker();
                } else {
                    playbackBaselinePosMs = safeGetNativePosition();
                    isPlaying = true;
                    isLoading = false;
                    lastPositionSyncedAtElapsed = SystemClock.elapsedRealtime();
                    acquireLocks();
                    updateMediaSessionAndNotification();
                    updateOutsideAppOverlay();
                    emitStateToBridge("PLAYING", null);
                    startPositionTicker();
                    scheduleAdvanceTimeout(nativePlayerSeq, activeNativeSessionId, activeTrackId, mpSnapshot, playbackBaselinePosMs);
                }
            } catch (Throwable startEx) {
                synchronized (playerLock) {
                    nativePlayerPrepared = false;
                }
                releaseNativePlayerOnly();
                if (isValidStreamUrl(currentStreamUrl)) {
                    startNativeTakeoverPlayer(
                        currentStreamUrl,
                        Math.max(lastKnownPositionMs, lastPositionMs),
                        activePlaySessionId,
                        activeTrackId
                    );
                }
            }
            dispatchMediaAction("play", 0L);
            return;
        }

        boolean html5Controlled = !takeoverActive
            && !isTransitioning
            && ("html5".equals(currentEngineMode) || hasActiveActionListeners());
        if (html5Controlled) {
            requestAudioFocus();
            isPlaying = true;
            isLoading = false;
            lastPositionSyncedAtElapsed = SystemClock.elapsedRealtime();
            acquireLocks();
            updateMediaSessionAndNotification();
            updateOutsideAppOverlay();
            dispatchMediaAction("play", 0L);
            return;
        }

        if (isValidStreamUrl(currentStreamUrl)) {
            startNativeTakeoverPlayer(
                currentStreamUrl,
                Math.max(lastKnownPositionMs, estimatedPositionMs()),
                activePlaySessionId,
                activeTrackId
            );
        }
        dispatchMediaAction("play", 0L);
    }

    private void pauseNativeFromBridge() {
        cancelPrepareTimeout();
        cancelAdvanceTimeout();
        cancelStartVerification();
        cancelEmptyQueueHoldTimeout();
        cancelVolumeRamp();
        cancelAutoCollapseTimer();
        stopGameWatchdog();
        isDucked = false;
        isTransitioning = false;
        pendingAutoAdvanceOnRefill = false;
        userExplicitlyPaused = true;
        waitingForNetwork = false;
        playbackWanted = false;
        playbackStartedAtElapsed = 0L;
        isPlaying = false;
        isLoading = false;
        stopPositionTicker();
        final MediaPlayer targetMp;
        final boolean targetPrepared;
        synchronized (playerLock) {
            targetMp = nativePlayer;
            targetPrepared = nativePlayerPrepared;
        }
        if (targetMp != null && targetPrepared) {
            try {
                lastPositionMs = safeGetNativePosition();
                lastKnownPositionMs = Math.max(lastKnownPositionMs, lastPositionMs);
                lastPositionSyncedAtElapsed = SystemClock.elapsedRealtime();
                if (targetMp.isPlaying()) {
                    targetMp.pause();
                }
                float audibleVol = currentVolume > 0.01f ? Math.min(1.0f, currentVolume) : 1.0f;
                targetMp.setVolume(audibleVol, audibleVol);
            } catch (Exception ignored) {}
        } else if (targetMp != null) {
            detachAndReleasePlayerAsync();
        }
        releaseLocks();
        releasePrePreparedPlayerAsync();
        updateMediaSessionAndNotification();
        updateOutsideAppOverlay();
    }

    private void handleUserPauseAction() {
        lastNativeUserToggleElapsed = SystemClock.elapsedRealtime();
        userExplicitlyPaused = true;
        waitingForNetwork = false;
        playbackWanted = false;
        isTransitioning = false;
        pendingAutoAdvanceOnRefill = false;
        cancelEmptyQueueHoldTimeout();
        cancelAutoCollapseTimer();
        stopGameWatchdog();
        if (takeoverActive) {
            pauseNativeTakeoverPlayback();
        } else {
            isPlaying = false;
            isLoading = false;
            lastPositionMs = estimatedPositionMs();
            lastKnownPositionMs = Math.max(lastKnownPositionMs, lastPositionMs);
            lastPositionSyncedAtElapsed = SystemClock.elapsedRealtime();
            releaseLocks();
            updateMediaSessionAndNotification();
            updateOutsideAppOverlay();
            emitStateToBridge("PAUSED", null);
        }
        dispatchMediaAction("pause", 0L);
    }

    private void handleUserNextAction() {
        skipNext("notification");
    }

    private void handleUserPrevAction() {
        skipPrevious("notification");
    }

    private void handleUserSeekAction(long positionMs) {
        handleUserSeekAction(positionMs, false);
    }

    private void handleUserSeekAction(long positionMs, boolean fromBridge) {
        long clampedMs = Math.max(0L, positionMs);
        if (currentDurationMs > 1000L && clampedMs >= currentDurationMs - 500L) {
            clampedMs = Math.max(0L, currentDurationMs - 500L);
        }
        long nowElapsed = SystemClock.elapsedRealtime();
        boolean soughtImmediately = false;
        boolean deferredSeek = false;
        synchronized (playerLock) {
            lastPositionMs = clampedMs;
            lastKnownPositionMs = clampedMs;
            playbackBaselinePosMs = clampedMs;
            lastTickPosMs = clampedMs;
            lastPositionSyncedAtElapsed = nowElapsed;
            lastNativeSeekTargetMs = clampedMs;
            lastNativeSeekAtElapsed = nowElapsed;
            if (takeoverActive && nativePlayer != null && nativePlayerPrepared) {
                try {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        try {
                            nativePlayer.seekTo(clampedMs, MediaPlayer.SEEK_CLOSEST);
                        } catch (Throwable seekModeEx) {
                            nativePlayer.seekTo((int) Math.min(Integer.MAX_VALUE, clampedMs));
                        }
                    } else {
                        nativePlayer.seekTo((int) Math.min(Integer.MAX_VALUE, clampedMs));
                    }
                    pendingSeekMs = 0L;
                    pendingSeekTrackId = "";
                    soughtImmediately = true;
                } catch (Throwable ignored) {}
            } else if (nativePlayer != null && !nativePlayerPrepared) {
                pendingSeekMs = clampedMs;
                pendingSeekTrackId = activeTrackId;
                deferredSeek = true;
            }
        }
        if (soughtImmediately) {
            updateMediaSessionAndNotification();
            updateOutsideAppOverlay();
            emitStateToBridge(isPlaying ? "PLAYING" : "PAUSED", null);
            if (isPlaying && playbackWanted && !userExplicitlyPaused) {
                startPositionTicker();
            }
            if (!fromBridge) {
                dispatchMediaAction("seekTo", clampedMs);
            }
            return;
        }
        if (deferredSeek) {
            updateMediaSessionAndNotification();
            updateOutsideAppOverlay();
            emitStateToBridge(isLoading ? "LOADING" : (isPlaying ? "PLAYING" : "PAUSED"), null);
            if (!fromBridge) {
                dispatchMediaAction("seekTo", clampedMs);
            }
            return;
        }
        pendingSeekMs = clampedMs;
        pendingSeekTrackId = activeTrackId;
        updateMediaSession(false);
        if (!fromBridge) {
            dispatchMediaAction("seekTo", clampedMs);
        }
    }

    private void handleUserStopAction() {
        try {
            playbackWanted = false;
            userExplicitlyPaused = true;
            waitingForNetwork = false;
            activeTrack = null;
            dispatchMediaAction("stop", 0L);
            abortAllNetworkOperations();
            stopNativeTakeoverPlayer();
            removeOutsideAppOverlay();
            stopForegroundAndSelf();
        } catch (Throwable ignored) {}
    }

    private void cancelVolumeRamp() {
        volumeRampToken++;
        Runnable runCancel = () -> {
            try {
                if (volumeRampAnimator != null) {
                    volumeRampAnimator.cancel();
                    volumeRampAnimator = null;
                }
            } catch (Throwable ignored) {}
        };
        if (Looper.myLooper() == Looper.getMainLooper()) {
            runCancel.run();
        } else {
            mainHandler.post(runCancel);
        }
    }

    private void rampNativeVolume(
        final MediaPlayer targetMp,
        final float fromFactor,
        final float toFactor,
        final long durationMs,
        final boolean cubicOut,
        @Nullable final Runnable onComplete
    ) {
        final long rampToken = ++volumeRampToken;
        Runnable startRamp = () -> {
            try {
                if (rampToken != volumeRampToken) {
                    return;
                }
                if (volumeRampAnimator != null) {
                    volumeRampAnimator.cancel();
                    volumeRampAnimator = null;
                }
                if (targetMp == null) {
                    if (onComplete != null) onComplete.run();
                    return;
                }
                if (durationMs <= 0L || Math.abs(toFactor - fromFactor) < 0.005f) {
                    try {
                        float v = Math.max(0f, Math.min(1f, toFactor * currentVolume));
                        targetMp.setVolume(v, v);
                    } catch (Exception ignored) {}
                    if (onComplete != null) onComplete.run();
                    return;
                }
                ValueAnimator anim = ValueAnimator.ofFloat(fromFactor, toFactor);
                anim.setDuration(durationMs);
                if (cubicOut) {
                    anim.setInterpolator(input -> {
                        float inv = 1f - input;
                        return 1f - (inv * inv * inv);
                    });
                }
                anim.addUpdateListener(a -> {
                    try {
                        if (rampToken != volumeRampToken || targetMp != nativePlayer) {
                            a.cancel();
                            return;
                        }
                        float factor = (float) a.getAnimatedValue();
                        float v = Math.max(0f, Math.min(1f, factor * currentVolume));
                        targetMp.setVolume(v, v);
                    } catch (Throwable ignored) {}
                });
                anim.addListener(new AnimatorListenerAdapter() {
                    private boolean wasCancelled = false;

                    @Override
                    public void onAnimationCancel(Animator animation) {
                        wasCancelled = true;
                    }

                    @Override
                    public void onAnimationEnd(Animator animation) {
                        try {
                            if (volumeRampAnimator == animation) {
                                volumeRampAnimator = null;
                            }
                            if (!wasCancelled && rampToken == volumeRampToken && onComplete != null) {
                                onComplete.run();
                            }
                        } catch (Throwable ignored) {}
                    }
                });
                volumeRampAnimator = anim;
                anim.start();
            } catch (Throwable ignored) {}
        };
        if (Looper.myLooper() == Looper.getMainLooper()) {
            startRamp.run();
        } else {
            mainHandler.post(startRamp);
        }
    }

    private void fadeOutAndReleaseMediaPlayer(@Nullable final MediaPlayer outgoingMp) {
        if (outgoingMp == null) return;
        Runnable runFade = () -> {
            try {
                ValueAnimator fade = ValueAnimator.ofFloat(1.0f, 0.0f);
                fade.setDuration(OUTGOING_FADE_MS);
                fade.addUpdateListener(a -> {
                    try {
                        float factor = (float) a.getAnimatedValue();
                        float v = Math.max(0f, Math.min(1f, factor * currentVolume));
                        outgoingMp.setVolume(v, v);
                    } catch (Throwable ignored) {}
                });
                fade.addListener(new AnimatorListenerAdapter() {
                    @Override
                    public void onAnimationEnd(Animator animation) {
                        resettingDepth.incrementAndGet();
                        try {
                            try {
                                if (outgoingMp.isPlaying()) outgoingMp.stop();
                            } catch (Throwable ignored) {}
                            try {
                                outgoingMp.reset();
                            } catch (Throwable ignored) {}
                            try {
                                outgoingMp.release();
                            } catch (Throwable ignored) {}
                        } finally {
                            resettingDepth.decrementAndGet();
                        }
                    }
                });
                fade.start();
            } catch (Throwable ignored) {
                try {
                    outgoingMp.release();
                } catch (Throwable ignored2) {}
            }
        };
        if (Looper.myLooper() == Looper.getMainLooper()) {
            runFade.run();
        } else {
            mainHandler.post(runFade);
        }
    }

    private void applyVolume(float volume) {
        cancelVolumeRamp();
        isDucked = false;
        currentVolume = Math.max(0f, Math.min(1f, volume));
        if (nativePlayer != null) {
            try {
                nativePlayer.setVolume(currentVolume, currentVolume);
            } catch (Throwable ignored) {}
        }
    }

    private void applySpeed(float speed) {
        float previousSpeed = currentSpeed;
        currentSpeed = speed > 0.25f && speed <= 3.0f ? speed : 1.0f;
        if (nativePlayer != null
                && nativePlayerPrepared
                && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                && (Math.abs(currentSpeed - 1.0f) > 0.01f || Math.abs(previousSpeed - 1.0f) > 0.01f)) {
            try {
                boolean wasPlaying = nativePlayer.isPlaying();
                PlaybackParams params = nativePlayer.getPlaybackParams();
                if (params != null) {
                    params.setSpeed(currentSpeed);
                    if (Math.abs(currentSpeed - 1.0f) <= 0.01f) {
                        params.setPitch(1.0f);
                    }
                    nativePlayer.setPlaybackParams(params);
                }
                if (!wasPlaying && !playbackWanted && nativePlayer.isPlaying()) {
                    nativePlayer.pause();
                }
            } catch (Throwable ignored) {}
        }
        updateMediaSession(false);
    }

    private void applyLyricLine(String lyric, String nextLyric, String lyricWord) {
        String clean = sanitizeServiceText(lyric, "", 200);
        String cleanNext = sanitizeServiceText(nextLyric, "", 200);
        String cleanWord = sanitizeServiceText(lyricWord, "", 200);
        boolean lineChanged = !clean.equals(currentLyricLine) || !cleanNext.equals(nextLyricLine);
        boolean wordChanged = !cleanWord.equals(currentLyricWord);
        if (!lineChanged && !wordChanged) return;
        currentLyricLine = clean;
        nextLyricLine = cleanNext;
        currentLyricWord = cleanWord;
        if (lineChanged) {
            updateMediaSession(true);
            if (foregroundStarted && notificationManager != null) {
                try {
                    Notification notif = buildNotification();
                    if (notif != null) {
                        notificationManager.notify(NOTIFICATION_ID, notif);
                    }
                } catch (Throwable ignored) {}
            }
        }
        updateOutsideAppOverlay();
    }

    private void applyIslandOffsetDp(int offsetDp) {
        int clamped = clampIslandOffsetDp(offsetDp);
        islandOffsetDp = clamped;
        try {
            SharedPreferences prefs = getSharedPreferences(
                SoundwayBootReceiver.PREFS_NAME,
                Context.MODE_PRIVATE
            );
            prefs.edit().putInt(SoundwayBootReceiver.KEY_ISLAND_FINE_OFFSET_DP, clamped).apply();
        } catch (Exception ignored) {}
        Runnable updateLayout = () -> {
            try {
                if (!canDrawOverlayPermission()
                        || windowManager == null
                        || !overlayAttached
                        || islandRootContainer == null
                        || !islandRootContainer.isAttachedToWindow()) {
                    return;
                }
                WindowManager.LayoutParams rootLp = islandRootLp;
                if (rootLp == null && islandRootContainer.getLayoutParams() instanceof WindowManager.LayoutParams) {
                    rootLp = (WindowManager.LayoutParams) islandRootContainer.getLayoutParams();
                    islandRootLp = rootLp;
                }
                if (rootLp == null) {
                    return;
                }
                rootLp.y = resolveOverlayTopPx();
                try {
                    windowManager.updateViewLayout(islandRootContainer, rootLp);
                } catch (Throwable ignored) {}
            } catch (Throwable ignored) {}
        };
        if (Looper.myLooper() == Looper.getMainLooper()) {
            updateLayout.run();
        } else {
            mainHandler.post(updateLayout);
        }
    }

    private void applyIslandBounds(int widthDp, int heightDp, int topPx, int widthPx, int heightPx) {
        int clampedW = clampIslandWidthDp(widthDp);
        int clampedH = clampIslandHeightDp(heightDp);
        islandWidthDp = clampedW;
        islandHeightDp = clampedH;
        if (topPx > 0) islandSyncedTopPx = topPx;
        if (widthPx > 0) islandSyncedWidthPx = widthPx;
        if (heightPx > 0) islandSyncedHeightPx = heightPx;
        try {
            SharedPreferences prefs = getSharedPreferences(
                SoundwayBootReceiver.PREFS_NAME,
                Context.MODE_PRIVATE
            );
            prefs.edit()
                .putInt(KEY_ISLAND_WIDTH_DP, clampedW)
                .putInt(KEY_ISLAND_HEIGHT_DP, clampedH)
                .putInt(SoundwayBootReceiver.KEY_ISLAND_SYNCED_TOP_PX, islandSyncedTopPx)
                .putInt(SoundwayBootReceiver.KEY_ISLAND_SYNCED_WIDTH_PX, islandSyncedWidthPx)
                .putInt(SoundwayBootReceiver.KEY_ISLAND_SYNCED_HEIGHT_PX, islandSyncedHeightPx)
                .apply();
        } catch (Exception ignored) {}
        Runnable updateLayout = () -> {
            try {
                if (!canDrawOverlayPermission()
                        || windowManager == null
                        || !overlayAttached
                        || islandRootContainer == null
                        || !islandRootContainer.isAttachedToWindow()) {
                    return;
                }
                int nextWidthPx = resolveOverlayWidthPx();
                int nextHeightPx = resolveOverlayHeightPx();
                if (overlayPillView != null && overlayPillView.getLayoutParams() instanceof FrameLayout.LayoutParams) {
                    FrameLayout.LayoutParams pillLp = (FrameLayout.LayoutParams) overlayPillView.getLayoutParams();
                    if (pillLp.width != nextWidthPx || pillLp.height != nextHeightPx) {
                        pillLp.width = nextWidthPx;
                        pillLp.height = nextHeightPx;
                        overlayPillView.setLayoutParams(pillLp);
                    }
                }
                WindowManager.LayoutParams rootLp = islandRootLp;
                if (rootLp == null && islandRootContainer.getLayoutParams() instanceof WindowManager.LayoutParams) {
                    rootLp = (WindowManager.LayoutParams) islandRootContainer.getLayoutParams();
                    islandRootLp = rootLp;
                }
                if (rootLp == null) {
                    return;
                }
                rootLp.y = resolveOverlayTopPx();
                if (!isIslandExpanded && !expandedAttached && !isCollapsingIsland) {
                    rootLp.width = nextWidthPx;
                    rootLp.height = nextHeightPx;
                }
                try {
                    windowManager.updateViewLayout(islandRootContainer, rootLp);
                } catch (Throwable ignored) {}
            } catch (Throwable ignored) {}
        };
        if (Looper.myLooper() == Looper.getMainLooper()) {
            updateLayout.run();
        } else {
            mainHandler.post(updateLayout);
        }
    }

    private static int clampIslandOffsetDp(int rawDp) {
        return Math.max(MIN_ISLAND_OFFSET_DP, Math.min(MAX_ISLAND_OFFSET_DP, rawDp));
    }

    private static int clampIslandWidthDp(int rawDp) {
        return Math.max(150, Math.min(210, rawDp));
    }

    private static int clampIslandHeightDp(int rawDp) {
        return Math.max(28, Math.min(44, rawDp));
    }

    private int getIslandOffsetDp() {
        try {
            SharedPreferences prefs = getSharedPreferences(
                SoundwayBootReceiver.PREFS_NAME,
                Context.MODE_PRIVATE
            );
            islandOffsetDp = clampIslandOffsetDp(
                prefs.getInt(SoundwayBootReceiver.KEY_ISLAND_FINE_OFFSET_DP, islandOffsetDp)
            );
        } catch (Exception ignored) {}
        return islandOffsetDp;
    }

    private int getIslandWidthDp() {
        try {
            SharedPreferences prefs = getSharedPreferences(
                SoundwayBootReceiver.PREFS_NAME,
                Context.MODE_PRIVATE
            );
            islandWidthDp = clampIslandWidthDp(prefs.getInt(KEY_ISLAND_WIDTH_DP, islandWidthDp));
        } catch (Exception ignored) {}
        return islandWidthDp;
    }

    private int getIslandHeightDp() {
        try {
            SharedPreferences prefs = getSharedPreferences(
                SoundwayBootReceiver.PREFS_NAME,
                Context.MODE_PRIVATE
            );
            islandHeightDp = clampIslandHeightDp(prefs.getInt(KEY_ISLAND_HEIGHT_DP, islandHeightDp));
        } catch (Exception ignored) {}
        return islandHeightDp;
    }

    private int getStatusBarHeightPx() {
        try {
            int resId = getResources().getIdentifier("status_bar_height", "dimen", "android");
            if (resId > 0) {
                int px = getResources().getDimensionPixelSize(resId);
                if (px > 0) return px;
            }
        } catch (Exception ignored) {}
        return dp(28);
    }

    private int resolveOverlayTopPx() {
        int statusBarPx = getStatusBarHeightPx();
        int baseTopPx = Math.max(statusBarPx + dp(6), islandSyncedTopPx);
        return Math.max(dp(4), baseTopPx + dp(getIslandOffsetDp()));
    }

    private int resolveOverlayWidthPx() {
        if (islandSyncedWidthPx > dp(140) && islandSyncedWidthPx < dp(230)) {
            return islandSyncedWidthPx;
        }
        return dp(getIslandWidthDp());
    }

    private int resolveOverlayHeightPx() {
        if (islandSyncedHeightPx > dp(26) && islandSyncedHeightPx < dp(48)) {
            return islandSyncedHeightPx;
        }
        return dp(getIslandHeightDp());
    }

    private void cancelPrepareTimeout() {
        if (prepareTimeoutRunnable != null) {
            mainHandler.removeCallbacks(prepareTimeoutRunnable);
            prepareTimeoutRunnable = null;
        }
    }

    private void cancelAdvanceTimeout() {
        if (advanceTimeoutRunnable != null) {
            mainHandler.removeCallbacks(advanceTimeoutRunnable);
            advanceTimeoutRunnable = null;
        }
    }

    private void scheduleAdvanceTimeout(
        final long seq,
        final long expectedSessionId,
        @Nullable final String expectedTrackId,
        final MediaPlayer expectedMp,
        final long expectedStartMs
    ) {
        scheduleAdvanceTimeout(
            seq,
            nativePlayGeneration.get(),
            expectedSessionId,
            expectedTrackId,
            expectedMp,
            expectedStartMs
        );
    }

    private void scheduleAdvanceTimeout(
        final long seq,
        final long expectedGen,
        final long expectedSessionId,
        @Nullable final String expectedTrackId,
        final MediaPlayer expectedMp,
        final long expectedStartMs
    ) {
        final String trackGuard = expectedTrackId != null ? expectedTrackId : "";
        cancelAdvanceTimeout();
        advanceTimeoutRunnable = () -> {
            try {
                advanceTimeoutRunnable = null;
                if (expectedGen != nativePlayGeneration.get()
                        || seq != nativePlayerSeq
                        || expectedSessionId != activeNativeSessionId
                        || (!trackGuard.isEmpty() && !TextUtils.equals(trackGuard, activeTrackId))
                        || !takeoverActive
                        || !playbackWanted
                        || userExplicitlyPaused
                        || waitingForNetwork
                        || nativePlayer != expectedMp
                        || nativeAdvanceConfirmed) {
                    return;
                }
                long realPos = 0L;
                boolean mpPlaying = false;
                synchronized (playerLock) {
                    if (nativePlayerPrepared && nativePlayer == expectedMp) {
                        try {
                            mpPlaying = expectedMp.isPlaying();
                            if (mpPlaying) {
                                realPos = Math.max(0L, expectedMp.getCurrentPosition());
                            }
                        } catch (Throwable ignored) {}
                    }
                }
                if (mpPlaying && realPos > expectedStartMs + 200L) {
                    nativeAdvanceConfirmed = true;
                    if (realPos > expectedStartMs + 500L) {
                        consecutiveErrorSkips = 0;
                    }
                    isLoading = false;
                    isBuffering = false;
                    isPlaying = true;
                    lastPositionMs = realPos;
                    lastKnownPositionMs = Math.max(lastKnownPositionMs, realPos);
                    lastPositionSyncedAtElapsed = SystemClock.elapsedRealtime();
                    acquireLocks();
                    updateMediaSessionAndNotification();
                    updateOutsideAppOverlay();
                    emitStateToBridge("PLAYING", null);
                    return;
                }
                cancelPrepareTimeout();
                stopPositionTicker();
                releaseNativePlayerOnly();
                if (!tryNextBackupStream(expectedStartMs, expectedSessionId, trackGuard)) {
                    handleTrackPlaybackExhausted(expectedStartMs, "MediaPlayer stalled >2500ms without advancing");
                }
            } catch (Throwable ignored) {}
        };
        mainHandler.postDelayed(advanceTimeoutRunnable, ADVANCE_TIMEOUT_MS);
    }

    private void cancelStartVerification() {
        if (startVerifyRunnable != null) {
            mainHandler.removeCallbacks(startVerifyRunnable);
            startVerifyRunnable = null;
        }
    }

    private void cancelEmptyQueueHoldTimeout() {
        if (emptyQueueHoldTimeoutRunnable != null) {
            mainHandler.removeCallbacks(emptyQueueHoldTimeoutRunnable);
            emptyQueueHoldTimeoutRunnable = null;
        }
    }

    private void scheduleEmptyQueueHoldTimeout(final long sessionGuard, final String trackGuard) {
        cancelEmptyQueueHoldTimeout();
        emptyQueueHoldTimeoutRunnable = () -> {
            try {
                emptyQueueHoldTimeoutRunnable = null;
                if (!pendingAutoAdvanceOnRefill || userExplicitlyPaused || sessionGuard != activeNativeSessionId) {
                    return;
                }
                pendingAutoAdvanceOnRefill = false;
                if (!isValidStreamUrl(nextStreamUrl) && !upNextQueue.isEmpty()) {
                    promoteNextFromUpNextQueue();
                }
                if (!isValidStreamUrl(nextStreamUrl)) {
                    promoteNextFromRecentPool();
                }
                if (isValidStreamUrl(nextStreamUrl)) {
                    activeActionSource = "auto_next";
                    acquireLocks();
                    advanceToNextTrackNatively();
                    return;
                }
                isTransitioning = false;
                isPlaying = false;
                isLoading = false;
                isBuffering = false;
                playbackWanted = false;
                currentLyricLine = "";
                nextLyricLine = "";
                currentLyricWord = "";
                lastPositionMs = 0L;
                releaseLocks();
                stopGameWatchdog();
                updateMediaSessionAndNotification();
                updateOutsideAppOverlay();
                emitStateToBridge("ENDED", null);
            } catch (Throwable ignored) {}
        };
        mainHandler.postDelayed(emptyQueueHoldTimeoutRunnable, EMPTY_QUEUE_HOLD_TIMEOUT_MS);
    }

    private void scheduleStartVerification(
        final long seq,
        final long expectedGen,
        final long expectedSessionId,
        @Nullable final String expectedTrackId,
        final MediaPlayer expectedMp
    ) {
        final String trackGuard = expectedTrackId != null ? expectedTrackId : "";
        cancelStartVerification();
        startVerifyRunnable = () -> {
            try {
                startVerifyRunnable = null;
                if (expectedGen != nativePlayGeneration.get()
                        || seq != nativePlayerSeq
                        || expectedSessionId != activeNativeSessionId
                        || (!trackGuard.isEmpty() && !TextUtils.equals(trackGuard, activeTrackId))
                        || !takeoverActive
                        || !playbackWanted
                        || userExplicitlyPaused
                        || waitingForNetwork) {
                    return;
                }
                synchronized (playerLock) {
                    if (nativePlayerPrepared && nativePlayer == expectedMp) {
                        if (!expectedMp.isPlaying()) {
                            requestAudioFocus();
                            float audibleVol = currentVolume > 0.01f ? Math.min(1.0f, currentVolume) : 1.0f;
                            currentVolume = audibleVol;
                            expectedMp.setVolume(audibleVol, audibleVol);
                            expectedMp.start();
                            playbackStartedAtElapsed = SystemClock.elapsedRealtime();
                            isPlaying = true;
                            isLoading = false;
                            isBuffering = false;
                            isTransitioning = false;
                            startPositionTicker();
                        }
                    }
                }
            } catch (Throwable ignored) {}
        };
        mainHandler.postDelayed(startVerifyRunnable, 200L);
    }

    private void awaitMediaPlayerSlot(long maxWaitMs) {
        long deadline = SystemClock.elapsedRealtime() + Math.max(0L, maxWaitMs);
        synchronized (mediaPlayerSlotLock) {
            while (liveMediaPlayerCount.get() >= MAX_LIVE_MEDIA_PLAYERS && !isShuttingDown) {
                long remaining = deadline - SystemClock.elapsedRealtime();
                if (remaining <= 0L) {
                    break;
                }
                try {
                    mediaPlayerSlotLock.wait(remaining);
                } catch (InterruptedException ignored) {
                    Thread.currentThread().interrupt();
                    break;
                }
            }
        }
    }

    private MediaPlayer createTrackedMediaPlayer() {
        awaitMediaPlayerSlot(MEDIA_PLAYER_SLOT_WAIT_MS);
        liveMediaPlayerCount.incrementAndGet();
        try {
            MediaPlayer mp = new MediaPlayer();
            try {
                mp.setWakeMode(getApplicationContext(), PowerManager.PARTIAL_WAKE_LOCK);
            } catch (Throwable ignored) {}
            return mp;
        } catch (Throwable ex) {
            liveMediaPlayerCount.decrementAndGet();
            synchronized (mediaPlayerSlotLock) {
                mediaPlayerSlotLock.notifyAll();
            }
            throw ex;
        }
    }

    private MediaPlayer acquireReadyMediaPlayer() {
        final MediaPlayer pooled;
        synchronized (playerLock) {
            pooled = warmIdlePlayer;
            warmIdlePlayer = null;
        }
        if (pooled != null) {
            return pooled;
        }
        return createTrackedMediaPlayer();
    }

    private void releaseWarmIdlePlayerAsync() {
        final MediaPlayer pooled;
        synchronized (playerLock) {
            pooled = warmIdlePlayer;
            warmIdlePlayer = null;
        }
        if (pooled != null) {
            releaseMediaPlayerAsync(pooled);
        }
    }

    private void ensureWarmIdlePlayerAsync() {
        if (isShuttingDown) return;
        synchronized (playerLock) {
            if (warmIdlePlayer != null) return;
        }
        if (liveMediaPlayerCount.get() >= MAX_LIVE_MEDIA_PLAYERS - 1) return;
        if (!warmIdleAllocating.compareAndSet(false, true)) return;
        Runnable task = () -> {
            try {
                try {
                    Process.setThreadPriority(Process.THREAD_PRIORITY_BACKGROUND);
                } catch (Throwable ignored) {}
                if (isShuttingDown) return;
                synchronized (playerLock) {
                    if (warmIdlePlayer != null) return;
                }
                if (liveMediaPlayerCount.get() >= MAX_LIVE_MEDIA_PLAYERS - 1) return;
                MediaPlayer fresh = createTrackedMediaPlayer();
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                    try {
                        fresh.setAudioAttributes(
                            new AudioAttributes.Builder()
                                .setUsage(AudioAttributes.USAGE_MEDIA)
                                .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                                .build()
                        );
                    } catch (Throwable ignored) {}
                } else {
                    try {
                        fresh.setAudioStreamType(AudioManager.STREAM_MUSIC);
                    } catch (Throwable ignored) {}
                }
                boolean stored = false;
                synchronized (playerLock) {
                    if (!isShuttingDown && warmIdlePlayer == null) {
                        warmIdlePlayer = fresh;
                        stored = true;
                    }
                }
                if (!stored) {
                    releaseMediaPlayerAsync(fresh);
                }
            } catch (Throwable ignored) {
                // allocation failure is non-fatal
            } finally {
                warmIdleAllocating.set(false);
            }
        };
        try {
            if (!artworkExecutor.isShutdown()) {
                artworkExecutor.execute(task);
            }
        } catch (Throwable ignored) {
            warmIdleAllocating.set(false);
        }
    }

    private void preconnectPrimaryAudioHostsAsync() {
        if (isShuttingDown) return;
        try {
            ConnectivityManager cm = connectivityManager != null
                ? connectivityManager
                : (ConnectivityManager) getApplicationContext().getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                Network active = cm.getActiveNetwork();
                if (active == null) return;
                NetworkCapabilities caps = cm.getNetworkCapabilities(active);
                if (caps == null || !caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)) {
                    return;
                }
            }
        } catch (Throwable ignored) {}
        Runnable preTask = () -> {
            String[] hosts = new String[] {
                "https://saavn.sumit.co/",
                "https://www.youtube.com/",
                "https://api-v2.soundcloud.com/"
            };
            for (String target : hosts) {
                if (isShuttingDown) return;
                HttpURLConnection conn = null;
                try {
                    conn = (HttpURLConnection) new URL(target).openConnection();
                    conn.setRequestMethod("HEAD");
                    conn.setConnectTimeout(1500);
                    conn.setReadTimeout(1200);
                    conn.setInstanceFollowRedirects(false);
                    conn.connect();
                } catch (Throwable ignored) {
                    // DNS/TLS handshake only
                } finally {
                    if (conn != null) {
                        try {
                            conn.disconnect();
                        } catch (Throwable ignored) {}
                    }
                }
            }
        };
        try {
            if (!artworkExecutor.isShutdown()) {
                artworkExecutor.execute(preTask);
            }
        } catch (Throwable ignored) {}
    }

    private void applyUpdateCandidatesIntent(Intent intent) {
        if (intent == null || isShuttingDown) return;
        String targetTrackId = sanitizeServiceText(intent.getStringExtra(EXTRA_TRACK_ID), "", 200);
        if (targetTrackId.isEmpty() || !TextUtils.equals(targetTrackId, activeTrackId)) {
            return;
        }
        ArrayList<String> extras = intent.getStringArrayListExtra(EXTRA_BACKUP_URLS);
        if (extras == null || extras.isEmpty()) return;
        synchronized (playerLock) {
            for (String u : extras) {
                if (isValidStreamUrl(u)) {
                    String trimmed = u.trim();
                    if (!streamCandidates.contains(trimmed) && streamCandidates.size() < 8) {
                        streamCandidates.add(trimmed);
                    }
                }
            }
        }
    }

    private void releaseMediaPlayerAsync(@Nullable final MediaPlayer oldMp) {
        if (oldMp == null) return;
        try {
            oldMp.setVolume(0f, 0f);
        } catch (Throwable ignored) {}
        try {
            oldMp.setOnPreparedListener(null);
            oldMp.setOnSeekCompleteListener(null);
            oldMp.setOnInfoListener(null);
            oldMp.setOnBufferingUpdateListener(null);
            oldMp.setOnCompletionListener(null);
            oldMp.setOnErrorListener(null);
        } catch (Throwable ignored) {}
        Runnable releaseTask = () -> {
            resettingDepth.incrementAndGet();
            try {
                try {
                    if (oldMp.isPlaying()) {
                        oldMp.stop();
                    }
                } catch (Throwable ignored) {}
                try {
                    oldMp.reset();
                } catch (Throwable ignored) {}
                try {
                    oldMp.release();
                } catch (Throwable ignored) {}
            } finally {
                resettingDepth.decrementAndGet();
                int remaining = liveMediaPlayerCount.decrementAndGet();
                if (remaining < 0) {
                    liveMediaPlayerCount.set(0);
                }
                synchronized (mediaPlayerSlotLock) {
                    mediaPlayerSlotLock.notifyAll();
                }
            }
        };
        try {
            if (!releaseExecutor.isShutdown()) {
                releaseExecutor.execute(releaseTask);
            } else {
                Thread t = new Thread(releaseTask, "Soundway-ReleaseFallback");
                t.setDaemon(true);
                t.start();
            }
        } catch (Throwable ignored) {
            try {
                Thread t = new Thread(releaseTask, "Soundway-ReleaseFallback");
                t.setDaemon(true);
                t.start();
            } catch (Throwable ignored2) {
                int remaining = liveMediaPlayerCount.decrementAndGet();
                if (remaining < 0) {
                    liveMediaPlayerCount.set(0);
                }
                synchronized (mediaPlayerSlotLock) {
                    mediaPlayerSlotLock.notifyAll();
                }
            }
        }
    }

    private void detachAndReleasePlayerAsync() {
        abortActiveAudioProxy();
        final MediaPlayer oldMp;
        synchronized (playerLock) {
            nativePlayerPrepared = false;
            oldMp = nativePlayer;
            nativePlayer = null;
        }
        releaseMediaPlayerAsync(oldMp);
    }

    private void startNativeTakeoverPlayer(String streamUrl, long startPositionMs) {
        startNativeTakeoverPlayer(streamUrl, startPositionMs, activeNativeSessionId, activeTrackId);
    }

    private void startNativeTakeoverPlayer(
        String streamUrl,
        long startPositionMs,
        final long expectedSessionId
    ) {
        startNativeTakeoverPlayer(streamUrl, startPositionMs, expectedSessionId, activeTrackId);
    }

    private void startNativeTakeoverPlayer(
        final String streamUrl,
        long startPositionMs,
        final long expectedSessionId,
        @Nullable final String expectedTrackId
    ) {
        startNativeTakeoverPlayer(streamUrl, startPositionMs, expectedSessionId, expectedTrackId, false);
    }

    private void startNativeTakeoverPlayer(
        final String streamUrl,
        long startPositionMs,
        final long expectedSessionId,
        @Nullable final String expectedTrackId,
        final boolean bypassCacheAndProxy
    ) {
        startNativeTakeoverPlayer(
            streamUrl,
            startPositionMs,
            expectedSessionId,
            expectedTrackId,
            bypassCacheAndProxy,
            false
        );
    }

    private void startNativeTakeoverPlayer(
        final String streamUrl,
        long startPositionMs,
        final long expectedSessionId,
        @Nullable final String expectedTrackId,
        final boolean bypassCacheAndProxy,
        final boolean cleanHeadersOnly
    ) {
        if (isShuttingDown || !isValidStreamUrl(streamUrl)) return;
        if (!cleanHeadersOnly) {
            retriedCleanHeadersForActiveUrl = false;
        }
        final long currentGen = nativePlayGeneration.incrementAndGet();
        final long seq = ++nativePlayerSeq;
        if (expectedSessionId > 0L) {
            activePlaySessionId = Math.max(activePlaySessionId, expectedSessionId);
            activeNativeSessionId = expectedSessionId;
        }
        final long sessionGuard = activeNativeSessionId;
        final String trackGuard = sanitizeServiceText(expectedTrackId != null ? expectedTrackId : activeTrackId, "", 200);
        final String titleSnapshot = currentTitle;
        final String artistSnapshot = currentArtist;
        final long requestedStartMs = Math.max(0L, startPositionMs > 0L ? startPositionMs : pendingSeekMs);
        final int candidateIdxSnapshot = currentCandidateIndex;
        final String userAgentSnapshot = currentStreamUserAgent;
        final Map<String, String> headersSnapshot = new HashMap<>(currentStreamHeaders);
        final boolean[] usedCacheOrProxyFlag = new boolean[] { false };

        cancelPrepareTimeout();
        cancelAdvanceTimeout();
        cancelStartVerification();
        cancelEmptyQueueHoldTimeout();
        cancelVolumeRamp();
        isDucked = false;
        playbackState = PlaybackState.LOADING;
        takeoverActive = true;
        isTransitioning = true;
        pendingAutoAdvanceOnRefill = false;
        currentEngineMode = "native";
        playbackWanted = true;
        userExplicitlyPaused = false;
        waitingForNetwork = false;
        nativeAdvanceConfirmed = false;
        lastBufferedPercent = 0;
        stalledDurationMs = 0L;
        lastTickElapsedMs = 0L;
        pendingSeekMs = requestedStartMs;
        pendingSeekTrackId = requestedStartMs > 0L ? trackGuard : "";
        lastNativeSeekTargetMs = -1L;
        lastNativeSeekAtElapsed = 0L;
        playbackBaselinePosMs = requestedStartMs;
        lastTickPosMs = requestedStartMs > 0L ? requestedStartMs - 1L : -1L;
        lastObservedAudioPosMs = -1L;
        isPlaying = true;
        isLoading = true;
        isBuffering = true;
        lastPositionMs = requestedStartMs;
        lastKnownPositionMs = requestedStartMs;
        lastPositionSyncedAtElapsed = SystemClock.elapsedRealtime();
        prepareStartedElapsedMs = lastPositionSyncedAtElapsed;
        if (activeTrack == null || !TextUtils.equals(activeTrack.trackId, trackGuard) || !TextUtils.equals(activeTrack.streamUrl, streamUrl)) {
            List<String> backups = streamCandidates.size() > 1
                ? new ArrayList<>(streamCandidates.subList(1, streamCandidates.size()))
                : new ArrayList<>();
            activeTrack = new TrackPayload(
                trackGuard,
                currentTitle,
                currentArtist,
                currentAlbum,
                currentArtworkUrl,
                streamUrl,
                backups,
                currentDurationMs,
                headersSnapshot,
                userAgentSnapshot,
                currentLanguageBucket,
                currentSubRegion,
                currentSubGenre,
                currentFormatMode
            );
        }
        acquireLocks();
        requestAudioFocus();
        stopPositionTicker();
        emitStateToBridge("LOADING", null);
        updateMediaSessionAndNotification();
        updateOutsideAppOverlay();

        PendingPlayCommand cmd = new PendingPlayCommand(
            streamUrl,
            requestedStartMs,
            sessionGuard,
            trackGuard,
            bypassCacheAndProxy,
            currentGen,
            seq,
            activeClientRequestId,
            titleSnapshot,
            artistSnapshot,
            userAgentSnapshot,
            headersSnapshot,
            candidateIdxSnapshot,
            cleanHeadersOnly
        );
        pendingPlaySlot.set(cmd);
        schedulePendingPlayDrainer();
    }

    private void cancelPendingLoadFromBridge(long requestId) {
        if (requestId > 0L && activeClientRequestId > 0L && requestId < activeClientRequestId) {
            return;
        }
        cancelNativeSkipDebounce();
        cancelPrepareTimeout();
        cancelAdvanceTimeout();
        cancelStartVerification();
        pendingPlaySlot.set(null);
        nativePlayGeneration.incrementAndGet();
        abortActiveAudioProxyAsync();
        releasePrePreparedPlayerAsync();
        detachAndReleasePlayerAsync();
    }

    private void schedulePendingPlayDrainer() {
        final boolean stuckInPrepare = activeDrainerBlockedInPrepare.get();
        if (!stuckInPrepare && !pendingPlayDraining.compareAndSet(false, true)) {
            return;
        }
        final long myEpoch = pendingPlayDrainerEpoch.incrementAndGet();
        if (stuckInPrepare) {
            pendingPlayDraining.set(true);
            activeDrainerBlockedInPrepare.set(false);
        }
        Runnable drainTask = () -> {
            try {
                while (!isShuttingDown) {
                    PendingPlayCommand cmd = pendingPlaySlot.getAndSet(null);
                    if (cmd == null) {
                        break;
                    }
                    if (cmd.currentGen != nativePlayGeneration.get() || userExplicitlyPaused) {
                        continue;
                    }
                    executePendingPlayCommand(cmd);
                }
            } finally {
                if (pendingPlayDrainerEpoch.get() == myEpoch) {
                    pendingPlayDraining.set(false);
                    if (!isShuttingDown && pendingPlaySlot.get() != null) {
                        schedulePendingPlayDrainer();
                    }
                }
            }
        };
        if (stuckInPrepare) {
            Thread failoverThread = new Thread(drainTask, "Soundway-PlayFailover");
            failoverThread.setDaemon(true);
            failoverThread.start();
            return;
        }
        try {
            playbackExecutor.execute(drainTask);
        } catch (Throwable ignored) {
            if (pendingPlayDrainerEpoch.get() == myEpoch) {
                pendingPlayDraining.set(false);
            }
        }
    }

    private void executePendingPlayCommand(PendingPlayCommand cmd) {
        final String streamUrl = cmd.streamUrl;
        final long requestedStartMs = cmd.startPositionMs;
        final long sessionGuard = cmd.expectedSessionId;
        final String trackGuard = cmd.trackGuard;
        final boolean bypassCacheAndProxy = cmd.bypassCacheAndProxy;
        final long currentGen = cmd.currentGen;
        final long seq = cmd.seq;
        final String titleSnapshot = cmd.titleSnapshot;
        final String artistSnapshot = cmd.artistSnapshot;
        final String userAgentSnapshot = cmd.userAgentSnapshot;
        final Map<String, String> headersSnapshot = cmd.headersSnapshot;
        final int candidateIdxSnapshot = cmd.candidateIdxSnapshot;
        final boolean[] usedCacheOrProxyFlag = new boolean[] { false };
        final AtomicBoolean prepareCallReturned = new AtomicBoolean(false);
        final long commandStartedElapsedMs = SystemClock.elapsedRealtime();

        if (isShuttingDown || currentGen != nativePlayGeneration.get() || userExplicitlyPaused) {
            return;
        }

        MediaPlayer createdMp = null;
        try {
            final MediaPlayer staleBefore;
            final boolean hasMoreCandidates;
            synchronized (playerLock) {
                if (isShuttingDown || currentGen != nativePlayGeneration.get() || userExplicitlyPaused) {
                    return;
                }
                staleBefore = nativePlayer;
                nativePlayer = null;
                nativePlayerPrepared = false;
                hasMoreCandidates = candidateIdxSnapshot + 1 < streamCandidates.size();
            }
            abortActiveAudioProxy();
            releaseMediaPlayerAsync(staleBefore);

            final MediaPlayer mp = acquireReadyMediaPlayer();
            createdMp = mp;
            synchronized (playerLock) {
                if (isShuttingDown || currentGen != nativePlayGeneration.get() || userExplicitlyPaused) {
                    releaseMediaPlayerAsync(mp);
                    return;
                }
                nativePlayer = mp;
                nativePlayerPrepared = false;
            }

            final MediaPlayer expectedMp = mp;
            final long expectedStartMs = requestedStartMs;
            final long watchdogTimeoutMs = hasMoreCandidates
                ? PREPARE_TIMEOUT_FIRST_CANDIDATE_MS
                : PREPARE_TIMEOUT_FINAL_CANDIDATE_MS;
            mainHandler.post(() -> {
                if (currentGen != nativePlayGeneration.get()) {
                    return;
                }
                cancelPrepareTimeout();
                prepareTimeoutRunnable = () -> {
                    if (currentGen != nativePlayGeneration.get()) {
                        return;
                    }
                    try {
                        prepareTimeoutRunnable = null;
                        if (sessionGuard != activeNativeSessionId
                                || (!trackGuard.isEmpty() && !TextUtils.equals(trackGuard, activeTrackId))
                                || seq != nativePlayerSeq
                                || !takeoverActive
                                || nativePlayer != expectedMp
                                || nativePlayerPrepared) {
                            return;
                        }
                        nativePlayGeneration.incrementAndGet();
                        long elapsedMs = Math.max(0L, SystemClock.elapsedRealtime() - commandStartedElapsedMs);
                        logAudioDiag(
                            "WATCHDOG_FIRE",
                            trackGuard,
                            streamUrl,
                            "candidateIdx=" + candidateIdxSnapshot + " elapsedMs=" + elapsedMs + " timeoutMs=" + watchdogTimeoutMs
                        );
                        stopPositionTicker();
                        try {
                            expectedMp.setOnPreparedListener(null);
                            expectedMp.setOnSeekCompleteListener(null);
                            expectedMp.setOnInfoListener(null);
                            expectedMp.setOnBufferingUpdateListener(null);
                            expectedMp.setOnCompletionListener(null);
                            expectedMp.setOnErrorListener(null);
                        } catch (Throwable ignored) {}
                        synchronized (playerLock) {
                            if (nativePlayer == expectedMp) {
                                nativePlayer = null;
                                nativePlayerPrepared = false;
                            }
                        }
                        releaseMediaPlayerAsync(expectedMp);
                        if (!prepareCallReturned.get()) {
                            activeDrainerBlockedInPrepare.set(true);
                        }
                        long resumePos = Math.max(expectedStartMs, lastKnownPositionMs);
                        if (usedCacheOrProxyFlag[0] && !bypassCacheAndProxy) {
                            deleteAudioCacheForEntry(trackGuard, titleSnapshot, artistSnapshot, streamUrl);
                            if (sessionGuard == activeNativeSessionId
                                    && (trackGuard.isEmpty() || TextUtils.equals(trackGuard, activeTrackId))) {
                                startNativeTakeoverPlayer(streamUrl, resumePos, sessionGuard, trackGuard, true);
                                return;
                            }
                        }
                        if (!tryNextBackupStream(resumePos, sessionGuard, trackGuard)) {
                            handleTrackPlaybackExhausted(resumePos, "TIMEOUT_PREPARE (" + watchdogTimeoutMs + "ms)");
                        }
                    } catch (Throwable ignored) {}
                };
                mainHandler.postDelayed(prepareTimeoutRunnable, watchdogTimeoutMs);
            });

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                mp.setAudioAttributes(
                    new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                        .build()
                );
            } else {
                mp.setAudioStreamType(AudioManager.STREAM_MUSIC);
            }
            float initialVol = currentVolume > 0.01f ? Math.min(1.0f, currentVolume) : 1.0f;
            currentVolume = initialVol;
            try {
                mp.setVolume(initialVol, initialVol);
            } catch (Throwable ignored) {}

            Map<String, String> headers = new HashMap<>();
            if (streamUrl.contains("c=ANDROID_VR")) {
                headers.put(
                    "User-Agent",
                    "com.google.android.apps.youtube.vr.oculus/1.56.21 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) Cronet/122.0.6261.105"
                );
            } else if (streamUrl.contains("c=TVHTML5_SIMPLY_EMBEDDED_PLAYER") || streamUrl.contains("c=TVHTML5")) {
                headers.put(
                    "User-Agent",
                    "Mozilla/5.0 (ChromiumStylePlatform) Cobalt/Version"
                );
            } else if (streamUrl.contains("c=IOS")) {
                headers.put(
                    "User-Agent",
                    "com.google.ios.youtube/19.29.1 (iPhone16,2; U; CPU iPhone OS 17_5_1 like Mac OS X)"
                );
            } else {
                headers.put(
                    "User-Agent",
                    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36"
                );
            }
            if (streamUrl.contains("googlevideo.com")) {
                headers.put("Referer", "https://www.youtube.com/");
            } else if (streamUrl.contains("saavncdn.com") || streamUrl.contains("jiosaavn.com")) {
                headers.put("Referer", "https://www.jiosaavn.com/");
            } else if (streamUrl.contains("sndcdn.com") || streamUrl.contains("soundcloud.com") || streamUrl.contains("soundcloud.cloud")) {
                headers.put("Referer", "https://soundcloud.com/");
            } else if (streamUrl.contains("bilivideo.com") || streamUrl.contains("bilivideo.cn") || streamUrl.contains("biliapi.net") || streamUrl.contains("mirrorakam.akamaized.net")) {
                headers.put("Referer", "https://www.bilibili.com/");
                headers.put("Origin", "https://www.bilibili.com");
            } else if (streamUrl.contains("music.163.com") || streamUrl.contains("126.net")) {
                headers.put("Referer", "https://music.163.com/");
            } else if (streamUrl.contains("audius.co")) {
                headers.remove("Referer");
            }
            boolean hasExplicitYtClient =
                streamUrl.contains("c=ANDROID_VR")
                    || streamUrl.contains("c=TVHTML5_SIMPLY_EMBEDDED_PLAYER")
                    || streamUrl.contains("c=TVHTML5")
                    || streamUrl.contains("c=IOS");
            if (!hasExplicitYtClient && userAgentSnapshot != null && !userAgentSnapshot.isEmpty()) {
                headers.put("User-Agent", userAgentSnapshot);
            }
            if (!cmd.cleanHeadersOnly) {
                if (!headersSnapshot.isEmpty()) {
                    for (Map.Entry<String, String> entry : headersSnapshot.entrySet()) {
                        String k = entry.getKey();
                        String v = entry.getValue();
                        if (k == null || v == null || v.isEmpty()) continue;
                        if (hasExplicitYtClient && "user-agent".equalsIgnoreCase(k) && candidateIdxSnapshot > 0) {
                            continue;
                        }
                        headers.put(k, v);
                    }
                }
            } else {
                String cleanUa = headers.get("User-Agent");
                headers.clear();
                if (cleanUa != null && !cleanUa.isEmpty()) {
                    headers.put("User-Agent", cleanUa);
                }
            }

            File cachedAudio = bypassCacheAndProxy
                ? null
                : getValidCachedAudioFile(trackGuard, titleSnapshot, artistSnapshot, streamUrl);
            if (cachedAudio != null && cachedAudio.length() > AUDIO_CACHE_MIN_COMPLETE_BYTES) {
                usedCacheOrProxyFlag[0] = true;
                try {
                    cachedAudio.setLastModified(System.currentTimeMillis());
                } catch (Exception ignored) {}
                logAudioDiag(
                    "PREPARE_START",
                    trackGuard,
                    streamUrl,
                    "mode=local_cache candidateIdx=" + candidateIdxSnapshot + " elapsedMs=" + Math.max(0L, SystemClock.elapsedRealtime() - commandStartedElapsedMs)
                );
                mp.setDataSource(cachedAudio.getAbsolutePath());
                lastBufferedPercent = 100;
                releaseWifiLockOnly();
            } else {
                usedCacheOrProxyFlag[0] = false;
                logAudioDiag(
                    "PREPARE_START",
                    trackGuard,
                    streamUrl,
                    "mode=direct_remote candidateIdx=" + candidateIdxSnapshot + " elapsedMs=" + Math.max(0L, SystemClock.elapsedRealtime() - commandStartedElapsedMs)
                );
                try {
                    mp.setDataSource(getApplicationContext(), Uri.parse(streamUrl), headers);
                } catch (Exception headerEx) {
                    if (currentGen != nativePlayGeneration.get() || userExplicitlyPaused) {
                        prepareCallReturned.set(true);
                        releaseMediaPlayerAsync(mp);
                        return;
                    }
                    try {
                        mp.reset();
                    } catch (Exception ignored) {}
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                        try {
                            mp.setAudioAttributes(
                                new AudioAttributes.Builder()
                                    .setUsage(AudioAttributes.USAGE_MEDIA)
                                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                                    .build()
                            );
                        } catch (Exception ignored) {}
                    } else {
                        try {
                            mp.setAudioStreamType(AudioManager.STREAM_MUSIC);
                        } catch (Exception ignored) {}
                    }
                    mp.setDataSource(streamUrl);
                }
            }

            if (isShuttingDown || currentGen != nativePlayGeneration.get() || userExplicitlyPaused) {
                prepareCallReturned.set(true);
                releaseMediaPlayerAsync(mp);
                return;
            }

            mp.setOnPreparedListener(player -> {
                        if (isShuttingDown || currentGen != nativePlayGeneration.get() || player != nativePlayer) {
                            return;
                        }
                        try {
                            if (sessionGuard != activeNativeSessionId
                                    || (!trackGuard.isEmpty() && !TextUtils.equals(trackGuard, activeTrackId))
                                    || seq != nativePlayerSeq
                                    || player != nativePlayer
                                    || !takeoverActive
                                    || userExplicitlyPaused) {
                                return;
                            }
                            cancelPrepareTimeout();
                            int dur = 0;
                            if (resettingDepth.get() == 0L && player == nativePlayer) {
                                try {
                                    dur = player.getDuration();
                                } catch (Throwable ignored) {}
                            }
                            if (dur > 0 && dur < 70_000) {
                                nativePlayerPrepared = false;
                                releaseNativePlayerOnly();
                                if (!tryNextBackupStream(requestedStartMs, sessionGuard, trackGuard)) {
                                    handleTrackPlaybackExhausted(
                                        requestedStartMs,
                                        "Rejected short preview stream (" + Math.round(dur / 1000f) + "s)"
                                    );
                                }
                                return;
                            }
                            try {
                                String lowerStream = streamUrl != null ? streamUrl.toLowerCase(Locale.ROOT) : "";
                                boolean isHlsStream = lowerStream.contains(".m3u8")
                                    || lowerStream.contains("media-streaming.soundcloud.cloud")
                                    || lowerStream.contains("/playlist/");
                                MediaPlayer.TrackInfo[] trackInfos = player.getTrackInfo();
                                if (trackInfos != null && trackInfos.length > 0) {
                                    boolean hasAudioTrack = false;
                                    boolean hasUnknownTrack = false;
                                    boolean hasVideoTrack = false;
                                    for (MediaPlayer.TrackInfo info : trackInfos) {
                                        if (info == null) continue;
                                        int tType = info.getTrackType();
                                        if (tType == MediaPlayer.TrackInfo.MEDIA_TRACK_TYPE_AUDIO) {
                                            hasAudioTrack = true;
                                            break;
                                        } else if (tType == MediaPlayer.TrackInfo.MEDIA_TRACK_TYPE_VIDEO) {
                                            hasVideoTrack = true;
                                        } else if (tType == MediaPlayer.TrackInfo.MEDIA_TRACK_TYPE_UNKNOWN) {
                                            hasUnknownTrack = true;
                                        }
                                    }
                                    // Android MediaPlayer often reports MEDIA_TRACK_TYPE_UNKNOWN for HLS (.m3u8) audio streams.
                                    boolean definitivelyNoAudio = !hasAudioTrack && (!isHlsStream || (hasVideoTrack && !hasUnknownTrack));
                                    if (definitivelyNoAudio && hasVideoTrack) {
                                        logAudioDiag("NO_AUDIO_TRACK", trackGuard, streamUrl, "cached=" + usedCacheOrProxyFlag[0]);
                                        if (usedCacheOrProxyFlag[0]) {
                                            deleteAudioCacheForEntry(trackGuard, titleSnapshot, artistSnapshot, streamUrl);
                                        }
                                        nativePlayerPrepared = false;
                                        releaseNativePlayerOnly();
                                        if (usedCacheOrProxyFlag[0] && !bypassCacheAndProxy) {
                                            logAudioDiag("AUTO_FAILOVER", trackGuard, streamUrl, "reason=local_no_audio_retry_direct");
                                            startNativeTakeoverPlayer(streamUrl, requestedStartMs, sessionGuard, trackGuard, true);
                                            return;
                                        }
                                        if (!tryNextBackupStream(requestedStartMs, sessionGuard, trackGuard)) {
                                            handleTrackPlaybackExhausted(
                                                requestedStartMs,
                                                "Rejected silent stream (no audio track)"
                                            );
                                        }
                                        return;
                                    }
                                }
                            } catch (Throwable ignored) {}
                            synchronized (playerLock) {
                                if (currentGen != nativePlayGeneration.get() || player != nativePlayer) {
                                    return;
                                }
                                nativePlayerPrepared = true;
                                recordNativePlayedTrack(activeTrackId, currentTitle, currentArtist);
                            }
                            long actualDurationMs = dur > 1000 ? (long) dur : resolveEffectiveDurationMs();
                            if (actualDurationMs > 0L) {
                                currentDurationMs = actualDurationMs;
                            }
                            logAudioDiag(
                                "PREPARED_OK",
                                trackGuard,
                                streamUrl,
                                "candidateIdx=" + candidateIdxSnapshot + " elapsedMs=" + Math.max(0L, SystemClock.elapsedRealtime() - commandStartedElapsedMs) + " durMs=" + actualDurationMs
                            );
                            requestAudioFocus();
                            cancelVolumeRamp();
                            isDucked = false;
                            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                                try {
                                    player.setAudioAttributes(
                                        new AudioAttributes.Builder()
                                            .setUsage(AudioAttributes.USAGE_MEDIA)
                                            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                                            .build()
                                    );
                                } catch (Exception ignored) {}
                            }
                            float preservedVol = computeAudibleVolume();
                            currentVolume = preservedVol;
                            try {
                                player.setVolume(preservedVol, preservedVol);
                            } catch (Exception ignored) {}
                            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                                    && nativePlayerPrepared
                                    && Math.abs(currentSpeed - 1.0f) > 0.01f) {
                                try {
                                    PlaybackParams params = player.getPlaybackParams();
                                    if (params != null) {
                                        params.setSpeed(currentSpeed);
                                        if (Math.abs(currentSpeed - 1.0f) <= 0.01f) {
                                            params.setPitch(1.0f);
                                        }
                                        player.setPlaybackParams(params);
                                    }
                                } catch (Exception speedEx) {
                                    currentSpeed = 1.0f;
                                    logAudioDiag("EFFECT_BYPASS", trackGuard, streamUrl, "playbackParams=1.0x");
                                }
                            }

                            long seekTargetMs = pendingSeekMs > 0L ? pendingSeekMs : requestedStartMs;
                            pendingSeekMs = 0L;
                            pendingSeekTrackId = "";
                            if (seekTargetMs > 0L && (dur <= 0 || seekTargetMs < dur - 500L)) {
                                try {
                                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                                        try {
                                            player.seekTo(seekTargetMs, MediaPlayer.SEEK_CLOSEST);
                                        } catch (Exception seekModeEx) {
                                            player.seekTo((int) Math.min(Integer.MAX_VALUE, seekTargetMs));
                                        }
                                    } else {
                                        player.seekTo((int) Math.min(Integer.MAX_VALUE, seekTargetMs));
                                    }
                                    lastPositionMs = seekTargetMs;
                                    lastKnownPositionMs = seekTargetMs;
                                    playbackBaselinePosMs = seekTargetMs;
                                    lastNativeSeekTargetMs = seekTargetMs;
                                    lastNativeSeekAtElapsed = SystemClock.elapsedRealtime();
                                } catch (Exception ignored) {}
                            } else {
                                lastPositionMs = 0L;
                                lastKnownPositionMs = 0L;
                                long initNativePos = Math.max(0L, safeGetNativePosition());
                                playbackBaselinePosMs = initNativePos > 5000L ? 0L : initNativePos;
                            }
                            lastPositionSyncedAtElapsed = SystemClock.elapsedRealtime();

                            if (playbackWanted && !userExplicitlyPaused) {
                                try {
                                    cancelVolumeRamp();
                                    player.setVolume(preservedVol, preservedVol);
                                    player.start();
                                    playbackStartedAtElapsed = SystemClock.elapsedRealtime();
                                    lastTickElapsedMs = playbackStartedAtElapsed;
                                    stalledDurationMs = 0L;
                                    boolean confirmedStarted = false;
                                    try {
                                        confirmedStarted = player.isPlaying();
                                    } catch (Exception ignored) {}
                                    nativeAdvanceConfirmed = false;
                                    isTransitioning = false;
                                    isLoading = false;
                                    isBuffering = false;
                                    isPlaying = true;
                                    playbackState = PlaybackState.PLAYING;
                                    long preparedPos = Math.max(0L, safeGetNativePosition());
                                    if (seekTargetMs > 0L && preparedPos + 1500L < seekTargetMs) {
                                        preparedPos = seekTargetMs;
                                    } else if (seekTargetMs == 0L && preparedPos > 5000L) {
                                        preparedPos = 0L;
                                    }
                                    playbackBaselinePosMs = preparedPos;
                                    lastPositionMs = preparedPos;
                                    lastKnownPositionMs = preparedPos;
                                    lastTickPosMs = preparedPos - 1L;
                                    lastPositionSyncedAtElapsed = SystemClock.elapsedRealtime();
                                    acquireLocks();
                                    long prepElapsedNow = SystemClock.elapsedRealtime();
                                    long prepMs = prepareStartedElapsedMs > 0L
                                        ? Math.max(0L, prepElapsedNow - prepareStartedElapsedMs)
                                        : 0L;
                                    long totalMs = Math.max(0L, activeTapResolveMs + activeTapBridgeMs + prepMs);
                                    String cacheLabel = usedCacheOrProxyFlag[0]
                                        ? "disk"
                                        : (activeTapCacheHit ? "mem" : "miss");
                                    String provLabel = !activeTapProvider.isEmpty() ? activeTapProvider : "unknown";
                                    Log.w(
                                        "SoundwaySpeed",
                                        "track=" + trackGuard
                                            + " cache=" + cacheLabel
                                            + " provider=" + provLabel
                                            + " resolveMs=" + activeTapResolveMs
                                            + " prepareMs=" + prepMs
                                            + " totalMs=" + totalMs
                                    );
                                    emitStateToBridge("PLAYING", null);
                                    startPositionTicker();
                                    updateMediaSessionAndNotification();
                                    updateOutsideAppOverlay();
                                    if (!confirmedStarted) {
                                        scheduleStartVerification(seq, currentGen, sessionGuard, trackGuard, player);
                                    }
                                    scheduleAdvanceTimeout(seq, currentGen, sessionGuard, trackGuard, player, playbackBaselinePosMs);
                                    ensureWarmIdlePlayerAsync();
                                } catch (Throwable startEx) {
                                    synchronized (playerLock) {
                                        nativePlayerPrepared = false;
                                    }
                                    releaseNativePlayerOnly();
                                    logAudioDiag("AUTO_FAILOVER", trackGuard, streamUrl, "reason=start_failed");
                                    if (!tryNextBackupStream(requestedStartMs, sessionGuard, trackGuard)) {
                                        handleTrackPlaybackExhausted(requestedStartMs, "MediaPlayer start failed");
                                    }
                                }
                            } else {
                                playbackState = PlaybackState.PAUSED;
                                isTransitioning = false;
                                isLoading = false;
                                isBuffering = false;
                                isPlaying = false;
                                releaseLocks();
                                updateMediaSessionAndNotification();
                                updateOutsideAppOverlay();
                                emitStateToBridge("PAUSED", null);
                            }
                        } catch (Throwable ignored) {}
                    });

                    mp.setOnSeekCompleteListener(player -> {
                        if (isShuttingDown || currentGen != nativePlayGeneration.get() || player != nativePlayer) {
                            return;
                        }
                        try {
                            if (sessionGuard != activeNativeSessionId
                                    || (!trackGuard.isEmpty() && !TextUtils.equals(trackGuard, activeTrackId))
                                    || seq != nativePlayerSeq
                                    || player != nativePlayer
                                    || !takeoverActive) {
                                return;
                            }
                            lastNativeSeekTargetMs = -1L;
                            lastNativeSeekAtElapsed = 0L;
                            isLoading = false;
                            isBuffering = false;
                            isTransitioning = false;
                            long actualPos = Math.max(0L, safeGetNativePosition());
                            lastPositionMs = actualPos;
                            lastKnownPositionMs = actualPos;
                            playbackBaselinePosMs = actualPos;
                            lastTickPosMs = actualPos;
                            lastPositionSyncedAtElapsed = SystemClock.elapsedRealtime();
                            boolean playingNow = isPlaying && !userExplicitlyPaused;
                            if (playingNow) {
                                playbackState = PlaybackState.PLAYING;
                            }
                            emitStateToBridge(playingNow ? "PLAYING" : "PAUSED", null);
                            updateMediaSessionAndNotification();
                            updateOutsideAppOverlay();
                            emitSeekCompletedToBridge();
                            emitStateToBridge(isPlaying ? "PLAYING" : "PAUSED", null);
                            if (isPlaying && playbackWanted && !userExplicitlyPaused && nativePlayerPrepared) {
                                startPositionTicker();
                            }
                        } catch (Throwable ignored) {}
                    });

                    mp.setOnInfoListener((player, what, extra) -> {
                        if (isShuttingDown || currentGen != nativePlayGeneration.get() || player != nativePlayer) {
                            return true;
                        }
                        try {
                            if (sessionGuard != activeNativeSessionId
                                    || (!trackGuard.isEmpty() && !TextUtils.equals(trackGuard, activeTrackId))
                                    || seq != nativePlayerSeq
                                    || player != nativePlayer
                                    || !takeoverActive) {
                                return true;
                            }
                            if (what == MediaPlayer.MEDIA_INFO_BUFFERING_START) {
                                if (playbackWanted && !userExplicitlyPaused) {
                                    playbackState = PlaybackState.BUFFERING;
                                    isPlaying = true;
                                    isLoading = true;
                                    isBuffering = true;
                                    lastBufferedPercent = 0;
                                    acquireLocks();
                                    logAudioDiag("BUFFER_START", trackGuard, streamUrl, "extra=" + extra);
                                    emitStateToBridge("BUFFERING", null);
                                }
                            } else if (what == MediaPlayer.MEDIA_INFO_BUFFERING_END) {
                                boolean playerPlayingNow = false;
                                synchronized (playerLock) {
                                    if (nativePlayerPrepared && player == nativePlayer) {
                                        try {
                                            playerPlayingNow = player.isPlaying();
                                        } catch (Exception ignored) {}
                                    }
                                }
                                if (playbackWanted && !userExplicitlyPaused && playerPlayingNow) {
                                    playbackState = PlaybackState.PLAYING;
                                    isPlaying = true;
                                    isLoading = false;
                                    isBuffering = false;
                                    lastPositionMs = safeGetNativePosition();
                                    lastKnownPositionMs = Math.max(lastKnownPositionMs, lastPositionMs);
                                    lastPositionSyncedAtElapsed = SystemClock.elapsedRealtime();
                                    stalledDurationMs = 0L;
                                    logAudioDiag("BUFFER_END", trackGuard, streamUrl, "extra=" + extra);
                                    emitStateToBridge("PLAYING", null);
                                    startPositionTicker();
                                }
                            }
                        } catch (Throwable ignored) {}
                        return false;
                    });

                    mp.setOnBufferingUpdateListener((player, percent) -> {
                        if (isShuttingDown || currentGen != nativePlayGeneration.get() || player != nativePlayer) {
                            return;
                        }
                        try {
                            if (sessionGuard != activeNativeSessionId || player != nativePlayer) {
                                return;
                            }
                            lastBufferedPercent = Math.max(0, Math.min(100, percent));
                            if (lastBufferedPercent >= 85) {
                                releaseWifiLockOnly();
                                if (nativePlayerPrepared && isPlaying && !userExplicitlyPaused && !waitingForNetwork && !isShuttingDown) {
                                    maybePrePrepareNextTrack();
                                }
                            }
                        } catch (Throwable ignored) {}
                    });

                    mp.setOnCompletionListener(player -> {
                        if (isShuttingDown || currentGen != nativePlayGeneration.get() || player != nativePlayer) {
                            return;
                        }
                        try {
                            if (sessionGuard != activeNativeSessionId
                                    || (!trackGuard.isEmpty() && !TextUtils.equals(trackGuard, activeTrackId))
                                    || seq != nativePlayerSeq
                                    || player != nativePlayer
                                    || !takeoverActive) {
                                return;
                            }
                            long completedPosMs = Math.max(lastKnownPositionMs, safeGetNativePosition());
                            long mpDurMs = 0L;
                            synchronized (playerLock) {
                                if (nativePlayerPrepared && !isTransitioning && resettingDepth.get() == 0L && player == nativePlayer) {
                                    try {
                                        mpDurMs = Math.max(0L, player.getDuration());
                                    } catch (Throwable ignored) {}
                                }
                            }
                            long trackExpectedDurMs = activeTrack != null && activeTrack.durationMs > 0L
                                ? activeTrack.durationMs
                                : 0L;
                            long expectedDurMs = Math.max(trackExpectedDurMs, currentDurationMs);
                            boolean isPrematureTruncation =
                                !userExplicitlyPaused
                                    && playbackWanted
                                    && expectedDurMs > 60_000L
                                    && completedPosMs > 5_000L
                                    && completedPosMs < expectedDurMs - 15_000L
                                    && (mpDurMs <= 0L
                                        || mpDurMs < expectedDurMs - 15_000L
                                        || completedPosMs < mpDurMs - 15_000L);

                            cancelPrepareTimeout();
                            cancelAdvanceTimeout();
                            cancelStartVerification();
                            stopPositionTicker();
                            lastBufferedPercent = 0;
                            stalledDurationMs = 0L;

                            if (isPrematureTruncation) {
                                lastKnownPositionMs = completedPosMs;
                                lastPositionMs = completedPosMs;
                                pendingSeekMs = completedPosMs;
                                activeTrackStallRetries += 1;
                                acquireLocks();
                                ensureForegroundStarted();
                                emitRequestFreshStream("truncated_stream", completedPosMs);
                                if (tryNextBackupStream(completedPosMs, sessionGuard, trackGuard)) {
                                    return;
                                }
                                synchronized (playerLock) {
                                    nativePlayerPrepared = false;
                                }
                                releaseNativePlayerOnly();
                                waitingForNetwork = true;
                                isLoading = true;
                                isBuffering = true;
                                isPlaying = true;
                                updateMediaSessionAndNotification();
                                updateOutsideAppOverlay();
                                emitStateToBridge("LOADING", "Memuat ulang stream penuh...");
                                final long truncSession = sessionGuard;
                                final String truncTrack = trackGuard;
                                mainHandler.postDelayed(() -> {
                                    try {
                                        if (!waitingForNetwork
                                                || userExplicitlyPaused
                                                || !playbackWanted
                                                || !takeoverActive
                                                || truncSession != activeNativeSessionId
                                                || (!truncTrack.isEmpty() && !TextUtils.equals(truncTrack, activeTrackId))) {
                                            return;
                                        }
                                        waitingForNetwork = false;
                                        if (!isValidStreamUrl(nextStreamUrl) && !upNextQueue.isEmpty()) {
                                            promoteNextFromUpNextQueue();
                                        }
                                        if (!isValidStreamUrl(nextStreamUrl)) {
                                            promoteNextFromRecentPool();
                                        }
                                        if (isValidStreamUrl(nextStreamUrl)) {
                                            activeActionSource = "auto_next";
                                            acquireLocks();
                                            advanceToNextTrackNatively();
                                        }
                                    } catch (Throwable ignored2) {}
                                }, 6500L);
                                return;
                            }

                            nativePlayGeneration.incrementAndGet();
                            recordNativePlayedTrack(activeTrackId, currentTitle, currentArtist);
                            synchronized (playerLock) {
                                nativePlayerPrepared = false;
                                isTransitioning = true;
                                isLoading = true;
                                isBuffering = true;
                                nativeAdvanceConfirmed = false;
                                activeTrackStallRetries = 0;
                                pendingSeekMs = 0L;
                                pendingSeekTrackId = "";
                                lastTickPosMs = -1L;
                                lastNativeSeekTargetMs = -1L;
                                lastNativeSeekAtElapsed = 0L;
                            }
                            if (!userExplicitlyPaused) {
                                isPlaying = true;
                                playbackWanted = true;
                                activeActionSource = "auto_next";
                                acquireLocks();
                                ensureForegroundStarted();
                                if (isValidStreamUrl(nextStreamUrl)
                                        && isSameNativeTrack(nextTrackId, nextTitle, nextArtist, activeTrackId, currentTitle, currentArtist)) {
                                    nextStreamUrl = "";
                                }
                                if (!isValidStreamUrl(nextStreamUrl) && !upNextQueue.isEmpty()) {
                                    promoteNextFromUpNextQueue();
                                }
                                if (isValidStreamUrl(nextStreamUrl)) {
                                    advanceToNextTrackNatively();
                                    if (upNextQueue.size() < 4) {
                                        emitQueueRefillRequest("low_queue");
                                    }
                                    return;
                                }
                                if (hasActiveActionListeners()) {
                                    pendingAutoAdvanceOnRefill = true;
                                    updateMediaSessionAndNotification();
                                    updateOutsideAppOverlay();
                                    emitStateToBridge("LOADING", null);
                                    emitQueueRefillRequest("queue_empty");
                                    dispatchMediaAction("ended", 0L);
                                    scheduleEmptyQueueHoldTimeout(sessionGuard, trackGuard);
                                    return;
                                }
                                emitQueueRefillRequest("queue_empty");
                                if (promoteNextFromRecentPool()) {
                                    advanceToNextTrackNatively();
                                    return;
                                }
                            }
                            isTransitioning = false;
                            isPlaying = false;
                            isLoading = false;
                            isBuffering = false;
                            playbackWanted = false;
                            currentLyricLine = "";
                            nextLyricLine = "";
                            currentLyricWord = "";
                            releaseLocks();
                            stopGameWatchdog();
                            updateMediaSessionAndNotification();
                            updateOutsideAppOverlay();
                            emitStateToBridge("ENDED", null);
                            if (hasActiveActionListeners()) {
                                dispatchMediaAction("ended", 0L);
                            }
                        } catch (Throwable ignored) {}
                    });

                    mp.setOnErrorListener((player, what, extra) -> {
                        if (isShuttingDown || currentGen != nativePlayGeneration.get() || player != nativePlayer) {
                            return true;
                        }
                        try {
                            if (sessionGuard != activeNativeSessionId
                                    || (!trackGuard.isEmpty() && !TextUtils.equals(trackGuard, activeTrackId))
                                    || seq != nativePlayerSeq
                                    || player != nativePlayer
                                    || !takeoverActive) {
                                return true;
                            }
                            cancelPrepareTimeout();
                            cancelAdvanceTimeout();
                            cancelStartVerification();
                            synchronized (playerLock) {
                                nativePlayerPrepared = false;
                            }
                            stopPositionTicker();
                            playbackState = PlaybackState.ERROR;
                            logAudioDiag("ERROR_CODE", trackGuard, streamUrl, "what=" + what + " extra=" + extra + " cached=" + usedCacheOrProxyFlag[0]);
                            long resumePos = Math.max(requestedStartMs, lastKnownPositionMs);
                            if (usedCacheOrProxyFlag[0] && !bypassCacheAndProxy) {
                                deleteAudioCacheForEntry(trackGuard, titleSnapshot, artistSnapshot, streamUrl);
                                releaseNativePlayerOnly();
                                if (sessionGuard == activeNativeSessionId
                                        && (trackGuard.isEmpty() || TextUtils.equals(trackGuard, activeTrackId))) {
                                    logAudioDiag("AUTO_FAILOVER", trackGuard, streamUrl, "reason=cache_error_retry_direct");
                                    startNativeTakeoverPlayer(streamUrl, resumePos, sessionGuard, trackGuard, true);
                                    return true;
                                }
                            }
                            if (!usedCacheOrProxyFlag[0]
                                    && !cmd.cleanHeadersOnly
                                    && !retriedCleanHeadersForActiveUrl
                                    && (what == MediaPlayer.MEDIA_ERROR_IO
                                        || extra == MediaPlayer.MEDIA_ERROR_IO
                                        || extra == MediaPlayer.MEDIA_ERROR_UNSUPPORTED
                                        || extra == 403)) {
                                retriedCleanHeadersForActiveUrl = true;
                                releaseNativePlayerOnly();
                                if (sessionGuard == activeNativeSessionId
                                        && (trackGuard.isEmpty() || TextUtils.equals(trackGuard, activeTrackId))) {
                                    logAudioDiag("AUTO_FAILOVER", trackGuard, streamUrl, "reason=clean_headers_retry");
                                    startNativeTakeoverPlayer(streamUrl, resumePos, sessionGuard, trackGuard, true, true);
                                    return true;
                                }
                            }
                            if (tryNextBackupStream(resumePos, sessionGuard, trackGuard)) {
                                logAudioDiag("AUTO_FAILOVER", trackGuard, currentStreamUrl, "reason=backup_after_error");
                                return true;
                            }
                            handleTrackPlaybackExhausted(resumePos, "MediaPlayer error (" + what + "/" + extra + ")");
                        } catch (Throwable ignored) {}
                        return true;
                    });

                    if (isShuttingDown || currentGen != nativePlayGeneration.get() || userExplicitlyPaused) {
                        prepareCallReturned.set(true);
                        releaseMediaPlayerAsync(mp);
                        return;
                    }
                    lastBufferedPercent = 0;
                    acquireLocks();
                    mp.prepareAsync();
                    prepareCallReturned.set(true);
                    if (currentGen != nativePlayGeneration.get() || userExplicitlyPaused) {
                        releaseMediaPlayerAsync(mp);
                    }
            } catch (Throwable ex) {
                prepareCallReturned.set(true);
                final MediaPlayer failedMp = createdMp;
                if (failedMp != null) {
                    synchronized (playerLock) {
                        if (nativePlayer == failedMp) {
                            nativePlayer = null;
                            nativePlayerPrepared = false;
                        }
                    }
                    releaseMediaPlayerAsync(failedMp);
                }
                mainHandler.post(() -> {
                    cancelPrepareTimeout();
                    cancelAdvanceTimeout();
                    cancelStartVerification();
                    synchronized (playerLock) {
                        nativePlayerPrepared = false;
                    }
                    if (currentGen != nativePlayGeneration.get()) {
                        return;
                    }
                    long resumePos = Math.max(requestedStartMs, lastKnownPositionMs);
                    if (usedCacheOrProxyFlag[0] && !bypassCacheAndProxy) {
                        deleteAudioCacheForEntry(trackGuard, titleSnapshot, artistSnapshot, streamUrl);
                        if (sessionGuard == activeNativeSessionId
                                && (trackGuard.isEmpty() || TextUtils.equals(trackGuard, activeTrackId))) {
                            startNativeTakeoverPlayer(streamUrl, resumePos, sessionGuard, trackGuard, true);
                            return;
                        }
                    }
                    if (!tryNextBackupStream(resumePos, sessionGuard, trackGuard)) {
                        handleTrackPlaybackExhausted(
                            resumePos,
                            ex.getClass().getSimpleName() + ": " + (ex.getMessage() != null ? ex.getMessage() : "prepare failed")
                        );
                    }
                });
            }
    }

    private boolean isPrePreparableUrl(@Nullable String url) {
        if (!isValidStreamUrl(url)) return false;
        String lower = url.toLowerCase(Locale.ROOT);
        if (lower.contains(".webm") || lower.contains("mime=audio/webm") || lower.contains("mime=audio%2fwebm")) {
            return false;
        }
        return lower.contains(".m4a")
            || lower.contains(".mp4")
            || lower.contains(".mp3")
            || lower.contains("mime=audio/mp4")
            || lower.contains("mime=audio%2fmp4")
            || lower.contains("itag=140")
            || lower.contains("itag=139")
            || lower.contains("saavncdn.com")
            || lower.contains("aac.saavncdn.com")
            || lower.contains("api.audius.co/v1/tracks/")
            || lower.contains("audio/mpeg");
    }

    private String buildNativeCanonicalKey(
        @Nullable String trackId,
        @Nullable String title,
        @Nullable String artist,
        @Nullable String formatMode
    ) {
        String coreTitle = normalizeAudioCacheCoreTitle(title);
        String primaryArtist = extractAudioCachePrimaryArtist(artist);
        String cleanId = trackId != null ? trackId.trim().toLowerCase(Locale.US) : "";
        String cleanFmt = formatMode != null && !formatMode.trim().isEmpty()
            ? formatMode.trim().toLowerCase(Locale.US)
            : inferNativeFormatMode(title, artist);
        return cleanId + "::" + coreTitle + "::" + primaryArtist + "::" + cleanFmt;
    }

    private String inferNativeFormatMode(@Nullable String title, @Nullable String artist) {
        String sig = ((title != null ? title : "") + " " + (artist != null ? artist : "")).toLowerCase(Locale.US);
        if (sig.contains("dj ") || sig.contains("remix") || sig.contains("jedag") || sig.contains("breakbeat") || sig.contains("koplo") || sig.contains("funkot")) {
            return "dj_remix";
        }
        if (sig.contains("sped up") || sig.contains("speed up") || sig.contains("nightcore")) {
            return "sped_up";
        }
        if (sig.contains("slowed") || sig.contains("reverb")) {
            return "slowed";
        }
        if (sig.contains("acoustic") || sig.contains("akustik") || sig.contains("unplugged")) {
            return "acoustic";
        }
        if (sig.contains(" live")) {
            return "live";
        }
        if (sig.contains("cover")) {
            return "cover";
        }
        return "studio";
    }

    private void releasePrePreparedPlayerAsync() {
        prePrepareToken.incrementAndGet();
        final MediaPlayer oldPre;
        synchronized (playerLock) {
            oldPre = nextPrePreparedPlayer;
            nextPrePreparedPlayer = null;
            nextPrePreparedReady = false;
            nextPrePreparedPreparing = false;
            nextPrePreparedTrackId = "";
            nextPrePreparedStreamUrl = "";
            nextPrePreparedCanonicalKey = "";
            nextPrePreparedDurationMs = 0L;
            nextPrePreparedGen = 0L;
        }
        releaseMediaPlayerAsync(oldPre);
    }

    private void maybePrePrepareNextTrack() {
        if (isShuttingDown
                || !nativePlayerPrepared
                || !isPlaying
                || lastBufferedPercent < 80
                || userExplicitlyPaused
                || waitingForNetwork
                || isTransitioning
                || upNextQueue.isEmpty()) {
            return;
        }
        final QueuedTrackMeta head = upNextQueue.get(0);
        if (head == null || !isValidStreamUrl(head.streamUrl)) return;
        if (!activeTrackId.isEmpty() && TextUtils.equals(head.trackId, activeTrackId)) return;

        final String headCanonicalKey = buildNativeCanonicalKey(head.trackId, head.title, head.artist, head.formatMode);
        synchronized (playerLock) {
            if ((nextPrePreparedReady || nextPrePreparedPreparing)
                    && TextUtils.equals(nextPrePreparedTrackId, head.trackId)
                    && TextUtils.equals(nextPrePreparedCanonicalKey, headCanonicalKey)) {
                return;
            }
        }

        final File cached = getValidCachedAudioFile(head.trackId, head.title, head.artist, head.streamUrl);
        if (cached == null && !isPrePreparableUrl(head.streamUrl)) {
            return;
        }

        releasePrePreparedPlayerAsync();
        final long token = prePrepareToken.incrementAndGet();
        final long activeGen = nativePlayGeneration.get();
        synchronized (playerLock) {
            nextPrePreparedPreparing = true;
            nextPrePreparedReady = false;
            nextPrePreparedTrackId = head.trackId;
            nextPrePreparedStreamUrl = head.streamUrl;
            nextPrePreparedCanonicalKey = headCanonicalKey;
            nextPrePreparedDurationMs = head.durationMs;
            nextPrePreparedGen = activeGen;
        }

        Runnable prepTask = () -> {
            if (isShuttingDown || token != prePrepareToken.get() || activeGen != nativePlayGeneration.get() || userExplicitlyPaused) {
                return;
            }
            MediaPlayer pre = null;
            try {
                pre = createTrackedMediaPlayer();
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                    pre.setAudioAttributes(
                        new AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_MEDIA)
                            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                            .build()
                    );
                } else {
                    pre.setAudioStreamType(AudioManager.STREAM_MUSIC);
                }
                final MediaPlayer finalPre = pre;
                pre.setOnPreparedListener(p -> {
                    if (isShuttingDown || token != prePrepareToken.get() || activeGen != nativePlayGeneration.get()) {
                        releaseMediaPlayerAsync(p);
                        return;
                    }
                    int dur = 0;
                    try {
                        dur = p.getDuration();
                    } catch (Throwable ignored) {}
                    if (dur > 0 && dur < 70_000) {
                        releasePrePreparedPlayerAsync();
                        return;
                    }
                    synchronized (playerLock) {
                        if (token == prePrepareToken.get() && nextPrePreparedPlayer == finalPre) {
                            nextPrePreparedReady = true;
                            nextPrePreparedPreparing = false;
                            if (dur > 1000) {
                                nextPrePreparedDurationMs = Math.max(nextPrePreparedDurationMs, (long) dur);
                            }
                        }
                    }
                });
                pre.setOnErrorListener((p, what, extra) -> {
                    if (token == prePrepareToken.get()) {
                        releasePrePreparedPlayerAsync();
                    }
                    return true;
                });
                if (cached != null) {
                    pre.setDataSource(cached.getAbsolutePath());
                } else {
                    Map<String, String> h = new HashMap<>(head.headers);
                    if (!h.isEmpty()) {
                        pre.setDataSource(getApplicationContext(), Uri.parse(head.streamUrl), h);
                    } else {
                        pre.setDataSource(head.streamUrl);
                    }
                }
                synchronized (playerLock) {
                    if (token != prePrepareToken.get() || isShuttingDown) {
                        releaseMediaPlayerAsync(pre);
                        return;
                    }
                    nextPrePreparedPlayer = pre;
                }
                pre.prepareAsync();
            } catch (Throwable ignored) {
                if (pre != null) {
                    releaseMediaPlayerAsync(pre);
                }
                if (token == prePrepareToken.get()) {
                    synchronized (playerLock) {
                        nextPrePreparedPlayer = null;
                        nextPrePreparedReady = false;
                        nextPrePreparedPreparing = false;
                    }
                }
            }
        };
        try {
            if (!audioProxyExecutor.isShutdown()) {
                audioProxyExecutor.execute(prepTask);
            }
        } catch (Throwable ignored) {}
    }

    private boolean trySwapToPrePreparedPlayer(QueuedTrackMeta target, long expectedSessionId) {
        final MediaPlayer preMp;
        final long preDurMs;
        final String targetCanonicalKey = buildNativeCanonicalKey(target.trackId, target.title, target.artist, target.formatMode);
        synchronized (playerLock) {
            if (!nextPrePreparedReady || nextPrePreparedPlayer == null) {
                return false;
            }
            boolean trackMatches =
                !target.trackId.isEmpty()
                    && TextUtils.equals(nextPrePreparedTrackId, target.trackId)
                    && !targetCanonicalKey.isEmpty()
                    && TextUtils.equals(nextPrePreparedCanonicalKey, targetCanonicalKey);
            if (!trackMatches) {
                return false;
            }
            preMp = nextPrePreparedPlayer;
            preDurMs = nextPrePreparedDurationMs;
            nextPrePreparedPlayer = null;
            nextPrePreparedReady = false;
            nextPrePreparedPreparing = false;
            nextPrePreparedTrackId = "";
            nextPrePreparedStreamUrl = "";
            nextPrePreparedCanonicalKey = "";
            nextPrePreparedDurationMs = 0L;
            nextPrePreparedGen = 0L;
            nativePlayer = preMp;
            nativePlayerPrepared = true;
        }

        final long currentGen = nativePlayGeneration.get();
        final long seq = ++nativePlayerSeq;
        final String trackGuard = activeTrackId;
        if (preDurMs > 1000L) {
            currentDurationMs = Math.max(currentDurationMs, preDurMs);
        }
        try {
            float audibleVol = currentVolume > 0.01f ? Math.min(1.0f, currentVolume) : 1.0f;
            currentVolume = audibleVol;
            preMp.setVolume(audibleVol, audibleVol);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && Math.abs(currentSpeed - 1.0f) > 0.01f) {
                try {
                    PlaybackParams params = preMp.getPlaybackParams();
                    if (params != null) {
                        params.setSpeed(currentSpeed);
                        if (Math.abs(currentSpeed - 1.0f) <= 0.01f) {
                            params.setPitch(1.0f);
                        }
                        preMp.setPlaybackParams(params);
                    }
                } catch (Throwable ignored) {}
            }
            preMp.setOnCompletionListener(player -> {
                if (currentGen != nativePlayGeneration.get() || player != nativePlayer) return;
                nativePlayGeneration.incrementAndGet();
                recordNativePlayedTrack(activeTrackId, currentTitle, currentArtist);
                synchronized (playerLock) {
                    nativePlayerPrepared = false;
                    isTransitioning = true;
                    isLoading = true;
                    isBuffering = true;
                    nativeAdvanceConfirmed = false;
                    lastKnownPositionMs = 0L;
                    lastPositionMs = 0L;
                    lastObservedAudioPosMs = -1L;
                }
                if (!userExplicitlyPaused) {
                    playbackWanted = true;
                    isPlaying = true;
                    activeActionSource = "auto_next";
                    if (isValidStreamUrl(nextStreamUrl)
                            && (isSameNativeTrack(nextTrackId, nextTitle, nextArtist, activeTrackId, currentTitle, currentArtist)
                                || isNativeTrackPlayed(nextTrackId, nextTitle, nextArtist))) {
                        nextStreamUrl = "";
                    }
                    if (!isValidStreamUrl(nextStreamUrl) && !upNextQueue.isEmpty()) {
                        promoteNextFromUpNextQueue();
                    }
                    if (isValidStreamUrl(nextStreamUrl)) {
                        advanceToNextTrackNatively();
                        if (upNextQueue.size() < 4) {
                            emitQueueRefillRequest("low_queue");
                        }
                        return;
                    }
                    emitQueueRefillRequest("queue_empty");
                    if (promoteNextFromRecentPool()) {
                        advanceToNextTrackNatively();
                        return;
                    }
                }
                emitStateToBridge("ENDED", null);
            });
            preMp.setOnErrorListener((player, what, extra) -> {
                if (currentGen != nativePlayGeneration.get() || player != nativePlayer) return true;
                stopPositionTicker();
                releaseNativePlayerOnly();
                startNativeTakeoverPlayer(target.streamUrl, 0L, expectedSessionId, trackGuard, true);
                return true;
            });
            preMp.setOnBufferingUpdateListener((player, percent) -> {
                if (currentGen != nativePlayGeneration.get() || player != nativePlayer) return;
                lastBufferedPercent = Math.max(0, Math.min(100, percent));
                if (lastBufferedPercent >= 85) {
                    releaseWifiLockOnly();
                }
            });
            requestAudioFocus();
            preMp.start();
            playbackStartedAtElapsed = SystemClock.elapsedRealtime();
            lastTickElapsedMs = playbackStartedAtElapsed;
            lastPositionMs = 0L;
            lastKnownPositionMs = 0L;
            lastObservedAudioPosMs = 0L;
            lastTickPosMs = -1L;
            playbackBaselinePosMs = 0L;
            playbackState = PlaybackState.PLAYING;
            transientFocusPaused = false;
            isTransitioning = false;
            isLoading = false;
            isBuffering = false;
            isPlaying = true;
            lastBufferedPercent = Math.max(lastBufferedPercent, 85);
            acquireLocks();
            updateMediaSessionAndNotification();
            updateOutsideAppOverlay();
            emitStateToBridge("PLAYING", null);
            startPositionTicker();
            scheduleStartVerification(seq, currentGen, expectedSessionId, trackGuard, preMp);
            return true;
        } catch (Throwable ignored) {
            synchronized (playerLock) {
                if (nativePlayer == preMp) {
                    nativePlayer = null;
                    nativePlayerPrepared = false;
                }
            }
            releaseMediaPlayerAsync(preMp);
            return false;
        }
    }

    private boolean tryNextBackupStream(long startPositionMs) {
        return tryNextBackupStream(startPositionMs, activeNativeSessionId, activeTrackId);
    }

    private boolean tryNextBackupStream(
        long startPositionMs,
        long expectedSessionId,
        @Nullable String expectedTrackId
    ) {
        String trackGuard = expectedTrackId != null ? expectedTrackId : "";
        if (expectedSessionId != activeNativeSessionId
                || (!trackGuard.isEmpty() && !TextUtils.equals(trackGuard, activeTrackId))) {
            return false;
        }
        if (currentCandidateIndex + 1 < streamCandidates.size()) {
            currentCandidateIndex += 1;
            currentStreamUrl = streamCandidates.get(currentCandidateIndex);
            startNativeTakeoverPlayer(currentStreamUrl, startPositionMs, activeNativeSessionId, activeTrackId);
            return true;
        }
        return false;
    }

    private void emitRequestFreshStream(String reason, long resumePosMs) {
        FreshStreamRequestListener listener = freshStreamRequestListener;
        if (listener == null) return;
        try {
            listener.onFreshStreamRequested(
                activePlaySessionId,
                activeTrackId,
                currentTitle,
                currentArtist,
                currentStreamUrl,
                Math.max(0L, resumePosMs),
                reason
            );
        } catch (Throwable ignored) {}
    }

    private void emitQueueRefillRequest(String reason) {
        QueueRefillRequestListener listener = queueRefillRequestListener;
        if (listener == null) return;
        try {
            listener.onQueueRefillRequested(
                activePlaySessionId,
                reason,
                upNextQueue.size() + (isValidStreamUrl(nextStreamUrl) ? 1 : 0),
                activeTrackId
            );
        } catch (Throwable ignored) {}
    }

    private void emitScreenStateChanged(boolean isScreenOn) {
        ScreenStateListener listener = screenStateListener;
        if (listener == null) return;
        try {
            listener.onScreenStateChanged(isScreenOn);
        } catch (Throwable ignored) {}
    }

    private void handleMidSongStallRecovery() {
        if (userExplicitlyPaused || waitingForNetwork || !playbackWanted || !takeoverActive) {
            return;
        }
        long resumePos = Math.max(lastKnownPositionMs, safeGetNativePosition());
        lastKnownPositionMs = resumePos;
        pendingSeekMs = resumePos;
        activeTrackStallRetries += 1;
        cancelPrepareTimeout();
        cancelAdvanceTimeout();
        cancelStartVerification();
        stopPositionTicker();
        releaseNativePlayerOnly();
        lastBufferedPercent = 0;
        acquireLocks();
        emitRequestFreshStream("stall", resumePos);

        if (activeTrackStallRetries <= 2 && isValidStreamUrl(currentStreamUrl)) {
            startNativeTakeoverPlayer(currentStreamUrl, resumePos, activeNativeSessionId, activeTrackId);
            return;
        }
        if (tryNextBackupStream(resumePos, activeNativeSessionId, activeTrackId)) {
            return;
        }
        handleTrackPlaybackExhausted(resumePos, "Mid-song stall recovery exhausted");
    }

    private void handleTrackPlaybackExhausted(long resumePosMs, String reason) {
        if (userExplicitlyPaused) {
            return;
        }
        long safeResumePos = Math.max(lastKnownPositionMs, Math.max(0L, resumePosMs));
        lastKnownPositionMs = safeResumePos;
        emitRequestFreshStream("exhausted", safeResumePos);
        consecutiveErrorSkips += 1;
        if (consecutiveErrorSkips <= MAX_CONSECUTIVE_ERROR_SKIPS) {
            if (!isValidStreamUrl(nextStreamUrl) && !upNextQueue.isEmpty()) {
                promoteNextFromUpNextQueue();
            }
            if (!isValidStreamUrl(nextStreamUrl)) {
                promoteNextFromRecentPool();
            }
            if (isValidStreamUrl(nextStreamUrl)) {
                activeActionSource = "skip_recovery";
                waitingForNetwork = false;
                acquireLocks();
                advanceToNextTrackNatively();
                if (upNextQueue.size() < 4) {
                    emitQueueRefillRequest("low_queue");
                }
                return;
            }
        }

        emitRequestFreshStream("skip_failed", safeResumePos);
        emitQueueRefillRequest("skip_failed");
        isTransitioning = false;
        waitingForNetwork = true;
        pendingSeekMs = safeResumePos;
        playbackState = PlaybackState.ERROR;
        isPlaying = false;
        isLoading = false;
        isBuffering = false;
        // Keep PARTIAL_WAKE_LOCK during network-wait recovery when user still wants playback.
        if (playbackWanted && !userExplicitlyPaused) {
            acquireLocks();
        } else {
            releaseLocks();
        }
        updateMediaSessionAndNotification();
        updateOutsideAppOverlay();
        emitStateToBridge("ERROR", reason);
    }

    private void handleNetworkAvailable() {
        if (isShuttingDown || userExplicitlyPaused || !takeoverActive) {
            return;
        }
        boolean mpActuallyPlaying = false;
        try {
            mpActuallyPlaying = nativePlayer != null && nativePlayerPrepared && nativePlayer.isPlaying();
        } catch (Throwable ignored) {}
        if (!waitingForNetwork && mpActuallyPlaying && stalledDurationMs < 2000L) {
            return;
        }
        waitingForNetwork = false;
        consecutiveErrorSkips = 0;
        activeTrackStallRetries = 0;
        stalledDurationMs = 0L;
        lastBufferedPercent = 0;

        long resumePos = Math.max(lastKnownPositionMs, estimatedPositionMs());
        pendingSeekMs = resumePos;
        emitRequestFreshStream("network_available", resumePos);

        TrackPayload snapshotTrack = activeTrack;
        if (snapshotTrack != null && streamCandidates.isEmpty() && isValidStreamUrl(snapshotTrack.streamUrl)) {
            streamCandidates.add(snapshotTrack.streamUrl);
            for (String b : snapshotTrack.backupUrls) {
                if (isValidStreamUrl(b) && !streamCandidates.contains(b)) {
                    streamCandidates.add(b);
                }
            }
            currentCandidateIndex = 0;
            currentStreamUrl = streamCandidates.get(0);
        }
        acquireLocks();
        if (isValidStreamUrl(currentStreamUrl)) {
            startNativeTakeoverPlayer(currentStreamUrl, resumePos, activeNativeSessionId, activeTrackId);
        } else if (!upNextQueue.isEmpty() || isValidStreamUrl(nextStreamUrl)) {
            advanceToNextTrackNatively();
        }
    }

    private void addToNativeRecentPool(
        @Nullable String trackId,
        @Nullable String title,
        @Nullable String artist,
        @Nullable String album,
        @Nullable String artworkUrl,
        @Nullable String streamUrl,
        long durationMs,
        @Nullable Map<String, String> headers
    ) {
        addToNativeRecentPool(
            trackId,
            title,
            artist,
            album,
            artworkUrl,
            streamUrl,
            durationMs,
            headers,
            "",
            "",
            "",
            ""
        );
    }

    private void addToNativeRecentPool(
        @Nullable String trackId,
        @Nullable String title,
        @Nullable String artist,
        @Nullable String album,
        @Nullable String artworkUrl,
        @Nullable String streamUrl,
        long durationMs,
        @Nullable Map<String, String> headers,
        @Nullable String languageBucket,
        @Nullable String subRegion,
        @Nullable String subGenre,
        @Nullable String formatMode
    ) {
        addToNativeRecentPool(trackId, title, artist, album, artworkUrl, streamUrl, durationMs, headers, languageBucket, subRegion, subGenre, formatMode, "", 0, 0d);
    }

    private void addToNativeRecentPool(
        @Nullable String trackId,
        @Nullable String title,
        @Nullable String artist,
        @Nullable String album,
        @Nullable String artworkUrl,
        @Nullable String streamUrl,
        long durationMs,
        @Nullable Map<String, String> headers,
        @Nullable String languageBucket,
        @Nullable String subRegion,
        @Nullable String subGenre,
        @Nullable String formatMode,
        @Nullable String mood,
        int energyLevel,
        double smartScore
    ) {
        addToNativeRecentPool(trackId, title, artist, album, artworkUrl, streamUrl, durationMs, headers, languageBucket, subRegion, subGenre, formatMode, mood, energyLevel, smartScore, "", 0d);
    }

    private void addToNativeRecentPool(
        @Nullable String trackId,
        @Nullable String title,
        @Nullable String artist,
        @Nullable String album,
        @Nullable String artworkUrl,
        @Nullable String streamUrl,
        long durationMs,
        @Nullable Map<String, String> headers,
        @Nullable String languageBucket,
        @Nullable String subRegion,
        @Nullable String subGenre,
        @Nullable String formatMode,
        @Nullable String mood,
        int energyLevel,
        double smartScore,
        @Nullable String era,
        double bucketConfidence
    ) {
        if (!isValidStreamUrl(streamUrl)) return;
        String cleanUrl = streamUrl.trim();
        String cleanId = sanitizeServiceText(trackId, "", 200);
        for (int i = nativeRecentPool.size() - 1; i >= 0; i--) {
            QueuedTrackMeta item = nativeRecentPool.get(i);
            if (item == null) {
                nativeRecentPool.remove(i);
                continue;
            }
            if ((!cleanId.isEmpty() && TextUtils.equals(item.trackId, cleanId))
                    || TextUtils.equals(item.streamUrl, cleanUrl)) {
                nativeRecentPool.remove(i);
            }
        }
        nativeRecentPool.add(
            new QueuedTrackMeta(
                cleanId,
                sanitizeServiceText(title, "Soundway", 200),
                sanitizeServiceText(artist, "Pemutar Musik", 200),
                sanitizeServiceText(album, "Soundway", 200),
                sanitizeServiceArtworkUrl(artworkUrl),
                cleanUrl,
                Math.max(0L, durationMs),
                headers,
                null,
                "",
                sanitizeServiceText(languageBucket, "", 48),
                sanitizeServiceText(subRegion, "", 48),
                sanitizeServiceText(subGenre, "", 64),
                sanitizeServiceText(formatMode, "", 48),
                sanitizeServiceText(mood, "", 32),
                Math.max(0, Math.min(5, energyLevel)),
                smartScore,
                sanitizeServiceText(era, "", 32),
                Math.max(0d, Math.min(1d, bucketConfidence))
            )
        );
        while (nativeRecentPool.size() > MAX_RECENT_POOL) {
            nativeRecentPool.remove(0);
        }
    }

    private void recordRecentNativeArtist(@Nullable String artist) {
        String key = extractAudioCachePrimaryArtist(artist);
        if (key.isEmpty()) return;
        recentNativeArtistKeys.remove(key);
        recentNativeArtistKeys.add(0, key);
        while (recentNativeArtistKeys.size() > MAX_RECENT_ARTIST_KEYS) {
            recentNativeArtistKeys.remove(recentNativeArtistKeys.size() - 1);
        }
    }

    private boolean isArtistInRecentSpacingWindow(@Nullable String artist) {
        String key = extractAudioCachePrimaryArtist(artist);
        if (key.isEmpty()) return false;
        int limit = Math.min(3, recentNativeArtistKeys.size());
        for (int i = 0; i < limit; i++) {
            if (key.equals(recentNativeArtistKeys.get(i))) {
                return true;
            }
        }
        return false;
    }

    private boolean promoteNextFromRecentPool() {
        for (int i = nativeRecentPool.size() - 1; i >= 0; i--) {
            QueuedTrackMeta item = nativeRecentPool.get(i);
            if (item == null || !isValidStreamUrl(item.streamUrl)) {
                nativeRecentPool.remove(i);
            }
        }
        if (nativeRecentPool.isEmpty()) {
            return false;
        }
        QueuedTrackMeta chosen = null;
        int chosenIdx = -1;
        String lockBucket = currentLanguageBucket != null ? currentLanguageBucket : "";
        String lockSubRegion = currentSubRegion != null ? currentSubRegion : "";
        String lockFormatMode = currentFormatMode != null ? currentFormatMode : "";

        // Pass 1: strictly unplayed matching tracks
        double bestUnplayedScore = -1e9d;
        for (int i = 0; i < nativeRecentPool.size(); i++) {
            QueuedTrackMeta candidate = nativeRecentPool.get(i);
            if (isSameNativeTrack(candidate.trackId, candidate.title, candidate.artist, activeTrackId, currentTitle, currentArtist)) {
                continue;
            }
            if (isNativeTrackPlayed(candidate.trackId, candidate.title, candidate.artist)) {
                continue;
            }
            if ("unknown".equals(candidate.languageBucket)
                || (candidate.bucketConfidence > 0d && candidate.bucketConfidence < 0.65d)) {
                continue;
            }
            if (!lockBucket.isEmpty() && !"unknown".equals(lockBucket) && !lockBucket.equals(candidate.languageBucket)) {
                continue;
            }
            if ("daerah".equals(lockBucket) && !lockSubRegion.isEmpty() && !lockSubRegion.equals(candidate.subRegion)) {
                continue;
            }
            double s = candidate.smartScore > 0d ? candidate.smartScore : 50d;
            if (!lockFormatMode.isEmpty() && !candidate.formatMode.isEmpty() && lockFormatMode.equals(candidate.formatMode)) {
                s += 20d;
            }
            if (isArtistInRecentSpacingWindow(candidate.artist)) {
                s -= 45d;
            }
            if (s > bestUnplayedScore) {
                bestUnplayedScore = s;
                chosen = candidate;
                chosenIdx = i;
            }
        }

        // Pass 2: if daerah sub-region exhausted, check unplayed same languageBucket
        if (chosen == null && "daerah".equals(lockBucket) && !lockSubRegion.isEmpty()) {
            double bestBucketUnplayed = -1e9d;
            for (int i = 0; i < nativeRecentPool.size(); i++) {
                QueuedTrackMeta candidate = nativeRecentPool.get(i);
                if (isSameNativeTrack(candidate.trackId, candidate.title, candidate.artist, activeTrackId, currentTitle, currentArtist)) {
                    continue;
                }
                if (isNativeTrackPlayed(candidate.trackId, candidate.title, candidate.artist)) {
                    continue;
                }
                if ("unknown".equals(candidate.languageBucket)
                    || (candidate.bucketConfidence > 0d && candidate.bucketConfidence < 0.65d)) {
                    continue;
                }
                if (!lockBucket.equals(candidate.languageBucket)) {
                    continue;
                }
                double s = (candidate.smartScore > 0d ? candidate.smartScore : 50d)
                    - (isArtistInRecentSpacingWindow(candidate.artist) ? 45d : 0d);
                if (s > bestBucketUnplayed) {
                    bestBucketUnplayed = s;
                    chosen = candidate;
                    chosenIdx = i;
                }
            }
        }

        // Pass 3: only when 100% of matching pool has been played, pick least-recently played (never index 0 blindly)
        if (chosen == null) {
            long oldestSeq = Long.MAX_VALUE;
            double bestTieScore = -1e9d;
            for (int i = 0; i < nativeRecentPool.size(); i++) {
                QueuedTrackMeta candidate = nativeRecentPool.get(i);
                if (isSameNativeTrack(candidate.trackId, candidate.title, candidate.artist, activeTrackId, currentTitle, currentArtist)) {
                    continue;
                }
                if ("unknown".equals(candidate.languageBucket)
                    || (candidate.bucketConfidence > 0d && candidate.bucketConfidence < 0.65d)) {
                    continue;
                }
                if (!lockBucket.isEmpty() && !"unknown".equals(lockBucket) && !lockBucket.equals(candidate.languageBucket)) {
                    continue;
                }
                if ("daerah".equals(lockBucket) && !lockSubRegion.isEmpty() && !lockSubRegion.equals(candidate.subRegion)) {
                    continue;
                }
                long seq = getNativePlayedOrderSeq(candidate.trackId, candidate.title, candidate.artist);
                double tieScore = (candidate.smartScore > 0d ? candidate.smartScore : 50d)
                    - (isArtistInRecentSpacingWindow(candidate.artist) ? 45d : 0d);
                if (seq < oldestSeq || (seq == oldestSeq && tieScore > bestTieScore)) {
                    oldestSeq = seq;
                    bestTieScore = tieScore;
                    chosen = candidate;
                    chosenIdx = i;
                }
            }
        }

        // Pass 4: last-resort safety net so playback never stalls at 0:00 when valid tracks exist
        if (chosen == null) {
            long oldestSeq = Long.MAX_VALUE;
            double bestTieScore = -1e9d;
            for (int i = 0; i < nativeRecentPool.size(); i++) {
                QueuedTrackMeta candidate = nativeRecentPool.get(i);
                if (isSameNativeTrack(candidate.trackId, candidate.title, candidate.artist, activeTrackId, currentTitle, currentArtist)) {
                    continue;
                }
                long seq = getNativePlayedOrderSeq(candidate.trackId, candidate.title, candidate.artist);
                double tieScore = (candidate.smartScore > 0d ? candidate.smartScore : 50d)
                    - (isArtistInRecentSpacingWindow(candidate.artist) ? 45d : 0d);
                if (seq < oldestSeq || (seq == oldestSeq && tieScore > bestTieScore)) {
                    oldestSeq = seq;
                    bestTieScore = tieScore;
                    chosen = candidate;
                    chosenIdx = i;
                }
            }
        }

        if (chosen == null || chosenIdx < 0) {
            return false;
        }
        nativeRecentPool.remove(chosenIdx);
        nativeRecentPool.add(chosen);
        recordNativePlayedTrack(chosen.trackId, chosen.title, chosen.artist);
        nextTrackId = chosen.trackId;
        nextTitle = chosen.title;
        nextArtist = chosen.artist;
        nextAlbum = chosen.album;
        nextArtworkUrl = chosen.artworkUrl;
        nextStreamUrl = chosen.streamUrl;
        nextDurationMs = chosen.durationMs;
        nextLanguageBucket = chosen.languageBucket;
        nextSubRegion = chosen.subRegion;
        nextSubGenre = chosen.subGenre;
        nextFormatMode = chosen.formatMode;
        nextStreamHeaders.clear();
        nextStreamHeaders.putAll(chosen.headers);
        return true;
    }

    private void promoteNextFromUpNextQueue() {
        List<QueuedTrackMeta> skippedPlayed = new ArrayList<>();
        while (!upNextQueue.isEmpty()) {
            QueuedTrackMeta candidate = upNextQueue.remove(0);
            if (candidate == null || !isValidStreamUrl(candidate.streamUrl)) {
                continue;
            }
            if (isSameNativeTrack(candidate.trackId, candidate.title, candidate.artist, activeTrackId, currentTitle, currentArtist)) {
                continue;
            }
            if (isNativeTrackPlayed(candidate.trackId, candidate.title, candidate.artist)) {
                skippedPlayed.add(candidate);
                continue;
            }
            nextTrackId = candidate.trackId;
            nextTitle = candidate.title;
            nextArtist = candidate.artist;
            nextAlbum = candidate.album;
            nextArtworkUrl = candidate.artworkUrl;
            nextStreamUrl = candidate.streamUrl;
            nextDurationMs = candidate.durationMs;
            nextLanguageBucket = candidate.languageBucket;
            nextSubRegion = candidate.subRegion;
            nextSubGenre = candidate.subGenre;
            nextFormatMode = candidate.formatMode;
            nextStreamHeaders.clear();
            nextStreamHeaders.putAll(candidate.headers);
            return;
        }
        if (!skippedPlayed.isEmpty()) {
            QueuedTrackMeta fallback = skippedPlayed.remove(0);
            upNextQueue.addAll(skippedPlayed);
            nextTrackId = fallback.trackId;
            nextTitle = fallback.title;
            nextArtist = fallback.artist;
            nextAlbum = fallback.album;
            nextArtworkUrl = fallback.artworkUrl;
            nextStreamUrl = fallback.streamUrl;
            nextDurationMs = fallback.durationMs;
            nextLanguageBucket = fallback.languageBucket;
            nextSubRegion = fallback.subRegion;
            nextSubGenre = fallback.subGenre;
            nextFormatMode = fallback.formatMode;
            nextStreamHeaders.clear();
            nextStreamHeaders.putAll(fallback.headers);
            return;
        }
        nextStreamUrl = "";
    }

    private QueuedTrackMeta buildCurrentQueuedTrackMeta() {
        List<String> backups = new ArrayList<>();
        if (streamCandidates.size() > 1) {
            backups.addAll(streamCandidates.subList(1, streamCandidates.size()));
        } else if (activeTrack != null && !activeTrack.backupUrls.isEmpty()) {
            backups.addAll(activeTrack.backupUrls);
        }
        String ua = currentStreamUserAgent != null && !currentStreamUserAgent.isEmpty()
            ? currentStreamUserAgent
            : (activeTrack != null ? activeTrack.userAgent : "");
        return new QueuedTrackMeta(
            activeTrackId,
            currentTitle,
            currentArtist,
            currentAlbum,
            currentArtworkUrl,
            currentStreamUrl,
            currentDurationMs,
            currentStreamHeaders,
            backups,
            ua,
            currentLanguageBucket,
            currentSubRegion,
            currentSubGenre,
            currentFormatMode
        );
    }

    private void popMatchingPrevHistoryEntry(@Nullable String incomingTrackId, @Nullable String incomingStreamUrl) {
        if (prevTrackHistory.isEmpty()) return;
        QueuedTrackMeta top = prevTrackHistory.get(prevTrackHistory.size() - 1);
        if (top == null) {
            prevTrackHistory.remove(prevTrackHistory.size() - 1);
            return;
        }
        String cleanIncomingId = sanitizeServiceText(incomingTrackId, "", 200);
        String cleanIncomingUrl = incomingStreamUrl != null ? incomingStreamUrl.trim() : "";
        if ((!cleanIncomingId.isEmpty() && TextUtils.equals(top.trackId, cleanIncomingId))
                || (!cleanIncomingUrl.isEmpty() && TextUtils.equals(top.streamUrl, cleanIncomingUrl))) {
            prevTrackHistory.remove(prevTrackHistory.size() - 1);
        }
    }

    private void pushOutgoingToFrontOfUpNextQueue() {
        if (!isValidStreamUrl(currentStreamUrl)) return;
        QueuedTrackMeta outgoing = buildCurrentQueuedTrackMeta();
        if (!upNextQueue.isEmpty()) {
            QueuedTrackMeta head = upNextQueue.get(0);
            if (head != null
                    && ((!outgoing.trackId.isEmpty() && TextUtils.equals(head.trackId, outgoing.trackId))
                        || TextUtils.equals(head.streamUrl, outgoing.streamUrl))) {
                nextTrackId = head.trackId;
                nextTitle = head.title;
                nextArtist = head.artist;
                nextAlbum = head.album;
                nextArtworkUrl = head.artworkUrl;
                nextStreamUrl = head.streamUrl;
                nextDurationMs = head.durationMs;
                nextLanguageBucket = head.languageBucket;
                nextSubRegion = head.subRegion;
                nextSubGenre = head.subGenre;
                nextFormatMode = head.formatMode;
                nextStreamHeaders.clear();
                nextStreamHeaders.putAll(head.headers);
                return;
            }
        }
        upNextQueue.add(0, outgoing);
        while (upNextQueue.size() > 24) {
            upNextQueue.remove(upNextQueue.size() - 1);
        }
        nextTrackId = outgoing.trackId;
        nextTitle = outgoing.title;
        nextArtist = outgoing.artist;
        nextAlbum = outgoing.album;
        nextArtworkUrl = outgoing.artworkUrl;
        nextStreamUrl = outgoing.streamUrl;
        nextDurationMs = outgoing.durationMs;
        nextLanguageBucket = outgoing.languageBucket;
        nextSubRegion = outgoing.subRegion;
        nextSubGenre = outgoing.subGenre;
        nextFormatMode = outgoing.formatMode;
        nextStreamHeaders.clear();
        nextStreamHeaders.putAll(outgoing.headers);
    }

    private void pushNativePrevHistory() {
        if (!isValidStreamUrl(currentStreamUrl)) return;
        if (!prevTrackHistory.isEmpty()) {
            QueuedTrackMeta top = prevTrackHistory.get(prevTrackHistory.size() - 1);
            if (top != null
                    && ((!activeTrackId.isEmpty() && TextUtils.equals(top.trackId, activeTrackId))
                        || (activeTrackId.isEmpty() && TextUtils.equals(top.streamUrl, currentStreamUrl)))) {
                return;
            }
        }
        prevTrackHistory.add(buildCurrentQueuedTrackMeta());
        while (prevTrackHistory.size() > MAX_HISTORY_ITEMS) {
            prevTrackHistory.remove(0);
        }
    }

    private void emitTrackAdvancedToBridge(boolean isPrevious) {
        TrackAdvancedListener listener = trackAdvancedListener;
        if (listener == null) return;
        try {
            listener.onTrackAdvanced(
                activePlaySessionId,
                activeTrackId,
                currentTitle,
                currentArtist,
                currentAlbum,
                currentArtworkUrl,
                currentDurationMs,
                currentStreamUrl,
                0L,
                true,
                isPrevious
            );
        } catch (Throwable ignored) {}
    }

    private void advanceToNextTrackNatively() {
        if (!isValidStreamUrl(nextStreamUrl) && !upNextQueue.isEmpty()) {
            promoteNextFromUpNextQueue();
        }
        if (!isValidStreamUrl(nextStreamUrl)) return;
        QueuedTrackMeta target = new QueuedTrackMeta(
            nextTrackId,
            nextTitle,
            nextArtist,
            nextAlbum,
            nextArtworkUrl,
            nextStreamUrl,
            nextDurationMs,
            nextStreamHeaders,
            null,
            "",
            nextLanguageBucket,
            nextSubRegion,
            nextSubGenre,
            nextFormatMode
        );
        nextTrackId = "";
        nextTitle = "";
        nextArtist = "";
        nextAlbum = "Soundway";
        nextArtworkUrl = "";
        nextStreamUrl = "";
        nextDurationMs = 0L;
        nextLanguageBucket = "";
        nextSubRegion = "";
        nextSubGenre = "";
        nextFormatMode = "";
        nextStreamHeaders.clear();
        if (!upNextQueue.isEmpty()) {
            QueuedTrackMeta head = upNextQueue.get(0);
            if (head != null
                    && ((!target.trackId.isEmpty() && TextUtils.equals(head.trackId, target.trackId))
                        || TextUtils.equals(head.streamUrl, target.streamUrl))) {
                upNextQueue.remove(0);
                target = new QueuedTrackMeta(
                    target.trackId,
                    target.title,
                    target.artist,
                    target.album,
                    target.artworkUrl,
                    target.streamUrl,
                    target.durationMs,
                    target.headers,
                    head.backupUrls != null ? head.backupUrls : target.backupUrls,
                    head.userAgent != null ? head.userAgent : target.userAgent,
                    !target.languageBucket.isEmpty() ? target.languageBucket : head.languageBucket,
                    !target.subRegion.isEmpty() ? target.subRegion : head.subRegion,
                    !target.subGenre.isEmpty() ? target.subGenre : head.subGenre,
                    !target.formatMode.isEmpty() ? target.formatMode : head.formatMode
                );
            }
        }
        advanceToTrackNatively(target, false);
        if (!upNextQueue.isEmpty()) {
            promoteNextFromUpNextQueue();
        }
    }

    private void advanceToTrackNatively(QueuedTrackMeta target, boolean isPrevious) {
        if (isShuttingDown || target == null || !isValidStreamUrl(target.streamUrl)) return;
        cancelEmptyQueueHoldTimeout();
        pendingAutoAdvanceOnRefill = false;
        stopPositionTicker();
        nativePlayGeneration.incrementAndGet();
        detachAndReleasePlayerAsync();
        synchronized (playerLock) {
            isTransitioning = true;
            playbackState = PlaybackState.LOADING;
            transientFocusPaused = false;
            isLoading = true;
            isBuffering = true;

            userExplicitlyPaused = false;
            waitingForNetwork = false;
            lastBufferedPercent = 0;
            stalledDurationMs = 0L;
            activeTrackStallRetries = 0;
            pendingSeekMs = 0L;
            pendingSeekTrackId = "";
            lastNativeSeekTargetMs = -1L;
            lastNativeSeekAtElapsed = 0L;
            lastKnownPositionMs = 0L;
            lastPositionMs = 0L;
            playbackBaselinePosMs = 0L;
            lastTickPosMs = -1L;
            nativeAdvanceConfirmed = false;
            if (isPrevious) {
                pushOutgoingToFrontOfUpNextQueue();
            } else {
                recordNativePlayedTrack(activeTrackId, currentTitle, currentArtist);
                pushNativePrevHistory();
            }
            activePlaySessionId = Math.max(activePlaySessionId + 1L, ++nativePlayerSeq);
            activeNativeSessionId = activePlaySessionId;
            activeTrackId = sanitizeServiceText(target.trackId, "", 200);
            currentTitle = sanitizeServiceText(target.title, "Soundway", 200);
            currentArtist = sanitizeServiceText(target.artist, "Pemutar Musik", 200);
            currentAlbum = sanitizeServiceText(target.album, "Soundway", 200);
            currentArtworkUrl = sanitizeServiceArtworkUrl(target.artworkUrl);
            currentLanguageBucket = sanitizeServiceText(target.languageBucket, "", 48);
            currentSubRegion = sanitizeServiceText(target.subRegion, "", 48);
            currentSubGenre = sanitizeServiceText(target.subGenre, "", 64);
            currentFormatMode = sanitizeServiceText(target.formatMode, "", 48);
            if (!isPrevious) {
                recordNativePlayedTrack(activeTrackId, currentTitle, currentArtist);
            }
            cachedArtworkBitmap = defaultLauncherBitmap;
            loadedArtworkUrl = "";
            currentStreamUrl = target.streamUrl.trim();
            currentDurationMs = Math.max(0L, target.durationMs);
            currentStreamHeaders.clear();
            if (!target.headers.isEmpty()) {
                currentStreamHeaders.putAll(target.headers);
            }
            currentStreamUserAgent = target.userAgent != null ? target.userAgent : "";
            currentLyricLine = "";
            nextLyricLine = "";
            currentLyricWord = "";
            lastPositionSyncedAtElapsed = SystemClock.elapsedRealtime();
            streamCandidates.clear();
            streamCandidates.add(currentStreamUrl);
            if (target.backupUrls != null) {
                for (String backup : target.backupUrls) {
                    if (isValidStreamUrl(backup) && !streamCandidates.contains(backup.trim())) {
                        streamCandidates.add(backup.trim());
                    }
                }
            }
            currentCandidateIndex = 0;
            activeTrack = new TrackPayload(
                activeTrackId,
                currentTitle,
                currentArtist,
                currentAlbum,
                currentArtworkUrl,
                currentStreamUrl,
                streamCandidates.size() > 1 ? streamCandidates.subList(1, streamCandidates.size()) : null,
                currentDurationMs,
                currentStreamHeaders,
                currentStreamUserAgent,
                currentLanguageBucket,
                currentSubRegion,
                currentSubGenre,
                currentFormatMode
            );
            takeoverActive = true;
            currentEngineMode = "native";
            playbackWanted = true;
            isPlaying = true;
            isLoading = true;
            isBuffering = true;
        }
        acquireLocks();
        persistCurrentTrackState();
        updateMediaSessionAndNotification();
        updateOutsideAppOverlay();
        emitTrackChangedToBridge();
        emitTrackAdvancedToBridge(isPrevious);
        emitStateToBridge("LOADING", null);
        addToNativeRecentPool(
            activeTrackId,
            currentTitle,
            currentArtist,
            currentAlbum,
            currentArtworkUrl,
            currentStreamUrl,
            currentDurationMs,
            currentStreamHeaders,
            currentLanguageBucket,
            currentSubRegion,
            currentSubGenre,
            currentFormatMode,
            target.mood,
            target.energyLevel,
            target.smartScore
        );
        recordRecentNativeArtist(currentArtist);
        if (!trySwapToPrePreparedPlayer(target, activePlaySessionId)) {
            startNativeTakeoverPlayer(currentStreamUrl, 0L, activePlaySessionId, activeTrackId);
        }
        loadArtworkAsyncIfNeeded(currentArtworkUrl);
    }

    private void pauseNativeTakeoverPlayback() {
        cancelNativeSkipDebounce();
        cancelPrepareTimeout();
        cancelAdvanceTimeout();
        cancelStartVerification();
        cancelEmptyQueueHoldTimeout();
        cancelVolumeRamp();
        cancelAutoCollapseTimer();
        stopGameWatchdog();
        isDucked = false;
        isTransitioning = false;
        pendingAutoAdvanceOnRefill = false;
        transientFocusPaused = false;
        playbackState = PlaybackState.PAUSED;
        userExplicitlyPaused = true;
        waitingForNetwork = false;
        stalledDurationMs = 0L;
        playbackWanted = false;
        playbackStartedAtElapsed = 0L;
        isPlaying = false;
        isLoading = false;
        isBuffering = false;
        stopPositionTicker();
        logAudioDiag("EXPLICIT_PAUSE", activeTrackId, currentStreamUrl, "");
        final MediaPlayer targetMp;
        final boolean targetPrepared;
        synchronized (playerLock) {
            targetMp = nativePlayer;
            targetPrepared = nativePlayerPrepared;
        }
        if (targetMp != null && targetPrepared) {
            try {
                lastPositionMs = safeGetNativePosition();
                lastKnownPositionMs = Math.max(lastKnownPositionMs, lastPositionMs);
                lastPositionSyncedAtElapsed = SystemClock.elapsedRealtime();
                if (targetMp.isPlaying()) {
                    targetMp.pause();
                }
                float audibleVol = currentVolume > 0.01f ? Math.min(1.0f, currentVolume) : 1.0f;
                targetMp.setVolume(audibleVol, audibleVol);
            } catch (Exception ignored) {}
        } else if (targetMp != null) {
            detachAndReleasePlayerAsync();
        }
        releaseLocks();
        updateMediaSessionAndNotification();
        updateOutsideAppOverlay();
        emitStateToBridge("PAUSED", null);
    }

    private void stopNativeTakeoverPlayer() {
        nativePlayGeneration.incrementAndGet();
        cancelNativeSkipDebounce();
        cancelPrepareTimeout();
        cancelAdvanceTimeout();
        cancelStartVerification();
        cancelEmptyQueueHoldTimeout();
        cancelVolumeRamp();
        cancelAutoCollapseTimer();
        stopGameWatchdog();
        isDucked = false;
        isTransitioning = false;
        pendingAutoAdvanceOnRefill = false;
        transientFocusPaused = false;
        waitingForNetwork = false;
        stalledDurationMs = 0L;
        playbackStartedAtElapsed = 0L;
        nativePlayerSeq++;
        takeoverActive = false;
        nativeAdvanceConfirmed = false;
        lastTickPosMs = -1L;
        isPlaying = false;
        isLoading = false;
        stopPositionTicker();
        releaseLocks();
        releaseNativePlayerOnly();
    }

    private void releaseNativePlayerOnly() {
        detachAndReleasePlayerAsync();
    }

    private void startPositionTicker() {
        mainHandler.removeCallbacks(positionTicker);
        mainHandler.post(positionTicker);
    }

    private void stopPositionTicker() {
        mainHandler.removeCallbacks(positionTicker);
    }

    private long safeGetNativePosition() {
        synchronized (playerLock) {
            if (nativePlayer != null && nativePlayerPrepared && !isTransitioning && resettingDepth.get() == 0L) {
                try {
                    return Math.max(0L, nativePlayer.getCurrentPosition());
                } catch (Throwable ignored) {}
            }
        }
        return nativePlayerPrepared ? Math.max(0L, lastPositionMs) : 0L;
    }

    private long estimatedPositionMs() {
        long nowElapsed = SystemClock.elapsedRealtime();
        if (lastNativeSeekTargetMs >= 0L && (nowElapsed - lastNativeSeekAtElapsed) < 1200L) {
            if (takeoverActive && nativePlayer != null && nativePlayerPrepared) {
                long realPos = safeGetNativePosition();
                if (Math.abs(realPos - lastNativeSeekTargetMs) <= 2500L) {
                    lastNativeSeekTargetMs = -1L;
                    return realPos;
                }
            }
            return lastNativeSeekTargetMs;
        }
        if (takeoverActive) {
            if (nativePlayer != null && nativePlayerPrepared) {
                return safeGetNativePosition();
            }
            return Math.max(0L, lastPositionMs);
        }
        if (!isPlaying || isLoading || lastPositionSyncedAtElapsed <= 0L) {
            return Math.max(0L, lastPositionMs);
        }
        long elapsed = Math.max(0L, nowElapsed - lastPositionSyncedAtElapsed);
        long est = lastPositionMs + (long) (elapsed * currentSpeed);
        if (currentDurationMs > 0L) {
            est = Math.min(currentDurationMs, est);
        }
        return Math.max(0L, est);
    }

    private String buildTrackJsonString() {
        try {
            JSONObject obj = new JSONObject();
            obj.put("id", activeTrackId != null ? activeTrackId : "");
            obj.put("trackId", activeTrackId != null ? activeTrackId : "");
            obj.put("title", currentTitle != null ? currentTitle : "Soundway");
            obj.put("artist", currentArtist != null ? currentArtist : "Pemutar Musik");
            obj.put("album", currentAlbum != null ? currentAlbum : "Soundway");
            obj.put("artwork", currentArtworkUrl != null ? currentArtworkUrl : "");
            obj.put("artworkUrl", currentArtworkUrl != null ? currentArtworkUrl : "");
            obj.put("streamUrl", currentStreamUrl != null ? currentStreamUrl : "");
            long effectiveDur = resolveEffectiveDurationMs();
            obj.put("durationMs", effectiveDur);
            obj.put("duration", effectiveDur / 1000.0d);
            if (currentLanguageBucket != null && !currentLanguageBucket.isEmpty()) {
                obj.put("languageBucket", currentLanguageBucket);
            }
            if (currentSubRegion != null && !currentSubRegion.isEmpty()) {
                obj.put("subRegion", currentSubRegion);
            }
            if (currentSubGenre != null && !currentSubGenre.isEmpty()) {
                obj.put("subGenre", currentSubGenre);
            }
            if (currentFormatMode != null && !currentFormatMode.isEmpty()) {
                obj.put("formatMode", currentFormatMode);
            }
            return obj.toString();
        } catch (Throwable ignored) {
            return "{}";
        }
    }

    private static String serializeQueueMetaListJson(@Nullable List<QueuedTrackMeta> items) {
        JSONArray arr = new JSONArray();
        if (items == null || items.isEmpty()) {
            return "[]";
        }
        try {
            for (QueuedTrackMeta item : items) {
                if (item == null || !isValidStreamUrl(item.streamUrl)) continue;
                JSONObject obj = new JSONObject();
                obj.put("id", item.trackId);
                obj.put("trackId", item.trackId);
                obj.put("title", item.title);
                obj.put("artist", item.artist);
                obj.put("album", item.album);
                obj.put("artwork", item.artworkUrl);
                obj.put("artworkUrl", item.artworkUrl);
                obj.put("streamUrl", item.streamUrl);
                obj.put("durationMs", item.durationMs);
                obj.put("duration", item.durationMs / 1000.0d);
                if (item.languageBucket != null && !item.languageBucket.isEmpty()) {
                    obj.put("languageBucket", item.languageBucket);
                }
                if (item.subRegion != null && !item.subRegion.isEmpty()) {
                    obj.put("subRegion", item.subRegion);
                }
                if (item.subGenre != null && !item.subGenre.isEmpty()) {
                    obj.put("subGenre", item.subGenre);
                }
                if (item.formatMode != null && !item.formatMode.isEmpty()) {
                    obj.put("formatMode", item.formatMode);
                }
                arr.put(obj);
            }
        } catch (Throwable ignored) {}
        return arr.toString();
    }

    private String buildUpNextSnapshotJson() {
        List<QueuedTrackMeta> combined = new ArrayList<>();
        if (isValidStreamUrl(nextStreamUrl)) {
            combined.add(
                new QueuedTrackMeta(
                    nextTrackId,
                    nextTitle,
                    nextArtist,
                    nextAlbum,
                    nextArtworkUrl,
                    nextStreamUrl,
                    nextDurationMs,
                    nextStreamHeaders,
                    null,
                    "",
                    nextLanguageBucket,
                    nextSubRegion,
                    nextSubGenre,
                    nextFormatMode
                )
            );
        }
        for (QueuedTrackMeta q : upNextQueue) {
            if (q == null || !isValidStreamUrl(q.streamUrl)) continue;
            if (!nextTrackId.isEmpty() && TextUtils.equals(q.trackId, nextTrackId)) continue;
            if (TextUtils.equals(q.streamUrl, nextStreamUrl)) continue;
            combined.add(q);
        }
        return serializeQueueMetaListJson(combined);
    }

    private Snapshot buildSnapshot() {
        String stateName = playbackState == PlaybackState.ERROR
            ? "ERROR"
            : (waitingForNetwork || isLoading || isTransitioning)
            ? "LOADING"
            : isPlaying
            ? "PLAYING"
            : playbackWanted
            ? "PAUSED"
            : "IDLE";
        boolean bufferingNow = playbackState != PlaybackState.ERROR
            && (isBuffering || isLoading || waitingForNetwork || isTransitioning);
        return new Snapshot(
            stateName,
            takeoverActive,
            isPlaying,
            nativePlayerPrepared,
            bufferingNow,
            estimatedPositionMs(),
            resolveEffectiveDurationMs(),
            SystemClock.elapsedRealtime(),
            currentSpeed > 0.25f ? currentSpeed : 1.0f,
            currentAudioMode != null && !currentAudioMode.isEmpty() ? currentAudioMode : "original",
            activePlaySessionId,
            activeClientRequestId,
            nativeEventSeq.get(),
            activeTrackId,
            currentTitle,
            currentArtist,
            currentAlbum,
            currentArtworkUrl,
            currentStreamUrl,
            currentLyricLine,
            nextLyricLine,
            currentLyricWord,
            activeActionSource != null ? activeActionSource : "js_bridge",
            userExplicitlyPaused,
            buildTrackJsonString(),
            buildUpNextSnapshotJson(),
            serializeQueueMetaListJson(prevTrackHistory)
        );
    }

    private void emitStateToBridge(String stateName, @Nullable String errorMsg) {
        StateListener listener = stateListener;
        if (listener == null) return;
        try {
            long emittedAt = SystemClock.elapsedRealtime();
            boolean bufferingNow = isBuffering || isLoading || waitingForNetwork || isTransitioning || "LOADING".equals(stateName);
            long sessionOut = activePlaySessionId > 0L ? activePlaySessionId : nativePlayGeneration.get();
            long posOut = (takeoverActive && !nativePlayerPrepared)
                ? Math.max(0L, lastPositionMs)
                : estimatedPositionMs();
            float rateOut = currentSpeed > 0.25f ? currentSpeed : 1.0f;
            String modeOut = currentAudioMode != null && !currentAudioMode.isEmpty() ? currentAudioMode : "original";
            listener.onPlaybackStateChanged(
                sessionOut,
                activeClientRequestId,
                nativeEventSeq.incrementAndGet(),
                activeTrackId,
                stateName,
                isPlaying,
                nativePlayerPrepared,
                bufferingNow,
                posOut,
                resolveEffectiveDurationMs(),
                emittedAt,
                rateOut,
                modeOut,
                currentStreamUrl,
                errorMsg
            );
        } catch (Throwable ignored) {}
    }

    private void emitTrackChangedToBridge() {
        TrackChangedListener listener = trackChangedListener;
        if (listener == null) return;
        try {
            long emittedAt = SystemClock.elapsedRealtime();
            long sessionOut = activePlaySessionId > 0L ? activePlaySessionId : nativePlayGeneration.get();
            float rateOut = currentSpeed > 0.25f ? currentSpeed : 1.0f;
            String modeOut = currentAudioMode != null && !currentAudioMode.isEmpty() ? currentAudioMode : "original";
            listener.onTrackChanged(
                sessionOut,
                activeClientRequestId,
                nativeEventSeq.incrementAndGet(),
                activeTrackId,
                currentTitle,
                currentArtist,
                currentAlbum,
                currentArtworkUrl,
                Math.max(0L, lastPositionMs),
                resolveEffectiveDurationMs(),
                isPlaying,
                nativePlayerPrepared,
                isBuffering || isLoading || waitingForNetwork || isTransitioning,
                emittedAt,
                rateOut,
                modeOut,
                currentStreamUrl,
                activeActionSource != null ? activeActionSource : "js_bridge",
                userExplicitlyPaused,
                buildTrackJsonString(),
                buildUpNextSnapshotJson(),
                serializeQueueMetaListJson(prevTrackHistory)
            );
        } catch (Throwable ignored) {}
    }

    private void emitSeekCompletedToBridge() {
        SeekCompletedListener listener = seekCompletedListener;
        if (listener == null) return;
        try {
            long emittedAt = SystemClock.elapsedRealtime();
            long sessionOut = activePlaySessionId > 0L ? activePlaySessionId : nativePlayGeneration.get();
            float rateOut = currentSpeed > 0.25f ? currentSpeed : 1.0f;
            String modeOut = currentAudioMode != null && !currentAudioMode.isEmpty() ? currentAudioMode : "original";
            listener.onSeekCompleted(
                sessionOut,
                activeClientRequestId,
                nativeEventSeq.incrementAndGet(),
                activeTrackId,
                Math.max(0L, lastPositionMs),
                resolveEffectiveDurationMs(),
                isPlaying,
                nativePlayerPrepared,
                isBuffering || isLoading || waitingForNetwork || isTransitioning,
                emittedAt,
                rateOut,
                modeOut,
                currentStreamUrl
            );
        } catch (Throwable ignored) {}
    }

    private void persistCurrentTrackState() {
        try {
            SharedPreferences prefs = getSharedPreferences(
                SoundwayBootReceiver.PREFS_NAME,
                Context.MODE_PRIVATE
            );
            prefs.edit()
                .putString(SoundwayBootReceiver.KEY_LAST_TITLE, currentTitle)
                .putString(SoundwayBootReceiver.KEY_LAST_ARTIST, currentArtist)
                .putString(SoundwayBootReceiver.KEY_LAST_ALBUM, currentAlbum)
                .putString(SoundwayBootReceiver.KEY_LAST_ARTWORK_URL, currentArtworkUrl)
                .putString(SoundwayBootReceiver.KEY_LAST_STREAM_URL, currentStreamUrl)
                .putLong(SoundwayBootReceiver.KEY_LAST_DURATION_MS, currentDurationMs)
                .putBoolean(SoundwayBootReceiver.KEY_ISLAND_ENABLED, true)
                .apply();
        } catch (Throwable ignored) {}
    }

    private int resolveSafeSmallIcon() {
        try {
            ApplicationInfo appInfo = getApplicationInfo();
            if (appInfo != null && appInfo.icon != 0) {
                return appInfo.icon;
            }
        } catch (Throwable ignored) {}
        return android.R.drawable.ic_media_play;
    }

    private void ensureForegroundStarted() {
        try {
            if (notificationManager == null) {
                try {
                    notificationManager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                } catch (Throwable ignored) {}
            }
            createNotificationChannel();
            Notification notification = buildNotification();
            if (notification == null) {
                notification = new NotificationCompat.Builder(this, CHANNEL_ID)
                    .setSmallIcon(resolveSafeSmallIcon())
                    .setContentTitle("Soundway")
                    .setContentText("Pemutar Musik")
                    .setPriority(NotificationCompat.PRIORITY_LOW)
                    .build();
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                try {
                    startForeground(
                        NOTIFICATION_ID,
                        notification,
                        ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
                    );
                    foregroundStarted = true;
                    return;
                } catch (Throwable ignored) {}
            }
            try {
                startForeground(NOTIFICATION_ID, notification);
                foregroundStarted = true;
            } catch (Throwable ignored) {}
        } catch (Throwable ignored) {}
    }

    private void updateMediaSessionAndNotification() {
        updateMediaSession(true);
        if (foregroundStarted && notificationManager != null) {
            try {
                Notification notif = buildNotification();
                if (notif != null) {
                    notificationManager.notify(NOTIFICATION_ID, notif);
                }
            } catch (Throwable ignored) {}
        }
    }

    private boolean shouldShowLyricsInUi() {
        return isPlaying && !isLoading && estimatedPositionMs() > 200L;
    }

    private void updateMediaSession(boolean includeMetadata) {
        if (mediaSession == null) return;
        try {
            if (includeMetadata) {
                boolean showLyricsNow = shouldShowLyricsInUi();
                String safeTitle = currentTitle != null && !currentTitle.isEmpty() ? currentTitle : "Soundway";
                String safeArtist = currentArtist != null && !currentArtist.isEmpty() ? currentArtist : "Pemutar Musik";
                String safeAlbum = currentAlbum != null && !currentAlbum.isEmpty() ? currentAlbum : "Soundway";
                String displaySubtitle = waitingForNetwork
                    ? "Menunggu koneksi jaringan..."
                    : isLoading
                    ? "Menyiapkan audio..."
                    : (showLyricsNow && currentLyricLine != null && !currentLyricLine.isEmpty() ? currentLyricLine : safeArtist);
                MediaMetadataCompat.Builder metaBuilder = new MediaMetadataCompat.Builder()
                    .putString(MediaMetadataCompat.METADATA_KEY_TITLE, safeTitle)
                    .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, safeArtist)
                    .putString(MediaMetadataCompat.METADATA_KEY_ALBUM, safeAlbum)
                    .putString(MediaMetadataCompat.METADATA_KEY_DISPLAY_TITLE, safeTitle)
                    .putString(MediaMetadataCompat.METADATA_KEY_DISPLAY_SUBTITLE, displaySubtitle)
                    .putLong(MediaMetadataCompat.METADATA_KEY_DURATION, currentDurationMs);
                if (cachedArtworkBitmap != null && !cachedArtworkBitmap.isRecycled()) {
                    metaBuilder.putBitmap(MediaMetadataCompat.METADATA_KEY_ALBUM_ART, cachedArtworkBitmap);
                    metaBuilder.putBitmap(MediaMetadataCompat.METADATA_KEY_DISPLAY_ICON, cachedArtworkBitmap);
                }
                mediaSession.setMetadata(metaBuilder.build());
            }
            boolean showPauseIcon = (isPlaying || isTransitioning) && !userExplicitlyPaused;
            boolean hasActivePlayback = isPlaying && !userExplicitlyPaused && !waitingForNetwork;
            boolean activelyBuffering =
                waitingForNetwork || (!hasActivePlayback && (isLoading || isTransitioning));
            int state = activelyBuffering
                ? PlaybackStateCompat.STATE_BUFFERING
                : hasActivePlayback
                ? PlaybackStateCompat.STATE_PLAYING
                : PlaybackStateCompat.STATE_PAUSED;
            long actions = PlaybackStateCompat.ACTION_PLAY
                | PlaybackStateCompat.ACTION_PAUSE
                | PlaybackStateCompat.ACTION_PLAY_PAUSE
                | PlaybackStateCompat.ACTION_SKIP_TO_NEXT
                | PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS
                | PlaybackStateCompat.ACTION_SEEK_TO
                | PlaybackStateCompat.ACTION_STOP;
            float rate = (state == PlaybackStateCompat.STATE_PLAYING) ? currentSpeed : 0f;
            PlaybackStateCompat playbackState = new PlaybackStateCompat.Builder()
                .setActions(actions)
                .setState(state, estimatedPositionMs(), rate, SystemClock.elapsedRealtime())
                .build();
            mediaSession.setPlaybackState(playbackState);
            mediaSession.setActive(foregroundStarted || isPlaying || playbackWanted || waitingForNetwork || takeoverActive || isTransitioning);
        } catch (Throwable ignored) {}
    }

    @Nullable
    private Notification buildNotification() {
        createNotificationChannel();
        int smallIcon = resolveSafeSmallIcon();
        try {
            Intent openIntent = new Intent(this, MainActivity.class);
            openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            PendingIntent contentIntent = PendingIntent.getActivity(
                this,
                104,
                openIntent,
                immutablePendingFlags()
            );

            boolean showPauseIcon = (isPlaying || isTransitioning) && !userExplicitlyPaused;
            PendingIntent prevIntent = servicePendingIntent(ACTION_PREV, 101, "notification");
            PendingIntent toggleIntent = servicePendingIntent(showPauseIcon ? ACTION_PAUSE : ACTION_PLAY, 102, "notification");
            PendingIntent nextIntent = servicePendingIntent(ACTION_NEXT, 103, "notification");
            PendingIntent stopIntent = servicePendingIntent(ACTION_STOP, 105, "notification");

            boolean hasNativeIsland = DeviceIslandDetector.hasNativeSystemIsland(this);
            boolean showLyricsNow = shouldShowLyricsInUi();
            String safeTitle = currentTitle != null && !currentTitle.isEmpty() ? currentTitle : "Soundway";
            String safeArtist = currentArtist != null && !currentArtist.isEmpty() ? currentArtist : "Pemutar Musik";
            String safeAlbum = currentAlbum != null && !currentAlbum.isEmpty() ? currentAlbum : "Soundway";
            String subtitleText = waitingForNetwork
                ? "Menunggu koneksi jaringan..."
                : (isLoading || isTransitioning)
                ? "Menyiapkan audio..."
                : (showLyricsNow && currentLyricLine != null && !currentLyricLine.isEmpty() ? currentLyricLine : safeArtist);
            String subHeader = hasNativeIsland && showLyricsNow && currentLyricLine != null && !currentLyricLine.isEmpty()
                ? safeArtist
                : safeAlbum;

            Bitmap largeIcon = (cachedArtworkBitmap != null && !cachedArtworkBitmap.isRecycled())
                ? cachedArtworkBitmap
                : ((defaultLauncherBitmap != null && !defaultLauncherBitmap.isRecycled()) ? defaultLauncherBitmap : null);

            NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(smallIcon)
                .setContentTitle(safeTitle)
                .setContentText(subtitleText)
                .setSubText(subHeader)
                .setLargeIcon(largeIcon)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .setCategory(NotificationCompat.CATEGORY_TRANSPORT)
                .setOnlyAlertOnce(true)
                .setOngoing(showPauseIcon || waitingForNetwork)
                .setShowWhen(false);
            if (contentIntent != null) {
                builder.setContentIntent(contentIntent);
            }
            if (stopIntent != null) {
                builder.setDeleteIntent(stopIntent);
            }
            if (prevIntent != null) {
                builder.addAction(
                    android.R.drawable.ic_media_previous,
                    "Sebelumnya",
                    prevIntent
                );
            }
            if (toggleIntent != null) {
                builder.addAction(
                    showPauseIcon ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play,
                    showPauseIcon ? "Jeda" : "Putar",
                    toggleIntent
                );
            }
            if (nextIntent != null) {
                builder.addAction(
                    android.R.drawable.ic_media_next,
                    "Berikutnya",
                    nextIntent
                );
            }

            try {
                androidx.media.app.NotificationCompat.MediaStyle style =
                    new androidx.media.app.NotificationCompat.MediaStyle()
                        .setShowActionsInCompactView(0, 1, 2)
                        .setShowCancelButton(true)
                        .setCancelButtonIntent(stopIntent);
                if (mediaSession != null) {
                    style.setMediaSession(mediaSession.getSessionToken());
                }
                builder.setStyle(style);
            } catch (Throwable ignored) {}

            return builder.build();
        } catch (Throwable ignored) {
            try {
                return new NotificationCompat.Builder(this, CHANNEL_ID)
                    .setSmallIcon(smallIcon)
                    .setContentTitle(currentTitle != null && !currentTitle.isEmpty() ? currentTitle : "Soundway")
                    .setContentText(currentArtist != null && !currentArtist.isEmpty() ? currentArtist : "Pemutar Musik")
                    .setOngoing(isPlaying || isTransitioning)
                    .build();
            } catch (Throwable ignored2) {
                return null;
            }
        }
    }

    private void startGameWatchdogIfNeeded() {
        if (gameWatchdogRunning) return;
        gameWatchdogRunning = true;
        mainHandler.postDelayed(gameWatchdogRunnable, GAME_WATCHDOG_INTERVAL_MS);
    }

    private void stopGameWatchdog() {
        gameWatchdogRunning = false;
        mainHandler.removeCallbacks(gameWatchdogRunnable);
    }

    private boolean canDrawOverlayPermission() {
        try {
            return Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(this);
        } catch (Throwable ignored) {
            return false;
        }
    }

    private boolean hasUsageStatsPermission() {
        try {
            AppOpsManager appOps = (AppOpsManager) getSystemService(Context.APP_OPS_SERVICE);
            if (appOps == null) return false;
            int mode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                ? appOps.unsafeCheckOpNoThrow(
                    AppOpsManager.OPSTR_GET_USAGE_STATS,
                    android.os.Process.myUid(),
                    getPackageName()
                )
                : checkLegacyUsageOp(appOps);
            return mode == AppOpsManager.MODE_ALLOWED;
        } catch (RuntimeException ignored) {
            return false;
        }
    }

    @SuppressWarnings("deprecation")
    private int checkLegacyUsageOp(AppOpsManager appOps) {
        return appOps.checkOpNoThrow(
            AppOpsManager.OPSTR_GET_USAGE_STATS,
            android.os.Process.myUid(),
            getPackageName()
        );
    }

    @Nullable
    private String resolveForegroundPackageName() {
        long now = SystemClock.elapsedRealtime();
        if (now - lastForegroundPkgPollMs < 850L && !cachedForegroundPkg.isEmpty()) {
            return cachedForegroundPkg;
        }
        lastForegroundPkgPollMs = now;
        if (!hasUsageStatsPermission()) {
            return cachedForegroundPkg;
        }
        try {
            UsageStatsManager usm =
                (UsageStatsManager) getSystemService(Context.USAGE_STATS_SERVICE);
            if (usm == null) return cachedForegroundPkg;
            long wallNow = System.currentTimeMillis();
            UsageEvents events = usm.queryEvents(wallNow - 120_000L, wallNow);
            UsageEvents.Event event = new UsageEvents.Event();
            String latestPkg = null;
            long latestTs = 0L;
            while (events != null && events.hasNextEvent()) {
                events.getNextEvent(event);
                int type = event.getEventType();
                boolean isForegroundEvent =
                    type == UsageEvents.Event.MOVE_TO_FOREGROUND
                        || (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                            && type == UsageEvents.Event.ACTIVITY_RESUMED);
                if (isForegroundEvent && event.getTimeStamp() >= latestTs) {
                    latestTs = event.getTimeStamp();
                    latestPkg = event.getPackageName();
                }
            }
            if (latestPkg != null && !latestPkg.isEmpty()) {
                cachedForegroundPkg = latestPkg;
                return cachedForegroundPkg;
            }
            List<UsageStats> stats =
                usm.queryUsageStats(UsageStatsManager.INTERVAL_BEST, wallNow - 60_000L, wallNow);
            if (stats != null) {
                long bestLastUsed = 0L;
                String bestPkg = null;
                for (UsageStats st : stats) {
                    if (st != null && st.getLastTimeUsed() > bestLastUsed) {
                        bestLastUsed = st.getLastTimeUsed();
                        bestPkg = st.getPackageName();
                    }
                }
                if (bestPkg != null && !bestPkg.isEmpty()) {
                    cachedForegroundPkg = bestPkg;
                }
            }
        } catch (RuntimeException ignored) {}
        return cachedForegroundPkg;
    }

    private boolean isKnownOrCategorizedGamePackage(@Nullable String pkg) {
        if (pkg == null || pkg.isEmpty() || pkg.equals(getPackageName())) {
            return false;
        }
        Boolean cached = packageIsGameCache.get(pkg);
        if (cached != null) {
            return cached;
        }
        boolean isGame = false;
        String lower = pkg.toLowerCase();
        if (
            lower.startsWith("com.mobile.legends")
                || lower.startsWith("com.tencent.ig")
                || lower.startsWith("com.dts.freefire")
                || lower.startsWith("com.mihoyo.")
                || lower.startsWith("com.hoyoverse.")
                || lower.startsWith("com.roblox.client")
                || lower.startsWith("com.supercell.")
                || lower.startsWith("com.pubg.")
                || lower.startsWith("com.activision.callofduty")
                || lower.startsWith("com.mojang.minecraft")
                || lower.startsWith("com.levelinfinite.")
                || lower.startsWith("com.riotgames.")
                || lower.startsWith("com.garena.")
                || lower.startsWith("com.ea.gp.")
                || lower.startsWith("com.netease.")
        ) {
            isGame = true;
        } else {
            try {
                ApplicationInfo ai = getPackageManager().getApplicationInfo(pkg, 0);
                if (ai != null) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                        && ai.category == ApplicationInfo.CATEGORY_GAME) {
                        isGame = true;
                    } else if ((ai.flags & ApplicationInfo.FLAG_IS_GAME) != 0) {
                        isGame = true;
                    }
                }
            } catch (Exception ignored) {}
        }
        packageIsGameCache.put(pkg, isGame);
        return isGame;
    }

    @SuppressWarnings("deprecation")
    private boolean shouldHideOverlayForGameOrFullscreen() {
        try {
            if (getResources().getConfiguration().orientation == Configuration.ORIENTATION_LANDSCAPE) {
                return true;
            }
        } catch (Exception ignored) {}

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && windowManager != null) {
            try {
                WindowMetrics metrics = windowManager.getCurrentWindowMetrics();
                if (metrics != null
                    && metrics.getWindowInsets() != null
                    && !metrics.getWindowInsets().isVisible(WindowInsets.Type.statusBars())) {
                    return true;
                }
            } catch (Exception ignored) {}
        }

        try {
            String fgPkg = resolveForegroundPackageName();
            return isKnownOrCategorizedGamePackage(fgPkg);
        } catch (RuntimeException ignored) {
            return false;
        }
    }

    private void updateOutsideAppOverlay() {
        Runnable applyOverlay = () -> {
            try {
                SharedPreferences prefs = getSharedPreferences(
                    SoundwayBootReceiver.PREFS_NAME,
                    Context.MODE_PRIVATE
                );
                String capsuleMode = prefs.getString(SoundwayBootReceiver.KEY_CAPSULE_MODE, "auto");
                boolean hiddenByMode = "notification_only".equals(capsuleMode);
                SharedPreferences uiPrefs = getSharedPreferences(PREFS_SOUNDWAY_UI, Context.MODE_PRIVATE);
                boolean userExplicitlySet = uiPrefs.getBoolean(KEY_DI_USER_EXPLICITLY_SET, false);
                boolean userEnabled = uiPrefs.getBoolean(KEY_DI_USER_ENABLED, false);
                boolean hasNativeIsland = detectNativeSystemIsland(this).hasNativeIsland;
                boolean disabledByIslandPref = userExplicitlySet ? !userEnabled : hasNativeIsland;
                boolean overlayPermissionOk = canDrawOverlayPermission();
                boolean shouldShowOverlay =
                    !appInForeground
                        && !isScreenOff
                        && isPlaying
                        && !hiddenByMode
                        && !disabledByIslandPref
                        && overlayPermissionOk
                        && !"Soundway".equals(currentTitle);

                if (!shouldShowOverlay) {
                    overlayHiddenForGame = false;
                    stopGameWatchdog();
                    cancelAutoCollapseTimer();
                    autoCollapseHandler.removeCallbacksAndMessages(null);
                    if (islandAnim != null) {
                        try {
                            islandAnim.cancel();
                        } catch (Throwable ignored) {}
                        islandAnim = null;
                    }
                    if (overlayEqView != null) {
                        overlayEqView.setPlaying(false);
                    }
                    if (expandedEqView != null) {
                        expandedEqView.setPlaying(false);
                    }
                    if (islandRootContainer != null) {
                        islandRootContainer.setVisibility(View.GONE);
                    }
                    removeOutsideAppOverlay();
                    return;
                }
                if (windowManager == null) return;

                if (isPlaying) {
                    startGameWatchdogIfNeeded();
                } else {
                    stopGameWatchdog();
                }

                if (shouldHideOverlayForGameOrFullscreen()) {
                    if (!overlayHiddenForGame) {
                        overlayHiddenForGame = true;
                        autoCollapseHandler.removeCallbacks(autoCollapseRunnable);
                        if (overlayEqView != null) {
                            overlayEqView.setPlaying(false);
                        }
                        if (expandedEqView != null) {
                            expandedEqView.setPlaying(false);
                        }
                        if (islandRootContainer != null) {
                            islandRootContainer.setVisibility(View.GONE);
                        }
                        if (isIslandExpanded || expandedAttached) {
                            isIslandExpanded = false;
                            expandedAttached = false;
                            if (expandedCardView != null) {
                                expandedCardView.setVisibility(View.GONE);
                                expandedCardView.setAlpha(0f);
                            }
                            if (overlayPillView != null) {
                                overlayPillView.setVisibility(View.VISIBLE);
                                overlayPillView.setAlpha(1f);
                            }
                        }
                    }
                    return;
                }

                if (overlayHiddenForGame) {
                    overlayHiddenForGame = false;
                    if (islandRootContainer != null) {
                        islandRootContainer.setVisibility(View.VISIBLE);
                    }
                }

                if (!overlayAttached) {
                    attachOutsideAppOverlay();
                }
                if (isIslandExpanded || expandedAttached) {
                    syncExpandedCardViews();
                } else {
                    syncCompactPillViews();
                }
            } catch (Throwable ignored) {}
        };

        if (Looper.myLooper() == Looper.getMainLooper()) {
            applyOverlay.run();
        } else {
            mainHandler.post(applyOverlay);
        }
    }

    private long resolveEffectiveDurationMs() {
        long expectedDurationMs = currentDurationMs;
        if (expectedDurationMs > 0L) {
            return expectedDurationMs;
        }
        synchronized (playerLock) {
            MediaPlayer mp = nativePlayer;
            if (mp != null && nativePlayerPrepared && !isTransitioning && resettingDepth.get() == 0L) {
                try {
                    int mpDur = mp.getDuration();
                    if (mpDur > 0) {
                        return (long) mpDur;
                    }
                } catch (Throwable ignored) {}
            }
        }
        TrackPayload track = activeTrack;
        if (track != null && track.durationMs > 0L) {
            return track.durationMs;
        }
        return 0L;
    }

    private float resolveDynamicIslandProgress() {
        long effectiveDurationMs = resolveEffectiveDurationMs();
        if (effectiveDurationMs <= 0L) {
            return 0.0f;
        }
        long posMs = Math.max(0L, lastKnownPositionMs);
        return Math.max(0.0f, Math.min(1.0f, (float) posMs / (float) effectiveDurationMs));
    }

    private void updateDynamicIslandProgressViews() {
        long effectiveDurationMs = resolveEffectiveDurationMs();
        if (effectiveDurationMs <= 0L) {
            return;
        }
        if (!isPlaying || isScreenOff || overlayHiddenForGame || !overlayAttached) {
            return;
        }
        final float progress = Math.max(
            0.0f,
            Math.min(1.0f, (float) Math.max(0L, lastKnownPositionMs) / (float) effectiveDurationMs)
        );
        Runnable applyProgress = () -> {
            try {
                if (overlayProgressRing != null) {
                    overlayProgressRing.setProgress(progress);
                }
                if (expandedProgressView != null) {
                    expandedProgressView.setProgress(progress);
                }
            } catch (Throwable ignored) {}
        };
        if (Looper.myLooper() == Looper.getMainLooper()) {
            applyProgress.run();
        } else {
            mainHandler.post(applyProgress);
        }
    }

    private void syncCompactPillViews() {
        try {
            if (overlayLineView != null) {
                String titleText = currentTitle != null && !currentTitle.isEmpty() ? currentTitle : "Soundway";
                CharSequence existing = overlayLineView.getText();
                if (existing == null || !titleText.equals(existing.toString())) {
                    overlayLineView.setText(titleText);
                    overlayLineView.setSelected(true);
                }
            }
            boolean eqPlaying = isPlaying && !isScreenOff && !overlayHiddenForGame && !userExplicitlyPaused;
            if (overlayEqView != null) {
                overlayEqView.setPlaying(eqPlaying);
            }
            if (overlayProgressRing != null) {
                overlayProgressRing.setProgress(resolveDynamicIslandProgress());
            }
            if (overlayArtView != null && cachedArtworkBitmap != null && !cachedArtworkBitmap.isRecycled()) {
                overlayArtView.setImageBitmap(cachedArtworkBitmap);
            }
        } catch (Throwable ignored) {}
    }

    private void syncExpandedCardViews() {
        try {
            if (expandedArtView != null && cachedArtworkBitmap != null && !cachedArtworkBitmap.isRecycled()) {
                expandedArtView.setImageBitmap(cachedArtworkBitmap);
            }
        if (expandedTitleView != null) {
            CharSequence ex = expandedTitleView.getText();
            if (ex == null || !currentTitle.equals(ex.toString())) {
                expandedTitleView.setText(currentTitle);
                expandedTitleView.setSelected(true);
            }
        }
        if (expandedArtistView != null) {
            CharSequence ex = expandedArtistView.getText();
            if (ex == null || !currentArtist.equals(ex.toString())) {
                expandedArtistView.setText(currentArtist);
            }
        }
        boolean eqPlaying = isPlaying && !isScreenOff && !overlayHiddenForGame && !userExplicitlyPaused;
        if (expandedEqView != null) {
            expandedEqView.setPlaying(eqPlaying);
        }
        if (expandedProgressView != null) {
            expandedProgressView.setProgress(resolveDynamicIslandProgress());
        }
        if (expandedDeviceView != null) {
            String devLabel = currentDeviceLabel != null && !currentDeviceLabel.isEmpty()
                ? currentDeviceLabel
                : "Speaker Perangkat";
            CharSequence ex = expandedDeviceView.getText();
            if (ex == null || !devLabel.equals(ex.toString())) {
                expandedDeviceView.setText(devLabel);
            }
        }
        if (expandedPlayBtn != null) {
            boolean showPauseIcon = (isPlaying || isTransitioning) && !userExplicitlyPaused;
            int iconColor = Color.parseColor("#121215");
            expandedPlayBtn.setImageDrawable(
                showPauseIcon
                    ? createPauseDrawable(iconColor, dp(16))
                    : createPlayDrawable(iconColor, dp(16))
            );
            expandedPlayBtn.setContentDescription(showPauseIcon ? "Jeda" : "Putar");
            expandedPlayBtn.invalidate();
        }
        if (expandedCurrentLyricView != null && expandedNextLyricView != null) {
            boolean showLyricsNow = shouldShowLyricsInUi();
            boolean hasCurrent = showLyricsNow && currentLyricLine != null && !currentLyricLine.isEmpty();
            boolean hasNext = showLyricsNow && nextLyricLine != null && !nextLyricLine.isEmpty();
            if (isLoading) {
                expandedCurrentLyricView.setText("Menyiapkan audio...");
                expandedCurrentLyricView.setTextColor(Color.parseColor("#A0A0A8"));
                expandedCurrentLyricView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f);
                expandedCurrentLyricView.setTypeface(Typeface.DEFAULT);
                expandedNextLyricView.setText(currentArtist);
                expandedNextLyricView.setTextColor(Color.parseColor("#71717A"));
                expandedNextLyricView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f);
            } else if (!showLyricsNow) {
                expandedCurrentLyricView.setText(currentArtist);
                expandedCurrentLyricView.setTextColor(Color.parseColor("#A0A0A8"));
                expandedCurrentLyricView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f);
                expandedCurrentLyricView.setTypeface(Typeface.DEFAULT);
                expandedNextLyricView.setText("Ketuk Putar untuk melanjutkan");
                expandedNextLyricView.setTextColor(Color.parseColor("#71717A"));
                expandedNextLyricView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f);
            } else if (!hasCurrent && !hasNext) {
                expandedCurrentLyricView.setText("Lirik tersinkron belum tersedia");
                expandedCurrentLyricView.setTextColor(Color.parseColor("#A0A0A8"));
                expandedCurrentLyricView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f);
                expandedCurrentLyricView.setTypeface(Typeface.DEFAULT);
                expandedNextLyricView.setText("Ketuk di luar kartu untuk memperkecil");
                expandedNextLyricView.setTextColor(Color.parseColor("#71717A"));
                expandedNextLyricView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f);
            } else if (!hasCurrent) {
                expandedCurrentLyricView.setText("♪");
                expandedCurrentLyricView.setTextColor(Color.parseColor("#A0A0A8"));
                expandedCurrentLyricView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f);
                expandedCurrentLyricView.setTypeface(Typeface.DEFAULT_BOLD);
                expandedNextLyricView.setText(nextLyricLine);
                expandedNextLyricView.setTextColor(Color.parseColor("#8E8E98"));
                expandedNextLyricView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f);
            } else {
                expandedCurrentLyricView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f);
                expandedCurrentLyricView.setTypeface(Typeface.DEFAULT_BOLD);
                String activeWord = currentLyricWord != null ? currentLyricWord.trim() : "";
                if (!activeWord.isEmpty()) {
                    String lowerLine = currentLyricLine.toLowerCase(Locale.ROOT);
                    String lowerWord = activeWord.toLowerCase(Locale.ROOT);
                    int matchIdx = lowerLine.indexOf(lowerWord);
                    if (matchIdx >= 0) {
                        int highlightEnd = Math.min(currentLyricLine.length(), matchIdx + activeWord.length());
                        SpannableString spannable = new SpannableString(currentLyricLine);
                        spannable.setSpan(
                            new ForegroundColorSpan(Color.parseColor("#FFFFFF")),
                            0,
                            highlightEnd,
                            Spanned.SPAN_EXCLUSIVE_EXCLUSIVE
                        );
                        if (highlightEnd < currentLyricLine.length()) {
                            spannable.setSpan(
                                new ForegroundColorSpan(Color.parseColor("#8E8E98")),
                                highlightEnd,
                                currentLyricLine.length(),
                                Spanned.SPAN_EXCLUSIVE_EXCLUSIVE
                            );
                        }
                        expandedCurrentLyricView.setText(spannable);
                    } else {
                        expandedCurrentLyricView.setTextColor(Color.parseColor("#FFFFFF"));
                        expandedCurrentLyricView.setText(currentLyricLine);
                    }
                } else {
                    expandedCurrentLyricView.setTextColor(Color.parseColor("#FFFFFF"));
                    expandedCurrentLyricView.setText(currentLyricLine);
                }
                expandedNextLyricView.setText(hasNext ? nextLyricLine : "♪");
                expandedNextLyricView.setTextColor(Color.parseColor("#8E8E98"));
                expandedNextLyricView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f);
            }
        }
        } catch (Throwable ignored) {}
    }

    private Interpolator createIslandSpringInterpolator() {
        return new FastOutSlowInInterpolator();
    }

    private void cancelAutoCollapseTimer() {
        autoCollapseHandler.removeCallbacks(autoCollapseRunnable);
    }

    private void resetAutoCollapseTimer() {
        autoCollapseHandler.removeCallbacks(autoCollapseRunnable);
        if (isIslandExpanded && !isCollapsingIsland) {
            autoCollapseHandler.postDelayed(autoCollapseRunnable, ISLAND_AUTO_COLLAPSE_IDLE_MS);
        }
    }

    private int resolveExpandedCardWidthPx() {
        int screenWidth = getResources().getDisplayMetrics().widthPixels;
        return Math.max(dp(280), screenWidth - dp(28));
    }

    private void attachOutsideAppOverlay() {
        if (overlayAttached || windowManager == null || !canDrawOverlayPermission()) return;
        try {
            FrameLayout root = new FrameLayout(this);
            root.setLayerType(View.LAYER_TYPE_NONE, null);
            root.setClipChildren(false);
            root.setClipToPadding(false);

            final int pillWidthPx = resolveOverlayWidthPx();
            final int pillHeightPx = resolveOverlayHeightPx();
            final int cardWidthPx = resolveExpandedCardWidthPx();

            LinearLayout pill = new LinearLayout(this);
            pill.setOrientation(LinearLayout.HORIZONTAL);
            pill.setGravity(Gravity.CENTER_VERTICAL);
            pill.setPadding(dp(8), 0, dp(8), 0);
            pill.setLayerType(View.LAYER_TYPE_NONE, null);
            FrameLayout.LayoutParams pillFrameLp = new FrameLayout.LayoutParams(
                pillWidthPx,
                pillHeightPx,
                Gravity.TOP | Gravity.CENTER_HORIZONTAL
            );
            pill.setLayoutParams(pillFrameLp);

            GradientDrawable bg = new GradientDrawable();
            bg.setColor(Color.parseColor("#000000"));
            bg.setCornerRadius(dp(17));
            bg.setStroke(dp(1), Color.parseColor("#26262E"));
            pill.setBackground(bg);

            FrameLayout artHolder = new FrameLayout(this);
            LinearLayout.LayoutParams artHolderLp = new LinearLayout.LayoutParams(dp(26), dp(26));
            artHolder.setLayoutParams(artHolderLp);

            IslandRingProgressView compactRing = new IslandRingProgressView(this);
            compactRing.setLayoutParams(new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            ));

            ImageView art = new ImageView(this);
            FrameLayout.LayoutParams artLp = new FrameLayout.LayoutParams(dp(20), dp(20), Gravity.CENTER);
            art.setLayoutParams(artLp);
            art.setScaleType(ImageView.ScaleType.CENTER_CROP);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                art.setClipToOutline(true);
                art.setOutlineProvider(new ViewOutlineProvider() {
                    @Override
                    public void getOutline(View view, Outline outline) {
                        try {
                            if (view == null || outline == null) return;
                            outline.setOval(0, 0, view.getWidth(), view.getHeight());
                        } catch (Throwable ignored) {}
                    }
                });
            }
            if (cachedArtworkBitmap != null && !cachedArtworkBitmap.isRecycled()) {
                art.setImageBitmap(cachedArtworkBitmap);
            }

            artHolder.addView(art);
            artHolder.addView(compactRing);

            TextView lineTv = new TextView(this);
            LinearLayout.LayoutParams lineLp = new LinearLayout.LayoutParams(
                0,
                LinearLayout.LayoutParams.WRAP_CONTENT,
                1f
            );
            lineLp.setMarginStart(dp(6));
            lineLp.setMarginEnd(dp(8));
            lineTv.setLayoutParams(lineLp);
            lineTv.setTextColor(Color.parseColor("#F4F4F5"));
            lineTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f);
            lineTv.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
            lineTv.setSingleLine(true);
            lineTv.setEllipsize(TextUtils.TruncateAt.MARQUEE);
            lineTv.setMarqueeRepeatLimit(-1);
            lineTv.setHorizontallyScrolling(true);
            lineTv.setSelected(true);

            BarEqualizerView miniEq = new BarEqualizerView(this, 3);
            LinearLayout.LayoutParams eqLp = new LinearLayout.LayoutParams(dp(18), dp(14));
            miniEq.setLayoutParams(eqLp);

            pill.addView(artHolder);
            pill.addView(lineTv);
            pill.addView(miniEq);
            pill.setOnClickListener(v -> expandOutsideAppOverlay());

            LinearLayout card = new LinearLayout(this);
            card.setOrientation(LinearLayout.VERTICAL);
            card.setPadding(dp(14), dp(14), dp(14), dp(14));
            card.setLayerType(View.LAYER_TYPE_NONE, null);
            card.setClickable(true);
            card.setVisibility(View.GONE);
            card.setAlpha(0f);
            FrameLayout.LayoutParams cardFrameLp = new FrameLayout.LayoutParams(
                cardWidthPx,
                FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.TOP | Gravity.CENTER_HORIZONTAL
            );
            card.setLayoutParams(cardFrameLp);

            GradientDrawable cardBg = new GradientDrawable();
            cardBg.setColor(Color.parseColor("#000000"));
            cardBg.setCornerRadius(dp(28));
            cardBg.setStroke(dp(1), Color.parseColor("#26262E"));
            card.setBackground(cardBg);

            LinearLayout headerRow = new LinearLayout(this);
            headerRow.setOrientation(LinearLayout.HORIZONTAL);
            headerRow.setGravity(Gravity.CENTER_VERTICAL);
            headerRow.setClickable(true);
            headerRow.setOnClickListener(v -> openMainActivityFromIsland());
            headerRow.setLayoutParams(new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ));

            ImageView expArt = new ImageView(this);
            LinearLayout.LayoutParams expArtLp = new LinearLayout.LayoutParams(dp(44), dp(44));
            expArt.setLayoutParams(expArtLp);
            expArt.setScaleType(ImageView.ScaleType.CENTER_CROP);
            expArt.setClickable(true);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                expArt.setClipToOutline(true);
                expArt.setOutlineProvider(new ViewOutlineProvider() {
                    @Override
                    public void getOutline(View view, Outline outline) {
                        try {
                            if (view == null || outline == null) return;
                            outline.setRoundRect(0, 0, view.getWidth(), view.getHeight(), dp(12));
                        } catch (Throwable ignored) {}
                    }
                });
            }
            if (cachedArtworkBitmap != null && !cachedArtworkBitmap.isRecycled()) {
                expArt.setImageBitmap(cachedArtworkBitmap);
            }
            expArt.setOnClickListener(v -> openMainActivityFromIsland());

            LinearLayout metaCol = new LinearLayout(this);
            metaCol.setOrientation(LinearLayout.VERTICAL);
            LinearLayout.LayoutParams metaLp = new LinearLayout.LayoutParams(
                0,
                LinearLayout.LayoutParams.WRAP_CONTENT,
                1f
            );
            metaLp.setMarginStart(dp(12));
            metaLp.setMarginEnd(dp(10));
            metaCol.setLayoutParams(metaLp);
            metaCol.setClickable(true);
            metaCol.setOnClickListener(v -> openMainActivityFromIsland());

            TextView titleTv = new TextView(this);
            titleTv.setTextColor(Color.parseColor("#F4F4F5"));
            titleTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f);
            titleTv.setTypeface(Typeface.DEFAULT_BOLD);
            titleTv.setSingleLine(true);
            titleTv.setEllipsize(TextUtils.TruncateAt.MARQUEE);
            titleTv.setMarqueeRepeatLimit(-1);
            titleTv.setHorizontallyScrolling(true);
            titleTv.setSelected(true);

            TextView artistTv = new TextView(this);
            LinearLayout.LayoutParams artistLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            );
            artistLp.topMargin = dp(2);
            artistTv.setLayoutParams(artistLp);
            artistTv.setTextColor(Color.parseColor("#A1A1AA"));
            artistTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f);
            artistTv.setSingleLine(true);
            artistTv.setEllipsize(TextUtils.TruncateAt.END);

            metaCol.addView(titleTv);
            metaCol.addView(artistTv);

            BarEqualizerView eqView = new BarEqualizerView(this, 5);
            LinearLayout.LayoutParams expEqLp = new LinearLayout.LayoutParams(dp(24), dp(18));
            eqView.setLayoutParams(expEqLp);

            headerRow.addView(expArt);
            headerRow.addView(metaCol);
            headerRow.addView(eqView);

            IslandLinearProgressView expProgress = new IslandLinearProgressView(this);
            LinearLayout.LayoutParams expProgressLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                dp(3)
            );
            expProgressLp.topMargin = dp(10);
            expProgress.setLayoutParams(expProgressLp);

            LinearLayout controlPill = new LinearLayout(this);
            controlPill.setOrientation(LinearLayout.HORIZONTAL);
            controlPill.setGravity(Gravity.CENTER_VERTICAL);
            controlPill.setPadding(dp(12), dp(10), dp(10), dp(10));
            LinearLayout.LayoutParams controlLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            );
            controlLp.topMargin = dp(10);
            controlPill.setLayoutParams(controlLp);

            GradientDrawable controlBg = new GradientDrawable();
            controlBg.setColor(Color.parseColor("#121216"));
            controlBg.setCornerRadius(dp(20));
            controlBg.setStroke(dp(1), Color.parseColor("#26262E"));
            controlPill.setBackground(controlBg);

            ImageView hpIcon = new ImageView(this);
            hpIcon.setLayoutParams(new LinearLayout.LayoutParams(dp(16), dp(16)));
            hpIcon.setImageDrawable(createHeadphoneDrawable(Color.parseColor("#E4E4EA"), dp(16)));

            TextView deviceTv = new TextView(this);
            LinearLayout.LayoutParams devLp = new LinearLayout.LayoutParams(
                0,
                LinearLayout.LayoutParams.WRAP_CONTENT,
                1f
            );
            devLp.setMarginStart(dp(8));
            devLp.setMarginEnd(dp(8));
            deviceTv.setLayoutParams(devLp);
            deviceTv.setTextColor(Color.parseColor("#F4F4F5"));
            deviceTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f);
            deviceTv.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD));
            deviceTv.setSingleLine(true);
            deviceTv.setEllipsize(TextUtils.TruncateAt.END);

            ImageButton playBtn = new ImageButton(this);
            LinearLayout.LayoutParams playBtnLp = new LinearLayout.LayoutParams(dp(42), dp(42));
            playBtn.setLayoutParams(playBtnLp);
            GradientDrawable whiteCircle = new GradientDrawable();
            whiteCircle.setShape(GradientDrawable.OVAL);
            whiteCircle.setColor(Color.parseColor("#F4F4F5"));
            playBtn.setBackground(whiteCircle);
            playBtn.setPadding(0, 0, 0, 0);
            playBtn.setScaleType(ImageView.ScaleType.CENTER_INSIDE);
            playBtn.setClickable(true);
            playBtn.setFocusable(true);
            playBtn.setOnClickListener(v -> {
                resetAutoCollapseTimer();
                togglePlayPause();
            });

            ImageButton nextBtn = new ImageButton(this);
            LinearLayout.LayoutParams nextLp = new LinearLayout.LayoutParams(dp(38), dp(38));
            nextLp.setMarginStart(dp(8));
            nextBtn.setLayoutParams(nextLp);
            GradientDrawable darkCircle = new GradientDrawable();
            darkCircle.setShape(GradientDrawable.OVAL);
            darkCircle.setColor(Color.parseColor("#1A1A22"));
            darkCircle.setStroke(dp(1), Color.parseColor("#26262E"));
            nextBtn.setBackground(darkCircle);
            nextBtn.setPadding(0, 0, 0, 0);
            nextBtn.setScaleType(ImageView.ScaleType.CENTER_INSIDE);
            nextBtn.setImageDrawable(createNextDrawable(Color.parseColor("#F4F4F5"), dp(14)));
            nextBtn.setContentDescription("Lagu berikutnya");
            nextBtn.setClickable(true);
            nextBtn.setFocusable(true);
            nextBtn.setOnClickListener(v -> {
                resetAutoCollapseTimer();
                skipNext("dynamic_island");
            });

            controlPill.addView(hpIcon);
            controlPill.addView(deviceTv);
            controlPill.addView(playBtn);
            controlPill.addView(nextBtn);

            LinearLayout lyricsBox = new LinearLayout(this);
            lyricsBox.setOrientation(LinearLayout.VERTICAL);
            lyricsBox.setPadding(dp(14), dp(12), dp(14), dp(12));
            LinearLayout.LayoutParams lyricsBoxLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            );
            lyricsBoxLp.topMargin = dp(10);
            lyricsBox.setLayoutParams(lyricsBoxLp);

            GradientDrawable lyricsBg = new GradientDrawable();
            lyricsBg.setColor(Color.parseColor("#0B0B0F"));
            lyricsBg.setCornerRadius(dp(20));
            lyricsBg.setStroke(dp(1), Color.parseColor("#26262E"));
            lyricsBox.setBackground(lyricsBg);

            TextView curLyricTv = new TextView(this);
            curLyricTv.setTextColor(Color.parseColor("#F4F4F5"));
            curLyricTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f);
            curLyricTv.setTypeface(Typeface.DEFAULT_BOLD);
            curLyricTv.setMaxLines(2);
            curLyricTv.setEllipsize(TextUtils.TruncateAt.END);

            TextView nextLyricTv = new TextView(this);
            LinearLayout.LayoutParams nextLyricLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            );
            nextLyricLp.topMargin = dp(4);
            nextLyricTv.setLayoutParams(nextLyricLp);
            nextLyricTv.setTextColor(Color.parseColor("#A1A1AA"));
            nextLyricTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f);
            nextLyricTv.setMaxLines(2);
            nextLyricTv.setEllipsize(TextUtils.TruncateAt.END);

            lyricsBox.addView(curLyricTv);
            lyricsBox.addView(nextLyricTv);

            card.addView(headerRow);
            card.addView(expProgress);
            card.addView(controlPill);
            card.addView(lyricsBox);

            root.addView(card);
            root.addView(pill);

            root.setOnTouchListener((v, ev) -> {
                if (isIslandExpanded && ev != null && ev.getActionMasked() == MotionEvent.ACTION_OUTSIDE) {
                    collapseOutsideAppOverlay();
                    return true;
                }
                return false;
            });

            int windowType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                : WindowManager.LayoutParams.TYPE_PHONE;

            WindowManager.LayoutParams lp = new WindowManager.LayoutParams(
                pillWidthPx,
                pillHeightPx,
                windowType,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                    | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN
                    | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
                PixelFormat.TRANSLUCENT
            );
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                lp.layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            }
            lp.gravity = Gravity.TOP | Gravity.CENTER_HORIZONTAL;
            lp.y = resolveOverlayTopPx();

            pill.setAlpha(0f);
            if (!canDrawOverlayPermission() || windowManager == null) {
                return;
            }
            try {
                windowManager.addView(root, lp);
            } catch (Throwable ignored) {
                overlayAttached = false;
                isIslandExpanded = false;
                expandedAttached = false;
                return;
            }

            islandRootContainer = root;
            islandRootLp = lp;
            overlayPillView = pill;
            overlayArtView = art;
            overlayProgressRing = compactRing;
            overlayLineView = lineTv;
            overlayEqView = miniEq;

            expandedCardView = card;
            expandedArtView = expArt;
            expandedTitleView = titleTv;
            expandedArtistView = artistTv;
            expandedEqView = eqView;
            expandedProgressView = expProgress;
            expandedDeviceView = deviceTv;
            expandedPlayBtn = playBtn;
            expandedNextBtn = nextBtn;
            expandedCurrentLyricView = curLyricTv;
            expandedNextLyricView = nextLyricTv;
            expandedCardBg = cardBg;

            overlayAttached = true;
            isIslandExpanded = false;
            expandedAttached = false;
            syncCompactPillViews();
            try {
                pill.animate().alpha(1f).setDuration(160L).start();
            } catch (Throwable ignored) {
                pill.setAlpha(1f);
            }
        } catch (Throwable ignored) {
            overlayAttached = false;
            isIslandExpanded = false;
            expandedAttached = false;
            islandRootContainer = null;
            islandRootLp = null;
        }
    }

    private void expandOutsideAppOverlay() {
        Runnable doExpand = () -> {
            try {
                if (windowManager == null || !canDrawOverlayPermission() || appInForeground || isScreenOff) return;
                if (!overlayAttached || islandRootContainer == null || islandRootLp == null || expandedCardView == null) {
                    attachOutsideAppOverlay();
                    if (!overlayAttached || islandRootContainer == null || islandRootLp == null || expandedCardView == null) {
                        return;
                    }
                }
                if (isIslandExpanded && !isCollapsingIsland) {
                    resetAutoCollapseTimer();
                    return;
                }
                if (islandAnim != null) {
                    islandAnim.cancel();
                    islandAnim = null;
                }
                isCollapsingIsland = false;
                isIslandExpanded = true;
                expandedAttached = true;

                final LinearLayout card = expandedCardView;
                final LinearLayout pill = overlayPillView;
                final GradientDrawable cardBg = expandedCardBg;
                final int cardWidth = resolveExpandedCardWidthPx();
                final float pillWidth = (float) resolveOverlayWidthPx();
                final float pillHeight = (float) resolveOverlayHeightPx();
                final float startScaleX = Math.max(0.35f, Math.min(0.95f, pillWidth / Math.max(1f, cardWidth)));

                islandRootLp.width = cardWidth;
                islandRootLp.height = WindowManager.LayoutParams.WRAP_CONTENT;
                islandRootLp.flags = WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                    | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN
                    | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS
                    | WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH;
                islandRootLp.y = resolveOverlayTopPx();
                if (canDrawOverlayPermission()
                        && windowManager != null
                        && islandRootContainer.isAttachedToWindow()) {
                    try {
                        windowManager.updateViewLayout(islandRootContainer, islandRootLp);
                    } catch (Throwable ignored) {}
                }

                syncExpandedCardViews();

                card.setVisibility(View.VISIBLE);
                card.setPivotX(cardWidth * 0.5f);
                card.setPivotY(0f);
                card.setScaleX(startScaleX);
                card.setScaleY(0.24f);
                card.setTranslationY(0f);
                card.setAlpha(0f);

                if (pill != null) {
                    pill.setVisibility(View.VISIBLE);
                    pill.setAlpha(1f);
                    pill.setScaleX(1f);
                    pill.setScaleY(1f);
                }

                final float startCorner = dp(17);
                final float endCorner = dp(28);
                ValueAnimator expandAnim = ValueAnimator.ofFloat(0f, 1f);
                expandAnim.setDuration(240L);
                expandAnim.setInterpolator(ISLAND_EASE_INTERPOLATOR);
                expandAnim.addUpdateListener(anim -> {
                    try {
                        if (!isIslandExpanded || isCollapsingIsland || expandedCardView != card) return;
                        float t = (float) anim.getAnimatedValue();
                        float curH = card.getHeight() > 0 ? card.getHeight() : dp(212);
                        float startScaleY = Math.max(0.16f, Math.min(0.85f, pillHeight / Math.max(1f, curH)));
                        card.setPivotX(cardWidth * 0.5f);
                        card.setPivotY(0f);
                        card.setScaleX(startScaleX + (1f - startScaleX) * t);
                        card.setScaleY(startScaleY + (1f - startScaleY) * t);
                        card.setTranslationY(0f);
                        card.setAlpha(Math.min(1f, t * 1.4f));
                        if (cardBg != null) {
                            cardBg.setCornerRadius(startCorner + (endCorner - startCorner) * t);
                        }
                        if (pill != null) {
                            pill.setAlpha(Math.max(0f, 1f - t * 2.2f));
                            pill.setScaleX(1f + 0.16f * t);
                            pill.setScaleY(1f + 0.12f * t);
                        }
                    } catch (Throwable ignored) {}
                });
                expandAnim.addListener(new AnimatorListenerAdapter() {
                    @Override
                    public void onAnimationStart(Animator animation) {
                        try {
                            card.setLayerType(View.LAYER_TYPE_HARDWARE, null);
                            if (pill != null) {
                                pill.setLayerType(View.LAYER_TYPE_HARDWARE, null);
                            }
                        } catch (Throwable ignored) {}
                    }

                    @Override
                    public void onAnimationCancel(Animator animation) {
                        try {
                            card.setLayerType(View.LAYER_TYPE_NONE, null);
                            if (pill != null) {
                                pill.setLayerType(View.LAYER_TYPE_NONE, null);
                            }
                        } catch (Throwable ignored) {}
                    }

                    @Override
                    public void onAnimationEnd(Animator animation) {
                        try {
                            card.setLayerType(View.LAYER_TYPE_NONE, null);
                            if (pill != null) {
                                pill.setLayerType(View.LAYER_TYPE_NONE, null);
                            }
                            if (islandAnim == animation) {
                                islandAnim = null;
                            }
                            if (isIslandExpanded && !isCollapsingIsland && expandedCardView == card) {
                                card.setScaleX(1f);
                                card.setScaleY(1f);
                                card.setTranslationY(0f);
                                card.setAlpha(1f);
                                if (cardBg != null) {
                                    cardBg.setCornerRadius(endCorner);
                                }
                                if (pill != null) {
                                    pill.setAlpha(0f);
                                    pill.setScaleX(1f);
                                    pill.setScaleY(1f);
                                    pill.setVisibility(View.GONE);
                                }
                            }
                        } catch (Throwable ignored) {}
                    }
                });
                islandAnim = expandAnim;
                expandAnim.start();
                resetAutoCollapseTimer();
            } catch (Throwable ignored) {}
        };

        if (Looper.myLooper() == Looper.getMainLooper()) {
            doExpand.run();
        } else {
            mainHandler.post(doExpand);
        }
    }

    private void collapseOutsideAppOverlay() {
        Runnable doCollapse = () -> {
            try {
                cancelAutoCollapseTimer();
                if (!overlayAttached || islandRootContainer == null || islandRootLp == null || expandedCardView == null) {
                    isIslandExpanded = false;
                    expandedAttached = false;
                    isCollapsingIsland = false;
                    return;
                }
                if (!isIslandExpanded || isCollapsingIsland) {
                    return;
                }
                if (islandAnim != null) {
                    islandAnim.cancel();
                    islandAnim = null;
                }
                isCollapsingIsland = true;
                isIslandExpanded = false;
                expandedAttached = false;

                final LinearLayout card = expandedCardView;
                final LinearLayout pill = overlayPillView;
                final GradientDrawable cardBg = expandedCardBg;
                final int pillW = resolveOverlayWidthPx();
                final int pillH = resolveOverlayHeightPx();
                final float curW = card.getWidth() > 0 ? card.getWidth() : resolveExpandedCardWidthPx();
                final float curH = card.getHeight() > 0 ? card.getHeight() : dp(212);
                final float targetScaleX = Math.max(0.35f, Math.min(0.95f, pillW / Math.max(1f, curW)));
                final float targetScaleY = Math.max(0.16f, Math.min(0.85f, pillH / Math.max(1f, curH)));
                final float startCorner = dp(28);
                final float endCorner = dp(17);

                syncCompactPillViews();
                if (pill != null) {
                    pill.setVisibility(View.VISIBLE);
                    pill.setScaleX(1f);
                    pill.setScaleY(1f);
                    pill.setAlpha(0f);
                }

                card.setPivotX(curW * 0.5f);
                card.setPivotY(0f);
                card.setTranslationY(0f);

                ValueAnimator collapseAnim = ValueAnimator.ofFloat(0f, 1f);
                collapseAnim.setDuration(240L);
                collapseAnim.setInterpolator(ISLAND_EASE_INTERPOLATOR);
                collapseAnim.addUpdateListener(anim -> {
                    try {
                        if (expandedCardView != card || !isCollapsingIsland) return;
                        float t = (float) anim.getAnimatedValue();
                        card.setPivotX(curW * 0.5f);
                        card.setPivotY(0f);
                        card.setScaleX(1f + (targetScaleX - 1f) * t);
                        card.setScaleY(1f + (targetScaleY - 1f) * t);
                        card.setTranslationY(0f);
                        card.setAlpha(Math.max(0f, 1f - t * 1.25f));
                        if (cardBg != null) {
                            cardBg.setCornerRadius(startCorner + (endCorner - startCorner) * t);
                        }
                        if (pill != null) {
                            pill.setAlpha(Math.min(1f, Math.max(0f, (t - 0.15f) * 1.35f)));
                        }
                    } catch (Throwable ignored) {}
                });
                collapseAnim.addListener(new AnimatorListenerAdapter() {
                    private boolean cancelled = false;

                    @Override
                    public void onAnimationStart(Animator animation) {
                        try {
                            card.setLayerType(View.LAYER_TYPE_HARDWARE, null);
                            if (pill != null) {
                                pill.setLayerType(View.LAYER_TYPE_HARDWARE, null);
                            }
                        } catch (Throwable ignored) {}
                    }

                    @Override
                    public void onAnimationCancel(Animator animation) {
                        cancelled = true;
                        try {
                            card.setLayerType(View.LAYER_TYPE_NONE, null);
                            if (pill != null) {
                                pill.setLayerType(View.LAYER_TYPE_NONE, null);
                            }
                        } catch (Throwable ignored) {}
                    }

                    @Override
                    public void onAnimationEnd(Animator animation) {
                        try {
                            card.setLayerType(View.LAYER_TYPE_NONE, null);
                            if (pill != null) {
                                pill.setLayerType(View.LAYER_TYPE_NONE, null);
                            }
                            if (islandAnim == animation) {
                                islandAnim = null;
                            }
                            isCollapsingIsland = false;
                            if (!cancelled && overlayAttached) {
                                card.setVisibility(View.GONE);
                                card.setScaleX(1f);
                                card.setScaleY(1f);
                                card.setTranslationY(0f);
                                card.setAlpha(0f);
                                if (pill != null) {
                                    pill.setVisibility(View.VISIBLE);
                                    pill.setScaleX(1f);
                                    pill.setScaleY(1f);
                                    pill.setAlpha(1f);
                                }
                                if (canDrawOverlayPermission()
                                        && windowManager != null
                                        && islandRootContainer != null
                                        && islandRootContainer.isAttachedToWindow()
                                        && islandRootLp != null) {
                                    islandRootLp.width = resolveOverlayWidthPx();
                                    islandRootLp.height = resolveOverlayHeightPx();
                                    islandRootLp.flags = WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                                        | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN
                                        | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS;
                                    try {
                                        windowManager.updateViewLayout(islandRootContainer, islandRootLp);
                                    } catch (Throwable ignored) {}
                                }
                            }
                        } catch (Throwable ignored) {
                            isCollapsingIsland = false;
                        }
                    }
                });
                islandAnim = collapseAnim;
                collapseAnim.start();
            } catch (Throwable ignored) {}
        };
        if (Looper.myLooper() == Looper.getMainLooper()) {
            doCollapse.run();
        } else {
            mainHandler.post(doCollapse);
        }
    }

    private void openMainActivityFromIsland() {
        removeOutsideAppOverlay();
        try {
            Intent open = new Intent(this, MainActivity.class);
            open.addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK
                    | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
            );
            startActivity(open);
        } catch (Throwable ignored) {}
    }

    private void removeOutsideAppOverlay() {
        Runnable doRemove = () -> {
            try {
                cancelAutoCollapseTimer();
                if (islandAnim != null) {
                    islandAnim.cancel();
                    islandAnim = null;
                }
                isCollapsingIsland = false;
                isIslandExpanded = false;
                expandedAttached = false;
                overlayAttached = false;
                if (overlayEqView != null) {
                    overlayEqView.setPlaying(false);
                }
                if (expandedEqView != null) {
                    expandedEqView.setPlaying(false);
                }
                if (windowManager != null
                        && islandRootContainer != null
                        && islandRootContainer.isAttachedToWindow()) {
                    try {
                        windowManager.removeView(islandRootContainer);
                    } catch (Throwable ignored) {}
                }
            } catch (Throwable ignored) {
            } finally {
                islandRootContainer = null;
                islandRootLp = null;
                overlayPillView = null;
                overlayArtView = null;
                overlayProgressRing = null;
                overlayLineView = null;
                overlayEqView = null;
                expandedCardView = null;
                expandedArtView = null;
                expandedTitleView = null;
                expandedArtistView = null;
                expandedEqView = null;
                expandedProgressView = null;
                expandedDeviceView = null;
                expandedPlayBtn = null;
                expandedNextBtn = null;
                expandedCurrentLyricView = null;
                expandedNextLyricView = null;
                expandedCardBg = null;
            }
        };
        if (Looper.myLooper() == Looper.getMainLooper()) {
            doRemove.run();
        } else {
            mainHandler.post(doRemove);
        }
    }

    private Drawable createPlayDrawable(final int color, final int sizePx) {
        return new Drawable() {
            private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
            private final Path path = new Path();

            @Override
            public void draw(Canvas canvas) {
                paint.setColor(color);
                paint.setStyle(Paint.Style.FILL);
                int w = getBounds().width() > 0 ? getBounds().width() : sizePx;
                int h = getBounds().height() > 0 ? getBounds().height() : sizePx;
                float left = getBounds().left + w * 0.28f;
                float right = getBounds().left + w * 0.80f;
                float top = getBounds().top + h * 0.18f;
                float bottom = getBounds().top + h * 0.82f;
                float midY = (top + bottom) * 0.5f;
                path.reset();
                path.moveTo(left, top);
                path.lineTo(right, midY);
                path.lineTo(left, bottom);
                path.close();
                canvas.drawPath(path, paint);
            }

            @Override
            public int getIntrinsicWidth() { return sizePx; }
            @Override
            public int getIntrinsicHeight() { return sizePx; }
            @Override
            public void setAlpha(int alpha) { paint.setAlpha(alpha); }
            @Override
            public void setColorFilter(@Nullable ColorFilter colorFilter) { paint.setColorFilter(colorFilter); }
            @Override
            @SuppressWarnings("deprecation")
            public int getOpacity() { return PixelFormat.TRANSLUCENT; }
        };
    }

    private Drawable createPauseDrawable(final int color, final int sizePx) {
        return new Drawable() {
            private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
            private final RectF rect = new RectF();

            @Override
            public void draw(Canvas canvas) {
                paint.setColor(color);
                paint.setStyle(Paint.Style.FILL);
                int w = getBounds().width() > 0 ? getBounds().width() : sizePx;
                int h = getBounds().height() > 0 ? getBounds().height() : sizePx;
                float l = getBounds().left;
                float t = getBounds().top;
                float barW = w * 0.22f;
                float r = barW * 0.4f;
                rect.set(l + w * 0.22f, t + h * 0.18f, l + w * 0.22f + barW, t + h * 0.82f);
                canvas.drawRoundRect(rect, r, r, paint);
                rect.set(l + w * 0.56f, t + h * 0.18f, l + w * 0.56f + barW, t + h * 0.82f);
                canvas.drawRoundRect(rect, r, r, paint);
            }

            @Override
            public int getIntrinsicWidth() { return sizePx; }
            @Override
            public int getIntrinsicHeight() { return sizePx; }
            @Override
            public void setAlpha(int alpha) { paint.setAlpha(alpha); }
            @Override
            public void setColorFilter(@Nullable ColorFilter colorFilter) { paint.setColorFilter(colorFilter); }
            @Override
            @SuppressWarnings("deprecation")
            public int getOpacity() { return PixelFormat.TRANSLUCENT; }
        };
    }

    private Drawable createNextDrawable(final int color, final int sizePx) {
        return new Drawable() {
            private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
            private final Path path = new Path();
            private final RectF barRect = new RectF();

            @Override
            public void draw(Canvas canvas) {
                paint.setColor(color);
                paint.setStyle(Paint.Style.FILL);
                int w = getBounds().width() > 0 ? getBounds().width() : sizePx;
                int h = getBounds().height() > 0 ? getBounds().height() : sizePx;
                float l = getBounds().left;
                float t = getBounds().top;
                float top = t + h * 0.20f;
                float bottom = t + h * 0.80f;
                float midY = (top + bottom) * 0.5f;
                path.reset();
                path.moveTo(l + w * 0.16f, top);
                path.lineTo(l + w * 0.64f, midY);
                path.lineTo(l + w * 0.16f, bottom);
                path.close();
                canvas.drawPath(path, paint);
                barRect.set(l + w * 0.70f, top, l + w * 0.84f, bottom);
                canvas.drawRoundRect(barRect, dp(1), dp(1), paint);
            }

            @Override
            public int getIntrinsicWidth() { return sizePx; }
            @Override
            public int getIntrinsicHeight() { return sizePx; }
            @Override
            public void setAlpha(int alpha) { paint.setAlpha(alpha); }
            @Override
            public void setColorFilter(@Nullable ColorFilter colorFilter) { paint.setColorFilter(colorFilter); }
            @Override
            @SuppressWarnings("deprecation")
            public int getOpacity() { return PixelFormat.TRANSLUCENT; }
        };
    }

    private Drawable createHeadphoneDrawable(final int color, final int sizePx) {
        return new Drawable() {
            private final Paint strokePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
            private final Paint fillPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
            private final RectF arcRect = new RectF();
            private final RectF cupRect = new RectF();

            @Override
            public void draw(Canvas canvas) {
                int w = getBounds().width() > 0 ? getBounds().width() : sizePx;
                int h = getBounds().height() > 0 ? getBounds().height() : sizePx;
                float l = getBounds().left;
                float t = getBounds().top;

                strokePaint.setColor(color);
                strokePaint.setStyle(Paint.Style.STROKE);
                strokePaint.setStrokeWidth(Math.max(2f, w * 0.11f));
                strokePaint.setStrokeCap(Paint.Cap.ROUND);
                arcRect.set(l + w * 0.16f, t + h * 0.16f, l + w * 0.84f, t + h * 0.88f);
                canvas.drawArc(arcRect, 180f, 180f, false, strokePaint);

                fillPaint.setColor(color);
                fillPaint.setStyle(Paint.Style.FILL);
                float r = Math.max(2f, w * 0.09f);
                cupRect.set(l + w * 0.11f, t + h * 0.48f, l + w * 0.31f, t + h * 0.84f);
                canvas.drawRoundRect(cupRect, r, r, fillPaint);
                cupRect.set(l + w * 0.69f, t + h * 0.48f, l + w * 0.89f, t + h * 0.84f);
                canvas.drawRoundRect(cupRect, r, r, fillPaint);
            }

            @Override
            public int getIntrinsicWidth() { return sizePx; }
            @Override
            public int getIntrinsicHeight() { return sizePx; }
            @Override
            public void setAlpha(int alpha) {
                strokePaint.setAlpha(alpha);
                fillPaint.setAlpha(alpha);
            }
            @Override
            public void setColorFilter(@Nullable ColorFilter colorFilter) {
                strokePaint.setColorFilter(colorFilter);
                fillPaint.setColorFilter(colorFilter);
            }
            @Override
            @SuppressWarnings("deprecation")
            public int getOpacity() { return PixelFormat.TRANSLUCENT; }
        };
    }

    private final class BarEqualizerView extends LinearLayout {
        private final View[] bars;
        private final GradientDrawable[] barDrawables;
        private final ValueAnimator[] animators;
        private final float[] restScales;
        private boolean playing = false;

        BarEqualizerView(Context context, int barCount) {
            super(context);
            setOrientation(LinearLayout.HORIZONTAL);
            setGravity(Gravity.CENTER);
            int safeCount = Math.max(3, Math.min(5, barCount));
            this.bars = new View[safeCount];
            this.barDrawables = new GradientDrawable[safeCount];
            this.animators = new ValueAnimator[safeCount];
            this.restScales = safeCount == 3
                ? new float[] { 0.30f, 0.46f, 0.32f }
                : new float[] { 0.26f, 0.38f, 0.48f, 0.36f, 0.28f };

            float[] maxScales = safeCount == 3
                ? new float[] { 0.88f, 1.00f, 0.84f }
                : new float[] { 0.78f, 0.96f, 1.00f, 0.90f, 0.76f };
            long[] durations = safeCount == 3
                ? new long[] { 340L, 420L, 380L }
                : new long[] { 340L, 430L, 370L, 450L, 390L };
            long[] delays = safeCount == 3
                ? new long[] { 0L, 95L, 175L }
                : new long[] { 0L, 75L, 150L, 50L, 125L };

            int barWidthPx = dp(3);
            int gapPx = dp(2);

            for (int i = 0; i < safeCount; i++) {
                final View bar = new View(context);
                LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                    barWidthPx,
                    LinearLayout.LayoutParams.MATCH_PARENT
                );
                if (i < safeCount - 1) {
                    lp.setMarginEnd(gapPx);
                }
                bar.setLayoutParams(lp);
                GradientDrawable bg = new GradientDrawable();
                bg.setColor(Color.parseColor("#71717A"));
                bg.setCornerRadius(dp(2));
                bar.setBackground(bg);
                bar.setScaleY(restScales[i]);
                addView(bar);

                final int idx = i;
                ValueAnimator anim = ValueAnimator.ofFloat(restScales[i], maxScales[i]);
                anim.setDuration(durations[i]);
                anim.setStartDelay(delays[i]);
                anim.setRepeatCount(ValueAnimator.INFINITE);
                anim.setRepeatMode(ValueAnimator.REVERSE);
                anim.setInterpolator(new AccelerateDecelerateInterpolator());
                anim.addUpdateListener(animation -> {
                    try {
                        float val = (float) animation.getAnimatedValue();
                        int h = bar.getHeight();
                        if (h > 0) {
                            bar.setPivotY(h * 0.5f);
                        }
                        bar.setScaleY(val);
                    } catch (Throwable ignored) {}
                });

                this.bars[i] = bar;
                this.barDrawables[i] = bg;
                this.animators[i] = anim;
            }
        }

        void setPlaying(boolean active) {
            try {
                if (this.playing == active) {
                    if (active && isAttachedToWindow()) {
                        startAnimatorsIfNeeded();
                    }
                    return;
                }
                this.playing = active;
                int color = active ? Color.parseColor("#E4E4EA") : Color.parseColor("#71717A");
                for (GradientDrawable d : barDrawables) {
                    if (d != null) {
                        d.setColor(color);
                    }
                }
                if (active && isAttachedToWindow()) {
                    startAnimatorsIfNeeded();
                } else {
                    stopAndResetAnimators();
                }
            } catch (Throwable ignored) {}
        }

        private void startAnimatorsIfNeeded() {
            try {
                for (int i = 0; i < bars.length; i++) {
                    if (bars[i] == null || animators[i] == null) continue;
                    int h = bars[i].getHeight();
                    if (h > 0) {
                        bars[i].setPivotY(h * 0.5f);
                    }
                    if (!animators[i].isRunning()) {
                        animators[i].start();
                    }
                }
            } catch (Throwable ignored) {}
        }

        private void stopAndResetAnimators() {
            try {
                for (int i = 0; i < bars.length; i++) {
                    if (animators[i] != null && animators[i].isRunning()) {
                        animators[i].cancel();
                    }
                    if (bars[i] != null) {
                        int h = bars[i].getHeight();
                        if (h > 0) {
                            bars[i].setPivotY(h * 0.5f);
                        }
                        bars[i].setScaleY(restScales[i]);
                    }
                }
            } catch (Throwable ignored) {}
        }

        @Override
        protected void onSizeChanged(int w, int h, int oldw, int oldh) {
            super.onSizeChanged(w, h, oldw, oldh);
            try {
                for (View bar : bars) {
                    if (bar != null) {
                        bar.setPivotY(h * 0.5f);
                    }
                }
            } catch (Throwable ignored) {}
        }

        @Override
        protected void onAttachedToWindow() {
            super.onAttachedToWindow();
            try {
                if (playing) {
                    startAnimatorsIfNeeded();
                } else {
                    stopAndResetAnimators();
                }
            } catch (Throwable ignored) {}
        }

        @Override
        protected void onDetachedFromWindow() {
            stopAndResetAnimators();
            super.onDetachedFromWindow();
        }
    }

    private final class IslandRingProgressView extends View {
        private final Paint trackPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint arcPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final RectF arcBounds = new RectF();
        private float progress = 0.0f;

        IslandRingProgressView(Context context) {
            super(context);
            float strokePx = Math.max(2f, dp(2));
            trackPaint.setStyle(Paint.Style.STROKE);
            trackPaint.setStrokeWidth(strokePx);
            trackPaint.setColor(Color.parseColor("#26262E"));

            arcPaint.setStyle(Paint.Style.STROKE);
            arcPaint.setStrokeWidth(strokePx);
            arcPaint.setStrokeCap(Paint.Cap.ROUND);
            arcPaint.setColor(Color.parseColor("#E4E4EA"));
        }

        void setProgress(float nextProgress) {
            float clamped = Float.isNaN(nextProgress)
                ? 0.0f
                : Math.max(0.0f, Math.min(1.0f, nextProgress));
            if (Math.abs(clamped - this.progress) < 0.002f && !(clamped == 0.0f && this.progress != 0.0f)) {
                return;
            }
            this.progress = clamped;
            invalidate();
        }

        @Override
        protected void onDraw(Canvas canvas) {
            super.onDraw(canvas);
            int w = getWidth();
            int h = getHeight();
            if (w <= 0 || h <= 0) return;
            float inset = trackPaint.getStrokeWidth() * 0.5f + 0.5f;
            arcBounds.set(inset, inset, w - inset, h - inset);
            canvas.drawOval(arcBounds, trackPaint);
            if (progress > 0.001f) {
                canvas.drawArc(arcBounds, -90.0f, 360.0f * progress, false, arcPaint);
            }
        }
    }

    private final class IslandLinearProgressView extends View {
        private final Paint trackPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint fillPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final RectF drawRect = new RectF();
        private float progress = 0.0f;

        IslandLinearProgressView(Context context) {
            super(context);
            trackPaint.setStyle(Paint.Style.FILL);
            trackPaint.setColor(Color.parseColor("#26262E"));

            fillPaint.setStyle(Paint.Style.FILL);
            fillPaint.setColor(Color.parseColor("#E4E4EA"));
        }

        void setProgress(float nextProgress) {
            float clamped = Float.isNaN(nextProgress)
                ? 0.0f
                : Math.max(0.0f, Math.min(1.0f, nextProgress));
            if (Math.abs(clamped - this.progress) < 0.002f && !(clamped == 0.0f && this.progress != 0.0f)) {
                return;
            }
            this.progress = clamped;
            invalidate();
        }

        @Override
        protected void onDraw(Canvas canvas) {
            super.onDraw(canvas);
            int w = getWidth();
            int h = getHeight();
            if (w <= 0 || h <= 0) return;
            float radius = h * 0.5f;
            drawRect.set(0f, 0f, (float) w, (float) h);
            canvas.drawRoundRect(drawRect, radius, radius, trackPaint);
            if (progress > 0.001f) {
                float fillW = Math.max((float) h, w * progress);
                drawRect.set(0f, 0f, Math.min((float) w, fillW), (float) h);
                canvas.drawRoundRect(drawRect, radius, radius, fillPaint);
            }
        }
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    @Nullable
    private PendingIntent servicePendingIntent(String action, int requestCode) {
        return servicePendingIntent(action, requestCode, null);
    }

    @Nullable
    private PendingIntent servicePendingIntent(String action, int requestCode, @Nullable String source) {
        try {
            Intent intent = new Intent(this, MusicPlaybackService.class);
            intent.setAction(action);
            if (source != null && !source.isEmpty()) {
                intent.putExtra(EXTRA_SOURCE, source);
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                return PendingIntent.getForegroundService(this, requestCode, intent, immutablePendingFlags());
            }
            return PendingIntent.getService(this, requestCode, intent, immutablePendingFlags());
        } catch (Throwable ignored) {
            return null;
        }
    }

    private int immutablePendingFlags() {
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        return flags;
    }

    private void createNotificationChannel() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && notificationManager != null) {
                NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    "Pemutaran Musik Soundway",
                    NotificationManager.IMPORTANCE_LOW
                );
                channel.setDescription("Kontrol pemutar musik di latar belakang & layar kunci");
                channel.setShowBadge(false);
                channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
                notificationManager.createNotificationChannel(channel);
            }
        } catch (Throwable ignored) {}
    }

    private static String normalizeServiceArtworkResolution(String rawUrl) {
        if (rawUrl == null) return "";
        String trimmed = rawUrl.trim();
        if (trimmed.isEmpty()) return "";
        if (trimmed.contains("mzstatic.com")) {
            return trimmed.replaceFirst("(?i)/\\d{2,4}x\\d{2,4}bb(?=[./?#]|$)", "/256x256bb");
        }
        if (trimmed.contains("googleusercontent.com") || trimmed.contains("ggpht.com")) {
            return trimmed.replaceFirst("=[ws]\\d+[^/?#&]*", "=w256-h256-l80-rj");
        }
        if (trimmed.contains("dzcdn.net") || trimmed.contains("cdns-images.dzcdn.net")) {
            return trimmed.replaceFirst("(?i)/\\d{2,4}x\\d{2,4}-", "/250x250-");
        }
        return trimmed;
    }

    private static String sha256Hex(String input) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest((input != null ? input : "").getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder(digest.length * 2);
            for (byte b : digest) {
                sb.append(Character.forDigit((b >> 4) & 0xF, 16));
                sb.append(Character.forDigit(b & 0xF, 16));
            }
            return sb.toString();
        } catch (Throwable ignored) {
            return String.valueOf((input != null ? input : "").hashCode());
        }
    }

    private File getAudioCacheDir() {
        File dir = new File(getCacheDir(), AUDIO_CACHE_DIR);
        if (!dir.exists()) {
            dir.mkdirs();
        }
        return dir;
    }

    private File getArtCacheDir() {
        File dir = new File(getCacheDir(), ART_CACHE_DIR);
        if (!dir.exists()) {
            dir.mkdirs();
        }
        return dir;
    }

    private static String stripNativeLatinDiacritics(@Nullable String raw) {
        if (raw == null || raw.isEmpty()) return "";
        StringBuilder out = new StringBuilder(raw.length());
        for (int i = 0; i < raw.length(); i++) {
            char ch = raw.charAt(i);
            if ((ch >= 0x00C0 && ch <= 0x024F) || (ch >= 0x1E00 && ch <= 0x1EFF)) {
                String nfd = Normalizer.normalize(String.valueOf(ch), Normalizer.Form.NFD);
                for (int j = 0; j < nfd.length(); j++) {
                    char nc = nfd.charAt(j);
                    if (Character.getType(nc) != Character.NON_SPACING_MARK) {
                        out.append(nc);
                    }
                }
            } else {
                out.append(ch);
            }
        }
        return out.toString();
    }

    private static String normalizeNativeCoreTitle(@Nullable String raw) {
        if (raw == null) return "";
        String cleaned = stripNativeLatinDiacritics(raw.toLowerCase(Locale.ROOT))
            .replaceAll("\\(.*?\\)|\\[.*?\\]", " ")
            .replaceAll("\\s*-\\s*(single|ep|official|audio|video|mv|live|acoustic|remaster(?:ed)?|deluxe|radio edit|sped up|slowed|reverb|4k|hd).*$", " ")
            .replaceAll("\\b(official\\s+(music\\s+)?video|official\\s+audio|lyric\\s+video|music\\s+video|mv|remastered|deluxe|radio\\s+edit|sped\\s+up|slowed|reverb|acoustic|live|4k)\\b", " ")
            .replaceAll("\\b(feat\\.?|ft\\.?|featuring)\\b.*$", " ")
            .replaceAll("[^\\p{L}\\p{N}\\s]", " ")
            .replaceAll("\\s+", " ")
            .trim();
        return cleaned;
    }

    private static String normalizeNativePrimaryArtist(@Nullable String raw) {
        if (raw == null) return "";
        String cleaned = stripNativeLatinDiacritics(raw.toLowerCase(Locale.ROOT))
            .replaceAll("\\s*-\\s*topic\\b", " ");
        String primary = cleaned
            .split(",|&|/|\\bfeat\\.?\\b|\\bft\\.?\\b|\\bfeaturing\\b|\\bx\\b")[0]
            .replaceAll("[^\\p{L}\\p{N}\\s]", " ")
            .replaceAll("\\s+", " ")
            .trim();
        return primary;
    }

    private static String buildNativeCollabSortedKey(@Nullable String title, @Nullable String artist) {
        String core = normalizeNativeCoreTitle(title);
        if (core.isEmpty() || artist == null) return "";
        String cleanedArtist = stripNativeLatinDiacritics(artist.toLowerCase(Locale.ROOT))
            .replaceAll("\\s*-\\s*topic\\b", " ");
        String[] parts = cleanedArtist.split(",|&|/|\\bfeat\\.?\\b|\\bft\\.?\\b|\\bfeaturing\\b|\\bx\\b");
        List<String> tokens = new ArrayList<>();
        for (String part : parts) {
            String tok = part.replaceAll("[^\\p{L}\\p{N}\\s]", " ").replaceAll("\\s+", " ").trim();
            if (!tok.isEmpty() && !tokens.contains(tok)) {
                tokens.add(tok);
            }
        }
        if (tokens.size() < 2) return "";
        Collections.sort(tokens);
        return core + "::" + TextUtils.join("|", tokens);
    }

    private static boolean isSpecificNativeCoreTitle(@Nullable String coreTitle) {
        if (coreTitle == null || coreTitle.length() < 4) return false;
        if (!coreTitle.contains(" ") && NATIVE_GENERIC_SINGLE_TITLES.contains(coreTitle)) {
            return false;
        }
        return true;
    }

    private static String normalizeNativeIdKey(@Nullable String trackId) {
        if (trackId == null) return "";
        String trimmed = trackId.trim();
        if (trimmed.isEmpty()) return "";
        return trimmed;
    }

    private static String normalizeNativeStrippedCatalogId(@Nullable String trackId) {
        String trimmed = normalizeNativeIdKey(trackId);
        if (trimmed.isEmpty()) return "";
        String stripped = trimmed.replaceFirst("(?i)^(?:smart_)?(?:ytm?|dz|it|saavn|sc)_", "");
        if (!stripped.isEmpty() && !stripped.equals(trimmed) && stripped.length() >= 4) {
            return "cid:" + stripped.toLowerCase(Locale.ROOT);
        }
        return "";
    }

    private static List<String> buildNativeFingerprintKeys(
        @Nullable String trackId,
        @Nullable String title,
        @Nullable String artist
    ) {
        List<String> keys = new ArrayList<>();
        String id = normalizeNativeIdKey(trackId);
        if (!id.isEmpty()) {
            keys.add("id:" + id);
            String cid = normalizeNativeStrippedCatalogId(id);
            if (!cid.isEmpty()) {
                keys.add("id:" + cid);
            }
        }
        String core = normalizeNativeCoreTitle(title);
        String primaryArtist = normalizeNativePrimaryArtist(artist);
        if (!core.isEmpty() && !primaryArtist.isEmpty()) {
            keys.add("can:" + core + "::" + primaryArtist);
        }
        String collab = buildNativeCollabSortedKey(title, artist);
        if (!collab.isEmpty()) {
            keys.add("col:" + collab);
        }
        if (isSpecificNativeCoreTitle(core)) {
            keys.add("core:" + core);
        }
        return keys;
    }

    private void trimNativePlayedMapsIfNeeded() {
        while (nativePlayedOrder.size() > MAX_NATIVE_PLAYED_KEYS) {
            Iterator<String> it = nativePlayedOrder.keySet().iterator();
            if (!it.hasNext()) break;
            it.next();
            it.remove();
        }
        while (nativePlayedCanonicalKeys.size() > MAX_NATIVE_PLAYED_KEYS * 4) {
            Iterator<String> it = nativePlayedCanonicalKeys.iterator();
            if (!it.hasNext()) break;
            it.next();
            it.remove();
        }
    }

    private void ingestExternalPlayedKeys(@Nullable Intent intent) {
        if (intent == null) return;
        ArrayList<String> extraKeys = intent.getStringArrayListExtra(EXTRA_PLAYED_KEYS);
        if (extraKeys == null || extraKeys.isEmpty()) return;
        synchronized (nativePlayedCanonicalKeys) {
            for (String raw : extraKeys) {
                if (raw == null) continue;
                String trimmed = raw.trim();
                if (trimmed.isEmpty() || trimmed.length() > 240) continue;
                nativePlayedCanonicalKeys.remove(trimmed);
                nativePlayedCanonicalKeys.add(trimmed);
            }
            trimNativePlayedMapsIfNeeded();
        }
    }

    private void recordNativePlayedTrack(
        @Nullable String trackId,
        @Nullable String title,
        @Nullable String artist
    ) {
        List<String> keys = buildNativeFingerprintKeys(trackId, title, artist);
        if (keys.isEmpty()) return;
        synchronized (nativePlayedCanonicalKeys) {
            long seq = ++nativePlaySeqCounter;
            for (String k : keys) {
                nativePlayedCanonicalKeys.remove(k);
                nativePlayedCanonicalKeys.add(k);
                nativePlayedOrder.remove(k);
                nativePlayedOrder.put(k, seq);
            }
            trimNativePlayedMapsIfNeeded();
        }
    }

    private boolean isNativeTrackPlayed(
        @Nullable String trackId,
        @Nullable String title,
        @Nullable String artist
    ) {
        List<String> keys = buildNativeFingerprintKeys(trackId, title, artist);
        if (keys.isEmpty()) return false;
        synchronized (nativePlayedCanonicalKeys) {
            for (String k : keys) {
                if (nativePlayedCanonicalKeys.contains(k)) {
                    return true;
                }
                int colon = k.indexOf(':');
                if (colon > 0 && colon + 1 < k.length()) {
                    String raw = k.substring(colon + 1);
                    if (nativePlayedCanonicalKeys.contains(raw)) {
                        return true;
                    }
                }
            }
        }
        return false;
    }

    private long getNativePlayedOrderSeq(
        @Nullable String trackId,
        @Nullable String title,
        @Nullable String artist
    ) {
        List<String> keys = buildNativeFingerprintKeys(trackId, title, artist);
        long maxSeq = 0L;
        synchronized (nativePlayedCanonicalKeys) {
            for (String k : keys) {
                Long seq = nativePlayedOrder.get(k);
                if (seq != null && seq > maxSeq) {
                    maxSeq = seq;
                }
            }
        }
        return maxSeq;
    }

    private static boolean isSameNativeTrack(
        @Nullable String idA,
        @Nullable String titleA,
        @Nullable String artistA,
        @Nullable String idB,
        @Nullable String titleB,
        @Nullable String artistB
    ) {
        String cleanA = normalizeNativeIdKey(idA);
        String cleanB = normalizeNativeIdKey(idB);
        if (!cleanA.isEmpty() && !cleanB.isEmpty() && cleanA.equals(cleanB)) {
            return true;
        }
        List<String> keysA = buildNativeFingerprintKeys(idA, titleA, artistA);
        if (keysA.isEmpty()) return false;
        List<String> keysB = buildNativeFingerprintKeys(idB, titleB, artistB);
        if (keysB.isEmpty()) return false;
        for (String ka : keysA) {
            if (keysB.contains(ka)) {
                return true;
            }
        }
        return false;
    }

    private static String normalizeAudioCacheCoreTitle(@Nullable String raw) {
        return normalizeNativeCoreTitle(raw);
    }

    private static String extractAudioCachePrimaryArtist(@Nullable String raw) {
        return normalizeNativePrimaryArtist(raw);
    }

    private String resolveAudioCacheKey(
        @Nullable String trackId,
        @Nullable String title,
        @Nullable String artist,
        @Nullable String streamUrl
    ) {
        String coreTitle = normalizeAudioCacheCoreTitle(title);
        String primaryArtist = extractAudioCachePrimaryArtist(artist);
        String cleanId = trackId != null ? trackId.trim().toLowerCase(Locale.US) : "";
        String fmt = inferNativeFormatMode(title, artist);
        if (!coreTitle.isEmpty() || !primaryArtist.isEmpty() || !cleanId.isEmpty()) {
            return sha256Hex("v3:" + cleanId + "::" + coreTitle + "::" + primaryArtist + "::" + fmt);
        }
        return sha256Hex("url:" + (streamUrl != null ? streamUrl.trim() : ""));
    }

    private boolean hasValidAudioMagicBytes(@Nullable File file) {
        if (file == null || !file.exists() || !file.isFile() || file.length() < 16L) {
            return false;
        }
        byte[] hdr = new byte[16];
        try (FileInputStream fis = new FileInputStream(file)) {
            int n = fis.read(hdr);
            if (n < 12) {
                return false;
            }
            int b0 = hdr[0] & 0xFF;
            int b1 = hdr[1] & 0xFF;
            int b2 = hdr[2] & 0xFF;
            int b3 = hdr[3] & 0xFF;
            if (b0 == '<' || b0 == '{' || b0 == '[') {
                return false;
            }
            if (hdr[4] == 'f' && hdr[5] == 't' && hdr[6] == 'y' && hdr[7] == 'p') {
                return true;
            }
            if (hdr[0] == 'I' && hdr[1] == 'D' && hdr[2] == '3') {
                return true;
            }
            if (b0 == 0xFF && (b1 & 0xE0) == 0xE0) {
                return true;
            }
            if (hdr[0] == 'O' && hdr[1] == 'g' && hdr[2] == 'g' && hdr[3] == 'S') {
                return true;
            }
            if (b0 == 0x1A && b1 == 0x45 && b2 == 0xDF && b3 == 0xA3) {
                return true;
            }
            if (hdr[0] == 'f' && hdr[1] == 'L' && hdr[2] == 'a' && hdr[3] == 'C') {
                return true;
            }
            if (hdr[0] == 'R' && hdr[1] == 'I' && hdr[2] == 'F' && hdr[3] == 'F') {
                return true;
            }
            if (hdr[0] == 'A' && hdr[1] == 'D' && hdr[2] == 'I' && hdr[3] == 'F') {
                return true;
            }
            return false;
        } catch (Throwable ignored) {
            return false;
        }
    }

    private String sniffAudioMimeType(@Nullable File file) {
        if (file == null || !file.exists() || !file.isFile()) {
            return "audio/mp4";
        }
        byte[] hdr = new byte[12];
        try (FileInputStream fis = new FileInputStream(file)) {
            int n = fis.read(hdr);
            if (n < 8) return "audio/mp4";
            int b0 = hdr[0] & 0xFF;
            int b1 = hdr[1] & 0xFF;
            int b2 = hdr[2] & 0xFF;
            int b3 = hdr[3] & 0xFF;
            if (hdr[4] == 'f' && hdr[5] == 't' && hdr[6] == 'y' && hdr[7] == 'p') {
                return "audio/mp4";
            }
            if (hdr[0] == 'I' && hdr[1] == 'D' && hdr[2] == '3') {
                return "audio/mpeg";
            }
            if (b0 == 0xFF && (b1 & 0xE0) == 0xE0) {
                return (b1 & 0xF6) == 0xF0 ? "audio/aac" : "audio/mpeg";
            }
            if (hdr[0] == 'A' && hdr[1] == 'D' && hdr[2] == 'I' && hdr[3] == 'F') {
                return "audio/aac";
            }
            if (hdr[0] == 'O' && hdr[1] == 'g' && hdr[2] == 'g' && hdr[3] == 'S') {
                return "audio/ogg";
            }
            if (b0 == 0x1A && b1 == 0x45 && b2 == 0xDF && b3 == 0xA3) {
                return "audio/webm";
            }
            if (hdr[0] == 'f' && hdr[1] == 'L' && hdr[2] == 'a' && hdr[3] == 'C') {
                return "audio/flac";
            }
            if (hdr[0] == 'R' && hdr[1] == 'I' && hdr[2] == 'F' && hdr[3] == 'F') {
                return "audio/wav";
            }
        } catch (Throwable ignored) {}
        return "audio/mp4";
    }

    private void deleteAudioCacheForEntry(
        @Nullable String trackId,
        @Nullable String title,
        @Nullable String artist,
        @Nullable String streamUrl
    ) {
        try {
            String key = resolveAudioCacheKey(trackId, title, artist, streamUrl);
            synchronized (audioCacheWriteLock) {
                File audioFile = new File(getAudioCacheDir(), key + ".audio");
                if (audioFile.exists()) {
                    audioFile.delete();
                }
                File partFile = new File(getAudioCacheDir(), key + ".part");
                if (partFile.exists()) {
                    partFile.delete();
                }
            }
        } catch (Throwable ignored) {}
    }

    @Nullable
    private File getValidCachedAudioFile(
        @Nullable String trackId,
        @Nullable String title,
        @Nullable String artist,
        @Nullable String streamUrl
    ) {
        try {
            String key = resolveAudioCacheKey(trackId, title, artist, streamUrl);
            File file = new File(getAudioCacheDir(), key + ".audio");
            if (file.exists() && file.isFile()) {
                if (file.length() > AUDIO_CACHE_MIN_COMPLETE_BYTES && hasValidAudioMagicBytes(file)) {
                    return file;
                }
                synchronized (audioCacheWriteLock) {
                    if (file.exists()) {
                        file.delete();
                    }
                }
            }
        } catch (Throwable ignored) {}
        return null;
    }

    private void evictDiskLruCacheIfNeeded(File dir, String activeExt, long maxTotalBytes) {
        try {
            File[] files = dir.listFiles();
            if (files == null || files.length == 0) return;
            long total = 0L;
            List<File> completed = new ArrayList<>();
            long stalePartCutoff = System.currentTimeMillis() - (30L * 60L * 1000L);
            for (File f : files) {
                if (f == null || !f.isFile()) continue;
                String name = f.getName();
                if (name.endsWith(".part")) {
                    if (f.lastModified() < stalePartCutoff) {
                        f.delete();
                    }
                    continue;
                }
                if (name.endsWith(activeExt)) {
                    total += f.length();
                    completed.add(f);
                }
            }
            if (total <= maxTotalBytes) return;
            Collections.sort(completed, (a, b) -> Long.compare(a.lastModified(), b.lastModified()));
            for (File oldFile : completed) {
                if (total <= maxTotalBytes) break;
                long len = oldFile.length();
                if (oldFile.delete()) {
                    total -= len;
                }
            }
        } catch (Throwable ignored) {}
    }

    private void abortActiveAudioProxy() {
        abortActiveAudioProxyAsync();
    }

    private void abortActiveAudioProxyAsync() {
        final ServerSocket ss = activeProxyServerSocket;
        activeProxyServerSocket = null;
        final HttpURLConnection singleConn = activePrepareConn;
        activePrepareConn = null;
        final Socket singleSock = activeProxySocket;
        activeProxySocket = null;
        final List<Socket> socks = new ArrayList<>(activeProxyClientSockets);
        activeProxyClientSockets.clear();
        final List<HttpURLConnection> conns = new ArrayList<>(activeHttpConnections);
        activeHttpConnections.clear();

        Runnable killer = () -> {
            if (ss != null) {
                try {
                    ss.close();
                } catch (Throwable ignored) {}
            }
            if (singleSock != null) {
                try {
                    singleSock.close();
                } catch (Throwable ignored) {}
            }
            for (Socket s : socks) {
                if (s != null) {
                    try {
                        s.close();
                    } catch (Throwable ignored) {}
                }
            }
            if (singleConn != null) {
                try {
                    singleConn.disconnect();
                } catch (Throwable ignored) {}
            }
            for (HttpURLConnection conn : conns) {
                if (conn != null) {
                    try {
                        conn.disconnect();
                    } catch (Throwable ignored) {}
                }
            }
        };
        try {
            if (!socketKillerExecutor.isShutdown()) {
                socketKillerExecutor.execute(killer);
                return;
            }
        } catch (Throwable ignored) {}
        killer.run();
    }

    private void abortAllNetworkOperations() {
        abortActiveAudioProxyAsync();
    }

    @Nullable
    private String startSinglePassAudioProxy(
        final String upstreamUrl,
        final Map<String, String> upstreamHeaders,
        final String trackId,
        final String title,
        final String artist,
        final long expectedGen
    ) {
        if (isShuttingDown || !isValidStreamUrl(upstreamUrl)) return null;
        try {
            final ServerSocket server = new ServerSocket(
                0,
                4,
                InetAddress.getByAddress(new byte[] { 127, 0, 0, 1 })
            );
            activeProxyServerSocket = server;
            final int port = server.getLocalPort();
            final String cacheKey = resolveAudioCacheKey(trackId, title, artist, upstreamUrl);

            audioProxyExecutor.execute(() -> {
                try {
                    while (!isShuttingDown
                            && !server.isClosed()
                            && activeProxyServerSocket == server
                            && expectedGen == nativePlayGeneration.get()) {
                        final Socket client = server.accept();
                        activeProxyClientSockets.add(client);
                        audioProxyExecutor.execute(() ->
                            handleAudioProxyClient(client, server, upstreamUrl, upstreamHeaders, cacheKey, expectedGen)
                        );
                    }
                } catch (Throwable ignored) {
                } finally {
                    try {
                        if (!server.isClosed()) {
                            server.close();
                        }
                    } catch (Throwable ignored) {}
                    if (activeProxyServerSocket == server) {
                        activeProxyServerSocket = null;
                    }
                }
            });

            return "http://127.0.0.1:" + port + "/stream";
        } catch (Throwable ignored) {
            return null;
        }
    }

    private void handleAudioProxyClient(
        Socket client,
        ServerSocket ownerServer,
        String upstreamUrl,
        Map<String, String> upstreamHeaders,
        String cacheKey,
        long expectedGen
    ) {
        HttpURLConnection conn = null;
        FileOutputStream partOut = null;
        File partFile = null;
        boolean partActive = false;
        try {
            client.setSoTimeout(HTTP_READ_TIMEOUT_MS);
            BufferedReader reader = new BufferedReader(
                new InputStreamReader(client.getInputStream(), StandardCharsets.ISO_8859_1)
            );
            String requestLine = reader.readLine();
            if (requestLine == null || requestLine.isEmpty()) {
                return;
            }
            boolean isHead = requestLine.regionMatches(true, 0, "HEAD ", 0, 5);
            String requestedRange = null;
            String headerLine;
            while ((headerLine = reader.readLine()) != null && !headerLine.isEmpty()) {
                int colon = headerLine.indexOf(':');
                if (colon > 0) {
                    String name = headerLine.substring(0, colon).trim();
                    String val = headerLine.substring(colon + 1).trim();
                    if ("range".equalsIgnoreCase(name)) {
                        requestedRange = val;
                    }
                }
            }

            if (isShuttingDown || ownerServer != activeProxyServerSocket || expectedGen != nativePlayGeneration.get()) {
                return;
            }

            File completedFile = new File(getAudioCacheDir(), cacheKey + ".audio");
            if (!isHead && completedFile.exists()) {
                if (completedFile.length() > AUDIO_CACHE_MIN_COMPLETE_BYTES && hasValidAudioMagicBytes(completedFile)) {
                    serveCachedAudioFileToSocket(client, completedFile, requestedRange);
                    return;
                }
                synchronized (audioCacheWriteLock) {
                    if (completedFile.exists()) {
                        completedFile.delete();
                    }
                }
            }

            long rangeStart = 0L;
            long rangeEnd = -1L;
            boolean hasRangeHeader = requestedRange != null && requestedRange.toLowerCase(Locale.ROOT).startsWith("bytes=");
            if (hasRangeHeader) {
                String spec = requestedRange.substring(6).trim();
                int comma = spec.indexOf(',');
                if (comma >= 0) spec = spec.substring(0, comma).trim();
                int dash = spec.indexOf('-');
                if (dash >= 0) {
                    String sPart = spec.substring(0, dash).trim();
                    String ePart = spec.substring(dash + 1).trim();
                    try {
                        if (!sPart.isEmpty()) rangeStart = Math.max(0L, Long.parseLong(sPart));
                        if (!ePart.isEmpty()) rangeEnd = Math.max(rangeStart, Long.parseLong(ePart));
                    } catch (NumberFormatException ignored) {}
                }
            }

            URL url = new URL(upstreamUrl);
            conn = (HttpURLConnection) url.openConnection();
            activePrepareConn = conn;
            activeHttpConnections.add(conn);
            conn.setRequestMethod(isHead ? "HEAD" : "GET");
            conn.setConnectTimeout(HTTP_CONNECT_TIMEOUT_MS);
            conn.setReadTimeout(HTTP_READ_TIMEOUT_MS);
            conn.setInstanceFollowRedirects(true);
            conn.setUseCaches(true);
            conn.setRequestProperty("Connection", "Keep-Alive");
            for (Map.Entry<String, String> entry : upstreamHeaders.entrySet()) {
                String k = entry.getKey();
                String v = entry.getValue();
                if (k != null && v != null && !v.isEmpty() && !"range".equalsIgnoreCase(k) && !"accept-encoding".equalsIgnoreCase(k)) {
                    conn.setRequestProperty(k, v);
                }
            }
            if (hasRangeHeader) {
                conn.setRequestProperty("Range", requestedRange);
            }

            int status = conn.getResponseCode();
            String statusText = conn.getResponseMessage();
            if (statusText == null || statusText.isEmpty()) {
                statusText = status == 206 ? "Partial Content" : "OK";
            }
            String contentType = conn.getContentType();
            if (contentType == null || contentType.trim().isEmpty()) {
                contentType = "audio/mp4";
            }
            long contentLength = -1L;
            try {
                String lenHdr = conn.getHeaderField("Content-Length");
                if (lenHdr != null && !lenHdr.trim().isEmpty()) {
                    contentLength = Long.parseLong(lenHdr.trim());
                }
            } catch (NumberFormatException ignored) {}
            String contentRange = conn.getHeaderField("Content-Range");
            String acceptRanges = conn.getHeaderField("Accept-Ranges");
            if (acceptRanges == null || acceptRanges.trim().isEmpty()) {
                acceptRanges = "bytes";
            }

            OutputStream rawOut = client.getOutputStream();
            BufferedOutputStream clientOut = new BufferedOutputStream(rawOut, 16384);
            StringBuilder respHeaders = new StringBuilder();
            respHeaders.append("HTTP/1.1 ").append(status).append(' ').append(statusText).append("\r\n");
            respHeaders.append("Content-Type: ").append(contentType).append("\r\n");
            respHeaders.append("Accept-Ranges: ").append(acceptRanges).append("\r\n");
            if (contentLength >= 0L) {
                respHeaders.append("Content-Length: ").append(contentLength).append("\r\n");
            }
            if (contentRange != null && !contentRange.trim().isEmpty()) {
                respHeaders.append("Content-Range: ").append(contentRange).append("\r\n");
            }
            respHeaders.append("Connection: close\r\n\r\n");
            clientOut.write(respHeaders.toString().getBytes(StandardCharsets.ISO_8859_1));
            clientOut.flush();

            if (isHead || status >= 400) {
                return;
            }

            boolean canTeeToCache =
                !isShuttingDown
                    && rangeStart == 0L
                    && rangeEnd < 0L
                    && (status == 200 || status == 206)
                    && (contentLength <= 0L || contentLength <= AUDIO_CACHE_MAX_FILE_BYTES)
                    && !completedFile.exists();

            if (canTeeToCache) {
                synchronized (audioCacheWriteLock) {
                    if (!completedFile.exists()) {
                        partFile = new File(getAudioCacheDir(), cacheKey + ".part");
                        try {
                            if (partFile.exists()) partFile.delete();
                            partOut = new FileOutputStream(partFile, false);
                            partActive = true;
                        } catch (Throwable ignored) {
                            partOut = null;
                            partFile = null;
                            partActive = false;
                        }
                    }
                }
            }

            InputStream upstreamIn = conn.getInputStream();
            byte[] buf = new byte[16384];
            int read;
            long totalRelayed = 0L;
            boolean aborted = false;
            boolean cacheExceededLimit = false;
            while ((read = upstreamIn.read(buf)) != -1) {
                if (isShuttingDown || ownerServer != activeProxyServerSocket || expectedGen != nativePlayGeneration.get()) {
                    aborted = true;
                    break;
                }
                clientOut.write(buf, 0, read);
                totalRelayed += read;
                if (partActive && partOut != null) {
                    if (totalRelayed > AUDIO_CACHE_MAX_FILE_BYTES) {
                        cacheExceededLimit = true;
                        try {
                            partOut.close();
                        } catch (Throwable ignored) {}
                        partOut = null;
                        partActive = false;
                        if (partFile != null) {
                            partFile.delete();
                        }
                    } else {
                        partOut.write(buf, 0, read);
                    }
                }
            }
            clientOut.flush();

            boolean completeMatch =
                !aborted
                    && !cacheExceededLimit
                    && partActive
                    && partOut != null
                    && partFile != null
                    && totalRelayed > AUDIO_CACHE_MIN_COMPLETE_BYTES
                    && (contentLength <= 0L || totalRelayed >= contentLength);

            if (partOut != null) {
                try {
                    partOut.flush();
                    partOut.close();
                } catch (Throwable ignored) {}
                partOut = null;
            }
            if (completeMatch && partFile != null) {
                synchronized (audioCacheWriteLock) {
                    if (partFile.exists()
                            && partFile.length() > AUDIO_CACHE_MIN_COMPLETE_BYTES
                            && hasValidAudioMagicBytes(partFile)) {
                        if (completedFile.exists()) {
                            completedFile.delete();
                        }
                        if (partFile.renameTo(completedFile)) {
                            completedFile.setLastModified(System.currentTimeMillis());
                            lastBufferedPercent = 100;
                            releaseWifiLockOnly();
                        } else {
                            partFile.delete();
                        }
                    } else {
                        partFile.delete();
                    }
                }
                evictDiskLruCacheIfNeeded(getAudioCacheDir(), ".audio", AUDIO_CACHE_MAX_BYTES);
            } else if (partFile != null && partFile.exists()) {
                partFile.delete();
            }
        } catch (Throwable ignored) {
            if (partOut != null) {
                try {
                    partOut.close();
                } catch (Throwable ignored2) {}
                partOut = null;
            }
            if (partFile != null && partFile.exists()) {
                partFile.delete();
            }
        } finally {
            if (conn != null) {
                activeHttpConnections.remove(conn);
                try {
                    conn.disconnect();
                } catch (Throwable ignored) {}
            }
            activeProxyClientSockets.remove(client);
            try {
                client.close();
            } catch (Throwable ignored) {}
        }
    }

    private void serveCachedAudioFileToSocket(
        Socket client,
        File cachedFile,
        @Nullable String requestedRange
    ) {
        try (FileInputStream fis = new FileInputStream(cachedFile)) {
            long totalLen = cachedFile.length();
            if (totalLen <= 0L) {
                return;
            }
            long start = 0L;
            long end = totalLen - 1L;
            boolean isPartial = false;
            boolean rangeUnsatisfiable = false;
            if (requestedRange != null && requestedRange.toLowerCase(Locale.ROOT).startsWith("bytes=")) {
                String spec = requestedRange.substring(6).trim();
                int comma = spec.indexOf(',');
                if (comma >= 0) spec = spec.substring(0, comma).trim();
                int dash = spec.indexOf('-');
                if (dash >= 0) {
                    String sPart = spec.substring(0, dash).trim();
                    String ePart = spec.substring(dash + 1).trim();
                    try {
                        if (sPart.isEmpty() && !ePart.isEmpty()) {
                            long suffixLen = Long.parseLong(ePart);
                            if (suffixLen <= 0L) {
                                rangeUnsatisfiable = true;
                            } else {
                                start = Math.max(0L, totalLen - suffixLen);
                                end = totalLen - 1L;
                                isPartial = true;
                            }
                        } else if (!sPart.isEmpty()) {
                            start = Long.parseLong(sPart);
                            end = !ePart.isEmpty()
                                ? Math.min(totalLen - 1L, Long.parseLong(ePart))
                                : (totalLen - 1L);
                            isPartial = true;
                            if (start < 0L || start >= totalLen || end < start) {
                                rangeUnsatisfiable = true;
                            }
                        }
                    } catch (NumberFormatException ignored) {
                        rangeUnsatisfiable = true;
                    }
                }
            }
            BufferedOutputStream out = new BufferedOutputStream(client.getOutputStream(), 16384);
            if (rangeUnsatisfiable) {
                StringBuilder errHdr = new StringBuilder();
                errHdr.append("HTTP/1.1 416 Range Not Satisfiable\r\n");
                errHdr.append("Content-Range: bytes */").append(totalLen).append("\r\n");
                errHdr.append("Accept-Ranges: bytes\r\n");
                errHdr.append("Content-Length: 0\r\n");
                errHdr.append("Connection: close\r\n\r\n");
                out.write(errHdr.toString().getBytes(StandardCharsets.ISO_8859_1));
                out.flush();
                return;
            }
            long sendLen = Math.max(0L, (end - start) + 1L);
            if (start > 0L) {
                long skipped = fis.skip(start);
                while (skipped < start) {
                    long s = fis.skip(start - skipped);
                    if (s <= 0L) break;
                    skipped += s;
                }
            }
            String mimeType = sniffAudioMimeType(cachedFile);
            StringBuilder hdr = new StringBuilder();
            if (isPartial) {
                hdr.append("HTTP/1.1 206 Partial Content\r\n");
                hdr.append("Content-Range: bytes ").append(start).append('-').append(end).append('/').append(totalLen).append("\r\n");
            } else {
                hdr.append("HTTP/1.1 200 OK\r\n");
            }
            hdr.append("Content-Type: ").append(mimeType).append("\r\n");
            hdr.append("Accept-Ranges: bytes\r\n");
            hdr.append("Content-Length: ").append(sendLen).append("\r\n");
            hdr.append("Connection: close\r\n\r\n");
            out.write(hdr.toString().getBytes(StandardCharsets.ISO_8859_1));
            byte[] buf = new byte[16384];
            long remaining = sendLen;
            while (remaining > 0L && !isShuttingDown) {
                int toRead = (int) Math.min(buf.length, remaining);
                int r = fis.read(buf, 0, toRead);
                if (r <= 0) break;
                out.write(buf, 0, r);
                remaining -= r;
            }
            out.flush();
            try {
                cachedFile.setLastModified(System.currentTimeMillis());
            } catch (Throwable ignored) {}
        } catch (Throwable ignored) {}
    }

    @Nullable
    private Bitmap decodeSampledBitmapBytes(byte[] imageBytes) {
        if (imageBytes == null || imageBytes.length == 0) return null;
        final int maxDim = 256;
        BitmapFactory.Options opts = new BitmapFactory.Options();
        opts.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(imageBytes, 0, imageBytes.length, opts);
        if (opts.outWidth <= 0 || opts.outHeight <= 0) {
            return null;
        }
        int inSampleSize = 1;
        if (opts.outWidth > maxDim || opts.outHeight > maxDim) {
            int halfW = opts.outWidth / 2;
            int halfH = opts.outHeight / 2;
            while ((halfW / inSampleSize) >= maxDim && (halfH / inSampleSize) >= maxDim) {
                inSampleSize *= 2;
            }
        }
        opts.inJustDecodeBounds = false;
        opts.inSampleSize = inSampleSize;
        opts.inPreferredConfig = Bitmap.Config.RGB_565;

        Bitmap bmp = BitmapFactory.decodeByteArray(imageBytes, 0, imageBytes.length, opts);
        if (bmp == null) return null;
        if (bmp.getWidth() > maxDim || bmp.getHeight() > maxDim) {
            float scale = Math.min((float) maxDim / bmp.getWidth(), (float) maxDim / bmp.getHeight());
            int targetW = Math.max(1, Math.round(bmp.getWidth() * scale));
            int targetH = Math.max(1, Math.round(bmp.getHeight() * scale));
            Bitmap scaled = Bitmap.createScaledBitmap(bmp, targetW, targetH, true);
            if (scaled != bmp) {
                bmp.recycle();
            }
            return scaled;
        }
        return bmp;
    }

    @Nullable
    private Bitmap readArtworkFromDiskCache(String normalizedUrl) {
        try {
            File file = new File(getArtCacheDir(), sha256Hex(normalizedUrl) + ".img");
            if (!file.exists() || !file.isFile() || file.length() <= 64L || file.length() > 4L * 1024L * 1024L) {
                return null;
            }
            file.setLastModified(System.currentTimeMillis());
            BitmapFactory.Options opts = new BitmapFactory.Options();
            opts.inPreferredConfig = Bitmap.Config.RGB_565;
            try (InputStream is = new BufferedInputStream(new FileInputStream(file), 8192)) {
                return BitmapFactory.decodeStream(is, null, opts);
            }
        } catch (Throwable ignored) {
            return null;
        }
    }

    private void writeArtworkToDiskCache(String normalizedUrl, Bitmap bitmap) {
        if (bitmap == null || bitmap.isRecycled()) return;
        File part = null;
        try {
            synchronized (artCacheWriteLock) {
                String hash = sha256Hex(normalizedUrl);
                File target = new File(getArtCacheDir(), hash + ".img");
                part = new File(getArtCacheDir(), hash + ".part");
                if (part.exists()) part.delete();
                try (FileOutputStream fos = new FileOutputStream(part, false)) {
                    if (!bitmap.compress(Bitmap.CompressFormat.JPEG, 85, fos)) {
                        part.delete();
                        return;
                    }
                    fos.flush();
                }
                if (target.exists()) target.delete();
                if (part.renameTo(target)) {
                    target.setLastModified(System.currentTimeMillis());
                } else {
                    part.delete();
                }
            }
            evictDiskLruCacheIfNeeded(getArtCacheDir(), ".img", ART_CACHE_MAX_BYTES);
        } catch (Throwable ignored) {
            if (part != null && part.exists()) {
                part.delete();
            }
        }
    }

    private void loadArtworkAsyncIfNeeded(String artworkUrl) {
        if (isShuttingDown) return;
        try {
            final long artGen = nativePlayGeneration.get();
            final String artTrackGuard = activeTrackId != null ? activeTrackId : "";
            if (artworkUrl == null || artworkUrl.trim().isEmpty()) {
                loadedArtworkUrl = "";
                cachedArtworkBitmap = defaultLauncherBitmap;
                updateMediaSessionAndNotification();
                updateOutsideAppOverlay();
                return;
            }
            final String targetUrl = normalizeServiceArtworkResolution(artworkUrl);
            Bitmap memCached = artworkCache.get(targetUrl);
            if (memCached != null && !memCached.isRecycled()) {
                if (targetUrl.equals(loadedArtworkUrl) && cachedArtworkBitmap == memCached) {
                    return;
                }
                loadedArtworkUrl = targetUrl;
                cachedArtworkBitmap = memCached;
                updateMediaSessionAndNotification();
                updateOutsideAppOverlay();
                return;
            }
            if (targetUrl.equals(loadedArtworkUrl) && cachedArtworkBitmap != null && cachedArtworkBitmap != defaultLauncherBitmap) {
                return;
            }
            loadedArtworkUrl = targetUrl;
            cachedArtworkBitmap = defaultLauncherBitmap;
            updateMediaSessionAndNotification();
            updateOutsideAppOverlay();
            try {
                if (artworkExecutor.isShutdown() || isShuttingDown) return;
                artworkExecutor.execute(() -> {
                    if (isShuttingDown) return;
                    try {
                        Bitmap existing = artworkCache.get(targetUrl);
                        if (existing == null || existing.isRecycled()) {
                            existing = readArtworkFromDiskCache(targetUrl);
                        }
                        final Bitmap resolvedBitmap;
                        if (existing != null && !existing.isRecycled()) {
                            resolvedBitmap = existing;
                        } else {
                            resolvedBitmap = downloadBitmap(targetUrl);
                            if (resolvedBitmap != null && !resolvedBitmap.isRecycled() && !isShuttingDown) {
                                writeArtworkToDiskCache(targetUrl, resolvedBitmap);
                            }
                        }
                        if (resolvedBitmap == null || resolvedBitmap.isRecycled() || isShuttingDown) return;
                        artworkCache.put(targetUrl, resolvedBitmap);
                        mainHandler.post(() -> {
                            if (isShuttingDown) return;
                            try {
                                boolean genMatches = artGen == nativePlayGeneration.get();
                                boolean trackMatches = artTrackGuard.isEmpty() || TextUtils.equals(artTrackGuard, activeTrackId);
                                boolean urlMatches = targetUrl.equals(loadedArtworkUrl);
                                if (genMatches && trackMatches && urlMatches && !resolvedBitmap.isRecycled()) {
                                    loadedArtworkUrl = targetUrl;
                                    cachedArtworkBitmap = resolvedBitmap;
                                    updateMediaSessionAndNotification();
                                    updateOutsideAppOverlay();
                                }
                            } catch (Throwable ignored) {}
                        });
                    } catch (Throwable ignored) {}
                });
            } catch (Throwable ignored) {}
        } catch (Throwable ignored) {}
    }

    @Nullable
    private Bitmap downloadBitmap(String rawUrl) {
        if (isShuttingDown || Looper.myLooper() == Looper.getMainLooper() || !isValidStreamUrl(rawUrl)) {
            return null;
        }
        HttpURLConnection conn = null;
        try {
            URL url = new URL(rawUrl);
            conn = (HttpURLConnection) url.openConnection();
            activeHttpConnections.add(conn);
            conn.setConnectTimeout(HTTP_CONNECT_TIMEOUT_MS);
            conn.setReadTimeout(HTTP_READ_TIMEOUT_MS);
            conn.setInstanceFollowRedirects(true);
            conn.setUseCaches(true);
            conn.setRequestProperty("Connection", "Keep-Alive");
            conn.setRequestProperty("User-Agent", "Soundway-Android/4.6.6");
            int code = conn.getResponseCode();
            if (code < 200 || code >= 300 || isShuttingDown) {
                return null;
            }
            byte[] imageBytes;
            try (InputStream is = conn.getInputStream();
                 ByteArrayOutputStream baos = new ByteArrayOutputStream()) {
                byte[] buffer = new byte[8192];
                int read;
                int total = 0;
                final int maxBytes = 8 * 1024 * 1024;
                while ((read = is.read(buffer)) != -1) {
                    if (isShuttingDown) {
                        return null;
                    }
                    total += read;
                    if (total > maxBytes) {
                        return null;
                    }
                    baos.write(buffer, 0, read);
                }
                imageBytes = baos.toByteArray();
            }
            if (imageBytes.length == 0 || isShuttingDown) {
                return null;
            }
            return decodeSampledBitmapBytes(imageBytes);
        } catch (Throwable ignored) {
            return null;
        } finally {
            if (conn != null) {
                activeHttpConnections.remove(conn);
                try {
                    conn.disconnect();
                } catch (Throwable ignored) {}
            }
        }
    }

    private boolean requestAudioFocus() {
        if (audioManager == null) return false;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                if (audioFocusRequest == null) {
                    AudioAttributes attrs = new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                        .build();
                    audioFocusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                        .setAudioAttributes(attrs)
                        .setWillPauseWhenDucked(false)
                        .setAcceptsDelayedFocusGain(true)
                        .setOnAudioFocusChangeListener(audioFocusChangeListener)
                        .build();
                }
                int res = audioManager.requestAudioFocus(audioFocusRequest);
                return res == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
                    || res == AudioManager.AUDIOFOCUS_REQUEST_DELAYED;
            } else {
                return requestLegacyAudioFocus();
            }
        } catch (Throwable ignored) {
            return false;
        }
    }

    @SuppressWarnings("deprecation")
    private boolean requestLegacyAudioFocus() {
        int res = audioManager.requestAudioFocus(
            audioFocusChangeListener,
            AudioManager.STREAM_MUSIC,
            AudioManager.AUDIOFOCUS_GAIN
        );
        return res == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
    }

    private void abandonAudioFocus() {
        if (audioManager == null) return;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && audioFocusRequest != null) {
                audioManager.abandonAudioFocusRequest(audioFocusRequest);
            } else {
                abandonLegacyAudioFocus();
            }
        } catch (Throwable ignored) {}
    }

    @SuppressWarnings("deprecation")
    private void abandonLegacyAudioFocus() {
        audioManager.abandonAudioFocus(audioFocusChangeListener);
    }

    private void acquireLocks() {
        if (userExplicitlyPaused) {
            return;
        }
        try {
            if (wakeLock != null) {
                wakeLock.acquire(WAKE_LOCK_TIMEOUT_MS);
            }
        } catch (Throwable ignored) {}
        try {
            if (wifiLock != null) {
                boolean needWifi =
                    playbackWanted
                        || isPlaying
                        || isLoading
                        || isTransitioning
                        || waitingForNetwork
                        || (isScreenOff && playbackWanted)
                        || lastBufferedPercent < 85;
                if (isWifiNetworkActive() && needWifi) {
                    if (!wifiLock.isHeld()) {
                        wifiLock.acquire();
                    }
                } else if (wifiLock.isHeld()) {
                    wifiLock.release();
                }
            }
        } catch (Throwable ignored) {}
    }

    private boolean isWifiNetworkActive() {
        try {
            ConnectivityManager cm = connectivityManager != null
                ? connectivityManager
                : (ConnectivityManager) getApplicationContext().getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return false;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                Network active = cm.getActiveNetwork();
                if (active == null) return false;
                NetworkCapabilities caps = cm.getNetworkCapabilities(active);
                return caps != null && caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI);
            }
            @SuppressWarnings("deprecation")
            android.net.NetworkInfo info = cm.getActiveNetworkInfo();
            return info != null && info.isConnected() && info.getType() == ConnectivityManager.TYPE_WIFI;
        } catch (Throwable ignored) {
            return false;
        }
    }

    private void releaseWifiLockOnly() {
        try {
            if (wifiLock != null && wifiLock.isHeld()) {
                wifiLock.release();
            }
        } catch (Throwable ignored) {}
    }

    private void releaseLocks() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
            }
        } catch (Throwable ignored) {}
        releaseWifiLockOnly();
    }

    private void stopForegroundAndSelf() {
        isPlaying = false;
        isLoading = false;
        playbackWanted = false;
        userExplicitlyPaused = true;
        waitingForNetwork = false;
        activeTrack = null;
        activeTrackId = "";
        currentTitle = "Soundway";
        cancelPrepareTimeout();
        cancelAdvanceTimeout();
        cancelVolumeRamp();
        cancelAutoCollapseTimer();
        autoCollapseHandler.removeCallbacksAndMessages(null);
        stopPositionTicker();
        stopGameWatchdog();
        releaseLocks();
        abandonAudioFocus();
        if (mediaSession != null) {
            try {
                mediaSession.setActive(false);
            } catch (Throwable ignored) {}
        }
        if (notificationManager != null) {
            try {
                notificationManager.cancel(NOTIFICATION_ID);
            } catch (Throwable ignored) {}
        }
        if (islandAnim != null) {
            try {
                islandAnim.cancel();
            } catch (Throwable ignored) {}
            islandAnim = null;
        }
        if (foregroundStarted) {
            try {
                ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
            } catch (Throwable ignored) {
                try {
                    stopForeground(true);
                } catch (Throwable ignored2) {}
            }
            foregroundStarted = false;
        }
        try {
            stopSelf();
        } catch (Throwable ignored) {}
    }

    private static String sanitizeServiceText(@Nullable String value, String fallback, int maxLen) {
        if (value == null) return fallback;
        String trimmed = value.trim();
        if (trimmed.isEmpty()) return fallback;
        return trimmed.length() > maxLen ? trimmed.substring(0, maxLen) : trimmed;
    }

    private static String sanitizeServiceArtworkUrl(@Nullable String value) {
        if (value == null) return "";
        String trimmed = value.trim();
        if (trimmed.isEmpty() || trimmed.length() > 2048) return "";
        String lower = trimmed.toLowerCase(Locale.ROOT);
        if (lower.startsWith("data:")) return "";
        return (lower.startsWith("https://") || lower.startsWith("http://")) ? trimmed : "";
    }

    private static boolean isValidStreamUrl(@Nullable String url) {
        if (url == null) return false;
        String trimmed = url.trim();
        return trimmed.startsWith("https://") || trimmed.startsWith("http://");
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return nativeBinder;
    }

    @Override
    public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        if (level >= TRIM_MEMORY_MODERATE || level >= TRIM_MEMORY_RUNNING_LOW) {
            releaseWarmIdlePlayerAsync();
            releasePrePreparedPlayerAsync();
        }
    }

    @Override
    public void onDestroy() {
        isShuttingDown = true;
        activeInstance = null;
        try {
            pendingPlaySlot.set(null);
            releaseWarmIdlePlayerAsync();
            releasePrePreparedPlayerAsync();
            cancelPrepareTimeout();
            cancelAdvanceTimeout();
            cancelVolumeRamp();
            cancelAutoCollapseTimer();
            autoCollapseHandler.removeCallbacksAndMessages(null);
            stopPositionTicker();
            stopGameWatchdog();
            unregisterScreenStateReceiver();
            unregisterNetworkCallbackSafely();
            userExplicitlyPaused = true;
            waitingForNetwork = false;
            activeTrack = null;
            abortAllNetworkOperations();
            stopNativeTakeoverPlayer();
            removeOutsideAppOverlay();
            releaseLocks();
            abandonAudioFocus();
            if (mediaSession != null) {
                try {
                    mediaSession.setActive(false);
                    mediaSession.release();
                } catch (Throwable ignored) {}
                mediaSession = null;
            }
            cancelStartVerification();
            cancelEmptyQueueHoldTimeout();
            mainHandler.removeCallbacksAndMessages(null);
            try {
                artworkExecutor.shutdownNow();
            } catch (Throwable ignored) {}
            try {
                playbackExecutor.shutdownNow();
            } catch (Throwable ignored) {}
            try {
                audioProxyExecutor.shutdownNow();
            } catch (Throwable ignored) {}
            try {
                socketKillerExecutor.shutdownNow();
            } catch (Throwable ignored) {}
            try {
                releaseExecutor.shutdownNow();
            } catch (Throwable ignored) {}
            try {
                artworkCache.evictAll();
            } catch (Throwable ignored) {}
        } catch (Throwable ignored) {}
        super.onDestroy();
    }
}
