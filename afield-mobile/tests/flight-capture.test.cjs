const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  vm = require("node:vm"),
  path = require("node:path"),
  ts = require("typescript");
function load(file) {
  const module = { exports: {} };
  vm.runInNewContext(
    ts.transpileModule(fs.readFileSync(file, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
    {
      module,
      exports: module.exports,
      require: (n) => (n.startsWith(".") ? load(path.join(path.dirname(file), n + ".ts")) : require(n)),
      URL, Date, Math, Set, Map, AbortController, setTimeout, clearTimeout, Response,
    },
  );
  return module.exports;
}
const fc = load("src/flightCapture.ts");
const { requestFlightExtraction, FLIGHT_ENDPOINT } = load("src/flightExtraction.ts");
const { validConditions, defaultConditions } = load("src/planner.ts");
const plain = (v) => JSON.parse(JSON.stringify(v));

// Text as iOS Live Text copies it from a Korean OTA booking screenshot.
const booking = `1: 서울 - 시드니 | 2026년 12월 18일
* 모든 출발·도착시간은 현지시간 기준입니다.
21:40 ICN 인천국제공항 T1
트리니티항공 TW501 | 일반석 | 에어버스
A330-300 | 기내식
12월 19일
10:15 SYD 시드니 킹스포드 스미스 공항
T1
2: 시드니 - 상하이 | 2026년 12월 30일
09:20 SYD 시드니 킹스포드 스미스 공항
T1
중국동방항공 MU744 | 일반석 | 에어버스
A330 | 기내식
16:50 PVG 상하이 푸둥국제공항 T1
JUNG (성) WONSUK (이름)`;

test("parses a Korean booking into two legs with local dates", () => {
  const f = plain(fc.parseFlightText(booking, 2026));
  assert.equal(f.length, 2);
  assert.deepEqual(
    f.map((x) => [x.number, x.fromCode, x.toCode, x.departDate, x.departTime, x.arriveDate, x.arriveTime, x.airline]),
    [
      ["TW501", "ICN", "SYD", "2026-12-18", "21:40", "2026-12-19", "10:15", "트리니티항공"],
      ["MU744", "SYD", "PVG", "2026-12-30", "09:20", "2026-12-30", "16:50", "중국동방항공"],
    ],
  );
  assert.equal(f[1].toName, "상하이 푸둥국제공항");
});

test("overnight leg without an arrival date rolls to the next day; +1 and English dates", () => {
  const a = fc.parseFlightText("KE123 Dec 20 2026\n23:30 ICN Incheon\n06:10 SIN Changi", 2026);
  assert.equal(a[0].arriveDate, "2026-12-21");
  const b = fc.parseFlightText("18 Dec 2026\nOZ601\n22:00 ICN\n05:00+1 SYD", 2026);
  assert.equal(b[0].arriveDate, "2026-12-19");
  assert.equal(b[0].number, "OZ601");
});

test("server output is validated", () => {
  const f = fc.normalizeFlights({
    flights: [
      { airline: "X", number: "mu 744", fromCode: "syd", fromName: "Sydney", toCode: "PVG", toName: "Pudong", departDate: "2026-12-30", departTime: "09:20", arriveDate: "2026-12-30", arriveTime: "16:50" },
      { number: "BAD", fromCode: "SYD", toCode: "SYD", departDate: "2026-12-30", departTime: "09:20", arriveTime: "10:00" },
      { number: "TW501", fromCode: "ICN", toCode: "SYD", departDate: "2026-02-30", departTime: "21:40", arriveTime: "10:15" },
      "x",
    ],
  });
  assert.equal(f.length, 1);
  assert.equal(f[0].number, "MU744");
  assert.equal(f[0].fromCode, "SYD");
  assert.deepEqual(plain(fc.normalizeFlights({ nope: 1 })), []);
});

test("adds reviewed flights as planner flights; out-of-trip dates stay pending; duplicates skipped", () => {
  const legs = fc.parseFlightText(booking, 2026);
  const trip = { start: "2026-12-19", end: "2026-12-30" };
  assert.equal(fc.defaultKind(legs[0], trip), "arrival");
  assert.equal(fc.defaultKind(legs[1], trip), "departure");
  const dates = new Set(["2026-12-19", "2026-12-20", "2026-12-30"]);
  let n = 0;
  const id = () => "f" + n++;
  const r = fc.addFlights([], legs.map((flight) => ({ flight, kind: fc.defaultKind(flight, trip) })), dates, id);
  assert.equal(r.added, 2);
  assert.equal(r.pending, 0);
  const [arr, dep] = r.flights;
  assert.equal(arr.date, "2026-12-19");
  assert.equal(arr.time, "10:15");
  assert.equal(arr.query, "시드니 킹스포드 스미스 공항 · SYD");
  assert.equal(arr.fromAirport, "인천국제공항 · ICN");
  assert.equal(dep.date, "2026-12-30");
  assert.equal(dep.time, "09:20");
  assert.equal(dep.pending, false);
  const c = { ...defaultConditions({ start: "2026-12-19", end: "2026-12-30", city: "Sydney", candidates: [], days: [], places: [] }), flights: r.flights };
  assert.equal(validConditions(c), true);
  const again = fc.addFlights(r.flights, [{ flight: legs[0], kind: "arrival" }], dates, id);
  assert.equal(again.added, 0);
  assert.equal(again.skipped, 1);
  const outside = fc.addFlights([], [{ flight: legs[0], kind: "departure" }], dates, id);
  assert.equal(outside.flights[0].pending, true);
});

test("flight extraction calls the Claude Worker route and reports a missing route", async () => {
  assert.match(FLIGHT_ENDPOINT, /afield-claude-ai\..*\/extract-flights$/);
  let sent;
  const ok = await requestFlightExtraction([{ id: "f0", mediaType: "image/jpeg", data: "AAAA" }], 2026, async (url, init) => {
    sent = { url, body: JSON.parse(init.body) };
    return new Response(JSON.stringify({ flights: [{ airline: "", number: "TW501", fromCode: "ICN", fromName: "", toCode: "SYD", toName: "", departDate: "2026-12-18", departTime: "21:40", arriveDate: "2026-12-19", arriveTime: "10:15" }] }), { status: 200 });
  });
  assert.equal(sent.url, FLIGHT_ENDPOINT);
  assert.equal(sent.body.year, 2026);
  assert.equal(ok[0].arriveDate, "2026-12-19");
  await assert.rejects(
    requestFlightExtraction([], 2026, async () => new Response("{}", { status: 404 })),
    /업데이트되지 않았어요/,
  );
});
