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
  assert.ok(items.find((e) => e.entryId === "seen").cannotRemove);
  assert.ok(!items.find((e) => e.entryId === "lunch").cannotRemove);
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

test("past days can be recorded too; dates outside the trip get a clear answer", () => {
  const r = chat.applyItineraryChat(trip(), { suggestions: [
    { action: "ADDNEW|2027-02-01|21:40|30|TW501 출발|Incheon International Airport" },
    { action: "ADDNEW|2027-01-31|21:40|30|TW501 출발|Incheon International Airport" },
  ] }, "2027-02-02");
  assert.ok(r.days[0].items.some((e) => e.name === "TW501 출발" && e.time === "21:40"));
  assert.ok(r.reply.includes("여행 날짜") && r.reply.includes("1/31"));
});

test("visited stops follow the traveler's stated order and times", () => {
  const t = trip();
  t.days[0].items = [
    { id: "a", time: "12:25", name: "Single O", visitedOn: "2027-02-01" },
    { id: "b", time: "13:00", name: "Two Good Eggs", visitedOn: "2027-02-01" },
    { id: "c", time: "14:00", name: "Stussy", visitedOn: "2027-02-01" },
    { id: "rest", time: "16:30", name: "휴식", anchorKey: "휴식-2027-02-01", durationMinutes: 30 },
  ];
  const r = chat.applyItineraryChat(t, {
    suggestions: [
      { action: "ORDER|2027-02-01|b,a,c|12:10|15:50" },
      { action: "DROP|rest" },
      { action: "SET|c|2027-02-01|15:55|30" },
    ],
  }, "2027-02-01");
  const d = r.days[0].items;
  assert.equal(d.map((e) => e.id).join(","), "b,a,c");
  assert.equal(d[0].time, "12:10");
  assert.equal(d[2].time, "15:55");
  assert.ok(d.every((e) => e.visitedOn), "visited marks kept");
  assert.equal(r.skipped.length, 0);
  const body = chat.buildItineraryChatRequest(t, "순서", [], "2027-02-01", "2027-02-01");
  const a = body.itinerary[0].items.find((e) => e.entryId === "a");
  assert.ok(a.visited && !a.cannotMove && a.cannotRemove);
});

test("named places are added even without an address, and quick add works", () => {
  const t = trip();
  const r = chat.applyItineraryChat(t, { suggestions: [{ action: "ADDNEW|2027-02-01|19:00|60|마라탕|" }] }, "2027-02-01");
  const e = r.days[0].items.find((x) => x.name === "마라탕");
  assert.ok(e && !e.location);
  const q = chat.addQuickEntry(t, "2027-02-02", { name: "Bopp & Tone", time: "18:00", address: "60 Carrington St, Sydney NSW 2000" });
  assert.equal(q.error, "");
  assert.equal(q.days[1].items.at(-1).location.query, "60 Carrington St, Sydney NSW 2000");
  assert.ok(chat.addQuickEntry(t, "2027-02-02", { name: "X", time: "7pm" }).error);
  const day = { date: "2027-02-01", items: [{ id: "a", time: "15:52", name: "A" }] };
  assert.equal(chat.quickAddTime(day, new Date(2027, 1, 1, 9, 0), "2027-02-01"), "16:25");
});
test("a prose-only answer says nothing changed", () => {
  const r = chat.applyItineraryChat(trip(), { suggestions: [{ type: "WARNING", action: "변경하지 못함" }] }, "2027-02-01");
  assert.ok(r.reply.includes("아무것도 바뀌지 않았어요"));
});

test("stops the traveler did not mention keep their order and time", () => {
  const t = trip();
  t.days[0].items = [
    { id: "in", time: "12:15", name: "체크인 · Hotel", anchorKey: "in-s1-2027-02-01", durationMinutes: 30 },
    { id: "x", time: "12:20", name: "Coffee" },
    { id: "a", time: "12:25", name: "Single O", visitedOn: "2027-02-01" },
    { id: "b", time: "13:00", name: "Two Good Eggs", visitedOn: "2027-02-01" },
  ];
  const r = chat.applyItineraryChat(t, { suggestions: [{ action: "ORDER|2027-02-01|b,a|12:10|13:00" }] }, "2027-02-01");
  assert.equal(r.days[0].items.map((e) => `${e.id}@${e.time}`).join(","), "in@12:15,x@12:20,a@12:25,b@13:00", "nothing moved");
  assert.ok(r.reply.includes("몇 시였어요"));
  // The traveler answers: Coffee was at 12:00 -> moved earlier, then the order fits.
  const fixed = chat.applyItineraryChat(t, { suggestions: [
    { action: "SET|in|2027-02-01|11:30|30" },
    { action: "SET|x|2027-02-01|12:00|20" },
    { action: "ORDER|2027-02-01|b,a|12:10|13:00" },
  ] }, "2027-02-01");
  assert.equal(fixed.days[0].items.map((e) => `${e.id}@${e.time}`).join(","), "in@11:30,x@12:00,b@12:10,a@13:00");
  const s = chat.applyItineraryChat(t, { suggestions: [{ action: "SET|in|2027-02-01|11:30|30" }] }, "2027-02-01");
  assert.equal(s.days[0].items[0].time, "11:30");
});

test("the same order request twice gives the same day, with no duplicate adds", () => {
  const t = trip();
  t.days[0].items = [
    { id: "a", time: "12:25", name: "Single O", visitedOn: "2027-02-01" },
    { id: "u", time: "12:40", name: "UGG" },
    { id: "b", time: "13:00", name: "Two Good Eggs", visitedOn: "2027-02-01" },
  ];
  const ask = {
    suggestions: [
      { action: "ORDER|2027-02-01|b,a|12:10|13:00" },
      { action: "ADDNEW|2027-02-01|16:48|60|Sydney Opera House|Bennelong Point, Sydney NSW 2000" },
    ],
  };
  const once = chat.applyItineraryChat(t, ask, "2027-02-01");
  const twice = chat.applyItineraryChat({ ...t, days: once.days }, ask, "2027-02-01");
  const show = (days) => days[0].items.map((e) => `${e.name}@${e.time}`).join(",");
  assert.equal(show(once.days), show(twice.days));
  assert.equal(once.days[0].items.filter((e) => e.name === "Sydney Opera House").length, 1);
  assert.equal(once.days[0].items.map((e) => e.id).slice(0, 3).join(","), "b,a,u");
});
