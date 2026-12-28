import { Platform } from "react-native";
import Constants from "expo-constants";
import type { TravelMode, Trip } from "./data";
import { entryLocation } from "./routing";
import { dayBase, planningModes, planPlaces, localToday, PACE_VISITS } from "./planner";
import { GUESS_WALK_KM, validRouteContext } from "./routeFacts";
import { citiesOn } from "./segments";
import { placeCity } from "./tripCity";
import type { RouteContext, RouteFact } from "./routeFacts";
import { groupDays, km } from "./dayGroups";
import { recommendedTimes } from "./recommended";
import type { LatLng } from "./dayGroups";
// Published app: the Claude Worker holds the Google key (worker-proposals/afield-claude-ai.js /routes).
// Mac development server (`AFIELD_ENABLE_DEV_ROUTES=1 expo start`): its local bridge is used instead.
export const MAPS_WORKER_URL = "https://afield-claude-ai.luckyjungheywon.workers.dev/routes";
async function devBridge(signal?: AbortSignal) {
  let token = Constants.expoConfig?.extra?.devRoutesToken;
  const host = Constants.expoConfig?.hostUri;
  let url = "";
  if (Platform.OS === "web" && typeof window !== "undefined") {
    url = window.location.origin;
    if (!token) {
      try {
        const response = await fetch(url + "/", {
          headers: { accept: "application/expo+json", "expo-platform": "ios" },
          signal,
        });
        const manifest = await response.json();
        token = manifest.extra?.expoClient?.extra?.devRoutesToken;
      } catch {
        token = undefined;
      }
    }
  } else if (host) {
    url = (
      /^(https?:)?\/\//.test(host)
        ? host
        : `${host.includes("exp.direct") ? "https" : "http"}://${host}`
    ).replace(/\/$/, "");
  }
  if (typeof token !== "string" || !token || !url) return undefined;
  return { endpoint: url + "/afield-dev/routes", headers: { Authorization: `Bearer ${token}`, "ngrok-skip-browser-warning": "1" } };
}
async function connection(signal?: AbortSignal) {
  return (await devBridge(signal)) || { endpoint: MAPS_WORKER_URL, headers: {} as Record<string, string> };
}
async function performCall(body: object, signal?: AbortSignal) {
  const { endpoint, headers } = await connection(signal);
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener("abort", abort);
  if (signal?.aborted) abort();
  const timer = setTimeout(abort, 90000);
  try {
    let r: Response;
    try {
      r = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (e) {
      if (controller.signal.aborted) throw e;
      throw Error("지도 서버에 연결하지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.");
    }
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      const error = Error(
        data.message ||
          (r.status === 404
            ? "지도 서버가 아직 업데이트되지 않았어요. Cloudflare에서 afield-claude-ai를 다시 배포해 주세요."
            : "이동 시간 조회에 실패했어요."),
      ) as Error & { retryBusy?: boolean };
      error.retryBusy =
        r.status === 429 &&
        /다른.*(조회|지도)|진행 중/.test(data.message || "");
      throw error;
    }
    return data;
  } catch (e) {
    if (controller.signal.aborted)
      throw Error(
        signal?.aborted
          ? "지도 조회를 취소했어요."
          : "지도 조회 시간이 초과됐어요. 다시 시도해 주세요.",
      );
    throw e;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}
// Serialize map requests so automatic timeline queries do not collide with each other.
let requestQueue: Promise<unknown> = Promise.resolve();
function call(body: object, signal?: AbortSignal) {
  const task = requestQueue.then(async () => {
    for (let attempt = 0; ; attempt++) {
      if (signal?.aborted) throw Error("지도 조회를 취소했어요.");
      try {
        return await performCall(body, signal);
      } catch (error) {
        if (
          !(error as Error & { retryBusy?: boolean }).retryBusy ||
          attempt >= 2 ||
          signal?.aborted
        )
          throw error;
        await new Promise((resolve) =>
          setTimeout(resolve, 500 * (attempt + 1)),
        );
      }
    }
  });
  requestQueue = task.catch(() => {});
  return task;
}
export async function planningRoutes(
  trip: Trip,
  signal?: AbortSignal,
): Promise<RouteContext> {
  const c = trip.planning!;
  const used = new Set(
    trip.days.flatMap((d) =>
      d.items.map((e) => e.placeId || e.location?.placeId),
    ),
  );
  const addresses = new Set(
    planPlaces(trip)
      .filter((p) => c.selectedIds.includes(p.id) && !used.has(p.id))
      .map((p) => p.query),
  );
  for (const d of trip.days.filter(
    (d) =>
      d.date >= localToday() &&
      d.date >= (c.rangeStart || trip.start) &&
      d.date <= (c.rangeEnd || trip.end),
  )) {
    const b = dayBase(trip, c, d.date);
    if (b.origin?.query) addresses.add(b.origin.query);
    if (b.startsFrom?.query) addresses.add(b.startsFrom.query);
    if (b.destination?.query) addresses.add(b.destination.query);
    for (const e of d.items) {
      const l = entryLocation(e);
      if (l?.query) addresses.add(l.query);
    }
    for (const a of b.anchors) if (a.query) addresses.add(a.query);
  }
  // Many places: group them by day first, then fetch travel times only inside each day.
  if (addresses.size > 12) return largePlanRoutes(trip, used, signal);
  const japan =
    /japan|일본|日本|東京|tokyo|도쿄|osaka|오사카|kyoto|교토|fukuoka|후쿠오카|sapporo|삿포로|nagoya|나고야|yokohama|요코하마/i.test(
      (trip.country || "") + " " + trip.city,
    );
  const allowed = planningModes(c);
  const queryModes = [
    ...new Set([
      ...allowed,
      ...(allowed.includes("transit") ? ["walking" as const] : []),
    ]),
  ].filter((m) => !(japan && m === "transit"));
  const firstDay = c.rangeStart || trip.start;
  // Only to know which clock the place runs on; the plan goes ahead without it.
  if (queryModes.includes("transit")) await locateAll([...addresses].slice(0, 1), signal).catch(() => {});
  const data = await call(
    {
      addresses: [...addresses],
      modes: queryModes,
      ...leaving(queryModes, firstDay > localToday() ? firstDay : localToday(), [...addresses]),
      geography: {
        city: trip.city,
        country: trip.country || "",
        start: c.rangeStart || trip.start,
        end: c.rangeEnd || trip.end,
        places: planPlaces(trip)
          .filter((p) => c.selectedIds.includes(p.id) && !used.has(p.id))
          .map((p) => ({
            id: p.id,
            name: p.name,
            query: p.query,
            category: p.category,
          })),
      },
    },
    signal,
  );
  if (!validRouteContext(data))
    throw Error("지도 응답 형식을 확인하지 못했어요.");
  data.policyVersion = 3;
  data.allowUnverifiedTransit = planningModes(c).includes("transit");
  if (
    planningModes(c).includes("transit") &&
    /japan|일본|日本|東京|tokyo|도쿄|osaka|오사카|kyoto|교토|fukuoka|후쿠오카|sapporo|삿포로|nagoya|나고야|yokohama|요코하마/i.test(
      (trip.country || "") + " " + trip.city,
    )
  ) {
    data.warnings = [
      ...(data.warnings || []),
      "Google API는 일본 대중교통 시간을 제공하지 않아요. 위치가 가까운 순서로 배치안을 만들되 전철·버스 시간은 미확인으로 표시해요. 임시 이동 공간은 실제 소요시간이 아니며 적용 전에 확인해야 해요.",
    ];
  }
  return data;
}
/** Plans compare places before any hour is known: trains and ferries are looked up for the early afternoon. */
const PLAN_HOUR = "13:00";
function leaving(modes: TravelMode[], date: string, addresses: string[]) {
  const at = addresses.map((q) => located.get(q)).find((p) => !!p);
  if (!modes.includes("transit") || !at) return {};
  // Near enough at midday: clocks follow the sun to within an hour or two.
  return { departAt: `${date}T${PLAN_HOUR}`, utcOffsetMinutes: Math.round(at.lng / 15) * 60 };
}
function routeModes(trip: Trip) {
  const c = trip.planning!;
  const japan = /japan|일본|日本|東京|tokyo|도쿄|osaka|오사카|kyoto|교토|fukuoka|후쿠오카|sapporo|삿포로|nagoya|나고야|yokohama|요코하마/i.test(
    (trip.country || "") + " " + trip.city,
  );
  const allowed = planningModes(c);
  return [...new Set([...allowed, ...(allowed.includes("transit") ? ["walking" as const] : [])])].filter(
    (m) => !(japan && m === "transit"),
  );
}
async function largePlanRoutes(trip: Trip, used: Set<string | undefined>, signal?: AbortSignal): Promise<RouteContext> {
  const c = trip.planning!;
  const places = planPlaces(trip)
    .filter((p) => c.selectedIds.includes(p.id) && !used.has(p.id))
    .map((p) => ({
      id: p.id,
      query: p.query,
      must: c.mustIds.includes(p.id),
      recommended: recommendedTimes(trip, p.id),
      city: placeCity(trip, p as { area?: string; address?: string }),
    }));
  const days = trip.days
    .filter((d) => d.date >= localToday() && d.date >= (c.rangeStart || trip.start) && d.date <= (c.rangeEnd || trip.end))
    .map((d) => {
      const b = dayBase(trip, c, d.date);
      const addresses = [
        b.origin?.query,
        b.destination?.query,
        ...d.items.map((e) => entryLocation(e)?.query),
        ...b.anchors.map((a) => a.query),
      ].filter((q): q is string => !!q);
      const on = citiesOn(trip, d.date);
      return { date: d.date, city: on[on.length - 1]?.city || trip.city, base: b.origin?.query, addresses: [...new Set(addresses)].slice(0, 6) };
    });
  const perDay = PACE_VISITS[c.pace] || PACE_VISITS.balanced;
  // Split into small requests (each fits the Worker's per-request limit):
  // 1. locate every address, 2. group places per day nearby, 3. travel times inside each day only.
  await locateAll([...places.map((p) => p.query), ...days.flatMap((d) => d.addresses)], signal);
  const groups = groupDays(days, places, perDay, (q) => located.get(q));
  const modes = routeModes(trip);
  const routes: RouteFact[] = [];
  let retrievedAt = new Date().toISOString();
  for (const g of groups) {
    const day = days.find((d) => d.date === g.date)!;
    const addresses = [...new Set([...day.addresses, ...g.queries])].slice(0, 10);
    if (addresses.length < 2) continue;
    const m = await call({ addresses, modes, ...leaving(modes, g.date, addresses) }, signal);
    if (typeof m?.retrievedAt === "string") retrievedAt = m.retrievedAt;
    if (Array.isArray(m?.routes)) routes.push(...m.routes);
  }
  const placed = groups.reduce((n, g) => n + g.placeIds.length, 0);
  const data: RouteContext = {
    provider: "Google Maps",
    retrievedAt,
    routes,
    geography: {
      source: "web_local_geographic_grouping",
      groups: groups.map(({ date, placeIds }) => ({ date, placeIds })),
      warning:
        placed < places.length
          ? `가까운 장소끼리 하루씩 묶었어요. 하루에 ${perDay}곳까지 넣고, 나머지 ${places.length - placed}곳은 후보로 남겨요.`
          : "가까운 장소끼리 하루씩 묶었어요.",
    },
  };
  data.points = Object.fromEntries(
    [...places.map((p) => p.query), ...days.flatMap((d) => d.addresses)]
      .filter((q) => located.has(q))
      .map((q) => [q, located.get(q)!]),
  );
  if (!validRouteContext(data)) throw Error("지도 응답 형식을 확인하지 못했어요.");
  data.policyVersion = 3;
  data.allowUnverifiedTransit = planningModes(c).includes("transit");
  return data;
}
/** Real travel times for the legs a finished plan only guessed; one that cannot be looked up is left out. */
export async function lookUpLegs(
  trip: Trip,
  facts: RouteContext,
  legs: { from: string; to: string; date?: string }[],
  signal?: AbortSignal,
): Promise<RouteFact[]> {
  const modes = routeModes(trip);
  const out: RouteFact[] = [];
  let failed = 0;
  for (const { from, to, date } of legs) {
    const walk = modes.includes("walking") && (modes.length === 1 || km(facts.points?.[from], facts.points?.[to]) <= GUESS_WALK_KM);
    const mode = walk ? "walking" : modes.find((m) => m === "transit") || modes.find((m) => m === "driving") || "walking";
    try {
      out.push(await liveLeg(from, to, mode, signal, date && `${date}T${PLAN_HOUR}`));
      failed = 0;
    } catch (e) {
      if (signal?.aborted) throw e;
      // The map server is not answering: keep the guesses instead of waiting for every leg.
      if (++failed >= 3) break;
    }
  }
  return out;
}
const located = new Map<string, LatLng>();
async function locateAll(queries: string[], signal?: AbortSignal) {
  const todo = [...new Set(queries)].filter((q) => q && !located.has(q));
  for (let i = 0; i < todo.length; i += 40) {
    const r = await call({ kind: "locate", addresses: todo.slice(i, i + 40) }, signal);
    for (const [q, v] of Object.entries((r?.located || {}) as Record<string, LatLng>))
      if (Number.isFinite(v?.lat) && Number.isFinite(v?.lng)) located.set(q, { lat: v.lat, lng: v.lng });
  }
}
// Coordinates for a few addresses (e.g. the day's visited places on the footprints map).
export async function locatePlaces(queries: string[], signal?: AbortSignal): Promise<Map<string, LatLng>> {
  await locateAll(queries, signal);
  return new Map(queries.filter((q) => located.has(q)).map((q) => [q, located.get(q)!] as [string, LatLng]));
}
const legCache = new Map<string, RouteFact>();
export async function liveLeg(
  from: string,
  to: string,
  mode: TravelMode,
  signal?: AbortSignal,
  /** Local time of leaving ("2026-12-28T15:00"). Only transit has a timetable, so others ignore it. */
  departAt?: string,
): Promise<RouteFact> {
  const when = mode === "transit" && departAt ? { departAt, utcOffsetMinutes: -new Date().getTimezoneOffset() } : {};
  const k = JSON.stringify([from, to, mode, mode === "transit" ? departAt : undefined]);
  const old = legCache.get(k);
  if (old && Date.now() - Date.parse(old.retrievedAt) < 3600000) return old;
  const r = await call({ kind: "leg", from, to, mode, ...when }, signal);
  const fact = { ...r, from, to };
  if (
    !validRouteContext({
      provider: "Google Maps",
      retrievedAt: r.retrievedAt,
      routes: [fact],
    })
  )
    throw Error("지도 응답을 확인하지 못했어요.");
  legCache.set(k, fact);
  return fact;
}

export async function searchPlaceAddress(
  city: string,
  country: string,
  name: string,
): Promise<import("./matching").GoogleMatch[]> {
  const data = await call({ kind: "place-search", city, country, name });
  return Array.isArray(data.places) ? data.places : [];
}
