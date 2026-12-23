// Google opening hours: the right hours for the date, inside the free amount, nothing kept but place ids.
const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  { pathToFileURL } = require("node:url"),
  ts = require("typescript");
function load(file) {
  const mod = { exports: {} };
  const code = ts.transpileModule(fs.readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  new Function("module", "exports", "require", code)(mod, mod.exports, (n) => load(path.join(path.dirname(file), n + ".ts")));
  return mod.exports;
}
const { createPlaceHours, hoursOn, hoursProblem, openNow, placeToday, MONTHLY_HOURS, MONTHLY_HOURS_LISTS, PLACE_HOURS_KEY } = load(path.resolve("src/placeHours.ts"));
const { billingMonth } = load(path.resolve("src/placePhotos.ts"));
const workerUrl = pathToFileURL(path.resolve("worker-proposals/afield-claude-ai.js")).href;
const T0 = Date.parse("2026-12-23T02:00:00Z"); // 13:00 in Melbourne
const pt = (date, time, truncated) => {
  const [year, month, day] = date.split("-").map(Number), [hour, minute] = time.split(":").map(Number);
  return { date: { year, month, day }, day: new Date(date + "T00:00:00Z").getUTCDay(), hour, minute, ...(truncated ? { truncated } : {}) };
};
async function ask(details, { places = [{ query: "Lune, 119 Rose St" }], env = { GOOGLE_MAPS_API_KEY: "secret-key" }, now = T0 } = {}) {
  const calls = [], realNow = Date.now, realFetch = globalThis.fetch;
  Date.now = () => now;
  globalThis.fetch = async (url, init) => {
    calls.push({ url, fields: init.headers["X-Goog-FieldMask"] });
    const reply = (status, v) => ({ ok: status < 400, status, json: async () => v });
    return url.includes("searchText") ? reply(200, { places: details ? [{ id: "found1" }] : [] }) : reply(200, details);
  };
  try {
    const { default: worker } = await import(workerUrl);
    const r = await worker.fetch(new Request("https://w.example/hours", { method: "POST", body: JSON.stringify({ places }) }), env);
    return { status: r.status, data: await r.json(), calls };
  } finally {
    Date.now = realNow;
    globalThis.fetch = realFetch;
  }
}
const base = { id: "found1", displayName: { text: "Lune" }, businessStatus: "OPERATIONAL", utcOffsetMinutes: 660 };
const week = (days, o, c) => ({ periods: days.map((d) => ({ open: { day: d, hour: o, minute: 0 }, close: { day: d, hour: c, minute: 0 } })) });

test("holiday hours win for the next 7 days, the usual week after that", async () => {
  const { data, calls } = await ask({
    ...base,
    regularOpeningHours: week([0, 1, 2, 3, 4, 5, 6], 8, 17),
    currentOpeningHours: {
      periods: [["2026-12-23", "08:00", "17:00"], ["2026-12-24", "08:00", "12:00"], ["2026-12-27", "08:00", "17:00"]].map(([d, o, c]) => ({ open: pt(d, o), close: pt(d, c) })),
      specialDays: [{ date: { year: 2026, month: 12, day: 24 } }, { date: { year: 2026, month: 12, day: 25 } }],
    },
  });
  assert.equal(calls.length, 2);
  assert.ok(!JSON.stringify(data).includes("secret-key"));
  const h = data.hours[0];
  assert.equal(h.dated.from, "2026-12-23");
  const on = (d) => hoursOn(h, d);
  assert.equal(on("2026-12-24").text, "08:00–12:00");
  assert.equal(on("2026-12-24").special, true);
  assert.equal(on("2026-12-25").kind, "closed");
  assert.equal(on("2026-12-26").holidayUnsure, true);
  assert.equal(on("2026-12-30").text, "08:00–17:00");
  assert.equal(on("2026-12-30").usual, true);
  assert.equal(on("2027-01-01").holidayUnsure, true);
  assert.equal(placeToday(h, T0), "2026-12-23");
  assert.equal(openNow(h, T0), "지금 영업 중 · 17:00까지");
});

test("late bars, always-open places and hours cut at the edge of the week", async () => {
  const bar = (await ask({
    ...base,
    regularOpeningHours: { periods: [{ open: { day: 6, hour: 18, minute: 0 }, close: { day: 0, hour: 2, minute: 0 } }] },
    currentOpeningHours: {
      periods: [
        { open: pt("2026-12-23", "00:00", true), close: pt("2026-12-23", "02:00") },
        { open: pt("2026-12-23", "18:00"), close: pt("2026-12-24", "02:00") },
        { open: pt("2026-12-29", "18:00"), close: pt("2026-12-29", "23:59", true) },
      ],
    },
  })).data.hours[0];
  assert.equal(hoursOn(bar, "2026-12-23").text, "18:00–02:00");
  assert.equal(hoursOn(bar, "2026-12-24").kind, "closed"); // only last night's hours reach into it
  assert.equal(hoursOn(bar, "2026-12-29").text, "18:00부터");
  assert.equal(openNow(bar, Date.parse("2026-12-22T14:00:00Z")), "지금 영업 중 · 02:00까지"); // 01:00 local
  assert.equal(hoursOn(bar, "2027-01-02").text, "18:00–02:00"); // usual Saturday
  assert.equal(hoursOn(bar, "2027-01-03").kind, "closed");
  const always = (await ask({
    ...base,
    regularOpeningHours: { periods: [{ open: { day: 0, hour: 0, minute: 0 } }] },
    currentOpeningHours: { periods: [{ open: pt("2026-12-23", "00:00", true), close: pt("2026-12-29", "23:59", true) }] },
  })).data.hours[0];
  for (const d of ["2026-12-23", "2026-12-26", "2026-12-29", "2027-01-05"]) assert.equal(hoursOn(always, d).kind, "allday", d);
});

test("no hours stays unknown; closed for good says so; no place is not an error", async () => {
  const park = (await ask(base)).data.hours[0];
  assert.equal(hoursOn(park, "2026-12-25").kind, "unknown");
  assert.equal(hoursProblem(hoursOn(park, "2026-12-25"), "아침"), "");
  const gone = (await ask({ ...base, businessStatus: "CLOSED_PERMANENTLY" })).data.hours[0];
  assert.equal(hoursProblem(hoursOn(gone, "2026-12-25"), "아침"), "폐업한 곳이에요");
  assert.equal((await ask(null)).data.hours[0].status, "none");
  assert.equal((await ask(base, { places: [] })).status, 400);
  assert.equal((await ask(base, { env: {} })).status, 503);
});

test("a stop is flagged by part of the day, or by the clock for bookings", () => {
  const day = hoursOn({ name: "", business: "OPERATIONAL", offset: 660, week: [[3, 690, 1020]] }, "2026-12-23"); // Wed 11:30–17:00
  assert.equal(hoursProblem(day, "점심"), "");
  assert.equal(hoursProblem(day, "아침"), "아침에는 문을 열지 않아요");
  assert.equal(hoursProblem(day, "저녁"), "저녁에는 문을 열지 않아요");
  assert.equal(hoursProblem(day, "11:30"), "");
  assert.equal(hoursProblem(day, "17:00"), "17:00에는 문을 열지 않아요");
});

const targets = (n) => Array.from({ length: n }, (_, i) => ({ query: `P${i}, Sydney` }));
function setup({ raw = null, answer } = {}) {
  const s = { raw, asked: [], now: T0 };
  s.hours = createPlaceHours({
    now: () => s.now,
    read: async () => s.raw,
    write: async (v) => { s.raw = v; },
    ask: async (body) => {
      s.asked.push(body.places);
      if (answer) return answer(body);
      return { hours: body.places.map((p) => ({ status: "ok", googlePlaceId: "id-" + p.query, name: "Secret Hours", business: "OPERATIONAL", week: [] })) };
    },
  });
  s.used = () => JSON.parse(s.raw).used;
  return s;
}

test("each place is asked once, only ids are kept, and hours are refreshed after 12 hours", async () => {
  const s = setup();
  await s.hours.show(targets(10));
  await s.hours.show(targets(10));
  assert.deepEqual(s.asked.map((b) => b.length), [8, 2]);
  assert.equal(s.used(), 10);
  assert.ok(!s.raw.includes("Secret Hours"));
  s.now += 13 * 3600000;
  await s.hours.show(targets(1));
  assert.equal(s.asked.length, 3);
  assert.equal(s.asked[2][0].googlePlaceId, "id-P0, Sydney");
  assert.ok(!fs.readFileSync("src/backup.ts", "utf8").includes(PLACE_HOURS_KEY));
});

test("lists stop first, an opened place still gets its hours, then everything stops until next month", async () => {
  const at = (used) => JSON.stringify({ version: 1, month: billingMonth(T0), used, ids: {} });
  const s = setup({ raw: at(MONTHLY_HOURS_LISTS) });
  await s.hours.show(targets(2));
  assert.equal(s.asked.length, 0);
  assert.equal(s.hours.get(targets(1)[0]), "limit");
  await s.hours.open(targets(1)[0]);
  assert.equal(s.asked.length, 1);
  const full = setup({ raw: at(MONTHLY_HOURS) });
  await full.hours.open(targets(1)[0]);
  assert.equal(full.asked.length, 0);
  assert.ok(MONTHLY_HOURS < 1000);
  full.now = Date.parse("2027-01-01T09:00:00Z");
  await full.hours.open(targets(1)[0]);
  assert.equal(full.asked.length, 1);
});

test("offline is not counted and is asked again later", async () => {
  const s = setup({ answer: () => { throw Error("offline"); } });
  await s.hours.show(targets(3));
  await s.hours.show(targets(3));
  assert.equal(s.asked.length, 1);
  assert.equal(s.used(), 0);
  assert.equal(s.hours.get(targets(1)[0]), "error");
  s.now += 61000;
  await s.hours.show(targets(3));
  assert.equal(s.asked.length, 2);
});

test("an AI plan may use more than the lists, but leaves room for places the traveler opens", async () => {
  const { MONTHLY_HOURS_PLANS } = load(path.resolve("src/placeHours.ts"));
  const s = setup({ raw: JSON.stringify({ version: 1, month: billingMonth(T0), used: MONTHLY_HOURS_PLANS - 5, ids: {} }) });
  await s.hours.plan(targets(9));
  assert.deepEqual(s.asked.map((b) => b.length), [5]);
  assert.equal(s.hours.get(targets(9)[8]), "limit");
  assert.ok(MONTHLY_HOURS_LISTS < MONTHLY_HOURS_PLANS && MONTHLY_HOURS_PLANS < MONTHLY_HOURS);
});
