# Image Effects

Pick an image, apply simple visual filters, save in the browser and download the result.

## Files

- `manifest.json`: plugin metadata (name, description, source, permissions, display mode).
- `index.mjs`: entry point, loaded inside the sandboxed frame.
- `style.css`: plugin styles.
- `icon.webp` and `banner.webp`: images shown in the store.

## Permissions

Declared in `manifest.json`. This plugin requires: files:image, storage:local. Optional: image:download.

## License

MIT. See [LICENSE](https://github.com/subversivo58/pluggeding-plugins/blob/main/LICENSE).

Copyright (c) 2026 Lauro Moraes — [https://github.com/subversivo58](https://github.com/subversivo58)
