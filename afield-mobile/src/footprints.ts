// "오늘의 발자취": the places checked as visited on one day, in the order they were visited,
// stamped on a map with the day's step count.
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { Trip, Day, Entry } from "./data";
import type { LatLng } from "./dayGroups";
import { dayVisits } from "./visits";
import { entryLocation } from "./routing";
import { placeText } from "./placeText";
import { activityLabels, entryActivity } from "./activities";
import { fitRegion } from "./dayMap";

export type Footprint = {
  entryId: string;
  name: string;
  /** "관광", "카페/디저트" or the traveler's own tag. */
  kind: string;
  time: string;
  query: string;
  visitedAt?: string;
};
export type FootprintMemory = {
  // "tripId|date|entryId" -> ISO time the place was checked
  visitedAt: Record<string, string>;
  // address query -> coordinates, so the map opens again without a network
  geo: Record<string, LatLng>;
};
const KEY = "afield:footprints:v1";
export const emptyMemory = (): FootprintMemory => ({ visitedAt: {}, geo: {} });
export const visitKey = (tripId: string, date: string, entryId: string) =>
  `${tripId}|${date}|${entryId}`;

export function parseMemory(raw: string | null): FootprintMemory {
  try {
    const v = raw ? JSON.parse(raw) : null;
    const m = emptyMemory();
    if (v && typeof v.visitedAt === "object" && v.visitedAt)
      for (const [k, t] of Object.entries(v.visitedAt))
        if (typeof t === "string" && Number.isFinite(Date.parse(t))) m.visitedAt[k] = t;
    if (v && typeof v.geo === "object" && v.geo)
      for (const [k, p] of Object.entries(v.geo as Record<string, any>))
        if (Number.isFinite(p?.lat) && Number.isFinite(p?.lng)) m.geo[k] = { lat: p.lat, lng: p.lng };
    return m;
  } catch {
    return emptyMemory();
  }
}
export async function loadMemory(): Promise<FootprintMemory> {
  try {
    return parseMemory(await AsyncStorage.getItem(KEY));
  } catch {
    return emptyMemory();
  }
}
async function update(change: (m: FootprintMemory) => void) {
  const m = await loadMemory();
  change(m);
  await AsyncStorage.setItem(KEY, JSON.stringify(m)).catch(() => {});
}
// Remember when a place was checked, so the path follows the real order of the day.
export function rememberVisit(tripId: string, date: string, entryId: string, visited: boolean) {
  return update((m) => {
    const k = visitKey(tripId, date, entryId);
    if (visited) m.visitedAt[k] = new Date().toISOString();
    else delete m.visitedAt[k];
  }).catch(() => {});
}
export function rememberGeo(found: Map<string, LatLng>) {
  if (!found.size) return Promise.resolve();
  return update((m) => {
    for (const [q, p] of found) m.geo[q] = p;
  }).catch(() => {});
}

// Visited places of the day: by the time they were checked, otherwise by itinerary time.
export function dayFootprints(trip: Trip, day: Day, memory: FootprintMemory): Footprint[] {
  const list = dayVisits(trip, day).done.map((e: Entry, i) => ({
    entryId: e.id,
    name: placeText(e.name),
    kind: e.customTag || activityLabels[entryActivity(e, trip)],
    time: e.time,
    query: entryLocation(e)?.query || "",
    visitedAt: memory.visitedAt[visitKey(trip.id, day.date, e.id)],
    i,
  }));
  list.sort((a, b) =>
    a.visitedAt && b.visitedAt
      ? a.visitedAt.localeCompare(b.visitedAt) || a.i - b.i
      : a.time.localeCompare(b.time) || a.i - b.i,
  );
  return list.map(({ i, ...f }) => f);
}

// A map region that shows every point with some room around it.
export function regionFor(points: LatLng[]) {
  if (!points.length) return undefined;
  const lats = points.map((p) => p.lat),
    lngs = points.map((p) => p.lng);
  const minLat = Math.min(...lats),
    maxLat = Math.max(...lats),
    minLng = Math.min(...lngs),
    maxLng = Math.max(...lngs);
  return {
    latitude: (minLat + maxLat) / 2,
    longitude: (minLng + maxLng) / 2,
    latitudeDelta: Math.max(0.012, (maxLat - minLat) * 1.7),
    longitudeDelta: Math.max(0.012, (maxLng - minLng) * 1.7),
  };
}

/** The whole path in the clear part of the map card: `top` and `bottom` are covered by what lies on the map. */
export function cardRegion(points: LatLng[], size: { width: number; height: number }, top: number, bottom: number) {
  const clear = { width: size.width, height: size.height - top - bottom };
  const r = fitRegion(points, clear, 20);
  if (!r) return undefined;
  const perPoint = r.latitudeDelta / clear.height;
  return {
    ...r,
    latitude: r.latitude + (perPoint * (top - bottom)) / 2,
    latitudeDelta: perPoint * size.height,
  };
}

/** A soft curve that still passes through every stop, in order. */
export function softPath(points: LatLng[], steps = 14): LatLng[] {
  if (points.length < 3) return points;
  const pull = 0.17;
  const out: LatLng[] = [points[0]];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i], b = points[i + 1];
    const before = points[i - 1] || a, after = points[i + 2] || b;
    const at = (k: "lat" | "lng", t: number) => {
      const c1 = a[k] + (b[k] - before[k]) * pull, c2 = b[k] - (after[k] - a[k]) * pull;
      const u = 1 - t;
      return u * u * u * a[k] + 3 * u * u * t * c1 + 3 * u * t * t * c2 + t * t * t * b[k];
    };
    for (let n = 1; n <= steps; n++) out.push(n === steps ? b : { lat: at("lat", n / steps), lng: at("lng", n / steps) });
  }
  return out;
}

// Straight-line walk between stamps, as a rough "how far between places" figure.
export function pathKm(points: LatLng[]) {
  const rad = (d: number) => (d * Math.PI) / 180;
  let m = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i];
    const h =
      Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
      Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
    m += 2 * 6371000 * Math.asin(Math.sqrt(h));
  }
  return m / 1000;
}

// Step count window for a trip date, in the phone's own time (it follows the city you are in).
export function dayWindow(date: string, now = new Date()) {
  const [y, mo, d] = date.split("-").map(Number);
  const start = new Date(y, mo - 1, d, 0, 0, 0, 0);
  const end = new Date(y, mo - 1, d + 1, 0, 0, 0, 0);
  return { start, end: end > now ? now : end, future: start > now };
}
export function stepLine(steps: number) {
  return `${String(Math.max(0, Math.round(steps))).replace(/\B(?=(\d{3})+(?!\d))/g, ",")}걸음`;
}
