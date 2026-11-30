/**
 * @file src/nws.ts — National Weather Service (NWS) CAP alerts, Hazardous Weather Outlook (HWO), and Local Storm Report (LSR) client.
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
 * Shared National Weather Service (NWS) Skywarn & Multi-State Active Weather Alerts Engine.
 *
 * Used across W5CDN Net Logger (Skywarn county alerts, HWO, LSR) and W5CDN RadioPlanner (state route/proximity alerts).
 */

import { utcNowIso } from "./sanitize";

const BASE_URL = "https://api.weather.gov";
const DEFAULT_USER_AGENT = "(W5CDN-SuiteCore/0.2.0, amateur-radio-skywarn)";

const SEVERITY_RANK: Record<string, number> = {
  Extreme: 0,
  Severe: 1,
  Moderate: 2,
  Minor: 3,
  Unknown: 4,
};

/**
 * Data contract and TypeScript shape for NWS zone info.
 */
export interface NwsZoneInfo {
  zone_id: string;
  zone_name: string;
  cwa: string;
}

/**
 * Data contract and TypeScript shape for NWS alert item.
 */
export interface NwsAlertItem {
  id: string;
  event: string;
  severity: string;
  urgency: string;
  certainty: string;
  headline: string;
  area: string;
  area_desc: string;
  areaDesc: string;
  sent: string;
  effective: string;
  onset: string;
  expires: string;
  ends: string;
  sender_name: string;
  description: string;
  instruction: string;
}

/**
 * Data contract and TypeScript shape for NWS states alerts response.
 */
export interface NwsStatesAlertsResponse {
  online: boolean;
  states: string[];
  count: number;
  fetched_at: string;
  alerts: NwsAlertItem[];
  briefing_text: string;
  error?: string;
}

/**
 * Encapsulates NWS weather service state, persistence, and domain operations.
 */
export class NwsWeatherService {
  private zoneCache = new Map<string, NwsZoneInfo>();
  private readonly fetchImpl: typeof fetch;
  private readonly userAgent: string;
  private readonly offlineOnly: boolean;

  constructor(
    fetchImpl: typeof fetch = fetch,
    opts?: { userAgent?: string; offlineOnly?: boolean }
  ) {
    this.fetchImpl = fetchImpl;
    this.userAgent = opts?.userAgent || DEFAULT_USER_AGENT;
    this.offlineOnly = Boolean(opts?.offlineOnly);
  }

  /**
   * Handles headers.
   */
  private headers(): Record<string, string> {
    return {
      "User-Agent": this.userAgent,
      Accept: "application/geo+json, application/ld+json, application/json",
    };
  }

  /**
   * Handles normalize county.
   * @param raw — raw input parameter.
   */
  normalizeCounty(raw: string): string {
    return (raw || "")
      .replace(/\b(county|parish|borough|municipality)\b/gi, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  /**
   * Parses counties.
   * @param raw — raw input parameter.
   */
  parseCounties(raw: string): string[] {
    const out: string[] = [];
    for (const part of (raw || "").split(/[,;/]+/)) {
      const cleaned = this.normalizeCounty(part);
      if (cleaned && !out.some((x) => x.toLowerCase() === cleaned.toLowerCase())) {
        out.push(cleaned);
      }
    }
    return out;
  }

  /**
   * Resolves county zone asynchronously.
   * @param county — county input parameter.
   * @param state — state input parameter.
   */
  async resolveCountyZone(county: string, state: string): Promise<NwsZoneInfo | null> {
    if (this.offlineOnly) return null;
    const cleanCounty = this.normalizeCounty(county);
    const cleanState = state.trim().toUpperCase();
    if (!cleanCounty || !cleanState) return null;
    const key = `${cleanCounty.toLowerCase()}|${cleanState}`;
    if (this.zoneCache.has(key)) return this.zoneCache.get(key)!;

    try {
      const resp = await this.fetchImpl(
        `${BASE_URL}/zones?type=county&area=${encodeURIComponent(cleanState)}`,
        { headers: this.headers() }
      );
      if (!resp.ok) return null;
      const data = (await resp.json()) as { features?: Array<{ properties?: Record<string, unknown> }> };
      for (const feat of data.features || []) {
        const props = feat?.properties;
        if (!props) continue;
        const zName = this.normalizeCounty(String(props.name || ""));
        if (zName.toLowerCase() === cleanCounty.toLowerCase()) {
          const cwaArr = Array.isArray(props.cwa) ? props.cwa : [];
          const info: NwsZoneInfo = {
            zone_id: String(props.id || "").toUpperCase(),
            zone_name: zName,
            cwa: String(cwaArr[0] || "").toUpperCase(),
          };
          this.zoneCache.set(key, info);
          return info;
        }
      }
    } catch {
      return null;
    }
    return null;
  }

  async fetchActiveAlerts(
    countiesInput: string | string[],
    state: string,
    zoneIds: string[] = []
  ): Promise<NwsAlertItem[]> {
    if (this.offlineOnly) return [];
    const cleanState = state.trim().toUpperCase();
    const counties = Array.isArray(countiesInput)
      ? countiesInput.map((c) => this.normalizeCounty(c)).filter(Boolean)
      : this.parseCounties(countiesInput);
    const countyRes = counties.map((c) => new RegExp(`\\b${c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i"));
    const zoneSet = new Set(zoneIds.map((z) => z.trim().toUpperCase()).filter(Boolean));

    try {
      const resp = await this.fetchImpl(
        `${BASE_URL}/alerts/active?area=${encodeURIComponent(cleanState)}`,
        { headers: this.headers() }
      );
      if (!resp.ok) return [];
      const data = (await resp.json()) as { features?: Array<{ id?: string; properties?: Record<string, unknown> }> };
      const matched: NwsAlertItem[] = [];
      const seen = new Set<string>();

      for (const feat of data.features || []) {
        const props = feat?.properties;
        if (!props) continue;
        const geocode = (props.geocode as Record<string, unknown> | undefined) || {};
        const ugc = Array.isArray(geocode.UGC) ? geocode.UGC.map((u) => String(u).toUpperCase()) : [];
        const areaDesc = String(props.areaDesc || "");
        const matchesZone = zoneSet.size > 0 && ugc.some((code) => zoneSet.has(code));
        const matchesName = countyRes.some((rx) => rx.test(areaDesc));
        if (!matchesZone && !matchesName) continue;

        const id = String(props.id || feat.id || "");
        if (id && seen.has(id)) continue;
        if (id) seen.add(id);

        matched.push({
          id,
          event: String(props.event || "Weather Alert"),
          severity: String(props.severity || "Unknown"),
          urgency: String(props.urgency || "Unknown"),
          certainty: String(props.certainty || "Unknown"),
          headline: String(props.headline || ""),
          area: areaDesc,
          area_desc: areaDesc,
          areaDesc,
          sent: String(props.sent || ""),
          effective: String(props.effective || ""),
          onset: String(props.onset || ""),
          expires: String(props.expires || ""),
          ends: String(props.ends || ""),
          sender_name: String(props.senderName || ""),
          description: String(props.description || "").trim(),
          instruction: String(props.instruction || "").trim(),
        });
      }

      matched.sort(
        (a, b) => (SEVERITY_RANK[a.severity] ?? 4) - (SEVERITY_RANK[b.severity] ?? 4) || a.event.localeCompare(b.event)
      );
      return matched;
    } catch {
      return [];
    }
  }

  /**
   * Gets alerts for states asynchronously.
   * @param states — states input parameter.
   */
  async getAlertsForStates(states: string[]): Promise<NwsStatesAlertsResponse> {
    const cleanStates = Array.from(
      new Set(
        states
          .map((s) => String(s || "").trim().toUpperCase())
          .filter((s) => /^[A-Z]{2}$/.test(s))
      )
    );
    const fetchedAt = utcNowIso();

    if (cleanStates.length === 0) {
      return {
        online: true,
        states: [],
        count: 0,
        fetched_at: fetchedAt,
        alerts: [],
        briefing_text: "No states selected for NWS alert query.",
      };
    }

    if (this.offlineOnly) {
      return {
        online: false,
        states: cleanStates,
        count: 0,
        fetched_at: fetchedAt,
        alerts: [],
        briefing_text: `Offline mode — NWS alerts skipped for ${cleanStates.join(", ")}.`,
        error: "Offline mode — NWS alerts unavailable.",
      };
    }

    try {
      const areaParam = cleanStates.join(",");
      const url = `${BASE_URL}/alerts/active?area=${encodeURIComponent(areaParam)}&status=actual`;
      const res = await this.fetchImpl(url, {
        headers: this.headers(),
        signal: AbortSignal.timeout(7000),
      });
      if (!res.ok) {
        return {
          online: false,
          states: cleanStates,
          count: 0,
          fetched_at: fetchedAt,
          alerts: [],
          briefing_text: "",
          error: `NWS API HTTP ${res.status}`,
        };
      }
      const data = (await res.json()) as {
        features?: Array<{
          id?: string;
          properties?: Record<string, unknown>;
        }>;
      };
      const alerts: NwsAlertItem[] = (data.features || []).slice(0, 40).map((f, idx) => {
        const props = f.properties || {};
        const area = String(props.areaDesc || "");
        return {
          id: String(f.id || props.id || `alert-${idx}`),
          event: String(props.event || "Weather Advisory"),
          severity: String(props.severity || "Unknown"),
          urgency: String(props.urgency || "Unknown"),
          certainty: String(props.certainty || "Unknown"),
          headline: String(props.headline || ""),
          area,
          area_desc: area,
          areaDesc: area,
          sent: String(props.sent || ""),
          effective: String(props.effective || ""),
          onset: String(props.onset || ""),
          expires: String(props.expires || ""),
          ends: String(props.ends || ""),
          sender_name: String(props.senderName || ""),
          description: String(props.description || ""),
          instruction: String(props.instruction || ""),
        };
      });

      const briefingLines = [
        `NWS ACTIVE WEATHER BRIEFING (${cleanStates.join(", ")}) — ${fetchedAt}`,
        alerts.length === 0
          ? "ALL CLEAR — No active NWS watches, warnings, or advisories."
          : alerts.map((a) => `[${a.severity.toUpperCase()}] ${a.event}: ${a.headline || a.area}`).join("\n"),
      ];

      return {
        online: true,
        states: cleanStates,
        count: alerts.length,
        fetched_at: fetchedAt,
        alerts,
        briefing_text: briefingLines.join("\n"),
      };
    } catch (err) {
      return {
        online: false,
        states: cleanStates,
        count: 0,
        fetched_at: fetchedAt,
        alerts: [],
        briefing_text: "",
        error: err instanceof Error ? err.message : "NWS fetch failed",
      };
    }
  }

  /**
   * Fetchs products asynchronously.
   * @param type — type input parameter.
   * @param cwa — cwa input parameter.
   * @param limit — limit input parameter.
   */
  private async fetchProducts(type: "HWO" | "LSR", cwa: string, limit: number): Promise<Array<Record<string, string>>> {
    if (!cwa || this.offlineOnly) return [];
    try {
      const listResp = await this.fetchImpl(
        `${BASE_URL}/products/types/${type}/locations/${encodeURIComponent(cwa.toUpperCase())}`,
        { headers: this.headers() }
      );
      if (!listResp.ok) return [];
      const listData = (await listResp.json()) as { "@graph"?: Array<{ id?: string }> };
      const graph = Array.isArray(listData["@graph"]) ? listData["@graph"] : [];
      const results: Array<Record<string, string>> = [];
      for (const item of graph.slice(0, limit)) {
        const prodId = String(item?.id || "").trim();
        if (!prodId) continue;
        const prodResp = await this.fetchImpl(`${BASE_URL}/products/${encodeURIComponent(prodId)}`, {
          headers: this.headers(),
        });
        if (!prodResp.ok) continue;
        const prod = (await prodResp.json()) as Record<string, unknown>;
        const text = String(prod.productText || "").trim();
        if (text) {
          results.push({
            id: prodId,
            issuance_time: String(prod.issuanceTime || ""),
            issuing_office: String(prod.issuingOffice || cwa.toUpperCase()),
            product_name: String(
              prod.productName || (type === "HWO" ? "Hazardous Weather Outlook" : "Local Storm Report")
            ),
            text,
          });
        }
      }
      return results;
    } catch {
      return [];
    }
  }

  /**
   * Gets county report asynchronously.
   * @param county — county input parameter.
   * @param state — state input parameter.
   */
  async getCountyReport(county: string, state: string): Promise<Record<string, unknown>> {
    const cleanState = state.trim().toUpperCase();
    const reqCounties = this.parseCounties(county);
    const fetchedAt = utcNowIso();

    const displayCounties: string[] = [];
    const zoneIds: string[] = [];
    const cwas: string[] = [];

    for (const cName of reqCounties) {
      const zone = await this.resolveCountyZone(cName, cleanState);
      if (zone) {
        if (!displayCounties.includes(zone.zone_name)) displayCounties.push(zone.zone_name);
        if (zone.zone_id && !zoneIds.includes(zone.zone_id)) zoneIds.push(zone.zone_id);
        if (zone.cwa && !cwas.includes(zone.cwa)) cwas.push(zone.cwa);
      } else if (!displayCounties.includes(cName)) {
        displayCounties.push(cName);
      }
    }

    const displayCountyStr = displayCounties.join(", ");
    const primaryZone = zoneIds[0] || "";
    const primaryCwa = cwas[0] || "";

    const alerts = await this.fetchActiveAlerts(displayCounties, cleanState, zoneIds);
    const hwoList = primaryCwa ? await this.fetchProducts("HWO", primaryCwa, 1) : [];
    const hwo = hwoList[0] || null;
    const lsrs: Array<Record<string, string>> = [];
    for (const wfo of cwas.slice(0, 2)) {
      lsrs.push(...(await this.fetchProducts("LSR", wfo, 2)));
    }

    const timeHhmm = `${fetchedAt.slice(11, 16)}Z`;
    const headerLoc =
      displayCounties.length === 1
        ? `${displayCounties[0]} County, ${cleanState}`
        : `${displayCountyStr} Counties, ${cleanState}`;

    const lines = [
      `NWS SKYWARN WEATHER REPORT — ${headerLoc}`,
      "=".repeat(64),
      `Fetched UTC: ${fetchedAt}`,
    ];
    if (zoneIds.length || cwas.length) {
      lines.push(`NWS Zones / WFO: ${zoneIds.join(", ") || "N/A"} / WFO ${cwas.join(", ") || "N/A"}`);
    }
    lines.push(`Active Alerts: ${alerts.length}`, "");

    let netNoteSummary: string;
    let ncsCommentEntry: string;
    if (alerts.length) {
      alerts.forEach((a, i) => {
        lines.push(`[${i + 1}] ${a.event.toUpperCase()} (${a.severity} / ${a.urgency})`);
        if (a.headline) lines.push(`    ${a.headline}`);
        if (a.expires) lines.push(`    Expires: ${a.expires}`);
        if (a.area_desc) lines.push(`    Areas:   ${a.area_desc}`);
        if (a.description) lines.push("", a.description);
        if (a.instruction) lines.push("", `ACTION: ${a.instruction}`);
        lines.push("-".repeat(64));
      });
      const eventNames = [...new Set(alerts.map((a) => a.event))].join(", ");
      netNoteSummary = `[${timeHhmm}] NWS (${headerLoc}): ${alerts.length} active alert(s) — ${eventNames}`;
      ncsCommentEntry = `[${timeHhmm}] [WX] [LOC: ${headerLoc}] NWS: ${alerts.length} active alert(s) — ${eventNames}`;
    } else {
      lines.push(`No active NWS watches, warnings, or advisories for ${headerLoc}.`);
      netNoteSummary = `[${timeHhmm}] NWS (${headerLoc}): No active alerts.`;
      ncsCommentEntry = `[${timeHhmm}] [WX] [LOC: ${headerLoc}] NWS: No active alerts.`;
    }

    if (hwo) {
      lines.push("", `HAZARDOUS WEATHER OUTLOOK (WFO ${hwo.issuing_office} — ${hwo.issuance_time})`, "-".repeat(64), hwo.text);
    }
    if (lsrs.length) {
      lines.push("", "RECENT LOCAL STORM REPORTS (LSR)", "-".repeat(64));
      for (const lsr of lsrs) {
        lines.push(`--- WFO ${lsr.issuing_office} (${lsr.issuance_time}) ---`, lsr.text);
      }
    }

    return {
      needs_location: false,
      county: displayCountyStr,
      counties: displayCounties,
      state: cleanState,
      zone_id: primaryZone,
      zone_ids: zoneIds,
      cwa: primaryCwa,
      cwas,
      fetched_at: fetchedAt,
      alert_count: alerts.length,
      alerts,
      hwo,
      lsrs,
      plain_text: lines.join("\n").trim() + "\n",
      net_note_summary: netNoteSummary,
      ncs_comment_entry: ncsCommentEntry,
    };
  }
}
