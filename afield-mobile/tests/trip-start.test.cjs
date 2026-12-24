const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  vm = require("node:vm"),
  path = require("node:path"),
  ts = require("typescript");
const cache = {};
function load(file) {
  if (cache[file]) return cache[file];
  const module = { exports: {} };
  cache[file] = module.exports;
  vm.runInNewContext(
    ts.transpileModule(fs.readFileSync(file, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
    { module, exports: module.exports, require: (n) => (n.startsWith(".") ? load(path.join(path.dirname(file), n + ".ts")) : require(n)), URL, Date, Math, Set, Map, JSON },
  );
  cache[file] = module.exports;
  return module.exports;
}
const start = load("src/tripStart.ts");
const connect = load("src/connect.ts");
const cover = load("src/tripCover.ts");
const { emptyInbox } = load("src/inbox.ts");
const plain = (v) => JSON.parse(JSON.stringify(v));
let n = 0;
const uid = () => "id" + n++;
const flight = (number, fromCode, toCode, departDate, departTime, arriveDate, arriveTime) => ({ airline: "", number, fromCode, fromName: "", toCode, toName: "", departDate, departTime, arriveDate, arriveTime });
const there = flight("TW501", "ICN", "SYD", "2026-12-18", "21:40", "2026-12-19", "10:15");
const trip = (id, city, extra = {}) => ({ id, name: id, city, start: "", end: "", days: [], candidates: [], ...extra });
const place = (id, name, extra = {}) => ({ id, name, category: "", area: "", description: "", image: "", query: name, sourcePostIds: [], matchStatus: "needs_confirmation", ...extra });
const today = "2026-12-24";

test("a trip gets a Korean name, and a second one is told apart", () => {
  assert.equal(start.suggestName("Melbourne", []), "멜버른 여행");
  assert.equal(start.suggestName("Melbourne", [{ name: "멜버른 여행" }, { name: "멜버른 여행 2" }]), "멜버른 여행 3");
  assert.equal(start.suggestName("Nowhereville", []), "Nowhereville 여행");
});
test("flights give the dates and keep the same city twice as two stays", () => {
  const list = [
    flight("CC4", "MEL", "SYD", "2026-12-27", "06:00", "2026-12-27", "07:25"),
    there,
    flight("BB2", "SYD", "MEL", "2026-12-23", "11:55", "2026-12-23", "13:25"),
    flight("DD5", "SYD", "ICN", "2027-01-01", "11:00", "2027-01-01", "20:00"),
  ];
  const t = start.flightTrip(list);
  assert.deepEqual([t.start, t.end, t.city, t.returns], ["2026-12-18", "2027-01-01", "Sydney", true]);
  assert.deepEqual(plain(t.picked.map((p) => p.kind)), ["arrival", "transfer", "transfer", "departure"]);
  const plan = start.flightPlan(t.picked, t.start, t.end, uid);
  assert.deepEqual(plain(plan.segments.map((s) => [s.city, s.start, s.end])), [
    ["Sydney", "2026-12-19", "2026-12-23"],
    ["Melbourne", "2026-12-23", "2026-12-27"],
    ["Sydney", "2026-12-27", "2027-01-01"],
  ]);
  assert.equal(plan.flights.filter((f) => f.pending).length, 0);
});
test("flights that never come home are not read as a way back", () => {
  assert.equal(start.flightTrip([there]).returns, false);
  const t = start.flightTrip([there, flight("MU744", "SYD", "PVG", "2026-12-30", "09:20", "2026-12-30", "16:50")]);
  assert.equal(t.returns, false);
  assert.equal(t.picked[1].kind, "transfer");
  // Home from another airport of the same country counts.
  assert.equal(start.flightTrip([there, flight("X1", "SYD", "PUS", "2026-12-30", "09:20", "2026-12-30", "18:00")]).returns, true);
});
test("saved places of the new city are offered: not other cities, visited or planned ones, or deleted trips", () => {
  const old = trip("지난 멜버른", "Melbourne", {
    start: "2025-01-01", end: "2025-01-02",
    days: [{ date: "2025-01-01", items: [{ id: "e", time: "10:00", name: "간 곳", placeId: "b", visitedOn: "2025-01-01" }] }],
    candidates: ["a", "b"],
    importedPlaces: [place("a", "Lune", { address: "119 Rose St, Fitzroy VIC 3065", matchStatus: "confirmed", sourcePostIds: ["p"] }), place("b", "간 곳")],
    inspirations: [{ id: "p", name: "글", url: "", caption: "", owner: "", username: "", collection: "", category: "", candidates: [] }],
  });
  const gone = trip("삭제", "Melbourne", { deletedAt: "2026-01-01", candidates: ["z"], importedPlaces: [place("z", "Deleted")] });
  const tokyo = trip("도쿄", "Tokyo", { candidates: ["t"], importedPlaces: [place("t", "Fuglen")] });
  const fresh = trip("new", "Melbourne");
  const inbox = { ...emptyInbox(), library: [
    { id: "l1", name: "Higher Ground", category: "", area: "멜버른", query: "Higher Ground 멜버른", sourceItemIds: [], sourceUrl: "", addedAt: "" },
    { id: "l2", name: "Tsutaya", category: "", area: "도쿄", query: "Tsutaya 도쿄", sourceItemIds: [], sourceUrl: "", addedAt: "" },
  ] };
  const all = [old, gone, tokyo, fresh];
  const before = JSON.stringify(all);
  const picks = connect.savedFor(all, inbox, fresh, today);
  assert.deepEqual(plain(picks.map((p) => [p.name, p.from])), [["Lune", "지난 멜버른"], ["Higher Ground", "내 보관함"]]);
  const r = connect.connectSaved(all, "new", picks);
  assert.equal(r.added, 2);
  const made = r.trips.find((t) => t.id === "new");
  const lune = made.importedPlaces.find((p) => p.name === "Lune");
  // The checked address comes along, so it is not asked for again.
  assert.deepEqual([lune.matchStatus, lune.address], ["confirmed", "119 Rose St, Fitzroy VIC 3065"]);
  assert.ok(made.inspirations.some((p) => p.id === "p"));
  assert.equal(made.candidates.length, 2);
  assert.equal(r.trips.find((t) => t.id === old.id), old);
  assert.equal(JSON.stringify(all), before);
  assert.equal(connect.savedFor(r.trips, inbox, made, today).length, 0);
});
test("the shelf leads with the trip under way, then the nearest one, then ideas, then the last one back", () => {
  const now = trip("now", "Melbourne", { start: "2026-12-18", end: "2027-01-02" });
  const far = trip("far", "Paris", { start: "2027-05-01", end: "2027-05-03" });
  const near = trip("near", "Tokyo", { start: "2027-02-01", end: "2027-02-03" });
  const idea = trip("idea", "Berlin");
  const p1 = trip("p1", "Rome", { start: "2025-01-01", end: "2025-01-03" });
  const p2 = trip("p2", "Rome", { start: "2026-01-01", end: "2026-01-03" });
  const ids = (s) => plain([s.main?.id, s.ahead.map((t) => t.id), s.past.map((t) => t.id)]);
  assert.deepEqual(ids(cover.tripShelf([p1, idea, far, now, near, p2], today)), ["now", ["near", "far", "idea"], ["p2", "p1"]]);
  assert.deepEqual(ids(cover.tripShelf([p1, p2], today)), ["p2", [], ["p1"]]);
  assert.equal(cover.tripShelf([], today).main, undefined);
});
test("the cover is the traveler's photo first, else the city they are in today", () => {
  const t = trip("t", "Sydney", { country: "Australia", start: "2026-12-18", end: "2026-12-30", segments: [
    { id: "1", city: "Sydney", country: "Australia", start: "2026-12-18", end: "2026-12-23" },
    { id: "2", city: "Melbourne", country: "Australia", start: "2026-12-23", end: "2026-12-27" },
    { id: "3", city: "Sydney", country: "Australia", start: "2026-12-27", end: "2026-12-30" },
  ] });
  assert.equal(cover.tripCover(t, today).google.query, "Melbourne, Australia");
  assert.equal(cover.tripCover(t, "2026-12-01").google.query, "Sydney, Australia");
  assert.deepEqual(plain(cover.tripCover({ ...t, coverUri: "file:///x.jpg" }, today)), { uri: "file:///x.jpg" });
});
test("one next step, by what the trip already has", () => {
  const day = [{ date: "2027-01-01", items: [] }];
  assert.equal(start.nextStep(trip("t", "Melbourne")).id, "collect");
  assert.equal(start.nextStep(trip("t", "Melbourne", { days: day, candidates: ["a", "b", "c", "d", "e"] })).id, "plan");
  assert.equal(start.nextStep(trip("t", "Melbourne", { days: day, planning: { flights: [{}], stays: [] } })).id, "stay");
});
