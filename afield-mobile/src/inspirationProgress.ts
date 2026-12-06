import type {
  Trip,
  InspirationPost,
  ImportedPlace,
  ExtractedCandidate,
} from "./data";
import { nameKey } from "./instagram";

// A post is a source, never a place. Reviewing a post means deciding, for each
// extracted name, whether it is a place to keep (then confirming its address)
// or not a place. Scheduling is a separate, later step and is not required to
// finish reviewing a post.
export type PostStatus = "new" | "in_progress" | "done";
export type PostReview = {
  post: InspirationPost;
  saved: ImportedPlace[];
  unconfirmed: ImportedPlace[];
  confirmed: ImportedPlace[];
  remaining: ExtractedCandidate[];
  skipped: ExtractedCandidate[];
  status: PostStatus;
  scheduled: boolean;
};

const list = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];

function scheduledPlaceIds(trip?: Trip) {
  return new Set(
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
}

export function candidateSaved(
  saved: ImportedPlace[],
  candidate: ExtractedCandidate,
) {
  return saved.some(
    (p) =>
      list(p.sourceCandidateIds).includes(candidate.id) ||
      nameKey(p.name) === nameKey(candidate.name),
  );
}

export function reviewPost(
  trip: Trip | undefined,
  post: InspirationPost,
  scheduledIds = scheduledPlaceIds(trip),
): PostReview {
  const saved =
    trip?.importedPlaces?.filter((p) => p.sourcePostIds.includes(post.id)) ||
    [];
  const skippedIds = list(post.skippedCandidateIds);
  const open = post.candidates.filter((c) => !candidateSaved(saved, c));
  const remaining = open.filter((c) => !skippedIds.includes(c.id));
  const skipped = open.filter((c) => skippedIds.includes(c.id));
  const unconfirmed = saved.filter((p) => p.matchStatus !== "confirmed");
  const confirmed = saved.filter((p) => p.matchStatus === "confirmed");
  const touched = saved.length > 0 || skipped.length > 0 || !!post.reviewed;
  const status: PostStatus =
    touched && !remaining.length && !unconfirmed.length
      ? "done"
      : touched
        ? "in_progress"
        : "new";
  return {
    post,
    saved,
    unconfirmed,
    confirmed,
    remaining,
    skipped,
    status,
    scheduled: confirmed.some((p) => scheduledIds.has(p.id)),
  };
}

export function inspirationProgress(trip?: Trip) {
  const posts = trip?.inspirations || [];
  const scheduledIds = scheduledPlaceIds(trip);
  const reviews = posts.map((p) => reviewPost(trip, p, scheduledIds));
  const byId = new Map(reviews.map((r) => [r.post.id, r]));
  const pendingPosts = reviews
    .filter((r) => r.status !== "done")
    .map((r) => r.post);
  const donePostIds = new Set(
    reviews.filter((r) => r.status === "done").map((r) => r.post.id),
  );
  // Posts with at least one confirmed place already in the schedule.
  const completedPostIds = new Set(
    reviews.filter((r) => r.scheduled).map((r) => r.post.id),
  );
  const unconfirmedPlaces: { place: ImportedPlace; post: InspirationPost }[] =
    [];
  const seen = new Set<string>();
  for (const r of reviews)
    for (const place of r.unconfirmed)
      if (!seen.has(place.id)) {
        seen.add(place.id);
        unconfirmedPlaces.push({ place, post: r.post });
      }
  const confirmedPlaces = new Set(
    reviews.flatMap((r) => r.confirmed.map((p) => p.id)),
  ).size;
  // Posts nobody has chosen from yet, for fast triage of large imports.
  const untouchedPosts = reviews
    .filter((r) => r.status === "new")
    .map((r) => r.post);
  return {
    posts,
    reviews: byId,
    pendingPosts,
    donePostIds,
    completedPostIds,
    unconfirmedPlaces,
    untouchedPosts,
    confirmedPlaces,
  };
}

export type NextStep =
  | {
      kind: "place";
      place: ImportedPlace;
      post: InspirationPost;
      samePost: boolean;
    }
  | { kind: "choose"; post: InspirationPost; samePost: boolean }
  | { kind: "done" };

// What to do after finishing something in `postId` (optionally on `placeId`).
// Stay inside the same post first, then move to the next post in import order.
export function nextStep(
  trip: Trip | undefined,
  postId: string,
  placeId = "",
): NextStep {
  const posts = trip?.inspirations || [];
  const index = posts.findIndex((p) => p.id === postId);
  const scheduledIds = scheduledPlaceIds(trip);
  if (index >= 0) {
    const current = reviewPost(trip, posts[index], scheduledIds);
    const place = current.unconfirmed.find((p) => p.id !== placeId);
    if (place)
      return { kind: "place", place, post: current.post, samePost: true };
    if (current.remaining.length)
      return { kind: "choose", post: current.post, samePost: true };
  }
  const ordered =
    index >= 0 ? [...posts.slice(index + 1), ...posts.slice(0, index)] : posts;
  for (const post of ordered) {
    const r = reviewPost(trip, post, scheduledIds);
    if (r.status === "done") continue;
    // A post with saved-but-unverified places continues at its address check;
    // otherwise its names still need choosing.
    const place = r.unconfirmed.find((p) => p.id !== placeId);
    if (place && !r.remaining.length)
      return { kind: "place", place, post, samePost: false };
    return { kind: "choose", post, samePost: false };
  }
  return { kind: "done" };
}
