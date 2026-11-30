/**
 * @file tests/contracts.test.ts — Automated unit tests for cross-suite data contracts and runtime schema validators.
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
import { describe, expect, it } from "vitest";
import {
  SUITE_DESKTOP_CSP,
  appendSuiteDiagnosticLog,
  isTrustedDesktopIpcSender,
  parseNetLoggerRepeaterPresetsJson,
  readSuiteDiagnosticLogTail,
  redactDiagnosticSecrets,
  validateArrlRadiogramContract,
  validateSharedOperatorCacheContract,
  validateSharedSuitePreferencesContract,
  validateSuiteAppRegistryContract,
  validateSuiteRepeaterPresetContract,
} from "../src";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

describe("cross-suite data contracts & runtime validators", () => {
  it("validates SuiteRepeaterPreset and parses Net Logger / RadioPlanner preset JSON payloads", () => {
    const valid = validateSuiteRepeaterPresetContract({
      source_app: "W5CDN RadioPlanner",
      net_type: "Skywarn",
      name: "Tyler 146.940",
      callsign: "w5etx",
      frequency: "146.9400",
      band: "2m",
      mode: "fm",
      tone_offset: "PL 136.5 Hz, -0.600",
      city: "Tyler",
      state: "tx",
      notes: "East Texas Skywarn primary",
    });
    expect(valid.ok).toBe(true);
    expect(valid.value?.callsign).toBe("W5ETX");
    expect(valid.value?.frequency).toBe("146.94");
    expect(valid.value?.mode).toBe("FM");
    expect(valid.value?.state).toBe("TX");

    const invalid = validateSuiteRepeaterPresetContract({ frequency: "bad" });
    expect(invalid.ok).toBe(false);
    expect(invalid.errors[0]).toContain("valid positive frequency");

    // Parse Net Logger net_type_defaults map
    const mapRes = parseNetLoggerRepeaterPresetsJson(
      JSON.stringify({
        net_type_defaults: {
          ARES: { frequency: "147.120", band: "2m", mode: "FM", tone_offset: "PL 136.5 Hz" },
          Skywarn: { frequency: "146.940", band: "2m", mode: "FM", tone_offset: "PL 136.5 Hz" },
        },
      })
    );
    expect(mapRes.ok).toBe(true);
    expect(mapRes.value?.length).toBe(2);

    // Parse RadioPlanner { preset: ... } envelope
    const envRes = parseNetLoggerRepeaterPresetsJson({
      ok: true,
      preset: { net_type: "Club VHF/UHF", frequency: "146.880", mode: "FM" },
    });
    expect(envRes.ok).toBe(true);
    expect(envRes.value?.[0]?.frequency).toBe("146.88");

    // Parse { presets: [...] }, single preset object, and plain key-value map
    const presetsArrRes = parseNetLoggerRepeaterPresetsJson({
      presets: [{ net_type: "ARES", frequency: "147.000", mode: "FM" }],
    });
    expect(presetsArrRes.ok).toBe(true);
    const singleObjRes = parseNetLoggerRepeaterPresetsJson({
      frequency: "146.520",
      mode: "FM",
      source_app: "W5CDN Net Logger",
    });
    expect(singleObjRes.ok).toBe(true);
    expect(singleObjRes.value?.[0]?.source_app).toBe("W5CDN Net Logger");
    const plainMapRes = parseNetLoggerRepeaterPresetsJson({
      RACES: { frequency: "444.500", mode: "FM" },
    });
    expect(plainMapRes.ok).toBe(true);

    // Reject malformed JSON and non-object preset
    expect( validateSuiteRepeaterPresetContract(null).ok).toBe(false);
    expect(parseNetLoggerRepeaterPresetsJson(null).ok).toBe(false);
    expect(parseNetLoggerRepeaterPresetsJson("{not-json").ok).toBe(false);
    expect(parseNetLoggerRepeaterPresetsJson([]).ok).toBe(false);
    expect(parseNetLoggerRepeaterPresetsJson([{ frequency: "invalid" }]).ok).toBe(false);
  });

  it("validates shared suite preferences, operator cache, app registry, and ARRL radiogram contracts", () => {
    const prefRes = validateSharedSuitePreferencesContract({
      operator_call: "w5cdn",
      home_grid: "em22",
      home_state: "tx",
      lookup_cache_ttl_days: 45,
    });
    expect(prefRes.ok).toBe(true);
    expect(prefRes.value?.operator_call).toBe("W5CDN");
    expect(validateSharedSuitePreferencesContract(null).ok).toBe(false);

    const cacheRes = validateSharedOperatorCacheContract({
      operators: {
        w5cdn: {
          callsign: "w5cdn",
          source: "qrz",
          name: "Eden Hare",
          qth: "Tyler, TX",
          grid: "em22",
          lat: 32.35,
          lon: -95.3,
          updated_at: "2026-11-29T00:00:00Z",
        },
        k5tst: {
          callsign: "k5tst",
          source: "callook",
          name: "Test Op",
        },
        bad_entry: null,
      },
    });
    expect(cacheRes.ok).toBe(true);
    expect(cacheRes.value?.W5CDN?.name).toBe("Eden Hare");
    expect(cacheRes.value?.K5TST?.source).toBe("callook");
    expect(validateSharedOperatorCacheContract({ W5CDN: { callsign: "W5CDN", source: "cache" } }).ok).toBe(true);
    expect(validateSharedOperatorCacheContract("bad").ok).toBe(false);

    const regRes = validateSuiteAppRegistryContract({
      apps: {
        "Net-Logger": {
          appId: "Net-Logger",
          mode: "packaged",
          launchPath: "C:/Program Files/W5CDN/W5CDN Net Logger.exe",
          version: "0.3.0",
        },
        NTS: {
          appId: "NTS",
          mode: "source",
          launchPath: "C:/Users/edenb/Development/w5cdn-nts-traffic",
        },
      },
    });
    expect(regRes.ok).toBe(true);
    expect(regRes.value?.["Net-Logger"]?.mode).toBe("packaged");
    expect(regRes.value?.NTS?.mode).toBe("source");
    expect(validateSuiteAppRegistryContract(null).ok).toBe(false);
    expect(validateSuiteAppRegistryContract({ apps: { UnknownApp: {} } }).ok).toBe(false);
    expect(validateSuiteAppRegistryContract({ "Net-Logger": "not-an-obj" }).ok).toBe(false);
    expect(validateSuiteAppRegistryContract({ "Net-Logger": { mode: "source", launchPath: "" } }).ok).toBe(false);

    const rgRes = validateArrlRadiogramContract({
      msg_number: "105",
      precedence: "p",
      hx: "hxc",
      station_of_origin: "w5cdn",
      place_of_origin: "tyler tx",
      to_name: "smith county eoc",
      message_text: "ARL FIFTY EMERGENCY SHELTER OPEN X 73",
      signature: "w5cdn ec",
      status: "listed",
    });
    expect(rgRes.ok).toBe(true);
    expect(rgRes.value?.check_text).toBe("ARL 7");
    expect(rgRes.value?.precedence).toBe("P");

    expect(validateArrlRadiogramContract(null).ok).toBe(false);
    const badRg = validateArrlRadiogramContract({
      msg_number: "",
      precedence: "INVALID",
      status: "BAD_STATUS",
      message_text: "",
    });
    expect(badRg.ok).toBe(false);
    expect(badRg.errors.length).toBeGreaterThanOrEqual(3);
  });

  it("writes rotating secret-redacted diagnostic logs, validates desktop CSP, and checks IPC sender origins", () => {
    expect(SUITE_DESKTOP_CSP).toContain("default-src 'self' app: file:");
    expect(redactDiagnosticSecrets("qrz_pass=MySecret123 bpq_pass:TopSecret")).toBe(
      "qrz_pass=[REDACTED] bpq_pass:[REDACTED]"
    );
    expect(isTrustedDesktopIpcSender("app://local/index.html")).toBe(true);
    expect(isTrustedDesktopIpcSender("file:///C:/app/index.html")).toBe(true);
    expect(isTrustedDesktopIpcSender("https://evil.example.com")).toBe(false);
    expect(isTrustedDesktopIpcSender(null)).toBe(false);

    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sc-diag-"));
    try {
      const logPath = appendSuiteDiagnosticLog({
        baseDir: tmp,
        level: "WARN",
        event: "STARTUP_SELF_HEAL",
        detail: { qrz_pass: "SuperSecret", note: "quarantined corrupt db" },
        maxBytes: 40,
      });
      expect(logPath && fs.existsSync(logPath)).toBe(true);
      appendSuiteDiagnosticLog({
        baseDir: tmp,
        level: "ERROR",
        event: "UNHANDLED_REJECTION",
        detail: new Error("token=abc123xyz failed"),
        maxBytes: 40,
      });
      const tail = readSuiteDiagnosticLogTail(tmp, 10);
      expect(tail.length).toBeGreaterThanOrEqual(1);
      expect(tail.join("\n")).toContain("[REDACTED]");
      expect(tail.join("\n")).not.toContain("SuperSecret");
      expect(tail.join("\n")).not.toContain("abc123xyz");
      expect(fs.existsSync(path.join(tmp, "logs", "app.log.1"))).toBe(true);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
