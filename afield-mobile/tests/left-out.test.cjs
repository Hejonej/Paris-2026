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
      URL, Date, Math, Set, Map,
    },
  );
  return m.exports;
}
const planner = load("src/planner.ts"),
  left = load("src/leftOut.ts");
const plain = (x) => JSON.parse(JSON.stringify(x));
const D1 = "2027-02-01", D2 = "2027-02-02";
function tripOf(places, over = {}) {
  const t = {
    id: "t", name: "T", city: "Sydney", country: "Australia", start: D1, end: D2,
    days: [{ date: D1, items: [] }, { date: D2, items: [] }],
    candidates: places.map((p) => p.id), inspirations: [],
    importedPlaces: places.map((p) => ({
      query: `${p.id} George St, Sydney NSW, Australia`, category: "관광", area: "Sydney", description: "", image: "",
      sourcePostIds: [], matchStatus: "confirmed", ...p,
    })),
  };
  t.planning = { ...planner.defaultConditions(t), rangeStart: D1, rangeEnd: D2, ...over };
  return t;
}
const rowOf = (t, id, date, time) => {
  const p = t.importedPlaces.find((x) => x.id === id);
  return { id: `r-${id}`, date, time, duration: 0, kind: "place", name: p.name, query: p.query, placeId: id, reason: "", tag: "sightseeing" };
};
const draftOf = (t, rows, routeContext, issues = []) => ({
  rows, routeContext, issues,
  unplaced: t.importedPlaces.filter((p) => !rows.some((r) => r.placeId === p.id)).map((p) => ({ id: p.id, name: p.name, reason: "AI가 이 장소를 응답에서 빠뜨렸어요." })),
});
const codeOf = (list, id) => plain(list.find((x) => x.id === id) || {});
const spots = (n) => Array.from({ length: n }, (_, i) => ({ id: `s${i}`, name: `Spot ${i}` }));
// Visits 55 minutes apart leave no gap for another one with a 30-minute buffer on each side.
const fill = (t, ids) => {
  const rows = [];
  let i = 0;
  for (const date of [D1, D2])
    for (let m = 540; m < 1200 && i < ids.length; m += 55) rows.push(rowOf(t, ids[i++], date, planner.clock(m)));
  return rows;
};

test("a full plan says there is no time left, with the real days and count", () => {
  const t = tripOf([...spots(24), { id: "x", name: "Museum X" }], { end: "19:30", pace: "active" });
  const out = left.explainLeftOut(t, draftOf(t, fill(t, spots(24).map((s) => s.id))));
  assert.equal(out.length, 1);
  assert.equal(codeOf(out, "x").code, "time");
  assert.match(codeOf(out, "x").reason, /2일이 24곳으로 차서/);
});

test("a free gap is never called a lack of time, and the gap named passes the planner's own check", () => {
  const t = tripOf([...spots(4), { id: "x", name: "Museum X" }, { id: "pub", name: "The Old Pub" }], { end: "22:00" });
  const rows = fill(t, spots(4).map((s) => s.id));
  const out = left.explainLeftOut(t, draftOf(t, rows));
  for (const id of ["x", "pub"]) {
    const o = codeOf(out, id);
    assert.equal(o.code, "open");
    const [, m, d, time] = o.reason.match(/^(\d+)\/(\d+) (\d\d:\d\d)쯤/);
    const row = rowOf(t, id, `2027-0${m}-0${d}`, time);
    assert.equal(planner.validateRows(t, t.planning, [...rows, row]).accepted.length, rows.length + 1);
  }
});

test("a piece whose AI answer failed is not blamed on the AI's choice", () => {
  const t = tripOf([{ id: "x", name: "Museum X" }]);
  const out = left.explainLeftOut(t, draftOf(t, [], undefined, ["1개 구간은 AI 응답을 받지 못해 그 장소들을 다음 구간에서 다시 시도했어요."]));
  assert.doesNotMatch(out[0].reason, /먼저 골랐어요/);
  assert.match(out[0].reason, /AI 답을 받지 못한/);
});

test("bookings that take every hour are named as the cause", () => {
  const fixed = [D1, D2].map((date, i) => ({ id: `f${i}`, name: `Tour ${i}`, date, time: "09:00", duration: 660, query: "" }));
  const t = tripOf([{ id: "x", name: "Museum X" }], { fixed });
  assert.equal(codeOf(left.explainLeftOut(t, draftOf(t, [])), "x").code, "booking");
});

test("restaurants run out of meal seats, pubs out of evening", () => {
  const t = tripOf([...spots(24), { id: "e", name: "Ester Restaurant", category: "식당" }, { id: "pub", name: "The Old Pub" }], { end: "19:30" });
  const rows = fill(t, spots(24).map((s) => s.id));
  for (const [i, date] of [D1, D2].entries()) {
    rows[i * 12 + 4] = { ...rows[i * 12 + 4], time: "12:30", date };
    for (const [k, time] of [[8, "16:45"], [9, "17:35"], [10, "18:30"], [11, "19:20"]]) rows[i * 12 + k] = { ...rows[i * 12 + k], time };
  }
  const out = left.explainLeftOut(t, draftOf(t, rows));
  assert.equal(codeOf(out, "e").code, "meal");
  assert.match(codeOf(out, "e").reason, /식사 자리 4개/);
  assert.equal(codeOf(out, "pub").code, "window");
});

test("travel time decides only when it was looked up; unknown travel is said to be unknown", () => {
  const t = tripOf([{ id: "a", name: "Spot A" }, { id: "x", name: "Far Lookout" }], { end: "13:00", rangeEnd: D1, buffer: 0 });
  const q = (id) => t.importedPlaces.find((p) => p.id === id).query;
  const at = "2026-12-17T10:00:00.000Z";
  const facts = (seconds) => ({
    provider: "Google Maps", retrievedAt: at, policyVersion: 3,
    routes: seconds ? [["a", "x"], ["x", "a"]].map(([f, to]) => ({ from: q(f), to: q(to), mode: "transit", durationSeconds: seconds, distanceMeters: 90000, retrievedAt: at })) : [],
  });
  const rows = [rowOf(t, "a", D1, "11:00")];
  const far = codeOf(left.explainLeftOut(t, draftOf(t, rows, facts(4 * 3600))), "x");
  assert.equal(far.code, "route");
  assert.match(far.reason, /4시간/);
  assert.equal(codeOf(left.explainLeftOut(t, draftOf(t, rows, facts(0))), "x").code, "routeUnknown");
  // Close by, but the gap itself is too short: the day is full, the place is not far.
  const tight = codeOf(left.explainLeftOut({ ...t, planning: { ...t.planning, end: "11:20", start: "10:50" } }, draftOf(t, rows, facts(1500))), "x");
  assert.equal(tight.code, "time");
  assert.match(tight.reason, /이동 25분/);
  const near = codeOf(left.explainLeftOut(t, draftOf(t, rows, facts(600))), "x");
  assert.equal(near.code, "open");
  assert.match(codeOf(left.explainLeftOut(t, draftOf(t, rows)), "x").reason, /이동 시간은 확인하지 못했어요/);
});

test("a city without a day in the period, and places the traveler took out", () => {
  const t = tripOf([{ id: "a", name: "Spot A" }, { id: "b", name: "Spot B" }, { id: "m", name: "NGV", area: "Melbourne", query: "180 St Kilda Rd, Melbourne VIC, Australia", address: "180 St Kilda Rd, Melbourne VIC, Australia" }]);
  t.end = "2027-02-03";
  t.days.push({ date: "2027-02-03", items: [] });
  t.segments = [{ id: "1", city: "Sydney", start: D1, end: D2 }, { id: "2", city: "Melbourne", start: "2027-02-03", end: "2027-02-03" }];
  const rows = [rowOf(t, "a", D1, "10:00"), rowOf(t, "b", D1, "14:00")];
  const d = draftOf(t, rows);
  const out = left.explainLeftOut(t, d, ["r-a"]);
  assert.equal(codeOf(out, "m").code, "city");
  assert.equal(codeOf(out, "b").code, "removed");
  d.unplaced.push({ id: "b", name: "Spot B", reason: "대화에서 뺐어요." });
  assert.equal(codeOf(left.explainLeftOut(t, { ...d, rows: [rows[0]] }), "b").code, "removed");
});

test("applying keeps reasons on the trip; older reasons stay only for places the new plan did not cover", () => {
  const t = tripOf([{ id: "a", name: "Spot A" }, { id: "b", name: "Spot B" }, { id: "old", name: "Old" }], { selectedIds: ["a", "b"] });
  t.leftOut = { at: "x", start: D1, end: D2, items: [{ id: "old", code: "time", reason: "r" }, { id: "b", code: "time", reason: "old b" }] };
  t.planDraft = { ...draftOf(t, [rowOf(t, "a", D1, "10:00")]), unplaced: [{ id: "b", name: "Spot B", reason: "" }] };
  const after = left.recordLeftOut(t, { ...t, planDraft: undefined, days: [{ date: D1, items: [{ id: "e", name: "Spot A", time: "10:00", placeId: "a" }] }, t.days[1]] }, ["r-a"]);
  assert.ok(left.validLeftOut(plain(after.leftOut)));
  assert.deepEqual(plain(left.openLeftOut(after)).map((i) => [i.id, i.code]), [["b", "open"], ["old", "time"]]);
  after.days[1].items = [{ id: "e2", name: "Spot B", time: "11:00", placeId: "b" }];
  assert.deepEqual(plain(left.openLeftOut(after)).map((i) => i.id), ["old"]);
});

test("tighter options only loosen, stay valid, and run out", () => {
  const t = tripOf([{ id: "a", name: "Spot A" }]);
  let c = t.planning;
  for (let i = 0; i < 6; i++) {
    for (const o of left.tighterOptions(c)) c = { ...c, ...o.change };
    assert.ok(planner.validConditions(c));
  }
  assert.equal(c.pace, "active");
  assert.equal(c.buffer, 5);
  assert.equal(c.end, "23:00");
  assert.equal(left.tighterOptions(c).length, 0);
});

test("120 places over 12 days with thousands of routes are explained quickly", () => {
  const t = tripOf(spots(120), { rangeEnd: undefined });
  const dates = Array.from({ length: 12 }, (_, i) => `2027-02-${String(i + 1).padStart(2, "0")}`);
  t.end = dates[11]; t.days = dates.map((date) => ({ date, items: [] }));
  t.planning.rangeEnd = t.end;
  const at = "2026-12-17T10:00:00.000Z", routes = [];
  for (const a of t.importedPlaces) for (const b of t.importedPlaces.slice(0, 60)) if (a !== b) routes.push({ from: a.query, to: b.query, mode: "transit", durationSeconds: 1500, distanceMeters: 5000, retrievedAt: at });
  const rows = dates.flatMap((date, i) => [540, 660, 780, 900, 1020].map((m, j) => rowOf(t, `s${i * 5 + j}`, date, planner.clock(m))));
  const start = Date.now();
  const out = left.explainLeftOut(t, draftOf(t, rows, { provider: "Google Maps", retrievedAt: at, policyVersion: 3, routes }));
  assert.equal(out.length, 60);
  const ms = Date.now() - start;
  console.log("explain ms", ms);
  assert.ok(ms < 1500, `${ms}ms`);
});

test("free time on a day that already has the pace's visits is named as the pace, not as lack of time", () => {
  const t = tripOf([...spots(10), { id: "x", name: "Museum X" }], { pace: "relaxed", rangeEnd: D1, end: "22:00" });
  const o = codeOf(left.explainLeftOut(t, draftOf(t, fill(t, spots(10).map((s) => s.id)))), "x");
  assert.equal(o.code, "pace");
  assert.match(o.reason, /10곳이 이미 있어요.*하루 10곳/);
});

test("pairs the map step did not look up are planned with a guess, then checked for real", async () => {
  const facts = load("src/routeFacts.ts"), ai = load("src/aiPlanner.ts");
  const t = tripOf([{ id: "a", name: "Spot A" }, { id: "b", name: "Spot B" }, { id: "c", name: "Spot C" }], { rangeEnd: D1, buffer: 0 });
  const q = (id) => t.importedPlaces.find((p) => p.id === id).query;
  const at = "2026-12-17T10:00:00.000Z";
  const rc = {
    provider: "Google Maps", retrievedAt: at, policyVersion: 3, allowUnverifiedTransit: true, routes: [],
    points: { [q("a")]: { lat: -37.81, lng: 144.96 }, [q("b")]: { lat: -37.813, lng: 144.963 }, [q("c")]: { lat: -37.86, lng: 144.98 } },
  };
  assert.ok(facts.validRouteContext(rc));
  const near = facts.assessRoute(rc, q("a"), q("b"), ["walking", "transit"]);
  assert.equal(near.kind, "pending");
  assert.ok(near.minutes >= 5 && near.minutes <= 15);
  assert.ok(facts.assessRoute(rc, q("a"), q("c"), ["walking", "transit"]).minutes >= 35);
  assert.equal(facts.assessRoute({ ...rc, points: undefined }, q("a"), q("b"), ["walking", "transit"]).kind, "missing");
  const draft = ai.decodePlan(t, { suggestions: [["a", "09:00"], ["b", "09:20"], ["c", "11:00"]].map(([placeId, time]) => ({ type: "ADD", placeId, date: D1, time })) }, rc);
  assert.equal(draft.rows.length, 3);
  assert.equal(ai.guessedLegs(draft).length, 2);
  const asked = [];
  // b is really 40 minutes from a: it moves back to 09:40 instead of being dropped.
  const done = await ai.confirmLegs(t, draft, async (_, legs) => {
    asked.push(legs.map((l) => `${l.from[0]}${l.to[0]}`).join());
    return legs.map((l) => ({ from: l.from, to: l.to, mode: "transit", durationSeconds: l.to === q("b") ? 2400 : 1200, distanceMeters: 1, retrievedAt: at }));
  });
  assert.equal(done.rows.map((r) => `${r.placeId}${r.time}`).join(), "a09:00,b09:40,c11:00");
  // Three hours away it cannot fit: only b comes out, and the new leg a → c is looked up as well.
  asked.length = 0;
  const far = await ai.confirmLegs(t, draft, async (_, legs) => {
    asked.push(legs.length);
    return legs.map((l) => ({ from: l.from, to: l.to, mode: "transit", durationSeconds: l.to === q("b") ? 10800 : 1200, distanceMeters: 1, retrievedAt: at }));
  });
  assert.equal(far.rows.map((r) => r.placeId).join(), "a,c");
  assert.deepEqual(asked, [2, 1]);
  assert.equal(ai.guessedLegs(far).length, 0);
  assert.equal(ai.guessedLegs(done).length, 0);
  assert.ok(planner.validDraft(plain(done)));
  // A map server that does not answer leaves the plan as it was, still marked unconfirmed.
  const kept = await ai.confirmLegs(t, draft, async () => []);
  assert.equal(kept.id, draft.id);
});
