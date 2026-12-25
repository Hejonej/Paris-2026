const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm"),
  ts = require("typescript");
function setup(answer) {
  const asked = [];
  const load = (file) => {
    const m = { exports: {} };
    vm.runInNewContext(
      ts.transpileModule(fs.readFileSync(file, "utf8"), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
      }).outputText,
      {
        module: m,
        exports: m.exports,
        require: (n) => load(path.resolve(path.dirname(file), n + ".ts")),
        fetch: async (url) => {
          asked.push(url);
          return answer(url);
        },
      },
    );
    return m.exports;
  };
  return { asked, ...load(path.resolve("src/dayWeather.ts")) };
}
const NOW = Date.parse("2026-12-25T09:00:00Z");
const ok = (body) => ({ ok: true, json: async () => body });
const melbourne = (url) =>
  url.includes("geocoding")
    ? ok({ results: [
        { latitude: 28.08, longitude: -80.6, country: "United States" },
        { latitude: -37.81, longitude: 144.96, country: "Australia" },
      ] })
    : ok({ daily: {
        time: ["2026-12-26", "2026-12-27"],
        weather_code: [0, 61],
        temperature_2m_max: [26.4, null],
        temperature_2m_min: [15.6, 14],
        precipitation_probability_max: [5, 80],
      } });

test("the forecast is the city in the trip's country, asked once for all its days", async () => {
  const w = setup(melbourne);
  assert.deepEqual({ ...(await w.dayWeather("멜버른", "Australia", "2026-12-26", NOW)) }, { max: 26, min: 16, code: 0, rain: 5 });
  assert.ok(w.asked[0].includes("name=Melbourne"));
  assert.ok(w.asked[1].includes("latitude=-37.81"));
  // A day with a missing number shows nothing rather than half a forecast.
  assert.equal(await w.dayWeather("멜버른", "Australia", "2026-12-27", NOW), undefined);
  assert.equal(w.asked.length, 2);
});

test("no forecast is made up: too far ahead, long past, another country only, or offline", async () => {
  const w = setup(melbourne);
  assert.equal(await w.dayWeather("Melbourne", "Australia", "2027-03-01", NOW), undefined);
  assert.equal(await w.dayWeather("Melbourne", "Australia", "2026-11-12", NOW), undefined);
  assert.equal(w.asked.length, 0);
  const lost = setup(() => ok({ results: [{ latitude: 1, longitude: 1, country: "Peru" }] }));
  assert.equal(await lost.dayWeather("Melbourne", "Australia", "2026-12-26", NOW), undefined);
  let down = true;
  const off = setup((url) => { if (down) throw Error("offline"); return melbourne(url); });
  await assert.rejects(off.dayWeather("Melbourne", "Australia", "2026-12-26", NOW));
  down = false;
  assert.equal((await off.dayWeather("Melbourne", "Australia", "2026-12-26", NOW)).max, 26);
});

test("weather codes read as an icon and a word", () => {
  const { weatherKind } = setup(melbourne);
  assert.deepEqual([0, 2, 3, 45, 61, 75, 81, 86, 95].map((c) => weatherKind(c)[1]),
    ["맑음", "구름 조금", "흐림", "안개", "비", "눈", "소나기", "눈", "천둥번개"]);
});
