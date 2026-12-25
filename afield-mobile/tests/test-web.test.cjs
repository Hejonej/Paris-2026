// 지인 테스트 서버(afield-test): 초대 없이는 못 쓰고, 사람별 한도를 넘으면 AI·지도 서버로 보내지 않음.
const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
const file = path.resolve("worker-proposals/afield-test.js");
const CODE = "test-code";
// 실제 초대 코드는 저장소에 없으므로, 지인 1의 해시만 시험용 코드의 것으로 바꿔서 불러옴.
const load = () => {
  const source = fs.readFileSync(file, "utf8").replace(/"[0-9a-f]{64}": "지인 1"/, `"${crypto.createHash("sha256").update(CODE).digest("hex")}": "지인 1"`);
  return import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));
};
async function setup() {
  const { default: worker } = await load();
  const used = {}, sent = [];
  const service = (name) => ({ fetch: async (url) => (sent.push(name + new URL(url).pathname), new Response("{}")) });
  const env = {
    CLAUDE_AI: service("claude"), TRAVEL_AI: service("travel"), SHARE: service("share"),
    METER: { idFromName: () => 1, get: () => ({ fetch: async (_u, init) => {
      const { kind, n } = JSON.parse(init.body);
      if ((used[kind] || 0) + n > 700) return Response.json({ ok: false });
      used[kind] = (used[kind] || 0) + n;
      return Response.json({ ok: true });
    } }) },
  };
  const post = (p, body, code = CODE) => worker.fetch(new Request("https://t" + p, { method: "POST", headers: { "X-Afield-Code": code }, body: JSON.stringify(body) }), env);
  return { post, used, sent };
}
test("without an invite nothing is sent on", async () => {
  const { post, sent } = await setup();
  assert.equal((await post("/api/claude-ai/chat", {}, "wrong")).status, 401);
  assert.deepEqual(sent, []);
});
test("a travel-time table counts every pair and mode, and stops at the limit", async () => {
  const { post, used, sent } = await setup();
  const body = { addresses: Array.from({ length: 10 }, (_, i) => "a" + i), modes: ["walking", "transit"] };
  for (let i = 0; i < 3; i++) assert.equal((await post("/api/claude-ai/routes", body)).status, 200);
  assert.equal(used.route, 600);
  const r = await post("/api/claude-ai/routes", body);
  assert.equal(r.status, 429);
  assert.equal((await r.json()).error, "test_limit");
  assert.equal(sent.length, 3);
});
test("only paths the app uses are passed on", async () => {
  const { post, sent } = await setup();
  assert.equal((await post("/api/claude-ai/health", {})).status, 404);
  assert.equal((await post("/api/travel-ai/anything", {})).status, 404);
  assert.equal((await post("/api/travel-ai/plan", {})).status, 200);
  assert.equal((await post("/api/share/trips", {})).status, 200);
  assert.deepEqual(sent, ["travel/plan", "share/trips"]);
});
