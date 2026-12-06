import type { Trip, Day, Entry, MoveHistory } from "./data";
import { lockReason } from "./manualEditing";
import { visitEligible } from "./visits";
import { entryActivity } from "./activities";
import { minutes, clock } from "./planner";
import { reservedMinutes } from "./visitTiming";
import { entryLocation, legKey } from "./routing";
import {
  tripNow,
  holidayName,
  weekdayKo,
  type LocalNow,
} from "./localTime";

/*
 * Live Replanning / Trip Repair engine (offline, deterministic).
 *
 * Contract
 * - build*  : pure. Produces a LiveProposal (diff). Never mutates the trip.
 * - apply   : applies only the user-selected subset, after re-validating
 *             version, time ("now" in the trip time zone), protection and
 *             conflicts. All-or-nothing: any failure returns the input array.
 * - undo    : persisted on the trip (survives app restart). Refused once the
 *             trip changed after the apply.
 *
 * Honesty
 * - Opening hours, closures and travel time are NOT known offline. Every slot
 *   is a "임시 제안" with those checks marked unknown. Nothing here claims an
 *   optimal route or a verified opening.
 */

export type LiveIntent =
  | "must_other_day"
  | "prefer_later"
  | "reoptimize_today"
  | "drop";
export type CheckState = "ok" | "unknown" | "warning";
export type Slot = { date: string; time: string };
export type LiveChange = {
  id: string;
  kind: "move" | "drop" | "hold";
  entryId: string;
  name: string;
  before: Slot | null; // null = comes from the held (보류/제외) list
  after: Slot | null; // null for drop / hold
  reason: string;
  checks: { label: string; state: CheckState }[];
  /** Entry ids that must also be moved away for this change to fit. */
  dependsOn: string[];
  /** Alternatives for the same entry share a group; only one may be chosen. */
  group: string;
  recommended: boolean;
  estimatedMinutes?: number;
  mapQuery?: string;
};
export type HeldEntry = {
  entry: Entry;
  fromDate: string;
  status: "DROPPED" | "DEFERRED";
  at: string;
  proposalId: string;
};
export type LiveLog = {
  id: string;
  at: string;
  intent: LiveIntent | "undo";
  transitions: { entryId: string; name: string; from: string; to: string }[];
};
export type LiveUndo = {
  proposalId: string;
  appliedAt: string;
  afterVersion: string;
  summary: string;
  changedDates: string[];
  before: {
    days: Day[];
    held: HeldEntry[];
    replanHistory?: MoveHistory[];
  };
};
export type LiveReplanState = {
  held: HeldEntry[];
  log: LiveLog[];
  undo?: LiveUndo;
};
export type LiveProposal = {
  id: string;
  tripId: string;
  version: string;
  createdAt: string;
  now: LocalNow;
  intent: LiveIntent;
  target: { entryId: string; name: string; from: Slot | null };
  todayEnd?: string;
  changes: LiveChange[];
  notPlaced: { entryId: string; name: string; reason: string }[];
  protectedItems: {
    entryId: string;
    name: string;
    date: string;
    time: string;
    reason: string;
  }[];
  warnings: string[];
};

/* ---------- state & version ---------- */

function hash(text: string) {
  // cyrb53 — stable, fast, good enough to detect any change between views.
  let h1 = 0xdeadbeef,
    h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 =
    Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^
    Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 =
    Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^
    Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/** Version of everything a proposal depends on. Excludes log/undo bookkeeping. */
export function tripVersion(trip: Trip) {
  return hash(
    JSON.stringify({
      days: trip.days,
      start: trip.start,
      end: trip.end,
      planning: trip.planning,
      journal: trip.journal?.map((r) => [r.entryId, r.date]),
      held: liveState(trip).held,
      timeZone: trip.timeZone,
      deletedAt: trip.deletedAt,
    }),
  );
}

const isDate = (v: unknown): v is string =>
  typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const isEntry = (e: any): e is Entry =>
  !!e &&
  typeof e.id === "string" &&
  typeof e.name === "string" &&
  typeof e.time === "string";

/** Tolerant reader: malformed bookkeeping is ignored, never allowed to block loading. */
export function liveState(trip: Trip): LiveReplanState {
  const raw: any = (trip as any).liveReplan;
  if (!raw || typeof raw !== "object") return { held: [], log: [] };
  const held: HeldEntry[] = Array.isArray(raw.held)
    ? raw.held.filter(
        (h: any) =>
          h &&
          isEntry(h.entry) &&
          isDate(h.fromDate) &&
          (h.status === "DROPPED" || h.status === "DEFERRED"),
      )
    : [];
  const log: LiveLog[] = Array.isArray(raw.log)
    ? raw.log.filter((l: any) => l && typeof l.id === "string")
    : [];
  const u = raw.undo;
  const undo: LiveUndo | undefined =
    u &&
    typeof u.afterVersion === "string" &&
    u.before &&
    Array.isArray(u.before.days) &&
    Array.isArray(u.before.held)
      ? u
      : undefined;
  return { held, log, undo };
}

/* ---------- time model ---------- */

const DEFAULT_DWELL: Record<string, number> = {
  cafe: 45,
  meal: 75,
  shopping: 60,
  sightseeing: 90,
  other: 60,
  stay: 0,
  transport: 0,
};
const round15 = (n: number) => Math.ceil(n / 15) * 15;

/** Minutes this entry occupies. Ordinary visits have no stored end, so we estimate. */
export function occupied(trip: Trip, date: string, e: Entry) {
  const reserved = reservedMinutes(e, trip, date);
  if (reserved > 0) return { minutes: reserved, estimated: false };
  const key = e.anchorKey || "";
  if (/^(meal|점심|저녁)/.test(key) || /^(점심|저녁)-/.test(key))
    return { minutes: 60, estimated: true };
  if (/^(rest|휴식)/.test(key)) return { minutes: 30, estimated: true };
  if (/^flight-/.test(key)) return { minutes: 120, estimated: true };
  if (key) return { minutes: 30, estimated: true };
  if (
    Number.isInteger(e.durationMinutes) &&
    e.durationMinutes! > 0 &&
    e.durationMinutes! <= 600
  )
    return { minutes: e.durationMinutes!, estimated: true };
  return {
    minutes: DEFAULT_DWELL[entryActivity(e, trip)] ?? 60,
    estimated: true,
  };
}

type Block = { start: number; end: number; id: string };

function dayWindow(
  trip: Trip,
  date: string,
  extended: boolean,
  endOverride?: string,
) {
  const p = trip.planning;
  let start = minutes(p?.start || "09:00"),
    end = minutes(endOverride || p?.end || "20:00");
  if (!Number.isFinite(start)) start = 540;
  if (!Number.isFinite(end)) end = 1200;
  if (extended && !endOverride) {
    start = Math.max(480, start - 60);
    end = Math.min(1320, end + 60);
  }
  let travel = "";
  for (const f of p?.flights || []) {
    if (f.pending || f.date !== date || !Number.isFinite(minutes(f.time)))
      continue;
    if (f.kind === "departure") {
      end = Math.min(end, minutes(f.time) - Math.max(f.buffer || 0, 180));
      travel = "출발 항공편이 있는 날";
    } else {
      start = Math.max(start, minutes(f.time) + 120);
      travel = "도착 항공편이 있는 날";
    }
  }
  return { start, end, travel };
}

function firstDeparture(trip: Trip, fromDate: string) {
  return (trip.planning?.flights || [])
    .filter((f) => !f.pending && f.kind === "departure" && f.date >= fromDate)
    .map((f) => f.date)
    .sort()[0];
}

function stayOn(trip: Trip, date: string) {
  return trip.planning?.stays.find(
    (s) => s.checkIn <= date && date < s.checkOut,
  );
}

function findTime(
  blocks: Block[],
  from: number,
  to: number,
  duration: number,
  buffer: number,
  preferred: number,
) {
  let best: number | null = null;
  for (let t = round15(from); t + duration <= to; t += 15) {
    const free = blocks.every(
      (b) => t >= b.end + buffer || t + duration + buffer <= b.start,
    );
    if (!free) continue;
    if (
      best === null ||
      Math.abs(t - preferred) < Math.abs(best - preferred)
    )
      best = t;
  }
  return best;
}

/* ---------- protection ---------- */

export function protection(
  trip: Trip,
  date: string,
  entry: Entry,
  now: LocalNow,
): string {
  if (entry.visitedOn) return "다녀온 장소";
  const lock = lockReason(trip, date, entry);
  if (lock) return lock.replace(/ 보호$/, "");
  if (date < now.date) return "지난 날짜";
  if (!visitEligible(entry, trip)) return "이동·숙소·식사 블록";
  if (date === now.date && minutes(entry.time) < now.minutes)
    return "이미 지난 시간";
  return "";
}

/* ---------- proposal ---------- */

export type BuildInput = {
  intent: LiveIntent;
  entryId: string;
  /** Source day, or omit when re-placing an entry from the held list. */
  date?: string;
  /** reoptimize_today: finish today by this time (HH:mm). */
  todayEnd?: string;
  nowMs?: number;
  idSeed?: string;
};

export function buildLiveProposal(trip: Trip, input: BuildInput): LiveProposal {
  const now = tripNow(trip, input.nowMs);
  if (!trip.days.length)
    throw Error("여행 날짜가 정해지지 않아 다시 계획할 수 없어요.");
  const state = liveState(trip);
  const id =
    "live-" + (input.idSeed || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`);

  // Resolve the target
  let target: Entry | undefined, from: Slot | null = null;
  if (input.date) {
    const day = trip.days.find((d) => d.date === input.date);
    target = day?.items.find((e) => e.id === input.entryId);
    if (!day || !target) throw Error("일정에서 이 장소를 찾지 못했어요.");
    if (input.date < now.date)
      throw Error("지난 날짜의 일정은 바꾸지 않아요.");
    if (target.visitedOn) throw Error("다녀온 장소는 바꾸지 않아요.");
    const lock = lockReason(trip, input.date, target);
    if (lock)
      throw Error(
        `${lock} · 이 일정은 자동으로 바꾸지 않아요. 꼭 바꿔야 하면 일정 편집에서 직접 수정해 주세요.`,
      );
    if (!visitEligible(target, trip))
      throw Error("이동·숙소·식사 블록은 다시 계획하지 않아요.");
    from = { date: input.date, time: target.time };
  } else {
    const h = state.held.find((h) => h.entry.id === input.entryId);
    if (!h) throw Error("보류한 장소를 찾지 못했어요.");
    target = h.entry;
  }
  if (input.intent === "reoptimize_today" && from?.date !== now.date)
    throw Error("오늘 일정에서만 남은 일정을 다시 짤 수 있어요.");

  const buffer = Math.max(15, Math.min(60, trip.planning?.buffer ?? 30));
  const warnings: string[] = [];
  const changes: LiveChange[] = [];
  const notPlaced: LiveProposal["notPlaced"] = [];
  const movedAway = new Set<string>([target.id]);
  // Slots claimed by this proposal, per date
  const claimed: Record<string, Block[]> = {};
  const claim = (date: string, b: Block) =>
    (claimed[date] = [...(claimed[date] || []), b]);

  const departure = firstDeparture(trip, now.date);
  const sourceStay = from ? stayOn(trip, from.date) : undefined;

  function blocksFor(date: string, skip: Set<string>) {
    const day = trip.days.find((d) => d.date === date)!;
    return [
      ...day.items
        .filter((e) => !skip.has(e.id) && Number.isFinite(minutes(e.time)))
        .map((e) => ({
          id: e.id,
          start: minutes(e.time),
          end: minutes(e.time) + occupied(trip, date, e).minutes,
        })),
      ...(claimed[date] || []),
    ];
  }

  function placeOtherDay(
    entry: Entry,
    sourceDate: string | null,
    opts: { includeToday: boolean; extended: boolean; max: number },
  ) {
    const dur = occupied(trip, sourceDate || now.date, entry).minutes;
    const pref = minutes(entry.time);
    const options: {
      date: string;
      time: number;
      score: number;
      checks: LiveChange["checks"];
    }[] = [];
    const excluded: string[] = [];
    for (const day of trip.days) {
      const d = day.date;
      if (d < now.date || d === sourceDate) continue;
      if (d === now.date && !opts.includeToday) continue;
      if (departure && d > departure) {
        excluded.push(d);
        continue;
      }
      const w = dayWindow(trip, d, opts.extended);
      const earliest =
        d === now.date ? Math.max(w.start, now.minutes + 60) : w.start;
      const t = findTime(
        blocksFor(d, movedAway),
        earliest,
        w.end,
        dur,
        buffer,
        Number.isFinite(pref) ? pref : 840,
      );
      if (t === null) continue;
      const load = day.items.filter(
        (e) => !movedAway.has(e.id) && visitEligible(e, trip),
      ).length + (claimed[d]?.length || 0);
      const holiday = holidayName(now.timeZone, d);
      const stay = stayOn(trip, d);
      const otherStay =
        !!sourceStay && !!stay && stay.query.trim() !== sourceStay.query.trim();
      const delta = Math.round(
        (Date.parse(d + "T00:00:00Z") - Date.parse(now.date + "T00:00:00Z")) /
          86400000,
      );
      const checks: LiveChange["checks"] = [
        { label: "예상 체류시간 기준 겹침 없음", state: "ok" },
        { label: "운영시간·휴무 미확인", state: "unknown" },
        { label: "이동 시간 미확인", state: "unknown" },
      ];
      if (holiday)
        checks.push({
          label: `${holiday} · 휴무 가능성 높음`,
          state: "warning",
        });
      if (otherStay)
        checks.push({ label: "다른 숙소 구간", state: "warning" });
      if (w.travel) checks.push({ label: w.travel, state: "warning" });
      options.push({
        date: d,
        time: t,
        checks,
        score:
          delta * (opts.extended ? 4 : 2) +
          load * (opts.extended ? 1 : 3) +
          (Number.isFinite(pref) ? Math.abs(t - pref) / 60 : 0) +
          (holiday ? 15 : 0) +
          (otherStay ? 6 : 0) +
          (w.travel ? 4 : 0),
      });
    }
    options.sort((a, b) => a.score - b.score || a.date.localeCompare(b.date));
    return { options: options.slice(0, opts.max), excluded, dur };
  }

  function addMoveOptions(
    entry: Entry,
    before: Slot | null,
    reason: string,
    opts: { includeToday: boolean; extended: boolean; max: number },
  ) {
    const r = placeOtherDay(entry, before?.date || null, opts);
    r.options.forEach((o, i) => {
      changes.push({
        id: `${id}-${entry.id}-${i}`,
        kind: "move",
        entryId: entry.id,
        name: entry.name,
        before,
        after: { date: o.date, time: clock(o.time) },
        reason:
          i === 0 ? reason : "다른 후보 날짜예요. 이 날짜를 원하면 선택하세요.",
        checks: o.checks,
        dependsOn: [],
        group: entry.id,
        recommended: i === 0,
        estimatedMinutes: r.dur,
        mapQuery: entryLocation(entry)?.query,
      });
    });
    if (r.options[0])
      claim(r.options[0].date, {
        id: entry.id,
        start: r.options[0].time,
        end: r.options[0].time + r.dur,
      });
    if (r.excluded.length)
      warnings.push(
        `${r.excluded.length}일은 출발 항공편 이후라 후보에서 뺐어요.`,
      );
    return r.options.length > 0;
  }

  const hold = (entry: Entry, before: Slot | null, reason: string) =>
    changes.push({
      id: `${id}-${entry.id}-hold`,
      kind: "hold",
      entryId: entry.id,
      name: entry.name,
      before,
      after: null,
      reason,
      checks: [{ label: "장소·출처는 그대로 보관", state: "ok" }],
      dependsOn: [],
      group: entry.id,
      recommended: false,
    });

  const remainingDays = trip.days.filter(
    (d) => d.date > now.date && (!departure || d.date <= departure),
  ).length;

  if (input.intent === "drop") {
    changes.push({
      id: `${id}-${target.id}-drop`,
      kind: "drop",
      entryId: target.id,
      name: target.name,
      before: from,
      after: null,
      reason:
        "이번 여행 일정에서만 빼요. 장소, Instagram 원본, 후보 목록은 그대로 남고 취향 학습에는 반영하지 않아요.",
      checks: [{ label: "다른 여행·취향에 영향 없음", state: "ok" }],
      dependsOn: [],
      group: target.id,
      recommended: true,
    });
  } else if (
    input.intent === "must_other_day" ||
    input.intent === "prefer_later"
  ) {
    const must = input.intent === "must_other_day";
    const placed = addMoveOptions(
      target,
      from,
      must
        ? "꼭 가야 하는 곳이라 가장 빠른 날의 빈 시간을 골랐어요. 또 못 가게 돼도 남은 날에 다시 옮길 수 있어요."
        : "내일 이후 날짜 중 일정이 여유 있고 원래 시간대와 가까운 자리를 골랐어요.",
      {
        includeToday: must && !!from && from.date !== now.date,
        extended: must,
        max: 3,
      },
    );
    if (!placed) {
      const why = remainingDays
        ? "남은 날짜에 겹치지 않는 빈 시간이 없어요."
        : "이후 남은 여행 날짜가 없어요.";
      notPlaced.push({
        entryId: target.id,
        name: target.name,
        reason: must
          ? `${why} 무리하게 넣지 않았어요. '직접 날짜·시간 정하기'로 다른 일정과 바꾸거나 보류해 주세요.`
          : `${why} 원래 일정은 그대로 두고, 원하면 보류 목록으로 옮길 수 있어요.`,
      });
      if (from) hold(target, from, "날짜 미정으로 보류해요. 나중에 다시 배치할 수 있어요.");
    }
  } else {
    // reoptimize_today
    const today = trip.days.find((d) => d.date === now.date)!;
    // Default: never cut the day shorter than what the user already planned.
    const plannedEnd = Math.max(
      minutes(trip.planning?.end || "20:00") || 1200,
      ...today.items.map(
        (e) => minutes(e.time) + occupied(trip, today.date, e).minutes,
      ).filter(Number.isFinite),
    );
    const end = input.todayEnd
      ? minutes(input.todayEnd)
      : Math.min(1439, plannedEnd);
    if (!Number.isFinite(end)) throw Error("오늘 마칠 시간을 확인해 주세요.");
    const flexible = today.items
      .filter(
        (e) =>
          e.id !== target!.id &&
          !protection(trip, today.date, e, now),
      )
      .sort((a, b) => a.time.localeCompare(b.time));
    // The failed place leaves today first.
    const placed = addMoveOptions(
      target,
      from,
      "못 가게 된 곳은 내일 이후 여유 있는 날로 옮겨요.",
      { includeToday: false, extended: false, max: 2 },
    );
    if (!placed) {
      notPlaced.push({
        entryId: target.id,
        name: target.name,
        reason:
          "이후 날짜에 겹치지 않는 빈 시간이 없어요. 원래 일정에 두거나 보류할 수 있어요.",
      });
      hold(target, from, "날짜 미정으로 보류해요.");
    }
    for (const e of flexible) movedAway.add(e.id);
    let cursor = Math.max(
      round15(now.minutes + 15),
      dayWindow(trip, today.date, false).start,
    );
    const w = dayWindow(trip, today.date, false, clock(end));
    for (const e of flexible) {
      const dur = occupied(trip, today.date, e).minutes;
      const original = minutes(e.time);
      // Keep the user's own time whenever it has no hard overlap.
      const keep =
        original >= cursor - buffer &&
        original + dur <= Math.min(w.end, end) &&
        blocksFor(today.date, movedAway).every(
          (b) => original >= b.end || original + dur <= b.start,
        );
      if (keep) {
        // Trust the user's own spacing between flexible stops: reserve only a
        // short block so our rough dwell estimate never evicts their next stop.
        const kept = original + Math.min(dur, 30);
        claim(today.date, { id: e.id, start: original, end: kept });
        cursor = kept;
        continue;
      }
      const t = findTime(
        blocksFor(today.date, movedAway),
        Math.max(cursor, Math.min(original, w.end)),
        Math.min(w.end, end),
        dur,
        buffer,
        original,
      );
      const before = { date: today.date, time: e.time };
      if (t !== null) {
        claim(today.date, { id: e.id, start: t, end: t + dur });
        cursor = t + dur + buffer;
        if (t === original) continue; // already fine: no change
        changes.push({
          id: `${id}-${e.id}-today`,
          kind: "move",
          entryId: e.id,
          name: e.name,
          before,
          after: { date: today.date, time: clock(t) },
          reason: "오늘 남은 일정과 겹치지 않도록 시간을 조정했어요.",
          checks: [
            { label: "보호된 일정과 겹치지 않음", state: "ok" },
            { label: "운영시간 미확인", state: "unknown" },
            { label: "이동 시간 미확인", state: "unknown" },
          ],
          dependsOn: [],
          group: e.id,
          recommended: true,
          estimatedMinutes: dur,
          mapQuery: entryLocation(e)?.query,
        });
      } else {
        const ok = addMoveOptions(
          e,
          before,
          `오늘 ${clock(end)}까지 마치려고 다른 날로 옮겨요.`,
          { includeToday: false, extended: false, max: 1 },
        );
        if (!ok) {
          notPlaced.push({
            entryId: e.id,
            name: e.name,
            reason: `오늘 ${clock(end)} 안에도, 남은 날짜에도 자리가 없어요. 원래 일정에 그대로 둬요.`,
          });
          movedAway.delete(e.id);
          hold(e, before, "날짜 미정으로 보류해요.");
        }
      }
    }
    if (!changes.length && !notPlaced.length)
      warnings.push("오늘 남은 일정은 지금 그대로도 무리가 없어요.");
  }

  // Dependencies: a move that lands on a slot another entry is vacating.
  const changing = new Set(changes.map((c) => c.entryId));
  for (const c of changes) {
    if (c.kind !== "move" || !c.after) continue;
    const s = minutes(c.after.time),
      e = s + (c.estimatedMinutes || 60);
    const day = trip.days.find((d) => d.date === c.after!.date)!;
    for (const other of day.items) {
      if (other.id === c.entryId || !changing.has(other.id)) continue;
      const os = minutes(other.time),
        oe = os + occupied(trip, day.date, other).minutes;
      if (s < oe + buffer && os < e + buffer) c.dependsOn.push(other.id);
    }
  }

  // Protected list for transparency (today and later).
  const protectedItems: LiveProposal["protectedItems"] = [];
  for (const d of trip.days) {
    if (d.date < now.date) continue;
    for (const e of d.items) {
      const why = protection(trip, d.date, e, now);
      if (why && why !== "이동·숙소·식사 블록")
        protectedItems.push({
          entryId: e.id,
          name: e.name,
          date: d.date,
          time: e.time,
          reason: why,
        });
      else if (why)
        protectedItems.push({
          entryId: e.id,
          name: e.name,
          date: d.date,
          time: e.time,
          reason: "고정 블록",
        });
    }
  }
  if (now.source === "device")
    warnings.push(
      "여행지 시간대를 확인하지 못해 기기 시간을 기준으로 했어요. 시간대를 지정해 주세요.",
    );

  return {
    id,
    tripId: trip.id,
    version: tripVersion(trip),
    createdAt: new Date(input.nowMs ?? Date.now()).toISOString(),
    now,
    intent: input.intent,
    target: { entryId: target.id, name: target.name, from },
    todayEnd: input.todayEnd,
    changes,
    notPlaced,
    protectedItems,
    warnings,
  };
}

/** Default selection: recommended changes only. */
export function defaultSelection(p: LiveProposal) {
  let picked = p.changes.filter((c) => c.recommended);
  for (;;) {
    const ids = new Set(picked.map((c) => c.entryId));
    const next = picked.filter((c) => c.dependsOn.every((d) => ids.has(d)));
    if (next.length === picked.length) return next.map((c) => c.id);
    picked = next;
  }
}

/** Toggle with group exclusivity and dependency closure. */
export function toggleChange(
  p: LiveProposal,
  selected: string[],
  changeId: string,
): string[] {
  const c = p.changes.find((x) => x.id === changeId);
  if (!c) return selected;
  let next = new Set(selected);
  if (next.has(changeId)) {
    next.delete(changeId);
    // Deselect anything that depended on this entry moving away.
    let changed = true;
    while (changed) {
      changed = false;
      const movingIds = new Set(
        p.changes.filter((x) => next.has(x.id)).map((x) => x.entryId),
      );
      for (const x of p.changes)
        if (next.has(x.id) && x.dependsOn.some((d) => !movingIds.has(d))) {
          next.delete(x.id);
          changed = true;
        }
    }
  } else {
    for (const x of p.changes) if (x.group === c.group) next.delete(x.id);
    next.add(changeId);
    // Pull in dependencies (their recommended option).
    for (const dep of c.dependsOn)
      if (![...next].some((id) => p.changes.find((x) => x.id === id)?.entryId === dep)) {
        const pick =
          p.changes.find((x) => x.entryId === dep && x.recommended) ||
          p.changes.find((x) => x.entryId === dep);
        if (pick) next.add(pick.id);
      }
  }
  return p.changes.filter((x) => next.has(x.id)).map((x) => x.id);
}

/* ---------- atomic apply ---------- */

type ApplyResult = {
  ok: boolean;
  message: string;
  trips: Trip[];
  changedDates?: string[];
};

export function applyLiveProposal(
  trips: Trip[],
  tripId: string,
  proposal: LiveProposal,
  selectedIds: string[],
  nowMs = Date.now(),
): ApplyResult {
  const fail = (message: string): ApplyResult => ({ ok: false, message, trips });
  const trip = trips.find((t) => t.id === tripId && !t.deletedAt);
  if (!trip || proposal.tripId !== tripId)
    return fail("여행을 찾지 못했어요. 일정은 바뀌지 않았어요.");
  if (tripVersion(trip) !== proposal.version)
    return fail(
      "제안을 만든 뒤 일정이 바뀌었어요. 오래된 제안은 적용하지 않아요. 다시 계산해 주세요.",
    );
  const chosen = proposal.changes.filter((c) => selectedIds.includes(c.id));
  if (!chosen.length || chosen.length !== new Set(selectedIds).size)
    return fail("적용할 변경을 선택해 주세요.");
  const entryIds = chosen.map((c) => c.entryId);
  if (new Set(entryIds).size !== entryIds.length)
    return fail("한 장소에는 하나의 변경만 선택할 수 있어요.");
  for (const c of chosen)
    for (const dep of c.dependsOn)
      if (!entryIds.includes(dep))
        return fail(
          `${c.name}: 함께 옮겨야 하는 일정이 선택되지 않아 겹쳐요. 같이 선택하거나 빼 주세요.`,
        );
  const now = tripNow(trip, nowMs);
  for (const c of chosen) {
    if (c.after) {
      if (!trip.days.some((d) => d.date === c.after!.date))
        return fail("여행 기간 밖 날짜에는 넣지 않아요.");
      if (
        c.after.date < now.date ||
        (c.after.date === now.date && minutes(c.after.time) < now.minutes)
      )
        return fail(
          "제안한 시간이 이미 지났어요. 현재 시각 기준으로 다시 계산해 주세요.",
        );
    }
  }

  const state = liveState(trip);
  let held = [...state.held];
  const at = new Date(nowMs).toISOString();
  const days: Day[] = trip.days.map((d) => ({ ...d, items: [...d.items] }));
  const changedDates = new Set<string>();
  const transitions: LiveLog["transitions"] = [];
  const moves: MoveHistory["changes"] = [];

  for (const c of chosen) {
    let entry: Entry | undefined;
    let fromDate: string;
    if (c.before) {
      const day = days.find((d) => d.date === c.before!.date);
      entry = day?.items.find((e) => e.id === c.entryId);
      if (!day || !entry || entry.time !== c.before.time)
        return fail("원래 일정을 찾지 못했어요. 다시 계산해 주세요.");
      const why = protection(trip, day.date, entry, {
        ...now,
        // the explicitly chosen target may sit a few minutes in the past
        minutes:
          c.entryId === proposal.target.entryId ? -1 : now.minutes,
      });
      if (why)
        return fail(`${entry.name}: ${why} 일정은 바꾸지 않아요.`);
      day.items = day.items.filter((e) => e.id !== c.entryId);
      changedDates.add(day.date);
      fromDate = day.date;
    } else {
      const h = held.find((h) => h.entry.id === c.entryId);
      if (!h) return fail("보류한 장소를 찾지 못했어요.");
      entry = h.entry;
      fromDate = h.fromDate;
      held = held.filter((x) => x.entry.id !== c.entryId);
    }
    const fromState = c.before ? "PLANNED" : "HELD";
    if (c.kind === "move") {
      const day = days.find((d) => d.date === c.after!.date)!;
      day.items.push({ ...entry, time: c.after!.time });
      changedDates.add(day.date);
      transitions.push({
        entryId: entry.id,
        name: entry.name,
        from: fromState,
        to: "PLANNED",
      });
      moves.push({
        entryId: entry.id,
        name: entry.name,
        fromDate,
        fromTime: c.before?.time || entry.time,
        toDate: c.after!.date,
        toTime: c.after!.time,
      });
    } else {
      const status = c.kind === "drop" ? "DROPPED" : "DEFERRED";
      held.push({ entry, fromDate, status, at, proposalId: proposal.id });
      transitions.push({
        entryId: entry.id,
        name: entry.name,
        from: fromState,
        to: status,
      });
    }
  }

  // Validate final state before writing anything.
  const allIds = [
    ...days.flatMap((d) => d.items.map((e) => e.id)),
    ...held.map((h) => h.entry.id),
  ];
  const beforeCount =
    trip.days.reduce((n, d) => n + d.items.length, 0) + state.held.length;
  if (allIds.length !== beforeCount || new Set(allIds).size !== allIds.length)
    return fail("장소가 빠지거나 중복될 수 있어 적용을 멈췄어요.");
  const moved = new Set(
    chosen.filter((c) => c.kind === "move").map((c) => c.entryId),
  );
  const buffer = 0; // final check: hard overlap only (buffer is a planning preference)
  for (const day of days) {
    if (!changedDates.has(day.date)) continue;
    day.items.sort((a, b) => a.time.localeCompare(b.time));
    for (const a of day.items) {
      if (!moved.has(a.id)) continue;
      const as = minutes(a.time),
        ae = as + occupied(trip, day.date, a).minutes;
      if (!Number.isFinite(as) || ae > 1440)
        return fail(`${a.name}: 시간이 올바르지 않아요.`);
      for (const b of day.items) {
        if (b.id === a.id) continue;
        const pa = a.placeId || a.location?.placeId,
          pb = b.placeId || b.location?.placeId;
        if (pa && pa === pb)
          return fail(`${day.date}: 같은 장소가 두 번 배치돼요.`);
        const bs = minutes(b.time),
          be = bs + occupied(trip, day.date, b).minutes;
        if (as < be + buffer && bs < ae + buffer)
          return fail(`${day.date}: ${a.name}와 ${b.name}의 시간이 겹쳐요.`);
      }
    }
  }
  // Untouched entries must be byte-identical.
  const touched = new Set(entryIds);
  const original = new Map(
    trip.days.flatMap((d) => d.items.map((e) => [e.id, JSON.stringify(e)])),
  );
  for (const d of days)
    for (const e of d.items)
      if (!touched.has(e.id) && original.get(e.id) !== JSON.stringify(e))
        return fail("변경하지 않은 일정이 바뀔 수 있어 적용을 멈췄어요.");

  // Travel modes: keep only legs that still connect consecutive stops.
  const finalDays = days.map((d) => {
    if (!changedDates.has(d.date)) return trip.days.find((x) => x.date === d.date)!;
    const modes: NonNullable<Day["travelModes"]> = {};
    const known = d.travelModes || {};
    const keys = [
      legKey("origin", d.items[0]?.id || ""),
      ...d.items.slice(0, -1).map((e, i) => legKey(e.id, d.items[i + 1].id)),
    ];
    for (const k of keys) if (known[k]) modes[k] = known[k];
    return {
      ...d,
      travelModes: Object.keys(modes).length ? modes : undefined,
    };
  });

  const summary = describe(chosen);
  const next: Trip = {
    ...trip,
    days: finalDays,
    planDraft: undefined,
    replanHistory: moves.length
      ? [
          ...(trip.replanHistory || []),
          { id: proposal.id, createdAt: at, changes: moves },
        ].slice(-100)
      : trip.replanHistory,
  };
  const withState = (undo?: LiveUndo): Trip => ({
    ...next,
    liveReplan: {
      held,
      log: [
        ...state.log,
        { id: proposal.id, at, intent: proposal.intent, transitions },
      ].slice(-50),
      undo,
    },
  });
  const afterVersion = tripVersion(withState());
  const result = withState({
    proposalId: proposal.id,
    appliedAt: at,
    afterVersion,
    summary,
    changedDates: [...changedDates].sort(),
    before: {
      days: trip.days,
      held: state.held,
      replanHistory: trip.replanHistory,
    },
  });
  return {
    ok: true,
    message: summary,
    changedDates: [...changedDates].sort(),
    trips: trips.map((t) => (t.id === tripId ? result : t)),
  };
}

function describe(chosen: LiveChange[]) {
  const moved = chosen.filter((c) => c.kind === "move").length,
    dropped = chosen.filter((c) => c.kind === "drop").length,
    heldN = chosen.filter((c) => c.kind === "hold").length;
  return [
    moved && `${moved}곳 옮김`,
    dropped && `${dropped}곳 이번 여행에서 제외`,
    heldN && `${heldN}곳 보류`,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function canUndoLive(trip?: Trip) {
  if (!trip) return false;
  const u = liveState(trip).undo;
  return !!u && u.afterVersion === tripVersion(trip);
}

export function undoLive(trips: Trip[], tripId: string, nowMs = Date.now()) {
  const fail = (message: string) => ({ ok: false, message, trips });
  const trip = trips.find((t) => t.id === tripId && !t.deletedAt);
  if (!trip) return fail("여행을 찾지 못했어요.");
  const state = liveState(trip);
  if (!state.undo) return fail("되돌릴 변경이 없어요.");
  if (state.undo.afterVersion !== tripVersion(trip))
    return fail(
      "그 뒤에 일정이 바뀌어 되돌리면 새 변경이 사라질 수 있어요. 일정 편집에서 직접 수정해 주세요.",
    );
  const u = state.undo;
  const restored: Trip = {
    ...trip,
    days: u.before.days,
    replanHistory: u.before.replanHistory,
    liveReplan: {
      held: u.before.held,
      log: [
        ...state.log,
        {
          id: u.proposalId + "-undo",
          at: new Date(nowMs).toISOString(),
          intent: "undo" as const,
          transitions: [],
        },
      ].slice(-50),
    },
  };
  return {
    ok: true,
    message: "방금 변경을 되돌렸어요.",
    trips: trips.map((t) => (t.id === tripId ? restored : t)),
  };
}

export const intentLabels: Record<LiveIntent, string> = {
  must_other_day: "다른 날 꼭 가기",
  prefer_later: "가능하면 내일 이후로",
  reoptimize_today: "오늘 남은 일정까지 다시",
  drop: "이번 여행에서 빼기",
};
export { weekdayKo };
