/**
 * @file index.mjs
 * @description SNES emulator plugin entry point.
 * @license The MIT License (MIT) - https://github.com/subversivo58/pluggeding-plugins/blob/main/LICENSE
 * @copyright Copyright (c) 2026 Lauro Moraes - https://github.com/subversivo58
 */

const EMULATOR_DATA_URL = 'https://cdn.emulatorjs.org/stable/data/';
const ROM_EXTENSIONS = ['.smc', '.sfc', '.fig', '.gd3', '.gd7', '.dx2', '.bsx', '.swc'];

const state = {
    rom: null,
    objectUrl: null,
    started: false,
    loader: null
};

/**
 * Creates an element with optional attributes and children.
 * @param {string} tag - Element tag name.
 * @param {Object<string, string>} [attributes={}] - Element attributes.
 * @param {Node[]} [children=[]] - Child nodes.
 * @returns {HTMLElement} The created element.
 */
function createElement(tag, attributes = {}, children = []) {
    const element = document.createElement(tag);

    for (const [name, value] of Object.entries(attributes)) {
        if (name === 'text') {
            element.textContent = value;
        } else if (name === 'class') {
            element.className = value;
        } else {
            element.setAttribute(name, value);
        }
    }

    element.append(...children);
    return element;
}

/**
 * Updates the plugin status message.
 * @param {string} message - Status text.
 * @param {boolean} [isError=false] - Whether the status is an error.
 * @returns {void}
 */
function setStatus(message, isError = false) {
    const status = document.querySelector('.snes-status');
    if (!status) return;

    status.textContent = message;
    status.classList.toggle('is-error', isError);
}

/**
 * Releases the current ROM object URL.
 * @returns {void}
 */
function releaseRomUrl() {
    if (!state.objectUrl) return;

    URL.revokeObjectURL(state.objectUrl);
    state.objectUrl = null;
}

/**
 * Validates a selected ROM file.
 * @param {File} file - Selected file.
 * @returns {boolean} Whether the file extension is supported.
 */
function isSupportedRom(file) {
    const name = file.name.toLowerCase();
    return ROM_EXTENSIONS.some(extension => name.endsWith(extension));
}

/**
 * Loads EmulatorJS after configuring its documented global options.
 * @returns {void}
 */
function startEmulator() {
    if (!state.rom || state.started) return;

    const game = document.getElementById('snes-game');
    const controls = document.querySelector('.snes-controls');
    if (!game || !controls) return;

    state.started = true;
    controls.hidden = true;
    game.hidden = false;
    game.replaceChildren();

    state.objectUrl = URL.createObjectURL(state.rom);

    window.EJS_player = '#snes-game';
    window.EJS_core = 'snes';
    window.EJS_gameUrl = state.objectUrl;
    window.EJS_gameName = state.rom.name.replace(/\.[^.]+$/, '');
    window.EJS_pathtodata = EMULATOR_DATA_URL;
    window.EJS_threads = false;
    window.EJS_startOnLoaded = true;
    window.EJS_mouse = false;
    window.EJS_multitap = false;

    setStatus('Loading EmulatorJS and the selected game...');

    const loader = document.createElement('script');
    loader.src = `${EMULATOR_DATA_URL}loader.js`;
    loader.async = true;
    loader.onload = () => setStatus('EmulatorJS loaded.');
    loader.onerror = () => {
        state.started = false;
        controls.hidden = false;
        game.hidden = true;
        releaseRomUrl();
        setStatus('Unable to load EmulatorJS. Check your internet connection and try again.', true);
    };

    state.loader = loader;
    document.head.append(loader);
}

/**
 * Initializes the SNES plugin interface.
 * @returns {void}
 */
function initialize() {
    const root = document.querySelector('[id^="app-"]')
        || document.getElementById('app')
        || document.getElementById('pg-plugin-root')
        || document.body;

    const fileInput = createElement('input', {
        class: 'snes-file-input',
        type: 'file',
        accept: ROM_EXTENSIONS.join(',')
    });

    const chooseButton = createElement('button', {
        class: 'snes-button snes-button-primary',
        type: 'button',
        text: 'Choose ROM'
    });

    const startButton = createElement('button', {
        class: 'snes-button',
        type: 'button',
        text: 'Start game'
    });
    startButton.disabled = true;

    const controls = createElement('section', { class: 'snes-controls' }, [
        createElement('div', { class: 'snes-brand', text: 'SUPER NINTENDO' }),
        createElement('h1', { text: 'SNES Emulator' }),
        createElement('p', {
            class: 'snes-description',
            text: 'Select a game ROM from your device to start playing.'
        }),
        createElement('div', { class: 'snes-actions' }, [chooseButton, startButton]),
        createElement('p', {
            class: 'snes-formats',
            text: 'Supported formats: SFC, SMC, FIG, GD3, GD7, DX2, BSX and SWC.'
        })
    ]);

    const game = createElement('div', { id: 'snes-game', hidden: 'hidden' });
    const status = createElement('p', {
        class: 'snes-status',
        role: 'status',
        'aria-live': 'polite',
        text: 'Ready. No ROM selected.'
    });

    chooseButton.addEventListener('click', () => fileInput.click());

    fileInput.addEventListener('change', () => {
        const file = fileInput.files?.[0];
        if (!file) return;

        if (!isSupportedRom(file)) {
            state.rom = null;
            startButton.disabled = true;
            setStatus('Unsupported ROM format.', true);
            return;
        }

        state.rom = file;
        startButton.disabled = false;
        setStatus(`Selected: ${file.name}`);
    });

    startButton.addEventListener('click', startEmulator);

    root.replaceChildren(
        createElement('main', { class: 'snes-app' }, [
            controls,
            game,
            status,
            fileInput
        ])
    );
}

/**
 * Releases temporary resources when the plugin frame is unloaded.
 * @returns {void}
 */
function cleanup() {
    releaseRomUrl();
    if (state.loader?.isConnected) state.loader.remove();
}

document.addEventListener('pluggeding:init', initialize, { once: true });
window.addEventListener('pagehide', cleanup, { once: true });

if (window.pluggeding?.initialized) {
    initialize();
}
