(function () {
    'use strict';
    const VER = '2.0.4 // Cullinan';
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
    const toDow = s => {
        const kd = kzDate(s);
        if (!kd) return -1;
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
    const curQNow = () => qOf(new Date().toISOString()) || 2;
    const workKind = sc => {
        if (sc?.isSoch) return 'soch';
        if (sc?.isSor) return 'sor';
        const t = String(sc?.type || sc?.workType || sc?.markType || '').toLowerCase();
        return (t.includes('soch') || t.includes('тжб') || t.includes('соч')) ? 'soch'
            : (t.includes('sor') || t.includes('бжб') || t.includes('сор')) ? 'sor' : '';
    };
    const isLessonObj = n => n && typeof n === 'object' && (
        'lessonNumber' in n || 'lesson_number' in n || 'timeStart' in n || 'startTime' in n ||
        'start_time' in n || 'beginTime' in n || 'cabinet' in n || 'room' in n || 'classroom' in n ||
        'subjectId' in n || 'subject' in n || 'teacher' in n || 'teacherName' in n || 'homework' in n
    );
    const pickName = (n, inLessonList = false) => {
        if (!n || typeof n !== 'object') return '';
        const s = n.subject;
        const direct = n.subjectName || n.subject_name || n.subjectNameRu || n.subjectNameKz
            || (typeof s === 'string' ? s : (s?.name || s?.nameRu || s?.nameKz || s?.title))
            || n.disciplineName || '';
        if (direct) return String(direct).trim();
        if (inLessonList || isLessonObj(n)) {
            const fb = n.name || n.nameRu || n.nameKz || n.title || n.lessonName || '';
            if (fb && typeof fb === 'string' && fb.length > 1 && fb.length < 70 && !/^\d+$/.test(fb.trim())) {
                return fb.trim();
            }
        }
        return '';
    };
    const getBells = cfg => (cfg.shift === 'custom' && Array.isArray(cfg.cBells) && cfg.cBells.length)
        ? cfg.cBells : (SHIFTS[cfg.shift] || SHIFTS.s2_1400).t;

    const getPet = () => {
        const p = Object.assign({ n: 'Пиксель', xp: 0, lv: 1, h: 85, c: 30, g: 'auto', owned: [], daily: '', lastT: Date.now(), tr: { k: 1, b: 0, s: 0 }, seen: [], foc: 0 }, LS('bos_pet21', LS('bos_pet20', LS('bos_pet19', LS('bos_pet9', {})))));
        if (!Array.isArray(p.owned)) p.owned = [];
        if (!Array.isArray(p.seen)) p.seen = [];
        if (!p.tr) p.tr = { k: 1, b: 0, s: 0 };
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

    // --- NETWORK, PERFORMANCE REPLAY & DOM SCHEDULE INTERCEPTOR ---
    if (!window.__bosH24) {
        window.__bosH24 = true;
        window.__bosAuth = null;
        window.__bosLog = [];
        window.__bosS = Object.assign({ sub: {}, mk: {}, meta: {}, tt: {}, urls: [] }, LS('bos_v21', LS('bos_v20', LS('bos_v19', LS('bos_v18', LS('bos_v17', {}))))));
        ['sub', 'mk', 'meta', 'tt'].forEach(k => { if (!window.__bosS[k]) window.__bosS[k] = {}; });

        const pushLog = (u, info) => {
            window.__bosLog.unshift({ t: new Date().toTimeString().slice(0, 8), u: String(u).replace(/^https?:\/\/[^/]+/, ''), info });
            if (window.__bosLog.length > 25) window.__bosLog.pop();
        };

        let svT = null, rtT = null, gM = false, gL = 0, gC = 0;
        const flush = (m, lCnt, coins) => {
            if (m) gM = true; gL += lCnt; gC += coins;
            clearTimeout(svT);
            svT = setTimeout(() => {
                SS('bos_v21', window.__bosS);
                const gm = gM, gl = gL, gc = gC; gM = false; gL = 0; gC = 0;
                window.__bosData?.(gm, gl > 0, gc);
                const wm = sessionStorage.getItem('bos_web');
                if ((wm === 'm' && gm) || (wm === 'l' && gl >= 4)) {
                    clearTimeout(rtT);
                    rtT = setTimeout(() => { sessionStorage.removeItem('bos_web'); window.__bosRet?.(wm); }, 1800);
                }
            }, 180);
        };

        function ingest(u, res) {
            if (!res || typeof res !== 'object') return;
            const S = window.__bosS, cfg = LS('bos_cfg21', LS('bos_cfg20', { shift: '', dur: 45 }));
            const bells = getBells(cfg), dur = cfg.dur || 45;
            let ch = false, m = false, lCnt = 0, coins = 0;

            if ((u.includes('/diary') || u.includes('/schedule') || u.includes('/timetable') || u.includes('/lesson')) && u.startsWith('http') && !S.urls.includes(u)) {
                S.urls.push(u); if (S.urls.length > 25) S.urls.shift();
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
                    const id = String(it.subjectId || it.id || ''), nm = pickName(it, true) || '';
                    if (id && nm) { S.sub[id] = Object.assign({ id, pt: 'quarter', st: 'mark', sL: [], cL: [] }, S.sub[id] || {}, { name: nm }); ch = true; }
                });
            }
            if (u.includes('/diary/quarter') && data && !Array.isArray(data)) {
                Object.entries(data).forEach(([k, r]) => {
                    if (!r || typeof r !== 'object') return;
                    const mt = S.meta[k] || {}, dt = r.date || r.lessonDate || r.formattedScore?.date || r.sor?.date || r.soch?.date || mt.d || '';
                    r.__q = qOf(dt, u) || mt.q || urlQ || S.mk[k]?.__q || 0;
                    r.__dt = dt || S.mk[k]?.__dt || '';
                    if (!S.mk[k]) coins += rewardPet(k, r);
                    S.mk[k] = r; ch = m = true;
                });
            }
            if (!u.includes('/diary/quarter') && !u.includes('/subjects') && !u.includes('/summary') && !u.includes('cdn-cgi') && !u.includes('/auth') && !u.includes('/login') && !u.includes('/news')) {
                const batch = {}, seq = {};
                const urlDateMatch = String(u).match(/[?&](?:date|startDate|from|weekStart)=([^&]+)/i);
                const urlDw = urlDateMatch ? toDow(decodeURIComponent(urlDateMatch[1])) : -1;

                const walk = (n, pD, pW, inList) => {
                    if (!n || typeof n !== 'object') return;
                    if (Array.isArray(n)) return n.forEach(el => walk(el, pD, pW, inList));
                    const oD = n.date || n.lessonDate || n.lesson_date || n.dayDate || n.scheduleDate || n.day || '';
                    const cD = isDateKey(oD) ? oD : pD;
                    let dw = cD ? toDow(cD) : -1;
                    if (dw < 0) {
                        const rw = Number(n.dayOfWeek ?? n.weekDay ?? n.day_of_week ?? n.dayNumber ?? n.weekday);
                        if (rw >= 1 && rw <= 6) dw = rw;
                    }
                    if (dw < 1 || dw > 6) dw = pW;

                    const nm = pickName(n, inList);
                    if (nm && dw >= 1 && dw <= 6) {
                        seq[dw] = (seq[dw] || 0) + 1;
                        const num = Number(n.lessonNumber || n.lesson_number || n.number || n.order || n.position || n.index) || seq[dw];
                        const st = parseHM(n.timeStart || n.startTime || n.start_time || n.beginTime || n.start) || bells[num - 1] || addM(bells[0], (num - 1) * (dur + 10));
                        const en = parseHM(n.timeEnd || n.endTime || n.end_time || n.end) || addM(st, dur);
                        batch[dw] = batch[dw] || {};
                        batch[dw][st] = { st, en, num, id: String(n.subjectId || nm), nm: String(nm), rm: String(n.cabinet || n.room || n.classroom || ''), man: false };
                        return;
                    }
                    Object.entries(n).forEach(([k, v]) => {
                        if (!v || typeof v !== 'object') return;
                        const kLow = k.toLowerCase();
                        const nextInList = inList || kLow.includes('lesson') || kLow.includes('schedule') || kLow.includes('item') || kLow.includes('timetable');
                        const kNum = Number(k);
                        const nextDw = isDateKey(k) ? toDow(k) : (kNum >= 1 && kNum <= 6 && !Array.isArray(n) ? kNum : dw);
                        walk(v, isDateKey(k) ? k : cD, nextDw, nextInList);
                    });
                };
                walk(data, '', (urlDw >= 1 && urlDw <= 6) ? urlDw : -1, false);
                const foundDays = Object.keys(batch);
                if (foundDays.length) {
                    let parsedTotal = 0;
                    Object.entries(batch).forEach(([dw, slots]) => {
                        const pv = S.tt[dw] || {}, mg = Object.assign({}, pv);
                        Object.entries(slots).forEach(([k, v]) => {
                            parsedTotal++;
                            if (!mg[k]?.man) {
                                if (!mg[k]) lCnt++;
                                mg[k] = v;
                            }
                        });
                        S.tt[dw] = mg; ch = true;
                    });
                    pushLog(u, `+${parsedTotal} ур. (дни: ${foundDays.join(',')})`);
                } else if (u.includes('/diary') || u.includes('/schedule') || u.includes('/lesson')) {
                    const sample = Array.isArray(data) ? data[0] : data;
                    pushLog(u, '0 ур. ключи: ' + (sample && typeof sample === 'object' ? Object.keys(sample).slice(0, 6).join(',') : typeof data));
                }
            }
            if (ch) flush(m, lCnt, coins);
        }

        // Replay API requests that already fired before script injection
        window.__bosReplayPerf = async () => {
            try {
                const entries = performance.getEntriesByType?.('resource') || [];
                const apiUrls = [...new Set(entries.map(e => e.name).filter(u =>
                    u.includes('bilimclass.kz') &&
                    (u.includes('/diary') || u.includes('/schedule') || u.includes('/lesson') || u.includes('/timetable')) &&
                    !u.includes('.js') && !u.includes('.css')
                ))];
                const h = window.__bosAuth ? { Authorization: window.__bosAuth } : {};
                for (const u of apiUrls) {
                    await fetch(u, { credentials: 'include', headers: h }).catch(() => {});
                }
                return apiUrls.length;
            } catch { return 0; }
        };

        // Independent DOM scraper (works even without cached subjects)
        window.__bosScrapeDom = () => {
            const S = window.__bosS, cfg = LS('bos_cfg21', LS('bos_cfg20', { shift: '', dur: 45 }));
            const bells = getBells(cfg), dur = cfg.dur || 45;
            const subNames = Object.values(S.sub || {}).map(x => x.name).filter(Boolean);
            let added = 0;
            const text = document.body?.innerText || '';
            const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
            let curDw = -1, seq = 0;
            const dayMap = { 'понедельник': 1, 'дүйсенбі': 1, 'вторник': 2, 'сейсенбі': 2, 'среда': 3, 'сәрсенбі': 3, 'четверг': 4, 'бейсенбі': 4, 'пятница': 5, 'жұма': 5, 'суббота': 6, 'сенбі': 6 };
            const badLine = /^(дз|домашн|задани|оценк|балл|дневник|расписан|недел|четверт|кабинет|учител|показать|скрыть|скачать|файл|\d+[\.,]\d+|\d+\/\d+)$/i;

            for (let i = 0; i < lines.length; i++) {
                const low = lines[i].toLowerCase();
                for (const [k, d] of Object.entries(dayMap)) {
                    if (low === k || low.startsWith(k + ' ') || low.startsWith(k + ',') || low.endsWith(' ' + k)) { curDw = d; seq = 0; break; }
                }
                const dm = lines[i].match(/^(\d{2}\.\d{2}\.\d{4})/);
                if (dm) { const d = toDow(dm[1]); if (d >= 1 && d <= 6) { curDw = d; seq = 0; } }

                if (curDw >= 1 && curDw <= 6) {
                    // Case A: Line has explicit time range "08:30 - 09:15"
                    const tmRange = lines[i].match(/^(\d{1,2}:\d{2})\s*[-–]\s*(\d{1,2}:\d{2})$/);
                    if (tmRange && lines[i + 1] && !badLine.test(lines[i + 1]) && lines[i + 1].length > 2) {
                        const st = parseHM(tmRange[1]), en = parseHM(tmRange[2]), nm = lines[i + 1];
                        S.tt[curDw] = S.tt[curDw] || {};
                        if (!S.tt[curDw][st]) { S.tt[curDw][st] = { st, en, num: ++seq, id: nm, nm, rm: '', man: false }; added++; }
                        i++; continue;
                    }
                    // Case B: Line starts with lesson number "1. Алгебра" or "1 Алгебра"
                    const numSub = lines[i].match(/^([1-8])[\.\)]\s+([А-ЯӘІҢҒҮҰҚӨҺA-Za-z].{2,45})$/);
                    if (numSub && !badLine.test(numSub[2])) {
                        const num = +numSub[1], nm = numSub[2].trim();
                        const st = bells[num - 1] || addM(bells[0], (num - 1) * (dur + 10)), en = addM(st, dur);
                        S.tt[curDw] = S.tt[curDw] || {};
                        if (!S.tt[curDw][st]) { S.tt[curDw][st] = { st, en, num, id: nm, nm, rm: '', man: false }; added++; }
                        continue;
                    }
                    // Case C: Known subject name from grades
                    const matchedSub = subNames.find(sn => sn.toLowerCase() === low || (sn.length > 4 && low.startsWith(sn.toLowerCase())));
                    if (matchedSub) {
                        seq++;
                        const st = bells[seq - 1] || addM(bells[0], (seq - 1) * (dur + 10)), en = addM(st, dur);
                        S.tt[curDw] = S.tt[curDw] || {};
                        if (!S.tt[curDw][st]) { S.tt[curDw][st] = { st, en, num: seq, id: matchedSub, nm: matchedSub, rm: '', man: false }; added++; }
                    }
                }
            }
            if (added > 0) { SS('bos_v21', S); window.__bosData?.(false, true, 0); }
            return added;
        };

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
                if (u && !isA(u)) r.clone().text().then(tx => { if (tx?.[0] === '{' || tx?.[0] === '[') ingest(u, JSON.parse(tx)); }).catch(() => {});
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
        host.style.cssText = 'all:initial;position:fixed;inset:0;width:100vw;height:100%;z-index:2147483647;pointer-events:none;';
        (document.body || document.documentElement).appendChild(host);
        const root = host.attachShadow({ mode: 'open' });
        const $ = id => root.getElementById(id);

        const CFG = Object.assign({ bg: 'glass', ac: '#6366F1', shift: '', dur: 45, cBells: SHIFTS.custom.t, wStyle: 'oled', wAvg: true, snd: true, hap: true, notif: true }, LS('bos_cfg21', LS('bos_cfg20', LS('bos_cfg19', {}))));
        if (!['glass', 'cyber', 'aurora', 'vision'].includes(CFG.bg)) CFG.bg = 'glass';
        const svCfg = () => SS('bos_cfg21', CFG);
        let bgData = '';

        const BGS = {
            glass: {
                n: 'Liquid Glass', l: 0, st: '#060918',
                bgGrad: 'radial-gradient(circle at 8% 6%, rgba(59,130,246,0.45) 0%, transparent 46%), radial-gradient(circle at 92% 18%, rgba(236,72,153,0.32) 0%, transparent 44%), radial-gradient(circle at 50% 96%, rgba(99,102,241,0.38) 0%, #060918 58%), #060918',
                hero1: 'linear-gradient(135deg, rgba(59,130,246,0.34) 0%, rgba(99,102,241,0.22) 55%, rgba(15,23,42,0.92) 100%)',
                hero2: 'linear-gradient(135deg, rgba(236,72,153,0.30) 0%, rgba(139,92,246,0.22) 55%, rgba(15,23,42,0.92) 100%)',
                s1: 'linear-gradient(160deg, rgba(26,34,62,0.90), rgba(12,16,32,0.94))',
                s2: 'rgba(32,42,76,0.92)', s3: 'rgba(54,68,116,0.95)',
                bd: 'rgba(148,163,184,0.16)', sp: 'rgba(255,255,255,0.42)',
                tx: '#FFFFFF', mu: '#A5B4FC', rad: '24px', defAc: '#6366F1'
            },
            cyber: {
                n: 'Cyber Minimal', l: 0, st: '#000000',
                bgGrad: 'radial-gradient(rgba(204,255,0,0.14) 1px, transparent 1px), radial-gradient(circle at 85% 12%, rgba(0,240,255,0.20) 0%, transparent 45%), #000000',
                bgSize: '20px 20px, 100% 100%, 100% 100%',
                hero1: 'linear-gradient(135deg, rgba(204,255,0,0.22) 0%, rgba(0,240,255,0.10) 55%, #07090D 100%)',
                hero2: 'linear-gradient(135deg, rgba(0,240,255,0.22) 0%, rgba(204,255,0,0.08) 55%, #07090D 100%)',
                s1: 'linear-gradient(165deg, #0D1117, #06080B)',
                s2: '#131922', s3: '#1F2937',
                bd: 'rgba(204,255,0,0.26)', sp: 'rgba(204,255,0,0.75)',
                tx: '#FFFFFF', mu: '#9CA3AF', rad: '14px', defAc: '#CCFF00'
            },
            aurora: {
                n: 'Aurora', l: 0, st: '#020B0D',
                bgGrad: 'radial-gradient(circle at 10% 10%, rgba(0,255,163,0.36) 0%, transparent 46%), radial-gradient(circle at 90% 22%, rgba(124,58,237,0.42) 0%, transparent 48%), radial-gradient(circle at 45% 95%, rgba(6,182,212,0.34) 0%, #020B0D 56%), #020B0D',
                hero1: 'linear-gradient(135deg, rgba(0,255,163,0.28) 0%, rgba(6,182,212,0.20) 55%, rgba(7,22,26,0.92) 100%)',
                hero2: 'linear-gradient(135deg, rgba(139,92,246,0.32) 0%, rgba(0,255,163,0.16) 55%, rgba(7,22,26,0.92) 100%)',
                s1: 'linear-gradient(155deg, rgba(14,44,44,0.88), rgba(10,18,32,0.94))',
                s2: 'rgba(20,58,58,0.90)', s3: 'rgba(34,88,86,0.94)',
                bd: 'rgba(52,211,153,0.22)', sp: 'rgba(110,231,183,0.52)',
                tx: '#ECFDF5', mu: '#6EE7B7', rad: '26px', defAc: '#10B981'
            },
            vision: {
                n: 'visionOS', l: 1, st: '#EEF2FA',
                bgGrad: 'radial-gradient(circle at 12% 8%, rgba(56,189,248,0.28) 0%, transparent 48%), radial-gradient(circle at 88% 18%, rgba(192,132,252,0.26) 0%, transparent 46%), radial-gradient(circle at 50% 95%, rgba(251,146,60,0.18) 0%, #EEF2FA 55%), #EEF2FA',
                hero1: 'linear-gradient(135deg, rgba(59,130,246,0.16) 0%, rgba(147,197,253,0.24) 50%, rgba(255,255,255,0.96) 100%)',
                hero2: 'linear-gradient(135deg, rgba(168,85,247,0.15) 0%, rgba(244,114,182,0.16) 50%, rgba(255,255,255,0.96) 100%)',
                s1: 'linear-gradient(155deg, #FFFFFF, rgba(244,247,254,0.94))',
                s2: '#E4EBF8', s3: '#CBD5E1',
                bd: 'rgba(15,23,42,0.08)', sp: '#FFFFFF',
                tx: '#0F172A', mu: '#475569', rad: '24px', defAc: '#3B82F6'
            }
        };
        const WSTYLES = { oled: 'OLED', midnight: 'Синий', emerald: 'Изумруд', nothing: 'Nothing', light: 'Светлый' };
        const ACS = ['#6366F1', '#06B6D4', '#10B981', '#CCFF00', '#F43F5E', '#F59E0B'];
        const PAL = ['#3B82F6', '#8B5CF6', '#10B981', '#F59E0B', '#EC4899', '#06B6D4'];
        const sCol = nm => { let h = 0; for (let i = 0; i < String(nm).length; i++) h = (h * 31 + nm.charCodeAt(i)) | 0; return PAL[Math.abs(h) % PAL.length]; };
        const rgba = (hx, a) => { const h = hx.replace('#', ''), n = parseInt(h, 16); return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`; };
        const isDarkAc = hx => ['#CCFF00', '#00F0FF', '#FBBF24'].includes(String(hx).toUpperCase());

        let actx = null;
        const playSnd = type => {
            if (!CFG.snd) return;
            try {
                actx = actx || new (window.AudioContext || window.webkitAudioContext)();
                if (actx.state === 'suspended') actx.resume();
                const o = actx.createOscillator(), g = actx.createGain(), now = actx.currentTime;
                o.connect(g); g.connect(actx.destination);
                o.type = type === 'coin' ? 'triangle' : 'sine';
                o.frequency.setValueAtTime(type === 'coin' ? 860 : type === 'ok' ? 560 : 400, now);
                if (type === 'coin') o.frequency.exponentialRampToValueAtTime(1380, now + .09);
                g.gain.setValueAtTime(.035, now);
                g.gain.exponentialRampToValueAtTime(.001, now + .1);
                o.start(now); o.stop(now + .1);
            } catch {}
        };
        const hap = k => { if (CFG.hap && window.BilimNative?.haptic) window.BilimNative.haptic(k || 'tick'); if (k === 'ok') playSnd('ok'); };

        const ICONS = {
            home:   `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="9" rx="2"/><rect x="14" y="3" width="7" height="5" rx="2"/><rect x="14" y="12" width="7" height="9" rx="2"/><rect x="3" y="16" width="7" height="5" rx="2"/></svg>`,
            sched:  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="3"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>`,
            grades: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 20V10M12 20V4M6 20v-6"/></svg>`,
            pet:    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="6" width="14" height="12" rx="4"/><path d="M9 11h.01M15 11h.01M9 15c1.5 1 4.5 1 6 0"/></svg>`
        };

        root.innerHTML = `<style id="bos-vars"></style><style>
            *{box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,"SF Pro Display","Google Sans",Roboto,sans-serif;-webkit-tap-highlight-color:transparent}
            @keyframes slideUp{from{transform:translate3d(0,100%,0)}to{transform:translate3d(0,0,0)}}
            @keyframes bob{0%,100%{transform:translate3d(0,0,0)}50%{transform:translate3d(0,-5px,0)}}
            #app{position:fixed;inset:0;width:100%;height:100%;background:var(--bg);background-size:var(--bgSz);background-position:center;color:var(--tx);display:flex;flex-direction:column;font-variant-numeric:tabular-nums;pointer-events:auto;overflow:hidden}
            #app.img::before{content:'';position:absolute;inset:0;background:rgba(0,0,0,.62);pointer-events:none;z-index:0}
            #app.min{display:none}
            #app>*{position:relative;z-index:1}
            .sp-glass{background:var(--s1);border:1px solid var(--bd);border-top-color:var(--sp);border-left-color:var(--sp);box-shadow:0 8px 24px rgba(0,0,0,.28),inset 0 1px 0 rgba(255,255,255,.14);contain:layout style paint;transition:transform .12s ease-out}
            .sp-hero1{background:var(--hero1);border:1px solid var(--bd);border-top-color:var(--sp);border-left-color:var(--sp);box-shadow:0 12px 28px var(--as),inset 0 1px 0 rgba(255,255,255,.22);contain:layout style paint;transition:transform .12s ease-out}
            .sp-hero2{background:var(--hero2);border:1px solid var(--bd);border-top-color:var(--sp);border-left-color:var(--sp);box-shadow:0 12px 28px rgba(0,0,0,.32),inset 0 1px 0 rgba(255,255,255,.22);contain:layout style paint;transition:transform .12s ease-out}
            .sp-tap:active{transform:scale3d(.97,.97,1)}
            #isl{position:fixed;top:10px;left:50%;transform:translate3d(-50%,0,0);border-radius:99px;padding:6px 15px;font-size:11.5px;font-weight:800;display:flex;align-items:center;gap:8px;z-index:20;white-space:nowrap;pointer-events:auto;cursor:pointer}
            #isl:active{transform:translate3d(-50%,0,0) scale3d(.95,.95,1)}
            .id{width:7px;height:7px;border-radius:50%;background:var(--gr);box-shadow:0 0 8px var(--gr)}
            #fab-bar{position:fixed;bottom:14px;left:14px;right:14px;display:none;gap:8px;z-index:15;pointer-events:auto}
            #fab-bar.on{display:flex}
            #fab{flex:1;background:linear-gradient(135deg,var(--ac),#8B5CF6);color:var(--actx);border:1px solid rgba(255,255,255,.35);border-radius:var(--rad);padding:13px 15px;font:800 13px inherit;display:flex;align-items:center;justify-content:space-between;box-shadow:0 8px 22px var(--ag)}
            #fab-dom{background:var(--s1);color:var(--tx);border:1px solid var(--sp);border-radius:var(--rad);padding:0 14px;font:800 12px inherit;box-shadow:0 8px 20px rgba(0,0,0,.35)}
            .hd{padding:44px 16px 8px;display:flex;justify-content:space-between;align-items:center;flex-shrink:0}
            .ht{font-size:26px;font-weight:900;letter-spacing:-.6px;color:var(--tx)}
            .cb{height:36px;padding:0 11px;border-radius:calc(var(--rad) * .6);color:var(--tx);display:inline-flex;align-items:center;justify-content:center;gap:5px;font:700 13px inherit}
            .cb:active,.bt:active,.b2:active{transform:scale3d(.95,.95,1)}
            .qb{display:flex;gap:5px;padding:0 14px 8px;flex-shrink:0}
            .qb button{flex:1;background:var(--s2);border:1px solid var(--bd);color:var(--mu);padding:7px 0;border-radius:calc(var(--rad) * .6);font:800 11.5px inherit}
            .qb button.on{background:linear-gradient(135deg,var(--ac),#8B5CF6);color:var(--actx);border-color:rgba(255,255,255,.38);box-shadow:0 4px 14px var(--ag)}
            .mn{flex:1;min-height:0;overflow-y:auto;padding:2px 14px 18px;-webkit-overflow-scrolling:touch;will-change:scroll-position}
            .pg{display:none}.pg.on{display:block}
            .bento-grid{display:grid;grid-template-columns:1.18fr .82fr;gap:9px;margin-bottom:9px}
            .btile{border-radius:var(--rad);padding:13px 14px;position:relative;overflow:hidden;display:flex;flex-direction:column;justify-content:space-between}
            .btile.tall{grid-row:span 2;min-height:210px}
            .b-lbl{font-size:9.5px;font-weight:800;letter-spacing:.75px;text-transform:uppercase;color:var(--mu);display:flex;align-items:center;justify-content:space-between;gap:4px}
            .cd{border-radius:var(--rad);padding:14px 15px;margin:0 0 10px}
            .row{display:flex;align-items:center;gap:10px}.bet{display:flex;justify-content:space-between;align-items:center;gap:8px}
            .g2{display:grid;grid-template-columns:1fr 1fr;gap:9px}.g3{display:grid;grid-template-columns:repeat(3,1fr);gap:7px}.g4{display:grid;grid-template-columns:repeat(4,1fr);gap:6px}.g5{display:grid;grid-template-columns:repeat(5,1fr);gap:5px}
            .sl{font-size:10.5px;font-weight:800;letter-spacing:.7px;text-transform:uppercase;color:var(--mu);margin:13px 4px 7px;display:flex;justify-content:space-between}
            .sg{background:rgba(0,0,0,.22);border:1px solid var(--bd);border-radius:calc(var(--rad) * .62);padding:3px;display:flex;gap:3px}
            .sg button{flex:1;background:0;border:0;color:var(--mu);padding:6px 2px;border-radius:calc(var(--rad) * .48);font:800 11px inherit}
            .sg button.on{background:var(--ac);color:var(--actx)}
            .chips{display:flex;gap:6px;overflow-x:auto;padding-bottom:8px;scrollbar-width:none}.chips::-webkit-scrollbar{display:none}
            .chip{background:var(--s2);border:1px solid var(--bd);color:var(--mu);padding:6px 12px;border-radius:99px;font:800 11.5px inherit;white-space:nowrap}
            .chip.on{background:var(--as);color:var(--ac);border-color:var(--ac)}
            .tg{display:inline-block;font-size:10.5px;font-weight:700;padding:3px 8px;border-radius:8px;background:var(--s2);color:var(--mu);margin:2px 4px 0 0}
            .ch{display:inline-flex;align-items:center;font-size:11px;font-weight:800;padding:4px 9px;border-radius:9px;margin:3px 4px 0 0;background:var(--s2);color:var(--tx)}
            .pill{min-width:36px;height:36px;border-radius:calc(var(--rad) * .55);display:inline-flex;align-items:center;justify-content:center;font-size:16px;font-weight:900;flex-shrink:0}
            .br{height:6px;background:rgba(255,255,255,.12);border-radius:99px;overflow:hidden;margin-top:7px}.br i{display:block;height:100%;border-radius:99px;background:linear-gradient(90deg,var(--ac),#EC4899)}
            .dkw{flex-shrink:0;padding:6px 14px 12px}
            .dk{width:100%;border-radius:calc(var(--rad) + 4px);padding:5px;display:grid;grid-template-columns:repeat(4,1fr);gap:4px}
            .dk button{width:100%;background:0;border:0;color:var(--mu);padding:8px 2px;border-radius:var(--rad);font:800 10px inherit;display:flex;flex-direction:column;align-items:center;gap:3px;position:relative}
            .dk button svg{width:20px;height:20px}
            .dk button.on{background:linear-gradient(135deg,var(--as),rgba(236,72,153,.16));color:var(--ac);box-shadow:inset 0 0 0 1px var(--sp)}
            .dk-bdg{position:absolute;top:5px;right:24%;background:var(--or);color:#000;font-size:9px;font-weight:900;padding:1px 5px;border-radius:99px}
            #shbg{display:none;position:fixed;inset:0;background:rgba(0,0,0,.74);z-index:30;align-items:flex-end;pointer-events:auto}
            #shbg.on{display:flex}
            .sh{width:100%;max-height:90vh;overflow-y:auto;background:var(--s1);color:var(--tx);border-top:1px solid var(--sp);border-radius:30px 30px 0 0;padding:10px 16px 34px;animation:slideUp .18s ease-out}
            .sh-bar{width:42px;height:4px;border-radius:99px;background:var(--s3);margin:0 auto 12px}
            .bt{width:100%;background:linear-gradient(135deg,var(--ac),#8B5CF6);color:var(--actx);border:1px solid rgba(255,255,255,.32);padding:13px;border-radius:calc(var(--rad) * .7);font:800 13.5px inherit;box-shadow:0 6px 18px var(--ag)}
            .b2{background:var(--s2);border:1px solid var(--bd);border-top-color:var(--sp);color:var(--tx);padding:10px 11px;border-radius:calc(var(--rad) * .6);font:700 12px inherit}
            .ip{width:100%;background:var(--s2);border:1px solid var(--bd);color:var(--tx);padding:11px 12px;border-radius:calc(var(--rad) * .6);font:600 13px inherit;outline:0}
            .sw{width:46px;height:26px;border-radius:99px;background:var(--s3);position:relative;flex-shrink:0}.sw.on{background:var(--gr)}
            .sw:after{content:'';position:absolute;top:3px;left:3px;width:20px;height:20px;border-radius:50%;background:#fff;transition:transform .16s ease-out}.sw.on:after{transform:translate3d(20px,0,0)}
            .pet-stage{width:152px;height:152px;margin:6px auto 10px;border-radius:var(--rad);background:radial-gradient(circle at 50% 40%,var(--as),var(--s2));border:1px solid var(--sp);display:flex;align-items:center;justify-content:center;cursor:pointer;position:relative;overflow:hidden}
            #pet-cv{width:132px;height:132px;image-rendering:pixelated;image-rendering:crisp-edges}
            .dot{width:7px;height:7px;border-radius:50%;display:inline-block;margin-right:4px}
            #tour{display:none;position:fixed;inset:0;z-index:45;pointer-events:auto}
            #tour.on{display:block}
            #t-spot{position:fixed;border-radius:20px;border:2px solid var(--ac);box-shadow:0 0 0 9999px rgba(0,0,0,.78);transition:all .22s ease-out;pointer-events:none}
            #t-card{position:fixed;left:16px;right:16px;background:var(--s1);border:1px solid var(--sp);border-radius:24px;padding:15px 16px;color:var(--tx);box-shadow:0 12px 32px rgba(0,0,0,.55)}
            #t-arr{position:absolute;font-size:18px;color:var(--ac);line-height:1;animation:bob 1.1s ease-in-out infinite}
        </style>
        <div id="isl" class="sp-glass"><span class="id"></span><span id="it">${VER}</span></div>
        <div id="fab-bar"><button id="fab"><span id="fi">Ждём данные...</span><span>← В BilimOS</span></button><button id="fab-dom">Считать</button></div>
        <div id="app">
            <div class="hd"><div class="ht" id="ht">Cullinan Hub</div>
            <div class="row" style="gap:6px"><button class="cb sp-glass" id="bfoc">⏱</button><button class="cb sp-glass" id="bs">↻</button><button class="cb sp-glass" id="bc">⚙</button></div></div>
            <div class="qb" id="qb"><button data-q="1">1 ч.</button><button data-q="2">2 ч.</button><button data-q="3">3 ч.</button><button data-q="4">4 ч.</button><button data-q="all">Год</button></div>
            <div class="mn" id="mn"><div class="pg on" id="p-home"></div><div class="pg" id="p-sched"></div><div class="pg" id="p-grades"></div><div class="pg" id="p-pet"></div></div>
            <div class="dkw"><div class="dk sp-glass" id="dk">
                <button class="on" data-p="home">${ICONS.home}<span>Главная</span></button>
                <button data-p="sched">${ICONS.sched}<span>Уроки</span><span class="dk-bdg" id="hw-bdg" style="display:none">0</span></button>
                <button data-p="grades">${ICONS.grades}<span>Оценки</span></button>
                <button data-p="pet">${ICONS.pet}<span>Питомец</span></button>
            </div></div>
        </div>
        <div id="shbg"><div class="sh" id="sh"></div></div>
        <div id="tour"><div id="t-spot"></div><div id="t-card"></div></div>`;

        const app = $('app'), fabBar = $('fab-bar'), fab = $('fab'), shBg = $('shbg'), tourEl = $('tour');
        shBg.onclick = e => { if (e.target === shBg) clSh(); };

        let iTm = null, iMsg = '';
        const toast = m => { iMsg = m; updLive(true); clearTimeout(iTm); iTm = setTimeout(() => { iMsg = ''; updLive(true); }, 2300); };
        const opSh = h => { $('sh').innerHTML = `<div class="sh-bar"></div>` + h; shBg.classList.add('on'); };
        const clSh = () => { shBg.classList.remove('on'); };
        const lock = v => { document.documentElement.style.overflow = document.body.style.overflow = v ? 'hidden' : ''; };

        function applyStyle() {
            const b = BGS[CFG.bg] || BGS.glass, a = CFG.ac || b.defAc || '#6366F1';
            const actxCol = isDarkAc(a) ? '#05080D' : '#FFFFFF';
            $('bos-vars').textContent = `:host,#app,#isl,#fab-bar,#shbg,#tour{--bg:${bgData ? `url(${bgData})` : b.bgGrad};--bgSz:${bgData ? 'cover' : (b.bgSize || '100% 100%')};--hero1:${b.hero1};--hero2:${b.hero2};--s1:${b.s1};--s2:${b.s2};--s3:${b.s3};--bd:${b.bd};--sp:${b.sp};--tx:${b.tx};--mu:${b.mu};--rad:${b.rad};--ac:${a};--actx:${actxCol};--as:${rgba(a, .22)};--ag:${rgba(a, .42)};--gr:#10B981;--or:#F59E0B;--rd:#EF4444}`;
            app.classList.toggle('img', !!bgData);
            window.BilimNative?.setStatusBar?.(bgData ? '#000000' : b.st, !bgData && !!b.l);
            window.BilimNative?.setHaptics?.(!!CFG.hap);
        }
        applyStyle();
        getBg().then(v => { if (v) { bgData = v; applyStyle(); } });

        const kz = () => new Date(Date.now() + 18e6), tKey = () => kz().toISOString().slice(0, 10);
        const t2m = s => { const [h, m] = (parseHM(s) || '00:00').split(':').map(Number); return h * 60 + m; };
        const DAYS = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'], TT = { home: 'Cullinan Hub', sched: 'Уроки', grades: 'Оценки', pet: 'Питомец' };
        const fmtD = s => { const kd = kzDate(s); return kd ? kd.slice(8, 10) + '.' + kd.slice(5, 7) : ''; };
        const base = () => 'https://www.bilimclass.kz' + ((location.pathname.match(/^\/\d{4}/) || [])[0] || '/2026');
        const todayDow = () => { const d = kz().getUTCDay(); return (d >= 1 && d <= 6) ? d : 1; };
        const isOffline = () => location.pathname === '/offline';

        let tab = 'home', sQ = String(curQNow()), sD = String(todayDow()), hDay = 'today', gQ = '', gF = 'all', lastSt = { avg: '—', c5: 0, c4: 0, gpa: '—' };

        let petIv = null, petJump = 0, petHearts = [];
        const stopPetLoop = () => { if (petIv) { clearInterval(petIv); petIv = null; } };
        function startPetCanvas(p) {
            stopPetLoop();
            const cv = $('pet-cv'); if (!cv) return;
            const ctx = cv.getContext('2d');
            ctx.imageSmoothingEnabled = false;
            const sp = SPRITES[p.lv >= 10 ? 3 : p.lv >= 6 ? 2 : p.lv >= 3 ? 1 : 0];
            let t = 0;
            const draw = () => {
                if (!cv.isConnected) { stopPetLoop(); return; }
                t++; ctx.clearRect(0, 0, 120, 120);
                const fr = sp.f[Math.floor(t / 10) % 2], blink = (t % 60) < 3;
                if (petJump > 0) petJump = Math.max(0, petJump - 1.4);
                const jy = Math.round(Math.sin(Math.min(1, petJump / 10) * Math.PI) * 14);
                const px = 8, ox = 12, oy = 18 - jy;

                ctx.fillStyle = 'rgba(0,0,0,0.28)';
                const sw = Math.max(24, 62 - jy * 2);
                ctx.fillRect(Math.round(60 - sw / 2), 108, sw, 6);

                for (let y = 0; y < 12; y++) {
                    for (let x = 0; x < 12; x++) {
                        let ch = fr[y][x];
                        if (ch === '.') continue;
                        if (blink && (ch === '5' || ch === '4')) ch = '1';
                        ctx.fillStyle = sp.c[ch] || '#fff';
                        ctx.fillRect(ox + x * px, oy + y * px, px, px);
                    }
                }
                if (p.h < 35 && Math.floor(t / 6) % 2 === 0) {
                    ctx.fillStyle = '#38BDF8'; ctx.fillRect(ox + 9 * px, oy + 3 * px, 4, 8);
                }
                if (p.g === 'v') {
                    ctx.fillStyle = '#0F172A'; ctx.fillRect(ox + 2 * px, oy + 4 * px, 8 * px, px + 2);
                    ctx.fillStyle = '#38BDF8'; ctx.fillRect(ox + 3 * px, oy + 4 * px, px, 4); ctx.fillRect(ox + 7 * px, oy + 4 * px, px, 4);
                } else if (p.g === 'c') {
                    ctx.fillStyle = '#FACC15'; ctx.fillRect(ox + 3 * px, oy - px, 6 * px, px);
                    ctx.fillRect(ox + 3 * px, oy - 2 * px, px, px); ctx.fillRect(ox + 5.5 * px, oy - 2 * px, px, px); ctx.fillRect(ox + 8 * px, oy - 2 * px, px, px);
                    ctx.fillStyle = '#EF4444'; ctx.fillRect(ox + 5.5 * px, oy - px, px, 4);
                } else if (p.g === 'cap') {
                    ctx.fillStyle = '#EF4444'; ctx.fillRect(ox + 3 * px, oy - 4, 6 * px, px); ctx.fillRect(ox + 3 * px, oy + 2, 8 * px, 4);
                } else if (p.g === 'h') {
                    ctx.fillStyle = '#22D3EE'; ctx.fillRect(ox + 2 * px, oy - 4, 8 * px, 4);
                    ctx.fillRect(ox + 2, oy + 3 * px, px, 3 * px); ctx.fillRect(ox + 11 * px - 2, oy + 3 * px, px, 3 * px);
                } else if (p.g === 'bolt') {
                    const ang = t * 0.22; ctx.fillStyle = '#FACC15';
                    ctx.fillRect(Math.round(60 + Math.cos(ang) * 46), Math.round(56 + Math.sin(ang) * 38), 6, 6);
                    ctx.fillRect(Math.round(60 + Math.cos(ang + 3.14) * 46), Math.round(56 + Math.sin(ang + 3.14) * 38), 6, 6);
                }
                petHearts = petHearts.filter(h => h.a > 0);
                petHearts.forEach(h => {
                    h.y -= 2.5; h.a -= 0.06;
                    ctx.fillStyle = `rgba(244,63,94,${Math.max(0, h.a)})`;
                    const hx = Math.round(h.x), hy = Math.round(h.y);
                    ctx.fillRect(hx, hy, 4, 4); ctx.fillRect(hx + 6, hy, 4, 4);
                    ctx.fillRect(hx, hy + 4, 10, 4); ctx.fillRect(hx + 3, hy + 8, 4, 4);
                });
            };
            draw();
            petIv = setInterval(draw, 50);
        }

        let focIv = null, focLeft = 0, focTotal = 1500, focRun = false;
        const fmtSec = s => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
        const stopFocus = () => { clearInterval(focIv); focIv = null; focRun = false; window.BilimNative?.setKeepScreen?.(false); };
        function openFocus() {
            const drawF = () => {
                if (!$('ftm')) return;
                $('ftm').textContent = fmtSec(focRun ? focLeft : focTotal);
                $('fgo').textContent = focRun ? 'Остановить' : 'Старт фокуса';
                $('fgo').style.background = focRun ? 'var(--rd)' : '';
            };
            opSh(`<div class="bet" style="margin-bottom:10px"><b style="font-size:19px">Фокус-таймер ⏱</b><button class="cb sp-glass" id="fx">✕</button></div>
                <div class="cd sp-hero1" style="text-align:center;padding:24px 14px">
                    <div id="ftm" style="font-size:48px;font-weight:900;letter-spacing:1px">${fmtSec(focRun ? focLeft : focTotal)}</div>
                    <div style="font-size:12px;color:var(--mu);margin-top:4px">Экран не гаснет • Награда: +15 🪙 и +25 XP</div>
                </div>
                <div class="g3" style="margin-bottom:12px"><button class="b2" data-fm="25">25 мин</button><button class="b2" data-fm="45">45 мин</button><button class="b2" data-fm="5">5 мин</button></div>
                <button class="bt" id="fgo">${focRun ? 'Остановить' : 'Старт фокуса'}</button>`);
            $('fx').onclick = clSh;
            $('sh').querySelectorAll('[data-fm]').forEach(b => b.onclick = () => { if (focRun) stopFocus(); focTotal = +b.dataset.fm * 60; focLeft = focTotal; drawF(); });
            $('fgo').onclick = () => {
                if (focRun) { stopFocus(); drawF(); updLive(true); return; }
                focLeft = focTotal; focRun = true; hap('ok'); window.BilimNative?.setKeepScreen?.(true);
                focIv = setInterval(() => {
                    focLeft--; drawF(); updLive(false);
                    if (focLeft <= 0) {
                        stopFocus();
                        const p = getPet(); p.c += 15; p.xp += 25; p.foc = (p.foc || 0) + 1;
                        while (p.xp >= p.lv * 100) { p.xp -= p.lv * 100; p.lv++; }
                        SS('bos_pet21', p); playSnd('coin'); hap('ok'); toast('Фокус завершён! +15 🪙'); drawF(); render();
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
            SS('bos_v21', window.__bosS);
        }

        function askShiftIfNeeded() {
            if (CFG.shift) return;
            opSh(`<div style="font-size:19px;font-weight:900;margin-bottom:6px">Выбери свою смену</div>
                <div style="font-size:12.5px;color:var(--mu);margin-bottom:12px">По этому времени будут считаться текущий урок и виджет:</div>
                ${Object.entries(SHIFTS).map(([k, v]) => `<button class="bt" data-pick="${k}" style="margin-bottom:8px">${v.n}</button>`).join('')}`);
            $('sh').querySelectorAll('[data-pick]').forEach(b => b.onclick = () => { CFG.shift = b.dataset.pick; svCfg(); applyShiftAll(); clSh(); render(); updLive(true); });
        }

        const TOUR = [
            { q: '#isl', t: 'Живой островок ✨', d: 'Показывает сколько минут осталось до звонка. Нажми прямо на него, чтобы запустить Фокус-таймер.', pos: 'bot' },
            { q: '#qb', t: 'Четверти и Год', d: 'Переключай четверти в один тап. Годовой балл считается честно по правилам РК.', pos: 'bot' },
            { q: '#dk button[data-p="sched"]', t: 'Уроки и домашка', d: 'Тут твоё расписание, смена звонков и трекер ДЗ с дедлайнами.', pos: 'top' },
            { q: '#dk button[data-p="grades"]', t: 'Оценки и симулятор', d: 'Нажми на любой предмет внутри, чтобы прикинуть БЖБ/ТЖБ и узнать сколько «10» нужно до пятёрки.', pos: 'top' },
            { q: '#dk button[data-p="pet"]', t: 'Пиксельный питомец', d: 'Живой питомец с 4 эволюциями! Растёт от твоих 10-к и БЖБ — тапай по нему, он любит ласку.', pos: 'top' },
            { q: '#bc', t: 'Темы Dribbble, виджет и бэкап', d: 'Переключай Liquid Glass, Cyber Minimal, Aurora и visionOS, ставь виджет на экран и делай бэкап.', pos: 'bot' }
        ];
        let tourIdx = 0;
        const endTour = () => { tourEl.classList.remove('on'); SS('bos_ver21', VER); askShiftIfNeeded(); };
        function renderTourStep() {
            const st = TOUR[tourIdx], el = root.querySelector(st.q);
            if (!el) return endTour();
            const r = el.getBoundingClientRect(), pad = 5;
            const spot = $('t-spot'), card = $('t-card');
            spot.style.cssText = `top:${r.top - pad}px;left:${r.left - pad}px;width:${r.width + pad * 2}px;height:${r.height + pad * 2}px`;
            const cx = Math.max(24, Math.min(window.innerWidth - 56, r.left + r.width / 2 - 24));
            if (st.pos === 'top') { card.style.top = 'auto'; card.style.bottom = `${window.innerHeight - r.top + 18}px`; }
            else { card.style.bottom = 'auto'; card.style.top = `${r.bottom + 18}px`; }
            const arrStyle = st.pos === 'top' ? `bottom:-16px;left:${cx}px` : `top:-16px;left:${cx}px`;
            card.innerHTML = `<div id="t-arr" style="${arrStyle}">${st.pos === 'top' ? '▼' : '▲'}</div>
                <div class="bet" style="margin-bottom:6px"><b style="font-size:16px">${st.t}</b><span class="tg">${tourIdx + 1} / ${TOUR.length}</span></div>
                <div style="font-size:13px;color:var(--mu);line-height:1.4;margin-bottom:14px">${st.d}</div>
                <div class="bet"><button class="b2" id="t-sk">Пропустить</button><button class="bt" id="t-nx" style="width:auto;padding:10px 20px">${tourIdx === TOUR.length - 1 ? 'Погнали! 🚀' : 'Дальше →'}</button></div>`;
            $('t-sk').onclick = () => { hap('tick'); endTour(); };
            $('t-nx').onclick = () => { hap('ok'); if (tourIdx < TOUR.length - 1) { tourIdx++; renderTourStep(); } else endTour(); };
        }
        function startTour() { clSh(); if (tab !== 'home') goTab('home'); tourIdx = 0; tourEl.classList.add('on'); setTimeout(renderTourStep, 60); }
        function showChangelog(manual) {
            opSh(`<div class="bet" style="margin-bottom:8px"><b style="font-size:21px">BilimOS ${VER} 💎</b><span class="tg" style="color:var(--gr)">Fix</span></div>
                <div class="cd sp-hero1" style="font-size:13px;line-height:1.55">
                    <div>📅 <b>Исправлен парсер уроков:</b> теперь ловит все форматы расписания и дозапрашивает пропущенные ответы дневника</div>
                    <div style="margin-top:6px">⚡ <b>Кнопка «Считать»</b> работает даже без загруженных оценок</div>
                    <div style="margin-top:6px">🎨 <b>4 темы Dribbble + 120 FPS</b></div>
                </div>
                <button class="bt" id="up-gd" style="margin-bottom:8px">Пройти мини-гид (20 сек) →</button>
                <button class="b2" id="up-sk" style="width:100%">${manual ? 'Закрыть' : 'Пропустить'}</button>`);
            $('up-gd').onclick = () => { SS('bos_ver21', VER); startTour(); };
            $('up-sk').onclick = () => { SS('bos_ver21', VER); clSh(); if (!manual) askShiftIfNeeded(); };
        }

        const isBot = () => !isOffline() && (/cdn-cgi|challenge/.test(location.href.toLowerCase()) || /moment|checking|ddos|подожд|проверк/i.test(document.title || ''));
        const isAuth = () => !isOffline() && (location.href.includes('login') || location.href.includes('auth') || !!document.querySelector('input[type="password"]'));
        const updFab = () => { $('fi').textContent = isBot() ? 'Проверка на бота (~5 сек)...' : isAuth() ? 'Войди в BilimClass' : `Оценок: ${Object.keys(window.__bosS.mk || {}).length} • Уроков: ${countLessons()}`; };
        const showWeb = keep => { app.classList.add('min'); fabBar.classList.add('on'); lock(false); updFab(); if (keep) sessionStorage.setItem('bos_web', keep); };
        const openApp = () => { hap('ok'); sessionStorage.removeItem('bos_web'); app.classList.remove('min'); fabBar.classList.remove('on'); lock(true); render(); };

        if (!isOffline() && (sessionStorage.getItem('bos_web') || isBot() || isAuth())) showWeb(sessionStorage.getItem('bos_web'));
        else lock(true);
        window.__bosIvs.push(setInterval(() => { if (isBot() || isAuth()) { if (!app.classList.contains('min')) showWeb(sessionStorage.getItem('bos_web') || ''); updFab(); } else if (app.classList.contains('min')) updFab(); }, 1000));

        $('fab-dom').onclick = async () => {
            hap('tap');
            await window.__bosReplayPerf?.();
            const n = window.__bosScrapeDom?.() || 0;
            updFab();
            if (countLessons() > 0) { openApp(); goTab('sched'); toast(`Уроков в базе: ${countLessons()}`); }
            else toast('Открой страницу «Дневник» на сайте');
        };

        function goTab(id) {
            if (tab === 'pet' && id !== 'pet') stopPetLoop();
            tab = id; hap('tick'); playSnd('click');
            $('ht').textContent = TT[id];
            root.querySelectorAll('#dk button').forEach(b => b.classList.toggle('on', b.dataset.p === id));
            root.querySelectorAll('.pg').forEach(p => p.classList.toggle('on', p.id === 'p-' + id));
            $('mn').scrollTop = 0;
            render();
        }
        root.querySelectorAll('#dk button').forEach(b => b.onclick = () => goTab(b.dataset.p));
        root.querySelectorAll('#qb button').forEach(b => b.onclick = () => { sQ = b.dataset.q; hap('tick'); render(); });

        const openWeb = (u, md) => { hap('tick'); clSh(); showWeb(md || 'w'); if (u) window.BilimNative?.loadUrl ? window.BilimNative.loadUrl(u) : (location.href = u); };
        window.__bosRet = md => { sD = String(todayDow()); openApp(); if (md === 'l') { goTab('sched'); toast(`Уроков: ${countLessons()}`); } else toast('Оценки обновлены'); };
        fab.onclick = openApp;
        window.__bosBack = () => {
            if (tourEl.classList.contains('on')) { endTour(); return true; }
            if (shBg.classList.contains('on')) { clSh(); return true; }
            if (app.classList.contains('min')) return false;
            if (tab !== 'home') { goTab('home'); return true; }
            return false;
        };

        $('bs').onclick = async () => {
            hap('tap');
            if (isOffline()) return openWeb('https://www.bilimclass.kz/2026/summary-estimates?type=current', 'm');
            await window.__bosReplayPerf?.();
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

        const donutSvg = (c5, c4, c3, c2, avgTxt) => {
            const tot = c5 + c4 + c3 + c2, R = 25, C = 2 * Math.PI * R;
            if (!tot) return `<svg width="68" height="68" viewBox="0 0 68 68" style="flex-shrink:0"><circle cx="34" cy="34" r="${R}" fill="none" stroke="var(--s3)" stroke-width="7" stroke-dasharray="4 4"/><text x="34" y="38" text-anchor="middle" fill="var(--mu)" font-size="11" font-weight="800">—</text></svg>`;
            const sl = [[c5, '#10B981'], [c4, '#3B82F6'], [c3, '#F59E0B'], [c2, '#EF4444']].filter(x => x[0] > 0);
            const gap = sl.length > 1 ? 3 : 0;
            let off = 0;
            const arcs = sl.map(([cnt, col]) => {
                const len = (cnt / tot) * C;
                const el = `<circle cx="34" cy="34" r="${R}" fill="none" stroke="${col}" stroke-width="7" stroke-dasharray="${Math.max(1, len - gap).toFixed(2)} ${C.toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}" stroke-linecap="round" transform="rotate(-90 34 34)"/>`;
                off += len; return el;
            }).join('');
            return `<svg width="68" height="68" viewBox="0 0 68 68" style="flex-shrink:0"><circle cx="34" cy="34" r="${R}" fill="none" stroke="var(--s3)" stroke-width="7" opacity=".35"/>${arcs}<text x="34" y="38" text-anchor="middle" fill="var(--tx)" font-size="11.5" font-weight="900">${esc(avgTxt)}</text></svg>`;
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
            const lv = getLive();
            let tx = `BilimOS ${VER}`, dt = 'var(--ac)';
            if (focRun) { tx = `Фокус • ${fmtSec(focLeft)}`; dt = 'var(--or)'; }
            else if (lv.m === 'now') { tx = `${lv.l.nm.slice(0, 15)} • ост. ${lv.lf}м`; dt = 'var(--gr)'; }
            else if (lv.m === 'wait') { tx = `${lv.f ? 'До урока' : 'Перемена'} • ${lv.lf}м`; }
            if (iMsg) { tx = iMsg; dt = 'var(--gr)'; }
            if ($('it').textContent !== tx) $('it').textContent = tx;
            $('isl').firstElementChild.style.background = dt;

            const hwOpen = LS('bos_hw9', []).filter(x => !x.d).length;
            const bdg = $('hw-bdg');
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
        const mkBg = mk => mk === 5 ? 'rgba(16,185,129,.22);color:var(--gr)' : mk === 4 ? 'rgba(59,130,246,.22);color:var(--ac)' : mk === 3 ? 'rgba(245,158,11,.22);color:var(--or)' : 'rgba(239,68,68,.22);color:var(--rd)';

        function openSubj(s) {
            let fo = s.fo.map(x => ({ ...x })), sr = s.sG, sM = s.sM || 15, hS = s.sM > 0, sc = s.cG, cM = s.cM || (s.pt === 'halfyear' ? 0 : 25), hC = s.cM > 0;
            opSh(`<div class="bet" style="margin-bottom:10px"><b style="font-size:19px">${esc(s.name)}</b><button class="cb sp-glass" id="sx">✕</button></div>
                <div class="cd sp-hero1"><div id="spct" style="font-size:32px;font-weight:900">0%</div><div id="sn5" style="font-size:12px;color:var(--gr);font-weight:700;margin-top:2px"></div></div>
                <div class="cd sp-glass">
                    <div id="sfo" style="margin-bottom:8px"></div>
                    <div class="g5" style="margin-bottom:12px">${[10, 9, 8, 7, 6].map(n => `<button class="b2" data-ad="${n}">+${n}</button>`).join('')}</div>
                    <div class="bet" style="font-size:12px"><span>БЖБ <button class="tg" id="tsr" style="border:0;cursor:pointer">${hS ? 'Вкл' : 'Выкл'}</button> <button class="tg" id="msr" style="border:0;cursor:pointer">макс: ${sM}</button></span><b id="ssv"></b></div>
                    <input type="range" id="rsr" min="0" max="${sM}" value="${hS ? sr : 0}" style="width:100%;margin-bottom:10px">
                    ${cM ? `<div class="bet" style="font-size:12px"><span>ТЖБ <button class="tg" id="tsc" style="border:0;cursor:pointer">${hC ? 'Вкл' : 'Выкл'}</button> <button class="tg" id="msc" style="border:0;cursor:pointer">макс: ${cM}</button></span><b id="scv"></b></div><input type="range" id="rsc" min="0" max="${cM}" value="${hC ? sc : 0}" style="width:100%">` : ''}
                </div>`);
            const drawChips = () => {
                $('sfo').innerHTML = fo.map((x, i) => `<span data-rm="${i}" class="ch" style="cursor:pointer">${x.m} ✕</span>`).join('') || '<span style="font-size:11px;color:var(--mu)">Нет ФО</span>';
                $('sfo').querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { fo.splice(+b.dataset.rm, 1); drawChips(); updSim(); });
            };
            const updSim = () => {
                const fG = fo.reduce((a, b) => a + b.m, 0), fM = fo.reduce((a, b) => a + b.mx, 0);
                const fP = fM ? fG / fM * 100 : null, sP = (hS && sM) ? sr / sM * 100 : null, cP = (hC && cM) ? sc / cM * 100 : null;
                const tt = evalTotal(fP, sP, cP) ?? 0, gr = tt >= 84.5 ? 5 : tt >= 64.5 ? 4 : tt >= 39.5 ? 3 : 2;
                let need = tt >= 84.5 ? 'Пятёрка уже выходит ✓' : 'Добавь оценки или подкрути БЖБ/ТЖБ';
                if (tt < 84.5) for (let t = 1; t <= 15; t++) if ((evalTotal((fG + t * 10) / (fM + t * 10) * 100, sP, cP) ?? 0) >= 84.5) { need = `До «5» нужно: ${t} шт. «10» ФО`; break; }
                $('spct').textContent = `${tt.toFixed(1)}% (оценка ${gr})`; $('sn5').textContent = need;
                $('ssv').textContent = hS ? `${sr}/${sM}` : 'выкл'; $('tsr').textContent = hS ? 'Вкл' : 'Выкл'; $('msr').textContent = 'макс: ' + sM; $('rsr').max = sM;
                if ($('scv')) { $('scv').textContent = hC ? `${sc}/${cM}` : 'выкл'; $('tsc').textContent = hC ? 'Вкл' : 'Выкл'; $('msc').textContent = 'макс: ' + cM; $('rsc').max = cM; }
            };
            drawChips(); updSim();
            $('sx').onclick = clSh;
            $('sh').querySelectorAll('[data-ad]').forEach(b => b.onclick = () => { fo.push({ m: +b.dataset.ad, mx: 10 }); drawChips(); updSim(); });
            $('rsr').oninput = e => { hS = true; sr = +e.target.value; updSim(); };
            $('tsr').onclick = () => { hS = !hS; updSim(); };
            $('msr').onclick = () => { const o = [10, 12, 15, 20, 25]; sM = o[(o.indexOf(sM) + 1) % o.length]; sr = Math.min(sr, sM); $('rsr').value = sr; updSim(); };
            if ($('rsc')) {
                $('rsc').oninput = e => { hC = true; sc = +e.target.value; updSim(); };
                $('tsc').onclick = () => { hC = !hC; updSim(); };
                $('msc').onclick = () => { const o = [20, 25, 30, 40]; cM = o[(o.indexOf(cM) + 1) % o.length]; sc = Math.min(sc, cM); $('rsc').value = sc; updSim(); };
            }
        }

        function openLessonForm(list, ex) {
            const bells = getBells(CFG), dL = lsOf(sD), dSt = ex ? ex.st : (bells[dL.length] || bells[0]), dEn = ex ? ex.en : addM(dSt, CFG.dur || 45);
            opSh(`<div class="bet" style="margin-bottom:12px"><b style="font-size:18px">${ex ? 'Изменить урок' : 'Добавить урок'} (${DAYS[+sD]})</b><button class="cb sp-glass" id="ax">✕</button></div>
                ${list.length ? `<select class="ip" id="asl" style="margin-bottom:8px"><option value="">— Выбрать предмет —</option>${list.map(x => `<option value="${esc(x.name)}">${esc(x.name)}</option>`).join('')}</select>` : ''}
                <input class="ip" id="anm" value="${esc(ex?.nm || '')}" placeholder="Название предмета" style="margin-bottom:8px">
                <div class="g3" style="margin-bottom:12px"><input class="ip" id="ast" value="${esc(dSt)}"><input class="ip" id="aen" value="${esc(dEn)}"><input class="ip" id="arm" value="${esc(ex?.rm || '')}" placeholder="Каб."></div>
                <button class="bt" id="aok">Сохранить</button>`);
            $('ax').onclick = clSh;
            if ($('asl')) $('asl').onchange = e => { if (e.target.value) $('anm').value = e.target.value; };
            $('aok').onclick = () => {
                const nm = $('anm').value.trim(), st = parseHM($('ast').value) || dSt, en = parseHM($('aen').value) || addM(st, CFG.dur || 45), rm = $('arm').value.trim();
                if (!nm) return;
                window.__bosS.tt[sD] = window.__bosS.tt[sD] || {};
                if (ex && ex.st !== st) delete window.__bosS.tt[sD][ex.st];
                window.__bosS.tt[sD][st] = { st, en, num: ex?.num || (dL.length + 1), id: nm, nm, rm, man: true };
                SS('bos_v21', window.__bosS); clSh(); render(); updLive(true);
            };
        }

        function openBellsEditor() {
            const cur = (CFG.cBells?.length ? CFG.cBells : SHIFTS.custom.t).slice(0, 8);
            opSh(`<div class="bet" style="margin-bottom:10px"><b style="font-size:18px">Свои звонки</b><button class="cb sp-glass" id="bx">✕</button></div>
                <div class="g2" style="margin-bottom:12px">${cur.map((t, i) => `<div><div style="font-size:11px;color:var(--mu);margin-bottom:3px">${i + 1}-й урок</div><input class="ip" data-bi="${i}" value="${esc(t)}"></div>`).join('')}</div>
                <button class="bt" id="bsv">Сохранить и применить</button>`);
            $('bx').onclick = openSet;
            $('bsv').onclick = () => {
                const nw = []; $('sh').querySelectorAll('[data-bi]').forEach(el => nw.push(parseHM(el.value) || '08:30'));
                CFG.cBells = nw; CFG.shift = 'custom'; svCfg(); applyShiftAll(); clSh(); render(); updLive(true); toast('Звонки сохранены ✓');
            };
        }

        function openBackup() {
            const data = JSON.stringify({ s: window.__bosS, cfg: CFG, hw: LS('bos_hw9', []), pet: getPet() });
            opSh(`<div class="bet" style="margin-bottom:10px"><b style="font-size:18px">Бэкап данных</b><button class="cb sp-glass" id="bkx">✕</button></div>
                <button class="bt" id="bkc" style="margin-bottom:10px">Скопировать бэкап</button>
                <div class="sl"><span>Восстановить</span></div>
                <textarea class="ip" id="bki" rows="4" placeholder="Вставь сюда код бэкапа..." style="margin-bottom:8px;resize:none"></textarea>
                <button class="b2" id="bkr" style="width:100%">Восстановить</button>`);
            $('bkx').onclick = openSet;
            $('bkc').onclick = () => { window.BilimNative?.copyText ? window.BilimNative.copyText(data) : navigator.clipboard?.writeText?.(data); toast('Бэкап скопирован ✓'); };
            $('bkr').onclick = () => {
                try {
                    const obj = JSON.parse($('bki').value.trim());
                    if (obj.s) { window.__bosS = obj.s; SS('bos_v21', obj.s); }
                    if (obj.cfg) { Object.assign(CFG, obj.cfg); svCfg(); }
                    if (obj.hw) SS('bos_hw9', obj.hw);
                    if (obj.pet) SS('bos_pet21', obj.pet);
                    applyStyle(); clSh(); render(); updLive(true); toast('Восстановлено ✓');
                } catch { toast('Неверный формат'); }
            };
        }

        function openSet() {
            const hasW = !!window.BilimNative?.hasWidget?.();
            const sw = (id, t, on) => `<div id="${id}" class="bet" style="padding:11px 0;border-bottom:1px solid var(--bd);cursor:pointer"><span style="font-size:13.5px;font-weight:700">${t}</span><div class="sw ${on ? 'on' : ''}"></div></div>`;
            opSh(`<div class="bet" style="margin-bottom:12px"><b style="font-size:19px">Настройки • ${VER}</b><button class="cb sp-glass" id="sx">✕</button></div>
                <div class="cd sp-glass"><button class="bt" id="spin">${hasW ? 'Обновить виджет' : 'Добавить виджет на экран'}</button></div>
                <div class="sl"><span>Тема интерфейса</span></div>
                <div class="g2" style="margin-bottom:10px">${Object.entries(BGS).map(([k, v]) => `<div data-bg="${k}" style="background:${v.hero1};border:2px solid ${!bgData && CFG.bg === k ? 'var(--ac)' : v.bd};border-radius:14px;padding:12px 8px;text-align:center;cursor:pointer;font-size:12.5px;font-weight:800;color:${v.tx}">${v.n}</div>`).join('')}</div>
                <div class="sl"><span>Стиль виджета и акцент</span></div>
                <div class="g5" style="margin-bottom:8px">${Object.entries(WSTYLES).map(([k, v]) => `<button class="b2" data-ws="${k}" style="padding:8px 2px;font-size:10px;${CFG.wStyle === k ? 'border-color:var(--ac);color:var(--ac)' : ''}">${v}</button>`).join('')}</div>
                <div class="cd sp-glass bet" style="padding:10px 14px">${ACS.map(c => `<span data-ac="${c}" style="width:28px;height:28px;border-radius:50%;background:${c};cursor:pointer;border:3px solid ${CFG.ac === c ? 'var(--tx)' : 'transparent'}"></span>`).join('')}</div>
                <div class="cd sp-glass bet" style="padding:10px 14px"><span style="font-size:13px;font-weight:700">Урок / Звонки</span><div class="row" style="gap:6px"><button class="b2" id="d40" style="${CFG.dur === 40 ? 'border-color:var(--ac);color:var(--ac)' : ''}">40м</button><button class="b2" id="d45" style="${CFG.dur !== 40 ? 'border-color:var(--ac);color:var(--ac)' : ''}">45м</button><button class="b2" id="sbel">Звонки</button></div></div>
                <div class="cd sp-glass" style="padding:2px 14px">${sw('snt', 'Таймер урока в шторке', CFG.notif)}${sw('ssn', 'Звуки', CFG.snd)}${sw('shp', 'Вибрация', CFG.hap)}${sw('sw-av', 'Средний балл на виджете', CFG.wAvg)}</div>
                <div class="g2" style="margin-bottom:8px"><button class="b2" id="sguide">✨ Гид и что нового</button><button class="b2" id="sbkp">📦 Бэкап данных</button></div>
                <div class="g2"><label class="b2" style="text-align:center;cursor:pointer">🖼 Свой фон<input type="file" id="bgf" accept="image/*" style="display:none"></label><button class="b2" id="swb">🌐 Открыть сайт</button></div>`);
            $('sx').onclick = clSh; $('sbel').onclick = openBellsEditor; $('sbkp').onclick = openBackup;
            $('sguide').onclick = () => showChangelog(true);
            $('swb').onclick = () => openWeb(isOffline() ? 'https://www.bilimclass.kz/2026/summary-estimates?type=current' : null, 'w');
            $('spin').onclick = () => { updLive(true); hasW ? toast('Виджет обновлён') : window.BilimNative?.addWidget?.(); };
            $('sh').querySelectorAll('[data-bg]').forEach(e => e.onclick = () => {
                CFG.bg = e.dataset.bg; CFG.ac = BGS[CFG.bg].defAc; bgData = ''; setBg(''); svCfg(); applyStyle(); updLive(true); openSet(); render();
            });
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
            bS('snt', () => CFG.notif = !CFG.notif); bS('ssn', () => CFG.snd = !CFG.snd); bS('shp', () => CFG.hap = !CFG.hap); bS('sw-av', () => CFG.wAvg = !CFG.wAvg);
        }
        $('bc').onclick = openSet;

        function drawHw() {
            const box = $('hwbox'), hw = LS('bos_hw9', []);
            if (!box) return;
            box.innerHTML = hw.map((h, i) => `<div class="bet" style="padding:9px 0;border-bottom:1px solid var(--bd)"><div data-ht="${i}" style="flex:1;cursor:pointer;opacity:${h.d ? .45 : 1};font-size:13px;font-weight:600;text-decoration:${h.d ? 'line-through' : 'none'}">${h.d ? '✓ ' : ''}${h.due ? `<span class="tg" style="color:var(--ac)">${esc(h.due)}</span> ` : ''}${h.s ? `<span class="tg">${esc(h.s)}</span> ` : ''}${esc(h.t)}</div><button data-hd="${i}" style="background:0;border:0;color:var(--mu)">✕</button></div>`).join('') || '<div style="font-size:12px;color:var(--mu)">Заданий нет</div>';
            box.querySelectorAll('[data-ht]').forEach(e => e.onclick = () => { hw[+e.dataset.ht].d = !hw[+e.dataset.ht].d; SS('bos_hw9', hw); drawHw(); updLive(false); });
            box.querySelectorAll('[data-hd]').forEach(e => e.onclick = () => { hw.splice(+e.dataset.hd, 1); SS('bos_hw9', hw); drawHw(); updLive(false); });
        }

        function drawGradesList(list) {
            const box = $('g-list'); if (!box) return;
            const ql = gQ.trim().toLowerCase();
            let arr = [...list].filter(s => !ql || s.name.toLowerCase().includes(ql));
            if (gF === 'n5') arr = arr.filter(s => s.to5 <= 5);
            else if (gF === 'low') arr = arr.filter(s => s.mk && s.mk < 5);
            else if (gF === 'top') arr = arr.filter(s => s.mk === 5);
            arr.sort((a, b) => a.to5 - b.to5 || (b.pct ?? -1) - (a.pct ?? -1));
            box.innerHTML = arr.map(s => `<div class="cd sp-glass sp-tap" data-si="${s.id}" style="cursor:pointer">
                <div class="bet">
                    <div style="flex:1;min-width:0">
                        <div style="font-size:15px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(s.name)}</div>
                        <div style="margin-top:3px"><span class="tg">${s.pct != null ? s.pct.toFixed(1) + '%' : 'Нет баллов'}</span><span class="tg">БЖБ ${s.sor.length} • ТЖБ ${s.soch.length}</span>${s.to5 <= 5 ? `<span class="tg" style="color:var(--gr)">-${s.to5}% до 5</span>` : ''}</div>
                    </div>
                    <div class="pill" style="background:${s.mk ? mkBg(s.mk) : 'var(--s2);color:var(--mu)'}">${s.mk || '—'}</div>
                </div>
                ${s.pct != null ? `<div class="br"><i style="width:${Math.min(100, s.pct)}%;background:linear-gradient(90deg,${sCol(s.name)},var(--ac))"></i></div>` : ''}
            </div>`).join('') || '<div class="cd sp-glass" style="font-size:12.5px;color:var(--mu)">Ничего не найдено</div>';
            box.querySelectorAll('[data-si]').forEach(e => e.onclick = () => { const f = list.find(x => x.id === e.dataset.si); if (f) openSubj(f); });
        }

        function render() {
            const scTop = $('mn').scrollTop;
            root.querySelectorAll('#qb button').forEach(b => b.classList.toggle('on', b.dataset.q === sQ));
            const { list, all } = getGrades(sQ), grd = list.filter(s => s.pct != null);
            const avgNum = grd.length ? grd.reduce((a, b) => a + b.pct, 0) / grd.length : 0;
            const avg = grd.length ? avgNum.toFixed(1) + '%' : '—';
            const gpa = grd.length ? (grd.reduce((a, b) => a + (b.mk || 0), 0) / grd.length).toFixed(2) : '—';
            const c5 = grd.filter(s => s.mk === 5).length, c4 = grd.filter(s => s.mk === 4).length, c3 = grd.filter(s => s.mk === 3).length, c2 = grd.filter(s => s.mk === 2).length;
            lastSt = { avg, c5, c4, gpa };

            if (tab === 'home') {
                const lv = getLive(), qM = sQ === 'all' ? all : all.filter(m => m.q === +sQ), noM = !Object.keys(window.__bosS.mk || {}).length;
                const near5 = list.filter(s => s.to5 <= 5).sort((a, b) => a.to5 - b.to5).slice(0, 3);
                const hwOpen = LS('bos_hw9', []).filter(x => !x.d).length;
                const p = getPet();
                const petIcon = p.h < 35 ? '😿' : p.lv >= 10 ? '🐉' : p.lv >= 6 ? '🐺' : p.lv >= 3 ? '🦊' : '🐣';

                let tileMain = '';
                if (hDay === 'tom') {
                    tileMain = lv.nls.length
                        ? `<div style="margin-top:6px;display:flex;flex-direction:column;gap:4px">${lv.nls.slice(0, 4).map((x, i) => `<div class="bet" style="font-size:12px"><span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis"><b>${i + 1}.</b> ${esc(x.nm)}</span><span style="color:var(--mu);font-size:11px">${x.st}</span></div>`).join('')}${lv.nls.length > 4 ? `<div style="font-size:10.5px;color:var(--ac)">+ ещё ${lv.nls.length - 4} ур.</div>` : ''}</div>`
                        : `<div style="font-size:12.5px;color:var(--mu);margin-top:10px">На ${DAYS[lv.nd]} уроков нет</div>`;
                } else if (lv.m === 'now') {
                    tileMain = `<div style="margin-top:6px">
                        <div style="font-size:11px;font-weight:800;color:var(--gr)">ИДЁТ • ОСТ. ${lv.lf} МИН</div>
                        <div style="font-size:17px;font-weight:900;line-height:1.2;margin:3px 0">${esc(lv.l.nm)}</div>
                        <div style="font-size:11px;color:var(--mu)">${lv.l.st}–${lv.l.en}${lv.l.rm ? ' • Каб. ' + esc(lv.l.rm) : ''}</div>
                        <div class="br"><i style="width:${lv.pc}%;background:linear-gradient(90deg,var(--gr),var(--ac))"></i></div>
                        ${lv.nxt ? `<div style="font-size:10.5px;color:var(--mu);margin-top:8px;border-top:1px solid var(--bd);padding-top:6px">Далее: <b style="color:var(--tx)">${esc(lv.nxt.nm)}</b> (${lv.nxt.st})</div>` : ''}
                    </div>`;
                } else if (lv.m === 'wait') {
                    tileMain = `<div style="margin-top:6px">
                        <div style="font-size:11px;font-weight:800;color:var(--ac)">${lv.f ? 'ДО УРОКА' : 'ПЕРЕМЕНА'} • ${lv.lf} МИН</div>
                        <div style="font-size:17px;font-weight:900;line-height:1.2;margin:3px 0">${esc(lv.l.nm)}</div>
                        <div style="font-size:11px;color:var(--mu)">Начало в ${lv.l.st}${lv.l.rm ? ' • Каб. ' + esc(lv.l.rm) : ''}</div>
                    </div>`;
                } else {
                    tileMain = lv.tls.length
                        ? `<div style="margin-top:10px"><div style="font-size:14px;font-weight:900;color:var(--gr)">Уроки завершены 🎉</div><div style="font-size:11px;color:var(--mu);margin-top:3px">Нажми чтобы открыть расписание</div></div>`
                        : `<div style="margin-top:10px"><div style="font-size:13.5px;font-weight:800">Нет расписания</div><div style="font-size:11px;color:var(--ac);margin-top:3px">Нажми чтобы загрузить →</div></div>`;
                }

                $('p-home').innerHTML = `${isOffline() ? `<div class="cd sp-glass" style="border-color:var(--or);font-size:12px;font-weight:800;color:var(--or)">Оффлайн-режим • Показан локальный кэш</div>` : ''}
                    ${noM && !isOffline() ? `<div class="cd sp-hero1"><div style="font-size:14px;font-weight:900;margin-bottom:8px">Загрузи оценки с BilimClass</div><button class="bt" id="hgm">Открыть оценки на сайте</button></div>` : ''}
                    <div class="bento-grid">
                        <div class="btile tall sp-hero1 sp-tap" id="hsc" style="cursor:pointer">
                            <div>
                                <div class="b-lbl"><span>РАСПИСАНИЕ</span><span style="color:var(--ac)">${hDay === 'today' ? DAYS[lv.dw] : DAYS[lv.nd]}</span></div>
                                ${tileMain}
                            </div>
                            <div class="sg" id="h-sw" style="margin-top:10px"><button class="${hDay === 'today' ? 'on' : ''}" id="htod">Сегодня</button><button class="${hDay === 'tom' ? 'on' : ''}" id="htom">Далее</button></div>
                        </div>
                        <div class="btile sp-hero2 sp-tap" id="hb-gpa" style="cursor:pointer">
                            <div class="b-lbl"><span>GPA ${gpa}</span></div>
                            <div class="bet" style="margin-top:4px">
                                ${donutSvg(c5, c4, c3, c2, grd.length ? Math.round(avgNum) + '%' : '—')}
                                <div style="font-size:11px;font-weight:700;line-height:1.45">
                                    <div><i class="dot" style="background:#10B981"></i>5: <b>${c5}</b></div>
                                    <div><i class="dot" style="background:#3B82F6"></i>4: <b>${c4}</b></div>
                                    <div><i class="dot" style="background:#F59E0B"></i>3: <b>${c3}</b></div>
                                </div>
                            </div>
                        </div>
                        <div class="btile sp-glass sp-tap" id="hb-foc" style="cursor:pointer">
                            <div class="b-lbl"><span>ФОКУС</span><span>⏱</span></div>
                            <div style="margin-top:6px">
                                <div style="font-size:18px;font-weight:900;color:${focRun ? 'var(--or)' : 'var(--tx)'}">${focRun ? fmtSec(focLeft) : '25:00'}</div>
                                <div style="font-size:10.5px;color:var(--mu)">${focRun ? 'Идёт сессия...' : '+15 🪙 за сессию'}</div>
                            </div>
                        </div>
                    </div>
                    <div class="g2" style="margin-bottom:10px">
                        <div class="btile sp-glass sp-tap" id="hb-hw" style="cursor:pointer">
                            <div class="b-lbl"><span>ДОМАШКА</span><span>📝</span></div>
                            <div style="font-size:15px;font-weight:900;margin-top:6px;color:${hwOpen ? 'var(--or)' : 'var(--gr)'}">${hwOpen ? hwOpen + ' активных' : 'Всё сделано ✓'}</div>
                        </div>
                        <div class="btile sp-glass sp-tap" id="hb-pet" style="cursor:pointer">
                            <div class="b-lbl"><span>ПИТОМЕЦ</span><span style="color:var(--or)">🪙 ${p.c}</span></div>
                            <div style="font-size:15px;font-weight:900;margin-top:6px">${petIcon} ${esc(p.n)} <small style="color:var(--mu);font-weight:700">Lv.${p.lv}</small></div>
                        </div>
                    </div>
                    ${near5.length ? `<div class="sl"><span>Почти пятёрка (≤5%)</span></div>` + near5.map(s => `<div class="cd sp-glass sp-tap bet" data-n5="${s.id}" style="padding:11px 14px;border-left:4px solid var(--gr);cursor:pointer"><div><div style="font-size:13.5px;font-weight:800">${esc(s.name)}</div><div style="font-size:11px;color:var(--mu)">${s.pct.toFixed(1)}% • не хватает ${s.to5}%</div></div><span class="tg" style="color:var(--gr)">Симулятор →</span></div>`).join('') : ''}
                    <div class="sl"><span>Последние оценки</span></div>
                    ${qM.slice(0, 6).map(r => `<div class="cd sp-glass bet" style="padding:11px 14px"><div><div style="font-size:13.5px;font-weight:700">${esc(r.sn)}</div><div style="font-size:11px;color:var(--mu)">${r.t === 'fo' ? 'ФО' : r.t === 'sor' ? 'БЖБ' : 'ТЖБ'} • ${r.d}</div></div><b style="color:${gCol(r.m, r.mx)};font-size:13.5px">${r.m}/${r.mx}</b></div>`).join('') || '<div class="cd sp-glass" style="font-size:12.5px;color:var(--mu)">Оценок пока нет</div>'}`;

                if ($('hgm')) $('hgm').onclick = () => openWeb(base() + '/summary-estimates?type=current', 'm');
                $('hb-gpa').onclick = () => goTab('grades');
                $('hb-foc').onclick = openFocus;
                $('hb-hw').onclick = () => goTab('sched');
                $('hb-pet').onclick = () => goTab('pet');
                $('htod').onclick = e => { e.stopPropagation(); hDay = 'today'; render(); };
                $('htom').onclick = e => { e.stopPropagation(); hDay = 'tom'; render(); };
                $('hsc').onclick = e => { if (e.target.closest('#h-sw')) return; if (!lv.tls.length && !lv.nls.length) openWeb(base() + '/diary', 'l'); else goTab('sched'); };
                $('p-home').querySelectorAll('[data-n5]').forEach(e => e.onclick = () => { const f = list.find(x => x.id === e.dataset.n5); if (f) openSubj(f); });
            }

            if (tab === 'sched') {
                const dL = lsOf(sD), lv = getLive(), curSh = SHIFTS[CFG.shift] || SHIFTS.s2_1400;
                $('p-sched').innerHTML = `<div class="cd sp-hero1 bet" style="padding:11px 14px">
                        <b id="ssh" style="font-size:13px;color:var(--ac);cursor:pointer;white-space:nowrap">${curSh.n} ▾</b>
                        <div class="row" style="gap:5px"><button class="b2" id="sad" style="padding:8px 9px">+ Урок</button><button class="b2" id="slog" style="padding:8px 9px;color:var(--mu)">Лог</button><button class="b2" id="sre" style="padding:8px 10px;color:var(--ac)">Загрузить</button></div>
                    </div>
                    <div class="sg" style="margin-bottom:10px">${[1, 2, 3, 4, 5, 6].map(d => `<button class="${sD == d ? 'on' : ''}" data-d="${d}">${DAYS[d]}</button>`).join('')}</div>
                    ${dL.map((l, i) => {
                        const isNow = (lv.m === 'now' && String(lv.dw) === sD && lv.l.st === l.st);
                        return `<div class="cd sp-glass sp-tap row" data-li="${i}" style="border-left:4px solid ${isNow ? 'var(--gr)' : sCol(l.nm)};cursor:pointer">
                            <div style="width:46px;text-align:center"><div style="font-size:13px;font-weight:800;color:${isNow ? 'var(--gr)' : 'var(--tx)'}">${l.st}</div><div style="font-size:10px;color:var(--mu)">${l.en}</div></div>
                            <div style="flex:1;min-width:0"><div style="font-size:14px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${i + 1}. ${esc(l.nm)}</div><div style="font-size:11px;color:var(--mu)">${l.rm ? 'Каб. ' + esc(l.rm) : CFG.dur + ' мин'}</div></div>
                        </div>`;
                    }).join('') || `<div class="cd sp-glass" style="text-align:center;padding:18px"><div style="font-size:13.5px;font-weight:800;margin-bottom:8px">На ${DAYS[+sD]} уроков нет</div><button class="bt" id="sca">Загрузить из дневника</button></div>`}
                    <div class="sl"><span>Домашка</span></div>
                    <div class="cd sp-glass">
                        <div class="g2" style="margin-bottom:7px">
                            ${list.length ? `<select class="ip" id="hws"><option value="">Без предмета</option>${list.map(x => `<option value="${esc(x.name)}">${esc(x.name)}</option>`).join('')}</select>` : '<div></div>'}
                            <select class="ip" id="hwd"><option value="Завтра">На завтра</option><option value="Сегодня">На сегодня</option><option value="Неделя">На неделю</option><option value="">Без срока</option></select>
                        </div>
                        <div class="row" style="gap:7px;margin-bottom:8px"><input class="ip" id="hwi" placeholder="Записать ДЗ..."><button class="bt" id="hwa" style="width:52px">+</button></div><div id="hwbox"></div>
                    </div>`;
                drawHw();
                $('ssh').onclick = () => { const ks = Object.keys(SHIFTS); CFG.shift = ks[(ks.indexOf(CFG.shift || 's2_1400') + 1) % ks.length]; svCfg(); applyShiftAll(); toast('Смена: ' + SHIFTS[CFG.shift].n); render(); updLive(true); };
                $('sad').onclick = () => openLessonForm(list, null);
                $('slog').onclick = () => {
                    const logs = window.__bosLog || [];
                    opSh(`<div class="bet" style="margin-bottom:10px"><b style="font-size:18px">Лог парсера (${countLessons()} ур.)</b><button class="cb sp-glass" id="lx">✕</button></div>
                        <div class="cd sp-glass" style="font-size:11.5px;max-height:45vh;overflow-y:auto">${logs.map(x => `<div style="padding:5px 0;border-bottom:1px solid var(--bd)"><b>[${x.t}]</b> ${esc(x.info)}<br><span style="color:var(--mu)">${esc(x.u)}</span></div>`).join('') || 'Пока пусто — нажми «Загрузить»'}</div>
                        <div class="g2"><button class="b2" id="lclr" style="color:var(--rd)">Очистить уроки</button><button class="bt" id="lrep">Повторить запрос</button></div>`);
                    $('lx').onclick = clSh;
                    $('lclr').onclick = () => { window.__bosS.tt = {}; SS('bos_v21', window.__bosS); clSh(); render(); updLive(true); toast('Очищено'); };
                    $('lrep').onclick = async () => { const c = await window.__bosReplayPerf?.(); toast(`Повторено запросов: ${c}`); clSh(); render(); };
                };
                $('sre').onclick = () => openWeb(base() + '/diary', 'l');
                if ($('sca')) $('sca').onclick = () => openWeb(base() + '/diary', 'l');
                $('p-sched').querySelectorAll('[data-d]').forEach(b => b.onclick = () => { sD = b.dataset.d; render(); });
                $('p-sched').querySelectorAll('[data-li]').forEach(e => e.onclick = () => {
                    const l = dL[+e.dataset.li];
                    opSh(`<div style="font-size:18px;font-weight:900;margin-bottom:4px">${esc(l.nm)}</div><div style="font-size:12px;color:var(--mu);margin-bottom:12px">${DAYS[+sD]} • ${l.st}–${l.en}</div>
                        <div class="g2"><button class="bt" id="led">Изменить</button><button class="b2" id="ldl" style="color:var(--rd)">Удалить</button></div>`);
                    $('led').onclick = () => openLessonForm(list, l);
                    $('ldl').onclick = () => { delete window.__bosS.tt[sD][l.st]; SS('bos_v21', window.__bosS); clSh(); render(); updLive(true); };
                });
                const addHw = () => {
                    const inp = $('hwi'), v = inp.value.trim(); if (!v) return;
                    const hw = LS('bos_hw9', []); hw.unshift({ t: v, s: $('hws')?.value || '', due: $('hwd')?.value || '', d: false }); SS('bos_hw9', hw);
                    inp.value = ''; drawHw(); updLive(false); inp.focus();
                };
                $('hwa').onclick = addHw; $('hwi').onkeydown = e => { if (e.key === 'Enter') addHw(); };
            }

            if (tab === 'grades') {
                if (!$('gq')) {
                    $('p-grades').innerHTML = `<input class="ip" id="gq" value="${esc(gQ)}" placeholder="Поиск предмета..." style="margin-bottom:8px">
                        <div class="chips" id="g-flt"><button class="chip on" data-f="all">Все</button><button class="chip" data-f="n5">Почти 5</button><button class="chip" data-f="low">Ниже 5</button><button class="chip" data-f="top">Пятёрки</button></div>
                        <div id="g-list"></div>`;
                    $('gq').oninput = e => { gQ = e.target.value; drawGradesList(getGrades(sQ).list); };
                    $('g-flt').querySelectorAll('[data-f]').forEach(b => b.onclick = () => {
                        gF = b.dataset.f; hap('tick');
                        $('g-flt').querySelectorAll('[data-f]').forEach(x => x.classList.toggle('on', x.dataset.f === gF));
                        drawGradesList(getGrades(sQ).list);
                    });
                }
                drawGradesList(list);
            }

            if (tab === 'pet') {
                const p = getPet(), nx = p.lv * 100, canDaily = p.daily !== tKey();
                const evoName = SPRITES[p.lv >= 10 ? 3 : p.lv >= 6 ? 2 : p.lv >= 3 ? 1 : 0].name;
                const feed = (k, hA, xA) => {
                    if (!p.tr[k]) { toast('Получай 10-ки и БЖБ для угощений!'); return; }
                    p.tr[k]--; p.h = Math.min(100, p.h + hA); p.xp += xA; p.lastT = Date.now(); petJump = 10;
                    for (let i = 0; i < 4; i++) petHearts.push({ x: 30 + Math.random() * 60, y: 45 + Math.random() * 20, a: 1 });
                    while (p.xp >= p.lv * 100) { p.xp -= p.lv * 100; p.lv++; toast(`Эволюция / Уровень ${p.lv}! 🎉`); }
                    playSnd('coin'); hap('ok'); SS('bos_pet21', p); render();
                };
                const shop = [{ id: 'v', n: 'Очки', c: 30 }, { id: 'cap', n: 'Кепка', c: 35 }, { id: 'h', n: 'Уши', c: 45 }, { id: 'c', n: 'Корона', c: 60 }, { id: 'bolt', n: 'Искры', c: 80 }];
                $('p-pet').innerHTML = `<div class="cd sp-hero2" style="text-align:center">
                        <div class="bet" style="font-size:12px;font-weight:800;margin-bottom:4px"><span>LVL ${p.lv} • ${evoName} • ⏱ ${p.foc || 0}</span><span style="color:var(--or)">🪙 ${p.c}</span></div>
                        <div class="pet-stage" id="pet-tap"><canvas id="pet-cv" width="120" height="120"></canvas></div>
                        <div id="pnm" style="font-size:19px;font-weight:900;margin-bottom:4px;cursor:pointer">${esc(p.n)} ✎</div>
                        <div style="font-size:11.5px;color:var(--mu)">Сытость ${p.h}% • XP ${p.xp}/${nx}</div>
                        <div class="br"><i style="width:${p.h}%;background:linear-gradient(90deg,var(--gr),var(--ac))"></i></div>
                    </div>
                    <button class="bt" id="pdaily" style="margin-bottom:10px;${canDaily ? '' : 'opacity:.48'}">${canDaily ? 'Забрать бонус (+20 🪙 и Крекер)' : 'Бонус на сегодня взят ✓'}</button>
                    <div class="sl"><span>Покормить (награды за 10 / БЖБ / ТЖБ)</span></div>
                    <div class="g3" style="margin-bottom:10px"><button class="b2" id="fk">Крекер ×${p.tr.k}</button><button class="b2" id="fb">Кость ×${p.tr.b}</button><button class="b2" id="fs">Стейк ×${p.tr.s}</button></div>
                    <div class="sl"><span>Пиксельный гардероб</span></div>
                    <div class="g3">${shop.map(it => {
                        const own = p.owned.includes(it.id), eq = p.g === it.id;
                        return `<button class="b2" data-gr="${it.id}" data-cost="${it.c}" style="${eq ? 'border-color:var(--ac);color:var(--ac)' : ''}">${it.n}<br><small style="color:var(--mu)">${eq ? 'Надето' : own ? 'Надеть' : it.c + ' 🪙'}</small></button>`;
                    }).join('')}</div>`;
                startPetCanvas(p);
                $('pet-tap').onclick = () => {
                    petJump = 10; hap('tick'); playSnd('click');
                    for (let i = 0; i < 3; i++) petHearts.push({ x: 32 + Math.random() * 56, y: 40 + Math.random() * 25, a: 1 });
                };
                $('pnm').onclick = () => {
                    opSh(`<b style="font-size:18px">Имя питомца</b><input class="ip" id="pni" value="${esc(p.n)}" style="margin:10px 0"><button class="bt" id="pns">Сохранить</button>`);
                    $('pns').onclick = () => { const v = $('pni').value.trim(); if (v) { p.n = v; SS('bos_pet21', p); clSh(); render(); } };
                };
                $('fk').onclick = () => feed('k', 15, 20); $('fb').onclick = () => feed('b', 30, 45); $('fs').onclick = () => feed('s', 50, 85);
                $('pdaily').onclick = () => { if (!canDaily) return; p.daily = tKey(); p.c += 20; p.tr.k++; playSnd('coin'); hap('ok'); SS('bos_pet21', p); toast('+20 🪙 и Крекер'); render(); };
                $('p-pet').querySelectorAll('[data-gr]').forEach(b => b.onclick = () => {
                    const g = b.dataset.gr, c = +b.dataset.cost;
                    if (p.g === g) { p.g = 'auto'; SS('bos_pet21', p); render(); return; }
                    if (!p.owned.includes(g)) { if (p.c < c) { toast('Мало монет'); return; } p.c -= c; p.owned.push(g); playSnd('coin'); }
                    p.g = g; SS('bos_pet21', p); toast('Надето ✓'); render();
                });
            }
            $('mn').scrollTop = scTop;
            updLive(false);
        }

        window.__bosData = (gm, gl, gc) => {
            updFab();
            if (gc > 0) { playSnd('coin'); toast(`Награда за оценки: +${gc} 🪙!`); }
            if (gm || gl) render();
        };
        render();
        if (!app.classList.contains('min')) {
            if (LS('bos_ver21', '') !== VER) showChangelog(false);
            else askShiftIfNeeded();
        }
        window.__bosIvs.push(setInterval(() => updLive(false), 15000));
    }

    if (document.body) mount();
    else window.addEventListener('DOMContentLoaded', mount, { once: true });
})();
