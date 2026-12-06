(function () {
    'use strict';

    // =========================================================================
    // 1. ПЕРЕХВАТ И КЭШИРОВАНИЕ ДАННЫХ БИЛИМКЛАССА (старт до загрузки DOM)
    // =========================================================================
    if (!window.__bosHookedV6) {
        window.__bosHookedV6 = true;
        window.__bosAuth = null;

        try {
            window.__bosStore = JSON.parse(localStorage.getItem('bos_store_v6') || '{"subjects":{},"marks":{},"timetable":{},"diaryHw":{},"urls":[],"updatedAt":0}');
        } catch (e) {
            window.__bosStore = { subjects: {}, marks: {}, timetable: {}, diaryHw: {}, urls: [], updatedAt: 0 };
        }
        if (!window.__bosStore.timetable) window.__bosStore.timetable = {};
        if (!window.__bosStore.diaryHw) window.__bosStore.diaryHw = {};

        let saveTimer = null;
        let pendingNotify = false;

        function scheduleSave(gotMarks) {
            if (gotMarks) pendingNotify = true;
            clearTimeout(saveTimer);
            saveTimer = setTimeout(() => {
                window.__bosStore.updatedAt = Date.now();
                try { localStorage.setItem('bos_store_v6', JSON.stringify(window.__bosStore)); } catch (e) {}
                const notify = pendingNotify;
                pendingNotify = false;
                if (window.__bosOnData) window.__bosOnData(notify);
            }, 140);
        }

        function addMinutesToTime(hhmm, mins) {
            const parts = String(hhmm || '08:30').split(':');
            const h = parseInt(parts[0], 10) || 0;
            const m = parseInt(parts[1], 10) || 0;
            const total = h * 60 + m + mins;
            const nh = String(Math.floor(total / 60) % 24).padStart(2, '0');
            const nm = String(total % 60).padStart(2, '0');
            return nh + ':' + nm;
        }

        function dateDDMMYYYYtoDow(ddmmyyyy) {
            const p = String(ddmmyyyy || '').split('.');
            if (p.length !== 3) return -1;
            const dt = new Date(Date.UTC(Number(p[2]), Number(p[1]) - 1, Number(p[0]), 12, 0, 0));
            return isNaN(dt.getTime()) ? -1 : dt.getUTCDay();
        }

        function ingest(url, data) {
            if (!data || typeof data !== 'object') return;
            let changed = false;
            let gotMarks = false;

            if ((url.includes('/diary/quarter') || url.includes('/diary?')) && !window.__bosStore.urls.includes(url)) {
                window.__bosStore.urls.push(url);
                if (window.__bosStore.urls.length > 30) window.__bosStore.urls.shift();
            }

            // A. Сетка предметов, СОР/СОЧ и автоматическое построение расписания из /diary/quarter
            if (url.includes('/diary/quarter') && Array.isArray(data.data)) {
                data.data.forEach(item => {
                    if (!item || !item.subjectId) return;
                    const id = String(item.subjectId);
                    const sName = item.subjectName || ('Предмет ' + id);
                    const prev = window.__bosStore.subjects[id] || { sorList: [], sochList: [] };
                    const sorList = [];
                    const sochList = [];

                    if (Array.isArray(item.schedules)) {
                        item.schedules.forEach(sc => {
                            if (sc.type === 'sor' && sc.markMax) {
                                sorList.push({ uuid: sc.uuid || '', date: sc.date || '', max: Number(sc.markMax) });
                            }
                            if (sc.type === 'soch' && sc.markMax) {
                                sochList.push({ uuid: sc.uuid || '', date: sc.date || '', max: Number(sc.markMax) });
                            }
                            // Извлекаем постоянное недельное расписание по дням недели и времени начала
                            if (sc.date && sc.timeStart) {
                                const dow = dateDDMMYYYYtoDow(sc.date);
                                const start = String(sc.timeStart).slice(0, 5);
                                if (dow >= 1 && dow <= 6 && start) {
                                    if (!window.__bosStore.timetable[dow]) window.__bosStore.timetable[dow] = {};
                                    const key = start + '_' + id;
                                    window.__bosStore.timetable[dow][key] = {
                                        start: start,
                                        end: addMinutesToTime(start, 45),
                                        subjectId: id,
                                        subjectName: sName,
                                        room: (window.__bosStore.timetable[dow][key] && window.__bosStore.timetable[dow][key].room) || ''
                                    };
                                }
                            }
                        });
                    }

                    window.__bosStore.subjects[id] = {
                        id: id,
                        name: sName,
                        finalScore: item.finalScore || prev.finalScore || '',
                        periodType: item.periodType || prev.periodType || 'quarter',
                        scoreType: item.scoreType || prev.scoreType || 'mark',
                        sorList: sorList.length ? sorList : prev.sorList,
                        sochList: sochList.length ? sochList : prev.sochList
                    };
                    changed = true;
                });
            }

            // B. Список предметов из /subjects
            if (url.includes('/subjects') && Array.isArray(data.data)) {
                data.data.forEach(item => {
                    const id = String(item.subjectId || item.id || '');
                    const name = item.subjectName || item.name || '';
                    if (id && name) {
                        if (!window.__bosStore.subjects[id]) {
                            window.__bosStore.subjects[id] = {
                                id: id, name: name, finalScore: '',
                                periodType: 'quarter', scoreType: 'mark',
                                sorList: [], sochList: []
                            };
                            changed = true;
                        } else if (!window.__bosStore.subjects[id].name) {
                            window.__bosStore.subjects[id].name = name;
                            changed = true;
                        }
                    }
                });
            }

            // C. Оценки и посещаемость из /diary/quarter (словарь UUID -> объект)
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

            // D. Живой дневник (/diary?...) — кабинеты и ДЗ с сервера
            if (url.includes('/diary?') && data.data) {
                const walk = (node) => {
                    if (!node || typeof node !== 'object') return;
                    if (Array.isArray(node)) { node.forEach(walk); return; }
                    const sName = node.subjectName || (node.subject && node.subject.name);
                    const start = node.timeStart ? String(node.timeStart).slice(0, 5) : '';
                    const dtStr = node.date || '';
                    const room = node.cabinet || node.room || node.classroom || '';
                    const hw = node.homework || node.homeTask || node.task || '';
                    if (sName && dtStr) {
                        const dow = dtStr.includes('.') ? dateDDMMYYYYtoDow(dtStr) : new Date(dtStr).getUTCDay();
                        if (dow >= 1 && dow <= 6 && start) {
                            if (!window.__bosStore.timetable[dow]) window.__bosStore.timetable[dow] = {};
                            const sid = String(node.subjectId || sName);
                            const key = start + '_' + sid;
                            window.__bosStore.timetable[dow][key] = {
                                start: start,
                                end: node.timeEnd ? String(node.timeEnd).slice(0, 5) : addMinutesToTime(start, 45),
                                subjectId: sid,
                                subjectName: sName,
                                room: room || (window.__bosStore.timetable[dow][key] && window.__bosStore.timetable[dow][key].room) || ''
                            };
                            if (hw) {
                                window.__bosStore.diaryHw[dow + '_' + start] = String(hw);
                            }
                            changed = true;
                        }
                    }
                    Object.values(node).forEach(v => { if (typeof v === 'object') walk(v); });
                };
                walk(data.data);
            }

            if (changed) scheduleSave(gotMarks);
        }

        const origOpen = XMLHttpRequest.prototype.open;
        const origSetHeader = XMLHttpRequest.prototype.setRequestHeader;
        const origSend = XMLHttpRequest.prototype.send;

        XMLHttpRequest.prototype.open = function (method, url) {
            this.__bosUrl = String(url || '');
            return origOpen.apply(this, arguments);
        };
        XMLHttpRequest.prototype.setRequestHeader = function (k, v) {
            if (String(k).toLowerCase() === 'authorization' && v) {
                window.__bosAuth = String(v);
            }
            return origSetHeader.apply(this, arguments);
        };
        XMLHttpRequest.prototype.send = function () {
            this.addEventListener('load', function () {
                if (this.__bosUrl && this.__bosUrl.includes('bilimclass.kz')) {
                    try {
                        const json = JSON.parse(this.responseText);
                        ingest(this.__bosUrl, json);
                    } catch (e) {}
                }
            });
            return origSend.apply(this, arguments);
        };

        const origFetch = window.fetch;
        window.fetch = function (input, init) {
            const reqUrl = typeof input === 'string' ? input : (input && input.url ? input.url : '');
            return origFetch.apply(this, arguments).then(res => {
                if (reqUrl.includes('bilimclass.kz')) {
                    res.clone().json().then(json => ingest(reqUrl, json)).catch(() => {});
                }
                return res;
            });
        };
    }

    // =========================================================================
    // 2. ИНТЕРФЕЙС BILIMOS v5.0 (120 FPS UI, Расписание, Оценки, Питомец)
    // =========================================================================
    if (window.__bosMountedV6 || !document.body) return;
    window.__bosMountedV6 = true;

    let vp = document.querySelector('meta[name="viewport"]');
    if (!vp) {
        vp = document.createElement('meta');
        vp.name = 'viewport';
        document.head.appendChild(vp);
    }
    vp.content = 'width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no';

    function esc(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    const THEMES = {
        ios_dark: {
            name: 'iOS OLED', sub: 'Чистый чёрный', light: false,
            bg: '#000000', surface: '#121214', surface2: '#1C1C1F', surface3: '#2C2C30',
            dock: 'rgba(20, 20, 23, 0.94)', border: 'rgba(255, 255, 255, 0.09)',
            text: '#F5F5F7', muted: '#8E8E93',
            accent: '#0A84FF', accentSoft: 'rgba(10, 132, 255, 0.16)',
            green: '#30D158', orange: '#FF9F0A', red: '#FF453A',
            dotBg: 'rgba(255, 255, 255, 0.08)'
        },
        pixel_sage: {
            name: 'Pixel Sage', sub: 'Material You', light: false,
            bg: '#0D110E', surface: '#151B17', surface2: '#1E2621', surface3: '#29332D',
            dock: 'rgba(21, 27, 23, 0.95)', border: 'rgba(196, 238, 208, 0.10)',
            text: '#E6EFE8', muted: '#8F9E94',
            accent: '#8DD6A3', accentSoft: 'rgba(141, 214, 163, 0.16)',
            green: '#8DD6A3', orange: '#F2C17D', red: '#F28B82',
            dotBg: 'rgba(141, 214, 163, 0.12)'
        },
        pixel_slate: {
            name: 'Pixel Blue', sub: 'Material Slate', light: false,
            bg: '#0E1219', surface: '#161B25', surface2: '#1F2634', surface3: '#2A3346',
            dock: 'rgba(22, 27, 37, 0.95)', border: 'rgba(168, 199, 250, 0.10)',
            text: '#E8EDF7', muted: '#8D98AD',
            accent: '#A8C7FA', accentSoft: 'rgba(168, 199, 250, 0.16)',
            green: '#7BD88F', orange: '#F7C97E', red: '#F28B82',
            dotBg: 'rgba(168, 199, 250, 0.12)'
        },
        nothing: {
            name: 'Nothing Dot', sub: 'Монохром', light: false,
            bg: '#000000', surface: '#101010', surface2: '#191919', surface3: '#262626',
            dock: 'rgba(16, 16, 16, 0.96)', border: 'rgba(255, 255, 255, 0.12)',
            text: '#FFFFFF', muted: '#8A8A8A',
            accent: '#D71921', accentSoft: 'rgba(215, 25, 33, 0.18)',
            green: '#FFFFFF', orange: '#B8B8B8', red: '#D71921',
            dotBg: 'rgba(255, 255, 255, 0.14)'
        },
        ios_light: {
            name: 'iOS Light', sub: 'Дневная', light: true,
            bg: '#F2F2F7', surface: '#FFFFFF', surface2: '#EFEFF4', surface3: '#E5E5EA',
            dock: 'rgba(255, 255, 255, 0.95)', border: 'rgba(0, 0, 0, 0.08)',
            text: '#1C1C1E', muted: '#6E6E73',
            accent: '#007AFF', accentSoft: 'rgba(0, 122, 255, 0.12)',
            green: '#34C759', orange: '#FF9500', red: '#FF3B30',
            dotBg: 'rgba(0, 0, 0, 0.08)'
        }
    };

    const ICONS = {
        home: '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5L12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9.5"/></svg>',
        sched: '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="17" rx="3"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>',
        grades: '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="12" width="4" height="9" rx="1"/><rect x="10" y="7" width="4" height="14" rx="1"/><rect x="17" y="3" width="4" height="18" rx="1"/></svg>',
        pet: '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="4" r="2"/><circle cx="18" cy="8" r="2"/><circle cx="20" cy="16" r="2"/><path d="M9 10a5 5 0 0 1 5 5v3.5a3.5 3.5 0 0 1-6.84 1.045Q6.52 17.48 4.46 16.84A3.5 3.5 0 0 1 5.5 10Z"/></svg>',
        sync: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/></svg>',
        gear: '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09c-.66 0-1.25.4-1.51 1z"/></svg>',
        close: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>',
        chev: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>',
        plus: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
        check: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>',
        edit: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
        share: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><polyline points="16 6 12 2 8 6"/><line x1="12" y1="2" x2="12" y2="15"/></svg>'
    };

    // Пиксельный пёс с эволюцией по уровням и аксессуарами
    function renderPixelDogSVG(mood, level, gear, sizePx) {
        const sz = sizePx || 82;
        const h = Math.round(sz * 0.88);
        const isCyber = level >= 3;
        const isAlpha = level >= 6;

        let eyes = '<g class="dog-eyes"><rect x="5" y="4" width="1" height="2" fill="var(--bg)"/><rect x="10" y="4" width="1" height="2" fill="var(--bg)"/></g>';
        if (mood === 'happy' || mood === 'eating') {
            eyes = '<rect x="5" y="4" width="2" height="1" fill="var(--bg)"/><rect x="10" y="4" width="2" height="1" fill="var(--bg)"/>';
        } else if (mood === 'sleepy') {
            eyes = '<rect x="5" y="5" width="2" height="1" fill="var(--bg)"/><rect x="10" y="5" width="2" height="1" fill="var(--bg)"/>';
        }

        // Аксессуары (Визор на 3+ уровне или из магазина, Корона на 6+ уровне или из магазина)
        const visor = (gear === 'visor' || (isCyber && gear !== 'none'))
            ? '<rect x="4" y="4" width="8" height="2" fill="var(--accent)" opacity="0.92"/><rect x="5" y="4" width="2" height="1" fill="#ffffff" opacity="0.7"/>'
            : '';
        const crown = (gear === 'crown' || (isAlpha && gear !== 'none'))
            ? '<rect x="5" y="0" width="1" height="2" fill="var(--orange)"/><rect x="7" y="0" width="2" height="2" fill="var(--orange)"/><rect x="10" y="0" width="1" height="2" fill="var(--orange)"/>'
            : '';

        const blush = (mood === 'happy' || mood === 'eating')
            ? '<rect x="4" y="6" width="1" height="1" fill="var(--accent)"/><rect x="11" y="6" width="1" height="1" fill="var(--accent)"/>'
            : '';

        const mouth = mood === 'eating'
            ? '<rect x="7" y="6" width="2" height="2" fill="var(--accent)"/>'
            : '<rect x="7" y="6" width="2" height="1" fill="var(--bg)"/>';

        const collarColor = gear === 'gold_collar' ? 'var(--orange)' : 'var(--accent)';
        const studyLamp = mood === 'study'
            ? '<rect x="13" y="8" width="2" height="1" fill="var(--orange)"/><rect x="14" y="9" width="1" height="5" fill="var(--muted)"/><rect x="12" y="11" width="4" height="3" fill="var(--surface3)"/>'
            : '';
        const zzz = mood === 'sleepy'
            ? '<text x="13" y="3" fill="var(--muted)" font-size="3" font-family="monospace" font-weight="bold">z</text>'
            : '';

        return `
            <svg class="dog-svg mood-${mood}" width="${sz}" height="${h}" viewBox="0 0 16 14" shape-rendering="crispEdges">
                ${crown}
                <g class="dog-tail">
                    <rect x="1" y="6" width="1" height="2" fill="var(--text)"/>
                    <rect x="2" y="7" width="1" height="2" fill="var(--text)"/>
                </g>
                <rect x="3" y="1" width="2" height="3" fill="var(--text)"/>
                <rect x="11" y="1" width="2" height="3" fill="var(--text)"/>
                <rect x="4" y="2" width="1" height="1" fill="var(--accent)"/>
                <rect x="11" y="2" width="1" height="1" fill="var(--accent)"/>
                <rect x="4" y="2" width="8" height="6" fill="var(--text)"/>
                <rect x="3" y="3" width="10" height="4" fill="var(--text)"/>
                ${eyes}
                ${visor}
                ${blush}
                ${mouth}
                <rect x="4" y="8" width="8" height="1" fill="${collarColor}"/>
                <rect x="3" y="9" width="9" height="3" fill="var(--text)"/>
                <rect x="5" y="10" width="5" height="2" fill="var(--surface2)" opacity="0.25"/>
                <rect x="3" y="12" width="2" height="2" fill="var(--text)"/>
                <rect x="6" y="12" width="2" height="2" fill="var(--text)"/>
                <rect x="10" y="12" width="2" height="2" fill="var(--text)"/>
                ${studyLamp}
                ${zzz}
            </svg>
        `;
    }

    // =========================================================================
    // 3. СТИЛИ (GPU 120 FPS, без тяжёлых размытий при скролле)
    // =========================================================================
    const style = document.createElement('style');
    style.textContent = `
        :root {
            --bg: #000000;
            --surface: #121214;
            --surface2: #1C1C1F;
            --surface3: #2C2C30;
            --dock: rgba(20, 20, 23, 0.94);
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
            --ios: cubic-bezier(0.32, 0.72, 0, 1);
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
            transform: translate3d(0, 0, 0);
            transition: opacity 0.24s var(--ios), transform 0.28s var(--spring);
            will-change: transform, opacity;
        }
        #bos-app.minimized {
            opacity: 0;
            pointer-events: none;
            transform: translate3d(0, 16px, 0) scale(0.96);
        }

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
            box-shadow: 0 10px 28px rgba(0, 0, 0, 0.45);
            z-index: 2147483645;
            transform: translate3d(0, 0, 0);
        }
        #bos-fab-back.show { display: flex; animation: popIn 0.25s var(--spring); }
        #bos-fab-back:active { transform: scale(0.94); }
        .fab-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--accent); }

        .bos-header {
            padding: 14px 18px 10px;
            display: flex;
            justify-content: space-between;
            align-items: center;
            background: var(--bg);
            flex-shrink: 0;
        }
        .bos-h-title { font-size: 26px; font-weight: 800; letter-spacing: -0.035em; line-height: 1.1; user-select: none; }
        .bos-h-sub { font-size: 12px; color: var(--muted); font-weight: 500; margin-top: 2px; }
        .bos-h-btns { display: flex; gap: 8px; align-items: center; }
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
            transition: transform 0.14s var(--spring), background 0.14s;
        }
        .bos-circle-btn:active { transform: scale(0.9); background: var(--surface3); }
        .bos-circle-btn.spin svg { animation: spin360 0.75s linear infinite; }
        @keyframes spin360 { to { transform: rotate(360deg); } }

        .bos-main {
            flex: 1;
            overflow-y: auto;
            padding: 4px 16px 106px;
            -webkit-overflow-scrolling: touch;
            overscroll-behavior: contain;
        }
        .bos-page { display: none; }
        .bos-page.active { display: block; animation: pageIn 0.26s var(--spring); }
        @keyframes pageIn {
            from { opacity: 0; transform: translate3d(0, 10px, 0); }
            to { opacity: 1; transform: translate3d(0, 0, 0); }
        }
        @keyframes popIn {
            from { opacity: 0; transform: scale(0.9); }
            to { opacity: 1; transform: scale(1); }
        }

        .card {
            background: var(--surface);
            border: 1px solid var(--border);
            border-radius: 22px;
            padding: 15px 16px;
            margin-bottom: 11px;
            transition: transform 0.15s var(--spring), background 0.15s;
        }
        .card-tap:active { transform: scale(0.975); background: var(--surface2); }

        .sec-label {
            font-size: 13px;
            font-weight: 700;
            color: var(--muted);
            margin: 16px 6px 8px;
            display: flex;
            justify-content: space-between;
            align-items: center;
        }

        /* Виджет расписания на главной */
        .live-widget {
            background: var(--surface);
            border: 1px solid var(--border);
            border-radius: 24px;
            padding: 15px 16px;
            margin-bottom: 11px;
            position: relative;
            overflow: hidden;
        }
        .live-bar {
            height: 5px;
            background: var(--surface3);
            border-radius: 99px;
            overflow: hidden;
            margin: 10px 0 6px;
        }
        .live-bar-fill {
            height: 100%;
            background: var(--accent);
            border-radius: 99px;
            transition: width 0.4s var(--spring);
        }

        /* Bento */
        .bento { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 11px; }
        .bento .card { margin-bottom: 0; }

        /* Segmented Control */
        .seg-wrap { background: var(--surface2); border-radius: 14px; padding: 3px; display: flex; gap: 2px; margin-bottom: 11px; }
        .seg-btn {
            flex: 1; background: transparent; border: none; color: var(--muted);
            padding: 8px 4px; border-radius: 11px; font-size: 12px; font-weight: 700;
            transition: background 0.2s var(--spring), color 0.2s;
        }
        .seg-btn.active { background: var(--surface); color: var(--text); box-shadow: 0 2px 6px rgba(0, 0, 0, 0.16); }

        /* Пиксельный пёс */
        .pet-stage-big {
            background-color: var(--surface2);
            background-image: radial-gradient(var(--dot-bg) 1.3px, transparent 1.3px);
            background-size: 11px 11px;
            border-radius: 22px;
            padding: 20px 16px 16px;
            display: flex;
            flex-direction: column;
            align-items: center;
            position: relative;
            border: 1px solid var(--border);
            margin-bottom: 12px;
        }
        .pet-stage-big.room-cyber {
            background-image: linear-gradient(var(--dot-bg) 1px, transparent 1px), linear-gradient(90deg, var(--dot-bg) 1px, transparent 1px);
            background-size: 16px 16px;
        }
        .dog-svg { animation: dogIdle 2.2s ease-in-out infinite; transform-origin: bottom center; }
        .dog-svg.mood-happy { animation: dogBounce 0.65s var(--spring) infinite; }
        .dog-svg.mood-eating { animation: dogChomp 0.35s ease-in-out infinite; }
        .dog-svg.mood-sleepy { animation: dogSleep 3.4s ease-in-out infinite; }
        .dog-svg.mood-study { animation: dogIdle 3s ease-in-out infinite; }
        .dog-tail { transform-origin: 2px 8px; animation: tailWag 0.6s ease-in-out infinite alternate; }
        .dog-eyes { transform-origin: 8px 5px; animation: dogBlink 4.2s infinite; }
        @keyframes dogBlink { 0%, 94%, 100% { transform: scaleY(1); } 97% { transform: scaleY(0.15); } }
        @keyframes dogIdle { 0%, 100% { transform: translateY(0) scaleY(1); } 50% { transform: translateY(-2px) scaleY(1.03); } }
        @keyframes dogBounce { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-7px); } }
        @keyframes dogChomp { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.08, 0.94); } }
        @keyframes dogSleep { 0%, 100% { transform: scaleY(1); opacity: 0.9; } 50% { transform: scaleY(0.95); opacity: 0.78; } }
        @keyframes tailWag { from { transform: rotate(-10deg); } to { transform: rotate(16deg); } }

        .pet-float {
            position: absolute;
            top: 14px;
            right: 18px;
            font-size: 13px;
            font-weight: 800;
            color: var(--accent);
            pointer-events: none;
            animation: floatUp 0.95s var(--spring) forwards;
        }
        @keyframes floatUp {
            0% { opacity: 0; transform: translateY(8px) scale(0.85); }
            25% { opacity: 1; transform: translateY(0) scale(1.05); }
            100% { opacity: 0; transform: translateY(-24px) scale(0.95); }
        }

        .bar-track { height: 7px; background: var(--surface3); border-radius: 99px; overflow: hidden; margin-top: 6px; }
        .bar-fill { height: 100%; border-radius: 99px; transition: width 0.5s var(--spring); }

        .treat-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
        .treat-btn {
            background: var(--surface2);
            border: 1px solid var(--border);
            color: var(--text);
            border-radius: 16px;
            padding: 11px 9px;
            text-align: left;
            transition: transform 0.14s var(--spring), border-color 0.2s;
        }
        .treat-btn:active { transform: scale(0.95); }
        .treat-btn.has-stock { border-color: var(--accent); background: var(--accent-soft); }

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
            transition: transform 0.14s var(--spring), background 0.14s;
        }
        .subj-item:active { transform: scale(0.975); background: var(--surface2); }
        .micro-tag {
            display: inline-block;
            font-size: 11px;
            font-weight: 600;
            padding: 3px 8px;
            border-radius: 8px;
            background: var(--surface2);
            color: var(--muted);
            margin-right: 5px;
            margin-top: 2px;
        }

        /* Нижняя навигация (4 вкладки) */
        .bos-dock {
            position: fixed;
            bottom: 14px;
            left: 16px;
            right: 16px;
            background: var(--dock);
            border: 1px solid var(--border);
            border-radius: 28px;
            padding: 6px;
            display: grid;
            grid-template-columns: repeat(4, 1fr);
            gap: 4px;
            box-shadow: 0 12px 32px rgba(0, 0, 0, 0.32);
            z-index: 2147483642;
            transform: translate3d(0, 0, 0);
        }
        .bos-dock.cols-3 { grid-template-columns: repeat(3, 1fr); }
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
            transition: background 0.2s var(--spring), color 0.2s, transform 0.14s;
        }
        .dock-btn.active { background: var(--accent-soft); color: var(--accent); }
        .dock-btn:active { transform: scale(0.92); }

        /* Модальная шторка */
        #bos-sheet-bg {
            display: none;
            position: fixed;
            inset: 0;
            background: rgba(0, 0, 0, 0.62);
            z-index: 2147483646;
            align-items: flex-end;
        }
        #bos-sheet-bg.open { display: flex; animation: fadeBg 0.2s ease; }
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
            animation: sheetUp 0.3s var(--ios);
            transform: translate3d(0, 0, 0);
        }
        @keyframes sheetUp { from { transform: translate3d(0, 100%, 0); } to { transform: translate3d(0, 0, 0); } }
        .sheet-handle { width: 38px; height: 4px; border-radius: 99px; background: var(--surface3); margin: 0 auto 14px; }

        .btn-primary {
            width: 100%;
            background: var(--accent);
            color: #fff;
            border: none;
            padding: 13px 16px;
            border-radius: 16px;
            font-size: 14px;
            font-weight: 700;
            transition: transform 0.14s var(--spring), opacity 0.14s;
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
            transition: transform 0.13s var(--spring), background 0.13s;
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

        .ios-switch {
            width: 48px;
            height: 28px;
            border-radius: 99px;
            background: var(--surface3);
            position: relative;
            transition: background 0.22s var(--spring);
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
            box-shadow: 0 2px 6px rgba(0, 0, 0, 0.25);
            transition: transform 0.24s var(--spring);
        }
        .ios-switch.on::after { transform: translateX(20px); }

        /* Режим интриги */
        .blur-grade { filter: blur(6px); transition: filter 0.28s ease; user-select: none; }
        .blur-grade.revealed { filter: none; }

        #bos-toast {
            position: fixed;
            top: 16px;
            left: 50%;
            transform: translate3d(-50%, -80px, 0);
            background: var(--surface2);
            color: var(--text);
            border: 1px solid var(--border);
            padding: 10px 16px;
            border-radius: 999px;
            font-size: 13px;
            font-weight: 700;
            box-shadow: 0 10px 28px rgba(0, 0, 0, 0.35);
            z-index: 2147483647;
            transition: transform 0.3s var(--spring), opacity 0.25s;
            opacity: 0;
            pointer-events: none;
            white-space: nowrap;
        }
        #bos-toast.show { transform: translate3d(-50%, 0, 0); opacity: 1; }
    `;
    document.head.appendChild(style);

    const toastEl = document.createElement('div');
    toastEl.id = 'bos-toast';
    document.body.appendChild(toastEl);

    let toastTm;
    function showToast(msg) {
        toastEl.textContent = msg;
        toastEl.classList.add('show');
        clearTimeout(toastTm);
        toastTm = setTimeout(() => toastEl.classList.remove('show'), 2200);
    }

    const fabBack = document.createElement('button');
    fabBack.id = 'bos-fab-back';
    fabBack.innerHTML = '<span class="fab-dot"></span><span>В BilimOS</span>';
    document.body.appendChild(fabBack);

    // =========================================================================
    // 4. ОСНОВНОЙ КАРКАС (4 понятные вкладки + настройки в шапке)
    // =========================================================================
    const app = document.createElement('div');
    app.id = 'bos-app';
    app.innerHTML = `
        <div class="bos-header">
            <div>
                <div class="bos-h-title" id="hdr-title">Обзор</div>
                <div class="bos-h-sub" id="hdr-sub">BilimOS</div>
            </div>
            <div class="bos-h-btns">
                <button class="bos-circle-btn" id="btn-sync" title="Синхронизация">${ICONS.sync}</button>
                <button class="bos-circle-btn" id="btn-settings" title="Настройки и темы">${ICONS.gear}</button>
            </div>
        </div>

        <div class="bos-main">
            <!-- 1. ОБЗОР -->
            <div class="bos-page active" id="pg-home">
                <div id="sync-banner"></div>
                <div id="home-sched-widget"></div>
                <div id="home-pet-mini"></div>

                <div class="bento">
                    <div class="card card-tap" id="bento-avg-card">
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

                <div id="home-upcoming-wrap"></div>

                <div class="sec-label"><span>В зоне внимания</span></div>
                <div id="home-radar"></div>

                <div class="sec-label">
                    <span>Последние оценки</span>
                    <span id="intrigue-toggle" style="font-size:11px;color:var(--accent);cursor:pointer;">Интрига: ВЫКЛ</span>
                </div>
                <div id="home-recent"></div>

                <div style="text-align:center;font-size:11px;color:var(--muted);opacity:0.65;margin-top:20px;font-weight:600;">made by @Amircheki</div>
            </div>

            <!-- 2. РАСПИСАНИЕ -->
            <div class="bos-page" id="pg-sched">
                <div class="seg-wrap" id="day-seg">
                    <button class="seg-btn" data-d="1">Пн</button>
                    <button class="seg-btn" data-d="2">Вт</button>
                    <button class="seg-btn" data-d="3">Ср</button>
                    <button class="seg-btn" data-d="4">Чт</button>
                    <button class="seg-btn" data-d="5">Пт</button>
                    <button class="seg-btn" data-d="6">Сб</button>
                </div>
                <div id="sched-list"></div>

                <div class="sec-label"><span>Мои заметки и ДЗ к урокам</span></div>
                <div class="card">
                    <select class="inp" id="hw-subj" style="margin-bottom:8px;">
                        <option value="Общее">Любой предмет</option>
                    </select>
                    <div style="display:flex;gap:8px;margin-bottom:10px;">
                        <input class="inp" id="hw-inp" placeholder="Записать ДЗ (например: стр. 42 №5)">
                        <button class="btn-primary" id="hw-add" style="width:48px;padding:0;display:flex;align-items:center;justify-content:center;flex-shrink:0;">${ICONS.plus}</button>
                    </div>
                    <div id="hw-list"></div>
                </div>
            </div>

            <!-- 3. ОЦЕНКИ И КАЛЬКУЛЯТОР -->
            <div class="bos-page" id="pg-grades">
                <div class="seg-wrap" id="q-seg">
                    <button class="seg-btn" data-q="1">1 ч.</button>
                    <button class="seg-btn" data-q="2">2 ч.</button>
                    <button class="seg-btn" data-q="3">3 ч.</button>
                    <button class="seg-btn" data-q="4">4 ч.</button>
                    <button class="seg-btn" data-q="all">Все</button>
                </div>
                <div style="font-size:12px;color:var(--muted);margin:0 4px 10px;">Нажми на любой предмет, чтобы открыть даты оценок и симулятор «Сколько нужно до 4 / 5».</div>
                <div id="grades-list"></div>
            </div>

            <!-- 4. ПИТОМЕЦ -->
            <div class="bos-page" id="pg-pet">
                <div id="pet-full-view"></div>
            </div>
        </div>

        <div class="bos-dock" id="bos-dock">
            <button class="dock-btn active" data-pg="home">${ICONS.home}<span>Обзор</span></button>
            <button class="dock-btn" data-pg="sched">${ICONS.sched}<span>Уроки</span></button>
            <button class="dock-btn" data-pg="grades">${ICONS.grades}<span>Оценки</span></button>
            <button class="dock-btn" data-pg="pet" id="dock-pet-btn">${ICONS.pet}<span>Питомец</span></button>
        </div>
    `;
    document.body.appendChild(app);

    const sheetBg = document.createElement('div');
    sheetBg.id = 'bos-sheet-bg';
    sheetBg.innerHTML = '<div class="bos-sheet" id="bos-sheet-body"></div>';
    document.body.appendChild(sheetBg);
    sheetBg.onclick = (e) => { if (e.target === sheetBg) closeSheet(); };

    function haptic(kind) {
        if (window.BilimNative) window.BilimNative.haptic(kind || 'tick');
    }
    function closeSheet() {
        haptic('tick');
        sheetBg.classList.remove('open');
    }
    function lockBgScroll(lock) {
        document.documentElement.style.overflow = lock ? 'hidden' : '';
        document.body.style.overflow = lock ? 'hidden' : '';
    }
    lockBgScroll(true);

    // =========================================================================
    // 5. НАВИГАЦИЯ, СТЕЛС-РЕЖИМ И НАСТРОЙКИ
    // =========================================================================
    let activeTab = 'home';
    let stealthMode = false;

    window.__bosHandleBack = function () {
        if (sheetBg.classList.contains('open')) {
            closeSheet();
            return true;
        }
        if (app.classList.contains('minimized')) return false;
        if (activeTab !== 'home') {
            switchTab('home');
            return true;
        }
        return false;
    };

    const TITLES = { home: 'Обзор', sched: 'Расписание', grades: 'Оценки', pet: 'Питомец' };
    function switchTab(id) {
        if (stealthMode && id === 'pet') id = 'home';
        activeTab = id;
        haptic('tick');
        document.getElementById('hdr-title').textContent = TITLES[id] || 'BilimOS';
        document.querySelectorAll('.dock-btn').forEach(b => b.classList.toggle('active', b.dataset.pg === id));
        document.querySelectorAll('.bos-page').forEach(p => p.classList.toggle('active', p.id === 'pg-' + id));
    }
    document.querySelectorAll('.dock-btn').forEach(b => { b.onclick = () => switchTab(b.dataset.pg); });

    // Двойной тап по заголовку — Стелс-режим (прячет питомца)
    let lastHdrTap = 0;
    document.getElementById('hdr-title').onclick = () => {
        const now = Date.now();
        if (now - lastHdrTap < 360) {
            stealthMode = !stealthMode;
            haptic('heavy');
            const dock = document.getElementById('bos-dock');
            const petBtn = document.getElementById('dock-pet-btn');
            petBtn.style.display = stealthMode ? 'none' : 'flex';
            dock.classList.toggle('cols-3', stealthMode);
            if (stealthMode && activeTab === 'pet') switchTab('home');
            renderAll();
            showToast(stealthMode ? 'Стелс-режим: питомец скрыт' : 'Обычный режим');
        }
        lastHdrTap = now;
    };

    function applyTheme(key) {
        const t = THEMES[key] || THEMES.ios_dark;
        const s = document.documentElement.style;
        s.setProperty('--bg', t.bg);
        s.setProperty('--surface', t.surface);
        s.setProperty('--surface2', t.surface2);
        s.setProperty('--surface3', t.surface3);
        s.setProperty('--dock', t.dock);
        s.setProperty('--border', t.border);
        s.setProperty('--text', t.text);
        s.setProperty('--muted', t.muted);
        s.setProperty('--accent', t.accent);
        s.setProperty('--accent-soft', t.accentSoft);
        s.setProperty('--green', t.green);
        s.setProperty('--orange', t.orange);
        s.setProperty('--red', t.red);
        s.setProperty('--dot-bg', t.dotBg);
        localStorage.setItem('bos_theme_v6', key);
        if (window.BilimNative) window.BilimNative.setStatusBar(t.bg, !!t.light);
    }
    applyTheme(localStorage.getItem('bos_theme_v6') || 'ios_dark');

    function openOriginalWeb() {
        haptic('tap');
        closeSheet();
        app.classList.add('minimized');
        fabBack.classList.add('show');
        lockBgScroll(false);
    }
    function openBilimOS() {
        haptic('tap');
        app.classList.remove('minimized');
        fabBack.classList.remove('show');
        lockBgScroll(true);
        renderAll();
    }
    fabBack.onclick = openBilimOS;

    setInterval(() => {
        const isAuth = location.href.includes('login') || location.href.includes('auth') || document.querySelector('input[type="password"]');
        if (isAuth && !app.classList.contains('minimized')) {
            app.classList.add('minimized');
            fabBack.classList.add('show');
            lockBgScroll(false);
        }
    }, 1200);

    document.getElementById('btn-sync').onclick = function () {
        haptic('tap');
        const btn = this;
        btn.classList.add('spin');
        const urls = (window.__bosStore && window.__bosStore.urls) || [];
        if (urls.length > 0) {
            const headers = {};
            if (window.__bosAuth) headers['Authorization'] = window.__bosAuth;
            Promise.all(urls.map(u => fetch(u, { credentials: 'include', headers }).catch(() => null)))
                .finally(() => {
                    btn.classList.remove('spin');
                    showToast('Журнал синхронизирован');
                    renderAll();
                });
        } else {
            setTimeout(() => btn.classList.remove('spin'), 750);
            if (window.BilimNative) window.BilimNative.reload();
            else location.reload();
        }
    };

    // Шторка настроек, тем и карточки табеля
    let wakeOn = false;
    let hapOn = true;

    function openSettingsSheet() {
        haptic('tap');
        const curTheme = localStorage.getItem('bos_theme_v6') || 'ios_dark';
        const box = document.getElementById('bos-sheet-body');
        box.innerHTML = `
            <div class="sheet-handle"></div>
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
                <div>
                    <div style="font-size:21px;font-weight:800;">Настройки и стиль</div>
                    <div style="font-size:12px;color:var(--muted);">BilimOS v5.0 • made by @Amircheki</div>
                </div>
                <button class="bos-circle-btn" id="set-close">${ICONS.close}</button>
            </div>

            <div class="sec-label" style="margin-top:4px;"><span>Тема оформления</span></div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:14px;">
                ${Object.keys(THEMES).map(k => {
                    const t = THEMES[k];
                    const on = k === curTheme;
                    return `
                        <div data-th="${k}" style="background:${t.surface};border:2px solid ${on ? t.accent : t.border};border-radius:18px;padding:12px;cursor:pointer;">
                            <div style="display:flex;gap:5px;margin-bottom:8px;">
                                <span style="width:16px;height:16px;border-radius:50%;background:${t.bg};border:1px solid ${t.border};"></span>
                                <span style="width:16px;height:16px;border-radius:50%;background:${t.accent};"></span>
                                <span style="width:16px;height:16px;border-radius:50%;background:${t.green};"></span>
                            </div>
                            <div style="font-size:13px;font-weight:800;color:${t.text};">${t.name}</div>
                            <div style="font-size:11px;color:${t.muted};">${t.sub}</div>
                        </div>
                    `;
                }).join('')}
            </div>

            <div class="card" style="padding:4px 16px;">
                <div id="set-share" style="display:flex;justify-content:space-between;align-items:center;padding:13px 0;border-bottom:1px solid var(--border);cursor:pointer;">
                    <div style="font-size:14px;font-weight:700;color:var(--accent);">Карточка табеля для скрина</div>
                    <span>${ICONS.share}</span>
                </div>
                <div id="set-wake" style="display:flex;justify-content:space-between;align-items:center;padding:12px 0;border-bottom:1px solid var(--border);cursor:pointer;">
                    <div>
                        <div style="font-size:14px;font-weight:700;">Не гасить экран</div>
                        <div style="font-size:12px;color:var(--muted);">Держать дисплей включённым</div>
                    </div>
                    <div class="ios-switch ${wakeOn ? 'on' : ''}" id="sw-wake"></div>
                </div>
                <div id="set-hap" style="display:flex;justify-content:space-between;align-items:center;padding:12px 0;border-bottom:1px solid var(--border);cursor:pointer;">
                    <div>
                        <div style="font-size:14px;font-weight:700;">Виброотклик (120Hz Haptics)</div>
                        <div style="font-size:12px;color:var(--muted);">Тактильная отдача при нажатиях</div>
                    </div>
                    <div class="ios-switch ${hapOn ? 'on' : ''}" id="sw-hap"></div>
                </div>
                <div id="set-web" style="display:flex;justify-content:space-between;align-items:center;padding:13px 0;border-bottom:1px solid var(--border);cursor:pointer;">
                    <div style="font-size:14px;font-weight:700;">Открыть оригинальный сайт</div>
                    <span style="color:var(--muted);">${ICONS.chev}</span>
                </div>
                <div id="set-clear" style="display:flex;justify-content:space-between;align-items:center;padding:13px 0;cursor:pointer;">
                    <div style="font-size:14px;font-weight:700;color:var(--red);">Очистить кэш журнала</div>
                    <span style="color:var(--muted);">${ICONS.chev}</span>
                </div>
            </div>

            <div style="text-align:center;font-size:12px;color:var(--muted);margin-top:14px;font-weight:700;">BilimOS 120FPS • made by @Amircheki</div>
        `;

        document.getElementById('set-close').onclick = closeSheet;
        box.querySelectorAll('[data-th]').forEach(el => {
            el.onclick = () => {
                haptic('tap');
                applyTheme(el.dataset.th);
                openSettingsSheet();
            };
        });
        document.getElementById('set-share').onclick = openReportCardSheet;
        document.getElementById('set-wake').onclick = () => {
            haptic('tap');
            wakeOn = !wakeOn;
            document.getElementById('sw-wake').classList.toggle('on', wakeOn);
            if (window.BilimNative) window.BilimNative.setKeepScreenOn(wakeOn);
        };
        document.getElementById('set-hap').onclick = () => {
            hapOn = !hapOn;
            document.getElementById('sw-hap').classList.toggle('on', hapOn);
            if (window.BilimNative) window.BilimNative.setHapticsEnabled(hapOn);
            if (hapOn) haptic('tap');
        };
        document.getElementById('set-web').onclick = openOriginalWeb;
        document.getElementById('set-clear').onclick = () => {
            haptic('heavy');
            localStorage.removeItem('bos_store_v6');
            window.__bosStore = { subjects: {}, marks: {}, timetable: {}, diaryHw: {}, urls: [], updatedAt: 0 };
            closeSheet();
            renderAll();
            showToast('Кэш очищен');
        };
        sheetBg.classList.add('open');
    }
    document.getElementById('btn-settings').onclick = openSettingsSheet;

    // =========================================================================
    // 6. ВРЕМЯ КАЗАХСТАНА (UTC+5), ЧЕТВЕРТИ И РАСПИСАНИЕ
    // =========================================================================
    function getKZNow() {
        return new Date(Date.now() + 5 * 3600 * 1000);
    }

    function detectQuarter(isoOrDDMMYYYY) {
        if (!isoOrDDMMYYYY) return 0;
        let m = 0, d = 0;
        if (String(isoOrDDMMYYYY).includes('.')) {
            const p = String(isoOrDDMMYYYY).split('.');
            d = Number(p[0]);
            m = Number(p[1]);
        } else {
            const dt = new Date(isoOrDDMMYYYY);
            if (isNaN(dt.getTime())) return 0;
            const kz = new Date(dt.getTime() + 5 * 3600 * 1000);
            m = kz.getUTCMonth() + 1;
            d = kz.getUTCDate();
        }
        if (m === 9 || (m === 10 && d <= 28)) return 1;
        if ((m === 10 && d > 28) || m === 11 || m === 12) return 2;
        if (m === 1 || m === 2 || (m === 3 && d <= 22)) return 3;
        return 4;
    }

    function formatDateKZ(isoStr) {
        if (!isoStr) return '';
        const dt = new Date(isoStr);
        if (isNaN(dt.getTime())) return String(isoStr).slice(0, 10);
        const kz = new Date(dt.getTime() + 5 * 3600 * 1000);
        return String(kz.getUTCDate()).padStart(2, '0') + '.' + String(kz.getUTCMonth() + 1).padStart(2, '0');
    }

    function timeToMins(hhmm) {
        const p = String(hhmm || '00:00').split(':');
        return (parseInt(p[0], 10) || 0) * 60 + (parseInt(p[1], 10) || 0);
    }

    const DAY_NAMES = ['Воскресенье', 'Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота'];
    const kzInit = getKZNow();
    const initDow = kzInit.getUTCDay();
    let selectedDay = (initDow >= 1 && initDow <= 6) ? String(initDow) : '1';
    let selectedQ = String(detectQuarter(new Date().toISOString()) || 2);

    function getLessonsForDay(dowStr) {
        const tt = (window.__bosStore && window.__bosStore.timetable && window.__bosStore.timetable[dowStr]) || {};
        return Object.values(tt).sort((a, b) => timeToMins(a.start) - timeToMins(b.start));
    }

    // Живой виджет расписания на главной
    function renderHomeScheduleWidget() {
        const box = document.getElementById('home-sched-widget');
        if (!box) return;

        const kz = getKZNow();
        const dow = kz.getUTCDay();
        const nowMins = kz.getUTCHours() * 60 + kz.getUTCMinutes();
        const todayLessons = (dow >= 1 && dow <= 6) ? getLessonsForDay(String(dow)) : [];

        if (todayLessons.length > 0) {
            // Ищем текущий урок или перемену
            for (let i = 0; i < todayLessons.length; i++) {
                const l = todayLessons[i];
                const st = timeToMins(l.start);
                const en = timeToMins(l.end);

                if (nowMins >= st && nowMins < en) {
                    const left = en - nowMins;
                    const pct = Math.min(100, Math.max(5, Math.round(((nowMins - st) / Math.max(1, en - st)) * 100)));
                    const nextL = todayLessons[i + 1];
                    box.innerHTML = `
                        <div class="live-widget card-tap" id="w-open-sched">
                            <div style="display:flex;justify-content:space-between;align-items:center;">
                                <span style="font-size:11px;font-weight:800;color:var(--green);letter-spacing:0.03em;">ИДЁТ СЕЙЧАС • ${l.start}–${l.end}</span>
                                <span style="font-size:12px;font-weight:800;color:var(--text);">Осталось ${left} мин</span>
                            </div>
                            <div style="font-size:19px;font-weight:800;margin-top:4px;">${esc(l.subjectName)} ${l.room ? '<span class="micro-tag">каб. ' + esc(l.room) + '</span>' : ''}</div>
                            <div class="live-bar"><div class="live-bar-fill" style="width:${pct}%;background:var(--green);"></div></div>
                            <div style="font-size:12px;color:var(--muted);">${nextL ? 'Далее: ' + esc(nextL.subjectName) + ' в ' + nextL.start : 'Это последний урок на сегодня'}</div>
                        </div>
                    `;
                    document.getElementById('w-open-sched').onclick = () => switchTab('sched');
                    return;
                }

                if (nowMins < st) {
                    const wait = st - nowMins;
                    const label = i === 0 ? 'ДО ПЕРВОГО УРОКА' : 'ПЕРЕМЕНА';
                    box.innerHTML = `
                        <div class="live-widget card-tap" id="w-open-sched">
                            <div style="display:flex;justify-content:space-between;align-items:center;">
                                <span style="font-size:11px;font-weight:800;color:var(--accent);">${label}</span>
                                <span style="font-size:12px;font-weight:800;">Через ${wait >= 60 ? Math.floor(wait / 60) + ' ч ' + (wait % 60) + ' м' : wait + ' мин'}</span>
                            </div>
                            <div style="font-size:19px;font-weight:800;margin-top:4px;">${esc(l.subjectName)}</div>
                            <div style="font-size:12px;color:var(--muted);margin-top:4px;">Начало в ${l.start} ${l.room ? '• каб. ' + esc(l.room) : ''} • Всего уроков: ${todayLessons.length}</div>
                        </div>
                    `;
                    document.getElementById('w-open-sched').onclick = () => switchTab('sched');
                    return;
                }
            }
        }

        // Уроки на сегодня закончились или выходной — показываем следующий учебный день
        let nextDow = dow === 0 ? 1 : (dow === 6 ? 1 : dow + 1);
        const nextLessons = getLessonsForDay(String(nextDow));
        if (nextLessons.length > 0) {
            box.innerHTML = `
                <div class="live-widget card-tap" id="w-open-sched">
                    <div style="display:flex;justify-content:space-between;align-items:center;">
                        <span style="font-size:11px;font-weight:800;color:var(--muted);">УРОКИ ЗАКОНЧИЛИСЬ</span>
                        <span style="font-size:12px;font-weight:700;color:var(--accent);">${DAY_NAMES[nextDow]} →</span>
                    </div>
                    <div style="font-size:16px;font-weight:800;margin-top:5px;">Первый урок: ${esc(nextLessons[0].subjectName)} (${nextLessons[0].start})</div>
                    <div style="font-size:12px;color:var(--muted);margin-top:3px;">Всего уроков в расписании: ${nextLessons.length}</div>
                </div>
            `;
            document.getElementById('w-open-sched').onclick = () => { selectedDay = String(nextDow); switchTab('sched'); renderScheduleTab(); };
        } else {
            box.innerHTML = '';
        }
    }

    function renderScheduleTab() {
        document.querySelectorAll('#day-seg .seg-btn').forEach(b => b.classList.toggle('active', b.dataset.d === selectedDay));
        const lessons = getLessonsForDay(selectedDay);
        const box = document.getElementById('sched-list');
        if (!lessons.length) {
            box.innerHTML = `
                <div class="card" style="font-size:13px;color:var(--muted);">
                    На <b>${DAY_NAMES[Number(selectedDay)]}</b> уроки пока не загружены. Открой сайт и нажми «Барлық бағаларды көрсету» — расписание построится автоматически.
                </div>
            `;
            return;
        }
        const diaryHw = (window.__bosStore && window.__bosStore.diaryHw) || {};
        box.innerHTML = lessons.map((l, idx) => {
            const hwText = diaryHw[selectedDay + '_' + l.start] || '';
            return `
                <div class="card" style="padding:13px 16px;margin-bottom:9px;display:flex;align-items:center;gap:14px;">
                    <div style="width:46px;text-align:center;flex-shrink:0;">
                        <div style="font-size:14px;font-weight:800;color:var(--text);">${l.start}</div>
                        <div style="font-size:11px;color:var(--muted);font-weight:600;">${l.end}</div>
                    </div>
                    <div style="width:3px;height:34px;border-radius:99px;background:var(--accent);flex-shrink:0;"></div>
                    <div style="flex:1;min-width:0;">
                        <div style="font-size:15px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${idx + 1}. ${esc(l.subjectName)}</div>
                        <div style="font-size:12px;color:var(--muted);margin-top:2px;">
                            ${l.room ? 'Каб. ' + esc(l.room) : 'Урок 45 мин'}
                            ${hwText ? ' • ДЗ: ' + esc(hwText) : ''}
                        </div>
                    </div>
                </div>
            `;
        }).join('');
    }

    document.querySelectorAll('#day-seg .seg-btn').forEach(b => {
        b.onclick = () => {
            haptic('tick');
            selectedDay = b.dataset.d;
            renderScheduleTab();
        };
    });

    // =========================================================================
    // 7. ПИТОМЕЦ (Отдельная вкладка + Эволюция + Магазин + Напарник в учёбе)
    // =========================================================================
    function loadPet() {
        try {
            return JSON.parse(localStorage.getItem('bos_pet_v6') || 'null') || {
                name: 'Пиксель', xp: 0, level: 1, hunger: 75, coins: 20,
                combo: 0, gear: 'auto', room: 'dots',
                lastTick: Date.now(),
                treats: { kibble: 1, bone: 0, steak: 0 },
                claimed: [],
                log: ['Добро пожаловать в BilimOS!']
            };
        } catch (e) {
            return { name: 'Пиксель', xp: 0, level: 1, hunger: 75, coins: 20, combo: 0, gear: 'auto', room: 'dots', lastTick: Date.now(), treats: { kibble: 1, bone: 0, steak: 0 }, claimed: [], log: [] };
        }
    }
    function savePet(pet) {
        try { localStorage.setItem('bos_pet_v6', JSON.stringify(pet)); } catch (e) {}
    }

    let petTempMood = null;
    let petPhrase = '';
    let petMoodTimer = null;
    let petRenaming = false;
    let studyBuddyOn = false;

    function syncPetRewards() {
        const pet = loadPet();
        const now = Date.now();
        const hours = Math.max(0, (now - (pet.lastTick || now)) / 3600000);
        if (hours >= 0.5) {
            pet.hunger = Math.max(15, Math.round(pet.hunger - hours * 2));
            pet.lastTick = now;
        }

        const store = window.__bosStore || { subjects: {}, marks: {} };
        let gained = 0;

        Object.values(store.marks).forEach(row => {
            const checkObj = (obj, kind) => {
                if (!obj || obj.mark === null || obj.mark === undefined) return;
                const id = obj.markUuid || (kind + '_' + obj.date + '_' + obj.subjectId + '_' + obj.mark);
                if (pet.claimed.includes(id)) return;
                const m = Number(obj.mark);
                const max = Number(obj.markMax || 10);
                const sName = (store.subjects[String(obj.subjectId)] && store.subjects[String(obj.subjectId)].name) || 'Предмет';

                if (kind === 'fo' && m >= 10) {
                    pet.combo = (pet.combo || 0) + 1;
                    const mult = pet.combo >= 3 ? 2 : 1;
                    pet.treats.kibble += mult;
                    pet.coins = (pet.coins || 0) + 5 * mult;
                    pet.claimed.push(id);
                    pet.log.unshift(`+${mult} крекер за 10 (${sName})`);
                    gained += mult;
                } else if (kind === 'fo' && m < 10) {
                    pet.combo = 0;
                    pet.claimed.push(id);
                } else if (kind === 'sor' && max > 0 && (m / max) >= 0.8) {
                    pet.treats.bone++;
                    pet.coins = (pet.coins || 0) + 15;
                    pet.claimed.push(id);
                    pet.log.unshift(`+1 кость за БЖБ ${m}/${max} (${sName})`);
                    gained++;
                } else if (kind === 'soch' && max > 0 && (m / max) >= 0.8) {
                    pet.treats.steak++;
                    pet.coins = (pet.coins || 0) + 30;
                    pet.claimed.push(id);
                    pet.log.unshift(`+1 стейк за ТЖБ ${m}/${max} (${sName})`);
                    gained++;
                }
            };
            checkObj(row.formattedScore, 'fo');
            checkObj(row.sor, 'sor');
            checkObj(row.soch, 'soch');
        });

        if (pet.log.length > 15) pet.log = pet.log.slice(0, 15);
        savePet(pet);
        if (gained > 0) showToast('Питомец получил угощения: +' + gained);
        return pet;
    }

    function feedPet(type) {
        const pet = loadPet();
        if (!pet.treats[type] || pet.treats[type] <= 0) {
            haptic('tick');
            showToast('Заработай десятки или БЖБ/ТЖБ от 80%');
            return;
        }
        haptic('heavy');
        pet.treats[type]--;
        const cfg = type === 'steak' ? { h: 50, xp: 85, txt: 'Стейк за ТЖБ! +85 XP' }
                  : type === 'bone'  ? { h: 30, xp: 45, txt: 'Кость за БЖБ! +45 XP' }
                                     : { h: 15, xp: 20, txt: 'Крекер за 10! +20 XP' };
        pet.hunger = Math.min(100, pet.hunger + cfg.h);
        pet.xp += cfg.xp;
        pet.lastTick = Date.now();
        while (pet.xp >= pet.level * 100) {
            pet.xp -= pet.level * 100;
            pet.level++;
            showToast(pet.name + ' вырос до ' + pet.level + ' уровня!');
        }
        savePet(pet);
        petTempMood = 'eating';
        petPhrase = cfg.txt;
        clearTimeout(petMoodTimer);
        petMoodTimer = setTimeout(() => { petTempMood = null; petPhrase = ''; renderPetViews(); }, 2200);
        renderPetViews(cfg.txt);
    }

    function renderPetViews(floatText) {
        const pet = syncPetRewards();
        const needXp = pet.level * 100;
        const xpPct = Math.min(100, Math.round((pet.xp / needXp) * 100));
        const hour = getKZNow().getUTCHours();
        const mood = petTempMood || (studyBuddyOn ? 'study' : (pet.hunger < 35 ? 'sleepy' : (pet.hunger >= 80 ? 'happy' : (hour >= 23 || hour < 6 ? 'sleepy' : 'idle'))));
        const stageName = pet.level >= 6 ? 'Альфа-киберпёс' : (pet.level >= 3 ? 'Кибер-пёс' : 'Пиксельный щенок');
        const statusText = petPhrase || (
            studyBuddyOn ? 'Учится вместе с тобой (+монеты)' :
            mood === 'sleepy' ? 'Ждёт десяток и БЖБ...' :
            mood === 'happy' ? 'Сытый и заряженный на 5' :
            'Готов тащить четверть'
        );

        // Компактная плашка на Главной (если не включен стелс-режим)
        const miniBox = document.getElementById('home-pet-mini');
        if (miniBox) {
            if (stealthMode) {
                miniBox.innerHTML = '';
            } else {
                const totalTreats = (pet.treats.kibble || 0) + (pet.treats.bone || 0) + (pet.treats.steak || 0);
                miniBox.innerHTML = `
                    <div class="card card-tap" id="go-pet-tab" style="padding:12px 15px;display:flex;align-items:center;justify-content:space-between;gap:12px;">
                        <div style="display:flex;align-items:center;gap:12px;">
                            <div style="background:var(--surface2);border-radius:14px;padding:6px;display:flex;">${renderPixelDogSVG(mood, pet.level, pet.gear, 46)}</div>
                            <div>
                                <div style="font-size:15px;font-weight:800;">${esc(pet.name)} <span class="micro-tag" style="color:var(--accent);">LVL ${pet.level}</span></div>
                                <div style="font-size:12px;color:var(--muted);">Сытость ${pet.hunger}% ${totalTreats > 0 ? '• Есть угощения: ' + totalTreats : ''}</div>
                            </div>
                        </div>
                        <span style="color:var(--muted);">${ICONS.chev}</span>
                    </div>
                `;
                document.getElementById('go-pet-tab').onclick = () => switchTab('pet');
            }
        }

        // Полноценная вкладка Питомец
        const fullBox = document.getElementById('pet-full-view');
        if (!fullBox) return;

        const nameBlock = petRenaming
            ? `<div style="display:flex;gap:6px;align-items:center;">
                 <input class="inp" id="pet-name-inp" value="${esc(pet.name)}" maxlength="14" style="padding:6px 10px;font-size:14px;width:140px;">
                 <button class="btn-soft" id="pet-name-ok" style="padding:6px 12px;">Ок</button>
               </div>`
            : `<div style="display:flex;align-items:center;gap:6px;">
                 <span style="font-size:20px;font-weight:800;">${esc(pet.name)}</span>
                 <span id="pet-rename" style="color:var(--muted);cursor:pointer;padding:3px;">${ICONS.edit}</span>
               </div>`;

        fullBox.innerHTML = `
            <div class="pet-stage-big ${pet.room === 'cyber' ? 'room-cyber' : ''}" id="pet-big-tap">
                <div style="width:100%;display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
                    <span class="micro-tag" style="color:var(--accent);">${stageName} • LVL ${pet.level}</span>
                    <span class="micro-tag" style="color:var(--orange);">Монеты: ${pet.coins || 0}</span>
                </div>
                <div style="margin:8px 0;">${renderPixelDogSVG(mood, pet.level, pet.gear, 118)}</div>
                ${floatText ? `<div class="pet-float">${esc(floatText)}</div>` : ''}
                ${nameBlock}
                <div style="font-size:12px;color:var(--muted);margin-top:3px;">${esc(statusText)}</div>

                <div style="width:100%;margin-top:14px;">
                    <div style="display:flex;justify-content:space-between;font-size:11px;color:var(--muted);font-weight:700;">
                        <span>Сытость ${pet.hunger}%</span>
                        <span>Опыт ${pet.xp}/${needXp} XP ${pet.combo >= 2 ? '• Комбо ×' + pet.combo : ''}</span>
                    </div>
                    <div class="bar-track"><div class="bar-fill" style="width:${pet.hunger}%;background:${pet.hunger < 35 ? 'var(--orange)' : 'var(--green)'};"></div></div>
                    <div class="bar-track" style="height:4px;margin-top:5px;"><div class="bar-fill" style="width:${xpPct}%;background:var(--accent);"></div></div>
                </div>
            </div>

            <div class="sec-label"><span>Покормить за оценки</span></div>
            <div class="treat-grid" style="margin-bottom:12px;">
                <button class="treat-btn ${pet.treats.kibble > 0 ? 'has-stock' : ''}" id="f-kibble">
                    <div style="font-size:11px;color:var(--muted);font-weight:600;">10 за ФО</div>
                    <div style="font-size:14px;font-weight:800;margin-top:2px;">Крекер ×${pet.treats.kibble}</div>
                </button>
                <button class="treat-btn ${pet.treats.bone > 0 ? 'has-stock' : ''}" id="f-bone">
                    <div style="font-size:11px;color:var(--muted);font-weight:600;">БЖБ 80%+</div>
                    <div style="font-size:14px;font-weight:800;margin-top:2px;">Кость ×${pet.treats.bone}</div>
                </button>
                <button class="treat-btn ${pet.treats.steak > 0 ? 'has-stock' : ''}" id="f-steak">
                    <div style="font-size:11px;color:var(--muted);font-weight:600;">ТЖБ 80%+</div>
                    <div style="font-size:14px;font-weight:800;margin-top:2px;">Стейк ×${pet.treats.steak}</div>
                </button>
            </div>

            <div class="sec-label"><span>Активности и стиль пса</span></div>
            <div class="card">
                <div style="display:flex;justify-content:space-between;align-items:center;padding-bottom:12px;border-bottom:1px solid var(--border);margin-bottom:12px;">
                    <div>
                        <div style="font-size:14px;font-weight:700;">Режим напарника в учёбе</div>
                        <div style="font-size:12px;color:var(--muted);">Пёс садится за стол и приносит +5 монет</div>
                    </div>
                    <div class="ios-switch ${studyBuddyOn ? 'on' : ''}" id="sw-buddy"></div>
                </div>
                <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:7px;">
                    <button class="btn-soft" data-gear="visor">Визор (30 м.)</button>
                    <button class="btn-soft" data-gear="crown">Корона (60 м.)</button>
                    <button class="btn-soft" id="toggle-room">Фон комнаты</button>
                </div>
            </div>

            <div class="sec-label"><span>Журнал наград</span></div>
            <div class="card" style="font-size:12px;color:var(--muted);">
                ${(pet.log || []).map(line => `<div style="padding:4px 0;border-bottom:1px solid var(--border);">${esc(line)}</div>`).join('') || 'Пока записей нет'}
            </div>
        `;

        document.getElementById('f-kibble').onclick = () => feedPet('kibble');
        document.getElementById('f-bone').onclick = () => feedPet('bone');
        document.getElementById('f-steak').onclick = () => feedPet('steak');

        document.getElementById('pet-big-tap').onclick = (e) => {
            if (e.target.closest('input,button,#pet-rename')) return;
            haptic('tap');
            const lines = ['Гав! Нужна десятка по Алгебре', 'Тащим четверть на 5!', 'БЖБ сам себя не сдаст', 'Хорош! Погладь ещё'];
            petTempMood = 'happy';
            petPhrase = lines[Math.floor(Math.random() * lines.length)];
            clearTimeout(petMoodTimer);
            petMoodTimer = setTimeout(() => { petTempMood = null; petPhrase = ''; renderPetViews(); }, 1800);
            renderPetViews('+♥');
        };

        document.getElementById('sw-buddy').onclick = () => {
            haptic('tap');
            studyBuddyOn = !studyBuddyOn;
            if (studyBuddyOn) {
                pet.coins = (pet.coins || 0) + 5;
                savePet(pet);
                showToast('Напарник включён: +5 монет');
            }
            renderPetViews();
        };

        fullBox.querySelectorAll('[data-gear]').forEach(btn => {
            btn.onclick = () => {
                const g = btn.dataset.gear;
                const cost = g === 'crown' ? 60 : 30;
                if (pet.gear === g) {
                    pet.gear = 'none';
                    savePet(pet);
                    renderPetViews();
                    return;
                }
                if ((pet.coins || 0) < cost) {
                    haptic('tick');
                    showToast('Не хватает монет (нужно ' + cost + ')');
                    return;
                }
                haptic('heavy');
                pet.coins -= cost;
                pet.gear = g;
                savePet(pet);
                showToast('Аксессуар надет!');
                renderPetViews();
            };
        });

        document.getElementById('toggle-room').onclick = () => {
            haptic('tick');
            pet.room = pet.room === 'cyber' ? 'dots' : 'cyber';
            savePet(pet);
            renderPetViews();
        };

        const rBtn = document.getElementById('pet-rename');
        if (rBtn) {
            rBtn.onclick = () => {
                petRenaming = true;
                renderPetViews();
                const inp = document.getElementById('pet-name-inp');
                if (inp) inp.focus();
            };
        }
        const okBtn = document.getElementById('pet-name-ok');
        if (okBtn) {
            okBtn.onclick = () => {
                const inp = document.getElementById('pet-name-inp');
                if (inp && inp.value.trim()) {
                    pet.name = inp.value.trim().slice(0, 14);
                    savePet(pet);
                }
                petRenaming = false;
                haptic('tap');
                renderPetViews();
            };
        }
    }

    // =========================================================================
    // 8. ПОДСЧЁТ ОЦЕНОК, ОСТАВШИХСЯ БЖБ/ТЖБ И КАЛЬКУЛЯТОР-СТРАТЕГ
    // =========================================================================
    function computeGrades(quarterFilter) {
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
                        sorList: [], sochList: [], fo: [], sor: [], soch: []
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
            s.fo.sort((a, b) => b.dateRaw.localeCompare(a.dateRaw));
            s.sor.sort((a, b) => b.dateRaw.localeCompare(a.dateRaw));
            s.soch.sort((a, b) => b.dateRaw.localeCompare(a.dateRaw));

            const foGot = s.fo.reduce((a, b) => a + b.mark, 0);
            const foMax = s.fo.reduce((a, b) => a + b.max, 0);
            const foPct = foMax > 0 ? (foGot / foMax) * 100 : null;

            const sorGot = s.sor.reduce((a, b) => a + b.mark, 0);
            const sorMax = s.sor.reduce((a, b) => a + b.max, 0);
            const sorPct = sorMax > 0 ? (sorGot / sorMax) * 100 : null;

            const sochGot = s.soch.reduce((a, b) => a + b.mark, 0);
            const sochMax = s.soch.reduce((a, b) => a + b.max, 0);
            const sochPct = sochMax > 0 ? (sochGot / sochMax) * 100 : null;

            // Считаем сколько БЖБ и ТЖБ осталось написать в этой четверти
            const filterSched = (arr) => (arr || []).filter(item => {
                if (quarterFilter === 'all') return true;
                const sq = detectQuarter(item.date);
                const qn = Number(quarterFilter);
                if (s.periodType === 'halfyear') return (qn <= 2 && sq <= 2) || (qn >= 3 && sq >= 3);
                return sq === qn;
            });
            const schedSorQ = filterSched(s.sorList);
            const schedSochQ = filterSched(s.sochList);
            const remSor = Math.max(0, schedSorQ.length - s.sor.length);
            const remSoch = Math.max(0, schedSochQ.length - s.soch.length);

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
            return {
                ...s, foGot, foMax, foPct, sorGot, sorMax, sorPct, sochGot, sochMax, sochPct,
                pct, mark, remSor, remSoch, schedSorQ, schedSochQ
            };
        });

        recent.sort((a, b) => b.dateRaw.localeCompare(a.dateRaw));
        return { list, att, recent: recent.slice(0, 10) };
    }

    function ringSVG(pct, label, color, size) {
        const sz = size || 48;
        const r = (sz / 2) - 4;
        const c = 2 * Math.PI * r;
        const v = pct === null ? 0 : Math.max(0, Math.min(100, pct));
        const off = c - (v / 100) * c;
        return `
            <svg width="${sz}" height="${sz}" viewBox="0 0 ${sz} ${sz}" style="flex-shrink:0;">
                <circle cx="${sz / 2}" cy="${sz / 2}" r="${r}" fill="none" stroke="var(--surface2)" stroke-width="4.5"/>
                <circle cx="${sz / 2}" cy="${sz / 2}" r="${r}" fill="none" stroke="${color}" stroke-width="4.5"
                    stroke-dasharray="${c}" stroke-dashoffset="${off}" stroke-linecap="round"
                    transform="rotate(-90 ${sz / 2} ${sz / 2})" style="transition:stroke-dashoffset 0.45s var(--spring);"/>
                <text x="${sz / 2}" y="${sz / 2 + 5}" text-anchor="middle" fill="var(--text)" font-size="${sz > 55 ? 18 : 13}" font-weight="800">${esc(label)}</text>
            </svg>
        `;
    }

    // Шторка предмета: хронология оценок + Симулятор + Стратег "Сколько нужно до 3 / 4 / 5"
    function openSubjectSheet(subj) {
        haptic('tap');
        const schedSorTotal = (subj.schedSorQ || []).reduce((a, b) => a + b.max, 0);
        let simFo = subj.fo.map(x => ({ ...x }));
        let simSorG = subj.sorGot;
        let simSorM = subj.sorMax || schedSorTotal || 15;
        let hasSor = subj.sorMax > 0;
        let simSochG = subj.sochGot;
        let simSochM = subj.sochMax || (subj.schedSochQ && subj.schedSochQ[0] && subj.schedSochQ[0].max) || (subj.periodType === 'halfyear' ? 0 : 25);
        let useSoch = subj.sochMax > 0;

        // Все реальные оценки предмета в хронологическом порядке (для истории)
        const allHistory = [
            ...subj.soch.map(x => ({ ...x, kind: 'ТЖБ (СОЧ)', col: 'var(--green)' })),
            ...subj.sor.map(x => ({ ...x, kind: 'БЖБ (СОР)', col: 'var(--accent)' })),
            ...subj.fo.map(x => ({ ...x, kind: 'ФО', col: 'var(--text)' }))
        ].sort((a, b) => b.dateRaw.localeCompare(a.dateRaw));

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
            const col = grade === 5 ? 'var(--green)' : (grade === 4 ? 'var(--accent)' : (grade === 3 ? 'var(--orange)' : 'var(--red)'));

            // Расчёт: сколько нужно до 3 (39.5%), 4 (64.5%) и 5 (84.5%)
            function calcNeedText(targetPct) {
                if (total >= targetPct) return 'Уже есть';
                if (subj.periodType !== 'halfyear' && simSochM > 0) {
                    const base = (fP * 0.25) + (sP * 0.25);
                    const needSoch = Math.ceil(((targetPct - base) / 50) * simSochM);
                    if (needSoch <= simSochM) {
                        return `Набери ${Math.max(1, needSoch)} / ${simSochM} на ТЖБ`;
                    }
                }
                // Сколько десяток подряд по ФО нужно
                let testG = fG, testM = fM, tens = 0;
                while (tens < 15) {
                    tens++;
                    testG += 10;
                    testM += 10;
                    const nfP = (testG / testM) * 100;
                    const nt = (useSoch && simSochM > 0) ? (nfP * 0.25 + sP * 0.25 + cP * 0.5)
                             : (subj.periodType === 'halfyear') ? (hasSor ? nfP * 0.5 + sP * 0.5 : nfP)
                             : (hasSor ? (nfP + sP) / 2 : nfP);
                    if (nt >= targetPct) return `Получи ${tens} шт. «10» за ФО`;
                }
                return 'Нужно подтянуть БЖБ/ТЖБ';
            }

            const box = document.getElementById('bos-sheet-body');
            box.innerHTML = `
                <div class="sheet-handle"></div>
                <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:12px;">
                    <div>
                        <div style="font-size:21px;font-weight:800;">${esc(subj.name)}</div>
                        <div style="font-size:12px;color:var(--muted);margin-top:2px;">
                            ${subj.remSor === 0 && subj.remSoch === 0 ? 'Все БЖБ и ТЖБ сданы' : `Осталось: ${subj.remSor} БЖБ, ${subj.remSoch} ТЖБ`}
                        </div>
                    </div>
                    <button class="bos-circle-btn" id="sh-close">${ICONS.close}</button>
                </div>

                <div class="card" style="display:flex;align-items:center;justify-content:space-between;">
                    <div>
                        <div style="font-size:12px;color:var(--muted);font-weight:600;">Текущий / симулируемый балл</div>
                        <div style="font-size:34px;font-weight:800;letter-spacing:-0.03em;color:${col};">${total.toFixed(1)}%</div>
                        <div style="font-size:12px;color:var(--muted);margin-top:2px;">ФО ${fP.toFixed(0)}% • БЖБ ${sP.toFixed(0)}% ${useSoch ? '• ТЖБ ' + cP.toFixed(0) + '%' : ''}</div>
                    </div>
                    ${ringSVG(total, grade, col, 64)}
                </div>

                <div class="sec-label"><span>Сколько нужно до 3 / 4 / 5</span></div>
                <div class="card" style="background:var(--surface2);padding:12px 15px;">
                    <div style="display:flex;justify-content:space-between;font-size:13px;padding:4px 0;">
                        <span>На <b>5</b> (от 84.5%)</span>
                        <b style="color:var(--green);">${calcNeedText(84.5)}</b>
                    </div>
                    <div style="display:flex;justify-content:space-between;font-size:13px;padding:4px 0;border-top:1px solid var(--border);">
                        <span>На <b>4</b> (от 64.5%)</span>
                        <b style="color:var(--accent);">${calcNeedText(64.5)}</b>
                    </div>
                    <div style="display:flex;justify-content:space-between;font-size:13px;padding:4px 0;border-top:1px solid var(--border);">
                        <span>На <b>3</b> (от 39.5%)</span>
                        <b style="color:var(--orange);">${calcNeedText(39.5)}</b>
                    </div>
                </div>

                <div class="sec-label"><span>Калькулятор: добавить ФО или БЖБ/ТЖБ</span><span id="sim-reset" style="color:var(--accent);cursor:pointer;">Сбросить</span></div>
                <div class="card">
                    <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px;">
                        ${simFo.map((x, i) => `<span data-rm="${i}" style="background:var(--surface2);padding:5px 10px;border-radius:10px;font-size:13px;font-weight:700;cursor:pointer;">${x.mark}</span>`).join('') || '<span style="font-size:12px;color:var(--muted);">Нет оценок ФО</span>'}
                    </div>
                    <div style="display:grid;grid-template-columns:repeat(5,1fr);gap:6px;margin-bottom:14px;">
                        <button class="btn-soft" data-add="10">+10</button>
                        <button class="btn-soft" data-add="9">+9</button>
                        <button class="btn-soft" data-add="8">+8</button>
                        <button class="btn-soft" data-add="7">+7</button>
                        <button class="btn-soft" data-add="6">+6</button>
                    </div>

                    <div style="display:flex;justify-content:space-between;font-size:13px;font-weight:700;margin-bottom:5px;">
                        <span>БЖБ (СОР)</span>
                        <span>${hasSor ? simSorG + ' / ' + simSorM : 'Потяни ползунок'}</span>
                    </div>
                    <input type="range" id="rng-sor" min="0" max="${simSorM}" value="${hasSor ? simSorG : 0}" style="width:100%;accent-color:var(--accent);margin-bottom:10px;">
                    ${simSochM > 0 ? `
                        <div style="display:flex;justify-content:space-between;font-size:13px;font-weight:700;margin-bottom:5px;">
                            <span>ТЖБ (СОЧ)</span>
                            <span>${useSoch ? simSochG + ' / ' + simSochM : 'Потяни ползунок'}</span>
                        </div>
                        <input type="range" id="rng-soch" min="0" max="${simSochM}" value="${useSoch ? simSochG : 0}" style="width:100%;accent-color:var(--green);">
                    ` : ''}
                </div>

                <div class="sec-label"><span>Когда и что ставили (${allHistory.length})</span></div>
                <div class="card" style="padding:8px 15px;">
                    ${allHistory.length ? allHistory.map(h => `
                        <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:1px solid var(--border);">
                            <div>
                                <div style="font-size:13px;font-weight:700;color:${h.col};">${h.kind}</div>
                                <div style="font-size:11px;color:var(--muted);">${h.dateShort}${h.comment ? ' • ' + esc(h.comment) : ''}</div>
                            </div>
                            <b style="font-size:14px;">${h.mark} / ${h.max}</b>
                        </div>
                    `).join('') : '<div style="font-size:12px;color:var(--muted);padding:6px 0;">За выбранную четверть оценок ещё нет.</div>'}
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
                b.onclick = () => { haptic('tick'); simFo.push({ mark: Number(b.dataset.add), max: 10 }); renderSheet(); };
            });
            box.querySelectorAll('[data-rm]').forEach(el => {
                el.onclick = () => { haptic('tick'); simFo.splice(Number(el.dataset.rm), 1); renderSheet(); };
            });
            const rngSor = document.getElementById('rng-sor');
            if (rngSor) rngSor.oninput = () => { hasSor = true; simSorG = Number(rngSor.value); renderSheet(); };
            const rngSoch = document.getElementById('rng-soch');
            if (rngSoch) rngSoch.oninput = () => { useSoch = true; simSochG = Number(rngSoch.value); renderSheet(); };
        }

        renderSheet();
        sheetBg.classList.add('open');
    }

    // Карточка табеля для скрина
    function openReportCardSheet() {
        haptic('tap');
        const { list } = computeGrades(selectedQ);
        const graded = list.filter(s => s.pct !== null);
        const avg = graded.length ? (graded.reduce((a, b) => a + b.pct, 0) / graded.length).toFixed(1) + '%' : '—';
        const c5 = graded.filter(s => s.mark === 5).length;
        const c4 = graded.filter(s => s.mark === 4).length;
        const pet = loadPet();

        const box = document.getElementById('bos-sheet-body');
        box.innerHTML = `
            <div class="sheet-handle"></div>
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
                <span style="font-size:18px;font-weight:800;">Карточка четверти</span>
                <button class="bos-circle-btn" id="rep-close">${ICONS.close}</button>
            </div>
            <div style="background:linear-gradient(145deg, var(--surface) 0%, var(--surface2) 100%);border:1px solid var(--border);border-radius:26px;padding:22px;text-align:center;">
                <div style="font-size:11px;font-weight:800;color:var(--accent);letter-spacing:0.08em;">BILIMOS REPORT • ${selectedQ === 'all' ? 'ГОД' : selectedQ + ' ЧЕТВЕРТЬ'}</div>
                <div style="font-size:48px;font-weight:900;letter-spacing:-0.04em;margin:10px 0 4px;">${avg}</div>
                <div style="font-size:13px;color:var(--muted);font-weight:600;margin-bottom:16px;">Пятёрок: ${c5} • Четвёрок: ${c4} • Предметов: ${graded.length}</div>
                <div style="display:inline-flex;align-items:center;gap:10px;background:var(--bg);padding:8px 14px;border-radius:16px;border:1px solid var(--border);">
                    ${renderPixelDogSVG('happy', pet.level, pet.gear, 34)}
                    <div style="text-align:left;">
                        <div style="font-size:12px;font-weight:800;">${esc(pet.name)} • LVL ${pet.level}</div>
                        <div style="font-size:10px;color:var(--muted);">made by @Amircheki</div>
                    </div>
                </div>
            </div>
            <div style="text-align:center;font-size:12px;color:var(--muted);margin-top:12px;">Сделай скриншот экрана, чтобы сохранить карточку</div>
        `;
        document.getElementById('rep-close').onclick = closeSheet;
        sheetBg.classList.add('open');
    }

    // =========================================================================
    // 9. ГЛАВНЫЙ РЕНДЕР ВСЕХ ЭКРАНОВ
    // =========================================================================
    let intrigueMode = false;
    document.getElementById('intrigue-toggle').onclick = function () {
        haptic('tick');
        intrigueMode = !intrigueMode;
        this.textContent = 'Интрига: ' + (intrigueMode ? 'ВКЛ' : 'ВЫКЛ');
        renderAll();
    };

    document.querySelectorAll('#q-seg .seg-btn').forEach(b => {
        b.onclick = () => {
            haptic('tick');
            selectedQ = b.dataset.q;
            renderAll();
        };
    });

    function renderAll() {
        document.querySelectorAll('#q-seg .seg-btn').forEach(b => b.classList.toggle('active', b.dataset.q === selectedQ));
        document.getElementById('hdr-sub').textContent = (selectedQ === 'all' ? 'Весь год' : selectedQ + '-я четверть') + ' • made by @Amircheki';

        const { list, att, recent } = computeGrades(selectedQ);
        const graded = list.filter(s => s.pct !== null);
        const totalMarks = Object.keys((window.__bosStore && window.__bosStore.marks) || {}).length;

        const banner = document.getElementById('sync-banner');
        if (totalMarks === 0) {
            banner.innerHTML = `
                <div class="card" style="background:var(--accent-soft);border-color:var(--accent);">
                    <div style="font-size:14px;font-weight:800;margin-bottom:4px;">Подгрузи свой журнал</div>
                    <div style="font-size:12px;opacity:0.88;margin-bottom:10px;">Открой сайт, войди в аккаунт и один раз нажми «Барлық бағаларды көрсету» — оценки и расписание появятся сами.</div>
                    <button class="btn-primary" id="btn-go-load">Открыть сайт для загрузки</button>
                </div>
            `;
            document.getElementById('btn-go-load').onclick = openOriginalWeb;
        } else {
            banner.innerHTML = '';
        }

        renderHomeScheduleWidget();
        renderPetViews();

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
        document.getElementById('bento-avg-card').onclick = openReportCardSheet;

        const totAtt = att.present + att.sick + att.absent;
        document.getElementById('home-att-pct').textContent = totAtt > 0 ? Math.round((att.present / totAtt) * 100) + '%' : '—';
        document.getElementById('home-att-sub').textContent = totAtt > 0 ? ('Болел: ' + att.sick + ' • Проп: ' + att.absent) : 'Нет записей';

        // Ближайшие БЖБ и ТЖБ из расписания журнала
        const upWrap = document.getElementById('home-upcoming-wrap');
        const kzNow = getKZNow();
        const todayKey = kzNow.getUTCFullYear() * 10000 + (kzNow.getUTCMonth() + 1) * 100 + kzNow.getUTCDate();
        const upcoming = [];
        list.forEach(s => {
            (s.sorList || []).forEach(x => {
                const p = x.date.split('.');
                if (p.length === 3) {
                    const k = Number(p[2]) * 10000 + Number(p[1]) * 100 + Number(p[0]);
                    if (k >= todayKey) upcoming.push({ subj: s.name, kind: 'БЖБ', date: p[0] + '.' + p[1], key: k });
                }
            });
            (s.sochList || []).forEach(x => {
                const p = x.date.split('.');
                if (p.length === 3) {
                    const k = Number(p[2]) * 10000 + Number(p[1]) * 100 + Number(p[0]);
                    if (k >= todayKey) upcoming.push({ subj: s.name, kind: 'ТЖБ', date: p[0] + '.' + p[1], key: k });
                }
            });
        });
        upcoming.sort((a, b) => a.key - b.key);
        if (upcoming.length > 0) {
            upWrap.innerHTML = `
                <div class="sec-label"><span>Ближайшие контрольные</span></div>
                <div class="card" style="padding:11px 15px;">
                    ${upcoming.slice(0, 3).map(u => `
                        <div style="display:flex;justify-content:space-between;align-items:center;padding:4px 0;">
                            <span style="font-size:13px;font-weight:700;">${esc(u.subj)}</span>
                            <span class="micro-tag" style="color:${u.kind === 'ТЖБ' ? 'var(--green)' : 'var(--accent)'};">${u.kind} • ${u.date}</span>
                        </div>
                    `).join('')}
                </div>
            `;
        } else {
            upWrap.innerHTML = '';
        }

        // Радар предметов на грани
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
                        <div style="font-size:14px;font-weight:700;">${esc(s.name)}</div>
                        <div style="font-size:12px;color:var(--muted);">${up ? 'До пятёрки осталось ' + (84.5 - s.pct).toFixed(1) + '%' : 'Опасная зона — близко к тройке'}</div>
                    </div>
                    <div style="font-size:15px;font-weight:800;color:${up ? 'var(--green)' : 'var(--orange)'};">${s.pct.toFixed(1)}%</div>
                `;
                el.onclick = () => openSubjectSheet(s);
                radar.appendChild(el);
            });
        } else {
            radar.innerHTML = '<div class="card" style="font-size:13px;color:var(--muted);">Пограничных предметов сейчас нет.</div>';
        }

        // Последние оценки (с поддержкой режима Интрига)
        const recBox = document.getElementById('home-recent');
        if (recent.length > 0) {
            recBox.innerHTML = '';
            recent.forEach(r => {
                const lbl = r.type === 'fo' ? 'ФО' : (r.type === 'sor' ? 'БЖБ' : 'ТЖБ');
                const ratio = r.max > 0 ? r.mark / r.max : 0;
                const col = ratio >= 0.85 ? 'var(--green)' : (ratio >= 0.65 ? 'var(--accent)' : 'var(--orange)');
                const isBlur = intrigueMode && (r.type === 'sor' || r.type === 'soch');
                const card = document.createElement('div');
                card.className = 'card';
                card.style.cssText = 'padding:12px 15px;margin-bottom:8px;display:flex;justify-content:space-between;align-items:center;';
                card.innerHTML = `
                    <div style="min-width:0;padding-right:10px;">
                        <div style="font-size:14px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(r.subjName)}</div>
                        <div style="font-size:12px;color:var(--muted);margin-top:2px;">${lbl} • ${r.dateShort}${r.comment ? ' • ' + esc(r.comment) : ''}</div>
                    </div>
                    <div class="${isBlur ? 'blur-grade' : ''}" style="background:var(--surface2);color:${col};padding:5px 10px;border-radius:10px;font-size:13px;font-weight:800;flex-shrink:0;">${r.mark}/${r.max}</div>
                `;
                if (isBlur) {
                    card.onclick = () => { haptic('tap'); card.lastElementChild.classList.add('revealed'); };
                }
                recBox.appendChild(card);
            });
        } else {
            recBox.innerHTML = '<div class="card" style="font-size:13px;color:var(--muted);">Здесь появятся свежие оценки из журнала.</div>';
        }

        // Список предметов на вкладке Оценки (процент + сколько БЖБ/ТЖБ осталось)
        const gList = document.getElementById('grades-list');
        gList.innerHTML = '';
        if (list.length === 0) {
            gList.innerHTML = '<div class="card" style="font-size:13px;color:var(--muted);">В этой четверти пока нет предметов.</div>';
        }
        list.forEach(s => {
            const row = document.createElement('div');
            row.className = 'subj-item';
            const isCredit = s.scoreType === 'credit';
            const col = isCredit ? 'var(--green)' : (s.mark === 5 ? 'var(--green)' : (s.mark === 4 ? 'var(--accent)' : (s.mark ? 'var(--orange)' : 'var(--muted)')));
            const rLbl = isCredit ? 'ЗЧ' : (s.mark || '—');
            const pctTxt = isCredit ? 'Зачёт' : (s.pct !== null ? s.pct.toFixed(1) + '%' : 'Нет баллов');

            let remTxt = 'Всё сдано';
            if (isCredit) {
                remTxt = 'Без экзаменов';
            } else if (s.remSor > 0 || s.remSoch > 0) {
                const parts = [];
                if (s.remSor > 0) parts.push(s.remSor + ' БЖБ');
                if (s.remSoch > 0) parts.push(s.remSoch + ' ТЖБ');
                remTxt = 'Осталось: ' + parts.join(', ');
            }

            row.innerHTML = `
                <div style="flex:1;min-width:0;">
                    <div style="font-size:15px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-bottom:5px;">${esc(s.name)}</div>
                    <div>
                        <span class="micro-tag" style="color:${col};">${pctTxt}</span>
                        <span class="micro-tag">${remTxt}</span>
                    </div>
                </div>
                ${ringSVG(isCredit ? 100 : s.pct, rLbl, col, 48)}
            `;
            row.onclick = () => openSubjectSheet(s);
            gList.appendChild(row);
        });

        // Заполняем селект предметов для заметок ДЗ
        const sel = document.getElementById('hw-subj');
        if (sel && list.length > 0 && sel.options.length <= 1) {
            list.forEach(s => {
                const o = document.createElement('option');
                o.value = s.name;
                o.textContent = s.name;
                sel.appendChild(o);
            });
        }

        renderScheduleTab();
    }

    window.__bosOnData = function (gotMarks) {
        renderAll();
        if (gotMarks && app.classList.contains('minimized')) {
            showToast('Оценки загружены! Нажми «В BilimOS»');
        }
    };
    renderAll();

    // Обновление таймера до звонка каждые 15 секунд
    setInterval(renderHomeScheduleWidget, 15000);

    // =========================================================================
    // 10. ЗАМЕТКИ ДЗ НА ВКЛАДКЕ РАСПИСАНИЯ
    // =========================================================================
    function renderHw() {
        let list = [];
        try { list = JSON.parse(localStorage.getItem('bos_hw_v6') || '[]'); } catch (e) {}
        const box = document.getElementById('hw-list');
        box.innerHTML = '';
        if (!list.length) {
            box.innerHTML = '<div style="font-size:12px;color:var(--muted);">Заданий пока нет.</div>';
            return;
        }
        list.forEach((it, idx) => {
            const row = document.createElement('div');
            row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;padding:9px 0;border-bottom:1px solid var(--border);gap:10px;';
            row.innerHTML = `
                <div style="display:flex;align-items:center;gap:10px;flex:1;min-width:0;cursor:pointer;">
                    <span style="width:22px;height:22px;border-radius:7px;border:2px solid ${it.done ? 'var(--green)' : 'var(--surface3)'};background:${it.done ? 'var(--green)' : 'transparent'};color:#fff;display:flex;align-items:center;justify-content:center;flex-shrink:0;">${it.done ? ICONS.check : ''}</span>
                    <div style="min-width:0;opacity:${it.done ? 0.45 : 1};text-decoration:${it.done ? 'line-through' : 'none'};">
                        <div style="font-size:13px;font-weight:700;word-break:break-word;">${esc(it.text)}</div>
                        <div style="font-size:11px;color:var(--muted);">${esc(it.subj)}</div>
                    </div>
                </div>
                <button style="background:none;border:none;color:var(--muted);padding:4px;">${ICONS.close}</button>
            `;
            row.firstElementChild.onclick = () => {
                haptic('tick');
                list[idx].done = !list[idx].done;
                localStorage.setItem('bos_hw_v6', JSON.stringify(list));
                renderHw();
            };
            row.lastElementChild.onclick = () => {
                haptic('tick');
                list.splice(idx, 1);
                localStorage.setItem('bos_hw_v6', JSON.stringify(list));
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
        let list = [];
        try { list = JSON.parse(localStorage.getItem('bos_hw_v6') || '[]'); } catch (e) {}
        list.unshift({ subj: document.getElementById('hw-subj').value, text: inp.value.trim(), done: false });
        localStorage.setItem('bos_hw_v6', JSON.stringify(list));
        inp.value = '';
        renderHw();
    };
})();
