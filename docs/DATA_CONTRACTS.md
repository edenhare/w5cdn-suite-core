# W5CDN Amateur Radio Desktop Suite — Cross-App Data Contracts & DTO Specification

**Copyright (C) 2026 Eden Blackfoot-Hare (Eden Hare), W5CDN. All rights reserved.**  
**License:** `GPL-3.0-only`

This document defines the canonical data structures, file schemas, and Main-to-Renderer IPC/API Data Transfer Object (DTO) contracts enforced across the **W5CDN Amateur Radio Desktop Suite**:

- **[w5cdn-suite-core](https://github.com/edenhare/w5cdn-suite-core)** (`src/contracts.ts`, `src/suitePreferences.ts`, `src/arrl.ts`, `src/lookup.ts`, `src/suiteLauncher.ts`, `src/windowState.ts`)
- **[w5cdn-nts-traffic](https://github.com/edenhare/w5cdn-nts-traffic)** (`src/shared/types.ts`, `src/main/ipc.ts`)
- **[w5cdn-net-logger](https://github.com/edenhare/w5cdn-net-logger)** (`src/electron/shared/types.ts`, `src/electron/main/router.ts`)
- **[w5cdn-radio-planner](https://github.com/edenhare/w5cdn-radio-planner)** (`src/electron/shared/types.ts`, `src/electron/main/router.ts`)

---

## 1. Shared Cross-App File Contracts (`<AppData>/W5CDN/shared/`)

All cross-app files are written atomically via `writeFileAtomicSync()` (`tmp` write + atomic rename) to prevent partial reads when multiple suite apps are open simultaneously.

### 1.1 Shared Station & Suite Preferences (`W5CDN/shared/config.txt`)
- **Contract Type**: `SuiteSharedPreferences` (`w5cdn-suite-core/src/suitePreferences.ts`)
- **Runtime Validator**: `validateSharedSuitePreferencesContract(raw)` (`w5cdn-suite-core/src/contracts.ts`)
- **Format**: UTF-8 `KEY=VALUE` lines with `#` comments, partitioned into 4 explicit scope groups:

| Key | Type | Default | Scope (`SuitePreferencesScope`) | Description |
| :--- | :--- | :--- | :--- | :--- |
| `OPERATOR_CALL` | `string` | `"W5CDN"` | `all` | Station/NCS amateur callsign |
| `OPERATOR_NAME` | `string` | `""` | `all` | Operator full name or handle |
| `OPERATOR_QTH` | `string` | `"TYLER, TX"` | `all` | Default city/state place of origin |
| `HOME_GRID` | `string` | `"EM22"` | `all` | 4- or 6-character Maidenhead grid square |
| `HOME_COUNTY` | `string` | `"Smith"` | `all` | Default Skywarn / NWS county |
| `HOME_STATE` | `string` | `"TX"` | `all` | 2-letter US state or territory code |
| `LOOKUP_CACHE_TTL_DAYS` | `number` | `30` | `all` | Offline callsign cache retention (`1`–`365` days) |
| `QRZ_USER` | `string` | `""` | `all` | Optional QRZ.com XML username (passwords stay in app-local storage) |
| `NTS_START_MSG_NUMBER` | `number` | `1` | `nts_and_net_logger` | Starting auto-assigned ARRL Radiogram `NR` |
| `NTS_DEFAULT_PRECEDENCE` | `"R" \| "W" \| "P" \| "EMERGENCY"` | `"R"` | `nts_and_net_logger` | Default ARRL Radiogram precedence |
| `NTS_DEFAULT_HX` | `string` | `""` | `nts_and_net_logger` | Default handling instruction (`HXA`–`HXG`) |
| `NTS_DEFAULT_PRINT_LAYOUT` | `"1up" \| "2up"` | `"1up"` | `nts_and_net_logger` | Default printable radiogram sheet layout |
| `NTS_AUTO_SYNC_INTERVAL_SEC` | `number` | `30` | `nts_and_net_logger` | Shared radiogram folder background poll interval (`0` = off, `5`–`3600` sec) |
| `DEFAULT_SECONDARY_NCS` | `string` | `""` | `net_logger` | Default secondary/logger NCS callsign |
| `NET_DEFAULT_SIGNAL_REPORT` | `string` | `"59"` | `net_logger` | Default RST/signal placeholder |
| `NET_ROLL_CALL_SORT` | `"checkin_order" \| "callsign_alpha" \| "status_priority"` | `"checkin_order"` | `net_logger` | Roll-call **Next Uncalled** sort order |
| `DMR_ID` | `string` | `""` | `radio_planner` | Primary 7-digit RadioID.net DMR ID |
| `DEFAULT_RADIO_ID` | `string` | `"yaesu_ft65r"` | `radio_planner` | Default target radio hardware slug |
| `DEFAULT_NAMING_FORMAT` | `string` | `"CITY_FREQ"` | `radio_planner` | Default LCD channel naming format |
| `DEFAULT_CORRIDOR_WIDTH_MILES` | `number` | `25` | `radio_planner` | Default route corridor width in miles |
| `DEFAULT_PROXIMITY_RADIUS_MILES` | `number` | `50` | `radio_planner` | Default radial proximity radius in miles |
| `DISTANCE_UNITS` | `"MILES" \| "KILOMETERS"` | `"MILES"` | `radio_planner` | Preferred distance display units |
| `REPEATERBOOK_CACHE_TTL_DAYS` | `number` | `30` | `radio_planner` | Local state RepeaterBook dataset cache TTL (`1`–`365` days) |

---

### 1.2 Shared Offline Operator Lookup Cache (`W5CDN/shared/operators-cache.json`)
- **Contract Type**: `CallsignLookupResult` (`w5cdn-suite-core/src/lookup.ts`)
- **Runtime Validator**: `validateSharedOperatorCacheContract(raw)` (`w5cdn-suite-core/src/contracts.ts`)
- **Pruning Policy**: Automatically enforces `ttlDays` (default `30` days) and `maxEntries` (default `5000` most-recent callsigns).

```json
{
  "updated_at": "2026-11-29T20:00:00.000Z",
  "operators": {
    "W5CDN": {
      "found": true,
      "callsign": "W5CDN",
      "source": "qrz",
      "name": "Eden Hare",
      "address": "100 Main St",
      "city": "Tyler",
      "state": "TX",
      "zip": "75701",
      "city_state_zip": "Tyler, TX 75701",
      "qth": "Tyler, TX",
      "grid": "EM22",
      "county": "Smith",
      "country": "United States",
      "license_class": "E",
      "email": "w5cdn@example.org",
      "message": "",
      "updated_at": "2026-11-29T20:00:00.000Z"
    }
  }
}
```

---

### 1.3 Shared Installed-Application Registry (`W5CDN/shared/suite-apps.json`)
- **Contract Type**: `SuiteAppRegistryEntry` & `SuiteAppDiscoveryResult` (`w5cdn-suite-core/src/suiteLauncher.ts`)
- **Runtime Validator**: `validateSuiteAppRegistryContract(raw)` (`w5cdn-suite-core/src/contracts.ts`)
- **Valid `SuiteAppId` Values**: `"Net-Logger" | "NTS" | "RadioPlanner"`

```json
{
  "apps": {
    "Net-Logger": {
      "appId": "Net-Logger",
      "mode": "packaged",
      "launchPath": "C:\\Users\\operator\\AppData\\Local\\Programs\\W5CDN Net Logger\\W5CDN Net Logger.exe",
      "version": "0.3.0",
      "updatedAt": "2026-11-29T20:00:00.000Z"
    }
  }
}
```

---

### 1.4 Shared ARRL Radiogram Text Files (`W5CDN/shared/radiograms/*.txt`)
- **Contract Type**: `ArrlRadiogramData` (`w5cdn-suite-core/src/arrl.ts`)
- **Runtime Validator**: `validateArrlRadiogramContract(raw)` (`w5cdn-suite-core/src/contracts.ts`)
- **Parser / Formatter**: `parseArrlRadiogramText(rawText)` / `formatArrlRadiogramText(rg)`

---

## 2. Cross-App Repeater Preset Handoff Contract (`RadioPlanner` ↔ `Net Logger`)

- **Contract Type**: `SuiteRepeaterPreset` (`w5cdn-suite-core/src/contracts.ts`)
- **Runtime Validators**:
  - `validateSuiteRepeaterPresetContract(raw)`
  - `parseNetLoggerRepeaterPresetsJson(rawJson)`
- **Producer Endpoints**:
  - `w5cdn-radio-planner`: `GET /api/codeplug/channels/:slot/net-logger-preset` (and **NetLog** button on every channel row)
  - `w5cdn-net-logger`: `net_type_defaults` in Preferences
- **Consumer Endpoints**:
  - `w5cdn-radio-planner`: `POST /api/templates/import` (Preset Templates → **Import** → `.json`)
  - `w5cdn-net-logger`: Start Net / Net Defaults frequency configuration

```json
{
  "schema_version": 1,
  "source_app": "W5CDN RadioPlanner",
  "net_type": "Skywarn",
  "name": "Tyler 146.94",
  "callsign": "W5ETX",
  "frequency": "146.94",
  "band": "2m",
  "mode": "FM",
  "tone_offset": "PL 136.5 Hz, -0.600",
  "city": "Tyler",
  "state": "TX",
  "notes": "East Texas Skywarn Primary"
}
```

---

## 3. Main-to-Renderer IPC & HTTP API DTO Contracts

All Main-to-Renderer IPC and HTTP responses use explicit TypeScript interfaces rather than untyped `Record<string, unknown>` maps:

1. **`MonthlyNetReportPreviewContract<TRadiogram>`** (`w5cdn-suite-core/src/contracts.ts` & `w5cdn-net-logger/src/electron/shared/types.ts`):
   - Returned by `GET /api/radiograms/monthly-report/preview` (`buildMonthlyReportPreview()`).
   - Guarantees presence of `month`, `month_label`, `current_month`, `month_completed`, `can_finalize`, `can_save_report`, `sessions_count`, `checkins_count`, `traffic_count`, `radiograms_count`, `cancelled_radiograms_count`, `operator_hours`, `existing_report`, `validation_warnings`, `suggested_msg_number`, `suggested_message_text`, `suggested_check_count`, `suggested_check_text`, and `operator_call`.
2. **`NtsHistoryResponseContract<TRadiogram>` & `NtsHistoryMonthBucketContract<TRadiogram>`**:
   - Returned by `GET /api/radiograms/history` (`getNtsHistory()`).
   - Guarantees presence of `current_month`, `total_messages`, `total_net_reports`, `total_cancelled`, and `months[]`.
3. **`DigitalPushResultContract`**:
   - Returned by `pushRadiogramDigital()` across `w5cdn-suite-core`, `w5cdn-nts-traffic`, and `w5cdn-net-logger`.
4. **`UpdateCheckResult` & `UpdateApplyResultContract`**:
   - Returned by `checkForUpdate()`, `applyStandaloneUpdate()`, and `applyGitUpdate()` across all 3 desktop applications.
