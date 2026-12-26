// The planned day on a map: its stops in schedule order, how far apart they are, and where to draw them.
import type { Day, Trip } from "./data";
import { entryActivity } from "./activities";
import { km, type LatLng } from "./dayGroups";
import { dayArrival, stopNumbers } from "./dayStops";
import { placeIdOfEntry } from "./entryPlace";
import { flightStep, sameFlight } from "./flightStep";
import { journeyStop } from "./journey";
import { shownWhen } from "./moveDay";
import { dayBase } from "./planner";
import { placeText } from "./placeText";

export type MapStop = {
  key: string;
  name: string;
  /** "점심", "오후", or a clock time for bookings and flights. */
  when: string;
  /** Address to find on the map; "" when no place is chosen yet. */
  query: string;
  kind: "place" | "stay" | "transport" | "flight";
  number?: number;
  visited: boolean;
  /** Opens the place screen. */
  placeId?: string;
  entryId?: string;
  /** This stop is reached by the flight that left from the stop before it. */
  flown?: boolean;
};

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Every stop of the day in order, with the lodging it starts from and returns to. */
export function dayMapStops(trip: Trip, day: Day): MapStop[] {
  const arrival = dayArrival(trip, day);
  const numbers = stopNumbers(trip, day, arrival.entry?.id);
  const items = day.items.map((_, i) => ({ item: day.items[i], at: journeyStop(trip, day, i) }));
  if (arrival.entry) items.sort((a, b) => Number(b.item === arrival.entry) - Number(a.item === arrival.entry));
  const stops: MapStop[] = items.map(({ item, at }, i) => {
    const flight = flightStep(item, trip);
    const activity = entryActivity(item, trip);
    const kind = flight ? "flight" : activity === "stay" || activity === "transport" ? activity : "place";
    return {
      key: item.id,
      entryId: item.id,
      name: flight ? flight.airport : placeText(item.name),
      when: flight?.time || shownWhen(trip, day.date, item),
      query: at.location?.query.trim() || "",
      kind,
      number: kind === "place" ? numbers.get(item.id) : undefined,
      visited: item.visitedOn === day.date,
      placeId: flight ? undefined : placeIdOfEntry(trip, day.date, item),
      flown: i > 0 && sameFlight(items[i - 1].item, item, trip),
    };
  });
  if (arrival.flight && !arrival.entry)
    stops.unshift({
      key: "arrival",
      name: arrival.flight.toAirport || arrival.flight.query,
      when: arrival.flight.time,
      query: arrival.flight.query.trim(),
      kind: "flight",
      visited: false,
    });
  const base = trip.planning ? dayBase(trip, trip.planning, day.date) : undefined;
  const located = stops.filter((s) => s.query);
  const lodging = (key: string, p: { name: string; query: string }, when: string): MapStop => ({
    key, name: placeText(p.name), when, query: p.query.trim(), kind: "stay", visited: false,
  });
  if (located.length && base?.startsFrom?.query && !arrival.flight && !same(base.startsFrom.query, located[0].query))
    stops.unshift(lodging("origin", base.startsFrom, "출발"));
  if (located.length && base?.destination?.query && !same(base.destination.query, located[located.length - 1].query))
    stops.push(lodging("destination", base.destination, "마지막"));
  return stops;
}

/** Straight-line km from the stop before it that is on the map; none for the first stop and for a flight. */
export function legKms(stops: MapStop[], where: (query: string) => LatLng | undefined): Map<string, number> {
  const out = new Map<string, number>();
  let last: LatLng | undefined;
  let flown = false;
  for (const s of stops) {
    flown = flown || !!s.flown;
    const here = s.query ? where(s.query) : undefined;
    if (!here) continue;
    if (last && !flown) out.set(s.key, km(last, here));
    last = here;
    flown = false;
  }
  return out;
}
export function kmText(n: number): string {
  if (n < 0.05) return "같은 곳";
  return n < 0.95 ? `약 ${Math.round(n * 10) * 100}m` : `약 ${n < 10 ? n.toFixed(1) : Math.round(n)}km`;
}

/** The points to show at first: the city where most of the day happens, not an airport hundreds of km away. */
export function mainPoints(points: LatLng[], within = 60): LatLng[] {
  let best: LatLng[] = [];
  for (const p of points) {
    const near = points.filter((q) => km(p, q) <= within);
    if (near.length > best.length) best = near;
  }
  return best;
}

type Size = { width: number; height: number };
const shrink = (lat: number) => Math.max(0.1, Math.cos((lat * Math.PI) / 180));
/** Degrees shown so that every point fits with room for its pin, in the map's own shape. */
export function fitRegion(points: LatLng[], size: Size, pad = 36) {
  if (!points.length || !size.width || !size.height) return undefined;
  const lats = points.map((p) => p.lat), lngs = points.map((p) => p.lng);
  const latitude = (Math.min(...lats) + Math.max(...lats)) / 2;
  const longitude = (Math.min(...lngs) + Math.max(...lngs)) / 2;
  const c = shrink(latitude);
  const longitudeDelta = Math.max(
    0.012,
    ((Math.max(...lngs) - Math.min(...lngs)) * size.width) / Math.max(1, size.width - pad * 2),
    ((Math.max(...lats) - Math.min(...lats)) / c) * (size.width / Math.max(1, size.height - pad * 2)),
  );
  return { latitude, longitude, longitudeDelta, latitudeDelta: longitudeDelta * c * (size.height / size.width) };
}

/**
 * Pins nudged apart so that every number can be read at this zoom. Zooming in brings each one back
 * to its real spot, because the nudge is a fixed number of screen points.
 */
export function spreadPins(points: LatLng[], longitudeDelta: number, width: number, gap = 29): LatLng[] {
  if (points.length < 2 || !(longitudeDelta > 0) || !width) return points;
  const perLng = width / longitudeDelta;
  const c = shrink(points[0].lat);
  const at = points.map((p) => ({ x: (p.lng - points[0].lng) * perLng, y: ((p.lat - points[0].lat) * perLng) / c }));
  for (let round = 0; round < 200; round++) {
    let moved = false;
    for (let i = 0; i < at.length; i++)
      for (let j = i + 1; j < at.length; j++) {
        let dx = at[j].x - at[i].x, dy = at[j].y - at[i].y;
        let d = Math.hypot(dx, dy);
        if (d >= gap - 0.5) continue;
        if (d < 0.01) {
          // Same address: fan out in a fixed direction for each pair.
          dx = Math.cos(j * 2.4);
          dy = Math.sin(j * 2.4);
          d = 1;
          at[j].x += dx * 0.02;
          at[j].y += dy * 0.02;
        }
        const push = (gap - Math.min(d, gap)) / 2;
        at[i].x -= (dx / d) * push;
        at[i].y -= (dy / d) * push;
        at[j].x += (dx / d) * push;
        at[j].y += (dy / d) * push;
        moved = true;
      }
    if (!moved) break;
  }
  return at.map((p) => ({ lat: points[0].lat + (p.y * c) / perLng, lng: points[0].lng + p.x / perLng }));
}
