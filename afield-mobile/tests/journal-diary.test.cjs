const test = require("node:test"), assert = require("node:assert/strict"), fs = require("fs"), path = require("path"), ts = require("typescript"), vm = require("vm");
const cache = new Map();
function load(file) {
  file = path.resolve(file);
  if (cache.has(file)) return cache.get(file).exports;
  const m = { exports: {} };
  cache.set(file, m);
  const js = ts.transpileModule(fs.readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  vm.runInNewContext(js, { module: m, exports: m.exports, Date, Math, Set, Map, Intl, URL, require: (n) => (n.startsWith(".") ? load(path.resolve(path.dirname(file), n) + ".ts") : require(n)) });
  return m.exports;
}
const { diaryDays, photoSources } = load("src/journalDiary.ts");
const plain = (v) => JSON.parse(JSON.stringify(v));
const rec = (id, date, entryId, more = {}) => ({ id, date, entryId, placeName: entryId, note: "n" + id, createdAt: `2026-12-22T00:00:0${id}Z`, ...more });
const item = (id, more = {}) => ({ id, name: id, time: "10:00", tag: "sightseeing", location: { label: id, query: id, description: "" }, ...more });
const trip = {
  id: "t", name: "호주", city: "Sydney", start: "2026-12-19", end: "2026-12-26", candidates: [],
  segments: [{ id: "a", city: "Sydney", start: "2026-12-19", end: "2026-12-21" }, { id: "b", city: "Melbourne", start: "2026-12-22", end: "2026-12-26" }],
  days: [
    { date: "2026-12-20", items: [item("cafe", { visitedOn: "2026-12-20" }), item("beach")] },
    { date: "2026-12-22", items: [item("lane")] },
  ],
  journal: [
    rec("1", "2026-12-20", "beach", { photoUri: "file:///d/journal-photos/1.jpg" }),
    rec("2", "2026-12-20", "gone"),
    rec("3", "2026-12-22", "lane"),
    rec("4", "2026-12-20", "cafe", { photoUri: "file:///d/journal-photos/4.jpg" }),
    rec("5", "2026-12-20", "beach", { note: "", photoUri: "file:///d/journal-photos/5.jpg" }),
  ],
};
test("diary shows every record once, latest day first, places in itinerary order, and never changes the trip", () => {
  const before = JSON.stringify(trip);
  const days = plain(diaryDays(trip));
  assert.equal(JSON.stringify(trip), before);
  assert.deepEqual(days.map((d) => d.date), ["2026-12-22", "2026-12-20"]);
  // A record whose place left that day is still shown, last.
  assert.deepEqual(days[1].stops.map((s) => s.placeName), ["cafe", "beach", "gone"]);
  assert.deepEqual(days[1].stops[1].photos.map((r) => r.id), ["1", "5"]);
  assert.deepEqual(days.flatMap((d) => d.stops.flatMap((s) => s.records.map((r) => r.id))).sort(), ["1", "2", "3", "4", "5"]);
  assert.deepEqual(days.map((d) => d.visited), [0, 1]);
  assert.notEqual(days[0].city, days[1].city);
});
test("a photo whose app folder moved is also looked for in the current folder", () => {
  const uri = "file:///old/Documents/journal-photos/a.jpg";
  assert.deepEqual(plain(photoSources(uri, "file:///new/Documents/")), [uri, "file:///new/Documents/journal-photos/a.jpg"]);
  assert.deepEqual(plain(photoSources(uri, "file:///old/Documents/")), [uri]);
  assert.deepEqual(plain(photoSources(uri, null)), [uri]);
});
