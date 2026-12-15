package com.sounway.app;

import android.content.Intent;
import android.os.Bundle;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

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

    private void notifyServiceForegroundState(boolean inForeground) {
        try {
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
