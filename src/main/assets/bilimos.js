(function () {
    'use strict';
    const VER = 'v19.0';
    const LS = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? d; } catch { return d; } };
    const SS = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
    const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

    const SHIFTS = {
        s1_800:  { n: '1 смена (08:00)', t: ['08:00', '08:50', '09:40', '10:35', '11:25', '12:15', '13:05', '13:55'] },
        s1_830:  { n: '1 смена (08:30)', t: ['08:30', '09:20', '10:15', '11:10', '12:05', '13:00', '13:55', '14:50'] },
        s2_1400: { n: '2 смена (14:00)', t: ['14:00', '14:50', '15:40', '16:35', '17:25', '18:15', '19:05', '19:55'] },
        custom:  { n: 'Свои звонки',     t: ['08:30', '09:20', '10:10', '11:05', '12:00', '12:55', '13:50', '14:40'] }
    };

    const idb = (m, fn) => new Promise(res => {
        try {
            const rq = indexedDB.open('bos_media', 1);
            rq.onupgradeneeded = () => rq.result.createObjectStore('kv');
            rq.onsuccess = () => {
                const op = fn(rq.result.transaction('kv', m).objectStore('kv'));
                op.onsuccess = () => res(op.result);
                op.onerror = () => res(null);
            };
            rq.onerror = () => res(null);
        } catch { res(null); }
    });
    const getBg = () => idb('readonly', s => s.get('bg'));
    const setBg = v => idb('readwrite', s => v ? s.put(v, 'bg') : s.delete('bg'));

    const kzDate = s => {
        if (!s) return '';
        if (typeof s === 'number') return new Date(s + 18e6).toISOString().slice(0, 10);
        const x = String(s).trim();
        const dm = x.match(/^(\d{2})\.(\d{2})\.(\d{4})/);
        if (dm) return `${dm[3]}-${dm[2]}-${dm[1]}`;
        const ym = x.match(/^(\d{4}-\d{2}-\d{2})(?:$|[T\s](?!.*Z))/);
        if (ym) return ym[1];
        const d = new Date(x);
        return isNaN(d) ? '' : new Date(d.getTime() + 18e6).toISOString().slice(0, 10);
    };
    const dateMs = s => {
        const kd = kzDate(s);
        if (!kd) return 0;
        const [y, m, d] = kd.split('-').map(Number);
        return Date.UTC(y, m - 1, d, 12);
    };
    const toDow = s => {
        const ms = dateMs(s);
        return ms ? new Date(ms).getUTCDay() : -1;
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
        const q = String(u).match(/[?&](?:quarter|quarterNumber|period)=([1-4])/i);
        if (q) return +q[1];
        const kd = kzDate(ds);
        if (kd) {
            const [, m, d] = kd.split('-').map(Number);
            if (m === 9 || m === 10) return 1;
            if (m === 11 || m === 12) return 2;
            if (m === 1 || m === 2 || (m === 3 && d <= 24)) return 3;
            if ((m === 3 && d >= 25) || m === 4 || m === 5 || m === 6) return 4;
        }
        return 0;
    };
    const curQNow = () => qOf(new Date().toISOString()) || 2;
    const workKind = sc => {
        if (sc?.isSoch) return 'soch';
        if (sc?.isSor) return 'sor';
        const t = String(sc?.type || sc?.workType || sc?.markType || '').toLowerCase();
        if (t.includes('soch') || t.includes('тжб') || t.includes('соч')) return 'soch';
        if (t.includes('sor') || t.includes('бжб') || t.includes('сор')) return 'sor';
        return '';
    };
    const pickName = n => {
        if (!n || typeof n !== 'object') return '';
        const s = n.subject;
        return n.subjectName || n.subject_name || n.subjectNameRu || n.subjectNameKz
            || (typeof s === 'string' ? s : (s?.name || s?.nameRu || s?.nameKz || s?.title))
            || n.disciplineName || '';
    };
    const getBells = cfg => (cfg.shift === 'custom' && Array.isArray(cfg.cBells) && cfg.cBells.length)
        ? cfg.cBells
        : (SHIFTS[cfg.shift] || SHIFTS.s2_1400).t;

    const getPet = () => {
        const base = { n: 'Пиксель', xp: 0, lv: 1, h: 80, c: 25, g: 'auto', owned: [], daily: '', lastT: Date.now(), tr: { k: 1, b: 0, s: 0 }, seen: [], focusCnt: 0 };
        const p = Object.assign(base, LS('bos_pet19', LS('bos_pet18', LS('bos_pet9', {}))));
        if (!Array.isArray(p.owned)) p.owned = [];
        if (!Array.isArray(p.seen)) p.seen = [];
        if (!p.tr) p.tr = { k: 1, b: 0, s: 0 };
        const hrs = Math.floor((Date.now() - (p.lastT || Date.now())) / 36e5);
        if (hrs > 0) {
            p.h = Math.max(15, p.h - hrs * 2);
            p.lastT = Date.now();
            SS('bos_pet19', p);
        }
        return p;
    };

    const rewardPet = (k, r) => {
        const p = getPet();
        if (p.seen.includes(k)) return 0;
        let gained = 0;
        if (r.formattedScore && +r.formattedScore.mark >= (+(r.formattedScore.markMax || 10))) {
            p.tr.k++; p.c += 10; gained += 10;
        }
        if (r.sor && r.sor.mark != null && (+r.sor.mark / Math.max(1, +(r.sor.markMax || 10))) >= 0.85) {
            p.tr.b++; p.c += 25; gained += 25;
        }
        if (r.soch && r.soch.mark != null && (+r.soch.mark / Math.max(1, +(r.soch.markMax || 20))) >= 0.85) {
            p.tr.s++; p.c += 50; gained += 50;
        }
        p.seen.push(k);
        if (p.seen.length > 400) p.seen.shift();
        SS('bos_pet19', p);
        return gained;
    };

    if (!window.__bosH19) {
        window.__bosH19 = true;
        window.__bosAuth = null;
        window.__bosS = Object.assign({ sub: {}, mk: {}, meta: {}, tt: {}, dir: {}, urls: [] }, LS('bos_v19', LS('bos_v18', LS('bos_v17', {}))));
        ['sub', 'mk', 'meta', 'tt', 'dir'].forEach(k => { if (!window.__bosS[k]) window.__bosS[k] = {}; });

        let svT = null, rtT = null, gM = false, gL = 0, gCoins = 0;
        const flush = (m, lCnt, coins) => {
            if (m) gM = true;
            gL += lCnt;
            gCoins += coins;
            clearTimeout(svT);
            svT = setTimeout(() => {
                SS('bos_v19', window.__bosS);
                const gm = gM, gl = gL, gc = gCoins;
                gM = false; gL = 0; gCoins = 0;
                window.__bosData?.(gm, gl > 0, gc);
                const wm = sessionStorage.getItem('bos_web');
                if ((wm === 'm' && gm) || (wm === 'l' && gl >= 2)) {
                    clearTimeout(rtT);
                    rtT = setTimeout(() => { sessionStorage.removeItem('bos_web'); window.__bosRet?.(wm); }, 1100);
                }
            }, 120);
        };

        function ingest(u, res) {
            if (!res || typeof res !== 'object') return;
            const S = window.__bosS, cfg = LS('bos_cfg19', LS('bos_cfg18', { shift: '', dur: 45 }));
            const bells = getBells(cfg), dur = cfg.dur || 45;
            let ch = false, m = false, lCnt = 0, coins = 0;

            if ((u.includes('/diary') || u.includes('/schedule')) && u.startsWith('http') && !S.urls.includes(u)) {
                S.urls.push(u);
                if (S.urls.length > 20) S.urls.shift();
            }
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
                data.forEach(it => {
                    const id = String(it.subjectId || it.id || ''), nm = pickName(it) || it.name || '';
                    if (id && nm) {
                        S.sub[id] = Object.assign({ id, pt: 'quarter', st: 'mark', sL: [], cL: [] }, S.sub[id] || {}, { name: nm });
                        ch = true;
                    }
                });
            }
            if (u.includes('/diary/quarter') && data && !Array.isArray(data)) {
                Object.entries(data).forEach(([k, r]) => {
                    if (!r || typeof r !== 'object') return;
                    const mt = S.meta[k] || {}, dt = r.date || r.lessonDate || r.formattedScore?.date || r.sor?.date || r.soch?.date || mt.d || '';
                    r.__q = qOf(dt, u) || mt.q || urlQ || S.mk[k]?.__q || 0;
                    r.__dt = dt || S.mk[k]?.__dt || '';
                    if (!S.mk[k]) coins += rewardPet(k, r);
                    S.mk[k] = r;
                    ch = m = true;
                });
            }
            if ((u.includes('/diary') || u.includes('/schedule') || u.includes('/lesson')) && !u.includes('/diary/quarter') && !u.includes('/subjects') && !u.includes('/summary') && !u.includes('cdn-cgi')) {
                const batch = {}, seq = {};
                const walk = (n, pD, pW) => {
                    if (!n || typeof n !== 'object') return;
                    if (Array.isArray(n)) return n.forEach(el => walk(el, pD, pW));
                    const oD = n.date || n.lessonDate || n.lesson_date || n.dayDate || n.scheduleDate || n.day || '';
                    const cD = isDateKey(oD) ? oD : pD;
                    let dw = cD ? toDow(cD) : -1;
                    if (dw < 0) {
                        const rw = Number(n.dayOfWeek ?? n.weekDay ?? n.day_of_week ?? n.dayNumber ?? n.weekday);
                        if (rw >= 1 && rw <= 6) dw = rw;
                    }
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
                        batch[dw][st] = { st, en, num, id: String(n.subjectId || nm), nm: String(nm), rm: String(n.cabinet || n.room || n.classroom || ''), man: false };
                        return;
                    }
                    Object.entries(n).forEach(([k, v]) => { if (v && typeof v === 'object') walk(v, isDateKey(k) ? k : cD, dw); });
                };
                walk(data, '', -1);
                Object.entries(batch).forEach(([dw, slots]) => {
                    const pv = S.tt[dw] || {}, mg = {};
                    Object.entries(pv).forEach(([k, v]) => { if (v?.man) mg[k] = v; });
                    Object.entries(slots).forEach(([k, v]) => { if (!mg[k]) { mg[k] = v; lCnt++; } });
                    S.tt[dw] = mg;
                    ch = true;
                });
            }
            if (ch) flush(m, lCnt, coins);
        }

        const isA = u => /\.(js|css|png|jpg|jpeg|svg|woff2?|ico|webp|mp4)(\?|$)/i.test(String(u || ''));
        const oO = XMLHttpRequest.prototype.open, oH = XMLHttpRequest.prototype.setRequestHeader, oS = XMLHttpRequest.prototype.send;
        XMLHttpRequest.prototype.open = function (m, u) { this.__u = String(u || ''); return oO.apply(this, arguments); };
        XMLHttpRequest.prototype.setRequestHeader = function (k, v) { if (String(k).toLowerCase() === 'authorization' && v) window.__bosAuth = String(v); return oH.apply(this, arguments); };
        XMLHttpRequest.prototype.send = function () {
            this.addEventListener('load', function () {
                if (this.__u && !isA(this.__u) && (this.responseText?.[0] === '{' || this.responseText?.[0] === '[')) {
                    try { ingest(this.__u, JSON.parse(this.responseText)); } catch {}
                }
            });
            return oS.apply(this, arguments);
        };
        const oF = window.fetch;
        window.fetch = function (i, init) {
            const u = typeof i === 'string' ? i : (i?.url || '');
            try {
                const hd = init?.headers || (typeof i !== 'string' ? i?.headers : null);
                if (hd) {
                    const au = typeof hd.get === 'function' ? (hd.get('Authorization') || hd.get('authorization')) : (hd.Authorization || hd.authorization);
                    if (au) window.__bosAuth = String(au);
                }
            } catch {}
            return oF.apply(this, arguments).then(r => {
                if (u && !isA(u)) r.clone().json().then(j => ingest(u, j)).catch(() => {});
                return r;
            });
        };
    }

    function mount() {
        if (document.getElementById('bos-host')) return;
        (window.__bosIvs || []).forEach(clearInterval);
        window.__bosIvs = [];

        const host = document.createElement('div');
        host.id = 'bos-host';
        host.style.cssText = 'all:initial;position:fixed;inset:0;width:100vw;height:100%;z-index:2147483647;pointer-events:none;';
        (document.body || document.documentElement).appendChild(host);
        const root = host.attachShadow({ mode: 'open' });
        const $ = id => root.getElementById(id);

        const CFG = Object.assign({ bg: 'oled', ac: '#3B82F6', shift: '', dur: 45, cBells: SHIFTS.custom.t, wStyle: 'oled', wAvg: true, snd: true, hap: true, notif: true }, LS('bos_cfg19', LS('bos_cfg18', {})));
        const svCfg = () => SS('bos_cfg19', CFG);
        let bgData = '';

        const BGS = {
            oled: { n: 'OLED',    l: 0, st: '#000000', c: '#000000', s1: '#12131A', s2: '#1C1E28', s3: '#2B2E3D', bd: 'rgba(255,255,255,.09)', tx: '#F8FAFC', mu: '#94A3B8' },
            mid:  { n: 'Ночь',    l: 0, st: '#060B18', c: '#060B18', s1: '#0F192E', s2: '#182745', s3: '#263B66', bd: 'rgba(147,197,253,.14)', tx: '#F1F5F9', mu: '#93C5FD' },
            emr:  { n: 'Изумруд', l: 0, st: '#05110D', c: '#05110D', s1: '#0C1F18', s2: '#153127', s3: '#224C3D', bd: 'rgba(110,231,183,.14)', tx: '#ECFDF5', mu: '#6EE7B7' },
            lgt:  { n: 'Светлый', l: 1, st: '#F1F5F9', c: '#F1F5F9', s1: '#FFFFFF', s2: '#E2E8F0', s3: '#CBD5E1', bd: 'rgba(15,23,42,.08)',   tx: '#0F172A', mu: '#475569' }
        };
        const WSTYLES = { oled: 'OLED', midnight: 'Синий', emerald: 'Изумруд', nothing: 'Nothing', light: 'Светлый' };
        const ACS = ['#3B82F6', '#8B5CF6', '#10B981', '#D71921', '#F59E0B', '#EC4899'];
        const PAL = ['#3B82F6', '#8B5CF6', '#10B981', '#F59E0B', '#EC4899', '#06B6D4'];
        const sCol = nm => { let h = 0; for (let i = 0; i < String(nm).length; i++) h = (h * 31 + nm.charCodeAt(i)) | 0; return PAL[Math.abs(h) % PAL.length]; };
        const rgba = (hx, a) => { const h = hx.replace('#', ''), n = parseInt(h, 16); return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`; };

        let actx = null;
        const playSnd = type => {
            if (!CFG.snd) return;
            try {
                actx = actx || new (window.AudioContext || window.webkitAudioContext)();
                const o = actx.createOscillator(), g = actx.createGain();
                o.connect(g); g.connect(actx.destination);
                const now = actx.currentTime;
                o.type = type === 'coin' ? 'triangle' : 'sine';
                o.frequency.setValueAtTime(type === 'coin' ? 880 : type === 'ok' ? 540 : 380, now);
                if (type === 'coin') o.frequency.exponentialRampToValueAtTime(1320, now + 0.09);
                g.gain.setValueAtTime(0.035, now);
                g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
                o.start(now); o.stop(now + 0.1);
            } catch {}
        };
        const hap = k => {
            if (CFG.hap && window.BilimNative?.haptic) window.BilimNative.haptic(k || 'tick');
            if (k === 'ok') playSnd('ok');
        };

        const ICONS = {
            home:   `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/></svg>`,
            sched:  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="3"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>`,
            grades: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 20V10M12 20V4M6 20v-6"/></svg>`,
            pet:    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s-7-4.5-9-9.5C1.5 8 4 5 7 5c2 0 3.5 1.2 5 3 1.5-1.8 3-3 5-3 3 0 5.5 3 4 6.5-2 5-9 9.5-9 9.5z"/></svg>`
        };

        root.innerHTML = `<style id="bos-vars"></style><style>
            *{box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,"SF Pro Display","Google Sans",Roboto,sans-serif;-webkit-tap-highlight-color:transparent}
            @keyframes fadeIn{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
            @keyframes slideUp{from{transform:translateY(100%)}to{transform:none}}
            #app{position:fixed;inset:0;width:100%;height:100%;background:var(--bg);background-size:cover;background-position:center;color:var(--tx);display:flex;flex-direction:column;font-variant-numeric:tabular-nums;pointer-events:auto;overflow:hidden}
            #app.img::before{content:'';position:absolute;inset:0;background:rgba(0,0,0,.65);backdrop-filter:blur(3px);pointer-events:none;z-index:0}
            #app>*{position:relative;z-index:1}
            #app.min{display:none}
            #isl{position:fixed;top:10px;left:50%;transform:translate3d(-50%,0,0);background:var(--s1);border:1px solid var(--bd);color:var(--tx);border-radius:99px;padding:6px 14px;font-size:12px;font-weight:700;display:flex;align-items:center;gap:7px;z-index:20;white-space:nowrap;pointer-events:auto;box-shadow:0 6px 20px rgba(0,0,0,.35);cursor:pointer;transition:transform .15s}
            #isl:active{transform:translate3d(-50%,0,0) scale(.95)}
            .id{width:7px;height:7px;border-radius:50%;background:var(--gr)}
            #fab{position:fixed;bottom:16px;left:14px;right:14px;background:var(--ac);color:#fff;border:0;border-radius:18px;padding:14px 16px;font:800 13px inherit;display:none;align-items:center;justify-content:space-between;z-index:15;pointer-events:auto;box-shadow:0 8px 24px rgba(0,0,0,.4)}
            #fab.on{display:flex}
            .hd{padding:44px 16px 8px;display:flex;justify-content:space-between;align-items:center;flex-shrink:0}
            .ht{font-size:26px;font-weight:900;letter-spacing:-.4px;color:var(--tx)}
            .cb{height:36px;padding:0 11px;border-radius:12px;background:var(--s2);border:1px solid var(--bd);color:var(--tx);display:inline-flex;align-items:center;justify-content:center;gap:5px;font:700 12px inherit;transition:transform .12s}
            .cb:active,.bt:active,.b2:active,.cd[data-tap]:active{transform:scale(.96)}
            .qb{display:flex;gap:5px;padding:0 14px 8px;flex-shrink:0}
            .qb button{flex:1;background:var(--s1);border:1px solid var(--bd);color:var(--mu);padding:7px 0;border-radius:12px;font:800 11.5px inherit;transition:all .15s}
            .qb button.on{background:var(--ac);color:#fff;border-color:var(--ac)}
            .mn{flex:1;min-height:0;overflow-y:auto;padding:2px 14px 16px;-webkit-overflow-scrolling:touch}
            .pg{display:none}.pg.on{display:block;animation:fadeIn .18s ease-out}
            .cd{background:var(--s1);border:1px solid var(--bd);color:var(--tx);border-radius:20px;padding:14px 15px;margin:0 0 10px;transition:transform .12s}
            .hr{background:linear-gradient(145deg,var(--s1),var(--s2));border:1px solid var(--bd);color:var(--tx);border-radius:24px;padding:16px;margin:0 0 10px;display:flex;align-items:center;justify-content:space-between;gap:12px}
            .bento{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px}
            .bento .cd{margin:0;padding:12px 13px}
            .sl{font-size:11px;font-weight:800;letter-spacing:.5px;text-transform:uppercase;color:var(--mu);margin:14px 4px 7px;display:flex;justify-content:space-between}
            .sg{background:var(--s2);border-radius:14px;padding:3px;display:flex;gap:2px;margin:0 0 10px}
            .sg button{flex:1;background:0;border:0;color:var(--mu);padding:8px 2px;border-radius:11px;font:700 12px inherit;transition:all .15s}
            .sg button.on{background:var(--s1);color:var(--tx);box-shadow:0 2px 8px rgba(0,0,0,.2)}
            .tg{display:inline-block;font-size:11px;font-weight:700;padding:3px 8px;border-radius:8px;background:var(--s2);color:var(--mu);margin:2px 4px 0 0}
            .ch{display:inline-flex;align-items:center;font-size:11px;font-weight:800;padding:4px 9px;border-radius:9px;margin:3px 4px 0 0;background:var(--s2);color:var(--tx)}
            .pill{min-width:34px;height:34px;border-radius:12px;display:inline-flex;align-items:center;justify-content:center;font-size:16px;font-weight:900;flex-shrink:0}
            .br{height:6px;background:var(--s3);border-radius:99px;overflow:hidden;margin-top:7px}.br i{display:block;height:100%;border-radius:99px;transition:width .25s}
            .dkw{flex-shrink:0;padding:6px 14px 12px}
            .dk{width:100%;background:var(--s1);border:1px solid var(--bd);border-radius:24px;padding:5px;display:grid;grid-template-columns:repeat(4,1fr);gap:3px;box-shadow:0 8px 24px rgba(0,0,0,.25)}
            .dk button{width:100%;background:0;border:0;color:var(--mu);padding:7px 2px;border-radius:19px;font:700 10px inherit;display:flex;flex-direction:column;align-items:center;gap:3px;transition:all .15s}
            .dk button svg{width:20px;height:20px}
            .dk button.on{background:var(--as);color:var(--ac)}
            #shbg{display:none;position:fixed;inset:0;background:rgba(0,0,0,.72);backdrop-filter:blur(4px);z-index:30;align-items:flex-end;pointer-events:auto}
            #shbg.on{display:flex}
            .sh{width:100%;max-height:90vh;overflow-y:auto;background:var(--s1);color:var(--tx);border-top:1px solid var(--bd);border-radius:28px 28px 0 0;padding:10px 16px 36px;animation:slideUp .22s ease-out}
            .sh-bar{width:42px;height:4px;border-radius:99px;background:var(--s3);margin:0 auto 12px}
            .bt{width:100%;background:var(--ac);color:#fff;border:0;padding:13px;border-radius:14px;font:800 13.5px inherit;transition:transform .12s}
            .b2{background:var(--s2);border:1px solid var(--bd);color:var(--tx);padding:10px 12px;border-radius:13px;font:700 12.5px inherit;transition:transform .12s}
            .ip{width:100%;background:var(--s2);border:1px solid var(--bd);color:var(--tx);padding:11px 12px;border-radius:13px;font:600 13px inherit;outline:0}
            .sw{width:46px;height:26px;border-radius:99px;background:var(--s3);position:relative;flex-shrink:0;transition:background .18s}.sw.on{background:var(--gr)}
            .sw:after{content:'';position:absolute;top:3px;left:3px;width:20px;height:20px;border-radius:50%;background:#fff;transition:transform .18s}.sw.on:after{transform:translateX(20px)}
            .pet-box{width:116px;height:116px;margin:6px auto 10px;border-radius:30px;background:linear-gradient(145deg,var(--as),var(--s2));border:1px solid var(--bd);display:flex;align-items:center;justify-content:center;position:relative;font-size:58px}
            .pet-hat{position:absolute;top:-10px;font-size:32px}
        </style>
        <div id="isl"><span class="id"></span><span id="it">BilimOS ${VER}</span></div>
        <button id="fab"><span id="fi">Ждём данные...</span><span>← В BilimOS</span></button>
        <div id="app">
            <div class="hd"><div class="ht" id="ht">Главная</div>
            <div style="display:flex;gap:6px"><button class="cb" id="bfoc">⏱</button><button class="cb" id="bs">↻</button><button class="cb" id="bc">⚙</button></div></div>
            <div class="qb" id="qb"><button data-q="1">1 ч.</button><button data-q="2">2 ч.</button><button data-q="3">3 ч.</button><button data-q="4">4 ч.</button><button data-q="all">Год</button></div>
            <div class="mn" id="mn"><div class="pg on" id="p-home"></div><div class="pg" id="p-sched"></div><div class="pg" id="p-grades"></div><div class="pg" id="p-pet"></div></div>
            <div class="dkw"><div class="dk" id="dk">
                <button class="on" data-p="home">${ICONS.home}<span>Главная</span></button>
                <button data-p="sched">${ICONS.sched}<span>Уроки</span></button>
                <button data-p="grades">${ICONS.grades}<span>Оценки</span></button>
                <button data-p="pet">${ICONS.pet}<span>Питомец</span></button>
            </div></div>
        </div>
        <div id="shbg"><div class="sh" id="sh"></div></div>`;

        const app = $('app'), fab = $('fab'), shBg = $('shbg');
        shBg.onclick = e => { if (e.target === shBg) clSh(); };

        let iTm = null, iMsg = '';
        const toast = m => { iMsg = m; updLive(true); clearTimeout(iTm); iTm = setTimeout(() => { iMsg = ''; updLive(true); }, 2300); };
        const opSh = h => { $('sh').innerHTML = `<div class="sh-bar"></div>` + h; shBg.classList.add('on'); };
        const clSh = () => { shBg.classList.remove('on'); };
        const lock = v => { document.documentElement.style.overflow = document.body.style.overflow = v ? 'hidden' : ''; };

        function applyStyle() {
            const b = BGS[CFG.bg] || BGS.oled, a = CFG.ac || '#3B82F6';
            $('bos-vars').textContent = `:host,#app,#isl,#fab,#shbg{--bg:${bgData ? `url(${bgData})` : b.c};--s1:${b.s1};--s2:${b.s2};--s3:${b.s3};--bd:${b.bd};--tx:${b.tx};--mu:${b.mu};--ac:${a};--as:${rgba(a, .18)};--gr:#10B981;--or:#F59E0B;--rd:#EF4444}`;
            app.classList.toggle('img', !!bgData);
            window.BilimNative?.setStatusBar?.(bgData ? '#000000' : b.st, !bgData && !!b.l);
            window.BilimNative?.setHaptics?.(!!CFG.hap);
        }
        applyStyle();
        getBg().then(v => { if (v) { bgData = v; applyStyle(); } });

        const kz = () => new Date(Date.now() + 18e6), tKey = () => kz().toISOString().slice(0, 10);
        const t2m = s => { const [h, m] = (parseHM(s) || '00:00').split(':').map(Number); return h * 60 + m; };
        const DAYS = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'], TT = { home: 'Главная', sched: 'Уроки', grades: 'Оценки', pet: 'Питомец' };
        const fmtD = s => { const kd = kzDate(s); return kd ? kd.slice(8, 10) + '.' + kd.slice(5, 7) : ''; };
        const base = () => 'https://www.bilimclass.kz' + ((location.pathname.match(/^\/\d{4}/) || [])[0] || '/2026');
        const todayDow = () => { const d = kz().getUTCDay(); return (d >= 1 && d <= 6) ? d : 1; };
        const isOffline = () => location.pathname === '/offline';

        let tab = 'home', sQ = String(curQNow()), sD = String(todayDow()), hDay = 'today', gQ = '', lastSt = { avg: '—', c5: 0, c4: 0, gpa: '—' };

        // --- FOCUS TIMER (POMODORO) ---
        let focIv = null, focLeft = 0, focTotal = 1500, focRun = false;
        const fmtSec = s => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
        const stopFocus = () => {
            clearInterval(focIv); focIv = null; focRun = false;
            window.BilimNative?.setKeepScreen?.(false);
        };
        function openFocus() {
            const drawF = () => {
                if (!$('ftm')) return;
                $('ftm').textContent = fmtSec(focRun ? focLeft : focTotal);
                $('fgo').textContent = focRun ? 'Остановить' : 'Старт фокуса';
                $('fgo').style.background = focRun ? 'var(--rd)' : 'var(--ac)';
            };
            opSh(`<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px"><b style="font-size:19px">Фокус-таймер ⏱</b><button class="cb" id="fx">✕</button></div>
                <div class="cd" style="text-align:center;padding:22px 14px">
                    <div id="ftm" style="font-size:48px;font-weight:900;letter-spacing:1px">${fmtSec(focRun ? focLeft : focTotal)}</div>
                    <div style="font-size:12px;color:var(--mu);margin-top:4px">Экран не гаснет • Награда за сессию: +15 🪙 и +25 XP</div>
                </div>
                <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:7px;margin-bottom:12px">
                    <button class="b2" data-fm="25">25 мин</button>
                    <button class="b2" data-fm="45">45 мин</button>
                    <button class="b2" data-fm="5">5 мин</button>
                </div>
                <button class="bt" id="fgo">${focRun ? 'Остановить' : 'Старт фокуса'}</button>`);
            $('fx').onclick = clSh;
            $('sh').querySelectorAll('[data-fm]').forEach(b => b.onclick = () => {
                if (focRun) stopFocus();
                focTotal = +b.dataset.fm * 60; focLeft = focTotal; drawF();
            });
            $('fgo').onclick = () => {
                if (focRun) { stopFocus(); drawF(); updLive(true); return; }
                focLeft = focTotal; focRun = true; hap('ok');
                window.BilimNative?.setKeepScreen?.(true);
                focIv = setInterval(() => {
                    focLeft--;
                    drawF(); updLive(false);
                    if (focLeft <= 0) {
                        stopFocus();
                        const p = getPet(); p.c += 15; p.xp += 25; p.focusCnt = (p.focusCnt || 0) + 1;
                        while (p.xp >= p.lv * 100) { p.xp -= p.lv * 100; p.lv++; }
                        SS('bos_pet19', p); playSnd('coin'); hap('ok');
                        toast('Фокус завершён! +15 🪙 и +25 XP');
                        drawF(); render();
                    }
                }, 1000);
                drawF(); updLive(true);
            };
        }
        $('bfoc').onclick = openFocus;
        $('isl').onclick = openFocus;

        const lsOf = d => Object.values(window.__bosS.tt?.[String(d)] || {}).sort((a, b) => t2m(a.st) - t2m(b.st));
        const countLessons = () => [1, 2, 3, 4, 5, 6].reduce((a, d) => a + lsOf(d).length, 0);

        function applyShiftAll() {
            const bells = getBells(CFG);
            for (let d = 1; d <= 6; d++) {
                const arr = lsOf(d); if (!arr.length) continue;
                const nw = {};
                arr.forEach((l, i) => {
                    const st = l.man ? l.st : (bells[i] || addM(bells[0], i * (CFG.dur + 10)));
                    nw[st] = { ...l, num: i + 1, st, en: addM(st, CFG.dur) };
                });
                window.__bosS.tt[d] = nw;
            }
            SS('bos_v19', window.__bosS);
        }

        function askShiftIfNeeded() {
            if (CFG.shift) return;
            opSh(`<div style="font-size:18px;font-weight:900;margin-bottom:6px">Выбери свою смену</div>
                <div style="font-size:12.5px;color:var(--mu);margin-bottom:12px">По этому времени будут считаться текущий урок и виджет:</div>
                ${Object.entries(SHIFTS).map(([k, v]) => `<button class="bt" data-pick="${k}" style="margin-bottom:8px">${v.n}</button>`).join('')}`);
            $('sh').querySelectorAll('[data-pick]').forEach(b => b.onclick = () => {
                CFG.shift = b.dataset.pick; svCfg(); applyShiftAll(); clSh(); render(); updLive(true);
            });
        }

        const isBot = () => !isOffline() && (/cdn-cgi|challenge/.test(location.href.toLowerCase()) || /moment|checking|ddos|подожд|проверк/i.test(document.title || ''));
        const isAuth = () => !isOffline() && (location.href.includes('login') || location.href.includes('auth') || !!document.querySelector('input[type="password"]'));
        const updFab = () => { $('fi').textContent = isBot() ? 'Проверка на бота (~5 сек)...' : isAuth() ? 'Войди в BilimClass' : `Оценок: ${Object.keys(window.__bosS.mk || {}).length} • Уроков: ${countLessons()}`; };
        const showWeb = keep => { app.classList.add('min'); fab.classList.add('on'); lock(false); updFab(); if (keep) sessionStorage.setItem('bos_web', keep); };
        const openApp = () => { hap('ok'); sessionStorage.removeItem('bos_web'); app.classList.remove('min'); fab.classList.remove('on'); lock(true); render(); };

        if (!isOffline() && (sessionStorage.getItem('bos_web') || isBot() || isAuth())) showWeb(sessionStorage.getItem('bos_web'));
        else lock(true);
        window.__bosIvs.push(setInterval(() => { if (isBot() || isAuth()) { if (!app.classList.contains('min')) showWeb(sessionStorage.getItem('bos_web') || ''); updFab(); } else if (app.classList.contains('min')) updFab(); }, 900));

        function goTab(id) {
            tab = id; hap('tick'); playSnd('click');
            $('ht').textContent = TT[id];
            root.querySelectorAll('#dk button').forEach(b => b.classList.toggle('on', b.dataset.p === id));
            root.querySelectorAll('.pg').forEach(p => p.classList.toggle('on', p.id === 'p-' + id));
            render();
        }
        root.querySelectorAll('#dk button').forEach(b => b.onclick = () => goTab(b.dataset.p));
        root.querySelectorAll('#qb button').forEach(b => b.onclick = () => { sQ = b.dataset.q; hap('tick'); render(); });

        const openWeb = (u, md) => { hap('tick'); clSh(); showWeb(md || 'w'); if (u) window.BilimNative?.loadUrl ? window.BilimNative.loadUrl(u) : (location.href = u); };
        window.__bosRet = md => { sD = String(todayDow()); openApp(); if (md === 'l') { goTab('sched'); toast(`Уроков: ${countLessons()}`); } else toast('Оценки обновлены'); };
        fab.onclick = openApp;
        window.__bosBack = () => { if (shBg.classList.contains('on')) { clSh(); return true; } if (app.classList.contains('min')) return false; if (tab !== 'home') { goTab('home'); return true; } return false; };

        $('bs').onclick = async () => {
            hap('tap');
            if (isOffline()) return openWeb('https://www.bilimclass.kz/2026/summary-estimates?type=current', 'm');
            const us = window.__bosS.urls || [];
            if (!us.length) return openWeb(base() + '/summary-estimates?type=current', 'm');
            toast('Обновляем...');
            const h = window.__bosAuth ? { Authorization: window.__bosAuth } : {};
            let ok = 0, unauth = false;
            await Promise.all(us.map(u => fetch(u, { credentials: 'include', headers: h }).then(r => { if (r.ok) ok++; else if (r.status === 401 || r.status === 403) unauth = true; }).catch(() => {})));
            if (unauth && !ok) { toast('Нужен вход в аккаунт'); openWeb(base() + '/summary-estimates?type=current', 'm'); }
            else { toast(ok ? 'Данные обновлены ✓' : 'Нет сети'); render(); }
        };

        const evalTotal = (fP, sP, cP) => {
            if (cP != null) {
                let w = 0.5, sum = cP * 0.5;
                if (fP != null) { sum += fP * 0.25; w += 0.25; }
                if (sP != null) { sum += sP * 0.25; w += 0.25; }
                return sum / w;
            }
            if (fP != null && sP != null) return (fP + sP) / 2;
            return fP ?? sP ?? null;
        };

        function calcQuarter(qNum) {
            const S = window.__bosS, mp = {};
            Object.values(S.sub || {}).forEach(s => mp[s.id] = { ...s, fo: [], sor: [], soch: [] });
            const all = [];
            Object.values(S.mk || {}).forEach(r => {
                const dt = r.__dt || r.date || r.formattedScore?.date || r.sor?.date || r.soch?.date || '', rQ = r.__q || qOf(dt);
                [['fo', r.formattedScore], ['sor', r.sor], ['soch', r.soch]].forEach(([t, o]) => {
                    if (!o || o.mark == null || !o.subjectId) return;
                    const sid = String(o.subjectId);
                    if (!mp[sid]) mp[sid] = { id: sid, name: S.sub[sid]?.name || ('Предмет ' + sid), pt: 'quarter', st: 'mark', sL: [], cL: [], fo: [], sor: [], soch: [] };
                    const mD = o.date || dt, q = rQ || qOf(mD);
                    const e = { t, q, m: +o.mark, mx: +(o.markMax || 10), raw: kzDate(mD) || String(mD || ''), d: fmtD(mD), sn: S.sub[sid]?.name || mp[sid].name, sid };
                    all.push(e);
                    if (!qNum || q === qNum) mp[sid][t].push(e);
                });
            });
            const list = Object.values(mp).map(s => {
                const sm = a => [a.reduce((x, y) => x + y.m, 0), a.reduce((x, y) => x + y.mx, 0)];
                const [fG, fM] = sm(s.fo), [sG, sM] = sm(s.sor), [cG, cM] = sm(s.soch);
                const fP = fM ? fG / fM * 100 : null, sP = sM ? sG / sM * 100 : null, cP = cM ? cG / cM * 100 : null;
                const pct = s.st === 'credit' ? null : evalTotal(fP, sP, cP);
                const mk = pct == null ? null : (pct >= 84.5 ? 5 : pct >= 64.5 ? 4 : pct >= 39.5 ? 3 : 2);
                const to5 = (pct != null && pct < 84.5) ? +(84.5 - pct).toFixed(1) : 999;
                return { ...s, fG, fM, fP, sG, sM, sP, cG, cM, cP, pct, mk, to5 };
            });
            all.sort((a, b) => b.raw.localeCompare(a.raw));
            return { list, all };
        }

        function getGrades(qS) {
            if (qS === 'all') {
                const full = calcQuarter(0), qRes = [1, 2, 3, 4].map(n => calcQuarter(n));
                full.list.forEach(s => {
                    const qMks = qRes.map(qr => qr.list.find(x => x.id === s.id)?.mk).filter(v => v != null);
                    const qPcts = qRes.map(qr => qr.list.find(x => x.id === s.id)?.pct).filter(v => v != null);
                    if (qPcts.length) s.pct = qPcts.reduce((a, b) => a + b, 0) / qPcts.length;
                    if (qMks.length) s.mk = s.st === 'credit' ? null : Math.round(qMks.reduce((a, b) => a + b, 0) / qMks.length);
                    s.to5 = 999;
                });
                return full;
            }
            return calcQuarter(+qS);
        }

        const ttCompactJson = () => {
            const out = {};
            for (let d = 1; d <= 6; d++) { const a = lsOf(d); if (a.length) out[d] = a.map(x => ({ st: x.st, en: x.en, nm: x.nm, rm: x.rm || '' })); }
            return JSON.stringify(out);
        };

        function getLive() {
            const k = kz(), dw = k.getUTCDay(), nm = k.getUTCHours() * 60 + k.getUTCMinutes(), ls = (dw >= 1 && dw <= 6) ? lsOf(dw) : [];
            let nd = (dw === 0 || dw === 6) ? 1 : dw + 1;
            for (let step = 1; step <= 7; step++) {
                const cand = (dw + step) % 7;
                if (cand >= 1 && cand <= 6 && lsOf(cand).length) { nd = cand; break; }
            }
            for (let i = 0; i < ls.length; i++) {
                const l = ls[i], s = t2m(l.st), e = t2m(l.en);
                if (nm >= s && nm < e) return { m: 'now', dw, l, rem: ls.slice(i + 1), lf: e - nm, pc: Math.round((nm - s) / Math.max(1, e - s) * 100), nd, nls: lsOf(nd), tls: ls };
                if (nm < s) return { m: 'wait', dw, l, rem: ls.slice(i + 1), lf: s - nm, f: i === 0, nd, nls: lsOf(nd), tls: ls };
            }
            return { m: 'done', dw, nd, nls: lsOf(nd), tls: ls };
        }

        let lastW = '', lastN = '';
        function updLive(force) {
            const lv = getLive();
            let tx = `BilimOS ${VER}`, dt = 'var(--ac)';
            if (focRun) { tx = `Фокус • ${fmtSec(focLeft)}`; dt = 'var(--or)'; }
            else if (lv.m === 'now') { tx = `${lv.l.nm.slice(0, 15)} • ост. ${lv.lf}м`; dt = 'var(--gr)'; }
            else if (lv.m === 'wait') { tx = `${lv.f ? 'До урока' : 'Перемена'} • ${lv.lf}м`; }
            if (iMsg) { tx = iMsg; dt = 'var(--gr)'; }
            if ($('it').textContent !== tx) $('it').textContent = tx;
            $('isl').firstElementChild.style.background = dt;

            if (CFG.notif && (lv.m === 'now' || lv.m === 'wait')) {
                const nt = lv.m === 'now' ? `${lv.l.nm} • ост. ${lv.lf} мин` : `${lv.f ? 'Скоро' : 'Перемена'}: ${lv.l.nm} через ${lv.lf} мин`;
                const ns = lv.m === 'now' ? `${lv.l.st}–${lv.l.en}${lv.l.rm ? ' • Каб. ' + lv.l.rm : ''}` : `Начало в ${lv.l.st}${lv.l.rm ? ' • Каб. ' + lv.l.rm : ''}`;
                if (nt + ns !== lastN) { lastN = nt + ns; window.BilimNative?.setNotif?.(nt, ns); }
            } else if (lastN || !CFG.notif) {
                lastN = ''; window.BilimNative?.clearNotif?.();
            }

            const ttJ = ttCompactJson(), qL = sQ === 'all' ? 'ГОД' : sQ + ' ЧЕТВЕРТЬ';
            const wk = [ttJ, lastSt.avg, lastSt.c5, lastSt.c4, lastSt.gpa, qL, CFG.wStyle, CFG.ac, CFG.wAvg].join('|');
            if (force || wk !== lastW) {
                lastW = wk;
                window.BilimNative?.syncWidget?.(ttJ, lastSt.avg, lastSt.c5, lastSt.c4, lastSt.gpa, qL, CFG.wStyle, CFG.ac, !!CFG.wAvg);
            }
        }
        window.__bosResume = () => { updLive(true); if (tab === 'home' || tab === 'sched') render(); };

        const gCol = (m, mx = 10) => { const r = mx ? m / mx : 0; return r >= .85 ? 'var(--gr)' : r >= .65 ? 'var(--ac)' : r >= .4 ? 'var(--or)' : 'var(--rd)'; };
        const mkBg = mk => mk === 5 ? 'rgba(16,185,129,.18);color:var(--gr)' : mk === 4 ? 'rgba(59,130,246,.18);color:var(--ac)' : mk === 3 ? 'rgba(245,158,11,.18);color:var(--or)' : 'rgba(239,68,68,.18);color:var(--rd)';

        function openSubj(s) {
            let fo = s.fo.map(x => ({ ...x })), sr = s.sG, sM = s.sM || 15, hS = s.sM > 0, sc = s.cG, cM = s.cM || (s.pt === 'halfyear' ? 0 : 25), hC = s.cM > 0;
            opSh(`<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px"><b style="font-size:19px">${esc(s.name)}</b><button class="cb" id="sx">✕</button></div>
                <div class="cd"><div id="spct" style="font-size:32px;font-weight:900">0%</div><div id="sn5" style="font-size:12px;color:var(--gr);font-weight:700"></div></div>
                <div class="cd">
                    <div id="sfo" style="margin-bottom:8px"></div>
                    <div style="display:grid;grid-template-columns:repeat(5,1fr);gap:5px;margin-bottom:12px">${[10, 9, 8, 7, 6].map(n => `<button class="b2" data-ad="${n}">+${n}</button>`).join('')}</div>
                    <div style="display:flex;justify-content:space-between;align-items:center;font-size:12px"><span>БЖБ <button class="tg" id="tsr" style="border:0;cursor:pointer">${hS ? 'Вкл' : 'Выкл'}</button> <button class="tg" id="msr" style="border:0;cursor:pointer">макс: ${sM}</button></span><b id="ssv"></b></div>
                    <input type="range" id="rsr" min="0" max="${sM}" value="${hS ? sr : 0}" style="width:100%;margin-bottom:10px">
                    ${cM ? `<div style="display:flex;justify-content:space-between;align-items:center;font-size:12px"><span>ТЖБ <button class="tg" id="tsc" style="border:0;cursor:pointer">${hC ? 'Вкл' : 'Выкл'}</button> <button class="tg" id="msc" style="border:0;cursor:pointer">макс: ${cM}</button></span><b id="scv"></b></div><input type="range" id="rsc" min="0" max="${cM}" value="${hC ? sc : 0}" style="width:100%">` : ''}
                </div>`);

            const drawChips = () => {
                $('sfo').innerHTML = fo.map((x, i) => `<span data-rm="${i}" class="ch" style="cursor:pointer">${x.m} ✕</span>`).join('') || '<span style="font-size:11px;color:var(--mu)">Нет ФО</span>';
                $('sfo').querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { fo.splice(+b.dataset.rm, 1); drawChips(); updSim(); });
            };
            const updSim = () => {
                const fG = fo.reduce((a, b) => a + b.m, 0), fM = fo.reduce((a, b) => a + b.mx, 0);
                const fP = fM ? fG / fM * 100 : null, sP = (hS && sM) ? sr / sM * 100 : null, cP = (hC && cM) ? sc / cM * 100 : null;
                const tt = evalTotal(fP, sP, cP) ?? 0, gr = tt >= 84.5 ? 5 : tt >= 64.5 ? 4 : tt >= 39.5 ? 3 : 2;
                let need = tt >= 84.5 ? 'Пятёрка уже выходит ✓' : 'Добавь оценки выше или подкрути БЖБ/ТЖБ';
                if (tt < 84.5) {
                    for (let t = 1; t <= 15; t++) {
                        if ((evalTotal((fG + t * 10) / (fM + t * 10) * 100, sP, cP) ?? 0) >= 84.5) { need = `До «5» нужно: ${t} шт. «10» ФО`; break; }
                    }
                }
                $('spct').textContent = `${tt.toFixed(1)}% (оценка ${gr})`;
                $('sn5').textContent = need;
                $('ssv').textContent = hS ? `${sr}/${sM}` : 'выкл';
                $('tsr').textContent = hS ? 'Вкл' : 'Выкл';
                $('msr').textContent = 'макс: ' + sM;
                $('rsr').max = sM;
                if ($('scv')) { $('scv').textContent = hC ? `${sc}/${cM}` : 'выкл'; $('tsc').textContent = hC ? 'Вкл' : 'Выкл'; $('msc').textContent = 'макс: ' + cM; $('rsc').max = cM; }
            };
            drawChips(); updSim();
            $('sx').onclick = clSh;
            $('sh').querySelectorAll('[data-ad]').forEach(b => b.onclick = () => { fo.push({ m: +b.dataset.ad, mx: 10 }); drawChips(); updSim(); });
            $('rsr').oninput = e => { hS = true; sr = +e.target.value; updSim(); };
            $('tsr').onclick = () => { hS = !hS; updSim(); };
            $('msr').onclick = () => { const opts = [10, 12, 15, 20, 25]; sM = opts[(opts.indexOf(sM) + 1) % opts.length]; sr = Math.min(sr, sM); $('rsr').value = sr; updSim(); };
            if ($('rsc')) {
                $('rsc').oninput = e => { hC = true; sc = +e.target.value; updSim(); };
                $('tsc').onclick = () => { hC = !hC; updSim(); };
                $('msc').onclick = () => { const opts = [20, 25, 30, 40]; cM = opts[(opts.indexOf(cM) + 1) % opts.length]; sc = Math.min(sc, cM); $('rsc').value = sc; updSim(); };
            }
        }

        function openLessonForm(list, ex) {
            const bells = getBells(CFG), dL = lsOf(sD);
            const dSt = ex ? ex.st : (bells[dL.length] || bells[0]), dEn = ex ? ex.en : addM(dSt, CFG.dur || 45);
            opSh(`<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px"><b style="font-size:18px">${ex ? 'Изменить урок' : 'Добавить урок'} (${DAYS[+sD]})</b><button class="cb" id="ax">✕</button></div>
                ${list.length ? `<select class="ip" id="asl" style="margin-bottom:8px"><option value="">— Выбрать предмет —</option>${list.map(x => `<option value="${esc(x.name)}">${esc(x.name)}</option>`).join('')}</select>` : ''}
                <input class="ip" id="anm" value="${esc(ex?.nm || '')}" placeholder="Название предмета" style="margin-bottom:8px">
                <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:7px;margin-bottom:12px"><input class="ip" id="ast" value="${esc(dSt)}"><input class="ip" id="aen" value="${esc(dEn)}"><input class="ip" id="arm" value="${esc(ex?.rm || '')}" placeholder="Каб."></div>
                <button class="bt" id="aok">Сохранить</button>`);
            $('ax').onclick = clSh;
            if ($('asl')) $('asl').onchange = e => { if (e.target.value) $('anm').value = e.target.value; };
            $('aok').onclick = () => {
                const nm = $('anm').value.trim(), st = parseHM($('ast').value) || dSt, en = parseHM($('aen').value) || addM(st, CFG.dur || 45), rm = $('arm').value.trim();
                if (!nm) return;
                window.__bosS.tt[sD] = window.__bosS.tt[sD] || {};
                if (ex && ex.st !== st) delete window.__bosS.tt[sD][ex.st];
                window.__bosS.tt[sD][st] = { st, en, num: ex?.num || (dL.length + 1), id: nm, nm, rm, man: true };
                SS('bos_v19', window.__bosS); clSh(); render(); updLive(true);
            };
        }

        function openBellsEditor() {
            const cur = (CFG.cBells && CFG.cBells.length ? CFG.cBells : SHIFTS.custom.t).slice(0, 8);
            opSh(`<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px"><b style="font-size:18px">Свои звонки</b><button class="cb" id="bx">✕</button></div>
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:12px">${cur.map((t, i) => `<div><div style="font-size:11px;color:var(--mu);margin-bottom:3px">${i + 1}-й урок</div><input class="ip" data-bi="${i}" value="${esc(t)}"></div>`).join('')}</div>
                <button class="bt" id="bsv">Сохранить и применить</button>`);
            $('bx').onclick = openSet;
            $('bsv').onclick = () => {
                const nw = [];
                $('sh').querySelectorAll('[data-bi]').forEach(el => nw.push(parseHM(el.value) || '08:30'));
                CFG.cBells = nw; CFG.shift = 'custom'; svCfg(); applyShiftAll(); clSh(); render(); updLive(true); toast('Звонки сохранены ✓');
            };
        }

        function openBackup() {
            const data = JSON.stringify({ s: window.__bosS, cfg: CFG, hw: LS('bos_hw9', []), pet: getPet() });
            opSh(`<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px"><b style="font-size:18px">Бэкап данных</b><button class="cb" id="bkx">✕</button></div>
                <button class="bt" id="bkc" style="margin-bottom:10px">Скопировать бэкап</button>
                <div class="sl"><span>Восстановить из кода</span></div>
                <textarea class="ip" id="bki" rows="4" placeholder="Вставь сюда скопированный бэкап..." style="margin-bottom:8px;resize:none"></textarea>
                <button class="b2" id="bkr" style="width:100%">Восстановить</button>`);
            $('bkx').onclick = openSet;
            $('bkc').onclick = () => {
                if (window.BilimNative?.copyText) window.BilimNative.copyText(data);
                else navigator.clipboard?.writeText?.(data);
                toast('Бэкап скопирован ✓');
            };
            $('bkr').onclick = () => {
                try {
                    const obj = JSON.parse($('bki').value.trim());
                    if (obj.s) { window.__bosS = obj.s; SS('bos_v19', obj.s); }
                    if (obj.cfg) { Object.assign(CFG, obj.cfg); svCfg(); }
                    if (obj.hw) SS('bos_hw9', obj.hw);
                    if (obj.pet) SS('bos_pet19', obj.pet);
                    applyStyle(); clSh(); render(); updLive(true); toast('Данные восстановлены ✓');
                } catch { toast('Неверный формат бэкапа'); }
            };
        }

        function openSet() {
            const hasW = !!window.BilimNative?.hasWidget?.();
            const sw = (id, t, on) => `<div id="${id}" style="display:flex;justify-content:space-between;align-items:center;padding:11px 0;border-bottom:1px solid var(--bd);cursor:pointer"><span style="font-size:13.5px;font-weight:700">${t}</span><div class="sw ${on ? 'on' : ''}"></div></div>`;
            opSh(`<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px"><b style="font-size:19px">Настройки ${VER}</b><button class="cb" id="sx">✕</button></div>
                <div class="cd"><button class="bt" id="spin">${hasW ? 'Обновить виджет' : 'Добавить виджет на экран'}</button></div>
                <div class="sl"><span>Тема приложения</span></div>
                <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-bottom:10px">${Object.entries(BGS).map(([k, v]) => `<div data-bg="${k}" style="background:${v.c};border:2px solid ${!bgData && CFG.bg === k ? 'var(--ac)' : v.bd};border-radius:12px;padding:9px 4px;text-align:center;cursor:pointer;font-size:11.5px;font-weight:800;color:${v.tx}">${v.n}</div>`).join('')}</div>
                <div class="sl"><span>Стиль виджета</span></div>
                <div style="display:grid;grid-template-columns:repeat(5,1fr);gap:5px;margin-bottom:10px">${Object.entries(WSTYLES).map(([k, v]) => `<button class="b2" data-ws="${k}" style="padding:8px 2px;font-size:10.5px;${CFG.wStyle === k ? 'border-color:var(--ac);color:var(--ac)' : ''}">${v}</button>`).join('')}</div>
                <div class="cd" style="display:flex;justify-content:space-between;padding:10px 14px">${ACS.map(c => `<span data-ac="${c}" style="width:28px;height:28px;border-radius:50%;background:${c};cursor:pointer;border:3px solid ${CFG.ac === c ? 'var(--tx)' : 'transparent'}"></span>`).join('')}</div>
                <div class="cd" style="display:flex;justify-content:space-between;align-items:center;padding:10px 14px"><span style="font-size:13px;font-weight:700">Урок / Звонки</span><div style="display:flex;gap:6px"><button class="b2" id="d40" style="${CFG.dur === 40 ? 'border-color:var(--ac);color:var(--ac)' : ''}">40м</button><button class="b2" id="d45" style="${CFG.dur !== 40 ? 'border-color:var(--ac);color:var(--ac)' : ''}">45м</button><button class="b2" id="sbel">Звонки</button></div></div>
                <div class="cd" style="padding:2px 14px">${sw('snt', 'Таймер урока в шторке', CFG.notif)}${sw('ssn', 'Звуки', CFG.snd)}${sw('shp', 'Вибрация', CFG.hap)}${sw('sw-av', 'Средний балл на виджете', CFG.wAvg)}</div>
                <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:7px"><label class="b2" style="text-align:center;cursor:pointer">+ Фон<input type="file" id="bgf" accept="image/*" style="display:none"></label><button class="b2" id="sbkp">Бэкап</button><button class="b2" id="swb">Сайт</button></div>`);

            $('sx').onclick = clSh;
            $('sbel').onclick = openBellsEditor;
            $('sbkp').onclick = openBackup;
            $('swb').onclick = () => openWeb(isOffline() ? 'https://www.bilimclass.kz/2026/summary-estimates?type=current' : null, 'w');
            $('spin').onclick = () => { updLive(true); hasW ? toast('Виджет обновлён') : window.BilimNative?.addWidget?.(); };
            $('sh').querySelectorAll('[data-bg]').forEach(e => e.onclick = () => { CFG.bg = e.dataset.bg; bgData = ''; setBg(''); svCfg(); applyStyle(); openSet(); });
            $('sh').querySelectorAll('[data-ws]').forEach(e => e.onclick = () => { CFG.wStyle = e.dataset.ws; svCfg(); updLive(true); openSet(); toast('Стиль виджета обновлён'); });
            $('sh').querySelectorAll('[data-ac]').forEach(e => e.onclick = () => { CFG.ac = e.dataset.ac; svCfg(); applyStyle(); updLive(true); openSet(); render(); });
            $('d40').onclick = () => { CFG.dur = 40; svCfg(); applyShiftAll(); updLive(true); openSet(); };
            $('d45').onclick = () => { CFG.dur = 45; svCfg(); applyShiftAll(); updLive(true); openSet(); };
            $('bgf').onchange = e => {
                const f = e.target.files?.[0]; if (!f) return;
                const r = new FileReader();
                r.onload = ev => {
                    const im = new Image();
                    im.onload = () => {
                        const c = document.createElement('canvas'), sc = Math.min(1, 720 / im.width);
                        c.width = im.width * sc; c.height = im.height * sc;
                        c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
                        bgData = c.toDataURL('image/jpeg', .75); setBg(bgData); applyStyle(); openSet();
                    };
                    im.src = ev.target.result;
                };
                r.readAsDataURL(f);
            };
            const bS = (id, fn) => { $(id).onclick = () => { fn(); svCfg(); applyStyle(); updLive(true); openSet(); }; };
            bS('snt', () => CFG.notif = !CFG.notif);
            bS('ssn', () => CFG.snd = !CFG.snd);
            bS('shp', () => CFG.hap = !CFG.hap);
            bS('sw-av', () => CFG.wAvg = !CFG.wAvg);
        }
        $('bc').onclick = openSet;

        function drawHw() {
            const box = $('hwbox'), hw = LS('bos_hw9', []);
            if (!box) return;
            box.innerHTML = hw.map((h, i) => `<div style="display:flex;align-items:center;justify-content:space-between;padding:8px 0;border-bottom:1px solid var(--bd)"><div data-ht="${i}" style="flex:1;cursor:pointer;opacity:${h.d ? .45 : 1};font-size:13px;font-weight:600;text-decoration:${h.d ? 'line-through' : 'none'}">${h.d ? '✓ ' : ''}${h.s ? `<span class="tg">${esc(h.s)}</span> ` : ''}${esc(h.t)}</div><button data-hd="${i}" style="background:0;border:0;color:var(--mu)">✕</button></div>`).join('') || '<div style="font-size:12px;color:var(--mu)">Заданий нет</div>';
            box.querySelectorAll('[data-ht]').forEach(e => e.onclick = () => { hw[+e.dataset.ht].d = !hw[+e.dataset.ht].d; SS('bos_hw9', hw); drawHw(); });
            box.querySelectorAll('[data-hd]').forEach(e => e.onclick = () => { hw.splice(+e.dataset.hd, 1); SS('bos_hw9', hw); drawHw(); });
        }

        function drawGradesList(list) {
            const box = $('g-list');
            if (!box) return;
            const ql = gQ.trim().toLowerCase();
            const arr = [...list].filter(s => !ql || s.name.toLowerCase().includes(ql)).sort((a, b) => a.to5 - b.to5 || (b.pct ?? -1) - (a.pct ?? -1));
            box.innerHTML = arr.map(s => `<div class="cd" data-tap="1" data-si="${s.id}" style="cursor:pointer">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:10px">
                    <div style="flex:1;min-width:0">
                        <div style="font-size:15px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(s.name)}</div>
                        <div style="margin-top:3px"><span class="tg">${s.pct != null ? s.pct.toFixed(1) + '%' : 'Нет баллов'}</span><span class="tg">БЖБ ${s.sor.length} • ТЖБ ${s.soch.length}</span>${s.to5 <= 5 ? `<span class="tg" style="color:var(--gr)">-${s.to5}% до 5</span>` : ''}</div>
                    </div>
                    <div class="pill" style="background:${s.mk ? mkBg(s.mk) : 'var(--s2);color:var(--mu)'}">${s.mk || '—'}</div>
                </div>
                ${s.pct != null ? `<div class="br"><i style="width:${Math.min(100, s.pct)}%;background:${sCol(s.name)}"></i></div>` : ''}
            </div>`).join('') || '<div class="cd" style="font-size:12.5px;color:var(--mu)">Ничего не найдено</div>';
            box.querySelectorAll('[data-si]').forEach(e => e.onclick = () => { const f = list.find(x => x.id === e.dataset.si); if (f) openSubj(f); });
        }

        function render() {
            root.querySelectorAll('#qb button').forEach(b => b.classList.toggle('on', b.dataset.q === sQ));
            const { list, all } = getGrades(sQ), grd = list.filter(s => s.pct != null);
            const avgNum = grd.length ? grd.reduce((a, b) => a + b.pct, 0) / grd.length : 0;
            const avg = grd.length ? avgNum.toFixed(1) + '%' : '—';
            const gpa = grd.length ? (grd.reduce((a, b) => a + (b.mk || 0), 0) / grd.length).toFixed(2) : '—';
            const c5 = grd.filter(s => s.mk === 5).length, c4 = grd.filter(s => s.mk === 4).length;
            lastSt = { avg, c5, c4, gpa };

            if (tab === 'home') {
                const lv = getLive(), qM = sQ === 'all' ? all : all.filter(m => m.q === +sQ), noM = !Object.keys(window.__bosS.mk || {}).length;
                const near5 = list.filter(s => s.to5 <= 5).sort((a, b) => a.to5 - b.to5).slice(0, 3);
                const risk = list.filter(s => s.pct != null && s.pct < 65).sort((a, b) => a.pct - b.pct).slice(0, 2);
                const hwOpen = LS('bos_hw9', []).filter(x => !x.d).length;
                const ringOff = 188.5 - (188.5 * Math.min(100, avgNum) / 100);

                let scBody = '';
                if (hDay === 'tom') {
                    scBody = lv.nls.length ? lv.nls.map((x, i) => `<div style="display:flex;justify-content:space-between;font-size:13px;padding:2px 0"><span><b>${i + 1}.</b> ${esc(x.nm)}</span><span style="color:var(--mu)">${x.st}</span></div>`).join('') : `<div style="font-size:12.5px;color:var(--mu)">На ${DAYS[lv.nd]} уроков нет</div>`;
                } else if (lv.m === 'now') {
                    scBody = `<div style="font-size:12px;font-weight:800;color:var(--gr)">ИДЁТ • ${lv.l.st}–${lv.l.en} • ост. ${lv.lf}м</div><div style="font-size:18px;font-weight:900;margin:3px 0">${esc(lv.l.nm)}</div><div class="br"><i style="width:${lv.pc}%;background:var(--gr)"></i></div>`;
                } else if (lv.m === 'wait') {
                    scBody = `<div style="font-size:12px;font-weight:800;color:var(--ac)">${lv.f ? 'ДО УРОКА' : 'ПЕРЕМЕНА'} • через ${lv.lf}м</div><div style="font-size:18px;font-weight:900;margin:3px 0">${esc(lv.l.nm)} (${lv.l.st})</div>`;
                } else if (lv.tls.length) {
                    scBody = `<div style="font-size:13px;font-weight:800;color:var(--gr)">Уроки на сегодня закончились 🎉</div>`;
                } else {
                    scBody = `<div style="font-size:13.5px;font-weight:800">Расписание не загружено — нажми чтобы открыть дневник</div>`;
                }

                $('p-home').innerHTML = `${isOffline() ? `<div class="cd" style="background:rgba(245,158,11,.15);border-color:var(--or);font-size:12.5px;font-weight:800;color:var(--or)">Оффлайн-режим • Показаны сохранённые данные</div>` : ''}
                    ${noM && !isOffline() ? `<div class="cd" style="background:var(--as);border-color:var(--ac)"><div style="font-size:14.5px;font-weight:900;margin-bottom:8px">Загрузи оценки с BilimClass</div><button class="bt" id="hgm">Открыть оценки на сайте</button></div>` : ''}
                    <div class="hr">
                        <div>
                            <div style="font-size:11px;font-weight:800;color:var(--ac)">${sQ === 'all' ? 'ГОДОВОЙ СРЕДНИЙ' : sQ + '-Я ЧЕТВЕРТЬ'}</div>
                            <div style="font-size:34px;font-weight:900;line-height:1.05;margin:4px 0">${avg}</div>
                            <div style="font-size:12px;color:var(--mu)">GPA <b style="color:var(--tx)">${gpa}</b> • «5»: <b style="color:var(--gr)">${c5}</b> • «4»: <b style="color:var(--ac)">${c4}</b></div>
                        </div>
                        <svg width="72" height="72" viewBox="0 0 72 72" style="flex-shrink:0">
                            <circle cx="36" cy="36" r="30" fill="none" stroke="var(--s3)" stroke-width="6"/>
                            <circle cx="36" cy="36" r="30" fill="none" stroke="var(--ac)" stroke-width="6" stroke-linecap="round" stroke-dasharray="188.5" stroke-dashoffset="${ringOff}" transform="rotate(-90 36 36)"/>
                            <text x="36" y="40" text-anchor="middle" fill="var(--tx)" font-size="13" font-weight="900">${grd.length ? Math.round(avgNum) + '%' : '—'}</text>
                        </svg>
                    </div>
                    <div class="bento">
                        <div class="cd" data-tap="1" id="hb-foc" style="cursor:pointer"><div style="font-size:11px;color:var(--mu);font-weight:700">ФОКУС</div><div style="font-size:15px;font-weight:900;margin-top:2px">${focRun ? fmtSec(focLeft) : 'Таймер ⏱'}</div></div>
                        <div class="cd" data-tap="1" id="hb-hw" style="cursor:pointer"><div style="font-size:11px;color:var(--mu);font-weight:700">ДОМАШКА</div><div style="font-size:15px;font-weight:900;margin-top:2px;color:${hwOpen ? 'var(--or)' : 'var(--gr)'}">${hwOpen ? hwOpen + ' активных' : 'Всё сделано ✓'}</div></div>
                    </div>
                    <div class="sg" style="margin-bottom:7px"><button class="${hDay === 'today' ? 'on' : ''}" id="htod">Сегодня (${DAYS[lv.dw]})</button><button class="${hDay === 'tom' ? 'on' : ''}" id="htom">Далее (${DAYS[lv.nd]})</button></div>
                    <div class="cd" data-tap="1" id="hsc" style="cursor:pointer">${scBody}</div>
                    ${near5.length ? `<div class="sl"><span>Почти пятёрка (≤5%)</span></div>` + near5.map(s => `<div class="cd" data-tap="1" data-n5="${s.id}" style="padding:11px 14px;display:flex;justify-content:space-between;align-items:center;border-left:4px solid var(--gr);cursor:pointer"><div><div style="font-size:13.5px;font-weight:800">${esc(s.name)}</div><div style="font-size:11px;color:var(--mu)">Сейчас ${s.pct.toFixed(1)}% • не хватает ${s.to5}%</div></div><span class="tg" style="color:var(--gr)">Симулятор →</span></div>`).join('') : ''}
                    ${risk.length ? `<div class="sl"><span>Зона риска (&lt;65%)</span></div>` + risk.map(s => `<div class="cd" data-tap="1" data-n5="${s.id}" style="padding:11px 14px;display:flex;justify-content:space-between;align-items:center;border-left:4px solid var(--rd);cursor:pointer"><div><div style="font-size:13.5px;font-weight:800">${esc(s.name)}</div><div style="font-size:11px;color:var(--mu)">Сейчас ${s.pct.toFixed(1)}%</div></div><span class="tg" style="color:var(--rd)">Подтянуть</span></div>`).join('') : ''}
                    <div class="sl"><span>Последние оценки</span></div>
                    ${qM.slice(0, 6).map(r => `<div class="cd" style="padding:11px 14px;display:flex;justify-content:space-between;align-items:center"><div><div style="font-size:13.5px;font-weight:700">${esc(r.sn)}</div><div style="font-size:11px;color:var(--mu)">${r.t === 'fo' ? 'ФО' : r.t === 'sor' ? 'БЖБ' : 'ТЖБ'} • ${r.d}</div></div><b style="color:${gCol(r.m, r.mx)};font-size:13px">${r.m}/${r.mx}</b></div>`).join('') || '<div class="cd" style="font-size:12.5px;color:var(--mu)">Оценок пока нет</div>'}`;

                if ($('hgm')) $('hgm').onclick = () => openWeb(base() + '/summary-estimates?type=current', 'm');
                $('hb-foc').onclick = openFocus;
                $('hb-hw').onclick = () => goTab('sched');
                $('htod').onclick = () => { hDay = 'today'; render(); };
                $('htom').onclick = () => { hDay = 'tom'; render(); };
                $('hsc').onclick = () => { if (!lv.tls.length && !lv.nls.length) openWeb(base() + '/diary', 'l'); else goTab('sched'); };
                $('p-home').querySelectorAll('[data-n5]').forEach(e => e.onclick = () => { const f = list.find(x => x.id === e.dataset.n5); if (f) openSubj(f); });
            }

            if (tab === 'sched') {
                const dL = lsOf(sD), lv = getLive(), curSh = SHIFTS[CFG.shift] || SHIFTS.s2_1400;
                $('p-sched').innerHTML = `<div class="cd" style="display:flex;justify-content:space-between;align-items:center;padding:11px 14px">
                        <b id="ssh" style="font-size:13.5px;color:var(--ac);cursor:pointer">${curSh.n} ▾</b>
                        <div style="display:flex;gap:6px"><button class="b2" id="sad">+ Урок</button><button class="b2" id="sre" style="color:var(--ac)">Загрузить</button></div>
                    </div>
                    <div class="sg">${[1, 2, 3, 4, 5, 6].map(d => `<button class="${sD == d ? 'on' : ''}" data-d="${d}">${DAYS[d]}</button>`).join('')}</div>
                    ${dL.map((l, i) => {
                        const isNow = (lv.m === 'now' && String(lv.dw) === sD && lv.l.st === l.st);
                        return `<div class="cd" data-tap="1" data-li="${i}" style="display:flex;align-items:center;gap:12px;border-left:4px solid ${isNow ? 'var(--gr)' : sCol(l.nm)};cursor:pointer">
                            <div style="width:46px;text-align:center"><div style="font-size:13px;font-weight:800;color:${isNow ? 'var(--gr)' : 'var(--tx)'}">${l.st}</div><div style="font-size:10px;color:var(--mu)">${l.en}</div></div>
                            <div style="flex:1;min-width:0"><div style="font-size:14px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${i + 1}. ${esc(l.nm)}</div><div style="font-size:11px;color:var(--mu)">${l.rm ? 'Каб. ' + esc(l.rm) : CFG.dur + ' мин'}</div></div>
                        </div>`;
                    }).join('') || `<div class="cd" style="text-align:center;padding:18px"><div style="font-size:13.5px;font-weight:800;margin-bottom:8px">На ${DAYS[+sD]} уроков нет</div><button class="bt" id="sca">Загрузить из дневника</button></div>`}
                    <div class="sl"><span>Домашка</span></div>
                    <div class="cd">
                        ${list.length ? `<select class="ip" id="hws" style="margin-bottom:7px"><option value="">Без предмета</option>${list.map(x => `<option value="${esc(x.name)}">${esc(x.name)}</option>`).join('')}</select>` : ''}
                        <div style="display:flex;gap:7px;margin-bottom:8px"><input class="ip" id="hwi" placeholder="Записать ДЗ..."><button class="bt" id="hwa" style="width:52px">+</button></div>
                        <div id="hwbox"></div>
                    </div>`;
                drawHw();

                $('ssh').onclick = () => {
                    const ks = Object.keys(SHIFTS);
                    CFG.shift = ks[(ks.indexOf(CFG.shift || 's2_1400') + 1) % ks.length];
                    svCfg(); applyShiftAll(); toast('Смена: ' + SHIFTS[CFG.shift].n); render(); updLive(true);
                };
                $('sad').onclick = () => openLessonForm(list, null);
                $('sre').onclick = () => openWeb(base() + '/diary', 'l');
                if ($('sca')) $('sca').onclick = () => openWeb(base() + '/diary', 'l');
                $('p-sched').querySelectorAll('[data-d]').forEach(b => b.onclick = () => { sD = b.dataset.d; render(); });
                $('p-sched').querySelectorAll('[data-li]').forEach(e => e.onclick = () => {
                    const l = dL[+e.dataset.li];
                    opSh(`<div style="font-size:18px;font-weight:900;margin-bottom:4px">${esc(l.nm)}</div><div style="font-size:12px;color:var(--mu);margin-bottom:12px">${DAYS[+sD]} • ${l.st}–${l.en}</div>
                        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><button class="bt" id="led">Изменить</button><button class="b2" id="ldl" style="color:var(--rd)">Удалить</button></div>`);
                    $('led').onclick = () => openLessonForm(list, l);
                    $('ldl').onclick = () => { delete window.__bosS.tt[sD][l.st]; SS('bos_v19', window.__bosS); clSh(); render(); updLive(true); };
                });
                const addHw = () => {
                    const inp = $('hwi'), v = inp.value.trim(); if (!v) return;
                    const subj = $('hws') ? $('hws').value : '';
                    const hw = LS('bos_hw9', []); hw.unshift({ t: v, s: subj, d: false }); SS('bos_hw9', hw);
                    inp.value = ''; drawHw(); inp.focus();
                };
                $('hwa').onclick = addHw; $('hwi').onkeydown = e => { if (e.key === 'Enter') addHw(); };
            }

            if (tab === 'grades') {
                if (!$('gq')) {
                    $('p-grades').innerHTML = `<input class="ip" id="gq" value="${esc(gQ)}" placeholder="Поиск предмета..." style="margin-bottom:10px"><div id="g-list"></div>`;
                    $('gq').oninput = e => { gQ = e.target.value; drawGradesList(getGrades(sQ).list); };
                }
                drawGradesList(list);
            }

            if (tab === 'pet') {
                const p = getPet(), nx = p.lv * 100, canDaily = p.daily !== tKey();
                const hats = { v: '😎', c: '👑', h: '🎧', cap: '🧢', bolt: '⚡' };
                const evo = p.h < 35 ? '😿' : p.lv >= 10 ? '🐉' : p.lv >= 6 ? '🐺' : p.lv >= 3 ? '🦊' : '🐣';
                const feed = (k, hA, xA) => {
                    if (!p.tr[k]) { toast('Получай 10-ки и БЖБ для угощений!'); return; }
                    p.tr[k]--; p.h = Math.min(100, p.h + hA); p.xp += xA; p.lastT = Date.now();
                    while (p.xp >= p.lv * 100) { p.xp -= p.lv * 100; p.lv++; toast(`Новый уровень: ${p.lv}! 🎉`); }
                    playSnd('coin'); hap('ok'); SS('bos_pet19', p); render();
                };
                const shop = [{ id: 'v', n: 'Очки 😎', c: 30 }, { id: 'cap', n: 'Кепка 🧢', c: 35 }, { id: 'h', n: 'Уши 🎧', c: 45 }, { id: 'c', n: 'Корона 👑', c: 60 }, { id: 'bolt', n: 'Молния ⚡', c: 80 }];
                $('p-pet').innerHTML = `<div class="cd" style="text-align:center">
                        <div style="display:flex;justify-content:space-between;font-size:12px;font-weight:800;margin-bottom:4px"><span>LVL ${p.lv} • ⏱ ${p.focusCnt || 0}</span><span style="color:var(--or)">🪙 ${p.c}</span></div>
                        <div class="pet-box">${p.g && hats[p.g] ? `<span class="pet-hat">${hats[p.g]}</span>` : ''}<span>${evo}</span></div>
                        <div id="pnm" style="font-size:18px;font-weight:900;margin-bottom:4px;cursor:pointer">${esc(p.n)} ✎</div>
                        <div style="font-size:11.5px;color:var(--mu)">Сытость ${p.h}% • XP ${p.xp}/${nx}</div>
                        <div class="br"><i style="width:${p.h}%;background:${p.h > 40 ? 'var(--gr)' : 'var(--or)'}"></i></div>
                    </div>
                    <button class="bt" id="pdaily" style="margin-bottom:10px;${canDaily ? '' : 'opacity:.5'}">${canDaily ? 'Забрать бонус (+20 🪙 и Крекер)' : 'Бонус на сегодня взят ✓'}</button>
                    <div class="sl"><span>Покормить (награды за 10 / БЖБ / ТЖБ)</span></div>
                    <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:7px;margin-bottom:10px"><button class="b2" id="fk">Крекер ×${p.tr.k}</button><button class="b2" id="fb">Кость ×${p.tr.b}</button><button class="b2" id="fs">Стейк ×${p.tr.s}</button></div>
                    <div class="sl"><span>Магазин и гардероб</span></div>
                    <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:7px">${shop.map(it => {
                        const own = p.owned.includes(it.id), eq = p.g === it.id;
                        return `<button class="b2" data-gr="${it.id}" data-cost="${it.c}" style="${eq ? 'border-color:var(--ac);color:var(--ac)' : ''}">${it.n}<br><small style="color:var(--mu)">${eq ? 'Надето' : own ? 'Надеть' : it.c + ' 🪙'}</small></button>`;
                    }).join('')}</div>`;
                $('pnm').onclick = () => {
                    opSh(`<b style="font-size:18px">Имя питомца</b><input class="ip" id="pni" value="${esc(p.n)}" style="margin:10px 0"><button class="bt" id="pns">Сохранить</button>`);
                    $('pns').onclick = () => { const v = $('pni').value.trim(); if (v) { p.n = v; SS('bos_pet19', p); clSh(); render(); } };
                };
                $('fk').onclick = () => feed('k', 15, 20);
                $('fb').onclick = () => feed('b', 30, 45);
                $('fs').onclick = () => feed('s', 50, 85);
                $('pdaily').onclick = () => { if (!canDaily) return; p.daily = tKey(); p.c += 20; p.tr.k++; playSnd('coin'); hap('ok'); SS('bos_pet19', p); toast('+20 🪙 и Крекер'); render(); };
                $('p-pet').querySelectorAll('[data-gr]').forEach(b => b.onclick = () => {
                    const g = b.dataset.gr, c = +b.dataset.cost;
                    if (p.g === g) { p.g = 'auto'; SS('bos_pet19', p); render(); return; }
                    if (!p.owned.includes(g)) {
                        if (p.c < c) { toast('Мало монет'); return; }
                        p.c -= c; p.owned.push(g); playSnd('coin');
                    }
                    p.g = g; SS('bos_pet19', p); toast('Надето ✓'); render();
                });
            }
            updLive(false);
        }

        window.__bosData = (gm, gl, gc) => {
            updFab();
            if (gc > 0) { playSnd('coin'); toast(`Награда за оценки: +${gc} 🪙!`); }
            render();
        };
        render();
        askShiftIfNeeded();
        window.__bosIvs.push(setInterval(() => updLive(false), 15000));
    }

    if (document.body) mount();
    else window.addEventListener('DOMContentLoaded', mount, { once: true });
})();
