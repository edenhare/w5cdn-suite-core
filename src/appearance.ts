/**
 * @file src/appearance.ts — Shared 9-theme visual palette definitions, UI/monospace font stacks, and appearance normalization.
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
 * Shared W5CDN Cockpit Theme & Typography Definitions.
 *
 * Used identically across W5CDN Net Logger, W5CDN NTS Traffic Manager, and W5CDN RadioPlanner.
 */

export type ThemeId =
  | "shack-dark"
  | "night-red"
  | "amber-crt"
  | "forest-eoc"
  | "daylight"
  | "paper-warm"
  | "eoc-light"
  | "sky-breeze"
  | "high-contrast";

/**
 * Data contract and TypeScript shape for UI font ID.
 */
export type UiFontId = "system" | "humanist" | "geometric" | "serif" | "mono";
/**
 * Data contract and TypeScript shape for mono font ID.
 */
export type MonoFontId = "cascadia" | "consolas" | "courier";
/**
 * Data contract and TypeScript shape for dock position.
 */
export type DockPosition = "left" | "right" | "top" | "bottom";

/**
 * Data contract and TypeScript shape for panel layout entry.
 */
export interface PanelLayoutEntry {
  visible: boolean;
  position?: DockPosition;
}

export const VALID_THEMES = new Set<ThemeId>([
  "shack-dark",
  "night-red",
  "amber-crt",
  "forest-eoc",
  "daylight",
  "paper-warm",
  "eoc-light",
  "sky-breeze",
  "high-contrast",
]);

export const VALID_UI_FONTS = new Set<UiFontId>([
  "system",
  "humanist",
  "geometric",
  "serif",
  "mono",
]);

export const VALID_MONO_FONTS = new Set<MonoFontId>(["cascadia", "consolas", "courier"]);
export const VALID_DOCK_POSITIONS = new Set<DockPosition>(["left", "right", "top", "bottom"]);

export const UI_FONT_STACKS: Record<UiFontId, string> = {
  system: '"Segoe UI", system-ui, -apple-system, BlinkMacSystemFont, sans-serif',
  humanist: '"Calibri", "Trebuchet MS", "Segoe UI", sans-serif',
  geometric: '"Verdana", "Tahoma", sans-serif',
  serif: '"Georgia", "Cambria", serif',
  mono: '"Cascadia Mono", "Consolas", monospace',
};

export const MONO_FONT_STACKS: Record<MonoFontId, string> = {
  cascadia: '"Cascadia Mono", "JetBrains Mono", "Consolas", "Courier New", monospace',
  consolas: '"Consolas", "Lucida Console", monospace',
  courier: '"Courier New", monospace',
};

/**
 * Data contract and TypeScript shape for theme meta.
 */
export interface ThemeMeta {
  id: ThemeId;
  title: string;
  description: string;
  group: "light" | "dark";
  swatches: [string, string, string, string];
}

export const SUITE_THEMES: ThemeMeta[] = [
  {
    id: "daylight",
    title: "Daylight",
    description: "Cool slate & steel blue",
    group: "light",
    swatches: ["#e2e8f0", "#d7e5f5", "#dff2fe", "#0284c7"],
  },
  {
    id: "paper-warm",
    title: "Warm Paper",
    description: "Parchment cream & terracotta",
    group: "light",
    swatches: ["#f3ead8", "#edd9b4", "#fde6c0", "#b45309"],
  },
  {
    id: "eoc-light",
    title: "EOC Mint",
    description: "Sage green & forest teal",
    group: "light",
    swatches: ["#dfeee5", "#c4e4d3", "#c6f0dc", "#0f766e"],
  },
  {
    id: "sky-breeze",
    title: "Arctic Blue",
    description: "Sky blue & cobalt cockpit",
    group: "light",
    swatches: ["#dcebfa", "#bfd9f9", "#cde3ff", "#1d4ed8"],
  },
  {
    id: "high-contrast",
    title: "High Contrast",
    description: "Sunlight white, yellow & black",
    group: "light",
    swatches: ["#ffffff", "#fef08a", "#0038b8", "#000000"],
  },
  {
    id: "shack-dark",
    title: "Shack Dark",
    description: "Obsidian & cyan cockpit",
    group: "dark",
    swatches: ["#060a11", "#111c2e", "#38bdf8", "#10b981"],
  },
  {
    id: "night-red",
    title: "Night Ops Red",
    description: "Low-glare night vision",
    group: "dark",
    swatches: ["#0a0405", "#240e13", "#ef4444", "#fb923c"],
  },
  {
    id: "amber-crt",
    title: "Amber Terminal",
    description: "Warm high-contrast CRT",
    group: "dark",
    swatches: ["#0f0c07", "#2a2010", "#f59e0b", "#84cc16"],
  },
  {
    id: "forest-eoc",
    title: "Tactical Green",
    description: "EOC dark emerald",
    group: "dark",
    swatches: ["#08110c", "#182f22", "#22c55e", "#2dd4bf"],
  },
];

export const LEGACY_THEME_TO_COCKPIT: Record<string, ThemeId> = {
  DARK: "shack-dark",
  LIGHT: "daylight",
  HIGH_CONTRAST: "high-contrast",
};

export const LEGACY_UI_FONT_MAP: Record<string, UiFontId> = {
  sans: "system",
  system: "system",
  mono: "mono",
  serif: "serif",
};

/**
 * Resolves cockpit theme.
 * @param raw — raw input parameter.
 * @param fallback — fallback input parameter.
 */
export function resolveCockpitTheme(raw: unknown, fallback: ThemeId = "shack-dark"): ThemeId {
  const str = String(raw || "").trim();
  const upper = str.toUpperCase();
  if (upper in LEGACY_THEME_TO_COCKPIT) {
    return LEGACY_THEME_TO_COCKPIT[upper];
  }
  const val = str.toLowerCase() as ThemeId;
  return VALID_THEMES.has(val) ? val : fallback;
}

/**
 * Resolves UI font.
 * @param raw — raw input parameter.
 * @param fallback — fallback input parameter.
 */
export function resolveUiFont(raw: unknown, fallback: UiFontId = "system"): UiFontId {
  const val = String(raw || "").trim().toLowerCase() as UiFontId;
  if (VALID_UI_FONTS.has(val)) return val;
  if (val in LEGACY_UI_FONT_MAP) return LEGACY_UI_FONT_MAP[val];
  return fallback;
}

/**
 * Resolves mono font.
 * @param raw — raw input parameter.
 * @param fallback — fallback input parameter.
 */
export function resolveMonoFont(raw: unknown, fallback: MonoFontId = "cascadia"): MonoFontId {
  const val = String(raw || "").trim().toLowerCase() as MonoFontId;
  return VALID_MONO_FONTS.has(val) ? val : fallback;
}

/**
 * Handles clamp UI font size.
 * @param raw — raw input parameter.
 * @param fallback — fallback input parameter.
 */
export function clampUiFontSize(raw: unknown, fallback = 14): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(22, Math.max(11, Math.round(num)));
}

/**
 * Handles clamp callsign font size.
 * @param raw — raw input parameter.
 * @param fallback — fallback input parameter.
 */
export function clampCallsignFontSize(raw: unknown, fallback = 15): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(26, Math.max(12, Math.round(num)));
}

export function sanitizeSuitePanelLayout(
  raw: unknown,
  defaults: Record<string, PanelLayoutEntry>
): Record<string, PanelLayoutEntry> {
  let parsed: Record<string, unknown> = {};
  if (typeof raw === "string" && raw.trim()) {
    try {
      const obj = JSON.parse(raw);
      if (obj && typeof obj === "object" && !Array.isArray(obj)) {
        parsed = obj as Record<string, unknown>;
      }
    } catch {
      parsed = {};
    }
  } else if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    parsed = raw as Record<string, unknown>;
  }

  const out: Record<string, PanelLayoutEntry> = {};
  for (const [key, defEntry] of Object.entries(defaults)) {
    const item =
      parsed[key] && typeof parsed[key] === "object" && !Array.isArray(parsed[key])
        ? (parsed[key] as Record<string, unknown>)
        : {};
    const visible = item.visible !== undefined ? Boolean(item.visible) : defEntry.visible;
    if (defEntry.position) {
      const posRaw = String(item.position ?? defEntry.position).trim().toLowerCase() as DockPosition;
      out[key] = {
        visible,
        position: VALID_DOCK_POSITIONS.has(posRaw) ? posRaw : defEntry.position,
      };
    } else {
      out[key] = { visible };
    }
  }
  return out;
}
