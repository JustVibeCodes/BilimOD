package com.bilim.mod;

import android.app.Activity;
import android.app.DownloadManager;
import android.content.Context;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Environment;
import android.view.Window;
import android.webkit.CookieManager;
import android.webkit.URLUtil;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

public class MainActivity extends Activity {
    private WebView webView;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        getWindow().setStatusBarColor(Color.parseColor("#111115"));

        webView = new WebView(this);
        setContentView(webView);

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(true);
        s.setSupportZoom(false);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);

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
                Toast.makeText(this, "Скачивание: " + fileName, Toast.LENGTH_SHORT).show();
            } catch (Exception e) {
                Toast.makeText(this, "Ошибка загрузки файла", Toast.LENGTH_SHORT).show();
            }
        });

        webView.setWebChromeClient(new WebChromeClient());
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                injectMod();
            }
        });

        webView.loadUrl("https://bilimclass.kz");
    }

    private void injectMod() {
        String modScript = """
            (function() {
                if (window.__bcProLoaded) return;
                window.__bcProLoaded = true;

                const style = document.createElement('style');
                style.id = 'bc-pro-style';
                style.textContent = `
                    html.bc-theme-oled, html.bc-theme-oled body {
                        filter: invert(0.92) hue-rotate(180deg) !important;
                        background: #000 !important;
                    }
                    html.bc-theme-oled img, html.bc-theme-oled video, html.bc-theme-oled #bc-pro-root {
                        filter: invert(1) hue-rotate(180deg) !important;
                    }
                    html.bc-theme-cyber, html.bc-theme-cyber body {
                        filter: invert(0.9) hue-rotate(245deg) saturate(1.3) !important;
                    }
                    html.bc-theme-cyber img, html.bc-theme-cyber video, html.bc-theme-cyber #bc-pro-root {
                        filter: invert(1) hue-rotate(-245deg) !important;
                    }

                    #bc-pro-fab {
                        position: fixed;
                        bottom: 18px;
                        right: 18px;
                        background: linear-gradient(135deg, #2563eb, #7c3aed);
                        color: #fff;
                        border: none;
                        border-radius: 16px;
                        padding: 11px 16px;
                        font-size: 13px;
                        font-weight: 800;
                        letter-spacing: 0.5px;
                        box-shadow: 0 8px 20px rgba(37, 99, 235, 0.45);
                        z-index: 2147483646;
                        font-family: system-ui, -apple-system, sans-serif;
                    }
                    #bc-pro-modal {
                        display: none;
                        position: fixed;
                        inset: 0;
                        background: rgba(0, 0, 0, 0.65);
                        backdrop-filter: blur(6px);
                        z-index: 2147483647;
                        align-items: flex-end;
                        font-family: system-ui, -apple-system, sans-serif;
                    }
                    #bc-pro-modal.open { display: flex; }
                    .bc-sheet {
                        width: 100%;
                        max-height: 84vh;
                        overflow-y: auto;
                        background: #141418;
                        color: #f4f4f5;
                        border-top-left-radius: 24px;
                        border-top-right-radius: 24px;
                        padding: 18px;
                        box-sizing: border-box;
                        border-top: 1px solid #27272a;
                    }
                    .bc-top {
                        display: flex;
                        justify-content: space-between;
                        align-items: center;
                        margin-bottom: 14px;
                    }
                    .bc-badge {
                        background: #2563eb22;
                        color: #60a5fa;
                        padding: 3px 8px;
                        border-radius: 8px;
                        font-size: 11px;
                        font-weight: 700;
                    }
                    .bc-tabs {
                        display: grid;
                        grid-template-columns: repeat(4, 1fr);
                        gap: 6px;
                        margin-bottom: 14px;
                    }
                    .bc-tab {
                        background: #202026;
                        border: 1px solid #2e2e36;
                        color: #a1a1aa;
                        padding: 8px 4px;
                        border-radius: 10px;
                        font-size: 11px;
                        font-weight: 700;
                    }
                    .bc-tab.active {
                        background: #2563eb;
                        color: #fff;
                        border-color: #3b82f6;
                    }
                    .bc-pane { display: none; }
                    .bc-pane.active { display: block; }
                    .bc-card {
                        background: #1c1c22;
                        border: 1px solid #2a2a32;
                        border-radius: 14px;
                        padding: 12px;
                        margin-bottom: 10px;
                    }
                    .bc-inp {
                        width: 100%;
                        background: #121216;
                        border: 1px solid #32323c;
                        color: #fff;
                        padding: 9px 10px;
                        border-radius: 10px;
                        font-size: 14px;
                        box-sizing: border-box;
                        margin-top: 4px;
                        margin-bottom: 8px;
                    }
                    .bc-row { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
                    .bc-btn {
                        width: 100%;
                        background: #2563eb;
                        color: #fff;
                        border: none;
                        padding: 11px;
                        border-radius: 12px;
                        font-weight: 700;
                        font-size: 14px;
                    }
                    .bc-chip-wrap {
                        display: flex; flex-wrap: wrap; gap: 6px;
                        min-height: 36px; margin: 8px 0;
                    }
                    .bc-chip {
                        background: #27272a; padding: 4px 10px;
                        border-radius: 8px; font-weight: 700; font-size: 13px;
                    }
                    .bc-sim-btns {
                        display: grid; grid-template-columns: repeat(6, 1fr); gap: 5px;
                    }
                    .bc-sim-btns button {
                        background: #27272a; border: 1px solid #3f3f46; color: #fff;
                        padding: 8px 0; border-radius: 8px; font-weight: 700;
                    }
                `;
                document.head.appendChild(style);

                const root = document.createElement('div');
                root.id = 'bc-pro-root';
                root.innerHTML = `
                    <button id="bc-pro-fab">⚡ MOD</button>
                    <div id="bc-pro-modal">
                        <div class="bc-sheet">
                            <div class="bc-top">
                                <div>
                                    <b style="font-size:17px;">BilimClass Pro</b>
                                    <span class="bc-badge">v1.0</span>
                                </div>
                                <button id="bc-close" style="background:#27272a;border:none;color:#fff;width:30px;height:30px;border-radius:50%;">✕</button>
                            </div>

                            <div class="bc-tabs">
                                <button class="bc-tab active" data-t="term">Четверть</button>
                                <button class="bc-tab" data-t="sim">Симулятор</button>
                                <button class="bc-tab" data-t="theme">Темы/Пранк</button>
                                <button class="bc-tab" data-t="tools">ДЗ/Таймер</button>
                            </div>

                            <div class="bc-pane active" id="pane-term">
                                <div class="bc-card">
                                    <label style="font-size:12px;color:#a1a1aa;">Баллы за ФО (через пробел, макс 10):</label>
                                    <input class="bc-inp" id="bc-fo" placeholder="Например: 9 10 8 9">
                                    <div class="bc-row">
                                        <div>
                                            <label style="font-size:12px;color:#a1a1aa;">Набрано за СОР:</label>
                                            <input class="bc-inp" id="bc-sor-got" type="number" placeholder="14">
                                        </div>
                                        <div>
                                            <label style="font-size:12px;color:#a1a1aa;">Макс за СОР:</label>
                                            <input class="bc-inp" id="bc-sor-max" type="number" placeholder="15">
                                        </div>
                                    </div>
                                    <div class="bc-row">
                                        <div>
                                            <label style="font-size:12px;color:#a1a1aa;">Набрано за СОЧ:</label>
                                            <input class="bc-inp" id="bc-soch-got" type="number" placeholder="22">
                                        </div>
                                        <div>
                                            <label style="font-size:12px;color:#a1a1aa;">Макс за СОЧ (0 если нет):</label>
                                            <input class="bc-inp" id="bc-soch-max" type="number" placeholder="25">
                                        </div>
                                    </div>
                                    <button class="bc-btn" id="bc-calc-term">Посчитать четверть</button>
                                </div>
                                <div class="bc-card" id="bc-term-res" style="font-size:13px;line-height:1.5;color:#d4d4d8;">
                                    Введи баллы выше: пороги — <b>5</b> (от 85%), <b>4</b> (от 65%), <b>3</b> (от 40%).
                                </div>
                            </div>

                            <div class="bc-pane" id="pane-sim">
                                <div class="bc-card">
                                    <div style="display:flex;justify-content:space-between;align-items:center;">
                                        <span>Средний балл: <b id="bc-sim-avg" style="color:#34d399;font-size:16px;">0.00</b></span>
                                        <span id="bc-scan-btn" style="color:#60a5fa;font-size:12px;font-weight:700;">↻ Взять со страницы</span>
                                    </div>
                                    <div class="bc-chip-wrap" id="bc-sim-list"></div>
                                    <div class="bc-sim-btns">
                                        <button data-g="10">+10</button>
                                        <button data-g="9">+9</button>
                                        <button data-g="8">+8</button>
                                        <button data-g="5">+5</button>
                                        <button data-g="4">+4</button>
                                        <button id="bc-sim-clr" style="color:#f87171;">Сброс</button>
                                    </div>
                                </div>
                            </div>

                            <div class="bc-pane" id="pane-theme">
                                <div class="bc-card">
                                    <div style="font-size:13px;font-weight:700;margin-bottom:8px;">Тема интерфейса</div>
                                    <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;">
                                        <button class="bc-tab" id="th-def">Светлая</button>
                                        <button class="bc-tab" id="th-oled">OLED Тьма</button>
                                        <button class="bc-tab" id="th-cyber">Киберпанк</button>
                                    </div>
                                </div>
                                <div class="bc-card">
                                    <div style="font-size:13px;font-weight:700;margin-bottom:4px;">Режим пранка (Редактор)</div>
                                    <div style="font-size:12px;color:#a1a1aa;margin-bottom:10px;">Позволяет нажать на любую оценку на сайте и изменить цифру прямо на экране.</div>
                                    <button class="bc-btn" id="bc-prank-btn" style="background:#7c3aed;">Включить редактирование страницы</button>
                                </div>
                            </div>

                            <div class="bc-pane" id="pane-tools">
                                <div class="bc-card">
                                    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
                                        <span style="font-size:13px;font-weight:700;">Таймер подготовки</span>
                                        <b id="bc-timer-val" style="font-size:18px;color:#60a5fa;">25:00</b>
                                    </div>
                                    <div class="bc-row">
                                        <button class="bc-tab" id="bc-t-25">Старт 25 мин</button>
                                        <button class="bc-tab" id="bc-t-45">Старт 45 мин</button>
                                    </div>
                                </div>
                                <div class="bc-card">
                                    <div style="font-size:13px;font-weight:700;margin-bottom:6px;">Заметки к ДЗ (автосохранение)</div>
                                    <textarea class="bc-inp" id="bc-notes" rows="4" placeholder="Запиши сюда что задали или шпору..."></textarea>
                                </div>
                            </div>
                        </div>
                    </div>
                `;
                document.body.appendChild(root);

                const modal = document.getElementById('bc-pro-modal');
                document.getElementById('bc-pro-fab').onclick = () => modal.classList.add('open');
                document.getElementById('bc-close').onclick = () => modal.classList.remove('open');
                modal.onclick = (e) => { if (e.target === modal) modal.classList.remove('open'); };

                document.querySelectorAll('.bc-tab[data-t]').forEach(btn => {
                    btn.onclick = () => {
                        document.querySelectorAll('.bc-tab[data-t]').forEach(b => b.classList.remove('active'));
                        document.querySelectorAll('.bc-pane').forEach(p => p.classList.remove('active'));
                        btn.classList.add('active');
                        document.getElementById('pane-' + btn.dataset.t).classList.add('active');
                    };
                });

                document.getElementById('bc-calc-term').onclick = () => {
                    const foArr = document.getElementById('bc-fo').value.trim().split(/[\s,;]+/).map(Number).filter(n => !isNaN(n) && n > 0);
                    const sorGot = Number(document.getElementById('bc-sor-got').value) || 0;
                    const sorMax = Number(document.getElementById('bc-sor-max').value) || 0;
                    const sochGot = Number(document.getElementById('bc-soch-got').value) || 0;
                    const sochMax = Number(document.getElementById('bc-soch-max').value) || 0;

                    let foPct = 0;
                    if (foArr.length > 0) {
                        const foSum = foArr.reduce((a, b) => a + b, 0);
                        foPct = (foSum / (foArr.length * 10)) * 100;
                    }
                    const sorPct = sorMax > 0 ? (sorGot / sorMax) * 100 : 0;
                    const sochPct = sochMax > 0 ? (sochGot / sochMax) * 100 : 0;

                    let total = 0;
                    if (sochMax > 0) {
                        total = (foPct * 0.25) + (sorPct * 0.25) + (sochPct * 0.50);
                    } else {
                        total = (foPct * 0.50) + (sorPct * 0.50);
                    }

                    let mark = 2;
                    if (total >= 84.5) mark = 5;
                    else if (total >= 64.5) mark = 4;
                    else if (total >= 39.5) mark = 3;

                    const resBox = document.getElementById('bc-term-res');
                    resBox.innerHTML = `
                        Итоговый процент: <b style="color:#34d399;font-size:16px;">${total.toFixed(1)}%</b><br>
                        Оценка за четверть: <b style="color:#60a5fa;font-size:18px;">${mark}</b><br>
                        <span style="color:#a1a1aa;font-size:12px;">ФО: ${foPct.toFixed(0)}% | СОР: ${sorPct.toFixed(0)}% ${sochMax > 0 ? '| СОЧ: ' + sochPct.toFixed(0) + '%' : ''}</span>
                    `;
                };

                let simGrades = [];
                function renderSim() {
                    const list = document.getElementById('bc-sim-list');
                    const avgEl = document.getElementById('bc-sim-avg');
                    list.innerHTML = '';
                    if (!simGrades.length) { avgEl.textContent = '0.00'; return; }
                    const avg = simGrades.reduce((a, b) => a + b, 0) / simGrades.length;
                    avgEl.textContent = avg.toFixed(2);
                    simGrades.forEach((g, i) => {
                        const c = document.createElement('span');
                        c.className = 'bc-chip';
                        c.textContent = g;
                        c.onclick = () => { simGrades.splice(i, 1); renderSim(); };
                        list.appendChild(c);
                    });
                }
                document.getElementById('bc-scan-btn').onclick = () => {
                    const found = [];
                    document.querySelectorAll('td, span').forEach(el => {
                        if (!el.closest('#bc-pro-root') && el.children.length === 0) {
                            const t = el.textContent.trim();
                            if (/^(10|[2-9])$/.test(t) && el.closest('table')) found.push(Number(t));
                        }
                    });
                    if (found.length) { simGrades = found; renderSim(); }
                };
                document.querySelectorAll('.bc-sim-btns button[data-g]').forEach(b => {
                    b.onclick = () => { simGrades.push(Number(b.dataset.g)); renderSim(); };
                });
                document.getElementById('bc-sim-clr').onclick = () => { simGrades = []; renderSim(); };

                function applyTheme(name) {
                    document.documentElement.classList.remove('bc-theme-oled', 'bc-theme-cyber');
                    if (name === 'oled') document.documentElement.classList.add('bc-theme-oled');
                    if (name === 'cyber') document.documentElement.classList.add('bc-theme-cyber');
                    localStorage.setItem('bc_pro_theme', name);
                }
                applyTheme(localStorage.getItem('bc_pro_theme') || 'def');
                document.getElementById('th-def').onclick = () => applyTheme('def');
                document.getElementById('th-oled').onclick = () => applyTheme('oled');
                document.getElementById('th-cyber').onclick = () => applyTheme('cyber');

                let prankOn = false;
                document.getElementById('bc-prank-btn').onclick = function() {
                    prankOn = !prankOn;
                    document.body.contentEditable = prankOn ? 'true' : 'false';
                    this.textContent = prankOn ? 'Выключить редактирование' : 'Включить редактирование страницы';
                    this.style.background = prankOn ? '#dc2626' : '#7c3aed';
                    if (prankOn) modal.classList.remove('open');
                };

                const notes = document.getElementById('bc-notes');
                notes.value = localStorage.getItem('bc_pro_notes') || '';
                notes.oninput = () => localStorage.setItem('bc_pro_notes', notes.value);

                let timerInt;
                function startTimer(mins) {
                    clearInterval(timerInt);
                    let sec = mins * 60;
                    timerInt = setInterval(() => {
                        sec--;
                        const m = String(Math.floor(sec / 60)).padStart(2, '0');
                        const s = String(sec % 60).padStart(2, '0');
                        document.getElementById('bc-timer-val').textContent = m + ':' + s;
                        if (sec <= 0) clearInterval(timerInt);
                    }, 1000);
                }
                document.getElementById('bc-t-25').onclick = () => startTimer(25);
                document.getElementById('bc-t-45').onclick = () => startTimer(45);
            })();
        """;
        webView.evaluateJavascript(modScript, null);
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }
}
