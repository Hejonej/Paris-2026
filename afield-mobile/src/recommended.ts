// "여러 게시물이 추천한 곳": how many different saved posts name each place.
// Used as a preference when a plan cannot fit everything, after the traveler's own 꼭 가기.
import type { ImportedPlace, Trip } from "./data";
import { findDuplicates, keeperOf } from "./duplicates";

const cache = new WeakMap<Trip, Map<string, number>>();

/** Different posts per saved place. Copies not merged yet count together, on the one that would stay. */
export function recommendCounts(trip?: Trip): Map<string, number> {
  if (!trip) return new Map();
  const known = cache.get(trip);
  if (known) return known;
  // Instagram links differ only by tracking parameters; elsewhere (YouTube ?v=) the query is the post.
  const link = (u = "") => (/instagram\.com/i.test(u) ? u.split(/[?#]/)[0].replace(/\/$/, "") : u);
  const url = new Map((trip.inspirations || []).map((p) => [p.id, link(p.url)]));
  // The same post saved twice (shared again, or from the JSON) is one recommendation.
  const posts = (p: ImportedPlace) => p.sourcePostIds.map((id) => url.get(id) || id);
  const found = new Map((trip.importedPlaces || []).map((p) => [p.id, new Set(posts(p))]));
  const copies = new Set<string>();
  for (const [a, b] of findDuplicates(trip)) {
    const [keep, drop] = keeperOf(trip, a, b);
    copies.add(drop.id);
    for (const post of posts(drop)) found.get(keep.id)!.add(post);
  }
  const counts = new Map([...found].map(([id, set]) => [id, copies.has(id) ? 0 : set.size]));
  cache.set(trip, counts);
  return counts;
}

/** The count when it says something (2 posts or more), else 0. */
export function recommendedTimes(trip: Trip | undefined, id?: string) {
  const n = (id && recommendCounts(trip).get(id)) || 0;
  return n >= 2 ? n : 0;
}

/** Sort: 꼭 가기 first, then the most recommended; everything else keeps its order. */
export function byPriority(trip: Trip) {
  const must = new Set(trip.planning?.mustIds || []);
  const rank = (id: string) => (must.has(id) ? Infinity : recommendedTimes(trip, id));
  return (a: string, b: string) => (rank(a) === rank(b) ? 0 : rank(b) > rank(a) ? 1 : -1);
}
