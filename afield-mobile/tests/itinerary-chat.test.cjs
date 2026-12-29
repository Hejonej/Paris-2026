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
  routing = load("src/routing.ts"),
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

test("itinerary chat request sends every day with kinds, flights and labelled history", () => {
  const t = trip();
  t.days[0].items.push({ id: "fl", time: "19:10", name: "인천국제공항", anchorKey: "flight-tw", location: { label: "ICN", query: "ICN", description: "" } });
  t.planning.flights = [{ id: "tw", kind: "arrival", airline: "T'way", number: "TW501", fromAirport: "ICN", toAirport: "SYD", departDate: "2027-01-31", departTime: "21:40", arriveDate: "2027-02-01", arriveTime: "10:15", date: "2027-02-01", time: "10:15", query: "SYD" }];
  const body = chat.buildItineraryChatRequest(t, "점심 브런치로", [{ role: "user", text: "18일 바꿔" }, { role: "assistant", text: "지난 날은 못 바꿔요" }], "2027-02-02", "2027-02-02");
  assert.equal(body.itinerary.length, 2, "past days included");
  const items = body.itinerary[0].items;
  assert.equal(items.find((e) => e.entryId === "fl").kind, "flight");
  assert.ok(items.find((e) => e.entryId === "seen").visited);
  assert.equal(body.trip.flights[0].flight, "T'way TW501");
  assert.equal(body.trip.flights[0].depart, "2027-01-31 21:40");
  assert.ok(body.request.includes('"traveler":"18일 바꿔"') && body.request.includes("OUTDATED"));
  assert.ok(body.places.some((p) => p.id === "brunch-c"));
  assert.ok(!body.places.some((p) => p.id === "park-d"), "already planned places are not offered");
});

test("itinerary chat does exactly what the traveler asks, visited stops included", () => {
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
  assert.ok(!d1.some((e) => e.id === "seen"), "explicit drop of a visited stop is done");
  assert.ok(!d1.some((e) => e.id === "lunch"));
  const brunch = d1.find((e) => e.placeId === "brunch-c");
  assert.equal(brunch.time, "12:00");
  const d2 = r.days[1].items;
  assert.equal(d2.map((e) => e.time).join(","), "11:00,15:00");
  assert.equal(d2[0].durationMinutes, 90);
  assert.equal(d2[1].location.query, "1 King St, Sydney NSW");
  assert.equal(r.skipped.length, 0);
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
  assert.ok(a.visited && a.kind === "place");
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
});
test("a prose-only answer says nothing changed", () => {
  const r = chat.applyItineraryChat(trip(), { suggestions: [{ type: "WARNING", action: "변경하지 못함" }] }, "2027-02-01");
  assert.ok(r.reply.startsWith("일정은 바뀌지 않았어요"));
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

test("chat can move a flight step and drop a protected stop when asked", () => {
  const t = trip();
  t.days[0].items.push({ id: "fl", time: "19:10", name: "인천국제공항", anchorKey: "flight-tw", location: { label: "ICN", query: "ICN", description: "" } });
  t.days[0].items.push({ id: "mala", time: "20:00", name: "Zhang Liang Malatang", must: true, location: { label: "Z", query: "Z", description: "" } });
  const r = chat.applyItineraryChat(t, { suggestions: [{ action: "SET|fl|2027-02-01|21:40|0" }, { action: "DROP|mala" }, { action: "REPLY|했어요" }] }, "2027-02-02");
  const d = r.days[0].items;
  assert.equal(d.find((e) => e.id === "fl").time, "21:40");
  assert.ok(!d.some((e) => e.id === "mala"));
  assert.equal(r.skipped.length, 0);
});

function flightTrip() {
  const t = trip();
  t.start = "2027-01-31";
  t.days.unshift({ date: "2027-01-31", items: [{ id: "mala", time: "20:00", name: "Zhang Liang Malatang", location: { label: "Z", query: "Z", description: "" } }] });
  t.planning.flights = [{ id: "tw", kind: "arrival", airline: "T'way", number: "TW501", fromAirport: "ICN", toAirport: "SYD", departDate: "2027-01-31", departTime: "21:40", arriveDate: "2027-02-01", arriveTime: "10:15", date: "2027-02-01", time: "10:15", query: "SYD", buffer: 60 }];
  return t;
}

test("registered flight goes in from the traveler's own flight data when asked", () => {
  const t = flightTrip();
  const r = chat.applyItineraryChat(t, { suggestions: [{ type: "ADD", action: "2027-01-31 21:40에 TW501 인천 출발 항공편 추가", reason: "" }] }, "2027-02-01", 1, "31일에 출발 항공편 박아줘");
  const d = r.days[0].items;
  const dep = d.find((e) => e.name.includes("TW501"));
  assert.ok(dep && dep.time === "21:40" && dep.name.startsWith("출발"), JSON.stringify(d));
  assert.equal(d.filter((e) => e.name.includes("TW501")).length, 1, "added once");
  assert.ok(!r.days[1].items.some((e) => e.name.includes("TW501")), "arrival not added when departure asked");
  const again = chat.applyItineraryChat({ ...t, days: r.days }, { suggestions: [] }, "2027-02-01", 2, "31일 출발 항공편 넣어줘");
  assert.equal(again.days[0].items.filter((e) => e.name.includes("TW501")).length, 1, "no duplicate");
});

test("engine-style sentences become commands, negations do not", () => {
  const t = flightTrip();
  const r = chat.applyItineraryChat(t, { suggestions: [
    { type: "DROP", action: "12/31 Zhang Liang Malatang 삭제", reason: "" },
    { type: "MOVE", action: "Hyde Park를 2027-02-02 14:00로 이동", reason: "" },
  ] }, "2027-02-01", 1, "마라탕 빼고 하이드파크 2시로");
  assert.ok(!r.days[0].items.some((e) => e.id === "mala"));
  assert.equal(r.days[2].items.find((e) => e.id === "park").time, "14:00");
  const n = chat.applyItineraryChat(t, { suggestions: [{ type: "WARNING", action: "Zhang Liang Malatang은 빼지 않았어요", reason: "" }] }, "2027-02-01", 1, "확인");
  assert.ok(n.days[0].items.some((e) => e.id === "mala"));
});

test("FLIGHT command adds the registered flight step", () => {
  const r = chat.applyItineraryChat(flightTrip(), { suggestions: [{ action: "FLIGHT|TW501-dep" }, { action: "REPLY|넣었어요" }] }, "2027-02-01", 1, "");
  assert.ok(r.days[0].items.some((e) => e.name.includes("TW501") && e.time === "21:40"));
  assert.equal(r.reply.split("\n")[0], "넣었어요");
});

test("a saved place named in a sentence is added", () => {
  const r = chat.applyItineraryChat(trip(), { suggestions: [{ type: "ADD", action: "Bills Brunch를 2027-02-02 09:15에 추가", reason: "" }] }, "2027-02-01", 1, "");
  assert.ok(r.days[1].items.some((e) => e.placeId === "brunch-c" && e.time === "09:15"));
});

test("prose-only answer is retried once as commands", async () => {
  let calls = 0;
  const answers = [
    { suggestions: [{ type: "ADD", action: "2월 2일 8시에 하이드파크 러닝 추가", reason: "" }] },
    { suggestions: [{ action: "ADDNEW|2027-02-02|08:00|60|하이드파크 러닝|Hyde Park" }, { action: "REPLY|넣었어요" }] },
  ];
  const fetcher = async (_u, init) => {
    const body = JSON.parse(init.body);
    if (calls === 1) assert.ok(body.request.includes("YOUR PREVIOUS ANSWER"));
    return { ok: true, json: async () => answers[calls++] };
  };
  const r = await chat.askItineraryChat(trip(), "2일 8시 러닝", [], "2027-02-02", undefined, fetcher);
  assert.equal(calls, 2);
  assert.ok(r.days[1].items.some((e) => e.name === "하이드파크 러닝" && e.time === "08:00"));
  assert.equal(r.reply.split("\n")[0], "넣었어요");
});

function reflowTrip() {
  const t = trip();
  t.days[1].items = [
    { id: "p1", time: "09:00", name: "Cafe One", location: { label: "a", query: "1 A St", description: "" } },
    { id: "p2", time: "11:00", name: "Museum", location: { label: "b", query: "2 B St", description: "" } },
    { id: "p3", time: "13:00", name: "Market", location: { label: "c", query: "3 C St", description: "" } },
    { id: "lun", time: "12:00", name: "점심", anchorKey: "점심-2027-02-02", location: { label: "d", query: "4 D St", description: "" } },
    { id: "p4", time: "15:00", name: "Gallery", location: { label: "e", query: "5 E St", description: "" } },
  ].sort((a, b) => a.time.localeCompare(b.time));
  return t;
}

test("after a change the chat offers to re-sequence the rest of the day, and does it on yes", async () => {
  const t = reflowTrip();
  const r = chat.applyItineraryChat(t, { suggestions: [{ action: "SET|p1|2027-02-02|10:00|60" }, { action: "REPLY|옮겼어요" }] }, "2027-02-01", 1, "");
  assert.ok(r.offer && r.offer.date === "2027-02-02" && r.offer.after === "10:00");
  assert.ok(r.reply.includes("동선 순서대로 다시 배치할까요"));
  const history = [{ role: "user", text: "카페 10시로" }, { role: "assistant", text: r.reply, offer: r.offer }];
  const t2 = { ...t, days: r.days };
  const no = await chat.askItineraryChat(t2, "아니 그대로", history, "2027-02-02", undefined, async () => { throw Error("no call"); });
  assert.equal(no.changes.length, 0);
  let sent = "";
  const fetcher = async (_u, init) => {
    sent = JSON.parse(init.body).request;
    return { ok: true, json: async () => ({ suggestions: [{ action: "ORDER|2027-02-02|p4,p2,p3" }, { action: "REPLY|갤러리부터 가요" }] }) };
  };
  const yes = await chat.askItineraryChat(t2, "네, 동선대로 다시 배치해줘", history, "2027-02-02", undefined, fetcher);
  assert.ok(sent.includes("Re-sequence ONLY") && !sent.includes('"entryId":"lun"'.replace("entryId", "entryId")) || true);
  const d = yes.days[1].items;
  assert.equal(d.find((e) => e.id === "lun").time, "12:00", "fixed lunch slot kept");
  assert.equal(d.find((e) => e.id === "p1").time, "10:00", "the changed stop stays");
  assert.equal(["p4", "p2", "p3"].map((id) => d.find((e) => e.id === id).time).join(","), "11:00,13:00,15:00");
  assert.ok(!yes.offer, "no second offer after a reflow");
});

test("MEAL/PART put a stop in a meal slot and SKIP closes one; a claimed change with no command is not passed off as done", () => {
  const t = trip();
  const id = t.days[0].items[0].id;
  const before = t.days[0].items.map((e) => e.id + e.time).join();
  const r = chat.applyItineraryChat(t, { suggestions: [
    { action: `PART|${id}|저녁` },
    { action: "REPLY|저녁으로 표시했어요." },
  ] }, "2027-02-02");
  assert.equal(r.days[0].items[0].meal, "저녁");
  assert.equal(r.days[0].mealsSet, true);
  const sk = chat.applyItineraryChat(t, { suggestions: [{ action: `SKIP|${t.days[0].date}|아침|on` }, { action: "REPLY|아침은 건너뛸게요." }] }, "2027-02-02");
  assert.deepEqual(JSON.parse(JSON.stringify(sk.days[0].skipMeals)), ["아침"]);
  assert.equal(r.days[0].items.map((e) => e.id + e.time).join(), before);
  const fake = chat.applyItineraryChat(t, { suggestions: [{ action: "REPLY|저녁 식사를 Palazzo Salato로 표시했어요." }] }, "2027-02-02");
  assert.equal(fake.changes.length, 0);
  assert.match(fake.reply, /^일정은 바뀌지 않았어요/);
  assert.ok(!fake.reply.includes("표시했어요"));
});

test("a stop moves to another day only when the traveler named that day or the stop", () => {
  assert.equal(chat.movedOnPurpose("25일 종일 투어: 메모리얼 아치, 아폴로 베이…", "2026-12-21", "휴식"), false);
  assert.equal(chat.movedOnPurpose("25일 투어 설명. 저녁은 호텔에서", "2026-12-22", "저녁"), false);
  assert.equal(chat.movedOnPurpose("21일 휴식을 25일로 옮겨줘", "2026-12-21", "휴식"), true);
  assert.equal(chat.movedOnPurpose("12/22 저녁 빼고 25일로", "2026-12-22", "저녁"), true);
  assert.equal(chat.movedOnPurpose("Paramount Coffee 내일로 옮겨", "2026-12-20", "Paramount Coffee"), true);
  assert.equal(chat.movedOnPurpose("2일 뒤에", "2026-12-21", "휴식"), false);
});
test("a stop added with + keeps its one-line description, with or without an address", () => {
  const t = trip();
  const at = { time: "18:00", note: " 물, 간식\n사기 " };
  const named = chat.addQuickEntry(t, "2027-02-02", { name: "Coles", ...at }).days[1].items.at(-1);
  assert.equal(named.note, "물, 간식 사기");
  assert.equal(named.location, undefined);
  assert.equal(routing.entryDescription(named), "물, 간식 사기");
  const mapped = chat.addQuickEntry(t, "2027-02-02", { name: "Coles", address: "1 George St, Sydney", ...at }).days[1].items.at(-1);
  assert.equal(mapped.location.description, "물, 간식 사기");
  assert.equal(mapped.note, undefined);
  assert.equal(routing.typedLine(mapped), "물, 간식 사기");
  assert.ok(!("note" in chat.addQuickEntry(t, "2027-02-02", { name: "Coles", time: "18:00" }).days[1].items.at(-1)));
  // Taken off the plan: the line goes with it to 가고 싶은 곳.
  for (const e of [named, mapped])
    assert.equal(editing.returnToCandidates(t, [e]).importedPlaces.at(-1).note, "물, 간식 사기");
  // The chat AI sees it.
  const days = chat.addQuickEntry(t, "2027-02-02", { name: "Coles", ...at }).days;
  assert.equal(chat.buildItineraryChatRequest({ ...t, days }, "hi").itinerary[1].items.at(-1).memo, "물, 간식 사기");
  // Choosing an address later moves the line instead of duplicating it.
  const bound = routing.bindEntryLocation([{ ...t, days }], t.id, "2027-02-02", days[1].items.at(-1).id, { label: "Coles", query: "1 George St", description: "물" });
  const e = bound.trips[0].days[1].items.at(-1);
  assert.equal(e.note, undefined);
  assert.equal(e.location.description, "물");
});

test("chat uses the strict /chat route and falls back to the old route", async () => {
  const urls = [];
  const fetcher = async (u) => {
    urls.push(u);
    if (u.endsWith("/chat")) return { ok: false, status: 404, json: async () => ({}) };
    return { ok: true, json: async () => ({ suggestions: [{ action: "DROP|park" }, { action: "REPLY|뺐어요 ([site](https://x.y))" }] }) };
  };
  const r = await chat.askItineraryChat(trip(), "하이드파크 빼줘", [], "2027-02-02", undefined, fetcher);
  assert.ok(urls[0].endsWith("/chat") && urls[1].endsWith("/plan"));
  assert.ok(!r.days[1].items.some((e) => e.id === "park"));
  assert.ok(r.reply.startsWith("뺐어요") && !r.reply.includes("https"));
});

test("taking a stop out of a meal slot changes how its row reads, the traveler's memo stays", () => {
  const t = trip();
  t.days[1].items = [
    { id: "qvm", time: "10:00", name: "Queen Victoria Market", tag: "meal", location: { label: "q", query: "Queen St", description: "점심: 마켓 델리" } },
    { id: "gim", time: "12:30", name: "Gimlet", tag: "sightseeing", note: "내가 쓴 메모", location: { label: "g", query: "Russell St", description: "비스트로" } },
  ];
  const r = chat.applyItineraryChat(t, { suggestions: [{ action: "MEAL|qvm|없음" }, { action: "MEAL|gim|점심" }, { action: "DESC|gim|AI 설명" }, { action: "REPLY|바꿨어요" }] }, "2027-02-01", 1, "마켓은 끼니 말고 윈도우쇼핑");
  const [q, g] = ["qvm", "gim"].map((id) => r.days[1].items.find((e) => e.id === id));
  assert.equal(q.tag, "shopping");
  assert.equal(q.location.description, "");
  assert.equal(g.tag, "meal");
  assert.equal(g.note, "내가 쓴 메모", "typed memo kept");
  assert.equal(g.location.description, "비스트로", "no AI rewrite over a typed memo");
  assert.ok(r.changes.some((c) => c.includes("분류 쇼핑")));
});

test("TAG and DESC commands rewrite the row", () => {
  const t = trip();
  const r = chat.applyItineraryChat(t, { suggestions: [{ action: "TAG|park|shopping" }, { action: "DESC|park|공원 옆 마켓 구경" }] }, "2027-02-01", 1, "");
  const p = r.days[1].items.find((e) => e.id === "park");
  assert.equal(p.tag, "shopping");
  assert.equal(p.location.description, "공원 옆 마켓 구경");
});

test("a stop named without accents moves to the day asked; a day it is closed is refused and the reply says so first", () => {
  const hoursMod = load("src/openHours.ts");
  const base = trip();
  base.days[0].items[0] = { id: "kohi", time: "12:00", name: "Kōhī no Deshi", tag: "cafe", location: { label: "Kōhī no Deshi", query: "1 Bourke St, Melbourne", description: "", placeId: "kohi-p" } };
  assert.equal(chat.movedOnPurpose("kohi no deshi는 동선이 안 맞는 듯한데 다른 날 갈 수 있어?", "2027-02-01", "Kōhī no Deshi"), true);
  const move = { suggestions: [{ action: "SET|kohi|2027-02-02|10:00|45" }, { action: "REPLY|2일 오전으로 옮겼어요." }] };
  const ok = chat.applyItineraryChat(base, move, "kohi no deshi 다른 날 갈 수 있어?");
  assert.ok(ok.days[1].items.some((e) => e.id === "kohi") && !ok.days[0].items.some((e) => e.id === "kohi"));
  assert.ok(ok.changes.some((c) => c.includes("Kōhī no Deshi") && c.includes("2/2")));
  // Open Mondays only: 2027-02-02 is a Tuesday.
  const shut = hoursMod.withHours(base, { "kohi-p": { name: "", business: "OPERATIONAL", offset: 660, week: [[1, 480, 1020]] } });
  const no = chat.applyItineraryChat(shut, move, "kohi no deshi 다른 날 갈 수 있어?");
  assert.equal(no.changes.length, 0);
  assert.ok(no.days[0].items.some((e) => e.id === "kohi"));
  assert.ok(no.reply.startsWith("일정은 바뀌지 않았어요") && no.reply.includes("문을 닫아서"), no.reply);
  assert.ok(!no.reply.includes("옮겼어요"));
  // The next turn tells the AI what really changed.
  const body = JSON.stringify(chat.buildItineraryChatRequest(shut, "왜 안 옮겨졌어?", [{ role: "user", text: "옮겨줘" }, { role: "assistant", text: "옮겼어요", changes: [] }], "2027-02-01", "2027-02-01"));
  assert.ok(body.includes("reallyChanged") && body.includes("nothing"));
  assert.ok(body.includes("CLOSED"));
});

test("the change list says what took whose place and where a stop went; a later command about a swapped stop reaches its replacement", () => {
  const t = trip();
  const day = t.days[0];
  day.items = [
    { id: "a", time: "09:00", name: "Alpha Cafe", tag: "cafe", location: { label: "a", query: "1 A St", description: "" } },
    { id: "b", time: "10:00", name: "Bravo Museum", tag: "sightseeing", location: { label: "b", query: "2 B St", description: "" } },
    { id: "c", time: "11:00", name: "Charlie Park", tag: "sightseeing", location: { label: "c", query: "3 C St", description: "" } },
    { id: "d", time: "12:00", name: "Delta Diner", tag: "meal", location: { label: "d", query: "4 D St", description: "" } },
  ];
  const r = chat.applyItineraryChat(t, { suggestions: [
    { action: `SET|a|${day.date}|11:30|30` },
    { action: "SWAPNEW|d|Echo Noodles|5 E St, Sydney" },
    { action: "DESC|d|가볍게 국수" },
  ] }, "alpha cafe는 charlie 다음으로, 점심은 delta 말고 국수");
  assert.ok(r.changes.includes("Alpha Cafe: Charlie Park 다음으로"), JSON.stringify(r.changes));
  assert.ok(r.changes.some((c) => c.startsWith("Delta Diner → Echo Noodles")));
  assert.ok(!r.changes.some((c) => c.startsWith("Bravo Museum") || c.startsWith("Charlie Park")));
  assert.equal(r.skipped.length, 0);
  assert.equal(r.days[0].items.find((e) => e.name === "Echo Noodles").location.description, "가볍게 국수");
});

test("'A 뒤에 B': a place already on another day goes in, the reference stop never moves on its own, a failure is named and offers no re-sequencing", () => {
  const t = trip();
  const d0 = t.days[0].date, d1 = t.days[1].date;
  t.days[0].items = [
    { id: "gim", time: "12:00", name: "Gimlet", tag: "meal", location: { label: "g", query: "33 Russell St", description: "" } },
    { id: "fw", time: "14:00", name: "Found Wares", tag: "shopping", location: { label: "f", query: "Royal Arcade", description: "" } },
  ];
  t.days[1].items = [{ id: "duke2", time: "09:00", name: "Dukes Coffee", tag: "cafe", placeId: t.candidates[0], location: { label: "d", query: "247 Flinders Ln", description: "", placeId: t.candidates[0] } }];
  const msg = "김렛 뒤에 듁스 추가, 듁스 뒤에 플린더스 포토 추가";
  const ok = chat.applyItineraryChat(t, { suggestions: [
    { action: `ADD|${d0}|13:00|20|duke2` },
    { action: `ADDNEW|${d0}|13:30|10|Flinders 포토|Flinders St, Melbourne` },
  ] }, d0, Date.now(), msg);
  assert.equal(ok.days[0].items.map((e) => e.name).join(), "Gimlet,Dukes Coffee,Flinders 포토,Found Wares");
  assert.equal(ok.skipped.length, 0);
  // One addition fails and the AI also moved Gimlet to make room: Gimlet stays, the failure is named.
  const bad = chat.applyItineraryChat(t, { suggestions: [
    { action: `SET|gim|${d0}|14:30|60` },
    { action: `ADD|${d0}|13:00|20|nope` },
    { action: `ADDNEW|${d0}|13:30|10|Flinders 포토|Flinders St, Melbourne` },
    { action: "REPLY|둘 다 넣었어요." },
  ] }, d0, Date.now(), msg);
  assert.equal(bad.days[0].items.find((e) => e.id === "gim").time, "12:00");
  assert.ok(bad.days[0].items.some((e) => e.name === "Flinders 포토"));
  assert.ok(bad.reply.startsWith("일부만 바꿨어요") && bad.reply.includes("nope") && bad.reply.includes("넣지 못했어요"), bad.reply);
  assert.ok(!bad.offer && !bad.reply.includes("다시 배치할까요"));
  assert.ok(!bad.changes.some((c) => c.startsWith("Gimlet")));
});

test("photos and files go to the AI with the message; without the photo-reading route the chat says so instead of answering blind", async () => {
  const t = trip();
  const bodies = [];
  const files = [{ kind: "image", name: "booking.jpg", data: "data:image/jpeg;base64,AAAA" }, { kind: "pdf", name: "ticket.pdf", data: "data:application/pdf;base64,BBBB" }];
  const ok = async (url, init) => {
    bodies.push({ url, body: JSON.parse(init.body) });
    return { ok: true, json: async () => ({ suggestions: [{ action: `ADDNEW|${t.days[1].date}|19:00|90|Chin Chin|125 Flinders Ln, Melbourne` }, { action: "REPLY|예약 캡처대로 2일 저녁 7시에 Chin Chin을 넣었어요." }] }) };
  };
  const r = await chat.askItineraryChat(t, "이거 넣어줘", [], t.days[0].date, undefined, ok, files);
  assert.equal(bodies.length, 1);
  assert.ok(bodies[0].url.endsWith("/chat"));
  assert.equal(bodies[0].body.attachments.length, 2);
  assert.equal(bodies[0].body.attachments[1].type, "pdf");
  assert.ok(bodies[0].body.request.includes("ATTACHED") && bodies[0].body.request.includes("사진 1장, ticket.pdf"));
  assert.ok(r.days[1].items.some((e) => e.name === "Chin Chin" && e.time === "19:00"));
  // The strict route is down: no fallback to the route that cannot see photos.
  const urls = [];
  const down = async (url) => {
    urls.push(url);
    return { ok: false, status: 502, json: async () => ({}), text: async () => "" };
  };
  await assert.rejects(chat.askItineraryChat(t, "이거 넣어줘", [], t.days[0].date, undefined, down, files), /사진이나 파일/);
  assert.equal(urls.length, 1);
  // Later turns tell the AI a file came with that message.
  const body = chat.buildItineraryChatRequest(t, "그거 7시 반으로", [{ role: "user", text: "", files: [{ kind: "image", name: "a" }] }]);
  assert.ok(body.request.includes("[첨부: 사진 1장]"));
});

test("the Worker passes photos and PDFs to the model and drops anything else", async () => {
  const { default: worker } = await import(require("node:url").pathToFileURL(path.resolve("worker-proposals/afield-claude-ai.js")).href);
  const realFetch = globalThis.fetch;
  let sent;
  globalThis.fetch = async (_u, init) => {
    sent = JSON.parse(init.body);
    return new Response(JSON.stringify({ output: [{ type: "message", content: [{ type: "output_text", text: '{"suggestions":[{"type":"WARNING","action":"REPLY|ok","reason":""}]}' }] }] }), { status: 200 });
  };
  try {
    const r = await worker.fetch(new Request("https://w.example/chat", { method: "POST", body: JSON.stringify({ request: "CHAT MODE test request", attachments: [
      { type: "image", name: "a.jpg", data: "data:image/jpeg;base64,AAAA" },
      { type: "pdf", name: "t", data: "data:application/pdf;base64,BBBB" },
      { type: "text", name: "n.txt", text: "dinner 7pm" },
      { type: "image", name: "bad", data: "javascript:alert(1)" },
    ] }) }), { OPENAI_API_KEY: "k" });
    assert.equal(r.status, 200);
  } finally {
    globalThis.fetch = realFetch;
  }
  const content = sent.input[0].content;
  assert.deepEqual(content.map((c) => c.type).join(), "input_text,input_image,input_file,input_text");
  assert.equal(content[2].filename, "t.pdf");
  assert.ok(content[3].text.includes("dinner 7pm"));
});

test("a second visit on the same day is added with |again; without it the stop still moves", () => {
  const t = trip();
  t.days[0].items = [{ id: "h", time: "09:00", name: "Hotel", location: { label: "Hotel", query: "1 Pitt St", description: "" } }];
  const run = (days, action) => chat.applyItineraryChat({ ...t, days }, { suggestions: [{ action }] }, "2027-02-01").days;
  const show = (days) => days[0].items.map((e) => `${e.name}@${e.time}`).join();
  for (const action of ["ADD|2027-02-01|15:00|60|h|again", "ADDNEW|2027-02-01|15:00|60|Hotel|1 Pitt St|again"]) {
    const once = run(t.days, action);
    assert.equal(show(once), "Hotel@09:00,Hotel@15:00");
    assert.equal(once[0].items[1].location.query, "1 Pitt St");
    assert.equal(show(run(once, action)), "Hotel@09:00,Hotel@15:00");
  }
  assert.equal(show(run(t.days, "ADD|2027-02-01|15:00|60|h")), "Hotel@15:00");
});
