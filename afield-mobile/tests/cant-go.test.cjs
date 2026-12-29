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
const { cantGoOptions, canFallThrough } = load("src/cantGo.ts");
const { skipStop, unskipStop, addMissed, undoAddMissed, skippedToWish, removeSkipped, skippedStops, dayRows, rowId, placeMissed, canSkip } = load("src/skipped.ts");
const { applyChatDays, editSnapshot } = load("src/manualEditing.ts");
const { validMoveHistory } = load("src/replanning.ts");
const { defaultConditions } = load("src/planner.ts");
/** The day as shown, with an empty meal where a string is given. */
const shown = (t, day, slots = {}) =>
  dayRows(day.items.flatMap((e) => [...(slots[e.id] ? [{ type: "slot", meal: slots[e.id], skipped: false }] : []), { type: "item", entry: e }]), skippedStops(t, day.date));
const ids = (rows) => plain(rows.map(rowId));
const plain = (x) => JSON.parse(JSON.stringify(x));
const D1 = "2027-02-01", D2 = "2027-02-02", D3 = "2027-02-03";
const address = (id) => `${id} George St, Sydney NSW 2000, Australia`;
const place = (id, over = {}) => ({
  id, name: id, query: address(id), address: address(id), category: "관광", area: "Sydney", description: "", image: "",
  sourcePostIds: [], matchStatus: "confirmed", ...over,
});
const stop = (id, time, over = {}) => ({
  id: `e-${id}`, name: id, time, placeId: id, location: { label: id, query: address(id), description: "", placeId: id }, ...over,
});
function tripOf(over = {}) {
  const importedPlaces = ["Museum A", "Beach B", "Tower C", "Garden D", "Near Park", "Far Park", "Near Bistro", "Garden E"].map((n) => place(n));
  importedPlaces[6].category = "레스토랑";
  const t = {
    id: "t", name: "T", city: "Sydney", country: "Australia", start: D1, end: D3, inspirations: [],
    importedPlaces, candidates: importedPlaces.map((p) => p.id),
    days: [
      { date: D1, items: [stop("Museum A", "10:00"), stop("Beach B", "13:30"), stop("Tower C", "15:00"), stop("Garden D", "16:00")] },
      { date: D2, items: [] },
      { date: D3, items: [stop("Garden E", "11:00")] },
    ],
    ...over,
  };
  t.planning = { ...defaultConditions(t), start: "09:00", end: "21:00" };
  return t;
}
const points = { "Museum A": 0, "Beach B": 0.01, "Tower C": 0.02, "Garden D": 0.03, "Near Park": 0.012, "Far Park": 0.5, "Near Bistro": 0.011, "Garden E": 0.015 };
const where = (q) => {
  const id = Object.keys(points).find((k) => address(k) === q);
  return id ? { lat: -33.8, lng: 151.2 + points[id] } : undefined;
};
const run = (t, id = "e-Beach B", w = where) => cantGoOptions(t, D1, id, w, D1, 1);
const save = (t, o) => applyChatDays([t], "t", o.days, editSnapshot(t), o.returned, o.moved);

test("a nearby saved sight stands in; far places and restaurants do not", () => {
  const swaps = run(tripOf()).filter((o) => o.kind === "swap");
  assert.deepEqual(plain(swaps.map((o) => o.place.name)), ["Near Park"]);
  assert.match(swaps[0].detail, /직선/);
});

test("swapping keeps the spot, sends the lost stop back, and the summary says exactly that", () => {
  const t = tripOf({ candidates: ["Near Park"] });
  const o = run(t)[0];
  assert.deepEqual(plain(o.summary), { out: ["Beach B · 가고 싶은 곳에 남겨 둬요"], in: ["Near Park · 점심"], change: [] });
  const r = save(t, o);
  assert.equal(r.ok, true);
  const after = r.trips[0];
  assert.deepEqual(plain(after.days[0].items.map((e) => [e.name, e.time])), [["Museum A", "10:00"], ["Near Park", "13:30"], ["Tower C", "15:00"], ["Garden D", "16:00"]]);
  assert.ok(after.candidates.includes("Beach B"));
  assert.deepEqual(plain(after.days.slice(1)), plain(t.days.slice(1)));
});

test("looking at the options changes nothing in the trip", () => {
  const t = tripOf(), before = JSON.stringify(t);
  run(t);
  assert.equal(JSON.stringify(t), before);
});

test("dropping pulls the later stops forward, but never past a booking", () => {
  const t = tripOf();
  const o = run(t).at(-1);
  assert.deepEqual(plain(o.days[0].items.map((e) => e.time)), ["10:00", "13:30", "14:30"]);
  assert.deepEqual(plain(o.summary.change), ["뒤 일정 2곳 · 1시간 30분 앞당김"]);
  t.planning.fixed = [{ id: "f", date: D1, time: "15:00", name: "Tower C", query: address("Tower C"), duration: 60 }];
  const booked = run(t).at(-1);
  assert.deepEqual(plain(booked.days[0].items.map((e) => e.time)), ["10:00", "15:00", "16:00"]);
  assert.deepEqual(plain(booked.summary.change), []);
});

test("moving picks a later day of the same city near its stops and is written to the history", () => {
  const t = tripOf();
  const o = run(t).find((x) => x.kind === "move");
  assert.equal(o.id, `move:${D3}`);
  assert.equal(o.returned.length, 0);
  const r = save(t, o).trips[0];
  assert.ok(r.days[2].items.some((e) => e.id === "e-Beach B"));
  assert.ok(!r.days[0].items.some((e) => e.id === "e-Beach B"));
  assert.equal(r.replanHistory.length, 1);
  assert.ok(validMoveHistory(r.replanHistory[0]));
});

test("another city's day is never offered", () => {
  const t = tripOf({ segments: [
    { id: "a", city: "Sydney", start: D1, end: D1 },
    { id: "b", city: "Melbourne", start: D2, end: D3 },
  ] });
  assert.equal(run(t).some((o) => o.kind === "move"), false);
});

test("a lost meal is replaced by somewhere to eat, or leaves its slot open", () => {
  const t = tripOf();
  t.importedPlaces.push(place("Lunch Place", { category: "레스토랑" }));
  t.days[0].items[1] = stop("Lunch Place", "13:00", { tag: "meal" });
  const list = run(t, "e-Lunch Place", (q) => (q === address("Lunch Place") ? { lat: -33.8, lng: 151.21 } : where(q)));
  assert.deepEqual(plain(list.filter((o) => o.kind === "swap").map((o) => o.place.name)), ["Near Bistro"]);
  const drop = list.at(-1);
  assert.equal(drop.title, "이 일정만 빼기");
  assert.deepEqual(plain(drop.days[0].items.map((e) => e.time)), ["10:00", "15:00", "16:00"]);
});

test("a booking can be swapped or dropped but its day is not changed", () => {
  const t = tripOf();
  t.planning.fixed = [{ id: "f", date: D1, time: "13:30", name: "Beach B", query: address("Beach B"), duration: 60 }];
  assert.deepEqual([...new Set(plain(run(t).map((o) => o.kind)))], ["swap", "drop"]);
});

test("without coordinates no distance is claimed", () => {
  const swaps = run(tripOf(), "e-Beach B", () => undefined).filter((o) => o.kind === "swap");
  assert.ok(swaps.length);
  assert.ok(swaps.every((o) => /거리 미확인/.test(o.detail) && !/직선/.test(o.detail)));
});

test("past, done, flight and hotel stops are not offered", () => {
  const t = tripOf();
  assert.equal(canFallThrough(t, D1, t.days[0].items[0], D2), false);
  assert.equal(canFallThrough(t, D1, { ...t.days[0].items[0], visitedOn: D1 }, D1), false);
  assert.equal(canFallThrough(t, D1, { id: "x", name: "도착", time: "09:00", anchorKey: "flight-1-" + D1, tag: "transport" }, D1), false);
  assert.equal(canFallThrough(t, D1, { id: "y", name: "Hotel", time: "15:00", anchorKey: "in-1", tag: "stay" }, D1), false);
});

test("something done at the hotel can be skipped; checking in, the hotel itself and flights cannot", () => {
  const t = tripOf();
  t.planning.stays = [{ id: "s", name: "Hotel Windsor", query: "1 Spring St", start: D1, end: D3 }];
  const e = (name, over = {}) => ({ id: "h", name, time: "08:00", ...over });
  const at = { location: { label: "호텔", query: "1 Spring St", description: "" } };
  assert.equal(canFallThrough(t, D1, e("호텔 헬스장 요가", at), D1), true);
  assert.equal(canFallThrough(t, D1, e("호텔 헬스장 요가"), D1), true);
  assert.equal(canFallThrough(t, D1, e("호텔에서 샤워·외출 준비", { tag: "stay" }), D1), true);
  for (const name of ["호텔 체크인", "숙소 체크아웃", "Hotel Windsor"]) assert.equal(canFallThrough(t, D1, e(name, { tag: "stay" }), D1), false, name);
});

test("skipping takes off only that stop, keeps every time, and keeps places but not hotel chores", () => {
  const t = tripOf();
  const yoga = { id: "yoga", name: "호텔 헬스장 요가", time: "08:00" };
  t.days[0].items.unshift(yoga);
  const chore = skipStop(t, D1, "yoga", D1);
  assert.deepEqual(plain(chore.days[0].items), plain(t.days[0].items.slice(1)));
  assert.deepEqual(plain(chore.skipped.map((x) => x.entry)), [yoga]);
  assert.deepEqual(plain(cantGoOptions(t, D1, "yoga", where, D1, 1).at(-1).summary.out), ["호텔 헬스장 요가"]);
  const sight = skipStop(t, D1, "e-Beach B", D1);
  assert.deepEqual(plain(sight.days[0].items.map((e) => e.time)), ["08:00", "10:00", "15:00", "16:00"]);
  assert.deepEqual(plain(sight.skipped.map((x) => [x.date, x.entry.id, x.next])), [[D1, "e-Beach B", "e-Tower C"]]);
});

test("a skipped stop stays on its day as 못 간 곳, out of 가고 싶은 곳 and the next plan, and comes back exactly", () => {
  const t = tripOf();
  t.planning.selectedIds = ["Beach B", "Tower C"];
  t.planning.mustIds = ["Beach B"];
  const before = plain(t);
  const off = skipStop(t, D1, "e-Beach B", D1);
  assert.deepEqual(plain(t), before);
  assert.ok(!off.candidates.includes("Beach B"));
  assert.deepEqual(plain([off.planning.selectedIds, off.planning.mustIds]), [["Tower C"], []]);
  assert.ok(off.days.every((d) => d.items.every((e) => e.id !== "e-Beach B")));
  assert.deepEqual(ids(shown(off, off.days[0])), ["e-Museum A", "missed:e-Beach B", "e-Tower C", "e-Garden D"]);
  const back = plain(unskipStop(off, D1, "e-Beach B"));
  assert.deepEqual(back.days, before.days);
  assert.deepEqual(back.candidates, before.candidates);
  assert.deepEqual(back.planning.mustIds, before.planning.mustIds);
  assert.deepEqual(back.skipped, []);
  assert.equal(unskipStop(off, D1, "e-Beach B", true).days[0].items[1].visitedOn, D1);
  assert.ok(skippedToWish(off, D1, "e-Beach B").candidates.includes("Beach B"));
  assert.ok(!removeSkipped(off, D1, "e-Beach B").candidates.includes("Beach B"));
});

test("two in a row keep their order, and a place planned for another day stays in 가고 싶은 곳", () => {
  const t = tripOf();
  t.days[2].items.push(stop("Tower C", "14:00", { id: "again" }));
  let off = skipStop(t, D1, "e-Beach B", D1);
  off = skipStop(off, D1, "e-Tower C", D1);
  assert.ok(off.candidates.includes("Tower C"));
  assert.deepEqual(ids(shown(off, off.days[0])), ["e-Museum A", "missed:e-Beach B", "missed:e-Tower C", "e-Garden D"]);
});

test("a booking is kept as 못 간 곳 and returns with its booking; future and done stops cannot be skipped", () => {
  const t = tripOf();
  t.planning.fixed = [{ id: "f", date: D1, time: "13:30", name: "Beach B", duration: 60 }];
  const off = skipStop(t, D1, "e-Beach B", D1);
  assert.deepEqual(plain(off.planning.fixed), []);
  assert.deepEqual(plain(unskipStop(off, D1, "e-Beach B").planning.fixed), plain(t.planning.fixed));
  assert.equal(skipStop(t, D3, "e-Garden E", D1), undefined);
  assert.equal(canSkip(t, D1, { ...t.days[0].items[0], visitedOn: D1 }, D1), false);
});

test("a missed place can be written down on a past day without changing that day's plan", () => {
  const t = tripOf();
  const items = [...t.days[0].items];
  items.splice(1, 0, stop("Near Park", "11:00"));
  const off = addMissed(t, D1, { ...t.days[0], items }, "e-Near Park");
  assert.equal(off.days, t.days);
  assert.ok(!off.candidates.includes("Near Park"));
  assert.deepEqual(ids(shown(off, off.days[0])).slice(0, 3), ["e-Museum A", "missed:e-Near Park", "e-Beach B"]);
  const undone = undoAddMissed(off, D1, "e-Near Park");
  assert.deepEqual(plain([undone.days, undone.candidates]), plain([t.days, t.candidates]));
});

test("a 못 간 곳 stays where it was dragged, takes the time of day there, and goes back into the plan at that spot", () => {
  const off = skipStop(tripOf(), D1, "e-Beach B", D1);
  const slots = { "e-Garden D": "저녁" };
  const drag = (t, to, movedId = "e-Beach B") => {
    const rows = [...shown(t, t.days[0], slots)];
    const [row] = rows.splice(rows.findIndex((x) => rowId(x) === `missed:${movedId}`), 1);
    rows.splice(to, 0, row);
    return [placeMissed(t, D1, rows, movedId), ids(rows)];
  };
  for (let to = 0; to < 5; to++) {
    const [moved, want] = drag(off, to);
    assert.equal(moved.days, off.days);
    assert.deepEqual(ids(shown(moved, moved.days[0], slots)), want);
  }
  const [top] = drag(off, 0);
  assert.equal(top.skipped[0].entry.time, "09:30");
  assert.deepEqual(plain(unskipStop(top, D1, "e-Beach B").days[0].items.map((e) => e.id)), ["e-Beach B", "e-Museum A", "e-Tower C", "e-Garden D"]);
  const [last] = drag(off, 4);
  assert.equal(last.skipped[0].entry.time, "16:30");
  // A stop added later in the day goes under it; the empty meal it was next to may be gone.
  const later = { ...last, days: last.days.map((d) => (d.date === D1 ? { ...d, items: [...d.items, stop("Garden E", "20:00", { id: "new" })] } : d)) };
  assert.deepEqual(ids(shown(later, later.days[0])).slice(-2), ["missed:e-Beach B", "new"]);
  const [slot] = drag(off, 2);
  assert.deepEqual(ids(shown(slot, slot.days[0])), ["e-Museum A", "e-Tower C", "missed:e-Beach B", "e-Garden D"]);
});

test("two 못 간 곳 can swap places, a booking keeps its clock, and an outdated picture is refused", () => {
  const t = tripOf();
  t.planning.fixed = [{ id: "f", date: D1, time: "13:30", name: "Beach B", duration: 60 }];
  let off = skipStop(skipStop(t, D1, "e-Beach B", D1), D1, "e-Tower C", D1);
  const rows = [...shown(off, off.days[0])];
  const swapped = [rows[0], rows[2], rows[1], rows[3]];
  const moved = placeMissed(off, D1, swapped, "e-Beach B");
  assert.deepEqual(ids(shown(moved, moved.days[0])), ids(swapped));
  assert.equal(moved.skipped.find((x) => x.entry.id === "e-Beach B").entry.time, "13:30");
  assert.equal(placeMissed(off, D1, rows.slice(0, 2)), undefined);
  // Nothing else on the day: they can still be ordered.
  const alone = { ...off, days: off.days.map((d) => ({ ...d, items: [] })) };
  const flipped = placeMissed(alone, D1, [...shown(alone, alone.days[0])].reverse(), "e-Beach B");
  assert.deepEqual(ids(shown(flipped, flipped.days[0])), ["missed:e-Tower C", "missed:e-Beach B"]);
});

test("damaged 못 간 곳 are ignored", () => {
  assert.equal(skippedStops({ ...tripOf(), skipped: "x" }).length, 0);
  assert.equal(skippedStops({ ...tripOf(), skipped: [null, {}, { date: D1, entry: {} }] }).length, 0);
});

test("못 간 곳 are never counted as visits, shown to companions or put on the map; the journal lists them", () => {
  const off = skipStop(tripOf(), D1, "e-Beach B", D1);
  const { dayVisits } = load("src/visits.ts");
  const v = dayVisits(off, off.days[0]);
  assert.ok(!JSON.stringify([v.places, v.done]).includes("Beach B"));
  const { diaryDays } = load("src/journalDiary.ts");
  const diary = diaryDays(off);
  assert.deepEqual(plain(diary.map((d) => [d.date, d.missed, d.visited, d.stops.length])), [[D1, ["Beach B"], 0, 0]]);
});
