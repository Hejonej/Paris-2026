// Why saved places did not make it into a plan. Every reason is worked out here from the finished
// plan (its free time, bookings and looked-up travel times), never taken from what the AI says.
// Opening hours are at hand only while a plan is made (they are not saved), so a place left out because
// of them is marked then (markHours) and the mark is read back here.
import type { Trip } from "./data";
import {
  DAY_VISIT_CAP,
  PACE_VISITS,
  clock,
  dayBase,
  localToday,
  minutes,
  planningModes,
  readyPlaces,
  type PlanDraft,
  type PlanRow,
  type PlanningConditions,
} from "./planner";
import { inferActivity, visitWindow } from "./activities";
import { cityOfPlace, datesMatchCity } from "./planBatches";
import { cityName } from "./segments";
import { assessRoute, type RouteContext, type RouteFact } from "./routeFacts";
import { byPriority } from "./recommended";
import { entryLocation } from "./routing";
import { formatMinutes } from "./duration";
import { reservedMinutes } from "./visitTiming";
import { hasHours, hoursOf, shutAt } from "./openHours";
import { hoursOn } from "./placeHours";

export const LEFT_CODES = [
  "time",
  "booking",
  "route",
  "routeUnknown",
  "meal",
  "window",
  "city",
  "hours",
  "pace",
  "open",
  "removed",
] as const;
export type LeftCode = (typeof LEFT_CODES)[number];
export type LeftOut = { id: string; code: LeftCode; reason: string };
/** Kept on the trip once a plan is applied, for the 가고 싶은 곳 tab. */
export type LeftOutRecord = { at: string; start: string; end: string; items: LeftOut[] };

/** `label` heads a group; `short` follows a place in a list. */
export const LEFT_TEXT: Record<LeftCode, { label: string; short: string }> = {
  time: { label: "시간이 부족해요", short: "시간 부족" },
  booking: { label: "예약·기존 일정과 겹쳐요", short: "예약·일정과 겹침" },
  route: { label: "동선에서 멀어요", short: "동선에서 멂" },
  routeUnknown: { label: "이동 시간을 확인하지 못했어요", short: "이동 시간 미확인" },
  meal: { label: "식사 자리가 다 찼어요", short: "식사 자리 없음" },
  window: { label: "어울리는 시간대가 찼어요", short: "시간대 다 참" },
  city: { label: "그 도시에 있는 날이 없어요", short: "머무는 날 없음" },
  hours: { label: "쉬는 날이거나 문 여는 시간과 안 맞아요", short: "휴무·영업시간" },
  pace: { label: "여행 속도만큼 다 찼어요", short: "하루 곳 수 다 참" },
  open: { label: "빈 시간은 있지만 넣지 않았어요", short: "AI가 안 고름" },
  removed: { label: "직접 뺐어요", short: "직접 뺌" },
};

const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
const STEP = 5;
const FAR_MINUTES = 30;
type Busy = { time: number; duration: number; booked: boolean };
type Stop = { time: number; duration: number; query: string };

export function explainLeftOut(
  trip: Trip,
  draft: Pick<PlanDraft, "rows" | "unplaced" | "routeContext" | "issues">,
  /** Rows the traveler keeps; the proposal's other rows were unticked by hand. */
  selected?: string[],
): LeftOut[] {
  const c = trip.planning;
  if (!c) return [];
  const rows = selected ? draft.rows.filter((r) => selected.includes(r.id)) : draft.rows;
  const kept = new Set(rows.map((r) => r.placeId));
  const unticked = draft.rows.filter((r) => r.placeId && !kept.has(r.placeId));
  const facts = draft.routeContext;
  const modes = planningModes(c);

  // assessRoute scans every fact; with thousands of them, look only at the pair in question.
  const pairs = new Map<string, RouteFact[]>();
  for (const r of facts?.routes || []) {
    const k = `${r.from}\n${r.to}`;
    pairs.get(k)?.push(r) || pairs.set(k, [r]);
  }
  const trips = new Map<string, { minutes: number; known: boolean; guessed: boolean }>();
  const travel = (from: string, to: string) => {
    const k = `${from}\n${to}`;
    let v = trips.get(k);
    if (!v) {
      const a = assessRoute({ ...(facts as RouteContext), routes: pairs.get(k) || [] }, from, to, modes);
      v = { minutes: a.minutes, known: a.kind !== "missing", guessed: a.kind === "pending" };
      trips.set(k, v);
    }
    return v;
  };

  const days = trip.days
    .filter((d) => d.date >= localToday() && d.date >= (c.rangeStart || trip.start) && d.date <= (c.rangeEnd || trip.end))
    .map((d) => {
      const base = dayBase(trip, c, d.date, facts);
      const plan = rows.filter((r) => r.date === d.date);
      const taken = new Set(plan.map((r) => r.time));
      const soft = base.anchors.filter((a) => a.kind === "meal" || a.kind === "rest");
      const firm = base.anchors.filter((a) => !soft.includes(a));
      const blocks: Busy[] = [
        ...d.items.map((e) => ({ time: minutes(e.time), duration: reservedMinutes(e, trip, d.date), booked: true })),
        ...firm.map((a) => ({ time: minutes(a.time), duration: a.duration, booked: true })),
        ...plan.map((r) => ({ time: minutes(r.time), duration: r.duration, booked: false })),
      ].filter((b) => Number.isFinite(b.time));
      const stops: Stop[] = [
        ...d.items.map((e) => ({ time: minutes(e.time), duration: reservedMinutes(e, trip, d.date), query: entryLocation(e)?.query || "" })),
        ...firm.map((a) => ({ time: minutes(a.time), duration: a.duration, query: a.query || "" })),
        ...plan.map((r) => ({ time: minutes(r.time), duration: r.duration, query: r.query || "" })),
      ]
        .filter((s) => s.query && Number.isFinite(s.time))
        .sort((a, b) => a.time - b.time);
      if (base.origin) stops.unshift({ time: base.start, duration: 0, query: base.origin.query });
      if (base.destination) stops.push({ time: base.end, duration: 0, query: base.destination.query });
      const visits =
        plan.length +
        d.items.filter((e) => !e.anchorKey && !["stay", "transport"].includes(e.tag || inferActivity(e.name))).length;
      const freeSoft = soft.filter((a) => !taken.has(a.time)).map((a) => ({ time: minutes(a.time), kind: a.kind }));
      return { date: d.date, base, blocks, stops, visits, soft: soft.map((a) => minutes(a.time)), freeSoft, meals: soft.filter((a) => a.kind === "meal").length };
    });

  const hit = (t: number, b: { time: number; duration: number }) =>
    t === b.time || (t < b.time + b.duration + c.buffer && b.time - c.buffer < t);
  const failedPieces = draft.issues.some((i) => /구간은 AI 응답을 받지 못해/.test(i));

  const why = (id: string, name: string, category: string, query: string): LeftOut => {
    const say = (code: LeftCode, reason: string): LeftOut => ({ id, code, reason });
    const city = cityOfPlace(trip, id);
    const mine = days.filter((d) => datesMatchCity(trip, [d.date], city));
    if (!mine.length)
      return say("city", city ? `이번 기간에 ${cityName(city)}에 머무는 날이 없어요.` : "이번 기간에 앞으로 남은 날이 없어요.");
    const where = city ? `${cityName(city)} ${mine.length}일` : `${mine.length}일`;
    const known = hoursOf(trip, id);
    if (known?.business === "CLOSED_PERMANENTLY") return say("hours", "구글 지도에 폐업한 곳으로 나와요.");
    if (known && mine.every((d) => hoursOn(known, d.date).kind === "closed"))
      return say("hours", `${where} 모두 쉬는 날이에요.`);
    let shut = false; // it would fit, were it open
    const tag = inferActivity(name, category);
    const window = visitWindow(name, category);
    let slots = 0; // times that suit the place at all
    let notBooked = 0; // of those, not taken by bookings or the existing schedule
    let free: { date: string; t: number } | undefined;
    let spare: { date: string; t: number; visits: number } | undefined; // free time on a day that has enough
    let short: { need: number; have: number; date: string; guessed: boolean } | undefined;
    let unknown = false;
    for (const d of mine) {
      if (d.base.hardIssues.length) continue;
      const times =
        tag === "meal"
          ? d.soft.length
            ? d.base.anchors.filter((a) => a.kind === "meal").map((a) => minutes(a.time))
            : []
          : Array.from({ length: Math.max(0, Math.ceil((d.base.end - d.base.start) / STEP)) }, (_, i) => Math.ceil(d.base.start / STEP) * STEP + i * STEP);
      for (const t of times) {
        if (t < d.base.start || t >= d.base.end) continue;
        if (window && (t < window[0] || t >= window[1])) continue;
        slots++;
        if (d.blocks.some((b) => b.booked && hit(t, b))) continue;
        notBooked++;
        if (d.visits >= DAY_VISIT_CAP || d.blocks.some((b) => !b.booked && hit(t, b))) continue;
        // Meal and rest markers keep their spot unless the place takes it over exactly.
        const onMarker = d.freeSoft.some((m) => m.time === t);
        if (d.soft.some((m) => (m === t ? !onMarker : hit(t, { time: m, duration: 0 })))) continue;
        if (facts) {
          const before = d.stops.filter((s) => s.time <= t).at(-1);
          const after = d.stops.find((s) => s.time > t);
          let ok = true;
          for (const [from, to, have] of [
            before && [before.query, query, t - before.time - before.duration],
            after && [query, after.query, after.time - t],
          ].filter(Boolean) as [string, string, number][]) {
            const go = travel(from, to);
            if (!go.known) {
              unknown = true;
              ok = false;
            } else if (have < go.minutes + c.buffer) {
              ok = false;
              const s = { need: go.minutes, have, date: d.date, guessed: go.guessed };
              if (!short || s.need - s.have < short.need - short.have) short = s;
            }
          }
          if (!ok) continue;
        }
        if (shutAt(trip, id, d.date, t)) {
          shut = true;
          continue;
        }
        if (d.visits >= PACE_VISITS[c.pace]) spare ??= { date: d.date, t, visits: d.visits };
        else free ??= { date: d.date, t };
      }
      if (free) break;
    }
    if (free)
      return say(
        "open",
        `${md(free.date)} ${clock(free.t)}쯤 빈 시간이 있어요. ${
          failedPieces ? "AI 답을 받지 못한 날이 있어 빠졌을 수 있어요." : "AI가 다른 곳을 먼저 골랐어요."
        }${facts ? "" : " 이동 시간은 확인하지 못했어요."}`,
      );
    if (spare)
      return say(
        "pace",
        `${md(spare.date)}에 틈은 있지만 그날 ${spare.visits}곳이 이미 있어요. 지금 여행 속도는 하루 ${PACE_VISITS[c.pace]}곳이에요.`,
      );
    if (shut) return say("hours", "빈 시간은 있지만 그때는 문을 열지 않아요.");
    if (short)
      // A short hop that does not fit means the day is packed; a long one means the place is out of the way.
      return say(
        short.need > FAR_MINUTES ? "route" : "time",
        `${md(short.date)} 빈틈 ${formatMinutes(Math.max(0, short.have))}, 필요한 시간 ${formatMinutes(short.need + c.buffer)}(이동 ${short.guessed ? "약 " : ""}${formatMinutes(short.need)}${c.buffer ? ` + 여유 ${formatMinutes(c.buffer)}` : ""})`,
      );
    if (unknown) return say("routeUnknown", "빈 시간은 있지만 앞뒤 장소에서 가는 시간을 조회하지 못했어요.");
    const plannedMeals = mine.reduce((n, d) => n + d.meals, 0);
    if (tag === "meal" && notBooked)
      return say("meal", `식당은 점심·저녁에만 넣어요. ${where}의 식사 자리 ${plannedMeals}개가 다른 곳으로 찼어요.`);
    if (tag === "meal" && !slots)
      return say("booking", `${where}의 점심·저녁 시간이 항공편·예약·기존 일정과 겹쳐요.`);
    if (!slots && !window) return say("booking", `${where}에 항공편·숙소·예약을 빼고 남는 활동 시간이 없어요.`);
    if (slots && !notBooked)
      return say("booking", `${where} 모두 갈 수 있는 시간이 예약이나 이미 있는 일정과 겹쳐요.`);
    if (window)
      return say(
        "window",
        `${window[0] >= 17 * 60 ? "펍·바는 저녁 5시 이후" : "브런치·아침 식사는 오후 1시 반 전"}에만 넣어요. ${where}의 그 시간대가 ${slots ? "다른 일정으로 찼어요." : "하루 활동 시간 밖이에요."}`,
      );
    const placed = mine.reduce((n, d) => n + d.visits, 0);
    return say("time", `${where}이 ${placed}곳으로 차서 ${c.buffer ? `앞뒤 여유 ${formatMinutes(c.buffer)}을 두고 ` : ""}들어갈 틈이 없어요.`);
  };

  const places = new Map(readyPlaces(trip).map((p) => [p.id, p]));
  return [
    ...draft.unplaced.map((u) => {
      if (u.hours && !hasHours(trip)) return { id: u.id, code: "hours" as const, reason: u.hours };
      if (u.reason.startsWith("대화에서")) return { id: u.id, code: "removed" as const, reason: u.reason };
      const p = places.get(u.id);
      return why(u.id, p?.name || u.name, p?.category || "", p?.query || "");
    }),
    ...unticked.map((r: PlanRow) => ({ id: r.placeId!, code: "removed" as const, reason: "제안에서 체크를 풀어 뺐어요." })),
  ].sort((a, b) => byPriority(trip)(a.id, b.id));
}

/** Keeps on the draft which places are out because of their opening hours, while those are at hand. */
export function markHours(trip: Trip, draft: PlanDraft): PlanDraft {
  if (!hasHours(trip) || !draft.unplaced.length) return draft;
  const why = new Map(explainLeftOut(trip, draft).filter((i) => i.code === "hours").map((i) => [i.id, i.reason]));
  return { ...draft, unplaced: draft.unplaced.map((u) => (why.has(u.id) ? { ...u, hours: why.get(u.id) } : u)) };
}

export function groupLeftOut(items: LeftOut[]) {
  return LEFT_CODES.map((code) => ({ code, items: items.filter((i) => i.code === code) }))
    .filter((g) => g.items.length)
    .sort((a, b) => Number(a.code === "removed") - Number(b.code === "removed") || b.items.length - a.items.length);
}

/** After applying: reasons for this plan's places; earlier reasons stay for places it did not cover. */
export function recordLeftOut(before: Trip, after: Trip, selected: string[]): Trip {
  const c = before.planning;
  if (!before.planDraft || !c) return after;
  const items = explainLeftOut(before, before.planDraft, selected);
  const covered = new Set([...c.selectedIds, ...items.map((i) => i.id)]);
  const record: LeftOutRecord = {
    at: new Date().toISOString(),
    start: c.rangeStart || before.start,
    end: c.rangeEnd || before.end,
    items: [...items, ...(before.leftOut?.items || []).filter((i) => !covered.has(i.id))],
  };
  return { ...after, leftOut: record };
}
export function validLeftOut(v: unknown): v is LeftOutRecord {
  const r = v as LeftOutRecord;
  return (
    !!r &&
    [r.at, r.start, r.end].every((x) => typeof x === "string") &&
    Array.isArray(r.items) &&
    r.items.every((i) => i && typeof i.id === "string" && typeof i.reason === "string" && typeof i.code === "string")
  );
}
/** Reasons still worth showing: saved places that are not in the schedule. */
export function openLeftOut(trip?: Trip): LeftOut[] {
  if (!trip?.leftOut) return [];
  const used = new Set(trip.days.flatMap((d) => d.items.map((e) => e.placeId || e.location?.placeId)));
  return trip.leftOut.items.filter((i) => LEFT_CODES.includes(i.code) && trip.candidates.includes(i.id) && !used.has(i.id));
}

/** What a tighter plan changes. Bookings, stays and flights never move. */
export type Tighter = { key: "pace" | "buffer" | "end"; label: string; from: string; to: string; change: Partial<PlanningConditions> };
export function tighterOptions(c: PlanningConditions): Tighter[] {
  const out: Tighter[] = [];
  const names = { relaxed: "여유롭게", balanced: "적당히", active: "알차게" };
  if (c.pace !== "active")
    out.push({ key: "pace", label: "여행 속도", from: names[c.pace], to: names.active, change: { pace: "active" } });
  const buffer = c.buffer > 15 ? 15 : c.buffer > 5 ? 5 : c.buffer;
  if (buffer !== c.buffer)
    out.push({ key: "buffer", label: "장소 사이 여유", from: `${c.buffer}분`, to: `${buffer}분`, change: { buffer } });
  const end = Math.min(23 * 60, minutes(c.end) + 60);
  if (end > minutes(c.end))
    out.push({ key: "end", label: "하루 마무리", from: c.end, to: clock(end), change: { end: clock(end) } });
  return out;
}
