import type { Trip } from "./data";
import type { RouteContext } from "./routeFacts";
import { dayBase, readyPlaces, planPlaces, localToday } from "./planner";
import { citiesOn } from "./segments";
import { placeCity } from "./tripCity";
import { entryLocation } from "./routing";
import { byPriority } from "./recommended";
import { closedOn } from "./openHours";

// Long trips with many places are planned in small pieces instead of asking the user to cut
// the period or the places. Each piece covers a few consecutive days and the places grouped
// near those days; pieces run one after another so later ones see earlier proposals.
export const BATCH_DAYS = 2;
export const BATCH_PLACES = 80;
export const CARRY_MAX = 12;

export type BatchDay = { date: string; placeIds: string[] };
export type PlanBatch = BatchDay[];

function plannable(trip: Trip) {
  const c = trip.planning!;
  const used = new Set(
    trip.days.flatMap((d) => d.items.map((e) => e.placeId || e.location?.placeId)),
  );
  const places = planPlaces(trip).filter(
    (p) => c.selectedIds.includes(p.id) && !used.has(p.id),
  );
  const dates = trip.days
    .map((d) => d.date)
    .filter(
      (d) =>
        d >= localToday() &&
        d >= (c.rangeStart || trip.start) &&
        d <= (c.rangeEnd || trip.end),
    )
    .sort();
  return { places, dates };
}

export function cityOfPlace(trip: Trip, id: string) {
  const p = readyPlaces(trip).find((x) => x.id === id);
  return p ? placeCity(trip, p as { area?: string; address?: string }) : "";
}

export function datesMatchCity(trip: Trip, dates: string[], city: string) {
  return !city || dates.some((d) => citiesOn(trip, d).some((x) => x.city === city));
}

export function planBatches(trip: Trip, routeContext?: RouteContext): PlanBatch[] {
  const c = trip.planning!;
  const { places, dates } = plannable(trip);
  if (!dates.length || !places.length) return [];
  const ids = new Set(places.map((p) => p.id));
  const byDate = new Map(dates.map((d) => [d, [] as string[]]));
  const assigned = new Set<string>();
  // 1. Use the nearby-places-per-day grouping from the map step when there is one.
  for (const g of routeContext?.geography?.groups || []) {
    const list = byDate.get(g.date);
    if (!list) continue;
    for (const id of g.placeIds)
      // A place closed that day goes to a day it is open instead (step 2).
      if (ids.has(id) && !assigned.has(id) && !closedOn(trip, id, g.date)) {
        list.push(id);
        assigned.add(id);
      }
  }
  // 2. Everything else goes to the least busy day in its city (must places, then the most recommended, first).
  const priority = byPriority(trip);
  const rest = places
    .filter((p) => !assigned.has(p.id))
    .sort((a, b) => priority(a.id, b.id));
  for (const p of rest) {
    const city = cityOfPlace(trip, p.id);
    const match = dates.filter((d) => datesMatchCity(trip, [d], city));
    const inCity = match.length ? match : dates;
    const open = inCity.filter((d) => !closedOn(trip, p.id, d));
    const pool = open.length ? open : inCity;
    const best = pool.reduce((a, b) => (byDate.get(b)!.length < byDate.get(a)!.length ? b : a));
    byDate.get(best)!.push(p.id);
  }
  const batches: PlanBatch[] = [];
  let cur: PlanBatch = [];
  let count = 0;
  for (const date of dates) {
    const placeIds = byDate.get(date)!;
    if (cur.length && (cur.length >= BATCH_DAYS || count + placeIds.length > BATCH_PLACES)) {
      batches.push(cur);
      cur = [];
      count = 0;
    }
    cur.push({ date, placeIds });
    count += placeIds.length;
  }
  if (cur.length) batches.push(cur);
  return batches;
}

// Only the travel times that matter for these days: lodging, existing stops and the batch's places.
export function batchRouteContext(
  trip: Trip,
  routeContext: RouteContext | undefined,
  dates: string[],
  placeIds: string[],
): RouteContext | undefined {
  if (!routeContext) return undefined;
  const c = trip.planning!;
  const queries = new Set<string>();
  for (const p of readyPlaces(trip)) if (placeIds.includes(p.id) && p.query) queries.add(p.query);
  for (const date of dates) {
    const b = dayBase(trip, c, date);
    if (b.origin?.query) queries.add(b.origin.query);
    if (b.destination?.query) queries.add(b.destination.query);
    for (const a of b.anchors) if (a.query) queries.add(a.query);
    for (const e of trip.days.find((d) => d.date === date)?.items || []) {
      const l = entryLocation(e);
      if (l?.query) queries.add(l.query);
    }
  }
  return {
    ...routeContext,
    points: routeContext.points && Object.fromEntries(Object.entries(routeContext.points).filter(([q]) => queries.has(q))),
    routes: routeContext.routes.filter((r) => queries.has(r.from) && queries.has(r.to)),
    geography: routeContext.geography && {
      ...routeContext.geography,
      groups: routeContext.geography.groups
        .filter((g) => dates.includes(g.date))
        .map((g) => ({ ...g, placeIds: g.placeIds.filter((id) => placeIds.includes(id)) })),
    },
  };
}
