const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm"),
  ts = require("typescript");
const cache = new Map();
function load(file) {
  file = path.resolve(file);
  if (cache.has(file)) return cache.get(file);
  const m = { exports: {} };
  cache.set(file, m.exports);
  vm.runInNewContext(
    ts.transpileModule(fs.readFileSync(file, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
    {
      module: m,
      exports: m.exports,
      require: (n) => (n.startsWith(".") ? load(path.resolve(path.dirname(file), n + ".ts")) : require(n)),
      URL, AbortController, setTimeout, clearTimeout, console,
    },
  );
  cache.set(file, m.exports);
  return m.exports;
}
const { retimeDay, reorderedDays, moveItem } = load("src/dayReorder.ts");
const t = load("src/timeOfDay.ts");
const trip = { planning: { fixed: [{ date: "2026-12-20", time: "19:30", name: "Bar Totti" }] } };
const e = (id, time, extra = {}) => ({ id, time, name: id, ...extra });

test("parts of the day instead of clock times", () => {
  assert.equal(t.partOfDay("08:30"), "아침");
  assert.equal(t.partOfDay("12:00"), "점심");
  assert.equal(t.partOfDay("15:00"), "오후");
  assert.equal(t.partOfDay("19:00"), "저녁");
  assert.equal(t.partOfDay("22:30"), "밤");
});

test("clock time only for bookings, flights and hotel check-in/out; repeated parts are shown once", () => {
  const items = [
    e("checkin", "09:00", { anchorKey: "in-h1-2026-12-20" }),
    e("brunch", "10:00"),
    e("museum", "10:45"),
    e("lunch", "12:30"),
    e("Bar Totti", "19:30"),
    e("flight", "22:00", { anchorKey: "flight-qf1-2026-12-20" }),
  ];
  assert.deepEqual(t.whenLabels(trip, "2026-12-20", items), ["09:00", "", "", "점심", "19:30", "22:00"]);
  assert.equal(t.whenLabel(trip, "2026-12-20", items[2]), "아침");
  assert.equal(t.rowWhen({ time: "13:00", kind: "place" }), "점심");
  assert.equal(t.rowWhen({ time: "13:00", kind: "fixed" }), "13:00");
});

test("a shared post goes to the trip whose city it names, upcoming trips first", () => {
  const { suggestTrip } = load("src/tripCity.ts");
  const trips = [
    { id: "old", city: "Sydney", country: "Australia", start: "2025-01-01", end: "2025-01-05" },
    { id: "aus", city: "Melbourne", country: "Australia", start: "2026-12-19", end: "2026-12-30",
      segments: [{ id: "a", city: "Sydney", country: "Australia", start: "2026-12-19", end: "2026-12-22" },
                 { id: "b", city: "Melbourne", country: "Australia", start: "2026-12-23", end: "2026-12-30" }] },
  ];
  assert.equal(suggestTrip(trips, "2026-12-19", "Best brunch in Sydney 🇦🇺"), "aus");
  assert.equal(suggestTrip(trips, "2026-12-19", "도쿄 맛집"), "");
});

test("a part set by hand wins, and an earlier stop can't show the same or a later part", () => {
  const items = [
    { id: "a", time: "14:00", name: "a" },
    { id: "b", time: "18:30", name: "lululemon" },
    { id: "c", time: "19:40", name: "chemist" },
    { id: "d", time: "22:55", name: "Palazzo Salato", part: "저녁" },
  ];
  assert.deepEqual(t.dayParts(items), ["점심", "오후", "오후", "저녁"]);
  assert.deepEqual(t.whenLabels(undefined, "2026-12-20", items), ["점심", "오후", "", "저녁"]);
  assert.equal(t.whenLabel(undefined, "2026-12-20", items[3]), "저녁");
});
