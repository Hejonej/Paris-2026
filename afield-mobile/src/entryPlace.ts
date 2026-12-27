// A stop on the schedule that is not tied to a saved place (typed, pasted or added by the AI) still
// opens the same place screen as the others.
import type { Entry, ImportedPlace, InspirationPost, Place, Trip } from "./data";
import { PICKED_FROM_POST, tripPlaces } from "./data";
import { entryLocation, notePlace, typedLine } from "./routing";
import { citiesOn } from "./segments";
import { placeCity } from "./tripCity";

const PREFIX = "entry:";
export const isEntryPlace = (placeId?: string) => !!placeId?.startsWith(PREFIX);
const key = (v = "") => v.normalize("NFKC").toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** The city a stop is in: its address first, else the city of that day (the arrival city on a travel day). */
export function entryCity(trip: Trip, date: string, entry?: Entry): string {
  const query = entry && entryLocation(entry)?.query;
  const on = citiesOn(trip, date);
  return (query && placeCity(trip, { address: query })) || on[on.length - 1]?.city || trip.city;
}

/** Saved places with the same name, leaving out one known to be in another city (a chain's other shop). */
function namesakes(trip: Trip, date: string, entry: Entry): ImportedPlace[] {
  const names = [entry.name, entryLocation(entry)?.label].map(key).filter((n) => n.length >= 2);
  const city = entryCity(trip, date, entry);
  return (trip.importedPlaces || []).filter((p) => {
    if (!names.includes(key(p.name))) return false;
    const other = placeCity(trip, p);
    return !other || other === city;
  });
}

/** What tapping a stop's name opens on the place screen; undefined when no place is chosen for it yet. */
export function placeIdOfEntry(trip: Trip, date: string, entry: Entry): string | undefined {
  const id = entry.placeId || entry.location?.placeId;
  if (id && tripPlaces(trip).some((p) => p.id === id)) return id;
  const twin = namesakes(trip, date, entry).find((p) => p.matchStatus === "confirmed");
  if (twin) return twin.id;
  return entryLocation(entry)?.query.trim() ? PREFIX + entry.id : undefined;
}

/** What a stop says about itself, leaving out a repeated address and the app's own "check it" line. */
function ownLine(entry: Entry): string {
  const location = entryLocation(entry);
  const line = location?.description.trim() || "";
  return typedLine(entry) || (!location || line === PICKED_FROM_POST || key(line) === key(location.query) ? "" : line);
}

/** Where a stop's memo is kept: on the saved place (every day that goes there shows it) or on this stop only. */
export type StopMemo = { placeId?: string; text: string; max: number };
/**
 * The memo to edit from the schedule. `own`: the stop's own line, when that is the text that was tapped.
 * Without it: the saved place's memo first, since that is the one the schedule shows on top.
 */
export function stopMemo(trip: Trip, entry: Entry, own = false): StopMemo {
  const place = own ? undefined : notePlace(entry, trip);
  if (place && (place.note?.trim() || !typedLine(entry))) return { placeId: place.id, text: place.note?.trim() || "", max: 1000 };
  return { text: ownLine(entry), max: 500 };
}

export type EntryPlace = Place & { address: string; city: string; line: string };
/** The place screen's facts, read from the stop itself. */
export function entryPlace(trip: Trip | undefined, placeId: string): EntryPlace | undefined {
  if (!trip || !isEntryPlace(placeId)) return undefined;
  for (const day of trip.days) {
    const entry = day.items.find((e) => PREFIX + e.id === placeId);
    const location = entry && entryLocation(entry);
    if (!entry || !location) continue;
    const name = location.label.trim() || entry.name;
    const query = location.query.trim();
    const bare = query.toLocaleLowerCase().startsWith(name.toLocaleLowerCase() + ",") ? query.slice(name.length + 1).trim() : query;
    const line = ownLine(entry);
    return {
      id: placeId, name, query, address: bare || query, line, city: entryCity(trip, day.date, entry),
      category: entry.customTag || "", area: "", description: "", image: "",
    };
  }
  return undefined;
}

/**
 * Saved posts behind such a stop. `from`: a post this place was found in. `named`: a post whose
 * words name it, which is weaker, so the screen says so.
 */
export function entryPosts(trip: Trip | undefined, placeId: string): { posts: InspirationPost[]; kind: "from" | "named" } {
  const none = { posts: [], kind: "from" as const };
  const day = isEntryPlace(placeId) ? trip?.days.find((d) => d.items.some((e) => PREFIX + e.id === placeId)) : undefined;
  if (!trip || !day) return none;
  const entry = day.items.find((e) => PREFIX + e.id === placeId)!;
  const posts = trip.inspirations || [];
  const ids = new Set(namesakes(trip, day.date, entry).flatMap((p) => p.sourcePostIds));
  const names = [...new Set([entry.name, entryLocation(entry)?.label || ""].map((n) => n.trim().toLocaleLowerCase()))].filter(
    (n) => key(n).length >= (/^[\x20-\x7e]+$/.test(n) ? 6 : 4),
  );
  const keys = names.map(key);
  const from = posts.filter((p) => ids.has(p.id) || p.candidates.some((c) => keys.includes(key(c.name))));
  if (from.length) return { posts: from, kind: "from" };
  const named = posts.filter((p) => {
    const text = `${p.name}\n${p.caption}`.toLocaleLowerCase();
    return names.some((n) => {
      const at = text.indexOf(n);
      return at >= 0 && !(/[a-z0-9]/.test(n[0]) && /[a-z0-9]/.test(text[at - 1] || "")) && !(/[a-z0-9]$/.test(n) && /[a-z0-9]/.test(text[at + n.length] || ""));
    });
  });
  return { posts: named.slice(0, 10), kind: "named" };
}
