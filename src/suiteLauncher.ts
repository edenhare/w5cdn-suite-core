/**
 * Smart W5CDN Suite Application Discovery & Cross-App Launcher.
 *
 * Discovers which sibling W5CDN desktop apps (Net Logger, NTS Traffic Manager,
 * RadioPlanner) are actually installed on the current system:
 * - Only returns sibling apps (never the currently running app).
 * - Only returns apps whose executable or valid workspace exists on disk.
 * - Sets `visible: true` iff at least 1 other W5CDN app is installed.
 */

import { spawn, type ChildProcess, type SpawnOptions } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { SuiteAppId } from "./suitePaths";
import { utcNowIso, writeFileAtomicSync } from "./sanitize";

export interface SuiteAppCatalogEntry {
  id: SuiteAppId;
  name: string;
  shortLabel: string;
  packageName: string;
  installFolderNames: string[];
  repoFolderNames: string[];
  executableNames: string[];
}

export const SUITE_APP_CATALOG: readonly SuiteAppCatalogEntry[] = [
  {
    id: "Net-Logger",
    name: "W5CDN Net Logger",
    shortLabel: "Net Logger",
    packageName: "w5cdn-net-logger",
    installFolderNames: ["NetLogger", "Net-Logger", "W5CDN Net Logger"],
    repoFolderNames: ["w5cdn-net-logger"],
    executableNames: [
      "W5CDN Net Logger.exe",
      "w5cdn-net-logger.exe",
      "w5cdn-net-logger",
      "W5CDN Net Logger.AppImage",
    ],
  },
  {
    id: "NTS",
    name: "W5CDN NTS Traffic Manager",
    shortLabel: "NTS Traffic",
    packageName: "w5cdn-nts-traffic",
    installFolderNames: ["NTS", "NTS Traffic Manager", "W5CDN NTS Traffic Manager"],
    repoFolderNames: ["w5cdn-nts-traffic"],
    executableNames: [
      "W5CDN NTS Traffic Manager.exe",
      "w5cdn-nts-traffic.exe",
      "w5cdn-nts-traffic",
      "W5CDN NTS Traffic Manager.AppImage",
    ],
  },
  {
    id: "RadioPlanner",
    name: "W5CDN RadioPlanner",
    shortLabel: "RadioPlanner",
    packageName: "w5cdn-radio-planner",
    installFolderNames: ["RadioPlanner", "W5CDN RadioPlanner"],
    repoFolderNames: ["w5cdn-radio-planner"],
    executableNames: [
      "W5CDN RadioPlanner.exe",
      "w5cdn-radio-planner.exe",
      "w5cdn-radio-planner",
      "W5CDN RadioPlanner.AppImage",
    ],
  },
] as const;

export interface InstalledSuiteApp {
  id: SuiteAppId;
  name: string;
  shortLabel: string;
  mode: "packaged" | "source";
  launchPath: string;
  version?: string;
}

export interface SuiteAppDiscoveryResult {
  currentAppId: SuiteAppId;
  otherApps: InstalledSuiteApp[];
  visible: boolean;
}

export interface SuiteDiscoveryOptions {
  currentAppId: SuiteAppId;
  sharedDir?: string;
  installRoots?: string[];
  workspaceParentDir?: string;
  includeDefaultInstallRoots?: boolean;
  env?: Record<string, string | undefined>;
  platform?: NodeJS.Platform;
}

interface InstalledRegistryRecord {
  id: SuiteAppId;
  mode: "packaged" | "source";
  launchPath: string;
  version?: string;
  updatedAt: string;
}

export const INSTALLED_APPS_REGISTRY_FILENAME = "installed-apps.json";

function isValidSourceRepo(dirPath: string, expectedPackageName: string): { valid: boolean; version?: string } {
  try {
    const pkgPath = path.join(dirPath, "package.json");
    if (!fs.existsSync(pkgPath) || !fs.statSync(pkgPath).isFile()) {
      return { valid: false };
    }
    const raw = JSON.parse(fs.readFileSync(pkgPath, "utf-8")) as { name?: string; version?: string };
    if (raw?.name !== expectedPackageName) {
      return { valid: false };
    }
    const hasDist = fs.existsSync(path.join(dirPath, "dist", "main", "main.js"));
    const hasSrc = fs.existsSync(path.join(dirPath, "src"));
    if (!hasDist && !hasSrc) {
      return { valid: false };
    }
    return { valid: true, version: typeof raw.version === "string" ? raw.version : undefined };
  } catch {
    return { valid: false };
  }
}

function isExistingFile(filePath: string): boolean {
  try {
    return fs.existsSync(filePath) && fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

export function getDefaultSuiteInstallRoots(
  platform: NodeJS.Platform = process.platform,
  env: Record<string, string | undefined> = process.env
): string[] {
  const roots: string[] = [];
  if (platform === "win32") {
    const localAppData = env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
    roots.push(path.join(localAppData, "Programs", "W5CDN"));
    roots.push(path.join(localAppData, "W5CDN"));
    if (env.ProgramFiles) {
      roots.push(path.join(env.ProgramFiles, "W5CDN"));
    }
    if (env["ProgramFiles(x86)"]) {
      roots.push(path.join(env["ProgramFiles(x86)"]!, "W5CDN"));
    }
  } else {
    roots.push("/opt/W5CDN");
    roots.push(path.join(os.homedir(), "Applications", "W5CDN"));
    roots.push(path.join(os.homedir(), ".local", "share", "W5CDN"));
  }
  return roots;
}

export function registerInstalledSuiteApp(opts: {
  sharedDir: string;
  appId: SuiteAppId;
  mode: "packaged" | "source";
  launchPath: string;
  version?: string;
}): void {
  try {
    fs.mkdirSync(opts.sharedDir, { recursive: true });
    const regPath = path.join(opts.sharedDir, INSTALLED_APPS_REGISTRY_FILENAME);
    let existing: Record<string, InstalledRegistryRecord> = {};
    if (fs.existsSync(regPath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(regPath, "utf-8"));
        if (parsed && typeof parsed === "object") {
          existing = parsed as Record<string, InstalledRegistryRecord>;
        }
      } catch {
        existing = {};
      }
    }
    existing[opts.appId] = {
      id: opts.appId,
      mode: opts.mode,
      launchPath: path.resolve(opts.launchPath),
      version: opts.version,
      updatedAt: utcNowIso(),
    };
    writeFileAtomicSync(regPath, JSON.stringify(existing, null, 2) + "\n");
  } catch {
    // Non-fatal if sharedDir is read-only
  }
}

export function discoverInstalledSuiteApps(opts: SuiteDiscoveryOptions): SuiteAppDiscoveryResult {
  const env = opts.env ?? process.env;
  const platform = opts.platform ?? process.platform;
  const includeDefaults = opts.includeDefaultInstallRoots ?? true;

  // Allow explicit comma/semicolon-separated install root override via env var
  const envRootsRaw = env.W5CDN_SUITE_INSTALL_ROOTS;
  const envRoots =
    typeof envRootsRaw === "string"
      ? envRootsRaw
          .split(platform === "win32" ? ";" : ":")
          .map((s) => s.trim())
          .filter(Boolean)
      : [];

  const installRoots: string[] = [
    ...(opts.installRoots ?? []),
    ...envRoots,
    ...(includeDefaults ? getDefaultSuiteInstallRoots(platform, env) : []),
  ];

  // Read shared installed-apps.json registry if sharedDir is provided and not disabled by env override
  let registry: Record<string, InstalledRegistryRecord> = {};
  if (opts.sharedDir) {
    const regPath = path.join(opts.sharedDir, INSTALLED_APPS_REGISTRY_FILENAME);
    if (isExistingFile(regPath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(regPath, "utf-8"));
        if (parsed && typeof parsed === "object") {
          registry = parsed as Record<string, InstalledRegistryRecord>;
        }
      } catch {
        registry = {};
      }
    }
  }

  const otherApps: InstalledSuiteApp[] = [];

  for (const entry of SUITE_APP_CATALOG) {
    if (entry.id === opts.currentAppId) {
      continue;
    }

    let found: InstalledSuiteApp | null = null;

    // 1. Check packaged install roots first
    for (const root of installRoots) {
      if (found) break;
      for (const folder of entry.installFolderNames) {
        if (found) break;
        for (const exe of entry.executableNames) {
          const candidate = path.join(root, folder, exe);
          if (isExistingFile(candidate)) {
            found = {
              id: entry.id,
              name: entry.name,
              shortLabel: entry.shortLabel,
              mode: "packaged",
              launchPath: candidate,
            };
            break;
          }
        }
      }
      if (!found) {
        for (const exe of entry.executableNames) {
          const directCandidate = path.join(root, exe);
          if (isExistingFile(directCandidate)) {
            found = {
              id: entry.id,
              name: entry.name,
              shortLabel: entry.shortLabel,
              mode: "packaged",
              launchPath: directCandidate,
            };
            break;
          }
        }
      }
    }

    // 2. Check shared installed-apps.json registry (verifying target still exists on disk)
    if (!found && registry[entry.id]) {
      const reg = registry[entry.id];
      if (reg.mode === "packaged" && isExistingFile(reg.launchPath)) {
        found = {
          id: entry.id,
          name: entry.name,
          shortLabel: entry.shortLabel,
          mode: "packaged",
          launchPath: reg.launchPath,
          version: reg.version,
        };
      } else if (reg.mode === "source") {
        const check = isValidSourceRepo(reg.launchPath, entry.packageName);
        if (check.valid) {
          found = {
            id: entry.id,
            name: entry.name,
            shortLabel: entry.shortLabel,
            mode: "source",
            launchPath: reg.launchPath,
            version: check.version ?? reg.version,
          };
        }
      }
    }

    // 3. Check sibling source workspaces if workspaceParentDir is provided
    if (!found && opts.workspaceParentDir) {
      for (const repoFolder of entry.repoFolderNames) {
        const repoDir = path.join(opts.workspaceParentDir, repoFolder);
        const check = isValidSourceRepo(repoDir, entry.packageName);
        if (check.valid) {
          found = {
            id: entry.id,
            name: entry.name,
            shortLabel: entry.shortLabel,
            mode: "source",
            launchPath: repoDir,
            version: check.version,
          };
          break;
        }
      }
    }

    if (found) {
      otherApps.push(found);
    }
  }

  return {
    currentAppId: opts.currentAppId,
    otherApps,
    visible: otherApps.length > 0,
  };
}

export type SpawnFunction = (command: string, args: readonly string[], options: SpawnOptions) => ChildProcess;

export interface SuiteLaunchResult {
  ok: boolean;
  app?: InstalledSuiteApp;
  detail: string;
}

export function resolveElectronBinaryForSourceRepo(repoDir: string, platform: NodeJS.Platform = process.platform): string {
  const binName = platform === "win32" ? "electron.exe" : "electron";
  const localElectron = path.join(repoDir, "node_modules", "electron", "dist", binName);
  if (isExistingFile(localElectron)) {
    return localElectron;
  }
  return process.execPath;
}

export function launchInstalledSuiteApp(
  targetAppId: SuiteAppId,
  discoveryOpts: SuiteDiscoveryOptions,
  spawnFn: SpawnFunction = spawn
): SuiteLaunchResult {
  if (targetAppId === discoveryOpts.currentAppId) {
    return {
      ok: false,
      detail: `${targetAppId} is already the active application.`,
    };
  }

  const discovery = discoverInstalledSuiteApps(discoveryOpts);
  const target = discovery.otherApps.find((a) => a.id === targetAppId);
  if (!target) {
    return {
      ok: false,
      detail: `Requested W5CDN application (${targetAppId}) is not installed.`,
    };
  }

  try {
    if (target.mode === "packaged") {
      const child = spawnFn(target.launchPath, [], {
        cwd: path.dirname(target.launchPath),
        detached: true,
        stdio: "ignore",
      });
      child.unref?.();
    } else {
      const electronBin = resolveElectronBinaryForSourceRepo(target.launchPath, discoveryOpts.platform);
      const child = spawnFn(electronBin, [target.launchPath], {
        cwd: target.launchPath,
        detached: true,
        stdio: "ignore",
      });
      child.unref?.();
    }
    return {
      ok: true,
      app: target,
      detail: `Launched ${target.name}`,
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      app: target,
      detail: `Failed to launch ${target.name}: ${msg}`,
    };
  }
}
