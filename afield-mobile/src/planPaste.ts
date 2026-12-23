// "일정 붙여넣기": a plan written somewhere else (a Claude chat, a page) comes in as one copied text block.
// Only the dates in the block change. Bookings, flights, visited stops, 꼭 갈 곳 and stops the traveler
// added stay; stops an earlier AI plan left are taken out unless the traveler keeps them.
// A block with afieldPlan 2 only corrects a plan pasted before: it swaps or moves the stops it names, and
// leaves alone anything the traveler has changed since.
import type { ActivityTag, Day, Entry, ImportedPlace, Trip } from "./data";
import { lockReason } from "./manualEditing";
import { MEALS } from "./mealSlots";
import { clock, minutes } from "./planner";

export type PastedStop = {
  /** Empty in a correction that takes its place from replaces or after. */
  time: string;
  name: string;
  /** Saved place (가고 싶은 곳) this stop is, by its id or its saved name. */
  place?: string;
  saved?: string;
  /** Map search text for a stop that is not a saved place. */
  query?: string;
  note?: string;
  tag?: ActivityTag;
  meal?: string;
  /** Correction: this stop takes the place of one already on that day. */
  replaces?: StopRef;
  /** Correction: only move the stop, and only if it is still at this time. */
  was?: string;
  /** Correction: with was, the note goes along only if the old one is still there. */
  wasNote?: string;
  /** Correction: a new stop next to what is there. */
  add?: boolean;
  /** Correction: put the stop (moved, or new with add) right after this one, whatever the time is. */
  after?: StopRef;
};
type StopRef = Pick<PastedStop, "name" | "place" | "saved">;
export type PastedPlan = { date: string; items: PastedStop[] }[];

const TAGS: ActivityTag[] = ["shopping", "sightseeing", "meal", "cafe", "stay", "transport", "other"];
const NOT_A_PLAN = "복사한 내용에서 일정을 찾지 못했어요. 일정 페이지에서 복사 버튼을 다시 눌러 주세요.";
const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const norm = (v: string) => v.normalize("NFKC").toLowerCase().replace(/[\s\u200b]+/g, "");

const clockTime = (v: unknown) => {
  const at = /^(\d{1,2}):(\d{2})$/.exec(text(v, 5));
  return at && +at[1] < 24 && +at[2] < 60 ? `${at[1].padStart(2, "0")}:${at[2]}` : "";
};
const ref = (x: any): StopRef => ({
  name: text(x?.name, 80),
  place: text(x?.place, 200) || undefined,
  saved: text(x?.saved, 200) || undefined,
});

export function parsePlan(raw: string): { ok: true; plan: PastedPlan } | { ok: false; message: string } {
  const fail = (message: string) => ({ ok: false as const, message });
  const from = raw.indexOf("{"),
    to = raw.lastIndexOf("}");
  if (from < 0 || to < from || raw.length > 200_000) return fail(NOT_A_PLAN);
  let data: any;
  try {
    data = JSON.parse(raw.slice(from, to + 1));
  } catch {
    return fail("일정이 중간에 잘렸어요. 처음부터 끝까지 다시 복사해 주세요.");
  }
  if (![1, 2].includes(data?.afieldPlan) || !Array.isArray(data.days)) return fail(NOT_A_PLAN);
  const byDate = new Map<string, PastedStop[]>();
  for (const d of data.days) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d?.date) || !Array.isArray(d.items)) return fail("날짜를 읽지 못한 부분이 있어요.");
    const items = byDate.get(d.date) || [];
    for (const x of d.items) {
      const { name, place, saved } = ref(x);
      const time = clockTime(x?.time);
      const replaces = x?.replaces ? ref(x.replaces) : undefined;
      const after = x?.after ? ref(x.after) : undefined;
      const was = x?.was ? clockTime(x.was) : undefined;
      // A correction says which stop it is about; anything else would be added next to the old plan.
      if (data.afieldPlan === 2 ? !replaces?.name && !was && !after?.name && x?.add !== true : replaces || was || after) return fail(NOT_A_PLAN);
      if (!name || (!time && !replaces && !after)) return fail(`이름이나 시각을 읽지 못한 곳이 있어요${name ? ` (${name})` : ""}.`);
      items.push({
        time,
        name,
        place,
        saved,
        query: text(x.query, 300) || undefined,
        note: text(x.note, 500) || undefined,
        tag: TAGS.includes(x.tag) ? x.tag : undefined,
        meal: (MEALS as readonly string[]).includes(x.meal) ? x.meal : undefined,
        ...(replaces ? { replaces } : {}),
        ...(was ? { was, wasNote: text(x.wasNote, 500) || undefined } : {}),
        ...(x.add === true ? { add: true } : {}),
        ...(after ? { after } : {}),
      });
    }
    byDate.set(d.date, items);
  }
  const plan = [...byDate].map(([date, items]) => ({ date, items })).filter((d) => d.items.length);
  return plan.length ? { ok: true, plan } : fail(NOT_A_PLAN);
}

export type PasteDay = {
  date: string;
  added: Entry[];
  /** Already on that day and staying, so not added twice. */
  already: string[];
  removed: Entry[];
  kept: Entry[];
  /** from: the old time, or the stop it now comes after. */
  moved: { entry: Entry; from?: string; after?: string }[];
  /** Added without a time of its own: it took another stop's place in the order. */
  slotted: string[];
  /** Corrections left out because the traveler already changed or removed that stop. */
  skipped: string[];
};
export type PasteResult = { days: Day[]; changes: PasteDay[]; outside: string[]; removed: Entry[] };

export const isCorrection = (plan: PastedPlan) => plan.some((d) => d.items.some((s) => s.replaces || s.was || s.add || s.after));

/** A stop an earlier AI plan put there that nothing else depends on. */
const replaceable = (trip: Trip, date: string, e: Entry) => e.origin === "ai" && !lockReason(trip, date, e);

/** Halfway to the next stop, so the order holds without shifting anything else. */
function timeAfter(list: Entry[], anchor: Entry) {
  const next = list[list.indexOf(anchor) + 1];
  const from = minutes(anchor.time);
  return clock(next ? Math.floor((from + Math.max(from, minutes(next.time))) / 2) : Math.min(from + 60, 23 * 60 + 59));
}

export function pastePlan(trip: Trip, plan: PastedPlan, options: { replace: boolean; now: number }): PasteResult {
  const saved = trip.importedPlaces || [];
  const find = (s: StopRef): ImportedPlace | undefined =>
    saved.find((p) => p.id === s.place) || (s.saved ? saved.find((p) => norm(p.name) === norm(s.saved!)) : undefined);
  const same = (e: Entry, s: StopRef) => {
    const place = find(s);
    return !!(place && (e.placeId === place.id || e.location?.placeId === place.id)) || norm(e.name) === norm(s.name);
  };
  const correcting = isCorrection(plan);
  const changes: PasteDay[] = [];
  let seq = 0;
  const days = trip.days.map((day) => {
    const stops = plan.find((d) => d.date === day.date)?.items;
    if (!stops) return day;
    const removed = options.replace && !correcting ? day.items.filter((e) => replaceable(trip, day.date, e)) : [];
    // The day in order; corrections go in at their position, the rest is sorted in by time below.
    let list = day.items.filter((e) => !removed.includes(e));
    const moved: PasteDay["moved"] = [],
      skipped: string[] = [];
    const slotted: string[] = [];
    const added: Entry[] = [],
      already: string[] = [];
    for (const s of stops) {
      const place = find(s);
      const target = s.replaces || (s.was || (s.after && !s.add) ? s : undefined);
      const old = target && list.find((e) => same(e, target) && !lockReason(trip, day.date, e));
      if (s.was) {
        if (old?.time === s.was) {
          const entry = { ...old, time: s.time, ...(s.note && s.wasNote && old.note === s.wasNote ? { note: s.note } : {}) };
          list = list.map((e) => (e === old ? entry : e));
          moved.push({ entry, from: s.was });
        } else if (old?.time !== s.time) skipped.push(s.name);
        continue;
      }
      const anchor = s.after && list.find((e) => same(e, s.after!));
      if (s.after && !s.add) {
        if (!old || !anchor || old === anchor) skipped.push(s.name);
        else if (list[list.indexOf(anchor) + 1] !== old) {
          list = list.filter((e) => e !== old);
          const entry = { ...old, time: timeAfter(list, anchor) };
          list.splice(list.indexOf(anchor) + 1, 0, entry);
          moved.push({ entry, after: anchor.name });
        }
        continue;
      }
      const twin = list.some((e) => same(e, s));
      if (s.replaces && !old) {
        if (!twin) skipped.push(s.name);
        continue;
      }
      if (s.after && !anchor && !twin) {
        skipped.push(s.name);
        continue;
      }
      const at = old ? list.indexOf(old) : anchor ? list.indexOf(anchor) + 1 : list.length;
      const time = s.time || old?.time || (anchor ? timeAfter(list, anchor) : "");
      if (old) {
        list = list.filter((e) => e !== old);
        removed.push(old);
      }
      if (twin) {
        already.push(s.name);
        continue;
      }
      const query = place ? place.query || place.address || place.name : s.query;
      const entry: Entry = {
        id: `paste-${options.now.toString(36)}-${seq++}`,
        time,
        name: s.name,
        ...(place ? { placeId: place.id } : {}),
        ...(query
          ? { location: { label: place?.name || s.name, query, description: place?.address || "", ...(place ? { placeId: place.id } : {}) } }
          : {}),
        ...(s.note ? { note: s.note } : {}),
        ...(s.tag ? { tag: s.tag } : {}),
        ...(s.meal && day.mealsSet ? { meal: s.meal } : {}),
      };
      added.push(entry);
      if (!s.time) slotted.push(entry.id);
      list.splice(at, 0, entry);
    }
    const kept = list.filter((e) => !added.includes(e));
    changes.push({ date: day.date, added, already, removed, kept, moved, slotted, skipped });
    // Stable: a stop already there comes before a pasted one at the same time.
    const items = [...list].sort((a, b) => a.time.localeCompare(b.time));
    return { ...day, items };
  });
  const inTrip = new Set(trip.days.map((d) => d.date));
  // A saved place that only moved within the plan is not "taken out".
  const placed = new Set(days.flatMap((d) => d.items.map((e) => e.placeId).filter(Boolean)));
  return {
    days,
    changes,
    outside: plan.map((d) => d.date).filter((d) => !inTrip.has(d)),
    removed: changes.flatMap((c) => c.removed)
      // A corrected stop that was never a saved place is simply gone, not saved as a new one.
      .filter((e) => (e.placeId ? !placed.has(e.placeId) : !correcting)),
  };
}
