/**
 * @file index.js
 * @description SNES emulator plugin entry source, bundled as a classic script.
 * @license The MIT License (MIT) - https://github.com/subversivo58/pluggeding-plugins/blob/main/LICENSE
 * @copyright Copyright (c) 2026 Lauro Moraes - https://github.com/subversivo58
 */

import Snes9xSDK from '../vendor/snes9x/snes9x.sdk.js';
import { createTouchPad, exposeAsGamepad } from '../vendor/snes9x/engine-specs.js';

const ROM_EXTENSIONS = ['.sfc', '.smc', '.fig', '.swc'];
const state = {
    file: null,
    play: null,
    touchPad: null,
    releaseGamepad: null,
    starting: false
};
const currentScript = document.currentScript;
const assetBase = currentScript?.src
    ? new URL('.', currentScript.src).href
    : new URL('./', document.baseURI).href;

function element(tag, attributes = {}, text = '') {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attributes)) {
        if (key === 'class') node.className = value;
        else node.setAttribute(key, value);
    }
    if (text) node.textContent = text;
    return node;
}

function status(message, error = false) {
    const node = document.querySelector('.snes-status');
    if (!node) return;
    node.textContent = message;
    node.classList.toggle('is-error', error);
}

function errorDetails(error, seen = new Set()) {
    if (error instanceof Error) {
        if (seen.has(error)) return '[Circular error cause]';
        seen.add(error);
        const stack = error.stack || `${error.name}: ${error.message}`;
        return error.cause
            ? `${stack}\n\nCaused by:\n${errorDetails(error.cause, seen)}`
            : stack;
    }

    if (typeof error === 'string') return error;
    try {
        return JSON.stringify(error, null, 4) ?? String(error);
    } catch {
        return String(error);
    }
}

async function copyText(text) {
    const attempts = [
        async () => {
            if (!navigator.clipboard?.writeText) {
                throw new Error('Clipboard.writeText is unavailable.');
            }
            await navigator.clipboard.writeText(text);
        },
        async () => {
            if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
                throw new Error('Clipboard.write is unavailable.');
            }
            const item = new ClipboardItem({
                'text/plain': new Blob([text], { type: 'text/plain' })
            });
            await navigator.clipboard.write([item]);
        },
        async () => {
            if (typeof document.execCommand !== 'function') {
                throw new Error('document.execCommand is unavailable.');
            }

            const textarea = element('textarea', {
                'aria-hidden': 'true',
                tabindex: '-1'
            });
            textarea.value = text;
            textarea.style.position = 'fixed';
            textarea.style.opacity = '0';
            textarea.style.pointerEvents = 'none';
            document.body.append(textarea);
            textarea.focus();
            textarea.select();

            try {
                if (!document.execCommand('copy')) {
                    throw new Error('document.execCommand(copy) failed.');
                }
            } finally {
                textarea.remove();
            }
        },
        async () => {
            if (!window.clipboardData?.setData) {
                throw new Error('The legacy Microsoft clipboard API is unavailable.');
            }
            if (!window.clipboardData.setData('Text', text)) {
                throw new Error('The legacy Microsoft clipboard API failed.');
            }
        }
    ];

    let lastError;
    for (const attempt of attempts) {
        try {
            await attempt();
            return;
        } catch (error) {
            lastError = error;
        }
    }

    throw lastError || new Error('All clipboard methods failed.');
}

function showDebugError(error) {
    const panel = document.querySelector('.snes-debug');
    const output = document.querySelector('.snes-debug-output');
    if (!panel || !output) return;

    output.textContent = errorDetails(error);
    panel.hidden = false;
}

function supported(file) {
    const name = file.name.toLowerCase();
    return ROM_EXTENSIONS.some(extension => name.endsWith(extension));
}

function namespaceFor(file) {
    return file.name
        .replace(/\\.[^.]+$/, '')
        .normalize('NFKD')
        .replace(/[^A-Za-z0-9._-]/g, '_')
        .slice(0, 80) || 'default';
}

async function startGame() {
    if (!state.file || state.starting || state.play) return;
    const start = document.querySelector('.snes-start');
    const stage = document.querySelector('.snes-stage');
    state.starting = true;
    start.disabled = true;
    stage.hidden = false;
    status('Starting Snes9x…');

    try {
        const rom = new Uint8Array(await state.file.arrayBuffer());
        state.touchPad = createTouchPad(stage, {
            layout: 'snes',
            shown: true,
            mode: 'always',
            opacity: 0.78
        });
        state.releaseGamepad = exposeAsGamepad(state.touchPad);

        state.play = await new Snes9xSDK()
            .config({
                jsUrl: new URL('snes9x.js', assetBase).href,
                wasmUrl: new URL('snes9x.wasm', assetBase).href
            })
            .assets({ rom })
            .storage({ namespace: namespaceFor(state.file), persist: 'pluggedin' })
            .options({ gamepads: true, escMenu: true })
            .mount(stage)
            .start();

        document.querySelector('.snes-controls').hidden = true;
        status(`Running: ${state.file.name}`);
    } catch (error) {
        state.releaseGamepad?.();
        state.releaseGamepad = null;
        state.touchPad?.destroy();
        state.touchPad = null;
        state.play = null;
        stage.hidden = true;
        start.disabled = false;
        showDebugError(error);
        status('Startup failed. Full error details are shown in the debug panel.');
    } finally {
        state.starting = false;
    }
}

function initialize() {
    const root = document.querySelector('[id^="app-"]') || document.body;
    const input = element('input', {
        class: 'snes-file-input',
        type: 'file',
        accept: ROM_EXTENSIONS.join(',')
    });
    const choose = element('button', {
        class: 'snes-button snes-button-primary',
        type: 'button'
    }, 'Choose ROM');
    const start = element('button', {
        class: 'snes-button snes-start',
        type: 'button',
        disabled: 'disabled'
    }, 'Start game');
    const controls = element('section', { class: 'snes-controls' });
    controls.append(
        element('div', { class: 'snes-brand' }, 'SUPER NINTENDO'),
        element('h1', {}, 'SNES Emulator'),
        element('p', { class: 'snes-description' }, 'Select a game ROM from your device to start playing.'),
        element('div', { class: 'snes-actions' }),
        element('p', { class: 'snes-formats' }, 'Supported formats: SFC, SMC, FIG and SWC.')
    );
    controls.querySelector('.snes-actions').append(choose, start);

    const debug = element('section', {
        class: 'snes-debug',
        hidden: 'hidden',
        'aria-label': 'Emulator debugging details'
    });
    const debugHeader = element('div', { class: 'snes-debug-header' });
    const copy = element('button', {
        class: 'snes-button snes-debug-copy',
        type: 'button'
    }, 'Copy error');
    debugHeader.append(
        element('strong', {}, 'Debugging details'),
        copy
    );
    const output = element('pre', {
        class: 'snes-debug-output',
        tabindex: '0'
    });
    debug.append(debugHeader, output);
    controls.append(debug);
    controls.insertBefore(debug, controls.querySelector('.snes-formats'));

    const stage = element('div', { class: 'snes-stage', hidden: 'hidden' });
    const message = element('p', { class: 'snes-status', role: 'status', 'aria-live': 'polite' }, 'Ready. No ROM selected.');
    const app = element('main', { class: 'snes-app' });
    app.append(controls, stage, message, input);
    root.replaceChildren(app);

    choose.addEventListener('click', () => input.click());
    copy.addEventListener('click', async () => {
        try {
            await copyText(output.textContent);
            copy.textContent = 'Copied';
        } catch {
            copy.textContent = 'Copy failed';
        }
    });
    input.addEventListener('change', () => {
        const file = input.files?.[0];
        if (!file) return;
        if (!supported(file)) {
            state.file = null;
            start.disabled = true;
            status('Unsupported ROM format. Use SFC, SMC, FIG or SWC.', true);
            return;
        }
        state.file = file;
        start.disabled = false;
        debug.hidden = true;
        output.textContent = '';
        copy.textContent = 'Copy error';
        status(`Selected: ${file.name}`);
    });
    start.addEventListener('click', startGame);
}

async function cleanup() {
    state.releaseGamepad?.();
    state.releaseGamepad = null;
    state.touchPad?.destroy();
    state.touchPad = null;
    if (state.play) {
        const play = state.play;
        state.play = null;
        await play.destroy().catch(() => {});
    }
}

document.addEventListener('pluggeding:init', initialize, { once: true });
window.addEventListener('pagehide', () => { void cleanup(); }, { once: true });
if (window.pluggeding?.initialized) initialize();
