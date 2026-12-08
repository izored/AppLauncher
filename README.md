# AppLauncher

**Every app you built, every site you run, every repo you push. One small page.**

I build a lot of little tools for myself. Some run in Docker, some start from a `.bat`, some are a dev server I forget the port of, some are websites, some are only a GitHub repo. I kept losing them in bookmarks, terminals and Explorer windows. So I made a launcher for them, the same way I made [Game Hub](https://github.com/izored/gamehub) for my games.

AppLauncher is a bento grid of tiles. Big tiles for the apps you open every day, small ones for the rest. Drag them around, resize them, group them in sections. Click one and it opens: the page, the script, the container, the folder, whatever that tile is.

It runs entirely on your machine: a small PowerShell server and a web page at `http://localhost:8791`. Nothing to install, no account, no telemetry.

![AppLauncher with demo tiles, a faded billboard behind the greeting and one tile in its hover state](docs/images/home.png)

<details><summary>Dark mode</summary>

![AppLauncher in dark mode](docs/images/home-dark.png)

</details>

<sub>Screenshots use demo tiles, not anyone's real apps.</sub>

![Platform: Windows 10/11](https://img.shields.io/badge/platform-Windows%2010%20%7C%2011-0e0e0e)
![Windows PowerShell 5.1](https://img.shields.io/badge/PowerShell-5.1-0e0e0e)
![No dependencies](https://img.shields.io/badge/dependencies-none-0e0e0e)
![License: MIT](https://img.shields.io/badge/license-MIT-0e0e0e)

## Features

- **Bento grid.** Six tile sizes: 1x1, 2x1, 1x2, 2x2, 3x2 and a 4x2 banner. Size them by how much you use them.
- **Drag to reorder.** Grab a tile and move it. The others slide out of the way. The layout is saved straight away.
- **Sections.** Make your own (Apps, Services, Sites, anything), rename them, reorder them. Filter with the chips at the top.
- **A GitHub section that fills itself.** Give it a user name and your repos show up as tiles, newest push first. With the [GitHub CLI](https://cli.github.com) signed in, private repos too.
- **Launches the right way for each tile**
  - a link opens in your browser
  - a script (`.bat`, `.cmd`, `.ps1`, `.vbs`, `.lnk`, `.exe`) runs in its own folder
  - a script plus a link: starts the script, waits until the page answers, then opens it
  - a Docker container: if it is stopped, one click on **Start it** runs `docker start`. Never `compose up`, never a recreate, never a `down`.
- **Status dots.** Green when the app answers, amber when its container is stopped, grey when nothing answers. Checked when the page opens and every 30 seconds while you look at it.
- **Hover thumbnails.** Point at a tile and a screenshot of the app fades in and slowly zooms, with the title on frosted glass. AppLauncher captures them for you with headless Chrome or Edge, or drop your own image on a tile.
- **Right-click menu.** Open, Resize with little size previews, Customize (tile colour, an image at rest, a hover background, the icon), More (public link, folder, VS Code, GitHub repo, start the container), Edit, Remove.
- **Make each tile yours.** Pick a colour from the swatches or any colour at all, and the text flips to white or black to stay readable. Give a tile an image at rest, a different image on hover, or both.
- **Billboard.** A big image sits behind the greeting and fades down into the page, like a streaming app's hero banner. Random from your tiles each launch, following the tile you point at, or your own picture.
- **Light and dark.** Follows Windows by default, or pick one.
- **Settings** (`,` or the sliders button): theme, density, full width or boxed, corner radius, spacing, hover effect, glass, what tiles show, billboard height, strength and blur, your greetings, open at logon. Every change applies live.
- **A greeting that changes every time.** Twenty lines out of the box, all yours to rewrite in `config.json`.
- **Instant search.** A loupe that opens into a search box when you point at it. Or press `/` or `Ctrl+K`, type, `Enter` opens the first match. `E` toggles edit mode.
- **Your data stays yours.** The program folder holds no personal data, so you can clone it, update it, even publish your fork. See [Where your data lives](#where-your-data-lives).

## Quick start

1. **Get the files.** Clone this repository anywhere you can write to.
2. **Run the installer** from that folder:
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\install-shortcuts.ps1
   ```
   It makes a Desktop shortcut, a Start menu shortcut and a Startup shortcut, then opens AppLauncher. No administrator rights needed.
3. **Press Edit**, then **+** in a section to add your first tile.

AppLauncher opens as a Chrome app window (or Edge without Chrome): no tabs, no address bar. Click the shortcut again and the same window comes back to the front.

## Where your data lives

Everything personal is kept apart from the program:

| File | What it holds |
|---|---|
| `config.json` | port, window size, greetings, open at logon, appearance |
| `tiles.json` | your sections and tiles: names, links, scripts, folders |
| `layout.json` | the order, size and colour of each tile |
| `icons\` | tile icons, images at rest, hover backgrounds and the billboard |
| `backups\` | a daily copy of the three JSON files, 14 days kept |

By default that folder is `%LOCALAPPDATA%\AppLauncher`. To keep it somewhere else, put the folder's path on the first line of a `data-path.txt` file next to `server.ps1`, or set the `APPLAUNCHER_DATA` environment variable. `data-path.txt` is ignored by git.

## A tile, by hand

`tiles.json` is plain JSON, so you can also edit it directly:

```json
{
  "id": "my-app",
  "section": "apps",
  "name": "My app",
  "desc": "One line about it.",
  "size": "2x1",
  "url": "http://localhost:3000",
  "script": "C:\\Tools\\my-app\\start.bat",
  "container": "my-app-web",
  "folder": "C:\\Tools\\my-app",
  "repo": "you/my-app",
  "publicUrl": "https://my-app.example.com"
}
```

Every field except `id`, `section` and `name` is optional. The server only ever runs what a tile in `tiles.json` says. The page sends a tile id, never a path.

## Publishing a fork without your data

`tools/check-privacy.ps1` runs before every commit once you turn the hook on:

```powershell
git config core.hooksPath .githooks
```

It refuses your data files, full paths into a user folder or a second drive, and e-mail addresses. Add your own words (names, domains, folder names) as regular expressions, one per line, to `privacy-patterns.txt` in your data folder. That list stays on your disk too.

## Safety

- The server listens on `127.0.0.1` only.
- Every write needs an `X-AppLauncher` header and a same-origin request, so another website open in your browser cannot launch anything.
- Docker tiles only ever `docker start` the container the tile names.

## Made with

Windows PowerShell 5.1, plain HTML, CSS and JavaScript. No build step, no `node_modules`. Built with a lot of help from Claude.

Made by [Reda Izo](https://dev.izo.red). The credits live in Settings too, with a feedback link. If you fork it, change `www/brand/about.json` to your own. <!-- privacy-ok -->

## License

[MIT](LICENSE)
