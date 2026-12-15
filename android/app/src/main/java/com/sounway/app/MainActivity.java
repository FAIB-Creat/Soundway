package com.sounway.app;

import android.content.Intent;
import android.os.Bundle;
import android.util.Log;
import android.view.View;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    private static final String TAG_BOOT = "SoundwayBoot";

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(MusicPlaybackPlugin.class);
        registerPlugin(SoundwayUpdaterPlugin.class);
        registerPlugin(SoundwayBackgroundPlugin.class);
        super.onCreate(savedInstanceState);
        try {
            configureWebViewAudioPlayback();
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
                    } catch (Throwable t) {
                        Log.e(TAG_BOOT, "Startup guard", t);
                        try {
                            moveTaskToBack(true);
                        } catch (Throwable ignored2) {}
                    }
                }
            });
        } catch (Throwable t) {
            Log.e(TAG_BOOT, "Startup guard", t);
        }
    }

    @Override
    public void onStart() {
        super.onStart();
        try {
            if (getBridge() != null && getBridge().getWebView() != null) {
                getBridge().getWebView().onResume();
            }
        } catch (Throwable ignored) {}
        try {
            configureWebViewAudioPlayback();
            notifyServiceForegroundState(true);
        } catch (Throwable t) {
            Log.e(TAG_BOOT, "Startup guard", t);
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        try {
            configureWebViewAudioPlayback();
            notifyServiceForegroundState(true);
            WebView webView = getBridge() != null ? getBridge().getWebView() : null;
            if (webView != null) {
                webView.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('soundway:resume'));",
                    null
                );
            }
        } catch (Throwable t) {
            Log.e(TAG_BOOT, "Startup guard", t);
        }
    }

    @Override
    public void onPause() {
        super.onPause();
        try {
            // Keep lifecycle hook guarded against bridge teardown races.
        } catch (Throwable t) {
            Log.e(TAG_BOOT, "Startup guard", t);
        }
    }

    @Override
    protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        try {
            notifyServiceForegroundState(false);
        } catch (Throwable t) {
            Log.e(TAG_BOOT, "Startup guard", t);
        }
    }

    @Override
    public void onStop() {
        try {
            if (!isChangingConfigurations()) {
                notifyServiceForegroundState(false);
            }
        } catch (Throwable t) {
            Log.e(TAG_BOOT, "Startup guard", t);
        }
        try {
            if (!isFinishing() && getBridge() != null && getBridge().getWebView() != null) {
                getBridge().getWebView().onPause();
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
        } catch (Throwable t) {
            Log.e(TAG_BOOT, "Startup guard", t);
        }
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
        } catch (Throwable t) {
            Log.e(TAG_BOOT, "Startup guard", t);
        }
    }

    private void configureWebViewAudioPlayback() {
        try {
            if (getBridge() == null) return;
            WebView webView = getBridge().getWebView();
            if (webView == null) return;
            webView.setVerticalScrollBarEnabled(false);
            webView.setHorizontalScrollBarEnabled(false);
            webView.setLayerType(View.LAYER_TYPE_HARDWARE, null);
            WebSettings settings = webView.getSettings();
            if (settings != null) {
                settings.setMediaPlaybackRequiresUserGesture(false);
                settings.setCacheMode(WebSettings.LOAD_DEFAULT);
            }
        } catch (Throwable ignored) {}
    }
}
