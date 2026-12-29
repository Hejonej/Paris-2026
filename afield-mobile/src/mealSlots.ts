// Meal slots: every day has 아침 · 점심 · 저녁 slots. The stop put in a slot is that meal; a slot can be
// skipped (no breakfast that day). Between the slots any number of stops can go, and those stretches read
// 오전 (after 아침), 오후 (after 점심) and 밤 (after 저녁). Until the traveler touches a day's slots,
// meals are guessed from the plan (meal places near meal times), so existing trips get slots right away.
import type { ActivityTag, Day, Entry } from "./data";
import { minutes } from "./planner";

export const MEALS = ["아침", "점심", "저녁"] as const;
export type Meal = (typeof MEALS)[number];
export const isMeal = (v: unknown): v is Meal => MEALS.includes(v as Meal);

/** Where a meal can sit when it is guessed, and the time it is closest to. */
const WINDOW: Record<Meal, [number, number, number]> = {
  아침: [6 * 60, 10 * 60 + 59, 8 * 60 + 30],
  점심: [11 * 60, 15 * 60, 12 * 60 + 30],
  저녁: [17 * 60, 22 * 60, 19 * 60],
};
/** An empty slot goes before the first stop at or after this time. */
const EMPTY_AT: Record<Meal, number> = { 아침: 9 * 60 + 30, 점심: 12 * 60 + 30, 저녁: 18 * 60 + 30 };
/** The stretch that follows each slot. */
export const AFTER: Record<Meal, string> = { 아침: "오전", 점심: "오후", 저녁: "밤" };

const NOT_A_MEAL: ActivityTag[] = ["stay", "transport", "shopping"];

/** Which stop is which meal on this day: set by hand once the day was touched, otherwise guessed. */
export function dayMeals(
  day: Pick<Day, "mealsSet">,
  items: Entry[],
  kindOf: (e: Entry) => ActivityTag | "flight",
): Record<string, Meal> {
  const out: Record<string, Meal> = {};
  if (day.mealsSet) {
    for (const e of items) if (isMeal(e.meal)) out[e.id] = e.meal;
    return out;
  }
  let from = 0;
  for (const meal of MEALS) {
    const [lo, hi, mid] = WINDOW[meal];
    let best = -1,
      score = Infinity;
    for (let i = from; i < items.length; i++) {
      const e = items[i];
      const kind = kindOf(e);
      if (kind === "flight" || NOT_A_MEAL.includes(kind as ActivityTag)) continue;
      const t = minutes(e.time);
      const handSet = e.part === meal;
      const looksLikeMeal = kind === "meal" || /meal|lunch|dinner|breakfast|brunch/i.test(e.anchorKey || "");
      if (!handSet && !(looksLikeMeal && t >= lo && t <= hi)) continue;
      const s = handSet ? -1 : Math.abs(t - mid);
      if (s < score) (score = s), (best = i);
    }
    if (best >= 0) {
      out[items[best].id] = meal;
      from = best + 1;
    }
  }
  return out;
}

export type Token =
  | { type: "item"; entry: Entry; meal?: Meal }
  | { type: "slot"; meal: Meal; skipped: boolean };

/** The usual time of a meal, in minutes: to sort an empty slot against something with a time. */
export const mealMinutes = (meal: Meal) => WINDOW[meal][2];
export const slotId = (meal: Meal) => `slot:${meal}`;
export const tokenId = (t: Token) => (t.type === "item" ? t.entry.id : slotId(t.meal));

/** The day as shown: its stops with an empty (or skipped) slot for every meal nobody fills yet. */
export function dayTokens(items: Entry[], meals: Record<string, Meal>, skipped: string[] = []): Token[] {
  const at: Partial<Record<Meal, number>> = {};
  items.forEach((e, i) => {
    const m = meals[e.id];
    if (m && at[m] === undefined) at[m] = i;
  });
  const inserts: { pos: number; meal: Meal }[] = [];
  MEALS.forEach((meal, k) => {
    if (at[meal] !== undefined) return;
    let lo = 0,
      hi = items.length;
    for (const m of MEALS.slice(0, k)) if (at[m] !== undefined) lo = Math.max(lo, at[m]! + 1);
    for (const m of MEALS.slice(k + 1)) if (at[m] !== undefined) hi = Math.min(hi, at[m]!);
    if (hi < lo) hi = lo;
    for (const ins of inserts) lo = Math.max(lo, ins.pos);
    let pos = hi;
    for (let i = lo; i < hi; i++)
      if (minutes(items[i].time) >= EMPTY_AT[meal]) {
        pos = i;
        break;
      }
    inserts.push({ pos, meal });
  });
  const tokens: Token[] = [];
  items.forEach((entry, i) => {
    for (const s of inserts) if (s.pos === i) tokens.push({ type: "slot", meal: s.meal, skipped: skipped.includes(s.meal) });
    tokens.push({ type: "item", entry, meal: meals[entry.id] });
  });
  for (const s of inserts)
    if (s.pos >= items.length) tokens.push({ type: "slot", meal: s.meal, skipped: skipped.includes(s.meal) });
  return tokens;
}

/** Time-column words: the meal for a meal stop, else the stretch it is in, shown only where it changes. */
export function stretchLabels(tokens: Token[]): Record<string, string> {
  const out: Record<string, string> = {};
  let stretch = "",
    last = "";
  for (const t of tokens) {
    if (t.type === "slot") {
      stretch = AFTER[t.meal];
      last = t.skipped ? "" : t.meal;
      continue;
    }
    if (t.meal) {
      out[t.entry.id] = t.meal;
      stretch = AFTER[t.meal];
      last = t.meal;
      continue;
    }
    out[t.entry.id] = stretch && stretch !== last ? stretch : "";
    if (stretch) last = stretch;
  }
  return out;
}

/**
 * A stop dragged within the slotted list: it lands at `to`. Landing right under an empty slot makes it
 * that meal (a meal stop moved there changes meal). Returns the new stop order and the meal of every stop.
 */
export function dropToken(
  tokens: Token[],
  id: string,
  to: number,
  /** Nothing (a 못 간 곳) lies between it and the row above. */
  touches = true,
): { order: Entry[]; meals: Record<string, Meal> } | null {
  const from = tokens.findIndex((t) => tokenId(t) === id);
  if (from < 0 || tokens[from].type !== "item") return null;
  const next = [...tokens];
  const [moved] = next.splice(from, 1);
  const at = Math.max(0, Math.min(next.length, to));
  next.splice(at, 0, moved);
  const meals: Record<string, Meal> = {};
  for (const t of next) if (t.type === "item" && t.meal) meals[t.entry.id] = t.meal;
  const above = next[at - 1];
  if (touches && above?.type === "slot" && !above.skipped && moved.type === "item") meals[moved.entry.id] = above.meal;
  return { order: next.filter((t) => t.type === "item").map((t) => (t as { entry: Entry }).entry), meals };
}

/** Write meals onto a day's stops (and mark the day as set by hand). */
export function withMeals(day: Day, items: Entry[], meals: Record<string, Meal>, skip?: string[]): Day {
  return {
    ...day,
    mealsSet: true,
    skipMeals: skip ?? day.skipMeals ?? [],
    items: items.map((e) => {
      const meal = meals[e.id];
      if (meal) return { ...e, meal, part: undefined };
      if (e.meal) {
        const { meal: _m, ...rest } = e;
        return rest as Entry;
      }
      return e;
    }),
  };
}

/**
 * The old plan left empty "점심 · 저녁 · 휴식" rows with no place, just a wish time. Meal slots replace
 * them, so a row like that (no place, not visited, nothing written) is dropped.
 */
export function isEmptyPlaceholder(e: Entry): boolean {
  return (
    /^(점심|저녁|휴식)-\d{4}-\d{2}-\d{2}$/.test(e.anchorKey || "") &&
    /^(점심|저녁|휴식)$/.test(e.name.trim()) &&
    !e.location &&
    !e.placeId &&
    !e.visitedOn
  );
}
export function withoutPlaceholders<T extends { days: Day[] }>(trip: T): T {
  if (!trip.days.some((d) => d.items.some(isEmptyPlaceholder))) return trip;
  return { ...trip, days: trip.days.map((d) => ({ ...d, items: d.items.filter((e) => !isEmptyPlaceholder(e)) })) };
}
