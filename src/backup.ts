/**
 * @file src/backup.ts — Portable ZIP backup creation, SQLite database & radiogram snapshot archiving, and atomic pre-restore backups.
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
 * Shared SQLite + Radiograms ZIP Backup & Restore Engine for W5CDN Desktop Apps.
 *
 * Includes zip-slip path traversal rejection, zip-bomb uncompressed byte & file-count guards,
 * and SQLite format 3 header verification.
 */

import fs from "node:fs";
import path from "node:path";
import JSZip from "jszip";
import { safeChildPath, utcNowIso } from "./sanitize";

export const MAX_BACKUP_UPLOAD_BYTES = 50 * 1024 * 1024;
export const MAX_BACKUP_UNCOMPRESSED_BYTES = 100 * 1024 * 1024;
export const MAX_BACKUP_FILES = 5000;
export const SQLITE_HEADER = "SQLite format 3\0";

/**
 * Data contract and TypeScript shape for build sqlite backup ZIP options.
 */
export interface BuildSqliteBackupZipOptions {
  appName: string;
  appVersion?: string;
  dbFileName: string;
  dbBytes: Uint8Array | Buffer;
  radiogramsDir?: string;
}

/**
 * Data contract and TypeScript shape for restore sqlite backup ZIP options.
 */
export interface RestoreSqliteBackupZipOptions {
  expectedDbFileName: string;
  zipBytes: Buffer | Uint8Array;
  radiogramsDir?: string;
  onReplaceDbBytes: (dbBytes: Uint8Array) => Promise<void> | void;
}

/**
 * Data contract and TypeScript shape for restore sqlite backup result.
 */
export interface RestoreSqliteBackupResult {
  ok: boolean;
  restored_radiograms: number;
  message: string;
}

/**
 * Builds sqlite backup ZIP asynchronously.
 * @param opts — opts input parameter.
 */
export async function buildSqliteBackupZip(opts: BuildSqliteBackupZipOptions): Promise<Buffer> {
  const zip = new JSZip();
  zip.file(opts.dbFileName, Buffer.from(opts.dbBytes));
  zip.file(
    "backup_meta.json",
    JSON.stringify(
      {
        app: opts.appName,
        version: opts.appVersion || "0.1.0",
        db_file: opts.dbFileName,
        created_at: utcNowIso(),
      },
      null,
      2
    )
  );

  if (opts.radiogramsDir && fs.existsSync(opts.radiogramsDir)) {
    for (const entry of fs.readdirSync(opts.radiogramsDir, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.toLowerCase().endsWith(".txt")) {
        zip.file(`radiograms/${entry.name}`, fs.readFileSync(path.join(opts.radiogramsDir, entry.name)));
      }
    }
  }

  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

export async function restoreSqliteBackupZip(
  opts: RestoreSqliteBackupZipOptions
): Promise<RestoreSqliteBackupResult> {
  const rawBuf = Buffer.isBuffer(opts.zipBytes) ? opts.zipBytes : Buffer.from(opts.zipBytes || []);
  if (!rawBuf || rawBuf.length === 0) {
    throw new Error("Empty backup file");
  }
  if (rawBuf.length > MAX_BACKUP_UPLOAD_BYTES) {
    throw new Error("Backup archive exceeds maximum allowed size (50 MB)");
  }

  // Also support raw SQLite .db files directly if user selects a legacy .db backup
  if (rawBuf.subarray(0, 16).toString("latin1") === SQLITE_HEADER) {
    await opts.onReplaceDbBytes(new Uint8Array(rawBuf));
    return {
      ok: true,
      restored_radiograms: 0,
      message: "Restored SQLite database backup.",
    };
  }

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(rawBuf);
  } catch {
    throw new Error("Invalid ZIP or SQLite backup archive");
  }

  const entries = Object.values(zip.files).filter((f) => !f.dir);
  if (entries.length > MAX_BACKUP_FILES) {
    throw new Error("Backup archive contains too many files");
  }

  let totalUncompressed = 0;
  let dbBytes: Buffer | null = null;
  const rgFiles: Array<{ name: string; data: Buffer }> = [];

  for (const entry of entries) {
    const normalized = entry.name.replace(/\\/g, "/");
    if (normalized.startsWith("/") || normalized.split("/").includes("..")) {
      throw new Error(`Unsafe path in backup archive: ${entry.name}`);
    }
    const data = await entry.async("nodebuffer");
    totalUncompressed += data.length;
    if (totalUncompressed > MAX_BACKUP_UNCOMPRESSED_BYTES) {
      throw new Error("Backup archive uncompressed size exceeds safety limit");
    }

    if (normalized === opts.expectedDbFileName || normalized.endsWith(".db")) {
      dbBytes = data;
    } else if (normalized.startsWith("radiograms/") && normalized.toLowerCase().endsWith(".txt")) {
      const base = path.posix.basename(normalized);
      if (base && base !== "." && base !== "..") {
        rgFiles.push({ name: base, data });
      }
    }
  }

  if (!dbBytes || dbBytes.subarray(0, 16).toString("latin1") !== SQLITE_HEADER) {
    throw new Error(`Backup archive is missing a valid ${opts.expectedDbFileName} SQLite database`);
  }

  await opts.onReplaceDbBytes(new Uint8Array(dbBytes));

  if (opts.radiogramsDir) {
    fs.mkdirSync(opts.radiogramsDir, { recursive: true });
    for (const rf of rgFiles) {
      const target = safeChildPath(opts.radiogramsDir, rf.name);
      fs.writeFileSync(target, rf.data);
    }
  }

  return {
    ok: true,
    restored_radiograms: rgFiles.length,
    message: `Restored database and ${rgFiles.length} radiogram file(s).`,
  };
}
