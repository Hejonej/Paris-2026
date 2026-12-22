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
    {
      module,
      exports: module.exports,
      require: (n) => (n.startsWith(".") ? load(path.join(path.dirname(file), n + ".ts")) : require(n)),
      URL,
      Date,
      Math,
      Set,
      Map,
      JSON,
    },
  );
  cache[file] = module.exports;
  return module.exports;
}
const book = load("src/placeBook.ts");
const inbox = load("src/inbox.ts");
const plain = (v) => JSON.parse(JSON.stringify(v));

const place = (id, name, extra = {}) => ({
  id, name, category: "영감", area: "Melbourne", description: "", image: "", query: name,
  sourcePostIds: [], matchStatus: "needs_confirmation", ...extra,
});
function trip(id, name, places, extra = {}) {
  return {
    id, name, city: "Melbourne", start: "2026-12-19", end: "2026-12-29",
    importedPlaces: places, candidates: places.map((p) => p.id), days: [], ...extra,
  };
}

test("guesses several chapters and leaves unknown names for picking", () => {
  assert.deepEqual(plain(book.guessChapters({ name: "Lune Croissanterie" })), ["bakery"]);
  assert.deepEqual(plain(book.guessChapters({ name: "Industry Beans", note: "커피랑 크루아상 맛있음" })), ["bakery", "cafe"]);
  assert.deepEqual(plain(book.guessChapters({ name: "Fitzroy Pool", note: "야외 수영장" })), ["sights"]);
  assert.deepEqual(plain(book.guessChapters({ name: "State Library Victoria" })), ["sights"]);
  assert.deepEqual(plain(book.guessChapters({ name: "NGV International", note: "미술관 무료" })), ["culture"]);
  assert.deepEqual(plain(book.guessChapters({ name: "Queen Victoria Market" })), ["shopping"]);
  assert.deepEqual(plain(book.guessChapters({ name: "Higher Ground" })), ["etc"]);
  assert.deepEqual(plain(book.guessChapters({ name: "Higher Ground", category: "쇼핑" })), ["shopping"]);
  // "Barangaroo" is not a bar, "workshop" is not shopping.
  assert.deepEqual(plain(book.guessChapters({ name: "Barangaroo Reserve" })), ["etc"]);
  assert.ok(!book.guessChapters({ name: "Pottery workshop" }).includes("shopping"));
  assert.ok(book.guessChapters({ name: "Bar Americano" }).includes("bar"));
  assert.ok(book.guessChapters({ name: "Chin Chin", note: "태국 음식 저녁" }).includes("meal"));
});

test("gathers every trip and 내 보관함 once per place, with memos and schedule", () => {
  const a = trip("t1", "호주", [
    place("p1", "Lune Croissanterie", { note: "아침 일찍 줄 서기" }),
    place("p2", "Higher Ground"),
  ], { days: [{ date: "2026-12-21", items: [{ id: "e1", placeId: "p1", name: "Lune", time: "08:00" }] }] });
  const b = trip("t2", "상하이", [place("q1", "lune croissanterie")]);
  const gone = trip("t3", "지운 여행", [place("z1", "Deleted Cafe")], { deletedAt: "2026-12-01" });
  const state = { ...inbox.emptyInbox(), library: [{ id: "lib-1", name: "Brunetti Cafe", category: "맛집·카페", area: "", query: "", sourceItemIds: [], sourceUrl: "https://x", addedAt: "" }] };
  const all = book.buildBook([a, b, gone], state, book.emptyOverrides());
  assert.equal(all.length, 3);
  const lune = all.find((e) => e.name === "Lune Croissanterie");
  assert.equal(lune.note, "아침 일찍 줄 서기");
  assert.deepEqual(plain(lune.homes.map((h) => h.tripId)), ["t1", "t2"]);
  assert.deepEqual(plain(lune.homes[0].scheduled), ["2026-12-21"]);
  assert.ok(all.find((e) => e.name === "Brunetti Cafe").library);
  assert.equal(book.buildBook([a, b], state, book.emptyOverrides(), "t2").length, 1);
  assert.equal(book.buildBook([a, b], state, book.emptyOverrides(), "library").length, 1);

  const sections = book.chapterSections(all);
  assert.deepEqual(plain(sections.map((c) => c.id)), ["bakery", "cafe", "etc"]);
  assert.equal(book.chapterSections(all, "줄 서기").length, 1);
});

test("hand-picked chapters win, are kept per place name, and can be undone", () => {
  const a = trip("t1", "호주", [place("p2", "Higher Ground", { note: "브런치" })]);
  let o = book.setOverride(book.emptyOverrides(), "Higher Ground", ["cafe", "meal", "etc", "nope"]);
  assert.deepEqual(plain(o.chapters.higherground), ["cafe", "meal"]);
  const e = book.buildBook([a], inbox.emptyInbox(), o)[0];
  assert.equal(e.picked, true);
  assert.deepEqual(plain(e.chapters), ["cafe", "meal"]);
  // Stored data is checked on load.
  assert.deepEqual(plain(book.validOverrides({ chapters: { x: ["bar", 3, "etc"], y: "cafe" } }).chapters), { x: ["bar"] });
  assert.deepEqual(plain(book.validOverrides(null)), { version: 1, chapters: {} });
  o = book.setOverride(o, "Higher Ground", []);
  assert.equal(o.chapters.higherground, undefined);
  assert.deepEqual(plain(book.buildBook([a], inbox.emptyInbox(), o)[0].chapters), ["meal"]);
});

test("two places of one name in a trip both count, and each place is found once", () => {
  const a = trip("t1", "호주", [place("p1", "Mecca Coffee", { note: "브런치" }), place("p2", "mecca coffee"), place("p3", "Chin Chin", { note: "저녁" })]);
  const all = book.buildBook([a], inbox.emptyInbox(), book.setOverride(book.emptyOverrides(), "Mecca Coffee", ["cafe", "meal"]));
  assert.equal(all.length, a.candidates.length);
  assert.equal(new Set(all.map((e) => e.key)).size, 3);
  assert.ok(all.filter((e) => e.picked).length === 2);
  assert.equal(book.findEntries(all).length, 3);
  assert.deepEqual(plain(book.kindsInOrder("Mecca Coffee", ["meal", "cafe"])), ["cafe", "meal"]);
});
