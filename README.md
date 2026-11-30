# W5CDN Suite Core (`w5cdn-suite-core`)

Shared TypeScript core library for the **W5CDN Amateur Radio Desktop Suite**:
- [**W5CDN Net Logger**](https://github.com/edenhare/w5cdn-net-logger)
- [**W5CDN NTS Traffic Manager**](https://github.com/edenhare/w5cdn-nts-traffic)
- [**W5CDN RadioPlanner**](https://github.com/edenhare/w5cdn-radio-planner)

## Shared Modules

- **`sanitize.ts`** — Callsign normalization (`normalizeCallsign`, `baseCallsign`), path-traversal protection (`safeChildPath`, `sanitizeFolderPath`, `sanitizeFilename`), CSV formula-injection defense (`csvSafeCell`), URL/host sanitization, and frequency-to-band inference (`inferBandFromFreq`).
- **`suitePaths.ts`** — Unified W5CDN directory layout resolver (`%APPDATA%\W5CDN\{shared, Net-Logger, NTS, RadioPlanner}` on Windows, `~/.config/W5CDN/...` on Linux) with seamless legacy directory fallback and `config.txt` / `.env` loader.
- **`appearance.ts`** — All 9 W5CDN cockpit themes (`shack-dark`, `night-red`, `amber-crt`, `forest-eoc`, `daylight`, `paper-warm`, `eoc-light`, `sky-breeze`, `high-contrast`), 5 UI font stacks, 3 monospace font stacks, font-size clamping, and 5-zone dockable panel layout sanitizer.
- **`lookup.ts`** — `CallsignLookupClient` for QRZ.com XML API (with XXE `assertSafeXml` protection and automatic session key refresh) + automatic Callook.info FCC fallback.
- **`arrl.ts`** — Official ARRL Radiogram engine: `ARL ONE`–`ARL SEVENTY` dictionary, `computeArrlCheck`, `normalizeArrlHx`, `parseHxFlags`, `computeHxbExpiryIso`, `formatArrlRadiogramText`, `parseArrlRadiogramFileText` (two-way shared folder parser), `formatArrlBookText`, `buildServiceMessageDraft`, 1-Up/2-Up printable HTML generator, and atomic shared-folder `.txt` synchronizer.
- **`digital.ts`** — LinBPQ / BPQ32 Telnet session client (`SP`/`ST` + `RMS:` Winlink prefix), Pat Winlink HTTP check, and Outbox drop-folder staging.
- **`backup.ts`** — Atomic SQLite + `radiograms/*.txt` `.zip` backup builder and restorer (`buildSqliteBackupZip`, `restoreSqliteBackupZip`) with zip-slip, zip-bomb, and SQLite header verification.
- **`suitePreferences.ts`** — 4-group W5CDN Suite Shared Preferences schema, sanitizer, and atomic two-way `W5CDN/shared/config.txt` persistence engine.
- **`suiteLauncher.ts`** — Smart cross-app discovery and launcher (`discoverInstalledSuiteApps`, `registerInstalledSuiteApp`, `launchInstalledSuiteApp`) powering `#suiteAppSwitcher`.
- **`windowState.ts`** — Persistent Electron window bounds and maximize-state engine (`loadSuiteWindowState`, `saveSuiteWindowState`).
- **`updater.ts`** — Dual-mode application self-update engine (`checkForUpdate`, `applyStandaloneUpdate` with `SHA256SUMS.txt` cryptographic verification + pre-update `.bak` snapshot + detached installer launcher, and `applyGitUpdate`).

## Development & Testing

```bash
npm install
npm run typecheck
npm run build
npm run test:cov
npm run version:check
```

- **Manual & Cross-App Contract Validation:** Follow [docs/MANUAL_UI_TEST_PLAN.md](docs/MANUAL_UI_TEST_PLAN.md) before cutting releases.

## Contributing & CLA

Contributions require signing the [Contributor License Agreement (CLA)](CLA.md) on your first Pull Request.

## License

GNU General Public License v3.0 (GPL-3.0). See [LICENSE](LICENSE).

## Architecture, Editable draw.io Diagram & Operator Guide

- **System Architecture & Cross-App Data Flows:** [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- **Editable draw.io Diagram & PNG:** [docs/architecture.drawio](docs/architecture.drawio) • [docs/architecture.png](docs/architecture.png)
- **Operator User Guide ("How Do I ..."):** [docs/USER_GUIDE.md](docs/USER_GUIDE.md)
- **Manual UI & Release QA Plan:** [docs/MANUAL_UI_TEST_PLAN.md](docs/MANUAL_UI_TEST_PLAN.md)
