import { shutAt } from "./openHours";
import { pendingRevisits } from "./duplicates";
import { reservedMinutes } from "./visitTiming";
import { routeConflicts, collectPendingTransfers } from "./routeChecks";
import { bestRoute, assessRoute, validRouteContext } from "./routeFacts";
import type { RouteContext, PendingTransfer } from "./routeFacts";
import { legKey, entryLocation } from "./routing";
import { tripPlaces } from "./data";
import type { Trip, Entry, ActivityTag } from "./data";
import { inferActivity, visitWindow } from "./activities";
import { withoutDoubleFlights } from "./flightStep";
import { validDate } from "./tripEditing";
export type Stay = {
  arrivalPreference?: "auto" | "later";
  luggageDropConfirmed?: boolean;
  id: string;
  name: string;
  query: string;
  checkIn: string;
  checkOut: string;
  inTime: string;
  outTime: string;
};
export type Flight = {
  pending?: boolean;
  fromAirport?: string;
  toAirport?: string;
  airline?: string;
  number?: string;
  departDate?: string;
  departTime?: string;
  arriveDate?: string;
  arriveTime?: string;
  id: string;
  // transfer = a flight between two cities of the same chapter (e.g. Sydney → Shanghai):
  // date/time/query describe its departure, arrive* / toAirport its arrival.
  kind: "arrival" | "departure" | "transfer";
  date: string;
  time: string;
  query: string;
  buffer: number;
};
export type FixedEvent = {
  id: string;
  name: string;
  date: string;
  time: string;
  duration: number;
  query: string;
};
export type PlanningConditions = {
  wizardStep?: 0 | 1 | 2;
  rangeStart?: string;
  rangeEnd?: string;
  pace: "relaxed" | "balanced" | "active";
  modes?: ("walking" | "transit" | "driving")[];
  knownPlaceIds?: string[];
  mode: "mixed" | "walking" | "transit" | "driving";
  start: string;
  end: string;
  lunch: string;
  dinner: string;
  rest: string;
  buffer: number;
  selectedIds: string[];
  mustIds: string[];
  durations: Record<string, number>;
  stays: Stay[];
  flights: Flight[];
  fixed: FixedEvent[];
  notes: string;
  // "여행 한눈에" items the traveler marked as not needed: "move:<date>:<city>" (no flight,
  // e.g. a train) or "night:<date>" (no stay, e.g. heading to the airport).
  skips?: string[];
};
export type PlanRow = {
  id: string;
  date: string;
  time: string;
  duration: number;
  kind: "place" | "meal" | "rest" | "stay" | "flight" | "fixed";
  name: string;
  query?: string;
  placeId?: string;
  reason: string;
  tag: ActivityTag;
  // Changed by the traveler in the review chat: kept as asked, without the generator's checks.
  edited?: boolean;
};
// Visits per day the traveler wants at each pace (2026-12-22: 여유롭게 10+, 적당히 13+, 알차게 15+).
// These are targets for the AI; the app only stops a day at DAY_VISIT_CAP.
export const PACE_VISITS = { relaxed: 10, balanced: 13, active: 15 } as const;
export const DAY_VISIT_CAP = 20;
export type PlanRecommendation = { name: string; area?: string; date?: string; reason: string };
export type PlanDraft = {
  // Places the AI suggests that are not saved yet (e.g. a supermarket near the hotel).
  recommendations?: PlanRecommendation[];
  // Meal/rest slots the traveler removed or replaced in the review chat.
  hiddenAnchors?: string[];
  visitTiming?: "flexible";
  pendingTransfers?: PendingTransfer[];
  routeContext?: RouteContext;
  id: string;
  generatedAt: string;
  baseSnapshot: string;
  rows: PlanRow[];
  anchors: PlanRow[];
  issues: string[];
  // hours: worked out while opening hours were at hand (they are not saved): the place is left out because of them.
  unplaced: { id: string; name: string; reason: string; hours?: string }[];
};
export const minutes = (time: string) =>
  /^([01]\d|2[0-3]):[0-5]\d$/.test(time)
    ? Number(time.slice(0, 2)) * 60 + Number(time.slice(3))
    : NaN;
export const clock = (n: number) =>
  `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
// Planner view of the entered flights. A transfer flight blocks both sides: preparation before
// its departure and arrival time after landing. Only real arrival/departure flights decide the
// first and last usable day of the trip (isTransfer marks the halves of a transfer).
export type TimedFlight = Flight & { kind: "arrival" | "departure"; isTransfer?: boolean };
export function timedFlights(flights: Flight[]): TimedFlight[] {
  return flights
    .filter((f) => !f.pending)
    .flatMap((f): TimedFlight[] => {
      if (f.kind !== "transfer") return [f as TimedFlight];
      const out: TimedFlight[] = [
        { ...f, id: f.id + "-dep", kind: "departure", isTransfer: true },
      ];
      const arriveTime = f.arriveTime || "";
      if (validDate(f.arriveDate || "") && Number.isFinite(minutes(arriveTime)))
        out.push({
          ...f,
          id: f.id + "-arr",
          kind: "arrival",
          isTransfer: true,
          date: f.arriveDate!,
          time: arriveTime,
          query: f.toAirport || f.query,
        });
      return out;
    });
}
// A saved place that is one of the trip's own lodgings is never planned as a visit
// (e.g. the hotel of a later Sydney stay saved from Instagram and marked must-go).
const lodgingKey = (v?: string) =>
  (v || "")
    .toLowerCase()
    .replace(/^(the|더)\s+/, "")
    .replace(/[^a-z0-9가-힣]/g, "");
export function isStayPlace(
  trip: Pick<Trip, "planning">,
  p: { name: string; query?: string },
) {
  const stays = trip.planning?.stays || [];
  if (!stays.length) return false;
  const name = lodgingKey(p.name);
  const query = lodgingKey(p.query);
  return stays.some((s) => {
    const sn = lodgingKey(s.name);
    const sq = lodgingKey(s.query);
    return (
      (!!query && !!sq && query === sq) ||
      (!!name && !!sn && (name === sn || (sn.length >= 5 && name.includes(sn)) || (name.length >= 5 && sn.includes(name))))
    );
  });
}
// Places the planner may schedule: confirmed saved places that are not the trip's lodging.
export function planPlaces(trip: Trip) {
  return readyPlaces(trip).filter((p) => !isStayPlace(trip, p));
}
export function readyPlaces(trip: Trip) {
  return tripPlaces(trip).filter(
    (p) =>
      trip.candidates.includes(p.id) &&
      ("matchStatus" in p
        ? p.matchStatus === "confirmed"
        : /paris|파리/i.test(trip.city)),
  );
}
export function defaultConditions(trip: Trip): PlanningConditions {
  const available = planPlaces(trip).filter(
    (p) =>
      !trip.days.some((d) =>
        d.items.some((e) => (e.placeId || e.location?.placeId) === p.id),
      ),
  );
  return upcomingRange(trip, {
    rangeStart: trip.start,
    rangeEnd: trip.end,
    pace: "balanced",
    mode: "mixed",
    modes: ["walking", "transit"],
    knownPlaceIds: available.map((p) => p.id),
    start: "09:00",
    end: "20:00",
    lunch: "12:30",
    dinner: "18:30",
    rest: "16:30",
    buffer: 30,
    selectedIds: available.length > MAX_PLAN_PLACES ? [] : available.map((p) => p.id),
    // 또 가고 싶어요: places to go back to are always in, as must-go.
    mustIds: pendingRevisits(trip).map((p) => p.id).filter((id) => available.some((p) => p.id === id)),
    durations: {},
    stays: [],
    flights: [],
    fixed: [],
    notes: "",
  });
}
// The plan endpoint reads up to 260 places; keep a little headroom.
export const MAX_PLAN_PLACES = 250;
export function validConditions(c: unknown): c is PlanningConditions {
  if (!c || typeof c !== "object") return false;
  const x = c as PlanningConditions;
  return (
    (x.rangeStart === undefined ||
      (typeof x.rangeStart === "string" && validDate(x.rangeStart))) &&
    (x.rangeEnd === undefined ||
      (typeof x.rangeEnd === "string" && validDate(x.rangeEnd))) &&
    ["relaxed", "balanced", "active"].includes(x.pace) &&
    ["mixed", "walking", "transit", "driving"].includes(x.mode) &&
    (x.modes === undefined ||
      (Array.isArray(x.modes) &&
        x.modes.length > 0 &&
        x.modes.length <= 3 &&
        new Set(x.modes).size === x.modes.length &&
        x.modes.every((m) => ["walking", "transit", "driving"].includes(m)))) &&
    (x.knownPlaceIds === undefined ||
      (Array.isArray(x.knownPlaceIds) &&
        x.knownPlaceIds.length <= 10000 &&
        x.knownPlaceIds.every((id) => typeof id === "string"))) &&
    [x.start, x.end, x.lunch, x.dinner, x.rest].every(
      (t) => typeof t === "string" && Number.isFinite(minutes(t)),
    ) &&
    Number.isInteger(x.buffer) &&
    x.buffer >= 0 &&
    x.buffer <= 180 &&
    [x.selectedIds, x.mustIds].every(
      (a) =>
        Array.isArray(a) &&
        a.length <= MAX_PLAN_PLACES &&
        a.every((v) => typeof v === "string"),
    ) &&
    typeof x.notes === "string" &&
    x.notes.length <= 1000 &&
    (x.wizardStep === undefined || [0, 1, 2].includes(x.wizardStep)) &&
    (x.skips === undefined ||
      (Array.isArray(x.skips) &&
        x.skips.length <= 100 &&
        x.skips.every((k) => typeof k === "string" && k.length <= 120))) &&
    !!x.durations &&
    typeof x.durations === "object" &&
    !Array.isArray(x.durations) &&
    Object.entries(x.durations).every(
      ([k, v]) => k.length <= 200 && Number.isFinite(v),
    ) &&
    Array.isArray(x.stays) &&
    x.stays.length <= 30 &&
    x.stays.every(
      (s) =>
        s &&
        [
          s.id,
          s.name,
          s.query,
          s.checkIn,
          s.checkOut,
          s.inTime,
          s.outTime,
        ].every((v) => typeof v === "string" && v.length <= 300) &&
        (s.arrivalPreference === undefined ||
          ["auto", "later"].includes(s.arrivalPreference)) &&
        (s.luggageDropConfirmed === undefined ||
          typeof s.luggageDropConfirmed === "boolean") &&
        validDate(s.checkIn) &&
        validDate(s.checkOut) &&
        Number.isFinite(minutes(s.inTime)) &&
        Number.isFinite(minutes(s.outTime)),
    ) &&
    Array.isArray(x.flights) &&
    x.flights.length <= 30 &&
    x.flights.every(
      (f) =>
        f &&
        [f.id, f.date, f.time, f.query].every(
          (v) => typeof v === "string" && v.length <= 300,
        ) &&
        (f.pending === undefined || typeof f.pending === "boolean") &&
        [
          f.fromAirport,
          f.toAirport,
          f.airline,
          f.number,
          f.departDate,
          f.departTime,
          f.arriveDate,
          f.arriveTime,
        ].every(
          (v) => v === undefined || (typeof v === "string" && v.length <= 300),
        ) &&
        ["arrival", "departure", "transfer"].includes(f.kind) &&
        validDate(f.date) &&
        Number.isFinite(minutes(f.time)) &&
        Number.isInteger(f.buffer) &&
        f.buffer >= 30 &&
        f.buffer <= 360,
    ) &&
    Array.isArray(x.fixed) &&
    x.fixed.length <= 100 &&
    x.fixed.every(
      (f) =>
        f &&
        [f.id, f.name, f.date, f.time, f.query].every(
          (v) => typeof v === "string" && v.length <= 300,
        ) &&
        validDate(f.date) &&
        Number.isFinite(minutes(f.time)) &&
        Number.isInteger(f.duration) &&
        f.duration >= 15 &&
        f.duration <= 1080,
    )
  );
}
/** "9:00", "930", "14.30", "14시 30분" → "09:30" style; anything unreadable is returned as typed. */
export function tidyClock(value: string) {
  const v = value.trim().replace("：", ":");
  const m =
    /^(\d{1,2})\s*[:.시]\s*(\d{1,2})?\s*분?$/.exec(v) || /^(\d{1,2})(\d{2})$/.exec(v) || /^(\d{1,2})$/.exec(v);
  if (!m) return value;
  const tidy = `${m[1].padStart(2, "0")}:${(m[2] || "00").padStart(2, "0")}`;
  return Number.isFinite(minutes(tidy)) ? tidy : value;
}
const tripDates = (trip: Trip) => new Set(trip.days.map((d) => d.date));
/** What is wrong with the entered bookings, naming the booking, or "". */
export function fixedError(trip: Trip, c: Pick<PlanningConditions, "fixed">) {
  if (!Array.isArray(c?.fixed)) return "";
  const dates = tripDates(trip);
  for (const [i, f] of c.fixed.entries()) {
    if (!f || typeof f !== "object") continue;
    const name = typeof f.name === "string" ? f.name.trim() : "";
    if (!name) return `${i + 1}번째 예약의 이름을 적어 주세요.`;
    if (!Number.isFinite(minutes(f.time)))
      return `예약 "${name}"의 시각을 14:30처럼 적어 주세요.`;
    if (!(Number.isInteger(f.duration) && f.duration >= 15 && f.duration <= 1080))
      return `고정 일정 "${name}"의 시간은 15분에서 1080분(18시간) 사이로 적어 주세요.`;
    if (dates.size && !dates.has(f.date))
      return `예약 "${name}"의 날짜가 여행 기간 밖이에요. 날짜를 확인해 주세요.`;
    if (minutes(f.time) + f.duration > 1440)
      return `예약 "${name}"이 자정을 넘어가요. 고정할 시간을 ${1440 - minutes(f.time)}분 이하로 적어 주세요.`;
  }
  return "";
}
function staysError(trip: Trip, c: Pick<PlanningConditions, "stays">) {
  const dates = tripDates(trip);
  if (
    c.stays.some(
      (s) =>
        !s.name.trim() ||
        !s.query.trim() ||
        !dates.has(s.checkIn) ||
        !dates.has(s.checkOut) ||
        s.checkIn >= s.checkOut,
    )
  )
    return "숙소 이름·주소와 체크인/체크아웃 날짜를 확인해 주세요. 숙박 기간은 여행 날짜 안이어야 해요.";
  const stays = [...c.stays].sort((a, b) => a.checkIn.localeCompare(b.checkIn));
  if (stays.some((s, i) => i > 0 && s.checkIn < stays[i - 1].checkOut))
    return "숙소의 숙박 날짜가 겹쳐요. 체크아웃 날짜와 다음 체크인 날짜를 확인해 주세요.";
  return "";
}
function flightsError(trip: Trip, c: Pick<PlanningConditions, "flights">) {
  const dates = tripDates(trip);
  return c.flights.some((f) => !f.pending && (!dates.has(f.date) || !f.query.trim()))
    ? "항공편의 현지 날짜와 공항을 입력해 주세요."
    : "";
}
export function conditionsError(trip: Trip, c: PlanningConditions) {
  if (Array.isArray(c?.selectedIds) && c.selectedIds.length > MAX_PLAN_PLACES)
    return `한 번에 최대 ${MAX_PLAN_PLACES}곳까지 제안받을 수 있어요. 지금 ${c.selectedIds.length}곳이 선택돼 있어요. 구간 버튼을 다시 누르거나 장소를 ${MAX_PLAN_PLACES}곳 이하로 골라 주세요.`;
  const fixedProblem = fixedError(trip, c);
  if (fixedProblem) return fixedProblem;
  if (!validConditions(c))
    return "입력한 시간과 여행 조건을 다시 확인해 주세요.";
  if (minutes(c.start) >= minutes(c.end))
    return "하루 종료 시간은 시작 시간보다 늦어야 해요.";
  const dates = new Set(trip.days.map((d) => d.date));
  if (!dates.size) return "먼저 여행 날짜를 정해 주세요.";
  if (
    !dates.has(c.rangeStart || trip.start) ||
    !dates.has(c.rangeEnd || trip.end) ||
    (c.rangeStart || trip.start) > (c.rangeEnd || trip.end)
  )
    return "제안받을 기간은 여행 날짜 안에서 선택해 주세요.";
  if (
    new Set(c.selectedIds).size !== c.selectedIds.length ||
    new Set(c.mustIds).size !== c.mustIds.length
  )
    return "같은 장소를 중복 선택할 수 없어요.";
  if (c.mustIds.some((id) => !c.selectedIds.includes(id)))
    return "필수 장소는 제안할 장소 목록에도 선택해 주세요.";
  const ready = new Set(readyPlaces(trip).map((p) => p.id));
  if (c.selectedIds.some((id) => !ready.has(id)))
    return "위치가 확인된 저장 장소만 선택할 수 있어요.";
  const entered = staysError(trip, c) || flightsError(trip, c);
  if (entered) return entered;
  const ids = [...c.stays, ...c.flights, ...c.fixed].map((x) => x.id);
  if (new Set(ids).size !== ids.length)
    return "같은 고정 일정을 중복 입력할 수 없어요.";
  return "";
}
export const planningSnapshot = (trip: Trip) =>
  JSON.stringify({
    city: trip.city,
    country: trip.country,
    start: trip.start,
    end: trip.end,
    days: trip.days,
    conditions: trip.planning
      ? { ...trip.planning, wizardStep: undefined }
      : undefined,
    places: readyPlaces(trip).map((p) => ({
      id: p.id,
      name: p.name,
      query: p.query,
      category: p.category,
    })),
  });
const overlaps = (a: number, b: number, c: number, d: number) => a < d && c < b;
// During the trip, AI planning starts from tomorrow by default (today is half gone);
// a saved range that already lies ahead is kept. The traveler can still pick today.
export function upcomingRange<C extends { rangeStart?: string; rangeEnd?: string }>(
  trip: Pick<Trip, "start" | "end" | "days">,
  c: C,
): C {
  const today = localToday();
  if (!trip.start || today < trip.start || today > trip.end) return c;
  const ahead = trip.days.map((d) => d.date).filter((d) => d > today).sort();
  if (!ahead.length) return c;
  const start = c.rangeStart || trip.start;
  const end = c.rangeEnd || trip.end;
  return {
    ...c,
    rangeStart: start > today ? start : ahead[0],
    rangeEnd: end > today ? end : trip.end,
  };
}
export function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
export type ArrivalContext = {
  airport: string;
  airportName: string;
  arrivalTime: string;
  airportReadyTime: string;
  airportReadyDate: string;
  hotelArrivalDate: string;
  hotelArrivalTime: string;
  hotel: string;
  hotelName: string;
  hotelArrivalMinutes: number;
  checkInFrom: string;
  hotelFirst: boolean;
  action: "check_in" | "luggage_drop" | "explore_first";
  travelVerified: boolean;
  luggageNeedsConfirmation: boolean;
};
/** Ends every notice about a time the traveler should look at; the review shows these up front. */
export const CHECK_TIME = "시각을 확인해 주세요.";
export function dayBase(
  trip: Trip,
  c: PlanningConditions,
  date: string,
  routeContext?: RouteContext,
) {
  const issues: string[] = [];
  const advisories: string[] = [];
  const anchors: PlanRow[] = [];
  let arrivalContext: ArrivalContext | undefined;
  let arrivalTransfer: PendingTransfer | undefined;
  if (date < localToday())
    return {
      date,
      arrivalContext,
      arrivalTransfer,
      start: 0,
      end: 0,
      anchors,
      issues,
      hardIssues: [] as string[],
      origin: undefined as { name: string; query: string } | undefined,
      startsFrom: undefined as { name: string; query: string } | undefined,
      destination: undefined as { name: string; query: string } | undefined,
    };
  let start = minutes(c.start),
    end = minutes(c.end);
  const existing = trip.days.find((d) => d.date === date)?.items || [];
  const add = (row: PlanRow, soft = false) => {
    const saved = existing.find((e) => e.anchorKey === row.id);
    if (saved) {
      if (saved.time !== row.time)
        // Moved by hand, or an earlier buffer/flight setting: keep the traveler's entry, only tell them.
        advisories.push(
          `${row.name}: 일정에 있는 ${saved.time}을 그대로 두었어요. 지금 항공편·숙소 설정으로는 ${row.time}이에요. ${CHECK_TIME}`,
        );
      return;
    }
    const t = minutes(row.time);
    if (
      existing.some(
        (e) =>
          (e.anchorKey === row.id && e.time === row.time) ||
          (row.kind === "fixed" && e.name === row.name && e.time === row.time),
      )
    )
      return;
    const pad = soft ? c.buffer : 0;
    const conflict =
      existing.some((e) =>
        overlaps(
          t,
          t + row.duration,
          minutes(e.time) - pad,
          minutes(e.time) + reservedMinutes(e, trip, date) + pad,
        ),
      ) ||
      anchors.some((e) =>
        overlaps(
          t,
          t + row.duration,
          minutes(e.time) - pad,
          minutes(e.time) + e.duration + pad,
        ),
      );
    if (conflict) {
      if (soft) {
        issues.push(`${date} ${row.name}: 고정 일정과 겹쳐 시간을 비워 두었어요.`);
        return;
      }
      // Both stay in the plan: the traveler sees the overlap and decides, the plan is not refused.
      advisories.push(`${date} ${row.name} ${row.time}: 다른 일정과 시간이 겹쳐요. ${CHECK_TIME}`);
    }
    anchors.push(row);
  };
  const epoch = (d: string) => Date.parse(d + "T00:00:00Z") / 60000;
  const stamp = (d: string, t: string) => epoch(d) + minutes(t);
  const addAt = (
    row: Omit<PlanRow, "time" | "duration">,
    absolute: number,
    duration: number,
  ) => {
    const t = absolute - epoch(date);
    if (t < 1440 && t + duration > 0)
      add({
        ...row,
        id: `${row.id}-${date}`,
        time: clock(Math.max(0, t)),
        duration: Math.min(1440, t + duration) - Math.max(0, t),
      });
  };
  const flights = timedFlights(c.flights);
  const arrivalDates = flights
    .filter((f) => !f.isTransfer)
    .filter((f) => f.kind === "arrival")
    .map((f) => f.date)
    .sort();
  const departureDates = flights
    .filter((f) => !f.isTransfer)
    .filter((f) => f.kind === "departure")
    .map((f) => f.date)
    .sort();
  if (arrivalDates.length && date < arrivalDates[0]) end = 0;
  if (departureDates.length && date > departureDates[departureDates.length - 1])
    end = 0;
  flights
    .filter((f) => !f.pending)
    .forEach((f) => {
      const absolute = stamp(f.date, f.time);
      const t = absolute - epoch(date);
      const a = f.kind === "arrival" ? t : t - f.buffer;
      const b = f.kind === "arrival" ? t + f.buffer : t + 30;
      if (f.kind === "arrival" && f.date === date) start = Math.max(start, b);
      // A same-day transfer leaves one usable window: the evening in the new city.
      const sameDayTransfer =
        f.isTransfer && f.kind === "departure" && (f.arriveDate || f.date) === date;
      if (f.kind === "departure" && f.date === date && !sameDayTransfer)
        end = Math.min(end, a);
      if (a < 1440 && b > 0) {
        if (f.kind === "arrival" && f.date < date) start = Math.max(start, b);
        if (f.kind === "departure" && f.date > date) end = Math.min(end, a);
        addAt(
          {
            id: `flight-${f.id}`,
            date,
            kind: "flight",
            name:
              f.kind === "arrival"
                ? `도착 · ${f.time} 항공편`
                : `출발 준비 · ${f.time} 항공편`,
            query: f.query,
            reason: `입력한 현지 시각 · ${f.buffer}분 여유 (실제 이동 시간 아님)`,
            tag: "transport",
          },
          f.kind === "arrival" ? absolute : absolute - f.buffer,
          f.kind === "arrival" ? f.buffer : f.buffer + 30,
        );
      }
    });
  c.stays.forEach((stay) => {
    let checkIn = stamp(stay.checkIn, stay.inTime);
    let checkOut = stamp(stay.checkOut, stay.outTime);
    const arrival = flights
      .filter((f) => !f.pending)
      .filter(
        (f) =>
          f.kind === "arrival" &&
          f.date >= stay.checkIn &&
          f.date < stay.checkOut,
      )
      .sort((a, b) => stamp(a.date, a.time) - stamp(b.date, b.time))[0];
    const departure = flights
      .filter((f) => !f.pending)
      .filter((f) => f.kind === "departure" && f.date === stay.checkOut)
      .sort((a, b) => stamp(a.date, a.time) - stamp(b.date, b.time))[0];
    let hotelFirst = false;
    let dropAt: number | undefined;
    let pendingHotel = false;
    let readyAt: number | undefined;
    let eta: number | undefined;
    if (arrival) {
      readyAt = stamp(arrival.date, arrival.time) + arrival.buffer;
      const assessment = routeContext
        ? assessRoute(routeContext, arrival.query, stay.query, planningModes(c))
        : undefined;
      const transfer =
        assessment?.kind === "known" || assessment?.kind === "pending"
          ? assessment.minutes
          : 0;
      pendingHotel = assessment?.kind === "pending";
      eta = readyAt + transfer + c.buffer;
      checkIn = Math.max(checkIn, eta);
      if (
        routeContext &&
        assessment?.kind === "missing" &&
        arrival.date === date &&
        stay.arrivalPreference !== "later" &&
        eta >= stamp(stay.checkIn, stay.inTime)
      )
        issues.push(
          `${stay.name}: 공항에서 숙소까지 이동 시간을 확인하지 못했어요. 공항과 숙소 주소를 확인해 주세요.`,
        );
      const canCheckIn = eta >= stamp(stay.checkIn, stay.inTime);
      hotelFirst =
        stay.arrivalPreference !== "later" &&
        (canCheckIn || !!stay.luggageDropConfirmed);
      if (hotelFirst && !canCheckIn) dropAt = eta;
      if (arrival.date === date) {
        arrivalContext = {
          airport: arrival.query,
          airportName: arrival.toAirport || arrival.query,
          arrivalTime: arrival.time,
          airportReadyTime: clock((readyAt - epoch(date)) % 1440),
          airportReadyDate: new Date(readyAt * 60000)
            .toISOString()
            .slice(0, 10),
          hotelArrivalDate: new Date(eta * 60000).toISOString().slice(0, 10),
          hotelArrivalTime: clock((((eta - epoch(date)) % 1440) + 1440) % 1440),
          hotel: stay.query,
          hotelName: stay.name,
          hotelArrivalMinutes: eta - epoch(date),
          checkInFrom: stay.inTime,
          hotelFirst,
          action: hotelFirst
            ? dropAt !== undefined
              ? "luggage_drop"
              : "check_in"
            : "explore_first",
          travelVerified: assessment?.kind === "known",
          luggageNeedsConfirmation: !canCheckIn && !stay.luggageDropConfirmed,
        };
        if (
          stay.arrivalPreference !== "later" &&
          !canCheckIn &&
          !stay.luggageDropConfirmed
        )
          advisories.push(
            `${stay.name}: 체크인 전 도착이에요. 짐 보관 가능 여부는 확인되지 않아 숙소 방문을 필수로 넣지 않았어요.`,
          );
      }
      if (
        hotelFirst &&
        (arrival.date === date ||
          Math.floor((dropAt ?? checkIn) / 1440) ===
            Math.floor(epoch(date) / 1440))
      )
        start = Math.max(
          start,
          (dropAt ?? checkIn) - epoch(date) + (dropAt !== undefined ? 0 : 30),
        );
      if (hotelFirst && pendingHotel && arrival.date === date) {
        const at = dropAt ?? checkIn,
          targetDate = new Date(at * 60000).toISOString().slice(0, 10);
        arrivalTransfer = {
          date: targetDate,
          from: arrival.query,
          to: stay.query,
          fromName: arrival.toAirport || "도착 공항",
          toName: stay.name,
          planSlotMinutes: assessment?.kind === "pending" ? assessment.minutes : 30,
          rowIds: [
            `${dropAt !== undefined ? "drop" : "in"}-${stay.id}-${targetDate}`,
          ],
        };
      }
    }
    if (stay.arrivalPreference === "later") {
      checkIn = Math.max(
        checkIn,
        stamp(arrival?.date || stay.checkIn, c.end) - 30,
      );
      if (date === (arrival?.date || stay.checkIn))
        advisories.push(
          `${stay.name}: 숙소 방문을 하루 마무리로 계획했어요. 늦은 체크인 가능 여부는 직접 확인해 주세요.`,
        );
    }
    if (departure)
      checkOut = Math.min(
        checkOut,
        stamp(departure.date, departure.time) -
          departure.buffer -
          c.buffer -
          30,
      );
    if (checkOut < checkIn + 30) {
      if (date === stay.checkIn)
        issues.push(
          `${date} ${stay.name}: 항공편과 숙박 시간 사이에 체크인·아웃할 여유가 없어요.`,
        );
      return;
    }
    if (dropAt !== undefined)
      addAt(
        {
          id: `drop-${stay.id}`,
          date,
          kind: "stay",
          name: `짐 맡기기 · ${stay.name}`,
          query: stay.query,
          reason:
            "사용자가 체크인 전 짐 보관 가능 여부를 확인한 숙소 · 머무는 시간은 고정하지 않아요.",
          tag: "stay",
        },
        dropAt,
        0,
      );
    addAt(
      {
        id: `in-${stay.id}`,
        date,
        kind: "stay",
        name: `체크인 · ${stay.name}`,
        query: stay.query,
        reason: `체크인 가능 ${stay.inTime} 이후 · ${hotelFirst && dropAt === undefined ? "공항 이동 후 숙소 먼저 방문" : "도착 조건 반영"}, 수속 30분 계획`,
        tag: "stay",
      },
      checkIn,
      30,
    );
    addAt(
      {
        id: `out-${stay.id}`,
        date,
        kind: "stay",
        name: `체크아웃 · ${stay.name}`,
        query: stay.query,
        reason: `마감 ${stay.outTime} 이내 · 출발편 여유 반영, 짐 보관은 별도 확인`,
        tag: "stay",
      },
      checkOut,
      30,
    );
  });
  c.fixed
    .filter((f) => f.date === date)
    .forEach((f) =>
      add({
        id: `fixed-${f.id}`,
        date,
        time: f.time,
        duration: f.duration,
        kind: "fixed",
        name: f.name,
        query: f.query || undefined,
        reason: "직접 입력한 예약·고정 일정",
        tag: "other",
      }),
    );
  const hardIssues = [...issues];
  issues.push(...advisories);
  [
    {
      name: "점심",
      time: c.lunch,
      duration: 0,
      kind: "meal" as const,
      tag: "meal" as const,
    },
    {
      name: "저녁",
      time: c.dinner,
      duration: 0,
      kind: "meal" as const,
      tag: "meal" as const,
    },
    {
      name: "휴식",
      time: c.rest,
      duration: 0,
      kind: "rest" as const,
      tag: "cafe" as const,
    },
  ].forEach((a) => {
    const t = minutes(a.time);
    if (t < start || t + a.duration > end) {
      issues.push(
        `${date} ${a.name}: 하루 활동/항공편 시간 밖이라 배치하지 않았어요.`,
      );
      return;
    }
    add(
      {
        ...a,
        id: `${a.name}-${date}`,
        date,
        reason: "식사·휴식의 희망 시각 · 머무는 시간은 자유롭게",
      },
      true,
    );
  });
  const named = (x?: { name: string; query: string }) => (x ? { name: x.name, query: x.query } : undefined);
  const origin = named(c.stays.find((s) => s.checkIn < date && s.checkOut >= date));
  const tonight = named(c.stays.find((s) => s.checkIn <= date && s.checkOut > date));
  const landing = flights.filter((f) => f.kind === "arrival" && f.date === date).sort((a, b) => a.time.localeCompare(b.time))[0];
  const leaving = flights
    .filter(
      (f) =>
        f.kind === "departure" &&
        stamp(f.date, f.time) - f.buffer < epoch(date) + 1440 &&
        stamp(f.date, f.time) + 30 > epoch(date),
    )
    .sort((a, b) => stamp(a.date, a.time) - stamp(b.date, b.time));
  // Flying on to the next city and landing the same day: the day goes on there and ends at tonight's hotel.
  const last = leaving[leaving.length - 1];
  // A flight entered as the trip's departure counts too when a hotel is booked from that night.
  const landsToday =
    !!last &&
    last.date === date &&
    (last.arriveDate || last.date) === date &&
    (!!last.isTransfer || c.stays.some((s) => s.checkIn === date && s.checkOut > date));
  const airport = landing && { name: "도착 공항", query: landing.query };
  return {
    date,
    arrivalContext,
    arrivalTransfer,
    start,
    end,
    anchors,
    issues,
    hardIssues,
    // Where the time to plan begins: the airport on a day with a landing.
    origin: airport || origin,
    // Where the traveler wakes up, when they fly out before that landing.
    startsFrom: landing && leaving.some((f) => f.date === date && f.isTransfer && f.id.replace(/-dep$/, "") === landing.id.replace(/-arr$/, "")) ? origin : airport || origin,
    destination: last && !landsToday ? { name: "출발 공항", query: last.query } : tonight,
  };
}
export function validateRows(
  trip: Trip,
  c: PlanningConditions,
  rows: PlanRow[],
  routeContext?: RouteContext,
) {
  const accepted: PlanRow[] = [];
  const issues: string[] = [];
  const bases = trip.days
    .filter(
      (d) =>
        d.date >= (c.rangeStart || trip.start) &&
        d.date <= (c.rangeEnd || trip.end),
    )
    .map((d) => dayBase(trip, c, d.date, routeContext));
  const used = new Set(
    trip.days.flatMap((d) =>
      d.items.flatMap((e) =>
        e.placeId || e.location?.placeId
          ? [e.placeId || e.location!.placeId!]
          : [],
      ),
    ),
  );
  const pool = new Map(readyPlaces(trip).map((p) => [p.id, p]));
  for (const row of rows) {
    const p = pool.get(row.placeId || "");
    const base = bases.find((b) => b.date === row.date);
    const t = minutes(row.time);
    let reason = "";
    if (row.kind !== "place" || !p || !c.selectedIds.includes(p.id))
      reason = "선택하지 않았거나 위치가 확인되지 않은 장소";
    else if (
      !base ||
      !Number.isFinite(t) ||
      !Number.isInteger(row.duration) ||
      row.duration < 0 ||
      row.duration > 1440
    )
      reason = "날짜·시간 오류";
    else if (t < base.start || t >= base.end)
      reason = "하루 활동/항공편 가능 시간 밖";
    else if (used.has(p.id)) reason = "이미 일정에 있거나 중복된 장소";
    else {
      const tag = inferActivity(p.name, p.category);
      // Meal and rest times are preferred markers, not bookings: a place the AI puts exactly there
      // takes the marker's spot (a restaurant at lunch, a cafe at the break, or whatever the AI chose).
      const replaceable =
        base.anchors.find(
          (a) =>
            a.time === row.time &&
            ((a.kind === "meal" && tag === "meal") ||
              (a.kind === "rest" && tag === "cafe")),
        ) ||
        (tag !== "meal"
          ? base.anchors.find(
              (a) =>
                a.time === row.time &&
                (a.kind === "meal" || a.kind === "rest") &&
                !accepted.some((x) => x.date === row.date && x.time === a.time),
            )
          : undefined);
      const busy = [
        ...(trip.days.find((d) => d.date === row.date)?.items || []).map(
          (e) => ({
            time: e.time,
            duration: reservedMinutes(e, trip, row.date),
          }),
        ),
        ...base.anchors.filter((a) => a.id !== replaceable?.id),
        ...accepted.filter((a) => a.date === row.date),
      ];
      const count =
        (trip.days
          .find((d) => d.date === row.date)
          ?.items.filter(
            (e) =>
              !e.anchorKey &&
              !["stay", "transport"].includes(e.tag || inferActivity(e.name)),
          ).length || 0) + accepted.filter((a) => a.date === row.date).length;
      const window = visitWindow(p.name, p.category);
      const shut = shutAt(trip, p.id, row.date, t);
      if (window && (t < window[0] || t >= window[1]))
        reason =
          window[0] >= 17 * 60
            ? "펍·바는 저녁 시간(17시 이후)에 배치해 주세요"
            : "브런치·아침 장소는 오전~점심(13:30 전)에 배치해 주세요";
      else if (shut) reason = shut === "day" ? "그날 쉬는 곳이에요" : "그 시간에는 문을 열지 않아요";
      else if (tag === "meal" && !replaceable)
        reason = "식사 장소는 확보한 점심/저녁 시간에 배치해 주세요";
      else if (count >= DAY_VISIT_CAP)
        reason = `하루 ${DAY_VISIT_CAP}곳 초과`;
      else if (
        busy.some(
          (b) =>
            t === minutes(b.time) ||
            overlaps(
              t,
              t,
              minutes(b.time) - c.buffer,
              minutes(b.time) + b.duration + c.buffer,
            ),
        )
      )
        reason = "기존 일정·고정 조건·이동 여유 시간과 겹침";
    }
    if (reason) issues.push(`${row.name}: ${reason}`);
    else {
      accepted.push({
        ...row,
        duration: 0,
        name: p!.name,
        query: p!.query,
        tag: inferActivity(p!.name, p!.category),
      });
      used.add(p!.id);
    }
  }
  if (routeContext) {
    // Removing a conflicting proposal creates a new edge. Re-check until stable.
    for (let pass = 0; pass <= rows.length; pass++) {
      const conflicts = routeConflicts(trip, c, accepted, bases, routeContext);
      if (!conflicts.size) break;
      for (let i = accepted.length - 1; i >= 0; i--)
        if (conflicts.has(accepted[i].id)) {
          issues.push(`${accepted[i].name}: ${conflicts.get(accepted[i].id)}`);
          accepted.splice(i, 1);
        }
    }
  }
  return { accepted, issues, bases };
}
export function savePlanning(trips: Trip[], id: string, c: PlanningConditions) {
  const trip = trips.find((t) => t.id === id && !t.deletedAt);
  const error = trip ? conditionsError(trip, c) : "여행을 찾을 수 없어요.";
  if (error) return { trips, ok: false, message: error };
  return storePlanning(trips, id, c);
}
export type PlanningPart = "stays" | "flights" | "fixed";
/**
 * Saves only one entered part onto the latest stored conditions. A problem elsewhere (an old
 * stay outside the dates, a place no longer ready) must not stop a booking from being saved;
 * the full check still runs before asking for a plan.
 */
export function savePlanningPart<K extends PlanningPart>(
  trips: Trip[],
  id: string,
  part: K,
  value: PlanningConditions[K],
) {
  const trip = trips.find((t) => t.id === id && !t.deletedAt);
  if (!trip) return { trips, ok: false, message: "여행을 찾을 수 없어요." };
  const next: PlanningConditions = {
    ...(trip.planning || defaultConditions(trip)),
    [part]: value,
  };
  const check = { stays: staysError, flights: flightsError, fixed: fixedError }[part];
  const error =
    check(trip, next) ||
    (validConditions(next) ? "" : "입력한 날짜와 시간을 다시 확인해 주세요.");
  if (error) return { trips, ok: false, message: error };
  return storePlanning(trips, id, next);
}
function storePlanning(trips: Trip[], id: string, c: PlanningConditions) {
  return {
    trips: trips.map((t) =>
      t.id === id
        ? {
            ...t,
            planning: c,
            planDraft:
              JSON.stringify(
                t.planning
                  ? { ...t.planning, wizardStep: undefined, skips: undefined }
                  : undefined,
              ) === JSON.stringify({ ...c, wizardStep: undefined, skips: undefined })
                ? t.planDraft
                : undefined,
          }
        : t,
    ),
    ok: true,
    message: "여행 조건을 저장했어요.",
  };
}
export function applyDraft(
  trips: Trip[],
  id: string,
  selected: string[],
  acceptUnverifiedTransit = false,
) {
  const trip = trips.find((t) => t.id === id && !t.deletedAt);
  const draft = trip?.planDraft;
  const c = trip?.planning;
  const fail = (message: string) => ({ trips, ok: false, message });
  if (!trip || !draft || !c)
    return fail("적용할 제안이 없어요. 새 제안을 받아 주세요.");
  if (planningSnapshot(trip) !== draft.baseSnapshot)
    return fail(
      "일정·장소·여행 조건이 바뀌었어요. 최신 조건으로 제안을 다시 받아 주세요.",
    );
  if (
    !selected.length ||
    selected.some((id) => !draft.rows.some((r) => r.id === id)) ||
    new Set(selected).size !== selected.length
  )
    return fail("적용할 장소를 다시 선택해 주세요.");
  let rows = draft.rows.filter((r) => selected.includes(r.id));
  const tripDates = new Set(trip.days.map((d) => d.date));
  const edited = rows.filter((r) => r.edited);
  if (
    edited.some(
      (r) => !tripDates.has(r.date) || !Number.isFinite(minutes(r.time)),
    )
  )
    return fail("대화로 바꾼 일정의 날짜·시간을 확인해 주세요.");
  rows = rows.filter((r) => !r.edited);
  const checked = validateRows(trip, c, rows, draft.routeContext);
  if (
    checked.accepted.length !== rows.length ||
    checked.bases.some((b) => b.hardIssues.length)
  )
    return fail(
      "고정 조건과 충돌하는 제안이 있어요. 조건을 수정하고 다시 받아 주세요.",
    );
  const pending = draft.routeContext
    ? collectPendingTransfers(
        trip,
        c,
        checked.accepted,
        checked.bases,
        draft.routeContext,
      )
    : [];
  if (pending.length && !acceptUnverifiedTransit)
    return fail(
      "대중교통 시간이 미확인인 구간을 확인하고 임시 일정 적용에 동의해 주세요.",
    );
  const pendingIds = new Set(pending.flatMap((p) => p.rowIds));
  rows = [...checked.accepted, ...edited];
  const hiddenAnchors = new Set(draft.hiddenAnchors || []);
  // Must-go places the plan could not fit stay saved as candidates; the rest can still be applied.
  const anchors = checked.bases
    .flatMap((b) => b.anchors)
    .filter(
      (a) =>
        !hiddenAnchors.has(a.id) &&
        !rows.some(
          (r) =>
            r.date === a.date &&
            r.time === a.time &&
            ((a.kind === "meal" && r.tag === "meal") ||
              (a.kind === "rest" && r.tag === "cafe")),
        ),
    );
  // Meal and rest wishes with no place are shown as meal slots in the app, not as empty rows.
  const all = [...rows, ...anchors].filter((r) => !((r.kind === "meal" || r.kind === "rest") && !r.query && !r.placeId));
  const next = {
    ...trip,
    planDraft: undefined,
    days: trip.days.map((d) => ({
      ...d,
      items: [
        ...d.items,
        ...all
          .filter((r) => r.date === d.date)
          .map(
            (r): Entry => ({
              id: `ai-${draft.id}-${r.id}`,
              name: r.name,
              time: r.time,
              ...((r.kind !== "place" || r.edited) && r.duration > 0
                ? { durationMinutes: r.duration }
                : {}),
              origin: "ai",
              ...(pendingIds.has(r.id) ? { needsTransitCheck: true } : {}),
              anchorKey: r.kind !== "place" ? r.id : undefined,
              placeId: r.placeId,
              tag: r.tag,
              must: !!r.placeId && c.mustIds.includes(r.placeId),
              location: r.query
                ? {
                    label: r.name,
                    query: r.query,
                    description: r.reason,
                    ...(r.placeId ? { placeId: r.placeId } : {}),
                  }
                : undefined,
            }),
          ),
      ].sort((a, b) => a.time.localeCompare(b.time)),
    })),
  };
  const addedIds = new Set(all.map((r) => `ai-${draft.id}-${r.id}`));
  next.days = next.days.map((day) => {
    const modes = { ...day.travelModes };
    day.items.slice(0, -1).forEach((entry, index) => {
      const after = day.items[index + 1];
      const key = legKey(entry.id, after.id);
      if (
        (addedIds.has(entry.id) || addedIds.has(after.id)) &&
        modes[key] === undefined
      )
        modes[key] = draft.routeContext
          ? (() => {
              const route = assessRoute(
                draft.routeContext!,
                entry.location?.query || "",
                after.location?.query || "",
                planningModes(c),
              );
              return route.kind === "pending"
                ? "transit"
                : route.kind === "known"
                  ? route.route?.mode || routeMode(c)
                  : routeMode(c);
            })()
          : routeMode(c);
    });
    const physical = day.items.filter((e) => !!entryLocation(e));
    const choose = (from: string, to: string) => {
      if (!draft.routeContext) return routeMode(c);
      const result = assessRoute(
        draft.routeContext,
        from,
        to,
        planningModes(c),
      );
      return result.kind === "pending"
        ? "transit"
        : result.kind === "known"
          ? result.route?.mode || routeMode(c)
          : routeMode(c);
    };
    for (let i = 1; i < physical.length; i++) {
      const a = physical[i - 1],
        b = physical[i];
      const key = legKey(a.id, b.id);
      if (
        modes[key] === undefined &&
        (addedIds.has(a.id) || addedIds.has(b.id))
      )
        modes[key] = choose(entryLocation(a)!.query, entryLocation(b)!.query);
    }
    const base = checked.bases.find((b) => b.date === day.date);
    if (physical.length && base?.startsFrom) {
      const key = legKey("origin", physical[0].id);
      if (modes[key] === undefined)
        modes[key] = choose(
          base.startsFrom.query,
          entryLocation(physical[0])!.query,
        );
    }
    if (physical.length && base?.destination) {
      const last = physical[physical.length - 1],
        key = legKey(last.id, "destination");
      if (modes[key] === undefined)
        modes[key] = choose(entryLocation(last)!.query, base.destination.query);
    }
    return {
      ...day,
      travelModes: Object.keys(modes).length ? modes : day.travelModes,
    };
  });
  return {
    trips: trips.map((t) => (t.id === id ? withoutDoubleFlights(next) : t)),
    ok: true,
    message: `${rows.length}곳과 식사·고정 일정을 추가했어요.`,
  };
}
export function validDraft(x: unknown): x is PlanDraft {
  if (!x || typeof x !== "object") return false;
  const d = x as PlanDraft;
  return (
    (d.visitTiming === undefined || d.visitTiming === "flexible") &&
    (d.pendingTransfers === undefined ||
      (Array.isArray(d.pendingTransfers) &&
        d.pendingTransfers.length <= 300 &&
        d.pendingTransfers.every(
          (p) =>
            p &&
            [p.date, p.from, p.to, p.fromName, p.toName].every(
              (v) => typeof v === "string",
            ) &&
            Number.isInteger(p.planSlotMinutes) &&
            p.planSlotMinutes > 0 &&
            p.planSlotMinutes <= 1440 &&
            Array.isArray(p.rowIds) &&
            p.rowIds.every((id) => typeof id === "string"),
        ))) &&
    (d.routeContext === undefined || validRouteContext(d.routeContext)) &&
    (d.hiddenAnchors === undefined ||
      (Array.isArray(d.hiddenAnchors) &&
        d.hiddenAnchors.every((v) => typeof v === "string"))) &&
    [d.id, d.generatedAt, d.baseSnapshot].every((v) => typeof v === "string") &&
    Array.isArray(d.rows) &&
    d.rows.length <= 400 &&
    (d.recommendations === undefined ||
      (Array.isArray(d.recommendations) &&
        d.recommendations.length <= 20 &&
        d.recommendations.every(
          (r) => r && typeof r.name === "string" && typeof r.reason === "string",
        ))) &&
    new Set(d.rows.map((r) => r?.id)).size === d.rows.length &&
    d.rows.every((r) => r?.kind === "place") &&
    Array.isArray(d.anchors) &&
    [...d.rows, ...d.anchors].every(
      (r) =>
        r &&
        [r.id, r.date, r.time, r.name, r.reason].every(
          (v) => typeof v === "string",
        ) &&
        Number.isInteger(r.duration) &&
        r.duration >= 0 &&
        (r.duration > 0 || ["place", "meal", "rest"].includes(r.kind)) &&
        r.duration <= 1440 &&
        validDate(r.date) &&
        Number.isFinite(minutes(r.time)) &&
        [
          "shopping",
          "sightseeing",
          "meal",
          "cafe",
          "stay",
          "transport",
          "other",
        ].includes(r.tag) &&
        ["place", "meal", "rest", "stay", "flight", "fixed"].includes(r.kind) &&
        (!r.placeId || typeof r.placeId === "string") &&
        (!r.query || typeof r.query === "string"),
    ) &&
    Array.isArray(d.issues) &&
    d.issues.every((v) => typeof v === "string") &&
    Array.isArray(d.unplaced) &&
    d.unplaced.every(
      (r) => r && [r.id, r.name, r.reason].every((v) => typeof v === "string") && (r.hours === undefined || typeof r.hours === "string"),
    )
  );
}

export function planningModes(
  c?: PlanningConditions,
): ("walking" | "transit" | "driving")[] {
  return c?.modes?.length
    ? c.modes
    : c?.mode === "mixed" || !c
      ? ["walking", "transit"]
      : [c.mode];
}
export function routeMode(
  c?: PlanningConditions,
): "walking" | "transit" | "driving" {
  const modes = planningModes(c);
  return modes.includes("transit") ? "transit" : modes[0];
}
export function syncPlanningPlaces(
  trip: Trip,
  c: PlanningConditions,
): PlanningConditions {
  const used = new Set(
    trip.days.flatMap((d) =>
      d.items.map((e) => e.placeId || e.location?.placeId),
    ),
  );
  const available = planPlaces(trip)
    .filter((p) => !used.has(p.id))
    .map((p) => p.id);
  // Legacy settings did not record previously offered places: expose a select-all action instead of guessing user intent.
  const known = c.knownPlaceIds || available;
  const added = available.filter((id) => !known.includes(id));
  const selectedIds = [
    ...new Set([
      ...c.selectedIds.filter((id) => available.includes(id)),
      ...added,
    ]),
  ];
  return {
    ...c,
    knownPlaceIds: available,
    selectedIds:
      selectedIds.length <= MAX_PLAN_PLACES
        ? selectedIds
        : c.selectedIds.filter((id) => available.includes(id)),
    mustIds: [...new Set([...c.mustIds, ...pendingRevisits(trip).map((p) => p.id)])].filter((id) =>
      available.includes(id) && (selectedIds.length <= MAX_PLAN_PLACES ? selectedIds : c.selectedIds).includes(id),
    ),
  };
}
