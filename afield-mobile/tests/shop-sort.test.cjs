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
const names = load("src/shopNames.ts");
const groups = load("src/shoppingGroups.ts");
const shop = load("src/shopping.ts");
const sort = load("src/shopSort.ts");
const inbox = load("src/inbox.ts");
const plain = (v) => JSON.parse(JSON.stringify(v));
const today = "2026-12-26";
const branch = "Chemist Warehouse Oxford Village";
const trip = {
  id: "aus", city: "Sydney", country: "Australia", segments: [{ id: "s", city: "Melbourne" }],
  days: [
    { date: "2026-12-24", items: [{ id: "m", name: "Chemist Warehouse Bourke St", tag: "shopping" }] },
    { date: "2026-12-27", items: [{ id: "a", name: branch, tag: "shopping" }, { id: "b", name: "Woolworths Town Hall", tag: "shopping" }] },
    { date: "2026-12-28", items: [{ id: "c", name: "Woolworths Bondi Beach 바비큐 장보기", tag: "shopping" }, { id: "d", name: "Aesop The Strand", tag: "shopping" }] },
  ],
};
let n = 0;
const item = (name, o = {}) => ({ id: "i" + n++, name, brand: "", where: "", note: "", sourceUrl: "", addedAt: "2026-12-2" + (n % 5), tripId: "aus", ...o });
const state = (...shopping) => ({ ...inbox.emptyInbox(), shopping });
const list = (items) => Object.fromEntries(groups.groupShopping(items, [trip], today).flatMap((s) => s.places.map((p) => [p.name, p.items.map((x) => x.name)])));

test("every way of writing one shop is one shop; similar words are not", () => {
  for (const w of ["Chemist Warehouse", "CHEMIST WAREHOUSE", "케미스트", "호주 케미스트 웨어하우스", branch]) assert.equal(names.shopKey(w), "#chemist", w);
  assert.equal(names.shopKey("Aēsop"), "#aesop");
  assert.equal(names.shopKey("T1 면세점"), names.shopKey("공항 면세점"));
  for (const w of ["Coleslaw Bar", "Direct Chemist Outlet", "Big Wave", "Sydney", ""]) assert.ok(!names.shopKey(w).startsWith("#"), w);
});

test("shop names already typed gather under the branch on the plan by themselves", () => {
  const got = list([
    item("OGX", { where: "Chemist Warehouse" }), item("연고", { where: "케미스트" }),
    item("마그네슘", { where: "호주 케미스트 웨어하우스", tripId: undefined }), item("B6", { place: "CHEMIST WAREHOUSE", where: "멜버른" }),
    item("파스", { place: branch, where: branch }), item("젤", { where: "Chemist Warehouse Bourke St" }), item("어그"),
  ]);
  assert.deepEqual(plain(got), { [branch]: ["OGX", "연고", "마그네슘", "B6", "파스", "젤"], "": ["어그"] });
});

test("a list written for one branch stays there while the plan still has it", () => {
  const items = [item("고기", { place: "Woolworths Bondi Beach 바비큐 장보기" }), item("팀탐", { where: "울워스" })];
  assert.deepEqual(plain(list(items)), { "Woolworths Town Hall": ["팀탐"], "Woolworths Bondi Beach 바비큐 장보기": ["고기"] });
  const stops = names.plannedStops([trip], today).flatMap((s) => s.names);
  assert.deepEqual([...shop.placeShopping(items, "Woolworths Town Hall", "aus", stops).map((x) => x.name)], ["팀탐"]);
  assert.deepEqual([...shop.placeShopping(items, "Woolworths Bondi Beach 바비큐 장보기", "aus", stops).map((x) => x.name)], ["고기", "팀탐"]);
});

test("a list with no trip joins the trip's list for the same shop that is not on the plan", () => {
  const out = groups.groupShopping([item("a", { where: "Coles" }), item("b", { where: "콜스", tripId: undefined })], [trip], today);
  assert.deepEqual(plain(out.flatMap((s) => s.places.map((p) => [p.name, p.items.length]))), [["Coles", 2]]);
});

test("offers by shop for things written with no shop, soonest first; unknown things are left alone", () => {
  const items = ["어그", "이솝 치약", "휘태커스 초콜렛", "Bicks vapo shower max", "CERAVE 클렌저", "하트치약", "타코 불닭", "라즈베리 초콜렛", "블랙모어스 슈가발란스(핑크?", "양털 슬리퍼", "파스타 면 집게"].map((x) => item(x));
  items.push(item("Urogen Probiotic for Women", { brand: "life-space" }), item("Gummy Bears", { brand: "The Natural Confectionery Co." }), item("Exalted Eye Serum", { brand: "Aēsop", where: "시드니" }));
  items.push(item("산 것 치약", { boughtAt: "x" }), item("가게 정한 치약", { where: "동네 약방" }));
  const got = Object.fromEntries(sort.shopOffers(items, [trip], today).map((o) => [o.shop.name, o.items.map((x) => x.name)]));
  assert.deepEqual(plain(got), {
    [branch]: ["Bicks vapo shower max", "CERAVE 클렌저", "하트치약", "블랙모어스 슈가발란스(핑크?", "Urogen Probiotic for Women"],
    "Woolworths Town Hall": ["휘태커스 초콜렛", "타코 불닭", "라즈베리 초콜렛", "Gummy Bears"],
    "Aesop The Strand": ["이솝 치약", "Exalted Eye Serum"],
  });
  assert.equal(sort.shopOffers(items, [], today).length, 0);
});

test("putting in a shop, what was unticked is not asked again, and undo brings all of it back", () => {
  const [a, b] = [item("CERAVE 클렌저", { tripId: undefined }), item("하트치약")];
  const s = state(a, b);
  const offer = sort.shopOffers(s.shopping, [trip], today)[0];
  const r = sort.putAtShop(s, [a.id], [b.id], offer.shop);
  assert.equal(inbox.validInbox(plain(r.state)), true);
  assert.deepEqual(plain(r.state.shopping[0]), { ...plain(a), where: branch, tripId: "aus" });
  assert.equal(sort.shopOffers(r.state.shopping, [trip], today).length, 0);
  assert.deepEqual(plain(sort.restoreItems(r.state, r.before).shopping), plain(s.shopping));
});

test("the same product in Korean and English is asked about, different ones are not", () => {
  const same = (a, b) => sort.looksSame(item(...a), item(...b));
  assert.ok(same(["ULTIBOOST MAGNESIUM GLYCINATE", { brand: "Swisse" }], ["스위스 마그네슘 글리시네이트", { brand: "Swisse" }]));
  assert.ok(same(["블랙모어스 슈가발란스(핑크?"], ["블랙모어스 슈가 밸런스", { brand: "BLACKMORES" }]));
  assert.ok(same(["lifespace 여성용 유산균"], ["Urogen Probiotic for Women", { brand: "life-space" }]));
  assert.ok(same(["이솝 치약"], ["Aesop Toothpaste 2개"]));
  assert.ok(!same(["lifespace 여성용 유산균"], ["Broad Spectrum Probiotic", { brand: "life-space" }]));
  assert.ok(!same(["블랙모어스 비타민 B6", { brand: "BLACKMORES" }], ["블랙모어스 슈가 밸런스", { brand: "BLACKMORES" }]));
  assert.ok(!same(["하트치약"], ["Colgate 미백치약 (Whitening)"]));
  assert.ok(!same(["초콜릿"], ["라즈베리 초콜렛"]));
});

test("merging keeps the fuller entry with both memos and photos, pastes only once, and can be undone", () => {
  const a = item("블랙모어스 슈가발란스(핑크?", { where: branch, note: "엄마 것" });
  const b = item("블랙모어스 슈가 밸런스", { brand: "BLACKMORES", place: "Chemist Warehouse", note: "90 TABLETS", sourceUrl: "https://x", photos: ["file:///1.jpg"] });
  const s = state(a, b);
  const places = (x) => groups.groupShopping(x.shopping, [trip], today).flatMap((g) => g.places);
  assert.deepEqual(plain(sort.samePair(places(s)).map((x) => x.id)), [a.id, b.id]);
  const r = sort.mergeSame(s, a.id, b.id);
  assert.equal(r.state.shopping.length, 1);
  assert.equal(r.kept.id, b.id);
  assert.equal(r.kept.note, "90 TABLETS\n블랙모어스 슈가발란스(핑크?\n엄마 것");
  assert.equal(inbox.validInbox(plain(r.state)), true);
  assert.equal(shop.newPlaceShopping(r.state.shopping, [{ name: a.name, place: "Chemist Warehouse" }], "aus").length, 0);
  assert.deepEqual(plain(sort.restoreItems(r.state, r.before).shopping).map((x) => x.id).sort(), [a.id, b.id].sort());
  assert.equal(sort.samePair(places(sort.keepApart(s, a.id, b.id).state)), undefined);
});

test("typing another shop on an item moves it out of the place its post named", () => {
  const s = state(item("연고", { place: "Mecca", where: "Mecca" }));
  const moved = shop.updateShopping(s, s.shopping[0].id, { where: "케미스트" }).state;
  assert.deepEqual(plain(list(moved.shopping)), { [branch]: ["연고"] });
  assert.equal(shop.updateShopping(s, s.shopping[0].id, { where: "Mecca", note: "x" }).state.shopping[0].place, "Mecca");
});
