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
    require: (name) => (name === "./data" ? load("src/data.ts") : name === "./chinaMaps" ? load("src/chinaMaps.ts") : require(name)),
    Date,
    Math,
    Set,
    Map,
  });
  return module.exports;
}
const { entryNote } = load("src/routing.ts");
const place = (id, name, note) => ({
  id, name, note, category: "", area: "", description: "", image: "", query: name,
  sourcePostIds: [], matchStatus: "confirmed",
});
const trip = {
  importedPlaces: [
    place("p1", "Hector's Deli", "  브런치는 주말만, 친구 추천  "),
    place("p2", "Lune Croissanterie", ""),
    place("p3", "Brother Baba Budan", "카운터 자리 좋아요"),
  ],
};
test("schedule entry shows the traveler's memo on the saved place", () => {
  assert.equal(entryNote({ id: "e", name: "x", time: "10:00", placeId: "p1" }, trip), "브런치는 주말만, 친구 추천");
  assert.equal(
    entryNote({ id: "e", name: "x", time: "10:00", location: { label: "x", query: "x", description: "", placeId: "p1" } }, trip),
    "브런치는 주말만, 친구 추천",
  );
});
test("no memo, no line", () => {
  assert.equal(entryNote({ id: "e", name: "Lune", time: "9:00", placeId: "p2" }, trip), "");
  assert.equal(entryNote({ id: "e", name: "점심", time: "12:00" }, trip), "");
  assert.equal(entryNote({ id: "e", name: "Hector's Deli", time: "9:00", placeId: "p1" }, undefined), "");
});
test("a typed entry with the same name as a saved place gets its memo", () => {
  assert.equal(entryNote({ id: "e", name: "brother baba budan", time: "15:00" }, trip), "카운터 자리 좋아요");
});
test("the app's own 'check it on the map' line goes away once the address is checked or a memo exists", () => {
  const { outdatedAutoLine, typedLine } = load("src/routing.ts");
  const { PICKED_FROM_POST } = load("src/data.ts");
  const entry = { id: "quick-1", name: "x", time: "10:00", location: { label: "x", query: "x", description: PICKED_FROM_POST, placeId: "p" } };
  const at = (matchStatus, note) => ({ importedPlaces: [{ ...place("p", "x", note), description: PICKED_FROM_POST, matchStatus }] });
  assert.equal(outdatedAutoLine(entry, at("needs_confirmation")), false);
  assert.equal(outdatedAutoLine(entry, at("needs_confirmation", "내 메모")), true);
  assert.equal(outdatedAutoLine(entry, at("confirmed")), true);
  assert.equal(outdatedAutoLine({ ...entry, location: { ...entry.location, description: "전망" } }, at("confirmed")), false);
  assert.equal(typedLine({ ...entry, note: PICKED_FROM_POST }), "");
});
