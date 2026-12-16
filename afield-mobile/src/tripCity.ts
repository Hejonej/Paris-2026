// Which city of a multi-city chapter a shared post or saved place belongs to, read from its
// own words (caption, on-screen text, address). Never guesses beyond the chapter's cities.
import { findCity } from "./cities";
import { tripCities } from "./segments";
import type { Trip } from "./data";

type TripLike = Pick<Trip, "city" | "country" | "start" | "end" | "segments">;
const norm = (s: string) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLocaleLowerCase();

function names(city: string) {
  const found = findCity(city);
  return [...new Set([city, ...(found ? [found.name, ...found.aliases] : [])])]
    .map(norm)
    .filter((n) => n.length >= 2);
}
// Latin names must stand alone ("Sydney Road" in Melbourne still says Sydney, but "Sydneyside"
// should not); Korean/Chinese names are matched as written.
function mentions(text: string, name: string) {
  if (/^[a-z0-9 .'-]+$/.test(name)) return new RegExp(`(^|[^a-z])${name.replace(/[.'-]/g, "\\$&")}([^a-z]|$)`).test(text);
  return text.includes(name);
}

// The chapter city the text talks about most; "" when none (or a tie between cities).
export function guessTripCity(trip: TripLike, ...texts: (string | undefined)[]) {
  const text = norm(texts.filter(Boolean).join(" \n "));
  if (!text.trim()) return "";
  const scored = tripCities(trip)
    .map((c) => ({ city: c.city, score: names(c.city).filter((n) => mentions(text, n)).length }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
  if (!scored.length || (scored[1] && scored[1].score === scored[0].score)) return "";
  return scored[0].city;
}
export const multiCity = (trip: TripLike) => tripCities(trip).length > 1;

// The city a saved place is in: what its confirmed address names, else its own area when that
// is a chapter city (older places carry the chapter's first city as area, so the address wins).
// Single-city chapters: always that city.
export function placeCity(trip: TripLike, place: { area?: string; address?: string }) {
  if (!multiCity(trip)) return trip.city;
  const byAddress = guessTripCity(trip, place.address);
  if (byAddress) return byAddress;
  const area = place.area ? norm(place.area) : "";
  return tripCities(trip).map((c) => c.city).find((c) => area && names(c).includes(area)) || "";
}
