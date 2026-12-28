// The schedule shows a time only where the clock really matters (bookings, flights, hotel
// check-in/out). Everything else shows the part of the day: 아침 · 점심 · 오후 · 저녁 · 밤.
// Times stay in the data: they keep the order and drive travel-time and route calculations.
import type { Entry, Trip } from "./data";
import { minutes } from "./planner";
import { pinnedTime } from "./dayReorder";

export function partOfDay(time: string): string {
  const m = minutes(time);
  if (!Number.isFinite(m)) return "";
  if (m < 5 * 60) return "밤";
  if (m < 11 * 60) return "아침";
  if (m < 14 * 60 + 30) return "점심";
  if (m < 17 * 60 + 30) return "오후";
  if (m < 21 * 60) return "저녁";
  return "밤";
}

/** Clock time is shown for these: bookings, flights and hotel check-in/out. */
export function exactTime(trip: Trip | undefined, date: string, entry: Entry): boolean {
  if (/^(in|out)-/.test(entry.anchorKey || "")) return true;
  return !!trip && pinnedTime(trip, date, entry);
}

/** What to show in the time column: the clock for fixed stops, otherwise the part of the day. */
export const PARTS = ["아침", "점심", "오후", "저녁", "밤"] as const;
export function whenLabel(trip: Trip | undefined, date: string, entry: Entry): string {
  return exactTime(trip, date, entry) ? entry.time : entry.meal || entry.part || partOfDay(entry.time);
}

/**
 * Parts of the day for a day's stops. A part the traveler set by hand wins, and stops before it
 * can't show a later part: if dinner (저녁) was set on a later stop, an earlier one reads 오후.
 */
export function dayParts(items: Entry[]): string[] {
  const parts = items.map((e) => e.part || partOfDay(e.time));
  let cap = Infinity;
  for (let i = items.length - 1; i >= 0; i--) {
    const rank = PARTS.indexOf(parts[i] as (typeof PARTS)[number]);
    if (items[i].part) {
      cap = Math.min(cap, rank);
      continue;
    }
    if (rank >= 0 && rank > cap) parts[i] = PARTS[cap];
    else if (rank >= 0 && rank === cap && cap > 0 && i < items.length - 1 && items.slice(i + 1).some((e) => e.part === PARTS[cap]))
      parts[i] = PARTS[cap - 1];
    if (rank >= 0) cap = Math.min(cap, PARTS.indexOf(parts[i] as (typeof PARTS)[number]));
  }
  return parts;
}

/** An hour that stands for each part of the day, for timetables. */
const PART_CLOCK: Record<string, string> = { 아침: "09:30", 점심: "12:30", 오후: "15:00", 저녁: "18:30", 밤: "21:00" };
/**
 * When the traveler leaves a stop, for looking up trains and ferries: "2026-12-28T15:00". Most stored
 * times only keep the order, so the part of the day decides; bookings and flights use their clock.
 */
export function departAt(trip: Trip | undefined, date: string, items: Entry[], index: number): string | undefined {
  const e = items[index];
  if (!e) return undefined;
  const time = exactTime(trip, date, e) ? e.time : PART_CLOCK[dayParts(items)[index]];
  return time && /^\d{2}:\d{2}$/.test(time) ? `${date}T${time}` : undefined;
}

/** Same as whenLabel, but a part of the day is shown only where it changes from the stop before. */
export function whenLabels(trip: Trip | undefined, date: string, items: Entry[]): string[] {
  let last = "";
  const parts = dayParts(items);
  return items.map((e, i) => {
    if (exactTime(trip, date, e)) {
      last = partOfDay(e.time);
      return e.time;
    }
    const part = parts[i];
    const show = part !== last ? part : "";
    last = part;
    return show;
  });
}

/** For an AI proposal row (no entry yet): bookings and flights keep the clock. */
export function rowWhen(row: { time: string; kind: string }): string {
  return row.kind === "fixed" || row.kind === "flight" ? row.time : partOfDay(row.time);
}
