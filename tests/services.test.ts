/**
 * @file tests/services.test.ts — Automated test suite (services.test.ts).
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
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import {
  CallsignLookupClient,
  SQLITE_HEADER,
  UpdateError,
  applyGitUpdate,
  applyStandaloneUpdate,
  assertSafeXml,
  buildNtsBbsSubject,
  buildSqliteBackupZip,
  checkForUpdate,
  cleanupUpdateStaging,
  detectInstallMode,
  isNewerVersion,
  parseSemver,
  parseSha256Sums,
  pushRadiogramDigital,
  restoreSqliteBackupZip,
  safeUpdateErrorMessage,
  selectReleaseAsset,
  testBpqTelnetConnection,
  validateDownloadUrl,
  verifySha256,
  writeStandaloneHelperScript,
} from "../src/index";

describe("lookup, digital, backup & updater", () => {
  it("looks up callsigns via QRZ XML, handles session expiry, and falls back to Callook.info", async () => {
    const client = new CallsignLookupClient("W5CDN-Test/0.1.0");
    expect(() => assertSafeXml("<!DOCTYPE foo>")).toThrow();

    const missingCreds = await client.testQrzLogin("", "");
    expect(missingCreds.ok).toBe(false);

    let sessionExpiredOnce = true;
    const mockFetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("username=BADHTTP")) {
        return new Response("err", { status: 500 });
      }
      if (url.includes("username=BADLOGIN")) {
        return new Response("<QRZDatabase><Session><Error>Username/password incorrect</Error></Session></QRZDatabase>", {
          status: 200,
        });
      }
      if (url.includes("username=W5CDN")) {
        return new Response("<QRZDatabase><Session><Key>KEY123</Key><SubExp>2027</SubExp></Session></QRZDatabase>", {
          status: 200,
        });
      }
      if (url.includes("s=KEY123") && url.includes("callsign=K5EXP")) {
        if (sessionExpiredOnce) {
          sessionExpiredOnce = false;
          return new Response("<QRZDatabase><Session><Error>Session Timeout</Error></Session></QRZDatabase>", {
            status: 200,
          });
        }
        return new Response(
          "<QRZDatabase><Callsign><call>K5EXP</call><fname>Exp</fname><name>User</name><addr2>Austin</addr2><state>TX</state></Callsign></QRZDatabase>",
          { status: 200 }
        );
      }
      if (url.includes("s=KEY123") && url.includes("callsign=K5QRZ")) {
        return new Response(
          "<QRZDatabase><Callsign><call>K5QRZ</call><fname>Alice</fname><name>Operator</name><addr1>123 Main</addr1><addr2>Tyler</addr2><state>TX</state><zip>75701</zip><grid>EM22</grid><email>alice@example.com</email></Callsign></QRZDatabase>",
          { status: 200 }
        );
      }
      if (url.includes("callook.info/W5FCC/json")) {
        return new Response(
          JSON.stringify({
            status: "VALID",
            name: "BOB HAM",
            current: { callsign: "W5FCC", operClass: "EXTRA" },
            address: { line1: "456 Oak", line2: "DALLAS, TX 75201" },
            location: { gridsquare: "EM12" },
          }),
          { status: 200 }
        );
      }
      return new Response("{}", { status: 404 });
    }) as typeof fetch;

    expect((await client.testQrzLogin("BADHTTP", "p", mockFetch)).ok).toBe(false);
    expect((await client.testQrzLogin("BADLOGIN", "p", mockFetch)).ok).toBe(false);

    const loginRes = await client.testQrzLogin("W5CDN", "secret", mockFetch);
    expect(loginRes.ok).toBe(true);

    const qrzRes = await client.lookup("k5qrz", "W5CDN", "secret", mockFetch);
    expect(qrzRes.found).toBe(true);
    expect(qrzRes.source).toBe("qrz");
    expect(qrzRes.city_state_zip).toBe("TYLER, TX 75701");

    const expRes = await client.lookup("K5EXP", "W5CDN", "secret", mockFetch);
    expect(expRes.found).toBe(true);
    expect(expRes.callsign).toBe("K5EXP");

    client.resetSession();
    const callookRes = await client.lookup("W5FCC", "", "", mockFetch);
    expect(callookRes.found).toBe(true);
    expect(callookRes.source).toBe("callook");
    expect(callookRes.zip).toBe("75201");

    const notFoundRes = await client.lookup("N0NONE", "", "", mockFetch);
    expect(notFoundRes.found).toBe(false);

    const emptyRes = await client.lookup("", "", "", mockFetch);
    expect(emptyRes.found).toBe(false);
  });

  it("pushes radiograms to Outbox and LinBPQ Telnet and handles errors", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sc-dig-"));
    const rg = {
      id: 1,
      msg_number: "101",
      precedence: "R" as const,
      hx: "HXG",
      station_of_origin: "W5CDN",
      check_text: "3",
      place_of_origin: "TYLER, TX",
      time_filed: "1200Z",
      date_filed: "NOV 28",
      to_name: "BOB",
      to_callsign: "K5BOB",
      to_address: "",
      to_city_state_zip: "TYLER, TX 75701",
      to_phone: "",
      to_email: "bob@example.com",
      message_text: "TEST ONE TWO",
      signature: "W5CDN",
      status: "LISTED" as const,
      received_from: "",
      received_at: "",
      sent_to: "",
      sent_at: "",
      file_path: "",
      created_at: "2026-11-28T12:00:00Z",
      updated_at: "2026-11-28T12:00:00Z",
    };

    try {
      expect(buildNtsBbsSubject(rg)).toBe("75701 TYLER TX R NR 101 K5BOB");

      const outboxCfg = {
        packet_enabled: true,
        winlink_enabled: true,
        method: "outbox" as const,
        default_to: "",
        bpq_host: "",
        bpq_port: 0,
        bpq_bbs_cmd: "BBS",
        bpq_user: "",
        bpq_pass_set: false,
        bpq_nts_type: "ST" as const,
        bpq_wl_prefix: "RMS:",
        bpq_webmail_url: "",
        pat_url: "",
        outbox_dir: tmp,
      };

      // Missing destination
      const noDest = await pushRadiogramDigital(
        rg,
        { radiogram_id: 1, mode: "packet", to_address: "" },
        outboxCfg,
        ""
      );
      expect(noDest.ok).toBe(false);

      // Missing BPQ host/user
      const missingBpq = await testBpqTelnetConnection({ ...outboxCfg, method: "bpq_telnet" }, "");
      expect(missingBpq.ok).toBe(false);
      const missingBpqPush = await pushRadiogramDigital(
        rg,
        { radiogram_id: 1, mode: "packet", to_address: "TXNTS" },
        { ...outboxCfg, method: "bpq_telnet" },
        ""
      );
      expect(missingBpqPush.ok).toBe(false);

      const staged = await pushRadiogramDigital(
        rg,
        { radiogram_id: 1, mode: "packet", to_address: "TXNTS" },
        outboxCfg,
        ""
      );
      expect(staged.ok).toBe(true);
      expect(fs.existsSync(staged.file_path!)).toBe(true);

      // Mock LinBPQ Telnet server
      const srv = net.createServer((sock) => {
        sock.write("user:\r\n");
        let step = 0;
        sock.on("data", (buf) => {
          const txt = buf.toString("utf-8");
          if (step === 0 && txt.includes("W5CDN")) {
            step = 1;
            sock.write("password:\r\n");
          } else if (step === 1 && txt.includes("pass123")) {
            step = 2;
            sock.write("Connected to Node\r\n");
          } else if (txt.includes("BBS")) {
            sock.write("de W5CDN>\r\n");
          } else if (txt.startsWith("SP ") || txt.startsWith("ST ")) {
            sock.write("Enter Title:\r\n");
          } else if (txt.includes("NR 101")) {
            sock.write("Enter Message Text (end with /ex):\r\n");
          } else if (txt.includes("/EX")) {
            sock.write("Message #42 Saved de W5CDN>\r\n");
          } else if (txt.trim() === "B") {
            sock.write("73 Bye\r\n");
            sock.end();
          }
        });
      });

      await new Promise<void>((r) => srv.listen(0, "127.0.0.1", () => r()));
      const port = (srv.address() as net.AddressInfo).port;
      const bpqCfg = {
        ...outboxCfg,
        method: "bpq_telnet" as const,
        bpq_host: "127.0.0.1",
        bpq_port: port,
        bpq_user: "W5CDN",
      };

      const testRes = await testBpqTelnetConnection(bpqCfg, "pass123");
      expect(testRes.ok).toBe(true);

      const pushRes = await pushRadiogramDigital(
        rg,
        { radiogram_id: 1, mode: "winlink", to_address: "bob@winlink.org" },
        bpqCfg,
        "pass123"
      );
      expect(pushRes.ok).toBe(true);

      await new Promise<void>((r) => srv.close(() => r()));

      // Missing destination and missing BPQ config error branches
      const noDestPkt = await pushRadiogramDigital(
        rg,
        { radiogram_id: 1, mode: "packet", to_address: "" },
        { ...outboxCfg, default_to: "" },
        ""
      );
      expect(noDestPkt.ok).toBe(false);
      const noDestWl = await pushRadiogramDigital(
        rg,
        { radiogram_id: 1, mode: "winlink", to_address: "" },
        { ...outboxCfg, default_to: "" },
        ""
      );
      expect(noDestWl.ok).toBe(false);
      const missingBpqTest = await testBpqTelnetConnection({ ...outboxCfg, bpq_host: "", bpq_user: "" }, "");
      expect(missingBpqTest.ok).toBe(false);

      // Rejected password server
      const badSrv = net.createServer((sock) => {
        sock.write("user:\r\n");
        sock.on("data", (buf) => {
          const txt = buf.toString("utf-8");
          if (txt.includes("W5CDN")) sock.write("password:\r\n");
          else if (txt.includes("wrong")) sock.write("Invalid password - access denied\r\n");
          else if (txt.trim() === "B") {
            sock.write("73 Bye\r\n");
            sock.end();
          }
        });
      });
      await new Promise<void>((r) => badSrv.listen(0, "127.0.0.1", () => r()));
      const badPort = (badSrv.address() as net.AddressInfo).port;
      const rejectedTest = await testBpqTelnetConnection({ ...bpqCfg, bpq_port: badPort }, "wrong");
      expect(rejectedTest.ok).toBe(false);
      await new Promise<void>((r) => badSrv.close(() => r()));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("creates and restores SQLite + radiograms ZIP backups and rejects unsafe archives", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sc-bak-"));
    try {
      const rgDir = path.join(tmp, "radiograms");
      fs.mkdirSync(rgDir, { recursive: true });
      fs.writeFileSync(path.join(rgDir, "msg1.txt"), "101 R W5CDN 2 TYLER TX\nBT\nTEST OK\nBT\nAR\n");

      const fakeDb = Buffer.concat([Buffer.from(SQLITE_HEADER, "latin1"), Buffer.alloc(64, 1)]);
      const zipBuf = await buildSqliteBackupZip({
        appName: "W5CDN NTS Traffic Manager",
        appVersion: "0.1.0",
        dbFileName: "nts_traffic.db",
        dbBytes: fakeDb,
        radiogramsDir: rgDir,
      });

      const restoreDir = path.join(tmp, "restored_rg");
      let restoredDbBytes: Uint8Array | null = null;
      const res = await restoreSqliteBackupZip({
        expectedDbFileName: "nts_traffic.db",
        zipBytes: zipBuf,
        radiogramsDir: restoreDir,
        onReplaceDbBytes: (bytes) => {
          restoredDbBytes = bytes;
        },
      });
      expect(res.ok).toBe(true);
      expect(res.restored_radiograms).toBe(1);
      expect(restoredDbBytes?.length).toBe(fakeDb.length);

      // Direct raw SQLite .db restore
      const rawRes = await restoreSqliteBackupZip({
        expectedDbFileName: "nts_traffic.db",
        zipBytes: fakeDb,
        onReplaceDbBytes: (bytes) => {
          restoredDbBytes = bytes;
        },
      });
      expect(rawRes.ok).toBe(true);

      // Empty archive
      await expect(
        restoreSqliteBackupZip({
          expectedDbFileName: "nts_traffic.db",
          zipBytes: Buffer.alloc(0),
          onReplaceDbBytes: () => {},
        })
      ).rejects.toThrow("Empty backup file");

      // Invalid ZIP
      await expect(
        restoreSqliteBackupZip({
          expectedDbFileName: "nts_traffic.db",
          zipBytes: Buffer.from("not-a-zip"),
          onReplaceDbBytes: () => {},
        })
      ).rejects.toThrow("Invalid ZIP");

      // Missing SQLite DB in ZIP
      const emptyZip = await new JSZip().file("readme.txt", "hello").generateAsync({ type: "nodebuffer" });
      await expect(
        restoreSqliteBackupZip({
          expectedDbFileName: "nts_traffic.db",
          zipBytes: emptyZip,
          onReplaceDbBytes: () => {},
        })
      ).rejects.toThrow("missing a valid");
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("checks and stages application updates (standalone & git) with SHA-256 verification", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sc-upd-"));
    try {
      expect(parseSemver("v1.2.3")).toEqual([1, 2, 3]);
      expect(parseSemver("invalid")).toEqual([0, 0, 0]);
      expect(isNewerVersion("v0.2.0", "0.1.0")).toBe(true);
      expect(isNewerVersion("0.1.0", "0.1.0")).toBe(false);
      expect(isNewerVersion("invalid", "0.1.0")).toBe(false);
      expect(detectInstallMode(tmp)).toBeTypeOf("string");
      expect(() => validateDownloadUrl("https://evil.example.com/pkg.exe")).toThrow(UpdateError);
      expect(() => validateDownloadUrl("not a url")).toThrow(UpdateError);
      expect(safeUpdateErrorMessage(new UpdateError("untrusted_url"))).toContain("allowed GitHub host");
      expect(safeUpdateErrorMessage(new Error("custom"))).toBe("custom");

      // Offline mode check
      const offlineCheck = await checkForUpdate({
        currentVersion: "0.1.0",
        repo: "edenhare/w5cdn-nts-traffic",
        offlineOnly: true,
      });
      expect(offlineCheck.online).toBe(false);

      // 404 check
      const notFoundCheck = await checkForUpdate({
        currentVersion: "0.1.0",
        repo: "edenhare/w5cdn-nts-traffic",
        fetchFn: (async () => new Response("{}", { status: 404 })) as typeof fetch,
      });
      expect(notFoundCheck.online).toBe(true);
      expect(notFoundCheck.update_available).toBe(false);

      // Linux & Windows helper scripts
      const winScript = writeStandaloneHelperScript({
        stagingRoot: tmp,
        installerPath: path.join(tmp, "setup.exe"),
        pid: 1234,
        platformName: "win32",
      });
      expect(fs.existsSync(winScript)).toBe(true);
      const winFallbackText = fs.readFileSync(winScript, "utf-8");
      expect(winFallbackText).toContain('start "" /wait "%INSTALLER_PATH%"');
      expect(winFallbackText).toContain('del /f /q "%INSTALLER_PATH%"');
      expect(winFallbackText).toContain('del /f /q "%~f0"');

      process.env.APPIMAGE = "/tmp/fake.AppImage";
      const linuxScript = writeStandaloneHelperScript({
        stagingRoot: tmp,
        installerPath: path.join(tmp, "app.AppImage"),
        pid: 1234,
        platformName: "linux",
      });
      delete process.env.APPIMAGE;
      expect(fs.existsSync(linuxScript)).toBe(true);
      const linuxScriptText = fs.readFileSync(linuxScript, "utf-8");
      expect(linuxScriptText).toContain('rm -f "$NEW_PKG"');
      expect(linuxScriptText).toContain('rm -f "$0"');
      expect(linuxScriptText).toContain('rmdir "$STAGING_DIR"');

      // Missing checksum in SHA256SUMS.txt
      await expect(
        applyStandaloneUpdate({
          baseDir: tmp,
          currentVersion: "0.1.0",
          assetName: "W5CDN-NTS-Setup-0.2.0.exe",
          assetUrl: "https://github.com/edenhare/w5cdn-nts-traffic/releases/download/v0.2.0/W5CDN-NTS-Setup-0.2.0.exe",
          checksumUrl: "https://github.com/edenhare/w5cdn-nts-traffic/releases/download/v0.2.0/SHA256SUMS.txt",
          fetchFn: (async () => new Response("", { status: 200 })) as typeof fetch,
          spawnHelper: false,
        })
      ).rejects.toThrow(UpdateError);

      // Non-main branch rejection in applyGitUpdate
      const nonMainDir = path.join(tmp, "nonmain");
      fs.mkdirSync(nonMainDir, { recursive: true });
      execFileSync("git", ["init", "-b", "feature/test", nonMainDir]);
      await expect(
        applyGitUpdate({
          currentVersion: "0.1.0",
          projectDir: nonMainDir,
        })
      ).rejects.toThrow(UpdateError);

      const assets = [
        { name: "W5CDN-NTS-Setup-0.2.0.exe", browser_download_url: "https://github.com/edenhare/w5cdn-nts-traffic/releases/download/v0.2.0/W5CDN-NTS-Setup-0.2.0.exe" },
        { name: "W5CDN-NTS-0.2.0.AppImage", browser_download_url: "https://github.com/edenhare/w5cdn-nts-traffic/releases/download/v0.2.0/W5CDN-NTS-0.2.0.AppImage" },
        { name: "W5CDN-NTS-0.2.0.dmg", browser_download_url: "https://github.com/edenhare/w5cdn-nts-traffic/releases/download/v0.2.0/W5CDN-NTS-0.2.0.dmg" },
        { name: "SHA256SUMS.txt", browser_download_url: "https://github.com/edenhare/w5cdn-nts-traffic/releases/download/v0.2.0/SHA256SUMS.txt" },
      ];
      expect(selectReleaseAsset(assets, "win32").asset?.name).toBe("W5CDN-NTS-Setup-0.2.0.exe");
      expect(selectReleaseAsset(assets, "linux").asset?.name).toBe("W5CDN-NTS-0.2.0.AppImage");
      expect(selectReleaseAsset(assets, "darwin").asset?.name).toBe("W5CDN-NTS-0.2.0.dmg");

      const fakeExe = Buffer.from("MZ-FAKE-INSTALLER-PAYLOAD");
      const fakeHash = crypto.createHash("sha256").update(fakeExe).digest("hex");
      const sumsText = `${fakeHash}  W5CDN-NTS-Setup-0.2.0.exe\n`;
      expect(parseSha256Sums(sumsText)["W5CDN-NTS-Setup-0.2.0.exe"]).toBe(fakeHash);
      // GitHub Releases replaces spaces with dots on uploaded assets; parseSha256Sums indexes both.
      const spacedSums = `${fakeHash}  W5CDN Net Logger Setup 0.5.0.exe\n`;
      expect(parseSha256Sums(spacedSums)["W5CDN Net Logger Setup 0.5.0.exe"]).toBe(fakeHash);
      expect(parseSha256Sums(spacedSums)["W5CDN.Net.Logger.Setup.0.5.0.exe"]).toBe(fakeHash);

      const mockFetch = (async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u.endsWith("/releases/latest")) {
          return new Response(
            JSON.stringify({
              tag_name: "v0.2.0",
              name: "W5CDN NTS v0.2.0",
              html_url: "https://github.com/edenhare/w5cdn-nts-traffic/releases/tag/v0.2.0",
              published_at: "2026-11-28T00:00:00Z",
              body: "Release notes here",
              assets,
            }),
            { status: 200 }
          );
        }
        if (u.endsWith("SHA256SUMS.txt")) {
          return new Response(sumsText, { status: 200 });
        }
        if (u.endsWith(".exe")) {
          return new Response(fakeExe, { status: 200 });
        }
        return new Response("Not found", { status: 404 });
      }) as typeof fetch;

      const check = await checkForUpdate({
        currentVersion: "0.1.0",
        repo: "edenhare/w5cdn-nts-traffic",
        appName: "W5CDN NTS Traffic Manager",
        platformName: "win32",
        fetchFn: mockFetch,
      });
      expect(check.update_available).toBe(true);
      expect(check.latest_version).toBe("0.2.0");
      expect(check.can_self_update).toBe(true);

      // Invalid archive filename rejection
      await expect(
        applyStandaloneUpdate({
          baseDir: tmp,
          currentVersion: "0.1.0",
          assetName: "bad.txt",
          assetUrl: check.asset_url,
          checksumUrl: check.checksum_url,
          fetchFn: mockFetch,
          spawnHelper: false,
        })
      ).rejects.toThrow(UpdateError);

      // Checksum mismatch rejection
      await expect(
        applyStandaloneUpdate({
          baseDir: tmp,
          currentVersion: "0.1.0",
          assetName: check.asset_name,
          assetUrl: check.asset_url,
          checksumUrl: check.checksum_url,
          fetchFn: (async (input: RequestInfo | URL) => {
            if (String(input).endsWith("SHA256SUMS.txt")) {
              return new Response(`${"0".repeat(64)}  W5CDN-NTS-Setup-0.2.0.exe\n`, { status: 200 });
            }
            return new Response(fakeExe, { status: 200 });
          }) as typeof fetch,
          spawnHelper: false,
        })
      ).rejects.toThrow(UpdateError);

      const progressStages: string[] = [];
      const applied = await applyStandaloneUpdate({
        baseDir: tmp,
        currentVersion: "0.1.0",
        appName: "W5CDN NTS Traffic Manager",
        assetName: check.asset_name,
        assetUrl: check.asset_url,
        checksumUrl: check.checksum_url,
        platformName: "win32",
        installDir: "C:\\Users\\Test\\AppData\\Local\\Programs\\W5CDN\\W5CDN NTS Traffic Manager",
        relaunchExePath: "C:\\Users\\Test\\AppData\\Local\\Programs\\W5CDN\\W5CDN NTS Traffic Manager\\W5CDN NTS Traffic Manager.exe",
        fetchFn: (async (input: RequestInfo | URL) => {
          const u = String(input);
          if (u.endsWith(".exe")) {
            return new Response(fakeExe, {
              status: 200,
              headers: { "content-length": String(fakeExe.byteLength) },
            });
          }
          return mockFetch(input);
        }) as typeof fetch,
        spawnHelper: false,
        onProgress: (ev) => progressStages.push(ev.stage),
        createPreUpdateBackupFn: async () => {
          const bak = path.join(tmp, "nts_traffic.pre_update.bak");
          fs.writeFileSync(bak, "bak");
          return bak;
        },
      });
      expect(applied.ok).toBe(true);
      expect(applied.backup_created).toBe(true);
      expect(verifySha256(String(applied.installer_path), fakeHash)).toBe(true);
      expect(progressStages).toContain("checking");
      expect(progressStages).toContain("downloading");
      expect(progressStages).toContain("verifying");
      expect(progressStages).toContain("backing_up");
      expect(progressStages).toContain("installing");
      const batText = fs.readFileSync(String(applied.helper_script), "utf-8");
      expect(batText).toContain("ping -n 3 127.0.0.1 >NUL");
      expect(batText).toContain('"%INSTALLER_PATH%" /S /D=C:\\Users\\Test\\AppData\\Local\\Programs\\W5CDN\\W5CDN NTS Traffic Manager');
      expect(batText).toContain('if exist "%RELAUNCH_EXE%" start "" "%RELAUNCH_EXE%"');
      expect(batText).toContain('del /f /q "%INSTALLER_PATH%"');
      expect(batText).toContain('cd /d "%TEMP%"');
      expect(batText).toContain('del /f /q "%~f0"');
      expect(batText).toContain(`rmdir "${path.resolve(tmp, "_update_staging")}"`);
      expect(batText).not.toContain("timeout /t");

      // cleanupUpdateStaging removes downloaded installers + helper scripts and removes empty _update_staging
      const cleanedCount = cleanupUpdateStaging(tmp);
      expect(cleanedCount).toBe(2);
      expect(fs.existsSync(path.join(tmp, "_update_staging"))).toBe(false);
      expect(fs.existsSync(path.join(tmp, "nts_traffic.pre_update.bak"))).toBe(true);
      expect(cleanupUpdateStaging(tmp)).toBe(0);

      // On Windows, verify end-to-end execution of the generated batch helper deletes installer, bat, and staging dir
      if (process.platform === "win32") {
        const liveBase = fs.mkdtempSync(path.join(os.tmpdir(), "sc-bat-live-"));
        try {
          const liveStaging = path.join(liveBase, "_update_staging");
          fs.mkdirSync(liveStaging, { recursive: true });
          const markerFile = path.join(liveBase, "installed.txt");
          const fakeInstaller = path.join(liveStaging, "fake_setup.cmd");
          fs.writeFileSync(fakeInstaller, `@echo off\r\necho ok > "${markerFile}"\r\nexit 0\r\n`, "utf-8");
          const liveBat = writeStandaloneHelperScript({
            stagingRoot: liveStaging,
            installerPath: fakeInstaller,
            pid: process.pid,
            platformName: "win32",
          });
          expect(fs.existsSync(liveBat)).toBe(true);
          execFileSync("cmd.exe", ["/d", "/c", "_apply_update.bat"], {
            cwd: liveStaging,
            windowsHide: true,
            timeout: 20000,
          });
          expect(fs.existsSync(markerFile)).toBe(true);
          expect(fs.existsSync(fakeInstaller)).toBe(false);
          expect(fs.existsSync(liveBat)).toBe(false);
          expect(fs.existsSync(liveStaging)).toBe(false);
        } finally {
          fs.rmSync(liveBase, { recursive: true, force: true });
        }
      }

      // Test applyGitUpdate against a local bare origin repository
      const bareRepo = path.join(tmp, "origin.git");
      const cloneDir = path.join(tmp, "clone");
      fs.mkdirSync(bareRepo, { recursive: true });
      execFileSync("git", ["init", "--bare", "-b", "main", bareRepo]);
      execFileSync("git", ["clone", bareRepo, cloneDir]);
      execFileSync("git", ["config", "user.name", "Test"], { cwd: cloneDir });
      execFileSync("git", ["config", "user.email", "test@example.com"], { cwd: cloneDir });
      fs.writeFileSync(path.join(cloneDir, "README.md"), "# test\n");
      execFileSync("git", ["add", "README.md"], { cwd: cloneDir });
      execFileSync("git", ["commit", "-m", "feat: init"], { cwd: cloneDir });
      execFileSync("git", ["branch", "-M", "main"], { cwd: cloneDir });
      execFileSync("git", ["push", "-u", "origin", "main"], { cwd: cloneDir });

      const gitUpd = await applyGitUpdate({
        currentVersion: "0.1.0",
        appName: "W5CDN NTS Traffic Manager",
        projectDir: cloneDir,
      });
      expect(gitUpd.ok).toBe(true);
      expect(gitUpd.mode).toBe("git");

      // Dirty working tree rejection
      fs.writeFileSync(path.join(cloneDir, "dirty.txt"), "dirty");
      await expect(
        applyGitUpdate({
          currentVersion: "0.1.0",
          projectDir: cloneDir,
        })
      ).rejects.toThrow(UpdateError);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }, 30000);
});
