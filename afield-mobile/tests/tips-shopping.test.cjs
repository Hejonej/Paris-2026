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
const tips = load("src/tips.ts");
const groups = load("src/shoppingGroups.ts");
const slots = load("src/slotSuggest.ts");
const plain = (v) => JSON.parse(JSON.stringify(v));
const trip = {
  id: "aus",
  name: "호주",
  city: "Sydney",
  country: "Australia",
  start: "2026-12-19",
  end: "2026-12-26",
  segments: [
    { id: "s1", city: "Sydney", country: "Australia", start: "2026-12-19", end: "2026-12-21" },
    { id: "s2", city: "Melbourne", country: "Australia", start: "2026-12-22", end: "2026-12-26" },
  ],
  candidates: [],
  importedPlaces: [],
  places: [],
  days: [
    { date: "2026-12-22", items: [{ id: "e1", time: "10:00", name: "Queen Victoria Market" }] },
    { date: "2026-12-23", items: [
      { id: "e2", time: "08:30", name: "Lune Croissanterie", tag: "cafe" },
      { id: "e3", time: "12:30", name: "Chin Chin", tag: "meal" },
      { id: "e4", time: "15:00", name: "NGV", tag: "sightseeing" },
    ] },
    { date: "2026-12-24", items: [{ id: "e5", time: "11:00", name: "Royal Botanic Gardens", tag: "sightseeing" }] },
  ],
};
const tip = (o) => ({ id: o.text, kind: "city", city: "Melbourne", addedAt: "x", ...o });

test("city tips show in full on arrival day and as a count on later days; prep tips listed", () => {
  const list = [tip({ text: "트램은 컨택리스로", tripId: "aus" }), tip({ text: "멜버른 무료 트램존" }), tip({ text: "시드니 오팔 카드", city: "Sydney" }), tip({ text: "2주 전 예약", kind: "prep", tripId: "aus" })];
  const arrive = tips.dayTips(list, trip, "2026-12-22", "2026-12-10");
  assert.equal(arrive.length, 1);
  assert.equal(arrive[0].arrival, true);
  assert.equal(arrive[0].tips.length, 2);
  const later = tips.dayTips(list, trip, "2026-12-23", "2026-12-10");
  assert.equal(later[0].arrival, false);
  assert.equal(tips.dayTips(list, trip, "2026-12-19", "2026-12-10")[0].tips[0].text, "시드니 오팔 카드");
  assert.equal(tips.prepTips(list, trip, "2026-12-18").length, 1);
});

test("once the trip starts, prep tips leave 할 일 and stay readable in their city's tips", () => {
  const bbq = tip({ text: "공원 BBQ에 갈 때 집게를 챙기세요", kind: "prep", tripId: "aus" });
  const tram = tip({ text: "트램은 컨택리스로", tripId: "aus" });
  assert.equal(tips.prepTips([bbq], trip, "2026-12-19").length, 0);
  assert.equal(tips.prepTips([bbq], trip, "2026-12-22").length, 0);
  assert.equal(tips.prepTips([bbq], { ...trip, start: "" }, "2026-12-22").length, 1);
  const both = tips.dayTips([bbq, tram], trip, "2026-12-22", "2026-12-22")[0];
  assert.equal(both.arrival, true);
  assert.deepEqual(plain(both.tips.map((t) => t.text)), [tram.text, bbq.text]);
  const only = tips.dayTips([bbq], trip, "2026-12-22", "2026-12-22")[0];
  assert.equal(only.arrival, false);
  assert.equal(only.tips.length, 1);
  assert.equal(tips.dayTips([bbq], trip, "2026-12-19", "2026-12-22").length, 0);
});

test("사고 싶은 것 groups by today, later days, unplanned places and anywhere", () => {
  const item = (name, where, place, tripId = "aus") => ({ id: name, name, brand: "", where, note: "", place, tripId, sourceUrl: "", addedAt: "x" });
  const out = groups.groupShopping(
    [item("T2 티 틴", "Queen Victoria Market", "Queen Victoria Market"), item("토트백", "Lune Croissanterie", "Lune Croissanterie"), item("팀탐", "Coles"), item("선크림", "Mecca", "Mecca"), item("꿀", "멜버른")],
    [trip],
    "2026-12-22",
  );
  assert.deepEqual(plain(out.map((s) => s.id)), ["today", "later", "unplanned", "anywhere"]);
  assert.equal(out[0].places[0].name, "Queen Victoria Market");
  assert.equal(out[1].places[0].date, "2026-12-23");
  // A shop the app knows (Coles) has its own list even when it is not on the plan; a city does not.
  assert.deepEqual(plain(out[2].places.map((p) => p.name)), ["Coles", "Mecca"]);
  assert.deepEqual(plain(out[3].places[0].items.map((x) => x.name)), ["꿀"]);
  assert.equal(groups.shopKind({ name: "티 틴 세트", brand: "T2", note: "" }), "food");
  assert.equal(groups.shopKind({ name: "레저렉션 핸드밤", brand: "Aesop", note: "" }), "beauty");
  assert.equal(groups.shopKind({ name: "에코백", brand: "", note: "" }), "other");
});

test("slot offer: a free meal slot for food, the lightest day otherwise, nothing without a plan", () => {
  const today = "2026-12-22";
  const lunch = slots.suggestSlot(trip, { name: "Hochi Mama restaurant", category: "식당", area: "Melbourne" }, today);
  assert.equal(lunch.date, "2026-12-22");
  assert.match(lunch.label, /점심 빈 칸/);
  const sight = slots.suggestSlot(trip, { name: "Hosier Lane", area: "Melbourne" }, today);
  assert.equal(sight.date, "2026-12-22");
  assert.match(sight.label, /오후/);
  assert.equal(slots.suggestSlot({ ...trip, days: trip.days.map((d) => ({ ...d, items: [] })) }, { name: "Hosier Lane" }, today), null);
  assert.equal(slots.suggestSlot(trip, { name: "NGV", area: "Melbourne" }, today), null);
});
