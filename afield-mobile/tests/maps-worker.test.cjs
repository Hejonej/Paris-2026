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
