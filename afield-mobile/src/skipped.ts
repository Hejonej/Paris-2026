// "못 간 곳": a stop that was planned for a day and did not happen. It stays on that day as a record.
// Kept apart from the day's stops on purpose: visit counts, routes, the map, footprints, the companion
// link, the chat and every AI plan read day.items, so none of them can take it for a visit or a plan.
import type { Day, Entry, Trip } from "./data";
import { tripPlaces } from "./data";
import { canFallThrough } from "./cantGo";
import { pinnedTime } from "./dayReorder";
import { returnToCandidates } from "./manualEditing";
import { type FixedEvent, localToday } from "./planner";

export type SkippedStop = {
  date: string;
  /** The stop exactly as it was planned. */
  entry: Entry;
  /** The stop that came right after it, to show it in its old spot. */
  next?: string;
  skippedAt: string;
  /** It was in 가고 싶은 곳 (and picked for the AI plan) at the time; needed to put it back. */
  wish?: { index: number; selected?: boolean; must?: boolean };
  /** The booking it stood for. */
  fixed?: FixedEvent;
};

/** Anything damaged is left out instead of stopping the trip from opening. */
export function skippedStops(trip?: Trip, date?: string): SkippedStop[] {
  if (!Array.isArray(trip?.skipped)) return [];
  return trip.skipped.filter(
    (s) =>
      s && typeof s.date === "string" && (!date || s.date === date) &&
      s.entry && typeof s.entry.id === "string" && typeof s.entry.name === "string" && typeof s.entry.time === "string",
  );
}

/** Stops that can be marked 못 간 곳: today's and earlier ones, not done, not a flight, a check-in or a move. */
export const canSkip = (trip: Trip, date: string, entry: Entry, today = localToday()) =>
  date <= today && canFallThrough(trip, date, entry, date);

const placeIdOf = (e: Entry) => e.placeId || e.location?.placeId;
const isIt = (s: SkippedStop, date: string, entryId: string) => s.date === date && s.entry.id === entryId;
const find = (trip: Trip, date: string, entryId: string) => skippedStops(trip, date).find((s) => s.entry.id === entryId);
const without = (trip: Trip, date: string, entryId: string): Trip => ({
  ...trip,
  skipped: (trip.skipped || []).filter((s) => !s || !isIt(s, date, entryId)),
});

/** Out of 가고 싶은 곳 and the next AI plan, unless it is still planned for another day. */
function offWishList(trip: Trip, days: Day[], entry: Entry): { trip: Trip; wish?: SkippedStop["wish"] } {
  const id = placeIdOf(entry);
  const index = id ? trip.candidates.indexOf(id) : -1;
  if (!id || index < 0 || days.some((d) => d.items.some((e) => placeIdOf(e) === id))) return { trip };
  const c = trip.planning;
  return {
    wish: { index, selected: c?.selectedIds.includes(id), must: c?.mustIds.includes(id) },
    trip: {
      ...trip,
      candidates: trip.candidates.filter((x) => x !== id),
      ...(c
        ? { planning: { ...c, selectedIds: c.selectedIds.filter((x) => x !== id), mustIds: c.mustIds.filter((x) => x !== id) } }
        : {}),
    },
  };
}

/** 건너뛰기: off the day's plan, kept on the day as 못 간 곳. Undefined when this stop cannot be skipped. */
export function skipStop(trip: Trip, date: string, entryId: string, today = localToday(), now = new Date().toISOString()): Trip | undefined {
  const day = trip.days.find((d) => d.date === date);
  const at = day?.items.findIndex((e) => e.id === entryId) ?? -1;
  if (!day || at < 0 || !canSkip(trip, date, day.items[at], today)) return undefined;
  const entry = day.items[at];
  const fixed = pinnedTime(trip, date, entry)
    ? trip.planning?.fixed.find((f) => f.date === date && (entry.anchorKey === `fixed-${f.id}` || (f.time === entry.time && f.name === entry.name)))
    : undefined;
  const days = trip.days.map((d) => (d.date === date ? { ...d, items: d.items.filter((e) => e.id !== entryId) } : d));
  const { trip: off, wish } = offWishList(trip, days, entry);
  return {
    ...off,
    days,
    ...(fixed && off.planning ? { planning: { ...off.planning, fixed: off.planning.fixed.filter((f) => f.id !== fixed.id) } } : {}),
    planDraft: undefined,
    skipped: [
      ...(off.skipped || []),
      { date, entry, ...(day.items[at + 1] ? { next: day.items[at + 1].id } : {}), skippedAt: now, ...(wish ? { wish } : {}), ...(fixed ? { fixed } : {}) },
    ],
  };
}

/** Writes down a place that was never reached, in the spot it has in `placed`, without touching the day's plan. */
export function addMissed(trip: Trip, date: string, placed: Day, entryId: string, now = new Date().toISOString()): Trip | undefined {
  const at = placed.items.findIndex((e) => e.id === entryId);
  if (at < 0 || !trip.days.some((d) => d.date === date)) return undefined;
  const { trip: off, wish } = offWishList(trip, trip.days, placed.items[at]);
  const next = placed.items[at + 1]?.id;
  return {
    ...off,
    skipped: [...(off.skipped || []), { date, entry: placed.items[at], ...(next ? { next } : {}), skippedAt: now, ...(wish ? { wish } : {}) }],
  };
}

/** Takes a place just added with addMissed back out, and returns it to 가고 싶은 곳 if it came from there. */
export function undoAddMissed(trip: Trip, date: string, entryId: string): Trip | undefined {
  const back = unskipStop(trip, date, entryId);
  return back && { ...back, days: trip.days, planDraft: trip.planDraft };
}

/** Where a 못 간 곳 belongs among the day's stops now: before this index. */
function spotOf(items: Entry[], s: SkippedStop): number {
  const next = s.next ? items.findIndex((e) => e.id === s.next) : -1;
  if (next >= 0) return next;
  const later = items.findIndex((e) => e.time > s.entry.time);
  return later < 0 ? items.length : later;
}

/** 되돌리기 · 일정에 다시 넣기: the day, 가고 싶은 곳 and the booking as they were. */
export function unskipStop(trip: Trip, date: string, entryId: string, visited = false): Trip | undefined {
  const s = find(trip, date, entryId);
  const day = trip.days.find((d) => d.date === date);
  if (!s || !day || day.items.some((e) => e.id === entryId)) return undefined;
  const items = [...day.items];
  items.splice(spotOf(items, s), 0, visited ? { ...s.entry, visitedOn: date } : s.entry);
  const id = placeIdOf(s.entry);
  const candidates = [...trip.candidates];
  const back = !!id && !!s.wish && !candidates.includes(id) && tripPlaces(trip).some((p) => p.id === id);
  if (back) candidates.splice(Math.min(s.wish!.index, candidates.length), 0, id);
  const c = trip.planning;
  const add = (list: string[], on?: boolean) => (back && on && !list.includes(id!) ? [...list, id!] : list);
  return {
    ...without(trip, date, entryId),
    candidates,
    days: trip.days.map((d) => (d.date === date ? { ...d, items } : d)),
    planDraft: undefined,
    ...(c
      ? {
          planning: {
            ...c,
            selectedIds: add(c.selectedIds, s.wish?.selected),
            mustIds: add(c.mustIds, s.wish?.selected && s.wish.must),
            fixed: s.fixed && !c.fixed.some((f) => f.id === s.fixed!.id) ? [...c.fixed, s.fixed] : c.fixed,
          },
        }
      : {}),
  };
}

/** Only when the traveler asks for it: from 못 간 곳 to 가고 싶은 곳. */
export function skippedToWish(trip: Trip, date: string, entryId: string): Trip | undefined {
  const s = find(trip, date, entryId);
  if (!s) return undefined;
  const { anchorKey: _booking, ...entry } = s.entry;
  return { ...without(trip, date, entryId), ...returnToCandidates(trip, [entry]) };
}

export const removeSkipped = (trip: Trip, date: string, entryId: string): Trip | undefined =>
  find(trip, date, entryId) && without(trip, date, entryId);

/** The day's 못 간 곳 by the id of the stop they are shown above; "" for the end of the day. */
export function skippedSpots(trip: Trip, day: Day, items: Entry[] = day.items): Map<string, SkippedStop[]> {
  const spots = new Map<string, SkippedStop[]>();
  // One skipped right after another points at a stop that is itself gone: follow it to the one still there.
  const all = skippedStops(trip, day.date);
  const follow = (s: SkippedStop): SkippedStop => {
    let next = s.next;
    for (let n = 0; n < all.length && next && !items.some((e) => e.id === next); n++) next = all.find((x) => x.entry.id === next)?.next;
    return { ...s, next };
  };
  const placed = all.map((s) => ({ s, at: spotOf(items, follow(s)) }));
  // Array.sort is stable: those with the same time keep the order they were skipped in.
  placed.sort((a, b) => a.at - b.at || a.s.entry.time.localeCompare(b.s.entry.time));
  for (const { s, at } of placed) {
    const key = items[at]?.id || "";
    spots.set(key, [...(spots.get(key) || []), s]);
  }
  return spots;
}
