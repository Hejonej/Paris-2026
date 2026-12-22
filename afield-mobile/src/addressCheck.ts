// Which places saved from one post still need their address confirmed by the traveler.
// Only "이 주소로 확인" confirms a place; picking a search result or going back does not.
import type { ImportedPlace, Trip } from "./data";

export const isConfirmed = (p: ImportedPlace) => p.matchStatus === "confirmed";

export function postPlaces(trip: Trip | undefined, postId: string): ImportedPlace[] {
  return postId ? trip?.importedPlaces?.filter((p) => p.sourcePostIds.includes(postId)) || [] : [];
}
export function addressProgress(trip: Trip | undefined, postId: string) {
  const places = postPlaces(trip, postId);
  const left = places.filter((p) => !isConfirmed(p));
  return { places, left, total: places.length, done: places.length - left.length };
}
// The next place to confirm after `placeId` in the post's order, wrapping around to skipped ones.
export function nextToConfirm(trip: Trip | undefined, postId: string, placeId = "") {
  const places = postPlaces(trip, postId);
  const at = places.findIndex((p) => p.id === placeId);
  return [...places.slice(at + 1), ...places.slice(0, Math.max(0, at))].find((p) => !isConfirmed(p));
}
// The post a place is being checked for: the one the traveler came from, else a post that has other places too.
export function checkingPost(trip: Trip | undefined, placeId: string, postId = "") {
  const place = trip?.importedPlaces?.find((p) => p.id === placeId);
  if (!place) return "";
  if (postId && place.sourcePostIds.includes(postId)) return postId;
  const many = place.sourcePostIds.filter((id) => postPlaces(trip, id).length > 1);
  return many.find((id) => nextToConfirm(trip, id, placeId)) || many[0] || "";
}
