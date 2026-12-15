/**
 * @file src/updater.ts — Offline-safe GitHub Releases update checker, SHA-256 checksum verifier, and standalone/Git self-updater.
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
 * Shared Dual-Mode Application Self-Update Engine for the W5CDN Amateur Radio Suite.
 *
 * Supports:
 * 1. Standalone packaged Electron builds (Windows NSIS .exe, Linux .AppImage, macOS .dmg, or .zip bundles)
 *    with strict GitHub host allowlisting, SHA256SUMS.txt cryptographic verification,
 *    automatic pre-update configuration backup (`<app>.pre_update.bak`), and detached
 *    installer launch & swap on exit.
 * 2. Git source checkouts (`git fetch origin --tags && git pull --ff-only origin main`).
 */

import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { sanitizeHttpUrl } from "./sanitize";

const REPO_SLUG_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const SEMVER_RE = /^v?(\d+)\.(\d+)\.(\d+)/i;
const SHA256_HEX_RE = /^[0-9a-f]{64}$/i;

export const ALLOWED_DOWNLOAD_HOSTS = new Set([
  "github.com",
  "objects.githubusercontent.com",
  "release-assets.githubusercontent.com",
  "codeload.github.com",
]);

export const MAX_UPDATE_ARCHIVE_BYTES = 250 * 1024 * 1024;

/**
 * Data contract and TypeScript shape for install mode.
 */
export type InstallMode = "standalone" | "git" | "source";

export const UPDATE_ERROR_MESSAGES: Record<string, string> = {
  untrusted_url: "Update download URL is not on an allowed GitHub host.",
  git_missing: "Git is not installed or not on PATH; cannot apply source update automatically.",
  git_branch_unknown: "Could not determine the active Git branch.",
  git_non_main: "Self-update only updates the 'main' or 'master' branch. Switch to main first.",
  git_status_failed: "Could not check Git working tree status.",
  git_dirty: "Local uncommitted changes detected. Commit or stash your changes before updating.",
  git_fetch_failed: "Could not fetch updates from origin. Check network connectivity.",
  git_pull_failed: "Could not fast-forward local branch from origin.",
  archive_invalid_name: "Invalid standalone update package filename.",
  checksum_missing: "Matching SHA-256 checksum was not found in SHA256SUMS.txt.",
  download_too_large: "Update package exceeds maximum allowed download size (250 MB).",
  download_failed: "Failed to download update package from GitHub Releases.",
  checksum_mismatch: "Update package failed SHA-256 integrity verification and was discarded.",
};

/**
 * Encapsulates update error state, persistence, and domain operations.
 */
export class UpdateError extends Error {
  readonly code: string;

  constructor(code: string) {
    super(UPDATE_ERROR_MESSAGES[code] ?? "Application update failed.");
    this.name = "UpdateError";
    this.code = code;
  }
}

/**
 * Handles safe update error message.
 * @param err — err input parameter.
 */
export function safeUpdateErrorMessage(err: unknown): string {
  if (err instanceof UpdateError) {
    return UPDATE_ERROR_MESSAGES[err.code] ?? "Application update failed.";
  }
  return err instanceof Error ? err.message : "Application update failed.";
}

export function detectInstallMode(
  projectDir: string = process.cwd(),
  envVarName = "W5CDN_INSTALL_MODE"
): InstallMode {
  const override = (
    process.env[envVarName] ||
    process.env.NTS_TRAFFIC_INSTALL_MODE ||
    process.env.NET_LOGGER_INSTALL_MODE ||
    process.env.RADIOPLANNER_INSTALL_MODE ||
    ""
  )
    .trim()
    .toLowerCase();
  if (override === "standalone" || override === "git" || override === "source") {
    return override;
  }
  const execBase = path.basename(process.execPath || "").toLowerCase();
  const isElectronDevBinary =
    execBase === "electron" ||
    execBase === "electron.exe" ||
    execBase === "node" ||
    execBase === "node.exe";
  if (
    Boolean(process.env.APPIMAGE) ||
    (!isElectronDevBinary && !(process as NodeJS.Process & { defaultApp?: boolean }).defaultApp)
  ) {
    return "standalone";
  }
  if (fs.existsSync(path.join(projectDir, ".git"))) {
    return "git";
  }
  return "source";
}

/**
 * Parses semver.
 * @param raw — raw input parameter.
 */
export function parseSemver(raw: string): [number, number, number] {
  const m = SEMVER_RE.exec(String(raw || "").trim());
  if (!m) return [0, 0, 0];
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

/**
 * Handles is newer version.
 * @param latest — latest input parameter.
 * @param current — current input parameter.
 */
export function isNewerVersion(latest: string, current: string): boolean {
  const [lMaj, lMin, lPat] = parseSemver(latest);
  const [cMaj, cMin, cPat] = parseSemver(current);
  if (lMaj === 0 && lMin === 0 && lPat === 0) return false;
  if (lMaj !== cMaj) return lMaj > cMaj;
  if (lMin !== cMin) return lMin > cMin;
  return lPat > cPat;
}

/**
 * Validates download URL.
 * @param rawUrl — raw URL input parameter.
 */
export function validateDownloadUrl(rawUrl: string): string {
  const cleaned = String(rawUrl || "").trim();
  let parsed: URL;
  try {
    parsed = new URL(cleaned);
  } catch {
    throw new UpdateError("untrusted_url");
  }
  const host = (parsed.hostname || "").toLowerCase();
  if (parsed.protocol !== "https:" || !ALLOWED_DOWNLOAD_HOSTS.has(host)) {
    throw new UpdateError("untrusted_url");
  }
  return cleaned;
}

/**
 * Data contract and TypeScript shape for release asset item.
 */
export interface ReleaseAssetItem {
  name?: string;
  browser_download_url?: string;
  size?: number;
}

export function selectReleaseAsset(
  assets: ReleaseAssetItem[],
  platformName: string = process.platform
): { asset: ReleaseAssetItem | null; checksum: ReleaseAssetItem | null } {
  const plat = (platformName || process.platform).toLowerCase();
  let checksum: ReleaseAssetItem | null = null;
  let installerMatch: ReleaseAssetItem | null = null;
  let zipFallback: ReleaseAssetItem | null = null;

  for (const item of assets) {
    if (!item || typeof item !== "object") continue;
    const name = String(item.name || "").trim();
    const low = name.toLowerCase();
    if (low === "sha256sums.txt") {
      checksum = item;
      continue;
    }
    if (plat === "win32") {
      if (low.endsWith(".exe")) {
        installerMatch = item;
      } else if (low.endsWith(".zip") && (low.includes("win") || low.includes("windows"))) {
        zipFallback = item;
      }
    } else if (plat === "linux") {
      if (low.endsWith(".appimage")) {
        installerMatch = item;
      } else if (low.endsWith(".zip") && low.includes("linux")) {
        zipFallback = item;
      }
    } else if (plat === "darwin") {
      if (low.endsWith(".dmg")) {
        installerMatch = item;
      } else if (low.endsWith(".zip") && (low.includes("mac") || low.includes("darwin"))) {
        zipFallback = item;
      }
    }
  }

  return {
    asset: installerMatch ?? zipFallback,
    checksum,
  };
}

/**
 * Parses SHA256 sums.
 * @param text — text input parameter.
 */
export function parseSha256Sums(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const rawLine of String(text || "").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const m = /^([0-9a-fA-F]{64})\s+\*?(.+)$/.exec(line);
    if (!m) continue;
    const digest = m[1].toLowerCase();
    const filePart = m[2].trim().replace(/\\/g, "/");
    const baseName = path.posix.basename(filePart);
    if (SHA256_HEX_RE.test(digest) && baseName) {
      out[baseName] = digest;
      // GitHub Releases automatically replaces spaces with dots in uploaded asset names.
      const dotNormalized = baseName.replace(/ /g, ".");
      if (dotNormalized !== baseName && !out[dotNormalized]) {
        out[dotNormalized] = digest;
      }
    }
  }
  return out;
}

/**
 * Verifys SHA256.
 * @param filePath — file path input parameter.
 * @param expectedHex — expected hex input parameter.
 */
export function verifySha256(filePath: string, expectedHex: string): boolean {
  const expected = String(expectedHex || "").trim().toLowerCase();
  if (!SHA256_HEX_RE.test(expected) || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    return false;
  }
  const hasher = crypto.createHash("sha256");
  const buf = fs.readFileSync(filePath);
  hasher.update(buf);
  return hasher.digest("hex").toLowerCase() === expected;
}

/**
 * Data contract and TypeScript shape for update check result.
 */
export interface UpdateCheckResult {
  online: boolean;
  repo: string;
  install_mode: InstallMode;
  current_version: string;
  latest_version: string;
  update_available: boolean;
  can_self_update: boolean;
  release_name: string;
  release_url: string;
  published_at: string;
  release_notes: string;
  asset_name: string;
  asset_url: string;
  checksum_url: string;
  message: string;
}

export async function checkForUpdate(opts: {
  currentVersion: string;
  repo: string;
  appName?: string;
  projectDir?: string;
  offlineOnly?: boolean;
  platformName?: string;
  fetchFn?: typeof fetch;
}): Promise<UpdateCheckResult> {
  const targetRepo = REPO_SLUG_RE.test(opts.repo) ? opts.repo : "edenhare/w5cdn-nts-traffic";
  const appName = opts.appName || "W5CDN Application";
  const installMode = detectInstallMode(opts.projectDir);
  const releasesUrl = `https://github.com/${targetRepo}/releases`;
  const apiUrl = `https://api.github.com/repos/${targetRepo}/releases/latest`;

  const baseResp: UpdateCheckResult = {
    online: false,
    repo: targetRepo,
    install_mode: installMode,
    current_version: opts.currentVersion,
    latest_version: opts.currentVersion,
    update_available: false,
    can_self_update: false,
    release_name: "",
    release_url: releasesUrl,
    published_at: "",
    release_notes: "",
    asset_name: "",
    asset_url: "",
    checksum_url: "",
    message: "",
  };

  if (opts.offlineOnly) {
    baseResp.message = "Offline mode — update check skipped.";
    return baseResp;
  }

  const doFetch = opts.fetchFn ?? fetch;
  let data: Record<string, unknown>;
  try {
    const res = await doFetch(apiUrl, {
      headers: {
        Accept: "application/vnd.github+json",
        "User-Agent": `${appName.replace(/\s+/g, "-")}/${opts.currentVersion}`,
      },
      signal: AbortSignal.timeout(6000),
    });
    if (res.status === 404) {
      baseResp.online = true;
      baseResp.message = "Connected to GitHub, but no formal release tags (v*) have been published yet.";
      return baseResp;
    }
    if (!res.ok) {
      baseResp.message = `Release check returned HTTP ${res.status}.`;
      return baseResp;
    }
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    baseResp.message = "Could not reach GitHub Releases (offline or rate-limited).";
    return baseResp;
  }

  const tag = String(data.tag_name ?? "").trim();
  const latestClean = tag.replace(/^[vV]/, "") || opts.currentVersion;
  const rawHtmlUrl = sanitizeHttpUrl(data.html_url);
  const releaseUrl = rawHtmlUrl && rawHtmlUrl.startsWith("https://github.com/") ? rawHtmlUrl : releasesUrl;

  const assets = Array.isArray(data.assets) ? (data.assets as ReleaseAssetItem[]) : [];
  const { asset, checksum } = selectReleaseAsset(assets, opts.platformName);
  const assetName = String(asset?.name ?? "").trim();
  const assetUrl = String(asset?.browser_download_url ?? "").trim();
  const checksumUrl = String(checksum?.browser_download_url ?? "").trim();

  const updateAvail = isNewerVersion(tag, opts.currentVersion);
  const hasVerifiedAsset = Boolean(assetUrl && checksumUrl);
  const canSelfUpdate = hasVerifiedAsset || installMode === "git";

  const msg = updateAvail
    ? `Version v${latestClean} is available (currently running v${opts.currentVersion}).`
    : `${appName} v${opts.currentVersion} is up to date.`;

  return {
    online: true,
    repo: targetRepo,
    install_mode: installMode,
    current_version: opts.currentVersion,
    latest_version: latestClean,
    update_available: updateAvail,
    can_self_update: canSelfUpdate,
    release_name: String(data.name || tag || latestClean).slice(0, 120),
    release_url: releaseUrl,
    published_at: String(data.published_at || "").slice(0, 40),
    release_notes: String(data.body || "").trim().slice(0, 4000),
    asset_name: assetName,
    asset_url: assetUrl,
    checksum_url: checksumUrl,
    message: msg,
  };
}

export type UpdateProgressStage =
  | "idle"
  | "checking"
  | "downloading"
  | "verifying"
  | "backing_up"
  | "installing"
  | "error";

export interface UpdateProgressEvent {
  stage: UpdateProgressStage;
  percent: number | null;
  downloaded_bytes: number;
  total_bytes: number;
  message: string;
}

const UNSAFE_BAT_CHARS_RE = /[&|<>^%!"\r\n]/;

function sanitizeBatchPath(raw?: string): string {
  const cleaned = String(raw || "").trim();
  if (!cleaned || UNSAFE_BAT_CHARS_RE.test(cleaned)) return "";
  return cleaned;
}

function formatMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const STAGING_CLEANUP_EXTENSIONS = [".exe", ".appimage", ".zip", ".dmg"];
const STAGING_HELPER_FILES = new Set(["_apply_update.bat", "_apply_update.sh"]);

function trimTrailingSlashes(raw: string): string {
  let out = raw;
  while (out.endsWith("\\") || out.endsWith("/")) {
    out = out.slice(0, -1);
  }
  return out;
}

/**
 * Removes leftover downloaded installer packages and helper scripts from `<baseDir>/_update_staging`
 * and deletes the staging directory when empty. Safe to call on app startup and before staging a new update.
 */
export function cleanupUpdateStaging(baseDir: string): number {
  if (!baseDir) return 0;
  const stagingAbs = path.resolve(path.join(baseDir, "_update_staging"));
  if (!fs.existsSync(stagingAbs)) return 0;

  let removed = 0;
  try {
    const entries = fs.readdirSync(stagingAbs);
    for (const entry of entries) {
      const target = path.resolve(stagingAbs, entry);
      if (!target.startsWith(stagingAbs + path.sep)) continue;
      const low = entry.toLowerCase();
      const isCleanupTarget =
        STAGING_HELPER_FILES.has(low) ||
        STAGING_CLEANUP_EXTENSIONS.some((ext) => low.endsWith(ext));
      if (!isCleanupTarget) continue;
      try {
        if (fs.statSync(target).isFile()) {
          fs.unlinkSync(target);
          removed += 1;
        }
      } catch {
        // Non-fatal if an installer handle is still briefly held
      }
    }
    try {
      if (fs.readdirSync(stagingAbs).length === 0) {
        fs.rmdirSync(stagingAbs);
      }
    } catch {
      // Non-fatal if directory is non-empty or temporarily busy
    }
  } catch {
    // Non-fatal cleanup error
  }
  return removed;
}

export function writeStandaloneHelperScript(opts: {
  stagingRoot: string;
  installerPath: string;
  pid: number;
  platformName?: string;
  installDir?: string;
  relaunchExePath?: string;
}): string {
  const plat = (opts.platformName || process.platform).toLowerCase();
  if (plat === "win32") {
    const scriptPath = path.join(opts.stagingRoot, "_apply_update.bat");
    const safeRelaunch = sanitizeBatchPath(opts.relaunchExePath);
    const rawInstallDir = opts.installDir || (safeRelaunch ? path.dirname(safeRelaunch) : "");
    const safeInstallDir = trimTrailingSlashes(sanitizeBatchPath(rawInstallDir));
    const safeStagingDir = trimTrailingSlashes(sanitizeBatchPath(opts.stagingRoot));
    const lines = [
      "@echo off",
      "setlocal",
      `set "INSTALLER_PATH=${opts.installerPath}"`,
      "ping -n 3 127.0.0.1 >NUL",
    ];
    if (safeInstallDir && opts.installerPath.toLowerCase().endsWith(".exe")) {
      // NSIS silent install into exact existing directory (/D= must be last and unquoted per NSIS spec),
      // followed by automatic relaunch of the updated app executable.
      lines.push(`"%INSTALLER_PATH%" /S /D=${safeInstallDir}`);
      if (safeRelaunch) {
        lines.push(
          `set "RELAUNCH_EXE=${safeRelaunch}"`,
          "ping -n 2 127.0.0.1 >NUL",
          'if exist "%RELAUNCH_EXE%" start "" "%RELAUNCH_EXE%"'
        );
      }
    } else {
      lines.push('start "" /wait "%INSTALLER_PATH%"');
    }
    // Clean up downloaded installer (with brief retry in case AV or OS holds a handle),
    // then leave the staging directory so this helper script and empty staging folder delete cleanly.
    lines.push(
      "ping -n 2 127.0.0.1 >NUL",
      'del /f /q "%INSTALLER_PATH%" >NUL 2>&1',
      'if exist "%INSTALLER_PATH%" (',
      "  ping -n 4 127.0.0.1 >NUL",
      '  del /f /q "%INSTALLER_PATH%" >NUL 2>&1',
      ")",
      "endlocal",
      'cd /d "%TEMP%" >NUL 2>&1',
      safeStagingDir
        ? `(goto) 2>nul & del /f /q "%~f0" >NUL 2>&1 & rmdir "${safeStagingDir}" >NUL 2>&1`
        : '(goto) 2>nul & del /f /q "%~f0" >NUL 2>&1',
      ""
    );
    fs.writeFileSync(scriptPath, lines.join("\r\n"), "utf-8");
    return scriptPath;
  }

  const scriptPath = path.join(opts.stagingRoot, "_apply_update.sh");
  const currentAppImage = (process.env.APPIMAGE || "").trim();
  const scriptLines = [
    "#!/usr/bin/env bash",
    "set -euo pipefail",
    `TARGET_PID=${opts.pid}`,
    `NEW_PKG="${opts.installerPath}"`,
    `STAGING_DIR="${opts.stagingRoot}"`,
    'while kill -0 "$TARGET_PID" 2>/dev/null; do sleep 0.5; done',
    'chmod +x "$NEW_PKG" 2>/dev/null || true',
  ];
  if (currentAppImage) {
    scriptLines.push(
      `cp -f "$NEW_PKG" "${currentAppImage}"`,
      `chmod +x "${currentAppImage}"`,
      'rm -f "$NEW_PKG"',
      `nohup "${currentAppImage}" >/dev/null 2>&1 &`,
      'rm -f "$0"',
      'rmdir "$STAGING_DIR" 2>/dev/null || true'
    );
  } else {
    scriptLines.push('nohup "$NEW_PKG" >/dev/null 2>&1 &');
  }
  scriptLines.push("");
  fs.writeFileSync(scriptPath, scriptLines.join("\n"), { encoding: "utf-8", mode: 0o700 });
  return scriptPath;
}

export async function applyStandaloneUpdate(opts: {
  baseDir: string;
  currentVersion: string;
  appName?: string;
  assetName: string;
  assetUrl: string;
  checksumUrl: string;
  platformName?: string;
  installDir?: string;
  relaunchExePath?: string;
  fetchFn?: typeof fetch;
  createPreUpdateBackupFn?: () => Promise<string | null>;
  spawnHelper?: boolean;
  onProgress?: (event: UpdateProgressEvent) => void;
  onRestartRequested?: () => void;
}): Promise<Record<string, unknown>> {
  const appName = opts.appName || "W5CDN Application";
  const emitProgress = (
    stage: UpdateProgressStage,
    message: string,
    downloadedBytes = 0,
    totalBytes = 0,
    percent: number | null = null
  ): void => {
    try {
      opts.onProgress?.({
        stage,
        percent,
        downloaded_bytes: downloadedBytes,
        total_bytes: totalBytes,
        message,
      });
    } catch {
      // non-fatal progress callback error
    }
  };

  try {
    const safeAssetUrl = validateDownloadUrl(opts.assetUrl);
    const safeChecksumUrl = validateDownloadUrl(opts.checksumUrl);
    const cleanAssetName = path.basename(String(opts.assetName || "").trim());
    const lowName = cleanAssetName.toLowerCase();

    if (
      !cleanAssetName ||
      !(lowName.endsWith(".exe") || lowName.endsWith(".appimage") || lowName.endsWith(".zip") || lowName.endsWith(".dmg")) ||
      cleanAssetName.includes("/") ||
      cleanAssetName.includes("\\") ||
      cleanAssetName.includes("..")
    ) {
      throw new UpdateError("archive_invalid_name");
    }

    cleanupUpdateStaging(opts.baseDir);
    const stagingRoot = path.join(opts.baseDir, "_update_staging");
    fs.mkdirSync(stagingRoot, { recursive: true });
    const stagingAbs = path.resolve(stagingRoot);
    const archivePath = path.resolve(stagingAbs, cleanAssetName);
    if (!archivePath.startsWith(stagingAbs + path.sep)) {
      throw new UpdateError("archive_invalid_name");
    }

    const doFetch = opts.fetchFn ?? fetch;
    const userAgent = `${appName.replace(/\s+/g, "-")}/${opts.currentVersion}`;

    // 1. Download and parse SHA256SUMS.txt
    emitProgress("checking", "Fetching SHA-256 verification checksums...", 0, 0, 0);
    let checksumText: string;
    try {
      const sumResp = await doFetch(safeChecksumUrl, {
        headers: { "User-Agent": userAgent },
        signal: AbortSignal.timeout(20000),
      });
      if (!sumResp.ok) throw new Error(`HTTP ${sumResp.status}`);
      checksumText = await sumResp.text();
    } catch {
      throw new UpdateError("download_failed");
    }

    const checksums = parseSha256Sums(checksumText);
    const expectedHash = checksums[cleanAssetName] ?? checksums[cleanAssetName.replace(/ /g, ".")];
    if (!expectedHash) {
      throw new UpdateError("checksum_missing");
    }

    // 2. Download release installer/package with streaming progress & strict size cap
    let totalBytes = 0;
    let downloadedBytes = 0;
    try {
      const pkgResp = await doFetch(safeAssetUrl, {
        headers: { "User-Agent": userAgent },
        signal: AbortSignal.timeout(180000),
      });
      if (!pkgResp.ok) throw new Error(`HTTP ${pkgResp.status}`);
      const contentLengthHeader = Number.parseInt(pkgResp.headers.get("content-length") || "0", 10);
      totalBytes = Number.isFinite(contentLengthHeader) && contentLengthHeader > 0 ? contentLengthHeader : 0;
      emitProgress(
        "downloading",
        totalBytes > 0 ? `Downloading installer (0.0 / ${formatMb(totalBytes)})...` : "Downloading installer...",
        0,
        totalBytes,
        totalBytes > 0 ? 0 : null
      );

      if (pkgResp.body && typeof pkgResp.body.getReader === "function") {
        const reader = pkgResp.body.getReader();
        const chunks: Buffer[] = [];
        let lastEmitAt = 0;
        let lastPct = -1;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!value || value.byteLength === 0) continue;
          downloadedBytes += value.byteLength;
          if (downloadedBytes > MAX_UPDATE_ARCHIVE_BYTES) {
            try {
              await reader.cancel();
            } catch {
              // ignore cancel error
            }
            throw new UpdateError("download_too_large");
          }
          chunks.push(Buffer.from(value));
          const now = Date.now();
          const pct = totalBytes > 0 ? Math.min(99, Math.floor((downloadedBytes / totalBytes) * 100)) : null;
          if (now - lastEmitAt >= 150 || (pct !== null && pct !== lastPct)) {
            lastEmitAt = now;
            if (pct !== null) lastPct = pct;
            const msg =
              totalBytes > 0
                ? `Downloading installer... ${pct}% (${formatMb(downloadedBytes)} / ${formatMb(totalBytes)})`
                : `Downloading installer... ${formatMb(downloadedBytes)}`;
            emitProgress("downloading", msg, downloadedBytes, totalBytes, pct);
          }
        }
        fs.writeFileSync(archivePath, Buffer.concat(chunks));
      } else {
        const arrBuf = await pkgResp.arrayBuffer();
        downloadedBytes = arrBuf.byteLength;
        if (downloadedBytes > MAX_UPDATE_ARCHIVE_BYTES) {
          throw new UpdateError("download_too_large");
        }
        fs.writeFileSync(archivePath, Buffer.from(arrBuf));
      }
      if (totalBytes === 0) totalBytes = downloadedBytes;
      emitProgress(
        "downloading",
        `Download complete (${formatMb(downloadedBytes)}).`,
        downloadedBytes,
        totalBytes,
        100
      );
    } catch (err) {
      if (err instanceof UpdateError) throw err;
      throw new UpdateError("download_failed");
    }

    // 3. Verify SHA-256 integrity before creating backup or launching installer
    emitProgress("verifying", "Verifying SHA-256 cryptographic checksum...", downloadedBytes, totalBytes, 100);
    if (!verifySha256(archivePath, expectedHash)) {
      try {
        fs.unlinkSync(archivePath);
      } catch {
        // ignore
      }
      throw new UpdateError("checksum_mismatch");
    }

    // 4. Create pre-update backup snapshot
    emitProgress("backing_up", "Creating pre-update safety backup...", downloadedBytes, totalBytes, 100);
    let backupPath: string | null = null;
    if (opts.createPreUpdateBackupFn) {
      try {
        backupPath = await opts.createPreUpdateBackupFn();
      } catch {
        backupPath = null;
      }
    }

    // 5. Write & launch detached OS installer helper script
    const plat = (opts.platformName || process.platform).toLowerCase();
    let relaunchExe = opts.relaunchExePath || "";
    if (!relaunchExe && plat === "win32" && process.platform === "win32") {
      const exeBase = path.basename(process.execPath).toLowerCase();
      if (exeBase !== "node.exe" && exeBase !== "electron.exe" && exeBase.endsWith(".exe")) {
        relaunchExe = process.execPath;
      }
    }
    const installDir = opts.installDir || (relaunchExe ? path.dirname(relaunchExe) : undefined);

    const helperScript = writeStandaloneHelperScript({
      stagingRoot: stagingAbs,
      installerPath: archivePath,
      pid: process.pid,
      platformName: opts.platformName,
      installDir,
      relaunchExePath: relaunchExe || undefined,
    });

    emitProgress(
      "installing",
      `Verified (SHA-256 OK). Closing ${appName} to install update and restart...`,
      downloadedBytes,
      totalBytes,
      100
    );

    if (opts.spawnHelper !== false) {
      const childEnv = {
        ...process.env,
        W5CDN_TARGET_PID: String(process.pid),
        W5CDN_INSTALLER_PATH: archivePath,
        W5CDN_HELPER_SCRIPT: helperScript,
        W5CDN_STAGING_DIR: stagingAbs,
      };
      if (plat === "win32") {
        // Windows PowerShell 5.1 silently exits with code 0 without running -Command when spawned
        // with detached: true (DETACHED_PROCESS). Spawning cmd.exe /d /c on the fixed local batch
        // filename inside stagingAbs survives parent exit reliably, installs silently, relaunches,
        // and deletes the installer and helper script once complete.
        const child = spawn("cmd.exe", ["/d", "/c", "_apply_update.bat"], {
          cwd: stagingAbs,
          detached: true,
          stdio: "ignore",
          windowsHide: true,
          env: childEnv,
        });
        child.unref();
      } else {
        const child = spawn(
          "/bin/sh",
          [
            "-c",
            'while kill -0 "$W5CDN_TARGET_PID" 2>/dev/null; do sleep 0.5; done; chmod +x "$W5CDN_INSTALLER_PATH" 2>/dev/null || true; if [ -n "$APPIMAGE" ]; then if cp -f "$W5CDN_INSTALLER_PATH" "$APPIMAGE" && chmod +x "$APPIMAGE"; then rm -f "$W5CDN_INSTALLER_PATH" "$W5CDN_HELPER_SCRIPT"; rmdir "$W5CDN_STAGING_DIR" 2>/dev/null || true; nohup "$APPIMAGE" >/dev/null 2>&1 & fi; else nohup "$W5CDN_INSTALLER_PATH" >/dev/null 2>&1 & fi',
          ],
          {
            detached: true,
            stdio: "ignore",
            env: childEnv,
          }
        );
        child.unref();
      }
      if (opts.onRestartRequested) {
        setTimeout(() => opts.onRestartRequested?.(), 400);
      }
    }

    return {
      ok: true,
      mode: "standalone",
      restart_required: true,
      backup_created: backupPath !== null,
      installer_path: archivePath,
      helper_script: helperScript,
      message: `Update verified (SHA-256 OK). ${appName} is closing to install the update and restart.`,
    };
  } catch (err) {
    emitProgress("error", safeUpdateErrorMessage(err), 0, 0, null);
    throw err;
  }
}

/**
 * Handles run git cmd.
 * @param args — args input parameter.
 * @param cwd — cwd input parameter.
 */
function runGitCmd(args: string[], cwd: string): { status: number; stdout: string; stderr: string } {
  const res = spawnSync("git", args, {
    cwd,
    encoding: "utf-8",
    timeout: 60000,
    windowsHide: true,
  });
  if (res.error) {
    return { status: -1, stdout: "", stderr: res.error.message };
  }
  return {
    status: res.status ?? 1,
    stdout: String(res.stdout || ""),
    stderr: String(res.stderr || ""),
  };
}

export async function applyGitUpdate(opts: {
  currentVersion: string;
  appName?: string;
  projectDir?: string;
  createPreUpdateBackupFn?: () => Promise<string | null>;
}): Promise<Record<string, unknown>> {
  const appName = opts.appName || "W5CDN Application";
  const cwd = opts.projectDir || process.cwd();
  const verCheck = runGitCmd(["--version"], cwd);
  if (verCheck.status !== 0) {
    throw new UpdateError("git_missing");
  }

  const branchProc = runGitCmd(["rev-parse", "--abbrev-ref", "HEAD"], cwd);
  if (branchProc.status !== 0) {
    throw new UpdateError("git_branch_unknown");
  }
  const branch = branchProc.stdout.trim();
  if (branch !== "main" && branch !== "master") {
    throw new UpdateError("git_non_main");
  }

  const statusProc = runGitCmd(["status", "--porcelain"], cwd);
  if (statusProc.status !== 0) {
    throw new UpdateError("git_status_failed");
  }
  if (statusProc.stdout.trim().length > 0) {
    throw new UpdateError("git_dirty");
  }

  let backupPath: string | null = null;
  if (opts.createPreUpdateBackupFn) {
    try {
      backupPath = await opts.createPreUpdateBackupFn();
    } catch {
      backupPath = null;
    }
  }

  const fetchProc = runGitCmd(["fetch", "origin", "--tags"], cwd);
  if (fetchProc.status !== 0) {
    throw new UpdateError("git_fetch_failed");
  }

  const pullProc = runGitCmd(["pull", "--ff-only", "origin", branch], cwd);
  if (pullProc.status !== 0) {
    throw new UpdateError("git_pull_failed");
  }

  return {
    ok: true,
    mode: "git",
    branch,
    restart_required: true,
    backup_created: backupPath !== null,
    message: `Updated Git branch '${branch}' from origin. Restart ${appName} to load the new version.`,
  };
}
