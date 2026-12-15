package com.sounway.app;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.provider.Settings;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    private static final String KEY_BATTERY_OPT_PROMPTED = "battery_opt_prompted_v1";

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(MusicPlaybackPlugin.class);
        registerPlugin(SoundwayUpdaterPlugin.class);
        registerPlugin(SoundwayBackgroundPlugin.class);
        super.onCreate(savedInstanceState);
        try {
            configureWebViewAudioPlayback();
        } catch (Throwable ignored) {}
        try {
            maybeRequestBatteryOptimizationExemption();
        } catch (Throwable ignored) {}

        try {
            getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
                @Override
                public void handleOnBackPressed() {
                    try {
                        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                        if (webView != null) {
                            webView.evaluateJavascript(
                                "window.dispatchEvent(new CustomEvent('soundway:back'));",
                                null
                            );
                        } else {
                            moveTaskToBack(true);
                        }
                    } catch (Throwable ignored) {
                        try {
                            moveTaskToBack(true);
                        } catch (Throwable ignored2) {}
                    }
                }
            });
        } catch (Throwable ignored) {}
    }

    private void maybeRequestBatteryOptimizationExemption() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return;
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm == null || pm.isIgnoringBatteryOptimizations(getPackageName())) {
                return;
            }
            SharedPreferences prefs = getSharedPreferences(
                SoundwayBootReceiver.PREFS_NAME,
                Context.MODE_PRIVATE
            );
            if (prefs.getBoolean(KEY_BATTERY_OPT_PROMPTED, false)) {
                return;
            }
            prefs.edit().putBoolean(KEY_BATTERY_OPT_PROMPTED, true).apply();
            Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
            intent.setData(Uri.parse("package:" + getPackageName()));
            startActivity(intent);
        } catch (Throwable ignored) {}
    }

    @Override
    public void onStart() {
        super.onStart();
        configureWebViewAudioPlayback();
        notifyServiceForegroundState(true);
    }

    @Override
    public void onResume() {
        super.onResume();
        notifyServiceForegroundState(true);
        try {
            WebView webView = getBridge() != null ? getBridge().getWebView() : null;
            if (webView != null) {
                webView.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('soundway:resume'));",
                    null
                );
            }
        } catch (Throwable ignored) {}
    }

    @Override
    protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        notifyServiceForegroundState(false);
    }

    @Override
    public void onStop() {
        try {
            if (!isChangingConfigurations()) {
                notifyServiceForegroundState(false);
            }
        } catch (Throwable ignored) {}
        super.onStop();
    }

    @Override
    public void onDestroy() {
        try {
            if (isFinishing() && MusicPlaybackService.isServiceRunningOrActive()) {
                stopService(new Intent(this, MusicPlaybackService.class));
            }
        } catch (Throwable ignored) {}
        super.onDestroy();
    }

    private void notifyServiceForegroundState(boolean inForeground) {
        try {
            if (!MusicPlaybackService.isServiceRunningOrActive()) {
                return;
            }
            Intent intent = new Intent(this, MusicPlaybackService.class);
            intent.setAction(
                inForeground
                    ? MusicPlaybackService.ACTION_APP_FOREGROUNDED
                    : MusicPlaybackService.ACTION_APP_BACKGROUNDED
            );
            intent.putExtra(MusicPlaybackService.EXTRA_APP_FOREGROUND, inForeground);
            startService(intent);
        } catch (Throwable ignored) {}
    }

    private void configureWebViewAudioPlayback() {
        try {
            if (getBridge() == null) return;
            WebView webView = getBridge().getWebView();
            if (webView == null) return;
            webView.setVerticalScrollBarEnabled(false);
            webView.setHorizontalScrollBarEnabled(false);
            WebSettings settings = webView.getSettings();
            if (settings != null) {
                settings.setMediaPlaybackRequiresUserGesture(false);
            }
        } catch (Throwable ignored) {}
    }
}
