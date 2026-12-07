(function () {
    'use strict';
    const LS = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? d; } catch { return d; } };
    const SS = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
    const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

    // === 1. ПЕРЕХВАТ ДАННЫХ + АВТОМИГРАЦИЯ ===
    if (!window.__bosHook6) {
        window.__bosHook6 = true;
        window.__bosAuth = null;
        let st = LS('bos_v6', null) || LS('bos_store_v6', null) || LS('bos_store_v5', null) || {};
        window.__bosStore = Object.assign({ subjects: {}, marks: {}, timetable: {}, diary: {}, urls: [], updatedAt: 0 }, st);
        let tm = null, gotNew = false;

        const addMin = (t, m) => {
            const [h, mn] = String(t || '08:30').split(':').map(Number);
            const tot = (h || 0) * 60 + (mn || 0) + m;
            return String(Math.floor(tot / 60) % 24).padStart(2, '0') + ':' + String(tot % 60).padStart(2, '0');
        };
        const toDow = s => {
            const p = String(s || '').split('.');
            const d = p.length === 3 ? new Date(Date.UTC(+p[2], +p[1] - 1, +p[0], 12)) : new Date(s);
            return isNaN(d) ? -1 : d.getUTCDay();
        };
        const saveSoon = m => {
            if (m) gotNew = true;
            clearTimeout(tm);
            tm = setTimeout(() => {
                window.__bosStore.updatedAt = Date.now();
                SS('bos_v6', window.__bosStore);
                const g = gotNew; gotNew = false;
                if (window.__bosOnData) window.__bosOnData(g);
            }, 130);
        };

        function ingest(url, res) {
            if (!res || typeof res !== 'object') return;
            const S = window.__bosStore;
            let ch = false, gm = false;
            if ((url.includes('/diary/quarter') || url.includes('/diary?')) && !S.urls.includes(url)) {
                S.urls.push(url);
                if (S.urls.length > 30) S.urls.shift();
            }
            if (url.includes('/diary/quarter') && Array.isArray(res.data)) {
                res.data.forEach(it => {
                    if (!it?.subjectId) return;
                    const id = String(it.subjectId), nm = it.subjectName || S.subjects[id]?.name || ('Предмет ' + id);
                    const sorL = [], sochL = [];
                    (it.schedules || []).forEach(sc => {
                        if (sc.type === 'sor' && sc.markMax) sorL.push({ date: sc.date || '', max: +sc.markMax });
                        if (sc.type === 'soch' && sc.markMax) sochL.push({ date: sc.date || '', max: +sc.markMax });
                        if (sc.date && sc.timeStart) {
                            const dow = toDow(sc.date), start = String(sc.timeStart).slice(0, 5);
                            if (dow >= 1 && dow <= 6 && start) {
                                S.timetable[dow] = S.timetable[dow] || {};
                                const k = start + '_' + id, prev = S.timetable[dow][k] || {};
                                S.timetable[dow][k] = { start, end: addMin(start, 45), id, name: nm, room: prev.room || '' };
                            }
                        }
                    });
                    const prev = S.subjects[id] || {};
                    S.subjects[id] = {
                        id, name: nm, periodType: it.periodType || prev.periodType || 'quarter',
                        scoreType: it.scoreType || prev.scoreType || 'mark',
                        sorList: sorL.length ? sorL : (prev.sorList || []),
                        sochList: sochL.length ? sochL : (prev.sochList || [])
                    };
                    ch = true;
                });
            }
            if (url.includes('/subjects') && Array.isArray(res.data)) {
                res.data.forEach(it => {
                    const id = String(it.subjectId || it.id || ''), nm = it.subjectName || it.name || '';
                    if (id && nm && !S.subjects[id]) {
                        S.subjects[id] = { id, name: nm, periodType: 'quarter', scoreType: 'mark', sorList: [], sochList: [] };
                        ch = true;
                    }
                });
            }
            if (url.includes('/diary/quarter') && res.data && !Array.isArray(res.data)) {
                Object.entries(res.data).forEach(([u, row]) => {
                    if (row && typeof row === 'object') { S.marks[u] = row; ch = true; gm = true; }
                });
            }
            if (url.includes('/diary?') && res.data) {
                const walk = n => {
                    if (!n || typeof n !== 'object') return;
                    if (Array.isArray(n)) return n.forEach(walk);
                    const nm = n.subjectName || n.subject?.name, stt = n.timeStart ? String(n.timeStart).slice(0, 5) : '';
                    if (nm && n.date && stt) {
                        const dow = toDow(n.date);
                        if (dow >= 1 && dow <= 6) {
                            const id = String(n.subjectId || nm), k = stt + '_' + id;
                            S.timetable[dow] = S.timetable[dow] || {};
                            const prev = S.timetable[dow][k] || {};
                            S.timetable[dow][k] = {
                                start: stt, end: n.timeEnd ? String(n.timeEnd).slice(0, 5) : addMin(stt, 45),
                                id, name: nm, room: n.cabinet || n.room || n.classroom || prev.room || ''
                            };
                            const files = [];
                            (n.files || n.attachments || []).forEach(f => {
                                const u = f?.url || f?.link || f?.path;
                                if (u) files.push({ name: f.name || f.fileName || 'Файл урока', url: u });
                            });
                            S.diary[dow + '_' + stt] = {
                                topic: n.topic || n.theme || n.lessonTopic || S.diary[dow + '_' + stt]?.topic || '',
                                hw: n.homework || n.homeTask || n.task || S.diary[dow + '_' + stt]?.hw || '',
                                files: files.length ? files : (S.diary[dow + '_' + stt]?.files || [])
                            };
                            ch = true;
                        }
                    }
                    Object.values(n).forEach(v => { if (typeof v === 'object') walk(v); });
                };
                walk(res.data);
            }
            if (ch) saveSoon(gm);
        }

        const oOpen = XMLHttpRequest.prototype.open, oHdr = XMLHttpRequest.prototype.setRequestHeader, oSend = XMLHttpRequest.prototype.send;
        XMLHttpRequest.prototype.open = function (m, u) { this.__u = String(u || ''); return oOpen.apply(this, arguments); };
        XMLHttpRequest.prototype.setRequestHeader = function (k, v) { if (String(k).toLowerCase() === 'authorization' && v) window.__bosAuth = String(v); return oHdr.apply(this, arguments); };
        XMLHttpRequest.prototype.send = function () {
            this.addEventListener('load', function () {
                if (this.__u?.includes('bilimclass.kz')) try { ingest(this.__u, JSON.parse(this.responseText)); } catch {}
            });
            return oSend.apply(this, arguments);
        };
        const oFetch = window.fetch;
        window.fetch = function (inp) {
            const u = typeof inp === 'string' ? inp : (inp?.url || '');
            return oFetch.apply(this, arguments).then(r => {
                if (u.includes('bilimclass.kz')) r.clone().json().then(j => ingest(u, j)).catch(() => {});
                return r;
            });
        };
    }

    if (window.__bosUI6 || !document.body) return;
    window.__bosUI6 = true;

    let vp = document.querySelector('meta[name="viewport"]') || document.head.appendChild(Object.assign(document.createElement('meta'), { name: 'viewport' }));
    vp.content = 'width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no';

    // === 2. НАСТРОЙКИ, ТЕМЫ, ПОП-ЗВУК И КОНФЕТТИ ===
    const CFG = Object.assign({
        theme: 'ios_dark', autoTheme: false, sound: true, hap: true, wake: false, notif: true, intrigue: false,
        layout: ['sched', 'holidays', 'pet', 'bento', 'advisor', 'upcoming', 'recent']
    }, LS('bos_cfg6', {}));
    const saveCfg = () => SS('bos_cfg6', CFG);

    const THEMES = {
        ios_dark: { n: 'iOS OLED', l: 0, bg: '#000', s1: '#121215', s2: '#1C1C20', s3: '#2C2C32', gl: 'rgba(20,20,25,.76)', bd: 'rgba(255,255,255,.09)', tx: '#F5F5F7', mu: '#8E8E93', ac: '#0A84FF', as: 'rgba(10,132,255,.16)', gr: '#30D158', or: '#FF9F0A', rd: '#FF453A' },
        pixel_sage: { n: 'Pixel Sage', l: 0, bg: '#0C110E', s1: '#141B17', s2: '#1E2721', s3: '#2A352E', gl: 'rgba(20,27,23,.78)', bd: 'rgba(196,238,208,.10)', tx: '#E6EFE8', mu: '#8F9E94', ac: '#8DD6A3', as: 'rgba(141,214,163,.16)', gr: '#8DD6A3', or: '#F2C17D', rd: '#F28B82' },
        nothing: { n: 'Nothing Dot', l: 0, bg: '#000', s1: '#101010', s2: '#1A1A1A', s3: '#272727', gl: 'rgba(16,16,16,.80)', bd: 'rgba(255,255,255,.13)', tx: '#FFF', mu: '#8A8A8A', ac: '#D71921', as: 'rgba(215,25,33,.18)', gr: '#FFF', or: '#B5B5B5', rd: '#D71921' },
        ios_light: { n: 'iOS Light', l: 1, bg: '#F2F2F7', s1: '#FFF', s2: '#EFEFF4', s3: '#E2E2E8', gl: 'rgba(255,255,255,.78)', bd: 'rgba(0,0,0,.08)', tx: '#1C1C1E', mu: '#6E6E73', ac: '#007AFF', as: 'rgba(0,122,255,.12)', gr: '#34C759', or: '#FF9500', rd: '#FF3B30' }
    };

    let actx = null;
    function pop(type = 'tap') {
        if (!CFG.sound) return;
        try {
            actx = actx || new (window.AudioContext || window.webkitAudioContext)();
            if (actx.state === 'suspended') actx.resume();
            const now = actx.currentTime;
            const tone = (f1, f2, dur, vol, wave = 'sine', delay = 0) => {
                const o = actx.createOscillator(), g = actx.createGain();
                o.type = wave; o.frequency.setValueAtTime(f1, now + delay);
                o.frequency.exponentialRampToValueAtTime(f2, now + delay + dur);
                g.gain.setValueAtTime(vol, now + delay);
                g.gain.exponentialRampToValueAtTime(0.001, now + delay + dur);
                o.connect(g); g.connect(actx.destination);
                o.start(now + delay); o.stop(now + delay + dur + 0.01);
            };
            if (type === 'tap') tone(520, 260, 0.045, 0.07);
            else if (type === 'tab') tone(640, 400, 0.05, 0.07);
            else if (type === 'coin') { tone(760, 960, 0.06, 0.08); tone(1040, 1320, 0.08, 0.07, 'sine', 0.055); }
            else if (type === 'ok') { tone(520, 660, 0.06, 0.08); tone(780, 1020, 0.09, 0.07, 'sine', 0.06); }
            else if (type === 'bad') tone(200, 110, 0.11, 0.09, 'triangle');
        } catch {}
    }
    const hap = k => { if (CFG.hap && window.BilimNative) window.BilimNative.haptic(k || 'tick'); };
    const fx = (s = 'tap', h = 'tick') => { pop(s); hap(h); };

    function confetti() {
        const cols = ['var(--ac)', 'var(--gr)', 'var(--or)', '#fff'];
        for (let i = 0; i < 18; i++) {
            const p = document.createElement('div');
            p.className = 'bos-cf';
            p.style.cssText = `left:${35 + Math.random() * 30}%;top:40%;background:${cols[i % 4]};--dx:${(Math.random() - .5) * 220}px;--dy:${-60 - Math.random() * 140}px;`;
            document.body.appendChild(p);
            setTimeout(() => p.remove(), 850);
        }
    }

    const IC = {
        home: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><path d="M3 10.5L12 3l9 7.5M5 9.5V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9.5"/></svg>',
        sched: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><rect x="3" y="4" width="18" height="17" rx="3"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>',
        grades: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><rect x="3" y="12" width="4" height="9" rx="1"/><rect x="10" y="7" width="4" height="14" rx="1"/><rect x="17" y="3" width="4" height="18" rx="1"/></svg>',
        pet: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><circle cx="11" cy="4" r="2"/><circle cx="18" cy="8" r="2"/><circle cx="20" cy="16" r="2"/><path d="M9 10a5 5 0 0 1 5 5v3.5a3.5 3.5 0 0 1-6.8 1.1Q6.5 17.5 4.5 16.8A3.5 3.5 0 0 1 5.5 10Z"/></svg>',
        sync: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M21 12a9 9 0 0 0-9-9 9.7 9.7 0 0 0-6.7 2.7L3 8m0-5v5h5M3 12a9 9 0 0 0 9 9 9.7 9.7 0 0 0 6.7-2.7L21 16m-5 0h5v5"/></svg>',
        search: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>',
        gear: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9c.3.6.9 1 1.5 1H21a2 2 0 1 1 0 4h-.1c-.6 0-1.2.4-1.5 1z"/></svg>',
        x: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>',
        plus: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
        chk: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><polyline points="20 6 9 17 4 12"/></svg>'
    };

    // === 3. СТИЛИ (Блюр на стекле + пружинные 120 FPS анимации) ===
    document.head.appendChild(Object.assign(document.createElement('style'), { textContent: `
        :root{--bg:#000;--s1:#121215;--s2:#1C1C20;--s3:#2C2C32;--gl:rgba(20,20,25,.76);--bd:rgba(255,255,255,.09);--tx:#F5F5F7;--mu:#8E8E93;--ac:#0A84FF;--as:rgba(10,132,255,.16);--gr:#30D158;--or:#FF9F0A;--rd:#FF453A;--sp:cubic-bezier(.22,1,.36,1)}
        #bos-app{position:fixed;inset:0;background:var(--bg);color:var(--tx);font-family:-apple-system,BlinkMacSystemFont,"SF Pro Display","Google Sans",Roboto,sans-serif;z-index:2147483640;display:flex;flex-direction:column;font-variant-numeric:tabular-nums;-webkit-tap-highlight-color:transparent;transition:opacity .25s,transform .3s var(--sp);will-change:transform,opacity}
        #bos-app.min{opacity:0;pointer-events:none;transform:translate3d(0,18px,0) scale(.95)}
        #bos-island{position:fixed;top:10px;left:50%;transform:translate3d(-50%,0,0);background:var(--gl);backdrop-filter:blur(22px) saturate(180%);-webkit-backdrop-filter:blur(22px) saturate(180%);border:1px solid var(--bd);color:var(--tx);border-radius:99px;padding:7px 14px;font-size:12px;font-weight:700;display:flex;align-items:center;gap:7px;z-index:2147483647;box-shadow:0 8px 26px rgba(0,0,0,.32);transition:transform .28s var(--sp),padding .25s var(--sp);white-space:nowrap;max-width:86vw;overflow:hidden}
        #bos-island:active{transform:translate3d(-50%,0,0) scale(.94)}
        #bos-island.pop{transform:translate3d(-50%,0,0) scale(1.06)}
        .i-dot{width:7px;height:7px;border-radius:50%;background:var(--gr);flex-shrink:0}
        #bos-fab{position:fixed;bottom:18px;right:16px;background:var(--gl);backdrop-filter:blur(20px);-webkit-backdrop-filter:blur(20px);color:var(--tx);border:1px solid var(--bd);border-radius:99px;padding:11px 17px;font:700 13px inherit;display:none;align-items:center;gap:8px;z-index:2147483645;box-shadow:0 10px 28px rgba(0,0,0,.4)}
        #bos-fab.show{display:flex;animation:popIn .26s var(--sp)}
        .bos-hd{padding:44px 16px 8px;display:flex;justify-content:space-between;align-items:center;flex-shrink:0}
        .bos-ht{font-size:25px;font-weight:800;letter-spacing:-.03em;user-select:none}
        .bos-hs{font-size:11px;color:var(--mu);font-weight:600}
        .cbtn{width:36px;height:36px;border-radius:50%;background:var(--s2);border:1px solid var(--bd);color:var(--tx);display:flex;align-items:center;justify-content:center;transition:transform .14s var(--sp)}
        .cbtn:active{transform:scale(.88)}
        .cbtn.spin svg{animation:spin .7s linear infinite}
        @keyframes spin{to{transform:rotate(360deg)}}
        .bos-mn{flex:1;overflow-y:auto;padding:4px 14px 102px;-webkit-overflow-scrolling:touch;overscroll-behavior:contain}
        .pg{display:none}.pg.on{display:block;animation:pgIn .28s var(--sp)}
        @keyframes pgIn{from{opacity:0;transform:translate3d(0,12px,0) scale(.985)}to{opacity:1;transform:none}}
        @keyframes popIn{from{opacity:0;transform:scale(.88)}to{opacity:1;transform:none}}
        .card{background:var(--s1);border:1px solid var(--bd);border-radius:22px;padding:14px 15px;margin-bottom:10px;transition:transform .15s var(--sp),background .15s}
        .tap:active{transform:scale(.97);background:var(--s2)}
        .slbl{font-size:12px;font-weight:700;color:var(--mu);margin:14px 5px 7px;display:flex;justify-content:space-between;align-items:center}
        .bento{display:grid;grid-template-columns:1fr 1fr;gap:9px;margin-bottom:10px}.bento .card{margin:0}
        .seg{background:var(--s2);border-radius:13px;padding:3px;display:flex;gap:2px;margin-bottom:10px}
        .seg button{flex:1;background:0;border:0;color:var(--mu);padding:7px 2px;border-radius:10px;font:700 12px inherit;transition:all .2s var(--sp)}
        .seg button.on{background:var(--s1);color:var(--tx);box-shadow:0 2px 7px rgba(0,0,0,.18)}
        .pills{display:flex;gap:6px;overflow-x:auto;padding-bottom:8px;scrollbar-width:none}.pills::-webkit-scrollbar{display:none}
        .pill{background:var(--s1);border:1px solid var(--bd);color:var(--mu);padding:6px 12px;border-radius:99px;font:600 12px inherit;white-space:nowrap;transition:all .18s var(--sp)}
        .pill.on{background:var(--tx);color:var(--bg);border-color:var(--tx)}
        .tag{display:inline-block;font-size:11px;font-weight:700;padding:3px 7px;border-radius:8px;background:var(--s2);color:var(--mu);margin:2px 4px 0 0}
        .chip{display:inline-flex;align-items:center;font-size:11px;font-weight:800;padding:3px 7px;border-radius:8px;margin:3px 4px 0 0;background:var(--s2)}
        .bar{height:6px;background:var(--s3);border-radius:99px;overflow:hidden;margin-top:6px}.bar i{display:block;height:100%;border-radius:99px;transition:width .45s var(--sp)}
        .dock{position:fixed;bottom:14px;left:14px;right:14px;background:var(--gl);backdrop-filter:blur(26px) saturate(190%);-webkit-backdrop-filter:blur(26px) saturate(190%);border:1px solid var(--bd);border-radius:28px;padding:5px;display:grid;grid-template-columns:repeat(4,1fr);gap:3px;box-shadow:0 12px 34px rgba(0,0,0,.32);z-index:2147483642}
        .dock.c3{grid-template-columns:repeat(3,1fr)}
        .dock button{background:0;border:0;color:var(--mu);padding:7px 2px;border-radius:22px;display:flex;flex-direction:column;align-items:center;gap:2px;font:700 10px inherit;transition:all .2s var(--sp)}
        .dock button.on{background:var(--as);color:var(--ac)}.dock button:active{transform:scale(.9)}
        #bos-shbg{display:none;position:fixed;inset:0;background:rgba(0,0,0,.52);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);z-index:2147483646;align-items:flex-end}
        #bos-shbg.open{display:flex;animation:fadeIn .2s}
        @keyframes fadeIn{from{opacity:0}to{opacity:1}}
        .bos-sh{width:100%;max-height:89vh;overflow-y:auto;background:var(--bg);border-top:1px solid var(--bd);border-radius:28px 28px 0 0;padding:10px 16px 32px;box-sizing:border-box;animation:shUp .32s var(--sp)}
        @keyframes shUp{from{transform:translate3d(0,100%,0)}to{transform:none}}
        .sh-h{width:36px;height:4px;border-radius:99px;background:var(--s3);margin:0 auto 12px}
        .btn{width:100%;background:var(--ac);color:#fff;border:0;padding:12px;border-radius:15px;font:700 13px inherit;transition:transform .14s var(--sp)}.btn:active{transform:scale(.96)}
        .btn2{background:var(--s2);border:1px solid var(--bd);color:var(--tx);padding:9px 10px;border-radius:13px;font:700 12px inherit;transition:transform .13s var(--sp)}.btn2:active{transform:scale(.94)}
        .inp{width:100%;background:var(--s2);border:1px solid var(--bd);color:var(--tx);padding:10px 12px;border-radius:13px;font:500 13px inherit;box-sizing:border-box;outline:0}.inp:focus{border-color:var(--ac)}
        .sw{width:46px;height:26px;border-radius:99px;background:var(--s3);position:relative;transition:background .22s;flex-shrink:0}.sw.on{background:var(--gr)}
        .sw:after{content:'';position:absolute;top:3px;left:3px;width:20px;height:20px;border-radius:50%;background:#fff;transition:transform .24s var(--sp)}.sw.on:after{transform:translateX(20px)}
        .blur-g{filter:blur(6px);transition:filter .25s}.blur-g.rev{filter:none}
        .pet-sky{border-radius:22px;padding:16px;display:flex;flex-direction:column;align-items:center;position:relative;border:1px solid var(--bd);margin-bottom:10px;overflow:hidden}
        .sky-m{background:linear-gradient(180deg,#2b4c7e 0%,#d98a5f 100%)}.sky-d{background:linear-gradient(180deg,#1b4d89 0%,#3a86c8 100%)}.sky-e{background:linear-gradient(180deg,#1b1f3b 0%,#9e4770 100%)}.sky-n{background:radial-gradient(rgba(255,255,255,.35) 1px,transparent 1px),linear-gradient(180deg,#060814 0%,#141a33 100%);background-size:26px 26px,100% 100%}
        .dog{animation:dIdle 2.2s ease-in-out infinite;transform-origin:bottom}.dog.happy{animation:dJump .6s var(--sp) infinite}.dog.eat{animation:dEat .32s infinite}
        @keyframes dIdle{0%,100%{transform:translateY(0)}50%{transform:translateY(-3px)}}@keyframes dJump{0%,100%{transform:translateY(0)}50%{transform:translateY(-8px)}}@keyframes dEat{0%,100%{transform:scale(1)}50%{transform:scale(1.1,.92)}}
        .bos-cf{position:fixed;width:7px;height:7px;border-radius:2px;pointer-events:none;z-index:2147483647;animation:cf .8s var(--sp) forwards}
        @keyframes cf{to{transform:translate3d(var(--dx),var(--dy),0) rotate(260deg);opacity:0}}
        .wk-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px}
    ` }));

    // === 4. DOM КАРКАС ===
    const island = document.body.appendChild(Object.assign(document.createElement('div'), { id: 'bos-island', innerHTML: '<span class="i-dot"></span><span id="isl-txt">BilimOS</span>' }));
    const fab = document.body.appendChild(Object.assign(document.createElement('button'), { id: 'bos-fab', innerHTML: '<span class="i-dot" style="background:var(--ac)"></span>В BilimOS' }));
    const app = document.body.appendChild(Object.assign(document.createElement('div'), { id: 'bos-app', innerHTML: `
        <div class="bos-hd">
            <div><div class="bos-ht" id="hdr-t">Обзор</div><div class="bos-hs" id="hdr-s">BilimOS v6 • made by @Amircheki</div></div>
            <div style="display:flex;gap:7px">
                <button class="cbtn" id="b-find">${IC.search}</button>
                <button class="cbtn" id="b-sync">${IC.sync}</button>
                <button class="cbtn" id="b-set">${IC.gear}</button>
            </div>
        </div>
        <div class="bos-mn" id="bos-mn">
            <div class="pg on" id="pg-home"></div>
            <div class="pg" id="pg-sched"></div>
            <div class="pg" id="pg-grades"></div>
            <div class="pg" id="pg-pet"></div>
        </div>
        <div class="dock" id="bos-dock">
            <button class="on" data-p="home">${IC.home}Обзор</button>
            <button data-p="sched">${IC.sched}Уроки</button>
            <button data-p="grades">${IC.grades}Оценки</button>
            <button data-p="pet" id="d-pet">${IC.pet}Питомец</button>
        </div>` }));
    const shBg = document.body.appendChild(Object.assign(document.createElement('div'), { id: 'bos-shbg', innerHTML: '<div class="bos-sh" id="bos-sh"></div>' }));
    shBg.onclick = e => { if (e.target === shBg) closeSh(); };

    const $ = id => document.getElementById(id);
    let islTm = null, islMsg = '';
    function toast(msg) {
        islMsg = msg;
        island.classList.add('pop');
        updateIsland();
        clearTimeout(islTm);
        islTm = setTimeout(() => { islMsg = ''; island.classList.remove('pop'); updateIsland(); }, 2300);
    }

    function openSh(html) { $('bos-sh').innerHTML = '<div class="sh-h"></div>' + html; shBg.classList.add('open'); }
    function closeSh() { fx('tap', 'tick'); shBg.classList.remove('open'); }
    const lockScroll = v => { document.documentElement.style.overflow = document.body.style.overflow = v ? 'hidden' : ''; };
    lockScroll(true);

    // === 5. ВРЕМЯ КЗ (UTC+5), ЧЕТВЕРТИ И КАНИКУЛЫ ===
    const kzNow = () => new Date(Date.now() + 5 * 3600000);
    const todayKey = () => kzNow().toISOString().slice(0, 10);
    const t2m = s => { const [h, m] = String(s || '0:0').split(':').map(Number); return (h || 0) * 60 + (m || 0); };
    const DAYS = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];

    function getQ(dtStr) {
        if (!dtStr) return 0;
        let m = 0, d = 0;
        if (String(dtStr).includes('.')) { const p = dtStr.split('.'); d = +p[0]; m = +p[1]; }
        else { const dt = new Date(dtStr); if (isNaN(dt)) return 0; const k = new Date(dt.getTime() + 5 * 3600000); m = k.getUTCMonth() + 1; d = k.getUTCDate(); }
        if (m === 9 || (m === 10 && d <= 28)) return 1;
        if ((m === 10 && d > 28) || m === 11 || m === 12) return 2;
        if (m === 1 || m === 2 || (m === 3 && d <= 22)) return 3;
        return 4;
    }
    function fmtD(s) {
        if (!s) return '';
        if (String(s).includes('.')) return s.slice(0, 5);
        const d = new Date(s); if (isNaN(d)) return String(s).slice(0, 10);
        const k = new Date(d.getTime() + 5 * 3600000);
        return String(k.getUTCDate()).padStart(2, '0') + '.' + String(k.getUTCMonth() + 1).padStart(2, '0');
    }

    function holidayInfo() {
        const k = kzNow(), y = k.getUTCFullYear(), m = k.getUTCMonth() + 1;
        const ay = m >= 9 ? y : y - 1;
        const qs = [
            { q: 1, s: Date.UTC(ay, 8, 2), e: Date.UTC(ay, 9, 25), lbl: 'осенних каникул' },
            { q: 2, s: Date.UTC(ay, 10, 2), e: Date.UTC(ay, 11, 28), lbl: 'зимних каникул' },
            { q: 3, s: Date.UTC(ay + 1, 0, 8), e: Date.UTC(ay + 1, 2, 20), lbl: 'весенних каникул' },
            { q: 4, s: Date.UTC(ay + 1, 3, 1), e: Date.UTC(ay + 1, 4, 25), lbl: 'летних каникул' }
        ];
        const now = Date.UTC(y, m - 1, k.getUTCDate());
        const cur = qs.find(x => now <= x.e) || qs[3];
        const pct = Math.max(0, Math.min(100, Math.round(((now - cur.s) / Math.max(1, cur.e - cur.s)) * 100)));
        let days = 0;
        for (let t = now; t <= cur.e; t += 86400000) { const dw = new Date(t).getUTCDay(); if (dw >= 1 && dw <= 5) days++; }
        return { q: cur.q, days, pct, lbl: cur.lbl };
    }

    // === 6. СОСТОЯНИЕ, ТЕМА, НАВИГАЦИЯ И СВАЙПЫ ===
    const TABS = ['home', 'sched', 'grades', 'pet'];
    const TITLES = { home: 'Обзор', sched: 'Уроки', grades: 'Оценки', pet: 'Питомец' };
    let tab = 'home', stealth = false, sandboxOn = false, sandboxMap = {};
    let selQ = String(getQ(new Date().toISOString()) || 2);
    let selDay = String((kzNow().getUTCDay() >= 1 && kzNow().getUTCDay() <= 6) ? kzNow().getUTCDay() : 1);
    let gMode = 'subjects', feedF = 'all', sMode = 'day';
    let focus = { left: 0, total: 0, subj: '', int: null };
    let arcadeRAF = null;

    function applyTheme() {
        const h = kzNow().getUTCHours();
        const k = CFG.autoTheme ? ((h >= 7 && h < 19) ? 'ios_light' : 'ios_dark') : CFG.theme;
        const t = THEMES[k] || THEMES.ios_dark, r = document.documentElement.style;
        Object.entries({ bg: t.bg, s1: t.s1, s2: t.s2, s3: t.s3, gl: t.gl, bd: t.bd, tx: t.tx, mu: t.mu, ac: t.ac, as: t.as, gr: t.gr, or: t.or, rd: t.rd }).forEach(([a, b]) => r.setProperty('--' + a, b));
        if (window.BilimNative) {
            window.BilimNative.setStatusBar(t.bg, !!t.l);
            window.BilimNative.setHaptics(!!CFG.hap);
            window.BilimNative.setKeepScreen(!!CFG.wake);
        }
    }
    applyTheme();

    function stopArcade() { if (arcadeRAF) { cancelAnimationFrame(arcadeRAF); arcadeRAF = null; } }
    function switchTab(id) {
        if (stealth && id === 'pet') id = 'home';
        stopArcade();
        tab = id; fx('tab', 'tick');
        $('hdr-t').textContent = TITLES[id];
        document.querySelectorAll('#bos-dock button').forEach(b => b.classList.toggle('on', b.dataset.p === id));
        document.querySelectorAll('.pg').forEach(p => p.classList.toggle('on', p.id === 'pg-' + id));
        renderTab(id);
    }
    document.querySelectorAll('#bos-dock button').forEach(b => b.onclick = () => switchTab(b.dataset.p));

    // Свайпы между вкладками
    let sx = 0, sy = 0;
    $('bos-mn').addEventListener('touchstart', e => {
        if (e.target.closest('input,.pills,canvas')) { sx = 0; return; }
        sx = e.touches[0].clientX; sy = e.touches[0].clientY;
    }, { passive: true });
    $('bos-mn').addEventListener('touchend', e => {
        if (!sx) return;
        const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
        sx = 0;
        if (Math.abs(dx) > 65 && Math.abs(dx) > Math.abs(dy) * 1.8) {
            const list = stealth ? ['home', 'sched', 'grades'] : TABS;
            const i = list.indexOf(tab) + (dx < 0 ? 1 : -1);
            if (list[i]) switchTab(list[i]);
        }
    }, { passive: true });

    // Двойной тап по заголовку — стелс-режим
    let lastTap = 0;
    $('hdr-t').onclick = () => {
        if (Date.now() - lastTap < 350) {
            stealth = !stealth; fx('ok', 'heavy');
            $('d-pet').style.display = stealth ? 'none' : 'flex';
            $('bos-dock').classList.toggle('c3', stealth);
            if (stealth && tab === 'pet') switchTab('home');
            renderAll();
            toast(stealth ? 'Стелс-режим ВКЛ' : 'Обычный режим');
        }
        lastTap = Date.now();
    };

    const openWeb = () => { fx('tap', 'tap'); closeSh(); app.classList.add('min'); fab.classList.add('show'); lockScroll(false); };
    const openApp = () => { fx('ok', 'tap'); app.classList.remove('min'); fab.classList.remove('show'); lockScroll(true); renderAll(); };
    fab.onclick = openApp;
    window.__bosBack = () => {
        if (shBg.classList.contains('open')) { closeSh(); return true; }
        if (app.classList.contains('min')) return false;
        if (tab !== 'home') { switchTab('home'); return true; }
        return false;
    };
    setInterval(() => {
        if ((location.href.includes('login') || location.href.includes('auth') || document.querySelector('input[type="password"]')) && !app.classList.contains('min')) {
            app.classList.add('min'); fab.classList.add('show'); lockScroll(false);
        }
    }, 1200);

    $('b-sync').onclick = function () {
        fx('tap', 'tap'); this.classList.add('spin');
        const urls = window.__bosStore.urls || [];
        if (urls.length) {
            const h = window.__bosAuth ? { Authorization: window.__bosAuth } : {};
            Promise.all(urls.map(u => fetch(u, { credentials: 'include', headers: h }).catch(() => null))).finally(() => {
                this.classList.remove('spin'); toast('Журнал обновлён'); renderAll();
            });
        } else { setTimeout(() => this.classList.remove('spin'), 700); window.BilimNative ? window.BilimNative.reload() : location.reload(); }
    };

    // === 7. ПИТОМЕЦ, КВЕСТЫ, АЧИВКИ, СТРИК, ПОГОДА ===
    const loadPet = () => Object.assign({
        name: 'Пиксель', xp: 0, lv: 1, hun: 80, coins: 25, combo: 0, gear: 'auto', best: 0,
        lastTick: Date.now(), treats: { k: 1, b: 0, s: 0 }, claimed: [],
        streak: { days: 1, last: todayKey(), freeze: false },
        qDay: todayKey(), qClaim: [], hwDoneDay: 0, ach: []
    }, LS('bos_pet6', {}));
    const savePet = p => SS('bos_pet6', p);

    function dogSVG(mood, lv, gear, sz = 80) {
        const m = kzNow().getUTCMonth() + 1, winter = (m === 12 || m <= 2);
        const eyes = (mood === 'happy' || mood === 'eat') ? '<rect x="5" y="4" width="2" height="1" fill="var(--bg)"/><rect x="10" y="4" width="2" height="1" fill="var(--bg)"/>'
            : '<rect x="5" y="4" width="1" height="2" fill="var(--bg)"/><rect x="10" y="4" width="1" height="2" fill="var(--bg)"/>';
        const visor = (gear === 'visor' || (lv >= 3 && gear === 'auto')) ? '<rect x="4" y="4" width="8" height="2" fill="var(--ac)" opacity=".9"/>' : '';
        const crown = (gear === 'crown' || (lv >= 6 && gear === 'auto')) ? '<rect x="5" y="0" width="1" height="2" fill="var(--or)"/><rect x="7" y="0" width="2" height="2" fill="var(--or)"/><rect x="10" y="0" width="1" height="2" fill="var(--or)"/>' : '';
        const scarf = winter ? '<rect x="3" y="8" width="10" height="2" fill="var(--rd)"/><rect x="11" y="9" width="2" height="3" fill="var(--rd)"/>' : '<rect x="4" y="8" width="8" height="1" fill="var(--ac)"/>';
        return `<svg class="dog ${mood}" width="${sz}" height="${Math.round(sz * .88)}" viewBox="0 0 16 14" shape-rendering="crispEdges">${crown}<rect x="1" y="6" width="1" height="2" fill="var(--tx)"/><rect x="2" y="7" width="1" height="2" fill="var(--tx)"/><rect x="3" y="1" width="2" height="3" fill="var(--tx)"/><rect x="11" y="1" width="2" height="3" fill="var(--tx)"/><rect x="4" y="2" width="8" height="6" fill="var(--tx)"/><rect x="3" y="3" width="10" height="4" fill="var(--tx)"/>${eyes}${visor}<rect x="7" y="6" width="2" height="1" fill="var(--bg)"/>${scarf}<rect x="3" y="9" width="9" height="3" fill="var(--tx)"/><rect x="3" y="12" width="2" height="2" fill="var(--tx)"/><rect x="6" y="12" width="2" height="2" fill="var(--tx)"/><rect x="10" y="12" width="2" height="2" fill="var(--tx)"/></svg>`;
    }

    function syncPet(data) {
        const p = loadPet(), now = Date.now(), tk = todayKey();
        const hrs = Math.max(0, (now - p.lastTick) / 3600000);
        if (hrs >= 0.5) { p.hun = Math.max(15, Math.round(p.hun - hrs * 2)); p.lastTick = now; }
        if (p.qDay !== tk) { p.qDay = tk; p.qClaim = []; p.hwDoneDay = 0; }

        let gained = 0, tens = 0, badToday = false, anyToday = false, absent = 0;
        Object.values(window.__bosStore.marks || {}).forEach(row => {
            if (row.attendance === 'missing_without_reason') absent++;
            [['fo', row.formattedScore], ['sor', row.sor], ['soch', row.soch]].forEach(([k, o]) => {
                if (!o || o.mark == null) return;
                const m = +o.mark, mx = +(o.markMax || 10);
                if (k === 'fo' && m >= 10) tens++;
                if (String(o.date || '').slice(0, 10) === tk) { anyToday = true; if (k === 'fo' && m < 8) badToday = true; }
                const id = o.markUuid || (k + o.date + o.subjectId + m);
                if (p.claimed.includes(id)) return;
                p.claimed.push(id);
                if (k === 'fo' && m >= 10) { p.combo++; const mul = p.combo >= 3 ? 2 : 1; p.treats.k += mul; p.coins += 5 * mul; gained += mul; }
                else if (k === 'fo') p.combo = 0;
                else if (k === 'sor' && mx > 0 && m / mx >= 0.8) { p.treats.b++; p.coins += 15; gained++; }
                else if (k === 'soch' && mx > 0 && m / mx >= 0.8) { p.treats.s++; p.coins += 30; gained++; }
            });
        });

        // Стрик
        if (p.streak.last !== tk) {
            if (badToday && !p.streak.freeze) p.streak.days = 1;
            else { p.streak.days++; if (badToday) p.streak.freeze = false; }
            p.streak.last = tk;
        }
        // Ачивки
        const achs = new Set(p.ach || []);
        if (tens >= 5) achs.add('Снайпер');
        if (data?.list?.some(s => s.diff > 0)) achs.add('Камбэк');
        if (absent === 0 && (data?.att?.present || 0) >= 5) achs.add('Железный');
        if (p.lv >= 5) achs.add('Альфа');
        if (p.best >= 30) achs.add('Геймер');
        p.ach = [...achs];
        savePet(p);
        if (gained > 0) { pop('coin'); toast(`Питомец получил угощения: +${gained}`); }
        return { p, badToday, anyToday };
    }

    // === 8. ВЫЧИСЛЕНИЕ ОЦЕНОК, ПРОШЛОЙ ЧЕТВЕРТИ И ГРАФИКА ===
    function calcQuarterRaw(qStr) {
        const S = window.__bosStore, map = {};
        Object.values(S.subjects || {}).forEach(s => map[s.id] = { ...s, fo: [], sor: [], soch: [] });
        const att = { present: 0, sick: 0, absent: 0 }, allMarks = [];

        Object.values(S.marks || {}).forEach(row => {
            if (row.attendance === 'was_in_class') att.present++;
            else if (row.attendance === 'missing_by_sick') att.sick++;
            else if (row.attendance === 'missing_without_reason') att.absent++;
            [['fo', row.formattedScore], ['sor', row.sor], ['soch', row.soch]].forEach(([type, o]) => {
                if (!o || o.mark == null || !o.subjectId) return;
                const sid = String(o.subjectId);
                if (!map[sid]) map[sid] = { id: sid, name: 'Предмет ' + sid, periodType: 'quarter', scoreType: 'mark', sorList: [], sochList: [], fo: [], sor: [], soch: [] };
                const q = getQ(o.date);
                const e = { type, q, mark: +o.mark, max: +(o.markMax || 10), raw: o.date || '', d: fmtD(o.date), comm: o.comment || '', subj: map[sid].name, sid };
                allMarks.push(e);
                const qn = +qStr;
                const ok = qStr === 'all' || (map[sid].periodType === 'halfyear' ? ((qn <= 2 && q <= 2) || (qn >= 3 && q >= 3)) : q === qn);
                if (ok) map[sid][type].push(e);
            });
        });

        const list = Object.values(map).map(s => {
            ['fo', 'sor', 'soch'].forEach(k => s[k].sort((a, b) => b.raw.localeCompare(a.raw)));
            const sum = a => [a.reduce((x, y) => x + y.mark, 0), a.reduce((x, y) => x + y.max, 0)];
            const [fG, fM] = sum(s.fo), [sG, sM] = sum(s.sor), [cG, cM] = sum(s.soch);
            const fP = fM ? fG / fM * 100 : null, sP = sM ? sG / sM * 100 : null, cP = cM ? cG / cM * 100 : null;
            let pct = null;
            if (s.scoreType !== 'credit') {
                if (cP != null) pct = (fP ?? 0) * .25 + (sP ?? 0) * .25 + cP * .5;
                else if (fP != null && sP != null) pct = (fP + sP) / 2;
                else pct = fP ?? sP;
            }
            if (sandboxOn && sandboxMap[s.id] != null) pct = sandboxMap[s.id];
            const mark = pct == null ? null : (pct >= 84.5 ? 5 : pct >= 64.5 ? 4 : pct >= 39.5 ? 3 : 2);
            const fSched = a => (a || []).filter(x => qStr === 'all' || getQ(x.date) === +qStr);
            const sSor = fSched(s.sorList), sSoch = fSched(s.sochList);
            return {
                ...s, fG, fM, fP, sG, sM, sP, cG, cM, cP, pct, mark,
                remSor: Math.max(0, sSor.length - s.sor.length),
                remSoch: Math.max(0, sSoch.length - s.soch.length),
                sSor, sSoch
            };
        });
        allMarks.sort((a, b) => b.raw.localeCompare(a.raw));
        return { list, att, allMarks };
    }

    function computeGrades(qStr) {
        const cur = calcQuarterRaw(qStr);
        const qn = +qStr;
        if (qn > 1) {
            const prev = calcQuarterRaw(String(qn - 1));
            const pMap = Object.fromEntries(prev.list.map(x => [x.id, x.pct]));
            cur.list.forEach(s => { s.diff = (s.pct != null && pMap[s.id] != null) ? +(s.pct - pMap[s.id]).toFixed(1) : null; });
        }
        return cur;
    }

    const ring = (pct, lbl, col, sz = 46) => {
        const r = sz / 2 - 4, c = 2 * Math.PI * r, off = c - (Math.max(0, Math.min(100, pct || 0)) / 100) * c;
        return `<svg width="${sz}" height="${sz}" viewBox="0 0 ${sz} ${sz}" style="flex-shrink:0"><circle cx="${sz / 2}" cy="${sz / 2}" r="${r}" fill="none" stroke="var(--s2)" stroke-width="4"/><circle cx="${sz / 2}" cy="${sz / 2}" r="${r}" fill="none" stroke="${col}" stroke-width="4" stroke-dasharray="${c}" stroke-dashoffset="${off}" stroke-linecap="round" transform="rotate(-90 ${sz / 2} ${sz / 2})"/><text x="${sz / 2}" y="${sz / 2 + 5}" text-anchor="middle" fill="var(--tx)" font-size="${sz > 55 ? 17 : 13}" font-weight="800">${esc(lbl)}</text></svg>`;
    };

    const gCol = (m, mx = 10) => { const r = mx ? m / mx : 0; return r >= .85 ? 'var(--gr)' : r >= .65 ? 'var(--ac)' : r >= .4 ? 'var(--or)' : 'var(--rd)'; };

    // === 9. РАСПИСАНИЕ И LIVE-СТАТУС + DYNAMIC ISLAND + ШТОРКА ANDROID ===
    const lessonsOf = d => Object.values(window.__bosStore.timetable?.[String(d)] || {}).sort((a, b) => t2m(a.start) - t2m(b.start));

    function getLiveLesson() {
        const k = kzNow(), dw = k.getUTCDay(), nm = k.getUTCHours() * 60 + k.getUTCMinutes();
        const ls = (dw >= 1 && dw <= 6) ? lessonsOf(dw) : [];
        for (let i = 0; i < ls.length; i++) {
            const l = ls[i], st = t2m(l.start), en = t2m(l.end);
            if (nm >= st && nm < en) return { mode: 'now', l, next: ls[i + 1], left: en - nm, pct: Math.round((nm - st) / Math.max(1, en - st) * 100) };
            if (nm < st) return { mode: 'wait', l, left: st - nm, first: i === 0 };
        }
        const nd = dw === 0 || dw === 6 ? 1 : dw + 1;
        return { mode: 'done', nextDow: nd, nextLs: lessonsOf(nd) };
    }

    function updateIsland() {
        const live = getLiveLesson();
        let txt = 'BilimOS', dot = 'var(--ac)';
        if (islMsg) { txt = islMsg; dot = 'var(--gr)'; }
        else if (focus.left > 0) {
            const m = String(Math.floor(focus.left / 60)).padStart(2, '0'), s = String(focus.left % 60).padStart(2, '0');
            txt = `${focus.subj || 'Фокус'} • ${m}:${s}`; dot = 'var(--or)';
        } else if (live.mode === 'now') {
            txt = `${live.l.name.slice(0, 14)} • ${live.left}м`; dot = 'var(--gr)';
        } else if (live.mode === 'wait') {
            txt = `${live.first ? 'Урок' : 'Перемена'} • ${live.left}м`; dot = 'var(--ac)';
        }
        $('isl-txt').textContent = txt;
        island.firstElementChild.style.background = dot;

        // Живой таймер в шторке Android
        if (window.BilimNative) {
            if (CFG.notif && (live.mode === 'now' || live.mode === 'wait')) {
                const t = live.mode === 'now' ? `Идёт: ${live.l.name} (${live.left} мин)` : `${live.first ? 'Скоро' : 'Перемена'}: ${live.l.name} через ${live.left} мин`;
                const sub = live.mode === 'now' ? (live.next ? `Далее: ${live.next.name} (${live.next.start})` : 'Последний урок') : `Начало в ${live.l.start}${live.l.room ? ' • каб. ' + live.l.room : ''}`;
                window.BilimNative.setLiveNotif(t, sub);
            } else window.BilimNative.clearLiveNotif();
        }
    }
    island.onclick = () => { fx('tap', 'tick'); if (focus.left > 0) { clearInterval(focus.int); focus.left = 0; toast('Таймер остановлен'); } else switchTab('sched'); };

    function startFocus(subj, mins = 25) {
        fx('ok', 'tap'); clearInterval(focus.int);
        focus = { left: mins * 60, total: mins * 60, subj, int: null };
        toast(`Фокус ${mins}м: ${subj}`);
        focus.int = setInterval(() => {
            focus.left--;
            updateIsland();
            if (focus.left <= 0) { clearInterval(focus.int); fx('coin', 'heavy'); confetti(); toast('Фокус завершён! +10 м.'); const p = loadPet(); p.coins += 10; savePet(p); }
        }, 1000);
    }

    // === 10. ШТОРКА ПРЕДМЕТА: ГРАФИК, ЦЕНА ОШИБКИ, СИМУЛЯТОР И ПЕСОЧНИЦА ===
    function openSubject(s) {
        fx('tap', 'tap');
        let simFo = s.fo.map(x => ({ ...x })), simSor = s.sG, sorM = s.sM || s.sSor.reduce((a, b) => a + b.max, 0) || 15, hasSor = s.sM > 0;
        let simSoch = s.cG, sochM = s.cM || s.sSoch[0]?.max || (s.periodType === 'halfyear' ? 0 : 25), hasSoch = s.cM > 0;
        let showSim = false;

        // График динамики процента по ходу четверти (SVG Sparkline)
        const hist = [...s.fo, ...s.sor, ...s.soch].sort((a, b) => a.raw.localeCompare(b.raw));
        let pts = [], rFG = 0, rFM = 0, rSG = 0, rSM = 0, rCG = 0, rCM = 0;
        hist.forEach(h => {
            if (h.type === 'fo') { rFG += h.mark; rFM += h.max; }
            else if (h.type === 'sor') { rSG += h.mark; rSM += h.max; }
            else { rCG += h.mark; rCM += h.max; }
            const fp = rFM ? rFG / rFM * 100 : null, sp = rSM ? rSG / rSM * 100 : null, cp = rCM ? rCG / rCM * 100 : null;
            const v = cp != null ? (fp ?? 0) * .25 + (sp ?? 0) * .25 + cp * .5 : (fp != null && sp != null ? (fp + sp) / 2 : (fp ?? sp ?? 0));
            pts.push(v);
        });
        const sparkSVG = pts.length > 1 ? (() => {
            const mn = Math.max(0, Math.min(...pts) - 8), mx = Math.min(100, Math.max(...pts) + 5);
            const coords = pts.map((v, i) => `${(i / (pts.length - 1) * 260).toFixed(1)},${(54 - (v - mn) / Math.max(1, mx - mn) * 46).toFixed(1)}`).join(' ');
            return `<svg width="100%" height="58" viewBox="0 0 260 58" style="display:block"><polyline fill="none" stroke="var(--ac)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" points="${coords}"/></svg>`;
        })() : '';

        function draw() {
            const fG = simFo.reduce((a, b) => a + b.mark, 0), fM = simFo.reduce((a, b) => a + b.max, 0);
            const fP = fM ? fG / fM * 100 : 0, sP = hasSor && sorM ? simSor / sorM * 100 : 0, cP = hasSoch && sochM ? simSoch / sochM * 100 : 0;
            const tot = (hasSoch && sochM) ? fP * .25 + sP * .25 + cP * .5 : (hasSor ? (fP + sP) / 2 : fP);
            const gr = tot >= 84.5 ? 5 : tot >= 64.5 ? 4 : tot >= 39.5 ? 3 : 2;
            const col = gr === 5 ? 'var(--gr)' : gr === 4 ? 'var(--ac)' : gr === 3 ? 'var(--or)' : 'var(--rd)';

            // Цена ошибки (если получить 5 по ФО)
            const badFP = (fG + 5) / (fM + 10) * 100;
            const badTot = (hasSoch && sochM) ? badFP * .25 + sP * .25 + cP * .5 : (hasSor ? (badFP + sP) / 2 : badFP);
            const drop = Math.max(0, tot - badTot).toFixed(1);

            const need = tgt => {
                if (tot >= tgt) return 'Уже есть';
                if (s.periodType !== 'halfyear' && sochM > 0) {
                    const n = Math.ceil(((tgt - (fP * .25 + sP * .25)) / 50) * sochM);
                    if (n <= sochM) return `${Math.max(1, n)}/${sochM} на ТЖБ`;
                }
                for (let t = 1; t <= 12; t++) {
                    const nf = (fG + t * 10) / (fM + t * 10) * 100;
                    const nt = (hasSoch && sochM) ? nf * .25 + sP * .25 + cP * .5 : (hasSor ? (nf + sP) / 2 : nf);
                    if (nt >= tgt) return `${t} шт. «10» ФО`;
                }
                return 'Нужен БЖБ/ТЖБ';
            };

            const revHist = [...hist].reverse();
            openSh(`
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
                    <div><div style="font-size:20px;font-weight:800">${esc(s.name)}</div><div style="font-size:12px;color:var(--mu)">${s.remSor || s.remSoch ? `Осталось: ${s.remSor} БЖБ, ${s.remSoch} ТЖБ` : 'Все работы сданы'}${s.diff != null ? ` • к прошлой ч.: ${s.diff >= 0 ? '▲+' : '▼'}${s.diff}%` : ''}</div></div>
                    <button class="cbtn" id="sh-x">${IC.x}</button>
                </div>
                <div class="card" style="display:flex;justify-content:space-between;align-items:center">
                    <div>
                        <div style="font-size:32px;font-weight:800;color:${col}">${tot.toFixed(1)}%</div>
                        <div style="font-size:11px;color:var(--mu)">ФО ${fP.toFixed(0)}% • БЖБ ${sP.toFixed(0)}%${hasSoch ? ` • ТЖБ ${cP.toFixed(0)}%` : ''}</div>
                        <div style="font-size:11px;color:var(--or);margin-top:3px">Цена ошибки («5» за ФО): −${drop}%</div>
                    </div>
                    ${ring(tot, gr, col, 62)}
                </div>
                ${sparkSVG ? `<div class="card" style="padding:10px 14px"><div style="font-size:11px;color:var(--mu);font-weight:700;margin-bottom:4px">Динамика за четверть</div>${sparkSVG}</div>` : ''}
                <div class="card" style="background:var(--s2);padding:10px 14px;font-size:12px">
                    <div style="display:flex;justify-content:space-between;padding:3px 0"><span>На <b>5</b> (84.5%)</span><b style="color:var(--gr)">${need(84.5)}</b></div>
                    <div style="display:flex;justify-content:space-between;padding:3px 0;border-top:1px solid var(--bd)"><span>На <b>4</b> (64.5%)</span><b style="color:var(--ac)">${need(64.5)}</b></div>
                    <div style="display:flex;justify-content:space-between;padding:3px 0;border-top:1px solid var(--bd)"><span>На <b>3</b> (39.5%)</span><b style="color:var(--or)">${need(39.5)}</b></div>
                </div>
                <div style="display:flex;gap:8px;margin-bottom:10px">
                    <button class="btn2" id="tog-sim" style="flex:1;color:var(--ac)">${showSim ? 'Скрыть симулятор' : 'Симулятор «Что если?»'}</button>
                    ${sandboxOn ? `<button class="btn2" id="sb-set" style="color:var(--or)">Задать %</button>` : ''}
                </div>
                ${showSim ? `<div class="card">
                    <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:6px"><b>Добавить ФО (тап убрать)</b><span id="sim-rst" style="color:var(--ac);cursor:pointer">Сброс</span></div>
                    <div style="display:flex;flex-wrap:wrap;gap:5px;margin-bottom:8px">${simFo.map((x, i) => `<span data-rm="${i}" class="chip" style="cursor:pointer">${x.mark}</span>`).join('') || '<span style="font-size:11px;color:var(--mu)">Нет ФО</span>'}</div>
                    <div style="display:grid;grid-template-columns:repeat(5,1fr);gap:5px;margin-bottom:10px">${[10, 9, 8, 7, 6].map(n => `<button class="btn2" data-ad="${n}">+${n}</button>`).join('')}</div>
                    <div style="display:flex;justify-content:space-between;font-size:12px"><span>БЖБ</span><b>${hasSor ? simSor + '/' + sorM : '—'}</b></div>
                    <input type="range" id="r-sor" min="0" max="${sorM}" value="${hasSor ? simSor : 0}" style="width:100%;accent-color:var(--ac);margin-bottom:8px">
                    ${sochM ? `<div style="display:flex;justify-content:space-between;font-size:12px"><span>ТЖБ</span><b>${hasSoch ? simSoch + '/' + sochM : '—'}</b></div><input type="range" id="r-soch" min="0" max="${sochM}" value="${hasSoch ? simSoch : 0}" style="width:100%;accent-color:var(--gr)">` : ''}
                </div>` : ''}
                <div class="slbl" style="margin-top:6px"><span>Все оценки (${revHist.length})</span></div>
                <div class="card" style="padding:6px 14px">
                    ${revHist.map(h => `<div style="display:flex;justify-content:space-between;align-items:center;padding:7px 0;border-bottom:1px solid var(--bd)"><div><b style="font-size:12px;color:${gCol(h.mark, h.max)}">${h.type === 'fo' ? 'ФО' : h.type === 'sor' ? 'БЖБ' : 'ТЖБ'}</b><div style="font-size:11px;color:var(--mu)">${h.d}${h.comm ? ' • ' + esc(h.comm) : ''}</div></div><b style="font-size:13px">${h.mark}/${h.max}</b></div>`).join('') || '<div style="font-size:12px;color:var(--mu);padding:6px 0">Оценок пока нет</div>'}
                </div>`);

            $('sh-x').onclick = closeSh;
            $('tog-sim').onclick = () => { fx('tap', 'tick'); showSim = !showSim; draw(); };
            if ($('sb-set')) $('sb-set').onclick = () => {
                const v = prompt('Введи % для песочницы (0-100):', String(Math.round(tot)));
                if (v !== null && !isNaN(+v)) { sandboxMap[s.id] = Math.max(0, Math.min(100, +v)); closeSh(); renderAll(); }
            };
            if (showSim) {
                $('sim-rst').onclick = () => { fx('tap'); simFo = s.fo.map(x => ({ ...x })); simSor = s.sG; hasSor = s.sM > 0; simSoch = s.cG; hasSoch = s.cM > 0; draw(); };
                $('bos-sh').querySelectorAll('[data-ad]').forEach(b => b.onclick = () => { fx('tap'); simFo.push({ mark: +b.dataset.ad, max: 10 }); draw(); });
                $('bos-sh').querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { fx('tap'); simFo.splice(+b.dataset.rm, 1); draw(); });
                $('r-sor').oninput = e => { hasSor = true; simSor = +e.target.value; draw(); };
                if ($('r-soch')) $('r-soch').oninput = e => { hasSoch = true; simSoch = +e.target.value; draw(); };
            }
        }
        draw();
    }

    // === 11. ПОИСК, НАСТРОЙКИ, КОНСТРУКТОР ГЛАВНОЙ И БЭКАП ===
    $('b-find').onclick = () => {
        fx('tap', 'tap');
        const { list, allMarks } = computeGrades('all');
        const hws = LS('bos_hw6', []);
        openSh(`
            <div style="display:flex;gap:8px;margin-bottom:10px">
                <input class="inp" id="f-inp" placeholder="Предмет, ДЗ или комментарий...">
                <button class="cbtn" id="f-x">${IC.x}</button>
            </div>
            <div id="f-res" style="font-size:13px;color:var(--mu)">Начни вводить запрос...</div>`);
        $('f-x').onclick = closeSh;
        $('f-inp').focus();
        $('f-inp').oninput = e => {
            const q = e.target.value.trim().toLowerCase();
            if (!q) { $('f-res').innerHTML = 'Начни вводить запрос...'; return; }
            const ms = list.filter(s => s.name.toLowerCase().includes(q));
            const mh = hws.filter(x => (x.text + x.subj).toLowerCase().includes(q));
            const mc = allMarks.filter(m => m.comm?.toLowerCase().includes(q)).slice(0, 8);
            $('f-res').innerHTML =
                ms.map(s => `<div class="card tap" data-sid="${s.id}" style="padding:11px 14px;display:flex;justify-content:space-between"><b>${esc(s.name)}</b><span style="color:var(--ac)">${s.pct != null ? s.pct.toFixed(1) + '%' : '—'}</span></div>`).join('') +
                mh.map(h => `<div class="card" style="padding:10px 14px"><span class="tag">ДЗ • ${esc(h.subj)}</span><div>${esc(h.text)}</div></div>`).join('') +
                mc.map(m => `<div class="card" style="padding:10px 14px"><span class="tag">${esc(m.subj)} • ${m.d}</span><div>${esc(m.comm)} (<b>${m.mark}/${m.max}</b>)</div></div>`).join('') || 'Ничего не найдено';
            $('f-res').querySelectorAll('[data-sid]').forEach(el => el.onclick = () => { const f = list.find(x => x.id === el.dataset.sid); if (f) openSubject(f); });
        };
    };

    const W_NAMES = { sched: 'Виджет урока', holidays: 'Счётчик каникул', pet: 'Мини-питомец', bento: 'Средний балл / Посещ.', advisor: 'Советник «Куда бить»', upcoming: 'Ближайшие БЖБ/ТЖБ', recent: 'Последние оценки' };

    function openSettings() {
        fx('tap', 'tap');
        const swRow = (id, t, sub, on) => `<div id="${id}" style="display:flex;justify-content:space-between;align-items:center;padding:11px 0;border-bottom:1px solid var(--bd);cursor:pointer"><div><div style="font-size:13px;font-weight:700">${t}</div><div style="font-size:11px;color:var(--mu)">${sub}</div></div><div class="sw ${on ? 'on' : ''}"></div></div>`;
        openSh(`
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
                <div><div style="font-size:20px;font-weight:800">Настройки</div><div style="font-size:11px;color:var(--mu)">BilimOS v6.0 • made by @Amircheki</div></div>
                <button class="cbtn" id="s-x">${IC.x}</button>
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:7px;margin-bottom:12px">
                ${Object.entries(THEMES).map(([k, t]) => `<div data-th="${k}" style="background:${t.s1};border:2px solid ${CFG.theme === k && !CFG.autoTheme ? t.ac : t.bd};border-radius:16px;padding:10px;cursor:pointer"><div style="display:flex;gap:4px;margin-bottom:6px"><i style="width:14px;height:14px;border-radius:50%;background:${t.bg};border:1px solid ${t.bd}"></i><i style="width:14px;height:14px;border-radius:50%;background:${t.ac}"></i><i style="width:14px;height:14px;border-radius:50%;background:${t.gr}"></i></div><div style="font-size:12px;font-weight:800;color:${t.tx}">${t.n}</div></div>`).join('')}
            </div>
            <div class="card" style="padding:2px 14px">
                ${swRow('sw-snd', 'Поп-звук нажатий', 'Мягкий отклик Web Audio', CFG.sound)}
                ${swRow('sw-hap', 'Виброотклик (120Hz)', 'Тактильная отдача', CFG.hap)}
                ${swRow('sw-aut', 'Авто-тема (день/ночь)', 'Светлая днём, OLED ночью', CFG.autoTheme)}
                ${swRow('sw-ntf', 'Таймер в шторке Android', 'Живое уведомление до звонка', CFG.notif)}
                ${swRow('sw-sbx', 'Песочница табеля', 'Временное изменение оценок', sandboxOn)}
                ${swRow('sw-wak', 'Не гасить экран', 'На уроках и при чтении', CFG.wake)}
            </div>
            <div class="slbl"><span>Конструктор главной (вкл/выкл и порядок)</span></div>
            <div class="card" style="padding:6px 12px" id="lay-box">
                ${Object.keys(W_NAMES).map(id => {
                    const idx = CFG.layout.indexOf(id), on = idx !== -1;
                    return `<div style="display:flex;justify-content:space-between;align-items:center;padding:7px 0;border-bottom:1px solid var(--bd);font-size:12px">
                        <span data-lt="${id}" style="cursor:pointer;font-weight:700;opacity:${on ? 1 : .4}">${on ? '✓ ' : '○ '}${W_NAMES[id]}</span>
                        ${on ? `<div style="display:flex;gap:4px"><button class="btn2" data-lu="${id}" style="padding:4px 8px">↑</button><button class="btn2" data-ld="${id}" style="padding:4px 8px">↓</button></div>` : ''}
                    </div>`;
                }).join('')}
            </div>
            <div class="slbl"><span>Бэкап профиля (питомец, ДЗ, настройки)</span></div>
            <div class="card">
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px">
                    <button class="btn2" id="bk-exp">Создать код бэкапа</button>
                    <button class="btn2" id="bk-imp">Восстановить код</button>
                </div>
                <textarea class="inp" id="bk-txt" rows="2" placeholder="Здесь появится код бэкапа (скопируй или вставь)..."></textarea>
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
                <button class="btn2" id="s-web">Открыть сайт</button>
                <button class="btn2" id="s-clr" style="color:var(--rd)">Сбросить кэш</button>
            </div>`);

        $('s-x').onclick = closeSh;
        $('bos-sh').querySelectorAll('[data-th]').forEach(el => el.onclick = () => { CFG.theme = el.dataset.th; CFG.autoTheme = false; saveCfg(); applyTheme(); fx('ok', 'tap'); openSettings(); });
        const bindSw = (id, fn) => { $(id).onclick = () => { fn(); saveCfg(); applyTheme(); fx('tap', 'tap'); openSettings(); renderAll(); }; };
        bindSw('sw-snd', () => CFG.sound = !CFG.sound);
        bindSw('sw-hap', () => CFG.hap = !CFG.hap);
        bindSw('sw-aut', () => CFG.autoTheme = !CFG.autoTheme);
        bindSw('sw-ntf', () => { CFG.notif = !CFG.notif; updateIsland(); });
        bindSw('sw-sbx', () => { sandboxOn = !sandboxOn; if (!sandboxOn) sandboxMap = {}; toast(sandboxOn ? 'Песочница ВКЛ' : 'Реальные оценки'); });
        bindSw('sw-wak', () => CFG.wake = !CFG.wake);

        $('lay-box').querySelectorAll('[data-lt]').forEach(el => el.onclick = () => {
            const id = el.dataset.lt, i = CFG.layout.indexOf(id);
            if (i >= 0) CFG.layout.splice(i, 1); else CFG.layout.push(id);
            saveCfg(); fx('tap'); openSettings(); renderTab('home');
        });
        const mv = (id, dir) => {
            const i = CFG.layout.indexOf(id), j = i + dir;
            if (i < 0 || j < 0 || j >= CFG.layout.length) return;
            [CFG.layout[i], CFG.layout[j]] = [CFG.layout[j], CFG.layout[i]];
            saveCfg(); fx('tap'); openSettings(); renderTab('home');
        };
        $('lay-box').querySelectorAll('[data-lu]').forEach(b => b.onclick = () => mv(b.dataset.lu, -1));
        $('lay-box').querySelectorAll('[data-ld]').forEach(b => b.onclick = () => mv(b.dataset.ld, 1));

        $('bk-exp').onclick = () => {
            const code = btoa(unescape(encodeURIComponent(JSON.stringify({ pet: loadPet(), hw: LS('bos_hw6', []), cfg: CFG }))));
            $('bk-txt').value = code; $('bk-txt').select();
            try { navigator.clipboard.writeText(code); } catch {}
            fx('ok', 'tap'); toast('Код бэкапа скопирован');
        };
        $('bk-imp').onclick = () => {
            try {
                const d = JSON.parse(decodeURIComponent(escape(atob($('bk-txt').value.trim()))));
                if (d.pet) savePet(d.pet);
                if (d.hw) SS('bos_hw6', d.hw);
                if (d.cfg) { Object.assign(CFG, d.cfg); saveCfg(); applyTheme(); }
                fx('coin', 'heavy'); confetti(); closeSh(); renderAll(); toast('Профиль восстановлен!');
            } catch { fx('bad', 'tick'); toast('Неверный код бэкапа'); }
        };
        $('s-web').onclick = openWeb;
        $('s-clr').onclick = () => { fx('bad', 'heavy'); localStorage.removeItem('bos_v6'); window.__bosStore = { subjects: {}, marks: {}, timetable: {}, diary: {}, urls: [], updatedAt: 0 }; closeSh(); renderAll(); toast('Кэш очищен'); };
    }
    $('b-set').onclick = openSettings;

    // === 12. РЕНДЕР 4 ВКЛАДОК ===
    function renderHome(data, petInfo) {
        const { list, att, allMarks } = data, graded = list.filter(s => s.pct != null), p = petInfo.p;
        const blocks = {};
        const live = getLiveLesson();

        // Виджет расписания
        if (live.mode === 'now') {
            blocks.sched = `<div class="card tap" id="h-sch"><div style="display:flex;justify-content:space-between;font-size:11px;font-weight:800"><span style="color:var(--gr)">ИДЁТ • ${live.l.start}–${live.l.end}</span><span>${live.left} мин</span></div><div style="font-size:18px;font-weight:800;margin-top:3px">${esc(live.l.name)}${live.l.room ? ` <span class="tag">каб. ${esc(live.l.room)}</span>` : ''}</div><div class="bar"><i style="width:${live.pct}%;background:var(--gr)"></i></div><div style="font-size:11px;color:var(--mu);margin-top:5px">${live.next ? 'Далее: ' + esc(live.next.name) + ' (' + live.next.start + ')' : 'Последний урок'}</div></div>`;
        } else if (live.mode === 'wait') {
            blocks.sched = `<div class="card tap" id="h-sch"><div style="display:flex;justify-content:space-between;font-size:11px;font-weight:800"><span style="color:var(--ac)">${live.first ? 'ДО УРОКА' : 'ПЕРЕМЕНА'}</span><span>через ${live.left} мин</span></div><div style="font-size:18px;font-weight:800;margin-top:3px">${esc(live.l.name)}</div><div style="font-size:11px;color:var(--mu);margin-top:3px">В ${live.l.start}${live.l.room ? ' • каб. ' + esc(live.l.room) : ''}</div></div>`;
        } else if (live.nextLs?.length) {
            blocks.sched = `<div class="card tap" id="h-sch"><div style="display:flex;justify-content:space-between;font-size:11px;font-weight:800;color:var(--mu)"><span>УРОКИ ЗАКОНЧИЛИСЬ</span><span style="color:var(--ac)">${DAYS[live.nextDow]} →</span></div><div style="font-size:15px;font-weight:800;margin-top:4px">1. ${esc(live.nextLs[0].name)} (${live.nextLs[0].start})</div></div>`;
        } else blocks.sched = '';

        // Счётчик до каникул
        const hol = holidayInfo();
        blocks.holidays = `<div class="card" style="padding:12px 15px"><div style="display:flex;justify-content:space-between;font-size:12px;font-weight:700"><span>${hol.q}-я четверть • до ${hol.lbl}</span><b style="color:var(--ac)">${hol.days} уч. дн.</b></div><div class="bar"><i style="width:${hol.pct}%;background:var(--ac)"></i></div></div>`;

        // Мини-питомец
        blocks.pet = stealth ? '' : `<div class="card tap" id="h-pet" style="padding:11px 14px;display:flex;align-items:center;justify-content:space-between"><div style="display:flex;align-items:center;gap:11px"><div style="background:var(--s2);border-radius:14px;padding:5px;display:flex">${dogSVG(p.hun >= 75 ? 'happy' : '', p.lv, p.gear, 42)}</div><div><div style="font-size:14px;font-weight:800">${esc(p.name)} <span class="tag" style="color:var(--ac)">LVL ${p.lv}</span><span class="tag" style="color:var(--or)">🔥 ${p.streak.days}д</span></div><div style="font-size:11px;color:var(--mu)">Сытость ${p.hun}% • Монеты: ${p.coins}</div></div></div><span style="color:var(--mu);font-weight:800">→</span></div>`;

        // Bento
        const avg = graded.length ? (graded.reduce((a, b) => a + b.pct, 0) / graded.length).toFixed(1) + '%' : '—';
        const c5 = graded.filter(s => s.mark === 5).length, c4 = graded.filter(s => s.mark === 4).length;
        const totA = att.present + att.sick + att.absent;
        blocks.bento = `<div class="bento"><div class="card tap" id="h-rep"><div style="font-size:11px;color:var(--mu);font-weight:600">Средний балл</div><div style="font-size:28px;font-weight:800;margin:4px 0">${avg}</div><div style="font-size:11px;color:var(--mu)"><b style="color:var(--gr)">${c5} пят.</b> • <b style="color:var(--ac)">${c4} чет.</b></div></div><div class="card"><div style="font-size:11px;color:var(--mu);font-weight:600">Посещаемость</div><div style="font-size:28px;font-weight:800;margin:4px 0">${totA ? Math.round(att.present / totA * 100) + '%' : '—'}</div><div style="font-size:11px;color:var(--mu)">Болел: ${att.sick} • НБ: ${att.absent}</div></div></div>`;

        // Советник «Куда бить»
        const targets = graded.map(s => {
            const nextT = s.pct < 64.5 ? { g: 4, d: 64.5 - s.pct } : s.pct < 84.5 ? { g: 5, d: 84.5 - s.pct } : null;
            return nextT && nextT.d <= 8 ? { s, ...nextT } : null;
        }).filter(Boolean).sort((a, b) => a.d - b.d).slice(0, 3);
        blocks.advisor = targets.length ? `<div class="slbl"><span>Куда бить (быстрый рост)</span></div>` + targets.map(t => `<div class="card tap" data-sid="${t.s.id}" style="padding:11px 14px;display:flex;justify-content:space-between;align-items:center"><div><div style="font-size:13px;font-weight:700">${esc(t.s.name)}</div><div style="font-size:11px;color:var(--mu)">До <b>${t.g}</b> не хватает всего +${t.d.toFixed(1)}%</div></div><b style="color:${t.g === 5 ? 'var(--gr)' : 'var(--ac)'}">${t.s.pct.toFixed(1)}%</b></div>`).join('') : '';

        // Ближайшие БЖБ/ТЖБ
        const k = kzNow(), tkNum = k.getUTCFullYear() * 10000 + (k.getUTCMonth() + 1) * 100 + k.getUTCDate(), ups = [];
        list.forEach(s => {
            [['БЖБ', s.sorList], ['ТЖБ', s.sochList]].forEach(([kn, arr]) => (arr || []).forEach(x => {
                const pr = x.date.split('.'); if (pr.length === 3) { const n = +pr[2] * 10000 + +pr[1] * 100 + +pr[0]; if (n >= tkNum) ups.push({ s: s.name, kn, d: pr[0] + '.' + pr[1], n }); }
            }));
        });
        ups.sort((a, b) => a.n - b.n);
        blocks.upcoming = ups.length ? `<div class="slbl"><span>Ближайшие контрольные</span></div><div class="card" style="padding:10px 14px">${ups.slice(0, 3).map(u => `<div style="display:flex;justify-content:space-between;padding:4px 0;font-size:12px"><b>${esc(u.s)}</b><span class="tag" style="color:${u.kn === 'ТЖБ' ? 'var(--gr)' : 'var(--ac)'}">${u.kn} • ${u.d}</span></div>`).join('')}</div>` : '';

        // Последние оценки + Интрига
        blocks.recent = `<div class="slbl"><span>Последние оценки</span><span id="h-int" style="color:var(--ac);cursor:pointer">Интрига: ${CFG.intrigue ? 'ВКЛ' : 'ВЫКЛ'}</span></div>` +
            (allMarks.slice(0, 6).map(r => {
                const bl = CFG.intrigue && r.type !== 'fo';
                return `<div class="card ${bl ? 'tap' : ''}" style="padding:10px 14px;display:flex;justify-content:space-between;align-items:center"><div style="min-width:0;padding-right:8px"><div style="font-size:13px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(r.subj)}</div><div style="font-size:11px;color:var(--mu)">${r.type === 'fo' ? 'ФО' : r.type === 'sor' ? 'БЖБ' : 'ТЖБ'} • ${r.d}</div></div><b class="${bl ? 'blur-g' : ''}" style="background:var(--s2);color:${gCol(r.mark, r.max)};padding:4px 9px;border-radius:9px;font-size:12px">${r.mark}/${r.max}</b></div>`;
            }).join('') || '<div class="card" style="font-size:12px;color:var(--mu)">Открой сайт и нажми «Барлық бағаларды көрсету»</div>');

        const needSync = !Object.keys(window.__bosStore.marks || {}).length ? `<div class="card" style="background:var(--as);border-color:var(--ac)"><div style="font-size:14px;font-weight:800;margin-bottom:4px">Подгрузи журнал</div><div style="font-size:12px;margin-bottom:9px">Войди на сайт и нажми «Барлық бағаларды көрсету» — всё подтянется само.</div><button class="btn" id="h-go">Открыть сайт</button></div>` : '';
        const sbBanner = sandboxOn ? `<div class="card tap" id="h-sbx" style="background:rgba(255,159,10,.15);border-color:var(--or);font-size:12px;font-weight:700;text-align:center">Режим песочницы активен • Нажми чтобы сбросить</div>` : '';

        $('pg-home').innerHTML = sbBanner + needSync + CFG.layout.map(id => blocks[id] || '').join('') + '<div style="text-align:center;font-size:11px;color:var(--mu);opacity:.6;margin-top:16px">made by @Amircheki</div>';

        if ($('h-go')) $('h-go').onclick = openWeb;
        if ($('h-sbx')) $('h-sbx').onclick = () => { sandboxOn = false; sandboxMap = {}; fx('tap'); renderAll(); toast('Реальные оценки возвращены'); };
        if ($('h-sch')) $('h-sch').onclick = () => switchTab('sched');
        if ($('h-pet')) $('h-pet').onclick = () => switchTab('pet');
        if ($('h-int')) $('h-int').onclick = () => { CFG.intrigue = !CFG.intrigue; saveCfg(); fx('tap'); renderTab('home'); };
        if ($('h-rep')) $('h-rep').onclick = () => {
            fx('ok', 'tap');
            openSh(`<div style="text-align:center;padding:10px 0 6px"><div style="font-size:11px;font-weight:800;color:var(--ac);letter-spacing:.08em">BILIMOS REPORT • ${selQ === 'all' ? 'ГОД' : selQ + ' ЧЕТВЕРТЬ'}</div><div style="font-size:48px;font-weight:900;margin:8px 0">${avg}</div><div style="font-size:13px;color:var(--mu);margin-bottom:14px">Пятёрок: ${c5} • Четвёрок: ${c4} • Предметов: ${graded.length}</div><div style="display:inline-flex;align-items:center;gap:10px;background:var(--s1);padding:8px 14px;border-radius:16px;border:1px solid var(--bd)">${dogSVG('happy', p.lv, p.gear, 34)}<div style="text-align:left"><div style="font-size:12px;font-weight:800">${esc(p.name)} • LVL ${p.lv}</div><div style="font-size:10px;color:var(--mu)">made by @Amircheki</div></div></div></div>`);
        };
        $('pg-home').querySelectorAll('[data-sid]').forEach(el => el.onclick = () => { const f = list.find(x => x.id === el.dataset.sid); if (f) openSubject(f); });
        $('pg-home').querySelectorAll('.blur-g').forEach(el => el.parentElement.onclick = () => { fx('ok', 'tap'); el.classList.add('rev'); });
    }

    function renderSched(data) {
        const dw = kzNow().getUTCDay(), tomDow = (dw === 0 || dw === 6) ? 1 : dw + 1;
        const tomLs = lessonsOf(tomDow), hws = LS('bos_hw6', []), prepDone = LS('bos_prep_' + todayKey(), []);
        const dayLs = lessonsOf(selDay), diary = window.__bosStore.diary || {};

        let body = '';
        if (sMode === 'week') {
            body = `<div class="wk-grid">${[1, 2, 3, 4, 5, 6].map(d => {
                const ls = lessonsOf(d);
                return `<div class="card tap" data-wd="${d}" style="padding:11px"><div style="font-size:12px;font-weight:800;color:var(--ac);margin-bottom:5px">${DAYS[d]} (${ls.length})</div>${ls.slice(0, 7).map((l, i) => `<div style="font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--tx)">${i + 1}. ${esc(l.name)}</div>`).join('') || '<div style="font-size:11px;color:var(--mu)">—</div>'}</div>`;
            }).join('')}</div>`;
        } else {
            body = `<div class="seg" id="d-seg">${[1, 2, 3, 4, 5, 6].map(d => `<button class="${selDay == d ? 'on' : ''}" data-d="${d}">${DAYS[d]}</button>`).join('')}</div>` +
                (dayLs.map((l, i) => {
                    const info = diary[selDay + '_' + l.start] || {};
                    return `<div class="card tap" data-li="${i}" style="padding:12px 14px;display:flex;align-items:center;gap:12px"><div style="width:42px;text-align:center;flex-shrink:0"><div style="font-size:13px;font-weight:800">${l.start}</div><div style="font-size:10px;color:var(--mu)">${l.end}</div></div><div style="width:3px;height:30px;border-radius:9px;background:var(--ac)"></div><div style="flex:1;min-width:0"><div style="font-size:14px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${i + 1}. ${esc(l.name)}</div><div style="font-size:11px;color:var(--mu)">${l.room ? 'Каб. ' + esc(l.room) : '45 мин'}${info.hw ? ' • Есть ДЗ' : ''}${info.files?.length ? ' • 📎 ' + info.files.length : ''}</div></div></div>`;
                }).join('') || '<div class="card" style="font-size:12px;color:var(--mu)">На этот день уроков нет. Открой журнал на сайте для загрузки.</div>');
        }

        // Вечерний трекер подготовки на завтра + ДЗ
        const prepHtml = tomLs.length ? `<div class="slbl"><span>Подготовка на завтра (${DAYS[tomDow]})</span></div><div class="card" style="padding:6px 14px">${tomLs.map((l, i) => {
            const dn = prepDone.includes(l.id + i);
            return `<div style="display:flex;align-items:center;justify-content:space-between;padding:8px 0;border-bottom:1px solid var(--bd);gap:8px"><div data-pr="${l.id + i}" style="display:flex;align-items:center;gap:9px;flex:1;cursor:pointer;opacity:${dn ? .45 : 1}"><span style="width:20px;height:20px;border-radius:6px;border:2px solid ${dn ? 'var(--gr)' : 'var(--s3)'};background:${dn ? 'var(--gr)' : '0'};color:#fff;display:flex;align-items:center;justify-content:center">${dn ? IC.chk : ''}</span><b style="font-size:13px;text-decoration:${dn ? 'line-through' : 'none'}">${esc(l.name)}</b></div><button class="btn2" data-fc="${esc(l.name)}" style="padding:5px 9px;color:var(--ac)">▶ 25м</button></div>`;
        }).join('')}</div>` : '';

        $('pg-sched').innerHTML = `
            <div class="seg"><button class="${sMode === 'day' ? 'on' : ''}" id="sm-d">По дням</button><button class="${sMode === 'week' ? 'on' : ''}" id="sm-w">Вся неделя</button></div>
            ${body}${prepHtml}
            <div class="slbl"><span>Мои заметки ДЗ</span></div>
            <div class="card">
                <div style="display:flex;gap:7px;margin-bottom:9px"><input class="inp" id="hw-i" placeholder="Записать домашку..."><button class="btn" id="hw-a" style="width:44px;padding:0;display:flex;align-items:center;justify-content:center">${IC.plus}</button></div>
                ${hws.map((h, i) => `<div style="display:flex;align-items:center;justify-content:space-between;padding:7px 0;border-bottom:1px solid var(--bd)"><div data-ht="${i}" style="display:flex;align-items:center;gap:9px;flex:1;cursor:pointer;opacity:${h.done ? .45 : 1}"><span style="width:20px;height:20px;border-radius:6px;border:2px solid ${h.done ? 'var(--gr)' : 'var(--s3)'};background:${h.done ? 'var(--gr)' : '0'};color:#fff;display:flex;align-items:center;justify-content:center">${h.done ? IC.chk : ''}</span><span style="font-size:13px;font-weight:600;text-decoration:${h.done ? 'line-through' : 'none'}">${esc(h.text)}</span></div><button data-hd="${i}" style="background:0;border:0;color:var(--mu)">${IC.x}</button></div>`).join('') || '<div style="font-size:12px;color:var(--mu)">Список пуст</div>'}
            </div>`;

        $('sm-d').onclick = () => { sMode = 'day'; fx('tap'); renderSched(data); };
        $('sm-w').onclick = () => { sMode = 'week'; fx('tap'); renderSched(data); };
        $('pg-sched').querySelectorAll('[data-d]').forEach(b => b.onclick = () => { selDay = b.dataset.d; fx('tap'); renderSched(data); });
        $('pg-sched').querySelectorAll('[data-wd]').forEach(b => b.onclick = () => { selDay = b.dataset.wd; sMode = 'day'; fx('tap'); renderSched(data); });
        $('pg-sched').querySelectorAll('[data-li]').forEach(el => el.onclick = () => {
            const l = dayLs[+el.dataset.li], info = diary[selDay + '_' + l.start] || {};
            fx('tap', 'tap');
            openSh(`<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px"><div><div style="font-size:19px;font-weight:800">${esc(l.name)}</div><div style="font-size:12px;color:var(--mu)">${DAYS[+selDay]} • ${l.start}–${l.end}${l.room ? ' • каб. ' + esc(l.room) : ''}</div></div><button class="cbtn" id="lx">${IC.x}</button></div>
                <div class="card"><div style="font-size:11px;color:var(--mu);font-weight:700">Тема урока</div><div style="font-size:13px;margin:3px 0 10px">${esc(info.topic || 'Открой раздел «Дневник» на сайте для подгрузки темы')}</div><div style="font-size:11px;color:var(--mu);font-weight:700">Официальное ДЗ</div><div style="font-size:13px;margin-top:3px">${esc(info.hw || 'Не указано')}</div></div>
                ${info.files?.length ? `<div class="slbl"><span>Файлы учителя</span></div>` + info.files.map(f => `<a href="${esc(f.url)}" class="card tap" style="display:block;color:var(--ac);text-decoration:none;font-size:13px;font-weight:700">📎 Скачать: ${esc(f.name)}</a>`).join('') : ''}
                <button class="btn" id="l-fc">Запустить фокус-таймер (25 мин)</button>`);
            $('lx').onclick = closeSh;
            $('l-fc').onclick = () => { closeSh(); startFocus(l.name, 25); };
        });
        $('pg-sched').querySelectorAll('[data-pr]').forEach(el => el.onclick = () => {
            const k = el.dataset.pr, i = prepDone.indexOf(k);
            if (i >= 0) prepDone.splice(i, 1); else { prepDone.push(k); fx('ok'); }
            SS('bos_prep_' + todayKey(), prepDone); renderSched(data);
        });
        $('pg-sched').querySelectorAll('[data-fc]').forEach(b => b.onclick = () => startFocus(b.dataset.fc, 25));
        $('hw-a').onclick = () => {
            const v = $('hw-i').value.trim(); if (!v) return;
            hws.unshift({ text: v, subj: 'ДЗ', done: false }); SS('bos_hw6', hws); fx('ok', 'tap'); renderSched(data);
        };
        $('pg-sched').querySelectorAll('[data-ht]').forEach(el => el.onclick = () => {
            const it = hws[+el.dataset.ht]; it.done = !it.done; SS('bos_hw6', hws);
            if (it.done) { const p = loadPet(); p.hwDoneDay = (p.hwDoneDay || 0) + 1; savePet(p); fx('ok'); } else fx('tap');
            renderSched(data);
        });
        $('pg-sched').querySelectorAll('[data-hd]').forEach(b => b.onclick = () => { hws.splice(+b.dataset.hd, 1); SS('bos_hw6', hws); fx('tap'); renderSched(data); });
    }

    function renderGrades(data) {
        const { list, allMarks } = data;
        let content = '';
        if (gMode === 'subjects') {
            content = list.map(s => {
                const cr = s.scoreType === 'credit', col = cr ? 'var(--gr)' : (s.mark === 5 ? 'var(--gr)' : s.mark === 4 ? 'var(--ac)' : s.mark ? 'var(--or)' : 'var(--mu)');
                const chips = [
                    ...s.fo.slice(0, 8).map(x => `<span class="chip" style="color:${gCol(x.mark, x.max)}">${x.mark}</span>`),
                    ...s.sor.map(x => `<span class="chip" style="border:1px solid var(--ac);color:var(--ac)">БЖБ ${x.mark}/${x.max}</span>`),
                    ...s.soch.map(x => `<span class="chip" style="border:1px solid var(--gr);color:var(--gr)">ТЖБ ${x.mark}/${x.max}</span>`)
                ].join('');
                const diffHtml = s.diff != null ? `<span class="tag" style="color:${s.diff >= 0 ? 'var(--gr)' : 'var(--rd)'}">${s.diff >= 0 ? '▲+' : '▼'}${s.diff}%</span>` : '';
                const rem = cr ? '' : (s.remSor || s.remSoch ? `<span class="tag">Осталось: ${[s.remSor ? s.remSor + ' БЖБ' : '', s.remSoch ? s.remSoch + ' ТЖБ' : ''].filter(Boolean).join(', ')}</span>` : '<span class="tag">Всё сдано</span>');
                return `<div class="card tap" data-sid="${s.id}" style="padding:13px 15px">
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:10px">
                        <div style="flex:1;min-width:0">
                            <div style="font-size:15px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(s.name)}</div>
                            <div style="margin-top:3px"><span class="tag" style="color:${col}">${cr ? 'Зачёт' : (s.pct != null ? s.pct.toFixed(1) + '%' : 'Нет баллов')}</span>${diffHtml}${rem}</div>
                        </div>
                        ${ring(cr ? 100 : s.pct, cr ? 'ЗЧ' : (s.mark || '—'), col, 46)}
                    </div>
                    ${chips ? `<div style="margin-top:7px;padding-top:6px;border-top:1px solid var(--bd)">${chips}</div>` : ''}
                </div>`;
            }).join('') || '<div class="card" style="font-size:12px;color:var(--mu)">Нет предметов за эту четверть</div>';
        } else {
            const wkAgo = Date.now() - 7 * 86400000;
            const filtered = allMarks.filter(m =>
                (selQ === 'all' || m.q === +selQ) &&
                (feedF === 'all' || (feedF === 'ten' && m.type === 'fo' && m.mark >= 10) || (feedF === 'sum' && m.type !== 'fo') || (feedF === 'week' && new Date(m.raw).getTime() >= wkAgo) || (feedF === 'comm' && m.comm))
            );
            content = `<div class="pills">${[['all', 'Все'], ['ten', 'Только 10'], ['sum', 'БЖБ / ТЖБ'], ['week', 'За неделю'], ['comm', 'С коммент.']].map(([k, l]) => `<button class="pill ${feedF === k ? 'on' : ''}" data-ff="${k}">${l}</button>`).join('')}</div>` +
                (filtered.slice(0, 60).map(r => `<div class="card" style="padding:11px 14px;display:flex;justify-content:space-between;align-items:center"><div style="min-width:0;padding-right:8px"><div style="font-size:13px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(r.subj)}</div><div style="font-size:11px;color:var(--mu)">${r.type === 'fo' ? 'ФО' : r.type === 'sor' ? 'БЖБ' : 'ТЖБ'} • ${r.d}${r.comm ? ' • ' + esc(r.comm) : ''}</div></div><b style="background:var(--s2);color:${gCol(r.mark, r.max)};padding:4px 9px;border-radius:9px;font-size:13px">${r.mark}/${r.max}</b></div>`).join('') || '<div class="card" style="font-size:12px;color:var(--mu)">Оценок по фильтру нет</div>');
        }

        $('pg-grades').innerHTML = `
            <div class="seg">${['1', '2', '3', '4', 'all'].map(q => `<button class="${selQ === q ? 'on' : ''}" data-q="${q}">${q === 'all' ? 'Все' : q + ' ч.'}</button>`).join('')}</div>
            <div class="seg"><button class="${gMode === 'subjects' ? 'on' : ''}" id="gm-s">Предметы</button><button class="${gMode === 'feed' ? 'on' : ''}" id="gm-f">Все оценки (Лента)</button></div>
            ${content}`;

        $('pg-grades').querySelectorAll('[data-q]').forEach(b => b.onclick = () => { selQ = b.dataset.q; fx('tap'); renderAll(); });
        $('gm-s').onclick = () => { gMode = 'subjects'; fx('tap'); renderGrades(data); };
        $('gm-f').onclick = () => { gMode = 'feed'; fx('tap'); renderGrades(data); };
        $('pg-grades').querySelectorAll('[data-ff]').forEach(b => b.onclick = () => { feedF = b.dataset.ff; fx('tap'); renderGrades(data); });
        $('pg-grades').querySelectorAll('[data-sid]').forEach(el => el.onclick = () => { const f = list.find(x => x.id === el.dataset.sid); if (f) openSubject(f); });
    }

    // === 13. ПИТОМЕЦ + 120 FPS АРКАДА + КВЕСТЫ + АЧИВКИ ===
    let arcadeOn = false, petMood = '';

    function renderPet(petInfo) {
        const { p, badToday, anyToday } = petInfo;
        const h = kzNow().getUTCHours();
        const sky = (h >= 6 && h < 11) ? 'sky-m' : (h >= 11 && h < 17) ? 'sky-d' : (h >= 17 && h < 21) ? 'sky-e' : 'sky-n';
        const needXp = p.lv * 100;

        const quests = [
            { id: 'q1', t: 'День без оценок ниже 8', ok: !badToday && (anyToday || p.streak.days >= 1), r: 15 },
            { id: 'q2', t: 'Выполнить 1 домашку сегодня', ok: (p.hwDoneDay || 0) >= 1, r: 20 },
            { id: 'q3', t: 'Набрать 15+ очков в аркаде', ok: p.best >= 15, r: 25 }
        ];

        const feed = (k, hAdd, xpAdd, lbl) => {
            if (!p.treats[k]) { fx('bad', 'tick'); toast('Нужны 10-ки или БЖБ/ТЖБ 80%+'); return; }
            p.treats[k]--; p.hun = Math.min(100, p.hun + hAdd); p.xp += xpAdd;
            while (p.xp >= p.lv * 100) { p.xp -= p.lv * 100; p.lv++; confetti(); toast(`${p.name} достиг LVL ${p.lv}!`); }
            savePet(p); fx('coin', 'heavy'); petMood = 'eat'; toast(lbl);
            setTimeout(() => { petMood = ''; if (tab === 'pet' && !arcadeOn) renderTab('pet'); }, 1500);
            renderTab('pet');
        };

        $('pg-pet').innerHTML = `
            <div class="pet-sky ${sky}" id="p-stage">
                <div style="width:100%;display:flex;justify-content:space-between;margin-bottom:8px">
                    <span class="tag" style="background:rgba(0,0,0,.45);color:#fff">LVL ${p.lv} • 🔥 ${p.streak.days}д</span>
                    <span class="tag" style="background:rgba(0,0,0,.45);color:var(--or)">🪙 ${p.coins}</span>
                </div>
                ${arcadeOn ? `<canvas id="arc-cv" width="290" height="170" style="width:100%;max-width:320px;border-radius:14px;background:rgba(0,0,0,.45);touch-action:none"></canvas><div style="display:flex;justify-content:space-between;width:100%;margin-top:8px;font-size:12px;font-weight:800;color:#fff"><span id="arc-sc">Счёт: 0 • ♥♥♥</span><span id="arc-x" style="cursor:pointer;color:var(--or)">Выйти</span></div>`
                : `<div id="p-dog" style="cursor:pointer;margin:6px 0">${dogSVG(petMood || (p.hun >= 75 ? 'happy' : ''), p.lv, p.gear, 108)}</div>
                   <div style="font-size:18px;font-weight:800;color:#fff;text-shadow:0 2px 8px rgba(0,0,0,.4)">${esc(p.name)} <span id="p-ren" style="font-size:12px;opacity:.8;cursor:pointer">✎</span></div>
                   <div style="width:100%;margin-top:10px;background:rgba(0,0,0,.38);padding:9px 11px;border-radius:14px">
                       <div style="display:flex;justify-content:space-between;font-size:11px;color:#fff;font-weight:700"><span>Сытость ${p.hun}%</span><span>XP ${p.xp}/${needXp}</span></div>
                       <div class="bar"><i style="width:${p.hun}%;background:var(--gr)"></i></div>
                       <div class="bar" style="height:4px;margin-top:4px"><i style="width:${Math.min(100, Math.round(p.xp / needXp * 100))}%;background:var(--ac)"></i></div>
                   </div>`}
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px">
                <button class="btn" id="p-play">${arcadeOn ? 'Перезапуск игры' : '🎮 Аркада 120 FPS'}</button>
                <button class="btn2" id="p-frz">${p.streak.freeze ? '🛡 Заморозка активна' : '🛡 Заморозка (25 🪙)'}</button>
            </div>
            <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:7px;margin-bottom:10px">
                <button class="btn2" id="fk" style="${p.treats.k ? 'border-color:var(--ac)' : ''}">Крекер ×${p.treats.k}</button>
                <button class="btn2" id="fb" style="${p.treats.b ? 'border-color:var(--ac)' : ''}">Кость ×${p.treats.b}</button>
                <button class="btn2" id="fs" style="${p.treats.s ? 'border-color:var(--ac)' : ''}">Стейк ×${p.treats.s}</button>
            </div>
            <div class="slbl"><span>Ежедневные квесты</span><span>Рекорд: ${p.best}</span></div>
            <div class="card" style="padding:6px 14px">
                ${quests.map(q => {
                    const cl = p.qClaim.includes(q.id);
                    return `<div style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:1px solid var(--bd);font-size:12px"><span>${q.t}</span>${cl ? '<span style="color:var(--gr);font-weight:700">Готово</span>' : q.ok ? `<button class="btn2" data-qc="${q.id}" data-qr="${q.r}" style="padding:5px 9px;color:var(--or)">+${q.r} 🪙</button>` : '<span style="color:var(--mu)">В процессе</span>'}</div>`;
                }).join('')}
            </div>
            <div class="slbl"><span>Магазин и Трофеи (${p.ach.length}/5)</span></div>
            <div class="card">
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:7px;margin-bottom:10px">
                    <button class="btn2" data-gr="visor">🕶 Визор (30 🪙)</button>
                    <button class="btn2" data-gr="crown">👑 Корона (60 🪙)</button>
                </div>
                <div>${['Снайпер', 'Камбэк', 'Железный', 'Альфа', 'Геймер'].map(a => `<span class="tag" style="${p.ach.includes(a) ? 'background:var(--as);color:var(--ac)' : 'opacity:.4'}">${p.ach.includes(a) ? '★ ' : ''}${a}</span>`).join('')}</div>
            </div>`;

        $('fk').onclick = () => feed('k', 15, 20, '+20 XP!');
        $('fb').onclick = () => feed('b', 30, 45, '+45 XP!');
        $('fs').onclick = () => feed('s', 50, 85, '+85 XP!');
        $('p-play').onclick = () => { fx('ok', 'tap'); arcadeOn = true; renderTab('pet'); runArcade(); };
        $('p-frz').onclick = () => {
            if (p.streak.freeze) return;
            if (p.coins < 25) { fx('bad'); toast('Нужно 25 монет'); return; }
            p.coins -= 25; p.streak.freeze = true; savePet(p); fx('ok', 'heavy'); toast('Заморозка стрика куплена!'); renderTab('pet');
        };
        if ($('p-dog')) $('p-dog').onclick = () => { fx('tap', 'tap'); petMood = 'happy'; toast('Гав! Тащим четверть!'); setTimeout(() => { petMood = ''; if (tab === 'pet' && !arcadeOn) renderTab('pet'); }, 1200); renderTab('pet'); };
        if ($('p-ren')) $('p-ren').onclick = () => { const n = prompt('Новое имя питомца:', p.name); if (n?.trim()) { p.name = n.trim().slice(0, 14); savePet(p); renderTab('pet'); } };
        if ($('arc-x')) $('arc-x').onclick = () => { stopArcade(); arcadeOn = false; fx('tap'); renderTab('pet'); };
        $('pg-pet').querySelectorAll('[data-qc]').forEach(b => b.onclick = () => {
            p.qClaim.push(b.dataset.qc); p.coins += +b.dataset.qr; savePet(p); fx('coin', 'heavy'); confetti(); toast(`+${b.dataset.qr} монет!`); renderTab('pet');
        });
        $('pg-pet').querySelectorAll('[data-gr]').forEach(b => b.onclick = () => {
            const g = b.dataset.gr, c = g === 'crown' ? 60 : 30;
            if (p.gear === g) { p.gear = 'auto'; savePet(p); renderTab('pet'); return; }
            if (p.coins < c) { fx('bad'); toast('Не хватает монет'); return; }
            p.coins -= c; p.gear = g; savePet(p); fx('ok', 'heavy'); toast('Скин надет!'); renderTab('pet');
        });
    }

    function runArcade() {
        stopArcade();
        const cv = $('arc-cv'); if (!cv) return;
        const ctx = cv.getContext('2d'), W = cv.width, H = cv.height;
        let px = W / 2, sc = 0, hp = 3, items = [], last = performance.now(), spT = 0;

        const move = x => { const r = cv.getBoundingClientRect(); px = Math.max(18, Math.min(W - 18, (x - r.left) / r.width * W)); };
        cv.onpointermove = e => move(e.clientX);
        cv.onpointerdown = e => move(e.clientX);

        function loop(t) {
            const dt = Math.min(0.05, (t - last) / 1000); last = t; spT += dt;
            if (spT > 0.55) { spT = 0; items.push({ x: 16 + Math.random() * (W - 32), y: -12, v: 95 + sc * 2.5, bad: Math.random() < 0.34 }); }
            ctx.clearRect(0, 0, W, H);
            // Игрок (пиксельный пёс)
            ctx.fillStyle = '#0A84FF'; ctx.fillRect(px - 14, H - 24, 28, 16);
            ctx.fillStyle = '#FFF'; ctx.fillRect(px - 8, H - 20, 4, 4); ctx.fillRect(px + 4, H - 20, 4, 4);

            for (let i = items.length - 1; i >= 0; i--) {
                const it = items[i]; it.y += it.v * dt;
                ctx.fillStyle = it.bad ? '#FF453A' : '#30D158';
                ctx.beginPath(); ctx.roundRect ? ctx.roundRect(it.x - 12, it.y - 10, 24, 20, 6) : ctx.fillRect(it.x - 12, it.y - 10, 24, 20); ctx.fill();
                ctx.fillStyle = '#fff'; ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'center';
                ctx.fillText(it.bad ? '2' : '10', it.x, it.y + 4);

                if (it.y > H - 30 && Math.abs(it.x - px) < 22) {
                    items.splice(i, 1);
                    if (it.bad) { hp--; fx('bad', 'heavy'); } else { sc++; fx('coin', 'tick'); }
                    if ($('arc-sc')) $('arc-sc').textContent = `Счёт: ${sc} • ${'♥'.repeat(Math.max(0, hp))}`;
                    if (hp <= 0) {
                        stopArcade();
                        const p = loadPet(), earned = Math.floor(sc * 1.5);
                        p.coins += earned; if (sc > p.best) p.best = sc; savePet(p);
                        arcadeOn = false; toast(`Игра окончена! +${earned} 🪙`); renderTab('pet'); return;
                    }
                } else if (it.y > H + 15) items.splice(i, 1);
            }
            arcadeRAF = requestAnimationFrame(loop);
        }
        arcadeRAF = requestAnimationFrame(loop);
    }

    function renderTab(t) {
        const data = computeGrades(selQ), petInfo = syncPet(data);
        if (t === 'home') renderHome(data, petInfo);
        else if (t === 'sched') renderSched(data);
        else if (t === 'grades') renderGrades(data);
        else if (t === 'pet') renderPet(petInfo);
        updateIsland();
    }
    function renderAll() { renderTab(tab); }

    window.__bosOnData = gotMarks => { renderAll(); if (gotMarks && app.classList.contains('min')) toast('Оценки пойманы! Нажми «В BilimOS»'); };
    renderAll();
    setInterval(() => { updateIsland(); if (tab === 'home') renderTab('home'); }, 20000);
})();
