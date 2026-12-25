// Drag-to-reorder for one day of the itinerary.
// The order the traveler picks is final: times are recalculated to follow it, never the other way round.
// Flights and reservations keep their clock time (when the new order still allows it); everything
// else is spread between the day's first and last time, packed in proportion to how long each
// stop used to take (its old gap to the next stop).
import type { Day, Entry, Trip } from "./data";
import { minutes, clock } from "./planner";

const DEFAULT_STAY = 60;

/** Clock time that must not move: flights and reservations. */
export function pinnedTime(trip: Trip, date: string, entry: Entry): boolean {
  const key = entry.anchorKey || "";
  if (/^(flight|fixed)-/.test(key)) return true;
  return !!trip.planning?.fixed.some(
    (r) => r.date === date && r.time === entry.time && r.name === entry.name,
  );
}

/** Minutes a stop took in the original order: the gap to the stop after it. */
function stayWeights(items: Entry[]): Map<string, number> {
  const sorted = [...items].sort((a, b) => a.time.localeCompare(b.time));
  const out = new Map<string, number>();
  sorted.forEach((e, i) => {
    const next = sorted[i + 1];
    const gap = next ? minutes(next.time) - minutes(e.time) : NaN;
    const own = Number.isFinite(e.durationMinutes) && e.durationMinutes! > 0 ? e.durationMinutes! : DEFAULT_STAY;
    const w = Number.isFinite(gap) && gap > 0 ? gap : own;
    out.set(e.id, Math.min(240, Math.max(10, w)));
  });
  return out;
}

export type Retimed = { entry: Entry; oldTime: string; pinned: boolean };

/**
 * New times for `order` (the day's entries in the traveler's order). Returns entries in that
 * same order with only `time` changed; times are strictly increasing.
 */
export function retimeDay(trip: Trip, date: string, original: Entry[], order: Entry[]): Retimed[] {
  const n = order.length;
  if (!n) return [];
  // Still in time order (nothing moved, or stops only deleted): keep everyone's time.
  if (order.every((e, i) => !i || e.time > order[i - 1].time))
    return order.map((entry) => ({ entry, oldTime: entry.time, pinned: pinnedTime(trip, date, entry) }));
  // The day's span comes from the stops that are left (a deleted last stop doesn't stretch the day).
  const sortedTimes = order
    .map((e) => minutes(e.time))
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  const dayStart = sortedTimes[0] ?? 9 * 60;
  const dayEnd = sortedTimes[sortedTimes.length - 1] ?? dayStart;
  const weights = stayWeights(original);
  const w = (i: number) => weights.get(order[i].id) ?? DEFAULT_STAY;

  // Pins that still fit the new order (each later than the previous kept pin).
  const fixed = new Map<number, number>();
  let last = -Infinity;
  order.forEach((e, i) => {
    const t = minutes(e.time);
    if (pinnedTime(trip, date, e) && Number.isFinite(t) && t > last) {
      fixed.set(i, t);
      last = t;
    }
  });
  const pinIdx = [...fixed.keys()];
  const firstPin = pinIdx.length ? fixed.get(pinIdx[0])! : Infinity;
  const lastPin = pinIdx.length ? fixed.get(pinIdx[pinIdx.length - 1])! : -Infinity;
  // Day edges: the first stop starts when the day started, the last stop keeps the day's last time.
  if (!fixed.has(0)) {
    let before = 0;
    for (let i = 0; i < (pinIdx[0] ?? n); i++) before += w(i);
    // A pin that used to open the day was moved later: start early enough to fit what's before it.
    fixed.set(0, dayStart < firstPin ? dayStart : Math.max(0, firstPin - before));
  }
  if (n > 1 && !fixed.has(n - 1) && dayEnd > lastPin && dayEnd > fixed.get(0)!) fixed.set(n - 1, dayEnd);

  const times: number[] = new Array(n).fill(NaN);
  const bounds = [...fixed.entries()].sort((a, b) => a[0] - b[0]);
  bounds.forEach(([i, t]) => (times[i] = t));
  for (let b = 0; b < bounds.length; b++) {
    const [i, ti] = bounds[b];
    const next = bounds[b + 1];
    if (next) {
      const [j, tj] = next;
      let sum = 0;
      for (let k = i; k < j; k++) sum += w(k);
      const scale = sum > 0 ? (tj - ti) / sum : 0;
      let t = ti;
      for (let k = i + 1; k < j; k++) {
        t += w(k - 1) * scale;
        times[k] = t;
      }
    } else {
      // Nothing to land on after the last pin: keep the stops' own lengths.
      let t = ti;
      for (let k = i + 1; k < n; k++) {
        t += w(k - 1);
        times[k] = t;
      }
    }
  }
  // Round free stops to 5 minutes, keep strictly increasing and inside the day.
  const out: number[] = [];
  for (let k = 0; k < n; k++) {
    let t = fixed.has(k) ? times[k] : Math.round(times[k] / 5) * 5;
    const prev = out[k - 1];
    if (prev !== undefined && t <= prev) t = prev + 1;
    out.push(Math.min(t, 1439 - (n - 1 - k)));
  }
  return order.map((entry, k) => ({
    entry: { ...entry, time: clock(out[k]) },
    oldTime: entry.time,
    pinned: pinIdx.includes(k),
  }));
}

/** The trip's days with one day replaced by the reordered, retimed entries. */
export function reorderedDays(trip: Trip, date: string, order: Entry[]): Day[] {
  return trip.days.map((d) =>
    d.date === date
      ? { ...d, items: retimeDay(trip, date, d.items, order).map((r) => r.entry) }
      : d,
  );
}

export function moveItem<T>(list: T[], from: number, to: number): T[] {
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(next.length, to)), 0, item);
  return next;
}

/**
 * Quick "가까운 순" sort, no AI: the picked stops are re-ordered by nearest neighbour (straight-line
 * distance), starting from the stop just before the first picked one. Stops that weren't picked, and
 * flights/reservations, stay in their places; picked stops without coordinates keep their order at the end.
 */
export function nearestOrder(
  trip: Trip,
  date: string,
  items: Entry[],
  picked: Set<string>,
  where: (entry: Entry) => { lat: number; lng: number } | undefined,
): Entry[] {
  const movable = (e: Entry) => picked.has(e.id) && !pinnedTime(trip, date, e);
  const slots = items.map((e, i) => (movable(e) ? i : -1)).filter((i) => i >= 0);
  if (slots.length < 2) return items;
  const pool = slots.map((i) => items[i]);
  const located = pool.filter((e) => where(e));
  const unlocated = pool.filter((e) => !where(e));
  const dist = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
    const rad = (n: number) => (n * Math.PI) / 180;
    const q =
      Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
      Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
    return 2 * Math.asin(Math.sqrt(q));
  };
  let here = items.slice(0, slots[0]).reverse().map(where).find(Boolean);
  const ordered: Entry[] = [];
  const left = [...located];
  if (!here && left.length) here = where(left[0]);
  while (left.length) {
    let best = 0;
    for (let i = 1; i < left.length; i++)
      if (dist(here!, where(left[i])!) < dist(here!, where(left[best])!)) best = i;
    const [next] = left.splice(best, 1);
    ordered.push(next);
    here = where(next);
  }
  const fill = [...ordered, ...unlocated];
  const out = [...items];
  slots.forEach((slot, k) => (out[slot] = fill[k]));
  return out;
}

/** Straight-line length of a day's stops in this order; stops without coordinates are passed over. */
export function pathKm(items: Entry[], where: (entry: Entry) => { lat: number; lng: number } | undefined): number {
  const rad = (n: number) => (n * Math.PI) / 180;
  const spots = items.map(where).filter((p) => !!p);
  return spots.slice(1).reduce((sum, b, i) => {
    const a = spots[i]!;
    const q =
      Math.sin(rad(b!.lat - a.lat) / 2) ** 2 +
      Math.cos(rad(a.lat)) * Math.cos(rad(b!.lat)) * Math.sin(rad(b!.lng - a.lng) / 2) ** 2;
    return sum + 12742 * Math.asin(Math.sqrt(q));
  }, 0);
}
