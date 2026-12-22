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
      URL, AbortController, setTimeout, clearTimeout, console,
    },
  );
  cache.set(file, m.exports);
  return m.exports;
}
const { retimeDay, reorderedDays, moveItem } = load("src/dayReorder.ts");
const e = (id, time, extra = {}) => ({ id, time, name: id, ...extra });
const trip = (items, fixed = []) => ({
  id: "t", days: [{ date: "2026-12-19", items }], planning: { fixed },
});
const times = (rows) => rows.map((r) => r.entry.time);
const increasing = (list) => list.every((t, i) => !i || t > list[i - 1]);

test("keeps the dragged order and first/last time; only times change", () => {
  const items = [e("eggs", "12:10"), e("singleO", "12:50"), e("yochi", "13:20"), e("stussy", "14:00"), e("swop", "15:50"), e("carhartt", "16:18")];
  const t = trip(items);
  // Move Yo-Chi to the end.
  const order = moveItem(items, 2, 5);
  const rows = retimeDay(t, "2026-12-19", items, order);
  assert.deepEqual([...rows.map((r) => r.entry.id)], ["eggs", "singleO", "stussy", "swop", "carhartt", "yochi"]);
  assert.equal(rows[0].entry.time, "12:10");
  assert.equal(rows[5].entry.time, "16:18");
  assert.ok(increasing(times(rows)), times(rows).join(" "));
  // Nothing but time changes.
  rows.forEach((r) => {
    const { time, ...rest } = r.entry;
    const { time: _, ...orig } = items.find((i) => i.id === r.entry.id);
    assert.deepEqual({ ...rest }, orig);
  });
});

test("flights and reservations keep their clock time", () => {
  const items = [
    e("a", "09:00"), e("b", "10:00"), e("dinner", "18:00"), e("c", "19:30"), e("flight", "22:00", { anchorKey: "flight-x-2026-12-19" }),
  ];
  const t = trip(items, [{ date: "2026-12-19", time: "18:00", name: "dinner" }]);
  const order = moveItem(items, 3, 0); // c first
  const rows = retimeDay(t, "2026-12-19", items, order);
  assert.deepEqual([...rows.map((r) => r.entry.id)], ["c", "a", "b", "dinner", "flight"]);
  assert.equal(rows.find((r) => r.entry.id === "dinner").entry.time, "18:00");
  assert.equal(rows.find((r) => r.entry.id === "flight").entry.time, "22:00");
  assert.equal(rows[0].entry.time, "09:00");
  assert.ok(increasing(times(rows)));
});

test("a reservation dragged out of time order follows the new order instead", () => {
  const items = [e("lunch", "12:00"), e("a", "13:00"), e("b", "14:00"), e("show", "15:00", { anchorKey: "fixed-s" })];
  const t = trip(items);
  const order = moveItem(items, 3, 0);
  const rows = retimeDay(t, "2026-12-19", items, order);
  assert.deepEqual([...rows.map((r) => r.entry.id)], ["show", "lunch", "a", "b"]);
  assert.ok(increasing(times(rows)), times(rows).join(" "));
});

test("visited stops can be reordered too and the day sorts the same way after saving", () => {
  const items = [e("x", "10:00", { visitedOn: "2026-12-19" }), e("y", "11:00", { visitedOn: "2026-12-19" }), e("z", "12:00")];
  const t = trip(items);
  const days = reorderedDays(t, "2026-12-19", [items[1], items[0], items[2]]);
  const ids = [...days[0].items].sort((a, b) => a.time.localeCompare(b.time)).map((i) => i.id);
  assert.deepEqual(ids, ["y", "x", "z"]);
});

test("same-time stops still come out strictly increasing", () => {
  const items = [e("a", "10:00"), e("b", "10:00"), e("c", "10:00")];
  const rows = retimeDay(trip(items), "2026-12-19", items, [items[2], items[0], items[1]]);
  assert.ok(increasing(times(rows)), times(rows).join(" "));
});

test("deleting a stop without reordering keeps everyone else's time", () => {
  const items = [e("a", "10:00"), e("b", "11:00"), e("c", "12:30"), e("d", "15:00")];
  const rows = retimeDay(trip(items), "2026-12-19", items, [items[0], items[2], items[3]]);
  assert.deepEqual([...times(rows)], ["10:00", "12:30", "15:00"]);
});

test("traveler's manual edit can move and delete locked stops and take off 꼭 가기", () => {
  const edit = load("src/manualEditing.ts");
  const items = [
    e("v", "10:00", { visitedOn: "2026-12-19" }),
    e("m", "12:00", { must: true, placeId: "p-m" }),
    e("f", "18:00", { anchorKey: "flight-1-2026-12-19" }),
  ];
  const t = { ...trip(items), planning: { fixed: [], mustIds: ["p-m"] } };
  // Replanning-style validation still protects them.
  const moved = JSON.parse(JSON.stringify(t.days));
  moved[0].items[0].time = "13:00";
  assert.match(edit.validateEdit(t, moved), /잠긴/);
  assert.equal(edit.validateEdit(t, moved, { free: true }), "");
  // Delete the flight and unmark the must place.
  const days = JSON.parse(JSON.stringify(t.days));
  days[0].items = days[0].items.filter((i) => i.id !== "f");
  delete days[0].items[1].must;
  const removed = new Set(["f"]);
  assert.match(edit.validateEdit(t, days, { free: true }), /빠지거나/);
  assert.equal(edit.validateEdit(t, days, { free: true, removed }), "");
  const r = edit.applyManualEdit([t], "t", days, edit.editSnapshot(t), { free: true, removed });
  assert.equal(r.ok, true, r.message);
  const saved = r.trips[0];
  assert.deepEqual([...saved.days[0].items.map((i) => i.id)], ["v", "m"]);
  assert.equal(saved.days[0].items[1].must, undefined);
  assert.deepEqual([...saved.planning.mustIds], []);
});
