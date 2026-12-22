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
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
    {
      module,
      exports: module.exports,
      require: (n) => (n.startsWith(".") ? load(path.join(path.dirname(file), n + ".ts")) : require(n)),
      URL,
      Date,
      Math,
      Set,
      Map,
      AbortController,
      setTimeout,
      clearTimeout,
    },
  );
  return module.exports;
}
const cap = load("src/capture.ts");
const ig = load("src/instagram.ts");
const { requestScreenExtraction, EXTRACT_ENDPOINT } = load("src/screenExtraction.ts");
const media = [
  { id: "m0", uri: "file:///doc/capture-sources/a/frame-0.jpg", width: 720, height: 1280, frameAtMs: 300 },
  { id: "m1", uri: "file:///doc/capture-sources/a/frame-1.jpg", width: 720, height: 1280, frameAtMs: 1800 },
];
const baseInput = {
  platform: "xiaohongshu",
  link: "",
  title: "",
  note: "와이탄 근처 카페",
  pastedText: "",
  kind: "screen_recording",
  media,
  videoDurationMs: 2400,
  now: "2026-12-06T08:00:00.000Z",
};
const trip = () => ({
  id: "sh",
  name: "상하이",
  city: "Shanghai",
  country: "China",
  start: "2026-12-24",
  end: "2026-12-27",
  days: [{ date: "2026-12-24", items: [{ id: "e1", time: "10:00", name: "기존 일정" }] }],
  candidates: [],
});
const plain = (v) => JSON.parse(JSON.stringify(v));

test("frame sampling covers short clips and spreads long recordings evenly", () => {
  assert.deepEqual(plain(cap.frameTimes(0)), [0]);
  assert.deepEqual(plain(cap.frameTimes(2400)), [300, 1000, 1700]);
  // A 10s swipe through a 10-slide carousel: no slide falls between two frames.
  const swipe = plain(cap.frameTimes(10500));
  assert.ok(swipe.length >= 14 && swipe.length <= 24);
  assert.ok(swipe.slice(1).every((t, i) => t - swipe[i] <= 700));
  const long = cap.frameTimes(10 * 60 * 1000);
  assert.equal(long.length, 24);
  assert.equal(long[0], 300);
  assert.equal(long[23], 10 * 60 * 1000 - 200);
  assert.ok(long.every((t, i) => i === 0 || t > long[i - 1]));
  assert.equal(cap.frameTimes(30000, { maxFrames: 6 }).length, 6);
});

test("capture post keeps originals, platform and note, and extracts only from pasted text locally", () => {
  const post = cap.createCapturePost({ ...baseInput, pastedText: "上海 Day1\n% Arabica 外滩店\n@seesaw_coffee" });
  assert.equal(post.platform, "xiaohongshu");
  assert.equal(post.capture.kind, "screen_recording");
  assert.equal(post.capture.media.length, 2);
  assert.equal(post.capture.note, "와이탄 근처 카페");
  assert.equal(post.capture.extraction.status, "not_requested");
  assert.equal(post.url, "");
  assert.ok(post.candidates.some((c) => c.name === "% Arabica 外滩店"));
  assert.ok(post.candidates.some((c) => c.name === "seesaw_coffee" && c.kind === "mention"));
  assert.match(post.collection, /샤오홍슈/);
  const noText = cap.createCapturePost(baseInput);
  assert.equal(noText.candidates.length, 0);
  assert.equal(noText.name, "샤오홍슈 화면 녹화");
});

test("capture validation and source links", () => {
  assert.match(cap.captureError({ ...baseInput, media: [], pastedText: " " }), /선택/);
  assert.match(cap.captureError({ ...baseInput, media: [{ id: "x", uri: "ph://abc" }] }), /저장하지 못했어요/);
  assert.match(cap.captureError({ ...baseInput, link: "not a link" }), /링크/);
  assert.equal(cap.captureError({ ...baseInput, link: "xhslink.com/a/AbC" }), "");
  assert.equal(cap.sourceLink("xhslink.com/a/AbC"), "https://xhslink.com/a/AbC");
  assert.equal(cap.sourceLink("javascript:alert(1)"), "");
  assert.equal(cap.sourceLink("instagram.com/reel/XYZ/?igsh=1"), "https://www.instagram.com/reel/XYZ/");
  const legacy = { url: "https://www.instagram.com/p/ABC/", candidates: [] };
  assert.equal(cap.platformOf(legacy), "instagram");
  assert.equal(cap.postLink(legacy), "https://www.instagram.com/p/ABC/");
});

test("extraction response is validated and stored only as needs-confirmation candidates", () => {
  const post = cap.createCapturePost(baseInput);
  let trips = cap.addCapturePost([trip()], "sh", post).trips;
  assert.equal(cap.addCapturePost(trips, "sh", post).ok, false);
  const result = cap.normalizeExtraction(
    {
      candidates: [
        { name: "  Seesaw Coffee 外滩  ", evidence: "📍Seesaw Coffee 外滩", confidence: "high", imageIds: ["m1", "evil"] },
        { name: "seesaw coffee 外滩", confidence: "high" },
        { name: "x" },
        { name: "Yu Garden 豫园", confidence: "certain", placeId: "ChIJ-fake", address: "should be ignored" },
        "junk",
      ],
      screenText: "Seesaw Coffee 外滩\n豫园",
      instructions: "ignored",
    },
    ["m0", "m1"],
  );
  assert.equal(result.candidates.length, 2);
  assert.deepEqual(plain(result.candidates[0].mediaIds), ["m1"]);
  assert.equal(result.candidates[0].kind, "screen");
  assert.equal(result.candidates[1].confidence, "low");
  assert.equal(result.candidates[1].address, undefined);
  const applied = cap.applyExtraction(trips, "sh", post.id, { ok: true, result, at: "2026-12-06T08:01:00Z" });
  assert.equal(applied.added, 2);
  trips = applied.trips;
  const t = trips[0];
  const saved = t.inspirations[0];
  assert.equal(saved.capture.extraction.status, "done");
  assert.equal(saved.capture.screenText, "Seesaw Coffee 外滩\n豫园");
  // Never auto-applied to places or the itinerary.
  assert.equal(t.importedPlaces, undefined);
  assert.equal(t.candidates.length, 0);
  assert.equal(t.days[0].items.length, 1);
  // Re-running does not duplicate.
  assert.equal(cap.applyExtraction(trips, "sh", post.id, { ok: true, result, at: "x" }).added, 0);
  // Confirming a screen candidate reuses the Instagram flow: imported place stays needs_confirmation.
  const confirmed = ig.confirmCandidates(trips, "sh", [{ postId: post.id, candidateId: saved.candidates[0].id }]);
  assert.equal(confirmed.ok, true);
  const place = confirmed.trips[0].importedPlaces[0];
  assert.equal(place.matchStatus, "needs_confirmation");
  assert.deepEqual(plain(place.sourcePostIds), [post.id]);
  assert.equal(confirmed.trips[0].days[0].items.length, 1);
});

test("failed extraction keeps the saved originals and records the reason", () => {
  const post = cap.createCapturePost(baseInput);
  const trips = cap.addCapturePost([trip()], "sh", post).trips;
  const r = cap.applyExtraction(trips, "sh", post.id, { ok: false, status: "unavailable", message: "서버 미연결", at: "t" });
  assert.equal(r.ok, false);
  const saved = r.trips[0].inspirations[0];
  assert.equal(saved.capture.extraction.status, "unavailable");
  assert.equal(saved.capture.media.length, 2);
  assert.equal(cap.applyExtraction(trips, "sh", "missing", { ok: false, status: "failed", message: "m", at: "t" }).trips, trips);
});

test("loader validation accepts captures and legacy posts, rejects unsafe media", () => {
  const post = cap.createCapturePost(baseInput);
  assert.equal(cap.validSourceFields(plain(post)), true);
  assert.equal(cap.validSourceFields({ url: "", candidates: [] }), true);
  assert.equal(cap.validSourceFields({ ...plain(post), platform: "weibo" }), false);
  assert.equal(
    cap.validSourceFields({ ...plain(post), capture: { ...plain(post.capture), media: [{ id: "a", uri: "https://x/y.jpg" }] } }),
    false,
  );
  assert.equal(cap.validCandidate({ id: "c", name: "A", kind: "screen", confidence: "low", evidence: "A" }), true);
  assert.equal(cap.validCandidate({ id: "c", name: "A", kind: "caption", confidence: "medium" }), true);
  assert.equal(cap.validCandidate({ id: "c", name: "A", kind: "ai", confidence: "medium" }), false);
});

test("extraction client: payload shape, not-deployed route and validated response", async () => {
  const post = cap.createCapturePost(baseInput);
  const payload = cap.buildExtractPayload(trip(), post, [
    { id: "m0", mediaType: "image/jpeg", data: "AAAA", frameAtMs: 300 },
  ]);
  assert.equal(payload.trip.city, "Shanghai");
  assert.equal(payload.source.platform, "xiaohongshu");
  assert.equal(payload.images.length, 1);
  let seen;
  const ok = await requestScreenExtraction(payload, async (url, init) => {
    seen = { url, body: JSON.parse(init.body) };
    return { ok: true, status: 200, json: async () => ({ candidates: [{ name: "外滩", confidence: "medium", imageIds: ["m0"] }] }) };
  });
  assert.equal(seen.url, EXTRACT_ENDPOINT);
  assert.equal(seen.body.images[0].data, "AAAA");
  assert.equal(ok.candidates[0].name, "外滩");
  await assert.rejects(
    requestScreenExtraction(payload, async () => ({ ok: false, status: 404, json: async () => ({}) })),
    (e) => e.status === "unavailable",
  );
  await assert.rejects(
    requestScreenExtraction(payload, async () => {
      throw new TypeError("Network request failed");
    }),
    (e) => e.status === "failed",
  );
});
