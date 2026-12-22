// "일정 붙여넣기": a plan written somewhere else (a Claude chat, a page) comes in as one copied text block.
// Only the dates in the block change. Bookings, flights, visited stops, 꼭 갈 곳 and stops the traveler
// added stay; stops an earlier AI plan left are taken out unless the traveler keeps them.
import type { ActivityTag, Day, Entry, ImportedPlace, Trip } from "./data";
import { lockReason } from "./manualEditing";
import { MEALS } from "./mealSlots";

export type PastedStop = {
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
};
export type PastedPlan = { date: string; items: PastedStop[] }[];

const TAGS: ActivityTag[] = ["shopping", "sightseeing", "meal", "cafe", "stay", "transport", "other"];
const NOT_A_PLAN = "복사한 내용에서 일정을 찾지 못했어요. 일정 페이지에서 복사 버튼을 다시 눌러 주세요.";
const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const norm = (v: string) => v.normalize("NFKC").toLowerCase().replace(/[\s\u200b]+/g, "");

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
  if (data?.afieldPlan !== 1 || !Array.isArray(data.days)) return fail(NOT_A_PLAN);
  const byDate = new Map<string, PastedStop[]>();
  for (const d of data.days) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d?.date) || !Array.isArray(d.items)) return fail("날짜를 읽지 못한 부분이 있어요.");
    const items = byDate.get(d.date) || [];
    for (const x of d.items) {
      const name = text(x?.name, 80);
      const at = /^(\d{1,2}):(\d{2})$/.exec(text(x?.time, 5));
      if (!name || !at || +at[1] > 23 || +at[2] > 59) return fail(`이름이나 시각을 읽지 못한 곳이 있어요${name ? ` (${name})` : ""}.`);
      items.push({
        time: `${at[1].padStart(2, "0")}:${at[2]}`,
        name,
        place: text(x.place, 200) || undefined,
        saved: text(x.saved, 200) || undefined,
        query: text(x.query, 300) || undefined,
        note: text(x.note, 500) || undefined,
        tag: TAGS.includes(x.tag) ? x.tag : undefined,
        meal: (MEALS as readonly string[]).includes(x.meal) ? x.meal : undefined,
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
};
export type PasteResult = { days: Day[]; changes: PasteDay[]; outside: string[]; removed: Entry[] };

/** A stop an earlier AI plan put there that nothing else depends on. */
const replaceable = (trip: Trip, date: string, e: Entry) => e.origin === "ai" && !lockReason(trip, date, e);

export function pastePlan(trip: Trip, plan: PastedPlan, options: { replace: boolean; now: number }): PasteResult {
  const saved = trip.importedPlaces || [];
  const find = (s: PastedStop): ImportedPlace | undefined =>
    saved.find((p) => p.id === s.place) || (s.saved ? saved.find((p) => norm(p.name) === norm(s.saved!)) : undefined);
  const changes: PasteDay[] = [];
  let seq = 0;
  const days = trip.days.map((day) => {
    const stops = plan.find((d) => d.date === day.date)?.items;
    if (!stops) return day;
    const removed = options.replace ? day.items.filter((e) => replaceable(trip, day.date, e)) : [];
    const kept = day.items.filter((e) => !removed.includes(e));
    const added: Entry[] = [],
      already: string[] = [];
    for (const s of stops) {
      const place = find(s);
      const twin = kept.some((e) => (place && (e.placeId === place.id || e.location?.placeId === place.id)) || norm(e.name) === norm(s.name));
      if (twin) {
        already.push(s.name);
        continue;
      }
      const query = place ? place.query || place.address || place.name : s.query;
      added.push({
        id: `paste-${options.now.toString(36)}-${seq++}`,
        time: s.time,
        name: s.name,
        ...(place ? { placeId: place.id } : {}),
        ...(query
          ? { location: { label: place?.name || s.name, query, description: place?.address || "", ...(place ? { placeId: place.id } : {}) } }
          : {}),
        ...(s.note ? { note: s.note } : {}),
        ...(s.tag ? { tag: s.tag } : {}),
        ...(s.meal && day.mealsSet ? { meal: s.meal } : {}),
      });
    }
    changes.push({ date: day.date, added, already, removed, kept });
    // Stable: a stop already there comes before a pasted one at the same time.
    const items = [...kept, ...added].sort((a, b) => a.time.localeCompare(b.time));
    return { ...day, items };
  });
  const inTrip = new Set(trip.days.map((d) => d.date));
  // A saved place that only moved within the plan is not "taken out".
  const placed = new Set(days.flatMap((d) => d.items.map((e) => e.placeId).filter(Boolean)));
  return {
    days,
    changes,
    outside: plan.map((d) => d.date).filter((d) => !inTrip.has(d)),
    removed: changes.flatMap((c) => c.removed).filter((e) => !e.placeId || !placed.has(e.placeId)),
  };
}
