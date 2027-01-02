import { coerceOptionValue, snes9xOption, SNES9X_ENGINE_OPTIONS, } from './snes9x.options.js';
export function bindConfig(state, appliers) {
    const applierFor = (key) => appliers[key];
    const supports = (key) => Boolean(snes9xOption(key)) && applierFor(key) !== undefined;
    const read = (key) => snes9xOption(key) ? state[key] : undefined;
    const write = (key, value) => {
        const option = snes9xOption(key);
        const apply = applierFor(key);
        if (!option || !apply)
            return false;
        const next = coerceOptionValue(option, value);
        if (next === undefined)
            return false;
        state[key] = next;
        apply(next);
        return true;
    };
    return {
        supports,
        read,
        write,
        values() {
            const snapshot = {};
            for (const option of SNES9X_ENGINE_OPTIONS) {
                if (supports(option.key))
                    snapshot[option.key] = state[option.key];
            }
            return snapshot;
        },
        restoreDefaults() {
            for (const option of SNES9X_ENGINE_OPTIONS) {
                write(option.key, option.default);
            }
        },
    };
}
export function createSettingsStore(namespace) {
    const storageKey = `snes9x:options:${namespace}`;
    const storage = () => globalThis.pluggeding?.storage;
    return {
        async load() {
            try {
                const parsed = await storage()?.get(storageKey);
                if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
                const values = {};
                for (const [key, value] of Object.entries(parsed)) {
                    const option = snes9xOption(key);
                    if (!option) continue;
                    const coerced = coerceOptionValue(option, value);
                    if (coerced !== undefined) values[key] = coerced;
                }
                return values;
            } catch {
                return {};
            }
        },
        async save(values) {
            try {
                await storage()?.set(storageKey, values);
            } catch {
                // Persistence is best-effort.
            }
        },
        async clear() {
            try {
                await storage()?.remove(storageKey);
            } catch {
                // Persistence is best-effort.
            }
        },
    };
}
//# sourceMappingURL=snes9x.config.js.map