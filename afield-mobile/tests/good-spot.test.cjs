const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm"),
  ts = require("typescript");
const root = path.resolve(__dirname, "..");
const cache = new Map();
function load(file) {
  const full = path.resolve(root, file);
  if (cache.has(full)) return cache.get(full).exports;
  const module = { exports: {} };
  cache.set(full, module);
  const local = (request) => {
    if (!request.startsWith(".")) return require(request);
    const base = path.resolve(path.dirname(full), request);
    return load([base, base + ".ts", base + ".tsx"].find((f) => fs.existsSync(f) && fs.statSync(f).isFile()));
  };
  const output = ts.transpileModule(fs.readFileSync(full, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  vm.runInThisContext(`(function(require, module, exports) {${output}\n})`, { filename: full })(local, module, module.exports);
  return module.exports;
}
const { goodSpots, topSpots, openDates } = load("src/goodSpot.ts");
const { spotsFor } = load("src/moveDay.ts");

// Points a few hundred metres apart on one street: x is kilometres east.
const at = (x) => ({ lat: -37.81, lng: 144.96 + x / 88 });
const map = { market: at(0), library: at(1), garden: at(5), river: at(6), lunch: at(0.5), new: at(1.2), icn: { lat: 37.46, lng: 126.44 } };
const where = (q) => map[q];
const stop = (id, time, tag = "sightseeing", q = id, extra = {}) => ({ id, time, name: id, tag, placeId: "p-" + id, location: { label: id, query: q, description: "" }, ...extra });
const trip = (days, extra = {}) => ({
  id: "t", city: "Melbourne", country: "Australia", start: days[0].date, end: days.at(-1).date, candidates: [], importedPlaces: [], days, ...extra,
});
const entry = (extra = {}) => ({ id: "new-stop", time: "12:00", name: "새 곳", tag: "sightseeing", placeId: "p-new", location: { label: "새 곳", query: "new", description: "" }, ...extra });
const ask = (extra = {}) => ({ entry: entry(), where, today: "2026-12-24", now: 9 * 60, ...extra });
const two = () =>
  trip([
    { date: "2026-12-24", items: [stop("garden", "10:00"), stop("river", "15:00")] },
    { date: "2026-12-25", items: [stop("market", "10:00"), stop("library", "15:00")] },
  ]);

test("the day and the order that add the least way come first, with the nearest stop as the reason", () => {
  const [best] = goodSpots(two(), ask());
  assert.equal(best.date, "2026-12-25");
  assert.match(best.reasons[0], /‘library’에서 직선 200m/);
});

test("days gone by, days with this place and days in another city are never suggested", () => {
  const t = trip(
    [{ date: "2026-12-18", items: [] }, { date: "2026-12-24", items: [stop("new", "10:00")] }, { date: "2026-12-25", items: [] }, { date: "2026-12-26", items: [] }],
    { segments: [{ id: "m", city: "Melbourne", start: "2026-12-18", end: "2026-12-25" }, { id: "s", city: "Sydney", start: "2026-12-26", end: "2026-12-26" }] },
  );
  assert.deepEqual(openDates(t, "p-new", "Melbourne", "2026-12-24"), ["2026-12-25"]);
  assert.ok(goodSpots(t, ask({ city: "Melbourne" })).every((s) => s.date === "2026-12-25"));
});

test("today: nothing before now or before a stop already done", () => {
  const t = trip([{ date: "2026-12-24", items: [stop("market", "10:00", "sightseeing", "market", { visitedOn: "2026-12-24" }), stop("library", "15:00")] }]);
  const spots = goodSpots(t, ask({ now: 14 * 60 }));
  assert.ok(spots.length && spots.every((s) => s.when !== "오전" && s.spot.after !== ""));
  assert.deepEqual(goodSpots(t, ask({ now: 16 * 60 })).map((s) => s.spot.after), ["library", "library"]);
});

test("closed days and closed parts of the day are left out, and the hours are given as a reason", () => {
  const hours = { name: "", business: "OPERATIONAL", dated: { from: "2026-12-24", special: ["2026-12-25"], open: [["2026-12-24", 480, 720]] } };
  const spots = goodSpots(two(), ask({ hours }));
  assert.ok(spots.length);
  assert.ok(spots.every((s) => s.date === "2026-12-24" && s.when === "오전"));
  assert.ok(spots[0].reasons.some((r) => r.startsWith("영업 08:00–12:00")));
});

test("somewhere to eat goes to a free meal; a bar goes to the evening", () => {
  const t = trip([{ date: "2026-12-25", items: [stop("market", "10:00"), stop("lunch", "12:30", "meal"), stop("library", "15:00")] }]);
  const meal = goodSpots(t, ask({ entry: entry({ tag: "meal" }) }));
  assert.equal(meal[0].when, "저녁");
  assert.ok(!meal.some((s) => s.when === "점심"));
  assert.equal(goodSpots(t, ask({ entry: entry({ name: "Siglo Bar", tag: "other" }) }))[0].when, "밤");
});

test("never in the air, before landing or with a plane to catch", () => {
  const D = "2026-12-24";
  const t = trip([{ date: D, items: [stop("market", "10:00"), stop("dep", "17:00", "transport", "icn", { anchorKey: `flight-x-${D}`, name: "출발" })] }], {
    planning: { flights: [{ id: "x", kind: "departure", date: D, time: "19:00", query: "icn" }], fixed: [], stays: [], mustIds: [], start: "09:00", end: "21:00", buffer: 0 },
  });
  const spots = goodSpots(t, ask({ now: 8 * 60 }));
  assert.ok(spots.length);
  assert.ok(spots.every((s) => s.spot.after !== "dep"));
  assert.ok(spots.every((s) => s.spot.day.items.find((e) => e.id === "new-stop").time <= "15:00"));
  // Shared numbers around the flight say nothing, so they are not shown.
  const numbers = spotsFor(t, D, entry(), "오후").map((s) => s.number).filter(Boolean);
  assert.equal(new Set(numbers).size, numbers.length);
});

test("without positions there is still a suggestion, and the short list prefers different days", () => {
  const all = goodSpots(two(), ask({ where: () => undefined }));
  assert.ok(all.length);
  assert.ok(!all[0].reasons.some((r) => /직선/.test(r)));
  const top = topSpots(goodSpots(two(), ask()));
  assert.equal(top.length, 3);
  assert.equal(new Set(top.slice(0, 3).map((s) => s.date)).size, 2);
  assert.ok(top[0].score <= top[1].score);
});

test("a long trip with full days is worked out quickly", () => {
  const days = Array.from({ length: 10 }, (_, d) => ({
    date: `2026-12-${String(20 + d).padStart(2, "0")}`,
    items: Array.from({ length: 10 }, (_, i) => stop(`s${d}-${i}`, `${String(9 + i).padStart(2, "0")}:00`, i === 3 ? "meal" : "sightseeing", i % 2 ? "market" : "library")),
  }));
  const from = performance.now();
  assert.ok(goodSpots(trip(days), ask({ today: "2026-12-20" })).length);
  const ms = performance.now() - from;
  console.log("ms", Math.round(ms));
  assert.ok(ms < 1500, `${ms}ms`);
});

test("one more visit on a day is never suggested right next to the first one", () => {
  const t = trip([{ date: "2026-12-24", items: [stop("new", "10:00"), stop("market", "13:00"), stop("library", "16:00")] }]);
  const spots = goodSpots(t, ask({ dates: ["2026-12-24"] }));
  assert.ok(spots.length);
  assert.ok(spots.every((s) => s.spot.after && s.spot.after !== "new"));
});
