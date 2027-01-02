'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const vendor = path.join(root, 'vendor', 'snes9x');

function read(name) {
    return fs.readFileSync(path.join(vendor, name), 'utf8');
}

function write(name, content) {
    fs.writeFileSync(path.join(vendor, name), content);
}

function replaceSection(source, start, end, replacement, label) {
    const from = source.indexOf(start);
    const to = source.indexOf(end, from + start.length);
    if (from < 0 || to < 0) throw new Error(`Could not locate upstream section: ${label}`);
    return source.slice(0, from) + replacement + source.slice(to);
}

function removeOpfsHelper(source, label) {
    if (!source.includes('async function opfsDir(')) return source;
    const pattern = /async function opfsDir\(path, create\) \{[\s\S]*?\n\}\n/;
    if (!pattern.test(source)) throw new Error(`Could not remove OPFS helper: ${label}`);
    return source.replace(pattern, '');
}

let sdk = removeOpfsHelper(read('snes9x.sdk.js'), 'SDK');
const sdkStorage = [
    '    async #readFiles() {',
    '        const storage = globalThis.pluggeding?.storage;',
    "        if (!storage) throw new Error('snes9x: Pluggeding storage is unavailable');",
    '        for (const slot of [0, 1, 2, 3, 9]) {',
    "            for (const suffix of ['state', 'png', 'lock']) {",
    '                const fileName = `slot_${slot}.${suffix}`;',
    '                const stored = await storage.get(`${this.#storagePath}/${fileName}`);',
    "                if (!stored || typeof stored !== 'object') continue;",
    '                const bytes = stored.bytes instanceof Uint8Array',
    '                    ? stored.bytes',
    '                    : (stored.bytes instanceof ArrayBuffer ? new Uint8Array(stored.bytes) : null);',
    '                if (!bytes) continue;',
    '                this.#files.set(fileName, { bytes, at: Number(stored.at) || Date.now() });',
    '            }',
    '        }',
    '    }',
    '    async #write(fileName, bytes) {',
    '        const at = Date.now();',
    '        this.#files.set(fileName, { bytes, at });',
    '        if (!this.#persist) return;',
    '        await globalThis.pluggeding.storage.set(`${this.#storagePath}/${fileName}`, { bytes, at });',
    '    }',
    '    async #forget(fileNames) {',
    '        for (const fileName of fileNames) this.#files.delete(fileName);',
    '        if (!this.#persist) return;',
    '        await Promise.all(fileNames.map(fileName =>',
    '            globalThis.pluggeding.storage.remove(`${this.#storagePath}/${fileName}`)',
    '        ));',
    '    }',
    ''
].join('\n');
sdk = replaceSection(sdk, '    async #readFiles() {', '    // ---- Picture ----', sdkStorage, 'SDK storage methods');
write('snes9x.sdk.js', sdk);

let core = removeOpfsHelper(read('snes9x.core.js'), 'core');
const oldRuntimeUrl = "const jsUrl = init.jsUrl ?? new URL('./snes9x.js', import.meta.url).href;";
const newRuntimeUrl = "const jsUrl = init.jsUrl;\n    if (typeof jsUrl !== 'string' || !jsUrl) throw new Error('snes9x: config.jsUrl is required');";
if (!core.includes(oldRuntimeUrl)) throw new Error('Expected upstream import.meta URL expression was not found.');
core = core.replace(oldRuntimeUrl, newRuntimeUrl);
core = core.replace('    const persisted = settingsStore.load();', '    const persisted = await settingsStore.load();');
if (core.includes('const persisted = settingsStore.load();')) throw new Error('Could not make settings load asynchronous');
const sramStorage = [
    '    const storageKey = `${init.storagePath}/sram.bin`;',
    '    const hostStorage = () => globalThis.pluggeding?.storage;',
    '    let lastSram = null;',
    '    const restoreSram = async () => {',
    '        if (!persistEnabled || !sramSize) return;',
    '        try {',
    '            const stored = await hostStorage()?.get(storageKey);',
    '            const bytes = stored instanceof Uint8Array',
    '                ? stored',
    '                : (stored instanceof ArrayBuffer ? new Uint8Array(stored) : null);',
    '            if (bytes && bytes.length === sramSize) {',
    '                mod.HEAPU8.set(bytes, mod._s9xwasm_sram_ptr());',
    '                lastSram = bytes;',
    '            }',
    '        } catch {',
    '            // No saved battery RAM exists yet for this namespace.',
    '        }',
    '    };',
    '    const persistSram = async () => {',
    '        if (!persistEnabled || !sramSize) return false;',
    '        const ptr = mod._s9xwasm_sram_ptr();',
    '        const bytes = mod.HEAPU8.slice(ptr, ptr + sramSize);',
    '        if (lastSram && lastSram.length === bytes.length && lastSram.every((b, i) => b === bytes[i])) return false;',
    '        try {',
    '            const storage = hostStorage();',
    '            if (!storage) return false;',
    '            await storage.set(storageKey, bytes);',
    '            lastSram = bytes;',
    '            return true;',
    '        } catch {',
    '            return false;',
    '        }',
    '    };',
    ''
].join('\n');
core = replaceSection(core, '    const restoreSram = async () => {', "    // SRAM lives inside the cart's memory map", sramStorage, 'SRAM persistence');
write('snes9x.core.js', core);

let config = read('snes9x.config.js');
const settingsStorage = [
    'export function createSettingsStore(namespace) {',
    '    const storageKey = `snes9x:options:${namespace}`;',
    '    const storage = () => globalThis.pluggeding?.storage;',
    '    return {',
    '        async load() {',
    '            try {',
    '                const parsed = await storage()?.get(storageKey);',
    "                if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};",
    '                const values = {};',
    '                for (const [key, value] of Object.entries(parsed)) {',
    '                    const option = snes9xOption(key);',
    '                    if (!option) continue;',
    '                    const coerced = coerceOptionValue(option, value);',
    '                    if (coerced !== undefined) values[key] = coerced;',
    '                }',
    '                return values;',
    '            } catch {',
    '                return {};',
    '            }',
    '        },',
    '        async save(values) {',
    '            try {',
    '                await storage()?.set(storageKey, values);',
    '            } catch {',
    '                // Persistence is best-effort.',
    '            }',
    '        },',
    '        async clear() {',
    '            try {',
    '                await storage()?.remove(storageKey);',
    '            } catch {',
    '                // Persistence is best-effort.',
    '            }',
    '        },',
    '    };',
    '}',
    ''
].join('\n');
config = replaceSection(config, 'export function createSettingsStore(namespace) {', '//# sourceMappingURL=', settingsStorage, 'settings persistence');
write('snes9x.config.js', config);

let options = read('snes9x.options.js');
options = options.replace("enum: ['opfs', null]", "enum: ['pluggedin', null]");
options = options.replace("description: 'null keeps nothing; otherwise the folder is mirrored to OPFS.'", "description: 'null keeps nothing; otherwise saves are persisted through Pluggeding storage.'");

options = options.replace("Folder for this game's battery RAM and save states (OPFS snes9x/<namespace>/).", "Namespace for the game data in Pluggeding storage.");
write('snes9x.options.js', options);

const entry = path.join(root, 'src', 'index.js');
const output = path.join(root, 'index.js');
execFileSync('npx', [
    '--yes', 'esbuild@0.24.2', entry,
    '--bundle', '--format=iife', '--platform=browser', '--target=es2022',
    '--outfile=' + output
], { stdio: 'inherit' });
