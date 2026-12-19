import type { Trip, Day, Entry } from "./data";
import { entryActivity } from "./activities";
import { entryLocation } from "./routing";
export function visitEligible(entry: Entry, trip: Trip) {
  const tag = entryActivity(entry, trip);
  return (
    !["stay", "transport"].includes(tag) &&
    !/^((meal|rest|flight|stay)-|(?:점심|저녁|휴식)-\d{4})/.test(
      entry.anchorKey || "",
    ) &&
    !!(entryLocation(entry) || entry.placeId)
  );
}
// Any entry can be ticked off as done (check-in, flight, meal...);
// only visitEligible places count as visited places, hearts and replanning.
export function dayVisits(trip: Trip, day: Day) {
  const places = day.items.filter((e) => visitEligible(e, trip));
  return {
    places,
    done: places.filter((e) => e.visitedOn === day.date),
    remaining: places.filter((e) => e.visitedOn !== day.date),
  };
}
export function setVisit(
  trips: Trip[],
  tripId: string,
  date: string,
  entryId: string,
  visited: boolean,
  _today?: string,
) {
  const fail = (message: string) => ({ ok: false, message, trips });
  const trip = trips.find((t) => t.id === tripId && !t.deletedAt),
    day = trip?.days.find((d) => d.date === date),
    entry = day?.items.find((e) => e.id === entryId);
  if (!trip || !day || !entry)
    return fail("완료할 일정을 찾지 못했어요.");
  const place = visitEligible(entry, trip);
  return {
    ok: true,
    message: visited
      ? place
        ? "다녀온 곳으로 표시했어요."
        : "완료로 표시했어요."
      : place
        ? "방문 표시를 취소했어요."
        : "완료 표시를 취소했어요.",
    trips: trips.map((t) =>
      t.id !== tripId
        ? t
        : {
            ...t,
            days: t.days.map((d) =>
              d.date !== date
                ? d
                : {
                    ...d,
                    items: d.items.map((e) => {
                      if (e.id !== entryId) return e;
                      const { visitedOn, ...rest } = e;
                      return visited ? { ...rest, visitedOn: date } : rest;
                    }),
                  },
            ),
          },
    ),
  };
}
