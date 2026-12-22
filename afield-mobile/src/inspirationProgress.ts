import type { Trip } from "./data";
// Completion means a source post has at least one linked place in this trip's schedule.
// Saving a candidate or confirming its address alone never completes a post.
export function inspirationProgress(trip?: Trip) {
  const posts = trip?.inspirations || [];
  const scheduledPlaces = new Set(
    trip?.days.flatMap((d) =>
      d.items.flatMap((e) =>
        e.placeId
          ? [e.placeId]
          : e.location?.placeId
            ? [e.location.placeId]
            : [],
      ),
    ) || [],
  );
  const completedPostIds = new Set(
    trip?.importedPlaces
      ?.filter(
        (p) => p.matchStatus === "confirmed" && scheduledPlaces.has(p.id),
      )
      .flatMap((p) => p.sourcePostIds) || [],
  );
  return {
    posts,
    completedPostIds,
    pendingPosts: posts.filter((p) => !completedPostIds.has(p.id)),
  };
}

// "봤음": saved a place from it, or marked it as having none. Separate from completion above.
export function postSeen(trip: Trip | undefined, postId: string) {
  const post = trip?.inspirations?.find((p) => p.id === postId);
  return !!post?.reviewed || !!trip?.importedPlaces?.some((p) => p.sourcePostIds.includes(postId));
}
export function reviewProgress(trip?: Trip) {
  const posts = trip?.inspirations || [];
  const left = posts.filter((p) => !postSeen(trip, p.id));
  return { total: posts.length, seen: posts.length - left.length, left };
}
// The next post still to look at, after `currentId` in import order (wrapping around).
export function nextPostToReview(trip: Trip | undefined, currentId?: string) {
  return nextPostsToReview(trip, currentId, 1)[0];
}
export function nextPostsToReview(trip: Trip | undefined, currentId: string | undefined, count: number) {
  const posts = trip?.inspirations || [];
  const at = currentId ? posts.findIndex((p) => p.id === currentId) : -1;
  const order = [...posts.slice(at + 1), ...posts.slice(0, Math.max(0, at))];
  const out: typeof posts = [];
  for (const p of order) {
    if (out.length >= count) break;
    if (p.id !== currentId && !postSeen(trip, p.id)) out.push(p);
  }
  return out;
}
export function markPostReviewed(trips: Trip[], tripId: string, postId: string, how: "skipped" | "saved" | undefined) {
  const trip = trips.find((t) => t.id === tripId && !t.deletedAt);
  if (!trip?.inspirations?.some((p) => p.id === postId))
    return { trips, ok: false, message: "게시물을 찾을 수 없어요." };
  return {
    ok: true,
    message: "",
    trips: trips.map((t) =>
      t.id === tripId
        ? { ...t, inspirations: t.inspirations!.map((p) => (p.id === postId ? { ...p, reviewed: how } : p)) }
        : t,
    ),
  };
}
