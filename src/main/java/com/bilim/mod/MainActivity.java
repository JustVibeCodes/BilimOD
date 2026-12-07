package com.bilim.mod;

import android.app.*;
import android.appwidget.AppWidgetManager;
import android.content.*;
import android.content.pm.PackageManager;
import android.graphics.*;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.*;
import android.provider.Settings;
import android.view.*;
import android.webkit.*;
import android.widget.Toast;
import java.io.*;
import java.nio.charset.StandardCharsets;

public class MainActivity extends Activity {
    private WebView wv;
    private boolean hap = true;
    private String js = "";
    private ValueCallback<Uri[]> fCb;

    private void vib(String t) {
        if (!hap) return;
        try {
            Vibrator v = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
            if (v != null && v.hasVibrator()) {
                AudioAttributes aa = new AudioAttributes.Builder()
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION).build();
                if (Build.VERSION.SDK_INT >= 26) {
                    VibrationEffect ef = "ok".equals(t)
                        ? VibrationEffect.createWaveform(new long[]{0, 16, 40, 24}, new int[]{0, 175, 0, 255}, -1)
                        : VibrationEffect.createOneShot("heavy".equals(t) ? 36 : ("tap".equals(t) ? 20 : 12), "heavy".equals(t) ? 255 : 195);
                    v.vibrate(ef, aa);
                    return;
                }
                v.vibrate("heavy".equals(t) ? 34 : 16);
                return;
            }
            if (wv != null) wv.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY, HapticFeedbackConstants.FLAG_IGNORE_VIEW_SETTING);
        } catch (Exception ignored) {}
    }

    public class Bridge {
        @JavascriptInterface public void haptic(String t) { runOnUiThread(() -> vib(t)); }
        @JavascriptInterface public void setHaptics(boolean on) { hap = on; }
        @JavascriptInterface public void reload() { runOnUiThread(() -> { if (wv != null) wv.reload(); }); }
        @JavascriptInterface public void loadUrl(String u) { runOnUiThread(() -> { if (wv != null) wv.loadUrl(u); }); }
        @JavascriptInterface public void copyText(String txt) {
            runOnUiThread(() -> {
                try {
                    ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                    if (cm != null) cm.setPrimaryClip(ClipData.newPlainText("BilimOS", txt));
                } catch (Exception ignored) {}
            });
        }
        @JavascriptInterface public void openExt(String u) {
            runOnUiThread(() -> {
                try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(u))); }
                catch (Exception e) { Toast.makeText(MainActivity.this, "@amirchekih", Toast.LENGTH_SHORT).show(); }
            });
        }
        @JavascriptInterface public void openAppSettings() {
            runOnUiThread(() -> {
                try { startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()))); }
                catch (Exception ignored) {}
            });
        }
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
        @JavascriptInterface public boolean hasWidget() {
            try {
                int[] ids = AppWidgetManager.getInstance(MainActivity.this)
                    .getAppWidgetIds(new ComponentName(MainActivity.this, BilimWidgetProvider.class));
                return ids != null && ids.length > 0;
            } catch (Exception e) { return false; }
        }
        @JavascriptInterface public void syncWidget(String ttJson, String avg, int c5, int c4, String gpa, String qLabel, String style, String accent, boolean showAvg) {
            getSharedPreferences("bos_widget", MODE_PRIVATE).edit()
                .putString("ttJson", ttJson).putString("avg", avg).putInt("c5", c5).putInt("c4", c4)
                .putString("gpa", gpa).putString("qLabel", qLabel).putString("style", style)
                .putString("accent", accent).putBoolean("showAvg", showAvg).commit();
            runOnUiThread(() -> {
                BilimWidgetProvider.updateAll(MainActivity.this);
                try {
                    AppWidgetManager awm = AppWidgetManager.getInstance(MainActivity.this);
                    int[] ids = awm.getAppWidgetIds(new ComponentName(MainActivity.this, BilimWidgetProvider.class));
                    if (ids != null && ids.length > 0) {
                        Intent upd = new Intent(MainActivity.this, BilimWidgetProvider.class);
                        upd.setAction(AppWidgetManager.ACTION_APPWIDGET_UPDATE);
                        upd.putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids);
                        sendBroadcast(upd);
                    }
                } catch (Exception ignored) {}
            });
        }
        @JavascriptInterface public void pinWidget() {
            runOnUiThread(() -> {
                boolean sent = false;
                try {
                    if (Build.VERSION.SDK_INT >= 26) {
                        AppWidgetManager m = AppWidgetManager.getInstance(MainActivity.this);
                        if (m != null && m.isRequestPinAppWidgetSupported()) {
                            Intent cb = new Intent(MainActivity.this, BilimWidgetProvider.class);
                            int fl = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
                            PendingIntent pi = PendingIntent.getBroadcast(MainActivity.this, 14, cb, fl);
                            sent = m.requestPinAppWidget(new ComponentName(MainActivity.this, BilimWidgetProvider.class), null, pi);
                        }
                    }
                } catch (Exception ignored) {}
                Toast.makeText(MainActivity.this,
                    sent ? "Если окно не вылезло: зажми рабочий стол → Виджеты → BilimOS" : "Зажми рабочий стол → Виджеты → BilimOS",
                    Toast.LENGTH_LONG).show();
            });
        }
        @JavascriptInterface public void setNotif(String ti, String tx) {
            runOnUiThread(() -> {
                try {
                    NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
                    if (nm == null) return;
                    if (Build.VERSION.SDK_INT >= 26) {
                        NotificationChannel c = new NotificationChannel("bos_live", "Таймер уроков", NotificationManager.IMPORTANCE_LOW);
                        c.setSound(null, null); nm.createNotificationChannel(c);
                    }
                    Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(MainActivity.this, "bos_live") : new Notification.Builder(MainActivity.this);
                    nm.notify(777, b.setSmallIcon(getApplicationInfo().icon).setContentTitle(ti).setContentText(tx).setOngoing(true).setOnlyAlertOnce(true).build());
                } catch (Exception ignored) {}
            });
        }
        @JavascriptInterface public void clearNotif() {
            runOnUiThread(() -> { try { ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).cancel(777); } catch (Exception ignored) {} });
        }
    }

    private void maxHz() {
        try {
            Window w = getWindow();
            w.setFlags(WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED, WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED);
            if (Build.VERSION.SDK_INT >= 23) {
                Display d = getWindowManager().getDefaultDisplay();
                Display.Mode best = d.getMode();
                for (Display.Mode m : d.getSupportedModes()) if (m.getRefreshRate() > best.getRefreshRate()) best = m;
                WindowManager.LayoutParams lp = w.getAttributes();
                lp.preferredDisplayModeId = best.getModeId(); lp.preferredRefreshRate = best.getRefreshRate();
                w.setAttributes(lp);
            }
        } catch (Exception ignored) {}
    }

    private String readJs() {
        StringBuilder sb = new StringBuilder();
        try (BufferedReader br = new BufferedReader(new InputStreamReader(getAssets().open("bilimos.js"), StandardCharsets.UTF_8))) {
            String l; while ((l = br.readLine()) != null) sb.append(l).append('\n');
        } catch (Exception e) { return ""; }
        return sb.toString();
    }

    private void inject() { if (wv != null && !js.isEmpty()) wv.evaluateJavascript(js, null); }

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        maxHz();
        getWindow().setStatusBarColor(Color.BLACK);
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) {
            try { requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 101); } catch (Exception ignored) {}
        }
        js = readJs();
        wv = new WebView(this);
        wv.setBackgroundColor(Color.BLACK);
        wv.setLayerType(View.LAYER_TYPE_HARDWARE, null);
        setContentView(wv);

        WebSettings s = wv.getSettings();
        s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true); s.setDatabaseEnabled(true);
        s.setAllowFileAccess(true); s.setUseWideViewPort(true); s.setLoadWithOverviewMode(true);
        s.setMediaPlaybackRequiresUserGesture(false); s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        String ua = s.getUserAgentString();
        if (ua != null) s.setUserAgentString(ua.replace("; wv", "").replaceAll("Version/\\d+\\.\\d+\\s*", ""));

        wv.addJavascriptInterface(new Bridge(), "BilimNative");
        CookieManager cm = CookieManager.getInstance();
        cm.setAcceptCookie(true);
        cm.setAcceptThirdPartyCookies(wv, true);

        wv.setDownloadListener((u, uaStr, cd, m, len) -> {
            try {
                DownloadManager.Request r = new DownloadManager.Request(Uri.parse(u));
                r.setMimeType(m); r.addRequestHeader("cookie", cm.getCookie(u)); r.addRequestHeader("User-Agent", uaStr);
                r.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                String fn = URLUtil.guessFileName(u, cd, m);
                r.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fn);
                ((DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE)).enqueue(r);
                Toast.makeText(this, "Загрузка: " + fn, Toast.LENGTH_SHORT).show();
            } catch (Exception e) { Toast.makeText(this, "Ошибка загрузки", Toast.LENGTH_SHORT).show(); }
        });

        wv.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (fCb != null) fCb.onReceiveValue(null);
                fCb = cb;
                try {
                    Intent i = new Intent(Intent.ACTION_GET_CONTENT); i.addCategory(Intent.CATEGORY_OPENABLE); i.setType("image/*");
                    startActivityForResult(Intent.createChooser(i, "Выбери фон"), 202); return true;
                } catch (Exception e) { fCb = null; return false; }
            }
        });
        wv.setWebViewClient(new WebViewClient() {
            @Override public void onPageStarted(WebView v, String u, Bitmap f) { super.onPageStarted(v, u, f); inject(); }
            @Override public void onPageFinished(WebView v, String u) { super.onPageFinished(v, u); cm.flush(); inject(); }
        });
        wv.loadUrl("https://www.bilimclass.kz/2026/summary-estimates?type=current");
    }

    @Override protected void onResume() {
        super.onResume();
        BilimWidgetProvider.updateAll(this);
        if (wv != null) wv.evaluateJavascript("window.__bosResume&&window.__bosResume()", null);
    }

    @Override protected void onActivityResult(int rq, int rs, Intent d) {
        if (rq == 202 && fCb != null) { fCb.onReceiveValue(rs == RESULT_OK && d != null && d.getData() != null ? new Uri[]{d.getData()} : null); fCb = null; }
        super.onActivityResult(rq, rs, d);
    }

    private void superBack() { super.onBackPressed(); }
    @Override public void onBackPressed() {
        if (wv != null) wv.evaluateJavascript("(function(){return window.__bosBack?window.__bosBack():false;})()", val -> {
            if (!"true".equals(val)) runOnUiThread(() -> { if (wv.canGoBack()) wv.goBack(); else superBack(); });
        }); else super.onBackPressed();
    }
}
