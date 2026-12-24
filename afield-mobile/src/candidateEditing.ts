// Taking a place back out of 가고 싶은 곳 (e.g. the same café picked twice under two names),
// with everything needed to put it back exactly where it was.
import type { ExtractedCandidate, ImportedPlace, Trip } from "./data";
import { applyChatDays, editSnapshot } from "./manualEditing";

export type RemovedCandidate = {
  tripId: string;
  placeId: string;
  candidateIndex: number;
  place?: ImportedPlace; // imported places are removed entirely so they can be picked again
  placeIndex: number;
  reviewedPosts: string[]; // source posts marked as seen so they don't come back to review
};

export function removeCandidate(trips: Trip[], tripId: string, placeId: string) {
  const trip = trips.find((t) => t.id === tripId && !t.deletedAt);
  const fail = (message: string) => ({ trips, ok: false, message, removed: undefined });
  if (!trip) return fail("여행 정보를 찾을 수 없어요.");
  const candidateIndex = trip.candidates.indexOf(placeId);
  if (candidateIndex < 0) return fail("가고 싶은 곳에 없는 장소예요.");
  if (trip.days.some((d) => d.items.some((e) => (e.placeId || e.location?.placeId) === placeId)))
    return fail("일정에 들어간 장소는 일정에서 먼저 빼 주세요.");
  const placeIndex = (trip.importedPlaces || []).findIndex((p) => p.id === placeId);
  const place = placeIndex >= 0 ? trip.importedPlaces![placeIndex] : undefined;
  const reviewedPosts = (place?.sourcePostIds || []).filter((id) =>
    trip.inspirations?.some((p) => p.id === id && !p.reviewed),
  );
  const planning = trip.planning && {
    ...trip.planning,
    selectedIds: trip.planning.selectedIds.filter((id) => id !== placeId),
    mustIds: trip.planning.mustIds.filter((id) => id !== placeId),
  };
  const next: Trip = {
    ...trip,
    candidates: trip.candidates.filter((id) => id !== placeId),
    importedPlaces: place ? trip.importedPlaces!.filter((p) => p.id !== placeId) : trip.importedPlaces,
    inspirations: trip.inspirations?.map((p) => (reviewedPosts.includes(p.id) ? { ...p, reviewed: "saved" as const } : p)),
    ...(planning ? { planning } : {}),
  };
  return {
    ok: true,
    message: "가고 싶은 곳에서 뺐어요.",
    trips: trips.map((t) => (t.id === tripId ? next : t)),
    removed: { tripId, placeId, candidateIndex, place, placeIndex, reviewedPosts } as RemovedCandidate,
  };
}

/**
 * 이번 여행에서 제외: the stop leaves the day and its place leaves 가고 싶은 곳, so AI plans don't bring
 * it back. A place that is still on another day (or already visited) keeps its place there.
 */
export function excludeStop(trips: Trip[], tripId: string, date: string, entryId: string) {
  const trip = trips.find((t) => t.id === tripId && !t.deletedAt);
  const entry = trip?.days.find((d) => d.date === date)?.items.find((e) => e.id === entryId);
  if (!trip || !entry) return { trips, ok: false, message: "일정에서 이 장소를 찾을 수 없어요." };
  const off = applyChatDays(
    trips,
    tripId,
    trip.days.map((d) => (d.date === date ? { ...d, items: d.items.filter((e) => e.id !== entryId) } : d)),
    editSnapshot(trip),
  );
  if (!off.ok) return off;
  const placeId = entry.placeId || entry.location?.placeId;
  // A stop's place can be missing from 가고 싶은 곳; listing it first lets one path take it out fully.
  const listed = off.trips.map((t) =>
    t.id === tripId && placeId && !t.candidates.includes(placeId) ? { ...t, candidates: [...t.candidates, placeId] } : t,
  );
  const out = placeId ? removeCandidate(listed, tripId, placeId) : undefined;
  return out?.ok
    ? { trips: out.trips, ok: true, message: `${entry.name}, 이번 여행에서 제외했어요.` }
    : { trips: off.trips, ok: true, message: placeId ? `${entry.name}, 이 날에서 뺐어요. 다른 날 일정에는 남아 있어요.` : `${entry.name}, 일정에서 뺐어요.` };
}

export function restoreCandidate(trips: Trip[], r: RemovedCandidate) {
  const trip = trips.find((t) => t.id === r.tripId && !t.deletedAt);
  if (!trip) return { trips, ok: false, message: "여행 정보를 찾을 수 없어요." };
  if (trip.candidates.includes(r.placeId)) return { trips, ok: true, message: "이미 가고 싶은 곳에 있어요." };
  const candidates = [...trip.candidates];
  candidates.splice(Math.min(r.candidateIndex, candidates.length), 0, r.placeId);
  const imported = [...(trip.importedPlaces || [])];
  if (r.place && !imported.some((p) => p.id === r.placeId))
    imported.splice(Math.min(r.placeIndex, imported.length), 0, r.place);
  const next: Trip = {
    ...trip,
    candidates,
    importedPlaces: r.place ? imported : trip.importedPlaces,
    inspirations: trip.inspirations?.map((p) => (r.reviewedPosts.includes(p.id) ? { ...p, reviewed: undefined } : p)),
  };
  return { ok: true, message: "되돌렸어요.", trips: trips.map((t) => (t.id === r.tripId ? next : t)) };
}

// One place whose description lines were read as separate candidates: keep the one that is
// the place's name and turn the others into its description (the memo when it is saved).
export function mergePostCandidates(trips: Trip[], tripId: string, postId: string, keepId: string, ids: string[]) {
  const trip = trips.find((t) => t.id === tripId && !t.deletedAt);
  const post = trip?.inspirations?.find((p) => p.id === postId);
  const fail = (message: string) => ({ trips, ok: false, message });
  if (!trip || !post) return fail("게시물을 찾을 수 없어요.");
  const keep = post.candidates.find((c) => c.id === keepId);
  const others = post.candidates.filter((c) => ids.includes(c.id) && c.id !== keepId);
  if (!keep || !others.length) return fail("합칠 후보를 두 개 이상 골라 주세요.");
  const text = [keep.description, ...others.map((c) => [c.name, c.description].filter(Boolean).join("\n"))]
    .filter(Boolean)
    .join("\n");
  const merged = { ...keep, description: text.length > 1000 ? text.slice(0, 999).trimEnd() + "…" : text };
  const next = {
    ...post,
    candidates: post.candidates.filter((c) => !others.some((o) => o.id === c.id)).map((c) => (c.id === keepId ? merged : c)),
  };
  return {
    ok: true,
    message: `${others.length + 1}개를 ‘${keep.name}’ 하나로 합쳤어요.`,
    trips: trips.map((t) =>
      t.id === tripId ? { ...t, inspirations: t.inspirations!.map((p) => (p.id === postId ? next : p)) } : t,
    ),
  };
}
// Takes a merge back: the post's names as they were before it, plus any added since.
export function undoPostMerge(trips: Trip[], tripId: string, postId: string, before: ExtractedCandidate[]) {
  const trip = trips.find((t) => t.id === tripId && !t.deletedAt);
  const post = trip?.inspirations?.find((p) => p.id === postId);
  if (!trip || !post) return { trips, ok: false, message: "게시물을 찾을 수 없어요." };
  const added = post.candidates.filter((c) => !before.some((b) => b.id === c.id));
  const next = { ...post, candidates: [...before, ...added] };
  return {
    ok: true,
    message: "합치기 전으로 되돌렸어요.",
    trips: trips.map((t) =>
      t.id === tripId ? { ...t, inspirations: t.inspirations!.map((p) => (p.id === postId ? next : p)) } : t,
    ),
  };
}
