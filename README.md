# Xer Browser

A privacy-first browser built on the Chromium engine (via Electron), with Claude as the built-in assistant.

## Features
- **Per-site zoom** (Ctrl + / Ctrl - / Ctrl 0): Xer remembers the zoom level you pick for each site and applies it again next time, even after a restart. A small percentage pill appears in the toolbar when a site is not at 100% (click it to reset), and Settings > Zoom lists every site with its level so you can reset one or all. Zoom is kept between 33% and 300%.
- **Site permissions manager** (Settings > Site permissions): see every site you have allowed or blocked (camera, microphone, location, notifications...), switch a decision, forget one so the site asks again, or forget all. Everything is denied until you say otherwise.
- **Bookmarks manager** (Ctrl+Shift+O or the bookmark button): search, open, rename and delete bookmarks, and **import / export** the standard bookmarks HTML file, so you can bring your bookmarks from Chrome, Firefox or Edge (and take them back out). Only http(s) links are imported; duplicates are skipped.
- **Clear browsing data** (Settings): wipe history, cookies and site data, cache, saved permissions and the downloads list, by time range. Proxy passwords are encrypted with the OS keychain.
- **Save as PDF** (Ctrl+P or the PDF button): save any web page or reader-mode page to a PDF, with backgrounds, page-title file names and no silent overwriting.
- **Split view** (Ctrl+Shift+S): two tabs side by side with a draggable divider (double-click to reset), 50/50, 70/30 and 30/70 presets, and a swap button.
- **Model Hub**: your own AI on open-source models, on your PC, no cloud. Pick from 18 models (Qwen, Llama, Mistral, Gemma, Phi, DeepSeek) sized to your RAM, download with progress, and build a custom AI with its own personality. See [Your own AI](#your-own-ai).
- **Games library + performance tools**: launch your cloud-gaming services, track play time, test latency and jitter to each service, and record real 1% low fps. See [Gaming](#gaming).
- **Aurora look**: translucent plum glass chrome, pill tabs, a vivid swirl wallpaper and a floating app dock on the new tab page. Text contrast is measured by tests so it stays readable. Game Mode turns the blur off to save GPU.
- **Game Mode** (Ctrl+Shift+G): cloud-gaming profile with uncapped frame rate, GPU decode, low latency, no background throttling, live FPS counter, and no permission pop-ups mid-game. See [Gaming](#gaming) for what it can and cannot do.
- **Proxy / VPN manager** (Settings): route traffic through any SOCKS5/HTTP proxy, including VPN-provider proxy endpoints, Tor (`socks5://127.0.0.1:9050`), or a local WireGuard/OpenVPN SOCKS port. Xer does not run VPN servers itself.
- **Customizable dashboard**: drag-free widget layout, resize, themes, wallpaper.
- **Local AI**: use Ollama models on-device instead of Claude (Settings > AI assistant). Replies **stream in live** as the model writes them, and Xer shows a clear error instead of hanging when Ollama is off or goes silent.
- Tabs: double-click, right-click or Ctrl+Shift+P to pin; per-tab favicons; middle-click to close; right-click menu (Reload / Duplicate / Mute / Pin / Close / Reopen closed). URL/search bar (DuckDuckGo default).
- **Tab audio control**: a speaker badge appears on any tab playing sound; click it (or right-click the tab > Mute tab) to silence just that tab, and the crossed speaker brings it back. Muting survives the video pausing and resuming.
- **Drag-and-drop tabs**: drag a tab to reorder it. Drop on the left half of another tab to go before it, the right half to go after. Dropping onto a pinned tab pins it; dropping next to a grouped tab joins the group. Your order is remembered between launches.
- **Tab groups**: right-click a tab > *Add to new group*, then right-click the colored group chip to rename, recolor (8 colors), collapse/expand, ungroup or close the whole group. Group tabs stay side by side, links opened from a grouped tab join its group, pinned tabs can't be grouped, and groups (name, color, collapsed state) come back after a restart.
- **Reopen closed tab** (Ctrl+Shift+T): a 25-deep memory of closed web tabs.
- **Session restore**: your open web tabs come back on the next launch.
- **Downloads manager** (Ctrl+Shift+J or the ⬇ toolbar button): live progress, cancel, Open / Show in folder, clear finished, persists across restarts.
- **Awesomebar suggestions**: as you type in the address bar, Xer suggests matches from your local history and bookmarks. Computed on-device; nothing is uploaded.
- Built-in ad/tracker blocking with a live counter
- Removed Chromium/Google extras: sync, telemetry, crash reporting, auto-update pings, Translate, FLoC/Topics, Media Router, X-Client-Data header
- Auto-upgrade HTTP to HTTPS (typed addresses, link clicks, server redirects and Claude page actions; only loopback stays http), DNT + GPC headers, cross-origin referrer trimming
- All site permissions (camera, mic, location, notifications) denied by default
- Claude sidebar (Ctrl+J): chat, optionally reading the current page. API key encrypted via OS keychain.
- **Claude page actions (with your approval)**: tick "actions" in the sidebar and ask Claude to do something ("fill the search box and press search"). It proposes clicks, typing, scrolling or navigation as cards, and nothing runs until you press **Approve**. Password, card and identity fields are always refused, and only http(s) navigation is allowed. Several steps arrive as one numbered **plan** you approve once: it runs in order, stops at the first failure, can be stopped mid-way, and warns you if it leaves the current site.
- Reader mode (📖 button): distraction-free view of any article, powered by Mozilla Readability

## Install on Windows

### Option A: Download the portable app (easiest)
1. Go to the [latest release](https://github.com/zenxtyytv-cmyk/xer-browser/releases/latest) and download `Xer-Browser-x.y.z-win-x64-portable.zip`.
2. Right-click the zip, choose **Extract All**, and extract it to a folder (do not run it from inside the zip).
3. Open the folder and double-click **Xer Browser.exe**. If Windows SmartScreen says "Windows protected your PC", click **More info**, then **Run anyway** (the app is not code-signed yet).

This build has not been tested on a real Windows machine yet. If something breaks, please open an Issue.

An `.exe` installer with Start menu shortcuts is also possible. To have GitHub build that installer for you:
1. In your copy of the repo, click **Add file > Create new file**, name it `.github/workflows/build-windows.yml`, and paste the contents of [`docs/build-windows.yml.txt`](docs/build-windows.yml.txt). Commit it.
2. Open the **Actions** tab, choose **Build Windows installer**, click **Run workflow**, and download the `xer-browser-windows` artifact when it finishes. (Pushing a tag like `v0.5.0` also publishes it as a Release.)

### Option B: Run from source
1. Install [Node.js](https://nodejs.org) 20 or newer (LTS) and [Git](https://git-scm.com/download/win).
2. Open **PowerShell** and run:
   ```powershell
   git clone https://github.com/zenxtyytv-cmyk/xer-browser.git
   cd xer-browser
   npm install
   npm start
   ```

### Option C: Build your own installer
```powershell
npm install
npm run dist:win
```
The installer appears in the `dist` folder.

### First launch
- **Claude assistant:** press `Ctrl+J`, then paste your Anthropic API key (stored encrypted on your PC).
- **Local AI (optional):** install [Ollama for Windows](https://ollama.com/download), run `ollama pull llama3.2` in PowerShell, then pick **Local model** in Settings (the gear icon).
- **VPN / proxy:** open Settings and add a SOCKS5 or HTTP proxy from your VPN provider (or Tor at `socks5://127.0.0.1:9050`).
- Ad and tracker blocking turns on by itself. The first launch takes about a minute to download the filter lists.

### Troubleshooting
- **`npm` is not recognized:** close and reopen PowerShell after installing Node.js.
- **Blank window or crash on start:** update your graphics drivers, or run `npm start -- --disable-gpu`.
- **Installer blocked by antivirus:** this is common for unsigned apps. Use Option B or C to build it yourself.

## Run (Linux / macOS)
```
npm install
npm start
```
## Package
```
npm run dist
```

## Your own AI
Xer can run open-source language models entirely on your PC and let you shape them into your own assistant.

1. Install [Ollama](https://ollama.com/download) and start it.
2. Open **Settings > Model Hub**. Xer shows your PC's RAM and recommends a model that fits (for example, around 4B parameters on an 8 GB PC and 8B on a 16 GB PC).
3. Press **Download** on a model, wait for the progress bar, then **Use**. The Claude sidebar (Ctrl+J) now answers with your local model, with no account and nothing sent anywhere.
4. Under **Build your own AI**, name it, pick a base model, choose a preset or write how it should behave, and press **Create my AI**. It shows up under *Installed* as "yours".

What this is and is not: Xer **runs and customises** open models (system prompt, creativity, context size). It does **not train** new models from scratch, which needs large datasets and GPU clusters. Check each model's license: Qwen, Mistral and SmolLM2 are Apache-2.0, Phi and DeepSeek are MIT, and Llama and Gemma use their own community terms.


## Gaming
Press **Ctrl+Shift+G** (or the controller button) to toggle Game Mode, and fine-tune it in Settings > Gaming.

What it does: uncaps the browser's frame rate, turns on GPU video decode and rasterization, reduces render latency, keeps the game tab running at full speed in the background, shows an FPS counter, and stops permission pop-ups from interrupting play.

What it cannot do: the frame rate of a cloud-gaming stream is decided by the cloud server and your internet connection. The browser can only make sure it is not the bottleneck, so no browser can guarantee a number like 500 fps. To get the most out of it you need a real GPU, a high-refresh monitor, and a wired or strong 5 GHz connection. Frame-rate and GPU options take effect after a restart.


**Games library and tools** (new tab page and Settings > Gaming):
- Add your cloud-gaming sites to the **Games** widget. Xer counts plays and total time per game.
- **Test** on any game runs six quick probes to that service and reports latency, jitter and packet loss with a plain verdict.
- **Performance recorder**: press Start, play for a while, press Stop. You get average fps, 1% and 0.1% lows, worst frame, stutter count and a grade from A to D.

## Roadmap
Chrome Web Store installer for extensions, broader extension API coverage.

Done: gamepad tester with stick-drift check, Model Hub (local AI from open models), games library, network check, performance recorder, per-site zoom, site permissions manager, HTTPS upgrade on redirects, bookmarks manager with import/export, streaming local AI replies, extension support (unpacked Chrome extensions), tabs, pinned tabs, session restore, reopen closed tab, address-bar suggestions, ad blocking (Ghostery engine + EasyList), bookmarks, history, per-site permission prompts, find-in-page, zoom, reader mode, Claude quick actions, settings page, proxy/VPN manager, local AI (Ollama), dashboard, downloads manager, Claude page actions with approval, tab groups, drag-and-drop tab reordering, Game Mode, split view, draggable split divider, multi-step action plans, sanitized reader mode, extension support, Save as PDF, clear browsing data, working DNS-over-HTTPS toggle, tab audio mute with speaker badge.

## Gamepad tester
Settings > **Gamepad tester** shows any connected controller live: every button (with how far triggers are pulled), both sticks, and how many buttons you have tested. **Check stick drift** measures how far each stick rests from the centre and suggests a deadzone. It uses the browser's standard Gamepad API, runs entirely on your PC, and needs no extra software.

## Extensions
Open Settings > Extensions > **Add extension from folder** and choose an unpacked Chrome extension (the folder with `manifest.json`, Manifest V2 or V3). Xer lists its sensitive permissions and asks before loading it. Extensions can be disabled or removed at any time and reload on launch. Built on Electron's extension support, so some Chrome APIs are unavailable, and only add extensions you trust.

## Testing
```
xvfb-run -a npx electron test/smoke.js --no-sandbox --disable-gpu
xvfb-run -a node test/e2e.js
xvfb-run -a npx electron test/reader.js --no-sandbox --disable-gpu
xvfb-run -a npx electron test/features.js --no-sandbox --disable-gpu
xvfb-run -a node test/security.js
xvfb-run -a npx electron test/downloads.js --no-sandbox --disable-gpu
xvfb-run -a npx electron test/pins.js --no-sandbox --disable-gpu
xvfb-run -a node test/groups.js
node test/taborder.js
xvfb-run -a node test/reorder.js
node test/split.js
xvfb-run -a node test/splitlive.js
node test/readersafe.js
xvfb-run -a node test/readerlive.js
node test/plan.js
xvfb-run -a node test/planlive.js
node test/extensions.js
xvfb-run -a npx electron test/extlive.js --no-sandbox --disable-gpu
node test/urlinput.js
node test/pdfexport.js
xvfb-run -a node test/pdflive.js
node test/cleardata.js
xvfb-run -a node test/cleardatalive.js
node test/claudeapi.js
node test/bookmarks.js
xvfb-run -a node test/bookmarkslive.js
node test/sitepermissions.js
xvfb-run -a node test/sitepermissionslive.js
xvfb-run -a node test/redirectlive.js
node test/zoom.js
xvfb-run -a node test/zoomlive.js
node test/tabmute.js
```

## Shortcuts
Ctrl+T new tab, Ctrl+W close, Ctrl+Shift+T reopen closed tab, Ctrl+Tab next tab, Ctrl+L address bar, Ctrl+R reload, Ctrl+D bookmark, Ctrl+F find, Ctrl+P save as PDF, Ctrl+H history, Ctrl+J Claude, Ctrl+Shift+J downloads, Ctrl+Shift+O bookmarks, Ctrl+Shift+G Game Mode, Ctrl+Shift+S split view, Ctrl+Shift+P pin/unpin, Ctrl +/-/0 zoom (remembered per site), F12 devtools. Right-click a tab for pin / reload / duplicate / mute / close. Drag tabs to reorder. Drag the divider between split panes to resize.

## Open-source credits
- [Electron](https://github.com/electron/electron) (MIT) and Chromium (BSD)
- [Ollama](https://github.com/ollama/ollama) (MIT), optional local model backend
- Per-site zoom, the site permissions manager and the redirect HTTPS upgrade are original code, no third-party library is used.
- Bookmark import/export reads and writes the de-facto standard Netscape bookmarks HTML format (the file format used by Chrome, Firefox, Edge and Safari). The code is original to Xer; no third-party library is used.
- [@ghostery/adblocker-electron](https://github.com/ghostery/adblocker) (MPL-2.0) for ad and tracker filtering
- [@mozilla/readability](https://github.com/mozilla/readability) (Apache-2.0) for reader mode, the same engine as Firefox's reader view
- UX inspiration from [Zen Browser](https://github.com/zen-browser/desktop), Firefox's awesomebar, and Brave's glanceable privacy UI
