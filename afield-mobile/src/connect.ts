// Never ask twice: places saved before (내 보관함 or another trip) that belong to a new trip's cities.
// Nothing moves on its own. The traveler connects them, and can take that back.
import { addPostToTrip, libraryCandidateId, libraryPost } from "./inbox";
import type { InboxState } from "./inbox";
import { placeKey } from "./capture";
import { cityName, tripCities } from "./segments";
import { guessTripCity, multiCity, placeCity } from "./tripCity";
import type { ImportedPlace, InspirationPost, Trip } from "./data";

export type SavedPick = {
  key: string;
  name: string;
  /** Where it was saved: a trip's name or 내 보관함. */
  from: string;
  /** From another trip: the place as it is there, so a checked address is not asked for again. */
  place?: ImportedPlace;
  posts: InspirationPost[];
  libraryId?: string;
};

export function savedFor(trips: Trip[], inbox: InboxState, trip: Trip, today: string): SavedPick[] {
  const cities = new Set(tripCities(trip).map((c) => cityName(c.city).toLowerCase()));
  const have = new Set((trip.importedPlaces || []).map((p) => placeKey(p.name)));
  const found = new Map<string, SavedPick>();
  for (const t of trips) {
    if (t.id === trip.id || t.deletedAt) continue;
    // A one-city trip elsewhere cannot hold a place of this one.
    if (!tripCities(t).some((c) => cities.has(cityName(c.city).toLowerCase()))) continue;
    const saved = new Set(t.candidates);
    const over = !!t.end && t.end < today;
    // Been there, or already on the plan of a trip still to come.
    const taken = new Set(
      t.days.flatMap((d) => d.items.filter((e) => e.visitedOn || !over).map((e) => e.placeId || e.location?.placeId)),
    );
    for (const p of t.importedPlaces || []) {
      const key = placeKey(p.name);
      if (!saved.has(p.id) || taken.has(p.id) || have.has(key)) continue;
      if (!cities.has(cityName(placeCity(t, p)).toLowerCase())) continue;
      const known = found.get(key);
      if (known && (known.place?.matchStatus === "confirmed" || p.matchStatus !== "confirmed")) continue;
      found.set(key, {
        key,
        name: p.name,
        from: t.name,
        place: p,
        posts: (t.inspirations || []).filter((i) => p.sourcePostIds.includes(i.id)),
      });
    }
  }
  for (const p of inbox.library) {
    const key = placeKey(p.name);
    if (have.has(key) || found.has(key)) continue;
    if (!guessTripCity(trip, p.area) && !guessTripCity(trip, p.name, p.query)) continue;
    const post = libraryPost(inbox, p.id);
    if (post) found.set(key, { key, name: p.name, from: "내 보관함", posts: [post], libraryId: p.id });
  }
  return [...found.values()];
}

export function connectSaved(trips: Trip[], tripId: string, picks: SavedPick[]) {
  let next = trips;
  let added = 0;
  for (const pick of picks) {
    const trip = next.find((t) => t.id === tripId && !t.deletedAt);
    if (!trip) return { trips, ok: false, added: 0, message: "여행을 찾을 수 없어요." };
    if (pick.libraryId) {
      const post = pick.posts[0];
      const r = post && addPostToTrip(next, tripId, post, [libraryCandidateId(post, pick.name)]);
      if (!r?.ok) continue;
      next = r.trips;
      added++;
      continue;
    }
    const own = trip.importedPlaces || [];
    if (!pick.place || own.some((p) => placeKey(p.name) === pick.key)) continue;
    let id = pick.place.id;
    while (own.some((p) => p.id === id)) id += "x";
    const { revisitOf: _again, ...place } = pick.place;
    const posts = pick.posts.filter((p) => !(trip.inspirations || []).some((i) => i.id === p.id));
    const connected: ImportedPlace = {
      ...place,
      id,
      ...(multiCity(trip) && !place.city ? { city: guessTripCity(trip, place.address, place.area) || undefined } : {}),
    };
    next = next.map((t) =>
      t.id === tripId
        ? {
            ...t,
            importedPlaces: [...own, connected],
            candidates: [...t.candidates, id],
            ...(posts.length ? { inspirations: [...(t.inspirations || []), ...posts] } : {}),
          }
        : t,
    );
    added++;
  }
  return added
    ? { trips: next, ok: true, added, message: `${added}곳을 연결했어요.` }
    : { trips, ok: false, added: 0, message: "연결할 장소를 골라 주세요." };
}
