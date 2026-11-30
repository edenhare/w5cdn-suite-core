# W5CDN Suite Core (`w5cdn-suite-core`) — Architecture & Suite Integration Guide

![W5CDN Suite Core Architecture Diagram](architecture.png)

> **Editable draw.io Diagram:** Both [`docs/architecture.drawio`](architecture.drawio) and [`docs/architecture.png`](architecture.png) contain embedded draw.io (`<mxfile>`) vector graph models. Open either file directly in [**draw.io**](https://app.diagrams.net/) or the VS Code Draw.io Integration extension to view, rearrange, or edit any node, swimlane, or connector.

---

## 1. Overview of `w5cdn-suite-core`

**`w5cdn-suite-core`** (`v0.6.0`) is the shared TypeScript engine that powers all three desktop applications in the **W5CDN Amateur Radio Desktop Suite**:

1. [**W5CDN Net Logger**](https://github.com/edenhare/w5cdn-net-logger) (`v0.3.0+`) — High-speed Net Control Station (NCS) check-in logger, roll-call manager, Skywarn/RACES telemetry cockpit, and FEMA ICS-214 generator.
2. [**W5CDN NTS Traffic Manager**](https://github.com/edenhare/w5cdn-nts-traffic) (`v0.2.0+`) — Dedicated ARRL National Traffic System (NTS) Radiogram composer, Book Message manager, 1-Up/2-Up form printer, and Monthly SAR/BPL calculator.
3. [**W5CDN RadioPlanner**](https://github.com/edenhare/w5cdn-radio-planner) (`v0.4.0+`) — Offline-first Travel Route Corridor, Radial Proximity, and Aviation VHF AM radio codeplug studio with hand-editable YAML profiles.

Each desktop app declares `"w5cdn-suite-core": "github:edenhare/w5cdn-suite-core#v0.6.0"` in `package.json`, and `electron-builder` bundles the compiled `dist/` modules directly inside each app's `app.asar` archive—so end users never have to install a separate runtime package.

---

## 2. Inter-Relationships Between the W5CDN Applications

All three applications operate independently (with zero SQLite database contention and zero localhost port conflicts) while synchronizing shared station data through the unified `%APPDATA%\W5CDN\shared\` directory (or `~/.config/W5CDN/shared/` on Linux):

| Shared Resource / Mechanism | Core Module | Participating Apps | How the Inter-Relationship Works |
| :--- | :--- | :--- | :--- |
| **1. Smart Suite App Switcher (`#suiteAppSwitcher`)** | `src/suiteLauncher.ts` | **Net Logger** ↔ **NTS Traffic** ↔ **RadioPlanner** | On startup, each app calls `registerInstalledSuiteApp()` to record its install mode (`packaged` vs `source`), launch path, and version in `W5CDN/shared/installed-apps.json`. `discoverInstalledSuiteApps()` scans standard OS install roots (`%LOCALAPPDATA%\Programs\W5CDN`, `/opt/W5CDN`), the shared registry, and sibling workspaces—verifying the target executable exists on disk. If `0` sibling apps are installed, `#suiteAppSwitcher` is hidden; if `>= 1` sibling apps are installed, only the installed sibling apps appear in the top bar and launch/focus with one click. |
| **2. 4-Group Shared Suite Preferences (`config.txt`)** | `src/suitePreferences.ts` | **Net Logger** ↔ **NTS Traffic** ↔ **RadioPlanner** | Saving Preferences in any app calls `writeSharedSuitePreferences()`, which atomically merges and writes `W5CDN/shared/config.txt`. Settings are organized into 4 explicit groups so operators always know which settings apply to **All 3 Apps** (Callsign, Name, QTH, Grid, County/State, Lookup Cache TTL, QRZ Username), **NTS Traffic & Net Logger Radiograms** (Starting Auto NR, Default Precedence, Default HX, Print Layout, Auto-Sync Poll), **Net Logger Only** (Secondary NCS, Default Signal Report, Roll-Call Order), and **RadioPlanner Only** (Default Corridor Width, Proximity Radius, DMR Talkgroups, Export Folder). |
| **3. Shared Offline Callsign Cache (`operators-cache.json`)** | `src/lookup.ts` | **Net Logger** ↔ **NTS Traffic** ↔ **RadioPlanner** | Whenever any app resolves an amateur callsign via QRZ.com XML or Callook.info, `writeSharedOperatorCache()` atomically caches the operator record in `W5CDN/shared/operators-cache.json` (with automatic TTL and max-entry pruning). The other two apps immediately resolve that callsign offline via `readSharedOperatorCache()`—including portable/mobile suffixes (`W5CDN/M` → `W5CDN`). |
| **4. Bidirectional ARRL Radiogram Pool (`radiograms/*.txt`)** | `src/arrl.ts` | **Net Logger** ↔ **NTS Traffic Manager** | Every ARRL Radiogram created or updated in **Net Logger** or **NTS Traffic Manager** is written to `W5CDN/shared/radiograms/NR_<number>_<origin>_<id>.txt` with structured `[META]` headers and official ARRL 5-words-per-line formatting. Both apps run a configurable background auto-sync poll (`nts_auto_sync_interval_sec`, default 30s) that imports new or modified `.txt` radiograms automatically without sharing a SQLite file lock. |
| **5. Staged Digital Outbox (`outbox/*.txt`)** | `src/digital.ts` | **Net Logger** ↔ **NTS Traffic Manager** | Both apps use `TelnetSession` and `buildNtsBbsSubject()` to transmit ARRL Radiograms directly to a LAN **LinBPQ / BPQ32** Packet BBS (`SP`, `ST`, or `SP RMS:` Winlink) or stage formatted `.txt` messages in `W5CDN/shared/outbox/`. |
| **6. Repeater Preset & Template Interop (`.json` / `.yaml`)** | `w5cdn-radio-planner` ↔ `w5cdn-net-logger` | **RadioPlanner** ↔ **Net Logger** | From any repeater row in **RadioPlanner**, clicking **Net Logger** copies a Net Logger repeater preset JSON to the clipboard; conversely, **RadioPlanner**'s Template Manager can import Net Logger `net_type_defaults` JSON files directly into a reusable codeplug template. |

---

## 3. Core Module Architecture

1. **`src/sanitize.ts`** — Defense-in-depth input and filesystem helpers:
   - `writeFileAtomicSync()` writes to `${filePath}.${process.pid}.${Date.now()}.tmp` and atomically renames to prevent partial reads across concurrent apps.
   - `safeChildPath()` and `sanitizeFolderPath()` prevent directory traversal (`..`).
   - `csvSafeCell()` neutralizes spreadsheet formula injection (`=`, `+`, `-`, `@`).
   - `sanitizeHttpUrl()` enforces strict `http:` / `https:` URL validation before opening external links or probing Pat Web UI endpoints.
2. **`src/suitePaths.ts` & `src/windowState.ts`** — Resolves the unified `%APPDATA%\W5CDN\{shared, Net-Logger, NTS, RadioPlanner}` hierarchy (with seamless fallback for legacy installs) and persists each app's window dimensions, screen coordinates, and maximized state in `<appDataDir>/window-state.json`.
3. **`src/appearance.ts`** — Defines all 9 W5CDN cockpit themes (`shack-dark`, `night-red`, `amber-crt`, `forest-eoc`, `daylight`, `paper-warm`, `eoc-light`, `sky-breeze`, `high-contrast`), UI/monospace font stacks, font-size clamping, and dockable panel layout sanitization.
4. **`src/arrl.ts`** — Official ARRL NTS Radiogram engine: `ARL ONE`–`ARL SEVENTY` catalog, `computeArrlCheck()`, `normalizeArrlHx()`, `parseHxFlags()`, `computeHxbExpiryIso()`, `formatArrlRadiogramText()`, `parseArrlRadiogramFileText()`, `buildServiceMessageDraft()`, and 1-Up/2-Up printable HTML generation.
5. **`src/lookup.ts`** — `CallsignLookupClient` (QRZ.com XML API with `assertSafeXml()` XXE protection + Callook.info fallback) and `readSharedOperatorCache()` / `writeSharedOperatorCache()`.
6. **`src/digital.ts`** — `TelnetSession` state machine for LinBPQ / BPQ32 Telnet BBS login and message submission (`SP`/`ST`/`RMS:`), Pat Web UI health check, and Outbox file staging.
7. **`src/backup.ts`** — `buildSqliteBackupZip()` and `restoreSqliteBackupZip()` with 50 MB upload cap, 100 MB uncompressed zip-bomb guard, 5,000-file limit, zip-slip path rejection, and `SQLite format 3\0` header verification.
8. **`src/updater.ts`** — Dual-mode self-updater (`checkForUpdate`, `applyStandaloneUpdate`, `applyGitUpdate`) enforcing an allowlist of official GitHub HTTPS download hosts, `SHA256SUMS.txt` cryptographic verification, automatic `.pre_update.bak` snapshots, and detached OS installer launch.
9. **`src/nws.ts` & `src/geo.ts`** — Live National Weather Service county alert/HWO/LSR fetcher (`api.weather.gov`) and spherical Haversine/corridor geometry math.

---

## 4. "How Do I ..." — Developer & Suite Integration Guide

### How do I share a preference across all three W5CDN applications?
- **Outcome:** Any change to the operator's station identity or suite defaults in one app automatically appears in the other two apps.
- **How to Achieve It:**
  1. Call `readSharedSuitePreferences(paths.sharedConfigPath)` when initializing or reading app preferences so any value not explicitly overridden locally falls back to `W5CDN/shared/config.txt`.
  2. When saving preferences in the app, call `writeSharedSuitePreferences(paths.sharedConfigPath, updates)` with the updated fields. `w5cdn-suite-core` sanitizes the values and atomically rewrites `W5CDN/shared/config.txt` while preserving custom environment keys.

### How do I enable the Smart Suite App Switcher (`#suiteAppSwitcher`) in a W5CDN app?
- **Outcome:** The top bar displays one-click launch buttons (`Net Logger ↗`, `NTS Traffic ↗`, `RadioPlanner ↗`) **only** for sibling W5CDN apps that are actually installed on the computer, and hides the switcher completely if no other W5CDN apps are installed.
- **How to Achieve It:**
  1. On app startup, call `registerInstalledSuiteApp({ sharedDir, appId, mode, launchPath, version })` so the app registers its location in `W5CDN/shared/installed-apps.json`.
  2. Expose `discoverInstalledSuiteApps({ currentAppId, sharedDir, workspaceParentDir })` and `launchInstalledSuiteApp(targetAppId, discoveryOpts)` over IPC or `app://local/api/suite/*`.
  3. In the renderer's `refreshSuiteAppSwitcher()`, hide `#suiteAppSwitcher` when `!res.visible || res.otherApps.length === 0`, or render a `.suite-app-btn` for each entry in `res.otherApps`.

### How do I share offline callsign lookups across the suite?
- **Outcome:** Looking up an operator once while online makes their name, QTH, grid square, and license class immediately available offline in all three W5CDN apps for the configured TTL (default 30 days).
- **How to Achieve It:**
  1. Before making a network request to QRZ.com or Callook.info (when `refresh` is false), call `readSharedOperatorCache(sharedDir, callsign, ttlDays)`.
  2. After a successful online lookup, call `writeSharedOperatorCache(sharedDir, result, { ttlDays })`. Expired entries are pruned automatically and writes are atomic.

### How do I persist and restore Electron window size, position, and maximized state?
- **Outcome:** Each W5CDN app reopens at the exact monitor coordinates, dimensions, and maximized state the operator last used.
- **How to Achieve It:**
  1. Before creating `new BrowserWindow(...)`, call `const winState = loadSuiteWindowState(appDataDir, { width: 1440, height: 900 })` and pass `width`, `height`, `x`, and `y` to `BrowserWindow`, followed by `if (winState.isMaximized) win.maximize()`.
  2. On window `close`, read `const isMaximized = win.isMaximized()` and `const bounds = isMaximized ? win.getNormalBounds() : win.getBounds()`, then call `saveSuiteWindowState(appDataDir, { ...bounds, isMaximized })`.

### How do I upgrade all three apps to a new version of `w5cdn-suite-core`?
- **Outcome:** All three desktop apps compile and bundle the updated shared core library with full CI verification.
- **How to Achieve It:**
  1. In `w5cdn-suite-core`, bump the version via `node scripts/bump-version.mjs --version X.Y.Z`, run `npm run build && npm run test:cov`, open a PR to `main`, and merge/tag `vX.Y.Z`.
  2. In each app repository (`w5cdn-nts-traffic`, `w5cdn-net-logger`, `w5cdn-radio-planner`), update `"w5cdn-suite-core": "github:edenhare/w5cdn-suite-core#vX.Y.Z"` in `package.json`, run `npm install`, and open a PR to `main`.
