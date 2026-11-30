/**
 * @file src/windowState.ts — Persistent Electron BrowserWindow bounds and maximized state storage across desktop restarts.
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
 * Shared Electron Window Bounds & Maximized State Persistence across the W5CDN Suite.
 *
 * Stores `<appDataDir>/window-state.json` so each W5CDN desktop app (Net Logger,
 * NTS Traffic Manager, RadioPlanner) remembers its last window dimensions,
 * screen coordinates, and maximized state across restarts.
 */

import fs from "node:fs";
import path from "node:path";
import { writeFileAtomicSync } from "./sanitize";

/**
 * Data contract and TypeScript shape for suite window state.
 */
export interface SuiteWindowState {
  width: number;
  height: number;
  x?: number;
  y?: number;
  isMaximized?: boolean;
}

export const WINDOW_STATE_FILENAME = "window-state.json";

export function loadSuiteWindowState(
  appDataDir: string,
  defaults?: { width?: number; height?: number; minWidth?: number; minHeight?: number }
): SuiteWindowState {
  const defWidth = defaults?.width ?? 1440;
  const defHeight = defaults?.height ?? 900;
  const minW = defaults?.minWidth ?? 1024;
  const minH = defaults?.minHeight ?? 680;
  const fallback: SuiteWindowState = {
    width: defWidth,
    height: defHeight,
    isMaximized: false,
  };

  if (!appDataDir) return fallback;
  const filePath = path.join(appDataDir, WINDOW_STATE_FILENAME);
  try {
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
      return fallback;
    }
    const raw = JSON.parse(fs.readFileSync(filePath, "utf-8")) as Record<string, unknown>;
    const w = Number(raw?.width);
    const h = Number(raw?.height);
    const width = Number.isFinite(w) && w >= minW && w <= 7680 ? Math.round(w) : defWidth;
    const height = Number.isFinite(h) && h >= minH && h <= 4320 ? Math.round(h) : defHeight;
    const x = Number(raw?.x);
    const y = Number(raw?.y);
    const out: SuiteWindowState = {
      width,
      height,
      isMaximized: Boolean(raw?.isMaximized),
    };
    if (Number.isFinite(x) && x >= -3840 && x <= 7680 && Number.isFinite(y) && y >= -2160 && y <= 4320) {
      out.x = Math.round(x);
      out.y = Math.round(y);
    }
    return out;
  } catch {
    return fallback;
  }
}

/**
 * Saves suite window state.
 * @param appDataDir — app data dir input parameter.
 * @param state — state input parameter.
 */
export function saveSuiteWindowState(appDataDir: string, state: SuiteWindowState): void {
  if (!appDataDir) return;
  try {
    fs.mkdirSync(appDataDir, { recursive: true });
    const filePath = path.join(appDataDir, WINDOW_STATE_FILENAME);
    const clean: SuiteWindowState = {
      width: Math.max(800, Math.round(Number(state.width) || 1440)),
      height: Math.max(600, Math.round(Number(state.height) || 900)),
      isMaximized: Boolean(state.isMaximized),
    };
    if (typeof state.x === "number" && Number.isFinite(state.x) && typeof state.y === "number" && Number.isFinite(state.y)) {
      clean.x = Math.round(state.x);
      clean.y = Math.round(state.y);
    }
    writeFileAtomicSync(filePath, JSON.stringify(clean, null, 2) + "\n");
  } catch {
    // Non-fatal if directory is read-only
  }
}
