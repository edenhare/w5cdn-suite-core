/**
 * @file src/geo.ts — Geodesic distance (Haversine), bounding box, polyline corridor distance, and Maidenhead grid square math.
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
 * Shared Geodesic Distance (Haversine), Cross-Track Route Distance, and Maidenhead Grid Square Math.
 */

export const EARTH_RADIUS_MILES = 3958.8;

/**
 * Handles haversine miles.
 * @param lat1 — lat1 input parameter.
 * @param lon1 — lon1 input parameter.
 * @param lat2 — lat2 input parameter.
 * @param lon2 — lon2 input parameter.
 */
export function haversineMiles(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const rLat1 = toRad(lat1);
  const rLat2 = toRad(lat2);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(rLat1) * Math.cos(rLat2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  return EARTH_RADIUS_MILES * c;
}

export function pointToSegmentDistanceMiles(
  pLat: number,
  pLon: number,
  aLat: number,
  aLon: number,
  bLat: number,
  bLon: number
): number {
  const cosLat = Math.cos((((aLat + bLat) / 2) * Math.PI) / 180);
  const px = pLon * cosLat;
  const py = pLat;
  const ax = aLon * cosLat;
  const ay = aLat;
  const bx = bLon * cosLat;
  const by = bLat;

  const dx = bx - ax;
  const dy = by - ay;
  const segLenSq = dx * dx + dy * dy;

  if (segLenSq < 1e-12) {
    return haversineMiles(pLat, pLon, aLat, aLon);
  }

  let t = ((px - ax) * dx + (py - ay) * dy) / segLenSq;
  t = Math.max(0, Math.min(1, t));
  const closestLat = aLat + t * (bLat - aLat);
  const closestLon = aLon + t * (bLon - aLon);
  return haversineMiles(pLat, pLon, closestLat, closestLon);
}

export function pointToRouteMetrics(
  pLat: number,
  pLon: number,
  routePoints: Array<[number, number]>
): { crossTrackMiles: number; alongTrackMiles: number } {
  if (routePoints.length === 0) {
    return { crossTrackMiles: Infinity, alongTrackMiles: 0 };
  }
  if (routePoints.length === 1) {
    return {
      crossTrackMiles: haversineMiles(pLat, pLon, routePoints[0][0], routePoints[0][1]),
      alongTrackMiles: 0,
    };
  }

  let bestDist = Infinity;
  let bestAlong = 0;
  let cumulative = 0;

  for (let i = 0; i < routePoints.length - 1; i++) {
    const [aLat, aLon] = routePoints[i];
    const [bLat, bLon] = routePoints[i + 1];
    const segMiles = haversineMiles(aLat, aLon, bLat, bLon);

    const cosLat = Math.cos((((aLat + bLat) / 2) * Math.PI) / 180);
    const dx = (bLon - aLon) * cosLat;
    const dy = bLat - aLat;
    const segLenSq = dx * dx + dy * dy;
    let t = 0;
    if (segLenSq > 1e-12) {
      t = ((pLon - aLon) * cosLat * dx + (pLat - aLat) * dy) / segLenSq;
      t = Math.max(0, Math.min(1, t));
    }
    const cLat = aLat + t * (bLat - aLat);
    const cLon = aLon + t * (bLon - aLon);
    const dist = haversineMiles(pLat, pLon, cLat, cLon);

    if (dist < bestDist) {
      bestDist = dist;
      bestAlong = cumulative + t * segMiles;
    }
    cumulative += segMiles;
  }

  return { crossTrackMiles: bestDist, alongTrackMiles: bestAlong };
}
