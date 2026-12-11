# Changelog

All notable changes to AppLauncher are documented here.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

---

## [0.2.5] - 2026-12-11

### ✨ Added

- 🧩 **Tile layouts, Start11 style.** Right-click a tile, Customize, Layout: keep the icon in the corner, centre a big icon with the name below, or show the icon only. Centred icons drop the chip so the app's own logo sits straight on the tile colour or image.
- ✏️ **Rename tile.** Give any tile its own text from Customize. The app keeps its real name, and "Use the app's name" puts it back.

---

## [0.2.4] - 2026-12-11

### ✨ Added

- 💾 **Save button in Settings.** Changes still preview as you make them, but they are only kept when you press Save. Discard puts everything back, and closing with unsaved changes asks whether to save. Greetings save with the same button.

### 🐛 Fixed

- 🪟 **Settings under the title bar.** In the installed app the Settings panel now opens below the window buttons instead of sliding underneath them.

---

## [0.2.3] - 2026-12-11

### ✨ Added

- 🎚️ **Icon size slider.** Settings, Look has a new Icon size slider (24 to 72 px, 45 px by default) that resizes the icon in every tile as you drag. The logo inside and the tag beside it follow along.
- 🚀 **Releases from a tag.** Pushing a version tag now publishes the GitHub release from this changelog and announces it on the website changelog.

---

## [0.2.2] - 2026-12-11

### 🎨 Changed

- 🔍 **Bigger tile icons.** The icon in the corner of every tile is 50% larger (45px instead of 30px, with the app logo inside growing to match), so apps are easier to spot at a glance. Tags move over to sit beside it.

---

## [0.2.1] - 2026-12-08

### ✨ Added

- 🪟 **Frameless window.** Settings, General, Install turns AppLauncher into an installed app with no Windows title bar: the page draws its own, you drag the window by its top edge, and the minimise, maximise and close buttons take the page's colours.
- 🎨 **Title bar in brand.** In a normal window the title bar takes the colour at the top of the page, the billboard when it shows, in light and dark mode.

### 🐛 Fixed

- 1️⃣ **One logo.** The page's own logo only shows when the page draws the title bar, so the window never shows two.
- 🖱️ **Scrollbar** is thin and follows the theme instead of the default grey one.

---

## [0.2.0] - 2026-12-08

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
- 🪪 **Its own taskbar identity.** The app window and the shortcuts share one AppUserModel ID, so pinning AppLauncher pins AppLauncher, not Chrome, with its own icon.
- 💬 **In-app popups everywhere**: confirm and prompt boxes, right-click menus on the page and in text fields, dropdown lists, a colour picker, tooltips and form messages all use AppLauncher's own look instead of the browser's.

### 🐛 Fixed

- 🔍 **Sharp icon.** The .ico now carries 11 sizes from 16 to 256 px, and the page offers a 256 px icon, so Windows never scales a small one up.
