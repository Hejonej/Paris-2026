import type { Trip } from "./data";
import { addDays } from "./overview";
import { tripCities, tripSegments } from "./segments";
import { placeCity } from "./tripCity";

type PlaceLike = { id: string; area?: string; address?: string; note?: string; description?: string };

/** City segments as plan ranges: a stay ends the night before the next city starts. */
export function segmentRanges(trip: Trip) {
  return tripSegments(trip).map((seg, i, all) => ({
    seg,
    start: seg.start < trip.start ? trip.start : seg.start,
    end: i < all.length - 1 && seg.end > seg.start ? addDays(seg.end, -1) : seg.end,
  }));
}

/**
 * Plan range and places for one or more picked segments (e.g. both Sydney stays).
 * The range spans the first to the last picked segment; only places in the picked
 * cities are selected, so days of other cities in between get nothing new.
 * Must-go places come first so they survive the per-proposal cap.
 */
export function segmentSelection(trip: Trip, eligible: PlaceLike[], segIds: string[], mustIds: string[], cap: number) {
  const chosen = segmentRanges(trip).filter((x) => segIds.includes(x.seg.id));
  if (!chosen.length) return undefined;
  const cities = new Set(chosen.map((x) => x.seg.city));
  const ids = eligible.filter((p) => cities.has(placeCity(trip, p))).map((p) => p.id);
  const selectedIds = [...ids.filter((id) => mustIds.includes(id)), ...ids.filter((id) => !mustIds.includes(id))].slice(0, cap);
  return {
    rangeStart: chosen.map((x) => x.start).sort()[0],
    rangeEnd: chosen.map((x) => x.end).sort().reverse()[0],
    selectedIds,
    mustIds: mustIds.filter((id) => selectedIds.includes(id)),
    cities: [...cities],
    total: ids.length,
  };
}

const key = (city: string) => city.toLowerCase();

/**
 * The cities (as spelled by tripCities) one plan covers: the picked segments, else every
 * segment with a night or day inside the range. A single-city trip, or a range outside every
 * segment, covers all cities.
 */
export function planCities(trip: Trip, range: { rangeStart?: string; rangeEnd?: string }, segIds: string[] = []) {
  const all = tripCities(trip).map((c) => c.city);
  const segs = segmentRanges(trip);
  const from = range.rangeStart || trip.start;
  const to = range.rangeEnd || trip.end;
  const picked = segs.filter((x) => segIds.includes(x.seg.id));
  const hits = picked.length ? picked : segs.filter((x) => x.start <= to && x.end >= from);
  const cities = new Set(hits.map((x) => key(x.seg.city)));
  // In the order they are visited within this plan.
  const ordered = [...cities].map((k) => all.find((c) => key(c) === k)!).filter(Boolean);
  return ordered.length ? ordered : all;
}

/** Whether a place belongs in a plan for these cities; a place whose city is unknown always may. */
export function inPlanCities(trip: Trip, place: PlaceLike, cities: string[]) {
  const city = placeCity(trip, place);
  return !city || cities.some((c) => key(c) === key(city));
}

/**
 * The period moved to other cities: a city that just came in with nothing ticked gets all its
 * places ticked. Ticks of cities left behind are kept for when the period comes back.
 */
export function selectionForCities(
  trip: Trip,
  eligible: PlaceLike[],
  selectedIds: string[],
  before: string[],
  after: string[],
  cap: number,
) {
  const added = after
    .filter((c) => !before.some((b) => key(b) === key(c)))
    .flatMap((c) => {
      const ids = eligible.filter((p) => key(placeCity(trip, p)) === key(c)).map((p) => p.id);
      return ids.some((id) => selectedIds.includes(id)) ? [] : ids;
    });
  return [...selectedIds, ...added].slice(0, Math.max(cap, selectedIds.length));
}
