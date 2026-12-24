// Which picture stands for a trip: the traveler's own choice, else the city (the one they are in
// today while travelling), and for a finished trip their own latest photo.
import { cover } from "./data";
import type { Trip } from "./data";
import { citiesOn, cityName, tripSegments } from "./segments";
import type { PhotoTarget } from "./placePhotos";

export type TripTime = "now" | "soon" | "idea" | "past";
export const tripTime = (t: Pick<Trip, "start" | "end">, today: string): TripTime =>
  !t.start ? "idea" : today < t.start ? "soon" : today > t.end ? "past" : "now";

/** On screen in this order: travelling, next to leave, ideas without dates, then the latest trips back. */
export function tripShelf(trips: Trip[], today: string) {
  const of = (k: TripTime) => trips.filter((t) => tripTime(t, today) === k);
  const now = of("now").sort((a, b) => b.start.localeCompare(a.start));
  const soon = of("soon").sort((a, b) => a.start.localeCompare(b.start));
  const past = of("past").sort((a, b) => b.end.localeCompare(a.end));
  const line = [...now, ...soon, ...of("idea").reverse()];
  // The trip shown big: the one being lived or prepared, and the last one back when there is none.
  const main = line[0] || past[0];
  return { main, ahead: line.filter((t) => t !== main), past: past.filter((t) => t !== main) };
}

export const cityPhoto = (city: string, country?: string): PhotoTarget | undefined =>
  city.trim() ? { query: [cityName(city.trim()), country].filter(Boolean).join(", ") } : undefined;

export function tripCover(trip: Trip, today: string): { uri: string; google?: PhotoTarget } {
  if (trip.coverUri) return { uri: trip.coverUri };
  const time = tripTime(trip, today);
  const own = time === "past" ? [...(trip.journal || [])].reverse().find((j) => j.photoUri)?.photoUri : undefined;
  if (own) return { uri: own };
  const here = time === "now" ? citiesOn(trip, today).at(-1) : undefined;
  const first = tripSegments(trip)[0];
  const city = here || first;
  return { uri: cover(city.city), google: cityPhoto(city.city, city.country || trip.country) };
}

const day = (d: string) => `${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일`;
/** `short`: "2026.12.18 – 2027.1.2", for narrow lines. */
export function dateRange(start: string, end: string, short = false) {
  if (!start) return "날짜 미정";
  if (short) {
    const dot = (d: string, year: boolean) => `${year ? `${d.slice(0, 4)}.` : ""}${Number(d.slice(5, 7))}.${Number(d.slice(8, 10))}`;
    return start === end ? dot(start, true) : `${dot(start, true)} – ${dot(end, start.slice(0, 4) !== end.slice(0, 4))}`;
  }
  if (start === end) return `${start.slice(0, 4)}년 ${day(start)}`;
  return start.slice(0, 4) === end.slice(0, 4)
    ? `${start.slice(0, 4)}년 ${day(start)} – ${start.slice(0, 7) === end.slice(0, 7) ? `${Number(end.slice(8, 10))}일` : day(end)}`
    : `${start.slice(0, 4)}년 ${day(start)} – ${end.slice(0, 4)}년 ${day(end)}`;
}
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
