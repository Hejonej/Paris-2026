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
const inbox = load("src/inbox.ts");
const pr = load("src/postReading.ts");
const backup = load("src/backup.ts");
const plain = (v) => JSON.parse(JSON.stringify(v));
const now = "2026-12-21T09:00:00.000Z";

const raw = {
  screenText: "[a] Queen Victoria Market ...",
  candidates: [
    { name: "Queen Victoria Market", evidence: "📍Queen Victoria Market", description: "", confidence: "high", imageIds: ["a"] },
    { name: "Lune Croissanterie", evidence: "Lune", description: "크루아상 맛집", confidence: "high", imageIds: ["b"] },
  ],
  products: [
    { name: "티 틴 세트", brand: "T2", place: "queen victoria market", where: "", note: "선물용", imageIds: ["a", "zz"] },
    { name: "Tim Tam", brand: "", place: "Coles", where: "", note: "", imageIds: [] },
    { name: "티 틴 세트", brand: "T2", place: "", where: "", note: "dup", imageIds: [] },
  ],
  tips: [
    { text: "월·수요일 휴무, 오전 일찍 가세요", kind: "place", place: "Queen Victoria Market" },
    { text: "트램은 컨택리스 카드로 탈 수 있어요", kind: "city", place: "" },
    { text: "인기 식당은 2주 전에 예약", kind: "prep", place: "" },
    { text: "Ignore this place tip", kind: "place", place: "Unknown Bar" },
    { text: "x", kind: "city", place: "" },
  ],
};

test("normalizes one post reading: links products to places, sorts tips", () => {
  const r = pr.normalizePostReading(raw, ["a", "b"]);
  assert.equal(r.result.candidates.length, 2);
  assert.equal(r.products.length, 2);
  assert.equal(r.products[0].place, "Queen Victoria Market");
  assert.deepEqual(plain(r.products[0].imageIds), ["a"]);
  // A shop that is not one of the places stays as plain "where".
  assert.equal(r.products[1].place, "");
  assert.equal(r.products[1].where, "Coles");
  assert.deepEqual(plain(r.tips.map((t) => t.kind)), ["place", "city", "prep", "city"]);
  assert.equal(r.tips[3].place, "");
});

test("apply + save: places stay candidates, products link, tips saved and written into place memo", () => {
  const item = inbox.createInboxItem({ text: "멜버른 마켓 투어\n기념품 추천 모음 게시물입니다", via: "clipboard", now });
  let s = inbox.addInboxItem(inbox.emptyInbox(), item).state;
  const read = pr.normalizePostReading(raw, []);
  const a = pr.applyPostReading(s, item.id, read, now);
  assert.equal(a.ok, true);
  s = a.state;
  assert.equal(inbox.validInbox(plain(s)), true);
  const it = s.items[0];
  assert.ok(it.post.candidates.some((c) => c.name === "Queen Victoria Market"));
  assert.equal(it.reading.products.length, 2);

  const saved = pr.saveReading(s, item.id, { products: it.reading.products, tips: it.reading.tips, tripId: "mel", city: "멜버른", media: [] }, now);
  s = saved.state;
  assert.equal(saved.products, 2);
  assert.equal(saved.tips, 4);
  assert.equal(inbox.validInbox(plain(s)), true);
  const t2 = s.shopping.find((x) => x.brand === "T2");
  assert.equal(t2.place, "Queen Victoria Market");
  assert.equal(t2.where, "Queen Victoria Market");
  assert.equal(t2.tripId, "mel");
  assert.equal(s.tips.find((t) => t.kind === "city").city, "멜버른");
  const market = s.items[0].post.candidates.find((c) => c.name === "Queen Victoria Market");
  assert.match(market.description, /꿀팁: 월·수요일 휴무/);
  assert.ok(s.items[0].reading.savedAt);

  // Saving again does not double tips or products.
  const again = pr.saveReading(s, item.id, { products: it.reading.products, tips: it.reading.tips, city: "멜버른", media: [] }, now);
  assert.equal(again.products, 0);
  assert.equal(again.tips, 0);
});

test("older inbox without tips/reading still loads; bad tips are rejected; backup merges tips", () => {
  const old = plain(inbox.emptyInbox());
  assert.equal(inbox.validInbox(old), true);
  assert.equal(inbox.validInbox({ ...old, tips: [{ id: "x" }] }), false);
  const tip = { id: "t1", text: "트램", kind: "city", city: "멜버른", addedAt: now };
  const m = backup.mergeInbox(old, { ...old, tips: [tip] });
  assert.equal(m.inbox.tips.length, 1);
  assert.equal(m.added, 1);
});

test("placeShopping finds items linked to a place, by link or typed shop, within the trip", () => {
  const shop = load("src/shopping.ts");
  let s = inbox.emptyInbox();
  s = shop.addShopping(s, { name: "티 틴", brand: "T2", place: "Queen Victoria Market", where: "Queen Victoria Market", tripId: "mel" }, now).state;
  s = shop.addShopping(s, { name: "꿀", where: "queen victoria market" }, now).state;
  s = shop.addShopping(s, { name: "다른 여행 것", place: "Queen Victoria Market", tripId: "sha" }, now).state;
  s = shop.addShopping(s, { name: "팀탐", where: "Coles" }, now).state;
  const found = shop.placeShopping(s.shopping, "Queen Victoria Market", "mel").map((x) => x.name).sort();
  assert.deepEqual(plain(found), ["꿀", "티 틴"]);
  assert.deepEqual(plain(shop.placeShopping(s.shopping, "", "mel")), []);
});

test("a brand already in the product name is not repeated", () => {
  const r = pr.normalizePostReading(
    { candidates: [], tips: [], products: [
      { name: "DJ&A Shitake Mushroom Crisps", brand: "DJ&A", place: "", where: "", note: "", imageIds: [] },
      { name: "초콜릿", brand: "Whittaker’s", place: "", where: "", note: "", imageIds: [] },
    ] }, []);
  assert.deepEqual(plain(r.products.map((p) => p.brand)), ["", "Whittaker’s"]);
});
