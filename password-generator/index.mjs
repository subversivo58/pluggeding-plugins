/**
 * @file index.mjs
 * @description Entry point of the Password Generator plugin.
 * @license The MIT License (MIT) - [https://github.com/subversivo58/pluggeding-plugins/blob/main/LICENSE]
 * @copyright Copyright (c) 2026 Lauro Moraes - [https://github.com/subversivo58]
 */
const SETS = {
    upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
    lower: 'abcdefghijklmnopqrstuvwxyz',
    digits: '0123456789',
    symbols: '!@#$%&*?-_=+'
};

const state = { length: 16, upper: true, lower: true, digits: true, symbols: true, cryptoKey: false };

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
    try { copied = document.execCommand('copy'); } catch (_) { copied = false; }
    ta.remove();
    if (!copied && navigator.clipboard?.writeText) {
        return navigator.clipboard.writeText(text).then(() => true).catch(() => false);
    }
    return Promise.resolve(copied);
}

/**
 * Handles the random index operation.
 * @param {*} max Input value for max.
 */
function randomIndex(max) {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return buf[0] % max;
}

/**
 * Generates a 256-bit cryptographic value as 64 hexadecimal characters.
 */
function generateCryptoKey() {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Handles the generate password operation.
 */
function generatePassword() {
    const active = Object.entries(SETS).filter(([k]) => state[k]).map(([, v]) => v);
    if (!active.length) return '';
    const pool = active.join('');
    const chars = active.map(set => set[randomIndex(set.length)]);
    while (chars.length < state.length) {
        chars.push(pool[randomIndex(pool.length)]);
    }
    for (let i = chars.length - 1; i > 0; i--) {
        const j = randomIndex(i + 1);
        [chars[i], chars[j]] = [chars[j], chars[i]];
    }
    return chars.slice(0, state.length).join('');
}

const root = document.createElement('div');
root.className = 'pg-app';

const output = document.createElement('div');
output.className = 'pg-output-box';

const strength = document.createElement('div');
strength.className = 'pg-strength';

const cryptoMode = document.createElement('label');
cryptoMode.className = 'pg-opt pg-crypto-mode';
const cryptoModeCheckbox = document.createElement('input');
cryptoModeCheckbox.type = 'checkbox';
cryptoModeCheckbox.checked = state.cryptoKey;
cryptoMode.append(cryptoModeCheckbox, document.createTextNode('Chave criptográfica (256 bits)'));

const rangeField = document.createElement('div');
rangeField.className = 'pg-field';
const rangeHeader = document.createElement('div');
rangeHeader.className = 'pg-row-between';
const lenTitle = document.createElement('span');
lenTitle.textContent = 'Comprimento';
const lenVal = document.createElement('span');
rangeHeader.append(lenTitle, lenVal);
const range = document.createElement('input');
range.type = 'range';
range.min = '8';
range.max = '32';
range.value = String(state.length);
range.className = 'pg-range';
rangeField.append(rangeHeader, range);

const opts = document.createElement('div');
opts.className = 'pg-opts';
for (const [key, label] of [['upper', 'Uppercase'], ['lower', 'Lowercase'], ['digits', 'Numbers'], ['symbols', 'Symbols']]) {
    const lbl = document.createElement('label');
    lbl.className = 'pg-opt';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = state[key];
    cb.addEventListener('change', () => {
        if (!cb.checked && ['upper', 'lower', 'digits', 'symbols'].filter(k => state[k]).length === 1) {
            cb.checked = true;
            return;
        }
        state[key] = cb.checked;
        refresh();
    });
    lbl.append(cb, document.createTextNode(label));
    opts.append(lbl);
}

const actions = document.createElement('div');
actions.className = 'pg-actions';
const genBtn = document.createElement('button');
genBtn.type = 'button';
genBtn.className = 'pg-btn pg-btn-primary';
genBtn.textContent = 'Gerar nova';
const copyBtn = document.createElement('button');
copyBtn.type = 'button';
copyBtn.className = 'pg-btn';
copyBtn.textContent = 'Copy';
actions.append(genBtn, copyBtn);

/**
 * Handles the refresh operation.
 */
function refresh() {
    rangeField.hidden = state.cryptoKey;
    opts.hidden = state.cryptoKey;
    strength.hidden = state.cryptoKey;
    lenVal.textContent = `${state.length} caracteres`;
    output.textContent = state.cryptoKey ? generateCryptoKey() : generatePassword();
    const activeCount = Object.keys(SETS).filter(k => state[k]).length;
    const score = state.length >= 16 && activeCount >= 3
        ? ['Strength: Very strong', '#01875f']
        : (state.length >= 12 ? ['Strength: Good', '#0288d1'] : ['Strength: Moderate', '#ef6c00']);
    strength.textContent = score[0];
    strength.style.color = score[1];
}

cryptoModeCheckbox.addEventListener('change', () => {
    state.cryptoKey = cryptoModeCheckbox.checked;
    refresh();
});

range.addEventListener('input', () => {
    state.length = Number(range.value);
    refresh();
});

genBtn.addEventListener('click', refresh);
copyBtn.addEventListener('click', async () => {
    const ok = await copyText(output.textContent);
    copyBtn.textContent = ok ? 'Copiada!' : 'Copy failed';
    setTimeout(() => { copyBtn.textContent = 'Copy'; }, 1500);
});

root.append(output, strength, cryptoMode, rangeField, opts, actions);
document.body.append(root);
refresh();
