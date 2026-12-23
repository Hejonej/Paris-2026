// Opening hours carried along with a trip while a plan is being made. They sit under a symbol, so
// copies of the trip keep them but they are never saved (Google allows storing only place ids).
import type { Trip } from "./data";
import { hoursOn, type PlaceHours } from "./placeHours";

const HOURS = Symbol("openingHours");
/** A visit needs at least this much time before closing. */
const LAST_ENTRY = 30;
export type HoursById = Record<string, PlaceHours>;

export function withHours(trip: Trip, hours: HoursById): Trip {
  return { ...trip, [HOURS]: hours } as Trip;
}
const all = (trip: Trip) => (trip as { [HOURS]?: HoursById })[HOURS];
export const hoursOf = (trip: Trip, placeId?: string): PlaceHours | undefined => (placeId ? all(trip)?.[placeId] : undefined);
export const hasHours = (trip: Trip) => Object.keys(all(trip) || {}).length > 0;

/** "" when the place can be visited then, or when its hours are not known. */
export function shutAt(trip: Trip, placeId: string | undefined, date: string, t: number): "" | "day" | "time" {
  const h = hoursOf(trip, placeId);
  if (!h) return "";
  const day = hoursOn(h, date);
  if (day.kind === "unknown" || day.kind === "allday") return "";
  if (day.kind === "closed") return "day";
  return day.spans.some((s) => s.open <= t && t + LAST_ENTRY <= s.close) ? "" : "time";
}

export const closedOn = (trip: Trip, placeId: string, date: string) => {
  const h = hoursOf(trip, placeId);
  return !!h && hoursOn(h, date).kind === "closed";
};

/** Short hours for the AI: "08:00–17:00" when every date is alike, otherwise each date on its own. */
export function hoursForAi(trip: Trip, placeId: string, dates: string[]): string | undefined {
  const h = hoursOf(trip, placeId);
  if (!h || !dates.length) return undefined;
  const days = dates.map((d) => {
    const x = hoursOn(h, d);
    return x.kind === "unknown" ? "" : x.kind === "closed" ? "CLOSED" : x.kind === "allday" ? "24h" : x.text.replace("부터", "–late");
  });
  if (days.every((d) => !d)) return undefined;
  if (days.every((d) => d === days[0])) return days[0];
  return dates.map((d, i) => `${d.slice(5)} ${days[i]}`).join("; ");
}
