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
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
    {
      module,
      exports: module.exports,
      require: (n) =>
        n.startsWith(".")
          ? load(path.join(path.dirname(file), n + ".ts"))
          : require(n),
      URL,
    },
  );
  return module.exports;
}
const m = load("src/mapsClipboard.ts");
test("Maps share text with name, address and short link fills both fields", () => {
  const r = m.parseMapsClipboard(
    "Café de Flore\n172 Bd Saint-Germain, 75006 Paris, France\nhttps://maps.app.goo.gl/AbC123?g_st=ic",
  );
  assert.equal(r.name, "Café de Flore");
  assert.equal(r.address, "172 Bd Saint-Germain, 75006 Paris, France");
  assert.equal(r.url, "https://maps.app.goo.gl/AbC123?g_st=ic");
  assert.equal(r.fromMaps, true);
});
test("a copied address line is treated as an address, not a name", () => {
  const r = m.parseMapsClipboard("3 Rue Charlot, 75003 Paris, France");
  assert.equal(r.name, "");
  assert.equal(r.address, "3 Rue Charlot, 75003 Paris, France");
  assert.equal(r.fromMaps, false);
});
test("a long place URL yields name and address; coordinates alone do not", () => {
  const r = m.parseMapsClipboard(
    "https://www.google.com/maps/place/Caf%C3%A9+de+Flore,+172+Bd+Saint-Germain,+75006+Paris/@48.85,2.33,17z",
  );
  assert.equal(r.name, "Café de Flore");
  assert.equal(r.address, "172 Bd Saint-Germain, 75006 Paris");
  const coords = m.parseMapsClipboard(
    "https://maps.google.com/?q=48.8541,2.3326",
  );
  assert.equal(coords.address, "");
  assert.equal(coords.name, "");
  assert.equal(coords.fromMaps, true);
});
test("short links are expanded through one request and fall back on failure", async () => {
  const requested = [];
  const url = await m.expandMapsLink("https://maps.app.goo.gl/x", async (u) => {
    requested.push(u);
    return { url: "https://www.google.com/maps/place/Shop/@1,2,3z" };
  });
  assert.deepEqual(requested, ["https://maps.app.goo.gl/x"]);
  assert.deepEqual(
    { ...m.placeFromMapsUrl(url) },
    { name: "Shop", address: "" },
  );
  assert.equal(
    await m.expandMapsLink("https://maps.app.goo.gl/y", async () => {
      throw Error("offline");
    }),
    "https://maps.app.goo.gl/y",
  );
  // Non-short links are never requested.
  assert.equal(
    await m.expandMapsLink("https://example.com/a", async () => {
      throw Error("should not fetch");
    }),
    "https://example.com/a",
  );
});
