/**
 * @file src/suitePaths.ts — Platform-aware AppData directory resolution, shared W5CDN folder layout, and atomic config.txt writer.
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
 * Unified W5CDN Suite Directory Layout & Configuration File Resolver.
 *
 * Shared across W5CDN Net Logger, W5CDN NTS Traffic Manager, and W5CDN RadioPlanner:
 * - Suite Root: %APPDATA%\W5CDN (Windows) or ~/.config/W5CDN (Linux)
 * - Shared Folder: <suiteRoot>/shared/{radiograms, outbox, config.txt}
 * - Per-App Folders: <suiteRoot>/{Net-Logger, NTS, RadioPlanner}
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * Data contract and TypeScript shape for suite app ID.
 */
export type SuiteAppId = "Net-Logger" | "NTS" | "RadioPlanner";

/**
 * Data contract and TypeScript shape for suite paths.
 */
export interface SuitePaths {
  suiteRoot: string;
  sharedDir: string;
  sharedRadiogramsDir: string;
  sharedOutboxDir: string;
  sharedConfigPath: string;
  appDataDir: string;
  dbPath: string;
}

/**
 * Data contract and TypeScript shape for resolve suite paths options.
 */
export interface ResolveSuitePathsOptions {
  appId?: SuiteAppId;
  dbFileName?: string;
  dataDirEnvVar?: string;
  legacySuiteSubdirs?: string[];
  legacyFlatDirs?: string[];
  markerFileName?: string;
}

/**
 * Gets default os app data dir.
 * @param platform — platform input parameter.
 * @param env — env input parameter.
 */
export function getDefaultOsAppDataDir(platform = process.platform, env: Record<string, string | undefined> = process.env): string {
  if (platform === "win32") {
    return env.APPDATA || path.join(os.homedir(), "AppData", "Roaming");
  }
  return env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config");
}

export function resolveSuitePaths(
  osAppDataDir: string = getDefaultOsAppDataDir(),
  env: Record<string, string | undefined> = process.env,
  opts?: ResolveSuitePathsOptions
): SuitePaths {
  const appId: SuiteAppId = opts?.appId ?? "NTS";
  const defaultDbFile =
    opts?.dbFileName ??
    (appId === "Net-Logger" ? "net_logger.db" : appId === "RadioPlanner" ? "preferences.yaml" : "nts_traffic.db");
  const markerFile = opts?.markerFileName ?? defaultDbFile;
  const dataEnvKey =
    opts?.dataDirEnvVar ??
    (appId === "Net-Logger" ? "NET_LOGGER_DATA_DIR" : appId === "RadioPlanner" ? "RADIOPLANNER_HOME" : "NTS_TRAFFIC_DATA_DIR");

  const suiteRoot = env.W5CDN_SUITE_DIR
    ? path.resolve(env.W5CDN_SUITE_DIR)
    : path.join(path.resolve(osAppDataDir), "W5CDN");
  const sharedDir = path.join(suiteRoot, "shared");
  const suiteAppDir = path.join(suiteRoot, appId);

  const legacySuiteSubdirs = opts?.legacySuiteSubdirs ?? (appId === "NTS" ? ["nts-traffic"] : []);
  const legacyFlatDirs =
    opts?.legacyFlatDirs ??
    (appId === "Net-Logger"
      ? ["w5cdn-net-logger"]
      : appId === "RadioPlanner"
        ? ["radioplanner"]
        : ["w5cdn-nts-traffic"]);

  const explicitDataDir = env[dataEnvKey]?.trim();
  let appDataDir = suiteAppDir;

  if (explicitDataDir) {
    appDataDir = path.resolve(explicitDataDir);
  } else if (fs.existsSync(path.join(suiteAppDir, markerFile))) {
    appDataDir = suiteAppDir;
  } else {
    let matchedLegacy: string | null = null;
    for (const sub of legacySuiteSubdirs) {
      const cand = path.join(suiteRoot, sub);
      if (fs.existsSync(path.join(cand, markerFile))) {
        matchedLegacy = cand;
        break;
      }
    }
    if (!matchedLegacy) {
      for (const flat of legacyFlatDirs) {
        const cand = path.join(path.resolve(osAppDataDir), flat);
        if (fs.existsSync(path.join(cand, markerFile))) {
          matchedLegacy = cand;
          break;
        }
      }
    }
    if (matchedLegacy) {
      appDataDir = matchedLegacy;
    }
  }

  const sharedRadiogramsDir = env.RADIOGRAMS_DIR
    ? path.resolve(env.RADIOGRAMS_DIR)
    : explicitDataDir
      ? path.join(appDataDir, "radiograms")
      : path.join(sharedDir, "radiograms");

  const sharedOutboxDir = env.OUTBOX_DIR
    ? path.resolve(env.OUTBOX_DIR)
    : explicitDataDir
      ? path.join(appDataDir, "outbox")
      : path.join(sharedDir, "outbox");

  return {
    suiteRoot,
    sharedDir,
    sharedRadiogramsDir,
    sharedOutboxDir,
    sharedConfigPath: path.join(sharedDir, "config.txt"),
    appDataDir,
    dbPath: path.join(appDataDir, defaultDbFile),
  };
}

/**
 * Parses config text.
 * @param content — content input parameter.
 */
export function parseConfigText(content: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const rawLine of String(content || "").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const eqIdx = line.indexOf("=");
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if (val.length >= 2 && val[0] === val[val.length - 1] && (val[0] === "'" || val[0] === '"')) {
      val = val.slice(1, -1);
    }
    if (key) {
      out[key] = val;
    }
  }
  return out;
}

export function loadConfigFile(
  filePath: string,
  env: Record<string, string | undefined> = process.env
): Record<string, string> {
  if (!filePath || !fs.existsSync(filePath)) return {};
  try {
    const content = fs.readFileSync(filePath, "utf-8");
    const parsed = parseConfigText(content);
    for (const [k, v] of Object.entries(parsed)) {
      if (env[k] === undefined) {
        env[k] = v;
      }
    }
    return parsed;
  } catch {
    return {};
  }
}
