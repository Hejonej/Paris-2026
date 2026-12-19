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
export function whenLabel(trip: Trip | undefined, date: string, entry: Entry): string {
  return exactTime(trip, date, entry) ? entry.time : partOfDay(entry.time);
}

/** Same as whenLabel, but a part of the day is shown only where it changes from the stop before. */
export function whenLabels(trip: Trip | undefined, date: string, items: Entry[]): string[] {
  let last = "";
  return items.map((e) => {
    if (exactTime(trip, date, e)) {
      last = partOfDay(e.time);
      return e.time;
    }
    const part = partOfDay(e.time);
    const show = part !== last ? part : "";
    last = part;
    return show;
  });
}

/** For an AI proposal row (no entry yet): bookings and flights keep the clock. */
export function rowWhen(row: { time: string; kind: string }): string {
  return row.kind === "fixed" || row.kind === "flight" ? row.time : partOfDay(row.time);
}
