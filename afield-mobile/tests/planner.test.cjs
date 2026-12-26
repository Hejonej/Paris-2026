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
function trip() {
  const t = {
    id: "test",
    name: "Test",
    city: "Sydney",
    country: "Australia",
    start: "2027-02-01",
    end: "2027-02-02",
    days: [
      { date: "2027-02-01", items: [] },
      { date: "2027-02-02", items: [] },
    ],
    candidates: ["p1", "p2", "meal"],
    inspirations: [
      {
        caption: "PRIVATE CAPTION DO NOT SEND",
        url: "https://instagram.com/p/PRIVATE/",
      },
    ],
    importedPlaces: [
      ["p1", "Test Gallery", "관광"],
      ["p2", "Test Shop", "쇼핑"],
      ["meal", "Test Restaurant", "식사"],
    ].map(([id, name, category]) => ({
      id,
      name,
      query: name + ", Test Street, Sydney",
      category,
      area: "Sydney",
      description: "PRIVATE DESCRIPTION",
      image: "",
      sourcePostIds: [],
      matchStatus: "confirmed",
    })),
  };
  t.planning = planner.defaultConditions(t);
  return t;
}
const suggestion = (placeId, time = "10:00", date = "2027-02-01") => ({
  type: "ADD",
  placeId,
  date,
  time,
  reason: "입력 조건을 고려한 제안",
});
test("request uses only confirmed selected locations, lodging origins and minimal data, never captions", () => {
  const t = trip();
  t.planning.stays = [
    {
      id: "hotel",
      name: "Test Hotel",
      query: "Test Street Sydney",
      checkIn: t.start,
      checkOut: t.end,
      inTime: "15:00",
      outTime: "11:00",
    },
  ];
  const r = ai.buildPlanRequest(t);
  assert.equal(r.dayConstraints[1].origin.name, "Test Hotel");
  assert.equal(JSON.stringify(r).includes("PRIVATE"), false);
  assert.equal(r.places.length, 3);
  assert.equal(r.preserveExistingPlan, true);
  t.importedPlaces[0].matchStatus = "needs_confirmation";
  assert.throws(() => ai.buildPlanRequest(t), /위치가 확인/);
});
test("invalid daily rhythm, dates, overlapping stays and unknown must selections fail before generation", () => {
  const t = trip();
  let c = { ...t.planning, start: "20:00", end: "09:00" };
  assert.match(planner.conditionsError(t, c), /종료/);
  c = { ...t.planning, mustIds: ["unknown"] };
  assert.match(planner.conditionsError(t, c), /필수/);
  c = {
    ...t.planning,
    stays: [
      {
        id: "a",
        name: "A",
        query: "A",
        checkIn: t.start,
        checkOut: t.end,
        inTime: "15:00",
        outTime: "11:00",
      },
      {
        id: "b",
        name: "B",
        query: "B",
        checkIn: t.start,
        checkOut: t.end,
        inTime: "15:00",
        outTime: "11:00",
      },
    ],
  };
  assert.match(planner.conditionsError(t, c), /겹쳐/);
});
test("late arrival shifts hotel check-in and an early departure shifts checkout before airport preparation", () => {
  const t = trip();
  t.planning.stays = [
    {
      id: "hotel",
      name: "Test Hotel",
      query: "Test Street",
      checkIn: t.start,
      checkOut: t.end,
      inTime: "15:00",
      outTime: "11:00",
    },
  ];
  t.planning.flights = [
    {
      id: "arrival",
      kind: "arrival",
      date: t.start,
      time: "18:00",
      query: "Airport",
      buffer: 120,
    },
    {
      id: "departure",
      kind: "departure",
      date: t.end,
      time: "08:00",
      query: "Airport",
      buffer: 120,
    },
  ];
  const first = planner.dayBase(t, t.planning, t.start),
    last = planner.dayBase(t, t.planning, t.end);
  assert.equal(
    first.anchors.find((r) => r.name.startsWith("체크인")).time,
    "20:30",
  );
  assert.equal(
    last.anchors.find((r) => r.name.startsWith("체크아웃")).time,
    "05:00",
  );
  assert.equal(last.end, 360);
});
test("airport buffers crossing midnight reserve the previous evening and the following morning", () => {
  const t = trip();
  t.planning.end = "23:30";
  t.planning.start = "00:00";
  t.planning.flights = [
    {
      id: "out",
      kind: "departure",
      date: t.end,
      time: "00:30",
      query: "Airport",
      buffer: 180,
    },
  ];
  const first = planner.dayBase(t, t.planning, t.start);
  assert.equal(first.end, 21 * 60 + 30);
  assert.equal(first.anchors.find((r) => r.kind === "flight").time, "21:30");
  t.planning.flights = [
    {
      id: "in",
      kind: "arrival",
      date: t.start,
      time: "23:00",
      query: "Airport",
      buffer: 180,
    },
  ];
  const second = planner.dayBase(t, t.planning, t.end);
  assert.equal(second.start, 120);
  assert.equal(second.anchors.find((r) => r.kind === "flight").duration, 120);
});
test("malicious unknown place, move operations, duplicates, bad dates and conflicts are filtered", () => {
  const t = trip();
  t.days[0].items = [
    {
      id: "must",
      time: "09:00",
      durationMinutes: 60,
      name: "User fixed",
      anchorKey: "actual-booking",
      must: true,
    },
  ];
  const d = ai.decodePlan(t, {
    suggestions: [
      { type: "DROP", placeId: "p1", date: t.start, time: "11:00" },
      suggestion("unknown"),
      suggestion("p1", "09:30"),
      suggestion("p1", "11:00"),
      suggestion("p1", "14:00"),
      suggestion("p2", "25:00"),
      suggestion("p2", "10:00", "2027-03-01"),
    ],
  });
  assert.equal(d.rows.length, 1);
  assert.equal(d.rows[0].time, "11:00");
  assert.ok(d.issues.length >= 6);
  assert.equal(t.days[0].items[0].must, true);
});
test("restaurant replaces a meal slot only after explicit apply and source trips stay untouched", () => {
  const t = trip();
  const before = JSON.stringify(t.days);
  const d = ai.decodePlan(t, { suggestions: [suggestion("meal", "12:30")] });
  assert.equal(d.rows.length, 1);
  assert.equal(JSON.stringify(t.days), before);
  t.planDraft = d;
  const other = trip();
  other.id = "other";
  const r = planner.applyDraft([t, other], "test", [d.rows[0].id]);
  assert.equal(r.ok, true);
  assert.equal(r.trips[1], other);
  assert.equal(
    r.trips[0].days[0].items.filter((e) => e.time === "12:30").length,
    1,
  );
  assert.equal(
    r.trips[0].days[0].items.find((e) => e.time === "12:30").placeId,
    "meal",
  );
  assert.equal(t.planDraft, d);
  assert.equal(planner.applyDraft(r.trips, "test", [d.rows[0].id]).ok, false);
});
test("a missing MUST no longer blocks applying the rest; stale snapshots and unknown rows still reject", () => {
  const t = trip();
  t.planning.mustIds = ["p2"];
  const d = ai.decodePlan(t, { suggestions: [suggestion("p1")] });
  assert.ok(d.unplaced.some((p) => p.id === "p2"));
  t.planDraft = d;
  let r = planner.applyDraft([t], "test", [d.rows[0].id]);
  assert.equal(r.ok, true);
  assert.ok(r.trips[0].days.some((day) => day.items.some((e) => e.placeId === "p1")));
  t.planning.mustIds = [];
  r = planner.applyDraft([t], "test", [d.rows[0].id]);
  assert.match(r.message, /바뀌/);
  t.planDraft = ai.decodePlan(t, { suggestions: [suggestion("p1")] });
  assert.equal(planner.applyDraft([t], "test", ["unknown"]).ok, false);
});
test("all original entries including user tags, route preferences and MUST remain byte-identical on apply", () => {
  const t = trip();
  const original = {
    id: "existing",
    name: "Manual stop",
    time: "09:00",
    must: true,
    customTag: "내 태그",
    location: {
      label: "Known place",
      query: "Known Address",
      description: "User note",
    },
  };
  t.days[0].items = [original];
  t.days[0].travelModes = { '["existing","next"]': "transit" };
  t.planDraft = ai.decodePlan(t, { suggestions: [suggestion("p1", "11:00")] });
  const r = planner.applyDraft([t], "test", [t.planDraft.rows[0].id]);
  assert.equal(r.ok, true);
  assert.equal(
    r.trips[0].days[0].items.find((e) => e.id === "existing"),
    original,
  );
  assert.equal(
    r.trips[0].days[0].travelModes['["existing","next"]'],
    "transit",
  );
});
test("regeneration preserves previously applied anchors without duplicating them", () => {
  const t = trip();
  t.planDraft = ai.decodePlan(t, { suggestions: [suggestion("p1")] });
  const first = planner.applyDraft([t], "test", [t.planDraft.rows[0].id]);
  assert.equal(first.ok, true);
  const next = first.trips[0];
  next.planDraft = ai.decodePlan(next, {
    suggestions: [suggestion("p2", "14:00", "2027-02-02")],
  });
  assert.equal(next.planDraft.rows.length, 1);
  const second = planner.applyDraft([next], "test", [
    next.planDraft.rows[0].id,
  ]);
  assert.equal(second.ok, true);
  for (const day of second.trips[0].days)
    // Empty meal wishes are meal slots in the app now, never rows (so never duplicated either).
    assert.equal(day.items.filter((e) => e.name === "점심").length, 0);
});
test("AI errors, malformed responses and cancellation do not mutate schedules", async () => {
  const t = trip(),
    before = JSON.stringify(t);
  await assert.rejects(
    () => ai.generatePlan(t, undefined, async () => ({ ok: false })),
    /AI 서비스/,
  );
  await assert.rejects(
    () =>
      ai.generatePlan(t, undefined, async () => ({
        ok: true,
        json: async () => ({ unexpected: [] }),
      })),
    /응답 형식/,
  );
  const ctrl = new AbortController();
  ctrl.abort();
  await assert.rejects(
    () =>
      ai.generatePlan(t, ctrl.signal, async () => ({
        ok: true,
        json: async () => ({ suggestions: [suggestion("p1")] }),
      })),
    /취소/,
  );
  assert.equal(JSON.stringify(t), before);
});
test("unknown facts in model output never become verified opening hours or real journey times", () => {
  const t = trip();
  const d = ai.decodePlan(t, {
    suggestions: [
      {
        ...suggestion("p1"),
        reason: "영업 중이며 도보 5분입니다",
        hours_status: "verified",
        hours_note: "guessed",
      },
    ],
  });
  assert.equal(d.rows.length, 1);
  assert.equal(JSON.stringify(d.rows).includes("verified"), false);
  assert.match(d.rows[0].reason, /별도 확인/);
  assert.ok(d.issues.some((s) => s.includes("자동 확인하지")));
});

test("legacy server prose is accepted only with one exact selected venue, date and time", () => {
  const t = trip();
  const d = ai.decodePlan(t, {
    suggestions: [
      {
        type: "ADD",
        action: "2027-02-01 10:00에 Test Gallery 추가",
        reason: "입력한 조건 기준",
      },
    ],
  });
  assert.equal(d.rows[0].placeId, "p1");
  for (const action of [
    "2027-02-01 10:00에 Test Gallery Annex 추가",
    "2027-02-01 10:00 Test Gallery 대신 Unknown Shop 추가",
    "2027-02-01 10:00~11:00 Test Gallery 추가",
    "2027-02-01 10:00 Test Gallery 추가 (placeId: p1000)",
  ])
    assert.equal(
      ai.decodePlan(t, { suggestions: [{ type: "ADD", action }] }).rows.length,
      0,
    );
  assert.equal(
    ai.decodePlan(t, {
      suggestions: [{ type: "ADD", action: "ADD|2027-02-01|10:00|p1" }],
    }).rows.length,
    1,
  );
  assert.equal(
    ai.decodePlan(t, {
      suggestions: [{ type: "DROP", action: "ADD|2027-02-01|10:00|p1" }],
    }).rows.length,
    0,
  );
});
test("a selected generation range never adds anchors or places to excluded days", () => {
  const t = trip();
  t.planning.rangeStart = "2027-02-02";
  t.planning.rangeEnd = "2027-02-02";
  const d = ai.decodePlan(t, {
    suggestions: [
      suggestion("p1", "10:00", "2027-02-01"),
      suggestion("p2", "10:00", "2027-02-02"),
    ],
  });
  assert.equal(d.rows.length, 1);
  assert.equal(d.rows[0].date, "2027-02-02");
  t.planDraft = d;
  const r = planner.applyDraft([t], "test", [d.rows[0].id]);
  assert.equal(r.ok, true);
  assert.equal(r.trips[0].days[0].items.length, 0);
});

test("more than the cap of available venues require an explicit subset rather than silently taking the first ones", () => {
  const t = trip();
  t.importedPlaces = Array.from({ length: planner.MAX_PLAN_PLACES + 1 }, (_, i) => ({
    ...t.importedPlaces[0],
    id: `many${i}`,
    name: `Test venue ${i}`,
  }));
  t.candidates = t.importedPlaces.map((p) => p.id);
  assert.equal(planner.defaultConditions(t).selectedIds.length, 0);
});

test("new unscheduled saved places enter future planning while deliberate deselection is preserved", () => {
  const t = trip();
  t.planning.selectedIds = t.planning.selectedIds.filter((id) => id !== "p2");
  t.candidates.push("new");
  t.importedPlaces.push({
    ...t.importedPlaces[0],
    id: "new",
    name: "New Museum",
  });
  const synced = planner.syncPlanningPlaces(t, t.planning);
  assert.equal(synced.selectedIds.includes("new"), true);
  assert.equal(synced.selectedIds.includes("p2"), false);
  const next = planner.syncPlanningPlaces(t, synced);
  assert.equal(JSON.stringify(next), JSON.stringify(synced));
});

test("every nonempty transport combination persists and reaches the AI request without invented combinations", () => {
  for (let bits = 1; bits < 8; bits++) {
    const t = trip();
    t.planning.modes = ["walking", "transit", "driving"].filter(
      (_, i) => bits & (1 << i),
    );
    assert.equal(planner.validConditions(t.planning), true);
    const r = ai.buildPlanRequest(t);
    assert.ok(r.request.includes(JSON.stringify(t.planning.modes)));
    assert.deepEqual(
      Array.from(planner.planningModes(t.planning)),
      t.planning.modes,
    );
  }
  const t = trip();
  t.planning.modes = [];
  assert.equal(planner.validConditions(t.planning), false);
  t.planning.modes = ["walking", "walking"];
  assert.equal(planner.validConditions(t.planning), false);
  delete t.planning.modes;
  t.planning.mode = "driving";
  assert.equal(planner.routeMode(t.planning), "driving");
});

test("undecided visits get one automatic AI repair request, keeping accepted rows protected", async () => {
  const t = trip();
  t.planning.selectedIds = ["p1", "p2"];
  t.planning.mustIds = ["p2"];
  const before = JSON.stringify(t);
  const requests = [];
  const draft = await ai.generatePlan(t, undefined, async (_, options) => {
    const payload = JSON.parse(options.body);
    requests.push(payload);
    return {
      ok: true,
      json: async () => ({
        suggestions:
          requests.length === 1
            ? [
                suggestion("p1", "09:00"),
                { type: "ADD", action: "Test Shop 나중에 방문" },
              ]
            : [suggestion("p2", "10:30")],
      }),
    };
  });
  assert.equal(requests.length, 2);
  assert.deepEqual(
    requests[1].places.map((p) => p.name),
    ["Test Shop"],
  );
  assert.deepEqual(
    requests[1].places.map((p) => p.id),
    ["AFIELD_001"],
  );
  assert.ok(
    requests[1].itinerary[0].existing.some(
      (e) => e.placeId === "p1" && e.immutable,
    ),
  );
  assert.equal(draft.rows.length, 2);
  assert.equal(draft.unplaced.length, 0);
  assert.equal(JSON.stringify(t), before);
  assert.ok(
    requests[1].request
      .toLowerCase()
      .includes("choose dates and times yourself"),
  );
  assert.equal(
    planner.applyDraft(
      [{ ...t, planDraft: draft }],
      t.id,
      draft.rows.map((r) => r.id),
    ).ok,
    true,
  );
});

test("empty AI responses retry only once and never imply the user must supply visit times", async () => {
  const t = trip();
  let calls = 0;
  const draft = await ai.generatePlan(t, undefined, async () => {
    calls++;
    return { ok: true, json: async () => ({ suggestions: [] }) };
  });
  assert.equal(calls, 2);
  assert.equal(draft.rows.length, 0);
  assert.equal(draft.unplaced.length, t.planning.selectedIds.length);
  assert.ok(
    draft.unplaced.every((p) => p.reason.includes("직접 입력할 필요는 없어요")),
  );
});

test("repair network failure retains a valid first proposal and never creates a local fallback", async () => {
  const t = trip();
  t.planning.selectedIds = ["p1", "p2"];
  let calls = 0;
  const draft = await ai.generatePlan(t, undefined, async () => {
    if (++calls === 2) throw Error("network failure");
    return {
      ok: true,
      json: async () => ({ suggestions: [suggestion("p1", "09:00")] }),
    };
  });
  assert.equal(calls, 2);
  assert.equal(draft.rows.length, 1);
  assert.equal(draft.rows[0].placeId, "p1");
  assert.equal(draft.unplaced[0].id, "p2");
  assert.ok(
    draft.issues.some((issue) => issue.includes("재시도를 완료하지 못했어요")),
  );
});

test("real server ID(name) action syntax is accepted only for an exact selected ID and exact matching name", () => {
  const t = trip();
  const decode = (action) =>
    ai.decodePlan(t, { suggestions: [{ type: "ADD", action }] });
  assert.equal(
    decode("2027-02-02 09:00에 p2(Test Shop) 추가").rows[0].placeId,
    "p2",
  );
  assert.equal(decode("2027-02-02 09:00에 p2 추가").rows[0].placeId, "p2");
  assert.equal(
    decode("2027-02-02 09:00에 wrong(Test Shop) 추가").rows.length,
    0,
  );
  assert.equal(decode("2027-02-02 09:00에 p2(Wrong Shop) 추가").rows.length, 0);
  assert.equal(
    decode("2027-02-02 09:00에 p2(Test Shop) 추가 그리고 p1 방문").rows.length,
    0,
  );
});

test("wire IDs resolve translated names and prose variants without weakening unknown-ID or multi-operation rejection", () => {
  const t = trip();
  const wire = ai.encodePlanRequest(ai.buildPlanRequest(t));
  assert.equal(wire.payload.places[0].id, "AFIELD_001");
  assert.ok(wire.payload.request.includes("AFIELD_001"));
  assert.equal(wire.payload.request.includes('"placeId":"p1"'), false);
  const decode = (r) =>
    ai.decodePlan(t, ai.decodeWireResponse({ suggestions: [r] }, wire.ids));
  const row = {
    type: "ADD",
    action: "2027-02-01 09:00에 Gallery translation (AFIELD_001) 방문",
  };
  assert.equal(decode(row).rows[0].placeId, "p1");
  assert.equal(decode({ ...row, placeId: "AFIELD_001" }).rows[0].placeId, "p1");
  assert.equal(decode({ ...row, placeId: "unknown" }).rows.length, 0);
  assert.equal(decode({ ...row, type: "MOVE" }).rows.length, 0);
  assert.equal(
    decode({ ...row, action: row.action + " AFIELD_002 추가" }).rows.length,
    0,
  );
  assert.equal(
    decode({ ...row, action: row.action + " 기존 예약 삭제" }).rows.length,
    0,
  );
  assert.equal(
    decode({ ...row, action: "2027-02-01 09:00 AFIELD_999 방문" }).rows.length,
    0,
  );
  assert.equal(
    decode({
      ...row,
      action: "2027-02-01 09:00 AFIELD_001 방문 또는 10:00 방문",
    }).rows.length,
    0,
  );
});

test("wire transport does not send local journal photos or private memo text to AI", () => {
  const t = trip();
  t.journal = [
    {
      id: "record",
      entryId: "entry",
      date: t.start,
      placeName: "Place",
      note: "PRIVATE JOURNAL",
      photoUri: "file:///private/photo.jpg",
      createdAt: new Date().toISOString(),
    },
  ];
  const raw = JSON.stringify(
    ai.encodePlanRequest(ai.buildPlanRequest(t)).payload,
  );
  assert.equal(raw.includes("PRIVATE JOURNAL"), false);
  assert.equal(raw.includes("file:///private/photo.jpg"), false);
});

test("wire identifiers do not rewrite user notes or place names that happen to equal a local ID", () => {
  const t = trip();
  t.planning.notes = "p1";
  t.importedPlaces[0].name = "p1";
  const payload = ai.encodePlanRequest(ai.buildPlanRequest(t)).payload;
  assert.equal(payload.conditions.notes, "p1");
  assert.equal(payload.places[0].name, "p1");
  assert.equal(payload.places[0].id, "AFIELD_001");
});

test("unfinished optional flights survive saving without closing usable days or creating airport anchors", () => {
  const t = trip(),
    c = planner.defaultConditions(t);
  c.flights = [
    {
      id: "later",
      kind: "departure",
      date: t.start,
      time: "00:01",
      query: "",
      buffer: 120,
      pending: true,
    },
  ];
  assert.equal(planner.conditionsError(t, c), "");
  const result = planner.savePlanning([t], t.id, c);
  assert.equal(result.ok, true);
  assert.equal(result.trips[0].planning.flights[0].pending, true);
  const base = planner.dayBase(t, c, t.start),
    without = planner.dayBase(t, { ...c, flights: [] }, t.start);
  assert.equal(base.start, without.start);
  assert.equal(base.end, without.end);
  assert.equal(JSON.stringify(base.anchors), JSON.stringify(without.anchors));
});

test("replanning moves only explicitly accepted originals with stable IDs and keeps declined, booked and completed entries", () => {
  const { prepareReplan, applyReplan } = load("src/replanning.ts");
  const t = trip();
  t.days[0].items = [
    {
      id: "missed-a",
      name: "Test Gallery",
      time: "10:00",
      // 꼭 갈 곳 the traveler picks as missed can still be moved (it stays 꼭 갈 곳).
      must: true,
      placeId: "p1",
      customTag: "나만의 태그",
      location: {
        label: "Gallery",
        query: "Gallery Sydney",
        description: "Original address",
      },
    },
    {
      id: "missed-b",
      name: "Test Shop",
      time: "11:00",
      placeId: "p2",
      location: {
        label: "Shop",
        query: "Shop Sydney",
        description: "Original",
      },
    },
    {
      id: "done",
      name: "Visited",
      time: "14:00",
      visitedOn: t.start,
      location: { label: "Visited", query: "Visited Sydney", description: "" },
    },
    {
      id: "fixed",
      name: "Reservation",
      time: "18:00",
      must: true,
      anchorKey: "booking",
      durationMinutes: 60,
    },
  ];
  const before = JSON.stringify(t);
  const work = prepareReplan(
    t,
    t.start,
    ["missed-a", "missed-b"],
    "2027-01-31",
  );
  assert.equal(JSON.stringify(t), before);
  assert.equal(work.trip.days[0].items.length, 2);
  const draft = ai.decodePlan(work.trip, {
    suggestions: [
      {
        type: "ADD",
        placeId: "replan-missed-a",
        date: t.end,
        time: "10:00",
        reason: "nearby",
      },
      {
        type: "ADD",
        placeId: "replan-missed-b",
        date: t.end,
        time: "15:00",
        reason: "nearby",
      },
    ],
  });
  assert.equal(draft.rows.length, 2);
  const proposal = { ...work, draft };
  const r = applyReplan([t], t.id, proposal, [draft.rows[0].id]);
  assert.equal(r.ok, true, r.message);
  const next = r.trips[0];
  assert.equal(
    next.days[0].items.find((e) => e.id === "missed-b").time,
    "11:00",
  );
  assert.equal(
    next.days[0].items.find((e) => e.id === "done").visitedOn,
    t.start,
  );
  assert.equal(next.days[0].items.find((e) => e.id === "fixed").time, "18:00");
  const moved = next.days[1].items.find((e) => e.id === "missed-a");
  assert.equal(moved.customTag, "나만의 태그");
  assert.equal(moved.must, true);
  assert.equal(moved.location.query, "Gallery Sydney");
  assert.equal(next.days.flatMap((d) => d.items).length, 4);
  assert.equal(next.importedPlaces.length, t.importedPlaces.length);
  assert.equal(
    applyReplan([next], t.id, proposal, [draft.rows[0].id]).ok,
    false,
  );
  assert.throws(
    () => prepareReplan(t, t.start, ["done"], "2027-01-31"),
    /보호/,
  );
  assert.throws(
    () => prepareReplan(t, t.start, ["fixed"], "2027-01-31"),
    /보호/,
  );
  assert.throws(
    () => prepareReplan(t, t.end, ["missed-a"], "2027-01-31"),
    /남은 여행 날짜/,
  );
});

test("travel duration text uses hours and minutes without changing numeric planning inputs", () => {
  const { formatMinutes, formatSeconds } = load("src/duration.ts");
  assert.equal(formatMinutes(106), "1시간 46분");
  assert.equal(formatMinutes(60), "1시간");
  assert.equal(formatMinutes(46), "46분");
  assert.equal(formatSeconds(6360), "1시간 46분");
  assert.equal(formatSeconds(3601), "1시간 1분");
  assert.equal(formatMinutes(193), "3시간 13분");
});

function arrivalFixture() {
  const t = trip(),
    c = t.planning;
  c.mode = "driving";
  c.modes = ["driving"];
  c.selectedIds = ["p1"];
  c.mustIds = [];
  c.flights = [
    {
      id: "arrival",
      kind: "arrival",
      date: t.start,
      time: "12:00",
      query: "Sydney Airport",
      buffer: 120,
    },
  ];
  c.stays = [
    {
      id: "hotel",
      name: "Test Hotel",
      query: "Hotel Sydney",
      checkIn: t.start,
      checkOut: t.end,
      inTime: "15:00",
      outTime: "11:00",
    },
  ];
  const query = t.importedPlaces.find((p) => p.id === "p1").query,
    now = new Date().toISOString();
  const facts = {
    provider: "Google Maps",
    retrievedAt: now,
    policyVersion: 3,
    routes: [
      ["Sydney Airport", "Hotel Sydney", 90],
      ["Hotel Sydney", query, 15],
      [query, "Hotel Sydney", 15],
    ].map(([from, to, m]) => ({
      from,
      to,
      mode: "driving",
      durationSeconds: m * 60,
      distanceMeters: 10000,
      retrievedAt: now,
    })),
  };
  return { t, c, facts };
}
test("arrival day accounts for airport preparation and actual airport-hotel travel before hotel-first sightseeing", () => {
  const { t, c, facts } = arrivalFixture();
  const base = planner.dayBase(t, c, t.start, facts);
  assert.equal(base.arrivalContext.hotelFirst, true);
  assert.equal(base.arrivalContext.action, "check_in");
  assert.equal(base.arrivalContext.hotelArrivalMinutes, 16 * 60);
  assert.equal(base.start, 16 * 60 + 30);
  assert.equal(
    base.anchors.find((a) => a.id.startsWith("in-hotel")).time,
    "16:00",
  );
  const payload = ai.buildPlanRequest(t, facts);
  assert.equal(payload.dayConstraints[0].arrivalFlow.airport, "Sydney Airport");
  assert.equal(payload.dayConstraints[0].arrivalFlow.hotelFirst, true);
  const early = ai.decodePlan(
    t,
    {
      suggestions: [
        { type: "ADD", placeId: "p1", date: t.start, time: "15:00" },
      ],
    },
    facts,
  );
  assert.equal(early.rows.length, 0);
  const after = ai.decodePlan(
    t,
    {
      suggestions: [
        { type: "ADD", placeId: "p1", date: t.start, time: "17:30" },
      ],
    },
    facts,
  );
  assert.equal(after.rows.length, 1);
});
test("early hotel arrival does not invent luggage storage; explicit confirmation adds a protected luggage stop", () => {
  const { t, c, facts } = arrivalFixture();
  c.flights[0].time = "06:00";
  facts.routes[0].durationSeconds = 30 * 60;
  let base = planner.dayBase(t, c, t.start, facts);
  assert.equal(base.arrivalContext.hotelFirst, false);
  assert.equal(base.arrivalContext.luggageNeedsConfirmation, true);
  assert.equal(base.hardIssues.length, 0);
  assert.equal(
    base.anchors.some((a) => a.id.startsWith("drop-")),
    false,
  );
  assert.doesNotThrow(() => ai.buildPlanRequest(t, facts));
  c.stays[0].luggageDropConfirmed = true;
  base = planner.dayBase(t, c, t.start, facts);
  assert.equal(base.arrivalContext.action, "luggage_drop");
  assert.equal(
    base.anchors.find((a) => a.id.startsWith("drop-")).time,
    "09:00",
  );
  assert.equal(base.start, 9 * 60);
  c.stays[0].arrivalPreference = "later";
  base = planner.dayBase(t, c, t.start, facts);
  assert.equal(base.arrivalContext.hotelFirst, false);
  assert.equal(
    base.anchors.some((a) => a.id.startsWith("drop-")),
    false,
  );
  assert.equal(
    base.anchors.find((a) => a.id.startsWith("in-hotel")).time,
    "19:30",
  );
});
test("updated arrival timing never duplicates or moves an already accepted hotel anchor", () => {
  const { t, c, facts } = arrivalFixture();
  t.days[0].items = [
    {
      id: "old-hotel",
      name: "체크인 · Test Hotel",
      time: "15:00",
      anchorKey: "in-hotel-" + t.start,
      tag: "stay",
      durationMinutes: 30,
      location: { label: "Hotel", query: "Hotel Sydney", description: "" },
    },
  ];
  const before = JSON.stringify(t.days);
  const base = planner.dayBase(t, c, t.start, facts);
  assert.equal(base.hardIssues.length, 0);
  assert.ok(base.issues.some((x) => x.includes("15:00을 그대로 두었어요")));
  assert.doesNotThrow(() => ai.buildPlanRequest(t, facts));
  assert.equal(
    base.anchors.some((a) => a.id === "in-hotel-" + t.start),
    false,
  );
  assert.equal(JSON.stringify(t.days), before);
});

test("unverified airport-to-hotel transit is disclosed and cannot be applied without explicit acknowledgement", () => {
  const { t, c, facts } = arrivalFixture();
  c.mode = "mixed";
  c.modes = ["walking", "transit"];
  facts.allowUnverifiedTransit = true;
  facts.routes.forEach((r, i) => {
    r.mode = "walking";
    if (i > 0) r.durationSeconds = 600;
  });
  const draft = ai.decodePlan(
    t,
    {
      suggestions: [
        { type: "ADD", placeId: "p1", date: t.start, time: "17:30" },
      ],
    },
    facts,
  );
  assert.equal(draft.rows.length, 1, JSON.stringify(draft.unplaced));
  assert.ok(
    draft.pendingTransfers.some(
      (p) => p.from === "Sydney Airport" && p.to === "Hotel Sydney",
    ),
  );
  t.planDraft = draft;
  assert.equal(planner.applyDraft([t], t.id, [draft.rows[0].id]).ok, false);
  const applied = planner.applyDraft([t], t.id, [draft.rows[0].id], true);
  assert.equal(applied.ok, true, applied.message);
  assert.equal(
    applied.trips[0].days[0].items.find((e) =>
      e.anchorKey?.startsWith("in-hotel"),
    ).needsTransitCheck,
    true,
  );
});
test("a transfer flight blocks preparation and landing but not the days after it", () => {
  const t = trip();
  t.end = "2027-02-05";
  t.days = ["01", "02", "03", "04", "05"].map((d) => ({ date: "2027-02-" + d, items: [] }));
  t.planning.start = "09:00";
  t.planning.end = "20:00";
  const mid = t.days[2].date;
  t.planning.flights = [
    {
      id: "move",
      kind: "transfer",
      date: mid,
      time: "09:20",
      departDate: mid,
      departTime: "09:20",
      arriveDate: mid,
      arriveTime: "12:50",
      fromAirport: "Paris CDG",
      toAirport: "Nice NCE",
      query: "Paris CDG",
      buffer: 120,
    },
  ];
  assert.equal(planner.validConditions(t.planning), true);
  const day = planner.dayBase(t, t.planning, mid);
  assert.equal(day.start, 14 * 60 + 50);
  assert.equal(day.end, 20 * 60);
  assert.deepEqual(
    JSON.parse(JSON.stringify(day.anchors.filter((r) => r.kind === "flight").map((r) => r.name))),
    ["출발 준비 · 09:20 항공편", "도착 · 12:50 항공편"],
  );
  // The day starts at last night's hotel and ends at tonight's, not back at the airport it left.
  const stay = (name, a, b) => ({ id: name, name, query: name + " address", checkIn: t.days[a].date, checkOut: t.days[b].date, inTime: "15:00", outTime: "11:00" });
  const moving = { ...t.planning, stays: [stay("Paris hotel", 0, 2), stay("Nice hotel", 2, 4)] };
  const moveDay = planner.dayBase(t, moving, mid);
  assert.equal(moveDay.startsFrom.name, "Paris hotel");
  assert.equal(moveDay.origin.name, "도착 공항");
  assert.equal(moveDay.destination.name, "Nice hotel");
  assert.equal(planner.dayBase(t, t.planning, mid).destination, undefined);
  const flyHome = { ...moving, flights: [{ ...moving.flights[0], kind: "departure" }] };
  assert.equal(planner.dayBase(t, flyHome, mid).destination.name, "Nice hotel");
  flyHome.stays = flyHome.stays.slice(0, 1);
  assert.equal(planner.dayBase(t, flyHome, mid).destination.name, "출발 공항");
  const overnight = { ...moving, flights: [{ ...moving.flights[0], arriveDate: t.days[3].date }] };
  assert.equal(planner.dayBase(t, overnight, mid).destination.name, "출발 공항");
  // Days after a transfer stay open (only a real departure ends the trip), and before it too.
  assert.equal(planner.dayBase(t, t.planning, t.end).end, 20 * 60);
  assert.equal(planner.dayBase(t, t.planning, t.start).start, 9 * 60);
  // Overnight transfer: the departure day ends before the airport, the next day starts after landing.
  t.planning.flights[0] = { ...t.planning.flights[0], time: "21:00", departTime: "21:00", arriveDate: t.days[3].date, arriveTime: "07:00" };
  assert.equal(planner.dayBase(t, t.planning, mid).end, 19 * 60);
  assert.equal(planner.dayBase(t, t.planning, t.days[3].date).start, 9 * 60);
  t.planning.flights[0].arriveTime = "08:30";
  assert.equal(planner.dayBase(t, t.planning, t.days[3].date).start, 10 * 60 + 30);
});

test("many places are planned in date batches: each request stays small, no place is used twice, leftovers move on", async () => {
  const t = trip();
  const dates = Array.from({ length: 8 }, (_, i) => `2027-02-0${i + 1}`);
  t.end = dates[dates.length - 1];
  t.days = dates.map((date) => ({ date, items: [] }));
  t.importedPlaces = Array.from({ length: 90 }, (_, i) => ({
    ...t.importedPlaces[0],
    id: `v${i}`,
    name: `Venue ${i}`,
    query: `${i} George Street, Sydney`,
  }));
  t.candidates = t.importedPlaces.map((p) => p.id);
  t.planning = planner.defaultConditions(t);
  t.planning.mustIds = ["v89"];
  const sizes = [];
  const progress = [];
  const draft = await ai.generatePlan(
    t,
    undefined,
    async (_url, init) => {
      const body = JSON.parse(init.body);
      sizes.push(body.places.length);
      const days = body.dayConstraints.map((d) => d.date);
      const ids = [...body.places.filter((p) => p.must), ...body.places.filter((p) => !p.must)].map((p) => p.id);
      // Two visits per day; everything else is left for later batches.
      const suggestions = days.flatMap((date, i) =>
        ["10:00", "14:00"].map((time, j) => ids[i * 2 + j] && { type: "ADD", placeId: ids[i * 2 + j], date, time, reason: "test" }).filter(Boolean),
      );
      return { ok: true, json: async () => ({ suggestions }) };
    },
    undefined,
    (p) => progress.push(p),
  );
  assert.ok(sizes.length >= 2, `expected batches, got ${sizes.length}`);
  if (process.env.SHOW) console.log(sizes, draft.rows.length, progress);
  // Each piece offers the AI about three times its day target to choose from, not a fixed set.
  assert.ok(sizes.every((n) => n <= 100), `sizes ${sizes}`);
  const placed = draft.rows.filter((r) => r.kind === "place" || r.placeId).map((r) => r.placeId);
  assert.equal(new Set(placed).size, placed.length);
  assert.ok(placed.length >= 8, `placed ${placed.length}`);
  assert.ok(placed.includes("v89"), "must-go is in the first batch");
  assert.equal(draft.unplaced.length, 90 - placed.length);
  assert.ok(progress[0].total > 1 && progress.at(-1).done === progress.at(-1).total);
  assert.match(draft.issues[0], /나눠/);
});

test("a checkout already in the schedule at another time does not block the Uluru to Melbourne day", () => {
  const { t } = arrivalFixture();
  const [d1, d2] = t.days.map((d) => d.date);
  t.planning = {
    ...t.planning,
    rangeStart: d2,
    rangeEnd: d2,
    start: "08:00",
    end: "23:00",
    buffer: 0,
    stays: [
      { id: "camel", name: "the lost camel", query: "Yulara", checkIn: d1, checkOut: d2, inTime: "15:00", outTime: "10:00" },
    ],
    flights: [
      { id: "jq665", kind: "transfer", date: d2, time: "09:10", departDate: d2, departTime: "09:10", arriveDate: d2, arriveTime: "13:25", fromAirport: "Ayers Rock AYQ", toAirport: "Melbourne MEL", query: "Ayers Rock AYQ", buffer: 120 },
    ],
  };
  t.days[1].items = [
    { id: "out", name: "체크아웃 · the lost camel", time: "06:10", anchorKey: `out-camel-${d2}`, tag: "stay", durationMinutes: 30 },
  ];
  const before = JSON.stringify(t.days);
  const base = planner.dayBase(t, t.planning, d2);
  assert.equal(base.hardIssues.length, 0, base.hardIssues.join());
  assert.ok(base.issues.some((x) => x.includes("06:10을 그대로") && x.includes("06:40")), base.issues.join());
  assert.equal(base.anchors.some((a) => a.id.startsWith("out-camel")), false);
  assert.doesNotThrow(() => ai.buildPlanRequest(t));
  // The day in the new city opens after landing, and nothing already there moves.
  assert.equal(base.start, 15 * 60 + 25);
  assert.equal(JSON.stringify(t.days), before);
  // Deleting the old line brings the checkout back at the new time.
  t.days[1].items = [];
  assert.equal(planner.dayBase(t, t.planning, d2).anchors.find((a) => a.id.startsWith("out-camel")).time, "06:40");
});
