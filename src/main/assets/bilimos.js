(function () {
    'use strict';
    const VER = 'v11.0', TG = 'https://t.me/amirchekih';
    const LS = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? d; } catch { return d; } };
    const SS = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
    const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

    const SHIFTS = {
        s1_800: ['08:00', '08:50', '09:40', '10:35', '11:25', '12:15', '13:05', '13:55'],
        s1_830: ['08:30', '09:20', '10:15', '11:10', '12:05', '13:00', '13:55', '14:50'],
        s2_1400: ['14:00', '14:50', '15:40', '16:35', '17:25', '18:15', '19:05', '19:55']
    };

    // === УТИЛИТЫ ВРЕМЕНИ КЗ (UTC+5) ===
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
    const toDow = s => {
        const kd = kzDate(s); if (!kd) return -1;
        const [y, m, d] = kd.split('-').map(Number);
        return new Date(Date.UTC(y, m - 1, d, 12)).getUTCDay();
    };
    const parseHM = v => {
        const m = String(v || '').match(/(\d{1,2}):(\d{2})/);
        if (!m) return '';
        const h = +m[1], n = +m[2];
        return (h <= 23 && n <= 59) ? String(h).padStart(2, '0') + ':' + String(n).padStart(2, '0') : '';
    };
    const addM = (t, m) => {
        const [h, n] = (parseHM(t) || '08:30').split(':').map(Number);
        const x = h * 60 + n + m;
        return String(Math.floor(x / 60) % 24).padStart(2, '0') + ':' + String(x % 60).padStart(2, '0');
    };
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
    const workKind = sc => {
        const t = String(sc?.type || sc?.workType || sc?.markType || '').toLowerCase();
        if (t.includes('soch') || t.includes('тжб') || t.includes('соч') || t.includes('tjb')) return 'soch';
        if (t.includes('sor') || t.includes('бжб') || t.includes('сор') || t.includes('bjb')) return 'sor';
        return '';
    };

    // === 1. МГНОВЕННЫЙ ПЕРЕХВАТ API (ставится до загрузки DOM) ===
    if (!window.__bosH11) {
        window.__bosH11 = true; window.__bosAuth = null; window.__bosLog = [];
        window.__bosS = Object.assign({ sub: {}, mk: {}, meta: {}, tt: {}, dir: {}, urls: [] }, LS('bos_v11', LS('bos_v10', LS('bos_v9', {}))));
        ['sub', 'mk', 'meta', 'tt', 'dir'].forEach(k => { if (!window.__bosS[k]) window.__bosS[k] = {}; });
        if (!Array.isArray(window.__bosS.urls)) window.__bosS.urls = [];

        let svT = null, rtT = null, gM = false, gL = false;
        const flush = (m, l) => {
            if (m) gM = true; if (l) gL = true;
            clearTimeout(svT);
            svT = setTimeout(() => {
                SS('bos_v11', window.__bosS);
                const gm = gM, gl = gL; gM = gL = false;
                window.__bosData?.(gm, gl);
                const wm = sessionStorage.getItem('bos_web');
                if ((wm === 'm' && gm) || (wm === 'l' && gl)) {
                    clearTimeout(rtT);
                    rtT = setTimeout(() => { sessionStorage.removeItem('bos_web'); window.__bosRet?.(wm); }, 850);
                }
            }, 120);
        };

        function ingest(u, res) {
            if (!res || typeof res !== 'object') return;
            const S = window.__bosS, cfg = LS('bos_cfg11', LS('bos_cfg10', { shift: 's1_830', dur: 45 }));
            const bells = SHIFTS[cfg.shift] || SHIFTS.s1_830, dur = cfg.dur || 45;
            let ch = false, m = false, l = false;

            const su = String(u || '').replace(/^https?:\/\/[^/]+/, '').slice(0, 64);
            if (su && !window.__bosLog.includes(su)) { window.__bosLog.unshift(su); if (window.__bosLog.length > 8) window.__bosLog.pop(); }
            if ((u.includes('/diary') || u.includes('/schedule')) && u.startsWith('http') && !S.urls.includes(u)) { S.urls.push(u); if (S.urls.length > 25) S.urls.shift(); }

            const data = res.data !== undefined ? res.data : res, urlQ = qOf('', u);

            // Предметы + точный план БЖБ/ТЖБ
            if (u.includes('/diary/quarter') && Array.isArray(data)) {
                data.forEach(it => {
                    if (!it?.subjectId) return;
                    const id = String(it.subjectId), pv = S.sub[id] || {}, nm = it.subjectName || pv.name || ('Предмет ' + id);
                    const sM = {}, cM = {};
                    (pv.sL || []).forEach((x, i) => sM[x.u || (x.q + '_' + (x.d || i))] = x);
                    (pv.cL || []).forEach((x, i) => cM[x.u || (x.q + '_' + (x.d || i))] = x);
                    (it.schedules || []).forEach((sc, i) => {
                        const dt = sc.date || sc.lessonDate || '', q = qOf(dt, u) || urlQ;
                        if (sc.uuid && (dt || q)) S.meta[sc.uuid] = { d: dt, q };
                        const wk = workKind(sc), mx = Number(sc.markMax || sc.maxMark || 0);
                        if (wk === 'sor') sM[sc.uuid || (q + '_' + (dt || 's' + i))] = { u: sc.uuid || '', d: dt, q, max: mx };
                        else if (wk === 'soch') cM[sc.uuid || (q + '_' + (dt || 'c' + i))] = { u: sc.uuid || '', d: dt, q, max: mx };
                    });
                    S.sub[id] = { id, name: nm, pt: it.periodType || pv.pt || 'quarter', st: it.scoreType || pv.st || 'mark', sL: Object.values(sM), cL: Object.values(cM) };
                    ch = true;
                });
            }
            if (u.includes('/subjects') && Array.isArray(data)) {
                data.forEach(it => {
                    const id = String(it.subjectId || it.id || ''), nm = it.subjectName || it.name || '';
                    if (id && nm && !S.sub[id]) { S.sub[id] = { id, name: nm, pt: 'quarter', st: 'mark', sL: [], cL: [] }; ch = true; }
                });
            }
            // Оценки и посещаемость
            if (u.includes('/diary/quarter') && data && !Array.isArray(data)) {
                Object.entries(data).forEach(([k, r]) => {
                    if (!r || typeof r !== 'object') return;
                    const mt = S.meta[k] || {};
                    const dt = r.date || r.lessonDate || r.formattedScore?.date || r.sor?.date || r.soch?.date || mt.d || '';
                    const q = qOf(dt, u) || mt.q || urlQ || 0;
                    r.__q = q; r.__dt = dt; S.mk[q + '_' + k] = r; ch = m = true;
                });
            }
            // Расписание (строго дневник/расписание, без засорения из СОР/СОЧ)
            if (/\/(diary|schedule|timetable|lesson|rasp)/i.test(u) && !/\/diary\/quarter|\/subjects|\/summary|cdn-cgi/i.test(u)) {
                const batch = {}, seq = {};
                const walk = (n, pD, pW) => {
                    if (!n || typeof n !== 'object') return;
                    if (Array.isArray(n)) return n.forEach(el => walk(el, pD, pW));
                    const oD = n.date || n.lessonDate || n.lesson_date || n.dayDate || n.scheduleDate || '', cD = isDateKey(oD) ? oD : pD;
                    const oW = Number(n.dayOfWeek || n.weekDay || n.day_of_week || n.dayNumber) || 0;
                    const dw = cD ? toDow(cD) : (oW >= 1 && oW <= 6 ? oW : pW);
                    const nm = n.subjectName || n.subject_name || (typeof n.subject === 'string' ? n.subject : n.subject?.name) || n.disciplineName || n.discipline?.name;
                    if (nm && dw >= 1 && dw <= 6) {
                        seq[dw] = (seq[dw] || 0) + 1;
                        const num = Number(n.lessonNumber || n.lesson_number || n.number || n.order) || seq[dw];
                        const st = parseHM(n.timeStart || n.startTime || n.start_time || n.beginTime) || bells[num - 1] || addM(bells[0], (num - 1) * (dur + 10));
                        const en = parseHM(n.timeEnd || n.endTime || n.end_time) || addM(st, dur);
                        const id = String(n.subjectId || n.subject_id || n.subject?.id || nm);
                        batch[dw] = batch[dw] || {};
                        batch[dw][st] = { st, en, id, nm, rm: n.cabinet || n.room || n.classroom || n.roomNumber || '', man: false };
                        const fs = (n.files || n.attachments || []).map(f => f?.url || f?.link ? { n: f.name || 'Файл', u: f.url || f.link } : null).filter(Boolean);
                        S.dir[dw + '_' + st] = { t: n.topic || n.theme || n.lessonTopic || S.dir[dw + '_' + st]?.t || '', hw: n.homework || n.homeTask || n.task || S.dir[dw + '_' + st]?.hw || '', fs: fs.length ? fs : (S.dir[dw + '_' + st]?.fs || []) };
                        return;
                    }
                    Object.entries(n).forEach(([k, v]) => { if (v && typeof v === 'object') walk(v, isDateKey(k) ? k : cD, dw); });
                };
                walk(data, '', -1);
                Object.entries(batch).forEach(([dw, slots]) => {
                    const pv = S.tt[dw] || {}, mg = {};
                    Object.entries(pv).forEach(([k, v]) => { if (v?.man) mg[k] = v; });
                    Object.entries(slots).forEach(([k, v]) => { if (!mg[k]) mg[k] = v; });
                    S.tt[dw] = mg; ch = l = true;
                });
            }
            if (ch) flush(m, l);
        }

        const isAsset = u => /\.(js|css|png|jpg|jpeg|svg|woff2?|ico|webp|mp4)(\?|$)/i.test(String(u || ''));
        const oO = XMLHttpRequest.prototype.open, oH = XMLHttpRequest.prototype.setRequestHeader, oS = XMLHttpRequest.prototype.send;
        XMLHttpRequest.prototype.open = function (m, u) { this.__u = String(u || ''); return oO.apply(this, arguments); };
        XMLHttpRequest.prototype.setRequestHeader = function (k, v) { if (String(k).toLowerCase() === 'authorization' && v) window.__bosAuth = String(v); return oH.apply(this, arguments); };
        XMLHttpRequest.prototype.send = function () {
            this.addEventListener('load', function () {
                if (this.__u && !isAsset(this.__u) && (this.responseText?.[0] === '{' || this.responseText?.[0] === '[')) try { ingest(this.__u, JSON.parse(this.responseText)); } catch {}
            });
            return oS.apply(this, arguments);
        };
        const oF = window.fetch;
        window.fetch = function (i) {
            const u = typeof i === 'string' ? i : (i?.url || '');
            return oF.apply(this, arguments).then(r => { if (u && !isAsset(u)) r.clone().json().then(j => ingest(u, j)).catch(() => {}); return r; });
        };
    }

    // === 2. МОНТИРОВАНИЕ SHADOW DOM (100% изоляция от стилей сайта) ===
    function mount() {
        if (document.getElementById('bos-host')) return;
        const vp = document.querySelector('meta[name="viewport"]') || document.head.appendChild(Object.assign(document.createElement('meta'), { name: 'viewport' }));
        vp.content = 'width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no';

        const host = document.createElement('div');
        host.id = 'bos-host';
        host.style.cssText = 'all:initial;position:fixed;inset:0;width:100vw;height:100%;z-index:2147483647;pointer-events:none;';
        (document.body || document.documentElement).appendChild(host);
        const root = host.attachShadow({ mode: 'open' });
        const $ = id => root.getElementById(id);

        const CFG = Object.assign({ bg: 'oled', ac: '#3B82F6', img: '', shift: 's1_830', dur: 45, wStyle: 'oled', wAvg: true, snd: true, hap: true, wk: false, ntf: true, intr: false }, LS('bos_cfg11', LS('bos_cfg10', {})));
        const svCfg = () => SS('bos_cfg11', CFG);

        const BGS = {
            oled: { n: 'OLED', l: 0, st: '#000', c: '#000', s1: '#121216', s2: '#1C1C22', s3: '#2C2C36', bd: 'rgba(255,255,255,.09)', tx: '#F5F5F7', mu: '#8E8E93' },
            obs:  { n: 'Обсидиан', l: 0, st: '#07090F', c: '#07090F', s1: '#131722', s2: '#1D2333', s3: '#2A3348', bd: 'rgba(255,255,255,.09)', tx: '#F4F6FB', mu: '#8C96AA' },
            mid:  { n: 'Ночной', l: 0, st: '#060B18', c: '#060B18', s1: '#0F182C', s2: '#182644', s3: '#25385E', bd: 'rgba(147,197,253,.13)', tx: '#F0F6FF', mu: '#8FA5C9' },
            cos:  { n: 'Космос', l: 0, st: '#0B0716', c: '#0B0716', s1: '#181026', s2: '#261A3A', s3: '#3B2858', bd: 'rgba(216,180,254,.13)', tx: '#F7F2FF', mu: '#A799BE' },
            emr:  { n: 'Изумруд', l: 0, st: '#06120E', c: '#06120E', s1: '#0E201A', s2: '#162E26', s3: '#234A3C', bd: 'rgba(110,231,183,.13)', tx: '#ECFDF5', mu: '#86B5A3' },
            crm:  { n: 'Crimson', l: 0, st: '#0D0508', c: '#0D0508', s1: '#1C0C10', s2: '#2C1218', s3: '#471E28', bd: 'rgba(252,165,165,.13)', tx: '#FFF1F2', mu: '#B88A93' },
            cyb:  { n: 'Кибер', l: 0, st: '#051115', c: '#051115', s1: '#0C1E24', s2: '#122C34', s3: '#1F4956', bd: 'rgba(103,232,249,.13)', tx: '#ECFEFF', mu: '#84B4BE' },
            lgt:  { n: 'Светлая', l: 1, st: '#F2F4F8', c: '#F2F4F8', s1: '#FFFFFF', s2: '#E8EDF5', s3: '#DCE2EC', bd: 'rgba(15,23,42,.08)', tx: '#0F172A', mu: '#64748B' }
        };
        const ACS = ['#3B82F6', '#8B5CF6', '#10B981', '#D71921', '#F59E0B', '#EC4899', '#06B6D4', '#E5E7EB'];
        const PAL = ['#3B82F6', '#8B5CF6', '#10B981', '#F59E0B', '#EC4899', '#06B6D4', '#F97316', '#6366F1'];
        const sCol = nm => { let h = 0; for (let i = 0; i < String(nm).length; i++) h = (h * 31 + nm.charCodeAt(i)) | 0; return PAL[Math.abs(h) % PAL.length]; };
        const rgba = (hx, a) => { const h = hx.replace('#', ''), n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h, 16); return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`; };

        // Звук и вибрация
        let ac = null;
        const unl = () => { try { ac = ac || new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume(); } catch {} };
        root.addEventListener('pointerdown', unl, { passive: true });
        function sfx(t = 'tap') {
            if (!CFG.snd) return;
            try {
                unl(); if (!ac) return;
                const n = ac.currentTime;
                const tn = (f1, f2, d, v, w = 'sine', dl = 0) => {
                    const o = ac.createOscillator(), g = ac.createGain();
                    o.type = w; o.frequency.setValueAtTime(f1, n + dl); o.frequency.exponentialRampToValueAtTime(f2, n + dl + d);
                    g.gain.setValueAtTime(.001, n + dl); g.gain.linearRampToValueAtTime(v, n + dl + .005); g.gain.exponentialRampToValueAtTime(.001, n + dl + d);
                    o.connect(g); g.connect(ac.destination); o.start(n + dl); o.stop(n + dl + d + .015);
                };
                if (t === 'tap') tn(580, 290, .045, .09);
                else if (t === 'tab') { tn(420, 680, .042, .07); tn(680, 520, .038, .05, 'sine', .028); }
                else if (t === 'on') tn(440, 760, .05, .08);
                else if (t === 'off') tn(560, 310, .05, .08);
                else if (t === 'ok') { tn(523, 659, .065, .09); tn(659, 987, .1, .08, 'sine', .055); }
                else if (t === 'coin') { tn(880, 1174, .06, .09); tn(1318, 1760, .1, .08, 'sine', .05); }
                else if (t === 'err') tn(190, 95, .11, .1, 'triangle');
            } catch {}
        }
        const hap = k => { if (CFG.hap && window.BilimNative?.haptic) window.BilimNative.haptic(k || 'tick'); };
        const fx = (s = 'tap', h = 'tick') => { sfx(s); hap(h); };
        const cf = () => {
            for (let i = 0; i < 14; i++) {
                const p = root.appendChild(Object.assign(document.createElement('div'), { className: 'cf' }));
                p.style.cssText = `left:${32 + Math.random() * 36}%;top:38%;background:${['var(--ac)', 'var(--gr)', 'var(--or)', '#fff'][i % 4]};--dx:${(Math.random() - .5) * 220}px;--dy:${-60 - Math.random() * 130}px`;
                setTimeout(() => p.remove(), 780);
            }
        };

        const IC = {
            h: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><path d="M3 10.5L12 3l9 7.5M5 9.5V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9.5"/></svg>',
            s: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><rect x="3" y="4" width="18" height="17" rx="3"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>',
            g: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><rect x="3" y="12" width="4" height="9" rx="1"/><rect x="10" y="7" width="4" height="14" rx="1"/><rect x="17" y="3" width="4" height="18" rx="1"/></svg>',
            p: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><circle cx="11" cy="4" r="2"/><circle cx="18" cy="8" r="2"/><circle cx="20" cy="16" r="2"/><path d="M9 10a5 5 0 0 1 5 5v3.5a3.5 3.5 0 0 1-6.8 1.1Q6.5 17.5 4.5 16.8A3.5 3.5 0 0 1 5.5 10Z"/></svg>',
            r: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M21 12a9 9 0 0 0-9-9 9.7 9.7 0 0 0-6.7 2.7L3 8m0-5v5h5M3 12a9 9 0 0 0 9 9 9.7 9.7 0 0 0 6.7-2.7L21 16m-5 0h5v5"/></svg>',
            c: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9c.3.6.9 1 1.5 1H21a2 2 0 1 1 0 4h-.1c-.6 0-1.2.4-1.5 1z"/></svg>',
            x: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>',
            pl: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
            ok: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><polyline points="20 6 9 17 4 12"/></svg>',
            tg: '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path d="M21.2 4.3L2.9 11.4c-1.2.5-1.2 1.2-.2 1.5l4.7 1.5 10.9-6.9c.5-.3 1-.1.6.2L10 15.7l-.4 4.8c.5 0 .8-.2 1.1-.5l2.6-2.5 5.3 3.9c1 .5 1.7.3 1.9-.9l3.4-16c.3-1.4-.5-2-1.7-1.2z"/></svg>'
        };

        root.innerHTML = `<style>
            :host{--bg:#000;--s1:#121216;--s2:#1C1C22;--s3:#2C2C36;--bd:rgba(255,255,255,.09);--tx:#F5F5F7;--mu:#8E8E93;--ac:#3B82F6;--as:rgba(59,130,246,.18);--gr:#10B981;--or:#F59E0B;--rd:#EF4444;--sp:cubic-bezier(.22,1,.36,1);font-family:-apple-system,BlinkMacSystemFont,"SF Pro Display","Google Sans",Roboto,sans-serif;font-variant-numeric:tabular-nums;-webkit-tap-highlight-color:transparent}
            *{box-sizing:border-box}
            #app{position:fixed;inset:0;width:100%;height:100%;background:var(--bg);background-size:cover;background-position:center;color:var(--tx);display:flex;flex-direction:column;pointer-events:auto;overflow:hidden}
            #app.img::before{content:'';position:absolute;inset:0;background:rgba(0,0,0,.62);pointer-events:none;z-index:0}
            #app>*{position:relative;z-index:1}
            #app.min{display:none}
            #isl{position:fixed;top:10px;left:50%;transform:translate3d(-50%,0,0);background:var(--s1);border:1px solid var(--bd);color:var(--tx);border-radius:99px;padding:6px 14px;font-size:12px;font-weight:700;display:flex;align-items:center;gap:7px;z-index:20;box-shadow:0 6px 20px rgba(0,0,0,.4);transition:transform .18s var(--sp);white-space:nowrap;max-width:86vw;overflow:hidden;pointer-events:auto}
            #isl.pop{transform:translate3d(-50%,0,0) scale(1.05)}
            .id{width:7px;height:7px;border-radius:50%;background:var(--gr);flex-shrink:0}
            #fab{position:fixed;bottom:16px;left:14px;right:14px;background:var(--ac);color:#fff;border:0;border-radius:18px;padding:13px 16px;font:800 13px inherit;display:none;align-items:center;justify-content:space-between;z-index:15;box-shadow:0 8px 24px rgba(0,0,0,.45);pointer-events:auto}
            #fab.on{display:flex}
            .hd{padding:42px 16px 8px;display:flex;justify-content:space-between;align-items:center;flex-shrink:0}
            .ht{font-size:26px;font-weight:900;letter-spacing:-.035em;user-select:none}.hs{font-size:11px;color:var(--mu);font-weight:600}
            .cb{width:36px;height:36px;border-radius:13px;background:var(--s2);border:1px solid var(--bd);color:var(--tx);display:flex;align-items:center;justify-content:center;padding:0;transition:transform .12s var(--sp)}.cb:active{transform:scale(.88)}
            .cb.sp svg{animation:sp .7s linear infinite}@keyframes sp{to{transform:rotate(360deg)}}
            .qb{display:flex;gap:5px;padding:0 14px 8px;flex-shrink:0}
            .qb button{flex:1;background:var(--s1);border:1px solid var(--bd);color:var(--mu);padding:6px 0;border-radius:11px;font:800 11px inherit}
            .qb button.on{background:var(--ac);color:#fff;border-color:var(--ac)}
            .mn{flex:1;min-height:0;overflow-y:auto;overflow-x:hidden;padding:2px 14px 14px;-webkit-overflow-scrolling:touch;overscroll-behavior:contain}
            .pg{display:none}.pg.on{display:block;animation:pg .16s var(--sp)}@keyframes pg{from{opacity:0;transform:translate3d(0,5px,0)}to{opacity:1;transform:none}}
            .cd{background:var(--s1);border:1px solid var(--bd);border-radius:20px;padding:14px 15px;margin:0 0 10px;contain:layout style;transition:transform .12s var(--sp)}
            .hr{background:linear-gradient(135deg,var(--s1),var(--s2));border:1px solid var(--bd);border-radius:24px;padding:16px;margin:0 0 10px;contain:layout style}
            .tp:active{transform:scale(.97)}
            .sl{font-size:12px;font-weight:800;color:var(--mu);margin:14px 4px 7px;display:flex;justify-content:space-between;align-items:center}
            .bn{display:grid;grid-template-columns:1fr 1fr;gap:9px;margin:0 0 10px}.bn .cd{margin:0}
            .sg{background:var(--s2);border-radius:13px;padding:3px;display:flex;gap:2px;margin:0 0 10px}
            .sg button{flex:1;background:0;border:0;color:var(--mu);padding:7px 2px;border-radius:10px;font:700 12px inherit}
            .sg button.on{background:var(--s1);color:var(--tx)}
            .pl{display:flex;gap:6px;overflow-x:auto;padding-bottom:8px;scrollbar-width:none}.pl::-webkit-scrollbar{display:none}
            .pl button{background:var(--s1);border:1px solid var(--bd);color:var(--mu);padding:6px 12px;border-radius:99px;font:700 11px inherit;white-space:nowrap}
            .pl button.on{background:var(--ac);color:#fff;border-color:var(--ac)}
            .tg{display:inline-block;font-size:11px;font-weight:700;padding:3px 8px;border-radius:8px;background:var(--s2);color:var(--mu);margin:2px 4px 0 0}
            .ch{display:inline-flex;align-items:center;font-size:11px;font-weight:800;padding:3px 8px;border-radius:8px;margin:3px 4px 0 0;background:var(--s2)}
            .br{height:6px;background:var(--s3);border-radius:99px;overflow:hidden;margin-top:6px}.br i{display:block;height:100%;border-radius:99px;transition:width .3s var(--sp)}
            .db{height:7px;background:var(--s3);border-radius:99px;overflow:hidden;display:flex;gap:2px;margin:10px 0 6px}
            .dkw{flex-shrink:0;padding:6px 14px 12px}
            .dk{width:100%;background:var(--s1);border:1px solid var(--bd);border-radius:26px;padding:5px;display:grid;grid-template-columns:repeat(4,1fr);gap:3px;box-shadow:0 8px 24px rgba(0,0,0,.4)}
            .dk.c3{grid-template-columns:repeat(3,1fr)}
            .dk button{width:100%;background:0;border:0;color:var(--mu);padding:7px 2px;border-radius:21px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;font:700 10px inherit;transition:transform .12s var(--sp)}
            .dk button.on{background:var(--as);color:var(--ac)}.dk button:active{transform:scale(.9)}
            #shbg{display:none;position:fixed;inset:0;background:rgba(0,0,0,.68);z-index:30;align-items:flex-end;pointer-events:auto}
            #shbg.on{display:flex}
            .sh{width:100%;max-height:89vh;overflow-y:auto;background:var(--s1);border-top:1px solid var(--bd);border-radius:28px 28px 0 0;padding:10px 16px 32px;animation:su .2s var(--sp)}
            @keyframes su{from{transform:translate3d(0,100%,0)}to{transform:none}}
            .shh{width:36px;height:4px;border-radius:99px;background:var(--s3);margin:0 auto 12px}
            .bt{width:100%;background:var(--ac);color:#fff;border:0;padding:12px;border-radius:14px;font:800 13px inherit;transition:transform .12s var(--sp)}.bt:active{transform:scale(.96)}
            .b2{background:var(--s2);border:1px solid var(--bd);color:var(--tx);padding:9px 11px;border-radius:13px;font:700 12px inherit;transition:transform .12s var(--sp)}.b2:active{transform:scale(.94)}
            .ip{width:100%;background:var(--s2);border:1px solid var(--bd);color:var(--tx);padding:10px 12px;border-radius:13px;font:600 13px inherit;outline:0}.ip:focus{border-color:var(--ac)}
            .sw{width:46px;height:26px;border-radius:99px;background:var(--s3);position:relative;transition:background .18s;flex-shrink:0}.sw.on{background:var(--gr)}
            .sw:after{content:'';position:absolute;top:3px;left:3px;width:20px;height:20px;border-radius:50%;background:#fff;transition:transform .18s var(--sp)}.sw.on:after{transform:translateX(20px)}
            .bl{filter:blur(6px);transition:filter .2s}.bl.rv{filter:none}
            .sky{border-radius:22px;padding:16px;display:flex;flex-direction:column;align-items:center;border:1px solid var(--bd);margin:0 0 10px;overflow:hidden}
            .sd{background:linear-gradient(180deg,#183f73,#3378ba)}.se{background:linear-gradient(180deg,#1a1c38,#8d3f67)}.sn{background:linear-gradient(180deg,#050712,#121830)}
            .dg.h{animation:dj .55s var(--sp) infinite}.dg.e{animation:de .3s infinite}
            @keyframes dj{0%,100%{transform:translateY(0)}50%{transform:translateY(-8px)}}@keyframes de{0%,100%{transform:scale(1)}50%{transform:scale(1.1,.92)}}
            .cf{position:fixed;width:7px;height:7px;border-radius:2px;pointer-events:none;z-index:40;animation:cf .72s var(--sp) forwards}@keyframes cf{to{transform:translate3d(var(--dx),var(--dy),0) rotate(260deg);opacity:0}}
            .wg{display:grid;grid-template-columns:1fr 1fr;gap:8px}
            .vf{text-align:center;font-size:11px;font-weight:700;color:var(--mu);opacity:.45;margin:18px 0 6px;cursor:pointer;letter-spacing:.03em}
            .wp{border-radius:22px;padding:14px 15px;margin:0 0 10px;border:1px solid rgba(255,255,255,.14)}
        </style>
        <div id="isl"><span class="id"></span><span id="it">BilimOS</span></div>
        <button id="fab"><span id="fi">Ждём данные...</span><span>← В BilimOS</span></button>
        <div id="app">
            <div class="hd"><div><div class="ht" id="ht">Обзор</div><div class="hs">BilimOS ${VER}</div></div>
            <div style="display:flex;gap:7px"><button class="cb" id="bs">${IC.r}</button><button class="cb" id="bc">${IC.c}</button></div></div>
            <div class="qb" id="qb"><button data-q="1">1 ч.</button><button data-q="2">2 ч.</button><button data-q="3">3 ч.</button><button data-q="4">4 ч.</button><button data-q="all">Год</button></div>
            <div class="mn" id="mn"><div class="pg on" id="p-home"></div><div class="pg" id="p-sched"></div><div class="pg" id="p-grades"></div><div class="pg" id="p-pet"></div></div>
            <div class="dkw"><div class="dk" id="dk">
                <button class="on" data-p="home">${IC.h}Обзор</button>
                <button data-p="sched">${IC.s}Уроки</button>
                <button data-p="grades">${IC.g}Оценки</button>
                <button data-p="pet" id="dp">${IC.p}Питомец</button>
            </div></div>
        </div>
        <div id="shbg"><div class="sh" id="sh"></div></div>`;

        const app = $('app'), isl = $('isl'), fab = $('fab'), shBg = $('shbg');
        shBg.onclick = e => { if (e.target === shBg) clSh(); };

        let iTm = null, iMsg = '';
        const toast = m => { iMsg = m; isl.classList.add('pop'); updLive(true); clearTimeout(iTm); iTm = setTimeout(() => { iMsg = ''; isl.classList.remove('pop'); updLive(true); }, 2100); };
        const opSh = h => { sfx('tap'); $('sh').innerHTML = '<div class="shh"></div>' + h; shBg.classList.add('on'); };
        const clSh = () => { fx('tap', 'tick'); shBg.classList.remove('on'); };
        const openTg = () => { fx('ok', 'tap'); window.BilimNative?.openExt ? window.BilimNative.openExt(TG) : window.open(TG, '_blank'); };
        const lock = v => { document.documentElement.style.overflow = document.body.style.overflow = v ? 'hidden' : ''; };

        function applyStyle() {
            const b = BGS[CFG.bg] || BGS.oled, a = CFG.ac || '#3B82F6';
            Object.entries({ bg: CFG.img ? `url(${CFG.img})` : b.c, s1: b.s1, s2: b.s2, s3: b.s3, bd: b.bd, tx: b.tx, mu: b.mu, ac: a, as: rgba(a, .18) })
                .forEach(([k, v]) => host.style.setProperty('--' + k, v));
            app.classList.toggle('img', !!CFG.img);
            window.BilimNative?.setStatusBar?.(CFG.img ? '#000000' : b.st, !CFG.img && !!b.l);
            window.BilimNative?.setHaptics?.(!!CFG.hap); window.BilimNative?.setKeepScreen?.(!!CFG.wk);
        }
        applyStyle();

        // Детектор проверки на бота / логина
        const isBot = () => {
            const u = location.href.toLowerCase(), t = (document.title || '').toLowerCase(), tx = (document.body?.innerText || '').trim();
            if (u.includes('cdn-cgi') || u.includes('challenge')) return true;
            if (/just a moment|checking your browser|ddos|attention required|подождите|проверка/.test(t)) return true;
            if (document.querySelector('#challenge-running,#cf-challenge-running,#cf-wrapper,iframe[src*="challenges"],iframe[src*="turnstile"],iframe[src*="captcha"]')) return true;
            return tx.length > 0 && tx.length < 320 && /moment|checking|ddos|cloudflare|turnstile|captcha|verify|human|подожд|бот|проверк/i.test(tx);
        };
        const isAuth = () => location.href.includes('login') || location.href.includes('auth') || !!document.querySelector('input[type="password"]');

        const updFab = () => {
            const S = window.__bosS, m = Object.keys(S.mk || {}).length, l = [1, 2, 3, 4, 5, 6].reduce((a, d) => a + Object.keys(S.tt?.[d] || {}).length, 0);
            $('fi').textContent = isBot() ? '⏳ Проверка на бота (~5 сек)...' : isAuth() ? 'Войди в аккаунт BilimClass' : `Оценок: ${m} • Уроков: ${l}`;
        };
        const showWeb = keep => { app.classList.add('min'); fab.classList.add('on'); lock(false); updFab(); if (keep) sessionStorage.setItem('bos_web', keep); };
        const openApp = () => { fx('ok', 'ok'); sessionStorage.removeItem('bos_web'); app.classList.remove('min'); fab.classList.remove('on'); lock(true); render(); };

        if (sessionStorage.getItem('bos_web') || isBot() || isAuth()) showWeb(sessionStorage.getItem('bos_web'));
        else lock(true);

        setInterval(() => {
            if (isBot() || isAuth()) { if (!app.classList.contains('min')) showWeb(sessionStorage.getItem('bos_web') || ''); updFab(); }
            else if (app.classList.contains('min')) updFab();
        }, 900);

        // === 3. СОСТОЯНИЕ И НАВИГАЦИЯ ===
        const kz = () => new Date(Date.now() + 18e6), tKey = () => kz().toISOString().slice(0, 10);
        const t2m = s => { const [h, m] = (parseHM(s) || '00:00').split(':').map(Number); return h * 60 + m; };
        const DAYS = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'], TABS = ['home', 'sched', 'grades', 'pet'], TT = { home: 'Обзор', sched: 'Уроки', grades: 'Оценки', pet: 'Питомец' };
        const fmtD = s => { const kd = kzDate(s); return kd ? kd.slice(8, 10) + '.' + kd.slice(5, 7) : ''; };
        const base = () => 'https://www.bilimclass.kz' + ((location.pathname.match(/^\/\d{4}/) || [])[0] || '/2026');

        let tab = 'home', stl = false, arc = false, raf = null, pm = '', sQ = String(qOf(new Date().toISOString()) || 2);
        let sD = String((kz().getUTCDay() >= 1 && kz().getUTCDay() <= 6) ? kz().getUTCDay() : 1);
        let hDay = 'today', gM = 'sub', gSort = 'close', fF = 'all', sM = 'day', gQ = '';
        let foc = { l: 0, s: '', i: null }, lastSt = { avg: '—', c5: 0, c4: 0, gpa: '—' };

        const stopArc = () => { if (raf) { cancelAnimationFrame(raf); raf = null; } };
        function goTab(id) {
            if (stl && id === 'pet') id = 'home';
            stopArc(); arc = false; tab = id; fx('tab', 'tick');
            $('ht').textContent = TT[id];
            root.querySelectorAll('#dk button').forEach(b => b.classList.toggle('on', b.dataset.p === id));
            root.querySelectorAll('.pg').forEach(p => p.classList.toggle('on', p.id === 'p-' + id));
            render();
        }
        root.querySelectorAll('#dk button').forEach(b => b.onclick = () => goTab(b.dataset.p));
        root.querySelectorAll('#qb button').forEach(b => b.onclick = () => { sQ = b.dataset.q; fx('tap', 'tick'); render(); });

        let sx = 0, sy = 0;
        $('mn').addEventListener('touchstart', e => { if (e.target.closest('input,select,.pl,canvas')) { sx = 0; return; } sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
        $('mn').addEventListener('touchend', e => {
            if (!sx) return;
            const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy; sx = 0;
            if (Math.abs(dx) > 65 && Math.abs(dx) > Math.abs(dy) * 1.8) { const l = stl ? ['home', 'sched', 'grades'] : TABS, n = l[l.indexOf(tab) + (dx < 0 ? 1 : -1)]; if (n) goTab(n); }
        }, { passive: true });

        let lt = 0;
        $('ht').onclick = () => {
            if (Date.now() - lt < 350) { stl = !stl; fx('ok', 'heavy'); $('dp').style.display = stl ? 'none' : 'flex'; $('dk').classList.toggle('c3', stl); if (stl && tab === 'pet') goTab('home'); render(); toast(stl ? 'Стелс ВКЛ' : 'Обычный режим'); }
            lt = Date.now();
        };

        const openWeb = (u, md) => { fx('tap', 'tap'); clSh(); showWeb(md || 'w'); if (u) { window.BilimNative?.loadUrl ? window.BilimNative.loadUrl(u) : (location.href = u); } };
        window.__bosRet = md => { openApp(); toast(md === 'l' ? 'Расписание загружено!' : 'Оценки загружены!'); };
        fab.onclick = openApp;
        window.__bosBack = () => { if (shBg.classList.contains('on')) { clSh(); return true; } if (app.classList.contains('min')) return false; if (tab !== 'home') { goTab('home'); return true; } return false; };

        $('bs').onclick = function () {
            fx('tap', 'tap'); this.classList.add('sp');
            const us = window.__bosS.urls || [];
            if (us.length) {
                const h = window.__bosAuth ? { Authorization: window.__bosAuth } : {};
                Promise.all(us.map(u => fetch(u, { credentials: 'include', headers: h }).catch(() => null))).finally(() => { this.classList.remove('sp'); fx('ok', 'ok'); toast('Обновлено'); render(); });
            } else { setTimeout(() => this.classList.remove('sp'), 450); openWeb(base() + '/summary-estimates?type=current', 'm'); }
        };

        // === 4. ОЦЕНКИ, БЖБ/ТЖБ И РАСПИСАНИЕ ===
        function calcRaw(qS) {
            const S = window.__bosS, mp = {};
            Object.values(S.sub || {}).forEach(s => mp[s.id] = { ...s, fo: [], sor: [], soch: [] });
            const skD = new Set(), abD = new Set(), all = [];
            Object.values(S.mk || {}).forEach(r => {
                const dt = r.__dt || r.date || r.formattedScore?.date || r.sor?.date || r.soch?.date || '', rQ = r.__q || qOf(dt);
                if ((qS === 'all' || rQ === +qS) && r.attendance) {
                    const dk = kzDate(dt) || ('x' + rQ);
                    if (r.attendance === 'missing_by_sick') skD.add(dk);
                    else if (r.attendance === 'missing_without_reason') abD.add(dk);
                }
                [['fo', r.formattedScore], ['sor', r.sor], ['soch', r.soch]].forEach(([t, o]) => {
                    if (!o || o.mark == null || !o.subjectId) return;
                    const sid = String(o.subjectId);
                    if (!mp[sid]) mp[sid] = { id: sid, name: 'Предмет ' + sid, pt: 'quarter', st: 'mark', sL: [], cL: [], fo: [], sor: [], soch: [] };
                    const mD = o.date || dt, q = qOf(mD) || rQ;
                    const e = { t, q, m: +o.mark, mx: +(o.markMax || 10), raw: kzDate(mD) || String(mD || ''), d: fmtD(mD), cm: o.comment || '', sn: mp[sid].name, sid };
                    all.push(e); if (qS === 'all' || q === +qS) mp[sid][t].push(e);
                });
            });
            const list = Object.values(mp).map(s => {
                ['fo', 'sor', 'soch'].forEach(k => s[k].sort((a, b) => b.raw.localeCompare(a.raw)));
                const sm = a => [a.reduce((x, y) => x + y.m, 0), a.reduce((x, y) => x + y.mx, 0)];
                const [fG, fM] = sm(s.fo), [sG, sM] = sm(s.sor), [cG, cM] = sm(s.soch);
                const fP = fM ? fG / fM * 100 : null, sP = sM ? sG / sM * 100 : null, cP = cM ? cG / cM * 100 : null;
                let pct = null;
                if (s.st !== 'credit') pct = cP != null ? (fP ?? 0) * .25 + (sP ?? 0) * .25 + cP * .5 : (fP != null && sP != null ? (fP + sP) / 2 : (fP ?? sP));
                const mk = pct == null ? null : (pct >= 84.5 ? 5 : pct >= 64.5 ? 4 : pct >= 39.5 ? 3 : 2);
                const fSc = a => (a || []).filter(x => qS === 'all' || (x.q || qOf(x.d || x.date || '')) === +qS);
                const sS = fSc(s.sL), sC = fSc(s.cL);
                const planS = sS.length, planC = sC.length || (s.pt !== 'halfyear' && s.st !== 'credit' && qS !== 'all' ? 1 : 0);
                const rS = planS > 0 ? Math.max(0, planS - s.sor.length) : 0, rC = planC > 0 ? Math.max(0, planC - s.soch.length) : 0;
                const done = s.st !== 'credit' && (s.pt === 'halfyear' ? (planS > 0 && s.sor.length >= planS) : (s.soch.length >= Math.max(1, planC) && rS === 0));
                const to5 = (pct != null && pct < 84.5) ? +(84.5 - pct).toFixed(1) : 999;
                return { ...s, fG, fM, fP, sG, sM, sP, cG, cM, cP, pct, mk, planS, planC, rS, rC, done, to5, sS, sC };
            });
            all.sort((a, b) => b.raw.localeCompare(a.raw));
            return { list, att: { sk: skD.size, ab: abD.size }, all };
        }
        function getGrades(qS) {
            const cur = calcRaw(qS), n = +qS;
            if (n > 1) { const pm = Object.fromEntries(calcRaw(String(n - 1)).list.map(x => [x.id, x.pct])); cur.list.forEach(s => s.df = s.pct != null && pm[s.id] != null ? +(s.pct - pm[s.id]).toFixed(1) : null); }
            return cur;
        }
        const badgeS = s => {
            if (s.st === 'credit') return '';
            if (s.done) return '<span class="tg" style="color:var(--gr)">Всё сдано ✓</span>';
            if (s.planS > 0) return `<span class="tg" style="color:${s.rS || s.rC ? 'var(--or)' : 'var(--mu)'}">БЖБ ${s.sor.length}/${s.planS}${s.planC ? ` • ТЖБ ${s.soch.length}/${s.planC}` : ''}</span>`;
            return `<span class="tg" style="color:${s.rC ? 'var(--or)' : 'var(--mu)'}">БЖБ: ${s.sor.length}${s.planC ? ` • ТЖБ ${s.soch.length}/${s.planC}` : ''}</span>`;
        };

        const lsOf = d => Object.values(window.__bosS.tt?.[String(d)] || {}).sort((a, b) => t2m(a.st) - t2m(b.st));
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
        function getWidget() {
            const lv = getLive(), qL = sQ === 'all' ? 'ГОД' : sQ + ' ЧЕТВЕРТЬ', avg = CFG.wAvg ? lastSt.avg : '';
            let badge = `BILIMOS • ${qL}`, main = 'Расписание не загружено', sub = `Пятёрок: ${lastSt.c5} • Четвёрок: ${lastSt.c4} • GPA ${lastSt.gpa}`, time = '';
            if (lv.m === 'now') {
                badge = `ИДЁТ • ${lv.l.st}–${lv.l.en}`; main = `${lv.l.nm}${lv.l.rm ? ' (' + lv.l.rm + ')' : ''}`;
                sub = lv.rem.length ? 'Далее: ' + lv.rem.slice(0, 3).map(x => `${x.nm} (${x.st})`).join(' → ') : 'Последний урок на сегодня'; time = `ост. ${lv.lf}м`;
            } else if (lv.m === 'wait') {
                badge = lv.f ? 'СКОРО 1-Й УРОК' : 'ПЕРЕМЕНА'; main = `${lv.l.nm} (${lv.l.st})`;
                sub = (lv.l.rm ? `Каб. ${lv.l.rm} • ` : '') + (lv.rem.length ? 'Далее: ' + lv.rem.slice(0, 2).map(x => x.nm).join(', ') : 'Подготовься'); time = `через ${lv.lf}м`;
            } else if (lv.nls?.length) {
                badge = `ЗАВТРА (${DAYS[lv.nd].toUpperCase()}) • ${lv.nls.length} УР.`;
                main = `1. ${lv.nls[0].nm} (${lv.nls[0].st})`;
                sub = lv.nls.length > 1 ? lv.nls.slice(1, 5).map((x, i) => `${i + 2}. ${x.nm}`).join(' • ') : '@amirchekih';
            } else if (lastSt.c5 + lastSt.c4 > 0) {
                main = `Пятёрок: ${lastSt.c5} • Четвёрок: ${lastSt.c4}`; sub = `GPA ${lastSt.gpa} • Нажми чтобы добавить уроки`;
            }
            return { badge, main, sub, time, avg };
        }

        let lastW = '', lastN = '';
        function updLive(force) {
            const lv = getLive(), ws = getWidget();
            let tx = `BilimOS ${VER}`, dt = 'var(--ac)';
            if (foc.l > 0) { tx = `${foc.s || 'Фокус'} • ${String(Math.floor(foc.l / 60)).padStart(2, '0')}:${String(foc.l % 60).padStart(2, '0')}`; dt = 'var(--or)'; }
            else if (lv.m === 'now') { tx = `${lv.l.nm.slice(0, 14)} • ${lv.lf}м`; dt = 'var(--gr)'; }
            else if (lv.m === 'wait') { tx = `${lv.f ? 'Урок' : 'Перемена'} • ${lv.lf}м`; }
            if (iMsg) { tx = iMsg; dt = 'var(--gr)'; }
            if ($('it').textContent !== tx) $('it').textContent = tx;
            isl.firstElementChild.style.background = dt;
            if ($('hlf') && (lv.m === 'now' || lv.m === 'wait')) $('hlf').textContent = lv.m === 'now' ? `${lv.lf} мин` : `через ${lv.lf} мин`;
            if ($('hpb') && lv.m === 'now') $('hpb').style.width = lv.pc + '%';

            const wk = [ws.badge, ws.main, ws.sub, ws.time, ws.avg, CFG.wStyle, CFG.ac].join('|');
            if (force || wk !== lastW) { lastW = wk; window.BilimNative?.updateWidget?.(ws.badge, ws.main, ws.sub, ws.time, ws.avg, CFG.wStyle, CFG.ac); }
            const nk = (CFG.ntf && (lv.m === 'now' || lv.m === 'wait')) ? `${ws.main}|${ws.time}|${ws.sub}` : 'off';
            if (force || nk !== lastN) { lastN = nk; nk !== 'off' ? window.BilimNative?.setNotif?.(`${ws.main} (${ws.time})`, ws.sub) : window.BilimNative?.clearNotif?.(); }
        }
        isl.onclick = () => { fx('tap', 'tick'); if (foc.l > 0) { clearInterval(foc.i); foc.l = 0; toast('Фокус остановлен'); } else goTab('sched'); };
        const startFoc = (s, m = 25) => { fx('ok', 'ok'); clearInterval(foc.i); foc = { l: m * 60, s, i: null }; toast(`Фокус ${m}м: ${s}`); foc.i = setInterval(() => { foc.l--; updLive(false); if (foc.l <= 0) { clearInterval(foc.i); fx('coin', 'ok'); cf(); toast('Фокус готов! +10 🪙'); const p = getPet(); p.c += 10; svPet(p); } }, 1000); };

        const gCol = (m, mx = 10) => { const r = mx ? m / mx : 0; return r >= .85 ? 'var(--gr)' : r >= .65 ? 'var(--ac)' : r >= .4 ? 'var(--or)' : 'var(--rd)'; };
        const ring = (pc, lb, cl, sz = 46) => { const r = sz / 2 - 4, c = 2 * Math.PI * r, o = c - Math.max(0, Math.min(100, pc || 0)) / 100 * c; return `<svg width="${sz}" height="${sz}" viewBox="0 0 ${sz} ${sz}" style="flex-shrink:0"><circle cx="${sz / 2}" cy="${sz / 2}" r="${r}" fill="none" stroke="var(--s2)" stroke-width="4.5"/><circle cx="${sz / 2}" cy="${sz / 2}" r="${r}" fill="none" stroke="${cl}" stroke-width="4.5" stroke-dasharray="${c}" stroke-dashoffset="${o}" stroke-linecap="round" transform="rotate(-90 ${sz / 2} ${sz / 2})"/><text x="${sz / 2}" y="${sz / 2 + 5}" text-anchor="middle" fill="var(--tx)" font-size="${sz > 55 ? 18 : 13}" font-weight="900">${esc(lb)}</text></svg>`; };
        const holInfo = () => {
            const k = kz(), y = k.getUTCFullYear(), m = k.getUTCMonth() + 1, ay = m >= 9 ? y : y - 1, now = Date.UTC(y, m - 1, k.getUTCDate());
            const q = [{ s: Date.UTC(ay, 8, 2), e: Date.UTC(ay, 9, 25), l: 'осенних' }, { s: Date.UTC(ay, 10, 2), e: Date.UTC(ay, 11, 28), l: 'зимних' }, { s: Date.UTC(ay + 1, 0, 8), e: Date.UTC(ay + 1, 2, 20), l: 'весенних' }, { s: Date.UTC(ay + 1, 3, 1), e: Date.UTC(ay + 1, 4, 25), l: 'летних' }].find(x => now <= x.e) || { s: now, e: now, l: 'летних' };
            let d = 0; for (let t = now; t <= q.e; t += 864e5) { const w = new Date(t).getUTCDay(); if (w >= 1 && w <= 5) d++; }
            return { d, l: q.l, pc: Math.max(0, Math.min(100, Math.round((now - q.s) / Math.max(1, q.e - q.s) * 100))) };
        };

        // === 5. ПИТОМЕЦ ===
        const getPet = () => Object.assign({ n: 'Пиксель', xp: 0, lv: 1, h: 80, c: 25, cb: 0, g: 'auto', bs: 0, lt: Date.now(), tr: { k: 1, b: 0, s: 0 }, cl: [], st: { d: 1, l: tKey() } }, LS('bos_pet9', LS('bos_pet8', {})));
        const svPet = p => SS('bos_pet9', p);
        function dog(m, lv, g, sz = 78) {
            const wn = [12, 1, 2].includes(kz().getUTCMonth() + 1);
            const ey = (m === 'h' || m === 'e') ? '<rect x="5" y="4" width="2" height="1" fill="#000"/><rect x="10" y="4" width="2" height="1" fill="#000"/>' : '<rect x="5" y="4" width="1" height="2" fill="#000"/><rect x="10" y="4" width="1" height="2" fill="#000"/>';
            const vs = (g === 'v' || (lv >= 3 && g === 'auto')) ? '<rect x="4" y="4" width="8" height="2" fill="var(--ac)" opacity=".92"/>' : '';
            const cr = (g === 'c' || (lv >= 6 && g === 'auto')) ? '<rect x="5" y="0" width="1" height="2" fill="var(--or)"/><rect x="7" y="0" width="2" height="2" fill="var(--or)"/><rect x="10" y="0" width="1" height="2" fill="var(--or)"/>' : '';
            const sc = wn ? '<rect x="3" y="8" width="10" height="2" fill="#EF4444"/><rect x="11" y="9" width="2" height="3" fill="#EF4444"/>' : '<rect x="4" y="8" width="8" height="1" fill="var(--ac)"/>';
            return `<svg class="dg ${m}" width="${sz}" height="${Math.round(sz * .88)}" viewBox="0 0 16 14" shape-rendering="crispEdges">${cr}<rect x="1" y="6" width="1" height="2" fill="#fff"/><rect x="2" y="7" width="1" height="2" fill="#fff"/><rect x="3" y="1" width="2" height="3" fill="#fff"/><rect x="11" y="1" width="2" height="3" fill="#fff"/><rect x="4" y="2" width="8" height="6" fill="#fff"/><rect x="3" y="3" width="10" height="4" fill="#fff"/>${ey}${vs}<rect x="7" y="6" width="2" height="1" fill="#000"/>${sc}<rect x="3" y="9" width="9" height="3" fill="#fff"/><rect x="3" y="12" width="2" height="2" fill="#fff"/><rect x="6" y="12" width="2" height="2" fill="#fff"/><rect x="10" y="12" width="2" height="2" fill="#fff"/></svg>`;
        }
        function syncPet() {
            const p = getPet(), nw = Date.now(), tk = tKey();
            if ((nw - p.lt) >= 18e5) { p.h = Math.max(15, Math.round(p.h - ((nw - p.lt) / 36e5) * 2)); p.lt = nw; }
            let gn = 0;
            Object.values(window.__bosS.mk || {}).forEach(r => {
                [['fo', r.formattedScore], ['sor', r.sor], ['soch', r.soch]].forEach(([k, o]) => {
                    if (!o || o.mark == null) return;
                    const m = +o.mark, mx = +(o.markMax || 10), id = o.markUuid || (k + (o.date || r.__dt || '') + o.subjectId + m);
                    if (p.cl.includes(id)) return; p.cl.push(id);
                    if (k === 'fo' && m >= 10) { p.cb++; const x = p.cb >= 3 ? 2 : 1; p.tr.k += x; p.c += 5 * x; gn += x; }
                    else if (k === 'fo') p.cb = 0;
                    else if (k === 'sor' && mx && m / mx >= .8) { p.tr.b++; p.c += 15; gn++; }
                    else if (k === 'soch' && mx && m / mx >= .8) { p.tr.s++; p.c += 30; gn++; }
                });
            });
            if (p.st.l !== tk) { p.st.d++; p.st.l = tk; }
            svPet(p); if (gn) { fx('coin', 'ok'); toast(`Питомцу +${gn} угощ.`); }
            return p;
        }

        // === 6. ШТОРКИ: ЧТО НОВОГО, ПРЕДМЕТ, УРОК, НАСТРОЙКИ ===
        function showLog(man) {
            if (!man && LS('bos_seen', '') === VER) return;
            SS('bos_seen', VER); if (man) hap('tap');
            opSh(`<div style="text-align:center;margin-bottom:12px"><span class="tg" style="background:var(--as);color:var(--ac);font-weight:800">OVERHAUL ${VER}</span><div style="font-size:21px;font-weight:900;margin-top:6px">Полная переработка BilimOS</div></div>
                <div class="cd" style="font-size:12.5px;line-height:1.5">
                    <div style="margin-bottom:7px"><b style="color:var(--ac)">• Shadow DOM + 120 FPS:</b> док больше никогда не съезжает направо, лаги при скролле вырезаны.</div>
                    <div style="margin-bottom:7px"><b style="color:var(--gr)">• Честные БЖБ/ТЖБ:</b> показывает точный счётчик (например, БЖБ 1/2 • ТЖБ 0/1) вместо «Всё сдано».</div>
                    <div style="margin-bottom:7px"><b style="color:var(--or)">• Реальные QoL-фишки:</b> сортировка «Близко к 5», переключатель Сегодня/Завтра на главной, пересчёт звонков и правка уроков.</div>
                    <div><b>• Виджет:</b> мгновенная смена стиля, превью и кнопка прав для HyperOS.</div>
                </div><button class="bt" id="clok">Погнали</button>`);
            $('clok').onclick = clSh;
        }

        function openSubj(s) {
            hap('tap');
            let fo = s.fo.map(x => ({ ...x })), sr = s.sG, sM = s.sM || s.sS.reduce((a, b) => a + (b.max || 0), 0) || 15, hS = s.sM > 0;
            let sc = s.cG, cM = s.cM || s.sC[0]?.max || (s.pt === 'halfyear' ? 0 : 25), hC = s.cM > 0, sim = false;
            const hi = [...s.fo, ...s.sor, ...s.soch].sort((a, b) => a.raw.localeCompare(b.raw));
            let pts = [], f1 = 0, f2 = 0, s1 = 0, s2 = 0, c1 = 0, c2 = 0;
            hi.forEach(x => { if (x.t === 'fo') { f1 += x.m; f2 += x.mx; } else if (x.t === 'sor') { s1 += x.m; s2 += x.mx; } else { c1 += x.m; c2 += x.mx; } const fp = f2 ? f1 / f2 * 100 : null, sp = s2 ? s1 / s2 * 100 : null, cp = c2 ? c1 / c2 * 100 : null; pts.push(cp != null ? (fp ?? 0) * .25 + (sp ?? 0) * .25 + cp * .5 : (fp != null && sp != null ? (fp + sp) / 2 : (fp ?? sp ?? 0))); });
            const spk = pts.length > 1 ? `<svg width="100%" height="50" viewBox="0 0 260 50"><polyline fill="none" stroke="var(--ac)" stroke-width="2.5" stroke-linecap="round" points="${pts.map((v, i) => `${(i / (pts.length - 1) * 260).toFixed(1)},${(46 - (v - Math.max(0, Math.min(...pts) - 8)) / Math.max(1, Math.min(100, Math.max(...pts) + 5) - Math.max(0, Math.min(...pts) - 8)) * 38).toFixed(1)}`).join(' ')}"/></svg>` : '';

            function drw() {
                const fG = fo.reduce((a, b) => a + b.m, 0), fM = fo.reduce((a, b) => a + b.mx, 0), fP = fM ? fG / fM * 100 : 0, sP = hS && sM ? sr / sM * 100 : 0, cP = hC && cM ? sc / cM * 100 : 0;
                const tt = (hC && cM) ? fP * .25 + sP * .25 + cP * .5 : (hS ? (fP + sP) / 2 : fP), gr = tt >= 84.5 ? 5 : tt >= 64.5 ? 4 : tt >= 39.5 ? 3 : 2, cl = gr === 5 ? 'var(--gr)' : gr === 4 ? 'var(--ac)' : gr === 3 ? 'var(--or)' : 'var(--rd)';
                const nd = tg => {
                    if (tt >= tg) return 'Уже есть';
                    if (s.pt !== 'halfyear' && cM > 0) { const n = Math.ceil(((tg - (fP * .25 + sP * .25)) / 50) * cM); if (n <= cM) return `${Math.max(1, n)}/${cM} на ТЖБ`; }
                    for (let t = 1; t <= 12; t++) { const nf = (fG + t * 10) / (fM + t * 10) * 100, nt = (hC && cM) ? nf * .25 + sP * .25 + cP * .5 : (hS ? (nf + sP) / 2 : nf); if (nt >= tg) return `${t} шт. «10» ФО`; }
                    return 'Нужен БЖБ/ТЖБ';
                };
                opSh(`<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px"><div><div style="font-size:20px;font-weight:900">${esc(s.name)}</div><div style="font-size:12px;color:var(--mu)">БЖБ: ${s.sor.length}${s.planS ? '/' + s.planS : ''} • ТЖБ: ${s.soch.length}${s.planC ? '/' + s.planC : ''}</div></div><button class="cb" id="sx">${IC.x}</button></div>
                    <div class="cd" style="display:flex;justify-content:space-between;align-items:center"><div><div style="font-size:32px;font-weight:900;color:${cl}">${tt.toFixed(1)}%</div><div style="font-size:11px;color:var(--mu)">ФО ${fP.toFixed(0)}% • БЖБ ${sP.toFixed(0)}%${hC ? ` • ТЖБ ${cP.toFixed(0)}%` : ''}</div></div>${ring(tt, gr, cl, 60)}</div>
                    ${spk ? `<div class="cd" style="padding:10px 14px">${spk}</div>` : ''}
                    <div class="cd" style="background:var(--s2);padding:10px 14px;font-size:12px"><div style="display:flex;justify-content:space-between;padding:3px 0"><span>На <b>5</b></span><b style="color:var(--gr)">${nd(84.5)}</b></div><div style="display:flex;justify-content:space-between;padding:3px 0;border-top:1px solid var(--bd)"><span>На <b>4</b></span><b style="color:var(--ac)">${nd(64.5)}</b></div></div>
                    <button class="b2" id="tsm" style="width:100%;margin-bottom:10px;color:var(--ac)">${sim ? 'Скрыть симулятор' : 'Симулятор «Что если?»'}</button>
                    ${sim ? `<div class="cd"><div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:6px"><b>ФО (тап убрать)</b><span id="srst" style="color:var(--ac);cursor:pointer">Сброс</span></div><div style="margin-bottom:8px">${fo.map((x, i) => `<span data-rm="${i}" class="ch" style="cursor:pointer">${x.m}</span>`).join('') || '<span style="font-size:11px;color:var(--mu)">Нет ФО</span>'}</div><div style="display:grid;grid-template-columns:repeat(5,1fr);gap:5px;margin-bottom:9px">${[10, 9, 8, 7, 6].map(n => `<button class="b2" data-ad="${n}">+${n}</button>`).join('')}</div><div style="display:flex;justify-content:space-between;font-size:12px"><span>БЖБ</span><b>${hS ? sr + '/' + sM : '—'}</b></div><input type="range" id="rsr" min="0" max="${sM}" value="${hS ? sr : 0}" style="width:100%;accent-color:var(--ac);margin-bottom:7px">${cM ? `<div style="display:flex;justify-content:space-between;font-size:12px"><span>ТЖБ</span><b>${hC ? sc + '/' + cM : '—'}</b></div><input type="range" id="rsc" min="0" max="${cM}" value="${hC ? sc : 0}" style="width:100%;accent-color:var(--gr)">` : ''}</div>` : ''}
                    <div class="cd" style="padding:6px 14px">${[...hi].reverse().map(x => `<div style="display:flex;justify-content:space-between;padding:7px 0;border-bottom:1px solid var(--bd)"><div><b style="font-size:12px;color:${gCol(x.m, x.mx)}">${x.t === 'fo' ? 'ФО' : x.t === 'sor' ? 'БЖБ' : 'ТЖБ'}</b><div style="font-size:11px;color:var(--mu)">${x.d}${x.cm ? ' • ' + esc(x.cm) : ''}</div></div><b>${x.m}/${x.mx}</b></div>`).join('') || '<div style="font-size:12px;color:var(--mu);padding:6px 0">Пока нет оценок</div>'}</div>`);
                $('sx').onclick = clSh; $('tsm').onclick = () => { fx('tap', 'tick'); sim = !sim; drw(); };
                if (sim) {
                    $('srst').onclick = () => { fx('tap'); fo = s.fo.map(x => ({ ...x })); sr = s.sG; hS = s.sM > 0; sc = s.cG; hC = s.cM > 0; drw(); };
                    $('sh').querySelectorAll('[data-ad]').forEach(b => b.onclick = () => { fx('tap', 'tick'); fo.push({ m: +b.dataset.ad, mx: 10 }); drw(); });
                    $('sh').querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { fx('off', 'tick'); fo.splice(+b.dataset.rm, 1); drw(); });
                    $('rsr').oninput = e => { hS = true; sr = +e.target.value; drw(); };
                    if ($('rsc')) $('rsc').oninput = e => { hC = true; sc = +e.target.value; drw(); };
                }
            }
            drw();
        }

        function openLessonForm(list, ex) {
            hap('tap');
            const ts = SHIFTS[CFG.shift] || SHIFTS.s1_830, dL = lsOf(sD);
            const dSt = ex ? ex.st : (ts[dL.length] || ts[0]), dEn = ex ? ex.en : addM(dSt, CFG.dur || 45);
            opSh(`<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px"><b style="font-size:18px">${ex ? 'Редактировать' : 'Новый урок'} (${DAYS[+sD]})</b><button class="cb" id="ax">${IC.x}</button></div>
                ${list.length ? `<select class="ip" id="asl" style="margin-bottom:8px"><option value="">— Выбрать предмет —</option>${list.map(x => `<option value="${esc(x.name)}">${esc(x.name)}</option>`).join('')}</select>` : ''}
                <input class="ip" id="anm" value="${esc(ex?.nm || '')}" placeholder="Название предмета" style="margin-bottom:8px">
                <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:7px;margin-bottom:12px"><input class="ip" id="ast" value="${esc(dSt)}" placeholder="08:30"><input class="ip" id="aen" value="${esc(dEn)}" placeholder="09:15"><input class="ip" id="arm" value="${esc(ex?.rm || '')}" placeholder="Каб."></div>
                <button class="bt" id="aok">Сохранить</button>`);
            $('ax').onclick = clSh;
            if ($('asl')) $('asl').onchange = e => { if (e.target.value) $('anm').value = e.target.value; };
            $('ast').onchange = () => { const p = parseHM($('ast').value); if (p) $('aen').value = addM(p, CFG.dur || 45); };
            $('aok').onclick = () => {
                const nm = $('anm').value.trim(), st = parseHM($('ast').value) || dSt, en = parseHM($('aen').value) || addM(st, CFG.dur || 45), rm = $('arm').value.trim();
                if (!nm) return;
                window.__bosS.tt[sD] = window.__bosS.tt[sD] || {};
                if (ex && ex.st !== st) delete window.__bosS.tt[sD][ex.st];
                window.__bosS.tt[sD][st] = { st, en, id: nm, nm, rm, man: true };
                SS('bos_v11', window.__bosS); fx('ok', 'ok'); clSh(); render(); updLive(true);
            };
        }

        function openSet() {
            hap('tap');
            const ws = getWidget(), hasW = !!window.BilimNative?.hasWidget?.();
            const wT = {
                oled: { n: 'OLED', bg: '#090A0F', bd: 'rgba(255,255,255,.14)', tx: '#F5F5F7', mu: '#8E8E93', ac: CFG.ac },
                midnight: { n: 'Ночной', bg: '#0B152C', bd: 'rgba(96,165,250,.25)', tx: '#F5F5F7', mu: '#8FA5C9', ac: CFG.ac },
                nothing: { n: 'Nothing', bg: '#000', bd: '#D71921', tx: '#FFF', mu: '#8A8A8A', ac: '#D71921' },
                light: { n: 'Светлый', bg: '#F6F8FC', bd: 'rgba(15,23,42,.12)', tx: '#0F172A', mu: '#64748B', ac: CFG.ac }
            };
            const wp = wT[CFG.wStyle] || wT.oled;
            const sw = (id, t, sb, on) => `<div id="${id}" style="display:flex;justify-content:space-between;align-items:center;padding:11px 0;border-bottom:1px solid var(--bd);cursor:pointer"><div><div style="font-size:13px;font-weight:700">${t}</div><div style="font-size:11px;color:var(--mu)">${sb}</div></div><div class="sw ${on ? 'on' : ''}"></div></div>`;

            opSh(`<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px"><div><div style="font-size:20px;font-weight:900">Настройки</div><div style="font-size:11px;color:var(--mu)">BilimOS ${VER}</div></div><button class="cb" id="sx">${IC.x}</button></div>
                <div style="display:grid;grid-template-columns:1fr auto;gap:8px;margin-bottom:10px">
                    <div class="cd tp" id="stg" style="margin:0;background:var(--as);border-color:var(--ac);display:flex;align-items:center;gap:10px;padding:11px 13px"><span style="width:32px;height:32px;border-radius:11px;background:var(--ac);color:#fff;display:flex;align-items:center;justify-content:center;flex-shrink:0">${IC.tg}</span><div><div style="font-size:13px;font-weight:800">@amirchekih</div><div style="font-size:10px;color:var(--mu)">Канал и обновы</div></div></div>
                    <button class="b2" id="schg" style="padding:0 12px;color:var(--ac)">Что нового</button>
                </div>

                <div class="sl"><span>Виджет рабочего стола</span><span style="color:${hasW ? 'var(--gr)' : 'var(--or)'}">${hasW ? 'Активен ✓' : 'Не добавлен'}</span></div>
                <div class="wp" style="background:${wp.bg};border-color:${wp.bd}">
                    <div style="display:flex;justify-content:space-between;font-size:10px;font-weight:800"><span style="color:${wp.ac}">${esc(ws.badge)}</span><span style="color:#10B981">${esc(ws.avg)}</span></div>
                    <div style="font-size:16px;font-weight:900;color:${wp.tx};margin:4px 0">${esc(ws.main)}</div>
                    <div style="display:flex;justify-content:space-between;font-size:11px"><span style="color:${wp.mu};overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding-right:8px">${esc(ws.sub)}</span><b style="color:${wp.ac}">${esc(ws.time)}</b></div>
                </div>
                <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-bottom:8px">${Object.entries(wT).map(([k, v]) => `<button class="b2" data-ws="${k}" style="padding:8px 4px;border-color:${CFG.wStyle === k ? 'var(--ac)' : 'var(--bd)'};color:${CFG.wStyle === k ? 'var(--ac)' : 'var(--tx)'}">${v.n}</button>`).join('')}</div>
                <div class="cd" style="padding:2px 14px">${sw('sw-av', 'Средний балл на виджете', 'Показывать % в правом углу', CFG.wAvg)}</div>
                <div style="display:grid;grid-template-columns:1fr auto;gap:7px;margin-bottom:12px"><button class="bt" id="spin">${hasW ? 'Обновить виджет' : 'Добавить виджет'}</button><button class="b2" id="sperm" style="color:var(--or)">Права HyperOS</button></div>

                <div class="sl"><span>Темы и свой фон</span></div>
                <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:7px;margin-bottom:8px">${Object.entries(BGS).map(([k, v]) => `<div data-bg="${k}" style="background:${v.c};border:2px solid ${!CFG.img && CFG.bg === k ? 'var(--ac)' : v.bd};border-radius:14px;padding:10px 6px;text-align:center;cursor:pointer;font-size:11px;font-weight:800;color:${v.tx}">${v.n}</div>`).join('')}<label style="background:var(--s2);border:2px dashed ${CFG.img ? 'var(--ac)' : 'var(--bd)'};border-radius:14px;padding:10px 6px;text-align:center;cursor:pointer;font-size:11px;font-weight:800;color:var(--ac)">${CFG.img ? 'Сменить' : '+ Фото'}<input type="file" id="bgf" accept="image/*" style="display:none"></label></div>
                ${CFG.img ? `<button class="b2" id="bgx" style="width:100%;margin-bottom:8px;color:var(--rd)">Убрать своё фото</button>` : ''}
                <div class="cd" style="display:flex;justify-content:space-between;padding:11px 14px">${ACS.map(c => `<span data-ac="${c}" style="width:27px;height:27px;border-radius:50%;background:${c};cursor:pointer;border:3px solid ${CFG.ac === c ? 'var(--tx)' : 'transparent'}"></span>`).join('')}</div>

                <div class="cd" style="padding:2px 14px">${sw('ssn', 'Звуки нажатий', 'Web Audio отклик', CFG.snd)}${sw('shp', 'Вибрация', 'Системный вибромотор', CFG.hap)}${sw('snt', 'Таймер в шторке', 'Обратный отсчёт урока', CFG.ntf)}${sw('swk', 'Не гасить экран', 'На уроках', CFG.wk)}</div>
                <div class="cd"><div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px"><button class="b2" id="bke">Код бэкапа</button><button class="b2" id="bki">Восстановить</button></div><textarea class="ip" id="bkt" rows="2" placeholder="Код бэкапа (питомец + ДЗ + расписание)..."></textarea></div>
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px"><button class="b2" id="swb">Открыть сайт</button><button class="b2" id="scl" style="color:var(--rd)">Сбросить кэш</button></div>
                <div style="font-size:10px;color:var(--mu);opacity:.7;word-break:break-all">Лог API: ${esc((window.__bosLog || []).join(' | ') || 'пока нет запросов')}</div>`);

            $('sx').onclick = clSh; $('stg').onclick = openTg; $('schg').onclick = () => showLog(true);
            $('spin').onclick = () => { fx('ok', 'ok'); updLive(true); if (hasW) toast('Виджет обновлён!'); else window.BilimNative?.pinWidget ? window.BilimNative.pinWidget() : toast('Зажми рабочий стол → Виджеты'); };
            $('sperm').onclick = () => { fx('tap', 'tap'); toast('Другие разрешения → Ярлыки на рабочем столе'); window.BilimNative?.openAppSettings?.(); };
            $('sh').querySelectorAll('[data-ws]').forEach(b => b.onclick = () => { CFG.wStyle = b.dataset.ws; svCfg(); fx('tap', 'tap'); updLive(true); openSet(); });
            $('sh').querySelectorAll('[data-bg]').forEach(e => e.onclick = () => { CFG.bg = e.dataset.bg; CFG.img = ''; svCfg(); applyStyle(); fx('ok', 'tap'); openSet(); });
            $('sh').querySelectorAll('[data-ac]').forEach(e => e.onclick = () => { CFG.ac = e.dataset.ac; svCfg(); applyStyle(); fx('tap', 'tap'); updLive(true); openSet(); render(); });
            if ($('bgx')) $('bgx').onclick = () => { CFG.img = ''; svCfg(); applyStyle(); fx('off', 'tap'); openSet(); };
            $('bgf').onchange = e => {
                const f = e.target.files?.[0]; if (!f) return;
                const r = new FileReader();
                r.onload = ev => { const im = new Image(); im.onload = () => { const c = document.createElement('canvas'), sc = Math.min(1, 720 / im.width); c.width = im.width * sc; c.height = im.height * sc; c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); CFG.img = c.toDataURL('image/jpeg', .72); svCfg(); applyStyle(); fx('ok', 'ok'); toast('Фон обновлён!'); openSet(); }; im.src = ev.target.result; };
                r.readAsDataURL(f);
            };
            const bS = (id, fn, g) => { $(id).onclick = () => { fn(); svCfg(); applyStyle(); fx(g() ? 'on' : 'off', 'tap'); updLive(true); openSet(); }; };
            bS('sw-av', () => CFG.wAvg = !CFG.wAvg, () => CFG.wAvg); bS('ssn', () => CFG.snd = !CFG.snd, () => CFG.snd);
            bS('shp', () => CFG.hap = !CFG.hap, () => CFG.hap); bS('snt', () => CFG.ntf = !CFG.ntf, () => CFG.ntf); bS('swk', () => CFG.wk = !CFG.wk, () => CFG.wk);
            $('bke').onclick = () => { const c = btoa(unescape(encodeURIComponent(JSON.stringify({ p: getPet(), h: LS('bos_hw9', []), tt: window.__bosS.tt || {} })))); $('bkt').value = c; $('bkt').select(); try { navigator.clipboard.writeText(c); } catch {} fx('ok', 'ok'); toast('Код скопирован'); };
            $('bki').onclick = () => { try { const d = JSON.parse(decodeURIComponent(escape(atob($('bkt').value.trim())))); if (d.p) svPet(d.p); if (d.h) SS('bos_hw9', d.h); if (d.tt) { window.__bosS.tt = d.tt; SS('bos_v11', window.__bosS); } fx('coin', 'ok'); cf(); clSh(); render(); toast('Восстановлено!'); } catch { fx('err', 'heavy'); toast('Неверный код'); } };
            $('swb').onclick = () => openWeb(null, 'w');
            $('scl').onclick = () => { fx('err', 'heavy'); ['bos_v11', 'bos_v10', 'bos_v9', 'bos_v8'].forEach(k => localStorage.removeItem(k)); window.__bosS = { sub: {}, mk: {}, meta: {}, tt: {}, dir: {}, urls: [] }; clSh(); render(); toast('Кэш очищен'); };
        }
        $('bc').onclick = openSet;

        // === 7. ОТРИСОВКА СПИСКА ОЦЕНОК (отдельно для плавного поиска без сброса фокуса) ===
        function drawGradesList(data) {
            const { list, all } = data, ql = gQ.trim().toLowerCase(), box = $('glist');
            if (!box) return;
            if (gM === 'sub') {
                let arr = ql ? list.filter(s => s.name.toLowerCase().includes(ql)) : [...list];
                if (gSort === 'close') arr.sort((a, b) => a.to5 - b.to5 || (b.pct ?? -1) - (a.pct ?? -1));
                else if (gSort === 'low') arr.sort((a, b) => (a.pct ?? 999) - (b.pct ?? 999));
                else if (gSort === 'high') arr.sort((a, b) => (b.pct ?? -1) - (a.pct ?? -1));
                else arr.sort((a, b) => a.name.localeCompare(b.name));

                box.innerHTML = arr.map(s => {
                    const cr = s.st === 'credit', cl = cr ? 'var(--gr)' : (s.mk === 5 ? 'var(--gr)' : s.mk === 4 ? 'var(--ac)' : s.mk ? 'var(--or)' : 'var(--mu)');
                    const ch = [...s.fo.slice(0, 8).map(x => `<span class="ch" style="color:${gCol(x.m, x.mx)}">${x.m}</span>`), ...s.sor.map(x => `<span class="ch" style="border:1px solid var(--ac);color:var(--ac)">БЖБ ${x.m}/${x.mx}</span>`), ...s.soch.map(x => `<span class="ch" style="border:1px solid var(--gr);color:var(--gr)">ТЖБ ${x.m}/${x.mx}</span>`)].join('');
                    const df = s.df != null ? `<span class="tg" style="color:${s.df >= 0 ? 'var(--gr)' : 'var(--rd)'}">${s.df >= 0 ? '▲+' : '▼'}${s.df}%</span>` : '';
                    const hint = (!cr && s.to5 <= 10) ? `<span class="tg" style="color:var(--gr)">до 5: +${s.to5}%</span>` : '';
                    return `<div class="cd tp" data-si="${s.id}" style="padding:13px 15px;border-left:4px solid ${sCol(s.name)}"><div style="display:flex;justify-content:space-between;align-items:center;gap:10px"><div style="flex:1;min-width:0"><div style="font-size:15px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(s.name)}</div><div style="margin-top:3px"><span class="tg" style="color:${cl}">${cr ? 'Зачёт' : (s.pct != null ? s.pct.toFixed(1) + '%' : 'Нет баллов')}</span>${df}${badgeS(s)}${hint}</div></div>${ring(cr ? 100 : s.pct, cr ? 'ЗЧ' : (s.mk || '—'), cl, 46)}</div>${ch ? `<div style="margin-top:7px;padding-top:6px;border-top:1px solid var(--bd)">${ch}</div>` : ''}</div>`;
                }).join('') || '<div class="cd" style="font-size:12px;color:var(--mu)">Ничего не найдено</div>';
                box.querySelectorAll('[data-si]').forEach(e => e.onclick = () => { const f = list.find(x => x.id === e.dataset.si); if (f) openSubj(f); });
            } else {
                const items = all.filter(m => (sQ === 'all' || m.q === +sQ) && (!ql || m.sn.toLowerCase().includes(ql)) && (fF === 'all' || (fF === '10' && m.t === 'fo' && m.m >= 10) || (fF === 'sum' && m.t !== 'fo') || (fF === 'wk' && new Date(m.raw).getTime() >= Date.now() - 6048e5))).slice(0, 70);
                box.innerHTML = items.map(r => `<div class="cd" style="padding:11px 14px;display:flex;justify-content:space-between;align-items:center;border-left:3px solid ${sCol(r.sn)}"><div style="min-width:0;padding-right:8px"><div style="font-size:13px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(r.sn)}</div><div style="font-size:11px;color:var(--mu)">${r.t === 'fo' ? 'ФО' : r.t === 'sor' ? 'БЖБ' : 'ТЖБ'} • ${r.d}${r.cm ? ' • ' + esc(r.cm) : ''}</div></div><b style="background:var(--s2);color:${gCol(r.m, r.mx)};padding:4px 9px;border-radius:9px;font-size:13px">${r.m}/${r.mx}</b></div>`).join('') || '<div class="cd" style="font-size:12px;color:var(--mu)">Оценок нет</div>';
            }
        }

        // === 8. РЕНДЕР 4 ВКЛАДОК ===
        function render() {
            root.querySelectorAll('#qb button').forEach(b => b.classList.toggle('on', b.dataset.q === sQ));
            const data = getGrades(sQ), pet = syncPet(), { list, att, all } = data, grd = list.filter(s => s.pct != null);
            const avg = grd.length ? (grd.reduce((a, b) => a + b.pct, 0) / grd.length).toFixed(1) + '%' : '—';
            const gpa = grd.length ? (grd.reduce((a, b) => a + (b.mk || 0), 0) / grd.length).toFixed(2) : '—';
            const c5 = grd.filter(s => s.mk === 5).length, c4 = grd.filter(s => s.mk === 4).length, c3 = grd.filter(s => s.mk <= 3).length;
            lastSt = { avg, c5, c4, gpa };

            if (tab === 'home') {
                const lv = getLive(), hol = holInfo(), qM = sQ === 'all' ? all : all.filter(m => m.q === +sQ), noM = !Object.keys(window.__bosS.mk || {}).length;
                const hwLeft = LS('bos_hw9', []).filter(x => !x.d).length;
                let scBody = '';
                if (hDay === 'tom') {
                    scBody = lv.nls.length ? `<div style="font-size:11px;font-weight:800;color:var(--ac);margin-bottom:5px">ЗАВТРА (${DAYS[lv.nd].toUpperCase()}) • ${lv.nls.length} УР.</div>` + lv.nls.slice(0, 6).map((x, i) => `<div style="display:flex;justify-content:space-between;font-size:12.5px;padding:2px 0"><span><b>${i + 1}.</b> ${esc(x.nm)}</span><span style="color:var(--mu)">${x.st}${x.rm ? ' • ' + esc(x.rm) : ''}</span></div>`).join('')
                        : `<div style="font-size:12px;color:var(--mu)">На ${DAYS[lv.nd]} уроков пока нет</div>`;
                } else if (lv.m === 'now') {
                    scBody = `<div style="display:flex;justify-content:space-between;font-size:11px;font-weight:800"><span style="color:var(--gr)">ИДЁТ • ${lv.l.st}–${lv.l.en}</span><span id="hlf">${lv.lf} мин</span></div><div style="font-size:18px;font-weight:900;margin-top:3px">${esc(lv.l.nm)}${lv.l.rm ? ` <span class="tg">каб. ${esc(lv.l.rm)}</span>` : ''}</div><div class="br"><i id="hpb" style="width:${lv.pc}%;background:var(--gr)"></i></div><div style="font-size:11px;color:var(--mu);margin-top:5px">${lv.rem.length ? 'Далее: ' + esc(lv.rem[0].nm) + ' (' + lv.rem[0].st + ')' : 'Последний урок на сегодня'}</div>`;
                } else if (lv.m === 'wait') {
                    scBody = `<div style="display:flex;justify-content:space-between;font-size:11px;font-weight:800"><span style="color:var(--ac)">${lv.f ? 'ДО 1-ГО УРОКА' : 'ПЕРЕМЕНА'}</span><span id="hlf">через ${lv.lf} мин</span></div><div style="font-size:18px;font-weight:900;margin-top:3px">${esc(lv.l.nm)}</div><div style="font-size:11px;color:var(--mu);margin-top:3px">В ${lv.l.st}${lv.l.rm ? ' • каб. ' + esc(lv.l.rm) : ''}</div>`;
                } else if (lv.tls.length) {
                    scBody = `<div style="font-size:12px;font-weight:800;color:var(--gr)">Уроки на сегодня завершены (${lv.tls.length})</div><div style="font-size:11px;color:var(--mu);margin-top:3px">Переключи на «Завтра» выше или открой вкладку Уроки</div>`;
                } else {
                    scBody = `<div style="display:flex;justify-content:space-between;align-items:center"><div><div style="font-size:13px;font-weight:800">Расписание пустое</div><div style="font-size:11px;color:var(--mu)">Нажми чтобы загрузить из дневника</div></div><span class="tg" style="color:var(--ac)">Загрузить →</span></div>`;
                }

                const bm = grd.map(s => { const x = s.pct < 64.5 ? { g: 4, d: 64.5 - s.pct } : s.pct < 84.5 ? { g: 5, d: 84.5 - s.pct } : null; return x && x.d <= 8 ? { s, ...x } : null; }).filter(Boolean).sort((a, b) => a.d - b.d)[0];

                $('p-home').innerHTML = `${noM ? `<div class="cd" style="background:var(--as);border-color:var(--ac)"><div style="font-size:14px;font-weight:900;margin-bottom:4px">Быстрая загрузка оценок</div><div style="font-size:12px;margin-bottom:9px">Пройди 5-сек проверку на сайте и нажми «Барлық бағаларды көрсету».</div><button class="bt" id="hgm">Загрузить оценки</button></div>` : ''}
                    <div class="hr"><div style="display:flex;justify-content:space-between;align-items:flex-start"><div><div style="font-size:11px;font-weight:800;color:var(--ac)">${sQ === 'all' ? 'ГОДОВОЙ РЕЙТИНГ' : sQ + '-Я ЧЕТВЕРТЬ'}</div><div style="font-size:38px;font-weight:900;letter-spacing:-.04em;line-height:1.05;margin:4px 0">${avg}</div><div style="font-size:12px;color:var(--mu);font-weight:600">GPA <b style="color:var(--tx)">${gpa}</b> • <b style="color:var(--gr)">${c5} пят.</b> • <b style="color:var(--ac)">${c4} чет.</b></div></div><button class="b2" id="hrp" style="padding:8px 11px;font-size:11px">Табель ↗</button></div>
                    <div class="db"><i style="width:${c5 / Math.max(1, grd.length) * 100}%;background:var(--gr)"></i><i style="width:${c4 / Math.max(1, grd.length) * 100}%;background:var(--ac)"></i><i style="width:${c3 / Math.max(1, grd.length) * 100}%;background:var(--or)"></i></div>
                    <div style="display:flex;justify-content:space-between;font-size:11px;color:var(--mu)"><span>До ${hol.l} каникул: <b style="color:var(--tx)">${hol.d} уч. дн.</b></span><span>${hol.pc}%</span></div></div>

                    <div class="sg" style="margin-bottom:7px"><button class="${hDay === 'today' ? 'on' : ''}" id="htod">Сегодня (${DAYS[lv.dw]})</button><button class="${hDay === 'tom' ? 'on' : ''}" id="htom">Завтра (${DAYS[lv.nd]})${hwLeft ? ` • ДЗ: ${hwLeft}` : ''}</button></div>
                    <div class="cd tp" id="hsc" style="${hDay === 'today' && lv.m === 'now' ? 'border-left:4px solid var(--gr)' : hDay === 'today' && lv.m === 'wait' ? 'border-left:4px solid var(--ac)' : ''}">${scBody}</div>

                    <div class="bn"><div class="cd"><div style="font-size:11px;color:var(--mu);font-weight:700">Посещаемость</div><div style="font-size:21px;font-weight:900;margin:5px 0 3px">${att.sk + att.ab === 0 ? 'Без проп.' : `Болел: ${att.sk} дн.`}</div><div style="font-size:11px;color:var(--mu)">Пропуски: ${att.ab} дн.</div></div>
                    ${stl ? `<div class="cd tp" id="hgr"><div style="font-size:11px;color:var(--mu);font-weight:700">Оценки</div><div style="font-size:16px;font-weight:800;margin:6px 0">Калькулятор</div><div style="font-size:11px;color:var(--ac)">Открыть →</div></div>` : `<div class="cd tp" id="hpt" style="display:flex;align-items:center;gap:10px"><div style="background:var(--s2);border-radius:12px;padding:4px;display:flex">${dog(pet.h >= 75 ? 'h' : '', pet.lv, pet.g, 36)}</div><div style="min-width:0"><div style="font-size:13px;font-weight:800;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(pet.n)}</div><div style="font-size:11px;color:var(--mu)">LVL ${pet.lv} • 🪙 ${pet.c}</div></div></div>`}</div>

                    ${bm ? `<div class="sl"><span>Лучший ход (близко к ${bm.g})</span></div><div class="cd tp" data-si="${bm.s.id}" style="padding:12px 14px;display:flex;justify-content:space-between;align-items:center;border-left:4px solid ${sCol(bm.s.name)}"><div><div style="font-size:14px;font-weight:800">${esc(bm.s.name)}</div><div style="font-size:11px;color:var(--mu)">До <b>${bm.g}</b> всего +${bm.d.toFixed(1)}%</div></div><b style="color:var(--gr)">${bm.s.pct.toFixed(1)}%</b></div>` : ''}
                    <div class="sl"><span>Последние оценки</span><span id="hin" style="color:var(--ac);cursor:pointer">Интрига: ${CFG.intr ? 'ВКЛ' : 'ВЫКЛ'}</span></div>
                    ${qM.slice(0, 5).map(r => `<div class="cd ${CFG.intr && r.t !== 'fo' ? 'tp' : ''}" style="padding:10px 14px;display:flex;justify-content:space-between;align-items:center"><div style="min-width:0;padding-right:8px"><div style="font-size:13px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(r.sn)}</div><div style="font-size:11px;color:var(--mu)">${r.t === 'fo' ? 'ФО' : r.t === 'sor' ? 'БЖБ' : 'ТЖБ'} • ${r.d}</div></div><b class="${CFG.intr && r.t !== 'fo' ? 'bl' : ''}" style="background:var(--s2);color:${gCol(r.m, r.mx)};padding:4px 9px;border-radius:9px;font-size:12px">${r.m}/${r.mx}</b></div>`).join('') || '<div class="cd" style="font-size:12px;color:var(--mu)">За эту четверть оценок нет</div>'}
                    <div class="vf" id="vtg">BilimOS ${VER} • @amirchekih</div>`;

                if ($('hgm')) $('hgm').onclick = () => openWeb(base() + '/summary-estimates?type=current', 'm');
                $('htod').onclick = () => { hDay = 'today'; fx('tap'); render(); };
                $('htom').onclick = () => { hDay = 'tom'; fx('tap'); render(); };
                $('hsc').onclick = () => { if (!lv.tls.length && !lv.nls.length) openWeb(base() + '/diary', 'l'); else goTab('sched'); };
                if ($('hpt')) $('hpt').onclick = () => goTab('pet');
                if ($('hgr')) $('hgr').onclick = () => goTab('grades');
                $('vtg').onclick = openTg;
                $('hin').onclick = () => { CFG.intr = !CFG.intr; svCfg(); fx(CFG.intr ? 'on' : 'off', 'tick'); render(); };
                $('hrp').onclick = () => { hap('tap'); opSh(`<div style="text-align:center;padding:8px 0"><div style="font-size:11px;font-weight:800;color:var(--ac)">BILIMOS ${VER} • ${sQ === 'all' ? 'ГОД' : sQ + ' ЧЕТВЕРТЬ'}</div><div style="font-size:48px;font-weight:900;margin:8px 0">${avg}</div><div style="font-size:13px;color:var(--mu);margin-bottom:14px">GPA ${gpa} • Пятёрок: ${c5} • Четвёрок: ${c4}</div><div style="display:inline-flex;align-items:center;gap:10px;background:var(--s2);padding:8px 14px;border-radius:16px;border:1px solid var(--bd)">${dog('h', pet.lv, pet.g, 34)}<div style="text-align:left"><div style="font-size:12px;font-weight:800">${esc(pet.n)} • LVL ${pet.lv}</div><div style="font-size:10px;color:var(--mu)">@amirchekih</div></div></div></div>`); };
                $('p-home').querySelectorAll('[data-si]').forEach(e => e.onclick = () => { const f = list.find(x => x.id === e.dataset.si); if (f) openSubj(f); });
                $('p-home').querySelectorAll('.bl').forEach(e => e.parentElement.onclick = () => { fx('ok', 'tap'); e.classList.add('rv'); });
            }

            if (tab === 'sched') {
                const dL = lsOf(sD), dir = window.__bosS.dir || {}, hw = LS('bos_hw9', []), has = [1, 2, 3, 4, 5, 6].some(d => lsOf(d).length);
                const shNames = { s1_800: '08:00', s1_830: '08:30', s2_1400: '14:00' };
                const bd = sM === 'wk' ? `<div class="wg">${[1, 2, 3, 4, 5, 6].map(d => { const l = lsOf(d); return `<div class="cd tp" data-wd="${d}" style="padding:11px"><div style="font-size:12px;font-weight:800;color:var(--ac);margin-bottom:5px">${DAYS[d]} (${l.length})</div>${l.slice(0, 7).map((x, i) => `<div style="font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${i + 1}. ${esc(x.nm)}</div>`).join('') || '<div style="font-size:11px;color:var(--mu)">Пусто</div>'}</div>`; }).join('')}</div>`
                    : `<div class="sg">${[1, 2, 3, 4, 5, 6].map(d => `<button class="${sD == d ? 'on' : ''}" data-d="${d}">${DAYS[d]}</button>`).join('')}</div>` +
                    (dL.map((l, i) => { const inf = dir[sD + '_' + l.st] || {}; return `<div class="cd tp" data-li="${i}" style="padding:12px 14px;display:flex;align-items:center;gap:12px;border-left:4px solid ${sCol(l.nm)}"><div style="width:44px;text-align:center;flex-shrink:0"><div style="font-size:13px;font-weight:800">${l.st}</div><div style="font-size:10px;color:var(--mu)">${l.en}</div></div><div style="flex:1;min-width:0"><div style="font-size:14px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${i + 1}. ${esc(l.nm)}</div><div style="font-size:11px;color:var(--mu)">${l.rm ? 'Каб. ' + esc(l.rm) : (CFG.dur + ' мин')}${inf.hw ? ' • Есть ДЗ' : ''}${inf.fs?.length ? ' • 📎 ' + inf.fs.length : ''}</div></div></div>`; }).join('') || `<div class="cd" style="text-align:center;padding:18px 14px"><div style="font-size:13px;font-weight:800;margin-bottom:4px">На ${DAYS[+sD]} уроков нет</div><div style="font-size:11px;color:var(--mu);margin-bottom:10px">Загрузи из дневника или добавь вручную кнопкой «+ Урок»</div><button class="bt" id="sca">Загрузить расписание</button></div>`);

                const doneHw = hw.filter(x => x.d).length;
                $('p-sched').innerHTML = `<div style="display:flex;gap:6px;margin-bottom:8px"><div class="sg" style="flex:1;margin:0"><button class="${sM === 'day' ? 'on' : ''}" id="smd">День</button><button class="${sM === 'wk' ? 'on' : ''}" id="smw">Неделя</button></div><button class="b2" id="sad" style="color:var(--ac)">+ Урок</button>${has ? `<button class="b2" id="sre">↻</button>` : ''}</div>
                    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:9px;padding:0 2px;font-size:11px;color:var(--mu)">
                        <span>Смена: <b id="ssh" style="color:var(--ac);cursor:pointer">${shNames[CFG.shift]} ▾</b> • <b id="sdur" style="color:var(--ac);cursor:pointer">${CFG.dur}м ▾</b>${dL.length ? ` • <b id="srec" style="color:var(--gr);cursor:pointer">Пересчёт</b>` : ''}</span>
                        ${has ? `<span id="sclr" style="color:var(--rd);cursor:pointer;font-weight:700">Сброс</span>` : ''}
                    </div>${bd}
                    <div class="sl"><span>Мои ДЗ (${hw.length - doneHw})</span>${doneHw ? `<span id="hwc" style="color:var(--ac);cursor:pointer">Очистить готовые</span>` : ''}</div>
                    <div class="cd"><div style="display:flex;gap:7px;margin-bottom:9px"><input class="ip" id="hwi" placeholder="Записать домашку..."><button class="bt" id="hwa" style="width:44px;padding:0;display:flex;align-items:center;justify-content:center">${IC.pl}</button></div>
                    ${hw.map((h, i) => `<div style="display:flex;align-items:center;justify-content:space-between;padding:7px 0;border-bottom:1px solid var(--bd)"><div data-ht="${i}" style="display:flex;align-items:center;gap:9px;flex:1;cursor:pointer;opacity:${h.d ? .45 : 1}"><span style="width:20px;height:20px;border-radius:6px;border:2px solid ${h.d ? 'var(--gr)' : 'var(--s3)'};background:${h.d ? 'var(--gr)' : '0'};color:#fff;display:flex;align-items:center;justify-content:center">${h.d ? IC.ok : ''}</span><span style="font-size:13px;font-weight:600;text-decoration:${h.d ? 'line-through' : 'none'}">${esc(h.t)}</span></div><button data-hd="${i}" style="background:0;border:0;color:var(--mu)">${IC.x}</button></div>`).join('') || '<div style="font-size:12px;color:var(--mu)">Список пуст</div>'}</div>`;

                $('smd').onclick = () => { sM = 'day'; fx('tap'); render(); }; $('smw').onclick = () => { sM = 'wk'; fx('tap'); render(); };
                if ($('sca')) $('sca').onclick = () => openWeb(base() + '/diary', 'l');
                if ($('sre')) $('sre').onclick = () => openWeb(base() + '/diary', 'l');
                $('ssh').onclick = () => { const ks = Object.keys(SHIFTS); CFG.shift = ks[(ks.indexOf(CFG.shift) + 1) % ks.length]; svCfg(); fx('tap', 'tap'); toast('Смена: ' + shNames[CFG.shift]); render(); };
                $('sdur').onclick = () => { CFG.dur = CFG.dur === 45 ? 40 : 45; svCfg(); fx('tap', 'tap'); toast('Урок: ' + CFG.dur + ' мин'); render(); };
                if ($('srec')) $('srec').onclick = () => {
                    const ts = SHIFTS[CFG.shift] || SHIFTS.s1_830, nw = {};
                    dL.forEach((l, i) => { const st = ts[i] || addM(ts[0], i * (CFG.dur + 10)); nw[st] = { ...l, st, en: addM(st, CFG.dur), man: true }; });
                    window.__bosS.tt[sD] = nw; SS('bos_v11', window.__bosS); fx('ok', 'ok'); toast('Звонки пересчитаны'); render(); updLive(true);
                };
                if ($('sclr')) $('sclr').onclick = () => { window.__bosS.tt = {}; SS('bos_v11', window.__bosS); fx('off', 'heavy'); toast('Расписание очищено'); render(); updLive(true); };
                $('sad').onclick = () => openLessonForm(list, null);
                $('p-sched').querySelectorAll('[data-d]').forEach(b => b.onclick = () => { sD = b.dataset.d; fx('tap'); render(); });
                $('p-sched').querySelectorAll('[data-wd]').forEach(b => b.onclick = () => { sD = b.dataset.wd; sM = 'day'; fx('tap'); render(); });
                $('p-sched').querySelectorAll('[data-li]').forEach(e => e.onclick = () => {
                    const l = dL[+e.dataset.li], inf = dir[sD + '_' + l.st] || {}; hap('tap');
                    opSh(`<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px"><div><div style="font-size:19px;font-weight:900">${esc(l.nm)}</div><div style="font-size:12px;color:var(--mu)">${DAYS[+sD]} • ${l.st}–${l.en}${l.rm ? ' • каб. ' + esc(l.rm) : ''}</div></div><button class="cb" id="lx">${IC.x}</button></div>
                        <div class="cd"><div style="font-size:11px;color:var(--mu);font-weight:700">Тема</div><div style="font-size:13px;margin:3px 0 9px">${esc(inf.t || 'Не указана')}</div><div style="font-size:11px;color:var(--mu);font-weight:700">ДЗ из дневника</div><div style="font-size:13px;margin-top:3px">${esc(inf.hw || 'Не указано')}</div></div>
                        ${inf.fs?.length ? inf.fs.map(f => `<a href="${esc(f.u)}" class="cd tp" style="display:block;color:var(--ac);text-decoration:none;font-size:13px;font-weight:700">📎 ${esc(f.n)}</a>`).join('') : ''}
                        <div style="display:grid;grid-template-columns:1fr auto auto;gap:7px"><button class="bt" id="lfc">Фокус 25м</button><button class="b2" id="led" style="color:var(--ac)">Изменить</button><button class="b2" id="ldl" style="color:var(--rd)">Удалить</button></div>`);
                    $('lx').onclick = clSh; $('lfc').onclick = () => { clSh(); startFoc(l.nm, 25); };
                    $('led').onclick = () => openLessonForm(list, l);
                    $('ldl').onclick = () => { delete window.__bosS.tt[sD][l.st]; SS('bos_v11', window.__bosS); fx('off', 'tap'); clSh(); render(); updLive(true); };
                });
                const addHw = () => { const v = $('hwi').value.trim(); if (!v) return; hw.unshift({ t: v, d: false }); SS('bos_hw9', hw); fx('ok', 'tap'); render(); };
                $('hwa').onclick = addHw; $('hwi').onkeydown = e => { if (e.key === 'Enter') addHw(); };
                if ($('hwc')) $('hwc').onclick = () => { SS('bos_hw9', hw.filter(x => !x.d)); fx('off', 'tap'); render(); };
                $('p-sched').querySelectorAll('[data-ht]').forEach(e => e.onclick = () => { hw[+e.dataset.ht].d = !hw[+e.dataset.ht].d; SS('bos_hw9', hw); fx(hw[+e.dataset.ht].d ? 'ok' : 'off', 'tick'); render(); });
                $('p-sched').querySelectorAll('[data-hd]').forEach(e => e.onclick = () => { hw.splice(+e.dataset.hd, 1); SS('bos_hw9', hw); fx('off', 'tick'); render(); });
            }

            if (tab === 'grades') {
                $('p-grades').innerHTML = `<div class="sg"><button class="${gM === 'sub' ? 'on' : ''}" id="gms">Предметы</button><button class="${gM === 'fd' ? 'on' : ''}" id="gmf">Лента оценок</button></div>
                    <input class="ip" id="gq" value="${esc(gQ)}" placeholder="Поиск предмета..." style="margin-bottom:8px">
                    ${gM === 'sub' ? `<div class="pl">${[['close', 'Близко к 5'], ['low', 'Сначала низкие'], ['high', 'Сначала высокие'], ['az', 'А–Я']].map(([k, l]) => `<button class="${gSort === k ? 'on' : ''}" data-gs="${k}">${l}</button>`).join('')}</div>`
                    : `<div class="pl">${[['all', 'Все'], ['10', 'Только 10'], ['sum', 'БЖБ / ТЖБ'], ['wk', 'За неделю']].map(([k, l]) => `<button class="${fF === k ? 'on' : ''}" data-ff="${k}">${l}</button>`).join('')}</div>`}
                    <div id="glist"></div>`;
                drawGradesList(data);
                $('gms').onclick = () => { gM = 'sub'; fx('tap'); render(); }; $('gmf').onclick = () => { gM = 'fd'; fx('tap'); render(); };
                $('gq').oninput = e => { gQ = e.target.value; drawGradesList(data); };
                $('p-grades').querySelectorAll('[data-gs]').forEach(b => b.onclick = () => { gSort = b.dataset.gs; fx('tap'); render(); });
                $('p-grades').querySelectorAll('[data-ff]').forEach(b => b.onclick = () => { fF = b.dataset.ff; fx('tap'); render(); });
            }

            if (tab === 'pet') {
                const hr = kz().getUTCHours(), sky = hr >= 7 && hr < 17 ? 'sd' : hr >= 17 && hr < 21 ? 'se' : 'sn', nx = pet.lv * 100;
                const feed = (k, hA, xA) => {
                    if (!pet.tr[k]) { fx('err', 'heavy'); toast('Нужны 10-ки или БЖБ 80%+'); return; }
                    pet.tr[k]--; pet.h = Math.min(100, pet.h + hA); pet.xp += xA;
                    while (pet.xp >= pet.lv * 100) { pet.xp -= pet.lv * 100; pet.lv++; cf(); toast(`Новый уровень: LVL ${pet.lv}!`); }
                    svPet(pet); fx('coin', 'ok'); pm = 'e'; toast(`+${xA} XP!`);
                    setTimeout(() => { pm = ''; if (tab === 'pet' && !arc) render(); }, 1400); render();
                };
                $('p-pet').innerHTML = `<div class="sky ${sky}"><div style="width:100%;display:flex;justify-content:space-between;margin-bottom:8px"><span class="tg" style="background:rgba(0,0,0,.45);color:#fff">LVL ${pet.lv} • 🔥 ${pet.st.d}д</span><span class="tg" style="background:rgba(0,0,0,.45);color:var(--or)">🪙 ${pet.c}</span></div>
                    ${arc ? `<canvas id="acv" width="290" height="170" style="width:100%;max-width:320px;border-radius:14px;background:rgba(0,0,0,.45);touch-action:none"></canvas><div style="display:flex;justify-content:space-between;width:100%;margin-top:8px;font-size:12px;font-weight:800;color:#fff"><span id="asc">Счёт: 0 • ♥♥♥</span><span id="axc" style="cursor:pointer;color:var(--or)">Выйти</span></div>`
                    : `<div id="pdg" style="cursor:pointer;margin:6px 0">${dog(pm || (pet.h >= 75 ? 'h' : ''), pet.lv, pet.g, 108)}</div><div style="font-size:18px;font-weight:800;color:#fff">${esc(pet.n)} <span id="prn" style="font-size:12px;opacity:.8;cursor:pointer">✎</span></div><div style="width:100%;margin-top:10px;background:rgba(0,0,0,.38);padding:9px 11px;border-radius:14px"><div style="display:flex;justify-content:space-between;font-size:11px;color:#fff;font-weight:700"><span>Сытость ${pet.h}%</span><span>XP ${pet.xp}/${nx}</span></div><div class="br"><i style="width:${pet.h}%;background:var(--gr)"></i></div><div class="br" style="height:4px;margin-top:4px"><i style="width:${Math.min(100, Math.round(pet.xp / nx * 100))}%;background:var(--ac)"></i></div></div>`}</div>
                    <button class="bt" id="ppl" style="margin-bottom:10px">${arc ? 'Перезапуск аркады' : `🎮 Аркада 120 FPS (рекорд: ${pet.bs})`}</button>
                    <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:7px;margin-bottom:10px"><button class="b2" id="fk" style="${pet.tr.k ? 'border-color:var(--ac)' : ''}">Крекер ×${pet.tr.k}</button><button class="b2" id="fb" style="${pet.tr.b ? 'border-color:var(--ac)' : ''}">Кость ×${pet.tr.b}</button><button class="b2" id="fs" style="${pet.tr.s ? 'border-color:var(--ac)' : ''}">Стейк ×${pet.tr.s}</button></div>
                    <div class="cd" style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><button class="b2" data-gr="v">🕶 Визор (30 🪙)</button><button class="b2" data-gr="c">👑 Корона (60 🪙)</button></div>`;
                $('fk').onclick = () => feed('k', 15, 20); $('fb').onclick = () => feed('b', 30, 45); $('fs').onclick = () => feed('s', 50, 85);
                $('ppl').onclick = () => { fx('ok', 'tap'); arc = true; render(); runArc(); };
                if ($('pdg')) $('pdg').onclick = () => { fx('tap', 'tap'); pm = 'h'; toast('Гав! Тащим четверть!'); setTimeout(() => { pm = ''; if (tab === 'pet' && !arc) render(); }, 1100); render(); };
                if ($('prn')) $('prn').onclick = () => { const n = prompt('Имя питомца:', pet.n); if (n?.trim()) { pet.n = n.trim().slice(0, 14); svPet(pet); render(); } };
                if ($('axc')) $('axc').onclick = () => { stopArc(); arc = false; fx('tap'); render(); };
                $('p-pet').querySelectorAll('[data-gr]').forEach(b => b.onclick = () => { const g = b.dataset.gr, c = g === 'c' ? 60 : 30; if (pet.g === g) { pet.g = 'auto'; svPet(pet); render(); return; } if (pet.c < c) { fx('err', 'heavy'); toast('Мало монет'); return; } pet.c -= c; pet.g = g; svPet(pet); fx('ok', 'ok'); toast('Надето!'); render(); });
            }
            updLive(false);
        }

        function runArc() {
            stopArc(); const cv = $('acv'); if (!cv) return;
            const x = cv.getContext('2d'), W = cv.width, H = cv.height;
            let px = W / 2, sc = 0, hp = 3, it = [], lt = performance.now(), sp = 0;
            const mv = c => { const r = cv.getBoundingClientRect(); px = Math.max(18, Math.min(W - 18, (c - r.left) / r.width * W)); };
            cv.onpointermove = cv.onpointerdown = e => mv(e.clientX);
            function lp(t) {
                const dt = Math.min(.05, (t - lt) / 1e3); lt = t; sp += dt;
                if (sp > .55) { sp = 0; it.push({ x: 16 + Math.random() * (W - 32), y: -12, v: 95 + sc * 2.5, b: Math.random() < .34 }); }
                x.clearRect(0, 0, W, H); x.fillStyle = CFG.ac || '#3B82F6'; x.fillRect(px - 14, H - 24, 28, 16); x.fillStyle = '#fff'; x.fillRect(px - 8, H - 20, 4, 4); x.fillRect(px + 4, H - 20, 4, 4);
                for (let i = it.length - 1; i >= 0; i--) {
                    const o = it[i]; o.y += o.v * dt; x.fillStyle = o.b ? '#EF4444' : '#10B981'; x.fillRect(o.x - 11, o.y - 9, 22, 18);
                    x.fillStyle = '#fff'; x.font = 'bold 11px sans-serif'; x.textAlign = 'center'; x.fillText(o.b ? '2' : '10', o.x, o.y + 4);
                    if (o.y > H - 30 && Math.abs(o.x - px) < 22) {
                        it.splice(i, 1); if (o.b) { hp--; fx('err', 'heavy'); } else { sc++; fx('coin', 'tick'); }
                        if ($('asc')) $('asc').textContent = `Счёт: ${sc} • ${'♥'.repeat(Math.max(0, hp))}`;
                        if (hp <= 0) { stopArc(); const p = getPet(), e = Math.floor(sc * 1.5); p.c += e; if (sc > p.bs) p.bs = sc; svPet(p); arc = false; toast(`Финиш! +${e} 🪙`); render(); return; }
                    } else if (o.y > H + 15) it.splice(i, 1);
                }
                raf = requestAnimationFrame(lp);
            }
            raf = requestAnimationFrame(lp);
        }

        window.__bosData = () => { updFab(); render(); };
        render();
        showLog(false);
        setInterval(() => updLive(false), 15000);
    }

    if (document.body) mount();
    else window.addEventListener('DOMContentLoaded', mount, { once: true });
})();
