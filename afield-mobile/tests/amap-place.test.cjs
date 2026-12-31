// Taking a place in from 고덕지도 by its copied link.
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), { pathToFileURL } = require("node:url"), ts = require("typescript");
function load(file) {
  const m = { exports: {} };
  const code = ts.transpileModule(fs.readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  new Function("module", "exports", "require", code)(m, m.exports, (n) => (n.startsWith(".") ? load(path.join(path.dirname(file), n + ".ts")) : require(n)));
  return m.exports;
}
const A = load("src/amapPlace.ts");
const worker = async () => (await import(pathToFileURL(path.resolve("worker-proposals/afield-claude-ai.js")).href)).default;
const here = [{ city: "Shanghai", country: "China" }];
const wb = (...p) => "http://wb.amap.com/?p=" + encodeURIComponent(p.join(",")) + "&src=app_share";

test("reads a place from the link, with its address and coordinates", () => {
  const link = A.readAmapUrl(wb("B0TEST", "31.2345", "121.4567", "测试书店", "福州路465号", "310101"));
  const p = A.toAmapPlace(link, undefined, here);
  assert.equal(p.name, "测试书店");
  assert.match(p.address, /上海市福州路465号/);
  assert.equal(p.query, `测试书店, ${p.address}`);
  assert.deepEqual(p.point, { lat: 31.2345, lng: 121.4567 });
  assert.equal(p.googlePlaceId, "");
  // The city without its province or prefecture in front.
  const city = (area, code) => A.toAmapPlace(A.readAmapUrl(wb("B0", "30.1", "120.1", "测试湖", area, code)), undefined, here).address;
  assert.equal(city("浙江省杭州市", "330100"), "杭州市 测试湖");
  assert.equal(city("甘孜藏族自治州康定市", "513300"), "康定市 测试湖");
  assert.equal(city("上海市", "310101"), "上海市 测试湖");
});
test("takes the street from the copied words when the link only has the city", () => {
  const text = "【高德地图】测试书店\n福州路465号\nhttps://surl.amap.com/abc123";
  assert.equal(A.amapShortLink(text), "https://surl.amap.com/abc123");
  assert.match(A.toAmapPlace(A.readAmapUrl(wb("B0", "31.2", "121.4", "测试书店", "上海市", "310101")), A.readAmapText(text), here).address, /福州路465号/);
  // Link server unreachable: the words are enough.
  assert.equal(A.toAmapPlace(undefined, A.readAmapText(text), here).name, "测试书店");
});
test("a link with nothing readable gives no place", () => {
  assert.equal(A.toAmapPlace(undefined, A.readAmapText("https://surl.amap.com/abc123"), here), undefined);
  assert.equal(A.readAmapUrl("https://surl.amap.com/abc123"), undefined);
  assert.equal(A.amapShortLink("https://www.instagram.com/p/ABC/"), undefined);
});
test("/amap-link follows Amap's own links only", async () => {
  const real = globalThis.fetch, asked = [];
  const post = async (url) => {
    const r = await (await worker()).fetch(new Request("https://w.example/amap-link", { method: "POST", body: JSON.stringify({ url }) }), {});
    return { status: r.status, data: await r.json() };
  };
  let to = wb("B0", "31.2", "121.4", "测试书店", "福州路465号", "310101");
  globalThis.fetch = async (url) => (asked.push(url), new Response(null, { status: 302, headers: { Location: to } }));
  try {
    const ok = await post("https://surl.amap.com/abc123");
    assert.equal(ok.status, 200);
    assert.equal(A.readAmapUrl(ok.data.url).name, "测试书店");
    assert.equal(asked.length, 1);
    for (const bad of ["https://example.com/a", "https://surl.amap.com.example.com/a", "http://127.0.0.1/", "https://surl.amap.com:8443/a", "nope"]) assert.equal((await post(bad)).status, 400);
    assert.equal(asked.length, 1);
    to = "http://169.254.169.254/latest";
    assert.equal((await post("https://surl.amap.com/abc123")).status, 400);
    assert.equal(asked.length, 2);
  } finally {
    globalThis.fetch = real;
  }
});
