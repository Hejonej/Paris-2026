import type { TravelMode } from "./data";
import { km, type LatLng } from "./dayGroups";
export type RouteFact = {
  from: string;
  to: string;
  mode: TravelMode;
  durationSeconds: number;
  distanceMeters: number;
  retrievedAt: string;
  /** Most of the ride is on a ferry. */
  ferry?: boolean;
  /** Time on the boat itself; the rest of the leg is walking and waiting. */
  ferrySeconds?: number;
  /** Local "YYYY-MM-DDTHH:MM" the timetable was looked up for; absent when it was simply "now". */
  departAt?: string;
  /** A much shorter ride leaving at another hour of that day, e.g. a boat that runs a few times. */
  quicker?: { durationSeconds: number; distanceMeters: number; leavesAt: string; ferry?: boolean; ferrySeconds?: number };
};
/**
 * What to show for a stop that has no hour of its own, only a part of the day: a much shorter ride that
 * leaves within two hours of it is the one a traveler takes. One further away stays a side note.
 */
export function shownRide(fact: RouteFact): RouteFact {
  const q = fact.quicker;
  if (!q || !fact.departAt) return fact;
  const at = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  if (Math.abs(at(q.leavesAt) - at(fact.departAt.slice(11))) > 120) return fact;
  const { leavesAt, ferry, ferrySeconds, ...ride } = q;
  return { ...fact, ...ride, ferry, ferrySeconds, departAt: fact.departAt.slice(0, 11) + leavesAt, quicker: undefined };
}
export type PendingTransfer = {
  date: string;
  from: string;
  to: string;
  fromName: string;
  toName: string;
  planSlotMinutes: number;
  rowIds: string[];
};
export type RouteContext = {
  allowUnverifiedTransit?: boolean;
  geography?: {
    source: "web_geographic_grouping" | "web_local_geographic_grouping";
    warning?: string;
    groups: { date: string; placeIds: string[] }[];
  };
  warnings?: string[];
  // Where each address is. A big plan looks up travel times only inside each day's nearby group;
  // any other pair is planned with a cautious guess from the distance and shown as unconfirmed.
  points?: Record<string, LatLng>;
  policyVersion?: 2 | 3;
  provider: "Google Maps";
  retrievedAt: string;
  routes: RouteFact[];
};
export function validRouteContext(value: unknown): value is RouteContext {
  const v = value as RouteContext;
  return (
    !!v &&
    v.provider === "Google Maps" &&
    (v.allowUnverifiedTransit === undefined ||
      typeof v.allowUnverifiedTransit === "boolean") &&
    (v.geography === undefined ||
      (["web_geographic_grouping", "web_local_geographic_grouping"].includes(
        v.geography.source,
      ) &&
        Array.isArray(v.geography.groups) &&
        v.geography.groups.length <= 366 &&
        v.geography.groups.every(
          (g) =>
            typeof g.date === "string" &&
            Array.isArray(g.placeIds) &&
            g.placeIds.every((id) => typeof id === "string"),
        ))) &&
    (v.policyVersion === undefined ||
      v.policyVersion === 2 ||
      v.policyVersion === 3) &&
    (v.warnings === undefined ||
      (Array.isArray(v.warnings) &&
        v.warnings.length <= 10 &&
        v.warnings.every((w) => typeof w === "string" && w.length <= 1000))) &&
    (v.points === undefined ||
      (!!v.points &&
        typeof v.points === "object" &&
        Object.values(v.points).every((p) => !!p && Number.isFinite(p.lat) && Number.isFinite(p.lng)))) &&
    Number.isFinite(Date.parse(v.retrievedAt)) &&
    Array.isArray(v.routes) &&
    v.routes.length <= 20000 &&
    v.routes.every(
      (r) =>
        !!r &&
        typeof r.from === "string" &&
        typeof r.to === "string" &&
        r.from.length <= 400 &&
        r.to.length <= 400 &&
        ["walking", "transit", "driving"].includes(r.mode) &&
        Number.isFinite(r.durationSeconds) &&
        r.durationSeconds >= 0 &&
        Number.isFinite(r.distanceMeters) &&
        r.distanceMeters >= 0 &&
        Number.isFinite(Date.parse(r.retrievedAt)),
    )
  );
}
export const MAX_AUTO_WALK_MINUTES = 30;
export function bestRoute(
  facts: RouteContext,
  from: string,
  to: string,
  modes: TravelMode[],
) {
  return facts.routes
    .filter((r) => r.from === from && r.to === to && modes.includes(r.mode))
    .sort((a, b) => a.durationSeconds - b.durationSeconds)[0];
}

export function transitUnavailable(
  facts: RouteContext,
  from: string,
  to: string,
  modes: TravelMode[],
) {
  return (
    modes.includes("transit") &&
    !facts.routes.some(
      (r) => r.from === from && r.to === to && r.mode === "transit",
    ) &&
    facts.routes.some(
      (r) =>
        r.from === from &&
        r.to === to &&
        r.mode === "walking" &&
        (!modes.includes("walking") ||
          r.durationSeconds > MAX_AUTO_WALK_MINUTES * 60),
    )
  );
}

/** Longest straight line (km) still taken as a walk when guessing. */
export const GUESS_WALK_KM = 1.2;
/** Cautious minutes from straight-line distance, rounded up to 5. Never shown as a real travel time. */
export function guessMinutes(facts: RouteContext, from: string, to: string, modes: TravelMode[]): number | undefined {
  const d = km(facts.points?.[from], facts.points?.[to]);
  if (!Number.isFinite(d)) return undefined;
  const road = d * 1.4; // streets are never straight
  const walk = (road / 4.5) * 60;
  const ride = 15 + (Math.min(road, 7) / 18) * 60 + (Math.max(0, road - 7) / 35) * 60;
  const minutes = modes.some((m) => m !== "walking") ? (modes.includes("walking") && d <= GUESS_WALK_KM ? walk : ride) : walk;
  return Math.max(5, Math.ceil(minutes / 5) * 5);
}

export function assessRoute(
  facts: RouteContext,
  from: string,
  to: string,
  modes: TravelMode[],
) {
  if (from === to) return { kind: "known" as const, minutes: 0 };
  const route = bestRoute(facts, from, to, modes);
  if (
    route &&
    !(route.mode === "walking" && transitUnavailable(facts, from, to, modes))
  )
    return {
      kind: "known" as const,
      minutes: Math.ceil(route.durationSeconds / 60),
      route,
    };
  if (
    facts.allowUnverifiedTransit &&
    transitUnavailable(facts, from, to, modes)
  )
    return { kind: "pending" as const, minutes: 30 };
  if (!facts.routes.some((r) => r.from === from && r.to === to)) {
    const guess = guessMinutes(facts, from, to, modes);
    if (guess !== undefined) return { kind: "pending" as const, minutes: guess, guessed: true };
  }
  return { kind: "missing" as const, minutes: NaN };
}
