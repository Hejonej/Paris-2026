// AI plans keep to Google opening hours: never on a closed day, never outside the hours, and say so when a place is out because of them.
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
    ts.transpileModule(fs.readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
    { module: m, exports: m.exports, require: (n) => (n.startsWith(".") ? load(path.resolve(path.dirname(file), n + ".ts")) : require(n)), URL, AbortController, setTimeout, clearTimeout, Date, Math, Set, Map },
  );
  return m.exports;
}
const planner = load("src/planner.ts"), ai = load("src/aiPlanner.ts"), left = load("src/leftOut.ts"), open = load("src/openHours.ts"), batches = load("src/planBatches.ts");
const MON = "2027-02-01", TUE = "2027-02-02";
const daily = (o, c, days = [0, 1, 2, 3, 4, 5, 6]) => ({ name: "", business: "OPERATIONAL", offset: 660, week: days.map((d) => [d, o * 60, c * 60]) });
function tripOf(ids, hours) {
  const t = {
    id: "t", name: "T", city: "Sydney", country: "Australia", start: MON, end: TUE,
    days: [{ date: MON, items: [] }, { date: TUE, items: [] }], candidates: ids, inspirations: [],
    importedPlaces: ids.map((id) => ({ id, name: `Museum ${id}`, query: `${id} George St, Sydney NSW, Australia`, category: "관광", area: "Sydney", description: "", image: "", sourcePostIds: [], matchStatus: "confirmed" })),
  };
  t.planning = { ...planner.defaultConditions(t), rangeStart: MON, rangeEnd: TUE };
  return hours ? open.withHours(t, hours) : t;
}
const add = (placeId, date, time) => ({ type: "ADD", placeId, date, time, reason: "좋은 곳" });

test("rows on a closed day or outside the hours are refused; unknown hours are not", () => {
  const t = tripOf(["a", "b", "c", "d"], { a: daily(9, 17, [2]), b: daily(9, 15), c: daily(9, 15) });
  const plan = ai.decodePlan(t, { suggestions: [add("a", MON, "10:00"), add("b", MON, "14:45"), add("c", MON, "14:30"), add("d", TUE, "16:00")] });
  assert.deepEqual([...plan.rows.map((r) => r.placeId)], ["c", "d"]);
  assert.match(plan.unplaced.find((u) => u.id === "a").reason, /쉬는 곳/);
  assert.match(plan.unplaced.find((u) => u.id === "b").reason, /문을 열지 않아요/);
  assert.ok(plan.issues.includes("구글 영업시간에 맞춰 넣었어요. 1곳은 영업시간을 확인하지 못했어요."));
});

test("the AI is told the hours per date, and the repair request says what was wrong", async () => {
  const t = tripOf(["a", "b", "c"], { a: daily(9, 17, [2]), b: daily(9, 15) });
  const sent = [];
  const plan = await ai.generatePlan(t, undefined, async (_u, init) => {
    const body = JSON.parse(init.body);
    sent.push(body);
    const wire = Object.fromEntries(body.places.map((p) => [p.name, p.id]));
    const rows = sent.length === 1 ? [["Museum a", MON, "10:00"], ["Museum b", MON, "11:00"], ["Museum c", MON, "15:00"]] : [["Museum a", TUE, "10:00"]];
    return { ok: true, json: async () => ({ suggestions: rows.map(([n, d, time]) => ({ type: "ADD", action: `ADD|${d}|${time}|${wire[n]}`, reason: "좋은 곳" })) }) };
  });
  assert.equal(sent.length, 2);
  const by = Object.fromEntries(sent[0].places.map((p) => [p.name, p.open]));
  assert.deepEqual(by, { "Museum a": "02-01 CLOSED; 02-02 09:00–17:00", "Museum b": "09:00–15:00", "Museum c": undefined });
  assert.match(sent[0].request, /never place a stop on a date marked CLOSED/);
  assert.ok(!/opening hours remain unverified|not claim to verify opening hours/i.test(sent[0].request));
  assert.match(sent[1].request, /쉬는 곳/);
  assert.equal(plan.rows.find((r) => r.placeId === "a").date, TUE);
});

test("hours are never saved, and applying the plan does not need them", () => {
  const t = tripOf(["a"], { a: { ...daily(9, 17.5), name: "SECRET" } });
  assert.ok(!JSON.stringify(t).includes("SECRET"));
  const bare = JSON.parse(JSON.stringify(t));
  const draft = ai.decodePlan(t, { suggestions: [add("a", MON, "10:00")] });
  assert.ok(!JSON.stringify(draft).includes("17:30"));
  const r = planner.applyDraft([{ ...bare, planDraft: draft }], "t", draft.rows.map((x) => x.id));
  assert.equal(r.ok, true, r.message);
});

test("without hours the plan works as before and says they are unknown", () => {
  const t = tripOf(["a"]);
  const body = ai.buildPlanRequest(t);
  assert.ok(!("open" in body.places[0]));
  assert.ok(!body.request.includes("OPENING HOURS (Google"));
  assert.ok(ai.decodePlan(t, { suggestions: [add("a", MON, "10:00")] }).issues.some((i) => i.startsWith("영업시간은 확인하지 못했어요")));
});

test("the reason a place is out: closed all days, closed for good, or not open in the free time; kept without the hours", () => {
  const ids = ["shut", "gone", "early", "fine"];
  const t = tripOf(ids, { shut: daily(9, 17, [4]), gone: { ...daily(9, 17), business: "CLOSED_PERMANENTLY" }, early: daily(3, 5), fine: daily(9, 17) });
  const draft = left.markHours(t, ai.decodePlan(t, { suggestions: [] }));
  const saved = JSON.parse(JSON.stringify({ trip: t, draft }));
  assert.ok(planner.validDraft ? planner.validDraft(saved.draft) : true);
  const why = Object.fromEntries(left.explainLeftOut(saved.trip, saved.draft).map((i) => [i.id, `${i.code} ${i.reason}`]));
  assert.match(why.shut, /^hours .*2일 모두 쉬는 날/);
  assert.match(why.gone, /^hours .*폐업/);
  assert.match(why.early, /^hours .*그때는 문을 열지 않아요/);
  assert.match(why.fine, /^open /);
});

test("a big plan gives a place the days it is open", () => {
  const ids = Array.from({ length: 40 }, (_, i) => `p${i}`);
  const t = tripOf(ids, Object.fromEntries(ids.slice(0, 5).map((id) => [id, daily(9, 17, [2])])));
  const geography = { source: "web_geographic_grouping", groups: [{ date: MON, placeIds: ids.slice(0, 20) }, { date: TUE, placeIds: ids.slice(20) }] };
  const days = batches.planBatches(t, { geography, routes: [] }).flat();
  const tue = days.find((d) => d.date === TUE).placeIds;
  for (const id of ids.slice(0, 5)) assert.ok(tue.includes(id), id);
});
