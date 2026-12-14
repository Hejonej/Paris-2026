// "여행 한눈에": a chapter's cities in order, the moves between them and each city's stays,
// with what is still missing (a flight, a night without a stay). Pure, so it is easy to test.
import { airportCity, tripSegments } from "./segments";
import type { Trip, TripSegment } from "./data";
import type { Flight, Stay } from "./planner";

export type MoveRow = {
  kind: "move";
  key: string; // skip key: "move:<date>:<to city>"
  date: string;
  from?: string;
  to?: string;
  flight?: Flight;
  skipped: boolean; // not by plane (with or without a chosen mode)
  mode?: GroundMode;
};
export type GroundMode = "train" | "bus" | "car" | "ferry";
export const GROUND_MODES: { id: GroundMode; label: string }[] = [
  { id: "train", label: "기차" },
  { id: "bus", label: "버스" },
  { id: "car", label: "차" },
  { id: "ferry", label: "배" },
];
export type CityRow = {
  kind: "city";
  key: string;
  segment: TripSegment;
  nights: string[]; // the nights (dates) spent in this city
  stays: Stay[];
  missingNights: string[]; // nights with no stay that were not marked "no stay needed"
  skippedNights: string[];
};
export type OverviewRow = MoveRow | CityRow;

const day = 86400000;
export function addDays(date: string, n: number) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + n * day).toISOString().slice(0, 10);
}
export function nightsBetween(start: string, end: string) {
  const out: string[] = [];
  for (let d = start; d < end && out.length < 400; d = addDays(d, 1)) out.push(d);
  return out;
}
export const moveKey = (date: string, to?: string) => `move:${date}:${(to || "").toLowerCase()}`;
export const nightKey = (date: string) => `night:${date}`;

const same = (a?: string, b?: string) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
const departOf = (f: Flight) => f.departDate || f.date;
const arriveOf = (f: Flight) => f.arriveDate || f.date;
const cityOf = (airport?: string) => (airport ? airportCity(airport)?.city : undefined);

type TripLike = Pick<Trip, "city" | "country" | "start" | "end" | "segments" | "planning">;

export function tripOverview(trip: TripLike): { rows: OverviewRow[]; gaps: number } {
  if (!trip.start || !trip.end) return { rows: [], gaps: 0 };
  const segments = tripSegments(trip);
  const flights = (trip.planning?.flights || []).filter((f) => !f.pending);
  const stays = trip.planning?.stays || [];
  const skips = new Set(trip.planning?.skips || []);
  const used = new Set<string>();

  // A flight counts for a move when it lands in the right city around the right day,
  // or, without airports, leaves on that day.
  const findFlight = (date: string, from?: string, to?: string, window = 1) => {
    const lo = addDays(date, -window);
    const hi = addDays(date, window);
    const hit =
      flights.find((f) => !used.has(f.id) && same(cityOf(f.toAirport), to) && arriveOf(f) >= lo && arriveOf(f) <= hi) ||
      flights.find((f) => !used.has(f.id) && same(cityOf(f.fromAirport), from) && departOf(f) >= lo && departOf(f) <= hi) ||
      flights.find((f) => !used.has(f.id) && !f.toAirport && !f.fromAirport && departOf(f) === date);
    if (hit) used.add(hit.id);
    return hit;
  };
  const move = (date: string, from?: string, to?: string, window = 1): MoveRow => {
    const key = moveKey(date, to || "home");
    const chosen = [...skips].find((k) => k.startsWith(key + "="))?.slice(key.length + 1) as GroundMode | undefined;
    const mode = GROUND_MODES.some((m) => m.id === chosen) ? chosen : undefined;
    return { kind: "move", key, date, from, to, flight: findFlight(date, from, to, window), skipped: skips.has(key) || !!mode, mode };
  };

  const rows: OverviewRow[] = [];
  const first = segments[0];
  // Getting there: allow an overnight flight that leaves the day before.
  rows.push(move(first.start, undefined, first.city, 2));
  segments.forEach((seg, i) => {
    const next = segments[i + 1];
    // The last night is the night before the next city starts (or before the trip ends).
    const nights = nightsBetween(seg.start, next ? next.start : seg.end);
    const mine = stays.filter((s) => s.checkIn < (next ? next.start : seg.end) && s.checkOut > seg.start);
    const covered = (n: string) => stays.some((s) => s.checkIn <= n && n < s.checkOut);
    const open = nights.filter((n) => !covered(n));
    rows.push({
      kind: "city",
      key: `city:${seg.id}`,
      segment: seg,
      nights,
      stays: mine,
      missingNights: open.filter((n) => !skips.has(nightKey(n))),
      skippedNights: open.filter((n) => skips.has(nightKey(n))),
    });
    if (next && !same(next.city, seg.city)) rows.push(move(next.start, seg.city, next.city));
  });
  const last = segments[segments.length - 1];
  // Going home: the trip's last day (an early-morning flight may be the day after).
  const home = move(last.end, last.city, undefined);
  rows.push(home);
  const gaps = rows.reduce(
    (n, r) => n + (r.kind === "move" ? (r.flight || r.skipped ? 0 : 1) : r.missingNights.length ? 1 : 0),
    0,
  );
  return { rows, gaps };
}

export function toggleSkip(skips: string[] = [], key: string): string[] {
  return skips.includes(key) ? skips.filter((k) => k !== key) : [...skips, key].slice(-100);
}

// Dates for a new stay: the first run of nights that has no stay yet (else the whole trip).
export function nextStayGap(trip: TripLike): { checkIn: string; checkOut: string } {
  for (const row of tripOverview(trip).rows) {
    if (row.kind !== "city" || !row.missingNights.length) continue;
    const run = [row.missingNights[0]];
    for (const n of row.missingNights.slice(1)) {
      if (n !== addDays(run[run.length - 1], 1)) break;
      run.push(n);
    }
    return { checkIn: run[0], checkOut: addDays(run[run.length - 1], 1) };
  }
  return { checkIn: trip.start, checkOut: trip.end };
}

// How a move goes when it is not a flight ("move:…=train"); undefined puts it back to undecided.
export function setMoveMode(trips: Trip[], id: string, key: string, mode: GroundMode | undefined, fallback: (t: Trip) => NonNullable<Trip["planning"]>) {
  const trip = trips.find((t) => t.id === id && !t.deletedAt);
  if (!trip || key.length > 110) return { trips, ok: false, message: "여행 정보를 찾을 수 없어요." };
  const base = trip.planning || fallback(trip);
  const rest = (base.skips || []).filter((k) => k !== key && !k.startsWith(key + "="));
  const next = { ...base, skips: (mode ? [...rest, `${key}=${mode}`] : rest).slice(-100) };
  return { trips: trips.map((t) => (t.id === id ? { ...t, planning: next } : t)), ok: true, message: "" };
}

// Mark or unmark a move/night as not needed. Only touches `skips`, so it never fails because
// of a half-filled stay or flight elsewhere in the conditions.
export function setSkip(trips: Trip[], id: string, key: string, fallback: (t: Trip) => NonNullable<Trip["planning"]>) {
  const trip = trips.find((t) => t.id === id && !t.deletedAt);
  if (!trip || key.length > 120) return { trips, ok: false, message: "여행 정보를 찾을 수 없어요." };
  const base = trip.planning || fallback(trip);
  const next = { ...base, skips: toggleSkip(base.skips, key) };
  return { trips: trips.map((t) => (t.id === id ? { ...t, planning: next } : t)), ok: true, message: "" };
}
