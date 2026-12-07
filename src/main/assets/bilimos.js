(function () {
    'use strict';
    const VER = 'v16.0', TG = 'https://t.me/amirchekih';
    const LS = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? d; } catch { return d; } };
    const SS = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
    const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

    const SHIFTS = {
        s1_800:  { n: '1 смена (08:00)', t: ['08:00', '08:50', '09:40', '10:35', '11:25', '12:15', '13:05', '13:55'] },
        s1_830:  { n: '1 смена (08:30)', t: ['08:30', '09:20', '10:15', '11:10', '12:05', '13:00', '13:55', '14:50'] },
        s2_1400: { n: '2 смена (14:00)', t: ['14:00', '14:50', '15:40', '16:35', '17:25', '18:15', '19:05', '19:55'] }
    };

    const idb = (m, fn) => new Promise(res => {
        try {
            const rq = indexedDB.open('bos_media', 1);
            rq.onupgradeneeded = () => rq.result.createObjectStore('kv');
            rq.onsuccess = () => { const op = fn(rq.result.transaction('kv', m).objectStore('kv')); op.onsuccess = () => res(op.result); op.onerror = () => res(null); };
            rq.onerror = () => res(null);
        } catch { res(null); }
    });
    const getBg = () => idb('readonly', s => s.get('bg'));
    const setBg = v => idb('readwrite', s => v ? s.put(v, 'bg') : s.delete('bg'));

    // Время КЗ (UTC+5)
    const kzDate = s => {
        if (!s) return '';
        if (typeof s === 'number') return new Date(s + 18e6).toISOString().slice(0, 10);
        const x = String(s).trim();
        let m = x.match(/^(\d{2})\.(\d{2})\.(\d{4})/);
        if (m) return `${m[3]}-${m[2]}-${m[1]}`;
        if (/^\d{4}-\d{2}-\d{2}$/.test(x)) return x;
        const d = new Date(x);
        return isNaN(d) ? '' : new Date(d.getTime() + 18e6).toISOString().slice(0, 10);
    };
    const dateMs = s => { const kd = kzDate(s); if (!kd) return 0; const [y, m, d] = kd.split('-').map(Number); return Date.UTC(y, m - 1, d, 12); };
    const toDow = s => { const ms = dateMs(s); return ms ? new Date(ms).getUTCDay() : -1; };
    const parseHM = v => { const m = String(v || '').match(/(\d{1,2}):(\d{2})/); if (!m) return ''; const h = +m[1], n = +m[2]; return (h <= 23 && n <= 59) ? String(h).padStart(2, '0') + ':' + String(n).padStart(2, '0') : ''; };
    const addM = (t, m) => { const [h, n] = (parseHM(t) || '08:30').split(':').map(Number); const x = h * 60 + n + m; return String(Math.floor(x / 60) % 24).padStart(2, '0') + ':' + String(x % 60).padStart(2, '0'); };
    const isDateKey = s => /^(\d{4}-\d{2}-\d{2}|\d{2}\.\d{2}\.\d{4})/.test(String(s || '').trim());
    const qOf = (ds, u = '') => {
        const kd = kzDate(ds);
        if (kd) {
            const [, m, d] = kd.split('-').map(Number);
            if (m === 9 || (m === 10 && d <= 25)) return 1;
            if ((m === 10 && d >= 26) || m === 11 || m === 12) return 2;
            if (m === 1 || m === 2 || (m === 3 && d <= 20)) return 3;
            if ((m === 3 && d >= 21) || m === 4 || m === 5) return 4;
        }
        const q = String(u).match(/[?&](?:quarter|quarterNumber|period)=([1-4])/i);
        return q ? +q[1] : 0;
    };
    const curQNow = () => qOf(new Date().toISOString()) || 2;
    const workKind = sc => {
        if (sc?.isSoch) return 'soch'; if (sc?.isSor) return 'sor';
        const t = String(sc?.type || sc?.workType || sc?.markType || '').toLowerCase();
        return (t.includes('soch') || t.includes('тжб') || t.includes('соч')) ? 'soch' : (t.includes('sor') || t.includes('бжб') || t.includes('сор')) ? 'sor' : '';
    };
    const pickName = n => {
        if (!n || typeof n !== 'object') return '';
        const s = n.subject;
        return n.subjectName || n.subject_name || n.subjectNameRu || n.subjectNameKz || (typeof s === 'string' ? s : (s?.name || s?.nameRu || s?.nameKz || s?.title)) || n.disciplineName || '';
    };

    // === 1. ПЕРЕХВАТ API ===
    if (!window.__bosH16) {
        window.__bosH16 = true; window.__bosAuth = null;
        window.__bosS = Object.assign({ sub: {}, mk: {}, meta: {}, tt: {}, dir: {}, urls: [] }, LS('bos_v16', LS('bos_v13', {})));
        ['sub', 'mk', 'meta', 'tt', 'dir'].forEach(k => { if (!window.__bosS[k]) window.__bosS[k] = {}; });

        let svT = null, rtT = null, gM = false, gL = 0;
        const flush = (m, lCnt) => {
            if (m) gM = true; gL += lCnt;
            clearTimeout(svT);
            svT = setTimeout(() => {
                SS('bos_v16', window.__bosS);
                const gm = gM, gl = gL; gM = false; gL = 0;
                window.__bosData?.(gm, gl > 0);
                const wm = sessionStorage.getItem('bos_web');
                if ((wm === 'm' && gm) || (wm === 'l' && gl >= 2)) {
                    clearTimeout(rtT);
                    rtT = setTimeout(() => { sessionStorage.removeItem('bos_web'); window.__bosRet?.(wm); }, 1200);
                }
            }, 120);
        };

        function ingest(u, res) {
            if (!res || typeof res !== 'object') return;
            const S = window.__bosS, cfg = LS('bos_cfg16', { shift: '', dur: 45 });
            const bells = (SHIFTS[cfg.shift] || SHIFTS.s2_1400).t, dur = cfg.dur || 45;
            let ch = false, m = false, lCnt = 0;

            if ((u.includes('/diary') || u.includes('/schedule')) && u.startsWith('http') && !S.urls.includes(u)) { S.urls.push(u); if (S.urls.length > 20) S.urls.shift(); }
            const data = res.data !== undefined ? res.data : res, urlQ = qOf('', u), defQ = urlQ || curQNow();

            if (u.includes('/diary/quarter') && Array.isArray(data)) {
                data.forEach(it => {
                    if (!it?.subjectId) return;
                    const id = String(it.subjectId), pv = S.sub[id] || {}, nm = pickName(it) || pv.name || ('Предмет ' + id);
                    const sM = {}, cM = {};
                    (pv.sL || []).forEach((x, i) => sM[x.u || (x.q + '_' + (x.d || i))] = x);
                    (pv.cL || []).forEach((x, i) => cM[x.u || (x.q + '_' + (x.d || i))] = x);
                    (it.schedules || []).forEach((sc, i) => {
                        const dt = sc.date || sc.lessonDate || '', q = qOf(dt, u) || defQ;
                        if (sc.uuid) S.meta[sc.uuid] = { d: dt, q };
                        const wk = workKind(sc), mx = Number(sc.markMax || sc.maxMark || 0);
                        if (wk === 'sor') sM[sc.uuid || (q + '_' + (dt || 's' + i))] = { u: sc.uuid || '', d: dt, q, max: mx };
                        else if (wk === 'soch') cM[sc.uuid || (q + '_' + (dt || 'c' + i))] = { u: sc.uuid || '', d: dt, q, max: mx };
                    });
                    S.sub[id] = { id, name: nm, pt: it.periodType || pv.pt || 'quarter', st: it.scoreType || pv.st || 'mark', sL: Object.values(sM), cL: Object.values(cM) };
                    ch = true;
                });
            }
            if (u.includes('/subjects') && Array.isArray(data)) {
                data.forEach(it => { const id = String(it.subjectId || it.id || ''), nm = pickName(it) || it.name || ''; if (id && nm && !S.sub[id]) { S.sub[id] = { id, name: nm, pt: 'quarter', st: 'mark', sL: [], cL: [] }; ch = true; } });
            }
            if (u.includes('/diary/quarter') && data && !Array.isArray(data)) {
                Object.entries(data).forEach(([k, r]) => {
                    if (!r || typeof r !== 'object') return;
                    const mt = S.meta[k] || {}, dt = r.date || r.lessonDate || r.formattedScore?.date || r.sor?.date || r.soch?.date || mt.d || '';
                    r.__q = qOf(dt, u) || mt.q || urlQ || S.mk[k]?.__q || 0;
                    r.__dt = dt || S.mk[k]?.__dt || '';
                    S.mk[k] = r; ch = m = true;
                });
            }
            if (!u.includes('/diary/quarter') && !u.includes('/subjects') && !u.includes('/summary') && !u.includes('cdn-cgi')) {
                const batch = {}, seq = {};
                const walk = (n, pD, pW) => {
                    if (!n || typeof n !== 'object') return;
                    if (Array.isArray(n)) return n.forEach(el => walk(el, pD, pW));
                    const oD = n.date || n.lessonDate || n.lesson_date || n.dayDate || n.scheduleDate || n.day || '';
                    const cD = isDateKey(oD) ? oD : pD;
                    let dw = cD ? toDow(cD) : -1;
                    if (dw < 0) { const rw = Number(n.dayOfWeek ?? n.weekDay ?? n.day_of_week ?? n.dayNumber ?? n.weekday); if (rw >= 1 && rw <= 6) dw = rw; }
                    if (dw < 1 || dw > 6) dw = pW;
                    const nm = pickName(n);
                    if (nm && dw >= 1 && dw <= 6) {
                        seq[dw] = (seq[dw] || 0) + 1;
                        const num = Number(n.lessonNumber || n.lesson_number || n.number || n.order || n.position) || seq[dw];
                        const rawSt = parseHM(n.timeStart || n.startTime || n.start_time || n.beginTime || n.start);
                        const rawEn = parseHM(n.timeEnd || n.endTime || n.end_time || n.end);
                        const st = rawSt || bells[num - 1] || addM(bells[0], (num - 1) * (dur + 10));
                        const en = rawEn || addM(st, dur);
                        batch[dw] = batch[dw] || {};
                        batch[dw][st] = { st, en, num, id: String(n.subjectId || nm), nm: String(nm), rm: String(n.cabinet || n.room || n.classroom || ''), man: false, hasRealTime: !!rawSt };
                        const fs = (n.files || n.attachments || []).map(f => f?.url || f?.link ? { n: f.name || 'Файл', u: f.url || f.link } : null).filter(Boolean);
                        S.dir[dw + '_' + num] = { t: n.topic || n.theme || S.dir[dw + '_' + num]?.t || '', hw: n.homework || n.homeTask || S.dir[dw + '_' + num]?.hw || '', fs: fs.length ? fs : (S.dir[dw + '_' + num]?.fs || []) };
                        return;
                    }
                    Object.entries(n).forEach(([k, v]) => { if (v && typeof v === 'object') walk(v, isDateKey(k) ? k : cD, dw); });
                };
                walk(data, '', -1);
                Object.entries(batch).forEach(([dw, slots]) => {
                    const pv = S.tt[dw] || {}, mg = {};
                    Object.entries(pv).forEach(([k, v]) => { if (v?.man) mg[k] = v; });
                    Object.entries(slots).forEach(([k, v]) => { if (!mg[k]) mg[k] = v; lCnt++; });
                    S.tt[dw] = mg; ch = true;
                });
            }
            if (ch) flush(m, lCnt);
        }

        const isA = u => /\.(js|css|png|jpg|jpeg|svg|woff2?|ico|webp|mp4)(\?|$)/i.test(String(u || ''));
        const oO = XMLHttpRequest.prototype.open, oH = XMLHttpRequest.prototype.setRequestHeader, oS = XMLHttpRequest.prototype.send;
        XMLHttpRequest.prototype.open = function (m, u) { this.__u = String(u || ''); return oO.apply(this, arguments); };
        XMLHttpRequest.prototype.setRequestHeader = function (k, v) { if (String(k).toLowerCase() === 'authorization' && v) window.__bosAuth = String(v); return oH.apply(this, arguments); };
        XMLHttpRequest.prototype.send = function () {
            this.addEventListener('load', function () {
                if (this.__u && !isA(this.__u) && (this.responseText?.[0] === '{' || this.responseText?.[0] === '[')) try { ingest(this.__u, JSON.parse(this.responseText)); } catch {}
            });
            return oS.apply(this, arguments);
        };
        const oF = window.fetch;
        window.fetch = function (i) {
            const u = typeof i === 'string' ? i : (i?.url || '');
            return oF.apply(this, arguments).then(r => { if (u && !isA(u)) r.clone().json().then(j => ingest(u, j)).catch(() => {}); return r; });
        };
    }

    // === 2. ПОНЯТНЫЙ И ЧИСТЫЙ UI ===
    function mount() {
        if (document.getElementById('bos-host')) return;
        (window.__bosIvs || []).forEach(clearInterval);
        window.__bosIvs = [];

        const vp = document.querySelector('meta[name="viewport"]') || document.head.appendChild(Object.assign(document.createElement('meta'), { name: 'viewport' }));
        vp.content = 'width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no';

        const host = document.createElement('div');
        host.id = 'bos-host';
        host.style.cssText = 'all:initial;position:fixed;inset:0;width:100vw;height:100%;z-index:2147483647;pointer-events:none;';
        (document.body || document.documentElement).appendChild(host);
        const root = host.attachShadow({ mode: 'open' });
        const $ = id => root.getElementById(id);

        const CFG = Object.assign({ bg: 'oled', ac: '#3B82F6', dim: 62, shift: '', dur: 45, wStyle: 'oled', wAvg: true, snd: true, hap: true, ntf: true, intr: false }, LS('bos_cfg16', {}));
        const svCfg = () => SS('bos_cfg16', CFG);
        let bgData = '';

        const BGS = {
            oled: { n: 'Чёрный', l: 0, st: '#000', c: '#000', s1: '#14151C', s2: '#1F212B', s3: '#2E3140', bd: 'rgba(255,255,255,.11)', tx: '#F8FAFC', mu: '#94A3B8' },
            mid:  { n: 'Синий',  l: 0, st: '#060B18', c: '#060B18', s1: '#101A30', s2: '#1A2949', s3: '#283D68', bd: 'rgba(147,197,253,.16)', tx: '#F1F5F9', mu: '#93C5FD' },
            emr:  { n: 'Изумруд',l: 0, st: '#05110D', c: '#05110D', s1: '#0E221B', s2: '#173329', s3: '#244E3F', bd: 'rgba(110,231,183,.16)', tx: '#ECFDF5', mu: '#6EE7B7' },
            crm:  { n: 'Бордо',  l: 0, st: '#0C0407', c: '#0C0407', s1: '#1D0C11', s2: '#2E131B', s3: '#481F2B', bd: 'rgba(252,165,165,.16)', tx: '#FFF1F2', mu: '#FDA4AF' },
            lgt:  { n: 'Светлый',l: 1, st: '#F1F5F9', c: '#F1F5F9', s1: '#FFFFFF', s2: '#E2E8F0', s3: '#CBD5E1', bd: 'rgba(15,23,42,.10)', tx: '#0F172A', mu: '#475569' }
        };
        const ACS = ['#3B82F6', '#8B5CF6', '#10B981', '#D71921', '#F59E0B', '#EC4899'];
        const PAL = ['#3B82F6', '#8B5CF6', '#10B981', '#F59E0B', '#EC4899', '#06B6D4'];
        const sCol = nm => { let h = 0; for (let i = 0; i < String(nm).length; i++) h = (h * 31 + nm.charCodeAt(i)) | 0; return PAL[Math.abs(h) % PAL.length]; };
        const rgba = (hx, a) => { const h = hx.replace('#', ''), n = parseInt(h, 16); return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`; };

        let ac = null;
        const unl = () => { try { ac = ac || new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume(); } catch {} };
        root.addEventListener('pointerdown', unl, { passive: true });
        function sfx(t = 'tap') {
            if (!CFG.snd) return;
            try {
                unl(); if (!ac) return;
                const n = ac.currentTime, o = ac.createOscillator(), g = ac.createGain();
                o.frequency.setValueAtTime(t === 'ok' ? 620 : t === 'err' ? 180 : 520, n);
                o.frequency.exponentialRampToValueAtTime(t === 'ok' ? 920 : t === 'err' ? 95 : 280, n + .06);
                g.gain.setValueAtTime(.07, n); g.gain.exponentialRampToValueAtTime(.001, n + .06);
                o.connect(g); g.connect(ac.destination); o.start(n); o.stop(n + .07);
            } catch {}
        }
        const hap = k => { if (CFG.hap && window.BilimNative?.haptic) window.BilimNative.haptic(k || 'tick'); };
        const fx = (s = 'tap', h = 'tick') => { sfx(s); hap(h); };
        const copyStr = (txt, msg = 'Скопировано') => { window.BilimNative?.copyText ? window.BilimNative.copyText(txt) : navigator.clipboard?.writeText?.(txt); fx('ok', 'ok'); toast(msg); };

        const IC = {
            h: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><path d="M3 10.5L12 3l9 7.5M5 9.5V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9.5"/></svg>',
            s: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><rect x="3" y="4" width="18" height="17" rx="3"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>',
            g: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><rect x="3" y="12" width="4" height="9" rx="1"/><rect x="10" y="7" width="4" height="14" rx="1"/><rect x="17" y="3" width="4" height="18" rx="1"/></svg>',
            p: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><circle cx="11" cy="4" r="2"/><circle cx="18" cy="8" r="2"/><circle cx="20" cy="16" r="2"/><path d="M9 10a5 5 0 0 1 5 5v3.5a3.5 3.5 0 0 1-6.8 1.1Q6.5 17.5 4.5 16.8A3.5 3.5 0 0 1 5.5 10Z"/></svg>',
            r: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M21 12a9 9 0 0 0-9-9 9.7 9.7 0 0 0-6.7 2.7L3 8m0-5v5h5M3 12a9 9 0 0 0 9 9 9.7 9.7 0 0 0 6.7-2.7L21 16m-5 0h5v5"/></svg>',
            c: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9c.3.6.9 1 1.5 1H21a2 2 0 1 1 0 4h-.1c-.6 0-1.2.4-1.5 1z"/></svg>',
            x: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>',
            ok: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><polyline points="20 6 9 17 4 12"/></svg>'
        };

        root.innerHTML = `<style id="bos-vars"></style><style>
            *{box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,"SF Pro Display","Google Sans",Roboto,sans-serif;-webkit-tap-highlight-color:transparent}
            #app{position:fixed;inset:0;width:100%;height:100%;background:var(--bg);background-size:cover;background-position:center;color:var(--tx);display:flex;flex-direction:column;font-variant-numeric:tabular-nums;pointer-events:auto;overflow:hidden}
            #app.img::before{content:'';position:absolute;inset:0;background:rgba(0,0,0,var(--dim));pointer-events:none;z-index:0}
            #app>*{position:relative;z-index:1}
            #app.min{display:none}
            #isl{position:fixed;top:10px;left:50%;transform:translate3d(-50%,0,0);background:var(--s1);border:1px solid var(--bd);color:var(--tx);border-radius:99px;padding:6px 14px;font-size:12px;font-weight:700;display:flex;align-items:center;gap:7px;z-index:20;box-shadow:0 6px 20px rgba(0,0,0,.45);white-space:nowrap;max-width:86vw;overflow:hidden;pointer-events:auto}
            .id{width:7px;height:7px;border-radius:50%;background:var(--gr);flex-shrink:0}
            #fab{position:fixed;bottom:16px;left:14px;right:14px;background:var(--ac);color:#fff;border:0;border-radius:18px;padding:14px 16px;font:800 13px inherit;display:none;align-items:center;justify-content:space-between;z-index:15;box-shadow:0 8px 24px rgba(0,0,0,.5);pointer-events:auto}
            #fab.on{display:flex}
            .hd{padding:42px 16px 8px;display:flex;justify-content:space-between;align-items:center;flex-shrink:0}
            .ht{font-size:26px;font-weight:900;letter-spacing:-.035em;color:var(--tx)}
            .cb{height:36px;padding:0 11px;border-radius:12px;background:var(--s2);border:1px solid var(--bd);color:var(--tx);display:inline-flex;align-items:center;justify-content:center;gap:5px;font:700 12px inherit}.cb:active{transform:scale(.92)}
            .qb{display:flex;gap:5px;padding:0 14px 8px;flex-shrink:0}
            .qb button{flex:1;background:var(--s1);border:1px solid var(--bd);color:var(--mu);padding:7px 0;border-radius:12px;font:800 11.5px inherit}
            .qb button.on{background:var(--ac);color:#fff;border-color:var(--ac)}
            .mn{flex:1;min-height:0;overflow-y:auto;padding:2px 14px 14px;-webkit-overflow-scrolling:touch}
            .pg{display:none}.pg.on{display:block}
            .cd{background:var(--s1);border:1px solid var(--bd);color:var(--tx);border-radius:20px;padding:14px 15px;margin:0 0 10px}
            .hr{background:linear-gradient(145deg,var(--s1),var(--s2));border:1px solid var(--bd);color:var(--tx);border-radius:24px;padding:16px;margin:0 0 10px}
            .tp:active{transform:scale(.98)}
            .sl{font-size:11.5px;font-weight:800;text-transform:uppercase;letter-spacing:.04em;color:var(--mu);margin:14px 4px 7px;display:flex;justify-content:space-between;align-items:center}
            .sg{background:var(--s2);border-radius:14px;padding:3px;display:flex;gap:2px;margin:0 0 10px}
            .sg button{flex:1;background:0;border:0;color:var(--mu);padding:8px 2px;border-radius:11px;font:700 12px inherit}
            .sg button.on{background:var(--s1);color:var(--tx)}
            .tg{display:inline-block;font-size:11px;font-weight:700;padding:3px 8px;border-radius:8px;background:var(--s2);color:var(--mu);margin:2px 4px 0 0}
            .ch{display:inline-flex;align-items:center;font-size:11px;font-weight:800;padding:3px 8px;border-radius:8px;margin:3px 4px 0 0;background:var(--s2);color:var(--tx)}
            .br{height:6px;background:var(--s3);border-radius:99px;overflow:hidden;margin-top:6px}.br i{display:block;height:100%;border-radius:99px}
            .dkw{flex-shrink:0;padding:6px 14px 12px}
            .dk{width:100%;background:var(--s1);border:1px solid var(--bd);border-radius:24px;padding:5px;display:grid;grid-template-columns:repeat(4,1fr);gap:3px}
            .dk button{width:100%;background:0;border:0;color:var(--mu);padding:7px 2px;border-radius:19px;display:flex;flex-direction:column;align-items:center;gap:2px;font:700 10.5px inherit}
            .dk button.on{background:var(--as);color:var(--ac)}
            #shbg{display:none;position:fixed;inset:0;background:rgba(0,0,0,.75);z-index:30;align-items:flex-end;pointer-events:auto}
            #shbg.on{display:flex}
            .sh{width:100%;max-height:90vh;overflow-y:auto;background:var(--s1);color:var(--tx);border-top:1px solid var(--bd);border-radius:26px 26px 0 0;padding:12px 16px 32px}
            .bt{width:100%;background:var(--ac);color:#fff;border:0;padding:13px;border-radius:14px;font:800 13.5px inherit}.bt:active{transform:scale(.97)}
            .b2{background:var(--s2);border:1px solid var(--bd);color:var(--tx);padding:10px 12px;border-radius:13px;font:700 12.5px inherit}.b2:active{transform:scale(.96)}
            .ip{width:100%;background:var(--s2);border:1px solid var(--bd);color:var(--tx);padding:11px 12px;border-radius:13px;font:600 13px inherit;outline:0}
            .sw{width:46px;height:26px;border-radius:99px;background:var(--s3);position:relative;flex-shrink:0}.sw.on{background:var(--gr)}
            .sw:after{content:'';position:absolute;top:3px;left:3px;width:20px;height:20px;border-radius:50%;background:#fff;transition:transform .18s}.sw.on:after{transform:translateX(20px)}
            .sky{border-radius:22px;padding:16px;display:flex;flex-direction:column;align-items:center;border:1px solid var(--bd);margin:0 0 10px;background:linear-gradient(180deg,#152a4e,#254e8a)}
            .dg.h{animation:dj .55s infinite}@keyframes dj{0%,100%{transform:translateY(0)}50%{transform:translateY(-8px)}}
            #tour{display:none;position:fixed;inset:0;z-index:50;pointer-events:auto}#tour.on{display:block}
            #t-spot{position:fixed;border-radius:16px;box-shadow:0 0 0 9999px rgba(0,0,0,.8),0 0 22px 4px var(--ac);border:2px solid var(--ac);transition:all .2s;pointer-events:none}
            #t-card{position:fixed;left:16px;right:16px;background:var(--s1);border:1px solid var(--ac);border-radius:20px;padding:16px;color:var(--tx)}
            #t-arr{position:absolute;width:14px;height:14px;background:var(--s1);border-left:1px solid var(--ac);border-top:1px solid var(--ac);transform:rotate(45deg)}
        </style>
        <div id="isl"><span class="id"></span><span id="it">BilimOS</span></div>
        <button id="fab"><span id="fi">Ждём данные...</span><span>← В BilimOS</span></button>
        <div id="app">
            <div class="hd"><div class="ht" id="ht">Главная</div>
            <div style="display:flex;gap:7px"><button class="cb" id="bs">${IC.r} Обновить</button><button class="cb" id="bc">${IC.c}</button></div></div>
            <div class="qb" id="qb"><button data-q="1">1 ч.</button><button data-q="2">2 ч.</button><button data-q="3">3 ч.</button><button data-q="4">4 ч.</button><button data-q="all">Год</button></div>
            <div class="mn" id="mn"><div class="pg on" id="p-home"></div><div class="pg" id="p-sched"></div><div class="pg" id="p-grades"></div><div class="pg" id="p-pet"></div></div>
            <div class="dkw"><div class="dk" id="dk">
                <button class="on" data-p="home">${IC.h}Главная</button>
                <button data-p="sched">${IC.s}Уроки</button>
                <button data-p="grades">${IC.g}Оценки</button>
                <button data-p="pet">${IC.p}Питомец</button>
            </div></div>
        </div>
        <div id="shbg"><div class="sh" id="sh"></div></div>
        <div id="tour"><div id="t-spot"></div><div id="t-card"><div id="t-arr"></div>
            <div style="display:flex;justify-content:space-between;margin-bottom:6px"><span id="t-step" style="font-size:11px;font-weight:800;color:var(--ac)"></span><button id="t-skip" style="background:0;border:0;color:var(--mu);font:700 12px inherit">Пропустить ✕</button></div>
            <div id="t-title" style="font-size:16px;font-weight:900;margin-bottom:4px"></div>
            <div id="t-desc" style="font-size:12.5px;color:var(--mu);margin-bottom:12px"></div>
            <button class="bt" id="t-next">Понятно, дальше →</button>
        </div></div>`;

        const app = $('app'), isl = $('isl'), fab = $('fab'), shBg = $('shbg');
        let shDown = false;
        shBg.onpointerdown = e => { shDown = (e.target === shBg); };
        shBg.onclick = e => { if (shDown && e.target === shBg) clSh(); shDown = false; };

        let iTm = null, iMsg = '';
        const toast = m => { iMsg = m; updLive(true); clearTimeout(iTm); iTm = setTimeout(() => { iMsg = ''; updLive(true); }, 2000); };
        const opSh = h => { sfx('tap'); $('sh').innerHTML = h; shBg.classList.add('on'); };
        const clSh = () => { fx('tap'); shBg.classList.remove('on'); };
        const lock = v => { document.documentElement.style.overflow = document.body.style.overflow = v ? 'hidden' : ''; };

        function applyStyle() {
            const b = BGS[CFG.bg] || BGS.oled, a = CFG.ac || '#3B82F6';
            $('bos-vars').textContent = `:host,#app,#isl,#fab,#shbg,#tour{--bg:${bgData ? `url(${bgData})` : b.c};--s1:${b.s1};--s2:${b.s2};--s3:${b.s3};--bd:${b.bd};--tx:${b.tx};--mu:${b.mu};--ac:${a};--as:${rgba(a, .18)};--gr:#10B981;--or:#F59E0B;--rd:#EF4444;--dim:${(CFG.dim ?? 62) / 100}}`;
            app.classList.toggle('img', !!bgData);
            window.BilimNative?.setStatusBar?.(bgData ? '#000000' : b.st, !bgData && !!b.l);
            window.BilimNative?.setHaptics?.(!!CFG.hap);
        }
        applyStyle();
        getBg().then(v => { if (v) { bgData = v; applyStyle(); } });

        // Пересчёт времени звонков под выбранную смену
        function applyShiftAll() {
            const bells = (SHIFTS[CFG.shift] || SHIFTS.s2_1400).t;
            for (let d = 1; d <= 6; d++) {
                const arr = lsOf(d); if (!arr.length) continue;
                const nw = {};
                arr.forEach((l, i) => {
                    const idx = (l.num ? l.num - 1 : i);
                    const st = bells[idx] || addM(bells[0], idx * (CFG.dur + 10));
                    nw[st] = { ...l, st, en: addM(st, CFG.dur) };
                });
                window.__bosS.tt[d] = nw;
            }
            SS('bos_v16', window.__bosS);
        }

        // Интерактивный гайд при первом входе (выбор смены + стрелки на кнопки)
        let tourIdx = 0;
        const TOUR = [
            { tab: 'home', el: () => $('qb'), t: '1. Четверти и Год', d: 'Выбирай нужную четверть или смотри честную годовую оценку.' },
            { tab: 'sched', el: () => $('ssh'), t: '2. Твоя смена и звонки', d: 'Проверь свою смену (08:00, 08:30 или 14:00) — от неё зависит текущий урок на главной и в виджете.' },
            { tab: 'grades', el: () => $('p-grades'), t: '3. Оценки и симулятор', d: 'Нажми на любой предмет, чтобы узнать сколько баллов нужно до пятёрки.' },
            { tab: 'home', el: () => $('bc'), t: '4. Виджет и темы', d: 'В настройках можно добавить виджет на рабочий стол и поставить своё фото на фон.' }
        ];
        function runTourStep() {
            const s = TOUR[tourIdx];
            if (!s) { $('tour').classList.remove('on'); SS('bos_tour16', 1); return; }
            if (tab !== s.tab) goTab(s.tab);
            setTimeout(() => {
                const el = s.el(); if (!el) { tourIdx++; runTourStep(); return; }
                const r = el.getBoundingClientRect(), sp = $('t-spot'), cd = $('t-card'), ar = $('t-arr');
                sp.style.cssText = `left:${Math.max(4, r.left - 4)}px;top:${Math.max(4, r.top - 4)}px;width:${r.width + 8}px;height:${Math.min(180, r.height) + 8}px`;
                $('t-step').textContent = `Подсказка ${tourIdx + 1} из ${TOUR.length}`;
                $('t-title').textContent = s.t; $('t-desc').textContent = s.d;
                $('t-next').textContent = tourIdx === TOUR.length - 1 ? 'Готово ✓' : 'Дальше →';
                const below = Math.min(r.bottom, 260) + 170 < window.innerHeight;
                const ax = Math.max(24, Math.min(window.innerWidth - 54, r.left + r.width / 2 - 23));
                if (below) { cd.style.top = (Math.min(r.bottom, 260) + 16) + 'px'; cd.style.bottom = 'auto'; ar.style.cssText = `top:-8px;left:${ax}px;border-left:1px solid var(--ac);border-top:1px solid var(--ac);border-right:0;border-bottom:0`; }
                else { cd.style.top = 'auto'; cd.style.bottom = (window.innerHeight - r.top + 16) + 'px'; ar.style.cssText = `bottom:-8px;left:${ax}px;border-right:1px solid var(--ac);border-bottom:1px solid var(--ac);border-left:0;border-top:0`; }
            }, 60);
        }
        function askShiftFirst() {
            if (CFG.shift) { if (!LS('bos_tour16', 0)) { tourIdx = 0; $('tour').classList.add('on'); runTourStep(); } return; }
            opSh(`<div style="font-size:19px;font-weight:900;margin-bottom:6px">Во сколько начинаются уроки?</div>
                <div style="font-size:12.5px;color:var(--mu);margin-bottom:12px">Выбери свою смену, чтобы время звонков в расписании и виджете было точным:</div>
                ${Object.entries(SHIFTS).map(([k, v]) => `<button class="bt" data-pick="${k}" style="margin-bottom:8px">${v.n}</button>`).join('')}`);
            $('sh').querySelectorAll('[data-pick]').forEach(b => b.onclick = () => {
                CFG.shift = b.dataset.pick; svCfg(); applyShiftAll(); clSh(); render(); updLive(true);
                if (!LS('bos_tour16', 0)) { tourIdx = 0; $('tour').classList.add('on'); runTourStep(); }
            });
        }
        $('t-skip').onclick = () => { $('tour').classList.remove('on'); SS('bos_tour16', 1); };
        $('t-next').onclick = () => { tourIdx++; fx('ok'); runTourStep(); };

        const isBot = () => /cdn-cgi|challenge/.test(location.href.toLowerCase()) || /moment|checking|ddos|подожд|проверк/i.test(document.title || '') || !!document.querySelector('#challenge-running,#cf-wrapper,iframe[src*="turnstile"]');
        const isAuth = () => location.href.includes('login') || location.href.includes('auth') || !!document.querySelector('input[type="password"]');
        const countLessons = () => [1, 2, 3, 4, 5, 6].reduce((a, d) => a + Object.keys(window.__bosS.tt?.[d] || {}).length, 0);
        const updFab = () => { $('fi').textContent = isBot() ? '⏳ Проверка на бота (~5 сек)...' : isAuth() ? 'Войди в BilimClass' : `Оценок: ${Object.keys(window.__bosS.mk || {}).length} • Уроков: ${countLessons()}`; };
        const showWeb = keep => { app.classList.add('min'); fab.classList.add('on'); lock(false); updFab(); if (keep) sessionStorage.setItem('bos_web', keep); };
        const openApp = () => { fx('ok', 'ok'); sessionStorage.removeItem('bos_web'); app.classList.remove('min'); fab.classList.remove('on'); lock(true); render(); };

        if (sessionStorage.getItem('bos_web') || isBot() || isAuth()) showWeb(sessionStorage.getItem('bos_web'));
        else lock(true);
        window.__bosIvs.push(setInterval(() => { if (isBot() || isAuth()) { if (!app.classList.contains('min')) showWeb(sessionStorage.getItem('bos_web') || ''); updFab(); } else if (app.classList.contains('min')) updFab(); }, 900));

        // === 3. НАВИГАЦИЯ И ВРЕМЯ ===
        const kz = () => new Date(Date.now() + 18e6), tKey = () => kz().toISOString().slice(0, 10);
        const t2m = s => { const [h, m] = (parseHM(s) || '00:00').split(':').map(Number); return h * 60 + m; };
        const DAYS = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'], TT = { home: 'Главная', sched: 'Уроки', grades: 'Оценки', pet: 'Питомец' };
        const fmtD = s => { const kd = kzDate(s); return kd ? kd.slice(8, 10) + '.' + kd.slice(5, 7) : ''; };
        const base = () => 'https://www.bilimclass.kz' + ((location.pathname.match(/^\/\d{4}/) || [])[0] || '/2026');
        const todayDow = () => { const d = kz().getUTCDay(); return (d >= 1 && d <= 6) ? d : 1; };

        let tab = 'home', sQ = String(curQNow()), sD = String(todayDow()), hDay = 'today', gQ = '', hwSub = '', lastSt = { avg: '—', c5: 0, c4: 0, gpa: '—' };

        function goTab(id) {
            tab = id; fx('tap');
            $('ht').textContent = TT[id];
            root.querySelectorAll('#dk button').forEach(b => b.classList.toggle('on', b.dataset.p === id));
            root.querySelectorAll('.pg').forEach(p => p.classList.toggle('on', p.id === 'p-' + id));
            render();
        }
        root.querySelectorAll('#dk button').forEach(b => b.onclick = () => goTab(b.dataset.p));
        root.querySelectorAll('#qb button').forEach(b => b.onclick = () => { sQ = b.dataset.q; fx('tap'); render(); });

        const openWeb = (u, md) => { fx('tap'); clSh(); showWeb(md || 'w'); if (u) window.BilimNative?.loadUrl ? window.BilimNative.loadUrl(u) : (location.href = u); };
        window.__bosRet = md => { sD = String(todayDow()); openApp(); if (md === 'l') { goTab('sched'); toast(`Загружено уроков: ${countLessons()}`); } else toast('Оценки обновлены!'); };
        fab.onclick = openApp;
        window.__bosBack = () => { if ($('tour').classList.contains('on')) { $('tour').classList.remove('on'); return true; } if (shBg.classList.contains('on')) { clSh(); return true; } if (app.classList.contains('min')) return false; if (tab !== 'home') { goTab('home'); return true; } return false; };

        $('bs').onclick = () => {
            fx('tap');
            const us = window.__bosS.urls || [];
            if (us.length) {
                const h = window.__bosAuth ? { Authorization: window.__bosAuth } : {};
                Promise.all(us.map(u => fetch(u, { credentials: 'include', headers: h }).catch(() => null))).finally(() => { fx('ok', 'ok'); toast('Данные обновлены'); render(); });
            } else openWeb(base() + '/summary-estimates?type=current', 'm');
        };

        // === 4. ОЦЕНКИ И РАСПИСАНИЕ ===
        function calcQuarter(qNum) {
            const S = window.__bosS, mp = {};
            Object.values(S.sub || {}).forEach(s => mp[s.id] = { ...s, fo: [], sor: [], soch: [] });
            const all = [];
            Object.values(S.mk || {}).forEach(r => {
                const dt = r.__dt || r.date || r.formattedScore?.date || r.sor?.date || r.soch?.date || '', rQ = r.__q || qOf(dt);
                [['fo', r.formattedScore], ['sor', r.sor], ['soch', r.soch]].forEach(([t, o]) => {
                    if (!o || o.mark == null || !o.subjectId) return;
                    const sid = String(o.subjectId);
                    if (!mp[sid]) mp[sid] = { id: sid, name: 'Предмет ' + sid, pt: 'quarter', st: 'mark', sL: [], cL: [], fo: [], sor: [], soch: [] };
                    const mD = o.date || dt, q = qOf(mD) || rQ;
                    const e = { t, q, m: +o.mark, mx: +(o.markMax || 10), raw: kzDate(mD) || String(mD || ''), d: fmtD(mD), sn: mp[sid].name, sid };
                    all.push(e); if (!qNum || q === qNum) mp[sid][t].push(e);
                });
            });
            const list = Object.values(mp).map(s => {
                const sm = a => [a.reduce((x, y) => x + y.m, 0), a.reduce((x, y) => x + y.mx, 0)];
                const [fG, fM] = sm(s.fo), [sG, sM] = sm(s.sor), [cG, cM] = sm(s.soch);
                const fP = fM ? fG / fM * 100 : null, sP = sM ? sG / sM * 100 : null, cP = cM ? cG / cM * 100 : null;
                let pct = null;
                if (s.st !== 'credit') pct = cP != null ? (fP ?? 0) * .25 + (sP ?? 0) * .25 + cP * .5 : (fP != null && sP != null ? (fP + sP) / 2 : (fP ?? sP));
                const mk = pct == null ? null : (pct >= 84.5 ? 5 : pct >= 64.5 ? 4 : pct >= 39.5 ? 3 : 2);
                const sS = (s.sL || []).filter(x => !qNum || (x.q || curQNow()) === qNum);
                const sC = (s.cL || []).filter(x => !qNum || (x.q || curQNow()) === qNum);
                const planS = sS.length, planC = sC.length || (s.pt !== 'halfyear' && s.st !== 'credit' && qNum ? 1 : 0);
                const to5 = (pct != null && pct < 84.5) ? +(84.5 - pct).toFixed(1) : 999;
                return { ...s, fG, fM, fP, sG, sM, sP, cG, cM, cP, pct, mk, planS, planC, to5, sS, sC };
            });
            all.sort((a, b) => b.raw.localeCompare(a.raw));
            return { list, all };
        }
        function getGrades(qS) {
            if (qS === 'all') {
                const full = calcQuarter(0), qRes = [1, 2, 3, 4].map(n => calcQuarter(n));
                full.list.forEach(s => {
                    const qPcts = qRes.map(qr => qr.list.find(x => x.id === s.id)?.pct).filter(v => v != null);
                    if (qPcts.length) { s.pct = qPcts.reduce((a, b) => a + b, 0) / qPcts.length; s.mk = s.st === 'credit' ? null : (s.pct >= 84.5 ? 5 : s.pct >= 64.5 ? 4 : s.pct >= 39.5 ? 3 : 2); }
                });
                return full;
            }
            return calcQuarter(+qS);
        }

        const lsOf = d => Object.values(window.__bosS.tt?.[String(d)] || {}).sort((a, b) => t2m(a.st) - t2m(b.st));
        const ttCompactJson = () => {
            const out = {};
            for (let d = 1; d <= 6; d++) { const a = lsOf(d); if (a.length) out[d] = a.map(x => ({ st: x.st, en: x.en, nm: x.nm, rm: x.rm || '' })); }
            return JSON.stringify(out);
        };

        function getLive() {
            const k = kz(), dw = k.getUTCDay(), nm = k.getUTCHours() * 60 + k.getUTCMinutes(), ls = (dw >= 1 && dw <= 6) ? lsOf(dw) : [];
            const nd = (dw === 0 || dw === 6) ? 1 : dw + 1;
            for (let i = 0; i < ls.length; i++) {
                const l = ls[i], s = t2m(l.st), e = t2m(l.en);
                if (nm >= s && nm < e) return { m: 'now', dw, l, rem: ls.slice(i + 1), lf: e - nm, pc: Math.round((nm - s) / Math.max(1, e - s) * 100), nd, nls: lsOf(nd), tls: ls };
                if (nm < s) return { m: 'wait', dw, l, rem: ls.slice(i + 1), lf: s - nm, f: i === 0, nd, nls: lsOf(nd), tls: ls };
            }
            return { m: 'done', dw, nd, nls: lsOf(nd), tls: ls };
        }

        let lastW = '';
        function updLive(force) {
            const lv = getLive();
            let tx = `BilimOS ${VER}`, dt = 'var(--ac)';
            if (lv.m === 'now') { tx = `${lv.l.nm.slice(0, 15)} • ост. ${lv.lf}м`; dt = 'var(--gr)'; }
            else if (lv.m === 'wait') { tx = `${lv.f ? 'До урока' : 'Перемена'} • ${lv.lf}м`; }
            if (iMsg) { tx = iMsg; dt = 'var(--gr)'; }
            if ($('it').textContent !== tx) $('it').textContent = tx;
            isl.firstElementChild.style.background = dt;

            const ttJ = ttCompactJson(), qL = sQ === 'all' ? 'ГОД' : sQ + ' ЧЕТВЕРТЬ';
            const wk = [ttJ, lastSt.avg, lastSt.c5, lastSt.c4, lastSt.gpa, qL, CFG.wStyle, CFG.ac, CFG.wAvg].join('|');
            if (force || wk !== lastW) { lastW = wk; window.BilimNative?.syncWidget?.(ttJ, lastSt.avg, lastSt.c5, lastSt.c4, lastSt.gpa, qL, CFG.wStyle, CFG.ac, !!CFG.wAvg); }
        }
        window.__bosResume = () => { updLive(true); if (tab === 'home' || tab === 'sched') render(); };

        const gCol = (m, mx = 10) => { const r = mx ? m / mx : 0; return r >= .85 ? 'var(--gr)' : r >= .65 ? 'var(--ac)' : r >= .4 ? 'var(--or)' : 'var(--rd)'; };
        const ring = (pc, lb, cl, sz = 46) => { const r = sz / 2 - 4, c = 2 * Math.PI * r, o = c - Math.max(0, Math.min(100, pc || 0)) / 100 * c; return `<svg width="${sz}" height="${sz}" viewBox="0 0 ${sz} ${sz}" style="flex-shrink:0"><circle cx="${sz / 2}" cy="${sz / 2}" r="${r}" fill="none" stroke="var(--s2)" stroke-width="4.5"/><circle cx="${sz / 2}" cy="${sz / 2}" r="${r}" fill="none" stroke="${cl}" stroke-width="4.5" stroke-dasharray="${c}" stroke-dashoffset="${o}" stroke-linecap="round" transform="rotate(-90 ${sz / 2} ${sz / 2})"/><text x="${sz / 2}" y="${sz / 2 + 5}" text-anchor="middle" fill="var(--tx)" font-size="13" font-weight="900">${esc(lb)}</text></svg>`; };

        // === 5. ПИТОМЕЦ ===
        const getPet = () => Object.assign({ n: 'Пиксель', xp: 0, lv: 1, h: 80, c: 25, g: 'auto', daily: '', tr: { k: 1, b: 0, s: 0 }, cl: [] }, LS('bos_pet9', {}));
        const svPet = p => SS('bos_pet9', p);
        function dog(m, lv, g, sz = 96) {
            const vs = (g === 'v' || (lv >= 3 && g === 'auto')) ? '<rect x="4" y="4" width="8" height="2" fill="var(--ac)"/>' : '';
            const cr = (g === 'c' || (lv >= 6 && g === 'auto')) ? '<rect x="5" y="0" width="6" height="2" fill="var(--or)"/>' : '';
            return `<svg class="dg ${m}" width="${sz}" height="${Math.round(sz * .88)}" viewBox="0 0 16 14" shape-rendering="crispEdges">${cr}<rect x="1" y="6" width="1" height="2" fill="#fff"/><rect x="2" y="7" width="1" height="2" fill="#fff"/><rect x="3" y="1" width="2" height="3" fill="#fff"/><rect x="11" y="1" width="2" height="3" fill="#fff"/><rect x="4" y="2" width="8" height="6" fill="#fff"/><rect x="3" y="3" width="10" height="4" fill="#fff"/><rect x="5" y="4" width="1" height="2" fill="#000"/><rect x="10" y="4" width="1" height="2" fill="#000"/>${vs}<rect x="7" y="6" width="2" height="1" fill="#000"/><rect x="4" y="8" width="8" height="1" fill="var(--ac)"/><rect x="3" y="9" width="9" height="3" fill="#fff"/><rect x="3" y="12" width="2" height="2" fill="#fff"/><rect x="6" y="12" width="2" height="2" fill="#fff"/><rect x="10" y="12" width="2" height="2" fill="#fff"/></svg>`;
        }
        function syncPet() {
            const p = getPet(); let d = false;
            Object.values(window.__bosS.mk || {}).forEach(r => {
                [['fo', r.formattedScore], ['sor', r.sor], ['soch', r.soch]].forEach(([k, o]) => {
                    if (!o || o.mark == null) return;
                    const m = +o.mark, mx = +(o.markMax || 10), id = o.markUuid || (k + (o.date || '') + o.subjectId + m);
                    if (p.cl.includes(id)) return; p.cl.push(id); d = true;
                    if (k === 'fo' && m >= 10) { p.tr.k++; p.c += 5; }
                    else if (k === 'sor' && mx && m / mx >= .8) { p.tr.b++; p.c += 15; }
                    else if (k === 'soch' && mx && m / mx >= .8) { p.tr.s++; p.c += 30; }
                });
            });
            if (d) svPet(p);
            return p;
        }

        // === 6. ШТОРКИ: КАЛЬКУЛЯТОР ПРЕДМЕТА, ДОБАВЛЕНИЕ УРОКА, НАСТРОЙКИ ===
        function openSubj(s) {
            let fo = s.fo.map(x => ({ ...x })), sr = s.sG, sM = s.sM || 15, hS = s.sM > 0, sc = s.cG, cM = s.cM || (s.pt === 'halfyear' ? 0 : 25), hC = s.cM > 0;
            const evalTot = (fP, sP, cP) => cP != null ? (fP ?? 0) * .25 + (sP ?? 0) * .25 + cP * .5 : (fP != null && sP != null ? (fP + sP) / 2 : (fP ?? sP ?? 0));

            opSh(`<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px"><div><div style="font-size:19px;font-weight:900">${esc(s.name)}</div><div style="font-size:12px;color:var(--mu)">БЖБ ${s.sor.length}${s.planS ? '/' + s.planS : ''} • ТЖБ ${s.soch.length}${s.planC ? '/' + s.planC : ''}</div></div><button class="cb" id="sx">${IC.x}</button></div>
                <div class="cd" style="display:flex;justify-content:space-between;align-items:center"><div><div id="spct" style="font-size:32px;font-weight:900">0%</div><div id="sn5" style="font-size:12px;color:var(--gr);font-weight:700"></div></div><div id="srng"></div></div>
                <div class="cd">
                    <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:6px"><b>Симулятор оценок (нажми чтобы убрать)</b><span id="srst" style="color:var(--ac);cursor:pointer">Сброс</span></div>
                    <div id="sfo" style="margin-bottom:8px"></div>
                    <div style="display:grid;grid-template-columns:repeat(5,1fr);gap:5px;margin-bottom:10px">${[10, 9, 8, 7, 6].map(n => `<button class="b2" data-ad="${n}">+${n}</button>`).join('')}</div>
                    <div style="display:flex;justify-content:space-between;font-size:12px"><span>БЖБ балл</span><b id="ssv"></b></div>
                    <input type="range" id="rsr" min="0" max="${sM}" value="${hS ? sr : 0}" style="width:100%;accent-color:var(--ac);margin-bottom:8px">
                    ${cM ? `<div style="display:flex;justify-content:space-between;font-size:12px"><span>ТЖБ балл</span><b id="scv"></b></div><input type="range" id="rsc" min="0" max="${cM}" value="${hC ? sc : 0}" style="width:100%;accent-color:var(--gr)">` : ''}
                </div>`);

            const drawChips = () => {
                $('sfo').innerHTML = fo.map((x, i) => `<span data-rm="${i}" class="ch" style="cursor:pointer">${x.m}</span>`).join('') || '<span style="font-size:11px;color:var(--mu)">Нет ФО</span>';
                $('sfo').querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { fo.splice(+b.dataset.rm, 1); drawChips(); updSim(); });
            };
            const updSim = () => {
                const fG = fo.reduce((a, b) => a + b.m, 0), fM = fo.reduce((a, b) => a + b.mx, 0);
                const fP = fM ? fG / fM * 100 : null, sP = (hS && sM) ? sr / sM * 100 : null, cP = (hC && cM) ? sc / cM * 100 : null;
                const tt = evalTot(fP, sP, cP), gr = tt >= 84.5 ? 5 : tt >= 64.5 ? 4 : tt >= 39.5 ? 3 : 2, cl = gr === 5 ? 'var(--gr)' : gr === 4 ? 'var(--ac)' : 'var(--or)';
                let need = tt >= 84.5 ? 'Пятёрка уже выходит ✓' : 'Добавь оценки выше';
                if (tt < 84.5) {
                    for (let t = 1; t <= 12; t++) { if (evalTot((fG + t * 10) / (fM + t * 10) * 100, sP, cP) >= 84.5) { need = `До «5» нужно: ${t} шт. «10» ФО`; break; } }
                }
                $('spct').textContent = tt.toFixed(1) + '%'; $('spct').style.color = cl;
                $('sn5').textContent = need; $('srng').innerHTML = ring(tt, gr, cl, 54);
                $('ssv').textContent = hS ? `${sr}/${sM}` : '—'; if ($('scv')) $('scv').textContent = hC ? `${sc}/${cM}` : '—';
            };
            drawChips(); updSim();
            $('sx').onclick = clSh;
            $('srst').onclick = () => { fo = s.fo.map(x => ({ ...x })); sr = s.sG; hS = s.sM > 0; sc = s.cG; hC = s.cM > 0; $('rsr').value = hS ? sr : 0; if ($('rsc')) $('rsc').value = hC ? sc : 0; drawChips(); updSim(); };
            $('sh').querySelectorAll('[data-ad]').forEach(b => b.onclick = () => { fo.push({ m: +b.dataset.ad, mx: 10 }); drawChips(); updSim(); });
            $('rsr').oninput = e => { hS = true; sr = +e.target.value; updSim(); };
            if ($('rsc')) $('rsc').oninput = e => { hC = true; sc = +e.target.value; updSim(); };
        }

        function openLessonForm(list, ex) {
            const bells = (SHIFTS[CFG.shift] || SHIFTS.s2_1400).t, dL = lsOf(sD);
            const dSt = ex ? ex.st : (bells[dL.length] || bells[0]), dEn = ex ? ex.en : addM(dSt, CFG.dur || 45);
            opSh(`<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px"><b style="font-size:18px">${ex ? 'Изменить урок' : 'Добавить урок'} (${DAYS[+sD]})</b><button class="cb" id="ax">${IC.x}</button></div>
                ${list.length ? `<select class="ip" id="asl" style="margin-bottom:8px"><option value="">— Выбрать предмет из списка —</option>${list.map(x => `<option value="${esc(x.name)}">${esc(x.name)}</option>`).join('')}</select>` : ''}
                <input class="ip" id="anm" value="${esc(ex?.nm || '')}" placeholder="Название предмета" style="margin-bottom:8px">
                <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:7px;margin-bottom:12px"><input class="ip" id="ast" value="${esc(dSt)}" placeholder="Начало"><input class="ip" id="aen" value="${esc(dEn)}" placeholder="Конец"><input class="ip" id="arm" value="${esc(ex?.rm || '')}" placeholder="Каб."></div>
                <button class="bt" id="aok">Сохранить</button>`);
            $('ax').onclick = clSh;
            if ($('asl')) $('asl').onchange = e => { if (e.target.value) $('anm').value = e.target.value; };
            $('aok').onclick = () => {
                const nm = $('anm').value.trim(), st = parseHM($('ast').value) || dSt, en = parseHM($('aen').value) || addM(st, CFG.dur || 45), rm = $('arm').value.trim();
                if (!nm) return;
                window.__bosS.tt[sD] = window.__bosS.tt[sD] || {};
                if (ex && ex.st !== st) delete window.__bosS.tt[sD][ex.st];
                window.__bosS.tt[sD][st] = { st, en, num: dL.length + 1, id: nm, nm, rm, man: true };
                SS('bos_v16', window.__bosS); fx('ok', 'ok'); clSh(); render(); updLive(true);
            };
        }

        function openSet() {
            const hasW = !!window.BilimNative?.hasWidget?.();
            const sw = (id, t, on) => `<div id="${id}" style="display:flex;justify-content:space-between;align-items:center;padding:11px 0;border-bottom:1px solid var(--bd);cursor:pointer"><span style="font-size:13.5px;font-weight:700">${t}</span><div class="sw ${on ? 'on' : ''}"></div></div>`;
            opSh(`<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px"><b style="font-size:20px">Настройки BilimOS</b><button class="cb" id="sx">${IC.x}</button></div>
                <div class="cd">
                    <div style="font-size:12px;color:var(--mu);margin-bottom:8px">Виджет рабочего стола (${hasW ? 'установлен ✓' : 'не добавлен'})</div>
                    <button class="bt" id="spin">${hasW ? 'Обновить виджет' : 'Добавить виджет на экран'}</button>
                </div>
                <div class="sl"><span>Темы и свой фон</span></div>
                <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:7px;margin-bottom:8px">${Object.entries(BGS).map(([k, v]) => `<div data-bg="${k}" style="background:${v.c};border:2px solid ${!bgData && CFG.bg === k ? 'var(--ac)' : v.bd};border-radius:14px;padding:10px 6px;text-align:center;cursor:pointer;font-size:12px;font-weight:800;color:${v.tx}">${v.n}</div>`).join('')}<label style="background:var(--s2);border:2px dashed var(--ac);border-radius:14px;padding:10px 6px;text-align:center;cursor:pointer;font-size:12px;font-weight:800;color:var(--ac)">+ Фото<input type="file" id="bgf" accept="image/*" style="display:none"></label></div>
                ${bgData ? `<button class="b2" id="bgx" style="width:100%;margin-bottom:8px;color:var(--rd)">Убрать своё фото</button>` : ''}
                <div class="cd" style="display:flex;justify-content:space-between;padding:11px 14px">${ACS.map(c => `<span data-ac="${c}" style="width:28px;height:28px;border-radius:50%;background:${c};cursor:pointer;border:3px solid ${CFG.ac === c ? 'var(--tx)' : 'transparent'}"></span>`).join('')}</div>
                <div class="cd" style="padding:2px 14px">${sw('ssn', 'Звуки нажатий', CFG.snd)}${sw('shp', 'Вибрация', CFG.hap)}${sw('sw-av', 'Средний балл на виджете', CFG.wAvg)}</div>
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><button class="b2" id="stour">Показать гайд</button><button class="b2" id="swb">Открыть сайт</button></div>`);

            $('sx').onclick = clSh;
            $('stour').onclick = () => { clSh(); tourIdx = 0; $('tour').classList.add('on'); runTourStep(); };
            $('swb').onclick = () => openWeb(null, 'w');
            $('spin').onclick = () => { fx('ok', 'ok'); updLive(true); hasW ? toast('Виджет обновлён!') : window.BilimNative?.addWidget?.(); };
            $('sh').querySelectorAll('[data-bg]').forEach(e => e.onclick = () => { CFG.bg = e.dataset.bg; bgData = ''; setBg(''); svCfg(); applyStyle(); openSet(); });
            $('sh').querySelectorAll('[data-ac]').forEach(e => e.onclick = () => { CFG.ac = e.dataset.ac; svCfg(); applyStyle(); updLive(true); openSet(); render(); });
            if ($('bgx')) $('bgx').onclick = () => { bgData = ''; setBg(''); applyStyle(); openSet(); };
            $('bgf').onchange = e => {
                const f = e.target.files?.[0]; if (!f) return;
                const r = new FileReader();
                r.onload = ev => { const im = new Image(); im.onload = () => { const c = document.createElement('canvas'), sc = Math.min(1, 720 / im.width); c.width = im.width * sc; c.height = im.height * sc; c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); bgData = c.toDataURL('image/jpeg', .75); setBg(bgData); applyStyle(); openSet(); }; im.src = ev.target.result; };
                r.readAsDataURL(f);
            };
            const bS = (id, fn) => { $(id).onclick = () => { fn(); svCfg(); applyStyle(); fx('tap'); updLive(true); openSet(); }; };
            bS('ssn', () => CFG.snd = !CFG.snd); bS('shp', () => CFG.hap = !CFG.hap); bS('sw-av', () => CFG.wAvg = !CFG.wAvg);
        }
        $('bc').onclick = openSet;

        // === 7. РЕНДЕР 4 ВКЛАДОК (МАКСИМАЛЬНО ПРОСТО И ПОНЯТНО) ===
        function drawHw() {
            const box = $('hwbox'), hw = LS('bos_hw9', []);
            if (!box) return;
            box.innerHTML = hw.map((h, i) => `<div style="display:flex;align-items:center;justify-content:space-between;padding:8px 0;border-bottom:1px solid var(--bd)"><div data-ht="${i}" style="display:flex;align-items:center;gap:9px;flex:1;cursor:pointer;opacity:${h.d ? .45 : 1}"><span style="width:20px;height:20px;border-radius:6px;border:2px solid ${h.d ? 'var(--gr)' : 'var(--s3)'};background:${h.d ? 'var(--gr)' : '0'};color:#fff;display:flex;align-items:center;justify-content:center">${h.d ? IC.ok : ''}</span><div><div style="font-size:13px;font-weight:600;text-decoration:${h.d ? 'line-through' : 'none'}">${esc(h.t)}</div>${h.s ? `<span class="tg" style="font-size:10px">${esc(h.s)}</span>` : ''}</div></div><button data-hd="${i}" style="background:0;border:0;color:var(--mu)">${IC.x}</button></div>`).join('') || '<div style="font-size:12px;color:var(--mu)">Заданий пока нет</div>';
            box.querySelectorAll('[data-ht]').forEach(e => e.onclick = () => { hw[+e.dataset.ht].d = !hw[+e.dataset.ht].d; SS('bos_hw9', hw); drawHw(); });
            box.querySelectorAll('[data-hd]').forEach(e => e.onclick = () => { hw.splice(+e.dataset.hd, 1); SS('bos_hw9', hw); drawHw(); });
        }

        function render() {
            root.querySelectorAll('#qb button').forEach(b => b.classList.toggle('on', b.dataset.q === sQ));
            const data = getGrades(sQ), pet = syncPet(), { list, all } = data, grd = list.filter(s => s.pct != null);
            const avg = grd.length ? (grd.reduce((a, b) => a + b.pct, 0) / grd.length).toFixed(1) + '%' : '—';
            const gpa = grd.length ? (grd.reduce((a, b) => a + (b.mk || 0), 0) / grd.length).toFixed(2) : '—';
            const c5 = grd.filter(s => s.mk === 5).length, c4 = grd.filter(s => s.mk === 4).length;
            lastSt = { avg, c5, c4, gpa };

            if (tab === 'home') {
                const lv = getLive(), qM = sQ === 'all' ? all : all.filter(m => m.q === +sQ), noM = !Object.keys(window.__bosS.mk || {}).length;
                let scBody = '';
                if (hDay === 'tom') {
                    scBody = lv.nls.length ? lv.nls.map((x, i) => `<div style="display:flex;justify-content:space-between;font-size:13px;padding:3px 0"><span><b>${i + 1}.</b> ${esc(x.nm)}</span><span style="color:var(--mu)">${x.st}</span></div>`).join('') : `<div style="font-size:12.5px;color:var(--mu)">На ${DAYS[lv.nd]} уроков пока нет</div>`;
                } else if (lv.m === 'now') {
                    scBody = `<div style="display:flex;justify-content:space-between;font-size:12px;font-weight:800"><span style="color:var(--gr)">СЕЙЧАС ИДЁТ • ${lv.l.st}–${lv.l.en}</span><span>ост. ${lv.lf} мин</span></div><div style="font-size:19px;font-weight:900;margin:4px 0">${esc(lv.l.nm)}${lv.l.rm ? ` <span class="tg">каб. ${esc(lv.l.rm)}</span>` : ''}</div><div class="br"><i style="width:${lv.pc}%;background:var(--gr)"></i></div><div style="font-size:12px;color:var(--mu);margin-top:6px">${lv.rem.length ? 'Следующий: ' + esc(lv.rem[0].nm) + ' в ' + lv.rem[0].st : 'Это последний урок на сегодня'}</div>`;
                } else if (lv.m === 'wait') {
                    scBody = `<div style="display:flex;justify-content:space-between;font-size:12px;font-weight:800"><span style="color:var(--ac)">${lv.f ? 'СКОРО 1-Й УРОК' : 'ПЕРЕМЕНА'}</span><span>через ${lv.lf} мин</span></div><div style="font-size:19px;font-weight:900;margin:4px 0">${esc(lv.l.nm)}</div><div style="font-size:12px;color:var(--mu)">Начало в ${lv.l.st}${lv.l.rm ? ' • каб. ' + esc(lv.l.rm) : ''}</div>`;
                } else if (lv.tls.length) {
                    scBody = `<div style="font-size:13px;font-weight:800;color:var(--gr)">Уроки на сегодня закончились ✓</div><div style="font-size:12px;color:var(--mu);margin-top:3px">Нажми «Завтра» выше, чтобы посмотреть уроки</div>`;
                } else {
                    scBody = `<div style="font-size:14px;font-weight:800;margin-bottom:4px">Расписание ещё не загружено</div><div style="font-size:12px;color:var(--ac)">Нажми сюда, чтобы открыть дневник и загрузить →</div>`;
                }

                $('p-home').innerHTML = `${noM ? `<div class="cd" style="background:var(--as);border-color:var(--ac)"><div style="font-size:15px;font-weight:900;margin-bottom:4px">Шаг 1: Загрузи свои оценки</div><div style="font-size:12.5px;margin-bottom:10px">Открой сайт, пройди 5-секундную проверку и нажми «Барлық бағаларды көрсету».</div><button class="bt" id="hgm">Открыть оценки на сайте</button></div>` : ''}
                    <div class="hr">
                        <div style="font-size:11px;font-weight:800;color:var(--ac)">${sQ === 'all' ? 'ГОДОВОЙ СРЕДНИЙ БАЛЛ' : sQ + '-Я ЧЕТВЕРТЬ'}</div>
                        <div style="font-size:40px;font-weight:900;line-height:1.05;margin:4px 0">${avg}</div>
                        <div style="font-size:13px;color:var(--mu)">GPA <b style="color:var(--tx)">${gpa}</b> • Пятёрок: <b style="color:var(--gr)">${c5}</b> • Четвёрок: <b style="color:var(--ac)">${c4}</b></div>
                    </div>
                    <div class="sg" style="margin-bottom:7px"><button class="${hDay === 'today' ? 'on' : ''}" id="htod">Сегодня (${DAYS[lv.dw]})</button><button class="${hDay === 'tom' ? 'on' : ''}" id="htom">Завтра (${DAYS[lv.nd]})</button></div>
                    <div class="cd tp" id="hsc">${scBody}</div>
                    <div class="sl"><span>Последние оценки</span></div>
                    ${qM.slice(0, 6).map(r => `<div class="cd" style="padding:11px 14px;display:flex;justify-content:space-between;align-items:center"><div style="min-width:0;padding-right:8px"><div style="font-size:13.5px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(r.sn)}</div><div style="font-size:11px;color:var(--mu)">${r.t === 'fo' ? 'ФО' : r.t === 'sor' ? 'БЖБ' : 'ТЖБ'} • ${r.d}</div></div><b style="background:var(--s2);color:${gCol(r.m, r.mx)};padding:5px 10px;border-radius:10px;font-size:13px">${r.m}/${r.mx}</b></div>`).join('') || '<div class="cd" style="font-size:12.5px;color:var(--mu)">За эту четверть оценок пока нет</div>'}
                    <div style="text-align:center;font-size:11px;color:var(--mu);margin:14px 0">BilimOS ${VER} • @amirchekih</div>`;

                if ($('hgm')) $('hgm').onclick = () => openWeb(base() + '/summary-estimates?type=current', 'm');
                $('htod').onclick = () => { hDay = 'today'; render(); };
                $('htom').onclick = () => { hDay = 'tom'; render(); };
                $('hsc').onclick = () => { if (!lv.tls.length && !lv.nls.length) openWeb(base() + '/diary', 'l'); else goTab('sched'); };
            }

            if (tab === 'sched') {
                const dL = lsOf(sD), totL = countLessons(), lv = getLive(), curSh = SHIFTS[CFG.shift] || SHIFTS.s2_1400;
                $('p-sched').innerHTML = `<div class="cd" style="display:flex;justify-content:space-between;align-items:center;padding:11px 14px">
                        <div><div style="font-size:11px;color:var(--mu)">Твоя смена (нажми чтобы сменить)</div><b id="ssh" style="font-size:14px;color:var(--ac);cursor:pointer">${curSh.n} ▾</b></div>
                        <div style="display:flex;gap:6px"><button class="b2" id="sad">+ Урок</button><button class="b2" id="sre" style="color:var(--ac)">Загрузить</button></div>
                    </div>
                    <div class="sg">${[1, 2, 3, 4, 5, 6].map(d => `<button class="${sD == d ? 'on' : ''}" data-d="${d}">${DAYS[d]}</button>`).join('')}</div>
                    ${dL.map((l, i) => {
                        const isNow = (lv.m === 'now' && String(lv.dw) === sD && lv.l.st === l.st);
                        return `<div class="cd tp" data-li="${i}" style="display:flex;align-items:center;gap:12px;border-left:4px solid ${isNow ? 'var(--gr)' : sCol(l.nm)}">
                            <div style="width:46px;text-align:center"><div style="font-size:13.5px;font-weight:800;color:${isNow ? 'var(--gr)' : 'var(--tx)'}">${l.st}</div><div style="font-size:10.5px;color:var(--mu)">${l.en}</div></div>
                            <div style="flex:1;min-width:0"><div style="font-size:14.5px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${i + 1}. ${esc(l.nm)}${isNow ? ' <span class="tg" style="color:var(--gr)">СЕЙЧАС</span>' : ''}</div><div style="font-size:11.5px;color:var(--mu)">${l.rm ? 'Кабинет ' + esc(l.rm) : '45 мин'}</div></div>
                        </div>`;
                    }).join('') || `<div class="cd" style="text-align:center;padding:20px 14px"><div style="font-size:14px;font-weight:800;margin-bottom:6px">На ${DAYS[+sD]} уроков нет</div><button class="bt" id="sca">Загрузить из дневника</button></div>`}
                    ${totL ? `<button class="b2" id="sclr" style="width:100%;margin-bottom:10px;color:var(--rd)">Очистить всё расписание</button>` : ''}
                    <div class="sl"><span>Домашние задания</span></div>
                    <div class="cd">
                        ${list.length ? `<select class="ip" id="hwsel" style="margin-bottom:7px"><option value="">— Выбрать предмет (необязательно) —</option>${list.map(x => `<option value="${esc(x.name)}">${esc(x.name)}</option>`).join('')}</select>` : ''}
                        <div style="display:flex;gap:7px;margin-bottom:8px"><input class="ip" id="hwi" placeholder="Что задали?"><button class="bt" id="hwa" style="width:54px">+</button></div>
                        <div id="hwbox"></div>
                    </div>`;
                drawHw();

                $('ssh').onclick = () => {
                    const ks = Object.keys(SHIFTS);
                    CFG.shift = ks[(ks.indexOf(CFG.shift || 's2_1400') + 1) % ks.length];
                    svCfg(); applyShiftAll(); fx('ok'); toast('Выбрана: ' + SHIFTS[CFG.shift].n); render(); updLive(true);
                };
                $('sad').onclick = () => openLessonForm(list, null);
                $('sre').onclick = () => openWeb(base() + '/diary', 'l');
                if ($('sca')) $('sca').onclick = () => openWeb(base() + '/diary', 'l');
                if ($('sclr')) $('sclr').onclick = () => { window.__bosS.tt = {}; SS('bos_v16', window.__bosS); fx('err'); render(); updLive(true); };
                $('p-sched').querySelectorAll('[data-d]').forEach(b => b.onclick = () => { sD = b.dataset.d; render(); });
                $('p-sched').querySelectorAll('[data-li]').forEach(e => e.onclick = () => {
                    const l = dL[+e.dataset.li];
                    opSh(`<div style="font-size:19px;font-weight:900;margin-bottom:4px">${esc(l.nm)}</div><div style="font-size:12.5px;color:var(--mu);margin-bottom:14px">${DAYS[+sD]} • ${l.st}–${l.en}</div>
                        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><button class="bt" id="led">Изменить время/урок</button><button class="b2" id="ldl" style="color:var(--rd)">Удалить урок</button></div>`);
                    $('led').onclick = () => openLessonForm(list, l);
                    $('ldl').onclick = () => { delete window.__bosS.tt[sD][l.st]; SS('bos_v16', window.__bosS); clSh(); render(); updLive(true); };
                });
                const addHw = () => {
                    const inp = $('hwi'), v = inp.value.trim(); if (!v) return;
                    const sub = $('hwsel') ? $('hwsel').value : '';
                    const hw = LS('bos_hw9', []); hw.unshift({ t: v, s: sub, d: false }); SS('bos_hw9', hw);
                    inp.value = ''; fx('ok'); drawHw(); inp.focus();
                };
                $('hwa').onclick = addHw; $('hwi').onkeydown = e => { if (e.key === 'Enter') addHw(); };
            }

            if (tab === 'grades') {
                const ql = gQ.trim().toLowerCase();
                const arr = [...list].filter(s => !ql || s.name.toLowerCase().includes(ql)).sort((a, b) => a.to5 - b.to5 || (b.pct ?? -1) - (a.pct ?? -1));
                $('p-grades').innerHTML = `<input class="ip" id="gq" value="${esc(gQ)}" placeholder="Поиск предмета..." style="margin-bottom:10px">
                    <div id="glist">${arr.map(s => {
                        const cr = s.st === 'credit', cl = cr ? 'var(--gr)' : (s.mk === 5 ? 'var(--gr)' : s.mk === 4 ? 'var(--ac)' : s.mk ? 'var(--or)' : 'var(--mu)');
                        const ch = [...s.fo.slice(0, 8).map(x => `<span class="ch" style="color:${gCol(x.m, x.mx)}">${x.m}</span>`), ...s.sor.map(x => `<span class="ch" style="border:1px solid var(--ac);color:var(--ac)">БЖБ ${x.m}/${x.mx}</span>`), ...s.soch.map(x => `<span class="ch" style="border:1px solid var(--gr);color:var(--gr)">ТЖБ ${x.m}/${x.mx}</span>`)].join('');
                        return `<div class="cd tp" data-si="${s.id}" style="border-left:4px solid ${sCol(s.name)}"><div style="display:flex;justify-content:space-between;align-items:center;gap:10px"><div style="flex:1;min-width:0"><div style="font-size:15px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(s.name)}</div><div style="margin-top:3px"><span class="tg" style="color:${cl}">${cr ? 'Зачёт' : (s.pct != null ? s.pct.toFixed(1) + '%' : 'Нет баллов')}</span><span class="tg">БЖБ ${s.sor.length}${s.planS ? '/' + s.planS : ''} • ТЖБ ${s.soch.length}${s.planC ? '/' + s.planC : ''}</span></div></div>${ring(cr ? 100 : s.pct, cr ? 'ЗЧ' : (s.mk || '—'), cl, 46)}</div>${ch ? `<div style="margin-top:7px;padding-top:6px;border-top:1px solid var(--bd)">${ch}</div>` : ''}</div>`;
                    }).join('') || '<div class="cd" style="font-size:12.5px;color:var(--mu)">Предметы не найдены. Нажми «Обновить» сверху.</div>'}</div>`;
                $('gq').oninput = e => { gQ = e.target.value; render(); };
                $('p-grades').querySelectorAll('[data-si]').forEach(e => e.onclick = () => { const f = list.find(x => x.id === e.dataset.si); if (f) openSubj(f); });
            }

            if (tab === 'pet') {
                const nx = pet.lv * 100, canDaily = pet.daily !== tKey();
                const feed = (k, hA, xA) => {
                    if (!pet.tr[k]) { fx('err'); toast('Получай 10-ки за ФО, чтобы кормить питомца'); return; }
                    pet.tr[k]--; pet.h = Math.min(100, pet.h + hA); pet.xp += xA;
                    while (pet.xp >= pet.lv * 100) { pet.xp -= pet.lv * 100; pet.lv++; toast(`Уровень повышен: LVL ${pet.lv}!`); }
                    svPet(pet); fx('ok'); render();
                };
                $('p-pet').innerHTML = `<div class="sky">
                        <div style="width:100%;display:flex;justify-content:space-between;margin-bottom:8px"><span class="tg" style="background:rgba(0,0,0,.45);color:#fff">Уровень ${pet.lv}</span><span class="tg" style="background:rgba(0,0,0,.45);color:var(--or)">🪙 ${pet.c} монет</span></div>
                        <div style="margin:6px 0">${dog('h', pet.lv, pet.g, 104)}</div>
                        <div style="font-size:18px;font-weight:800;color:#fff">${esc(pet.n)}</div>
                        <div style="width:100%;margin-top:10px;background:rgba(0,0,0,.35);padding:9px 11px;border-radius:14px"><div style="display:flex;justify-content:space-between;font-size:11px;color:#fff"><span>Сытость ${pet.h}%</span><span>Опыт ${pet.xp}/${nx}</span></div><div class="br"><i style="width:${pet.h}%;background:var(--gr)"></i></div><div class="br" style="height:4px;margin-top:4px"><i style="width:${Math.min(100, Math.round(pet.xp / nx * 100))}%;background:var(--ac)"></i></div></div>
                    </div>
                    <button class="bt" id="pdaily" style="margin-bottom:10px;${canDaily ? '' : 'opacity:.5'}">${canDaily ? '🎁 Забрать ежедневный бонус (+20 монет)' : 'Бонус на сегодня уже получен ✓'}</button>
                    <div class="sl"><span>Покормить (еда даётся за пятёрки)</span></div>
                    <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:7px;margin-bottom:10px"><button class="b2" id="fk">Крекер ×${pet.tr.k}</button><button class="b2" id="fb">Кость ×${pet.tr.b}</button><button class="b2" id="fs">Стейк ×${pet.tr.s}</button></div>
                    <div class="sl"><span>Магазин одежды</span></div>
                    <div class="cd" style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><button class="b2" data-gr="v">🕶 Очки (30 🪙)</button><button class="b2" data-gr="c">👑 Корона (60 🪙)</button></div>`;
                $('fk').onclick = () => feed('k', 15, 20); $('fb').onclick = () => feed('b', 30, 45); $('fs').onclick = () => feed('s', 50, 85);
                $('pdaily').onclick = () => { if (!canDaily) return; pet.daily = tKey(); pet.c += 20; pet.tr.k++; svPet(pet); fx('ok'); toast('+20 монет и Крекер!'); render(); };
                $('p-pet').querySelectorAll('[data-gr]').forEach(b => b.onclick = () => { const g = b.dataset.gr, c = g === 'c' ? 60 : 30; if (pet.g === g) { pet.g = 'auto'; svPet(pet); render(); return; } if (pet.c < c) { fx('err'); toast('Мало монет'); return; } pet.c -= c; pet.g = g; svPet(pet); fx('ok'); render(); });
            }
            updLive(false);
        }

        window.__bosData = () => { updFab(); render(); };
        render();
        askShiftFirst();
        window.__bosIvs.push(setInterval(() => updLive(false), 15000));
    }

    if (document.body) mount();
    else window.addEventListener('DOMContentLoaded', mount, { once: true });
})();
