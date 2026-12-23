import { reservedMinutes } from "./visitTiming";
import type { Trip, Day, Entry, ImportedPlace, MoveHistory } from "./data";
import { tripPlaces } from "./data";
import { minutes, clock } from "./planner";
import { legKey, typedLine } from "./routing";
export const editSnapshot = (trip: Trip) =>
  JSON.stringify({
    days: trip.days,
    history: trip.replanHistory,
    conditions: trip.planning,
    records: trip.journal?.map((r) => [r.entryId, r.date]),
  });
/**
 * Why a stop can't be picked to move to another day. 꼭 갈 곳 is not a reason: the traveler
 * choosing to move it is their call (it stays 꼭 갈 곳 on the new day).
 */
export function pickLock(trip: Trip, date: string, entry: Entry): string {
  const r = lockReason(trip, date, entry);
  return r === "꼭 갈 곳 보호" ? "" : r;
}
export function lockReason(trip: Trip, date: string, entry: Entry): string {
  if (entry.visitedOn) return "다녀온 장소 보호";
  if (entry.must) return "꼭 갈 곳 보호";
  if (entry.anchorKey) return "고정 시간 보호";
  if (trip.journal?.some((r) => r.entryId === entry.id)) return "기록 연결됨";
  if (
    trip.planning?.fixed.some(
      (r) => r.date === date && r.time === entry.time && r.name === entry.name,
    )
  )
    return "예약 보호";
  return "";
}
const locate = (days: Day[], id: string) =>
  days.flatMap((d) =>
    d.items
      .filter((e) => e.id === id)
      .map((entry) => ({ date: d.date, entry })),
  )[0];
export function reorderSlots(
  trip: Trip,
  days: Day[],
  date: string,
  fromId: string,
  toId: string,
  free = false,
) {
  const day = days.find((d) => d.date === date);
  if (!day) return { ok: false, days, message: "날짜를 찾을 수 없어요." };
  const movable = day.items.filter((e) => free || !lockReason(trip, date, e));
  const from = movable.findIndex((e) => e.id === fromId),
    to = movable.findIndex((e) => e.id === toId);
  if (from < 0 || to < 0)
    return {
      ok: false,
      days,
      message: "예약·꼭 갈 곳·기록 연결 일정은 이동하지 않아요.",
    };
  const slots = movable.map((e) => e.time);
  const order = [...movable];
  const [item] = order.splice(from, 1);
  order.splice(to, 0, item);
  const changed = new Map(
    order.map((e, i) => [e.id, { ...e, time: slots[i] }]),
  );
  return {
    ok: true,
    message: "순서를 바꿨어요. 저장해야 반영돼요.",
    days: days.map((d) =>
      d.date === date
        ? {
            ...d,
            items: d.items
              .map((e) => changed.get(e.id) || e)
              .sort((a, b) => a.time.localeCompare(b.time)),
          }
        : d,
    ),
  };
}
export function moveToDate(
  trip: Trip,
  days: Day[],
  entryId: string,
  targetDate: string,
  time?: string,
  free = false,
) {
  const source = locate(days, entryId),
    target = days.find((d) => d.date === targetDate);
  if (!source || !target)
    return { ok: false, days, message: "이동할 장소와 날짜를 확인해 주세요." };
  if (!free && lockReason(trip, source.date, source.entry))
    return {
      ok: false,
      days,
      message: "예약·꼭 갈 곳·기록 연결 일정은 이동하지 않아요.",
    };
  const duration = reservedMinutes(source.entry, trip, source.date);
  const blocks = target.items.filter((e) => e.id !== entryId);
  let chosen = time;
  if (chosen === undefined) {
    const start = minutes(trip.planning?.start || "09:00"),
      end = minutes(trip.planning?.end || "20:00");
    const buffer = trip.planning?.buffer || 0;
    for (let t = start; t + duration <= end; t += 15)
      if (
        !blocks.some(
          (e) =>
            t === minutes(e.time) ||
            (t <
              minutes(e.time) + reservedMinutes(e, trip, targetDate) + buffer &&
              t + duration > minutes(e.time) - buffer),
        )
      ) {
        chosen = clock(t);
        break;
      }
  }
  if (
    !chosen ||
    !Number.isFinite(minutes(chosen)) ||
    minutes(chosen) + duration > 1440
  )
    return {
      ok: false,
      days,
      message: "빈 시간 자리를 찾지 못했어요. 시간을 직접 정해 주세요.",
    };
  const moved = { ...source.entry, time: chosen };
  return {
    ok: true,
    message: `${targetDate} ${chosen}로 옮길 예정이에요.`,
    days: days.map((d) => ({
      ...d,
      items: [
        ...d.items.filter((e) => e.id !== entryId),
        ...(d.date === targetDate ? [moved] : []),
      ].sort((a, b) => a.time.localeCompare(b.time)),
    })),
  };
}
// Manual edits by the traveler (`free`): nothing is locked, any entry can move, be deleted
// (`removed`) or lose its 꼭 가기 mark. Replanning calls this without options and keeps the locks.
export type EditOptions = {
  /** Stops the traveler picked to move themselves (e.g. "못 간 곳"): no lock applies to them. */
  picked?: Set<string>; removed?: ReadonlySet<string>; free?: boolean };
export function validateEdit(
  trip: Trip,
  days: Day[],
  { removed = new Set(), free = false, picked = new Set() }: EditOptions = {},
): string {
  if (
    days.length !== trip.days.length ||
    new Set(days.map((d) => d.date)).size !== days.length ||
    days.some((d) => !trip.days.some((o) => o.date === d.date))
  )
    return "여행 날짜는 정보 수정에서 변경해 주세요.";
  const old = trip.days.flatMap((d) =>
    d.items
      .filter((entry) => !removed.has(entry.id))
      .map((entry) => ({ date: d.date, entry })),
  );
  const all = days.flatMap((d) =>
    d.items.map((entry) => ({ date: d.date, entry })),
  );
  if (
    old.length !== all.length ||
    new Set(all.map((r) => r.entry.id)).size !== all.length ||
    all.some((r) => !old.some((o) => o.entry.id === r.entry.id))
  )
    return "장소가 빠지거나 중복됐어요. 다시 편집해 주세요.";
  const changed = new Set<string>();
  for (const r of all) {
    const original = old.find((o) => o.entry.id === r.entry.id)!;
    const { time: _, ...a } = original.entry,
      { time: __, ...b } = r.entry;
    if (free && !b.must) delete a.must, delete b.must;
    // Another time of day can change the meal it is, and another day clears its visit mark.
    if (free) for (const x of [a, b]) delete x.meal, delete x.part, delete x.visitedOn;
    if (JSON.stringify(a) !== JSON.stringify(b))
      return "장소 정보와 태그는 그대로 보존해야 해요.";
    if (
      !Number.isFinite(minutes(r.entry.time)) ||
      minutes(r.entry.time) + reservedMinutes(r.entry, trip, r.date) > 1440
    )
      return "방문 시간을 확인해 주세요.";
    if (original.date !== r.date || original.entry.time !== r.entry.time) {
      if (!free && !picked.has(r.entry.id) && lockReason(trip, original.date, original.entry))
        return `${original.entry.name}: 잠긴 일정은 이동할 수 없어요.`;
      changed.add(r.entry.id);
    }
  }
  for (const day of days) {
    for (let i = 0; i < day.items.length; i++)
      for (let j = i + 1; j < day.items.length; j++) {
        const a = day.items[i],
          b = day.items[j];
        if (!changed.has(a.id) && !changed.has(b.id)) continue;
        if (
          (a.placeId || a.location?.placeId) &&
          (a.placeId || a.location?.placeId) ===
            (b.placeId || b.location?.placeId)
        )
          return `${day.date}: 같은 장소가 두 번 배치돼요.`;
        if (
          a.time === b.time ||
          // By hand the traveler picks the order, not clock times: only the order has to hold.
          (!free && minutes(a.time) <
            minutes(b.time) + reservedMinutes(b, trip, day.date) &&
            minutes(a.time) + reservedMinutes(a, trip, day.date) >
              minutes(b.time))
        )
          return `${day.date}: ${a.name}와 ${b.name}의 시간이 겹쳐요.`;
      }
  }
  return "";
}
export function applyManualEdit(
  trips: Trip[],
  tripId: string,
  days: Day[],
  snapshot: string,
  options: EditOptions = {},
) {
  const trip = trips.find((t) => t.id === tripId && !t.deletedAt);
  const fail = (message: string) => ({ trips, ok: false, message });
  if (!trip || editSnapshot(trip) !== snapshot)
    return fail(
      "편집 중 일정이나 조건이 바뀌었어요. 최신 일정에서 다시 시작해 주세요.",
    );
  const error = validateEdit(trip, days, options);
  if (error) return fail(error);
  const knownModes = new Map(
    trip.days.flatMap((d) => Object.entries(d.travelModes || {})),
  );
  const next = days.map((d) => {
    const modes: NonNullable<Day["travelModes"]> = {};
    d.items.slice(0, -1).forEach((e, i) => {
      const key = legKey(e.id, d.items[i + 1].id);
      const mode = knownModes.get(key) || d.travelModes?.[key];
      if (mode) modes[key] = mode;
    });
    return { ...d, travelModes: Object.keys(modes).length ? modes : undefined };
  });
  // 꼭 가기 taken off by hand: also take it out of the plan conditions so the next AI plan
  // doesn't put the mark back.
  const stillMust = new Set(
    next.flatMap((d) => d.items.filter((e) => e.must).map((e) => e.placeId || e.location?.placeId)),
  );
  const unmarked = new Set(
    trip.days
      .flatMap((d) => d.items)
      .filter((e) => e.must && !stillMust.has(e.placeId || e.location?.placeId))
      .filter((e) => !options.removed?.has(e.id))
      .map((e) => e.placeId || e.location?.placeId)
      .filter((id): id is string => !!id),
  );
  const planning =
    trip.planning && unmarked.size
      ? { ...trip.planning, mustIds: trip.planning.mustIds.filter((id) => !unmarked.has(id)) }
      : trip.planning;
  return {
    ok: true,
    message: options.removed?.size
      ? `${options.removed.size}개 일정을 지우고 저장했어요.`
      : "수동 편집을 저장했어요.",
    trips: trips.map((t) =>
      t.id === tripId ? { ...t, days: next, planning, planDraft: undefined } : t,
    ),
  };
}
// Saves days changed in the itinerary chat. The chat already kept protected stops; this only
// checks that the trip did not change meanwhile and keeps travel modes of legs that still exist.
/**
 * A stop taken off the itinerary goes back to the trip's "가고 싶은 곳" instead of disappearing.
 * Flights, hotels and meal/rest slots are not places to keep, so they are just removed.
 */
export function returnToCandidates(
  trip: Trip,
  removed: Entry[],
): Pick<Trip, "candidates" | "importedPlaces"> {
  const candidates = [...trip.candidates];
  const imported: ImportedPlace[] = [...(trip.importedPlaces || [])];
  const norm = (x: string) => x.trim().toLowerCase().replace(/\s+/g, " ");
  for (const e of removed) {
    if (e.anchorKey) continue;
    const known = tripPlaces({ ...trip, importedPlaces: imported });
    const id = e.placeId || e.location?.placeId;
    if (id && known.some((p) => p.id === id)) {
      if (!candidates.includes(id)) candidates.push(id);
      continue;
    }
    const twin = known.find((p) => norm(p.name) === norm(e.name));
    if (twin) {
      if (!candidates.includes(twin.id)) candidates.push(twin.id);
      continue;
    }
    if (!e.name.trim()) continue;
    const query = e.location?.query?.trim() || "";
    const pid = `returned-${e.id}`;
    imported.push({
      id: pid,
      name: e.name.trim().slice(0, 80),
      query: query || e.name.trim(),
      ...(query ? { address: query } : {}),
      ...(e.location?.placeId ? { googlePlaceId: e.location.placeId } : {}),
      category: e.customTag || "",
      area: trip.city,
      description: "일정에서 뺀 장소",
      ...(typedLine(e) ? { note: typedLine(e) } : {}),
      image: "",
      sourcePostIds: [],
      matchStatus: query ? "confirmed" : "needs_confirmation",
    });
    candidates.push(pid);
  }
  return { candidates, importedPlaces: imported };
}

export function applyChatDays(
  trips: Trip[],
  tripId: string,
  days: Day[],
  snapshot: string,
  /** Stops taken off the itinerary that should go back to "가고 싶은 곳". */
  returned: Entry[] = [],
  /** A stop moved to another day, noted on the day it left. */
  moved?: MoveHistory,
) {
  const trip = trips.find((t) => t.id === tripId && !t.deletedAt);
  const fail = (message: string) => ({ trips, ok: false, message });
  if (!trip || editSnapshot(trip) !== snapshot)
    return fail("대화하는 동안 일정이 바뀌었어요. 다시 말해 주세요.");
  if (
    days.length !== trip.days.length ||
    days.some((d, i) => d.date !== trip.days[i].date)
  )
    return fail("날짜 구성이 달라 저장하지 못했어요.");
  const knownModes = new Map(
    trip.days.flatMap((d) => Object.entries(d.travelModes || {})),
  );
  const next = days.map((d) => {
    const modes: NonNullable<Day["travelModes"]> = {};
    Object.entries(d.travelModes || {}).forEach(([key, mode]) => {
      if (key.includes("origin") || key.includes("destination")) modes[key] = mode;
    });
    d.items.slice(0, -1).forEach((e, i) => {
      const key = legKey(e.id, d.items[i + 1].id);
      const mode = knownModes.get(key) || d.travelModes?.[key];
      if (mode) modes[key] = mode;
    });
    return { ...d, travelModes: Object.keys(modes).length ? modes : undefined };
  });
  return {
    ok: true,
    message: "대화로 일정을 고쳤어요.",
    trips: trips.map((t) =>
      t.id === tripId
        ? {
            ...t,
            ...(returned.length ? returnToCandidates(t, returned) : {}),
            days: next,
            ...(moved ? { replanHistory: [...(t.replanHistory || []), moved].slice(-100) } : {}),
            planDraft: undefined,
          }
        : t,
    ),
  };
}
