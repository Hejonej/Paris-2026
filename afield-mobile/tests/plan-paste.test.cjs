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
const { parsePlan, pastedShopping, pastePlan } = load("src/planPaste.ts");
const { applyChatDays, editSnapshot } = load("src/manualEditing.ts");
const plain = (v) => JSON.parse(JSON.stringify(v));
const D1 = "2027-03-01", D2 = "2027-03-02";
const place = (id, name) => ({ id, name, category: "", area: "", description: "", image: "", query: `${name}, 1 Test St`, sourcePostIds: [], matchStatus: "confirmed" });
const trip = () => ({
  id: "t", city: "테스트", candidates: ["p1", "p2"], importedPlaces: [place("p1", "Cafe One"), place("p2", "Shop Two"), place("p3", "Bar Three")],
  planning: { stays: [], flights: [], fixed: [{ id: "f", name: "저녁 약속", date: D1, time: "18:00", duration: 120 }] },
  days: [
    { date: D1, items: [
      { id: "flight", time: "13:00", name: "도착", origin: "ai", anchorKey: "flight-x", tag: "transport" },
      { id: "ai1", time: "15:00", name: "Cafe One", origin: "ai", placeId: "p1" },
      { id: "ai2", time: "16:00", name: "Bar Three", origin: "ai", placeId: "p3" },
      { id: "aiMust", time: "16:30", name: "꼭", origin: "ai", must: true },
      { id: "seen", time: "17:00", name: "본 곳", origin: "ai", visitedOn: D1 },
      { id: "fixed", time: "18:00", name: "저녁 약속", origin: "ai" },
      { id: "mine", time: "20:00", name: "내가 넣은 곳" },
    ] },
    { date: D2, items: [{ id: "other", time: "09:00", name: "다음 날", origin: "ai" }] },
  ],
});
const block = (days) => JSON.stringify({ afieldPlan: 1, days });

test("reads a copied block, even with words around it", () => {
  const r = parsePlan(`일정\n${block([{ date: D1, items: [{ time: "9:05", name: " A ", tag: "nope", meal: "점심" }] }])}\n끝`);
  assert.equal(r.ok, true);
  assert.deepEqual(plain(r.plan), [{ date: D1, items: [{ time: "09:05", name: "A", meal: "점심" }] }]);
});

test("refuses anything that is not a whole plan", () => {
  const good = block([{ date: D1, items: [{ time: "10:00", name: "A" }] }]);
  for (const raw of ["", "안녕", good.slice(0, -4), '{"a":1}', block([]), block([{ date: "3월", items: [] }]),
    block([{ date: D1, items: [{ time: "25:00", name: "A" }] }]), block([{ date: D1, items: [{ time: "10:00", name: "" }] }])]) {
    const r = parsePlan(raw);
    assert.equal(r.ok, false, raw);
    assert.ok(r.message);
  }
});

test("keeps bookings, visited, must and own stops; replaces old AI stops on pasted dates only", () => {
  const t = trip();
  const before = plain(t);
  const r = pastePlan(t, [{ date: D1, items: [
    { time: "14:00", name: "카페", place: "p1", note: "라떼" },
    { time: "15:30", name: "상점", saved: "shop two" },
    { time: "18:00", name: "저녁 약속" },
    { time: "21:00", name: "산책", query: "River Walk" },
  ] }], { replace: true, now: 1 });
  assert.deepEqual([...r.days[0].items.map((e) => e.name)], ["도착", "카페", "상점", "꼭", "본 곳", "저녁 약속", "내가 넣은 곳", "산책"]);
  assert.equal(r.days[1], t.days[1]);
  const [cafe, shop] = [r.days[0].items[1], r.days[0].items[2]];
  assert.equal(cafe.placeId, "p1");
  assert.equal(cafe.note, "라떼");
  assert.equal(cafe.location.query, "Cafe One, 1 Test St");
  assert.equal(shop.placeId, "p2");
  assert.equal(r.days[0].items[7].location.query, "River Walk");
  assert.deepEqual([...r.changes[0].already], ["저녁 약속"]);
  // p1 is in the new plan, so only p3 counts as taken out.
  assert.deepEqual([...r.removed.map((e) => e.id)], ["ai2"]);
  assert.deepEqual(plain(t), before);
});

test("can add without taking anything out, and pasting twice adds nothing", () => {
  const t = trip();
  const plan = [{ date: D1, items: [{ time: "11:00", name: "상점", place: "p2" }] }];
  const once = pastePlan(t, plan, { replace: false, now: 1 });
  assert.equal(once.days[0].items.length, 8);
  assert.equal(once.removed.length, 0);
  const twice = pastePlan({ ...t, days: once.days }, plan, { replace: true, now: 2 });
  assert.equal(twice.changes[0].added.length, 0);
});

test("dates outside the trip are reported, not added", () => {
  const r = pastePlan(trip(), [{ date: "2027-04-01", items: [{ time: "11:00", name: "A" }] }], { replace: true, now: 1 });
  assert.deepEqual([...r.outside], ["2027-04-01"]);
  assert.equal(r.changes.length, 0);
});

test("saves through the itinerary edit: saved places stay, a removed stop goes back to the list", () => {
  const t = trip();
  const r = pastePlan(t, [{ date: D1, items: [{ time: "14:00", name: "카페", place: "p1" }] }], { replace: true, now: 1 });
  const saved = applyChatDays([t], "t", r.days, editSnapshot(t), r.removed);
  assert.equal(saved.ok, true);
  assert.deepEqual([...saved.trips[0].candidates], ["p1", "p2", "p3"]);
  assert.equal(saved.trips[0].importedPlaces.length, 3);
  assert.deepEqual(plain(saved.trips[0].planning), plain(t.planning));
});

const fix = (items) => JSON.stringify({ afieldPlan: 2, days: [{ date: D1, items }] });
const fixed = (t, items) => pastePlan(t, parsePlan(fix(items)).plan, { replace: true, now: 5 });

test("a correction swaps and moves only the stops it names", () => {
  const t = trip();
  t.days[0].items.push({ id: "p", time: "10:00", name: "닫은 곳", location: { label: "닫은 곳", query: "x", description: "" } }, { id: "q", time: "11:00", name: "산책" });
  const r = fixed(t, [
    { time: "10:30", name: "상점", place: "p2", replaces: { name: "닫은 곳" } },
    { time: "11:30", name: "산책", was: "11:00" },
  ]);
  const names = [...r.days[0].items.map((e) => e.name)];
  assert.ok(names.includes("상점") && !names.includes("닫은 곳"));
  assert.ok(names.includes("Bar Three"), "old AI stops are not touched by a correction");
  assert.equal(r.days[0].items.find((e) => e.id === "q").time, "11:30");
  assert.equal(r.days[0].items.length, t.days[0].items.length);
  // Never a saved place, so it is not saved as one now.
  assert.equal(r.removed.length, 0);
  // Pasting it again does nothing.
  const again = fixed({ ...t, days: r.days }, [
    { time: "10:30", name: "상점", place: "p2", replaces: { name: "닫은 곳" } },
    { time: "11:30", name: "산책", was: "11:00" },
  ]);
  assert.deepEqual(plain(again.days), plain(r.days));
  assert.equal(again.changes[0].skipped.length, 0);
});

test("a correction leaves what the traveler changed, visited or booked", () => {
  const t = trip();
  t.days[0].items.unshift({ id: "q", time: "12:15", name: "산책" });
  const r = fixed(t, [
    { time: "11:30", name: "산책", was: "11:00" },
    { time: "10:30", name: "상점", place: "p2", replaces: { name: "지운 곳" } },
    { time: "17:10", name: "다른 곳", replaces: { name: "본 곳" } },
    { time: "18:10", name: "다른 저녁", replaces: { name: "저녁 약속" } },
  ]);
  assert.deepEqual(plain(r.days), plain(t.days));
  assert.deepEqual([...r.changes[0].skipped], ["산책", "상점", "다른 곳", "다른 저녁"]);
});

test("a correction must say which stop it is about", () => {
  assert.equal(parsePlan(fix([{ time: "10:00", name: "A" }])).ok, false);
});

test("a correction can add a stop, and updates a note only if it was not rewritten", () => {
  const t = trip();
  t.days[0].items.unshift({ id: "a", time: "10:00", name: "시장", note: "점심" }, { id: "b", time: "11:00", name: "공원", note: "내가 쓴 메모" });
  const r = fixed(t, [
    { time: "12:00", name: "식당", add: true },
    { time: "08:00", name: "시장", was: "10:00", wasNote: "점심", note: "아침" },
    { time: "09:00", name: "공원", was: "11:00", wasNote: "산책", note: "달리기" },
  ]);
  const by = (n) => r.days[0].items.find((e) => e.name === n);
  assert.equal(by("식당").time, "12:00");
  assert.equal(by("시장").note, "아침");
  assert.equal(by("공원").note, "내가 쓴 메모");
  assert.equal(by("공원").time, "09:00");
});

test("a correction can go by order alone, whatever the times are now", () => {
  const t = trip();
  const at = (id, time, extra = {}) => ({ id, time, name: id, ...extra });
  t.days[0].items = [at("바", "14:00"), at("미술관", "15:00"), at("식당", "18:10", { placeId: "p3" }), at("카페", "18:12")];
  const items = [
    { name: "장보기", query: "Market", replaces: { name: "x", place: "p3" } },
    { name: "숙소 저녁", add: true, after: { name: "장보기" } },
    { name: "바", after: { name: "미술관" } },
  ];
  const r = fixed(t, items);
  assert.deepEqual([...r.days[0].items.map((e) => e.name)], ["미술관", "바", "장보기", "숙소 저녁", "카페"]);
  const times = [...r.days[0].items.map((e) => e.time)];
  assert.deepEqual(times, [...times].sort());
  assert.equal(r.days[0].items.find((e) => e.name === "카페"), t.days[0].items[3]);
  assert.deepEqual([...r.removed.map((e) => e.id)], ["식당"]);
  // Pasting it again changes nothing.
  assert.deepEqual(plain(fixed({ ...t, days: r.days }, items).days), plain(r.days));
  // Without the stops it is about, nothing is added.
  const bare = { ...t, days: [{ ...t.days[0], items: [at("카페", "18:12")] }, t.days[1]] };
  const none = fixed(bare, items);
  assert.deepEqual([...none.days[0].items.map((e) => e.name)], ["카페"]);
  assert.deepEqual([...none.changes[0].skipped], ["장보기", "숙소 저녁", "바"]);
});

test("stops at the same minute keep the corrected order", () => {
  const t = trip();
  t.days[0].items = [{ id: "a", time: "18:00", name: "식당" }, { id: "b", time: "18:00", name: "카페" }];
  const r = fixed(t, [{ name: "장보기", replaces: { name: "식당" } }, { name: "숙소 저녁", add: true, after: { name: "장보기" } }]);
  assert.deepEqual([...r.days[0].items.map((e) => e.name)], ["장보기", "숙소 저녁", "카페"]);
});

test("a correction can bring a stop from another day, once", () => {
  const t = trip();
  t.days[0].items.unshift({ id: "k", time: "07:00", name: "먼 카페", placeId: "p2", meal: "아침", note: "옛 메모" });
  const raw = JSON.stringify({ afieldPlan: 2, days: [{ date: D2, items: [{ time: "08:45", name: "먼 카페", place: "p2", note: "새 메모", from: [D1] }] }] });
  const run = (x) => pastePlan(x, parsePlan(raw).plan, { replace: true, now: 5 });
  const r = run(t);
  assert.ok(!r.days[0].items.some((e) => e.id === "k"));
  assert.deepEqual(plain(r.days[1].items[0]), { id: "k", time: "08:45", name: "먼 카페", placeId: "p2", note: "새 메모" });
  assert.equal(r.days[0].items.length, t.days[0].items.length - 1);
  assert.equal(r.removed.length, 0);
  assert.deepEqual([...r.changes[0].sent.map((e) => e.id)], ["k"]);
  // Again: already there, nothing changes.
  assert.deepEqual(plain(run({ ...t, days: r.days }).days), plain(r.days));
  // Deleted by the traveler, or already visited: left alone.
  const gone = trip();
  assert.deepEqual([...run(gone).changes[0].skipped], ["먼 카페"]);
  assert.deepEqual(plain(run(gone).days), plain(gone.days));
  t.days[0].items[0].visitedOn = D1;
  assert.deepEqual(plain(run(t).days), plain(t.days));
});

test("a correction can set times and take stops off, once", () => {
  const t = trip();
  t.days[0].items = [
    { id: "a", time: "07:30", name: "빵집", placeId: "p1", must: true },
    { id: "b", time: "08:00", name: "가게", placeId: "p2" },
    { id: "c", time: "12:00", name: "커피", note: "옛 메모" },
    { id: "v", time: "13:00", name: "본 곳", visitedOn: D1 },
    { id: "f", time: "18:00", name: "저녁 약속" },
  ];
  const items = [
    { time: "07:00", name: "요가", add: true },
    { time: "08:40", name: "커피", set: true, note: "포장" },
    { time: "10:15", name: "빵집", set: true, note: "새 메모", wasNote: ["다른 메모"] },
    { name: "가게", place: "p2", remove: true },
    { name: "본 곳", remove: true },
    { time: "19:00", name: "저녁 약속", set: true },
    { time: "15:00", name: "지운 곳", set: true },
  ];
  const r = fixed(t, items);
  assert.deepEqual([...r.days[0].items.map((e) => e.time + e.name)], ["07:00요가", "08:40커피", "10:15빵집", "13:00본 곳", "18:00저녁 약속"]);
  assert.equal(r.days[0].items[1].note, "포장");
  assert.equal(r.days[0].items[1].id, "c");
  assert.equal(r.days[0].items[2].note, undefined);
  assert.deepEqual([...r.removed.map((e) => e.id)], ["b"]);
  assert.deepEqual([...r.changes[0].skipped], ["본 곳", "저녁 약속", "지운 곳"]);
  const again = fixed({ ...t, days: r.days }, items);
  assert.deepEqual(plain(again.days), plain(r.days));
  assert.equal(again.changes[0].moved.length + again.changes[0].added.length, 0);
});

test("the traveler's own stop keeps following the stop it was put after", () => {
  const t = trip();
  t.days[0].items = [
    { id: "a", time: "13:00", name: "커피" },
    { id: "b", time: "14:00", name: "시장" },
    { id: "own", time: "14:05", name: "직접 넣은 빵집", placeId: "p1" },
    { id: "own2", time: "14:06", name: "직접 넣은 가게" },
    { id: "y", time: "14:30", name: "아침 요가" },
    { id: "c", time: "15:00", name: "그릇 가게" },
  ];
  const items = [
    { time: "07:00", name: "호텔에서 요가", add: true, unless: "요가" },
    { time: "08:45", name: "커피", set: true },
    { time: "08:55", name: "시장", set: true },
    { time: "10:20", name: "그릇 가게", set: true },
  ];
  const r = fixed(t, items);
  assert.deepEqual([...r.days[0].items.map((e) => e.id)], ["a", "b", "own", "own2", "y", "c"]);
  assert.deepEqual([...r.changes[0].already], ["호텔에서 요가"]);
  assert.equal(r.removed.length, 0);
  assert.deepEqual(plain(fixed({ ...t, days: r.days }, items).days), plain(r.days));
});

test("a 꼭 갈 곳 named by the correction moves to its new day once, and stays 꼭", () => {
  const t = trip();
  t.days[0].items = [
    { id: "m", time: "14:10", name: "Cafe One", origin: "ai", placeId: "p1", must: true },
    { id: "seen", time: "15:00", name: "Shop Two", placeId: "p2", must: true, visitedOn: D1 },
  ];
  const plan = parsePlan(JSON.stringify({ afieldPlan: 2, days: [
    { date: D1, items: [{ name: "Cafe One", place: "p1", remove: true }, { name: "Shop Two", place: "p2", remove: true }] },
    { date: D2, items: [
      { name: "Cafe One", place: "p1", remove: true },
      { time: "07:30", name: "카페", place: "p1", add: true, must: true },
      { time: "10:00", name: "산책", add: true },
    ] },
  ] }));
  assert.equal(plan.ok, true);
  const run = (trip) => pastePlan(trip, plan.plan, { replace: true, now: 1 });
  const r = run(t);
  assert.deepEqual([...r.days[0].items.map((e) => e.id)], ["seen"]);
  assert.deepEqual([...r.changes[0].skipped], ["Shop Two"]);
  assert.deepEqual([...r.days[1].items.map((e) => `${e.time} ${e.name} ${!!e.must}`)], ["07:30 카페 true", "09:00 다음 날 false", "10:00 산책 false"]);
  assert.equal(applyChatDays([t], "t", r.days, editSnapshot(t), r.removed).ok, true);
  assert.deepEqual([...run({ ...t, days: r.days }).days[1].items.map((e) => e.name)], ["카페", "다음 날", "산책"]);
});

test("a block may carry only what to buy, under the name each place has in the trip", () => {
  const r = parsePlan(JSON.stringify({ afieldPlan: 2, shopping: [
    { name: "카페", place: "p1", items: [{ name: "원두", note: "2봉" }, { name: "" }] },
    { name: "Shop", items: [{ name: "컵", bought: true }] },
    { name: "", items: [{ name: "가방" }] },
    { name: "빈 곳", items: [] },
  ], days: [] }));
  assert.equal(r.ok, true);
  assert.equal(r.plan.length, 0);
  assert.deepEqual(plain(pastedShopping(trip(), r.shopping)), [
    { name: "원두", note: "2봉", place: "Cafe One" }, { name: "컵", bought: true, place: "Shop" }, { name: "가방", place: "" },
  ]);
  assert.equal(parsePlan(JSON.stringify({ afieldPlan: 2, days: [], shopping: [] })).ok, false);
});

test("a place listed twice on a day is visited twice, and pasting again adds nothing", () => {
  const { plan } = parsePlan(block([{ date: D2, items: [{ time: "10:00", name: "Hotel" }, { time: "12:00", name: "Lunch" }, { time: "15:00", name: "Hotel" }] }]));
  const show = (r) => r.days[1].items.map((e) => `${e.name}@${e.time}`).join();
  const want = "다음 날@09:00,Hotel@10:00,Lunch@12:00,Hotel@15:00";
  const t = trip();
  const once = pastePlan(t, plan, { replace: false, now: 1 });
  assert.equal(show(once), want);
  assert.equal(show(pastePlan({ ...t, days: once.days }, plan, { replace: false, now: 2 })), want);
  // Only the later visit is there: the earlier one is the one missing.
  t.days[1].items.push({ id: "h", time: "15:00", name: "Hotel" });
  const r = pastePlan(t, plan, { replace: false, now: 3 });
  assert.equal(show(r), want);
  assert.equal(r.days[1].items.at(-1).id, "h");
});
