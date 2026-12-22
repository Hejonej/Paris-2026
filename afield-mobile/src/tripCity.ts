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

// The city a saved place is in: what its address names (an Australian state + postcode, which also
// settles "Sydney Rd, Brunswick VIC", or the city), else the city the traveler picked, else what its memo/description names, else its own area when that is a trip city (older places
// carry the trip's first city as area, so everything above wins over it).
// Single-city chapters: always that city.
// Australian addresses name the suburb and state ("Fitzroy VIC 3065"), rarely the city itself.
const STATE_OF: Record<string, string> = {
  melbourne: "vic", sydney: "nsw", uluru: "nt", darwin: "nt", alice: "nt", brisbane: "qld",
  "gold coast": "qld", cairns: "qld", perth: "wa", adelaide: "sa", hobart: "tas", canberra: "act",
};
function cityByState(trip: TripLike, address?: string) {
  const m = address?.match(/(?:^|[^A-Za-z])(VIC|NSW|NT|QLD|WA|SA|TAS|ACT)\s*\d{4}(?!\d)/);
  if (!m) return "";
  const state = m[1].toLowerCase();
  const hits = tripCities(trip).filter((c) => {
    const key = norm(findCity(c.city)?.name || c.city);
    return STATE_OF[key] === state || Object.entries(STATE_OF).some(([k, v]) => v === state && key.startsWith(k));
  });
  return hits.length === 1 ? hits[0].city : "";
}

export function placeCity(
  trip: TripLike,
  place: { area?: string; address?: string; note?: string; description?: string; city?: string },
) {
  if (!multiCity(trip)) return trip.city;
  const byAddress = cityByState(trip, place.address) || guessTripCity(trip, place.address);
  if (byAddress) return byAddress;
  // The city the traveler picked, as long as it is still in the trip.
  const own = place.city ? norm(place.city) : "";
  const chosen = own && tripCities(trip).find((c) => names(c.city).includes(own));
  if (chosen) return chosen.city;
  // The user's memo or the post's words ("멜번에서 가장 기억에 남은…") before the old default area.
  const byWords = guessTripCity(trip, place.note, place.description);
  if (byWords) return byWords;
  const area = place.area ? norm(place.area) : "";
  return tripCities(trip).map((c) => c.city).find((c) => area && names(c).includes(area)) || "";
}

/**
 * The trip a shared post most likely belongs to: one whose city the post's own words name
 * (caption, title, on-screen text, an area hint). Upcoming or current trips win over past ones,
 * then the nearest start. "" when no trip's city is named, so the post stays in 내 보관함.
 */
export function suggestTrip<T extends TripLike & { id: string }>(
  trips: T[],
  today: string,
  ...texts: (string | undefined)[]
): string {
  const text = norm(texts.filter(Boolean).join(" \n "));
  if (!text.trim()) return "";
  const hits = trips.filter((t) =>
    tripCities(t).some((c) => names(c.city).some((n) => mentions(text, n))),
  );
  if (!hits.length) return "";
  const rank = (t: T) => (t.end && t.end < today ? 1 : 0);
  hits.sort((a, b) => rank(a) - rank(b) || (a.start || "9999").localeCompare(b.start || "9999"));
  return hits[0].id;
}
