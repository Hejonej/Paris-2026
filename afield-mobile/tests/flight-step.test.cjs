const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");
function load(path) {
  const module = { exports: {} };
  const source = ts.transpileModule(fs.readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText;
  vm.runInNewContext(source, {
    module,
    exports: module.exports,
    require: (name) => (name.startsWith("./") ? load(`src/${name.slice(2)}.ts`) : require(name)),
  });
  return module.exports;
}
const { flightStep, sameFlight, withoutDoubleFlights } = load("src/flightStep.ts");
const flight = (id, kind, number, fromAirport, toAirport) => ({
  id, kind, number, fromAirport, toAirport, date: "2027-02-01", time: "10:35", buffer: 120,
  query: kind === "arrival" ? toAirport : fromAirport,
});
const trip = {
  planning: {
    flights: [
      flight("f1", "transfer", "JQ660", "시드니 공항 · SYD", "울룰루 공항 · AYQ"),
      flight("f10", "transfer", "JQ661", "울룰루 공항 · AYQ", "멜버른 공항 · MEL"),
      flight("in", "arrival", "TW501", "인천국제공항 · ICN", "시드니 공항 · SYD"),
      flight("out", "departure", "MU744", "시드니 공항 · SYD", "상하이 공항 · PVG"),
    ],
  },
};
const anchor = (key, name = "x") => ({ id: key, name, time: "10:00", anchorKey: `flight-${key}-2027-02-01` });
test("a transfer shows its departure airport first and its arrival airport after landing", () => {
  const dep = flightStep(anchor("f1-dep"), trip);
  assert.equal(dep.label, "공항 출발 · JQ660");
  assert.equal(dep.airport, "시드니 공항 · SYD");
  const arr = flightStep(anchor("f1-arr"), trip);
  assert.equal(arr.label, "공항 도착 · JQ660");
  assert.equal(arr.airport, "울룰루 공항 · AYQ");
  assert.equal(arr.sub, "입국·수하물 수령 후 이동");
});
test("flights with a similar id are not mixed up", () => {
  const arr = flightStep(anchor("f10-arr"), trip);
  assert.equal(arr.label, "공항 도착 · JQ661");
  assert.equal(arr.airport, "멜버른 공항 · MEL");
});
test("the trip's own arrival and departure, and steps the chat added, stay as they were", () => {
  assert.equal(flightStep(anchor("in"), trip).label, "공항 도착 · TW501");
  assert.equal(flightStep(anchor("out"), trip).label, "공항 출발 · MU744");
  assert.equal(flightStep({ id: "chat-flight-JQ660-arr-abc", name: "x", time: "12:25" }, trip).airport, "울룰루 공항 · AYQ");
  assert.equal(flightStep({ id: "e", name: "카페", time: "9:00" }, trip), undefined);
});
test("a step whose flight was removed keeps the side it was saved with", () => {
  const none = { planning: { flights: [] } };
  assert.equal(flightStep(anchor("gone-arr", "도착 · 12:25 항공편"), none).label, "공항 도착");
  assert.equal(flightStep(anchor("gone", "도착 · 12:25 항공편"), none).label, "공항 도착");
  assert.equal(flightStep(anchor("gone", "출발 준비 · 10:35 항공편"), none).label, "공항 출발");
});
test("only the leg between the two airports of one flight is the flight itself", () => {
  assert.equal(sameFlight(anchor("f1-dep"), anchor("f1-arr"), trip), true);
  assert.equal(sameFlight(anchor("f1-arr"), anchor("f10-dep"), trip), false);
  assert.equal(sameFlight(anchor("f1-dep"), anchor("f10-arr"), trip), false);
  assert.equal(sameFlight(anchor("f1-arr"), { id: "e", name: "호텔", time: "15:00" }, trip), false);
});

test("a planned departure shows the takeoff, with the time to be at the airport beside it", () => {
  const dep = flightStep({ ...anchor("f1-dep"), time: "08:35" }, trip);
  assert.equal(dep.time, "10:35");
  assert.equal(dep.hint, "08:35까지 공항 도착");
  assert.equal(flightStep({ id: "chat-flight-JQ660-dep-abc", name: "x", time: "10:35" }, trip).hint, "");
  assert.equal(flightStep({ ...anchor("f1-arr"), time: "12:25" }, trip).time, "12:25");
});
test("a flight after midnight shows the evening before as going to the airport", () => {
  const late = { planning: { flights: [{ ...flight("n", "departure", "KE1", "푸둥 공항 · PVG", ""), time: "01:00" }] } };
  const eve = flightStep({ id: "e", name: "x", time: "23:00", anchorKey: "flight-n-2027-01-31" }, late);
  assert.equal(eve.label, "공항 가기 · KE1");
  assert.equal(eve.time, "23:00");
  assert.equal(eve.hint, "다음 날 01:00 출발");
  const day = flightStep({ id: "e", name: "x", time: "00:00", anchorKey: "flight-n-2027-02-01" }, late);
  assert.equal(day.time, "01:00");
  assert.equal(day.hint, "");
});
test("the same departure from the planner and from the chat becomes one, keeping its visit and photo", () => {
  const day = {
    date: "2027-02-01",
    items: [
      { ...anchor("f1-dep"), time: "08:35" },
      { id: "chat-flight-JQ660-dep-abc", name: "x", time: "10:35", visitedOn: "2027-02-01" },
      { id: "chat-flight-JQ660-arr-abc", name: "x", time: "12:25" },
      { id: "cafe", name: "카페", time: "14:00" },
    ],
  };
  const t = withoutDoubleFlights({ ...trip, days: [day], journal: [{ id: "j", entryId: "chat-flight-JQ660-dep-abc" }] });
  assert.equal(t.days[0].items.map((e) => e.id).join(), "f1-dep,chat-flight-JQ660-arr-abc,cafe");
  assert.equal(t.days[0].items[0].visitedOn, "2027-02-01");
  assert.equal(t.journal[0].entryId, "f1-dep");
  assert.equal(withoutDoubleFlights(t), t);
});
