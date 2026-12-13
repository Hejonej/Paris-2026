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
const backup = load("src/backup.ts");
const plain = (v) => JSON.parse(JSON.stringify(v));
const now = "2026-12-06T09:00:00.000Z";
const trip = () => ({
  id: "mel",
  name: "Melbourne",
  city: "Melbourne",
  country: "Australia",
  start: "2026-12-19",
  end: "2026-12-23",
  days: [{ date: "2026-12-19", items: [{ id: "e1", time: "10:00", name: "기존 일정" }] }],
  candidates: [],
});

test("Instagram share with only a link is saved as link_only and asks for a screenshot", () => {
  const item = inbox.createInboxItem({
    text: "https://www.instagram.com/reel/C9abcDEF123/?igsh=MWx0dGZ4",
    via: "share",
    now,
  });
  assert.equal(item.post.platform, "instagram");
  assert.equal(item.post.url, "https://www.instagram.com/reel/C9abcDEF123/");
  assert.equal(item.readable, "link_only");
  assert.equal(item.post.candidates.length, 0);
  assert.equal(inbox.itemStatus(item), "needs_screenshot");
  const r = inbox.addInboxItem(inbox.emptyInbox(), item);
  assert.match(r.message, /스크린샷/);
});

test("xiaohongshu share text drops app boilerplate and keeps the title as a low-confidence candidate", () => {
  const raw =
    "33 【Seesaw Coffee 外滩店 - 小红书用户 | 小红书 - 你的生活指南】 😆 AbC12xYz 😆 http://xhslink.com/a/Xy9zAbC，复制本条信息，打开【小红书】App查看精彩内容！";
  const item = inbox.createInboxItem({ text: raw, via: "share", now });
  assert.equal(item.post.platform, "xiaohongshu");
  assert.equal(item.post.url, "http://xhslink.com/a/Xy9zAbC");
  assert.doesNotMatch(item.post.caption, /复制|小红书|xhslink|AbC12xYz/);
  assert.equal(item.readable, "title");
  assert.deepEqual(plain(item.post.candidates.map((c) => [c.name, c.confidence])), [["Seesaw Coffee 外滩店", "low"]]);
});

test("multi-line text becomes several candidates; the same link shared again stays one item", () => {
  const text = "Melbourne cafe list\n1. Market Lane Coffee\n2. Patricia Coffee Brewers\n@lune_croissanterie\nhttps://example.com/blog/mel";
  const a = inbox.createInboxItem({ text, via: "clipboard", now });
  assert.equal(a.readable, "text");
  assert.equal(a.post.platform, "web");
  const names = a.post.candidates.map((c) => c.name);
  assert.ok(names.includes("Market Lane Coffee"));
  assert.ok(names.includes("lune_croissanterie"));
  let s = inbox.addInboxItem(inbox.emptyInbox(), a).state;
  const again = inbox.createInboxItem({ text: "https://example.com/blog/mel\nHigher Ground", via: "share", now: "2026-12-06T10:00:00.000Z" });
  const r = inbox.addInboxItem(s, again);
  assert.equal(r.duplicate, true);
  assert.equal(r.state.items.length, 1);
  assert.ok(r.state.items[0].post.candidates.some((c) => c.name === "Higher Ground"));
});

test("내 보관함 saves without a trip, merges the same place from two posts, and links to a trip later", () => {
  let s = inbox.emptyInbox();
  const a = inbox.createInboxItem({ text: "Tokyo\nGlitch Coffee\nKoffee Mameya", via: "typed", now });
  const b = inbox.createInboxItem({ text: "도쿄 카페\nGlitch Coffee\nhttps://x.com/p/1", via: "typed", now: "2026-12-06T09:05:00.000Z" });
  s = inbox.addInboxItem(s, a).state;
  s = inbox.addInboxItem(s, b).state;
  const pick = (item, n) => item.post.candidates.filter((c) => c.name === n).map((c) => c.id);
  let r = inbox.saveToLibrary(s, a.id, [...pick(a, "Glitch Coffee"), ...pick(a, "Koffee Mameya")], "도쿄", now);
  assert.equal(r.ok, true);
  assert.equal(r.state.library.length, 2);
  r = inbox.saveToLibrary(r.state, b.id, pick(b, "Glitch Coffee"), "", now);
  assert.equal(r.state.library.length, 2);
  const glitch = r.state.library.find((p) => p.name === "Glitch Coffee");
  assert.deepEqual(plain(glitch.sourceItemIds.sort()), [a.id, b.id].sort());
  assert.equal(glitch.area, "도쿄");
  s = r.state;
  // Link to a trip: goes through the same needs_confirmation path as Instagram import.
  const post = inbox.libraryPost(s, glitch.id);
  const cid = inbox.libraryCandidateId(post, glitch.name);
  const t = inbox.addPostToTrip([trip()], "mel", post, [cid]);
  assert.equal(t.ok, true);
  const place = t.trips[0].importedPlaces.find((p) => p.name === "Glitch Coffee");
  assert.equal(place.matchStatus, "needs_confirmation");
  assert.ok(t.trips[0].candidates.includes(place.id));
  assert.deepEqual(plain(t.trips[0].days), plain(trip().days));
  s = inbox.markLibraryLinked(s, glitch.id, "mel");
  assert.deepEqual(plain(s.library.find((p) => p.id === glitch.id).tripIds), ["mel"]);
  assert.equal(inbox.validInbox(plain(s)), true);
});

test("saving to a trip is idempotent and records decisions so the item leaves the review list", () => {
  const item = inbox.createInboxItem({ text: "멜버른\nMarket Lane Coffee\nPatricia Coffee Brewers", via: "share", now });
  let s = inbox.addInboxItem(inbox.emptyInbox(), item).state;
  const ids = item.post.candidates.filter((c) => c.name !== "멜버른").map((c) => c.id);
  const first = inbox.addPostToTrip([trip()], "mel", item.post, ids);
  assert.equal(first.ok, true);
  assert.equal(first.trips[0].inspirations.length, 1);
  assert.equal(first.trips[0].importedPlaces.length, 2);
  const second = inbox.addPostToTrip(first.trips, "mel", item.post, ids);
  assert.equal(second.ok, true);
  assert.equal(second.trips[0].inspirations.length, 1);
  assert.equal(second.trips[0].importedPlaces.length, 2);
  s = inbox.markSavedToTrip(s, item.id, ids, "mel", now);
  const rest = item.post.candidates.filter((c) => !ids.includes(c.id)).map((c) => c.id);
  s = inbox.rejectCandidates(s, item.id, rest, now);
  assert.equal(inbox.itemStatus(s.items[0]), "done");
  s = inbox.undoDecision(s, item.id, rest[0]);
  assert.equal(inbox.itemStatus(s.items[0]), "to_review");
  assert.equal(inbox.addPostToTrip([trip()], "nope", item.post, ids).ok, false);
});

test("screenshots attached later are extracted into the same item", () => {
  const item = inbox.createInboxItem({ text: "https://www.instagram.com/p/AbCdEf123/", via: "share", now });
  let s = inbox.addInboxItem(inbox.emptyInbox(), item).state;
  const r = inbox.attachInboxMedia(s, item.id, { kind: "screenshots", media: [{ id: "m0", uri: "file:///doc/a.jpg" }] }, now);
  assert.equal(r.ok, true);
  assert.equal(r.state.items[0].readable, "screen");
  const e = inbox.applyInboxExtraction(r.state, item.id, {
    ok: true,
    at: now,
    result: { candidates: [{ id: "candidate-x", name: "Hareruya Pantry", kind: "screen", confidence: "high" }], screenText: "Hareruya Pantry" },
  });
  assert.equal(e.added, 1);
  assert.equal(inbox.itemStatus(e.state.items[0]), "to_review");
  assert.equal(inbox.attachInboxMedia(s, item.id, { kind: "screenshots", media: [{ id: "m0", uri: "https://x/a.jpg" }] }, now).ok, false);
  assert.equal(inbox.validInbox(plain(e.state)), true);
});

test("inbox loader rejects malformed data instead of guessing", () => {
  assert.equal(inbox.validInbox(null), false);
  assert.equal(inbox.validInbox({ version: 2, items: [], library: [] }), false);
  assert.equal(inbox.validInbox({ version: 1, items: [{ id: "x" }], library: [] }), false);
  assert.equal(inbox.validInbox(inbox.emptyInbox()), true);
  assert.equal(inbox.sharedError({ text: "  ", via: "typed", now }).length > 0, true);
});

test("backup restore only adds: existing trips are never replaced, the untouched sample is", () => {
  const sample = require("node:fs").readFileSync("src/data.ts", "utf8");
  assert.ok(sample.includes('id: "paris"'));
  const valid = (v) => Array.isArray(v);
  const mine = { ...trip(), name: "Melbourne (이 기기)" };
  const fromBackup = trip();
  const other = { ...trip(), id: "sh", name: "Shanghai" };
  const b = backup.buildBackup([fromBackup, other], inbox.emptyInbox(), now);
  const parsed = backup.parseBackup(JSON.stringify(b), valid);
  assert.equal(parsed.ok, true);
  const m = backup.mergeTrips([mine], parsed.backup.trips, "20261206");
  assert.equal(m.trips.length, 3);
  assert.equal(m.trips[0].name, "Melbourne (이 기기)");
  assert.equal(m.copies, 1);
  assert.equal(m.added, 1);
  assert.ok(m.trips.some((t) => t.id === "mel-restored-20261206" && t.name === "Melbourne (백업)"));
  // Restoring the same backup twice into the merged list adds nothing new for identical trips.
  assert.equal(backup.mergeTrips(m.trips, [other], "x").added, 0);
  assert.equal(backup.parseBackup("{", valid).ok, false);
  assert.equal(backup.parseBackup(JSON.stringify({ app: "afield", kind: "backup", version: 9 }), valid).ok, false);
  const ib = inbox.addInboxItem(inbox.emptyInbox(), inbox.createInboxItem({ text: "a\nB Cafe", via: "typed", now })).state;
  const mi = backup.mergeInbox(ib, ib);
  assert.equal(mi.added, 0);
  assert.equal(backup.mergeInbox(inbox.emptyInbox(), ib).added, 1);
});

test("a place memo is saved, trimmed, cleared and length-limited without touching other fields", () => {
  const ig = load("src/instagram.ts");
  const item = inbox.createInboxItem({ text: "멜버른\nMarket Lane Coffee", via: "share", now });
  const ids = item.post.candidates.filter((c) => c.name === "Market Lane Coffee").map((c) => c.id);
  const t = inbox.addPostToTrip([trip()], "mel", item.post, ids).trips;
  const placeId = t[0].importedPlaces[0].id;
  let r = ig.setPlaceNote(t, "mel", placeId, "  친구 추천, 주말 브런치  ");
  assert.equal(r.ok, true);
  const p = r.trips[0].importedPlaces[0];
  assert.equal(p.note, "친구 추천, 주말 브런치");
  assert.equal(p.matchStatus, "needs_confirmation");
  assert.equal(p.name, "Market Lane Coffee");
  r = ig.setPlaceNote(r.trips, "mel", placeId, "   ");
  assert.equal(r.trips[0].importedPlaces[0].note, undefined);
  assert.equal(ig.setPlaceNote(t, "mel", placeId, "x".repeat(1001)).ok, false);
  assert.equal(ig.setPlaceNote(t, "mel", "nope", "a").ok, false);
});

test("saving an Instagram place pre-fills its memo from the post's own words about it", () => {
  const ig = load("src/instagram.ts");
  const caption =
    "멜버른 카페 3곳 ☕️\n1. Market Lane Coffee\n싱글오리진 필터가 유명해요. 주말엔 줄 있어요\n2. Patricia Coffee Brewers\n스탠딩 바, 플랫화이트 추천\n#melbourne #cafe https://x.com/a";
  assert.equal(
    ig.placeNoteFromCaption(caption, "Market Lane Coffee", ["Market Lane Coffee", "Patricia Coffee Brewers"]),
    "싱글오리진 필터가 유명해요. 주말엔 줄 있어요",
  );
  assert.equal(
    ig.placeNoteFromCaption(caption, "Patricia Coffee Brewers", ["Market Lane Coffee", "Patricia Coffee Brewers"]),
    "스탠딩 바, 플랫화이트 추천",
  );
  // Name not in the caption (e.g. read from a screenshot): the start of the caption is the context.
  assert.match(ig.placeNoteFromCaption(caption, "Higher Ground", []), /^멜버른 카페 3곳/);
  assert.equal(ig.placeNoteFromCaption("", "A Cafe", []), "");
  const item = inbox.createInboxItem({ text: caption, via: "share", now });
  const ids = item.post.candidates.filter((c) => /Coffee/.test(c.name)).map((c) => c.id);
  const t = inbox.addPostToTrip([trip()], "mel", item.post, ids).trips;
  const ml = t[0].importedPlaces.find((p) => p.name === "Market Lane Coffee");
  assert.equal(ml.note, "싱글오리진 필터가 유명해요. 주말엔 줄 있어요");
  // A memo the user already wrote is never replaced by a later source.
  const edited = ig.setPlaceNote(t, "mel", ml.id, "내 메모").trips;
  const again = inbox.createInboxItem({ text: "다른 글\nMarket Lane Coffee\n크루아상도 맛있음", via: "share", now: "2026-12-07T00:00:00.000Z" });
  const ids2 = again.post.candidates.filter((c) => c.name === "Market Lane Coffee").map((c) => c.id);
  const t2 = inbox.addPostToTrip(edited, "mel", again.post, ids2).trips;
  assert.equal(t2[0].importedPlaces.find((p) => p.id === ml.id).note, "내 메모");
});
