// "일정 붙여넣기": a plan written somewhere else (a Claude chat, a page) comes in as one copied text block.
// Only the dates in the block change. Bookings, flights, visited stops, 꼭 갈 곳 and stops the traveler
// added stay; stops an earlier AI plan left are taken out unless the traveler keeps them.
// A block with afieldPlan 2 only corrects a plan pasted before: it swaps or moves the stops it names, and
// leaves alone anything the traveler has changed since.
import type { ActivityTag, Day, Entry, ImportedPlace, Trip } from "./data";
import { lockReason, pickLock } from "./manualEditing";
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
  /** Correction: with was or set, the note goes along only if one of these is still there. */
  wasNote?: string[];
  /** Correction: a new stop next to what is there. */
  add?: boolean;
  /** Correction: put the stop (moved, or new with add) right after this one, whatever the time is. */
  after?: StopRef;
  /** Correction: the stop comes here from whichever of these days it is on now. */
  from?: string[];
  /** Correction: a stop already on the day gets this time (and note), whatever it has now. */
  set?: boolean;
  /** Correction: with add, not needed when a stop on the day already has this word in its name. */
  unless?: string;
  /** Correction: take the stop off the day, a 꼭 갈 곳 too; a saved place stays in 가고 싶은 곳. */
  remove?: boolean;
  /** A new stop is marked 꼭 갈 곳. */
  must?: boolean;
};
type StopRef = Pick<PastedStop, "name" | "place" | "saved">;
export type PastedPlan = { date: string; items: PastedStop[] }[];
/** 살 것 at a place: a stop on the plan, by the names it may have there. */
export type PastedShopping = StopRef & { items: { name: string; note?: string; bought?: boolean }[] };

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

export function parsePlan(raw: string): { ok: true; plan: PastedPlan; shopping: PastedShopping[] } | { ok: false; message: string } {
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
      const from = Array.isArray(x?.from) ? x.from.filter((v: unknown) => typeof v === "string" && v !== d.date).slice(0, 60) : [];
      const wasNote = [x?.wasNote].flat().map((v: unknown) => text(v, 500)).filter(Boolean);
      const was = x?.was ? clockTime(x.was) : undefined;
      // A correction says which stop it is about; anything else would be added next to the old plan.
      if (data.afieldPlan === 2 ? !replaces?.name && !was && !after?.name && !from.length && ![x?.add, x?.set, x?.remove].includes(true) : replaces || was || after || from.length || x?.set || x?.remove) return fail(NOT_A_PLAN);
      if (!name || (!time && !replaces && !after && x.remove !== true)) return fail(`이름이나 시각을 읽지 못한 곳이 있어요${name ? ` (${name})` : ""}.`);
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
        ...(was ? { was } : {}),
        ...(wasNote.length ? { wasNote } : {}),
        ...(x.add === true ? { add: true } : {}),
        ...(after ? { after } : {}),
        ...(from.length ? { from } : {}),
        ...(x.set === true ? { set: true } : {}),
        ...(text(x.unless, 40) ? { unless: text(x.unless, 40) } : {}),
        ...(x.remove === true ? { remove: true } : {}),
        ...(x.must === true ? { must: true } : {}),
      });
    }
    byDate.set(d.date, items);
  }
  const plan = [...byDate].map(([date, items]) => ({ date, items })).filter((d) => d.items.length);
  const shopping = (Array.isArray(data.shopping) ? data.shopping : [])
    .map((x: any) => ({
      ...ref(x),
      items: (Array.isArray(x?.items) ? x.items : [])
        .map((i: any) => ({ name: text(i?.name, 90), note: text(i?.note, 500) || undefined, ...(i?.bought === true ? { bought: true } : {}) }))
        .filter((i: { name: string }) => i.name)
        .slice(0, 200),
    }))
    .filter((x: PastedShopping) => x.items.length);
  return plan.length || shopping.length ? { ok: true, plan, shopping } : fail(NOT_A_PLAN);
}

/** The pasted lists as shopping items, each under the name its place has in this trip. No name: anywhere. */
export function pastedShopping(trip: Trip, shopping: PastedShopping[]) {
  return shopping.flatMap((s) => {
    const saved = findSaved(trip, s);
    return s.items.map((i) => ({ ...i, place: saved?.name || s.name }));
  });
}

export type PasteDay = {
  date: string;
  added: Entry[];
  /** Already on that day and staying, so not added twice. */
  already: string[];
  removed: Entry[];
  kept: Entry[];
  /** from: the old time; after: the stop it now follows; fromDate: the day it was on. */
  moved: { entry: Entry; from?: string; after?: string; fromDate?: string }[];
  /** Went to another day. */
  sent: Entry[];
  /** Added without a time of its own: it took another stop's place in the order. */
  slotted: string[];
  /** Corrections left out because the traveler already changed or removed that stop. */
  skipped: string[];
};
export type PasteResult = { days: Day[]; changes: PasteDay[]; outside: string[]; removed: Entry[] };

export const isCorrection = (plan: PastedPlan) => plan.some((d) => d.items.some((s) => s.replaces || s.was || s.add || s.after || s.from || s.set || s.remove));

const findSaved = (trip: Trip, s: StopRef): ImportedPlace | undefined => {
  const saved = trip.importedPlaces || [];
  return saved.find((p) => p.id === s.place) || (s.saved ? saved.find((p) => norm(p.name) === norm(s.saved!)) : undefined);
};
/** A stop an earlier AI plan put there that nothing else depends on. */
const replaceable = (trip: Trip, date: string, e: Entry) => e.origin === "ai" && !lockReason(trip, date, e);

/** Halfway to the next stop, so the order holds without shifting anything else. */
function timeAfter(list: Entry[], anchor: Entry) {
  const next = list[list.indexOf(anchor) + 1];
  const from = minutes(anchor.time);
  return clock(next ? Math.floor((from + Math.max(from, minutes(next.time))) / 2) : Math.min(from + 60, 23 * 60 + 59));
}

export function pastePlan(trip: Trip, plan: PastedPlan, options: { replace: boolean; now: number }): PasteResult {
  const find = (s: StopRef) => findSaved(trip, s);
  const same = (e: Entry, s: StopRef) => {
    const place = find(s);
    return !!(place && (e.placeId === place.id || e.location?.placeId === place.id)) || norm(e.name) === norm(s.name);
  };
  const correcting = isCorrection(plan);
  const changes: PasteDay[] = [];
  let seq = 0;
  // Stops that change days leave their old day first, so the two days can come in any order.
  const carried = new Map<PastedStop, { entry: Entry; date: string }>();
  for (const { date, items } of plan)
    for (const s of items) {
      const there = trip.days.find((d) => d.date === date);
      if (!s.from || !there || there.items.some((e) => same(e, s))) continue;
      for (const d of trip.days) {
        const entry = s.from.includes(d.date) && d.items.find((e) => same(e, s) && !lockReason(trip, d.date, e));
        if (!entry) continue;
        carried.set(s, { entry, date: d.date });
        break;
      }
    }
  const days = trip.days.map((day) => {
    const stops = plan.find((d) => d.date === day.date)?.items || [];
    const sent = [...carried.values()].filter((c) => c.date === day.date).map((c) => c.entry);
    if (!stops.length && !sent.length) return day;
    const removed = options.replace && !correcting ? day.items.filter((e) => replaceable(trip, day.date, e)) : [];
    // The day in order; corrections go in at their position, the rest is sorted in by time below.
    let list = day.items.filter((e) => !removed.includes(e) && !sent.includes(e));
    const moved: PasteDay["moved"] = [],
      skipped: string[] = [];
    const slotted: string[] = [];
    const added: Entry[] = [],
      already: string[] = [];
    // A place listed twice is visited twice: each line stands for its own stop, the one at its time first.
    const claimed = new Set<string>();
    const own = (s: PastedStop) => {
      const left = list.filter((e) => !claimed.has(e.id) && same(e, s));
      const others = stops.filter((x) => x !== s && x.time !== s.time && (x.name === s.name || (!!find(x) && find(x) === find(s))));
      const e = left.find((x) => x.time === s.time) || left.find((x) => !others.some((o) => o.time === x.time));
      if (e) claimed.add(e.id);
      return e;
    };
    for (const s of stops) {
      const place = find(s);
      if (s.from) {
        const c = carried.get(s);
        if (c) {
          const { meal: _meal, ...rest } = c.entry;
          const entry: Entry = { ...rest, time: s.time || rest.time, ...(s.note ? { note: s.note } : {}) };
          list.push(entry);
          moved.push({ entry, fromDate: c.date });
        } else if (!list.some((e) => same(e, s))) skipped.push(s.name);
        continue;
      }
      if (s.set || s.remove) {
        const e = own(s);
        const note = s.note && (!s.wasNote || (e?.note && s.wasNote.includes(e.note))) ? s.note : e?.note;
        if (!e) {
          if (s.set) skipped.push(s.name);
        } else if (pickLock(trip, day.date, e)) skipped.push(s.name);
        else if (s.remove) {
          list = list.filter((x) => x !== e);
          removed.push(e);
        } else if (e.time !== s.time || e.note !== note) {
          const entry = { ...e, time: s.time, ...(note ? { note } : {}) };
          list = list.map((x) => (x === e ? entry : x));
          moved.push({ entry, from: e.time });
        }
        continue;
      }
      const target = s.replaces || (s.was || (s.after && !s.add) ? s : undefined);
      const old = target && list.find((e) => same(e, target) && !lockReason(trip, day.date, e));
      if (s.was) {
        if (old?.time === s.was) {
          const entry = { ...old, time: s.time, ...(s.note && old.note && s.wasNote?.includes(old.note) ? { note: s.note } : {}) };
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
      const plainStop = !target && !s.add && !s.after;
      const twin = plainStop ? !!own(s) : list.some((e) => e !== old && (same(e, s) || (!!s.unless && norm(e.name).includes(norm(s.unless)))));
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
        ...(s.must ? { must: true } : {}),
        ...(s.meal && day.mealsSet ? { meal: s.meal } : {}),
      };
      added.push(entry);
      claimed.add(entry.id);
      if (!s.time) slotted.push(entry.id);
      list.splice(at, 0, entry);
    }
    if (stops.some((s) => s.set)) {
      // Stops the plan does not name (the traveler's own) stay right after the stop they followed.
      const named = (e: Entry) => stops.some((s) => same(e, s));
      const byTime = () => list.sort((a, b) => a.time.localeCompare(b.time));
      list = [...list];
      byTime();
      day.items.forEach((own, i) => {
        if (named(own) || pickLock(trip, day.date, own) || !list.includes(own)) return;
        const before = day.items.slice(0, i).reverse().map((e) => list.find((x) => x.id === e.id)).find(Boolean);
        if (!before || list[list.indexOf(own) - 1] === before) return;
        list = list.filter((e) => e !== own);
        const entry = { ...own, time: timeAfter(list, before) };
        list.splice(list.indexOf(before) + 1, 0, entry);
        moved.push({ entry, after: before.name });
      });
    }
    const kept = list.filter((e) => !added.includes(e));
    changes.push({ date: day.date, added, already, removed, kept, moved, sent, slotted, skipped });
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
