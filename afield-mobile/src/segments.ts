import { airports } from "./airports";
import { findCity } from "./cities";
import { validDate } from "./tripEditing";
import type { Trip, TripSegment } from "./data";
import type { Flight } from "./planner";

export const MAX_SEGMENTS = 20;
type CityRef = { city: string; country?: string };

export function validSegment(s: any): s is TripSegment {
  return (
    !!s &&
    typeof s.id === "string" &&
    s.id.length <= 80 &&
    typeof s.city === "string" &&
    !!s.city.trim() &&
    s.city.length <= 60 &&
    (s.country === undefined || (typeof s.country === "string" && s.country.length <= 60)) &&
    validDate(s.start) &&
    validDate(s.end) &&
    s.start <= s.end
  );
}
export function validSegmentList(list: unknown): list is TripSegment[] {
  return Array.isArray(list) && list.length <= MAX_SEGMENTS && list.every(validSegment);
}

// Older chapters have no segments: the whole trip is one city.
export function tripSegments(trip: Pick<Trip, "city" | "country" | "start" | "end" | "segments">): TripSegment[] {
  if (trip.segments?.length) return trip.segments;
  return [{ id: "main", city: trip.city, country: trip.country, start: trip.start, end: trip.end }];
}
export function tripCities(trip: Pick<Trip, "city" | "country" | "start" | "end" | "segments">): CityRef[] {
  const seen = new Set<string>();
  return tripSegments(trip)
    .map((s) => ({ city: s.city, country: s.country }))
    .filter((c) => {
      const k = c.city.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
}
// How a city is shown: its proper name when known ("uluru" → "Uluru"), else as typed with a capital.
export const cityName = (city: string) =>
  findCity(city)?.name || (city ? city[0].toLocaleUpperCase() + city.slice(1) : city);
export const cityLabel = (trip: Pick<Trip, "city" | "country" | "start" | "end" | "segments">) =>
  tripCities(trip)
    .map((c) => cityName(c.city))
    .join(" · ");
// On a travel day both cities apply (morning in one, evening in the other).
export function citiesOn(trip: Pick<Trip, "city" | "country" | "start" | "end" | "segments">, date: string): CityRef[] {
  if (!trip.segments?.length) return [{ city: trip.city, country: trip.country }];
  const hits = trip.segments.filter((s) => s.start <= date && date <= s.end);
  return hits.length ? hits.map((s) => ({ city: s.city, country: s.country })) : [{ city: trip.city, country: trip.country }];
}

export function segmentError(trip: Pick<Trip, "start" | "end">, list: TripSegment[]): string {
  if (!validSegmentList(list)) return "구간의 도시와 날짜를 확인해 주세요.";
  if (list.some((s) => !s.city.trim())) return "구간마다 도시를 입력해 주세요.";
  if (trip.start && list.some((s) => s.start < trip.start || s.end > trip.end))
    return "구간 날짜는 여행 날짜 안에서 정해 주세요.";
  const sorted = [...list].sort((a, b) => a.start.localeCompare(b.start));
  if (sorted.some((s, i) => i > 0 && s.start < sorted[i - 1].end))
    return "구간 날짜가 겹쳐요. 이동하는 날만 앞뒤 구간에 함께 넣을 수 있어요.";
  return "";
}

export function setSegments(trips: Trip[], id: string, list: TripSegment[]) {
  const trip = trips.find((t) => t.id === id);
  if (!trip) return { trips, ok: false, message: "여행 정보를 찾을 수 없어요." };
  const cleaned = list.map((s) => ({
    ...s,
    city: s.city.trim(),
    country: s.country?.trim() || undefined,
  }));
  const error = segmentError(trip, cleaned);
  if (error) return { trips, ok: false, message: error };
  const sorted = cleaned.sort((a, b) => a.start.localeCompare(b.start));
  const next: Trip = sorted.length
    ? { ...trip, segments: sorted, city: sorted[0].city, country: sorted[0].country ?? trip.country }
    : { ...trip, segments: undefined };
  return {
    trips: trips.map((t) => (t.id === id ? next : t)),
    ok: true,
    message: sorted.length > 1 ? `도시 구간 ${sorted.length}개를 저장했어요.` : "도시 구간을 저장했어요.",
  };
}

// "시드니 킹스포드 스미스 공항 · SYD" / "인천국제공항 · ICN" → the city the airport serves.
export function airportCity(label: string): CityRef | undefined {
  const code = label.match(/\b([A-Z]{3})\s*$/)?.[1];
  const entry = code ? airports.find((a) => a[0] === code) : undefined;
  const guesses = entry
    ? [entry[3].split("/")[0], entry[4].split(" ")[0]]
    : [label.replace(/\s*·\s*[A-Z]{3}\s*$/, "").split(/\s+/)[0]];
  for (const g of guesses) {
    const found = findCity(g.trim());
    if (found) return { city: found.name, country: found.country };
  }
  const raw = guesses[0]?.trim();
  return raw ? { city: raw, country: entry?.[5] } : undefined;
}

// Flights → cities by date: each arrival/transfer starts a stay in the destination city that
// lasts until the next transfer/departure (or the end of the trip). Returns [] when nothing useful.
export function proposeSegments(trip: Pick<Trip, "start" | "end">, flights: Flight[], newId: () => string): TripSegment[] {
  if (!trip.start) return [];
  const timed = flights
    .filter((f) => f.fromAirport || f.toAirport)
    .map((f) => ({
      f,
      depart: f.departDate || f.date,
      arrive: f.arriveDate || f.date,
    }))
    .sort((a, b) => a.depart.localeCompare(b.depart));
  const out: TripSegment[] = [];
  let current: TripSegment | undefined;
  const close = (end: string) => {
    if (!current) return;
    const start = current.start < trip.start ? trip.start : current.start;
    const stop = end > trip.end ? trip.end : end;
    if (start <= stop) out.push({ ...current, start, end: stop });
    current = undefined;
  };
  for (const { f, depart, arrive } of timed) {
    if (f.kind !== "arrival") close(depart);
    if (f.kind !== "departure" && f.toAirport) {
      const city = airportCity(f.toAirport);
      if (city) current = { id: newId(), city: city.city, country: city.country, start: arrive, end: arrive };
    }
  }
  close(trip.end);
  // Merge back-to-back stays in the same city.
  return out.reduce<TripSegment[]>((list, s) => {
    const last = list[list.length - 1];
    if (last && last.city === s.city && s.start <= last.end) last.end = s.end > last.end ? s.end : last.end;
    else list.push(s);
    return list;
  }, []);
}

export const sameSegments = (a: TripSegment[] = [], b: TripSegment[] = []) =>
  a.length === b.length &&
  a.every((s, i) => s.city === b[i].city && s.start === b[i].start && s.end === b[i].end);

// Cities to offer for a search, the one(s) on `date` first.
export function searchCities(trip: Pick<Trip, "city" | "country" | "start" | "end" | "segments">, date?: string): CityRef[] {
  const first = date ? citiesOn(trip, date) : [];
  const seen = new Set<string>();
  return [...first, ...tripCities(trip)].filter((c) => {
    const k = c.city.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
