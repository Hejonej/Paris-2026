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
const m = load("src/mealSlots.ts");
const e = (id, time, extra = {}) => ({ id, time, name: id, ...extra });
const kind = (x) => x.tag || "sightseeing";
const plain = (v) => JSON.parse(JSON.stringify(v));

test("meals are guessed from meal places near meal times until the day is set by hand", () => {
  const items = [e("cafe", "08:40", { tag: "meal" }), e("museum", "10:00"), e("noodles", "12:40", { tag: "meal" }), e("shop", "15:00", { tag: "shopping" }), e("lulu", "18:10", { tag: "shopping" }), e("palazzo", "19:20", { tag: "meal" })];
  assert.deepEqual(plain(m.dayMeals({}, items, kind)), { cafe: "아침", noodles: "점심", palazzo: "저녁" });
  // A hand-set part wins (e.g. 저녁 set on a stop the clock calls 밤).
  const late = [e("a", "12:30", { tag: "meal" }), e("b", "22:55", { part: "저녁" })];
  assert.equal(m.dayMeals({}, late, kind).b, "저녁");
  // Once set by hand, only the stored meals count.
  assert.deepEqual(plain(m.dayMeals({ mealsSet: true }, [e("x", "12:00", { tag: "meal", meal: "저녁" })], kind)), { x: "저녁" });
});

test("empty slots sit at their time between filled ones; stretches read 오전 · 오후 · 밤", () => {
  const items = [e("museum", "10:00"), e("noodles", "12:40"), e("shop", "15:00"), e("bar", "21:00")];
  const tokens = m.dayTokens(items, { noodles: "점심" }, ["아침"]);
  assert.deepEqual(plain(tokens.map(m.tokenId)), ["slot:아침", "museum", "noodles", "shop", "slot:저녁", "bar"]);
  assert.equal(tokens[0].skipped, true);
  const labels = m.stretchLabels(tokens);
  assert.deepEqual(plain([labels.museum, labels.noodles, labels.shop, labels.bar]), ["오전", "점심", "오후", "밤"]);
});

test("a stop dropped right under an empty slot becomes that meal; a later drag keeps it", () => {
  const items = [e("museum", "10:00"), e("noodles", "12:40"), e("shop", "15:00"), e("palazzo", "19:20"), e("lulu", "20:00")];
  const tokens = m.dayTokens(items, { noodles: "점심" }, []);
  // [slot:아침?] check where 저녁 slot is, then drop palazzo under it.
  const ids = tokens.map(m.tokenId);
  const from = ids.indexOf("palazzo"), at = ids.indexOf("slot:저녁");
  const r = m.dropToken(tokens, "palazzo", (from < at ? at - 1 : at) + 1);
  assert.equal(r.meals.palazzo, "저녁");
  assert.equal(r.meals.noodles, "점심");
  const day = m.withMeals({ date: "d", items }, items, r.meals, ["아침"]);
  assert.equal(day.mealsSet, true);
  assert.deepEqual(plain(day.skipMeals), ["아침"]);
  assert.equal(day.items.find((x) => x.id === "palazzo").meal, "저녁");
  assert.equal(day.items.find((x) => x.id === "lulu").meal, undefined);
});

test("a visited stop moved to another day by chat no longer locks the app: it goes back, and empty rows go", () => {
  const { repairTripList } = load("src/tripRepair.ts");
  const trips = [{ id: "t", days: [
    { date: "2026-12-21", items: [e("a", "10:00")] },
    { date: "2026-12-25", items: [e("tour", "08:00"), e("rest", "18:00", { visitedOn: "2026-12-21", anchorKey: "휴식-2026-12-21" }), e("old", "19:00", { visitedOn: "2026-12-01" })] },
  ] }];
  const fixed = repairTripList(trips)[0];
  assert.deepEqual(plain(fixed.days[0].items.map((x) => x.id)), ["a", "rest"]);
  assert.deepEqual(plain(fixed.days[1].items.map((x) => x.id)), ["tour", "old"]);
  assert.equal(fixed.days[1].items[1].visitedOn, undefined);
  for (const d of fixed.days) for (const x of d.items) assert.ok(!x.visitedOn || x.visitedOn === d.date);
  // Empty 점심·저녁·휴식 rows with no place are dropped; ones with a place or a visit stay.
  const { withoutPlaceholders } = m;
  const clean = withoutPlaceholders({ days: [{ date: "d", items: [e("x", "18:00", { anchorKey: "저녁-2026-12-22" , name: "저녁" }), e("y", "12:00", { anchorKey: "점심-2026-12-22", name: "점심", location: { label: "L", query: "Q", description: "" } })] }] });
  assert.deepEqual(plain(clean.days[0].items.map((x) => x.id)), ["y"]);
});
