package com.bilim.mod;

import android.app.Activity;
import android.app.DownloadManager;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Environment;
import android.view.HapticFeedbackConstants;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.URLUtil;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

public class MainActivity extends Activity {
    private WebView webView;
    private boolean hapticsEnabled = true;

    public class NativeBridge {
        @JavascriptInterface
        public void haptic(String type) {
            if (!hapticsEnabled || webView == null) return;
            runOnUiThread(() -> {
                int code = HapticFeedbackConstants.CLOCK_TICK;
                if ("tap".equals(type)) code = HapticFeedbackConstants.KEYBOARD_TAP;
                else if ("heavy".equals(type)) code = HapticFeedbackConstants.LONG_PRESS;
                webView.performHapticFeedback(code, HapticFeedbackConstants.FLAG_IGNORE_GLOBAL_SETTING);
            });
        }

        @JavascriptInterface
        public void setHapticsEnabled(boolean enable) {
            hapticsEnabled = enable;
        }

        @JavascriptInterface
        public void toast(String msg) {
            runOnUiThread(() -> Toast.makeText(MainActivity.this, msg, Toast.LENGTH_SHORT).show());
        }

        @JavascriptInterface
        public void setStatusBar(String hexColor, boolean isLight) {
            runOnUiThread(() -> {
                try {
                    Window w = getWindow();
                    w.setStatusBarColor(Color.parseColor(hexColor));
                    int flags = w.getDecorView().getSystemUiVisibility();
                    if (isLight) {
                        flags |= android.view.View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                    } else {
                        flags &= ~android.view.View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                    }
                    w.getDecorView().setSystemUiVisibility(flags);
                } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public void setKeepScreenOn(boolean enable) {
            runOnUiThread(() -> {
                if (enable) {
                    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                } else {
                    getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                }
            });
        }

        @JavascriptInterface
        public void navigate(String url) {
            runOnUiThread(() -> {
                if (webView != null) webView.loadUrl(url);
            });
        }

        @JavascriptInterface
        public void reload() {
            runOnUiThread(() -> {
                if (webView != null) webView.reload();
            });
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        getWindow().setStatusBarColor(Color.parseColor("#000000"));

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#000000"));
        setContentView(webView);

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(true);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);

        webView.addJavascriptInterface(new NativeBridge(), "BilimNative");

        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true);

        webView.setDownloadListener((url, userAgent, contentDisposition, mimeType, contentLength) -> {
            try {
                DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
                req.setMimeType(mimeType);
                req.addRequestHeader("cookie", CookieManager.getInstance().getCookie(url));
                req.addRequestHeader("User-Agent", userAgent);
                req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                String fileName = URLUtil.guessFileName(url, contentDisposition, mimeType);
                req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fileName);
                DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
                dm.enqueue(req);
                Toast.makeText(this, "Загрузка: " + fileName, Toast.LENGTH_SHORT).show();
            } catch (Exception e) {
                Toast.makeText(this, "Не удалось скачать файл", Toast.LENGTH_SHORT).show();
            }
        });

        webView.setWebChromeClient(new WebChromeClient());
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageStarted(WebView view, String url, Bitmap favicon) {
                super.onPageStarted(view, url, favicon);
                injectHooks();
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                injectHooks();
                injectApp();
            }
        });

        webView.loadUrl("https://www.bilimclass.kz/2026/summary-estimates?type=current");
    }

    private void injectHooks() {
        String hookJs = """
            (function() {
                if (window.__bosHookedV4) return;
                window.__bosHookedV4 = true;

                try {
                    window.__bosStore = JSON.parse(localStorage.getItem('bos_store_v4') || '{"subjects":{},"marks":{},"urls":[],"updatedAt":0}');
                } catch (e) {
                    window.__bosStore = { subjects: {}, marks: {}, urls: [], updatedAt: 0 };
                }

                function saveStore(showNotify) {
                    window.__bosStore.updatedAt = Date.now();
                    try { localStorage.setItem('bos_store_v4', JSON.stringify(window.__bosStore)); } catch (e) {}
                    if (window.__bosOnData) window.__bosOnData(showNotify);
                }

                function ingest(url, data) {
                    if (!data || typeof data !== 'object') return;
                    let changed = false;
                    let gotMarks = false;

                    if (url.includes('/diary/quarter') && !window.__bosStore.urls.includes(url)) {
                        window.__bosStore.urls.push(url);
                        if (window.__bosStore.urls.length > 20) window.__bosStore.urls.shift();
                    }

                    // 1. Массив предметов и расписания СОР/СОЧ из /diary/quarter
                    if (url.includes('/diary/quarter') && Array.isArray(data.data)) {
                        data.data.forEach(item => {
                            if (!item || !item.subjectId) return;
                            const id = String(item.subjectId);
                            const prev = window.__bosStore.subjects[id] || { scheduledSorMax: [], scheduledSochMax: [] };
                            const sorMax = [];
                            const sochMax = [];
                            if (Array.isArray(item.schedules)) {
                                item.schedules.forEach(sc => {
                                    if (sc.type === 'sor' && sc.markMax) sorMax.push(Number(sc.markMax));
                                    if (sc.type === 'soch' && sc.markMax) sochMax.push(Number(sc.markMax));
                                });
                            }
                            window.__bosStore.subjects[id] = {
                                id: id,
                                name: item.subjectName || prev.name || ('Предмет ' + id),
                                finalScore: item.finalScore || prev.finalScore || '',
                                periodType: item.periodType || prev.periodType || 'quarter',
                                scoreType: item.scoreType || prev.scoreType || 'mark',
                                scheduledSorMax: sorMax.length ? sorMax : prev.scheduledSorMax,
                                scheduledSochMax: sochMax.length ? sochMax : prev.scheduledSochMax
                            };
                            changed = true;
                        });
                    }

                    // 2. Список предметов из /subjects
                    if (url.includes('/subjects') && Array.isArray(data.data)) {
                        data.data.forEach(item => {
                            const id = String(item.subjectId || item.id || '');
                            const name = item.subjectName || item.name || '';
                            if (id && name) {
                                if (!window.__bosStore.subjects[id]) {
                                    window.__bosStore.subjects[id] = {
                                        id: id,
                                        name: name,
                                        finalScore: '',
                                        periodType: 'quarter',
                                        scoreType: 'mark',
                                        scheduledSorMax: [],
                                        scheduledSochMax: []
                                    };
                                    changed = true;
                                } else if (!window.__bosStore.subjects[id].name) {
                                    window.__bosStore.subjects[id].name = name;
                                    changed = true;
                                }
                            }
                        });
                    }

                    // 3. Словарь оценок и посещаемости из /diary/quarter
                    if (url.includes('/diary/quarter') && data.data && !Array.isArray(data.data)) {
                        const keys = Object.keys(data.data);
                        if (keys.length > 0) {
                            keys.forEach(uuid => {
                                const row = data.data[uuid];
                                if (row && typeof row === 'object') {
                                    window.__bosStore.marks[uuid] = row;
                                    changed = true;
                                    gotMarks = true;
                                }
                            });
                        }
                    }

                    if (changed) saveStore(gotMarks);
                }

                const origOpen = XMLHttpRequest.prototype.open;
                const origSend = XMLHttpRequest.prototype.send;
                XMLHttpRequest.prototype.open = function(method, url) {
                    this.__bosUrl = String(url || '');
                    return origOpen.apply(this, arguments);
                };
                XMLHttpRequest.prototype.send = function() {
                    this.addEventListener('load', function() {
                        if (this.__bosUrl.includes('bilimclass.kz')) {
                            try {
                                const json = JSON.parse(this.responseText);
                                ingest(this.__bosUrl, json);
                            } catch (e) {}
                        }
                    });
                    return origSend.apply(this, arguments);
                };

                const origFetch = window.fetch;
                window.fetch = function(input, init) {
                    const reqUrl = typeof input === 'string' ? input : (input && input.url ? input.url : '');
                    return origFetch.apply(this, arguments).then(res => {
                        if (reqUrl.includes('bilimclass.kz')) {
                            res.clone().json().then(json => ingest(reqUrl, json)).catch(() => {});
                        }
                        return res;
                    });
                };
            })();
        """;
        webView.evaluateJavascript(hookJs, null);
    }

    private void injectApp() {
        String appJs = """
            (function() {
                if (window.__bosAppMountedV4 || !document.body) return;
                window.__bosAppMountedV4 = true;

                // Отключаем случайный зум
                let vp = document.querySelector('meta[name="viewport"]');
                if (!vp) {
                    vp = document.createElement('meta');
                    vp.name = 'viewport';
                    document.head.appendChild(vp);
                }
                vp.content = 'width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no';

                const THEMES = {
                    ios_dark: {
                        name: 'iOS Dark', sub: 'Глубокий OLED', light: false,
                        bg: '#000000', surface: '#121214', surface2: '#1C1C1E', surface3: '#2C2C2E',
                        glass: 'rgba(22, 22, 26, 0.78)', border: 'rgba(255, 255, 255, 0.09)',
                        text: '#F5F5F7', muted: '#8E8E93',
                        accent: '#0A84FF', accentSoft: 'rgba(10, 132, 255, 0.16)',
                        green: '#30D158', orange: '#FF9F0A', red: '#FF453A',
                        dotBg: 'rgba(255, 255, 255, 0.08)'
                    },
                    pixel_sage: {
                        name: 'Pixel Sage', sub: 'Material You', light: false,
                        bg: '#0E120F', surface: '#161C18', surface2: '#1F2722', surface3: '#2A342E',
                        glass: 'rgba(22, 28, 24, 0.82)', border: 'rgba(196, 238, 208, 0.10)',
                        text: '#E6EFE8', muted: '#8F9E94',
                        accent: '#8DD6A3', accentSoft: 'rgba(141, 214, 163, 0.16)',
                        green: '#8DD6A3', orange: '#F2C17D', red: '#F28B82',
                        dotBg: 'rgba(141, 214, 163, 0.12)'
                    },
                    pixel_slate: {
                        name: 'Pixel Slate', sub: 'Material Blue', light: false,
                        bg: '#0F131A', surface: '#171C26', surface2: '#202735', surface3: '#2B3447',
                        glass: 'rgba(23, 28, 38, 0.82)', border: 'rgba(168, 199, 250, 0.10)',
                        text: '#E8EDF7', muted: '#8D98AD',
                        accent: '#A8C7FA', accentSoft: 'rgba(168, 199, 250, 0.16)',
                        green: '#7BD88F', orange: '#F7C97E', red: '#F28B82',
                        dotBg: 'rgba(168, 199, 250, 0.12)'
                    },
                    nothing: {
                        name: 'Nothing Dot', sub: 'Монохром', light: false,
                        bg: '#000000', surface: '#101010', surface2: '#1A1A1A', surface3: '#262626',
                        glass: 'rgba(16, 16, 16, 0.84)', border: 'rgba(255, 255, 255, 0.12)',
                        text: '#FFFFFF', muted: '#8A8A8A',
                        accent: '#D71921', accentSoft: 'rgba(215, 25, 33, 0.18)',
                        green: '#FFFFFF', orange: '#B8B8B8', red: '#D71921',
                        dotBg: 'rgba(255, 255, 255, 0.14)'
                    },
                    ios_light: {
                        name: 'iOS Paper', sub: 'Светлая', light: true,
                        bg: '#F2F2F7', surface: '#FFFFFF', surface2: '#EFEFF4', surface3: '#E5E5EA',
                        glass: 'rgba(255, 255, 255, 0.82)', border: 'rgba(0, 0, 0, 0.07)',
                        text: '#1C1C1E', muted: '#6E6E73',
                        accent: '#007AFF', accentSoft: 'rgba(0, 122, 255, 0.12)',
                        green: '#34C759', orange: '#FF9500', red: '#FF3B30',
                        dotBg: 'rgba(0, 0, 0, 0.08)'
                    }
                };

                const ICONS = {
                    home: '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5L12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9.5"/></svg>',
                    grades: '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="12" width="4" height="9" rx="1"/><rect x="10" y="7" width="4" height="14" rx="1"/><rect x="17" y="3" width="4" height="18" rx="1"/></svg>',
                    study: '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15.5 14"/></svg>',
                    settings: '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09c-.66 0-1.25.4-1.51 1z"/></svg>',
                    sync: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/></svg>',
                    globe: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8"/><path d="M3.6 15h16.8"/><path d="M12 3a14 14 0 0 0 0 18"/><path d="M12 3a14 14 0 0 1 0 18"/></svg>',
                    close: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>',
                    chev: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>',
                    plus: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
                    check: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>',
                    bone: '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path d="M17.5 3a2.5 2.5 0 0 0-2.1 3.85L6.85 15.4A2.5 2.5 0 1 0 5.5 20a2.5 2.5 0 0 0 3.1-1.45l8.55-8.55A2.5 2.5 0 1 0 17.5 3z"/></svg>',
                    edit: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>'
                };

                // Цифровой пиксельный пёсель (SVG 16x14)
                function renderPixelDogSVG(mood) {
                    const eyes = mood === 'happy' || mood === 'eating'
                        ? '<rect x="5" y="4" width="2" height="1" fill="var(--bg)"/><rect x="10" y="4" width="2" height="1" fill="var(--bg)"/>'
                        : mood === 'sleepy'
                            ? '<rect x="5" y="5" width="2" height="1" fill="var(--bg)"/><rect x="10" y="5" width="2" height="1" fill="var(--bg)"/>'
                            : '<rect x="5" y="4" width="1" height="2" fill="var(--bg)"/><rect x="10" y="4" width="1" height="2" fill="var(--bg)"/>';

                    const blush = mood === 'happy' || mood === 'eating'
                        ? '<rect x="4" y="6" width="1" height="1" fill="var(--accent)"/><rect x="11" y="6" width="1" height="1" fill="var(--accent)"/>'
                        : '';

                    const mouth = mood === 'eating'
                        ? '<rect x="7" y="6" width="2" height="2" fill="var(--accent)"/>'
                        : '<rect x="7" y="6" width="2" height="1" fill="var(--bg)"/>';

                    const zzz = mood === 'sleepy'
                        ? '<text x="13" y="3" fill="var(--muted)" font-size="3" font-family="monospace" font-weight="bold">z</text>'
                        : '';

                    return `
                        <svg class="dog-svg mood-${mood}" width="78" height="68" viewBox="0 0 16 14" shape-rendering="crispEdges">
                            <!-- Хвост -->
                            <g class="dog-tail">
                                <rect x="1" y="6" width="1" height="2" fill="var(--text)"/>
                                <rect x="2" y="7" width="1" height="2" fill="var(--text)"/>
                            </g>
                            <!-- Уши -->
                            <g class="dog-ears">
                                <rect x="3" y="1" width="2" height="3" fill="var(--text)"/>
                                <rect x="11" y="1" width="2" height="3" fill="var(--text)"/>
                                <rect x="4" y="2" width="1" height="1" fill="var(--accent)"/>
                                <rect x="11" y="2" width="1" height="1" fill="var(--accent)"/>
                            </g>
                            <!-- Голова -->
                            <rect x="4" y="2" width="8" height="6" fill="var(--text)"/>
                            <rect x="3" y="3" width="10" height="4" fill="var(--text)"/>
                            <!-- Глаза и морда -->
                            ${eyes}
                            ${blush}
                            ${mouth}
                            <!-- Ошейник -->
                            <rect x="4" y="8" width="8" height="1" fill="var(--accent)"/>
                            <!-- Тело -->
                            <rect x="3" y="9" width="9" height="3" fill="var(--text)"/>
                            <rect x="5" y="10" width="5" height="2" fill="var(--surface2)" opacity="0.25"/>
                            <!-- Лапы -->
                            <rect x="3" y="12" width="2" height="2" fill="var(--text)"/>
                            <rect x="6" y="12" width="2" height="2" fill="var(--text)"/>
                            <rect x="10" y="12" width="2" height="2" fill="var(--text)"/>
                            ${zzz}
                        </svg>
                    `;
                }

                const style = document.createElement('style');
                style.textContent = `
                    :root {
                        --bg: #000000;
                        --surface: #121214;
                        --surface2: #1C1C1E;
                        --surface3: #2C2C2E;
                        --glass: rgba(22, 22, 26, 0.78);
                        --border: rgba(255, 255, 255, 0.09);
                        --text: #F5F5F7;
                        --muted: #8E8E93;
                        --accent: #0A84FF;
                        --accent-soft: rgba(10, 132, 255, 0.16);
                        --green: #30D158;
                        --orange: #FF9F0A;
                        --red: #FF453A;
                        --dot-bg: rgba(255, 255, 255, 0.08);
                        --spring: cubic-bezier(0.22, 1, 0.36, 1);
                        --ios-ease: cubic-bezier(0.32, 0.72, 0, 1);
                    }

                    #bos-app {
                        position: fixed;
                        inset: 0;
                        background: var(--bg);
                        color: var(--text);
                        font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Google Sans", Roboto, sans-serif;
                        z-index: 2147483640;
                        display: flex;
                        flex-direction: column;
                        overscroll-behavior: none;
                        -webkit-tap-highlight-color: transparent;
                        font-variant-numeric: tabular-nums;
                        transition: opacity 0.3s var(--ios-ease), transform 0.35s var(--spring);
                    }
                    #bos-app.minimized {
                        opacity: 0;
                        pointer-events: none;
                        transform: scale(0.96) translateY(12px);
                    }

                    /* Плавающая кнопка возврата из оригинального сайта */
                    #bos-fab-back {
                        position: fixed;
                        bottom: 20px;
                        right: 16px;
                        background: var(--surface2);
                        color: var(--text);
                        border: 1px solid var(--border);
                        border-radius: 999px;
                        padding: 12px 18px;
                        font-family: inherit;
                        font-size: 13px;
                        font-weight: 700;
                        display: none;
                        align-items: center;
                        gap: 8px;
                        box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
                        z-index: 2147483645;
                        transition: transform 0.2s var(--spring);
                    }
                    #bos-fab-back.show { display: flex; animation: popIn 0.3s var(--spring); }
                    #bos-fab-back:active { transform: scale(0.94); }
                    .fab-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--accent); }

                    /* Шапка */
                    .bos-header {
                        padding: 14px 18px 12px;
                        display: flex;
                        justify-content: space-between;
                        align-items: center;
                        background: var(--bg);
                        position: sticky;
                        top: 0;
                        z-index: 10;
                    }
                    .bos-h-title {
                        font-size: 26px;
                        font-weight: 800;
                        letter-spacing: -0.035em;
                        line-height: 1.1;
                    }
                    .bos-h-sub {
                        font-size: 12px;
                        color: var(--muted);
                        font-weight: 500;
                        margin-top: 2px;
                    }
                    .bos-h-btns { display: flex; gap: 8px; }
                    .bos-circle-btn {
                        width: 38px;
                        height: 38px;
                        border-radius: 50%;
                        background: var(--surface2);
                        border: 1px solid var(--border);
                        color: var(--text);
                        display: flex;
                        align-items: center;
                        justify-content: center;
                        transition: transform 0.18s var(--spring), background 0.2s;
                    }
                    .bos-circle-btn:active { transform: scale(0.9); background: var(--surface3); }
                    .bos-circle-btn.spin svg { animation: spin360 0.8s linear infinite; }
                    @keyframes spin360 { to { transform: rotate(360deg); } }

                    /* Основной скролл */
                    .bos-main {
                        flex: 1;
                        overflow-y: auto;
                        padding: 4px 16px 104px;
                        -webkit-overflow-scrolling: touch;
                    }
                    .bos-page { display: none; }
                    .bos-page.active { display: block; animation: pageSlide 0.32s var(--spring); }
                    @keyframes pageSlide {
                        from { opacity: 0; transform: translateY(14px) scale(0.99); }
                        to { opacity: 1; transform: translateY(0) scale(1); }
                    }
                    @keyframes popIn {
                        from { opacity: 0; transform: scale(0.88); }
                        to { opacity: 1; transform: scale(1); }
                    }

                    /* Карточки */
                    .card {
                        background: var(--surface);
                        border: 1px solid var(--border);
                        border-radius: 24px;
                        padding: 16px;
                        margin-bottom: 12px;
                        transition: transform 0.2s var(--spring), background 0.2s;
                    }
                    .card-tap:active { transform: scale(0.975); background: var(--surface2); }

                    .sec-label {
                        font-size: 13px;
                        font-weight: 700;
                        color: var(--muted);
                        letter-spacing: -0.01em;
                        margin: 18px 6px 8px;
                        display: flex;
                        justify-content: space-between;
                        align-items: center;
                    }

                    /* Карточка цифрового пса */
                    .pet-card {
                        background: var(--surface);
                        border: 1px solid var(--border);
                        border-radius: 26px;
                        padding: 16px;
                        margin-bottom: 12px;
                        position: relative;
                        overflow: hidden;
                    }
                    .pet-stage {
                        background-color: var(--surface2);
                        background-image: radial-gradient(var(--dot-bg) 1.2px, transparent 1.2px);
                        background-size: 10px 10px;
                        border-radius: 20px;
                        padding: 14px 16px;
                        display: flex;
                        align-items: center;
                        justify-content: space-between;
                        gap: 14px;
                        position: relative;
                        overflow: hidden;
                        border: 1px solid var(--border);
                    }
                    .dog-wrap {
                        position: relative;
                        width: 84px;
                        height: 76px;
                        display: flex;
                        align-items: center;
                        justify-content: center;
                        flex-shrink: 0;
                        cursor: pointer;
                    }
                    .dog-svg {
                        animation: dogIdle 2.2s ease-in-out infinite;
                        transform-origin: bottom center;
                    }
                    .dog-svg.mood-happy { animation: dogBounce 0.7s var(--spring) infinite; }
                    .dog-svg.mood-eating { animation: dogChomp 0.35s ease-in-out infinite; }
                    .dog-svg.mood-sleepy { animation: dogSleep 3.4s ease-in-out infinite; }
                    .dog-tail { transform-origin: 2px 8px; animation: tailWag 0.6s ease-in-out infinite alternate; }
                    @keyframes dogIdle { 0%, 100% { transform: translateY(0) scaleY(1); } 50% { transform: translateY(-2px) scaleY(1.03); } }
                    @keyframes dogBounce { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-6px); } }
                    @keyframes dogChomp { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.08, 0.94); } }
                    @keyframes dogSleep { 0%, 100% { transform: scaleY(1); opacity: 0.92; } 50% { transform: scaleY(0.95); opacity: 0.8; } }
                    @keyframes tailWag { from { transform: rotate(-10deg); } to { transform: rotate(16deg); } }

                    .pet-float {
                        position: absolute;
                        top: 4px;
                        right: 6px;
                        font-size: 12px;
                        font-weight: 800;
                        color: var(--accent);
                        pointer-events: none;
                        animation: floatUp 0.9s var(--spring) forwards;
                    }
                    @keyframes floatUp {
                        0% { opacity: 0; transform: translateY(8px) scale(0.8); }
                        25% { opacity: 1; transform: translateY(0) scale(1.05); }
                        100% { opacity: 0; transform: translateY(-22px) scale(0.95); }
                    }

                    .pet-bar-track {
                        height: 6px;
                        background: var(--surface3);
                        border-radius: 99px;
                        overflow: hidden;
                        margin-top: 6px;
                    }
                    .pet-bar-fill {
                        height: 100%;
                        border-radius: 99px;
                        background: var(--accent);
                        transition: width 0.55s var(--spring);
                    }
                    .pet-actions {
                        display: grid;
                        grid-template-columns: repeat(3, 1fr);
                        gap: 8px;
                        margin-top: 12px;
                    }
                    .treat-btn {
                        background: var(--surface2);
                        border: 1px solid var(--border);
                        color: var(--text);
                        border-radius: 16px;
                        padding: 10px 8px;
                        text-align: left;
                        transition: transform 0.16s var(--spring), border-color 0.2s;
                    }
                    .treat-btn:active { transform: scale(0.95); }
                    .treat-btn.has-stock { border-color: var(--accent); background: var(--accent-soft); }
                    .treat-btn:disabled { opacity: 0.45; }

                    /* Bento Grid */
                    .bento {
                        display: grid;
                        grid-template-columns: 1fr 1fr;
                        gap: 10px;
                        margin-bottom: 12px;
                    }
                    .bento .card { margin-bottom: 0; border-radius: 24px; padding: 15px; }

                    /* Segmented Control (iOS стиль) */
                    .seg-wrap {
                        background: var(--surface2);
                        border-radius: 14px;
                        padding: 3px;
                        display: flex;
                        gap: 2px;
                        margin-bottom: 12px;
                    }
                    .seg-btn {
                        flex: 1;
                        background: transparent;
                        border: none;
                        color: var(--muted);
                        padding: 8px 4px;
                        border-radius: 11px;
                        font-size: 12px;
                        font-weight: 700;
                        transition: all 0.25s var(--spring);
                    }
                    .seg-btn.active {
                        background: var(--surface);
                        color: var(--text);
                        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.18);
                    }

                    /* Пилюли фильтров */
                    .pills-row {
                        display: flex;
                        gap: 7px;
                        overflow-x: auto;
                        padding-bottom: 10px;
                        scrollbar-width: none;
                    }
                    .pills-row::-webkit-scrollbar { display: none; }
                    .pill {
                        background: var(--surface);
                        border: 1px solid var(--border);
                        color: var(--muted);
                        padding: 7px 14px;
                        border-radius: 999px;
                        font-size: 12px;
                        font-weight: 600;
                        white-space: nowrap;
                        transition: all 0.22s var(--spring);
                    }
                    .pill.active {
                        background: var(--text);
                        color: var(--bg);
                        border-color: var(--text);
                    }

                    /* Карточка предмета */
                    .subj-item {
                        background: var(--surface);
                        border: 1px solid var(--border);
                        border-radius: 22px;
                        padding: 14px 16px;
                        margin-bottom: 9px;
                        display: flex;
                        align-items: center;
                        justify-content: space-between;
                        gap: 12px;
                        transition: transform 0.18s var(--spring), background 0.18s;
                        animation: cardRise 0.35s var(--spring) backwards;
                    }
                    .subj-item:active { transform: scale(0.975); background: var(--surface2); }
                    @keyframes cardRise {
                        from { opacity: 0; transform: translateY(10px); }
                        to { opacity: 1; transform: translateY(0); }
                    }
                    .micro-tag {
                        display: inline-block;
                        font-size: 11px;
                        font-weight: 600;
                        padding: 3px 8px;
                        border-radius: 8px;
                        background: var(--surface2);
                        color: var(--muted);
                        margin-right: 5px;
                    }

                    /* Нижняя панель навигации (iOS / Pixel Floating Pill) */
                    .bos-dock {
                        position: fixed;
                        bottom: 14px;
                        left: 16px;
                        right: 16px;
                        background: var(--glass);
                        backdrop-filter: blur(26px) saturate(180%);
                        -webkit-backdrop-filter: blur(26px) saturate(180%);
                        border: 1px solid var(--border);
                        border-radius: 28px;
                        padding: 6px;
                        display: grid;
                        grid-template-columns: repeat(4, 1fr);
                        gap: 4px;
                        box-shadow: 0 12px 34px rgba(0, 0, 0, 0.28);
                        z-index: 2147483642;
                    }
                    .dock-btn {
                        background: transparent;
                        border: none;
                        color: var(--muted);
                        padding: 8px 4px;
                        border-radius: 22px;
                        display: flex;
                        flex-direction: column;
                        align-items: center;
                        gap: 3px;
                        font-size: 10px;
                        font-weight: 700;
                        transition: all 0.24s var(--spring);
                    }
                    .dock-btn.active {
                        background: var(--accent-soft);
                        color: var(--accent);
                    }
                    .dock-btn:active { transform: scale(0.92); }

                    /* Модальная шторка (iOS Sheet) */
                    #bos-sheet-backdrop {
                        display: none;
                        position: fixed;
                        inset: 0;
                        background: rgba(0, 0, 0, 0.56);
                        backdrop-filter: blur(6px);
                        -webkit-backdrop-filter: blur(6px);
                        z-index: 2147483646;
                        align-items: flex-end;
                    }
                    #bos-sheet-backdrop.open { display: flex; animation: fadeBg 0.24s ease; }
                    @keyframes fadeBg { from { opacity: 0; } to { opacity: 1; } }

                    .bos-sheet {
                        width: 100%;
                        max-height: 90vh;
                        overflow-y: auto;
                        background: var(--bg);
                        border-top: 1px solid var(--border);
                        border-top-left-radius: 30px;
                        border-top-right-radius: 30px;
                        padding: 10px 18px 34px;
                        box-sizing: border-box;
                        animation: sheetUp 0.36s var(--ios-ease);
                    }
                    @keyframes sheetUp {
                        from { transform: translateY(100%); }
                        to { transform: translateY(0); }
                    }
                    .sheet-handle {
                        width: 38px;
                        height: 4px;
                        border-radius: 99px;
                        background: var(--surface3);
                        margin: 0 auto 14px;
                    }

                    /* Элементы управления */
                    .btn-primary {
                        width: 100%;
                        background: var(--accent);
                        color: #fff;
                        border: none;
                        padding: 13px 16px;
                        border-radius: 16px;
                        font-size: 14px;
                        font-weight: 700;
                        transition: transform 0.16s var(--spring), opacity 0.2s;
                    }
                    .btn-primary:active { transform: scale(0.97); opacity: 0.9; }

                    .btn-soft {
                        background: var(--surface2);
                        border: 1px solid var(--border);
                        color: var(--text);
                        padding: 10px 12px;
                        border-radius: 14px;
                        font-size: 13px;
                        font-weight: 700;
                        transition: transform 0.15s var(--spring), background 0.15s;
                    }
                    .btn-soft:active { transform: scale(0.95); background: var(--surface3); }

                    .inp {
                        width: 100%;
                        background: var(--surface2);
                        border: 1px solid var(--border);
                        color: var(--text);
                        padding: 11px 14px;
                        border-radius: 14px;
                        font-size: 14px;
                        box-sizing: border-box;
                        outline: none;
                        font-family: inherit;
                    }
                    .inp:focus { border-color: var(--accent); }

                    /* iOS Switch */
                    .ios-switch {
                        width: 48px;
                        height: 28px;
                        border-radius: 99px;
                        background: var(--surface3);
                        position: relative;
                        transition: background 0.25s var(--spring);
                        flex-shrink: 0;
                    }
                    .ios-switch.on { background: var(--green); }
                    .ios-switch::after {
                        content: '';
                        position: absolute;
                        top: 3px;
                        left: 3px;
                        width: 22px;
                        height: 22px;
                        border-radius: 50%;
                        background: #fff;
                        box-shadow: 0 2px 6px rgba(0,0,0,0.25);
                        transition: transform 0.28s var(--spring);
                    }
                    .ios-switch.on::after { transform: translateX(20px); }

                    /* Калькулятор */
                    .calc-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
                    .calc-key {
                        background: var(--surface2);
                        border: none;
                        color: var(--text);
                        height: 48px;
                        border-radius: 16px;
                        font-size: 17px;
                        font-weight: 700;
                        transition: transform 0.12s var(--spring), background 0.12s;
                    }
                    .calc-key:active { transform: scale(0.92); background: var(--surface3); }
                    .calc-key.op { background: var(--accent-soft); color: var(--accent); }
                    .calc-key.eq { background: var(--accent); color: #fff; }

                    /* Тост внутри приложения */
                    #bos-toast {
                        position: fixed;
                        top: 16px;
                        left: 50%;
                        transform: translateX(-50%) translateY(-80px);
                        background: var(--surface2);
                        color: var(--text);
                        border: 1px solid var(--border);
                        padding: 10px 16px;
                        border-radius: 999px;
                        font-size: 13px;
                        font-weight: 700;
                        box-shadow: 0 10px 28px rgba(0,0,0,0.35);
                        z-index: 2147483647;
                        transition: transform 0.35s var(--spring), opacity 0.3s;
                        opacity: 0;
                        pointer-events: none;
                        white-space: nowrap;
                    }
                    #bos-toast.show { transform: translateX(-50%) translateY(0); opacity: 1; }
                `;
                document.head.appendChild(style);

                // Элементы интерфейса
                const toastEl = document.createElement('div');
                toastEl.id = 'bos-toast';
                document.body.appendChild(toastEl);

                let toastTm;
                function showToast(msg) {
                    toastEl.textContent = msg;
                    toastEl.classList.add('show');
                    clearTimeout(toastTm);
                    toastTm = setTimeout(() => toastEl.classList.remove('show'), 2300);
                }

                const fabBack = document.createElement('button');
                fabBack.id = 'bos-fab-back';
                fabBack.innerHTML = '<span class="fab-dot"></span><span>В BilimOS</span>';
                document.body.appendChild(fabBack);

                const app = document.createElement('div');
                app.id = 'bos-app';
                app.innerHTML = `
                    <div class="bos-header">
                        <div>
                            <div class="bos-h-title" id="hdr-title">Обзор</div>
                            <div class="bos-h-sub" id="hdr-sub">BilimClass</div>
                        </div>
                        <div class="bos-h-btns">
                            <button class="bos-circle-btn" id="btn-sync" title="Синхронизация">${ICONS.sync}</button>
                            <button class="bos-circle-btn" id="btn-web" title="Оригинальный сайт">${ICONS.globe}</button>
                        </div>
                    </div>

                    <div class="bos-main">
                        <!-- 1. ОБЗОР -->
                        <div class="bos-page active" id="pg-home">
                            <div id="sync-banner"></div>
                            <div id="pet-container"></div>

                            <div class="bento">
                                <div class="card">
                                    <div style="font-size:12px;font-weight:600;color:var(--muted);">Средний балл</div>
                                    <div id="home-avg" style="font-size:30px;font-weight:800;letter-spacing:-0.03em;margin:6px 0 4px;">—</div>
                                    <div id="home-counts" style="font-size:11px;color:var(--muted);font-weight:600;">Нет данных</div>
                                </div>
                                <div class="card">
                                    <div style="font-size:12px;font-weight:600;color:var(--muted);">Посещаемость</div>
                                    <div id="home-att-pct" style="font-size:30px;font-weight:800;letter-spacing:-0.03em;margin:6px 0 4px;">—</div>
                                    <div id="home-att-sub" style="font-size:11px;color:var(--muted);font-weight:600;">Уроков: 0</div>
                                </div>
                            </div>

                            <div class="sec-label"><span>В зоне внимания</span></div>
                            <div id="home-radar"></div>

                            <div class="sec-label"><span>Последние оценки</span></div>
                            <div id="home-recent"></div>
                        </div>

                        <!-- 2. ОЦЕНКИ -->
                        <div class="bos-page" id="pg-grades">
                            <div class="seg-wrap" id="q-seg">
                                <button class="seg-btn" data-q="1">1 ч.</button>
                                <button class="seg-btn" data-q="2">2 ч.</button>
                                <button class="seg-btn" data-q="3">3 ч.</button>
                                <button class="seg-btn" data-q="4">4 ч.</button>
                                <button class="seg-btn" data-q="all">Все</button>
                            </div>
                            <div class="pills-row" id="g-filters">
                                <button class="pill active" data-f="all">Все предметы</button>
                                <button class="pill" data-f="risk">На грани 5 / 4</button>
                                <button class="pill" data-f="sort-desc">Сначала выше</button>
                                <button class="pill" data-f="sort-asc">Сначала ниже</button>
                            </div>
                            <div id="grades-list"></div>
                        </div>

                        <!-- 3. УЧЁБА -->
                        <div class="bos-page" id="pg-study">
                            <div class="card">
                                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
                                    <div>
                                        <div style="font-size:16px;font-weight:800;">Фокус-таймер</div>
                                        <div style="font-size:12px;color:var(--muted);">Для подготовки и этюда</div>
                                    </div>
                                    <div id="tm-ring-box"></div>
                                </div>
                                <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:7px;">
                                    <button class="btn-soft" data-min="25">25 м</button>
                                    <button class="btn-soft" data-min="45">45 м</button>
                                    <button class="btn-soft" data-min="60">60 м</button>
                                    <button class="btn-soft" id="tm-stop" style="color:var(--red);">Сброс</button>
                                </div>
                            </div>

                            <div class="card">
                                <div style="font-size:16px;font-weight:800;margin-bottom:10px;">Домашние задания</div>
                                <select class="inp" id="hw-subj" style="margin-bottom:8px;">
                                    <option value="Общее">Любой предмет</option>
                                </select>
                                <div style="display:flex;gap:8px;margin-bottom:12px;">
                                    <input class="inp" id="hw-inp" placeholder="Например: Алгебра №142">
                                    <button class="btn-primary" id="hw-add" style="width:48px;padding:0;display:flex;align-items:center;justify-content:center;flex-shrink:0;">${ICONS.plus}</button>
                                </div>
                                <div id="hw-list"></div>
                            </div>

                            <div class="card">
                                <div style="font-size:16px;font-weight:800;margin-bottom:10px;">Калькулятор</div>
                                <div id="calc-disp" style="background:var(--surface2);border-radius:16px;padding:12px 16px;text-align:right;font-size:26px;font-weight:800;margin-bottom:10px;overflow:hidden;text-overflow:ellipsis;">0</div>
                                <div class="calc-grid" id="calc-keys">
                                    <button class="calc-key" style="color:var(--red);">C</button>
                                    <button class="calc-key">←</button>
                                    <button class="calc-key op">/</button>
                                    <button class="calc-key op">*</button>
                                    <button class="calc-key">7</button><button class="calc-key">8</button><button class="calc-key">9</button><button class="calc-key op">-</button>
                                    <button class="calc-key">4</button><button class="calc-key">5</button><button class="calc-key">6</button><button class="calc-key op">+</button>
                                    <button class="calc-key">1</button><button class="calc-key">2</button><button class="calc-key">3</button><button class="calc-key eq" style="grid-row:span 2;height:100%;">=</button>
                                    <button class="calc-key" style="grid-column:span 2;">0</button><button class="calc-key">.</button>
                                </div>
                            </div>
                        </div>

                        <!-- 4. СТИЛЬ И НАСТРОЙКИ -->
                        <div class="bos-page" id="pg-settings">
                            <div class="sec-label" style="margin-top:4px;"><span>Цветовая тема</span></div>
                            <div id="themes-list" style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:14px;"></div>

                            <div class="sec-label"><span>Система</span></div>
                            <div class="card" style="padding:6px 16px;">
                                <div class="set-row" id="row-wake" style="display:flex;justify-content:space-between;align-items:center;padding:12px 0;border-bottom:1px solid var(--border);">
                                    <div>
                                        <div style="font-size:14px;font-weight:700;">Не гасить экран</div>
                                        <div style="font-size:12px;color:var(--muted);">Удобно на уроках и при чтении</div>
                                    </div>
                                    <div class="ios-switch" id="sw-wake"></div>
                                </div>
                                <div class="set-row" id="row-haptic" style="display:flex;justify-content:space-between;align-items:center;padding:12px 0;border-bottom:1px solid var(--border);">
                                    <div>
                                        <div style="font-size:14px;font-weight:700;">Виброотклик (Haptics)</div>
                                        <div style="font-size:12px;color:var(--muted);">Тактильная отдача при нажатиях</div>
                                    </div>
                                    <div class="ios-switch on" id="sw-haptic"></div>
                                </div>
                                <div class="set-row" id="row-openweb" style="display:flex;justify-content:space-between;align-items:center;padding:13px 0;border-bottom:1px solid var(--border);cursor:pointer;">
                                    <div style="font-size:14px;font-weight:700;">Открыть оригинальный сайт</div>
                                    <span style="color:var(--muted);">${ICONS.chev}</span>
                                </div>
                                <div class="set-row" id="row-clear" style="display:flex;justify-content:space-between;align-items:center;padding:13px 0;cursor:pointer;">
                                    <div style="font-size:14px;font-weight:700;color:var(--red);">Очистить кэш оценок</div>
                                    <span style="color:var(--muted);">${ICONS.chev}</span>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div class="bos-dock">
                        <button class="dock-btn active" data-pg="home">${ICONS.home}<span>Обзор</span></button>
                        <button class="dock-btn" data-pg="grades">${ICONS.grades}<span>Оценки</span></button>
                        <button class="dock-btn" data-pg="study">${ICONS.study}<span>Учёба</span></button>
                        <button class="dock-btn" data-pg="settings">${ICONS.settings}<span>Стиль</span></button>
                    </div>
                `;
                document.body.appendChild(app);

                const sheetBg = document.createElement('div');
                sheetBg.id = 'bos-sheet-backdrop';
                sheetBg.innerHTML = '<div class="bos-sheet" id="bos-sheet-content"></div>';
                document.body.appendChild(sheetBg);
                sheetBg.onclick = (e) => {
                    if (e.target === sheetBg) closeSheet();
                };

                function haptic(kind) {
                    if (window.BilimNative) window.BilimNative.haptic(kind || 'tick');
                }
                function closeSheet() {
                    haptic('tick');
                    sheetBg.classList.remove('open');
                }

                // === ОБРАБОТКА СИСТЕМНОЙ КНОПКИ НАЗАД ===
                let activeTab = 'home';
                window.__bosHandleBack = function() {
                    if (sheetBg.classList.contains('open')) {
                        closeSheet();
                        return true;
                    }
                    if (app.classList.contains('minimized')) {
                        return false;
                    }
                    if (activeTab !== 'home') {
                        switchTab('home');
                        return true;
                    }
                    return false;
                };

                // === ТЕМЫ ===
                function applyTheme(key) {
                    const t = THEMES[key] || THEMES.ios_dark;
                    const s = document.documentElement.style;
                    s.setProperty('--bg', t.bg);
                    s.setProperty('--surface', t.surface);
                    s.setProperty('--surface2', t.surface2);
                    s.setProperty('--surface3', t.surface3);
                    s.setProperty('--glass', t.glass);
                    s.setProperty('--border', t.border);
                    s.setProperty('--text', t.text);
                    s.setProperty('--muted', t.muted);
                    s.setProperty('--accent', t.accent);
                    s.setProperty('--accent-soft', t.accentSoft);
                    s.setProperty('--green', t.green);
                    s.setProperty('--orange', t.orange);
                    s.setProperty('--red', t.red);
                    s.setProperty('--dot-bg', t.dotBg);
                    localStorage.setItem('bos_theme_v4', key);
                    if (window.BilimNative) window.BilimNative.setStatusBar(t.bg, !!t.light);
                    renderThemes();
                }

                function renderThemes() {
                    const cur = localStorage.getItem('bos_theme_v4') || 'ios_dark';
                    const box = document.getElementById('themes-list');
                    if (!box) return;
                    box.innerHTML = Object.keys(THEMES).map(k => {
                        const t = THEMES[k];
                        const on = k === cur;
                        return `
                            <div data-tk="${k}" style="background:${t.surface};border:2px solid ${on ? t.accent : t.border};border-radius:20px;padding:13px;cursor:pointer;transition:transform 0.15s;">
                                <div style="display:flex;gap:5px;margin-bottom:10px;">
                                    <span style="width:18px;height:18px;border-radius:50%;background:${t.bg};border:1px solid ${t.border};"></span>
                                    <span style="width:18px;height:18px;border-radius:50%;background:${t.accent};"></span>
                                    <span style="width:18px;height:18px;border-radius:50%;background:${t.green};"></span>
                                </div>
                                <div style="font-size:13px;font-weight:800;color:${t.text};">${t.name}</div>
                                <div style="font-size:11px;color:${t.muted};">${t.sub}</div>
                            </div>
                        `;
                    }).join('');
                    box.querySelectorAll('[data-tk]').forEach(el => {
                        el.onclick = () => {
                            haptic('tap');
                            applyTheme(el.dataset.tk);
                            showToast('Тема: ' + THEMES[el.dataset.tk].name);
                        };
                    });
                }
                applyTheme(localStorage.getItem('bos_theme_v4') || 'ios_dark');

                // === НАВИГАЦИЯ ===
                const TITLES = { home: 'Обзор', grades: 'Оценки', study: 'Учёба', settings: 'Стиль' };
                function switchTab(id) {
                    activeTab = id;
                    haptic('tick');
                    document.getElementById('hdr-title').textContent = TITLES[id] || 'BilimOS';
                    document.querySelectorAll('.dock-btn').forEach(b => b.classList.toggle('active', b.dataset.pg === id));
                    document.querySelectorAll('.bos-page').forEach(p => p.classList.toggle('active', p.id === 'pg-' + id));
                }
                document.querySelectorAll('.dock-btn').forEach(b => {
                    b.onclick = () => switchTab(b.dataset.pg);
                });

                function openOriginalWeb() {
                    haptic('tap');
                    app.classList.add('minimized');
                    fabBack.classList.add('show');
                }
                function openBilimOS() {
                    haptic('tap');
                    app.classList.remove('minimized');
                    fabBack.classList.remove('show');
                    renderAll();
                }
                document.getElementById('btn-web').onclick = openOriginalWeb;
                document.getElementById('row-openweb').onclick = openOriginalWeb;
                fabBack.onclick = openBilimOS;

                // Авто-скрытие на экране входа
                setInterval(() => {
                    const isAuth = location.href.includes('login') || location.href.includes('auth') || document.querySelector('input[type="password"]');
                    if (isAuth && !app.classList.contains('minimized')) {
                        app.classList.add('minimized');
                        fabBack.classList.add('show');
                    }
                }, 1200);

                // Прямая пересинхронизация захваченных URL без перезагрузки
                document.getElementById('btn-sync').onclick = function() {
                    haptic('tap');
                    const btn = this;
                    btn.classList.add('spin');
                    const urls = (window.__bosStore && window.__bosStore.urls) || [];
                    if (urls.length > 0) {
                        Promise.all(urls.map(u => fetch(u, { credentials: 'include' }).catch(() => null)))
                            .finally(() => {
                                btn.classList.remove('spin');
                                showToast('Данные обновлены');
                                renderAll();
                            });
                    } else {
                        setTimeout(() => btn.classList.remove('spin'), 800);
                        if (window.BilimNative) window.BilimNative.reload();
                        else location.reload();
                    }
                };

                // === ОПРЕДЕЛЕНИЕ ЧЕТВЕРТИ ПО ДАТЕ (UTC+5 Казахстан) ===
                function detectQuarter(isoStr) {
                    if (!isoStr) return 0;
                    const dt = new Date(isoStr);
                    if (isNaN(dt.getTime())) return 0;
                    const kz = new Date(dt.getTime() + 5 * 3600 * 1000);
                    const m = kz.getUTCMonth() + 1;
                    const d = kz.getUTCDate();
                    if (m === 9 || (m === 10 && d <= 28)) return 1;
                    if ((m === 10 && d > 28) || m === 11 || m === 12) return 2;
                    if (m === 1 || m === 2 || (m === 3 && d <= 22)) return 3;
                    return 4;
                }

                function formatDateKZ(isoStr) {
                    if (!isoStr) return '';
                    const dt = new Date(isoStr);
                    if (isNaN(dt.getTime())) return isoStr.slice(0, 10);
                    const kz = new Date(dt.getTime() + 5 * 3600 * 1000);
                    const dd = String(kz.getUTCDate()).padStart(2, '0');
                    const mm = String(kz.getUTCMonth() + 1).padStart(2, '0');
                    return dd + '.' + mm;
                }

                // Текущая четверть по умолчанию
                const nowQ = detectQuarter(new Date().toISOString()) || 2;
                let selectedQ = String(nowQ);
                let gradeFilter = 'all';

                function syncSegButtons() {
                    document.querySelectorAll('#q-seg .seg-btn').forEach(b => {
                        b.classList.toggle('active', b.dataset.q === selectedQ);
                    });
                }
                syncSegButtons();
                document.querySelectorAll('#q-seg .seg-btn').forEach(b => {
                    b.onclick = () => {
                        haptic('tick');
                        selectedQ = b.dataset.q;
                        syncSegButtons();
                        renderAll();
                    };
                });

                document.querySelectorAll('#g-filters .pill').forEach(p => {
                    p.onclick = () => {
                        haptic('tick');
                        document.querySelectorAll('#g-filters .pill').forEach(x => x.classList.remove('active'));
                        p.classList.add('active');
                        gradeFilter = p.dataset.f;
                        renderAll();
                    };
                });

                // === ЦИФРОВОЙ ПЁСЕЛЬ (ДВИЖОК) ===
                function loadPet() {
                    try {
                        return JSON.parse(localStorage.getItem('bos_pet_v4') || 'null') || {
                            name: 'Пиксель',
                            xp: 0,
                            level: 1,
                            hunger: 72,
                            lastTick: Date.now(),
                            treats: { kibble: 1, bone: 0, steak: 0 },
                            claimed: []
                        };
                    } catch (e) {
                        return { name: 'Пиксель', xp: 0, level: 1, hunger: 72, lastTick: Date.now(), treats: { kibble: 1, bone: 0, steak: 0 }, claimed: [] };
                    }
                }
                function savePet(pet) {
                    try { localStorage.setItem('bos_pet_v4', JSON.stringify(pet)); } catch (e) {}
                }

                let petTempMood = null;
                let petPhrase = '';
                let petMoodTimer = null;

                function syncPetRewards() {
                    const pet = loadPet();
                    const now = Date.now();
                    const hours = Math.max(0, (now - (pet.lastTick || now)) / 3600000);
                    if (hours >= 0.5) {
                        pet.hunger = Math.max(15, Math.round(pet.hunger - hours * 2.2));
                        pet.lastTick = now;
                    }

                    const marks = (window.__bosStore && window.__bosStore.marks) || {};
                    let addedKibble = 0, addedBone = 0, addedSteak = 0;

                    Object.values(marks).forEach(row => {
                        const checkObj = (obj, kind) => {
                            if (!obj || obj.mark === null || obj.mark === undefined) return;
                            const id = obj.markUuid || (kind + '_' + obj.date + '_' + obj.subjectId + '_' + obj.mark);
                            if (pet.claimed.includes(id)) return;
                            const m = Number(obj.mark);
                            const max = Number(obj.markMax || 10);
                            if (kind === 'fo' && m >= 10) {
                                pet.treats.kibble++;
                                addedKibble++;
                                pet.claimed.push(id);
                            } else if (kind === 'sor' && max > 0 && (m / max) >= 0.8) {
                                pet.treats.bone++;
                                addedBone++;
                                pet.claimed.push(id);
                            } else if (kind === 'soch' && max > 0 && (m / max) >= 0.8) {
                                pet.treats.steak++;
                                addedSteak++;
                                pet.claimed.push(id);
                            }
                        };
                        checkObj(row.formattedScore, 'fo');
                        checkObj(row.sor, 'sor');
                        checkObj(row.soch, 'soch');
                    });

                    savePet(pet);
                    const totalNew = addedKibble + addedBone + addedSteak;
                    if (totalNew > 0) {
                        showToast('Пёс получил угощений за оценки: +' + totalNew);
                    }
                    return pet;
                }

                function feedPet(type) {
                    const pet = loadPet();
                    if (!pet.treats[type] || pet.treats[type] <= 0) {
                        haptic('tick');
                        showToast('Нужны десятки или БЖБ/ТЖБ от 80%');
                        return;
                    }
                    haptic('heavy');
                    pet.treats[type]--;
                    const cfg = type === 'steak' ? { h: 50, xp: 80, txt: 'Стейк за ТЖБ! +80 XP' }
                              : type === 'bone'  ? { h: 30, xp: 45, txt: 'Кость за БЖБ! +45 XP' }
                                                 : { h: 15, xp: 20, txt: 'Крекер за 10! +20 XP' };
                    pet.hunger = Math.min(100, pet.hunger + cfg.h);
                    pet.xp += cfg.xp;
                    pet.lastTick = Date.now();
                    const needXp = pet.level * 100;
                    if (pet.xp >= needXp) {
                        pet.xp -= needXp;
                        pet.level++;
                        showToast(pet.name + ' поднял уровень ' + pet.level + '!');
                    }
                    savePet(pet);
                    petTempMood = 'eating';
                    petPhrase = cfg.txt;
                    clearTimeout(petMoodTimer);
                    petMoodTimer = setTimeout(() => { petTempMood = null; petPhrase = ''; renderPetCard(); }, 2200);
                    renderPetCard(cfg.txt);
                }

                function renderPetCard(floatText) {
                    const box = document.getElementById('pet-container');
                    if (!box) return;
                    const pet = syncPetRewards();
                    const needXp = pet.level * 100;
                    const xpPct = Math.min(100, Math.round((pet.xp / needXp) * 100));
                    const hour = new Date().getHours();
                    let mood = petTempMood || (pet.hunger < 35 ? 'sleepy' : (pet.hunger >= 80 ? 'happy' : (hour >= 23 || hour < 6 ? 'sleepy' : 'idle')));
                    const statusText = petPhrase || (
                        mood === 'sleepy' ? 'Хочет десяток и БЖБ...' :
                        mood === 'happy' ? 'Сытый и заряженный на 5' :
                        'Ждёт новых десяток'
                    );

                    box.innerHTML = `
                        <div class="pet-card">
                            <div class="pet-stage">
                                <div class="dog-wrap" id="dog-tap-zone">
                                    ${renderPixelDogSVG(mood)}
                                    ${floatText ? `<div class="pet-float">${floatText}</div>` : ''}
                                </div>
                                <div style="flex:1;min-width:0;">
                                    <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
                                        <div style="display:flex;align-items:center;gap:6px;">
                                            <span style="font-size:16px;font-weight:800;letter-spacing:-0.02em;">${pet.name}</span>
                                            <span id="pet-rename" style="color:var(--muted);display:flex;cursor:pointer;padding:2px;">${ICONS.edit}</span>
                                        </div>
                                        <span style="font-size:11px;font-weight:800;background:var(--accent-soft);color:var(--accent);padding:3px 9px;border-radius:99px;">LVL ${pet.level}</span>
                                    </div>
                                    <div style="font-size:12px;color:var(--muted);margin-top:2px;">${statusText}</div>

                                    <div style="display:flex;justify-content:space-between;font-size:11px;color:var(--muted);margin-top:9px;font-weight:600;">
                                        <span>Сытость ${pet.hunger}%</span>
                                        <span>XP ${pet.xp}/${needXp}</span>
                                    </div>
                                    <div class="pet-bar-track">
                                        <div class="pet-bar-fill" style="width:${pet.hunger}%;background:${pet.hunger < 35 ? 'var(--orange)' : 'var(--green)'};"></div>
                                    </div>
                                    <div class="pet-bar-track" style="height:4px;margin-top:4px;">
                                        <div class="pet-bar-fill" style="width:${xpPct}%;background:var(--accent);"></div>
                                    </div>
                                </div>
                            </div>

                            <div class="pet-actions">
                                <button class="treat-btn ${pet.treats.kibble > 0 ? 'has-stock' : ''}" id="feed-kibble">
                                    <div style="font-size:11px;color:var(--muted);font-weight:600;">За 10 ФО</div>
                                    <div style="font-size:14px;font-weight:800;margin-top:2px;">Крекер ×${pet.treats.kibble}</div>
                                </button>
                                <button class="treat-btn ${pet.treats.bone > 0 ? 'has-stock' : ''}" id="feed-bone">
                                    <div style="font-size:11px;color:var(--muted);font-weight:600;">БЖБ 80%+</div>
                                    <div style="font-size:14px;font-weight:800;margin-top:2px;">Кость ×${pet.treats.bone}</div>
                                </button>
                                <button class="treat-btn ${pet.treats.steak > 0 ? 'has-stock' : ''}" id="feed-steak">
                                    <div style="font-size:11px;color:var(--muted);font-weight:600;">ТЖБ 80%+</div>
                                    <div style="font-size:14px;font-weight:800;margin-top:2px;">Стейк ×${pet.treats.steak}</div>
                                </button>
                            </div>
                        </div>
                    `;

                    document.getElementById('feed-kibble').onclick = () => feedPet('kibble');
                    document.getElementById('feed-bone').onclick = () => feedPet('bone');
                    document.getElementById('feed-steak').onclick = () => feedPet('steak');

                    document.getElementById('dog-tap-zone').onclick = () => {
                        haptic('tap');
                        const phrases = ['Гав! Дай десятку', 'Тащим четверть!', 'БЖБ сам себя не сдаст', 'Хорош! Погладь ещё'];
                        petTempMood = 'happy';
                        petPhrase = phrases[Math.floor(Math.random() * phrases.length)];
                        clearTimeout(petMoodTimer);
                        petMoodTimer = setTimeout(() => { petTempMood = null; petPhrase = ''; renderPetCard(); }, 1800);
                        renderPetCard('+♥');
                    };

                    document.getElementById('pet-rename').onclick = () => {
                        haptic('tick');
                        const next = prompt('Как назвать пса?', pet.name);
                        if (next && next.trim()) {
                            pet.name = next.trim().slice(0, 14);
                            savePet(pet);
                            renderPetCard();
                        }
                    };
                }

                // === РАСЧЁТ ПРЕДМЕТОВ И ЧЕТВЕРТЕЙ ===
                function computeData(quarterFilter) {
                    const store = window.__bosStore || { subjects: {}, marks: {} };
                    const map = {};
                    Object.values(store.subjects).forEach(s => {
                        map[s.id] = { ...s, fo: [], sor: [], soch: [] };
                    });

                    let att = { present: 0, sick: 0, absent: 0 };
                    let recent = [];

                    Object.values(store.marks).forEach(row => {
                        if (row.attendance === 'was_in_class') att.present++;
                        else if (row.attendance === 'missing_by_sick') att.sick++;
                        else if (row.attendance === 'missing_without_reason') att.absent++;

                        const pushMark = (type, obj) => {
                            if (!obj || obj.mark === null || obj.mark === undefined || !obj.subjectId) return;
                            const sid = String(obj.subjectId);
                            if (!map[sid]) {
                                map[sid] = {
                                    id: sid, name: 'Предмет ' + sid, finalScore: '',
                                    periodType: 'quarter', scoreType: 'mark',
                                    scheduledSorMax: [], scheduledSochMax: [],
                                    fo: [], sor: [], soch: []
                                };
                            }
                            const q = detectQuarter(obj.date);
                            const entry = {
                                type, q,
                                mark: Number(obj.mark),
                                max: Number(obj.markMax || 10),
                                dateRaw: obj.date || '',
                                dateShort: formatDateKZ(obj.date),
                                comment: obj.comment || ''
                            };
                            recent.push({ ...entry, subjName: map[sid].name, subjId: sid });

                            // Фильтр по четверти (полугодовые объединяют 1+2 или 3+4)
                            let match = quarterFilter === 'all';
                            if (!match) {
                                const qNum = Number(quarterFilter);
                                if (map[sid].periodType === 'halfyear') {
                                    match = (qNum <= 2 && q <= 2) || (qNum >= 3 && q >= 3);
                                } else {
                                    match = (q === qNum);
                                }
                            }
                            if (match) map[sid][type].push(entry);
                        };

                        pushMark('fo', row.formattedScore);
                        pushMark('sor', row.sor);
                        pushMark('soch', row.soch);
                    });

                    const list = Object.values(map).map(s => {
                        const foGot = s.fo.reduce((a, b) => a + b.mark, 0);
                        const foMax = s.fo.reduce((a, b) => a + b.max, 0);
                        const foPct = foMax > 0 ? (foGot / foMax) * 100 : null;

                        const sorGot = s.sor.reduce((a, b) => a + b.mark, 0);
                        const sorMax = s.sor.reduce((a, b) => a + b.max, 0);
                        const sorPct = sorMax > 0 ? (sorGot / sorMax) * 100 : null;

                        const sochGot = s.soch.reduce((a, b) => a + b.mark, 0);
                        const sochMax = s.soch.reduce((a, b) => a + b.max, 0);
                        const sochPct = sochMax > 0 ? (sochGot / sochMax) * 100 : null;

                        let pct = null;
                        if (s.scoreType !== 'credit') {
                            if (sochPct !== null) {
                                pct = (foPct ?? 0) * 0.25 + (sorPct ?? 0) * 0.25 + sochPct * 0.50;
                            } else if (s.periodType === 'halfyear') {
                                if (foPct !== null && sorPct !== null) pct = foPct * 0.5 + sorPct * 0.5;
                                else if (foPct !== null) pct = foPct;
                                else if (sorPct !== null) pct = sorPct;
                            } else {
                                if (foPct !== null && sorPct !== null) pct = (foPct + sorPct) / 2;
                                else if (foPct !== null) pct = foPct;
                                else if (sorPct !== null) pct = sorPct;
                            }
                        }

                        const mark = pct === null ? null : (pct >= 84.5 ? 5 : (pct >= 64.5 ? 4 : (pct >= 39.5 ? 3 : 2)));
                        return { ...s, foGot, foMax, foPct, sorGot, sorMax, sorPct, sochGot, sochMax, sochPct, pct, mark };
                    });

                    recent.sort((a, b) => b.dateRaw.localeCompare(a.dateRaw));
                    return { list, att, recent: recent.slice(0, 10) };
                }

                // SVG-кольцо прогресса
                function ringSVG(pct, label, color, size) {
                    const sz = size || 48;
                    const r = (sz / 2) - 4;
                    const c = 2 * Math.PI * r;
                    const v = pct === null ? 0 : Math.max(0, Math.min(100, pct));
                    const off = c - (v / 100) * c;
                    return `
                        <svg width="${sz}" height="${sz}" viewBox="0 0 ${sz} ${sz}" style="flex-shrink:0;">
                            <circle cx="${sz/2}" cy="${sz/2}" r="${r}" fill="none" stroke="var(--surface2)" stroke-width="4.5"/>
                            <circle cx="${sz/2}" cy="${sz/2}" r="${r}" fill="none" stroke="${color}" stroke-width="4.5"
                                stroke-dasharray="${c}" stroke-dashoffset="${off}" stroke-linecap="round"
                                transform="rotate(-90 ${sz/2} ${sz/2})" style="transition:stroke-dashoffset 0.55s var(--spring);"/>
                            <text x="${sz/2}" y="${sz/2 + 5}" text-anchor="middle" fill="var(--text)" font-size="${sz > 55 ? 18 : 13}" font-weight="800">${label}</text>
                        </svg>
                    `;
                }

                // === ШТОРКА ПРЕДМЕТА + СИМУЛЯТОР ===
                function openSubjectSheet(subj) {
                    haptic('tap');
                    let simFo = subj.fo.map(x => ({ ...x }));
                    let simSorG = subj.sorGot;
                    let simSorM = subj.sorMax || (subj.scheduledSorMax[0] || 15);
                    let hasSor = subj.sorMax > 0;
                    let simSochG = subj.sochGot;
                    let simSochM = subj.sochMax || (subj.scheduledSochMax[0] || (subj.periodType === 'halfyear' ? 0 : 25));
                    let useSoch = subj.sochMax > 0;

                    function renderSheet() {
                        const fG = simFo.reduce((a, b) => a + b.mark, 0);
                        const fM = simFo.reduce((a, b) => a + b.max, 0);
                        const fP = fM > 0 ? (fG / fM) * 100 : 0;
                        const sP = hasSor && simSorM > 0 ? (simSorG / simSorM) * 100 : 0;
                        const cP = useSoch && simSochM > 0 ? (simSochG / simSochM) * 100 : 0;

                        let total = 0;
                        if (useSoch && simSochM > 0) {
                            total = (fP * 0.25) + (sP * 0.25) + (cP * 0.50);
                        } else if (subj.periodType === 'halfyear') {
                            total = hasSor ? (fP * 0.5 + sP * 0.5) : fP;
                        } else {
                            total = hasSor ? (fP + sP) / 2 : fP;
                        }

                        const grade = total >= 84.5 ? 5 : (total >= 64.5 ? 4 : (total >= 39.5 ? 3 : 2));
                        const col = grade === 5 ? 'var(--green)' : (grade === 4 ? 'var(--accent)' : 'var(--orange)');

                        // Расчёт цели на ТЖБ
                        let targetHtml = '';
                        if (subj.periodType !== 'halfyear' && simSochM > 0) {
                            const base = (fP * 0.25) + (sP * 0.25);
                            const n5 = Math.ceil(((84.5 - base) / 50) * simSochM);
                            const n4 = Math.ceil(((64.5 - base) / 50) * simSochM);
                            targetHtml = `
                                <div class="card" style="background:var(--surface2);padding:13px 15px;">
                                    <div style="font-size:12px;font-weight:700;color:var(--muted);margin-bottom:6px;">Цель на ТЖБ (из ${simSochM} б.)</div>
                                    <div style="display:flex;justify-content:space-between;font-size:13px;margin-bottom:4px;">
                                        <span>На пятёрку (85%)</span>
                                        <b style="color:var(--green);">${n5 <= 0 ? 'Уже хватает' : (n5 > simSochM ? 'Нужно подтянуть ФО/БЖБ' : n5 + ' / ' + simSochM)}</b>
                                    </div>
                                    <div style="display:flex;justify-content:space-between;font-size:13px;">
                                        <span>На четвёрку (65%)</span>
                                        <b style="color:var(--accent);">${n4 <= 0 ? 'Уже хватает' : n4 + ' / ' + simSochM}</b>
                                    </div>
                                </div>
                            `;
                        }

                        const box = document.getElementById('bos-sheet-content');
                        box.innerHTML = `
                            <div class="sheet-handle"></div>
                            <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:14px;">
                                <div>
                                    <div style="font-size:21px;font-weight:800;letter-spacing:-0.02em;">${subj.name}</div>
                                    <div style="font-size:12px;color:var(--muted);margin-top:2px;">${subj.periodType === 'halfyear' ? 'Полугодовой предмет' : 'Четвертной предмет'}</div>
                                </div>
                                <button class="bos-circle-btn" id="sh-close">${ICONS.close}</button>
                            </div>

                            <div class="card" style="display:flex;align-items:center;justify-content:space-between;">
                                <div>
                                    <div style="font-size:12px;color:var(--muted);font-weight:600;">Итоговый процент</div>
                                    <div style="font-size:34px;font-weight:800;letter-spacing:-0.03em;color:${col};">${total.toFixed(1)}%</div>
                                    <div style="font-size:12px;color:var(--muted);margin-top:2px;">ФО ${fP.toFixed(0)}% • БЖБ ${sP.toFixed(0)}% ${useSoch ? '• ТЖБ ' + cP.toFixed(0) + '%' : ''}</div>
                                </div>
                                ${ringSVG(total, grade, col, 64)}
                            </div>

                            ${targetHtml}

                            <div class="sec-label"><span>Симулятор ФО (тапни на оценку чтобы убрать)</span><span id="sim-reset" style="color:var(--accent);cursor:pointer;">Сбросить</span></div>
                            <div class="card">
                                <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px;">
                                    ${simFo.map((x, i) => `<span data-rm="${i}" style="background:var(--surface2);padding:6px 10px;border-radius:10px;font-size:13px;font-weight:700;cursor:pointer;">${x.mark}</span>`).join('') || '<span style="font-size:12px;color:var(--muted);">Пока нет ФО</span>'}
                                </div>
                                <div style="display:grid;grid-template-columns:repeat(5,1fr);gap:6px;">
                                    <button class="btn-soft" data-add="10">+10</button>
                                    <button class="btn-soft" data-add="9">+9</button>
                                    <button class="btn-soft" data-add="8">+8</button>
                                    <button class="btn-soft" data-add="7">+7</button>
                                    <button class="btn-soft" data-add="6">+6</button>
                                </div>
                            </div>

                            <div class="sec-label"><span>Симуляция БЖБ и ТЖБ</span></div>
                            <div class="card">
                                <div style="display:flex;justify-content:space-between;font-size:13px;font-weight:700;margin-bottom:6px;">
                                    <span>БЖБ (СОР)</span>
                                    <span>${hasSor ? simSorG + ' / ' + simSorM : 'Не учтено'}</span>
                                </div>
                                <input type="range" id="rng-sor" min="0" max="${simSorM}" value="${hasSor ? simSorG : 0}" style="width:100%;accent-color:var(--accent);margin-bottom:12px;">
                                ${simSochM > 0 ? `
                                    <div style="display:flex;justify-content:space-between;font-size:13px;font-weight:700;margin-bottom:6px;">
                                        <span>ТЖБ (СОЧ)</span>
                                        <span>${useSoch ? simSochG + ' / ' + simSochM : 'Потяни для прогноза'}</span>
                                    </div>
                                    <input type="range" id="rng-soch" min="0" max="${simSochM}" value="${useSoch ? simSochG : 0}" style="width:100%;accent-color:var(--green);">
                                ` : ''}
                            </div>

                            <div class="sec-label"><span>История БЖБ / ТЖБ</span></div>
                            <div class="card" style="font-size:13px;">
                                ${subj.sor.map(x => `<div style="display:flex;justify-content:space-between;padding:5px 0;"><span>БЖБ • ${x.dateShort}</span><b>${x.mark} / ${x.max}</b></div>`).join('') || '<div style="color:var(--muted);">БЖБ за выбранный период нет</div>'}
                                ${subj.soch.map(x => `<div style="display:flex;justify-content:space-between;padding:5px 0;border-top:1px solid var(--border);margin-top:4px;"><span>ТЖБ • ${x.dateShort}</span><b>${x.mark} / ${x.max}</b></div>`).join('')}
                            </div>
                        `;

                        document.getElementById('sh-close').onclick = closeSheet;
                        document.getElementById('sim-reset').onclick = () => {
                            haptic('tick');
                            simFo = subj.fo.map(x => ({ ...x }));
                            simSorG = subj.sorGot;
                            hasSor = subj.sorMax > 0;
                            simSochG = subj.sochGot;
                            useSoch = subj.sochMax > 0;
                            renderSheet();
                        };
                        box.querySelectorAll('[data-add]').forEach(b => {
                            b.onclick = () => {
                                haptic('tick');
                                simFo.push({ mark: Number(b.dataset.add), max: 10 });
                                renderSheet();
                            };
                        });
                        box.querySelectorAll('[data-rm]').forEach(el => {
                            el.onclick = () => {
                                haptic('tick');
                                simFo.splice(Number(el.dataset.rm), 1);
                                renderSheet();
                            };
                        });
                        const rngSor = document.getElementById('rng-sor');
                        if (rngSor) {
                            rngSor.oninput = () => { hasSor = true; simSorG = Number(rngSor.value); renderSheet(); };
                        }
                        const rngSoch = document.getElementById('rng-soch');
                        if (rngSoch) {
                            rngSoch.oninput = () => { useSoch = true; simSochG = Number(rngSoch.value); renderSheet(); };
                        }
                    }

                    renderSheet();
                    sheetBg.classList.add('open');
                }

                // === ГЛАВНЫЙ РЕНДЕР ===
                function renderAll() {
                    const { list, att, recent } = computeData(selectedQ);
                    const graded = list.filter(s => s.pct !== null);
                    const totalMarks = Object.keys((window.__bosStore && window.__bosStore.marks) || {}).length;

                    // Баннер если данные ещё не загружены
                    const banner = document.getElementById('sync-banner');
                    if (totalMarks === 0) {
                        banner.innerHTML = `
                            <div class="card" style="background:var(--accent-soft);border-color:var(--accent);">
                                <div style="font-size:14px;font-weight:800;margin-bottom:4px;">Подгрузи свой журнал</div>
                                <div style="font-size:12px;color:var(--text);opacity:0.85;margin-bottom:10px;">Открой сайт, войди в аккаунт и один раз нажми «Барлық бағаларды көрсету» — всё подтянется автоматически.</div>
                                <button class="btn-primary" id="btn-go-load">Открыть сайт для загрузки</button>
                            </div>
                        `;
                        document.getElementById('btn-go-load').onclick = openOriginalWeb;
                    } else {
                        banner.innerHTML = '';
                    }

                    // Цифровой пёсель
                    renderPetCard();

                    // Шапка подзаголовок
                    document.getElementById('hdr-sub').textContent = selectedQ === 'all' ? 'Весь учебный год' : (selectedQ + '-я четверть • 2026–2027');

                    // Bento: средний балл и посещаемость
                    const avgEl = document.getElementById('home-avg');
                    const cntEl = document.getElementById('home-counts');
                    if (graded.length > 0) {
                        const avg = graded.reduce((a, b) => a + b.pct, 0) / graded.length;
                        avgEl.textContent = avg.toFixed(1) + '%';
                        const c5 = graded.filter(s => s.mark === 5).length;
                        const c4 = graded.filter(s => s.mark === 4).length;
                        const c3 = graded.filter(s => s.mark <= 3).length;
                        cntEl.innerHTML = `<span style="color:var(--green);">${c5} пят.</span> • <span style="color:var(--accent);">${c4} чет.</span> • ${c3} ниже`;
                    } else {
                        avgEl.textContent = '—';
                        cntEl.textContent = 'Ждём оценки';
                    }

                    const totAtt = att.present + att.sick + att.absent;
                    document.getElementById('home-att-pct').textContent = totAtt > 0 ? Math.round((att.present / totAtt) * 100) + '%' : '—';
                    document.getElementById('home-att-sub').textContent = totAtt > 0 ? ('Болел: ' + att.sick + ' • Проп: ' + att.absent) : 'Нет записей';

                    // Радар на грани
                    const radar = document.getElementById('home-radar');
                    const border = graded.filter(s => (s.pct >= 79.5 && s.pct < 84.5) || (s.pct >= 64.5 && s.pct < 68));
                    if (border.length > 0) {
                        radar.innerHTML = '';
                        border.forEach(s => {
                            const up = s.pct >= 79.5;
                            const el = document.createElement('div');
                            el.className = 'card card-tap';
                            el.style.cssText = 'display:flex;justify-content:space-between;align-items:center;padding:13px 15px;';
                            el.innerHTML = `
                                <div>
                                    <div style="font-size:14px;font-weight:700;">${s.name}</div>
                                    <div style="font-size:12px;color:var(--muted);">${up ? 'До пятёрки всего ' + (84.5 - s.pct).toFixed(1) + '%' : 'На грани тройки — осторожно'}</div>
                                </div>
                                <div style="font-size:15px;font-weight:800;color:${up ? 'var(--green)' : 'var(--orange)'};">${s.pct.toFixed(1)}%</div>
                            `;
                            el.onclick = () => openSubjectSheet(s);
                            radar.appendChild(el);
                        });
                    } else {
                        radar.innerHTML = '<div class="card" style="font-size:13px;color:var(--muted);">Пограничных предметов сейчас нет.</div>';
                    }

                    // Последние оценки
                    const recBox = document.getElementById('home-recent');
                    if (recent.length > 0) {
                        recBox.innerHTML = recent.map(r => {
                            const lbl = r.type === 'fo' ? 'ФО' : (r.type === 'sor' ? 'БЖБ' : 'ТЖБ');
                            const ratio = r.max > 0 ? r.mark / r.max : 0;
                            const col = ratio >= 0.85 ? 'var(--green)' : (ratio >= 0.65 ? 'var(--accent)' : 'var(--orange)');
                            return `
                                <div class="card" style="padding:12px 15px;margin-bottom:8px;display:flex;justify-content:space-between;align-items:center;">
                                    <div style="min-width:0;padding-right:10px;">
                                        <div style="font-size:14px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${r.subjName}</div>
                                        <div style="font-size:12px;color:var(--muted);margin-top:2px;">${lbl} • ${r.dateShort}${r.comment ? ' • ' + r.comment : ''}</div>
                                    </div>
                                    <div style="background:var(--surface2);color:${col};padding:5px 10px;border-radius:10px;font-size:13px;font-weight:800;flex-shrink:0;">${r.mark}/${r.max}</div>
                                </div>
                            `;
                        }).join('');
                    } else {
                        recBox.innerHTML = '<div class="card" style="font-size:13px;color:var(--muted);">Здесь появятся свежие оценки из дневника.</div>';
                    }

                    // Список предметов
                    let shown = list.slice();
                    if (gradeFilter === 'risk') {
                        shown = shown.filter(s => s.pct !== null && ((s.pct >= 79 && s.pct < 84.5) || (s.pct >= 64.5 && s.pct < 69)));
                    } else if (gradeFilter === 'sort-desc') {
                        shown.sort((a, b) => (b.pct ?? -1) - (a.pct ?? -1));
                    } else if (gradeFilter === 'sort-asc') {
                        shown.sort((a, b) => (a.pct ?? 999) - (b.pct ?? 999));
                    }

                    const gList = document.getElementById('grades-list');
                    gList.innerHTML = '';
                    if (shown.length === 0) {
                        gList.innerHTML = '<div class="card" style="font-size:13px;color:var(--muted);">В этой четверти пока нет предметов. Попробуй переключить четверть выше.</div>';
                    }
                    shown.forEach((s, idx) => {
                        const row = document.createElement('div');
                        row.className = 'subj-item';
                        row.style.animationDelay = (idx * 0.025) + 's';
                        const isCredit = s.scoreType === 'credit';
                        const col = isCredit ? 'var(--green)' : (s.mark === 5 ? 'var(--green)' : (s.mark === 4 ? 'var(--accent)' : (s.mark ? 'var(--orange)' : 'var(--muted)')));
                        const rLbl = isCredit ? 'ЗЧ' : (s.mark || '—');
                        const pctTxt = isCredit ? 'Зачёт' : (s.pct !== null ? s.pct.toFixed(1) + '%' : 'Нет баллов');

                        row.innerHTML = `
                            <div style="flex:1;min-width:0;">
                                <div style="font-size:15px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-bottom:6px;">${s.name}</div>
                                <div>
                                    <span class="micro-tag" style="color:${col};">${pctTxt}</span>
                                    ${s.foPct !== null ? `<span class="micro-tag">ФО ${s.foPct.toFixed(0)}%</span>` : ''}
                                    ${s.sorPct !== null ? `<span class="micro-tag">БЖБ ${s.sorPct.toFixed(0)}%</span>` : ''}
                                    ${s.sochPct !== null ? `<span class="micro-tag">ТЖБ ${s.sochPct.toFixed(0)}%</span>` : ''}
                                </div>
                            </div>
                            ${ringSVG(isCredit ? 100 : s.pct, rLbl, col, 48)}
                        `;
                        row.onclick = () => openSubjectSheet(s);
                        gList.appendChild(row);
                    });

                    // Предметы в селект ДЗ
                    const sel = document.getElementById('hw-subj');
                    if (sel && list.length > 0 && sel.options.length <= 1) {
                        list.forEach(s => {
                            const o = document.createElement('option');
                            o.value = s.name;
                            o.textContent = s.name;
                            sel.appendChild(o);
                        });
                    }
                }

                window.__bosOnData = function(gotMarks) {
                    renderAll();
                    if (gotMarks && app.classList.contains('minimized')) {
                        showToast('Оценки пойманы! Нажми «В BilimOS»');
                    }
                };
                renderAll();

                // === ТАЙМЕР ===
                let tmInt = null, tmTotal = 25 * 60, tmLeft = 25 * 60;
                function drawTimer() {
                    const m = String(Math.floor(tmLeft / 60)).padStart(2, '0');
                    const s = String(tmLeft % 60).padStart(2, '0');
                    const pct = tmTotal > 0 ? (tmLeft / tmTotal) * 100 : 100;
                    document.getElementById('tm-ring-box').innerHTML = ringSVG(pct, m + ':' + s, 'var(--accent)', 68);
                }
                drawTimer();

                document.querySelectorAll('[data-min]').forEach(b => {
                    b.onclick = () => {
                        haptic('tap');
                        clearInterval(tmInt);
                        tmTotal = Number(b.dataset.min) * 60;
                        tmLeft = tmTotal;
                        drawTimer();
                        tmInt = setInterval(() => {
                            tmLeft--;
                            drawTimer();
                            if (tmLeft <= 0) {
                                clearInterval(tmInt);
                                haptic('heavy');
                                showToast('Время вышло — можно передохнуть');
                            }
                        }, 1000);
                    };
                });
                document.getElementById('tm-stop').onclick = () => {
                    haptic('tick');
                    clearInterval(tmInt);
                    tmTotal = 25 * 60;
                    tmLeft = tmTotal;
                    drawTimer();
                };

                // === ДОМАШКА ===
                function renderHw() {
                    const list = JSON.parse(localStorage.getItem('bos_hw_v4') || '[]');
                    const box = document.getElementById('hw-list');
                    box.innerHTML = '';
                    if (!list.length) {
                        box.innerHTML = '<div style="font-size:12px;color:var(--muted);">Список задач пуст.</div>';
                        return;
                    }
                    list.forEach((it, idx) => {
                        const row = document.createElement('div');
                        row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;padding:10px 0;border-bottom:1px solid var(--border);gap:10px;';
                        row.innerHTML = `
                            <div style="display:flex;align-items:center;gap:10px;flex:1;min-width:0;cursor:pointer;">
                                <span style="width:22px;height:22px;border-radius:7px;border:2px solid ${it.done ? 'var(--green)' : 'var(--surface3)'};background:${it.done ? 'var(--green)' : 'transparent'};color:#fff;display:flex;align-items:center;justify-content:center;flex-shrink:0;">${it.done ? ICONS.check : ''}</span>
                                <div style="min-width:0;opacity:${it.done ? 0.45 : 1};text-decoration:${it.done ? 'line-through' : 'none'};">
                                    <div style="font-size:13px;font-weight:700;word-break:break-word;">${it.text}</div>
                                    <div style="font-size:11px;color:var(--muted);">${it.subj}</div>
                                </div>
                            </div>
                            <button style="background:none;border:none;color:var(--muted);padding:4px;">${ICONS.close}</button>
                        `;
                        row.firstElementChild.onclick = () => {
                            haptic('tick');
                            list[idx].done = !list[idx].done;
                            localStorage.setItem('bos_hw_v4', JSON.stringify(list));
                            renderHw();
                        };
                        row.lastElementChild.onclick = () => {
                            haptic('tick');
                            list.splice(idx, 1);
                            localStorage.setItem('bos_hw_v4', JSON.stringify(list));
                            renderHw();
                        };
                        box.appendChild(row);
                    });
                }
                renderHw();
                document.getElementById('hw-add').onclick = () => {
                    const inp = document.getElementById('hw-inp');
                    if (!inp.value.trim()) return;
                    haptic('tap');
                    const list = JSON.parse(localStorage.getItem('bos_hw_v4') || '[]');
                    list.unshift({ subj: document.getElementById('hw-subj').value, text: inp.value.trim(), done: false });
                    localStorage.setItem('bos_hw_v4', JSON.stringify(list));
                    inp.value = '';
                    renderHw();
                };

                // === БЕЗОПАСНЫЙ КАЛЬКУЛЯТОР (БЕЗ EVAL / CSP-SAFE) ===
                let calcExpr = '0';
                const calcDisp = document.getElementById('calc-disp');
                function safeEval(expr) {
                    const tokens = [];
                    let num = '';
                    for (let i = 0; i < expr.length; i++) {
                        const ch = expr[i];
                        if ('0123456789.'.includes(ch)) {
                            num += ch;
                        } else if ('+-*/'.includes(ch)) {
                            if (num) { tokens.push(Number(num)); num = ''; }
                            tokens.push(ch);
                        }
                    }
                    if (num) tokens.push(Number(num));
                    if (!tokens.length) return 0;

                    // Сначала * и /
                    const pass1 = [tokens[0]];
                    for (let i = 1; i < tokens.length; i += 2) {
                        const op = tokens[i];
                        const next = tokens[i + 1];
                        if (next === undefined) break;
                        if (op === '*') pass1[pass1.length - 1] *= next;
                        else if (op === '/') pass1[pass1.length - 1] = next === 0 ? 0 : pass1[pass1.length - 1] / next;
                        else { pass1.push(op); pass1.push(next); }
                    }
                    // Затем + и -
                    let res = Number(pass1[0]) || 0;
                    for (let i = 1; i < pass1.length; i += 2) {
                        const op = pass1[i];
                        const next = Number(pass1[i + 1]) || 0;
                        if (op === '+') res += next;
                        else if (op === '-') res -= next;
                    }
                    return Math.round(res * 10000) / 10000;
                }

                document.querySelectorAll('#calc-keys button').forEach(b => {
                    b.onclick = () => {
                        haptic('tick');
                        const k = b.textContent;
                        if (k === 'C') calcExpr = '0';
                        else if (k === '←') calcExpr = calcExpr.length > 1 ? calcExpr.slice(0, -1) : '0';
                        else if (k === '=') calcExpr = String(safeEval(calcExpr));
                        else calcExpr = calcExpr === '0' && !'+-*/.'.includes(k) ? k : calcExpr + k;
                        calcDisp.textContent = calcExpr;
                    };
                });

                // === НАСТРОЙКИ ===
                let wakeOn = false;
                document.getElementById('row-wake').onclick = () => {
                    haptic('tap');
                    wakeOn = !wakeOn;
                    document.getElementById('sw-wake').classList.toggle('on', wakeOn);
                    if (window.BilimNative) window.BilimNative.setKeepScreenOn(wakeOn);
                };

                let hapOn = true;
                document.getElementById('row-haptic').onclick = () => {
                    hapOn = !hapOn;
                    document.getElementById('sw-haptic').classList.toggle('on', hapOn);
                    if (window.BilimNative) window.BilimNative.setHapticsEnabled(hapOn);
                    if (hapOn) haptic('tap');
                };

                document.getElementById('row-clear').onclick = () => {
                    haptic('heavy');
                    localStorage.removeItem('bos_store_v4');
                    window.__bosStore = { subjects: {}, marks: {}, urls: [], updatedAt: 0 };
                    renderAll();
                    showToast('Кэш очищен — обнови журнал');
                };
            })();
        """;
        webView.evaluateJavascript(appJs, null);
    }

    @Override
    public void onBackPressed() {
        if (webView != null) {
            webView.evaluateJavascript("(function(){ return window.__bosHandleBack ? window.__bosHandleBack() : false; })()", value -> {
                if ("true".equals(value)) return;
                runOnUiThread(() -> {
                    if (webView.canGoBack()) {
                        webView.goBack();
                    } else {
                        MainActivity.super.onBackPressed();
                    }
                });
            });
        } else {
            super.onBackPressed();
        }
    }
}
