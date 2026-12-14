// Taking a place back out of 가고 싶은 곳 (e.g. the same café picked twice under two names),
// with everything needed to put it back exactly where it was.
import type { ImportedPlace, Trip } from "./data";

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
