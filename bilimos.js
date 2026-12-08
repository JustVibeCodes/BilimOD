(function () {
    'use strict';
    const VER = '5.0 // Rebirth';
    const LS = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v ?? d; } catch { return d; } };
    const SS = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
    const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const toArr = v => Array.isArray(v) ? v.filter(Boolean) : Object.values(v || {}).filter(Boolean);

    const SHIFTS = {
        s1_800:  { n: '1 смена · 08:00', t: ['08:00', '08:50', '09:40', '10:35', '11:25', '12:15', '13:05', '13:55'] },
        s1_830:  { n: '1 смена · 08:30', t: ['08:30', '09:20', '10:15', '11:10', '12:05', '13:00', '13:55', '14:50'] },
        s2_1400: { n: '2 смена · 14:00', t: ['14:00', '14:50', '15:40', '16:35', '17:25', '18:15', '19:05', '19:55'] },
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

    const yrM = location.pathname.match(/^\/(\d{4})(?:\/|$)/);
    if (yrM) SS('bos_yr', yrM[1]);
    const savedYear = () => String(LS('bos_yr', '2026') || '2026');
    const base = () => 'https://www.bilimclass.kz/' + ((location.pathname.match(/^\/(\d{4})/) || [])[1] || savedYear());

    // --- DATE & TIME HELPERS (KZ UTC+5) ---
    const kzNow = () => new Date(Date.now() + 18e6);
    const tKey = () => kzNow().toISOString().slice(0, 10);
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
        const now = kzNow();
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
    const getBells = cfg => (cfg.shift === 'custom' && Array.isArray(cfg.cBells) && cfg.cBells.length)
        ? cfg.cBells : (SHIFTS[cfg.shift] || SHIFTS.s2_1400).t;

    // --- STRICT LESSON NAME & WRAPPER DETECTION (Fixes 1-wrong-lesson bug) ---
    const BAD_LESSON_NM = /^(понедельник|вторник|среда|четверг|пятница|суббота|воскресенье|monday|tuesday|wednesday|thursday|friday|saturday|sunday|дүйсенбі|сейсенбі|сәрсенбі|бейсенбі|жұма|сенбі|пн|вт|ср|чт|пт|сб|вс|урок|lesson|дз|домашнее задание|расписание|дневник|кабинет|четверть|\d+[\.\)]?)$/i;
    const SKIP_KEYS = new Set(['teacher', 'teachers', 'cabinet', 'room', 'classroom', 'student', 'students', 'pupil', 'class', 'classroom', 'group', 'school', 'quarter', 'homework', 'homeworks', 'files', 'attachments', 'marks', 'scores', 'theme', 'topic', 'comment', 'comments', 'user', 'author', 'profile', 'parent']);
    const CHILD_ARR_KEYS = ['lessons', 'schedules', 'items', 'days', 'list', 'timetable', 'slots', 'weeks', 'schedule', 'data'];

    const isBadLessonName = s => {
        const t = String(s || '').trim();
        if (t.length < 2 || t.length > 72) return true;
        if (BAD_LESSON_NM.test(t)) return true;
        if (/^\d+[:\.\-\/]\d+/.test(t)) return true;
        if (/^[А-ЯЁA-Z][а-яёa-z]+\s+[А-ЯЁA-Z]\.[А-ЯЁA-Z]\.?$/.test(t)) return true; // Teacher initials
        return false;
    };
    const hasChildArr = n => n && typeof n === 'object' && !Array.isArray(n) && CHILD_ARR_KEYS.some(k => Array.isArray(n[k]) && n[k].length > 0);
    const hasTimeOrSlot = n => n && typeof n === 'object' && (
        'lessonNumber' in n || 'lesson_number' in n || 'timeStart' in n || 'startTime' in n ||
        'start_time' in n || 'beginTime' in n || 'cabinet' in n || 'room' in n || 'classroom' in n
    );
    const pickLoc = o => {
        if (!o) return '';
        if (typeof o === 'string') return o.trim();
        if (typeof o !== 'object') return '';
        return String(o.nameRu || o.nameKz || o.name || o.ru || o.kz || o.en || o.titleRu || o.titleKz || o.title || o.shortName || '').trim();
    };
    const resolveLessonName = (n, subMap, inList) => {
        if (!n || typeof n !== 'object' || hasChildArr(n) || 'formattedScore' in n) return '';
        // 1. Explicit nested subject/discipline object or explicit subjectName field
        const direct = pickLoc(n.subject) || pickLoc(n.discipline)
            || n.subjectName || n.subject_name || n.subjectNameRu || n.subjectNameKz || n.subjectTitle || n.disciplineName || '';
        if (direct && typeof direct === 'string' && !isBadLessonName(direct)) return direct.trim();
        // 2. Resolve via subjectId against loaded official subjects map!
        const sid = n.subjectId ?? n.subject_id ?? n.disciplineId;
        if (sid != null && subMap?.[String(sid)]?.name && !isBadLessonName(subMap[String(sid)].name)) {
            return subMap[String(sid)].name.trim();
        }
        // 3. Fallback name ONLY if this is genuinely a lesson slot inside a lesson array
        if (inList && hasTimeOrSlot(n)) {
            const fb = n.nameRu || n.nameKz || n.name || n.titleRu || n.titleKz || n.title || n.lessonName || '';
            if (fb && typeof fb === 'string' && !isBadLessonName(fb)) return fb.trim();
        }
        return '';
    };

    const getPet = () => {
        const p = Object.assign(
            { n: 'Пиксель', xp: 0, lv: 1, h: 85, c: 30, g: 'auto', owned: [], daily: '', lastT: Date.now(), tr: { k: 1, b: 0, s: 0 }, seen: [], foc: 0 },
            LS('bos_pet21', LS('bos_pet20', LS('bos_pet19', {})))
        );
        if (!Array.isArray(p.owned)) p.owned = [];
        if (!Array.isArray(p.seen)) p.seen = [];
        if (!p.tr || typeof p.tr !== 'object') p.tr = { k: 1, b: 0, s: 0 };
        const hrs = Math.floor((Date.now() - (p.lastT || Date.now())) / 36e5);
        if (hrs > 0) { p.h = Math.max(15, p.h - hrs * 2); p.lastT = Date.now(); SS('bos_pet21', p); }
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

    // --- BULLETPROOF NETWORK & SCHEDULE ENGINE ---
    if (!window.__bosH50) {
        window.__bosH50 = true;
        window.__bosAuth = null;
        window.__bosLog = [];
        const seenUrlT = {};

        const normalizeStore = raw => {
            const s = Object.assign({ sub: {}, mk: {}, meta: {}, tt: {}, ttDate: {}, urls: [] }, raw && typeof raw === 'object' ? raw : {});
            ['sub', 'mk', 'meta', 'tt', 'ttDate'].forEach(k => { if (!s[k] || typeof s[k] !== 'object' || Array.isArray(s[k])) s[k] = {}; });
            if (!Array.isArray(s.urls)) s.urls = [];
            // Clean any bogus 1-word/weekday lessons cached by older versions
            for (let d = 1; d <= 6; d++) {
                if (Array.isArray(s.tt[d])) s.tt[d] = s.tt[d].filter(l => l && !isBadLessonName(l.nm));
            }
            return s;
        };
        window.__bosNormalizeStore = normalizeStore;
        window.__bosS = normalizeStore(LS('bos_v21', LS('bos_v20', {})));

        const pushLog = (u, info) => {
            const cleanU = String(u || 'dom').replace(/^https?:\/\/[^/]+/, '');
            if (window.__bosLog[0]?.u === cleanU && window.__bosLog[0]?.info === info) return;
            window.__bosLog.unshift({ t: new Date().toTimeString().slice(0, 8), u: cleanU, info });
            if (window.__bosLog.length > 25) window.__bosLog.pop();
        };

        const replaceDayClean = (dw, list, srcDate, srcMode = 'api') => {
            const S = window.__bosS;
            const cleanIn = list.filter(l => l && !isBadLessonName(l.nm));
            if (!cleanIn.length) return 0;
            const prev = toArr(S.tt[dw]);
            const prevAuto = prev.filter(x => !x.man);
            // Protect multi-lesson days from being wiped by a 1-lesson detail API call or weak fallback
            if (srcMode === 'dom' && prevAuto.length >= cleanIn.length) return 0;
            if (srcMode === 'quarter' && prevAuto.length >= 2) return 0;
            if (prevAuto.length >= 2 && cleanIn.length === 1) return 0;
            if (srcDate && S.ttDate[dw] && S.ttDate[dw] !== srcDate) {
                if (dateDistDays(srcDate) > dateDistDays(S.ttDate[dw]) && prevAuto.length >= 2) return 0;
            }
            const manuals = prev.filter(x => x.man);
            const seen = new Set(), out = [];
            cleanIn.sort((a, b) => (a.num || 99) - (b.num || 99) || t2m(a.st) - t2m(b.st));
            cleanIn.forEach((l, i) => {
                const key = `${l.st}|${l.nm.toLowerCase()}`;
                if (seen.has(key)) return;
                seen.add(key);
                out.push({ ...l, num: l.num || (i + 1), uid: `a_${dw}_${i}_${l.st}` });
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
            if (m) gM = true; gL += lCnt; gC += coins;
            clearTimeout(svT);
            svT = setTimeout(() => {
                SS('bos_v21', window.__bosS);
                const gm = gM, gl = gL, gc = gC; gM = false; gL = 0; gC = 0;
                window.__bosData?.(gm, gl > 0, gc);
                const wm = sessionStorage.getItem('bos_web');
                if ((wm === 'm' && gm) || (wm === 'l' && gl > 0 && loadedDaysCount() >= 4)) {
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

            const S = window.__bosS, cfg = LS('bos_cfg50', LS('bos_cfg30', LS('bos_cfg25', { shift: '', dur: 45 })));
            const bells = getBells(cfg), dur = cfg.dur || 45;
            let ch = false, m = false, lCnt = 0, coins = 0;

            if (/\/(diary|schedule|timetable|lesson|subjects)/i.test(urlStr) && urlStr.startsWith('http') && !S.urls.includes(urlStr)) {
                S.urls.push(urlStr);
                if (S.urls.length > 25) S.urls.shift();
            }
            const data = res.data !== undefined ? res.data : res, urlQ = qOf('', urlStr), defQ = urlQ || curQNow();

            // 1. /diary/quarter subjects + schedules (ALSO builds fallback week schedule automatically!)
            if (urlStr.includes('/diary/quarter') && Array.isArray(data)) {
                const qByDate = {};
                data.forEach(it => {
                    if (!it?.subjectId) return;
                    const id = String(it.subjectId), pv = S.sub[id] || {};
                    const nm = pickLoc(it.subject) || pickLoc(it.discipline) || it.subjectName || it.subjectNameRu || it.nameRu || it.name || pv.name || ('Предмет ' + id);
                    const sM = {}, cM = {};
                    (pv.sL || []).forEach((x, i) => sM[x.u || (x.q + '_' + (x.d || i))] = x);
                    (pv.cL || []).forEach((x, i) => cM[x.u || (x.q + '_' + (x.d || i))] = x);
                    (it.schedules || []).forEach((sc, i) => {
                        const dt = sc.date || sc.lessonDate || '', kd = kzDate(dt), q = qOf(dt, urlStr) || defQ;
                        if (sc.uuid) S.meta[sc.uuid] = { d: dt, q };
                        const wk = workKind(sc), mx = Number(sc.markMax || sc.maxMark || 0);
                        if (wk === 'sor') sM[sc.uuid || (q + '_' + (dt || 's' + i))] = { u: sc.uuid || '', d: dt, q, max: mx };
                        else if (wk === 'soch') cM[sc.uuid || (q + '_' + (dt || 'c' + i))] = { u: sc.uuid || '', d: dt, q, max: mx };
                        if (kd && !isBadLessonName(nm)) {
                            const dw = toDow(kd);
                            if (dw >= 1 && dw <= 6) {
                                qByDate[kd] = qByDate[kd] || { dw, arr: [] };
                                const num = Number(sc.lessonNumber || sc.lesson_number || sc.number || sc.order) || 0;
                                const rawSt = parseHM(sc.timeStart || sc.startTime || sc.beginTime);
                                const rawEn = parseHM(sc.timeEnd || sc.endTime);
                                const rm = pickLoc(sc.cabinet) || pickLoc(sc.room) || String(sc.cabinetNumber || sc.roomNumber || '');
                                qByDate[kd].arr.push({ rawSt, rawEn, num, id, nm, rm });
                            }
                        }
                    });
                    S.sub[id] = { id, name: nm, pt: it.periodType || pv.pt || 'quarter', st: it.scoreType || pv.st || 'mark', sL: Object.values(sM), cL: Object.values(cM) };
                    ch = true;
                });
                // Pick the best active school date per weekday from quarter schedules as automatic fallback
                const bestQDay = {};
                Object.entries(qByDate).forEach(([kd, obj]) => {
                    if (obj.arr.length < 2) return;
                    const ex = bestQDay[obj.dw];
                    if (!ex || dateDistDays(kd) < dateDistDays(ex.kd)) bestQDay[obj.dw] = { kd, arr: obj.arr };
                });
                let qAdded = 0;
                Object.entries(bestQDay).forEach(([dw, obj]) => {
                    const built = obj.arr.sort((a, b) => (a.num || 99) - (b.num || 99) || t2m(a.rawSt) - t2m(b.rawSt)).map((x, idx) => {
                        const n = x.num || (idx + 1);
                        const st = x.rawSt || bells[n - 1] || addM(bells[0], (n - 1) * (dur + 10));
                        const en = x.rawEn || addM(st, dur);
                        return { st, en, num: n, id: x.id, nm: x.nm, rm: x.rm, man: false };
                    });
                    qAdded += replaceDayClean(dw, built, obj.kd, 'quarter');
                });
                if (qAdded > 0) pushLog(urlStr, `авто из четверти: +${qAdded} ур.`);
                return ch && flush(true, qAdded, 0);
            }

            // 2. /subjects directory
            if (urlStr.includes('/subjects') && Array.isArray(data)) {
                data.forEach(it => {
                    const id = String(it.subjectId || it.id || '');
                    const nm = pickLoc(it.subject) || it.nameRu || it.nameKz || it.name || it.title || '';
                    if (id && nm && !isBadLessonName(nm)) {
                        S.sub[id] = Object.assign({ id, pt: 'quarter', st: 'mark', sL: [], cL: [] }, S.sub[id] || {}, { name: String(nm).trim() });
                        ch = true;
                    }
                });
                return ch && flush(false, 0, 0);
            }

            // 3. /diary/quarter marks map
            if (urlStr.includes('/diary/quarter') && data && !Array.isArray(data)) {
                Object.entries(data).forEach(([k, r]) => {
                    if (!r || typeof r !== 'object') return;
                    const mt = S.meta[k] || {};
                    const dt = r.date || r.lessonDate || r.formattedScore?.date || r.sor?.date || r.soch?.date || mt.d || '';
                    r.__q = qOf(dt, urlStr) || mt.q || urlQ || S.mk[k]?.__q || 0;
                    r.__dt = dt || S.mk[k]?.__dt || '';
                    if (!S.mk[k]) coins += rewardPet(k, r);
                    S.mk[k] = r; ch = m = true;
                });
                return ch && flush(m, 0, coins);
            }

            // Skip unrelated endpoints
            if (/\/(summary|estimates|marks|grades|auth|login|news|notifications|user|profile|settings|homework|chat|attendance|rating)/i.test(urlStr) || urlStr.includes('cdn-cgi')) return;

            // 4. Dedicated Timetable / Diary JSON Walker (strict, wrapper-safe, subjectId-aware)
            const byDate = {}, byDw = {};
            const urlDateM = urlStr.match(/[?&](?:date|startDate|from|weekStart|day)=([^&]+)/i);
            const urlKd = urlDateM ? kzDate(decodeURIComponent(urlDateM[1])) : '';

            const walk = (n, pKd, pW, inList) => {
                if (!n || typeof n !== 'object') return;
                if (Array.isArray(n)) return n.forEach(el => walk(el, pKd, pW, true));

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

                // Only accept leaf lesson objects (NEVER swallow parent containers that hold child arrays!)
                if (!hasChildArr(n) && dw >= 1 && dw <= 6 && !n.isCanceled && !n.deleted) {
                    const nm = resolveLessonName(n, S.sub, inList);
                    if (nm) {
                        const bucket = cKd ? (byDate[cKd] = byDate[cKd] || { dw, arr: [] }) : (byDw[dw] = byDw[dw] || { dw, arr: [] });
                        const num = Number(n.lessonNumber || n.lesson_number || n.number || n.order || n.position || n.index) || (bucket.arr.length + 1);
                        const rawSt = parseHM(n.timeStart || n.startTime || n.start_time || n.beginTime || n.start || n.time);
                        const rawEn = parseHM(n.timeEnd || n.endTime || n.end_time || n.end);
                        const st = rawSt || bells[num - 1] || addM(bells[0], (num - 1) * (dur + 10));
                        const en = rawEn || addM(st, dur);
                        const rm = pickLoc(n.cabinet) || pickLoc(n.room) || pickLoc(n.classroom) || String(n.cabinetNumber || n.roomNumber || '');
                        bucket.arr.push({ st, en, num, id: String(n.subjectId || n.subject_id || nm), nm, rm, man: false });
                        return;
                    }
                }

                Object.entries(n).forEach(([k, v]) => {
                    if (!v || typeof v !== 'object') return;
                    const kLow = k.toLowerCase();
                    if (SKIP_KEYS.has(kLow)) return;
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
                if (!ex || (obj.arr.length >= 2 && ex.arr.length < 2) || (dateDistDays(kd) < dateDistDays(ex.kd) && obj.arr.length >= ex.arr.length)) {
                    chosenByDw[obj.dw] = { kd, arr: obj.arr };
                }
            });
            Object.entries(byDw).forEach(([dw, obj]) => {
                if (!chosenByDw[dw] && obj.arr.length) chosenByDw[dw] = { kd: '', arr: obj.arr };
            });

            const days = Object.keys(chosenByDw);
            if (days.length) {
                let total = 0;
                days.forEach(dw => {
                    const cnt = replaceDayClean(dw, chosenByDw[dw].arr, chosenByDw[dw].kd, 'api');
                    if (cnt > 0) { total += cnt; lCnt += cnt; ch = true; }
                });
                if (total > 0) pushLog(urlStr, `+${total} ур. (дни: ${days.join(',')})`);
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
            const S = window.__bosS, cfg = LS('bos_cfg50', LS('bos_cfg30', { shift: '', dur: 45 }));
            const bells = getBells(cfg), dur = cfg.dur || 45;
            const subNames = Object.values(S.sub || {}).map(x => x.name).filter(Boolean);
            const lines = (document.body?.innerText || '').split('\n').map(l => l.trim()).filter(Boolean);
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
                    if (isBadLessonName(nm)) return;
                    found[curDw] = found[curDw] || [];
                    found[curDw].push({ st, en, num, id: nm, nm, rm: '', man: false });
                };
                const tmRange = line.match(/^(\d{1,2}:\d{2})\s*[-–—]\s*(\d{1,2}:\d{2})$/);
                if (tmRange && lines[i + 1] && !isBadLessonName(lines[i + 1])) {
                    pushL(parseHM(tmRange[1]), parseHM(tmRange[2]), ++seq, lines[i + 1]);
                    i++; continue;
                }
                const numSub = line.match(/^([1-8])[\.\)]\s+([А-ЯӘІҢҒҮҰҚӨҺA-Za-z].{2,55})$/);
                if (numSub && !isBadLessonName(numSub[2])) {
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
            Object.entries(found).forEach(([dw, arr]) => { added += replaceDayClean(dw, arr, '', 'dom'); });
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
                    if (this.responseType === 'json' && this.response && typeof this.response === 'object') ingest(this.__u, this.response);
                    else if (!this.responseType || this.responseType === 'text') {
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

    // --- PIXEL COMPANION SPRITES (12x12) ---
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
        host.style.cssText = 'all:initial;position:fixed;inset:0;width:100%;height:100%;z-index:2147483647;pointer-events:none;color-scheme:dark;';
        (document.documentElement || document.body).appendChild(host);
        const root = host.attachShadow({ mode: 'open' });
        const $ = id => root.getElementById(id);

        const CFG = Object.assign(
            { bg: 'obsidian', ac: '#38BDF8', shift: '', shiftAsked: false, dur: 45, cBells: SHIFTS.custom.t, wStyle: 'glass', wAvg: true, snd: true, hap: true, notif: true, oled: false, ambSnd: 'none' },
            LS('bos_cfg50', LS('bos_cfg30', LS('bos_cfg25', {})))
        );
        if (!['obsidian', 'sapphire', 'aurora', 'amethyst', 'emerald', 'carbon'].includes(CFG.bg)) CFG.bg = 'obsidian';
        if (!['glass', 'oled', 'midnight', 'emerald', 'nothing', 'light'].includes(CFG.wStyle)) CFG.wStyle = 'glass';
        const svCfg = () => SS('bos_cfg50', CFG);
        let bgData = '';

        const BGS = {
            obsidian: { n: 'Obsidian', sub: 'Дымчатое стекло', st: '#05070B', base: '#05070B', o1: 'rgba(56,189,248,.18)', o2: 'rgba(129,140,248,.16)', tint: '15,19,30', bd: 'rgba(255,255,255,.09)', sp: 'rgba(255,255,255,.22)', ac: '#38BDF8', ac2: '#818CF8' },
            sapphire: { n: 'Sapphire', sub: 'Ночной сапфир', st: '#040814', base: '#040814', o1: 'rgba(59,130,246,.24)', o2: 'rgba(99,102,241,.22)', tint: '13,22,44', bd: 'rgba(147,197,253,.13)', sp: 'rgba(191,219,254,.26)', ac: '#60A5FA', ac2: '#818CF8' },
            aurora:   { n: 'Aurora',   sub: 'Северное стекло', st: '#030B0E', base: '#030B0E', o1: 'rgba(45,212,191,.22)', o2: 'rgba(167,139,250,.20)', tint: '10,26,32', bd: 'rgba(94,234,212,.13)', sp: 'rgba(153,246,228,.25)', ac: '#2DD4BF', ac2: '#A78BFA' },
            amethyst: { n: 'Amethyst', sub: 'Тёмный аметист', st: '#080412', base: '#080412', o1: 'rgba(192,132,252,.22)', o2: 'rgba(244,114,182,.18)', tint: '22,13,38', bd: 'rgba(216,180,254,.13)', sp: 'rgba(233,213,255,.25)', ac: '#C084FC', ac2: '#F472B6' },
            emerald:  { n: 'Emerald',  sub: 'Тёмный изумруд', st: '#040C09', base: '#040C09', o1: 'rgba(16,185,129,.22)', o2: 'rgba(52,211,153,.16)', tint: '10,28,22', bd: 'rgba(110,231,183,.13)', sp: 'rgba(167,243,208,.25)', ac: '#34D399', ac2: '#2DD4BF' },
            carbon:   { n: 'Carbon',   sub: 'OLED неон',      st: '#000000', base: '#000000', o1: 'rgba(255,46,99,.20)',  o2: 'rgba(249,115,22,.14)', tint: '14,14,20', bd: 'rgba(255,255,255,.09)', sp: 'rgba(255,107,139,.30)', ac: '#FF2E63', ac2: '#FB923C' }
        };
        const WSTYLES = { glass: 'Glass', oled: 'OLED', midnight: 'Сапфир', emerald: 'Аврора', nothing: 'Carbon', light: 'Светлый' };
        const ACS = ['#38BDF8', '#60A5FA', '#2DD4BF', '#C084FC', '#FF2E63', '#FB923C'];
        const PAL = ['#38BDF8', '#A78BFA', '#34D399', '#FB923C', '#FB7185', '#2DD4BF'];

        const sCol = nm => { let h = 0; for (let i = 0; i < String(nm).length; i++) h = (h * 31 + nm.charCodeAt(i)) | 0; return PAL[Math.abs(h) % PAL.length]; };
        const rgba = (hx, a) => {
            let h = String(hx || '#38BDF8').replace('#', '').trim();
            if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
            const n = parseInt(h, 16);
            return isNaN(n) ? `rgba(56,189,248,${a})` : `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
        };
        const isLightAc = hx => ['#2DD4BF', '#38BDF8', '#34D399', '#FBBF24'].includes(String(hx || '').toUpperCase());

        // --- WEB AUDIO SFX + OFFLINE AMBIENT FOCUS SOUNDS ---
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
                o.frequency.setValueAtTime(type === 'coin' ? 880 : type === 'bad' ? 190 : type === 'ok' ? 560 : 420, now);
                if (type === 'coin') o.frequency.exponentialRampToValueAtTime(1400, now + .08);
                g.gain.setValueAtTime(.03, now);
                g.gain.exponentialRampToValueAtTime(.001, now + .09);
                o.start(now); o.stop(now + .09);
            } catch {}
        };
        const stopAmbient = () => { ambNodes.forEach(n => { try { n.stop?.(); n.disconnect?.(); } catch {} }); ambNodes = []; };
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
                    const flt = c.createBiquadFilter(); flt.type = 'lowpass'; flt.frequency.value = 800;
                    const g = c.createGain(); g.gain.value = 0.085;
                    src.connect(flt); flt.connect(g); g.connect(c.destination); src.start();
                    ambNodes = [src, flt, g];
                } else {
                    const freqs = mode === 'space' ? [110, 164.8] : [200, 210];
                    const flt = c.createBiquadFilter(); flt.type = 'lowpass'; flt.frequency.value = mode === 'space' ? 280 : 420;
                    const g = c.createGain(); g.gain.value = mode === 'space' ? 0.03 : 0.022;
                    flt.connect(g); g.connect(c.destination);
                    ambNodes = [...freqs.map(f => { const o = c.createOscillator(); o.type = 'sine'; o.frequency.value = f; o.connect(flt); o.start(); return o; }), flt, g];
                }
            } catch {}
        };
        const hap = k => { if (CFG.hap && window.BilimNative?.haptic) window.BilimNative.haptic(k || 'tick'); if (k === 'ok') playSnd('ok'); };

        const I = {
            home:   `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="9" rx="2"/><rect x="14" y="3" width="7" height="5" rx="2"/><rect x="14" y="12" width="7" height="9" rx="2"/><rect x="3" y="16" width="7" height="5" rx="2"/></svg>`,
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
            trend:  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17l6-6 4 4 8-8"/><path d="M17 7h4v4"/></svg>`,
            flag:   `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><path d="M4 22v-7"/></svg>`,
            week:   `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M3 10h18M9 10v10M15 10v10"/></svg>`,
            star:   `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`,
            game:   `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="6" width="20" height="12" rx="4"/><path d="M6 12h4M8 10v4M15 11h.01M18 13h.01"/></svg>`
        };

        // --- 120 FPS HARDWARE-COMPOSITED CSS (Zero per-card blur lag, strict dark contrast!) ---
        root.innerHTML = `<style id="bos-vars"></style><style>
            :host{color-scheme:dark;color:#F8FAFC}
            *{box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,"SF Pro Display","Inter",Roboto,sans-serif;-webkit-tap-highlight-color:transparent}
            button,input,select,textarea{color:var(--tx);font-family:inherit}
            button{cursor:pointer}
            @keyframes slideUp{from{transform:translate3d(0,28px,0);opacity:0}to{transform:translate3d(0,0,0);opacity:1}}
            @keyframes spin{to{transform:rotate(360deg)}}
            @keyframes popIn{from{transform:scale(.78);opacity:0}to{transform:scale(1);opacity:1}}

            #app{position:fixed;inset:0;width:100%;height:100%;background-color:var(--base);background-image:var(--bgImg);background-size:var(--bgSz);background-position:center;color:var(--tx);display:flex;flex-direction:column;font-variant-numeric:tabular-nums;pointer-events:auto;overflow:hidden;color-scheme:dark}
            #app.img::before{content:'';position:fixed;inset:0;background:rgba(4,6,12,.64);pointer-events:none;z-index:0}
            #app.min{display:none}
            #app>*{position:relative;z-index:1}

            /* 120fps Smoked Translucent Bento Cards (Zero GPU blur choke on scroll!) */
            .card{background:var(--c1);border:1px solid var(--bd);border-top-color:var(--sp);border-radius:var(--rad);box-shadow:0 8px 24px rgba(0,0,0,.36),inset 0 1px 0 rgba(255,255,255,.11);contain:layout style paint;transition:transform .12s cubic-bezier(.22,1,.36,1)}
            .hero{background:var(--cHi);border:1px solid var(--bd);border-top-color:var(--sp);border-radius:var(--rad);box-shadow:0 12px 28px rgba(0,0,0,.44),0 0 24px var(--ag2),inset 0 1px 0 rgba(255,255,255,.16);contain:layout style paint;transition:transform .12s cubic-bezier(.22,1,.36,1)}
            .tap:active{transform:scale3d(.972,.972,1)}

            /* Slim Single-Row Header */
            .top{padding:11px 14px 6px;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-shrink:0}
            .top-l{min-width:0;display:flex;flex-direction:column;gap:3px;flex:1}
            .ht{font-size:21px;font-weight:900;letter-spacing:-.5px;line-height:1.1;color:var(--tx);display:flex;align-items:center;gap:7px}
            .ht-sub{font-size:11px;font-weight:700;color:var(--mu)}
            #pill{display:inline-flex;align-items:center;gap:6px;max-width:100%;padding:3px 9px 3px 7px;border-radius:99px;background:rgba(255,255,255,.07);border:1px solid var(--bd);font-size:11px;font-weight:700;color:var(--mu);width:fit-content}
            #pill.toast{color:var(--tx);border-color:var(--ac);background:var(--as)}
            #it{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
            .pdot{width:6px;height:6px;border-radius:50%;flex-shrink:0;background:var(--ac);box-shadow:0 0 7px var(--ac)}
            .icb{width:34px;height:34px;border-radius:11px;display:inline-flex;align-items:center;justify-content:center;color:var(--tx);background:rgba(255,255,255,.07);border:1px solid var(--bd);border-top-color:var(--sp);padding:0;flex-shrink:0}
            .icb svg{width:16px;height:16px}
            .icb:active{transform:scale3d(.92,.92,1)}
            .icb.spin svg{animation:spin .65s linear infinite}

            /* Quarter Strip */
            .qb-wrap{padding:3px 14px 7px;flex-shrink:0}.qb-wrap.hide{display:none}
            .qb{display:grid;grid-template-columns:repeat(5,1fr);gap:3px;padding:3px;border-radius:13px;background:rgba(255,255,255,.05);border:1px solid var(--bd)}
            .qb button{background:0;border:0;color:var(--mu);padding:6px 0;border-radius:10px;font-size:11.5px;font-weight:750}
            .qb button.on{background:linear-gradient(135deg,var(--ac),var(--ac2));color:var(--actx);box-shadow:0 3px 12px var(--ag)}

            /* Scroll Area */
            .mn{flex:1;min-height:0;overflow-y:auto;padding:4px 14px 92px;-webkit-overflow-scrolling:touch;scrollbar-width:none}
            .mn::-webkit-scrollbar,.sh::-webkit-scrollbar{display:none}
            .sh{scrollbar-width:none}
            .pg{display:none}.pg.on{display:block}

            /* Grid & Primitives (360px Safe!) */
            .cd{padding:13px 14px;margin-bottom:9px}
            .bgrid{display:grid;grid-template-columns:1.08fr .92fr;gap:9px;margin-bottom:9px}
            .bstack{display:flex;flex-direction:column;gap:9px}
            .btile{padding:12px 13px;display:flex;flex-direction:column;justify-content:space-between;min-width:0}
            .blbl{font-size:10px;font-weight:800;letter-spacing:.7px;text-transform:uppercase;color:var(--mu);display:flex;align-items:center;justify-content:space-between;gap:4px}
            .blbl svg{width:13px;height:13px;opacity:.85}
            .row{display:flex;align-items:center;gap:7px;min-width:0}
            .bet{display:flex;justify-content:space-between;align-items:center;gap:8px;min-width:0}
            .g2{display:grid;grid-template-columns:1fr 1fr;gap:8px}
            .g3{display:grid;grid-template-columns:repeat(3,1fr);gap:7px}
            .g4{display:grid;grid-template-columns:repeat(4,1fr);gap:6px}
            .g5{display:grid;grid-template-columns:repeat(5,1fr);gap:5px}
            .sl{font-size:10px;font-weight:800;letter-spacing:.75px;text-transform:uppercase;color:var(--mu);margin:13px 4px 6px;display:flex;justify-content:space-between;align-items:center;gap:6px}

            /* Quick Action Bento */
            .qa{padding:10px 4px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;text-align:center;cursor:pointer;position:relative}
            .qa-ic{width:30px;height:30px;border-radius:10px;display:flex;align-items:center;justify-content:center;background:var(--as);color:var(--ac);border:1px solid var(--bd)}
            .qa-ic svg{width:15px;height:15px}
            .qa span{font-size:10.5px;font-weight:750;color:var(--tx)}
            .qa-bdg{position:absolute;top:5px;right:6px;background:var(--or);color:#09090B;font-size:9px;font-weight:900;padding:1px 5px;border-radius:99px}

            /* Segments, Tags & Chips */
            .sg{background:rgba(0,0,0,.36);border:1px solid var(--bd);border-radius:12px;padding:3px;display:flex;gap:3px}
            .sg button{flex:1;background:0;border:0;color:var(--mu);padding:6px 2px;border-radius:9px;font-size:11.5px;font-weight:750;min-width:0}
            .sg button.on{background:rgba(255,255,255,.15);color:var(--tx);box-shadow:inset 0 1px 0 rgba(255,255,255,.2)}
            .day-dot{width:4px;height:4px;border-radius:50%;background:var(--ac);margin:2px auto 0;display:block}
            .chips{display:flex;gap:6px;overflow-x:auto;padding-bottom:8px;scrollbar-width:none}.chips::-webkit-scrollbar{display:none}
            .chip{background:rgba(255,255,255,.06);border:1px solid var(--bd);color:var(--mu);padding:6px 11px;border-radius:99px;font-size:11.5px;font-weight:750;white-space:nowrap}
            .chip.on{background:var(--as);color:var(--ac);border-color:var(--ac)}
            .tg{display:inline-flex;align-items:center;gap:4px;font-size:10.5px;font-weight:750;padding:3px 8px;border-radius:8px;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.07);color:var(--mu)}
            .ch{display:inline-flex;align-items:center;gap:5px;font-size:11.5px;font-weight:800;padding:5px 9px;border-radius:10px;margin:3px 4px 0 0;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.11);color:var(--tx)}

            .li{padding:10px 0;border-bottom:1px solid rgba(255,255,255,.065)}
            .li:first-child{padding-top:2px}.li:last-child{padding-bottom:2px;border-bottom:0}
            .pill{min-width:36px;height:36px;border-radius:12px;display:inline-flex;align-items:center;justify-content:center;font-size:16px;font-weight:900;flex-shrink:0;border:1px solid rgba(255,255,255,.11)}
            .br{height:5px;background:rgba(255,255,255,.10);border-radius:99px;overflow:hidden;margin-top:7px}
            .br i{display:block;height:100%;border-radius:99px;background:linear-gradient(90deg,var(--ac),var(--ac2))}
            .dot{width:7px;height:7px;border-radius:50%;display:inline-block;margin-right:4px}

            /* Floating Frosted Glass Dock (1 of only 2 backdrop-filter surfaces for 120fps!) */
            .dkw{position:fixed;left:12px;right:12px;bottom:10px;z-index:18;pointer-events:none}
            .dk{pointer-events:auto;width:100%;background:rgba(9,12,20,.76);backdrop-filter:blur(20px) saturate(165%);-webkit-backdrop-filter:blur(20px) saturate(165%);border:1px solid var(--bd);border-top-color:var(--sp);border-radius:22px;padding:4px;display:grid;grid-template-columns:repeat(4,1fr);gap:3px;box-shadow:0 12px 32px rgba(0,0,0,.55),inset 0 1px 0 rgba(255,255,255,.16)}
            .dk button{width:100%;background:0;border:0;color:var(--mu);padding:7px 2px 6px;border-radius:18px;font-size:10px;font-weight:750;display:flex;flex-direction:column;align-items:center;gap:3px;position:relative}
            .dk button svg{width:19px;height:19px}
            .dk button.on{background:linear-gradient(155deg,var(--as),rgba(255,255,255,.07));color:var(--ac);box-shadow:inset 0 1px 0 rgba(255,255,255,.2)}
            .dk-bdg{position:absolute;top:4px;right:18%;background:var(--or);color:#09090B;font-size:9px;font-weight:900;padding:1px 5px;border-radius:99px;min-width:15px;text-align:center}

            /* Minimized Web Return Bar */
            #fab-bar{position:fixed;bottom:12px;left:12px;right:12px;display:none;gap:7px;z-index:22;pointer-events:auto}
            #fab-bar.on{display:flex}
            #fab{flex:1;min-width:0;background:linear-gradient(135deg,var(--ac),var(--ac2));color:var(--actx);border:1px solid rgba(255,255,255,.32);border-radius:16px;padding:11px 13px;font-size:12px;font-weight:850;display:flex;align-items:center;justify-content:space-between;gap:6px;box-shadow:0 8px 24px var(--ag)}
            #fab span:first-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
            #fab-dom{background:rgba(12,16,28,.88);color:var(--tx);border:1px solid var(--sp);border-radius:16px;padding:0 13px;font-size:12px;font-weight:800;flex-shrink:0}

            /* Frosted Glass Bottom Sheet */
            #shbg{display:none;position:fixed;inset:0;background:rgba(2,4,10,.76);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);z-index:30;align-items:flex-end;pointer-events:auto;color-scheme:dark}
            #shbg.on{display:flex}
            .sh{width:100%;max-height:89vh;overflow-y:auto;background:linear-gradient(180deg,rgba(15,19,31,.97) 0%,rgba(8,10,18,.99) 100%);color:var(--tx);border-top:1px solid var(--sp);border-radius:26px 26px 0 0;padding:10px 15px 30px;box-shadow:0 -12px 40px rgba(0,0,0,.68),inset 0 1px 0 rgba(255,255,255,.16);color-scheme:dark}
            .sh.anim{animation:slideUp .16s ease-out}
            .sh-bar{width:38px;height:4px;border-radius:99px;background:rgba(255,255,255,.22);margin:0 auto 11px}

            /* High-Contrast Controls */
            .bt{width:100%;background:linear-gradient(135deg,var(--ac),var(--ac2));color:var(--actx);border:1px solid rgba(255,255,255,.28);padding:11px 14px;border-radius:14px;font-size:13px;font-weight:850;box-shadow:0 6px 18px var(--ag)}
            .b2{background:rgba(255,255,255,.075);border:1px solid var(--bd);border-top-color:var(--sp);color:var(--tx);padding:9px 10px;border-radius:13px;font-size:12px;font-weight:750;display:inline-flex;align-items:center;justify-content:center;gap:5px;min-width:0}
            .b2 svg{width:14px;height:14px;flex-shrink:0}
            .b2.on{border-color:var(--ac);background:var(--as);color:var(--ac)}
            .bt:active,.b2:active{transform:scale3d(.96,.96,1)}
            .ip{width:100%;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.14);color:var(--tx);padding:10px 12px;border-radius:13px;font-size:13px;font-weight:600;outline:0;color-scheme:dark}
            .ip::placeholder{color:var(--mu);opacity:.8}
            .ip:focus{border-color:var(--ac);background:rgba(255,255,255,.11)}
            select.ip option{background:#0D121F;color:#F8FAFC}
            .sw-wrap{position:relative;margin-bottom:8px}
            .sw-ic{position:absolute;left:11px;top:50%;transform:translateY(-50%);width:15px;height:15px;color:var(--mu);pointer-events:none}
            .sw-wrap .ip{padding-left:34px;padding-right:32px}
            .sw-cl{position:absolute;right:7px;top:50%;transform:translateY(-50%);width:24px;height:24px;border-radius:99px;background:rgba(255,255,255,.1);border:0;color:var(--tx);display:none;align-items:center;justify-content:center;padding:0}
            .sw-cl svg{width:12px;height:12px}
            .sw{width:44px;height:24px;border-radius:99px;background:rgba(255,255,255,.16);border:1px solid rgba(255,255,255,.1);position:relative;flex-shrink:0;transition:background .15s}
            .sw.on{background:var(--gr)}
            .sw:after{content:'';position:absolute;top:2px;left:2px;width:18px;height:18px;border-radius:50%;background:#fff;transition:transform .14s ease-out}
            .sw.on:after{transform:translate3d(20px,0,0)}
            input[type="range"]{accent-color:var(--ac);height:6px;cursor:pointer}

            /* Companion & Mini-Game */
            .pet-stage{width:144px;height:144px;margin:8px auto;border-radius:24px;background:radial-gradient(circle at 50% 42%,var(--as),rgba(255,255,255,.04) 72%);border:1px solid var(--sp);display:flex;align-items:center;justify-content:center;cursor:pointer;overflow:hidden}
            #pet-cv{width:128px;height:128px;image-rendering:pixelated;image-rendering:crisp-edges}
            .pet-say{display:inline-block;padding:4px 11px;border-radius:99px;background:rgba(255,255,255,.08);border:1px solid var(--bd);font-size:11px;font-weight:700;color:var(--tx);margin-bottom:6px}
            .ach{padding:8px 6px;border-radius:13px;background:rgba(255,255,255,.05);border:1px solid var(--bd);text-align:center;opacity:.45}
            .ach.on{opacity:1;background:var(--as);border-color:var(--ac)}
            .arena{position:relative;height:250px;border-radius:18px;background:radial-gradient(circle at 50% 30%,var(--as),rgba(5,7,14,.9));border:1px solid var(--sp);overflow:hidden;margin:10px 0;user-select:none}
            .orb-t{position:absolute;width:52px;height:52px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:900;font-size:17px;border:1.5px solid rgba(255,255,255,.35);animation:popIn .12s ease-out;cursor:pointer}
        </style>
        <div id="fab-bar"><button id="fab"><span id="fi">Ждём данные...</span><span style="flex-shrink:0">← BilimOS</span></button><button id="fab-dom">Считать</button></div>
        <div id="app">
            <div class="top">
                <div class="top-l">
                    <div class="ht"><span id="ht">BilimOS</span><span class="ht-sub" id="clock">--:--</span></div>
                    <div id="pill"><span class="pdot" id="pdot"></span><span id="it">${VER}</span></div>
                </div>
                <div class="row" style="gap:6px;flex-shrink:0">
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
                    <button class="on" data-p="home">${I.home}<span>Обзор</span></button>
                    <button data-p="sched">${I.sched}<span>Уроки</span><span class="dk-bdg" id="hw-bdg" style="display:none">0</span></button>
                    <button data-p="grades">${I.grades}<span>Оценки</span></button>
                    <button data-p="pet">${I.pet}<span>Профиль</span></button>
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
            iMsg = m; $('pill').classList.add('toast'); updLive(true);
            clearTimeout(iTm);
            iTm = setTimeout(() => { iMsg = ''; $('pill').classList.remove('toast'); updLive(true); }, 2300);
        };
        const opSh = (h, keepScroll = false) => {
            stopGame();
            const wasOpen = shBg.classList.contains('on');
            const prevTop = keepScroll ? $('sh').scrollTop : 0;
            $('sh').classList.toggle('anim', !wasOpen);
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
            const b = BGS[CFG.bg] || BGS.obsidian, a = CFG.ac || b.ac || '#38BDF8';
            const actxCol = isLightAc(a) ? '#030712' : '#FFFFFF';
            const baseCol = CFG.oled ? '#000000' : b.base;
            const c1 = `linear-gradient(155deg, rgba(255,255,255,0.065) 0%, rgba(${b.tint},0.72) 50%, rgba(6,8,14,0.86) 100%)`;
            const cHi = `linear-gradient(145deg, ${rgba(a, .20)} 0%, rgba(${b.tint},0.78) 54%, rgba(6,8,14,0.92) 100%)`;
            const bgImg = bgData
                ? `url("${bgData}")`
                : (CFG.oled ? 'none' : `radial-gradient(circle at 12% 6%, ${b.o1} 0%, transparent 48%), radial-gradient(circle at 88% 22%, ${b.o2} 0%, transparent 48%)`);
            $('bos-vars').textContent = `:host,#app,#fab-bar,#shbg{--base:${baseCol};--bgImg:${bgImg};--bgSz:${bgData ? 'cover' : '100% 100%'};--c1:${c1};--cHi:${cHi};--bd:${b.bd};--sp:${b.sp};--tx:#F8FAFC;--mu:#9CA8C2;--rad:${CFG.bg === 'carbon' ? '16px' : '20px'};--ac:${a};--ac2:${b.ac2};--actx:${actxCol};--as:${rgba(a, .20)};--ag:${rgba(a, .36)};--ag2:${rgba(a, .11)};--gr:#34D399;--or:#FBBF24;--rd:#FB7185}`;
            app.classList.toggle('img', !!bgData);
            window.BilimNative?.setStatusBar?.(bgData || CFG.oled ? '#000000' : b.st, false);
            window.BilimNative?.setHaptics?.(!!CFG.hap);
        }
        applyStyle();
        getBg().then(v => { if (v) { bgData = v; applyStyle(); } });

        const DAYS = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
        const TT = { home: 'BilimOS', sched: 'Уроки', grades: 'Оценки', pet: 'Профиль' };
        const fmtD = s => { const kd = kzDate(s); return kd ? kd.slice(8, 10) + '.' + kd.slice(5, 7) : ''; };
        const todayDow = () => { const d = kzNow().getUTCDay(); return (d >= 1 && d <= 6) ? d : 1; };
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
            if (st.lastDay !== tk) { st.streak = (st.lastDay === yest) ? (st.streak + 1) : 1; st.lastDay = tk; }
            st.minsToday += mins; st.totalMins += mins; SS('bos_stats', st); return st;
        };
        const getEvents = () => {
            const arr = LS('bos_events', []);
            return Array.isArray(arr) ? arr.filter(x => x && x.title && x.date).sort((a, b) => a.date.localeCompare(b.date)) : [];
        };

        const detectInitialQ = () => {
            const cur = curQNow(), mks = Object.entries(window.__bosS.mk || {});
            if (!mks.length) return String(cur);
            const qs = new Set();
            mks.forEach(([k, r]) => {
                const mt = window.__bosS.meta?.[k] || {};
                const dt = r.__dt || r.date || r.formattedScore?.date || r.sor?.date || r.soch?.date || mt.d || '';
                const q = r.__q || mt.q || qOf(dt);
                if (q >= 1 && q <= 4) qs.add(q);
            });
            return (qs.has(cur) || !qs.size) ? String(cur) : String(Math.max(...qs));
        };

        let tab = 'home', sQ = detectInitialQ(), sD = String(todayDow()), hDay = 'today', gMode = 'list', gQ = '', gF = 'all', hwFilter = 'open';
        let lastSt = { avg: '—', c5: 0, c4: 0, c3: 0, c2: 0, gpa: '—' };

        // --- 120FPS rAF PET CANVAS (Only runs while Pet tab is open!) ---
        let petRaf = 0, petJump = 0, petHearts = [], petLine = '';
        const stopPetLoop = () => { if (petRaf) { cancelAnimationFrame(petRaf); petRaf = 0; } };
        const pickPetSay = () => {
            const p = getPet(), gNum = parseFloat(lastSt.gpa);
            if (p.h < 35) return 'Хочу кушать! Покорми меня 🥺';
            const pool = ['Ты справишься сегодня! ✨', 'Ещё чуть-чуть до 10-ки! 🔥', `Сытость ${p.h}% — полный заряд! ⚡`];
            if (!isNaN(gNum) && gNum >= 4.5) pool.unshift(`GPA ${lastSt.gpa} — отличный темп! 🏆`);
            return pool[Math.floor(Math.random() * pool.length)];
        };
        function startPetCanvas() {
            stopPetLoop();
            const cv = $('pet-cv'); if (!cv) return;
            const ctx = cv.getContext('2d');
            ctx.imageSmoothingEnabled = false;
            let lastTs = 0, t = 0;
            const frame = ts => {
                if (!cv.isConnected || app.classList.contains('min') || tab !== 'pet') { stopPetLoop(); return; }
                petRaf = requestAnimationFrame(frame);
                if (ts - lastTs < 50) return;
                lastTs = ts; t++;
                const curP = getPet(), curSp = SPRITES[curP.lv >= 10 ? 3 : curP.lv >= 6 ? 2 : curP.lv >= 3 ? 1 : 0];
                ctx.clearRect(0, 0, 128, 128);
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
                if (curP.h < 35 && Math.floor(t / 6) % 2 === 0) { ctx.fillStyle = '#38BDF8'; ctx.fillRect(ox + 9 * px, oy + 3 * px, 4, 8); }
                if (curP.g === 'v') { ctx.fillStyle = '#0F172A'; ctx.fillRect(ox + 2 * px, oy + 4 * px, 8 * px, px + 2); ctx.fillStyle = '#38BDF8'; ctx.fillRect(ox + 3 * px, oy + 4 * px, px, 4); ctx.fillRect(ox + 7 * px, oy + 4 * px, px, 4); }
                else if (curP.g === 'c') { ctx.fillStyle = '#FACC15'; ctx.fillRect(ox + 3 * px, oy - px, 6 * px, px); ctx.fillRect(ox + 3 * px, oy - 2 * px, px, px); ctx.fillRect(ox + 5.5 * px, oy - 2 * px, px, px); ctx.fillRect(ox + 8 * px, oy - 2 * px, px, px); ctx.fillStyle = '#FB7185'; ctx.fillRect(ox + 5.5 * px, oy - px, px, 4); }
                else if (curP.g === 'cap') { ctx.fillStyle = '#FB7185'; ctx.fillRect(ox + 3 * px, oy - 4, 6 * px, px); ctx.fillRect(ox + 3 * px, oy + 2, 8 * px, 4); }
                else if (curP.g === 'h') { ctx.fillStyle = '#22D3EE'; ctx.fillRect(ox + 2 * px, oy - 4, 8 * px, 4); ctx.fillRect(ox + 2, oy + 3 * px, px, 3 * px); ctx.fillRect(ox + 11 * px - 2, oy + 3 * px, px, 3 * px); }
                else if (curP.g === 'scarf') { ctx.fillStyle = '#F43F5E'; ctx.fillRect(ox + 2 * px, oy + 7 * px, 8 * px, px); ctx.fillStyle = '#FDA4AF'; ctx.fillRect(ox + 7 * px, oy + 8 * px, 2 * px, 2 * px); }
                else if (curP.g === 'halo') { const fy = Math.round(Math.sin(t * 0.16) * 2); ctx.fillStyle = '#FEF08A'; ctx.fillRect(ox + 3 * px, oy - 2 * px + fy, 6 * px, 4); ctx.fillStyle = '#FACC15'; ctx.fillRect(ox + 2 * px, oy - 2 * px + 2 + fy, 8 * px, 3); }
                else if (curP.g === 'bolt') { const ang = t * 0.22; ctx.fillStyle = '#FACC15'; ctx.fillRect(Math.round(64 + Math.cos(ang) * 46), Math.round(64 + Math.sin(ang) * 38), 6, 6); ctx.fillRect(Math.round(64 + Math.cos(ang + 3.14) * 46), Math.round(64 + Math.sin(ang + 3.14) * 38), 6, 6); }
                petHearts = petHearts.filter(h => h.a > 0);
                petHearts.forEach(h => {
                    h.y -= 2.3; h.a -= 0.055;
                    ctx.fillStyle = `rgba(251,113,133,${Math.max(0, h.a)})`;
                    const hx = Math.round(h.x), hy = Math.round(h.y);
                    ctx.fillRect(hx, hy, 4, 4); ctx.fillRect(hx + 6, hy, 4, 4); ctx.fillRect(hx, hy + 4, 10, 4); ctx.fillRect(hx + 3, hy + 8, 4, 4);
                });
            };
            petRaf = requestAnimationFrame(frame);
        }

        // --- FOCUS HUB ---
        let focIv = null, focLeft = 0, focTotal = 1500, focRun = false;
        const fmtSec = s => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
        const syncFocusTile = () => {
            const ft = $('hb-foc-t'), fs = $('hb-foc-s'), st = getStats();
            if (ft) { ft.textContent = focRun ? fmtSec(focLeft) : fmtSec(focTotal); ft.style.color = focRun ? 'var(--or)' : 'var(--tx)'; }
            if (fs) fs.textContent = focRun ? 'Идёт сессия' : (st.streak ? `🔥 ${st.streak}д · ${st.minsToday}м` : '+15 🪙 · +25 XP');
        };
        const stopFocus = () => { clearInterval(focIv); focIv = null; focRun = false; stopAmbient(); window.BilimNative?.setKeepScreen?.(false); syncFocusTile(); };
        function openFocus() {
            const R = 60, C = 2 * Math.PI * R, st = getStats();
            const drawF = () => {
                const cur = focRun ? focLeft : focTotal, frac = focTotal ? Math.max(0, Math.min(1, cur / focTotal)) : 1;
                if ($('ftm')) $('ftm').textContent = fmtSec(cur);
                if ($('fring')) $('fring').setAttribute('stroke-dashoffset', (C * (1 - frac)).toFixed(2));
                if ($('fgo')) { $('fgo').textContent = focRun ? 'Остановить' : 'Начать фокус'; $('fgo').style.background = focRun ? 'linear-gradient(135deg,#EF4444,#F97316)' : ''; }
                syncFocusTile();
            };
            const sounds = [['none', 'Тишина'], ['rain', 'Дождь'], ['space', 'Космос'], ['alpha', 'Альфа']];
            opSh(`<div class="bet" style="margin-bottom:10px">
                    <div class="row"><b style="font-size:18px">Фокус</b>${st.streak ? `<span class="tg" style="color:var(--or)">🔥 ${st.streak}д</span>` : ''}</div>
                    <button class="icb" id="fx">${I.close}</button>
                </div>
                <div class="hero cd" style="text-align:center;padding:18px 12px">
                    <div style="position:relative;width:144px;height:144px;margin:0 auto 8px">
                        <svg width="144" height="144" viewBox="0 0 144 144">
                            <circle cx="72" cy="72" r="${R}" fill="none" stroke="rgba(255,255,255,.1)" stroke-width="7"/>
                            <circle id="fring" cx="72" cy="72" r="${R}" fill="none" stroke="var(--ac)" stroke-width="7" stroke-linecap="round" stroke-dasharray="${C.toFixed(2)}" stroke-dashoffset="0" transform="rotate(-90 72 72)"/>
                        </svg>
                        <div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center">
                            <div id="ftm" style="font-size:32px;font-weight:900">${fmtSec(focRun ? focLeft : focTotal)}</div>
                            <div style="font-size:10.5px;color:var(--mu)">Сегодня: ${st.minsToday}м</div>
                        </div>
                    </div>
                    <div class="row" style="justify-content:center;gap:8px">
                        <button class="b2" id="f-m5" style="padding:5px 11px;font-size:11px">−5м</button>
                        <span style="font-size:11px;color:var(--mu)">+15 🪙 · +25 XP</span>
                        <button class="b2" id="f-p5" style="padding:5px 11px;font-size:11px">+5м</button>
                    </div>
                </div>
                <div class="g4" style="margin-bottom:10px">${[15, 25, 45, 5].map(m => `<button class="b2 ${focTotal === m * 60 ? 'on' : ''}" data-fm="${m}" style="padding:8px 0">${m}м</button>`).join('')}</div>
                <div class="sl" style="margin-top:4px"><span>Звук (оффлайн)</span></div>
                <div class="g4" style="margin-bottom:12px">${sounds.map(([id, n]) => `<button class="b2 ${CFG.ambSnd === id ? 'on' : ''}" data-asnd="${id}" style="padding:7px 2px;font-size:11px">${n}</button>`).join('')}</div>
                <button class="bt" id="fgo">${focRun ? 'Остановить' : 'Начать фокус'}</button>`);
            $('fx').onclick = clSh;
            const setDur = sec => { if (focRun) stopFocus(); focTotal = Math.max(60, Math.min(7200, sec)); focLeft = focTotal; drawF(); };
            $('f-m5').onclick = () => { hap('tick'); setDur(focTotal - 300); };
            $('f-p5').onclick = () => { hap('tick'); setDur(focTotal + 300); };
            $('sh').querySelectorAll('[data-fm]').forEach(b => b.onclick = () => { hap('tick'); setDur(+b.dataset.fm * 60); $('sh').querySelectorAll('[data-fm]').forEach(x => x.classList.toggle('on', x === b)); });
            $('sh').querySelectorAll('[data-asnd]').forEach(b => b.onclick = () => {
                CFG.ambSnd = b.dataset.asnd; svCfg(); hap('tick');
                $('sh').querySelectorAll('[data-asnd]').forEach(x => x.classList.toggle('on', x === b));
                if (focRun) startAmbient(CFG.ambSnd);
            });
            $('fgo').onclick = () => {
                if (focRun) { stopFocus(); drawF(); updLive(true); return; }
                focLeft = focTotal; focRun = true; hap('ok'); window.BilimNative?.setKeepScreen?.(true); startAmbient(CFG.ambSnd);
                focIv = setInterval(() => {
                    focLeft--; drawF(); updLive(false);
                    if (focLeft <= 0) {
                        const dm = Math.max(1, Math.round(focTotal / 60)); stopFocus(); addStudyMins(dm);
                        const p = getPet(); p.c += 15; p.xp += 25; p.foc = (p.foc || 0) + 1;
                        while (p.xp >= p.lv * 100) { p.xp -= p.lv * 100; p.lv++; }
                        SS('bos_pet21', p); playSnd('coin'); hap('ok'); toast(`Фокус +${dm}м • +15 🪙`); drawF(); render();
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
                <div style="display:flex;flex-direction:column;gap:8px">
                    ${Object.entries(SHIFTS).map(([k, v]) => `
                        <button class="b2 ${(CFG.shift || 's2_1400') === k ? 'on' : ''}" data-pick="${k}" style="justify-content:space-between;padding:12px 14px;width:100%">
                            <span>${v.n}</span><span style="font-size:11px;color:var(--mu)">${v.t[0]} – ${v.t[5]}</span>
                        </button>`).join('')}
                </div>`);
            $('spx').onclick = () => { if (!CFG.shift) { CFG.shift = 's2_1400'; CFG.shiftAsked = true; svCfg(); } fromSet ? openSet() : clSh(); };
            $('sh').querySelectorAll('[data-pick]').forEach(b => b.onclick = () => {
                CFG.shift = b.dataset.pick; CFG.shiftAsked = true; svCfg();
                if (CFG.shift === 'custom') return openBellsEditor();
                applyShiftAll(); toast('Смена: ' + SHIFTS[CFG.shift].n);
                fromSet ? openSet() : clSh(); render(); updLive(true);
            });
        }

        const isBot = () => !isOffline() && (/cdn-cgi|challenge/.test(location.href.toLowerCase()) || /moment|checking|ddos|подожд|проверк/i.test(document.title || ''));
        const isAuth = () => !isOffline() && (location.href.includes('login') || location.href.includes('auth') || !!document.querySelector('input[type="password"]'));
        const daySummary = () => [1, 2, 3, 4, 5, 6].map(d => `${DAYS[d]}:${lsOf(d).length}`).join(' ');
        const updFab = () => {
            if (isBot()) $('fi').textContent = 'Проверка (~5 сек)...';
            else if (isAuth()) $('fi').textContent = 'Войди в BilimClass';
            else if (sessionStorage.getItem('bos_web') === 'l') $('fi').textContent = daySummary();
            else $('fi').textContent = `Оценок: ${Object.keys(window.__bosS.mk || {}).length} · Уроков: ${countLessons()}`;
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
            hap('tap'); await window.__bosReplayPerf?.(); window.__bosScrapeDom?.(); updFab();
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
            $('mn').scrollTop = 0; render();
            if (scrollTargetId) setTimeout(() => { const el = $(scrollTargetId); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 50);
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
                await Promise.all(us.map(u => fetch(u, { credentials: 'include', headers: h }).then(r => { if (r.ok) ok++; else if (r.status === 401 || r.status === 403) unauth = true; }).catch(() => {})));
                if (unauth && !ok) { toast('Нужен вход'); openWeb(base() + '/summary-estimates?type=current', 'm'); }
                else { toast(ok ? 'Обновлено ✓' : 'Нет сети'); render(); }
            } finally { setTimeout(() => $('bs')?.classList.remove('spin'), 320); }
        };

        // --- GRADES ENGINE ---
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
                s.fo.sort((a, b) => b.raw.localeCompare(a.raw));
                s.sor.sort((a, b) => b.raw.localeCompare(a.raw));
                s.soch.sort((a, b) => b.raw.localeCompare(a.raw));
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
            const tot = c5 + c4 + c3 + c2, R = 24, C = 2 * Math.PI * R;
            if (!tot) return `<svg width="64" height="64" viewBox="0 0 64 64" style="flex-shrink:0"><circle cx="32" cy="32" r="${R}" fill="none" stroke="rgba(255,255,255,.12)" stroke-width="6" stroke-dasharray="4 4"/><text x="32" y="36" text-anchor="middle" fill="var(--mu)" font-size="11" font-weight="800">—</text></svg>`;
            const sl = [[c5, '#34D399'], [c4, '#38BDF8'], [c3, '#FBBF24'], [c2, '#FB7185']].filter(x => x[0] > 0), gap = sl.length > 1 ? 3.5 : 0;
            let off = 0;
            const arcs = sl.map(([cnt, col]) => {
                const len = (cnt / tot) * C;
                const el = `<circle cx="32" cy="32" r="${R}" fill="none" stroke="${col}" stroke-width="6" stroke-dasharray="${Math.max(1, len - gap).toFixed(2)} ${C.toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}" stroke-linecap="round" transform="rotate(-90 32 32)"/>`;
                off += len; return el;
            }).join('');
            return `<svg width="64" height="64" viewBox="0 0 64 64" style="flex-shrink:0"><circle cx="32" cy="32" r="${R}" fill="none" stroke="rgba(255,255,255,.08)" stroke-width="6"/>${arcs}<text x="32" y="36" text-anchor="middle" fill="var(--tx)" font-size="11.5" font-weight="900">${esc(avgTxt)}</text></svg>`;
        };

        const ttCompactJson = () => {
            const out = {};
            for (let d = 1; d <= 6; d++) { const a = lsOf(d); if (a.length) out[d] = a.map(x => ({ st: x.st, en: x.en, nm: x.nm, rm: x.rm || '' })); }
            return JSON.stringify(out);
        };
        function getLive() {
            const k = kzNow(), dw = k.getUTCDay(), nm = k.getUTCHours() * 60 + k.getUTCMinutes(), ls = (dw >= 1 && dw <= 6) ? lsOf(dw) : [];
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
            const k = kzNow();
            if ($('clock')) $('clock').textContent = `${String(k.getUTCHours()).padStart(2, '0')}:${String(k.getUTCMinutes()).padStart(2, '0')}`;
            const lv = getLive();
            let tx = isOffline() ? 'Оффлайн-кэш' : `${VER}`, dt = 'var(--ac)';
            if (focRun) { tx = `Фокус · ${fmtSec(focLeft)}`; dt = 'var(--or)'; }
            else if (lv.m === 'now') { const sn = lv.l.nm.length > 15 ? lv.l.nm.slice(0, 14).trim() + '…' : lv.l.nm; tx = `${sn} · ${lv.lf}м`; dt = 'var(--gr)'; }
            else if (lv.m === 'wait') { tx = `${lv.f ? 'Скоро' : 'Перемена'} · ${lv.lf}м`; }
            if (iMsg) { tx = iMsg; dt = 'var(--gr)'; }
            if ($('it') && $('it').textContent !== tx) $('it').textContent = tx;
            if ($('pdot')) { $('pdot').style.background = dt; $('pdot').style.boxShadow = `0 0 7px ${dt}`; }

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
        const mkBg = mk => mk === 5 ? 'rgba(52,211,153,.20);color:var(--gr)' : mk === 4 ? 'rgba(56,189,248,.20);color:var(--ac)' : mk === 3 ? 'rgba(251,191,36,.20);color:var(--or)' : 'rgba(251,113,133,.20);color:var(--rd)';

        // --- TWO-SHEET SUBJECT MODAL: [ ЛИСТ 1: ОЦЕНКИ ] | [ ЛИСТ 2: КАЛЬКУЛЯТОР ] ---
        function openSubj(s, startSheet = 'marks') {
            const notes = LS('bos_notes', {});
            let sheet = startSheet;
            const initSim = () => ({
                fo: s.fo.map(x => ({ ...x })),
                sr: s.sG, sM: s.sM || 15, hS: s.sM > 0,
                sc: s.cG, cM: s.cM || (s.pt === 'halfyear' ? 0 : 25), hC: s.cM > 0
            });
            let st = initSim();
            const sOpts = [...new Set([10, 12, 15, 20, 25, s.sM].filter(v => v > 0))].sort((a, b) => a - b);
            const cOpts = [...new Set([20, 25, 30, 40, s.cM].filter(v => v > 0))].sort((a, b) => a - b);

            const drawSheet = () => {
                const header = `<div class="bet" style="margin-bottom:10px">
                    <b style="font-size:17px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(s.name)}</b>
                    <button class="icb" id="sx">${I.close}</button>
                </div>
                ${s.st !== 'credit' ? `<div class="sg" style="margin-bottom:11px">
                    <button class="${sheet === 'marks' ? 'on' : ''}" id="sb-m">Оценки (даты)</button>
                    <button class="${sheet === 'calc' ? 'on' : ''}" id="sb-c">Калькулятор</button>
                </div>` : ''}`;

                if (sheet === 'marks' || s.st === 'credit') {
                    const qFilter = sQ === 'all' ? 0 : +sQ;
                    const schedSor = (s.sL || []).filter(x => !qFilter || !x.q || x.q === qFilter);
                    const schedSoch = (s.cL || []).filter(x => !qFilter || !x.q || x.q === qFilter);
                    opSh(`${header}
                        <div class="hero cd">
                            <div class="bet">
                                <div>
                                    <div style="font-size:10px;font-weight:800;color:var(--mu);text-transform:uppercase">${sQ === 'all' ? 'Годовой итог' : sQ + ' четверть'}</div>
                                    <div style="font-size:30px;font-weight:900;line-height:1.15;margin-top:2px">${s.st === 'credit' ? 'Зачёт' : (s.pct != null ? s.pct.toFixed(1) + '%' : 'Нет баллов')}</div>
                                    ${s.to5 <= 5 ? `<div style="font-size:11.5px;color:var(--gr);font-weight:750;margin-top:3px">До «5» не хватает ${s.to5}%</div>` : ''}
                                </div>
                                <div class="pill" style="width:46px;height:46px;font-size:21px;background:${s.st === 'credit' ? 'rgba(52,211,153,.16);color:var(--gr)' : (s.mk ? mkBg(s.mk) : 'rgba(255,255,255,.07);color:var(--mu)')}">${s.st === 'credit' ? 'Зч' : (s.mk || '—')}</div>
                            </div>
                            ${s.st !== 'credit' ? `<div class="g3" style="margin-top:10px">
                                <div style="background:rgba(255,255,255,.06);border:1px solid var(--bd);border-radius:11px;padding:7px 9px"><div style="font-size:10px;color:var(--mu)">ФО (25%)</div><b style="font-size:13px">${s.fP != null ? s.fP.toFixed(0) + '%' : '—'}</b></div>
                                <div style="background:rgba(255,255,255,.06);border:1px solid var(--bd);border-radius:11px;padding:7px 9px"><div style="font-size:10px;color:var(--mu)">БЖБ (25%)</div><b style="font-size:13px">${s.sP != null ? s.sP.toFixed(0) + '%' : '—'}</b></div>
                                <div style="background:rgba(255,255,255,.06);border:1px solid var(--bd);border-radius:11px;padding:7px 9px"><div style="font-size:10px;color:var(--mu)">ТЖБ (50%)</div><b style="font-size:13px">${s.cP != null ? s.cP.toFixed(0) + '%' : '—'}</b></div>
                            </div>` : ''}
                        </div>

                        <div class="sl"><span>ТЖБ (СОЧ)</span><span>${s.soch.length}${schedSoch.length ? '/' + schedSoch.length : ''}</span></div>
                        <div class="card cd" style="padding:8px 13px">
                            ${s.soch.map((x, i) => `<div class="bet li">
                                <div><b style="font-size:13px">ТЖБ ${s.soch.length > 1 ? i + 1 : ''}</b><div style="font-size:11px;color:var(--mu)">${x.d || 'Без даты'}</div></div>
                                <div class="row"><span class="tg">${Math.round(x.m / Math.max(1, x.mx) * 100)}%</span><b style="font-size:14px;color:${gCol(x.m, x.mx)}">${x.m}/${x.mx}</b></div>
                            </div>`).join('') || `<div style="font-size:12px;color:var(--mu);padding:4px 0">${schedSoch.length ? `Запланировано (${fmtD(schedSoch[0].d) || 'скоро'})` : 'Оценок за ТЖБ пока нет'}</div>`}
                        </div>

                        <div class="sl"><span>БЖБ (СОР)</span><span>${s.sor.length}${schedSor.length ? '/' + schedSor.length : ''}</span></div>
                        <div class="card cd" style="padding:8px 13px">
                            ${s.sor.map((x, i) => `<div class="bet li">
                                <div><b style="font-size:13px">БЖБ ${i + 1}</b><div style="font-size:11px;color:var(--mu)">${x.d || 'Без даты'}</div></div>
                                <div class="row"><span class="tg">${Math.round(x.m / Math.max(1, x.mx) * 100)}%</span><b style="font-size:14px;color:${gCol(x.m, x.mx)}">${x.m}/${x.mx}</b></div>
                            </div>`).join('') || `<div style="font-size:12px;color:var(--mu);padding:4px 0">${schedSor.length ? `Запланировано работ: ${schedSor.length}` : 'Оценок за БЖБ пока нет'}</div>`}
                        </div>

                        <div class="sl"><span>Формативные оценки (ФО)</span><span>${s.fo.length} шт.</span></div>
                        <div class="card cd" style="padding:8px 13px">
                            ${s.fo.map(x => `<div class="bet li">
                                <span style="font-size:12.5px;color:var(--mu);font-weight:700">${x.d || 'Без даты'}</span>
                                <span class="tg" style="color:${gCol(x.m, x.mx)};font-size:13px;font-weight:900">${x.m}/${x.mx}</span>
                            </div>`).join('') || '<div style="font-size:12px;color:var(--mu);padding:4px 0">Формативных оценок пока нет</div>'}
                        </div>

                        <div class="sl"><span>Заметка по предмету</span></div>
                        <textarea class="ip" id="snote" rows="2" placeholder="Учитель, тема БЖБ, страница..." style="resize:none;font-size:12.5px">${esc(notes[s.id] || '')}</textarea>`);

                    $('sx').onclick = clSh;
                    if ($('sb-c')) $('sb-c').onclick = () => { sheet = 'calc'; hap('tick'); drawSheet(); };
                    $('snote').oninput = e => { notes[s.id] = e.target.value; SS('bos_notes', notes); };
                    return;
                }

                // --- ЛИСТ 2: КАЛЬКУЛЯТОР (WHAT-IF SIMULATOR) ---
                opSh(`${header}
                    <div class="hero cd">
                        <div class="bet">
                            <div>
                                <div style="font-size:10px;font-weight:800;color:var(--mu);text-transform:uppercase">Прогноз в калькуляторе</div>
                                <div id="spct" style="font-size:30px;font-weight:900;line-height:1.15;margin-top:2px">0%</div>
                                <div id="sn5" style="font-size:12px;font-weight:750;margin-top:3px"></div>
                            </div>
                            <div class="row" style="gap:6px">
                                <button class="b2" id="srst" style="padding:7px 10px;font-size:11px">Сброс</button>
                                <div class="pill" id="sgr" style="width:46px;height:46px;font-size:21px">—</div>
                            </div>
                        </div>
                        <div id="spred" style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px"></div>
                    </div>
                    <div class="card cd">
                        <div class="blbl" style="margin-bottom:6px"><span>ФО оценки (нажми чтобы убрать)</span><span id="sfo-avg"></span></div>
                        <div id="sfo" style="margin-bottom:10px"></div>
                        <div class="g5" style="margin-bottom:13px">${[10, 9, 8, 7, 6].map(n => `<button class="b2" data-ad="${n}" style="padding:8px 0">+${n}</button>`).join('')}</div>
                        <div class="bet" style="font-size:12px;margin-bottom:5px">
                            <span class="row" style="gap:6px"><b>БЖБ</b><button class="tg" id="tsr" style="cursor:pointer"></button><button class="tg" id="msr" style="cursor:pointer"></button></span>
                            <b id="ssv" style="color:var(--ac)"></b>
                        </div>
                        <input type="range" id="rsr" min="0" max="${st.sM}" value="${st.hS ? st.sr : 0}" style="width:100%;margin-bottom:${st.cM ? '13px' : '2px'}">
                        ${st.cM ? `<div class="bet" style="font-size:12px;margin-bottom:5px">
                            <span class="row" style="gap:6px"><b>ТЖБ</b><button class="tg" id="tsc" style="cursor:pointer"></button><button class="tg" id="msc" style="cursor:pointer"></button></span>
                            <b id="scv" style="color:var(--ac)"></b>
                        </div>
                        <input type="range" id="rsc" min="0" max="${st.cM}" value="${st.hC ? st.sc : 0}" style="width:100%">` : ''}
                    </div>`);

                const drawChips = () => {
                    $('sfo').innerHTML = st.fo.map((x, i) => `<span data-rm="${i}" class="ch" style="cursor:pointer">${x.m}/${x.mx}${x.d ? `<small style="color:var(--mu)">${x.d}</small>` : ''} ×</span>`).join('')
                        || '<span style="font-size:11.5px;color:var(--mu)">Нет ФО — добавь ниже</span>';
                    $('sfo').querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { st.fo.splice(+b.dataset.rm, 1); hap('tick'); drawChips(); updSim(); });
                };
                const updSim = () => {
                    const fG = st.fo.reduce((a, b) => a + b.m, 0), fM = st.fo.reduce((a, b) => a + b.mx, 0);
                    const fP = fM ? fG / fM * 100 : null, sP = (st.hS && st.sM) ? st.sr / st.sM * 100 : null, cP = (st.hC && st.cM) ? st.sc / st.cM * 100 : null;
                    const tt = evalTotal(fP, sP, cP), gr = tt == null ? null : (tt >= 84.5 ? 5 : tt >= 64.5 ? 4 : tt >= 39.5 ? 3 : 2);
                    const target = (tt != null && tt < 64.5) ? 64.5 : 84.5, lbl = target === 64.5 ? '«4»' : '«5»';
                    let need = tt == null ? 'Добавь оценки' : (tt >= 84.5 ? 'Отлично — выходит «5» ✓' : 'Подкрути БЖБ/ТЖБ или добавь ФО');
                    const preds = [];
                    if (tt != null && tt < 84.5) {
                        for (let t = 1; t <= 15; t++) if ((evalTotal((fG + t * 10) / (fM + t * 10) * 100, sP, cP) ?? 0) >= target) { need = `До ${lbl} нужно: ${t} шт. «10» ФО`; break; }
                        if (st.sM) for (let x = 0; x <= st.sM; x++) if ((evalTotal(fP, x / st.sM * 100, cP) ?? 0) >= target) { preds.push(`БЖБ ≥ ${x}/${st.sM}`); break; }
                        if (st.cM) for (let x = 0; x <= st.cM; x++) if ((evalTotal(fP, sP, x / st.cM * 100) ?? 0) >= target) { preds.push(`ТЖБ ≥ ${x}/${st.cM}`); break; }
                    }
                    $('spct').textContent = tt == null ? '—' : `${tt.toFixed(1)}%`;
                    $('sn5').textContent = need; $('sn5').style.color = (tt != null && tt >= 84.5) ? 'var(--gr)' : 'var(--ac)';
                    $('spred').innerHTML = preds.map(p => `<span class="tg" style="color:var(--tx)">🎯 ${p} для ${lbl}</span>`).join('');
                    $('sgr').textContent = gr || '—';
                    $('sgr').setAttribute('style', `width:46px;height:46px;font-size:21px;background:${gr ? mkBg(gr) : 'rgba(255,255,255,.07);color:var(--mu)'}`);
                    $('sfo-avg').textContent = fP != null ? `${fP.toFixed(0)}%` : '';
                    $('ssv').textContent = st.hS ? `${st.sr}/${st.sM}` : 'выкл';
                    $('tsr').textContent = st.hS ? 'Вкл' : 'Выкл'; $('msr').textContent = 'макс ' + st.sM;
                    $('rsr').max = st.sM; $('rsr').value = st.hS ? st.sr : 0;
                    if ($('scv')) { $('scv').textContent = st.hC ? `${st.sc}/${st.cM}` : 'выкл'; $('tsc').textContent = st.hC ? 'Вкл' : 'Выкл'; $('msc').textContent = 'макс ' + st.cM; $('rsc').max = st.cM; $('rsc').value = st.hC ? st.sc : 0; }
                };
                drawChips(); updSim();
                $('sx').onclick = clSh;
                $('sb-m').onclick = () => { sheet = 'marks'; hap('tick'); drawSheet(); };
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
            };
            drawSheet();
        }

        // --- ANALYTICS, DEADLINES, WEEK VIEW, MINI-GAME ---
        function openAnalytics() {
            const qAvgs = [1, 2, 3, 4].map(n => {
                const grd = calcQuarter(n).list.filter(s => s.pct != null);
                return { q: n, avg: grd.length ? +(grd.reduce((a, b) => a + b.pct, 0) / grd.length).toFixed(1) : null };
            });
            const { list } = getGrades(sQ), grd = list.filter(s => s.pct != null), tot = grd.length || 1;
            const top3 = [...grd].sort((a, b) => b.pct - a.pct).slice(0, 3);
            const risk3 = [...grd].filter(s => s.mk < 5).sort((a, b) => a.to5 - b.to5).slice(0, 3);
            const c5 = grd.filter(s => s.mk === 5).length, c4 = grd.filter(s => s.mk === 4).length, c3 = grd.filter(s => s.mk === 3).length, c2 = grd.filter(s => s.mk === 2).length;
            const curGpa = grd.length ? grd.reduce((a, b) => a + b.mk, 0) / grd.length : 0;
            const boostGpa = grd.length && risk3.length ? ((grd.reduce((a, b) => a + b.mk, 0) + 1) / grd.length).toFixed(2) : null;
            const W = 300, H = 104, px = 28, py = 20;
            const pts = qAvgs.map((x, i) => ({ x: px + i * (W - px * 2) / 3, y: x.avg != null ? (H - py - ((Math.max(40, Math.min(100, x.avg)) - 40) / 60) * (H - py * 2)) : null, ...x }));
            const vp = pts.filter(p => p.y != null), poly = vp.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
            const area = vp.length >= 2 ? `${vp[0].x},${H - py} ${poly} ${vp[vp.length - 1].x},${H - py}` : '';

            opSh(`<div class="bet" style="margin-bottom:10px"><b style="font-size:18px">Аналитика оценок</b><button class="icb" id="anx">${I.close}</button></div>
                <div class="hero cd">
                    <div class="blbl" style="margin-bottom:6px"><span>Динамика по четвертям</span><span style="color:var(--ac)">${sQ === 'all' ? 'Год' : sQ + ' ч.'}</span></div>
                    <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:104px;overflow:visible">
                        <defs><linearGradient id="ag" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="var(--ac)" stop-opacity="0.35"/><stop offset="100%" stop-color="var(--ac)" stop-opacity="0"/></linearGradient></defs>
                        <line x1="${px}" y1="${H - py}" x2="${W - px}" y2="${H - py}" stroke="rgba(255,255,255,.1)"/>
                        ${area ? `<polygon points="${area}" fill="url(#ag)"/>` : ''}
                        ${vp.length >= 2 ? `<polyline points="${poly}" fill="none" stroke="var(--ac)" stroke-width="3" stroke-linecap="round"/>` : ''}
                        ${pts.map(p => p.y != null
                            ? `<circle cx="${p.x}" cy="${p.y}" r="4.5" fill="var(--ac)" stroke="#05070B" stroke-width="2"/><text x="${p.x}" y="${p.y - 9}" text-anchor="middle" fill="var(--tx)" font-size="11" font-weight="800">${p.avg}%</text><text x="${p.x}" y="${H - 3}" text-anchor="middle" fill="var(--mu)" font-size="10">${p.q} ч.</text>`
                            : `<circle cx="${p.x}" cy="${H - py}" r="3" fill="rgba(255,255,255,.22)"/><text x="${p.x}" y="${H - 3}" text-anchor="middle" fill="var(--mu)" font-size="10">${p.q} ч.</text>`).join('')}
                    </svg>
                    <div style="display:flex;height:7px;border-radius:99px;overflow:hidden;gap:2px;margin-top:6px;background:rgba(255,255,255,.07)">
                        ${c5 ? `<div style="width:${(c5 / tot * 100).toFixed(1)}%;background:#34D399"></div>` : ''}${c4 ? `<div style="width:${(c4 / tot * 100).toFixed(1)}%;background:#38BDF8"></div>` : ''}${c3 ? `<div style="width:${(c3 / tot * 100).toFixed(1)}%;background:#FBBF24"></div>` : ''}${c2 ? `<div style="width:${(c2 / tot * 100).toFixed(1)}%;background:#FB7185"></div>` : ''}
                    </div>
                </div>
                ${boostGpa && risk3[0] ? `<div class="card cd" style="padding:10px 13px;border-color:rgba(52,211,153,.3)"><div style="font-size:12px">Подтяни <b>${esc(risk3[0].name)}</b> (+${risk3[0].to5}%) → GPA вырастет до <b style="color:var(--gr)">${boostGpa}</b></div></div>` : ''}
                <div class="g2">
                    <div class="card cd" style="padding:11px"><div class="blbl" style="margin-bottom:6px;color:var(--gr)"><span>Топ</span></div>${top3.map(s => `<div class="bet" style="font-size:11.5px;padding:3px 0"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(s.name)}</span><b style="color:var(--gr)">${s.pct.toFixed(0)}%</b></div>`).join('') || '<span style="font-size:11px;color:var(--mu)">—</span>'}</div>
                    <div class="card cd" style="padding:11px"><div class="blbl" style="margin-bottom:6px;color:var(--or)"><span>Подтянуть</span></div>${risk3.map(s => `<div class="bet" data-ansi="${s.id}" style="font-size:11.5px;padding:3px 0;cursor:pointer"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(s.name)}</span><b style="color:var(--or)">${s.pct.toFixed(0)}%</b></div>`).join('') || '<span style="font-size:11px;color:var(--gr)">Все 5! 🏆</span>'}</div>
                </div>`);
            $('anx').onclick = clSh;
            $('sh').querySelectorAll('[data-ansi]').forEach(el => el.onclick = () => { const f = list.find(x => x.id === el.dataset.ansi); if (f) openSubj(f, 'calc'); });
        }

        function openDeadlines() {
            const evs = getEvents();
            opSh(`<div class="bet" style="margin-bottom:10px"><b style="font-size:18px">Дедлайны и экзамены</b><button class="icb" id="dlx">${I.close}</button></div>
                <div class="card cd">
                    <input class="ip" id="dlt" placeholder="Например: ТЖБ по Алгебре" style="margin-bottom:8px">
                    <div class="g2" style="margin-bottom:8px">
                        <input class="ip" id="dld" type="date" value="${new Date(Date.now() + 18e6 + 3 * 864e5).toISOString().slice(0, 10)}">
                        <select class="ip" id="dlk"><option value="БЖБ">БЖБ</option><option value="ТЖБ">ТЖБ</option><option value="Экзамен">Экзамен</option><option value="Каникулы">Каникулы</option></select>
                    </div>
                    <button class="bt" id="dladd">Добавить отсчёт</button>
                </div>
                <div class="card cd" style="padding:8px 13px">
                    ${evs.map(e => {
                        const d = dateDiffDays(e.date), col = d <= 1 ? 'var(--rd)' : d <= 5 ? 'var(--or)' : 'var(--gr)';
                        return `<div class="bet li">
                            <div style="min-width:0"><div style="font-size:13px;font-weight:800">${esc(e.title)}</div><div style="font-size:11px;color:var(--mu)">${esc(e.kind)} · ${fmtD(e.date)}</div></div>
                            <div class="row" style="gap:5px;flex-shrink:0"><span class="tg" style="color:${col}">${d < 0 ? 'Прошло' : d === 0 ? 'Сегодня' : d === 1 ? 'Завтра' : `${d} дн.`}</span><button class="icb" data-dldel="${e.id}" style="width:26px;height:26px;border-radius:8px;color:var(--mu)">${I.close}</button></div>
                        </div>`;
                    }).join('') || '<div style="font-size:12px;color:var(--mu);padding:4px 0">Событий пока нет</div>'}
                </div>`);
            $('dlx').onclick = clSh;
            $('dladd').onclick = () => {
                const title = $('dlt').value.trim(), date = $('dld').value, kind = $('dlk').value;
                if (!title || !date) { toast('Укажи название и дату'); return; }
                const arr = getEvents(); arr.push({ id: 'ev_' + Date.now(), title, date, kind }); SS('bos_events', arr); hap('ok'); openDeadlines(); render();
            };
            $('sh').querySelectorAll('[data-dldel]').forEach(b => b.onclick = () => { SS('bos_events', getEvents().filter(x => x.id !== b.dataset.dldel)); hap('tick'); openDeadlines(); render(); });
        }

        const formatScheduleText = onlyDay => {
            const days = onlyDay ? [+onlyDay] : [1, 2, 3, 4, 5, 6];
            return days.map(d => {
                const arr = lsOf(d);
                return arr.length ? `📅 ${DAYS[d]}:\n` + arr.map((l, i) => `${i + 1}. ${l.nm} (${l.st}${l.rm ? ', каб. ' + l.rm : ''})`).join('\n') : '';
            }).filter(Boolean).join('\n\n') || 'Расписание пустое';
        };
        function openWeekOverview() {
            const td = todayDow();
            opSh(`<div class="bet" style="margin-bottom:10px">
                    <b style="font-size:18px">Вся неделя</b>
                    <div class="row"><button class="b2" id="wkcp" style="padding:6px 10px;font-size:11px">Копировать</button><button class="icb" id="wkx">${I.close}</button></div>
                </div>
                <div class="g2">${[1, 2, 3, 4, 5, 6].map(d => {
                    const arr = lsOf(d);
                    return `<div class="card cd tap" data-wkd="${d}" style="margin:0;padding:10px 11px;cursor:pointer;border-color:${d === td ? 'var(--ac)' : 'var(--bd)'}">
                        <div class="bet" style="margin-bottom:5px"><b style="font-size:12.5px;color:${d === td ? 'var(--ac)' : 'var(--tx)'}">${DAYS[d]}</b><span class="tg">${arr.length}</span></div>
                        ${arr.slice(0, 7).map((l, i) => `<div style="font-size:11px;color:var(--mu);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;line-height:1.5"><b style="color:var(--tx)">${i + 1}.</b> ${esc(l.nm)}</div>`).join('') || '<div style="font-size:11px;color:var(--mu)">Выходной</div>'}
                    </div>`;
                }).join('')}</div>`);
            $('wkx').onclick = clSh;
            $('wkcp').onclick = () => { const t = formatScheduleText(null); window.BilimNative?.copyText ? window.BilimNative.copyText(t) : navigator.clipboard?.writeText?.(t); hap('ok'); toast('Скопировано ✓'); };
            $('sh').querySelectorAll('[data-wkd]').forEach(el => el.onclick = () => { sD = el.dataset.wkd; clSh(); goTab('sched'); });
        }

        function openMiniGame() {
            const st = getStats(), canReward = st.gamePlays < 3;
            let score = 0, left = 20;
            opSh(`<div class="bet" style="margin-bottom:8px">
                    <div class="row"><b style="font-size:17px">Поймай 10-ку!</b><span class="tg" style="color:var(--or)">${canReward ? `${3 - st.gamePlays}/3` : 'Фан'}</span></div>
                    <button class="icb" id="gmx">${I.close}</button>
                </div>
                <div class="bet" style="font-size:12.5px;font-weight:800"><span>Счёт: <b id="gm-sc" style="color:var(--gr)">0</b></span><span>Время: <b id="gm-tm" style="color:var(--ac)">20с</b></span></div>
                <div class="arena" id="gm-ar"><div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:var(--mu);font-size:12.5px;font-weight:700">Лови «10» и «9», избегай «2»!</div></div>
                <button class="bt" id="gm-go">Старт (20 сек)</button>`);
            $('gmx').onclick = clSh;
            $('gm-go').onclick = () => {
                stopGame(); score = 0; left = 20;
                const ar = $('gm-ar'); ar.innerHTML = ''; $('gm-sc').textContent = '0'; $('gm-tm').textContent = '20с';
                $('gm-go').disabled = true; $('gm-go').style.opacity = '.5';
                const spawn = () => {
                    if (!ar.isConnected) return stopGame();
                    const r = Math.random();
                    const kind = r < 0.48 ? { t: '10', pts: 2, bg: 'linear-gradient(135deg,#10B981,#34D399)', col: '#03120B' }
                        : r < 0.74 ? { t: '9', pts: 1, bg: 'linear-gradient(135deg,#0EA5E9,#38BDF8)', col: '#04101D' }
                        : { t: '2', pts: -3, bg: 'linear-gradient(135deg,#E11D48,#FB7185)', col: '#FFFFFF' };
                    const el = document.createElement('div');
                    el.className = 'orb-t'; el.textContent = kind.t;
                    el.style.cssText = `background:${kind.bg};color:${kind.col};left:${8 + Math.random() * 74}%;top:${8 + Math.random() * 70}%;`;
                    el.onclick = () => { score = Math.max(0, score + kind.pts); $('gm-sc').textContent = String(score); playSnd(kind.pts > 0 ? 'coin' : 'bad'); hap(kind.pts > 0 ? 'tick' : 'heavy'); el.remove(); };
                    ar.appendChild(el);
                    setTimeout(() => { if (el.isConnected) el.remove(); }, 1350);
                };
                spawn(); gameSp = setInterval(spawn, 620);
                gameIv = setInterval(() => {
                    left--; if ($('gm-tm')) $('gm-tm').textContent = `${left}с`;
                    if (left <= 0) {
                        stopGame(); ar.innerHTML = '';
                        const cst = getStats(); let rewardTxt = 'Тренировка завершена!';
                        if (cst.gamePlays < 3) {
                            const coins = Math.min(25, Math.max(5, score)); cst.gamePlays++; SS('bos_stats', cst);
                            const p = getPet(); p.c += coins; p.xp += 10; while (p.xp >= p.lv * 100) { p.xp -= p.lv * 100; p.lv++; }
                            SS('bos_pet21', p); rewardTxt = `Награда: +${coins} 🪙 и +10 XP!`; toast(`+${coins} 🪙!`);
                        }
                        ar.innerHTML = `<div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center"><div style="font-size:26px;font-weight:900;color:var(--gr)">Счёт: ${score}</div><div style="font-size:12.5px;margin-top:5px">${rewardTxt}</div></div>`;
                        $('gm-go').disabled = false; $('gm-go').style.opacity = '1'; $('gm-go').textContent = 'Ещё раз';
                        updatePetStatsUI();
                    }
                }, 1000);
            };
        }

        function openLessonForm(list, ex, idx) {
            const bells = getBells(CFG), dL = lsOf(sD);
            const dSt = ex ? ex.st : (bells[dL.length] || bells[0]), dEn = ex ? ex.en : addM(dSt, CFG.dur || 45);
            opSh(`<div class="bet" style="margin-bottom:10px"><b style="font-size:17px">${ex ? 'Изменить урок' : 'Добавить урок'} (${DAYS[+sD]})</b><button class="icb" id="ax">${I.close}</button></div>
                ${list.length ? `<select class="ip" id="asl" style="margin-bottom:8px"><option value="">— Выбрать предмет —</option>${list.map(x => `<option value="${esc(x.name)}">${esc(x.name)}</option>`).join('')}</select>` : ''}
                <input class="ip" id="anm" value="${esc(ex?.nm || '')}" placeholder="Название предмета" style="margin-bottom:8px">
                <div class="g3" style="margin-bottom:11px"><input class="ip" id="ast" value="${esc(dSt)}" placeholder="08:30"><input class="ip" id="aen" value="${esc(dEn)}" placeholder="09:15"><input class="ip" id="arm" value="${esc(ex?.rm || '')}" placeholder="Каб."></div>
                <button class="bt" id="aok">Сохранить</button>`);
            $('ax').onclick = clSh;
            if ($('asl')) $('asl').onchange = e => { if (e.target.value) $('anm').value = e.target.value; };
            $('aok').onclick = () => {
                const nm = $('anm').value.trim(), st = parseHM($('ast').value) || dSt, en = parseHM($('aen').value) || addM(st, CFG.dur || 45), rm = $('arm').value.trim();
                if (!nm) { toast('Введи предмет'); return; }
                const arr = lsOf(sD);
                const item = { st, en, num: ex?.num || (arr.length + 1), id: nm, nm, rm, man: true, uid: ex?.uid || ('m_' + Date.now()) };
                if (idx >= 0) arr[idx] = item; else arr.push(item);
                arr.sort((a, b) => t2m(a.st) - t2m(b.st)); arr.forEach((x, i) => { x.num = i + 1; });
                window.__bosS.tt[sD] = arr; SS('bos_v21', window.__bosS); hap('ok'); clSh(); render(); updLive(true);
            };
        }

        function openBellsEditor() {
            const cur = (CFG.cBells?.length ? CFG.cBells : SHIFTS.custom.t).slice(0, 8);
            opSh(`<div class="bet" style="margin-bottom:10px"><b style="font-size:17px">Свои звонки</b><button class="icb" id="bx">${I.close}</button></div>
                <div class="g2" style="margin-bottom:11px">${cur.map((t, i) => `<div><div style="font-size:11px;color:var(--mu);margin-bottom:3px">${i + 1}-й урок</div><input class="ip" data-bi="${i}" value="${esc(t)}"></div>`).join('')}</div>
                <button class="bt" id="bsv">Сохранить</button>`);
            $('bx').onclick = () => openSet();
            $('bsv').onclick = () => {
                const nw = []; $('sh').querySelectorAll('[data-bi]').forEach(el => nw.push(parseHM(el.value) || '08:30'));
                CFG.cBells = nw; CFG.shift = 'custom'; CFG.shiftAsked = true; svCfg(); applyShiftAll(); hap('ok'); clSh(); render(); updLive(true); toast('Звонки сохранены ✓');
            };
        }

        function openLogSheet(fromSet = false) {
            const logs = window.__bosLog || [];
            opSh(`<div class="bet" style="margin-bottom:10px"><b style="font-size:17px">Лог (${countLessons()} ур.)</b><button class="icb" id="lx">${I.close}</button></div>
                <div class="card cd" style="font-size:11.5px;max-height:40vh;overflow-y:auto">${logs.map(x => `<div class="li"><b>[${x.t}]</b> ${esc(x.info)}<br><span style="color:var(--mu);word-break:break-all">${esc(x.u)}</span></div>`).join('') || '<span style="color:var(--mu)">Пусто — нажми «Синхр.» на вкладке Уроки</span>'}</div>
                <div class="g3"><button class="b2" id="lclr" style="color:var(--rd)">Сбросить</button><button class="b2" id="lcp">Копир.</button><button class="bt" id="lrep" style="padding:9px">Повтор</button></div>`);
            $('lx').onclick = () => fromSet ? openSet() : clSh();
            $('lclr').onclick = () => { window.__bosS.tt = {}; window.__bosS.ttDate = {}; SS('bos_v21', window.__bosS); clSh(); render(); updLive(true); toast('Расписание сброшено'); };
            $('lcp').onclick = () => { const t = logs.map(x => `[${x.t}] ${x.info} | ${x.u}`).join('\n') || 'empty'; window.BilimNative?.copyText ? window.BilimNative.copyText(t) : navigator.clipboard?.writeText?.(t); toast('Скопировано ✓'); };
            $('lrep').onclick = async () => { const c = await window.__bosReplayPerf?.(); toast(`Запросов: ${c}`); clSh(); render(); };
        }

        function openBackup() {
            const data = JSON.stringify({ s: window.__bosS, cfg: CFG, hw: LS('bos_hw9', []), pet: getPet(), ev: getEvents(), notes: LS('bos_notes', {}), st: getStats() });
            opSh(`<div class="bet" style="margin-bottom:10px"><b style="font-size:17px">Бэкап данных</b><button class="icb" id="bkx">${I.close}</button></div>
                <button class="bt" id="bkc" style="margin-bottom:11px">Скопировать бэкап</button>
                <textarea class="ip" id="bki" rows="4" placeholder="Вставь код бэкапа..." style="margin-bottom:8px;resize:none"></textarea>
                <button class="b2" id="bkr" style="width:100%">Восстановить</button>`);
            $('bkx').onclick = () => openSet();
            $('bkc').onclick = () => { window.BilimNative?.copyText ? window.BilimNative.copyText(data) : navigator.clipboard?.writeText?.(data); hap('ok'); toast('Скопировано ✓'); };
            $('bkr').onclick = () => {
                try {
                    const obj = JSON.parse($('bki').value.trim());
                    if (!obj || typeof obj !== 'object') throw new Error('bad');
                    if (obj.s) { window.__bosS = window.__bosNormalizeStore(obj.s); SS('bos_v21', window.__bosS); }
                    if (obj.cfg) { Object.assign(CFG, obj.cfg); svCfg(); }
                    if (Array.isArray(obj.hw)) SS('bos_hw9', obj.hw);
                    if (obj.pet) SS('bos_pet21', obj.pet);
                    if (Array.isArray(obj.ev)) SS('bos_events', obj.ev);
                    if (obj.notes) SS('bos_notes', obj.notes);
                    if (obj.st) SS('bos_stats', obj.st);
                    applyStyle(); hap('ok'); clSh(); render(); updLive(true); toast('Восстановлено ✓');
                } catch { toast('Ошибка формата'); }
            };
        }

        function openSet(keepScroll = false) {
            const hasW = !!window.BilimNative?.hasWidget?.();
            const sw = (id, t, on) => `<div id="${id}" class="bet li" style="cursor:pointer"><span style="font-size:13px;font-weight:700">${t}</span><div class="sw ${on ? 'on' : ''}"></div></div>`;
            const curSh = SHIFTS[CFG.shift] || SHIFTS.s2_1400;
            opSh(`<div class="bet" style="margin-bottom:11px"><div class="row"><b style="font-size:18px">Настройки</b><span class="tg">${VER}</span></div><button class="icb" id="sx">${I.close}</button></div>
                <div class="hero cd" style="padding:12px">
                    <button class="bt" id="spin">${hasW ? 'Обновить виджет' : 'Добавить виджет на экран'}</button>
                    <div class="g3" style="margin-top:8px">${Object.entries(WSTYLES).map(([k, v]) => `<button class="b2 ${CFG.wStyle === k ? 'on' : ''}" data-ws="${k}" style="padding:7px 2px;font-size:11px">${v}</button>`).join('')}</div>
                </div>
                <div class="sl"><span>Темы и акцент</span></div>
                <div class="g2" style="margin-bottom:8px">${Object.entries(BGS).map(([k, v]) => `
                    <div class="card tap" data-bg="${k}" style="padding:10px 11px;cursor:pointer;background:linear-gradient(145deg,${v.o1},${v.base});border-color:${!bgData && CFG.bg === k ? 'var(--ac)' : v.bd}">
                        <div style="font-size:12.5px;font-weight:850;color:#F8FAFC">${v.n}</div>
                        <div style="font-size:10px;color:#9CA8C2;margin-top:2px">${v.sub}</div>
                    </div>`).join('')}
                </div>
                <div class="card cd bet" style="padding:10px 13px">${ACS.map(c => `<span data-ac="${c}" style="width:26px;height:26px;border-radius:50%;background:${c};cursor:pointer;border:2.5px solid ${CFG.ac === c ? '#fff' : 'transparent'}"></span>`).join('')}</div>
                <div class="card cd" style="padding:4px 13px">
                    <div class="bet li" id="s-shf" style="cursor:pointer"><span style="font-size:13px;font-weight:700">Смена</span><span class="tg" style="color:var(--ac)">${curSh.n}</span></div>
                    <div class="bet li"><span style="font-size:13px;font-weight:700">Урок</span><div class="row" style="gap:5px"><button class="b2 ${CFG.dur === 40 ? 'on' : ''}" id="d40" style="padding:5px 9px;font-size:11px">40м</button><button class="b2 ${CFG.dur !== 40 ? 'on' : ''}" id="d45" style="padding:5px 9px;font-size:11px">45м</button><button class="b2" id="sbel" style="padding:5px 9px;font-size:11px">Звонки</button></div></div>
                    <div class="bet li" id="s-log" style="cursor:pointer"><span style="font-size:13px;font-weight:700">Лог / Сброс расписания</span><span class="tg">${countLessons()} ур.</span></div>
                    ${sw('soled', 'Pure OLED чёрный фон', CFG.oled)}
                    ${sw('snt', 'Таймер урока в шторке', CFG.notif)}
                    ${sw('ssn', 'Звуки', CFG.snd)}
                    ${sw('shp', 'Вибрация', CFG.hap)}
                    ${sw('sw-av', 'Средний балл на виджете', CFG.wAvg)}
                </div>
                <div class="g3">
                    <label class="b2" style="cursor:pointer"><span>${bgData ? 'Сменить' : 'Фон'}</span><input type="file" id="bgf" accept="image/*" style="display:none"></label>
                    <button class="b2" id="sbkp">Бэкап</button>
                    <button class="b2" id="swb">Сайт</button>
                </div>
                ${bgData ? `<button class="b2" id="bgclr" style="width:100%;margin-top:8px;color:var(--rd)">Убрать свой фон</button>` : ''}`, keepScroll);

            $('sx').onclick = clSh; $('s-shf').onclick = () => openShiftPicker(true); $('sbel').onclick = openBellsEditor; $('s-log').onclick = () => openLogSheet(true); $('sbkp').onclick = openBackup;
            $('swb').onclick = () => openWeb(isOffline() ? base() + '/summary-estimates?type=current' : null, 'w');
            $('spin').onclick = () => { updLive(true); hap('ok'); hasW ? toast('Виджет обновлён ✓') : window.BilimNative?.addWidget?.(); };
            $('sh').querySelectorAll('[data-bg]').forEach(e => e.onclick = () => { CFG.bg = e.dataset.bg; CFG.ac = BGS[CFG.bg].ac; bgData = ''; setBg(''); svCfg(); applyStyle(); updLive(true); openSet(true); render(); });
            $('sh').querySelectorAll('[data-ws]').forEach(e => e.onclick = () => { CFG.wStyle = e.dataset.ws; svCfg(); updLive(true); openSet(true); toast('Виджет: ' + WSTYLES[CFG.wStyle]); });
            $('sh').querySelectorAll('[data-ac]').forEach(e => e.onclick = () => { CFG.ac = e.dataset.ac; svCfg(); applyStyle(); updLive(true); openSet(true); render(); });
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
            bS('soled', () => CFG.oled = !CFG.oled); bS('snt', () => CFG.notif = !CFG.notif); bS('ssn', () => CFG.snd = !CFG.snd); bS('shp', () => CFG.hap = !CFG.hap); bS('sw-av', () => CFG.wAvg = !CFG.wAvg);
        }
        $('bc').onclick = () => openSet(false);

        function drawHw() {
            const box = $('hwbox'), hw = LS('bos_hw9', []); if (!box) return;
            const indexed = hw.map((h, i) => ({ ...h, idx: i })).filter(h => hwFilter === 'all' || !h.d)
                .sort((a, b) => Number(a.d) - Number(b.d) || Number(!!b.star) - Number(!!a.star));
            box.innerHTML = indexed.map(h => `
                <div class="bet li">
                    <div data-ht="${h.idx}" class="row" style="flex:1;cursor:pointer;opacity:${h.d ? .45 : 1}">
                        <span style="width:19px;height:19px;border-radius:6px;border:1.5px solid ${h.d ? 'var(--gr)' : (h.star ? 'var(--or)' : 'var(--mu)')};background:${h.d ? 'var(--gr)' : 'transparent'};color:#05070B;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0">${h.d ? '<span style="width:12px;height:12px;display:inline-flex">' + I.check + '</span>' : ''}</span>
                        <div style="min-width:0;flex:1">
                            <div style="font-size:13px;font-weight:650;text-decoration:${h.d ? 'line-through' : 'none'};word-break:break-word">${esc(h.t)}</div>
                            ${(h.s || h.due) ? `<div style="margin-top:3px;display:flex;gap:4px;flex-wrap:wrap">${h.due ? `<span class="tg" style="color:var(--ac)">${esc(h.due)}</span>` : ''}${h.s ? `<span class="tg">${esc(h.s)}</span>` : ''}</div>` : ''}
                        </div>
                    </div>
                    <div class="row" style="gap:4px;flex-shrink:0">
                        <button data-hs="${h.idx}" class="icb" style="width:27px;height:27px;border-radius:8px;color:${h.star ? 'var(--or)' : 'var(--mu)'}">${I.star}</button>
                        <button data-hd="${h.idx}" class="icb" style="width:27px;height:27px;border-radius:8px;color:var(--mu)">${I.close}</button>
                    </div>
                </div>`).join('') || `<div style="font-size:12px;color:var(--mu);padding:5px 0">${hwFilter === 'open' ? 'Активных заданий нет ✓' : 'Пусто'}</div>`;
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
                <div class="card cd tap" data-si="${s.id}" style="cursor:pointer;padding:12px 13px">
                    <div class="bet">
                        <div style="flex:1;min-width:0">
                            <div style="font-size:14px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(s.name)}${notes[s.id] ? ' <span style="color:var(--ac)">·</span>' : ''}</div>
                            <div style="margin-top:4px;display:flex;flex-wrap:wrap;gap:4px">
                                <span class="tg" style="color:${s.pct != null ? 'var(--tx)' : 'var(--mu)'}">${s.st === 'credit' ? 'Зачёт' : (s.pct != null ? s.pct.toFixed(1) + '%' : 'Нет баллов')}</span>
                                ${s.st !== 'credit' ? `<span class="tg">ФО ${s.fo.length} · БЖБ ${s.sor.length} · ТЖБ ${s.soch.length}</span>` : ''}
                                ${s.to5 <= 5 ? `<span class="tg" style="color:var(--gr)">−${s.to5}% до 5</span>` : ''}
                            </div>
                        </div>
                        <div class="pill" style="background:${s.st === 'credit' ? 'rgba(52,211,153,.16);color:var(--gr)' : (s.mk ? mkBg(s.mk) : 'rgba(255,255,255,.07);color:var(--mu)')}">${s.st === 'credit' ? 'Зч' : (s.mk || '—')}</div>
                    </div>
                    ${s.pct != null ? `<div class="br"><i style="width:${Math.min(100, s.pct)}%;background:linear-gradient(90deg,${sCol(s.name)},var(--ac))"></i></div>` : ''}
                </div>`).join('') || '<div class="card cd" style="font-size:12.5px;color:var(--mu);text-align:center;padding:20px">Ничего не найдено</div>';
            // Always open Sheet 1 (Оценки с датами) by default!
            box.querySelectorAll('[data-si]').forEach(e => e.onclick = () => { const f = list.find(x => x.id === e.dataset.si); if (f) openSubj(f, 'marks'); });
        }

        function drawStandaloneCalc(list) {
            const box = $('g-calc'); if (!box) return;
            box.innerHTML = `
                <div class="hero cd">
                    <div class="blbl" style="margin-bottom:8px"><span>Быстрый расчёт работы (БЖБ / ТЖБ / Тест)</span></div>
                    <div class="g2" style="margin-bottom:9px">
                        <div><div style="font-size:10.5px;color:var(--mu);margin-bottom:3px">Твой балл</div><input class="ip" id="sc-g" type="number" value="13"></div>
                        <div><div style="font-size:10.5px;color:var(--mu);margin-bottom:3px">Максимум</div><input class="ip" id="sc-m" type="number" value="15"></div>
                    </div>
                    <div class="bet" id="sc-out" style="padding:10px 12px;border-radius:13px;background:rgba(255,255,255,.06);border:1px solid var(--bd)"></div>
                    <div style="font-size:10.5px;color:var(--mu);margin-top:8px">Шкала РК: <b>5</b> (85–100%) · <b>4</b> (65–84%) · <b>3</b> (40–64%) · <b>2</b> (0–39%)</div>
                </div>
                <div class="sl"><span>Калькулятор по предмету</span></div>
                <div class="card cd" style="padding:8px 13px">
                    ${list.filter(s => s.st !== 'credit').map(s => `<div class="bet li tap" data-cs="${s.id}" style="cursor:pointer">
                        <div style="min-width:0"><div style="font-size:13.5px;font-weight:750;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(s.name)}</div>
                        <div style="font-size:11px;color:var(--mu)">${s.pct != null ? s.pct.toFixed(1) + '%' : 'Нет баллов'}</div></div>
                        <span class="tg" style="color:var(--ac);flex-shrink:0">Открыть →</span>
                    </div>`).join('') || '<div style="font-size:12px;color:var(--mu);padding:4px 0">Загрузи предметы с BilimClass</div>'}
                </div>`;
            const calc = () => {
                const g = Math.max(0, parseFloat($('sc-g').value) || 0), m = Math.max(1, parseFloat($('sc-m').value) || 1);
                const p = Math.min(100, g / m * 100), mk = p >= 84.5 ? 5 : p >= 64.5 ? 4 : p >= 39.5 ? 3 : 2;
                const nt = mk < 3 ? 39.5 : mk < 4 ? 64.5 : mk < 5 ? 84.5 : null;
                const need = nt != null ? Math.max(0, Math.ceil((nt / 100) * m - g)) : 0;
                $('sc-out').innerHTML = `<div><div style="font-size:22px;font-weight:900">${p.toFixed(1)}%</div><div style="font-size:11px;color:var(--mu)">${nt ? `До «${mk + 1}» нужно ещё +${need} б.` : 'Отличный результат ✓'}</div></div><div class="pill" style="background:${mkBg(mk)}">${mk}</div>`;
            };
            $('sc-g').oninput = calc; $('sc-m').oninput = calc; calc();
            box.querySelectorAll('[data-cs]').forEach(el => el.onclick = () => { const f = list.find(x => x.id === el.dataset.cs); if (f) openSubj(f, 'calc'); });
        }

        function updatePetStatsUI() {
            const p = getPet(), nx = p.lv * 100, canDaily = p.daily !== tKey(), st = getStats();
            const evoName = SPRITES[p.lv >= 10 ? 3 : p.lv >= 6 ? 2 : p.lv >= 3 ? 1 : 0].name;
            if ($('pet-meta')) $('pet-meta').textContent = `LVL ${p.lv} · ${evoName} · ⏱ ${p.foc || 0}`;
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
            if ($('pdaily')) { $('pdaily').textContent = canDaily ? 'Бонус (+20 🪙)' : 'Взят ✓'; $('pdaily').style.opacity = canDaily ? '1' : '.48'; }
            if ($('pet-ach')) {
                const hwOpen = LS('bos_hw9', []).filter(x => !x.d).length;
                const achs = [
                    { ic: '🏆', n: 'Отличник', on: lastSt.c5 >= 4 }, { ic: '⏱', n: 'Фокус ×5', on: (p.foc || 0) >= 5 },
                    { ic: '🔥', n: 'Серия 3д', on: st.streak >= 3 }, { ic: '👑', n: 'Модник', on: p.owned.length >= 2 },
                    { ic: '✅', n: 'Без ДЗ', on: hwOpen === 0 }, { ic: '🐉', n: 'Ур. 5', on: p.lv >= 5 }
                ];
                $('pet-ach').innerHTML = achs.map(a => `<div class="ach ${a.on ? 'on' : ''}"><div style="font-size:17px">${a.ic}</div><div style="font-size:10px;font-weight:800;margin-top:2px">${a.n}</div></div>`).join('');
            }
            $('p-pet').querySelectorAll('[data-gr]').forEach(b => {
                const id = b.dataset.gr, c = +b.dataset.cost, own = id === 'auto' || p.owned.includes(id), eq = p.g === id;
                b.classList.toggle('on', eq);
                const sm = b.querySelector('small');
                if (sm) sm.textContent = eq ? (id === 'auto' ? 'Ок' : 'Надето') : own ? (id === 'auto' ? 'Снять' : 'Надеть') : c + ' 🪙';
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
                const hwOpen = LS('bos_hw9', []).filter(x => !x.d).length, st = getStats();
                const evs = getEvents().filter(e => dateDiffDays(e.date) >= 0), nextEv = evs[0] || null;

                let heroBody = '';
                if (hDay === 'tom') {
                    heroBody = lv.nls.length
                        ? `<div class="g2" style="margin-top:9px;gap:6px">${lv.nls.slice(0, 6).map((x, i) => `
                            <div style="background:rgba(255,255,255,.055);border:1px solid var(--bd);border-radius:10px;padding:6px 8px;min-width:0">
                                <div style="font-size:11.5px;font-weight:750;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${i + 1}. ${esc(x.nm)}</div>
                                <div style="font-size:10px;color:var(--mu)">${x.st}${x.rm ? ' · ' + esc(x.rm) : ''}</div>
                            </div>`).join('')}</div>`
                        : `<div style="font-size:12.5px;color:var(--mu);margin-top:9px">На ${DAYS[lv.nd]} уроков пока нет</div>`;
                } else if (lv.m === 'now') {
                    heroBody = `<div style="margin-top:9px">
                        <div class="bet">
                            <div style="min-width:0"><div style="font-size:10.5px;font-weight:800;color:var(--gr)">ИДЁТ · ОСТ. ${lv.lf} МИН</div>
                            <div style="font-size:18.5px;font-weight:900;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(lv.l.nm)}</div></div>
                            <span class="tg" style="color:var(--tx);flex-shrink:0">${lv.l.st}–${lv.l.en}</span>
                        </div>
                        <div class="br"><i style="width:${lv.pc}%;background:linear-gradient(90deg,var(--gr),var(--ac))"></i></div>
                        <div class="bet" style="margin-top:7px;font-size:11px;color:var(--mu)">
                            <span style="flex-shrink:0">${lv.l.rm ? 'Каб. ' + esc(lv.l.rm) : 'Текущий урок'}</span>
                            <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:right">${lv.nxt ? 'Далее: <b style="color:var(--tx)">' + esc(lv.nxt.nm) + '</b>' : 'Последний урок'}</span>
                        </div>
                    </div>`;
                } else if (lv.m === 'wait') {
                    heroBody = `<div style="margin-top:9px">
                        <div class="bet">
                            <div style="min-width:0"><div style="font-size:10.5px;font-weight:800;color:var(--ac)">${lv.f ? 'СКОРО 1-Й УРОК' : 'ПЕРЕМЕНА'} · ${lv.lf} МИН</div>
                            <div style="font-size:18px;font-weight:900;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(lv.l.nm)}</div></div>
                            <span class="tg" style="color:var(--ac);flex-shrink:0">${lv.l.st}</span>
                        </div>
                        <div style="font-size:11px;color:var(--mu);margin-top:5px">${lv.l.rm ? 'Каб. ' + esc(lv.l.rm) : 'Подготовься к уроку'}</div>
                    </div>`;
                } else {
                    heroBody = lv.tls.length
                        ? `<div style="margin-top:9px"><div style="font-size:15px;font-weight:900;color:var(--gr)">Уроки на сегодня завершены ✓</div><div style="font-size:11px;color:var(--mu);margin-top:2px">Пройдено уроков: ${lv.tls.length}</div></div>`
                        : `<div class="bet" style="margin-top:9px"><div style="min-width:0"><div style="font-size:14px;font-weight:850">Расписание не загружено</div><div style="font-size:11px;color:var(--mu)">Нажми чтобы открыть дневник</div></div><span class="tg" style="color:var(--ac);flex-shrink:0">Открыть →</span></div>`;
                }

                $('p-home').innerHTML = `
                    ${isOffline() ? `<div class="card cd" style="border-color:var(--or);font-size:12px;font-weight:750;color:var(--or);padding:9px 13px">Оффлайн-режим • Кэш</div>` : ''}
                    ${noM && !isOffline() ? `<div class="hero cd bet" style="padding:11px 13px"><div style="min-width:0"><div style="font-size:13px;font-weight:850">Загрузи оценки</div><div style="font-size:11px;color:var(--mu)">Открой BilimClass</div></div><button class="bt" id="hgm" style="width:auto;padding:8px 13px;font-size:12px;flex-shrink:0">Открыть</button></div>` : ''}

                    <div class="hero cd tap" id="hsc" style="cursor:pointer">
                        <div class="bet">
                            <span class="blbl"><span>РАСПИСАНИЕ · ${hDay === 'today' ? DAYS[lv.dw] : DAYS[lv.nd]}</span></span>
                            <div class="sg" id="h-sw" style="width:124px;padding:2px"><button class="${hDay === 'today' ? 'on' : ''}" id="htod" style="padding:4px 0;font-size:10.5px">Сегодня</button><button class="${hDay === 'tom' ? 'on' : ''}" id="htom" style="padding:4px 0;font-size:10.5px">Далее</button></div>
                        </div>
                        ${heroBody}
                    </div>

                    <div class="bgrid">
                        <div class="card btile tap" id="hb-gpa" style="cursor:pointer">
                            <div class="blbl"><span>GPA</span><b style="color:var(--tx);font-size:11.5px">${gpa}</b></div>
                            <div class="bet" style="margin-top:6px">
                                ${donutSvg(c5, c4, c3, c2, grd.length ? Math.round(avgNum) + '%' : '—')}
                                <div style="font-size:11px;font-weight:750;line-height:1.6">
                                    <div><i class="dot" style="background:#34D399"></i>5: <b>${c5}</b></div>
                                    <div><i class="dot" style="background:#38BDF8"></i>4: <b>${c4}</b></div>
                                    <div><i class="dot" style="background:#FBBF24"></i>3: <b>${c3}</b></div>
                                </div>
                            </div>
                        </div>
                        <div class="bstack">
                            <div class="card btile tap" id="hb-foc" style="cursor:pointer;padding:10px 12px">
                                <div class="blbl"><span>ФОКУС</span>${I.timer}</div>
                                <div style="margin-top:3px"><div id="hb-foc-t" style="font-size:18px;font-weight:900;color:${focRun ? 'var(--or)' : 'var(--tx)'}">${focRun ? fmtSec(focLeft) : fmtSec(focTotal)}</div>
                                <div id="hb-foc-s" style="font-size:10px;color:var(--mu)">${focRun ? 'Идёт сессия' : (st.streak ? `🔥 ${st.streak}д · ${st.minsToday}м` : '+15 🪙 · +25 XP')}</div></div>
                            </div>
                            <div class="card btile tap" id="hb-hw" style="cursor:pointer;padding:10px 12px">
                                <div class="blbl"><span>ДОМАШКА</span></div>
                                <div style="font-size:13.5px;font-weight:850;margin-top:4px;color:${hwOpen ? 'var(--or)' : 'var(--gr)'}">${hwOpen ? hwOpen + ' активных' : 'Всё сделано ✓'}</div>
                            </div>
                        </div>
                    </div>

                    <div class="g3" style="margin-bottom:9px">
                        <div class="card qa tap" id="qa-an"><div class="qa-ic">${I.trend}</div><span>Аналитика</span></div>
                        <div class="card qa tap" id="qa-dl"><div class="qa-ic">${I.flag}</div><span>Дедлайны</span>${evs.length ? `<span class="qa-bdg">${evs.length}</span>` : ''}</div>
                        <div class="card qa tap" id="qa-wk"><div class="qa-ic">${I.week}</div><span>Неделя</span></div>
                    </div>

                    ${nextEv ? (() => {
                        const d = dateDiffDays(nextEv.date), col = d <= 1 ? 'var(--rd)' : d <= 5 ? 'var(--or)' : 'var(--ac)';
                        return `<div class="card cd tap bet" id="hb-ev" style="padding:10px 13px;cursor:pointer;border-left:3px solid ${col}">
                            <div style="min-width:0"><div style="font-size:10px;font-weight:800;color:${col}">${esc(nextEv.kind)}</div>
                            <div style="font-size:13px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(nextEv.title)}</div></div>
                            <span class="tg" style="color:${col};flex-shrink:0">${d === 0 ? 'Сегодня' : d === 1 ? 'Завтра' : `${d} дн.`}</span>
                        </div>`;
                    })() : ''}

                    <div class="sl"><span>Последние оценки</span></div>
                    <div class="card cd" style="padding:7px 13px">
                        ${qM.slice(0, 6).map(r => `
                            <div class="bet li tap" data-rmk="${r.sid}" style="cursor:pointer">
                                <div style="min-width:0"><div style="font-size:13px;font-weight:750;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(r.sn)}</div>
                                <div style="font-size:11px;color:var(--mu)">${r.t === 'fo' ? 'ФО' : r.t === 'sor' ? 'БЖБ' : 'ТЖБ'}${r.d ? ' · ' + r.d : ''}</div></div>
                                <span class="tg" style="color:${gCol(r.m, r.mx)};font-size:12.5px;font-weight:900;flex-shrink:0">${r.m}/${r.mx}</span>
                            </div>`).join('') || '<div style="font-size:12px;color:var(--mu);padding:5px 0">Оценок за этот период нет</div>'}
                    </div>`;

                if ($('hgm')) $('hgm').onclick = () => openWeb(base() + '/summary-estimates?type=current', 'm');
                $('hb-gpa').onclick = () => goTab('grades');
                $('hb-foc').onclick = openFocus;
                $('hb-hw').onclick = () => goTab('sched', 'hw-card');
                if ($('hb-ev')) $('hb-ev').onclick = openDeadlines;
                $('qa-an').onclick = () => { hap('tick'); openAnalytics(); };
                $('qa-dl').onclick = () => { hap('tick'); openDeadlines(); };
                $('qa-wk').onclick = () => { hap('tick'); openWeekOverview(); };
                $('htod').onclick = e => { e.stopPropagation(); hDay = 'today'; hap('tick'); render(); };
                $('htom').onclick = e => { e.stopPropagation(); hDay = 'tom'; hap('tick'); render(); };
                $('hsc').onclick = e => { if (e.target.closest('#h-sw')) return; if (!lv.tls.length && !lv.nls.length) openWeb(base() + '/diary', 'l'); else goTab('sched'); };
                $('p-home').querySelectorAll('[data-rmk]').forEach(e => e.onclick = () => { const f = list.find(x => x.id === e.dataset.rmk); if (f) openSubj(f, 'marks'); });
            }

            if (tab === 'sched') {
                const dL = lsOf(sD), lv = getLive(), curSh = SHIFTS[CFG.shift] || SHIFTS.s2_1400;
                const hwDoneCnt = LS('bos_hw9', []).filter(x => x.d).length;
                // 360px-SAFE 2-row schedule header (Zero button overflow!)
                $('p-sched').innerHTML = `
                    <div class="hero cd" style="padding:10px 12px">
                        <div class="bet" style="margin-bottom:8px">
                            <button class="b2" id="ssh" style="flex:1;justify-content:space-between;padding:7px 10px;border-color:var(--ac);color:var(--ac);font-size:11.5px"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${curSh.n}</span>${I.chev}</button>
                            <button class="icb" id="sad" title="Добавить урок" style="width:33px;height:33px">${I.plus}</button>
                            <button class="b2" id="sre" style="padding:7px 11px;font-size:11.5px;flex-shrink:0">Синхр.</button>
                        </div>
                        <div class="g3" style="gap:6px">
                            <button class="b2" id="swk" style="padding:6px 4px;font-size:11px">Вся неделя</button>
                            <button class="b2" id="scp" style="padding:6px 4px;font-size:11px">Копировать</button>
                            <button class="b2" id="slog" style="padding:6px 4px;font-size:11px;color:var(--mu)">Лог / Сброс</button>
                        </div>
                    </div>
                    <div class="sg" style="margin-bottom:9px">
                        ${[1, 2, 3, 4, 5, 6].map(d => `<button class="${sD == d ? 'on' : ''}" data-d="${d}">${DAYS[d]}${lsOf(d).length ? '<i class="day-dot"></i>' : ''}</button>`).join('')}
                    </div>
                    ${dL.length ? `<div class="card cd" style="padding:7px 13px">${dL.map((l, i) => {
                        const isNow = (lv.m === 'now' && String(lv.dw) === sD && lv.l.st === l.st);
                        return `<div class="row li tap" data-li="${i}" style="cursor:pointer;gap:10px">
                            <div style="width:3.5px;height:32px;border-radius:99px;background:${isNow ? 'var(--gr)' : sCol(l.nm)};flex-shrink:0"></div>
                            <div style="width:40px;text-align:center;flex-shrink:0"><div style="font-size:12px;font-weight:850;color:${isNow ? 'var(--gr)' : 'var(--tx)'}">${l.st}</div><div style="font-size:10px;color:var(--mu)">${l.en}</div></div>
                            <div style="flex:1;min-width:0">
                                <div style="font-size:13.5px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${i + 1}. ${esc(l.nm)}</div>
                                <div style="font-size:11px;color:var(--mu)">${l.rm ? 'Каб. ' + esc(l.rm) : CFG.dur + ' мин'}${isNow ? ' · <b style="color:var(--gr)">Идёт</b>' : ''}</div>
                            </div>
                        </div>`;
                    }).join('')}</div>` : `<div class="card cd" style="text-align:center;padding:20px 14px"><div style="font-size:14px;font-weight:850;margin-bottom:4px">На ${DAYS[+sD]} уроков нет</div><div style="font-size:11.5px;color:var(--mu);margin-bottom:11px">Нажми «Синхр.» и открой Дневник на сайте</div><button class="bt" id="sca">Открыть дневник</button></div>`}
                    <div class="sl" id="hw-card">
                        <span>Домашка</span>
                        <div class="row" style="gap:5px"><button class="tg" id="hwf" style="cursor:pointer;color:var(--ac)">${hwFilter === 'open' ? 'Активные' : 'Все'}</button>${hwDoneCnt ? `<button class="tg" id="hwclr" style="cursor:pointer;color:var(--rd)">Очистить (${hwDoneCnt})</button>` : ''}</div>
                    </div>
                    <div class="card cd">
                        <div class="row" style="gap:6px;margin-bottom:8px">
                            <input class="ip" id="hwi" placeholder="Что задали?" value="${esc(hwDraft)}">
                            <button class="bt" id="hwa" style="width:44px;padding:10px 0;flex-shrink:0">+</button>
                        </div>
                        <div class="g2" style="margin-bottom:9px">
                            ${list.length ? `<select class="ip" id="hws" style="padding:7px 9px;font-size:12px"><option value="">Предмет</option>${list.map(x => `<option value="${esc(x.name)}" ${hwSubDraft === x.name ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>` : '<div></div>'}
                            <select class="ip" id="hwd" style="padding:7px 9px;font-size:12px">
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
                $('slog').onclick = () => openLogSheet(false);
                $('scp').onclick = () => { const t = formatScheduleText(sD); window.BilimNative?.copyText ? window.BilimNative.copyText(t) : navigator.clipboard?.writeText?.(t); hap('ok'); toast(`Скопировано (${DAYS[+sD]}) ✓`); };
                $('sad').onclick = () => openLessonForm(list, null, -1);
                $('sre').onclick = () => openWeb(base() + '/diary', 'l');
                if ($('sca')) $('sca').onclick = () => openWeb(base() + '/diary', 'l');
                $('hwf').onclick = () => { hwFilter = hwFilter === 'open' ? 'all' : 'open'; hap('tick'); render(); };
                if ($('hwclr')) $('hwclr').onclick = () => { SS('bos_hw9', LS('bos_hw9', []).filter(x => !x.d)); hap('ok'); render(); updLive(false); toast('Очищено'); };
                $('p-sched').querySelectorAll('[data-d]').forEach(b => b.onclick = () => { sD = b.dataset.d; hap('tick'); render(); });
                $('p-sched').querySelectorAll('[data-li]').forEach(e => e.onclick = () => {
                    const i = +e.dataset.li, l = dL[i];
                    opSh(`<div class="bet" style="margin-bottom:11px"><div style="min-width:0"><div style="font-size:17px;font-weight:900">${esc(l.nm)}</div><div style="font-size:12px;color:var(--mu)">${DAYS[+sD]} · ${l.st}–${l.en}${l.rm ? ' · Каб. ' + esc(l.rm) : ''}</div></div><button class="icb" id="lx">${I.close}</button></div>
                        <div class="g2"><button class="bt" id="led">Изменить</button><button class="b2" id="ldl" style="color:var(--rd)">Удалить</button></div>`);
                    $('lx').onclick = clSh;
                    $('led').onclick = () => openLessonForm(list, l, i);
                    $('ldl').onclick = () => { const arr = lsOf(sD); arr.splice(i, 1); window.__bosS.tt[sD] = arr; SS('bos_v21', window.__bosS); hap('tick'); clSh(); render(); updLive(true); };
                });
                const addHw = () => {
                    const inp = $('hwi'), v = inp.value.trim(); if (!v) return;
                    const hw = LS('bos_hw9', []); hw.unshift({ t: v, s: $('hws')?.value || '', due: $('hwd')?.value || '', d: false, star: false });
                    SS('bos_hw9', hw); inp.value = ''; hap('ok'); drawHw(); updLive(false); inp.focus();
                };
                $('hwa').onclick = addHw; $('hwi').onkeydown = e => { if (e.key === 'Enter') addHw(); };
            }

            if (tab === 'grades') {
                if (!$('g-mode')) {
                    $('p-grades').innerHTML = `
                        <div class="sg" id="g-mode" style="margin-bottom:9px">
                            <button class="${gMode === 'list' ? 'on' : ''}" data-gm="list">Оценки</button>
                            <button class="${gMode === 'calc' ? 'on' : ''}" data-gm="calc">Калькулятор</button>
                        </div>
                        <div id="g-pane-list">
                            <div class="hero cd tap bet" id="g-sum" style="padding:11px 13px;cursor:pointer"></div>
                            <div class="sw-wrap">
                                <span class="sw-ic">${I.search}</span>
                                <input class="ip" id="gq" value="${esc(gQ)}" placeholder="Поиск предмета...">
                                <button class="sw-cl" id="gq-cl">${I.close}</button>
                            </div>
                            <div class="chips" id="g-flt">
                                <button class="chip ${gF === 'all' ? 'on' : ''}" data-f="all">Все</button>
                                <button class="chip ${gF === 'n5' ? 'on' : ''}" data-f="n5">Почти 5</button>
                                <button class="chip ${gF === 'low' ? 'on' : ''}" data-f="low">Ниже 5</button>
                                <button class="chip ${gF === 'top' ? 'on' : ''}" data-f="top">Пятёрки</button>
                            </div>
                            <div id="g-list"></div>
                        </div>
                        <div id="g-calc" style="display:none"></div>`;
                    $('g-sum').onclick = () => { hap('tick'); openAnalytics(); };
                    $('g-mode').querySelectorAll('[data-gm]').forEach(b => b.onclick = () => {
                        gMode = b.dataset.gm; hap('tick');
                        $('g-mode').querySelectorAll('[data-gm]').forEach(x => x.classList.toggle('on', x.dataset.gm === gMode));
                        $('g-pane-list').style.display = gMode === 'list' ? 'block' : 'none';
                        $('g-calc').style.display = gMode === 'calc' ? 'block' : 'none';
                        if (gMode === 'calc') drawStandaloneCalc(getGrades(sQ).list);
                    });
                    $('gq').oninput = e => { gQ = e.target.value; $('gq-cl').style.display = gQ ? 'inline-flex' : 'none'; drawGradesList(getGrades(sQ).list); };
                    $('gq-cl').onclick = () => { gQ = ''; $('gq').value = ''; $('gq-cl').style.display = 'none'; drawGradesList(getGrades(sQ).list); };
                    $('g-flt').querySelectorAll('[data-f]').forEach(b => b.onclick = () => {
                        gF = b.dataset.f; hap('tick');
                        $('g-flt').querySelectorAll('[data-f]').forEach(x => x.classList.toggle('on', x.dataset.f === gF));
                        drawGradesList(getGrades(sQ).list);
                    });
                }
                $('g-pane-list').style.display = gMode === 'list' ? 'block' : 'none';
                $('g-calc').style.display = gMode === 'calc' ? 'block' : 'none';
                if ($('g-sum')) {
                    $('g-sum').innerHTML = `<div><div style="font-size:10px;font-weight:800;color:var(--mu)">СРЕДНИЙ · ГРАФИК →</div><div style="font-size:19px;font-weight:900">${avg} <span style="font-size:12px;color:var(--mu)">· GPA ${gpa}</span></div></div>
                        <div class="row" style="gap:4px"><span class="tg" style="color:var(--gr)">5:${c5}</span><span class="tg" style="color:var(--ac)">4:${c4}</span><span class="tg" style="color:var(--or)">3:${c3}</span></div>`;
                }
                $('gq-cl').style.display = gQ ? 'inline-flex' : 'none';
                if (gMode === 'list') drawGradesList(list); else drawStandaloneCalc(list);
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
                        <div class="hero cd" style="text-align:center">
                            <div class="bet" style="font-size:11.5px;font-weight:800;margin-bottom:5px"><span id="pet-meta">LVL ${p.lv} · ${evoName}</span><span id="pet-coins" class="tg" style="color:var(--or)">🪙 ${p.c}</span></div>
                            <div class="pet-say" id="pet-say">${esc(pickPetSay())}</div>
                            <div class="pet-stage tap" id="pet-tap"><canvas id="pet-cv" width="128" height="128"></canvas></div>
                            <div id="pnm" style="font-size:18px;font-weight:900;margin-bottom:9px;cursor:pointer"><span id="pnm-t">${esc(p.n)}</span> <span style="font-size:12px;color:var(--mu)">✎</span></div>
                            <div class="g2" style="text-align:left">
                                <div style="background:rgba(255,255,255,.05);border:1px solid var(--bd);border-radius:11px;padding:7px 9px"><div class="bet" style="font-size:10px;color:var(--mu)"><span>Сытость</span><b id="pet-h-txt" style="color:var(--gr)">${p.h}%</b></div><div class="br"><i id="pet-h-bar" style="width:${p.h}%;background:linear-gradient(90deg,var(--gr),var(--ac))"></i></div></div>
                                <div style="background:rgba(255,255,255,.05);border:1px solid var(--bd);border-radius:11px;padding:7px 9px"><div class="bet" style="font-size:10px;color:var(--mu)"><span>XP</span><b id="pet-x-txt" style="color:var(--ac)">${p.xp}/${nx}</b></div><div class="br"><i id="pet-x-bar" style="width:${Math.min(100, Math.round(p.xp / nx * 100))}%"></i></div></div>
                            </div>
                        </div>
                        <div class="g2" style="margin-bottom:10px">
                            <button class="bt" id="pdaily" style="font-size:12.5px;${canDaily ? '' : 'opacity:.48'}">${canDaily ? 'Бонус (+20 🪙)' : 'Взят ✓'}</button>
                            <button class="b2" id="pgame" style="border-color:var(--ac);color:var(--ac)">${I.game}<span>Поймай 10</span></button>
                        </div>
                        <div class="sl"><span>Покормить</span></div>
                        <div class="g3" style="margin-bottom:10px">
                            <button class="b2" id="fk" style="flex-direction:column;gap:2px;padding:9px 4px"><span>Крекер</span><small id="fk-c" style="color:var(--ac)">×${p.tr.k}</small></button>
                            <button class="b2" id="fb" style="flex-direction:column;gap:2px;padding:9px 4px"><span>Кость</span><small id="fb-c" style="color:var(--ac)">×${p.tr.b}</small></button>
                            <button class="b2" id="fs" style="flex-direction:column;gap:2px;padding:9px 4px"><span>Стейк</span><small id="fs-c" style="color:var(--ac)">×${p.tr.s}</small></button>
                        </div>
                        <div class="sl"><span>Гардероб</span></div>
                        <div class="g4" style="margin-bottom:10px">${shop.map(it => {
                            const own = it.id === 'auto' || p.owned.includes(it.id), eq = p.g === it.id;
                            return `<button class="b2 ${eq ? 'on' : ''}" data-gr="${it.id}" data-cost="${it.c}" style="flex-direction:column;gap:2px;padding:8px 2px;font-size:10.5px"><span>${it.n}</span><small style="color:var(--mu);font-size:9.5px">${eq ? (it.id === 'auto' ? 'Ок' : 'Надето') : own ? (it.id === 'auto' ? 'Снять' : 'Надеть') : it.c + ' 🪙'}</small></button>`;
                        }).join('')}</div>
                        <div class="sl"><span>Достижения</span></div>
                        <div class="g3" id="pet-ach"></div>`;
                    const feed = (k, hA, xA) => {
                        const cp = getPet(); if (!cp.tr[k]) { toast('Получай 10-ки и БЖБ!'); return; }
                        cp.tr[k]--; cp.h = Math.min(100, cp.h + hA); cp.xp += xA; cp.lastT = Date.now(); petJump = 10; petLine = 'Вкусно! 😋';
                        for (let i = 0; i < 4; i++) petHearts.push({ x: 34 + Math.random() * 58, y: 46 + Math.random() * 20, a: 1 });
                        while (cp.xp >= cp.lv * 100) { cp.xp -= cp.lv * 100; cp.lv++; toast(`Уровень ${cp.lv}! 🎉`); }
                        playSnd('coin'); hap('ok'); SS('bos_pet21', cp); updatePetStatsUI();
                    };
                    $('pet-tap').onclick = () => { petJump = 10; petLine = pickPetSay(); hap('tick'); playSnd('click'); for (let i = 0; i < 3; i++) petHearts.push({ x: 34 + Math.random() * 56, y: 44 + Math.random() * 22, a: 1 }); updatePetStatsUI(); };
                    $('pgame').onclick = openMiniGame;
                    $('pnm').onclick = () => {
                        const cp = getPet();
                        opSh(`<div class="bet" style="margin-bottom:10px"><b style="font-size:17px">Имя питомца</b><button class="icb" id="pnx">${I.close}</button></div><input class="ip" id="pni" value="${esc(cp.n)}" style="margin-bottom:10px"><button class="bt" id="pns">Сохранить</button>`);
                        $('pnx').onclick = clSh; $('pns').onclick = () => { const v = $('pni').value.trim(); if (v) { cp.n = v; SS('bos_pet21', cp); clSh(); updatePetStatsUI(); } };
                    };
                    $('fk').onclick = () => feed('k', 15, 20); $('fb').onclick = () => feed('b', 30, 45); $('fs').onclick = () => feed('s', 50, 85);
                    $('pdaily').onclick = () => { const cp = getPet(); if (cp.daily === tKey()) return; cp.daily = tKey(); cp.c += 20; cp.tr.k++; petJump = 10; petLine = 'Бонус получен! 🎉'; playSnd('coin'); hap('ok'); SS('bos_pet21', cp); toast('+20 🪙'); updatePetStatsUI(); };
                    $('p-pet').querySelectorAll('[data-gr]').forEach(b => b.onclick = () => {
                        const cp = getPet(), g = b.dataset.gr, c = +b.dataset.cost;
                        if (g === 'auto' || cp.g === g) { cp.g = 'auto'; SS('bos_pet21', cp); hap('tick'); updatePetStatsUI(); return; }
                        if (!cp.owned.includes(g)) { if (cp.c < c) { toast('Мало монет'); return; } cp.c -= c; cp.owned.push(g); playSnd('coin'); }
                        cp.g = g; petLine = 'Стильно! 😎'; SS('bos_pet21', cp); hap('ok'); toast('Надето ✓'); updatePetStatsUI();
                    });
                }
                updatePetStatsUI();
                if (!petRaf) startPetCanvas();
            }

            $('mn').scrollTop = scTop;
            updLive(false);
        }

        window.__bosData = (gm, gl, gc) => {
            updFab();
            if (gc > 0) { playSnd('coin'); toast(`+${gc} 🪙 за оценки!`); }
            if (gm || gl) render();
        };
        render();
        if (!app.classList.contains('min') && !CFG.shift && !CFG.shiftAsked) openShiftPicker(false);
        window.__bosIvs.push(setInterval(() => updLive(false), 15000));
    }

    if (document.documentElement) mount();
    else window.addEventListener('DOMContentLoaded', mount, { once: true });
})();
