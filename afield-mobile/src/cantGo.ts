// "못 가게 됐어요": what to do when one stop falls through. Every option is worked out here from the
// saved places and the schedule, and nothing is saved until the traveler confirms it.
// Opening hours are shown next to each option by the screen (placeHoursUI); they do not change the options here.
import type { Day, Entry, ImportedPlace, MoveHistory, Trip } from "./data";
import { tripPlaces } from "./data";
import { entryActivity, visitWindow } from "./activities";
import { pinnedTime } from "./dayReorder";
import { samePlace } from "./duplicates";
import { formatMinutes } from "./duration";
import { flightStep } from "./flightStep";
import { type Meal, dayMeals } from "./mealSlots";
import { clock, dayBase, localToday, minutes, planningModes } from "./planner";
import { type ChapterId, chapterLabel, guessChapters, kindsInOrder } from "./placeBook";
import { byPriority, recommendedTimes } from "./recommended";
import { entryLocation, legKey } from "./routing";
import { citiesOn } from "./segments";
import { placeCity } from "./tripCity";
import { partOfDay, whenLabel } from "./timeOfDay";
import { reservedMinutes } from "./visitTiming";
import { placeText } from "./placeText";

export type LatLng = { lat: number; lng: number };
type Where = (query: string) => LatLng | undefined;
export type Leg = { from: string; to: string; mode: "walking" | "transit" | "driving" };
export type CantGoOption = {
  id: string;
  kind: "swap" | "move" | "drop";
  title: string;
  detail: string;
  /** The saved place offered instead (swap). */
  place?: { name: string; query: string; googlePlaceId?: string };
  days: Day[];
  /** Goes back to 가고 싶은 곳. */
  returned: Entry[];
  moved?: MoveHistory;
  summary: { out: string[]; in: string[]; change: string[] };
  /** The day's moves around the stop, before and after, for comparing travel time. */
  legs: { before: Leg[]; after: Leg[] };
};

const MAX_SWAPS = 3;
const MAX_DETOUR_KM = 5;
const LONG_WALK_KM = 2.5;

export function km(a?: LatLng, b?: LatLng): number {
  if (!a || !b) return NaN;
  const rad = (n: number) => (n * Math.PI) / 180;
  const q =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(q));
}
const kmText = (n: number) => (n < 0.975 ? `${Math.max(50, Math.round(n * 20) * 50)}m` : `${n.toFixed(1)}km`);
const md = (d: string) => `${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일`;
const norm = (q = "") => q.trim().toLowerCase().replace(/\s+/g, " ");
const kindOf = (trip: Trip) => (e: Entry) =>
  flightStep(e, trip) ? ("flight" as const) : entryActivity(e, trip);

/**
 * Checking in or out, or the hotel itself. Something done at the hotel (요가, 샤워, 조식) is tagged 숙소
 * too because its name says 호텔, but it can be skipped like any other stop.
 */
function isStayStop(trip: Trip, entry: Entry): boolean {
  if (/체크 ?인|체크 ?아웃|check.?in|check.?out/i.test(entry.name)) return true;
  return !!trip.planning?.stays?.some((s) => norm(s.name) === norm(entry.name));
}

/** Goes back to 가고 싶은 곳 when it leaves the day. Bookings, and things done at the hotel, are not places to keep. */
function keepsPlace(trip: Trip, entry: Entry): boolean {
  if (entry.anchorKey) return false;
  if (kindOf(trip)(entry) !== "stay") return true;
  const id = entry.placeId || entry.location?.placeId;
  return tripPlaces(trip).some((p) => p.id === id && norm(p.name) === norm(entry.name));
}

/** Stops that can fall through: today or later, not done yet, and not a flight, a check-in or a move. */
export function canFallThrough(trip: Trip, date: string, entry: Entry, today = localToday()): boolean {
  return (
    date >= today &&
    !entry.visitedOn &&
    !/^(flight|in|out|stay)-/.test(entry.anchorKey || "") &&
    !["flight", "transport"].includes(kindOf(trip)(entry)) &&
    !isStayStop(trip, entry) &&
    !trip.journal?.some((r) => r.entryId === entry.id)
  );
}

export function kindsOf(trip: Trip, entry: Entry): ChapterId[] {
  const id = entry.placeId || entry.location?.placeId;
  const p = tripPlaces(trip).find((x) => x.id === id);
  return p ? chaptersOf(p) : guessChapters({ name: entry.name, category: entry.customTag });
}
const chaptersOf = (p: { name: string; category?: string; description?: string } | ImportedPlace) =>
  kindsInOrder(
    p.name,
    guessChapters({ name: p.name, category: p.category, description: p.description, note: "note" in p ? p.note : "" }),
  );

/** Saved places of that day's city that are not in the schedule: the ones that could stand in. */
export function standIns(trip: Trip, date: string, entry: Entry): ImportedPlace[] {
  const cities = new Set(citiesOn(trip, date).map((c) => c.city));
  const used = trip.days.flatMap((d) => d.items);
  const usedIds = new Set(used.map((e) => e.placeId || e.location?.placeId).filter(Boolean));
  const usedQueries = new Set(used.map((e) => norm(entryLocation(e)?.query)).filter(Boolean));
  const window = minutes(entry.time);
  const meal = dayMealOf(trip, date, entry);
  const scheduled = (trip.importedPlaces || []).filter((p) => usedIds.has(p.id));
  const out: ImportedPlace[] = [];
  for (const id of trip.candidates) {
    const p = trip.importedPlaces?.find((x) => x.id === id);
    if (!p || p.matchStatus !== "confirmed" || !p.query.trim()) continue;
    if (usedIds.has(p.id) || usedQueries.has(norm(p.query))) continue;
    if ([...scheduled, ...out].some((x) => samePlace(x, p))) continue;
    const city = placeCity(trip, p);
    if (city && !cities.has(city)) continue;
    const kinds = chaptersOf(p);
    if (kinds[0] === "stay") continue;
    const w = visitWindow(p.name, p.category);
    if (w && (window < w[0] || window >= w[1])) continue;
    // A meal is only replaced by somewhere to eat; a sight is not replaced by a restaurant.
    const eats = kinds.includes("meal") || (meal === "아침" && kinds.some((k) => k === "cafe" || k === "bakery"));
    if (meal ? !eats : kinds[0] === "meal") continue;
    out.push(p);
  }
  return out;
}

function dayMealOf(trip: Trip, date: string, entry: Entry): Meal | undefined {
  const day = trip.days.find((d) => d.date === date);
  return day && dayMeals(day, day.items, kindOf(trip))[entry.id];
}

/**
 * The stops after a dropped one come forward into its time, up to the first that must keep its own:
 * a booking, a flight, a meal, or a place that suits only certain hours. A dropped meal leaves its
 * slot open instead, so another one can go in.
 */
function closeGap(trip: Trip, day: Day, index: number): { items: Entry[]; count: number; by: number } {
  const items = day.items.filter((_, i) => i !== index);
  const lost = day.items[index];
  const meals = dayMeals(day, day.items, kindOf(trip));
  const next = items[index];
  const by = next ? minutes(next.time) - minutes(lost.time) : 0;
  if (meals[lost.id] || pinnedTime(trip, day.date, lost) || !(by > 0)) return { items, count: 0, by: 0 };
  let count = 0;
  for (let i = index; i < items.length; i++) {
    const e = items[i];
    const at = minutes(e.time) - by;
    const w = visitWindow(e.name);
    if (e.anchorKey || e.visitedOn || e.part || meals[e.id] || pinnedTime(trip, day.date, e) || (w && at < w[0])) break;
    const before = items[i - 1];
    if (before && at < minutes(before.time) + reservedMinutes(before, trip, day.date)) break;
    items[i] = { ...e, time: clock(at) };
    count++;
  }
  return { items, count, by: count ? by : 0 };
}

/** The day the stop fits best: same city, nearest to that day's stops, a similar part of the day free. */
function bestOtherDay(trip: Trip, date: string, entry: Entry, where: Where) {
  const query = entryLocation(entry)?.query || "";
  const here = where(query);
  const place = trip.importedPlaces?.find((p) => p.id === (entry.placeId || entry.location?.placeId));
  const city = (place && placeCity(trip, place)) || citiesOn(trip, date)[0]?.city;
  const meal = dayMealOf(trip, date, entry);
  const w = visitWindow(entry.name, place?.category);
  const wish = minutes(entry.time);
  let best: { date: string; time: string; near: number; score: number } | undefined;
  for (const d of trip.days) {
    if (d.date <= date) continue;
    if (!citiesOn(trip, d.date).some((c) => c.city === city)) continue;
    if (meal && Object.values(dayMeals(d, d.items, kindOf(trip))).includes(meal)) continue;
    const base = trip.planning ? dayBase(trip, trip.planning, d.date) : undefined;
    const lo = Math.max(base?.start ?? 9 * 60, w?.[0] ?? 0);
    const hi = Math.min(base?.end ?? 21 * 60, w?.[1] ?? 1440);
    const busy = [
      ...d.items.map((e) => ({ at: minutes(e.time), len: reservedMinutes(e, trip, d.date) })),
      ...(base?.anchors || []).filter((a) => a.kind !== "meal" && a.kind !== "rest").map((a) => ({ at: minutes(a.time), len: a.duration })),
    ];
    let time = NaN;
    for (let off = 0; off <= 180 && !Number.isFinite(time); off += 15)
      for (const t of off ? [wish + off, wish - off] : [wish])
        if (t >= lo && t < hi && !busy.some((b) => t === b.at || (t > b.at - 30 && t < b.at + Math.max(b.len, 30)))) {
          time = t;
          break;
        }
    if (!Number.isFinite(time)) continue;
    const gaps = d.items.map((e) => km(here, where(entryLocation(e)?.query || ""))).filter(Number.isFinite);
    const near = gaps.length ? Math.min(...gaps) : NaN;
    const score = (Number.isFinite(near) ? near : 4) + d.items.length * 0.2;
    if (!best || score < best.score) best = { date: d.date, time: clock(time), near, score };
  }
  return best;
}

function legsAround(trip: Trip, date: string, items: Entry[], from: number, to: number, where: Where): Leg[] {
  const day = trip.days.find((d) => d.date === date)!;
  const base = trip.planning ? dayBase(trip, trip.planning, date) : undefined;
  const at = (i: number) => (i < 0 ? base?.origin?.query : i >= items.length ? base?.destination?.query : entryLocation(items[i])?.query);
  const id = (i: number) => (i < 0 ? "origin" : i >= items.length ? "destination" : items[i].id);
  const legs: Leg[] = [];
  for (let i = from; i < to; i++) {
    const a = at(i),
      b = at(i + 1);
    if (!a || !b || norm(a) === norm(b)) continue;
    legs.push({ from: a, to: b, mode: day.travelModes?.[legKey(id(i), id(i + 1))] || modeFor(trip, km(where(a), where(b))) });
  }
  return legs;
}
function modeFor(trip: Trip, distance: number): Leg["mode"] {
  const modes = planningModes(trip.planning);
  const walk = !(distance > LONG_WALK_KM) && modes.includes("walking");
  return walk ? "walking" : modes.find((m) => m !== "walking") || "walking";
}

/**
 * "건너뛰기" on the home screen: takes one stop off today and leaves every other time as it is, since the
 * skipped time has usually passed already. Undefined for a booking, which goes through 못 가게 됐어요 instead.
 */
export function skipStop(trip: Trip, date: string, entryId: string, today = localToday()): { days: Day[]; returned: Entry[] } | undefined {
  const entry = trip.days.find((d) => d.date === date)?.items.find((e) => e.id === entryId);
  if (!entry || !canFallThrough(trip, date, entry, today) || pinnedTime(trip, date, entry)) return undefined;
  return {
    days: trip.days.map((d) => (d.date === date ? { ...d, items: d.items.filter((e) => e.id !== entryId) } : d)),
    returned: keepsPlace(trip, entry) ? [entry] : [],
  };
}

/** Everything that could be done about one stop, best first. `where` gives coordinates once looked up. */
export function cantGoOptions(
  trip: Trip,
  date: string,
  entryId: string,
  where: Where = () => undefined,
  today = localToday(),
  now = Date.now(),
): CantGoOption[] {
  const day = trip.days.find((d) => d.date === date);
  const index = day?.items.findIndex((e) => e.id === entryId) ?? -1;
  if (!day || index < 0 || !canFallThrough(trip, date, day.items[index], today)) return [];
  const lost = day.items[index];
  const name = placeText(lost.name);
  const booked = pinnedTime(trip, date, lost);
  const meal = dayMealOf(trip, date, lost);
  const query = entryLocation(lost)?.query || "";
  const point = (e?: Entry) => (e ? where(entryLocation(e)?.query || "") : undefined);
  const before = legsAround(trip, date, day.items, index - 1, index + 1, where);
  const keeps = keepsPlace(trip, lost);
  const outText = keeps ? `${name} · 가고 싶은 곳에 남겨 둬요` : name;
  const daysWith = (items: Entry[], legs?: Record<string, Leg["mode"]>) =>
    trip.days.map((d) => (d.date === date ? { ...d, items, travelModes: { ...d.travelModes, ...legs } } : d));

  const swaps = standIns(trip, date, lost)
    .map((p) => {
      const at = where(p.query);
      const [a, b] = [point(day.items[index - 1]), point(day.items[index + 1])];
      const direct = km(a, b);
      // How far out of the way it is between the stops on either side.
      const detour = a && b ? km(a, at) + km(at, b) - direct : a || b ? km(a || b, at) : km(where(query), at);
      const same = chaptersOf(p).some((k) => k !== "etc" && kindsOf(trip, lost).includes(k));
      return { p, detour, same, away: km(where(query), at) };
    })
    .filter((x) => !(x.detour > MAX_DETOUR_KM) && (Number.isFinite(x.detour) || (x.same && !!placeCity(trip, x.p))));
  const rank = byPriority(trip);
  const score = (x: (typeof swaps)[number]) => (Number.isFinite(x.detour) ? x.detour : 50) + (x.same ? 0 : 1.5);
  // Places within the same half kilometre: 꼭 가기 and often recommended ones first.
  swaps.sort((x, y) => Math.round(score(x) * 2) - Math.round(score(y) * 2) || rank(x.p.id, y.p.id) || score(x) - score(y));

  const options: CantGoOption[] = swaps.slice(0, MAX_SWAPS).map(({ p, away }) => {
    const entry: Entry = {
      id: `swap-${now}-${p.id}`.slice(0, 200),
      placeId: p.id,
      name: p.name,
      time: lost.time,
      location: { label: p.name, query: p.query, description: p.description, placeId: p.id },
      ...(lost.meal ? { meal: lost.meal } : {}),
      ...(lost.part ? { part: lost.part } : {}),
    };
    const items = day.items.map((e, i) => (i === index ? entry : e));
    const after = legsAround(trip, date, items, index - 1, index + 1, where);
    const kinds = chaptersOf(p);
    const times = recommendedTimes(trip, p.id);
    return {
      id: `swap:${p.id}`,
      kind: "swap",
      title: `대신 ${placeText(p.name)} 가기`,
      detail: [
        kinds[0] !== "etc" && chapterLabel(kinds[0]),
        Number.isFinite(away) ? `원래 곳에서 직선 ${kmText(away)}` : "거리 미확인",
        times && `추천 ${times}번`,
      ]
        .filter(Boolean)
        .join(" · "),
      place: { name: p.name, query: p.query, googlePlaceId: p.googlePlaceId },
      days: daysWith(items, modesFor(items, index, after)),
      returned: [lost],
      summary: { out: [outText], in: [`${placeText(p.name)} · ${meal || partOfDay(lost.time)}`], change: [] },
      legs: { before, after },
    };
  });

  const gap = closeGap(trip, day, index);
  const dropLegs = legsAround(trip, date, gap.items, index - 1, index, where);
  const dropModes = modesFor(gap.items, index - 1, dropLegs);
  const pulled = gap.count ? [`뒤 일정 ${gap.count}곳 · ${formatMinutes(gap.by)} 앞당김`] : [];
  const other = booked || lost.anchorKey ? undefined : bestOtherDay(trip, date, lost, where);
  if (other) {
    const { meal: _meal, part: _part, ...rest } = lost;
    const moved: Entry = { ...rest, ...(meal && lost.meal ? { meal: lost.meal } : {}), time: other.time };
    const days = daysWith(gap.items, dropModes).map((d) =>
      d.date === other.date ? { ...d, items: [...d.items, moved].sort((a, b) => a.time.localeCompare(b.time)) } : d,
    );
    const target = days.find((d) => d.date === other.date)!;
    const when = whenLabel(trip, other.date, moved);
    options.push({
      id: `move:${other.date}`,
      kind: "move",
      title: `${md(other.date)}로 옮기기`,
      detail: Number.isFinite(other.near) ? `그날 일정에서 직선 ${kmText(other.near)} · ${when}` : `그날 일정 ${target.items.length - 1}곳 · ${when}`,
      days,
      returned: [],
      moved: {
        id: `cantgo-${now}`,
        createdAt: new Date(now).toISOString(),
        changes: [{ entryId: lost.id, name: lost.name, fromDate: date, fromTime: lost.time, toDate: other.date, toTime: other.time }].map(
          (c) => ({ ...c, name: c.name.slice(0, 300) }),
        ),
      },
      summary: { out: [], in: [], change: [`${name} · ${md(date)} → ${md(other.date)} ${when}`, ...pulled] },
      legs: { before, after: dropLegs },
    });
  }
  options.push({
    id: "drop",
    kind: "drop",
    title: gap.count ? "빼고 뒤 일정 앞당기기" : "이 일정만 빼기",
    detail: gap.count
      ? `${placeText(gap.items[index].name)}부터 ${formatMinutes(gap.by)} 일찍`
      : meal
        ? `${meal} 자리는 비워 둬요`
        : "나머지 일정은 그대로예요",
    days: daysWith(gap.items, dropModes),
    returned: keeps ? [lost] : [],
    summary: { out: [outText], in: [], change: pulled },
    legs: { before, after: dropLegs },
  });
  return options;

  /** Travel modes for the new moves, so the schedule opens on the way the summary was worked out. */
  function modesFor(items: Entry[], from: number, legs: Leg[]) {
    const out: Record<string, Leg["mode"]> = {};
    for (const i of [from - 1, from, from + 1]) {
      const a = items[i],
        b = items[i + 1];
      if (!a || !b) continue;
      const leg = legs.find((l) => l.from === entryLocation(a)?.query && l.to === entryLocation(b)?.query);
      if (leg) out[legKey(a.id, b.id)] = leg.mode;
    }
    return out;
  }
}
