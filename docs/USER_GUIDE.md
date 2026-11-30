# W5CDN Suite Core (`w5cdn-suite-core`) — User & Integration Guide

See also: [**Architecture & Editable draw.io Diagram (`docs/ARCHITECTURE.md`)**](ARCHITECTURE.md) • [**Manual & Cross-App Validation Plan (`docs/MANUAL_UI_TEST_PLAN.md`)**](MANUAL_UI_TEST_PLAN.md)

![W5CDN Suite Core Architecture Diagram](architecture.png)

---

## 1. Suite Overview & Inter-Application Relationships

The **W5CDN Amateur Radio Desktop Suite** consists of three Electron desktop applications built on a single shared TypeScript core (**`w5cdn-suite-core` `v0.6.0`**):

| Application | Primary Role | Private Data Folder | Shared Suite Folder (`%APPDATA%\W5CDN\shared`) |
| :--- | :--- | :--- | :--- |
| **[W5CDN Net Logger](https://github.com/edenhare/w5cdn-net-logger)** (`v0.3.0`) | Live Net Control Station (NCS) check-in logging, roll-call rounds, Skywarn NWS alerts, RACES/ICS-214, and on-air scripts | `%APPDATA%\W5CDN\Net-Logger\net_logger.db` | Reads/writes `config.txt`, `operators-cache.json`, `installed-apps.json`, `radiograms/*.txt`, `outbox/*.txt` |
| **[W5CDN NTS Traffic Manager](https://github.com/edenhare/w5cdn-nts-traffic)** (`v0.2.0`) | Dedicated ARRL Radiogram composer, Book Messages, 1-Up/2-Up printing, `SVC` service replies, and Monthly SAR/BPL tally | `%APPDATA%\W5CDN\NTS\nts_traffic.db` | Reads/writes `config.txt`, `operators-cache.json`, `installed-apps.json`, `radiograms/*.txt`, `outbox/*.txt` |
| **[W5CDN RadioPlanner](https://github.com/edenhare/w5cdn-radio-planner)** (`v0.4.0`) | Highway Route Corridor, Radial Proximity, and Aviation VHF AM radio codeplug studio with hand-editable YAML profiles | `%APPDATA%\W5CDN\RadioPlanner\*.yaml` | Reads/writes `config.txt`, `operators-cache.json`, `installed-apps.json`; exports Net Logger repeater preset JSON |

---

## 2. "How Do I ..." — Cross-Suite Questions & Answers

### How do I switch between W5CDN apps while operating a net or handling traffic?
- **Outcome:** Clicking a sibling app button in the top bar launches that app (or brings its existing window to the front if it is already running).
- **How to Achieve It:**
  1. Look at the **`SUITE`** App Switcher (`#suiteAppSwitcher`) in the top bar of any W5CDN application.
  2. The switcher automatically discovers which other W5CDN apps are installed on your computer. (If no other W5CDN apps are installed, the switcher hides itself; if only one other app is installed, only that app's button is shown.)
  3. Click **`Net Logger ↗`**, **`NTS Traffic ↗`**, or **`RadioPlanner ↗`** to launch or focus that application.

### How do I configure my callsign, grid square, and QRZ username once for all three apps?
- **Outcome:** Your station identity and lookup settings are saved atomically to `W5CDN/shared/config.txt` and automatically shared across **Net Logger**, **NTS Traffic Manager**, and **RadioPlanner**.
- **How to Achieve It:**
  1. Open **Preferences** in any of the three applications.
  2. In **Group 1 — W5CDN Suite Shared Station & Lookup Profile** (badged `ALL 3 APPS`), enter your **Operator Callsign**, **Operator Name**, **Default Place of Origin / QTH**, **Home Grid Square**, **Home County & State**, and **Callsign Lookup Cache TTL (Days)**.
  3. Click **Save Preferences**. All three apps immediately use the updated profile.

### How do I use callsign lookup offline in the field across all three apps?
- **Outcome:** Any callsign looked up while online in one app is cached for 30 days (configurable `1–365` days) in `W5CDN/shared/operators-cache.json` and resolves instantaneously offline in all three apps.
- **How to Achieve It:**
  1. Look up callsigns normally during net check-ins (**Net Logger**), radiogram addressing (**NTS Traffic Manager**), or repeater trustee lookups (**RadioPlanner**).
  2. When operating offline without internet access, type any previously looked-up callsign (including portable/mobile suffixes like `W5CDN/M` or `W5CDN/P`)—the app automatically reads `W5CDN/shared/operators-cache.json` and fills the operator's Name, QTH, City/State, Grid, and License Class.

### How do I edit the architecture diagrams in draw.io?
- **Outcome:** Opens the vector architecture diagram with editable swimlanes, boxes, and connectors.
- **How to Achieve It:**
  1. Open [**https://app.diagrams.net/**](https://app.diagrams.net/) (or the draw.io desktop app / VS Code extension).
  2. Click **File → Open From → Device** and select either `docs/architecture.drawio` or `docs/architecture.png` (both files embed the full `<mxfile>` draw.io XML model).
