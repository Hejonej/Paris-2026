// 보기 전용 링크: what leaves the phone, the link server, and keeping the link up to date.
const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  { pathToFileURL } = require("node:url"),
  ts = require("typescript");
const cache = {};
function load(file) {
  if (cache[file]) return cache[file].exports;
  const mod = (cache[file] = { exports: {} });
  const code = ts.transpileModule(fs.readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  new Function("module", "exports", "require", code)(mod, mod.exports, (n) => {
    if (!n.startsWith(".")) return require(n);
    const base = path.join(path.dirname(file), n);
    return base.endsWith(".json") ? require(base) : load(base + ".ts");
  });
  return mod.exports;
}
const S = load(path.resolve("src/tripShare.ts"));
const all = { stays: true, flights: true, wish: true, notes: true };
const worker = () => import(pathToFileURL(path.resolve("worker-proposals/afield-share.js")).href);

const place = (id, name, more = {}) => ({ id, name, category: "카페", area: "Melbourne", description: "", image: "", query: name + ", Melbourne", sourcePostIds: ["post-secret"], matchStatus: "confirmed", ...more });
const trip = (more = {}) => ({
  id: "trip-1", name: "가족 여행", city: "Melbourne", start: "2027-03-01", end: "2027-03-03",
  segments: [{ id: "a", city: "Melbourne", start: "2027-03-01", end: "2027-03-02" }, { id: "b", city: "Shanghai", start: "2027-03-02", end: "2027-03-03" }],
  candidates: ["p1", "p2", "p3"],
  importedPlaces: [
    place("p1", "Lune", { googlePlaceId: "gid-lune", note: "예약번호 AB12CD 로 확인" }),
    place("p2", "Market Lane", { note: "엄마가 좋아할 곳" }),
    place("p3", "Unsure", { matchStatus: "needs_confirmation", query: "wrong guess" }),
  ],
  inspirations: [{ id: "post-secret", caption: "POST CAPTION" }],
  journal: [{ id: "j", entryId: "e1", note: "JOURNAL NOTE", photoUri: "file:///x.jpg" }],
  coverUri: "file:///cover.jpg",
  planning: {
    notes: "PLANNING NOTES", mustIds: ["p2"], selectedIds: [], durations: {}, skips: [], fixed: [],
    stays: [{ id: "s1", name: "Hotel Alba", query: "1 Alba St, Melbourne", checkIn: "2027-03-01", checkOut: "2027-03-02", inTime: "15:00", outTime: "11:00" }],
    flights: [
      { id: "f1", kind: "transfer", date: "2027-03-02", time: "13:00", query: "MEL", buffer: 60, fromAirport: "멜버른 공항 · MEL", toAirport: "푸둥 공항 · PVG", departDate: "2027-03-02", departTime: "13:00", arriveDate: "2027-03-02", arriveTime: "21:00", airline: "Test Air", number: "TA1" },
      { id: "f2", kind: "departure", pending: true, date: "2027-03-03", time: "", query: "PENDING", buffer: 60 },
    ],
  },
  days: [
    { date: "2027-03-01", items: [
      { id: "e1", time: "09:00", name: "Lune", placeId: "p1", location: { label: "Lune", query: "Lune, Melbourne", description: "크루아상 가게", placeId: "p1" } },
      { id: "e2", time: "15:00", name: "체크인 · Hotel Alba", anchorKey: "in-s1-2027-03-01", location: { label: "Hotel Alba", query: "1 Alba St, Melbourne", description: "" } },
      { id: "quick-3", time: "18:00", name: "저녁", note: "도어락 4821 누르기" },
    ] },
    { date: "2027-03-02", items: [{ id: "e4", time: "13:00", name: "비행기 TA1", anchorKey: "flight-f1-2027-03-02" }] },
    { date: "2027-03-03", items: [] },
  ],
  ...more,
});

test("only the listed parts of a trip leave the phone", () => {
  const text = JSON.stringify(S.sharedTrip(trip(), all));
  for (const hidden of ["POST CAPTION", "post-secret", "JOURNAL", "file://", "PLANNING NOTES", "PENDING", "AB12CD", "4821", "trip-1", "wrong guess"])
    assert.ok(!text.includes(hidden), hidden);
  const s = JSON.parse(text);
  assert.equal(s.days.length, 3);
  assert.equal(s.days[1].city, "Melbourne → Shanghai");
  assert.deepEqual(s.days[0].items.map((e) => e.when), ["아침", "15:00", "저녁"]);
  assert.equal(s.days[0].items[0].gid, "gid-lune");
  assert.equal(s.days[0].items[0].line, "크루아상 가게");
  // Lune is already on the schedule, so it isn't listed again.
  assert.deepEqual(s.wish.map((p) => p.name).sort(), ["Market Lane", "Unsure"]);
  assert.equal(s.wish.find((p) => p.name === "Market Lane").must, true);
  assert.equal(s.flights.length, 1);
});

test("choices switched off leave nothing behind", () => {
  const text = JSON.stringify(S.sharedTrip(trip(), { stays: false, flights: false, wish: false, notes: false }));
  for (const hidden of ["Alba", "TA1", "Test Air", "Market Lane", "엄마가", "누르기", "확인"]) assert.ok(!text.includes(hidden), hidden);
  const items = JSON.parse(text).days.flatMap((d) => d.items.map((e) => e.name));
  assert.deepEqual(items, ["Lune", "숙소 체크인", "저녁", "비행기 이동"]);
  assert.equal(S.DEFAULT_OPTIONS.notes, false);
});

test("booking numbers and codes are masked, ordinary words are not", () => {
  for (const [text, secret] of [
    ["예약번호 AB12CD", "AB12CD"], ["예약번호: 123-456-789", "123-456-789"], ["PNR XKJQWE", "XKJQWE"], ["Booking no. 99881", "99881"],
    ["confirmation code: hx77k2", "hx77k2"], ["비밀번호는 1234#", "1234#"], ["door code 8842", "8842"], ["문의 me@example.com", "me@example.com"],
  ]) assert.ok(!S.maskSecrets(text).includes(secret), S.maskSecrets(text));
  for (const text of ["예약 필수", "reservation required", "예약 12-25 저녁", "Shopping 12345", "Pinterest 맛집", "예약 19:30", "티켓 2장"])
    assert.equal(S.maskSecrets(text), text);
});

test("an empty or dateless trip can still be shared", async () => {
  const { cleanTrip } = await worker();
  const s = S.sharedTrip({ id: "x", name: "구상", city: "Berlin", start: "", end: "", days: [], candidates: [] }, all);
  assert.ok(cleanTrip(JSON.parse(JSON.stringify(s))));
});

function kv() {
  const m = new Map(), puts = [];
  return { m, puts, get: async (k) => (m.has(k) ? JSON.parse(m.get(k)) : null), put: async (k, v, o) => (m.set(k, v), void puts.push(o)), delete: async (k) => void m.delete(k) };
}
async function server() {
  const { default: w } = await worker();
  const env = { SHARES: kv() };
  let offline = false;
  const fetch = async (url, init) => {
    if (offline) throw Error("offline");
    return w.fetch(new Request(url, init), env);
  };
  return { env, fetch, offline: (v) => (offline = v) };
}

test("the server: make, open, change with the key only, remove", async () => {
  const { env, fetch } = await server();
  const url = S.SHARE_SERVER;
  const bad = JSON.stringify({ ...S.sharedTrip(trip(), all), name: `<script>alert(1)</script>"`, evil: "EXTRA" });
  const made = await fetch(url + "/trips", { method: "POST", body: bad });
  assert.equal(made.status, 201);
  const { id, editKey } = await made.json();
  assert.ok(![...env.SHARES.m.values()].join().includes(editKey));
  assert.ok(![...env.SHARES.m.values()].join().includes("EXTRA"));
  assert.ok(env.SHARES.puts[0].expirationTtl >= 60 * 86400);
  const page = await fetch(`${url}/t/${id}`);
  const body = await page.text();
  assert.equal(page.status, 200);
  assert.ok(!body.includes("<script>alert"));
  assert.ok(!body.includes(editKey));
  assert.ok(body.includes("query_place_id=gid-lune"));
  assert.match(page.headers.get("X-Robots-Tag"), /noindex/);
  assert.match(page.headers.get("Content-Security-Policy"), /default-src 'none'/);
  const put = (key) => fetch(`${url}/trips/${id}`, { method: "PUT", headers: { "X-Edit-Key": key }, body: JSON.stringify(S.sharedTrip(trip({ name: "바뀜" }), all)) });
  assert.equal((await put("nope")).status, 403);
  assert.equal((await fetch(`${url}/trips/${id}`, { method: "DELETE" })).status, 403);
  assert.equal((await put(editKey)).status, 200);
  assert.ok((await (await fetch(`${url}/t/${id}`)).text()).includes("바뀜"));
  assert.equal((await fetch(url + "/trips", { method: "POST", body: "{}" })).status, 400);
  assert.equal((await fetch(url + "/trips", { method: "POST", body: "x".repeat(600_001) })).status, 413);
  assert.equal((await fetch(`${url}/trips/${id}`, { method: "DELETE", headers: { "X-Edit-Key": editKey } })).status, 200);
  assert.equal((await fetch(`${url}/t/${id}`)).status, 404);
});

test("the phone: sends changes once, keeps trying after a failure, forgets a link it turned off", async () => {
  const s = await server();
  let disk = null, sent = 0;
  const make = () => S.createTripShares({ fetch: (...a) => (sent++, s.fetch(...a)), read: async () => disk, write: async (raw) => void (disk = raw) });
  let store = make();
  const build = (t) => (o) => S.sharedTrip(t, o);
  assert.equal((await store.create("trip-1", S.DEFAULT_OPTIONS, S.sharedTrip(trip(), S.DEFAULT_OPTIONS))).ok, true);
  const link = S.shareUrl(store.all()["trip-1"]);
  // After a restart the link is still known, and an unchanged trip sends nothing.
  store = make();
  await store.load();
  sent = 0;
  assert.equal(await store.push("trip-1", build(trip())), true);
  assert.equal(sent, 0);
  const changed = trip({ name: "새 이름" });
  s.offline(true);
  assert.equal(await store.push("trip-1", build(changed)), false);
  assert.equal(store.failures()["trip-1"], true);
  assert.equal((await store.remove("trip-1")).ok, false);
  assert.ok(store.all()["trip-1"]);
  s.offline(false);
  assert.equal(await store.push("trip-1", build(changed)), true);
  assert.equal(store.failures()["trip-1"], false);
  assert.ok((await (await s.fetch(link)).text()).includes("새 이름"));
  // Turning a choice off takes it off the page.
  assert.ok((await (await s.fetch(link)).text()).includes("Hotel Alba"));
  await store.setOptions("trip-1", { ...S.DEFAULT_OPTIONS, stays: false });
  await store.push("trip-1", build(changed));
  assert.ok(!(await (await s.fetch(link)).text()).includes("Hotel Alba"));
  assert.equal((await store.remove("trip-1")).ok, true);
  assert.equal((await s.fetch(link)).status, 404);
  assert.deepEqual(JSON.parse(disk), {});
});

test("a link that could not be saved on the phone is taken back", async () => {
  const s = await server();
  const store = S.createTripShares({ fetch: s.fetch, read: async () => null, write: async () => { throw Error("full"); } });
  assert.equal((await store.create("trip-1", all, S.sharedTrip(trip(), all))).ok, false);
  assert.equal(s.env.SHARES.m.size, 0);
  assert.deepEqual(store.all(), {});
});

test("picked days only: other days, their stays, flights and cities stay home", async () => {
  const hotel2 = { id: "s2", name: "Bund Inn", query: "2 Bund, Shanghai", checkIn: "2027-03-02", checkOut: "2027-03-03", inTime: "15:00", outTime: "11:00" };
  const t = trip();
  t.planning.stays.push(hotel2);
  t.importedPlaces.push(place("p4", "Yuyuan", { area: "Shanghai", query: "Yuyuan, Shanghai", address: "Yuyuan, Shanghai" }));
  t.candidates.push("p4");
  const first = S.sharedTrip(t, { ...all, dates: ["2027-03-01"] });
  const text = JSON.stringify(first);
  for (const hidden of ["Shanghai", "Bund", "TA1", "Yuyuan", "2027-03-03"]) assert.ok(!text.includes(hidden), hidden);
  assert.ok(text.includes("Hotel Alba") && text.includes("Market Lane"));
  assert.deepEqual([first.start, first.end, first.part, first.days.length], ["2027-03-01", "2027-03-01", true, 1]);
  const last = JSON.stringify(S.sharedTrip(t, { ...all, dates: ["2027-03-03"] }));
  assert.ok(last.includes("Bund Inn") && last.includes("Yuyuan") && !last.includes("Alba") && !last.includes("Lune"));
  // Days that are no longer in the trip never turn into "everything".
  const none = S.sharedTrip(t, { ...all, dates: ["2030-01-01"] });
  assert.deepEqual([none.days.length, none.stays.length, none.flights.length, none.wish.length], [0, 0, 0, 0]);
  assert.equal(S.sharedTrip(t, all).part, undefined);

  const { cleanTrip, tripPage } = await worker();
  const page = (o) => tripPage(cleanTrip(JSON.parse(JSON.stringify(S.sharedTrip(t, o)))), 0);
  assert.ok(page(all).body.includes("2일째"));
  const gap = page({ ...all, dates: ["2027-03-01", "2027-03-03"] });
  assert.ok(gap.description.startsWith("2027.03.01 – 03.03 중 2일"));
  assert.ok(!gap.body.includes("일째"));
  assert.ok(page({ ...all, dates: ["2027-03-01"] }).description.startsWith("2027.03.01 ·"));
});

test("choosing days: first tap means only that day, the last one can't be removed", () => {
  const days = ["2027-03-01", "2027-03-02", "2027-03-03", "2027-03-04", "2027-03-05"];
  let d = S.toggleDate(days, undefined, days[2]);
  assert.deepEqual(d, [days[2]]);
  assert.equal(S.datesLabel(days, d), "3/3 하루");
  assert.deepEqual(S.toggleDate(days, d, days[2]), d);
  d = S.toggleDate(days, d, days[0]);
  assert.equal(S.datesLabel(days, d), "3/1, 3/3 · 2일");
  d = S.toggleDate(days, d, days[1]);
  assert.equal(S.datesLabel(days, d), "3/1–3/3 · 3일");
  d = S.toggleDate(days, S.toggleDate(days, d, days[3]), days[4]);
  assert.equal(d, undefined);
  assert.equal(S.datesLabel(days, d), "전체 5일");
});

test("quick changes while the link is being sent are all kept", async () => {
  const s = await server();
  let disk = null, release;
  const hold = new Promise((r) => (release = r));
  const store = S.createTripShares({
    fetch: async (url, init) => (init.method === "PUT" && (await hold), s.fetch(url, init)),
    read: async () => null, write: async (raw) => void (disk = raw),
  });
  const build = (o) => S.sharedTrip(trip({ name: "둘째" }), o);
  await store.create("trip-1", all, S.sharedTrip(trip(), all));
  const sending = store.push("trip-1", build);
  await new Promise((r) => setTimeout(r, 5));
  const now = () => store.all()["trip-1"].options;
  void store.setOptions("trip-1", { ...now(), dates: ["2027-03-01"] });
  void store.setOptions("trip-1", { ...now(), stays: false });
  release();
  await sending;
  assert.deepEqual(now(), { ...all, dates: ["2027-03-01"], stays: false });
  assert.deepEqual(S.parseShares(disk)["trip-1"].options, now());
  await store.push("trip-1", build);
  const body = await (await s.fetch(S.shareUrl(store.all()["trip-1"]))).text();
  assert.ok(body.includes("Lune") && !body.includes("Alba") && !body.includes("TA1"));
  assert.deepEqual(S.parseShares(JSON.stringify({ t: { id: "a", editKey: "b", options: { dates: "oops" } } })).t.options.dates, []);
});
test("the shared page opens places in China in 고덕지도 and the rest in Google Maps", () => {
  const src = fs.readFileSync("worker-proposals/afield-share.js", "utf8");
  const from = src.indexOf("const STREET"), to = src.indexOf("const mapLink");
  const mapUrl = new Function(src.slice(from, to) + "; return mapUrl;")();
  const china = mapUrl({ name: "Test Books", map: "Test Books, 上海市福州路465号 2层" });
  assert.ok(china.startsWith("https://uri.amap.com/search?keyword="));
  assert.match(decodeURIComponent(china), /上海市福州路465号/);
  assert.match(mapUrl({ name: "Lune", map: "Lune, 119 Rose St, Fitzroy" }), /google\.com\/maps/);
});
