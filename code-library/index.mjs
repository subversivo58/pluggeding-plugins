/**
 * @file index.mjs
 * @description Entry point of the Code Library plugin.
 * @license The MIT License (MIT) - [https://github.com/subversivo58/pluggeding-plugins/blob/main/LICENSE]
 * @copyright Copyright (c) 2026 Lauro Moraes - [https://github.com/subversivo58]
 */
const STORAGE_KEY = 'snippets_v1';

const LANGUAGES = [
    'JavaScript', 'TypeScript', 'Python', 'HTML', 'CSS', 'SQL', 'JSON', 'Bash', 'Other'
];

/**
 * Generates a unique identifier for a code snippet.
 * @returns {string} A unique identifier.
 */
function uid() {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Creates the initial sample snippets shown in a new library.
 * @returns {Object[]} Default code snippets.
 */
function defaultSnippets() {
    const now = new Date().toISOString();
    return [
        {
            id: uid(),
            title: 'Generic debounce',
            language: 'JavaScript',
            folder: 'Utilities',
            tags: ['performance', 'events', 'dom'],
            favorite: true,
            notes: 'Delays function execution until the user stops triggering events.',
            code: `export function debounce(fn, delay = 300) {\n  let timer = null;\n  return (...args) => {\n    clearTimeout(timer);\n    timer = setTimeout(() => fn(...args), delay);\n  };\n}`,
            updatedAt: now
        },
        {
            id: uid(),
            title: 'Safe nested dictionary access',
            language: 'Python',
            folder: 'Utilities',
            tags: ['dict', 'helper'],
            favorite: false,
            notes: 'Traverses nested keys and returns a default value when a key is missing.',
            code: `def deep_get(date, keys, default=None):\n    cur = date\n    for key in keys:\n        if isinstance(cur, dict) and key in cur:\n            cur = cur[key]\n        else:\n            return default\n    return cur`,
            updatedAt: now
        },
        {
            id: uid(),
            title: 'Monthly sales totals',
            language: 'SQL',
            folder: 'Database',
            tags: ['report', 'aggregation'],
            favorite: true,
            notes: 'Groups monthly revenue in chronological order.',
            code: `SELECT\n  DATE_TRUNC('month', created_at) AS month,\n  COUNT(*) AS orders,\n  SUM(total_cents) / 100.0 AS revenue\nFROM orders\nWHERE status = 'paid'\nGROUP BY 1\nORDER BY 1 DESC;`,
            updatedAt: now
        },
        {
            id: uid(),
            title: 'Automatic responsive grid',
            language: 'CSS',
            folder: 'UI / Styling',
            tags: ['grid', 'layout', 'responsive'],
            favorite: false,
            notes: 'Creates flexible columns that wrap automatically without media queries.',
            code: `.cards-grid {\n  display: grid;\n  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));\n  gap: 16px;\n}`,
            updatedAt: now
        }
    ];
}

const state = {
    snippets: defaultSnippets(),
    selectedId: null,
    scope: 'all', // 'all' | 'fav'
    filterFolder: 'all',
    filterLang: 'all',
    filterTag: 'all',
    search: '',
    flash: ''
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
 * Saves the current snippet collection through the Pluggeding SDK.
 * @returns {Promise<void>}
 */
async function persist() {
    await window.pluggeding.storage.set(STORAGE_KEY, { snippets: state.snippets });
}

/**
 * Displays a temporary status message and refreshes the interface.
 * @param {string} msg - Message to display.
 * @returns {void}
 */
function showFlash(msg) {
    state.flash = msg;
    render();
    setTimeout(() => {
        if (state.flash === msg) {
            state.flash = '';
            render();
        }
    }, 2200);
}

/**
 * Copies text to the clipboard, using a fallback when necessary.
 * @param {string} text - Text to copy.
 * @returns {void}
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

/**
 * Applies lightweight syntax highlighting to code inside a preformatted element.
 * @param {HTMLPreElement} preNode - Element that receives the highlighted code.
 * @param {string} code - Source code to highlight.
 * @returns {void}
 */
function renderHighlightedCode(preNode, code) {
    const frag = document.createDocumentFragment();
    const regex = /(\/\/[^\n]*|#[^\n]*|--[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b(?:const|let|var|function|return|export|import|from|if|else|for|while|switch|case|break|async|await|try|catch|class|new|def|in|is|not|and|or|None|True|False|SELECT|FROM|WHERE|GROUP|BY|ORDER|DESC|ASC|AS|COUNT|SUM|INSERT|INTO|VALUES|UPDATE|SET|DELETE|JOIN|ON|display|grid|flex|true|false|null|undefined)\b|\b\d+(?:\.\d+)?\b|[{}()\[\].,:;=<>\-+*/])/g;
    let last = 0;
    let m;

    while ((m = regex.exec(code)) !== null) {
        if (m.index > last) {
            frag.append(document.createTextNode(code.slice(last, m.index)));
        }
        const tok = m[0];
        let cls = 'tok-punct';
        if (tok.startsWith('//') || tok.startsWith('#') || tok.startsWith('--') || tok.startsWith('/*')) {
            cls = 'tok-cmt';
        } else if (tok.startsWith('"') || tok.startsWith("'") || tok.startsWith('`')) {
            cls = 'tok-str';
        } else if (/^\d/.test(tok)) {
            cls = 'tok-num';
        } else if (/^[a-zA-Z]/.test(tok)) {
            cls = 'tok-kw';
        }
        frag.append(el('span', { class: cls, text: tok }));
        last = regex.lastIndex;
    }

    if (last < code.length) frag.append(document.createTextNode(code.slice(last)));
    if (code.endsWith('\n')) frag.append(document.createTextNode(' '));
    preNode.replaceChildren(frag);
}

/**
 * Filters snippets using the active scope, folder, language, tag, and search query.
 * @returns {Object[]} Snippets matching the current filters.
 */
function filteredSnippets() {
    const q = state.search.trim().toLowerCase();
    return state.snippets.filter(s => {
        if (state.scope === 'fav' && !s.favorite) return false;
        if (state.filterFolder !== 'all' && (s.folder || 'General') !== state.filterFolder) return false;
        if (state.filterLang !== 'all' && s.language !== state.filterLang) return false;
        if (state.filterTag !== 'all' && !(s.tags || []).includes(state.filterTag)) return false;
        if (q) {
            const hay = `${s.title} ${s.language} ${s.folder || ''} ${(s.tags || []).join(' ')} ${s.code} ${s.notes || ''}`.toLowerCase();
            if (!hay.includes(q)) return false;
        }
        return true;
    });
}

/**
 * Opens the snippet editor for a new or existing code snippet.
 * @param {Object|null} [existing=null] - Existing snippet to edit, or null to create a new one.
 * @returns {void}
 */
function openSnippetModal(existing = null) {
    const isEdit = Boolean(existing);
    const titleIn = el('input', { type: 'text', class: 'cb-input', value: existing?.title || '', placeholder: 'e.g., Email validator' });
    const langSel = el('select', { class: 'cb-select' }, LANGUAGES.map(l => {
        const opt = el('option', { value: l, text: l });
        if (l === (existing?.language || 'JavaScript')) opt.selected = true;
        return opt;
    }));
    const folderIn = el('input', { type: 'text', class: 'cb-input', value: existing?.folder || 'Utilities', placeholder: 'Folder (ex: Utilities)' });
    const tagsIn = el('input', { type: 'text', class: 'cb-input', value: (existing?.tags || []).join(', '), placeholder: 'Comma-separated tags' });
    const notesIn = el('input', { type: 'text', class: 'cb-input', value: existing?.notes || '', placeholder: 'Brief description or notes' });

    const favIn = el('input', { type: 'checkbox' });
    favIn.checked = Boolean(existing?.favorite);

    // Highlighted editor inside modal
    const gutter = el('div', { class: 'cb-gutter' });
    const pre = el('pre', { class: 'cb-highlight-layer' });
    const codeTa = el('textarea', { class: 'cb-code-textarea', spellcheck: 'false', placeholder: 'Paste or write your code here...' });
    codeTa.value = existing?.code || '';

    /**
     * Synchronizes the editor line numbers and highlighted code preview.
     * @returns {void}
     */
    const updateEditor = () => {
        const lines = codeTa.value.split('\n').length;
        const frag = document.createDocumentFragment();
        for (let i = 1; i <= lines; i++) {
            frag.append(el('div', { text: String(i) }));
        }
        gutter.replaceChildren(frag);
        renderHighlightedCode(pre, codeTa.value);
    };
    updateEditor();

    codeTa.addEventListener('input', updateEditor);
    codeTa.addEventListener('scroll', () => {
        pre.scrollTop = codeTa.scrollTop;
        pre.scrollLeft = codeTa.scrollLeft;
        gutter.scrollTop = codeTa.scrollTop;
    });

    const errMsg = el('div', { class: 'cb-flash' });
    errMsg.style.background = '#fef2f2';
    errMsg.style.color = '#991b1b';
    errMsg.style.borderColor = '#fecaca';
    errMsg.style.display = 'none';

    /**
     * Closes the current dialog.
     * @returns {void}
     */
    const close = () => back.remove();

    /**
     * Validates and saves the snippet, then closes the editor dialog.
     * @returns {Promise<void>}
     */
    const save = async () => {
        const title = titleIn.value.trim();
        const code = codeTa.value;
        if (!title) {
            errMsg.textContent = 'Enter a snippet title.';
            errMsg.style.display = 'block';
            titleIn.focus();
            return;
        }
        if (!code.trim()) {
            errMsg.textContent = 'Enter the snippet code.';
            errMsg.style.display = 'block';
            codeTa.focus();
            return;
        }

        const tags = tagsIn.value
            .split(',')
            .map(t => t.trim().toLowerCase())
            .filter(Boolean);

        const item = {
            id: existing?.id || uid(),
            title,
            language: langSel.value,
            folder: folderIn.value.trim() || 'General',
            tags: Array.from(new Set(tags)),
            favorite: favIn.checked,
            notes: notesIn.value.trim(),
            code,
            updatedAt: new Date().toISOString()
        };

        if (isEdit) {
            const idx = state.snippets.findIndex(s => s.id === existing.id);
            if (idx >= 0) state.snippets[idx] = item;
        } else {
            state.snippets.unshift(item);
        }
        state.selectedId = item.id;
        await persist();
        close();
        showFlash(isEdit ? 'Snippet updated.' : 'Snippet added.');
    };

    const closeBtn = el('button', { type: 'button', class: 'cb-btn cb-btn-sm', text: '✕' });
    closeBtn.addEventListener('click', close);
    const cancelBtn = el('button', { type: 'button', class: 'cb-btn', text: 'Cancel' });
    cancelBtn.addEventListener('click', close);
    const saveBtn = el('button', { type: 'button', class: 'cb-btn cb-btn-primary', text: isEdit ? 'Save changes' : 'Save snippet' });
    saveBtn.addEventListener('click', save);

    const favLabel = el('label', { class: 'cb-actions' }, [favIn, el('span', { text: 'Mark as favorite' })]);

    const modal = el('div', { class: 'cb-modal' }, [
        el('div', { class: 'cb-modal-head' }, [
            el('h3', { text: isEdit ? 'Edit code snippet' : 'New code snippet' }),
            closeBtn
        ]),
        el('div', { class: 'cb-row-2' }, [
            el('div', { class: 'cb-field' }, [el('label', { text: 'Title' }), titleIn]),
            el('div', { class: 'cb-field' }, [el('label', { text: 'Language' }), langSel])
        ]),
        el('div', { class: 'cb-row-2' }, [
            el('div', { class: 'cb-field' }, [el('label', { text: 'Folder' }), folderIn]),
            el('div', { class: 'cb-field' }, [el('label', { text: 'Tags (comma-separated)' }), tagsIn])
        ]),
        el('div', { class: 'cb-field' }, [el('label', { text: 'Notes' }), notesIn]),
        el('div', { class: 'cb-field' }, [
            el('label', { text: 'Code' }),
            el('div', { class: 'cb-editor-shell' }, [gutter, el('div', { class: 'cb-code-stage' }, [pre, codeTa])])
        ]),
        favLabel,
        errMsg,
        el('div', { class: 'cb-modal-foot' }, [cancelBtn, saveBtn])
    ]);

    const back = el('div', { class: 'cb-modal-back' }, [modal]);
    back.addEventListener('click', (e) => { if (e.target === back) close(); });
    document.body.append(back);
    titleIn.focus();
}

/**
 * Opens a dialog containing a JSON backup of the snippet library.
 * @returns {void}
 */
function openExportModal() {
    const payload = JSON.stringify({ exportedAt: new Date().toISOString(), snippets: state.snippets }, null, 2);
    const ta = el('textarea', { class: 'cb-plain-textarea', readonly: '' });
    ta.value = payload;

    /**
     * Closes the current dialog.
     * @returns {void}
     */
    const close = () => back.remove();
    const copyBtn = el('button', { type: 'button', class: 'cb-btn cb-btn-primary', text: 'Copy JSON library' });
    copyBtn.addEventListener('click', () => {
        copyText(payload);
        copyBtn.textContent = 'Copied!';
        setTimeout(() => { copyBtn.textContent = 'Copy JSON library'; }, 1500);
    });
    const closeBtn = el('button', { type: 'button', class: 'cb-btn', text: 'Close' });
    closeBtn.addEventListener('click', close);

    const modal = el('div', { class: 'cb-modal' }, [
        el('div', { class: 'cb-modal-head' }, [el('h3', { text: 'Export code library' }), closeBtn]),
        el('span', { class: 'cb-notes', text: `${state.snippets.length} snippet(s) included. Copy the JSON below to save a backup or share it.` }),
        ta,
        el('div', { class: 'cb-modal-foot' }, [copyBtn])
    ]);
    const back = el('div', { class: 'cb-modal-back' }, [modal]);
    back.addEventListener('click', (e) => { if (e.target === back) close(); });
    document.body.append(back);
}

/**
 * Opens a dialog for importing snippets from a JSON file or pasted JSON text.
 * @returns {void}
 */
function openImportModal() {
    const ta = el('textarea', { class: 'cb-plain-textarea', placeholder: 'Paste exported JSON here or load a .json file above...' });
    const msg = el('div', { class: 'cb-notes', text: 'Valid snippets will be added to your library.' });

    const fileIn = el('input', { type: 'file', accept: '.json,application/json,text/plain', class: 'cb-hidden-file' });
    fileIn.addEventListener('change', () => {
        const file = fileIn.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
            ta.value = String(reader.result || '');
        };
        reader.readAsText(file);
    });

    const fileLabel = el('label', { class: 'cb-btn cb-file-label' }, [
        el('span', { text: 'Choose .json file' }),
        fileIn
    ]);

    /**
     * Closes the current dialog.
     * @returns {void}
     */
    const close = () => back.remove();
    const importBtn = el('button', { type: 'button', class: 'cb-btn cb-btn-primary', text: 'Import snippets' });
    importBtn.addEventListener('click', async () => {
        try {
            const parsed = JSON.parse(ta.value);
            const arr = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.snippets) ? parsed.snippets : null);
            if (!arr) {
                msg.textContent = 'Invalid format: provide an array or an object containing "snippets".';
                return;
            }
            let added = 0;
            for (const raw of arr) {
                if (!raw || typeof raw.title !== 'string' || typeof raw.code !== 'string') continue;
                state.snippets.unshift({
                    id: uid(),
                    title: raw.title.trim() || 'Untitled',
                    language: LANGUAGES.includes(raw.language) ? raw.language : 'Other',
                    folder: typeof raw.folder === 'string' && raw.folder.trim() ? raw.folder.trim() : 'Imported',
                    tags: Array.isArray(raw.tags) ? raw.tags.map(t => String(t).trim()).filter(Boolean) : [],
                    favorite: Boolean(raw.favorite),
                    notes: typeof raw.notes === 'string' ? raw.notes : '',
                    code: raw.code,
                    updatedAt: new Date().toISOString()
                });
                added++;
            }
            await persist();
            close();
            showFlash(`${added} snippet(s) imported.`);
        } catch {
            msg.textContent = 'Unable to read JSON. Check the syntax of the pasted text.';
        }
    });

    const closeBtn = el('button', { type: 'button', class: 'cb-btn', text: 'Cancel' });
    closeBtn.addEventListener('click', close);

    const modal = el('div', { class: 'cb-modal' }, [
        el('div', { class: 'cb-modal-head' }, [el('h3', { text: 'Import JSON library' }), closeBtn]),
        el('div', { class: 'cb-actions' }, [fileLabel]),
        ta,
        msg,
        el('div', { class: 'cb-modal-foot' }, [closeBtn, importBtn])
    ]);
    const back = el('div', { class: 'cb-modal-back' }, [modal]);
    back.addEventListener('click', (e) => { if (e.target === back) close(); });
    document.body.append(back);
}

/**
 * Builds the sidebar with snippet scopes and folder, language, and tag filters.
 * @returns {HTMLElement} The sidebar element.
 */
function renderSidebar() {
    const foldersMap = new Map();
    const langsMap = new Map();
    const tagsMap = new Map();

    for (const s of state.snippets) {
        const f = s.folder || 'General';
        foldersMap.set(f, (foldersMap.get(f) || 0) + 1);
        langsMap.set(s.language, (langsMap.get(s.language) || 0) + 1);
        for (const t of (s.tags || [])) tagsMap.set(t, (tagsMap.get(t) || 0) + 1);
    }

    const favCount = state.snippets.filter(s => s.favorite).length;

    /**
     * Creates a sidebar navigation button with a result count.
     * @param {string} label - Navigation item label.
     * @param {number} count - Number of matching snippets.
     * @param {boolean} active - Whether the item is currently selected.
     * @param {() => void} onClick - Callback invoked when the item is selected.
     * @returns {HTMLButtonElement} The navigation button.
     */
    const navItem = (label, count, active, onClick) => {
        const btn = el('button', { type: 'button', class: `cb-nav-item${active ? ' active' : ''}` }, [
            el('span', { text: label }),
            el('span', { class: 'cb-count', text: String(count) })
        ]);
        btn.addEventListener('click', onClick);
        return btn;
    };

    const viewSec = el('div', { class: 'cb-side-sec' }, [
        el('h4', { text: 'View' }),
        el('div', { class: 'cb-nav-list' }, [
            navItem('All snippets', state.snippets.length, state.scope === 'all' && state.filterFolder === 'all' && state.filterLang === 'all' && state.filterTag === 'all', () => {
                state.scope = 'all';
                state.filterFolder = 'all';
                state.filterLang = 'all';
                state.filterTag = 'all';
                render();
            }),
            navItem('★ Favorites', favCount, state.scope === 'fav', () => {
                state.scope = state.scope === 'fav' ? 'all' : 'fav';
                render();
            })
        ])
    ]);

    const folderSec = el('div', { class: 'cb-side-sec' }, [
        el('h4', { text: 'Folders' }),
        el('div', { class: 'cb-nav-list' }, Array.from(foldersMap.entries()).map(([folder, count]) =>
            navItem(`📁 ${folder}`, count, state.filterFolder === folder, () => {
                state.filterFolder = state.filterFolder === folder ? 'all' : folder;
                render();
            })
        ))
    ]);

    const langSec = el('div', { class: 'cb-side-sec' }, [
        el('h4', { text: 'Languages' }),
        el('div', { class: 'cb-nav-list' }, Array.from(langsMap.entries()).map(([lang, count]) =>
            navItem(lang, count, state.filterLang === lang, () => {
                state.filterLang = state.filterLang === lang ? 'all' : lang;
                render();
            })
        ))
    ]);

    const tagsWrap = el('div', { class: 'cb-tags-wrap' }, Array.from(tagsMap.keys()).map(tag => {
        const chip = el('button', {
            type: 'button',
            class: `cb-tag-chip${state.filterTag === tag ? ' active' : ''}`,
            text: `#${tag}`
        });
        chip.addEventListener('click', () => {
            state.filterTag = state.filterTag === tag ? 'all' : tag;
            render();
        });
        return chip;
    }));

    const tagSec = el('div', { class: 'cb-side-sec' }, [
        el('h4', { text: 'Tags' }),
        tagsWrap.childNodes.length ? tagsWrap : el('span', { class: 'cb-count', text: 'No tags' })
    ]);

    return el('aside', { class: 'cb-sidebar' }, [viewSec, folderSec, langSec, tagSec]);
}

/**
 * Builds the detail view for the selected snippet.
 * @param {Object|null} snippet - Snippet to display, or null when none is selected.
 * @returns {HTMLElement|null} The detail section, or null when no snippet is selected.
 */
function renderDetail(snippet) {
    if (!snippet) return null;

    const pre = el('pre', { class: 'cb-code-pre' });
    renderHighlightedCode(pre, snippet.code);

    const copyBtn = el('button', { type: 'button', class: 'cb-btn cb-btn-sm cb-btn-primary', text: 'Copy code' });
    copyBtn.addEventListener('click', () => {
        copyText(snippet.code);
        showFlash(`"${snippet.title}" copied!`);
    });

    const editBtn = el('button', { type: 'button', class: 'cb-btn cb-btn-sm', text: 'Edit' });
    editBtn.addEventListener('click', () => openSnippetModal(snippet));

    const delBtn = el('button', { type: 'button', class: 'cb-btn cb-btn-sm cb-btn-danger', text: 'Delete' });
    delBtn.addEventListener('click', async () => {
        state.snippets = state.snippets.filter(s => s.id !== snippet.id);
        state.selectedId = state.snippets[0]?.id || null;
        await persist();
        showFlash('Snippet deleted.');
    });

    const meta = el('div', { class: 'cb-meta-row' }, [
        el('span', { class: 'cb-lang-badge', text: snippet.language }),
        el('span', { class: 'cb-folder-badge', text: snippet.folder || 'General' }),
        ...(snippet.tags || []).map(t => el('span', { class: 'cb-tag-chip', text: `#${t}` }))
    ]);

    const children = [
        el('div', { class: 'cb-detail-head' }, [
            el('h3', { class: 'cb-detail-title', text: snippet.title }),
            el('div', { class: 'cb-actions' }, [copyBtn, editBtn, delBtn])
        ]),
        meta
    ];

    if (snippet.notes) children.push(el('div', { class: 'cb-notes', text: snippet.notes }));
    children.push(el('div', { class: 'cb-code-box' }, [pre]));

    return el('section', { class: 'cb-detail' }, children);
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
 * Renders the snippet library, filters, selected snippet, and action controls.
 * @returns {void}
 */
function render() {
    const root = getRoot();

    const list = filteredSnippets();
    let selected = list.find(s => s.id === state.selectedId) || list[0] || null;
    if (selected) state.selectedId = selected.id;

    const searchIn = el('input', {
        type: 'search',
        class: 'cb-input cb-search',
        value: state.search,
        placeholder: 'Search by title, content, language, or tag...'
    });
    searchIn.addEventListener('input', () => {
        const pos = searchIn.selectionStart;
        state.search = searchIn.value;
        render();
        const nextSearch = document.querySelector('.cb-search');
        if (nextSearch) {
            nextSearch.focus();
            if (typeof pos === 'number') nextSearch.setSelectionRange(pos, pos);
        }
    });

    const importBtn = el('button', { type: 'button', class: 'cb-btn', text: 'Import' });
    importBtn.addEventListener('click', openImportModal);

    const exportBtn = el('button', { type: 'button', class: 'cb-btn', text: 'Export' });
    exportBtn.addEventListener('click', openExportModal);

    const newBtn = el('button', { type: 'button', class: 'cb-btn cb-btn-primary', text: '+ New snippet' });
    newBtn.addEventListener('click', () => openSnippetModal(null));

    const topbar = el('div', { class: 'cb-topbar' }, [
        el('div', { class: 'cb-search-wrap' }, [searchIn]),
        el('div', { class: 'cb-actions' }, [importBtn, exportBtn, newBtn])
    ]);

    const mainCol = el('div', { class: 'cb-main' });
    if (state.flash) {
        mainCol.append(el('div', { class: 'cb-flash', text: state.flash }));
    }

    const detailNode = renderDetail(selected);
    if (detailNode) mainCol.append(detailNode);

    if (!list.length) {
        mainCol.append(el('div', { class: 'cb-empty', text: 'No snippets match the current filters.' }));
    } else {
        const grid = el('div', { class: 'cb-grid' });
        for (const s of list) {
            const starBtn = el('button', {
                type: 'button',
                class: `cb-star${s.favorite ? ' fav' : ''}`,
                text: s.favorite ? '★' : '☆',
                title: 'Add to favorites'
            });
            starBtn.addEventListener('click', async (e) => {
                e.stopPropagation();
                s.favorite = !s.favorite;
                await persist();
                render();
            });

            const copyBtn = el('button', { type: 'button', class: 'cb-btn cb-btn-sm', text: 'Copy' });
            copyBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                copyText(s.code);
                showFlash(`"${s.title}" copied!`);
            });

            const preview = el('pre', { class: 'cb-preview-mini', text: s.code.split('\n').slice(0, 4).join('\n') });
            const card = el('div', { class: `cb-card${selected?.id === s.id ? ' selected' : ''}` }, [
                el('div', { class: 'cb-card-top' }, [
                    el('h4', { class: 'cb-card-title', text: s.title }),
                    starBtn
                ]),
                el('div', { class: 'cb-meta-row' }, [
                    el('span', { class: 'cb-lang-badge', text: s.language }),
                    el('span', { class: 'cb-folder-badge', text: s.folder || 'General' })
                ]),
                preview,
                el('div', { class: 'cb-card-foot' }, [
                    el('span', { class: 'cb-count', text: `${s.code.split('\n').length} lines` }),
                    copyBtn
                ])
            ]);
            card.addEventListener('click', () => {
                state.selectedId = s.id;
                render();
            });
            grid.append(card);
        }
        mainCol.append(grid);
    }

    const app = el('div', { class: 'cb-app' }, [
        topbar,
        el('div', { class: 'cb-layout' }, [renderSidebar(), mainCol])
    ]);
    root.replaceChildren(app);
}

let initialized = false;
/**
 * Initializes the plugin and restores the saved snippet collection.
 * @returns {Promise<void>}
 */
async function initPlugin() {
    if (initialized) return;
    initialized = true;
    try {
        const saved = await window.pluggeding.storage.get(STORAGE_KEY);
        if (saved && Array.isArray(saved.snippets)) {
            state.snippets = saved.snippets;
        } else {
            await persist();
        }
    } catch {
        // fallback to defaults
    }
    state.selectedId = state.snippets[0]?.id || null;
    render();
}

document.addEventListener('pluggeding:init', initPlugin);
if (window.pluggeding?.initialized) initPlugin();
