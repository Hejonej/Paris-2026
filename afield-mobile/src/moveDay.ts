// Moving one stop to another day or time of day, in one step. The choices are the words the schedule
// itself shows: 오전 · 오후 · 밤 for any stop, and the 아침 · 점심 · 저녁 slots for a place to eat. The
// exact time behind them only keeps the order. Bookings and flights keep a real clock time.
import type { Day, Entry, Trip } from "./data";
import { entryActivity } from "./activities";
import { flightStep } from "./flightStep";
import { AFTER, MEALS, type Meal, dayMeals, dayTokens, isMeal, withMeals } from "./mealSlots";
import { clock, minutes } from "./planner";
import { datesText } from "./savedSearch";
import { exactTime } from "./timeOfDay";
import { reservedMinutes } from "./visitTiming";

/** Where each choice may sit, and the time tried first. The day's meals decide the rest. */
const SPAN: Record<string, [number, number, number]> = {
  아침: [6 * 60, 11 * 60, 8 * 60 + 30],
  오전: [6 * 60, 14 * 60, 10 * 60 + 30],
  점심: [11 * 60, 15 * 60, 12 * 60 + 30],
  오후: [11 * 60, 21 * 60, 15 * 60],
  저녁: [17 * 60, 22 * 60, 18 * 60 + 30],
  밤: [17 * 60 + 30, 24 * 60, 20 * 60 + 30],
};
/** Room left between two stops when the day allows it. */
const GAP = 30;

const kindOf = (trip: Trip) => (e: Entry) => (flightStep(e, trip) ? ("flight" as const) : entryActivity(e, trip));
const mealsOf = (trip: Trip, day: Day) => dayMeals(day, day.items, kindOf(trip));

/** When a stop is, in the words of the schedule: its meal, or the stretch of the day it sits in. */
export function shownWhen(trip: Trip, date: string, entry: Entry): string {
  if (exactTime(trip, date, entry)) return entry.time;
  const day = trip.days.find((d) => d.date === date);
  let stretch = "오전";
  for (const t of day ? dayTokens(day.items, mealsOf(trip, day), day.skipMeals) : []) {
    if (t.type === "item" && t.entry.id === entry.id) return t.meal || stretch;
    if (t.meal) stretch = AFTER[t.meal];
  }
  return stretch;
}

/** The stop that already is this meal on that day, if any. */
export function mealTaken(trip: Trip, entryId: string, date: string, when: string): Entry | undefined {
  const day = trip.days.find((d) => d.date === date);
  if (!day || !isMeal(when)) return undefined;
  const rest = { ...day, items: day.items.filter((e) => e.id !== entryId) };
  const meals = mealsOf(trip, rest);
  return rest.items.find((e) => meals[e.id] === when);
}

/** Times of day to offer: meals only for somewhere to eat (or a stop that is a meal now). */
export function whenChoices(trip: Trip, date: string, entry: Entry): string[] {
  const kind = kindOf(trip)(entry);
  const eats = kind === "meal" || kind === "cafe" || isMeal(shownWhen(trip, date, entry));
  return eats ? MEALS.flatMap((m) => [m, AFTER[m]]) : MEALS.map((m) => AFTER[m]);
}

/** "오후로" but "아침으로", "19:00으로". */
export const toWhen = (when: string) => `${when}${when === "오후" ? "로" : "으로"}`;

/** That day already has the same place, as another stop. */
export function alreadyOn(trip: Trip, entry: Entry, date: string): boolean {
  const id = entry.placeId || entry.location?.placeId;
  return !!id && !!trip.days.find((d) => d.date === date)?.items.some((e) => e.id !== entry.id && (e.placeId || e.location?.placeId) === id);
}

/**
 * The trip's days with the stop moved. `when` is one of the choices above, or HH:MM for a booking or
 * flight. Undefined when the stop or the day is gone, or the day already has this same place.
 */
export function moveStop(trip: Trip, entryId: string, to: string, when: string): { days: Day[]; message: string } | undefined {
  const from = trip.days.find((d) => d.items.some((e) => e.id === entryId));
  const target = trip.days.find((d) => d.date === to);
  const entry = from?.items.find((e) => e.id === entryId);
  if (!from || !target || !entry || alreadyOn(trip, entry, to)) return undefined;
  const byClock = /^([01]\d|2[0-3]):[0-5]\d$/.test(when);
  if (!byClock && !SPAN[when]) return undefined;
  const { meal: _meal, part: _part, visitedOn, ...rest } = entry;
  const plain: Entry = { ...rest, ...(visitedOn && to === from.date ? { visitedOn } : {}) };
  const others = target.items.filter((e) => e.id !== entryId);
  const meal = isMeal(when) && !mealTaken(trip, entryId, to, when) ? (when as Meal) : undefined;
  /** All days, with the stop at that time. */
  const at = (time: string): Day[] => {
    const items = [...others, { ...plain, time }].sort((a, b) => a.time.localeCompare(b.time));
    const day = { ...target, items };
    return trip.days.map((d) => {
      if (d === target)
        return meal
          ? withMeals(day, items, { ...mealsOf(trip, { ...target, items: others }), [entryId]: meal }, (day.skipMeals || []).filter((m) => m !== meal))
          : day;
      return d === from ? { ...d, items: d.items.filter((e) => e.id !== entryId) } : d;
    });
  };
  const shown = (days: Day[]) => shownWhen({ ...trip, days }, to, days.find((d) => d.date === to)!.items.find((e) => e.id === entryId)!);
  let days: Day[] | undefined;
  if (byClock) days = at(when);
  else {
    const [lo, hi, usual] = SPAN[when];
    const tries: number[] = [];
    for (let off = 0; off < hi - lo; off += 5)
      for (const t of off ? [usual + off, usual - off] : [usual]) if (t >= lo && t < hi) tries.push(t);
    const free = tries.filter((t) => others.every((e) => minutes(e.time) !== t));
    const roomy = free.filter((t) =>
      others.every((e) => t >= minutes(e.time) + Math.max(GAP, reservedMinutes(e, trip, to)) || t + GAP <= minutes(e.time)),
    );
    // The schedule has to say what was picked; then room around it. A full day is still their call.
    for (const t of [...roomy, ...free]) {
      const next = at(clock(t));
      if (shown(next) === when) {
        days = next;
        break;
      }
    }
    days ??= at(clock(roomy[0] ?? free[0] ?? usual));
  }
  const before = datesText([from.date]);
  const [month] = before.split(" ");
  const after = datesText([to]);
  const day = to === from.date ? "" : `${after.startsWith(month + " ") ? after.slice(month.length + 1) : after} `;
  return { days, message: `${before} ${shownWhen(trip, from.date, entry)}에서 ${day}${toWhen(byClock ? when : shown(days))} 옮겼어요.` };
}
