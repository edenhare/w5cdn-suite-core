/**
 * Shared sanitization, callsign normalization, path-traversal protection, CSV cell safety,
 * and frequency-band classification helpers for the W5CDN Amateur Radio Suite.
 */

import fs from "node:fs";
import path from "node:path";

export const CTRL_CHARS_RE = /[\x00-\x1f\x7f]/g;
export const CTRL_CHARS_TEST_RE = /[\x00-\x1f\x7f]/;
const MULTILINE_CTRL_RE = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g;
const HOSTNAME_RE = /^[A-Za-z0-9._:\-\[\]]{1,120}$/;
const URL_SCHEME_RE = /^([a-zA-Z][a-zA-Z0-9+.-]*):/;
const HOST_PORT_RE = /^(?:localhost|[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*|(?:\d{1,3}\.){3}\d{1,3}):\d{1,5}(?:\/.*)?$/i;
const NUMERIC_NEG_RE = /^-\d+(\.\d+)?$/;
const CALLSIGN_RE = /^[A-Z0-9][A-Z0-9/\-]{1,18}$/;

export function utcNowIso(date: Date = new Date()): string {
  return date.toISOString().replace(/\.\d{3}Z$/, "Z");
}

export function cleanSingleLine(raw: unknown, maxLen = 200): string {
  if (raw === null || raw === undefined) return "";
  return String(raw)
    .replace(CTRL_CHARS_RE, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

export function cleanUpper(raw: unknown, maxLen = 200): string {
  return cleanSingleLine(raw, maxLen).toUpperCase();
}

export function sanitizeText(value: unknown, maxLen = 2000): string {
  if (value === null || value === undefined) return "";
  return String(value).replace(MULTILINE_CTRL_RE, "").trim().slice(0, maxLen);
}

export function sanitizeFilename(name: string, fallback = "export"): string {
  const cleaned = String(name || "")
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, "_")
    .replace(/\s+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^[._]+|[._]+$/g, "");
  return cleaned || fallback;
}

export function sanitizeSlug(raw: string, fallback = "item"): string {
  const slug = String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return slug || fallback;
}

export function sanitizeUpperSlug(raw: string, fallback = "ITEM", maxLen = 32): string {
  const cleaned = String(raw || "")
    .toUpperCase()
    .replace(/[^A-Z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, maxLen);
  return cleaned || fallback;
}

export function sanitizeHttpUrl(raw: unknown, defaultScheme = "https", maxLen = 240): string {
  const cleaned = cleanSingleLine(raw, maxLen);
  if (!cleaned || /\s/.test(cleaned)) return "";
  if (HOST_PORT_RE.test(cleaned)) {
    return `${defaultScheme}://${cleaned}`.slice(0, maxLen);
  }
  const m = URL_SCHEME_RE.exec(cleaned);
  if (m) {
    const scheme = m[1].toLowerCase();
    if (scheme !== "http" && scheme !== "https") return "";
    try {
      const parsed = new URL(cleaned);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "";
      return cleaned.slice(0, maxLen);
    } catch {
      return "";
    }
  }
  return `${defaultScheme}://${cleaned}`.slice(0, maxLen);
}

export function sanitizeHost(raw: unknown, fallback = "127.0.0.1"): string {
  const s = String(raw ?? "").trim();
  if (!s || CTRL_CHARS_TEST_RE.test(s) || !HOSTNAME_RE.test(s)) return fallback;
  return s.slice(0, 120);
}

export function sanitizeFolderPath(raw: unknown, maxLen = 400): string {
  const cleaned = cleanSingleLine(raw, maxLen);
  if (!cleaned) return "";
  const parts = cleaned.split(/[\\/]+/);
  if (parts.includes("..")) return "";
  return cleaned;
}

export function safeChildPath(baseDir: string, filename: string): string {
  const raw = String(filename || "").trim();
  if (!raw || raw.includes("\0") || raw === "." || raw === ".." || raw.includes("/") || raw.includes("\\") || raw.includes("..")) {
    throw new Error(`Invalid or unsafe filename: ${filename}`);
  }
  const baseAbs = path.resolve(baseDir);
  const fullPath = path.resolve(baseAbs, raw);
  if (!fullPath.startsWith(baseAbs + path.sep)) {
    throw new Error(`File path escapes target directory: ${filename}`);
  }
  return fullPath;
}

export function writeFileAtomicSync(filePath: string, content: string): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(tmpPath, content, "utf-8");
    fs.renameSync(tmpPath, filePath);
  } catch {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // ignore temp cleanup error
    }
    fs.writeFileSync(filePath, content, "utf-8");
  }
}

export function csvSafeCell(val: unknown): string {
  const s = val === null || val === undefined ? "" : String(val);
  if (!s) return "";
  const first = s[0];
  if (
    first === "=" ||
    first === "+" ||
    first === "@" ||
    first === "\t" ||
    first === "\r" ||
    (first === "-" && !NUMERIC_NEG_RE.test(s))
  ) {
    return `'${s}`;
  }
  return s;
}

export function normalizeCallsign(raw: string): string {
  const cleaned = String(raw || "").replace(/\s+/g, "").toUpperCase();
  if (!cleaned || !CALLSIGN_RE.test(cleaned)) {
    throw new Error("Invalid callsign format");
  }
  return cleaned;
}

export function baseCallsign(callsign: string): string {
  const parts = String(callsign || "").trim().toUpperCase().split("/").filter(Boolean);
  if (parts.length <= 1) return parts[0] || "";
  const candidates = parts.filter((p) => /\d/.test(p) && /[A-Za-z]/.test(p));
  const pool = candidates.length ? candidates : parts;
  return pool.reduce((best, cur) => (cur.length > best.length ? cur : best), pool[0]);
}

export function parseFrequencyMhz(freqStr: string): number | null {
  if (!freqStr) return null;
  const match = /(\d+(?:\.\d+)?)/.exec(freqStr);
  if (!match) return null;
  let val = Number.parseFloat(match[1]);
  if (!Number.isFinite(val) || val <= 0) return null;
  if (val > 1300.0 && !freqStr.toLowerCase().includes("ghz")) {
    val /= 1000.0;
  }
  return val;
}

export function inferBandFromFreq(freqStr: string | number): string {
  const mhz = typeof freqStr === "number" ? freqStr : parseFrequencyMhz(String(freqStr || ""));
  if (mhz === null || !Number.isFinite(mhz)) return "";
  if (mhz >= 161.0 && mhz <= 163.0) return "WX";
  if (mhz >= 108.0 && mhz <= 137.0) return "Airband";
  if (mhz >= 462.0 && mhz <= 468.0) return "GMRS";
  const bands: Array<[number, number, string]> = [
    [1.8, 2.0, "160m"],
    [3.5, 4.0, "80m"],
    [5.0, 5.5, "60m"],
    [7.0, 7.3, "40m"],
    [10.1, 10.15, "30m"],
    [14.0, 14.35, "20m"],
    [18.068, 18.168, "17m"],
    [21.0, 21.45, "15m"],
    [24.89, 24.99, "12m"],
    [28.0, 29.7, "10m"],
    [50.0, 54.0, "6m"],
    [144.0, 148.0, "2m"],
    [219.0, 225.0, "1.25m"],
    [420.0, 450.0, "70cm"],
    [902.0, 928.0, "33cm"],
    [1240.0, 1300.0, "23cm"],
  ];
  for (const [low, high, label] of bands) {
    if (mhz >= low && mhz <= high) return label;
  }
  return "";
}
