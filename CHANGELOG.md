# Changelog

All notable changes to AppLauncher are documented here.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### ✨ Added

- 🍱 **Bento grid launcher.** Tiles in 1x1, 2x1 and 2x2, packed densely, on a light page with a big greeting that changes every launch.
- ↔️ **Drag to reorder** with mouse, pen or touch. The other tiles slide out of the way and the order is saved at once. Resize from the tile's menu or in Edit mode.
- 🗂️ **Sections** you create, rename, reorder and delete, with filter chips at the top.
- 🐙 **GitHub section** that lists a user's repos as tiles, through the GitHub CLI when signed in (private repos included) or the public API.
- 🚀 **Launching**: links, scripts (`.bat`, `.cmd`, `.ps1`, `.vbs`, `.lnk`, `.exe`), script then link once it answers, and Docker containers started with `docker start` only.
- 🟢 **Status dots** for every tile with an address, and stopped containers in amber.
- 🖼️ **Hover thumbnails** that fade in and slowly zoom, with the title on frosted glass. Captured with headless Chrome or Edge, or dropped onto a tile.
- 🔎 **Search** with `/` or `Ctrl+K`, `Enter` opens the first match.
- 🔒 **Data kept apart from the program** (`%LOCALAPPDATA%\AppLauncher`, `data-path.txt` or `APPLAUNCHER_DATA`), daily backups, and a pre-commit privacy check.
- 🪟 **One app window**, Desktop, Start menu and Startup shortcuts.
- 📐 **Six tile sizes**: 1x1, 2x1, 1x2, 2x2, 3x2 and a 4x2 banner.
- 🖱️ **Right-click menu** with Resize, Customize and More submenus, size previews and a colour picker.
- 🎨 **Per-tile colour, image at rest and hover background.** Text switches between white and black to stay readable on the colour.
- 🎬 **Billboard**: an image behind the greeting that fades into the page. Random, follows hover, or your own picture.
- 🌗 **Light and dark mode** that follow Windows, or a fixed choice.
- ⚙️ **Settings drawer** with live Look, Billboard, Greetings and General tabs, open at logon, recapture all thumbnails.
- 🙏 **Credits** in Settings, read from `www/brand/about.json`.
- 🔍 **Loupe search** that opens smoothly on hover.
- 📸 **README screenshots** made from demo tiles.
