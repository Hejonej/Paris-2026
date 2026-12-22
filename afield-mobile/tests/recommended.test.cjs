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
      URL, AbortController, setTimeout, clearTimeout, Date, Math, Set, Map,
    },
  );
  return m.exports;
}
const planner = load("src/planner.ts"),
  ai = load("src/aiPlanner.ts"),
  { recommendedTimes, recommendCounts } = load("src/recommended.ts"),
  { groupDays } = load("src/dayGroups.ts");

const place = (i, posts = ["p0"]) => ({
  id: `place-${i}`, name: `Spot ${i}`, query: `${i} Long Example Street, Sydney, Australia`,
  address: `${i} Long Example Street, Sydney, Australia`, category: "관광", area: "Sydney",
  description: "", image: "", sourcePostIds: posts, matchStatus: "confirmed",
});
function makeTrip(days, places) {
  const dates = Array.from({ length: days }, (_, i) => new Date(Date.UTC(2027, 1, 1 + i)).toISOString().slice(0, 10));
  const t = {
    id: "t", name: "T", city: "Sydney", country: "Australia", start: dates[0], end: dates.at(-1),
    days: dates.map((date) => ({ date, items: [] })), candidates: places.map((p) => p.id),
    inspirations: [], importedPlaces: places,
  };
  t.planning = planner.defaultConditions(t);
  t.planning.selectedIds = places.map((p) => p.id);
  return t;
}
// Schedules places in the order given by `order`, one free slot each: an AI that may ignore the counts.
function fakeAI(bodies, order = (p) => p) {
  return async (_, options) => {
    const body = JSON.parse(options.body);
    bodies.push(body);
    const slots = [];
    for (const day of body.availability)
      for (const w of day.freeWindows) {
        const m = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
        for (let t = m(w.start) + 5; t + 60 < m(w.end); t += 90)
          slots.push({ date: day.date, time: `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}` });
      }
    return { ok: true, json: async () => ({
      suggestions: order([...body.places]).slice(0, slots.length).map((p, i) => ({ type: "ADD", placeId: p.id, ...slots[i], reason: "가까운 곳끼리" })),
    }) };
  };
}

test("counts different posts, once per post even when it was saved twice", () => {
  const t = makeTrip(2, [place(0, ["a", "b", "c"]), place(1, ["y1", "y2"]), place(2, ["a"]), place(3, [])]);
  t.inspirations = [
    { id: "a", url: "https://www.instagram.com/p/X/?igsh=1" },
    { id: "b", url: "https://www.instagram.com/p/X" },
    { id: "c", url: "https://www.instagram.com/p/Z/" },
    { id: "y1", url: "https://www.youtube.com/watch?v=1" },
    { id: "y2", url: "https://www.youtube.com/watch?v=2" },
  ];
  assert.deepEqual(t.importedPlaces.map((p) => recommendedTimes(t, p.id)), [2, 2, 0, 0]);
});

test("copies not merged yet count together on one of them only, without touching the data", () => {
  const twin = { ...place(1, ["b"]), id: "twin", name: "스팟 하나", address: place(1).address };
  const t = makeTrip(2, [place(1, ["a"]), twin]);
  const before = JSON.stringify(t);
  assert.deepEqual([...recommendCounts(t).values()], [2, 0]);
  assert.equal(JSON.stringify(t), before);
  // "다른 곳이에요" keeps them apart.
  assert.deepEqual([...recommendCounts({ ...t, notDuplicates: ["place-1|twin"] }).values()], [1, 1]);
});

test("the AI is told the counts, after must-go places", async () => {
  const t = makeTrip(2, [place(0), place(1, ["a", "b"]), place(2, ["a", "b", "c"]), place(3)]);
  t.planning.mustIds = ["place-3"];
  const bodies = [];
  await ai.generatePlan(t, undefined, fakeAI(bodies));
  assert.deepEqual(bodies[0].places.map((p) => [p.name, p.recommendedByPosts]), [
    ["Spot 3", undefined], ["Spot 2", 3], ["Spot 1", 2], ["Spot 0", undefined],
  ]);
  assert.match(bodies[0].request, /recommendedByPosts = how many/);
  const plain = [];
  await ai.generatePlan(makeTrip(2, [place(0), place(1)]), undefined, fakeAI(plain));
  assert.doesNotMatch(plain[0].request, /recommendedByPosts/);
});

for (const [label, days, count] of [["one request", 2, 25], ["planned in pieces", 6, 45]])
  test(`recommended places get seats even when the AI prefers others (${label})`, async () => {
    const popular = new Set(Array.from({ length: 6 }, (_, i) => `place-${count - 1 - i}`));
    const t = makeTrip(days, Array.from({ length: count }, (_, i) => place(i, popular.has(`place-${i}`) ? ["a", "b"] : ["a"])));
    t.planning.mustIds = ["place-0"];
    const draft = await ai.generatePlan(t, undefined, fakeAI([], (p) => p.reverse()));
    const placed = new Set(draft.rows.map((r) => r.placeId));
    assert.ok(draft.unplaced.length > 0);
    assert.ok(placed.has("place-0"), "must-go still first");
    assert.deepEqual([...popular].filter((id) => !placed.has(id)), []);
  });

test("a must-go place is never dropped for a recommended one", async () => {
  const t = makeTrip(1, Array.from({ length: 12 }, (_, i) => place(i, i < 5 ? ["a"] : ["a", "b", "c"])));
  t.planning.mustIds = ["place-0", "place-1", "place-2"];
  const draft = await ai.generatePlan(t, undefined, fakeAI([]));
  const placed = draft.rows.map((r) => r.placeId);
  for (const id of t.planning.mustIds) assert.ok(placed.includes(id), id);
});

test("day grouping starts from the most recommended place but keeps far ones for their own day", () => {
  const at = { base: [0, 0], near1: [0, 0.01], near2: [0, 0.02], pop: [0, 0.03], far: [0, 2] };
  const where = (q) => ({ lat: at[q][0], lng: at[q][1], latitude: at[q][0], longitude: at[q][1] });
  const p = (id, recommended = 0) => ({ id, query: id, recommended });
  const day = { date: "2027-02-01", city: "", base: "base", addresses: ["base"] };
  const [g] = groupDays([day], [p("near1"), p("near2"), p("pop", 3), p("far", 2)], 2, where);
  assert.deepEqual([...g.placeIds], ["pop", "near2"]);
});
