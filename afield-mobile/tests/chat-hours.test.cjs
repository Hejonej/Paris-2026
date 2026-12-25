const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  ts = require("typescript");
const m = { exports: {} };
new Function("module", "exports", ts.transpileModule(fs.readFileSync("src/chatHours.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText)(m, m.exports);
const { chatHoursPlaces, CHAT_HOURS_PLACES } = m.exports;
const saved = [
  ...Array.from({ length: 30 }, (_, i) => ({ id: "s" + i, name: "Spot" + i + "x", category: "관광" })),
  { id: "jazz", name: "Bird's Basement", category: "재즈바" },
  { id: "kohi", name: "Kōhī no deshi", category: "카페" },
];
const ids = (msg) => chatHoursPlaces(msg, saved).map((p) => p.id);

test("moving, removing or re-timing stops looks up no saved place", () => {
  for (const msg of ["오후 일정 하나 빼줘", "점심을 1시로 옮겨줘", "순서 반대로 해줘", "네"]) assert.deepEqual(ids(msg), [], msg);
});
test("a request for a place looks up a few saved ones, the matching kind first", () => {
  const list = ids("내일 저녁에 재즈바 하나 넣어줘");
  assert.equal(list.length, CHAT_HOURS_PLACES);
  assert.equal(list[0], "jazz");
});
test("a named saved place is looked up whatever the message asks, accents or not", () => {
  assert.deepEqual(ids("Kohi는 26일로 옮겨줘"), ["kohi"]);
});
