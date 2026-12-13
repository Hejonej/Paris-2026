import { airports } from "./airports";
import { validDate } from "./tripEditing";
import type { Flight } from "./planner";

// A flight read from a booking screenshot (Worker) or from pasted booking text (local parser).
// All dates and times are local to each airport, as booking confirmations show them.
export type FlightCandidate = {
  airline: string;
  number: string;
  fromCode: string;
  fromName: string;
  toCode: string;
  toName: string;
  departDate: string;
  departTime: string;
  arriveDate: string;
  arriveTime: string;
};
export type FlightKind = Flight["kind"];

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const CODE = /^[A-Z]{3}$/;
const str = (v: unknown, max: number) =>
  typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "";
const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const realDate = (v: string) => {
  if (!validDate(v)) return false;
  const [y, m, d] = v.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
};
export function addDays(date: string, days: number) {
  const [y, m, d] = date.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return ymd(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}
const timeOf = (h: string, m: string) => `${pad(Number(h))}:${m}`;
const key = (f: { number?: string; departDate?: string; fromAirport?: string; fromCode?: string }) =>
  `${(f.number || "").replace(/\s/g, "").toUpperCase()}|${f.departDate || ""}`;

// Server output is untrusted: keep only complete, well-formed flights, sorted by departure.
export function normalizeFlights(raw: unknown): FlightCandidate[] {
  const list =
    raw && typeof raw === "object" && Array.isArray((raw as any).flights)
      ? ((raw as any).flights as unknown[])
      : [];
  const out: FlightCandidate[] = [];
  for (const item of list.slice(0, 20)) {
    if (!item || typeof item !== "object") continue;
    const x = item as Record<string, unknown>;
    const f: FlightCandidate = {
      airline: str(x.airline, 80),
      number: str(x.number, 20).replace(/\s/g, "").toUpperCase(),
      fromCode: str(x.fromCode, 3).toUpperCase(),
      fromName: str(x.fromName, 120),
      toCode: str(x.toCode, 3).toUpperCase(),
      toName: str(x.toName, 120),
      departDate: str(x.departDate, 10),
      departTime: str(x.departTime, 5),
      arriveDate: str(x.arriveDate, 10),
      arriveTime: str(x.arriveTime, 5),
    };
    if (!CODE.test(f.fromCode) || !CODE.test(f.toCode) || f.fromCode === f.toCode) continue;
    if (!realDate(f.departDate) || !TIME.test(f.departTime) || !TIME.test(f.arriveTime)) continue;
    if (!realDate(f.arriveDate)) f.arriveDate = f.departDate;
    if (!/^[A-Z0-9]{2}\d{1,4}[A-Z]?$/.test(f.number)) f.number = "";
    out.push(f);
  }
  return dedupe(out);
}
function dedupe(list: FlightCandidate[]) {
  const seen = new Set<string>();
  return list
    .filter((f) => {
      const k = `${f.number}|${f.fromCode}|${f.toCode}|${f.departDate}|${f.departTime}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .sort((a, b) => `${a.departDate} ${a.departTime}`.localeCompare(`${b.departDate} ${b.departTime}`))
    .slice(0, 12);
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const AIRCRAFT = /^(?:[AB]\d{3}|[AB]\d{2}N|E\d{3}|CR\d|AT\d)$/;
// Local, free fallback: booking text copied from an email/app or from a screenshot with
// iOS Live Text. Reads "HH:MM ICN ..." lines as departure/arrival pairs, carrying the last
// seen date ("2026년 12월 18일", "12월 19일", "2026-12-18", "18 Dec 2026", "Dec 18").
export function parseFlightText(text: string, fallbackYear: number): FlightCandidate[] {
  const lines = text
    .normalize("NFKC")
    .split(/\r?\n/)
    .map((l) => l.replace(/[ \t]+/g, " ").trim())
    .filter(Boolean)
    .slice(0, 400);
  let year = fallbackYear;
  let lastMonth = 0;
  let date = "";
  let dateSeenSinceOpen = false;
  let open: { date: string; time: string; code: string; name: string } | undefined;
  let number = "";
  let airline = "";
  let looseTime = "";
  const out: FlightCandidate[] = [];
  const setDate = (y: number | undefined, m: number, d: number) => {
    if (y) year = y;
    else if (lastMonth && m < lastMonth - 6) year += 1; // Dec → Jan without a year
    lastMonth = m;
    const v = ymd(year, m, d);
    if (realDate(v)) {
      date = v;
      dateSeenSinceOpen = true;
    }
  };
  for (const line of lines) {
    let m: RegExpMatchArray | null;
    if ((m = line.match(/(20\d{2})\s*[년./-]\s*(\d{1,2})\s*[월./-]\s*(\d{1,2})/)))
      setDate(Number(m[1]), Number(m[2]), Number(m[3]));
    else if ((m = line.match(/(\d{1,2})\s*월\s*(\d{1,2})\s*일/)))
      setDate(undefined, Number(m[1]), Number(m[2]));
    else if ((m = line.match(/\b(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?,?\s+(20\d{2})\b/)) && MONTHS.includes(m[2].toLowerCase()))
      setDate(Number(m[3]), MONTHS.indexOf(m[2].toLowerCase()) + 1, Number(m[1]));
    else if ((m = line.match(/\b([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2})(?:,?\s+(20\d{2}))?\b/)) && MONTHS.includes(m[1].toLowerCase()))
      setDate(m[3] ? Number(m[3]) : undefined, MONTHS.indexOf(m[1].toLowerCase()) + 1, Number(m[2]));

    for (const f of line.matchAll(/(?:^|[^A-Za-z0-9])([A-Z]{2}|[A-Z]\d|\d[A-Z])\s?(\d{1,4})(?![\d-])/g)) {
      const code = f[1] + f[2];
      if (AIRCRAFT.test(code) || /^T\d$/.test(code)) continue;
      number = code;
      const before = line.slice(0, f.index! + f[0].indexOf(f[1])).replace(/[|·•]/g, " ").trim();
      if (before && !/\d{1,2}:\d{2}/.test(before)) airline = before.split(" ").slice(-2).join(" ").slice(0, 80);
      break;
    }

    let t = line.match(/(?:^|\s)(\d{1,2}):([0-5]\d)\s*(\(?\+(\d)\)?)?\s*([A-Z]{3})\b\s*(.*)$/);
    if (!t && looseTime) {
      const c = line.match(/^([A-Z]{3})\b\s*(.*)$/);
      if (c) t = ["", ...looseTime.split(":"), undefined, undefined, c[1], c[2]] as unknown as RegExpMatchArray;
    }
    looseTime = "";
    if (!t) {
      const only = line.match(/^(\d{1,2}):([0-5]\d)$/);
      if (only) looseTime = `${only[1]}:${only[2]}`;
      continue;
    }
    if (Number(t[1]) > 23 || !date) continue;
    const event = {
      date: t[4] && open ? addDays(open.date, Number(t[4])) : date,
      time: timeOf(t[1], t[2]),
      code: t[5],
      name: (t[6] || "").replace(/\bT\d\b|터미널\s*\d|Terminal\s*\d/gi, "").replace(/[|·]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120),
    };
    if (!open) {
      open = event;
      dateSeenSinceOpen = false;
      continue;
    }
    let arriveDate = event.date;
    if (!t[4] && !dateSeenSinceOpen && event.time < open.time) arriveDate = addDays(open.date, 1);
    if (open.code !== event.code)
      out.push({
        airline,
        number,
        fromCode: open.code,
        fromName: open.name,
        toCode: event.code,
        toName: event.name,
        departDate: open.date,
        departTime: open.time,
        arriveDate,
        arriveTime: event.time,
      });
    open = undefined;
    number = "";
    airline = "";
  }
  return dedupe(out);
}

// Catalog label when the airport is known ("인천국제공항 · ICN", the form AirportField
// recognises); otherwise the name read from the booking plus the code.
export function airportLabel(code: string, name: string) {
  const a = airports.find((x) => x[0] === code);
  if (a) return `${a[2]} · ${a[0]}`;
  return name ? `${name} · ${code}` : code;
}

// arrival = lands at the start of the trip, departure = leaves at the end, transfer = moves
// between cities in the middle (blocks both the time before departure and after landing).
export function defaultKind(
  f: FlightCandidate,
  trip: { start: string; end: string },
  index = 0,
  count = 1,
): FlightKind {
  if (!trip.start || !trip.end)
    return index === 0 ? "arrival" : index === count - 1 ? "departure" : "transfer";
  if (f.departDate < trip.start || f.arriveDate <= trip.start) return "arrival";
  if (f.departDate >= trip.end) return "departure";
  return "transfer";
}

export function toFlight(
  f: FlightCandidate,
  kind: FlightKind,
  tripDates: Set<string>,
  id: string,
): Flight {
  const fromAirport = airportLabel(f.fromCode, f.fromName);
  const toAirport = airportLabel(f.toCode, f.toName);
  const landing = kind === "arrival";
  const date = landing ? f.arriveDate : f.departDate;
  return {
    id,
    kind,
    fromAirport,
    toAirport,
    airline: f.airline || undefined,
    number: f.number || undefined,
    departDate: f.departDate,
    departTime: f.departTime,
    arriveDate: f.arriveDate,
    arriveTime: f.arriveTime,
    date,
    time: landing ? f.arriveTime : f.departTime,
    query: landing ? toAirport : fromAirport,
    buffer: 120,
    // Outside the trip's dates the planner would reject it, so it is kept as "입력 중".
    pending: !tripDates.has(date),
  };
}

export function addFlights(
  existing: Flight[],
  picked: { flight: FlightCandidate; kind: FlightKind }[],
  tripDates: Set<string>,
  newId: () => string,
) {
  const known = new Set(existing.filter((f) => f.number).map(key));
  const added: Flight[] = [];
  let skipped = 0;
  for (const { flight, kind } of picked) {
    if (flight.number && known.has(key(flight))) {
      skipped++;
      continue;
    }
    if (existing.length + added.length >= 30) {
      skipped++;
      continue;
    }
    added.push(toFlight(flight, kind, tripDates, newId()));
    if (flight.number) known.add(key(flight));
  }
  return {
    flights: [...existing, ...added],
    added: added.length,
    pending: added.filter((f) => f.pending).length,
    skipped,
  };
}

export function flightSummary(f: FlightCandidate) {
  const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`;
  return {
    title: [f.number, `${f.fromCode} → ${f.toCode}`].filter(Boolean).join(" · "),
    detail: `${md(f.departDate)} ${f.departTime} 출발 → ${f.arriveDate !== f.departDate ? md(f.arriveDate) + " " : ""}${f.arriveTime} 도착`,
    airline: f.airline,
  };
}
