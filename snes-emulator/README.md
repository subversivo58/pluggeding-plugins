# SNES Emulator

A Super Nintendo / Super Famicom emulator plugin for Pluggeding, powered by Snes9x WebAssembly v0.3.1.

## Features

- Loads local `.sfc`, `.smc`, `.fig` and `.swc` ROM files.
- Runs the Snes9x core locally, in the plugin's sandboxed iframe.
- Provides an on-screen SNES controller for touch devices and supports standard gamepads.
- Persists battery RAM, save states, thumbnails, locks and emulator settings through the Pluggeding storage RPC.
- Loads the Emscripten JavaScript glue and WebAssembly binary from this plugin's own files.
- Does not require `SharedArrayBuffer`, COOP or COEP.

The plugin does not include game ROMs. Select a ROM file that you are authorized to use.

## Runtime files

- `index.js`: classic-script bundle containing the plugin interface and Snes9x SDK.
- `snes9x.js`: Emscripten runtime loader.
- `snes9x.wasm`: compiled Snes9x core.
- `style.css`: responsive plugin and game-stage styles.
- `vendor/snes9x/`: upstream JavaScript SDK sources adapted to use Pluggeding storage.

The build uses the official `wasm-gaming/snes9x-wasm` v0.3.1 release package and bundles its ES-module SDK into a classic JavaScript file for the current Pluggeding iframe loader. The browser does not load the plugin as an ES module.

## Storage

The SDK's OPFS and `localStorage` persistence paths are replaced with `pluggeding.storage`. SRAM, save-state slots and emulator settings are stored under keys isolated by the host using the plugin installation key. No direct IndexedDB access is performed by the plugin.

## CDN cache

The repository's **Purge jsDelivr Cache** workflow refreshes the CDN cache for all tracked files in this plugin whenever this README is updated. It can also be started manually from GitHub Actions.

## License

The wrapper and plugin integration are MIT-licensed. The emulator core incorporates upstream Snes9x code; its separate licensing terms also apply. See the [Snes9x project](https://github.com/snes9xgit/snes9x) before redistributing or using the core commercially.

Copyright (c) 2026 Lauro Moraes — [https://github.com/subversivo58](https://github.com/subversivo58)
