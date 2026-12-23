const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm"),
  ts = require("typescript");
const cache = new Map();
function load(file) {
  file = path.resolve(file);
  if (cache.has(file)) return cache.get(file);
  const m = { exports: {} };
  cache.set(file, m.exports);
  vm.runInNewContext(
    ts.transpileModule(fs.readFileSync(file, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
    {
      module: m,
      exports: m.exports,
      require: (n) =>
        n.startsWith(".")
          ? load(path.resolve(path.dirname(file), n + ".ts"))
          : require(n),
      URL,
      AbortController,
      setTimeout,
      clearTimeout,
      Date,
      Math,
      Set,
      Map,
    },
  );
  return m.exports;
}
const planner = load("src/planner.ts"),
  chat = load("src/planChat.ts");

function trip() {
  const dates = ["2027-02-01", "2027-02-02"];
  const ids = ["cafe-a", "museum-b", "brunch-c", "park-d"];
  const t = {
    id: "t",
    name: "Sydney",
    city: "Sydney",
    country: "Australia",
    start: dates[0],
    end: dates[1],
    days: dates.map((date) => ({ date, items: [] })),
    candidates: ids,
    inspirations: [],
    importedPlaces: ids.map((id, i) => ({
      id,
      name: ["Single O Cafe", "Art Gallery", "Bills Brunch", "Hyde Park"][i],
      query: `${i} George St, Sydney NSW`,
      category: ["카페", "관광", "식당", "관광"][i],
      area: "Sydney",
      description: "",
      image: "",
      sourcePostIds: [],
      matchStatus: "confirmed",
    })),
  };
  t.planning = planner.defaultConditions(t);
  t.planning.selectedIds = ids;
  t.planning.mustIds = ["museum-b"];
  const anchors = dates.flatMap((d) => planner.dayBase(t, t.planning, d).anchors);
  t.planDraft = {
    visitTiming: "flexible",
    id: "d1",
    generatedAt: "2027-01-01T00:00:00Z",
    baseSnapshot: planner.planningSnapshot(t),
    rows: [
      { id: "r1", date: dates[0], time: "15:00", duration: 0, kind: "place", name: "Art Gallery", query: "1 George St, Sydney NSW", placeId: "museum-b", reason: "AI", tag: "sightseeing" },
      { id: "r2", date: dates[1], time: "10:00", duration: 0, kind: "place", name: "Hyde Park", query: "3 George St, Sydney NSW", placeId: "park-d", reason: "AI", tag: "sightseeing" },
    ],
    anchors,
    issues: [],
    unplaced: [{ id: "brunch-c", name: "Bills Brunch", reason: "자리 없음" }],
  };
  return t;
}
const lunch = (t) => t.planDraft.anchors.find((a) => a.kind === "meal" && a.date === "2027-02-01");

test("chat request lists editable rows and saved places", () => {
  const t = trip();
  const body = chat.buildChatRequest(t, t.planDraft, ["r1", "r2"], "19일 브런치");
  assert.ok(body.request.includes("SWAPNEW"));
  assert.ok(body.places.some((p) => p.id === "brunch-c"));
  const day = body.itinerary.find((d) => d.date === "2027-02-01");
  assert.ok(day.proposal.some((r) => r.rowId === lunch(t).id && r.editable));
});

test("chat edits change only what was asked and keep must places", () => {
  const t = trip();
  const meal = lunch(t);
  const r = chat.applyChatEdits(t, t.planDraft, ["r1", "r2"], {
    suggestions: [
      { action: `SWAPNEW|${meal.id}|Brunch Spot|10 Crown St, Surry Hills NSW`, reason: "후기 좋은 브런치" },
      { action: "SET|r2|2027-02-02|11:00|90" },
      { action: "DROP|r1" },
      { action: "ADD|2027-02-02|14:00|60|brunch-c" },
      { action: "SWAP|nope|cafe-a" },
      { action: "REPLY|체크인 뒤 브런치로 바꿨어요." },
    ],
  });
  assert.ok(r.reply.startsWith("일부만 바꿨어요"), "a partial change says so first");
  assert.ok(r.draft.hiddenAnchors.includes(meal.id));
  const brunch = r.draft.rows.find((x) => x.name === "Brunch Spot");
  assert.equal(brunch.time, meal.time);
  assert.equal(brunch.tag, "meal");
  assert.ok(brunch.edited && r.selected.includes(brunch.id));
  assert.equal(r.draft.rows.find((x) => x.id === "r2").time, "11:00");
  assert.ok(r.draft.rows.some((x) => x.id === "r1"), "must place is not dropped");
  assert.ok(!r.draft.unplaced.some((u) => u.id === "brunch-c"));
  assert.equal(r.skipped.length, 2);
  assert.ok(planner.validDraft(r.draft));
});

test("applying a chat-edited draft adds the edited rows and hides replaced slots", () => {
  const t = trip();
  const meal = lunch(t);
  const r = chat.applyChatEdits(t, t.planDraft, ["r1", "r2"], {
    suggestions: [{ action: `SWAPNEW|${meal.id}|Brunch Spot|10 Crown St, Surry Hills NSW` }],
  });
  t.planDraft = r.draft;
  const brunch = r.draft.rows.find((x) => x.name === "Brunch Spot");
  const out = planner.applyDraft([t], "t", r.selected, true);
  assert.ok(out.ok, out.message);
  const day = out.trips[0].days[0].items;
  assert.ok(day.some((e) => e.name === "Brunch Spot" && e.location.query.includes("Crown St")));
  assert.ok(!day.some((e) => e.anchorKey === meal.id), "replaced lunch slot is not added");
  assert.ok(brunch);
});

test("pubs wait for the evening and brunch stays in the morning", () => {
  const t = trip();
  t.importedPlaces.push({ id: "pub-e", name: "The Glenmore Hotel", query: "96 Cumberland St, The Rocks NSW", category: "펍", area: "Sydney", description: "", image: "", sourcePostIds: [], matchStatus: "confirmed" });
  t.candidates.push("pub-e");
  t.planning.selectedIds.push("pub-e");
  const row = (time) => ({ id: "p" + time, date: "2027-02-01", time, duration: 0, kind: "place", name: "The Glenmore Hotel", placeId: "pub-e", reason: "", tag: "other" });
  const early = planner.validateRows(t, t.planning, [row("15:00")]);
  assert.equal(early.accepted.length, 0);
  assert.ok(early.issues[0].includes("저녁"));
  assert.equal(planner.validateRows(t, t.planning, [row("19:00")]).accepted.length, 1);
  const acts = load("src/activities.ts");
  assert.ok(acts.visitWindow("Bills", "브런치")[1] <= 14 * 60);
  assert.equal(acts.visitWindow("바다 산책로", "관광"), undefined);
});

test("chat answers with prose before the command still apply", () => {
  const t = trip();
  const r = chat.applyChatEdits(t, t.planDraft, ["r1", "r2"], {
    suggestions: [{ type: "ADD", action: "브런치 추가: ADD|2027-02-02|09:00|60|brunch-c" }, { type: "WARNING", action: "19일 브런치를 넣었어요" }],
  });
  assert.equal(r.changes.length, 1);
  assert.equal(r.reply, "19일 브런치를 넣었어요");
});
