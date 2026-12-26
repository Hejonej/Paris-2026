// Places saved twice (same Google place or same address) and places the traveler wants to go back to.
import type { ImportedPlace, Trip } from "./data";

const normed = new Map<string, string>();
const norm = (s = "") => {
  let out = normed.get(s);
  if (out === undefined) {
    out = s
      .normalize("NFKC")
      .toLocaleLowerCase()
      .replace(/\b(australia|china|south korea|republic of korea|대한민국|호주|중국)\b/g, "")
      .replace(/[^\p{L}\p{N}]+/gu, "");
    normed.set(s, out);
  }
  return out;
};
export const pairKey = (a: string, b: string) => [a, b].sort().join("|");

export function samePlace(a: ImportedPlace, b: ImportedPlace) {
  if (a.matchStatus !== "confirmed" || b.matchStatus !== "confirmed") return false;
  if (a.googlePlaceId && b.googlePlaceId) return a.googlePlaceId === b.googlePlaceId;
  const x = norm(a.address), y = norm(b.address);
  return x.length >= 8 && x === y;
}

// Pairs among 가고 싶은 곳 that look like the same place, minus ones marked "다른 곳이에요".
export function findDuplicates(trip?: Trip) {
  if (!trip) return [] as [ImportedPlace, ImportedPlace][];
  const list = (trip.importedPlaces || []).filter((p) => trip.candidates.includes(p.id) && !p.revisitOf);
  const ok = new Set(trip.notDuplicates || []);
  const pairs: [ImportedPlace, ImportedPlace][] = [];
  for (let i = 0; i < list.length; i++)
    for (let j = i + 1; j < list.length; j++)
      if (samePlace(list[i], list[j]) && !ok.has(pairKey(list[i].id, list[j].id))) pairs.push([list[i], list[j]]);
  return pairs;
}

const scheduledIn = (trip: Trip, id: string) =>
  trip.days.some((d) => d.items.some((e) => (e.placeId || e.location?.placeId) === id));
// Which of the two stays: the one already in the schedule, else the one with more sources, else the first.
export function keeperOf(trip: Trip, a: ImportedPlace, b: ImportedPlace) {
  if (scheduledIn(trip, b.id) && !scheduledIn(trip, a.id)) return [b, a] as const;
  if (!scheduledIn(trip, a.id) && b.sourcePostIds.length > a.sourcePostIds.length) return [b, a] as const;
  return [a, b] as const;
}

const joinNotes = (a?: string, b?: string) => {
  const parts = [a, b].map((x) => (x || "").trim()).filter(Boolean);
  const text = parts.length === 2 && (parts[0].includes(parts[1]) || parts[1].includes(parts[0]))
    ? parts.sort((x, y) => y.length - x.length)[0]
    : parts.join("\n");
  return text ? (text.length > 1000 ? text.slice(0, 999).trimEnd() + "…" : text) : undefined;
};

// Folds `dropId` into `keepId`: memo and source posts join, the schedule points at the keeper.
export function mergePlaces(trips: Trip[], tripId: string, keepId: string, dropId: string) {
  const trip = trips.find((t) => t.id === tripId && !t.deletedAt);
  const fail = (message: string) => ({ trips, ok: false, message });
  const keep = trip?.importedPlaces?.find((p) => p.id === keepId);
  const drop = trip?.importedPlaces?.find((p) => p.id === dropId);
  if (!trip || !keep || !drop || keepId === dropId) return fail("합칠 장소를 찾을 수 없어요.");
  const merged: ImportedPlace = {
    ...keep,
    sourcePostIds: [...new Set([...keep.sourcePostIds, ...drop.sourcePostIds])],
    ...(joinNotes(keep.note, drop.note) ? { note: joinNotes(keep.note, drop.note) } : {}),
  };
  const swap = (id?: string) => (id === dropId ? keepId : id);
  const ids = (list: string[]) => [...new Set(list.map((id) => swap(id)!))];
  const next: Trip = {
    ...trip,
    importedPlaces: trip.importedPlaces!.filter((p) => p.id !== dropId).map((p) => (p.id === keepId ? merged : p)),
    candidates: ids(trip.candidates),
    days: trip.days.map((d) => ({
      ...d,
      items: d.items.map((e) =>
        e.placeId === dropId || e.location?.placeId === dropId
          ? { ...e, ...(e.placeId ? { placeId: keepId } : {}), ...(e.location ? { location: { ...e.location, placeId: swap(e.location.placeId) } } : {}) }
          : e,
      ),
    })),
    ...(Array.isArray(trip.skipped)
      ? {
          // Not through skipped.ts: it reads this module's importers, and that would be a loop.
          skipped: trip.skipped.filter((x) => x?.entry).map((x) => ({
            ...x,
            entry: {
              ...x.entry,
              ...(x.entry.placeId ? { placeId: swap(x.entry.placeId) } : {}),
              ...(x.entry.location ? { location: { ...x.entry.location, placeId: swap(x.entry.location.placeId) } } : {}),
            },
          })),
        }
      : {}),
    ...(trip.planning
      ? { planning: { ...trip.planning, selectedIds: ids(trip.planning.selectedIds), mustIds: ids(trip.planning.mustIds) } }
      : {}),
  };
  return {
    ok: true,
    message: `‘${keep.name}’ 하나로 합쳤어요. 메모와 출처도 모았어요.`,
    trips: trips.map((t) => (t.id === tripId ? next : t)),
  };
}

export function markNotDuplicate(trips: Trip[], tripId: string, a: string, b: string) {
  const trip = trips.find((t) => t.id === tripId && !t.deletedAt);
  if (!trip) return { trips, ok: false, message: "여행 정보를 찾을 수 없어요." };
  const key = pairKey(a, b);
  const list = [...new Set([...(trip.notDuplicates || []), key])].slice(-300);
  return {
    ok: true,
    message: "다른 곳으로 둘게요. 다시 묻지 않아요.",
    trips: trips.map((t) => (t.id === tripId ? { ...t, notDuplicates: list } : t)),
  };
}

// "또 가고 싶어요": a fresh copy of a visited place goes back into 가고 싶은 곳 as a must-go,
// so the next AI plan schedules it again. The visit already recorded stays as it is.
export function markRevisit(trips: Trip[], tripId: string, placeId: string, when = "") {
  const trip = trips.find((t) => t.id === tripId && !t.deletedAt);
  const fail = (message: string) => ({ trips, ok: false, message, id: undefined as string | undefined });
  const place = trip?.importedPlaces?.find((p) => p.id === placeId);
  if (!trip || !place) return fail("장소를 찾을 수 없어요.");
  const origin = place.revisitOf || place.id;
  const open = trip.importedPlaces!.find((p) => p.revisitOf === origin && trip.candidates.includes(p.id) && !scheduledIn(trip, p.id));
  if (open) return { ...fail("이미 다시 갈 곳에 있어요. 다음 AI 일정에 꼭 넣을게요."), ok: true, id: open.id };
  let id = `${origin}-again`;
  for (let n = 2; trip.importedPlaces!.some((p) => p.id === id); n++) id = `${origin}-again${n}`;
  const copy: ImportedPlace = {
    ...place,
    id,
    revisitOf: origin,
    note: ["또 가고 싶어요" + (when ? ` · ${when}` : ""), place.note].filter(Boolean).join("\n").slice(0, 1000),
  };
  const planning = trip.planning && {
    ...trip.planning,
    selectedIds: [...trip.planning.selectedIds, id],
    mustIds: [...trip.planning.mustIds, id],
  };
  const next: Trip = {
    ...trip,
    importedPlaces: [...trip.importedPlaces!, copy],
    candidates: [...trip.candidates, id],
    ...(planning ? { planning } : {}),
  };
  return {
    ok: true,
    id,
    message: `‘${place.name}’을 다시 갈 곳에 넣었어요. 다음 AI 일정에 꼭 넣을게요.`,
    trips: trips.map((t) => (t.id === tripId ? next : t)),
  };
}
// Revisits still waiting for a date: must-go for any new plan.
export const pendingRevisits = (trip: Trip) =>
  (trip.importedPlaces || []).filter((p) => p.revisitOf && trip.candidates.includes(p.id) && !scheduledIn(trip, p.id));
