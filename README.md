# Total War Mod Manager

[中文说明](./README.zh-CN.md)

A **personal-use** desktop mod manager for the **Total War** series. So far it has only been tested on **Windows 11** with **Warhammer III** — it works well enough for me. Other Total War titles have not been looked at yet.

This project was built entirely with **Cursor**. If you run into any issues, feel free to open an issue.

## Features

- **Warhammer III** (primary / tested). Other game IDs exist in core as experimental stubs only
- **Profiles** — Create, rename, and switch mod presets; save changes explicitly
- **Load order** — Drag-and-drop sorting, auto-sort, overwrite / conflict hints
- **Workshop integration** — Dependency warnings, category tags, update checks
- **Launch game** — Writes `used_mods.txt` and starts the game executable
- **Built-in helpers** — Skip intro movies, crash-folder diagnostics (WH3)
- **Unit preview & encyclopedia** — Per-mod unit cards and a full WH3 unit encyclopedia with compare
- **Export / import order** — Share profile load order as JSON (`<profile-name>.json`)
- **Unsaved changes guard** — Prompts before closing the app or launching with unsaved edits
- **App updates** — In-app check / download for desktop releases
- **Bilingual UI** — English and Chinese

## Screenshots

![Main window — mod list, profiles, and load order](docs/screenshots/image.png)

## Requirements

- **Node.js** 24+ and npm
- **Steam** with at least one supported Total War title installed
- **Windows** (primary target; Linux launch path exists in core but is untested)

## Getting Started

### 1. Install dependencies

```bash
cd core
npm install

cd ../desktop
npm install
```

### 2. Run in development

```bash
cd desktop
npm run dev
```

### 3. Build for production

```bash
cd core
npm run build

cd ../desktop
npm run build
```

## Project Structure

```
ttw_mod_manager/
├── core/          # Mod manager library + CLI
├── desktop/       # Electron desktop app (React UI)
├── mods/          # Companion mods (not shipped in the installer)
└── docs/
    └── screenshots/
```

| Package | Description |
|---------|-------------|
| [`core/`](./core/) | Game discovery, mod scanning, presets, pack/DB reading, unit catalogue, launcher helpers, CLI |
| [`desktop/`](./desktop/) | GUI: mod list, profiles, encyclopedia, settings, features, game launch |
| [`mods/`](./mods/) | Optional WH3 companion packs (e.g. campaign helpers); build separately |

See [`core/README.md`](./core/README.md) for CLI usage and library API. Agent conventions: [`AGENT.md`](./AGENT.md).

## Supported Games

| ID | Game | Status |
|----|------|--------|
| `wh3` | Total War: Warhammer III | **Tested** |
| `wh2` | Total War: Warhammer II | Experimental (paths only) |
| `threeKingdoms` | Total War: Three Kingdoms | Experimental |
| `troy` | A Total War Saga: Troy | Experimental |
| `pharaoh` | Total War: Pharaoh | Experimental |
| `dynasties` | Total War: Pharaoh Dynasties | Experimental |
| `attila` | Total War: Attila | Experimental |
| `rome2` | Total War: Rome II | Experimental |
| `shogun2` | Total War: Shogun 2 | Experimental |

Unit encyclopedia / DB-backed preview require WH3 schemas and only run for `wh3`.

## License

MIT — see [`core/package.json`](./core/package.json).
