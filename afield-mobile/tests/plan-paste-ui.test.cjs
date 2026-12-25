const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm"),
  ts = require("typescript"),
  React = require("react");
const { create, act } = require("react-test-renderer");
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let clipboard = "";
const rn = { StyleSheet: { create: (x) => x }, Platform: { OS: "ios" } };
for (const n of ["View", "Text", "Pressable", "TextInput"]) rn[n] = n;
const stubs = {
  "react-native": rn,
  "expo-clipboard": { getStringAsync: async () => clipboard },
  "./tick": { Tick: "Tick" },
  "./ui": { Action: "Action" },
};
const cache = new Map();
function load(file) {
  if (cache.has(file)) return cache.get(file);
  const m = { exports: {} };
  cache.set(file, m.exports);
  const near = (n) => [".ts", ".tsx"].map((x) => path.resolve(path.dirname(file), n + x)).find((f) => fs.existsSync(f));
  vm.runInNewContext(
    ts.transpileModule(fs.readFileSync(file, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true },
    }).outputText,
    { module: m, exports: m.exports, require: (n) => stubs[n] || (n.startsWith(".") ? load(near(n)) : require(n)), URL, AbortController, setTimeout, clearTimeout, console },
  );
  return m.exports;
}
const { PlanPaste } = load(path.resolve("src/planPasteUI.tsx"));
const trip = {
  id: "t", city: "테스트", candidates: [], importedPlaces: [],
  days: [{ date: "2027-03-01", items: [{ id: "old", time: "10:00", name: "예전 AI", origin: "ai" }] }],
};
const words = (tree) => JSON.stringify(tree.toJSON());
const button = (tree, title) => tree.root.findAll((n) => n.type === "Action" && n.props.title === title)[0];

test("reads the clipboard, shows the days, and applies with old AI stops out unless unticked", async () => {
  const applied = [];
  let tree;
  await act(async () => {
    tree = create(React.createElement(PlanPaste, { trip, onApply: (...a) => (applied.push(a), "") }));
  });
  clipboard = "https://example.com";
  await act(async () => button(tree, "복사한 일정 불러오기").props.onPress());
  assert.match(words(tree), /찾지 못했어요/);
  clipboard = JSON.stringify({ afieldPlan: 1, days: [{ date: "2027-03-01", items: [{ time: "11:00", name: "새 카페" }] }] });
  await act(async () => button(tree, "복사한 일정 불러오기").props.onPress());
  assert.match(words(tree), /11:00 새 카페/);
  await act(async () => button(tree, "일정에 1곳 넣기").props.onPress());
  assert.deepEqual([...applied[0][0][0].items.map((e) => e.name)], ["새 카페"]);
  assert.equal(applied[0][3], "2027-03-01");
  await act(async () => tree.root.findByProps({ accessibilityRole: "checkbox" }).props.onPress());
  await act(async () => button(tree, "일정에 1곳 넣기").props.onPress());
  assert.deepEqual([...applied[1][0][0].items.map((e) => e.name)], ["예전 AI", "새 카페"]);
});

test("an empty clipboard opens the paste box", async () => {
  let tree;
  clipboard = "";
  await act(async () => {
    tree = create(React.createElement(PlanPaste, { trip, onApply: () => "" }));
  });
  await act(async () => button(tree, "복사한 일정 불러오기").props.onPress());
  assert.equal(tree.root.findAllByType("TextInput").length, 1);
});

test("what to buy comes in without touching the days, and only once", async () => {
  const applied = [];
  let tree;
  clipboard = JSON.stringify({ afieldPlan: 2, days: [], shopping: [{ name: "약국", items: [{ name: "치약 4개" }, { name: "연고" }] }] });
  const mount = async (shopping) => {
    await act(async () => {
      tree = create(React.createElement(PlanPaste, { trip, shopping, onApply: (...a) => (applied.push(a), "") }));
    });
    await act(async () => button(tree, "복사한 일정 불러오기").props.onPress());
  };
  await mount([]);
  assert.match(words(tree), /약국 2개/);
  await act(async () => button(tree, "살 것 2개 담기").props.onPress());
  assert.equal(applied[0][0], null);
  assert.deepEqual([...applied[0][4].map((x) => `${x.place}/${x.name}`)], ["약국/치약 4개", "약국/연고"]);
  await mount(["치약 4개", "연고"].map((name, i) => ({ id: "" + i, name, brand: "", where: "약국", place: "약국", note: "", sourceUrl: "", addedAt: "", tripId: "t", boughtAt: "x" })));
  assert.equal(button(tree, "이미 모두 담았어요").props.disabled, true);
});
