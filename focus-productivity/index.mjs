/**
 * @file index.mjs
 * @description Entry point of the Focus & Productivity plugin.
 * @license The MIT License (MIT) - [https://github.com/subversivo58/pluggeding-plugins/blob/main/LICENSE]
 * @copyright Copyright (c) 2026 Lauro Moraes - [https://github.com/subversivo58]
 */
const STORAGE_KEY = 'focus_v1';

const MODE_LABELS = {
    focus: 'Focus',
    short: 'Short break',
    long: 'Long break'
};

/**
 * Formats a date as a local calendar date in `YYYY-MM-DD` form.
 * @param {Date} [d=new Date()] - Date to format.
 * @returns {string} Local calendar date.
 */
function todayISO(d = new Date()) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}

/**
 * Generates a unique identifier for a focus session.
 * @returns {string} A unique identifier.
 */
function uid() {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * Creates the default timer settings and an empty session history.
 * @returns {{settings: Object, history: Object[]}} Initial plugin data.
 */
function defaultData() {
    return {
        settings: {
            focusMin: 25,
            shortMin: 5,
            longMin: 15,
            cyclesBeforeLong: 4,
            soundEnabled: true,
            autoSwitch: true
        },
        history: []
    };
}

const state = {
    tab: 'timer', // 'timer' | 'stats' | 'settings'
    mode: 'focus',
    running: false,
    paused: false,
    remainingSec: 25 * 60,
    totalSec: 25 * 60,
    startedElapsedSec: 0,
    lastTickMs: null,
    completedFocusCycles: 0,
    sessionLabel: '',
    bannerNotice: '',
    data: defaultData()
};

/**
 * Creates a DOM element, applies its attributes, and appends its child nodes.
 * @param {string} tag - DOM tag name.
 * @param {Object<string, string|number|boolean>} [attrs={}] - Element attributes and supported property values.
 * @param {Node[]} [children=[]] - Child nodes to append.
 * @returns {HTMLElement} The created element.
 */
function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
        if (v === null || v === undefined) continue;
        if (k === 'text') node.textContent = v;
        else if (k === 'class') node.className = v;
        else node.setAttribute(k, v);
    }
    for (const c of children) node.append(c);
    return node;
}

/**
 * Finds or creates the plugin root element.
 * @returns {HTMLElement} The plugin root element.
 */
function getRoot() {
    let root = document.querySelector('[id^="app-"]') || document.getElementById('app') || document.getElementById('pg-plugin-root');
    if (!root) {
        root = document.createElement('div');
        root.id = 'pg-plugin-root';
        document.body.append(root);
    }
    return root;
}

/**
 * Saves the current timer settings and session history through the Pluggeding SDK.
 * @returns {Promise<void>}
 */
async function persist() {
    await window.pluggeding.storage.set(STORAGE_KEY, state.data);
}

/**
 * Returns the configured duration for a focus or break mode.
 * @param {'focus'|'short'|'long'} mode - Timer mode.
 * @returns {number} Duration in seconds.
 */
function modeDurationSec(mode) {
    const s = state.data.settings;
    if (mode === 'short') return Math.max(1, Number(s.shortMin) || 5) * 60;
    if (mode === 'long') return Math.max(1, Number(s.longMin) || 15) * 60;
    return Math.max(1, Number(s.focusMin) || 25) * 60;
}

/**
 * Formats a duration as zero-padded minutes and seconds.
 * @param {number} sec - Duration in seconds.
 * @returns {string} Time formatted as `MM:SS`.
 */
function formatMMSS(sec) {
    const safe = Math.max(0, Math.ceil(sec));
    const m = Math.floor(safe / 60);
    const s = safe % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/**
 * Formats a duration in minutes as minutes or hours and minutes.
 * @param {number} min - Duration in minutes.
 * @returns {string} Human-readable duration.
 */
function formatMinutesPretty(min) {
    const m = Math.round(min);
    if (m < 60) return `${m} min`;
    const h = Math.floor(m / 60);
    const rem = m % 60;
    return rem ? `${h}h ${rem}m` : `${h}h`;
}

/**
 * Plays the completion chime when sound notifications are enabled.
 * @returns {void}
 */
function playBell() {
    if (!state.data.settings.soundEnabled) return;
    try {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return;
        const ctx = new Ctx();
        const now = ctx.currentTime;
        [0, 0.22].forEach((offset, idx) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.value = idx === 0 ? 660 : 880;
            gain.gain.setValueAtTime(0.001, now + offset);
            gain.gain.exponentialRampToValueAtTime(0.18, now + offset + 0.02);
            gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.35);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(now + offset);
            osc.stop(now + offset + 0.36);
        });
    } catch {
        // AudioContext may be blocked until user gesture
    }
}

/**
 * Displays an in-app completion message and a browser notification when permitted.
 * @param {string} title - Notification title.
 * @param {string} body - Notification message.
 * @returns {void}
 */
function notifyCompletion(title, body) {
    state.bannerNotice = `${title} — ${body}`;
    try {
        if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
            new Notification(title, { body });
        }
    } catch {
        // Ignore inside sandboxed contexts where Notification throws
    }
}

/**
 * Selects a timer mode and optionally resets its countdown.
 * @param {'focus'|'short'|'long'} mode - Mode to activate.
 * @param {boolean} [reset=true] - Whether to reset the timer state and duration.
 * @returns {void}
 */
function selectMode(mode, reset = true) {
    state.mode = mode;
    if (reset) {
        state.running = false;
        state.paused = false;
        state.lastTickMs = null;
        state.totalSec = modeDurationSec(mode);
        state.remainingSec = state.totalSec;
        state.startedElapsedSec = 0;
    }
}

/**
 * Adds a focus or break session to history and persists the updated data.
 * @param {number} elapsedSec - Actual elapsed time in seconds.
 * @param {boolean} completed - Whether the session reached its full duration.
 * @returns {Promise<boolean>} Whether the session was recorded.
 */
async function recordSession(elapsedSec, completed) {
    const minutes = Math.max(1, Math.round(elapsedSec / 60));
    if (elapsedSec < 15 && !completed) return false;
    state.data.history.unshift({
        id: uid(),
        date: todayISO(),
        finishedAt: new Date().toISOString(),
        mode: state.mode,
        label: state.sessionLabel.trim() || MODE_LABELS[state.mode],
        seconds: Math.round(elapsedSec),
        minutes,
        completed
    });
    if (state.data.history.length > 300) state.data.history.length = 300;
    await persist();
    return true;
}

/**
 * Completes the active interval, records it, plays the chime, and selects the next mode.
 * @returns {Promise<void>}
 */
async function completeCurrentInterval() {
    const completedMode = state.mode;
    const elapsed = state.totalSec;
    state.running = false;
    state.paused = false;
    state.lastTickMs = null;
    state.remainingSec = 0;

    await recordSession(elapsed, true);
    playBell();

    if (completedMode === 'focus') {
        state.completedFocusCycles += 1;
        const needLong = state.completedFocusCycles % Math.max(1, Number(state.data.settings.cyclesBeforeLong) || 4) === 0;
        const nextMode = needLong ? 'long' : 'short';
        notifyCompletion('Focus session completed!', `Time for a ${MODE_LABELS[nextMode].toLowerCase()}.`);
        if (state.data.settings.autoSwitch) selectMode(nextMode, true);
        else selectMode('focus', true);
    } else {
        notifyCompletion(`${MODE_LABELS[completedMode]} completed!`, 'Ready to start a new focus cycle.');
        if (state.data.settings.autoSwitch) selectMode('focus', true);
        else selectMode(completedMode, true);
    }
    render();
}

/**
 * Advances the running countdown and updates the timer ring and display.
 * @returns {void}
 */
function tickTimer() {
    if (!state.running || state.paused || state.lastTickMs === null) return;
    const now = Date.now();
    const dt = (now - state.lastTickMs) / 1000;
    state.lastTickMs = now;
    state.remainingSec = Math.max(0, state.remainingSec - dt);
    state.startedElapsedSec += dt;

    if (state.remainingSec <= 0) {
        completeCurrentInterval();
        return;
    }

    const timeNode = document.querySelector('.fp-time-display');
    const ringFg = document.querySelector('.fp-ring-fg');
    if (timeNode) timeNode.textContent = formatMMSS(state.remainingSec);
    if (ringFg) {
        const circumference = 2 * Math.PI * 96;
        const pct = state.totalSec > 0 ? (state.totalSec - state.remainingSec) / state.totalSec : 0;
        ringFg.style.strokeDashoffset = String(circumference * (1 - pct));
    }
}

/**
 * Calculates today's and the last seven days' focus totals and session counts.
 * @returns {{todayMinutes: number, todaySessions: number, weekMinutes: number, weekSessions: number, days: Object[]}} Aggregated focus statistics.
 */
function statsSummary() {
    const today = todayISO();
    const now = new Date();
    const dayKeys = [];
    for (let i = 6; i >= 0; i--) {
        const d = new Date(now);
        d.setDate(d.getDate() - i);
        dayKeys.push({
            iso: todayISO(d),
            label: d.toLocaleDateString('en-US', { weekday: 'short' }).replace('.', '')
        });
    }
    const weekStart = dayKeys[0].iso;

    let todaySec = 0;
    let todaySessions = 0;
    let weekSec = 0;
    let weekSessions = 0;
    const byDay = new Map(dayKeys.map(k => [k.iso, 0]));

    for (const h of state.data.history) {
        if (h.mode !== 'focus') continue;
        const sec = Number(h.seconds) || (Number(h.minutes) || 0) * 60;
        if (h.date === today) {
            todaySec += sec;
            todaySessions += 1;
        }
        if (h.date >= weekStart) {
            weekSec += sec;
            weekSessions += 1;
            byDay.set(h.date, (byDay.get(h.date) || 0) + sec / 60);
        }
    }

    return {
        todayMinutes: Math.round(todaySec / 60),
        todaySessions,
        weekMinutes: Math.round(weekSec / 60),
        weekSessions,
        days: dayKeys.map(d => ({ ...d, minutes: Math.round(byDay.get(d.iso) || 0) }))
    };
}

/**
 * Builds the timer tab, including mode selection, countdown controls, and quick statistics.
 * @returns {HTMLElement[]} Timer tab elements.
 */
function renderTimerTab() {
    const isBreak = state.mode !== 'focus';
    const modeRow = el('div', { class: 'fp-modes' }, ['focus', 'short', 'long'].map(m => {
        const b = el('button', {
            type: 'button',
            class: `fp-mode-btn${state.mode === m ? ` active${m !== 'focus' ? ' break' : ''}` : ''}`,
            text: MODE_LABELS[m]
        });
        b.addEventListener('click', () => {
            selectMode(m, true);
            render();
        });
        return b;
    }));

    const radius = 96;
    const circumference = 2 * Math.PI * radius;
    const progress = state.totalSec > 0 ? Math.min(1, Math.max(0, (state.totalSec - state.remainingSec) / state.totalSec)) : 0;

    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', '0 0 220 220');
    svg.setAttribute('class', 'fp-ring-svg');

    const bgCircle = document.createElementNS(svgNS, 'circle');
    bgCircle.setAttribute('cx', '110');
    bgCircle.setAttribute('cy', '110');
    bgCircle.setAttribute('r', String(radius));
    bgCircle.setAttribute('class', 'fp-ring-bg');

    const fgCircle = document.createElementNS(svgNS, 'circle');
    fgCircle.setAttribute('cx', '110');
    fgCircle.setAttribute('cy', '110');
    fgCircle.setAttribute('r', String(radius));
    fgCircle.setAttribute('class', `fp-ring-fg${isBreak ? ' break' : ''}`);
    fgCircle.style.strokeDasharray = String(circumference);
    fgCircle.style.strokeDashoffset = String(circumference * (1 - progress));
    svg.append(bgCircle, fgCircle);

    const ring = el('div', { class: 'fp-ring-wrap' }, [
        svg,
        el('div', { class: 'fp-ring-center' }, [
            el('div', { class: 'fp-time-display', text: formatMMSS(state.remainingSec) }),
            el('div', {
                class: 'fp-mode-sub',
                text: `${MODE_LABELS[state.mode]} • Cycle ${(state.completedFocusCycles % state.data.settings.cyclesBeforeLong) + 1}/${state.data.settings.cyclesBeforeLong}`
            })
        ])
    ]);

    const labelIn = el('input', {
        type: 'text',
        class: 'fp-input fp-session-label',
        value: state.sessionLabel,
        placeholder: 'What are you working on? (optional)'
    });
    labelIn.addEventListener('input', () => { state.sessionLabel = labelIn.value; });

    const controls = el('div', { class: 'fp-controls' });
    if (!state.running) {
        const startBtn = el('button', {
            type: 'button',
            class: `fp-btn fp-btn-primary${isBreak ? ' break' : ''}`,
            text: 'Start session'
        });
        startBtn.addEventListener('click', () => {
            state.bannerNotice = '';
            state.running = true;
            state.paused = false;
            state.lastTickMs = Date.now();
            render();
        });
        controls.append(startBtn);
    } else if (!state.paused) {
        const pauseBtn = el('button', {
            type: 'button',
            class: `fp-btn fp-btn-primary${isBreak ? ' break' : ''}`,
            text: 'Pause'
        });
        pauseBtn.addEventListener('click', () => {
            tickTimer();
            state.paused = true;
            state.lastTickMs = null;
            render();
        });
        controls.append(pauseBtn);
    } else {
        const resumeBtn = el('button', {
            type: 'button',
            class: `fp-btn fp-btn-primary${isBreak ? ' break' : ''}`,
            text: 'Resume'
        });
        resumeBtn.addEventListener('click', () => {
            state.paused = false;
            state.lastTickMs = Date.now();
            render();
        });
        controls.append(resumeBtn);
    }

    if (state.running || state.startedElapsedSec > 0) {
        const finishBtn = el('button', { type: 'button', class: 'fp-btn fp-btn-danger', text: 'End session' });
        finishBtn.addEventListener('click', async () => {
            const elapsed = state.startedElapsedSec;
            const logged = await recordSession(elapsed, false);
            selectMode(state.mode, true);
            state.bannerNotice = logged
                ? 'Session ended and focused time added to history.'
                : 'Session ended (sessions shorter than 15 seconds are not counted).';
            render();
        });
        controls.append(finishBtn);
    }

    const summary = statsSummary();
    const quickKpis = el('div', { class: 'fp-kpis' }, [
        el('div', { class: 'fp-kpi' }, [
            el('div', { class: 'fp-kpi-label', text: 'Focus today' }),
            el('div', { class: 'fp-kpi-value', text: formatMinutesPretty(summary.todayMinutes) })
        ]),
        el('div', { class: 'fp-kpi' }, [
            el('div', { class: 'fp-kpi-label', text: 'Sessions today' }),
            el('div', { class: 'fp-kpi-value', text: String(summary.todaySessions) })
        ]),
        el('div', { class: 'fp-kpi' }, [
            el('div', { class: 'fp-kpi-label', text: 'Focus this week' }),
            el('div', { class: 'fp-kpi-value', text: formatMinutesPretty(summary.weekMinutes) })
        ])
    ]);

    return [
        el('section', { class: 'fp-card fp-timer-card' }, [modeRow, ring, labelIn, controls]),
        quickKpis
    ];
}

/**
 * Builds the statistics tab with focus summaries, daily bars, and session history.
 * @returns {HTMLElement[]} Statistics tab elements.
 */
function renderStatsTab() {
    const summary = statsSummary();
    const maxMin = Math.max(25, ...summary.days.map(d => d.minutes));

    const bars = el('div', { class: 'fp-bars' }, summary.days.map(d => {
        const pct = Math.round((d.minutes / maxMin) * 100);
        const fill = el('div', { class: 'fp-bar-fill' });
        fill.style.height = `${pct}%`;
        return el('div', { class: 'fp-bar-col' }, [
            el('div', { class: 'fp-bar-val', text: d.minutes ? `${d.minutes}m` : '0' }),
            el('div', { class: 'fp-bar-track' }, [fill]),
            el('div', { class: 'fp-bar-lbl', text: d.label })
        ]);
    }));

    const clearBtn = el('button', { type: 'button', class: 'fp-btn fp-btn-sm fp-btn-danger', text: 'Clear history' });
    clearBtn.disabled = state.data.history.length === 0;
    clearBtn.addEventListener('click', async () => {
        state.data.history = [];
        await persist();
        render();
    });

    const histBox = el('div', { class: 'fp-history-list' });
    if (!state.data.history.length) {
        histBox.append(el('div', { class: 'fp-empty', text: 'No completed sessions yet. Start a focus cycle!' }));
    } else {
        for (const h of state.data.history.slice(0, 30)) {
            const del = el('button', { type: 'button', class: 'fp-btn fp-btn-sm', text: 'Remove' });
            del.addEventListener('click', async () => {
                state.data.history = state.data.history.filter(x => x.id !== h.id);
                await persist();
                render();
            });
            const dt = new Date(h.finishedAt).toLocaleString('en-US', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
            histBox.append(el('div', { class: 'fp-hist-row' }, [
                el('div', {}, [
                    el('div', { class: 'fp-hist-title', text: h.label || MODE_LABELS[h.mode] }),
                    el('div', { class: 'fp-hist-meta', text: `${MODE_LABELS[h.mode]} • ${h.minutes} min • ${h.completed ? 'Completed' : 'Ended'} • ${dt}` })
                ]),
                del
            ]));
        }
    }

    return [
        el('div', { class: 'fp-kpis' }, [
            el('div', { class: 'fp-kpi' }, [
                el('div', { class: 'fp-kpi-label', text: 'Focused time today' }),
                el('div', { class: 'fp-kpi-value', text: formatMinutesPretty(summary.todayMinutes) })
            ]),
            el('div', { class: 'fp-kpi' }, [
                el('div', { class: 'fp-kpi-label', text: 'Focused time (7 days)' }),
                el('div', { class: 'fp-kpi-value', text: formatMinutesPretty(summary.weekMinutes) })
            ]),
            el('div', { class: 'fp-kpi' }, [
                el('div', { class: 'fp-kpi-label', text: 'Sessions (7 days)' }),
                el('div', { class: 'fp-kpi-value', text: String(summary.weekSessions) })
            ])
        ]),
        el('section', { class: 'fp-card' }, [
            el('strong', { text: 'Focus over the last 7 days (minutes)' }),
            bars
        ]),
        el('section', { class: 'fp-card' }, [
            el('div', { class: 'fp-header' }, [
                el('strong', { text: `Session history (${state.data.history.length})` }),
                clearBtn
            ]),
            histBox
        ])
    ];
}

/**
 * Builds the settings tab for custom intervals, sound, and automatic mode switching.
 * @returns {HTMLElement[]} Settings tab elements.
 */
function renderSettingsTab() {
    const s = state.data.settings;
    const focusIn = el('input', { type: 'number', class: 'fp-input', min: '1', max: '120', value: String(s.focusMin) });
    const shortIn = el('input', { type: 'number', class: 'fp-input', min: '1', max: '60', value: String(s.shortMin) });
    const longIn = el('input', { type: 'number', class: 'fp-input', min: '1', max: '90', value: String(s.longMin) });
    const cyclesIn = el('input', { type: 'number', class: 'fp-input', min: '1', max: '10', value: String(s.cyclesBeforeLong) });

    const soundIn = el('input', { type: 'checkbox' });
    soundIn.checked = Boolean(s.soundEnabled);
    const autoIn = el('input', { type: 'checkbox' });
    autoIn.checked = Boolean(s.autoSwitch);

    const saveBtn = el('button', { type: 'button', class: 'fp-btn fp-btn-primary', text: 'Save settings' });
    saveBtn.addEventListener('click', async () => {
        s.focusMin = Math.min(120, Math.max(1, Number(focusIn.value) || 25));
        s.shortMin = Math.min(60, Math.max(1, Number(shortIn.value) || 5));
        s.longMin = Math.min(90, Math.max(1, Number(longIn.value) || 15));
        s.cyclesBeforeLong = Math.min(10, Math.max(1, Number(cyclesIn.value) || 4));
        s.soundEnabled = soundIn.checked;
        s.autoSwitch = autoIn.checked;
        await persist();
        if (!state.running) selectMode(state.mode, true);
        state.bannerNotice = 'Settings saved successfully.';
        state.tab = 'timer';
        render();
    });

    return [
        el('section', { class: 'fp-card' }, [
            el('strong', { text: 'Custom intervals' }),
            el('div', { class: 'fp-grid-2' }, [
                el('div', { class: 'fp-field' }, [el('label', { text: 'Focus (minutes)' }), focusIn]),
                el('div', { class: 'fp-field' }, [el('label', { text: 'Short break (minutes)' }), shortIn]),
                el('div', { class: 'fp-field' }, [el('label', { text: 'Long break (minutes)' }), longIn]),
                el('div', { class: 'fp-field' }, [el('label', { text: 'Cycles before long break' }), cyclesIn])
            ]),
            el('label', { class: 'fp-check-row' }, [soundIn, el('span', { text: 'Play a sound when an interval ends' })]),
            el('label', { class: 'fp-check-row' }, [autoIn, el('span', { text: 'Automatically switch modes when a session ends' })]),
            el('div', {}, [saveBtn])
        ])
    ];
}

/**
 * Renders the active tab and any completion notice.
 * @returns {void}
 */
function render() {
    const root = getRoot();
    const tabs = [
        { id: 'timer', label: 'Timer' },
        { id: 'stats', label: 'History & Statistics' },
        { id: 'settings', label: 'Settings' }
    ].map(t => {
        const b = el('button', { type: 'button', class: `fp-tab${state.tab === t.id ? ' active' : ''}`, text: t.label });
        b.addEventListener('click', () => { state.tab = t.id; render(); });
        return b;
    });

    const children = [
        el('header', { class: 'fp-header' }, [el('div', { class: 'fp-tabs' }, tabs)])
    ];

    if (state.bannerNotice) {
        const closeNotice = el('button', { type: 'button', class: 'fp-btn fp-btn-sm', text: 'OK' });
        closeNotice.addEventListener('click', () => { state.bannerNotice = ''; render(); });
        children.push(el('div', { class: 'fp-banner-alert' }, [
            el('span', { text: state.bannerNotice }),
            closeNotice
        ]));
    }

    const body = state.tab === 'timer'
        ? renderTimerTab()
        : state.tab === 'stats'
            ? renderStatsTab()
            : renderSettingsTab();

    children.push(...body);
    root.replaceChildren(el('div', { class: 'fp-app' }, children));
}

let initialized = false;
/**
 * Restores saved timer data, renders the plugin, and starts the timer tick loop.
 * @returns {Promise<void>}
 */
async function onInit() {
    if (initialized) return;
    initialized = true;
    try {
        const saved = await window.pluggeding.storage.get(STORAGE_KEY);
        if (saved && typeof saved === 'object') {
            state.data = {
                settings: { ...defaultData().settings, ...(saved.settings || {}) },
                history: Array.isArray(saved.history) ? saved.history : []
            };
        } else {
            await persist();
        }
    } catch {
        state.data = defaultData();
    }
    selectMode('focus', true);
    render();
    setInterval(tickTimer, 250);
}

document.addEventListener('pluggeding:init', onInit);
if (window.pluggeding?.initialized) onInit();
