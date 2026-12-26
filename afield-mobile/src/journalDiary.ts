// 기록 as a travel diary: saved records arranged by day and place. Read-only; stored records are never changed here.
import type { JournalEntry, Trip } from "./data";
import { cityName, citiesOn } from "./segments";
import { skippedSpots, skippedStops } from "./skipped";
import { dayVisits } from "./visits";

/** Everything written about one place on one day (a place can hold several records, one photo each). */
export type DiaryStop = { key: string; placeName: string; photos: JournalEntry[]; records: JournalEntry[] };
export type DiaryDay = { date: string; city: string; stops: DiaryStop[]; photos: JournalEntry[]; visited: number; missed: string[] };

/** Latest day first; inside a day, the order of the itinerary, then the order written. */
export function diaryDays(trip: Trip): DiaryDay[] {
  const byDate = new Map<string, JournalEntry[]>();
  for (const r of trip.journal || []) byDate.set(r.date, [...(byDate.get(r.date) || []), r]);
  // A day with nothing written still shows the places that were missed.
  for (const x of skippedStops(trip)) if (!byDate.has(x.date) && trip.days.some((d) => d.date === x.date)) byDate.set(x.date, []);
  return [...byDate]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([date, records]) => {
      const day = trip.days.find((d) => d.date === date);
      // A place since moved off this day goes after the ones still on it.
      const order = (r: JournalEntry) => {
        const i = day ? day.items.findIndex((e) => e.id === r.entryId) : -1;
        return i < 0 ? Number.MAX_SAFE_INTEGER : i;
      };
      const stops = new Map<string, DiaryStop>();
      for (const r of [...records].sort((a, b) => order(a) - order(b) || a.createdAt.localeCompare(b.createdAt))) {
        const stop = stops.get(r.entryId) || { key: date + r.entryId, placeName: r.placeName, photos: [], records: [] };
        stop.records.push(r);
        if (r.photoUri) stop.photos.push(r);
        stops.set(r.entryId, stop);
      }
      const list = [...stops.values()];
      return {
        date,
        city: cityName(citiesOn(trip, date).at(-1)?.city || ""),
        stops: list,
        photos: list.flatMap((s) => s.photos),
        visited: day ? dayVisits(trip, day).done.length : 0,
        missed: day ? [...skippedSpots(trip, day).values()].flat().map((x) => x.entry.name) : [],
      };
    });
}

/**
 * Where to look for a saved photo. iOS can move the app's document folder when the app is updated,
 * which leaves the stored absolute path stale, so the same file is also tried in today's folder.
 */
export function photoSources(uri: string, documentDirectory: string | null | undefined): string[] {
  const file = uri.match(/\/journal-photos\/([^/?#]+)$/)?.[1];
  const moved = file && documentDirectory ? `${documentDirectory}journal-photos/${file}` : "";
  return moved && moved !== uri ? [uri, moved] : [uri];
}
