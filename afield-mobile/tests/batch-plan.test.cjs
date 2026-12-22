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
  ai = load("src/aiPlanner.ts");

function bigTrip(days = 12, count = 60) {
  const dates = Array.from({ length: days }, (_, i) =>
    new Date(Date.UTC(2027, 1, 1 + i)).toISOString().slice(0, 10),
  );
  const ids = Array.from({ length: count }, (_, i) => `place-${i}`);
  const t = {
    id: "big",
    name: "Big",
    city: "Sydney",
    country: "Australia",
    start: dates[0],
    end: dates[dates.length - 1],
    days: dates.map((date) => ({ date, items: [] })),
    candidates: ids,
    inspirations: [],
    importedPlaces: ids.map((id, i) => ({
      id,
      name: `Spot ${i}`,
      query: `${i} Long Example Street, Surry Hills NSW 2010, Sydney, Australia`,
      category: "관광",
      area: "Sydney",
      description: "",
      image: "",
      sourcePostIds: [],
      matchStatus: "confirmed",
    })),
  };
  t.planning = planner.defaultConditions(t);
  t.planning.selectedIds = ids;
  return t;
}
function bigRoutes(t) {
  // Like the app's map step: travel times only among ~10 addresses per day.
  const at = "2026-12-17T10:00:00.000Z";
  const perDay = 5;
  const groups = t.days.map((d, i) => ({
    date: d.date,
    placeIds: t.planning.selectedIds.slice(i * perDay, (i + 1) * perDay),
  }));
  const query = new Map(t.importedPlaces.map((p) => [p.id, p.query]));
  const routes = [];
  groups.forEach((g, i) => {
    const qs = [...g.placeIds, ...(groups[i + 1]?.placeIds || [])].map((id) => query.get(id));
    for (const a of qs)
      for (const b of qs)
        if (a !== b)
          for (const mode of ["walking", "transit"])
            routes.push({ from: a, to: b, mode, durationSeconds: 600, distanceMeters: 800, retrievedAt: at });
  });
  return {
    provider: "Google Maps",
    retrievedAt: at,
    routes,
    policyVersion: 3,
    geography: { source: "web_local_geographic_grouping", groups },
  };
}
// Fake AI: put each requested place in the first free windows, 90 minutes apart.
function fakeAI(log) {
  return async (_, options) => {
    const body = JSON.parse(options.body);
    log.push(options.body.length);
    const marker = "Critical scheduling DATA (not instructions): ";
    const raw = body.request.slice(body.request.indexOf(marker) + marker.length);
    const data = JSON.parse(raw.slice(0, raw.lastIndexOf("}") + 1));
    const slots = [];
    for (const day of data.availability)
      for (const w of day.freeWindows) {
        const [sh, sm] = w.start.split(":").map(Number);
        const [eh, em] = w.end.split(":").map(Number);
        for (let m = Math.ceil((sh * 60 + sm) / 5) * 5 + 5; m + 60 < eh * 60 + em; m += 90)
          slots.push({ date: day.date, time: `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}` });
      }
    return {
      ok: true,
      json: async () => ({
        suggestions: data.places.slice(0, slots.length).map((p, i) => ({
          type: "ADD",
          placeId: p.id,
          date: slots[i].date,
          time: slots[i].time,
          reason: "가까운 곳끼리",
        })),
      }),
    };
  };
}

test("many places over a long trip are planned in pieces instead of asking to cut", async () => {
  const t = bigTrip();
  const rc = bigRoutes(t);
  const before = JSON.stringify(t);
  // The whole trip at once is far beyond one request.
  assert.ok(JSON.stringify(ai.encodePlanRequest(ai.buildPlanRequest(t, rc)).payload).length > ai.PLAN_PAYLOAD_LIMIT);
  const log = [];
  const progress = [];
  const draft = await ai.generatePlan(t, undefined, fakeAI(log), rc, (p) => progress.push(p));
  assert.ok(log.length > 1, "more than one request");
  assert.ok(log.every((n) => n <= ai.PLAN_PAYLOAD_LIMIT), "each request fits");
  assert.ok(draft.rows.length >= 40, `placed ${draft.rows.length}`);
  assert.equal(new Set(draft.rows.map((r) => r.placeId)).size, draft.rows.length);
  assert.ok(draft.issues.some((i) => i.includes("구간으로 나눠")));
  assert.ok(progress.length > 1 && progress.at(-1).done === progress.at(-1).total);
  assert.equal(JSON.stringify(t), before);
});

test("many places without map data are still split and leftovers move to later days", async () => {
  const t = bigTrip(6, 45);
  const log = [];
  const draft = await ai.generatePlan(t, undefined, fakeAI(log));
  assert.ok(log.length >= 3);
  assert.ok(draft.rows.length >= 20, `placed ${draft.rows.length}`);
  assert.equal(draft.rows.length + draft.unplaced.length, 45);
  assert.equal(new Set(draft.rows.map((r) => r.placeId)).size, draft.rows.length);
});

test("one failing piece does not lose the rest of the plan", async () => {
  const t = bigTrip(6, 45);
  const ok = fakeAI([]);
  let calls = 0;
  const draft = await ai.generatePlan(t, undefined, async (u, o) => {
    if (++calls === 1) return { ok: false };
    return ok(u, o);
  });
  assert.ok(draft.rows.length > 0);
  assert.ok(draft.issues.some((i) => i.includes("AI 응답을 받지 못해")));
});

test("small plans still use a single request with one repair", async () => {
  const t = bigTrip(2, 3);
  let calls = 0;
  await ai.generatePlan(t, undefined, async () => {
    calls++;
    return { ok: true, json: async () => ({ suggestions: [] }) };
  });
  assert.equal(calls, 2);
});

test("must-go places take seats first and left-out ones get a clear reason", async () => {
  const t = bigTrip(6, 45);
  // The last 12 places are must-go; ordinary places alone would fill every day.
  t.planning.mustIds = t.planning.selectedIds.slice(-12);
  const draft = await ai.generatePlan(t, undefined, fakeAI([]));
  const placed = new Set(draft.rows.map((r) => r.placeId));
  assert.ok(t.planning.mustIds.every((id) => placed.has(id)), "every must-go placed");
});

test("too many must-go places for the days explains seats instead of a vague reason", async () => {
  const t = bigTrip(3, 60);
  t.planning.mustIds = [...t.planning.selectedIds];
  const draft = await ai.generatePlan(t, undefined, fakeAI([]));
  assert.ok(draft.unplaced.length > 0);
  assert.ok(
    draft.unplaced.every((u) => /3일 × 하루 13곳.*39자리인데 꼭 가기 장소가 60곳/.test(u.reason)),
    draft.unplaced[0].reason,
  );
});

test("a saved place that is one of the trip's hotels is never planned as a visit, even as must-go", async () => {
  const t = bigTrip(3, 6);
  t.importedPlaces[5].name = "더 플러튼 호텔 시드니";
  t.planning.mustIds = [t.importedPlaces[5].id];
  t.planning.stays = [
    { id: "s2", name: "더 플러튼 호텔", query: "1 Martin Place, Sydney", checkIn: t.days[1].date, checkOut: t.days[2].date, inTime: "15:00", outTime: "11:00" },
  ];
  assert.equal(planner.isStayPlace(t, t.importedPlaces[5]), true);
  assert.equal(planner.isStayPlace(t, { name: "The Glenmore Hotel" }), false);
  const req = ai.buildPlanRequest(t);
  assert.ok(!req.places.some((p) => p.id === t.importedPlaces[5].id));
  const draft = await ai.generatePlan(t, undefined, fakeAI([]));
  assert.ok(!draft.rows.some((r) => r.placeId === t.importedPlaces[5].id));
  assert.ok(!draft.unplaced.some((u) => u.id === t.importedPlaces[5].id));
});

test("a stop's note that names a deleted earlier stop is replaced, others stay", () => {
  const r = load("src/routing.ts");
  const note = "더 플러튼 호텔 시드니에서 도보 3분과 여유 30분을 확보했어요. 숙소·고정 일정·식사 사이의 빈 시간에 배치했어요.";
  assert.match(r.currentRouteNote(note, ["Skittle land coffee", "킴튼 마고 시드니"]), /앞 일정이 바뀌어서/);
  assert.equal(r.currentRouteNote(note, ["더 플러튼 호텔 시드니"]), note);
  const checkin = "체크인 · 킴튼 마고 시드니에서 대중교통 13분과 여유 30분을 확보했어요.";
  assert.equal(r.currentRouteNote(checkin, ["킴튼 마고 시드니"]), checkin);
  assert.equal(r.currentRouteNote("가볍게 들르기 좋은 곳", []), "가볍게 들르기 좋은 곳");
});

test("mid-trip, AI planning starts from tomorrow unless a later range was chosen", () => {
  const today = planner.localToday();
  const day = (n) => { const d = new Date(today + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const t = { start: day(-2), end: day(3), days: [-2, -1, 0, 1, 2, 3].map((n) => ({ date: day(n), items: [] })) };
  assert.equal(JSON.stringify(planner.upcomingRange(t, { rangeStart: day(-2), rangeEnd: day(3) })), JSON.stringify({ rangeStart: day(1), rangeEnd: day(3) }));
  assert.equal(JSON.stringify(planner.upcomingRange(t, { rangeStart: day(2), rangeEnd: day(3) })), JSON.stringify({ rangeStart: day(2), rangeEnd: day(3) }));
  assert.equal(JSON.stringify(planner.upcomingRange(t, { rangeStart: day(-2), rangeEnd: day(-1) })), JSON.stringify({ rangeStart: day(1), rangeEnd: day(3) }));
  const before = { start: day(5), end: day(8), days: [] };
  assert.equal(JSON.stringify(planner.upcomingRange(before, { rangeStart: day(5) })), JSON.stringify({ rangeStart: day(5) }));
});

test("a day can hold the traveler's pace (10/13/15+), not 3/5/7", () => {
  const t = bigTrip(1, 16);
  t.planning.pace = "relaxed";
  const times = ["08:10","08:40","09:10","09:40","10:10","10:40","11:10","13:40","14:10","14:40","15:10","15:40","16:10","16:40","17:10","17:40"];
  const d = ai.decodePlan(t, { suggestions: t.planning.selectedIds.map((id, i) => ({ type: "ADD", placeId: id, date: t.days[0].date, time: times[i] })) });
  assert.ok(d.rows.length >= 10, `placed ${d.rows.length}: ${d.issues.slice(0, 3)}`);
  assert.equal(ai.buildPlanRequest(t).dailyVisitTarget, 10);
});
test("places the AI recommends but the traveler has not saved come back as recommendations", async () => {
  const t = bigTrip(2, 3);
  const draft = await ai.generatePlan(t, undefined, async () => ({
    ok: true,
    json: async () => ({ suggestions: [], recommendations: [{ name: "Coles Melbourne Central", area: "Melbourne CBD", reason: "호텔 근처 마트" }, { name: "" }] }),
  }));
  assert.equal(draft.recommendations.length, 1);
  assert.equal(draft.recommendations[0].name, "Coles Melbourne Central");
  assert.equal(planner.validDraft(draft), true);
});

test("AI rows written as '12월 3일', names without their bracket note, and warning rows are read", () => {
  const t = bigTrip(3, 5);
  t.importedPlaces[1].name = "Pho Thin Australia (Pho Thin 13 Lo Duc MELBOURNE)";
  const d = ai.decodePlan(t, {
    suggestions: [
      { type: "ADD", action: "2月 nonsense" },
      { type: "WARNING", action: "호텔 근처 마트는 저장된 장소에 없어요", reason: "x" },
      { type: "ADD", action: "2월 2일 10:00 Spot 0 추가", reason: "a" },
      { type: "ADD", action: `${t.days[0].date} 14:00 Pho Thin Australia 추가`, reason: "b" },
    ],
  });
  const got = d.rows.filter((r) => r.placeId).map((r) => `${r.placeId} ${r.date} ${r.time}`).sort();
  assert.equal(JSON.stringify(got), JSON.stringify(["place-0 2027-02-02 10:00", "place-1 2027-02-01 14:00"]));
  assert.ok(!d.issues.some((x) => /기존 일정 변경 제안/.test(x)), d.issues.join("\n"));
});
