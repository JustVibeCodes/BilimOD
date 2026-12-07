package com.bilim.mod;

import android.app.*;
import android.content.Context;
import android.content.pm.PackageManager;
import android.graphics.*;
import android.net.Uri;
import android.os.*;
import android.view.*;
import android.webkit.*;
import android.widget.Toast;
import java.io.*;
import java.nio.charset.StandardCharsets;

public class MainActivity extends Activity {
    private WebView webView;
    private boolean haptics = true;
    private String script = "";
    private static final String CH_ID = "bos_live";

    public class Bridge {
        @JavascriptInterface public void haptic(String t) {
            if (!haptics || webView == null) return;
            runOnUiThread(() -> webView.performHapticFeedback(
                "tap".equals(t) ? HapticFeedbackConstants.KEYBOARD_TAP :
                "heavy".equals(t) ? HapticFeedbackConstants.LONG_PRESS : HapticFeedbackConstants.CLOCK_TICK
            ));
        }
        @JavascriptInterface public void setHaptics(boolean on) { haptics = on; }
        @JavascriptInterface public void reload() { runOnUiThread(() -> { if (webView != null) webView.reload(); }); }
        @JavascriptInterface public void setKeepScreen(boolean on) {
            runOnUiThread(() -> {
                if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            });
        }
        @JavascriptInterface public void setStatusBar(String hex, boolean light) {
            runOnUiThread(() -> {
                try {
                    Window w = getWindow();
                    w.setStatusBarColor(Color.parseColor(hex));
                    int f = w.getDecorView().getSystemUiVisibility();
                    w.getDecorView().setSystemUiVisibility(light ? (f | View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR) : (f & ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR));
                } catch (Exception ignored) {}
            });
        }
        @JavascriptInterface public void setLiveNotif(String title, String text) {
            runOnUiThread(() -> {
                try {
                    NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
                    if (nm == null) return;
                    if (Build.VERSION.SDK_INT >= 26) {
                        NotificationChannel ch = new NotificationChannel(CH_ID, "Живой таймер уроков", NotificationManager.IMPORTANCE_LOW);
                        ch.setSound(null, null);
                        nm.createNotificationChannel(ch);
                    }
                    Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(MainActivity.this, CH_ID) : new Notification.Builder(MainActivity.this);
                    b.setSmallIcon(getApplicationInfo().icon).setContentTitle(title).setContentText(text).setOngoing(true).setOnlyAlertOnce(true);
                    nm.notify(777, b.build());
                } catch (Exception ignored) {}
            });
        }
        @JavascriptInterface public void clearLiveNotif() {
            runOnUiThread(() -> {
                try {
                    NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
                    if (nm != null) nm.cancel(777);
                } catch (Exception ignored) {}
            });
        }
    }

    private void setMaxHz() {
        try {
            Window w = getWindow();
            w.setFlags(WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED, WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED);
            if (Build.VERSION.SDK_INT >= 23) {
                Display d = getWindowManager().getDefaultDisplay();
                Display.Mode best = d.getMode();
                for (Display.Mode m : d.getSupportedModes()) if (m.getRefreshRate() > best.getRefreshRate()) best = m;
                WindowManager.LayoutParams lp = w.getAttributes();
                lp.preferredDisplayModeId = best.getModeId();
                lp.preferredRefreshRate = best.getRefreshRate();
                w.setAttributes(lp);
            }
        } catch (Exception ignored) {}
    }

    private String readAsset(String name) {
        StringBuilder sb = new StringBuilder();
        try (BufferedReader br = new BufferedReader(new InputStreamReader(getAssets().open(name), StandardCharsets.UTF_8))) {
            String l;
            while ((l = br.readLine()) != null) sb.append(l).append('\n');
        } catch (Exception e) { return ""; }
        return sb.toString();
    }

    private void inject() {
        if (webView != null && !script.isEmpty()) webView.evaluateJavascript(script, null);
    }

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        setMaxHz();
        getWindow().setStatusBarColor(Color.BLACK);

        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) {
            try { requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 101); } catch (Exception ignored) {}
        }

        script = readAsset("bilimos.js");
        webView = new WebView(this);
        webView.setBackgroundColor(Color.BLACK);
        webView.setLayerType(View.LAYER_TYPE_HARDWARE, null);
        setContentView(webView);

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(true);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);

        webView.addJavascriptInterface(new Bridge(), "BilimNative");
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true);

        webView.setDownloadListener((url, ua, cd, mime, len) -> {
            try {
                DownloadManager.Request r = new DownloadManager.Request(Uri.parse(url));
                r.setMimeType(mime);
                r.addRequestHeader("cookie", CookieManager.getInstance().getCookie(url));
                r.addRequestHeader("User-Agent", ua);
                r.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                String fn = URLUtil.guessFileName(url, cd, mime);
                r.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fn);
                ((DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE)).enqueue(r);
                Toast.makeText(this, "Загрузка: " + fn, Toast.LENGTH_SHORT).show();
            } catch (Exception e) { Toast.makeText(this, "Ошибка загрузки", Toast.LENGTH_SHORT).show(); }
        });

        webView.setWebChromeClient(new WebChromeClient());
        webView.setWebViewClient(new WebViewClient() {
            @Override public void onPageStarted(WebView v, String u, Bitmap f) { super.onPageStarted(v, u, f); inject(); }
            @Override public void onPageFinished(WebView v, String u) { super.onPageFinished(v, u); inject(); }
        });
        webView.loadUrl("https://www.bilimclass.kz/2026/summary-estimates?type=current");
    }

    private void superBack() { super.onBackPressed(); }

    @Override public void onBackPressed() {
        if (webView != null) {
            webView.evaluateJavascript("(function(){return window.__bosBack?window.__bosBack():false;})()", val -> {
                if ("true".equals(val)) return;
                runOnUiThread(() -> { if (webView.canGoBack()) webView.goBack(); else superBack(); });
            });
        } else super.onBackPressed();
    }
}
