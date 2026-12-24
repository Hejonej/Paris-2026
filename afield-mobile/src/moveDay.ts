// Moving one stop to another day or time of day, in one step. The choices are the words the schedule
// itself shows: 오전 · 오후 · 밤 for any stop, and the 아침 · 점심 · 저녁 slots for a place to eat. The
// order inside that part is picked by the stop it follows; the exact time behind it only
// keeps the order. Bookings and flights keep a real clock time.
import type { Day, Entry, Trip } from "./data";
import { entryActivity } from "./activities";
import { flightStep } from "./flightStep";
import { AFTER, MEALS, type Meal, dayMeals, dayTokens, isMeal, withMeals } from "./mealSlots";
import { pinnedTime } from "./dayReorder";
import { clock, localToday, minutes } from "./planner";
import { placeText } from "./placeText";
import { datesText } from "./savedSearch";
import { dayArrival, stopNumbers } from "./dayStops";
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

/** Meal or stretch of the day for every stop of a day. */
function wordsOf(day: Day, meals: Record<string, Meal>): Map<string, string> {
  const out = new Map<string, string>();
  let stretch = "오전";
  for (const t of dayTokens(day.items, meals, day.skipMeals)) {
    if (t.type === "item") out.set(t.entry.id, t.meal || stretch);
    if (t.meal) stretch = AFTER[t.meal];
  }
  return out;
}

/** When a stop is, in the words of the schedule: its meal, or the stretch of the day it sits in. */
export function shownWhen(trip: Trip, date: string, entry: Entry): string {
  if (exactTime(trip, date, entry)) return entry.time;
  const day = trip.days.find((d) => d.date === date);
  return (day && wordsOf(day, mealsOf(trip, day)).get(entry.id)) || "오전";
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

/** One place in a day's order where a stop can go, and that day with the stop in it. */
export type Spot = {
  /** The stop right before it; "" when it comes first. */
  after: string;
  /** "3번째 · Publique Bakery 다음" in two parts; hotels and moves have no number. */
  number: string;
  text: string;
  day: Day;
};

/**
 * Every place in that day's order that reads as `when`. The order is what the traveler picks; a time
 * that keeps it is worked out here. Neighbours move only when there is no minute left between them,
 * and bookings and flights never do.
 */
export function spotsFor(trip: Trip, to: string, entry: Entry, when: string): Spot[] {
  const target = trip.days.find((d) => d.date === to);
  if (!target || !SPAN[when]) return [];
  const kinds = new Map<string, ReturnType<ReturnType<typeof kindOf>>>();
  const kind = (e: Entry) => {
    if (!kinds.has(e.id)) kinds.set(e.id, kindOf(trip)(e));
    return kinds.get(e.id)!;
  };
  const others = target.items.filter((e) => e.id !== entry.id).sort((a, b) => a.time.localeCompare(b.time));
  const base = { ...target, items: others };
  const baseMeals = dayMeals(base, others, kind);
  const before = wordsOf(base, baseMeals);
  const meal = isMeal(when) ? (when as Meal) : undefined;
  const [lo, hi, usual] = SPAN[when];
  const arrival = dayArrival(trip, target).entry?.id;

  /** The day with these stops, if the new one then reads as `when`. `strict`: nobody else's words change. */
  const read = (items: Entry[], strict: boolean, freeze: boolean): Day | undefined => {
    const day = { ...target, items };
    const meals = meal || freeze ? { ...baseMeals, ...(meal ? { [entry.id]: meal } : {}) } : dayMeals(day, items, kind);
    const words = wordsOf(meal ? { ...day, skipMeals: (day.skipMeals || []).filter((m) => m !== meal) } : day, meals);
    if (words.get(entry.id) !== when || (strict && others.some((e) => words.get(e.id) !== before.get(e.id)))) return undefined;
    return meal || freeze ? withMeals(day, items, meals, (day.skipMeals || []).filter((m) => m !== meal)) : day;
  };

  const fit = (i: number): Day | undefined => {
    const prev = others[i - 1];
    const next = others[i];
    const from = Math.max(prev ? minutes(prev.time) + 1 : 0, meal ? lo : 0);
    const until = Math.min(next ? minutes(next.time) - 1 : 1439, meal ? hi - 1 : 1439);
    const early = prev ? minutes(prev.time) + Math.max(GAP, reservedMinutes(prev, trip, to)) : 0;
    const late = next ? minutes(next.time) - GAP : 23 * 60 + 30;
    const ideal = early <= late ? Math.min(late, Math.max(early, usual)) : (from + until) / 2;
    const all: number[] = [];
    for (let t = from; t <= until; t++) all.push(t);
    const round = all.filter((t) => t % 5 === 0);
    const tries = (round.length ? round : all).sort((a, b) => Math.abs(a - ideal) - Math.abs(b - ideal));
    const place = (t: number) => [...others.slice(0, i), { ...entry, time: clock(t) }, ...others.slice(i)];
    for (const [strict, freeze] of [[true, false], [true, true], [false, false], [false, true]])
      for (const t of tries) {
        const day = read(place(t), strict && !meal, freeze);
        if (day) return day;
      }
    // Back to back with its neighbours: nudge the later stops by a minute each, up to the next fixed one.
    if (!prev || !next || minutes(next.time) - minutes(prev.time) > 1) return undefined;
    const items = place(minutes(prev.time) + 1);
    for (let k = i + 1; k < items.length && minutes(items[k].time) <= minutes(items[k - 1].time); k++) {
      if (pinnedTime(trip, to, items[k]) || minutes(items[k - 1].time) >= 1439) return undefined;
      items[k] = { ...items[k], time: clock(minutes(items[k - 1].time) + 1) };
    }
    return read(items, false, false) || read(items, false, true);
  };

  const spots: Spot[] = [];
  for (let i = 0; i <= others.length; i++) {
    // Breakfast stays before lunch, and lunch before dinner.
    if (meal && others.some((e, k) => {
      const m = baseMeals[e.id];
      return m && (k < i ? MEALS.indexOf(m) > MEALS.indexOf(meal) : MEALS.indexOf(m) < MEALS.indexOf(meal));
    })) continue;
    const day = fit(i);
    if (!day) continue;
    const n = stopNumbers(trip, day, arrival).get(entry.id);
    const name = (e: Entry) => `‘${flightStep(e, trip)?.label || placeText(e.name)}’`;
    spots.push({
      after: others[i - 1]?.id || "",
      number: n ? `${n}번째` : "",
      text: i ? `${name(others[i - 1])} 다음` : others.length ? `${name(others[0])} 전` : "",
      day,
    });
  }
  // Around flights and hotels several spots share a number, which then tells nothing.
  const twice = new Set(spots.map((s) => s.number).filter((n, i, all) => all.indexOf(n) !== i));
  for (const s of spots) if (twice.has(s.number)) s.number = "";
  return spots;
}

/** Where a stop goes when only the part of the day is picked. */
function usualSpot(trip: Trip, to: string, entry: Entry, when: string, spots: Spot[]): Spot | undefined {
  if (isMeal(when)) {
    const off = (s: Spot) => Math.abs(minutes(s.day.items.find((e) => e.id === entry.id)!.time) - SPAN[when][2]);
    return [...spots].sort((a, b) => off(a) - off(b))[0];
  }
  // At the end of that part of the day, but not after the plane has left.
  const items = trip.days.find((d) => d.date === to)?.items || [];
  const left = items.find((e) => flightStep(e, trip)?.label.startsWith("공항 출발"));
  const gone = left ? spots.findIndex((s) => s.after === left.id) : -1;
  return gone > 0 ? spots[gone - 1] : spots[spots.length - 1];
}

export type WhenPick = { when: string; after?: string };
/**
 * What a pick means on that day: a meal that is taken becomes the stretch after it, a part this stop
 * can't have falls back, and a missing or stale order gets the usual one.
 */
export function readPick(trip: Trip, to: string, entry: Entry, pick: WhenPick) {
  const choices = whenChoices(trip, to, entry);
  const asked = choices.includes(pick.when) ? pick.when : isMeal(pick.when) ? AFTER[pick.when] : defaultWhen(trip, to);
  const taken = mealTaken(trip, entry.id, to, asked);
  const when = taken ? AFTER[asked as Meal] : asked;
  const spots = spotsFor(trip, to, entry, when);
  const spot = spots.find((s) => s.after === pick.after) || usualSpot(trip, to, entry, when, spots);
  return { choices, asked, taken, when, spots, spot };
}

/** The stop right before this one on its day; "" when it is the first. */
export function stopBefore(trip: Trip, date: string, entryId: string): string {
  const items = trip.days.find((d) => d.date === date)?.items || [];
  return items[items.findIndex((e) => e.id === entryId) - 1]?.id || "";
}

/** A new stop goes where the day has got to: after its last stop, or now when it is today. */
export function defaultWhen(trip: Trip, date: string, now = new Date(), today = localToday()): string {
  const items = trip.days.find((d) => d.date === date)?.items || [];
  const last = [...items].reverse().find((e) => !flightStep(e, trip)?.label.startsWith("공항 출발"));
  const at = last ? wordsOf(trip.days.find((d) => d.date === date)!, mealsOf(trip, trip.days.find((d) => d.date === date)!)).get(last.id)! : "오전";
  const planned = isMeal(at) ? AFTER[at] : at;
  if (date !== today) return planned;
  const m = now.getHours() * 60 + now.getMinutes();
  const current = m >= 18 * 60 + 30 ? "밤" : m >= 12 * 60 + 30 ? "오후" : "오전";
  const parts = MEALS.map((x) => AFTER[x]);
  return parts[Math.max(parts.indexOf(planned), parts.indexOf(current))];
}

/** "12월 24일 (목) 오후 3번째": where a stop is, for lists of changes. */
export function whereText(trip: Trip, date: string, entry: Entry): string {
  const day = trip.days.find((d) => d.date === date);
  const n = day && stopNumbers(trip, day, dayArrival(trip, day).entry?.id).get(entry.id);
  return `${datesText([date])} ${shownWhen(trip, date, entry)}${n ? ` ${n}번째` : ""}`;
}

/** The trip's days with a new stop (already in none of them) put where the pick says. */
export function insertStop(trip: Trip, to: string, entry: Entry, pick: WhenPick): Day[] | undefined {
  const { spot } = readPick(trip, to, entry, pick);
  return spot && trip.days.map((d) => (d.date === to ? spot.day : d));
}

/**
 * The trip's days with the stop moved. `when` is one of the choices above, or HH:MM for a booking or
 * flight; `after` is the stop it follows. Undefined when the stop or the day is gone, or the day
 * already has this same place.
 */
export function moveStop(trip: Trip, entryId: string, to: string, when: string, after?: string): { days: Day[]; message: string } | undefined {
  const from = trip.days.find((d) => d.items.some((e) => e.id === entryId));
  const target = trip.days.find((d) => d.date === to);
  const entry = from?.items.find((e) => e.id === entryId);
  if (!from || !target || !entry || alreadyOn(trip, entry, to)) return undefined;
  const byClock = /^([01]\d|2[0-3]):[0-5]\d$/.test(when);
  if (!byClock && !SPAN[when]) return undefined;
  const { meal: _meal, part: _part, visitedOn, ...rest } = entry;
  const plain: Entry = { ...rest, ...(visitedOn && to === from.date ? { visitedOn } : {}) };
  let next: Day | undefined;
  if (byClock)
    next = { ...target, items: [...target.items.filter((e) => e.id !== entryId), { ...plain, time: when }].sort((a, b) => a.time.localeCompare(b.time)) };
  else {
    const part = mealTaken(trip, entryId, to, when) ? AFTER[when as Meal] : when;
    const spots = spotsFor(trip, to, plain, part);
    next = (spots.find((s) => s.after === after) || usualSpot(trip, to, plain, part, spots))?.day;
  }
  if (!next) return undefined;
  const days = trip.days.map((d) => (d === target ? next! : d === from ? { ...d, items: d.items.filter((e) => e.id !== entryId) } : d));
  const now = { ...trip, days };
  const moved = next.items.find((e) => e.id === entryId)!;
  const was = shownWhen(trip, from.date, entry);
  const is = byClock ? when : shownWhen(now, to, moved);
  const before = datesText([from.date]);
  // Same part of the same day: only the order changed.
  if (to === from.date && was === is) {
    const prev = next.items[next.items.indexOf(moved) - 1];
    return { days, message: `${before} ${is}, ${prev ? `‘${placeText(prev.name)}’ 다음으로` : "맨 앞으로"} 옮겼어요.` };
  }
  const [month] = before.split(" ");
  const later = datesText([to]);
  const day = to === from.date ? "" : `${later.startsWith(month + " ") ? later.slice(month.length + 1) : later} `;
  return { days, message: `${before} ${was}에서 ${day}${toWhen(is)} 옮겼어요.` };
}
