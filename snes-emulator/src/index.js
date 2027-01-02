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
    const canvas = document.querySelector('.snes-screen');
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
            .mount(canvas)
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
        status(error?.message || 'Unable to start Snes9x.', true);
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

    const canvas = element('canvas', { class: 'snes-screen', width: '256', height: '224' });
    const stage = element('div', { class: 'snes-stage', hidden: 'hidden' });
    stage.append(canvas);
    const message = element('p', { class: 'snes-status', role: 'status', 'aria-live': 'polite' }, 'Ready. No ROM selected.');
    const app = element('main', { class: 'snes-app' });
    app.append(controls, stage, message, input);
    root.replaceChildren(app);

    choose.addEventListener('click', () => input.click());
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
