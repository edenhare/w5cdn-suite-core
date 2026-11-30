/**
 * @file src/lookup.ts — QRZ.com XML API and Callook.info callsign lookup client with shared cross-suite offline operator cache.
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
 * Shared Callsign Lookup Engine (QRZ.com XML API + Callook.info FCC fallback)
 * with XXE protection and automatic session-key refresh.
 */

import fs from "node:fs";
import path from "node:path";
import { baseCallsign, utcNowIso, writeFileAtomicSync } from "./sanitize";

const QRZ_URL = "https://xmldata.qrz.com/xml/current/";
const CALLOOK_URL = "https://callook.info";
const DEFAULT_USER_AGENT = "W5CDN-SuiteCore/0.1.0";

const XML_ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&apos;": "'",
};

/**
 * Data contract and TypeScript shape for callsign lookup result.
 */
export interface CallsignLookupResult {
  found: boolean;
  source: "qrz" | "callook" | "cache" | "none";
  callsign: string;
  name: string;
  address: string;
  city: string;
  state: string;
  zip: string;
  city_state_zip: string;
  county: string;
  qth: string;
  grid: string;
  lat: number | null;
  lon: number | null;
  country: string;
  license_class: string;
  email: string;
  from_cache?: boolean;
  message?: string;
}

/**
 * Handles assert safe xml.
 * @param xmlText — xml text input parameter.
 */
export function assertSafeXml(xmlText: string): void {
  const head = String(xmlText || "").slice(0, 4096).toUpperCase();
  if (head.includes("<!DOCTYPE") || head.includes("<!ENTITY")) {
    throw new Error("XML DOCTYPE/ENTITY declarations are not permitted");
  }
}

/**
 * Handles extract xml tag.
 * @param xml — xml input parameter.
 * @param tag — tag input parameter.
 */
export function extractXmlTag(xml: string, tag: string): string {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "i");
  const m = re.exec(xml);
  if (!m) return "";
  return m[1]
    .replace(/&(amp|lt|gt|quot|apos|#39);/g, (entity) => XML_ENTITIES[entity] ?? entity)
    .trim();
}

/**
 * Encapsulates callsign lookup client state, persistence, and domain operations.
 */
export class CallsignLookupClient {
  private qrzKey: string | null = null;
  private qrzKeyUser = "";
  private readonly userAgent: string;

  constructor(userAgent = DEFAULT_USER_AGENT) {
    this.userAgent = userAgent;
  }

  /**
   * Resets session.
   */
  resetSession(): void {
    this.qrzKey = null;
    this.qrzKeyUser = "";
  }

  async testQrzLogin(
    user: string,
    pass: string,
    fetchImpl: typeof fetch = fetch
  ): Promise<{ ok: boolean; message: string }> {
    const cleanUser = String(user || "").trim().toUpperCase();
    if (!cleanUser || !pass) {
      return { ok: false, message: "Enter both QRZ Username and Password to test login." };
    }
    try {
      const url = `${QRZ_URL}?username=${encodeURIComponent(cleanUser)};password=${encodeURIComponent(pass)};agent=${encodeURIComponent(this.userAgent)}`;
      const resp = await fetchImpl(url, { headers: { "User-Agent": this.userAgent } });
      if (!resp.ok) {
        return { ok: false, message: `QRZ HTTP ${resp.status}` };
      }
      const xml = await resp.text();
      assertSafeXml(xml);
      const key = extractXmlTag(xml, "Key");
      const err = extractXmlTag(xml, "Error");
      const subExp = extractXmlTag(xml, "SubExp");
      if (key) {
        this.qrzKey = key;
        this.qrzKeyUser = cleanUser;
        return {
          ok: true,
          message: `QRZ XML login succeeded for ${cleanUser}${subExp ? ` (SubExp: ${subExp})` : ""}.`,
        };
      }
      return { ok: false, message: err || "QRZ XML login failed (no session key returned)." };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false, message: `QRZ connection failed: ${msg}` };
    }
  }

  private async ensureQrzKey(
    user: string,
    pass: string,
    fetchImpl: typeof fetch,
    forceRefresh = false
  ): Promise<string | null> {
    const cleanUser = String(user || "").trim().toUpperCase();
    if (!cleanUser || !pass) return null;
    if (!forceRefresh && this.qrzKey && this.qrzKeyUser === cleanUser) return this.qrzKey;
    const res = await this.testQrzLogin(cleanUser, pass, fetchImpl);
    return res.ok ? this.qrzKey : null;
  }

  async lookup(
    rawCallsign: string,
    qrzUser: string,
    qrzPass: string,
    fetchImpl: typeof fetch = fetch
  ): Promise<CallsignLookupResult> {
    const call = baseCallsign(String(rawCallsign || "").trim().toUpperCase());
    if (!call) {
      return {
        found: false,
        source: "none",
        callsign: "",
        name: "",
        address: "",
        city: "",
        state: "",
        zip: "",
        city_state_zip: "",
        county: "",
        qth: "",
        grid: "",
        lat: null,
        lon: null,
        country: "",
        license_class: "",
        email: "",
        message: "Enter a callsign to look up.",
      };
    }

    // 1. Try QRZ XML API when configured (with automatic 1x session retry on expired key)
    let key = await this.ensureQrzKey(qrzUser, qrzPass, fetchImpl, false);
    if (key) {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          const url = `${QRZ_URL}?s=${encodeURIComponent(key)};callsign=${encodeURIComponent(call)}`;
          const resp = await fetchImpl(url, { headers: { "User-Agent": this.userAgent } });
          if (resp.ok) {
            const xml = await resp.text();
            assertSafeXml(xml);
            const sessErr = extractXmlTag(xml, "Error");
            if (sessErr && /session|invalid|timeout/i.test(sessErr) && attempt === 0) {
              key = await this.ensureQrzKey(qrzUser, qrzPass, fetchImpl, true);
              if (!key) break;
              continue;
            }
            const returnedCall = extractXmlTag(xml, "call");
            if (returnedCall) {
              const fname = extractXmlTag(xml, "fname");
              const lname = extractXmlTag(xml, "name");
              const name = [fname, lname].filter(Boolean).join(" ").trim();
              const addr1 = extractXmlTag(xml, "addr1");
              const city = extractXmlTag(xml, "addr2");
              const state = extractXmlTag(xml, "state");
              const zip = extractXmlTag(xml, "zip");
              const county = extractXmlTag(xml, "county");
              const country = extractXmlTag(xml, "country");
              const licClass = extractXmlTag(xml, "class");
              const latStr = extractXmlTag(xml, "lat");
              const lonStr = extractXmlTag(xml, "lon");
              const lat = latStr && Number.isFinite(Number(latStr)) ? Number(latStr) : null;
              const lon = lonStr && Number.isFinite(Number(lonStr)) ? Number(lonStr) : null;
              const csz = [city, [state, zip].filter(Boolean).join(" ")].filter(Boolean).join(", ");
              const qth = [city, state || country].filter(Boolean).join(", ");
              return {
                found: true,
                source: "qrz",
                callsign: returnedCall.toUpperCase(),
                name: name.toUpperCase(),
                address: addr1.toUpperCase(),
                city: city.toUpperCase(),
                state: state.toUpperCase(),
                zip: zip.toUpperCase(),
                city_state_zip: csz.toUpperCase(),
                county: county.toUpperCase(),
                qth: qth.toUpperCase(),
                grid: extractXmlTag(xml, "grid").toUpperCase(),
                lat,
                lon,
                country: country.toUpperCase(),
                license_class: licClass.toUpperCase(),
                email: extractXmlTag(xml, "email"),
              };
            }
          }
          break;
        } catch {
          break;
        }
      }
    }

    // 2. Fallback to Callook.info (free US FCC database)
    try {
      const resp = await fetchImpl(`${CALLOOK_URL}/${encodeURIComponent(call)}/json`, {
        headers: { "User-Agent": this.userAgent },
      });
      if (resp.ok) {
        const data = (await resp.json()) as {
          status?: string;
          name?: string;
          current?: { callsign?: string; operClass?: string };
          address?: { line1?: string; line2?: string };
          location?: { latitude?: string; longitude?: string; gridsquare?: string };
        };
        if (data.status === "VALID") {
          const line2 = (data.address?.line2 || "").trim();
          const zipMatch = /\b(\d{5}(?:-\d{4})?)$/.exec(line2);
          const zip = zipMatch ? zipMatch[1] : "";
          const qth = line2.replace(/\s+\d{5}(?:-\d{4})?$/, "").trim();
          const [city = "", state = ""] = qth.split(",").map((p) => p.trim());
          const lat = data.location?.latitude && Number.isFinite(Number(data.location.latitude)) ? Number(data.location.latitude) : null;
          const lon = data.location?.longitude && Number.isFinite(Number(data.location.longitude)) ? Number(data.location.longitude) : null;
          return {
            found: true,
            source: "callook",
            callsign: (data.current?.callsign || call).toUpperCase(),
            name: (data.name || "").trim().toUpperCase(),
            address: (data.address?.line1 || "").trim().toUpperCase(),
            city: city.toUpperCase(),
            state: state.toUpperCase(),
            zip: zip.toUpperCase(),
            city_state_zip: line2.toUpperCase(),
            county: "",
            qth: qth.toUpperCase(),
            grid: (data.location?.gridsquare || "").trim().toUpperCase(),
            lat,
            lon,
            country: "UNITED STATES",
            license_class: (data.current?.operClass || "").trim().toUpperCase(),
            email: "",
          };
        }
      }
    } catch {
      // Offline or unreachable
    }

    return {
      found: false,
      source: "none",
      callsign: call,
      name: "",
      address: "",
      city: "",
      state: "",
      zip: "",
      city_state_zip: "",
      county: "",
      qth: "",
      grid: "",
      lat: null,
      lon: null,
      country: "",
      license_class: "",
      email: "",
      message: `No record found for ${call}.`,
    };
  }
}

export const SHARED_OPERATORS_CACHE_FILENAME = "operators-cache.json";

/**
 * Data contract and TypeScript shape for shared cached operator entry.
 */
interface SharedCachedOperatorEntry {
  result: CallsignLookupResult;
  cached_at: string;
}

export function readSharedOperatorCache(
  sharedDir: string | null | undefined,
  rawCallsign: string,
  ttlDays = 30
): CallsignLookupResult | null {
  if (!sharedDir) return null;
  const call = baseCallsign(String(rawCallsign || "").trim().toUpperCase());
  if (!call) return null;
  const filePath = path.join(sharedDir, SHARED_OPERATORS_CACHE_FILENAME);
  try {
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) return null;
    const map = JSON.parse(fs.readFileSync(filePath, "utf-8")) as Record<string, SharedCachedOperatorEntry>;
    const entry = map?.[call];
    if (!entry || !entry.result?.found) return null;
    const ageMs = Date.now() - Date.parse(entry.cached_at || "");
    const maxAgeMs = Math.max(1, ttlDays) * 86_400_000;
    if (!Number.isFinite(ageMs) || ageMs > maxAgeMs) return null;
    return {
      ...entry.result,
      source: "cache",
      from_cache: true,
    };
  } catch {
    return null;
  }
}

export function writeSharedOperatorCache(
  sharedDir: string | null | undefined,
  result: CallsignLookupResult,
  opts?: { ttlDays?: number; maxEntries?: number }
): void {
  if (!sharedDir || !result?.found) return;
  const call = baseCallsign(String(result.callsign || "").trim().toUpperCase());
  if (!call) return;
  const filePath = path.join(sharedDir, SHARED_OPERATORS_CACHE_FILENAME);
  const maxAgeMs = Math.max(1, opts?.ttlDays ?? 90) * 86_400_000;
  const maxEntries = Math.max(1, opts?.maxEntries ?? 5000);
  const nowMs = Date.now();
  try {
    fs.mkdirSync(sharedDir, { recursive: true });
    let map: Record<string, SharedCachedOperatorEntry> = {};
    if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
      try {
        const parsed = JSON.parse(fs.readFileSync(filePath, "utf-8"));
        if (parsed && typeof parsed === "object") {
          map = parsed as Record<string, SharedCachedOperatorEntry>;
        }
      } catch {
        map = {};
      }
    }
    delete map[call];
    map[call] = {
      result: { ...result, callsign: call },
      cached_at: utcNowIso(),
    };
    const validEntries = Object.entries(map)
      .filter(([, entry]) => {
        if (!entry || !entry.result?.found) return false;
        const age = nowMs - Date.parse(entry.cached_at || "");
        return Number.isFinite(age) && age <= maxAgeMs;
      })
      .reverse();
    validEntries.sort((a, b) => Date.parse(b[1].cached_at || "") - Date.parse(a[1].cached_at || ""));
    const pruned = Object.fromEntries(validEntries.slice(0, maxEntries));
    writeFileAtomicSync(filePath, JSON.stringify(pruned, null, 2) + "\n");
  } catch {
    // Non-fatal if sharedDir is read-only
  }
}
