/**
 * @file src/contracts.ts — Canonical cross-suite data contracts, strict IPC/API DTO interfaces, and runtime schema validators.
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
import {
  type CoreRadiogram,
  type RadiogramPrecedence,
  type RadiogramStatus,
  computeArrlCheck,
  normalizeArrlHx,
} from "./arrl";
import type { CallsignLookupResult } from "./lookup";
import { cleanSingleLine, normalizeCallsign } from "./sanitize";
import type { SuiteAppId } from "./suitePaths";
import { type SuiteSharedPreferences, sanitizeSuitePreferences } from "./suitePreferences";

/**
 * Result returned by any runtime data contract validator.
 */
export interface ContractValidationResult<T> {
  ok: boolean;
  value: T | null;
  errors: string[];
}

/**
 * Canonical installed-application registry entry contract (`W5CDN/shared/installed-apps.json`).
 */
export interface SuiteAppRegistryEntry {
  appId: SuiteAppId;
  mode: "packaged" | "source";
  launchPath: string;
  version: string;
  updatedAt: string;
}

/**
 * Canonical cross-app repeater/channel preset contract exchanged between
 * W5CDN RadioPlanner (`GET /api/codeplug/channels/:slot/net-logger-preset` & Template Import)
 * and W5CDN Net Logger (`net_type_defaults` & Start Net frequency presets).
 */
export interface SuiteRepeaterPreset {
  schema_version: 1;
  source_app: "W5CDN RadioPlanner" | "W5CDN Net Logger";
  net_type: string;
  name: string;
  callsign: string;
  frequency: string;
  band: string;
  mode: string;
  tone_offset: string;
  city?: string;
  state?: string;
  notes?: string;
}

/**
 * Strict DTO contract for `buildMonthlyReportPreview()` in W5CDN Net Logger.
 */
export interface MonthlyNetReportPreviewContract<TRadiogram = unknown> {
  month: string;
  month_label: string;
  current_month: string;
  month_completed: boolean;
  can_finalize: boolean;
  can_save_report: boolean;
  sessions_count: number;
  checkins_count: number;
  traffic_count: number;
  radiograms_count: number;
  cancelled_radiograms_count: number;
  operator_hours: number;
  existing_report: TRadiogram | null;
  validation_warnings: string[];
  suggested_msg_number: string;
  suggested_message_text: string;
  suggested_check_count: number;
  suggested_check_text: string;
  operator_call: string;
}

/**
 * Strict DTO contract for a single month bucket in W5CDN Net Logger's NTS History view.
 */
export interface NtsHistoryMonthBucketContract<TRadiogram = unknown> {
  month: string;
  month_label: string;
  month_completed: boolean;
  sessions_count: number;
  checkins_count: number;
  messages_count: number;
  cancelled_count: number;
  open_count: number;
  operator_hours: number;
  net_reports: TRadiogram[];
  radiograms: TRadiogram[];
}

/**
 * Strict DTO contract for `getNtsHistory()` in W5CDN Net Logger.
 */
export interface NtsHistoryResponseContract<TRadiogram = unknown> {
  current_month: string;
  total_messages: number;
  total_net_reports: number;
  total_cancelled: number;
  months: NtsHistoryMonthBucketContract<TRadiogram>[];
}

/**
 * Strict DTO contract for outbound Packet BBS / Winlink digital dispatch results.
 */
export interface DigitalPushResultContract {
  ok: boolean;
  mode: "packet" | "winlink";
  method: "bpq_telnet" | "pat" | "outbox";
  to_address: string;
  subject: string;
  message: string;
  transcript: string;
  staged_path?: string;
  web_url?: string;
}

/**
 * Strict DTO contract for standalone or Git self-update execution results.
 */
export interface UpdateApplyResultContract {
  ok: boolean;
  mode: "standalone" | "git" | "source";
  message: string;
  backup_created?: boolean;
  backup_path?: string | null;
  installer_path?: string | null;
  restart_required?: boolean;
}

const VALID_SUITE_APP_IDS = new Set<SuiteAppId>(["Net-Logger", "NTS", "RadioPlanner"]);
const VALID_PRECEDENCES = new Set<RadiogramPrecedence>(["R", "W", "P", "EMERGENCY", "TEST R", "TEST P"]);
const VALID_STATUSES = new Set<RadiogramStatus>(["LISTED", "ASSIGNED", "RELAYED", "DELIVERED", "BOOKED", "CANCELLED"]);

/**
 * Normalizes an optional amateur callsign without throwing when blank.
 * @param raw — raw callsign input.
 * @returns Uppercase normalized callsign or empty string.
 */
function safeOptionalCallsign(raw: unknown): string {
  const s = cleanSingleLine(raw ?? "", 24).toUpperCase();
  if (!s) return "";
  try {
    return normalizeCallsign(s);
  } catch {
    return s;
  }
}

/**
 * Validates and normalizes a `SuiteRepeaterPreset` object exchanged between RadioPlanner and Net Logger.
 * @param raw — untrusted preset object.
 * @returns ContractValidationResult containing the normalized `SuiteRepeaterPreset` or validation errors.
 */
export function validateSuiteRepeaterPresetContract(raw: unknown): ContractValidationResult<SuiteRepeaterPreset> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, value: null, errors: ["Preset must be a JSON object"] };
  }
  const obj = raw as Record<string, unknown>;
  const errors: string[] = [];

  const freqRaw = cleanSingleLine(obj.frequency ?? obj.rxFreq ?? "", 32);
  const freqNum = Number.parseFloat(freqRaw);
  if (!freqRaw || !Number.isFinite(freqNum) || freqNum <= 0) {
    errors.push("Preset requires a valid positive frequency in MHz");
  }

  const mode = cleanSingleLine(obj.mode ?? "FM", 16).toUpperCase() || "FM";
  const netType = cleanSingleLine(obj.net_type ?? obj.netType ?? "Club VHF/UHF", 48) || "Club VHF/UHF";
  const callsign = safeOptionalCallsign(obj.callsign);
  const name = cleanSingleLine(obj.name ?? obj.net_name ?? (callsign || `${netType} (${freqRaw})`), 80);
  const band = cleanSingleLine(obj.band ?? "", 16);
  const toneOffset = cleanSingleLine(obj.tone_offset ?? obj.toneOffset ?? obj.tone ?? "", 64);
  const city = cleanSingleLine(obj.city ?? "", 64);
  const state = cleanSingleLine(obj.state ?? "", 16).toUpperCase();
  const notes = cleanSingleLine(obj.notes ?? obj.comment ?? "", 200);
  const sourceApp =
    obj.source_app === "W5CDN Net Logger" ? "W5CDN Net Logger" : "W5CDN RadioPlanner";

  if (errors.length > 0) {
    return { ok: false, value: null, errors };
  }

  return {
    ok: true,
    errors: [],
    value: {
      schema_version: 1,
      source_app: sourceApp,
      net_type: netType,
      name,
      callsign,
      frequency: Number.isFinite(freqNum) ? freqNum.toFixed(4).replace(/0+$/, "").replace(/\.$/, "") : freqRaw,
      band,
      mode,
      tone_offset: toneOffset,
      ...(city ? { city } : {}),
      ...(state ? { state } : {}),
      ...(notes ? { notes } : {}),
    },
  };
}

/**
 * Parses a JSON payload containing either a single `SuiteRepeaterPreset`, a `{ preset: ... }` wrapper,
 * an array of presets, or a W5CDN Net Logger `net_type_defaults` dictionary into validated `SuiteRepeaterPreset` items.
 * @param rawJson — JSON string or parsed object.
 * @returns ContractValidationResult containing an array of normalized `SuiteRepeaterPreset` records.
 */
export function parseNetLoggerRepeaterPresetsJson(
  rawJson: string | unknown
): ContractValidationResult<SuiteRepeaterPreset[]> {
  let parsed: unknown = rawJson;
  if (typeof rawJson === "string") {
    try {
      parsed = JSON.parse(rawJson);
    } catch {
      return { ok: false, value: null, errors: ["Invalid JSON syntax in repeater preset payload"] };
    }
  }
  if (!parsed || typeof parsed !== "object") {
    return { ok: false, value: null, errors: ["Repeater preset JSON must be an object or array"] };
  }

  const candidates: unknown[] = [];
  if (Array.isArray(parsed)) {
    candidates.push(...parsed);
  } else {
    const rec = parsed as Record<string, unknown>;
    if (rec.preset && typeof rec.preset === "object") {
      candidates.push(rec.preset);
    } else if (Array.isArray(rec.presets)) {
      candidates.push(...rec.presets);
    } else if (rec.net_type_defaults && typeof rec.net_type_defaults === "object" && !Array.isArray(rec.net_type_defaults)) {
      for (const [netType, val] of Object.entries(rec.net_type_defaults as Record<string, unknown>)) {
        if (val && typeof val === "object") {
          candidates.push({ net_type: netType, ...(val as Record<string, unknown>) });
        }
      }
    } else if (rec.frequency !== undefined || rec.rxFreq !== undefined) {
      candidates.push(rec);
    } else {
      for (const [netType, val] of Object.entries(rec)) {
        if (val && typeof val === "object" && !Array.isArray(val)) {
          candidates.push({ net_type: netType, ...(val as Record<string, unknown>) });
        }
      }
    }
  }

  const valid: SuiteRepeaterPreset[] = [];
  const errors: string[] = [];
  candidates.forEach((item, idx) => {
    const res = validateSuiteRepeaterPresetContract(item);
    if (res.ok && res.value) {
      valid.push(res.value);
    } else {
      errors.push(`Entry #${idx + 1}: ${res.errors.join("; ")}`);
    }
  });

  if (valid.length === 0) {
    return {
      ok: false,
      value: null,
      errors: errors.length ? errors : ["No valid repeater presets found in JSON payload"],
    };
  }
  return { ok: true, value: valid, errors };
}

/**
 * Validates a shared station & suite preferences payload (`W5CDN/shared/config.txt`).
 * @param raw — untrusted preferences object.
 * @returns ContractValidationResult with normalized `SuiteSharedPreferences`.
 */
export function validateSharedSuitePreferencesContract(
  raw: unknown
): ContractValidationResult<SuiteSharedPreferences> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, value: null, errors: ["Shared suite preferences must be an object"] };
  }
  const norm = sanitizeSuitePreferences(raw as Partial<Record<keyof SuiteSharedPreferences | string, unknown>>);
  return { ok: true, value: norm, errors: [] };
}

/**
 * Validates the shared offline operator lookup cache structure (`W5CDN/shared/operators-cache.json`).
 * @param raw — parsed JSON value from `operators-cache.json`.
 * @returns ContractValidationResult with validated callsign map.
 */
export function validateSharedOperatorCacheContract(
  raw: unknown
): ContractValidationResult<Record<string, CallsignLookupResult & { updated_at?: string }>> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, value: null, errors: ["Shared operator cache must be a JSON object"] };
  }
  const root = raw as Record<string, unknown>;
  const operatorsObj =
    root.operators && typeof root.operators === "object" && !Array.isArray(root.operators)
      ? (root.operators as Record<string, unknown>)
      : root;

  const validated: Record<string, CallsignLookupResult & { updated_at?: string }> = {};
  for (const [key, entry] of Object.entries(operatorsObj)) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const rec = entry as Record<string, unknown>;
    const call = safeOptionalCallsign(rec.callsign || key);
    if (!call) continue;
    validated[call] = {
      found: true,
      callsign: call,
      source: rec.source === "qrz" ? "qrz" : rec.source === "callook" ? "callook" : "cache",
      name: cleanSingleLine(rec.name ?? "", 120),
      address: cleanSingleLine(rec.address ?? "", 160),
      city: cleanSingleLine(rec.city ?? "", 80),
      state: cleanSingleLine(rec.state ?? "", 16).toUpperCase(),
      zip: cleanSingleLine(rec.zip ?? "", 20),
      city_state_zip: cleanSingleLine(rec.city_state_zip ?? "", 120),
      qth: cleanSingleLine(rec.qth ?? "", 120),
      grid: cleanSingleLine(rec.grid ?? "", 16).toUpperCase(),
      lat: typeof rec.lat === "number" && Number.isFinite(rec.lat) ? rec.lat : null,
      lon: typeof rec.lon === "number" && Number.isFinite(rec.lon) ? rec.lon : null,
      county: cleanSingleLine(rec.county ?? "", 80),
      country: cleanSingleLine(rec.country ?? "", 80),
      license_class: cleanSingleLine(rec.license_class ?? "", 32),
      email: cleanSingleLine(rec.email ?? "", 120),
      message: "",
      ...(typeof rec.updated_at === "string" ? { updated_at: rec.updated_at } : {}),
    };
  }
  return { ok: true, value: validated, errors: [] };
}

/**
 * Validates the shared installed-application registry (`W5CDN/shared/installed-apps.json`).
 * @param raw — parsed JSON from `installed-apps.json`.
 * @returns ContractValidationResult with validated app registry map.
 */
export function validateSuiteAppRegistryContract(
  raw: unknown
): ContractValidationResult<Partial<Record<SuiteAppId, SuiteAppRegistryEntry>>> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, value: null, errors: ["Suite app registry must be a JSON object"] };
  }
  const root = raw as Record<string, unknown>;
  const appsObj =
    root.apps && typeof root.apps === "object" && !Array.isArray(root.apps)
      ? (root.apps as Record<string, unknown>)
      : root;

  const out: Partial<Record<SuiteAppId, SuiteAppRegistryEntry>> = {};
  const errors: string[] = [];
  for (const [appId, entry] of Object.entries(appsObj)) {
    if (!VALID_SUITE_APP_IDS.has(appId as SuiteAppId)) {
      errors.push(`Unknown suite appId: ${appId}`);
      continue;
    }
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      errors.push(`Registry entry for ${appId} must be an object`);
      continue;
    }
    const rec = entry as Record<string, unknown>;
    const launchPath = cleanSingleLine(rec.launchPath ?? "", 500);
    if (!launchPath) {
      errors.push(`Registry entry for ${appId} is missing launchPath`);
      continue;
    }
    out[appId as SuiteAppId] = {
      appId: appId as SuiteAppId,
      mode: rec.mode === "packaged" ? "packaged" : "source",
      launchPath,
      version: cleanSingleLine(rec.version ?? "0.1.0", 32) || "0.1.0",
      updatedAt: cleanSingleLine(rec.updatedAt ?? new Date().toISOString(), 64),
    };
  }
  return { ok: errors.length === 0, value: out, errors };
}

/**
 * Validates a `CoreRadiogram` record (`W5CDN/shared/radiograms/*.txt` and SQLite rows).
 * @param raw — untrusted radiogram payload.
 * @returns ContractValidationResult with normalized `Omit<CoreRadiogram, "id"> & { check_count: number }`.
 */
export function validateArrlRadiogramContract(
  raw: unknown
): ContractValidationResult<
  Omit<CoreRadiogram, "id" | "file_path" | "created_at" | "updated_at"> & { check_count: number; notes?: string }
> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, value: null, errors: ["Radiogram payload must be an object"] };
  }
  const rec = raw as Record<string, unknown>;
  const errors: string[] = [];
  const msgNumber = cleanSingleLine(rec.msg_number ?? "", 24).toUpperCase();
  if (!msgNumber) errors.push("Radiogram msg_number is required");

  const precRaw = cleanSingleLine(rec.precedence ?? "R", 16).toUpperCase();
  if (!VALID_PRECEDENCES.has(precRaw as RadiogramPrecedence)) {
    errors.push(`Invalid ARRL precedence: ${precRaw}`);
  }
  const statusRaw = cleanSingleLine(rec.status ?? "LISTED", 16).toUpperCase();
  if (statusRaw && !VALID_STATUSES.has(statusRaw as RadiogramStatus)) {
    errors.push(`Invalid ARRL radiogram status: ${statusRaw}`);
  }

  const msgText = String(rec.message_text ?? "").trim().toUpperCase();
  if (!msgText) errors.push("Radiogram message_text is required");

  if (errors.length > 0) {
    return { ok: false, value: null, errors };
  }

  const ck = computeArrlCheck(msgText);
  return {
    ok: true,
    errors: [],
    value: {
      msg_number: msgNumber,
      precedence: precRaw as RadiogramPrecedence,
      hx: normalizeArrlHx(cleanSingleLine(rec.hx ?? "", 24)),
      station_of_origin: safeOptionalCallsign(rec.station_of_origin ?? "W5CDN") || "W5CDN",
      check_count: ck.count,
      check_text: ck.label,
      place_of_origin: cleanSingleLine(rec.place_of_origin ?? "", 120).toUpperCase(),
      time_filed: cleanSingleLine(rec.time_filed ?? "", 16).toUpperCase(),
      date_filed: cleanSingleLine(rec.date_filed ?? "", 24).toUpperCase(),
      to_name: cleanSingleLine(rec.to_name ?? "", 120).toUpperCase(),
      to_callsign: safeOptionalCallsign(rec.to_callsign),
      to_address: cleanSingleLine(rec.to_address ?? "", 200).toUpperCase(),
      to_city_state_zip: cleanSingleLine(rec.to_city_state_zip ?? "", 160).toUpperCase(),
      to_phone: cleanSingleLine(rec.to_phone ?? "", 60).toUpperCase(),
      to_email: cleanSingleLine(rec.to_email ?? "", 120),
      message_text: msgText,
      signature: cleanSingleLine(rec.signature ?? "", 120).toUpperCase(),
      status: (statusRaw || "LISTED") as RadiogramStatus,
      received_from: safeOptionalCallsign(rec.received_from),
      received_at: cleanSingleLine(rec.received_at ?? "", 32).toUpperCase(),
      sent_to: safeOptionalCallsign(rec.sent_to),
      sent_at: cleanSingleLine(rec.sent_at ?? "", 32).toUpperCase(),
      delivered_at: cleanSingleLine(rec.delivered_at ?? "", 32).toUpperCase(),
      net_name: cleanSingleLine(rec.net_name ?? "", 120),
      notes: cleanSingleLine(rec.notes ?? "", 1000),
    },
  };
}
