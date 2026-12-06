// Live Replanning acceptance tests (A1–A12 from the 2026-12-06 handoff).
// Fixtures are synthetic Melbourne data, not the user's real itinerary.
process.env.TZ = "Asia/Seoul"; // phone still on Korean time while travelling
const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm"),
  ts = require("typescript");
const cache = new Map();
function load(f) {
  f = path.resolve(f);
  if (cache.has(f)) return cache.get(f);
  const m = { exports: {} };
  cache.set(f, m.exports);
  vm.runInNewContext(
    ts.transpileModule(fs.readFileSync(f, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
    {
      module: m,
      exports: m.exports,
      require: (n) =>
        n.startsWith(".") ? load(path.resolve(path.dirname(f), n + ".ts")) : require(n),
      Date,
      Math,
      Map,
      Set,
      URL,
      Intl,
      JSON,
      // deliberately no fetch: the engine must work fully offline (A8)
    },
    { filename: f },
  );
  return m.exports;
}
const live = load("src/liveReplan.ts");
const time = load("src/localTime.ts");

// 2026-12-20 15:40 in Melbourne (AEDT, UTC+11) = 13:40 in Seoul.
const NOW = Date.UTC(2026, 11, 20, 4, 40);
const loc = (q) => ({ label: q, query: q + " Melbourne", description: "" });
function fixture() {
  return {
    id: "mel",
    name: "Melbourne",
    city: "Melbourne",
    country: "Australia",
    start: "2026-12-19",
    end: "2026-12-24",
    candidates: ["p-book"],
    importedPlaces: [
      {
        id: "p-book",
        name: "Bookshop",
        category: "서점",
        area: "Fitzroy",
        description: "",
        image: "",
        query: "Bookshop",
        sourcePostIds: ["ig1"],
        matchStatus: "confirmed",
      },
    ],
    inspirations: [
      {
        id: "ig1",
        name: "post",
        url: "https://instagram.com/p/x",
        caption: "bookshop",
        owner: "o",
        username: "u",
        collection: "c",
        category: "x",
        candidates: [],
      },
    ],
    journal: [
      {
        id: "j1",
        entryId: "cafe",
        date: "2026-12-20",
        placeName: "Cafe",
        note: "good",
        createdAt: "2026-12-20T03:00:00Z",
      },
    ],
    planning: {
      pace: "balanced",
      mode: "mixed",
      start: "09:00",
      end: "20:00",
      lunch: "12:30",
      dinner: "18:30",
      rest: "16:30",
      buffer: 30,
      selectedIds: [],
      mustIds: [],
      durations: {},
      stays: [],
      flights: [
        {
          id: "f1",
          kind: "departure",
          date: "2026-12-24",
          time: "10:00",
          query: "MEL",
          buffer: 180,
        },
      ],
      fixed: [
        {
          id: "r1",
          name: "Dinner booking",
          date: "2026-12-20",
          time: "17:00",
          duration: 90,
          query: "Restaurant",
        },
      ],
      notes: "",
    },
    replanHistory: [],
    days: [
      {
        date: "2026-12-19",
        items: [
          { id: "y1", time: "10:00", name: "Yesterday museum", location: loc("NGV") },
          { id: "y2", time: "14:00", name: "Yesterday walk", location: loc("Yarra") },
        ],
      },
      {
        date: "2026-12-20",
        items: [
          { id: "market", time: "10:00", name: "Market", location: loc("QVM"), visitedOn: "2026-12-20" },
          { id: "cafe", time: "13:00", name: "Cafe", tag: "cafe", location: loc("Cafe"), visitedOn: "2026-12-20" },
          { id: "book", time: "15:30", name: "Bookshop", placeId: "p-book", location: { ...loc("Bookshop"), placeId: "p-book" } },
          { id: "dinner", time: "17:00", name: "Dinner booking", location: loc("Restaurant") },
          { id: "gallery", time: "18:45", name: "Gallery", tag: "sightseeing", location: loc("Gallery") },
          { id: "dessert", time: "19:30", name: "Dessert", tag: "cafe", location: loc("Dessert") },
        ],
      },
      {
        date: "2026-12-21",
        items: [
          { id: "must", time: "10:00", name: "Must museum", must: true, location: loc("Museum") },
          { id: "lunch21", time: "12:30", name: "점심", anchorKey: "meal-2026-12-21" },
        ],
      },
      { date: "2026-12-22", items: [] },
      {
        date: "2026-12-23",
        items: [{ id: "shop", time: "11:00", name: "Shop", tag: "shopping", location: loc("Shop") }],
      },
      {
        date: "2026-12-24",
        items: [{ id: "fl", time: "10:00", name: "MEL 출발", anchorKey: "flight-f1-2026-12-24", durationMinutes: 120 }],
      },
    ],
  };
}
const other = () => ({ id: "paris", name: "Paris", city: "Paris", start: "", end: "", days: [], candidates: [] });
const clone = (x) => JSON.parse(JSON.stringify(x));
const eq = (a, b, m) => assert.deepStrictEqual(clone(a), clone(b), m);
const all = (trip) => trip.days.flatMap((d) => d.items.map((e) => ({ date: d.date, ...e })));
const find = (trip, id) => all(trip).filter((e) => e.id === id);
const build = (trip, input) => live.buildLiveProposal(trip, { nowMs: NOW, idSeed: "t", ...input });

test("local time: Melbourne 'now' is used even when the phone is on Seoul time", () => {
  const now = time.tripNow(fixture(), NOW);
  assert.equal(now.timeZone, "Australia/Melbourne");
  assert.equal(now.date, "2026-12-20");
  assert.equal(now.time, "15:40");
  assert.equal(now.deviceDiffers, true);
  assert.equal(new Date(NOW).getHours(), 13); // Seoul device clock
});

test("A1: 15:30 bookshop fails → moved to a later day; booking, DONE, yesterday untouched", () => {
  const t = fixture(),
    before = clone(t);
  const p = build(t, { intent: "prefer_later", entryId: "book", date: "2026-12-20" });
  const sel = live.defaultSelection(p);
  assert.equal(sel.length, 1);
  const move = p.changes.find((c) => c.id === sel[0]);
  assert.equal(move.kind, "move");
  assert.ok(move.after.date > "2026-12-20" && move.after.date < "2026-12-24");
  eq(move.before, { date: "2026-12-20", time: "15:30" });
  eq(t, before, "building a proposal never mutates the trip");
  const r = live.applyLiveProposal([t, other()], "mel", p, sel, NOW);
  assert.equal(r.ok, true, r.message);
  const next = r.trips[0];
  const placed = find(next, "book");
  assert.equal(placed.length, 1);
  assert.equal(placed[0].date, move.after.date);
  assert.equal(placed[0].placeId, "p-book");
  for (const id of ["market", "cafe", "dinner", "y1", "y2", "must", "lunch21", "fl"])
    eq(find(next, id), find(before, id), id);
  eq(next.days[0], before.days[0]);
  assert.equal(next.replanHistory.length, 1);
  eq(r.trips[1], other());
});

test("A2: re-optimise rest of today until 18:00; nothing before now changes", () => {
  const t = fixture();
  const p = build(t, { intent: "reoptimize_today", entryId: "book", date: "2026-12-20", todayEnd: "18:00" });
  const ids = new Set(p.changes.filter((c) => c.recommended).map((c) => c.entryId));
  assert.ok(ids.has("book") && ids.has("gallery") && ids.has("dessert"));
  for (const c of p.changes) {
    assert.ok(!["market", "cafe", "dinner"].includes(c.entryId));
    if (c.after) assert.ok(c.after.date > "2026-12-20" || c.after.time >= "15:40");
  }
  assert.ok(p.protectedItems.some((x) => x.entryId === "dinner" && x.reason === "예약"));
  assert.ok(p.protectedItems.some((x) => x.entryId === "market" && x.reason === "다녀온 장소"));
  const r = live.applyLiveProposal([t], "mel", p, live.defaultSelection(p), NOW);
  assert.equal(r.ok, true, r.message);
  const today = r.trips[0].days[1].items.map((e) => e.id);
  eq(today, ["market", "cafe", "dinner"]);
});

test("A2: without an end time, the user's own later stops are kept as planned", () => {
  const p = build(fixture(), { intent: "reoptimize_today", entryId: "book", date: "2026-12-20" });
  eq(p.changes.filter((c) => c.recommended).map((c) => c.entryId), ["book"]);
});

test("A2/A11: after Melbourne midnight 'today' is already the next day even if Seoul is still on the 20th", () => {
  const ms = Date.UTC(2026, 11, 20, 13, 30); // 00:30 on 21st Melbourne, 22:30 on 20th Seoul
  assert.equal(time.tripNow(fixture(), ms).date, "2026-12-21");
  assert.throws(
    () => live.buildLiveProposal(fixture(), { intent: "prefer_later", entryId: "book", date: "2026-12-20", nowMs: ms }),
    /지난 날짜/,
  );
});

test("A3: opening hours / travel time are never claimed as verified; holidays are flagged", () => {
  const p = build(fixture(), { intent: "must_other_day", entryId: "book", date: "2026-12-20" });
  for (const c of p.changes.filter((c) => c.kind === "move")) {
    assert.ok(c.checks.some((k) => /운영시간/.test(k.label) && k.state === "unknown"));
    assert.ok(c.checks.some((k) => /이동 시간/.test(k.label) && k.state === "unknown"));
    assert.ok(!c.checks.some((k) => /영업 중|운영 확인|최적/.test(k.label)));
  }
  const xmas = fixture();
  xmas.end = "2026-12-27";
  xmas.planning.flights = [];
  xmas.days = [
    { date: "2026-12-24", items: [{ id: "a", time: "11:00", name: "Shop", location: loc("Shop") }] },
    { date: "2026-12-25", items: [] },
    { date: "2026-12-26", items: [] },
    { date: "2026-12-27", items: [] },
  ];
  const q = live.buildLiveProposal(xmas, {
    intent: "must_other_day",
    entryId: "a",
    date: "2026-12-24",
    nowMs: Date.UTC(2026, 11, 23, 23, 0),
    idSeed: "x",
  });
  const c25 = q.changes.find((c) => c.after?.date === "2026-12-25");
  assert.ok(c25, "Christmas is still offered as an option");
  assert.ok(c25.checks.some((k) => /크리스마스/.test(k.label) && k.state === "warning"));
  assert.notEqual(live.defaultSelection(q).map((id) => q.changes.find((c) => c.id === id).after.date)[0], "2026-12-25");
});

test("A4: no room → nothing forced in; reason shown; hold is offered but not preselected", () => {
  const t = fixture();
  for (const d of t.days.slice(2, 5))
    d.items = Array.from({ length: 12 }, (_, i) => ({
      id: d.date + i,
      time: `${String(8 + i).padStart(2, "0")}:00`,
      name: "Busy " + i,
      location: loc("Busy" + i),
    }));
  const before = clone(t);
  const p = build(t, { intent: "must_other_day", entryId: "book", date: "2026-12-20" });
  assert.equal(p.changes.filter((c) => c.kind === "move").length, 0);
  assert.equal(p.notPlaced.length, 1);
  assert.match(p.notPlaced[0].reason, /무리하게 넣지 않았어요/);
  const hold = p.changes.find((c) => c.kind === "hold");
  assert.ok(hold && !hold.recommended);
  eq(live.defaultSelection(p), []);
  assert.equal(live.applyLiveProposal([t], "mel", p, [], NOW).ok, false);
  eq(t, before);
});

test("A5: MUST, booking, flight, DONE, journal-linked and past entries cannot be targeted or touched", () => {
  const t = fixture();
  for (const [id, date] of [
    ["must", "2026-12-21"],
    ["dinner", "2026-12-20"],
    ["fl", "2026-12-24"],
    ["market", "2026-12-20"],
    ["cafe", "2026-12-20"],
    ["y1", "2026-12-19"],
  ])
    assert.throws(() => build(t, { intent: "prefer_later", entryId: id, date }), id);
  // A forged proposal that tries to move the booking is refused at apply time.
  const p = build(t, { intent: "prefer_later", entryId: "book", date: "2026-12-20" });
  const forged = clone(p);
  forged.changes[0].entryId = "dinner";
  forged.changes[0].before = { date: "2026-12-20", time: "17:00" };
  const r = live.applyLiveProposal([t], "mel", forged, [forged.changes[0].id], NOW);
  assert.equal(r.ok, false);
  assert.match(r.message, /예약/);
});

test("A6: apply only the selected change; cancel leaves the trip byte-identical", () => {
  const t = fixture(),
    before = JSON.stringify(t);
  const p = build(t, { intent: "reoptimize_today", entryId: "book", date: "2026-12-20", todayEnd: "18:00" });
  assert.equal(JSON.stringify(t), before, "cancel = never calling apply");
  const only = p.changes.find((c) => c.entryId === "book" && c.recommended).id;
  const r = live.applyLiveProposal([t], "mel", p, [only], NOW);
  assert.equal(r.ok, true, r.message);
  const next = r.trips[0];
  assert.equal(find(next, "gallery")[0].date, "2026-12-20");
  assert.equal(find(next, "gallery")[0].time, "18:45");
  assert.equal(find(next, "dessert")[0].time, "19:30");
  const changed = all(next).filter((e) => JSON.stringify(e) !== JSON.stringify(all(JSON.parse(before)).find((o) => o.id === e.id)));
  eq(changed.map((e) => e.id), ["book"]);
});

test("A7: survives restart, undo restores exactly, stale or repeated proposals are refused", () => {
  const t = fixture(),
    original = clone(t);
  const p = build(t, { intent: "prefer_later", entryId: "book", date: "2026-12-20" });
  const r = live.applyLiveProposal([t], "mel", p, live.defaultSelection(p), NOW);
  assert.equal(r.ok, true);
  const restarted = JSON.parse(JSON.stringify(r.trips)); // AsyncStorage round-trip
  assert.equal(live.canUndoLive(restarted[0]), true);
  assert.equal(live.applyLiveProposal(restarted, "mel", p, live.defaultSelection(p), NOW).ok, false, "idempotent");
  const u = live.undoLive(restarted, "mel");
  assert.equal(u.ok, true);
  eq(u.trips[0].days, original.days);
  eq(u.trips[0].replanHistory, original.replanHistory);
  eq(live.liveState(u.trips[0]).held, []);
  assert.equal(live.canUndoLive(u.trips[0]), false);
  // Undo is refused once something else changed afterwards.
  const r2 = live.applyLiveProposal([clone(t)], "mel", p, live.defaultSelection(p), NOW);
  const edited = clone(r2.trips);
  edited[0].days[4].items.push({ id: "new", time: "16:00", name: "New", location: loc("New") });
  assert.equal(live.canUndoLive(edited[0]), false);
  assert.equal(live.undoLive(edited, "mel").ok, false);
  // Stale: trip changed between proposal and approval.
  const stale = clone(t);
  stale.days[3].items.push({ id: "x", time: "09:00", name: "X", location: loc("X") });
  assert.match(live.applyLiveProposal([stale], "mel", p, live.defaultSelection(p), NOW).message, /오래된 제안/);
  // Expired: the proposed slot time already passed.
  const q = build(t, { intent: "reoptimize_today", entryId: "book", date: "2026-12-20", todayEnd: "20:00" });
  const todayMove = q.changes.find((c) => c.after?.date === "2026-12-20");
  if (todayMove) {
    const late = Date.UTC(2026, 11, 20, 9, 0); // 20:00 Melbourne
    assert.equal(live.applyLiveProposal([t], "mel", q, [todayMove.id, ...todayMove.dependsOn.map((d) => q.changes.find((c) => c.entryId === d && c.recommended).id)], late).ok, false);
  }
});

test("A8: offline engine (no fetch in scope) and malformed bookkeeping never block reading", () => {
  const t = fixture();
  t.liveReplan = { held: [{ broken: true }, null], log: "x", undo: { nope: 1 } };
  const s = live.liveState(t);
  eq(s.held, []);
  assert.equal(s.undo, undefined);
  const p = build(t, { intent: "prefer_later", entryId: "book", date: "2026-12-20" });
  assert.ok(p.changes.length);
  const legacy = fixture();
  delete legacy.liveReplan;
  delete legacy.timeZone;
  assert.equal(time.tripNow(legacy, NOW).source, "inferred");
});

test("A9: overlapping slot, same place twice, two options for one place are rejected", () => {
  const t = fixture();
  const p = build(t, { intent: "must_other_day", entryId: "book", date: "2026-12-20" });
  const opts = p.changes.filter((c) => c.entryId === "book" && c.kind === "move");
  assert.ok(opts.length >= 2);
  assert.match(live.applyLiveProposal([t], "mel", p, opts.slice(0, 2).map((c) => c.id), NOW).message, /하나의 변경/);
  const overlap = clone(p);
  overlap.changes[0].after = { date: "2026-12-21", time: "10:30" }; // over MUST museum
  assert.match(live.applyLiveProposal([t], "mel", overlap, [overlap.changes[0].id], NOW).message, /겹쳐요/);
  const dup = fixture();
  dup.days[4].items.push({ id: "book2", time: "16:00", name: "Bookshop again", placeId: "p-book" });
  const pd = build(dup, { intent: "prefer_later", entryId: "book", date: "2026-12-20" });
  const forced = clone(pd);
  forced.changes[0].after = { date: "2026-12-23", time: "14:00" };
  assert.match(live.applyLiveProposal([dup], "mel", forced, [forced.changes[0].id], NOW).message, /같은 장소/);
});

test("A10: drop only affects this trip's schedule; sources, candidates, other trips intact; restorable", () => {
  const t = fixture(),
    before = clone(t);
  const p = build(t, { intent: "drop", entryId: "book", date: "2026-12-20" });
  const r = live.applyLiveProposal([t, other()], "mel", p, live.defaultSelection(p), NOW);
  assert.equal(r.ok, true);
  const next = r.trips[0];
  assert.equal(find(next, "book").length, 0);
  const held = live.liveState(next).held;
  assert.equal(held.length, 1);
  assert.equal(held[0].status, "DROPPED");
  eq(held[0].entry, before.days[1].items[2]);
  eq(next.inspirations, before.inspirations);
  eq(next.importedPlaces, before.importedPlaces);
  eq(next.candidates, before.candidates);
  eq(next.journal, before.journal);
  eq(r.trips[1], other());
  // Re-place a dropped place later from the held list.
  const again = live.buildLiveProposal(next, { intent: "prefer_later", entryId: "book", nowMs: NOW, idSeed: "r" });
  const r2 = live.applyLiveProposal(r.trips, "mel", again, live.defaultSelection(again), NOW);
  assert.equal(r2.ok, true, r2.message);
  assert.equal(find(r2.trips[0], "book").length, 1);
  assert.equal(live.liveState(r2.trips[0]).held.length, 0);
});

test("A11: last usable day, undated trip, departure day, DST boundaries", () => {
  const t = fixture();
  const p = build(t, { intent: "prefer_later", entryId: "shop", date: "2026-12-23", nowMs: Date.UTC(2026, 11, 22, 22, 0) });
  assert.equal(p.changes.filter((c) => c.kind === "move").length, 0, "no slot on departure morning");
  assert.equal(p.notPlaced.length, 1);
  assert.throws(() => build({ ...t, days: [], start: "", end: "" }, { intent: "drop", entryId: "book", date: "2026-12-20" }), /날짜/);
  // AEDT → AEST (2026-04-05 03:00 → 02:00)
  assert.equal(time.wallClock(Date.UTC(2026, 3, 4, 15, 59), "Australia/Melbourne").time, "02:59");
  assert.equal(time.wallClock(Date.UTC(2026, 3, 4, 16, 30), "Australia/Melbourne").time, "02:30");
  // AEST → AEDT (2026-10-04 02:00 → 03:00)
  assert.equal(time.wallClock(Date.UTC(2026, 9, 3, 16, 0), "Australia/Melbourne").time, "03:00");
  // explicit zone wins over inference; invalid zone falls back safely
  assert.equal(time.tripNow({ ...t, timeZone: "Asia/Shanghai" }, NOW).time, "12:40");
  assert.equal(time.tripNow({ ...t, timeZone: "Not/AZone" }, NOW).timeZone, "Australia/Melbourne");
  // 60-day trip stays fast
  const long = fixture();
  long.end = "2027-02-17";
  long.planning.flights = [];
  for (let i = 0; i < 55; i++) {
    const d = new Date(Date.UTC(2026, 11, 24 + i)).toISOString().slice(0, 10);
    if (!long.days.some((x) => x.date === d)) long.days.push({ date: d, items: [] });
  }
  const t0 = Date.now();
  build(long, { intent: "must_other_day", entryId: "book", date: "2026-12-20" });
  assert.ok(Date.now() - t0 < 500);
});

test("A12: proposal exposes before→after, reason, check states, protected items; selection rules", () => {
  const t = fixture();
  const p = build(t, { intent: "reoptimize_today", entryId: "book", date: "2026-12-20", todayEnd: "18:00" });
  for (const c of p.changes) {
    assert.ok(c.reason.length > 5);
    assert.ok(c.checks.length >= 1);
    if (c.kind === "move") assert.ok(c.before && c.after);
  }
  assert.ok(p.protectedItems.length >= 4);
  assert.equal(p.now.time, "15:40");
  // group exclusivity in toggles
  const q = build(t, { intent: "must_other_day", entryId: "book", date: "2026-12-20" });
  const [a, b] = q.changes.filter((c) => c.entryId === "book");
  let sel = live.defaultSelection(q);
  eq(sel, [a.id]);
  sel = live.toggleChange(q, sel, b.id);
  eq(sel, [b.id]);
});
