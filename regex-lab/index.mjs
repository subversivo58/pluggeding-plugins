/**
 * @file index.mjs
 * @description Entry point of the Regex Lab plugin.
 * @license The MIT License (MIT) - [https://github.com/subversivo58/pluggeding-plugins/blob/main/LICENSE]
 * @copyright Copyright (c) 2026 Lauro Moraes - [https://github.com/subversivo58]
 */
const STORAGE_KEY = 'regex_lab_v1';

const FLAGS_META = [
    { id: 'g', label: 'g', title: 'Global (todas as ocorrências)' },
    { id: 'i', label: 'i', title: 'Case insensitive' },
    { id: 'm', label: 'm', title: 'Multiline (^ e $ por linha)' },
    { id: 's', label: 's', title: 'DotAll (. inclui quebras de linha)' },
    { id: 'u', label: 'u', title: 'Unicode' }
];

const EXAMPLES = [
    {
        title: 'Valid email',
        pattern: '([\\w.%+-]+)@([a-zA-Z0-9.-]+\\.[a-zA-Z]{2,})',
        flags: 'g',
        sample: 'Contacts: ana.silva@company.com, support@pluggeding.org, and invalid@domain.',
        note: 'Captures the username in group 1 and the domain in group 2.'
    },
    {
        title: 'Date DD/MM/AAAA',
        pattern: '\\b(\\d{2})/(\\d{2})/(\\d{4})\\b',
        flags: 'g',
        sample: 'Meeting on 12/05/2026 and final delivery on 01/18/2027.',
        note: 'Captures day, month, and year in 3 separate groups.'
    },
    {
        title: 'Cores HEX (#RGB / #RRGGBB)',
        pattern: '#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\\b',
        flags: 'gi',
        sample: 'Palette: #01875f, #FF5733, #abc, and invalid #12345.',
        note: 'Identifies 3- or 6-digit hexadecimal color codes.'
    },
    {
        title: 'CPF formatado',
        pattern: '\\b\\d{3}\\.\\d{3}\\.\\d{3}-\\d{2}\\b',
        flags: 'g',
        sample: 'Documento: 123.456.789-00 e outro teste 999.888.777-66.',
        note: 'Matches the standard 000.000.000-00 format.'
    },
    {
        title: 'Links HTTP/HTTPS',
        pattern: 'https?://[\\w.-]+(?:/[\\w./?%&=-]*)?',
        flags: 'gi',
        sample: 'Acesse https://pluggeding.org/docs?v=1 ou http://localhost:3000/teste.',
        note: 'Finds URLs starting with http:// or https://.'
    },
    {
        title: 'Tags HTML simples',
        pattern: '<([a-zA-Z][a-zA-Z0-9]*)\\b[^>]*>(.*?)</\\1>',
        flags: 'gs',
        sample: '<title>Pluggedin</title> e <strong>Foco</strong>.',
        note: 'Uses backreference \\1 to match opening and closing pairs.'
    }
];

/**
 * Handles the uid operation.
 */
function uid() {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * Handles the el operation.
 * @param {*} tag Input value for tag.
 * @param {*} attrs Input value for attrs.
 * @param {*} children Input value for children.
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
 * Handles the get root operation.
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
 * Handles the has storage perm operation.
 */
function hasStoragePerm() {
    return Boolean(window.pluggeding?.granted?.includes('storage:local'));
}

/**
 * Handles the copy text operation.
 * @param {*} text Input value for text.
 */
function copyText(text) {
    let copied = false;
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '0';
    ta.style.left = '-9999px';
    document.body.append(ta);
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, text.length);
    try {
        copied = document.execCommand('copy');
    } catch {
        copied = false;
    }
    ta.remove();
    if (!copied && navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(text).catch(() => {});
    }
}

const state = {
    tab: 'lab', // 'lab' | 'examples' | 'saved'
    pattern: EXAMPLES[0].pattern,
    flags: new Set(['g']),
    testText: EXAMPLES[0].sample,
    favorites: [],
    history: [],
    flash: ''
};

/**
 * Handles the persist optional operation.
 */
async function persistOptional() {
    if (!hasStoragePerm()) return;
    try {
        await window.pluggeding.storage.set(STORAGE_KEY, {
            favorites: state.favorites,
            history: state.history
        });
    } catch {
        // Optional storage revoked or unavailable; keep in session memory
    }
}

/**
 * Handles the show flash operation.
 * @param {*} msg Input value for msg.
 */
function showFlash(msg) {
    state.flash = msg;
    render();
    setTimeout(() => {
        if (state.flash === msg) {
            state.flash = '';
            render();
        }
    }, 2000);
}

/**
 * Handles the flags string operation.
 */
function flagsString() {
    return FLAGS_META.map(f => f.id).filter(id => state.flags.has(id)).join('');
}

/**
 * Handles the evaluate regex operation.
 * @param {*} pattern Input value for pattern.
 * @param {*} flags Input value for flags.
 * @param {*} text Input value for text.
 */
function evaluateRegex(pattern, flags, text) {
    if (!pattern) {
        return { valid: false, empty: true, error: 'Enter a regular expression above.', matches: [] };
    }
    let re;
    try {
        re = new RegExp(pattern, flags);
    } catch (err) {
        return { valid: false, empty: false, error: err?.message || 'Invalid regular expression.', matches: [] };
    }

    const matches = [];
    if (!flags.includes('g')) {
        const m = re.exec(text);
        if (m) {
            matches.push({
                full: m[0],
                index: m.index,
                end: m.index + m[0].length,
                groups: m.slice(1),
                named: m.groups ? { ...m.groups } : null
            });
        }
    } else {
        let m;
        let guard = 0;
        while ((m = re.exec(text)) !== null && guard < 1000) {
            matches.push({
                full: m[0],
                index: m.index,
                end: m.index + m[0].length,
                groups: m.slice(1),
                named: m.groups ? { ...m.groups } : null
            });
            if (m[0].length === 0) re.lastIndex += 1;
            guard += 1;
        }
    }
    return { valid: true, matches };
}

/**
 * Handles the explain regex operation.
 * @param {*} pattern Input value for pattern.
 * @param {*} flags Input value for flags.
 */
function explainRegex(pattern, flags) {
    const items = [];
    const tokens = [
        [/\^/g, '^', 'Start-of-text or line anchor (with the m flag).'],
        [/\$/g, '$', 'End-of-text or line anchor (with the m flag).'],
        [/\\d/g, '\\d', 'Any numeric digit (0 to 9).'],
        [/\\D/g, '\\D', 'Any character that is NOT a digit.'],
        [/\\w/g, '\\w', 'Alphanumeric character or underscore (a-z, A-Z, 0-9, _).'],
        [/\\s/g, '\\s', 'Whitespace, tab, or line break.'],
        [/\\b/g, '\\b', 'Word boundary (between a letter/digit and a separator).'],
        [/\\\+/g, '\\+', 'Sinal literal "+"'],
        [/\(\?:/g, '(?:...)', 'Non-capturing group (logical grouping).'],
        [/\(\?</g, '(?<nome>...)', 'Named capturing group.'],
        [/\((?!\?)/g, '(...)', 'Grupo de captura enumerado.'],
        [/\[[^\]]+\]/g, '[...]', 'Conjunto/classe de caracteres permitidos.'],
        [/\{\d+,?\d*\}/g, '{m,n}', 'Quantifier for exact or ranged repetitions.'],
        [/\+/g, '+', 'Quantificador: 1 ou mais ocorrências.'],
        [/\*/g, '*', 'Quantificador: 0 ou mais ocorrências.'],
        [/\?/g, '?', 'Optional quantifier (0 or 1) or non-greedy mode.'],
        [/\|/g, '|', 'Logical alternation ("OR").'],
        [/\./g, '.', 'Matches any character (except line breaks without the s flag).']
    ];

    for (const [re, sym, desc] of tokens) {
        if (re.test(pattern)) items.push({ sym, desc });
    }
    for (const f of FLAGS_META) {
        if (flags.includes(f.id)) items.push({ sym: `flag ${f.id}`, desc: f.title });
    }
    return items;
}

/**
 * Handles the render highlighted text operation.
 * @param {*} box Input value for box.
 * @param {*} text Input value for text.
 * @param {*} matches Input value for matches.
 */
function renderHighlightedText(box, text, matches) {
    if (!matches.length) {
        box.textContent = text || '(vazio)';
        return;
    }
    const frag = document.createDocumentFragment();
    let cursor = 0;
    matches.forEach((m, idx) => {
        if (m.index > cursor) frag.append(document.createTextNode(text.slice(cursor, m.index)));
        const chunk = m.full || '∅';
        const mark = el('mark', {
            class: idx % 2 === 0 ? 'rx-mark' : 'rx-mark rx-mark-alt',
            title: `Match #${idx + 1} (${m.index}..${m.end})`,
            text: chunk
        });
        frag.append(mark);
        cursor = m.end;
    });
    if (cursor < text.length) frag.append(document.createTextNode(text.slice(cursor)));
    box.replaceChildren(frag);
}

/**
 * Handles the refresh live outputs operation.
 */
function refreshLiveOutputs() {
    const flags = flagsString();
    const res = evaluateRegex(state.pattern, flags, state.testText);

    const statusBar = document.querySelector('.rx-status');
    const hlBox = document.querySelector('.rx-highlight-box');
    const matchesBox = document.querySelector('.rx-matches-list');
    const explainBox = document.querySelector('.rx-explain-list');
    const flagsPreview = document.querySelector('.rx-flags-preview');

    if (flagsPreview) flagsPreview.textContent = flags;
    if (!statusBar || !hlBox || !matchesBox || !explainBox) return;

    if (!res.valid) {
        statusBar.className = 'rx-status err';
        statusBar.replaceChildren(
            el('span', { text: res.empty ? res.error : `Error na expressão: ${res.error}` }),
            el('span', { text: state.flash || (hasStoragePerm() ? 'Armazenamento active' : 'Session mode') })
        );
        hlBox.textContent = state.testText;
        matchesBox.replaceChildren(el('span', { class: 'rx-note', text: 'No correspondência.' }));
    } else {
        statusBar.className = 'rx-status ok';
        statusBar.replaceChildren(
            el('span', { text: `${res.matches.length} correspondência(s) encontrada(s)` }),
            el('span', { text: state.flash || (hasStoragePerm() ? 'Armazenamento active' : 'Session mode') })
        );
        renderHighlightedText(hlBox, state.testText, res.matches);

        if (!res.matches.length) {
            matchesBox.replaceChildren(el('span', { class: 'rx-note', text: 'Valid pattern, but no matches in the test text.' }));
        } else {
            matchesBox.replaceChildren(...res.matches.slice(0, 60).map((m, idx) => {
                const body = [
                    el('div', { class: 'rx-match-head' }, [
                        el('span', { text: `Match #${idx + 1}` }),
                        el('span', { text: `Índice ${m.index}..${m.end} (${m.full.length} chars)` })
                    ]),
                    el('div', { class: 'rx-code', text: m.full === '' ? '(string vazia)' : m.full })
                ];
                if (m.groups.length) {
                    m.groups.forEach((g, gi) => {
                        body.push(el('div', { text: `Grupo ${gi + 1}: ${g === undefined ? 'undefined' : `"${g}"`}` }));
                    });
                }
                if (m.named && Object.keys(m.named).length) {
                    body.push(el('div', { text: `Grupos nomeados: ${JSON.stringify(m.named)}` }));
                }
                return el('div', { class: 'rx-match-item' }, body);
            }));
        }
    }

    const exp = explainRegex(state.pattern, flags);
    if (!exp.length) {
        explainBox.replaceChildren(el('span', { class: 'rx-note', text: 'Literal match of exact text.' }));
    } else {
        explainBox.replaceChildren(...exp.map(item =>
            el('div', { class: 'rx-explain-row' }, [
                el('span', { class: 'rx-code', text: item.sym }),
                el('span', { text: item.desc })
            ])
        ));
    }
}

/**
 * Handles the render lab tab operation.
 * @param {*} app Input value for app.
 */
function renderLabTab(app) {
    const patternIn = el('input', {
        type: 'text',
        class: 'rx-pattern-input',
        value: state.pattern,
        placeholder: 'Write the regular expression...',
        spellcheck: 'false'
    });
    patternIn.addEventListener('input', () => {
        state.pattern = patternIn.value;
        refreshLiveOutputs();
    });

    const flagBtns = FLAGS_META.map(f => {
        const b = el('button', {
            type: 'button',
            class: `rx-flag-btn${state.flags.has(f.id) ? ' active' : ''}`,
            text: f.label,
            title: f.title
        });
        b.addEventListener('click', () => {
            if (state.flags.has(f.id)) state.flags.delete(f.id);
            else state.flags.add(f.id);
            b.classList.toggle('active', state.flags.has(f.id));
            refreshLiveOutputs();
        });
        return b;
    });

    const copyRegexBtn = el('button', { type: 'button', class: 'rx-btn rx-btn-sm', text: 'Copy regex' });
    copyRegexBtn.addEventListener('click', () => {
        copyText(`/${state.pattern}/${flagsString()}`);
        showFlash('Expression copied!');
    });

    const copyMatchesBtn = el('button', { type: 'button', class: 'rx-btn rx-btn-sm', text: 'Copy matches' });
    copyMatchesBtn.addEventListener('click', () => {
        const res = evaluateRegex(state.pattern, flagsString(), state.testText);
        if (!res.valid || !res.matches.length) return showFlash('No matches to copy.');
        copyText(res.matches.map(m => m.full).join('\n'));
        showFlash(`${res.matches.length} resultado(s) copied(s)!`);
    });

    const saveHistBtn = el('button', { type: 'button', class: 'rx-btn rx-btn-sm', text: 'Save to history' });
    saveHistBtn.addEventListener('click', async () => {
        if (!state.pattern) return;
        state.history.unshift({
            id: uid(),
            pattern: state.pattern,
            flags: flagsString(),
            sample: state.testText,
            savedAt: new Date().toISOString()
        });
        if (state.history.length > 40) state.history.length = 40;
        await persistOptional();
        showFlash('Saved to history!');
    });

    const favBtn = el('button', { type: 'button', class: 'rx-btn rx-btn-sm rx-btn-primary', text: '★ Favoritar' });
    favBtn.addEventListener('click', async () => {
        if (!state.pattern) return;
        state.favorites.unshift({
            id: uid(),
            title: `/${state.pattern}/${flagsString()}`,
            pattern: state.pattern,
            flags: flagsString(),
            sample: state.testText
        });
        await persistOptional();
        showFlash('Adicionado aos favorites!');
    });

    const patternCard = el('section', { class: 'rx-pattern-card' }, [
        el('div', { class: 'rx-pattern-row' }, [
            el('div', { class: 'rx-regex-box' }, [
                el('span', { class: 'rx-slash', text: '/' }),
                patternIn,
                el('span', { class: 'rx-slash', text: '/' }),
                el('span', { class: 'rx-flags-preview', text: flagsString() })
            ]),
            el('div', { class: 'rx-flags-bar' }, flagBtns)
        ]),
        el('div', { class: 'rx-pattern-row' }, [copyRegexBtn, copyMatchesBtn, saveHistBtn, favBtn]),
        el('div', { class: 'rx-status ok' })
    ]);

    const testTa = el('textarea', { class: 'rx-textarea', spellcheck: 'false', placeholder: 'Paste or type test text here...' });
    testTa.value = state.testText;
    testTa.addEventListener('input', () => {
        state.testText = testTa.value;
        refreshLiveOutputs();
    });

    const leftCol = el('div', { class: 'rx-card' }, [
        el('h3', { text: 'Test text' }),
        testTa,
        el('h3', { text: 'Destaque visual das correspondências' }),
        el('div', { class: 'rx-highlight-box' })
    ]);

    const rightCol = el('div', { class: 'rx-card' }, [
        el('h3', { text: 'Correspondências & Grupos capturados' }),
        el('div', { class: 'rx-matches-list' }),
        el('h3', { text: 'Pattern explanation' }),
        el('div', { class: 'rx-explain-list' })
    ]);

    app.append(patternCard, el('div', { class: 'rx-grid-2' }, [leftCol, rightCol]));
    refreshLiveOutputs();
}

/**
 * Handles the render examples tab operation.
 * @param {*} app Input value for app.
 */
function renderExamplesTab(app) {
    const grid = el('div', { class: 'rx-examples-grid' }, EXAMPLES.map(ex => {
        const useBtn = el('button', { type: 'button', class: 'rx-btn rx-btn-sm rx-btn-primary', text: 'Load in lab' });
        useBtn.addEventListener('click', () => {
            state.pattern = ex.pattern;
            state.flags = new Set(ex.flags.split(''));
            state.testText = ex.sample;
            state.tab = 'lab';
            render();
        });
        return el('article', { class: 'rx-example-card' }, [
            el('strong', { text: ex.title }),
            el('div', { class: 'rx-code', text: `/${ex.pattern}/${ex.flags}` }),
            el('div', { class: 'rx-note', text: ex.note }),
            el('div', {}, [useBtn])
        ]);
    }));

    app.append(el('div', { class: 'rx-card' }, [
        el('h3', { text: 'Pattern library' }),
        grid
    ]));
}

/**
 * Handles the render saved tab operation.
 * @param {*} app Input value for app.
 */
function renderSavedTab(app) {
    /**
      * Handles the make list operation.
     * @param {*} title Input value for title.
     * @param {*} list Input value for list.
     * @param {*} onDelete Input value for onDelete.
     */
    const makeList = (title, list, onDelete) => {
        const box = el('div', { class: 'rx-matches-list' });
        if (!list.length) {
            box.append(el('span', { class: 'rx-note', text: 'No records yet.' }));
        } else {
            for (const item of list) {
                const loadBtn = el('button', { type: 'button', class: 'rx-btn rx-btn-sm rx-btn-primary', text: 'Abrir' });
                loadBtn.addEventListener('click', () => {
                    state.pattern = item.pattern;
                    state.flags = new Set((item.flags || 'g').split(''));
                    state.testText = item.sample || '';
                    state.tab = 'lab';
                    render();
                });
                const delBtn = el('button', { type: 'button', class: 'rx-btn rx-btn-sm rx-btn-danger', text: 'Remove' });
                delBtn.addEventListener('click', () => onDelete(item.id));
                box.append(el('div', { class: 'rx-match-item' }, [
                    el('div', { class: 'rx-code', text: `/${item.pattern}/${item.flags}` }),
                    el('div', { class: 'rx-pattern-row' }, [loadBtn, delBtn])
                ]));
            }
        }
        return el('section', { class: 'rx-card' }, [el('h3', { text: title }), box]);
    };

    const notice = !hasStoragePerm()
        ? el('div', { class: 'rx-note', text: 'Optional permission "storage:local" is disabled: favorites e history são mantidos durante esta sessão.' })
        : null;

    if (notice) app.append(notice);
    app.append(
        makeList(`Favorites (${state.favorites.length})`, state.favorites, async (id) => {
            state.favorites = state.favorites.filter(x => x.id !== id);
            await persistOptional();
            render();
        }),
        makeList(`Test history (${state.history.length})`, state.history, async (id) => {
            state.history = state.history.filter(x => x.id !== id);
            await persistOptional();
            render();
        })
    );
}

/**
 * Handles the render operation.
 */
function render() {
    const root = getRoot();
    const tabs = [
        { id: 'lab', label: 'Lab' },
        { id: 'examples', label: 'Biblioteca de Exemplos' },
        { id: 'saved', label: `Favorites & History (${state.favorites.length + state.history.length})` }
    ].map(t => {
        const b = el('button', { type: 'button', class: `rx-tab${state.tab === t.id ? ' active' : ''}`, text: t.label });
        b.addEventListener('click', () => { state.tab = t.id; render(); });
        return b;
    });

    const app = el('div', { class: 'rx-app' }, [
        el('header', { class: 'rx-topbar' }, [el('div', { class: 'rx-tabs' }, tabs)])
    ]);

    if (state.tab === 'lab') renderLabTab(app);
    else if (state.tab === 'examples') renderExamplesTab(app);
    else renderSavedTab(app);

    root.replaceChildren(app);
}

let initialized = false;
/**
 * Handles the on init operation.
 */
async function onInit() {
    if (initialized) return;
    initialized = true;
    if (hasStoragePerm()) {
        try {
            const saved = await window.pluggeding.storage.get(STORAGE_KEY);
            if (saved && typeof saved === 'object') {
                if (Array.isArray(saved.favorites)) state.favorites = saved.favorites;
                if (Array.isArray(saved.history)) state.history = saved.history;
            }
        } catch {
            // Optional storage unavailable
        }
    }
    render();
}

document.addEventListener('pluggeding:init', onInit);
if (window.pluggeding?.initialized) onInit();
