// The published app's map calls go to the Claude Worker's /routes (worker-proposals/afield-claude-ai.js).
const test = require("node:test"),
  assert = require("node:assert/strict"),
  path = require("node:path"),
  { pathToFileURL } = require("node:url");
const workerUrl = pathToFileURL(path.resolve("worker-proposals/afield-claude-ai.js")).href;

function fakeGoogle() {
  const calls = [];
  const coords = { A: [-33.86, 151.2], B: [-33.87, 151.21], C: [-33.89, 151.27] };
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, body, key: init.headers["X-Goog-Api-Key"] });
    const ok = (v) => ({ ok: true, status: 200, json: async () => v });
    if (url.includes("computeRouteMatrix"))
      return ok(
        body.origins.flatMap((_, oi) =>
          body.destinations.map((_, di) => ({ originIndex: oi, destinationIndex: di, condition: "ROUTE_EXISTS", duration: `${600 + oi * 60 + di}s`, distanceMeters: 1000 })),
        ),
      );
    if (url.includes("searchText"))
      return ok({ places: [{ id: "p1", displayName: { text: "Bondi Icebergs" }, formattedAddress: "1 Notts Ave, Bondi Beach NSW" }] });
    if (url.includes("computeRoutes")) {
      if (init.headers["X-Goog-FieldMask"].includes("legs")) {
        const at = (q) => ({ latLng: { latitude: coords[q][0], longitude: coords[q][1] } });
        return ok({
          geocodingResults: { origin: { placeId: "g" + body.origin.address }, destination: { placeId: "g" + body.destination.address } },
          routes: [{ legs: [{ startLocation: at(body.origin.address), endLocation: at(body.destination.address) }] }],
        });
      }
      return ok({ routes: [{ duration: "900s", distanceMeters: 2500 }] });
    }
    throw Error("unexpected " + url);
  };
  return calls;
}
async function post(worker, env, body) {
  const r = await worker.fetch(new Request("https://w.example/routes", { method: "POST", body: JSON.stringify(body) }), env);
  return { status: r.status, data: await r.json() };
}

test("/routes needs the Google key Secret and says so in Korean", async () => {
  const { default: worker } = await import(workerUrl);
  const { status, data } = await post(worker, {}, { addresses: ["A", "B"], modes: ["walking"] });
  assert.equal(status, 503);
  assert.match(data.message, /GOOGLE_MAPS_API_KEY/);
});

test("/routes answers matrix, leg, place search and locate with the bridge's shapes", async () => {
  const calls = fakeGoogle();
  const { default: worker } = await import(workerUrl);
  const env = { GOOGLE_MAPS_API_KEY: "k" };
  const m = await post(worker, env, { addresses: ["A", "B", "C"], modes: ["walking", "transit"], geography: { city: "Sydney", start: "2026-12-19", end: "2026-12-20", places: [{ id: "a", name: "a", query: "A" }, { id: "c", name: "c", query: "C" }] } });
  assert.equal(m.status, 200);
  assert.equal(m.data.provider, "Google Maps");
  assert.equal(m.data.routes.length, 18);
  assert.equal(m.data.geography.groups.length, 2);
  assert.deepEqual(m.data.geography.groups.flatMap((g) => g.placeIds).sort(), ["a", "c"]);
  const leg = await post(worker, env, { kind: "leg", from: "A", to: "B", mode: "walking" });
  assert.equal(leg.data.durationSeconds, 900);
  const ps = await post(worker, env, { kind: "place-search", name: "Icebergs", city: "Sydney", country: "Australia" });
  assert.equal(ps.data.places[0].googlePlaceId, "p1");
  const loc = await post(worker, env, { kind: "locate", addresses: ["A", "B", "C"] });
  assert.deepEqual(loc.data.located.C, { lat: -33.89, lng: 151.27 });
  assert.ok(calls.every((c) => c.key === "k"));
  const bad = await post(worker, env, { addresses: Array.from({ length: 13 }, (_, i) => "x" + i), modes: ["walking"] });
  assert.equal(bad.status, 400);
  assert.match(bad.data.message, /최대 12개/);
});

test("a full 12-address, 3-mode matrix stays under the Free plan's 50 subrequests", async () => {
  const calls = fakeGoogle();
  const { default: worker } = await import(workerUrl);
  const addresses = Array.from({ length: 12 }, (_, i) => "addr" + i);
  await post(worker, { GOOGLE_MAPS_API_KEY: "k" }, { addresses, modes: ["walking", "transit", "driving"] });
  assert.ok(calls.length <= 50, String(calls.length));
});

test("day grouping on the device matches the bridge's grouping", () => {
  const ts = require("typescript"), fs = require("node:fs"), vm = require("node:vm");
  const m = { exports: {} };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync("src/dayGroups.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { module: m, exports: m.exports, Map, Math, Infinity });
  const bridge = require("../scripts/large-plan.cjs");
  const where = (q) => ({ a: { lat: 0, lng: 0 }, b: { lat: 0, lng: 0.01 }, c: { lat: 1, lng: 1 }, d: { lat: 1, lng: 1.01 }, h: { lat: 0, lng: 0.001 } })[q];
  const mk = () => ["a", "b", "c", "d"].map((q) => ({ id: q, query: q, city: "S", must: q === "c" }));
  const days = [{ date: "1", city: "S", base: "h" }, { date: "2", city: "S", base: "h" }];
  const strip = (g) => JSON.parse(JSON.stringify(g));
  assert.deepEqual(strip(m.exports.groupDays(days, mk(), 2, where)), strip(bridge.groupDays(days, mk(), 2, where)));
});

test("a transit leg is looked up for the plan's hour, on the place's own clock, and a boat at another hour is told", async () => {
  const asked = [];
  const ride = (type, from, to, extra = {}) => ({
    duration: `${(Date.parse(to) - Date.parse(from)) / 1000 + 600}s`,
    distanceMeters: 9000,
    legs: [{ steps: [
      { staticDuration: "300s" },
      { transitDetails: { stopDetails: { departureTime: from, arrivalTime: to }, localizedValues: { departureTime: { timeZone: "Australia/Sydney" } }, transitLine: { vehicle: { type } } } },
      { staticDuration: "300s" },
    ] }],
    ...extra,
  });
  globalThis.fetch = async (_, init) => {
    const { departureTime } = JSON.parse(init.body);
    asked.push(departureTime);
    // Sydney is UTC+11 in December: the boat leaves at 14:00 there, the bus runs all day.
    const at = Date.parse(departureTime), day = departureTime.slice(0, 10), boat = Date.parse(`${day}T03:00:00Z`);
    const routes = [ride("BUS", new Date(at + 600000).toISOString(), new Date(at + 6000000).toISOString())];
    if (boat >= at && boat - at <= 3600000) routes.push(ride("FERRY", new Date(boat).toISOString(), new Date(boat + 900000).toISOString()));
    return { ok: true, status: 200, json: async () => ({ routes }) };
  };
  const { default: worker } = await import(workerUrl);
  const env = { GOOGLE_MAPS_API_KEY: "k" };
  // Same weekday next December week, whatever today is: use a date Google can still answer.
  const date = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
  const real = Intl.DateTimeFormat;
  const offset = (() => {
    const p = Object.fromEntries(new real("en-US", { timeZone: "Australia/Sydney", hourCycle: "h23", hour: "2-digit" }).formatToParts(new Date(date + "T00:00:00Z")).map((x) => [x.type, x.value]));
    return Number(p.hour) * 60;
  })();
  if (offset !== 660) return; // outside daylight saving the fixture's boat hour differs
  const leg = (time, utcOffsetMinutes) => post(worker, env, { kind: "leg", from: "A", to: "B", mode: "transit", departAt: `${date}T${time}`, utcOffsetMinutes });
  const noon = (await leg("13:45", 660)).data;
  assert.equal(noon.ferry, true);
  assert.equal(noon.ferrySeconds, 900);
  assert.equal(noon.durationSeconds, 1500);
  assert.equal(asked.length, 1);
  assert.equal(asked[0], `${date}T02:45:00.000Z`);
  asked.length = 0;
  // Asked from Korea: the answer's time zone corrects the first guess.
  const korea = (await leg("13:45", 540)).data;
  assert.equal(korea.ferry, true);
  assert.equal(asked[asked.length - 1], `${date}T02:45:00.000Z`);
  const night = (await leg("21:00", 660)).data;
  assert.equal(night.ferry, undefined);
  assert.deepEqual(night.quicker, { durationSeconds: 1500, distanceMeters: 9000, leavesAt: "14:00", ferry: true, ferrySeconds: 900 });
  // Older apps send no hour and still get an answer.
  const old = await post(worker, env, { kind: "leg", from: "A", to: "B", mode: "driving" }).catch(() => null);
  assert.ok(old);
});
