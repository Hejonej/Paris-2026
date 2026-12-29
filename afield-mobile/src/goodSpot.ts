// Where a new stop fits best: the day, the part of the day and the place in the order that add the
// least way to go, at a time that suits the place and when it is open. Worked out on the phone from
// what is already saved, so it is there at once; nothing is added until the traveler says so.
import type { Entry, Trip } from "./data";
import { entryActivity, visitWindow } from "./activities";
import { km, type LatLng } from "./dayGroups";
import { flightStep } from "./flightStep";
import { isMeal } from "./mealSlots";
import { type Spot, mealTaken, spotsFor, whenChoices } from "./moveDay";
import { type PlaceHours, hoursOn, hoursProblem } from "./placeHours";
import { dayBase, localToday, minutes } from "./planner";
import { placeText } from "./placeText";
import { entryLocation } from "./routing";
import { citiesOn } from "./segments";

export type GoodSpot = {
  date: string;
  when: string;
  spot: Spot;
  /** Short facts for the traveler, most useful first. */
  reasons: string[];
  /** Lower is better, in kilometres out of the way. */
  score: number;
};
export type SpotAsk = {
  entry: Entry;
  /** The place's city; days spent elsewhere are not suggested. */
  city?: string;
  category?: string;
  where: (query: string) => LatLng | undefined;
  hours?: PlaceHours;
  dates?: string[];
  today?: string;
  /** Minutes since midnight. */
  now?: number;
};

const EVENING = /야경|야시장|나이트|night|루프탑|rooftop|재즈|jazz|공연|극장|theat|펍|\bpub\b|\bbar\b/i;
/** When a part of today is over. */
const PART_ENDS: Record<string, number> = { 아침: 660, 오전: 750, 점심: 900, 오후: 1110, 저녁: 1290, 밤: 1440 };
/** Be at the airport, not at one more sight. */
const BEFORE_FLIGHT = 120;
/** Further than this is another town: a day trip is the traveler's own idea. */
const FAR = 30;

const distanceText = (n: number) => (n < 0.05 ? "바로 옆" : n < 0.95 ? `직선 ${Math.round(n * 10) * 100 || 100}m` : `직선 ${n.toFixed(1)}km`);

/** Days still ahead (every day once the trip is over), where this place is not planned yet. */
export function openDates(trip: Trip, placeId = "", city = "", today = localToday()): string[] {
  const ahead = trip.days.filter((d) => (d.date >= today || trip.end < today) && !(placeId && d.items.some((e) => (e.placeId || e.location?.placeId) === placeId)));
  const key = city.toLowerCase();
  const here = ahead.filter((d) => !key || citiesOn(trip, d.date).some((c) => c.city.toLowerCase() === key));
  return here.map((d) => d.date);
}

/** Addresses to have on the map before comparing: the place, those days' stops and where they start and end. */
export function spotQueries(trip: Trip, query: string, dates: string[]): string[] {
  const all = dates.flatMap((date) => {
    const base = trip.planning ? dayBase(trip, trip.planning, date) : undefined;
    const items = trip.days.find((d) => d.date === date)?.items || [];
    return [...items.map((e) => entryLocation(e)?.query), base?.startsFrom?.query, base?.destination?.query];
  });
  return [...new Set([query, ...all].map((q) => q?.trim()).filter((q): q is string => !!q))];
}

/** How well this part of the day suits the kind of place, in kilometres worth going out of the way for. */
function partCost(trip: Trip, ask: SpotAsk, when: string): number {
  const kind = entryActivity(ask.entry, trip);
  const text = `${ask.entry.name} ${ask.category || ""}`;
  if (EVENING.test(text)) return when === "밤" ? 0 : when === "저녁" ? 1 : 3;
  if (kind === "meal") return when === "점심" || when === "저녁" ? 0 : when === "아침" ? 4 : 3;
  if (kind === "cafe") return when === "오전" || when === "오후" ? 0 : when === "아침" ? 0.5 : 3;
  return when === "밤" ? 3 : 0;
}

/** The best place in the order for every day and part of the day, best first. */
export function goodSpots(trip: Trip, ask: SpotAsk): GoodSpot[] {
  const { entry, where, hours } = ask;
  const today = ask.today || localToday();
  const clockNow = new Date();
  const now = ask.now ?? clockNow.getHours() * 60 + clockNow.getMinutes();
  const dates = ask.dates || openDates(trip, entry.placeId, ask.city, today);
  const here = where(entryLocation(entry)?.query.trim() || "");
  const window = visitWindow(entry.name, ask.category);
  const placeId = entry.placeId || entry.location?.placeId;
  const counts = new Map(dates.map((d) => [d, (trip.days.find((x) => x.date === d)?.items || []).filter((e) => !flightStep(e, trip)).length]));
  const fewest = Math.min(...counts.values());
  const quietest = [...counts.values()].filter((n) => n === fewest).length === 1;
  const out: GoodSpot[] = [];
  dates.forEach((date, dayIndex) => {
    const base = trip.planning ? dayBase(trip, trip.planning, date) : undefined;
    const day = hours && hoursOn(hours, date);
    if (day?.kind === "closed") return;
    for (const when of whenChoices(trip, date, entry)) {
      if (mealTaken(trip, entry.id, date, when) || (date === today && PART_ENDS[when] <= now)) continue;
      if (day && hoursProblem(day, when)) continue;
      let best: GoodSpot | undefined;
      for (const spot of spotsFor(trip, date, entry, when)) {
        const items = spot.day.items;
        const at = items.findIndex((e) => e.id === entry.id);
        // A second visit right before or after the first is no second visit.
        if (placeId && [items[at - 1], items[at + 1]].some((e) => (e?.placeId || e?.location?.placeId) === placeId)) continue;
        const t = minutes(items[at].time);
        const [before, after] = [items[at - 1], items[at + 1]];
        const leaving = (e?: Entry) => !!e && !!flightStep(e, trip)?.leaving;
        const landing = (e?: Entry) => !!e && !!flightStep(e, trip) && !leaving(e);
        // In the air, before landing, or with a plane to catch.
        if (leaving(before) || landing(after) || (leaving(after) && minutes(after.time) - t < BEFORE_FLIGHT)) continue;
        // Behind a stop already done, or gone by.
        if (date === today && (items.slice(at + 1).some((e) => e.visitedOn) || (after && minutes(after.time) <= now))) continue;
        if (window && (t < window[0] || t >= window[1])) continue;
        const near = (list: Entry[], lodging?: { name: string; query: string }) => {
          for (const e of list) {
            const p = where(entryLocation(e)?.query.trim() || "");
            if (p) return { p, name: `‘${placeText(flightStep(e, trip)?.airport || e.name)}’` };
          }
          const p = lodging && where(lodging.query.trim());
          return p ? { p, name: "숙소" } : undefined;
        };
        const a = near(items.slice(0, at).reverse(), base?.startsFrom);
        const b = near(items.slice(at + 1), base?.destination);
        let detour = NaN;
        if (here && (a || b)) detour = a && b ? km(a.p, here) + km(here, b.p) - km(a.p, b.p) : km((a || b)!.p, here);
        if (detour > FAR) continue;
        const gap = before && after ? minutes(after.time) - minutes(before.time) : Infinity;
        const openThen = !day || day.kind !== "open" || day.spans.some((s) => s.open <= t && t + 30 <= s.close);
        const score =
          (Number.isFinite(detour) ? detour : items.length > 1 ? 4 : 2) +
          partCost(trip, ask, when) +
          (gap < 90 ? 1.5 : 0) +
          (openThen ? 0 : 1.5) +
          counts.get(date)! * 0.25 +
          dayIndex * 0.05;
        if (best && best.score <= score) continue;
        const reasons: string[] = [];
        const close = here && [a, b].filter((x) => !!x).sort((x, y) => km(x!.p, here) - km(y!.p, here))[0];
        if (close) reasons.push(`${close.name}에서 ${distanceText(km(close.p, here))}`);
        if (isMeal(when)) reasons.push(`${when} 자리가 비어 있어요`);
        if (day?.kind === "open") reasons.push(`영업 ${day.text}${day.holidayUnsure ? " (연휴라 확인 필요)" : ""}`);
        else if (day?.kind === "allday") reasons.push("24시간 열어요");
        if (!counts.get(date)) reasons.push("일정이 비어 있는 날이에요");
        else if (dates.length > 1 && quietest && counts.get(date) === fewest) reasons.push("일정이 가장 여유로운 날이에요");
        best = { date, when, spot, reasons: reasons.slice(0, 2), score };
      }
      if (best) out.push(best);
    }
  });
  return out.sort((x, y) => x.score - y.score);
}

/** A short list worth choosing from: the best one, then other days before other times of the same day. */
export function topSpots(all: GoodSpot[], count = 3): GoodSpot[] {
  const top: GoodSpot[] = [];
  for (const s of all) if (top.length < count && !top.some((x) => x.date === s.date)) top.push(s);
  for (const s of all) if (top.length < count && !top.includes(s)) top.push(s);
  return top.sort((a, b) => a.score - b.score);
}
