// What the schedule shows for one day, shared by the 일정 tab and the day's map so both use the same numbers.
import type { Day, Trip } from "./data";
import { entryActivity } from "./activities";
import { timedFlights } from "./planner";

/**
 * The landing that opens the day, shown on top. On a travel day (check out, fly out, land) the arrival
 * is an ordinary stop in its place, and this is empty.
 */
export function dayArrival(trip: Trip | undefined, day: Day | undefined) {
  const flights = timedFlights(trip?.planning?.flights || []).filter((f) => f.date === day?.date);
  const first = flights.filter((f) => f.kind === "arrival").sort((a, b) => a.time.localeCompare(b.time))[0];
  if (!day || !first) return {};
  const key = `flight-${first.id}-${day.date}`;
  if (
    flights.some((f) => f.kind === "departure" && f.time <= first.time) ||
    day.items.some((e) => e.anchorKey !== key && e.time < first.time)
  )
    return {};
  return { flight: first, entry: day.items.find((e) => e.anchorKey === key) };
}

/** Entry id -> its number in the day. Stays, moves and the arrival on top have none. */
export function stopNumbers(trip: Trip | undefined, day: Day, arrivalId?: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const e of day.items) {
    if (e.id === arrivalId) continue;
    const kind = entryActivity(e, trip);
    if (kind !== "stay" && kind !== "transport") out.set(e.id, out.size + 1);
  }
  return out;
}
