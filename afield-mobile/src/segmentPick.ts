import type { Trip } from "./data";
import { addDays } from "./overview";
import { tripSegments } from "./segments";
import { placeCity } from "./tripCity";

type PlaceLike = { id: string; area?: string; address?: string };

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
