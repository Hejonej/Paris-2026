import type { Entry, Trip } from "./data";
import { placeText } from "./placeText";
// Which flight and which side of it a schedule step stands for. The planner's anchors are
// "flight-<id>-<date>", and a transfer between two cities makes a pair: "flight-<id>-dep-<date>"
// and "flight-<id>-arr-<date>". Steps the chat added carry "chat-flight-<number>-<dep|arr>-" ids.
function flightSide(item: Entry, trip: Trip) {
  const flights = trip.planning?.flights || [];
  const chat = item.id.match(/^chat-flight-(.+)-(dep|arr)-/);
  if (chat)
    return {
      ref: chat[1],
      flight: flights.find((x) => (x.number || x.id) === chat[1]),
      departing: chat[2] === "dep",
    };
  const key = item.anchorKey || "";
  if (!key.startsWith("flight-")) return undefined;
  const flight = flights.find((x) => key.startsWith(`flight-${x.id}-`));
  const half = key.match(/-(dep|arr)-\d{4}-\d{2}-\d{2}$/)?.[1];
  return {
    ref: flight?.id || key.replace(/(-(dep|arr))?-\d{4}-\d{2}-\d{2}$/, ""),
    flight,
    departing: half ? half === "dep" : flight ? flight.kind !== "arrival" : !/^도착/.test(item.name),
  };
}
/** A flight step on the list (planner anchor or one the chat added) shows like the arrival card. */
export function flightStep(item: Entry, trip: Trip) {
  const side = flightSide(item, trip);
  if (!side) return undefined;
  const { flight: f, departing } = side;
  const date = item.anchorKey?.match(/\d{4}-\d{2}-\d{2}$/)?.[0];
  const takeoff = departing && f && f.kind !== "arrival" ? f.departTime || f.time : "";
  // A flight just after midnight puts "be at the airport" on the evening before.
  const eve = !!takeoff && !!date && date < (f!.departDate || f!.date);
  const time = takeoff && !eve ? takeoff : item.time;
  const airport = departing
    ? f?.fromAirport || (f?.kind !== "arrival" ? f?.query : "") || item.location?.query
    : f?.toAirport || (f?.kind === "arrival" ? f?.query : "") || item.location?.query;
  return {
    leaving: departing,
    /** Takeoff or landing. The step itself is kept at the time to be at the airport. */
    time,
    /** Shown with the takeoff, so that the two times are not taken for two flights. */
    hint: eve ? `다음 날 ${takeoff} 출발` : takeoff && item.time < time && item.time !== "00:00" ? `${item.time}까지 공항 도착` : "",
    label: `${eve ? "공항 가기" : departing ? "공항 출발" : "공항 도착"}${f?.number ? ` · ${f.number}` : ""}`,
    airport: airport || placeText(item.name),
    sub: departing ? "탑승 수속·보안검색" : "입국·수하물 수령 후 이동",
  };
}
/** True from a flight's departure step to its own arrival step: that leg is the flight itself. */
export function sameFlight(from: Entry, to: Entry, trip: Trip): boolean {
  const a = flightSide(from, trip);
  const b = flightSide(to, trip);
  if (!a || !b || !a.departing || b.departing) return false;
  return a.flight && b.flight ? a.flight.id === b.flight.id : a.ref === b.ref;
}
/** Both stand for the same side (leaving or landing) of the same flight. */
export function sameFlightStep(a: Entry, b: Entry, trip: Trip): boolean {
  const x = flightSide(a, trip);
  const y = flightSide(b, trip);
  return !!x?.flight && x.flight.id === y?.flight?.id && x.departing === y.departing;
}
/**
 * One card for each side of a flight. The planner keeps a departure at the time to be at the airport and
 * the chat added it at takeoff, so a day could hold both. The planner's stays, with the visit and photos of the other.
 */
export function withoutDoubleFlights(trip: Trip): Trip {
  const moved = new Map<string, string>();
  const days = trip.days.map((d) => {
    const visited = new Map<string, string>();
    const items = d.items.filter((e) => {
      if (!e.id.startsWith("chat-flight-")) return true;
      const twin = d.items.find((x) => !!x.anchorKey && x.id !== e.id && sameFlightStep(x, e, trip));
      if (!twin) return true;
      moved.set(e.id, twin.id);
      if (e.visitedOn) visited.set(twin.id, e.visitedOn);
      return false;
    });
    if (items.length === d.items.length) return d;
    return { ...d, items: items.map((e) => (visited.has(e.id) ? { ...e, visitedOn: visited.get(e.id) } : e)) };
  });
  if (!moved.size) return trip;
  return {
    ...trip,
    days,
    ...(trip.journal
      ? { journal: trip.journal.map((j) => (j.entryId && moved.has(j.entryId) ? { ...j, entryId: moved.get(j.entryId)! } : j)) }
      : {}),
  };
}
