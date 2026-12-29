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
      module: m, exports: m.exports,
      require: (n) => (n.startsWith(".") ? load(path.resolve(path.dirname(file), n + ".ts")) : require(n)),
      URL, AbortController, setTimeout, clearTimeout, Date, Math, Set, Map,
    },
  );
  return m.exports;
}
const { searchScore, searchSaved, datesText } = load("src/savedSearch.ts");
const { addQuickEntry } = load("src/itineraryChat.ts");
const place = (id, name, extra = {}) => ({
  id, name, category: "관광", area: "", description: "", image: "", query: `${name}, Melbourne VIC 3000`,
  address: "1 Test St, Melbourne VIC 3000", sourcePostIds: [], matchStatus: "confirmed", ...extra,
});
const trip = {
  id: "t", name: "호주", city: "Uluru", country: "Australia", start: "2026-12-22", end: "2026-12-30",
  segments: [
    { id: "a", city: "Uluru", start: "2026-12-22", end: "2026-12-23" },
    { id: "b", city: "Melbourne", start: "2026-12-23", end: "2026-12-28" },
    { id: "c", city: "Sydney", start: "2026-12-28", end: "2026-12-30" },
  ],
  candidates: ["garden", "sydney", "market", "nogaddr"],
  importedPlaces: [
    place("sydney", "Royal Botanic Garden Sydney", { address: "Mrs Macquaries Rd, Sydney NSW 2000", query: "Royal Botanic Garden Sydney" }),
    place("garden", "로열 보태닉 가든스 멜버른", { googlePlaceId: "g-garden" }),
    place("market", "퀸 빅토리아 마켓"),
    place("removed", "로열 아케이드"),
    place("nogaddr", "하이어 그라운드", { matchStatus: "needs_confirmation" }),
  ],
  days: ["2026-12-23", "2026-12-25", "2026-12-27"].map((date) => ({
    date, items: date === "2026-12-23" ? [] : [{ id: "e" + date, time: "10:00", name: "로열 보태닉 가든스 멜버른", placeId: "garden" }],
  })),
};
const ids = (...a) => Array.from(searchSaved(trip, ...a), (h) => h.place.id);

test("a saved place is found by its Korean or its English name", () => {
  for (const [q, name] of [
    ["royal", "로열 보태닉 가든스"], ["royal botanic", "로열 보태닉 가든스"], ["로얄 보타닉", "Royal Botanic Gardens"],
    ["queen victoria", "퀸 빅토리아 마켓"], ["퀸빅토리아", "Queen Victoria Market"], ["시장", "Queen Victoria Market"],
    ["higher ground", "하이어 그라운드"], ["김렛", "Gimlet at Cavendish House"], ["lune", "룬 크루아상"], ["도서관", "State Library Victoria"],
  ])
    assert.ok(searchScore(q, name) > 0, `${q} → ${name}`);
  for (const [q, name] of [["royal", "룬 크루아상"], ["김렛", "Queen Victoria Market"], ["coffee", "로열 보태닉 가든스"], ["the", "Brae"]])
    assert.equal(searchScore(q, name), 0, `${q} ✕ ${name}`);
  // The exact spelling always comes before a match by sound.
  assert.ok(searchScore("royal", "Royal Arcade") > searchScore("royal", "로열 아케이드"));
});

test("saved results: this trip's list only, the searched city first, with every scheduled day", () => {
  assert.deepEqual(ids("royal", "Melbourne"), ["garden", "sydney"]);
  assert.deepEqual(ids("royal", "Sydney"), ["sydney", "garden"]);
  const hit = searchSaved(trip, "로열", "Melbourne")[0];
  assert.deepEqual(Array.from(hit.dates), ["2026-12-25", "2026-12-27"]);
  assert.equal(searchSaved(trip, "higher ground")[0].confirmed, false);
  // Google found the same place under a name that sounds nothing like the saved one.
  assert.deepEqual(ids("RBGV"), []);
  assert.deepEqual(ids("RBGV", "Melbourne", ["g-garden"]), ["garden"]);
  assert.equal(datesText(["2026-12-25", "2026-12-27", "2027-01-01"]), "12월 25일 (금), 27일 (일), 1월 1일 (금)");
});

test("a saved place added from the + sheet stays linked, and can be there twice on one day", () => {
  const input = { name: "로열 보태닉 가든스 멜버른", time: "15:00", address: "q", note: "해 질 때", place: { id: "garden", category: "관광" } };
  const e = addQuickEntry(trip, "2026-12-23", input).days[0].items[0];
  assert.equal(e.placeId, "garden");
  assert.equal(e.location.placeId, "garden");
  assert.equal(e.note, "해 질 때");
  const again = addQuickEntry(trip, "2026-12-25", input);
  assert.equal(again.error, "");
  assert.equal(again.days.find((d) => d.date === "2026-12-25").items.filter((x) => x.placeId === "garden").length, 2);
});
