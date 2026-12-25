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
const shop = load("src/shopping.ts");
const backup = load("src/backup.ts");
const plain = (v) => JSON.parse(JSON.stringify(v));
const now = "2026-12-16T09:00:00.000Z";
const later = "2026-12-20T09:00:00.000Z";

function withPost() {
  const item = inbox.createInboxItem({
    text: "멜버른 쇼핑템 추천\n이솝 레저렉션 핸드밤\n선물용으로 최고\nT2 티 세트\n공항보다 시내가 저렴",
    via: "clipboard",
    now,
  });
  return { state: inbox.addInboxItem(inbox.emptyInbox(), item).state, item };
}

test("an older inbox without a shopping list still loads and counts zero", () => {
  const old = plain(inbox.emptyInbox());
  delete old.shopping;
  assert.equal(inbox.validInbox(old), true);
  assert.deepEqual(plain(shop.shoppingCounts(old)), { total: 0, bought: 0, left: 0 });
});

test("direct add, check as bought, uncheck", () => {
  let s = inbox.emptyInbox();
  const r = shop.addShopping(s, { name: " 핸드크림 ", brand: "Aesop", where: "멜버른 CBD", note: "선물", tripId: "mel" }, now);
  assert.equal(r.ok, true);
  s = r.state;
  assert.equal(inbox.validInbox(plain(s)), true);
  const id = s.shopping[0].id;
  assert.equal(s.shopping[0].name, "핸드크림");
  assert.equal(shop.addShopping(s, { name: "핸드크림", brand: "aesop" }, now).ok, false, "same item still to buy is not doubled");
  s = shop.setBought(s, id, true, later).state;
  assert.equal(s.shopping[0].boughtAt, later);
  assert.deepEqual(plain(shop.shoppingCounts(s, "mel")), { total: 1, bought: 1, left: 0 });
  assert.deepEqual(plain(shop.shoppingCounts(s, "other")), { total: 0, bought: 0, left: 0 });
  s = shop.setBought(s, id, false, later).state;
  assert.equal(s.shopping[0].boughtAt, undefined);
  assert.equal(inbox.validInbox(plain(s)), true);
});

test("candidates from a post move to shopping with the post's words, leave place review, and come back when removed", () => {
  let { state, item } = withPost();
  const c = item.post.candidates.find((x) => /핸드밤/.test(x.name)) || item.post.candidates[0];
  assert.ok(c, "post has a candidate");
  const before = inbox.pendingCandidates(state.items[0]).length;
  const r = shop.candidatesToShopping(state, item.id, [c.id], { where: "Melbourne", tripId: "mel" }, now);
  assert.equal(r.ok, true);
  state = r.state;
  const x = state.shopping[0];
  assert.equal(x.sourceItemId, item.id);
  assert.equal(x.where, "Melbourne");
  assert.equal(x.tripId, "mel");
  assert.equal(inbox.pendingCandidates(state.items[0]).length, before - 1);
  assert.equal(inbox.validInbox(plain(state)), true);
  // Doing it twice does not double it.
  assert.equal(shop.candidatesToShopping(state, item.id, [c.id], {}, now).state.shopping.length, 1);
  state = shop.removeShopping(state, x.id).state;
  assert.equal(state.shopping.length, 0);
  assert.equal(inbox.pendingCandidates(state.items[0]).length, before);
});

test("edit keeps bought state; to-buy sorted first", () => {
  let s = inbox.emptyInbox();
  s = shop.addShopping(s, { name: "A" }, now).state;
  s = shop.addShopping(s, { name: "B" }, later).state;
  const a = s.shopping.find((x) => x.name === "A").id;
  s = shop.setBought(s, a, true, later).state;
  s = shop.updateShopping(s, a, { note: "샀음 $20", where: "QV" }).state;
  const edited = s.shopping.find((x) => x.id === a);
  assert.equal(edited.boughtAt, later);
  assert.equal(edited.note, "샀음 $20");
  assert.equal(shop.updateShopping(s, a, { name: "  " }).ok, false);
  const sorted = shop.sortShopping(s.shopping);
  assert.deepEqual(plain(sorted.toBuy.map((x) => x.name)), ["B"]);
  assert.deepEqual(plain(sorted.bought.map((x) => x.name)), ["A"]);
});

test("a broken shopping entry makes the inbox invalid (so it is never overwritten)", () => {
  const s = plain(inbox.emptyInbox());
  s.shopping = [{ id: "x", name: 3 }];
  assert.equal(inbox.validInbox(s), false);
});

test("backup carries shopping items and restore only adds", () => {
  let mine = shop.addShopping(inbox.emptyInbox(), { name: "로컬 것" }, now).state;
  const theirs = shop.addShopping(inbox.emptyInbox(), { name: "백업 것" }, later).state;
  const r = backup.mergeInbox(mine, theirs);
  assert.equal(r.added, 1);
  assert.deepEqual(plain(r.inbox.shopping.map((x) => x.name).sort()), ["로컬 것", "백업 것"]);
  assert.equal(backup.mergeInbox(r.inbox, theirs).added, 0);
  const plainOld = backup.mergeInbox(inbox.emptyInbox(), inbox.emptyInbox()).inbox;
  assert.equal("shopping" in plainOld, false, "no empty list written for users without shopping items");
});

test("product photos: only private file copies, max 6, editable, kept valid", () => {
  const uris = Array.from({ length: 8 }, (_, i) => `file:///doc/shopping-photos/a/photo-${i}.jpg`);
  let s = shop.addShopping(inbox.emptyInbox(), { name: "팀탐", photos: ["https://x/y.jpg", ...uris] }, now).state;
  const x = s.shopping[0];
  assert.equal(x.photos.length, 6);
  assert.ok(x.photos.every((u) => u.startsWith("file://")));
  assert.equal(inbox.validInbox(plain(s)), true);
  s = shop.updateShopping(s, x.id, { photos: [] }).state;
  assert.equal("photos" in s.shopping[0], false);
  const bad = plain(s);
  bad.shopping[0].photos = [3];
  assert.equal(inbox.validInbox(bad), false);
  const noPhoto = shop.addShopping(inbox.emptyInbox(), { name: "사진 없음" }, now).state.shopping[0];
  assert.equal("photos" in noPhoto, false);
});

test("products read from screenshots are cleaned, deduped, and added with their screenshot as photo", () => {
  const drafts = shop.normalizeProducts(
    {
      products: [
        { name: " 레저렉션 핸드 밤 ", brand: "Aesop", where: "QV", note: "$45", imageIds: ["m0", "zz"] },
        { name: "레저렉션 핸드밤", brand: "aesop", where: "", note: "", imageIds: [] },
        { name: "", brand: "x", where: "", note: "", imageIds: [] },
        "junk",
      ],
    },
    ["m0", "m1"],
  );
  assert.equal(drafts.length, 1);
  assert.deepEqual(plain(drafts[0].imageIds), ["m0"]);
  assert.deepEqual(plain(shop.normalizeProducts({ nope: 1 }, [])), []);
  const media = [{ id: "m0", uri: "file:///doc/capture/m0.jpg" }];
  let r = shop.addProducts(inbox.emptyInbox(), drafts, media, { tripId: "mel", where: "Melbourne" }, now);
  assert.equal(r.added, 1);
  const x = r.state.shopping[0];
  assert.equal(x.where, "QV");
  assert.equal(x.tripId, "mel");
  assert.deepEqual(plain(x.photos), ["file:///doc/capture/m0.jpg"]);
  r = shop.addProducts(r.state, drafts, media, {}, now);
  assert.equal(r.ok, false);
  assert.equal(r.state.shopping.length, 1);
});

test("a list for the places of a trip keeps its order and comes in once, bought or not", () => {
  const list = [{ name: "치약 4개", note: "선물", place: "약국" }, { name: "연고", place: "약국" }, { name: "연고", place: "마트" }, { name: "패치", place: "", bought: true }];
  const first = shop.addPlaceShopping(inbox.emptyInbox(), list, "t", now);
  assert.equal(first.added, 4);
  assert.equal(inbox.validInbox(plain(first.state)), true);
  assert.equal(new Set(first.state.shopping.map((s) => s.id)).size, 4);
  const here = shop.placeShopping(first.state.shopping, ["다른 이름", "약국"], "t");
  assert.deepEqual([...shop.sortShopping(here).toBuy.map((s) => s.name)], ["치약 4개", "연고"]);
  assert.equal(shop.placeShopping(first.state.shopping, ["", undefined], "t").length, 0);
  const bought = shop.setBought(first.state, here[0].id, true, later).state;
  const again = shop.addPlaceShopping(bought, list, "t", later);
  assert.equal(again.added, 0);
  assert.equal(again.state, bought);
});
