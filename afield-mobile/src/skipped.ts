// "못 간 곳": a stop that was planned for a day and did not happen. It stays on that day as a record.
// Kept apart from the day's stops on purpose: visit counts, routes, the map, footprints, the companion
// link, the chat and every AI plan read day.items, so none of them can take it for a visit or a plan.
import type { Day, Entry, Trip } from "./data";
import { tripPlaces } from "./data";
import { canFallThrough } from "./cantGo";
import { pinnedTime } from "./dayReorder";
import { returnToCandidates } from "./manualEditing";
import { type Token, mealMinutes, tokenId } from "./mealSlots";
import { type FixedEvent, clock, localToday, minutes } from "./planner";

export type SkippedStop = {
  date: string;
  /** The stop exactly as it was planned. */
  entry: Entry;
  /** The stop that came right after it, to show it in its old spot. */
  next?: string;
  /** Set once the day was ordered by hand: the row (stop or empty meal) it sits right above … */
  before?: string;
  /** … or, with nothing below it, the row it sits under ("" = the day has no other rows). */
  after?: string;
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

/** A row of the day as shown: a stop, an empty meal, or a 못 간 곳. */
export type DayRow = Token | { type: "missed"; stop: SkippedStop };
export const rowId = (r: DayRow) => (r.type === "missed" ? `missed:${r.stop.entry.id}` : tokenId(r));
const rowMinutes = (r: DayRow) =>
  r.type === "slot" ? mealMinutes(r.meal) : minutes(r.type === "missed" ? r.stop.entry.time : r.entry.time);
const itemTokens = (items: Entry[]): Token[] => items.map((entry) => ({ type: "item", entry }));

/** The day's rows with every 못 간 곳 in its place: where it was dragged to, else its old spot in the plan. */
export function dayRows(tokens: Token[], missed: SkippedStop[]): DayRow[] {
  const rows: DayRow[] = [...tokens];
  const at = (id?: string) => (id === undefined ? -1 : rows.findIndex((r) => rowId(r) === id));
  const floating: SkippedStop[] = [];
  // Those placed by hand come in list order, so several in one spot keep the order they were given.
  for (const stop of missed) {
    const below = at(stop.before);
    let i = below >= 0 ? below : stop.after === "" ? rows.length : at(stop.after) + 1;
    if (below < 0 && stop.after !== undefined) while (i > 0 && rows[i]?.type === "missed") i++;
    if (below >= 0 || i > 0 || stop.after === "") rows.splice(i, 0, { type: "missed", stop });
    else floating.push(stop);
  }
  floating.sort((a, b) => a.entry.time.localeCompare(b.entry.time));
  for (const stop of floating) {
    // One skipped right after another points at a stop that is itself gone: follow it to the one still there.
    let next = stop.next;
    for (let n = 0; n < missed.length && next && at(next) < 0; n++) next = missed.find((x) => x.entry.id === next)?.next;
    let end = at(next);
    if (end < 0) end = rows.findIndex((r) => r.type === "item" && r.entry.time > stop.entry.time);
    if (end < 0) end = rows.length;
    let start = end;
    while (start > 0 && rows[start - 1].type !== "item") start--;
    // Within that gap, by time of day.
    while (start < end && rowMinutes(rows[start]) <= minutes(stop.entry.time)) start++;
    rows.splice(start, 0, { type: "missed", stop });
  }
  return rows;
}

/** The day's 못 간 곳 in the order they are shown. */
export const missedInOrder = (trip: Trip, day: Day): SkippedStop[] =>
  dayRows(itemTokens(day.items), skippedStops(trip, day.date)).flatMap((r) => (r.type === "missed" ? [r.stop] : []));

/** A time of day that fits between the rows around it; its own when that already fits. */
function timeBetween(own: string, above?: DayRow, below?: DayRow): string {
  const t = minutes(own),
    lo = above ? rowMinutes(above) : NaN,
    hi = below ? rowMinutes(below) : NaN;
  if (!(t < lo) && !(t > hi)) return own;
  if (Number.isNaN(lo)) return clock(Math.max(0, hi - 30));
  if (Number.isNaN(hi)) return clock(Math.min(1439, lo + 30));
  return clock(hi > lo ? Math.max(lo, Math.round((lo + hi) / 10) * 5) : lo);
}

/**
 * Keeps the 못 간 곳 where the traveler sees them after a drag. `rows` is the new order; `tokens` the
 * stops and empty meals as they will be once it is saved (a meal goes away when a stop fills it, and
 * moves by itself when the stops around it change). `movedId`:
 * the 못 간 곳 that was dragged. It takes the time of day of its new spot, except a booking. The day's plan is not touched.
 */
export function placeMissed(trip: Trip, date: string, rows: DayRow[], movedId?: string, tokens?: Token[]): Trip | undefined {
  const placed: SkippedStop[] = [];
  const stopsAbove = (list: DayRow[], id: string) => {
    const at = list.findIndex((x) => rowId(x) === id);
    return at < 0 ? -1 : list.slice(0, at).filter((x) => x.type === "item").length;
  };
  const keeps = (r: DayRow) => r.type === "item" || !tokens || stopsAbove(tokens, rowId(r)) === stopsAbove(rows, rowId(r));
  rows.forEach((row, i) => {
    if (row.type !== "missed") return;
    const { before: _b, after: _a, next: _n, ...s } = row.stop;
    const solid = (r: DayRow) => r.type !== "missed" && keeps(r);
    const below = rows.slice(i + 1).find(solid);
    const above = rows.slice(0, i).reverse().find(solid);
    const nextStop = rows.slice(i + 1).find((r) => r.type === "item");
    let entry = s.entry;
    if (entry.id === movedId && !s.fixed && !/^fixed-/.test(entry.anchorKey || "")) {
      const time = timeBetween(entry.time, rows[i - 1], rows[i + 1]);
      if (time !== entry.time) {
        const { meal: _m, part: _p, ...rest } = entry;
        entry = { ...rest, time };
      }
    }
    placed.push({
      ...s,
      entry,
      ...(nextStop ? { next: rowId(nextStop) } : {}),
      ...(below ? { before: rowId(below) } : { after: above ? rowId(above) : "" }),
    });
  });
  // Skipped or put back meanwhile: the picture this order came from is old.
  const now = skippedStops(trip, date);
  if (now.length !== placed.length || !now.every((s) => placed.some((p) => p.entry.id === s.entry.id))) return undefined;
  return { ...trip, skipped: [...(trip.skipped || []).filter((s) => !now.includes(s)), ...placed] };
}

/** 되돌리기 · 일정에 다시 넣기: the day, 가고 싶은 곳 and the booking as they were. */
export function unskipStop(trip: Trip, date: string, entryId: string, visited = false): Trip | undefined {
  const s = find(trip, date, entryId);
  const day = trip.days.find((d) => d.date === date);
  if (!s || !day || day.items.some((e) => e.id === entryId)) return undefined;
  const items = [...day.items];
  const rows = dayRows(itemTokens(items), skippedStops(trip, date));
  const spot = rows.slice(0, rows.findIndex((r) => r.type === "missed" && r.stop === s)).filter((r) => r.type === "item").length;
  items.splice(spot, 0, visited ? { ...s.entry, visitedOn: date } : s.entry);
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
