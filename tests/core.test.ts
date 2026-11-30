/**
 * @file tests/core.test.ts — Automated test suite (core.test.ts).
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
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ARL_TEXTS,
  DEFAULT_SUITE_PREFERENCES,
  MONO_FONT_STACKS,
  SUITE_CORE_VERSION,
  SUITE_PREFERENCE_GROUPS,
  SUITE_THEMES,
  UI_FONT_STACKS,
  NwsWeatherService,
  baseCallsign,
  buildPrintableHtml,
  buildRadiogramFilename,
  buildServiceMessageDraft,
  clampCallsignFontSize,
  clampUiFontSize,
  cleanSingleLine,
  cleanUpper,
  computeArrlCheck,
  computeHxbExpiryIso,
  csvSafeCell,
  currentUtcCompact,
  currentUtcDateShort,
  deleteRadiogramFile,
  discoverInstalledSuiteApps,
  formatArrlBookText,
  formatArrlRadiogramText,
  getDefaultOsAppDataDir,
  getDefaultSuiteInstallRoots,
  haversineMiles,
  inferBandFromFreq,
  launchInstalledSuiteApp,
  loadConfigFile,
  loadSuiteWindowState,
  normalizeArrlHx,
  normalizeCallsign,
  parseArrlRadiogramFileText,
  parseConfigText,
  parseDmrTalkgroupsSpec,
  parseFrequencyMhz,
  parseHxFlags,
  pointToRouteMetrics,
  pointToSegmentDistanceMiles,
  readSharedOperatorCache,
  readSharedSuitePreferences,
  registerInstalledSuiteApp,
  resolveCockpitTheme,
  resolveMonoFont,
  resolveSuitePaths,
  resolveUiFont,
  safeChildPath,
  sanitizeFilename,
  sanitizeFolderPath,
  sanitizeHost,
  sanitizeHttpUrl,
  sanitizeSlug,
  sanitizeSuitePanelLayout,
  sanitizeSuitePreferences,
  sanitizeText,
  sanitizeUpperSlug,
  saveSuiteWindowState,
  syncRadiogramToFolder,
  utcNowIso,
  wrapArrlWords,
  writeSharedOperatorCache,
  writeSharedSuitePreferences,
} from "../src/index";

describe("sanitize & frequency helpers", () => {
  it("cleans strings, filenames, slugs, URLs, and hosts safely", () => {
    expect(SUITE_CORE_VERSION).toBe("0.7.0");
    expect(utcNowIso(new Date("2026-11-28T12:34:56.789Z"))).toBe("2026-11-28T12:34:56Z");
    expect(cleanSingleLine("  hello \r\n world \x00 ", 50)).toBe("hello world");
    expect(cleanUpper("  w5cdn/p  ")).toBe("W5CDN/P");
    expect(sanitizeText("Line1\nLine2\x00", 100)).toBe("Line1\nLine2");
    expect(sanitizeFilename("My:Bad*File?.txt")).toBe("My_Bad_File_.txt");
    expect(sanitizeFilename("...", "fallback.txt")).toBe("fallback.txt");
    expect(sanitizeSlug("Hello World 123!")).toBe("hello_world_123");
    expect(sanitizeUpperSlug("nr 101 / test")).toBe("NR_101_TEST");

    expect(sanitizeHttpUrl("192.168.1.50:8080/WebMail", "http")).toBe("http://192.168.1.50:8080/WebMail");
    expect(sanitizeHttpUrl("https://github.com/edenhare")).toBe("https://github.com/edenhare");
    expect(sanitizeHttpUrl("javascript:alert(1)")).toBe("");
    expect(sanitizeHttpUrl("")).toBe("");

    expect(sanitizeHost("192.168.1.10")).toBe("192.168.1.10");
    expect(sanitizeHost("bad host name!", "127.0.0.1")).toBe("127.0.0.1");

    expect(sanitizeFolderPath("C:\\Users\\W5CDN\\radiograms")).toBe("C:\\Users\\W5CDN\\radiograms");
    expect(sanitizeFolderPath("../secret")).toBe("");
  });

  it("enforces safeChildPath, csvSafeCell, callsigns, and frequency bands", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sc-path-"));
    try {
      expect(safeChildPath(tmp, "test.txt")).toBe(path.join(tmp, "test.txt"));
      expect(() => safeChildPath(tmp, "../escape.txt")).toThrow();
      expect(() => safeChildPath(tmp, "sub/file.txt")).toThrow();
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }

    expect(csvSafeCell("=CMD()")).toBe("'=CMD()");
    expect(csvSafeCell("-12")).toBe("-12");
    expect(csvSafeCell("-BAD")).toBe("'-BAD");
    expect(csvSafeCell("Normal")).toBe("Normal");

    expect(normalizeCallsign(" w5cdn/m ")).toBe("W5CDN/M");
    expect(() => normalizeCallsign("!!!")).toThrow();
    expect(baseCallsign("VE3/W5CDN/P")).toBe("W5CDN");

    expect(parseFrequencyMhz("146.940 MHz")).toBe(146.94);
    expect(parseFrequencyMhz("146940")).toBeCloseTo(146.94, 2);
    expect(inferBandFromFreq("146.940")).toBe("2m");
    expect(inferBandFromFreq(162.55)).toBe("WX");
    expect(inferBandFromFreq(121.5)).toBe("Airband");
    expect(inferBandFromFreq(462.675)).toBe("GMRS");
    expect(inferBandFromFreq(3.97)).toBe("80m");
    expect(inferBandFromFreq(444.5)).toBe("70cm");
    expect(inferBandFromFreq("invalid")).toBe("");
  });
});

describe("suitePaths & appearance", () => {
  it("resolves unified W5CDN suite directories and legacy fallbacks", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sc-suite-"));
    try {
      expect(getDefaultOsAppDataDir("win32", { APPDATA: "C:\\Roam" })).toBe("C:\\Roam");
      expect(getDefaultOsAppDataDir("linux", { XDG_CONFIG_HOME: "/home/op/.cfg" })).toBe("/home/op/.cfg");

      const ntsPaths = resolveSuitePaths(tmp, {}, { appId: "NTS" });
      expect(ntsPaths.suiteRoot).toBe(path.join(tmp, "W5CDN"));
      expect(ntsPaths.appDataDir).toBe(path.join(tmp, "W5CDN", "NTS"));
      expect(ntsPaths.sharedRadiogramsDir).toBe(path.join(tmp, "W5CDN", "shared", "radiograms"));

      // Legacy flat fallback when legacy DB exists
      const legacyDir = path.join(tmp, "w5cdn-nts-traffic");
      fs.mkdirSync(legacyDir, { recursive: true });
      fs.writeFileSync(path.join(legacyDir, "nts_traffic.db"), "dummy");
      const legacyResolved = resolveSuitePaths(tmp, {}, { appId: "NTS" });
      expect(legacyResolved.appDataDir).toBe(legacyDir);

      // Config loader
      const cfgPath = path.join(tmp, "config.txt");
      fs.writeFileSync(cfgPath, '# comment\nOPERATOR_CALL="K5TEST"\nQRZ_USER=\'W5CDN\'\n');
      const envObj: Record<string, string | undefined> = {};
      const parsed = loadConfigFile(cfgPath, envObj);
      expect(parsed.OPERATOR_CALL).toBe("K5TEST");
      expect(envObj.QRZ_USER).toBe("W5CDN");
      expect(parseConfigText("A=1\nB='2'")).toEqual({ A: "1", B: "2" });
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("validates themes, fonts, font sizes, and panel layouts", () => {
    expect(SUITE_THEMES.length).toBe(9);
    expect(UI_FONT_STACKS.system).toContain("Segoe UI");
    expect(MONO_FONT_STACKS.cascadia).toContain("Cascadia Mono");
    expect(resolveCockpitTheme("amber-crt")).toBe("amber-crt");
    expect(resolveCockpitTheme("DARK")).toBe("shack-dark");
    expect(resolveCockpitTheme("LIGHT")).toBe("daylight");
    expect(resolveCockpitTheme("HIGH_CONTRAST")).toBe("high-contrast");
    expect(resolveCockpitTheme("unknown")).toBe("shack-dark");
    expect(resolveUiFont("humanist")).toBe("humanist");
    expect(resolveUiFont("sans")).toBe("system");
    expect(resolveUiFont("bad")).toBe("system");
    expect(resolveMonoFont("courier")).toBe("courier");
    expect(resolveMonoFont("bad")).toBe("cascadia");
    expect(clampUiFontSize(99)).toBe(22);
    expect(clampUiFontSize(5)).toBe(11);
    expect(clampCallsignFontSize(30)).toBe(26);
    expect(clampCallsignFontSize(8)).toBe(12);

    const layout = sanitizeSuitePanelLayout(
      JSON.stringify({ queues: { visible: false, position: "right" }, vfo: { visible: false } }),
      {
        queues: { visible: true, position: "left" },
        vfo: { visible: true },
      }
    );
    expect(layout.queues).toEqual({ visible: false, position: "right" });
    expect(layout.vfo).toEqual({ visible: false });

    // Shared Suite Preferences & Grouping
    expect(SUITE_PREFERENCE_GROUPS).toHaveLength(4);
    expect(DEFAULT_SUITE_PREFERENCES.operator_call).toBe("W5CDN");
    const tmpPrefDir = fs.mkdtempSync(path.join(os.tmpdir(), "sc-prefs-"));
    try {
      const cfgFile = path.join(tmpPrefDir, "shared", "config.txt");
      const written = writeSharedSuitePreferences(cfgFile, {
        operator_call: "k5exp",
        home_grid: "em22ab",
        home_county: "Cherokee",
        home_state: "tx",
        lookup_cache_ttl_days: 45,
        nts_start_msg_number: 500,
        nts_default_precedence: "P",
        nts_default_hx: "hxc",
        nts_default_print_layout: "2up",
        nts_auto_sync_interval_sec: 15,
        net_default_signal_report: "59+20",
        net_roll_call_sort: "callsign_alpha",
        rp_default_corridor_width_miles: 40,
        rp_default_proximity_radius_miles: 75,
        rp_default_dmr_talkgroups: "Local 9=9:1,Statewide=3148:2",
      });
      expect(written.operator_call).toBe("K5EXP");
      expect(written.home_grid).toBe("EM22ab");
      expect(written.home_state).toBe("TX");
      expect(written.nts_start_msg_number).toBe(500);
      expect(written.nts_default_print_layout).toBe("2up");

      const reloaded = readSharedSuitePreferences(cfgFile);
      expect(reloaded.operator_call).toBe("K5EXP");
      expect(reloaded.lookup_cache_ttl_days).toBe(45);
      expect(reloaded.net_roll_call_sort).toBe("callsign_alpha");
      expect(reloaded.rp_default_corridor_width_miles).toBe(40);

      const tgs = parseDmrTalkgroupsSpec(reloaded.rp_default_dmr_talkgroups);
      expect(tgs).toEqual([
        { name: "Local 9", id: "9", timeSlot: 1 },
        { name: "Statewide", id: "3148", timeSlot: 2 },
      ]);
      expect(sanitizeSuitePreferences({ lookup_cache_ttl_days: 9999 }).lookup_cache_ttl_days).toBe(365);
    } finally {
      fs.rmSync(tmpPrefDir, { recursive: true, force: true });
    }
  });
});

describe("arrl radiogram formatting, parsing, printing & file sync", () => {
  it("computes ARRL checks, HX flags, formats and parses radiograms, and syncs files", () => {
    expect(ARL_TEXTS.length).toBeGreaterThan(40);
    expect(currentUtcCompact(new Date("2026-11-28T16:05:00Z"))).toBe("1605Z");
    expect(currentUtcDateShort(new Date("2026-11-28T16:05:00Z"))).toBe("NOV 28");
    expect(normalizeArrlHx("c g b24")).toBe("HXC HXG HXB24");
    expect(computeArrlCheck("ARL FIFTY ONE GREETINGS")).toEqual({
      count: 4,
      isArl: true,
      label: "ARL 4",
    });
    expect(parseHxFlags("HXC HXB24")).toEqual({
      svcRequired: true,
      hxbHours: 24,
      hasHxc: true,
      hasHxd: false,
    });
    expect(computeHxbExpiryIso("HXB24", "2026-11-28T00:00:00Z")).toBe("2026-11-29T00:00:00Z");
    expect(wrapArrlWords("ONE TWO THREE FOUR FIVE SIX", 5)).toEqual([
      "ONE TWO THREE FOUR FIVE",
      "SIX",
    ]);

    const rg = {
      id: 7,
      msg_number: "105",
      precedence: "P" as const,
      hx: "HXC",
      station_of_origin: "W5CDN",
      check_text: "ARL 5",
      place_of_origin: "TYLER, TX",
      time_filed: "1620Z",
      date_filed: "NOV 28",
      to_name: "EOC SMITH COUNTY",
      to_callsign: "K5EOC",
      to_address: "100 E ELM ST",
      to_city_state_zip: "TYLER, TX 75702",
      to_phone: "903-555-0100",
      to_email: "eoc@example.org",
      message_text: "ARL FIFTY ONE TEST MESSAGE",
      signature: "W5CDN",
      status: "LISTED" as const,
      received_from: "K5ABC",
      received_at: "1622Z",
      received_mode: "FM",
      sent_to: "",
      sent_at: "",
      file_path: "",
      created_at: "2026-11-28T16:20:00Z",
      updated_at: "2026-11-28T16:20:00Z",
    };

    const text = formatArrlRadiogramText(rg);
    expect(text).toContain("105 P HXC W5CDN ARL 5 TYLER, TX 1620Z NOV 28");
    expect(text).toContain("ARL FIFTY ONE TEST MESSAGE");

    const parsed = parseArrlRadiogramFileText(text);
    expect(parsed).not.toBeNull();
    expect(parsed?.msg_number).toBe("105");
    expect(parsed?.precedence).toBe("P");
    expect(parsed?.hx).toBe("HXC");
    expect(parsed?.station_of_origin).toBe("W5CDN");
    expect(parsed?.place_of_origin).toBe("TYLER, TX");
    expect(parsed?.time_filed).toBe("1620Z");
    expect(parsed?.date_filed).toBe("NOV 28");
    expect(parsed?.message_text).toBe("ARL FIFTY ONE TEST MESSAGE");
    expect(parsed?.received_from).toBe("K5ABC");

    const bookText = formatArrlBookText("DRILL BOOK", [rg]);
    expect(bookText).toContain("BOOK OF 1 P HXC W5CDN");

    const svcDelivered = buildServiceMessageDraft(rg, "delivered", "W5CDN", "TYLER, TX");
    expect(svcDelivered.message_text).toContain("ARL FORTY SEVEN 105");
    const svcRelayed = buildServiceMessageDraft(rg, "relayed", "W5CDN", "TYLER, TX");
    expect(svcRelayed.message_text).toContain("RELAYED TO");
    const svcHxb = buildServiceMessageDraft(rg, "cancelled_hxb", "W5CDN", "TYLER, TX");
    expect(svcHxb.message_text).toContain("CANCELLED PER HXB");
    const svcUndeliv = buildServiceMessageDraft(rg, "undeliverable", "W5CDN", "TYLER, TX");
    expect(svcUndeliv.message_text).toContain("ARL SIXTY SEVEN");

    const html = buildPrintableHtml([rg], "2up");
    expect(html).toContain("ARRL RADIOGRAM");

    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sc-rgsync-"));
    try {
      expect(buildRadiogramFilename(rg)).toBe("2026-11-28_NR105_P_W5CDN_id7.txt");
      const synced = syncRadiogramToFolder(rg, tmp);
      expect(fs.existsSync(synced)).toBe(true);
      deleteRadiogramFile(synced, tmp);
      expect(fs.existsSync(synced)).toBe(false);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("computes geodesic haversine and route cross-track metrics and fetches NWS alerts", async () => {
    const dist = haversineMiles(32.3513, -95.3011, 32.5252, -93.7502);
    expect(dist).toBeGreaterThan(85);
    expect(dist).toBeLessThan(100);

    const segDist = pointToSegmentDistanceMiles(32.4, -94.5, 32.3513, -95.3011, 32.5252, -93.7502);
    expect(segDist).toBeLessThan(15);

    const metrics = pointToRouteMetrics(32.4, -94.5, [
      [32.3513, -95.3011],
      [32.5252, -93.7502],
    ]);
    expect(metrics.crossTrackMiles).toBeLessThan(15);
    expect(metrics.alongTrackMiles).toBeGreaterThan(30);
    expect(pointToRouteMetrics(32.4, -94.5, []).crossTrackMiles).toBe(Infinity);
    expect(pointToRouteMetrics(32.3513, -95.3011, [[32.3513, -95.3011]]).crossTrackMiles).toBeCloseTo(0, 2);

    const mockFetch = (async (input: RequestInfo | URL) => {
      const u = String(input);
      if (u.includes("/zones?type=county&area=TX")) {
        return new Response(
          JSON.stringify({
            features: [{ properties: { id: "TXC423", name: "Smith County", cwa: ["SHV"] } }],
          }),
          { status: 200 }
        );
      }
      if (u.includes("/alerts/active")) {
        return new Response(
          JSON.stringify({
            features: [
              {
                id: "alert-1",
                properties: {
                  id: "alert-1",
                  event: "Severe Thunderstorm Warning",
                  severity: "Severe",
                  urgency: "Immediate",
                  certainty: "Observed",
                  headline: "Severe Thunderstorm Warning for Smith County",
                  areaDesc: "Smith, TX",
                  geocode: { UGC: ["TXC423"] },
                  description: "60 mph wind gusts and quarter size hail.",
                  instruction: "Move to an interior room.",
                },
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (u.includes("/products/types/HWO/locations/SHV")) {
        return new Response(JSON.stringify({ "@graph": [{ id: "hwo-1" }] }), { status: 200 });
      }
      if (u.includes("/products/hwo-1")) {
        return new Response(
          JSON.stringify({
            issuanceTime: "2026-11-29T12:00:00Z",
            issuingOffice: "SHV",
            productName: "Hazardous Weather Outlook",
            productText: "Scattered thunderstorms expected.",
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ "@graph": [] }), { status: 200 });
    }) as typeof fetch;

    const nws = new NwsWeatherService(mockFetch);
    const report = await nws.getCountyReport("Smith County", "TX");
    expect(report.alert_count).toBe(1);
    expect(String(report.plain_text)).toContain("SEVERE THUNDERSTORM WARNING");
    expect(String(report.plain_text)).toContain("HAZARDOUS WEATHER OUTLOOK");

    const stateAlerts = await nws.getAlertsForStates(["TX", "LA"]);
    expect(stateAlerts.online).toBe(true);
    expect(stateAlerts.count).toBe(1);

    const offlineNws = new NwsWeatherService(mockFetch, { offlineOnly: true });
    const offlineStateRes = await offlineNws.getAlertsForStates(["TX"]);
    expect(offlineStateRes.online).toBe(false);
    expect((await offlineNws.getAlertsForStates([])).count).toBe(0);
  });

  it("discovers only installed sibling W5CDN apps, hides switcher when 0 others exist, and launches installed apps", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sc-launcher-"));
    try {
      const sharedDir = path.join(tmp, "shared");
      const installRoot = path.join(tmp, "Programs", "W5CDN");
      const workspaceParent = path.join(tmp, "workspaces");
      fs.mkdirSync(sharedDir, { recursive: true });
      fs.mkdirSync(installRoot, { recursive: true });
      fs.mkdirSync(workspaceParent, { recursive: true });

      expect(getDefaultSuiteInstallRoots("win32", { LOCALAPPDATA: "C:\\Local", ProgramFiles: "C:\\PF" }).length).toBeGreaterThanOrEqual(2);
      expect(getDefaultSuiteInstallRoots("linux", {}).length).toBeGreaterThanOrEqual(2);

      // 1. When no other apps are installed -> visible: false, otherApps: []
      const emptyDiscovery = discoverInstalledSuiteApps({
        currentAppId: "NTS",
        sharedDir,
        installRoots: [installRoot],
        workspaceParentDir: workspaceParent,
        includeDefaultInstallRoots: false,
      });
      expect(emptyDiscovery.visible).toBe(false);
      expect(emptyDiscovery.otherApps).toEqual([]);

      // 2. Install ONLY Net Logger (packaged exe) — RadioPlanner is missing -> only Net Logger returned
      const netLoggerExe = path.join(installRoot, "NetLogger", "W5CDN Net Logger.exe");
      fs.mkdirSync(path.dirname(netLoggerExe), { recursive: true });
      fs.writeFileSync(netLoggerExe, "binary");

      const oneAppDiscovery = discoverInstalledSuiteApps({
        currentAppId: "NTS",
        sharedDir,
        installRoots: [installRoot],
        workspaceParentDir: workspaceParent,
        includeDefaultInstallRoots: false,
      });
      expect(oneAppDiscovery.visible).toBe(true);
      expect(oneAppDiscovery.otherApps.map((a) => a.id)).toEqual(["Net-Logger"]);
      expect(oneAppDiscovery.otherApps[0].mode).toBe("packaged");

      // Missing app (RadioPlanner) cannot be launched
      const missingLaunch = launchInstalledSuiteApp("RadioPlanner", {
        currentAppId: "NTS",
        sharedDir,
        installRoots: [installRoot],
        workspaceParentDir: workspaceParent,
        includeDefaultInstallRoots: false,
      });
      expect(missingLaunch.ok).toBe(false);

      // Current app (NTS) cannot launch itself
      const selfLaunch = launchInstalledSuiteApp("NTS", {
        currentAppId: "NTS",
        sharedDir,
        installRoots: [installRoot],
        includeDefaultInstallRoots: false,
      });
      expect(selfLaunch.ok).toBe(false);

      // 3. Add RadioPlanner as a sibling source workspace -> both Net-Logger and RadioPlanner returned
      const rpRepo = path.join(workspaceParent, "w5cdn-radio-planner");
      fs.mkdirSync(path.join(rpRepo, "src"), { recursive: true });
      fs.writeFileSync(
        path.join(rpRepo, "package.json"),
        JSON.stringify({ name: "w5cdn-radio-planner", version: "0.3.2" })
      );

      registerInstalledSuiteApp({
        sharedDir,
        appId: "RadioPlanner",
        mode: "source",
        launchPath: rpRepo,
        version: "0.3.2",
      });

      const twoAppDiscovery = discoverInstalledSuiteApps({
        currentAppId: "NTS",
        sharedDir,
        installRoots: [installRoot],
        workspaceParentDir: workspaceParent,
        includeDefaultInstallRoots: false,
      });
      expect(twoAppDiscovery.visible).toBe(true);
      expect(twoAppDiscovery.otherApps.map((a) => a.id)).toEqual(["Net-Logger", "RadioPlanner"]);

      // 4. Launch packaged and source apps via mock spawn
      const spawned: Array<{ cmd: string; args: readonly string[] }> = [];
      const mockSpawn = ((cmd: string, args: readonly string[]) => {
        spawned.push({ cmd, args });
        return { unref: () => {} } as unknown as ReturnType<typeof import("node:child_process").spawn>;
      }) as typeof import("node:child_process").spawn;

      const resPkg = launchInstalledSuiteApp(
        "Net-Logger",
        {
          currentAppId: "NTS",
          sharedDir,
          installRoots: [installRoot],
          workspaceParentDir: workspaceParent,
          includeDefaultInstallRoots: false,
        },
        mockSpawn
      );
      expect(resPkg.ok).toBe(true);
      expect(spawned[0].cmd).toBe(netLoggerExe);

      const resSrc = launchInstalledSuiteApp(
        "RadioPlanner",
        {
          currentAppId: "NTS",
          sharedDir,
          installRoots: [installRoot],
          workspaceParentDir: workspaceParent,
          includeDefaultInstallRoots: false,
        },
        mockSpawn
      );
      expect(resSrc.ok).toBe(true);
      expect(spawned[1].args).toEqual([rpRepo]);

      // 5. If Net Logger exe is uninstalled/deleted, it immediately disappears from discovery
      fs.rmSync(netLoggerExe, { force: true });
      const afterUninstall = discoverInstalledSuiteApps({
        currentAppId: "NTS",
        sharedDir,
        installRoots: [installRoot],
        workspaceParentDir: workspaceParent,
        includeDefaultInstallRoots: false,
      });
      expect(afterUninstall.otherApps.map((a) => a.id)).toEqual(["RadioPlanner"]);

      // Direct exe in installRoot + W5CDN_SUITE_INSTALL_ROOTS env var + packaged registry entry + spawn failure handling
      const directExe = path.join(installRoot, "W5CDN Net Logger.exe");
      fs.writeFileSync(directExe, "binary");
      registerInstalledSuiteApp({
        sharedDir,
        appId: "Net-Logger",
        mode: "packaged",
        launchPath: directExe,
        version: "0.4.0",
      });
      const envDisc = discoverInstalledSuiteApps({
        currentAppId: "NTS",
        sharedDir,
        includeDefaultInstallRoots: false,
        platform: "win32",
        env: { W5CDN_SUITE_INSTALL_ROOTS: installRoot },
      });
      expect(envDisc.otherApps.some((a) => a.id === "Net-Logger")).toBe(true);

      const failLaunch = launchInstalledSuiteApp(
        "Net-Logger",
        {
          currentAppId: "NTS",
          sharedDir,
          installRoots: [installRoot],
          includeDefaultInstallRoots: false,
        },
        (() => {
          throw new Error("spawn EACCES");
        }) as unknown as typeof import("node:child_process").spawn
      );
      expect(failLaunch.ok).toBe(false);
      expect(failLaunch.detail).toContain("spawn EACCES");

      // 6. Window state persistence & shared operator lookup cache
      const defWin = loadSuiteWindowState(tmp, { width: 1400, height: 880 });
      expect(defWin).toEqual({ width: 1400, height: 880, isMaximized: false });
      saveSuiteWindowState(tmp, { width: 1600, height: 960, x: 120, y: 80, isMaximized: true });
      const loadedWin = loadSuiteWindowState(tmp);
      expect(loadedWin).toEqual({ width: 1600, height: 960, x: 120, y: 80, isMaximized: true });

      expect(readSharedOperatorCache(sharedDir, "W5CDN", 30)).toBeNull();
      writeSharedOperatorCache(sharedDir, {
        found: true,
        source: "qrz",
        callsign: "W5CDN",
        name: "EDEN HARE",
        address: "100 MAIN ST",
        city: "TYLER",
        state: "TX",
        zip: "75701",
        city_state_zip: "TYLER, TX 75701",
        county: "SMITH",
        qth: "TYLER, TX",
        grid: "EM22",
        lat: 32.35,
        lon: -95.3,
        country: "USA",
        license_class: "EXTRA",
        email: "w5cdn@example.org",
      });
      const cachedOp = readSharedOperatorCache(sharedDir, "w5cdn/p", 30);
      expect(cachedOp?.found).toBe(true);
      expect(cachedOp?.source).toBe("cache");
      expect(cachedOp?.from_cache).toBe(true);
      expect(cachedOp?.name).toBe("EDEN HARE");
      expect(cachedOp?.grid).toBe("EM22");

      // Verify maxEntries pruning on shared operator cache
      writeSharedOperatorCache(
        sharedDir,
        {
          ...cachedOp!,
          source: "qrz",
          callsign: "K5NEW",
          name: "NEW OP",
        },
        { maxEntries: 1 }
      );
      expect(readSharedOperatorCache(sharedDir, "W5CDN", 30)).toBeNull();
      expect(readSharedOperatorCache(sharedDir, "K5NEW", 30)?.name).toBe("NEW OP");
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
