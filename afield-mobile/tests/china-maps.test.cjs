const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm"), ts = require("typescript");
function load(file, native) {
  const m = { exports: {} };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, {
    module: m, exports: m.exports,
    require: (n) => (n === "react-native" ? native : n.startsWith(".") ? load(path.join(path.dirname(file), n + ".ts"), native) : require(n)),
  });
  return m.exports;
}
const { inChina, amapKeyword, amapAppUrl } = load("src/chinaMaps.ts");
const R = load("src/routing.ts");
const sh = { city: "Shanghai", country: "China" }, syd = { city: "Sydney", country: "Australia" };

test("tells places in mainland China from the rest, also on a travel day", () => {
  assert.ok(inChina("书店, 福州路465号"));
  assert.ok(inChina("Cafe, 중국 Shanghai, Huangpu, 200001"));
  assert.ok(inChina("Some Cafe", [sh]));
  assert.ok(inChina("Some Cafe, 상하이", [syd, sh]));
  assert.ok(!inChina("Some Cafe", [syd, sh]));
  assert.ok(!inChina("Sydney Airport", [syd, sh]));
  assert.ok(!inChina("Incheon International Airport", [sh]));
  assert.ok(!inChina("Chinatown Country Club, 222 Clarence St, Sydney NSW 2000", [syd]));
  assert.ok(!inChina("Shanghai Dumpling, 1 Test St, Melbourne VIC 3000", [{ city: "Melbourne", country: "Australia" }]));
  assert.ok(!inChina("Cafe", [{ city: "Hong Kong", country: "Hong Kong" }]));
  assert.ok(!inChina("Ofr. Paris, 20 Rue Dupetit-Thouars, Paris", [{ city: "Paris", country: "France" }]));
});
test("searches Amap by the street address without floors, else by Chinese name", () => {
  assert.equal(amapKeyword("Shop", "Shop, 上海市黄浦区福州路465号2号楼3层 301室"), "上海市黄浦区福州路465号");
  assert.equal(amapKeyword("Shop", "人民路12弄3号1层", [sh]), "上海市人民路12弄3号");
  assert.equal(amapKeyword("Shop", "人民路44-1号", [sh]), "上海市人民路44-1号");
  assert.equal(amapKeyword("上海博物馆 박물관", "중국 Shanghai", [sh]), "上海博物馆");
  assert.equal(amapKeyword("Some Cafe", "중국 Shanghai, Huangpu", [sh]), "上海市 Some Cafe");
  assert.equal(amapKeyword("도착", "Shanghai Pudong International Airport"), "上海浦东国际机场");
});
test("every map link switches to Amap in China and stays Google elsewhere", () => {
  const to = { label: "书店", query: "上海市福州路465号", description: "" };
  const stop = (location) => ({ id: "a", time: "10:00", name: "x", location });
  const links = [R.locationUrl(to), R.navigationUrl(to), R.placePageUrl({ name: "书店", query: to.query, googlePlaceId: "g" }), R.directionsUrl(stop(to), stop(to), "transit"), R.routeUrl("a", to.query, "transit")];
  for (const url of links) assert.equal(url, "https://uri.amap.com/search?keyword=" + encodeURIComponent("上海市福州路465号") + "&src=afield&callnative=1");
  assert.match(R.navigationUrl({ label: "Cafe", query: "1 Test St, Sydney NSW 2000", description: "" }, "walking", [syd]), /google\.com\/maps\/dir/);
  assert.equal(R.mapName(to.query), "고덕지도");
});
test("opens the Amap app on iPhone, its web page when it is missing", async () => {
  const url = R.locationUrl({ label: "书店", query: "上海市福州路465号", description: "" });
  assert.equal(amapAppUrl(url), "iosamap://poi?sourceApplication=afield&name=" + encodeURIComponent("上海市福州路465号") + "&dev=0");
  for (const installed of [true, false]) {
    const opened = [];
    const native = { Platform: { OS: "ios" }, Linking: { openURL: async (u) => { if (!installed && u.startsWith("iosamap")) throw new Error("no app"); opened.push(u); } } };
    const { openMap } = load("src/openMap.ts", native);
    await openMap(url);
    await openMap("https://www.google.com/maps/x");
    assert.deepEqual(opened, [installed ? amapAppUrl(url) : url, "https://www.google.com/maps/x"]);
  }
});
