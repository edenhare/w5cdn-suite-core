/**
 * @file src/diagnostics.ts — Rotating local diagnostic logger with secret redaction, Electron security policy helpers, and IPC origin guards.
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
import path from "node:path";
import { utcNowIso } from "./sanitize";

/**
 * Default maximum diagnostic log file size before rotating `app.log` → `app.log.1` (1 MB).
 */
export const DEFAULT_MAX_LOG_BYTES = 1024 * 1024;

/**
 * Standard Content-Security-Policy header enforced across W5CDN desktop applications.
 */
export const SUITE_DESKTOP_CSP = [
  "default-src 'self' app: file:",
  "script-src 'self' app: file:",
  "style-src 'self' app: file: 'unsafe-inline'",
  "img-src 'self' app: file: data: https://*.tile.openstreetmap.org",
  "font-src 'self' app: file: data:",
  "connect-src 'self' app: file:",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join("; ");

const SECRET_KEY_VALUE_RE =
  /\b(password|passwd|pass|qrz_pass|bpq_pass|dig_bpq_pass|api_key|apikey|repeaterbookapikey|radioidapikey|token|secret)\s*([=:"']+)\s*([^\s"',;}\]]+)/gi;

/**
 * Redacts credentials, passwords, and API tokens from diagnostic log messages or serialized payloads.
 * @param text — raw diagnostic message or stack trace.
 * @returns Redacted string safe to write to disk logs.
 */
export function redactDiagnosticSecrets(text: unknown): string {
  const raw = typeof text === "string" ? text : text instanceof Error ? `${text.message}\n${text.stack || ""}` : String(text ?? "");
  return raw.replace(SECRET_KEY_VALUE_RE, (_full, key: string, sep: string) => `${key}${sep}[REDACTED]`);
}

/**
 * Options for writing an entry to the rotating suite diagnostic log.
 */
export interface DiagnosticLogOptions {
  baseDir: string;
  level?: "INFO" | "WARN" | "ERROR";
  event: string;
  detail?: unknown;
  maxBytes?: number;
}

/**
 * Appends a timestamped, secret-redacted diagnostic entry to `<baseDir>/logs/app.log`,
 * automatically rotating `app.log` to `app.log.1` when the file exceeds `maxBytes`.
 * @param opts — diagnostic log parameters.
 * @returns Absolute path to `app.log`, or `null` if the filesystem is read-only.
 */
export function appendSuiteDiagnosticLog(opts: DiagnosticLogOptions): string | null {
  try {
    const logsDir = path.join(opts.baseDir, "logs");
    fs.mkdirSync(logsDir, { recursive: true });
    const logPath = path.join(logsDir, "app.log");
    const maxBytes = opts.maxBytes ?? DEFAULT_MAX_LOG_BYTES;

    if (fs.existsSync(logPath)) {
      try {
        const st = fs.statSync(logPath);
        if (st.size >= maxBytes) {
          const rotated = path.join(logsDir, "app.log.1");
          try {
            fs.rmSync(rotated, { force: true });
          } catch {
            // ignore
          }
          fs.renameSync(logPath, rotated);
        }
      } catch {
        // ignore stat/rotate error
      }
    }

    const level = opts.level ?? "INFO";
    const eventClean = String(opts.event || "EVENT").replace(/[\r\n]+/g, " ").trim();
    let detailStr = "";
    if (opts.detail !== undefined && opts.detail !== null) {
      if (opts.detail instanceof Error) {
        detailStr = redactDiagnosticSecrets(`${opts.detail.name}: ${opts.detail.message}`);
      } else if (typeof opts.detail === "object") {
        try {
          detailStr = redactDiagnosticSecrets(JSON.stringify(opts.detail));
        } catch {
          detailStr = redactDiagnosticSecrets(String(opts.detail));
        }
      } else {
        detailStr = redactDiagnosticSecrets(String(opts.detail));
      }
      detailStr = detailStr.replace(/[\r\n]+/g, " | ").trim();
    }

    const line = `[${utcNowIso()}] [${level}] ${eventClean}${detailStr ? ` — ${detailStr}` : ""}\n`;
    fs.appendFileSync(logPath, line, "utf-8");
    return logPath;
  } catch {
    return null;
  }
}

/**
 * Reads the most recent lines from `<baseDir>/logs/app.log`.
 * @param baseDir — application data directory.
 * @param maxLines — maximum trailing lines to return (default 100).
 * @returns Array of log lines (newest last).
 */
export function readSuiteDiagnosticLogTail(baseDir: string, maxLines = 100): string[] {
  try {
    const logPath = path.join(baseDir, "logs", "app.log");
    if (!fs.existsSync(logPath)) return [];
    const lines = fs
      .readFileSync(logPath, "utf-8")
      .split(/\r?\n/)
      .filter(Boolean);
    return lines.slice(-Math.max(1, maxLines));
  } catch {
    return [];
  }
}

/**
 * Verifies that an Electron IPC sender frame URL belongs to the trusted local application
 * (`app://local/...` or `file://...`).
 * @param senderUrl — `event.senderFrame?.url` or `event.sender?.getURL()`.
 * @returns `true` if the origin is a trusted local app frame.
 */
export function isTrustedDesktopIpcSender(senderUrl: unknown): boolean {
  if (typeof senderUrl !== "string") return false;
  const trimmed = senderUrl.trim().toLowerCase();
  return trimmed.startsWith("app://local/") || trimmed.startsWith("app://local") || trimmed.startsWith("file://");
}
