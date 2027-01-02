# SNES Emulator

A Super Nintendo emulator plugin for the Pluggeding portal, powered by EmulatorJS and its Snes9x core.

## Features

- Loads local SNES ROM files from the device.
- Uses the EmulatorJS `snes` system, which selects the Snes9x core.
- Runs inside the plugin's existing sandboxed iframe.
- Keeps EmulatorJS multithreading disabled; COOP/COEP headers are not required.
- Uses the official EmulatorJS stable data CDN.

## Supported ROM formats

`.smc`, `.sfc`, `.fig`, `.gd3`, `.gd7`, `.dx2`, `.bsx` and `.swc`.

The plugin does not include game ROMs. Select a ROM file that you are authorized to use.

## Implementation

- `manifest.json`: Pluggeding plugin metadata.
- `index.mjs`: modular plugin entry point and EmulatorJS integration.
- `style.css`: responsive interface.

The EmulatorJS loader is a third-party classic JavaScript file loaded from its official CDN. The plugin's own code remains an ES module.

## License

MIT. See [LICENSE](https://github.com/subversivo58/pluggeding-plugins/blob/main/LICENSE).

Copyright (c) 2026 Lauro Moraes — [https://github.com/subversivo58](https://github.com/subversivo58)
