/**
 * @file src/suitePreferences.ts — Canonical shared station profile and cross-app preference schema synced via W5CDN/shared/config.txt.
 * @project W5CDN Amateur Radio Suite Core Library (w5cdn-suite-core)
 * @author Eden Blackfoot-Hare (Eden Hare), W5CDN
 * @copyright Copyright (C) 2026 Eden Blackfoot-Hare (Eden Hare), W5CDN. All rights reserved.
 * @license GPL-3.0-only
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, version 3 of the License.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program. If not, see <https://www.gnu.org/licenses/>.
 */
/**
 * Unified W5CDN Suite Shared Preferences Schema, Grouping Metadata, Sanitizer,
 * and Two-Way `W5CDN/shared/config.txt` Persistence Engine.
 *
 * Groups every preference clearly so operators know which settings apply to:
 * 1. Shared Suite Profile (Net Logger • NTS Traffic • RadioPlanner)
 * 2. NTS Traffic Manager (also used by Net Logger's ARRL Radiogram panel)
 * 3. Net Logger (NCS & Skywarn Operations)
 * 4. RadioPlanner (Corridor, Proximity & DMR Codeplug Studio)
 */

import fs from "node:fs";
import path from "node:path";
import type { RadiogramPrecedence } from "./arrl";
import { cleanSingleLine, cleanUpper, sanitizeFolderPath, writeFileAtomicSync } from "./sanitize";
import { parseConfigText } from "./suitePaths";

/**
 * Data contract and TypeScript shape for suite app scope.
 */
export type SuiteAppScope = "Net-Logger" | "NTS" | "RadioPlanner";
/**
 * Data contract and TypeScript shape for suite preference group ID.
 */
export type SuitePreferenceGroupId = "suite_shared" | "nts_traffic" | "net_logger" | "radio_planner";
/**
 * Data contract and TypeScript shape for NTS print layout.
 */
export type NtsPrintLayout = "1up" | "2up";
/**
 * Data contract and TypeScript shape for net roll call sort.
 */
export type NetRollCallSort = "checkin_order" | "callsign_alpha" | "status_priority";

/**
 * Data contract and TypeScript shape for suite preference group meta.
 */
export interface SuitePreferenceGroupMeta {
  id: SuitePreferenceGroupId;
  title: string;
  subtitle: string;
  apps: SuiteAppScope[];
  badgeText: string;
}

export const SUITE_PREFERENCE_GROUPS: readonly SuitePreferenceGroupMeta[] = [
  {
    id: "suite_shared",
    title: "W5CDN Suite Shared Operator & Lookup Profile",
    subtitle: "Synchronized across Net Logger, NTS Traffic Manager, and RadioPlanner via W5CDN/shared/config.txt",
    apps: ["Net-Logger", "NTS", "RadioPlanner"],
    badgeText: "ALL 3 APPS • Net Logger • NTS • RadioPlanner",
  },
  {
    id: "nts_traffic",
    title: "NTS Traffic Manager & Radiogram Defaults",
    subtitle: "Applies to W5CDN NTS Traffic Manager and Net Logger's ARRL Radiograms panel",
    apps: ["NTS", "Net-Logger"],
    badgeText: "NTS Traffic Manager • Net Logger Radiograms",
  },
  {
    id: "net_logger",
    title: "Net Logger (NCS & Skywarn Defaults)",
    subtitle: "Applies to W5CDN Net Logger check-in entry and roll-call workflow",
    apps: ["Net-Logger"],
    badgeText: "Net Logger Only",
  },
  {
    id: "radio_planner",
    title: "RadioPlanner (Corridor, Proximity & DMR Defaults)",
    subtitle: "Applies to W5CDN RadioPlanner travel corridors, proximity searches, and DMR talkgroup expansion",
    apps: ["RadioPlanner"],
    badgeText: "RadioPlanner Only",
  },
] as const;

/**
 * Data contract and TypeScript shape for suite shared preferences.
 */
export interface SuiteSharedPreferences {
  // Group 1: Shared Suite Profile (All 3 Apps)
  operator_call: string;
  operator_name: string;
  operator_qth: string;
  home_grid: string;
  home_county: string;
  home_state: string;
  lookup_cache_ttl_days: number;
  qrz_user: string;

  // Group 2: NTS Traffic Manager (+ Net Logger Radiograms)
  nts_start_msg_number: number;
  nts_default_precedence: RadiogramPrecedence;
  nts_default_hx: string;
  nts_default_print_layout: NtsPrintLayout;
  nts_auto_sync_interval_sec: number;

  // Group 3: Net Logger
  net_default_signal_report: string;
  net_roll_call_sort: NetRollCallSort;
  default_secondary_ncs: string;

  // Group 4: RadioPlanner
  rp_default_corridor_width_miles: number;
  rp_default_proximity_radius_miles: number;
  rp_default_dmr_talkgroups: string;
  rp_default_exports_dir: string;
}

export const DEFAULT_SUITE_PREFERENCES: SuiteSharedPreferences = {
  operator_call: "W5CDN",
  operator_name: "",
  operator_qth: "TYLER TX",
  home_grid: "EM22",
  home_county: "Smith",
  home_state: "TX",
  lookup_cache_ttl_days: 30,
  qrz_user: "",

  nts_start_msg_number: 1,
  nts_default_precedence: "R",
  nts_default_hx: "",
  nts_default_print_layout: "1up",
  nts_auto_sync_interval_sec: 30,

  net_default_signal_report: "59",
  net_roll_call_sort: "checkin_order",
  default_secondary_ncs: "",

  rp_default_corridor_width_miles: 25,
  rp_default_proximity_radius_miles: 50,
  rp_default_dmr_talkgroups: "Local 9=9,Texas Statewide=3148,TAC 310=310,North America=93,Worldwide=91",
  rp_default_exports_dir: "",
};

const VALID_PRECEDENCES = new Set<RadiogramPrecedence>(["R", "W", "P", "EMERGENCY", "TEST R", "TEST P"]);
const VALID_PRINT_LAYOUTS = new Set<NtsPrintLayout>(["1up", "2up"]);
const VALID_ROLL_SORTS = new Set<NetRollCallSort>(["checkin_order", "callsign_alpha", "status_priority"]);

/**
 * Handles clamp int.
 * @param raw — raw input parameter.
 * @param fallback — fallback input parameter.
 * @param min — min input parameter.
 * @param max — max input parameter.
 */
function clampInt(raw: unknown, fallback: number, min: number, max: number): number {
  if (raw === undefined || raw === null || raw === "") return fallback;
  const n = typeof raw === "number" ? Math.trunc(raw) : Number.parseInt(String(raw).trim(), 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function sanitizeSuitePreferences(
  input: Partial<Record<keyof SuiteSharedPreferences | string, unknown>> = {},
  base: SuiteSharedPreferences = DEFAULT_SUITE_PREFERENCES
): SuiteSharedPreferences {
  const rawPrec = cleanUpper(input.nts_default_precedence ?? base.nts_default_precedence, 16) as RadiogramPrecedence;
  const nts_default_precedence: RadiogramPrecedence = VALID_PRECEDENCES.has(rawPrec)
    ? rawPrec
    : base.nts_default_precedence;

  const rawLayout = cleanSingleLine(
    input.nts_default_print_layout ?? base.nts_default_print_layout,
    8
  ).toLowerCase() as NtsPrintLayout;
  const nts_default_print_layout: NtsPrintLayout = VALID_PRINT_LAYOUTS.has(rawLayout)
    ? rawLayout
    : base.nts_default_print_layout;

  const rawSort = cleanSingleLine(
    input.net_roll_call_sort ?? base.net_roll_call_sort,
    32
  ).toLowerCase() as NetRollCallSort;
  const net_roll_call_sort: NetRollCallSort = VALID_ROLL_SORTS.has(rawSort)
    ? rawSort
    : base.net_roll_call_sort;

  const rawState = cleanUpper(input.home_state ?? base.home_state, 4);
  const home_state = /^[A-Z]{2}$/.test(rawState) ? rawState : rawState === "" ? "" : base.home_state;

  const rawGrid = cleanUpper(input.home_grid ?? base.home_grid, 8);
  const home_grid = /^[A-R]{2}\d{2}([A-X]{2})?$/i.test(rawGrid)
    ? rawGrid.slice(0, 4) + rawGrid.slice(4).toLowerCase()
    : rawGrid;

  const operator_call = cleanUpper(input.operator_call ?? base.operator_call, 24) || "W5CDN";
  const operator_name = cleanSingleLine(input.operator_name ?? base.operator_name, 80);
  const home_county = cleanSingleLine(input.home_county ?? base.home_county, 120);
  let operator_qth = cleanSingleLine(input.operator_qth ?? base.operator_qth, 120);
  if (!operator_qth && (home_county || home_state)) {
    operator_qth = [home_county, home_state].filter(Boolean).join(", ");
  }

  return {
    operator_call,
    operator_name,
    operator_qth,
    home_grid,
    home_county,
    home_state,
    lookup_cache_ttl_days: clampInt(input.lookup_cache_ttl_days, base.lookup_cache_ttl_days, 1, 365),
    qrz_user: cleanSingleLine(input.qrz_user ?? base.qrz_user, 80),

    nts_start_msg_number: clampInt(input.nts_start_msg_number, base.nts_start_msg_number, 1, 999999),
    nts_default_precedence,
    nts_default_hx: cleanUpper(input.nts_default_hx ?? base.nts_default_hx, 24),
    nts_default_print_layout,
    nts_auto_sync_interval_sec: clampInt(input.nts_auto_sync_interval_sec, base.nts_auto_sync_interval_sec, 0, 3600),

    net_default_signal_report: cleanSingleLine(
      input.net_default_signal_report ?? base.net_default_signal_report,
      20
    ) || "59",
    net_roll_call_sort,
    default_secondary_ncs: cleanUpper(input.default_secondary_ncs ?? base.default_secondary_ncs, 24),

    rp_default_corridor_width_miles: clampInt(
      input.rp_default_corridor_width_miles,
      base.rp_default_corridor_width_miles,
      5,
      250
    ),
    rp_default_proximity_radius_miles: clampInt(
      input.rp_default_proximity_radius_miles,
      base.rp_default_proximity_radius_miles,
      5,
      300
    ),
    rp_default_dmr_talkgroups:
      cleanSingleLine(input.rp_default_dmr_talkgroups ?? base.rp_default_dmr_talkgroups, 400) ||
      DEFAULT_SUITE_PREFERENCES.rp_default_dmr_talkgroups,
    rp_default_exports_dir: sanitizeFolderPath(
      input.rp_default_exports_dir ?? base.rp_default_exports_dir,
      400
    ),
  };
}

/**
 * Parse a DMR talkgroup spec string ("Local 9=9,Texas Statewide=3148,TAC 310=310")
 * into structured [{ name, id, timeSlot }] entries for RadioPlanner DMR expansion.
 */
export interface ParsedDmrTalkgroup {
  name: string;
  id: string;
  timeSlot: number;
}

/**
 * Parses DMR talkgroups spec.
 * @param spec — spec input parameter.
 */
export function parseDmrTalkgroupsSpec(spec: string): ParsedDmrTalkgroup[] {
  const out: ParsedDmrTalkgroup[] = [];
  for (const rawPart of String(spec || "").split(/[,;\n]+/)) {
    const part = rawPart.trim();
    if (!part) continue;
    const eqIdx = part.indexOf("=");
    if (eqIdx > 0) {
      const name = cleanSingleLine(part.slice(0, eqIdx), 32);
      const rhs = part.slice(eqIdx + 1).trim();
      const [idPart, tsPart] = rhs.split(":");
      const id = idPart.replace(/[^0-9]/g, "");
      if (name && id) {
        const ts = tsPart === "1" ? 1 : tsPart === "2" ? 2 : id === "9" ? 1 : 2;
        out.push({ name, id, timeSlot: ts });
      }
    } else if (/^\d+$/.test(part)) {
      out.push({ name: `TG ${part}`, id: part, timeSlot: part === "9" ? 1 : 2 });
    }
  }
  if (out.length === 0) {
    return [
      { name: "Local 9", id: "9", timeSlot: 1 },
      { name: "TX State", id: "3148", timeSlot: 2 },
      { name: "TAC 310", id: "310", timeSlot: 2 },
      { name: "NAm 93", id: "93", timeSlot: 2 },
      { name: "WW 91", id: "91", timeSlot: 2 },
    ];
  }
  return out;
}

const CONFIG_KEY_TO_PREF: Record<string, keyof SuiteSharedPreferences> = {
  OPERATOR_CALL: "operator_call",
  OPERATOR_NAME: "operator_name",
  OPERATOR_QTH: "operator_qth",
  HOME_GRID: "home_grid",
  HOME_COUNTY: "home_county",
  HOME_STATE: "home_state",
  LOOKUP_CACHE_TTL_DAYS: "lookup_cache_ttl_days",
  QRZ_USER: "qrz_user",
  NTS_START_MSG_NUMBER: "nts_start_msg_number",
  NTS_DEFAULT_PRECEDENCE: "nts_default_precedence",
  NTS_DEFAULT_HX: "nts_default_hx",
  NTS_DEFAULT_PRINT_LAYOUT: "nts_default_print_layout",
  NTS_AUTO_SYNC_INTERVAL_SEC: "nts_auto_sync_interval_sec",
  NET_DEFAULT_SIGNAL_REPORT: "net_default_signal_report",
  NET_ROLL_CALL_SORT: "net_roll_call_sort",
  DEFAULT_SECONDARY_NCS: "default_secondary_ncs",
  RP_DEFAULT_CORRIDOR_WIDTH_MILES: "rp_default_corridor_width_miles",
  RP_DEFAULT_PROXIMITY_RADIUS_MILES: "rp_default_proximity_radius_miles",
  RP_DEFAULT_DMR_TALKGROUPS: "rp_default_dmr_talkgroups",
  RP_DEFAULT_EXPORTS_DIR: "rp_default_exports_dir",
};

/**
 * Read shared suite preferences from `W5CDN/shared/config.txt` (if present).
 */
export function readSharedSuitePreferences(
  sharedConfigPath: string,
  fallback: SuiteSharedPreferences = DEFAULT_SUITE_PREFERENCES
): SuiteSharedPreferences {
  if (!sharedConfigPath || !fs.existsSync(sharedConfigPath)) {
    return sanitizeSuitePreferences({}, fallback);
  }
  try {
    const rawMap = parseConfigText(fs.readFileSync(sharedConfigPath, "utf-8"));
    const mapped: Partial<Record<keyof SuiteSharedPreferences, unknown>> = {};
    for (const [envKey, prefKey] of Object.entries(CONFIG_KEY_TO_PREF)) {
      if (rawMap[envKey] !== undefined && rawMap[envKey] !== "") {
        mapped[prefKey] = rawMap[envKey];
      }
    }
    return sanitizeSuitePreferences(mapped, fallback);
  } catch {
    return sanitizeSuitePreferences({}, fallback);
  }
}

/**
 * Merge and persist shared suite preferences to `W5CDN/shared/config.txt`,
 * preserving any custom/unknown keys (such as `QRZ_PASS` or `BPQ_PASS`) already in the file.
 */
export function writeSharedSuitePreferences(
  sharedConfigPath: string,
  updates: Partial<SuiteSharedPreferences>
): SuiteSharedPreferences {
  const existing = readSharedSuitePreferences(sharedConfigPath);
  const merged = sanitizeSuitePreferences(updates, existing);

  let extraEntries: Record<string, string> = {};
  if (sharedConfigPath && fs.existsSync(sharedConfigPath)) {
    try {
      extraEntries = parseConfigText(fs.readFileSync(sharedConfigPath, "utf-8"));
    } catch {
      extraEntries = {};
    }
  }

  for (const [envKey, prefKey] of Object.entries(CONFIG_KEY_TO_PREF)) {
    const val = merged[prefKey];
    extraEntries[envKey] = val === undefined || val === null ? "" : String(val);
  }

  if (sharedConfigPath) {
    try {
      fs.mkdirSync(path.dirname(sharedConfigPath), { recursive: true });
      const lines = [
        "# W5CDN Amateur Radio Suite — Shared Configuration (Net Logger • NTS Traffic • RadioPlanner)",
        "# Auto-synchronized when saving Preferences in any W5CDN application.",
        "",
        "# --- [ALL 3 APPS] Shared Station & Lookup Profile ---",
        `OPERATOR_CALL=${extraEntries.OPERATOR_CALL || merged.operator_call}`,
        `OPERATOR_NAME=${extraEntries.OPERATOR_NAME || merged.operator_name}`,
        `OPERATOR_QTH=${extraEntries.OPERATOR_QTH || merged.operator_qth}`,
        `HOME_GRID=${extraEntries.HOME_GRID || merged.home_grid}`,
        `HOME_COUNTY=${extraEntries.HOME_COUNTY || merged.home_county}`,
        `HOME_STATE=${extraEntries.HOME_STATE || merged.home_state}`,
        `LOOKUP_CACHE_TTL_DAYS=${merged.lookup_cache_ttl_days}`,
        `QRZ_USER=${extraEntries.QRZ_USER || merged.qrz_user}`,
        "",
        "# --- [NTS Traffic Manager & Net Logger Radiograms] ---",
        `NTS_START_MSG_NUMBER=${merged.nts_start_msg_number}`,
        `NTS_DEFAULT_PRECEDENCE=${merged.nts_default_precedence}`,
        `NTS_DEFAULT_HX=${merged.nts_default_hx}`,
        `NTS_DEFAULT_PRINT_LAYOUT=${merged.nts_default_print_layout}`,
        `NTS_AUTO_SYNC_INTERVAL_SEC=${merged.nts_auto_sync_interval_sec}`,
        "",
        "# --- [Net Logger Only] ---",
        `NET_DEFAULT_SIGNAL_REPORT=${merged.net_default_signal_report}`,
        `NET_ROLL_CALL_SORT=${merged.net_roll_call_sort}`,
        `DEFAULT_SECONDARY_NCS=${merged.default_secondary_ncs}`,
        "",
        "# --- [RadioPlanner Only] ---",
        `RP_DEFAULT_CORRIDOR_WIDTH_MILES=${merged.rp_default_corridor_width_miles}`,
        `RP_DEFAULT_PROXIMITY_RADIUS_MILES=${merged.rp_default_proximity_radius_miles}`,
        `RP_DEFAULT_DMR_TALKGROUPS=${merged.rp_default_dmr_talkgroups}`,
        `RP_DEFAULT_EXPORTS_DIR=${merged.rp_default_exports_dir}`,
      ];

      const knownKeys = new Set(Object.keys(CONFIG_KEY_TO_PREF));
      const customLines: string[] = [];
      for (const [k, v] of Object.entries(extraEntries)) {
        if (!knownKeys.has(k) && v !== undefined && v !== "") {
          customLines.push(`${k}=${v}`);
        }
      }
      if (customLines.length > 0) {
        lines.push("", "# --- Custom / Environment Overrides ---", ...customLines);
      }
      lines.push("");
      writeFileAtomicSync(sharedConfigPath, lines.join("\n"));
    } catch {
      // Non-fatal if read-only filesystem
    }
  }

  return merged;
}
