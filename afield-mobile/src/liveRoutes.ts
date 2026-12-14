import { Platform } from "react-native";
import Constants from "expo-constants";
import type { TravelMode, Trip } from "./data";
import { entryLocation } from "./routing";
import { dayBase, planningModes, readyPlaces, localToday } from "./planner";
import { validRouteContext } from "./routeFacts";
import { citiesOn } from "./segments";
import { placeCity } from "./tripCity";
import type { RouteContext, RouteFact } from "./routeFacts";
async function connection(signal?: AbortSignal) {
  let token = Constants.expoConfig?.extra?.devRoutesToken;
  let host = Constants.expoConfig?.hostUri;
  let url = "";
  if (Platform.OS === "web" && typeof window !== "undefined") {
    url = window.location.origin;
    if (!token) {
      const response = await fetch(url + "/", {
        headers: { accept: "application/expo+json", "expo-platform": "ios" },
        signal,
      });
      const manifest = await response.json();
      token = manifest.extra?.expoClient?.extra?.devRoutesToken;
    }
  } else if (host) {
    url = (
      /^(https?:)?\/\//.test(host)
        ? host
        : `${host.includes("exp.direct") ? "https" : "http"}://${host}`
    ).replace(/\/$/, "");
  }
  if (typeof token !== "string" || !token || !url)
    throw Error(
      "개발용 지도 연결이 꺼져 있어요. 맥북의 Expo를 다시 실행해 주세요.",
    );
  return { token, url };
}
async function performCall(body: object, signal?: AbortSignal) {
  const { token, url } = await connection(signal);
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener("abort", abort);
  if (signal?.aborted) abort();
  const timer = setTimeout(abort, 90000);
  try {
    const r = await fetch(url + "/afield-dev/routes", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        "ngrok-skip-browser-warning": "1",
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const data = await r.json();
    if (!r.ok) {
      const error = Error(
        data.message || "이동 시간 조회에 실패했어요.",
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
    readyPlaces(trip)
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
  const data = await call(
    {
      addresses: [...addresses],
      modes: queryModes,
      geography: {
        city: trip.city,
        country: trip.country || "",
        start: c.rangeStart || trip.start,
        end: c.rangeEnd || trip.end,
        places: readyPlaces(trip)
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
  const places = readyPlaces(trip)
    .filter((p) => c.selectedIds.includes(p.id) && !used.has(p.id))
    .map((p) => ({
      id: p.id,
      query: p.query,
      must: c.mustIds.includes(p.id),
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
  const perDay = { relaxed: 4, balanced: 6, active: 8 }[c.pace] || 6;
  const data = await call({ kind: "large-plan", places, days, modes: routeModes(trip), perDay }, signal);
  if (!validRouteContext(data)) throw Error("지도 응답 형식을 확인하지 못했어요.");
  data.policyVersion = 3;
  data.allowUnverifiedTransit = planningModes(c).includes("transit");
  return data;
}
const legCache = new Map<string, RouteFact>();
export async function liveLeg(
  from: string,
  to: string,
  mode: TravelMode,
  signal?: AbortSignal,
): Promise<RouteFact> {
  const k = JSON.stringify([from, to, mode]);
  const old = legCache.get(k);
  if (old && Date.now() - Date.parse(old.retrievedAt) < 3600000) return old;
  const r = await call({ kind: "leg", from, to, mode }, signal);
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
