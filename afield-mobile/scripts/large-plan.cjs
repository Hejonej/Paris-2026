// Development-only: route data for plans with many places (dozens to hundreds).
// A full Google matrix grows with the square of the places (300 places = 90,000 routes), so:
//   1. each address is located once (cached for the server session),
//   2. places are grouped per day by straight-line distance, only within that day's city,
//      and only as many per day as the pace allows (the rest stay as options),
//   3. Google travel times are fetched only inside each day's small group (≤ 12 addresses).
// Cost grows with the number of days, not with the square of the places.
const { readConfig } = require("./maps-dev.cjs");

const located = new Map(); // address -> { lat, lng }
async function locate(addresses, fetcher, key, budget) {
  const todo = [...new Set(addresses)].filter((a) => !located.has(a));
  for (let i = 0; i < todo.length; i += 2) {
    const a = todo[i],
      b = todo[i + 1] || todo[i];
    budget(1);
    const r = await fetcher("https://routes.googleapis.com/directions/v2:computeRoutes", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "X-Goog-Api-Key": key,
        "X-Goog-FieldMask": "routes.legs.startLocation,routes.legs.endLocation",
      },
      body: JSON.stringify({ origin: { address: a }, destination: { address: b }, travelMode: "WALK" }),
      signal: AbortSignal.timeout(20000),
    });
    const d = await r.json().catch(() => ({}));
    const leg = d.routes?.[0]?.legs?.[0];
    for (const [q, loc] of [
      [a, leg?.startLocation],
      [b, leg?.endLocation],
    ]) {
      const lat = loc?.latLng?.latitude,
        lng = loc?.latLng?.longitude;
      if (Number.isFinite(lat) && Number.isFinite(lng)) located.set(q, { lat, lng });
    }
  }
}
function km(x, y) {
  if (!x || !y) return Infinity;
  const rad = (n) => (n * Math.PI) / 180;
  const q =
    Math.sin(rad(y.lat - x.lat) / 2) ** 2 +
    Math.cos(rad(x.lat)) * Math.cos(rad(y.lat)) * Math.sin(rad(y.lng - x.lng) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(q));
}

// Pure: day groups from located places. Must-go places seed days first; each day grows from its
// seed (or its lodging) by nearest neighbour, up to `perDay`.
function groupDays(days, places, perDay, where) {
  const groups = [];
  const left = new Map(); // city -> remaining places
  for (const p of places) {
    const k = p.city || "";
    if (!left.has(k)) left.set(k, []);
    left.get(k).push(p);
  }
  for (const day of days) {
    // That day's city first; places whose city is unknown fill in after.
    const own = left.get(day.city || "");
    const src = own && own.length ? own : left.get("");
    const group = [];
    if (src && src.length) {
      const mustAt = src.findIndex((p) => p.must);
      let seedAt = mustAt;
      if (seedAt < 0 && day.base && where(day.base)) {
        let best = Infinity;
        src.forEach((p, i) => {
          const d = km(where(day.base), where(p.query));
          if (d < best) (best = d), (seedAt = i);
        });
      }
      group.push(src.splice(Math.max(0, seedAt), 1)[0]);
      while (group.length < perDay && src.length) {
        let best = Infinity,
          at = 0;
        src.forEach((p, i) => {
          const d = Math.min(...group.map((g) => km(where(g.query), where(p.query)))) - (p.must ? 1000 : 0);
          if (d < best) (best = d), (at = i);
        });
        group.push(src.splice(at, 1)[0]);
      }
    }
    groups.push({ date: day.date, placeIds: group.map((p) => p.id), queries: group.map((p) => p.query) });
  }
  return groups;
}

async function largePlan(input, matrix, fetcher = fetch, key = readConfig().apiKey, budget = () => {}) {
  if (!key) throw Error("맥북에서 개발용 지도 키를 먼저 저장해 주세요.");
  const places = Array.isArray(input.places) ? input.places.slice(0, 600) : [];
  const days = Array.isArray(input.days) ? input.days.slice(0, 120) : [];
  if (!places.length || !days.length) throw Error("동선을 짤 장소와 날짜를 확인해 주세요.");
  const perDay = Math.max(2, Math.min(10, Number(input.perDay) || 6));
  await locate([...places.map((p) => p.query), ...days.flatMap((d) => d.addresses || [])], fetcher, key, budget);
  const where = (q) => located.get(q);
  const groups = groupDays(days, places, perDay, where);
  const routes = [];
  let retrievedAt = new Date().toISOString();
  for (const g of groups) {
    const day = days.find((d) => d.date === g.date);
    const addresses = [...new Set([...(day.addresses || []), ...g.queries])].slice(0, 10);
    if (addresses.length < 2) continue;
    const m = await matrix(addresses, input.modes);
    retrievedAt = m.retrievedAt;
    routes.push(...m.routes);
  }
  const placed = groups.reduce((n, g) => n + g.placeIds.length, 0);
  return {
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
}
// The app now groups days itself and asks for { kind: "locate" } in small batches (same as the Worker).
async function locateMany(addresses, fetcher = fetch, key = readConfig().apiKey, budget = () => {}) {
  if (!key) throw Error("맥북에서 개발용 지도 키를 먼저 저장해 주세요.");
  if (!Array.isArray(addresses) || addresses.length > 60 || addresses.some((a) => typeof a !== "string" || !a.trim() || a.length > 400))
    throw Error("위치를 찾을 주소를 확인해 주세요.");
  await locate(addresses, fetcher, key, budget);
  const out = {};
  for (const a of addresses) if (located.has(a)) out[a] = located.get(a);
  return { located: out };
}
module.exports = { largePlan, groupDays, km, locateMany };
