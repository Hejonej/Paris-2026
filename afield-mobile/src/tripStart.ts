// Starting a trip from whatever the traveler already has: a booking or just a city.
// Everything read here is only a draft; the trip is made after one look at it.
import { findCity } from "./cities";
import { airportCity, proposeSegments, tripSegments, cityName } from "./segments";
import { addFlights } from "./flightCapture";
import type { FlightCandidate, FlightKind } from "./flightCapture";
import { makeDays } from "./data";
import type { Trip, TripSegment } from "./data";
import type { Flight } from "./planner";

/** The city's Korean name when known ("Melbourne" → "멜버른"), else its usual name. */
export function koCity(city: string) {
  const korean = findCity(city)?.aliases.find((a) => /^[가-힣][가-힣 ]*$/.test(a));
  return korean ? korean.replace(/ 시$/, "") : cityName(city);
}

/** "멜버른 여행"; a second one becomes "멜버른 여행 2" so two trips never look the same. */
export function suggestName(city: string, trips: Pick<Trip, "name">[]) {
  if (!city.trim()) return "";
  const base = `${koCity(city.trim())} 여행`.slice(0, 56);
  const taken = new Set(trips.map((t) => t.name.trim()));
  let name = base;
  for (let n = 2; taken.has(name); n++) name = `${base} ${n}`;
  return name;
}

const place = (f: FlightCandidate, side: "from" | "to") =>
  airportCity(side === "from" ? `${f.fromName || f.fromCode} · ${f.fromCode}` : `${f.toName || f.toCode} · ${f.toCode}`);

/**
 * Flights → the trip they describe. The first one is the way there; the last one is the way home
 * only when it lands where the trip began (or back in the home country after a trip abroad).
 * One flight, or several that never come home, leave the end open instead of guessing it.
 */
export function flightTrip(list: FlightCandidate[]) {
  const flights = [...list].sort((a, b) => `${a.departDate} ${a.departTime}`.localeCompare(`${b.departDate} ${b.departTime}`));
  const home = flights.length ? place(flights[0], "from") : undefined;
  const abroad = flights.some((f) => place(f, "to")?.country !== home?.country);
  const last = flights[flights.length - 1];
  const back = last ? place(last, "to") : undefined;
  const returns =
    flights.length > 1 && !!home && !!back && (back.city === home.city || (abroad && !!home.country && back.country === home.country));
  const picked = flights.map((flight, i): { flight: FlightCandidate; kind: FlightKind } => ({
    flight,
    kind: i === 0 ? "arrival" : returns && i === flights.length - 1 ? "departure" : "transfer",
  }));
  const first = flights.length ? place(flights[0], "to") : undefined;
  return {
    picked,
    returns,
    start: flights[0]?.departDate || "",
    end: last?.arriveDate || "",
    city: first?.city || "",
    country: first?.country || "",
  };
}

/** Flights and city stays for the dates the traveler settled on. The same city twice stays two stays. */
export function flightPlan(
  picked: { flight: FlightCandidate; kind: FlightKind }[],
  start: string,
  end: string,
  newId: () => string,
): { flights: Flight[]; segments: TripSegment[] } {
  const dates = new Set(makeDays(start, end).map((d) => d.date));
  const { flights } = addFlights([], picked, dates, newId);
  return { flights, segments: proposeSegments({ start, end }, flights, newId) };
}

export type NextStep = { id: "stay" | "plan" | "collect"; text: string; action: string };
/** The one thing worth doing next. Only a suggestion: every other way in stays open beside it. */
export function nextStep(trip: Trip): NextStep {
  const first = koCity(tripSegments(trip)[0].city);
  const planned = trip.days.some((d) => d.items.some((e) => !e.anchorKey));
  if (trip.planning?.flights.length && !trip.planning.stays.length)
    return { id: "stay", text: `${first}에서 묵을 숙소를 넣어 볼까요?`, action: "숙소 넣기" };
  if (trip.days.length && trip.candidates.length >= 5 && !planned)
    return { id: "plan", text: "모아 둔 장소를 날짜별로 나눠 볼까요?", action: "일정 만들기" };
  return { id: "collect", text: `${first}에서 가고 싶은 곳부터 모아 볼까요?`, action: "장소 모으기" };
}
