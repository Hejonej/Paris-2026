import { findCity } from "./cities";
import { citiesOn, tripCities, tripSegments } from "./segments";
import type { SavedTip } from "./postReading";
import type { Trip } from "./data";

// When a saved tip shows (decided 12-21: "둘 다"): city tips on the day you arrive in that city,
// and as a small "꿀팁 N" on the other days there; prep tips on the trip's home screen until it
// starts. Once travelling, prep tips move to the end of their city's "꿀팁 N" so none disappear.
type TripLike = Pick<Trip, "id" | "city" | "country" | "start" | "end" | "segments">;
const cityKey = (c: string) => (findCity(c)?.name || c).normalize("NFKC").toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

export function sameCity(a: string, b: string) {
  const x = cityKey(a);
  return x.length > 1 && x === cityKey(b);
}
// Tips that belong to this trip: saved to it, or saved with no trip for one of its cities.
export function tripTips(tips: SavedTip[], trip: TripLike) {
  const cities = tripCities(trip).map((c) => c.city);
  return tips.filter((t) => t.tripId === trip.id || (!t.tripId && cities.some((c) => sameCity(c, t.city))));
}
const started = (trip: TripLike, today: string) => !!trip.start && today >= trip.start;
// Tips for the cities of this day; `arrival` = the first day of that city in the trip, when there
// is a city tip to show in full (a prep tip alone stays behind the small "꿀팁 N").
export function dayTips(tips: SavedTip[], trip: TripLike, date: string, today: string) {
  const all = tripTips(tips, trip);
  const mine = [...all.filter((t) => t.kind === "city"), ...(started(trip, today) ? all.filter((t) => t.kind === "prep") : [])];
  const single = tripCities(trip).length === 1;
  const out: { city: string; tips: SavedTip[]; arrival: boolean }[] = [];
  for (const c of citiesOn(trip, date)) {
    const list = mine.filter((t) => single || !t.city || sameCity(t.city, c.city));
    if (!list.length || out.some((o) => sameCity(o.city, c.city))) continue;
    const first = tripSegments(trip)
      .filter((s) => sameCity(s.city, c.city))
      .map((s) => s.start)
      .sort()[0];
    out.push({ city: c.city, tips: list, arrival: list[0].kind === "city" && (first || trip.start) === date });
  }
  return out;
}
// "출발 전 챙길 것": only until the trip starts.
export const prepTips = (tips: SavedTip[], trip: TripLike, today: string) =>
  started(trip, today) ? [] : tripTips(tips, trip).filter((t) => t.kind === "prep");
