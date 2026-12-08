(function () {
    'use strict';
    const VER = '4.0 // Prism Bento';
    const LS = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v ?? d; } catch { return d; } };
    const SS = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
    const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const toArr = v => Array.isArray(v) ? v.filter(Boolean) : Object.values(v || {}).filter(Boolean);

    const SHIFTS = {
        s1_800:  { n: '1 смена (08:00)', t: ['08:00', '08:50', '09:40', '10:35', '11:25', '12:15', '13:05', '13:55'] },
        s1_830:  { n: '1 смена (08:30)', t: ['08:30', '09:20', '10:15', '11:10', '12:05', '13:00', '13:55', '14:50'] },
        s2_1400: { n: '2 смена (14:00)', t: ['14:00', '14:50', '15:40', '16:35', '17:25', '18:15', '19:05', '19:55'] },
        custom:  { n: 'Свои звонки',     t: ['08:30', '09:20', '10:10', '11:05', '12:00', '12:55', '13:50', '14:40'] }
    };

    const idb = (m, fn) => new Promise(res => {
        try {
            const rq = indexedDB.open('bos_media', 1);
            rq.onupgradeneeded = () => { if (!rq.result.objectStoreNames.contains('kv')) rq.result.createObjectStore('kv'); };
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

    const curYearMatch = location.pathname.match(/^\/(\d{4})(?:\/|$)/);
    if (curYearMatch) SS('bos_yr', curYearMatch[1]);
    const savedYear = () => String(LS('bos_yr', '2026') || '2026');
    const base = () => 'https://www.bilimclass.kz/' + ((location.pathname.match(/^\/(\d{4})/) || [])[1] || savedYear());

    const kzDate = s => {
        if (!s) return '';
        if (typeof s === 'number') return new Date(s + 18e6).toISOString().slice(0, 10);
        const x = String(s).trim();
        const dm = x.match(/^(\d{1,2})[\.\/](\d{1,2})[\.\/](\d{4})/);
        if (dm) return `${dm[3]}-${dm[2].padStart(2, '0')}-${dm[1].padStart(2, '0')}`;
        const ym = x.match(/^(\d{4})[-\/](\d{2})[-\/](\d{2})(?:$|[T\s](?!.*Z))/);
        if (ym) return `${ym[1]}-${ym[2]}-${ym[3]}`;
        if (/^\d{4}-\d{2}-\d{2}T/.test(x)) {
            const d = new Date(x);
            return isNaN(d.getTime()) ? '' : new Date(d.getTime() + 18e6).toISOString().slice(0, 10);
        }
        return '';
    };
    const toDow = (s, allowShort = false) => {
        if (s == null) return -1;
        const low = String(s).trim().toLowerCase();
        const full = {
            monday: 1, понедельник: 1, 'дүйсенбі': 1, tuesday: 2, вторник: 2, 'сейсенбі': 2,
            wednesday: 3, среда: 3, 'сәрсенбі': 3, thursday: 4, четверг: 4, 'бейсенбі': 4,
            friday: 5, пятница: 5, 'жұма': 5, saturday: 6, суббота: 6, 'сенбі': 6
        };
        if (full[low]) return full[low];
        if (allowShort) {
            const sh = { mon: 1, пн: 1, дс: 1, tue: 2, вт: 2, сс: 2, wed: 3, ср: 3, thu: 4, чт: 4, бс: 4, fri: 5, пт: 5, жм: 5, sat: 6, сб: 6, сн: 6 };
            if (sh[low]) return sh[low];
        }
        const kd = kzDate(s);
        if (!kd) return -1;
        const [y, m, d] = kd.split('-').map(Number);
        return new Date(Date.UTC(y, m - 1, d, 12)).getUTCDay();
    };
    const dateDiffDays = kd => {
        if (!kd) return 9999;
        const [y, m, d] = kd.split('-').map(Number);
        const now = new Date(Date.now() + 18e6);
        const todayMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 12);
        return Math.round((Date.UTC(y, m - 1, d, 12) - todayMs) / 864e5);
    };
    const dateDistDays = kd => Math.abs(dateDiffDays(kd));
    const parseHM = v => {
        const m = String(v || '').match(/(\d{1,2}):(\d{2})/);
        if (!m) return '';
        const h = +m[1], n = +m[2];
        return (h <= 23 && n <= 59) ? String(h).padStart(2, '0') + ':' + String(n).padStart(2, '0') : '';
    };
    const t2m = s => { const [h, m] = (parseHM(s) || '00:00').split(':').map(Number); return h * 60 + m; };
    const addM = (t, m) => {
        const [h, n] = (parseHM(t) || '08:30').split(':').map(Number);
        const x = ((h * 60 + n + m) % 1440 + 1440) % 1440;
        return String(Math.floor(x / 60)).padStart(2, '0') + ':' + String(x % 60).padStart(2, '0');
    };
    const isDateKey = s => /^(\d{4}[-\/]\d{2}[-\/]\d{2}|\d{1,2}[\.\/]\d{1,2}[\.\/]\d{4})/.test(String(s || '').trim());
    const qOf = (ds, u = '') => {
        const q = String(u).match(/[?&](?:quarter|quarterNumber|period)=([1-4])/i);
        if (q) return +q[1];
        const kd = kzDate(ds);
        if (!kd) return 0;
        const [, m, d] = kd.split('-').map(Number);
        if (m === 9 || m === 10) return 1;
        if (m === 11 || m === 12) return 2;
        if (m === 1 || m === 2 || (m === 3 && d <= 24)) return 3;
        return (m >= 3 && m <= 6) ? 4 : 0;
    };
    const curQNow = () => qOf(new Date().toISOString()) || 4;
    const workKind = sc => {
        if (sc?.isSoch) return 'soch';
        if (sc?.isSor) return 'sor';
        const t = String(sc?.type || sc?.workType || sc?.markType || '').toLowerCase();
        return (t.includes('soch') || t.includes('тжб') || t.includes('соч')) ? 'soch'
            : (t.includes('sor') || t.includes('бжб') || t.includes('сор')) ? 'sor' : '';
    };
    const isLessonObj = n => n && typeof n === 'object' && !('schedules' in n) && !('formattedScore' in n) && (
        'lessonNumber' in n || 'lesson_number' in n || 'timeStart' in n || 'startTime' in n ||
        'start_time' in n || 'beginTime' in n || 'cabinet' in n || 'room' in n || 'classroom' in n ||
        'subjectId' in n || 'subject_id' in n || 'subject' in n || 'teacher' in n || 'teacherName' in n
    );
    const pickLoc = o => {
        if (!o) return '';
        if (typeof o === 'string') return o.trim();
        if (typeof o !== 'object') return '';
        return String(o.nameRu || o.nameKz || o.name || o.ru || o.kz || o.en || o.titleRu || o.titleKz || o.title || o.shortName || '').trim();
    };
    const pickName = (n, inList = false) => {
        if (!n || typeof n !== 'object' || 'schedules' in n || 'formattedScore' in n) return '';
        const direct = pickLoc(n.subject) || pickLoc(n.discipline)
            || n.subjectName || n.subject_name || n.subjectNameRu || n.subjectNameKz || n.subjectTitle || n.disciplineName || '';
        if (direct && typeof direct === 'string') return direct.trim();
        if (inList || isLessonObj(n)) {
            const fb = n.nameRu || n.nameKz || n.name || n.titleRu || n.titleKz || n.title || n.lessonName || '';
            if (fb && typeof fb === 'string' && fb.length > 1 && fb.length < 75 && !/^\d+$/.test(fb.trim())) return fb.trim();
        }
        return '';
    };
    const getBells = cfg => (cfg.shift === 'custom' && Array.isArray(cfg.cBells) && cfg.cBells.length)
        ? cfg.cBells : (SHIFTS[cfg.shift] || SHIFTS.s2_1400).t;

    const getPet = () => {
        const p = Object.assign(
            { n: 'Пиксель', xp: 0, lv: 1, h: 85, c: 30, g: 'auto', owned: [], daily: '', lastT: Date.now(), tr: { k: 1, b: 0, s: 0 }, seen: [], foc: 0 },
            LS('bos_pet21', LS('bos_pet20', LS('bos_pet19', {})))
        );
        if (!Array.isArray(p.owned)) p.owned = [];
        if (!Array.isArray(p.seen)) p.seen = [];
        if (!p.tr || typeof p.tr !== 'object') p.tr = { k: 1, b: 0, s: 0 };
        const hrs = Math.floor((Date.now() - (p.lastT || Date.now())) / 36e5);
        if (hrs > 0) {
            p.h = Math.max(15, p.h - hrs * 2);
            p.lastT = Date.now();
            SS('bos_pet21', p);
        }
        return p;
    };
    const rewardPet = (k, r) => {
        const p = getPet();
        if (p.seen.includes(k)) return 0;
        let g = 0;
        if (r.formattedScore && +r.formattedScore.mark >= (+(r.formattedScore.markMax || 10))) { p.tr.k++; p.c += 10; g += 10; }
        if (r.sor?.mark != null && (+r.sor.mark / Math.max(1, +(r.sor.markMax || 10))) >= 0.85) { p.tr.b++; p.c += 25; g += 25; }
        if (r.soch?.mark != null && (+r.soch.mark / Math.max(1, +(r.soch.markMax || 20))) >= 0.85) { p.tr.s++; p.c += 50; g += 50; }
        p.seen.push(k);
        if (p.seen.length > 400) p.seen.shift();
        SS('bos_pet21', p);
        return g;
    };

    // --- NETWORK & DATA INTERCEPTION ENGINE ---
    if (!window.__bosH40) {
        window.__bosH40 = true;
        window.__bosAuth = null;
        window.__bosLog = [];
        const seenUrlT = {};
        const normalizeStore = raw => {
            const s = Object.assign({ sub: {}, mk: {}, meta: {}, tt: {}, ttDate: {}, urls: [] }, raw && typeof raw === 'object' ? raw : {});
            ['sub', 'mk', 'meta', 'tt', 'ttDate'].forEach(k => { if (!s[k] || typeof s[k] !== 'object' || Array.isArray(s[k])) s[k] = {}; });
            if (!Array.isArray(s.urls)) s.urls = [];
            return s;
        };
        window.__bosNormalizeStore = normalizeStore;
        window.__bosS = normalizeStore(LS('bos_v21', LS('bos_v20', {})));

        const pushLog = (u, info) => {
            const cleanU = String(u || 'dom').replace(/^https?:\/\/[^/]+/, '');
            if (window.__bosLog[0]?.u === cleanU && window.__bosLog[0]?.info === info) return;
            window.__bosLog.unshift({ t: new Date().toTimeString().slice(0, 8), u: cleanU, info });
            if (window.__bosLog.length > 30) window.__bosLog.pop();
        };

        const replaceDayClean = (dw, list, srcDate, isDom = false) => {
            const S = window.__bosS;
            const prev = toArr(S.tt[dw]);
            const prevAuto = prev.filter(x => !x.man);
            if (isDom && prevAuto.length >= list.length) return 0;
            if (srcDate && S.ttDate[dw] && S.ttDate[dw] !== srcDate) {
                if (dateDistDays(srcDate) > dateDistDays(S.ttDate[dw]) && prevAuto.length >= 2) return 0;
            }
            const manuals = prev.filter(x => x.man);
            const seen = new Set(), out = [];
            list.sort((a, b) => (a.num || 99) - (b.num || 99) || t2m(a.st) - t2m(b.st));
            list.forEach((l, i) => {
                const key = `${l.st}|${l.nm.toLowerCase()}`;
                if (seen.has(key)) return;
                seen.add(key);
                out.push({ ...l, uid: `a_${dw}_${i}_${l.st}` });
            });
            manuals.forEach(m => out.push(m));
            out.sort((a, b) => t2m(a.st) - t2m(b.st) || (a.num || 99) - (b.num || 99));
            S.tt[dw] = out;
            if (srcDate) S.ttDate[dw] = srcDate;
            return out.filter(x => !x.man).length;
        };

        const loadedDaysCount = () => [1, 2, 3, 4, 5, 6].filter(d => toArr(window.__bosS.tt[d]).length > 0).length;

        let svT = null, rtT = null, gM = false, gL = 0, gC = 0;
        const flush = (m, lCnt, coins) => {
            if (m) gM = true;
            gL += lCnt;
            gC += coins;
            clearTimeout(svT);
            svT = setTimeout(() => {
                SS('bos_v21', window.__bosS);
                const gm = gM, gl = gL, gc = gC;
                gM = false; gL = 0; gC = 0;
                window.__bosData?.(gm, gl > 0, gc);
                const wm = sessionStorage.getItem('bos_web');
                if ((wm === 'm' && gm) || (wm === 'l' && gl > 0 && loadedDaysCount() >= 5)) {
                    clearTimeout(rtT);
                    rtT = setTimeout(() => { sessionStorage.removeItem('bos_web'); window.__bosRet?.(wm); }, 1400);
                }
            }, 160);
        };

        function ingest(u, res) {
            if (!res || typeof res !== 'object') return;
            const urlStr = String(u || '');
            if (!urlStr) return;
            seenUrlT[urlStr] = Date.now();

            const S = window.__bosS, cfg = LS('bos_cfg30', LS('bos_cfg25', LS('bos_cfg21', { shift: '', dur: 45 })));
            const bells = getBells(cfg), dur = cfg.dur || 45;
            let ch = false, m = false, lCnt = 0, coins = 0;

            if (/\/(diary|schedule|timetable|lesson|subjects)/i.test(urlStr) && urlStr.startsWith('http') && !S.urls.includes(urlStr)) {
                S.urls.push(urlStr);
                if (S.urls.length > 25) S.urls.shift();
            }
            const data = res.data !== undefined ? res.data : res, urlQ = qOf('', urlStr), defQ = urlQ || curQNow();

            if (urlStr.includes('/diary/quarter') && Array.isArray(data)) {
                data.forEach(it => {
                    if (!it?.subjectId) return;
                    const id = String(it.subjectId), pv = S.sub[id] || {}, nm = pickName(it) || pv.name || ('Предмет ' + id);
                    const sM = {}, cM = {};
                    (pv.sL || []).forEach((x, i) => sM[x.u || (x.q + '_' + (x.d || i))] = x);
                    (pv.cL || []).forEach((x, i) => cM[x.u || (x.q + '_' + (x.d || i))] = x);
                    (it.schedules || []).forEach((sc, i) => {
                        const dt = sc.date || sc.lessonDate || '', q = qOf(dt, urlStr) || defQ;
                        if (sc.uuid) S.meta[sc.uuid] = { d: dt, q };
                        const wk = workKind(sc), mx = Number(sc.markMax || sc.maxMark || 0);
                        if (wk === 'sor') sM[sc.uuid || (q + '_' + (dt || 's' + i))] = { u: sc.uuid || '', d: dt, q, max: mx };
                        else if (wk === 'soch') cM[sc.uuid || (q + '_' + (dt || 'c' + i))] = { u: sc.uuid || '', d: dt, q, max: mx };
                    });
                    S.sub[id] = { id, name: nm, pt: it.periodType || pv.pt || 'quarter', st: it.scoreType || pv.st || 'mark', sL: Object.values(sM), cL: Object.values(cM) };
                    ch = true;
                });
                return ch && flush(true, 0, 0);
            }
            if (urlStr.includes('/subjects') && Array.isArray(data)) {
                data.forEach(it => {
                    const id = String(it.subjectId || it.id || ''), nm = pickName(it, true) || '';
                    if (id && nm) {
                        S.sub[id] = Object.assign({ id, pt: 'quarter', st: 'mark', sL: [], cL: [] }, S.sub[id] || {}, { name: nm });
                        ch = true;
                    }
                });
                return ch && flush(false, 0, 0);
            }
            if (urlStr.includes('/diary/quarter') && data && !Array.isArray(data)) {
                Object.entries(data).forEach(([k, r]) => {
                    if (!r || typeof r !== 'object') return;
                    const mt = S.meta[k] || {};
                    const dt = r.date || r.lessonDate || r.formattedScore?.date || r.sor?.date || r.soch?.date || mt.d || '';
                    r.__q = qOf(dt, urlStr) || mt.q || urlQ || S.mk[k]?.__q || 0;
                    r.__dt = dt || S.mk[k]?.__dt || '';
                    if (!S.mk[k]) coins += rewardPet(k, r);
                    S.mk[k] = r;
                    ch = m = true;
                });
                return ch && flush(m, 0, coins);
            }

            if (/\/(summary|estimates|marks|grades|auth|login|news|notifications|user|profile|settings|homework|chat)/i.test(urlStr) || urlStr.includes('cdn-cgi')) return;

            const byDate = {}, byDw = {};
            const urlDateM = urlStr.match(/[?&](?:date|startDate|from|weekStart|day)=([^&]+)/i);
            const urlKd = urlDateM ? kzDate(decodeURIComponent(urlDateM[1])) : '';

            const walk = (n, pKd, pW, inList) => {
                if (!n || typeof n !== 'object') return;
                if (Array.isArray(n)) return n.forEach(el => walk(el, pKd, pW, inList));
                const oD = n.date || n.lessonDate || n.lesson_date || n.dayDate || n.scheduleDate || '';
                const cKd = kzDate(oD) || pKd;
                let dw = cKd ? toDow(cKd) : -1;
                if (dw < 1 || dw > 6) {
                    const rw = n.dayOfWeek ?? n.weekDay ?? n.day_of_week ?? n.dayNumber ?? n.weekday ?? n.weekDayName;
                    const pd = toDow(rw, true);
                    if (pd >= 1 && pd <= 6) dw = pd;
                    else if (Number(rw) >= 1 && Number(rw) <= 6) dw = Number(rw);
                }
                if (dw < 1 || dw > 6) dw = pW;

                const nm = pickName(n, inList);
                if (nm && dw >= 1 && dw <= 6 && !n.isCanceled && !n.deleted) {
                    const bucket = cKd ? (byDate[cKd] = byDate[cKd] || { dw, arr: [] }) : (byDw[dw] = byDw[dw] || { dw, arr: [] });
                    const num = Number(n.lessonNumber || n.lesson_number || n.number || n.order || n.position || n.index) || (bucket.arr.length + 1);
                    const rawSt = parseHM(n.timeStart || n.startTime || n.start_time || n.beginTime || n.start || n.time);
                    const rawEn = parseHM(n.timeEnd || n.endTime || n.end_time || n.end);
                    const st = rawSt || bells[num - 1] || addM(bells[0], (num - 1) * (dur + 10));
                    const en = rawEn || addM(st, dur);
                    const rm = pickLoc(n.cabinet) || pickLoc(n.room) || pickLoc(n.classroom) || String(n.cabinetNumber || n.roomNumber || '');
                    bucket.arr.push({ st, en, num, id: String(n.subjectId || n.subject_id || nm), nm: String(nm), rm, man: false });
                    return;
                }
                Object.entries(n).forEach(([k, v]) => {
                    if (!v || typeof v !== 'object') return;
                    const kLow = k.toLowerCase();
                    const nextInList = inList || /lesson|schedule|item|timetable|slot/.test(kLow);
                    const kKd = isDateKey(k) ? kzDate(k) : cKd;
                    const kDw = toDow(k, true);
                    const kNum = (!Array.isArray(n) && /^[1-6]$/.test(k)) ? +k : -1;
                    const nextDw = kKd ? toDow(kKd) : (kDw >= 1 ? kDw : (kNum >= 1 ? kNum : dw));
                    walk(v, kKd, nextDw, nextInList);
                });
            };
            walk(data, urlKd, urlKd ? toDow(urlKd) : -1, false);

            const chosenByDw = {};
            Object.entries(byDate).forEach(([kd, obj]) => {
                if (!obj.arr.length || obj.dw < 1 || obj.dw > 6) return;
                const ex = chosenByDw[obj.dw];
                if (!ex || dateDistDays(kd) < dateDistDays(ex.kd)) chosenByDw[obj.dw] = { kd, arr: obj.arr };
            });
            Object.entries(byDw).forEach(([dw, obj]) => {
                if (!chosenByDw[dw] && obj.arr.length) chosenByDw[dw] = { kd: '', arr: obj.arr };
            });

            const days = Object.keys(chosenByDw);
            if (days.length) {
                let total = 0;
                days.forEach(dw => {
                    const cnt = replaceDayClean(dw, chosenByDw[dw].arr, chosenByDw[dw].kd, false);
                    if (cnt > 0) { total += cnt; lCnt += cnt; ch = true; }
                });
                pushLog(urlStr, `+${total} ур. (дни: ${days.join(',')})`);
            } else if (/\/(diary|schedule|lesson|timetable)/i.test(urlStr)) {
                const sample = Array.isArray(data) ? data[0] : data;
                pushLog(urlStr, '0 ур. ключи: ' + (sample && typeof sample === 'object' ? Object.keys(sample).slice(0, 6).join(',') : typeof data));
            }
            if (ch) flush(m, lCnt, coins);
        }

        window.__bosHintUrl = u => {
            if (!u || u === location.href) return;
            setTimeout(() => {
                if (seenUrlT[u] && Date.now() - seenUrlT[u] < 5000) return;
                seenUrlT[u] = Date.now();
                const h = window.__bosAuth ? { Authorization: window.__bosAuth } : {};
                fetch(u, { credentials: 'include', headers: h }).catch(() => {});
            }, 380);
        };

        window.__bosReplayPerf = async () => {
            try {
                const entries = performance.getEntriesByType?.('resource') || [];
                const apiUrls = [...new Set(entries.map(e => e.name).filter(u =>
                    u.includes('bilimclass.kz') && u !== location.href &&
                    /\/(diary|schedule|lesson|timetable|subjects)/i.test(u) &&
                    !/\.(js|css|png|jpg|jpeg|gif|svg|woff2?|ttf|ico|webp|mp4|map)(\?|$)/i.test(u)
                ))];
                const h = window.__bosAuth ? { Authorization: window.__bosAuth } : {};
                for (const u of apiUrls) await fetch(u, { credentials: 'include', headers: h }).catch(() => {});
                return apiUrls.length;
            } catch { return 0; }
        };

        window.__bosScrapeDom = () => {
            const S = window.__bosS, cfg = LS('bos_cfg30', LS('bos_cfg25', LS('bos_cfg21', { shift: '', dur: 45 })));
            const bells = getBells(cfg), dur = cfg.dur || 45;
            const subNames = Object.values(S.sub || {}).map(x => x.name).filter(Boolean);
            const lines = (document.body?.innerText || '').split('\n').map(l => l.trim()).filter(Boolean);
            const badLine = /^(дз|домашн|задани|оценк|балл|дневник|расписан|недел|четверт|кабинет|учител|показать|скрыть|скачать|файл|сегодня|завтра|вчера|\d+[\.,]\d+|\d+\/\d+)$/i;
            const found = {};
            let curDw = -1, seq = 0;

            for (let i = 0; i < lines.length; i++) {
                const line = lines[i], low = line.toLowerCase();
                const fullDateM = line.match(/(\d{2}\.\d{2}\.\d{4})/);
                const words = low.split(/[\s,]+/);
                const fullDayW = toDow(words[0], false) > 0 ? toDow(words[0], false) : toDow(words[words.length - 1], false);
                if (fullDateM) {
                    const d = toDow(fullDateM[1]);
                    if (d >= 1 && d <= 6) { curDw = d; seq = 0; continue; }
                } else if (fullDayW >= 1 && fullDayW <= 6 && low.length < 34) {
                    curDw = fullDayW; seq = 0; continue;
                }
                if (curDw < 1 || curDw > 6) continue;
                const pushL = (st, en, num, nm) => {
                    found[curDw] = found[curDw] || [];
                    found[curDw].push({ st, en, num, id: nm, nm, rm: '', man: false });
                };
                const tmRange = line.match(/^(\d{1,2}:\d{2})\s*[-–—]\s*(\d{1,2}:\d{2})$/);
                if (tmRange && lines[i + 1] && !badLine.test(lines[i + 1]) && lines[i + 1].length > 2) {
                    pushL(parseHM(tmRange[1]), parseHM(tmRange[2]), ++seq, lines[i + 1]);
                    i++; continue;
                }
                const numSub = line.match(/^([1-8])[\.\)]\s+([А-ЯӘІҢҒҮҰҚӨҺA-Za-z].{2,50})$/);
                if (numSub && !badLine.test(numSub[2])) {
                    const num = +numSub[1], st = bells[num - 1] || addM(bells[0], (num - 1) * (dur + 10));
                    pushL(st, addM(st, dur), num, numSub[2].trim());
                    continue;
                }
                const matchedSub = subNames.find(sn => sn.toLowerCase() === low);
                if (matchedSub) {
                    seq++;
                    const st = bells[seq - 1] || addM(bells[0], (seq - 1) * (dur + 10));
                    pushL(st, addM(st, dur), seq, matchedSub);
                }
            }
            let added = 0;
            Object.entries(found).forEach(([dw, arr]) => { added += replaceDayClean(dw, arr, '', true); });
            if (added > 0) { SS('bos_v21', S); pushLog('DOM-сканер', `+${added} ур.`); window.__bosData?.(false, true, 0); }
            return added;
        };

        const isA = u => /\.(js|css|png|jpg|jpeg|gif|svg|woff2?|ttf|ico|webp|mp4|webm|map)(\?|$)/i.test(String(u || ''));
        const oO = XMLHttpRequest.prototype.open, oH = XMLHttpRequest.prototype.setRequestHeader, oS = XMLHttpRequest.prototype.send;
        XMLHttpRequest.prototype.open = function (m, u) {
            this.__u = String(u || '');
            if (this.__u) {
                try { seenUrlT[new URL(this.__u, location.href).href] = Date.now(); } catch {}
                seenUrlT[this.__u] = Date.now();
            }
            return oO.apply(this, arguments);
        };
        XMLHttpRequest.prototype.setRequestHeader = function (k, v) {
            if (String(k).toLowerCase() === 'authorization' && v) window.__bosAuth = String(v);
            return oH.apply(this, arguments);
        };
        XMLHttpRequest.prototype.send = function () {
            this.addEventListener('load', function () {
                if (!this.__u || isA(this.__u)) return;
                try {
                    if (this.responseType === 'json' && this.response && typeof this.response === 'object') {
                        ingest(this.__u, this.response);
                    } else if (!this.responseType || this.responseType === 'text') {
                        const tx = (this.responseText || '').trim();
                        if (tx && (tx[0] === '{' || tx[0] === '[')) ingest(this.__u, JSON.parse(tx));
                    }
                } catch {}
            });
            return oS.apply(this, arguments);
        };

        const oF = window.fetch;
        window.fetch = function (i, init) {
            const u = typeof i === 'string' ? i : (i?.url || '');
            if (u) {
                try { seenUrlT[new URL(u, location.href).href] = Date.now(); } catch {}
                seenUrlT[u] = Date.now();
            }
            try {
                const hd = init?.headers || (typeof i !== 'string' ? i?.headers : null);
                if (hd) {
                    const au = typeof hd.get === 'function' ? (hd.get('Authorization') || hd.get('authorization')) : (hd.Authorization || hd.authorization);
                    if (au) window.__bosAuth = String(au);
                }
            } catch {}
            return oF.apply(this, arguments).then(r => {
                if (u && !isA(u) && r && r.ok) {
                    const ct = (r.headers?.get?.('content-type') || '').toLowerCase();
                    if (!ct || ct.includes('json') || ct.includes('text')) {
                        r.clone().text().then(tx => {
                            const t = tx.trim();
                            if (t && (t[0] === '{' || t[0] === '[')) ingest(u, JSON.parse(t));
                        }).catch(() => {});
                    }
                }
                return r;
            });
        };
        setTimeout(() => window.__bosReplayPerf?.(), 700);
    }

    // --- PIXEL PET SPRITES (12x12) ---
    const SPRITES = [
        { name: 'Малыш', c: { 1: '#38BDF8', 2: '#E0F2FE', 3: '#0C4A6E', 4: '#FFFFFF', 5: '#0F172A', 6: '#FB7185', 7: '#FBBF24' },
          f: [['....3333....','...311113...','..31111113..','.3112211113.','.3115111513.','.3161171613.','.3111111113.','..31222213..','..31222213..','...333333...','...37..73...','............'],
              ['............','....3333....','...311113...','..31122113..','.3115111513.','.3161171613.','.3111111113.','.3112222113.','..31222213..','..33333333..','..37....73..','............']] },
        { name: 'Лис', c: { 1: '#F97316', 2: '#FFF7ED', 3: '#431407', 4: '#FFFFFF', 5: '#0F172A', 6: '#FDA4AF', 7: '#1E293B' },
          f: [['.33......33.','.313....313.','.3123333213.','.3111111113.','.3151111513.','.3261771623.','..32222223..','..311221133.','..3112211323','...31111333.','...33..33...','............'],
              ['............','.33......33.','.313....313.','.3123333213.','.3111111113.','.3151111513.','.3261771623.','..322222233.','..3112211323','..311221133.','...33..33...','............']] },
        { name: 'Кибер-кот', c: { 1: '#8B5CF6', 2: '#DDD6FE', 3: '#1E1B4B', 4: '#22D3EE', 5: '#0F172A', 6: '#F472B6', 7: '#22D3EE' },
          f: [['.33......33.','.3133333313.','.3171111713.','.3111111113.','.3145114513.','.3161771613.','..31222213..','.3112772113.','.3112222113.','..33111133..','...33..33...','............'],
              ['............','.33......33.','.3133333313.','.3171111713.','.3111111113.','.3145114513.','.3161771613.','..31222213..','.3112772113.','..33111133..','..33....33..','............']] },
        { name: 'Дракон', c: { 1: '#10B981', 2: '#A7F3D0', 3: '#064E3B', 4: '#FEF08A', 5: '#0F172A', 6: '#F43F5E', 7: '#F59E0B' },
          f: [['.37......73.','..31333313..','..31111113..','.3151111513.','311117711113','371122221173','.3312222133.','..31277213..','..311221133.','...31111373.','...33..33...','............'],
              ['.37......73.','..31333313..','333111111333','371511115173','.3111771113.','..31222213..','..31277213..','..31122113..','..311221133.','...33..3373.','............','............']] }
    ];

    function mount() {
        if (document.getElementById('bos-host')) return;
        (window.__bosIvs || []).forEach(clearInterval);
        window.__bosIvs = [];

        const host = document.createElement('div');
        host.id = 'bos-host';
        host.style.cssText = 'all:initial;position:fixed;inset:0;width:100%;height:100%;z-index:2147483647;pointer-events:none;';
        (document.documentElement || document.body).appendChild(host);
        const root = host.attachShadow({ mode: 'open' });
        const $ = id => root.getElementById(id);

        const prevCfg = LS('bos_cfg30', LS('bos_cfg25', LS('bos_cfg21', {})));
        const CFG = Object.assign(
            { bg: 'obsidian', ac: '#38BDF8', shift: '', shiftAsked: false, dur: 45, cBells: SHIFTS.custom.t, wStyle: 'glass', wAvg: true, snd: true, hap: true, notif: true, glassLvl: 'std', oled: false, ambSnd: 'none' },
            prevCfg
        );
        if (CFG.bg === 'glass' || CFG.bg === 'vision') CFG.bg = 'obsidian';
        if (CFG.bg === 'cyber') CFG.bg = 'carbon';
        if (!['obsidian', 'sapphire', 'aurora', 'carbon', 'amethyst'].includes(CFG.bg)) CFG.bg = 'obsidian';
        if (!['glass', 'oled', 'midnight', 'emerald', 'nothing', 'light'].includes(CFG.wStyle)) CFG.wStyle = 'glass';
        if (!['lite', 'std', 'deep'].includes(CFG.glassLvl)) CFG.glassLvl = 'std';
        const svCfg = () => SS('bos_cfg30', CFG);
        let bgData = '';

        const BGS = {
            obsidian: {
                n: 'Obsidian Glass', sub: 'Дымчатое стекло', st: '#05070C', base: '#05070C',
                orb1: 'rgba(56,189,248,0.24)', orb2: 'rgba(129,140,248,0.22)', orb3: 'rgba(14,165,233,0.16)',
                bd: 'rgba(255,255,255,0.095)', sp: 'rgba(255,255,255,0.26)', sp2: 'rgba(255,255,255,0.14)',
                tx: '#F8FAFC', mu: '#94A3B8', rad: '22px', defAc: '#38BDF8', ac2: '#818CF8', tint: '16,20,32'
            },
            sapphire: {
                n: 'Liquid Sapphire', sub: 'Ночной сапфир', st: '#040814', base: '#040814',
                orb1: 'rgba(59,130,246,0.34)', orb2: 'rgba(99,102,241,0.30)', orb3: 'rgba(6,182,212,0.22)',
                bd: 'rgba(147,197,253,0.14)', sp: 'rgba(191,219,254,0.32)', sp2: 'rgba(147,197,253,0.18)',
                tx: '#F0F9FF', mu: '#93C5FD', rad: '22px', defAc: '#60A5FA', ac2: '#818CF8', tint: '14,24,48'
            },
            aurora: {
                n: 'Aurora Smoked', sub: 'Северное стекло', st: '#030B0E', base: '#030B0E',
                orb1: 'rgba(45,212,191,0.28)', orb2: 'rgba(167,139,250,0.26)', orb3: 'rgba(16,185,129,0.20)',
                bd: 'rgba(94,234,212,0.14)', sp: 'rgba(153,246,228,0.30)', sp2: 'rgba(94,234,212,0.16)',
                tx: '#ECFEFF', mu: '#7DD3CE', rad: '24px', defAc: '#2DD4BF', ac2: '#A78BFA', tint: '10,28,34'
            },
            amethyst: {
                n: 'Amethyst Glass', sub: 'Неоновый аметист', st: '#080412', base: '#080412',
                orb1: 'rgba(192,132,252,0.28)', orb2: 'rgba(244,114,182,0.24)', orb3: 'rgba(129,140,248,0.20)',
                bd: 'rgba(216,180,254,0.13)', sp: 'rgba(233,213,255,0.28)', sp2: 'rgba(216,180,254,0.16)',
                tx: '#FAF5FF', mu: '#C4B5FD', rad: '24px', defAc: '#C084FC', ac2: '#F472B6', tint: '24,14,42'
            },
            carbon: {
                n: 'Carbon Crimson', sub: 'Чёрный неон', st: '#020205', base: '#020205',
                orb1: 'rgba(255,46,99,0.24)', orb2: 'rgba(249,115,22,0.18)', orb3: 'rgba(244,63,94,0.14)',
                bd: 'rgba(255,255,255,0.09)', sp: 'rgba(255,107,139,0.35)', sp2: 'rgba(255,255,255,0.13)',
                tx: '#FFFFFF', mu: '#A1A1AA', rad: '16px', defAc: '#FF2E63', ac2: '#FB923C', tint: '14,14,20'
            }
        };
        const WSTYLES = { glass: 'Glass', oled: 'OLED', midnight: 'Сапфир', emerald: 'Аврора', nothing: 'Carbon', light: 'Светлый' };
        const ACS = ['#38BDF8', '#60A5FA', '#2DD4BF', '#C084FC', '#FF2E63', '#FB923C'];
        const PAL = ['#38BDF8', '#A78BFA', '#34D399', '#FB923C', '#FB7185', '#2DD4BF'];

        const sCol = nm => { let h = 0; for (let i = 0; i < String(nm).length; i++) h = (h * 31 + nm.charCodeAt(i)) | 0; return PAL[Math.abs(h) % PAL.length]; };
        const rgba = (hx, a) => {
            let h = String(hx || '#38BDF8').replace('#', '').trim();
            if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
            const n = parseInt(h, 16);
            if (isNaN(n)) return `rgba(56,189,248,${a})`;
            return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
        };
        const isLightAc = hx => ['#2DD4BF', '#38BDF8', '#34D399', '#FBBF24'].includes(String(hx || '').toUpperCase());

        // --- WEB AUDIO SFX + OFFLINE AMBIENT FOCUS SOUNDSCAPE ---
        let actx = null, ambNodes = [];
        const getActx = () => {
            actx = actx || new (window.AudioContext || window.webkitAudioContext)();
            if (actx.state === 'suspended') actx.resume();
            return actx;
        };
        const playSnd = type => {
            if (!CFG.snd) return;
            try {
                const c = getActx(), o = c.createOscillator(), g = c.createGain(), now = c.currentTime;
                o.connect(g); g.connect(c.destination);
                o.type = type === 'coin' ? 'triangle' : type === 'bad' ? 'sawtooth' : 'sine';
                o.frequency.setValueAtTime(type === 'coin' ? 880 : type === 'bad' ? 190 : type === 'ok' ? 560 : 410, now);
                if (type === 'coin') o.frequency.exponentialRampToValueAtTime(1420, now + .09);
                if (type === 'bad') o.frequency.exponentialRampToValueAtTime(110, now + .12);
                g.gain.setValueAtTime(.032, now);
                g.gain.exponentialRampToValueAtTime(.001, now + .11);
                o.start(now); o.stop(now + .11);
            } catch {}
        };
        const stopAmbient = () => {
            ambNodes.forEach(n => { try { n.stop?.(); n.disconnect?.(); } catch {} });
            ambNodes = [];
        };
        const startAmbient = mode => {
            stopAmbient();
            if (!mode || mode === 'none') return;
            try {
                const c = getActx();
                if (mode === 'rain') {
                    const len = c.sampleRate * 2, buf = c.createBuffer(1, len, c.sampleRate), ch = buf.getChannelData(0);
                    let last = 0;
                    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = (last + 0.04 * w) / 1.04; ch[i] = last * 2.5; }
                    const src = c.createBufferSource(); src.buffer = buf; src.loop = true;
                    const flt = c.createBiquadFilter(); flt.type = 'lowpass'; flt.frequency.value = 820;
                    const g = c.createGain(); g.gain.value = 0.09;
                    src.connect(flt); flt.connect(g); g.connect(c.destination); src.start();
                    ambNodes = [src, flt, g];
                } else if (mode === 'space' || mode === 'alpha') {
                    const freqs = mode === 'space' ? [110, 164.8] : [200, 210];
                    const flt = c.createBiquadFilter(); flt.type = 'lowpass'; flt.frequency.value = mode === 'space' ? 280 : 420;
                    const g = c.createGain(); g.gain.value = mode === 'space' ? 0.03 : 0.022;
                    flt.connect(g); g.connect(c.destination);
                    const oscs = freqs.map(f => { const o = c.createOscillator(); o.type = 'sine'; o.frequency.value = f; o.connect(flt); o.start(); return o; });
                    ambNodes = [...oscs, flt, g];
                }
            } catch {}
        };
        const hap = k => { if (CFG.hap && window.BilimNative?.haptic) window.BilimNative.haptic(k || 'tick'); if (k === 'ok') playSnd('ok'); };

        const I = {
            home:   `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="9" rx="2.2"/><rect x="14" y="3" width="7" height="5" rx="2"/><rect x="14" y="12" width="7" height="9" rx="2.2"/><rect x="3" y="16" width="7" height="5" rx="2"/></svg>`,
            sched:  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="17" rx="3"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>`,
            grades: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 20V10M12 20V4M6 20v-6"/></svg>`,
            pet:    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="6" width="16" height="12" rx="5"/><circle cx="9.5" cy="11.5" r="1" fill="currentColor"/><circle cx="14.5" cy="11.5" r="1" fill="currentColor"/><path d="M9.5 14.8c1.4 1 3.6 1 5 0"/></svg>`,
            timer:  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 1.5M9 2h6"/></svg>`,
            sync:   `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 0 1-15.5 6.3L3 16M3 12a9 9 0 0 1 15.5-6.3L21 8"/><path d="M21 3v5h-5M3 21v-5h5"/></svg>`,
            gear:   `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>`,
            plus:   `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>`,
            close:  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>`,
            chev:   `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>`,
            check:  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>`,
            search: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.35-4.35"/></svg>`,
            hw:     `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>`,
            img:    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg>`,
            bkp:    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/></svg>`,
            web:    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8M3.6 15h16.8M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>`,
            trend:  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17l6-6 4 4 8-8"/><path d="M17 7h4v4"/></svg>`,
            flag:   `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><path d="M4 22v-7"/></svg>`,
            week:   `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M3 10h18M9 10v10M15 10v10"/></svg>`,
            calc:   `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="2" width="16" height="20" rx="3"/><path d="M8 6h8M8 12h.01M12 12h.01M16 12h.01M8 16h.01M12 16h.01M16 16h.01"/></svg>`,
            copy:   `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2.5"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`,
            star:   `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`,
            game:   `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="6" width="20" height="12" rx="4"/><path d="M6 12h4M8 10v4M15 11h.01M18 13h.01"/></svg>`
        };

        root.innerHTML = `<style id="bos-vars"></style><style>
            *{box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,"SF Pro Display","Inter","Google Sans",Roboto,sans-serif;-webkit-tap-highlight-color:transparent}
            button{cursor:pointer;font-family:inherit}
            @keyframes slideUp{from{transform:translate3d(0,32px,0);opacity:0}to{transform:translate3d(0,0,0);opacity:1}}
            @keyframes cardIn{from{transform:translate3d(0,10px,0);opacity:0}to{transform:translate3d(0,0,0);opacity:1}}
            @keyframes orbDrift{0%,100%{transform:translate3d(0,0,0) scale(1)}50%{transform:translate3d(18px,-16px,0) scale(1.08)}}
            @keyframes spin{to{transform:rotate(360deg)}}
            @keyframes pulseDot{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.48;transform:scale(.8)}}
            @keyframes popIn{from{transform:scale(.7);opacity:0}to{transform:scale(1);opacity:1}}

            #app{position:fixed;inset:0;width:100%;height:100%;background:var(--base);color:var(--tx);display:flex;flex-direction:column;font-variant-numeric:tabular-nums;pointer-events:auto;overflow:hidden}
            #app.min{display:none}
            #ambient{position:fixed;inset:0;z-index:0;pointer-events:none;background-color:var(--base);background-image:var(--amb);background-size:var(--ambSz);background-position:center;overflow:hidden}
            #ambient .orb{position:absolute;border-radius:50%;filter:blur(64px);opacity:.78;animation:orbDrift 16s ease-in-out infinite}
            #ambient .o1{width:260px;height:260px;top:-70px;left:-60px;background:var(--orb1)}
            #ambient .o2{width:240px;height:240px;bottom:14%;right:-70px;background:var(--orb2);animation-delay:-7s}
            #app.img #ambient .orb,#app.oled #ambient .orb{opacity:.18}
            #app.img #ambient::after{content:'';position:absolute;inset:0;background:linear-gradient(180deg,rgba(4,6,12,.54) 0%,rgba(4,6,12,.68) 100%)}
            #app>*:not(#ambient){position:relative;z-index:1}

            /* Prism Translucent Dark Bento Glass Surfaces */
            .bento{background:var(--g1);backdrop-filter:blur(var(--blur)) saturate(165%);-webkit-backdrop-filter:blur(var(--blur)) saturate(165%);border:1px solid var(--bd);border-top-color:var(--sp);border-left-color:var(--sp2);border-radius:var(--rad);box-shadow:0 10px 30px rgba(0,0,0,.40),inset 0 1px 0 rgba(255,255,255,.13);transition:transform .16s cubic-bezier(.22,1,.36,1),border-color .2s}
            .bento-hi{background:linear-gradient(145deg,var(--as) 0%,var(--gMid) 52%,var(--gDeep) 100%);backdrop-filter:blur(var(--blurHi)) saturate(175%);-webkit-backdrop-filter:blur(var(--blurHi)) saturate(175%);border:1px solid var(--bd);border-top-color:var(--sp);border-left-color:var(--sp2);border-radius:var(--rad);box-shadow:0 14px 36px rgba(0,0,0,.46),0 0 30px var(--ag2),inset 0 1px 0 rgba(255,255,255,.20);transition:transform .16s cubic-bezier(.22,1,.36,1)}
            .tap:active{transform:scale3d(.968,.968,1)}
            .pg.on .bento,.pg.on .bento-hi{animation:cardIn .22s ease-out both}

            /* Unified Top Bar + Dynamic Greeting & Live Pill */
            .top{padding:12px 14px 6px;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-shrink:0}
            .top-l{min-width:0;display:flex;flex-direction:column;gap:4px}
            .top-sub{font-size:10.5px;font-weight:750;letter-spacing:.35px;color:var(--mu);display:flex;align-items:center;gap:6px}
            .ht{font-size:22px;font-weight:850;letter-spacing:-.55px;line-height:1.08;color:var(--tx)}
            #pill{display:inline-flex;align-items:center;gap:6px;max-width:64vw;padding:4px 10px 4px 8px;border-radius:99px;background:rgba(255,255,255,.065);border:1px solid var(--bd);border-top-color:var(--sp2);font-size:11px;font-weight:700;color:var(--mu);backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);width:fit-content}
            #pill.toast{color:var(--tx);border-color:var(--ac);background:var(--as)}
            #pill:active{transform:scale3d(.96,.96,1)}
            #it{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
            .pdot{width:6px;height:6px;border-radius:50%;flex-shrink:0;background:var(--ac);box-shadow:0 0 8px var(--ac);animation:pulseDot 2.2s ease-in-out infinite}
            .icb{width:36px;height:36px;border-radius:12px;display:inline-flex;align-items:center;justify-content:center;color:var(--tx);background:rgba(255,255,255,.065);border:1px solid var(--bd);border-top-color:var(--sp2);backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);padding:0;flex-shrink:0;transition:transform .12s,background .15s}
            .icb svg{width:17px;height:17px}
            .icb:active{transform:scale3d(.92,.92,1);background:rgba(255,255,255,.14)}
            .icb.spin svg{animation:spin .7s linear infinite}

            /* Contextual Quarter Bar */
            .qb-wrap{padding:4px 14px 8px;flex-shrink:0}
            .qb-wrap.hide{display:none}
            .qb{display:grid;grid-template-columns:repeat(5,1fr);gap:3px;padding:3px;border-radius:14px;background:rgba(255,255,255,.045);border:1px solid var(--bd);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px)}
            .qb button{background:0;border:0;color:var(--mu);padding:6px 0;border-radius:11px;font-size:11.5px;font-weight:750;transition:all .16s}
            .qb button.on{background:linear-gradient(135deg,var(--ac),var(--ac2));color:var(--actx);box-shadow:0 4px 14px var(--ag)}

            /* Main Scroll Canvas */
            .mn{flex:1;min-height:0;overflow-y:auto;padding:4px 14px 98px;-webkit-overflow-scrolling:touch;scrollbar-width:none}
            .mn::-webkit-scrollbar,.sh::-webkit-scrollbar{display:none}
            .sh{scrollbar-width:none}
            .pg{display:none}.pg.on{display:block}

            /* Bento Layout Primitives */
            .cd{padding:14px 15px;margin-bottom:10px}
            .bgrid{display:grid;grid-template-columns:1.12fr .88fr;gap:10px;margin-bottom:10px}
            .bstack{display:flex;flex-direction:column;gap:10px}
            .btile{padding:13px 14px;display:flex;flex-direction:column;justify-content:space-between;min-width:0}
            .blbl{font-size:10px;font-weight:800;letter-spacing:.75px;text-transform:uppercase;color:var(--mu);display:flex;align-items:center;justify-content:space-between;gap:6px}
            .blbl svg{width:14px;height:14px;opacity:.85}
            .row{display:flex;align-items:center;gap:8px}
            .bet{display:flex;justify-content:space-between;align-items:center;gap:8px}
            .g2{display:grid;grid-template-columns:1fr 1fr;gap:9px}
            .g3{display:grid;grid-template-columns:repeat(3,1fr);gap:7px}
            .g4{display:grid;grid-template-columns:repeat(4,1fr);gap:7px}
            .g5{display:grid;grid-template-columns:repeat(5,1fr);gap:6px}
            .sl{font-size:10.5px;font-weight:800;letter-spacing:.75px;text-transform:uppercase;color:var(--mu);margin:14px 4px 7px;display:flex;justify-content:space-between;align-items:center}

            /* Quick Action Bento Tiles */
            .qa{padding:11px 6px 10px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;text-align:center;cursor:pointer;position:relative}
            .qa-ic{width:32px;height:32px;border-radius:11px;display:flex;align-items:center;justify-content:center;background:var(--as);color:var(--ac);border:1px solid var(--sp2)}
            .qa-ic svg{width:16px;height:16px}
            .qa span{font-size:10.5px;font-weight:750;color:var(--tx)}
            .qa-bdg{position:absolute;top:6px;right:7px;background:var(--or);color:#09090B;font-size:9px;font-weight:900;padding:1px 5px;border-radius:99px}

            /* Segmented & Chips */
            .sg{background:rgba(0,0,0,.32);border:1px solid var(--bd);border-radius:12px;padding:3px;display:flex;gap:3px}
            .sg button{flex:1;background:0;border:0;color:var(--mu);padding:6px 4px;border-radius:9px;font-size:11px;font-weight:750;position:relative;transition:all .15s}
            .sg button.on{background:rgba(255,255,255,.14);color:var(--tx);box-shadow:inset 0 1px 0 rgba(255,255,255,.2)}
            .day-dot{width:4px;height:4px;border-radius:50%;background:var(--ac);margin:2px auto 0;display:block}
            .chips{display:flex;gap:6px;overflow-x:auto;padding-bottom:8px;scrollbar-width:none}.chips::-webkit-scrollbar{display:none}
            .chip{background:rgba(255,255,255,.055);border:1px solid var(--bd);color:var(--mu);padding:6px 12px;border-radius:99px;font-size:11.5px;font-weight:750;white-space:nowrap;transition:all .15s}
            .chip.on{background:var(--as);color:var(--ac);border-color:var(--ac)}
            .tg{display:inline-flex;align-items:center;gap:4px;font-size:10.5px;font-weight:700;padding:3px 8px;border-radius:8px;background:rgba(255,255,255,.075);border:1px solid rgba(255,255,255,.065);color:var(--mu)}
            .ch{display:inline-flex;align-items:center;gap:5px;font-size:11.5px;font-weight:800;padding:5px 10px;border-radius:10px;margin:3px 4px 0 0;background:rgba(255,255,255,.075);border:1px solid rgba(255,255,255,.1);color:var(--tx)}

            /* Hairline Grouped Bento Lists */
            .list-item{padding:11px 0;border-bottom:1px solid rgba(255,255,255,.065)}
            .list-item:first-child{padding-top:2px}
            .list-item:last-child{padding-bottom:2px;border-bottom:0}

            /* Progress & Badges */
            .pill{min-width:38px;height:38px;border-radius:13px;display:inline-flex;align-items:center;justify-content:center;font-size:16px;font-weight:900;flex-shrink:0;border:1px solid rgba(255,255,255,.1)}
            .br{height:6px;background:rgba(255,255,255,.09);border-radius:99px;overflow:hidden;margin-top:8px}
            .br i{display:block;height:100%;border-radius:99px;background:linear-gradient(90deg,var(--ac),var(--ac2));transition:width .25s ease}
            .dot{width:7px;height:7px;border-radius:50%;display:inline-block;margin-right:5px}

            /* Floating Frosted Glass Bottom Dock */
            .dkw{position:fixed;left:14px;right:14px;bottom:12px;z-index:18;pointer-events:none}
            .dk{pointer-events:auto;width:100%;background:rgba(10,13,22,.68);backdrop-filter:blur(28px) saturate(185%);-webkit-backdrop-filter:blur(28px) saturate(185%);border:1px solid var(--bd);border-top-color:var(--sp);border-radius:24px;padding:5px;display:grid;grid-template-columns:repeat(4,1fr);gap:4px;box-shadow:0 14px 36px rgba(0,0,0,.55),inset 0 1px 0 rgba(255,255,255,.18)}
            .dk button{width:100%;background:0;border:0;color:var(--mu);padding:8px 2px 7px;border-radius:19px;font-size:10px;font-weight:750;display:flex;flex-direction:column;align-items:center;gap:3px;position:relative;transition:all .16s}
            .dk button svg{width:20px;height:20px}
            .dk button.on{background:linear-gradient(155deg,var(--as),rgba(255,255,255,.08));color:var(--ac);box-shadow:inset 0 1px 0 rgba(255,255,255,.22),0 4px 16px var(--ag2)}
            .dk-bdg{position:absolute;top:4px;right:20%;background:var(--or);color:#09090B;font-size:9px;font-weight:900;padding:1px 5px;border-radius:99px;min-width:16px;text-align:center}

            /* Minimized Web Return Floating Bar */
            #fab-bar{position:fixed;bottom:14px;left:12px;right:12px;display:none;gap:8px;z-index:22;pointer-events:auto}
            #fab-bar.on{display:flex}
            #fab{flex:1;background:linear-gradient(135deg,var(--ac),var(--ac2));color:var(--actx);border:1px solid rgba(255,255,255,.35);border-radius:18px;padding:12px 15px;font-size:12.5px;font-weight:850;display:flex;align-items:center;justify-content:space-between;gap:8px;box-shadow:0 10px 28px var(--ag)}
            #fab-dom{background:rgba(12,16,28,.80);backdrop-filter:blur(20px);-webkit-backdrop-filter:blur(20px);color:var(--tx);border:1px solid var(--sp);border-radius:18px;padding:0 14px;font-size:12px;font-weight:800;box-shadow:0 10px 24px rgba(0,0,0,.42)}

            /* Translucent Dark Glass Bottom Sheet */
            #shbg{display:none;position:fixed;inset:0;background:rgba(2,4,10,.66);backdrop-filter:blur(9px);-webkit-backdrop-filter:blur(9px);z-index:30;align-items:flex-end;pointer-events:auto}
            #shbg.on{display:flex}
            .sh{width:100%;max-height:89vh;overflow-y:auto;background:linear-gradient(180deg,rgba(18,22,36,.90) 0%,rgba(8,11,19,.96) 100%);backdrop-filter:blur(28px) saturate(175%);-webkit-backdrop-filter:blur(28px) saturate(175%);color:var(--tx);border-top:1px solid var(--sp);border-radius:28px 28px 0 0;padding:10px 16px 32px;box-shadow:0 -12px 42px rgba(0,0,0,.58),inset 0 1px 0 rgba(255,255,255,.18);animation:slideUp .18s ease-out}
            .sh-bar{width:40px;height:4px;border-radius:99px;background:rgba(255,255,255,.22);margin:0 auto 12px}

            /* Controls & Inputs */
            .bt{width:100%;background:linear-gradient(135deg,var(--ac),var(--ac2));color:var(--actx);border:1px solid rgba(255,255,255,.32);padding:12px 14px;border-radius:15px;font-size:13.5px;font-weight:850;box-shadow:0 8px 22px var(--ag);transition:transform .12s}
            .b2{background:rgba(255,255,255,.06);border:1px solid var(--bd);border-top-color:var(--sp2);color:var(--tx);padding:10px 11px;border-radius:14px;font-size:12px;font-weight:750;display:inline-flex;align-items:center;justify-content:center;gap:6px;transition:transform .12s,border-color .15s}
            .b2 svg{width:15px;height:15px}
            .b2.on{border-color:var(--ac);background:var(--as);color:var(--ac)}
            .bt:active,.b2:active{transform:scale3d(.96,.96,1)}
            .ip{width:100%;background:rgba(255,255,255,.06);border:1px solid var(--bd);color:var(--tx);padding:11px 13px;border-radius:14px;font-size:13px;font-weight:600;outline:0;transition:border-color .15s}
            .ip:focus{border-color:var(--ac);background:rgba(255,255,255,.09)}
            select.ip option{background:#0B0F1A;color:#F8FAFC}
            .search-wrap{position:relative;margin-bottom:8px}
            .search-wrap .s-ic{position:absolute;left:12px;top:50%;transform:translateY(-50%);width:16px;height:16px;color:var(--mu);pointer-events:none}
            .search-wrap .ip{padding-left:36px;padding-right:34px}
            .search-wrap .s-cl{position:absolute;right:8px;top:50%;transform:translateY(-50%);width:26px;height:26px;border-radius:99px;background:rgba(255,255,255,.08);border:0;color:var(--mu);display:none;align-items:center;justify-content:center;padding:0}
            .search-wrap .s-cl svg{width:13px;height:13px}
            .sw{width:46px;height:26px;border-radius:99px;background:rgba(255,255,255,.14);border:1px solid rgba(255,255,255,.1);position:relative;flex-shrink:0;transition:background .18s}
            .sw.on{background:var(--gr);border-color:rgba(255,255,255,.25)}
            .sw:after{content:'';position:absolute;top:2px;left:2px;width:20px;height:20px;border-radius:50%;background:#fff;box-shadow:0 2px 6px rgba(0,0,0,.35);transition:transform .16s ease-out}
            .sw.on:after{transform:translate3d(20px,0,0)}
            input[type="range"]{accent-color:var(--ac);height:6px;cursor:pointer}

            /* Pet Showcase, Speech Bubble & Mini-Game */
            .pet-stage{width:154px;height:154px;margin:8px auto 10px;border-radius:26px;background:radial-gradient(circle at 50% 42%,var(--as),rgba(255,255,255,.03) 72%);border:1px solid var(--sp2);display:flex;align-items:center;justify-content:center;cursor:pointer;position:relative;overflow:hidden;box-shadow:inset 0 1px 0 rgba(255,255,255,.2)}
            #pet-cv{width:134px;height:134px;image-rendering:pixelated;image-rendering:crisp-edges}
            .pet-say{display:inline-block;padding:5px 12px;border-radius:99px;background:rgba(255,255,255,.075);border:1px solid var(--bd);font-size:11.5px;font-weight:700;color:var(--tx);margin-bottom:8px;animation:popIn .18s ease-out}
            .ach{padding:9px 8px;border-radius:14px;background:rgba(255,255,255,.04);border:1px solid var(--bd);text-align:center;opacity:.42}
            .ach.on{opacity:1;background:var(--as);border-color:var(--ac);box-shadow:0 4px 16px var(--ag2)}
            .arena{position:relative;height:260px;border-radius:20px;background:radial-gradient(circle at 50% 30%,var(--as),rgba(5,7,14,.85));border:1px solid var(--sp2);overflow:hidden;margin:10px 0;user-select:none}
            .orb-t{position:absolute;width:54px;height:54px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:900;font-size:18px;border:1.5px solid rgba(255,255,255,.35);box-shadow:0 6px 20px rgba(0,0,0,.45);animation:popIn .14s ease-out;cursor:pointer}
        </style>
        <div id="fab-bar"><button id="fab"><span id="fi">Ждём данные...</span><span>← BilimOS</span></button><button id="fab-dom">Считать</button></div>
        <div id="app">
            <div id="ambient"><div class="orb o1"></div><div class="orb o2"></div></div>
            <div class="top">
                <div class="top-l">
                    <div class="top-sub"><span id="greet">BilimOS</span><span>•</span><span id="clock">--:--</span></div>
                    <div class="ht" id="ht">BilimOS</div>
                    <div id="pill"><span class="pdot" id="pdot"></span><span id="it">${VER}</span></div>
                </div>
                <div class="row" style="gap:7px">
                    <button class="icb" id="bfoc" title="Фокус">${I.timer}</button>
                    <button class="icb" id="bs" title="Обновить">${I.sync}</button>
                    <button class="icb" id="bc" title="Настройки">${I.gear}</button>
                </div>
            </div>
            <div class="qb-wrap" id="qbw">
                <div class="qb" id="qb"><button data-q="1">1 ч.</button><button data-q="2">2 ч.</button><button data-q="3">3 ч.</button><button data-q="4">4 ч.</button><button data-q="all">Год</button></div>
            </div>
            <div class="mn" id="mn">
                <div class="pg on" id="p-home"></div>
                <div class="pg" id="p-sched"></div>
                <div class="pg" id="p-grades"></div>
                <div class="pg" id="p-pet"></div>
            </div>
            <div class="dkw">
                <div class="dk" id="dk">
                    <button class="on" data-p="home">${I.home}<span>Главная</span></button>
                    <button data-p="sched">${I.sched}<span>Уроки</span><span class="dk-bdg" id="hw-bdg" style="display:none">0</span></button>
                    <button data-p="grades">${I.grades}<span>Оценки</span></button>
                    <button data-p="pet">${I.pet}<span>Питомец</span></button>
                </div>
            </div>
        </div>
        <div id="shbg"><div class="sh" id="sh"></div></div>`;

        const app = $('app'), fabBar = $('fab-bar'), fab = $('fab'), shBg = $('shbg');

        let gameIv = null, gameSp = null;
        const stopGame = () => { clearInterval(gameIv); clearInterval(gameSp); gameIv = null; gameSp = null; };
        const clSh = () => { stopGame(); shBg.classList.remove('on'); };
        shBg.onclick = e => { if (e.target === shBg) clSh(); };

        let iTm = null, iMsg = '';
        const toast = m => {
            iMsg = m;
            $('pill').classList.add('toast');
            updLive(true);
            clearTimeout(iTm);
            iTm = setTimeout(() => { iMsg = ''; $('pill').classList.remove('toast'); updLive(true); }, 2400);
        };
        const opSh = (h, keepScroll = false) => {
            stopGame();
            const prevTop = keepScroll ? $('sh').scrollTop : 0;
            $('sh').innerHTML = `<div class="sh-bar"></div>` + h;
            shBg.classList.add('on');
            $('sh').scrollTop = prevTop;
        };
        const lock = v => {
            try {
                if (document.documentElement) document.documentElement.style.overflow = v ? 'hidden' : '';
                if (document.body) document.body.style.overflow = v ? 'hidden' : '';
            } catch {}
        };

        function applyStyle() {
            const b = BGS[CFG.bg] || BGS.obsidian, a = CFG.ac || b.defAc || '#38BDF8';
            const actxCol = isLightAc(a) ? '#040812' : '#FFFFFF';
            const baseCol = CFG.oled ? '#000000' : b.base;
            const lv = CFG.glassLvl === 'lite' ? { bl: '14px', blH: '16px', a1: .40, a2: .56, m: .44 }
                : CFG.glassLvl === 'deep' ? { bl: '30px', blH: '34px', a1: .68, a2: .84, m: .68 }
                : { bl: '22px', blH: '26px', a1: .54, a2: .72, m: .58 };
            const g1 = `linear-gradient(155deg, rgba(255,255,255,0.08) 0%, rgba(${b.tint},${lv.a1}) 48%, rgba(6,8,15,${lv.a2}) 100%)`;
            const ambGrad = bgData
                ? `url("${bgData}")`
                : `radial-gradient(circle at 12% 8%, ${b.orb1} 0%, transparent 48%), radial-gradient(circle at 88% 22%, ${b.orb2} 0%, transparent 48%), radial-gradient(circle at 50% 94%, ${b.orb3} 0%, transparent 52%)`;
            $('bos-vars').textContent = `:host,#app,#fab-bar,#shbg{--base:${baseCol};--amb:${ambGrad};--ambSz:${bgData ? 'cover' : '100% 100%'};--orb1:${b.orb1};--orb2:${b.orb2};--g1:${g1};--gMid:rgba(${b.tint},${lv.m});--gDeep:rgba(6,8,15,${lv.a2});--blur:${lv.bl};--blurHi:${lv.blH};--bd:${b.bd};--sp:${b.sp};--sp2:${b.sp2};--tx:${b.tx};--mu:${b.mu};--rad:${b.rad};--ac:${a};--ac2:${b.ac2};--actx:${actxCol};--as:${rgba(a, .22)};--ag:${rgba(a, .40)};--ag2:${rgba(a, .13)};--gr:#34D399;--or:#FBBF24;--rd:#FB7185}`;
            app.classList.toggle('img', !!bgData);
            app.classList.toggle('oled', !!CFG.oled && !bgData);
            window.BilimNative?.setStatusBar?.(bgData || CFG.oled ? '#000000' : b.st, false);
            window.BilimNative?.setHaptics?.(!!CFG.hap);
        }
        applyStyle();
        getBg().then(v => { if (v) { bgData = v; applyStyle(); } });

        const kz = () => new Date(Date.now() + 18e6), tKey = () => kz().toISOString().slice(0, 10);
        const DAYS = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
        const MONTHS = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
        const TT = { home: 'BilimOS', sched: 'Уроки', grades: 'Оценки', pet: 'Питомец' };
        const fmtD = s => { const kd = kzDate(s); return kd ? kd.slice(8, 10) + '.' + kd.slice(5, 7) : ''; };
        const todayDow = () => { const d = kz().getUTCDay(); return (d >= 1 && d <= 6) ? d : 1; };
        const isOffline = () => location.pathname === '/offline';
        if (isOffline()) sessionStorage.removeItem('bos_web');

        const getStats = () => {
            const st = Object.assign({ streak: 0, lastDay: '', minsToday: 0, minsDay: '', totalMins: 0, gameDay: '', gamePlays: 0 }, LS('bos_stats', {}));
            const tk = tKey();
            if (st.minsDay !== tk) { st.minsToday = 0; st.minsDay = tk; }
            if (st.gameDay !== tk) { st.gamePlays = 0; st.gameDay = tk; }
            return st;
        };
        const addStudyMins = mins => {
            const st = getStats(), tk = tKey();
            const yest = new Date(Date.now() + 18e6 - 864e5).toISOString().slice(0, 10);
            if (st.lastDay !== tk) {
                st.streak = (st.lastDay === yest) ? (st.streak + 1) : 1;
                st.lastDay = tk;
            }
            st.minsToday += mins;
            st.totalMins += mins;
            SS('bos_stats', st);
            return st;
        };

        const getEvents = () => {
            const arr = LS('bos_events', []);
            return Array.isArray(arr) ? arr.filter(x => x && x.title && x.date).sort((a, b) => a.date.localeCompare(b.date)) : [];
        };

        const detectInitialQ = () => {
            const cur = curQNow();
            const mks = Object.entries(window.__bosS.mk || {});
            if (!mks.length) return String(cur);
            const qs = new Set();
            mks.forEach(([k, r]) => {
                const mt = window.__bosS.meta?.[k] || {};
                const dt = r.__dt || r.date || r.formattedScore?.date || r.sor?.date || r.soch?.date || mt.d || '';
                const q = r.__q || mt.q || qOf(dt);
                if (q >= 1 && q <= 4) qs.add(q);
            });
            if (qs.has(cur) || !qs.size) return String(cur);
            return String(Math.max(...qs));
        };

        let tab = 'home', sQ = detectInitialQ(), sD = String(todayDow()), hDay = 'today', gQ = '', gF = 'all', hwFilter = 'open';
        let lastSt = { avg: '—', c5: 0, c4: 0, c3: 0, c2: 0, gpa: '—' };

        // --- PIXEL PET CANVAS (8 Wardrobe Accessories + Speech Bubbles) ---
        let petIv = null, petJump = 0, petHearts = [], petLine = '';
        const stopPetLoop = () => { if (petIv) { clearInterval(petIv); petIv = null; } };
        const pickPetSay = () => {
            const p = getPet(), gNum = parseFloat(lastSt.gpa);
            if (p.h < 35) return 'Хочу кушать! Покорми меня 🥺';
            const pool = [
                'Ты справишься сегодня! ✨',
                'Ещё чуть-чуть до 10-ки! 🔥',
                'Не забудь про фокус-таймер ⏱',
                `Сытость ${p.h}% — полный заряд! ⚡`
            ];
            if (!isNaN(gNum) && gNum >= 4.5) pool.unshift(`GPA ${lastSt.gpa} — ты машина! 🏆`);
            return pool[Math.floor(Math.random() * pool.length)];
        };
        function startPetCanvas(p) {
            stopPetLoop();
            const cv = $('pet-cv'); if (!cv) return;
            const ctx = cv.getContext('2d');
            ctx.imageSmoothingEnabled = false;
            let t = 0;
            const draw = () => {
                if (!cv.isConnected || app.classList.contains('min')) { stopPetLoop(); return; }
                const curP = getPet();
                const curSp = SPRITES[curP.lv >= 10 ? 3 : curP.lv >= 6 ? 2 : curP.lv >= 3 ? 1 : 0];
                t++; ctx.clearRect(0, 0, 128, 128);
                const fr = curSp.f[Math.floor(t / 10) % 2], blink = (t % 60) < 3;
                if (petJump > 0) petJump = Math.max(0, petJump - 1.35);
                const jy = Math.round(Math.sin(Math.min(1, petJump / 10) * Math.PI) * 12);
                const px = 7, ox = 22, oy = 30 - jy;
                ctx.fillStyle = 'rgba(0,0,0,0.34)';
                const sw = Math.max(24, 58 - jy * 2);
                ctx.fillRect(Math.round(64 - sw / 2), 112, sw, 6);
                for (let y = 0; y < 12; y++) for (let x = 0; x < 12; x++) {
                    let ch = fr[y][x]; if (ch === '.') continue;
                    if (blink && (ch === '5' || ch === '4')) ch = '1';
                    ctx.fillStyle = curSp.c[ch] || '#fff';
                    ctx.fillRect(ox + x * px, oy + y * px, px, px);
                }
                if (curP.h < 35 && Math.floor(t / 6) % 2 === 0) {
                    ctx.fillStyle = '#38BDF8'; ctx.fillRect(ox + 9 * px, oy + 3 * px, 4, 8);
                }
                if (curP.g === 'v') {
                    ctx.fillStyle = '#0F172A'; ctx.fillRect(ox + 2 * px, oy + 4 * px, 8 * px, px + 2);
                    ctx.fillStyle = '#38BDF8'; ctx.fillRect(ox + 3 * px, oy + 4 * px, px, 4); ctx.fillRect(ox + 7 * px, oy + 4 * px, px, 4);
                } else if (curP.g === 'c') {
                    ctx.fillStyle = '#FACC15';
                    ctx.fillRect(ox + 3 * px, oy - px, 6 * px, px);
                    ctx.fillRect(ox + 3 * px, oy - 2 * px, px, px);
                    ctx.fillRect(ox + 5.5 * px, oy - 2 * px, px, px);
                    ctx.fillRect(ox + 8 * px, oy - 2 * px, px, px);
                    ctx.fillStyle = '#FB7185'; ctx.fillRect(ox + 5.5 * px, oy - px, px, 4);
                } else if (curP.g === 'cap') {
                    ctx.fillStyle = '#FB7185'; ctx.fillRect(ox + 3 * px, oy - 4, 6 * px, px); ctx.fillRect(ox + 3 * px, oy + 2, 8 * px, 4);
                } else if (curP.g === 'h') {
                    ctx.fillStyle = '#22D3EE';
                    ctx.fillRect(ox + 2 * px, oy - 4, 8 * px, 4);
                    ctx.fillRect(ox + 2, oy + 3 * px, px, 3 * px);
                    ctx.fillRect(ox + 11 * px - 2, oy + 3 * px, px, 3 * px);
                } else if (curP.g === 'scarf') {
                    ctx.fillStyle = '#F43F5E'; ctx.fillRect(ox + 2 * px, oy + 7 * px, 8 * px, px);
                    ctx.fillStyle = '#FDA4AF'; ctx.fillRect(ox + 7 * px, oy + 8 * px, 2 * px, 2 * px);
                } else if (curP.g === 'halo') {
                    const fy = Math.round(Math.sin(t * 0.16) * 2);
                    ctx.fillStyle = '#FEF08A'; ctx.fillRect(ox + 3 * px, oy - 2 * px + fy, 6 * px, 4);
                    ctx.fillStyle = '#FACC15'; ctx.fillRect(ox + 2 * px, oy - 2 * px + 2 + fy, 8 * px, 3);
                } else if (curP.g === 'bolt') {
                    const ang = t * 0.22;
                    ctx.fillStyle = '#FACC15';
                    ctx.fillRect(Math.round(64 + Math.cos(ang) * 46), Math.round(64 + Math.sin(ang) * 38), 6, 6);
                    ctx.fillRect(Math.round(64 + Math.cos(ang + 3.14) * 46), Math.round(64 + Math.sin(ang + 3.14) * 38), 6, 6);
                }
                petHearts = petHearts.filter(h => h.a > 0);
                petHearts.forEach(h => {
                    h.y -= 2.3; h.a -= 0.055;
                    ctx.fillStyle = `rgba(251,113,133,${Math.max(0, h.a)})`;
                    const hx = Math.round(h.x), hy = Math.round(h.y);
                    ctx.fillRect(hx, hy, 4, 4); ctx.fillRect(hx + 6, hy, 4, 4); ctx.fillRect(hx, hy + 4, 10, 4); ctx.fillRect(hx + 3, hy + 8, 4, 4);
                });
            };
            draw();
            petIv = setInterval(draw, 50);
        }

        // --- FOCUS HUB (SVG Ring + Offline Ambient Audio + Streak) ---
        let focIv = null, focLeft = 0, focTotal = 1500, focRun = false;
        const fmtSec = s => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
        const syncFocusTile = () => {
            const ft = $('hb-foc-t'), fs = $('hb-foc-s'), st = getStats();
            if (ft) { ft.textContent = focRun ? fmtSec(focLeft) : fmtSec(focTotal); ft.style.color = focRun ? 'var(--or)' : 'var(--tx)'; }
            if (fs) fs.textContent = focRun ? 'Идёт сессия...' : (st.streak ? `🔥 ${st.streak} дн. • ${st.minsToday}м` : '+15 🪙 • +25 XP');
        };
        const stopFocus = () => { clearInterval(focIv); focIv = null; focRun = false; stopAmbient(); window.BilimNative?.setKeepScreen?.(false); syncFocusTile(); };
        function openFocus() {
            const R = 64, C = 2 * Math.PI * R;
            const drawF = () => {
                const cur = focRun ? focLeft : focTotal;
                const frac = focTotal ? Math.max(0, Math.min(1, cur / focTotal)) : 1;
                if ($('ftm')) $('ftm').textContent = fmtSec(cur);
                if ($('fring')) $('fring').setAttribute('stroke-dashoffset', (C * (1 - frac)).toFixed(2));
                if ($('fgo')) {
                    $('fgo').textContent = focRun ? 'Остановить' : 'Начать фокус';
                    $('fgo').style.background = focRun ? 'linear-gradient(135deg,#EF4444,#F97316)' : '';
                }
                syncFocusTile();
            };
            const st = getStats();
            const sounds = [{ id: 'none', n: 'Тишина' }, { id: 'rain', n: 'Дождь' }, { id: 'space', n: 'Космос' }, { id: 'alpha', n: 'Альфа' }];
            opSh(`<div class="bet" style="margin-bottom:12px">
                    <div class="row" style="gap:8px"><b style="font-size:18px">Фокус-хаб</b>${st.streak ? `<span class="tg" style="color:var(--or)">🔥 ${st.streak} дн.</span>` : ''}</div>
                    <button class="icb" id="fx">${I.close}</button>
                </div>
                <div class="bento-hi cd" style="text-align:center;padding:20px 14px">
                    <div style="position:relative;width:152px;height:152px;margin:0 auto 10px">
                        <svg width="152" height="152" viewBox="0 0 152 152">
                            <circle cx="76" cy="76" r="${R}" fill="none" stroke="rgba(255,255,255,.09)" stroke-width="8"/>
                            <circle id="fring" cx="76" cy="76" r="${R}" fill="none" stroke="var(--ac)" stroke-width="8" stroke-linecap="round" stroke-dasharray="${C.toFixed(2)}" stroke-dashoffset="0" transform="rotate(-90 76 76)" style="transition:stroke-dashoffset .4s linear"/>
                        </svg>
                        <div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center">
                            <div id="ftm" style="font-size:34px;font-weight:900;letter-spacing:1px">${fmtSec(focRun ? focLeft : focTotal)}</div>
                            <div style="font-size:10.5px;color:var(--mu);margin-top:2px">Сегодня: ${st.minsToday} мин</div>
                        </div>
                    </div>
                    <div class="row" style="justify-content:center;gap:8px;margin-top:4px">
                        <button class="b2" id="f-m5" style="padding:6px 12px;font-size:11.5px">−5 мин</button>
                        <span style="font-size:11px;color:var(--mu)">Награда +15 🪙 · +25 XP</span>
                        <button class="b2" id="f-p5" style="padding:6px 12px;font-size:11.5px">+5 мин</button>
                    </div>
                </div>
                <div class="g4" style="margin-bottom:10px">
                    <button class="b2 ${focTotal === 900 ? 'on' : ''}" data-fm="15" style="padding:8px 0">15м</button>
                    <button class="b2 ${focTotal === 1500 ? 'on' : ''}" data-fm="25" style="padding:8px 0">25м</button>
                    <button class="b2 ${focTotal === 2700 ? 'on' : ''}" data-fm="45" style="padding:8px 0">45м</button>
                    <button class="b2 ${focTotal === 300 ? 'on' : ''}" data-fm="5" style="padding:8px 0">5м</button>
                </div>
                <div class="sl" style="margin-top:6px"><span>Фоновый звук (оффлайн)</span></div>
                <div class="g4" style="margin-bottom:14px">${sounds.map(s => `<button class="b2 ${CFG.ambSnd === s.id ? 'on' : ''}" data-asnd="${s.id}" style="padding:8px 2px;font-size:11px">${s.n}</button>`).join('')}</div>
                <button class="bt" id="fgo">${focRun ? 'Остановить' : 'Начать фокус'}</button>`);
            $('fx').onclick = clSh;
            const setDur = sec => { if (focRun) stopFocus(); focTotal = Math.max(60, Math.min(7200, sec)); focLeft = focTotal; drawF(); };
            $('f-m5').onclick = () => { hap('tick'); setDur(focTotal - 300); };
            $('f-p5').onclick = () => { hap('tick'); setDur(focTotal + 300); };
            $('sh').querySelectorAll('[data-fm]').forEach(b => b.onclick = () => {
                hap('tick'); setDur(+b.dataset.fm * 60);
                $('sh').querySelectorAll('[data-fm]').forEach(x => x.classList.toggle('on', x === b));
            });
            $('sh').querySelectorAll('[data-asnd]').forEach(b => b.onclick = () => {
                CFG.ambSnd = b.dataset.asnd; svCfg(); hap('tick');
                $('sh').querySelectorAll('[data-asnd]').forEach(x => x.classList.toggle('on', x === b));
                if (focRun) startAmbient(CFG.ambSnd);
            });
            $('fgo').onclick = () => {
                if (focRun) { stopFocus(); drawF(); updLive(true); return; }
                focLeft = focTotal; focRun = true; hap('ok'); window.BilimNative?.setKeepScreen?.(true);
                startAmbient(CFG.ambSnd);
                focIv = setInterval(() => {
                    focLeft--;
                    drawF();
                    updLive(false);
                    if (focLeft <= 0) {
                        const doneMins = Math.max(1, Math.round(focTotal / 60));
                        stopFocus();
                        addStudyMins(doneMins);
                        const p = getPet(); p.c += 15; p.xp += 25; p.foc = (p.foc || 0) + 1;
                        while (p.xp >= p.lv * 100) { p.xp -= p.lv * 100; p.lv++; }
                        SS('bos_pet21', p); playSnd('coin'); hap('ok'); toast(`Фокус +${doneMins}м • +15 🪙!`); drawF(); render();
                    }
                }, 1000);
                drawF(); updLive(true);
            };
            drawF();
        }
        $('bfoc').onclick = openFocus;
        $('pill').onclick = openFocus;

        const lsOf = d => toArr(window.__bosS.tt?.[String(d)]).sort((a, b) => t2m(a.st) - t2m(b.st) || (a.num || 99) - (b.num || 99));
        const countLessons = () => [1, 2, 3, 4, 5, 6].reduce((a, d) => a + lsOf(d).length, 0);

        function applyShiftAll() {
            const bells = getBells(CFG);
            for (let d = 1; d <= 6; d++) {
                const arr = lsOf(d); if (!arr.length) continue;
                window.__bosS.tt[d] = arr.map((l, i) => {
                    const st = l.man ? l.st : (bells[i] || addM(bells[0], i * (CFG.dur + 10)));
                    return { ...l, num: i + 1, st, en: addM(st, CFG.dur) };
                });
            }
            SS('bos_v21', window.__bosS);
        }

        function openShiftPicker(fromSet = false) {
            opSh(`<div class="bet" style="margin-bottom:10px"><b style="font-size:18px">Выбери смену</b><button class="icb" id="spx">${I.close}</button></div>
                <div style="font-size:12px;color:var(--mu);margin-bottom:12px">По звонкам смены считаются текущий урок, шторка и виджет.</div>
                <div style="display:flex;flex-direction:column;gap:8px">
                    ${Object.entries(SHIFTS).map(([k, v]) => `
                        <button class="b2 ${(CFG.shift || 's2_1400') === k ? 'on' : ''}" data-pick="${k}" style="justify-content:space-between;padding:13px 14px;width:100%">
                            <span>${v.n}</span><span style="font-size:11px;color:var(--mu)">${v.t[0]} – ${v.t[5]}</span>
                        </button>`).join('')}
                </div>`);
            $('spx').onclick = () => {
                if (!CFG.shift) { CFG.shift = 's2_1400'; CFG.shiftAsked = true; svCfg(); }
                fromSet ? openSet() : clSh();
            };
            $('sh').querySelectorAll('[data-pick]').forEach(b => b.onclick = () => {
                CFG.shift = b.dataset.pick; CFG.shiftAsked = true; svCfg();
                if (CFG.shift === 'custom') return openBellsEditor();
                applyShiftAll(); toast('Смена: ' + SHIFTS[CFG.shift].n);
                fromSet ? openSet() : clSh();
                render(); updLive(true);
            });
        }

        const isBot = () => !isOffline() && (/cdn-cgi|challenge/.test(location.href.toLowerCase()) || /moment|checking|ddos|подожд|проверк/i.test(document.title || ''));
        const isAuth = () => !isOffline() && (location.href.includes('login') || location.href.includes('auth') || !!document.querySelector('input[type="password"]'));
        const daySummary = () => [1, 2, 3, 4, 5, 6].map(d => `${DAYS[d]}:${lsOf(d).length}`).join(' ');
        const updFab = () => {
            if (isBot()) $('fi').textContent = 'Проверка (~5 сек)...';
            else if (isAuth()) $('fi').textContent = 'Войди в BilimClass';
            else if (sessionStorage.getItem('bos_web') === 'l') $('fi').textContent = daySummary();
            else $('fi').textContent = `Оценок: ${Object.keys(window.__bosS.mk || {}).length} • Уроков: ${countLessons()}`;
        };
        const showWeb = keep => { stopPetLoop(); app.classList.add('min'); fabBar.classList.add('on'); lock(false); updFab(); if (keep) sessionStorage.setItem('bos_web', keep); };
        const openApp = () => { hap('ok'); sessionStorage.removeItem('bos_web'); app.classList.remove('min'); fabBar.classList.remove('on'); lock(true); render(); };

        if (!isOffline() && (sessionStorage.getItem('bos_web') || isBot() || isAuth())) showWeb(sessionStorage.getItem('bos_web'));
        else lock(true);
        window.__bosIvs.push(setInterval(() => {
            if (isBot() || isAuth()) { if (!app.classList.contains('min')) showWeb(sessionStorage.getItem('bos_web') || ''); updFab(); }
            else if (app.classList.contains('min')) updFab();
        }, 1000));

        $('fab-dom').onclick = async () => {
            hap('tap');
            await window.__bosReplayPerf?.();
            window.__bosScrapeDom?.();
            updFab();
            if (countLessons() > 0) { openApp(); goTab('sched'); toast(`Уроков: ${countLessons()}`); }
            else toast('Открой «Дневник» на сайте');
        };

        function goTab(id, scrollTargetId = '') {
            if (tab === 'pet' && id !== 'pet') stopPetLoop();
            tab = id; hap('tick'); playSnd('click');
            $('ht').textContent = TT[id];
            $('qbw').classList.toggle('hide', id === 'sched' || id === 'pet');
            root.querySelectorAll('#dk button').forEach(b => b.classList.toggle('on', b.dataset.p === id));
            root.querySelectorAll('.pg').forEach(p => p.classList.toggle('on', p.id === 'p-' + id));
            $('mn').scrollTop = 0;
            render();
            if (scrollTargetId) {
                setTimeout(() => { const el = $(scrollTargetId); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 60);
            }
        }
        root.querySelectorAll('#dk button').forEach(b => b.onclick = () => goTab(b.dataset.p));
        root.querySelectorAll('#qb button').forEach(b => b.onclick = () => { sQ = b.dataset.q; hap('tick'); render(); });

        const openWeb = (u, md) => { hap('tick'); clSh(); showWeb(md || 'w'); if (u) window.BilimNative?.loadUrl ? window.BilimNative.loadUrl(u) : (location.href = u); };
        window.__bosRet = md => { sD = String(todayDow()); openApp(); if (md === 'l') { goTab('sched'); toast(`Уроков: ${countLessons()}`); } else toast('Оценки обновлены ✓'); };
        fab.onclick = openApp;
        window.__bosBack = () => {
            if (shBg.classList.contains('on')) { clSh(); return true; }
            if (app.classList.contains('min')) return false;
            if (tab !== 'home') { goTab('home'); return true; }
            return false;
        };

        $('bs').onclick = async () => {
            hap('tap');
            if (isOffline()) return openWeb(base() + '/summary-estimates?type=current', 'm');
            $('bs').classList.add('spin');
            try {
                await window.__bosReplayPerf?.();
                const us = window.__bosS.urls || [];
                if (!us.length) return openWeb(base() + '/summary-estimates?type=current', 'm');
                toast('Обновляем...');
                const h = window.__bosAuth ? { Authorization: window.__bosAuth } : {};
                let ok = 0, unauth = false;
                await Promise.all(us.map(u => fetch(u, { credentials: 'include', headers: h }).then(r => {
                    if (r.ok) ok++; else if (r.status === 401 || r.status === 403) unauth = true;
                }).catch(() => {})));
                if (unauth && !ok) { toast('Нужен вход в аккаунт'); openWeb(base() + '/summary-estimates?type=current', 'm'); }
                else { toast(ok ? 'Данные обновлены ✓' : 'Нет сети'); render(); }
            } finally {
                setTimeout(() => $('bs')?.classList.remove('spin'), 350);
            }
        };

        // --- GRADES CALCULATION ---
        const evalTotal = (fP, sP, cP) => {
            if (cP != null) {
                let w = .5, sum = cP * .5;
                if (fP != null) { sum += fP * .25; w += .25; }
                if (sP != null) { sum += sP * .25; w += .25; }
                return sum / w;
            }
            return (fP != null && sP != null) ? (fP + sP) / 2 : (fP ?? sP ?? null);
        };

        function calcQuarter(qNum) {
            const S = window.__bosS, mp = {};
            Object.values(S.sub || {}).forEach(s => mp[s.id] = { ...s, fo: [], sor: [], soch: [] });
            const all = [];
            Object.entries(S.mk || {}).forEach(([k, r]) => {
                if (!r || typeof r !== 'object') return;
                const mt = S.meta?.[k] || {};
                const dt = r.__dt || r.date || r.formattedScore?.date || r.sor?.date || r.soch?.date || mt.d || '';
                const rQ = r.__q || mt.q || qOf(dt);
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

        const donutSvg = (c5, c4, c3, c2, avgTxt) => {
            const tot = c5 + c4 + c3 + c2, R = 26, C = 2 * Math.PI * R;
            if (!tot) return `<svg width="72" height="72" viewBox="0 0 72 72" style="flex-shrink:0"><circle cx="36" cy="36" r="${R}" fill="none" stroke="rgba(255,255,255,.12)" stroke-width="6.5" stroke-dasharray="4 4"/><text x="36" y="40" text-anchor="middle" fill="var(--mu)" font-size="11.5" font-weight="800">—</text></svg>`;
            const sl = [[c5, '#34D399'], [c4, '#38BDF8'], [c3, '#FBBF24'], [c2, '#FB7185']].filter(x => x[0] > 0), gap = sl.length > 1 ? 3.5 : 0;
            let off = 0;
            const arcs = sl.map(([cnt, col]) => {
                const len = (cnt / tot) * C;
                const el = `<circle cx="36" cy="36" r="${R}" fill="none" stroke="${col}" stroke-width="6.5" stroke-dasharray="${Math.max(1, len - gap).toFixed(2)} ${C.toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}" stroke-linecap="round" transform="rotate(-90 36 36)"/>`;
                off += len; return el;
            }).join('');
            return `<svg width="72" height="72" viewBox="0 0 72 72" style="flex-shrink:0"><circle cx="36" cy="36" r="${R}" fill="none" stroke="rgba(255,255,255,.08)" stroke-width="6.5"/>${arcs}<text x="36" y="40" text-anchor="middle" fill="var(--tx)" font-size="12" font-weight="900">${esc(avgTxt)}</text></svg>`;
        };

        const ttCompactJson = () => {
            const out = {};
            for (let d = 1; d <= 6; d++) { const a = lsOf(d); if (a.length) out[d] = a.map(x => ({ st: x.st, en: x.en, nm: x.nm, rm: x.rm || '' })); }
            return JSON.stringify(out);
        };
        function getLive() {
            const k = kz(), dw = k.getUTCDay(), nm = k.getUTCHours() * 60 + k.getUTCMinutes(), ls = (dw >= 1 && dw <= 6) ? lsOf(dw) : [];
            let nd = (dw === 0 || dw === 6) ? 1 : dw + 1;
            for (let step = 1; step <= 7; step++) { const cand = (dw + step) % 7; if (cand >= 1 && cand <= 6 && lsOf(cand).length) { nd = cand; break; } }
            for (let i = 0; i < ls.length; i++) {
                const l = ls[i], s = t2m(l.st), e = t2m(l.en);
                if (nm >= s && nm < e) return { m: 'now', dw, l, nxt: ls[i + 1] || null, lf: e - nm, pc: Math.round((nm - s) / Math.max(1, e - s) * 100), nd, nls: lsOf(nd), tls: ls };
                if (nm < s) return { m: 'wait', dw, l, nxt: ls[i + 1] || null, lf: s - nm, f: i === 0, nd, nls: lsOf(nd), tls: ls };
            }
            return { m: 'done', dw, nd, nls: lsOf(nd), tls: ls };
        }

        let lastW = '', lastN = '';
        function updLive(force) {
            const k = kz(), hr = k.getUTCHours(), mn = k.getUTCMinutes();
            const gText = hr < 5 ? 'Поздняя учёба' : hr < 12 ? 'Доброе утро' : hr < 18 ? 'Добрый день' : 'Добрый вечер';
            if ($('greet')) $('greet').textContent = `${gText} · ${k.getUTCDate()} ${MONTHS[k.getUTCMonth()]}`;
            if ($('clock')) $('clock').textContent = `${String(hr).padStart(2, '0')}:${String(mn).padStart(2, '0')}`;

            const lv = getLive();
            let tx = isOffline() ? 'Оффлайн-кэш' : `${VER}`, dt = 'var(--ac)';
            if (focRun) { tx = `Фокус • ${fmtSec(focLeft)}`; dt = 'var(--or)'; }
            else if (lv.m === 'now') { const sn = lv.l.nm.length > 16 ? lv.l.nm.slice(0, 15).trim() + '…' : lv.l.nm; tx = `${sn} • ${lv.lf}м`; dt = 'var(--gr)'; }
            else if (lv.m === 'wait') { tx = `${lv.f ? 'Скоро' : 'Перемена'} • ${lv.lf}м`; }
            if (iMsg) { tx = iMsg; dt = 'var(--gr)'; }
            if ($('it') && $('it').textContent !== tx) $('it').textContent = tx;
            if ($('pdot')) { $('pdot').style.background = dt; $('pdot').style.boxShadow = `0 0 8px ${dt}`; }

            const hwOpen = LS('bos_hw9', []).filter(x => !x.d).length, bdg = $('hw-bdg');
            if (bdg) { bdg.style.display = hwOpen ? 'block' : 'none'; bdg.textContent = hwOpen; }

            if (CFG.notif && (lv.m === 'now' || lv.m === 'wait')) {
                const nt = lv.m === 'now' ? `${lv.l.nm} • ост. ${lv.lf} мин` : `${lv.f ? 'Скоро' : 'Перемена'}: ${lv.l.nm} через ${lv.lf} мин`;
                const ns = lv.m === 'now' ? `${lv.l.st}–${lv.l.en}${lv.l.rm ? ' • Каб. ' + lv.l.rm : ''}` : `Начало в ${lv.l.st}${lv.l.rm ? ' • Каб. ' + lv.l.rm : ''}`;
                if (nt + ns !== lastN) { lastN = nt + ns; window.BilimNative?.setNotif?.(nt, ns); }
            } else if (lastN || !CFG.notif) { lastN = ''; window.BilimNative?.clearNotif?.(); }

            const ttJ = ttCompactJson(), qL = sQ === 'all' ? 'ГОД' : sQ + ' ЧЕТВЕРТЬ';
            const wk = [ttJ, lastSt.avg, lastSt.c5, lastSt.c4, lastSt.gpa, qL, CFG.wStyle, CFG.ac, CFG.wAvg].join('|');
            if (force || wk !== lastW) {
                lastW = wk;
                window.BilimNative?.syncWidget?.(ttJ, lastSt.avg, lastSt.c5, lastSt.c4, lastSt.gpa, qL, CFG.wStyle, CFG.ac, !!CFG.wAvg);
            }
        }
        window.__bosResume = () => { updLive(true); if (tab === 'home' || tab === 'sched') render(); };

        const gCol = (m, mx = 10) => { const r = mx ? m / mx : 0; return r >= .85 ? 'var(--gr)' : r >= .65 ? 'var(--ac)' : r >= .4 ? 'var(--or)' : 'var(--rd)'; };
        const mkBg = mk => mk === 5 ? 'rgba(52,211,153,.18);color:var(--gr)' : mk === 4 ? 'rgba(56,189,248,.18);color:var(--ac)' : mk === 3 ? 'rgba(251,191,36,.18);color:var(--or)' : 'rgba(251,113,133,.18);color:var(--rd)';

        // --- NEW FEATURE 1: DEEP GRADE ANALYTICS & QUARTER TREND CHART ---
        function openAnalytics() {
            const qAvgs = [1, 2, 3, 4].map(n => {
                const grd = calcQuarter(n).list.filter(s => s.pct != null);
                return { q: n, avg: grd.length ? +(grd.reduce((a, b) => a + b.pct, 0) / grd.length).toFixed(1) : null, cnt: grd.length };
            });
            const { list } = getGrades(sQ), grd = list.filter(s => s.pct != null);
            const sortedDesc = [...grd].sort((a, b) => b.pct - a.pct);
            const top3 = sortedDesc.slice(0, 3);
            const risk3 = [...grd].filter(s => s.mk < 5).sort((a, b) => a.to5 - b.to5).slice(0, 3);
            const tot = grd.length || 1;
            const c5 = grd.filter(s => s.mk === 5).length, c4 = grd.filter(s => s.mk === 4).length, c3 = grd.filter(s => s.mk === 3).length, c2 = grd.filter(s => s.mk === 2).length;
            const curGpaNum = grd.length ? grd.reduce((a, b) => a + b.mk, 0) / grd.length : 0;
            const boostGpa = grd.length && risk3.length ? ((grd.reduce((a, b) => a + b.mk, 0) + 1) / grd.length).toFixed(2) : null;

            // Build SVG Sparkline across Q1–Q4
            const W = 320, H = 112, padX = 32, padY = 22;
            const pts = qAvgs.map((x, i) => ({
                x: padX + (i * (W - padX * 2) / 3),
                y: x.avg != null ? (H - padY - ((Math.max(40, Math.min(100, x.avg)) - 40) / 60) * (H - padY * 2)) : null,
                ...x
            }));
            const validPts = pts.filter(p => p.y != null);
            const poly = validPts.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
            const area = validPts.length >= 2 ? `${validPts[0].x},${H - padY} ${poly} ${validPts[validPts.length - 1].x},${H - padY}` : '';

            opSh(`<div class="bet" style="margin-bottom:12px"><b style="font-size:19px">Аналитика оценок</b><button class="icb" id="anx">${I.close}</button></div>
                <div class="bento-hi cd">
                    <div class="blbl" style="margin-bottom:6px"><span>Динамика по четвертям</span><span style="color:var(--ac)">${sQ === 'all' ? 'Весь год' : sQ + ' четверть'}</span></div>
                    <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:112px;overflow:visible">
                        <defs><linearGradient id="ag" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="var(--ac)" stop-opacity="0.35"/><stop offset="100%" stop-color="var(--ac)" stop-opacity="0"/></linearGradient></defs>
                        <line x1="${padX}" y1="${padY}" x2="${W - padX}" y2="${padY}" stroke="rgba(255,255,255,.07)" stroke-dasharray="3 4"/>
                        <line x1="${padX}" y1="${H / 2}" x2="${W - padX}" y2="${H / 2}" stroke="rgba(255,255,255,.07)" stroke-dasharray="3 4"/>
                        <line x1="${padX}" y1="${H - padY}" x2="${W - padX}" y2="${H - padY}" stroke="rgba(255,255,255,.1)"/>
                        ${area ? `<polygon points="${area}" fill="url(#ag)"/>` : ''}
                        ${validPts.length >= 2 ? `<polyline points="${poly}" fill="none" stroke="var(--ac)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>` : ''}
                        ${pts.map(p => p.y != null
                            ? `<circle cx="${p.x}" cy="${p.y}" r="5" fill="var(--ac)" stroke="#05070C" stroke-width="2"/><text x="${p.x}" y="${p.y - 10}" text-anchor="middle" fill="var(--tx)" font-size="11" font-weight="800">${p.avg}%</text><text x="${p.x}" y="${H - 4}" text-anchor="middle" fill="var(--mu)" font-size="10" font-weight="700">${p.q} ч.</text>`
                            : `<circle cx="${p.x}" cy="${H - padY}" r="3.5" fill="rgba(255,255,255,.2)"/><text x="${p.x}" y="${H - 4}" text-anchor="middle" fill="var(--mu)" font-size="10">${p.q} ч.</text>`).join('')}
                    </svg>
                    <div style="display:flex;height:8px;border-radius:99px;overflow:hidden;gap:2px;margin-top:8px;background:rgba(255,255,255,.06)">
                        ${c5 ? `<div style="width:${(c5 / tot * 100).toFixed(1)}%;background:#34D399"></div>` : ''}
                        ${c4 ? `<div style="width:${(c4 / tot * 100).toFixed(1)}%;background:#38BDF8"></div>` : ''}
                        ${c3 ? `<div style="width:${(c3 / tot * 100).toFixed(1)}%;background:#FBBF24"></div>` : ''}
                        ${c2 ? `<div style="width:${(c2 / tot * 100).toFixed(1)}%;background:#FB7185"></div>` : ''}
                    </div>
                    <div class="bet" style="margin-top:8px;font-size:11px;color:var(--mu)">
                        <span><i class="dot" style="background:#34D399"></i>5: ${c5}</span>
                        <span><i class="dot" style="background:#38BDF8"></i>4: ${c4}</span>
                        <span><i class="dot" style="background:#FBBF24"></i>3: ${c3}</span>
                        <span><i class="dot" style="background:#FB7185"></i>2: ${c2}</span>
                    </div>
                </div>
                ${boostGpa && risk3[0] ? `<div class="bento cd" style="padding:11px 14px;border-color:rgba(52,211,153,.3)">
                    <div style="font-size:11px;font-weight:800;color:var(--gr)">ПРОГНОЗ РОСТА GPA</div>
                    <div style="font-size:12.5px;margin-top:3px">Подтяни <b>${esc(risk3[0].name)}</b> (+${risk3[0].to5}%) → GPA вырастет с <b>${curGpaNum.toFixed(2)}</b> до <b style="color:var(--gr)">${boostGpa}</b></div>
                </div>` : ''}
                <div class="g2">
                    <div class="bento cd" style="padding:12px">
                        <div class="blbl" style="margin-bottom:7px;color:var(--gr)"><span>Топ предметы</span></div>
                        ${top3.map(s => `<div class="bet" style="font-size:12px;padding:4px 0"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(s.name)}</span><b style="color:var(--gr)">${s.pct.toFixed(0)}%</b></div>`).join('') || '<span style="font-size:11px;color:var(--mu)">Нет данных</span>'}
                    </div>
                    <div class="bento cd" style="padding:12px">
                        <div class="blbl" style="margin-bottom:7px;color:var(--or)"><span>Точки роста</span></div>
                        ${risk3.map(s => `<div class="bet" data-ansi="${s.id}" style="font-size:12px;padding:4px 0;cursor:pointer"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(s.name)}</span><b style="color:var(--or)">${s.pct.toFixed(0)}%</b></div>`).join('') || '<span style="font-size:11px;color:var(--gr)">Все пятёрки! 🏆</span>'}
                    </div>
                </div>`);
            $('anx').onclick = clSh;
            $('sh').querySelectorAll('[data-ansi]').forEach(el => el.onclick = () => {
                const f = list.find(x => x.id === el.dataset.ansi);
                if (f) openSubj(f);
            });
        }

        // --- NEW FEATURE 2: EXAMS / БЖБ / ТЖБ / HOLIDAYS COUNTDOWN MANAGER ---
        function openDeadlines() {
            const evs = getEvents();
            const presets = [
                { title: 'Конец 2 четверти', date: `${savedYear()}-12-26`, kind: 'Каникулы' },
                { title: 'ТЖБ неделя', date: new Date(Date.now() + 18e6 + 7 * 864e5).toISOString().slice(0, 10), kind: 'ТЖБ' }
            ];
            opSh(`<div class="bet" style="margin-bottom:12px"><b style="font-size:19px">Дедлайны и экзамены</b><button class="icb" id="dlx">${I.close}</button></div>
                <div class="bento cd">
                    <div class="blbl" style="margin-bottom:8px"><span>Добавить событие</span></div>
                    <input class="ip" id="dlt" placeholder="Например: ТЖБ по Алгебре" style="margin-bottom:8px">
                    <div class="g2" style="margin-bottom:8px">
                        <input class="ip" id="dld" type="date" value="${new Date(Date.now() + 18e6 + 3 * 864e5).toISOString().slice(0, 10)}">
                        <select class="ip" id="dlk"><option value="БЖБ">БЖБ</option><option value="ТЖБ">ТЖБ</option><option value="Экзамен">Экзамен</option><option value="Олимпиада">Олимпиада</option><option value="Каникулы">Каникулы</option></select>
                    </div>
                    <button class="bt" id="dladd">Добавить отсчёт</button>
                </div>
                ${!evs.length ? `<div class="chips" style="margin-bottom:6px">${presets.map((pr, i) => `<button class="chip" data-dlpr="${i}">+ ${pr.title}</button>`).join('')}</div>` : ''}
                <div class="bento cd" style="padding:8px 14px">
                    ${evs.map(e => {
                        const d = dateDiffDays(e.date);
                        const lbl = d < 0 ? 'Прошло' : d === 0 ? 'Сегодня!' : d === 1 ? 'Завтра!' : `Через ${d} дн.`;
                        const col = d <= 1 ? 'var(--rd)' : d <= 5 ? 'var(--or)' : 'var(--gr)';
                        return `<div class="bet list-item">
                            <div style="min-width:0"><div style="font-size:13.5px;font-weight:800">${esc(e.title)}</div>
                            <div style="margin-top:3px;display:flex;gap:5px"><span class="tg">${esc(e.kind)}</span><span class="tg">${fmtD(e.date)}</span></div></div>
                            <div class="row" style="gap:6px;flex-shrink:0"><span class="tg" style="color:${col};font-weight:850">${lbl}</span><button class="icb" data-dldel="${e.id}" style="width:28px;height:28px;border-radius:9px;color:var(--mu)">${I.close}</button></div>
                        </div>`;
                    }).join('') || '<div style="font-size:12px;color:var(--mu);padding:6px 0">Пока нет событий — добавь БЖБ, ТЖБ или каникулы</div>'}
                </div>`);
            $('dlx').onclick = clSh;
            $('dladd').onclick = () => {
                const title = $('dlt').value.trim(), date = $('dld').value, kind = $('dlk').value;
                if (!title || !date) { toast('Укажи название и дату'); return; }
                const arr = getEvents();
                arr.push({ id: 'ev_' + Date.now(), title, date, kind });
                SS('bos_events', arr); hap('ok'); openDeadlines(); render();
            };
            $('sh').querySelectorAll('[data-dlpr]').forEach(b => b.onclick = () => {
                const pr = presets[+b.dataset.dlpr], arr = getEvents();
                arr.push({ id: 'ev_' + Date.now(), ...pr });
                SS('bos_events', arr); hap('ok'); openDeadlines(); render();
            });
            $('sh').querySelectorAll('[data-dldel]').forEach(b => b.onclick = () => {
                const arr = getEvents().filter(x => x.id !== b.dataset.dldel);
                SS('bos_events', arr); hap('tick'); openDeadlines(); render();
            });
        }

        // --- NEW FEATURE 3: FULL 6-DAY WEEK OVERVIEW & SHARE ---
        const formatScheduleText = onlyDay => {
            const days = onlyDay ? [+onlyDay] : [1, 2, 3, 4, 5, 6];
            return days.map(d => {
                const arr = lsOf(d);
                if (!arr.length) return '';
                return `📅 ${DAYS[d]}:\n` + arr.map((l, i) => `${i + 1}. ${l.nm} (${l.st}${l.rm ? ', каб. ' + l.rm : ''})`).join('\n');
            }).filter(Boolean).join('\n\n') || 'Расписание пустое';
        };
        function openWeekOverview() {
            const td = todayDow();
            opSh(`<div class="bet" style="margin-bottom:12px">
                    <b style="font-size:19px">Неделя целиком</b>
                    <div class="row" style="gap:6px"><button class="b2" id="wkcp" style="padding:7px 10px;font-size:11px">${I.copy}<span>Копировать</span></button><button class="icb" id="wkx">${I.close}</button></div>
                </div>
                <div class="g2">${[1, 2, 3, 4, 5, 6].map(d => {
                    const arr = lsOf(d);
                    return `<div class="bento cd tap" data-wkd="${d}" style="margin:0;padding:11px 12px;cursor:pointer;border-color:${d === td ? 'var(--ac)' : 'var(--bd)'}">
                        <div class="bet" style="margin-bottom:6px"><b style="font-size:13px;color:${d === td ? 'var(--ac)' : 'var(--tx)'}">${DAYS[d]}</b><span class="tg">${arr.length} ур.</span></div>
                        ${arr.slice(0, 7).map((l, i) => `<div style="font-size:11px;color:var(--mu);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;line-height:1.55"><b style="color:var(--tx)">${i + 1}.</b> ${esc(l.nm)}</div>`).join('') || '<div style="font-size:11px;color:var(--mu)">Выходной</div>'}
                    </div>`;
                }).join('')}</div>`);
            $('wkx').onclick = clSh;
            $('wkcp').onclick = () => {
                const txt = formatScheduleText(null);
                window.BilimNative?.copyText ? window.BilimNative.copyText(txt) : navigator.clipboard?.writeText?.(txt);
                hap('ok'); toast('Неделя скопирована ✓');
            };
            $('sh').querySelectorAll('[data-wkd]').forEach(el => el.onclick = () => {
                sD = el.dataset.wkd; clSh(); goTab('sched');
            });
        }

        // --- NEW FEATURE 4: STUDENT TOOLKIT (KZ Order-125 Calc + Random Picker) ---
        function openToolkit() {
            const subs = Object.values(window.__bosS.sub || {}).map(s => s.name).filter(Boolean);
            opSh(`<div class="bet" style="margin-bottom:12px"><b style="font-size:19px">Утилиты ученика</b><button class="icb" id="tkx">${I.close}</button></div>
                <div class="bento-hi cd">
                    <div class="blbl" style="margin-bottom:8px"><span>Калькулятор % и оценки (РК)</span></div>
                    <div class="g2" style="margin-bottom:10px">
                        <div><div style="font-size:10.5px;color:var(--mu);margin-bottom:4px">Твой балл</div><input class="ip" id="ck-g" type="number" value="13"></div>
                        <div><div style="font-size:10.5px;color:var(--mu);margin-bottom:4px">Максимум</div><input class="ip" id="ck-m" type="number" value="15"></div>
                    </div>
                    <div class="bet" id="ck-out" style="padding:10px 12px;border-radius:14px;background:rgba(255,255,255,.06);border:1px solid var(--bd)"></div>
                    <div style="font-size:10.5px;color:var(--mu);margin-top:8px">Шкала: <b>5</b> (85–100%) · <b>4</b> (65–84%) · <b>3</b> (40–64%) · <b>2</b> (0–39%)</div>
                </div>
                <div class="bento cd">
                    <div class="blbl" style="margin-bottom:8px"><span>Рандомайзер (число / предмет)</span></div>
                    <div class="g2" style="margin-bottom:8px">
                        <button class="b2" id="rn-num">Число 1–30</button>
                        <button class="b2" id="rn-sub">Случайный предмет</button>
                    </div>
                    <div id="rn-out" style="text-align:center;font-size:16px;font-weight:900;color:var(--ac);padding:10px;border-radius:12px;background:rgba(255,255,255,.045);border:1px solid var(--bd)">Нажми кнопку выше</div>
                </div>`);
            $('tkx').onclick = clSh;
            const calcNow = () => {
                const g = Math.max(0, parseFloat($('ck-g').value) || 0), m = Math.max(1, parseFloat($('ck-m').value) || 1);
                const p = Math.min(100, (g / m) * 100), mk = p >= 84.5 ? 5 : p >= 64.5 ? 4 : p >= 39.5 ? 3 : 2;
                const nextT = mk < 3 ? 39.5 : mk < 4 ? 64.5 : mk < 5 ? 84.5 : null;
                const needPts = nextT != null ? Math.max(0, Math.ceil((nextT / 100) * m - g)) : 0;
                $('ck-out').innerHTML = `<div><div style="font-size:22px;font-weight:900">${p.toFixed(1)}%</div><div style="font-size:11px;color:var(--mu)">${nextT ? `До «${mk + 1}» нужно ещё +${needPts} б.` : 'Отличный результат ✓'}</div></div>
                    <div class="pill" style="background:${mkBg(mk)}">${mk}</div>`;
            };
            $('ck-g').oninput = calcNow; $('ck-m').oninput = calcNow; calcNow();
            $('rn-num').onclick = () => { hap('tick'); $('rn-out').textContent = `🎲 Выпало число: ${Math.floor(Math.random() * 30) + 1}`; };
            $('rn-sub').onclick = () => {
                hap('tick');
                const pool = subs.length ? subs : ['Алгебра', 'Физика', 'Информатика', 'История', 'Английский'];
                $('rn-out').textContent = `📚 Учим сейчас: ${pool[Math.floor(Math.random() * pool.length)]}`;
            };
        }

        // --- NEW FEATURE 5: MINI-GAME "ПОЙМАЙ 10-КУ!" ---
        function openMiniGame() {
            const st = getStats(), canReward = st.gamePlays < 3;
            let score = 0, left = 20;
            opSh(`<div class="bet" style="margin-bottom:8px">
                    <div class="row" style="gap:8px"><b style="font-size:18px">Поймай 10-ку!</b><span class="tg" style="color:var(--or)">${canReward ? `Награда ${3 - st.gamePlays}/3` : 'Тренировка'}</span></div>
                    <button class="icb" id="gmx">${I.close}</button>
                </div>
                <div class="bet" style="font-size:13px;font-weight:800;margin-bottom:4px">
                    <span>Счёт: <b id="gm-sc" style="color:var(--gr)">0</b></span>
                    <span>Время: <b id="gm-tm" style="color:var(--ac)">20с</b></span>
                </div>
                <div class="arena" id="gm-ar"><div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:var(--mu);font-size:13px;font-weight:700">Лови «10» и «9», избегай «2»!</div></div>
                <button class="bt" id="gm-go">Старт игры (20 сек)</button>`);
            $('gmx').onclick = clSh;
            $('gm-go').onclick = () => {
                stopGame(); score = 0; left = 20;
                const ar = $('gm-ar'); ar.innerHTML = '';
                $('gm-sc').textContent = '0'; $('gm-tm').textContent = '20с';
                $('gm-go').disabled = true; $('gm-go').style.opacity = '.5';
                const spawn = () => {
                    if (!ar.isConnected) return stopGame();
                    const r = Math.random();
                    const kind = r < 0.48 ? { t: '10', pts: 2, bg: 'linear-gradient(135deg,#10B981,#34D399)', col: '#03120B' }
                        : r < 0.74 ? { t: '9', pts: 1, bg: 'linear-gradient(135deg,#0EA5E9,#38BDF8)', col: '#04101D' }
                        : { t: '2', pts: -3, bg: 'linear-gradient(135deg,#E11D48,#FB7185)', col: '#FFFFFF' };
                    const el = document.createElement('div');
                    el.className = 'orb-t';
                    el.textContent = kind.t;
                    el.style.cssText = `background:${kind.bg};color:${kind.col};left:${8 + Math.random() * 76}%;top:${8 + Math.random() * 72}%;`;
                    el.onclick = () => {
                        score = Math.max(0, score + kind.pts);
                        $('gm-sc').textContent = String(score);
                        playSnd(kind.pts > 0 ? 'coin' : 'bad');
                        hap(kind.pts > 0 ? 'tick' : 'heavy');
                        el.remove();
                    };
                    ar.appendChild(el);
                    setTimeout(() => { if (el.isConnected) el.remove(); }, 1350);
                };
                spawn();
                gameSp = setInterval(spawn, 620);
                gameIv = setInterval(() => {
                    left--;
                    if ($('gm-tm')) $('gm-tm').textContent = `${left}с`;
                    if (left <= 0) {
                        stopGame(); ar.innerHTML = '';
                        const cst = getStats();
                        let rewardTxt = 'Режим тренировки завершён!';
                        if (cst.gamePlays < 3) {
                            const coins = Math.min(25, Math.max(5, score));
                            cst.gamePlays++; SS('bos_stats', cst);
                            const p = getPet(); p.c += coins; p.xp += 10;
                            while (p.xp >= p.lv * 100) { p.xp -= p.lv * 100; p.lv++; }
                            SS('bos_pet21', p);
                            rewardTxt = `Награда: +${coins} 🪙 и +10 XP!`;
                            toast(`+${coins} 🪙 в мини-игре!`);
                        }
                        ar.innerHTML = `<div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:16px">
                            <div style="font-size:28px;font-weight:900;color:var(--gr)">Счёт: ${score}</div>
                            <div style="font-size:13px;color:var(--tx);margin-top:6px">${rewardTxt}</div>
                        </div>`;
                        $('gm-go').disabled = false; $('gm-go').style.opacity = '1'; $('gm-go').textContent = 'Сыграть ещё раз';
                        updatePetStatsUI();
                    }
                }, 1000);
            };
        }

        // --- ENHANCED SUBJECT DETAIL, БЖБ/ТЖБ PREDICTOR & NOTES ---
        function openSubj(s) {
            const notes = LS('bos_notes', {});
            const curNote = notes[s.id] || '';
            if (s.st === 'credit') {
                opSh(`<div class="bet" style="margin-bottom:12px"><b style="font-size:18px">${esc(s.name)}</b><button class="icb" id="sx">${I.close}</button></div>
                    <div class="bento-hi cd" style="text-align:center;padding:22px"><div style="font-size:24px;font-weight:900;color:var(--gr)">Зачётный предмет</div><div style="font-size:12px;color:var(--mu);margin-top:6px">Оценка в процентах не выставляется</div></div>
                    <textarea class="ip" id="snote" rows="2" placeholder="Заметка по предмету (учитель, требования)..." style="resize:none">${esc(curNote)}</textarea>`);
                $('sx').onclick = clSh;
                $('snote').oninput = e => { notes[s.id] = e.target.value; SS('bos_notes', notes); };
                return;
            }
            const initSim = () => ({
                fo: s.fo.map(x => ({ ...x })),
                sr: s.sG, sM: s.sM || 15, hS: s.sM > 0,
                sc: s.cG, cM: s.cM || (s.pt === 'halfyear' ? 0 : 25), hC: s.cM > 0
            });
            let st = initSim();
            const sOpts = [...new Set([10, 12, 15, 20, 25, s.sM].filter(v => v > 0))].sort((a, b) => a - b);
            const cOpts = [...new Set([20, 25, 30, 40, s.cM].filter(v => v > 0))].sort((a, b) => a - b);

            opSh(`<div class="bet" style="margin-bottom:12px">
                    <b style="font-size:18px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(s.name)}</b>
                    <div class="row" style="gap:6px"><button class="b2" id="srst" style="padding:7px 10px;font-size:11px">Сброс</button><button class="icb" id="sx">${I.close}</button></div>
                </div>
                <div class="bento-hi cd">
                    <div class="bet">
                        <div>
                            <div style="font-size:10px;font-weight:800;letter-spacing:.7px;color:var(--mu);text-transform:uppercase">Итог в симуляторе</div>
                            <div id="spct" style="font-size:32px;font-weight:900;line-height:1.15;margin-top:2px">0%</div>
                            <div id="sn5" style="font-size:12px;color:var(--gr);font-weight:700;margin-top:4px"></div>
                        </div>
                        <div class="pill" id="sgr" style="width:48px;height:48px;font-size:22px">—</div>
                    </div>
                    <div id="spred" style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px"></div>
                </div>
                <div class="bento cd">
                    <div class="blbl" style="margin-bottom:6px"><span>ФО оценки (нажми чтобы убрать)</span><span id="sfo-avg"></span></div>
                    <div id="sfo" style="margin-bottom:10px"></div>
                    <div class="g5" style="margin-bottom:14px">${[10, 9, 8, 7, 6].map(n => `<button class="b2" data-ad="${n}" style="padding:8px 0">+${n}</button>`).join('')}</div>
                    <div class="bet" style="font-size:12px;margin-bottom:6px">
                        <span class="row" style="gap:6px"><b>БЖБ</b><button class="tg" id="tsr" style="cursor:pointer"></button><button class="tg" id="msr" style="cursor:pointer"></button></span>
                        <b id="ssv" style="color:var(--ac)"></b>
                    </div>
                    <input type="range" id="rsr" min="0" max="${st.sM}" value="${st.hS ? st.sr : 0}" style="width:100%;margin-bottom:${st.cM ? '14px' : '2px'}">
                    ${st.cM ? `
                        <div class="bet" style="font-size:12px;margin-bottom:6px">
                            <span class="row" style="gap:6px"><b>ТЖБ</b><button class="tg" id="tsc" style="cursor:pointer"></button><button class="tg" id="msc" style="cursor:pointer"></button></span>
                            <b id="scv" style="color:var(--ac)"></b>
                        </div>
                        <input type="range" id="rsc" min="0" max="${st.cM}" value="${st.hC ? st.sc : 0}" style="width:100%">
                    ` : ''}
                </div>
                ${(s.sor.length || s.soch.length) ? `<div class="bento cd" style="padding:11px 14px">
                    <div class="blbl" style="margin-bottom:6px"><span>Реальные работы</span></div>
                    <div style="display:flex;flex-wrap:wrap;gap:6px">
                        ${s.sor.map((x, i) => `<span class="tg" style="color:var(--tx)">БЖБ ${i + 1}: <b style="color:${gCol(x.m, x.mx)}">${x.m}/${x.mx}</b>${x.d ? ' · ' + x.d : ''}</span>`).join('')}
                        ${s.soch.map(x => `<span class="tg" style="color:var(--tx)">ТЖБ: <b style="color:${gCol(x.m, x.mx)}">${x.m}/${x.mx}</b>${x.d ? ' · ' + x.d : ''}</span>`).join('')}
                    </div>
                </div>` : ''}
                <div class="bento cd" style="padding:11px 14px">
                    <div class="blbl" style="margin-bottom:6px"><span>Личная заметка по предмету</span></div>
                    <textarea class="ip" id="snote" rows="2" placeholder="Учитель, тема БЖБ, страница учебника..." style="resize:none;padding:9px 11px;font-size:12.5px">${esc(curNote)}</textarea>
                </div>`);

            const drawChips = () => {
                $('sfo').innerHTML = st.fo.map((x, i) => `<span data-rm="${i}" class="ch" style="cursor:pointer;border-color:${rgba(gCol(x.m, x.mx) === 'var(--gr)' ? '#34D399' : '#38BDF8', .25)}">${x.m}/${x.mx}${x.d ? `<small style="color:var(--mu);font-weight:600">${x.d}</small>` : ''} <span style="opacity:.6">×</span></span>`).join('')
                    || '<span style="font-size:11.5px;color:var(--mu)">Нет ФО — добавь кнопками ниже</span>';
                $('sfo').querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { st.fo.splice(+b.dataset.rm, 1); hap('tick'); drawChips(); updSim(); });
            };
            const updSim = () => {
                const fG = st.fo.reduce((a, b) => a + b.m, 0), fM = st.fo.reduce((a, b) => a + b.mx, 0);
                const fP = fM ? fG / fM * 100 : null, sP = (st.hS && st.sM) ? st.sr / st.sM * 100 : null, cP = (st.hC && st.cM) ? st.sc / st.cM * 100 : null;
                const tt = evalTotal(fP, sP, cP);
                const gr = tt == null ? null : (tt >= 84.5 ? 5 : tt >= 64.5 ? 4 : tt >= 39.5 ? 3 : 2);
                const target = (tt != null && tt < 64.5) ? 64.5 : 84.5, lbl = target === 64.5 ? '«4»' : '«5»';
                let need = tt == null ? 'Добавь оценки для расчёта' : (tt >= 84.5 ? 'Отлично — выходит «5» ✓' : 'Подтяни БЖБ/ТЖБ или добавь ФО');
                const preds = [];
                if (tt != null && tt < 84.5) {
                    for (let t = 1; t <= 15; t++) {
                        if ((evalTotal((fG + t * 10) / (fM + t * 10) * 100, sP, cP) ?? 0) >= target) {
                            need = `До ${lbl} нужно: ${t} шт. «10» ФО`; break;
                        }
                    }
                    if (st.sM) {
                        for (let x = 0; x <= st.sM; x++) {
                            if ((evalTotal(fP, x / st.sM * 100, cP) ?? 0) >= target) {
                                preds.push(`БЖБ ≥ ${x}/${st.sM} для ${lbl}`); break;
                            }
                        }
                    }
                    if (st.cM) {
                        for (let x = 0; x <= st.cM; x++) {
                            if ((evalTotal(fP, sP, x / st.cM * 100) ?? 0) >= target) {
                                preds.push(`ТЖБ ≥ ${x}/${st.cM} для ${lbl}`); break;
                            }
                        }
                    }
                }
                $('spct').textContent = tt == null ? '—' : `${tt.toFixed(1)}%`;
                $('sn5').textContent = need;
                $('sn5').style.color = (tt != null && tt >= 84.5) ? 'var(--gr)' : 'var(--ac)';
                $('spred').innerHTML = preds.map(p => `<span class="tg" style="color:var(--tx);border-color:var(--sp2)">🎯 ${p}</span>`).join('');
                $('sgr').textContent = gr || '—';
                $('sgr').setAttribute('style', `width:48px;height:48px;font-size:22px;background:${gr ? mkBg(gr) : 'rgba(255,255,255,.06);color:var(--mu)'}`);
                $('sfo-avg').textContent = fP != null ? `${fP.toFixed(0)}%` : '';
                $('ssv').textContent = st.hS ? `${st.sr}/${st.sM}` : 'выкл';
                $('tsr').textContent = st.hS ? 'Вкл' : 'Выкл';
                $('msr').textContent = 'макс ' + st.sM;
                $('rsr').max = st.sM; $('rsr').value = st.hS ? st.sr : 0;
                if ($('scv')) {
                    $('scv').textContent = st.hC ? `${st.sc}/${st.cM}` : 'выкл';
                    $('tsc').textContent = st.hC ? 'Вкл' : 'Выкл';
                    $('msc').textContent = 'макс ' + st.cM;
                    $('rsc').max = st.cM; $('rsc').value = st.hC ? st.sc : 0;
                }
            };
            drawChips(); updSim();
            $('sx').onclick = clSh;
            $('snote').oninput = e => { notes[s.id] = e.target.value; SS('bos_notes', notes); };
            $('srst').onclick = () => { st = initSim(); hap('tick'); drawChips(); updSim(); };
            $('sh').querySelectorAll('[data-ad]').forEach(b => b.onclick = () => { st.fo.push({ m: +b.dataset.ad, mx: 10 }); hap('tick'); drawChips(); updSim(); });
            $('rsr').oninput = e => { st.hS = true; st.sr = +e.target.value; updSim(); };
            $('tsr').onclick = () => { st.hS = !st.hS; hap('tick'); updSim(); };
            $('msr').onclick = () => { st.sM = sOpts[(sOpts.indexOf(st.sM) + 1) % sOpts.length]; st.sr = Math.min(st.sr, st.sM); hap('tick'); updSim(); };
            if ($('rsc')) {
                $('rsc').oninput = e => { st.hC = true; st.sc = +e.target.value; updSim(); };
                $('tsc').onclick = () => { st.hC = !st.hC; hap('tick'); updSim(); };
                $('msc').onclick = () => { st.cM = cOpts[(cOpts.indexOf(st.cM) + 1) % cOpts.length]; st.sc = Math.min(st.sc, st.cM); hap('tick'); updSim(); };
            }
        }

        function openLessonForm(list, ex, idx) {
            const bells = getBells(CFG), dL = lsOf(sD);
            const dSt = ex ? ex.st : (bells[dL.length] || bells[0]), dEn = ex ? ex.en : addM(dSt, CFG.dur || 45);
            opSh(`<div class="bet" style="margin-bottom:12px"><b style="font-size:18px">${ex ? 'Изменить урок' : 'Добавить урок'} (${DAYS[+sD]})</b><button class="icb" id="ax">${I.close}</button></div>
                ${list.length ? `<select class="ip" id="asl" style="margin-bottom:8px"><option value="">— Выбрать предмет —</option>${list.map(x => `<option value="${esc(x.name)}">${esc(x.name)}</option>`).join('')}</select>` : ''}
                <input class="ip" id="anm" value="${esc(ex?.nm || '')}" placeholder="Название предмета" style="margin-bottom:8px">
                <div class="g3" style="margin-bottom:12px"><input class="ip" id="ast" value="${esc(dSt)}" placeholder="Начало"><input class="ip" id="aen" value="${esc(dEn)}" placeholder="Конец"><input class="ip" id="arm" value="${esc(ex?.rm || '')}" placeholder="Каб."></div>
                <button class="bt" id="aok">Сохранить</button>`);
            $('ax').onclick = clSh;
            if ($('asl')) $('asl').onchange = e => { if (e.target.value) $('anm').value = e.target.value; };
            $('aok').onclick = () => {
                const nm = $('anm').value.trim(), st = parseHM($('ast').value) || dSt, en = parseHM($('aen').value) || addM(st, CFG.dur || 45), rm = $('arm').value.trim();
                if (!nm) { toast('Введи название предмета'); return; }
                const arr = lsOf(sD);
                const item = { st, en, num: ex?.num || (arr.length + 1), id: nm, nm, rm, man: true, uid: ex?.uid || ('m_' + Date.now()) };
                if (idx >= 0) arr[idx] = item; else arr.push(item);
                arr.sort((a, b) => t2m(a.st) - t2m(b.st));
                arr.forEach((x, i) => { x.num = i + 1; });
                window.__bosS.tt[sD] = arr;
                SS('bos_v21', window.__bosS); hap('ok'); clSh(); render(); updLive(true);
            };
        }

        function openBellsEditor() {
            const cur = (CFG.cBells?.length ? CFG.cBells : SHIFTS.custom.t).slice(0, 8);
            opSh(`<div class="bet" style="margin-bottom:10px"><b style="font-size:18px">Свои звонки</b><button class="icb" id="bx">${I.close}</button></div>
                <div class="g2" style="margin-bottom:12px">${cur.map((t, i) => `<div><div style="font-size:11px;color:var(--mu);margin-bottom:4px">${i + 1}-й урок</div><input class="ip" data-bi="${i}" value="${esc(t)}"></div>`).join('')}</div>
                <button class="bt" id="bsv">Сохранить и применить</button>`);
            $('bx').onclick = () => openSet();
            $('bsv').onclick = () => {
                const nw = []; $('sh').querySelectorAll('[data-bi]').forEach(el => nw.push(parseHM(el.value) || '08:30'));
                CFG.cBells = nw; CFG.shift = 'custom'; CFG.shiftAsked = true; svCfg(); applyShiftAll(); hap('ok'); clSh(); render(); updLive(true); toast('Звонки сохранены ✓');
            };
        }

        function openLogSheet(fromSet = false) {
            const logs = window.__bosLog || [];
            opSh(`<div class="bet" style="margin-bottom:10px"><b style="font-size:18px">Лог расписания (${countLessons()} ур.)</b><button class="icb" id="lx">${I.close}</button></div>
                <div class="bento cd" style="font-size:11.5px;max-height:42vh;overflow-y:auto">${logs.map(x => `<div class="list-item"><b>[${x.t}]</b> ${esc(x.info)}<br><span style="color:var(--mu);word-break:break-all">${esc(x.u)}</span></div>`).join('') || '<span style="color:var(--mu)">Пока пусто — открой «Дневник» через загрузку расписания</span>'}</div>
                <div class="g3"><button class="b2" id="lclr" style="color:var(--rd)">Очистить</button><button class="b2" id="lcp">Копировать</button><button class="bt" id="lrep" style="padding:10px">Повтор</button></div>`);
            $('lx').onclick = () => fromSet ? openSet() : clSh();
            $('lclr').onclick = () => { window.__bosS.tt = {}; window.__bosS.ttDate = {}; SS('bos_v21', window.__bosS); clSh(); render(); updLive(true); toast('Расписание очищено'); };
            $('lcp').onclick = () => { const t = logs.map(x => `[${x.t}] ${x.info} | ${x.u}`).join('\n') || 'empty'; window.BilimNative?.copyText ? window.BilimNative.copyText(t) : navigator.clipboard?.writeText?.(t); toast('Лог скопирован ✓'); };
            $('lrep').onclick = async () => { const c = await window.__bosReplayPerf?.(); toast(`Запросов: ${c}`); clSh(); render(); };
        }

        function openBackup() {
            const data = JSON.stringify({ s: window.__bosS, cfg: CFG, hw: LS('bos_hw9', []), pet: getPet(), ev: getEvents(), notes: LS('bos_notes', {}), st: getStats() });
            opSh(`<div class="bet" style="margin-bottom:10px"><b style="font-size:18px">Бэкап данных</b><button class="icb" id="bkx">${I.close}</button></div>
                <button class="bt" id="bkc" style="margin-bottom:12px">Скопировать код бэкапа</button>
                <div class="sl"><span>Восстановить из кода</span></div>
                <textarea class="ip" id="bki" rows="4" placeholder="Вставь сюда код бэкапа..." style="margin-bottom:8px;resize:none"></textarea>
                <button class="b2" id="bkr" style="width:100%">Восстановить данные</button>`);
            $('bkx').onclick = () => openSet();
            $('bkc').onclick = () => { window.BilimNative?.copyText ? window.BilimNative.copyText(data) : navigator.clipboard?.writeText?.(data); hap('ok'); toast('Бэкап скопирован ✓'); };
            $('bkr').onclick = () => {
                try {
                    const obj = JSON.parse($('bki').value.trim());
                    if (!obj || typeof obj !== 'object') throw new Error('bad');
                    if (obj.s && typeof obj.s === 'object') { window.__bosS = window.__bosNormalizeStore(obj.s); SS('bos_v21', window.__bosS); }
                    if (obj.cfg && typeof obj.cfg === 'object') { Object.assign(CFG, obj.cfg); svCfg(); }
                    if (Array.isArray(obj.hw)) SS('bos_hw9', obj.hw);
                    if (obj.pet && typeof obj.pet === 'object') SS('bos_pet21', obj.pet);
                    if (Array.isArray(obj.ev)) SS('bos_events', obj.ev);
                    if (obj.notes && typeof obj.notes === 'object') SS('bos_notes', obj.notes);
                    if (obj.st && typeof obj.st === 'object') SS('bos_stats', obj.st);
                    applyStyle(); hap('ok'); clSh(); render(); updLive(true); toast('Восстановлено ✓');
                } catch { toast('Неверный формат бэкапа'); }
            };
        }

        function openSet(keepScroll = false) {
            const hasW = !!window.BilimNative?.hasWidget?.();
            const sw = (id, t, on) => `<div id="${id}" class="bet list-item" style="cursor:pointer"><span style="font-size:13px;font-weight:700">${t}</span><div class="sw ${on ? 'on' : ''}"></div></div>`;
            const curSh = SHIFTS[CFG.shift] || SHIFTS.s2_1400;
            opSh(`<div class="bet" style="margin-bottom:12px"><div class="row" style="gap:8px"><b style="font-size:19px">Настройки</b><span class="tg">${VER}</span></div><button class="icb" id="sx">${I.close}</button></div>
                <div class="bento-hi cd" style="padding:12px 14px">
                    <div class="bet" style="margin-bottom:10px"><div><div style="font-size:13.5px;font-weight:850">Виджет на рабочий стол</div><div style="font-size:11px;color:var(--mu)">Стекло + живая полоса прогресса урока</div></div></div>
                    <button class="bt" id="spin">${hasW ? 'Обновить виджет' : 'Добавить виджет на экран'}</button>
                    <div class="g3" style="margin-top:9px">${Object.entries(WSTYLES).map(([k, v]) => `<button class="b2 ${CFG.wStyle === k ? 'on' : ''}" data-ws="${k}" style="padding:7px 4px;font-size:11px">${v}</button>`).join('')}</div>
                </div>
                <div class="sl"><span>Тёмное стекло и темы</span></div>
                <div class="g2" style="margin-bottom:9px">${Object.entries(BGS).map(([k, v]) => `
                    <div class="bento tap" data-bg="${k}" style="padding:11px 12px;cursor:pointer;background:linear-gradient(145deg,${v.orb1},${v.base});border-color:${!bgData && CFG.bg === k ? 'var(--ac)' : v.bd}">
                        <div style="font-size:13px;font-weight:850;color:${v.tx}">${v.n}</div>
                        <div style="font-size:10.5px;color:${v.mu};margin-top:2px">${v.sub}</div>
                    </div>`).join('')}
                </div>
                <div class="bento cd bet" style="padding:10px 14px">${ACS.map(c => `<span data-ac="${c}" style="width:28px;height:28px;border-radius:50%;background:${c};cursor:pointer;box-shadow:0 0 12px ${rgba(c, .45)};border:2.5px solid ${CFG.ac === c ? '#fff' : 'transparent'}"></span>`).join('')}</div>
                <div class="bento cd" style="padding:10px 14px">
                    <div class="bet list-item"><span style="font-size:13px;font-weight:700">Эффект стекла</span><div class="row" style="gap:5px">${[['lite', 'Лёгк.'], ['std', 'Станд.'], ['deep', 'Глуб.']].map(([k, n]) => `<button class="b2 ${CFG.glassLvl === k ? 'on' : ''}" data-gl="${k}" style="padding:6px 9px;font-size:11px">${n}</button>`).join('')}</div></div>
                    ${sw('soled', 'Pure OLED чёрный фон', CFG.oled)}
                </div>
                <div class="sl"><span>Расписание</span></div>
                <div class="bento cd" style="padding:10px 14px">
                    <div class="bet list-item" id="s-shf" style="cursor:pointer"><span style="font-size:13px;font-weight:700">Смена</span><span class="tg" style="color:var(--ac)">${curSh.n}</span></div>
                    <div class="bet list-item"><span style="font-size:13px;font-weight:700">Длительность урока</span><div class="row" style="gap:6px"><button class="b2 ${CFG.dur === 40 ? 'on' : ''}" id="d40" style="padding:6px 10px">40м</button><button class="b2 ${CFG.dur !== 40 ? 'on' : ''}" id="d45" style="padding:6px 10px">45м</button><button class="b2" id="sbel" style="padding:6px 10px">Звонки</button></div></div>
                    <div class="bet list-item" id="s-log" style="cursor:pointer"><span style="font-size:13px;font-weight:700">Лог загрузки уроков</span><span class="tg">${countLessons()} ур.</span></div>
                </div>
                <div class="sl"><span>Система</span></div>
                <div class="bento cd" style="padding:4px 14px">
                    ${sw('snt', 'Таймер урока в шторке', CFG.notif)}
                    ${sw('ssn', 'Звуки интерфейса', CFG.snd)}
                    ${sw('shp', 'Вибрация (Haptics)', CFG.hap)}
                    ${sw('sw-av', 'Средний балл на виджете', CFG.wAvg)}
                </div>
                <div class="g3">
                    <label class="b2" style="cursor:pointer">${I.img}<span>${bgData ? 'Сменить' : 'Фон'}</span><input type="file" id="bgf" accept="image/*" style="display:none"></label>
                    <button class="b2" id="sbkp">${I.bkp}<span>Бэкап</span></button>
                    <button class="b2" id="swb">${I.web}<span>Сайт</span></button>
                </div>
                ${bgData ? `<button class="b2" id="bgclr" style="width:100%;margin-top:8px;color:var(--rd)">Убрать свой фон</button>` : ''}`, keepScroll);

            $('sx').onclick = clSh;
            $('s-shf').onclick = () => openShiftPicker(true);
            $('sbel').onclick = openBellsEditor;
            $('s-log').onclick = () => openLogSheet(true);
            $('sbkp').onclick = openBackup;
            $('swb').onclick = () => openWeb(isOffline() ? base() + '/summary-estimates?type=current' : null, 'w');
            $('spin').onclick = () => { updLive(true); hap('ok'); hasW ? toast('Виджет обновлён ✓') : window.BilimNative?.addWidget?.(); };
            $('sh').querySelectorAll('[data-bg]').forEach(e => e.onclick = () => {
                CFG.bg = e.dataset.bg; CFG.ac = BGS[CFG.bg].defAc; bgData = ''; setBg(''); svCfg(); applyStyle(); updLive(true); openSet(true); render();
            });
            $('sh').querySelectorAll('[data-ws]').forEach(e => e.onclick = () => {
                CFG.wStyle = e.dataset.ws; svCfg(); updLive(true); openSet(true); toast('Виджет: ' + WSTYLES[CFG.wStyle]);
            });
            $('sh').querySelectorAll('[data-ac]').forEach(e => e.onclick = () => {
                CFG.ac = e.dataset.ac; svCfg(); applyStyle(); updLive(true); openSet(true); render();
            });
            $('sh').querySelectorAll('[data-gl]').forEach(e => e.onclick = () => {
                CFG.glassLvl = e.dataset.gl; svCfg(); applyStyle(); openSet(true);
            });
            $('d40').onclick = () => { CFG.dur = 40; svCfg(); applyShiftAll(); updLive(true); openSet(true); render(); };
            $('d45').onclick = () => { CFG.dur = 45; svCfg(); applyShiftAll(); updLive(true); openSet(true); render(); };
            if ($('bgclr')) $('bgclr').onclick = () => { bgData = ''; setBg(''); applyStyle(); openSet(true); toast('Фон сброшен'); };
            $('bgf').onchange = e => {
                const f = e.target.files?.[0]; if (!f) return;
                const r = new FileReader();
                r.onload = ev => {
                    const im = new Image();
                    im.onload = () => {
                        const c = document.createElement('canvas'), sc = Math.min(1, 900 / Math.max(im.width, im.height));
                        c.width = Math.round(im.width * sc); c.height = Math.round(im.height * sc);
                        c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
                        bgData = c.toDataURL('image/jpeg', .78); setBg(bgData); applyStyle(); openSet(true); toast('Фон установлен ✓');
                    };
                    im.src = ev.target.result;
                };
                r.readAsDataURL(f);
            };
            const bS = (id, fn) => { $(id).onclick = () => { fn(); hap('tick'); svCfg(); applyStyle(); updLive(true); openSet(true); }; };
            bS('soled', () => CFG.oled = !CFG.oled);
            bS('snt', () => CFG.notif = !CFG.notif);
            bS('ssn', () => CFG.snd = !CFG.snd);
            bS('shp', () => CFG.hap = !CFG.hap);
            bS('sw-av', () => CFG.wAvg = !CFG.wAvg);
        }
        $('bc').onclick = () => openSet(false);

        function drawHw() {
            const box = $('hwbox'), hw = LS('bos_hw9', []); if (!box) return;
            const indexed = hw.map((h, i) => ({ ...h, idx: i }))
                .filter(h => hwFilter === 'all' || !h.d)
                .sort((a, b) => Number(a.d) - Number(b.d) || Number(!!b.star) - Number(!!a.star));
            box.innerHTML = indexed.map(h => `
                <div class="bet list-item">
                    <div data-ht="${h.idx}" class="row" style="flex:1;cursor:pointer;min-width:0;opacity:${h.d ? .45 : 1}">
                        <span style="width:20px;height:20px;border-radius:7px;border:1.5px solid ${h.d ? 'var(--gr)' : (h.star ? 'var(--or)' : 'var(--mu)')};background:${h.d ? 'var(--gr)' : 'transparent'};color:#05070C;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0">${h.d ? '<span style="width:13px;height:13px;display:inline-flex">' + I.check + '</span>' : ''}</span>
                        <div style="min-width:0;flex:1">
                            <div style="font-size:13px;font-weight:650;text-decoration:${h.d ? 'line-through' : 'none'};word-break:break-word">${esc(h.t)}</div>
                            ${(h.s || h.due) ? `<div style="margin-top:3px;display:flex;gap:5px;flex-wrap:wrap">${h.due ? `<span class="tg" style="color:var(--ac)">${esc(h.due)}</span>` : ''}${h.s ? `<span class="tg">${esc(h.s)}</span>` : ''}</div>` : ''}
                        </div>
                    </div>
                    <div class="row" style="gap:5px;flex-shrink:0">
                        <button data-hs="${h.idx}" class="icb" style="width:28px;height:28px;border-radius:9px;color:${h.star ? 'var(--or)' : 'var(--mu)'}">${I.star}</button>
                        <button data-hd="${h.idx}" class="icb" style="width:28px;height:28px;border-radius:9px;color:var(--mu)">${I.close}</button>
                    </div>
                </div>`).join('') || `<div style="font-size:12px;color:var(--mu);padding:6px 0">${hwFilter === 'open' ? 'Все задания выполнены ✓' : 'Заданий пока нет'}</div>`;
            box.querySelectorAll('[data-ht]').forEach(e => e.onclick = () => { hw[+e.dataset.ht].d = !hw[+e.dataset.ht].d; hap('tick'); SS('bos_hw9', hw); drawHw(); updLive(false); });
            box.querySelectorAll('[data-hs]').forEach(e => e.onclick = () => { hw[+e.dataset.hs].star = !hw[+e.dataset.hs].star; hap('tick'); SS('bos_hw9', hw); drawHw(); });
            box.querySelectorAll('[data-hd]').forEach(e => e.onclick = () => { hw.splice(+e.dataset.hd, 1); hap('tick'); SS('bos_hw9', hw); drawHw(); updLive(false); });
        }

        function drawGradesList(list) {
            const box = $('g-list'); if (!box) return;
            const ql = gQ.trim().toLowerCase(), notes = LS('bos_notes', {});
            let arr = [...list].filter(s => !ql || s.name.toLowerCase().includes(ql));
            if (gF === 'n5') arr = arr.filter(s => s.to5 <= 5).sort((a, b) => a.to5 - b.to5);
            else if (gF === 'low') arr = arr.filter(s => s.mk != null && s.mk < 5).sort((a, b) => (a.pct ?? 999) - (b.pct ?? 999));
            else if (gF === 'top') arr = arr.filter(s => s.mk === 5).sort((a, b) => (b.pct ?? -1) - (a.pct ?? -1));
            else arr.sort((a, b) => (b.pct ?? -1) - (a.pct ?? -1) || a.name.localeCompare(b.name));

            box.innerHTML = arr.map(s => `
                <div class="bento cd tap" data-si="${s.id}" style="cursor:pointer;padding:13px 14px">
                    <div class="bet">
                        <div style="flex:1;min-width:0">
                            <div style="font-size:14.5px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(s.name)}${notes[s.id] ? ' <span style="color:var(--ac);font-size:11px">●</span>' : ''}</div>
                            <div style="margin-top:5px;display:flex;flex-wrap:wrap;gap:5px">
                                <span class="tg" style="color:${s.pct != null ? 'var(--tx)' : 'var(--mu)'}">${s.st === 'credit' ? 'Зачёт' : (s.pct != null ? s.pct.toFixed(1) + '%' : 'Нет баллов')}</span>
                                ${s.st !== 'credit' ? `<span class="tg">БЖБ ${s.sor.length} · ТЖБ ${s.soch.length}</span>` : ''}
                                ${s.to5 <= 5 ? `<span class="tg" style="color:var(--gr);border-color:rgba(52,211,153,.3)">−${s.to5}% до 5</span>` : ''}
                            </div>
                        </div>
                        <div class="pill" style="background:${s.st === 'credit' ? 'rgba(52,211,153,.14);color:var(--gr)' : (s.mk ? mkBg(s.mk) : 'rgba(255,255,255,.06);color:var(--mu)')}">${s.st === 'credit' ? 'Зч' : (s.mk || '—')}</div>
                    </div>
                    ${s.pct != null ? `<div class="br"><i style="width:${Math.min(100, s.pct)}%;background:linear-gradient(90deg,${sCol(s.name)},var(--ac))"></i></div>` : ''}
                </div>`).join('') || '<div class="bento cd" style="font-size:12.5px;color:var(--mu);text-align:center;padding:22px">Ничего не найдено</div>';
            box.querySelectorAll('[data-si]').forEach(e => e.onclick = () => { const f = list.find(x => x.id === e.dataset.si); if (f) openSubj(f); });
        }

        function updatePetStatsUI() {
            const p = getPet(), nx = p.lv * 100, canDaily = p.daily !== tKey(), st = getStats();
            const evoName = SPRITES[p.lv >= 10 ? 3 : p.lv >= 6 ? 2 : p.lv >= 3 ? 1 : 0].name;
            if ($('pet-meta')) $('pet-meta').textContent = `LVL ${p.lv} • ${evoName} • ⏱ ${p.foc || 0}`;
            if ($('pet-coins')) $('pet-coins').textContent = `🪙 ${p.c}`;
            if ($('pnm-t')) $('pnm-t').textContent = p.n;
            if ($('pet-say')) $('pet-say').textContent = petLine || pickPetSay();
            if ($('pet-h-txt')) $('pet-h-txt').textContent = `${p.h}%`;
            if ($('pet-h-bar')) $('pet-h-bar').style.width = `${p.h}%`;
            if ($('pet-x-txt')) $('pet-x-txt').textContent = `${p.xp}/${nx}`;
            if ($('pet-x-bar')) $('pet-x-bar').style.width = `${Math.min(100, Math.round(p.xp / nx * 100))}%`;
            if ($('fk-c')) $('fk-c').textContent = `×${p.tr.k}`;
            if ($('fb-c')) $('fb-c').textContent = `×${p.tr.b}`;
            if ($('fs-c')) $('fs-c').textContent = `×${p.tr.s}`;
            if ($('pdaily')) {
                $('pdaily').textContent = canDaily ? 'Бонус дня (+20 🪙)' : 'Бонус взят ✓';
                $('pdaily').style.opacity = canDaily ? '1' : '.48';
            }
            if ($('pet-ach')) {
                const hwOpen = LS('bos_hw9', []).filter(x => !x.d).length;
                const achs = [
                    { ic: '🏆', n: 'Отличник', on: lastSt.c5 >= 4 },
                    { ic: '⏱', n: 'Фокус ×5', on: (p.foc || 0) >= 5 },
                    { ic: '🔥', n: 'Серия 3д', on: st.streak >= 3 },
                    { ic: '👑', n: 'Модник', on: p.owned.length >= 2 },
                    { ic: '✅', n: 'Без ДЗ', on: hwOpen === 0 },
                    { ic: '🐉', n: 'Уровень 5', on: p.lv >= 5 }
                ];
                $('pet-ach').innerHTML = achs.map(a => `<div class="ach ${a.on ? 'on' : ''}"><div style="font-size:18px">${a.ic}</div><div style="font-size:10px;font-weight:800;margin-top:3px">${a.n}</div></div>`).join('');
            }
            $('p-pet').querySelectorAll('[data-gr]').forEach(b => {
                const id = b.dataset.gr, c = +b.dataset.cost, own = id === 'auto' || p.owned.includes(id), eq = p.g === id;
                b.classList.toggle('on', eq);
                const sm = b.querySelector('small');
                if (sm) sm.textContent = eq ? (id === 'auto' ? 'Активно' : 'Надето') : own ? (id === 'auto' ? 'Снять' : 'Надеть') : c + ' 🪙';
            });
        }

        function render() {
            const scTop = $('mn').scrollTop;
            const hwDraft = $('hwi')?.value || '', hwSubDraft = $('hws')?.value || '', hwDueDraft = $('hwd')?.value || '';

            root.querySelectorAll('#qb button').forEach(b => b.classList.toggle('on', b.dataset.q === sQ));
            const { list, all } = getGrades(sQ), grd = list.filter(s => s.pct != null);
            const avgNum = grd.length ? grd.reduce((a, b) => a + b.pct, 0) / grd.length : 0;
            const avg = grd.length ? avgNum.toFixed(1) + '%' : '—';
            const gpa = grd.length ? (grd.reduce((a, b) => a + (b.mk || 0), 0) / grd.length).toFixed(2) : '—';
            const c5 = grd.filter(s => s.mk === 5).length, c4 = grd.filter(s => s.mk === 4).length, c3 = grd.filter(s => s.mk === 3).length, c2 = grd.filter(s => s.mk === 2).length;
            lastSt = { avg, c5, c4, c3, c2, gpa };

            if (tab === 'home') {
                const lv = getLive(), qM = sQ === 'all' ? all : all.filter(m => m.q === +sQ), noM = !Object.keys(window.__bosS.mk || {}).length;
                const near5 = list.filter(s => s.to5 <= 5).sort((a, b) => a.to5 - b.to5).slice(0, 4);
                const hwOpen = LS('bos_hw9', []).filter(x => !x.d).length, p = getPet(), st = getStats();
                const petIcon = p.h < 35 ? '😿' : p.lv >= 10 ? '🐉' : p.lv >= 6 ? '🐺' : p.lv >= 3 ? '🦊' : '🐣';
                const evs = getEvents().filter(e => dateDiffDays(e.date) >= 0);
                const nextEv = evs[0] || null;

                let heroBody = '';
                if (hDay === 'tom') {
                    heroBody = lv.nls.length
                        ? `<div style="margin-top:10px;display:grid;grid-template-columns:1fr 1fr;gap:6px">${lv.nls.slice(0, 6).map((x, i) => `
                            <div style="background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.075);border-radius:11px;padding:7px 9px;min-width:0">
                                <div style="font-size:12px;font-weight:750;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${i + 1}. ${esc(x.nm)}</div>
                                <div style="font-size:10px;color:var(--mu);margin-top:1px">${x.st}${x.rm ? ' · каб. ' + esc(x.rm) : ''}</div>
                            </div>`).join('')}</div>`
                        : `<div style="font-size:13px;color:var(--mu);margin-top:10px">На ${DAYS[lv.nd]} уроков пока нет</div>`;
                } else if (lv.m === 'now') {
                    heroBody = `<div style="margin-top:10px">
                        <div class="bet">
                            <div style="min-width:0"><div style="font-size:11px;font-weight:800;color:var(--gr)">ИДЁТ СЕЙЧАС · ОСТ. ${lv.lf} МИН</div>
                            <div style="font-size:20px;font-weight:900;line-height:1.18;margin-top:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(lv.l.nm)}</div></div>
                            <span class="tg" style="color:var(--tx);flex-shrink:0">${lv.l.st}–${lv.l.en}</span>
                        </div>
                        <div class="br"><i style="width:${lv.pc}%;background:linear-gradient(90deg,var(--gr),var(--ac))"></i></div>
                        <div class="bet" style="margin-top:8px;font-size:11.5px;color:var(--mu)">
                            <span style="flex-shrink:0">${lv.l.rm ? 'Каб. ' + esc(lv.l.rm) : 'Текущий урок'}</span>
                            <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:right">${lv.nxt ? 'Далее: <b style="color:var(--tx)">' + esc(lv.nxt.nm) + '</b> (' + lv.nxt.st + ')' : 'Последний урок'}</span>
                        </div>
                    </div>`;
                } else if (lv.m === 'wait') {
                    heroBody = `<div style="margin-top:10px">
                        <div class="bet">
                            <div style="min-width:0"><div style="font-size:11px;font-weight:800;color:var(--ac)">${lv.f ? 'СКОРО 1-Й УРОК' : 'ПЕРЕМЕНА'} · ЧЕРЕЗ ${lv.lf} МИН</div>
                            <div style="font-size:19px;font-weight:900;line-height:1.2;margin-top:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(lv.l.nm)}</div></div>
                            <span class="tg" style="color:var(--ac);flex-shrink:0">${lv.l.st}</span>
                        </div>
                        <div style="font-size:11.5px;color:var(--mu);margin-top:6px">${lv.l.rm ? 'Кабинет ' + esc(lv.l.rm) : 'Подготовься к уроку'}${lv.nxt ? ' • Затем ' + esc(lv.nxt.nm) : ''}</div>
                    </div>`;
                } else {
                    heroBody = lv.tls.length
                        ? `<div class="bet" style="margin-top:10px"><div><div style="font-size:16px;font-weight:900;color:var(--gr)">На сегодня всё ✓</div><div style="font-size:11.5px;color:var(--mu);margin-top:2px">Уроков пройдено: ${lv.tls.length} • Нажми для расписания</div></div></div>`
                        : `<div class="bet" style="margin-top:10px"><div><div style="font-size:15px;font-weight:850">Расписание не загружено</div><div style="font-size:11.5px;color:var(--mu);margin-top:2px">Открой дневник в 1 касание</div></div><span class="tg" style="color:var(--ac);border-color:var(--ac)">Загрузить →</span></div>`;
                }

                $('p-home').innerHTML = `
                    ${isOffline() ? `<div class="bento cd" style="border-color:var(--or);font-size:12px;font-weight:750;color:var(--or);padding:10px 14px">Оффлайн-режим • Показан локальный кэш</div>` : ''}
                    ${noM && !isOffline() ? `<div class="bento-hi cd bet" style="padding:12px 14px"><div><div style="font-size:13.5px;font-weight:850">Загрузи оценки</div><div style="font-size:11px;color:var(--mu)">Открой BilimClass для синхронизации</div></div><button class="bt" id="hgm" style="width:auto;padding:9px 14px;font-size:12px">Открыть</button></div>` : ''}

                    <div class="bento-hi cd tap" id="hsc" style="cursor:pointer">
                        <div class="bet">
                            <span class="blbl"><span>РАСПИСАНИЕ · ${hDay === 'today' ? DAYS[lv.dw] : DAYS[lv.nd]}</span></span>
                            <div class="sg" id="h-sw" style="width:136px;padding:2px"><button class="${hDay === 'today' ? 'on' : ''}" id="htod" style="padding:4px 0;font-size:10.5px">Сегодня</button><button class="${hDay === 'tom' ? 'on' : ''}" id="htom" style="padding:4px 0;font-size:10.5px">Далее</button></div>
                        </div>
                        ${heroBody}
                    </div>

                    <div class="bgrid">
                        <div class="bento btile tap" id="hb-gpa" style="cursor:pointer">
                            <div class="blbl"><span>УСПЕВАЕМОСТЬ</span><span style="color:var(--tx)">GPA ${gpa}</span></div>
                            <div class="bet" style="margin-top:8px">
                                ${donutSvg(c5, c4, c3, c2, grd.length ? Math.round(avgNum) + '%' : '—')}
                                <div style="font-size:11.5px;font-weight:750;line-height:1.65">
                                    <div><i class="dot" style="background:#34D399"></i>5: <b>${c5}</b></div>
                                    <div><i class="dot" style="background:#38BDF8"></i>4: <b>${c4}</b></div>
                                    <div><i class="dot" style="background:#FBBF24"></i>3: <b>${c3}</b></div>
                                </div>
                            </div>
                        </div>
                        <div class="bstack">
                            <div class="bento btile tap" id="hb-foc" style="cursor:pointer;padding:11px 13px">
                                <div class="blbl"><span>ФОКУС</span>${I.timer}</div>
                                <div style="margin-top:4px">
                                    <div id="hb-foc-t" style="font-size:19px;font-weight:900;color:${focRun ? 'var(--or)' : 'var(--tx)'}">${focRun ? fmtSec(focLeft) : fmtSec(focTotal)}</div>
                                    <div id="hb-foc-s" style="font-size:10.5px;color:var(--mu)">${focRun ? 'Идёт сессия...' : (st.streak ? `🔥 ${st.streak} дн. • ${st.minsToday}м` : '+15 🪙 • +25 XP')}</div>
                                </div>
                            </div>
                            <div class="bento btile tap" id="hb-hw" style="cursor:pointer;padding:11px 13px">
                                <div class="blbl"><span>ДОМАШКА</span>${I.hw}</div>
                                <div style="font-size:14px;font-weight:850;margin-top:5px;color:${hwOpen ? 'var(--or)' : 'var(--gr)'}">${hwOpen ? hwOpen + ' активных' : 'Всё сделано ✓'}</div>
                            </div>
                        </div>
                    </div>

                    <div class="g4" style="margin-bottom:10px">
                        <div class="bento qa tap" id="qa-an"><div class="qa-ic">${I.trend}</div><span>Аналитика</span></div>
                        <div class="bento qa tap" id="qa-dl"><div class="qa-ic">${I.flag}</div><span>Дедлайны</span>${evs.length ? `<span class="qa-bdg">${evs.length}</span>` : ''}</div>
                        <div class="bento qa tap" id="qa-wk"><div class="qa-ic">${I.week}</div><span>Неделя</span></div>
                        <div class="bento qa tap" id="qa-tk"><div class="qa-ic">${I.calc}</div><span>Утилиты</span></div>
                    </div>

                    ${nextEv ? (() => {
                        const d = dateDiffDays(nextEv.date), col = d <= 1 ? 'var(--rd)' : d <= 5 ? 'var(--or)' : 'var(--ac)';
                        return `<div class="bento cd tap bet" id="hb-ev" style="padding:10px 14px;cursor:pointer;border-left:3px solid ${col}">
                            <div style="min-width:0"><div style="font-size:10px;font-weight:800;color:${col};text-transform:uppercase">Ближайший дедлайн · ${esc(nextEv.kind)}</div>
                            <div style="font-size:13.5px;font-weight:800;margin-top:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(nextEv.title)}</div></div>
                            <span class="tg" style="color:${col};font-weight:900;flex-shrink:0">${d === 0 ? 'Сегодня!' : d === 1 ? 'Завтра!' : `${d} дн.`}</span>
                        </div>`;
                    })() : ''}

                    <div class="bento cd tap bet" id="hb-pet" style="padding:11px 14px;cursor:pointer">
                        <div class="row" style="gap:10px;min-width:0">
                            <div style="width:36px;height:36px;border-radius:12px;background:var(--as);border:1px solid var(--sp2);display:flex;align-items:center;justify-content:center;font-size:19px;flex-shrink:0">${petIcon}</div>
                            <div style="min-width:0">
                                <div style="font-size:13.5px;font-weight:850">${esc(p.n)} <span style="color:var(--mu);font-weight:700;font-size:11.5px">Lv.${p.lv}</span></div>
                                <div style="font-size:11px;color:var(--mu)">Сытость ${p.h}% • XP ${p.xp}/${p.lv * 100}</div>
                            </div>
                        </div>
                        <span class="tg" style="color:var(--or);font-weight:850">🪙 ${p.c}</span>
                    </div>

                    ${near5.length ? `<div class="sl"><span>Почти пятёрка (≤5%)</span></div>
                        <div class="bento cd" style="padding:8px 14px">${near5.map(s => `
                            <div class="bet list-item tap" data-n5="${s.id}" style="cursor:pointer">
                                <div style="min-width:0"><div style="font-size:13.5px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(s.name)}</div>
                                <div style="font-size:11px;color:var(--mu)">${s.pct.toFixed(1)}% · не хватает ${s.to5}%</div></div>
                                <span class="tg" style="color:var(--gr);border-color:rgba(52,211,153,.3);flex-shrink:0">Симулятор →</span>
                            </div>`).join('')}
                        </div>` : ''}

                    <div class="sl"><span>Последние оценки</span></div>
                    <div class="bento cd" style="padding:8px 14px">
                        ${qM.slice(0, 6).map(r => `
                            <div class="bet list-item tap" data-rmk="${r.sid}" style="cursor:pointer">
                                <div style="min-width:0"><div style="font-size:13.5px;font-weight:750;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(r.sn)}</div>
                                <div style="font-size:11px;color:var(--mu)">${r.t === 'fo' ? 'ФО' : r.t === 'sor' ? 'БЖБ' : 'ТЖБ'}${r.d ? ' · ' + r.d : ''}</div></div>
                                <span class="tg" style="color:${gCol(r.m, r.mx)};font-size:12.5px;font-weight:900;flex-shrink:0">${r.m}/${r.mx}</span>
                            </div>`).join('') || '<div style="font-size:12.5px;color:var(--mu);padding:6px 0">Оценок за выбранный период пока нет</div>'}
                    </div>`;

                if ($('hgm')) $('hgm').onclick = () => openWeb(base() + '/summary-estimates?type=current', 'm');
                $('hb-gpa').onclick = () => goTab('grades');
                $('hb-foc').onclick = openFocus;
                $('hb-hw').onclick = () => goTab('sched', 'hw-card');
                $('hb-pet').onclick = () => goTab('pet');
                if ($('hb-ev')) $('hb-ev').onclick = openDeadlines;
                $('qa-an').onclick = () => { hap('tick'); openAnalytics(); };
                $('qa-dl').onclick = () => { hap('tick'); openDeadlines(); };
                $('qa-wk').onclick = () => { hap('tick'); openWeekOverview(); };
                $('qa-tk').onclick = () => { hap('tick'); openToolkit(); };
                $('htod').onclick = e => { e.stopPropagation(); hDay = 'today'; hap('tick'); render(); };
                $('htom').onclick = e => { e.stopPropagation(); hDay = 'tom'; hap('tick'); render(); };
                $('hsc').onclick = e => { if (e.target.closest('#h-sw')) return; if (!lv.tls.length && !lv.nls.length) openWeb(base() + '/diary', 'l'); else goTab('sched'); };
                $('p-home').querySelectorAll('[data-n5],[data-rmk]').forEach(e => e.onclick = () => {
                    const id = e.dataset.n5 || e.dataset.rmk;
                    const f = list.find(x => x.id === id);
                    if (f) openSubj(f);
                });
            }

            if (tab === 'sched') {
                const dL = lsOf(sD), lv = getLive(), curSh = SHIFTS[CFG.shift] || SHIFTS.s2_1400;
                const hwDoneCnt = LS('bos_hw9', []).filter(x => x.d).length;
                $('p-sched').innerHTML = `
                    <div class="bento-hi cd bet" style="padding:10px 13px">
                        <button class="b2" id="ssh" style="padding:7px 10px;border-color:var(--ac);color:var(--ac);font-size:11.5px"><span>${curSh.n}</span>${I.chev}</button>
                        <div class="row" style="gap:5px">
                            <button class="icb" id="swk" title="Неделя" style="width:34px;height:34px">${I.week}</button>
                            <button class="icb" id="scp" title="Копировать день" style="width:34px;height:34px">${I.copy}</button>
                            <button class="icb" id="sad" title="Добавить урок" style="width:34px;height:34px">${I.plus}</button>
                            <button class="b2" id="sre" style="padding:7px 10px;color:var(--tx);font-size:11.5px">Синхр.</button>
                        </div>
                    </div>
                    <div class="sg" style="margin-bottom:10px">
                        ${[1, 2, 3, 4, 5, 6].map(d => `<button class="${sD == d ? 'on' : ''}" data-d="${d}">${DAYS[d]}${lsOf(d).length ? '<i class="day-dot"></i>' : ''}</button>`).join('')}
                    </div>
                    ${dL.length ? `<div class="bento cd" style="padding:8px 14px">${dL.map((l, i) => {
                        const isNow = (lv.m === 'now' && String(lv.dw) === sD && lv.l.st === l.st);
                        return `<div class="row list-item tap" data-li="${i}" style="cursor:pointer;gap:11px">
                            <div style="width:4px;height:34px;border-radius:99px;background:${isNow ? 'var(--gr)' : sCol(l.nm)};box-shadow:0 0 10px ${isNow ? 'var(--gr)' : 'transparent'};flex-shrink:0"></div>
                            <div style="width:42px;text-align:center;flex-shrink:0"><div style="font-size:12.5px;font-weight:850;color:${isNow ? 'var(--gr)' : 'var(--tx)'}">${l.st}</div><div style="font-size:10px;color:var(--mu)">${l.en}</div></div>
                            <div style="flex:1;min-width:0">
                                <div style="font-size:14px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${i + 1}. ${esc(l.nm)}</div>
                                <div style="font-size:11px;color:var(--mu);margin-top:1px">${l.rm ? 'Каб. ' + esc(l.rm) : CFG.dur + ' мин'}${isNow ? ' · <b style="color:var(--gr)">Идёт</b>' : ''}</div>
                            </div>
                        </div>`;
                    }).join('')}</div>` : `<div class="bento cd" style="text-align:center;padding:22px 16px"><div style="font-size:14px;font-weight:850;margin-bottom:4px">На ${DAYS[+sD]} уроков нет</div><div style="font-size:11.5px;color:var(--mu);margin-bottom:12px">Загрузи из BilimClass или добавь вручную</div><button class="bt" id="sca">Загрузить из дневника</button></div>`}
                    <div class="sl" id="hw-card">
                        <span>Домашние задания</span>
                        <div class="row" style="gap:6px">
                            <button class="tg" id="hwf" style="cursor:pointer;color:var(--ac)">${hwFilter === 'open' ? 'Активные' : 'Все'}</button>
                            ${hwDoneCnt ? `<button class="tg" id="hwclr" style="cursor:pointer;color:var(--rd)">Очистить ✓ (${hwDoneCnt})</button>` : ''}
                        </div>
                    </div>
                    <div class="bento cd">
                        <div class="row" style="gap:7px;margin-bottom:8px">
                            <input class="ip" id="hwi" placeholder="Что задали?" value="${esc(hwDraft)}">
                            <button class="bt" id="hwa" style="width:46px;padding:11px 0;flex-shrink:0">+</button>
                        </div>
                        <div class="g2" style="margin-bottom:10px">
                            ${list.length ? `<select class="ip" id="hws" style="padding:8px 10px;font-size:12px"><option value="">Предмет (необяз.)</option>${list.map(x => `<option value="${esc(x.name)}" ${hwSubDraft === x.name ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>` : '<div></div>'}
                            <select class="ip" id="hwd" style="padding:8px 10px;font-size:12px">
                                <option value="Завтра" ${hwDueDraft === 'Завтра' || !hwDueDraft ? 'selected' : ''}>На завтра</option>
                                <option value="Сегодня" ${hwDueDraft === 'Сегодня' ? 'selected' : ''}>На сегодня</option>
                                <option value="Неделя" ${hwDueDraft === 'Неделя' ? 'selected' : ''}>На неделю</option>
                                <option value="" ${hwDueDraft === '' && hwDraft ? 'selected' : ''}>Без срока</option>
                            </select>
                        </div>
                        <div id="hwbox"></div>
                    </div>`;
                drawHw();
                $('ssh').onclick = () => openShiftPicker(false);
                $('swk').onclick = openWeekOverview;
                $('scp').onclick = () => {
                    const txt = formatScheduleText(sD);
                    window.BilimNative?.copyText ? window.BilimNative.copyText(txt) : navigator.clipboard?.writeText?.(txt);
                    hap('ok'); toast(`Скопировано (${DAYS[+sD]}) ✓`);
                };
                $('sad').onclick = () => openLessonForm(list, null, -1);
                $('sre').onclick = () => openWeb(base() + '/diary', 'l');
                if ($('sca')) $('sca').onclick = () => openWeb(base() + '/diary', 'l');
                $('hwf').onclick = () => { hwFilter = hwFilter === 'open' ? 'all' : 'open'; hap('tick'); render(); };
                if ($('hwclr')) $('hwclr').onclick = () => { SS('bos_hw9', LS('bos_hw9', []).filter(x => !x.d)); hap('ok'); render(); updLive(false); toast('Выполненные очищены'); };
                $('p-sched').querySelectorAll('[data-d]').forEach(b => b.onclick = () => { sD = b.dataset.d; hap('tick'); render(); });
                $('p-sched').querySelectorAll('[data-li]').forEach(e => e.onclick = () => {
                    const i = +e.dataset.li, l = dL[i];
                    opSh(`<div class="bet" style="margin-bottom:12px"><div><div style="font-size:18px;font-weight:900">${esc(l.nm)}</div><div style="font-size:12px;color:var(--mu);margin-top:2px">${DAYS[+sD]} · ${l.st}–${l.en}${l.rm ? ' · Каб. ' + esc(l.rm) : ''}</div></div><button class="icb" id="lx">${I.close}</button></div>
                        <div class="g2"><button class="bt" id="led">Изменить</button><button class="b2" id="ldl" style="color:var(--rd)">Удалить</button></div>`);
                    $('lx').onclick = clSh;
                    $('led').onclick = () => openLessonForm(list, l, i);
                    $('ldl').onclick = () => { const arr = lsOf(sD); arr.splice(i, 1); window.__bosS.tt[sD] = arr; SS('bos_v21', window.__bosS); hap('tick'); clSh(); render(); updLive(true); };
                });
                const addHw = () => {
                    const inp = $('hwi'), v = inp.value.trim(); if (!v) return;
                    const hw = LS('bos_hw9', []);
                    hw.unshift({ t: v, s: $('hws')?.value || '', due: $('hwd')?.value || '', d: false, star: false });
                    SS('bos_hw9', hw); inp.value = ''; hap('ok'); drawHw(); updLive(false); inp.focus();
                };
                $('hwa').onclick = addHw;
                $('hwi').onkeydown = e => { if (e.key === 'Enter') addHw(); };
            }

            if (tab === 'grades') {
                if (!$('gq')) {
                    $('p-grades').innerHTML = `
                        <div class="bento-hi cd tap bet" id="g-sum" style="padding:11px 14px;cursor:pointer"></div>
                        <div class="search-wrap">
                            <span class="s-ic">${I.search}</span>
                            <input class="ip" id="gq" value="${esc(gQ)}" placeholder="Поиск предмета...">
                            <button class="s-cl" id="gq-cl">${I.close}</button>
                        </div>
                        <div class="chips" id="g-flt">
                            <button class="chip ${gF === 'all' ? 'on' : ''}" data-f="all">Все</button>
                            <button class="chip ${gF === 'n5' ? 'on' : ''}" data-f="n5">Почти 5</button>
                            <button class="chip ${gF === 'low' ? 'on' : ''}" data-f="low">Ниже 5</button>
                            <button class="chip ${gF === 'top' ? 'on' : ''}" data-f="top">Пятёрки</button>
                        </div>
                        <div id="g-list"></div>`;
                    $('g-sum').onclick = () => { hap('tick'); openAnalytics(); };
                    $('gq').oninput = e => {
                        gQ = e.target.value;
                        $('gq-cl').style.display = gQ ? 'inline-flex' : 'none';
                        drawGradesList(getGrades(sQ).list);
                    };
                    $('gq-cl').onclick = () => { gQ = ''; $('gq').value = ''; $('gq-cl').style.display = 'none'; drawGradesList(getGrades(sQ).list); };
                    $('g-flt').querySelectorAll('[data-f]').forEach(b => b.onclick = () => {
                        gF = b.dataset.f; hap('tick');
                        $('g-flt').querySelectorAll('[data-f]').forEach(x => x.classList.toggle('on', x.dataset.f === gF));
                        drawGradesList(getGrades(sQ).list);
                    });
                }
                if ($('g-sum')) {
                    $('g-sum').innerHTML = `<div><div style="font-size:10px;font-weight:800;color:var(--mu);letter-spacing:.7px;text-transform:uppercase">Средний балл · Нажми для графика</div><div style="font-size:20px;font-weight:900;margin-top:1px">${avg} <span style="font-size:12px;color:var(--mu);font-weight:750">· GPA ${gpa}</span></div></div>
                        <div class="row" style="gap:5px"><span class="tg" style="color:var(--gr)">5: ${c5}</span><span class="tg" style="color:var(--ac)">4: ${c4}</span><span class="tg" style="color:var(--or)">3: ${c3}</span></div>`;
                }
                $('gq-cl').style.display = gQ ? 'inline-flex' : 'none';
                drawGradesList(list);
            }

            if (tab === 'pet') {
                const p = getPet(), nx = p.lv * 100, canDaily = p.daily !== tKey();
                const evoName = SPRITES[p.lv >= 10 ? 3 : p.lv >= 6 ? 2 : p.lv >= 3 ? 1 : 0].name;
                const shop = [
                    { id: 'v', n: 'Очки', c: 30 }, { id: 'cap', n: 'Кепка', c: 35 }, { id: 'h', n: 'Уши', c: 45 }, { id: 'scarf', n: 'Шарф', c: 50 },
                    { id: 'c', n: 'Корона', c: 60 }, { id: 'halo', n: 'Нимб', c: 75 }, { id: 'bolt', n: 'Искры', c: 80 }, { id: 'auto', n: 'Снять', c: 0 }
                ];

                if (!$('pet-cv')) {
                    $('p-pet').innerHTML = `
                        <div class="bento-hi cd" style="text-align:center">
                            <div class="bet" style="font-size:12px;font-weight:800;margin-bottom:6px">
                                <span id="pet-meta">LVL ${p.lv} • ${evoName} • ⏱ ${p.foc || 0}</span>
                                <span id="pet-coins" class="tg" style="color:var(--or);font-weight:900">🪙 ${p.c}</span>
                            </div>
                            <div class="pet-say" id="pet-say">${esc(pickPetSay())}</div>
                            <div class="pet-stage tap" id="pet-tap"><canvas id="pet-cv" width="128" height="128"></canvas></div>
                            <div id="pnm" style="font-size:19px;font-weight:900;margin-bottom:10px;cursor:pointer"><span id="pnm-t">${esc(p.n)}</span> <span style="font-size:13px;color:var(--mu)">✎</span></div>
                            <div class="g2" style="text-align:left">
                                <div style="background:rgba(255,255,255,.045);border:1px solid var(--bd);border-radius:12px;padding:8px 10px">
                                    <div class="bet" style="font-size:10.5px;color:var(--mu)"><span>Сытость</span><b id="pet-h-txt" style="color:var(--gr)">${p.h}%</b></div>
                                    <div class="br" style="margin-top:5px"><i id="pet-h-bar" style="width:${p.h}%;background:linear-gradient(90deg,var(--gr),var(--ac))"></i></div>
                                </div>
                                <div style="background:rgba(255,255,255,.045);border:1px solid var(--bd);border-radius:12px;padding:8px 10px">
                                    <div class="bet" style="font-size:10.5px;color:var(--mu)"><span>Опыт XP</span><b id="pet-x-txt" style="color:var(--ac)">${p.xp}/${nx}</b></div>
                                    <div class="br" style="margin-top:5px"><i id="pet-x-bar" style="width:${Math.min(100, Math.round(p.xp / nx * 100))}%"></i></div>
                                </div>
                            </div>
                        </div>
                        <div class="g2" style="margin-bottom:12px">
                            <button class="bt" id="pdaily" style="${canDaily ? '' : 'opacity:.48'}">${canDaily ? 'Бонус дня (+20 🪙)' : 'Бонус взят ✓'}</button>
                            <button class="b2" id="pgame" style="border-color:var(--ac);color:var(--ac)">${I.game}<span>Поймай 10-ку</span></button>
                        </div>
                        <div class="sl"><span>Покормить (за 10 / БЖБ / ТЖБ)</span></div>
                        <div class="g3" style="margin-bottom:12px">
                            <button class="b2" id="fk" style="flex-direction:column;gap:2px;padding:10px 6px"><span>Крекер</span><small id="fk-c" style="color:var(--ac)">×${p.tr.k}</small></button>
                            <button class="b2" id="fb" style="flex-direction:column;gap:2px;padding:10px 6px"><span>Кость</span><small id="fb-c" style="color:var(--ac)">×${p.tr.b}</small></button>
                            <button class="b2" id="fs" style="flex-direction:column;gap:2px;padding:10px 6px"><span>Стейк</span><small id="fs-c" style="color:var(--ac)">×${p.tr.s}</small></button>
                        </div>
                        <div class="sl"><span>Гардероб (8 образов)</span></div>
                        <div class="g4" style="margin-bottom:12px">${shop.map(it => {
                            const own = it.id === 'auto' || p.owned.includes(it.id), eq = p.g === it.id;
                            return `<button class="b2 ${eq ? 'on' : ''}" data-gr="${it.id}" data-cost="${it.c}" style="flex-direction:column;gap:2px;padding:9px 3px;font-size:11px"><span>${it.n}</span><small style="color:var(--mu);font-size:9.5px">${eq ? (it.id === 'auto' ? 'Активно' : 'Надето') : own ? (it.id === 'auto' ? 'Снять' : 'Надеть') : it.c + ' 🪙'}</small></button>`;
                        }).join('')}</div>
                        <div class="sl"><span>Достижения</span></div>
                        <div class="g3" id="pet-ach"></div>`;

                    const feed = (k, hA, xA) => {
                        const cp = getPet();
                        if (!cp.tr[k]) { toast('Получай 10-ки и БЖБ для угощений!'); return; }
                        cp.tr[k]--; cp.h = Math.min(100, cp.h + hA); cp.xp += xA; cp.lastT = Date.now(); petJump = 10;
                        petLine = 'Вкусно! Спасибо! 😋';
                        for (let i = 0; i < 5; i++) petHearts.push({ x: 34 + Math.random() * 60, y: 46 + Math.random() * 22, a: 1 });
                        while (cp.xp >= cp.lv * 100) { cp.xp -= cp.lv * 100; cp.lv++; toast(`Уровень ${cp.lv}! 🎉`); }
                        playSnd('coin'); hap('ok'); SS('bos_pet21', cp); updatePetStatsUI();
                    };
                    $('pet-tap').onclick = () => {
                        petJump = 10; petLine = pickPetSay(); hap('tick'); playSnd('click');
                        for (let i = 0; i < 3; i++) petHearts.push({ x: 34 + Math.random() * 58, y: 44 + Math.random() * 24, a: 1 });
                        updatePetStatsUI();
                    };
                    $('pgame').onclick = openMiniGame;
                    $('pnm').onclick = () => {
                        const cp = getPet();
                        opSh(`<div class="bet" style="margin-bottom:10px"><b style="font-size:18px">Имя питомца</b><button class="icb" id="pnx">${I.close}</button></div>
                            <input class="ip" id="pni" value="${esc(cp.n)}" style="margin-bottom:10px"><button class="bt" id="pns">Сохранить</button>`);
                        $('pnx').onclick = clSh;
                        $('pns').onclick = () => { const v = $('pni').value.trim(); if (v) { cp.n = v; SS('bos_pet21', cp); clSh(); updatePetStatsUI(); } };
                    };
                    $('fk').onclick = () => feed('k', 15, 20);
                    $('fb').onclick = () => feed('b', 30, 45);
                    $('fs').onclick = () => feed('s', 50, 85);
                    $('pdaily').onclick = () => {
                        const cp = getPet(); if (cp.daily === tKey()) return;
                        cp.daily = tKey(); cp.c += 20; cp.tr.k++; petJump = 10; petLine = 'Ура! Бонус получен! 🎉';
                        playSnd('coin'); hap('ok'); SS('bos_pet21', cp); toast('+20 🪙 и Крекер'); updatePetStatsUI();
                    };
                    $('p-pet').querySelectorAll('[data-gr]').forEach(b => b.onclick = () => {
                        const cp = getPet(), g = b.dataset.gr, c = +b.dataset.cost;
                        if (g === 'auto' || cp.g === g) { cp.g = 'auto'; SS('bos_pet21', cp); hap('tick'); updatePetStatsUI(); return; }
                        if (!cp.owned.includes(g)) { if (cp.c < c) { toast('Мало монет'); return; } cp.c -= c; cp.owned.push(g); playSnd('coin'); }
                        cp.g = g; petLine = 'Стильно выгляжу! 😎'; SS('bos_pet21', cp); hap('ok'); toast('Надето ✓'); updatePetStatsUI();
                    });
                }
                updatePetStatsUI();
                if (!petIv) startPetCanvas(p);
            }

            $('mn').scrollTop = scTop;
            updLive(false);
        }

        window.__bosData = (gm, gl, gc) => {
            updFab();
            if (gc > 0) { playSnd('coin'); toast(`Награда за оценки: +${gc} 🪙`); }
            if (gm || gl) render();
        };
        render();
        if (!app.classList.contains('min') && !CFG.shift && !CFG.shiftAsked) openShiftPicker(false);
        window.__bosIvs.push(setInterval(() => updLive(false), 15000));
    }

    if (document.documentElement) mount();
    else window.addEventListener('DOMContentLoaded', mount, { once: true });
})();
