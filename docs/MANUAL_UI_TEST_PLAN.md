# W5CDN Suite Core (`w5cdn-suite-core`) — Manual & Integration Validation Plan

Use this validation checklist when verifying `w5cdn-suite-core` (`v0.6.0+`) releases and cross-application contract compatibility across:
- [**W5CDN Net Logger**](https://github.com/edenhare/w5cdn-net-logger) (`v0.3.0+`)
- [**W5CDN NTS Traffic Manager**](https://github.com/edenhare/w5cdn-nts-traffic) (`v0.2.0+`)
- [**W5CDN RadioPlanner**](https://github.com/edenhare/w5cdn-radio-planner) (`v0.4.0+`)

---

## Test Run Metadata

| Field | Value |
| :--- | :--- |
| **Core Version / Tag Tested** | `v0.6.0` |
| **Validator Callsign & Name** | |
| **Date (UTC)** | |
| **OS & Version** | *(e.g. Windows 11 24H2 / Ubuntu 24.04)* |
| **Overall Result** | `[ ] PASS` `[ ] PASS WITH MINOR ISSUES` `[ ] BLOCKED` |

---

## 1. Build, Type Safety & Automated Coverage Gate

| ID | Verification | Command / Steps | Expected Result | Status |
| :---: | :--- | :--- | :--- | :---: |
| **COR-01** | Version Consistency Check | Run `npm run version:check`. | Confirms `package.json`, `package-lock.json`, and `SUITE_CORE_VERSION` in `src/index.ts` match (`0.6.0`). | `[ ]` |
| **COR-02** | TypeScript Strict Compilation | Run `npm run typecheck && npm run build`. | Compiles `dist/*.js` and `dist/*.d.ts` with zero errors. | `[ ]` |
| **COR-03** | Unit Suite & V8 Coverage Gate | Run `npm run test:cov`. | All unit suites pass with `>= 85%` line coverage across `sanitize`, `suitePaths`, `suitePreferences`, `suiteLauncher`, `windowState`, `appearance`, `lookup`, `arrl`, `digital`, `backup`, `updater`, `nws`, and `geo`. | `[ ]` |

---

## 2. Shared Filesystem & Cross-App Contract Validation (`%APPDATA%\W5CDN\shared`)

| ID | Verification | Steps | Expected Result | Status |
| :---: | :--- | :--- | :--- | :---: |
| **SHR-01** | Atomic Two-Way `config.txt` Sync (`suitePreferences.ts`) | Save Preferences in **Net Logger**, **NTS Traffic Manager**, and **RadioPlanner**; inspect `%APPDATA%\W5CDN\shared\config.txt` (or `~/.config/W5CDN/shared/config.txt`). | `config.txt` is written atomically via `writeFileAtomicSync` with all 4 groups (`[ALL 3 APPS]`, `[NTS Traffic Manager & Net Logger Radiograms]`, `[Net Logger Only]`, `[RadioPlanner Only]`) and preserves any custom environment keys. | `[ ]` |
| **SHR-02** | Smart App Switcher Discovery (`suiteLauncher.ts`) | Launch each app and inspect `%APPDATA%\W5CDN\shared\installed-apps.json` and `#suiteAppSwitcher`. Temporarily rename a sibling app folder/executable and refresh. | `registerInstalledSuiteApp` atomically registers the running app; `discoverInstalledSuiteApps` returns only installed sibling apps (`visible: false` when 0 sibling apps exist on disk). | `[ ]` |
| **SHR-03** | Shared Offline Callsign Cache & Pruning (`lookup.ts`) | Look up callsigns in one app and inspect `%APPDATA%\W5CDN\shared\operators-cache.json`. Verify offline lookup in the other two apps. | `writeSharedOperatorCache` writes `operators-cache.json` atomically, prunes expired entries older than TTL / `maxEntries`, and `readSharedOperatorCache` resolves portable/mobile suffixes (`W5CDN/P` → `W5CDN`). | `[ ]` |
| **SHR-04** | Window Bounds & Maximize State Persistence (`windowState.ts`) | Move, resize, and maximize each app window, close it, and inspect `<appDataDir>/window-state.json`. | `saveSuiteWindowState` and `loadSuiteWindowState` persist and clamp `{ width, height, x, y, isMaximized }` safely across multi-monitor coordinate bounds. | `[ ]` |
| **SHR-05** | Shared ARRL Radiogram `.txt` Sync (`arrl.ts`) | Create/edit radiograms and books in **NTS Traffic Manager** and **Net Logger**; inspect `%APPDATA%\W5CDN\shared\radiograms/*.txt`. | Formatted ARRL plain-text files with `[META]` headers round-trip cleanly between both apps without data loss. | `[ ]` |
| **SHR-06** | Self-Updater & SHA-256 Verification (`updater.ts`) | Run `Check for Updates` across all 3 apps against GitHub Releases. | Only allowlisted HTTPS GitHub hosts are accepted, `SHA256SUMS.txt` is verified before staging, and pre-update `.pre_update.bak` snapshots are created. | `[ ]` |

---

## Sign-Off Summary

| Section | Passed | Failed | Blocked | Notes / Issue #s |
| :--- | :---: | :---: | :---: | :--- |
| 1. Build, Type Safety & Coverage (`COR-01`–`COR-03`) | | | | |
| 2. Shared Filesystem & Cross-App Contracts (`SHR-01`–`SHR-06`) | | | | |
