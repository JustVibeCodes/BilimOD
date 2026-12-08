package com.bilim.mod;

import android.app.*;
import android.appwidget.AppWidgetManager;
import android.content.*;
import android.content.pm.PackageManager;
import android.graphics.*;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.*;
import android.view.*;
import android.webkit.*;
import android.widget.Toast;
import org.json.JSONObject;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public class MainActivity extends Activity {
    private static final Pattern YEAR_PATTERN = Pattern.compile("bilimclass\\.kz/(\\d{4})(?:/|\\?|$)");
    private static final Pattern ASSET_PATTERN = Pattern.compile(".*\\.(js|css|png|jpg|jpeg|gif|svg|woff2?|ttf|ico|webp|mp4|webm|map)(\\?.*)?$", Pattern.CASE_INSENSITIVE);

    private WebView wv;
    private boolean hap = true;
    private String js = "";
    private ValueCallback<Uri[]> fCb;

    private void enableHighRefreshRate() {
        try {
            Display d = (Build.VERSION.SDK_INT >= 30) ? getDisplay() : getWindowManager().getDefaultDisplay();
            if (d == null) return;
            Display.Mode cur = d.getMode();
            Display.Mode best = cur;
            for (Display.Mode m : d.getSupportedModes()) {
                if (m.getPhysicalWidth() == cur.getPhysicalWidth()
                    && m.getPhysicalHeight() == cur.getPhysicalHeight()
                    && m.getRefreshRate() > best.getRefreshRate()) {
                    best = m;
                }
            }
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            lp.preferredDisplayModeId = best.getModeId();
            lp.preferredRefreshRate = best.getRefreshRate();
            getWindow().setAttributes(lp);
        } catch (Exception ignored) {}
    }

    private void vib(String t) {
        if (!hap) return;
        try {
            Vibrator v = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
            if (v != null && v.hasVibrator()) {
                AudioAttributes aa = new AudioAttributes.Builder()
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION).build();
                VibrationEffect ef = "ok".equals(t)
                    ? VibrationEffect.createWaveform(new long[]{0, 12, 32, 18}, new int[]{0, 165, 0, 235}, -1)
                    : VibrationEffect.createOneShot("heavy".equals(t) ? 30 : 12, "heavy".equals(t) ? 240 : 165);
                v.vibrate(ef, aa);
            }
        } catch (Exception ignored) {}
    }

    private void applySystemBars(String hex, boolean light) {
        try {
            Window w = getWindow();
            w.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
            int col = Color.parseColor(hex);
            w.setStatusBarColor(col);
            w.setNavigationBarColor(col);
            if (Build.VERSION.SDK_INT >= 30) {
                WindowInsetsController ic = w.getInsetsController();
                if (ic != null) {
                    int mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                        | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                    ic.setSystemBarsAppearance(light ? mask : 0, mask);
                }
            } else {
                int f = w.getDecorView().getSystemUiVisibility();
                int lf = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                w.getDecorView().setSystemUiVisibility(light ? (f | lf) : (f & ~lf));
            }
        } catch (Exception ignored) {}
    }

    public class Bridge {
        @JavascriptInterface public void haptic(String t) { runOnUiThread(() -> vib(t)); }
        @JavascriptInterface public void setHaptics(boolean on) { hap = on; }
        @JavascriptInterface public void reload() { runOnUiThread(() -> { if (wv != null) wv.reload(); }); }
        @JavascriptInterface public void loadUrl(String u) {
            if (u == null || u.isEmpty()) return;
            runOnUiThread(() -> { if (wv != null) wv.loadUrl(u); });
        }
        @JavascriptInterface public void copyText(String txt) {
            runOnUiThread(() -> {
                try {
                    ClipboardManager cm = (ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
                    if (cm != null) cm.setPrimaryClip(ClipData.newPlainText("BilimOS", txt != null ? txt : ""));
                } catch (Exception ignored) {}
            });
        }
        @JavascriptInterface public void openExt(String u) {
            if (u == null || u.isEmpty()) return;
            runOnUiThread(() -> {
                try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(u))); }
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
            runOnUiThread(() -> applySystemBars(hex != null ? hex : "#05070B", light));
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
                .putString("ttJson", ttJson != null ? ttJson : "{}")
                .putString("avg", avg != null ? avg : "—")
                .putInt("c5", c5)
                .putInt("c4", c4)
                .putString("gpa", gpa != null ? gpa : "—")
                .putString("qLabel", qLabel != null ? qLabel : "BILIMOS")
                .putString("style", style != null ? style : "glass")
                .putString("accent", accent != null ? accent : "#38BDF8")
                .putBoolean("showAvg", showAvg)
                .apply();
            runOnUiThread(() -> {
                try { BilimWidgetProvider.updateAll(MainActivity.this); } catch (Exception ignored) {}
            });
        }
        @JavascriptInterface public void addWidget() {
            runOnUiThread(() -> {
                boolean sent = false;
                try {
                    AppWidgetManager m = AppWidgetManager.getInstance(MainActivity.this);
                    if (m != null && m.isRequestPinAppWidgetSupported()) {
                        Intent cb = new Intent(MainActivity.this, BilimWidgetProvider.class);
                        cb.setAction(AppWidgetManager.ACTION_APPWIDGET_UPDATE);
                        PendingIntent pi = PendingIntent.getBroadcast(
                            MainActivity.this, 17, cb,
                            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                        );
                        sent = m.requestPinAppWidget(new ComponentName(MainActivity.this, BilimWidgetProvider.class), null, pi);
                    }
                } catch (Exception ignored) {}
                Toast.makeText(MainActivity.this,
                    sent ? "Подтверди добавление виджета на рабочий стол" : "Зажми рабочий стол → Виджеты → BilimOS",
                    Toast.LENGTH_LONG).show();
            });
        }
        @JavascriptInterface public void setNotif(String ti, String tx) {
            runOnUiThread(() -> {
                try {
                    if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) return;
                    NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
                    if (nm == null) return;
                    NotificationChannel c = new NotificationChannel("bos_live", "Таймер уроков", NotificationManager.IMPORTANCE_LOW);
                    c.setSound(null, null);
                    nm.createNotificationChannel(c);
                    Intent it = new Intent(MainActivity.this, MainActivity.class);
                    it.setAction(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
                    it.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
                    PendingIntent pi = PendingIntent.getActivity(MainActivity.this, 77, it, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
                    Notification n = new Notification.Builder(MainActivity.this, "bos_live")
                        .setSmallIcon(R.drawable.ic_notif)
                        .setContentTitle(ti != null ? ti : "BilimOS")
                        .setContentText(tx != null ? tx : "")
                        .setContentIntent(pi)
                        .setOngoing(true)
                        .setOnlyAlertOnce(true)
                        .build();
                    nm.notify(777, n);
                } catch (Exception ignored) {}
            });
        }
        @JavascriptInterface public void clearNotif() {
            runOnUiThread(() -> {
                try {
                    NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
                    if (nm != null) nm.cancel(777);
                } catch (Exception ignored) {}
            });
        }
    }

    private String readJs() {
        StringBuilder sb = new StringBuilder();
        try (BufferedReader br = new BufferedReader(new InputStreamReader(getAssets().open("bilimos.js"), StandardCharsets.UTF_8))) {
            String l;
            while ((l = br.readLine()) != null) sb.append(l).append('\n');
        } catch (Exception e) { return ""; }
        return sb.toString();
    }

    private void rememberYear(String u) {
        if (u == null || !u.contains("bilimclass.kz/")) return;
        Matcher m = YEAR_PATTERN.matcher(u);
        if (m.find()) {
            getSharedPreferences("bos_prefs", MODE_PRIVATE).edit().putString("year", m.group(1)).apply();
        }
    }

    private void injectIfBilim(String u) {
        if (wv != null && !js.isEmpty() && u != null && u.contains("bilimclass.kz")) {
            rememberYear(u);
            wv.evaluateJavascript(js, null);
        }
    }

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        getWindow().setFlags(WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED, WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED);
        enableHighRefreshRate();
        applySystemBars("#05070B", false);

        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) {
            try { requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 101); } catch (Exception ignored) {}
        }

        WebView.setWebContentsDebuggingEnabled(true);
        js = readJs();
        wv = new WebView(this);
        wv.setLayerType(View.LAYER_TYPE_HARDWARE, null);
        wv.setOverScrollMode(View.OVER_SCROLL_NEVER);
        wv.setBackgroundColor(Color.parseColor("#05070B"));
        wv.setFocusable(true);
        wv.setFocusableInTouchMode(true);
        wv.requestFocusFromTouch();
        setContentView(wv);

        WebSettings s = wv.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(true);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        String ua = s.getUserAgentString();
        if (ua != null) s.setUserAgentString(ua.replace("; wv", "").replaceAll("Version/\\d+\\.\\d+\\s*", ""));

        wv.addJavascriptInterface(new Bridge(), "BilimNative");
        CookieManager cm = CookieManager.getInstance();
        cm.setAcceptCookie(true);
        cm.setAcceptThirdPartyCookies(wv, true);

        wv.setDownloadListener((u, uaStr, cd, m, len) -> {
            try {
                if (u == null || (!u.startsWith("http://") && !u.startsWith("https://"))) {
                    Toast.makeText(this, "Неподдерживаемая ссылка", Toast.LENGTH_SHORT).show();
                    return;
                }
                DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
                if (dm == null) return;
                DownloadManager.Request r = new DownloadManager.Request(Uri.parse(u));
                if (m != null && !m.isEmpty()) r.setMimeType(m);
                String ck = cm.getCookie(u);
                if (ck != null && !ck.isEmpty()) r.addRequestHeader("cookie", ck);
                if (uaStr != null && !uaStr.isEmpty()) r.addRequestHeader("User-Agent", uaStr);
                r.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                String fn = URLUtil.guessFileName(u, cd, m);
                r.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fn);
                dm.enqueue(r);
                Toast.makeText(this, "Загрузка: " + fn, Toast.LENGTH_SHORT).show();
            } catch (Exception e) { Toast.makeText(this, "Ошибка загрузки", Toast.LENGTH_SHORT).show(); }
        });

        wv.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (fCb != null) fCb.onReceiveValue(null);
                fCb = cb;
                try {
                    Intent i = p != null ? p.createIntent() : new Intent(Intent.ACTION_GET_CONTENT).setType("image/*");
                    startActivityForResult(Intent.createChooser(i, "Выбери файл"), 202);
                    return true;
                } catch (Exception e) {
                    try {
                        Intent i = new Intent(Intent.ACTION_GET_CONTENT);
                        i.addCategory(Intent.CATEGORY_OPENABLE);
                        i.setType("*/*");
                        startActivityForResult(Intent.createChooser(i, "Выбери файл"), 202);
                        return true;
                    } catch (Exception ex) { fCb = null; return false; }
                }
            }
        });

        wv.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
                if (req == null || req.getUrl() == null) return false;
                String scheme = req.getUrl().getScheme();
                if (scheme != null && !"http".equalsIgnoreCase(scheme) && !"https".equalsIgnoreCase(scheme)) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, req.getUrl())); } catch (Exception ignored) {}
                    return true;
                }
                return false;
            }
            @Override public void onPageStarted(WebView v, String u, Bitmap f) { super.onPageStarted(v, u, f); injectIfBilim(u); }
            @Override public void onPageCommitVisible(WebView v, String u) { super.onPageCommitVisible(v, u); injectIfBilim(u); }
            @Override public void onPageFinished(WebView v, String u) { super.onPageFinished(v, u); cm.flush(); injectIfBilim(u); }
            @Override public void onLoadResource(WebView v, String u) {
                super.onLoadResource(v, u);
                if (u != null && u.contains("bilimclass.kz")
                    && (u.contains("/diary") || u.contains("/schedule") || u.contains("/lesson") || u.contains("/timetable") || u.contains("/subjects"))
                    && !ASSET_PATTERN.matcher(u).matches()) {
                    final String safeJs = "window.__bosHintUrl&&window.__bosHintUrl(" + JSONObject.quote(u) + ")";
                    v.post(() -> { if (wv != null) wv.evaluateJavascript(safeJs, null); });
                }
            }
            @Override public void onReceivedError(WebView v, WebResourceRequest req, WebResourceError err) {
                if (req != null && req.isForMainFrame() && err != null) {
                    String reqUrl = req.getUrl() != null ? req.getUrl().toString() : "";
                    if (reqUrl.contains("/offline")) return;
                    int c = err.getErrorCode();
                    if (c == ERROR_HOST_LOOKUP || c == ERROR_CONNECT || c == ERROR_TIMEOUT || c == ERROR_IO) {
                        v.loadDataWithBaseURL("https://www.bilimclass.kz/offline",
                            "<!doctype html><html><body style='margin:0;background:#05070B'></body></html>",
                            "text/html", "UTF-8", null);
                    }
                }
            }
        });

        String yr = getSharedPreferences("bos_prefs", MODE_PRIVATE).getString("year", "2026");
        wv.loadUrl("https://www.bilimclass.kz/" + yr + "/summary-estimates?type=current");
    }

    @Override protected void onPause() {
        super.onPause();
        try { CookieManager.getInstance().flush(); } catch (Exception ignored) {}
    }

    @Override protected void onResume() {
        super.onResume();
        enableHighRefreshRate();
        try { BilimWidgetProvider.updateAll(this); } catch (Exception ignored) {}
        if (wv != null) wv.evaluateJavascript("window.__bosResume&&window.__bosResume()", null);
    }

    @Override protected void onDestroy() {
        if (fCb != null) {
            fCb.onReceiveValue(null);
            fCb = null;
        }
        if (wv != null) {
            try {
                wv.stopLoading();
                wv.destroy();
            } catch (Exception ignored) {}
            wv = null;
        }
        super.onDestroy();
    }

    @Override protected void onActivityResult(int rq, int rs, Intent d) {
        if (rq == 202 && fCb != null) {
            Uri[] res = WebChromeClient.FileChooserParams.parseResult(rs, d);
            if (res == null && rs == RESULT_OK && d != null) {
                if (d.getClipData() != null && d.getClipData().getItemCount() > 0) {
                    int cnt = d.getClipData().getItemCount();
                    res = new Uri[cnt];
                    for (int i = 0; i < cnt; i++) res[i] = d.getClipData().getItemAt(i).getUri();
                } else if (d.getData() != null) {
                    res = new Uri[]{d.getData()};
                }
            }
            fCb.onReceiveValue(res);
            fCb = null;
        }
        super.onActivityResult(rq, rs, d);
    }

    private void superBack() {
        if (!isFinishing()) super.onBackPressed();
    }

    @Override public void onBackPressed() {
        if (wv != null) {
            wv.evaluateJavascript("(function(){return window.__bosBack?window.__bosBack():false;})()", val -> {
                if (!"true".equals(val)) {
                    runOnUiThread(() -> {
                        if (wv != null && wv.canGoBack()) wv.goBack();
                        else superBack();
                    });
                }
            });
        } else {
            superBack();
        }
    }
}
