const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm"),
  ts = require("typescript");
const root = path.resolve(__dirname, "..");
const cache = new Map();
function load(file) {
  const full = path.resolve(root, file);
  if (cache.has(full)) return cache.get(full).exports;
  const module = { exports: {} };
  cache.set(full, module);
  const local = (request) => {
    if (!request.startsWith(".")) return require(request);
    const base = path.resolve(path.dirname(full), request);
    return load([base, base + ".ts", base + ".tsx"].find((f) => fs.existsSync(f) && fs.statSync(f).isFile()));
  };
  const output = ts.transpileModule(fs.readFileSync(full, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  vm.runInThisContext(`(function(require, module, exports) {${output}\n})`, { filename: full })(local, module, module.exports);
  return module.exports;
}
const { spotsFor, readPick, insertStop, moveStop, shownWhen, defaultWhen, stopBefore } = load("src/moveDay.ts");
const { validateEdit } = load("src/manualEditing.ts");

const D = "2026-12-24";
const stop = (id, time, tag = "sight", extra = {}) => ({ id, time, name: id, tag, placeId: "p-" + id, ...extra });
const trip = (items, extra = {}) => ({
  id: "t", city: "Melbourne", country: "Australia", start: D, end: D, candidates: [], importedPlaces: [],
  days: [{ date: D, items, ...extra }],
});
const fresh = (tag = "sight") => ({ id: "new", time: "12:00", name: "새 곳", tag });
const ids = (days) => days[0].items.map((e) => e.id);
const sorted = (days) => days[0].items.every((e, i, a) => !i || a[i - 1].time < e.time);

test("every place offered reads as the part that was picked, in the order that was picked", () => {
  const t = trip([stop("a", "09:30"), stop("lunch", "12:30", "meal"), stop("b", "14:00"), stop("c", "16:00"), stop("dinner", "18:30", "meal"), stop("bar", "21:00")]);
  assert.deepEqual(spotsFor(t, D, fresh(), "오전").map((s) => s.after), ["", "a"]);
  assert.deepEqual(spotsFor(t, D, fresh(), "오후").map((s) => s.after), ["lunch", "b", "c"]);
  assert.deepEqual(spotsFor(t, D, fresh(), "밤").map((s) => s.after), ["dinner", "bar"]);
  assert.deepEqual(spotsFor(t, D, fresh(), "오후").map((s) => `${s.number} ${s.text}`), ["3번째 ‘lunch’ 다음", "4번째 ‘b’ 다음", "5번째 ‘c’ 다음"]);
  for (const when of ["오전", "오후", "밤"])
    for (const s of spotsFor(t, D, fresh(), when)) {
      const days = insertStop(t, D, fresh(), { when, after: s.after });
      const now = { ...t, days };
      assert.equal(ids(days)[ids(days).indexOf("new") - 1] || "", s.after);
      assert.ok(sorted(days));
      assert.equal(shownWhen(now, D, days[0].items.find((e) => e.id === "new")), when);
      // Nobody else moved.
      for (const e of t.days[0].items) assert.equal(days[0].items.find((x) => x.id === e.id).time, e.time);
    }
});

test("no minute left between two stops: later ones are nudged, a booking never is", () => {
  const items = [stop("a", "14:00"), stop("b", "14:01"), stop("c", "14:02"), stop("d", "16:00")];
  const days = insertStop(trip(items), D, fresh(), { when: "오후", after: "a" });
  assert.deepEqual(ids(days), ["a", "new", "b", "c", "d"]);
  assert.ok(sorted(days));
  assert.equal(days[0].items[4].time, "16:00");
  const booked = trip([stop("a", "14:00"), stop("b", "14:01", "sight", { anchorKey: "fixed-1" })]);
  assert.ok(!spotsFor(booked, D, fresh(), "오후").some((s) => s.after === "a"));
  assert.ok(spotsFor(booked, D, fresh(), "오후").some((s) => s.after === "b"));
});

test("stops that share one time still give a clear order", () => {
  const days = insertStop(trip([stop("a", "15:00"), stop("b", "15:00")]), D, fresh(), { when: "오후", after: "a" });
  assert.deepEqual(ids(days), ["a", "new", "b"]);
  assert.ok(sorted(days));
});

test("moving inside the same part changes only the order, and says so", () => {
  const t = trip([stop("a", "14:00"), stop("b", "15:00"), stop("c", "16:00")]);
  assert.equal(stopBefore(t, D, "c"), "b");
  const r = moveStop(t, "c", D, "오후", "a");
  assert.deepEqual(ids(r.days), ["a", "c", "b"]);
  assert.equal(r.message, "12월 24일 (목) 오후, ‘a’ 다음으로 옮겼어요.");
  // Where it already is reads as the current pick.
  assert.equal(readPick(t, D, t.days[0].items[2], { when: "오후", after: "b" }).spot.after, "b");
});

test("meals: a free slot is filled, a taken one turns into the stretch after it, and meals stay in order", () => {
  const t = trip([stop("a", "09:30"), stop("lunch", "12:30", "meal"), stop("b", "15:00")]);
  const eat = fresh("meal");
  const dinner = insertStop(t, D, eat, { when: "저녁" });
  assert.equal(shownWhen({ ...t, days: dinner }, D, dinner[0].items.find((e) => e.id === "new")), "저녁");
  assert.ok(ids(dinner).indexOf("new") > ids(dinner).indexOf("lunch"));
  const r = readPick(t, D, eat, { when: "점심" });
  assert.equal(r.taken.id, "lunch");
  assert.equal(r.when, "오후");
  assert.ok(spotsFor(t, D, eat, "아침").every((s) => s.after === "" || s.after === "a"));
  // A place that is not for eating has no meals to pick.
  assert.deepEqual(readPick(t, D, fresh(), { when: "저녁" }).choices, ["오전", "오후", "밤"]);
  assert.equal(readPick(t, D, fresh(), { when: "저녁" }).when, "밤");
});

test("a new stop starts after the last one, today not before now, and never after the plane by itself", () => {
  const t = trip([stop("a", "09:30"), stop("b", "15:00")]);
  assert.equal(defaultWhen(t, D, new Date(2026, 11, 20, 9), "2026-12-20"), "오후");
  assert.equal(defaultWhen(t, D, new Date(2026, 11, 24, 20), D), "밤");
  assert.equal(defaultWhen(trip([]), D, new Date(2026, 11, 20, 9), "2026-12-20"), "오전");
  assert.equal(readPick(t, D, fresh(), { when: "오후" }).spot.after, "b");
  const fly = {
    ...trip([stop("a", "13:00"), stop("f", "16:00", "transport", { anchorKey: `flight-x-${D}`, name: "출발" })]),
    planning: { fixed: [], flights: [{ id: "x", kind: "departure", date: D, time: "18:00" }], mustIds: [] },
  };
  assert.equal(readPick(fly, D, fresh(), { when: "오후" }).spot.after, "a");
  assert.ok(insertStop(trip([]), D, fresh(), { when: "밤" }));
});

test("edits by hand may sit close together and change meals, but not double a time or a place", () => {
  const t = trip([stop("a", "09:30"), stop("b", "15:00", "meal")]);
  const r = moveStop(t, "b", D, "저녁");
  assert.equal(validateEdit(t, r.days, { free: true }), "");
  assert.notEqual(validateEdit(t, r.days), "");
});

test("a stop can move to a day that already has the same place", () => {
  const t = trip([{ ...stop("a", "10:00"), placeId: "p" }, stop("b", "14:00")]);
  t.days.push({ date: "2026-12-29", items: [{ ...stop("z", "09:00"), placeId: "p" }] });
  const r = moveStop(t, "z", D, "오후", "b");
  assert.equal(r.days.find((d) => d.date === D).items.map((e) => e.id).join(), "a,b,z");
});
