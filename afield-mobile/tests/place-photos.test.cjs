// Google photos on saved places: light, free (monthly stop), and the icon whenever there is no photo.
const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm"),
  { pathToFileURL } = require("node:url"),
  ts = require("typescript");
const workerUrl = pathToFileURL(path.resolve("worker-proposals/afield-claude-ai.js")).href;
const chinaMaps = { exports: {} };
vm.runInNewContext(ts.transpileModule(fs.readFileSync("src/chinaMaps.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { module: chinaMaps, exports: chinaMaps.exports, require });
const mod = { exports: {} };
vm.runInNewContext(
  ts.transpileModule(fs.readFileSync("src/placePhotos.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
  { module: mod, exports: mod.exports, require: () => chinaMaps.exports, setTimeout, clearTimeout, AbortController, Date, Map, Set, JSON, Object, Number, Math, Promise },
);
const { createPlacePhotos, photoTarget, MONTHLY_PHOTOS, billingMonth, PLACE_PHOTOS_KEY } = mod.exports;
const T0 = Date.parse("2026-12-22T12:00:00Z");
const targets = (n, from = 0) => Array.from({ length: n }, (_, i) => ({ query: `P${i + from}, Sydney` }));
function setup({ raw = null, answer } = {}) {
  const s = { raw, asked: [], now: T0 };
  s.photos = createPlacePhotos({
    now: () => s.now,
    read: async () => s.raw,
    write: async (v) => { s.raw = v; },
    ask: async (body, signal) => {
      s.asked.push(body);
      if (answer) return answer(body, signal, s);
      return { photos: body.places.map((p) => ({ status: "ok", googlePlaceId: "id-" + p.query, uri: "https://g/" + p.query, credits: [{ name: "Kim", uri: "" }] })) };
    },
  });
  s.saved = () => JSON.parse(s.raw);
  return s;
}

test("only a confirmed place with an address is looked up", () => {
  assert.equal(photoTarget({ name: "Lune", address: "119 Rose St" }, false), undefined);
  assert.equal(photoTarget({ name: "Lune", address: " " }, true), undefined);
  assert.equal(photoTarget({ name: "Lune", address: "119 Rose St" }, true).query, "Lune, 119 Rose St");
  assert.equal(photoTarget({ name: "书店", address: "上海市福州路465号" }, true), undefined);
});

test("asks for shown rows in small batches, once, and keeps only place ids on the device", async () => {
  const s = setup();
  await s.photos.show(targets(10));
  assert.deepEqual(s.asked.map((b) => b.places.length), [8, 2]);
  assert.equal(s.photos.get(targets(1)[0], "thumb").uri, "https://g/P0, Sydney");
  await s.photos.show(targets(10));
  assert.equal(s.asked.length, 2);
  assert.equal(s.saved().used, 10);
  assert.ok(!s.raw.includes("https://"), "photo links are not stored");
  // Next launch: the id is reused.
  const again = setup({ raw: s.raw });
  await again.photos.show(targets(1));
  assert.equal(again.asked[0].places[0].googlePlaceId, "id-P0, Sydney");
});

test("stops at the monthly amount and starts again next month", async () => {
  const s = setup({ raw: JSON.stringify({ version: 1, month: billingMonth(T0), used: MONTHLY_PHOTOS - 3, ids: {} }) });
  await s.photos.show(targets(10));
  assert.deepEqual(s.asked.map((b) => b.places.length), [3]);
  assert.ok(MONTHLY_PHOTOS < 1000);
  s.now = Date.parse("2027-01-01T07:00:00Z"); // still December in Pacific time
  await s.photos.show(targets(10));
  assert.equal(s.asked.length, 1);
  s.now = Date.parse("2027-01-01T09:00:00Z");
  await s.photos.show(targets(10));
  assert.equal(s.asked.length, 2);
  assert.equal(s.saved().used, 7);
});

test("a place without a photo keeps its icon and is not counted", async () => {
  const s = setup({ answer: (b) => ({ photos: b.places.map(() => ({ status: "none" })) }) });
  await s.photos.show(targets(2));
  await s.photos.show(targets(2));
  assert.equal(s.asked.length, 1);
  assert.equal(s.photos.get(targets(1)[0], "thumb"), undefined);
  assert.equal(s.saved().used, 0);
  assert.equal(s.photos.any(), false);
});

test("two failures pause for a while, then it tries again", async () => {
  const s = setup({ answer: () => { throw Error("offline"); } });
  for (let i = 0; i < 4; i++) await s.photos.show(targets(1));
  assert.equal(s.asked.length, 2);
  s.now += 6 * 60000;
  await s.photos.show(targets(1));
  assert.equal(s.asked.length, 3);
});

test("rows scrolled past before their turn are dropped", async () => {
  const s = setup({ answer: async (b, _signal, me) => {
    if (me.asked.length === 1) void me.photos.show(targets(2, 100));
    return { photos: b.places.map((p) => ({ status: "ok", uri: "https://g/" + p.query })) };
  } });
  await s.photos.show(targets(24));
  assert.deepEqual(s.asked.map((b) => b.places[0].query), ["P0, Sydney", "P100, Sydney"]);
});

test("a link that does not load goes back to the icon without asking again", async () => {
  const s = setup();
  const [t] = targets(1);
  await s.photos.show([t]);
  s.photos.failed(t, "thumb");
  assert.equal(s.photos.get(t, "thumb"), undefined);
  await s.photos.show([t]);
  assert.equal(s.asked.length, 1);
});

test("photo records stay out of the backup", () => {
  assert.ok(!fs.readFileSync("src/backup.ts", "utf8").includes(PLACE_PHOTOS_KEY));
});

function fakeGoogle(handlers = {}) {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, fields: init.headers["X-Goog-FieldMask"], body: init.body });
    const reply = (status, v) => ({ ok: status < 400, status, json: async () => v });
    if (url.includes("searchText")) return reply(200, handlers.search || { places: [{ id: "found1" }] });
    if (url.includes("/media")) return reply(200, { photoUri: "https://lh3.example/x" });
    if (url.endsWith("/stale1")) return reply(404, {});
    return reply(200, handlers.details || { id: "found1", photos: [{ name: "places/found1/photos/a", authorAttributions: [{ displayName: "Kim", uri: "//maps.google.com/k" }] }] });
  };
  return calls;
}
const post = async (body, env = { GOOGLE_MAPS_API_KEY: "secret-key" }) => {
  const { default: worker } = await import(workerUrl);
  const r = await worker.fetch(new Request("https://w.example/photos", { method: "POST", body: JSON.stringify(body) }), env);
  return { status: r.status, data: await r.json() };
};

test("/photos uses only the free lookups plus one photo, and never returns the key", async () => {
  const calls = fakeGoogle();
  const { data } = await post({ places: [{ query: "Lune, 119 Rose St" }] });
  assert.deepEqual(calls.map((c) => c.fields), ["places.id", "id,photos", undefined]);
  assert.match(calls[2].url, /maxWidthPx=200$/);
  assert.deepEqual(data.photos, [{ status: "ok", googlePlaceId: "found1", uri: "https://lh3.example/x", credits: [{ name: "Kim", uri: "https://maps.google.com/k" }] }]);
  assert.ok(!JSON.stringify(data).includes("secret-key"));
  fakeGoogle();
});

test("/photos: an old id is looked up again, no photo asks for none, bad requests are refused", async () => {
  let calls = fakeGoogle();
  assert.equal((await post({ places: [{ query: "Lune", googlePlaceId: "stale1" }], size: "large" })).data.photos[0].status, "ok");
  assert.match(calls.at(-1).url, /maxWidthPx=1200$/);
  calls = fakeGoogle({ details: { id: "found1" } });
  assert.equal((await post({ places: [{ query: "Lune" }] })).data.photos[0].status, "none");
  assert.ok(!calls.some((c) => c.url.includes("/media")));
  assert.equal((await post({ places: [] })).status, 400);
  assert.equal((await post({ places: Array(9).fill({ query: "a" }) })).status, 400);
  assert.equal((await post({ places: [{ query: "a", googlePlaceId: "../x/y" }] })).status, 400);
  assert.equal((await post({ places: [{ query: "a" }] }, {})).status, 503);
});
