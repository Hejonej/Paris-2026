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
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
    {
      module: m,
      exports: m.exports,
      require: (n) =>
        n.startsWith(".")
          ? load(path.resolve(path.dirname(file), n + ".ts"))
          : require(n),
      URL,
      AbortController,
      setTimeout,
      clearTimeout,
      Date,
      Math,
      Set,
      Map,
    },
  );
  return m.exports;
}
const planner = load("src/planner.ts"),
  editing = load("src/manualEditing.ts"),
  chat = load("src/itineraryChat.ts");

function trip() {
  const ids = ["cafe-a", "brunch-c", "park-d"];
  const t = {
    id: "t",
    name: "Sydney",
    city: "Sydney",
    country: "Australia",
    start: "2027-02-01",
    end: "2027-02-02",
    days: [
      {
        date: "2027-02-01",
        items: [
          { id: "lunch", time: "12:00", name: "Some Diner", tag: "meal", location: { label: "Some Diner", query: "9 Pitt St, Sydney", description: "" } },
          { id: "seen", time: "09:00", name: "Opera House", visitedOn: "2027-02-01", location: { label: "Opera House", query: "Bennelong Point", description: "" } },
        ],
      },
      { date: "2027-02-02", items: [{ id: "park", time: "10:00", name: "Hyde Park", placeId: "park-d", location: { label: "Hyde Park", query: "Elizabeth St", description: "", placeId: "park-d" } }] },
    ],
    candidates: ids,
    inspirations: [],
    importedPlaces: ids.map((id, i) => ({
      id,
      name: ["Single O Cafe", "Bills Brunch", "Hyde Park"][i],
      query: `${i} George St, Sydney NSW`,
      category: ["카페", "식당", "관광"][i],
      area: "Sydney",
      description: "",
      image: "",
      sourcePostIds: [],
      matchStatus: "confirmed",
    })),
  };
  t.planning = planner.defaultConditions(t);
  return t;
}

test("itinerary chat request sends today-on stops with locks", () => {
  const body = chat.buildItineraryChatRequest(trip(), "점심 브런치로", [], "2027-02-01", "2027-02-01");
  const items = body.itinerary[0].items;
  assert.ok(items.find((e) => e.entryId === "seen").locked);
  assert.ok(!items.find((e) => e.entryId === "lunch").locked);
  assert.ok(body.places.some((p) => p.id === "brunch-c"));
  assert.ok(!body.places.some((p) => p.id === "park-d"), "already planned places are not offered");
});

test("itinerary chat swaps, adds and protects visited stops", () => {
  const t = trip();
  const r = chat.applyItineraryChat(t, {
    suggestions: [
      { action: "SWAP|lunch|brunch-c", reason: "브런치" },
      { action: "DROP|seen" },
      { action: "ADDNEW|2027-02-02|15:00|60|Jazz Bar|1 King St, Sydney NSW" },
      { action: "SET|park|2027-02-02|11:00|90" },
      { action: "REPLY|바꿨어요" },
    ],
  }, "2027-02-01");
  assert.equal(r.reply, "바꿨어요");
  const d1 = r.days[0].items;
  assert.ok(d1.some((e) => e.id === "seen"), "visited stop stays");
  assert.ok(!d1.some((e) => e.id === "lunch"));
  const brunch = d1.find((e) => e.placeId === "brunch-c");
  assert.equal(brunch.time, "12:00");
  const d2 = r.days[1].items;
  assert.equal(d2.map((e) => e.time).join(","), "11:00,15:00");
  assert.equal(d2[0].durationMinutes, 90);
  assert.equal(d2[1].location.query, "1 King St, Sydney NSW");
  assert.equal(r.skipped.length, 1);
  const saved = editing.applyChatDays([t], "t", r.days, editing.editSnapshot(t));
  assert.ok(saved.ok);
  assert.ok(!editing.applyChatDays([t], "t", r.days, "stale").ok);
});

test("past days are not changed", () => {
  const r = chat.applyItineraryChat(trip(), { suggestions: [{ action: "DROP|lunch" }] }, "2027-02-02");
  assert.equal(r.changes.length, 0);
  assert.ok(r.days[0].items.some((e) => e.id === "lunch"));
});
